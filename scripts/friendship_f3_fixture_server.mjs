// FRIENDSHIP F3 — 브라우저 QA 용 가짜 Supabase 서버(운영 DB 미접속 · 가상 이름 · 로컬 전용).
//
//   핵심: RPC 규칙을 흉내 내지 않는다. 운영과 같은 SQL(F1 + F1.1)을 PGlite(Postgres 16 WASM)에 올리고
//         PostgREST 처럼 /rest/v1/rpc/<fn> 을 실제 SQL 함수 호출로 바꾼다(권한 · stale · 트리거 · 상태 전환 = 실제 판정).
//   인증: 가짜 세션 토큰(qa-ceo · qa-admin · qa-scorer · qa-member · qa-other) → auth.uid() 로 전달.
//   장애 주입: POST /__qa/fault {fn, mode:'drop'|'fail'|'down'|null} — 'drop'/'fail' = 다음 1회 호출을 '반영 후 응답 끊기' 또는 '반영 전 503'으로 ·
//              'down' = 해제(mode:null)할 때까지 계속 503(F6 연결 장애 · 복구 검증).
//
//   실행:  node scripts/friendship_f3_fixture_server.mjs <pglite dist/index.js 경로> [port=54331]
//   앱:    NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54331 NEXT_PUBLIC_SUPABASE_ANON_KEY=qa-fake-anon-key next build && next start
//   ⚠ QA 도구 전용 — 제품 코드에서 import 하지 않는다. 실제 키 · 운영 주소를 쓰지 않는다.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PGLITE = process.argv[2];
const PORT = Number(process.argv[3] || 54331);
if (!PGLITE) { console.error('usage: node scripts/friendship_f3_fixture_server.mjs <pglite dist/index.js> [port]'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.resolve(PGLITE)).href);
const SQL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../supabase/friendship');
const CLUB_ID = '512d047d-a076-4080-97e5-6bb5a2c07819';

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const PERSONAS = {
  'qa-ceo': { id: U(1), email: 'ceo@qa.invalid', role: 'CEO', nickname: 'QA대표' },
  'qa-admin': { id: U(2), email: 'admin@qa.invalid', role: 'MEMBER', nickname: 'QA행사관리' },
  'qa-scorer': { id: U(3), email: 'scorer@qa.invalid', role: 'MEMBER', nickname: 'QA입력담당' },
  'qa-member': { id: U(4), email: 'member@qa.invalid', role: 'MEMBER', nickname: 'QA일반회원' },
  'qa-other': { id: U(5), email: 'other@qa.invalid', role: 'MEMBER', nickname: 'QA다른행사' },
  // F24 회원 로그인 입력 QA(연결은 각 QA 시드가 /__qa/sql 로 만든다)
  'qa-teyeon2': { id: U(6), email: 'teyeon2@qa.invalid', role: 'MEMBER', nickname: 'QA참가회원2' },
  'qa-withdrawn': { id: U(7), email: 'withdrawn@qa.invalid', role: 'MEMBER', nickname: 'QA탈회회원' },
  'qa-guest': { id: U(8), email: 'guest@qa.invalid', role: 'GUEST', nickname: 'QA게스트' },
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
  create table public.profiles (id uuid primary key, role text, nickname text, avatar_url text);
  create table public.members (id uuid primary key, nickname text, role text, club_id uuid, auth_user_id uuid, avatar_url text);
`);
try { await db.exec('create publication supabase_realtime;'); } catch { /* PGlite 빌드에 따라 없음 */ }
await db.exec(fs.readFileSync(path.join(SQL_DIR, 'add_friendship_platform.sql'), 'utf8'));
await db.exec(fs.readFileSync(path.join(SQL_DIR, 'add_friendship_f1_1_safety.sql'), 'utf8'));
// FX_SQL=f12 → F1.2 까지 적용(운영 SQL 적용 후 상태). 없으면 F1.1(운영 현재 상태 · 목록 RPC 없음).
// FX_SQL=f13 → F1.3(참가자 개인 입력 링크)까지 적용. FX_SQL=f14 → F1.4(TEYEON 회원 로그인 입력)까지.
const SQL_LEVEL = ['f14', 'f13', 'f12'].includes(process.env.FX_SQL) ? process.env.FX_SQL : 'f11';
if (SQL_LEVEL !== 'f11') await db.exec(fs.readFileSync(path.join(SQL_DIR, 'add_friendship_f1_2_safety.sql'), 'utf8'));
if (SQL_LEVEL === 'f13' || SQL_LEVEL === 'f14') await db.exec(fs.readFileSync(path.join(SQL_DIR, 'add_friendship_f1_3_participant_pass.sql'), 'utf8'));
if (SQL_LEVEL === 'f14') await db.exec(fs.readFileSync(path.join(SQL_DIR, 'add_friendship_f1_4_member_scoring.sql'), 'utf8'));
for (const p of Object.values(PERSONAS)) await db.query('insert into public.profiles values ($1, $2, $3, null)', [p.id, p.role, p.nickname]);

// ── 가상 회원(QA 전용 이름) ──
const SUR = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황보', '남궁', '선우', '제갈', '독고'];
const GIV = ['도윤', '서준', '하준', '민준', '지호', '예준', '시우', '주원', '하린', '지안', '서연', '수아', '지우', '하윤', '민서', '채원', '다은', '예린', '하늘빛', '민수아'];
const memberRows = [];
for (let i = 0; i < 30; i += 1) memberRows.push({ id: U(1000 + i), nickname: `${SUR[i % 20]}${GIV[(i * 7) % 20]}`, role: i === 29 ? '탈회' : '회원', auth: i < 24 ? U(2000 + i) : null });
memberRows.push({ id: U(1100), nickname: PERSONAS['qa-admin'].nickname, role: '회원', auth: PERSONAS['qa-admin'].id });
memberRows.push({ id: U(1101), nickname: PERSONAS['qa-scorer'].nickname, role: '회원', auth: PERSONAS['qa-scorer'].id });
for (const m of memberRows) await db.query('insert into public.members values ($1,$2,$3,$4,$5,null) on conflict do nothing', [m.id, m.nickname, m.role, CLUB_ID, m.auth]);
for (const m of memberRows) if (m.auth && !Object.values(PERSONAS).some((p) => p.id === m.auth)) await db.query('insert into public.profiles values ($1, $2, $3, null) on conflict do nothing', [m.auth, 'MEMBER', m.nickname]);

// ── RPC 호출(실제 SQL) ──
// PostgREST 처럼 배열형 인자(uuid[] 등)는 JSON 배열 → Postgres 배열로 바꾼다(jsonb 인자는 JSON 그대로).
const argTypeCache = new Map();
async function argTypes(fn) {
  if (!argTypeCache.has(fn)) {
    const r = await db.query(`select a.n, a.t from pg_proc p, unnest(p.proargnames, p.proargtypes::regtype[]::text[]) as a(n, t) where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn]);
    argTypeCache.set(fn, new Map(r.rows.map((x) => [x.n, x.t])));
  }
  return argTypeCache.get(fn);
}
const pgArray = (arr) => `{${arr.map((x) => (x === null ? 'NULL' : `"${String(x).replace(/["\\]/g, (c) => `\\${c}`)}"`)).join(',')}}`;
async function callRpc(uid, fn, args, role = 'authenticated') {
  const keys = Object.keys(args || {});
  const types = await argTypes(fn);
  const vals = keys.map((k) => {
    const v = args[k];
    if (Array.isArray(v) && /\[\]$/.test(types.get(k) || '')) return pgArray(v);
    return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
  });
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || '']);
    const r = await db.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, vals);
    await db.exec('commit');
    return { ok: true, value: r.rows[0]?.r ?? null };
  } catch (e) {
    try { await db.exec('rollback'); } catch { /* noop */ }
    return { ok: false, error: { code: e.code || 'P0001', message: e.message, details: e.detail ?? null, hint: e.hint ?? null } };
  }
}
export async function seedSql(sql, params) { return db.query(sql, params); }

