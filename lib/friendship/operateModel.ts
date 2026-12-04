// FRIENDSHIP 교류전 — 경기 운영(F4) 화면 모델. 순수 함수만(네트워크 · React 없음).
//
//   기준 계약(운영 DB 의 실제 SQL · F1 + F1.1):
//     friendship_start_match     scorer 이상 · 행사 live · 규칙(win/tie) 설정 · 경기 waiting · 선수 활성 · 선수 다른 코트 진행 중 아님
//                                · 코트: 지정(활성 + unified 이면 전체 / split 이면 같은 그룹) 또는 null(서버가 빈 최저 번호)
//     friendship_return_match    scorer 이상 · live · playing → waiting(코트 비움)
//     friendship_complete_match  scorer 이상 · live · playing → complete(점수 검사)
//     friendship_amend_score     admin 이상 · draw/live/finished · complete 만 · 사유 필수
//     friendship_set_match_cancelled admin 이상 · draw/live/finished · 취소 = waiting 만 · 복원 = cancelled 만(→ waiting)
//                                F1.2: 복원은 draw/live 만 + 비활성 · 그룹 · 같은 라운드 중복을 서버가 거부
//     friendship_save_waiting_match  admin 이상 · draft~live · 대기 경기 추가/수정(진행 · 완료 · 취소 경기 불가)
//     update_event(status)       admin 이상 · live→finished: 대기 · 진행 0 · finished→live: (F1 트리거) 대기 ≥1 + 규칙 + 활성 코트
//                                F1.2: finished→live 는 대기 0 이어도 허용(규칙 · 활성 코트는 그대로) — 서버 계약 판별 후 적용
//                                · archived 진입/해제: CEO/ADMIN
//   ⚠ 여기의 판정은 '버튼을 보여 줄지 · 이유를 미리 알려 줄지'만 정한다. 최종 판정은 항상 서버다(서버 거부 문구를 그대로 보여 준다).
//   ⚠ 코트 번호는 서버의 실제 court_no 그대로 쓴다(배열 순서로 번호를 만들지 않는다).

import type {
  AdminEventPayload,
  AdminMatchRow,
  AdminPlayerRow,
  AdminRankingRow,
  FriendshipEventStatus,
  FriendshipTiePolicy,
} from './types';
import { precheckScore, type ScorePrecheck } from './operateService';

// ─── 권한 · 가능 작업 ────────────────────────────────────────────────────────
export interface OperateCaps {
  /** 경기 시작 · 대기 복귀 · 결과 입력(scorer 이상 · live). */
  play: boolean;
  /** 완료 결과 정정(admin 이상 · draw/live/finished). */
  amend: boolean;
  /** 대기 경기 취소(admin 이상 · draw/live/finished). */
  cancel: boolean;
  /** 취소 경기 복원(admin 이상 · draw/live — F1.2 서버 규칙. F1.1 서버의 종료 행사 복원은 종료 화면이 따로 다룬다). */
  restore: boolean;
  /** 대기 경기 추가 · 수정(admin 이상 · draft~live). */
  editWaiting: boolean;
  /** 운영 종료(live → finished, admin 이상). 대기 · 진행 0 은 따로 판정. */
  finish: boolean;
  /** 종료 취소(finished → live, admin 이상). 대기 ≥1 은 따로 판정. */
  reopen: boolean;
  /** 보존(finished → archived) · 보존 해제(CEO/ADMIN). */
  archive: boolean;
  unarchive: boolean;
  isManager: boolean;
  isFullAdmin: boolean;
}

/** 서버 friendship_status_allows 와 같은 표(안내용 사본). */
export function statusAllows(status: FriendshipEventStatus, op: 'setup' | 'draw' | 'play' | 'amend'): boolean {
  switch (op) {
    case 'setup': return status === 'draft' || status === 'roster' || status === 'draw' || status === 'live';
    case 'draw': return status === 'draft' || status === 'roster' || status === 'draw';
    case 'play': return status === 'live';
    case 'amend': return status === 'draw' || status === 'live' || status === 'finished';
    default: return false;
  }
}

