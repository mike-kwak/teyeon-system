/**
 * FRIENDSHIP F2 — lib/friendship 공통 모듈 시나리오 검증.
 *
 *   실행: node scripts/verify_friendship_f2.mts
 *   (Node 24 TypeScript type-stripping + scripts/ts-resolve-hook.mjs — DB 미접속 · 가짜 rpc client 주입 · 운영 데이터 생성 없음)
 *
 *   검증 범위
 *     A. RPC 계약(함수 이름 · 인자 키 · 응답 해석 · 오류 종류 · stale/네트워크 → verifyByRefetch)
 *     B. 대진 붙여넣기 파서(카카오톡 · 구역 · 텍스트 · 표 · 순서 보존 · 라운드 · 그룹 · 오류)
 *     C. 선수 이름 매칭(미등록 · 중복 · 비활성 · 모호 이름 자동 확정 금지)
 *     D. 대진 검증 · 저장 데이터(번호 방식 · 경기 구분 · 그룹 · 순서/팀 보존 · 차단 시 저장 불가)
 *     E. 순위(서버 순서 그대로 · 그룹 · 재계산 금지) · 클럽 스코어 비공개
 *     F. 전광판 scope/layout · 실제 코트 번호 · 통합/A·B
 *     G. 점수 사전 확인 · H. upsert 필수 필드 보존 · I. 최신 응답 가드 · Realtime 신호
 */
import { register } from 'node:module';

