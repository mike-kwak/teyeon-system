// FRIENDSHIP 교류전 — 공개 서비스(anon · 로그인 공통). 공개 RPC 2개 + Realtime 신호.
//
//   get_public_friendship_event(p_slug text) → jsonb | null   (draft · 없는 slug = null)
//   get_friendship_banners()                 → jsonb 배열      (배너 노출 중 · draft/archived 제외)
//   Realtime: friendship_event_ticks(event_id · version · updated_at)만 구독 가능. 점수는 신호를 받은 뒤 RPC 재조회.
//
//   F1.1(G11): 공개 payload event.event_id 로 그 행사 ticks 만 구독한다(tickSubscriptionKey) → 다른 행사 변경으로 재조회하지 않음.
//     F1 서버(event_id 없음)이면 전체 ticks 구독으로 대체한다(기존 동작).
//   연결 끊김 · 재연결 · Realtime 실패는 createTickSyncController 가 처리한다(재연결 시 1회 재조회 · 끊긴 동안만 제한 polling).

import type {
  FriendshipBanner,
  FriendshipResult,
  FriendshipRpcClient,
  PublicEventPayload,
} from './types';
import { callReadRpc, isArr, isObj, type ClientSource } from './rpcCore';

export function isPublicEventPayload(v: unknown): v is PublicEventPayload {
  if (!isObj(v)) return false;
  const ev = v.event;
  const rk = v.ranking;
  if (!isObj(ev) || typeof ev.slug !== 'string' || typeof ev.title !== 'string' || typeof ev.status !== 'string') return false;
  if (!isArr(v.clubs) || !isArr(v.courts) || !isArr(v.players) || !isArr(v.matches)) return false;
  if (!isObj(rk) || !isArr(rk.all) || !isObj(rk.groups)) return false;
  if ('club_scores' in v && !isArr(v.club_scores)) return false;
  return true;
}

export function isBannerList(v: unknown): v is FriendshipBanner[] {
  return isArr(v) && v.every((b) => isObj(b) && typeof b.slug === 'string' && typeof b.title === 'string' && isArr(b.clubs));
}

/**
 * 공개 행사 payload.
 *   ok + data=null → '공개된 행사가 없음'(draft · 없는 slug). 오류와 구분된다.
 */
export async function fetchPublicFriendshipEvent(
  slug: string,
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<PublicEventPayload | null>> {
  const s = String(slug ?? '').trim();
  if (!s) return { ok: true, data: null };
  return callReadRpc(client as ClientSource, 'get_public_friendship_event', { p_slug: s }, isPublicEventPayload);
}

/** 메인 배너 목록. 서버가 [] 를 주면 빈 목록(정상). 실패는 실패로 돌려준다. */
export async function fetchFriendshipBanners(client?: FriendshipRpcClient): Promise<FriendshipResult<FriendshipBanner[]>> {
  const r = await callReadRpc(client as ClientSource, 'get_friendship_banners', {}, isBannerList);
  if (!r.ok) return r;
  return { ok: true, data: r.data ?? [] };
}

// ─── Realtime 신호 ───────────────────────────────────────────────────────────
/** supabase-js channel 의 최소 형태(테스트 mock 가능). */
export interface TickChannelLike {
  on(type: 'postgres_changes', filter: Record<string, unknown>, cb: (payload: { new?: unknown }) => void): TickChannelLike;
  subscribe(cb?: (status: string) => void): unknown;
}
export interface TickRealtimeClient {
  channel(name: string): TickChannelLike;
  removeChannel(ch: unknown): unknown;
}
export interface TickSignal {
  eventId: string | null;
  version: number | null;
}

/**
 * friendship_event_ticks 신호 구독. eventId 가 있으면 그 행사만(운영 화면), 없으면 전체(공개 화면).
 *   onTick 은 '다시 불러오라'는 신호일 뿐이다 — 점수 · 순위는 반드시 RPC 로 재조회한다.
 *   onStatus 로 CHANNEL_ERROR · TIMED_OUT 을 받아 폴링 대체 여부를 화면이 정한다.
 * @returns 구독 해제 함수
 */
export function subscribeFriendshipTicks(
  client: TickRealtimeClient,
  opts: { eventId?: string | null; channelKey: string; onTick: (s: TickSignal) => void; onStatus?: (status: string) => void },
): () => void {
  const filter: Record<string, unknown> = { event: '*', schema: 'public', table: 'friendship_event_ticks' };
  if (opts.eventId) filter.filter = `event_id=eq.${opts.eventId}`;
  const ch = client
    .channel(`friendship-ticks:${opts.channelKey}`)
    .on('postgres_changes', filter, (payload) => {
      const row = isObj(payload?.new) ? payload.new : {};
      const version = typeof row.version === 'number' ? row.version : row.version != null ? Number(row.version) : null;
      opts.onTick({
        eventId: typeof row.event_id === 'string' ? row.event_id : null,
        version: version !== null && Number.isFinite(version) ? version : null,
      });
    });
  ch.subscribe((status: string) => opts.onStatus?.(status));
  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    client.removeChannel(ch);
  };
}

