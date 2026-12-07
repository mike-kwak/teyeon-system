// FRIENDSHIP 교류전 전광판(F6) — 순수 함수만(화면 · DB 없음).
//
//   기존 KDK 전광판(app/kdk/display/page.tsx)의 검증된 규칙을 교류전 데이터에 맞춰 옮겼다(KDK 파일은 수정하지 않음).
//     · 경기 타이머: started_at 기준 MM:SS / H:MM:SS(KDK formatElapsed 와 같은 규칙) — 누적 카운트가 아니라 매번 시각 차이로 계산.
//     · UP NEXT: A조 2 + B조 2 균형, 모자라면 다른 그룹으로 채우고 최종 순서는 서버 대기 순서(KDK upNextMatches 와 같은 규칙).
//     · 3코트 FULL: 2×2 의 네 번째 칸 = MATCH CENTER(KDK MAINT-004 와 같은 배치).
//   교류전 전용:
//     · 순위 = 서버 friendship_ranking 결과 그대로(승 → 득실 → 이름). 재계산 · 재정렬 없음. KDK 연장자 우선 미적용.
//     · 코트 = 공개 payload 의 활성 코트(실제 번호 · 비연속 가능). 배치는 F2 courtGridRows(5 = 3+2 · 6 = 3+3).
//     · 선수 = 공개 payload 의 안정적인 player id 로만 이름 · 소속 · 별을 찾는다.

import type { PublicEventPayload, PublicMatch, PublicRankingRow } from './types';
import { courtGridRows, type DisplayScope } from './displayParams';

// ─── 화면 종류(서버 상태가 유일한 기준) ───────────────────────────────────────
export type DisplayScreen = 'welcome' | 'live' | 'final';
export function displayScreen(status: string): DisplayScreen {
  if (status === 'live') return 'live';
  if (status === 'finished' || status === 'archived') return 'final';
  return 'welcome'; // roster · draw — 시작 전 행사를 LIVE 로 보이지 않게
}