export function operateCaps(p: Pick<AdminEventPayload, 'event' | 'my_role' | 'is_full_admin'>): OperateCaps {
  const s = p.event.status;
  const isManager = p.my_role === 'admin';
  const isFullAdmin = p.is_full_admin === true;
  return {
    play: statusAllows(s, 'play'),
    amend: isManager && statusAllows(s, 'amend'),
    cancel: isManager && statusAllows(s, 'amend'),
    restore: isManager && (s === 'draw' || s === 'live'),
    editWaiting: isManager && statusAllows(s, 'setup'),
    finish: isManager && s === 'live',
    reopen: isManager && s === 'finished',
    archive: isFullAdmin && s === 'finished',
    unarchive: isFullAdmin && s === 'archived',
    isManager,
    isFullAdmin,
  };
}

// ─── 보드(코트 · 대기열 · 진행률) ────────────────────────────────────────────
export type CourtState = 'live' | 'result' | 'empty';

export interface OperateCourt {
  courtNo: number;
  group: string | null;
  state: CourtState;
  /** state=live: 진행 경기 · state=result: 이 코트의 마지막 완료 경기(다음 경기 시작 전까지 표시). */
  match: AdminMatchRow | null;
  /** 빈 코트(또는 결과 표시 중) — 이 코트에서 바로 시작할 수 있는 다음 경기(대진 순서 첫 번째). */
  next: AdminMatchRow | null;
}

export type QueueBlock =
  | 'not_live'
  | 'rules_not_set'
  | 'inactive_player'
  | 'player_busy'
  | 'group_has_no_court'
  | 'no_free_court';

export const QUEUE_BLOCK_TEXT: Record<QueueBlock, string> = {
  not_live: '행사가 진행 중일 때만 시작할 수 있습니다',
  rules_not_set: '승리 점수 · 동점 처리가 정해지지 않았습니다',
  inactive_player: '참가 취소(비활성)된 선수가 있습니다',
  player_busy: '다른 코트에서 경기 중인 선수가 있습니다',
  group_has_no_court: '이 그룹에 배정된 코트가 없습니다',
  no_free_court: '빈 코트가 없습니다',
};

export interface QueueItem {
  match: AdminMatchRow;
  /** 지금 시작할 수 있는가(사전 판정). */
  startable: boolean;
  block: QueueBlock | null;
  /** 경기 중인 선수 이름(player_busy 안내용). */
  busyNames: string[];
  /** 이 경기에 쓸 수 있는 빈 코트(실제 번호 · 오름차순). */
  freeCourts: number[];
}

export interface OperateBoard {
  courts: OperateCourt[];
  queue: QueueItem[];
  recent: AdminMatchRow[];
  cancelled: AdminMatchRow[];
  counts: { total: number; waiting: number; playing: number; complete: number; cancelled: number; startable: number; freeCourts: number; activeCourts: number };
  groups: string[];
}

const byOrder = (a: AdminMatchRow, b: AdminMatchRow) => a.round - b.round || a.seq - b.seq;
const ts = (v: string | null | undefined) => (v ? Date.parse(v) || 0 : 0);

export function matchPlayerIds(m: Pick<AdminMatchRow, 't1p1' | 't1p2' | 't2p1' | 't2p2'>): string[] {
  return [m.t1p1, m.t1p2, m.t2p1, m.t2p2];
}

