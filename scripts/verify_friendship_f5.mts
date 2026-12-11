/**
 * FRIENDSHIP F5 — 공개 참가자 화면 규칙 검증(DB 미접속 · 순수 함수 + 소스 검사).
 *
 *   실행: node scripts/verify_friendship_f5.mts
 *
 *   A. 선수 · 클럽 · 검색 · 그룹(실제 데이터가 있을 때만) · 동명이인
 *   B. MY MATCH — NOW(진행) · NEXT(대진 순서 첫 대기) · 일정 · 서버 순위 그대로 · 상태 변화(대기→진행→완료 · 복귀 · 정정 · 취소)
 *   C. 선택 기억 — 행사별 키 · 명단에 없는 선수는 무시
 *   D. LIVE — 실제 코트 번호(비연속) · 진행/종료/빈 코트 · 그룹 필터 · 대기 순서 · 최근 완료 · 경과(신뢰 가능한 값만)
 *   E. HOME · 결과 — 상태별 CTA · 종료 판정 · TOP 3(서버 순위 · 동순위) · 진행률 · 날짜 표시
 *   F. 공개 경로 · 보안 코드 규칙 — 공개 RPC 만 · 관리자 · 쓰기 RPC · 테이블 직접 조회 없음 · 전역 정책 파일 무변경 · 하드코딩 없음
 *   G. Realtime · 데이터 공급 규칙(Provider 1곳 · 행사별 구독 · debounce · null 이면 데이터 제거 · 역행 방지 · 정리)
 */
import { register } from 'node:module';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

register('./ts-resolve-hook.mjs', import.meta.url);
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'fixture-anon-key';

const load = (p: string): Promise<any> => import(p);
const PM = await load('../lib/friendship/publicModel.ts');
const RK = await load('../lib/friendship/ranking.ts');
const CP = await load('../lib/friendship/consolePath.ts');
const BN = await load('../lib/navigation/bottomNavPolicy.ts');
const SP = await load('../lib/navigation/shellPolicy.ts');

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
type Over = Record<string, any>;

function payload(o: { status?: string; courts?: Array<[number, string | null]>; matches?: Over[]; groups?: boolean; ranking?: any; clubScores?: any } = {}) {
  const players = Array.from({ length: 16 }, (_, i) => ({
    id: P(i + 1), name: i === 0 ? '남궁민수아라비안나이트' : i === 9 ? '김하늘' : i === 10 ? '김 하늘' : `선수${i + 1}`,
    club: i % 2 ? 'MINAMZ' : 'TEYEON', stars: (i % 3) as 0 | 1 | 2, group: o.groups === false ? null : (i < 8 ? 'A' : 'B'),
  }));
  const matches = (o.matches ?? []).map((m, k) => ({
    id: m.id ?? `m${k + 1}`, round: m.round ?? 1, seq: m.seq ?? k + 1, group: m.group ?? null, kind: m.kind ?? 'mixed',
    status: m.status ?? 'waiting', court: m.court ?? null, team1: [P(m.p[0]), P(m.p[1])], team2: [P(m.p[2]), P(m.p[3])],
    score1: m.s1 ?? null, score2: m.s2 ?? null, started_at: m.startedAt ?? null, completed_at: m.completedAt ?? null,
  }));
  return {
    event: { event_id: 'ev-1', slug: 'fm', title: 'T', status: o.status ?? 'live', event_date: '2026-12-13', starts_at: '2026-12-13T01:00:00+00:00', venue: 'V',
      ops_mode: o.groups === false ? 'unified' : 'split', win_score: 6, rules_text: null, club_score_public: !!o.clubScores, club_score_configured: !!o.clubScores, version: 3 },
    clubs: [{ code: 'MINAMZ', name: 'MINAMZ', short_name: null, color: '#C24E19', logo_url: null }, { code: 'TEYEON', name: 'TEYEON', short_name: null, color: '#2563EB', logo_url: null }],
    courts: (o.courts ?? [[1, 'A'], [3, 'A'], [7, 'B'], [11, 'B']]).map(([n, g]) => ({ court_no: n, group_label: g })),
    players, matches,
    ranking: o.ranking ?? { all: [], groups: {} },
    ...(o.clubScores ? { club_scores: o.clubScores } : {}),
  } as any;
}

