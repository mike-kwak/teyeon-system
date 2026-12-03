// FRIENDSHIP 교류전 — 사전 등록 선수 매칭 · 대진 저장 전 검증. 순수 함수만.
//
//   기준 데이터 = 운영 payload 의 friendship_players(사전 등록). 소속 · 별 등급 · 그룹 · player id 는 등록 데이터를 따른다.
//   매칭 우선순위
//     ① 관리자 확정(overrides: 붙여넣기 이름 → player id)  ② player id(UUID) 직접 표기  ③ 이름 완전 일치(정규화 후)
//   ⚠ 모호한 이름을 자동 확정하지 않는다:
//     · 완전 일치가 2명 이상 → ambiguous(후보 제시)
//     · 완전 일치는 없고 부분 일치(성 생략 · 표기 장식)만 있음 → needs_confirm(후보가 1명이어도 확정하지 않음)
//   ⚠ 해결 안 된 항목이 하나라도 있으면 buildDrawPayload 가 저장용 데이터를 만들지 않는다(blockers 반환).
//   ⚠ TEYEON 회원 연결(member_id)은 등록 데이터 값만 읽는다. members · profiles 를 조회 · 수정하지 않는다.
//     MINAMZ 등 외부 선수는 member_id = null 인 독립 행사 선수다.

import type {
  AdminEventPayload,
  DrawMatchInput,
  FriendshipMatchKind,
  FriendshipOpsMode,
  FriendshipStarLevel,
} from './types';
import type { ParsedDrawRow, PasteIssueCode, PasteParseResult } from './pasteParser';

// ─── 이름 정규화 ──────────────────────────────────────────────────────────────
/**
 * DB normalized_name 과 같은 규칙: lower(regexp_replace(btrim(name), '\s+', '', 'g')).
 *   + 화면 입력 보정: NFC(맥 NFD 한글) · 보이지 않는 문자 제거 · 특수 공백(NBSP · 전각 공백)도 공백으로 취급.
 *   보정 때문에 서로 다른 DB 이름 둘이 같은 키가 되면 → ambiguous 로 처리된다(자동 확정 안 함).
 */
export function normalizeName(name: string): string {
  return String(name ?? '')
    .normalize('NFC')
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/[\s 　]+/g, '')
    .toLowerCase();
}

/** 부분 일치용 장식 제거 키: 괄호 속 · 별표 · 끝의 (G)/게스트 표기 등. 후보 제시에만 쓴다(확정 금지). */
export function looseNameKey(name: string): string {
  return normalizeName(
    String(name ?? '')
      .replace(/[(（[【][^)）\]】]*[)）\]】]/g, '')
      .replace(/[★☆⭐*]+/g, '')
      .replace(/[-_.·]+/g, ''),
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─── 매칭 대상 선수 ───────────────────────────────────────────────────────────
export interface MatchablePlayer {
  id: string;
  displayName: string;
  /** DB 값(있으면). 없으면 normalizeName(displayName). */
  normalizedName: string;
  clubId: string;
  clubCode: string | null;
  starLevel: FriendshipStarLevel;
  group: string | null;
  active: boolean;
  memberId: string | null;
}

/** 운영 payload → 매칭 대상(비활성 포함 — 비활성은 '찾았지만 쓸 수 없음'으로 보고하기 위해). */
export function playersFromAdminPayload(payload: Pick<AdminEventPayload, 'players' | 'clubs'>): MatchablePlayer[] {
  const codeById = new Map(payload.clubs.map((c) => [c.id, c.code]));
  return payload.players.map((p) => ({
    id: p.id,
    displayName: p.display_name,
    normalizedName: p.normalized_name || normalizeName(p.display_name),
    clubId: p.club_id,
    clubCode: codeById.get(p.club_id) ?? null,
    starLevel: p.star_level,
    group: p.group_label,
    active: p.active,
    memberId: p.member_id,
  }));
}