register('./ts-resolve-hook.mjs', import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

// 경로를 변수로 넘겨 프로젝트 tsc 검사 대상에서 제외(기존 verify_*.mts 관례).
const load = (path: string): Promise<any> => import(path);
const T = await load('../lib/friendship/types.ts');
const MSG = await load('../lib/friendship/messages.ts');
const CORE = await load('../lib/friendship/rpcCore.ts');
const PUB = await load('../lib/friendship/publicService.ts');
const ADM = await load('../lib/friendship/adminService.ts');
const OPS = await load('../lib/friendship/operateService.ts');
const PARSE = await load('../lib/friendship/pasteParser.ts');
const NM = await load('../lib/friendship/nameMatch.ts');
const RK = await load('../lib/friendship/ranking.ts');
const DP = await load('../lib/friendship/displayParams.ts');

let passed = 0;
const failures: string[] = [];
const section = (name: string) => { currentSection = name; };
let currentSection = '';
const check = (name: string, cond: boolean, info: unknown = '') => {
  if (cond) passed += 1;
  else failures.push(`[${currentSection}] ${name}${info !== '' ? ` — ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── 가짜 rpc client ─────────────────────────────────────────────────────────
type Call = { fn: string; args: Record<string, unknown> };
function mockClient(reply: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: unknown } | Promise<never>) {
  const calls: Call[] = [];
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown> = {}) {
      calls.push({ fn, args });
      const r = reply(fn, args);
      if (r instanceof Promise) return r;
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
  };
}
const okClient = (body: unknown) => mockClient(() => ({ data: body }));

// ── 공용 fixture ────────────────────────────────────────────────────────────
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CLUB_T = U(901), CLUB_M = U(902);
const adminPlayers = [
  // id, name, club, stars, group, active
  [1, '정은우', CLUB_T, 2, 'A', true], [2, '남궁민수아', CLUB_T, 2, 'A', true], [3, '김민준', CLUB_T, 1, 'A', true], [4, '오승민', CLUB_T, 1, 'A', true],
  [5, '이지우', CLUB_M, 0, 'A', true], [6, '박서윤', CLUB_M, 0, 'A', true], [7, '서하린', CLUB_M, 1, 'A', true], [8, '윤채원', CLUB_M, 1, 'A', true],
  [9, '신우진', CLUB_T, 0, 'B', true], [10, '이현수', CLUB_T, 0, 'B', false], [11, '한유나', CLUB_M, 0, 'B', true], [12, '노은찬', CLUB_M, 0, 'B', true],
  [13, '김민준B', CLUB_M, 0, 'B', true], [14, '황보예준', CLUB_M, 2, 'A', true], [15, '송민혁', CLUB_T, 0, 'A', true], [16, '안도현', CLUB_T, 0, 'A', true],
].map(([n, name, club, stars, group, active]) => ({
  id: U(n as number), event_id: U(999), club_id: club as string, display_name: name as string,
  normalized_name: String(name).replace(/\s+/g, '').toLowerCase(), member_id: club === CLUB_T ? U(500 + (n as number)) : null,
  star_level: stars, group_label: group, active, created_at: '', updated_at: '',
}));
const adminClubs = [
  { id: CLUB_T, event_id: U(999), code: 'TY', name: 'TEYEON', short_name: null, color: '#2563EB', logo_url: null, sort: 1, created_at: '', updated_at: '' },
  { id: CLUB_M, event_id: U(999), code: 'MZ', name: 'MINAMZ', short_name: null, color: '#C24E19', logo_url: null, sort: 2, created_at: '', updated_at: '' },
];
const matchable = NM.playersFromAdminPayload({ players: adminPlayers, clubs: adminClubs });
const pidOf = (name: string) => adminPlayers.find((p) => p.display_name === name)!.id;

// ═════════════════════════════════════════════════════════════════════════
section('A. RPC 계약');
{
  // 읽기: 공개 payload
  const payload = { event: { slug: 'fm2026', title: 'FM', status: 'draw' }, clubs: [], courts: [], players: [], matches: [], ranking: { all: [], groups: {} } };
  let c = okClient(payload);
  let r = await PUB.fetchPublicFriendshipEvent(' fm2026 ', c);
  check('공개 조회 함수 이름', c.calls[0]?.fn === 'get_public_friendship_event');
  check('공개 조회 인자 = {p_slug} (trim)', eq(c.calls[0]?.args, { p_slug: 'fm2026' }));
  check('공개 조회 성공', r.ok && r.data?.event.slug === 'fm2026');
  c = okClient(null);
  r = await PUB.fetchPublicFriendshipEvent('draft-event', c);
  check('null 응답 = ok + data null(오류와 구분)', r.ok === true && r.data === null);
  c = okClient(null);
  r = await PUB.fetchPublicFriendshipEvent('   ', c);
  check('빈 slug 는 호출하지 않음', r.ok && r.data === null && c.calls.length === 0);
  c = okClient({ event: { slug: 1 } });
  r = await PUB.fetchPublicFriendshipEvent('x', c);
  check('형식 다른 응답 = invalid_response', !r.ok && r.error.kind === 'invalid_response');
  c = okClient({ ...payload, club_scores: 'x' });
  r = await PUB.fetchPublicFriendshipEvent('x', c);
  check('club_scores 형식 오류 = invalid_response', !r.ok && r.error.kind === 'invalid_response');

  // 배너
  c = okClient(null);
  let b = await PUB.fetchFriendshipBanners(c);
  check('배너 null → 빈 목록', b.ok && eq(b.data, []) && c.calls[0].fn === 'get_friendship_banners' && eq(c.calls[0].args, {}));
  c = mockClient(() => ({ error: { message: 'TypeError: Failed to fetch' } }));
  b = await PUB.fetchFriendshipBanners(c);
  check('배너 네트워크 실패는 실패로(빈 목록 위장 금지)', !b.ok && b.error.kind === 'network');
  check('읽기 네트워크 실패는 verifyByRefetch 아님', !b.ok && !b.error.verifyByRefetch);

  // 운영 payload
  const adminPayload = { event: { id: U(999), slug: 'fm2026', version: 3 }, my_role: 'scorer', clubs: [], courts: [], players: [], matches: [], ranking_all: [], club_scores: [], tick: 5 };
  c = okClient(adminPayload);
  let a = await ADM.fetchAdminFriendshipEvent('fm2026', c);
  check('운영 조회 함수 · 인자', c.calls[0].fn === 'get_admin_friendship_event' && eq(c.calls[0].args, { p_slug: 'fm2026' }));
  check('운영 조회 성공(scorer)', a.ok && a.data?.my_role === 'scorer');
  c = okClient({ ...adminPayload, my_role: 'owner' });
  a = await ADM.fetchAdminFriendshipEvent('fm2026', c);
  check('my_role 계약 밖 = invalid_response', !a.ok && a.error.kind === 'invalid_response');
  c = okClient(null);
  a = await ADM.fetchAdminFriendshipEvent('fm2026', c);
  check('운영 null = 없음/권한없음(ok null)', a.ok && a.data === null);

  // 쓰기 — 함수 이름 · 인자 키(SQL signature)
  const W = okClient({ ok: true, version: 9, court: 3, event_id: U(1), club_id: U(2), player_ids: [], matches: 2 });
  await OPS.startFriendshipMatch({ matchId: U(10), courtNo: null, expectedVersion: 4 }, W);
  await OPS.startFriendshipMatch({ matchId: U(10), courtNo: 5, expectedVersion: 4 }, W);
  await OPS.returnFriendshipMatch({ matchId: U(10), expectedVersion: 5 }, W);
  await OPS.completeFriendshipMatch({ matchId: U(10), score1: 6, score2: 4, expectedVersion: 6 }, W);
  await ADM.amendFriendshipScore({ matchId: U(10), score1: 4, score2: 6, reason: '기록 착오', expectedVersion: 7 }, W);
  await ADM.setFriendshipMatchCancelled({ matchId: U(10), cancel: true, expectedVersion: 8 }, W);
  await ADM.createFriendshipEvent({ slug: 'fm2026', title: 'FRIENDSHIP MATCH 2026' }, W);
  await ADM.setFriendshipStaff({ eventId: U(999), userId: U(77), role: null }, W);
  await ADM.upsertFriendshipClub({ eventId: U(999), club: { code: 'MZ', name: 'MINAMZ' } }, W);
  const expect: Array<[string, string[]]> = [
    ['friendship_start_match', ['p_match', 'p_court', 'p_expected_version']],
    ['friendship_start_match', ['p_match', 'p_court', 'p_expected_version']],
    ['friendship_return_match', ['p_match', 'p_expected_version']],
    ['friendship_complete_match', ['p_match', 'p_score1', 'p_score2', 'p_expected_version']],
    ['friendship_amend_score', ['p_match', 'p_score1', 'p_score2', 'p_reason', 'p_expected_version']],
    ['friendship_set_match_cancelled', ['p_match', 'p_cancel', 'p_reason', 'p_expected_version']],
    ['friendship_create_event', ['p_slug', 'p_title']],
    ['friendship_set_staff', ['p_event', 'p_user', 'p_role']],
    ['friendship_upsert_club', ['p_event', 'p_code', 'p_name', 'p_short_name', 'p_color', 'p_logo_url', 'p_sort']],
  ];
  expect.forEach(([fn, keys], i) => {
    check(`쓰기 ${i + 1} 함수 ${fn}`, W.calls[i]?.fn === fn, W.calls[i]?.fn);
    check(`쓰기 ${i + 1} 인자 키`, eq(Object.keys(W.calls[i]?.args ?? {}).sort(), [...keys].sort()), Object.keys(W.calls[i]?.args ?? {}));
  });
  check('시작: 코트 자동 = p_court null', W.calls[0].args.p_court === null && W.calls[1].args.p_court === 5);
  check('시작: expected version 항상 전송', W.calls[0].args.p_expected_version === 4);
  check('취소 사유 미입력 = null(빈 문자열 아님)', W.calls[5].args.p_reason === null);
  check('클럽 선택 항목 미입력 = null(서버 기본값 사용)', W.calls[8].args.p_color === null && W.calls[8].args.p_sort === null);

  // 응답 해석
  let w = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 6, score2: 4, expectedVersion: 1 }, okClient({ ok: true, version: 2 }));
  check('ok=true → data(ok 키 제거)', w.ok && eq(w.data, { version: 2 }));
  w = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 6, score2: 4, expectedVersion: 1 }, okClient({ ok: false, reason: 'stale', version: 7 }));
  check('stale → conflict', !w.ok && w.error.kind === 'conflict');
  check('stale → currentVersion', !w.ok && w.error.currentVersion === 7);
  check('stale → verifyByRefetch(자동 재시도 오인 방지)', !w.ok && w.error.verifyByRefetch === true);
  w = await OPS.startFriendshipMatch({ matchId: U(1), courtNo: 2, expectedVersion: 1 }, okClient({ ok: false, reason: 'court_busy' }));
  check('court_busy → rejected + 한국어', !w.ok && w.error.kind === 'rejected' && /코트/.test(w.error.message));
  w = await OPS.startFriendshipMatch({ matchId: U(1), courtNo: null, expectedVersion: 1 }, okClient({ ok: false, reason: 'no_free_court', group: 'A' }));
  check('no_free_court extra.group 보존', !w.ok && w.error.extra?.group === 'A');
  w = await OPS.startFriendshipMatch({ matchId: U(1), courtNo: null, expectedVersion: 1 }, okClient({ ok: false, reason: 'forbidden' }));
  check('forbidden → forbidden', !w.ok && w.error.kind === 'forbidden');
  w = await OPS.startFriendshipMatch({ matchId: U(1), courtNo: null, expectedVersion: 1 }, okClient({ ok: false, reason: 'not_found' }));
  check('not_found → not_found', !w.ok && w.error.kind === 'not_found');
  w = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 7, score2: 5, expectedVersion: 1 }, okClient({ ok: false, reason: 'win_score_mismatch', win_score: 6 }));
  check('win_score_mismatch 문구에 승리 점수', !w.ok && w.error.message.includes('6점'));
  w = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 1, score2: 1, expectedVersion: 1 }, okClient({ ok: false, reason: 'brand_new_reason' }));
  check('모르는 reason = 실패 + unknownReason', !w.ok && w.error.kind === 'rejected' && w.error.unknownReason === true && w.error.message.includes('brand_new_reason'));
  w = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 1, score2: 0, expectedVersion: 1 }, okClient({ ok: 'yes' }));
  check('ok 가 true/false 아님 = invalid_response + verifyByRefetch', !w.ok && w.error.kind === 'invalid_response' && w.error.verifyByRefetch === true);
  w = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 1, score2: 0, expectedVersion: 1 }, okClient(null));
  check('쓰기 null 응답 = invalid_response + verifyByRefetch', !w.ok && w.error.kind === 'invalid_response' && w.error.verifyByRefetch === true);
  const u = await ADM.updateFriendshipEvent({ eventId: U(999), patch: { status: 'live' }, expectedVersion: 1 },
    okClient({ ok: false, reason: 'invalid_value', detail: 'friendship: 승리 점수 · 동점 규칙이 정해지지 않아 경기를 시작할 수 없습니다' }));
  check('서버 트리거 문구 그대로 표시', !u.ok && u.error.message === '승리 점수 · 동점 규칙이 정해지지 않아 경기를 시작할 수 없습니다');
  const iss = await ADM.upsertFriendshipPlayers({ eventId: U(999), players: [{ name: '김민준', club: 'MZ', stars: 0, group: 'B', member_id: null, active: true }] },
    okClient({ ok: false, reason: 'validation', issues: [{ row: 1, issue: 'duplicate_existing', name: '김민준' }] }));
  check('validation issues 전달', !iss.ok && iss.error.issues?.[0]?.issue === 'duplicate_existing');
  check('issue 문구', MSG.describePlayerIssue({ row: 1, issue: 'duplicate_existing', name: '김민준' }).includes('1번째 줄'));
  check('모르는 issue 코드 안전 문구', MSG.describePlayerIssue({ row: 2, issue: 'zzz' }).includes('zzz'));

  // 전송 오류 분류
  const netW = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 6, score2: 4, expectedVersion: 1 }, mockClient(() => ({ error: { message: 'TypeError: Failed to fetch' } })));
  check('쓰기 네트워크 = network + verifyByRefetch', !netW.ok && netW.error.kind === 'network' && netW.error.verifyByRefetch === true);
  check('쓰기 네트워크 문구 = 반영 여부 확인', !netW.ok && /반영 여부/.test(netW.error.message));
  const thrown = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 6, score2: 4, expectedVersion: 1 }, mockClient(() => Promise.reject(new TypeError('fetch failed')) as Promise<never>));
  check('rpc throw(오프라인) = network + verifyByRefetch', !thrown.ok && thrown.error.kind === 'network' && thrown.error.verifyByRefetch === true);
  const authE = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 6, score2: 4, expectedVersion: 1 }, mockClient(() => ({ error: { code: '42501', message: 'permission denied for function' } })));
  check('42501 = auth', !authE.ok && authE.error.kind === 'auth');
  const jwtE = await PUB.fetchPublicFriendshipEvent('x', mockClient(() => ({ error: { code: 'PGRST301', message: 'JWT expired' } })));
  check('JWT 만료 = auth', !jwtE.ok && jwtE.error.kind === 'auth');
  const srvE = await OPS.completeFriendshipMatch({ matchId: U(1), score1: 6, score2: 4, expectedVersion: 1 }, mockClient(() => ({ error: { code: '23514', message: 'friendship: 이미 경기 중인 선수 포함' } })));
  check('트리거 예외 = server + 서버 문구', !srvE.ok && srvE.error.kind === 'server' && srvE.error.message === '이미 경기 중인 선수 포함');
  check('서버 오류는 verifyByRefetch 아님(반영 안 됨)', !srvE.ok && !srvE.error.verifyByRefetch);

  // reason 목록 ↔ 문구 표 일치
  const reasons: string[] = [...T.FRIENDSHIP_RPC_REASONS];
  check('모든 reason 이 known', reasons.every((r) => MSG.isKnownReason(r)));
  check('reason 별 문구가 코드 원문이 아님', reasons.every((r) => !MSG.errorFromRejection({ ok: false, reason: r }).message.includes('코드:')));
  check('guard 추출 multi-line', MSG.extractServerGuardMessage('ERROR: friendship: 첫 줄\n둘째 줄') === '첫 줄\n둘째 줄');
  check('guard 없음 = null', MSG.extractServerGuardMessage('duplicate key value') === null);
}

