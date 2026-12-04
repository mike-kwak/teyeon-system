'use client';

// FRIENDSHIP 공개 참가자 화면(F5) — 행사 데이터 공급(레이아웃 1곳 · 페이지 이동마다 다시 조회 · 구독하지 않는다).
//
//   읽기   : get_public_friendship_event(slug) 하나(publicService). 관리자 RPC · 쓰기 RPC · 테이블 직접 조회 없음.
//   null   : 공개되지 않은 행사(draft) · 없는 slug → phase 'missing' · 이전에 보이던 데이터도 즉시 지운다.
//   오류   : 네트워크 · 서버 오류 → 이미 보이던 화면은 유지하고 안내만(빈 화면으로 바꾸지 않음).
//   순서   : createLatestGuard(마지막 요청만 반영) + tick version 역행 방지(isSnapshotNotOlder).
//   실시간 : friendship_event_ticks 를 이 행사(event_id)만 구독 → 220ms debounce 후 재조회.
//            끊기면 제한 polling(15초) · backoff 재구독 · 재연결 시 1회 재조회 · 화면 복귀 · 포커스 · 온라인 복귀 시 재조회.
//   ⚠ 운영 화면(ConsoleContext)과 같은 패턴이지만 공개 전용으로 분리했다(운영 코드 무변경).

import React from 'react';
import type { FriendshipError, PublicEventPayload } from '@/lib/friendship/types';
import {
  createTickSyncController,
  fetchPublicFriendshipEvent,
  subscribeFriendshipTicks,
  tickSubscriptionKey,
  type TickRealtimeClient,
} from '@/lib/friendship/publicService';
import { createLatestGuard, isSnapshotNotOlder } from '@/lib/friendship/rpcCore';

export type PublicPhase = 'loading' | 'ready' | 'missing' | 'error';
export type PublicLink = 'connecting' | 'live' | 'polling';

export interface PublicValue {
  slug: string;
  phase: PublicPhase;
  payload: PublicEventPayload | null;
  /** 마지막 재조회 실패(화면은 이전 데이터 유지). 성공하면 null. */
  error: FriendshipError | null;
  link: PublicLink;
  lastSyncedAt: Date | null;
  reload: () => Promise<void>;
}

const Ctx = React.createContext<PublicValue | null>(null);

export function usePublicEvent(): PublicValue {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('usePublicEvent: FriendshipPublicProvider 밖에서 사용');
  return v;
}

export const PUBLIC_TICK_DEBOUNCE_MS = 220;
export const PUBLIC_RESUME_GAP_MS = 2_000;
export function publicResubscribeDelayMs(attempt: number): number {
  const n = Math.max(0, Math.min(5, Math.trunc(attempt)));
  return Math.min(30_000, 1_000 * 2 ** n);
}

export function FriendshipPublicProvider({ slug, children }: { slug: string; children: React.ReactNode }) {
  const [phase, setPhase] = React.useState<PublicPhase>('loading');
  const [payload, setPayload] = React.useState<PublicEventPayload | null>(null);
  const [error, setError] = React.useState<FriendshipError | null>(null);
  const [link, setLink] = React.useState<PublicLink>('connecting');
  const [lastSyncedAt, setLastSyncedAt] = React.useState<Date | null>(null);
  const guardRef = React.useRef(createLatestGuard());
  const payloadRef = React.useRef<PublicEventPayload | null>(null);

  const reload = React.useCallback(async () => {
    const token = guardRef.current.begin();
    const r = await fetchPublicFriendshipEvent(slug);
    if (!guardRef.current.isLatest(token)) return;
    if (!r.ok) {
      setError(r.error);
      if (!payloadRef.current) setPhase('error');
      return;
    }
    setError(null);
    setLastSyncedAt(new Date());
    if (!r.data) {
      // 공개 불가 · 없는 행사 — 이전 공개 데이터를 계속 보여 주지 않는다.
      payloadRef.current = null;
      setPayload(null);
      setPhase('missing');
      return;
    }
    const prev = payloadRef.current;
    if (prev && prev.event.event_id === r.data.event.event_id && !isSnapshotNotOlder(prev.event.version, r.data.event.version)) return;
    payloadRef.current = r.data;
    setPayload(r.data);
    setPhase('ready');
  }, [slug]);

  React.useEffect(() => {
    const guard = guardRef.current;
    void reload();
    return () => guard.invalidate();
  }, [reload]);

  // 실시간 — 행사 단위 controller 1개 · 구독만 다시 만든다(재구독해도 polling 유지).
  const eventId = payload ? tickSubscriptionKey(payload) : null;
  const hasPayload = !!payload;
  const [ctl, setCtl] = React.useState<ReturnType<typeof createTickSyncController> | null>(null);
  React.useEffect(() => {
    if (!hasPayload) return;
    const c = createTickSyncController({ refetch: () => reload() });
    setCtl(c);
    return () => { c.stop(); setCtl(null); };
  }, [hasPayload, eventId, reload]);

  const [epoch, setEpoch] = React.useState(0);
  const attemptRef = React.useRef(0);
  React.useEffect(() => {
    if (!ctl) return;
    let cancelled = false;
    let unsub: (() => void) | null = null;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    let resub: ReturnType<typeof setTimeout> | null = null;
    const onTick = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => { debounce = null; ctl.onTick(); }, PUBLIC_TICK_DEBOUNCE_MS);
    };
    void (async () => {
      try {
        const { supabase } = await import('@/lib/supabase');
        if (cancelled) return;
        unsub = subscribeFriendshipTicks(supabase as unknown as TickRealtimeClient, {
          eventId, // null(F1 서버) 이면 전체 구독으로 대체
          channelKey: `public-${eventId ?? slug}`,
          onTick,
          onStatus: (s) => {
            if (cancelled) return;
            ctl.onStatus(s);
            const st = ctl.getState();
            setLink(st === 'live' ? 'live' : st === 'polling' ? 'polling' : 'connecting');
            if (s === 'SUBSCRIBED') attemptRef.current = 0;
            else if ((s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') && !resub) {
              const delay = publicResubscribeDelayMs(attemptRef.current);
              attemptRef.current += 1;
              resub = setTimeout(() => { if (!cancelled) setEpoch((x) => x + 1); }, delay);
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
  }, [ctl, eventId, slug, epoch]);

  // 화면 복귀 · 포커스 · 온라인 복귀 → 최신 상태(짧은 간격 중복은 건너뜀)
  React.useEffect(() => {
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - last < PUBLIC_RESUME_GAP_MS) return;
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
  }, [reload]);

  const value = React.useMemo<PublicValue>(() => ({ slug, phase, payload, error, link, lastSyncedAt, reload }),
    [slug, phase, payload, error, link, lastSyncedAt, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
