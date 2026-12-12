// FRIENDSHIP 교류전 — 참가자 개인 입력 링크(F1.3) · 승리팀 최초 결과 입력. 순수 함수 + RPC 호출.
//
//   정책: "경기 운영은 운영진이, 경기 결과는 승자가."
//     · 참가자 권한은 MY PLAYER 선택이 아니라 '운영진이 발급한 개인 링크(토큰)'로만 생긴다.
//     · 토큰은 URL 해시(#pass=…)로 받는다 → 서버 요청 · Referrer · 서버 로그에 실리지 않는다. 읽은 뒤 주소에서 바로 지운다.
//     · 토큰은 이 기기 localStorage(행사별 키)에만 둔다. 서버는 매 요청마다 다시 검증한다(만료 · 폐기 · 다른 행사 · 비활성 선수 → invalid_pass).
//     · 결과 제출 RPC 는 자동 재시도 대상이 아니다(lib/supabaseRetryPolicy NO_RETRY_RPCS). 응답을 잃으면 재조회로 확인한다.
//   ⚠ 점수 규칙(승리 점수 · 승리팀 · 동점 금지)은 서버가 최종 판정한다. 여기 precheck 는 안내용.

import type { FriendshipError, FriendshipRpcClient } from './types';
import { getDefaultFriendshipClient } from './rpcCore';
import { errorFromTransport } from './messages';

export const PASS_TOKEN_RE = /^fm1_[0-9a-f]{64}$/;

/** location.hash 에서 개인 입력 토큰을 꺼낸다(#pass=fm1_… · 다른 해시 값과 함께 있어도 됨). 형식이 아니면 null. */
export function parsePassFromHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  for (const part of h.split('&')) {
    const [k, v] = part.split('=');
    if (k === 'pass' && v && PASS_TOKEN_RE.test(v)) return v;
  }
  return null;
}

/** 해시에서 pass=… 만 지운 나머지(다른 해시 값은 보존). */
export function stripPassFromHash(hash: string): string {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  const rest = h.split('&').filter((part) => part && !part.startsWith('pass='));
  return rest.length ? `#${rest.join('&')}` : '';
}

/** 이 기기 저장 키(행사별). 선수 선택 기억 키와 분리. */
export function passStorageKey(eventId: string | null | undefined, slug: string): string {
  return `teyeon.friendship.pass.v1:${eventId || `slug:${slug}`}`;
}

/** 운영진이 참가자에게 보낼 링크 — 토큰은 해시(#) 뒤에 둔다(서버로 전송되지 않음). */
export function participantLink(origin: string, slug: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/tournaments/friendship/${encodeURIComponent(slug)}/my#pass=${token}`;
}

export type ParticipantSide = 1 | 2;

/** 제출 전 안내용 확인 — 서버(friendship_participant_submit_result)와 같은 순서 · 같은 규칙. */
export function precheckParticipantScore(
  s1: number, s2: number, mySide: ParticipantSide, winScore: number | null,
): { ok: true } | { ok: false; reason: 'invalid_score' | 'tie_requires_staff' | 'win_score_mismatch' | 'not_winner'; winScore?: number } {
  if (!Number.isInteger(s1) || !Number.isInteger(s2) || s1 < 0 || s2 < 0 || s1 > 99 || s2 > 99) return { ok: false, reason: 'invalid_score' };
  if (s1 === s2) return { ok: false, reason: 'tie_requires_staff' };
  if (winScore !== null && Math.max(s1, s2) !== winScore) return { ok: false, reason: 'win_score_mismatch', winScore };
  if ((mySide === 1 && s1 < s2) || (mySide === 2 && s2 < s1)) return { ok: false, reason: 'not_winner' };
  return { ok: true };
}