// ═════════════════════════════════════════════════════════════════════════
section('B. 대진 붙여넣기 파서');
{
  const kakao = [
    '교류전 운영진 님과 카카오톡 대화',
    '저장한 날짜 : 2026-12-10 21:00:00',
    '--------------- 2026년 12월 10일 목요일 ---------------',
    '[이경기] [오후 9:01] A조 1라운드',
    '[이경기] [오후 9:01] 3. 정은우/이지우 vs 오승민/박서윤 10:00',
    '1. 남궁민수아/서하린 vs 송민혁/윤채원',
    '2) 김민준 이지우 대 안도현 황보예준',
    '3코트 먼저 시작해주세요~',
    '',
    'B조',
    '4 신우진,한유나 : 이현수,노은찬 [대항]',
    '2026. 12. 10. 오후 9:03, 이경기 : 5. 신우진/노은찬 vs 이현수/한유나 [혼합]',
  ].join('\n');
  const p = PARSE.parseDrawPaste(kakao);
  check('경기 줄 5개', p.rows.length === 5, p.rows.length);
  check('입력 순서 보존(줄 번호 오름차순)', p.rows.every((r: any, i: number, a: any[]) => i === 0 || a[i - 1].lineNo < r.lineNo));
  check('쓰인 번호 그대로(정렬 없음 3,1,2,4,5)', eq(p.rows.map((r: any) => r.seq), [3, 1, 2, 4, 5]));
  check('카톡 머리말 제거', p.rows[0].team1[0] === '정은우');
  check('카톡 내보내기 형식 머리말 제거', p.rows[4].team1[0] === '신우진');
  check('카톡 메타 줄 무시', p.ignored.filter((x: any) => x.reason === 'kakao_meta').length === 3, p.ignored);
  check('구역 줄(A조 1라운드) → 그룹 · 라운드', p.rows[0].group === 'A' && p.rows[0].round === 1 && p.rows[0].groupSource === 'section' && p.rows[0].roundSource === 'section');
  check('B조 구역 전환 · 라운드 유지', p.rows[3].group === 'B' && p.rows[3].round === 1);
  check('시간 분리', p.rows[0].timeText === '10:00' && p.rows[0].team2[1] === '박서윤');
  check('"a b 대 c d" 공백 팀', eq([...p.rows[2].team1, ...p.rows[2].team2], ['김민준', '이지우', '안도현', '황보예준']));
  check('콜론 팀 구분 · 쉼표 선수 구분', eq(p.rows[3].team2, ['이현수', '노은찬']));
  check('[대항] → club_battle 힌트', p.rows[3].kindHint === 'club_battle');
  check('[혼합] → mixed 힌트', p.rows[4].kindHint === 'mixed');
  check('해석 불가 줄은 버리지 않고 unparsed', p.unparsed.length === 1 && p.unparsed[0].raw.includes('3코트'));
  check('팀 구성 = 쓰인 그대로(앞 2 = 팀1)', eq(p.rows[1].team1, ['남궁민수아', '서하린']) && eq(p.rows[1].team2, ['송민혁', '윤채원']));

  const noRound = PARSE.parseDrawPaste('1 정은우/이지우 vs 오승민/박서윤');
  check('라운드 표기 없음 → missing_round(추정 금지)', noRound.rows[0].round === null && noRound.rows[0].issues.some((i: any) => i.code === 'missing_round'));
  check('조 표기 없음 → 그룹 null(A 로 추정 금지)', noRound.rows[0].group === null);
  const withDefault = PARSE.parseDrawPaste('1 정은우/이지우 vs 오승민/박서윤', { defaultRound: 2 });
  check('defaultRound 명시 시만 채움', withDefault.rows[0].round === 2 && withDefault.rows[0].roundSource === 'default');

  const bad = PARSE.parseDrawPaste(['AB조', '1라운드', '7 A조 2R 정은우/정은우 vs 오승민/박서윤', 'B조', '8 A 정은우/이지우 vs 오승민/박서윤', '9 정은우/이지우/김민준 vs 오승민/박서윤', '10 정은우 vs 오승민/박서윤', '11 R120 정은우/이지우 vs 오승민/박서윤 [대항] [혼합]'].join('\n'));
  check('잘못된 조 구역 줄 = unparsed', bad.unparsed.some((u: any) => u.raw === 'AB조'));
  const r7 = bad.rows.find((r: any) => r.seq === 7);
  check('한 경기 같은 선수 = duplicate_player_in_match', r7?.issues.some((i: any) => i.code === 'duplicate_player_in_match'));
  check('구역 라운드 ≠ 줄 라운드 = round_conflict', r7?.issues.some((i: any) => i.code === 'round_conflict'));
  const r8 = bad.rows.find((r: any) => r.seq === 8);
  check('구역 조 ≠ 줄 조 = group_conflict', r8?.issues.some((i: any) => i.code === 'group_conflict'), r8?.issues);
  const r9 = bad.rows.find((r: any) => r.seq === 9);
  check('팀 3명 = too_many_players', r9?.issues.some((i: any) => i.code === 'too_many_players'));
  const r10 = bad.rows.find((r: any) => r.seq === 10);
  check('팀 1명 = missing_player', r10?.issues.some((i: any) => i.code === 'missing_player'));
  const r11 = bad.rows.find((r: any) => r.seq === 11);
  check('라운드 범위 밖 = invalid_round', r11?.issues.some((i: any) => i.code === 'invalid_round'), r11);
  check('구분 표시 두 개 = kind_conflict', r11?.issues.some((i: any) => i.code === 'kind_conflict'));

  const dup = PARSE.parseDrawPaste('1라운드\n1 정은우/이지우 vs 오승민/박서윤\n2라운드\n1 남궁민수아/서하린 vs 송민혁/윤채원');
  check('번호 중복 목록', eq(dup.duplicateSeqs, [{ seq: 1, lineNos: [2, 4] }]));
  const partial = PARSE.parseDrawPaste('1라운드\nA조\n1 정은우/이지우 vs 오승민/박서윤\n');
  check('모든 줄 조 있음 → partialGroups false', partial.partialGroups === false);
  const partial2 = PARSE.parseDrawPaste('1라운드\n1 정은우/이지우 vs 오승민/박서윤\n2 A 남궁민수아/서하린 vs 송민혁/윤채원');
  check('일부 줄만 조 → partialGroups true', partial2.partialGroups === true);

  // 표(TSV)
  const tsv = ['라운드\t순번\t조\t팀1-1\t팀1-2\t팀2-1\t팀2-2\t구분', '1\t1\tA\t정은우\t이지우\t오승민\t박서윤\t혼합', '1\t2\tB\t신우진\t노은찬\t이현수\t한유나\t대항', '2\tx\tA\t정은우\t이지우\t오승민\t박서윤\t'].join('\n');
  const t = PARSE.parseDrawPaste(tsv);
  check('표 머리줄 무시', t.ignored.some((x: any) => x.reason === 'table_header'));
  check('표 3행', t.rows.length === 3);
  check('표 열 매핑', t.rows[1].round === 1 && t.rows[1].seq === 2 && t.rows[1].group === 'B' && t.rows[1].kindHint === 'club_battle' && t.rows[1].format === 'table');
  check('표 번호 오류 = invalid_seq', t.rows[2].issues.some((i: any) => i.code === 'invalid_seq'));
  const tsvNoHead = PARSE.parseDrawPaste('A\t2\t5\t정은우\t이지우\t오승민\t박서윤');
  check('머리줄 없는 표: [조][라운드][순번]', tsvNoHead.rows[0].group === 'A' && tsvNoHead.rows[0].round === 2 && tsvNoHead.rows[0].seq === 5);

  // 문자 정리
  const nfd = '정은우'.normalize('NFD');
  const n = PARSE.parseDrawPaste(`1라운드\n1 ${nfd}/이지우 vs 오승민/박서윤​`);
  check('NFD 한글 → NFC', n.rows[0].team1[0] === '정은우');
  check('NBSP · 제로폭 처리', n.rows[0].team2[1] === '박서윤', n.rows[0]);
  const glued = PARSE.parseDrawPaste('1라운드\n12.정은우/이지우 vs 오승민/박서윤');
  check('"12.이름" 붙은 번호 분리', glued.rows[0].seq === 12 && glued.rows[0].team1[0] === '정은우');
}

