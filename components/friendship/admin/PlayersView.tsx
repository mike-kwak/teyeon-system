'use client';

// D4-03 선수 관리 — 목록 · 필터 · 검색 · 수정(잠금) · TEYEON 회원 선택 · 명단 붙여넣기 · 개별 추가.
//   ⚠ 교류전 선수는 행사 전용 참가자다. TEYEON 회원 연결(member_id)은 '연결'만 하며 회원 정보는 바꾸지 않는다.
//   ⚠ 선수 저장 = upsert_players 전체 교체(모든 필드를 채워 보낸다 — 빠지면 기본값으로 덮어써짐).
//   ⚠ 동명이인을 합치거나 이름 뒤에 번호를 붙이지 않는다. 같은 이름(공백 · 대소문자 무시)은 행사 안에서 1명만 — 운영자가 표시 이름을 구분.
//   잠금(F1 · F1.1 트리거): 진행 · 완료 경기 선수 → 소속 · 그룹 · 비활성 불가 / 대기 경기 선수 → 비활성 불가.

import React from 'react';
import type { AdminEventPayload, AdminPlayerRow, FriendshipPlayerIssue, FriendshipStarLevel, PlayerInput } from '@/lib/friendship/types';
import { upsertFriendshipPlayers } from '@/lib/friendship/adminService';
import { describePlayerIssue } from '@/lib/friendship/messages';
import { normalizeName } from '@/lib/friendship/nameMatch';
import { parseRosterPaste, ROSTER_ISSUE_TEXT } from '@/lib/friendship/rosterParser';
import { consoleCounts, playerLocks, playerSearchKey, settingLocks } from '@/lib/friendship/adminConsole';
import { fetchFriendshipMemberDirectory, searchDirectory, type DirectoryMember } from '@/lib/friendship/memberDirectory';
import { getManualMemberGate } from '@/lib/kdk/manualMemberGate';
import { useConsole, useConsoleWrite } from './ConsoleContext';
import { NoticeBar } from './FaShell';
import { Alert, IcChev, LockLine, PlayerToken, Sheet, Spinner, Tag, starText } from './ui';

const GROUPS = ['A', 'B', 'C', 'D'];
type Filter = 'all' | 'TEYEON' | 'MINAMZ' | 'inactive';

const codeOf = (p: AdminEventPayload, clubId: string) => p.clubs.find((c) => c.id === clubId)?.code ?? null;
const toInput = (p: AdminEventPayload, r: AdminPlayerRow, over: Partial<PlayerInput> = {}): PlayerInput => ({
  id: r.id, name: r.display_name, club: codeOf(p, r.club_id) ?? '', stars: r.star_level, group: r.group_label, member_id: r.member_id, active: r.active, ...over,
});

/** 서버 validation issues → 입력 순서 기준 안내. */
function issueLines(issues: FriendshipPlayerIssue[] | undefined, names: string[]): string[] {
  return (issues ?? []).map((i) => describePlayerIssue({ ...i, name: i.name ?? names[i.row - 1] }));
}

function StarsPicker({ value, onChange, disabled }: { value: FriendshipStarLevel; onChange: (v: FriendshipStarLevel) => void; disabled?: boolean }) {
  const opts: Array<[FriendshipStarLevel, string, string]> = [[2, '★★', '오픈부 · 우승'], [1, '★', '입상'], [0, '—', '일반']];
  return (
    <div role="radiogroup" aria-label="등급" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
      {opts.map(([v, s, t]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => onChange(v)}
          style={{ minHeight: 60, borderRadius: 10, border: `2px solid ${value === v ? 'var(--fa-primary)' : 'var(--fa-line-soft)'}`, background: value === v ? 'var(--fa-info-bg)' : '#FFFFFF', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--fa-text)' }}>
          <b style={{ color: v ? 'var(--fa-star)' : 'var(--fa-text-4)', fontSize: 18 }}>{s}</b>
          <span style={{ fontSize: 12, fontWeight: 800 }}>{t}</span>
        </button>
      ))}
    </div>
  );
}
function GroupPicker({ value, onChange, disabled, fixedTo }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean; fixedTo?: string | null }) {
  return (
    <div className="fa-seg fa-seg--dark" role="group" aria-label="그룹">
      <button type="button" aria-pressed={value === null} disabled={disabled || !!fixedTo} onClick={() => onChange(null)}>미정</button>
      {GROUPS.map((g) => (
        <button key={g} type="button" aria-pressed={value === g} disabled={disabled || (!!fixedTo && fixedTo !== g)} onClick={() => onChange(g)}>{g}조</button>
      ))}
    </div>
  );
}

