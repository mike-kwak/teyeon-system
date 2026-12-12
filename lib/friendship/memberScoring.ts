// FRIENDSHIP 교류전 — TEYEON 회원 로그인 기반 최초 결과 입력(F24 · SQL F1.4). 순수 함수 + RPC 호출.
//
//   정책: TEYEON 참가자는 기존 앱 로그인 계정으로 '본인이 출전한 진행 중 경기'의 최초 결과를 입력(이긴 팀 · 진 팀 모두).
//     · 권한은 서버가 auth.uid() → members.auth_user_id → friendship_players.member_id 로만 판정한다.
//       화면에서 고른 선수(MY PLAYER) · 이름 · 선수 id 는 보내지 않는다(RPC 인자에 없음).
//     · 비로그인 · MINAMZ · 미연결 계정은 RPC 를 부르지 않거나 서버가 거절한다 → 조회 전용.
//     · 결과 제출 RPC 는 자동 재시도 대상이 아니다(lib/supabaseRetryPolicy NO_RETRY_RPCS).
//   ⚠ 점수 규칙(승리 점수 · 동점 금지)은 서버가 최종 판정한다. 여기 precheck 는 안내용.

import type { FriendshipError, FriendshipRpcClient } from './types';
import { getDefaultFriendshipClient } from './rpcCore';
import { errorFromTransport } from './messages';
import { participantReasonMessage } from './participantPass';

export interface MemberWhoAmI {
  player_id: string;
  name: string;
  club_id: string;
  playing: { match_id: string; version: number; court_no: number | null; started_at: string | null } | null;
}

export type MemberCall<T> =
  | { ok: true; data: T }
  | { ok: false; reason: string; data?: Record<string, unknown>; error?: FriendshipError };

async function call<T>(fn: string, args: Record<string, unknown>, write: boolean, client?: FriendshipRpcClient): Promise<MemberCall<T>> {
  try {
    const c = client ?? (await getDefaultFriendshipClient());
    const { data, error } = await c.rpc(fn, args);
    if (error) { const e = errorFromTransport(error, { write }); return { ok: false, reason: e.reason, error: e }; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'invalid_response' };
    const o = data as Record<string, unknown>;
    if (o.ok === true) return { ok: true, data: o as unknown as T };
    return { ok: false, reason: typeof o.reason === 'string' ? o.reason : 'invalid_response', data: o };
  } catch (thrown) {
    const e = errorFromTransport(thrown, { write });
    return { ok: false, reason: e.reason, error: e };
  }
}

export function memberWhoAmI(eventId: string, client?: FriendshipRpcClient) {
  return call<MemberWhoAmI>('friendship_member_whoami', { p_event: eventId }, false, client);
}

export function memberSubmitResult(
  input: { eventId: string; matchId: string; score1: number; score2: number; expectedVersion: number },
  client?: FriendshipRpcClient,
) {
  return call<{ version: number; score1: number; score2: number }>('friendship_member_submit_result', {
    p_event: input.eventId, p_match: input.matchId,
    p_score1: input.score1, p_score2: input.score2, p_expected_version: input.expectedVersion,
  }, true, client);
}

/** 제출 전 안내용 확인 — 서버(friendship_member_submit_result)와 같은 규칙. 승리팀 제한 없음. */
export function precheckMemberScore(
  s1: number, s2: number, winScore: number | null,
): { ok: true } | { ok: false; reason: 'invalid_score' | 'tie_requires_staff' | 'win_score_mismatch'; winScore?: number } {
  if (!Number.isInteger(s1) || !Number.isInteger(s2) || s1 < 0 || s2 < 0 || s1 > 99 || s2 > 99) return { ok: false, reason: 'invalid_score' };
  if (s1 === s2) return { ok: false, reason: 'tie_requires_staff' };
  if (winScore !== null && Math.max(s1, s2) !== winScore) return { ok: false, reason: 'win_score_mismatch', winScore };
  return { ok: true };
}

/** 서버 reason → 회원 안내 문구. */
export function memberReasonMessage(reason: string, extra?: { winScore?: number | null }): string {
  switch (reason) {
    case 'login_required': return 'TEYEON 앱에 로그인한 뒤 다시 시도해 주세요.';
    case 'not_linked': return '이 계정은 이번 교류전 참가 선수와 연결되어 있지 않습니다. 결과 입력은 운영진에게 요청해 주세요.';
    case 'ambiguous_member': return '이 계정에 연결된 참가 선수가 여러 명입니다. 운영진에게 알려 주세요.';
    case 'not_in_match': return '본인이 출전한 경기만 결과를 입력할 수 있습니다.';
    case 'tie_requires_staff': return '동점은 입력할 수 없습니다. 운영진에게 알려 주세요.';
    default: return participantReasonMessage(reason, extra);
  }
}

/** 이 브라우저에 TEYEON 로그인 세션이 있는지(없으면 회원 RPC 를 부르지 않는다 — 비로그인 요청 0). */
export async function hasTeyeonSession(): Promise<boolean> {
  try {
    const m = await import('@/lib/supabase');
    const { data } = await m.supabase.auth.getSession();
    return !!data?.session?.access_token;
  } catch {
    return false;
  }
}