// ═════════════════════════════════════════════════════════════════════════
section('C. 선수 이름 매칭');
{
  const m = (s: string, ov = {}) => NM.matchPlayerName(s, matchable, ov);
  check('정확 일치', m('정은우').status === 'matched' && m('정은우').playerId === pidOf('정은우'));
  check('공백 · 대소문자 무시 일치', m(' 정 은우 ').status === 'matched');
  check('미등록 = unmatched', m('박서연').status === 'unmatched');
  check('비활성 = inactive(매칭 아님)', m('이현수').status === 'inactive' && m('이현수').playerId === null);
  check('빈 칸 = empty', m('  ').status === 'empty');
  check('성 생략(민수아) = needs_confirm · 자동 확정 금지', m('민수아').status === 'needs_confirm' && m('민수아').playerId === null && m('민수아').candidates[0]?.displayName === '남궁민수아');
  check('장식 표기(정은우★) = needs_confirm', m('정은우★').status === 'needs_confirm' && m('정은우★').playerId === null);
  check('유사 이름(박서윤↔박서연) 자동 연결 안 함', m('박서연').candidates.length === 0 && m('박서연').playerId === null);
  check('UUID 직접 지정', m(pidOf('서하린')).status === 'matched' && m(pidOf('서하린')).source === 'id');
  check('없는 UUID = unmatched', m(U(4242)).status === 'unmatched');
  const ov = { [NM.normalizeName('민수아')]: pidOf('남궁민수아') };
  check('관리자 확정(override) 우선', m('민수아', ov).status === 'matched' && m('민수아', ov).source === 'override');
  check('비활성으로 확정 = inactive', m('수현', { [NM.normalizeName('수현')]: pidOf('이현수') }).status === 'inactive');
  // 정규화 충돌(서버 unique 는 공백 제거 기준 — 화면 보정으로 같은 키가 되는 두 이름) → ambiguous
  const twins = NM.playersFromAdminPayload({
    players: [
      { ...adminPlayers[0], id: U(301), display_name: '김민준', normalized_name: '김민준' },
      { ...adminPlayers[0], id: U(302), display_name: '김민준　', normalized_name: '김민준　' },
    ],
    clubs: adminClubs,
  });
  const amb = NM.matchPlayerName('김민준', twins);
  check('같은 키 2명 = ambiguous(자동 확정 금지)', amb.status === 'ambiguous' && amb.candidates.length === 2 && amb.playerId === null);
  check('동명이인 표시 이름 구분(김민준B) → 김민준 입력은 김민준만', m('김민준').playerId === pidOf('김민준'));
  check('member_id 는 등록 데이터 그대로', matchable.find((p: any) => p.displayName === '정은우').memberId === U(501) && matchable.find((p: any) => p.displayName === '이지우').memberId === null);
}

