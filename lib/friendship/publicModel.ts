// FRIENDSHIP 교류전 — 공개 참가자 화면(F5) 모델. 순수 함수만(네트워크 · React 없음).
//
//   데이터 출처: get_public_friendship_event(p_slug) 하나뿐(publicService.fetchPublicFriendshipEvent).
//     · players  = 활성 선수만(이름 · 클럽 코드 · 별 · 그룹 · id). member_id 등 개인 정보 없음.
//     · matches  = 취소 경기 제외(서버가 뺌) · 정렬 round, seq(서버 순서 그대로).
//     · courts   = 활성 코트만 · 실제 번호.
//     · ranking  = 서버 순위(승수 → 득실 → 이름) 그대로. 이 모듈은 순위를 다시 계산하거나 정렬하지 않는다.
//     · club_scores = 공개 + 산식 설정 시에만 존재. 없으면 클럽 점수 영역을 만들지 않는다(클라이언트 계산 금지).
//   ⚠ 예상 시작 시각 · 코트를 추정해 안내하지 않는다(대기 경기는 '코트 배정 전').
//   ⚠ 선수 식별은 항상 friendship player id(이름 문자열 아님).

import type {
  FriendshipEventStatus,
  PublicEventPayload,
  PublicMatch,
  PublicPlayer,
  PublicRankingRow,
} from './types';

// ─── 선수 · 클럽 ─────────────────────────────────────────────────────────────
export type ClubSide = 'ty' | 'mz' | 'other';

/** 클럽 코드 → 표시 계열(TEYEON 파랑 · MINAMZ 번트 오렌지). 그 밖 코드는 'other'(중립). */
export function clubSide(code: string | null | undefined): ClubSide {
  const c = String(code ?? '').toUpperCase();
  if (c === 'TEYEON') return 'ty';
  if (c === 'MINAMZ') return 'mz';
  return 'other';
}
/** 배지 글자(공식 약칭) — 색만으로 소속을 구분하지 않는다(Handoff 03).
 *  MINAMZ 공식 약칭은 MN(F20 정정). 내부 계열 키 'mz' · 클럽 코드 'MINAMZ' 는 식별자라 그대로 둔다. */
export const CLUB_BADGE = { ty: 'TY', mz: 'MN' } as const;
export function clubBadge(code: string | null | undefined): string {
  const s = clubSide(code);
  if (s === 'ty') return CLUB_BADGE.ty;
  if (s === 'mz') return CLUB_BADGE.mz;
  return String(code ?? '?').slice(0, 2).toUpperCase();
}
export const starText = (n: number | null | undefined): string => (n === 2 ? '★★' : n === 1 ? '★' : '');

export type PlayerMap = ReadonlyMap<string, PublicPlayer>;
export function playerMap(p: Pick<PublicEventPayload, 'players'>): PlayerMap {
  return new Map(p.players.map((x) => [x.id, x]));
}

/** 이름 검색용 정규화 — 공백 제거 · 소문자. */
export function normalizeQuery(s: string): string {
  return String(s ?? '').replace(/\s+/g, '').toLowerCase();
}
export function searchPlayers(players: readonly PublicPlayer[], q: string): PublicPlayer[] {
  const n = normalizeQuery(q);
  if (!n) return [...players];
  return players.filter((p) => normalizeQuery(p.name).includes(n));
}

export interface PlayerCounts { total: number; byClub: Record<string, number>; byGroup: Record<string, number> }
export function playerCounts(players: readonly PublicPlayer[]): PlayerCounts {
  const byClub: Record<string, number> = {};
  const byGroup: Record<string, number> = {};
  for (const p of players) {
    byClub[p.club] = (byClub[p.club] ?? 0) + 1;
    if (p.group) byGroup[p.group] = (byGroup[p.group] ?? 0) + 1;
  }
  return { total: players.length, byClub, byGroup };
}

