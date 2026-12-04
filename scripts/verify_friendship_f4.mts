/**
 * FRIENDSHIP F4 — 경기 운영 화면 규칙 검증(DB 미접속 · 순수 함수 + 소스 검사).
 *
 *   실행: node scripts/verify_friendship_f4.mts
 *
 *   A. 가능 작업(operateCaps) — 서버 friendship_can_score / can_manage / status_allows 와 같은 표
 *   B. 보드(코트 · 대기열) — 실제 코트 번호 · split 그룹 코트 · 사용 중 코트 · 경기 중 선수 · 비활성 · 규칙 미정 · 결과 표시
 *   C. 점수 +/− · 사전 확인(행사 설정 승리 점수 · 동점) · 임시 보관 키
 *   D. 창을 연 뒤 다른 운영자 변경(version) · 응답 유실 뒤 반영 판정(intentOutcome)
 *   E. 당일 대진 변경 사전 확인(서버 save_waiting_match 와 같은 규칙)
 *   F. 종료 준비 · 종료 취소 조건 · 순위 요약
 *   G. 실시간(debounce · 재구독 backoff) · 화면 코드 규칙(직접 테이블 · rpc · KDK 테이블 · 6점 하드코딩 · 자동 재전송 없음)
 *   H. 독립성 — KDK · OPEN · Archive · Finance 파일 무변경(git) · 공용 파일 변경 범위
 */
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

