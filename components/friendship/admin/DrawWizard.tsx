'use client';

// D4-04 대진표 등록 5단계 — 경기이사가 작성한 대진을 '그대로' 등록한다(자동 대진 생성 없음).
//   1 붙여넣기 → 2 파싱 미리보기 → 3 선수 매칭 → 4 순서 · 규칙 검증 → 5 최종 등록(replace_draw)
//   ⚠ 파싱 · 매칭 · 검증 · 저장 데이터는 F2 모듈을 그대로 쓴다(pasteParser · nameMatch). 화면에서 규칙을 다시 만들지 않는다.
//   ⚠ 순서 · 라운드 · 번호 · 팀 구성을 바꾸지 않는다. 비슷한 이름 자동 연결 · 선수 자동 생성 · 그룹 추정 없음.
//   ⚠ '같은 라운드 같은 선수'는 F3 에서 저장을 막는다(adminConsole.reviewDraw). 서버 replace_draw 는 이를 검사하지 않는다 —
//     클라이언트 차단일 뿐 DB 무결성 보장은 아니다(서버 보완은 별도 SQL 후보).

import React from 'react';
import type { AdminEventPayload, DrawMatchInput } from '@/lib/friendship/types';
import { parseDrawPaste, type PasteParseResult } from '@/lib/friendship/pasteParser';
import { buildDrawPayload, normalizeName, playersFromAdminPayload, validateDraw, type KindMode, type MatchablePlayer, type NameMatch, type NameOverrides, type SeqMode } from '@/lib/friendship/nameMatch';
import { replaceFriendshipDraw } from '@/lib/friendship/adminService';
import { DRAW_CODE_TEXT, drawReplaceState, reviewDraw } from '@/lib/friendship/adminConsole';
import { useConsole, useConsoleWrite } from './ConsoleContext';
import { NoticeBar } from './FaShell';
import { Alert, ConfirmModal, IcLock, PlayerToken, Spinner, Tag } from './ui';

const STEPS = ['붙여넣기', '파싱 미리보기', '선수 매칭', '순서 · 규칙 검증', '최종 등록'];
const STATUS_TEXT: Record<string, string> = { waiting: '대기', playing: '진행', complete: '완료', cancelled: '취소' };

