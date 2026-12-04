// FRIENDSHIP 교류전 — RPC 계약 타입(단일 정의).
//
//   기준: supabase/friendship/add_friendship_platform.sql (운영 적용본, SHA-256 8871843a…f140e)
//         + add_friendship_f1_1_safety.sql (F1.1 — 운영 미적용 · 승인 대기).
//   ⚠ F1.1 에서 생긴 키는 선택(?)으로 둔다 — F1.1 적용 전 서버에서도 화면이 깨지지 않게(없으면 '기능 없음'으로 처리).
//   ⚠ 이 파일의 키 이름 · nullable 여부는 SQL 의 jsonb_build_object / to_jsonb 결과를 그대로 옮긴 것이다.
//     SQL 을 바꾸지 않는 한 임의로 바꾸지 않는다(화면 편의 가공은 다른 모듈에서).
//   ⚠ 미확정 정책(승리 점수 · 동점 처리 · 클럽 스코어 산식)은 서버 값(NULL = 미정)을 그대로 둔다.

// ─── 열거값(SQL check 제약과 같음) ───────────────────────────────────────────
export const FRIENDSHIP_EVENT_STATUSES = ['draft', 'roster', 'draw', 'live', 'finished', 'archived'] as const;
export type FriendshipEventStatus = (typeof FRIENDSHIP_EVENT_STATUSES)[number];

export const FRIENDSHIP_OPS_MODES = ['unified', 'split'] as const;
export type FriendshipOpsMode = (typeof FRIENDSHIP_OPS_MODES)[number];

export const FRIENDSHIP_TIE_POLICIES = ['reject', 'exclude'] as const;
export type FriendshipTiePolicy = (typeof FRIENDSHIP_TIE_POLICIES)[number];

export const FRIENDSHIP_CLUB_SCORE_RULES = ['club_battle_only', 'per_player_team_games'] as const;
export type FriendshipClubScoreRule = (typeof FRIENDSHIP_CLUB_SCORE_RULES)[number];

export const FRIENDSHIP_MATCH_STATUSES = ['waiting', 'playing', 'complete', 'cancelled'] as const;
export type FriendshipMatchStatus = (typeof FRIENDSHIP_MATCH_STATUSES)[number];

export const FRIENDSHIP_MATCH_KINDS = ['mixed', 'club_battle'] as const;
export type FriendshipMatchKind = (typeof FRIENDSHIP_MATCH_KINDS)[number];

export const FRIENDSHIP_STAFF_ROLES = ['admin', 'scorer'] as const;
export type FriendshipStaffRole = (typeof FRIENDSHIP_STAFF_ROLES)[number];

/** 별 등급: 0 일반 · 1 입상 · 2 오픈부/우승 (SQL star_level 0~2). */
export type FriendshipStarLevel = 0 | 1 | 2;

/** 그룹 라벨: 대문자 한 글자(SQL '^[A-Z]$'). NULL = 그룹 없음/공용. */
export type FriendshipGroupLabel = string;

export type Uuid = string;
/** timestamptz · date 는 PostgREST 가 문자열(ISO)로 준다. */
export type IsoDateTime = string;
export type IsoDate = string;

