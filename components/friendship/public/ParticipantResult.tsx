'use client';

// F11 — 참가자 개인 입력 링크 · 최초 결과 입력(MY MATCH 안에서만).
// F24 — TEYEON 회원 로그인 입력 추가(useMemberAuth · 서버 friendship_member_*). 회원 인증이 있으면 링크보다 우선한다.
//   권한 = 서버가 판정하는 로그인 계정 연결(F24) 또는 운영진이 발급한 개인 링크(#pass=…, 기존).
//   MY PLAYER 선택은 조회 편의일 뿐 권한이 아니다.
//   · 링크는 URL 해시로 받고 즉시 주소에서 지운다(서버 · Referrer · 분석 경로에 남지 않음). 이 기기 localStorage(행사별)에만 보관.
//   · 서버가 매번 검증한다(whoami · submit). 화면의 버튼 노출은 안내일 뿐 — 최종 판정은 서버.
//   · 결과 제출은 자동 재시도하지 않는다. 응답을 잃으면 공개 데이터를 다시 읽어 저장 여부를 확인하고 안내한다.

import React from 'react';
import type { PublicEventPayload, PublicMatch } from '@/lib/friendship/types';
import { playerMap, sideOf } from '@/lib/friendship/publicModel';
import {
  parsePassFromHash, participantReasonMessage, participantSubmitResult, participantWhoAmI, passStorageKey,
  precheckParticipantScore, stripPassFromHash, type WhoAmI,
} from '@/lib/friendship/participantPass';
import {
  hasTeyeonSession, memberReasonMessage, memberSubmitResult, memberWhoAmI, precheckMemberScore, type MemberWhoAmI,
} from '@/lib/friendship/memberScoring';
import { PlayerName } from './PublicKit';
import { usePublicEvent } from './PublicContext';

type PassState =
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'valid'; token: string; who: WhoAmI }
  | { kind: 'invalid'; message: string }
  | { kind: 'offline'; token: string };

function readStore(key: string): string | null { try { return window.localStorage.getItem(key); } catch { return null; } }
function writeStore(key: string, v: string | null) { try { if (v) window.localStorage.setItem(key, v); else window.localStorage.removeItem(key); } catch { /* 저장소 차단 */ } }

/** 개인 입력 링크 상태. 해시에 새 링크가 있으면 그것을 우선(검증 후 저장). */
export function useParticipantPass(p: PublicEventPayload, onIdentified?: (playerId: string) => void) {
  const eventId = p.event.event_id ?? null;
  const key = passStorageKey(eventId, p.event.slug);
  const [state, setState] = React.useState<PassState>({ kind: 'none' });
  const identifiedRef = React.useRef(onIdentified);
  identifiedRef.current = onIdentified;

  const verify = React.useCallback(async (token: string, fromLink: boolean) => {
    if (!eventId) { setState({ kind: 'invalid', message: '행사 정보를 불러온 뒤 다시 시도해 주세요.' }); return; }
    setState({ kind: 'checking' });
    const r = await participantWhoAmI(eventId, token);
    if (r.ok) {
      writeStore(key, token);
      setState({ kind: 'valid', token, who: r.data });
      if (fromLink) identifiedRef.current?.(r.data.player_id);
      return;
    }
    if (r.reason === 'invalid_pass') {
      writeStore(key, null);
      setState({ kind: 'invalid', message: participantReasonMessage('invalid_pass') });
      return;
    }
    // 네트워크 등 — 링크를 지우지 않는다(다음에 다시 확인)
    setState({ kind: 'offline', token });
  }, [eventId, key]);

  React.useEffect(() => {
    let fromHash: string | null = null;
    try {
      fromHash = parsePassFromHash(window.location.hash);
      if (window.location.hash.includes('pass=')) {
        const rest = stripPassFromHash(window.location.hash);
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + rest);
      }
    } catch { /* noop */ }
    const stored = fromHash ?? readStore(key);
    if (stored) void verify(stored, !!fromHash);
  }, [key, verify]);

  const clear = React.useCallback(() => { writeStore(key, null); setState({ kind: 'none' }); }, [key]);
  const refresh = React.useCallback(async () => {
    if (state.kind === 'valid' || state.kind === 'offline') await verify(state.token, false);
  }, [state, verify]);
  return { state, clear, refresh, verify };
}

