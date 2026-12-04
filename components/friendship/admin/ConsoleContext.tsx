'use client';

// FRIENDSHIP 운영 콘솔 — 행사 데이터 공급(페이지마다 권한 확인 · 조회 코드를 반복하지 않는다).
//
//   읽기  : fetchAdminFriendshipEvent(slug) — scorer 이상만 payload, 아니면 null(행사 없음과 권한 없음을 구분하지 않음 → 같은 안내).
//           createLatestGuard 로 늦게 도착한 응답을 버린다.
//   실시간 : friendship_event_ticks 를 이 행사 id 로만 구독 → 신호가 오면 재조회. 끊기면 제한 polling(F1.1 tick sync).
//   쓰기  : useConsoleWrite().run(fn) — 중복 클릭 방지 · 성공 후 재조회 · stale 은 입력 보존 + 재조회 · 응답 유실은 '반영 여부 확인'.
//           쓰기 RPC 는 자동 재시도하지 않는다(lib/supabaseRetryPolicy NO_RETRY_RPCS).

import React from 'react';
import type { AdminEventPayload, FriendshipError, FriendshipResult } from '@/lib/friendship/types';
import { fetchAdminFriendshipEvent } from '@/lib/friendship/adminService';
import { createLatestGuard } from '@/lib/friendship/rpcCore';
import { createTickSyncController, subscribeFriendshipTicks, type TickRealtimeClient } from '@/lib/friendship/publicService';
import { consoleRoleOf, pushRecentEvent, parseRecentEvents, RECENT_EVENTS_KEY, type ConsoleRole } from '@/lib/friendship/adminConsole';

export type LoadPhase = 'loading' | 'ready' | 'missing' | 'error';
export type LinkState = 'idle' | 'live' | 'polling';

interface ConsoleValue {
  slug: string;
  phase: LoadPhase;
  payload: AdminEventPayload | null;
  error: FriendshipError | null;
  refreshing: boolean;
  role: ConsoleRole | null;
  link: LinkState;
  lastSyncedAt: Date | null;
  reload: () => Promise<AdminEventPayload | null>;
}

const Ctx = React.createContext<ConsoleValue | null>(null);

/** KDK LIVE COURT 와 같은 debounce(220ms) — 여러 변경 신호가 몰려도 재조회는 1회. */
export const TICK_DEBOUNCE_MS = 220;
/** 화면 복귀 · 포커스 · 온라인 복귀 재조회 최소 간격. */
export const RESUME_REFRESH_GAP_MS = 2_000;
/** 채널 오류 뒤 다시 구독할 때까지 대기(1s → 2s → 4s … 최대 30s). */
export function resubscribeDelayMs(attempt: number): number {
  const n = Math.max(0, Math.min(5, Math.trunc(attempt)));
  return Math.min(30_000, 1_000 * 2 ** n);
}

export function useConsole(): ConsoleValue {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useConsole: FriendshipConsoleProvider 밖에서 사용');
  return v;
}
/** Provider 밖(행사 목록 화면 등)에서도 쓸 수 있는 버전 — 없으면 null. */
export function useConsoleOptional(): ConsoleValue | null {
  return React.useContext(Ctx);
}
/** payload 가 준비된 화면에서만 쓰는 단축(준비 전이면 null). */
export function useReadyPayload(): AdminEventPayload | null {
  const v = useConsole();
  return v.phase === 'ready' ? v.payload : null;
}

function rememberRecent(slug: string, title: string) {
  try {
    const list = parseRecentEvents(window.localStorage.getItem(RECENT_EVENTS_KEY));
    window.localStorage.setItem(RECENT_EVENTS_KEY, JSON.stringify(pushRecentEvent(list, { slug, title, openedAt: new Date().toISOString() })));
  } catch {
    /* 저장소 차단(사생활 보호 모드 등) — 최근 목록만 빠진다 */
  }
}