// ─── 수정 · 개별 추가 시트 ──────────────────────────────────────────────────
function EditSheet({ payload, player, onClose, onDone }: { payload: AdminEventPayload; player: AdminPlayerRow | null; onClose: () => void; onDone: (msg: string) => void }) {
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const clubs = payload.clubs;
  const [name, setName] = React.useState(player?.display_name ?? '');
  const [club, setClub] = React.useState(player ? codeOf(payload, player.club_id) ?? '' : clubs.find((c) => c.code === 'MINAMZ')?.code ?? clubs[0]?.code ?? '');
  const [stars, setStars] = React.useState<FriendshipStarLevel>(player?.star_level ?? 0);
  const [group, setGroup] = React.useState<string | null>(player?.group_label ?? null);
  const [active, setActive] = React.useState(player?.active ?? true);
  const [issues, setIssues] = React.useState<string[]>([]);
  const locks = player ? playerLocks(player, payload.matches) : null;
  const trimmed = name.trim();
  const dup = trimmed && payload.players.find((p) => p.id !== player?.id && (p.normalized_name || normalizeName(p.display_name)) === normalizeName(trimmed));
  const err = !trimmed ? '이름을 입력해 주세요' : trimmed.length > 30 ? '이름은 30자 이하' : dup ? `이미 등록된 이름입니다(${codeOf(payload, dup.club_id) ?? ''} ${dup.display_name}) — 표시 이름을 구분해 주세요` : !club ? '소속 클럽을 골라 주세요' : null;

  const save = async () => {
    if (err || busy) return;
    const input: PlayerInput = player
      ? toInput(payload, player, { name: trimmed, club, stars, group, active })
      : { name: trimmed, club, stars, group, member_id: null, active: true };
    setIssues([]);
    await run(() => upsertFriendshipPlayers({ eventId: payload.event.id, players: [input] }), {
      onOk: () => onDone(player ? `${trimmed} 선수 정보를 저장했습니다.` : `${trimmed} 선수를 추가했습니다.`),
      onFail: (e) => setIssues(issueLines(e.issues, [trimmed])),
    });
  };

  return (
    <Sheet title={player ? '선수 수정' : '선수 개별 추가'} onClose={() => { if (!busy) onClose(); }}>
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      {issues.map((t) => <Alert key={t} tone="err">{t}</Alert>)}
      {locks?.reason && <LockLine>{locks.reason}</LockLine>}
      {player?.member_id && <Alert tone="info">TEYEON 회원과 연결된 선수입니다. 여기서 바꾸는 이름 · 등급은 이 행사에만 쓰이며 회원 프로필은 바뀌지 않습니다.</Alert>}
      <label className="fa-fld"><span className="fa-lab">표시 이름</span>
        <input className={`fa-inp${err && trimmed ? ' fa-inp--err' : ''}`} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        {err && (trimmed || player) && <span className="fa-err-text">{err}</span>}
      </label>
      <div className="fa-fld"><span className="fa-lab">소속</span>
        <div className="fa-seg" role="group" aria-label="소속">
          {clubs.map((c) => (
            <button key={c.id} type="button" aria-pressed={club === c.code} disabled={!!locks?.club} onClick={() => setClub(c.code)}
              style={club === c.code ? { background: c.color, color: '#FFFFFF' } : undefined}>{c.name}</button>
          ))}
        </div>
      </div>
      <div className="fa-fld"><span className="fa-lab">등급 <span style={{ fontWeight: 600, color: 'var(--fa-text-3)' }}>(운영자가 정함 · 자동 판정 없음)</span></span>
        <StarsPicker value={stars} onChange={setStars} />
      </div>
      <div className="fa-fld"><span className="fa-lab">그룹</span>
        <GroupPicker value={group} onChange={setGroup} disabled={!!locks?.group} fixedTo={locks?.groupFixedTo} />
        {locks?.groupFixedTo && <span className="fa-hint">{locks.groupFixedTo}조 대기 경기에 배정되어 다른 조로 옮길 수 없습니다.</span>}
      </div>
      {player && (
        <div className="fa-between" style={{ minHeight: 52 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>참가 활성<span className="fa-hint" style={{ display: 'block' }}>비활성 선수는 대진 · 공개 화면에서 빠집니다(기록은 남음)</span></span>
          <button type="button" className="fa-switch" role="switch" aria-checked={active} aria-label="참가 활성" disabled={player.active && !!locks?.deactivate} onClick={() => setActive(!active)} />
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
        <button type="button" className="fa-btn fa-btn--s" onClick={onClose} disabled={busy}>취소</button>
        <button type="button" className="fa-btn fa-btn--p" onClick={() => { void save(); }} disabled={!!err || busy}>{busy && <Spinner />}{busy ? '저장 중' : '저장'}</button>
      </div>
    </Sheet>
  );
}

// ─── TEYEON 회원 선택 시트 ──────────────────────────────────────────────────
interface Pick { member: DirectoryMember; stars: FriendshipStarLevel; group: string | null }
function MemberPickSheet({ payload, onClose, onDone }: { payload: AdminEventPayload; onClose: () => void; onDone: (msg: string) => void }) {
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const [state, setState] = React.useState<{ loading: boolean; error: string | null; list: DirectoryMember[] }>({ loading: true, error: null, list: [] });
  const [q, setQ] = React.useState('');
  const [picks, setPicks] = React.useState<Pick[]>([]);
  const [issues, setIssues] = React.useState<string[]>([]);
  const load = React.useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    const r = await fetchFriendshipMemberDirectory();
    setState(r.ok ? { loading: false, error: null, list: r.members } : { loading: false, error: r.message, list: [] });
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const gate = getManualMemberGate({ isLoading: state.loading, isError: !!state.error, memberCount: state.list.length }, state.error);
  const teyeon = payload.clubs.find((c) => c.code === 'TEYEON');
  const linked = new Set(payload.players.map((p) => p.member_id).filter(Boolean));
  const nameTaken = new Map(payload.players.map((p) => [p.normalized_name || normalizeName(p.display_name), p]));
  const results = searchDirectory(state.list, q).slice(0, 80);
  const picked = new Set(picks.map((x) => x.member.memberId));
  const toggle = (m: DirectoryMember) => setPicks((list) => (picked.has(m.memberId) ? list.filter((x) => x.member.memberId !== m.memberId) : [...list, { member: m, stars: 0, group: null }]));
  const update = (id: string, d: Partial<Pick>) => setPicks((list) => list.map((x) => (x.member.memberId === id ? { ...x, ...d } : x)));

  const save = async () => {
    if (!picks.length || busy || !teyeon) return;
    setIssues([]);
    const rows: PlayerInput[] = picks.map((x) => ({ name: x.member.nickname, club: 'TEYEON', stars: x.stars, group: x.group, member_id: x.member.memberId, active: true }));
    await run(() => upsertFriendshipPlayers({ eventId: payload.event.id, players: rows }), {
      onOk: () => onDone(`TEYEON 회원 ${rows.length}명을 추가했습니다.`),
      onFail: (e) => setIssues(issueLines(e.issues, rows.map((r) => r.name))),
    });
  };

  return (
    <Sheet title="TEYEON 회원 선택" onClose={() => { if (!busy) onClose(); }}>
      {!teyeon && <Alert tone="warn">TEYEON 클럽이 아직 등록되지 않았습니다. 행사 설정 → 참가 클럽에서 먼저 등록해 주세요.</Alert>}
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      {issues.map((t) => <Alert key={t} tone="err">{t}</Alert>)}
      {!gate.ready ? (
        <Alert tone={gate.kind === 'LOADING' ? 'info' : 'err'} action={gate.kind !== 'LOADING' ? <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void load(); }}>다시 불러오기</button> : undefined}>
          <b>{gate.title}</b> · {gate.detail}
        </Alert>
      ) : (
        <>
          <input className="fa-inp" type="search" placeholder="회원 이름 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="회원 이름 검색" />
          <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--fa-line-soft)', borderRadius: 10, overflow: 'hidden', maxHeight: '40dvh', overflowY: 'auto' }}>
            {results.length === 0 && <p className="fa-muted" style={{ padding: 12 }}>검색 결과가 없습니다.</p>}
            {results.map((m) => {
              const isLinked = linked.has(m.memberId);
              const clash = !isLinked ? nameTaken.get(normalizeName(m.nickname)) : undefined;
              const disabled = isLinked || !!clash;
              const on = picked.has(m.memberId);
              return (
                <button key={m.memberId} type="button" className="fa-li" disabled={disabled} onClick={() => toggle(m)} data-dim={disabled}
                  style={{ gridTemplateColumns: '24px minmax(0, 1fr) auto', cursor: disabled ? 'not-allowed' : 'pointer' }} aria-pressed={on}>
                  <span className="fa-check" data-on={on}>{on ? '✓' : ''}</span>
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span className="fa-nm" style={{ fontSize: 15, color: disabled ? 'var(--fa-text-4)' : 'var(--fa-ty-name)' }}>{m.nickname}</span>
                    <span className="fa-hint">TEYEON 회원{isLinked ? ' · 이미 이 행사에 등록됨' : clash ? ` · 같은 이름의 선수(${codeOf(payload, clash.club_id) ?? ''} ${clash.display_name})가 있음` : ''}</span>
                  </span>
                  {isLinked && <Tag>등록됨</Tag>}
                </button>
              );
            })}
          </div>
          {picks.length > 0 && (
            <div className="fa-stack" style={{ gap: 8 }}>
              <span className="fa-lab">선택 {picks.length}명 — 등급 · 그룹(이 행사 전용)</span>
              {picks.map((x) => (
                <div key={x.member.memberId} className="fa-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="fa-between"><PlayerToken name={x.member.nickname} clubCode="TEYEON" stars={x.stars} /><button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => toggle(x.member)}>빼기</button></div>
                  <div className="fa-seg" role="group" aria-label={`${x.member.nickname} 등급`}>
                    {([0, 1, 2] as FriendshipStarLevel[]).map((s) => <button key={s} type="button" aria-pressed={x.stars === s} onClick={() => update(x.member.memberId, { stars: s })}>{s ? starText(s) : '일반'}</button>)}
                  </div>
                  <GroupPicker value={x.group} onChange={(g) => update(x.member.memberId, { group: g })} />
                </div>
              ))}
            </div>
          )}
          <p className="fa-muted">회원과 연결만 하며 회원 정보(이름 · 연락처 등)는 바뀌지 않습니다. 등급 · 그룹은 이 행사 전용입니다.</p>
          <button type="button" className="fa-btn fa-btn--p fa-btn--big" disabled={!picks.length || busy || !teyeon} onClick={() => { void save(); }}>{busy && <Spinner />}{busy ? '저장 중' : `선택한 ${picks.length}명 추가`}</button>
        </>
      )}
    </Sheet>
  );
}

// ─── 명단 붙여넣기 시트 ─────────────────────────────────────────────────────
function PasteSheet({ payload, onClose, onDone }: { payload: AdminEventPayload; onClose: () => void; onDone: (msg: string) => void }) {
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const clubs = payload.clubs;
  const [club, setClub] = React.useState(clubs.find((c) => c.code === 'MINAMZ')?.code ?? clubs[0]?.code ?? '');
  const [text, setText] = React.useState('');
  const [serverIssues, setServerIssues] = React.useState<string[]>([]);
  const existing = payload.players.map((p) => ({ displayName: p.display_name, normalizedName: p.normalized_name, clubCode: codeOf(payload, p.club_id) }));
  const parsed = React.useMemo(() => parseRosterPaste(text, existing), [text, existing]);
  const ok = parsed.lines.length > 0 && parsed.errorCount === 0 && !!club;

  const save = async () => {
    if (!ok || busy) return;
    setServerIssues([]);
    const rows: PlayerInput[] = parsed.lines.map((l) => ({ name: l.name, club, stars: l.stars, group: l.group, member_id: null, active: true }));
    await run(() => upsertFriendshipPlayers({ eventId: payload.event.id, players: rows }), {
      onOk: () => { setText(''); onDone(`${club} ${rows.length}명을 추가했습니다.`); },
      onFail: (e) => setServerIssues(issueLines(e.issues, rows.map((r) => r.name))),
    });
  };

  return (
    <Sheet title="명단 붙여넣기" onClose={() => { if (!busy) onClose(); }}>
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      {serverIssues.map((t) => <Alert key={t} tone="err">{t}</Alert>)}
      <div className="fa-fld"><span className="fa-lab">소속 클럽</span>
        <div className="fa-seg" role="group" aria-label="소속 클럽">
          {clubs.map((c) => <button key={c.id} type="button" aria-pressed={club === c.code} onClick={() => setClub(c.code)} style={club === c.code ? { background: c.color, color: '#FFFFFF' } : undefined}>{c.name}</button>)}
        </div>
        {club === 'TEYEON' && <span className="fa-hint">TEYEON 회원은 ‘TEYEON 회원 선택’으로 등록하면 회원과 연결됩니다. 붙여넣기는 회원 연결 없이 등록합니다.</span>}
      </div>
      <label className="fa-fld">
        <span className="fa-lab">명단 <span style={{ fontWeight: 600, color: 'var(--fa-text-3)' }}>형식: <span className="fa-mono">이름 [★/★★] [A/B]</span> · 한 줄에 1명</span></span>
        <textarea className="fa-ta" value={text} onChange={(e) => setText(e.target.value)} placeholder={'예)\n김선수 ★★ A\n이선수 ★ B\n박선수'} spellCheck={false} />
      </label>
      {parsed.lines.length > 0 && (
        <div className="fa-card fa-card--flush">
          <div className="fa-tbwrap">
            <table className="fa-tb">
              <thead><tr><th>줄</th><th>이름</th><th>등급</th><th>그룹</th><th>결과</th></tr></thead>
              <tbody>
                {parsed.lines.map((l) => (
                  <tr key={l.lineNo} className={l.issues.length ? 'fa-tr-err' : undefined}>
                    <td className="fa-mono">{l.lineNo}</td>
                    <td>{l.name ? <PlayerToken name={l.name} clubCode={club} size={14} /> : <span style={{ color: 'var(--fa-text-4)' }}>(빈 이름)</span>}</td>
                    <td style={{ color: 'var(--fa-star)' }}>{starText(l.stars) || '—'}</td>
                    <td>{l.group ?? '—'}</td>
                    <td>{l.issues.length ? l.issues.map((i) => <div key={i.code}><Tag tone="err">{ROSTER_ISSUE_TEXT[i.code]}</Tag>{i.detail && <span className="fa-hint"> {i.detail}</span>}</div>) : <Tag tone="ok">추가</Tag>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {parsed.errorCount > 0 && <Alert tone="err"><b>오류 {parsed.errorCount}건</b>을 고치기 전에는 저장할 수 없습니다. 비슷한 이름을 자동으로 합치거나 바꾸지 않습니다.</Alert>}
      <div className="fa-between">
        <span className="fa-lab">추가 가능 {parsed.okCount} · 오류 {parsed.errorCount}</span>
        <button type="button" className="fa-btn fa-btn--p" disabled={!ok || busy} onClick={() => { void save(); }}>{busy && <Spinner />}{busy ? '저장 중' : `${club} ${parsed.lines.length}명 저장`}</button>
      </div>
    </Sheet>
  );
}

// ─── 화면 ───────────────────────────────────────────────────────────────────
export default function PlayersView() {
  const { payload } = useConsole();
  const { notice, setNotice } = useConsoleWrite();
  const [filter, setFilter] = React.useState<Filter>('all');
  const [group, setGroup] = React.useState<string | null>(null);
  const [q, setQ] = React.useState('');
  const [sheet, setSheet] = React.useState<{ kind: 'edit'; id: string } | { kind: 'new' } | { kind: 'members' } | { kind: 'paste' } | null>(null);
  const done = React.useCallback((msg: string) => { setSheet(null); setNotice({ tone: 'ok', text: msg }); }, [setNotice]);
  if (!payload) return null;
  const locks = settingLocks(payload);
  const closed = locks.setupClosed;
  const c = consoleCounts(payload);
  const groups = Array.from(new Set(payload.players.map((p) => p.group_label).filter((g): g is string => !!g))).sort();
  const key = playerSearchKey(q);
  const rows = payload.players.filter((p) => {
    const code = codeOf(payload, p.club_id);
    if (filter === 'inactive' ? p.active : !p.active) return false;
    if ((filter === 'TEYEON' || filter === 'MINAMZ') && code !== filter) return false;
    if (group && p.group_label !== group) return false;
    if (key && !(p.normalized_name || normalizeName(p.display_name)).includes(key)) return false;
    return true;
  });
  const editing = sheet?.kind === 'edit' ? payload.players.find((p) => p.id === sheet.id) ?? null : null;
  const noClubs = payload.clubs.length === 0;

  return (
    <>
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <div className="fa-kpi">
        <div><span>전체 활성</span><b>{c.players.active}</b><small>비활성 {c.players.inactive}</small></div>
        <div style={{ borderLeft: '4px solid var(--fa-ty-badge)' }}><span style={{ color: 'var(--fa-ty-name)' }}>TEYEON</span><b>{c.players.byClub.TEYEON ?? 0}</b><small>회원 연결 {payload.players.filter((p) => p.active && p.member_id).length}</small></div>
        <div style={{ borderLeft: '4px solid var(--fa-mz-badge)' }}><span style={{ color: 'var(--fa-mz-name)' }}>MINAMZ</span><b>{c.players.byClub.MINAMZ ?? 0}</b><small>{payload.event.ops_mode === 'split' ? `그룹 미정 ${c.players.ungrouped}` : '통합 운영'}</small></div>
      </div>
      {closed ? <LockLine>종료 · 보존된 행사는 선수를 추가 · 수정할 수 없습니다.</LockLine>
        : noClubs ? <Alert tone="warn">참가 클럽이 없습니다. 행사 설정 → 참가 클럽에서 TEYEON · MINAMZ 를 먼저 등록해 주세요.</Alert>
        : (
          <div className="fa-grid3">
            <button type="button" className="fa-btn fa-btn--s fa-btn--wrap" style={{ minHeight: 56, fontSize: 13, padding: '0 6px', lineHeight: 1.25 }} onClick={() => setSheet({ kind: 'members' })}>+ TEYEON<br />회원 선택</button>
            <button type="button" className="fa-btn fa-btn--s fa-btn--wrap" style={{ minHeight: 56, fontSize: 13, padding: '0 6px', lineHeight: 1.25 }} onClick={() => setSheet({ kind: 'paste' })}>+ MINAMZ<br />붙여넣기</button>
            <button type="button" className="fa-btn fa-btn--s fa-btn--wrap" style={{ minHeight: 56, fontSize: 13, padding: '0 6px', lineHeight: 1.25 }} onClick={() => setSheet({ kind: 'new' })}>+ 개별<br />추가</button>
          </div>
        )}
      <div className="fa-seg" role="group" aria-label="소속 필터">
        {(['all', 'TEYEON', 'MINAMZ', 'inactive'] as Filter[]).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? '전체' : f === 'inactive' ? `비활성 ${c.players.inactive}` : f}</button>
        ))}
      </div>
      {groups.length > 0 && (
        <div className="fa-seg" role="group" aria-label="그룹 필터">
          <button type="button" aria-pressed={group === null} onClick={() => setGroup(null)}>모든 조</button>
          {groups.map((g) => <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>{g}조</button>)}
        </div>
      )}
      <input className="fa-inp" type="search" placeholder="선수 이름 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="선수 이름 검색" />
      <section className="fa-card fa-card--flush" aria-label="선수 목록">
        <div className="fa-between" style={{ padding: '10px 12px', background: '#F8FAFC', borderBottom: '1px solid var(--fa-line-soft)' }}>
          <span className="fa-lab">{rows.length}명</span>{!closed && <span className="fa-hint">눌러서 수정</span>}
        </div>
        {payload.players.length === 0 && <p className="fa-muted" style={{ padding: 16 }}>등록된 선수가 없습니다. 위 버튼으로 선수를 등록해 주세요.</p>}
        {payload.players.length > 0 && rows.length === 0 && <p className="fa-muted" style={{ padding: 16 }}>조건에 맞는 선수가 없습니다.</p>}
        {rows.map((p) => {
          const lk = playerLocks(p, payload.matches);
          const n = lk.matchCount.waiting + lk.matchCount.playing + lk.matchCount.complete;
          return (
            <button key={p.id} type="button" className="fa-li" data-dim={!p.active} disabled={closed} onClick={() => setSheet({ kind: 'edit', id: p.id })}
              style={{ gridTemplateColumns: 'minmax(0, 1fr) auto auto 18px' }}>
              <PlayerToken name={p.display_name} clubCode={codeOf(payload, p.club_id)} stars={p.star_level} />
              <span style={{ display: 'flex', gap: 4 }}>
                {p.group_label ? <Tag>{p.group_label}조</Tag> : payload.event.ops_mode === 'split' ? <Tag tone="warn">그룹 미정</Tag> : null}
                {p.member_id && <Tag tone="info">회원</Tag>}
              </span>
              <span className="fa-hint" style={{ whiteSpace: 'nowrap' }}>{p.active ? (n ? `${n}경기` : '') : '비활성'}</span>
              <IcChev />
            </button>
          );
        })}
      </section>
      <p className="fa-muted">여기서 등록한 이름 · 소속 · 등급을 대진표 · LIVE · 순위 · 전광판 · 결과 화면이 함께 씁니다. TEYEON 회원 프로필은 바뀌지 않습니다.</p>

      {sheet?.kind === 'edit' && editing && <EditSheet key={editing.id} payload={payload} player={editing} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === 'new' && <EditSheet payload={payload} player={null} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === 'members' && <MemberPickSheet payload={payload} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === 'paste' && <PasteSheet payload={payload} onClose={() => setSheet(null)} onDone={done} />}
    </>
  );
}