// ─── 공개 RPC: get_public_friendship_event(p_slug) → jsonb | null ─────────────
//   draft 행사 · 없는 slug → null.  member_id · created_by · staff · normalized_name 미포함.
export interface PublicEventInfo {
  /** F1.1: 행사 id — Realtime ticks 를 이 행사만 구독하는 키(event_id=eq.…). 없으면(F1) 전체 구독으로 대체. */
  event_id?: Uuid;
  slug: string;
  title: string;
  status: Exclude<FriendshipEventStatus, 'draft'>;
  event_date: IsoDate | null;
  /** F1.1: 시작 시각(ISO · UTC 오프셋 포함). 서울 기준 날짜 = event_date. 표시는 eventRules.formatSeoulTime. */
  starts_at?: IsoDateTime | null;
  venue: string | null;
  ops_mode: FriendshipOpsMode;
  win_score: number | null;
  rules_text: string | null;
  club_score_public: boolean;
  club_score_configured: boolean;
  /** ⚠ 행사 행 version 이 아니라 friendship_event_ticks.version(Realtime 신호). tick 행이 없으면 null. */
  version: number | null;
}
export interface PublicClub {
  code: string;
  name: string;
  short_name: string | null;
  color: string;
  logo_url: string | null;
}
export interface PublicCourt {
  court_no: number;
  group_label: FriendshipGroupLabel | null;
}
/** 활성 선수만. 정렬: display_name COLLATE "C". */
export interface PublicPlayer {
  id: Uuid;
  name: string;
  club: string;
  stars: FriendshipStarLevel;
  group: FriendshipGroupLabel | null;
}
/** cancelled 제외. 정렬: round, seq. */
export interface PublicMatch {
  id: Uuid;
  round: number;
  seq: number;
  group: FriendshipGroupLabel | null;
  kind: FriendshipMatchKind;
  status: Exclude<FriendshipMatchStatus, 'cancelled'>;
  court: number | null;
  team1: [Uuid, Uuid];
  team2: [Uuid, Uuid];
  score1: number | null;
  score2: number | null;
  started_at: IsoDateTime | null;
  completed_at: IsoDateTime | null;
}
/** friendship_ranking 한 행. 공개 payload 는 club_code 를 club 으로 바꿔 준다. */
export interface PublicRankingRow {
  player_id: Uuid;
  display_name: string;
  club: string;
  star_level: FriendshipStarLevel;
  group_label: FriendshipGroupLabel | null;
  games: number;
  wins: number;
  losses: number;
  points_for: number;
  points_against: number;
  diff: number;
  rank: number;
}
/** friendship_club_scores 한 행 — 클럽별 누적 게임 수(서버 산식 결과 그대로). */
export interface ClubScoreRow {
  club_code: string;
  club_name: string;
  games: number;
  matches: number;
}
export interface PublicEventPayload {
  event: PublicEventInfo;
  clubs: PublicClub[];
  courts: PublicCourt[];
  players: PublicPlayer[];
  matches: PublicMatch[];
  ranking: {
    all: PublicRankingRow[];
    /** 활성 선수 중 그룹이 있는 그룹만 키로 존재. 그룹이 없으면 {}. 서버가 그룹 안에서 다시 순위를 매긴 결과. */
    groups: Record<FriendshipGroupLabel, PublicRankingRow[]>;
  };
  /** club_score_public = true AND 산식 설정 시에만 키가 존재한다(숨김이면 undefined). */
  club_scores?: ClubScoreRow[];
}

// ─── 공개 RPC: get_friendship_banners() → jsonb 배열 ───────────────────────────
export interface FriendshipBanner {
  slug: string;
  title: string;
  status: Exclude<FriendshipEventStatus, 'draft' | 'archived'>;
  event_date: IsoDate | null;
  text: string | null;
  clubs: Array<{ code: string; name: string; color: string; logo_url: string | null }>;
}

// ─── 운영 RPC: get_admin_friendship_event(p_slug) → jsonb | null ───────────────
//   ⚠ 없는 slug 와 권한 없음(scorer 미만)을 구분하지 않고 둘 다 null.
//   행 전체(to_jsonb) — created_by 만 제외.
export interface AdminEventRow {
  id: Uuid;
  slug: string;
  title: string;
  status: FriendshipEventStatus;
  event_date: IsoDate | null;
  /** F1.1: 시작 시각. */
  starts_at?: IsoDateTime | null;
  venue: string | null;
  ops_mode: FriendshipOpsMode;
  win_score: number | null;
  tie_policy: FriendshipTiePolicy | null;
  club_score_rule: FriendshipClubScoreRule | null;
  club_score_public: boolean;
  rules_text: string | null;
  banner_enabled: boolean;
  banner_text: string | null;
  banner_starts_at: IsoDateTime | null;
  banner_ends_at: IsoDateTime | null;
  /** 행사 행 version — update_event 의 p_expected_version 에 쓴다. */
  version: number;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}
export interface AdminClubRow {
  id: Uuid;
  event_id: Uuid;
  code: string;
  name: string;
  short_name: string | null;
  color: string;
  logo_url: string | null;
  sort: number;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}
export interface AdminCourtRow {
  event_id: Uuid;
  court_no: number;
  group_label: FriendshipGroupLabel | null;
  active: boolean;
  updated_at: IsoDateTime;
}
/** 비활성 선수 포함. 정렬: display_name COLLATE "C". */
export interface AdminPlayerRow {
  id: Uuid;
  event_id: Uuid;
  club_id: Uuid;
  display_name: string;
  /** DB 생성 컬럼: lower(regexp_replace(btrim(display_name), '\s+', '', 'g')). */
  normalized_name: string;
  member_id: Uuid | null;
  star_level: FriendshipStarLevel;
  group_label: FriendshipGroupLabel | null;
  active: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}