/** 그룹 필터 — 'all' 이면 전체. 경기는 경기 그룹 · 코트는 코트 그룹으로 거른다. */
export function buildOperateBoard(p: AdminEventPayload, opts: { group?: string | 'all' } = {}): OperateBoard {
  const e = p.event;
  const split = e.ops_mode === 'split';
  const groupFilter = opts.group && opts.group !== 'all' ? opts.group : null;
  const players = new Map<string, AdminPlayerRow>(p.players.map((x) => [x.id, x]));
  const activeCourts = p.courts.filter((k) => k.active).sort((a, b) => a.court_no - b.court_no);
  const playing = p.matches.filter((m) => m.status === 'playing');
  const busyPlayers = new Set<string>(playing.flatMap(matchPlayerIds));
  const busyCourts = new Set<number>(playing.map((m) => m.court_no).filter((n): n is number => typeof n === 'number'));
  const rulesSet = e.win_score !== null && e.tie_policy !== null;
  const live = e.status === 'live';

  const allowedCourts = (m: AdminMatchRow) => activeCourts.filter((k) => !split || k.group_label === m.group_label);
  const freeFor = (m: AdminMatchRow) => allowedCourts(m).filter((k) => !busyCourts.has(k.court_no)).map((k) => k.court_no);

  const waiting = p.matches.filter((m) => m.status === 'waiting').sort(byOrder);
  const queueAll: QueueItem[] = waiting.map((m) => {
    const ids = matchPlayerIds(m);
    const busyNames = ids.filter((id) => busyPlayers.has(id)).map((id) => players.get(id)?.display_name ?? '알 수 없는 선수');
    const free = freeFor(m);
    let block: QueueBlock | null = null;
    if (!live) block = 'not_live';
    else if (!rulesSet) block = 'rules_not_set';
    else if (ids.some((id) => players.get(id)?.active === false)) block = 'inactive_player';
    else if (busyNames.length) block = 'player_busy';
    else if (!allowedCourts(m).length) block = 'group_has_no_court';
    else if (!free.length) block = 'no_free_court';
    return { match: m, startable: block === null, block, busyNames, freeCourts: free };
  });

  const inGroup = (g: string | null) => !groupFilter || g === groupFilter;

  const courts: OperateCourt[] = activeCourts.filter((k) => inGroup(k.group_label)).map((k) => {
    const cur = playing.find((m) => m.court_no === k.court_no) ?? null;
    if (cur) return { courtNo: k.court_no, group: k.group_label, state: 'live' as const, match: cur, next: null };
    const last = p.matches
      .filter((m) => m.status === 'complete' && m.court_no === k.court_no)
      .sort((a, b) => ts(b.completed_at) - ts(a.completed_at))[0] ?? null;
    const next = queueAll.find((q) => q.startable && q.freeCourts.includes(k.court_no))?.match ?? null;
    return { courtNo: k.court_no, group: k.group_label, state: last ? ('result' as const) : ('empty' as const), match: last, next };
  });

  const nonCancelled = p.matches.filter((m) => m.status !== 'cancelled');
  const groups = Array.from(new Set(activeCourts.map((k) => k.group_label).concat(p.matches.map((m) => m.group_label))
    .filter((g): g is string => !!g))).sort();
  const queue = queueAll.filter((q) => inGroup(q.match.group_label));
  return {
    courts,
    queue,
    recent: p.matches.filter((m) => m.status === 'complete' && inGroup(m.group_label))
      .sort((a, b) => ts(b.completed_at) - ts(a.completed_at) || byOrder(b, a)),
    cancelled: p.matches.filter((m) => m.status === 'cancelled' && inGroup(m.group_label)).sort(byOrder),
    counts: {
      total: nonCancelled.length,
      waiting: waiting.length,
      playing: playing.length,
      complete: p.matches.filter((m) => m.status === 'complete').length,
      cancelled: p.matches.filter((m) => m.status === 'cancelled').length,
      startable: queueAll.filter((q) => q.startable).length,
      freeCourts: activeCourts.filter((k) => !busyCourts.has(k.court_no)).length,
      activeCourts: activeCourts.length,
    },
    groups: split ? groups : [],
  };
}

/** 경과 분(started_at 기준). 시각이 없거나 미래면 0. */
export function elapsedMinutes(startedAt: string | null | undefined, now: number): number {
  const t = ts(startedAt);
  if (!t || now < t) return 0;
  return Math.floor((now - t) / 60000);
}

