/**
 * FRIENDSHIP F7 — 메인 배너 · 공개 링크 공유 · 공식 결과 이미지 규칙 검증(DB 미접속 · 순수 함수 + 소스 검사).
 *
 *   실행: node scripts/verify_friendship_f7.mts
 *
 *   A. 공개 링크 — origin 정리 · 공개 경로만 · 개인 선택/회원 id/관리자/토큰 없음
 *   B. 배너 — 상태별 표시(roster · draw · live · finished) · 숨김(draft · archived · 예상 밖) · 바로가기 · 운영진 링크
 *   C. 결과 이미지 계획 — 종료/보관만 · 1 · 20 · 21 · 40 · 41명 페이지 · 조별 분리(그룹 있을 때만) · 서버 순서 그대로 · 파일 이름
 *   D. 미리보기 무효화 키 — 상태 · 버전 · 순위 · 클럽 점수 변화
 *   E. 코드 규칙 — 서버 순위 재정렬 없음 · 클럽 점수 계산 없음 · 서버 업로드/외부 QR 없음 · 배너 오류 격리 · 메인 최소 변경 · 금지 경로 무변경
 */
import { register } from 'node:module';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

register('./ts-resolve-hook.mjs', import.meta.url);
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

const load = (p: string): Promise<any> => import(p);
const SL = await load('../lib/friendship/shareLinks.ts');
const BM = await load('../lib/friendship/bannerModel.ts');
const RI = await load('../lib/friendship/resultImage.ts');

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
const R = (n: number, o: Record<string, any> = {}) => ({ player_id: P(n), display_name: `선수${n}`, club: n % 2 ? 'MINAMZ' : 'TEYEON', star_level: n % 3, group_label: null, games: 1, wins: 1, losses: 0, points_for: 6, points_against: 2, diff: 4, rank: n, ...o });
const payload = (status: string, all: any[], groups: Record<string, any[]> = {}, extra: Record<string, any> = {}) => ({
  event: { event_id: 'ev1', slug: 'fm-2026', title: '교류전', status, event_date: '2026-12-13', venue: 'SK 소정 테니스장', version: 7 },
  ranking: { all, groups }, ...extra,
});

// ═══ A ═══
S('A. 공개 링크');
{
  check('origin 정리(경로 · 쿼리 · 해시 제거)', SL.cleanOrigin('https://teyeon.app/x?y=1#z') === 'https://teyeon.app' && SL.cleanOrigin('javascript:alert(1)') === null && SL.cleanOrigin('') === null);
  const home = SL.publicLink('https://teyeon.app', 'fm-2026', 'home');
  check('홈 · 대진표 · 결과 경로', home === 'https://teyeon.app/tournaments/friendship/fm-2026' && SL.publicLink('https://teyeon.app', 'fm-2026', 'draw') === 'https://teyeon.app/tournaments/friendship/fm-2026/draw' && SL.publicLink('https://teyeon.app/', 'fm-2026', 'results') === 'https://teyeon.app/tournaments/friendship/fm-2026/results?tab=final');
  check('slug 인코딩 · 빈 slug 거부', SL.publicLink('https://a.b', '교류 전', 'home') === 'https://a.b/tournaments/friendship/%EA%B5%90%EB%A5%98%20%EC%A0%84' && SL.publicLink('https://a.b', ' ', 'home') === null);
  const all = (['home', 'draw', 'results'] as const).map((k) => SL.publicLink('https://teyeon.app', 'fm-2026', k));
  check('만든 링크는 모두 안전(공개 경로 · tab=final 외 쿼리 없음)', all.every((u: string) => SL.isSafePublicLink(u)));
  check('위험 링크 거부(관리자 경로 · 개인 선택 · 토큰 · 해시)', !SL.isSafePublicLink('https://a.b/admin/friendship/fm') && !SL.isSafePublicLink('https://a.b/tournaments/friendship/fm/my?p=' + P(1)) && !SL.isSafePublicLink('https://a.b/tournaments/friendship/fm?token=x') && !SL.isSafePublicLink('https://a.b/tournaments/friendship/fm#x'));
  const sd = SL.publicShareData('https://teyeon.app', 'fm-2026', '교류전', 'results');
  check('공유 문구 = 행사명 + 링크 종류(선수 이름 · 점수 없음)', sd.title === '교류전 · 공식 결과' && /TEYEON × MINAMZ/.test(sd.text) && sd.url.endsWith('/results?tab=final'));
  check('MY MATCH 저장 키 · 회원 id 가 공유 코드에 없음', !/localStorage|teyeon\.friendship\.public\.my|member_id|auth_user/.test(code(src('lib/friendship/shareLinks.ts')) + code(src('components/friendship/public/ShareLinks.tsx'))));
}