/** cancelled 포함. 정렬: round, seq. */
export interface AdminMatchRow {
  id: Uuid;
  event_id: Uuid;
  round: number;
  seq: number;
  group_label: FriendshipGroupLabel | null;
  kind: FriendshipMatchKind;
  status: FriendshipMatchStatus;
  court_no: number | null;
  t1p1: Uuid;
  t1p2: Uuid;
  t2p1: Uuid;
  t2p2: Uuid;
  score1: number | null;
  score2: number | null;
  started_at: IsoDateTime | null;
  completed_at: IsoDateTime | null;
  /** 경기 행 version — start/return/complete/amend/cancel 의 p_expected_version. */
  version: number;
  updated_by: Uuid | null;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}
/** 운영 payload 의 순위 행은 club_code 키 그대로(공개 payload 와 다름). */
export interface AdminRankingRow {
  player_id: Uuid;
  display_name: string;
  club_code: string;
  star_level: FriendshipStarLevel;
  group_label: FriendshipGroupLabel | null;
  games: number;
  wins: number;
  losses: number;
  points_for: number;
  points_against: number;
  diff: number;
  rank: number;
}
export interface AdminEventPayload {
  event: AdminEventRow;
  /** 'admin' = 행사 관리 가능(CEO/ADMIN 포함) · 'scorer' = 경기 진행만. */
  my_role: FriendshipStaffRole;
  /** F1.1: CEO/ADMIN 인가(보관 · 운영진 부여 · 행사 생성 가능). */
  is_full_admin?: boolean;
  /** F1.1: 이 행사에서 받은 운영진 역할(CEO/ADMIN 이 따로 부여받지 않았으면 null). */
  staff_role?: FriendshipStaffRole | null;
  clubs: AdminClubRow[];
  courts: AdminCourtRow[];
  players: AdminPlayerRow[];
  matches: AdminMatchRow[];
  ranking_all: AdminRankingRow[];
  /** F1.1: 그룹별 순위(서버가 그룹 안에서 매긴 결과 · 공개 ranking.groups 와 같은 계산). 그룹 없으면 {}. F1 서버면 키 없음. */
  ranking_groups?: Record<FriendshipGroupLabel, AdminRankingRow[]>;
  /** 공개 여부와 무관하게 포함. 산식 미정이면 []. */
  club_scores: ClubScoreRow[];
  tick: number | null;
}

// ─── 쓰기 RPC 응답: jsonb {ok, reason, ...} ───────────────────────────────────
/** SQL 에 실제로 존재하는 reason 전체(반환 지점 기준). 이 밖의 값은 unknown 으로 안전 처리한다. */
export const FRIENDSHIP_RPC_REASONS = [
  'not_found', 'forbidden', 'stale',
  'event_not_live', 'rules_not_set', 'event_status_not_allowed', 'archived_locked',
  'not_waiting', 'not_playing', 'not_complete', 'not_cancelled', 'only_waiting_can_cancel',
  'player_busy', 'court_not_allowed', 'court_busy', 'no_free_court', 'court_conflict',
  'invalid_score', 'tie_not_allowed', 'win_score_mismatch', 'reason_required',
  'slug_taken', 'invalid_value', 'invalid_patch', 'unknown_field', 'invalid_payload',
  'validation', 'duplicate', 'blocked',
  'draw_locked_has_progress', 'unknown_player_or_cross_event', 'invalid_match', 'duplicate_seq',
  'invalid_role',
  // F1.1
  'invalid_status_transition', 'archive_requires_full_admin', 'unfinished_matches', 'has_progress_matches',
  'starts_at_date_mismatch', 'inactive_player', 'group_required', 'group_mismatch', 'group_has_no_court',
  'player_round_conflict',
] as const;
export type FriendshipRpcReason = (typeof FRIENDSHIP_RPC_REASONS)[number];

