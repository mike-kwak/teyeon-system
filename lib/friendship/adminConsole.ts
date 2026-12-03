// FRIENDSHIP 교류전 — 운영 콘솔(F3) 화면 규칙. 순수 함수만(React · Supabase 의존 없음 — 단독 검증 대상).
//
//   ⚠ 서버(F1 · F1.1 SQL)가 최종 판정한다. 여기 함수는 화면 안내 · 사전 차단용 '같은 규칙의 사본'이다.
//     서버 조건과 어긋나면 서버를 기준으로 고친다(add_friendship_platform.sql · add_friendship_f1_1_safety.sql).
//   ⚠ 미확정 정책(승리 점수 · 동점 · 클럽 스코어 산식 · 운영 방식 · 코트 수 · 인원)은 기본값을 넣지 않는다.

import type {
  AdminEventPayload,
  FriendshipClubScoreRule,
  FriendshipEventPatch,
  FriendshipOpsMode,
  FriendshipTiePolicy,
  AdminMatchRow,
  AdminPlayerRow,
  CourtInput,
  FriendshipEventStatus,
  FriendshipStaffRole,
} from './types';
import type { DrawValidation, MatchablePlayer } from './nameMatch';
import { normalizeName } from './nameMatch';
import { FRIENDSHIP_RESERVED_SLUGS } from './consolePath';
import { isoToSeoulParts, seoulDateTimeToIso } from './eventRules';

// ─── 권한 표시 ──────────────────────────────────────────────────────────────
export type ConsoleRole = 'full' | 'admin' | 'scorer';

/** 운영 payload → 화면 권한. is_full_admin 이 없으면(F1 서버) my_role 만으로 판정(전체 관리자 표시 안 함). */
export function consoleRoleOf(p: Pick<AdminEventPayload, 'my_role' | 'is_full_admin'>): ConsoleRole {
  if (p.is_full_admin === true) return 'full';
  return p.my_role === 'admin' ? 'admin' : 'scorer';
}
export const CONSOLE_ROLE_LABEL: Readonly<Record<ConsoleRole, string>> = {
  full: '전체 관리자',
  admin: '행사 관리자',
  scorer: '경기 입력 담당',
};
export const canManageConsole = (r: ConsoleRole) => r === 'full' || r === 'admin';
export const STAFF_ROLE_LABEL: Readonly<Record<FriendshipStaffRole, string>> = { admin: '행사 관리자', scorer: '경기 입력 담당' };

// ─── 행사 주소(slug) ────────────────────────────────────────────────────────
/** SQL check 와 같은 규칙: 소문자 · 숫자 · 하이픈, 3~60자, 하이픈으로 시작/끝/연속 불가. */
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** /admin/friendship 의 정적 하위 경로 — 이 이름의 행사는 관리 화면으로 열 수 없다(consolePath 단일 출처). */
export const RESERVED_SLUGS: ReadonlySet<string> = FRIENDSHIP_RESERVED_SLUGS;

export type SlugCheck = { ok: true; slug: string } | { ok: false; reason: 'empty' | 'length' | 'format' | 'reserved'; message: string };

