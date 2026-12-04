// FRIENDSHIP 교류전 — 관리 서비스(행사 admin 이상 · 일부 CEO/ADMIN 전용). 운영 RPC 만 호출한다.
//
//   RPC (SQL signature 그대로)
//     get_admin_friendship_event(p_slug text)                                         scorer 이상 · 아니면 null
//     friendship_create_event(p_slug text, p_title text)                              CEO/ADMIN
//     friendship_update_event(p_event uuid, p_patch jsonb, p_expected_version int)    admin
//     friendship_upsert_club(p_event, p_code, p_name, p_short_name, p_color, p_logo_url, p_sort smallint)  admin
//     friendship_upsert_players(p_event uuid, p_players jsonb)                        admin
//     friendship_set_courts(p_event uuid, p_courts jsonb)                             admin
//     friendship_replace_draw(p_event uuid, p_matches jsonb)                          admin
//     friendship_set_staff(p_event uuid, p_user uuid, p_role text|null)               CEO/ADMIN
//     friendship_amend_score(p_match, p_score1, p_score2, p_reason, p_expected_version)   admin
//     friendship_set_match_cancelled(p_match, p_cancel, p_reason, p_expected_version)     admin
//   F1.1
//     friendship_list_staff(p_event uuid)                                             admin · 읽기({ok, staff})
//     friendship_save_waiting_match(p_event, p_match|null, p_round, p_seq, p_group, p_kind, p_team1, p_team2,
//                                   p_expected_version, p_note)                       admin · 대기 경기 1건 추가/수정
//     update_event patch 에 starts_at 추가 · 상태 전환은 한 단계씩(eventRules) · finished 는 대기/진행 0 · archived 는 CEO/ADMIN
//
//   F1.2
//     friendship_list_admin_events()                                                  CEO/ADMIN 전체 · 운영진은 자기 행사 · 그 밖 forbidden
//     replace_draw · set_match_cancelled(복원) 가 같은 라운드 선수 중복 · 종료 행사 복원을 서버에서 거부 · finished → live 는 대기 0 이어도 허용
//     ⚠ 운영 SQL 이 아직 F1.1 이면 목록 RPC 가 없다(PGRST202) → isMissingRpcError 로 구분해 기존 '주소로 열기'로 대체한다.
//
//   ⚠ 미확정 정책(승리 점수 · 동점 · 클럽 스코어 산식)은 화면이 보낸 값만 전달한다. 이 모듈은 기본값을 넣지 않는다.

import type {
  AdminEventPayload,
  ClubInput,
  CourtInput,
  CreateEventOk,
  DrawMatchInput,
  EmptyOk,
  FriendshipError,
  FriendshipEventPatch,
  FriendshipResult,
  ListAdminEventsOk,
  FriendshipRpcClient,
  FriendshipStaffRole,
  ListStaffOk,
  PlayerInput,
  ReplaceDrawOk,
  SaveWaitingMatchOk,
  UpsertClubOk,
  UpsertPlayersOk,
  VersionOk,
  WaitingMatchInput,
} from './types';
import { FRIENDSHIP_EVENT_PATCH_KEYS } from './types';
import { invalidResponseError } from './messages';
import { callReadOkRpc, callReadRpc, callWriteRpc, isArr, isObj, type ClientSource } from './rpcCore';

export function isAdminEventPayload(v: unknown): v is AdminEventPayload {
  if (!isObj(v)) return false;
  const ev = v.event;
  if (!isObj(ev) || typeof ev.id !== 'string' || typeof ev.slug !== 'string' || typeof ev.version !== 'number') return false;
  if (v.my_role !== 'admin' && v.my_role !== 'scorer') return false;
  return isArr(v.clubs) && isArr(v.courts) && isArr(v.players) && isArr(v.matches) && isArr(v.ranking_all) && isArr(v.club_scores);
}

/**
 * 운영 payload.  ok + data=null → '행사가 없거나 이 행사 운영 권한이 없음'(서버가 둘을 구분하지 않는다).
 */
