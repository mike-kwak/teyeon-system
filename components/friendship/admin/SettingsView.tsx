'use client';

// D4-02 행사 · 운영 설정 — 기본 정보 · 운영 방식 · 경기 규칙 · 클럽 스코어 · 참가 클럽 · 코트.
//   ⚠ 미확정 정책(승리 점수 · 동점 · 클럽 스코어 산식 · 공개 · 운영 방식)은 운영자가 고르기 전까지 '미정' 그대로 둔다(기본값 없음).
//   ⚠ 저장 = update_event(expected_version = 화면을 연 시점의 버전). 그사이 다른 변경이 있으면 stale → 입력 보존 · 덮어쓰기 없음.
//   ⚠ 코트 = set_courts(전체 교체 · 버전 없음) → 저장 직전에 최신 상태를 다시 읽어, 화면을 연 뒤 바뀌었으면 저장하지 않는다.
//   잠금(서버 트리거와 같은 조건): 진행 중 경기 → 운영 방식 / 완료 경기 → 승리 점수 · 동점 / 공개 중 → 계산 규칙 / 진행 중 코트.

import React from 'react';
import type { AdminEventPayload, FriendshipClubScoreRule, FriendshipTiePolicy } from '@/lib/friendship/types';
import { setFriendshipCourts, updateFriendshipEvent, upsertFriendshipClub } from '@/lib/friendship/adminService';
import {
  buildEventPatch, changedKeys, checkCourtDrafts, courtDraftsFromPayload, FIELD_LABEL, formFromEvent, playingCourtNos, PRESET_CLUBS, settingLocks,
  type CourtDraft, type EventForm,
} from '@/lib/friendship/adminConsole';
import { useConsole, useConsoleWrite } from './ConsoleContext';
import { NoticeBar } from './FaShell';
import { Alert, LockLine, RadioList, Spinner, Tag } from './ui';