/** 입력 정리(앞뒤 공백 · 대문자 → 소문자 · 공백/밑줄 → 하이픈)는 화면이 미리 보여 준다. 검사는 정리된 값 기준. */
export function normalizeSlugInput(raw: string): string {
  return String(raw ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
}
export function checkSlug(raw: string): SlugCheck {
  const s = normalizeSlugInput(raw);
  if (!s) return { ok: false, reason: 'empty', message: '행사 주소를 입력해 주세요.' };
  if (s.length < 3 || s.length > 60) return { ok: false, reason: 'length', message: '행사 주소는 3~60자여야 합니다.' };
  if (!SLUG_RE.test(s)) return { ok: false, reason: 'format', message: '영문 소문자 · 숫자 · 하이픈(-)만 쓸 수 있습니다. 하이픈으로 시작하거나 끝날 수 없습니다.' };
  if (RESERVED_SLUGS.has(s)) return { ok: false, reason: 'reserved', message: `‘${s}’ 은(는) 관리 화면 경로라 쓸 수 없습니다.` };
  return { ok: true, slug: s };
}
export { friendshipConsoleSlugFromPath, isFriendshipEventConsolePath } from './consolePath';

// ─── 대시보드 집계(서버 payload 값만 · 가짜 숫자 없음) ─────────────────────────
export interface ConsoleCounts {
  players: { active: number; inactive: number; byClub: Record<string, number>; linked: number; ungrouped: number };
  courts: { active: number; activeNos: number[]; byGroup: Record<string, number[]> };
  matches: { total: number; waiting: number; playing: number; complete: number; cancelled: number; rounds: number; byGroup: Record<string, number> };
}
export function consoleCounts(p: Pick<AdminEventPayload, 'players' | 'clubs' | 'courts' | 'matches'>): ConsoleCounts {
  const codeById = new Map(p.clubs.map((c) => [c.id, c.code]));
  const active = p.players.filter((x) => x.active);
  const byClub: Record<string, number> = {};
  for (const x of active) {
    const code = codeById.get(x.club_id) ?? '?';
    byClub[code] = (byClub[code] ?? 0) + 1;
  }
  const activeCourts = p.courts.filter((k) => k.active).sort((a, b) => a.court_no - b.court_no);
  const courtByGroup: Record<string, number[]> = {};
  for (const k of activeCourts) {
    const g = k.group_label ?? '공용';
    (courtByGroup[g] ??= []).push(k.court_no);
  }
  const ms = p.matches;
  const cnt = (s: AdminMatchRow['status']) => ms.filter((m) => m.status === s).length;
  const byGroup: Record<string, number> = {};
  for (const m of ms) if (m.status !== 'cancelled') byGroup[m.group_label ?? '없음'] = (byGroup[m.group_label ?? '없음'] ?? 0) + 1;
  return {
    players: {
      active: active.length,
      inactive: p.players.length - active.length,
      byClub,
      linked: active.filter((x) => !!x.member_id).length,
      ungrouped: active.filter((x) => !x.group_label).length,
    },
    courts: { active: activeCourts.length, activeNos: activeCourts.map((k) => k.court_no), byGroup: courtByGroup },
    matches: {
      total: ms.length, waiting: cnt('waiting'), playing: cnt('playing'), complete: cnt('complete'), cancelled: cnt('cancelled'),
      rounds: new Set(ms.filter((m) => m.status !== 'cancelled').map((m) => m.round)).size,
      byGroup,
    },
  };
}

// ─── 운영 준비 체크(LIVE 전환) ───────────────────────────────────────────────
//   required    : 서버가 draw → live 전환에서 실제로 검사하는 조건(F1 friendship_tg_event_guard · F1.1 전환표)
//   recommended : 운영 편의 · 공개 화면 품질. 미완료여도 전환을 막지 않는다.
export type CheckLevel = 'required' | 'recommended' | 'info';
export type CheckState = 'ok' | 'fail' | 'warn' | 'info';
export type CheckLink = 'settings' | 'players' | 'draw' | 'staff' | null;
export interface ReadinessItem {
  key: string;
  level: CheckLevel;
  state: CheckState;
  title: string;
  detail: string;
  link: CheckLink;
}
export interface Readiness {
  items: ReadinessItem[];
  /** 서버 필수 조건 중 미충족 수. 0 이어도 최종 판정은 서버. */
  requiredFailing: number;
  /** 지금 상태에서 '진행 중' 전환 버튼을 보여 줄 수 있는가(상태 = draw · 필수 조건 충족). */
  canGoLive: boolean;
}

export function eventReadiness(
  p: Pick<AdminEventPayload, 'event' | 'players' | 'clubs' | 'courts' | 'matches'>,
  opts: { staffCount?: number | null } = {},
): Readiness {
  const e = p.event;
  const c = consoleCounts(p);
  const items: ReadinessItem[] = [];
  const req = (key: string, ok: boolean, title: string, okText: string, failText: string, link: CheckLink) =>
    items.push({ key, level: 'required', state: ok ? 'ok' : 'fail', title, detail: ok ? okText : failText, link });
  const rec = (key: string, ok: boolean, title: string, okText: string, warnText: string, link: CheckLink) =>
    items.push({ key, level: 'recommended', state: ok ? 'ok' : 'warn', title, detail: ok ? okText : warnText, link });

  // 서버 필수(F1 live 진입 트리거)
  req('win_score', e.win_score !== null, '승리 점수', `${e.win_score}점`, '정해지지 않음 · 진행 전환 필수', 'settings');
  req('tie_policy', e.tie_policy !== null, '동점 처리', e.tie_policy === 'reject' ? '동점 저장 불가' : '동점 허용 · 순위 제외', '정해지지 않음 · 진행 전환 필수', 'settings');
  req('courts', c.courts.active > 0, '활성 코트', `${c.courts.active}면 · ${c.courts.activeNos.join(' · ')}번`, '활성 코트 없음', 'settings');
  req('waiting', c.matches.waiting > 0, '대기 경기', `${c.matches.waiting}경기 대기`, '대기 경기 없음 · 대진 등록 필요', 'draw');
  if (e.ops_mode === 'split') {
    const live = p.matches.filter((m) => m.status !== 'cancelled');
    const noGroup = live.filter((m) => m.group_label === null).length;
    const groups = Array.from(new Set(live.map((m) => m.group_label).filter((g): g is string => !!g))).sort();
    const courtGroups = new Set(p.courts.filter((k) => k.active && k.group_label).map((k) => k.group_label as string));
    const missing = groups.filter((g) => !courtGroups.has(g));
    const ok = noGroup === 0 && missing.length === 0;
    req('split_groups', ok, '그룹 · 코트 정합(A·B 독립)',
      groups.length ? `${groups.map((g) => `${g}조 ${c.courts.byGroup[g]?.join('·') ?? ''}`).join(' / ')}` : '그룹 경기 없음',
      [noGroup ? `그룹 없는 경기 ${noGroup}` : '', missing.length ? `코트 없는 그룹 ${missing.join('·')}` : ''].filter(Boolean).join(' · '), 'settings');
  }
  // 권장
  rec('clubs', p.clubs.length >= 2, '참가 클럽', p.clubs.map((x) => x.code).join(' · '), p.clubs.length ? `${p.clubs.length}개만 등록됨` : '등록된 클럽 없음', 'settings');
  rec('date', !!e.event_date, '행사 날짜', e.event_date ?? '', '날짜 미입력', 'settings');
  rec('starts_at', !!e.starts_at, '시작 시각', e.starts_at ? '입력됨' : '', '시작 시각 미입력', 'settings');
  rec('venue', !!e.venue, '장소', e.venue ?? '', '장소 미입력', 'settings');
  rec('players', c.players.active > 0, '참가 선수', `활성 ${c.players.active}명`, '등록된 선수 없음', 'players');
  if (e.ops_mode === 'split') rec('player_groups', c.players.ungrouped === 0, '선수 그룹', '모든 활성 선수 그룹 지정', `그룹 미정 ${c.players.ungrouped}명`, 'players');
  if (opts.staffCount !== undefined && opts.staffCount !== null) {
    rec('staff', opts.staffCount > 0, '운영진 지정', `${opts.staffCount}명`, '지정된 운영진 없음(전체 관리자만 운영)', 'staff');
  }
  rec('club_rule', e.club_score_rule !== null, '클럽 스코어 계산 규칙', '정해짐', '미정 · 진행과 무관 · 공개 전에 필요', 'settings');
  items.push({ key: 'ops_mode', level: 'info', state: 'info', title: '운영 방식',
    detail: e.ops_mode === 'split' ? 'A·B 독립 운영' : '통합 운영 — DB 기본값과 같습니다. 실제 방식이 정해지면 설정에서 확인해 주세요', link: 'settings' });

  const requiredFailing = items.filter((i) => i.level === 'required' && i.state !== 'ok').length;
  return { items, requiredFailing, canGoLive: e.status === 'draw' && requiredFailing === 0 };
}

// ─── 코트 편집 ──────────────────────────────────────────────────────────────
export interface CourtDraft { court_no: string; group: string | null; active: boolean }
export type CourtIssue = { index: number; code: 'invalid_no' | 'duplicate_no' | 'split_no_group'; message: string };
export interface CourtCheck { ok: boolean; issues: CourtIssue[]; warnings: CourtIssue[]; courts: CourtInput[] }

/** 실제 코트 번호 그대로(배열 순서로 번호를 만들지 않는다). 1~20 정수 · 중복 불가 · split 이면 활성 코트에 그룹 권장. */
export function checkCourtDrafts(drafts: readonly CourtDraft[], opsMode: 'unified' | 'split'): CourtCheck {
  const issues: CourtIssue[] = [];
  const warnings: CourtIssue[] = [];
  const seen = new Map<number, number>();
  const courts: CourtInput[] = [];
  drafts.forEach((d, i) => {
    const t = String(d.court_no ?? '').trim();
    const n = /^\d{1,2}$/.test(t) ? Number(t) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > 20) { issues.push({ index: i, code: 'invalid_no', message: '코트 번호는 1~20 사이 숫자' }); return; }
    if (seen.has(n)) { issues.push({ index: i, code: 'duplicate_no', message: `${n}번 코트가 두 번 있습니다` }); return; }
    seen.set(n, i);
    if (opsMode === 'split' && d.active && !d.group) warnings.push({ index: i, code: 'split_no_group', message: `${n}번 코트에 그룹이 없습니다(A·B 독립 운영에서는 경기 시작에 쓰이지 않음)` });
    courts.push({ court_no: n, group: d.group || null, active: d.active });
  });
  if (!drafts.length) issues.push({ index: -1, code: 'invalid_no', message: '코트를 1개 이상 추가해 주세요' });
  return { ok: issues.length === 0, issues, warnings, courts };
}
export function courtDraftsFromPayload(p: Pick<AdminEventPayload, 'courts'>): CourtDraft[] {
  return [...p.courts].sort((a, b) => a.court_no - b.court_no).filter((k) => k.active)
    .map((k) => ({ court_no: String(k.court_no), group: k.group_label, active: k.active }));
}
/** 진행 중 경기가 있는 코트(그룹 · 사용 여부 변경 불가 — F1 트리거). */
export function playingCourtNos(p: Pick<AdminEventPayload, 'matches'>): Set<number> {
  return new Set(p.matches.filter((m) => m.status === 'playing' && m.court_no !== null).map((m) => m.court_no as number));
}