// ─── 이름 하나 매칭 ───────────────────────────────────────────────────────────
export type NameMatchStatus = 'matched' | 'inactive' | 'ambiguous' | 'needs_confirm' | 'unmatched' | 'empty';
export type NameMatchSource = 'override' | 'id' | 'exact' | null;

export interface NameMatch {
  input: string;
  key: string;
  status: NameMatchStatus;
  source: NameMatchSource;
  /** status = matched 일 때만. */
  playerId: string | null;
  /** ambiguous · needs_confirm · inactive 일 때 보여 줄 후보(등록 순서 아님 — 이름 순). */
  candidates: MatchablePlayer[];
  note: string;
}

/** 관리자 확정: 붙여넣기 이름의 normalizeName 키 → player id. */
export type NameOverrides = Record<string, string>;

const byName = (a: MatchablePlayer, b: MatchablePlayer) => (a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : a.id < b.id ? -1 : 1);

export function matchPlayerName(input: string, players: readonly MatchablePlayer[], overrides: NameOverrides = {}): NameMatch {
  const raw = String(input ?? '').trim();
  const key = normalizeName(raw);
  const base = { input: raw, key };
  if (!key) return { ...base, status: 'empty', source: null, playerId: null, candidates: [], note: '이름이 비어 있습니다' };

  const ov = overrides[key];
  if (ov) {
    const p = players.find((x) => x.id === ov);
    if (!p) return { ...base, status: 'unmatched', source: 'override', playerId: null, candidates: [], note: '확정한 선수가 등록 목록에 없습니다(다시 선택)' };
    if (!p.active) return { ...base, status: 'inactive', source: 'override', playerId: null, candidates: [p], note: '확정한 선수가 비활성 상태입니다' };
    return { ...base, status: 'matched', source: 'override', playerId: p.id, candidates: [], note: '관리자 확정' };
  }

  if (UUID_RE.test(raw)) {
    const p = players.find((x) => x.id.toLowerCase() === raw.toLowerCase());
    if (!p) return { ...base, status: 'unmatched', source: 'id', playerId: null, candidates: [], note: '이 행사에 없는 선수 ID 입니다' };
    if (!p.active) return { ...base, status: 'inactive', source: 'id', playerId: null, candidates: [p], note: '비활성 선수입니다' };
    return { ...base, status: 'matched', source: 'id', playerId: p.id, candidates: [], note: '선수 ID' };
  }

  const exact = players.filter((p) => p.normalizedName === key || normalizeName(p.displayName) === key);
  const uniqExact = Array.from(new Map(exact.map((p) => [p.id, p])).values()).sort(byName);
  if (uniqExact.length > 1) {
    return { ...base, status: 'ambiguous', source: null, playerId: null, candidates: uniqExact, note: `같은 이름 후보 ${uniqExact.length}명 — 직접 선택해 주세요` };
  }
  if (uniqExact.length === 1) {
    const p = uniqExact[0];
    if (!p.active) return { ...base, status: 'inactive', source: 'exact', playerId: null, candidates: [p], note: '비활성 선수입니다' };
    return { ...base, status: 'matched', source: 'exact', playerId: p.id, candidates: [], note: '이름 일치' };
  }

  // 부분 일치 후보(확정 금지): 장식 제거 키 일치 · 성 생략(등록 이름이 입력으로 끝남) · 2글자 이상.
  const loose = looseNameKey(raw);
  const cands = loose.length >= 2
    ? players.filter((p) => {
        const pk = looseNameKey(p.displayName);
        return pk === loose || (loose.length >= 2 && pk.length > loose.length && pk.endsWith(loose));
      }).sort(byName)
    : [];
  if (cands.length) {
    return { ...base, status: 'needs_confirm', source: null, playerId: null, candidates: cands, note: `비슷한 등록 이름 ${cands.length}명 — 확인 후 선택해 주세요` };
  }
  return { ...base, status: 'unmatched', source: null, playerId: null, candidates: [], note: '등록된 선수 중 같은 이름이 없습니다' };
}

