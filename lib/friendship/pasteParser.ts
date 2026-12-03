// FRIENDSHIP 교류전 — 대진 붙여넣기 파서. 순수 함수만(DB · React 의존 없음).
//
//   ⚠ 이 파일은 대진을 '결정'하지 않는다. 경기이사가 작성한 순서 · 페어 · 그룹 · 라운드를 읽어 들이기만 한다.
//     · 경기 순서를 바꾸지 않는다(출력 rows 는 입력 줄 순서 그대로).
//     · 페어를 바꾸지 않는다(팀1 = 앞 두 명, 팀2 = 뒤 두 명 — 쓰인 그대로).
//     · 빠진 라운드 · 그룹을 추정하지 않는다(라운드는 options.defaultRound 를 명시했을 때만 채운다).
//     · 읽지 못한 줄은 버리지 않고 unparsed 로 돌려준다.
//   ⚠ 실제 대진표 양식은 미확정 → 형식별 규칙을 작은 함수로 나눠 확장할 수 있게 했다.
//
//   KDK 수동 붙여넣기(app/kdk/page.tsx parseManualPasteMatches)와의 관계 — 형식을 참고해 '교류전 전용'으로 새로 작성(KDK 코드 무수정).
//     같은 점: 'A조' 구역 줄 · 탭/2칸 이상 공백 열 · 'a/b vs c/d' · 끝의 'HH:MM' 시간.
//     다른 점: ① 조 표기가 없으면 KDK 는 A조로 간주하지만 여기서는 그룹 없음(null) — 통합 운영과 구분
//              ② 잘못된 조 표기를 A 로 바꾸지 않고 오류로 돌려줌 ③ 라운드 지원 ④ 번호 없는 줄에 번호를 지어내지 않음.
//
//   지원 형식(한 붙여넣기 안에서 섞여도 됨)
//     구역 줄   : 'A조' · 'B 그룹' · '[A조]' · '1라운드' · 'R2' · 'Round 3' · '2R' · 'A조 1라운드'
//     텍스트 줄 : '1 김철수/이영희 vs 박민수/최지훈 19:00' · 'A조 R1 3. 김,이 : 박,최' · '#4 김 이 대 박 최'
//     표(TSV)   : 탭 · '|' · 2칸 이상 공백으로 나뉜 열. 머리줄(라운드 · 순번 · 조 · 선수…)이 있으면 그 열 이름으로 매핑.
//                머리줄이 없으면 [조] [라운드] [순번] 선수1 선수2 선수3 선수4 [시간] [구분] 순서로 읽는다.
//     카카오톡  : 'PC 복사([이름] [오후 3:12] …)' · '내보내기(2026. 12. 3. 오후 3:12, 이름 : …)' 머리말 제거, 날짜 구분선 무시.
//     구분 표시 : '[대항]' · '클럽대항' · '대항전' → club_battle 힌트 / '[혼합]' · '혼합' → mixed 힌트(확정은 nameMatch 에서).

import type { FriendshipMatchKind } from './types';

export type PasteIssueCode =
  | 'missing_player'            // 선수 4명이 안 됨
  | 'too_many_players'          // 선수 칸이 4명을 넘음
  | 'duplicate_player_in_match' // 한 경기 안 같은 이름
  | 'missing_round'             // 라운드 없음(defaultRound 미지정)
  | 'invalid_round'             // 1~99 정수 아님
  | 'round_conflict'            // 구역 라운드와 줄 라운드가 다름
  | 'invalid_seq'               // 1~9999 정수 아님
  | 'invalid_group'             // 'AB조' · '1조' 등 한 글자 대문자로 못 바꿈
  | 'group_conflict'            // 구역 조와 줄 조가 다름
  | 'kind_conflict';            // 한 줄에 대항 · 혼합 표시가 같이 있음

export interface PasteIssue {
  code: PasteIssueCode;
  detail?: string;
}