// ═════════════════════════════════════════════════════════════════════════
section('D. 대진 검증 · 저장 데이터');
{
  const paste = [
    'A조 1라운드',
    '3 정은우/이지우 vs 오승민/박서윤',
    '1 남궁민수아/서하린 vs 송민혁/윤채원',
    'B조',
    '2 신우진/노은찬 vs 김민준B/한유나 [대항]',
  ].join('\n');
  const parsed = PARSE.parseDrawPaste(paste);
  let v = NM.validateDraw(parsed, matchable, { kindMode: 'from_text', seqMode: 'as_written', opsMode: 'split', courtGroups: ['A', 'A', 'B'] });
  check('정상 대진 저장 가능', v.canSave, v.blockers);
  let out = NM.buildDrawPayload(v);
  check('저장 데이터 생성', out.ok);
  check('저장 순서 = 붙여넣은 순서(정렬 없음)', out.ok && eq(out.matches.map((x: any) => x.seq), [3, 1, 2]));
  check('라운드 · 그룹 보존', out.ok && eq(out.matches.map((x: any) => [x.round, x.group]), [[1, 'A'], [1, 'A'], [1, 'B']]));
  check('팀 구성 보존(id)', out.ok && eq(out.matches[0].team1, [pidOf('정은우'), pidOf('이지우')]) && eq(out.matches[0].team2, [pidOf('오승민'), pidOf('박서윤')]));
  check('kind 명시(from_text)', out.ok && eq(out.matches.map((x: any) => x.kind), ['mixed', 'mixed', 'club_battle']));
  check('kind 항상 명시(서버 기본값 의존 금지)', out.ok && out.matches.every((x: any) => x.kind === 'mixed' || x.kind === 'club_battle'));

  v = NM.validateDraw(parsed, matchable, { kindMode: 'from_clubs', seqMode: 'as_written' });
  check('from_clubs: 표시 대항 · 실제 혼합 팀 = kind_conflict 차단', !v.canSave && v.blockers.some((b: any) => b.code === 'kind_conflict'), v.blockers);
  const battle = PARSE.parseDrawPaste('1라운드\n1 정은우/남궁민수아 vs 이지우/박서윤');
  v = NM.validateDraw(battle, matchable, { kindMode: 'from_clubs', seqMode: 'as_written' });
  out = NM.buildDrawPayload(v);
  check('from_clubs: 같은 클럽 2:2 = club_battle', out.ok && out.matches[0].kind === 'club_battle');
  v = NM.validateDraw(battle, matchable, { kindMode: 'all_mixed', seqMode: 'as_written' });
  check('all_mixed', NM.buildDrawPayload(v).matches[0].kind === 'mixed');

  // 오류 차단
  const errPaste = [
    '1라운드',
    'A조',
    '1 정은우/박서연 vs 오승민/박서윤',        // 미등록
    '2 남궁민수아/이현수 vs 송민혁/윤채원',      // 비활성(+그룹 B)
    '3 민수아/서하린 vs 안도현/황보예준',        // 성 생략 → 확인 필요
    '4 정은우/이지우 vs 오승민/한유나',          // 한유나 B조 → 그룹 불일치
    '5 정은우/이지우 vs 오승민/박서윤',
  ].join('\n');
  const ep = PARSE.parseDrawPaste(errPaste);
  v = NM.validateDraw(ep, matchable, { kindMode: 'all_mixed', seqMode: 'as_written' });
  const codes = v.blockers.map((b: any) => b.code);
  check('미등록 → unresolved_player 차단', codes.includes('unresolved_player'));
  check('비활성 → inactive_player 차단', codes.includes('inactive_player'));
  check('그룹 불일치 → player_group_mismatch 차단', codes.includes('player_group_mismatch'));
  check('차단 시 저장 데이터 미생성', !v.canSave && NM.buildDrawPayload(v).ok === false);
  check('같은 라운드 두 번 출전 = 경고(차단 아님)', v.warnings.some((w: any) => w.code === 'player_twice_in_round'));
  check('이름 확인 목록(중복 이름 1회)', v.names.filter((n: any) => n.input === '정은우').length === 1);

  const dupId = PARSE.parseDrawPaste('1라운드\n1 정은우/이지우 vs 정 은우/박서윤');
  v = NM.validateDraw(dupId, matchable, { kindMode: 'all_mixed', seqMode: 'as_written' });
  check('표기 달라도 같은 선수 = 차단', !v.canSave && (v.blockers.some((b: any) => b.code === 'duplicate_player_id') || v.blockers.some((b: any) => b.code === 'duplicate_player_in_match')));

  // 번호 방식
  const resetSeq = PARSE.parseDrawPaste('1라운드\n1 정은우/이지우 vs 오승민/박서윤\n2라운드\n1 남궁민수아/서하린 vs 송민혁/윤채원\n2라운드\n정은우/서하린 vs 오승민/윤채원');
  v = NM.validateDraw(resetSeq, matchable, { kindMode: 'all_mixed', seqMode: 'as_written' });
  check('as_written: 번호 중복 차단', v.blockers.some((b: any) => b.code === 'duplicate_seq'));
  check('as_written: 번호 없는 줄 차단', v.blockers.some((b: any) => b.code === 'missing_seq'));
  v = NM.validateDraw(resetSeq, matchable, { kindMode: 'all_mixed', seqMode: 'line_order' });
  out = NM.buildDrawPayload(v);
  check('line_order: 줄 순서 1..n 으로 저장(순서 유지)', out.ok && eq(out.matches.map((x: any) => x.seq), [1, 2, 3]) && eq(out.matches.map((x: any) => x.round), [1, 2, 2]));

  // 운영 모드 경고
  const unifiedPaste = PARSE.parseDrawPaste('1라운드\n1 정은우/이지우 vs 오승민/박서윤');
  v = NM.validateDraw(unifiedPaste, matchable, { kindMode: 'all_mixed', seqMode: 'as_written', opsMode: 'unified' });
  check('통합 운영: 그룹 없는 경기 경고 없음 · 저장 가능', v.canSave && v.warnings.length === 0);
  out = NM.buildDrawPayload(v);
  check('통합 운영: group null 저장', out.ok && out.matches[0].group === null);
  v = NM.validateDraw(unifiedPaste, matchable, { kindMode: 'all_mixed', seqMode: 'as_written', opsMode: 'split' });
  check('split: 그룹 없는 경기 경고', v.warnings.some((w: any) => w.code === 'split_match_without_group'));
  const cGroup = PARSE.parseDrawPaste('1라운드\nC조\n1 정은우/이지우 vs 오승민/박서윤');
  v = NM.validateDraw(cGroup, matchable, { kindMode: 'all_mixed', seqMode: 'as_written', opsMode: 'split', courtGroups: ['A', 'B'] });
  check('코트 없는 그룹 경고', v.warnings.some((w: any) => w.code === 'group_not_in_courts'));
  v = NM.validateDraw(PARSE.parseDrawPaste(''), matchable, { kindMode: 'all_mixed', seqMode: 'as_written' });
  check('빈 붙여넣기 = no_rows 차단', !v.canSave && v.blockers.some((b: any) => b.code === 'no_rows'));
  const unp = PARSE.parseDrawPaste('1라운드\n1 정은우/이지우 vs 오승민/박서윤\n먼저 시작해주세요');
  v = NM.validateDraw(unp, matchable, { kindMode: 'all_mixed', seqMode: 'as_written' });
  check('해석 불가 줄 있으면 저장 불가', !v.canSave && v.blockers.some((b: any) => b.code === 'unparsed_lines'));

  // 저장 RPC 인자
  const goodParsed = PARSE.parseDrawPaste('1라운드\n1 정은우/이지우 vs 오승민/박서윤');
  const good = NM.buildDrawPayload(NM.validateDraw(goodParsed, matchable, { kindMode: 'all_mixed', seqMode: 'as_written' }));
  const c = okClient({ ok: true, matches: 1 });
  await ADM.replaceFriendshipDraw({ eventId: U(999), matches: good.matches }, c);
  check('replace_draw 인자', c.calls[0].fn === 'friendship_replace_draw' && eq(Object.keys(c.calls[0].args).sort(), ['p_event', 'p_matches']));
  check('replace_draw 행 키 · group null → ""(서버 nullif)', eq(c.calls[0].args.p_matches, [{ round: 1, seq: 1, group: '', kind: 'mixed', team1: [pidOf('정은우'), pidOf('이지우')], team2: [pidOf('오승민'), pidOf('박서윤')] }]));
}