// ─── 설정 잠금(F1 트리거 · F1.1) ─────────────────────────────────────────────
export interface SettingLocks {
  /** 진행 중 경기 → 운영 방식 변경 불가 */
  opsMode: boolean;
  /** 완료 경기 → 승리 점수 · 동점 처리 변경 불가 */
  rules: boolean;
  /** 공개 중 → 계산 규칙 변경 불가(먼저 비공개) */
  clubRule: boolean;
  /** archived → CEO/ADMIN 도 상태 외 변경 불가 · finished/archived → 코트 · 선수 · 클럽 변경 불가 */
  archived: boolean;
  setupClosed: boolean;
}
export function settingLocks(p: Pick<AdminEventPayload, 'event' | 'matches'>): SettingLocks {
  const st = p.event.status;
  return {
    opsMode: p.matches.some((m) => m.status === 'playing'),
    rules: p.matches.some((m) => m.status === 'complete'),
    clubRule: p.event.club_score_public,
    archived: st === 'archived',
    setupClosed: st === 'finished' || st === 'archived',
  };
}
/** 대진 전체 교체 가능 여부(F1 replace_draw: draft/roster/draw + 진행 · 완료 경기 0). */
export function drawReplaceState(p: Pick<AdminEventPayload, 'event' | 'matches'>): { allowed: boolean; reason: string | null } {
  const st = p.event.status;
  if (!(['draft', 'roster', 'draw'] as FriendshipEventStatus[]).includes(st)) {
    return { allowed: false, reason: `행사가 ‘${STATUS_TEXT[st]}’ 상태입니다. 대진 전체 교체는 준비 · 명단 · 대진 단계에서만 가능합니다.` };
  }
  const progress = p.matches.filter((m) => m.status === 'playing' || m.status === 'complete').length;
  if (progress) return { allowed: false, reason: `진행 · 완료 경기가 ${progress}건 있어 대진을 교체할 수 없습니다.` };
  return { allowed: true, reason: null };
}
const STATUS_TEXT: Record<FriendshipEventStatus, string> = { draft: '준비', roster: '명단', draw: '대진', live: '진행', finished: '종료', archived: '보관' };