export interface ParsedDrawRow {
  /** 1부터 시작하는 원문 줄 번호. */
  lineNo: number;
  raw: string;
  /** 쓰인 라운드(구역 또는 줄). defaultRound 로 채운 경우 roundSource='default'. */
  round: number | null;
  roundSource: 'row' | 'section' | 'default' | null;
  /** 쓰인 경기 번호 그대로(없으면 null — 지어내지 않는다). */
  seq: number | null;
  group: string | null;
  groupSource: 'row' | 'section' | null;
  /** 선수 이름 원문(공백 정리만). 팀1 = [0,1], 팀2 = [2,3]. 빈 칸은 ''. */
  team1: [string, string];
  team2: [string, string];
  kindHint: FriendshipMatchKind | null;
  timeText: string | null;
  format: 'text' | 'table';
  issues: PasteIssue[];
}

export type IgnoredReason = 'blank' | 'section' | 'table_header' | 'kakao_meta' | 'separator';
export interface IgnoredLine {
  lineNo: number;
  raw: string;
  reason: IgnoredReason;
}
export interface UnparsedLine {
  lineNo: number;
  raw: string;
  /** 왜 읽지 못했는지 한 줄. */
  note: string;
}

export interface PasteParseOptions {
  /** 라운드 표기가 전혀 없는 줄에 넣을 라운드. 미지정(기본)이면 missing_round 오류. 화면이 명시적으로 고른 경우만 전달. */
  defaultRound?: number | null;
}

export interface PasteParseResult {
  rows: ParsedDrawRow[];
  ignored: IgnoredLine[];
  unparsed: UnparsedLine[];
  /** 쓰인 번호가 겹치는 경우(행사 전체에서 seq 는 유일해야 함). 저장 시 번호 방식에 따라 차단 여부가 갈린다. */
  duplicateSeqs: Array<{ seq: number; lineNos: number[] }>;
  /** 일부 줄만 조가 있음(통합/그룹 운영 혼동 가능) — 경고. */
  partialGroups: boolean;
}

// ─── 문자 정리 ────────────────────────────────────────────────────────────────
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const ODD_SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

/** 줄 정리: NFC(맥 NFD 한글 대응) · 보이지 않는 문자 제거 · 특수 공백 → 일반 공백 · 양끝 공백 제거. 탭은 유지. */
export function cleanLine(line: string): string {
  return String(line ?? '')
    .normalize('NFC')
    .replace(ZERO_WIDTH, '')
    .replace(ODD_SPACES, ' ')
    .replace(/[ ]+$/g, '')
    .replace(/^[ ]+/g, '');
}

/** 이름 칸 정리 — 앞뒤 공백 제거 · 내부 연속 공백 1칸. (매칭용 정규화는 nameMatch.normalizeName) */
const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim();

// ─── 카카오톡 머리말 ──────────────────────────────────────────────────────────
const KAKAO_PC = /^\[[^\]\n]{1,40}\]\s*\[(?:오전|오후|AM|PM)\s*\d{1,2}:\d{2}\]\s*/i;
const KAKAO_EXPORT = /^\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?\s*(?:오전|오후)\s*\d{1,2}:\d{2},\s*[^:\n]{1,40}?\s:\s/;
const KAKAO_DATE_DIVIDER = /^-{3,}\s*\d{4}년\s*\d{1,2}월\s*\d{1,2}일.*-{3,}$/;
const KAKAO_META = /^(?:\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?\s*(?:오전|오후)\s*\d{1,2}:\d{2}(?::\d{2})?\s*$|저장한 날짜\s*:|.+님과 카카오톡 대화$|.+ 카카오톡 대화$)/;

export function stripKakaoPrefix(line: string): { text: string; kakao: boolean } {
  const pc = KAKAO_PC.exec(line);
  if (pc) return { text: line.slice(pc[0].length).trim(), kakao: true };
  const ex = KAKAO_EXPORT.exec(line);
  if (ex) return { text: line.slice(ex[0].length).trim(), kakao: true };
  return { text: line, kakao: false };
}