/** upsert_players 의 validation issues[].issue 값. */
export const FRIENDSHIP_PLAYER_ISSUES = [
  'name_required', 'unknown_club', 'invalid_stars', 'unknown_member',
  'duplicate_in_batch', 'duplicate_existing', 'unknown_player_id',
  'deactivate_blocked',   // F1.1: 대기 · 진행 · 완료 경기에 배정된 선수 비활성화(status 함께 옴)
] as const;
export type FriendshipPlayerIssueCode = (typeof FRIENDSHIP_PLAYER_ISSUES)[number];
export interface FriendshipPlayerIssue {
  /** 1부터 시작하는 입력 배열 순번. */
  row: number;
  issue: FriendshipPlayerIssueCode | string;
  club?: string;
  name?: string;
  /** deactivate_blocked: 걸린 경기 상태(playing · waiting · complete). */
  status?: string;
}

/** RPC 별 성공 응답 본문(ok=true 일 때 추가 키). */
export interface StartMatchOk { court: number; version: number }
export interface VersionOk { version: number }
export interface CreateEventOk { event_id: Uuid }
export interface UpsertClubOk { club_id: Uuid }
export interface UpsertPlayersOk { player_ids: Uuid[] }
export interface ReplaceDrawOk { matches: number }
/** F1.1 friendship_save_waiting_match 성공. */
export interface SaveWaitingMatchOk { match_id: Uuid; version: number }
/** F1.1 friendship_list_staff 한 행 — 이메일 · 연락처 · 부여자 없음. */
export interface FriendshipStaffEntry {
  user_id: Uuid;
  role: FriendshipStaffRole;
  /** profiles.nickname(없으면 null). */
  nickname: string | null;
  granted_at: IsoDateTime;
}
export interface ListStaffOk { staff: FriendshipStaffEntry[] }
/** F1.2 friendship_list_admin_events 한 행 — 목록에 필요한 최소 정보(선수 · 운영진 · 이메일 · 메모 없음). */
export interface AdminEventListItem {
  event_id: Uuid;
  slug: string;
  title: string;
  status: FriendshipEventStatus;
  event_date: IsoDate | null;
  starts_at: IsoDateTime | null;
  venue: string | null;
  ops_mode: FriendshipOpsMode;
  /** 'admin' = 행사 관리 가능(CEO/ADMIN 포함) · 'scorer' = 경기 진행만. */
  my_role: FriendshipStaffRole;
  /** 이 행사에서 받은 운영진 역할(CEO/ADMIN 이 따로 부여받지 않았으면 null). */
  staff_role: FriendshipStaffRole | null;
  updated_at: IsoDateTime;
}
/** F1.2 friendship_list_admin_events 성공(최대 200건 · 행사 날짜 최신순). */
export interface ListAdminEventsOk { is_full_admin: boolean; events: AdminEventListItem[] }
export type EmptyOk = Record<string, never>;

// ─── 쓰기 RPC 입력 ────────────────────────────────────────────────────────────
/** update_event 허용 키(SQL allowed 배열과 같음). 그 밖의 키는 서버가 unknown_field 로 거부. */
export const FRIENDSHIP_EVENT_PATCH_KEYS = [
  'title', 'status', 'event_date', 'venue', 'ops_mode', 'win_score', 'tie_policy',
  'club_score_rule', 'club_score_public', 'rules_text', 'banner_enabled', 'banner_text',
  'banner_starts_at', 'banner_ends_at',
  'starts_at',   // F1.1 — 시간대 포함 ISO 필수(eventRules.seoulDateTimeToIso)
] as const;
export type FriendshipEventPatchKey = (typeof FRIENDSHIP_EVENT_PATCH_KEYS)[number];
export interface FriendshipEventPatch {
  title?: string;
  status?: FriendshipEventStatus;
  event_date?: IsoDate | null;
  venue?: string | null;
  ops_mode?: FriendshipOpsMode;
  win_score?: number | null;
  tie_policy?: FriendshipTiePolicy | null;
  club_score_rule?: FriendshipClubScoreRule | null;
  club_score_public?: boolean;
  rules_text?: string | null;
  banner_enabled?: boolean;
  banner_text?: string | null;
  banner_starts_at?: IsoDateTime | null;
  banner_ends_at?: IsoDateTime | null;
  /** F1.1: 시간대 포함 ISO(예: 2026-12-13T10:00:00+09:00). 시간대가 없으면 서버가 invalid_value 로 거부. */
  starts_at?: IsoDateTime | null;
}
export interface ClubInput {
  code: string;
  name: string;
  short_name?: string | null;
  /** null → 서버 기본 '#1F5FB5'. */
  color?: string | null;
  logo_url?: string | null;
  sort?: number | null;
}
/**
 * upsert_players p_players 원소. id 없으면 신규, 있으면 수정.
 *   ⚠ 서버 수정 경로는 '전체 교체'다: 키가 빠지면 stars=0 · group=NULL · member_id=NULL · active=true 로 덮어쓴다.
 *     그래서 이 타입은 모든 항목을 필수로 둔다(빠뜨려서 기존 값이 지워지는 사고 방지).
 */
