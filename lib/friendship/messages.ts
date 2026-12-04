// FRIENDSHIP 교류전 — 서버 reason · 오류 → 한국어 안내. 순수 함수만.
//
//   ⚠ reason 목록은 add_friendship_platform.sql 의 실제 반환값(types.ts FRIENDSHIP_RPC_REASONS)과 같다.
//   ⚠ 모르는 reason 은 '실패'로 안전 처리한다(성공 · 빈 데이터로 바꾸지 않는다). 원문 코드를 함께 보여 준다.
//   ⚠ 트리거 예외 문구('friendship: …')는 서버가 만든 한국어라 그대로 보여 준다.

import {
  FRIENDSHIP_PLAYER_ISSUES,
  FRIENDSHIP_RPC_REASONS,
  type FriendshipError,
  type FriendshipErrorKind,
  type FriendshipPlayerIssue,
  type FriendshipRpcReason,
} from './types';

const REASON_TEXT: Record<FriendshipRpcReason, string> = {
  not_found: '대상을 찾을 수 없습니다. 화면을 새로 고쳐 주세요.',
  forbidden: '이 행사에 대한 권한이 없습니다.',
  stale: '다른 운영자가 먼저 변경했습니다. 최신 상태를 불러온 뒤 다시 시도해 주세요.',
  event_not_live: '행사가 진행(live) 상태가 아니어서 경기를 시작할 수 없습니다.',
  rules_not_set: '승리 점수 · 동점 규칙이 아직 정해지지 않았습니다.',
  event_status_not_allowed: '현재 행사 상태에서는 할 수 없는 작업입니다.',
  archived_locked: '보관된 행사는 수정할 수 없습니다.',
  not_waiting: '대기 중인 경기가 아닙니다.',
  not_playing: '진행 중인 경기가 아닙니다.',
  not_complete: '완료된 경기만 점수를 정정할 수 있습니다.',
  not_cancelled: '취소된 경기가 아닙니다.',
  only_waiting_can_cancel: '대기 중인 경기만 취소할 수 있습니다.',
  player_busy: '이미 다른 코트에서 경기 중인 선수가 있습니다.',
  court_not_allowed: '이 경기에 사용할 수 없는 코트입니다.',
  court_busy: '이미 경기가 진행 중인 코트입니다.',
  no_free_court: '비어 있는 코트가 없습니다.',
  court_conflict: '코트 배정이 다른 요청과 겹쳤습니다. 최신 상태를 확인해 주세요.',
  invalid_score: '점수가 올바르지 않습니다(0~99).',
  tie_not_allowed: '동점은 저장할 수 없습니다.',
  win_score_mismatch: '승리 팀 점수가 행사 승리 점수와 다릅니다.',
  reason_required: '정정 사유를 입력해 주세요.',
  slug_taken: '이미 사용 중인 행사 주소(slug)입니다.',
  invalid_value: '입력값이 올바르지 않습니다.',
  invalid_patch: '변경 요청 형식이 올바르지 않습니다.',
  unknown_field: '변경할 수 없는 항목이 포함되어 있습니다.',
  invalid_payload: '요청 데이터 형식 또는 개수가 올바르지 않습니다.',
  validation: '입력 목록에 확인이 필요한 항목이 있습니다.',
  duplicate: '중복된 값이 있습니다.',
  blocked: '진행 중이거나 완료된 경기와 연결되어 있어 변경할 수 없습니다.',
  draw_locked_has_progress: '시작되었거나 완료된 경기가 있어 대진을 교체할 수 없습니다.',
  unknown_player_or_cross_event: '등록되지 않았거나 다른 행사의 선수가 대진에 포함되어 있습니다.',
  invalid_match: '대진에 규칙 위반(선수 중복 · 그룹 불일치 · 비활성 선수 등)이 있습니다.',
  duplicate_seq: '경기 번호(seq)가 중복되었습니다.',
  invalid_role: '운영진 역할이 올바르지 않습니다.',
  // F1.1
  invalid_status_transition: '행사 상태는 한 단계씩만 바꿀 수 있습니다.',
  archive_requires_full_admin: '행사 보관과 보관 해제는 CEO · ADMIN 만 할 수 있습니다.',
  unfinished_matches: '대기 · 진행 중인 경기가 남아 있어 행사를 종료할 수 없습니다.',
  has_progress_matches: '진행 중이거나 완료된 경기가 있어 대진 단계로 되돌릴 수 없습니다. 대진 변경은 대기 경기 추가 · 수정을 이용해 주세요.',
  starts_at_date_mismatch: '시작 시각의 날짜(서울 기준)가 행사 날짜와 다릅니다.',
  inactive_player: '참가 취소(비활성)된 선수가 포함된 경기입니다.',
  group_required: '그룹별 운영 행사에서는 경기 그룹을 정해야 합니다.',
  group_mismatch: '경기 그룹과 다른 그룹의 선수가 포함되어 있습니다.',
  group_has_no_court: '이 그룹에 배정된 코트가 없습니다.',
  player_round_conflict: '같은 라운드에 이미 경기가 있는 선수가 포함되어 있습니다.',
};