export async function fetchAdminFriendshipEvent(
  slug: string,
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<AdminEventPayload | null>> {
  const s = String(slug ?? '').trim();
  if (!s) return { ok: true, data: null };
  return callReadRpc(client as ClientSource, 'get_admin_friendship_event', { p_slug: s }, isAdminEventPayload);
}

export function createFriendshipEvent(input: { slug: string; title: string }, client?: FriendshipRpcClient) {
  return callWriteRpc<CreateEventOk>(client as ClientSource, 'friendship_create_event', {
    p_slug: input.slug,
    p_title: input.title,
  });
}

/** 서버 update_event 와 같은 검사: ISO 끝에 Z 또는 ±hh[:mm]. */
const STARTS_AT_OFFSET_RE = /(Z|z|[+-][0-9]{2}(:?[0-9]{2})?)$/;

/** 허용 키 밖의 값은 보내기 전에 막는다(서버도 unknown_field 로 거부). undefined 키는 보내지 않는다. */
export function sanitizeEventPatch(patch: FriendshipEventPatch): { patch: Record<string, unknown>; rejectedKeys: string[] } {
  const out: Record<string, unknown> = {};
  const rejectedKeys: string[] = [];
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (!(FRIENDSHIP_EVENT_PATCH_KEYS as readonly string[]).includes(k)) {
      rejectedKeys.push(k);
      continue;
    }
    if (v !== undefined) out[k] = v;
  }
  return { patch: out, rejectedKeys };
}