// ─── 토큰 판별 ────────────────────────────────────────────────────────────────
const DECOR = /^[\s\[\]【】()（）<>《》「」『』■□●○◆◇▶►▷★☆#*=~:：·.-]+|[\s\[\]【】()（）<>《》「」『』■□●○◆◇▶►▷★☆#*=~:：·.-]+$/g;
const stripDecor = (s: string) => s.replace(DECOR, '').trim();

/** 'A' · 'a조' · 'B 그룹' · 'Group A' · '조 A' → 'A'. 아니면 null. */
export function readGroupToken(token: string): string | null {
  const t = stripDecor(token);
  let m = /^([A-Za-z])\s*(?:조|그룹|group)?$/i.exec(t);
  if (m) return m[1].toUpperCase();
  m = /^(?:조|그룹|group)\s*([A-Za-z])$/i.exec(t);
  return m ? m[1].toUpperCase() : null;
}

/** 그룹처럼 보이지만 한 글자 대문자가 아닌 표기('AB조' · '1조' · '가조') — invalid_group 판정용. */
const looksLikeBadGroup = (token: string) => /^(?:[A-Za-z]{2,}|\d+|[가-힣])\s*(?:조|그룹)$/i.test(stripDecor(token));

/** '1라운드' · '2R' · 'R3' · 'Round 4' · '5회전' → 숫자(범위 검사 전). 아니면 null. */
export function readRoundToken(token: string): number | null {
  const t = stripDecor(token);
  let m = /^(\d{1,3})\s*(?:라운드|회전|R|round)$/i.exec(t);
  if (m) return Number(m[1]);
  m = /^(?:R|round|라운드)\s*(\d{1,3})$/i.exec(t);
  return m ? Number(m[1]) : null;
}

const TIME_RE = /^(?:오전|오후)?\s*\d{1,2}:\d{2}$/;
const KIND_BATTLE = /^(?:클럽\s*대항(?:전)?|대항(?:전)?|club[_\s-]?battle)$/i;
const KIND_MIXED = /^(?:혼합(?:전)?|mixed)$/i;
const readKindToken = (token: string): FriendshipMatchKind | null => {
  const t = stripDecor(token);
  if (KIND_BATTLE.test(t)) return 'club_battle';
  if (KIND_MIXED.test(t)) return 'mixed';
  return null;
};

/** 구역 줄('A조' · '1라운드' · 'A조 1라운드' · '1라운드 - B조')인가. */
export function readSectionLine(line: string): { group: string | null; round: number | null; badGroup: boolean } | null {
  const t = stripDecor(line);
  if (!t || t.length > 30) return null;
  const parts = t.split(/[\s,/·|-]+/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 3) return null;
  let group: string | null = null;
  let round: number | null = null;
  let badGroup = false;
  // 'A 조' · '조 A' · 'Round 1' 처럼 띄어 쓴 경우를 위해 두 토큰 묶음도 본다.
  for (let i = 0; i < parts.length; i += 1) {
    const one = parts[i];
    const two = i + 1 < parts.length ? `${parts[i]} ${parts[i + 1]}` : null;
    const g2 = two ? readGroupToken(two) : null;
    const r2 = two ? readRoundToken(two) : null;
    if (g2 && group === null) { group = g2; i += 1; continue; }
    if (r2 !== null && round === null) { round = r2; i += 1; continue; }
    const g = readGroupToken(one);
    if (g && group === null) { group = g; continue; }
    const r = readRoundToken(one);
    if (r !== null && round === null) { round = r; continue; }
    if (looksLikeBadGroup(one)) { badGroup = true; continue; }
    return null;
  }
  if (group === null && round === null && !badGroup) return null;
  return { group, round, badGroup };
}

// ─── 표 머리줄 ────────────────────────────────────────────────────────────────
type ColRole = 'round' | 'seq' | 'group' | 'player' | 'time' | 'kind' | 'skip';
const HEADER_RULES: Array<[ColRole, RegExp]> = [
  ['round', /^(?:라운드|round|rnd|r|회전)$/i],
  ['seq', /^(?:순번|번호|경기\s*번호|경기|no\.?|#|seq|match)$/i],
  ['group', /^(?:조|그룹|group|grp)$/i],
  ['time', /^(?:시간|시각|time)$/i],
  ['kind', /^(?:구분|종류|유형|kind|type)$/i],
  ['player', /^(?:(?:팀|team)\s*[12AB]?\s*[-_]?\s*(?:선수)?\s*[12]?|선수\s*\d?|player\s*\d?|p\s*\d|[AB]\s*[12])$/i],
  ['skip', /^(?:vs|대|코트|court|비고|메모|note)$/i],
];
function readHeader(cells: string[]): ColRole[] | null {
  const roles = cells.map((c) => {
    const t = stripDecor(c);
    for (const [role, re] of HEADER_RULES) if (re.test(t)) return role;
    return null;
  });
  if (roles.some((r) => r === null)) return null;
  const players = roles.filter((r) => r === 'player').length;
  if (players !== 4) return null;
  if (!roles.some((r) => r === 'seq' || r === 'round' || r === 'group')) return null;
  return roles as ColRole[];
}

// ─── 이름 묶음 → 4명 ──────────────────────────────────────────────────────────
const TEAM_SEP = /\s*[/,，、·&+]\s*/;
const VS_SEP = /\s*\b(?:vs\.?|VS\.?|Vs\.?)\s*|\s+v\s+|\s+대\s+|\s*:\s*|\s+-\s+/;

/** 한 팀 문자열 → 이름들. '김/이' · '김,이' · '김 이'(정확히 두 단어). */
function splitTeam(side: string): string[] {
  const s = side.trim();
  if (!s) return [];
  if (TEAM_SEP.test(s)) return s.split(TEAM_SEP).map(cleanName).filter(Boolean);
  const words = s.split(/\s+/).filter(Boolean);
  return words.length === 2 ? words : [cleanName(s)];
}

function fourFromSides(sides: string[]): { names: string[]; issue?: PasteIssue } {
  if (sides.length === 2) {
    const a = splitTeam(sides[0]);
    const b = splitTeam(sides[1]);
    const issue = a.length > 2 || b.length > 2 ? { code: 'too_many_players' as const, detail: `팀1 ${a.length}명 · 팀2 ${b.length}명` }
      : a.length < 2 || b.length < 2 ? { code: 'missing_player' as const, detail: `팀1 ${a.length}명 · 팀2 ${b.length}명` } : undefined;
    return { names: [a[0] ?? '', a[1] ?? '', b[0] ?? '', b[1] ?? ''], issue };
  }
  return { names: [], issue: { code: 'missing_player', detail: '팀 구분(vs)을 찾지 못했습니다' } };
}

/** 표 칸 이름들 → 4명. 2칸이 각각 '김/이' 이면 팀 칸, 4칸이면 선수 칸. */
function fourFromCells(cells: string[]): { names: string[]; issue?: PasteIssue } {
  const c = cells.map((x) => x.trim()).filter((x) => x && !/^(?:vs\.?|v|대|:)$/i.test(x));
  if (c.length === 2 && c.every((x) => TEAM_SEP.test(x))) return fourFromSides(c);
  if (c.length === 4) return { names: c.map(cleanName) };
  if (c.length > 4) return { names: c.slice(0, 4).map(cleanName), issue: { code: 'too_many_players', detail: `선수 칸 ${c.length}개` } };
  const pad = [...c.map(cleanName), '', '', '', ''].slice(0, 4);
  return { names: pad, issue: { code: 'missing_player', detail: `선수 칸 ${c.length}개` } };
}

// ─── 줄 해석 ──────────────────────────────────────────────────────────────────
interface RowDraft {
  round: number | null;
  seq: number | null;
  seqRaw: string | null;
  group: string | null;
  badGroup: boolean;
  names: string[];
  kinds: FriendshipMatchKind[];
  time: string | null;
  issues: PasteIssue[];
  format: 'text' | 'table';
}

const SEQ_TOKEN = /^(?:#|no\.?\s*)?(\d{1,5})(?:번|경기)?[).:：\-]?$/i;

/** 앞쪽의 조 · 라운드 · 번호 토큰을 순서 무관하게 떼어 낸다(최대 3개). */
function takeLeadingMarkers(tokens: string[], d: RowDraft): number {
  let i = 0;
  while (i < tokens.length && i < 4) {
    const t = tokens[i];
    const g = d.group === null ? readGroupToken(t) : null;
    // 조 토큰 뒤에 경기 내용이 남아 있을 때만 조로 본다(줄 전체가 'A' 뿐인 경우 등 제외).
    if (g && tokens.length - i - 1 >= 2) {
      d.group = g;
      i += 1;
      continue;
    }
    if (looksLikeBadGroup(t)) { d.badGroup = true; i += 1; continue; }
    const r = readRoundToken(t);
    if (r !== null && d.round === null) { d.round = r; i += 1; continue; }
    const s = SEQ_TOKEN.exec(t.replace(/^[\[(]|[\])]$/g, ''));
    if (s && d.seq === null) { d.seq = Number(s[1]); d.seqRaw = s[1]; i += 1; continue; }
    break;
  }
  return i;
}

function takeTrailing(tokens: string[], d: RowDraft): string[] {
  const out = [...tokens];
  while (out.length) {
    const t = out[out.length - 1];
    if (d.time === null && TIME_RE.test(stripDecor(t) || t)) { d.time = stripDecor(t); out.pop(); continue; }
    const k = readKindToken(t);
    if (k) { d.kinds.push(k); out.pop(); continue; }
    break;
  }
  return out;
}

function parseTableCells(cells: string[], header: ColRole[] | null): RowDraft {
  const d: RowDraft = { round: null, seq: null, seqRaw: null, group: null, badGroup: false, names: [], kinds: [], time: null, issues: [], format: 'table' };
  if (header && header.length === cells.length) {
    const players: string[] = [];
    cells.forEach((c, idx) => {
      const role = header[idx];
      const v = c.trim();
      if (role === 'player') players.push(v);
      else if (role === 'round' && v) {
        const r = readRoundToken(v) ?? (/^\d{1,3}$/.test(v) ? Number(v) : NaN);
        if (Number.isNaN(r)) d.issues.push({ code: 'invalid_round', detail: v }); else d.round = r;
      } else if (role === 'seq' && v) {
        const s = SEQ_TOKEN.exec(v);
        if (s) { d.seq = Number(s[1]); d.seqRaw = s[1]; } else d.issues.push({ code: 'invalid_seq', detail: v });
      } else if (role === 'group' && v) {
        const g = readGroupToken(v);
        if (g) d.group = g; else d.badGroup = true;
      } else if (role === 'time' && v) d.time = v;
      else if (role === 'kind' && v) {
        const k = readKindToken(v);
        if (k) d.kinds.push(k);
      }
    });
    const f = fourFromCells(players);
    d.names = f.names;
    if (f.issue) d.issues.push(f.issue);
    return d;
  }
  const lead = takeLeadingMarkersTable(cells, d);
  const rest = takeTrailing(cells.slice(lead), d);
  const f = fourFromCells(rest);
  d.names = f.names;
  if (f.issue) d.issues.push(f.issue);
  return d;
}

/** 표(머리줄 없음): 앞 칸들 중 조 · 라운드 · 숫자. 숫자 칸이 2개면 [라운드, 순번], 1개면 순번. */
function takeLeadingMarkersTable(cells: string[], d: RowDraft): number {
  let i = 0;
  const nums: string[] = [];
  while (i < cells.length && i < 4) {
    const v = cells[i].trim();
    const g = readGroupToken(v);
    if (g && d.group === null) { d.group = g; i += 1; continue; }
    if (looksLikeBadGroup(v)) { d.badGroup = true; i += 1; continue; }
    const r = readRoundToken(v);
    if (r !== null && d.round === null) { d.round = r; i += 1; continue; }
    const s = SEQ_TOKEN.exec(v);
    if (s && nums.length < 2) { nums.push(s[1]); i += 1; continue; }
    break;
  }
  if (nums.length === 2 && d.round === null) {
    d.round = Number(nums[0]);
    d.seq = Number(nums[1]);
    d.seqRaw = nums[1];
  } else if (nums.length >= 1) {
    d.seq = Number(nums[nums.length - 1]);
    d.seqRaw = nums[nums.length - 1];
    if (nums.length === 2) d.issues.push({ code: 'invalid_seq', detail: `숫자 칸이 너무 많습니다(${nums.join(', ')})` });
  }
  return i;
}

function parseTextLine(text: string): RowDraft | null {
  const d: RowDraft = { round: null, seq: null, seqRaw: null, group: null, badGroup: false, names: [], kinds: [], time: null, issues: [], format: 'text' };
  // 괄호 속 구분 표시('[대항]') · 시간은 위치와 무관하게 먼저 뗀다.
  let body = text.replace(/[\[(（【]\s*([^\])）】]{1,10})\s*[\])）】]/g, (all, inner: string) => {
    const k = readKindToken(inner);
    if (k) { d.kinds.push(k); return ' '; }
    const g = readGroupToken(inner);
    if (g && d.group === null) { d.group = g; return ' '; }
    const r = readRoundToken(inner);
    if (r !== null && d.round === null) { d.round = r; return ' '; }
    return all;
  });
  const tm = /(?:^|\s)((?:오전|오후)?\s*\d{1,2}:\d{2})\s*$/.exec(body);
  if (tm) { d.time = tm[1].trim(); body = body.slice(0, tm.index); }
  const tokens = body.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  // '1.김철수/…' 처럼 번호와 이름이 붙은 경우 분리
  const glued = /^(\d{1,4})[).:]([^\s].*)$/.exec(tokens[0]);
  if (glued) tokens.splice(0, 1, `${glued[1]}.`, glued[2]);
  const lead = takeLeadingMarkers(tokens, d);
  const rest = takeTrailing(tokens.slice(lead), d);
  const restText = rest.join(' ');
  if (!restText) return null;
  const sides = restText.split(VS_SEP).map((s) => s.trim()).filter((s) => s.length > 0);
  if (sides.length >= 2) {
    if (sides.length > 2) {
      d.names = ['', '', '', ''];
      d.issues.push({ code: 'too_many_players', detail: `팀 구분이 ${sides.length - 1}번 나옵니다` });
      return d;
    }
    const f = fourFromSides(sides);
    d.names = f.names;
    if (f.issue) d.issues.push(f.issue);
    return d;
  }
  // vs 가 없으면: 이름 4개가 공백/구분자로 나열된 경우만(앞 2명 = 팀1). 그 밖은 해석 불가.
  const flat = restText.split(/\s*[/,，、·&+]\s*|\s+/).map(cleanName).filter(Boolean);
  if (flat.length === 4) { d.names = flat; return d; }
  return null;
}

/** 표 줄인가: 탭 또는 '|' 가 있거나, 2칸 이상 공백으로 나뉜 칸이 5개 이상. */
function splitTableCells(line: string): string[] | null {
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
  if (line.includes('|')) return line.split('|').map((c) => c.trim()).filter((c, i, a) => !(c === '' && (i === 0 || i === a.length - 1)));
  const parts = line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
  return parts.length >= 5 ? parts : null;
}

/** 대진 붙여넣기 → 미리보기 행. 입력 줄 순서를 그대로 지킨다. */
export function parseDrawPaste(input: string, options: PasteParseOptions = {}): PasteParseResult {
  const rows: ParsedDrawRow[] = [];
  const ignored: IgnoredLine[] = [];
  const unparsed: UnparsedLine[] = [];
  let sectionGroup: string | null = null;
  let sectionRound: number | null = null;
  let header: ColRole[] | null = null;

  const lines = String(input ?? '').split(/\r\n|\r|\n/);
  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const cleaned = cleanLine(rawLine);
    if (!cleaned.trim()) {
      ignored.push({ lineNo, raw: rawLine, reason: 'blank' });
      return;
    }
    if (KAKAO_DATE_DIVIDER.test(cleaned.trim()) || KAKAO_META.test(cleaned.trim())) {
      ignored.push({ lineNo, raw: rawLine, reason: 'kakao_meta' });
      return;
    }
    const { text } = stripKakaoPrefix(cleaned.trim());
    if (!text) {
      ignored.push({ lineNo, raw: rawLine, reason: 'kakao_meta' });
      return;
    }
    if (/^[-=_~─━·.*\s]{3,}$/.test(text)) {
      ignored.push({ lineNo, raw: rawLine, reason: 'separator' });
      return;
    }
    const section = readSectionLine(text);
    if (section) {
      if (section.badGroup) {
        unparsed.push({ lineNo, raw: rawLine, note: '조 표기는 영문 대문자 한 글자(A · B …)여야 합니다' });
        return;
      }
      if (section.group !== null) sectionGroup = section.group;
      if (section.round !== null) sectionRound = section.round;
      ignored.push({ lineNo, raw: rawLine, reason: 'section' });
      return;
    }

    const cells = splitTableCells(cleaned);
    let draft: RowDraft | null = null;
    if (cells) {
      const h = readHeader(cells);
      if (h) {
        header = h;
        ignored.push({ lineNo, raw: rawLine, reason: 'table_header' });
        return;
      }
      draft = parseTableCells(cells, header);
    } else {
      draft = parseTextLine(text);
    }
    if (!draft || draft.names.every((n) => !n)) {
      unparsed.push({ lineNo, raw: rawLine, note: '경기 줄 형식(번호 · 선수 4명 · vs)으로 읽을 수 없습니다' });
      return;
    }

    const issues = [...draft.issues];
    // 그룹
    let group: string | null = null;
    let groupSource: ParsedDrawRow['groupSource'] = null;
    if (draft.badGroup) issues.push({ code: 'invalid_group' });
    if (draft.group !== null) {
      group = draft.group;
      groupSource = 'row';
      if (sectionGroup !== null && sectionGroup !== draft.group) {
        issues.push({ code: 'group_conflict', detail: `구역 ${sectionGroup}조 · 줄 ${draft.group}조` });
      }
    } else if (sectionGroup !== null) {
      group = sectionGroup;
      groupSource = 'section';
    }
    // 라운드
    let round: number | null = null;
    let roundSource: ParsedDrawRow['roundSource'] = null;
    if (draft.round !== null) {
      round = draft.round;
      roundSource = 'row';
      if (sectionRound !== null && sectionRound !== draft.round) {
        issues.push({ code: 'round_conflict', detail: `구역 ${sectionRound}라운드 · 줄 ${draft.round}라운드` });
      }
    } else if (sectionRound !== null) {
      round = sectionRound;
      roundSource = 'section';
    } else if (options.defaultRound !== undefined && options.defaultRound !== null) {
      round = options.defaultRound;
      roundSource = 'default';
    }
    if (round === null) issues.push({ code: 'missing_round' });
    else if (!Number.isInteger(round) || round < 1 || round > 99) issues.push({ code: 'invalid_round', detail: String(round) });
    // 번호
    if (draft.seq !== null && (!Number.isInteger(draft.seq) || draft.seq < 1 || draft.seq > 9999)) {
      issues.push({ code: 'invalid_seq', detail: String(draft.seq) });
    }
    // 구분
    const kinds = Array.from(new Set(draft.kinds));
    if (kinds.length > 1) issues.push({ code: 'kind_conflict' });
    // 선수 중복(이름 기준 — 공백 · 대소문자 무시)
    const keys = draft.names.map((n) => n.replace(/\s+/g, '').toLowerCase()).filter(Boolean);
    if (new Set(keys).size !== keys.length) issues.push({ code: 'duplicate_player_in_match' });

    rows.push({
      lineNo,
      raw: rawLine,
      round,
      roundSource,
      seq: draft.seq,
      group,
      groupSource,
      team1: [draft.names[0] ?? '', draft.names[1] ?? ''],
      team2: [draft.names[2] ?? '', draft.names[3] ?? ''],
      kindHint: kinds.length === 1 ? kinds[0] : null,
      timeText: draft.time,
      format: draft.format,
      issues,
    });
  });

  const bySeq = new Map<number, number[]>();
  for (const r of rows) if (r.seq !== null) bySeq.set(r.seq, [...(bySeq.get(r.seq) ?? []), r.lineNo]);
  const duplicateSeqs = Array.from(bySeq.entries()).filter(([, l]) => l.length > 1).map(([seq, lineNos]) => ({ seq, lineNos }));
  const grouped = rows.filter((r) => r.group !== null).length;
  return { rows, ignored, unparsed, duplicateSeqs, partialGroups: grouped > 0 && grouped < rows.length };
}