// ─── 경기 타이머(KDK formatElapsed 규칙) ──────────────────────────────────────
/** 경과 시간 문자열. 시작 시각이 없거나 잘못됐거나 1분 넘게 미래(기기 시계 차이)면 '' — 추정 표시 금지. */
export function formatElapsedClock(startedAt: string | null | undefined, nowMs: number): string {
  if (!startedAt) return '';
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return '';
  if (start - nowMs > 60_000) return '';
  const totalSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ─── UP NEXT ─────────────────────────────────────────────────────────────────
/** 지금 경기 중인 선수 id(같은 선수가 들어 있는 대기 경기는 '선수 경기 중'으로 안내 — 곧 시작처럼 보이지 않게). */
export function busyPlayerIds(matches: readonly PublicMatch[]): Set<string> {
  const s = new Set<string>();
  matches.forEach((m) => { if (m.status === 'playing') [...m.team1, ...m.team2].forEach((id) => s.add(id)); });
  return s;
}

export interface UpNextItem { match: PublicMatch; busy: boolean; order: number }

/**
 * 대기 경기(서버 순서 = round, seq) 중 전광판에 올릴 것.
 *   ALL + A/B 둘 다 있음 → A 2 + B 2 (모자라면 남은 A → B → 그 밖 순서로 채움) · 최종 순서는 서버 순서(KDK 와 같음).
 *   그 밖(A · B scope, 그룹 없는 행사) → 앞에서부터 limit 개.
 *   코트는 정하지 않는다(대기 경기에는 코트가 없다). order = 전체 대기열에서의 순번(1부터).
 */
export function displayUpNext(waiting: readonly PublicMatch[], all: readonly PublicMatch[], scope: DisplayScope, limit = 4): UpNextItem[] {
  const busy = busyPlayerIds(all);
  const idx = new Map<string, number>();
  waiting.forEach((m, i) => idx.set(m.id, i));
  let picks: PublicMatch[];
  const gA = waiting.filter((m) => m.group === 'A');
  const gB = waiting.filter((m) => m.group === 'B');
  if (scope === 'ALL' && gA.length > 0 && gB.length > 0) {
    const others = waiting.filter((m) => m.group !== 'A' && m.group !== 'B');
    const seen = new Set<string>();
    picks = [];
    const take = (list: readonly PublicMatch[], n: number) => {
      for (const m of list) {
        if (picks.length >= limit || n <= 0) return;
        if (seen.has(m.id)) continue;
        picks.push(m); seen.add(m.id); n -= 1;
      }
    };
    const half = Math.floor(limit / 2);
    take(gA, half);
    take(gB, limit - half);
    take(gA, limit - picks.length);
    take(gB, limit - picks.length);
    take(others, limit - picks.length);
    picks.sort((a, b) => (idx.get(a.id) ?? 0) - (idx.get(b.id) ?? 0));
  } else {
    picks = waiting.slice(0, limit);
  }
  return picks.map((m) => ({ match: m, busy: [...m.team1, ...m.team2].some((id) => busy.has(id)), order: (idx.get(m.id) ?? 0) + 1 }));
}

// ─── 순위(서버 결과 그대로) ────────────────────────────────────────────────────
export function displayRankingRows(p: Pick<PublicEventPayload, 'ranking'>, scope: DisplayScope): PublicRankingRow[] {
  if (scope === 'ALL') return p.ranking.all;
  return p.ranking.groups?.[scope] ?? [];
}
/** 완료 경기가 하나라도 반영됐는지(0 경기 선수만 있는 순위는 '집계 전'으로 본다). */
export const rankingHasResults = (rows: readonly PublicRankingRow[]): boolean => rows.some((r) => r.games > 0);

export const pageCount = (n: number, size: number): number => (n <= 0 || size <= 0 ? 1 : Math.ceil(n / size));
/** 데이터가 줄어 현재 페이지가 범위를 벗어나면 마지막 페이지로(0부터). */
export const clampPage = (page: number, count: number): number => Math.max(0, Math.min(Math.trunc(page) || 0, Math.max(1, count) - 1));
export function pageSlice<T>(rows: readonly T[], size: number, page: number): T[] {
  const p = clampPage(page, pageCount(rows.length, size));
  return rows.slice(p * size, p * size + size);
}

/** TOP 3 시상대 칸(서버 rank 값 기준 · 동순위 여러 명 가능 · 빈 칸 허용). 표시 순서 2 · 1 · 3. */
export function podiumSlots(rows: readonly PublicRankingRow[]): Array<{ rank: 1 | 2 | 3; rows: PublicRankingRow[] }> {
  const at = (r: 1 | 2 | 3) => rows.filter((x) => x.rank === r && x.games > 0);
  return [{ rank: 2, rows: at(2) }, { rank: 1, rows: at(1) }, { rank: 3, rows: at(3) }];
}

// ─── 코트 배치 ────────────────────────────────────────────────────────────────
export type GridSlot = number | 'center' | null;
/**
 * FULL 화면 코트 칸. 3코트(그룹 독립 운영 기본)와 1코트는 KDK 처럼 빈 칸에 MATCH CENTER 를 둔다.
 *   그 밖은 F2 courtGridRows 그대로(4 = 2×2 · 5 = 3+2 · 6 = 3+3 · 7 = 4+3 · 8 이상 4열).
 */
export function fullGridRows(courtNos: readonly number[]): GridSlot[][] {
  const n = Array.from(new Set(courtNos)).sort((a, b) => a - b);
  if (n.length === 1) return [[n[0], 'center']];
  if (n.length === 3) return [[n[0], n[1]], [n[2], 'center']];
  return courtGridRows(n);
}
/** COURTS 화면 칸 = F2 courtGridRows 그대로(코트만). */
export const courtsGridRows = (courtNos: readonly number[]): GridSlot[][] => courtGridRows(courtNos);

/** 카드 크기(1920 캔버스 px) — 영역 폭 · 높이와 줄 배치로 계산. 같은 줄의 카드는 같은 폭. */
export function cellSize(area: { w: number; h: number }, rows: readonly GridSlot[][], gap: number): Array<{ w: number; h: number }> {
  const r = Math.max(1, rows.length);
  const h = (area.h - gap * (r - 1)) / r;
  return rows.map((row) => {
    const c = Math.max(1, row.length);
    return { w: (area.w - gap * (c - 1)) / c, h };
  });
}

// ─── 선수명 크기(멀리서 읽히게 · 잘리지 않게) ──────────────────────────────────
/** 글자 폭 추정(em). 한글 · 한자 1.0 · 영문 대문자 0.68 · 소문자/숫자 0.58 · 공백 0.3. */
export function textEm(s: string): number {
  let w = 0;
  for (const ch of Array.from(s)) {
    if (/\s/.test(ch)) w += 0.3;
    else if (/[A-Z]/.test(ch)) w += 0.68;
    else if (/[\x21-\x7E]/.test(ch)) w += 0.58;
    else w += 1.0;
  }
  return w;
}
export const STAR_EM = 0.62; // 별 하나(0.6em 글자) + 간격
/**
 * 상자 폭(px)에 이름(+별)이 들어가는 글자 크기.
 *   한 줄로 min 이상이 되면 한 줄. 아니면 두 줄로 나눠 넣는다(wrap) — 말줄임으로 이름을 자르지 않는다.
 */
export function fitName(name: string, stars: number, boxPx: number, maxPx: number, minPx: number): { px: number; wrap: boolean } {
  const em = Math.max(1, textEm(name) + (stars > 0 ? 0.15 + stars * STAR_EM : 0));
  const one = Math.floor(boxPx / em);
  if (one >= minPx) return { px: Math.min(maxPx, one), wrap: false };
  const two = Math.floor((boxPx * 2) / (em + 1));
  return { px: Math.max(Math.round(minPx * 0.8), Math.min(maxPx, two)), wrap: true };
}

// ─── 범위 밖 진행 경기(숨기지 않고 경고 — KDK overflow 와 같은 원칙) ─────────────
export function playingOutsideCourts(matches: readonly PublicMatch[], courtNos: readonly number[], scope: DisplayScope): PublicMatch[] {
  const set = new Set(courtNos);
  return matches.filter((m) => m.status === 'playing' && (scope === 'ALL' || m.group === scope) && (m.court === null || !set.has(m.court)));
}

// ─── 전광판 URL(관리자 설정 화면) ─────────────────────────────────────────────
export function displayPath(slug: string, q: { scope: DisplayScope; layout: string }): string {
  return `/tournaments/friendship/${encodeURIComponent(slug)}/display?scope=${q.scope}&layout=${q.layout}`;
}

export const RANK_PAGE_SIZE_FULL = 10;
export const RANK_PAGE_SIZE_BOARD = 20;
export const RANK_PAGE_MS = 10_000;

/**
 * 한 카드 안 이름들을 같은 크기로(팀 · 카드가 고르게 보이게).
 *   · 보통 길이 이름(한글 5자 이하 정도)은 항상 한 줄 — '임민준 / 9' 처럼 쪼개지 않는다.
 *   · 긴 이름(5.5em 초과)이 한 줄로는 읽기 어려운 크기(maxPx 의 60% 미만)가 되면 그 이름만 두 줄.
 *   · 어떤 이름이든 한 줄 크기가 minPx 보다 작으면 두 줄(말줄임으로 자르지 않는다).
 *   카드 공통 크기 = 한 줄 이름들의 최솟값(두 줄 이름은 공통 크기 이하에서 따로 맞춘다 — 긴 이름 하나가 카드 전체를 작게 만들지 않게).
 */
export function fitNames(items: ReadonlyArray<{ name: string; stars: number; extraEm?: number }>, boxPx: number, maxPx: number, minPx: number): Array<{ px: number; wrap: boolean }> {
  const readable = Math.max(minPx, Math.round(maxPx * 0.6));
  const info = items.map((x) => {
    const core = textEm(x.name);
    const em = Math.max(1, core + (x.stars > 0 ? 0.15 + x.stars * STAR_EM : 0) + (x.extraEm ?? 0)); // extraEm = 소속 배지(TY/MZ) 등 이름 앞 고정 폭
    const one = Math.floor(boxPx / em);
    const two = Math.floor((boxPx * 2) / (em + 1));
    const wantWrap = core >= 2 && (one < minPx || (core > 5.5 && one < readable && two > one));
    return { one, two, wantWrap };
  });
  const singles = info.filter((x) => !x.wantWrap).map((x) => x.one);
  const px = Math.max(minPx, Math.min(maxPx, singles.length ? Math.min(...singles) : maxPx));
  return info.map((x) => (x.one >= px ? { px, wrap: false } : { px: Math.max(Math.round(minPx * 0.8), Math.min(px, x.two)), wrap: true }));
}

/**
 * fitNames + 높이 제한: 두 팀(앞 절반 · 뒤 절반) 중 줄이 많은 쪽이 heightPx 안에 들어갈 때까지 크기를 낮춘다.
 *   lineH = 줄 높이 배수 · gapPx = 이름 사이 간격 합. (두 줄 이름이 생겨도 카드 아래로 넘치지 않게)
 */
export function fitTeamNames(items: ReadonlyArray<{ name: string; stars: number; extraEm?: number }>, boxPx: number, maxPx: number, minPx: number, heightPx: number, gapPx: number, lineH = 1.1): Array<{ px: number; wrap: boolean }> {
  const half = Math.ceil(items.length / 2);
  const tall = (fits: Array<{ px: number; wrap: boolean }>) => Math.max(
    ...[fits.slice(0, half), fits.slice(half)].map((t) => t.reduce((a, x) => a + (x.wrap ? 2 : 1) * x.px * lineH, 0)),
  );
  let max = maxPx;
  let min = minPx;
  let fits = fitNames(items, boxPx, max, min);
  for (let i = 0; i < 4 && tall(fits) + gapPx > heightPx; i += 1) {
    const lines = Math.max(...[fits.slice(0, half), fits.slice(half)].map((t) => t.reduce((a, x) => a + (x.wrap ? 2 : 1), 0)));
    max = Math.max(10, Math.floor((heightPx - gapPx) / (lines * lineH)));
    min = Math.min(min, max);
    fits = fitNames(items, boxPx, max, min);
  }
  return fits;
}

/** 코트 번호 글자 크기 — plate 폭에 자릿수가 들어가게(두 자리 코트 번호 잘림 방지). */
export function courtNumberPx(courtNo: number, plateW: number, maxPx: number): number {
  const digits = String(courtNo).length;
  // F8: 숫자 글꼴 Barlow Condensed(숫자 폭 ≈ 0.5em) 기준 — 시스템 글꼴로 대체돼도 넘치지 않게 0.56 으로 둔다.
  return Math.max(24, Math.min(maxPx, Math.floor((plateW - 12) / (digits * 0.56))));
}
