/**
 * FRIENDSHIP F1.2 — 클라이언트 변경 검증(DB 미접속 · 가짜 rpc client · 운영 데이터 생성 없음).
 *
 *   실행: node scripts/verify_friendship_f1_2.mts
 *   SQL 쪽 검증은 scripts/verify_friendship_f1_2_sql.mjs(PGlite).
 *
 *   A. 목록 경로 접근 예외(/admin/friendship 만) — /new · 다른 /admin 정책 무변경
 *   B. 행사 목록 서비스(listFriendshipAdminEvents) · 서버 계약 판별(F1.2 / F1.1 / 알 수 없음) · 누락 RPC 구분
 *   C. 새 서버 거부 문구(대진 교체 같은 라운드 · 종료 행사 복원 · 경기 행 번호)
 *   D. 운영 규칙: 복원 가능 상태(draw · live) · 종료 취소 조건(서버 계약별)
 *   E. 화면 · 레이아웃 코드 규칙(새 행사 버튼 = 전체 관리자만 · 운영진은 Admin shell 없음 · 직접 테이블 없음 · 쓰기 재시도 목록)
 *   F. SQL 파일 형식(단일 트랜잭션 · 타임아웃 · 선행 확인 · 생략 표시 없음 · 기존 F1/F1.1 SQL 무변경)
 */
import { register } from 'node:module';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

register('./ts-resolve-hook.mjs', import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

const load = (p: string): Promise<any> => import(p);
const CP = await load('../lib/friendship/consolePath.ts');
const AA = await load('../lib/admin/adminAccess.ts');
const ADM = await load('../lib/friendship/adminService.ts');
const MSG = await load('../lib/friendship/messages.ts');
const OM = await load('../lib/friendship/operateModel.ts');
const RP = await load('../lib/supabaseRetryPolicy.ts');

let passed = 0;
const failures: string[] = [];
let section = '';
const S = (n: string) => { section = n; };
const check = (name: string, cond: boolean, info: unknown = '') => {
  if (cond) passed += 1;
  else failures.push(`[${section}] ${name}${info === '' ? '' : `  — ${typeof info === 'string' ? info : JSON.stringify(info)}`.slice(0, 400)}`);
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function mockClient(reply: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: unknown }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown> = {}) {
      calls.push({ fn, args });
      const r = reply(fn, args);
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
  };
}
const EVENT = { event_id: '00000000-0000-4000-8000-000000000001', slug: 'fm-2026', title: 'FRIENDSHIP MATCH 2026', status: 'draw',
  event_date: '2026-12-13', starts_at: '2026-12-13T01:00:00+00:00', venue: 'SK 소정 테니스장', ops_mode: 'split', my_role: 'scorer', staff_role: 'scorer', updated_at: '2026-12-04T00:00:00Z' };

// ═══ A ═══
S('A. 목록 경로');
{
  for (const p of ['/admin/friendship', '/admin/friendship/']) check(`목록 경로 ${p}`, CP.isFriendshipEventListPath(p) === true);
  for (const p of ['/admin/friendship/new', '/admin/friendship/fm-2026', '/admin/friendshipx', '/admin', '/admin/friendship-old', '/friendship', '', null])
    check(`목록 경로 아님 ${p}`, CP.isFriendshipEventListPath(p) === false);
  const ROLES = ['CEO', 'ADMIN', 'OPERATOR', 'FINANCE_MANAGER', 'MEMBER', 'GUEST', ''];
  const full = (r: string) => r === 'CEO' || r === 'ADMIN';
  for (const r of ROLES) {
    check(`목록 진입 허용 · ${r || '없음'}`, AA.canAccessAdminRoute('/admin/friendship', r) === true);
    check(`생성(/new) = CEO/ADMIN 만 · ${r || '없음'}`, AA.canAccessAdminRoute('/admin/friendship/new', r) === full(r));
    for (const p of ['/admin', '/admin/tournaments', '/admin/members', '/admin/friendshipx', '/admin/friendship-old/x'])
      check(`무회귀 ${p} · ${r || '없음'}`, AA.canAccessAdminRoute(p, r) === full(r));
  }
}

