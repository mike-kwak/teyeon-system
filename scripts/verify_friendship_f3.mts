/**
 * FRIENDSHIP F3 — 운영 콘솔 순수 규칙 · 접근 경로 검증(DB 미접속 · 가짜 client · 운영 데이터 생성 없음).
 *
 *   실행: node scripts/verify_friendship_f3.mts
 *
 *   A. 접근 경로(consolePath · adminAccess · AdminNavConfig) — 교류전 행사 콘솔만 로그인 진입 허용 · 다른 /admin 정책 무변경
 *   B. 행사 주소(slug) 규칙
 *   C. 대시보드 집계 · 준비 체크(서버 필수 / 권장) · LIVE 전환 가능 판정
 *   D. 코트 편집(실제 번호 · 중복 · split 그룹)
 *   E. 설정 · 대진 · 선수 잠금(F1 · F1.1 트리거 조건과 같음)
 *   F. 대진 보강 검증(같은 라운드 중복 차단 · 통계 · 원문 순서)
 *   G. 명단 붙여넣기 파서
 *   H. 설정 폼 → update_event patch(서울 시각 · 바뀐 키만)
 *   I. 회원 디렉터리(최소 컬럼 · 탈회 제외 · 계정 연결)
 *   J. 최근 행사 · 확정 정보 상수 · 직접 테이블 쓰기 없음
 */
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

