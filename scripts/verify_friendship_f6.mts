/**
 * FRIENDSHIP F6 — 실시간 전광판 규칙 검증(DB 미접속 · 순수 함수 + 소스 검사).
 *
 *   실행: node scripts/verify_friendship_f6.mts
 *
 *   A. URL 계약 — scope ALL|A|B · layout FULL|COURTS|RANKING · 잘못된 값 = 기본값 + 경고 · 그룹 없는 행사 scope=A 안내
 *   B. 화면 종류 — 서버 상태만으로 WELCOME / LIVE / FINAL
 *   C. 경기 타이머 — started_at 기준(누적 아님) · 없음 · 잘못됨 · 미래 시각은 표시 안 함
 *   D. UP NEXT — A 2 + B 2 균형 · 모자라면 채움 · 서버 순서 · scope 별 · 출전 중 선수 표시 · 코트 미지정
 *   E. 순위 — 서버 결과 그대로 · 그룹 · 페이지(10 / 20) · 범위 보정 · TOP 3(동순위 · 경기 0 제외)
 *   F. 코트 배치 — 3 = 2×2 + MATCH CENTER · 4 = 2+2 · 5 = 3+2 · 6 = 3+3 · 1 · 2 · 7 · 8 이상 · COURTS = courtGridRows
 *   G. 선수명 크기 — 보통 이름 한 줄 · 긴 이름만 두 줄 · 말줄임 없음 · 높이 제한 · 두 자리 코트 번호
 *   H. 범위 밖 진행 경기 경고 · 전광판 URL
 *   I. 코드 규칙 — 공개 Provider 재사용(중복 구독 없음) · 참가자 셸 미사용 · 쓰기/관리자 RPC 없음 · KDK 전광판 무변경 · 전역 CSS 무변경
 */
import { register } from 'node:module';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

register('./ts-resolve-hook.mjs', import.meta.url);
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

const load = (p: string): Promise<any> => import(p);
const DP = await load('../lib/friendship/displayParams.ts');
const DM = await load('../lib/friendship/displayModel.ts');