register('./ts-resolve-hook.mjs', import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

const load = (p: string): Promise<any> => import(p);
const OM = await load('../lib/friendship/operateModel.ts');

let passed = 0;
const failures: string[] = [];
let section = '';
const S = (n: string) => { section = n; };
const check = (name: string, cond: boolean, info: unknown = '') => {
  if (cond) passed += 1;
  else failures.push(`[${section}] ${name}${info === '' ? '' : `  — ${typeof info === 'string' ? info : JSON.stringify(info)}`.slice(0, 400)}`);
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ─── fixture 생성기(테스트 전용 · 화면 코드에서 import 하지 않음) ─────────────────
const id = (p: string, n: number) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`.slice(-36);
type Over = Record<string, any>;
function payload(o: { status?: string; split?: boolean; win?: number | null; tie?: string | null; role?: 'admin' | 'scorer'; full?: boolean; courts?: Array<[number, string | null, boolean?]>; matches?: Over[]; inactive?: number[] } = {}) {
  const clubs = [{ id: 'c-ty', code: 'TEYEON' }, { id: 'c-mz', code: 'MINAMZ' }];
  const players = Array.from({ length: 40 }, (_, i) => ({
    id: id('a', i + 1), event_id: 'ev', club_id: i % 2 ? 'c-mz' : 'c-ty', display_name: i === 0 ? '남궁민수아라비안나이트' : `선수${i + 1}`,
    normalized_name: `p${i + 1}`, member_id: null, star_level: (i % 3) as 0 | 1 | 2, group_label: o.split === false ? null : (i < 20 ? 'A' : 'B'),
    active: !(o.inactive ?? []).includes(i + 1), created_at: '', updated_at: '',
  }));
  const courts = (o.courts ?? [[1, 'A'], [3, 'A'], [5, 'A'], [7, 'B'], [8, 'B'], [11, 'B']]).map(([n, g, a]) => ({ event_id: 'ev', court_no: n, group_label: g, active: a !== false, updated_at: '' }));
  const P = (n: number) => id('a', n);
  const matches = (o.matches ?? []).map((m, k) => ({
    id: m.id ?? id('b', k + 1), event_id: 'ev', round: m.round ?? 1, seq: m.seq ?? k + 1, group_label: m.group ?? null, kind: m.kind ?? 'mixed',
    status: m.status ?? 'waiting', court_no: m.court ?? null, t1p1: P(m.p[0]), t1p2: P(m.p[1]), t2p1: P(m.p[2]), t2p2: P(m.p[3]),
    score1: m.s1 ?? null, score2: m.s2 ?? null, started_at: m.startedAt ?? null, completed_at: m.completedAt ?? null,
    version: m.version ?? 1, updated_by: null, created_at: '', updated_at: '',
  }));
  return {
    event: { id: 'ev', slug: 'fm', title: 'T', status: o.status ?? 'live', event_date: null, starts_at: null, venue: null,
      ops_mode: o.split === false ? 'unified' : 'split', win_score: o.win === undefined ? 6 : o.win, tie_policy: o.tie === undefined ? 'reject' : o.tie,
      club_score_rule: null, club_score_public: false, rules_text: null, banner_enabled: false, banner_text: null, banner_starts_at: null, banner_ends_at: null,
      version: 3, created_at: '', updated_at: '' },
    my_role: o.role ?? 'admin', is_full_admin: o.full ?? false, staff_role: null,
    clubs, courts, players, matches,
    ranking_all: [{ player_id: P(1), display_name: '남궁민수아라비안나이트', club_code: 'TEYEON', star_level: 0, group_label: 'A', games: 1, wins: 1, losses: 0, points_for: 6, points_against: 3, diff: 3, rank: 1 },
      { player_id: P(21), display_name: '선수21', club_code: 'TEYEON', star_level: 2, group_label: 'B', games: 1, wins: 1, losses: 0, points_for: 6, points_against: 2, diff: 4, rank: 2 }],
    ranking_groups: { B: [{ player_id: P(21), display_name: '선수21', club_code: 'TEYEON', star_level: 2, group_label: 'B', games: 1, wins: 1, losses: 0, points_for: 6, points_against: 2, diff: 4, rank: 1 }] },
    club_scores: [], tick: 1,
  } as any;
}
const P = (n: number) => id('a', n);

// ═══ A ═══
S('A. 가능 작업');
{
  const c = OM.operateCaps(payload({ role: 'scorer' }));
  check('scorer · live → 경기 시작 · 결과 입력 가능', c.play === true);
  check('scorer → 정정 · 취소 · 대진 변경 · 종료 불가', !c.amend && !c.cancel && !c.editWaiting && !c.finish && !c.reopen && !c.archive);
  const a = OM.operateCaps(payload({ role: 'admin' }));
  check('행사 admin · live → 정정 · 취소 · 대진 변경 · 종료', a.play && a.amend && a.cancel && a.editWaiting && a.finish && !a.reopen);
  check('행사 admin → 보존 불가(전체 관리자만)', !a.archive && !a.unarchive);
  const f = OM.operateCaps(payload({ role: 'admin', status: 'finished' }));
  check('finished → 경기 조작 불가 · 정정 · 복원 가능 · 대진 추가 불가', !f.play && f.amend && f.cancel && !f.editWaiting && f.reopen && !f.finish);
  const fa = OM.operateCaps(payload({ role: 'admin', status: 'finished', full: true }));
  check('전체 관리자 · finished → 보존 가능', fa.archive && !fa.unarchive);
  const ar = OM.operateCaps(payload({ role: 'admin', status: 'archived', full: true }));
  check('archived → 정정 · 취소 · 조작 불가 · 보존 해제(전체 관리자)', !ar.amend && !ar.cancel && !ar.play && ar.unarchive);
  const ar2 = OM.operateCaps(payload({ role: 'admin', status: 'archived' }));
  check('archived · 행사 admin → 보존 해제 불가', !ar2.unarchive);
  const dr = OM.operateCaps(payload({ role: 'admin', status: 'draw' }));
  check('draw → 시작 불가 · 대진 변경 · 취소 가능', !dr.play && dr.editWaiting && dr.cancel);
  for (const [st, op, exp] of [['draft', 'setup', true], ['live', 'setup', true], ['finished', 'setup', false], ['live', 'draw', false], ['draw', 'amend', true], ['archived', 'amend', false], ['live', 'play', true], ['finished', 'play', false]] as const) {
    check(`statusAllows(${st}, ${op}) = ${exp} (SQL friendship_status_allows)`, OM.statusAllows(st, op) === exp);
  }
}

// ═══ B ═══
S('B. 보드');
{
  const p = payload({
    matches: [
      { seq: 1, group: 'A', status: 'playing', court: 1, p: [1, 2, 3, 4], startedAt: '2026-12-13T01:00:00Z' },
      { seq: 2, group: 'A', status: 'complete', court: 3, p: [5, 6, 7, 8], s1: 6, s2: 3, completedAt: '2026-12-13T01:20:00Z' },
      { seq: 3, group: 'A', status: 'waiting', p: [9, 10, 11, 12] },
      { seq: 4, group: 'A', status: 'waiting', p: [1, 13, 14, 15] },          // 선수1 경기 중
      { seq: 5, group: 'B', status: 'waiting', p: [21, 22, 23, 24] },
      { seq: 6, group: 'B', status: 'waiting', p: [25, 26, 27, 30] },
      { seq: 7, group: 'A', status: 'cancelled', p: [16, 17, 18, 19] },
      { seq: 8, round: 2, group: 'A', status: 'waiting', p: [16, 17, 18, 19] },
    ],
  });
  const b = OM.buildOperateBoard(p);
  check('코트 = 실제 번호 1·3·5·7·8·11(배열 순서 번호 아님)', eq(b.courts.map((c: any) => c.courtNo), [1, 3, 5, 7, 8, 11]));
  check('코트 1 = 진행(seq 1)', b.courts[0].state === 'live' && b.courts[0].match.seq === 1);
  check('코트 3 = 종료 결과(seq 2 · 다음 경기 시작 전까지)', b.courts[1].state === 'result' && b.courts[1].match.seq === 2);
  check('코트 5 = 빈 코트', b.courts[2].state === 'empty');
  check('대기열 = 대진 순서(round, seq)', eq(b.queue.map((q: any) => q.match.seq), [3, 4, 5, 6, 8]));
  const q4 = b.queue.find((q: any) => q.match.seq === 4);
  check('경기 중 선수 포함 → player_busy + 이름', q4.block === 'player_busy' && q4.busyNames[0] === '남궁민수아라비안나이트');
  const q3 = b.queue.find((q: any) => q.match.seq === 3);
  check('A조 경기 → A조 빈 코트만(3 · 5)', q3.startable && eq(q3.freeCourts, [3, 5]));
  const q5 = b.queue.find((q: any) => q.match.seq === 5);
  check('B조 경기 → B조 빈 코트만(7 · 8 · 11)', eq(q5.freeCourts, [7, 8, 11]));
  check('빈 코트 다음 경기 = 그 코트 그룹 · 시작 가능한 첫 경기', b.courts[1].next.seq === 3 && b.courts[3].next.seq === 5);
  check('취소 경기는 대기열 · 진행률에서 제외', !b.queue.some((q: any) => q.match.seq === 7) && b.counts.total === 7 && b.counts.cancelled === 1);
  check('집계: 진행 1 · 완료 1 · 대기 5 · 빈 코트 5 · 시작 가능 4', b.counts.playing === 1 && b.counts.complete === 1 && b.counts.waiting === 5 && b.counts.freeCourts === 5 && b.counts.startable === 4, b.counts);
  check('그룹 목록 A · B(split)', eq(b.groups, ['A', 'B']));
  const bA = OM.buildOperateBoard(p, { group: 'A' });
  check('그룹 필터 A → A조 코트(1·3·5) · A조 대기열만', eq(bA.courts.map((c: any) => c.courtNo), [1, 3, 5]) && bA.queue.every((q: any) => q.match.group_label === 'A'));
  check('그룹 필터는 시작 판정을 바꾸지 않음(전체 집계 유지)', bA.counts.startable === 4);
  // A조 코트가 모두 차면 no_free_court
  const full = payload({ matches: [
    { seq: 1, group: 'A', status: 'playing', court: 1, p: [1, 2, 3, 4] }, { seq: 2, group: 'A', status: 'playing', court: 3, p: [5, 6, 7, 8] },
    { seq: 3, group: 'A', status: 'playing', court: 5, p: [9, 10, 11, 12] }, { seq: 4, group: 'A', status: 'waiting', p: [13, 14, 15, 16] },
    { seq: 5, group: 'B', status: 'waiting', p: [21, 22, 23, 24] }] });
  const bf = OM.buildOperateBoard(full);
  check('A조 코트 다 참 → A조 경기 no_free_court · B조는 시작 가능', bf.queue[0].block === 'no_free_court' && bf.queue[1].startable);
  // 통합 운영: 그룹 무관 전체 코트
  const uni = payload({ split: false, courts: [[2, null], [4, null], [6, null]], matches: [{ seq: 1, status: 'playing', court: 2, p: [1, 2, 3, 4] }, { seq: 2, status: 'waiting', p: [5, 6, 7, 8] }] });
  const bu = OM.buildOperateBoard(uni);
  check('통합 운영 → 빈 코트 전체(4 · 6) · 그룹 필터 없음', eq(bu.queue[0].freeCourts, [4, 6]) && bu.groups.length === 0);
  // 비활성 · 규칙 미정 · 진행 전 · 그룹 코트 없음 · 비활성 코트
  const ina = OM.buildOperateBoard(payload({ inactive: [9], matches: [{ seq: 1, group: 'A', p: [9, 10, 11, 12] }] }));
  check('비활성 선수 → inactive_player', ina.queue[0].block === 'inactive_player');
  const nr = OM.buildOperateBoard(payload({ win: null, matches: [{ seq: 1, group: 'A', p: [9, 10, 11, 12] }] }));
  check('규칙 미정 → rules_not_set', nr.queue[0].block === 'rules_not_set');
  const nl = OM.buildOperateBoard(payload({ status: 'draw', matches: [{ seq: 1, group: 'A', p: [9, 10, 11, 12] }] }));
  check('진행 전 → not_live', nl.queue[0].block === 'not_live' && nl.counts.startable === 0);
  const ng = OM.buildOperateBoard(payload({ courts: [[1, 'A']], matches: [{ seq: 1, group: 'B', p: [21, 22, 23, 24] }] }));
  check('그룹 코트 없음 → group_has_no_court', ng.queue[0].block === 'group_has_no_court');
  const off = OM.buildOperateBoard(payload({ courts: [[1, 'A'], [3, 'A', false]], matches: [{ seq: 1, group: 'A', p: [1, 2, 3, 4] }] }));
  check('비활성 코트는 보드 · 배정 후보에서 제외', eq(off.courts.map((c: any) => c.courtNo), [1]) && eq(off.queue[0].freeCourts, [1]));
  check('경과 분', OM.elapsedMinutes('2026-12-13T01:00:00Z', Date.parse('2026-12-13T01:12:30Z')) === 12 && OM.elapsedMinutes(null, Date.now()) === 0 && OM.elapsedMinutes('2030-01-01T00:00:00Z', Date.parse('2026-01-01')) === 0);
  // 긴 대진(40명 · 여러 라운드)에서도 순서 보존
  const many = Array.from({ length: 30 }, (_, k) => ({ seq: 30 - k, round: 3 - Math.floor(k / 10), group: 'A', p: [1 + (k % 5) * 4, 2 + (k % 5) * 4, 3 + (k % 5) * 4, 4 + (k % 5) * 4] }));
  const bm = OM.buildOperateBoard(payload({ matches: many }));
  const order = bm.queue.map((q: any) => [q.match.round, q.match.seq]);
  check('여러 라운드 30경기 → round, seq 오름차순', order.every((x: any, i: number) => i === 0 || (order[i - 1][0] < x[0] || (order[i - 1][0] === x[0] && order[i - 1][1] < x[1]))));
}

// ═══ C ═══
S('C. 점수');
{
  check('+/− 0 아래 · 99 위 차단', OM.bumpScore(0, -1) === 0 && OM.bumpScore(99, 1) === 99 && OM.bumpScore(5, 1) === 6 && OM.bumpScore(5, -1) === 4);
  check('+/− 소수 · NaN 방어', OM.bumpScore(Number.NaN, 1) === 1 && OM.bumpScore(2.7, 1) === 3);
  const r6 = { winScore: 6, tiePolicy: 'reject' };
  const ok = OM.scorePreview(6, 3, r6);
  check('6:3 (승리 점수 6) → 저장 가능 · 1팀 승리', ok.canSave && ok.winner === 1 && ok.warn === null);
  const wm = OM.scorePreview(7, 3, r6);
  check('7:3 → win_score_mismatch 경고(6점)', !wm.canSave && /6점/.test(wm.warn ?? ''));
  const tie = OM.scorePreview(5, 5, r6);
  check('동점(동점 불가) → 저장 불가 · 경고', !tie.canSave && tie.winner === 'tie' && /동점/.test(tie.warn ?? ''));
  const tieEx = OM.scorePreview(5, 5, { winScore: 6, tiePolicy: 'exclude' });
  check('동점(집계 제외 정책) → 저장 가능', tieEx.canSave && tieEx.winner === 'tie');
  check('0:0 → 저장 불가 · 경고 없음(시작 상태)', !OM.scorePreview(0, 0, r6).canSave && OM.scorePreview(0, 0, r6).warn === null);
  const r4 = OM.scorePreview(4, 2, { winScore: 4, tiePolicy: 'reject' });
  check('승리 점수 4 행사 → 4:2 저장 가능(6점 하드코딩 아님)', r4.canSave);
  check('승리 점수 4 행사 → 6:2 거부', !OM.scorePreview(6, 2, { winScore: 4, tiePolicy: 'reject' }).canSave);
  const nr = OM.scorePreview(6, 3, { winScore: null, tiePolicy: null });
  check('규칙 미정 → 저장 불가 · 안내', !nr.canSave && /정해지지/.test(nr.warn ?? ''));
  check('임시 보관 키 = 경기 id + version + 모드', OM.scoreBufferKey('m1', 4, 'complete') === 'teyeon.friendship.score.v1:complete:m1:4' && OM.scoreBufferKey('m1', 5, 'complete') !== OM.scoreBufferKey('m1', 4, 'complete'));
  check('임시 보관 해석: 정상 · 범위 밖 · 깨진 값', eq(OM.parseScoreBuffer('{"s1":6,"s2":3}'), { s1: 6, s2: 3 }) && OM.parseScoreBuffer('{"s1":-1,"s2":3}') === null && OM.parseScoreBuffer('{x') === null && OM.parseScoreBuffer(null) === null && OM.parseScoreBuffer('{"s1":100,"s2":3}') === null);
  check('정정 승패 바뀜 판정', OM.amendFlipsWinner(6, 3, 3, 6) && !OM.amendFlipsWinner(6, 3, 6, 4) && !OM.amendFlipsWinner(null, null, 6, 1));
}

// ═══ D ═══
S('D. 동시 조작 · 응답 유실');
{
  const base = { id: 'm1', version: 3 };
  const mk = (o: Over) => ({ id: 'm1', version: 3, status: 'waiting', court_no: null, score1: null, score2: null, round: 1, seq: 1, t1p1: P(1), t1p2: P(2), t2p1: P(3), t2p2: P(4), ...o });
  check('version 같음 → same', OM.matchDrift(base, [mk({})]) === 'same');
  check('version 바뀜 → changed(다른 운영자)', OM.matchDrift(base, [mk({ version: 4 })]) === 'changed');
  check('경기 사라짐 → gone', OM.matchDrift(base, []) === 'gone');
  const st = { kind: 'start', matchId: 'm1', baseVersion: 3, courtNo: 5 };
  check('시작: 응답 유실 후 playing · 코트 5 · v4 → applied', OM.intentOutcome(st, [mk({ version: 4, status: 'playing', court_no: 5 })]) === 'applied');
  check('시작: 그대로 v3 → not_applied', OM.intentOutcome(st, [mk({})]) === 'not_applied');
  check('시작: 다른 코트에서 시작됨 → other_change', OM.intentOutcome(st, [mk({ version: 4, status: 'playing', court_no: 7 })]) === 'other_change');
  check('시작(자동 배정 null): playing 이면 applied', OM.intentOutcome({ ...st, courtNo: null }, [mk({ version: 4, status: 'playing', court_no: 7 })]) === 'applied');
  const cp = { kind: 'complete', matchId: 'm1', baseVersion: 3, s1: 6, s2: 3 };
  check('완료: complete 6:3 v4 → applied', OM.intentOutcome(cp, [mk({ version: 4, status: 'complete', score1: 6, score2: 3 })]) === 'applied');
  check('완료: 다른 운영자 6:4 → other_change', OM.intentOutcome(cp, [mk({ version: 4, status: 'complete', score1: 6, score2: 4 })]) === 'other_change');
  check('완료: 두 단계 이상 바뀜(v5) → other_change', OM.intentOutcome(cp, [mk({ version: 5, status: 'complete', score1: 6, score2: 3 })]) === 'other_change');
  check('반환: waiting v4 → applied', OM.intentOutcome({ kind: 'return', matchId: 'm1', baseVersion: 3 }, [mk({ version: 4 })]) === 'applied');
  check('정정: 값 일치 → applied', OM.intentOutcome({ kind: 'amend', matchId: 'm1', baseVersion: 3, s1: 3, s2: 6 }, [mk({ version: 4, status: 'complete', score1: 3, score2: 6 })]) === 'applied');
  check('취소: cancelled v4 → applied · 복원: waiting v4 → applied', OM.intentOutcome({ kind: 'cancel', matchId: 'm1', baseVersion: 3, cancel: true }, [mk({ version: 4, status: 'cancelled' })]) === 'applied'
    && OM.intentOutcome({ kind: 'cancel', matchId: 'm1', baseVersion: 3, cancel: false }, [mk({ version: 4, status: 'waiting' })]) === 'applied');
  const sw = { kind: 'save_waiting', matchId: null, baseVersion: null, round: 3, seq: 20, team1: [P(1), P(2)], team2: [P(3), P(4)] };
  check('대기 경기 추가: 같은 번호 · 선수 경기 생김 → applied', OM.intentOutcome(sw, [mk({ id: 'n', round: 3, seq: 20 })]) === 'applied');
  check('대기 경기 추가: 없음 → not_applied', OM.intentOutcome(sw, [mk({})]) === 'not_applied');
  check('대기 경기 추가: 같은 번호 다른 선수 → other_change', OM.intentOutcome(sw, [mk({ id: 'n', round: 3, seq: 20, t1p1: P(9) })]) === 'other_change');
  check('대기 경기 수정: 값 반영 → applied', OM.intentOutcome({ ...sw, matchId: 'm1', baseVersion: 3 }, [mk({ version: 4, round: 3, seq: 20 })]) === 'applied');
  check('없는 경기 → other_change', OM.intentOutcome(st, []) === 'other_change');
  check('판정 문구 3종', Object.keys(OM.INTENT_OUTCOME_TEXT).length === 3 && /다시 누르지 마세요/.test(OM.INTENT_OUTCOME_TEXT.applied));
}

// ═══ E ═══
S('E. 당일 대진 변경');
{
  const p = payload({ matches: [
    { id: 'w1', seq: 1, group: 'A', status: 'waiting', p: [1, 2, 3, 4] },
    { id: 'pl', seq: 2, group: 'A', status: 'playing', court: 1, p: [5, 6, 7, 8] },
    { id: 'cp', seq: 3, group: 'A', status: 'complete', p: [9, 10, 11, 12], s1: 6, s2: 2 },
    { id: 'cx', seq: 4, group: 'A', status: 'cancelled', p: [13, 14, 15, 16] },
  ], inactive: [20] });
  const d = (o: Over) => ({ matchId: null, round: 1, seq: 10, group: 'A', kind: 'mixed', team1: [P(13), P(14)], team2: [P(15), P(16)], ...o });
  check('정상 신규(취소 경기 선수는 같은 라운드 재사용 가능)', OM.checkWaitingDraft(p, d({})).ok, OM.checkWaitingDraft(p, d({})).issues);
  const codes = (o: Over) => OM.checkWaitingDraft(p, d(o)).issues.map((i: any) => i.code);
  check('같은 라운드 선수 중복 → round_conflict(#1)', codes({ team1: [P(1), P(14)] }).includes('round_conflict') && /#1/.test(OM.checkWaitingDraft(p, d({ team1: [P(1), P(14)] })).issues[0].detail));
  check('다른 라운드면 중복 아님', OM.checkWaitingDraft(p, d({ round: 2, team1: [P(1), P(14)] })).ok);
  check('경기 번호 중복(취소 경기 번호 포함) → seq_duplicate', codes({ seq: 4 }).includes('seq_duplicate') && codes({ seq: 1 }).includes('seq_duplicate'));
  check('같은 선수 두 칸 → player_duplicate', codes({ team2: [P(13), P(16)] }).includes('player_duplicate'));
  check('빈 칸 → player_missing', codes({ team2: [null, P(16)] }).includes('player_missing'));
  check('비활성 → player_inactive', codes({ team2: [P(20), P(16)] }).includes('player_inactive'));
  check('다른 행사 선수 → player_unknown', codes({ team2: ['zzzzzzzz-0000-4000-8000-000000000000', P(16)] }).includes('player_unknown'));
  check('그룹 불일치(B조 선수) → group_mismatch', codes({ team2: [P(21), P(16)] }).includes('group_mismatch'));
  check('split · 그룹 없음 → group_required', codes({ group: null }).includes('group_required'));
  check('라운드 0 · 100 → round_invalid / 번호 0 → seq_invalid', codes({ round: 0 }).includes('round_invalid') && codes({ round: 100 }).includes('round_invalid') && codes({ seq: 0 }).includes('seq_invalid'));
  check('진행 경기 수정 → not_waiting', codes({ matchId: 'pl', seq: 2 }).includes('not_waiting'));
  check('완료 경기 수정 → not_waiting', codes({ matchId: 'cp', seq: 3 }).includes('not_waiting'));
  check('취소 경기 수정 → not_waiting', codes({ matchId: 'cx', seq: 4 }).includes('not_waiting'));
  check('대기 경기 자기 자신 수정(같은 번호 · 같은 선수) 허용', OM.checkWaitingDraft(p, OM.draftFromMatch(p.matches[0])).ok);
  const nd = OM.newWaitingDefaults(p, 'B');
  check('새 경기 기본값 = 마지막 번호+1 · 그룹 유지 · 선수 비어 있음', nd.seq === 5 && nd.group === 'B' && nd.round === 1 && nd.team1[0] === null);
  const noCourt = payload({ courts: [[1, 'A']], matches: [] });
  check('live · split · 코트 없는 그룹 → group_has_no_court', OM.checkWaitingDraft(noCourt, d({ group: 'B', team1: [P(21), P(22)], team2: [P(23), P(24)] })).issues.some((i: any) => i.code === 'group_has_no_court'));
  check('문구 표 = 이슈 전부', Object.keys(OM.WAITING_ISSUE_TEXT).length === 12);
}

// ═══ F ═══
S('F. 종료 · 순위');
{
  const live = OM.closeState(payload({ matches: [{ seq: 1, status: 'complete', p: [1, 2, 3, 4], s1: 6, s2: 3 }, { seq: 2, status: 'waiting', p: [5, 6, 7, 8] }, { seq: 3, status: 'playing', court: 1, p: [9, 10, 11, 12] }] }));
  check('대기 · 진행 남음 → 종료 불가 · 미완료 2건', !live.canFinish && live.open.length === 2 && live.waiting === 1 && live.playing === 1);
  const ready = OM.closeState(payload({ matches: [{ seq: 1, status: 'complete', p: [1, 2, 3, 4], s1: 6, s2: 3 }, { seq: 2, status: 'cancelled', p: [5, 6, 7, 8] }] }));
  check('대기 · 진행 0(취소 1) → 종료 가능', ready.canFinish && ready.cancelled === 1);
  const finNo = OM.closeState(payload({ status: 'finished', matches: [{ seq: 1, status: 'complete', p: [1, 2, 3, 4], s1: 6, s2: 3 }] }));
  check('종료 · 대기 0 · 취소 0 → 종료 취소 불가(F1.2 후보 안내)', !finNo.canReopen && /F1\.2/.test(finNo.reopenBlock ?? ''));
  const finCx = OM.closeState(payload({ status: 'finished', matches: [{ seq: 1, status: 'complete', p: [1, 2, 3, 4], s1: 6, s2: 3 }, { seq: 2, status: 'cancelled', p: [5, 6, 7, 8] }] }));
  check('종료 · 취소 경기 있음 → 복원 안내', !finCx.canReopen && /복원/.test(finCx.reopenBlock ?? ''));
  const finW = OM.closeState(payload({ status: 'finished', matches: [{ seq: 1, status: 'waiting', p: [5, 6, 7, 8] }] }));
  check('종료 · 대기 1(복원 후) → 종료 취소 가능', finW.canReopen && finW.reopenBlock === null);
  const finNoCourt = OM.closeState(payload({ status: 'finished', courts: [[1, 'A', false]], matches: [{ seq: 1, status: 'waiting', p: [5, 6, 7, 8] }] }));
  check('활성 코트 없음 → 종료 취소 불가', !finNoCourt.canReopen);
  const tie = OM.closeState(payload({ tie: 'exclude', matches: [{ seq: 1, status: 'complete', p: [1, 2, 3, 4], s1: 5, s2: 5 }] }));
  check('동점 경기 수 집계', tie.ties === 1);
  const p = payload();
  check('순위 요약: 전체 = 서버 ranking_all 순서', OM.rankingFor(p, 'all', 5).map((r: any) => r.rank).join() === '1,2');
  check('순위 요약: 그룹 B = 서버 ranking_groups.B', OM.rankingFor(p, 'B', 5).length === 1 && OM.rankingFor(p, 'B', 5)[0].rank === 1);
  check('순위 요약: 그룹 순위 없으면 전체에서 그 그룹만', OM.rankingFor(p, 'A', 5).length === 1 && OM.rankingFor(p, 'A', 5)[0].display_name === '남궁민수아라비안나이트');
}

// ═══ G ═══
S('G. 실시간 · 화면 코드 규칙');
{
  const src = (f: string) => fs.readFileSync(f, 'utf8');
  const ctx = src('components/friendship/admin/ConsoleContext.tsx');
  const m = /TICK_DEBOUNCE_MS = (\d+)/.exec(ctx);
  check('tick debounce = 220ms(KDK LIVE COURT 와 같음)', m?.[1] === '220');
  check('채널 오류 → backoff 재구독(setChannelEpoch)', /CHANNEL_ERROR' \|\| s === 'TIMED_OUT'\) && !resub/.test(ctx) && /setChannelEpoch/.test(ctx));
  check('controller 는 행사 단위 1개(재구독해도 polling 유지)', /createTickSyncController\(\{ refetch: \(\) => reload\(\) \}\)/.test(ctx) && (ctx.match(/createTickSyncController\(/g) ?? []).length === 1);
  check('화면 복귀 · 포커스 · 온라인 → 재조회', /visibilitychange/.test(ctx) && /'focus'/.test(ctx) && /'online'/.test(ctx));
  check('행사별 구독 키(eventId) 유지', /subscribeFriendshipTicks\([^)]*\{\s*eventId,/.test(ctx.replace(/\n/g, ' ')));
  // backoff 값 — 모듈은 React 를 import 하므로 식만 재현해 검사하지 않고 함수 본문 상수 확인
  check('재구독 지연 1s→최대 30s', /Math\.min\(30_000, 1_000 \* 2 \*\* n\)/.test(ctx));
  const files = ['OperateView.tsx', 'OperateKit.tsx', 'ScoreSheet.tsx', 'WaitingMatchSheet.tsx', 'CloseView.tsx', 'operateStyles.ts'].map((f) => [f, src(`components/friendship/admin/${f}`)] as const)
    .concat([['operate/page.tsx', src('app/admin/friendship/[slug]/operate/page.tsx')], ['close/page.tsx', src('app/admin/friendship/[slug]/close/page.tsx')], ['operateModel.ts', src('lib/friendship/operateModel.ts')]]);
  const DIRECT = /\.from\(\s*['"`]|\.insert\(|\.upsert\(|\.update\(\s*\{|\.delete\(\s*\)/;
  check('F4 화면에 테이블 직접 접근 없음', files.every(([, s]) => !DIRECT.test(s)), files.filter(([, s]) => DIRECT.test(s)).map(([f]) => f));
  check('F4 화면에 직접 rpc 호출 없음(서비스 경유)', files.every(([, s]) => !/\.rpc\(/.test(s)));
  // 주석(// · /* */)은 빼고 코드만 본다(설명 주석에 'KDK kdk_score_buffer_ 패턴' 같은 참고 문구가 있다).
  const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  check('KDK 테이블 · 함수 참조 없음(matches · kdk_session_meta · archive · finance)', files.every(([, s]) => !/['"`](matches|kdk_session_meta|teyeon_archive_v1|finance[a-z_]*)['"`]|finish_kdk|kdk_/.test(code(s))),
    files.filter(([, s]) => /['"`](matches|kdk_session_meta|teyeon_archive_v1|finance[a-z_]*)['"`]|finish_kdk|kdk_/.test(code(s))).map(([f]) => f));
  check('승리 점수 6 하드코딩 없음(행사 설정 값 사용)', files.every(([, s]) => !/win_?[sS]core\s*[=:]\s*6\b|=== 6\b|winScore: 6/.test(s)));
  check('+/− 는 화면 임시 값 · 저장 버튼에서만 complete/amend 호출', (() => {
    const s = src('components/friendship/admin/ScoreSheet.tsx');
    const bump = /const bump = [\s\S]*?\n  \};/.exec(s)?.[0] ?? '';
    return bump.length > 0 && !/completeFriendshipMatch|amendFriendshipScore/.test(bump) && (s.match(/completeFriendshipMatch\(/g) ?? []).length === 1;
  })());
  check('점수 버튼 64px 이상(현장 한 손 조작)', /\.op-stepper button\{height:64px/.test(src('components/friendship/admin/operateStyles.ts')));
  check('그룹 칩은 클럽 색 토큰을 쓰지 않음', !/op-grp\{[^}]*(fa-ty|fa-mz|#2563EB|#C24E19)/.test(src('components/friendship/admin/operateStyles.ts')));
  check('쓰기 자동 재전송 없음(타이머로 쓰기 호출 없음)', files.every(([, s]) => !/setTimeout\([^)]*(start|complete|return|amend|save|setFriendship)/i.test(s)));
  check('반환 · 취소 · 종료 · 보존에 확인 창 · 정정은 2단계(정정 확인)', /title="이 경기를 대기로 되돌릴까요\?"/.test(files[0][1]) && /정정 확인 —/.test(src('components/friendship/admin/ScoreSheet.tsx')) && /typeWord=\{ask\.to === 'archived' \? '보존'/.test(src('components/friendship/admin/CloseView.tsx')));
  check('운영 화면 = scorer 진입 허용(requireManage 없음) · 종료 화면 = 관리자 전용', !/requireManage/.test(src('app/admin/friendship/[slug]/operate/page.tsx')) && /requireManage/.test(src('app/admin/friendship/[slug]/close/page.tsx')));
  check('하단 메뉴 경기 운영 잠금 해제 · 전광판(F6) 열림(/display)', !/key: 'operate'[^}]*soon/.test(src('components/friendship/admin/FaShell.tsx')) && /key: 'display'[^}]*path: '\/display'/.test(src('components/friendship/admin/FaShell.tsx')));
}

// ═══ H ═══
S('H. 독립성 · 변경 범위');
{
  const changed = execSync('git diff --name-only HEAD', { encoding: 'utf8' }).split('\n').filter(Boolean);
  const untracked = execSync('git ls-files -o --exclude-standard', { encoding: 'utf8' }).split('\n').filter(Boolean);
  const touched = [...changed, ...untracked];
  //   F5: /tournaments/friendship/** 는 교류전 공개 화면(신규 · 기존 TEYEON OPEN /tournaments/[slug] 와 별개)이라 예외. 그 밖 /tournaments 는 계속 금지.
  const forbidden = /^(app\/kdk|lib\/kdk|components\/kdk|app\/tournaments(?!\/friendship\/)|components\/tournaments|lib\/tournaments|app\/archive|lib\/archive|app\/finance|lib\/finance|app\/ranking|app\/profile|middleware\.ts|app\/globals\.css|supabase\/(?!friendship\/))/;
  check('KDK · OPEN · Archive · Finance · Ranking · Profile · middleware · 전역 CSS · 기존 SQL 무변경', touched.every((f) => !forbidden.test(f)), touched.filter((f) => forbidden.test(f)));
  // 운영 적용된 SQL(F1 · F1.1)은 절대 바꾸지 않는다. F1.2 단계의 새 SQL 파일(*_f1_2_*)만 추가로 허용(운영 미적용 · 별도 승인).
  const APPLIED_SQL = /^supabase\/friendship\/(add_friendship_platform|add_friendship_f1_1_safety|rollback_friendship_platform|rollback_friendship_f1_1_safety|verify_friendship_platform_[a-z_]+|verify_friendship_f1_1_[a-zA-Z_]+)\.sql$/;
  check('운영 적용된 F1 · F1.1 SQL 원본 무변경', touched.every((f) => !APPLIED_SQL.test(f)), touched.filter((f) => APPLIED_SQL.test(f)));
  const sqlTouched = touched.filter((f) => /^supabase\//.test(f));
  check('새 SQL 은 교류전 F1.2 파일만', sqlTouched.every((f) => /^supabase\/friendship\/[a-z_]+_f1_2_[a-zA-Z_]+\.sql$/.test(f)), sqlTouched);
  // 공용 파일은 교류전 경로 예외(행사 콘솔 · F1.2 목록)를 담는 3개만 — 그 밖 /admin 정책 무회귀는 F3 검사 A 가 경로 · 역할별로 확인한다.
  //   F7: TEYEON 메인(app/page.tsx) 교류전 배너 삽입 3줄 추가(내용 · 최소 변경은 verify_friendship_f7 이 검사).
  const allowedShared = ['lib/admin/adminAccess.ts', 'app/admin/layout.tsx', 'components/admin/AdminNavConfig.ts', 'app/page.tsx'];
  const nonFriendship = touched.filter((f) => !/friendship/.test(f));
  check('교류전 밖 변경 파일은 허용된 공용 파일(adminAccess · admin layout · AdminNavConfig)만', nonFriendship.every((f) => allowedShared.includes(f)), nonFriendship.filter((f) => !allowedShared.includes(f)));
  const sharedDiff = execSync('git diff HEAD -- lib/admin/adminAccess.ts app/admin/layout.tsx components/admin/AdminNavConfig.ts', { encoding: 'utf8' })
    .split('\n').filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l));
  const sharedOk = (l: string) => /riendship|isFullAdminRole/.test(l) || /^[+-]\s*(\/\/.*)?\r?$/.test(l)
    || /^-import \{ canAccessAdminRoute \} from '@\/lib\/admin\/adminAccess';\r?$/.test(l);   // ← isFullAdminRole 를 더한 import 로 바뀐 줄
  check('공용 파일 변경 줄은 교류전 경로 예외뿐(friendship · isFullAdminRole import · 주석)', sharedDiff.every(sharedOk), sharedDiff.filter((l) => !sharedOk(l)));
}

const total = passed + failures.length;
console.log(`FRIENDSHIP F4 verify: ${passed}/${total} PASS`);
if (failures.length) { console.log(`FAIL ${failures.length}`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