// ── 시드: 행사 3개(가상) ──
async function asCeo(fn, args) { const r = await callRpc(PERSONAS['qa-ceo'].id, fn, args); if (!r.ok) throw new Error(`${fn}: ${r.error.message}`); if (r.value && r.value.ok === false) throw new Error(`${fn}: ${JSON.stringify(r.value)}`); return r.value; }
const ver = async (slug) => (await db.query('select id, version from friendship_events where slug=$1', [slug])).rows[0];
async function seed() {
  // 1) 빈 행사(방금 만든 상태)
  await asCeo('friendship_create_event', { p_slug: 'qa-empty', p_title: 'QA 빈 행사' });
  // 2) 준비 행사: 클럽 · 40명 · 6코트(A 1·2·3 / B 4·5·6) · split · 규칙 미정 · 대진 없음
  await asCeo('friendship_create_event', { p_slug: 'qa-ready', p_title: 'QA 교류전 준비' });
  let e = await ver('qa-ready');
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { event_date: '2026-12-13', starts_at: '2026-12-13T10:00:00+09:00', venue: 'QA 테니스장', ops_mode: 'split' }, p_expected_version: e.version });
  for (const [code, color, sort] of [['TEYEON', '#2563EB', 1], ['MINAMZ', '#C24E19', 2]]) {
    await asCeo('friendship_upsert_club', { p_event: e.id, p_code: code, p_name: code, p_short_name: null, p_color: color, p_logo_url: null, p_sort: sort });
  }
  const players = [];
  for (let i = 0; i < 40; i += 1) {
    const club = i < 20 ? 'TEYEON' : 'MINAMZ';
    const name = i === 3 ? '남궁민수아' : i === 25 ? '선우하늘빛' : `${SUR[i % 20]}${GIV[(i * 3 + (i < 20 ? 0 : 1)) % 20]}${i >= 20 ? 'M' : ''}`;
    players.push({ name, club, stars: i % 9 === 0 ? 2 : i % 5 === 0 ? 1 : 0, group: i % 2 === 0 ? 'A' : 'B', member_id: i < 20 && i < 6 ? memberRows[i].id : null, active: true });
  }
  await asCeo('friendship_upsert_players', { p_event: e.id, p_players: players });
  await asCeo('friendship_set_courts', { p_event: e.id, p_courts: [1, 2, 3, 4, 5, 6].map((n) => ({ court_no: n, group: n <= 3 ? 'A' : 'B', active: true })) });
  for (const s of ['roster', 'draw']) { e = await ver('qa-ready'); await asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: s }, p_expected_version: e.version }); }
  await db.query(`insert into friendship_staff (event_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'scorer')`, [e.id, PERSONAS['qa-admin'].id, PERSONAS['qa-scorer'].id]);
  // 3) 진행 행사: 규칙 · 대진 · LIVE · 완료 1 → 대진 교체 잠김
  await asCeo('friendship_create_event', { p_slug: 'qa-live', p_title: 'QA 교류전 진행' });
  let l = await ver('qa-live');
  for (const [code, color, sort] of [['TEYEON', '#2563EB', 1], ['MINAMZ', '#C24E19', 2]]) {
    await asCeo('friendship_upsert_club', { p_event: l.id, p_code: code, p_name: code, p_short_name: null, p_color: color, p_logo_url: null, p_sort: sort });
  }
  await asCeo('friendship_upsert_players', { p_event: l.id, p_players: ['가', '나', '다', '라', '마', '바', '사', '아'].map((n, i) => ({ name: `${n}진행`, club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: 0, group: null, member_id: null, active: true })) });
  await asCeo('friendship_set_courts', { p_event: l.id, p_courts: [{ court_no: 3, group: null, active: true }, { court_no: 5, group: null, active: true }] });
  const lp = (await db.query('select id from friendship_players where event_id=$1 order by display_name', [l.id])).rows.map((r) => r.id);
  await asCeo('friendship_replace_draw', { p_event: l.id, p_matches: [
    { round: 1, seq: 1, group: '', kind: 'mixed', team1: [lp[0], lp[1]], team2: [lp[2], lp[3]] },
    { round: 1, seq: 2, group: '', kind: 'mixed', team1: [lp[4], lp[5]], team2: [lp[6], lp[7]] },
  ] });
  for (const s of ['roster', 'draw']) { l = await ver('qa-live'); await asCeo('friendship_update_event', { p_event: l.id, p_patch: { status: s }, p_expected_version: l.version }); }
  l = await ver('qa-live');
  await asCeo('friendship_update_event', { p_event: l.id, p_patch: { win_score: 6, tie_policy: 'reject' }, p_expected_version: l.version });
  l = await ver('qa-live');
  await asCeo('friendship_update_event', { p_event: l.id, p_patch: { status: 'live' }, p_expected_version: l.version });
  const m1 = (await db.query('select id, version from friendship_matches where event_id=$1 and seq=1', [l.id])).rows[0];
  await asCeo('friendship_start_match', { p_match: m1.id, p_court: null, p_expected_version: m1.version });
  const m1b = (await db.query('select id, version from friendship_matches where id=$1', [m1.id])).rows[0];
  await asCeo('friendship_complete_match', { p_match: m1.id, p_score1: 6, p_score2: 3, p_expected_version: m1b.version });
  await db.query(`insert into friendship_staff (event_id, user_id, role) values ($1, $2, 'admin')`, [l.id, PERSONAS['qa-other'].id]);
}
await seed();

