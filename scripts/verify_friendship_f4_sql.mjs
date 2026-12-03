// FRIENDSHIP F4 경기 운영 — 서버 계약 검증(PGlite + 실제 F1 · F1.1 SQL). 운영 DB 접속 없음.
//
//   usage: node scripts/verify_friendship_f4_sql.mjs <pglite dist/index.js 경로> [sqlDir=supabase/friendship]
//
//   범위: F4 화면이 쓰는 RPC 의 실제 동작 — 투입 · 코트 · 선수 충돌 · 결과 · 반환 · 정정 · 취소/복원 · 당일 대진 변경
//         · 동시 조작(같은 경기 · 같은 코트 · 같은 선수 · 이중 완료 · 오래된 version) · 권한 · 종료 · 종료 취소 · 보존.
//   한계(F1.1 과 같음): PGlite 는 단일 연결 → '동시'는 같은 기준 version 으로 차례로 보낸 두 요청으로 재현한다.
//         실제 다중 연결 경합(advisory lock 대기)은 재현하지 않는다. 화면(Realtime · 응답 유실)은 브라우저 QA 에서 따로 본다.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PGLITE = process.argv[2];
const DIR = process.argv[3] || 'supabase/friendship';
if (!PGLITE) { console.error('usage: node scripts/verify_friendship_f4_sql.mjs <pglite dist/index.js> [sqlDir]'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.resolve(PGLITE)).href);
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  — ' + String(detail).slice(0, 260) : ''}`);
};
const J = JSON.stringify;
const U = {
  ceo: '00000000-0000-4000-8000-0000000000c1',
  admin: '00000000-0000-4000-8000-0000000000c2',
  evAdmin: '00000000-0000-4000-8000-0000000000a3',
  scorer: '00000000-0000-4000-8000-0000000000a2',
  scorer2: '00000000-0000-4000-8000-0000000000a5',
  member: '00000000-0000-4000-8000-0000000000a1',
  otherAdmin: '00000000-0000-4000-8000-0000000000a4',
};

const db = await PGlite.create();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create table public.profiles (id uuid primary key, role text, nickname text);
  create table public.members (id uuid primary key, nickname text);
  create table public.matches (id text primary key, status text);
  create table public.kdk_session_meta (session_id text primary key);
  create table public.teyeon_archive_v1 (id text primary key);
  insert into public.matches values ('kdk-1', 'complete'), ('kdk-2', 'waiting');
  insert into public.kdk_session_meta values ('s1');
  insert into public.teyeon_archive_v1 values ('a1');
  insert into public.profiles values
    ('${U.ceo}', 'CEO', '대표'), ('${U.admin}', 'ADMIN', '관리'), ('${U.evAdmin}', 'MEMBER', '행사관리'),
    ('${U.scorer}', 'MEMBER', '기록1'), ('${U.scorer2}', 'MEMBER', '기록2'), ('${U.member}', 'MEMBER', '회원'),
    ('${U.otherAdmin}', 'MEMBER', '타행사');
