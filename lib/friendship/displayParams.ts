// FRIENDSHIP 교류전 — 듀얼 전광판 URL 설정 · 코트 배치. 순수 함수만.
//
//   ?scope=ALL|A|B (기본 ALL) · ?layout=FULL|COURTS (기본 FULL). RANKING 은 예약 — FULL 로 처리하고 경고.
//   잘못된 값은 기본값 + 경고. 그룹이 없는 행사에 scope=A 를 주면 ALL 로 바꾸지 않고 group_missing 으로 알린다
//   (A 모니터가 조용히 전체를 보여 주는 혼동 방지).
//   코트 번호는 실제 번호 그대로. 배치는 승인된 교류전 D2 디자인(3=한 줄 · 4=2x2 · 5=3+2 · 6=3+3) — KDK 전광판과 다르다.
//   lib/kdk/courtCount.ts 는 '암묵 코트 수(3~6) 정규화' 용이라 명시 코트 목록을 쓰는 교류전에는 재사용하지 않는다(수정도 안 함).

import type { PublicEventPayload, PublicMatch } from './types';

export const DISPLAY_SCOPES = ['ALL', 'A', 'B'] as const;
export type DisplayScope = (typeof DISPLAY_SCOPES)[number];
export const DISPLAY_LAYOUTS = ['FULL', 'COURTS'] as const;
export type DisplayLayout = (typeof DISPLAY_LAYOUTS)[number];
export const RESERVED_LAYOUTS = ['RANKING'] as const;

export interface DisplayParams {
  scope: DisplayScope;
  layout: DisplayLayout;
  warnings: string[];
}

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined> | string | null | undefined;
const getParam = (src: ParamSource, key: string): string | null => {
  if (!src) return null;
  if (typeof src === 'string') return new URLSearchParams(src.startsWith('?') ? src.slice(1) : src).get(key);
  if (src instanceof URLSearchParams) return src.get(key);
  const v = src[key];
  return Array.isArray(v) ? v[0] ?? null : v ?? null;
};

export function parseDisplayParams(src: ParamSource): DisplayParams {
  const warnings: string[] = [];
  const s = (getParam(src, 'scope') ?? '').trim().toUpperCase();
  const l = (getParam(src, 'layout') ?? '').trim().toUpperCase();
  let scope: DisplayScope = 'ALL';
  if (s) {
    if ((DISPLAY_SCOPES as readonly string[]).includes(s)) scope = s as DisplayScope;
    else warnings.push(`scope=${s} 는 지원하지 않아 ALL 로 표시합니다`);
  }
  let layout: DisplayLayout = 'FULL';
  if (l) {
    if ((DISPLAY_LAYOUTS as readonly string[]).includes(l)) layout = l as DisplayLayout;
    else if ((RESERVED_LAYOUTS as readonly string[]).includes(l)) warnings.push('layout=RANKING 은 준비 중이라 FULL 로 표시합니다');
    else warnings.push(`layout=${l} 는 지원하지 않아 FULL 로 표시합니다`);
  }
  return { scope, layout, warnings };
}

export const DISPLAY_PRESETS = {
  unifiedMain: { scope: 'ALL', layout: 'FULL' },
  unifiedSub: { scope: 'ALL', layout: 'COURTS' },
  splitA: { scope: 'A', layout: 'FULL' },
  splitB: { scope: 'B', layout: 'FULL' },
} as const satisfies Record<string, { scope: DisplayScope; layout: DisplayLayout }>;

export function displayQuery(p: { scope: DisplayScope; layout: DisplayLayout }): string {
  return `?scope=${p.scope}&layout=${p.layout}`;
}

/**
 * 코트 번호 → 화면 줄 배치(null = 빈 칸). 실제 번호 유지, 오름차순.
 *   승인된 D2 전광판 디자인(DisplayC · 동결)과 같은 모양: 3 = 한 줄 · 4 = 2+2 · 5 = 위 3 + 아래 2 · 6 = 3+3.
 *   7 이상은 디자인 범위 밖 — 위쪽을 많게(7 = 4+3), 8 이상은 4개씩(마지막 줄 null 채움).
 */
export function courtGridRows(courtNos: readonly number[]): Array<Array<number | null>> {
  const n = Array.from(new Set(courtNos)).sort((a, b) => a - b);
  const c = n.length;
  if (c === 0) return [];
  if (c <= 3) return [n];
  if (c === 4) return [n.slice(0, 2), n.slice(2)];
  if (c === 5) return [n.slice(0, 3), n.slice(3)];
  if (c === 6) return [n.slice(0, 3), n.slice(3)];
  if (c === 7) return [n.slice(0, 4), n.slice(4)];
  const rows: Array<Array<number | null>> = [];
  for (let i = 0; i < c; i += 4) rows.push(n.slice(i, i + 4));
  const last = rows[rows.length - 1];
  while (last.length < 4) last.push(null);
  return rows;
}

export type CourtCell =
  | { courtNo: number; state: 'playing'; match: PublicMatch }
  | { courtNo: number; state: 'other_group'; group: string | null }
  | { courtNo: number; state: 'empty' };

export interface DisplayView {
  scope: DisplayScope;
  scopeStatus: 'ok' | 'group_missing' | 'no_groups_event';
  courtsStatus: 'ok' | 'no_courts';
  courts: CourtCell[];
  grid: Array<Array<number | null>>;
  waiting: PublicMatch[];
  groupsInEvent: string[];
}

/** 공개 payload + scope → 전광판 표시 데이터(정렬 · 필터만, 계산 없음). */
export function resolveDisplayView(payload: PublicEventPayload, scope: DisplayScope): DisplayView {
  const groups = new Set<string>();
  payload.courts.forEach((k) => k.group_label && groups.add(k.group_label));
  payload.players.forEach((p) => p.group && groups.add(p.group));
  payload.matches.forEach((m) => m.group && groups.add(m.group));
  const groupsInEvent = Array.from(groups).sort();
  const scopeStatus: DisplayView['scopeStatus'] = scope === 'ALL' ? 'ok' : !groupsInEvent.length ? 'no_groups_event' : groups.has(scope) ? 'ok' : 'group_missing';

  const split = payload.event.ops_mode === 'split';
  const courtList = payload.courts
    .filter((k) => scope === 'ALL' || (split ? k.group_label === scope : k.group_label === null || k.group_label === scope))
    .map((k) => k.court_no)
    .sort((a, b) => a - b);
  const courts: CourtCell[] = courtList.map((no) => {
    const m = payload.matches.find((x) => x.status === 'playing' && x.court === no);
    if (!m) return { courtNo: no, state: 'empty' };
    if (scope !== 'ALL' && m.group !== null && m.group !== scope) return { courtNo: no, state: 'other_group', group: m.group };
    return { courtNo: no, state: 'playing', match: m };
  });
  const waiting = payload.matches.filter((m) => m.status === 'waiting' && (scope === 'ALL' || m.group === scope));
  return {
    scope, scopeStatus, courtsStatus: courtList.length ? 'ok' : 'no_courts',
    courts, grid: courtGridRows(courtList), waiting, groupsInEvent,
  };
}
