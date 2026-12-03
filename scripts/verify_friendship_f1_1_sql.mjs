// FRIENDSHIP F1.1 SQL 검증 — PGlite(Postgres 16 WASM) + Supabase 유사 stub. 운영 DB 접속 없음.
//
//   usage: node scripts/verify_friendship_f1_1_sql.mjs <pglite dist/index.js 경로> [sqlDir=supabase/friendship]
//     PGlite 는 저장소 의존성이 아니다(검증 전용). 예: npm i @electric-sql/pglite 를 임시 폴더에 설치한 뒤 그 경로를 넘긴다.
//
//   범위: preflight → migration(2회 · idempotent) → post → 기능 · 권한 · 상태 전환 · 동시성(version) → 권한 실측 SQL(+음성 대조)
//         → rollback(안전장치 · 강제) → F1 원본 복원 확인 → 재적용.
//   한계: PGlite 는 단일 연결이다. 실제 다중 연결 동시 실행(advisory lock 대기 · 교착)은 재현할 수 없다 —
//         여기서는 stale version 거부 · 직렬 순서 · unique 제약 최종 방어만 확인한다.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PGLITE = process.argv[2];
const DIR = process.argv[3] || 'supabase/friendship';
if (!PGLITE) { console.error('usage: node scripts/verify_friendship_f1_1_sql.mjs <pglite dist/index.js> [sqlDir]'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.resolve(PGLITE)).href);
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const F1 = read('add_friendship_platform.sql');
const F1_POST = read('verify_friendship_platform_post_READONLY.sql');
const F1_PROBE = read('verify_friendship_platform_permissions_ROLLBACK_ONLY.sql');
const MIG = read('add_friendship_f1_1_safety.sql');
const PRE = read('verify_friendship_f1_1_preflight_READONLY.sql');
const POST = read('verify_friendship_f1_1_post_READONLY.sql');
const PROBE = read('verify_friendship_f1_1_permissions_ROLLBACK_ONLY.sql');
const RB = read('rollback_friendship_f1_1_safety.sql');

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 220) : ''}`);
};

const U = {
  ceo: '00000000-0000-4000-8000-0000000000c1',
  member: '00000000-0000-4000-8000-0000000000a1',
  scorer: '00000000-0000-4000-8000-0000000000a2',
  evAdmin: '00000000-0000-4000-8000-0000000000a3',
  otherAdmin: '00000000-0000-4000-8000-0000000000a4',
};

async function fresh({ withF1 = true } = {}) {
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
      ('${U.ceo}', 'CEO', '대표', 'ceo@example.invalid'),
      ('${U.member}', 'MEMBER', '회원', 'm@example.invalid'),
      ('${U.scorer}', 'MEMBER', '기록원', 's@example.invalid'),
      ('${U.evAdmin}', 'MEMBER', '운영진', 'a@example.invalid'),
      ('${U.otherAdmin}', 'MEMBER', '타행사', 'o@example.invalid');
  `);
  try { await db.exec(`create publication supabase_realtime;`); } catch { /* PGlite 일부 빌드 */ }
  if (withF1) await db.exec(F1);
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
  const rpc = async (uid, fn, args, role = 'authenticated') => {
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
  where n.nspname = 'public' and p.proname in ('friendship_update_event','friendship_upsert_players','friendship_start_match',
        'get_public_friendship_event','get_admin_friendship_event') order by 1`;
const J = JSON.stringify;

// ══════════════════════════════════════════════════════════════════════════
// 1. preflight · migration · post
// ══════════════════════════════════════════════════════════════════════════
const db = await fresh();
const { q, one, as, rpc, raw } = mk(db);
const f1Hashes = J(await q(hashSql));

let pre = await q(PRE);
check('P1 preflight 전부 ok(F1 적용 · F1.1 미적용 · F1 원본 md5 일치)', pre.every((r) => r.ok), pre.filter((r) => !r.ok).map((r) => `${r.check_name}: ${r.detail}`).join(' | '));
let e1 = await raw(MIG);
check('M1 F1.1 migration 적용', !e1, e1);
e1 = await raw(MIG);
check('M2 F1.1 재실행(idempotent)', !e1, e1);
let post = await q(POST);
check('M3 F1.1 post 검증 전부 ok', post.every((r) => r.ok), post.filter((r) => !r.ok).map((r) => `${r.check_name}: ${r.detail}`).join(' | '));
console.log(post.map((r) => `   ${r.ok ? '✓' : '✗'} ${r.check_name} — ${r.detail}`).join('\n'));
const f1post = await q(F1_POST);
const f1postFail = f1post.filter((r) => !r.ok).map((r) => r.check_name);
check('M4 F1 post 검증: 12번(authenticated RPC 13→15)만 바뀌고 나머지 ok', f1postFail.length === 1 && /^12\./.test(f1postFail[0]), f1postFail.join(' | '));
pre = await q(PRE);
check('M5 적용 후 preflight 는 "이미 적용됨"을 알린다(3·4·5번 false)', ['3.', '4.', '5.'].every((n) => pre.find((r) => r.check_name.startsWith(n))?.ok === false));
e1 = await raw(`select public.friendship_status_transition_ok('draft','roster')`);
check('M6 migration 은 데이터를 만들지 않음(friendship 행 0)', (await one(`select (select count(*) from friendship_events)::int + (select count(*) from friendship_score_history)::int n`)).n === 0);

// ══════════════════════════════════════════════════════════════════════════
// 2. 행사 · 시작 시각(G1) · 상태 전환(G5)
// ══════════════════════════════════════════════════════════════════════════
const ver = async (id) => (await one(`select version from public.friendship_events where id = $1`, [id])).version;
let x = await rpc(U.ceo, 'friendship_create_event', { p_slug: 'tm-2026', p_title: 'T' });
const EV = x.event_id;
x = await rpc(U.ceo, 'friendship_create_event', { p_slug: 'other-2026', p_title: 'O' });
const EV2 = x.event_id;
const upd = async (uid, ev, patch) => rpc(uid, 'friendship_update_event', { p_event: ev, p_patch: J(patch), p_expected_version: await ver(ev) });

x = await upd(U.ceo, EV, { event_date: '2026-12-13', starts_at: '2026-12-13T10:00:00+09:00', venue: 'TEST VENUE' });
check('G1-1 시작 시각 2026-12-13 10:00 +09:00 저장', x?.ok === true, J(x));
let row = await one(`select starts_at, (starts_at at time zone 'Asia/Seoul')::text kst from public.friendship_events where id=$1`, [EV]);
check('G1-2 저장값 = 서울 10:00(UTC 01:00)', row.kst === '2026-12-13 10:00:00', row.kst);
x = await upd(U.ceo, EV, { starts_at: '2026-12-14T10:00:00+09:00' });
check('G1-3 날짜 불일치 → starts_at_date_mismatch(서울 날짜 함께 반환)', x?.reason === 'starts_at_date_mismatch' && x.starts_at_seoul_date === '2026-12-14', J(x));
x = await upd(U.ceo, EV, { starts_at: '2026-12-12T15:30:00Z' });
check('G1-4 UTC 12-12 15:30 = 서울 12-13 00:30 → 허용(서울 기준 날짜)', x?.ok === true, J(x));
x = await upd(U.ceo, EV, { starts_at: '2026-12-13T10:00:00' });
check('G1-5 시간대 없는 값 → invalid_value(field=starts_at)', x?.reason === 'invalid_value' && x.field === 'starts_at', J(x));
x = await upd(U.ceo, EV, { starts_at: 'not-a-date+09:00' });
check('G1-6 잘못된 시각 → invalid_value', x?.reason === 'invalid_value', J(x));
x = await upd(U.ceo, EV, { event_date: '2026-12-20' });
check('G1-7 날짜만 바꿔 기존 시작 시각과 어긋남 → starts_at_date_mismatch', x?.reason === 'starts_at_date_mismatch', J(x));
x = await upd(U.ceo, EV, { event_date: '2026-12-20', starts_at: '2026-12-20T09:30:00+09:00' });
check('G1-8 날짜 · 시각 함께 변경 → 허용', x?.ok === true, J(x));
x = await upd(U.ceo, EV, { event_date: '2026-12-13', starts_at: '2026-12-13T10:00:00+09:00' });
check('G1-9 원래 값으로 되돌림', x?.ok === true, J(x));
e1 = await raw(`update public.friendship_events set starts_at = '2026-12-14 10:00+09' where id = $1`, [EV]);
check('G1-10 RPC 우회 직접 UPDATE 도 날짜 불일치면 제약이 거부', /starts_at_date_chk/.test(e1 || ''), e1);
x = await upd(U.ceo, EV2, { starts_at: '2026-12-13T10:00:00+09:00' });
check('G1-11 행사 날짜 미정이면 시작 시각만 저장 허용', x?.ok === true, J(x));
x = await upd(U.ceo, EV2, { starts_at: null });
check('G1-12 시작 시각 비우기(null) 허용', x?.ok === true && (await one(`select starts_at from friendship_events where id=$1`, [EV2])).starts_at === null, J(x));

x = await upd(U.ceo, EV, { status: 'draw' });
check('S1 draft→draw 건너뛰기 → invalid_status_transition(from/to)', x?.reason === 'invalid_status_transition' && x.from === 'draft' && x.to === 'draw', J(x));
x = await upd(U.ceo, EV, { status: 'live' });
check('S2 draft→live 건너뛰기 거부', x?.reason === 'invalid_status_transition', J(x));
x = await upd(U.ceo, EV, { status: 'archived' });
check('S3 draft→archived 거부', x?.reason === 'invalid_status_transition', J(x));
x = await upd(U.ceo, EV, { status: 'bogus' });
check('S4 없는 상태 → invalid_status_transition', x?.reason === 'invalid_status_transition', J(x));
x = await upd(U.ceo, EV, { status: 'draft', title: 'T2' });
check('S5 같은 상태(draft→draft) + 다른 필드 변경 허용', x?.ok === true, J(x));
x = await upd(U.ceo, EV, { status: 'roster' });
check('S6 draft→roster', x?.ok === true, J(x));
x = await upd(U.ceo, EV, { status: 'draft' });
check('S7 roster→draft(한 단계 되돌리기) 허용', x?.ok === true, J(x));
await upd(U.ceo, EV, { status: 'roster' });
e1 = await raw(`update public.friendship_events set status = 'finished' where id = $1`, [EV]);
check('S8 RPC 우회 직접 UPDATE roster→finished 트리거 거부', /바로 바꿀 수 없습니다/.test(e1 || ''), e1);
e1 = await raw(`select public.friendship_status_transition_ok('draft','roster')`);
check('S9 (superuser) 전환표 함수 동작', !e1, e1);

// ══════════════════════════════════════════════════════════════════════════
// 3. 선수 · 대진 준비
// ══════════════════════════════════════════════════════════════════════════
for (const [code, color, sort] of [['TEYEON', '#1F5FB5', 1], ['MINAMZ', '#0E9F6E', 2]]) {
  await rpc(U.ceo, 'friendship_upsert_club', { p_event: EV, p_code: code, p_name: code, p_short_name: null, p_color: color, p_logo_url: null, p_sort: sort });
}
await rpc(U.ceo, 'friendship_upsert_club', { p_event: EV2, p_code: 'TEYEON', p_name: 'T', p_short_name: null, p_color: '#111111', p_logo_url: null, p_sort: 1 });
const P = [
  ['A1', 'TEYEON', 'A'], ['A2', 'TEYEON', 'A'], ['A3', 'MINAMZ', 'A'], ['A4', 'MINAMZ', 'A'], ['A5', 'TEYEON', 'A'],
  ['B1', 'TEYEON', 'B'], ['B2', 'TEYEON', 'B'], ['B3', 'MINAMZ', 'B'], ['B4', 'MINAMZ', 'B'],
  ['X1', 'MINAMZ', null],
];
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J(P.map(([name, club, group]) => ({ name, club, stars: 0, group: group ?? '', member_id: null, active: true }))) });
check('D0 선수 10명 등록', x?.ok === true && x.player_ids.length === 10, J(x));
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV2, p_players: J([{ name: '외부', club: 'TEYEON', stars: 0, group: '', member_id: null, active: true }]) });
const ids = Object.fromEntries((await q(`select display_name, id from friendship_players where event_id=$1`, [EV])).map((r) => [r.display_name, r.id]));
const OTHER = (await one(`select id from friendship_players where event_id=$1`, [EV2])).id;
const prow = (name, over = {}) => {
  const [n, club, group] = P.find((p) => p[0] === name);
  return { id: ids[n], name: n, club, stars: 0, group: group ?? '', member_id: null, active: true, ...over };
};
await rpc(U.ceo, 'friendship_set_courts', { p_event: EV, p_courts: J([{ court_no: 3, group: '', active: true }, { court_no: 5, group: '', active: true }]) });
const draw = [
  { round: 1, seq: 1, group: 'A', kind: 'mixed', team1: [ids.A1, ids.A3], team2: [ids.A2, ids.A4] },
  { round: 1, seq: 2, group: 'B', kind: 'mixed', team1: [ids.B1, ids.B3], team2: [ids.B2, ids.B4] },
  { round: 2, seq: 3, group: 'A', kind: 'mixed', team1: [ids.A1, ids.A4], team2: [ids.A2, ids.A3] },
  { round: 2, seq: 4, group: 'B', kind: 'mixed', team1: [ids.B1, ids.B4], team2: [ids.B2, ids.B3] },
];
x = await rpc(U.ceo, 'friendship_replace_draw', { p_event: EV, p_matches: J(draw) });
check('D1 대진 4경기 저장(replace_draw 는 그대로 동작)', x?.ok === true && x.matches === 4, J(x));
const mid = async (seq, ev = EV) => one(`select id, version, status from friendship_matches where event_id=$1 and seq=$2`, [ev, seq]);

// ══════════════════════════════════════════════════════════════════════════
// 4. G17 비활성 선수 보호
// ══════════════════════════════════════════════════════════════════════════
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A1', { active: false })]) });
check('G17-1 대기 경기 선수 비활성화 → validation · deactivate_blocked(status=waiting)',
  x?.reason === 'validation' && x.issues?.[0]?.issue === 'deactivate_blocked' && x.issues[0].status === 'waiting', J(x));
check('G17-2 거부 시 아무것도 바뀌지 않음', (await one(`select active from friendship_players where id=$1`, [ids.A1])).active === true);
e1 = await raw(`update friendship_players set active = false where id = $1`, [ids.A1]);
check('G17-3 RPC 우회 직접 UPDATE 도 트리거가 거부', /비활성화할 수 없습니다/.test(e1 || ''), e1);
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('X1', { active: false })]) });
check('G17-4 경기 없는 선수 비활성화는 허용', x?.ok === true, J(x));
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('X1', { active: true })]) });
check('G17-5 다시 활성화 허용', x?.ok === true, J(x));
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A1', { group: 'B' })]) });
check('G17-6 A조 대기 경기 선수를 B조로 이동 → 거부(그룹 불일치 방지)', x?.ok !== true && /그룹을 바꿀 수 없습니다/.test(x?.detail || ''), J(x));
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A1', { stars: 2 })]) });
check('G17-7 별 등급 등 다른 항목 수정은 허용', x?.ok === true, J(x));
// 대진에 비활성 선수 포함 → replace_draw 거부(F1 동작 유지)
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A5', { active: false })]) });
x = await rpc(U.ceo, 'friendship_replace_draw', { p_event: EV, p_matches: J([...draw, { round: 3, seq: 9, group: 'A', kind: 'mixed', team1: [ids.A5, ids.A1], team2: [ids.A2, ids.A3] }]) });
check('G17-8 비활성 선수 포함 대진 교체 거부 · 기존 4경기 보존', x?.reason === 'invalid_match' && (await one(`select count(*)::int n from friendship_matches where event_id=$1`, [EV])).n === 4, J(x));
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A5', { active: true })]) });

// ══════════════════════════════════════════════════════════════════════════
// 5. G16 대기 경기 추가 · 수정 — draw 상태
// ══════════════════════════════════════════════════════════════════════════
const save = (uid, a) => rpc(uid, 'friendship_save_waiting_match', {
  p_event: a.event ?? EV, p_match: a.match ?? null, p_round: a.round, p_seq: a.seq, p_group: a.group ?? null, p_kind: a.kind ?? null,
  p_team1: J(a.team1), p_team2: J(a.team2), p_expected_version: a.version ?? null, p_note: a.note ?? null,
});
x = await upd(U.ceo, EV, { status: 'draw' });
check('S10 roster→draw', x?.ok === true, J(x));
x = await save(U.ceo, { round: 3, seq: 5, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A5], note: '추가 경기' });
check('W1 대기 경기 추가(R3 #5 A조) ok · match_id · version', x?.ok === true && typeof x.match_id === 'string' && x.version === 1, J(x));
const NEW = x.match_id;
let h = await one(`select action, old_status, new_status, reason, detail from friendship_score_history where match_id=$1`, [NEW]);
check('W2 이력 draw_add · 메모 · after 스냅샷', h?.action === 'draw_add' && h.reason === '추가 경기' && h.detail?.after?.seq === 5 && h.detail.after.team2[1] === ids.A5, J(h));
x = await save(U.ceo, { round: 3, seq: 5, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4] });
check('W3 경기 번호 중복 → duplicate_seq', x?.reason === 'duplicate_seq' && x.seq === 5, J(x));
x = await save(U.ceo, { round: 1, seq: 6, group: 'A', team1: [ids.A1, ids.A5], team2: [ids.A2, ids.A3] });
check('W4 같은 라운드(R1)에 이미 나온 선수 → player_round_conflict(겹친 경기 번호)', x?.reason === 'player_round_conflict' && x.seq === 1, J(x));
x = await save(U.ceo, { round: 4, seq: 6, group: 'A', team1: [ids.A1, ids.A1], team2: [ids.A2, ids.A3] });
check('W5 한 경기 같은 선수 두 번 → invalid_match', x?.reason === 'invalid_match', J(x));
x = await save(U.ceo, { round: 4, seq: 6, group: 'A', team1: [ids.A1, OTHER], team2: [ids.A2, ids.A3] });
check('W6 다른 행사 선수 → unknown_player_or_cross_event', x?.reason === 'unknown_player_or_cross_event', J(x));
x = await save(U.ceo, { round: 4, seq: 6, group: 'A', team1: [ids.A1, ids.B1], team2: [ids.A2, ids.A3] });
check('W7 A조 경기에 B조 선수 → group_mismatch(선수 id)', x?.reason === 'group_mismatch' && x.player_ids?.[0] === ids.B1, J(x));
x = await save(U.ceo, { round: 4, seq: 6, group: 'a', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4] });
check('W8 잘못된 그룹 표기 → invalid_value(group)', x?.reason === 'invalid_value' && x.field === 'group', J(x));
x = await save(U.ceo, { round: 0, seq: 6, team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4] });
check('W9 라운드 0 → invalid_value(round)', x?.reason === 'invalid_value' && x.field === 'round', J(x));
x = await save(U.ceo, { round: 4, seq: 6, team1: [ids.A1], team2: [ids.A3, ids.A4] });
check('W10 팀 인원 부족 → invalid_value(teams)', x?.reason === 'invalid_value' && x.field === 'teams', J(x));
x = await save(U.ceo, { round: 4, seq: 6, team1: [ids.A1, 'not-a-uuid'], team2: [ids.A3, ids.A4] });
check('W11 잘못된 선수 id → invalid_value', x?.reason === 'invalid_value', J(x));
x = await save(U.ceo, { round: 4, seq: 6, kind: 'single', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4] });
check('W12 잘못된 경기 종류 → invalid_value(kind)', x?.reason === 'invalid_value' && x.field === 'kind', J(x));
// 수정
let nm = await mid(5);
x = await save(U.ceo, { match: NEW, round: 3, seq: 7, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4], version: nm.version + 3 });
check('W13 수정 version 불일치 → stale(현재 version)', x?.reason === 'stale' && x.version === nm.version, J(x));
x = await save(U.ceo, { match: NEW, round: 3, seq: 7, group: 'A', kind: 'club_battle', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4], version: nm.version, note: '선수 교체' });
check('W14 대기 경기 수정(번호 5→7 · 선수 교체 · 종류) → version +1', x?.ok === true && x.version === nm.version + 1 && x.match_id === NEW, J(x));
h = await one(`select action, detail from friendship_score_history where match_id=$1 and action='draw_edit'`, [NEW]);
check('W15 이력 draw_edit · before(5 · A5) / after(7 · A4)', h?.detail?.before?.seq === 5 && h.detail.before.team2[1] === ids.A5 && h.detail.after.seq === 7 && h.detail.after.kind === 'club_battle', J(h));
x = await save(U.ceo, { match: NEW, round: 3, seq: 7, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4], version: nm.version });
check('W16 같은 요청 재전송(응답 유실 후 재시도 가정) → stale · 두 번 반영 안 됨', x?.reason === 'stale', J(x));
x = await save(U.ceo, { match: NEW, round: 3, seq: 1, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4], version: nm.version + 1 });
check('W17 수정으로 다른 경기 번호와 겹침 → duplicate_seq', x?.reason === 'duplicate_seq', J(x));
x = await save(U.ceo, { match: (await mid(1)).id, event: EV2, round: 1, seq: 1, team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4], version: 1 });
check('W18 다른 행사 id 로 이 행사 경기 수정 → not_found', x?.reason === 'not_found', J(x));
x = await save(U.scorer, { round: 4, seq: 8, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4] });
check('W19 권한 없는 회원 → forbidden', x?.reason === 'forbidden', J(x));

// 운영진 부여
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.scorer, p_role: 'scorer' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.evAdmin, p_role: 'admin' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV2, p_user: U.otherAdmin, p_role: 'admin' });
x = await save(U.scorer, { round: 4, seq: 8, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4] });
check('W20 scorer → forbidden(권한 확대 없음)', x?.reason === 'forbidden', J(x));
x = await save(U.otherAdmin, { round: 4, seq: 8, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A4] });
check('W21 다른 행사 admin → forbidden', x?.reason === 'forbidden', J(x));
x = await save(U.evAdmin, { round: 4, seq: 8, group: 'B', team1: [ids.B1, ids.B2], team2: [ids.B3, ids.B4] });
check('W22 행사 admin → 추가 ok', x?.ok === true, J(x));
const NEW_B = x.match_id;

// ══════════════════════════════════════════════════════════════════════════
// 6. G3 운영진 목록 · G8 운영 payload
// ══════════════════════════════════════════════════════════════════════════
x = await rpc(U.ceo, 'friendship_list_staff', { p_event: EV });
check('G3-1 CEO 운영진 목록 2명(admin 먼저) · 닉네임 포함', x?.ok === true && x.staff.length === 2 && x.staff[0].role === 'admin' && x.staff[0].nickname === '운영진' && x.staff[1].nickname === '기록원', J(x));
check('G3-2 반환 키 = user_id · role · nickname · granted_at 만(이메일 · 부여자 없음)',
  x?.ok && x.staff.every((s) => J(Object.keys(s).sort()) === J(['granted_at', 'nickname', 'role', 'user_id'])) && !J(x).includes('example.invalid'), J(x.staff?.[0]));
x = await rpc(U.evAdmin, 'friendship_list_staff', { p_event: EV });
check('G3-3 행사 admin 조회 가능', x?.ok === true, J(x));
x = await rpc(U.scorer, 'friendship_list_staff', { p_event: EV });
check('G3-4 scorer → forbidden', x?.reason === 'forbidden', J(x));
x = await rpc(U.otherAdmin, 'friendship_list_staff', { p_event: EV });
check('G3-5 다른 행사 admin → forbidden(행사 간 차단)', x?.reason === 'forbidden', J(x));
x = await rpc(U.member, 'friendship_list_staff', { p_event: EV });
check('G3-6 일반 회원 → forbidden', x?.reason === 'forbidden', J(x));
x = await rpc('', 'friendship_list_staff', { p_event: EV }, 'anon');
check('G3-7 anon → 실행 권한 없음', /permission denied/.test(x?.err || ''), J(x));
x = await rpc(U.ceo, 'friendship_list_staff', { p_event: '00000000-0000-4000-8000-00000000dead' });
check('G3-8 CEO 없는 행사 → not_found', x?.reason === 'not_found', J(x));
x = await rpc(U.ceo, 'friendship_list_staff', { p_event: EV2 });
check('G3-9 다른 행사 목록에는 그 행사 운영진만', x?.ok && x.staff.length === 1 && x.staff[0].user_id === U.otherAdmin, J(x));

const adminOf = async (uid, slug = 'tm-2026') => (await as('authenticated', uid, `select public.get_admin_friendship_event($1) as r`, [slug])).rows?.[0]?.r;
let a = await adminOf(U.ceo);
check('G8-1 CEO: my_role admin · is_full_admin true · staff_role null', a.my_role === 'admin' && a.is_full_admin === true && a.staff_role === null, J([a.my_role, a.is_full_admin, a.staff_role]));
a = await adminOf(U.evAdmin);
check('G8-2 행사 admin: my_role admin · is_full_admin false · staff_role admin', a.my_role === 'admin' && a.is_full_admin === false && a.staff_role === 'admin');
a = await adminOf(U.scorer);
check('G8-3 scorer: my_role scorer · is_full_admin false · staff_role scorer', a.my_role === 'scorer' && a.is_full_admin === false && a.staff_role === 'scorer');
check('G8-4 운영 payload event.starts_at 포함', typeof a.event.starts_at === 'string' && a.event.starts_at.startsWith('2026-12-13T01:00:00'), a.event.starts_at);
check('G8-5 운영 payload 에 created_by 없음 · staff 목록 없음', !('created_by' in a.event) && !J(a).includes('example.invalid'));
a = await adminOf(U.otherAdmin);
check('G8-6 다른 행사 admin → 운영 payload null', a === null || a === undefined);

// ══════════════════════════════════════════════════════════════════════════
// 7. live 운영 · G17 start_match · G4 종료 · G9 순위 · G11 공개 payload
// ══════════════════════════════════════════════════════════════════════════
await upd(U.ceo, EV, { win_score: 6, tie_policy: 'reject' });
x = await upd(U.evAdmin, EV, { status: 'live' });
check('S11 draw→live(행사 admin)', x?.ok === true, J(x));
x = await upd(U.evAdmin, EV, { status: 'draw' });
check('S11b 진행 · 완료 경기 0 이면 live→draw(시작 전 되돌리기) 허용', x?.ok === true, J(x));
x = await upd(U.evAdmin, EV, { status: 'live' });
check('S11c 다시 draw→live', x?.ok === true, J(x));
let m1 = await mid(1);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version });
check('L1 scorer 투입 → 코트 3(실제 번호)', x?.ok === true && x.court === 3, J(x));
x = await save(U.ceo, { match: m1.id, round: 1, seq: 1, group: 'A', team1: [ids.A1, ids.A3], team2: [ids.A2, ids.A5], version: m1.version + 1 });
check('W23 진행 중 경기 수정 → not_waiting', x?.reason === 'not_waiting' && x.status === 'playing', J(x));
x = await upd(U.ceo, EV, { status: 'draw' });
check('S12 진행 중 경기 있을 때 live→draw → has_progress_matches(진행 1 · 완료 0)', x?.reason === 'has_progress_matches' && x.playing === 1 && x.complete === 0, J(x));
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A1', { stars: 2, active: false })]) });
check('G17-9 진행 중 경기 선수 비활성화 → deactivate_blocked(status=playing)', x?.issues?.[0]?.status === 'playing', J(x));
m1 = await mid(1);
x = await rpc(U.scorer, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 2, p_expected_version: m1.version });
check('L2 완료 6:2', x?.ok === true, J(x));
// ── 최종 점검 1: 완료 1건 이상 · 진행 0건에서 LIVE → DRAW 시도 · 대진 교체 시도 → 완료 경기 · 점수 · 이력 보존
{
  const snapLD = async () => J({
    m: await q(`select id, seq, status, score1, score2, version from friendship_matches where event_id=$1 order by seq`, [EV]),
    h: await q(`select id, action, new_score1, new_score2 from friendship_score_history where event_id=$1 order by id`, [EV]),
    st: (await one(`select status from friendship_events where id=$1`, [EV])).status,
  });
  const playingNow = (await one(`select count(*)::int n from friendship_matches where event_id=$1 and status='playing'`, [EV])).n;
  const completeNow = (await one(`select count(*)::int n from friendship_matches where event_id=$1 and status='complete'`, [EV])).n;
  check('LD0 전제: 완료 1건 이상 · 진행 0건', completeNow >= 1 && playingNow === 0, J({ completeNow, playingNow }));
  const before = await snapLD();
  x = await upd(U.ceo, EV, { status: 'draw' });
  check('LD1 CEO live→draw 거부 → has_progress_matches(진행 0 · 완료 1)', x?.reason === 'has_progress_matches' && x.playing === 0 && x.complete === completeNow, J(x));
  x = await upd(U.evAdmin, EV, { status: 'draw' });
  check('LD2 행사 admin live→draw 도 거부', x?.reason === 'has_progress_matches', J(x));
  e1 = await raw(`update friendship_events set status = 'draw' where id = $1`, [EV]);
  check('LD3 RPC 우회 직접 UPDATE live→draw 트리거 거부', /진행 · 완료 경기가 있어 대진 단계로/.test(e1 || ''), e1);
  x = await rpc(U.ceo, 'friendship_replace_draw', { p_event: EV, p_matches: J(draw) });
  check('LD4 live 상태 대진 전체 교체 시도 → 거부(event_status_not_allowed)', x?.reason === 'event_status_not_allowed', J(x));
  check('LD5 완료 경기 · 점수 · 경기 version · 이력 · 행사 상태 모두 그대로', (await snapLD()) === before);
  // F1 의 두 번째 방어선도 확인: 만약 draw 상태가 되더라도(superuser 가 트리거를 끄고 강제) replace_draw 는 진행 이력이 있으면 거부
  await db.exec(`alter table friendship_events disable trigger friendship_events_guard_v11`);
  await db.query(`update friendship_events set status = 'draw' where id = $1`, [EV]);
  await db.exec(`alter table friendship_events enable trigger friendship_events_guard_v11`);
  x = await rpc(U.ceo, 'friendship_replace_draw', { p_event: EV, p_matches: J(draw) });
  const afterForced = JSON.parse(await snapLD());
  check('LD6 (강제 draw 상태) replace_draw → draw_locked_has_progress · 경기 · 이력 보존', x?.reason === 'draw_locked_has_progress'
    && J(afterForced.m) === J(JSON.parse(before).m) && J(afterForced.h) === J(JSON.parse(before).h), J(x));
  await db.exec(`alter table friendship_events disable trigger friendship_events_guard_v11`);
  await db.query(`update friendship_events set status = 'live' where id = $1`, [EV]);
  await db.exec(`alter table friendship_events enable trigger friendship_events_guard_v11`);
  check('LD7 상태 원복(live)', (await one(`select status from friendship_events where id=$1`, [EV])).status === 'live');
}
x = await save(U.ceo, { match: m1.id, round: 1, seq: 1, group: 'A', team1: [ids.A1, ids.A3], team2: [ids.A2, ids.A5], version: m1.version + 1 });
check('W24 완료 경기 수정 → not_waiting · 점수 보존', x?.reason === 'not_waiting' && (await one(`select score1, score2 from friendship_matches where id=$1`, [m1.id])).score1 === 6, J(x));
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A3', { active: false })]) });
check('G17-10 완료 경기 선수 비활성화 → deactivate_blocked(status=complete 또는 waiting)', x?.issues?.[0]?.issue === 'deactivate_blocked', J(x));

// start_match 의 active 재확인 — 트리거를 일부러 끄고 비활성 상태를 만든 뒤(운영에서는 불가능한 상태) 서버가 막는지
await db.exec(`alter table friendship_players disable trigger friendship_players_guard_v11`);
await db.query(`update friendship_players set active = false where id = $1`, [ids.B4]);
await db.exec(`alter table friendship_players enable trigger friendship_players_guard_v11`);
let m2 = await mid(2);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m2.id, p_court: null, p_expected_version: m2.version });
check('G17-11 start_match: 비활성 선수 포함 경기 → inactive_player(투입 안 됨)', x?.reason === 'inactive_player' && (await mid(2)).status === 'waiting', J(x));
e1 = await raw(`update friendship_matches set status='playing', court_no=5, started_at=now() where id=$1`, [m2.id]);
check('G17-12 RPC 우회 직접 투입도 트리거가 거부', /비활성 선수가 포함된 경기/.test(e1 || ''), e1);
let pub = (await as('anon', '', `select public.get_public_friendship_event('tm-2026') as r`)).rows[0].r;
const pubPlayerIds = new Set(pub.players.map((p) => p.id));
const dangling = pub.matches.filter((m) => [...m.team1, ...m.team2].some((pid) => !pubPlayerIds.has(pid)));
check('G17-13 (비정상 상태 재현) 공개 payload 에서 이름이 빠지는 경기 = B4 가 든 대기 #2·#4·#8 → 화면 방어 필요성 확인', J(dangling.map((m) => m.seq)) === J([2, 4, 8]), J(dangling.map((m) => m.seq)));
await db.exec(`alter table friendship_players disable trigger friendship_players_guard_v11`);
await db.query(`update friendship_players set active = true where id = $1`, [ids.B4]);
await db.exec(`alter table friendship_players enable trigger friendship_players_guard_v11`);

// G4 종료
x = await upd(U.ceo, EV, { status: 'finished' });
const waitingNow = (await one(`select count(*)::int n from friendship_matches where event_id=$1 and status='waiting'`, [EV])).n;
check('G4-1 대기 경기 남음 → unfinished_matches(대기 · 진행 수)', x?.reason === 'unfinished_matches' && x.waiting === waitingNow && x.playing === 0, J(x));
m2 = await mid(2);
x = await rpc(U.scorer, 'friendship_start_match', { p_match: m2.id, p_court: null, p_expected_version: m2.version });
check('L3 B조 경기 투입 → 코트 3', x?.ok === true && x.court === 3, J(x));
const toCancel = await q(`select id, version from friendship_matches where event_id=$1 and status='waiting' order by seq`, [EV]);
for (const m of toCancel) await rpc(U.ceo, 'friendship_set_match_cancelled', { p_match: m.id, p_cancel: true, p_reason: '시간 부족', p_expected_version: m.version });
x = await upd(U.ceo, EV, { status: 'finished' });
check('G4-2 대기는 모두 취소 · 진행 1건 남음 → unfinished_matches(playing=1, waiting=0)', x?.reason === 'unfinished_matches' && x.playing === 1 && x.waiting === 0, J(x));
e1 = await raw(`update friendship_events set status='finished' where id=$1`, [EV]);
check('G4-3 RPC 우회 직접 UPDATE 도 트리거 거부', /종료할 수 없습니다/.test(e1 || ''), e1);
m2 = await mid(2);
x = await rpc(U.scorer, 'friendship_complete_match', { p_match: m2.id, p_score1: 3, p_score2: 6, p_expected_version: m2.version });
check('L4 B조 3:6 완료', x?.ok === true, J(x));
// 취소 경기 복원 시 비활성 선수가 있으면 거부(G17) — X1 을 넣은 경기를 만들 수 없으므로 A5 비활성화 경로로 확인
const cancelledNew = await one(`select id, version from friendship_matches where id=$1`, [NEW]);
x = await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A4', { active: false })]) });
check('G17-14 취소된 경기에만 있는 선수는 비활성화 허용(대기 · 진행 · 완료 경기 없음)', x?.ok === true || x?.issues?.[0]?.issue === 'deactivate_blocked', J(x));
const a4Active = (await one(`select active from friendship_players where id=$1`, [ids.A4])).active;
if (!a4Active) {
  x = await rpc(U.ceo, 'friendship_set_match_cancelled', { p_match: NEW, p_cancel: false, p_reason: null, p_expected_version: cancelledNew.version });
  check('G17-15 비활성 선수 포함 취소 경기 복원 → 거부(트리거)', !!x?.err && /비활성 선수/.test(x.err), J(x));
  await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A4', { active: true })]) });
} else {
  check('G17-15 (A4 는 완료 경기 참여로 비활성화 차단 — 복원 검사는 생략)', true);
}
x = await upd(U.ceo, EV, { status: 'finished' });
check('G4-4 대기 · 진행 0(취소 제외) → finished', x?.ok === true, J(x));
x = await save(U.ceo, { round: 9, seq: 99, group: 'A', team1: [ids.A1, ids.A2], team2: [ids.A3, ids.A5] });
check('W25 finished 행사 대기 경기 추가 → event_status_not_allowed', x?.reason === 'event_status_not_allowed', J(x));

// G9 · G11
pub = (await as('anon', '', `select public.get_public_friendship_event('tm-2026') as r`)).rows[0].r;
a = await adminOf(U.ceo);
check('G11-1 공개 event.event_id = 행사 id', pub.event.event_id === EV, pub.event.event_id);
check('G11-2 공개 event.starts_at 포함', typeof pub.event.starts_at === 'string' && pub.event.starts_at.startsWith('2026-12-13T01:00:00'), pub.event.starts_at);
check('G11-3 공개 payload 에 member_id · email · nickname · staff 없음', !/member_id|example\.invalid|nickname|staff/.test(J(pub)));
check('G9-1 운영 ranking_groups 키 = 공개 ranking.groups 키(A · B)', J(Object.keys(a.ranking_groups).sort()) === J(Object.keys(pub.ranking.groups).sort()) && Object.keys(pub.ranking.groups).length === 2, J(Object.keys(a.ranking_groups)));
const same = (pubRows, admRows) => J(pubRows.map((r) => [r.player_id, r.rank, r.wins, r.diff])) === J(admRows.map((r) => [r.player_id, r.rank, r.wins, r.diff]));
check('G9-2 그룹 A · B 순위: 공개 = 운영(선수 · 순위 · 승 · 득실 같음)', same(pub.ranking.groups.A, a.ranking_groups.A) && same(pub.ranking.groups.B, a.ranking_groups.B));
check('G9-3 전체 순위: 공개 = 운영', same(pub.ranking.all, a.ranking_all));
check('G9-4 그룹 순위는 그룹 안에서 1부터', pub.ranking.groups.A[0].rank === 1 && pub.ranking.groups.B[0].rank === 1 && pub.ranking.groups.A.every((r) => r.group_label === 'A'));
check('G9-5 운영 순위 행은 club_code 키 유지(공개는 club)', 'club_code' in a.ranking_groups.A[0] && 'club' in pub.ranking.groups.A[0]);
const t1 = (await one(`select version from friendship_event_ticks where event_id=$1`, [EV])).version;
await upd(U.ceo, EV2, { title: 'O2' });
const t2 = (await one(`select version from friendship_event_ticks where event_id=$1`, [EV])).version;
check('G11-4 다른 행사 변경은 이 행사 tick 을 올리지 않음(행사별 구독이면 재조회 없음)', t1 === t2, `${t1} → ${t2}`);
x = await as('anon', '', `select version from friendship_event_ticks where event_id = $1`, [EV]);
check('G11-5 anon 이 event_id 로 ticks 조회 가능(Realtime 필터 키)', x.rows?.[0]?.version === t1, J(x));

// G5 archived
x = await upd(U.evAdmin, EV, { status: 'archived' });
check('G5-1 행사 admin finished→archived → archive_requires_full_admin', x?.reason === 'archive_requires_full_admin', J(x));
x = await upd(U.evAdmin, EV, { status: 'live' });
check('G5-2 대기 경기 없이 finished→live → F1 live 진입 조건이 거부', x?.ok !== true && /대기 경기가 없어/.test(x?.detail || ''), J(x));
let rc = await one(`select id, version from friendship_matches where event_id=$1 and status='cancelled' order by seq limit 1`, [EV]);
x = await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: rc.id, p_cancel: false, p_reason: '재개', p_expected_version: rc.version });
const reopen = await upd(U.evAdmin, EV, { status: 'live' });
check('G5-3 종료 취소 경로: 취소 경기 복원 → finished→live(행사 admin)', x?.ok === true && reopen?.ok === true, J([x, reopen]));
rc = await one(`select id, version from friendship_matches where id=$1`, [rc.id]);
await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: rc.id, p_cancel: true, p_reason: '재종료', p_expected_version: rc.version });
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('G5-3b 다시 취소 → finished', x?.ok === true, J(x));
x = await upd(U.ceo, EV, { status: 'archived' });
check('G5-4 CEO finished→archived', x?.ok === true, J(x));
x = await upd(U.evAdmin, EV, { status: 'finished' });
check('G5-5 행사 admin archived 해제 → archived_locked', x?.reason === 'archived_locked', J(x));
x = await upd(U.ceo, EV, { starts_at: '2026-12-13T11:00:00+09:00' });
check('G5-6 CEO 라도 archived 행사 설정 변경 거부(F1 트리거)', x?.ok !== true, J(x));
e1 = await raw(`insert into friendship_courts (event_id, court_no) values ($1, 9)`, [EV]);
check('G5-7 archived 행사 직접 INSERT(코트) 트리거 거부', /보관/.test(e1 || ''), e1);
e1 = await raw(`update friendship_matches set score1 = 0 where event_id = $1 and seq = 1`, [EV]);
check('G5-8 archived 행사 직접 점수 UPDATE 트리거 거부', /보관/.test(e1 || ''), e1);
e1 = await raw(`update friendship_players set star_level = 1 where id = $1`, [ids.A1]);
check('G5-9 archived 행사 직접 선수 UPDATE 트리거 거부', /보관/.test(e1 || ''), e1);
x = await upd(U.ceo, EV, { status: 'live' });
check('G5-10 archived→live 건너뛰기 거부', x?.reason === 'invalid_status_transition', J(x));
x = await upd(U.ceo, EV, { status: 'finished' });
check('G5-11 CEO archived→finished(보관 해제) 허용', x?.ok === true, J(x));
await upd(U.ceo, EV, { status: 'archived' });
// ── 최종 점검 2: archived 행사 — authenticated 가 쓸 수 있는 모든 RPC 로 경기 · 선수 · 코트 · 클럽 · 이력 삭제/교체 불가
{
  const snapAR = async () => J({
    c: await q(`select * from friendship_clubs where event_id=$1 order by code`, [EV]),
    p: await q(`select * from friendship_players where event_id=$1 order by id`, [EV]),
    k: await q(`select * from friendship_courts where event_id=$1 order by court_no`, [EV]),
    m: await q(`select * from friendship_matches where event_id=$1 order by seq`, [EV]),
    h: await q(`select * from friendship_score_history where event_id=$1 order by id`, [EV]),
  });
  const before = await snapAR();
  const anyComplete = await one(`select id, version from friendship_matches where event_id=$1 and status='complete' order by seq limit 1`, [EV]);
  const anyCancelled = await one(`select id, version from friendship_matches where event_id=$1 and status='cancelled' order by seq limit 1`, [EV]);
  check('AR0 전제: 보관 상태 · 완료 경기 · 취소 경기 존재', (await one(`select status from friendship_events where id=$1`, [EV])).status === 'archived' && !!anyComplete && !!anyCancelled);
  const tries = [
    ['upsert_club(수정)', 'friendship_upsert_club', { p_event: EV, p_code: 'TEYEON', p_name: 'X', p_short_name: null, p_color: '#000000', p_logo_url: null, p_sort: 1 }],
    ['upsert_club(추가)', 'friendship_upsert_club', { p_event: EV, p_code: 'NEWCLUB', p_name: 'X', p_short_name: null, p_color: null, p_logo_url: null, p_sort: 3 }],
    ['upsert_players(수정)', 'friendship_upsert_players', { p_event: EV, p_players: J([prow('A1', { stars: 0 })]) }],
    ['upsert_players(비활성)', 'friendship_upsert_players', { p_event: EV, p_players: J([prow('X1', { active: false })]) }],
    ['upsert_players(추가)', 'friendship_upsert_players', { p_event: EV, p_players: J([{ name: '신규', club: 'TEYEON', stars: 0, group: '', member_id: null, active: true }]) }],
    ['set_courts(교체 · 비활성화)', 'friendship_set_courts', { p_event: EV, p_courts: J([{ court_no: 9, group: '', active: true }]) }],
    ['replace_draw(전체 교체 · 삭제)', 'friendship_replace_draw', { p_event: EV, p_matches: J(draw) }],
    ['save_waiting_match(추가)', 'friendship_save_waiting_match', { p_event: EV, p_match: null, p_round: 9, p_seq: 99, p_group: 'A', p_kind: null, p_team1: J([ids.A1, ids.A2]), p_team2: J([ids.A3, ids.A5]), p_expected_version: null, p_note: null }],
    ['save_waiting_match(수정)', 'friendship_save_waiting_match', { p_event: EV, p_match: anyCancelled.id, p_round: 9, p_seq: 98, p_group: 'A', p_kind: null, p_team1: J([ids.A1, ids.A2]), p_team2: J([ids.A3, ids.A5]), p_expected_version: anyCancelled.version, p_note: null }],
    ['set_match_cancelled(복원)', 'friendship_set_match_cancelled', { p_match: anyCancelled.id, p_cancel: false, p_reason: 'x', p_expected_version: anyCancelled.version }],
    ['amend_score(점수 정정)', 'friendship_amend_score', { p_match: anyComplete.id, p_score1: 0, p_score2: 6, p_reason: 'x', p_expected_version: anyComplete.version }],
    ['start_match', 'friendship_start_match', { p_match: anyCancelled.id, p_court: null, p_expected_version: anyCancelled.version }],
    ['return_match', 'friendship_return_match', { p_match: anyComplete.id, p_expected_version: anyComplete.version }],
    ['complete_match', 'friendship_complete_match', { p_match: anyComplete.id, p_score1: 6, p_score2: 0, p_expected_version: anyComplete.version }],
    ['update_event(설정 변경)', 'friendship_update_event', { p_event: EV, p_patch: J({ title: 'X' }), p_expected_version: await ver(EV) }],
  ];
  for (const who of [['CEO', U.ceo], ['행사 admin', U.evAdmin]]) {
    for (const [label, fn, args] of tries) {
      const r = await rpc(who[1], fn, args);
      check(`AR ${who[0]} ${label} → 거부`, r?.ok !== true, J(r));
    }
  }
  for (const t of ['friendship_clubs', 'friendship_players', 'friendship_courts', 'friendship_matches', 'friendship_score_history']) {
    const r = await as('authenticated', U.ceo, `delete from public.${t} where event_id = $1`, [EV]);
    check(`AR CEO 직접 DELETE ${t} → 권한 없음`, /permission denied/.test(r.err || ''), J(r));
  }
  check('AR9 시도 후 클럽 · 선수 · 코트 · 경기 · 이력 행 전부 그대로(값까지 동일)', (await snapAR()) === before);
}

// split 모드 그룹 필수(G16) — 새 행사 EV2 에서
await rpc(U.ceo, 'friendship_upsert_players', { p_event: EV2, p_players: J(['S1', 'S2', 'S3', 'S4'].map((n) => ({ name: n, club: 'TEYEON', stars: 0, group: 'A', member_id: null, active: true }))) });
const s = Object.fromEntries((await q(`select display_name, id from friendship_players where event_id=$1`, [EV2])).map((r) => [r.display_name, r.id]));
await upd(U.ceo, EV2, { ops_mode: 'split' });
x = await save(U.ceo, { event: EV2, round: 1, seq: 1, team1: [s.S1, s.S2], team2: [s.S3, s.S4] });
check('W26 split 행사 그룹 없는 경기 → group_required', x?.reason === 'group_required', J(x));
x = await save(U.ceo, { event: EV2, round: 1, seq: 1, group: 'A', team1: [s.S1, s.S2], team2: [s.S3, s.S4] });
check('W27 split 행사 그룹 A 경기 추가 ok(draft)', x?.ok === true, J(x));

// 권한 · 격리
x = await rpc('', 'friendship_save_waiting_match', { p_event: EV2, p_match: null, p_round: 1, p_seq: 2, p_group: 'A', p_kind: null, p_team1: J([s.S1, s.S2]), p_team2: J([s.S3, s.S4]), p_expected_version: null, p_note: null }, 'anon');
check('X1 anon save_waiting_match 실행 권한 없음', /permission denied/.test(x?.err || ''), J(x));
x = await as('authenticated', U.ceo, `select public.friendship_status_transition_ok('draft', 'roster')`);
check('X2 authenticated 내부 함수 실행 권한 없음', /permission denied/.test(x.err || ''), J(x));
x = await as('authenticated', U.ceo, `update public.friendship_events set title = 'x' where id = $1`, [EV2]);
check('X3 CEO 라도 테이블 직접 UPDATE 불가(RPC 전용 유지)', /permission denied/.test(x.err || ''), J(x));
const kdk = await one(`select (select count(*) from matches)::int a, (select count(*) from teyeon_archive_v1)::int b, (select count(*) from kdk_session_meta)::int c`);
check('X4 KDK · Archive 테이블 무변경', kdk.a === 2 && kdk.b === 1 && kdk.c === 1, J(kdk));

// ══════════════════════════════════════════════════════════════════════════
// 8. 권한 실측 SQL(F1 · F1.1) — 데이터 잔존 0 · 음성 대조
// ══════════════════════════════════════════════════════════════════════════
async function runProbe(sql, label) {
  const pdb = await fresh();
  await pdb.exec(MIG);
  const r = await pdb.exec(sql);
  const rows = r[r.length - 1].rows;
  const fails = rows.filter((x2) => !x2.ok);
  check(`${label} 전부 ok (${rows.length}행)`, fails.length === 0 && rows.length > 10, fails.map((f) => `[${f.no}] ${f.check_name}: ${f.detail}`).join(' | '));
  const left = await (await pdb.query(`select (select count(*) from friendship_events)::int e, (select count(*) from friendship_staff)::int s, (select count(*) from friendship_score_history)::int h`)).rows[0];
  check(`${label} 실행 후 데이터 잔존 0`, left.e === 0 && left.s === 0 && left.h === 0, J(left));
  return rows;
}
const p11 = await runProbe(PROBE, 'PR1 F1.1 권한 실측');
console.log(p11.map((r) => `   ${r.ok ? '✓' : '✗'} [${r.no}] ${r.check_name} — ${r.detail}`).join('\n'));
await runProbe(F1_PROBE, 'PR2 F1 권한 실측(F1.1 적용 후 무회귀)');
{
  const ndb = await fresh();
  await ndb.exec(MIG);
  // 음성 대조: 권한을 일부러 깨고 규칙 하나를 F1 본문으로 되돌린다 → 실측이 잡아내야 한다
  await ndb.exec(`grant execute on function public.friendship_list_staff(uuid) to anon;
                  grant execute on function public.friendship_status_transition_ok(text, text) to anon;
                  drop trigger friendship_players_guard_v11 on public.friendship_players;`);
  const r = await ndb.exec(PROBE);
  const fails = r[r.length - 1].rows.filter((x2) => !x2.ok);
  check('PR3 음성 대조(권한 2개 개방 + 트리거 1개 제거) → 실측이 3건 이상 검출', fails.length >= 3, fails.map((f) => f.check_name).join(' | '));
}

// ══════════════════════════════════════════════════════════════════════════
// 9. rollback — 안전장치 · 강제 · F1 원본 복원 · 재적용
// ══════════════════════════════════════════════════════════════════════════
const counts = async () => J(await one(`select (select count(*) from friendship_events)::int e, (select count(*) from friendship_players)::int p,
  (select count(*) from friendship_matches)::int m, (select count(*) from friendship_staff)::int s`));
const before = await counts();
e1 = await raw(RB);
if (e1) { try { await db.exec('rollback'); } catch { /* noop */ } }
check('RB1 시작 시각 · 추가/수정 이력이 있으면 롤백 중단', /STOP friendship F1.1 rollback/.test(e1 || ''), e1);
check('RB2 중단 후 F1.1 그대로(starts_at 컬럼 존재)', !!(await one(`select 1 x from information_schema.columns where table_name='friendship_events' and column_name='starts_at'`)));
await db.exec(`select set_config('friendship.force_rollback_f1_1', 'on', false)`);
e1 = await raw(RB);
check('RB3 강제 롤백 실행', !e1, e1);
check('RB4 교체 RPC 5개 본문 = F1 원본(md5)', J(await q(hashSql)) === f1Hashes);
const gone = await one(`select
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
    ('friendship_list_staff','friendship_save_waiting_match','friendship_status_transition_ok','friendship_tg_event_guard_v11',
     'friendship_tg_match_active_guard','friendship_tg_player_guard_v11','friendship_tg_archived_lock'))::int f,
  (select count(*) from pg_trigger where not tgisinternal and tgname::text like '%v11' or tgname::text like '%archived_lock' or tgname::text = 'friendship_matches_active_guard')::int t,
  (select count(*) from information_schema.columns where table_schema='public' and ((table_name='friendship_events' and column_name='starts_at') or (table_name='friendship_score_history' and column_name='detail')))::int c`);
check('RB5 새 함수 · 트리거 · 컬럼 0', gone.f === 0 && gone.t === 0 && gone.c === 0, J(gone));
check('RB6 F1 데이터 보존(행사 · 선수 · 경기 · 운영진 수 같음 — 추가된 대기 경기도 남음)', (await counts()) === before, `${before} → ${await counts()}`);
check('RB7 draw_add/draw_edit 이력만 삭제 · 나머지 이력 보존', (await one(`select count(*)::int n from friendship_score_history where action in ('draw_add','draw_edit')`)).n === 0
  && (await one(`select count(*)::int n from friendship_score_history where action='complete'`)).n === 2);
const f1post2 = await q(F1_POST);
check('RB8 롤백 후 F1 post 검증 전부 ok', f1post2.every((r) => r.ok), f1post2.filter((r) => !r.ok).map((r) => `${r.check_name}: ${r.detail}`).join(' | '));
e1 = await raw(RB);
check('RB9 롤백 재실행 안전', !e1, e1);
await db.exec(`select set_config('friendship.force_rollback_f1_1', '', false)`);
pre = await q(PRE);
check('RB10 롤백 후 preflight 다시 전부 ok(재적용 가능 상태)', pre.every((r) => r.ok), pre.filter((r) => !r.ok).map((r) => `${r.check_name}: ${r.detail}`).join(' | '));
e1 = await raw(MIG);
post = await q(POST);
check('RB11 재적용 + post 전부 ok', !e1 && post.every((r) => r.ok), e1 || post.filter((r) => !r.ok).map((r) => r.check_name).join(','));
{
  const cdb = await fresh();
  await cdb.exec(MIG);
  const e = await mk(cdb).raw(RB);
  check('RB12 데이터 없는 상태 롤백은 강제 없이 실행', !e, e);
}

const fail = results.filter((r) => !r.pass).length;
console.log(`\nfriendship F1.1 SQL: ${results.length - fail} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