/** 같은 이름(공백 · 대소문자 무시) 선수 id 집합 — 선택 화면에서 소속 확인 안내. */
export function duplicateNameIds(players: readonly PublicPlayer[]): Set<string> {
  const seen = new Map<string, string[]>();
  for (const p of players) {
    const k = normalizeQuery(p.name);
    seen.set(k, [...(seen.get(k) ?? []), p.id]);
  }
  const out = new Set<string>();
  for (const ids of seen.values()) if (ids.length > 1) ids.forEach((id) => out.add(id));
  return out;
}

/**
 * 실제 그룹 목록 — 활성 코트 · 선수 · 경기 중 하나라도 그룹이 있으면 그 값들(정렬).
 *   그룹 데이터가 없으면 [] → 그룹 필터 · 탭을 표시하지 않는다.
 */
export function eventGroups(p: Pick<PublicEventPayload, 'courts' | 'players' | 'matches'>): string[] {
  const s = new Set<string>();
  for (const k of p.courts) if (k.group_label) s.add(k.group_label);
  for (const x of p.players) if (x.group) s.add(x.group);
  for (const m of p.matches) if (m.group) s.add(m.group);
  return [...s].sort();
}

// ─── 경기 ───────────────────────────────────────────────────────────────────
export const matchPlayerIds = (m: Pick<PublicMatch, 'team1' | 'team2'>): string[] => [...m.team1, ...m.team2];
export function involves(m: Pick<PublicMatch, 'team1' | 'team2'>, playerId: string): boolean {
  return m.team1.includes(playerId) || m.team2.includes(playerId);
}
/** 선수 기준 우리 팀(1|2) · 파트너 · 상대. 선수가 없으면 null. */
export function sideOf(m: Pick<PublicMatch, 'team1' | 'team2'>, playerId: string): { team: 1 | 2; partner: string; opponents: [string, string] } | null {
  if (m.team1.includes(playerId)) return { team: 1, partner: m.team1.find((x) => x !== playerId) ?? m.team1[0], opponents: m.team2 };
  if (m.team2.includes(playerId)) return { team: 2, partner: m.team2.find((x) => x !== playerId) ?? m.team2[0], opponents: m.team1 };
  return null;
}
export type MatchOutcome = 'win' | 'loss' | 'tie' | null;
/** 완료 경기에서 그 선수의 결과(점수가 없으면 null). */
export function outcomeFor(m: PublicMatch, playerId: string): MatchOutcome {
  if (m.status !== 'complete' || m.score1 === null || m.score2 === null) return null;
  const s = sideOf(m, playerId);
  if (!s) return null;
  if (m.score1 === m.score2) return 'tie';
  const mine = s.team === 1 ? m.score1 : m.score2;
  const theirs = s.team === 1 ? m.score2 : m.score1;
  return mine > theirs ? 'win' : 'loss';
}
/** 완료 경기의 이긴 팀(1|2) · 동점 'tie' · 미완료 null. */
export function winnerTeam(m: PublicMatch): 1 | 2 | 'tie' | null {
  if (m.status !== 'complete' || m.score1 === null || m.score2 === null) return null;
  if (m.score1 === m.score2) return 'tie';
  return m.score1 > m.score2 ? 1 : 2;
}

const byOrder = (a: PublicMatch, b: PublicMatch) => a.round - b.round || a.seq - b.seq;
const ts = (v: string | null | undefined) => (v ? Date.parse(v) || 0 : 0);

export interface MatchCounts { total: number; waiting: number; playing: number; complete: number; percent: number }
export function matchCounts(matches: readonly PublicMatch[]): MatchCounts {
  const waiting = matches.filter((m) => m.status === 'waiting').length;
  const playing = matches.filter((m) => m.status === 'playing').length;
  const complete = matches.filter((m) => m.status === 'complete').length;
  const total = matches.length;
  return { total, waiting, playing, complete, percent: total ? Math.round((complete / total) * 100) : 0 };
}