// ─── F1.1(G11): 행사별 구독 키 · 재연결 재조회 · 제한 polling ─────────────────────
/** 공개 payload → ticks 구독 필터에 쓸 행사 id. 없으면(F1 서버) null = 전체 구독으로 대체. */
export function tickSubscriptionKey(payload: Pick<PublicEventPayload, 'event'> | null | undefined): string | null {
  const id = payload?.event?.event_id;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export type TickSyncState = 'connecting' | 'live' | 'polling' | 'stopped';

export interface TickSyncTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface TickSyncController {
  /** subscribeFriendshipTicks 의 onStatus 에 연결. */
  onStatus(status: string): void;
  /** subscribeFriendshipTicks 의 onTick 에 연결. */
  onTick(): void;
  /** 화면 이탈 — polling 정지 · 이후 신호 무시. */
  stop(): void;
  getState(): TickSyncState;
}

/** polling 주기 하한 · 기본(전광판 · 공개 화면 여러 대가 동시에 켜져도 부담이 작도록). */
export const TICK_POLL_MIN_MS = 10_000;
export const TICK_POLL_DEFAULT_MS = 15_000;

/**
 * Realtime 상태 → 재조회 정책.
 *   SUBSCRIBED                     : 연결(재연결 포함)될 때마다 1회 재조회(끊긴 동안 놓친 변경 보충) · polling 정지
 *   CHANNEL_ERROR · TIMED_OUT · CLOSED : 끊긴 동안에만 pollMs 간격 재조회(하한 10초)
 *   onTick                          : 즉시 재조회(실제 데이터는 RPC · 늦은 응답은 화면의 createLatestGuard 가 버림)
 *   refetch 는 같은 순간 겹쳐 부르지 않는다(진행 중이면 끝난 뒤 1회만 더).
 */
export function createTickSyncController(opts: {
  refetch: () => void | Promise<unknown>;
  pollMs?: number;
  timers?: TickSyncTimers;
}): TickSyncController {
  const pollMs = Math.max(TICK_POLL_MIN_MS, Number.isFinite(opts.pollMs) ? Number(opts.pollMs) : TICK_POLL_DEFAULT_MS);
  const timers: TickSyncTimers = opts.timers ?? {
    setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: (h) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>),
  };
  let state: TickSyncState = 'connecting';
  let poll: unknown = null;
  let running = false;
  let again = false;
  const stopped = () => state === 'stopped';   // await 뒤에 다시 읽기 위해 함수로(타입 좁힘 방지)

  const run = async () => {
    if (stopped()) return;
    if (running) { again = true; return; }
    running = true;
    try {
      await opts.refetch();
    } catch {
      /* 실패 표시는 refetch 쪽(화면) 책임 — 여기서는 다음 신호 · polling 을 계속 받는다 */
    } finally {
      running = false;
      if (again && !stopped()) { again = false; void run(); }
      else again = false;
    }
  };
  const stopPoll = () => { if (poll !== null) { timers.clearInterval(poll); poll = null; } };

  return {
    onStatus(status: string) {
      if (state === 'stopped') return;
      if (status === 'SUBSCRIBED') {
        stopPoll();
        state = 'live';
        void run();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        state = 'polling';
        if (poll === null) poll = timers.setInterval(() => { void run(); }, pollMs);
      }
    },
    onTick() {
      if (state !== 'stopped') void run();
    },
    stop() {
      stopPoll();
      state = 'stopped';
    },
    getState: () => state,
  };
}