// ═══ A ═══
S('A. 선수');
{
  const p = payload();
  check('클럽 계열: TEYEON=ty · MINAMZ=mz · 그 밖 other', PM.clubSide('TEYEON') === 'ty' && PM.clubSide('minamz') === 'mz' && PM.clubSide('XYZ') === 'other');
  check('배지 TY · MN(공식 약칭 · 색만으로 구분하지 않음)', PM.clubBadge('TEYEON') === 'TY' && PM.clubBadge('MINAMZ') === 'MN' && PM.clubBadge('ABC') === 'AB');
  check('별: ★★ · ★ · 없음(star_level 그대로)', PM.starText(2) === '★★' && PM.starText(1) === '★' && PM.starText(0) === '' && PM.starText(null) === '');
  check('이름 검색: 공백 · 대소문자 무시', PM.searchPlayers(p.players, '김하늘').length === 2 && PM.searchPlayers(p.players, '라비안').length === 1 && PM.searchPlayers(p.players, '').length === 16);
  check('동명이인(공백 차이 포함) 표시', PM.duplicateNameIds(p.players).has(P(10)) && PM.duplicateNameIds(p.players).has(P(11)) && !PM.duplicateNameIds(p.players).has(P(1)));
  const pc = PM.playerCounts(p.players);
  check('인원: 전체 · 클럽별 · 그룹별', pc.total === 16 && pc.byClub.TEYEON === 8 && pc.byClub.MINAMZ === 8 && pc.byGroup.A === 8);
  check('그룹: 실제 데이터에 있을 때만', eq(PM.eventGroups(p), ['A', 'B']) && eq(PM.eventGroups(payload({ groups: false, courts: [[2, null], [5, null]] })), []));
}

// ═══ B ═══
S('B. MY MATCH');
{
  const base = [
    { seq: 1, round: 1, status: 'complete', court: 1, p: [1, 3, 2, 4], s1: 6, s2: 3, completedAt: '2026-12-13T01:20:00Z' },
    { seq: 2, round: 1, status: 'complete', court: 3, p: [5, 7, 6, 8], s1: 2, s2: 6, completedAt: '2026-12-13T01:25:00Z' },
    { seq: 3, round: 2, status: 'playing', court: 7, p: [1, 5, 2, 6], startedAt: '2026-12-13T01:40:00Z' },
    { seq: 4, round: 2, status: 'waiting', p: [3, 7, 4, 8] },
    { seq: 6, round: 3, status: 'waiting', p: [1, 7, 3, 5] },
    { seq: 5, round: 3, status: 'waiting', p: [2, 8, 4, 6] },
  ];
  const ranking = { all: [{ player_id: P(1), display_name: 'x', club: 'TEYEON', star_level: 0, group_label: 'A', games: 1, wins: 1, losses: 0, points_for: 6, points_against: 3, diff: 3, rank: 2 }],
    groups: { A: [{ player_id: P(1), display_name: 'x', club: 'TEYEON', star_level: 0, group_label: 'A', games: 1, wins: 1, losses: 0, points_for: 6, points_against: 3, diff: 3, rank: 1 }] } };
  const p = payload({ matches: base, ranking });
  const v = PM.myMatchView(p, P(1));
  check('NOW = 진행 경기(#3 · 7번 코트)', v.now?.seq === 3 && v.now?.court === 7);
  check('NEXT = 대진 순서 첫 대기(#6 R3) — 배열 순서가 아니라 round,seq', v.next?.seq === 6);
  check('일정 = 내 경기만 · round,seq 순', eq(v.schedule.map((m: any) => m.seq), [1, 3, 6]));
  check('집계: 전체 3 · 완료 1 · 진행 1 · 대기 1', eq(v.counts, { total: 3, complete: 1, playing: 1, waiting: 1 }));
  check('순위 = 서버 행 그대로(전체 2위 · A조 1위)', v.rankAll?.rank === 2 && v.rankGroup?.rank === 1);
  check('명단에 없는 선수 → null', PM.myMatchView(p, P(99)) === null);
  const s = PM.sideOf(p.matches[2], P(1));
  check('우리 팀 · 파트너 · 상대', s.team === 1 && s.partner === P(5) && eq(s.opponents, [P(2), P(6)]));
  check('결과: 승 · 패 · 미완료 null', PM.outcomeFor(p.matches[0], P(1)) === 'win' && PM.outcomeFor(p.matches[0], P(2)) === 'loss' && PM.outcomeFor(p.matches[2], P(1)) === null);
  check('동점(집계 제외 정책) → tie', PM.outcomeFor(payload({ matches: [{ status: 'complete', p: [1, 2, 3, 4], s1: 5, s2: 5 }] }).matches[0], P(1)) === 'tie');
  // 상태 변화
  const returned = PM.myMatchView(payload({ matches: base.map((m) => m.seq === 3 ? { ...m, status: 'waiting', court: null, startedAt: null } : m), ranking }), P(1));
  check('진행 → 대기 복귀: NOW 없음 · NEXT = #3(R2 가 먼저)', returned.now === null && returned.next?.seq === 3);
  const done = PM.myMatchView(payload({ matches: base.map((m) => m.seq === 3 ? { ...m, status: 'complete', s1: 6, s2: 4, completedAt: '2026-12-13T02:00:00Z' } : m), ranking }), P(1));
  check('진행 → 완료: NOW 없음 · NEXT #6 · 완료 2', done.now === null && done.next?.seq === 6 && done.counts.complete === 2);
  const cancelled = PM.myMatchView(payload({ matches: base.filter((m) => m.seq !== 6), ranking }), P(1));
  check('취소(서버가 제외) → 일정에서 빠지고 다음 경기 없음', cancelled.next === null && cancelled.counts.total === 2);
  const amended = PM.myMatchView(payload({ matches: base.map((m) => m.seq === 1 ? { ...m, s1: 3, s2: 6 } : m), ranking }), P(1));
  check('정정(점수 변경) → 결과 패로 바뀜', PM.outcomeFor(amended.schedule[0], P(1)) === 'loss');
  check('순위 행이 없으면 null(첫 결과 전)', PM.myMatchView(payload({ matches: base }), P(1)).rankAll === null);
}