// ─── 선수 수정 잠금(F1 · F1.1 트리거와 같은 조건) ─────────────────────────────
export interface PlayerLocks {
  /** 진행 · 완료 경기 참여 → 소속 변경 불가 */
  club: boolean;
  /** 진행 · 완료 경기 참여 → 그룹 변경 불가 (대기 경기 그룹과 다른 그룹으로도 불가 — groupFixedTo) */
  group: boolean;
  groupFixedTo: string | null;
  /** 대기 · 진행 · 완료 경기 참여 → 비활성화 불가 */
  deactivate: boolean;
  matchCount: { waiting: number; playing: number; complete: number };
  reason: string | null;
}
export function playerLocks(player: Pick<AdminPlayerRow, 'id' | 'active'>, matches: readonly AdminMatchRow[]): PlayerLocks {
  const mine = matches.filter((m) => [m.t1p1, m.t1p2, m.t2p1, m.t2p2].includes(player.id));
  const n = (s: AdminMatchRow['status']) => mine.filter((m) => m.status === s).length;
  const used = n('playing') + n('complete') > 0;
  const waitingGroups = Array.from(new Set(mine.filter((m) => m.status === 'waiting' && m.group_label).map((m) => m.group_label as string)));
  const matchCount = { waiting: n('waiting'), playing: n('playing'), complete: n('complete') };
  const deactivate = player.active && (matchCount.waiting + matchCount.playing + matchCount.complete) > 0;
  const reason = used ? '경기에 참여한 선수 — 소속 · 그룹 · 비활성은 바꿀 수 없습니다. 이름 · 등급은 수정 가능.'
    : deactivate ? '대기 경기에 배정된 선수 — 비활성화하려면 먼저 그 경기를 취소하거나 선수를 바꿔 주세요.' : null;
  return { club: used, group: used, groupFixedTo: !used && waitingGroups.length === 1 ? waitingGroups[0] : null, deactivate, matchCount, reason };
}