function Stepper({ cur, errAt }: { cur: number; errAt: number | null }) {
  return (
    <ol className="fa-steps" aria-label="대진 등록 단계">
      {STEPS.map((s, i) => {
        const n = i + 1;
        const done = n < cur;
        const on = n === cur;
        const err = errAt === n;
        const col = err ? 'var(--fa-err)' : on ? 'var(--fa-primary)' : done ? 'var(--fa-ok)' : 'var(--fa-text-4)';
        return (
          <li key={s} className="fa-step" aria-current={on ? 'step' : undefined} style={err ? { borderColor: col } : undefined}>
            <span className="fa-step-n" style={{ background: done || on || err ? col : undefined }}>{done ? '✓' : err ? '!' : n}</span>
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span className="fa-num" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.14em', color: 'var(--fa-text-3)' }}>STEP {n}</span>
              <span className="fa-step-l" style={{ color: on || err ? col : 'var(--fa-text)' }}>{s}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const pTok = (byId: Map<string, MatchablePlayer>, id: string, size = 14) => {
  const p = byId.get(id);
  return p ? <PlayerToken name={p.displayName} clubCode={p.clubCode} stars={p.starLevel} size={size} /> : <span>{id}</span>;
};

/** 등록된 대진(읽기 전용 · 원문 순서 = round, seq). */
export function CurrentDraw({ payload, limit }: { payload: AdminEventPayload; limit?: number }) {
  const byId = new Map(playersFromAdminPayload(payload).map((p) => [p.id, p]));
  const ms = limit ? payload.matches.slice(0, limit) : payload.matches;
  if (!payload.matches.length) return <p className="fa-muted">등록된 대진이 없습니다.</p>;
  return (
    <div className="fa-tbwrap">
      <table className="fa-tb">
        <thead><tr><th>R</th><th>조</th><th>#</th><th>팀 1</th><th>팀 2</th><th>구분</th><th>상태</th></tr></thead>
        <tbody>
          {ms.map((m) => (
            <tr key={m.id}>
              <td>R{m.round}</td><td>{m.group_label ?? '—'}</td><td className="fa-num" style={{ fontSize: 16, fontWeight: 800 }}>#{m.seq}</td>
              <td><div className="fa-stack" style={{ gap: 2 }}>{pTok(byId, m.t1p1)}{pTok(byId, m.t1p2)}</div></td>
              <td><div className="fa-stack" style={{ gap: 2 }}>{pTok(byId, m.t2p1)}{pTok(byId, m.t2p2)}</div></td>
              <td>{m.kind === 'club_battle' ? <b style={{ color: 'var(--fa-star)' }}>클럽 대항</b> : '혼합'}</td>
              <td><Tag tone={m.status === 'complete' ? 'navy' : m.status === 'playing' ? 'live' : m.status === 'cancelled' ? 'mute' : 'info'}>{STATUS_TEXT[m.status]}</Tag></td>
            </tr>
          ))}
        </tbody>
      </table>
      {limit && payload.matches.length > limit && <p className="fa-hint" style={{ padding: 8 }}>… {payload.matches.length - limit}경기 더</p>}
    </div>
  );
}

const MATCH_TONE: Record<NameMatch['status'], ['ok' | 'err' | 'warn', string]> = {
  matched: ['ok', '일치'], inactive: ['err', '비활성 선수'], ambiguous: ['err', '확인 필요 · 후보 여러 명'],
  needs_confirm: ['err', '확인 필요'], unmatched: ['err', '등록되지 않은 선수'], empty: ['err', '빈 칸'],
};

export default function DrawWizard() {
  const { payload, slug, reload } = useConsole();
  const { run, busy, notice, setNotice } = useConsoleWrite();
  const [step, setStep] = React.useState(1);
  const [text, setText] = React.useState('');
  const [seqMode, setSeqMode] = React.useState<SeqMode>('as_written');
  const [kindMode, setKindMode] = React.useState<KindMode>('from_text');
  const [overrides, setOverrides] = React.useState<NameOverrides>({});
  const [parsed, setParsed] = React.useState<PasteParseResult | null>(null);
  const [confirm, setConfirm] = React.useState(false);
  const [saved, setSaved] = React.useState<{ count: number } | null>(null);
  const [lastSent, setLastSent] = React.useState<DrawMatchInput[] | null>(null);

  const players = React.useMemo(() => (payload ? playersFromAdminPayload(payload) : []), [payload]);
  const byId = React.useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const validation = React.useMemo(() => (parsed && payload ? validateDraw(parsed, players, {
    kindMode, seqMode, overrides, opsMode: payload.event.ops_mode,
    courtGroups: payload.courts.filter((k) => k.active).map((k) => k.group_label),
  }) : null), [parsed, players, kindMode, seqMode, overrides, payload]);
  const review = React.useMemo(() => (validation ? reviewDraw(validation, players) : null), [validation, players]);

  if (!payload) return null;
  const replace = drawReplaceState(payload);
  const existing = payload.matches.length;

  if (!replace.allowed && !saved) {
    return (
      <>
        <Alert tone="warn"><b>대진표를 교체할 수 없습니다.</b> {replace.reason}</Alert>
        <section className="fa-card fa-stack">
          <h2 className="fa-ct">지금 할 수 있는 일</h2>
          <p className="fa-muted">대기 경기 추가 · 수정 · 취소와 결과 정정은 경기 운영 화면(F4)에서 제공합니다. 진행 중 대진 전체 교체는 허용하지 않습니다.</p>
        </section>
        <section className="fa-card fa-stack"><h2 className="fa-ct">등록된 대진 (읽기 전용)</h2><CurrentDraw payload={payload} /></section>
      </>
    );
  }

  const analyze = () => {
    setParsed(parseDrawPaste(text));
    setSaved(null);
    setStep(2);
  };
  const blockersAtStep = (n: number) => {
    if (!validation || !review) return false;
    if (n === 2) return !!parsed && (parsed.unparsed.length > 0 || parsed.rows.some((r) => r.issues.length) || parsed.rows.length === 0);
    if (n === 3) return validation.names.some((m) => m.status !== 'matched');
    if (n === 4) return !review.canSave;
    return false;
  };
  const errAt = [2, 3, 4].find((n) => n <= step && blockersAtStep(n)) ?? null;
  const built = validation && review?.canSave ? buildDrawPayload(validation) : null;

  const save = async () => {
    if (!built || !built.ok || busy) return;
    const matches = built.matches;
    setLastSent(matches);
    await run(() => replaceFriendshipDraw({ eventId: payload.event.id, matches }), {
      onOk: () => { setSaved({ count: matches.length }); setConfirm(false); setStep(1); setText(''); setParsed(null); setOverrides({}); },
      onFail: () => setConfirm(false),
    });
  };
  /** 응답 유실 후: 서버 대진이 보낸 것과 같은지 재조회로 판정(다시 저장하라고 하지 않는다). */
  const verifyDraw = async () => {
    const p = await reload();
    if (!p || !lastSent) { setNotice({ tone: 'warn', text: '행사 정보를 다시 불러오지 못했습니다. 연결을 확인해 주세요.' }); return; }
    const sig = (xs: Array<{ round: number; seq: number; group: string | null; t: string[] }>) => JSON.stringify(xs.map((x) => [x.round, x.seq, x.group, x.t]));
    const server = p.matches.map((m) => ({ round: m.round, seq: m.seq, group: m.group_label, t: [m.t1p1, m.t1p2, m.t2p1, m.t2p2] }));
    const sent = lastSent.map((m) => ({ round: m.round, seq: m.seq, group: m.group, t: [...m.team1, ...m.team2] }));
    if (sig(server) === sig(sent)) {
      setSaved({ count: sent.length });
      setNotice({ tone: 'ok', text: `반영 확인됨 — 서버 대진이 보낸 ${sent.length}경기와 같습니다.` });
      setStep(1); setText(''); setParsed(null); setOverrides({});
    } else {
      setNotice({ tone: 'warn', text: '반영되지 않았습니다(서버 대진이 보낸 내용과 다름). 내용을 확인한 뒤 다시 등록할 수 있습니다.' });
    }
  };

  const go = (n: number) => { setStep(n); setNotice(null); };
  const tagRow = (items: Array<[string, 'ok' | 'mute' | 'err' | 'info' | 'warn']>) => (
    <div className="fa-row fa-wrap">{items.map(([t, tone]) => <Tag key={t} tone={tone}>{t}</Tag>)}</div>
  );

  return (
    <>
      <Stepper cur={step} errAt={errAt} />
      <Alert tone="info"><span className="fa-mobile-only">대진 등록은 PC 화면(넓은 표)을 권장합니다. </span>경기이사가 작성한 대진을 그대로 등록합니다 — 자동 대진 생성 · 비슷한 이름 자동 연결 · 선수 자동 생성 · 순서 변경을 하지 않습니다.</Alert>
      {saved && <Alert tone="ok" live><b>대진 {saved.count}경기를 등록했습니다.</b> 공개 화면 · 대시보드에 바로 반영됩니다.</Alert>}
      <NoticeBar notice={notice} onVerify={() => { void verifyDraw(); }} onClose={() => setNotice(null)} />

      {step === 1 && (
        <div className="fa-split">
          <section className="fa-card fa-stack" style={{ order: 2 }}>
            <h2 className="fa-ct">읽는 방식</h2>
            <div className="fa-fld"><span className="fa-lab">경기 번호</span>
              <div className="fa-stack" style={{ gap: 6 }}>
                {([['as_written', '쓰인 번호 그대로', '번호가 없거나 겹치면 등록 불가'], ['line_order', '줄 순서대로 1, 2, 3…', '라운드마다 번호를 다시 쓴 대진용 · 순서 유지']] as Array<[SeqMode, string, string]>).map(([v, t, s]) => (
                  <button key={v} type="button" role="radio" aria-checked={seqMode === v} className="fa-opt" onClick={() => setSeqMode(v)}>
                    <span className="fa-dot" /><span style={{ display: 'flex', flexDirection: 'column' }}><b style={{ fontSize: 14 }}>{t}</b><span className="fa-hint">{s}</span></span>
                  </button>
                ))}
              </div>
            </div>
            <div className="fa-fld"><span className="fa-lab">경기 구분 (혼합 / 클럽 대항)</span>
              <div className="fa-seg" role="group" aria-label="경기 구분">
                <button type="button" aria-pressed={kindMode === 'from_text'} onClick={() => setKindMode('from_text')}>표시대로</button>
                <button type="button" aria-pressed={kindMode === 'from_clubs'} onClick={() => setKindMode('from_clubs')}>클럽 구성</button>
                <button type="button" aria-pressed={kindMode === 'all_mixed'} onClick={() => setKindMode('all_mixed')}>모두 혼합</button>
              </div>
              <span className="fa-hint">‘[대항]’ 표시를 읽습니다. ‘클럽 구성’은 표시와 클럽 구성이 다르면 오류로 막습니다.</span>
            </div>
            <div className="fa-fld"><span className="fa-lab">현재 등록된 대진</span><span style={{ fontSize: 14, fontWeight: 800 }}>{existing ? `${existing}경기 (교체 시 모두 삭제 후 새로 등록)` : '없음'}</span></div>
            {existing > 0 && <details className="fa-more"><summary>등록된 대진 보기</summary><CurrentDraw payload={payload} /></details>}
          </section>
          <section className="fa-card fa-stack" style={{ order: 1 }}>
            <div className="fa-between"><h2 className="fa-ct">대진표 붙여넣기</h2><span className="fa-hint">카카오톡 · 엑셀 · 메모 그대로</span></div>
            <textarea className="fa-ta" style={{ minHeight: 360 }} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="대진표 원문"
              placeholder={'예)\n1라운드 A조\n1. 선수1 선수2 vs 선수3 선수4\n2. …'} />
            <p className="fa-muted">카카오톡 이름 · 시간 머리말과 날짜 구분선은 자동으로 무시합니다. 경기 줄의 순서는 바꾸지 않습니다. 원문은 단계를 오가도 그대로 남습니다.</p>
            <div className="fa-row">
              <button type="button" className="fa-btn fa-btn--s" onClick={() => setText('')} disabled={!text}>지우기</button>
              <button type="button" className="fa-btn fa-btn--p" style={{ marginLeft: 'auto', minWidth: 180 }} disabled={!text.trim()} onClick={analyze}>분석하기 →</button>
            </div>
          </section>
        </div>
      )}

      {step === 2 && parsed && (
        <>
          {tagRow([
            [`경기 줄 ${parsed.rows.length}`, parsed.rows.length ? 'ok' : 'err'],
            [`무시 ${parsed.ignored.length}줄`, 'mute'],
            ...(parsed.unparsed.length ? [[`해석 불가 ${parsed.unparsed.length}줄`, 'err'] as [string, 'err']] : []),
            [`줄 오류 ${parsed.rows.filter((r) => r.issues.length).length}`, parsed.rows.some((r) => r.issues.length) ? 'err' : 'ok'],
          ])}
          {parsed.unparsed.map((u) => (
            <Alert key={u.lineNo} tone="err"><b>해석할 수 없는 줄 ({u.lineNo}번 줄)</b> · <span className="fa-mono">{u.raw}</span> — {u.note}. 경기 줄이 아니면 원문에서 지우고, 경기라면 형식을 고쳐 주세요.</Alert>
          ))}
          <section className="fa-card fa-card--flush">
            <div className="fa-tbwrap">
              <table className="fa-tb">
                <thead><tr><th>원문 줄</th><th>라운드</th><th>조</th><th>경기 번호</th><th>팀 1</th><th>팀 2</th><th>구분</th><th>읽기</th></tr></thead>
                <tbody>
                  {parsed.rows.map((r) => (
                    <tr key={r.lineNo} className={r.issues.length ? 'fa-tr-err' : r.timeText ? 'fa-tr-warn' : undefined}>
                      <td className="fa-mono">{r.lineNo}</td>
                      <td>{r.round !== null ? `R${r.round}` : '—'}</td>
                      <td>{r.group ?? '—'}</td>
                      <td className="fa-num" style={{ fontSize: 16, fontWeight: 800 }}>{r.seq !== null ? `#${r.seq}` : '—'}</td>
                      <td style={{ fontWeight: 800 }}>{r.team1.filter(Boolean).join(' · ') || '—'}</td>
                      <td style={{ fontWeight: 800 }}>{r.team2.filter(Boolean).join(' · ') || '—'}</td>
                      <td>{r.kindHint === 'club_battle' ? <b style={{ color: 'var(--fa-star)' }}>대항</b> : r.kindHint === 'mixed' ? '혼합' : '—'}</td>
                      <td>{r.issues.length ? r.issues.map((i) => <Tag key={i.code} tone="err">{DRAW_CODE_TEXT[i.code] ?? i.code}</Tag>) : r.timeText ? <Tag tone="warn">시간 ‘{r.timeText}’ 무시</Tag> : <Tag tone="ok">정상</Tag>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="fa-row fa-wrap">
            <button type="button" className="fa-btn fa-btn--s" onClick={() => go(1)}>← 원문 수정</button>
            <button type="button" className="fa-btn fa-btn--p" style={{ marginLeft: 'auto', minWidth: 180 }} onClick={() => go(3)} disabled={!parsed.rows.length}>선수 매칭 →</button>
          </div>
        </>
      )}

      {step === 3 && validation && (
        <>
          {tagRow([
            [`일치 ${validation.names.filter((m) => m.status === 'matched').length}`, 'ok'],
            ...(['unmatched', 'needs_confirm', 'ambiguous', 'inactive', 'empty'] as NameMatch['status'][]).map((s) => {
              const n = validation.names.filter((m) => m.status === s).length;
              return n ? [`${MATCH_TONE[s][1]} ${n}`, 'err'] as [string, 'err'] : null;
            }).filter((x): x is [string, 'err'] => !!x),
          ])}
          <section className="fa-card fa-card--flush">
            <div className="fa-tbwrap">
              <table className="fa-tb">
                <thead><tr><th>대진표 이름</th><th>등장</th><th>매칭 결과</th><th>연결 선수 · 직접 선택</th></tr></thead>
                <tbody>
                  {[...validation.names].sort((a, b) => Number(a.status === 'matched') - Number(b.status === 'matched')).map((m) => {
                    const lines = validation.rows.filter((r) => r.slots.some((s) => s.match.key === m.key && s.match.input === m.input)).map((r) => r.row.lineNo);
                    const [tone, label] = MATCH_TONE[m.status];
                    const k = normalizeName(m.input);
                    const choices = m.status === 'ambiguous' || m.status === 'needs_confirm' ? m.candidates.filter((c) => c.active) : m.status === 'unmatched' ? players.filter((p) => p.active) : [];
                    const overridden = overrides[k];
                    return (
                      <tr key={`${m.key}|${m.input}`} className={m.status === 'matched' ? undefined : 'fa-tr-err'}>
                        <td style={{ fontWeight: 900, fontSize: 15 }}>{m.input || '(빈 칸)'}</td>
                        <td className="fa-hint">{lines.length}경기 · 줄 {lines.slice(0, 4).join(', ')}{lines.length > 4 ? '…' : ''}</td>
                        <td><Tag tone={m.source === 'override' ? 'info' : tone}>{m.source === 'override' ? '직접 선택' : label}</Tag></td>
                        <td>
                          {m.playerId ? pTok(byId, m.playerId) : null}
                          {m.status === 'inactive' && <span className="fa-hint"> 선수 관리에서 활성화해야 합니다(자동 활성화 없음)</span>}
                          {m.status === 'unmatched' && <span className="fa-hint" style={{ display: 'block' }}>비슷한 이름이 있어도 자동 연결하지 않습니다. 선수 관리에서 등록하거나 아래에서 직접 고르세요.</span>}
                          {(choices.length > 0 || overridden) && (
                            <select className="fa-inp" style={{ minHeight: 40, fontSize: 14, marginTop: 4, maxWidth: 320 }} value={overridden ?? ''} aria-label={`${m.input} 연결 선수 선택`}
                              onChange={(e) => setOverrides((o) => { const n = { ...o }; if (e.target.value) n[k] = e.target.value; else delete n[k]; return n; })}>
                              <option value="">{overridden ? '선택 취소' : '선수 직접 선택…'}</option>
                              {(choices.length ? choices : players.filter((p) => p.active)).map((p) => <option key={p.id} value={p.id}>{p.displayName} · {p.clubCode ?? ''}{p.group ? ` · ${p.group}조` : ''}</option>)}
                            </select>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <Alert tone="info">직접 선택한 연결은 이번 등록에만 적용됩니다. 같은 이름은 행사 안에서 1명만 등록할 수 있어(공백 · 대소문자 무시) 동명이인은 표시 이름을 구분해 등록합니다.</Alert>
          <div className="fa-row fa-wrap">
            <button type="button" className="fa-btn fa-btn--s" onClick={() => go(2)}>← 미리보기</button>
            {blockersAtStep(3) && <span className="fa-err-text">매칭 오류가 남아 있습니다 — 다음 단계에서 등록이 막힙니다</span>}
            <button type="button" className="fa-btn fa-btn--p" style={{ marginLeft: 'auto', minWidth: 180 }} onClick={() => go(4)}>순서 · 규칙 검증 →</button>
          </div>
        </>
      )}

      {step === 4 && validation && review && (
        <>
          <div className="fa-split" style={{ gridTemplateColumns: undefined }}>
            <section className="fa-card fa-stack" style={{ order: 2 }}>
              <h2 className="fa-ct">라운드 · 그룹 구성</h2>
              <div className="fa-tbwrap">
                <table className="fa-tb">
                  <thead><tr><th>라운드</th><th>조별 경기</th><th>대항</th></tr></thead>
                  <tbody>{review.stats.byRoundGroup.map((r) => (
                    <tr key={r.round}><td>R{r.round}</td><td>{Object.entries(r.byGroup).map(([g, n]) => `${g === '-' ? '조 없음' : `${g}조`} ${n}`).join(' · ')}</td><td>{r.battle}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="fa-hint">경기 {review.stats.matches} · 혼합 {review.stats.byKind.mixed} · 대항 {review.stats.byKind.club_battle}{review.stats.byKind.unknown ? ` · 미정 ${review.stats.byKind.unknown}` : ''}</p>
              <div className="fa-fld"><span className="fa-lab">클럽별 출전 선수</span><span style={{ fontSize: 14, fontWeight: 800 }}>{Object.entries(review.stats.byClub).map(([c, n]) => `${c} ${n}명`).join(' · ') || '—'}</span></div>
              <details className="fa-more"><summary>선수별 예정 경기 수 ({review.stats.perPlayer.length}명)</summary>
                <div className="fa-tbwrap"><table className="fa-tb"><tbody>{review.stats.perPlayer.map((p) => (
                  <tr key={p.playerId}><td><PlayerToken name={p.name} clubCode={p.clubCode} size={14} /></td><td>{p.group ? `${p.group}조` : ''}</td><td className="fa-num" style={{ fontWeight: 800 }}>{p.count}</td></tr>
                ))}</tbody></table></div>
                <p className="fa-hint">경기 수 편차는 확인용입니다. 균등 배정을 강제하지 않습니다.</p>
              </details>
              {review.stats.unassigned.length > 0 && (
                <Alert tone="warn"><b>경기 배정이 없는 활성 선수 {review.stats.unassigned.length}명</b> · {review.stats.unassigned.map((p) => p.name).join(', ')}</Alert>
              )}
              <Alert tone="info">입력된 경기 순서를 그대로 저장합니다. 정렬 · 재배치 · 자동 보정 없음.</Alert>
            </section>
            <section className="fa-card fa-stack" style={{ order: 1 }}>
              <div className="fa-between"><h2 className="fa-ct">등록을 막는 오류</h2><Tag tone={review.blockers.length ? 'err' : 'ok'}>{review.blockers.length}건</Tag></div>
              {review.blockers.length === 0 && <Alert tone="ok">등록을 막는 오류가 없습니다.</Alert>}
              {review.blockers.map((b, i) => (
                <Alert key={`${b.code}${i}`} tone="err"><b>{b.lineNos.length ? `줄 ${b.lineNos.slice(0, 6).join(', ')}${b.lineNos.length > 6 ? '…' : ''}` : '전체'}</b> {DRAW_CODE_TEXT[b.code] ?? b.code}{b.detail ? ` — ${b.detail}` : ''}</Alert>
              ))}
              <div className="fa-between" style={{ marginTop: 6 }}><h2 className="fa-ct">확인 필요 (등록은 가능)</h2><Tag tone={review.warnings.length ? 'warn' : 'ok'}>{review.warnings.length}건</Tag></div>
              {review.warnings.map((w, i) => (
                <Alert key={`${w.code}${i}`} tone="warn"><b>{w.lineNos.length ? `줄 ${w.lineNos.slice(0, 6).join(', ')}${w.lineNos.length > 6 ? '…' : ''}` : '전체'}</b> {DRAW_CODE_TEXT[w.code] ?? w.code}{w.detail ? ` — ${w.detail}` : ''}</Alert>
              ))}
              <p className="fa-hint">같은 라운드에 같은 선수가 두 번 나오면 이 화면에서 등록을 막습니다(당일 경기 추가 · 수정 서버 규칙과 같음).</p>
            </section>
          </div>
          <div className="fa-row fa-wrap">
            <button type="button" className="fa-btn fa-btn--s" onClick={() => go(3)}>← 선수 매칭</button>
            {!review.canSave && <span className="fa-err-text">오류 {review.blockers.length}건 · 원문을 고친 뒤 다시 분석하세요</span>}
            {!review.canSave && <button type="button" className="fa-btn fa-btn--s" onClick={() => go(1)}>원문 수정</button>}
            <button type="button" className="fa-btn fa-btn--p" style={{ marginLeft: 'auto', minWidth: 180 }} disabled={!review.canSave} onClick={() => go(5)}>
              {!review.canSave && <IcLock c="#94A3B8" s={14} />}최종 등록 →
            </button>
          </div>
        </>
      )}

      {step === 5 && built && built.ok && review && (
        <>
          <div className="fa-kpi" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <div><span>경기</span><b>{built.matches.length}</b></div>
            <div><span>라운드</span><b>{review.stats.rounds.length}</b></div>
            <div><span>그룹</span><b style={{ fontSize: 20 }}>{Object.entries(payloadGroups(built.matches)).map(([g, n]) => `${g} ${n}`).join(' · ') || '없음'}</b></div>
            <div><span>구분</span><b style={{ fontSize: 20 }}>혼합 {review.stats.byKind.mixed} · 대항 {review.stats.byKind.club_battle}</b></div>
          </div>
          <Alert tone="ok"><b>오류 0건</b> · 선수 {review.stats.perPlayer.length}명 모두 연결 · 입력 순서 그대로 · 자동 생성 선수 없음</Alert>
          <section className="fa-card fa-stack">
            <h2 className="fa-ct">등록될 대진 (원문 순서)</h2>
            <div className="fa-tbwrap">
              <table className="fa-tb">
                <thead><tr><th>R</th><th>조</th><th>#</th><th>팀 1</th><th>팀 2</th><th>구분</th></tr></thead>
                <tbody>{built.matches.map((m, i) => (
                  <tr key={i}><td>R{m.round}</td><td>{m.group ?? '—'}</td><td className="fa-num" style={{ fontSize: 16, fontWeight: 800 }}>#{m.seq}</td>
                    <td><div className="fa-stack" style={{ gap: 2 }}>{pTok(byId, m.team1[0])}{pTok(byId, m.team1[1])}</div></td>
                    <td><div className="fa-stack" style={{ gap: 2 }}>{pTok(byId, m.team2[0])}{pTok(byId, m.team2[1])}</div></td>
                    <td>{m.kind === 'club_battle' ? <b style={{ color: 'var(--fa-star)' }}>클럽 대항</b> : '혼합'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </section>
          <div className="fa-row fa-wrap">
            <button type="button" className="fa-btn fa-btn--s" onClick={() => go(4)}>← 검증</button>
            <button type="button" className="fa-btn fa-btn--p" style={{ marginLeft: 'auto', minWidth: 200 }} disabled={busy} onClick={() => setConfirm(true)}>{busy && <Spinner />}대진 등록</button>
          </div>
        </>
      )}

      {confirm && built && built.ok && (
        <ConfirmModal
          title={existing ? '기존 대진표를 교체합니다' : '대진표를 등록합니다'}
          danger={existing > 0}
          typeWord={existing ? '교체' : undefined}
          busy={busy}
          confirmLabel={existing ? `${built.matches.length}경기로 교체 등록` : `${built.matches.length}경기 등록`}
          rows={[
            ...(existing ? [['지금 등록된 경기', `${existing}경기 → 모두 삭제`] as [string, string]] : []),
            ['새로 등록할 경기', `${built.matches.length}경기`],
            ['진행 · 완료 경기', '0건 · 교체 가능'],
            ['공개 화면', payload.event.status === 'draft' ? '비공개(준비 단계)' : 'DRAW · MY MATCH · 전광판 즉시 변경'],
          ]}
          onCancel={() => setConfirm(false)}
          onConfirm={() => { void save(); }}
        >
          <p className="fa-muted">{existing ? '이미 ‘내 경기’를 확인한 참가자에게 대진 변경을 알려 주세요. 되돌리기 기능은 없습니다.' : '등록 후에도 ‘진행 중’ 전환 전까지는 다시 교체할 수 있습니다.'}</p>
        </ConfirmModal>
      )}
      <p className="fa-hint">행사 주소: {slug}</p>
    </>
  );
}

function payloadGroups(ms: DrawMatchInput[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of ms) if (m.group) out[m.group] = (out[m.group] ?? 0) + 1;
  return out;
}