`);
try { await db.exec('create publication supabase_realtime;'); } catch { /* 일부 빌드 */ }
await db.exec(read('add_friendship_platform.sql'));
await db.exec(read('add_friendship_f1_1_safety.sql'));
const kdkBefore = J((await db.query(`select (select json_agg(m order by id) from public.matches m) a, (select count(*) from public.kdk_session_meta) b, (select count(*) from public.teyeon_archive_v1) c`)).rows);

async function as(uid, sql, params, role = 'authenticated') {
  try {
    await db.exec('begin');
    await db.exec(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || '']);
    const r = await db.query(sql, params);
    await db.exec('commit');
    return { rows: r.rows };
  } catch (e) {
    try { await db.exec('rollback'); } catch { /* noop */ }
    return { err: e.message };
  }
}
const rpc = async (uid, fn, args, role = 'authenticated') => {
  const keys = Object.keys(args);
  const r = await as(uid, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, keys.map((k) => args[k]), role);
  return r.err ? { err: r.err } : r.rows[0].r;
};
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const all = async (sql, params) => (await db.query(sql, params)).rows;
const evVer = async (id) => (await one('select version from friendship_events where id=$1', [id])).version;
const upd = async (uid, ev, patch) => rpc(uid, 'friendship_update_event', { p_event: ev, p_patch: J(patch), p_expected_version: await evVer(ev) });
const M = async (seq, ev = EV) => one('select * from friendship_matches where event_id=$1 and seq=$2', [ev, seq]);

// ─── 준비: 행사 2개 · 클럽 · 40명(긴 이름 포함) · split A/B · 비연속 코트 · 여러 라운드 ───────────────
let x = await rpc(U.ceo, 'friendship_create_event', { p_slug: 'fm-ops', p_title: 'OPS' });
const EV = x.event_id;
x = await rpc(U.ceo, 'friendship_create_event', { p_slug: 'fm-other', p_title: 'OTHER' });
const EV2 = x.event_id;
for (const ev of [EV, EV2]) {
  for (const [code, sort] of [['TEYEON', 1], ['MINAMZ', 2]]) {
    await rpc(U.ceo, 'friendship_upsert_club', { p_event: ev, p_code: code, p_name: code, p_short_name: null, p_color: null, p_logo_url: null, p_sort: sort });
  }
}
const players = [];
for (let i = 1; i <= 40; i += 1) {
  const group = i <= 20 ? 'A' : 'B';
  const club = i % 2 ? 'TEYEON' : 'MINAMZ';
  const name = i === 1 ? '남궁민수아라비안나이트' : `선수${String(i).padStart(2, '0')}`;
  players.push({ name, club, stars: i % 3, group, member_id: null, active: true });
}
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J(players) });
check('준비: 선수 40명 등록', x?.ok === true, J(x));
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV2, p_players: J([1, 2, 3, 4].map((i) => ({ name: `타${i}`, club: 'TEYEON', stars: 0, group: '', member_id: null, active: true }))) });
const pid = Object.fromEntries((await all('select display_name, id from friendship_players where event_id=$1', [EV])).map((r) => [r.display_name, r.id]));
const P = (i) => pid[i === 1 ? '남궁민수아라비안나이트' : `선수${String(i).padStart(2, '0')}`];
const P2 = (await all('select id from friendship_players where event_id=$1 order by display_name', [EV2])).map((r) => r.id);
await upd(U.ceo, EV, { ops_mode: 'split' });
x = await rpc(U.ceo, 'friendship_set_courts', { p_event: EV, p_courts: J([[1, 'A'], [3, 'A'], [5, 'A'], [7, 'B'], [8, 'B'], [11, 'B']].map(([n, g]) => ({ court_no: n, group: g, active: true }))) });
check('준비: 비연속 코트 1·3·5(A) · 7·8·11(B)', x?.ok === true, J(x));
// 라운드 1: A 1~4(seq 1~5) B (seq 6~10) / 라운드 2 일부
const draw = [];
let seq = 1;
for (const [g, base] of [['A', 0], ['B', 20]]) {
  for (let k = 0; k < 5; k += 1) {
    const a = base + k * 4 + 1;
    draw.push({ round: 1, seq: seq++, group: g, kind: 'mixed', team1: [P(a), P(a + 1)], team2: [P(a + 2), P(a + 3)] });
  }
}
draw.push({ round: 2, seq: seq++, group: 'A', kind: 'club_battle', team1: [P(1), P(3)], team2: [P(2), P(4)] });     // seq 11
draw.push({ round: 2, seq: seq++, group: 'A', kind: 'mixed', team1: [P(5), P(9)], team2: [P(6), P(10)] });         // seq 12
draw.push({ round: 2, seq: seq++, group: 'B', kind: 'mixed', team1: [P(21), P(25)], team2: [P(22), P(26)] });     // seq 13
x = await rpc(U.ceo, 'friendship_replace_draw', { p_event: EV, p_matches: J(draw) });
check('준비: 대진 13경기(2라운드 · A/B · 클럽 대항 포함)', x?.ok === true && x.matches === 13, J(x));
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.evAdmin, p_role: 'admin' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.scorer, p_role: 'scorer' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.scorer2, p_role: 'scorer' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV2, p_user: U.otherAdmin, p_role: 'admin' });

// ─── A. 진행 전 · 규칙 ───────────────────────────────────────────────────
let m1 = await M(1);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version });
check('A1 진행 전(draft) 시작 → event_not_live', x?.reason === 'event_not_live', J(x));
for (const st of ['roster', 'draw']) await upd(U.ceo, EV, { status: st });
x = await upd(U.ceo, EV, { status: 'live' });
check('A2 규칙 미정이면 live 전환 거부(트리거)', !!x?.err || x?.ok === false, J(x));
await upd(U.ceo, EV, { win_score: 6, tie_policy: 'reject' });
x = await upd(U.evAdmin, EV, { status: 'live' });
check('A3 행사 admin 이 live 전환', x?.ok === true, J(x));

// ─── B. 경기 투입 · 코트 배정 ────────────────────────────────────────────
m1 = await M(1);
x = await rpc(U.member, 'friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version });
check('B1 일반 회원 시작 → forbidden', x?.reason === 'forbidden', J(x));
x = await rpc(U.otherAdmin, 'friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version });
check('B2 다른 행사 admin 시작 → forbidden', x?.reason === 'forbidden', J(x));
x = await rpc(null, 'friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version }, 'anon');
check('B3 비로그인(anon) 시작 → 실행 권한 없음', !!x?.err && /permission denied/i.test(x.err), J(x));
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m1.id, p_court: 7, p_expected_version: m1.version });
check('B4 split: A조 경기를 B조 코트 7 → court_not_allowed', x?.reason === 'court_not_allowed', J(x));
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m1.id, p_court: 2, p_expected_version: m1.version });
check('B5 없는 코트 2(배열 순서 번호 아님) → court_not_allowed', x?.reason === 'court_not_allowed', J(x));
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version });
check('B6 자동 배정 → A조 빈 코트 최저 번호 1', x?.ok === true && x.court === 1, J(x));
// 같은 경기 동시 투입(두 운영자가 같은 version 으로)
x = await rpc(U.scorer2, 'friendship_start_match', { p_match: m1.id, p_court: 3, p_expected_version: m1.version });
check('B7 같은 경기 두 번째 투입(같은 기준 version) → stale', x?.reason === 'stale' && typeof x.version === 'number', J(x));
let m2 = await M(2);
x = await rpc(U.scorer2, 'friendship_start_match', { p_match: m2.id, p_court: 1, p_expected_version: m2.version });
check('B8 같은 코트(1) 동시 투입 → court_busy', x?.reason === 'court_busy', J(x));
x = await rpc(U.scorer2, 'friendship_start_match', { p_match: m2.id, p_court: 5, p_expected_version: m2.version });
check('B9 지정 코트 5(비연속 실제 번호) 시작', x?.ok === true && x.court === 5, J(x));
const m11 = await M(11);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m11.id, p_court: 3, p_expected_version: m11.version });
check('B10 경기 중인 선수 포함(2라운드 #11 ⊃ 선수01) → player_busy', x?.reason === 'player_busy', J(x));
const m3 = await M(3);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m3.id, p_court: null, p_expected_version: m3.version });
check('B11 A조 세 번째 경기 → 남은 A조 코트 3', x?.ok === true && x.court === 3, J(x));
const m4 = await M(4);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m4.id, p_court: null, p_expected_version: m4.version });
check('B12 A조 코트 모두 사용 → no_free_court(group A)', x?.reason === 'no_free_court' && x.group === 'A', J(x));
const m6 = await M(6);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m6.id, p_court: null, p_expected_version: m6.version });
check('B13 B조 경기는 B조 코트 7', x?.ok === true && x.court === 7, J(x));
// 비활성 선수: 대기 경기에 배정된 선수는 비활성 불가(G17) → 서버가 미리 막는다
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([{ id: P(17), name: '선수17', club: 'TEYEON', stars: 2, group: 'A', member_id: null, active: false }]) });
check('B14 대기 경기 선수 비활성화 → 서버 거부(deactivate_blocked)', x?.ok === false && J(x).includes('deactivate_blocked'), J(x));
const raw17 = await (async () => { try { await db.query(`update friendship_players set active=false where id=$1`, [P(17)]); return null; } catch (e) { return e.message; } })();
check('B15 RPC 우회로도 대기 경기 선수 비활성 불가(트리거)', !!raw17, raw17);

// ─── C. 결과 입력 · 완료 ─────────────────────────────────────────────────
m1 = await M(1);
x = await rpc(U.scorer, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 6, p_expected_version: m1.version });
check('C1 동점(tie reject) → tie_not_allowed', x?.reason === 'tie_not_allowed', J(x));
x = await rpc(U.scorer, 'friendship_complete_match', { p_match: m1.id, p_score1: 7, p_score2: 3, p_expected_version: m1.version });
check('C2 승리 점수 불일치(7) → win_score_mismatch(win_score=6)', x?.reason === 'win_score_mismatch' && x.win_score === 6, J(x));
x = await rpc(U.scorer, 'friendship_complete_match', { p_match: m1.id, p_score1: -1, p_score2: 6, p_expected_version: m1.version });
check('C3 음수 → invalid_score', x?.reason === 'invalid_score', J(x));
x = await rpc(U.scorer, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 100, p_expected_version: m1.version });
check('C4 99 초과 → invalid_score', x?.reason === 'invalid_score' || !!x?.err, J(x));
x = await rpc(U.scorer, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 3, p_expected_version: m1.version });
check('C5 정상 완료 6:3', x?.ok === true && x.version === m1.version + 1, J(x));
x = await rpc(U.scorer2, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 4, p_expected_version: m1.version });
check('C6 두 운영자 완료(같은 기준 version) → 두 번째 stale · 첫 결과 유지', x?.reason === 'stale' && (await M(1)).score2 === 3, J(x));
x = await rpc(U.scorer2, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 4, p_expected_version: (await M(1)).version });
check('C7 최신 version 이어도 완료 경기 재완료 → not_playing', x?.reason === 'not_playing', J(x));
const free1 = await one(`select count(*)::int n from friendship_matches where event_id=$1 and status='playing' and court_no=1`, [EV]);
check('C8 완료 후 코트 1 비움', free1.n === 0);
const rk = await all('select * from friendship_ranking($1, $2)', [EV, 'A']);
check('C9 순위 갱신(그룹 A · 승자 2명 1승)', rk.filter((r) => r.wins === 1).length === 2, J(rk.slice(0, 3)));
const hist = await all(`select action from friendship_score_history where match_id=$1 order by id`, [m1.id]);
check('C10 이력: start → complete', J(hist.map((h) => h.action)) === J(['start', 'complete']), J(hist));

// ─── D. 반환(대기로 복귀) ────────────────────────────────────────────────
m2 = await M(2);
x = await rpc(U.member, 'friendship_return_match', { p_match: m2.id, p_expected_version: m2.version });
check('D1 일반 회원 반환 → forbidden', x?.reason === 'forbidden', J(x));
x = await rpc(U.scorer, 'friendship_return_match', { p_match: m2.id, p_expected_version: m2.version - 1 });
check('D2 오래된 version 반환 → stale', x?.reason === 'stale', J(x));
x = await rpc(U.scorer, 'friendship_return_match', { p_match: m2.id, p_expected_version: m2.version });
check('D3 scorer 반환 → waiting · 코트 비움', x?.ok === true && (await M(2)).status === 'waiting' && (await M(2)).court_no === null, J(x));
x = await rpc(U.scorer, 'friendship_return_match', { p_match: m1.id, p_expected_version: (await M(1)).version });
check('D4 완료 경기 반환 → not_playing', x?.reason === 'not_playing', J(x));
m2 = await M(2);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m2.id, p_court: 1, p_expected_version: m2.version });
check('D5 반환 뒤 재투입(코트 1)', x?.ok === true && x.court === 1, J(x));

// ─── E. 정정 ────────────────────────────────────────────────────────────
let c1 = await M(1);
x = await rpc(U.scorer, 'friendship_amend_score', { p_match: c1.id, p_score1: 3, p_score2: 6, p_reason: '착오', p_expected_version: c1.version });
check('E1 scorer 정정 → forbidden(정정은 행사 admin)', x?.reason === 'forbidden', J(x));
x = await rpc(U.evAdmin, 'friendship_amend_score', { p_match: c1.id, p_score1: 3, p_score2: 6, p_reason: '  ', p_expected_version: c1.version });
check('E2 사유 공백 → reason_required', x?.reason === 'reason_required', J(x));
x = await rpc(U.evAdmin, 'friendship_amend_score', { p_match: c1.id, p_score1: 5, p_score2: 5, p_reason: '착오', p_expected_version: c1.version });
check('E3 정정 동점 → tie_not_allowed', x?.reason === 'tie_not_allowed', J(x));
x = await rpc(U.evAdmin, 'friendship_amend_score', { p_match: c1.id, p_score1: 3, p_score2: 6, p_reason: '점수 기록 착오', p_expected_version: c1.version });
check('E4 행사 admin 정정 6:3 → 3:6(승패 바뀜)', x?.ok === true, J(x));
x = await rpc(U.ceo, 'friendship_amend_score', { p_match: c1.id, p_score1: 6, p_score2: 2, p_reason: '재정정', p_expected_version: c1.version });
check('E5 같은 기준 version 두 번째 정정 → stale(앞 정정 보호)', x?.reason === 'stale' && (await M(1)).score1 === 3, J(x));
const ah = await one(`select old_score1, old_score2, new_score1, new_score2, reason from friendship_score_history where match_id=$1 and action='amend'`, [c1.id]);
check('E6 정정 이력: 기존 6:3 → 3:6 · 사유 보존', ah && ah.old_score1 === 6 && ah.new_score2 === 6 && ah.reason === '점수 기록 착오', J(ah));
x = await rpc(U.evAdmin, 'friendship_amend_score', { p_match: (await M(2)).id, p_score1: 6, p_score2: 1, p_reason: 'x', p_expected_version: (await M(2)).version });
check('E7 진행 중 경기 정정 → not_complete', x?.reason === 'not_complete', J(x));

// ─── F. 당일 대진 변경(save_waiting_match) · 취소 · 복원 ───────────────────
const sw = (uid, a) => rpc(uid, 'friendship_save_waiting_match', {
  p_event: a.event ?? EV, p_match: a.match ?? null, p_round: a.round, p_seq: a.seq, p_group: a.group ?? null, p_kind: a.kind ?? 'mixed',
  p_team1: J(a.t1), p_team2: J(a.t2), p_expected_version: a.ver ?? null, p_note: a.note ?? null,
});
x = await sw(U.scorer, { round: 3, seq: 20, group: 'A', t1: [P(1), P(2)], t2: [P(3), P(4)] });
check('F1 scorer 대기 경기 추가 → forbidden', x?.reason === 'forbidden', J(x));
x = await sw(U.evAdmin, { round: 3, seq: 20, group: 'A', t1: [P(1), P(5)], t2: [P(2), P(6)], note: '추가 경기' });
check('F2 행사 admin 신규 대기 경기(3라운드 #20)', x?.ok === true && typeof x.match_id === 'string', J(x));
const m20 = x.match_id;
x = await sw(U.evAdmin, { round: 3, seq: 20, group: 'A', t1: [P(7), P(8)], t2: [P(9), P(10)] });
check('F3 경기 번호 중복 → duplicate_seq', x?.reason === 'duplicate_seq', J(x));
x = await sw(U.evAdmin, { round: 3, seq: 21, group: 'A', t1: [P(1), P(7)], t2: [P(8), P(9)] });
check('F4 같은 라운드 선수 중복(선수01) → player_round_conflict(#20)', x?.reason === 'player_round_conflict' && x.seq === 20, J(x));
x = await sw(U.evAdmin, { round: 3, seq: 21, group: 'A', t1: [P(7), P(21)], t2: [P(8), P(9)] });
check('F5 그룹 불일치(B조 선수) → group_mismatch', x?.reason === 'group_mismatch', J(x));
x = await sw(U.evAdmin, { round: 3, seq: 21, group: null, t1: [P(7), P(11)], t2: [P(8), P(9)] });
check('F6 split 에서 그룹 없음 → group_required', x?.reason === 'group_required', J(x));
x = await sw(U.evAdmin, { round: 3, seq: 21, group: 'A', t1: [P(7), P2[0]], t2: [P(8), P(9)] });
check('F7 다른 행사 선수 → unknown_player_or_cross_event', x?.reason === 'unknown_player_or_cross_event', J(x));
x = await sw(U.otherAdmin, { round: 3, seq: 21, group: 'A', t1: [P(7), P(11)], t2: [P(8), P(9)] });
check('F8 다른 행사 admin → forbidden', x?.reason === 'forbidden', J(x));
x = await sw(U.otherAdmin, { event: EV2, match: m20, round: 1, seq: 1, t1: [P2[0], P2[1]], t2: [P2[2], P2[3]], ver: 1 });
check('F9 다른 행사 경기 id 로 수정 시도 → not_found', x?.reason === 'not_found', J(x));
let w20 = await one('select * from friendship_matches where id=$1', [m20]);
x = await sw(U.evAdmin, { match: m20, round: 3, seq: 20, group: 'A', t1: [P(1), P(5)], t2: [P(2), P(7)], ver: w20.version, note: '선수 교체' });
check('F10 대기 경기 선수 변경(선수06→선수07)', x?.ok === true, J(x));
x = await sw(U.evAdmin, { match: m20, round: 3, seq: 20, group: 'A', t1: [P(1), P(5)], t2: [P(2), P(8)], ver: w20.version });
check('F11 오래된 version 으로 수정 → stale', x?.reason === 'stale', J(x));
w20 = await one('select * from friendship_matches where id=$1', [m20]);
x = await sw(U.evAdmin, { match: m20, round: 4, seq: 30, group: 'A', t1: [P(1), P(5)], t2: [P(2), P(7)], ver: w20.version });
check('F12 경기 번호 · 라운드 변경(R4 #30)', x?.ok === true && (await one('select round, seq from friendship_matches where id=$1', [m20])).seq === 30, J(x));
const playingM = await M(2);
x = await sw(U.evAdmin, { match: playingM.id, round: 1, seq: 2, group: 'A', t1: [P(5), P(6)], t2: [P(7), P(8)], ver: playingM.version });
check('F13 진행 경기 수정 → not_waiting', x?.reason === 'not_waiting', J(x));
const doneM = await M(1);
x = await sw(U.evAdmin, { match: doneM.id, round: 1, seq: 1, group: 'A', t1: [P(1), P(2)], t2: [P(3), P(4)], ver: doneM.version });
check('F14 완료 경기 수정 → not_waiting', x?.reason === 'not_waiting', J(x));
const ed = await one(`select detail from friendship_score_history where match_id=$1 and action='draw_edit' order by id limit 1`, [m20]);
check('F15 수정 이력에 변경 전 · 후 보존', !!ed?.detail?.before && !!ed?.detail?.after, J(ed));
// 취소 · 복원
w20 = await one('select * from friendship_matches where id=$1', [m20]);
x = await rpc(U.scorer, 'friendship_set_match_cancelled', { p_match: m20, p_cancel: true, p_reason: null, p_expected_version: w20.version });
check('F16 scorer 취소 → forbidden', x?.reason === 'forbidden', J(x));
x = await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: playingM.id, p_cancel: true, p_reason: null, p_expected_version: playingM.version });
check('F17 진행 경기 취소 → only_waiting_can_cancel', x?.reason === 'only_waiting_can_cancel', J(x));
x = await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: m20, p_cancel: true, p_reason: '시간 부족', p_expected_version: w20.version });
check('F18 대기 경기 취소', x?.ok === true, J(x));
w20 = await one('select * from friendship_matches where id=$1', [m20]);
x = await sw(U.evAdmin, { match: m20, round: 4, seq: 30, group: 'A', t1: [P(1), P(5)], t2: [P(2), P(7)], ver: w20.version });
check('F19 취소 경기 수정 → not_waiting', x?.reason === 'not_waiting', J(x));
// 복원 전에 같은 라운드(4)에 선수01 을 쓰는 새 경기 → 복원하면 라운드 중복(서버 복원은 이를 검사하지 않음 · F1.2 후보 확인)
x = await sw(U.evAdmin, { round: 4, seq: 31, group: 'A', t1: [P(1), P(9)], t2: [P(10), P(11)] });
check('F20 (취소 경기 제외) 4라운드 #31 에 선수01 배정 허용', x?.ok === true, J(x));
x = await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: m20, p_cancel: false, p_reason: null, p_expected_version: w20.version });
const r4dup = await one(`select count(*)::int n from friendship_matches where event_id=$1 and round=4 and status='waiting' and $2 in (t1p1,t1p2,t2p1,t2p2)`, [EV, P(1)]);
check('F21 [F1.2 후보 확인] 복원은 같은 라운드 중복을 검사하지 않는다(복원 성공 · 4라운드에 선수01 2경기)', x?.ok === true && r4dup.n === 2, J({ x, r4dup }));
// 정리: #31 취소
const m31 = await M(31);
await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: m31.id, p_cancel: true, p_reason: '중복 정리', p_expected_version: m31.version });

// ─── G. 종료 · 종료 후 정정 · 종료 취소 · 보존 ──────────────────────────
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('G1 대기 · 진행 경기 있으면 종료 거부(unfinished_matches · 개수)', x?.reason === 'unfinished_matches' && x.waiting > 0 && x.playing > 0, J(x));
// 남은 경기 처리: 진행 경기 모두 완료 · 대기 경기는 일부 진행 후 나머지 취소
for (const m of await all(`select * from friendship_matches where event_id=$1 and status='playing' order by seq`, [EV])) {
  await rpc(U.scorer, 'friendship_complete_match', { p_match: m.id, p_score1: 6, p_score2: 2, p_expected_version: m.version });
}
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('G2 진행 0 · 대기 남음 → 여전히 거부', x?.reason === 'unfinished_matches' && x.playing === 0 && x.waiting > 0, J(x));
const waitingLeft = await all(`select * from friendship_matches where event_id=$1 and status='waiting' order by seq`, [EV]);
for (const m of waitingLeft) await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: m.id, p_cancel: true, p_reason: '종료', p_expected_version: m.version });
x = await upd(U.scorer, EV, { status: 'finished' });
check('G3 scorer 종료 → forbidden', x?.reason === 'forbidden', J(x));
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('G4 대기 · 진행 0 → 행사 admin 종료', x?.ok === true, J(x));
const c1b = await M(1);
x = await rpc(U.evAdmin, 'friendship_amend_score', { p_match: c1b.id, p_score1: 6, p_score2: 4, p_reason: '종료 후 정정', p_expected_version: c1b.version });
check('G5 종료 후 정정(행사 admin) 허용', x?.ok === true, J(x));
const anyW = await M(4);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: anyW.id, p_court: null, p_expected_version: anyW.version });
check('G6 종료 후 경기 시작 → event_not_live', x?.reason === 'event_not_live' || x?.reason === 'not_waiting', J(x));
x = await sw(U.evAdmin, { round: 9, seq: 90, group: 'A', t1: [P(1), P(2)], t2: [P(3), P(4)] });
check('G7 [F1.2 후보 확인] 종료 상태에서 대기 경기 추가 불가(event_status_not_allowed)', x?.reason === 'event_status_not_allowed', J(x));
x = await upd(U.evAdmin, EV, { status: 'live' });
check('G8 대기 경기 0 이면 종료 취소(finished→live) 거부(트리거)', !!x?.err || x?.ok === false, J(x));
const cm = await M(4);
x = await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: cm.id, p_cancel: false, p_reason: null, p_expected_version: cm.version });
check('G9 종료 상태에서 취소 경기 복원 허용(중간 상태: finished + 대기 1)', x?.ok === true && (await one('select status from friendship_events where id=$1', [EV])).status === 'finished', J(x));
x = await upd(U.evAdmin, EV, { status: 'live' });
check('G10 복원 후 종료 취소(finished→live) 허용', x?.ok === true, J(x));
const cm2 = await M(4);
await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: cm2.id, p_cancel: true, p_reason: '다시 종료', p_expected_version: cm2.version });
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('G11 다시 종료', x?.ok === true, J(x));
x = await upd(U.evAdmin, EV, { status: 'archived' });
check('G12 행사 admin 보존 → archive_requires_full_admin', x?.reason === 'archive_requires_full_admin', J(x));
x = await upd(U.admin, EV, { status: 'archived' });
check('G13 ADMIN(전체 관리자) 보존', x?.ok === true, J(x));
const c1c = await M(1);
x = await rpc(U.ceo, 'friendship_amend_score', { p_match: c1c.id, p_score1: 6, p_score2: 0, p_reason: '보존 후', p_expected_version: c1c.version });
check('G14 보존 후 정정 불가(CEO 도) → event_status_not_allowed', x?.reason === 'event_status_not_allowed', J(x));
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('G15 행사 admin 보존 해제 → 거부', x?.reason === 'archived_locked' || x?.reason === 'archive_requires_full_admin', J(x));
x = await upd(U.ceo, EV, { status: 'finished' });
check('G16 CEO 보존 해제(archived→finished)', x?.ok === true, J(x));

// ─── H. 독립성 · 기존 데이터 무변경 ─────────────────────────────────────
const kdkAfter = J((await db.query(`select (select json_agg(m order by id) from public.matches m) a, (select count(*) from public.kdk_session_meta) b, (select count(*) from public.teyeon_archive_v1) c`)).rows);
check('H1 KDK matches · kdk_session_meta · Archive 무변경', kdkBefore === kdkAfter, kdkAfter);
const ev2n = await one(`select count(*)::int n from friendship_matches where event_id=$1`, [EV2]);
check('H2 다른 행사 데이터 영향 없음(경기 0)', ev2n.n === 0, J(ev2n));
const ticks = await one(`select version from friendship_event_ticks where event_id=$1`, [EV]);
check('H3 행사별 Realtime 신호(ticks) 증가', ticks && ticks.version > 10, J(ticks));

const failed = results.filter((r) => !r.pass);
console.log(`\nfriendship F4 SQL: ${results.length - failed.length} pass / ${failed.length} fail`);
process.exit(failed.length ? 1 : 0);