export async function updateFriendshipEvent(
  input: { eventId: string; patch: FriendshipEventPatch; expectedVersion: number },
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<VersionOk>> {
  const { patch, rejectedKeys } = sanitizeEventPatch(input.patch);
  if (rejectedKeys.length) {
    return {
      ok: false,
      error: { kind: 'rejected', reason: 'unknown_field', message: `변경할 수 없는 항목입니다(${rejectedKeys.join(', ')}).`, extra: { field: rejectedKeys[0] } },
    };
  }
  if (!Object.keys(patch).length) {
    return { ok: false, error: { kind: 'rejected', reason: 'invalid_patch', message: '변경할 항목이 없습니다.' } };
  }
  // F1.1: 시작 시각은 시간대가 있어야 한다(서버와 같은 규칙 · 보내기 전에 막아 안내를 분명히)
  if (typeof patch.starts_at === 'string' && !STARTS_AT_OFFSET_RE.test(patch.starts_at)) {
    return {
      ok: false,
      error: { kind: 'rejected', reason: 'invalid_value', message: '시작 시각에는 시간대(+09:00)가 있어야 합니다.', extra: { field: 'starts_at' } },
    };
  }
  return callWriteRpc<VersionOk>(client as ClientSource, 'friendship_update_event', {
    p_event: input.eventId,
    p_patch: patch,
    p_expected_version: input.expectedVersion,
  });
}

export function upsertFriendshipClub(input: { eventId: string; club: ClubInput }, client?: FriendshipRpcClient) {
  const c = input.club;
  return callWriteRpc<UpsertClubOk>(client as ClientSource, 'friendship_upsert_club', {
    p_event: input.eventId,
    p_code: c.code,
    p_name: c.name,
    p_short_name: c.short_name ?? null,
    p_color: c.color ?? null,
    p_logo_url: c.logo_url ?? null,
    p_sort: c.sort ?? null,
  });
}

/** 선수 일괄 등록 · 수정. 서버가 전부 검증 후 한 번에 반영(문제 있으면 아무것도 바뀌지 않음 → error.issues). */
export function upsertFriendshipPlayers(input: { eventId: string; players: PlayerInput[] }, client?: FriendshipRpcClient) {
  const rows = (input.players ?? []).map((p) => {
    const r: Record<string, unknown> = {
      name: p.name, club: p.club, stars: p.stars, group: p.group ?? '', member_id: p.member_id, active: p.active,
    };
    if (p.id) r.id = p.id;
    return r;
  });
  return callWriteRpc<UpsertPlayersOk>(client as ClientSource, 'friendship_upsert_players', {
    p_event: input.eventId,
    p_players: rows,
  });
}

/** 코트 구성 교체 — 목록에 없는 기존 코트는 서버가 비활성화(삭제 아님). 실제 코트 번호 그대로. */
export function setFriendshipCourts(input: { eventId: string; courts: CourtInput[] }, client?: FriendshipRpcClient) {
  const rows = (input.courts ?? []).map((k) => ({ court_no: k.court_no, group: k.group ?? '', active: k.active }));
  return callWriteRpc<EmptyOk>(client as ClientSource, 'friendship_set_courts', { p_event: input.eventId, p_courts: rows });
}

/** 대진 교체 — 이름 매칭이 끝난 player id 만 받는다(nameMatch.buildDrawPayload 결과). */
export function replaceFriendshipDraw(input: { eventId: string; matches: DrawMatchInput[] }, client?: FriendshipRpcClient) {
  const rows = (input.matches ?? []).map((m) => ({
    round: m.round, seq: m.seq, group: m.group ?? '', kind: m.kind, team1: m.team1, team2: m.team2,
  }));
  return callWriteRpc<ReplaceDrawOk>(client as ClientSource, 'friendship_replace_draw', { p_event: input.eventId, p_matches: rows });
}

/** 운영진 부여(role) · 회수(role=null). CEO/ADMIN 전용. */
export function setFriendshipStaff(
  input: { eventId: string; userId: string; role: FriendshipStaffRole | null },
  client?: FriendshipRpcClient,
) {
  return callWriteRpc<EmptyOk>(client as ClientSource, 'friendship_set_staff', {
    p_event: input.eventId,
    p_user: input.userId,
    p_role: input.role,
  });
}

/** 완료 경기 점수 정정(사유 필수). */
export function amendFriendshipScore(
  input: { matchId: string; score1: number; score2: number; reason: string; expectedVersion: number },
  client?: FriendshipRpcClient,
) {
  return callWriteRpc<VersionOk>(client as ClientSource, 'friendship_amend_score', {
    p_match: input.matchId,
    p_score1: input.score1,
    p_score2: input.score2,
    p_reason: input.reason,
    p_expected_version: input.expectedVersion,
  });
}

/** 대기 경기 취소(cancel=true) · 취소 경기 복원(cancel=false). */
export function setFriendshipMatchCancelled(
  input: { matchId: string; cancel: boolean; reason?: string | null; expectedVersion: number },
  client?: FriendshipRpcClient,
) {
  return callWriteRpc<VersionOk>(client as ClientSource, 'friendship_set_match_cancelled', {
    p_match: input.matchId,
    p_cancel: input.cancel,
    p_reason: input.reason ?? null,
    p_expected_version: input.expectedVersion,
  });
}

// ─── F1.1 ───────────────────────────────────────────────────────────────────
const isStaffList = (v: unknown): v is ListStaffOk =>
  isObj(v) && isArr(v.staff) && v.staff.every((s) => isObj(s) && typeof s.user_id === 'string' && (s.role === 'admin' || s.role === 'scorer'));

/**
 * 운영진 목록(행사 admin 이상). forbidden · not_found 를 구분해 돌려준다.
 *   반환 항목은 user_id · role · nickname · granted_at 뿐이다(이메일 등 없음).
 */
export async function listFriendshipStaff(
  input: { eventId: string },
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<ListStaffOk>> {
  const r = await callReadOkRpc<ListStaffOk>(client as ClientSource, 'friendship_list_staff', { p_event: input.eventId });
  if (r.ok && !isStaffList(r.data)) return { ok: false, error: invalidResponseError('friendship_list_staff') };
  return r;
}

/**
 * 대기 경기 1건 추가(matchId 없음) · 수정(matchId + expectedVersion). 행사 admin 이상.
 *   ⚠ 자동 재시도 없음(G12). 네트워크 오류 · stale 이면 verifyByRefetch — 재조회로 반영 여부를 확인한 뒤 다시 시도한다.
 *   ⚠ 수정에는 expectedVersion 이 필요하다. 없으면 보내지 않고 거부한다(서버도 stale 로 거부).
 */
export async function saveFriendshipWaitingMatch(
  input: WaitingMatchInput,
  client?: FriendshipRpcClient,
): Promise<FriendshipResult<SaveWaitingMatchOk>> {
  const editing = !!input.matchId;
  if (editing && (typeof input.expectedVersion !== 'number' || !Number.isInteger(input.expectedVersion))) {
    return { ok: false, error: { kind: 'rejected', reason: 'invalid_value', message: '수정할 경기의 버전 정보가 없습니다. 새로 고친 뒤 다시 시도해 주세요.', extra: { field: 'expected_version' } } };
  }
  return callWriteRpc<SaveWaitingMatchOk>(client as ClientSource, 'friendship_save_waiting_match', {
    p_event: input.eventId,
    p_match: editing ? input.matchId : null,
    p_round: input.round,
    p_seq: input.seq,
    p_group: input.group ?? null,
    p_kind: input.kind,
    p_team1: input.team1,
    p_team2: input.team2,
    p_expected_version: editing ? input.expectedVersion : null,
    p_note: input.note ?? null,
  });
}

// ─── F1.2 ───────────────────────────────────────────────────────────────────
const ROLE_OK = (v: unknown) => v === 'admin' || v === 'scorer';
const isAdminEventList = (v: unknown): v is ListAdminEventsOk =>
  isObj(v) && typeof v.is_full_admin === 'boolean' && isArr(v.events)
  && v.events.every((e) => isObj(e) && typeof e.event_id === 'string' && typeof e.slug === 'string' && typeof e.title === 'string'
    && typeof e.status === 'string' && ROLE_OK(e.my_role) && (e.staff_role === null || ROLE_OK(e.staff_role)));

/**
 * 서버에 RPC 가 없음(운영 SQL 미적용 · PostgREST 'function not found').
 *   PGRST202(스키마 캐시에 없음) · 42883(undefined_function) · 메시지 'Could not find the function'.
 */
export function isMissingRpcError(e: FriendshipError | null | undefined): boolean {
  if (!e) return false;
  const raw = String((e.extra as { raw?: unknown } | undefined)?.raw ?? '');
  const code = String((e.extra as { code?: unknown } | undefined)?.code ?? '');
  return e.reason === 'PGRST202' || code === 'PGRST202' || e.reason === '42883' || code === '42883' || /could not find the function/i.test(raw);
}

/**
 * 권한별 행사 목록(F1.2). 읽기 · 자동 재시도 무관(읽기).
 *   ok        → { is_full_admin, events }
 *   forbidden → 운영진으로 지정된 행사가 없는 회원
 *   isMissingRpcError(error) → 서버 F1.2 미적용(화면은 '행사 주소로 열기'로 대체)
 */
export async function listFriendshipAdminEvents(client?: FriendshipRpcClient): Promise<FriendshipResult<ListAdminEventsOk>> {
  const r = await callReadOkRpc<ListAdminEventsOk>(client as ClientSource, 'friendship_list_admin_events', {});
  if (r.ok && !isAdminEventList(r.data)) return { ok: false, error: invalidResponseError('friendship_list_admin_events') };
  return r;
}

export type FriendshipServerContract = 'f12' | 'f11' | 'unknown';

/**
 * 서버 SQL 계약 판별(F1.2 적용 여부) — 목록 RPC 존재로 판단한다(응답이 ok 이든 forbidden 이든 함수가 있으면 F1.2).
 *   운영 SQL 적용과 프런트 배포 사이 버전 차이에서 화면이 옛 규칙(F1.1)으로 안전하게 동작하게 하는 용도.
 *   network 등으로 알 수 없으면 'unknown'(화면은 F1.1 규칙으로 보수적으로 동작).
 */
export async function detectFriendshipServerContract(client?: FriendshipRpcClient): Promise<FriendshipServerContract> {
  const r = await callReadOkRpc<ListAdminEventsOk>(client as ClientSource, 'friendship_list_admin_events', {});
  if (r.ok) return 'f12';
  if (isMissingRpcError(r.error)) return 'f11';
  if (r.error.kind === 'forbidden' || r.error.kind === 'rejected') return 'f12';
  return 'unknown';
}