export function FriendshipConsoleProvider({ slug, children, enabled = true }: { slug: string; children: React.ReactNode; enabled?: boolean }) {
  const [phase, setPhase] = React.useState<LoadPhase>('loading');
  const [payload, setPayload] = React.useState<AdminEventPayload | null>(null);
  const [error, setError] = React.useState<FriendshipError | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [link, setLink] = React.useState<LinkState>('idle');
  const [lastSyncedAt, setLastSyncedAt] = React.useState<Date | null>(null);
  const guardRef = React.useRef(createLatestGuard());
  const payloadRef = React.useRef<AdminEventPayload | null>(null);

  const reload = React.useCallback(async (): Promise<AdminEventPayload | null> => {
    const token = guardRef.current.begin();
    setRefreshing(true);
    const r: FriendshipResult<AdminEventPayload | null> = await fetchAdminFriendshipEvent(slug);
    if (!guardRef.current.isLatest(token)) return payloadRef.current;
    setRefreshing(false);
    if (!r.ok) {
      setError(r.error);
      // 이미 화면에 데이터가 있으면 유지(실패를 빈 데이터로 바꾸지 않는다) — 오류 알림만.
      if (!payloadRef.current) setPhase('error');
      return payloadRef.current;
    }
    setError(null);
    setLastSyncedAt(new Date());
    if (!r.data) {
      payloadRef.current = null;
      setPayload(null);
      setPhase('missing');
      return null;
    }
    payloadRef.current = r.data;
    setPayload(r.data);
    setPhase('ready');
    rememberRecent(r.data.event.slug, r.data.event.title);
    return r.data;
  }, [slug]);

  React.useEffect(() => {
    if (!enabled) return;
    const guard = guardRef.current;
    void reload();
    return () => guard.invalidate();
  }, [reload, enabled]);

  // 실시간: 이 행사 tick 만 구독(F1.1 행사별 키). 실패 · 끊김이면 제한 polling.
  //   F4(KDK LIVE COURT 패턴): 신호는 220ms debounce 후 1회 재조회 · 채널 오류면 backoff 로 다시 구독(재연결되면 controller 가 전체 재조회)
  //   · 화면 복귀(visibility) · 포커스 · 온라인 복귀 때 최신 상태 재조회(짧은 간격 중복은 건너뜀).
  const eventId = payload?.event.id ?? null;
  const [channelEpoch, setChannelEpoch] = React.useState(0);
  const resubAttemptRef = React.useRef(0);
  // controller 는 행사 단위로 하나 — 다시 구독해도 polling 이 끊기지 않게(구독만 새로 만든다).
  const [ctl, setCtl] = React.useState<ReturnType<typeof createTickSyncController> | null>(null);
  React.useEffect(() => {
    if (!eventId || !enabled) return;
    const c = createTickSyncController({ refetch: () => reload() });
    setCtl(c);
    return () => { c.stop(); setCtl(null); };
  }, [eventId, enabled, reload]);
  React.useEffect(() => {
    if (!eventId || !enabled || !ctl) return;
    let unsub: (() => void) | null = null;
    let cancelled = false;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    let resub: ReturnType<typeof setTimeout> | null = null;
    const onTick = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => { debounce = null; ctl.onTick(); }, TICK_DEBOUNCE_MS);
    };
    void (async () => {
      try {
        const { supabase } = await import('@/lib/supabase');
        if (cancelled) return;
        unsub = subscribeFriendshipTicks(supabase as unknown as TickRealtimeClient, {
          eventId,
          channelKey: `admin-${eventId}`,
          onTick,
          onStatus: (s) => {
            if (cancelled) return;
            ctl.onStatus(s);
            const st = ctl.getState();
            setLink(st === 'live' ? 'live' : st === 'polling' ? 'polling' : 'idle');
            if (s === 'SUBSCRIBED') resubAttemptRef.current = 0;
            else if ((s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') && !resub) {
              const delay = resubscribeDelayMs(resubAttemptRef.current);
              resubAttemptRef.current += 1;
              resub = setTimeout(() => { if (!cancelled) setChannelEpoch((x) => x + 1); }, delay);
            }
          },
        });
      } catch {
        ctl.onStatus('CHANNEL_ERROR');
        setLink('polling');
      }
    })();
    return () => {
      cancelled = true;
      if (debounce) clearTimeout(debounce);
      if (resub) clearTimeout(resub);
      unsub?.();
    };
  }, [eventId, enabled, ctl, channelEpoch]);

  React.useEffect(() => {
    if (!eventId || !enabled) return;
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - last < RESUME_REFRESH_GAP_MS) return;
      last = now;
      void reload();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [eventId, enabled, reload]);

  const value = React.useMemo<ConsoleValue>(() => ({
    slug, phase, payload, error, refreshing, link, lastSyncedAt, reload,
    role: payload ? consoleRoleOf(payload) : null,
  }), [slug, phase, payload, error, refreshing, link, lastSyncedAt, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ─── 쓰기 공통 처리 ─────────────────────────────────────────────────────────
export interface WriteNotice {
  tone: 'ok' | 'warn' | 'err' | 'info';
  text: string;
  /** 응답 유실 — 다시 저장하지 말고 반영 여부를 확인하게 한다. */
  verify?: boolean;
  reason?: string;
}

/**
 * 쓰기 실행기. 같은 화면에서 동시에 두 번 실행되지 않는다(busy).
 *   ok        → 재조회 → onOk
 *   conflict  → 입력값은 그대로 두고 최신 상태 재조회 + 안내(자동 덮어쓰기 없음)
 *   network   → '반영 여부 확인'(재조회 버튼) — 자동 재전송 없음
 */
export function useConsoleWrite() {
  const { reload } = useConsole();
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [notice, setNotice] = React.useState<WriteNotice | null>(null);

  const run = React.useCallback(async <T,>(
    fn: () => Promise<FriendshipResult<T>>,
    opts: { success?: string; onOk?: (data: T) => void; onFail?: (e: FriendshipError) => void; reloadOnOk?: boolean } = {},
  ): Promise<FriendshipResult<T> | null> => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const r = await fn();
      if (r.ok) {
        if (opts.reloadOnOk !== false) await reload();
        if (opts.success) setNotice({ tone: 'ok', text: opts.success });
        opts.onOk?.(r.data);
      } else {
        const e = r.error;
        if (e.kind === 'conflict') {
          await reload();
          setNotice({ tone: 'warn', reason: e.reason, text: '다른 운영자가 먼저 변경했습니다. 내 입력은 저장되지 않았고 최신 상태를 불러왔습니다. 확인한 뒤 다시 저장해 주세요.' });
        } else if (e.verifyByRefetch) {
          setNotice({ tone: 'err', verify: true, reason: e.reason, text: '응답을 받지 못했습니다. 다시 저장하지 말고 ‘반영 여부 확인’을 눌러 실제 상태를 확인해 주세요.' });
        } else {
          setNotice({ tone: e.kind === 'forbidden' ? 'warn' : 'err', reason: e.reason, text: e.message });
        }
        opts.onFail?.(e);
      }
      return r;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [reload]);

  const verify = React.useCallback(async () => {
    setNotice({ tone: 'info', text: '최신 상태를 불러오는 중…' });
    const p = await reload();
    setNotice(p
      ? { tone: 'info', text: '최신 상태를 불러왔습니다. 화면의 값으로 반영 여부를 확인해 주세요(반영되지 않았다면 그때 다시 저장).' }
      : { tone: 'warn', text: '행사 정보를 불러오지 못했습니다. 연결을 확인해 주세요.' });
  }, [reload]);

  return { run, busy, notice, setNotice, verify };
}
