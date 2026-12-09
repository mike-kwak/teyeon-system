/**
 * FRIENDSHIP F1.1 — 클라이언트 변경 검증(DB 미접속 · 가짜 rpc client · 가짜 timer · 운영 데이터 생성 없음).
 *
 *   실행: node scripts/verify_friendship_f1_1.mts
 *   SQL 쪽 검증은 scripts/verify_friendship_f1_1_sql.mjs(PGlite).
 *
 *   A. G12 공용 재시도 정책 — 교류전 쓰기 RPC 13개 제외 · 읽기 RPC · 기존 대회 RPC · KDK · 부분 일치는 그대로
 *   B. G12 공용 fetch 래퍼 실측 — 교류전 쓰기 RPC 는 5xx/네트워크 오류에 1번만 전송, 읽기 RPC 는 기존 재시도
 *   C. 새 RPC 계약(list_staff · save_waiting_match) · 새 reason 문구 · update_event starts_at
 *   D. 서울 시작 시각 · 상태 전환표(SQL 과 같은지)
 *   E. Realtime 구독 키 · 재연결 재조회 · 제한 polling
 *   F. 운영 그룹 순위(ranking_groups 그대로 · F1 서버 호환)
 */
import { register } from 'node:module';
import fs from 'node:fs';

register('./ts-resolve-hook.mjs', import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

const load = (path: string): Promise<any> => import(path);
const T = await load('../lib/friendship/types.ts');
const MSG = await load('../lib/friendship/messages.ts');
const PUB = await load('../lib/friendship/publicService.ts');
const ADM = await load('../lib/friendship/adminService.ts');
const RK = await load('../lib/friendship/ranking.ts');
const ER = await load('../lib/friendship/eventRules.ts');
const RP = await load('../lib/supabaseRetryPolicy.ts');

let passed = 0;
const failures: string[] = [];
let currentSection = '';
const section = (name: string) => { currentSection = name; };
const check = (name: string, cond: boolean, info: unknown = '') => {
  if (cond) passed += 1;
  else failures.push(`[${currentSection}] ${name}${info !== '' ? ` — ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

type Call = { fn: string; args: Record<string, unknown> };
function mockClient(reply: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: unknown }) {
  const calls: Call[] = [];
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown> = {}) {
      calls.push({ fn, args });
      const r = reply(fn, args);
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
  };
}
const okClient = (body: unknown) => mockClient(() => ({ data: body }));

const SQL_DIR = 'supabase/friendship';
const F1_SQL = fs.readFileSync(`${SQL_DIR}/add_friendship_platform.sql`, 'utf8');
const F11_SQL = fs.readFileSync(`${SQL_DIR}/add_friendship_f1_1_safety.sql`, 'utf8');

// ═════════════════════════════════════════════════════════════════════════
section('A. 재시도 정책(G12)');
{
  const WRITE = ['friendship_create_event', 'friendship_update_event', 'friendship_upsert_club', 'friendship_upsert_players',
    'friendship_set_courts', 'friendship_replace_draw', 'friendship_set_staff', 'friendship_start_match', 'friendship_return_match',
    'friendship_complete_match', 'friendship_amend_score', 'friendship_set_match_cancelled', 'friendship_save_waiting_match'];
  const READ = ['get_public_friendship_event', 'get_admin_friendship_event', 'get_friendship_banners', 'friendship_list_staff'];
  const TOURNAMENT = ['call_match', 'uncall_match', 'start_match', 'complete_match', 'complete_knockout_match',
    'amend_knockout_match_score', 'amend_completed_match_score', 'cancel_match', 'restore_cancelled_match'];
  const url = (fn: string) => `https://x.supabase.co/rest/v1/rpc/${fn}`;
  for (const fn of WRITE) check(`쓰기 ${fn} → 재시도 안 함`, RP.isNoRetryRequest(url(fn), { method: 'POST' }) === true);
  for (const fn of READ) check(`읽기 ${fn} → 기존 재시도 유지`, RP.isNoRetryRequest(url(fn), { method: 'POST' }) === false);
  for (const fn of TOURNAMENT) check(`기존 대회 ${fn} → 그대로 재시도 제외`, RP.isNoRetryRequest(url(fn), { method: 'POST' }) === true);
  // F11(F1.3): 참가자 개인 링크 발급 · 폐기 · 결과 제출 3개 추가 → 교류전 16
  check('NO_RETRY_RPCS = 대회 9 + 교류전 16 = 25', RP.NO_RETRY_RPCS.size === 25, RP.NO_RETRY_RPCS.size);
  for (const fn of ['save_kdk_match', 'start_kdk_match', 'update_kdk_session', 'record_finance_payment', 'save_archive']) {
    check(`KDK · Finance 등 ${fn} → 기존 재시도 유지`, RP.isNoRetryRequest(url(fn), { method: 'POST' }) === false);
  }
  check('부분 일치 금지: friendship_start_match_x', RP.isNoRetryRequest(url('friendship_start_match_x'), { method: 'POST' }) === false);
  check('부분 일치 금지: x_friendship_update_event', RP.isNoRetryRequest(url('x_friendship_update_event'), { method: 'POST' }) === false);
  check('GET 은 대상 아님', RP.isNoRetryRequest(url('friendship_update_event'), { method: 'GET' }) === false);
  check('쿼리 문자열이 붙어도 정확히 판정', RP.isNoRetryRequest(`${url('friendship_complete_match')}?select=*`, { method: 'POST' }) === true);
  // 서비스가 실제로 부르는 이름 = 목록(이름 오타 방지): F2 서비스 소스에서 쓰기 RPC 이름 수집
  const src = ['adminService.ts', 'operateService.ts'].map((f) => fs.readFileSync(`lib/friendship/${f}`, 'utf8')).join('\n');
  const called = new Set(Array.from(src.matchAll(/callWriteRpc<[^>]*>\([^,]+,\s*'([a-z_]+)'/g)).map((m) => m[1]));
  check('서비스 쓰기 RPC 이름 13개 = 재시도 제외 목록', called.size === 13 && [...called].every((fn) => RP.NO_RETRY_RPCS.has(fn)), [...called]);
  // SQL 에 실제로 있는 쓰기 RPC = 목록
  const sqlFns = new Set(Array.from((F1_SQL + F11_SQL).matchAll(/create or replace function public\.(friendship_[a-z_]+)\(/g)).map((m) => m[1]));
  check('목록의 교류전 RPC 13개가 모두 SQL 에 존재', WRITE.every((fn) => sqlFns.has(fn)));
}

// ═════════════════════════════════════════════════════════════════════════
section('B. 공용 fetch 래퍼 실측');
{
  // lib/supabase.ts(공용 · 수정 안 함)의 실제 client 로 rpc 를 보내고, 전역 fetch 를 바꿔 '몇 번 나갔는지' 센다.
  //   fetchWithRetry 의 backoff 대기는 setTimeout 을 0ms 로 바꿔 줄인다.
  const realFetch = globalThis.fetch;
  const realTimeout = globalThis.setTimeout;
  const SB = await load('../lib/supabase.ts');
  const sent: Record<string, number> = {};
  const countOf = (fn: string) => sent[fn] ?? 0;
  const rpcName = (input: unknown) => /\/rest\/v1\/rpc\/([a-z_]+)/.exec(String((input as any)?.url ?? input))?.[1] ?? '';
  (globalThis as any).setTimeout = (fn: () => void, _ms?: number) => realTimeout(fn, 0);
  try {
    globalThis.fetch = (async (input: unknown) => {
      const fn = rpcName(input);
      if (fn) sent[fn] = countOf(fn) + 1;
      return new Response(JSON.stringify({ message: 'upstream' }), { status: 503, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    await SB.supabase.rpc('friendship_complete_match', { p_match: U(1), p_score1: 6, p_score2: 2, p_expected_version: 1 });
    check('교류전 쓰기 RPC 503 → 1번만 전송(자동 재전송 없음)', countOf('friendship_complete_match') === 1, sent);
    await SB.supabase.rpc('friendship_save_waiting_match', { p_event: U(1) });
    check('F1.1 새 쓰기 RPC 503 → 1번만 전송', countOf('friendship_save_waiting_match') === 1, sent);
    await SB.supabase.rpc('get_public_friendship_event', { p_slug: 's' });
    check('공개 읽기 RPC 503 → 기존처럼 재시도(4번 = 1 + 3)', countOf('get_public_friendship_event') === 4, sent);
    await SB.supabase.rpc('friendship_list_staff', { p_event: U(1) });
    check('운영진 목록(읽기) 503 → 기존처럼 재시도(4번)', countOf('friendship_list_staff') === 4, sent);
    await SB.supabase.rpc('start_match', { p_match: U(1) });
    check('기존 대회 start_match 503 → 기존 정책 그대로 1번', countOf('start_match') === 1, sent);
    globalThis.fetch = (async (input: unknown) => {
      const fn = rpcName(input);
      if (fn) sent[fn] = countOf(fn) + 1;
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const r = await SB.supabase.rpc('friendship_update_event', { p_event: U(1), p_patch: {}, p_expected_version: 1 });
    check('교류전 쓰기 RPC 네트워크 오류 → 1번만 전송 · 오류로 돌아옴', countOf('friendship_update_event') === 1 && !!r.error, sent);
  } finally {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realTimeout;
  }
}

// ═════════════════════════════════════════════════════════════════════════
section('C. 새 RPC 계약 · 문구');
{
  // list_staff
  const staff = { ok: true, staff: [{ user_id: U(1), role: 'admin', nickname: '운영진', granted_at: '2026-12-03T00:00:00Z' }] };
  let c = okClient(staff);
  let r = await ADM.listFriendshipStaff({ eventId: U(9) }, c);
  check('list_staff 이름 · 인자', c.calls[0].fn === 'friendship_list_staff' && eq(c.calls[0].args, { p_event: U(9) }));
  check('list_staff 성공 → staff 배열', r.ok && r.data.staff.length === 1 && r.data.staff[0].nickname === '운영진');
  r = await ADM.listFriendshipStaff({ eventId: U(9) }, okClient({ ok: false, reason: 'forbidden' }));
  check('list_staff forbidden 구분', !r.ok && r.error.kind === 'forbidden');
  r = await ADM.listFriendshipStaff({ eventId: U(9) }, okClient({ ok: false, reason: 'not_found' }));
  check('list_staff not_found 구분', !r.ok && r.error.kind === 'not_found');
  r = await ADM.listFriendshipStaff({ eventId: U(9) }, okClient({ ok: true, staff: [{ role: 'owner' }] }));
  check('list_staff 형식 이상 → invalid_response', !r.ok && r.error.kind === 'invalid_response');
  r = await ADM.listFriendshipStaff({ eventId: U(9) }, mockClient(() => ({ error: { message: 'Failed to fetch' } })));
  check('list_staff(읽기) 네트워크 오류 → verifyByRefetch 없음', !r.ok && r.error.kind === 'network' && !r.error.verifyByRefetch);

  // save_waiting_match
  c = okClient({ ok: true, match_id: U(77), version: 1 });
  const add = { eventId: U(9), round: 3, seq: 21, group: 'A', kind: 'mixed', team1: [U(1), U(2)], team2: [U(3), U(4)], note: '추가' };
  let w = await ADM.saveFriendshipWaitingMatch(add, c);
  check('save_waiting_match 추가: 이름 · 인자(키 10개 · match/version null)', c.calls[0].fn === 'friendship_save_waiting_match'
    && eq(Object.keys(c.calls[0].args).sort(), ['p_event', 'p_expected_version', 'p_group', 'p_kind', 'p_match', 'p_note', 'p_round', 'p_seq', 'p_team1', 'p_team2'])
    && c.calls[0].args.p_match === null && c.calls[0].args.p_expected_version === null && c.calls[0].args.p_note === '추가', c.calls[0].args);
  check('save_waiting_match 성공 → match_id · version', w.ok && w.data.match_id === U(77) && w.data.version === 1);
  c = okClient({ ok: true, match_id: U(77), version: 3 });
  await ADM.saveFriendshipWaitingMatch({ ...add, matchId: U(77), expectedVersion: 2 }, c);
  check('save_waiting_match 수정: match · version 전달', c.calls[0].args.p_match === U(77) && c.calls[0].args.p_expected_version === 2);
  c = okClient({ ok: true });
  w = await ADM.saveFriendshipWaitingMatch({ ...add, matchId: U(77) }, c);
  check('수정인데 version 없음 → 호출 없이 거부', !w.ok && c.calls.length === 0 && w.error.extra?.field === 'expected_version');
  w = await ADM.saveFriendshipWaitingMatch(add, okClient({ ok: false, reason: 'stale', version: 4 }));
  check('stale → conflict · currentVersion · verifyByRefetch', !w.ok && w.error.kind === 'conflict' && w.error.currentVersion === 4 && w.error.verifyByRefetch === true);
  w = await ADM.saveFriendshipWaitingMatch(add, mockClient(() => ({ error: { message: 'Failed to fetch' } })));
  check('네트워크 오류 → verifyByRefetch(자동 재저장 없음)', !w.ok && w.error.kind === 'network' && w.error.verifyByRefetch === true);
  w = await ADM.saveFriendshipWaitingMatch(add, okClient({ ok: false, reason: 'player_round_conflict', round: 3, seq: 12 }));
  check('player_round_conflict 문구에 라운드 · 경기 번호', !w.ok && /3라운드 12번/.test(w.error.message), w.ok ? '' : w.error.message);
  w = await ADM.saveFriendshipWaitingMatch(add, okClient({ ok: false, reason: 'duplicate_seq', seq: 21 }));
  check('duplicate_seq 문구에 번호', !w.ok && /21/.test(w.error.message));
  w = await ADM.saveFriendshipWaitingMatch(add, okClient({ ok: false, reason: 'invalid_match', detail: 'friendship: 한 경기에 같은 선수가 두 번 들어갔습니다' }));
  check('invalid_match 서버 문구 그대로', !w.ok && w.error.message === '한 경기에 같은 선수가 두 번 들어갔습니다');

  // update_event: starts_at · 전환 · 종료
  c = okClient({ ok: true, version: 5 });
  let u = await ADM.updateFriendshipEvent({ eventId: U(9), patch: { starts_at: '2026-12-13T10:00:00+09:00' }, expectedVersion: 4 }, c);
  check('starts_at patch 전달', u.ok && eq(c.calls[0].args.p_patch, { starts_at: '2026-12-13T10:00:00+09:00' }));
  c = okClient({ ok: true, version: 5 });
  u = await ADM.updateFriendshipEvent({ eventId: U(9), patch: { starts_at: '2026-12-13T10:00' }, expectedVersion: 4 }, c);
  check('시간대 없는 starts_at → 호출 없이 거부', !u.ok && c.calls.length === 0 && u.error.extra?.field === 'starts_at');
  u = await ADM.updateFriendshipEvent({ eventId: U(9), patch: { starts_at: null }, expectedVersion: 4 }, okClient({ ok: true, version: 5 }));
  check('starts_at null(비우기) 허용', u.ok);
  u = await ADM.updateFriendshipEvent({ eventId: U(9), patch: { status: 'finished' }, expectedVersion: 4 }, okClient({ ok: false, reason: 'unfinished_matches', waiting: 3, playing: 1 }));
  check('unfinished_matches 문구에 대기 · 진행 수', !u.ok && /대기 3 · 진행 1/.test(u.error.message), u.ok ? '' : u.error.message);
  u = await ADM.updateFriendshipEvent({ eventId: U(9), patch: { status: 'live' }, expectedVersion: 4 }, okClient({ ok: false, reason: 'invalid_status_transition', from: 'roster', to: 'live' }));
  check('invalid_status_transition 문구에 한국어 상태', !u.ok && /명단 에서 진행 로/.test(u.error.message), u.ok ? '' : u.error.message);
  u = await ADM.updateFriendshipEvent({ eventId: U(9), patch: { starts_at: '2026-12-14T10:00:00+09:00' }, expectedVersion: 4 },
    okClient({ ok: false, reason: 'starts_at_date_mismatch', event_date: '2026-12-13', starts_at_seoul_date: '2026-12-14' }));
  check('starts_at_date_mismatch 문구에 두 날짜', !u.ok && /2026-12-14/.test(u.error.message) && /2026-12-13/.test(u.error.message));
  // 모든 reason · issue 에 한국어 문구
  const reasons = T.FRIENDSHIP_RPC_REASONS as readonly string[];
  const noText = reasons.filter((rs) => /요청을 처리하지 못했습니다/.test(MSG.errorFromRejection({ ok: false, reason: rs }).message));
  check('모든 reason(F1.1 포함) 한국어 문구', noText.length === 0, noText);
  const issueNoText = (T.FRIENDSHIP_PLAYER_ISSUES as readonly string[]).filter((i) => /코드:/.test(MSG.describePlayerIssue({ row: 1, issue: i })));
  check('모든 선수 issue(F1.1 deactivate_blocked 포함) 문구', issueNoText.length === 0, issueNoText);
  check('deactivate_blocked 문구에 경기 상태', /대기 경기/.test(MSG.describePlayerIssue({ row: 2, issue: 'deactivate_blocked', name: '홍길동', status: 'waiting' })));
  // F1.1 SQL 이 돌려주는 reason 이 모두 계약 목록에 있다
  const f11Reasons = new Set(Array.from(F11_SQL.matchAll(/'reason',\s*'([a-z_]+)'/g)).map((m) => m[1]));
  const missing = [...f11Reasons].filter((rs) => !reasons.includes(rs));
  check('F1.1 SQL reason 전부 계약 목록에 있음', missing.length === 0 && f11Reasons.size >= 15, missing);
  const f11Issues = new Set(Array.from(F11_SQL.matchAll(/'issue',\s*'([a-z_]+)'/g)).map((m) => m[1]));
  check('F1.1 SQL issue 전부 계약 목록에 있음', [...f11Issues].every((i) => (T.FRIENDSHIP_PLAYER_ISSUES as readonly string[]).includes(i)), [...f11Issues]);
  // update_event allowed 배열 = 클라이언트 키
  const allowed = /allowed constant text\[\] := array\[([^\]]+)\]/.exec(F11_SQL)?.[1].match(/'([a-z_]+)'/g)?.map((s) => s.slice(1, -1));
  check('F1.1 update_event allowed = FRIENDSHIP_EVENT_PATCH_KEYS', eq(allowed, [...T.FRIENDSHIP_EVENT_PATCH_KEYS]), allowed);
  // 운영 payload 검사기는 F1 · F1.1 모두 통과
  const base = { event: { id: U(9), slug: 's', version: 1 }, my_role: 'admin', clubs: [], courts: [], players: [], matches: [], ranking_all: [], club_scores: [], tick: 1 };
  check('운영 payload: F1 형식 통과', ADM.isAdminEventPayload(base));
  check('운영 payload: F1.1 형식 통과', ADM.isAdminEventPayload({ ...base, is_full_admin: false, staff_role: 'admin', ranking_groups: {} }));
}

// ═════════════════════════════════════════════════════════════════════════
section('D. 서울 시작 시각 · 상태 전환');
{
  check('2026-12-13 10:00 → +09:00 ISO', ER.seoulDateTimeToIso('2026-12-13', '10:00') === '2026-12-13T10:00:00+09:00');
  check('한 자리 시 9:05 → 09:05', ER.seoulDateTimeToIso('2026-12-13', '9:05') === '2026-12-13T09:05:00+09:00');
  check('없는 날짜 2026-02-30 → null', ER.seoulDateTimeToIso('2026-02-30', '10:00') === null);
  check('잘못된 시각 24:00 → null', ER.seoulDateTimeToIso('2026-12-13', '24:00') === null);
  check('형식 오류 → null', ER.seoulDateTimeToIso('12/13', '10:00') === null && ER.seoulDateTimeToIso('2026-12-13', '10시') === null);
  check('UTC ISO → 서울 날짜 · 시각', eq(ER.isoToSeoulParts('2026-12-13T01:00:00+00:00'), { date: '2026-12-13', time: '10:00' }));
  check('서버 표기(+00:00) 왕복', eq(ER.isoToSeoulParts(ER.seoulDateTimeToIso('2026-12-13', '10:00')), { date: '2026-12-13', time: '10:00' }));
  check('자정 경계: UTC 12-12 15:30 = 서울 12-13 00:30', eq(ER.isoToSeoulParts('2026-12-12T15:30:00Z'), { date: '2026-12-13', time: '00:30' }));
  check('날짜 일치 확인 true', ER.startsAtMatchesEventDate('2026-12-13T01:00:00+00:00', '2026-12-13'));
  check('날짜 불일치 false', !ER.startsAtMatchesEventDate('2026-12-14T01:00:00+00:00', '2026-12-13'));
  check('한쪽이 없으면 확인 생략 true', ER.startsAtMatchesEventDate(null, '2026-12-13') && ER.startsAtMatchesEventDate('2026-12-14T01:00:00Z', null));
  check('표시: 오전 10:00', ER.formatSeoulTime('2026-12-13T01:00:00+00:00') === '오전 10:00');
  check('표시: 오후 12:30 · 오전 12:05', ER.formatSeoulTime('2026-12-13T03:30:00Z') === '오후 12:30' && ER.formatSeoulTime('2026-12-12T15:05:00Z') === '오전 12:05');
  check('표시: 해석 불가 → null', ER.formatSeoulTime('nope') === null && ER.formatSeoulTime(null) === null);

  // 전환표 = SQL
  const arr = /array\[\s*([\s\S]*?)\]\);\s*\$\$;/.exec(F11_SQL.slice(F11_SQL.indexOf('friendship_status_transition_ok')))?.[1] ?? '';
  const sqlPairs = Array.from(arr.matchAll(/'([a-z]+)>([a-z]+)'/g)).map((m) => `${m[1]}>${m[2]}`).sort();
  const tsPairs = Object.entries(ER.FRIENDSHIP_STATUS_TRANSITIONS as Record<string, string[]>).flatMap(([f, ts]) => ts.map((t) => `${f}>${t}`)).sort();
  check('상태 전환표 = SQL friendship_status_transition_ok(10쌍)', eq(sqlPairs, tsPairs) && tsPairs.length === 10, { sqlPairs, tsPairs });
  check('건너뛰기 불가: draft→live · roster→live · live→archived', !ER.isStatusTransitionAllowed('draft', 'live') && !ER.isStatusTransitionAllowed('roster', 'live') && !ER.isStatusTransitionAllowed('live', 'archived'));
  check('행사 운영진: finished 다음은 live 만(보관 버튼 없음)', eq(ER.nextStatusOptions('finished', false), ['live']));
  check('CEO/ADMIN: finished 다음 live · archived', eq(ER.nextStatusOptions('finished', true), ['live', 'archived']));
  check('isFullAdmin 모름(F1 서버) → 보관 숨김', eq(ER.nextStatusOptions('finished', undefined), ['live']) && eq(ER.nextStatusOptions('archived', undefined), []));
  check('모든 상태에 한국어 이름', (T.FRIENDSHIP_EVENT_STATUSES as readonly string[]).every((s) => typeof ER.FRIENDSHIP_STATUS_LABEL[s] === 'string'));
  // live → draw: 진행 · 완료 경기 0 으로 확인될 때만(서버 has_progress_matches 와 같은 조건)
  check('live: 진행 · 완료 없음(false) → draw · finished', eq(ER.nextStatusOptions('live', true, false), ['draw', 'finished']));
  check('live: 진행 · 완료 있음(true) → finished 만', eq(ER.nextStatusOptions('live', true, true), ['finished']));
  check('live: 모름(undefined) → draw 숨김', eq(ER.nextStatusOptions('live', true), ['finished']));
  check('hasProgressMatches: 완료만 있어도 true', ER.hasProgressMatches([{ status: 'waiting' }, { status: 'complete' }]) === true);
  check('hasProgressMatches: 진행 있으면 true', ER.hasProgressMatches([{ status: 'playing' }]) === true);
  check('hasProgressMatches: 대기 · 취소만이면 false', ER.hasProgressMatches([{ status: 'waiting' }, { status: 'cancelled' }]) === false);
  const hp = MSG.errorFromRejection({ ok: false, reason: 'has_progress_matches', playing: 0, complete: 3 });
  check('has_progress_matches 문구에 진행 · 완료 수 · 대안 안내', /진행 0 · 완료 3/.test(hp.message) && /대기 경기 추가/.test(hp.message), hp.message);
  check('옛 reason has_playing_matches 는 계약에서 제거', !(T.FRIENDSHIP_RPC_REASONS as readonly string[]).includes('has_playing_matches'));
}

// ═════════════════════════════════════════════════════════════════════════
section('E. Realtime 구독 키 · 재연결 · polling');
{
  const EVID = '6f1c2a10-0000-4000-8000-000000000001';
  check('event_id 있으면 행사별 구독 키', PUB.tickSubscriptionKey({ event: { event_id: EVID } }) === EVID);
  check('event_id 없으면(F1) null → 전체 구독 대체', PUB.tickSubscriptionKey({ event: {} }) === null && PUB.tickSubscriptionKey(null) === null);
  check('형식 이상한 id → null(필터 문자열 주입 방지)', PUB.tickSubscriptionKey({ event: { event_id: 'x,event_id=neq.0' } }) === null);
  // 구독 필터
  const subs: any[] = [];
  const rt = {
    channel: (name: string) => {
      const ch: any = { name, on: (_t: string, f: unknown, cb: unknown) => { subs.push({ f, cb }); return ch; }, subscribe: (cb: (s: string) => void) => { ch.statusCb = cb; } };
      return ch;
    },
    removeChannel: () => undefined,
  };
  PUB.subscribeFriendshipTicks(rt, { eventId: PUB.tickSubscriptionKey({ event: { event_id: EVID } }), channelKey: 'pub', onTick: () => undefined });
  check('공개 화면도 event_id=eq 필터 구독', subs[0].f.filter === `event_id=eq.${EVID}`);

  // 가짜 timer
  let intervals: Array<{ fn: () => void; ms: number; id: number }> = [];
  let nextId = 1;
  const timers = {
    setInterval: (fn: () => void, ms: number) => { const id = nextId++; intervals.push({ fn, ms, id }); return id; },
    clearInterval: (id: unknown) => { intervals = intervals.filter((i) => i.id !== id); },
  };
  let fetches = 0;
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const ctl = PUB.createTickSyncController({ refetch: async () => { fetches += 1; }, pollMs: 2000, timers });
  check('초기 상태 connecting', ctl.getState() === 'connecting');
  ctl.onStatus('SUBSCRIBED'); await flush();
  check('연결 → 1회 재조회(구독 전 놓친 변경 보충) · live', fetches === 1 && ctl.getState() === 'live');
  ctl.onTick(); await flush();
  check('tick → 재조회', fetches === 2);
  ctl.onStatus('CHANNEL_ERROR');
  check('끊김 → polling 시작 · 주기 하한 10초 적용', ctl.getState() === 'polling' && intervals.length === 1 && intervals[0].ms === 10_000, intervals.map((i) => i.ms));
  ctl.onStatus('TIMED_OUT');
  check('끊김 신호가 반복돼도 polling 은 1개', intervals.length === 1);
  intervals[0].fn(); await flush();
  check('polling 주기마다 재조회', fetches === 3);
  ctl.onStatus('SUBSCRIBED'); await flush();
  check('재연결 → polling 정지 · 1회 재조회', intervals.length === 0 && fetches === 4 && ctl.getState() === 'live');
  // 겹침 방지
  let release: () => void = () => undefined;
  let slow = 0;
  const ctl2 = PUB.createTickSyncController({ refetch: () => new Promise<void>((r) => { slow += 1; release = r; }), timers });
  ctl2.onTick(); ctl2.onTick(); ctl2.onTick();
  check('진행 중 재조회가 있으면 겹쳐 부르지 않음', slow === 1);
  release(); await flush(); await flush();
  check('끝난 뒤 1회만 더(놓친 신호 보충)', slow === 2);
  release(); await flush();
  ctl2.stop(); ctl2.onTick(); ctl2.onStatus('CHANNEL_ERROR'); await flush();
  check('stop 이후 신호 무시 · polling 없음', slow === 2 && ctl2.getState() === 'stopped' && intervals.length === 0);
  // refetch 실패해도 컨트롤러는 계속 동작
  let n = 0;
  const ctl3 = PUB.createTickSyncController({ refetch: async () => { n += 1; throw new Error('boom'); }, timers });
  ctl3.onTick(); await flush(); ctl3.onTick(); await flush();
  check('재조회 실패가 다음 신호를 막지 않음', n === 2);
  check('기본 주기 15초', PUB.TICK_POLL_DEFAULT_MS === 15_000 && PUB.TICK_POLL_MIN_MS === 10_000);
}

// ═════════════════════════════════════════════════════════════════════════
section('F. 운영 그룹 순위(G9)');
{
  const row = (id: number, rank: number, group: string) => ({ player_id: U(id), display_name: `P${id}`, club_code: 'TEYEON', star_level: 0, group_label: group,
    games: 1, wins: 1, losses: 0, points_for: 6, points_against: 2, diff: 4, rank });
  const base = { event: { id: U(9), slug: 's', version: 1, club_score_rule: null, club_score_public: false }, my_role: 'admin', clubs: [], courts: [], players: [], matches: [],
    ranking_all: [row(2, 1, 'B'), row(1, 2, 'A')], club_scores: [], tick: 1 };
  const withGroups = { ...base, ranking_groups: { A: [row(1, 1, 'A')], B: [row(2, 1, 'B')] } };
  let s = RK.selectAdminRanking(withGroups, 'A');
  check('ranking_groups 있으면 서버 그룹 순위 그대로', s.status === 'ok' && s.rows.length === 1 && s.rows[0].rank === 1 && s.rows[0].club === 'TEYEON');
  s = RK.selectAdminRanking(withGroups, 'C');
  check('없는 그룹 → group_missing', s.status === 'group_missing');
  s = RK.selectAdminRanking(base, 'A');
  check('F1 서버(ranking_groups 없음) → unavailable(재계산 안 함)', s.status === 'unavailable');
  s = RK.selectAdminRanking(withGroups, 'ALL');
  check('ALL 은 ranking_all 순서 그대로', s.status === 'ok' && eq(s.rows.map((r: any) => r.rank), [1, 2]));
  const g = { A: [row(5, 1, 'A'), row(3, 2, 'A')] };
  s = RK.selectAdminRanking({ ...base, ranking_groups: g }, 'A');
  check('그룹 순위도 서버 순서 유지(클라이언트 정렬 없음)', eq(s.rows.map((r: any) => r.playerId), [U(5), U(3)]));
}

// ═════════════════════════════════════════════════════════════════════════
const total = passed + failures.length;
console.log(`FRIENDSHIP F1.1 client verify: ${passed}/${total} PASS`);
if (failures.length) {
  console.log(`FAIL ${failures.length}`);
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