// ─── 대진 검증 ────────────────────────────────────────────────────────────────
/**
 * 경기 구분(kind) 결정 방식 — 정책 미확정이라 화면이 반드시 고른다(기본값 없음).
 *   all_mixed  : 모든 경기 mixed
 *   from_text  : 붙여넣기의 [대항]/[혼합] 표시. 표시 없는 경기는 mixed
 *   from_clubs : 팀1 두 명이 한 클럽 · 팀2 두 명이 다른 한 클럽이면 club_battle, 아니면 mixed.
 *                붙여넣기 표시와 다르면 kind_conflict 로 차단
 */
export type KindMode = 'all_mixed' | 'from_text' | 'from_clubs';
/**
 * 경기 번호(seq) 방식 — 서버는 행사 전체에서 seq 가 유일해야 한다.
 *   as_written : 쓰인 번호 그대로(없거나 겹치면 차단)
 *   line_order : 붙여넣은 줄 순서대로 1,2,3…(라운드마다 1번부터 다시 쓴 대진용 — 순서는 그대로 유지)
 */
export type SeqMode = 'as_written' | 'line_order';

export type DrawBlockerCode =
  | 'no_rows' | 'too_many_rows' | 'unparsed_lines' | PasteIssueCode
  | 'unresolved_player' | 'inactive_player' | 'duplicate_player_id' | 'player_group_mismatch'
  | 'missing_seq' | 'duplicate_seq';
export type DrawWarningCode = 'partial_groups' | 'split_match_without_group' | 'player_twice_in_round' | 'group_not_in_courts';

export interface DrawSlot {
  team: 1 | 2;
  index: 0 | 1;
  match: NameMatch;
  player: MatchablePlayer | null;
}
export interface ValidatedDrawRow {
  row: ParsedDrawRow;
  slots: DrawSlot[];
  /** 매칭된 선수 기준 클럽 코드(팀별). 미해결이면 null 포함. */
  team1Clubs: Array<string | null>;
  team2Clubs: Array<string | null>;
  /** 클럽 기준 제안(from_clubs 일 때 사용). */
  clubKindSuggestion: FriendshipMatchKind | null;
  kind: FriendshipMatchKind | null;
  blockers: Array<{ code: DrawBlockerCode; detail?: string }>;
}
export interface DrawValidation {
  rows: ValidatedDrawRow[];
  blockers: Array<{ code: DrawBlockerCode; lineNos: number[]; detail?: string }>;
  warnings: Array<{ code: DrawWarningCode; lineNos: number[]; detail?: string }>;
  /** 이름별 해결 현황(같은 이름은 한 번만) — 화면의 '이름 확인' 목록용. */
  names: NameMatch[];
  seqMode: SeqMode;
  canSave: boolean;
}

export interface DrawValidateOptions {
  kindMode: KindMode;
  seqMode: SeqMode;
  overrides?: NameOverrides;
  /** 행사 운영 모드(있으면 split 경고 계산). */
  opsMode?: FriendshipOpsMode | null;
  /** 행사 코트 그룹(있으면 '코트 없는 그룹' 경고). */
  courtGroups?: ReadonlyArray<string | null>;
}

/** 서버 replace_draw 한도. */
export const FRIENDSHIP_DRAW_MAX_MATCHES = 500;

