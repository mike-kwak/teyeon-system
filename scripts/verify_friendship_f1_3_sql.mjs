// FRIENDSHIP F1.3 SQL 검증 — 참가자 개인 입력 링크 · 승리팀 최초 결과 입력. PGlite + Supabase 유사 stub. 운영 DB 접속 없음.
//   usage: node scripts/verify_friendship_f1_3_sql.mjs <pglite dist/index.js 경로> [sqlDir=supabase/friendship]
//   한계: PGlite 는 단일 연결 — '동시' 요청은 같은 기준 version 으로 차례로 보낸 두 요청으로 확인한다(advisory+행 잠금 직렬화 결과와 동일한 판정 경로).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PGLITE = process.argv[2];
const DIR = process.argv[3] || 'supabase/friendship';
if (!PGLITE) { console.error('usage: node scripts/verify_friendship_f1_3_sql.mjs <pglite dist/index.js> [sqlDir]'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.resolve(PGLITE)).href);
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const F1 = read('add_friendship_platform.sql'), F11 = read('add_friendship_f1_1_safety.sql'), F12 = read('add_friendship_f1_2_safety.sql');
const MIG = read('add_friendship_f1_3_participant_pass.sql'), RB = read('rollback_friendship_f1_3_participant_pass.sql');
const PRE = read('verify_friendship_f1_3_preflight_READONLY.sql'), POST = read('verify_friendship_f1_3_post_READONLY.sql');
const PROBE = read('verify_friendship_f1_3_permissions_ROLLBACK_ONLY.sql');
const F12_POST = read('verify_friendship_f1_2_post_READONLY.sql'), F12_PROBE = read('verify_friendship_f1_2_permissions_ROLLBACK_ONLY.sql');