/** 서버 reason → 참가자 안내 문구(토큰 · 내부 사유를 노출하지 않음). */
export function participantReasonMessage(reason: string, extra?: { winScore?: number | null }): string {
  switch (reason) {
    case 'invalid_pass': return '이 개인 입력 링크는 더 이상 사용할 수 없습니다. TEYEON 참가자는 TEYEON 앱에 로그인해 입력하고, 그 밖의 경우는 운영진에게 요청해 주세요.';
    case 'not_in_match': return '이 경기에 출전한 선수만 결과를 입력할 수 있습니다.';
    case 'not_playing': return '지금 진행 중인 경기가 아닙니다. 화면을 새로 고쳐 확인해 주세요.';
    case 'already_complete': return '이미 결과가 저장된 경기입니다. 수정이 필요하면 운영진에게 요청해 주세요.';
    case 'stale': return '경기 상태가 바뀌었습니다. 최신 상태를 불러왔습니다 — 다시 확인해 주세요.';
    case 'invalid_score': return '점수는 0~99 사이 숫자로 입력해 주세요.';
    case 'tie_requires_staff': return '동점은 참가자가 입력할 수 없습니다. 운영진에게 알려 주세요.';
    case 'win_score_mismatch': return `이긴 팀 점수는 ${extra?.winScore ?? '정해진 승리 점수'}점이어야 합니다.`;
    case 'not_winner': return '승리팀 대표만 입력합니다. 우리 팀이 이긴 결과가 아니면 상대 팀 대표가 입력해 주세요.';
    case 'event_status_not_allowed': return '지금은 경기 결과를 입력할 수 없는 행사 상태입니다.';
    case 'not_found': return '경기를 찾을 수 없습니다. 화면을 새로 고쳐 주세요.';
    default: return '결과를 저장하지 못했습니다. 잠시 뒤 다시 확인해 주세요.';
  }
}

export interface WhoAmI {
  player_id: string;
  name: string;
  club_id: string;
  expires_at: string | null;
  playing: { match_id: string; version: number; court_no: number | null; started_at: string | null } | null;
}

export type ParticipantCall<T> =
  | { ok: true; data: T }
  | { ok: false; reason: string; data?: Record<string, unknown>; error?: FriendshipError };

async function call<T>(fn: string, args: Record<string, unknown>, write: boolean, client?: FriendshipRpcClient): Promise<ParticipantCall<T>> {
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

export function participantWhoAmI(eventId: string, token: string, client?: FriendshipRpcClient) {
  return call<WhoAmI>('friendship_participant_whoami', { p_event: eventId, p_token: token }, false, client);
}

export function participantSubmitResult(
  input: { eventId: string; token: string; matchId: string; score1: number; score2: number; expectedVersion: number },
  client?: FriendshipRpcClient,
) {
  return call<{ version: number; score1: number; score2: number }>('friendship_participant_submit_result', {
    p_event: input.eventId, p_token: input.token, p_match: input.matchId,
    p_score1: input.score1, p_score2: input.score2, p_expected_version: input.expectedVersion,
  }, true, client);
}

// ── 운영진(행사 admin 이상) ─────────────────────────────────────────────────
export interface IssuedPass { player_id: string; name: string; token: string }
export interface PassStatus { player_id: string; name: string; active: boolean; valid: boolean; issued_at: string | null; expires_at: string | null; last_used_at: string | null }

export function issueParticipantPasses(input: { eventId: string; playerIds?: string[] | null; reissue?: boolean; validDays?: number }, client?: FriendshipRpcClient) {
  return call<{ issued: IssuedPass[]; skipped: number; valid_days: number }>('friendship_issue_player_passes', {
    p_event: input.eventId, p_players: input.playerIds ?? null, p_reissue: !!input.reissue, p_valid_days: input.validDays ?? 3,
  }, true, client);
}

export function revokeParticipantPasses(input: { eventId: string; playerIds?: string[] | null }, client?: FriendshipRpcClient) {
  return call<{ revoked: number }>('friendship_revoke_player_passes', { p_event: input.eventId, p_players: input.playerIds ?? null }, true, client);
}

export function listParticipantPasses(eventId: string, client?: FriendshipRpcClient) {
  return call<{ players: PassStatus[] }>('friendship_list_player_passes', { p_event: eventId }, false, client);
}

/** 운영진(scorer 이상) 확인용: 참가자가 최초 입력한 경기 목록. F1.3 미적용 서버면 실패(화면은 표시만 생략). */
export function listParticipantResults(eventId: string, client?: FriendshipRpcClient) {
  return call<{ results: Array<{ match_id: string; player_id: string; name: string | null; score1: number; score2: number; at: string }> }>(
    'friendship_list_participant_results', { p_event: eventId }, false, client);
}