// ── F24 TEYEON 회원 로그인 인증 ─────────────────────────────────────────
export type MemberState =
  | { kind: 'none' }                              // 비로그인(회원 RPC 를 부르지 않음)
  | { kind: 'checking' }
  | { kind: 'member'; who: MemberWhoAmI }
  | { kind: 'not_linked'; reason: string }        // 로그인했지만 참가 선수와 연결 없음 · 탈회 · GUEST 등(서버 판정)
  | { kind: 'offline' };

/** 로그인 세션이 있으면 서버에 '내 선수'를 묻는다. 확인되면 onIdentified(선수 id) — 진입 때 1번만(이후 선수 변경은 조회 전용). */
export function useMemberAuth(p: PublicEventPayload, onIdentified?: (playerId: string) => void) {
  const eventId = p.event.event_id ?? null;
  const [state, setState] = React.useState<MemberState>({ kind: 'none' });
  const identifiedRef = React.useRef(onIdentified);
  identifiedRef.current = onIdentified;
  const announced = React.useRef(false);

  const check = React.useCallback(async () => {
    if (!eventId) return;
    if (!(await hasTeyeonSession())) { setState({ kind: 'none' }); return; }
    setState((s) => (s.kind === 'member' ? s : { kind: 'checking' }));
    const r = await memberWhoAmI(eventId);
    if (r.ok) {
      setState({ kind: 'member', who: r.data });
      if (!announced.current) { announced.current = true; identifiedRef.current?.(r.data.player_id); }
      return;
    }
    if (r.error) { setState({ kind: 'offline' }); return; }
    setState({ kind: 'not_linked', reason: r.reason });
  }, [eventId]);

  React.useEffect(() => { void check(); }, [check]);
  return { state, refresh: check };
}

export function MemberPanel({ member, selectedId }: { member: ReturnType<typeof useMemberAuth>; selectedId: string | null }) {
  const s = member.state;
  if (s.kind === 'none' || s.kind === 'checking') return null;
  if (s.kind === 'offline') {
    return (
      <div className="fp-alert" role="status" data-member-auth="offline">
        네트워크 문제로 TEYEON 회원 정보를 확인하지 못했습니다.
        <div style={{ marginTop: 6 }}><button type="button" className="fp-btn fp-btn--sm" onClick={() => { void member.refresh(); }}>다시 확인</button></div>
      </div>
    );
  }
  if (s.kind === 'not_linked') {
    return <p className="fp-muted" style={{ fontSize: 12 }} data-member-auth="not_linked">{memberReasonMessage(s.reason)} 경기 현황은 그대로 볼 수 있습니다.</p>;
  }
  return (
    <section className="fp-pass" aria-label="결과 입력 권한" data-member-auth="member">
      <div className="fp-pass-h"><span>TEYEON 회원 확인 · <b>{s.who.name}</b></span></div>
      <p className="fp-muted" style={{ fontSize: 12 }}>
        로그인한 계정으로 확인되었습니다. 내 경기가 끝나면 양 팀이 점수를 확인한 뒤 <b>한 분만</b> 결과를 입력합니다(이긴 팀 · 진 팀 모두 가능).
        {selectedId && selectedId !== s.who.player_id ? ' (지금 보고 있는 선수는 조회용입니다 — 입력은 본인 경기만 가능합니다.)' : ''}
      </p>
    </section>
  );
}