const STATUS_LABEL: Record<string, string> = {
  draft: '준비', roster: '명단', draw: '대진', live: '진행', finished: '종료', archived: '보관',
  waiting: '대기', playing: '진행 중', complete: '완료', cancelled: '취소',
};

const REASON_KIND: Partial<Record<FriendshipRpcReason, FriendshipErrorKind>> = {
  forbidden: 'forbidden',
  stale: 'conflict',
  not_found: 'not_found',
};

const PLAYER_ISSUE_TEXT: Record<(typeof FRIENDSHIP_PLAYER_ISSUES)[number], string> = {
  name_required: '이름이 비어 있습니다',
  unknown_club: '등록되지 않은 클럽 코드입니다',
  invalid_stars: '별 등급은 0 · 1 · 2 중 하나여야 합니다',
  unknown_member: '연결할 회원을 찾을 수 없습니다',
  duplicate_in_batch: '입력 목록 안에 같은 이름이 있습니다',
  duplicate_existing: '이미 등록된 이름입니다(동명이인은 표시 이름을 구분해 주세요)',
  unknown_player_id: '이 행사에 없는 선수 ID 입니다',
  deactivate_blocked: '경기에 배정된 선수는 참가 취소(비활성)할 수 없습니다(대기 경기는 먼저 취소하거나 선수를 바꿔 주세요)',
};

export function isKnownReason(reason: unknown): reason is FriendshipRpcReason {
  return typeof reason === 'string' && (FRIENDSHIP_RPC_REASONS as readonly string[]).includes(reason);
}

/** 서버 트리거 예외('friendship: …')의 한국어 본문. 없으면 null. */
export function extractServerGuardMessage(detail: unknown): string | null {
  if (typeof detail !== 'string') return null;
  const m = /friendship:\s*([\s\S]+)$/.exec(detail);
  return m ? m[1].trim() : null;
}

export function describePlayerIssue(issue: FriendshipPlayerIssue): string {
  const text = (PLAYER_ISSUE_TEXT as Record<string, string>)[issue.issue] ?? `확인이 필요합니다(코드: ${issue.issue})`;
  const who = issue.name ? ` — ${issue.name}` : issue.club ? ` — ${issue.club}` : '';
  const st = issue.issue === 'deactivate_blocked' && issue.status ? ` [${STATUS_LABEL[issue.status] ?? issue.status} 경기]` : '';
  return `${issue.row}번째 줄: ${text}${who}${st}`;
}