// ═════════════════════════════════════════════════════════════════════════
section('E. 순위 · 클럽 스코어');
{
  const row = (id: number, name: string, club: string, g: string | null, w: number, diff: number, rank: number) => ({
    player_id: U(id), display_name: name, club, star_level: 0, group_label: g, games: 3, wins: w, losses: 3 - w, points_for: 10 + diff, points_against: 10, diff, rank,
  });
  // 서버가 준 순서(일부러 '가나다'와 다르게 — 재정렬 여부 확인)
  const all = [row(1, '하', 'TY', 'A', 3, 5, 1), row(2, '가', 'MZ', 'B', 2, 9, 2), row(3, '나', 'TY', 'A', 2, 1, 3)];
  const groups = { A: [row(1, '하', 'TY', 'A', 3, 5, 1), row(3, '나', 'TY', 'A', 2, 1, 2)], B: [row(2, '가', 'MZ', 'B', 2, 9, 1)] };
  const pub = { event: { slug: 's', title: 't', status: 'live', club_score_public: false, club_score_configured: true }, clubs: [], courts: [], players: [], matches: [], ranking: { all, groups } };
  const sel = RK.selectPublicRanking(pub, 'ALL');
  check('전체 순위 = 서버 순서 그대로', sel.status === 'ok' && eq(sel.rows.map((r: any) => r.name), ['하', '가', '나']));
  check('rank 값 그대로', eq(sel.rows.map((r: any) => r.rank), [1, 2, 3]));
  const ga = RK.selectPublicRanking(pub, 'A');
  check('그룹 순위 = 서버 그룹 결과(rank 재부여 없음)', ga.status === 'ok' && eq(ga.rows.map((r: any) => [r.name, r.rank]), [['하', 1], ['나', 2]]));
  check('없는 그룹 = group_missing(빈 순위 위장 금지)', RK.selectPublicRanking(pub, 'C').status === 'group_missing');
  check('순위 범위 탭', eq(RK.availableRankingScopes(pub), ['ALL', 'A', 'B']));
  check('그룹 없는 행사 = ALL 만', eq(RK.availableRankingScopes({ ...pub, ranking: { all, groups: {} } }), ['ALL']));
  const adm = { event: { club_score_rule: null, club_score_public: false }, ranking_all: all.map(({ club, ...r }) => ({ ...r, club_code: club })), club_scores: [] };
  check('운영 순위 club_code → club', RK.selectAdminRanking(adm, 'ALL').rows[1].club === 'MZ');
  check('운영 그룹 순위 = unavailable(재계산 금지)', RK.selectAdminRanking(adm, 'A').status === 'unavailable');
  check('QA 검증: 정상 순서 위반 0', RK.verifyServerRankingOrder(RK.selectPublicRanking({ ...pub, ranking: { all: [row(1, '가', 'TY', null, 3, 1, 1), row(2, '나', 'TY', null, 3, 1, 2), row(3, '다', 'MZ', null, 1, 9, 3)], groups: {} } }, 'ALL').rows).length === 0);
  check('QA 검증: 위반 탐지', RK.verifyServerRankingOrder(RK.selectPublicRanking({ ...pub, ranking: { all: [row(1, '나', 'TY', null, 3, 1, 1), row(2, '가', 'TY', null, 3, 1, 2)], groups: {} } }, 'ALL').rows).length === 1);
  check('COLLATE "C" 비교(한글 음절 = 가나다)', RK.compareCollateC('가', '나') < 0 && RK.compareCollateC('Z', '가') < 0 && RK.compareCollateC('a', 'Z') > 0);
  // 클럽 스코어
  const hidden = RK.publicClubScoreView(pub);
  check('공개 payload 에 club_scores 없음 = hidden', hidden.visibility === 'hidden' && !('rows' in hidden));
  check('hidden 은 점수 · 차이 정보 없음', !JSON.stringify(hidden).match(/games|matches|club_code/));
  const shown = RK.publicClubScoreView({ ...pub, club_scores: [{ club_code: 'TY', club_name: 'TEYEON', games: 41, matches: 10 }] });
  check('club_scores 있음 = shown(서버 값 그대로)', shown.visibility === 'shown' && shown.rows[0].games === 41);
  const av = RK.adminClubScoreView({ ...adm, event: { club_score_rule: null, club_score_public: true }, club_scores: [] });
  check('운영: 산식 미정이면 공개 스위치 켜져도 publicShown false', av.visibility === 'admin' && av.publicShown === false && av.configured === false);
}

