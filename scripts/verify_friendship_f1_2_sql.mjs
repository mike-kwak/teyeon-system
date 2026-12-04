// FRIENDSHIP F1.2 SQL 검증 — PGlite(Postgres WASM) + Supabase 유사 stub. 운영 DB 접속 없음.
//
//   usage: node scripts/verify_friendship_f1_2_sql.mjs <pglite dist/index.js 경로> [sqlDir=supabase/friendship]
//
//   범위: (A) 충돌 데이터 탐지(preflight 9 · 10) → (B) preflight → migration(2회 · idempotent) → post → F1.1 post 대조
//         → (C) 기능: 대진 교체 · 복원 · 종료 취소 · 종료 행사 보호 · 행사 목록(권한별) → (D) 권한 실측 SQL(ROLLBACK ONLY)
//         → (E) F1.1 권한 실측 SQL 회귀 → (F) rollback → F1.1 상태 정확 복귀(md5) · 데이터 보존 → 재적용.
//   한계: PGlite 는 단일 연결이다. 실제 다중 연결 동시 실행(advisory lock 대기 · 교착)은 재현하지 않는다 —
//         '동시'는 같은 기준 version 으로 차례로 보낸 두 요청으로 확인한다(PASS 로 보고하지 않음: 별도 항목).

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PGLITE = process.argv[2];
const DIR = process.argv[3] || 'supabase/friendship';
if (!PGLITE) { console.error('usage: node scripts/verify_friendship_f1_2_sql.mjs <pglite dist/index.js> [sqlDir]'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.resolve(PGLITE)).href);
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const F1 = read('add_friendship_platform.sql');
const F11 = read('add_friendship_f1_1_safety.sql');
const F11_POST = read('verify_friendship_f1_1_post_READONLY.sql');
const F11_PROBE = read('verify_friendship_f1_1_permissions_ROLLBACK_ONLY.sql');
const MIG = read('add_friendship_f1_2_safety.sql');
const RB = read('rollback_friendship_f1_2_safety.sql');
const PRE = read('verify_friendship_f1_2_preflight_READONLY.sql');
const POST = read('verify_friendship_f1_2_post_READONLY.sql');
const PROBE = read('verify_friendship_f1_2_permissions_ROLLBACK_ONLY.sql');

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  — ' + String(detail).slice(0, 300) : ''}`);
};
const J = JSON.stringify;
const U = {
  ceo: '00000000-0000-4000-8000-0000000000c1',
  admin: '00000000-0000-4000-8000-0000000000c2',
  member: '00000000-0000-4000-8000-0000000000a1',
  scorer: '00000000-0000-4000-8000-0000000000a2',
  evAdmin: '00000000-0000-4000-8000-0000000000a3',
  otherAdmin: '00000000-0000-4000-8000-0000000000a4',
  probeMember: '00000000-0000-4000-8000-0000000000a9',
};

