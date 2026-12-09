/**
 * FRIENDSHIP F8 — 디자인 통합 규칙 검증(DB 미접속 · 순수 함수 + 소스 검사).
 *
 *   실행: node scripts/verify_friendship_f8.mts
 *
 *   A. 전광판 테마 — light · dark 같은 키 · 기본 dark · ?theme 파싱 · MINAMZ 톤다운 · 조 라벨 중립색
 *   B. MAIN TV / SUB MONITOR — 관리자 빠른 구성 = ALL FULL · ALL COURTS(통합 · A/B 동일) · 직접 설정 유지
 *   C. 순위 표시 — MAIN 통합 순위 + 조 라벨 · 모바일 탭 '통합 순위' · 서버 조별 순위 그대로
 *   D. Signature Intro — 홈만 · 세션 1회 · 움직임 줄이기 · 연도는 행사 날짜에서
 *   E. 글꼴 — next/font 자체 호스팅(Barlow Condensed · Noto Sans KR) · 시스템 글꼴 대체
 *   F. 결과 이미지 · 배너 — 긴 행사명 두 줄 · TOP 3 메달 · 마지막 페이지 마무리 · 배너 장식 겹침 제거
 *   G. 변경 범위 — 기능 로직(점수 · 권한 · 순위 · 실시간) 무변경 · KDK/OPEN/Finance/공용 무변경
 */
import { register } from 'node:module';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

register('./ts-resolve-hook.mjs', import.meta.url);
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

let passed = 0;
const failures: string[] = [];
let section = '';
const S = (n: string) => { section = n; };
const check = (name: string, cond: boolean, info: unknown = '') => {
  if (cond) passed += 1;
  else failures.push(`[${section}] ${name}${info === '' ? '' : `  — ${typeof info === 'string' ? info : JSON.stringify(info)}`.slice(0, 400)}`);
};
const src = (p: string) => fs.readFileSync(p, 'utf8');
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const keysDeep = (o: Record<string, unknown>, pre = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keysDeep(v as Record<string, unknown>, `${pre}${k}.`) : [`${pre}${k}`])).sort();

const theme = src('components/friendship/display/displayTheme.ts');
const parts = src('components/friendship/display/displayParts.tsx');
const fd = src('components/friendship/display/FriendshipDisplay.tsx');