let passed = 0;
const failures: string[] = [];
let section = '';
const S = (n: string) => { section = n; };
const check = (name: string, cond: boolean, info: unknown = '') => {
  if (cond) passed += 1;
  else failures.push(`[${section}] ${name}${info === '' ? '' : `  — ${typeof info === 'string' ? info : JSON.stringify(info)}`.slice(0, 400)}`);
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const P = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const src = (p: string) => fs.readFileSync(p, 'utf8');
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

let mid = 0;
const M = (o: Record<string, any> = {}) => {
  mid += 1;
  const b = mid * 4;
  return { id: `m${mid}`, round: 1, seq: mid, group: null, kind: 'mixed', status: 'waiting', court: null, team1: [P(b), P(b + 1)], team2: [P(b + 2), P(b + 3)], score1: null, score2: null, started_at: null, completed_at: null, ...o };
};
const R = (n: number, rank: number, o: Record<string, any> = {}) => ({ player_id: P(n), display_name: `선수${n}`, club: 'TEYEON', star_level: 0, group_label: null, games: 1, wins: 1, losses: 0, points_for: 6, points_against: 2, diff: 4, rank, ...o });

// ═══ A ═══
S('A. URL 계약');
{
  check('기본 = ALL · FULL', eq(DP.parseDisplayParams(''), { scope: 'ALL', layout: 'FULL', warnings: [] }));
  check('RANKING 정식 지원(경고 없음)', eq(DP.parseDisplayParams('?scope=b&layout=ranking'), { scope: 'B', layout: 'RANKING', warnings: [] }));
  const bad = DP.parseDisplayParams('scope=Z&layout=XYZ');
  check('잘못된 값 → ALL · FULL + 경고 2개', bad.scope === 'ALL' && bad.layout === 'FULL' && bad.warnings.length === 2);
  check('프리셋 RANKING 추가 · 기존 프리셋 유지', DP.displayQuery(DP.DISPLAY_PRESETS.ranking) === '?scope=ALL&layout=RANKING' && DP.displayQuery(DP.DISPLAY_PRESETS.splitA) === '?scope=A&layout=FULL');
  const uni = { event: { ops_mode: 'unified' }, courts: [{ court_no: 2, group_label: null }], players: [], matches: [] };
  check('그룹 없는 행사 scope=A → no_groups_event(조용히 ALL 로 바꾸지 않음)', DP.resolveDisplayView(uni, 'A').scopeStatus === 'no_groups_event');
  const onlyA = { event: { ops_mode: 'split' }, courts: [{ court_no: 1, group_label: 'A' }], players: [], matches: [] };
  check('없는 그룹 scope=B → group_missing', DP.resolveDisplayView(onlyA, 'B').scopeStatus === 'group_missing');
}

// ═══ B ═══
S('B. 화면 종류');
{
  check('roster · draw → WELCOME', DM.displayScreen('roster') === 'welcome' && DM.displayScreen('draw') === 'welcome');
  check('live → LIVE', DM.displayScreen('live') === 'live');
  check('finished · archived → FINAL', DM.displayScreen('finished') === 'final' && DM.displayScreen('archived') === 'final');
  check('모르는 값 → WELCOME(진행 중처럼 보이지 않음)', DM.displayScreen('weird') === 'welcome');
}

// ═══ C ═══
S('C. 경기 타이머');
{
  const now = Date.parse('2026-12-13T01:00:00Z');
  check('없음 · 잘못된 값 → 표시 안 함', DM.formatElapsedClock(null, now) === '' && DM.formatElapsedClock('x', now) === '');
  check('1분 넘게 미래(기기 시계 차이) → 표시 안 함', DM.formatElapsedClock('2026-12-13T01:02:00Z', now) === '');
  check('조금 미래(≤60초) → 00:00', DM.formatElapsedClock('2026-12-13T01:00:30Z', now) === '00:00');
  check('MM:SS', DM.formatElapsedClock('2026-12-13T00:58:55Z', now) === '01:05');
  check('60분 이상 H:MM:SS', DM.formatElapsedClock('2026-12-12T23:58:20Z', now) === '1:01:40');
  check('누적이 아니라 매번 시각 차이(같은 입력 = 같은 출력)', DM.formatElapsedClock('2026-12-13T00:30:00Z', now + 1000) === '30:01');
}

// ═══ D ═══
S('D. UP NEXT');
{
  mid = 0;
  const a1 = M({ group: 'A' }); const a2 = M({ group: 'A' }); const a3 = M({ group: 'A' });
  const b1 = M({ group: 'B' }); const b2 = M({ group: 'B' }); const b3 = M({ group: 'B' });
  const waiting = [a1, a2, a3, b1, b2, b3];
  const up = DM.displayUpNext(waiting, waiting, 'ALL', 4);
  check('ALL + A/B → A 2 + B 2 · 서버 순서', eq(up.map((x: any) => x.match.id), [a1.id, a2.id, b1.id, b2.id]));
  check('order = 전체 대기열 순번', eq(up.map((x: any) => x.order), [1, 2, 4, 5]));
  const fewB = [a1, a2, a3, b1];
  check('B 가 모자라면 A 로 채움(순서 유지)', eq(DM.displayUpNext(fewB, fewB, 'ALL', 4).map((x: any) => x.match.id), [a1.id, a2.id, a3.id, b1.id]));
  check('scope A → 넘겨준 A 대기 경기 앞에서부터', eq(DM.displayUpNext([a1, a2, a3], waiting, 'A', 2).map((x: any) => x.match.id), [a1.id, a2.id]));
  mid = 100;
  const u = [M(), M(), M(), M(), M()];
  check('그룹 없는 행사 → 서버 순서 앞 4개', eq(DM.displayUpNext(u, u, 'ALL', 4).map((x: any) => x.match.seq), [101, 102, 103, 104]));
  const playing = M({ status: 'playing', court: 3, team1: [u[0].team1[0], P(999)], team2: [P(998), P(997)] });
  const items = DM.displayUpNext(u, [...u, playing], 'ALL', 4);
  check('출전 중 선수가 있는 대기 경기 = busy(순서는 그대로)', items[0].busy === true && items.slice(1).every((x: any) => x.busy === false) && items[0].match.id === u[0].id);
  check('대기 경기에 코트를 정하지 않음', items.every((x: any) => x.match.court === null));
  check('빈 대기열 → 빈 목록', DM.displayUpNext([], [], 'ALL', 4).length === 0);
}

// ═══ E ═══
S('E. 순위');
{
  const p = { ranking: { all: [R(1, 1), R(2, 2), R(3, 3)], groups: { A: [R(1, 1, { group_label: 'A' })], B: [R(2, 1, { group_label: 'B' })] } } };
  check('scope ALL → ranking.all 그대로(같은 배열)', DM.displayRankingRows(p, 'ALL') === p.ranking.all);
  check('scope A → ranking.groups.A 그대로', DM.displayRankingRows(p, 'A') === p.ranking.groups.A);
  check('없는 그룹 → 빈 목록', DM.displayRankingRows({ ranking: { all: [], groups: {} } }, 'B').length === 0);
  check('완료 경기 없으면 집계 전', !DM.rankingHasResults([R(1, 1, { games: 0, wins: 0 })]) && DM.rankingHasResults([R(1, 1)]));
  check('페이지 수(37명 · 10명씩 = 4 · 20명씩 = 2 · 0명 = 1)', DM.pageCount(37, 10) === 4 && DM.pageCount(37, 20) === 2 && DM.pageCount(0, 10) === 1);
  check('범위 보정(데이터가 줄면 마지막 페이지)', DM.clampPage(5, 2) === 1 && DM.clampPage(-1, 3) === 0 && DM.clampPage(1, 1) === 0);
  const rows = Array.from({ length: 23 }, (_, i) => i);
  check('페이지 조각(3페이지 = 20~22)', eq(DM.pageSlice(rows, 10, 2), [20, 21, 22]) && eq(DM.pageSlice(rows, 10, 9), [20, 21, 22]));
  const tie = [R(1, 1), R(2, 1), R(3, 3), R(4, 4), R(5, 5, { games: 0 })];
  const pod = DM.podiumSlots(tie);
  check('TOP 3 = 서버 rank 값 · 표시 순서 2 · 1 · 3 · 동순위 여러 명 · 빈 칸 허용', eq(pod.map((s: any) => s.rank), [2, 1, 3]) && pod[1].rows.length === 2 && pod[0].rows.length === 0 && pod[2].rows.length === 1);
  check('경기 0 선수는 시상대에 올리지 않음', DM.podiumSlots([R(1, 1, { games: 0 })]).every((s: any) => s.rows.length === 0));
  check('정렬 함수 없음(재정렬 금지)', !/\.sort\(/.test(code(src('lib/friendship/displayModel.ts')).split('export function displayRankingRows')[1].split('export const pageCount')[0]));
}

// ═══ F ═══
S('F. 코트 배치');
{
  check('FULL 6 = 3+3', eq(DM.fullGridRows([1, 3, 5, 7, 8, 11]), [[1, 3, 5], [7, 8, 11]]));
  check('FULL 5 = 3+2(F2 courtGridRows 계약)', eq(DM.fullGridRows([2, 4, 6, 9, 10]), [[2, 4, 6], [9, 10]]));
  check('FULL 4 = 2+2', eq(DM.fullGridRows([1, 2, 3, 4]), [[1, 2], [3, 4]]));
  check('FULL 3 = 2×2 + MATCH CENTER(KDK 3코트 배치)', eq(DM.fullGridRows([7, 8, 11]), [[7, 8], [11, 'center']]));
  check('FULL 1 = 코트 + MATCH CENTER', eq(DM.fullGridRows([9]), [[9, 'center']]));
  check('FULL 2 = 한 줄', eq(DM.fullGridRows([4, 2]), [[2, 4]]));
  check('FULL 7 = 4+3 · 8 = 4+4 · 9 = 4+4+1(빈 칸 채움) — 코트를 숨기지 않음', eq(DM.fullGridRows([1, 2, 3, 4, 5, 6, 7]).map((r: any) => r.length), [4, 3]) && eq(DM.fullGridRows([1, 2, 3, 4, 5, 6, 7, 8]).map((r: any) => r.length), [4, 4]) && DM.fullGridRows([1, 2, 3, 4, 5, 6, 7, 8, 9]).flat().filter((x: any) => typeof x === 'number').length === 9);
  check('COURTS 3 = 한 줄(courtGridRows)', eq(DM.courtsGridRows([1, 3, 5]), [[1, 3, 5]]));
  check('중복 번호 정리 · 실제 번호 유지(비연속)', eq(DM.fullGridRows([12, 2, 2, 6, 4]), [[2, 4], [6, 12]]));
  const cs = DM.cellSize({ w: 1364, h: 732 }, [[1, 2, 3], [4, 5]], 16);
  check('카드 크기: 같은 줄 같은 폭 · 줄마다 열 수 반영', Math.round(cs[0].w) === 444 && Math.round(cs[1].w) === 674 && cs[0].h === cs[1].h && Math.round(cs[0].h) === 358);
}

// ═══ G ═══
S('G. 선수명 크기');
{
  const f1 = DM.fitNames([{ name: '임민준', stars: 0 }, { name: '오예린', stars: 2 }, { name: '한서연', stars: 1 }, { name: '김도', stars: 0 }], 150, 62, 22);
  check('보통 이름 4명 → 모두 한 줄 · 같은 크기', f1.every((x: any) => !x.wrap) && new Set(f1.map((x: any) => x.px)).size === 1 && f1[0].px >= 30, f1);
  const f2 = DM.fitNames([{ name: '임민준9', stars: 0 }, { name: '한서연10', stars: 1 }, { name: '오예린11', stars: 2 }, { name: '서지호12', stars: 0 }], 150, 62, 22);
  check('숫자 붙은 이름도 쪼개지 않음(한 줄)', f2.every((x: any) => !x.wrap), f2);
  const f3 = DM.fitNames([{ name: '남궁민수아라비안나이트', stars: 0 }, { name: '정하린', stars: 1 }, { name: '김민', stars: 0 }, { name: '이수', stars: 0 }], 150, 62, 22);
  check('아주 긴 이름만 두 줄 · 나머지는 크게 한 줄', f3[0].wrap && !f3[1].wrap && f3[1].px >= 28, f3);
  const f4 = DM.fitNames([{ name: '가나다라마바사아자차카타파하', stars: 2 }], 60, 62, 22);
  check('한 줄로 최소 크기도 안 되면 두 줄(말줄임 없음)', f4[0].wrap === true, f4);
  check('크기 상한 지킴', DM.fitNames([{ name: '김', stars: 0 }], 900, 62, 22)[0].px === 62);
  const items = [{ name: '가나다라마바사아자', stars: 2 }, { name: '가나다라마바사아자', stars: 2 }, { name: '가', stars: 0 }, { name: '나', stars: 0 }];
  const t = DM.fitTeamNames(items, 120, 60, 22, 100, 6);
  const teamH = (xs: any[]) => xs.reduce((a: number, x: any) => a + (x.wrap ? 2 : 1) * x.px * 1.1, 0);
  check('높이 제한: 두 줄 이름이 있어도 팀 칸 높이 안', teamH(t.slice(0, 2)) + 6 <= 100 && teamH(t.slice(2)) + 6 <= 100, t);
  check('두 자리 코트 번호가 plate 폭 안(11 · 12)', DM.courtNumberPx(11, 60, 76) * 2 * 0.56 <= 60 - 12 + 1 /* F8: 숫자 글꼴 Barlow Condensed 폭 기준 */ && DM.courtNumberPx(1, 60, 76) > DM.courtNumberPx(11, 60, 76));
  check('글자 폭 추정(한글 1 · 숫자 0.58 · 공백 0.3)', Math.abs(DM.textEm('가1 ') - 1.88) < 1e-9);
}

// ═══ H ═══
S('H. 범위 밖 진행 · URL');
{
  mid = 200;
  const ms = [M({ status: 'playing', court: 1, group: 'A' }), M({ status: 'playing', court: 13, group: 'A' }), M({ status: 'playing', court: 7, group: 'B' }), M({ status: 'playing', court: null, group: 'A' })];
  check('활성 코트 밖 · 코트 없는 진행 경기만 경고(숨기지 않음)', eq(DM.playingOutsideCourts(ms, [1, 3, 5, 7], 'ALL').map((m: any) => m.seq), [202, 204]));
  check('scope A → A 경기만 대상', eq(DM.playingOutsideCourts(ms, [1, 3, 5], 'A').map((m: any) => m.seq), [202, 204]) && DM.playingOutsideCourts(ms, [1, 3, 5], 'B').length === 1);
  check('전광판 URL(slug 인코딩)', DM.displayPath('교류 전', { scope: 'A', layout: 'FULL' }) === '/tournaments/friendship/%EA%B5%90%EB%A5%98%20%EC%A0%84/display?scope=A&layout=FULL');
}

// ═══ I ═══
S('I. 코드 규칙');
{
  const page = src('app/tournaments/friendship/[slug]/display/page.tsx');
  const fd = src('components/friendship/display/FriendshipDisplay.tsx');
  const parts = src('components/friendship/display/displayParts.tsx');
  const admin = src('components/friendship/admin/DisplaySettingsView.tsx');
  check('전광판 = 레이아웃 공개 Provider 재사용(usePublicEvent) · 따로 구독하지 않음', /usePublicEvent\(\)/.test(fd) && ![page, fd, parts].some((s) => /subscribeFriendshipTicks|FriendshipPublicProvider|createTickSyncController|\.channel\(/.test(code(s))));
  check('참가자 셸(헤더 · 하단 메뉴 PublicPage) 미사용', ![page, fd].some((s) => /PublicPage/.test(code(s))));
  check('Supabase 직접 사용 · 관리자/쓰기 RPC 없음', ![page, fd, parts].some((s) => /@\/lib\/supabase|supabase\.|rpc\(|adminService|get_admin_friendship_event|friendship_(start|complete|amend|return|set|update|lock|replace|save|upsert)/.test(code(s))));
  check('관리자 설정 화면 = URL 만(쓰기 RPC · 서비스 호출 없음)', !/adminService|rpc\(|run\(/.test(code(admin)) && /displayPath\(/.test(admin));
  check('클럽 점수 = 서버 공개 정책(publicClubScoreView) · 자체 합산 없음', /publicClubScoreView\(p\)/.test(fd) && !/score1\s*\+|reduce\([^)]*score/.test(code(parts)));
  check('순위 재정렬 · KDK 연장자 규칙 없음', ![fd, parts].some((s) => /birth|나이|연장자|\.sort\(\(a, b\) => [^)]*\.(wins|diff|rank)/.test(code(s))));
  check('contain scale = min(가로비, 세로비) · resize · fullscreenchange · orientationchange', /Math\.min\(window\.innerWidth \/ W, window\.innerHeight \/ H\)/.test(fd) && /'resize'/.test(fd) && /'fullscreenchange'/.test(fd) && /'orientationchange'/.test(fd));
  check('전체화면 상태 = 이벤트로만 판정(낙관적 표시 없음) · 미지원 안내', /setIsFs\(Boolean\(fsElement\(\)\)\)/.test(fd) && !/setIsFs\(true\)/.test(fd) && /전체화면 미지원/.test(fd));
  check('Wake Lock: 지원 확인 · 사용자 조작 · 화면 복귀 재획득 · 해제', /'wakeLock' in navigator/.test(fd) && /visibilitychange/.test(fd) && /release\(\)/.test(fd) && /setWant\(!wake\.want\)/.test(fd));
  check('interval · timer 정리(clearInterval · clearTimeout)', (fd.match(/clearInterval/g) || []).length >= 2 && (fd.match(/clearTimeout/g) || []).length >= 3);
  check('문서 스크롤 잠금은 이 화면에서만 · 떠날 때 원래대로', /document\.documentElement\.style\.overflow = h/.test(fd));
  check('검색 색인 차단(레이아웃 상속)', /robots:\s*\{\s*index:\s*false/.test(src('app/tournaments/friendship/[slug]/layout.tsx')));
  check('운영 하단 메뉴 전광판 열림(/display) · 준비 중 표시 제거', /key: 'display'[^}]*path: '\/display'/.test(src('components/friendship/admin/FaShell.tsx')) && !/soon: 'F6'/.test(src('components/friendship/admin/FaShell.tsx')));
  check('관리자 전광판 설정은 새 권한 없음(requireManage 없음 · ConsolePage 기존 계약)', /<ConsolePage title="전광판">/.test(src('app/admin/friendship/[slug]/display/page.tsx')));
  const touched = [...execSync('git diff --name-only HEAD', { encoding: 'utf8' }).split('\n'), ...execSync('git ls-files -o --exclude-standard', { encoding: 'utf8' }).split('\n')].filter(Boolean);
  const forbidden = /^(app\/kdk|lib\/kdk|components\/kdk|app\/tournaments\/(?!friendship\/)|components\/tournaments|lib\/tournaments|app\/archive|lib\/archive|app\/finance|lib\/finance|app\/ranking|app\/profile|middleware\.ts|app\/globals\.css|components\/(RootShell|BottomNav|GlobalHeader|SplashScreen)\.tsx|lib\/navigation\/|lib\/admin\/|app\/admin\/layout\.tsx|hooks\/|supabase\/)/;
  check('KDK 전광판 · OPEN · 공용 셸 · 전역 CSS · SQL 무변경', touched.every((f) => !forbidden.test(f)), touched.filter((f) => forbidden.test(f)));
  // F7: TEYEON 메인(app/page.tsx)에 교류전 배너 삽입(3줄)만 예외 — 내용은 verify_friendship_f7 이 검사.
  check('변경은 교류전 범위만(F7 메인 배너 삽입 예외)', touched.every((f) => /friendship/.test(f) || f === 'app/page.tsx'), touched.filter((f) => !/friendship/.test(f) && f !== 'app/page.tsx'));
}

const total = passed + failures.length;
console.log(`FRIENDSHIP F6 verify: ${passed}/${total} PASS`);
if (failures.length) { console.log(`FAIL ${failures.length}`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
