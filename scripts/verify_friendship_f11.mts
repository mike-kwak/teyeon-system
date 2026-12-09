/**
 * FRIENDSHIP F11 — 야간 통합(참가자 Premium Light · 참가자 개인 입력 링크 · 운영진 링크 관리) 검증(DB 미접속 · 순수 함수 + 소스 검사).
 *
 *   실행: node scripts/verify_friendship_f11.mts
 *
 *   A. 개인 입력 링크 순수 함수 — 해시 파싱 · 제거 · 링크 형식(해시) · 저장 키 분리 · 사전 확인 = 서버 규칙 순서
 *   B. 보안 소스 규칙 — 토큰은 해시로만 · 주소에서 즉시 제거 · MY PLAYER 선택은 권한 아님 · 제출 자동 재시도 없음 · 안내 문구에 토큰 없음
 *   C. Premium Light — 공개 토큰(흰 배경 · 남색 본문) · 다크 잔재 없음 · 전광판 테마 파일 무변경
 *   D. 화면 구조 — 하단 메뉴(홈 · 내 경기 · LIVE · 대진표 · 순위) · 선수 명단 경로 유지 · HOME MY MATCH 최우선 · MY MATCH 순서
 *   E. 변경 범위 — KDK · OPEN · Finance · 공용 셸 · 운영 적용 SQL 무변경 · 교류전 밖 변경 = 재시도 정책 1개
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

const load = (path: string): Promise<any> => import(path);
const PP = await load('../lib/friendship/participantPass.ts');
const PM = await load('../lib/friendship/publicModel.ts');
const RP = await load('../lib/supabaseRetryPolicy.ts');
const T = 'fm1_' + 'ab12'.repeat(16);

S('A. 개인 입력 링크 순수 함수');
check('해시 #pass= 파싱', PP.parsePassFromHash(`#pass=${T}`) === T);
check('다른 해시 값과 함께 있어도 파싱', PP.parsePassFromHash(`#tab=x&pass=${T}`) === T);
check('형식이 아니면 null(짧음 · 대문자 · 접두사 없음 · 빈 값)', [`#pass=fm1_abc`, `#pass=${T.toUpperCase()}`, `#pass=${T.slice(4)}`, '#pass=', '', null].every((h) => PP.parsePassFromHash(h as string) === null));
check('해시에서 pass 만 제거 · 다른 값 보존', PP.stripPassFromHash(`#tab=x&pass=${T}`) === '#tab=x' && PP.stripPassFromHash(`#pass=${T}`) === '');
const link = PP.participantLink('https://example.invalid/', 'fm-2026', T);
check('참가자 링크 = /my#pass=(쿼리 아님 · 해시)', link === `https://example.invalid/tournaments/friendship/fm-2026/my#pass=${T}` && !link.includes('?'));
check('저장 키는 행사별 · MY PLAYER 기억 키와 다름', PP.passStorageKey('E1', 's') !== PP.passStorageKey('E2', 's') && PP.passStorageKey('E1', 's') !== PM.myPlayerStorageKey({ event_id: 'E1', slug: 's' }));
check('사전 확인: 승리팀 · 6:3(팀1) → ok', PP.precheckParticipantScore(6, 3, 1, 6).ok === true);
check('사전 확인: 동점 → tie_requires_staff', (PP.precheckParticipantScore(5, 5, 1, 6) as any).reason === 'tie_requires_staff');
check('사전 확인: 승리 점수 불일치 → win_score_mismatch', (PP.precheckParticipantScore(7, 3, 1, 6) as any).reason === 'win_score_mismatch');
check('사전 확인: 패배팀 제출 → not_winner(서버와 같은 순서: 동점 → 승리 점수 → 승리팀)', (PP.precheckParticipantScore(3, 6, 1, 6) as any).reason === 'not_winner');
check('사전 확인: 범위 밖 → invalid_score', (PP.precheckParticipantScore(-1, 6, 2, 6) as any).reason === 'invalid_score' && (PP.precheckParticipantScore(100, 6, 1, null) as any).reason === 'invalid_score');
check('사전 확인: 승리 점수 미정(null)이면 점수 크기만 · 승리팀만 확인', PP.precheckParticipantScore(4, 2, 1, null).ok === true);
const reasons = ['invalid_pass', 'not_in_match', 'not_playing', 'already_complete', 'stale', 'invalid_score', 'tie_requires_staff', 'win_score_mismatch', 'not_winner', 'event_status_not_allowed', 'not_found', 'weird'];
check('안내 문구: 모든 사유에 한국어 문구 · 토큰 · 내부 사유 원문 미노출', reasons.every((r) => { const m = PP.participantReasonMessage(r, { winScore: 6 }); return m.length > 5 && !m.includes('fm1_') && !/invalid_pass|not_winner/.test(m); }));

S('B. 보안 소스 규칙');
const pr = code(src('components/friendship/public/ParticipantResult.tsx'));
const mm = code(src('components/friendship/public/MyMatchView.tsx'));
const ppc = code(src('lib/friendship/participantPass.ts'));
check('토큰은 location.hash 에서만 읽음(쿼리 · searchParams 에서 읽지 않음)', /parsePassFromHash\(window\.location\.hash\)/.test(pr) && !/searchParams|location\.search\)\.get\('pass/.test(pr));
check('읽은 뒤 history.replaceState 로 주소에서 즉시 제거', /history\.replaceState/.test(pr) && /stripPassFromHash/.test(pr));
check('토큰을 console · 분석 이벤트로 보내지 않음', !/console\.(log|info|warn|error)/.test(pr + ppc) && !/track|analytics/i.test(pr + ppc));
check('결과 제출은 개인 링크 토큰으로만(MY PLAYER id 를 권한으로 쓰지 않음)', /participantSubmitResult\(\{ eventId, token: pass\.token/.test(pr) && !/participantSubmitResult\([^)]*my\.playerId/.test(pr + mm));
check('expected_version 은 서버 whoami 의 진행 중 경기 version', /expectedVersion: who\.data\.playing\.version/.test(pr));
check('응답 유실 시 재전송하지 않고 공개 데이터 재조회로 저장 여부 확인', /unknown_saved/.test(pr) && /unknown_not_saved/.test(pr) && (pr.match(/participantSubmitResult\(/g) || []).length === 1);
check('중복 클릭 방지(진행 중 잠금 · 저장 중 버튼 비활성)', /if \(busy\.current\) return/.test(pr) && /disabled=\{phase === 'saving'\}/.test(pr));
check('재시도 예외: 발급 · 폐기 · 결과 제출 3개(정확 일치)', ['friendship_issue_player_passes', 'friendship_revoke_player_passes', 'friendship_participant_submit_result'].every((n) => RP.NO_RETRY_RPCS.has(n)) && !RP.NO_RETRY_RPCS.has('friendship_participant_whoami'));
check('isNoRetryRequest: 결과 제출 POST 는 재시도 안 함 · 읽기(whoami)는 기존대로', RP.isNoRetryRequest('https://x.invalid/rest/v1/rpc/friendship_participant_submit_result', { method: 'POST' }) === true && RP.isNoRetryRequest('https://x.invalid/rest/v1/rpc/friendship_participant_whoami', { method: 'POST' }) === false);
check('안내 3문장(양 팀 확인 · 승리팀 대표 한 분 · 수정은 운영진)', /양 팀이 경기 결과를 확인해 주세요/.test(pr) && /승리팀 대표 한 분만 입력해 주세요/.test(pr) && /저장 이후 수정은 운영진에게 요청해 주세요/.test(pr));
check('MY PLAYER 문구: 선수 선택은 결과 입력 권한이 아님', /선수 선택은 결과 입력 권한이 아닙니다/.test(mm));
const passes = code(src('components/friendship/admin/PassesView.tsx'));
check('운영진 화면: 링크 원문은 이번 발급 응답(세션 메모리)에서만 · 저장소에 기록하지 않음', !/localStorage|sessionStorage/.test(passes));

S('C. Premium Light');
const st = src('components/friendship/public/publicStyles.ts');
check('공개 배경 #F4F8FC · 카드 흰색 · 본문 남색 #0F2747(KDK LIVE COURT 기준)', /--fm-navy:#F4F8FC/.test(st) && /--fm-panel:#FFFFFF/.test(st) && /--fm-text:#0F2747/.test(st));
check('다크 잔재 없음(#0B1424 · #102A22 · #221D0C · #0A1220 · #1E2A12)', !/#0B1424|#102A22|#221D0C|#0A1220|#1E2A12/i.test(st));
check('클럽 색 흰 바탕 대비 톤(TEYEON #1D4ED8 · MINAMZ #B4460F) · A/B조 칩 중립 회색', /--fm-ty-name:#1D4ED8/.test(st) && /--fm-mz-name:#B4460F/.test(st) && /\.fp-grp\{[^}]*#94A3B8[^}]*#F1F5F9/.test(st));
check('LIVE = 초록(#0E8A63)', /--fm-live:#0E8A63/.test(st));
const displayDiff = execSync('git diff HEAD -- components/friendship/display lib/friendship/displayModel.ts lib/friendship/displayParams.ts', { encoding: 'utf8' });
check('TV 전광판(테마 · 배치 · 파라미터) 파일 무변경', displayDiff.trim() === '');
check('SignatureIntro(Dark Arena) 무변경', execSync('git diff HEAD -- components/friendship/public/SignatureIntro.tsx', { encoding: 'utf8' }).trim() === '');

S('D. 화면 구조');
const kit = code(src('components/friendship/public/PublicKit.tsx'));
const navKeys = Array.from(kit.matchAll(/\{ key: '(\w+)', path: '([^']*)'/g)).map((m) => m[1]);
check('하단 메뉴 = 홈 · 내 경기 · LIVE · 대진표 · 순위', JSON.stringify(navKeys) === JSON.stringify(['home', 'my', 'live', 'draw', 'results']), navKeys);
check('선수 명단 경로 유지(/players 페이지 · HOME 참가 인원 카드에서 진입)', fs.existsSync('app/tournaments/friendship/[slug]/players/page.tsx') && /href=\{`\$\{base\}\/players`\} className="fp-info-link"/.test(src('components/friendship/public/HomeView.tsx')));
const home = code(src('components/friendship/public/HomeView.tsx'));
check('HOME: MY MATCH 대표 배너(fp-mycta)가 진행 현황 · 참가 인원보다 먼저', home.indexOf('fp-mycta') > 0 && home.indexOf('fp-mycta') < home.indexOf('경기 진행 현황') && home.indexOf('경기 진행 현황') < home.indexOf('fp-info-link'));
check('HOME: 하단 메뉴와 중복된 바로가기(LIVE · 대진표 · 순위) 없음', !/fp-mini/.test(home) && !/\$\{base\}\/live`/.test(home) && !/\$\{base\}\/draw`/.test(home) && !/\$\{base\}\/results`/.test(home));
check('HOME: 날짜 · 장소 · 참가 · 코트 = 서버 값(하드코딩 없음)', /formatEventDate\(e\.event_date\)/.test(home) && /e\.venue/.test(home) && /pc\.total/.test(home) && /p\.courts\.length/.test(home) && !/SK 소정|12\.13|40명|6면/.test(home));
check('HOME: POWERED BY TEYEON · 공유 유지', /<PoweredByTeyeon \/>/.test(home) && /<ShareLinks/.test(home));
check('MY MATCH: 결과 입력 버튼은 개인 링크 확인 + 그 선수 진행 중 경기일 때만', /passMatch && passMatch\.id === nowM\.id && resultButton/.test(mm) && /playingMatchOf\(p, passOk\.who\.player_id\)/.test(mm));
check('MY MATCH: NOW PLAYING 이 MY PLAYER 카드보다 먼저', mm.indexOf('aria-label="지금 경기 중"') < mm.indexOf('aria-label="내 선수"'));
check('MY MATCH: 결과 입력 시트는 진행 중 경기에만 열림 · 저장 뒤에도 완료 안내 유지(스냅숏)', /if \(m\.status === 'playing'\) setSheet\(m\)/.test(mm) && /match=\{sheet\}/.test(mm));
check('운영진 화면 경로 · 대시보드 진입(행사 관리자 이상)', fs.existsSync('app/admin/friendship/[slug]/passes/page.tsx') && /requireManage/.test(src('app/admin/friendship/[slug]/passes/page.tsx')) && /\/passes`, manageLock/.test(src('components/friendship/admin/DashboardView.tsx')));

S('D2. FINAL 중복 CTA · 뒤로가기 · 하단 메뉴');
{
  const rv = code(src('components/friendship/public/ResultsView.tsx'));
  const fin = rv.slice(rv.indexOf('function FinalPanel'));
  check('FINAL: MY MATCH · DRAW 바로가기 제거 · 결과 이미지 · 공식 결과 공유 · POWERED BY 유지', !/fp-ctas/.test(fin) && !/\$\{base\}\/my`/.test(fin) && !/\$\{base\}\/draw`/.test(fin) && /<ResultShare/.test(fin) && /공식 결과 링크 공유/.test(fin) && /<PoweredByTeyeon \/>/.test(fin));
  const NV = await load('../lib/friendship/publicNav.ts');
  const H = '/tournaments/friendship/fm';
  check('이동 기록: 새 화면 쌓기 · 같은 화면 무시 · 브라우저 뒤로(직전 화면) 꺼냄', JSON.stringify(NV.nextNavStack([H], `${H}/draw`)) === JSON.stringify([H, `${H}/draw`]) && NV.nextNavStack([H, `${H}/draw`], `${H}/draw`).length === 2 && JSON.stringify(NV.nextNavStack([H, `${H}/draw`, `${H}/live`], `${H}/draw`)) === JSON.stringify([H, `${H}/draw`]));
  check('이동 기록 길이 상한', NV.nextNavStack(Array.from({ length: 40 }, (_, i) => `${H}/x${i}`), `${H}/y`).length === NV.NAV_STACK_MAX);
  check('뒤로가기: 교류전 안 직전 화면이 있으면 back · 외부 직접 진입(기록 1개)이면 HOME', NV.backAction([H, `${H}/draw`], `${H}/draw`, H) === 'back' && NV.backAction([`${H}/draw`], `${H}/draw`, H) === 'home' && NV.backAction([], `${H}/live`, H) === 'home');
  check('뒤로가기: 기록과 현재 화면이 어긋나면(새로 고침 · 다른 탭) HOME', NV.backAction([H, `${H}/live`], `${H}/draw`, H) === 'home');
  const ppc = code(src('components/friendship/public/PublicProviderClient.tsx'));
  check('외부 진입 · 새로 고침 = 레이아웃 첫 마운트에서 기록 초기화 · history.length 미사용', /writeNavStack\(slug, \[pathname\]\)/.test(ppc) && !/history\.length/.test(ppc + code(src('lib/friendship/publicNav.ts')) + kit));
  const views = ['DrawView', 'LiveView', 'PlayersView', 'ResultsView', 'MyMatchView'].map((v) => [v, code(src(`components/friendship/public/${v}.tsx`))]);
  check('뒤로가기 제목(PageTitle) = MY MATCH · LIVE · DRAW · PLAYERS · RANKING/FINAL · HOME 제외', views.every(([, c]) => /<PageTitle /.test(c)) && !/PageTitle|BackButton/.test(home), views.filter(([, c]) => !/<PageTitle /.test(c)).map(([v]) => v));
  check('뒤로가기 버튼: 44px 터치 영역 · aria-label', /aria-label="이전 화면으로"/.test(kit) && /\.fp-back\{[^}]*width:44px;height:44px/.test(src('components/friendship/public/publicStyles.ts')));
  const css = src('components/friendship/public/publicStyles.ts');
  check('하단 메뉴: 스크롤 컨테이너 padding 만큼 내린 sticky · 불투명 배경 · 루트를 padding 만큼 당김(전역 CSS 무변경)', /\.fp-nav\{position:sticky;bottom:calc\(-1 \* var\(--page-bottom-safe, 0px\)\);[^}]*background:#FFFFFF/.test(css) && /margin-bottom:calc\(-1 \* var\(--page-bottom-safe, 0px\)\)/.test(css));
}

S('E. 변경 범위');
const touched = [...execSync('git diff --name-only HEAD', { encoding: 'utf8' }).split('\n'), ...execSync('git ls-files -o --exclude-standard', { encoding: 'utf8' }).split('\n')].filter(Boolean);
const forbidden = /^(app\/kdk|lib\/kdk|components\/kdk|components\/tournament\/|app\/tournaments\/(?!friendship\/)|components\/tournaments|lib\/tournaments|app\/archive|lib\/archive|app\/finance|lib\/finance|components\/finance|app\/ranking|app\/profile|app\/club|app\/guest|middleware\.ts|app\/globals\.css|app\/layout\.tsx|app\/page\.tsx|components\/(RootShell|BottomNav|GlobalHeader|SplashScreen)\.tsx|lib\/navigation\/|lib\/admin\/|hooks\/)/;
check('KDK · OPEN · Archive · Finance · Ranking · /club · Guest Pass · 메인 · 공용 셸 무변경', touched.every((f) => !forbidden.test(f)), touched.filter((f) => forbidden.test(f)));
check('교류전 밖 제품 변경 = lib/supabaseRetryPolicy.ts 1개(scripts 제외)', touched.filter((f) => !/friendship/.test(f) && !/^scripts\//.test(f)).every((f) => f === 'lib/supabaseRetryPolicy.ts'), touched.filter((f) => !/friendship/.test(f) && !/^scripts\//.test(f)));
const APPLIED = /^supabase\/friendship\/(add_friendship_platform|add_friendship_f1_1_safety|add_friendship_f1_2_safety|rollback_friendship_(platform|f1_1_safety|f1_2_safety)|verify_friendship_(platform|f1_1|f1_2)_[a-zA-Z_]+)\.sql$/;
check('운영 적용 SQL(F1 · F1.1 · F1.2) 무변경 · 새 SQL = F1.3 파일만', touched.every((f) => !APPLIED.test(f)) && touched.filter((f) => /^supabase\//.test(f)).every((f) => /_f1_3_/.test(f)), touched.filter((f) => /^supabase\//.test(f)));

const total = passed + failures.length;
console.log(`FRIENDSHIP F11 verify: ${passed}/${total} PASS`);
if (failures.length) { console.log(`FAIL ${failures.length}`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
