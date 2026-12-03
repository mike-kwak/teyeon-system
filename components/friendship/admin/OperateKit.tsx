'use client';

// FRIENDSHIP 경기 운영(F4) 공용 부품 — 팀 표시 · 쓰기 실행(의도 기반 반영 확인).
//
//   useOperateWrite : useConsoleWrite(F3) 위에 '무엇을 하려 했는지(WriteIntent)'를 기억한다.
//     · 응답 유실(verifyByRefetch) → 다시 보내지 않고 '반영 여부 확인' → 재조회 → intentOutcome 으로 판정(반영됨 / 안 됨 / 다른 운영자 변경)
//     · 코트 · 선수 충돌(court_busy · court_conflict · no_free_court · player_busy · not_waiting · not_playing …) → 곧바로 재조회(ALiveStartErr)
//     · 쓰기 RPC 자동 재시도 없음(F1.1 NO_RETRY) — 이 훅도 다시 보내지 않는다.

import React from 'react';
import type { AdminEventPayload, AdminMatchRow, AdminPlayerRow, FriendshipError, FriendshipResult } from '@/lib/friendship/types';
import { intentOutcome, INTENT_OUTCOME_TEXT, type IntentOutcome, type WriteIntent } from '@/lib/friendship/operateModel';
import { useConsole, useConsoleWrite, type WriteNotice } from './ConsoleContext';
import { PlayerToken } from './ui';
import { OP_CSS } from './operateStyles';

export function OpStyleTag() {
  return <style>{OP_CSS}</style>;
}

/** 충돌로 보고 바로 최신 상태를 다시 읽을 서버 사유. */
const RELOAD_REASONS = new Set([
  'court_busy', 'court_conflict', 'no_free_court', 'court_not_allowed', 'player_busy', 'inactive_player',
  'not_waiting', 'not_playing', 'not_complete', 'not_cancelled', 'only_waiting_can_cancel',
  'event_not_live', 'event_status_not_allowed', 'rules_not_set', 'not_found',
]);

export function useOperateWrite() {
  const { reload } = useConsole();
  const w = useConsoleWrite();
  const pending = React.useRef<WriteIntent | null>(null);
  const [outcome, setOutcome] = React.useState<IntentOutcome | null>(null);

  const run = React.useCallback(async <T,>(
    intent: WriteIntent,
    fn: () => Promise<FriendshipResult<T>>,
    opts: { success?: string; onOk?: (data: T) => void; onFail?: (e: FriendshipError) => void } = {},
  ) => {
    setOutcome(null);
    pending.current = null;
    return w.run(fn, {
      success: opts.success,
      onOk: opts.onOk,
      onFail: (e) => {
        if (e.verifyByRefetch && e.kind !== 'conflict') pending.current = intent;
        else if (RELOAD_REASONS.has(e.reason)) {
          void reload();
          w.setNotice({ tone: e.kind === 'forbidden' ? 'warn' : 'err', reason: e.reason, text: `${e.message} 최신 상태로 바꿨습니다.` });
        }
        opts.onFail?.(e);
      },
    });
  }, [w, reload]);

  /** 응답 유실 뒤 — 재조회 후 의도와 비교. 다시 보내지 않는다. */
  const verify = React.useCallback(async (): Promise<IntentOutcome | null> => {
    const intent = pending.current;
    w.setNotice({ tone: 'info', text: '서버에서 최신 상태를 다시 읽는 중…' });
    const p = await reload();
    if (!p) { w.setNotice({ tone: 'warn', verify: true, text: '최신 상태를 불러오지 못했습니다. 연결을 확인한 뒤 다시 ‘반영 여부 확인’을 눌러 주세요.' }); return null; }
    if (!intent) { w.setNotice({ tone: 'info', text: '최신 상태를 불러왔습니다.' }); return null; }
    const o = intentOutcome(intent, p.matches);
    pending.current = null;
    setOutcome(o);
    w.setNotice({ tone: o === 'applied' ? 'ok' : 'warn', text: INTENT_OUTCOME_TEXT[o] });
    return o;
  }, [w, reload]);

  return { run, verify, busy: w.busy, notice: w.notice, setNotice: w.setNotice as (n: WriteNotice | null) => void, outcome };
}

// ─── 표시 ──────────────────────────────────────────────────────────────────
export type PlayerIndex = Map<string, AdminPlayerRow & { clubCode: string | null }>;

export function playerIndex(p: AdminEventPayload): PlayerIndex {
  const clubCode = new Map(p.clubs.map((c) => [c.id, c.code]));
  return new Map(p.players.map((x) => [x.id, { ...x, clubCode: clubCode.get(x.club_id) ?? null }]));
}

export function GroupChip({ g }: { g: string | null | undefined }) {
  if (!g) return null;
  return <span className="op-grp">{g}조</span>;
}

export function matchLabel(m: Pick<AdminMatchRow, 'seq' | 'round'>): string {
  return `#${m.seq} · R${m.round}`;
}

function Who({ id, idx, size }: { id: string; idx: PlayerIndex; size?: number }) {
  const p = idx.get(id);
  if (!p) return <span className="fa-muted">알 수 없는 선수</span>;
  return <PlayerToken name={p.display_name} clubCode={p.clubCode} stars={p.star_level} size={size} dim={!p.active} />;
}

/** 두 팀(선수 4명 · 소속 색 · 별) + 점수(있으면). */
export function MatchTeams({ m, idx, size = 16, showScore }: { m: AdminMatchRow; idx: PlayerIndex; size?: number; showScore?: boolean }) {
  const s1 = m.score1;
  const s2 = m.score2;
  const has = showScore && s1 !== null && s2 !== null;
  return (
    <div className="op-teams">
      <div className="op-team">
        <div className="op-team-p"><Who id={m.t1p1} idx={idx} size={size} /><Who id={m.t1p2} idx={idx} size={size} /></div>
        {has && <span className={`op-sc${s1! > s2! ? ' op-sc--win' : ''}`}>{s1}</span>}
      </div>
      <span className="op-vs" aria-hidden="true">VS</span>
      <div className="op-team">
        <div className="op-team-p"><Who id={m.t2p1} idx={idx} size={size} /><Who id={m.t2p2} idx={idx} size={size} /></div>
        {has && <span className={`op-sc${s2! > s1! ? ' op-sc--win' : ''}`}>{s2}</span>}
      </div>
    </div>
  );
}

/** 짧은 이름 줄(확인 창 · 목록용). */
export function teamText(m: AdminMatchRow, idx: PlayerIndex): string {
  const n = (id: string) => idx.get(id)?.display_name ?? '?';
  return `${n(m.t1p1)} · ${n(m.t1p2)}  vs  ${n(m.t2p1)} · ${n(m.t2p2)}`;
}