// ─── 점수 입력(+/−) ──────────────────────────────────────────────────────────
export const SCORE_MIN = 0;
export const SCORE_MAX = 99;

/** +/− 한 번. 0 아래 · 99 위로는 가지 않는다(서버 범위와 같음). */
export function bumpScore(v: number, delta: number): number {
  const n = Number.isFinite(v) ? Math.trunc(v) : 0;
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, n + Math.trunc(delta)));
}

export type ScoreWinner = 1 | 2 | 'tie' | null;

export interface ScorePreview {
  check: ScorePrecheck;
  winner: ScoreWinner;
  /** 저장 버튼을 열어도 되는가(사전 확인 통과 · 처음 상태 0:0 아님). */
  canSave: boolean;
  /** 화면 경고 문구(없으면 null). */
  warn: string | null;
}

export function scorePreview(s1: number, s2: number, rules: { winScore: number | null; tiePolicy: FriendshipTiePolicy | null }): ScorePreview {
  const check = precheckScore(s1, s2, rules);
  const winner: ScoreWinner = s1 === s2 ? (s1 === 0 ? null : 'tie') : s1 > s2 ? 1 : 2;
  let warn: string | null = null;
  if (!check.ok) {
    if (check.reason === 'rules_not_set') warn = '승리 점수 · 동점 처리가 정해지지 않아 저장할 수 없습니다.';
    else if (check.reason === 'invalid_score') warn = '점수는 0~99 사이여야 합니다.';
    else if (check.reason === 'tie_not_allowed') warn = s1 === 0 ? null : '동점은 저장할 수 없습니다(행사 설정: 동점 불가).';
    else if (check.reason === 'win_score_mismatch') warn = `승리 팀 점수는 ${check.winScore}점이어야 합니다.`;
  }
  return { check, winner, canSave: check.ok && !(s1 === 0 && s2 === 0), warn };
}

/** 점수 임시 보관 키(KDK kdk_score_buffer_ 패턴) — 경기 version 까지 넣어, 복귀 · 재투입 뒤 옛 입력이 되살아나지 않게 한다. */
export const SCORE_BUFFER_PREFIX = 'teyeon.friendship.score.v1:';
export function scoreBufferKey(matchId: string, version: number, mode: 'complete' | 'amend'): string {
  return `${SCORE_BUFFER_PREFIX}${mode}:${matchId}:${version}`;
}
export function parseScoreBuffer(raw: string | null): { s1: number; s2: number } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { s1?: unknown; s2?: unknown };
    const ok = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= SCORE_MIN && x <= SCORE_MAX;
    return ok(v.s1) && ok(v.s2) ? { s1: v.s1, s2: v.s2 } : null;
  } catch {
    return null;
  }
}

/** 정정 시 승패가 바뀌는가(영향 안내용). */
export function amendFlipsWinner(old1: number | null, old2: number | null, s1: number, s2: number): boolean {
  if (old1 === null || old2 === null) return false;
  const a = Math.sign(old1 - old2);
  const b = Math.sign(s1 - s2);
  return a !== b;
}

// ─── 창을 연 뒤 다른 운영자 변경 감지(KDK scoreModalBaseRef 패턴 · version 기준) ──
export type MatchDrift = 'same' | 'changed' | 'gone';
export function matchDrift(base: Pick<AdminMatchRow, 'id' | 'version'>, latest: ReadonlyArray<AdminMatchRow>): MatchDrift {
  const cur = latest.find((m) => m.id === base.id);
  if (!cur) return 'gone';
  return cur.version === base.version ? 'same' : 'changed';
}