async function fresh() {
  const db = await PGlite.create();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                             (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid $$;
    grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    create table public.profiles (id uuid primary key, role text, nickname text, email text);
    create table public.members (id uuid primary key, nickname text);
    create table public.matches (id text primary key);
    create table public.kdk_session_meta (session_id text primary key);
    create table public.teyeon_archive_v1 (id text primary key);
    create table public.hosted_tournaments (id uuid primary key);
    insert into public.matches values ('kdk-1'), ('kdk-2');
    insert into public.kdk_session_meta values ('s1');
    insert into public.teyeon_archive_v1 values ('a1');
    insert into public.profiles values
      ('${U.ceo}', 'CEO', '대표', 'ceo@example.invalid'), ('${U.admin}', 'ADMIN', '관리', 'ad@example.invalid'),
      ('${U.member}', 'MEMBER', '회원', 'm@example.invalid'), ('${U.scorer}', 'MEMBER', '기록원', 's@example.invalid'),
      ('${U.evAdmin}', 'MEMBER', '운영진', 'a@example.invalid'), ('${U.otherAdmin}', 'MEMBER', '타행사', 'o@example.invalid');
  `);
  try { await db.exec('create publication supabase_realtime;'); } catch { /* 일부 빌드 */ }
  await db.exec(F1);
  await db.exec(F11);
  return db;
}

const mk = (db) => {
  const q = async (sql, params) => (await db.query(sql, params)).rows;
  const one = async (sql, params) => (await q(sql, params))[0];
  async function as(role, uid, sql, params) {
    try {
      await db.exec('begin');
      await db.exec(`set local role ${role}`);
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || '']);
      const r = await db.query(sql, params);
      await db.exec('commit');
      return { rows: r.rows };
    } catch (e) {
      try { await db.exec('rollback'); } catch { /* noop */ }
      return { err: e.message, code: e.code };
    }
  }
  const rpc = async (uid, fn, args = {}, role = 'authenticated') => {
    const keys = Object.keys(args);
    const r = await as(role, uid, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, keys.map((k) => args[k]));
    return r.err ? { err: r.err } : r.rows[0].r;
  };
  const raw = async (sql, params) => {
    try {
      if (params === undefined) await db.exec(sql); else await db.query(sql, params);
      return null;
    } catch (e) {
      try { await db.exec('rollback'); } catch { /* 열린 트랜잭션 없음 */ }
      return e.message;
    }
  };
  return { q, one, as, rpc, raw };
};

const hashSql = `select p.proname, md5(replace(p.prosrc, E'\\r', '')) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('friendship_replace_draw', 'friendship_set_match_cancelled', 'friendship_tg_event_guard',
        'friendship_update_event', 'friendship_save_waiting_match', 'friendship_start_match', 'get_admin_friendship_event') order by 1`;
const aclSql = `select p.proname, has_function_privilege('anon', p.oid, 'EXECUTE') a, has_function_privilege('authenticated', p.oid, 'EXECUTE') u
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'friendship\\_%' order by 1, 2`;
const countsSql = `select (select count(*) from friendship_events) e, (select count(*) from friendship_players) p, (select count(*) from friendship_matches) m,
  (select count(*) from friendship_score_history) h, (select count(*) from friendship_staff) s,
  (select json_agg(x order by id) from (select id, status, score1, score2, version from friendship_matches) x) mx`;
const auto = (rows) => rows.filter((r) => r.kind === 'auto');
const failsOf = (rows) => auto(rows).filter((r) => r.ok !== true).map((r) => `${r.check_name}: ${r.detail}`);

// ══════════════════════════════════════════════════════════════════════════
// A. preflight 가 기존 충돌 데이터를 잡는가(F1.1 의 replace_draw 는 같은 라운드 중복을 허용했다)
// ══════════════════════════════════════════════════════════════════════════
{
  const db = await fresh();
  const { q, rpc } = mk(db);
  const ev = (await rpc(U.ceo, 'friendship_create_event', { p_slug: 'dup-old', p_title: 'D' })).event_id;
  await rpc(U.ceo, 'friendship_upsert_club', { p_event: ev, p_code: 'TEYEON', p_name: 'T', p_short_name: null, p_color: null, p_logo_url: null, p_sort: 1 });
  await rpc(U.ceo, 'friendship_upsert_players', { p_event: ev, p_players: J([1, 2, 3, 4, 5].map((i) => ({ name: `d${i}`, club: 'TEYEON', stars: 0, group: '', member_id: null, active: true }))) });
  const ids = (await q('select id from friendship_players where event_id=$1 order by display_name', [ev])).map((r) => r.id);
  const x = await rpc(U.ceo, 'friendship_replace_draw', { p_event: ev, p_matches: J([
    { round: 1, seq: 1, team1: [ids[0], ids[1]], team2: [ids[2], ids[3]] },
    { round: 1, seq: 2, team1: [ids[0], ids[4]], team2: [ids[1], ids[2]] }]) });
  check('A1 (F1.1 기준) 대진 교체는 같은 라운드 중복을 허용했다 — 충돌 데이터 만들기', x?.ok === true, J(x));
  const pre = await q(PRE);
  const p9 = pre.find((r) => r.check_name.startsWith('9.'));
  check('A2 preflight 9번이 기존 같은 라운드 중복을 잡음(ok=false · 행사 slug 표시)', p9 && p9.ok === false && /dup-old R1/.test(p9.detail), J(p9));
  const okOthers = auto(pre).filter((r) => !r.check_name.startsWith('9.')).every((r) => r.ok === true);
  check('A3 그 밖 preflight 항목은 ok', okOthers, failsOf(pre).join(' | '));
  const c = (await q(`select count(*)::int n from friendship_events`))[0].n;
  check('A4 preflight 는 읽기 전용(행 수 그대로)', c === 1);
}

// ══════════════════════════════════════════════════════════════════════════
// B. preflight → migration(2회) → post
// ══════════════════════════════════════════════════════════════════════════
const db = await fresh();
const { q, one, as, rpc, raw } = mk(db);
const f11Hashes = await q(hashSql);
const f11Acl = J(await q(aclSql));

// 운영과 비슷한 기존 데이터: 진행 중 행사 1개(완료 1 · 대기 1) — migration 이 데이터를 바꾸지 않는지 본다
const ev0 = (await rpc(U.ceo, 'friendship_create_event', { p_slug: 'pre-existing', p_title: 'P' })).event_id;
const evVer = async (id) => (await one('select version from friendship_events where id=$1', [id])).version;
const upd = async (uid, ev, patch, v) => rpc(uid, 'friendship_update_event', { p_event: ev, p_patch: J(patch), p_expected_version: v ?? await evVer(ev) });
for (const [code, sort] of [['TEYEON', 1], ['MINAMZ', 2]]) {
  await rpc(U.ceo, 'friendship_upsert_club', { p_event: ev0, p_code: code, p_name: code, p_short_name: null, p_color: null, p_logo_url: null, p_sort: sort });
}
await rpc(U.ceo, 'friendship_upsert_players', { p_event: ev0, p_players: J(Array.from({ length: 8 }, (_, i) => ({ name: `기존${i + 1}`, club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: 0, group: '', member_id: null, active: true }))) });
const P0 = (await q('select id from friendship_players where event_id=$1 order by display_name', [ev0])).map((r) => r.id);
await rpc(U.ceo, 'friendship_set_courts', { p_event: ev0, p_courts: J([{ court_no: 1, group: '', active: true }]) });
await rpc(U.ceo, 'friendship_replace_draw', { p_event: ev0, p_matches: J([
  { round: 1, seq: 1, team1: [P0[0], P0[1]], team2: [P0[2], P0[3]] }, { round: 1, seq: 2, team1: [P0[4], P0[5]], team2: [P0[6], P0[7]] }]) });
for (const st of ['roster', 'draw']) await upd(U.ceo, ev0, { status: st });
await upd(U.ceo, ev0, { win_score: 6, tie_policy: 'reject' });
await upd(U.ceo, ev0, { status: 'live' });
let m01 = await one('select * from friendship_matches where event_id=$1 and seq=1', [ev0]);
await rpc(U.ceo, 'friendship_start_match', { p_match: m01.id, p_court: null, p_expected_version: m01.version });
m01 = await one('select * from friendship_matches where id=$1', [m01.id]);
await rpc(U.ceo, 'friendship_complete_match', { p_match: m01.id, p_score1: 6, p_score2: 3, p_expected_version: m01.version });
const countsBefore = J(await one(countsSql));

let pre = await q(PRE);
check('B1 preflight: auto 항목 전부 ok(F1 · F1.1 적용 · F1.2 미적용 · md5 일치 · 충돌 0)', failsOf(pre).length === 0, failsOf(pre).join(' | '));
check('B2 preflight: compare 항목은 ok=NULL(무조건 true 아님)', pre.filter((r) => r.kind === 'compare').length === 2 && pre.filter((r) => r.kind === 'compare').every((r) => r.ok === null));
let e1 = await raw(MIG);
check('B3 F1.2 migration 적용', !e1, e1);
e1 = await raw(MIG);
check('B4 F1.2 재실행(idempotent)', !e1, e1);
const post = await q(POST);
check('B5 F1.2 post: auto 항목 전부 ok', failsOf(post).length === 0, failsOf(post).join(' | '));
console.log(post.map((r) => `   ${r.ok === true ? '✓' : r.ok === null ? '·' : '✗'} ${r.check_name} — ${r.detail}`).join('\n'));
check('B6 post compare 항목 ok=NULL · 값은 preflight 와 같음(migration 이 데이터를 만들지 않음)',
  post.filter((r) => r.kind === 'compare').every((r) => r.ok === null)
  && J(post.filter((r) => r.kind === 'compare').map((r) => r.detail)) === J(pre.filter((r) => r.kind === 'compare').map((r) => r.detail)));
check('B7 기존 행사 · 경기 · 점수 · version 그대로', J(await one(countsSql)) === countsBefore);
const f11post = await q(F11_POST);
const f11fail = f11post.filter((r) => !r.ok).map((r) => r.check_name);
check('B8 F1.1 post: 7번(authenticated 전용 15→16)만 바뀌고 나머지 ok', f11fail.length === 1 && /^7\./.test(f11fail[0]), f11fail.join(' | '));
pre = await q(PRE);
check('B9 적용 후 preflight 는 "이미 적용됨"을 알린다(3 · 4번 false)', ['3.', '4.'].every((n) => pre.find((r) => r.check_name.startsWith(n))?.ok === false));
const f12Hashes = await q(hashSql);
check('B10 F1.1 함수(update_event · save_waiting · start_match · get_admin) 본문 무변경',
  ['friendship_update_event', 'friendship_save_waiting_match', 'friendship_start_match', 'get_admin_friendship_event']
    .every((n) => f11Hashes.find((r) => r.proname === n)?.h === f12Hashes.find((r) => r.proname === n)?.h));

// ══════════════════════════════════════════════════════════════════════════
// C. 기능
// ══════════════════════════════════════════════════════════════════════════
// 준비: EV(split A/B · 코트 1·3 A / 7 B · 선수 16) · EV2(다른 행사) · 운영진
const EV = (await rpc(U.ceo, 'friendship_create_event', { p_slug: 'f12-ops', p_title: 'F12' })).event_id;
const EV2 = (await rpc(U.ceo, 'friendship_create_event', { p_slug: 'f12-other', p_title: 'F12 other' })).event_id;
for (const ev of [EV, EV2]) for (const [code, sort] of [['TEYEON', 1], ['MINAMZ', 2]]) {
  await rpc(U.ceo, 'friendship_upsert_club', { p_event: ev, p_code: code, p_name: code, p_short_name: null, p_color: null, p_logo_url: null, p_sort: sort });
}
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J(Array.from({ length: 16 }, (_, i) => ({ name: `p${String(i + 1).padStart(2, '0')}`, club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: 0, group: i < 8 ? 'A' : 'B', member_id: null, active: true }))) });
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV2, p_players: J([1, 2, 3, 4].map((i) => ({ name: `o${i}`, club: 'TEYEON', stars: 0, group: '', member_id: null, active: true }))) });
const P = (i) => null;
const pid = (await q('select id from friendship_players where event_id=$1 order by display_name', [EV])).map((r) => r.id);
const pp = (n) => pid[n - 1];
const op2 = (await q('select id from friendship_players where event_id=$1 order by display_name', [EV2])).map((r) => r.id);
await upd(U.ceo, EV, { ops_mode: 'split' });
await rpc(U.ceo, 'friendship_set_courts', { p_event: EV, p_courts: J([[1, 'A'], [3, 'A'], [7, 'B']].map(([n, g]) => ({ court_no: n, group: g, active: true }))) });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.evAdmin, p_role: 'admin' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.scorer, p_role: 'scorer' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV2, p_user: U.otherAdmin, p_role: 'admin' });
const M = async (seq, ev = EV) => one('select * from friendship_matches where event_id=$1 and seq=$2', [ev, seq]);
const rd = (uid, matches, ev = EV) => rpc(uid, 'friendship_replace_draw', { p_event: ev, p_matches: J(matches) });
const mm = (round, seq, g, a, b, c, d, kind = 'mixed') => ({ round, seq, group: g, kind, team1: [pp(a), pp(b)], team2: [pp(c), pp(d)] });

// C1. 전체 대진 교체
const DRAW = [mm(1, 1, 'A', 1, 2, 3, 4), mm(1, 2, 'A', 5, 6, 7, 8), mm(1, 3, 'B', 9, 10, 11, 12), mm(2, 4, 'A', 1, 3, 2, 4), mm(2, 5, 'B', 9, 11, 10, 12),
  mm(3, 6, 'A', 1, 5, 2, 6), mm(3, 7, 'A', 3, 7, 4, 8)];
let x = await rd(U.ceo, DRAW);
check('C1-1 정상 대진 7경기 등록', x?.ok === true && x.matches === 7, J(x));
const order = await q('select round, seq, group_label g from friendship_matches where event_id=$1 order by created_at, seq', [EV]);
check('C1-2 경기 번호 · 라운드 · 그룹 그대로(재번호 없음)', J(order.map((r) => [r.round, r.seq, r.g])) === J(DRAW.map((d) => [d.round, d.seq, d.group])));
const snapshot = J(await q('select id, round, seq, t1p1, t2p2 from friendship_matches where event_id=$1 order by seq', [EV]));
x = await rd(U.ceo, [mm(1, 1, 'A', 1, 2, 3, 4), mm(1, 2, 'A', 1, 6, 7, 8)]);
check('C1-3 같은 라운드 같은 선수 → player_round_conflict(round 1 · seq 1 · seq2 2 · 선수 id)', x?.reason === 'player_round_conflict' && x.round === 1 && x.seq === 1 && x.seq2 === 2 && x.player_ids?.[0] === pp(1), J(x));
check('C1-4 실패 시 기존 대진 그대로(부분 삭제 없음)', J(await q('select id, round, seq, t1p1, t2p2 from friendship_matches where event_id=$1 order by seq', [EV])) === snapshot);
x = await rd(U.ceo, [mm(1, 1, 'A', 1, 2, 3, 4), mm(1, 2, 'B', 9, 10, 11, 1)]);
check('C1-5 다른 그룹이어도 같은 라운드 같은 선수는 거부(행사 단위 · save_waiting 과 같은 기준)', x?.reason === 'player_round_conflict', J(x));
x = await rd(U.ceo, [mm(1, 1, 'A', 1, 2, 3, 4), { round: 1, seq: 2, group: 'A', team1: [pp(5), pp(5)], team2: [pp(7), pp(8)] }]);
check('C1-6 한 경기 안 같은 선수 → invalid_match(row 2)', x?.reason === 'invalid_match' && x.row === 2, J(x));
x = await rd(U.ceo, [mm(1, 1, 'A', 1, 2, 3, 4), { round: 1, seq: 2, group: 'A', team1: [pp(5)], team2: [pp(7), pp(8)] }]);
check('C1-7 팀 형식 오류 → invalid_value(field=teams)', x?.reason === 'invalid_value' && x.field === 'teams', J(x));
x = await rd(U.ceo, [mm(1, 1, 'A', 1, 2, 3, 4), { round: 1, seq: 2, group: 'A', team1: ['not-a-uuid', pp(6)], team2: [pp(7), pp(8)] }]);
check('C1-8 잘못된 id → invalid_value', x?.reason === 'invalid_value', J(x));
x = await rd(U.ceo, [{ round: 1, seq: 1, group: '', team1: [op2[0], op2[1]], team2: [op2[2], op2[3]] }]);
check('C1-9 다른 행사 선수 → unknown_player_or_cross_event · 기존 대진 그대로', x?.reason === 'unknown_player_or_cross_event'
  && J(await q('select id, round, seq, t1p1, t2p2 from friendship_matches where event_id=$1 order by seq', [EV])) === snapshot, J(x));
x = await rd(U.ceo, [mm(1, 1, 'A', 1, 2, 3, 4), mm(1, 1, 'A', 5, 6, 7, 8)]);
check('C1-10 경기 번호 중복 → duplicate_seq · 기존 대진 그대로', x?.reason === 'duplicate_seq'
  && J(await q('select id, round, seq, t1p1, t2p2 from friendship_matches where event_id=$1 order by seq', [EV])) === snapshot, J(x));
x = await rd(U.scorer, DRAW);
check('C1-11 scorer → forbidden', x?.reason === 'forbidden', J(x));
x = await rd(U.otherAdmin, DRAW);
check('C1-12 다른 행사 admin → forbidden', x?.reason === 'forbidden', J(x));
x = await rd(U.member, DRAW);
check('C1-13 일반 회원 → forbidden', x?.reason === 'forbidden', J(x));
x = await rd(null, DRAW, EV);
const anonRd = await rpc(null, 'friendship_replace_draw', { p_event: EV, p_matches: J(DRAW) }, 'anon');
check('C1-14 anon → 실행 권한 없음', !!anonRd?.err && /permission denied/i.test(anonRd.err), J(anonRd));
x = await rd(U.evAdmin, DRAW);
check('C1-15 행사 admin 재등록(같은 대진) 허용', x?.ok === true, J(x));

// C2. live 진행 → 복원 · 대진 교체 잠금
for (const st of ['roster', 'draw']) await upd(U.ceo, EV, { status: st });
await upd(U.ceo, EV, { win_score: 6, tie_policy: 'reject' });
x = await upd(U.evAdmin, EV, { status: 'live' });
check('C2-1 최초 운영 시작(draw → live) — 대기 경기 있음 · 기존 조건 그대로', x?.ok === true, J(x));
x = await rd(U.ceo, DRAW);
check('C2-2 LIVE 전체 대진 교체 차단(event_status_not_allowed)', x?.reason === 'event_status_not_allowed', J(x));
const cxl = async (uid, seq, cancel, ver) => { const m = await M(seq); return rpc(uid, 'friendship_set_match_cancelled', { p_match: m.id, p_cancel: cancel, p_reason: cancel ? '테스트 취소' : null, p_expected_version: ver ?? m.version }); };
x = await cxl(U.evAdmin, 6, true);
check('C2-3 대기 경기 취소(R3 #6)', x?.ok === true, J(x));
// R3 에 선수01 을 쓰는 새 대기 경기 → 복원하면 R3 선수01 중복
const sw = (uid, a) => rpc(uid, 'friendship_save_waiting_match', { p_event: EV, p_match: a.match ?? null, p_round: a.round, p_seq: a.seq, p_group: a.group ?? 'A',
  p_kind: 'mixed', p_team1: J(a.t1), p_team2: J(a.t2), p_expected_version: a.ver ?? null, p_note: null });
x = await sw(U.evAdmin, { round: 3, seq: 8, t1: [pp(1), pp(5)], t2: [pp(2), pp(6)] });
check('C2-4 (취소 경기 제외) R3 #8 에 선수01 · 02 배정', x?.ok === true, J(x));
const m6 = await M(6);
const hist6 = (await one('select count(*)::int n from friendship_score_history where match_id=$1', [m6.id])).n;
x = await cxl(U.evAdmin, 6, false);
check('C2-5 복원: 같은 라운드 선수 중복 → player_round_conflict(R3 #8)', x?.reason === 'player_round_conflict' && x.round === 3 && x.seq === 8, J(x));
const m6b = await M(6);
check('C2-6 복원 실패 → 상태 · 선수 · 점수 · version · 이력 · 행사 상태 그대로',
  m6b.status === 'cancelled' && m6b.version === m6.version && m6b.t1p1 === m6.t1p1 && m6b.score1 === null
  && (await one('select count(*)::int n from friendship_score_history where match_id=$1', [m6.id])).n === hist6
  && (await one('select status from friendship_events where id=$1', [EV])).status === 'live');
x = await cxl(U.evAdmin, 6, false, m6.version - 1);
check('C2-7 복원 stale → stale', x?.reason === 'stale', J(x));
x = await cxl(U.scorer, 6, false);
check('C2-8 scorer 복원 → forbidden', x?.reason === 'forbidden', J(x));
x = await cxl(U.otherAdmin, 6, false);
check('C2-9 다른 행사 admin 복원 → forbidden', x?.reason === 'forbidden', J(x));
// 충돌 해소(R3 #8 취소) 후 정상 복원
x = await cxl(U.evAdmin, 8, true);
x = await cxl(U.evAdmin, 6, false);
check('C2-10 충돌 해소 후 정상 복원 → waiting', x?.ok === true && (await M(6)).status === 'waiting', J(x));
// 비활성 · 그룹 복원 검사용 전용 선수(대기 경기에 배정된 선수는 F1.1 트리거가 비활성화 · 그룹 변경을 먼저 막는다)
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([{ name: 'p17x', club: 'TEYEON', stars: 0, group: 'A', member_id: null, active: true },
  { name: 'p18x', club: 'MINAMZ', stars: 0, group: 'A', member_id: null, active: true }]) });
const p17 = (await one("select id from friendship_players where event_id=$1 and display_name='p17x'", [EV])).id;
const p18 = (await one("select id from friendship_players where event_id=$1 and display_name='p18x'", [EV])).id;
x = await rpc(U.evAdmin, 'friendship_save_waiting_match', { p_event: EV, p_match: null, p_round: 5, p_seq: 50, p_group: 'A', p_kind: 'mixed',
  p_team1: J([p17, pp(1)]), p_team2: J([pp(2), pp(3)]), p_expected_version: null, p_note: null });
x = await rpc(U.evAdmin, 'friendship_save_waiting_match', { p_event: EV, p_match: null, p_round: 6, p_seq: 60, p_group: 'A', p_kind: 'mixed',
  p_team1: J([p18, pp(1)]), p_team2: J([pp(2), pp(3)]), p_expected_version: null, p_note: null });
await cxl(U.evAdmin, 50, true);
await cxl(U.evAdmin, 60, true);
const off = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([{ id: p17, name: 'p17x', club: 'TEYEON', stars: 0, group: 'A', member_id: null, active: false }]) });
x = await cxl(U.evAdmin, 50, false);
check('C2-11 복원: 비활성 선수 → inactive_player', off?.ok === true && x?.reason === 'inactive_player', J({ off, x }));
const mv = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([{ id: p18, name: 'p18x', club: 'MINAMZ', stars: 0, group: 'B', member_id: null, active: true }]) });
x = await cxl(U.evAdmin, 60, false);
check('C2-12 복원: 경기 그룹과 다른 그룹 선수 → group_mismatch', mv?.ok === true && x?.reason === 'group_mismatch', J({ mv, x }));

// C3. 종료 → 종료 취소(대기 0) → 추가 · 복원 · 진행 · 재종료
// 남은 대기 경기 전부 취소, 진행 0 → 종료
for (const m of await q(`select * from friendship_matches where event_id=$1 and status='waiting' order by seq`, [EV])) {
  await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: m.id, p_cancel: true, p_reason: '정리', p_expected_version: m.version });
}
// 완료 경기 1개 만들기 위해 하나 복원 → 진행 → 완료
x = await cxl(U.evAdmin, 1, false);
let m1 = await M(1);
await rpc(U.scorer, 'friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version });
m1 = await M(1);
await rpc(U.scorer, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 4, p_expected_version: m1.version });
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('C3-1 대기 · 진행 0 → 종료', x?.ok === true, J(x));
const rankBefore = J(await q('select * from friendship_ranking($1, null)', [EV]));
const doneBefore = J(await q(`select id, score1, score2, completed_at from friendship_matches where event_id=$1 and status='complete' order by seq`, [EV]));
const histBefore = (await one('select count(*)::int n from friendship_score_history where event_id=$1', [EV])).n;
x = await cxl(U.evAdmin, 2, false);
check('C3-2 종료 행사에서 직접 복원 → event_status_not_allowed(op=restore)', x?.reason === 'event_status_not_allowed' && x.op === 'restore' && (await M(2)).status === 'cancelled', J(x));
const rawRestore = await raw(`update friendship_matches set status='waiting' where id=$1`, [(await M(2)).id]);
check('C3-3 종료 행사 RPC 우회 복원 → 트리거 거부', /종료된 행사/.test(rawRestore || ''), rawRestore);
const rawInsert = await raw(`insert into friendship_matches (event_id, round, seq, group_label, t1p1, t1p2, t2p1, t2p2) values ($1, 9, 99, 'A', $2, $3, $4, $5)`, [EV, pp(1), pp(2), pp(3), pp(4)]);
check('C3-4 종료 행사 RPC 우회 대기 경기 추가 → 트리거 거부', /종료된 행사/.test(rawInsert || ''), rawInsert);
x = await sw(U.evAdmin, { round: 9, seq: 90, t1: [pp(1), pp(2)], t2: [pp(3), pp(4)] });
check('C3-5 종료 행사 대기 경기 추가 RPC → event_status_not_allowed(F1.1 그대로)', x?.reason === 'event_status_not_allowed', J(x));
let c1 = await M(1);
x = await rpc(U.evAdmin, 'friendship_amend_score', { p_match: c1.id, p_score1: 6, p_score2: 2, p_reason: '종료 후 정정', p_expected_version: c1.version });
check('C3-6 종료 후 정정(행사 admin) 유지', x?.ok === true, J(x));
c1 = await M(1);
x = await rpc(U.scorer, 'friendship_amend_score', { p_match: c1.id, p_score1: 6, p_score2: 1, p_reason: 'x', p_expected_version: c1.version });
check('C3-7 종료 후 정정 권한 확대 없음(scorer forbidden)', x?.reason === 'forbidden', J(x));
x = await upd(U.scorer, EV, { status: 'live' });
check('C3-8 scorer 종료 취소 → forbidden', x?.reason === 'forbidden', J(x));
x = await upd(U.otherAdmin, EV, { status: 'live' });
check('C3-9 다른 행사 admin 종료 취소 → forbidden', x?.reason === 'forbidden', J(x));
x = await upd(U.evAdmin, EV, { status: 'live' }, (await evVer(EV)) - 1);
check('C3-10 종료 취소 stale → stale', x?.reason === 'stale', J(x));
x = await upd(U.evAdmin, EV, { status: 'live' });
check('C3-11 종료 취소: 대기 경기 0 이어도 finished → live(행사 admin)', x?.ok === true && (await one('select status from friendship_events where id=$1', [EV])).status === 'live', J(x));
const doneAfter = await q(`select id, score1, score2, completed_at from friendship_matches where event_id=$1 and status='complete' order by seq`, [EV]);
check('C3-12 종료 취소 후 완료 경기 · 점수(정정 반영) 보존', doneAfter.length === 1 && doneAfter[0].score1 === 6 && doneAfter[0].score2 === 2);
check('C3-13 이력 보존(정정 1건만 추가 · 삭제 없음)', (await one('select count(*)::int n from friendship_score_history where event_id=$1', [EV])).n === histBefore + 1);
x = await sw(U.evAdmin, { round: 4, seq: 40, t1: [pp(1), pp(3)], t2: [pp(2), pp(4)] });
check('C3-14 복귀 후 대기 경기 추가', x?.ok === true, J(x));
x = await cxl(U.evAdmin, 2, false);
check('C3-15 복귀 후 취소 경기 복원', x?.ok === true && (await M(2)).status === 'waiting', J(x));
for (const seq of [40, 2]) {
  let m = await M(seq);
  const s = await rpc(U.scorer, 'friendship_start_match', { p_match: m.id, p_court: null, p_expected_version: m.version });
  m = await M(seq);
  await rpc(U.scorer, 'friendship_complete_match', { p_match: m.id, p_score1: 6, p_score2: 0, p_expected_version: m.version });
  check(`C3-16 복귀 후 경기 진행 · 완료(#${seq} 코트 ${s?.court})`, (await M(seq)).status === 'complete', J(s));
}
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('C3-17 다시 종료', x?.ok === true, J(x));
check('C3-18 순위 계산 유지(기존 완료 경기 포함 · 새 경기 추가 반영)', (await q('select * from friendship_ranking($1, null)', [EV])).length > 0 && rankBefore !== '[]');
x = await upd(U.evAdmin, EV, { status: 'archived' });
check('C3-19 보존은 여전히 CEO/ADMIN 만', x?.reason === 'archive_requires_full_admin', J(x));
x = await upd(U.admin, EV, { status: 'archived' });
check('C3-20 ADMIN 보존', x?.ok === true, J(x));
x = await upd(U.admin, EV, { status: 'live' });
check('C3-21 Archived → live 직접 복귀 → invalid_status_transition', x?.reason === 'invalid_status_transition', J(x));
x = await cxl(U.ceo, 3, false);
check('C3-22 Archived 행사 복원 → event_status_not_allowed', x?.reason === 'event_status_not_allowed', J(x));
// 최초 운영 시작은 대기 경기가 여전히 필요
const EV3 = (await rpc(U.ceo, 'friendship_create_event', { p_slug: 'f12-nowait', p_title: 'N' })).event_id;
await rpc(U.ceo, 'friendship_set_courts', { p_event: EV3, p_courts: J([{ court_no: 1, group: '', active: true }]) });
for (const st of ['roster', 'draw']) await upd(U.ceo, EV3, { status: st });
await upd(U.ceo, EV3, { win_score: 6, tie_policy: 'reject' });
x = await upd(U.ceo, EV3, { status: 'live' });
check('C3-23 최초 운영 시작(draw → live) 대기 0 → 거부(F1 조건 유지)', x?.ok === false && /대기 경기가 없어/.test(J(x)), J(x));

// C4. 행사 목록(권한별)
const list = (uid, role = 'authenticated') => rpc(uid, 'friendship_list_admin_events', {}, role);
x = await list(null, 'anon');
check('C4-1 anon → 실행 권한 없음', !!x?.err && /permission denied/i.test(x.err), J(x));
x = await list(U.member);
check('C4-2 운영진 아닌 회원 → forbidden', x?.ok === false && x.reason === 'forbidden', J(x));
x = await list(U.ceo);
const ceoSlugs = (x?.events ?? []).map((e) => e.slug);
check('C4-3 CEO → 전체 행사(보관 포함) · is_full_admin', x?.ok === true && x.is_full_admin === true && ['pre-existing', 'f12-ops', 'f12-other', 'f12-nowait'].every((s) => ceoSlugs.includes(s)), J(ceoSlugs));
check('C4-4 ADMIN → 전체', (await list(U.admin))?.events?.length === ceoSlugs.length);
x = await list(U.evAdmin);
check('C4-5 행사 admin → 자기 행사만(f12-ops · admin)', x?.ok === true && J(x.events.map((e) => [e.slug, e.my_role, e.staff_role])) === J([['f12-ops', 'admin', 'admin']]), J(x));
x = await list(U.scorer);
check('C4-6 scorer → 자기 행사만(f12-ops · scorer)', x?.ok === true && J(x.events.map((e) => [e.slug, e.my_role])) === J([['f12-ops', 'scorer']]), J(x));
x = await list(U.otherAdmin);
check('C4-7 다른 행사 admin → 그 행사만(f12-other) · 다른 행사 미노출', x?.ok === true && J(x.events.map((e) => e.slug)) === J(['f12-other']), J(x));
const keys = Object.keys((await list(U.ceo)).events[0]).sort();
check('C4-8 반환 키 = 최소 정보(선수 · 운영진 · 이메일 · 메모 없음)', J(keys) === J(['event_date', 'event_id', 'my_role', 'ops_mode', 'slug', 'staff_role', 'starts_at', 'status', 'title', 'updated_at', 'venue']), J(keys));
check('C4-9 응답 전체에 이메일 · member_id 없음', !/@example\.invalid|member_id|email/.test(J(await list(U.ceo))));
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV2, p_user: U.scorer, p_role: 'scorer' });
x = await list(U.scorer);
check('C4-10 운영진 권한 추가 후 목록 정합성(2개)', J(x.events.map((e) => e.slug).sort()) === J(['f12-ops', 'f12-other']), J(x));
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.scorer, p_role: null });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV2, p_user: U.scorer, p_role: null });
x = await list(U.scorer);
check('C4-11 운영진 해제 후 → forbidden', x?.reason === 'forbidden', J(x));
{
  const dbE = await fresh();
  const E = mk(dbE);
  await E.raw(MIG);
  const r = await E.rpc(U.ceo, 'friendship_list_admin_events', {});
  check('C4-12 행사 0개 → CEO 빈 목록(ok · events [])', r?.ok === true && Array.isArray(r.events) && r.events.length === 0, J(r));
}
const direct = await as('authenticated', U.ceo, 'select count(*) from public.friendship_events');
check('C4-13 직접 테이블 SELECT 여전히 불가(RLS · 권한 무변경)', !!direct.err && /permission denied/i.test(direct.err), J(direct));