// ═══ C ═══
S('C. 선택 기억');
{
  const p = payload();
  const k1 = PM.myPlayerStorageKey({ event_id: 'ev-1', slug: 'fm' });
  const k2 = PM.myPlayerStorageKey({ event_id: 'ev-2', slug: 'fm' });
  check('행사별 키(event_id) — 다른 행사와 섞이지 않음', k1 !== k2 && k1.startsWith(PM.MY_PLAYER_KEY_PREFIX) && k1.endsWith('ev-1'));
  check('event_id 없으면 slug 키', PM.myPlayerStorageKey({ event_id: null, slug: 'abc' }).endsWith('slug:abc'));
  check('명단에 있는 id 만 복원', PM.resolveStoredPlayer(P(3), p.players) === P(3));
  check('명단에 없는 id(비활성 · 다른 행사) → null', PM.resolveStoredPlayer(P(77), p.players) === null);
  check('형식이 아닌 값 · 이름 문자열 → null', PM.resolveStoredPlayer('남궁민수아라비안나이트', p.players) === null && PM.resolveStoredPlayer(null, p.players) === null && PM.resolveStoredPlayer('', p.players) === null);
}

// ═══ D ═══
S('D. LIVE');
{
  const p = payload({ courts: [[11, 'B'], [1, 'A'], [3, 'A'], [7, 'B']], matches: [
    { seq: 1, group: 'A', status: 'playing', court: 3, p: [1, 2, 3, 4], startedAt: '2026-12-13T01:00:00Z' },
    { seq: 2, group: 'A', status: 'complete', court: 1, p: [5, 6, 7, 8], s1: 6, s2: 1, completedAt: '2026-12-13T00:50:00Z' },
    { seq: 3, group: 'A', status: 'complete', court: 1, p: [1, 5, 2, 6], s1: 6, s2: 4, completedAt: '2026-12-13T00:40:00Z' },
    { seq: 4, group: 'B', status: 'waiting', p: [9, 10, 11, 12] },
    { seq: 5, group: 'A', status: 'waiting', p: [5, 7, 6, 8] },
  ] });
  const cards = PM.courtCards(p);
  check('코트 = 실제 번호 오름차순(1·3·7·11 · 비연속)', eq(cards.map((c: any) => c.courtNo), [1, 3, 7, 11]));
  check('3번 진행 · 1번 종료(마지막 완료 #2) · 7 · 11 빈 코트', cards[1].state === 'live' && cards[0].state === 'done' && cards[0].match.seq === 2 && cards[2].state === 'empty' && cards[3].state === 'empty');
  check('그룹 필터 A → A조 코트만', eq(PM.courtCards(p, 'A').map((c: any) => c.courtNo), [1, 3]));
  check('대기 순서 = 서버 순서 · 그룹 필터', eq(PM.upNext(p.matches).map((m: any) => m.seq), [4, 5]) && eq(PM.upNext(p.matches, 'A').map((m: any) => m.seq), [5]));
  check('최근 완료 = 완료 시각 최신순', eq(PM.recentComplete(p.matches).map((m: any) => m.seq), [2, 3]));
  check('경과 분 · 시각 없음/미래 → null(표시 안 함)', PM.elapsedMinutes('2026-12-13T01:00:00Z', Date.parse('2026-12-13T01:12:40Z')) === 12 && PM.elapsedMinutes(null, Date.now()) === null && PM.elapsedMinutes('2030-01-01T00:00:00Z', Date.parse('2026-01-01')) === null);
  check('6코트 · 코트 수 하드코딩 없음', PM.courtCards(payload({ groups: false, courts: [[2, null], [4, null], [6, null], [9, null], [10, null], [12, null]] })).length === 6);
  check('승리 팀 판정', PM.winnerTeam(p.matches[1]) === 1 && PM.winnerTeam(p.matches[0]) === null);
}

