// FRIENDSHIP F1.4 SQL 검증 — TEYEON 회원 로그인 기반 최초 결과 입력. PGlite + Supabase 유사 stub(가상 계정). 운영 DB 접속 없음.
//   usage: node scripts/verify_friendship_f1_4_sql.mjs <pglite dist/index.js 경로> [sqlDir=supabase/friendship]
//   한계: PGlite 는 단일 연결 — '동시' 요청은 같은 기준 version 으로 차례로 보낸 요청으로 확인(advisory+행 잠금 직렬화와 같은 판정 경로).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PGLITE = process.argv[2];
const DIR = process.argv[3] || 'supabase/friendship';
if (!PGLITE) { console.error('usage: node scripts/verify_friendship_f1_4_sql.mjs <pglite dist/index.js> [sqlDir]'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.resolve(PGLITE)).href);
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const F1 = read('add_friendship_platform.sql'), F11 = read('add_friendship_f1_1_safety.sql'), F12 = read('add_friendship_f1_2_safety.sql'), F13 = read('add_friendship_f1_3_participant_pass.sql');
const MIG = read('add_friendship_f1_4_member_scoring.sql'), RB = read('rollback_friendship_f1_4_member_scoring.sql');
const PRE = read('verify_friendship_f1_4_preflight_READONLY.sql'), POST = read('verify_friendship_f1_4_post_READONLY.sql');