// ═══ B ═══
S('B. 행사 목록 서비스 · 서버 계약 판별');
{
  let c = mockClient(() => ({ data: { ok: true, is_full_admin: false, events: [EVENT] } }));
  let r = await ADM.listFriendshipAdminEvents(c);
  check('목록 ok → events 그대로', r.ok && r.data.events.length === 1 && r.data.events[0].slug === 'fm-2026' && r.data.is_full_admin === false);
  check('RPC 이름 · 인자 없음', c.calls[0].fn === 'friendship_list_admin_events' && eq(c.calls[0].args, {}));
  r = await ADM.listFriendshipAdminEvents(mockClient(() => ({ data: { ok: true, is_full_admin: true, events: [] } })));
  check('빈 목록 ok', r.ok && r.data.events.length === 0);
  r = await ADM.listFriendshipAdminEvents(mockClient(() => ({ data: { ok: true, is_full_admin: false, events: [{ ...EVENT, my_role: 'owner' }] } })));
  check('알 수 없는 역할 → invalid_response(빈 목록으로 바꾸지 않음)', !r.ok && r.error.kind === 'invalid_response');
  r = await ADM.listFriendshipAdminEvents(mockClient(() => ({ data: { ok: true, events: 'x' } })));
  check('형식 오류 → invalid_response', !r.ok && r.error.kind === 'invalid_response');
  r = await ADM.listFriendshipAdminEvents(mockClient(() => ({ data: { ok: false, reason: 'forbidden' } })));
  check('forbidden → kind forbidden', !r.ok && r.error.kind === 'forbidden');
  const missing = { code: 'PGRST202', message: 'Could not find the function public.friendship_list_admin_events without parameters in the schema cache' };
  r = await ADM.listFriendshipAdminEvents(mockClient(() => ({ error: missing })));
  check('RPC 없음(PGRST202) → isMissingRpcError', !r.ok && ADM.isMissingRpcError(r.error) === true);
  r = await ADM.listFriendshipAdminEvents(mockClient(() => ({ error: { code: '42883', message: 'function does not exist' } })));
  check('RPC 없음(42883) → isMissingRpcError', !r.ok && ADM.isMissingRpcError(r.error) === true);
  r = await ADM.listFriendshipAdminEvents(mockClient(() => ({ error: { message: 'Failed to fetch' } })));
  check('네트워크 오류 → missing 아님 · network', !r.ok && !ADM.isMissingRpcError(r.error) && r.error.kind === 'network');
  check('isMissingRpcError(null) = false', ADM.isMissingRpcError(null) === false);
  check('계약 판별: ok → f12', (await ADM.detectFriendshipServerContract(mockClient(() => ({ data: { ok: true, is_full_admin: true, events: [] } })))) === 'f12');
  check('계약 판별: forbidden → f12(함수 있음)', (await ADM.detectFriendshipServerContract(mockClient(() => ({ data: { ok: false, reason: 'forbidden' } })))) === 'f12');
  check('계약 판별: PGRST202 → f11', (await ADM.detectFriendshipServerContract(mockClient(() => ({ error: missing })))) === 'f11');
  check('계약 판별: 네트워크 → unknown(보수적)', (await ADM.detectFriendshipServerContract(mockClient(() => ({ error: { message: 'Failed to fetch' } })))) === 'unknown');
  check('목록 RPC 는 읽기 — 쓰기 재시도 금지 목록에 없음', !RP.NO_RETRY_RPCS.has('friendship_list_admin_events'));
  check('대진 교체 · 취소/복원 RPC 는 여전히 재시도 금지', RP.NO_RETRY_RPCS.has('friendship_replace_draw') && RP.NO_RETRY_RPCS.has('friendship_set_match_cancelled') && RP.NO_RETRY_RPCS.has('friendship_update_event'));
}