/** 라운드별 묶음(서버 순서 그대로 · 그룹 필터 선택). */
export function roundsOf(matches: readonly PublicMatch[], group: string | 'ALL' = 'ALL'): Array<{ round: number; matches: PublicMatch[] }> {
  const out: Array<{ round: number; matches: PublicMatch[] }> = [];
  for (const m of matches) {
    if (group !== 'ALL' && m.group !== group) continue;
    const last = out[out.length - 1];
    if (last && last.round === m.round) last.matches.push(m);
    else {
      const found = out.find((r) => r.round === m.round);
      if (found) found.matches.push(m);
      else out.push({ round: m.round, matches: [m] });
    }
  }
  return out;
}

// ─── MY MATCH ───────────────────────────────────────────────────────────────
export interface MyMatchView {
  player: PublicPlayer;
  /** 지금 진행 중인 경기(서버 상태 playing · 없으면 null). */
  now: PublicMatch | null;
  /** 다음 대기 경기 — 대진 순서(round, seq)에서 첫 번째 waiting. */
  next: PublicMatch | null;
  /** 전체 일정(서버 순서). */
  schedule: PublicMatch[];
  counts: { total: number; complete: number; playing: number; waiting: number };
  /** 서버 순위 행(전체 · 그룹). 없으면 null(아직 순위 없음). */
  rankAll: PublicRankingRow | null;
  rankGroup: PublicRankingRow | null;
}

export function myMatchView(p: PublicEventPayload, playerId: string): MyMatchView | null {
  const player = p.players.find((x) => x.id === playerId);
  if (!player) return null;
  const schedule = p.matches.filter((m) => involves(m, playerId)).sort(byOrder);
  const now = schedule.find((m) => m.status === 'playing') ?? null;
  const next = schedule.find((m) => m.status === 'waiting') ?? null;
  const rankAll = p.ranking.all.find((r) => r.player_id === playerId) ?? null;
  const g = player.group;
  const rankGroup = g && Array.isArray(p.ranking.groups[g]) ? p.ranking.groups[g].find((r) => r.player_id === playerId) ?? null : null;
  return {
    player, now, next, schedule,
    counts: {
      total: schedule.length,
      complete: schedule.filter((m) => m.status === 'complete').length,
      playing: schedule.filter((m) => m.status === 'playing').length,
      waiting: schedule.filter((m) => m.status === 'waiting').length,
    },
    rankAll, rankGroup,
  };
}