const results = [];
const check = (name, cond, detail = '') => { results.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  — ' + String(detail).slice(0, 300) : ''}`); };
const J = JSON.stringify;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = {
  ceo: id(0xc1), scorer: id(0xa2),
  a: id(0x101), b: id(0x102), c: id(0x103),          // TEYEON 참가 회원(P0 · P2 · P4)
  wd: id(0x104), guest: id(0x105), inact: id(0x106), amb: id(0x107),
  non: id(0x108),                                     // 회원이지만 이 행사 참가자 아님
  unlinked: id(0x109),                                // 로그인만(members 연결 없음)
};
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
  create table public.members (id uuid primary key, nickname text, role text, club_id uuid, auth_user_id uuid);
  create table public.matches (id text primary key);
  create table public.kdk_session_meta (session_id text primary key);
  create table public.teyeon_archive_v1 (id text primary key);
  create table public.hosted_tournaments (id uuid primary key);
  insert into public.profiles values
    ('${U.ceo}', 'CEO', '대표', null), ('${U.scorer}', 'MEMBER', '기록원', null),
    ('${U.a}', 'MEMBER', 'A', null), ('${U.b}', 'MEMBER', 'B', null), ('${U.c}', 'OPERATOR', 'C', null),
    ('${U.wd}', 'MEMBER', '탈회', null), ('${U.guest}', 'GUEST', '게스트', null), ('${U.inact}', 'MEMBER', '비활성', null),
    ('${U.amb}', 'MEMBER', '모호', null), ('${U.non}', 'MEMBER', '비참가', null), ('${U.unlinked}', 'MEMBER', '미연결', null);
  insert into public.members values
    ('${id(0x201)}', 'A회원', '정회원', null, '${U.a}'), ('${id(0x202)}', 'B회원', '정회원', null, '${U.b}'),
    ('${id(0x203)}', 'C회원', '정회원, 경기', null, '${U.c}'), ('${id(0x204)}', '탈회회원', '정회원, 탈회', null, '${U.wd}'),
    ('${id(0x205)}', '게스트회원', '게스트', null, '${U.guest}'), ('${id(0x206)}', '비활성회원', '정회원', null, '${U.inact}'),
    ('${id(0x207)}', '모호1', '정회원', null, '${U.amb}'), ('${id(0x208)}', '모호2', '정회원', null, '${U.amb}'),
    ('${id(0x209)}', '비참가회원', '정회원', null, '${U.non}'), ('${id(0x20a)}', '계정없음회원', '정회원', null, null);
`);
try { await db.exec('create publication supabase_realtime;'); } catch { /* 일부 빌드 */ }
await db.exec(F1); await db.exec(F11); await db.exec(F12); await db.exec(F13);

const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
async function as(role, uid, sql, params) {
  try {
    await db.exec('begin'); await db.exec(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || '']);
    const r = await db.query(sql, params); await db.exec('commit'); return { rows: r.rows };
  } catch (e) { try { await db.exec('rollback'); } catch { /* noop */ } return { err: e.message }; }
}
const rpc = async (uid, fn, args = {}, role = 'authenticated') => {
  const keys = Object.keys(args);
  const r = await as(role, uid, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, keys.map((k) => args[k]));
  return r.err ? { err: r.err } : r.rows[0].r;
};
const anonRpc = (fn, args) => rpc('', fn, args, 'anon');
const evVer = async (ev) => (await one('select version from friendship_events where id=$1', [ev])).version;
const upd = (ev, patch) => evVer(ev).then((v) => rpc(U.ceo, 'friendship_update_event', { p_event: ev, p_patch: J(patch), p_expected_version: v }));

// 행사: 12명(짝수 TEYEON · 홀수 MINAMZ). 회원 연결: P0=A · P2=B · P4=C · P6=탈회 · P5=게스트 · P8=비활성(경기 없음) · P9/P10=모호(같은 계정 2명) · P11=계정 없는 회원
async function makeEvent(slug, links, inactive = []) {
  const ev = (await rpc(U.ceo, 'friendship_create_event', { p_slug: slug, p_title: slug })).event_id;
  for (const [code, sort] of [['TEYEON', 1], ['MINAMZ', 2]]) await rpc(U.ceo, 'friendship_upsert_club', { p_event: ev, p_code: code, p_name: code, p_short_name: null, p_color: null, p_logo_url: null, p_sort: sort });
  const up = await rpc(U.ceo, 'friendship_upsert_players', { p_event: ev, p_players: J(Array.from({ length: 12 }, (_, i) => ({ name: `${slug}-${String(i).padStart(2, '0')}`, club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: 0, group: '', member_id: links[i] ?? null, active: !inactive.includes(i) }))) });
  if (!up?.ok) throw new Error('upsert players ' + J(up));
  const P = (await q('select id from friendship_players where event_id=$1 order by display_name', [ev])).map((r) => r.id);
  await rpc(U.ceo, 'friendship_set_courts', { p_event: ev, p_courts: J([1, 2, 3].map((c) => ({ court_no: c, group: '', active: true }))) });
  await rpc(U.ceo, 'friendship_replace_draw', { p_event: ev, p_matches: J([
    { round: 1, seq: 1, team1: [P[0], P[1]], team2: [P[2], P[3]] }, { round: 1, seq: 2, team1: [P[4], P[5]], team2: [P[6], P[7]] },
    { round: 2, seq: 3, team1: [P[0], P[2]], team2: [P[1], P[3]] }, { round: 2, seq: 4, team1: [P[4], P[6]], team2: [P[5], P[7]] },
    { round: 3, seq: 5, team1: [P[9], P[1]], team2: [P[10], P[3]] }]) });
  for (const st of ['roster', 'draw']) await upd(ev, { status: st });
  await upd(ev, { win_score: 6, tie_policy: 'reject' });
  return { ev, P };
}
const LINKS = { 0: id(0x201), 2: id(0x202), 4: id(0x203), 6: id(0x204), 5: id(0x205), 8: id(0x206), 9: id(0x207), 10: id(0x208), 11: id(0x20a) };
const { ev: EV, P } = await makeEvent('friendship-2026', LINKS, [8]);
const { ev: EV2, P: P2 } = await makeEvent('fm-other', { 0: id(0x201) });   // 다른 행사: A 는 그 행사 P0
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.scorer, p_role: 'scorer' });
const M = async (ev, seq) => one('select * from friendship_matches where event_id=$1 and seq=$2', [ev, seq]);
const start = async (ev, seq, court) => { const m = await M(ev, seq); return rpc(U.ceo, 'friendship_start_match', { p_match: m.id, p_court: court, p_expected_version: m.version }); };
const hashOf = async (name) => (await one(`select md5(replace(prosrc, E'\\r', '')) h from pg_proc where proname = $1`, [name]))?.h;
const H0 = { c: await hashOf('friendship_complete_match'), a: await hashOf('friendship_amend_score'), p: await hashOf('friendship_participant_submit_result'), w: await hashOf('friendship_participant_whoami') };
const who = (uid, ev = EV) => rpc(uid, 'friendship_member_whoami', { p_event: ev });
const sub = (uid, ev, m, s1, s2, v) => rpc(uid, 'friendship_member_submit_result', { p_event: ev, p_match: m, p_score1: s1, p_score2: s2, p_expected_version: v });

// ── 1. preflight → migration → 재실행 → post ─────────────────────────────
const preRes = await db.exec(PRE);
const pre1 = preRes.find((r) => r.fields?.some((f) => f.name === 'check_name'))?.rows || [];
const pre2 = preRes[preRes.length - 1].rows;
check('1.1 preflight: P1~P5 전부 ok', pre1.length === 5 && pre1.every((r) => r.ok === true), J(pre1));
const st = Object.fromEntries(pre2.map((r) => [r.display_name, r.status]));
check('1.2 preflight 연결 현황: OK(A·B·C) · WITHDRAWN · GUEST · INACTIVE · AMBIGUOUS · NO_AUTH_LINK · NO_MEMBER_LINK 구분',
  st['friendship-2026-00'] === 'OK' && st['friendship-2026-02'] === 'OK' && st['friendship-2026-04'] === 'OK'
  && st['friendship-2026-06'] === 'WITHDRAWN' && st['friendship-2026-05'] === 'GUEST' && st['friendship-2026-08'] === 'INACTIVE'
  && st['friendship-2026-09'] === 'AMBIGUOUS' && st['friendship-2026-11'] === 'NO_AUTH_LINK' && st['friendship-2026-01'] === 'NO_MEMBER_LINK', J(st));
const mres = await db.exec(MIG);
const sum = mres[mres.length - 1].rows;
check('1.3 migration 적용 · 요약 M1~M4 전부 ok', sum.length === 4 && sum.every((r) => r.ok === true), J(sum));
let again = ''; try { await db.exec(MIG); } catch (e) { again = e.message; await db.exec('rollback').catch(() => {}); }
check('1.4 재실행 → 이미 적용됨으로 중단', /이미 적용됨/.test(again), again);
const post = await q(POST);
check('1.5 post: Q1~Q6 ok (Q7 은 40명 행사 전용 — 여기선 12명)', post.slice(0, 6).every((r) => r.ok === true), J(post));
check('1.6 기존 complete · amend · 링크 submit · 링크 whoami 본문 무변경',
  (await hashOf('friendship_complete_match')) === H0.c && (await hashOf('friendship_amend_score')) === H0.a
  && (await hashOf('friendship_participant_submit_result')) === H0.p && (await hashOf('friendship_participant_whoami')) === H0.w);
const args = await one(`select pg_get_function_arguments(oid) a from pg_proc where proname = 'friendship_member_submit_result'`);
check('1.7 제출 RPC 인자에 선수 id · 이름 없음(권한 = 로그인 계정만)', !/player|name/i.test(args.a), args.a);

// ── 2. 실행 권한 · 계정 판정 ─────────────────────────────────────────────
check('2.1 anon: whoami 실행 권한 없음', /permission denied/.test((await anonRpc('friendship_member_whoami', { p_event: EV }))?.err || ''));
check('2.2 anon: 제출 실행 권한 없음', /permission denied/.test((await anonRpc('friendship_member_submit_result', { p_event: EV, p_match: (await M(EV, 1)).id, p_score1: 6, p_score2: 1, p_expected_version: 1 }))?.err || ''));
check('2.3 authenticated: 내부 판정 함수 직접 실행 불가', /permission denied/.test((await rpc(U.a, 'friendship_member_player', { p_event: EV }))?.err || ''));
const wa = await who(U.a);
check('2.4 A 회원: 본인 선수(P0) 자동 식별 · 진행 경기 없음', wa.ok && wa.player_id === P[0] && wa.playing === null, J(wa));
check('2.5 로그인만(회원 미연결) → not_linked', (await who(U.unlinked))?.reason === 'not_linked');
check('2.6 회원이지만 이 행사 비참가 → not_linked', (await who(U.non))?.reason === 'not_linked');
check('2.7 탈회 회원 → not_linked', (await who(U.wd))?.reason === 'not_linked');
check('2.8 GUEST 계정 → not_linked', (await who(U.guest))?.reason === 'not_linked');
check('2.9 비활성 선수 연결 계정 → not_linked', (await who(U.inact))?.reason === 'not_linked');
check('2.10 한 계정이 같은 행사 선수 2명 → ambiguous_member', (await who(U.amb))?.reason === 'ambiguous_member');
check('2.11 다른 행사에서는 그 행사 선수로만(EV2 → P2[0])', (await who(U.a, EV2))?.player_id === P2[0]);

// ── 3. DRAW 상태 차단 → LIVE ───────────────────────────────────────────
const m1d = await M(EV, 1);
check('3.1 DRAW 상태: 본인 경기 제출 → event_status_not_allowed', (await sub(U.a, EV, m1d.id, 6, 1, m1d.version))?.reason === 'event_status_not_allowed');
await upd(EV, { status: 'live' }); await upd(EV2, { status: 'live' });
await start(EV, 1, 1);
const m1 = await M(EV, 1);
const wa2 = await who(U.a);
check('3.2 LIVE · 경기 시작 후 whoami: 진행 중 경기 = #1 · version', wa2.playing?.match_id === m1.id && wa2.playing?.version === m1.version, J(wa2));

// ── 4. 차단 사례 ───────────────────────────────────────────────────────
check('4.1 다른 회원(C · 이 경기 미출전) → not_in_match', (await sub(U.c, EV, m1.id, 6, 1, m1.version))?.reason === 'not_in_match');
check('4.2 비참가 회원 → not_linked', (await sub(U.non, EV, m1.id, 6, 1, m1.version))?.reason === 'not_linked');
check('4.3 회원 미연결 로그인(MINAMZ 선수 계정 등) → not_linked', (await sub(U.unlinked, EV, m1.id, 6, 1, m1.version))?.reason === 'not_linked');
check('4.4 탈회 · GUEST · 모호 계정 → 거부', (await sub(U.wd, EV, m1.id, 6, 1, m1.version))?.reason === 'not_linked'
  && (await sub(U.guest, EV, m1.id, 6, 1, m1.version))?.reason === 'not_linked' && (await sub(U.amb, EV, m1.id, 6, 1, m1.version))?.reason === 'ambiguous_member');
check('4.5 다른 행사 id 로 이 경기 → not_found(행사 간 우회 불가)', (await sub(U.a, EV2, m1.id, 6, 1, m1.version))?.reason === 'not_found');
check('4.6 동점 → tie_requires_staff', (await sub(U.a, EV, m1.id, 5, 5, m1.version))?.reason === 'tie_requires_staff');
check('4.7 승리 점수 불일치(5:3 · 7:5) → win_score_mismatch', (await sub(U.a, EV, m1.id, 5, 3, m1.version))?.reason === 'win_score_mismatch' && (await sub(U.a, EV, m1.id, 7, 5, m1.version))?.reason === 'win_score_mismatch');
check('4.8 점수 범위 밖 → invalid_score', (await sub(U.a, EV, m1.id, -1, 6, m1.version))?.reason === 'invalid_score');
check('4.9 오래된 version → stale', (await sub(U.a, EV, m1.id, 6, 1, m1.version - 1))?.reason === 'stale');
check('4.10 대기 경기(#3) → not_playing', (await sub(U.a, EV, (await M(EV, 3)).id, 6, 1, (await M(EV, 3)).version))?.reason === 'not_playing');
check('4.11 차단 시도 뒤 경기 그대로 playing · 점수 없음', (await M(EV, 1)).status === 'playing' && (await M(EV, 1)).score1 === null);

// ── 5. 패배팀 입력 성공 · 이력 · 중복 차단 ───────────────────────────────
const tick0 = (await one('select version::int v from friendship_event_ticks where event_id=$1', [EV]))?.v ?? 0;
const ok1 = await sub(U.a, EV, m1.id, 3, 6, m1.version);   // A(1팀) 패배 결과
check('5.1 A 회원: 본인 팀이 진 결과(3:6) 입력 성공', ok1.ok === true && ok1.version === m1.version + 1, J(ok1));
const m1c = await M(EV, 1);
check('5.2 경기 complete · 3:6 · updated_by = A 계정', m1c.status === 'complete' && m1c.score1 === 3 && m1c.score2 === 6 && m1c.updated_by === U.a);
const h1 = await one(`select * from friendship_score_history where match_id=$1 and action='complete'`, [m1.id]);
check('5.3 감사 이력: actor = A 계정 · actor_kind = participant · actor_player = P0', h1.actor === U.a && h1.actor_kind === 'participant' && h1.actor_player === P[0], J(h1));
const dup = await sub(U.b, EV, m1.id, 6, 1, m1c.version);
check('5.3b 실시간 신호(friendship_event_ticks) 증가 — 전광판 · 순위 · LIVE 구독 경로', ((await one('select version::int v from friendship_event_ticks where event_id=$1', [EV]))?.v ?? 0) > tick0);
const rk = await rpc('', 'get_public_friendship_event', { p_slug: 'friendship-2026' }, 'anon');
const rP2 = (rk.ranking?.all || []).find((x) => x.player_id === P[2]);
const rP0 = (rk.ranking?.all || []).find((x) => x.player_id === P[0]);
check('5.3c 공개 순위에 회원 입력 결과 반영(P2 1승 · P0 1패)', rP2?.wins === 1 && rP0?.losses === 1, J([rP2, rP0]).slice(0, 200));
check('5.4 상대 팀 B 가 같은 경기 다시 입력 → already_complete(현재 점수 3:6)', dup.reason === 'already_complete' && dup.score1 === 3 && dup.score2 === 6, J(dup));
check('5.5 A 재입력 → already_complete', (await sub(U.a, EV, m1.id, 6, 0, m1c.version))?.reason === 'already_complete');
const lr = await rpc(U.scorer, 'friendship_list_participant_results', { p_event: EV });
check('5.6 운영진 확인 목록에 회원 입력 표시(이름 · 점수)', lr.ok && lr.results.some((x) => x.match_id === m1.id && x.player_id === P[0] && x.score1 === 3));

// ── 6. 동시 입력 · 운영진 · 링크와 경합 ─────────────────────────────────
await start(EV, 2, 2);
const m2 = await M(EV, 2);
const c1 = await sub(U.c, EV, m2.id, 6, 2, m2.version);
const c2 = await rpc(U.ceo, 'friendship_complete_match', { p_match: m2.id, p_score1: 2, p_score2: 6, p_expected_version: m2.version });
check('6.1 같은 version 으로 회원 → 운영진 순 제출: 회원 1건만 성공 · 운영진 거부(stale/not_playing)', c1.ok === true && c2.ok !== true && ['stale', 'not_playing'].includes(c2.reason), J([c1, c2]));
check('6.2 결과는 회원 값(6:2) 그대로', (await M(EV, 2)).score1 === 6 && (await M(EV, 2)).score2 === 2);
await start(EV, 3, 1);
const m3 = await M(EV, 3);
const s1 = await rpc(U.scorer, 'friendship_complete_match', { p_match: m3.id, p_score1: 6, p_score2: 4, p_expected_version: m3.version });
const s2 = await sub(U.b, EV, m3.id, 4, 6, m3.version);
check('6.3 운영진(scorer) 대리 입력 성공 → 뒤이은 회원 입력 already_complete', s1.ok === true && s2.reason === 'already_complete', J([s1, s2]));
// 링크(F1.3)와 경합: P5 링크 발급 → 링크로 먼저 저장 → 회원 C 입력 already_complete
await start(EV, 4, 2);
const m4 = await M(EV, 4);
const iss = await rpc(U.ceo, 'friendship_issue_player_passes', { p_event: EV, p_players: `{${P[5]}}` });
const tok = iss.issued?.[0]?.token;
const p1 = await anonRpc('friendship_participant_submit_result', { p_event: EV, p_token: tok, p_match: m4.id, p_score1: 2, p_score2: 6, p_expected_version: m4.version });
const p2 = await sub(U.c, EV, m4.id, 6, 2, m4.version);
check('6.4 기존 링크 입력 먼저 → 회원 입력 already_complete(링크 기능 무회귀)', p1.ok === true && p2.reason === 'already_complete', J([p1, p2]));

// ── 7. 운영진 정정 · 링크 폐기 ─────────────────────────────────────────
const m1v = (await M(EV, 1)).version;
const am = await rpc(U.ceo, 'friendship_amend_score', { p_match: m1.id, p_score1: 6, p_score2: 4, p_reason: 'F24 검증 정정', p_expected_version: m1v });
check('7.1 운영진 점수 정정(회원 입력 경기) 성공', am.ok === true && (await M(EV, 1)).score1 === 6, J(am));
check('7.2 정정 뒤 회원 재입력 → already_complete', (await sub(U.a, EV, m1.id, 3, 6, (await M(EV, 1)).version))?.reason === 'already_complete');
check('7.3 회원은 정정 RPC 사용 불가(forbidden)', (await rpc(U.a, 'friendship_amend_score', { p_match: m1.id, p_score1: 3, p_score2: 6, p_reason: 'x', p_expected_version: (await M(EV, 1)).version }))?.reason === 'forbidden');
const rv = await rpc(U.ceo, 'friendship_revoke_player_passes', { p_event: EV });
check('7.4 링크 전체 폐기(기존 RPC) → 폐기 링크로 whoami · 제출 invalid_pass', rv.ok && (await anonRpc('friendship_participant_whoami', { p_event: EV, p_token: tok }))?.reason === 'invalid_pass');
check('7.5 링크 폐기 뒤에도 회원 whoami 정상', (await who(U.a))?.player_id === P[0]);

// ── 8. FINISHED 차단 · 롤백 · 재적용 ────────────────────────────────────
const m5w = await M(EV, 5);
await rpc(U.ceo, 'friendship_set_match_cancelled', { p_match: m5w.id, p_cancel: true, p_reason: 'F24 검증', p_expected_version: m5w.version });
const fin = await upd(EV, { status: 'finished' });
check('8.1 FINISHED: 회원 제출 → event_status_not_allowed', fin.ok && (await sub(U.a, EV, m3.id, 6, 1, (await M(EV, 3)).version))?.reason === 'event_status_not_allowed', J(fin));
const before = J(await q('select id, status, score1, score2, version from friendship_matches order by id'));
const hist0 = (await one('select count(*)::int n from friendship_score_history')).n;
const rb = await db.exec(RB);
const rbs = rb[rb.length - 1].rows;
check('8.2 롤백: R1 · R2 ok', rbs.every((r) => r.ok === true), J(rbs));
check('8.3 롤백 뒤 경기 · 점수 · 이력 행 그대로', J(await q('select id, status, score1, score2, version from friendship_matches order by id')) === before && (await one('select count(*)::int n from friendship_score_history')).n === hist0);
const re = await db.exec(MIG);
check('8.4 롤백 후 재적용 가능', re[re.length - 1].rows.every((r) => r.ok === true));

const pass = results.filter(Boolean).length;
console.log(`\nTOTAL ${pass} / ${results.length}`);
process.exit(pass === results.length ? 0 : 1);