// ═══ E ═══
S('E. HOME · 결과');
{
  check('CTA: roster → 선수 먼저', PM.homeCtas('roster', false)[0] === 'players');
  check('CTA: draw(대진 있음) → 대진표 · 내 경기', eq(PM.homeCtas('draw', true).slice(0, 2), ['draw', 'my']));
  check('CTA: draw(대진 없음) → 선수 먼저', PM.homeCtas('draw', false)[0] === 'players');
  check('CTA: live → LIVE · 내 경기 · 순위', eq(PM.homeCtas('live', true).slice(0, 3), ['live', 'my', 'ranking']));
  check('CTA: finished · archived → 최종 결과 먼저(진행 중처럼 보이지 않음)', PM.homeCtas('finished', true)[0] === 'final' && PM.homeCtas('archived', true)[0] === 'final' && !PM.homeCtas('archived', true).includes('live'));
  check('종료 판정: finished · archived 만', PM.isFinalStatus('finished') && PM.isFinalStatus('archived') && !PM.isFinalStatus('live'));
  const rows = [1, 2, 2, 4, 5].map((rank, i) => ({ player_id: P(i + 1), rank }));
  check('TOP 3 = rank ≤ 3(동순위 포함 · 서버 순서)', eq(PM.topThree(rows).map((r: any) => r.rank), [1, 2, 2]));
  const mc = PM.matchCounts(payload({ matches: [{ status: 'complete', p: [1, 2, 3, 4], s1: 6, s2: 1 }, { status: 'playing', court: 1, p: [5, 6, 7, 8] }, { status: 'waiting', p: [9, 10, 11, 12] }] }).matches);
  check('진행률 = 완료 / 전체(취소는 서버가 제외)', mc.total === 3 && mc.complete === 1 && mc.percent === 33);
  check('날짜 표시(요일 · 데이터 그대로)', PM.formatEventDate('2026-12-13') === '2026.12.13 (일)' && PM.formatEventDate(null) === null);
  check('상태 라벨 5종(draft 없음)', Object.keys(PM.PUBLIC_STATUS_LABEL).sort().join() === 'archived,draw,finished,live,roster');
  const pub = payload({ clubScores: [{ club_code: 'TEYEON', club_name: 'T', games: 10, matches: 3 }] });
  check('클럽 점수: 서버가 준 경우만 shown · 없으면 hidden(0 으로 표시 안 함)', RK.publicClubScoreView(pub).visibility === 'shown' && RK.publicClubScoreView(payload()).visibility === 'hidden');
  check('라운드 묶음 = 서버 순서 · 그룹 필터', eq(PM.roundsOf(payload({ matches: [{ round: 1, seq: 1, group: 'A', p: [1, 2, 3, 4] }, { round: 1, seq: 2, group: 'B', p: [9, 10, 11, 12] }, { round: 2, seq: 3, group: 'A', p: [1, 3, 2, 4] }] }).matches, 'A').map((r: any) => [r.round, r.matches.length]), [[1, 1], [2, 1]]));
}

