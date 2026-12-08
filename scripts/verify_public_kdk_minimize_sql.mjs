// PUBLIC KDK 외부 공개 정보 최소화 — SQL 검증(PGlite · 운영 DB 미접속 · 가상 이름 · 가상 계좌).
//   실제 저장소 SQL(테이블 DDL · 공개 RPC · Guest Pass RPC)을 적용한 뒤 사전 점검 → Migration A → B →
//   적용 후 검증 · anon 노출 검증 → 롤백 B · A 까지 실행한다.
//   usage: node scripts/verify_public_kdk_minimize_sql.mjs <pglite dist/index.js>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PGLITE = process.argv[2];
if (!PGLITE) { console.error('usage: node scripts/verify_public_kdk_minimize_sql.mjs <pglite dist/index.js>'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.resolve(PGLITE)).href);
const S = (f) => fs.readFileSync(path.join('supabase', f), 'utf8');
const M = (f) => fs.readFileSync(path.join('supabase/public_kdk_minimize', f), 'utf8');

const results = [];
const check = (name, cond, detail = '') => { results.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  — ' + String(detail).slice(0, 400) : ''}`); };
const J = JSON.stringify;

process.on('uncaughtException', (e) => { console.log('ERROR ' + (e?.message || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('ERROR ' + (e?.message || e)); process.exit(1); });
const db = await PGlite.create();
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];

// ── Supabase 유사 기반 ──
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user::text) $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.uid(), auth.role() to anon, authenticated;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create table auth.users (id uuid primary key);
  create table public.profiles (id uuid primary key, role text, nickname text, email text);
  create table public.teyeon_archive_v1 (id text primary key, archive_type text, raw_data jsonb, created_at timestamptz default now(),
    confirmed_at timestamptz, is_official boolean default false, is_test boolean default false);
  create table public.matches (id text primary key, session_id text, session_title text, round integer, court integer,
    player_names text[], score1 integer default 0, score2 integer default 0, status text default 'waiting', group_name text, created_at timestamptz default now());
`);
try { await db.exec('create publication supabase_realtime;'); } catch { /* 일부 빌드 */ }
for (const f of ['kdk_session_meta.sql', 'add_kdk_group_courts.sql', 'add_club_schedules.sql', 'add_club_schedule_court_mode.sql', 'add_club_schedule_attendance_settings.sql', 'add_kdk_session_club_schedule_link.sql', 'add_kdk_session_court_count.sql',
  'add_kdk_session_guest_fee.sql', 'add_club_guest_pass_defaults.sql', 'add_club_schedule_guest_passes.sql', 'add_public_club_rpcs.sql',
  'secure_public_guest_pass.sql', 'update_public_guest_pass_kdk_fee.sql']) {
  try { await db.exec(S(f).replace(/^comment on [\s\S]*?;\s*$/gim, '')); } catch (e) { console.log(`setup ${f}: ${e.message}`); process.exit(3); }
}

// ── 가상 데이터 ──
const SCH1 = '11111111-1111-4111-8111-111111111111', SCH2 = '22222222-2222-4222-8222-222222222222';
const archive = (id, extra = {}) => ({
  title: `테스트 KDK ${id}`,
  ranking_data: [{ id: 'p1', name: '가선수', wins: 3, losses: 0, diff: 9 }, { id: 'p2', name: '나게스트(G)', wins: 2, losses: 1, diff: 2 }],
  snapshot_data: [{ round: 1, court: 1, group: 'A', player_names: ['가선수', '나게스트(G)', '다선수', '라선수'], status: 'complete', score1: 6, score2: 2 }],
  settlement_data: [
    { rank: 2, player_name: '나게스트', is_guest: true, guest_fee_amount: -10000, penalty_amount: -3000, final_amount: -13000, penalty_level: '2단계' },
    { rank: 1, player_name: '가선수', is_guest: false, guest_fee_amount: 0, penalty_amount: -5000, final_amount: -5000, penalty_level: '1단계' },
  ],
  ...extra,
});
await db.exec(`
  insert into public.club_schedules (id, title, schedule_type, schedule_date) values ('${SCH1}', '가상 정모 1', '정모', '2026-12-01'), ('${SCH2}', '가상 정모 2', '정모', '2026-12-08');
  update public.club_guest_pass_defaults set bank_name = '가상은행', bank_account_number = '000-00-0000000',
    bank_account_holder_display = '가상예금주', payment_note = '가상 입금 안내' where club_key = 'TEYEON';
  insert into public.club_schedule_guest_passes (schedule_id, public_token, is_active, show_bank_account) values ('${SCH1}', 'qa-token-1', true, true);
`).catch(async (e) => { console.log('seed note:', e.message); throw e; });
await q(`insert into public.teyeon_archive_v1 (id, archive_type, raw_data, confirmed_at, is_official, is_test) values
  ('KDK-OFF-1', 'kdk', $1, now(), true, false), ('KDK-OFF-2', 'kdk', $2, now(), true, false), ('KDK-TEST', 'kdk', $1, now(), true, true)`,
  [J(archive('1')), J(archive('2', { settlement_data: [] }))]);
await q(`insert into public.kdk_session_meta (session_id, club_id, club_schedule_id, guest_fee, group_courts, ticker_message) values
  ('KDK-OFF-1', '512d047d-a076-4080-97e5-6bb5a2c07819', $1, 10000, '{}'::jsonb, '가상 공지'), ('KDK-LIVE', '512d047d-a076-4080-97e5-6bb5a2c07819', $2, 12000, '{}'::jsonb, null)`, [SCH1, SCH2]).catch(async (e) => {
  // 컬럼 형식이 다르면(예: group_courts 타입) 최소 컬럼으로
  console.log('meta seed fallback:', e.message);
  await q(`insert into public.kdk_session_meta (session_id, club_id, club_schedule_id, guest_fee) values ('KDK-OFF-1', '512d047d-a076-4080-97e5-6bb5a2c07819', $1, 10000), ('KDK-LIVE', '512d047d-a076-4080-97e5-6bb5a2c07819', $2, 12000)`, [SCH1, SCH2]);
});
await q(`insert into public.matches (id, session_id, session_title, round, court, player_names, score1, score2, status, group_name) values
  ('m1', 'KDK-LIVE', '라이브 KDK', 1, 1, array['가','나','다','라'], 3, 2, 'playing', 'A'),
  ('m2', 'KDK-LIVE', '라이브 KDK', 1, 2, array['마','바','사','아'], 0, 0, 'waiting', 'A'),
  ('m3', 'KDK-READY', '준비 KDK', 1, 1, array['가','나','다','라'], 0, 0, 'waiting', 'A')`);

const call = async (fn, arg) => (await one(`select public.${fn}($1) as r`, [arg])).r;
const asRole = async (role, sql, params) => { await db.exec(`set role ${role}`); try { return await q(sql, params); } finally { await db.exec('reset role'); } };
const fnMd5 = async () => Object.fromEntries((await q(`select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' k, md5(p.prosrc) m from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).map((r) => [r.k, r.m]));
const FIN = /(bankName|accountNumber|accountHolder|guestFeeAmount|penaltyAmount|totalAmount|penaltyLabel|가상은행|000-00-0000000|가상예금주)/;

// ── 0. 기준(적용 전) ──
const before = { off1: await call('get_public_kdk_session', 'KDK-OFF-1'), off2: await call('get_public_kdk_session', 'KDK-OFF-2'), live: await call('get_public_kdk_session', 'KDK-LIVE'), ready: await call('get_public_kdk_session', 'KDK-READY'),
  sch1: await call('get_public_schedule_kdk_state', SCH1), gp: await call('get_public_guest_pass', 'qa-token-1'), gpk: await call('get_public_guest_pass_kdk_state', 'qa-token-1') };
const md5Before = await fnMd5();
check('적용 전: 공개 응답에 게스트 정산 · 계좌 포함(문제 재현)', before.off1.guestSettlements.length === 1 && before.off1.account?.accountNumber === '000-00-0000000');
check('적용 전: 일정 id 경로 · Guest Pass KDK 경로도 같은 정산 · 계좌', FIN.test(J(before.sch1)) && FIN.test(J(before.gpk)));
check('적용 전: 회원(비게스트) 벌금은 원래 제외', !J(before.off1).includes('가선수","guestFee') && before.off1.guestSettlements.every((g) => g.name.endsWith('(G)')));

// ── 1. 사전 점검 ──
const pre = await q(M('01_preflight_READONLY.sql'));
const preChecks = pre.filter((r) => r.ok !== null);
check('사전 점검 검사 행 전부 ok(단일 결과 표 · A1~A9 · B1~B4)', preChecks.length === 13 && preChecks.every((r) => r.ok === true), J(pre.filter((r) => r.ok !== true)));
check('사전 점검 [기록] 행: 본문 지문 4개 · 호출 관계 · 정책', pre.filter((r) => /본문 지문/.test(r.check_name)).length === 4 && /get_public_schedule_kdk_state/.test(pre.find((r) => r.check_name.startsWith('A7')).detail) && pre.some((r) => /RLS/.test(r.check_name) && /rls=t/.test(r.detail)), J(pre.filter((r) => r.ok === null)));

// ── 1b. B guard: A 적용 전에는 B 가 실행되지 않음 ──
{ const metaAcl0 = J(await q(`select has_table_privilege('anon', 'public.kdk_session_meta', 'select') a`));
  let e = ''; try { await db.exec(M('02b_migration_kdk_session_meta_anon_columns.sql')); } catch (x) { e = x.message; await db.exec('rollback'); }
  check('B guard: Migration A 미적용이면 중단 · 변경 없음', /Migration A 미적용/.test(e) && J(await q(`select has_table_privilege('anon', 'public.kdk_session_meta', 'select') a`)) === metaAcl0, e); }

// ── 2. Migration A ──
// 운영 기록 md5(01 결과)와 테스트 DB 본문 md5 비교 — 다르면 테스트에서만 치환(guard 로직 자체는 그대로).
const PROD_MD5 = '049310ee007bcd511588c014f18fef83';
const TEST_MD5 = md5Before['get_public_kdk_session(p_session_id text)'];
console.log(`INFO  테스트 DB 원본 md5 ${TEST_MD5} ${TEST_MD5 === PROD_MD5 ? '= 운영과 동일(저장소 본문 = 운영 본문)' : '≠ 운영(테스트에서는 치환)'}`);
const MA = (f, md5 = TEST_MD5) => M(f).replaceAll(PROD_MD5, md5);
check('A 파일: 운영 md5 상수가 guard · 검증 · 요약에 들어 있음(02 · 03 각 3곳 이상)', M('02_migration_public_kdk_no_finance.sql').split(PROD_MD5).length - 1 >= 3 && M('03_rollback_public_kdk_no_finance.sql').split(PROD_MD5).length - 1 >= 3);
let mdErr = ''; try { await db.exec(MA('02_migration_public_kdk_no_finance.sql', 'ffffffffffffffffffffffffffffffff')); } catch (e) { mdErr = e.message; await db.exec('rollback'); }
check('A guard: 원본 md5 불일치 → 중단 · 변경 없음', /md5 불일치/.test(mdErr) && J(await fnMd5()) === J(md5Before), mdErr);
let vfErr = ''; try { await db.exec(MA('02_migration_public_kdk_no_finance.sql').replace("raise notice 'public_kdk_minimize A verify OK", "raise exception 'forced verify fail")); } catch (e) { vfErr = e.message; await db.exec('rollback'); }
check('A 트랜잭션: 같은 트랜잭션 검증 실패 → 이름 변경 · 새 함수까지 전부 취소', /forced verify fail/.test(vfErr) && J(await fnMd5()) === J(md5Before) && J(await call('get_public_kdk_session', 'KDK-OFF-1')) === J(before.off1), vfErr);
const svcBefore = (await one(`select has_function_privilege('service_role', 'public.get_public_kdk_session(text)', 'execute') a`)).a;
const resA = await db.exec(MA('02_migration_public_kdk_no_finance.sql'));
const sumA = resA[resA.length - 1].rows;
check('A 요약 표(S1~S5) 전부 ok · SQL Editor 마지막 결과 = 요약', sumA.length === 5 && sumA.every((r) => r.ok === true), J(sumA));
const a = { off1: await call('get_public_kdk_session', 'KDK-OFF-1'), off2: await call('get_public_kdk_session', 'KDK-OFF-2'), live: await call('get_public_kdk_session', 'KDK-LIVE'), ready: await call('get_public_kdk_session', 'KDK-READY'),
  sch1: await call('get_public_schedule_kdk_state', SCH1), gp: await call('get_public_guest_pass', 'qa-token-1'), gpk: await call('get_public_guest_pass_kdk_state', 'qa-token-1') };
const strip = (v) => { const o = { ...v }; for (const k of ['guestSettlements', 'guestSettlementTotal', 'guestSettlementPending', 'account']) delete o[k]; return o; };
check('A: 공개 상세 — 정산 [] · 합계 0 · 대기 false · 계좌 null · 재무 문자열 없음', J(a.off1.guestSettlements) === '[]' && a.off1.guestSettlementTotal === 0 && a.off1.guestSettlementPending === false && a.off1.account === null && !FIN.test(J(a.off1)));
check('A: 순위 · 경기 · 점수 · 제목 · 상태 · 선수 이름(G) 그대로', J(strip(a.off1)) === J(strip(before.off1)) && a.off1.finalRanking.some((r) => r.name === '나게스트(G)') && a.off1.matches[0].score1 === 6);
check('A: 정산 없는 세션도 같은 형태(기존 앱 정산 영역 미표시 조건)', J(a.off2.guestSettlements) === '[]' && a.off2.guestSettlementPending === false && a.off2.account === null);
check('A: 진행 중 · 준비 세션 응답 완전 동일(라이브 점수 · 대진)', J(a.live) === J(before.live) && J(a.ready) === J(before.ready) && a.live.state === 'in_progress');
check('A: 일정 id 우회 경로 차단(재무 없음 · 결과 유지)', !FIN.test(J(a.sch1)) && J(strip(a.sch1)) === J(strip(before.sch1)));
check('A: Guest Pass KDK 상태 — 세션 id · 상태 유지 · 재무 없음', a.gpk.sessionId === before.gpk.sessionId && a.gpk.state === before.gpk.state && !FIN.test(J(a.gpk)));
check('A: Guest Pass 초대 · 입금 안내(get_public_guest_pass) 완전 동일(게스트비 · 계좌 유지)', J(a.gp) === J(before.gp) && J(a.gp).includes('000-00-0000000'));
check('A: 비공식 · 테스트 세션 공개 안 됨(기존과 동일)', (await call('get_public_kdk_session', 'KDK-TEST')) === null && before.off1 !== null);
const md5A = await fnMd5();
const changed = Object.keys({ ...md5Before, ...md5A }).filter((k) => md5Before[k] !== md5A[k]).sort();
check('A: 바뀐 함수 = get_public_kdk_session 1개 + 원본 보존 함수 1개(본문 동일)', J(changed) === J(['_get_public_kdk_session_full_v1(p_session_id text)', 'get_public_kdk_session(p_session_id text)']) && md5A['_get_public_kdk_session_full_v1(p_session_id text)'] === md5Before['get_public_kdk_session(p_session_id text)'], J(changed));
// anon 실행
const anonPub = (await asRole('anon', `select public.get_public_kdk_session('KDK-OFF-1') r`))[0].r;
check('A: anon 공개 RPC 실행 O · 재무 없음', anonPub && !FIN.test(J(anonPub)));
let denied = false; try { await asRole('anon', `select public._get_public_kdk_session_full_v1('KDK-OFF-1')`); } catch (e) { denied = /permission denied/.test(e.message); }
check('A: anon 원본 함수 직접 호출 차단', denied);
let deniedAuth = false; try { await asRole('authenticated', `select public._get_public_kdk_session_full_v1('KDK-OFF-1')`); } catch (e) { deniedAuth = /permission denied/.test(e.message); }
check('A: authenticated 원본 함수 직접 호출 차단', deniedAuth);
{ const sv = await one(`select has_function_privilege('service_role', 'public._get_public_kdk_session_full_v1(text)', 'execute') o, has_function_privilege('service_role', 'public.get_public_kdk_session(text)', 'execute') w`);
  check('A: service_role 실행 권한 유지(보존 원본 · 새 공개 함수 모두)', svcBefore === true && sv.o === true && sv.w === true, J(sv)); }
let again = ''; try { await db.exec(MA('02_migration_public_kdk_no_finance.sql')); } catch (e) { again = e.message; await db.exec('rollback'); }
check('A: 재실행 → 이미 적용됨으로 중단(변경 없음)', /이미 적용됨/.test(again) && J(await fnMd5()) === J(md5A));

// ── 3. 적용 후 검증(B 전) ──
// 04 의 운영 md5 4개 → 테스트 DB 본문 md5(적용 전 기록)로 치환. 같으면 그대로.
const PROD_MD5S = { 'get_public_kdk_session(': PROD_MD5, 'get_public_schedule_kdk_state(': 'a120ebba4574e05b373db8277642785a', 'get_public_guest_pass_kdk_state(': 'bdac2fd3e9d32de87f78d77e8da5de03', 'get_public_guest_pass(': '2b2c9c268ed7a23107d7cd8e1afffa85' };
const M04 = () => { let t = M('04_post_verify_READONLY.sql'); for (const [k, pm] of Object.entries(PROD_MD5S)) { const tk = Object.keys(md5Before).find((x) => x.startsWith(k)); console.log(`INFO  04 md5 ${k.slice(0, -1)} 테스트 ${md5Before[tk] === pm ? '= 운영' : '≠ 운영(치환)'}`); t = t.replaceAll(pm, md5Before[tk]); } return t; };
const postA = await q(M04());
check('적용 후 검증(B 전): pass_before_b 전부 true · 단일 결과 표 · 행 ≥ 19', postA.length >= 19 && postA.every((r) => r.pass_before_b === true), J(postA.filter((r) => r.pass_before_b !== true)));
check('적용 후 검증(B 전): P6 = false · B0 = true(B 미적용 표시)', postA.find((r) => /^P6/.test(r.check_name)).ok === false && postA.find((r) => /^B0/.test(r.check_name)).ok === true);
// 05 노출 검증 — 마지막 결과 = 결과 표 1개 · 출력에 토큰 · 계좌번호 · 세션 id 없음
const SECRET = /(qa-token|000-00-0000000|가상은행|가상예금주|KDK-OFF|KDK-LIVE|10,?000)/;
const run05 = async () => { const res = await db.exec(M('05_exposure_check_ROLLBACK_ONLY.sql')); return res[res.length - 1].rows; };
const snap = async () => J({ md5: await fnMd5(), meta: await q(`select * from public.kdk_session_meta order by session_id`), gp: await q(`select id, is_active from public.club_schedule_guest_passes order by id`), role: (await one(`select current_user u`)).u });
{ const s0 = await snap(); const e = await run05();
  console.log('INFO  05(B 전):', e.map((r) => `${r.check_name.split(' ')[0]}=${r.ok}/${r.n_checked}`).join(' '));
  check('05(B 전): pass_before_b 전부 true · 행 13 · E7 false · E8 true', e.length === 13 && e.every((r) => r.pass_before_b === true) && e.find((r) => /^E7/.test(r.check_name)).ok === false && e.find((r) => /^E8/.test(r.check_name)).ok === true, J(e.filter((r) => r.pass_before_b !== true)));
  check('05(B 전): E1 · E2 · E3 · E4 실제 대상 1개 이상 · R0 anon · Z 역할 원상', ['E1 ', 'E2 ', 'E3 ', 'E4 '].every((p) => e.find((r) => r.check_name.startsWith(p)).n_checked >= 1) && e.find((r) => /^R0/.test(r.check_name)).ok === true && e.find((r) => /^Z/.test(r.check_name)).ok === true);
  check('05 출력: 토큰 · 계좌번호 · 금액 · 세션 id 없음', !SECRET.test(J(e)), J(e).match(SECRET)?.[0]);
  check('05 실행 후 함수 · 데이터 · 권한 · 역할 그대로', (await snap()) === s0); }
// 대상 0개 → PASS 금지(활성 Guest Pass 를 모두 끈 상태를 트랜잭션 안에서 만들고 되돌림)
{ await db.exec('begin'); await db.exec('update public.club_schedule_guest_passes set is_active = false');
  const e = await run05(); await db.exec('rollback');
  const e3 = e.find((r) => /^E3/.test(r.check_name)), e4 = e.find((r) => /^E4/.test(r.check_name));
  check('05 대상 0개: E3 · E4 ok = NULL · pass = false · 판정 불가 표시(무조건 PASS 아님)', e3.ok === null && e3.pass_before_b === false && e4.ok === null && e4.pass_after_b === false && /판정 불가/.test(e3.detail + e4.detail), J([e3, e4])); }
// 공개 함수가 재무를 다시 내보내면 05 가 잡아내는지(트랜잭션 안에서 원본 본문으로 임시 교체 후 되돌림)
{ await db.exec('begin');
  await db.exec(`create or replace function public.get_public_kdk_session(p_session_id text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $f$ begin return public._get_public_kdk_session_full_v1(p_session_id); end; $f$`);
  const e = await run05(); await db.exec('rollback');
  check('05 음성 대조: 재무가 새면 E1 · E1b · E2 · E3 가 false', ['E1 ', 'E1b', 'E2 ', 'E3 '].every((p) => e.find((r) => r.check_name.startsWith(p)).ok === false), J(e.map((r) => [r.check_name.slice(0, 3), r.ok]))); }
check('적용 후 검증: md5 4행 · F6 보존 원본 호출처 = 공개 함수 하나', postA.filter((r) => /^M 본문 md5/.test(r.check_name)).length === 4 && postA.find((r) => /^F6/.test(r.check_name)).detail === 'get_public_kdk_session', J(postA.filter((r) => /^(M|F6)/.test(r.check_name))));

// ── 4. Migration B ──
const anonMetaBefore = await asRole('anon', `select session_id, guest_fee from public.kdk_session_meta order by 1`);
check('B 전: anon guest_fee 직접 조회 가능(문제 재현)', anonMetaBefore.some((r) => r.guest_fee === 10000));
const metaSnap = async () => J({ rows: await q(`select * from public.kdk_session_meta order by session_id`),
  priv: await q(`select r, p, has_table_privilege(r, 'public.kdk_session_meta', p) v from unnest(array['authenticated','service_role']) r, unnest(array['select','insert','update','delete']) p order by 1, 2`),
  anonW: await q(`select p, has_table_privilege('anon', 'public.kdk_session_meta', p) v from unnest(array['insert','update','delete']) p order by 1`),
  rls: await q(`select relrowsecurity from pg_class where oid = 'public.kdk_session_meta'::regclass`),
  pol: await q(`select polname, polcmd, polroles::text from pg_policy where polrelid = 'public.kdk_session_meta'::regclass order by 1`) });
const mB0 = await metaSnap();
// 같은 트랜잭션 검증 실패 → 전체 취소
{ let e = ''; try { await db.exec(M('02b_migration_kdk_session_meta_anon_columns.sql').replace("raise notice 'public_kdk_minimize B verify OK", "raise exception 'forced B verify fail")); } catch (x) { e = x.message; await db.exec('rollback'); }
  check('B 트랜잭션: 검증 실패 → 권한 변경까지 전부 취소(anon guest_fee 그대로 조회 가능)', /forced B verify fail/.test(e) && (await one(`select has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select') a`)).a === true && (await metaSnap()) === mB0, e); }
const resB = await db.exec(M('02b_migration_kdk_session_meta_anon_columns.sql'));
const sumB = resB[resB.length - 1].rows;
check('B 요약 표(S1~S7) 전부 ok · SQL Editor 마지막 결과 = 요약', sumB.length === 7 && sumB.every((r) => r.ok === true), J(sumB));
check('B: authenticated · service_role 권한 · anon 쓰기 권한 · RLS · 정책 · 데이터 무변경', (await metaSnap()) === mB0);
{ let e = ''; try { await db.exec(M('02b_migration_kdk_session_meta_anon_columns.sql')); } catch (x) { e = x.message; await db.exec('rollback'); }
  check('B 재실행 → 이미 적용됨으로 중단', /이미 적용됐거나/.test(e), e); }
let feeDenied = false; try { await asRole('anon', `select guest_fee from public.kdk_session_meta`); } catch (e) { feeDenied = /permission denied/.test(e.message); }
check('B: anon guest_fee 조회 차단', feeDenied);
const pubCols = await asRole('anon', `select session_id, club_id, club_schedule_id, court_count, group_courts, ticker_message, updated_at from public.kdk_session_meta order by 1`);
check('B: anon 공개 7개 컬럼 조회 유지(전광판 · 일정 연결)', pubCols.length === 2 && pubCols.find((r) => r.session_id === 'KDK-OFF-1')?.club_schedule_id === SCH1, J(pubCols));
const authFee = await asRole('authenticated', `select session_id, ticker_message, guest_fee from public.kdk_session_meta order by 1`);
check('B: authenticated(로그인 전광판 · Guest Pass 미리보기) guest_fee 조회 유지', authFee.length === 2 && authFee.find((r) => r.session_id === 'KDK-OFF-1')?.guest_fee === 10000, J(authFee));
check('B: 공개 Guest Pass 게스트비(security definer RPC) 유지', J(await call('get_public_guest_pass', 'qa-token-1')) === J(before.gp));
const postB = await q(M04());
check('적용 후 검증(B 후): pass_after_b 전부 true · P6 = true · B0 = false', postB.every((r) => r.pass_after_b === true) && postB.find((r) => /^P6/.test(r.check_name)).ok === true && postB.find((r) => /^B0/.test(r.check_name)).ok === false, J(postB.filter((r) => r.pass_after_b !== true)));
// 05 노출 검증(anon · ROLLBACK) — get_public_kdk_sessions 이 이 DB 에서 동작하는지 먼저
const exp = await run05();
check('05(B 후): pass_after_b 전부 true · E7 true · E8 false', exp.length === 13 && exp.every((r) => r.pass_after_b === true) && exp.find((r) => /^E7/.test(r.check_name)).ok === true && exp.find((r) => /^E8/.test(r.check_name)).ok === false, J(exp.filter((r) => r.pass_after_b !== true)));
check('노출 검증 후 데이터 · 권한 그대로(ROLLBACK)', J(await fnMd5()) === J(md5A) && (await one(`select count(*)::int n from public.teyeon_archive_v1`)).n === 3);

// ── 5. 롤백 B → A ──
const resRb = await db.exec(M('03b_rollback_kdk_session_meta_anon_columns.sql'));
check('롤백 B 요약 표(RB1~RB3) 전부 ok · 나머지 권한 · 데이터 무변경', resRb[resRb.length - 1].rows.length === 3 && resRb[resRb.length - 1].rows.every((r) => r.ok === true) && (await metaSnap()) === mB0, J(resRb[resRb.length - 1].rows));
{ let e = ''; try { await db.exec(M('03b_rollback_kdk_session_meta_anon_columns.sql')); } catch (x) { e = x.message; await db.exec('rollback'); }
  check('롤백 B 재실행 → 중단(이미 롤백됨)', /이미 롤백됨/.test(e), e); }
const anonMetaAfterRb = await asRole('anon', `select session_id, guest_fee from public.kdk_session_meta order by 1`);
check('롤백 B: anon 테이블 조회 원상(guest_fee 포함)', J(anonMetaAfterRb) === J(anonMetaBefore));
const resR = await db.exec(MA('03_rollback_public_kdk_no_finance.sql'));
check('롤백 A 요약 표(R1~R3) 전부 ok', resR[resR.length - 1].rows.length === 3 && resR[resR.length - 1].rows.every((r) => r.ok === true), J(resR[resR.length - 1].rows));
check('롤백 A: service_role 실행 권한 유지', (await one(`select has_function_privilege('service_role', 'public.get_public_kdk_session(text)', 'execute') a`)).a === true);
{ const now = await fnMd5(); const diff = Object.keys({ ...now, ...md5Before }).filter((k) => now[k] !== md5Before[k]); check('롤백 A: 함수 본문 · 목록 원상(md5 전부 동일)', diff.length === 0, J(diff)); }
check('롤백 A: 공개 응답 원상(정산 · 계좌 포함)', J(await call('get_public_kdk_session', 'KDK-OFF-1')) === J(before.off1));
check('롤백 A: anon 실행 권한 원상', (await one(`select has_function_privilege('anon', 'public.get_public_kdk_session(text)', 'execute') a`)).a === true);
let rbAgain = ''; try { await db.exec(MA('03_rollback_public_kdk_no_finance.sql')); } catch (e) { rbAgain = e.message; await db.exec('rollback'); }
check('롤백 A 재실행 → 중단(이미 롤백됨)', /이미 롤백됨|적용 전 상태/.test(rbAgain));
// 다시 적용 가능
await db.exec(MA('02_migration_public_kdk_no_finance.sql'));
check('롤백 후 재적용 가능', !FIN.test(J(await call('get_public_kdk_session', 'KDK-OFF-1'))));

const passed = results.filter(Boolean).length;
console.log(`PUBLIC KDK minimize SQL verify: ${passed}/${results.length} ${passed === results.length ? 'PASS' : 'FAIL'}`);
if (passed !== results.length) process.exit(1);