// ── F4 시드: 경기 운영 규모(가상) ──
//   qa-ops : split · A조 코트 1·3·5 / B조 7·8·11(비연속) · 40명(긴 이름 포함) · 3라운드 30경기 · 진행 2 · 완료 2 · 취소 1 · live
//   qa-uni : unified · 코트 2·4·6·9·10·12 · 16명 · 2라운드 8경기 · 진행 1 · live
//   qa-fin : split · finished · 완료 2 · 취소 1(복원 → 종료 취소 흐름 확인용)
const LONG = ['남궁민수아라비안나이트', '황보다솜이별빛하늘', '제갈공명현명한선수', '선우하늘빛가득히'];
async function makeEvent(slug, title, { mode, courts, nPlayers, groups }) {
  await asCeo('friendship_create_event', { p_slug: slug, p_title: title });
  let e = await ver(slug);
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { event_date: '2026-12-13', starts_at: '2026-12-13T10:00:00+09:00', venue: 'SK 소정 테니스장(QA)', ops_mode: mode }, p_expected_version: e.version });
  for (const [code, color, sort] of [['TEYEON', '#2563EB', 1], ['MINAMZ', '#C24E19', 2]]) {
    await asCeo('friendship_upsert_club', { p_event: e.id, p_code: code, p_name: code, p_short_name: null, p_color: color, p_logo_url: null, p_sort: sort });
  }
  const players = [];
  for (let i = 0; i < nPlayers; i += 1) {
    const g = groups ? groups[Math.floor(i / (nPlayers / groups.length))] : null;
    const name = i < LONG.length ? LONG[i] : `${SUR[i % 20]}${GIV[(i * 7) % 20]}${i}`;
    players.push({ name, club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: i % 3, group: g ?? '', member_id: null, active: true });
  }
  await asCeo('friendship_upsert_players', { p_event: e.id, p_players: players });
  await asCeo('friendship_set_courts', { p_event: e.id, p_courts: courts.map(([n, g]) => ({ court_no: n, group: g ?? '', active: true })) });
  const ids = (await db.query('select id, display_name from friendship_players where event_id=$1', [e.id])).rows;
  const byName = new Map(ids.map((r) => [r.display_name, r.id]));
  return { id: e.id, pid: players.map((p) => byName.get(p.name)), groupOf: players.map((p) => p.group || null) };
}
function roundRobin(pids, rounds, seqStart, group) {
  // 라운드마다 i → (i*mult + r) mod n 으로 섞는다(n 과 서로소 mult → 라운드 안 중복 없음)
  const n = pids.length;
  const mults = [1, 3, 7, 9, 11, 13];
  const out = [];
  let seq = seqStart;
  for (let r = 1; r <= rounds; r += 1) {
    const perm = Array.from({ length: n }, (_, i) => pids[(i * mults[r - 1] + r) % n]);
    for (let k = 0; k + 3 < n; k += 4) out.push({ round: r, seq: seq++, group: group ?? '', kind: k === 0 ? 'club_battle' : 'mixed', team1: [perm[k], perm[k + 1]], team2: [perm[k + 2], perm[k + 3]] });
  }
  return out;
}
async function goLive(slug) {
  for (const s of ['roster', 'draw']) { const e = await ver(slug); await asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: s }, p_expected_version: e.version }); }
  let e = await ver(slug);
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { win_score: 6, tie_policy: 'reject' }, p_expected_version: e.version });
  e = await ver(slug);
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: 'live' }, p_expected_version: e.version });
}
const mrow = async (ev, seq) => (await db.query('select id, version from friendship_matches where event_id=$1 and seq=$2', [ev, seq])).rows[0];
async function startAt(ev, seq, court) { const m = await mrow(ev, seq); return asCeo('friendship_start_match', { p_match: m.id, p_court: court, p_expected_version: m.version }); }
async function complete(ev, seq, s1, s2) { const m = await mrow(ev, seq); return asCeo('friendship_complete_match', { p_match: m.id, p_score1: s1, p_score2: s2, p_expected_version: m.version }); }
async function cancel(ev, seq) { const m = await mrow(ev, seq); return asCeo('friendship_set_match_cancelled', { p_match: m.id, p_cancel: true, p_reason: 'QA 취소', p_expected_version: m.version }); }
async function seedOps() {
  // qa-ops
  const o = await makeEvent('qa-ops', 'QA 경기 운영 · 분할', { mode: 'split', courts: [[1, 'A'], [3, 'A'], [5, 'A'], [7, 'B'], [8, 'B'], [11, 'B']], nPlayers: 40, groups: ['A', 'B'] });
  const A = o.pid.slice(0, 20); const B = o.pid.slice(20);
  const drawA = roundRobin(A, 3, 1, 'A');            // seq 1~15
  const drawB = roundRobin(B, 3, 16, 'B');           // seq 16~30
  await asCeo('friendship_replace_draw', { p_event: o.id, p_matches: [...drawA, ...drawB].sort((x, y) => x.round - y.round || x.seq - y.seq) });
  await goLive('qa-ops');
  await startAt(o.id, 1, 1);
  await startAt(o.id, 2, 3); await complete(o.id, 2, 6, 4);
  await startAt(o.id, 16, 7);
  await startAt(o.id, 17, 8); await complete(o.id, 17, 2, 6);
  await cancel(o.id, 30);
  await db.query(`insert into friendship_staff (event_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'scorer')`, [o.id, PERSONAS['qa-admin'].id, PERSONAS['qa-scorer'].id]);
  // qa-uni
  const u = await makeEvent('qa-uni', 'QA 경기 운영 · 통합', { mode: 'unified', courts: [[2], [4], [6], [9], [10], [12]], nPlayers: 16, groups: null });
  await asCeo('friendship_replace_draw', { p_event: u.id, p_matches: roundRobin(u.pid, 2, 1, null) });
  await goLive('qa-uni');
  await startAt(u.id, 1, null);
  await db.query(`insert into friendship_staff (event_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'scorer')`, [u.id, PERSONAS['qa-admin'].id, PERSONAS['qa-scorer'].id]);
  // qa-fin
  const f = await makeEvent('qa-fin', 'QA 경기 운영 · 종료', { mode: 'split', courts: [[1, 'A'], [7, 'B']], nPlayers: 8, groups: ['A', 'B'] });
  await asCeo('friendship_replace_draw', { p_event: f.id, p_matches: [...roundRobin(f.pid.slice(0, 4), 1, 1, 'A'), ...roundRobin(f.pid.slice(4), 1, 2, 'B'),
    { round: 2, seq: 3, group: 'A', kind: 'mixed', team1: [f.pid[0], f.pid[2]], team2: [f.pid[1], f.pid[3]] }] });
  await goLive('qa-fin');
  await startAt(f.id, 1, 1); await complete(f.id, 1, 6, 1);
  await startAt(f.id, 2, 7); await complete(f.id, 2, 3, 6);
  await cancel(f.id, 3);
  let e = await ver('qa-fin');
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: 'finished' }, p_expected_version: e.version });
  await db.query(`insert into friendship_staff (event_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'scorer')`, [f.id, PERSONAS['qa-admin'].id, PERSONAS['qa-scorer'].id]);
}
await seedOps();