/** 선택 기억 키 — 행사별 분리(event_id 우선 · 없으면 slug). 다른 교류전 선택과 섞이지 않는다. */
export const MY_PLAYER_KEY_PREFIX = 'teyeon.friendship.public.my.v1:';
export function myPlayerStorageKey(p: { event_id?: string | null; slug: string }): string {
  return `${MY_PLAYER_KEY_PREFIX}${p.event_id || `slug:${p.slug}`}`;
}
/** 저장된 선수 id 가 지금 공개 명단에 있으면 그대로, 없으면 null(선택 화면으로). */
export function resolveStoredPlayer(raw: string | null | undefined, players: readonly PublicPlayer[]): string | null {
  const id = String(raw ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return players.some((p) => p.id === id) ? id : null;
}

// ─── LIVE COURT ─────────────────────────────────────────────────────────────
export type PublicCourtState = 'live' | 'done' | 'empty';
export interface PublicCourtCard {
  courtNo: number;
  group: string | null;
  state: PublicCourtState;
  /** live: 진행 경기 · done: 이 코트의 마지막 완료 경기(다음 경기 시작 전까지) · empty: null */
  match: PublicMatch | null;
}

export function courtCards(p: Pick<PublicEventPayload, 'courts' | 'matches'>, group: string | 'ALL' = 'ALL'): PublicCourtCard[] {
  return [...p.courts]
    .sort((a, b) => a.court_no - b.court_no)
    .filter((k) => group === 'ALL' || k.group_label === group)
    .map((k) => {
      const live = p.matches.find((m) => m.status === 'playing' && m.court === k.court_no) ?? null;
      if (live) return { courtNo: k.court_no, group: k.group_label, state: 'live' as const, match: live };
      const done = p.matches.filter((m) => m.status === 'complete' && m.court === k.court_no)
        .sort((a, b) => ts(b.completed_at) - ts(a.completed_at))[0] ?? null;
      return { courtNo: k.court_no, group: k.group_label, state: done ? ('done' as const) : ('empty' as const), match: done };
    });
}
/** 대기 경기(서버 순서) · 그룹 필터. */
export function upNext(matches: readonly PublicMatch[], group: string | 'ALL' = 'ALL', limit = 8): PublicMatch[] {
  return matches.filter((m) => m.status === 'waiting' && (group === 'ALL' || m.group === group)).slice(0, limit);
}
/** 최근 완료(완료 시각 최신순) · 그룹 필터. */
export function recentComplete(matches: readonly PublicMatch[], group: string | 'ALL' = 'ALL', limit = 6): PublicMatch[] {
  return matches.filter((m) => m.status === 'complete' && (group === 'ALL' || m.group === group))
    .sort((a, b) => ts(b.completed_at) - ts(a.completed_at) || byOrder(b, a)).slice(0, limit);
}
/** 진행 경기 경과 분(started_at 기준 · 시각이 없거나 미래면 null — 신뢰할 수 없으면 표시하지 않는다). */
export function elapsedMinutes(startedAt: string | null | undefined, now: number): number | null {
  const t = ts(startedAt);
  if (!t || now < t) return null;
  return Math.floor((now - t) / 60000);
}

// ─── HOME · 상태 ────────────────────────────────────────────────────────────
export type PublicStatus = Exclude<FriendshipEventStatus, 'draft'>;
export const PUBLIC_STATUS_LABEL: Record<PublicStatus, { code: string; label: string }> = {
  roster: { code: 'ROSTER', label: '선수 명단 공개' },
  draw: { code: 'DRAW', label: '대진 공개' },
  live: { code: 'LIVE', label: '경기 진행 중' },
  finished: { code: 'FINAL', label: '경기 종료' },
  archived: { code: 'ARCHIVE', label: '기록 보관' },
};
export type HomeCta = 'players' | 'draw' | 'my' | 'live' | 'ranking' | 'final';
/** 상태별 주요 CTA 순서(첫 번째가 가장 큰 버튼). */
export function homeCtas(status: PublicStatus, hasMatches: boolean): HomeCta[] {
  switch (status) {
    case 'roster': return ['players', 'my'];
    case 'draw': return hasMatches ? ['draw', 'my', 'players'] : ['players', 'my'];
    case 'live': return ['live', 'my', 'ranking', 'draw'];
    case 'finished': return ['final', 'ranking', 'my', 'draw'];
    case 'archived': return ['final', 'ranking', 'my', 'draw'];
    default: return ['players'];
  }
}
/** FINAL 결과를 공식으로 보여 줄 수 있는 상태(종료 · 보관). 그 전에는 '결과 집계 중'. */
export const isFinalStatus = (s: string): boolean => s === 'finished' || s === 'archived';

/** TOP 3 — 서버 순위 rank ≤ 3 인 행(동순위 포함 · 서버 순서 그대로). */
export function topThree(rows: readonly PublicRankingRow[]): PublicRankingRow[] {
  return rows.filter((r) => r.rank <= 3);
}

/** 행사 날짜 'YYYY-MM-DD' → 'YYYY.MM.DD (요일)'. 형식이 다르면 원문. */
export function formatEventDate(d: string | null | undefined): string | null {
  if (!d) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return d;
  const day = ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return `${m[1]}.${m[2]}.${m[3]} (${day})`;
}