register('./ts-resolve-hook.mjs', import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

const load = (p: string): Promise<any> => import(p);
const CP = await load('../lib/friendship/consolePath.ts');
const AA = await load('../lib/admin/adminAccess.ts');
const NAV = await load('../components/admin/AdminNavConfig.ts');
const AC = await load('../lib/friendship/adminConsole.ts');
const RP = await load('../lib/friendship/rosterParser.ts');
const MD = await load('../lib/friendship/memberDirectory.ts');
const PP = await load('../lib/friendship/pasteParser.ts');
const NM = await load('../lib/friendship/nameMatch.ts');

let passed = 0;
const failures: string[] = [];
let section = '';
const S = (n: string) => { section = n; };
const check = (name: string, cond: boolean, info: unknown = '') => {
  if (cond) passed += 1;
  else failures.push(`[${section}] ${name}${info !== '' ? ` — ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// ── 가짜 운영 payload(가상 이름 · 실제 운영 데이터 아님) ─────────────────────────
const CT = U(901), CM = U(902);
function player(n: number, name: string, club: string, group: string | null, active = true, stars = 0, member: string | null = null) {
  return { id: U(n), event_id: U(999), club_id: club, display_name: name, normalized_name: NM.normalizeName(name), member_id: member, star_level: stars, group_label: group, active, created_at: '', updated_at: '' };
}
function match(n: number, round: number, seq: number, group: string | null, t: number[], status = 'waiting', court: number | null = null) {
  return { id: U(500 + n), event_id: U(999), round, seq, group_label: group, kind: 'mixed', status, court_no: court, t1p1: U(t[0]), t1p2: U(t[1]), t2p1: U(t[2]), t2p2: U(t[3]),
    score1: status === 'complete' ? 6 : null, score2: status === 'complete' ? 2 : null, started_at: null, completed_at: null, version: 1, updated_by: null, created_at: '', updated_at: '' };
}
function payload(over: Record<string, any> = {}) {
  const base = {
    event: { id: U(999), slug: 'qa-fm', title: 'QA 교류전', status: 'draw', event_date: '2026-12-13', starts_at: '2026-12-13T01:00:00+00:00', venue: 'QA 코트',
      ops_mode: 'unified', win_score: null, tie_policy: null, club_score_rule: null, club_score_public: false, rules_text: null,
      banner_enabled: false, banner_text: null, banner_starts_at: null, banner_ends_at: null, version: 3, created_at: '', updated_at: '' },
    my_role: 'admin', is_full_admin: false, staff_role: 'admin',
    clubs: [{ id: CT, event_id: U(999), code: 'TEYEON', name: 'TEYEON', short_name: null, color: '#2563EB', logo_url: null, sort: 1, created_at: '', updated_at: '' },
      { id: CM, event_id: U(999), code: 'MINAMZ', name: 'MINAMZ', short_name: null, color: '#C24E19', logo_url: null, sort: 2, created_at: '', updated_at: '' }],
    courts: [{ event_id: U(999), court_no: 2, group_label: null, active: true, updated_at: '' }, { event_id: U(999), court_no: 5, group_label: null, active: true, updated_at: '' },
      { event_id: U(999), court_no: 7, group_label: null, active: false, updated_at: '' }],
    players: [player(1, '가선수', CT, 'A', true, 2, U(801)), player(2, '나선수', CT, 'A'), player(3, '다선수', CM, 'A'), player(4, '라선수', CM, 'A', true, 1),
      player(5, '마선수', CT, 'B'), player(6, '바선수', CT, 'B'), player(7, '사선수', CM, 'B'), player(8, '아선수', CM, 'B'), player(9, '자선수', CM, null, false)],
    matches: [match(1, 1, 1, 'A', [1, 3, 2, 4]), match(2, 1, 2, 'B', [5, 7, 6, 8])],
    ranking_all: [], ranking_groups: {}, club_scores: [], tick: 4,
  };
  return { ...base, ...over, event: { ...base.event, ...(over.event ?? {}) } };
}

// ═════════════════════════════════════════════════════════════════════════
S('A. 접근 경로');
{
  check('행사 콘솔 홈 → slug', CP.friendshipConsoleSlugFromPath('/admin/friendship/fm-2026') === 'fm-2026');
  check('행사 콘솔 하위 → slug', CP.friendshipConsoleSlugFromPath('/admin/friendship/fm-2026/draw') === 'fm-2026');
  check('/admin/friendship(목록) → 콘솔 아님', CP.friendshipConsoleSlugFromPath('/admin/friendship') === null);
  check('/admin/friendship/ → 콘솔 아님', CP.friendshipConsoleSlugFromPath('/admin/friendship/') === null);
  check('/admin/friendship/new(생성) → 콘솔 아님', CP.friendshipConsoleSlugFromPath('/admin/friendship/new') === null);
  check('/admin/friendshipx/a → 콘솔 아님(접두사 오인 방지)', CP.friendshipConsoleSlugFromPath('/admin/friendshipx/a') === null);
  check('/admin/friendship-x → 콘솔 아님', CP.friendshipConsoleSlugFromPath('/admin/friendship-x') === null);
  check('/admin/tournaments/friendship/x → 콘솔 아님', CP.friendshipConsoleSlugFromPath('/admin/tournaments/friendship/x') === null);
  check('/friendship/x(공개 경로) → 콘솔 아님', CP.friendshipConsoleSlugFromPath('/friendship/x') === null);
  check('잘못된 인코딩 → null(예외 없음)', CP.friendshipConsoleSlugFromPath('/admin/friendship/%E0%A4%A') === null);
  const ROLES = ['CEO', 'ADMIN', 'OPERATOR', 'FINANCE_MANAGER', 'MEMBER', 'GUEST', ''];
  for (const r of ROLES) check(`행사 콘솔 진입 허용(로그인 확인은 호출부) · role=${r || '없음'}`, AA.canAccessAdminRoute('/admin/friendship/fm-2026/players', r) === true);
  const full = (r: string) => r === 'CEO' || r === 'ADMIN';
  for (const r of ROLES) {
    // F1.2 정책 변경: 목록 경로는 로그인 사용자 '진입'만 허용(행사 운영진). 목록 데이터는 서버 RPC 가 권한별로 준다.
    check(`/admin/friendship 목록 = 진입 허용(F1.2 · 데이터는 RPC 권한) · ${r || '없음'}`, AA.canAccessAdminRoute('/admin/friendship', r) === true && AA.canAccessAdminRoute('/admin/friendship/', r) === true);
    check(`/admin/friendship/new 생성 = CEO/ADMIN 만 · ${r || '없음'}`, AA.canAccessAdminRoute('/admin/friendship/new', r) === full(r));
  }
  // 기존 /admin 정책 무회귀
  const FULL_ONLY = ['/admin', '/admin/tournaments', '/admin/tournaments/teyeon-open-2026/control', '/admin/teyeon-open', '/admin/lucky-vicky', '/admin/analytics', '/admin/stats', '/admin/guest-pass-defaults', '/admin/friendshipx', '/admin/friendship-old/x'];
  for (const p of FULL_ONLY) for (const r of ROLES) check(`무회귀 ${p} · ${r || '없음'}`, AA.canAccessAdminRoute(p, r) === full(r));
  for (const r of ROLES) {
    check(`무회귀 /admin/settings · ${r || '없음'}`, AA.canAccessAdminRoute('/admin/settings', r) === ['CEO', 'ADMIN', 'OPERATOR', 'FINANCE_MANAGER'].includes(r));
    check(`무회귀 /admin/guest-applications · ${r || '없음'}`, AA.canAccessAdminRoute('/admin/guest-applications', r) === ['CEO', 'ADMIN', 'OPERATOR'].includes(r));
    check(`무회귀 /admin/ranking(매니저 아님) · ${r || '없음'}`, AA.canAccessAdminRoute('/admin/ranking', r, { isRankingManager: false }) === (r === 'CEO'));
  }
  check('무회귀 /admin/ranking 매니저 MEMBER 허용', AA.canAccessAdminRoute('/admin/ranking', 'MEMBER', { isRankingManager: true }) === true);
  const ids = (role: string) => NAV.getVisibleAdminNavSections(role).flatMap((s: any) => s.items.map((i: any) => i.id));
  check('관리자 메뉴: CEO 에게 교류전 메뉴', ids('CEO').includes('friendship'));
  check('관리자 메뉴: OPERATOR 에게 교류전 메뉴 없음', !ids('OPERATOR').includes('friendship'));
  check('관리자 메뉴: MEMBER 에게 메뉴 없음', ids('MEMBER').length === 0);
  check('예약 slug = new', CP.FRIENDSHIP_RESERVED_SLUGS.has('new') && AC.RESERVED_SLUGS === CP.FRIENDSHIP_RESERVED_SLUGS);
  // 미들웨어 · 레이아웃이 같은 판정을 쓴다(정적 확인)
  const mw = fs.readFileSync('middleware.ts', 'utf8');
  check('middleware 는 canAccessAdminRoute 단일 판정 사용 · 로그인 없으면 차단 유지', /canAccessAdminRoute\(request\.nextUrl\.pathname/.test(mw) && /if \(!user\)/.test(mw));
  const layout = fs.readFileSync('app/admin/layout.tsx', 'utf8');
  check('admin layout: 콘솔 경로만 자체 Shell · 로그인 redirect effect 유지', /isFriendshipEventConsolePath\(pathname\)\) return <>\{children\}<\/>/.test(layout) && /if \(!allowed\) router\.replace\('\/'\)/.test(layout));
}

// ═════════════════════════════════════════════════════════════════════════
S('B. 행사 주소');
{
  check('정상', eq(AC.checkSlug('friendship-match-2026'), { ok: true, slug: 'friendship-match-2026' }));
  check('대문자 · 공백 → 정리 후 판정', AC.checkSlug(' FM 2026 ').ok && AC.checkSlug(' FM 2026 ').slug === 'fm-2026');
  check('빈 값', AC.checkSlug('').reason === 'empty');
  check('2자 → length', AC.checkSlug('ab').reason === 'length');
  check('61자 → length', AC.checkSlug('a'.repeat(61)).reason === 'length');
  check('하이픈 시작 → format', AC.checkSlug('-abc').reason === 'format');
  check('하이픈 연속 → format', AC.checkSlug('ab--c').reason === 'format');
  check('한글 → format', AC.checkSlug('교류전').reason === 'format');
  check('new → reserved', AC.checkSlug('new').reason === 'reserved');
  check('SQL 규칙과 같은 정규식', String(AC.SLUG_RE) === String(/^[a-z0-9]+(-[a-z0-9]+)*$/));
  const sql = fs.readFileSync('supabase/friendship/add_friendship_platform.sql', 'utf8');
  check('SQL check 문자열과 일치', sql.includes("slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 60"));
}

// ═════════════════════════════════════════════════════════════════════════
S('C. 집계 · 준비 체크');
{
  const p = payload();
  const c = AC.consoleCounts(p);
  check('활성 선수 8 · 비활성 1', c.players.active === 8 && c.players.inactive === 1);
  check('클럽별 TY 4 · MZ 4', c.players.byClub.TEYEON === 4 && c.players.byClub.MINAMZ === 4);
  check('회원 연결 1', c.players.linked === 1);
  check('활성 코트 = 실제 번호 2 · 5(비활성 7 제외)', eq(c.courts.activeNos, [2, 5]));
  check('경기 2 · 대기 2 · 라운드 1', c.matches.total === 2 && c.matches.waiting === 2 && c.matches.rounds === 1);
  let r = AC.eventReadiness(p);
  const req = (k: string) => r.items.find((i: any) => i.key === k);
  check('규칙 미정 → 서버 필수 2건 실패(승리 점수 · 동점)', r.requiredFailing === 2 && req('win_score').state === 'fail' && req('tie_policy').state === 'fail');
  check('LIVE 전환 불가', r.canGoLive === false);
  check('클럽 스코어 규칙은 권장(전환 막지 않음)', req('club_rule').level === 'recommended');
  check('운영 방식은 정보 항목(기본값 확인 안내)', req('ops_mode').level === 'info' && /기본값/.test(req('ops_mode').detail));
  r = AC.eventReadiness(payload({ event: { win_score: 6, tie_policy: 'reject' } }));
  check('규칙 설정 + 대진 상태 → 전환 가능', r.requiredFailing === 0 && r.canGoLive === true);
  r = AC.eventReadiness(payload({ event: { win_score: 6, tie_policy: 'reject', status: 'roster' } }));
  check('명단 상태면 조건 충족해도 바로 LIVE 불가(한 단계씩)', r.canGoLive === false);
  r = AC.eventReadiness(payload({ event: { win_score: 6, tie_policy: 'reject' }, courts: [] }));
  check('활성 코트 없음 → 필수 실패', r.items.find((i: any) => i.key === 'courts').state === 'fail' && !r.canGoLive);
  r = AC.eventReadiness(payload({ event: { win_score: 6, tie_policy: 'reject' }, matches: [match(1, 1, 1, 'A', [1, 3, 2, 4], 'cancelled')] }));
  check('대기 경기 없음(취소만) → 필수 실패', r.items.find((i: any) => i.key === 'waiting').state === 'fail');
  r = AC.eventReadiness(payload({ event: { win_score: 6, tie_policy: 'reject', ops_mode: 'split' } }));
  check('split · 코트에 그룹 없음 → 그룹 · 코트 정합 실패', r.items.find((i: any) => i.key === 'split_groups').state === 'fail' && /코트 없는 그룹 A·B/.test(r.items.find((i: any) => i.key === 'split_groups').detail));
  const splitOk = payload({ event: { win_score: 6, tie_policy: 'reject', ops_mode: 'split' }, courts: [
    { event_id: U(999), court_no: 2, group_label: 'A', active: true, updated_at: '' }, { event_id: U(999), court_no: 5, group_label: 'B', active: true, updated_at: '' }] });
  r = AC.eventReadiness(splitOk);
  check('split · 조별 코트 있음 → 전환 가능', r.canGoLive === true, r.items.filter((i: any) => i.state === 'fail'));
  r = AC.eventReadiness(payload({ event: { win_score: 6, tie_policy: 'reject', ops_mode: 'split' }, courts: splitOk.courts, matches: [match(1, 1, 1, null, [1, 3, 2, 4])] }));
  check('split · 그룹 없는 경기 → 실패', r.items.find((i: any) => i.key === 'split_groups').state === 'fail');
  r = AC.eventReadiness(p, { staffCount: 0 });
  check('운영진 0명 → 권장 경고만', r.items.find((i: any) => i.key === 'staff').state === 'warn');
  check('운영진 조회 실패(null) → 항목 생략', !AC.eventReadiness(p, { staffCount: null }).items.some((i: any) => i.key === 'staff'));
  check('권한 표시: is_full_admin → 전체 관리자', AC.consoleRoleOf({ my_role: 'admin', is_full_admin: true }) === 'full');
  check('권한 표시: F1 서버(is_full_admin 없음) → my_role', AC.consoleRoleOf({ my_role: 'scorer' }) === 'scorer');
  check('scorer 는 관리 불가', !AC.canManageConsole('scorer') && AC.canManageConsole('admin') && AC.canManageConsole('full'));
}

// ═════════════════════════════════════════════════════════════════════════
S('D. 코트 편집');
{
  let r = AC.checkCourtDrafts([{ court_no: '3', group: null, active: true }, { court_no: '7', group: null, active: true }, { court_no: '12', group: null, active: false }], 'unified');
  check('실제 번호 그대로(3 · 7 · 12 — 순서 번호 아님)', r.ok && eq(r.courts.map((x: any) => x.court_no), [3, 7, 12]));
  check('비활성 유지', r.courts[2].active === false);
  r = AC.checkCourtDrafts([{ court_no: '3', group: null, active: true }, { court_no: '03', group: null, active: true }], 'unified');
  check('같은 번호(03=3) → 중복', !r.ok && r.issues[0].code === 'duplicate_no');
  r = AC.checkCourtDrafts([{ court_no: '0', group: null, active: true }], 'unified');
  check('0 → 범위 오류', !r.ok && r.issues[0].code === 'invalid_no');
  r = AC.checkCourtDrafts([{ court_no: '21', group: null, active: true }], 'unified');
  check('21 → 범위 오류', !r.ok);
  r = AC.checkCourtDrafts([{ court_no: '', group: null, active: true }], 'unified');
  check('빈 번호 → 오류', !r.ok);
  r = AC.checkCourtDrafts([], 'unified');
  check('코트 0개 → 오류', !r.ok);
  r = AC.checkCourtDrafts([{ court_no: '1', group: 'A', active: true }, { court_no: '4', group: null, active: true }], 'split');
  check('split · 그룹 없는 활성 코트 → 경고(저장 가능)', r.ok && r.warnings.length === 1 && r.warnings[0].code === 'split_no_group');
  check('그룹 유지', r.courts[0].group === 'A' && r.courts[1].group === null);
  check('payload → 편집 초안(활성 · 번호순)', eq(AC.courtDraftsFromPayload(payload()), [{ court_no: '2', group: null, active: true }, { court_no: '5', group: null, active: true }]));
  check('진행 중 코트', eq(Array.from(AC.playingCourtNos(payload({ matches: [match(1, 1, 1, 'A', [1, 3, 2, 4], 'playing', 5)] }))), [5]));
}

// ═════════════════════════════════════════════════════════════════════════
S('E. 잠금');
{
  let l = AC.settingLocks(payload());
  check('대기만 → 잠금 없음', !l.opsMode && !l.rules && !l.clubRule && !l.archived && !l.setupClosed);
  l = AC.settingLocks(payload({ matches: [match(1, 1, 1, 'A', [1, 3, 2, 4], 'playing', 2)] }));
  check('진행 중 경기 → 운영 방식 잠금', l.opsMode && !l.rules);
  l = AC.settingLocks(payload({ matches: [match(1, 1, 1, 'A', [1, 3, 2, 4], 'complete')] }));
  check('완료 경기 → 승리 점수 · 동점 잠금', l.rules && !l.opsMode);
  check('공개 중 → 계산 규칙 잠금', AC.settingLocks(payload({ event: { club_score_public: true } })).clubRule);
  check('finished → 설정 닫힘', AC.settingLocks(payload({ event: { status: 'finished' } })).setupClosed);
  check('archived → 보관 잠금', AC.settingLocks(payload({ event: { status: 'archived' } })).archived);
  check('대진 교체: draw · 진행 0 → 허용', AC.drawReplaceState(payload()).allowed);
  check('대진 교체: live → 불가', !AC.drawReplaceState(payload({ event: { status: 'live' } })).allowed);
  check('대진 교체: 완료 경기 있음 → 불가(진행 · 완료 수 안내)', /1건/.test(AC.drawReplaceState(payload({ matches: [match(1, 1, 1, 'A', [1, 3, 2, 4], 'complete')] })).reason ?? ''));
  check('대진 교체: draft 허용 · finished 불가', AC.drawReplaceState(payload({ event: { status: 'draft' } })).allowed && !AC.drawReplaceState(payload({ event: { status: 'finished' } })).allowed);
  const p = payload({ matches: [match(1, 1, 1, 'A', [1, 3, 2, 4]), match(2, 1, 2, 'B', [5, 7, 6, 8], 'complete')] });
  let pl = AC.playerLocks(p.players[0], p.matches);
  check('대기 경기 선수 → 비활성화만 잠금 · 그룹 A 고정', pl.deactivate && !pl.club && !pl.group && pl.groupFixedTo === 'A' && /대기 경기/.test(pl.reason ?? ''));
  pl = AC.playerLocks(p.players[4], p.matches);
  check('완료 경기 선수 → 소속 · 그룹 · 비활성 잠금', pl.club && pl.group && pl.deactivate && /소속/.test(pl.reason ?? ''));
  pl = AC.playerLocks(p.players[8], p.matches);
  check('경기 없는 비활성 선수 → 잠금 없음', !pl.club && !pl.group && !pl.deactivate && pl.reason === null);
  pl = AC.playerLocks({ id: U(3), active: true }, [match(1, 1, 1, 'A', [1, 3, 2, 4], 'cancelled')]);
  check('취소 경기만 → 잠금 없음', !pl.deactivate);
}

// ═════════════════════════════════════════════════════════════════════════
S('F. 대진 보강 검증');
{
  const p = payload();
  const players = NM.playersFromAdminPayload(p);
  const v = (text: string, extra: Record<string, unknown> = {}) => NM.validateDraw(PP.parseDrawPaste(text), players, { kindMode: 'from_text', seqMode: 'as_written', opsMode: 'unified', ...extra });
  let val = v('1라운드\n1. 가선수 다선수 vs 나선수 라선수\n2. 마선수 사선수 vs 바선수 아선수');
  let rv = AC.reviewDraw(val, players);
  check('정상 대진 → 저장 가능', rv.canSave && rv.blockers.length === 0, rv.blockers);
  check('통계: 2경기 · R1 · 선수 8명 · 배정 없음 0(비활성 제외)', rv.stats.matches === 2 && eq(rv.stats.rounds, [1]) && rv.stats.perPlayer.length === 8 && rv.stats.unassigned.length === 0);
  check('클럽별 출전 TY 4 · MZ 4', rv.stats.byClub.TEYEON === 4 && rv.stats.byClub.MINAMZ === 4);
  val = v('1라운드\n1. 가선수 다선수 vs 나선수 라선수\n2. 가선수 사선수 vs 바선수 아선수');
  rv = AC.reviewDraw(val, players);
  check('F2 에서는 경고(같은 라운드 중복)', val.canSave === true && val.warnings.some((w: any) => w.code === 'player_twice_in_round'));
  check('F3 에서는 저장 차단으로 승격', !rv.canSave && rv.blockers.some((b: any) => b.code === 'player_twice_in_round') && !rv.warnings.some((w: any) => w.code === 'player_twice_in_round'));
  val = v('1라운드\n1. 가선수 다선수 vs 나선수 라선수\n2라운드\n2. 가선수 사선수 vs 바선수 아선수');
  check('다른 라운드면 중복 아님', AC.reviewDraw(val, players).canSave);
  val = v('1라운드\n1. 가선수 다선수 vs 나선수 라선수');
  rv = AC.reviewDraw(val, players);
  check('배정 없는 활성 선수 4명 표시(경고 정보)', rv.stats.unassigned.length === 4 && rv.canSave);
  val = v('1라운드\n1. 가선수 다선수 vs 나선수 자선수');
  check('비활성 선수 → 차단(F2 그대로)', !AC.reviewDraw(val, players).canSave);
  val = v('1라운드\n1. 가선수 다선수 vs 나선수 없는선수');
  check('미등록 선수 → 차단 · 자동 생성 없음', !AC.reviewDraw(val, players).canSave && val.names.some((n: any) => n.status === 'unmatched'));
  val = v('3라운드\n9. 가선수 다선수 vs 나선수 라선수\n1라운드\n4. 마선수 사선수 vs 바선수 아선수');
  const built = NM.buildDrawPayload(val);
  check('원문 순서 그대로(R3 #9 → R1 #4, 재정렬 없음)', built.ok && eq(built.matches.map((m: any) => [m.round, m.seq]), [[3, 9], [1, 4]]));
  check('모든 차단 · 경고 코드에 한국어 문구', [...Object.keys(AC.DRAW_CODE_TEXT)].length >= 20 && ['player_twice_in_round', 'unparsed_lines', 'duplicate_seq', 'unresolved_player'].every((k) => !!AC.DRAW_CODE_TEXT[k]));
}

// ═════════════════════════════════════════════════════════════════════════
S('G. 명단 붙여넣기');
{
  const r = RP.parseRosterPaste('김선수 ★★ A\n이선수 ★ B\n박선수\n\n황보 예준 A\n황보예준 B\n최선수 ★★★ A\n정선수 AB조\n강선수 ☆\n★★ A\n서선수★\n윤선수 a조\n임선수 B ★\n' + '가'.repeat(31));
  const L = (n: number) => r.lines.find((l: any) => l.lineNo === n);
  check('빈 줄 무시', r.ignored === 1);
  check('이름 ★★ A', L(1).name === '김선수' && L(1).stars === 2 && L(1).group === 'A' && !L(1).issues.length);
  check('이름 ★ B', L(2).stars === 1 && L(2).group === 'B');
  check('이름만', L(3).name === '박선수' && L(3).stars === 0 && L(3).group === null && !L(3).issues.length);
  check('공백 있는 이름 유지(황보 예준)', L(5).name === '황보 예준');
  check('정규화 후 같은 이름 → 명단 내 중복(5번 줄과 같은 이름)', L(6).issues.some((i: any) => i.code === 'duplicate_in_batch' && /5번 줄/.test(i.detail)));
  check('★★★ → 등급 오류(자동 보정 없음)', L(7).issues.some((i: any) => i.code === 'invalid_stars'));
  check('AB조 → 그룹 오류', L(8).issues.some((i: any) => i.code === 'invalid_group'));
  check('☆ → 등급 오류', L(9).issues.some((i: any) => i.code === 'invalid_stars'));
  check('이름 없이 ★★ A → 빈 이름', L(10).issues.some((i: any) => i.code === 'empty_name'));
  check('이름에 붙은 별(서선수★)', L(11).name === '서선수' && L(11).stars === 1);
  check('소문자 a조 → A', L(12).group === 'A');
  check('순서 무관(B ★)', L(13).name === '임선수' && L(13).group === 'B' && L(13).stars === 1);
  check('31자 → 이름 길이 오류', L(14).issues.some((i: any) => i.code === 'name_too_long'));
  const ex = RP.parseRosterPaste('김민준 B\n새선수', [{ displayName: '김 민준', normalizedName: '김민준', clubCode: 'TEYEON' }]);
  check('기존 선수와 같은 이름(공백 무시) → 이미 등록(소속 표시)', ex.lines[0].issues.some((i: any) => i.code === 'duplicate_existing' && /TEYEON 김 민준/.test(i.detail)) && !ex.lines[1].issues.length);
  check('집계: 추가 가능 · 오류 수', ex.okCount === 1 && ex.errorCount === 1);
  const nfd = RP.parseRosterPaste('김선수 A'.normalize('NFD') + '\n' + '김선수 B');
  check('NFD(맥) 입력도 같은 이름으로 판정', nfd.lines[1].issues.some((i: any) => i.code === 'duplicate_in_batch'));
  const zw = RP.parseRosterPaste('​이선수 ★ A');
  check('보이지 않는 문자 · 특수 공백 정리', zw.lines[0].name === '이선수' && zw.lines[0].stars === 1 && zw.lines[0].group === 'A');
  check('한 글자 이름 A 는 이름(그룹 오인 없음)', RP.parseRosterPaste('A').lines[0].name === 'A');
  check('모든 issue 에 문구', Object.keys(RP.ROSTER_ISSUE_TEXT).length === 6);
}

// ═════════════════════════════════════════════════════════════════════════
S('H. 설정 폼 → patch');
{
  const e = payload().event;
  const base = AC.formFromEvent(e);
  check('기존 starts_at → 서울 시각 10:00 로 표시', base.start_time === '10:00' && base.event_date === '2026-12-13');
  let r = AC.buildEventPatch(base, { ...base });
  check('변경 없음 → 빈 patch', eq(r.patch, {}) && !Object.keys(r.errors).length);
  r = AC.buildEventPatch(base, { ...base, start_time: '09:30' });
  check('시각만 변경 → +09:00 ISO', eq(r.patch, { starts_at: '2026-12-13T09:30:00+09:00' }));
  r = AC.buildEventPatch(base, { ...base, event_date: '2026-12-14' });
  check('날짜만 변경 → 날짜 + 같은 시각 새 날짜로(서버 일치 규칙 유지)', eq(r.patch, { event_date: '2026-12-14', starts_at: '2026-12-14T10:00:00+09:00' }));
  r = AC.buildEventPatch(base, { ...base, start_time: '' });
  check('시각 지우기 → starts_at null', eq(r.patch, { starts_at: null }));
  r = AC.buildEventPatch({ ...base, event_date: '', start_time: '' }, { ...base, event_date: '', start_time: '10:00' });
  check('날짜 없이 시각 → 오류 · patch 없음', !!r.errors.start_time && !('starts_at' in r.patch));
  r = AC.buildEventPatch(base, { ...base, title: '  새 제목  ' });
  check('행사명 앞뒤 공백 제거', r.patch.title === '새 제목');
  r = AC.buildEventPatch(base, { ...base, title: '   ' });
  check('빈 행사명 → 오류', !!r.errors.title);
  r = AC.buildEventPatch(base, { ...base, venue: '' });
  check('장소 비우기 → null', r.patch.venue === null);
  r = AC.buildEventPatch(base, { ...base, win_score: 6, tie_policy: 'reject', ops_mode: 'split', club_score_rule: 'club_battle_only' });
  check('정책 값은 운영자가 고른 것만(바뀐 키만)', eq(Object.keys(r.patch).sort(), ['club_score_rule', 'ops_mode', 'tie_policy', 'win_score']));
  r = AC.buildEventPatch(base, { ...base, win_score: 120 });
  check('승리 점수 100 이상 → 오류', !!r.errors.win_score);
  r = AC.buildEventPatch({ ...base, win_score: 6 }, { ...base, win_score: null });
  check('승리 점수 미정으로 되돌리기 → null 전송', r.patch.win_score === null);
  check('기본값을 넣지 않음(미정은 null 유지)', base.win_score === null && base.tie_policy === null && base.club_score_rule === null);
  check('바뀐 키 목록', eq(AC.changedKeys(base, { ...base, venue: 'x', club_score_public: true }), ['venue', 'club_score_public']));
  check('patch 키는 서버 allowed 안에서만', [...new Set(Object.keys(AC.buildEventPatch(base, { ...base, title: 'x', event_date: '2026-12-20', start_time: '08:00', venue: 'v', rules_text: 'r', ops_mode: 'split', win_score: 7, tie_policy: 'exclude', club_score_rule: 'per_player_team_games', club_score_public: true }).patch))]
    .every((k) => ['title', 'event_date', 'starts_at', 'venue', 'rules_text', 'ops_mode', 'win_score', 'tie_policy', 'club_score_rule', 'club_score_public'].includes(k)));
}

// ═════════════════════════════════════════════════════════════════════════
S('I. 회원 디렉터리');
{
  const rows = [
    { id: U(1), nickname: '나회원', role: '회원', auth_user_id: U(101) },
    { id: U(2), nickname: '가회원', role: null, auth_user_id: null },
    { id: U(3), nickname: '다탈회', role: '탈회', auth_user_id: U(103) },
    { id: U(4), nickname: '라임원', role: 'CEO, 재무', auth_user_id: U(104) },
    { id: U(5), nickname: '  ', role: '회원', auth_user_id: null },
    { id: U(6), nickname: '마겸직', role: '총무, 탈회', auth_user_id: U(106) },
  ];
  const list = MD.toDirectoryMembers(rows);
  check('탈회 제외(다중 역할 포함) · 닉네임 없는 행 제외 · 이름순', eq(list.map((m: any) => m.nickname), ['가회원', '나회원', '라임원']));
  check('계정 연결 여부 보존(없으면 null)', list[0].authUserId === null && list[1].authUserId === U(101));
  check('memberId 와 authUserId 를 섞지 않음', list[1].memberId === U(1) && list[1].authUserId === U(101));
  check('검색: 공백 · 대소문자 무시 부분 일치', eq(MD.searchDirectory(list, ' 나 회 ').map((m: any) => m.nickname), ['나회원']));
  check('조회 컬럼 = id · nickname · role · auth_user_id(이메일 · 전화 · 생년 없음)', MD.DIRECTORY_COLUMNS === 'id, nickname, role, auth_user_id' && !/email|phone|나이|member_number/.test(MD.DIRECTORY_COLUMNS));
  const calls: any[] = [];
  const mk = (resp: any) => ({ from: (t: string) => ({ select: (c: string) => ({ eq: (k: string, v: string) => ({ order: (o: string) => { calls.push({ t, c, k, v, o }); return Promise.resolve(resp); } }) }) }) });
  let r = await MD.fetchFriendshipMemberDirectory(mk({ data: rows, error: null }));
  check('members 테이블 · 클럽 한정 · 닉네임순', r.ok && calls[0].t === 'members' && calls[0].k === 'club_id' && calls[0].v === MD.FRIENDSHIP_HOME_CLUB_ID && calls[0].o === 'nickname');
  check('조회 결과 3명', r.ok && r.members.length === 3);
  r = await MD.fetchFriendshipMemberDirectory(mk({ data: null, error: { code: '42501', message: 'permission denied for table members' } }));
  check('권한 거부 → 오류(우회 없음 · 빈 목록으로 위장 안 함)', !r.ok && /권한/.test(r.message));
  r = await MD.fetchFriendshipMemberDirectory(mk({ data: 'x', error: null }));
  check('형식 이상 → 오류', !r.ok);
  const KG = await load('../lib/kdk/manualMemberGate.ts');
  check('KDK 회원 게이트 재사용: 0명 → EMPTY(저장 차단)', KG.getManualMemberGate({ isLoading: false, isError: false, memberCount: 0 }).kind === 'EMPTY');
}

// ═════════════════════════════════════════════════════════════════════════
S('J. 최근 행사 · 확정 정보 · 쓰기 경로');
{
  let list = AC.pushRecentEvent([], { slug: 'a-1', title: 'A', openedAt: 't1' });
  list = AC.pushRecentEvent(list, { slug: 'b-2', title: 'B', openedAt: 't2' });
  list = AC.pushRecentEvent(list, { slug: 'a-1', title: 'A2', openedAt: 't3' });
  check('최근 행사: 최신 앞 · 같은 주소 1개', eq(list.map((x: any) => x.slug), ['a-1', 'b-2']) && list[0].title === 'A2');
  for (let i = 0; i < 12; i += 1) list = AC.pushRecentEvent(list, { slug: `ev-${i}`, title: 'x', openedAt: '' });
  check('최대 8개', list.length === AC.RECENT_EVENTS_MAX);
  check('손상된 저장값 → 빈 목록', eq(AC.parseRecentEvents('{bad'), []) && eq(AC.parseRecentEvents('[{"slug":"Bad Slug","title":"x"}]'), []));
  check('확정 정보: 행사명 · 날짜 · 10시 · 장소', AC.FM2026_PREFILL.title === 'FRIENDSHIP MATCH 2026' && AC.FM2026_PREFILL.date === '2026-12-13' && AC.FM2026_PREFILL.time === '10:00' && AC.FM2026_PREFILL.venue === 'SK 소정 테니스장');
  check('확정 정보에 미확정 정책 없음', !Object.keys(AC.FM2026_PREFILL).some((k) => /win|tie|club|ops|court|player|score/i.test(k)));
  check('확정 slug 제안값도 규칙 통과', AC.checkSlug(AC.FM2026_PREFILL.slug).ok);
  check('참가 클럽 = TEYEON · MINAMZ · 브랜드 색', eq(AC.PRESET_CLUBS.map((c: any) => [c.code, c.color]), [['TEYEON', '#2563EB'], ['MINAMZ', '#C24E19']]));
  // 화면 코드가 테이블을 직접 쓰지 않는다 · 쓰기는 F2 서비스만
  const dir = 'components/friendship/admin';
  const files = fs.readdirSync(dir).map((f) => path.join(dir, f));
  const pages = ['app/admin/friendship/page.tsx', 'app/admin/friendship/new/page.tsx', ...fs.readdirSync('app/admin/friendship/[slug]', { recursive: true } as any)
    .map((f: any) => path.join('app/admin/friendship/[slug]', String(f))).filter((f: string) => f.endsWith('.tsx'))];
  const all = [...files, ...pages].map((f) => [f, fs.readFileSync(f, 'utf8')] as const);
  // 테이블 직접 접근 = .from('테이블') · insert/update/upsert/delete 체인. (Array.from 은 제외)
  const DIRECT = /\.from\(\s*['"`]|\.insert\(|\.upsert\(|\.update\(\s*\{|\.delete\(\s*\)/;
  check('화면 코드에 테이블 직접 조회 · 쓰기 없음', all.every(([, s]) => !DIRECT.test(s)), all.filter(([, s]) => DIRECT.test(s)).map(([f]) => f));
  check('화면 코드에 직접 rpc 호출 없음(서비스 경유)', all.every(([, s]) => !/\.rpc\(/.test(s)));
  // 자동 재전송 = 타이머로 쓰기 함수를 다시 부르는 코드. 주석의 '재시도하지 않는다'는 제외.
  //   F4: 경과 시간 표시용 시계(setInterval(() => setNow(Date.now()), …))만 허용 — 그 밖의 setInterval 은 금지.
  const CLOCK_ONLY = /setInterval\(\s*\(\)\s*=>\s*setNow\(Date\.now\(\)\)\s*,/g;
  check('화면 코드에 타이머 재전송 없음', all.every(([, s]) => !/setTimeout\([^)]*(?:upsert|replace|update|create|setFriendship|save|startFriendship|completeFriendship|returnFriendship|amendFriendship)/i.test(s)
    && !/setInterval\(/.test(s.replace(CLOCK_ONLY, ''))), all.filter(([, s]) => /setInterval\(/.test(s.replace(CLOCK_ONLY, ''))).map(([f]) => f));
  check('KDK · OPEN 코드 import 없음(회원 게이트 · 탈회 판정 순수 함수만)', all.every(([, s]) => !/@\/lib\/tournaments|@\/components\/kdk|@\/lib\/kdk\/(?!manualMemberGate)/.test(s)));
}

const total = passed + failures.length;
console.log(`FRIENDSHIP F3 verify: ${passed}/${total} PASS`);
if (failures.length) {
  console.log(`FAIL ${failures.length}`);
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