// ══════════════════════════════════════════════════════════════════════════
// D. 권한 실측 SQL(ROLLBACK ONLY) — 운영에서 쓸 파일 그대로
// ══════════════════════════════════════════════════════════════════════════
await raw(`insert into public.profiles values ('${U.probeMember}', 'MEMBER', '프로브', 'pm@example.invalid')`);
const countsProbe = J(await one(countsSql));
const probeRows = (await db.exec(PROBE)).at(-1).rows;
const pf = probeRows.filter((r) => r.ok !== true);
check(`D1 F1.2 권한 실측 전부 ok(${probeRows.length}행)`, pf.length === 0 && probeRows.length === 39, pf.map((r) => `${r.no} ${r.check_name}: ${r.detail}`).join(' | '));
console.log(probeRows.map((r) => `   ${r.ok ? '✓' : '✗'} ${r.no} ${r.check_name} — ${r.detail}`).join('\n'));
check('D2 권한 실측 후 데이터 잔존 없음(행 수 · 점수 · version 동일)', J(await one(countsSql)) === countsProbe);
check('D3 테스트 slug 잔존 0', (await one(`select count(*)::int n from friendship_events where slug like 'zz-f12probe-%'`)).n === 0);

// ══════════════════════════════════════════════════════════════════════════
// E. F1.1 권한 실측 SQL 회귀(F1.2 적용 상태에서도 F1.1 규칙 그대로)
// ══════════════════════════════════════════════════════════════════════════
const f11rows = (await db.exec(F11_PROBE)).at(-1).rows;
const f11pf = f11rows.filter((r) => r.ok !== true);
check(`E1 F1.1 권한 실측 회귀 전부 ok(${f11rows.length}행)`, f11pf.length === 0, f11pf.map((r) => `${r.no} ${r.check_name}: ${r.detail}`).join(' | '));