// ── F5 시드: 공개 참가자 화면(가상) ──
//   qa-pub-roster : roster · 선수 12명(그룹 없음) · 대진 없음
//   qa-uni        : (위) unified live → 클럽 점수 공개(club_battle_only) · 비활성 코트 13 추가
//   qa-pub-arch   : archived · 완료 4 · 클럽 점수 공개 · 그룹 A/B
async function seedPublic() {
  const r = await makeEvent('qa-pub-roster', 'QA 공개 · 명단', { mode: 'unified', courts: [[1], [2]], nPlayers: 12, groups: null });
  for (const s of ['roster']) { const e = await ver('qa-pub-roster'); await asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: s }, p_expected_version: e.version }); }
  void r;
  const u = await ver('qa-uni');
  await asCeo('friendship_update_event', { p_event: u.id, p_patch: { club_score_rule: 'club_battle_only' }, p_expected_version: u.version });
  const u2 = await ver('qa-uni');
  await asCeo('friendship_update_event', { p_event: u2.id, p_patch: { club_score_public: true }, p_expected_version: u2.version });
  await asCeo('friendship_set_courts', { p_event: u.id, p_courts: [2, 4, 6, 9, 10, 12].map((n) => ({ court_no: n, group: '', active: true })).concat([{ court_no: 13, group: '', active: false }]) });
  const a = await makeEvent('qa-pub-arch', 'QA 공개 · 보관', { mode: 'split', courts: [[1, 'A'], [7, 'B']], nPlayers: 8, groups: ['A', 'B'] });
  await asCeo('friendship_replace_draw', { p_event: a.id, p_matches: [...roundRobin(a.pid.slice(0, 4), 2, 1, 'A'), ...roundRobin(a.pid.slice(4), 2, 3, 'B')].sort((x, y) => x.round - y.round || x.seq - y.seq) });
  await goLive('qa-pub-arch');
  for (const [seq, court, s1, s2] of [[1, 1, 6, 3], [3, 7, 4, 6], [2, 1, 6, 2], [4, 7, 6, 5]]) { await startAt(a.id, seq, court); await complete(a.id, seq, s1, s2); }
  let e = await ver('qa-pub-arch');
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { club_score_rule: 'per_player_team_games' }, p_expected_version: e.version });
  e = await ver('qa-pub-arch');
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { club_score_public: true }, p_expected_version: e.version });
  for (const s of ['finished', 'archived']) { e = await ver('qa-pub-arch'); await asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: s }, p_expected_version: e.version }); }
}
await seedPublic();