/** 결과 시트가 쓰는 입력 권한: 회원 로그인(F24) 또는 개인 링크(F11). */
export type ResultAuth =
  | { kind: 'member'; who: MemberWhoAmI }
  | { kind: 'pass'; token: string; who: WhoAmI };

/** 내(링크 선수) 진행 중 경기 — 공개 데이터 기준(최종 판정은 서버). */
export function playingMatchOf(p: PublicEventPayload, playerId: string): PublicMatch | null {
  return p.matches.find((m) => m.status === 'playing' && (m.team1.includes(playerId) || m.team2.includes(playerId))) ?? null;
}

export function PassPanel({ pass, selectedId }: { pass: ReturnType<typeof useParticipantPass>; selectedId: string | null }) {
  const s = pass.state;
  if (s.kind === 'none') return null;
  if (s.kind === 'checking') return <p className="fp-alert fp-alert--info" role="status">개인 입력 링크를 확인하고 있습니다…</p>;
  if (s.kind === 'invalid') {
    return (
      <div className="fp-alert fp-alert--err" role="alert">
        {s.message}
        <div style={{ marginTop: 6 }}><button type="button" className="fp-btn fp-btn--ghost" onClick={pass.clear}>닫기</button></div>
      </div>
    );
  }
  if (s.kind === 'offline') {
    return (
      <div className="fp-alert" role="status">
        네트워크 문제로 개인 입력 링크를 확인하지 못했습니다.
        <div style={{ marginTop: 6 }}><button type="button" className="fp-btn fp-btn--sm" onClick={() => { void pass.refresh(); }}>다시 확인</button></div>
      </div>
    );
  }
  const exp = s.who.expires_at ? new Date(s.who.expires_at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Seoul' }) : null;
  return (
    <section className="fp-pass" aria-label="결과 입력 권한">
      <div className="fp-pass-h">
        <span>결과 입력 권한 · <b>{s.who.name}</b></span>
        <button type="button" className="fp-btn fp-btn--ghost" onClick={pass.clear} aria-label="이 기기에서 결과 입력 권한 해제">이 기기에서 해제</button>
      </div>
      <p className="fp-muted" style={{ fontSize: 12 }}>
        운영진이 보낸 개인 링크로 확인되었습니다{exp ? ` · ${exp}까지 유효` : ''}. 내 경기가 끝나면 양 팀이 점수를 확인한 뒤 <b>한 분만</b> 결과를 입력합니다.
        {selectedId && selectedId !== s.who.player_id ? ' (지금 보고 있는 선수와 입력 권한 선수가 다릅니다 — 입력은 권한 선수의 경기만 가능합니다.)' : ''}
      </p>
    </section>
  );
}

type Phase = 'edit' | 'confirm' | 'saving' | { done: 'ok' | 'already' | 'unknown_saved' | 'unknown_not_saved'; s1: number; s2: number } | { err: string };

export function ResultSheet({ p, auth, match, onClose }: {
  p: PublicEventPayload; auth: ResultAuth; match: PublicMatch; onClose: () => void;
}) {
  const { reload, payload } = usePublicEvent();
  const map = playerMap(p);
  const meId = auth.who.player_id;
  const side = sideOf(match, meId);
  const mySide = (side?.team ?? 1) as 1 | 2;
  const win = p.event.win_score ?? null;
  const isMember = auth.kind === 'member';
  // 회원(F24): 이긴 팀 · 진 팀 모두 입력 → 0:0 에서 직접 맞춘다. 링크(F11): 승리팀 기준 기본값 유지.
  const [s1, setS1] = React.useState<number>(!isMember && mySide === 1 && win !== null ? win : 0);
  const [s2, setS2] = React.useState<number>(!isMember && mySide === 2 && win !== null ? win : 0);
  const [phase, setPhase] = React.useState<Phase>('edit');
  const busy = React.useRef(false);
  const pre = isMember ? precheckMemberScore(s1, s2, win) : precheckParticipantScore(s1, s2, mySide, win);
  const reasonText = (reason: string) => (isMember ? memberReasonMessage(reason, { winScore: win }) : participantReasonMessage(reason, { winScore: win }));
  const latestPayload = React.useRef(payload);
  latestPayload.current = payload;

  async function submit() {
    if (busy.current) return;   // 중복 클릭 방지
    busy.current = true;
    setPhase('saving');
    try {
      const eventId = p.event.event_id as string;
      // expected_version 은 서버가 알려 준 '지금 진행 중인 내 경기' 기준(공개 데이터에는 version 이 없다)
      const who = auth.kind === 'member' ? await memberWhoAmI(eventId) : await participantWhoAmI(eventId, auth.token);
      if (!who.ok) { setPhase({ err: reasonText(who.reason) }); return; }
      if (!who.data.playing || who.data.playing.match_id !== match.id) {
        // 다른 사람이 먼저 저장했을 수 있다 → 최신 공개 데이터로 완료 여부를 확인해 안내(재전송 없음)
        await reload();
        await new Promise((res) => setTimeout(res, 400));
        const cur = latestPayload.current?.matches.find((x) => x.id === match.id);
        if (cur && cur.status === 'complete') { setPhase({ done: 'already', s1: cur.score1 ?? NaN, s2: cur.score2 ?? NaN }); return; }
        setPhase({ err: reasonText('not_playing') });
        return;
      }
      const input = { eventId, matchId: match.id, score1: s1, score2: s2, expectedVersion: who.data.playing.version };
      const r = auth.kind === 'member' ? await memberSubmitResult(input) : await participantSubmitResult({ ...input, token: auth.token });
      if (r.ok) { setPhase({ done: 'ok', s1, s2 }); void reload(); return; }
      if (r.reason === 'already_complete') {
        const d = r.data ?? {};
        setPhase({ done: 'already', s1: Number(d.score1 ?? NaN), s2: Number(d.score2 ?? NaN) });
        void reload();
        return;
      }
      if (r.error) {
        // 응답 유실 · 네트워크 — 재전송하지 않고 공개 데이터로 저장 여부 확인
        await reload();
        await new Promise((res) => setTimeout(res, 400));
        const m = latestPayload.current?.matches.find((x) => x.id === match.id);
        if (m && m.status === 'complete') setPhase({ done: 'unknown_saved', s1: m.score1 ?? s1, s2: m.score2 ?? s2 });
        else setPhase({ done: 'unknown_not_saved', s1, s2 });
        return;
      }
      if (r.reason === 'stale' || r.reason === 'not_playing') void reload();
      setPhase({ err: reasonText(r.reason) });
    } finally {
      busy.current = false;
    }
  }

  const team = (t: 1 | 2) => (t === 1 ? match.team1 : match.team2);
  const stepper = (t: 1 | 2) => {
    const v = t === 1 ? s1 : s2; const set = t === 1 ? setS1 : setS2;
    return (
      <div className="fp-step">
        <button type="button" aria-label={`${t}팀 점수 내리기`} onClick={() => { set(Math.max(0, v - 1)); setPhase('edit'); }} disabled={phase === 'confirm' || phase === 'saving'}>−</button>
        <output aria-live="polite" aria-label={`${t}팀 점수`}>{v}</output>
        <button type="button" aria-label={`${t}팀 점수 올리기`} onClick={() => { set(Math.min(99, v + 1)); setPhase('edit'); }} disabled={phase === 'confirm' || phase === 'saving'}>+</button>
      </div>
    );
  };
  return (
    <div className="fp-sheet-bg" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && phase !== 'saving') onClose(); }}>
      <div className="fp-sheet" role="dialog" aria-modal="true" aria-label="경기 결과 입력">
        <div className="fp-sec"><h2>경기 결과 입력</h2><small className="fp-num">#{match.seq} · R{match.round}{match.court !== null ? ` · ${match.court}번 코트` : ''}</small></div>
        <ul className="fp-rules">
          <li>양 팀이 점수를 확인한 뒤 한 분만 입력해 주세요.</li>
          <li>{isMember ? 'TEYEON 참가자가 입력합니다(이긴 팀 · 진 팀 모두 가능).' : '경기에 출전한 선수가 입력합니다.'}</li>
          <li>저장 이후 수정은 운영진에게 요청해 주세요.</li>
        </ul>
        {typeof phase === 'object' && 'done' in phase ? (
          <div className={`fp-alert ${phase.done === 'unknown_not_saved' ? '' : 'fp-alert--ok'}`} role="status">
            {phase.done === 'ok' && <><b>저장 완료</b> · {phase.s1} : {phase.s2} — 경기 완료로 반영되었습니다. 내 기록 · LIVE · 순위 · 전광판이 곧 갱신됩니다.</>}
            {phase.done === 'already' && <>이미 결과가 저장된 경기입니다{Number.isFinite(phase.s1) ? ` (${phase.s1} : ${phase.s2})` : ''}. 수정이 필요하면 운영진에게 요청해 주세요.</>}
            {phase.done === 'unknown_saved' && <>응답을 받지 못했지만 <b>저장된 것을 확인</b>했습니다 · {phase.s1} : {phase.s2}.</>}
            {phase.done === 'unknown_not_saved' && <>저장 여부를 확인하지 못했습니다. 다시 보내지 말고 잠시 뒤 화면을 새로 고쳐 결과가 반영됐는지 먼저 확인해 주세요. 반영되지 않았다면 다시 입력하거나 운영진에게 알려 주세요.</>}
            <div style={{ marginTop: 8 }}><button type="button" className="fp-btn fp-btn--primary fp-btn--block" onClick={onClose}>닫기</button></div>
          </div>
        ) : (
          <>
            <div className="fp-score">
              {([1, 2] as const).map((t) => (
                <div key={t} className={`fp-score-row${t === mySide ? ' fp-score-row--me' : ''}`}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                    <small className="fp-muted" style={{ fontSize: 12, fontWeight: 900 }}>{t === mySide ? '우리 팀' : '상대 팀'}</small>
                    {team(t).map((id) => <PlayerName key={id} id={id} players={map} me={id === meId} />)}
                  </div>
                  {stepper(t)}
                </div>
              ))}
            </div>
            {win !== null && <p className="fp-muted" style={{ fontSize: 12 }}>이긴 팀 점수 = {win}점 · 동점은 운영진이 처리합니다.</p>}
            {!pre.ok && phase === 'edit' && (s1 > 0 || s2 > 0) && <p className="fp-alert" role="status">{reasonText(pre.reason)}</p>}
            {typeof phase === 'object' && 'err' in phase && <p className="fp-alert fp-alert--err" role="alert">{phase.err}</p>}
            {phase === 'confirm' || phase === 'saving' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <p className="fp-alert fp-alert--info"><b className="fp-num" style={{ fontSize: 20 }}>{s1} : {s2}</b> · <b data-result-outcome>{(mySide === 1 ? s1 > s2 : s2 > s1) ? '우리 팀 승' : '우리 팀 패'}</b> — 저장하면 참가자는 수정할 수 없습니다.</p>
                <button type="button" className="fp-btn fp-btn--primary fp-btn--block" onClick={() => { void submit(); }} disabled={phase === 'saving'}>{phase === 'saving' ? '저장 중…' : '이 결과로 저장'}</button>
                <button type="button" className="fp-btn fp-btn--block" onClick={() => setPhase('edit')} disabled={phase === 'saving'}>다시 고치기</button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="fp-btn" style={{ flex: 1 }} onClick={onClose}>취소</button>
                <button type="button" className="fp-btn fp-btn--primary" style={{ flex: 2 }} disabled={!pre.ok} onClick={() => setPhase('confirm')}>확인</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