// ═══ F ═══
S('F. 공개 경로 · 보안');
{
  const src = (f: string) => fs.readFileSync(f, 'utf8');
  const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const dir = 'components/friendship/public';
  const paths: string[] = [
    ...fs.readdirSync(dir).map((f) => `${dir}/${f}`),
    ...['', '/players', '/draw', '/my', '/live', '/results'].map((d) => `app/tournaments/friendship/[slug]${d}/page.tsx`),
    'app/tournaments/friendship/[slug]/layout.tsx', 'lib/friendship/publicModel.ts',
  ];
  const files: Array<[string, string]> = paths.map((f) => [f, src(f)]);
  check('라우트 6개 존재(home · players · draw · my · live · results)', files.filter(([f]) => /page\.tsx$/.test(f)).length === 6);
  check('테이블 직접 조회 · 쓰기 없음', files.every(([, s]) => !/\.from\(\s*['"`]|\.insert\(|\.upsert\(|\.update\(\s*\{|\.delete\(\s*\)/.test(code(s))), files.filter(([, s]) => /\.from\(\s*['"`]/.test(code(s))).map(([f]) => f));
  check('직접 rpc 호출 없음 · 공개 서비스만', files.every(([, s]) => !/\.rpc\(/.test(code(s))) && /fetchPublicFriendshipEvent/.test(src(`${dir}/PublicContext.tsx`)));
  check('관리자 · 운영 · 쓰기 서비스 import 없음', files.every(([, s]) => !/adminService|operateService|ConsoleContext|components\/friendship\/admin|get_admin_friendship_event|friendship_(start|complete|return|amend|update|replace|set|save|upsert|create)/.test(code(s))), files.filter(([, s]) => /adminService|operateService/.test(code(s))).map(([f]) => f));
  check('members · profiles · auth 조회 없음', files.every(([, s]) => !/['"`](members|profiles)['"`]|useAuth|auth_user_id|member_id/.test(code(s))));
  check('행사 날짜 · 장소 · 인원 · 코트 수 하드코딩 없음', files.every(([, s]) => !/2026[-.]12[-.]13|12\.13|소정|SK 소정|오전 10|10:00/.test(code(s))));
  check('KDK 연장자 순위 로직 · 재정렬 없음(서버 순위 그대로)', files.every(([, s]) => !/birth|나이|연장자|\.sort\(\(a, b\) => [^)]*\.(wins|diff|rank)/.test(code(s))));
  check('공개 경로 = /tournaments/** 정책 그대로(BottomNav 숨김 · 전체 폭 · 콘솔 경로 아님)', BN.shouldShowBottomNav('/tournaments/friendship/fm/my') === false && SP.isFullWidthShellPath('/tournaments/friendship/fm') === true && CP.isFriendshipEventConsolePath('/tournaments/friendship/fm') === false);
  check('기존 내부 경로 무회귀(/tournament · /kdk 는 BottomNav 유지)', BN.shouldShowBottomNav('/tournament') === true && BN.shouldShowBottomNav('/kdk') === true && BN.shouldShowBottomNav('/') === true);
  check('검색 색인 차단(참가자 이름)', /robots:\s*\{\s*index:\s*false/.test(src('app/tournaments/friendship/[slug]/layout.tsx')));
  check('MINAMZ 로고 사본 512px(새 파일) · 기존 TEYEON 로고 재사용', fs.existsSync('public/logos/friendship/minamz-logo-512.png') && /\/logos\/teyeon-logo-transparent-512\.png/.test(src(`${dir}/PublicKit.tsx`)));
  const touched = [...execSync('git diff --name-only HEAD', { encoding: 'utf8' }).split('\n'), ...execSync('git ls-files -o --exclude-standard', { encoding: 'utf8' }).split('\n')].filter(Boolean);
  const forbidden = /^(app\/kdk|lib\/kdk|components\/kdk|app\/tournaments\/(?!friendship\/)|components\/tournaments|lib\/tournaments|app\/archive|lib\/archive|app\/finance|lib\/finance|app\/ranking|app\/profile|middleware\.ts|app\/globals\.css|components\/(RootShell|BottomNav|GlobalHeader|SplashScreen)\.tsx|lib\/navigation\/|lib\/admin\/|app\/admin\/layout\.tsx|supabase\/)/;
  check('공용 · 기존 서비스 · SQL 파일 무변경', touched.every((f) => !forbidden.test(f)), touched.filter((f) => forbidden.test(f)));
  // F7: TEYEON 메인(app/page.tsx)에 교류전 배너 삽입(3줄)만 예외 — 내용은 verify_friendship_f7 이 검사.
  check('변경은 교류전 범위만(F7 메인 배너 삽입 예외)', touched.every((f) => /friendship/.test(f) || f === 'app/page.tsx'), touched.filter((f) => !/friendship/.test(f) && f !== 'app/page.tsx'));
}

// ═══ G ═══
S('G. 데이터 공급 · Realtime');
{
  const ctx = fs.readFileSync('components/friendship/public/PublicContext.tsx', 'utf8');
  check('Provider 는 레이아웃 1곳(페이지 이동마다 재구독 없음)', /PublicProviderClient/.test(fs.readFileSync('app/tournaments/friendship/[slug]/layout.tsx', 'utf8'))
    && ['', '/players', '/draw', '/my', '/live', '/results'].every((d) => !/FriendshipPublicProvider/.test(fs.readFileSync(`app/tournaments/friendship/[slug]${d}/page.tsx`, 'utf8'))));
  check('행사별 ticks 구독(tickSubscriptionKey)', /tickSubscriptionKey\(payload\)/.test(ctx) && /subscribeFriendshipTicks\(/.test(ctx));
  check('debounce 220ms', /PUBLIC_TICK_DEBOUNCE_MS = 220/.test(ctx));
  check('null → missing · 이전 데이터 제거', /if \(!r\.data\) \{[\s\S]*?setPayload\(null\);[\s\S]*?setPhase\('missing'\)/.test(ctx));
  check('오류 → 이전 화면 유지(데이터 있으면 phase 유지)', /if \(!payloadRef\.current\) setPhase\('error'\)/.test(ctx));
  check('응답 역전 방지(latest guard + tick version)', /createLatestGuard/.test(ctx) && /isSnapshotNotOlder/.test(ctx));
  check('재연결 backoff · 화면 복귀 · 포커스 · 온라인 재조회', /publicResubscribeDelayMs/.test(ctx) && /visibilitychange/.test(ctx) && /'focus'/.test(ctx) && /'online'/.test(ctx));
  check('unmount 정리(타이머 · 구독 · controller)', /clearTimeout\(debounce\)/.test(ctx) && /unsub\?\.\(\)/.test(ctx) && /c\.stop\(\)/.test(ctx) && /guard\.invalidate\(\)/.test(ctx));
  const myv = fs.readFileSync('components/friendship/public/MyMatchView.tsx', 'utf8');
  check('MY STATS: 완료 경기가 있을 때만 순위 표시(경기 0 선수의 서버 순위 숨김)', /view\.rankAll\.games > 0/.test(myv));
  const kit = fs.readFileSync('components/friendship/public/PublicKit.tsx', 'utf8');
  check('공개 본문은 div(앱 셸 <main> 중첩 · 전역 main 스타일 회피)', /<div className="fp-main"/.test(kit) && !/<main className="fp-main"/.test(kit));
  check('slug 변경 → Provider 새로 시작(key)', /key=\{slug\}/.test(fs.readFileSync('components/friendship/public/PublicProviderClient.tsx', 'utf8')));
}

const total = passed + failures.length;
console.log(`FRIENDSHIP F5 verify: ${passed}/${total} PASS`);
if (failures.length) { console.log(`FAIL ${failures.length}`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
