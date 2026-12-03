// FRIENDSHIP 교류전 — 경기 운영 서비스(scorer 이상). 경기 투입 · 복귀 · 완료.
//
//   friendship_start_match(p_match uuid, p_court smallint|null, p_expected_version int|null)
//     · p_court = null → 서버가 '허용 코트 중 비어 있는 최저 번호'를 고른다(unified: 전체 · split: 경기 그룹 코트).
//     · p_expected_version = null → 버전 확인 생략(서버 허용). 이 모듈은 항상 보낸다(동시 조작 보호).
//   friendship_return_match(p_match uuid, p_expected_version int)
//   friendship_complete_match(p_match uuid, p_score1 smallint, p_score2 smallint, p_expected_version int)
//
//   ⚠ 공용 fetch 래퍼(lib/supabase.ts)는 5xx · 네트워크 오류 때 POST 를 자동 재시도한다.
//     F1.1(G12): 교류전 쓰기 RPC 13개는 재시도 예외 목록(lib/supabaseRetryPolicy.ts NO_RETRY_RPCS)에 들어갔다 → 자동 재전송 없음.
//     응답을 잃으면 network 오류(verifyByRefetch)로 끝나고, 화면이 재조회로 반영 여부를 확인한다.
//     쓰기 stale 도 계속 verifyByRefetch=true(사람이 다시 누른 경우 · 다른 기기 변경 구분은 재조회로).
//   ⚠ 점수 검증(승리 점수 · 동점)은 서버가 최종 판정한다. 아래 precheck 는 서버 규칙과 같은 '안내용' 사전 확인일 뿐이다.

import type { FriendshipResult, FriendshipRpcClient, FriendshipTiePolicy, StartMatchOk, VersionOk } from './types';
import { callWriteRpc, type ClientSource } from './rpcCore';

export async function startFriendshipMatch(
  input: { matchId: string; courtNo: number | null; expectedVersion: number },
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<StartMatchOk>> {
  return callWriteRpc<StartMatchOk>(client as ClientSource, 'friendship_start_match', {
    p_match: input.matchId,
    p_court: input.courtNo,
    p_expected_version: input.expectedVersion,
  });
}

export async function returnFriendshipMatch(
  input: { matchId: string; expectedVersion: number },
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<VersionOk>> {
  return callWriteRpc<VersionOk>(client as ClientSource, 'friendship_return_match', {
    p_match: input.matchId,
    p_expected_version: input.expectedVersion,
  });
}

export async function completeFriendshipMatch(
  input: { matchId: string; score1: number; score2: number; expectedVersion: number },
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<VersionOk>> {
  return callWriteRpc<VersionOk>(client as ClientSource, 'friendship_complete_match', {
    p_match: input.matchId,
    p_score1: input.score1,
    p_score2: input.score2,
    p_expected_version: input.expectedVersion,
  });
}

export type ScorePrecheck =
  | { ok: true }
  | { ok: false; reason: 'invalid_score' | 'tie_not_allowed' | 'win_score_mismatch' | 'rules_not_set'; winScore?: number };

/**
 * 점수 입력 사전 확인 — 서버(complete_match · amend_score)와 같은 순서 · 같은 규칙.
 *   rules 가 미정(null)이면 rules_not_set(서버는 live 진입 자체를 막는다). 값을 추정해 채우지 않는다.
 */
export function precheckScore(
  score1: unknown,
  score2: unknown,
  rules: { winScore: number | null; tiePolicy: FriendshipTiePolicy | null },
): ScorePrecheck {
  const valid = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 99;
  if (!valid(score1) || !valid(score2)) return { ok: false, reason: 'invalid_score' };
  if (rules.winScore === null || rules.tiePolicy === null) return { ok: false, reason: 'rules_not_set' };
  if (score1 === score2 && rules.tiePolicy !== 'exclude') return { ok: false, reason: 'tie_not_allowed' };
  if (score1 !== score2 && Math.max(score1, score2) !== rules.winScore) {
    return { ok: false, reason: 'win_score_mismatch', winScore: rules.winScore };
  }
  return { ok: true };
}