// ─── 대진 보강 검증(F3) ──────────────────────────────────────────────────────
//   F2 validateDraw 는 '같은 라운드 같은 선수'를 경고로 둔다. F1.1 서버의 당일 경기 추가 · 수정 RPC 는 이를 차단하고,
//   전체 교체 RPC(replace_draw)는 검사하지 않는다 → F3 화면에서 저장을 막는 오류로 올린다(클라이언트 차단 · 서버 보장 아님).
export interface DrawReview {
  blockers: Array<{ code: string; lineNos: number[]; detail?: string }>;
  warnings: Array<{ code: string; lineNos: number[]; detail?: string }>;
  canSave: boolean;
  stats: {
    matches: number;
    rounds: number[];
    byRoundGroup: Array<{ round: number; byGroup: Record<string, number>; battle: number }>;
    byKind: { mixed: number; club_battle: number; unknown: number };
    perPlayer: Array<{ playerId: string; name: string; clubCode: string | null; group: string | null; count: number }>;
    unassigned: Array<{ playerId: string; name: string; clubCode: string | null }>;
    byClub: Record<string, number>;
  };
}
export const ROUND_DUPLICATE_IS_BLOCKER = true;

export function reviewDraw(v: DrawValidation, players: readonly MatchablePlayer[]): DrawReview {
  const promoted = ROUND_DUPLICATE_IS_BLOCKER ? v.warnings.filter((w) => w.code === 'player_twice_in_round') : [];
  const blockers = [...v.blockers, ...promoted];
  const warnings = v.warnings.filter((w) => !promoted.includes(w));
  const rounds = Array.from(new Set(v.rows.map((r) => r.row.round).filter((x): x is number => x !== null))).sort((a, b) => a - b);
  const byRoundGroup = rounds.map((round) => {
    const rs = v.rows.filter((r) => r.row.round === round);
    const byGroup: Record<string, number> = {};
    for (const r of rs) byGroup[r.row.group ?? '-'] = (byGroup[r.row.group ?? '-'] ?? 0) + 1;
    return { round, byGroup, battle: rs.filter((r) => r.kind === 'club_battle').length };
  });
  const byKind = { mixed: 0, club_battle: 0, unknown: 0 };
  for (const r of v.rows) {
    if (r.kind === 'mixed') byKind.mixed += 1;
    else if (r.kind === 'club_battle') byKind.club_battle += 1;
    else byKind.unknown += 1;
  }
  const count = new Map<string, number>();
  for (const r of v.rows) for (const s of r.slots) if (s.player) count.set(s.player.id, (count.get(s.player.id) ?? 0) + 1);
  const byId = new Map(players.map((p) => [p.id, p]));
  const perPlayer = Array.from(count.entries()).map(([id, n]) => {
    const p = byId.get(id);
    return { playerId: id, name: p?.displayName ?? id, clubCode: p?.clubCode ?? null, group: p?.group ?? null, count: n };
  }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const unassigned = players.filter((p) => p.active && !count.has(p.id))
    .map((p) => ({ playerId: p.id, name: p.displayName, clubCode: p.clubCode }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const byClub: Record<string, number> = {};
  for (const pp of perPlayer) byClub[pp.clubCode ?? '?'] = (byClub[pp.clubCode ?? '?'] ?? 0) + 1;
  return {
    blockers, warnings, canSave: v.canSave && blockers.length === 0,
    stats: { matches: v.rows.length, rounds, byRoundGroup, byKind, perPlayer, unassigned, byClub },
  };
}

/** 대진 코드 → 한국어 한 줄(F2 validateDraw · pasteParser 코드 + F3 보강). */
export const DRAW_CODE_TEXT: Readonly<Record<string, string>> = {
  no_rows: '경기 줄이 없습니다',
  too_many_rows: '경기가 너무 많습니다',
  unparsed_lines: '해석할 수 없는 줄이 있습니다',
  missing_player: '선수가 4명이 아닙니다',
  too_many_players: '선수 칸이 4명을 넘습니다',
  duplicate_player_in_match: '한 경기에 같은 이름이 두 번 있습니다',
  missing_round: '라운드가 없습니다',
  invalid_round: '라운드 번호가 올바르지 않습니다(1~99)',
  round_conflict: '구역 라운드와 줄 라운드가 다릅니다',
  invalid_seq: '경기 번호가 올바르지 않습니다(1~9999)',
  invalid_group: '조 표기가 올바르지 않습니다(A~Z 한 글자)',
  group_conflict: '구역 조와 줄 조가 다릅니다',
  kind_conflict: '대항 · 혼합 표시가 클럽 구성과 다릅니다',
  unresolved_player: '연결되지 않은 선수가 있습니다',
  inactive_player: '비활성 선수가 있습니다',
  duplicate_player_id: '한 경기에 같은 선수가 두 번 있습니다',
  player_group_mismatch: '경기 조와 선수 그룹이 다릅니다',
  missing_seq: '경기 번호가 없는 줄이 있습니다',
  duplicate_seq: '경기 번호가 겹칩니다',
  player_twice_in_round: '같은 라운드에 같은 선수가 두 번 나옵니다',
  partial_groups: '일부 경기에만 조가 있습니다',
  split_match_without_group: 'A·B 독립 운영인데 조가 없는 경기가 있습니다',
  group_not_in_courts: '코트가 배정되지 않은 조가 있습니다',
};

// ─── 최근 연 행사(이 기기 · 목록 RPC 부재 대체) ─────────────────────────────────
export interface RecentEvent { slug: string; title: string; openedAt: string }
export const RECENT_EVENTS_KEY = 'teyeon.friendship.admin.recent.v1';
export const RECENT_EVENTS_MAX = 8;
export function pushRecentEvent(list: readonly RecentEvent[], item: RecentEvent): RecentEvent[] {
  const rest = list.filter((x) => x.slug !== item.slug);
  return [item, ...rest].slice(0, RECENT_EVENTS_MAX);
}
export function parseRecentEvents(raw: string | null): RecentEvent[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    // 저장값이 '정리된 주소 그대로'일 때만 받는다(정리 전 값 · 손상된 값은 버림).
    return v.filter((x) => {
      if (!x || typeof x.slug !== 'string' || typeof x.title !== 'string') return false;
      const c = checkSlug(x.slug);
      return c.ok && c.slug === x.slug;
    })
      .map((x) => ({ slug: x.slug, title: x.title, openedAt: typeof x.openedAt === 'string' ? x.openedAt : '' }))
      .slice(0, RECENT_EVENTS_MAX);
  } catch {
    return [];
  }
}

// ─── 선수 검색(공백 · 대소문자 무시 · 부분 일치 — 표시 필터 전용, 매칭에는 쓰지 않음) ───────
export function playerSearchKey(name: string): string {
  return normalizeName(name);
}

// ─── 행사 설정 폼(D4-02) ─────────────────────────────────────────────────────
export interface EventForm {
  title: string;
  event_date: string;
  start_time: string;
  venue: string;
  rules_text: string;
  ops_mode: FriendshipOpsMode;
  win_score: number | null;
  tie_policy: FriendshipTiePolicy | null;
  club_score_rule: FriendshipClubScoreRule | null;
  club_score_public: boolean;
}
export function formFromEvent(e: AdminEventPayload['event']): EventForm {
  const parts = isoToSeoulParts(e.starts_at ?? null);
  return {
    title: e.title, event_date: e.event_date ?? '', start_time: parts?.time ?? '', venue: e.venue ?? '', rules_text: e.rules_text ?? '',
    ops_mode: e.ops_mode, win_score: e.win_score, tie_policy: e.tie_policy, club_score_rule: e.club_score_rule, club_score_public: e.club_score_public,
  };
}
export const FORM_KEYS: Array<keyof EventForm> = ['title', 'event_date', 'start_time', 'venue', 'rules_text', 'ops_mode', 'win_score', 'tie_policy', 'club_score_rule', 'club_score_public'];
export const FIELD_LABEL: Record<keyof EventForm, string> = {
  title: '행사명', event_date: '날짜', start_time: '시작 시각', venue: '장소', rules_text: '안내 문구', ops_mode: '운영 방식',
  win_score: '승리 점수', tie_policy: '동점 처리', club_score_rule: '클럽 스코어 계산 규칙', club_score_public: '클럽 스코어 공개',
};

/** 폼 → patch(바뀐 키만). 시작 시각은 날짜와 함께 서울 기준 ISO(+09:00)로 보낸다. 오류는 화면 문구. */
export function buildEventPatch(base: EventForm, cur: EventForm): { patch: FriendshipEventPatch; errors: Partial<Record<keyof EventForm, string>> } {
  const patch: FriendshipEventPatch = {};
  const errors: Partial<Record<keyof EventForm, string>> = {};
  const title = cur.title.trim();
  if (title !== base.title.trim()) {
    if (!title || title.length > 120) errors.title = '행사명은 1~120자';
    else patch.title = title;
  }
  if (cur.event_date && !/^\d{4}-\d{2}-\d{2}$/.test(cur.event_date)) errors.event_date = '날짜 형식이 올바르지 않습니다';
  const dateChanged = cur.event_date !== base.event_date;
  const timeChanged = cur.start_time !== base.start_time;
  if (dateChanged) patch.event_date = cur.event_date || null;
  if (dateChanged || timeChanged) {
    if (cur.start_time && !cur.event_date) errors.start_time = '시작 시각을 넣으려면 날짜가 필요합니다';
    else if (cur.start_time) {
      const iso = seoulDateTimeToIso(cur.event_date, cur.start_time);
      if (!iso) errors.start_time = '시각 형식이 올바르지 않습니다(HH:MM)';
      else patch.starts_at = iso;
    } else if (timeChanged || base.start_time) {
      patch.starts_at = null;
    }
  }
  const venue = cur.venue.trim();
  if (venue !== base.venue.trim()) {
    if (venue.length > 200) errors.venue = '장소는 200자 이하';
    else patch.venue = venue || null;
  }
  const rules = cur.rules_text.trim();
  if (rules !== base.rules_text.trim()) {
    if (rules.length > 4000) errors.rules_text = '안내 문구는 4000자 이하';
    else patch.rules_text = rules || null;
  }
  if (cur.ops_mode !== base.ops_mode) patch.ops_mode = cur.ops_mode;
  if (cur.win_score !== base.win_score) {
    if (cur.win_score !== null && (!Number.isInteger(cur.win_score) || cur.win_score < 1 || cur.win_score > 99)) errors.win_score = '1~99 사이 숫자';
    else patch.win_score = cur.win_score;
  }
  if (cur.tie_policy !== base.tie_policy) patch.tie_policy = cur.tie_policy;
  if (cur.club_score_rule !== base.club_score_rule) patch.club_score_rule = cur.club_score_rule;
  if (cur.club_score_public !== base.club_score_public) patch.club_score_public = cur.club_score_public;
  return { patch, errors };
}
export const changedKeys = (a: EventForm, b: EventForm) => FORM_KEYS.filter((k) => a[k] !== b[k]);

// ─── 참가 클럽 · 확정 정보(사용자 확정) ─────────────────────────────────────────
//   참여 클럽 = TEYEON × MINAMZ. 색은 Handoff 브랜드 토큰(TEYEON #2563EB · MINAMZ #C24E19). 로고 주소는 넣지 않는다(Handoff 04 · 정적 로고 대체).
export const PRESET_CLUBS = [
  { code: 'TEYEON', name: 'TEYEON', color: '#2563EB', sort: 1 },
  { code: 'MINAMZ', name: 'MINAMZ', color: '#C24E19', sort: 2 },
] as const;

/**
 * 2026 교류전 확정 정보(사용자 확정 2026-12) — 생성 화면 '확정 정보 채우기' 전용(입력칸만 채움 · DB 저장 아님).
 *   미확정 정책(인원 · 코트 · 운영 방식 · 승리 점수 · 동점 · 클럽 스코어)은 넣지 않는다. slug 는 제안값(운영자가 확정).
 */
export const FM2026_PREFILL = {
  title: 'FRIENDSHIP MATCH 2026',
  slug: 'friendship-match-2026',
  date: '2026-12-13',
  time: '10:00',
  venue: 'SK 소정 테니스장',
} as const;