// ── F7 시드: 공식 결과 이미지(가상) ──
//   qa-res-1  : unified · 1명 · 경기 없음 → 서버가 live 전환을 막아 draw 로 남는다(결과 이미지 대상 아님 · 1명 결과는 단위 테스트)
//   qa-res-20 : unified · 20명 · 1라운드 5경기 완료 · finished(이미지 1장)
//   qa-res-21 : unified · 21명 · 1라운드 5경기 같은 점수(동률) · finished · 클럽 점수 비공개(이미지 2장)
//   qa-res-41 : split · 42명(A 21 · B 21 · 긴 이름 · ★★) · 조별 5경기 완료 · finished · 클럽 점수 공개(전체 3장 + A 2장 + B 2장)
async function seedResults() {
  const finishWith = async (slug, ev, games) => {
    for (const [seq, court, s1, s2] of games) { await startAt(ev, seq, court); await complete(ev, seq, s1, s2); }
    const e = await ver(slug);
    return asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: 'finished' }, p_expected_version: e.version });
  };
  try {
    await makeEvent('qa-res-1', 'QA 결과 · 1명', { mode: 'unified', courts: [[1]], nPlayers: 1, groups: null });
    await goLive('qa-res-1');
    const e = await ver('qa-res-1');
    await asCeo('friendship_update_event', { p_event: e.id, p_patch: { status: 'finished' }, p_expected_version: e.version });
  } catch (err) { console.log('seed qa-res-1:', String(err).slice(0, 120)); }
  const r20 = await makeEvent('qa-res-20', 'QA 결과 · 20명', { mode: 'unified', courts: [[1], [2]], nPlayers: 20, groups: null });
  await asCeo('friendship_replace_draw', { p_event: r20.id, p_matches: roundRobin(r20.pid, 1, 1, null) });
  await goLive('qa-res-20');
  await finishWith('qa-res-20', r20.id, [[1, 1, 6, 1], [2, 2, 6, 2], [3, 1, 6, 3], [4, 2, 6, 4], [5, 1, 6, 5]]);
  const r21 = await makeEvent('qa-res-21', 'QA 결과 · 21명 동률', { mode: 'unified', courts: [[1], [2]], nPlayers: 21, groups: null });
  await asCeo('friendship_replace_draw', { p_event: r21.id, p_matches: roundRobin(r21.pid, 1, 1, null) });
  await goLive('qa-res-21');
  await finishWith('qa-res-21', r21.id, [[1, 1, 6, 2], [2, 2, 6, 2], [3, 1, 6, 2], [4, 2, 6, 2], [5, 1, 6, 2]]);
  const r41 = await makeEvent('qa-res-41', 'QA 결과 · 42명 분할 · 아주 긴 행사 이름 확인용 FRIENDSHIP MATCH 2026', { mode: 'split', courts: [[1, 'A'], [3, 'A'], [7, 'B'], [8, 'B']], nPlayers: 42, groups: ['A', 'B'] });
  const A = r41.pid.slice(0, 21); const B = r41.pid.slice(21);
  await asCeo('friendship_replace_draw', { p_event: r41.id, p_matches: [...roundRobin(A, 1, 1, 'A'), ...roundRobin(B, 1, 6, 'B')] });
  await goLive('qa-res-41');
  let e = await ver('qa-res-41');
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { club_score_rule: 'per_player_team_games' }, p_expected_version: e.version });
  e = await ver('qa-res-41');
  await asCeo('friendship_update_event', { p_event: e.id, p_patch: { club_score_public: true }, p_expected_version: e.version });
  await finishWith('qa-res-41', r41.id, [[1, 1, 6, 0], [2, 3, 6, 1], [3, 1, 6, 2], [4, 3, 5, 6], [5, 1, 6, 4], [6, 7, 6, 3], [7, 8, 6, 3], [8, 7, 2, 6], [9, 8, 6, 5], [10, 7, 6, 0]]);
  // 운영진 지정 없음 — 기존 F1.2 '운영진 목록 = 자기 행사만' 기대값을 바꾸지 않기 위해(관리자 화면 확인은 CEO 로).
}
await seedResults();