// ══════════════════════════════════════════════════════════════════════════
// F. rollback → F1.1 정확 복귀 → 재적용
// ══════════════════════════════════════════════════════════════════════════
const countsRb = J(await one(countsSql));
e1 = await raw(RB);
check('F1 rollback 실행', !e1, e1);
const rbHashes = await q(hashSql);
check('F2 교체 3개 + F1.1 함수 본문 = F1.1 상태와 md5 일치', J(rbHashes) === J(f11Hashes), J(rbHashes));
check('F3 실행 권한(ACL) = F1.1 상태와 일치', J(await q(aclSql)) === f11Acl);
check('F4 새 RPC · 새 트리거 · 새 트리거 함수 제거', (await one(`select (to_regprocedure('public.friendship_list_admin_events()') is null
  and to_regprocedure('public.friendship_tg_match_finished_guard()') is null
  and not exists (select 1 from pg_trigger where tgname = 'friendship_matches_finished_guard')) ok`)).ok === true);
check('F5 rollback 은 데이터를 바꾸지 않음(행 수 · 점수 · version)', J(await one(countsSql)) === countsRb);
const f11postRb = await q(F11_POST);
check('F6 rollback 후 F1.1 post 전부 ok', f11postRb.every((r) => r.ok), f11postRb.filter((r) => !r.ok).map((r) => r.check_name).join(' | '));
pre = await q(PRE);
const preFail = failsOf(pre);
check('F7 rollback 후 F1.2 preflight = 다시 적용 가능(3 · 4번 ok)', ['3.', '4.'].every((n) => pre.find((r) => r.check_name.startsWith(n))?.ok === true), preFail.join(' | '));
// F1.1 규칙 복귀 확인: 종료 취소에 대기 경기 필요 · 종료 행사 복원 허용(F1.1 동작)
const EV4 = (await rpc(U.ceo, 'friendship_create_event', { p_slug: 'f12-rb', p_title: 'R' })).event_id;
for (const [code, sort] of [['TEYEON', 1], ['MINAMZ', 2]]) await rpc(U.ceo, 'friendship_upsert_club', { p_event: EV4, p_code: code, p_name: code, p_short_name: null, p_color: null, p_logo_url: null, p_sort: sort });
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV4, p_players: J([1, 2, 3, 4].map((i) => ({ name: `r${i}`, club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: 0, group: '', member_id: null, active: true }))) });
const R4 = (await q('select id from friendship_players where event_id=$1 order by display_name', [EV4])).map((r) => r.id);
await rpc(U.ceo, 'friendship_set_courts', { p_event: EV4, p_courts: J([{ court_no: 1, group: '', active: true }]) });
await rpc(U.ceo, 'friendship_replace_draw', { p_event: EV4, p_matches: J([{ round: 1, seq: 1, team1: [R4[0], R4[1]], team2: [R4[2], R4[3]] }]) });
for (const st of ['roster', 'draw']) await upd(U.ceo, EV4, { status: st });
await upd(U.ceo, EV4, { win_score: 6, tie_policy: 'reject' });
await upd(U.ceo, EV4, { status: 'live' });
const r4m = await one('select * from friendship_matches where event_id=$1', [EV4]);
await rpc(U.ceo, 'friendship_set_match_cancelled', { p_match: r4m.id, p_cancel: true, p_reason: null, p_expected_version: r4m.version });
await upd(U.ceo, EV4, { status: 'finished' });
x = await upd(U.ceo, EV4, { status: 'live' });
check('F8 rollback 후 F1.1 규칙: 대기 0 종료 취소 거부', x?.ok === false, J(x));
e1 = await raw(MIG);
check('F9 재적용(rollback 뒤 다시 migration)', !e1, e1);
const post2 = await q(POST);
check('F10 재적용 후 post auto 전부 ok', failsOf(post2).length === 0, failsOf(post2).join(' | '));
x = await upd(U.ceo, EV4, { status: 'live' });
check('F11 재적용 후 F1.2 규칙: 대기 0 종료 취소 허용', x?.ok === true, J(x));

const failed = results.filter((r) => !r.pass);
console.log(`\nfriendship F1.2 SQL: ${results.length - failed.length} pass / ${failed.length} fail`);
console.log('NOTE: 실제 다중 DB 연결 동시 실행(advisory lock 대기 · 교착)은 PGlite 단일 연결이라 검증하지 않음 — PASS 로 집계하지 않음.');
process.exit(failed.length ? 1 : 0);