// ─── 응답 유실 뒤 재조회로 '실제 반영 여부' 판정 ────────────────────────────
export type WriteIntent =
  | { kind: 'start'; matchId: string; baseVersion: number; courtNo: number | null }
  | { kind: 'return'; matchId: string; baseVersion: number }
  | { kind: 'complete'; matchId: string; baseVersion: number; s1: number; s2: number }
  | { kind: 'amend'; matchId: string; baseVersion: number; s1: number; s2: number }
  | { kind: 'cancel'; matchId: string; baseVersion: number; cancel: boolean }
  | { kind: 'save_waiting'; matchId: string | null; baseVersion: number | null; round: number; seq: number; team1: [string, string]; team2: [string, string] };

export type IntentOutcome = 'applied' | 'not_applied' | 'other_change';

/**
 * 재조회 결과로 내 요청이 반영됐는지 판정한다.
 *   applied      : 서버 상태가 내 요청 결과와 같다(다시 누르지 않는다)
 *   not_applied  : 경기가 요청 전 그대로다(version 동일) → 다시 시도해도 된다
 *   other_change : 경기가 바뀌었지만 내 요청 결과와 다르다(다른 운영자) → 최신 상태 기준으로 다시 판단
 */
export function intentOutcome(intent: WriteIntent, matches: ReadonlyArray<AdminMatchRow>): IntentOutcome {
  if (intent.kind === 'save_waiting') {
    const same = (m: AdminMatchRow) => m.round === intent.round && m.seq === intent.seq
      && m.t1p1 === intent.team1[0] && m.t1p2 === intent.team1[1] && m.t2p1 === intent.team2[0] && m.t2p2 === intent.team2[1];
    if (intent.matchId) {
      const cur = matches.find((m) => m.id === intent.matchId);
      if (!cur) return 'other_change';
      if (same(cur)) return 'applied';
      return cur.version === intent.baseVersion ? 'not_applied' : 'other_change';
    }
    if (matches.some((m) => m.status === 'waiting' && same(m))) return 'applied';
    return matches.some((m) => m.seq === intent.seq) ? 'other_change' : 'not_applied';
  }
  const cur = matches.find((m) => m.id === intent.matchId);
  if (!cur) return 'other_change';
  if (cur.version === intent.baseVersion) return 'not_applied';
  const moved = cur.version === intent.baseVersion + 1;
  switch (intent.kind) {
    case 'start':
      return moved && cur.status === 'playing' && (intent.courtNo === null || cur.court_no === intent.courtNo) ? 'applied' : 'other_change';
    case 'return':
      return moved && cur.status === 'waiting' ? 'applied' : 'other_change';
    case 'complete':
    case 'amend':
      return moved && cur.status === 'complete' && cur.score1 === intent.s1 && cur.score2 === intent.s2 ? 'applied' : 'other_change';
    case 'cancel':
      return moved && cur.status === (intent.cancel ? 'cancelled' : 'waiting') ? 'applied' : 'other_change';
    default:
      return 'other_change';
  }
}

export const INTENT_OUTCOME_TEXT: Record<IntentOutcome, string> = {
  applied: '반영 확인됨 — 서버에서 다시 읽어 확인했습니다. 다시 누르지 마세요.',
  not_applied: '반영되지 않았습니다 — 경기 상태가 요청 전 그대로입니다. 확인한 뒤 다시 시도해 주세요.',
  other_change: '다른 운영자가 먼저 바꿨습니다 — 내 요청과 다른 상태입니다. 최신 화면을 기준으로 다시 판단해 주세요.',
};

// ─── 당일 대진 변경(대기 경기 추가 · 수정) 사전 확인 ─────────────────────────
export interface WaitingDraft {
  matchId: string | null;
  round: number | null;
  seq: number | null;
  group: string | null;
  kind: 'mixed' | 'club_battle';
  team1: [string | null, string | null];
  team2: [string | null, string | null];
}

export type WaitingIssue =
  | 'round_invalid' | 'seq_invalid' | 'player_missing' | 'player_duplicate' | 'player_unknown' | 'player_inactive'
  | 'group_required' | 'group_mismatch' | 'group_has_no_court' | 'seq_duplicate' | 'round_conflict' | 'not_waiting';

