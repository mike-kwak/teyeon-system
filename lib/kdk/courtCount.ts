// KDK 세션 코트 수(3~6면) — 순수 로직(단일 정의).
//
// 단일 기준(SSoT): kdk_session_meta.court_count (supabase/add_kdk_session_court_count.sql)
//   · 3 / 4 / 5 / 6 만 유효. NULL = 레거시 세션(코트 수 미설정) → 전광판은 기존 4/5 자동 판정.
//   · 서버 경기 투입(start_kdk_match)은 이 값을 보지 않는다 — 기존 '빈 최저 코트 · 무제한' 정책 그대로.
//     따라서 설정 코트 수를 넘는 경기(예: 6면 세션의 7번 코트)가 생길 수 있고,
//     전광판은 그 경기를 숨기지 않고 '초과 경기'로 경고 표시한다.
//   · 대기(waiting) 경기의 court 값은 대진 저장 시 들어간 '경기 순번'이라 실제 코트가 아니다(MAINT-001).
//     실제 코트 사용 판정은 playing(초과 경고) / playing·complete(레거시 5면 기록)만 인정한다.

export const KDK_COURT_COUNT_OPTIONS = [3, 4, 5, 6] as const;
export type KdkCourtCount = (typeof KDK_COURT_COUNT_OPTIONS)[number];
export const DEFAULT_KDK_COURT_COUNT: KdkCourtCount = 4;

/** 3~6 정수만 인정. 그 외(null·문자·범위 밖·소수)는 null. */
export function normalizeKdkCourtCount(value: unknown): KdkCourtCount | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(n)) return null;
  return (KDK_COURT_COUNT_OPTIONS as readonly number[]).includes(n) ? (n as KdkCourtCount) : null;
}

export type CourtSlotSource = 'db' | 'param' | 'legacy';

/**
 * 전광판 코트 칸 수 결정 — 우선순위: ① DB court_count ② 테스트용 URL ?courts=3~6 ③ 레거시 자동 판정.
 *   legacyCourtFive: 레거시 세션에서 실제 5번 코트 사용 기록(playing/complete)이 있는지(MAINT-001 규칙).
 */
export function resolveDisplayCourtSlots(input: {
  dbCourtCount: unknown;
  courtsParam: string | null | undefined;
  legacyCourtFive: boolean;
}): { slots: KdkCourtCount; source: CourtSlotSource } {
  const fromDb = normalizeKdkCourtCount(input.dbCourtCount);
  if (fromDb) return { slots: fromDb, source: 'db' };
  const fromParam = normalizeKdkCourtCount(input.courtsParam);
  if (fromParam) return { slots: fromParam, source: 'param' };
  return { slots: input.legacyCourtFive ? 5 : 4, source: 'legacy' };
}

type CourtMatchLike = { status?: string | null; court?: number | string | null };

/** 실제 진행 중(playing) 경기의 유효한 코트 번호(양의 정수). 그 외 null. */
export function playingCourtOf(match: CourtMatchLike): number | null {
  if (match?.status !== 'playing') return null;
  const n = Number(match.court);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** 설정 코트 수를 넘는 진행 중 경기 — 코트 번호 오름차순. 대기/완료 경기는 대상 아님. */
export function findOverflowPlayingMatches<T extends CourtMatchLike>(matches: readonly T[], courtCount: number): T[] {
  return (matches || [])
    .filter((m) => {
      const c = playingCourtOf(m);
      return c !== null && c > courtCount;
    })
    .sort((a, b) => (playingCourtOf(a) ?? 0) - (playingCourtOf(b) ?? 0));
}

/** 진행 중 경기의 최대 코트 번호(없으면 0). 코트 수를 줄일 때 안내용. */
export function maxPlayingCourt(matches: readonly CourtMatchLike[]): number {
  return (matches || []).reduce((mx, m) => Math.max(mx, playingCourtOf(m) ?? 0), 0);
}

/** court_count 컬럼 미적용(마이그레이션 전) 오류인가 — PostgREST/Postgres 오류 메시지·코드 기준. */
export function isCourtCountColumnMissing(error: unknown): boolean {
  if (!error) return false;
  const e = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const text = `${e.message ?? ''} ${e.details ?? ''} ${e.hint ?? ''}`;
  const code = String(e.code ?? '');
  return /court_count/i.test(text) && (code === '42703' || code === 'PGRST204' || /does not exist|could not find|schema cache/i.test(text));
}
