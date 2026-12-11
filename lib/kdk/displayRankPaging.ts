// KDK 전광판(/kdk/display) RANKING TOWER — 4위 이하 순위 자동 페이지 순환.
//
//   FRIENDSHIP 전광판(components/friendship/display · lib/friendship/displayModel)의 순환 방식을 KDK 전용으로 옮긴 것.
//   교류전 코드는 import 하지 않는다(교류전 변경이 KDK 전광판에 번지지 않게 · 반대도 마찬가지).
//
//   · TOP3(시상대)는 항상 고정. 4위부터 마지막 순위까지만 페이지로 나눈다.
//   · 기존 화면에 한 번에 들어가는 인원(행 최소 높이 32px 기준 4위 이하 16명 = 총 19명)까지는 순환하지 않고 기존 배치 그대로.
//   · 그보다 많으면 한 페이지 10명(행 약 51px · 기존 기본 행 높이 50px 수준) · 10초마다 다음 페이지 · 마지막 다음은 첫 페이지.
//   · 순위가 실시간으로 바뀌어도 페이지는 유지(1페이지로 돌아가지 않음) · 인원이 줄면 범위 안으로 보정 · 세션이 바뀌면 1페이지.
//   · 데이터 조회는 하지 않는다(이미 받은 공식 순위 배열을 나눠 보여줄 뿐).

import { useEffect, useRef, useState } from 'react';

/** 4위 이하 목록 영역 높이(px · 1920×1080 캔버스 기준 — app/kdk/display 의 rankingRowsAvail 과 같은 값). */
export const KDK_RANK_ROWS_AVAIL = 514;
/** 기존 배치가 허용하던 최소 행 높이. */
export const KDK_RANK_ROW_MIN = 32;
/** 순환 없이 한 화면에 보여주는 4위 이하 최대 인원(= floor(514 / 32) = 16). */
export const KDK_RANK_ONE_PAGE_MAX = Math.floor(KDK_RANK_ROWS_AVAIL / KDK_RANK_ROW_MIN);
/** 순환할 때 한 페이지의 4위 이하 인원(FRIENDSHIP 전체 화면과 같은 10명). */
export const KDK_RANK_PAGE_SIZE = 10;
/** 페이지 전환 간격(FRIENDSHIP 과 같은 10초). */
export const KDK_RANK_PAGE_MS = 10_000;

export interface RankPagePlan {
  /** 4위 이하 인원 */
  restCount: number;
  /** 한 페이지의 4위 이하 인원(순환하지 않으면 restCount) */
  pageSize: number;
  pages: number;
  rotating: boolean;
}

export function rankPagePlan(totalRanked: number): RankPagePlan {
  const restCount = Math.max(0, Math.floor(totalRanked) - 3);
  if (restCount <= KDK_RANK_ONE_PAGE_MAX) return { restCount, pageSize: restCount, pages: 1, rotating: false };
  return { restCount, pageSize: KDK_RANK_PAGE_SIZE, pages: Math.ceil(restCount / KDK_RANK_PAGE_SIZE), rotating: true };
}

export function clampRankPage(page: number, pages: number): number {
  if (!Number.isFinite(page) || pages <= 1) return 0;
  return Math.min(Math.max(0, Math.floor(page)), pages - 1);
}

/** 이 페이지에 보일 4위 이하 행의 범위(rest 배열 기준 0-based · end 미포함). */
export function rankPageRange(plan: RankPagePlan, page: number): { start: number; end: number } {
  if (!plan.rotating) return { start: 0, end: plan.restCount };
  const p = clampRankPage(page, plan.pages);
  const start = p * plan.pageSize;
  return { start, end: Math.min(plan.restCount, start + plan.pageSize) };
}

/**
 * 페이지 순환 타이머. pages > 1 일 때만 interval 하나를 돌린다(중복 없음 · unmount/순환 종료 시 정리).
 *   순위 데이터가 바뀌어도 interval 을 다시 만들지 않는다(pages 는 ref 로 읽음) → 페이지 · 주기 유지.
 *   resetKey(세션) 가 바뀔 때만 1페이지로.
 */
export function useKdkRankPageRotation(pages: number, resetKey: string, intervalMs: number = KDK_RANK_PAGE_MS) {
  const [page, setPage] = useState(0);
  const [fade, setFade] = useState(false);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  useEffect(() => { setPage(0); }, [resetKey]);
  const rotating = pages > 1;
  useEffect(() => {
    if (!rotating) return undefined;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    const next = () => setPage((p) => (clampRankPage(p, pagesRef.current) + 1) % Math.max(1, pagesRef.current));
    const t = setInterval(() => {
      if (reduced) { next(); return; }
      setFade(true);
      if (fadeTimer) clearTimeout(fadeTimer);
      fadeTimer = setTimeout(() => { next(); setFade(false); }, 300);
    }, intervalMs);
    return () => { clearInterval(t); if (fadeTimer) clearTimeout(fadeTimer); setFade(false); };
  }, [rotating, intervalMs]);
  return { page: clampRankPage(page, pages), fade };
}