// ═══ B ═══
S('B. 배너');
{
  check('표시 상태 = roster · draw · live · finished', eq([...BM.BANNER_STATUSES], ['roster', 'draw', 'live', 'finished']));
  check('draft · archived · 예상 밖 → 숨김', !BM.isBannerStatus('draft') && !BM.isBannerStatus('archived') && !BM.isBannerStatus('x'));
  check('roster → 참가 명단 확인', BM.bannerCtas('roster')[0].label === '참가 명단 확인' && BM.bannerCtas('roster')[0].path === '/players');
  check('draw → 대진표 · MY MATCH', eq(BM.bannerCtas('draw').map((c: any) => c.path), ['/draw', '/my']));
  check('live → LIVE · 실시간 순위', eq(BM.bannerCtas('live').map((c: any) => c.path), ['/live', '/results']));
  check('finished → 공식 경기 결과', BM.bannerCtas('finished')[0].path === '/results?tab=final');
  check('운영진 링크: 관리자 = 운영 콘솔 · 입력 담당 = 경기 운영 · 둘 다 전광판 설정', eq(BM.staffLinks('fm', 'admin').map((l: any) => l.href), ['/admin/friendship/fm', '/admin/friendship/fm/display']) && eq(BM.staffLinks('fm', 'scorer').map((l: any) => l.href), ['/admin/friendship/fm/operate', '/admin/friendship/fm/display']));
  const bn = src('components/friendship/home/FriendshipHomeBanner.tsx');
  check('데이터 = get_friendship_banners + 공개 RPC(하드코딩 없음)', /fetchFriendshipBanners\(\)/.test(bn) && /fetchPublicFriendshipEvent\(first\.slug\)/.test(bn) && !/2026|SK 소정|12월 13/.test(code(bn)));
  check('공개 RPC null → 숨김', /if \(d\.ok && d\.data === null\) return;/.test(bn));
  check('운영진 바로가기는 로그인 + 운영 행사 목록(friendship_list_admin_events)에 있을 때만', /listFriendshipAdminEvents\(\)/.test(bn) && /!user/.test(bn) && /\{staff && \(/.test(bn));
  check('오류 격리(ErrorBoundary · try/catch) — 메인 화면 장애 없음', /getDerivedStateFromError/.test(bn) && /catch \(e\)/.test(bn));
  const pageDiff = execSync('git diff 1b1a243 -- app/page.tsx', { encoding: 'utf8' }) /* F7 직전(F6 커밋) 기준 — F7 커밋 뒤에도 같은 검사 */;
  const added = pageDiff.split('\n').filter((l) => /^\+(?!\+\+)/.test(l));
  const removed = pageDiff.split('\n').filter((l) => /^-(?!--)/.test(l));
  check('메인(app/page.tsx) 변경 = 배너 import + 삽입 3줄(삭제 0)', added.length === 3 && removed.length === 0 && added.some((l) => /<FriendshipHomeBanner \/>/.test(l)), { added: added.length, removed: removed.length });
}

// ═══ C ═══
S('C. 결과 이미지 계획');
{
  check('이미지 크기 1080×1350 · 20명씩', RI.RESULT_IMAGE_W === 1080 && RI.RESULT_IMAGE_H === 1350 && RI.RESULT_ROWS_PER_PAGE === 20);
  check('종료 · 보관만 · live/draw/roster 는 없음', RI.canExportFinal('finished') && RI.canExportFinal('archived') && !RI.canExportFinal('live') && RI.planResultImages(payload('live', [R(1)])).length === 0 && RI.planResultImages(payload('draw', [R(1)])).length === 0);
  const pages = (n: number) => RI.planResultImages(payload('finished', Array.from({ length: n }, (_, i) => R(i + 1))));
  check('1명 → 1장', pages(1).length === 1 && pages(1)[0].rows.length === 1);
  check('20명 → 1장', pages(20).length === 1 && pages(20)[0].pages === 1);
  check('21명 → 2장(20 + 1)', eq(pages(21).map((x: any) => x.rows.length), [20, 1]) && pages(21)[1].page === 2 && pages(21)[1].pages === 2);
  check('40명 → 2장 · 41명 → 3장', pages(40).length === 2 && eq(pages(41).map((x: any) => x.rows.length), [20, 20, 1]));
  const all = Array.from({ length: 42 }, (_, i) => R(i + 1));
  const gA = all.slice(0, 21).map((r, i) => ({ ...r, group_label: 'A', rank: i + 1 }));
  const gB = all.slice(21).map((r, i) => ({ ...r, group_label: 'B', rank: i + 1 }));
  const split = RI.planResultImages(payload('archived', all, { B: gB, A: gA }));
  check('조별 분리: 전체 3장 + A조 2장 + B조 2장(A → B 순)', eq(split.map((x: any) => `${x.scope}${x.page}/${x.pages}`), ['ALL1/3', 'ALL2/3', 'ALL3/3', 'A1/2', 'A2/2', 'B1/2', 'B2/2']));
  check('조별 제목 · 전체 인원', split[3].heading === 'A조 순위' && split[3].total === 21 && split[0].heading === '전체 순위' && split[0].total === 42);
  check('그룹 없는 행사 → 조별 이미지 없음', pages(21).every((x: any) => x.scope === 'ALL'));
  check('서버 순서 그대로(같은 행 객체 · 재정렬 없음)', split[0].rows[0] === all[0] && split[1].rows[0] === all[20] && split[3].rows[0] === gA[0]);
  const tie = [R(1, { rank: 1, wins: 1, diff: 4 }), R(2, { rank: 1, wins: 1, diff: 4 }), R(3, { rank: 3 })];
  check('동률(같은 rank 값)도 서버 값 그대로', eq(RI.planResultImages(payload('finished', tie))[0].rows.map((r: any) => r.rank), [1, 1, 3]));
  check('파일 이름(영문 slug · 범위 · 페이지)', split[0].fileName === 'FRIENDSHIP_fm-2026_ALL_1of3.png' && split[4].fileName === 'FRIENDSHIP_fm-2026_GROUP-A_2of2.png');
  const ko = RI.planResultImages({ event: { slug: '교류전', status: 'finished' }, ranking: { all: [R(1)], groups: {} } });
  check('한글 slug → 안전한 파일 이름', /^FRIENDSHIP_event_ALL_1of1\.png$/.test(ko[0].fileName), ko[0].fileName);
  check('순위가 없으면 이미지 없음', RI.planResultImages(payload('finished', [])).length === 0);
  check('날짜 표시', RI.formatResultDate('2026-12-13') === '2026.12.13 (일)' && RI.formatResultDate(null) === null);
}

// ═══ D ═══
S('D. 미리보기 무효화');
{
  const base = payload('finished', [R(1), R(2)]);
  const k = RI.resultSnapshotKey(base);
  check('같은 내용 → 같은 키', RI.resultSnapshotKey(payload('finished', [R(1), R(2)])) === k);
  check('상태(finished → live) → 다른 키', RI.resultSnapshotKey({ ...base, event: { ...base.event, status: 'live' } }) !== k);
  check('tick 버전 → 다른 키', RI.resultSnapshotKey({ ...base, event: { ...base.event, version: 8 } }) !== k);
  check('정정으로 순위 · 득실 변화 → 다른 키', RI.resultSnapshotKey(payload('finished', [R(1, { diff: 2 }), R(2)])) !== k);
  check('클럽 점수 공개 · 값 변화 → 다른 키', RI.resultSnapshotKey({ ...base, club_scores: [{ club_code: 'TEYEON', club_name: 'T', games: 3, matches: 1 }] }) !== k);
}

// ═══ E ═══
S('E. 코드 규칙');
{
  const ri = code(src('lib/friendship/resultImage.ts'));
  const rs = code(src('components/friendship/public/ResultShare.tsx'));
  check('순위 재정렬 · 연장자 규칙 없음', !/\.sort\(\(a, b\) => [^)]*\.(wins|diff|rank)|birth|나이|연장자/.test(ri + rs));
  check('클럽 점수 = 서버 club_scores 만(경기 점수 합산 없음)', /p\.club_scores && p\.club_scores\.length/.test(ri) && !/score1\s*\+|reduce\([^)]*score/.test(ri));
  check('상금 · 벌금 · MVP 없음', !/상금|벌금|MVP|prize|penalty/i.test(ri + rs));
  check('서버 업로드 · Storage · 외부 QR API 없음', !/storage\.from|\.upload\(|supabase|qrserver|chart\.googleapis|api\.qr/i.test(ri + rs + code(src('components/friendship/public/ShareLinks.tsx'))));
  check('종료 · 보관이 아니면 공유 숨김 · 결과가 바뀌면 미리보기 지움', /if \(!final\) return null;/.test(rs) && /URL\.revokeObjectURL/.test(rs) && /keyRef\.current !== startKey/.test(rs));
  check('중복 실행 방지 · 진행 표시 · 실패해도 화면 유지', /if \(busyRef\.current\) return;/.test(rs) && /aria-busy=\{busy\}/.test(rs) && /이미지를 만들지 못했습니다/.test(rs));
  check('글꼴 · 로고 준비 후 그림', /await waitForFonts\(\)/.test(rs) && /loadLogo\(/.test(rs) && /fonts\?\.ready/.test(ri));
  check('KDK 저장 · 공유 helper 재사용(import · 수정 없음)', /from '@\/lib\/kdk\/resultImage'/.test(rs) && /from '@\/lib\/kdk\/finalReport\/finalReportShare'/.test(src('components/friendship/public/ShareLinks.tsx')));
  check('관리자 종료 화면 → 공개 결과 화면(새 탭) 진입', /data-close-result-share/.test(src('components/friendship/admin/CloseView.tsx')));
  const touched = [...execSync('git diff --name-only HEAD', { encoding: 'utf8' }).split('\n'), ...execSync('git ls-files -o --exclude-standard', { encoding: 'utf8' }).split('\n')].filter(Boolean);
  const forbidden = /^(app\/kdk|lib\/kdk|components\/kdk|app\/tournaments\/(?!friendship\/)|components\/tournaments|lib\/tournaments|app\/archive|lib\/archive|app\/finance|lib\/finance|components\/finance|app\/ranking|app\/profile|middleware\.ts|app\/globals\.css|components\/(RootShell|BottomNav|GlobalHeader|SplashScreen)\.tsx|lib\/navigation\/|lib\/admin\/|app\/admin\/layout\.tsx|hooks\/|supabase\/)/;
  check('KDK · OPEN · Finance · 공용 셸 · 전역 CSS · SQL 무변경', touched.every((f) => !forbidden.test(f)), touched.filter((f) => forbidden.test(f)));
  check('교류전 밖 변경은 메인(app/page.tsx) 1개뿐', touched.filter((f) => !/friendship/.test(f)).every((f) => f === 'app/page.tsx'), touched.filter((f) => !/friendship/.test(f)));
}

const total = passed + failures.length;
console.log(`FRIENDSHIP F7 verify: ${passed}/${total} PASS`);
if (failures.length) { console.log(`FAIL ${failures.length}`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
