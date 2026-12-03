// FRIENDSHIP 교류전 — RPC 호출 공통부(서비스 3종이 공유). DB 직접 테이블 쓰기 없음 — rpc() 만 쓴다.
//
//   · 오류를 빈 데이터로 바꾸지 않는다: 실패는 항상 { ok:false, error }.
//   · 쓰기 응답 jsonb {ok, reason} 을 해석한다. ok 가 true 가 아니면 실패(형식이 이상해도 실패).
//   · 기본 client 는 '@/lib/supabase' 를 지연 로드한다(테스트는 mock client 주입).

import type { FriendshipError, FriendshipResult, FriendshipRpcClient } from './types';
import { errorFromRejection, errorFromTransport, invalidResponseError } from './messages';

let defaultClientPromise: Promise<FriendshipRpcClient> | null = null;

/** 브라우저 공용 supabase client(지연 로드). */
export function getDefaultFriendshipClient(): Promise<FriendshipRpcClient> {
  if (!defaultClientPromise) {
    defaultClientPromise = import('@/lib/supabase').then((m) => m.supabase as unknown as FriendshipRpcClient);
  }
  return defaultClientPromise;
}

export type ClientSource = FriendshipRpcClient | undefined;
const resolveClient = async (c: ClientSource) => c ?? (await getDefaultFriendshipClient());

async function invoke(client: ClientSource, fn: string, args: Record<string, unknown>, write: boolean) {
  try {
    const c = await resolveClient(client);
    const { data, error } = await c.rpc(fn, args);
    if (error) return { ok: false as const, error: errorFromTransport(error, { write }) };
    return { ok: true as const, data };
  } catch (thrown) {
    // fetch 자체가 throw 한 경우(오프라인 등) — supabase-js 는 보통 error 로 주지만 방어.
    return { ok: false as const, error: errorFromTransport(thrown, { write }) };
  }
}

/**
 * 읽기 RPC. null 응답은 '없음/권한 없음'으로 따로 표시한다(빈 데이터로 바꾸지 않음).
 *   validate 가 false 면 invalid_response.
 */
export async function callReadRpc<T>(
  client: ClientSource,
  fn: string,
  args: Record<string, unknown>,
  validate: (v: unknown) => v is T,
): Promise<FriendshipResult<T | null>> {
  const r = await invoke(client, fn, args, false);
  if (!r.ok) return r;
  if (r.data === null || r.data === undefined) return { ok: true, data: null };
  if (!validate(r.data)) return { ok: false, error: invalidResponseError(fn) };
  return { ok: true, data: r.data };
}

/** 쓰기 RPC — 응답 jsonb {ok:true, ...rest} → rest. */
export async function callWriteRpc<T extends object>(
  client: ClientSource,
  fn: string,
  args: Record<string, unknown>,
): Promise<FriendshipResult<T>> {
  return callOkEnvelopeRpc<T>(client, fn, args, true);
}

/**
 * 읽기 RPC 중 {ok, reason} 봉투로 답하는 것(F1.1 friendship_list_staff).
 *   forbidden · not_found 를 서로 구분해 준다. 읽기이므로 network 오류에 verifyByRefetch 를 붙이지 않는다.
 */
export async function callReadOkRpc<T extends object>(
  client: ClientSource,
  fn: string,
  args: Record<string, unknown>,
): Promise<FriendshipResult<T>> {
  return callOkEnvelopeRpc<T>(client, fn, args, false);
}

async function callOkEnvelopeRpc<T extends object>(
  client: ClientSource,
  fn: string,
  args: Record<string, unknown>,
  write: boolean,
): Promise<FriendshipResult<T>> {
  const r = await invoke(client, fn, args, write);
  if (!r.ok) return r;
  const body = r.data;
  const invalid = (): FriendshipResult<T> => ({
    ok: false,
    error: write ? { ...invalidResponseError(fn), verifyByRefetch: true } : invalidResponseError(fn),
  });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
  const obj = body as Record<string, unknown>;
  if (obj.ok === true) {
    const { ok: _ok, ...rest } = obj;
    return { ok: true, data: rest as T };
  }
  if (obj.ok === false) {
    const error = errorFromRejection(obj);
    // stale(쓰기): 진짜 충돌이거나 '이미 반영된 요청'의 재전송일 수 있다 → 재조회로 확인.
    //   (F1.1 G12 로 교류전 쓰기 RPC 는 자동 재시도 대상에서 빠졌지만, 사람이 다시 누른 경우도 같은 처리)
    if (write && error.kind === 'conflict') error.verifyByRefetch = true;
    return { ok: false, error };
  }
  return invalid();
}

/**
 * 오래된 응답 방지 — 같은 화면에서 여러 번 불러올 때 '가장 마지막 요청'의 결과만 반영한다.
 *   const guard = createLatestGuard();  const t = guard.begin();  …await…  if (!guard.isLatest(t)) return;
 */
export function createLatestGuard() {
  let seq = 0;
  return {
    begin(): number {
      seq += 1;
      return seq;
    },
    isLatest(token: number): boolean {
      return token === seq;
    },
    /** 화면 이탈 등 — 진행 중 응답을 모두 버린다. */
    invalidate(): void {
      seq += 1;
    },
  };
}

/**
 * tick(version) 기준 역행 방지 — 이미 반영한 tick 보다 작은 스냅샷은 버린다.
 *   tick 이 null(아직 신호 행 없음)인 스냅샷은 비교 불가 → 요청 순서(createLatestGuard)만으로 판단.
 */
export function isSnapshotNotOlder(appliedTick: number | null | undefined, incomingTick: number | null | undefined): boolean {
  if (appliedTick === null || appliedTick === undefined) return true;
  if (incomingTick === null || incomingTick === undefined) return true;
  return incomingTick >= appliedTick;
}

export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const isArr = Array.isArray;

export type { FriendshipError };