const results = [];
const check = (name, cond, detail = '') => { results.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  — ' + String(detail).slice(0, 300) : ''}`); };
const J = JSON.stringify;
const U = {
  ceo: '00000000-0000-4000-8000-0000000000c1', admin: '00000000-0000-4000-8000-0000000000c2',
  member: '00000000-0000-4000-8000-0000000000a1', scorer: '00000000-0000-4000-8000-0000000000a2',
  evAdmin: '00000000-0000-4000-8000-0000000000a3', otherAdmin: '00000000-0000-4000-8000-0000000000a4',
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
  create table public.members (id uuid primary key, nickname text);
  create table public.matches (id text primary key);
  create table public.kdk_session_meta (session_id text primary key);
  create table public.teyeon_archive_v1 (id text primary key);
  create table public.hosted_tournaments (id uuid primary key);
  insert into public.profiles values
    ('${U.ceo}', 'CEO', '대표', 'c@x.invalid'), ('${U.admin}', 'ADMIN', '관리', 'a@x.invalid'), ('${U.member}', 'MEMBER', '회원', 'm@x.invalid'),
    ('${U.scorer}', 'MEMBER', '기록원', 's@x.invalid'), ('${U.evAdmin}', 'MEMBER', '운영진', 'e@x.invalid'), ('${U.otherAdmin}', 'MEMBER', '타행사', 'o@x.invalid');
`);
try { await db.exec('create publication supabase_realtime;'); } catch { /* 일부 빌드 */ }
await db.exec(F1); await db.exec(F11); await db.exec(F12);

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
const evVer = async (id) => (await one('select version from friendship_events where id=$1', [id])).version;
const upd = (uid, ev, patch) => evVer(ev).then((v) => rpc(uid, 'friendship_update_event', { p_event: ev, p_patch: J(patch), p_expected_version: v }));

// ── 행사 2개(EV: live · EV2: 다른 행사) ────────────────────────────────────
async function makeEvent(slug, n) {
  const ev = (await rpc(U.ceo, 'friendship_create_event', { p_slug: slug, p_title: slug })).event_id;
  for (const [code, sort] of [['TEYEON', 1], ['MINAMZ', 2]]) await rpc(U.ceo, 'friendship_upsert_club', { p_event: ev, p_code: code, p_name: code, p_short_name: null, p_color: null, p_logo_url: null, p_sort: sort });
  await rpc(U.ceo, 'friendship_upsert_players', { p_event: ev, p_players: J(Array.from({ length: n }, (_, i) => ({ name: `${slug}${String(i + 1).padStart(2, '0')}`, club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: 0, group: '', member_id: null, active: true }))) });
  const P = (await q('select id from friendship_players where event_id=$1 order by display_name', [ev])).map((r) => r.id);
  await rpc(U.ceo, 'friendship_set_courts', { p_event: ev, p_courts: J([1, 2, 3].map((c) => ({ court_no: c, group: '', active: true }))) });
  await rpc(U.ceo, 'friendship_replace_draw', { p_event: ev, p_matches: J([
    { round: 1, seq: 1, team1: [P[0], P[1]], team2: [P[2], P[3]] }, { round: 1, seq: 2, team1: [P[4], P[5]], team2: [P[6], P[7]] },
    { round: 2, seq: 3, team1: [P[0], P[2]], team2: [P[1], P[3]] }, { round: 2, seq: 4, team1: [P[4], P[6]], team2: [P[5], P[7]] }]) });
  for (const st of ['roster', 'draw']) await upd(U.ceo, ev, { status: st });
  await upd(U.ceo, ev, { win_score: 6, tie_policy: 'reject' });
  await upd(U.ceo, ev, { status: 'live' });
  return { ev, P };
}
const { ev: EV, P } = await makeEvent('fm-a', 8);
const { ev: EV2, P: P2 } = await makeEvent('fm-b', 8);
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.evAdmin, p_role: 'admin' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV, p_user: U.scorer, p_role: 'scorer' });
await rpc(U.ceo, 'friendship_set_staff', { p_event: EV2, p_user: U.otherAdmin, p_role: 'admin' });
const M = async (ev, seq) => one('select * from friendship_matches where event_id=$1 and seq=$2', [ev, seq]);
const start = async (uid, ev, seq, court) => { const m = await M(ev, seq); return rpc(uid, 'friendship_start_match', { p_match: m.id, p_court: court, p_expected_version: m.version }); };
const hashOf = async (name) => (await one(`select md5(replace(prosrc, E'\\r', '')) h from pg_proc where proname = $1`, [name]))?.h;
const md5Complete0 = await hashOf('friendship_complete_match');
const md5Amend0 = await hashOf('friendship_amend_score');

// ── 1. preflight → migration → 재실행 → post → permissions ───────────────
const pre = await q(PRE);
check('1.1 preflight: 판정 행 전부 ok', pre.filter((r) => r.ok !== null).every((r) => r.ok === true), J(pre));
const mres = await db.exec(MIG);
const sum = mres[mres.length - 1].rows;
check('1.2 migration 적용 · 요약 S1~S6 전부 ok', sum.length === 6 && sum.every((r) => r.ok === true), J(sum));
let again = ''; try { await db.exec(MIG); } catch (e) { again = e.message; await db.exec('rollback').catch(() => {}); }
check('1.3 재실행 → 이미 적용됨으로 중단', /이미 적용됨/.test(again), again);
const post = await q(POST);
check('1.4 post: Q1~Q9 전부 ok', post.length === 9 && post.every((r) => r.ok === true), J(post.filter((r) => r.ok !== true)));
const pres = await db.exec(PROBE);
const probe = pres[pres.length - 1].rows;
check('1.5 permissions(실제 anon · authenticated 역할): K1~K9 · Z 전부 ok', probe.length === 10 && probe.every((r) => r.ok === true), J(probe.filter((r) => r.ok !== true)));
check('1.6 기존 complete_match · amend_score 본문 무변경', (await hashOf('friendship_complete_match')) === md5Complete0 && (await hashOf('friendship_amend_score')) === md5Amend0);
const f12post = await q(F12_POST);
const f12fails = f12post.filter((r) => r.kind === 'auto' && r.ok !== true);
const f6 = f12fails.find((r) => r.check_name.startsWith('6.')), f11 = f12fails.find((r) => r.check_name.startsWith('11.'));
check('1.7 F1.2 post 회귀: 달라진 항목은 객체 수 점검 6 · 11 뿐 · 차이 = F1.3 추가분(anon RPC +2 · 표 +1 · 이력 열 +2)',
  f12fails.every((r) => r === f6 || r === f11)
  && (!f6 || /anon=friendship_participant_submit_result,friendship_participant_whoami,get_friendship_banners,get_public_friendship_event/.test(f6.detail))
  && (!f11 || /history 17|9/.test(f11.detail)), J(f12fails));

// ── 2. 링크 발급 권한 ───────────────────────────────────────────────────
const iss = (uid, args) => rpc(uid, 'friendship_issue_player_passes', { p_event: EV, ...args });
check('2.1 anon: 발급 RPC 실행 권한 없음', /permission denied/.test((await anonRpc('friendship_issue_player_passes', { p_event: EV }))?.err || ''));
check('2.2 일반 회원: 발급 → forbidden', (await iss(U.member, {}))?.reason === 'forbidden');
check('2.3 행사 scorer: 발급 → forbidden(링크 발급은 admin 이상)', (await iss(U.scorer, {}))?.reason === 'forbidden');
check('2.4 다른 행사 운영진: 발급 → forbidden', (await iss(U.otherAdmin, {}))?.reason === 'forbidden');
const issued = await iss(U.evAdmin, {});
const TOK = Object.fromEntries((issued.issued || []).map((x) => [x.player_id, x.token]));
check('2.5 행사 admin: 활성 선수 8명 발급 · 토큰 형식 fm1_+64hex', issued.ok && issued.issued.length === 8 && Object.values(TOK).every((t) => /^fm1_[0-9a-f]{64}$/.test(t)), J(issued).slice(0, 200));
const raw = J(await q('select * from friendship_player_passes'));
check('2.6 DB 에 토큰 원문 없음(해시만)', !Object.values(TOK).some((t) => raw.includes(t) || raw.includes(t.slice(4))));
check('2.7 다시 발급(재발급 아님) → 기존 유효 링크는 건너뜀', (await iss(U.evAdmin, {}))?.skipped === 8);
const pub = J(await rpc('', 'get_public_friendship_event', { p_slug: 'fm-a' }, 'anon'));
check('2.8 공개 행사 응답에 토큰 · 해시 없음', !Object.values(TOK).some((t) => pub.includes(t)) && !/token|pass/i.test(pub.replace(/passed|bypass/gi, '')), pub.slice(0, 120));
const list = await rpc(U.evAdmin, 'friendship_list_player_passes', { p_event: EV });
check('2.9 현황 RPC: 8명 유효 · 토큰 없음', list.ok && list.players.filter((x) => x.valid).length === 8 && !Object.values(TOK).some((t) => J(list).includes(t)));
const iss2 = await rpc(U.otherAdmin, 'friendship_issue_player_passes', { p_event: EV2 });
const TOK2 = Object.fromEntries(iss2.issued.map((x) => [x.player_id, x.token]));

// ── 3. whoami ───────────────────────────────────────────────────────────
const who = (ev, tok) => anonRpc('friendship_participant_whoami', { p_event: ev, p_token: tok });
const w0 = await who(EV, TOK[P[0]]);
check('3.1 anon: 유효 링크 → 본인 선수 id · 이름', w0.ok && w0.player_id === P[0] && /fm-a01/.test(w0.name), J(w0));
check('3.2 다른 행사 링크 → invalid_pass', (await who(EV, TOK2[P2[0]]))?.reason === 'invalid_pass');
check('3.3 형식이 다른 · 위조 토큰 → invalid_pass', (await who(EV, 'fm1_' + 'a'.repeat(64)))?.reason === 'invalid_pass' && (await who(EV, 'hello'))?.reason === 'invalid_pass' && (await who(EV, P[0]))?.reason === 'invalid_pass');

// ── 4. 결과 제출: 실패 시나리오(서버 검증) ───────────────────────────────
const sub = (tok, m, s1, s2, v, ev = EV) => anonRpc('friendship_participant_submit_result', { p_event: ev, p_token: tok, p_match: m.id, p_score1: s1, p_score2: s2, p_expected_version: v ?? m.version });
const tickOf = async (ev) => (await one('select coalesce(max(version), 0)::int t from friendship_event_ticks where event_id=$1', [ev]))?.t;
let m1 = await M(EV, 1);
check('4.1 대기(waiting) 경기 제출 → not_playing', (await sub(TOK[P[0]], m1, 6, 2))?.reason === 'not_playing');
check('4.2 참가자는 코트 배정 · 시작 불가(운영 RPC → forbidden / anon 실행 불가)',
  (await anonRpc('friendship_start_match', { p_match: m1.id, p_court: 1, p_expected_version: m1.version }))?.err !== undefined
  || (await anonRpc('friendship_start_match', { p_match: m1.id, p_court: 1, p_expected_version: m1.version }))?.reason === 'forbidden');
check('4.3 scorer 가 경기 시작(기존 권한 유지)', (await start(U.scorer, EV, 1, 1))?.ok === true);
m1 = await M(EV, 1);
const wPlay = await who(EV, TOK[P[0]]);
check('4.3b whoami: 내 진행 중 경기 id · version · 코트 반환(다른 선수 경기 없음)', wPlay.playing?.match_id === m1.id && wPlay.playing?.version === m1.version && wPlay.playing?.court_no === 1
  && (await who(EV, TOK[P[4]])).playing === null, J(wPlay));
check('4.4 인증 없음(빈 토큰) → invalid_pass', (await sub('', m1, 6, 2))?.reason === 'invalid_pass');
check('4.5 선수 id 를 토큰 자리에 넣어 위조 → invalid_pass', (await sub(P[0], m1, 6, 2))?.reason === 'invalid_pass');
check('4.6 다른 행사 링크로 이 경기 제출 → invalid_pass', (await sub(TOK2[P2[0]], m1, 6, 2))?.reason === 'invalid_pass');
check('4.7 다른 행사 링크 + 그 행사 id 로 이 경기 제출 → not_found(행사 범위 고정)', (await sub(TOK2[P2[0]], m1, 6, 2, m1.version, EV2))?.reason === 'not_found');
check('4.8 출전하지 않은 선수 → not_in_match', (await sub(TOK[P[4]], m1, 6, 2))?.reason === 'not_in_match');
check('4.9 패배팀 선수(팀2)가 팀1 승리로 제출 → not_winner', (await sub(TOK[P[2]], m1, 6, 2))?.reason === 'not_winner');
check('4.10 동점 → tie_requires_staff', (await sub(TOK[P[0]], m1, 5, 5))?.reason === 'tie_requires_staff');
check('4.11 점수 범위 밖 → invalid_score', (await sub(TOK[P[0]], m1, 100, 2))?.reason === 'invalid_score' && (await sub(TOK[P[0]], m1, -1, 2))?.reason === 'invalid_score');
check('4.12 승리 점수(6) 불일치 → win_score_mismatch', (await sub(TOK[P[0]], m1, 7, 2))?.reason === 'win_score_mismatch');
check('4.13 stale expected_version → stale', (await sub(TOK[P[0]], m1, 6, 2, m1.version - 1))?.reason === 'stale');
check('4.14 anon 경기 표 직접 UPDATE → 권한 오류 또는 0행', await (async () => {
  const r = await as('anon', '', `update public.friendship_matches set score1 = 6, score2 = 0, status = 'complete', completed_at = now() where id = $1`, [m1.id]);
  return !!r.err || (await M(EV, 1)).status === 'playing';
})());
const hBefore = (await one('select count(*)::int n from friendship_score_history where match_id=$1', [m1.id])).n;
check('4.15 실패한 제출들은 경기 · 이력 · version 을 바꾸지 않음', (await M(EV, 1)).version === m1.version && (await M(EV, 1)).status === 'playing' && hBefore === 1);

// ── 5. 성공 · 중복 · 동시 · 운영진 경합 ──────────────────────────────────
const t0 = await tickOf(EV);
const ok1 = await sub(TOK[P[1]], m1, 6, 3);   // 팀1 승리 · P[1] 은 팀1
check('5.1 승리팀 대표(TEYEON/MINAMZ 무관) 최초 제출 → ok · version+1', ok1.ok === true && ok1.version === m1.version + 1, J(ok1));
const m1c = await M(EV, 1);
check('5.2 경기 complete · 점수 6:3 · updated_by NULL', m1c.status === 'complete' && m1c.score1 === 6 && m1c.score2 === 3 && m1c.updated_by === null);
const h = await one(`select * from friendship_score_history where match_id=$1 and action='complete'`, [m1.id]);
check('5.3 이력: actor_kind=participant · actor_player=제출 선수 · actor NULL · 토큰 미저장', h.actor_kind === 'participant' && h.actor_player === P[1] && h.actor === null && !J(h).includes(TOK[P[1]]));
const lr = await rpc(U.scorer, 'friendship_list_participant_results', { p_event: EV });
check('5.3b 운영진(scorer) 확인: 참가자 입력 경기 목록(경기 · 제출 선수 이름 · 점수) · 토큰 없음', lr.ok && lr.results.length === 1 && lr.results[0].match_id === m1.id && lr.results[0].player_id === P[1] && /fm-a02/.test(lr.results[0].name) && !J(lr).includes('fm1_'), J(lr));
check('5.3c 일반 회원 → forbidden · anon → 실행 권한 없음', (await rpc(U.member, 'friendship_list_participant_results', { p_event: EV }))?.reason === 'forbidden'
  && /permission denied/.test((await anonRpc('friendship_list_participant_results', { p_event: EV }))?.err || ''));
check('5.4 Realtime 신호(event tick) 증가', (await tickOf(EV)) > t0, `${t0} → ${await tickOf(EV)}`);
const dup = await sub(TOK[P[0]], m1, 6, 1);   // 같은 팀 다른 선수 · 같은 기준 version(동시 제출 재현)
check('5.5 같은 경기 승리팀 2명 동시 제출 → 2번째 already_complete(기존 점수 6:3 반환 · 변경 없음)', dup.reason === 'already_complete' && dup.score1 === 6 && dup.score2 === 3 && (await M(EV, 1)).score2 === 3, J(dup));
check('5.6 참가자 재제출(수정 시도) → already_complete', (await sub(TOK[P[1]], m1c, 6, 0))?.reason === 'already_complete');
const staffAfter = await rpc(U.evAdmin, 'friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 0, p_expected_version: m1.version });
check('5.7 참가자 완료 직후 운영진 완료(같은 기준 version) → 거부(stale/not_playing) · 중복 완료 없음', staffAfter.ok === false && ['stale', 'not_playing'].includes(staffAfter.reason), J(staffAfter));
check('5.8 참가자는 점수 정정 · 취소 불가(amend · cancel → forbidden 또는 실행 권한 없음)', await (async () => {
  const a = await anonRpc('friendship_amend_score', { p_match: m1.id, p_score1: 6, p_score2: 0, p_reason: 'x', p_expected_version: m1c.version });
  const c = await anonRpc('friendship_set_match_cancelled', { p_match: m1.id, p_cancel: true, p_reason: 'x', p_expected_version: m1c.version });
  return (a.err || a.reason === 'forbidden') && (c.err || c.reason === 'forbidden');
})());
const am = await rpc(U.evAdmin, 'friendship_amend_score', { p_match: m1.id, p_score1: 6, p_score2: 4, p_reason: '현장 정정', p_expected_version: m1c.version });
check('5.9 운영진 정정(기존 amend_score · 사유 기록) 정상', am.ok === true && (await M(EV, 1)).score2 === 4);
// 운영진이 먼저 완료한 경우
await start(U.evAdmin, EV, 2, 2);
let m2 = await M(EV, 2);
check('5.10 운영진 먼저 완료', (await rpc(U.evAdmin, 'friendship_complete_match', { p_match: m2.id, p_score1: 2, p_score2: 6, p_expected_version: m2.version }))?.ok === true);
check('5.11 이어서 참가자(같은 기준 version) → already_complete', (await sub(TOK[P[6]], m2, 2, 6))?.reason === 'already_complete');
// 팀2 승리 제출
await start(U.evAdmin, EV, 3, 3);
let m3 = await M(EV, 3);
const ok3 = await sub(TOK[P[3]], m3, 4, 6);   // P[3] 은 팀2(t2p2) · 팀2 승리
check('5.12 팀2 승리 · 팀2 선수 제출 → ok', ok3.ok === true, J(ok3));

// ── 6. 폐기 · 재발급 · 만료 · 비활성 · 행사 상태 ─────────────────────────
await start(U.evAdmin, EV, 4, 1);
let m4 = await M(EV, 4);
check('6.1 다른 행사 운영진이 이 행사 링크 폐기 → forbidden', (await rpc(U.otherAdmin, 'friendship_revoke_player_passes', { p_event: EV, p_players: `{${P[4]}}` }))?.reason === 'forbidden');
const rv = await rpc(U.evAdmin, 'friendship_revoke_player_passes', { p_event: EV, p_players: `{${P[4]}}` });
check('6.2 폐기 → 그 링크 즉시 invalid_pass', rv.revoked === 1 && (await who(EV, TOK[P[4]]))?.reason === 'invalid_pass' && (await sub(TOK[P[4]], m4, 6, 1))?.reason === 'invalid_pass');
const re = await iss(U.evAdmin, { p_players: `{${P[6]}}`, p_reissue: true });
check('6.3 재발급 → 이전 링크 무효 · 새 링크 유효', re.issued.length === 1 && (await who(EV, TOK[P[6]]))?.reason === 'invalid_pass' && (await who(EV, re.issued[0].token))?.ok === true);
TOK[P[6]] = re.issued[0].token;
await db.exec(`update friendship_player_passes set expires_at = now() - interval '1 minute', issued_at = now() - interval '2 minutes' where player_id = '${P[5]}' and revoked_at is null`);
check('6.4 만료된 링크 → invalid_pass', (await who(EV, TOK[P[5]]))?.reason === 'invalid_pass' && (await sub(TOK[P[5]], m4, 1, 6))?.reason === 'invalid_pass');
check('6.5 유효기간 범위 밖(0일 · 31일) 발급 → invalid_days', (await iss(U.evAdmin, { p_valid_days: 0 }))?.reason === 'invalid_days' && (await iss(U.evAdmin, { p_valid_days: 31 }))?.reason === 'invalid_days');
m4 = await M(EV, 4);
await rpc(U.evAdmin, 'friendship_return_match', { p_match: m4.id, p_expected_version: m4.version });
m4 = await M(EV, 4);
await rpc(U.evAdmin, 'friendship_set_match_cancelled', { p_match: m4.id, p_cancel: true, p_reason: '시험 종료', p_expected_version: m4.version });
const fin = await upd(U.ceo, EV, { status: 'finished' });
check('6.5b 남은 경기 복귀 · 취소 후 행사 종료', fin?.ok === true, J(fin));
m4 = await M(EV, 4);
check('6.6 행사 종료(finished) 상태 제출 → event_status_not_allowed', ['event_status_not_allowed'].includes((await sub(TOK[P[6]], m4, 6, 2))?.reason));
check('6.7 종료 행사에 링크 발급 → event_status_not_allowed', (await iss(U.evAdmin, { p_reissue: true }))?.reason === 'event_status_not_allowed');

// ── 7. 롤백 → 재적용 ────────────────────────────────────────────────────
const histN = (await one('select count(*)::int n from friendship_score_history')).n;
const rres = await db.exec(RB);
const rsum = rres[rres.length - 1].rows;
check('7.1 rollback 요약 R1 · R2 ok', rsum.length === 2 && rsum.every((r) => r.ok === true), J(rsum));
check('7.2 rollback 후 경기 · 이력 행 보존 · 기존 RPC 본문 무변경', (await one('select count(*)::int n from friendship_score_history')).n === histN
  && (await hashOf('friendship_complete_match')) === md5Complete0 && (await hashOf('friendship_amend_score')) === md5Amend0);
let rb2 = ''; try { await db.exec(RB); } catch (e) { rb2 = e.message; await db.exec('rollback').catch(() => {}); }
check('7.3 rollback 재실행 → 중단', /이미 롤백됨|적용 전/.test(rb2));
const re2 = await db.exec(MIG);
check('7.4 재적용 가능', re2[re2.length - 1].rows.every((r) => r.ok === true));
const f12p = await db.exec(F12_PROBE);
const f12rows = (f12p.reverse().find((r) => r.rows?.length && 'ok' in r.rows[0]) || { rows: [] }).rows;
check('7.5 F1.2 권한 실측 SQL 회귀(전부 ok)', f12rows.length > 0 && f12rows.every((r) => r.ok === true || r.ok === null), J(f12rows.filter((r) => r.ok === false)).slice(0, 300));

const pass = results.filter(Boolean).length;
console.log(`FRIENDSHIP F1.3 SQL verify: ${pass}/${results.length} ${pass === results.length ? 'PASS' : 'FAIL'}`);
if (pass !== results.length) process.exit(1);