export function validateDraw(parsed: PasteParseResult, players: readonly MatchablePlayer[], opts: DrawValidateOptions): DrawValidation {
  const overrides = opts.overrides ?? {};
  const byId = new Map(players.map((p) => [p.id, p]));
  const nameCache = new Map<string, NameMatch>();
  const resolve = (input: string) => {
    const k = `${normalizeName(input)}|${input.trim()}`;
    let m = nameCache.get(k);
    if (!m) { m = matchPlayerName(input, players, overrides); nameCache.set(k, m); }
    return m;
  };

  const rows: ValidatedDrawRow[] = parsed.rows.map((row) => {
    // 줄 순서 번호 방식이면 '쓰인 번호' 오류는 저장과 무관하다.
    const blockers: ValidatedDrawRow['blockers'] = row.issues
      .filter((i) => !(opts.seqMode === 'line_order' && i.code === 'invalid_seq'))
      .map((i) => ({ code: i.code, detail: i.detail }));
    const names: Array<[1 | 2, 0 | 1, string]> = [[1, 0, row.team1[0]], [1, 1, row.team1[1]], [2, 0, row.team2[0]], [2, 1, row.team2[1]]];
    const slots: DrawSlot[] = names.map(([team, index, input]) => {
      const match = resolve(input);
      return { team, index, match, player: match.playerId ? byId.get(match.playerId) ?? null : null };
    });
    for (const s of slots) {
      if (s.match.status === 'inactive') blockers.push({ code: 'inactive_player', detail: s.match.input });
      else if (s.match.status !== 'matched') blockers.push({ code: 'unresolved_player', detail: s.match.input || '(빈 칸)' });
    }
    const ids = slots.map((s) => s.player?.id).filter((x): x is string => !!x);
    if (new Set(ids).size !== ids.length) blockers.push({ code: 'duplicate_player_id' });
    // 서버 트리거와 같은 규칙: 경기 그룹이 있으면, 그룹이 지정된 선수는 모두 같은 그룹이어야 한다(선수 그룹 미지정은 허용).
    if (row.group !== null) {
      for (const s of slots) {
        if (s.player && s.player.group !== null && s.player.group !== row.group) {
          blockers.push({ code: 'player_group_mismatch', detail: `${s.player.displayName}(${s.player.group}조) ↔ 경기 ${row.group}조` });
        }
      }
    }
    const team1Clubs = slots.filter((s) => s.team === 1).map((s) => s.player?.clubCode ?? null);
    const team2Clubs = slots.filter((s) => s.team === 2).map((s) => s.player?.clubCode ?? null);
    const allKnown = [...team1Clubs, ...team2Clubs].every((c) => c !== null);
    const clubKindSuggestion: FriendshipMatchKind | null = !allKnown ? null
      : team1Clubs[0] === team1Clubs[1] && team2Clubs[0] === team2Clubs[1] && team1Clubs[0] !== team2Clubs[0] ? 'club_battle' : 'mixed';

    let kind: FriendshipMatchKind | null = null;
    if (opts.kindMode === 'all_mixed') kind = 'mixed';
    else if (opts.kindMode === 'from_text') kind = row.kindHint ?? 'mixed';
    else {
      kind = clubKindSuggestion;
      if (row.kindHint && clubKindSuggestion && row.kindHint !== clubKindSuggestion) {
        blockers.push({ code: 'kind_conflict', detail: `표시 ${row.kindHint} · 클럽 구성 ${clubKindSuggestion}` });
      }
    }
    return { row, slots, team1Clubs, team2Clubs, clubKindSuggestion, kind, blockers };
  });

  // 전체 차단 · 경고 모음
  const blockers: DrawValidation['blockers'] = [];
  const warnings: DrawValidation['warnings'] = [];
  const addB = (code: DrawBlockerCode, lineNos: number[], detail?: string) => blockers.push({ code, lineNos, detail });

  if (!parsed.rows.length) addB('no_rows', []);
  if (parsed.rows.length > FRIENDSHIP_DRAW_MAX_MATCHES) addB('too_many_rows', [], `${parsed.rows.length}경기(최대 ${FRIENDSHIP_DRAW_MAX_MATCHES})`);
  if (parsed.unparsed.length) addB('unparsed_lines', parsed.unparsed.map((u) => u.lineNo));
  const grouped = new Map<string, number[]>();
  for (const r of rows) for (const b of r.blockers) {
    const k = b.code;
    grouped.set(k, [...(grouped.get(k) ?? []), r.row.lineNo]);
  }
  for (const [code, lineNos] of grouped) addB(code as DrawBlockerCode, Array.from(new Set(lineNos)));

  if (opts.seqMode === 'as_written') {
    const missing = parsed.rows.filter((r) => r.seq === null).map((r) => r.lineNo);
    if (missing.length) addB('missing_seq', missing, '번호가 없는 줄 — 번호를 쓰거나 줄 순서 번호로 저장하세요');
    for (const d of parsed.duplicateSeqs) addB('duplicate_seq', d.lineNos, `${d.seq}번 중복 — 라운드마다 1번부터 쓴 대진이면 줄 순서 번호로 저장하세요`);
  }

  if (parsed.partialGroups) warnings.push({ code: 'partial_groups', lineNos: parsed.rows.filter((r) => r.group === null).map((r) => r.lineNo) });
  if (opts.opsMode === 'split') {
    const noGroup = parsed.rows.filter((r) => r.group === null).map((r) => r.lineNo);
    if (noGroup.length) warnings.push({ code: 'split_match_without_group', lineNos: noGroup, detail: '그룹 운영(split)은 모든 경기에 조가 있어야 live 로 바꿀 수 있습니다' });
  }
  if (opts.courtGroups && opts.opsMode === 'split') {
    const cg = new Set(opts.courtGroups.filter((g): g is string => !!g));
    const miss = parsed.rows.filter((r) => r.group !== null && !cg.has(r.group));
    if (miss.length) warnings.push({ code: 'group_not_in_courts', lineNos: miss.map((r) => r.lineNo), detail: '해당 조에 배정된 코트가 없습니다' });
  }
  // 같은 라운드에 같은 선수 2경기(운영 정책 미정 → 경고만)
  const seen = new Map<string, number[]>();
  for (const r of rows) {
    if (r.row.round === null) continue;
    for (const s of r.slots) if (s.player) {
      const k = `${r.row.round}|${s.player.id}`;
      seen.set(k, [...(seen.get(k) ?? []), r.row.lineNo]);
    }
  }
  for (const [k, lineNos] of seen) if (lineNos.length > 1) {
    const p = byId.get(k.split('|')[1]);
    warnings.push({ code: 'player_twice_in_round', lineNos, detail: `${k.split('|')[0]}라운드 · ${p?.displayName ?? ''}` });
  }

  const names = Array.from(new Map(rows.flatMap((r) => r.slots.map((s) => [s.match.key || `#${s.match.input}`, s.match] as const))).values());
  return { rows, blockers, warnings, names, seqMode: opts.seqMode, canSave: blockers.length === 0 };
}

/**
 * 저장용 데이터(replace_draw p_matches). 차단 항목이 있으면 만들지 않는다.
 *   순서 = 붙여넣은 줄 순서. 팀 구성 = 쓰인 그대로.
 */
export function buildDrawPayload(
  v: DrawValidation,
): { ok: true; matches: DrawMatchInput[] } | { ok: false; blockers: DrawValidation['blockers'] } {
  if (!v.canSave) return { ok: false, blockers: v.blockers };
  const matches: DrawMatchInput[] = v.rows.map((r, i) => {
    const id = (team: 1 | 2, index: 0 | 1) => r.slots.find((s) => s.team === team && s.index === index)!.player!.id;
    return {
      round: r.row.round as number,
      seq: v.seqMode === 'line_order' ? i + 1 : (r.row.seq as number),
      group: r.row.group,
      kind: r.kind as FriendshipMatchKind,
      team1: [id(1, 0), id(1, 1)],
      team2: [id(2, 0), id(2, 1)],
    };
  });
  return { ok: true, matches };
}