// ═══ C ═══
S('C. 새 거부 문구');
{
  const e1 = MSG.errorFromRejection({ ok: false, reason: 'player_round_conflict', round: 2, seq: 5, seq2: 9, player_ids: ['x'] });
  check('대진 교체 같은 라운드 → 라운드 · 두 경기 번호 · 기존 대진 유지 안내', /2라운드 5번 · 9번/.test(e1.message) && /기존 대진은 그대로/.test(e1.message), e1.message);
  const e2 = MSG.errorFromRejection({ ok: false, reason: 'player_round_conflict', round: 3, seq: 8 });
  check('복원 · 대기 경기 같은 라운드 → 기존 문구(seq 하나)', /3라운드 8번 경기/.test(e2.message), e2.message);
  const e3 = MSG.errorFromRejection({ ok: false, reason: 'event_status_not_allowed', status: 'finished', op: 'restore' });
  check('종료 행사 복원 → 종료 취소 후 복원 안내', /종료 취소/.test(e3.message) && e3.kind === 'rejected', e3.message);
  const e4 = MSG.errorFromRejection({ ok: false, reason: 'event_status_not_allowed', status: 'archived', op: 'restore' });
  check('보관 행사 복원 → 복원 불가 안내', /복원할 수 없습니다/.test(e4.message), e4.message);
  const e5 = MSG.errorFromRejection({ ok: false, reason: 'event_status_not_allowed', status: 'live' });
  check('op 없는 event_status_not_allowed → 기존 문구', e5.message === '현재 행사 상태에서는 할 수 없는 작업입니다.', e5.message);
  const e6 = MSG.errorFromRejection({ ok: false, reason: 'invalid_match', row: 3, seq: 7, detail: 'friendship: 한 경기에 같은 선수가 두 번 들어갔습니다' });
  check('경기 행 번호 + 서버 문구', /^3번째 경기: 한 경기에 같은 선수가/.test(e6.message), e6.message);
  const e7 = MSG.errorFromRejection({ ok: false, reason: 'invalid_value', field: 'teams', row: 2 });
  check('팀 형식 → invalid_value 기존 문구', e7.reason === 'invalid_value');
}

// ═══ D ═══
S('D. 운영 규칙');
{
  const base = (status: string, role: 'admin' | 'scorer' = 'admin') => ({ event: { status, win_score: 6, tie_policy: 'reject', ops_mode: 'unified' }, my_role: role, is_full_admin: false });
  for (const [st, exp] of [['draft', false], ['roster', false], ['draw', true], ['live', true], ['finished', false], ['archived', false]] as const)
    check(`복원 가능(행사 admin) · ${st} = ${exp}`, OM.operateCaps(base(st)).restore === exp);
  check('scorer 복원 불가', OM.operateCaps(base('live', 'scorer')).restore === false);
  check('취소는 F1 그대로(finished 허용)', OM.operateCaps(base('finished')).cancel === true);
  const P = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const payload = (matches: any[], courts = [{ court_no: 1, group_label: null, active: true }]) => ({
    event: { id: 'ev', status: 'finished', win_score: 6, tie_policy: 'reject', ops_mode: 'unified' }, my_role: 'admin', is_full_admin: false,
    courts, players: [], clubs: [], ranking_all: [], club_scores: [],
    matches: matches.map((m, i) => ({ id: `m${i}`, round: 1, seq: i + 1, group_label: null, status: m, court_no: null, t1p1: P(1), t1p2: P(2), t2p1: P(3), t2p2: P(4), score1: m === 'complete' ? 6 : null, score2: m === 'complete' ? 2 : null, version: 1 })),
  });
  const f11 = OM.closeState(payload(['complete']));
  check('F1.1 서버(기본): 대기 0 → 종료 취소 불가', f11.canReopen === false && !!f11.reopenBlock);
  const f12 = OM.closeState(payload(['complete']), { reopenWithoutWaiting: true });
  check('F1.2 서버: 대기 0 이어도 종료 취소 가능', f12.canReopen === true && f12.reopenBlock === null);
  const f12c = OM.closeState(payload(['complete', 'cancelled']), { reopenWithoutWaiting: true });
  check('F1.2 서버: 취소 경기 있어도 복원 없이 종료 취소 가능', f12c.canReopen === true);
  const noCourt = OM.closeState(payload(['complete'], [{ court_no: 1, group_label: null, active: false }]), { reopenWithoutWaiting: true });
  check('F1.2 서버: 활성 코트 없으면 여전히 불가(트리거 조건 유지)', noCourt.canReopen === false && /활성 코트/.test(noCourt.reopenBlock ?? ''));
  const live = OM.closeState({ ...payload(['complete']), event: { ...payload([]).event, status: 'live' } }, { reopenWithoutWaiting: true });
  check('live 상태는 종료 취소 대상 아님 · 종료 가능', live.canReopen === false && live.canFinish === true);
}