/** 거부 응답(ok=false 본문) → FriendshipError. 응답 본문을 그대로 받는다. */
export function errorFromRejection(body: Record<string, unknown>): FriendshipError {
  const raw = body.reason;
  const reason = typeof raw === 'string' && raw ? raw : 'unknown';
  const known = isKnownReason(reason);
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) if (k !== 'ok' && k !== 'reason' && k !== 'issues') extra[k] = v;

  let message = known ? REASON_TEXT[reason] : `요청을 처리하지 못했습니다(코드: ${reason}).`;
  const guard = extractServerGuardMessage(body.detail);
  if (guard && (reason === 'invalid_value' || reason === 'blocked' || reason === 'invalid_match')) message = guard;
  if (reason === 'win_score_mismatch' && typeof body.win_score === 'number') {
    message = `승리 팀 점수는 ${body.win_score}점이어야 합니다.`;
  }
  if (reason === 'unknown_field' && typeof body.field === 'string') message = `${REASON_TEXT.unknown_field} (${body.field})`;
  // F1.1 — 서버가 준 수치 · 상태를 함께 보여 준다(문구만으로 다음 행동을 알 수 있게).
  if (reason === 'unfinished_matches' && typeof body.waiting === 'number' && typeof body.playing === 'number') {
    message = `${REASON_TEXT.unfinished_matches} (대기 ${body.waiting} · 진행 ${body.playing})`;
  }
  if (reason === 'has_progress_matches' && typeof body.playing === 'number' && typeof body.complete === 'number') {
    message = `${REASON_TEXT.has_progress_matches} (진행 ${body.playing} · 완료 ${body.complete})`;
  }
  if (reason === 'invalid_status_transition' && typeof body.from === 'string') {
    const to = typeof body.to === 'string' ? STATUS_LABEL[body.to] ?? body.to : '?';
    message = `${STATUS_LABEL[body.from] ?? body.from} 에서 ${to} 로 바로 바꿀 수 없습니다. 한 단계씩 진행해 주세요.`;
  }
  if (reason === 'starts_at_date_mismatch' && typeof body.event_date === 'string' && typeof body.starts_at_seoul_date === 'string') {
    message = `시작 시각 날짜(${body.starts_at_seoul_date})가 행사 날짜(${body.event_date})와 다릅니다.`;
  }
  if (reason === 'player_round_conflict' && typeof body.round === 'number' && typeof body.seq === 'number') {
    // F1.2: 전체 대진 교체는 seq2(같은 라운드에 같은 선수가 또 나온 경기)도 준다.
    message = typeof body.seq2 === 'number'
      ? `${body.round}라운드 ${body.seq}번 · ${body.seq2}번 경기에 같은 선수가 있습니다. 대진표를 고친 뒤 다시 등록해 주세요(기존 대진은 그대로입니다).`
      : `${body.round}라운드 ${body.seq}번 경기에 이미 나오는 선수가 포함되어 있습니다.`;
  }
  // F1.2: 종료된 행사에서 취소 경기를 바로 복원할 수 없다(종료 취소 → 진행 → 복원).
  if (reason === 'event_status_not_allowed' && body.op === 'restore') {
    message = body.status === 'finished'
      ? '종료된 행사에서는 취소 경기를 바로 복원할 수 없습니다. 먼저 ‘종료 취소 · 다시 진행’ 후 복원해 주세요.'
      : '현재 행사 상태에서는 취소 경기를 복원할 수 없습니다.';
  }
  if (reason === 'invalid_match' && typeof body.row === 'number' && !extractServerGuardMessage(body.detail)) {
    message = `${body.row}번째 경기에 규칙 위반이 있습니다.`;
  }
  if (reason === 'invalid_match' && typeof body.row === 'number' && extractServerGuardMessage(body.detail)) {
    message = `${body.row}번째 경기: ${extractServerGuardMessage(body.detail)}`;
  }
  if (reason === 'duplicate_seq' && typeof body.seq === 'number') message = `경기 번호 ${body.seq} 은(는) 이미 있습니다.`;

  const err: FriendshipError = {
    kind: known ? (REASON_KIND[reason] ?? 'rejected') : 'rejected',
    reason,
    message,
    unknownReason: !known,
  };
  if (Object.keys(extra).length) err.extra = extra;
  if (reason === 'stale' && typeof body.version === 'number') err.currentVersion = body.version;
  if (Array.isArray(body.issues)) err.issues = body.issues as FriendshipPlayerIssue[];
  return err;
}

const NETWORK_TEXT = /failed to fetch|networkerror|network request failed|load failed|fetch failed|econn|etimedout|enotfound|socket|aborterror|aborted|timeout/i;

/**
 * supabase-js rpc 의 error 객체 → FriendshipError.
 *   network 와 auth/server 를 구분한다. write=true 이면 network 오류는 '반영됐을 수도 있음'(verifyByRefetch).
 */
export function errorFromTransport(error: unknown, opts: { write: boolean }): FriendshipError {
  const e = (error ?? {}) as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown; status?: unknown; name?: unknown };
  const message = String(e.message ?? (typeof error === 'string' ? error : '') ?? '');
  const code = String(e.code ?? '');
  const status = typeof e.status === 'number' ? e.status : undefined;
  const details = typeof e.details === 'string' ? e.details : undefined;

  if ((!code && NETWORK_TEXT.test(`${message} ${String(e.name ?? '')}`)) || status === 0) {
    return {
      kind: 'network',
      reason: 'network',
      message: opts.write
        ? '네트워크 오류로 결과를 확인하지 못했습니다. 최신 상태를 불러와 반영 여부를 확인해 주세요.'
        : '네트워크 오류로 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.',
      verifyByRefetch: opts.write || undefined,
      extra: { code, raw: message },
    };
  }
  if (code === '42501' || code === 'PGRST301' || code === 'PGRST302' || status === 401 || status === 403
      || /permission denied|jwt|not authenticated/i.test(message)) {
    return { kind: 'auth', reason: 'auth', message: '로그인이 만료되었거나 권한이 없습니다. 다시 로그인해 주세요.', extra: { code, raw: message } };
  }
  const guard = extractServerGuardMessage(message);
  return {
    kind: 'server',
    reason: code || 'server',
    message: guard ?? `서버 오류로 처리하지 못했습니다(코드: ${code || '알 수 없음'}).`,
    extra: { code, raw: message, ...(details ? { details } : {}) },
  };
}

/** 응답 형태가 계약과 다를 때. */
export function invalidResponseError(what: string): FriendshipError {
  return { kind: 'invalid_response', reason: 'invalid_response', message: `서버 응답 형식이 올바르지 않습니다(${what}).` };
}