export interface PlayerInput {
  id?: Uuid;
  name: string;
  /** 클럽 code. */
  club: string;
  stars: FriendshipStarLevel;
  group: FriendshipGroupLabel | null;
  member_id: Uuid | null;
  active: boolean;
}
/** set_courts 원소 — 서버는 키가 빠지면 group=NULL · active=true 로 덮어쓴다 → 필수. */
export interface CourtInput {
  court_no: number;
  group: FriendshipGroupLabel | null;
  active: boolean;
}
/**
 * F1.1 friendship_save_waiting_match 입력 — 대기 경기 1건 추가(matchId 없음) · 수정(matchId + expectedVersion).
 *   진행 · 완료 · 취소 경기는 서버가 not_waiting 으로 거부. 점수는 다루지 않는다.
 */
export interface WaitingMatchInput {
  eventId: Uuid;
  /** null/undefined = 추가. */
  matchId?: Uuid | null;
  /** 수정 시 필수(경기 행 version). 추가 시 무시. */
  expectedVersion?: number | null;
  round: number;
  seq: number;
  group: FriendshipGroupLabel | null;
  kind: FriendshipMatchKind;
  team1: [Uuid, Uuid];
  team2: [Uuid, Uuid];
  /** 이력 메모(선택). */
  note?: string | null;
}
/** replace_draw p_matches 원소 — 선수는 확정된 player id. kind 는 서버 기본('mixed')에 기대지 않고 명시. */
export interface DrawMatchInput {
  round: number;
  seq: number;
  group: FriendshipGroupLabel | null;
  kind: FriendshipMatchKind;
  team1: [Uuid, Uuid];
  team2: [Uuid, Uuid];
}

// ─── 서비스 결과 ──────────────────────────────────────────────────────────────
/**
 * 오류 종류 — 화면이 '빈 데이터'와 '실패'를 절대 섞지 않도록 구분한다.
 *   network      : 요청이 서버에 닿지 않았거나 응답을 잃음(재시도/재조회 대상)
 *   auth         : 로그인 만료 · DB 권한 거부(42501 · 401 · JWT)
 *   forbidden    : RPC 가 reason='forbidden' 으로 거부(행사 권한 없음)
 *   conflict     : reason='stale' — 다른 사람이 먼저 바꿨음. 재조회 후 다시
 *   not_found    : 대상 없음(reason='not_found')
 *   rejected     : 그 밖의 업무 규칙 거부(reason 기반 안내)
 *   server       : DB 오류(트리거 예외 등 RPC 가 잡지 않은 오류)
 *   invalid_response : 응답 형태가 계약과 다름
 */
export type FriendshipErrorKind =
  | 'network' | 'auth' | 'forbidden' | 'conflict' | 'not_found' | 'rejected' | 'server' | 'invalid_response';

export interface FriendshipError {
  kind: FriendshipErrorKind;
  /** 서버 reason(알 수 없으면 원문 그대로) · 또는 'network' · 'auth' 등 내부 코드. */
  reason: string;
  /** 화면 표시용 한국어 안내. */
  message: string;
  /** 서버가 알려준 현재 version(stale). */
  currentVersion?: number;
  /** upsert_players validation 목록. */
  issues?: FriendshipPlayerIssue[];
  /** 서버 detail · 추가 키(field · status · win_score · group 등). */
  extra?: Record<string, unknown>;
  /** 서버 reason 이 계약 목록에 없었는가. */
  unknownReason?: boolean;
  /**
   * 쓰기 요청의 결과가 실제로 반영됐는지 화면이 확신할 수 없음 → 반드시 재조회로 확인.
   *   (network 오류 · 자동 재시도 뒤 stale 등)
   */
  verifyByRefetch?: boolean;
}

export type FriendshipResult<T> = { ok: true; data: T } | { ok: false; error: FriendshipError };

/** supabase-js 의 rpc 만 쓰는 최소 인터페이스(테스트에서 mock 주입). */
export interface FriendshipRpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}