// ── HTTP ──
const faults = new Map(); // fn → mode
const counts = { rpc: 0, byFn: {} };
/** 가짜 JWT(서명 'qa') — payload.persona 로 사용자를 고른다. anon 키(qa-fake-anon-key)면 null. */
export function qaAccessToken(persona) {
  const p = PERSONAS[persona];
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, email: p.email, role: 'authenticated', aud: 'authenticated', exp: 2000000000, persona })}.qa`;
}
const personaOf = (req) => {
  const m = /Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!m) return null;
  const parts = m[1].trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return PERSONAS[payload.persona] ?? null;
  } catch {
    return null;
  }
};
const userJson = (p) => ({ id: p.id, aud: 'authenticated', role: 'authenticated', email: p.email, app_metadata: { provider: 'email' }, user_metadata: { nickname: p.nickname }, created_at: '2026-01-01T00:00:00Z' });
const send = (res, req, status, body, headers = {}) => {
  res.writeHead(status, {
    'content-type': 'application/json', 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-credentials': 'true',
    'access-control-expose-headers': 'content-range, x-total-count', ...headers,
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': req.headers['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' });
    return res.end();
  }
  try {
    const p = url.pathname;
    if (p === '/__qa/fault' && req.method === 'POST') { const b = JSON.parse(await readBody(req) || '{}'); if (b.mode) faults.set(b.fn, b.mode); else faults.delete(b.fn); return send(res, req, 200, { ok: true }); }
    if (p === '/__qa/counts') return send(res, req, 200, counts);
    if (p === '/__qa/sql' && req.method === 'POST') { const b = JSON.parse(await readBody(req) || '{}'); const r = await db.query(b.sql, b.params || []); return send(res, req, 200, r.rows); }
    if (p === '/auth/v1/user') { const u = personaOf(req); return u ? send(res, req, 200, userJson(u)) : send(res, req, 401, { code: 401, msg: 'invalid token' }); }
    if (p === '/auth/v1/token') { return send(res, req, 400, { error: 'invalid_grant', error_description: 'qa fixture: no refresh' }); }
    if (p === '/auth/v1/logout') return send(res, req, 204);
    if (p.startsWith('/realtime/')) { res.writeHead(404); return res.end(); }
    if (p === '/rest/v1/app_config') return send(res, req, 406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/profiles' && req.method === 'GET') {
      const id = (url.searchParams.get('id') || '').replace(/^eq\./, '');
      const rows = (await db.query('select id, role, avatar_url, nickname from public.profiles where id::text = $1', [id])).rows;
      const obj = /vnd\.pgrst\.object/.test(req.headers.accept || '');
      return obj ? (rows[0] ? send(res, req, 200, rows[0]) : send(res, req, 406, { code: 'PGRST116', message: 'no rows' })) : send(res, req, 200, rows);
    }
    if (p === '/rest/v1/members' && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!personaOf(req)) return send(res, req, 401, { code: '42501', message: 'permission denied for table members' });
      // 지원 필터: club_id=eq.X · id/auth_user_id=eq.X|in.(a,b) — 앱 공통 화면(아바타 등)도 조회한다. 모르는 컬럼은 빼고 응답.
      const known = new Set(['id', 'nickname', 'role', 'club_id', 'auth_user_id', 'avatar_url']);
      const cols = (url.searchParams.get('select') || 'id').split(',').map((c) => c.trim()).filter((c) => known.has(c));
      const where = []; const params = [];
      for (const col of ['club_id', 'id', 'auth_user_id']) {
        const v = url.searchParams.get(col);
        if (!v) continue;
        if (v.startsWith('eq.')) { params.push(v.slice(3)); where.push(`${col}::text = $${params.length}`); }
        else if (v.startsWith('in.(')) { params.push(v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '').trim())); where.push(`${col}::text = any($${params.length}::text[])`); }
      }
      if (req.method === 'HEAD') return send(res, req, 200, undefined);
      const rows = (await db.query(`select ${(cols.length ? cols : ['id']).join(', ')} from public.members ${where.length ? `where ${where.join(' and ')}` : ''} order by nickname`, params)).rows;
      return send(res, req, 200, rows);
    }
    const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(p);
    if (rpc && req.method === 'POST') {
      const fn = rpc[1];
      const args = JSON.parse((await readBody(req)) || '{}');
      counts.rpc += 1; counts.byFn[fn] = (counts.byFn[fn] || 0) + 1;
      if (['sync_my_profile', 'fill_my_member_avatars'].includes(fn)) return send(res, req, 200, null);
      if (fn === 'can_manage_ranking') return send(res, req, 200, false);
      if (!/^(friendship_|get_public_friendship_event|get_admin_friendship_event|get_friendship_banners)/.test(fn)) return send(res, req, 404, { code: 'PGRST202', message: `qa fixture: ${fn} 없음` });
      const u = personaOf(req);
      const fault = faults.get(fn);
      if (fault === 'fail') { faults.delete(fn); return send(res, req, 503, { message: 'qa fixture: injected 503' }); }
      if (fault === 'down') return send(res, req, 503, { message: 'qa fixture: injected outage' });
      const r = await callRpc(u?.id ?? '', fn, args, u ? 'authenticated' : 'anon');
      // 'drop' = 서버는 반영했는데 응답이 중간에 끊김. 바이트를 하나도 안 보내고 끊으면 브라우저가 '재사용 연결 끊김'으로 보고
      //   같은 POST 를 스스로 1회 재전송하므로(Chromium 동작), 헤더 + 본문 일부를 보낸 뒤 끊어 실제 응답 유실을 만든다.
      if (fault === 'drop') {
        faults.delete(fn);
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': '512', 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-credentials': 'true' });
        res.write('{"ok":');
        setTimeout(() => req.socket.destroy(), 50);
        return undefined;
      }
      // 함수가 없음(운영 SQL 미적용 재현) → 실제 PostgREST 와 같은 404 PGRST202
      if (!r.ok && r.error.code === '42883') return send(res, req, 404, { code: 'PGRST202', message: `Could not find the function public.${fn} in the schema cache`, details: null, hint: null });
      if (!r.ok) return send(res, req, r.error.code === '42501' ? 403 : 400, r.error);
      return send(res, req, 200, r.value);
    }
    return send(res, req, 404, { message: `qa fixture: ${req.method} ${p}` });
  } catch (e) {
    return send(res, req, 500, { message: String(e?.message || e) });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`friendship F3 fixture on http://127.0.0.1:${PORT} · events: qa-empty · qa-ready · qa-live · qa-ops · qa-uni · qa-fin · qa-pub-roster · qa-pub-arch · qa-res-1/20/21/41 · SQL=${SQL_LEVEL}`));