// ═══ E ═══
S('E. 화면 · 레이아웃 코드');
{
  const src = (f: string) => fs.readFileSync(f, 'utf8');
  const list = src('components/friendship/admin/EventListView.tsx');
  check('새 행사 버튼 = 전체 관리자만', /\{full && <Link className="fa-btn fa-btn--p" href="\/admin\/friendship\/new">/.test(list));
  check('목록은 RPC 서비스로만(직접 테이블 · rpc 없음)', !/\.from\(\s*['"`]|\.rpc\(/.test(list) && /listFriendshipAdminEvents\(\)/.test(list));
  check('RPC 없으면 주소로 열기 · 최근 행사로 대체', /isMissingRpcError\(r\.error\)\) setList\(\{ phase: 'unsupported' \}\)/.test(list) && /showFallback && \(/.test(list));
  check('가짜 · 예시 행사 없음', !/예시 행사|dummy|sample/i.test(list.replace(/가짜 · 예시 행사를 보여 주지 않는다/, '')));
  const layout = src('app/admin/layout.tsx');
  check('레이아웃: 목록 경로 + 비전체 관리자만 shell 없이', /isFriendshipEventListPath\(pathname\) && !isLoading && !!user && !isFullAdminRole\(role\)\) return <>\{children\}<\/>/.test(layout));
  const close = src('components/friendship/admin/CloseView.tsx');
  check('종료 화면: 서버 계약 판별 후 종료 취소 조건 적용', /closeState\(payload, \{ reopenWithoutWaiting: f12 \}\)/.test(close) && /detectFriendshipServerContract\(\)/.test(close));
  check('종료 화면: F1.2 서버면 종료 행사 복원 목록 숨김', /\{!f12 && cancelledList\.length > 0/.test(close));
  const op = src('components/friendship/admin/OperateView.tsx');
  check('운영 화면: 복원 버튼 = caps.restore', /\{caps\.restore && <button[\s\S]{0,200}?>복원<\/button>\}/.test(op));
  const dash = src('app/admin/friendship/[slug]/page.tsx');
  check('대시보드 뒤로 = 행사 목록(운영진 포함)', /href: '\/admin\/friendship'/.test(dash) && !/isFullAdminRole/.test(dash));
}

// ═══ F ═══
S('F. SQL 파일 형식');
{
  const DIR = 'supabase/friendship';
  const mig = fs.readFileSync(`${DIR}/add_friendship_f1_2_safety.sql`, 'utf8');
  // F9: 줄 끝 정규화(F1 원문 f1 과 같게) — core.autocrlf=true 깨끗한 checkout(CRLF)에서도 같은 내용이면 같게 비교.
  const rb = fs.readFileSync(`${DIR}/rollback_friendship_f1_2_safety.sql`, 'utf8').replace(/\r/g, '');
  for (const [n, s] of [['migration', mig], ['rollback', rb]] as const) {
    check(`${n}: 단일 트랜잭션(begin 1 · commit 1)`, (s.match(/^begin;$/gm) ?? []).length === 1 && (s.match(/^commit;$/gm) ?? []).length === 1);
    check(`${n}: lock_timeout · statement_timeout`, /set local lock_timeout = '5s'/.test(s) && /set local statement_timeout = '60s'/.test(s));
    check(`${n}: PostgREST schema reload`, /notify pgrst, 'reload schema';/.test(s));
    check(`${n}: 생략 표시 · 의사코드 없음`, !/\.\.\.|…|TODO|생략/.test(s.replace(/^--.*$/gm, '')));
    check(`${n}: 선행 확인(STOP)`, /raise exception 'STOP F1\.2/.test(s));
  }
  check('migration: 새 테이블 · 컬럼 없음', !/create table|alter table [^;]* add column/i.test(mig.replace(/^--.*$/gm, '')));
  check('migration: 직접 테이블 권한 · RLS 완화 없음', !/grant (select|insert|update|delete|all) on (table )?public\.friendship_/i.test(mig) && !/disable row level security|create policy/i.test(mig));
  check('migration: 새 RPC 는 anon · PUBLIC 회수 후 authenticated 만', /revoke all on function public\.friendship_list_admin_events\(\) from public, anon, authenticated;/.test(mig) && /grant execute on function public\.friendship_list_admin_events\(\) to authenticated;/.test(mig) && !/to anon/.test(mig));
  check('migration: SECURITY DEFINER 함수 search_path 고정', (mig.match(/security definer set search_path = public, pg_temp/g) ?? []).length === (mig.match(/security definer/g) ?? []).length);
  const f1 = fs.readFileSync(`${DIR}/add_friendship_platform.sql`, 'utf8').replace(/\r/g, '');
  const bodyOf = (s: string, name: string) => { const i = s.indexOf(`create or replace function public.${name}(`); const j = s.indexOf('\nend $$;', i); return s.slice(i, j + 8); };
  for (const fn of ['friendship_tg_event_guard', 'friendship_set_match_cancelled', 'friendship_replace_draw'])
    check(`rollback 의 ${fn} = F1 원문 그대로`, bodyOf(rb, fn) === bodyOf(f1, fn) && bodyOf(f1, fn).length > 200);
  const changedSql = execSync('git diff --name-only HEAD -- supabase', { encoding: 'utf8' }).split('\n').filter(Boolean);
  check('기존(운영 적용) SQL 파일 수정 없음', changedSql.length === 0, changedSql);
  const pre = fs.readFileSync(`${DIR}/verify_friendship_f1_2_preflight_READONLY.sql`, 'utf8');
  const post = fs.readFileSync(`${DIR}/verify_friendship_f1_2_post_READONLY.sql`, 'utf8');
  for (const [n, s] of [['preflight', pre], ['post', post]] as const) {
    // 주석 · 문자열 상수('INSERT' 같은 권한 이름 · 함수 이름)를 빼고 SQL 문만 본다
    const code = s.replace(/^--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''");
    check(`${n}: 읽기 전용(쓰기 · DDL · 트랜잭션 문 없음)`, !/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate|begin|commit|set_config)\b/i.test(code));
    check(`${n}: 비교 항목은 ok=NULL(무조건 true 아님)`, /'compare', NULL::boolean/.test(s) && !/'compare', true/.test(s));
  }
  const probe = fs.readFileSync(`${DIR}/verify_friendship_f1_2_permissions_ROLLBACK_ONLY.sql`, 'utf8');
  check('permissions: 항상 전체 ROLLBACK · 잔존 확인(99)', /FRPROBE_ROLLBACK_ALL/.test(probe) && /'no', 99/.test(probe) && /zz-f12probe-/.test(probe));
  check('permissions: 기존 계정 역할 변경 없음(profiles 쓰기 없음)', !/(update|insert into|delete from)\s+public\.profiles/i.test(probe));
}

const total = passed + failures.length;
console.log(`FRIENDSHIP F1.2 client verify: ${passed}/${total} PASS`);
if (failures.length) { console.log(`FAIL ${failures.length}`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
