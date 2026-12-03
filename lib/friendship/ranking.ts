// FRIENDSHIP 교류전 — 순위 · 클럽 스코어 표시 선택. 순수 함수만.
//
//   ⚠ 서버 순위(friendship_ranking)가 단일 기준이다: 승수 ↓ → 득실 ↓ → 이름(COLLATE "C") ↑ → id ↑. 출생연도 미사용.
//   ⚠ 이 모듈은 순위를 다시 계산하거나 정렬하지 않는다. 그룹 순위도 서버가 그룹 안에서 매긴 값을 그대로 쓴다.
//   ⚠ 클럽 스코어는 서버 반환값만 쓴다(산식 미확정 — 클라이언트 계산 금지).
//   verifyServerRankingOrder 는 QA · 진단용(화면 정렬에 쓰지 않음).

import type { AdminEventPayload, AdminRankingRow, ClubScoreRow, PublicEventPayload, PublicRankingRow } from './types';

export type RankingScope = 'ALL' | string;

export interface RankingEntry {
  playerId: string;
  name: string;
  club: string;
  stars: number;
  group: string | null;
  games: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
  rank: number;
}

const fromPublic = (r: PublicRankingRow): RankingEntry => ({
  playerId: r.player_id, name: r.display_name, club: r.club, stars: r.star_level, group: r.group_label,
  games: r.games, wins: r.wins, losses: r.losses, pointsFor: r.points_for, pointsAgainst: r.points_against, diff: r.diff, rank: r.rank,
});
const fromAdmin = (r: AdminRankingRow): RankingEntry => ({
  playerId: r.player_id, name: r.display_name, club: r.club_code, stars: r.star_level, group: r.group_label,
  games: r.games, wins: r.wins, losses: r.losses, pointsFor: r.points_for, pointsAgainst: r.points_against, diff: r.diff, rank: r.rank,
});

export type RankingSelection =
  | { status: 'ok'; scope: RankingScope; rows: RankingEntry[] }
  | { status: 'group_missing'; scope: RankingScope; rows: [] }
  | { status: 'unavailable'; scope: RankingScope; rows: []; note: string };

/** 공개 payload 의 순위 — ALL 또는 그룹(서버 그룹 순위). 없는 그룹은 group_missing(빈 순위로 위장하지 않음). */
export function selectPublicRanking(payload: PublicEventPayload, scope: RankingScope): RankingSelection {
  if (scope === 'ALL') return { status: 'ok', scope, rows: payload.ranking.all.map(fromPublic) };
  const g = payload.ranking.groups[scope];
  if (!g) return { status: 'group_missing', scope, rows: [] };
  return { status: 'ok', scope, rows: g.map(fromPublic) };
}

/**
 * 운영 payload 순위. 그룹 순위는 F1.1 ranking_groups(서버 계산)를 그대로 쓴다.
 *   ranking_groups 키가 없으면(F1 서버) unavailable — 전체에서 걸러 재계산하지 않는다.
 */
export function selectAdminRanking(payload: AdminEventPayload, scope: RankingScope): RankingSelection {
  if (scope === 'ALL') return { status: 'ok', scope, rows: payload.ranking_all.map(fromAdmin) };
  const groups = payload.ranking_groups;
  if (!groups || typeof groups !== 'object') {
    return { status: 'unavailable', scope, rows: [], note: '운영 payload 에 그룹 순위가 없습니다(F1.1 적용 전 서버)' };
  }
  const g = groups[scope];
  if (!g) return { status: 'group_missing', scope, rows: [] };
  return { status: 'ok', scope, rows: g.map(fromAdmin) };
}

export function availableRankingScopes(payload: PublicEventPayload): RankingScope[] {
  return ['ALL', ...Object.keys(payload.ranking.groups).sort()];
}

/** COLLATE "C" = UTF-8 바이트 순 = 코드 포인트 순. */
export function compareCollateC(a: string, b: string): number {
  const A = Array.from(a);
  const B = Array.from(b);
  for (let i = 0; i < Math.min(A.length, B.length); i += 1) {
    const d = (A[i].codePointAt(0) ?? 0) - (B[i].codePointAt(0) ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return A.length === B.length ? 0 : A.length < B.length ? -1 : 1;
}

/** QA 용: 서버 순서가 규칙과 맞는지 · rank 가 1..n 인지. 위반 목록(빈 배열 = 정상). */
export function verifyServerRankingOrder(rows: readonly RankingEntry[]): string[] {
  const out: string[] = [];
  rows.forEach((r, i) => {
    if (r.rank !== i + 1) out.push(`rank ${r.rank} ≠ 위치 ${i + 1}`);
    if (i === 0) return;
    const p = rows[i - 1];
    const cmp = p.wins !== r.wins ? (p.wins > r.wins ? -1 : 1)
      : p.diff !== r.diff ? (p.diff > r.diff ? -1 : 1)
      : compareCollateC(p.name, r.name) || (p.playerId.toLowerCase() < r.playerId.toLowerCase() ? -1 : 1);
    if (cmp > 0) out.push(`${p.name} → ${r.name} 순서 위반`);
  });
  return out;
}

export type ClubScoreView =
  | { visibility: 'hidden'; configured: boolean }
  | { visibility: 'shown'; rows: ClubScoreRow[] }
  | { visibility: 'admin'; configured: boolean; publicShown: boolean; rows: ClubScoreRow[] };

/** 공개: club_scores 키가 없으면 숨김(0 점으로 표시하지 않음). */
export function publicClubScoreView(payload: PublicEventPayload): ClubScoreView {
  if (!payload.club_scores) return { visibility: 'hidden', configured: payload.event.club_score_configured };
  return { visibility: 'shown', rows: payload.club_scores };
}

export function adminClubScoreView(payload: AdminEventPayload): ClubScoreView {
  return {
    visibility: 'admin',
    configured: payload.event.club_score_rule !== null,
    publicShown: payload.event.club_score_public && payload.event.club_score_rule !== null,
    rows: payload.club_scores,
  };
}