// ═══ A ═══
S('A. 전광판 테마');
{
  // displayTheme.ts 는 React import 가 있어 node 에서 직접 불러오지 않고 객체 리터럴 키를 비교한다.
  const block = (name: string) => theme.slice(theme.indexOf(`export const ${name}: DisplayTheme = {`), theme.indexOf('};', theme.indexOf(`export const ${name}: DisplayTheme = {`)));
  const keyList = (b: string) => Array.from(b.matchAll(/(\w+):\s*[{'"]/g)).map((m) => m[1]).sort();
  check('light · dark 토큰 키가 같다(부품 · 배치 하나, 색만 다름)', JSON.stringify(keyList(block('LIGHT'))) === JSON.stringify(keyList(block('DARK'))), { l: keyList(block('LIGHT')).length, d: keyList(block('DARK')).length });
  check('기본 테마 = light(사용자 확정 12-04) · dark 는 ?theme=dark 로 유지', /export const DEFAULT_DISPLAY_THEME: DisplayThemeName = 'light';/.test(fd) && /export const DARK: DisplayTheme/.test(theme));
  check('밝은 바탕 MINAMZ 이름색 대비 강화(#9A3E0B) · 배지 테두리형(이름보다 약하게)', /mz: '#9A3E0B'/.test(theme) && /badgeSolid: false/.test(theme) && /t.club.badgeSolid/.test(parts));
  check('?theme 파싱: light · dark 만 · 그 밖은 기본', /v === 'light' \|\| v === 'dark' \? v : fallback/.test(theme));
  check('관리자 설정에 테마 선택 없음(영구 사용자 설정 아님)', !/theme/i.test(code(src('components/friendship/admin/DisplaySettingsView.tsx'))));
  // F11(12-09): 공개 모바일은 Premium Light 로 전환 → 흰 바탕 대비용 진한 번트 오렌지(#B4460F). 전광판(어두운 테마) 값은 그대로.
  check('MINAMZ 이름색 톤다운(형광 #FFA36B 제거) · 공개 모바일(F11 Light)은 흰 바탕 대비 #B4460F', !/#FFA36B/i.test(theme + parts) && /--fm-mz-name:#B4460F/.test(src('components/friendship/public/publicStyles.ts')));
  const grp = /group: \{ bg: '[^']*', ink: '([^']+)', border: '([^']+)' \}/g;
  const groupColors = Array.from(theme.matchAll(grp)).flatMap((m) => [m[1], m[2]]);
  check('A/B조 라벨 = 회색 계열(클럽 파랑 · 주황 아님)', groupColors.length === 4 && groupColors.every((c) => !/#(1747C8|1D4ED8|8DB0FF|2F63D6|9A3E0B|B0480F|F0985F|B9501C|C24E19)/i.test(c)), groupColors);
  check('소속 배지(TY/MZ) — 색만으로 소속을 구분하지 않음(Handoff 03)', /data-fd-badge/.test(parts) && /badge \/>/.test(parts));
  check('헤더 장식 = 아래 2색 띠(같은 폭) · 쐐기 장식 제거(상태 표시 겹침 없음)', /function BrandBar/.test(parts) && !/clipPath: 'polygon\(0 0,100% 0,72% 100%/.test(parts));
  check('연결 지연 안내 글자 확대(22px)', /data-fd-stale[^>]*fontSize: 22/.test(fd));
}

// ═══ B ═══
S('B. MAIN TV / SUB MONITOR');
{
  const ds = src('components/friendship/admin/DisplaySettingsView.tsx');
  check('빠른 구성 = MAIN TV(unifiedMain) · SUB MONITOR(unifiedSub) 두 개뿐', /key: 'main'[^\n]*DISPLAY_PRESETS\.unifiedMain/.test(ds) && /key: 'sub'[^\n]*DISPLAY_PRESETS\.unifiedSub/.test(ds) && !/splitA|splitB/.test(code(ds)));
  check('A/B조 운영이어도 같은 구성(조건 분기 없음)', !/split && groups\.length === 2\s*\?\s*\[/.test(ds));
  check('직접 설정 · URL 복사 · 새 탭 유지', /aria-label="표시 범위"/.test(ds) && /URL 복사/.test(ds) && /target="_blank"/.test(ds));
  check('SUB MONITOR(COURTS) 코트 카드 크게(large · 이름 최대 100px · 번호 최대 120px)', /large \? 100 : 76/.test(parts) && /large \? 120 : 84/.test(parts));
}

// ═══ C ═══
S('C. 순위 표시');
{
  check('MAIN: 순위 제목 = 통합 순위(scope ALL)', /label === '전체' \? '통합 순위'/.test(parts));
  check('MAIN: 순위 행 조 라벨(GroupTag · showGroup)', /\{showGroup && <GroupTag g=\{r\.group_label\}/.test(parts));
  check('MAIN: 조별 순위 영역 분리 · 번갈아 표시 없음(순위 데이터 = scope 하나)', (fd.match(/displayRankingRows\(p, scope\)/g) || []).length === 1 && !/ranking\.groups\[/.test(code(parts)));
  const rv = src('components/friendship/public/ResultsView.tsx');
  check('모바일 탭 = 통합 순위 · A조 · B조(서버 scope 목록)', /label: s === 'ALL' \? '통합 순위'/.test(rv) && /availableRankingScopes\(p\)/.test(rv) && /selectPublicRanking\(p, scope\)/.test(rv));
  check('통합 탭에서만 조 라벨 · 통합 운영(탭 없음)이면 숨김', /scope === 'ALL' && scopes\.length > 1 && <GroupChip/.test(rv));
  check('본인 강조 유지', /fp-rk--me/.test(rv));
}

// ═══ D ═══
S('D. Signature Intro');
{
  const si = src('components/friendship/public/SignatureIntro.tsx');
  check('홈(HomeView)에서만 그린다', /<SignatureIntro p=\{p\} \/>/.test(src('components/friendship/public/HomeView.tsx')) && ['DrawView', 'MyMatchView', 'LiveView', 'PlayersView', 'ResultsView'].every((v) => !/SignatureIntro/.test(src(`components/friendship/public/${v}.tsx`))));
  check('약 1.6초 · fade 만(회전 · 글리치 없음)', /INTRO_MS = 1600/.test(si) && !/rotate|glitch|skew|hue-rotate/.test(si));
  check('세션 1회(행사별 sessionStorage) · 저장소 오류에도 동작', /sessionStorage\.getItem\(key\)/.test(si) && /teyeon\.friendship\.intro\.v1:/.test(si) && /catch/.test(si));
  check('움직임 줄이기 → 재생 안 함(JS · CSS 둘 다)', /prefers-reduced-motion: reduce\)'\)\.matches/.test(si) && /@media \(prefers-reduced-motion: reduce\)\{\.fp-intro\{display:none\}\}/.test(si));
  check('연도는 행사 날짜에서(하드코딩 없음) · 누르면 닫힘', /introYear\(p\.event\.event_date\)/.test(si) && !/2026/.test(code(si)) && /onClick=\{\(\) => setShow\(false\)\}/.test(si));
}

// ═══ E ═══
S('E. 글꼴');
{
  const lay = src('app/tournaments/friendship/[slug]/layout.tsx');
  check('next/font 자체 호스팅(Barlow Condensed · Noto Sans KR) · 변수 이름', /from 'next\/font\/google'/.test(lay) && /Barlow_Condensed\(\{ variable: '--font-fm-display'/.test(lay) && /Noto_Sans_KR\(\{ variable: '--font-fm-kr'/.test(lay));
  check('배치 영향 없는 감싸기(display: contents)', /style=\{\{ display: 'contents' \}\}/.test(lay));
  check('시스템 글꼴 대체 경로', /"Arial Narrow"/.test(theme) && /"Malgun Gothic"/.test(theme) && /'Malgun Gothic'/.test(src('components/friendship/public/publicStyles.ts')));
  check('외부 글꼴 CSS 링크 없음(googleapis 직접 참조 없음)', ![lay, theme, parts, fd].some((s) => /fonts\.googleapis|fonts\.gstatic/.test(s)));
}

// ═══ F ═══
S('F. 결과 이미지 · 배너');
{
  const ri = src('lib/friendship/resultImage.ts');
  check('긴 행사명 두 줄(titleLines)', /function titleLines/.test(ri) && /lines\.length === 1/.test(ri));
  check('TOP 3 메달 배지(서버 rank 1~3 · 경기 있음)', /MEDAL_RING\[r\.rank\]/.test(ri) && /const medal = r\.games > 0 \? MEDAL\[r\.rank\]/.test(ri));
  check('마지막 페이지 빈 공간 마무리 패널(실제 클럽 이름만)', /page\.page === page\.pages && spare >= 190/.test(ri) && !/상금|벌금|MVP/.test(code(ri)));
  check('1080×1350 · 20명 페이지 유지', /RESULT_IMAGE_W = 1080/.test(ri) && /RESULT_IMAGE_H = 1350/.test(ri) && /RESULT_ROWS_PER_PAGE = 20/.test(ri));
  const bn = src('components/friendship/home/FriendshipHomeBanner.tsx');
  check('배너: 쐐기 장식 제거 · 위 2색 띠 · 로고 같은 크기', !/clipPath/.test(bn) && /height: 5 \}\}><span style=\{\{ flex: 1/.test(bn) && /width=\{36\} height=\{36\}/.test(bn));
}

// ═══ G ═══
S('G. 변경 범위');
{
  const touched = [...execSync('git diff --name-only HEAD', { encoding: 'utf8' }).split('\n'), ...execSync('git ls-files -o --exclude-standard', { encoding: 'utf8' }).split('\n')].filter(Boolean);
  const logic = /^(lib\/friendship\/(rpcCore|publicService|adminService|operateModel|ranking|types|displayParams|publicModel|consolePath|eventRules)\.ts|components\/friendship\/(admin\/(ConsoleContext|OperateView|ScoreSheet|OperateKit|CloseView)|public\/PublicContext)\.tsx|supabase\/)/;
  check('기능 로직(점수 · 운영 · 권한 · 순위 · 실시간 · RPC · SQL) 파일 무변경', touched.every((f) => !logic.test(f)), touched.filter((f) => logic.test(f)));
  const forbidden = /^(app\/kdk|lib\/kdk|components\/kdk|app\/tournaments\/(?!friendship\/)|components\/tournaments|lib\/tournaments|app\/archive|lib\/archive|app\/finance|lib\/finance|components\/finance|app\/ranking|app\/profile|middleware\.ts|app\/globals\.css|app\/layout\.tsx|app\/page\.tsx|components\/(RootShell|BottomNav|GlobalHeader|SplashScreen)\.tsx|lib\/navigation\/|lib\/admin\/|hooks\/)/;
  check('KDK · OPEN · Finance · 메인 · 공용 셸 · 전역 CSS 무변경', touched.every((f) => !forbidden.test(f)), touched.filter((f) => forbidden.test(f)));
  check('변경은 교류전 범위만', touched.every((f) => /friendship/.test(f)), touched.filter((f) => !/friendship/.test(f)));
}

const total = passed + failures.length;
console.log(`FRIENDSHIP F8 verify: ${passed}/${total} PASS`);
if (failures.length) { console.log(`FAIL ${failures.length}`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
