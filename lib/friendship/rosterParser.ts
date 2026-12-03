// FRIENDSHIP 교류전 — 선수 명단 붙여넣기(한 줄에 1명) 해석 · 검증. 순수 함수만.
//
//   형식(Claude Design D4-03b): `이름 [★|★★] [A|B|A조]`  예) `황보예준 ★★ A` · `이지우 B` · `박서윤`
//   ⚠ 자동 보정 금지: 비슷한 이름을 합치거나 번호를 붙이지 않는다 · 별 3개 이상은 오류 · 빈 이름은 오류.
//   ⚠ 이름 비교 키 = 서버 normalized_name 과 같은 규칙(nameMatch.normalizeName: NFC · 공백 제거 · 소문자).
//   ⚠ 줄 정리(보이지 않는 문자 · 특수 공백 · NFC)와 조 표기 판독은 F2 pasteParser 를 그대로 쓴다.

import type { FriendshipStarLevel } from './types';
import { cleanLine, readGroupToken } from './pasteParser';
import { normalizeName } from './nameMatch';

export type RosterIssueCode =
  | 'empty_name'
  | 'invalid_stars'
  | 'invalid_group'
  | 'name_too_long'
  | 'duplicate_in_batch'
  | 'duplicate_existing';

export interface RosterLine {
  lineNo: number;
  raw: string;
  name: string;
  key: string;
  stars: FriendshipStarLevel;
  group: string | null;
  issues: Array<{ code: RosterIssueCode; detail?: string }>;
}
export interface RosterParseResult {
  lines: RosterLine[];
  /** 빈 줄 등 무시한 줄 수. */
  ignored: number;
  okCount: number;
  errorCount: number;
}
export interface ExistingPlayerRef { displayName: string; normalizedName?: string | null; clubCode?: string | null }

const STAR_TOKEN = /^[★☆]+$/;
const STAR_TAIL = /([★☆]+)$/;
const BAD_GROUP = /^(?:[A-Za-z]{2,}|\d+|[가-힣])\s*(?:조|그룹)$/;
/** 서버 display_name 길이 제한(1~30). */
export const ROSTER_NAME_MAX = 30;

export const ROSTER_ISSUE_TEXT: Readonly<Record<RosterIssueCode, string>> = {
  empty_name: '이름 없음',
  invalid_stars: '등급 오류 — ★ 또는 ★★만',
  invalid_group: '그룹 오류 — A~Z 한 글자',
  name_too_long: '이름이 30자를 넘습니다',
  duplicate_in_batch: '명단 안에 같은 이름(공백 · 대소문자 무시)',
  duplicate_existing: '이미 등록된 이름 — 표시 이름을 구분해 주세요',
};

/** 한 줄 해석. 이름이 비면 empty_name. */
export function parseRosterLine(raw: string, lineNo: number): RosterLine | null {
  const line = cleanLine(raw);
  if (!line) return null;
  const tokens = line.split(/\s+/).filter(Boolean);
  const issues: RosterLine['issues'] = [];
  let stars: FriendshipStarLevel = 0;
  let group: string | null = null;
  let starSeen = false;
  let groupSeen = false;
  // 뒤에서부터 그룹 · 별 토큰을 떼어 낸다(순서 무관: '★ A' · 'A ★'). 이름 안의 공백은 유지('황보 예준').
  for (let guard = 0; guard < 3 && tokens.length; guard += 1) {
    const last = tokens[tokens.length - 1];
    if (!groupSeen && readGroupToken(last) && tokens.length > 1) {
      group = readGroupToken(last);
      groupSeen = true;
      tokens.pop();
      continue;
    }
    if (!groupSeen && BAD_GROUP.test(last) && tokens.length > 1) {
      issues.push({ code: 'invalid_group', detail: last });
      groupSeen = true;
      tokens.pop();
      continue;
    }
    if (!starSeen && STAR_TOKEN.test(last)) {
      const n = Array.from(last).length;
      if (n > 2 || /☆/.test(last)) issues.push({ code: 'invalid_stars', detail: last });
      else stars = n as FriendshipStarLevel;
      starSeen = true;
      tokens.pop();
      continue;
    }
    break;
  }
  // 이름에 붙은 별('황보예준★★')
  if (!starSeen && tokens.length) {
    const m = STAR_TAIL.exec(tokens[tokens.length - 1]);
    if (m) {
      const n = Array.from(m[1]).length;
      if (n > 2 || /☆/.test(m[1])) issues.push({ code: 'invalid_stars', detail: m[1] });
      else stars = n as FriendshipStarLevel;
      tokens[tokens.length - 1] = tokens[tokens.length - 1].slice(0, -m[1].length);
      if (!tokens[tokens.length - 1]) tokens.pop();
    }
  }
  const name = tokens.join(' ').trim();
  if (!name) issues.push({ code: 'empty_name' });
  else if (name.length > ROSTER_NAME_MAX) issues.push({ code: 'name_too_long' });
  return { lineNo, raw, name, key: name ? normalizeName(name) : '', stars, group, issues };
}

/**
 * 여러 줄 해석 + 중복 검사.
 *   existing: 이 행사에 이미 등록된 선수(활성 · 비활성 모두 — 서버 유일성은 비활성도 포함).
 */
export function parseRosterPaste(input: string, existing: readonly ExistingPlayerRef[] = []): RosterParseResult {
  const rawLines = String(input ?? '').split(/\r\n|\n|\r/);
  const lines: RosterLine[] = [];
  let ignored = 0;
  rawLines.forEach((raw, i) => {
    const r = parseRosterLine(raw, i + 1);
    if (!r) { ignored += 1; return; }
    lines.push(r);
  });
  const existingKeys = new Map<string, ExistingPlayerRef>();
  for (const p of existing) existingKeys.set(p.normalizedName || normalizeName(p.displayName), p);
  const firstByKey = new Map<string, number>();
  for (const l of lines) {
    if (!l.key) continue;
    const first = firstByKey.get(l.key);
    if (first !== undefined) l.issues.push({ code: 'duplicate_in_batch', detail: `${first}번 줄과 같은 이름` });
    else firstByKey.set(l.key, l.lineNo);
    const ex = existingKeys.get(l.key);
    if (ex) l.issues.push({ code: 'duplicate_existing', detail: `${ex.clubCode ? `${ex.clubCode} ` : ''}${ex.displayName}` });
  }
  const errorCount = lines.filter((l) => l.issues.length).length;
  return { lines, ignored, okCount: lines.length - errorCount, errorCount };
}