export const WAITING_ISSUE_TEXT: Record<WaitingIssue, string> = {
  round_invalid: '라운드는 1~99 사이 숫자여야 합니다',
  seq_invalid: '경기 번호는 1~9999 사이 숫자여야 합니다',
  player_missing: '선수 4명을 모두 골라야 합니다',
  player_duplicate: '한 경기에 같은 선수가 두 번 들어갔습니다',
  player_unknown: '이 행사에 없는 선수가 있습니다',
  player_inactive: '참가 취소(비활성)된 선수가 있습니다',
  group_required: '그룹별 운영 행사는 경기 그룹을 정해야 합니다',
  group_mismatch: '경기 그룹과 다른 그룹의 선수가 있습니다',
  group_has_no_court: '이 그룹에 배정된 코트가 없습니다',
  seq_duplicate: '같은 경기 번호가 이미 있습니다',
  round_conflict: '같은 라운드에 이미 경기가 있는 선수가 있습니다',
  not_waiting: '대기 경기만 수정할 수 있습니다(진행 · 완료 · 취소 경기는 불가)',
};

export interface WaitingCheck {
  ok: boolean;
  issues: Array<{ code: WaitingIssue; detail?: string }>;
}

/** 서버 save_waiting_match 와 같은 순서 · 같은 규칙(안내용). */
export function checkWaitingDraft(p: AdminEventPayload, d: WaitingDraft): WaitingCheck {
  const issues: WaitingCheck['issues'] = [];
  const push = (code: WaitingIssue, detail?: string) => { if (!issues.some((i) => i.code === code)) issues.push({ code, detail }); };
  const editing = d.matchId ? p.matches.find((m) => m.id === d.matchId) : null;
  if (d.matchId && (!editing || editing.status !== 'waiting')) push('not_waiting');
  if (d.round === null || !Number.isInteger(d.round) || d.round < 1 || d.round > 99) push('round_invalid');
  if (d.seq === null || !Number.isInteger(d.seq) || d.seq < 1 || d.seq > 9999) push('seq_invalid');
  const ids = [...d.team1, ...d.team2];
  if (ids.some((x) => !x)) push('player_missing');
  const chosen = ids.filter((x): x is string => !!x);
  if (new Set(chosen).size !== chosen.length) push('player_duplicate');
  const players = new Map(p.players.map((x) => [x.id, x]));
  if (chosen.some((id) => !players.has(id))) push('player_unknown');
  const inactive = chosen.filter((id) => players.get(id)?.active === false);
  if (inactive.length) push('player_inactive', inactive.map((id) => players.get(id)?.display_name).join(', '));
  const split = p.event.ops_mode === 'split';
  const g = d.group && d.group.trim() ? d.group.trim() : null;
  if (split && !g) push('group_required');
  if (g) {
    const off = chosen.filter((id) => { const pl = players.get(id); return pl && pl.group_label && pl.group_label !== g; });
    if (off.length) push('group_mismatch', off.map((id) => players.get(id)?.display_name).join(', '));
    if (split && p.event.status === 'live' && !p.courts.some((k) => k.active && k.group_label === g)) push('group_has_no_court');
  }
  if (d.seq !== null && p.matches.some((m) => m.seq === d.seq && m.id !== d.matchId)) push('seq_duplicate');
  if (d.round !== null && chosen.length) {
    const clash = p.matches.filter((m) => m.round === d.round && m.status !== 'cancelled' && m.id !== d.matchId)
      .sort(byOrder)
      .find((m) => matchPlayerIds(m).some((id) => chosen.includes(id)));
    if (clash) push('round_conflict', `${clash.round}라운드 #${clash.seq}`);
  }
  return { ok: issues.length === 0, issues };
}