// ═════════════════════════════════════════════════════════════════════════
section('F. 전광판 scope/layout · 코트');
{
  const p0 = DP.parseDisplayParams('');
  check('기본 ALL · FULL · 경고 없음', p0.scope === 'ALL' && p0.layout === 'FULL' && p0.warnings.length === 0);
  check('?scope=a&layout=courts (소문자)', eq(DP.parseDisplayParams('?scope=a&layout=courts'), { scope: 'A', layout: 'COURTS', warnings: [] }));
  check('URLSearchParams', DP.parseDisplayParams(new URLSearchParams('scope=B')).scope === 'B');
  check('Next searchParams 객체 · 배열', DP.parseDisplayParams({ scope: ['B', 'A'], layout: 'FULL' }).scope === 'B');
  const bad = DP.parseDisplayParams('scope=C&layout=GRID');
  check('잘못된 값 = 기본값 + 경고 2', bad.scope === 'ALL' && bad.layout === 'FULL' && bad.warnings.length === 2);
  const rk = DP.parseDisplayParams('layout=RANKING');
  check('RANKING = 순위 전용 레이아웃(F6 지원 · 경고 없음)', rk.layout === 'RANKING' && rk.warnings.length === 0);
  check('null 소스', DP.parseDisplayParams(null).scope === 'ALL');
  check('displayQuery', DP.displayQuery(DP.DISPLAY_PRESETS.splitA) === '?scope=A&layout=FULL' && DP.displayQuery(DP.DISPLAY_PRESETS.unifiedSub) === '?scope=ALL&layout=COURTS');
  check('preset 왕복', eq(DP.parseDisplayParams(DP.displayQuery(DP.DISPLAY_PRESETS.splitB)), { scope: 'B', layout: 'FULL', warnings: [] }));

  // 코트 배치 = 승인 디자인(D2 DisplayC)
  const g = DP.courtGridRows;
  check('0코트', eq(g([]), []));
  check('3코트 = 한 줄', eq(g([1, 2, 3]), [[1, 2, 3]]));
  check('4코트 = 2+2', eq(g([1, 2, 3, 4]), [[1, 2], [3, 4]]));
  check('5코트 = 위 3 + 아래 2', eq(g([1, 2, 3, 4, 5]), [[1, 2, 3], [4, 5]]));
  check('6코트 = 3+3', eq(g([6, 5, 4, 3, 2, 1]), [[1, 2, 3], [4, 5, 6]]));
  check('실제 코트 번호 유지(2·5·7)', eq(g([7, 2, 5]), [[2, 5, 7]]));
  check('중복 번호 제거', eq(g([4, 4, 5, 6]), [[4, 5, 6]]));
  check('8코트 = 4+4', eq(g([1, 2, 3, 4, 5, 6, 7, 8]), [[1, 2, 3, 4], [5, 6, 7, 8]]));
  check('9코트 마지막 줄 null 채움', eq(g([1, 2, 3, 4, 5, 6, 7, 8, 9]).at(-1), [9, null, null, null]));

  // 전광판 view
  const M = (id: number, group: string | null, status: string, court: number | null) => ({ id: U(id), round: 1, seq: id, group, kind: 'mixed', status, court, team1: [U(1), U(2)], team2: [U(3), U(4)], score1: null, score2: null, started_at: null, completed_at: null });
  const split = {
    event: { slug: 's', title: 't', status: 'live', ops_mode: 'split' },
    clubs: [], players: [{ id: U(1), name: '가', club: 'TY', stars: 0, group: 'A' }],
    courts: [{ court_no: 2, group_label: 'A' }, { court_no: 5, group_label: 'A' }, { court_no: 7, group_label: 'B' }],
    matches: [M(1, 'A', 'playing', 5), M(2, 'B', 'playing', 7), M(3, 'A', 'waiting', null), M(4, 'B', 'waiting', null)],
    ranking: { all: [], groups: {} },
  };
  const va = DP.resolveDisplayView(split, 'A');
  check('split A: A조 코트만(실제 번호 2·5)', eq(va.courts.map((c: any) => c.courtNo), [2, 5]));
  check('split A: 코트 5 경기 중 · 2 빈 코트', va.courts[1].state === 'playing' && va.courts[0].state === 'empty');
  check('split A: 대기 = A조만', eq(va.waiting.map((m: any) => m.seq), [3]));
  check('split A: 그룹 상태 ok', va.scopeStatus === 'ok');
  const vall = DP.resolveDisplayView(split, 'ALL');
  check('ALL: 전체 코트 · 대기 순서 그대로', eq(vall.courts.map((c: any) => c.courtNo), [2, 5, 7]) && eq(vall.waiting.map((m: any) => m.seq), [3, 4]));
  check('ALL: grid 3코트 한 줄', eq(vall.grid, [[2, 5, 7]]));
  const vc = DP.resolveDisplayView(split, 'B' as any);
  check('split B: 코트 7만', eq(vc.courts.map((c: any) => c.courtNo), [7]));
  const unified = { ...split, event: { ...split.event, ops_mode: 'unified' }, courts: [{ court_no: 1, group_label: null }, { court_no: 2, group_label: null }], players: [], matches: [M(1, null, 'playing', 2)] };
  const vu = DP.resolveDisplayView(unified, 'A');
  check('그룹 없는 행사에 scope=A = no_groups_event(조용히 ALL 대체 금지)', vu.scopeStatus === 'no_groups_event');
  const vm = DP.resolveDisplayView({ ...split }, 'B' as any);
  check('있는 그룹 ok', vm.scopeStatus === 'ok');
  const noC = DP.resolveDisplayView({ ...split, courts: [] }, 'ALL');
  check('코트 0 = no_courts', noC.courtsStatus === 'no_courts' && eq(noC.grid, []));
  // unified 모드 + 그룹 코트가 섞인 경우: scope=A 이면 그룹 없는 코트 포함
  const mixedU = { ...split, event: { ...split.event, ops_mode: 'unified' }, courts: [{ court_no: 1, group_label: null }, { court_no: 3, group_label: 'B' }], matches: [M(9, 'B', 'playing', 1)] };
  const vmu = DP.resolveDisplayView(mixedU, 'A');
  check('unified scope=A: 다른 그룹 경기 코트 = other_group', vmu.courts.find((c: any) => c.courtNo === 1)?.state === 'other_group');
}

// ═════════════════════════════════════════════════════════════════════════
section('G. 점수 사전 확인');
{
  const R = (w: number | null, t: string | null) => ({ winScore: w, tiePolicy: t });
  check('정상 6:4', OPS.precheckScore(6, 4, R(6, 'reject')).ok);
  check('규칙 미정 = rules_not_set(추정 금지)', OPS.precheckScore(6, 4, R(null, 'reject')).reason === 'rules_not_set' && OPS.precheckScore(6, 4, R(6, null)).reason === 'rules_not_set');
  check('동점 불가', OPS.precheckScore(5, 5, R(6, 'reject')).reason === 'tie_not_allowed');
  check('동점 허용(exclude)', OPS.precheckScore(5, 5, R(6, 'exclude')).ok);
  check('승리 점수 불일치 + 값', OPS.precheckScore(7, 5, R(6, 'reject')).reason === 'win_score_mismatch' && OPS.precheckScore(7, 5, R(6, 'reject')).winScore === 6);
  check('범위 밖 · 소수 · 문자열 = invalid_score', ['-1', -1, 100, 6.5, NaN, null].every((x) => OPS.precheckScore(x, 4, R(6, 'reject')).reason === 'invalid_score'));
  check('invalid_score 가 rules_not_set 보다 먼저(서버 순서)', OPS.precheckScore(-1, 4, R(null, null)).reason === 'invalid_score');
}