function EventSettings({ payload }: { payload: AdminEventPayload }) {
  const { reload } = useConsole();
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const e = payload.event;
  const locks = settingLocks(payload);
  const [base, setBase] = React.useState<{ form: EventForm; version: number }>(() => ({ form: formFromEvent(e), version: e.version }));
  const [form, setForm] = React.useState<EventForm>(() => formFromEvent(e));
  const [customWin, setCustomWin] = React.useState('');
  const dirtyKeys = changedKeys(base.form, form);
  const dirty = dirtyKeys.length > 0;
  const serverMoved = e.version !== base.version;

  // 서버가 바뀌었고 내 변경이 없으면 조용히 최신 값으로 맞춘다(입력 중인 값은 절대 덮지 않음).
  React.useEffect(() => {
    if (!dirty && serverMoved) {
      const f = formFromEvent(e);
      setBase({ form: f, version: e.version });
      setForm(f);
    }
  }, [dirty, serverMoved, e]);

  React.useEffect(() => {
    if (!dirty) return;
    const h = (ev: BeforeUnloadEvent) => { ev.preventDefault(); ev.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const { patch, errors } = buildEventPatch(base.form, form);
  const hasErrors = Object.keys(errors).length > 0;
  const archived = locks.archived;

  /** 내 변경은 유지하고 나머지는 최신 서버 값으로(stale 이후 재정렬). */
  const rebase = () => {
    const latest = formFromEvent(e);
    const next = { ...latest };
    for (const k of dirtyKeys) (next as Record<string, unknown>)[k] = form[k];
    setBase({ form: latest, version: e.version });
    setForm(next);
    setNotice({ tone: 'info', text: '최신 서버 값을 불러오고 내 변경 항목은 그대로 두었습니다. 확인한 뒤 저장해 주세요.' });
  };

  const save = async () => {
    if (!dirty || hasErrors || busy) return;
    await run(() => updateFriendshipEvent({ eventId: e.id, patch, expectedVersion: base.version }), {
      success: '설정을 저장했습니다.',
      onOk: () => { /* 재조회 후 effect 가 base 를 최신으로 맞춘다 */ setBase((b) => ({ ...b, form })); },
    });
  };

  const winOptions = [4, 5, 6, 7, 8];
  const winLocked = locks.rules || archived;

  return (
    <>
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      {serverMoved && dirty && (
        <Alert tone="warn" action={<button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={rebase}>최신 값과 합치기</button>}>
          화면을 연 뒤 다른 운영자가 행사 설정을 바꿨습니다. 지금 저장하면 거부됩니다(덮어쓰기 방지). ‘최신 값과 합치기’ 후 저장해 주세요.
        </Alert>
      )}
      {archived && <LockLine>보존된 행사 — 설정을 바꿀 수 없습니다.</LockLine>}

      <section className="fa-card fa-stack">
        <h2 className="fa-ct">기본 정보</h2>
        <label className="fa-fld"><span className="fa-lab">행사명</span>
          <input className={`fa-inp${errors.title ? ' fa-inp--err' : ''}`} value={form.title} maxLength={120} disabled={archived} onChange={(ev) => set('title', ev.target.value)} />
          {errors.title && <span className="fa-err-text">{errors.title}</span>}
        </label>
        <div className="fa-grid2">
          <label className="fa-fld"><span className="fa-lab">날짜</span>
            <input className={`fa-inp${errors.event_date ? ' fa-inp--err' : ''}`} type="date" value={form.event_date} disabled={archived} onChange={(ev) => set('event_date', ev.target.value)} />
          </label>
          <label className="fa-fld"><span className="fa-lab">시작 시각 <span style={{ fontWeight: 600, color: 'var(--fa-text-3)' }}>(서울)</span></span>
            <input className={`fa-inp${errors.start_time ? ' fa-inp--err' : ''}`} type="time" value={form.start_time} disabled={archived} onChange={(ev) => set('start_time', ev.target.value)} />
          </label>
        </div>
        {(errors.event_date || errors.start_time) && <span className="fa-err-text">{errors.event_date ?? errors.start_time}</span>}
        <span className="fa-hint">시작 시각은 서울 시간(+09:00)으로 저장합니다. 기기 시간대와 무관합니다. 날짜와 시작 날짜는 서버가 항상 같게 유지합니다.</span>
        <label className="fa-fld"><span className="fa-lab">장소</span>
          <input className={`fa-inp${errors.venue ? ' fa-inp--err' : ''}`} value={form.venue} maxLength={200} disabled={archived} onChange={(ev) => set('venue', ev.target.value)} />
        </label>
        <label className="fa-fld"><span className="fa-lab">참가자 안내 문구 <span style={{ fontWeight: 600, color: 'var(--fa-text-3)' }}>(선택)</span></span>
          <textarea className="fa-ta" style={{ minHeight: 96, fontFamily: 'inherit' }} value={form.rules_text} maxLength={4000} disabled={archived} onChange={(ev) => set('rules_text', ev.target.value)} />
        </label>
      </section>

      <section className="fa-card fa-stack">
        <div className="fa-between"><h2 className="fa-ct">운영 방식</h2>{locks.opsMode && <span className="fa-lock">잠김</span>}</div>
        <div className="fa-seg fa-seg--dark" role="group" aria-label="운영 방식">
          <button type="button" aria-pressed={form.ops_mode === 'unified'} disabled={locks.opsMode || archived} onClick={() => set('ops_mode', 'unified')}>통합 운영</button>
          <button type="button" aria-pressed={form.ops_mode === 'split'} disabled={locks.opsMode || archived} onClick={() => set('ops_mode', 'split')}>A·B 독립 운영</button>
        </div>
        {locks.opsMode && <LockLine>진행 중인 경기가 있어 운영 방식을 바꿀 수 없습니다.</LockLine>}
        <p className="fa-muted">
          {form.ops_mode === 'unified' ? '통합: 모든 활성 코트를 하나의 대기열로 씁니다.' : 'A·B 독립: 각 조 경기는 같은 조 코트에서만 시작합니다(서버가 강제). 모든 경기에 조가 있어야 진행 중으로 바꿀 수 있습니다.'}
          {' '}현재 저장값은 DB 기본값일 수 있습니다 — 실제 운영 방식이 정해지면 여기서 확인해 저장해 주세요.
        </p>
      </section>

      <section className="fa-card fa-stack">
        <div className="fa-between">
          <h2 className="fa-ct">경기 규칙</h2>
          {winLocked ? <span className="fa-lock">잠김</span> : (form.win_score === null || form.tie_policy === null) ? <Tag tone="err">미정 · 진행 전 필수</Tag> : null}
        </div>
        <div className="fa-fld"><span className="fa-lab">승리 점수</span>
          <div role="radiogroup" aria-label="승리 점수" style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 6 }}>
            {winOptions.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={form.win_score === n} disabled={winLocked}
                className="fa-btn fa-num" style={{ minHeight: 48, padding: 0, fontSize: 22, border: `2px solid ${form.win_score === n ? 'var(--fa-primary)' : 'var(--fa-line-soft)'}`, background: form.win_score === n ? 'var(--fa-primary)' : '#FFFFFF', color: form.win_score === n ? '#FFFFFF' : 'var(--fa-text)' }}
                onClick={() => set('win_score', n)}>{n}</button>
            ))}
            <button type="button" role="radio" aria-checked={form.win_score === null} disabled={winLocked}
              className="fa-btn" style={{ minHeight: 48, padding: 0, fontSize: 13, border: `2px solid ${form.win_score === null ? 'var(--fa-primary)' : 'var(--fa-line-soft)'}`, background: form.win_score === null ? 'var(--fa-info-bg)' : '#FFFFFF', color: 'var(--fa-text-2)' }}
              onClick={() => set('win_score', null)}>미정</button>
          </div>
          <div className="fa-row">
            <input className="fa-inp" style={{ maxWidth: 140 }} inputMode="numeric" placeholder="직접 입력" value={customWin} disabled={winLocked}
              onChange={(ev) => setCustomWin(ev.target.value.replace(/[^\d]/g, '').slice(0, 2))} aria-label="승리 점수 직접 입력" />
            <button type="button" className="fa-btn fa-btn--s fa-btn--sm" disabled={winLocked || !customWin}
              onClick={() => { const n = Number(customWin); if (n >= 1 && n <= 99) set('win_score', n); }}>적용</button>
            {form.win_score !== null && !winOptions.includes(form.win_score) && <Tag tone="info">{form.win_score}점</Tag>}
          </div>
          {errors.win_score && <span className="fa-err-text">{errors.win_score}</span>}
          <span className="fa-hint">기본값을 미리 정하지 않습니다. 운영진이 정한 값만 저장하세요.</span>
        </div>
        <div className="fa-fld"><span className="fa-lab">동점 처리</span>
          <RadioList<FriendshipTiePolicy> label="동점 처리" value={form.tie_policy} disabled={winLocked} onChange={(v) => set('tie_policy', v)} options={[
            { value: 'reject', title: '동점 불가', sub: '동점 점수는 저장하지 않음' },
            { value: 'exclude', title: '동점 허용 · 순위 제외', sub: '저장은 되지만 개인 순위 집계에서 빠짐' },
          ]} />
          {form.tie_policy !== null && !winLocked && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" style={{ alignSelf: 'flex-start' }} onClick={() => set('tie_policy', null)}>미정으로 되돌리기</button>}
        </div>
        {locks.rules && <LockLine>완료된 경기가 있어 승리 점수 · 동점 처리를 바꿀 수 없습니다.</LockLine>}
      </section>

      <section className="fa-card fa-stack">
        <div className="fa-between"><h2 className="fa-ct">클럽 스코어 계산 규칙</h2>{locks.clubRule ? <span className="fa-lock">잠김</span> : form.club_score_rule === null ? <Tag tone="warn">미정</Tag> : null}</div>
        <RadioList<FriendshipClubScoreRule> label="클럽 스코어 계산 규칙" value={form.club_score_rule} disabled={locks.clubRule || archived} onChange={(v) => set('club_score_rule', v)} options={[
          { value: 'club_battle_only', title: '클럽 대항 경기만', sub: '같은 클럽 2명 팀의 게임 수만 합산' },
          { value: 'per_player_team_games', title: '모든 경기 · 선수별 팀 게임', sub: '혼합 팀은 양 클럽 모두 가산' },
        ]} />
        {form.club_score_rule !== null && !locks.clubRule && !archived && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" style={{ alignSelf: 'flex-start' }} onClick={() => set('club_score_rule', null)}>미정으로 되돌리기</button>}
        {locks.clubRule && <LockLine>공개 중에는 계산 규칙을 바꿀 수 없습니다(먼저 비공개로 저장).</LockLine>}
        <p className="fa-muted">규칙이 정해지기 전에는 관리자 미리보기에도 점수가 나오지 않습니다.</p>
      </section>
      <section className="fa-card fa-stack">
        <div className="fa-between"><h2 className="fa-ct">클럽 스코어 공개</h2><Tag tone={form.club_score_public ? 'ok' : 'mute'}>{form.club_score_public ? '공개' : '비공개'}</Tag></div>
        <div className="fa-between" style={{ minHeight: 52 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>참가자 화면 · 전광판에 공개</span>
          <button type="button" className="fa-switch" role="switch" aria-checked={form.club_score_public} aria-label="클럽 스코어 공개"
            disabled={archived || (!form.club_score_public && form.club_score_rule === null)} onClick={() => set('club_score_public', !form.club_score_public)} />
        </div>
        <p className="fa-muted">비공개면 서버가 공개 데이터에서 점수를 아예 빼고 보냅니다(화면에서 가리는 방식 아님). 계산 규칙이 미정이면 공개할 수 없습니다.</p>
      </section>

      {!archived && (
        <div className="fa-savebar">
          <span>{dirty ? `변경 ${dirtyKeys.length}건 · ${dirtyKeys.map((k) => FIELD_LABEL[k]).join(', ')}` : '변경 없음'}{hasErrors ? ' · 입력 확인 필요' : ''}</span>
          <button type="button" className="fa-btn fa-btn--p" disabled={!dirty || hasErrors || busy} onClick={() => { void save(); }}>
            {busy && <Spinner />}{busy ? '저장 중' : '저장'}
          </button>
        </div>
      )}
      <ClubsCard payload={payload} onReload={reload} />
      <CourtsCard payload={payload} />
    </>
  );
}

// ─── 참가 클럽 ──────────────────────────────────────────────────────────────
function ClubsCard({ payload }: { payload: AdminEventPayload; onReload: () => void }) {
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const locks = settingLocks(payload);
  const have = new Set(payload.clubs.map((c) => c.code));
  const missing = PRESET_CLUBS.filter((c) => !have.has(c.code));
  const register = async () => {
    for (const c of missing) {
      const r = await run(() => upsertFriendshipClub({ eventId: payload.event.id, club: { code: c.code, name: c.name, short_name: null, color: c.color, logo_url: null, sort: c.sort } }),
        { success: '참가 클럽을 등록했습니다.' });
      if (!r || !r.ok) return;
    }
  };
  return (
    <section className="fa-card fa-stack">
      <div className="fa-between"><h2 className="fa-ct">참가 클럽</h2><Tag tone={missing.length ? 'warn' : 'ok'}>{payload.clubs.length}개</Tag></div>
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      {payload.clubs.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {payload.clubs.map((c) => (
            <div key={c.id} className="fa-row" style={{ minHeight: 44 }}>
              <i style={{ width: 10, height: 22, background: c.color, display: 'inline-block', flex: 'none' }} />
              <b style={{ fontSize: 15 }}>{c.name}</b><span className="fa-hint">{c.code}</span>
            </div>
          ))}
        </div>
      )}
      {missing.length > 0 && !locks.setupClosed && (
        <>
          <p className="fa-muted">선수를 등록하려면 참가 클럽이 먼저 있어야 합니다. 확정된 참여 클럽 {missing.map((c) => c.code).join(' · ')}을(를) 등록합니다.</p>
          <button type="button" className="fa-btn fa-btn--p" disabled={busy} onClick={() => { void register(); }}>{busy && <Spinner />}{missing.map((c) => c.code).join(' · ')} 등록</button>
        </>
      )}
      {locks.setupClosed && <LockLine>종료 · 보존된 행사는 클럽을 바꿀 수 없습니다.</LockLine>}
    </section>
  );
}

// ─── 코트 ───────────────────────────────────────────────────────────────────
const GROUPS = ['A', 'B', 'C', 'D'];
const sameCourts = (a: CourtDraft[], b: CourtDraft[]) => JSON.stringify(a) === JSON.stringify(b);
function CourtsCard({ payload }: { payload: AdminEventPayload }) {
  const { reload } = useConsole();
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const locks = settingLocks(payload);
  const serverDrafts = React.useMemo(() => courtDraftsFromPayload(payload), [payload]);
  const [baseline, setBaseline] = React.useState<CourtDraft[]>(serverDrafts);
  const [drafts, setDrafts] = React.useState<CourtDraft[]>(serverDrafts);
  const dirty = !sameCourts(baseline, drafts);
  const playing = playingCourtNos(payload);
  const split = payload.event.ops_mode === 'split';
  const check = checkCourtDrafts(drafts, payload.event.ops_mode);
  const closed = locks.setupClosed;

  React.useEffect(() => {
    if (!dirty && !sameCourts(baseline, serverDrafts)) { setBaseline(serverDrafts); setDrafts(serverDrafts); }
  }, [dirty, baseline, serverDrafts]);

  const update = (i: number, d: Partial<CourtDraft>) => setDrafts((list) => list.map((x, j) => (j === i ? { ...x, ...d } : x)));
  const add = () => {
    const nums = drafts.map((d) => Number(d.court_no)).filter((n) => Number.isInteger(n));
    const next = nums.length ? Math.min(20, Math.max(...nums) + 1) : 1;
    setDrafts((list) => [...list, { court_no: String(next), group: null, active: true }]);
  };
  const save = async () => {
    if (!check.ok || busy) return;
    // 버전 없는 전체 교체 → 저장 직전 최신 상태 확인(다른 운영자 변경 덮어쓰기 방지).
    const latest = await reload();
    if (latest && !sameCourts(courtDraftsFromPayload(latest), baseline)) {
      setNotice({ tone: 'warn', text: '화면을 연 뒤 다른 운영자가 코트를 바꿨습니다. 내 입력은 저장하지 않았습니다. ‘최신 코트 불러오기’로 확인한 뒤 다시 편집해 주세요.' });
      return;
    }
    // 목록에서 빠진 코트는 서버가 비활성으로 바꾼다(삭제하지 않음 — 과거 경기 참조 보존).
    await run(() => setFriendshipCourts({ eventId: payload.event.id, courts: check.courts }), { success: '코트를 저장했습니다.', onOk: () => setBaseline(drafts) });
  };

  return (
    <section className="fa-card fa-stack">
      <div className="fa-between"><h2 className="fa-ct">코트 · 그룹 배정</h2><span className="fa-lab">활성 {drafts.filter((d) => d.active).length}면</span></div>
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      {closed && <LockLine>종료 · 보존된 행사는 코트를 바꿀 수 없습니다.</LockLine>}
      {drafts.length === 0 && <p className="fa-muted">등록된 코트가 없습니다. 실제 코트 번호로 추가해 주세요.</p>}
      <div style={{ display: 'flex', flexDirection: 'column', border: drafts.length ? '1px solid var(--fa-line-soft)' : 0, borderRadius: 10, overflow: 'hidden' }}>
        {drafts.map((d, i) => {
          const no = Number(d.court_no);
          const locked = playing.has(no) && String(no) === d.court_no && baseline.some((b) => b.court_no === d.court_no);
          const issue = check.issues.find((x) => x.index === i) ?? check.warnings.find((x) => x.index === i);
          return (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '84px minmax(0, 1fr) auto', alignItems: 'center', gap: 8, minHeight: 64, padding: '6px 10px', borderBottom: '1px solid var(--fa-bg)', background: locked ? '#FFFDF5' : '#FFFFFF' }}>
              <label style={{ display: 'flex', flexDirection: 'column', lineHeight: 1, gap: 2 }}>
                <span className="fa-num" style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.16em', color: 'var(--fa-text-3)' }}>COURT</span>
                <input className="fa-inp fa-num" style={{ minHeight: 40, fontSize: 22, fontWeight: 800, padding: '0 8px' }} inputMode="numeric" aria-label={`코트 번호 ${i + 1}`}
                  value={d.court_no} disabled={closed || locked} onChange={(ev) => update(i, { court_no: ev.target.value.replace(/[^\d]/g, '').slice(0, 2) })} />
              </label>
              <div style={{ minWidth: 0 }}>
                {split ? (
                  <div className="fa-seg fa-seg--dark" style={{ padding: 3, gap: 3 }} role="group" aria-label={`코트 ${d.court_no} 그룹`}>
                    {GROUPS.map((g) => (
                      <button key={g} type="button" style={{ minHeight: 38, fontSize: 14 }} aria-pressed={d.group === g} disabled={closed || locked} onClick={() => update(i, { group: d.group === g ? null : g })}>{g}조</button>
                    ))}
                  </div>
                ) : <span className="fa-hint">{d.group ? `${d.group}조 배정(통합 운영에서는 쓰지 않음)` : '통합 운영 · 그룹 없음'}</span>}
                {issue && <span className={issue.code === 'split_no_group' ? 'fa-hint' : 'fa-err-text'} style={{ display: 'block', marginTop: 4, color: issue.code === 'split_no_group' ? 'var(--fa-warn)' : undefined }}>{issue.message}</span>}
                {locked && <span className="fa-lock" style={{ display: 'flex', marginTop: 4 }}>경기 중 — 그룹 · 사용 여부 변경 불가</span>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                <button type="button" className="fa-switch" role="switch" aria-checked={d.active} aria-label={`코트 ${d.court_no} 사용`} disabled={closed || locked} onClick={() => update(i, { active: !d.active })} />
                <button type="button" className="fa-btn fa-btn--s fa-btn--sm" style={{ minHeight: 32, fontSize: 12 }} disabled={closed || locked} onClick={() => setDrafts((list) => list.filter((_, j) => j !== i))}>빼기</button>
              </div>
            </div>
          );
        })}
      </div>
      {!closed && (
        <div className="fa-row fa-wrap">
          <button type="button" className="fa-btn fa-btn--s" onClick={add} disabled={drafts.length >= 20}>+ 코트 추가</button>
          {dirty && <button type="button" className="fa-btn fa-btn--s" onClick={() => { setDrafts(baseline); setNotice(null); }}>되돌리기</button>}
          {!dirty && !sameCourts(baseline, serverDrafts) && <button type="button" className="fa-btn fa-btn--s" onClick={() => { setBaseline(serverDrafts); setDrafts(serverDrafts); }}>최신 코트 불러오기</button>}
          <button type="button" className="fa-btn fa-btn--p" style={{ marginLeft: 'auto' }} disabled={!dirty || !check.ok || busy} onClick={() => { void save(); }}>{busy && <Spinner />}코트 저장</button>
        </div>
      )}
      <p className="fa-muted">실제 코트 번호를 그대로 씁니다(1~20 · 순서로 번호를 만들지 않음). 목록에서 뺀 코트는 비활성으로 바뀌고 과거 경기 기록은 남습니다. 진행 중 경기가 있는 코트는 그룹 · 사용 여부를 바꿀 수 없습니다.</p>
    </section>
  );
}

export default function SettingsView() {
  const { payload } = useConsole();
  if (!payload) return null;
  // key: 다른 행사로 바뀌면 폼을 새로 만든다.
  return <EventSettings key={payload.event.id} payload={payload} />;
}