/** 새 대기 경기의 기본값 — 마지막 경기 번호 + 1 · 대기 경기의 마지막 라운드(없으면 전체 마지막 라운드). */
export function newWaitingDefaults(p: AdminEventPayload, group: string | null): WaitingDraft {
  const maxSeq = p.matches.reduce((a, m) => Math.max(a, m.seq), 0);
  const waiting = p.matches.filter((m) => m.status === 'waiting');
  const pool = waiting.length ? waiting : p.matches;
  const round = pool.reduce((a, m) => Math.max(a, m.round), 0) || 1;
  return { matchId: null, round, seq: maxSeq + 1, group, kind: 'mixed', team1: [null, null], team2: [null, null] };
}

export function draftFromMatch(m: AdminMatchRow): WaitingDraft {
  return { matchId: m.id, round: m.round, seq: m.seq, group: m.group_label, kind: m.kind, team1: [m.t1p1, m.t1p2], team2: [m.t2p1, m.t2p2] };
}

// ─── 종료 준비(AClose) ──────────────────────────────────────────────────────
export interface CloseState {
  waiting: number;
  playing: number;
  complete: number;
  cancelled: number;
  ties: number;
  /** 운영 종료 가능(live · 대기/진행 0). */
  canFinish: boolean;
  /** 종료 취소 가능(finished · 대기 ≥1 — F1 live 진입 조건). */
  canReopen: boolean;
  /** 종료 취소가 막힌 이유(안내 문구). */
  reopenBlock: string | null;
  /** 미완료 경기(대기 · 진행) — 대진 순서. */
  open: AdminMatchRow[];
}

/**
 * opts.reopenWithoutWaiting — 서버가 F1.2(종료 취소에 대기 경기 불필요)일 때 true. 모르면 false(F1.1 규칙으로 보수적 판정).
 */
export function closeState(p: AdminEventPayload, opts: { reopenWithoutWaiting?: boolean } = {}): CloseState {
  const st = p.event.status;
  const waiting = p.matches.filter((m) => m.status === 'waiting');
  const playing = p.matches.filter((m) => m.status === 'playing');
  const complete = p.matches.filter((m) => m.status === 'complete');
  const cancelled = p.matches.filter((m) => m.status === 'cancelled');
  let reopenBlock: string | null = null;
  if (st === 'finished') {
    if (!p.courts.some((k) => k.active)) reopenBlock = '활성 코트가 없어 진행으로 되돌릴 수 없습니다.';
    else if (p.event.win_score === null || p.event.tie_policy === null) reopenBlock = '승리 점수 · 동점 처리가 정해지지 않았습니다.';
    else if (!waiting.length && !opts.reopenWithoutWaiting) {
      reopenBlock = cancelled.length
        ? '진행으로 되돌리려면 대기 경기가 1개 이상 있어야 합니다. 아래 취소 경기를 먼저 복원해 주세요.'
        : '진행으로 되돌리려면 대기 경기가 1개 이상 있어야 하는데, 종료 상태에서는 새 경기를 추가할 수 없습니다(서버 계약 · F1.2 후보). 결과 수정은 정정으로 할 수 있습니다.';
    }
  }
  return {
    waiting: waiting.length,
    playing: playing.length,
    complete: complete.length,
    cancelled: cancelled.length,
    ties: complete.filter((m) => m.score1 !== null && m.score1 === m.score2).length,
    canFinish: st === 'live' && waiting.length === 0 && playing.length === 0,
    canReopen: st === 'finished' && reopenBlock === null,
    reopenBlock,
    open: [...playing, ...waiting].sort(byOrder),
  };
}

// ─── 순위 요약 ──────────────────────────────────────────────────────────────
/** 그룹 필터에 맞는 서버 순위(그대로 · 다시 계산하지 않는다). 그룹 순위가 없으면 전체 순위에서 그 그룹만. */
export function rankingFor(p: AdminEventPayload, group: string | 'all', limit = 5): AdminRankingRow[] {
  if (group === 'all') return p.ranking_all.slice(0, limit);
  const g = p.ranking_groups?.[group];
  if (Array.isArray(g)) return g.slice(0, limit);
  return p.ranking_all.filter((r) => r.group_label === group).slice(0, limit);
}