// ═════════════════════════════════════════════════════════════════════════
section('H. upsert 필수 필드 보존 · 설정 patch');
{
  const c = okClient({ ok: true, player_ids: [U(1)] });
  await ADM.upsertFriendshipPlayers({ eventId: U(999), players: [
    { id: U(1), name: '정은우', club: 'TY', stars: 2, group: 'A', member_id: U(501), active: true },
    { name: '박서윤', club: 'MZ', stars: 0, group: null, member_id: null, active: false },
  ] }, c);
  const rows = c.calls[0].args.p_players as any[];
  check('선수 upsert 함수 · 인자', c.calls[0].fn === 'friendship_upsert_players' && eq(Object.keys(c.calls[0].args).sort(), ['p_event', 'p_players']));
  check('수정 행: 모든 필드 전송(전체 교체 대비)', eq(Object.keys(rows[0]).sort(), ['active', 'club', 'group', 'id', 'member_id', 'name', 'stars']));
  check('신규 행: id 없음 · 나머지 전부', eq(Object.keys(rows[1]).sort(), ['active', 'club', 'group', 'member_id', 'name', 'stars']));
  check('active=false 그대로(기본 true 로 덮이지 않음)', rows[1].active === false);
  check('stars=0 · member_id=null 명시', rows[1].stars === 0 && rows[1].member_id === null && 'member_id' in rows[1]);
  check('group null → ""(서버 nullif → NULL)', rows[1].group === '' && rows[0].group === 'A');
  const k = okClient({ ok: true });
  await ADM.setFriendshipCourts({ eventId: U(999), courts: [{ court_no: 4, group: 'B', active: true }, { court_no: 7, group: null, active: false }] }, k);
  check('코트 함수 · 행 키 전부', k.calls[0].fn === 'friendship_set_courts' && eq(k.calls[0].args.p_courts, [{ court_no: 4, group: 'B', active: true }, { court_no: 7, group: '', active: false }]));
  check('실제 코트 번호 그대로(4 · 7)', eq((k.calls[0].args.p_courts as any[]).map((r) => r.court_no), [4, 7]));

  const s = ADM.sanitizeEventPatch({ win_score: null, tie_policy: undefined, title: 'X', created_by: 'hack' } as any);
  check('patch: 허용 밖 키 거부', eq(s.rejectedKeys, ['created_by']));
  check('patch: undefined 제외 · null 유지(명시적 미정)', eq(s.patch, { win_score: null, title: 'X' }));
  const e = okClient({ ok: true, version: 2 });
  const bad = await ADM.updateFriendshipEvent({ eventId: U(999), patch: { start_time: '10:00' } as any, expectedVersion: 1 }, e);
  check('허용 밖 키 = 호출 없이 unknown_field', !bad.ok && bad.error.reason === 'unknown_field' && e.calls.length === 0);
  const empty = await ADM.updateFriendshipEvent({ eventId: U(999), patch: {}, expectedVersion: 1 }, e);
  check('빈 patch = 호출 없이 invalid_patch', !empty.ok && empty.error.reason === 'invalid_patch' && e.calls.length === 0);
  await ADM.updateFriendshipEvent({ eventId: U(999), patch: { club_score_public: false, status: 'draw' }, expectedVersion: 3 }, e);
  check('update_event 인자 · version', e.calls[0].fn === 'friendship_update_event' && e.calls[0].args.p_expected_version === 3 && eq(e.calls[0].args.p_patch, { club_score_public: false, status: 'draw' }));
  // F1.1: update_event allowed 배열에 starts_at 추가(add_friendship_f1_1_safety.sql 3-1) — 기대값을 SQL 과 같게 갱신
  check('patch 허용 키 = SQL allowed 배열', eq([...T.FRIENDSHIP_EVENT_PATCH_KEYS], ['title', 'status', 'event_date', 'venue', 'ops_mode', 'win_score', 'tie_policy', 'club_score_rule', 'club_score_public', 'rules_text', 'banner_enabled', 'banner_text', 'banner_starts_at', 'banner_ends_at', 'starts_at']));
}

// ═════════════════════════════════════════════════════════════════════════
section('I. 최신 응답 가드 · Realtime');
{
  const g = CORE.createLatestGuard();
  const t1 = g.begin(); const t2 = g.begin();
  check('나중 요청만 최신', !g.isLatest(t1) && g.isLatest(t2));
  g.invalidate();
  check('invalidate 후 모두 무효', !g.isLatest(t2));
  check('tick 역행 거부', CORE.isSnapshotNotOlder(10, 9) === false);
  check('tick 같거나 큼 허용', CORE.isSnapshotNotOlder(10, 10) && CORE.isSnapshotNotOlder(10, 11));
  check('tick null 은 비교 불가 → 허용', CORE.isSnapshotNotOlder(null, 3) && CORE.isSnapshotNotOlder(3, null));

  const log: any = { filters: [], removed: 0, statusCb: null as any, handler: null as any };
  const rt = {
    channel(name: string) {
      log.name = name;
      const ch: any = { on(_t: string, f: any, cb: any) { log.filters.push(f); log.handler = cb; return ch; }, subscribe(cb: any) { log.statusCb = cb; return ch; } };
      return ch;
    },
    removeChannel() { log.removed += 1; },
  };
  const ticks: any[] = []; const statuses: string[] = [];
  const off = PUB.subscribeFriendshipTicks(rt, { channelKey: 'fm2026', onTick: (s: any) => ticks.push(s), onStatus: (s: string) => statuses.push(s) });
  check('공개 구독 = 테이블 전체(event id 없음)', log.filters[0].table === 'friendship_event_ticks' && !('filter' in log.filters[0]) && log.name === 'friendship-ticks:fm2026');
  log.handler({ new: { event_id: U(999), version: '12' } });
  log.handler({});
  check('version 문자열 → 숫자', ticks[0].version === 12 && ticks[0].eventId === U(999));
  check('빈 신호 안전 처리', ticks[1].version === null && ticks[1].eventId === null);
  log.statusCb('CHANNEL_ERROR');
  check('상태 전달', statuses[0] === 'CHANNEL_ERROR');
  off(); off();
  check('해제 1회만', log.removed === 1);
  PUB.subscribeFriendshipTicks(rt, { eventId: U(999), channelKey: 'admin', onTick: () => {} });
  check('운영 구독 = event_id 필터', log.filters[1].filter === `event_id=eq.${U(999)}`);
}

// ─── 결과 ───────────────────────────────────────────────────────────────────
const total = passed + failures.length;
console.log(`\nFRIENDSHIP F2 verify: ${passed}/${total} PASS`);
if (failures.length) {
  console.log(`FAIL ${failures.length}`);
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
}
