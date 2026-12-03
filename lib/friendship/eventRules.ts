// FRIENDSHIP 교류전 — 행사 상태 전환 · 서울 기준 시작 시각(F1.1). 순수 함수만.
//
//   ⚠ 상태 전환표는 SQL friendship_status_transition_ok 와 같은 '안내용 사본'이다. 최종 판정은 서버가 한다
//     (finished 는 대기 · 진행 경기 0 · live→draw 는 진행 · 완료 경기 0 · archived 진입/해제는 CEO/ADMIN ·
//      live 진입은 F1 조건 — 모두 서버 검사).
//   ⚠ 시작 시각은 항상 '+09:00' 을 붙여 보낸다. 시간대 없는 값은 서버가 거부한다(서버 기본 시간대 UTC 로 9시간 밀리는 사고 방지).
//     대한민국은 일광절약시간이 없어 +09:00 고정이 정확하다.

import type { FriendshipEventStatus } from './types';

/** SQL friendship_status_transition_ok 와 같은 목록(from → to). */
export const FRIENDSHIP_STATUS_TRANSITIONS: Readonly<Record<FriendshipEventStatus, readonly FriendshipEventStatus[]>> = {
  draft: ['roster'],
  roster: ['draft', 'draw'],
  draw: ['roster', 'live'],
  live: ['draw', 'finished'],
  finished: ['live', 'archived'],
  archived: ['finished'],
};

export function isStatusTransitionAllowed(from: FriendshipEventStatus, to: FriendshipEventStatus): boolean {
  return (FRIENDSHIP_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * 화면에 보여 줄 다음 상태 후보(서버 규칙과 같은 조건으로 숨김 — 모르면 숨기는 쪽이 안전하다).
 *   · archived 진입 · 해제: CEO/ADMIN 만(isFullAdmin 을 모르면 숨김)
 *   · live → draw: 진행 · 완료 경기가 하나도 없을 때만(hasProgressMatches 가 false 로 확인될 때만 보임).
 *     경기가 시작된 뒤의 대진 변경은 대기 경기 추가 · 수정(saveFriendshipWaitingMatch)으로 한다.
 */
export function nextStatusOptions(
  from: FriendshipEventStatus,
  isFullAdmin: boolean | undefined,
  hasProgressMatches?: boolean,
): FriendshipEventStatus[] {
  return (FRIENDSHIP_STATUS_TRANSITIONS[from] ?? []).filter((to) => {
    if ((to === 'archived' || from === 'archived') && isFullAdmin !== true) return false;
    if (from === 'live' && to === 'draw' && hasProgressMatches !== false) return false;
    return true;
  });
}

/** 운영 payload 경기 목록 → 진행 · 완료 경기가 있는가(live → draw 가능 여부 판단용). */
export function hasProgressMatches(matches: ReadonlyArray<{ status: string }>): boolean {
  return matches.some((m) => m.status === 'playing' || m.status === 'complete');
}

export const FRIENDSHIP_STATUS_LABEL: Readonly<Record<FriendshipEventStatus, string>> = {
  draft: '준비',
  roster: '명단',
  draw: '대진',
  live: '진행',
  finished: '종료',
  archived: '보관',
};

// ─── 서울 기준 시작 시각 ─────────────────────────────────────────────────────
const SEOUL_OFFSET_MIN = 9 * 60;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

/**
 * 서울 날짜 'YYYY-MM-DD' + 시각 'HH:MM' → 서버로 보낼 ISO('YYYY-MM-DDTHH:MM:00+09:00').
 *   형식 · 범위가 틀리면 null(추정해서 고치지 않는다).
 */
export function seoulDateTimeToIso(date: string, time: string): string | null {
  const d = DATE_RE.exec(String(date ?? '').trim());
  const t = TIME_RE.exec(String(time ?? '').trim());
  if (!d || !t) return null;
  const [y, mo, da] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [h, mi] = [Number(t[1]), Number(t[2])];
  if (mo < 1 || mo > 12 || da < 1 || h > 23 || mi > 59) return null;
  const probe = new Date(Date.UTC(y, mo - 1, da));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== da) return null;   // 2월 30일 등
  return `${d[1]}-${d[2]}-${d[3]}T${String(h).padStart(2, '0')}:${t[2]}:00+09:00`;
}

/** ISO(어느 시간대든) → 서울 기준 { date: 'YYYY-MM-DD', time: 'HH:MM' }. 해석 불가면 null. */
export function isoToSeoulParts(iso: string | null | undefined): { date: string; time: string } | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const s = new Date(ms + SEOUL_OFFSET_MIN * 60_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${s.getUTCFullYear()}-${p(s.getUTCMonth() + 1)}-${p(s.getUTCDate())}`,
    time: `${p(s.getUTCHours())}:${p(s.getUTCMinutes())}`,
  };
}

/** 서버 규칙과 같은 사전 확인: 서울 기준 날짜 = 행사 날짜. 둘 중 하나라도 없으면 확인할 것이 없음(true). */
export function startsAtMatchesEventDate(startsAt: string | null | undefined, eventDate: string | null | undefined): boolean {
  if (!startsAt || !eventDate) return true;
  const parts = isoToSeoulParts(startsAt);
  return !!parts && parts.date === eventDate;
}

/** 표시용 '오전 10:00' · '오후 1:30'(서울). 해석 불가면 null. */
export function formatSeoulTime(iso: string | null | undefined): string | null {
  const parts = isoToSeoulParts(iso);
  if (!parts) return null;
  const [h, m] = parts.time.split(':').map(Number);
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}:${String(m).padStart(2, '0')}`;
}
