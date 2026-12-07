'use client';

// /tournaments/friendship/[slug]/display — FRIENDSHIP 실시간 전광판(F6 · 로그인 없음).
//
//   KDK 전광판(app/kdk/display/page.tsx · 수정 안 함)에서 그대로 옮긴 운영 패턴:
//     · 화면 전체를 덮는 fixed 뷰어 + 1920×1080 고정 캔버스 + contain scale = min(가로비, 세로비) (잘림 대신 레터박스)
//     · resize · fullscreenchange · webkitfullscreenchange 마다 scale 재계산(일부 TV 의 resize 누락 보강)
//     · 전체화면 상태는 fullscreenchange 이벤트로만 판정(요청이 거절되면 '전체화면' 상태로 보이지 않음)
//     · 1초 시계 · 경기 타이머는 started_at 과 현재 시각의 차이(누적 카운트 아님 → 오래 켜 둬도 오차 없음)
//     · ?frame=1 현장 진단 테두리(오버스캔 확인)
//   데이터 · 실시간: F5 공개 Provider(레이아웃 1곳) 재사용 — 공개 RPC 1개 + 이 행사 ticks 구독 · debounce · 늦은 응답 무시 ·
//     재연결 · 화면 복귀 재조회 · 15초 polling 대체. 전광판이 따로 구독하지 않는다(중복 구독 없음).
//     공개 불가(null) → Provider 가 이전 데이터를 지운다 → 이 화면은 안내로 바뀐다.
//   화면: 서버 상태만으로 WELCOME(roster · draw) / LIVE(live) / FINAL(finished · archived) 자동 전환.
//   URL 만으로 모니터별 독립: ?scope=ALL|A|B &layout=FULL|COURTS|RANKING (lib/friendship/displayParams).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { usePublicEvent } from '@/components/friendship/public/PublicContext';
import { basePath } from '@/components/friendship/public/PublicKit';
import { parseDisplayParams, resolveDisplayView, type DisplayScope } from '@/lib/friendship/displayParams';
import {
  cellSize, clampPage, courtsGridRows, displayRankingRows, displayScreen, displayUpNext, fullGridRows, pageCount,
  pageSlice, playingOutsideCourts, rankingHasResults, RANK_PAGE_MS, RANK_PAGE_SIZE_BOARD, RANK_PAGE_SIZE_FULL, type GridSlot,
} from '@/lib/friendship/displayModel';
import { formatEventDate, matchCounts, playerMap, recentComplete } from '@/lib/friendship/publicModel';
import { publicClubScoreView } from '@/lib/friendship/ranking';
import { formatSeoulTime } from '@/lib/friendship/eventRules';
import type { PublicEventPayload } from '@/lib/friendship/types';
import {
  ASIDE_W, CourtCard, FinalScreen, H, HEADER_H, HEADER_H_COMPACT, LANE_H, LiveHeader, MAIN_GAP, MatchCenterPanel, NoticeScreen,
  PAD, RankingBoard, RankingTower, STACK_GAP, UpNextLane, W, WelcomeScreen,
} from './displayParts';
import { FONT_KR, parseDisplayTheme, ThemeCtx, THEMES, useDisplayTheme, type DisplayThemeName } from './displayTheme';

/**
 * F8 기본 테마 = light — 사용자 확정(12-04): 테니스장 원거리 가독성 · TEYEON OPEN 운영 경험(TV 검수 뒤 밝은 보드).
 *   다크(Handoff Broadcast Arena)는 삭제하지 않고 ?theme=dark 로 유지. WELCOME · FINAL · 안내 화면은 테마와 무관하게 Dark Navy.
 */
export const DEFAULT_DISPLAY_THEME: DisplayThemeName = 'light';

const fmtSeoul = (d: Date, sec = false) => d.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false, hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) });
const scopeName = (s: DisplayScope) => (s === 'ALL' ? '전체' : `${s}조`);

// ─── 순위 페이지 전환(10초 · 순위 패널만) ──────────────────────────────────────
//   실시간 갱신으로 데이터가 바뀌어도 페이지는 유지(1페이지로 돌아가지 않음) · 줄면 범위 안으로 보정 · interval 정리.
function useRotatingPage(pages: number, resetKey: string) {
  const [page, setPage] = useState(0);
  const [fade, setFade] = useState(false);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  useEffect(() => { setPage(0); }, [resetKey]);
  const rotating = pages > 1;
  useEffect(() => {
    if (!rotating) return undefined;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    const next = () => setPage((p) => (clampPage(p, pagesRef.current) + 1) % Math.max(1, pagesRef.current));
    const t = setInterval(() => {
      if (reduced) { next(); return; }
      setFade(true);
      fadeTimer = setTimeout(() => { next(); setFade(false); }, 300);
    }, RANK_PAGE_MS);
    return () => { clearInterval(t); if (fadeTimer) clearTimeout(fadeTimer); setFade(false); };
  }, [rotating]);
  return { page: clampPage(page, pages), fade };
}

// ─── 화면 꺼짐 방지(Screen Wake Lock · 지원 브라우저만 · 사용자가 켤 때만) ──────
type WakeState = 'unsupported' | 'off' | 'on' | 'failed';
interface WakeSentinel { released: boolean; release: () => Promise<void>; addEventListener: (t: 'release', f: () => void) => void }
function useWakeLock() {
  const [want, setWant] = useState(false);
  const [state, setState] = useState<WakeState>('off');
  const ref = useRef<WakeSentinel | null>(null);
  useEffect(() => {
    if (!('wakeLock' in navigator)) setState('unsupported');
  }, []);
  useEffect(() => {
    if (!want || !('wakeLock' in navigator)) return undefined;
    let alive = true;
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (ref.current && !ref.current.released)) return;
      try {
        const s = await (navigator as Navigator & { wakeLock: { request: (t: 'screen') => Promise<WakeSentinel> } }).wakeLock.request('screen');
        if (!alive) { void s.release(); return; }
        ref.current = s;
        setState('on');
        s.addEventListener('release', () => { if (alive) setState('off'); });
      } catch {
        if (alive) setState('failed');
      }
    };
    void acquire();
    const onVis = () => { if (document.visibilityState === 'visible') void acquire(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      const s = ref.current; ref.current = null;
      if (s && !s.released) void s.release().catch(() => undefined);
      setState((x) => (x === 'unsupported' ? x : 'off'));
    };
  }, [want]);
  return { state, want, setWant };
}

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
const fsElement = () => { const d = document as FsDoc; return document.fullscreenElement || d.webkitFullscreenElement || null; };
const fsSupported = () => {
  const d = document as FsDoc; const r = document.documentElement as FsEl;
  return Boolean(document.fullscreenEnabled || d.webkitFullscreenEnabled) && Boolean(r.requestFullscreen || r.webkitRequestFullscreen);
};

export default function FriendshipDisplay() {
  const { slug, phase, payload, error, link, lastSyncedAt, reload } = usePublicEvent();
  const sp = useSearchParams();
  const qs = sp?.toString() ?? '';
  const params = useMemo(() => parseDisplayParams(qs), [qs]);
  const showFrame = useMemo(() => new URLSearchParams(qs).get('frame') === '1', [qs]);
  const themeName = useMemo(() => parseDisplayTheme(new URLSearchParams(qs).get('theme'), DEFAULT_DISPLAY_THEME), [qs]);
  const theme = THEMES[themeName];

  // contain scale(KDK 와 같은 계산)
  const [scale, setScale] = useState(0);
  const [vp, setVp] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const calc = () => {
      setScale(Math.min(window.innerWidth / W, window.innerHeight / H));
      setVp({ w: window.innerWidth, h: window.innerHeight });
    };
    calc();
    window.addEventListener('resize', calc);
    window.addEventListener('orientationchange', calc);
    document.addEventListener('fullscreenchange', calc);
    document.addEventListener('webkitfullscreenchange', calc);
    return () => {
      window.removeEventListener('resize', calc);
      window.removeEventListener('orientationchange', calc);
      document.removeEventListener('fullscreenchange', calc);
      document.removeEventListener('webkitfullscreenchange', calc);
    };
  }, []);

  // 전광판이 떠 있는 동안 문서 스크롤바 제거(전역 CSS 변경 없이 이 화면에서만 · 떠날 때 원래대로).
  useEffect(() => {
    const h = document.documentElement.style.overflow; const b = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden';
    return () => { document.documentElement.style.overflow = h; document.body.style.overflow = b; };
  }, []);

  // 1초 시계(타이머는 started_at 기준 계산)
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNowMs(Date.now()), 1000); return () => clearInterval(t); }, []);

  // 전체화면(상태는 이벤트로만 판정)
  const [isFs, setIsFs] = useState(false);
  const [fsOk, setFsOk] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    setFsOk(fsSupported());
    const on = () => setIsFs(Boolean(fsElement()));
    on();
    document.addEventListener('fullscreenchange', on);
    document.addEventListener('webkitfullscreenchange', on);
    return () => { document.removeEventListener('fullscreenchange', on); document.removeEventListener('webkitfullscreenchange', on); };
  }, []);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); }, [toast]);
  const toggleFs = React.useCallback(async () => {
    const d = document as FsDoc; const r = document.documentElement as FsEl;
    if (!fsSupported()) { setToast('이 브라우저는 전체화면 버튼을 지원하지 않습니다 — 브라우저 메뉴 또는 F11 키를 사용하세요'); return; }
    try {
      if (fsElement()) { if (document.exitFullscreen) await document.exitFullscreen(); else await d.webkitExitFullscreen?.(); }
      else if (r.requestFullscreen) await r.requestFullscreen(); else await r.webkitRequestFullscreen?.();
    } catch {
      setToast('전체화면으로 바꾸지 못했습니다 — 브라우저 메뉴 또는 F11 키를 사용하세요');
    }
  }, []);

  // 조작 버튼: 움직임 · 터치 · 키 입력 후 4초 표시, 그 뒤 숨김(커서도 숨김)
  const [controls, setControls] = useState(true);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> = setTimeout(() => setControls(false), 6000);
    const poke = () => { setControls(true); clearTimeout(t); t = setTimeout(() => setControls(false), 4000); };
    const onKey = (e: KeyboardEvent) => { poke(); if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) void toggleFs(); };
    window.addEventListener('mousemove', poke);
    window.addEventListener('touchstart', poke, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); window.removeEventListener('mousemove', poke); window.removeEventListener('touchstart', poke); window.removeEventListener('keydown', onKey); };
  }, [toggleFs]);

  const wake = useWakeLock();

  // URL 경고(잘못된 scope · layout)는 20초만 보인다.
  const [showWarn, setShowWarn] = useState(true);
  useEffect(() => { setShowWarn(true); const t = setTimeout(() => setShowWarn(false), 20_000); return () => clearTimeout(t); }, [qs]);

  const board = payload ? <Board p={payload} scope={params.scope} layout={params.layout} nowMs={nowMs} link={link} error={!!error} lastSyncedAt={lastSyncedAt} /> : null;
  let screen: React.ReactNode;
  if (payload) screen = board;
  else if (phase === 'missing') screen = <NoticeScreen title="공개된 교류전을 찾을 수 없습니다" body="행사 주소를 확인하거나 운영진에게 문의해 주세요. 공개 전이거나 비공개로 바뀐 행사는 표시하지 않습니다." />;
  else if (phase === 'error') screen = <NoticeScreen tone="warn" title="서버에 연결할 수 없습니다" body="네트워크를 확인해 주세요. 자동으로 다시 시도합니다." action={<button type="button" onClick={() => { void reload(); }} style={{ minHeight: 64, borderRadius: 14, border: 0, background: '#D4AF37', color: '#0B1424', fontSize: 28, fontWeight: 900, padding: '0 36px', cursor: 'pointer' }}>다시 시도</button>} />;
  else screen = <NoticeScreen title="전광판을 불러오는 중" />;

  return (
    <div
      data-fd-viewer
      style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', background: theme.letterbox, cursor: controls ? 'default' : 'none' }}
      data-fd-theme={themeName}
    >
      <div
        data-fd-canvas
        style={{ width: W, height: H, flexShrink: 0, position: 'relative', overflow: 'hidden', transform: `scale(${scale || 0.0001})`, transformOrigin: 'center center', visibility: scale ? 'visible' : 'hidden', fontFamily: FONT_KR }}
      >
        <ThemeCtx.Provider value={theme}>{screen}</ThemeCtx.Provider>
        {showWarn && params.warnings.length > 0 && (
          <div data-fd-warn style={{ position: 'absolute', top: 6, left: '50%', transform: 'translateX(-50%)', borderRadius: 999, background: '#F2C765', color: '#3A2600', fontSize: 16, fontWeight: 900, padding: '5px 16px', whiteSpace: 'nowrap', zIndex: 5 }}>
            {params.warnings.join(' · ')}
          </div>
        )}
      </div>

      <div
        data-fd-controls
        style={{ position: 'fixed', top: 'calc(env(safe-area-inset-top, 0px) + 10px)', right: 'calc(env(safe-area-inset-right, 0px) + 10px)', zIndex: 10000, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, maxWidth: 'calc(100vw - 20px)', opacity: controls ? 1 : 0, pointerEvents: controls ? 'auto' : 'none', transition: 'opacity 200ms' }}
      >
        <a href={basePath(slug)} style={ctlStyle(false)}>교류전 홈</a>
        {wake.state !== 'unsupported' && (
          <button type="button" onClick={() => wake.setWant(!wake.want)} style={ctlStyle(wake.state === 'on')} aria-pressed={wake.state === 'on'}>
            {wake.state === 'on' ? '화면 꺼짐 방지 중' : wake.state === 'failed' ? '꺼짐 방지 실패 · 다시' : '화면 꺼짐 방지'}
          </button>
        )}
        <button type="button" onClick={() => { void toggleFs(); }} style={ctlStyle(isFs)} aria-pressed={isFs} title={fsOk ? '단축키 F' : '브라우저 메뉴 또는 F11 을 사용하세요'}>
          {!fsOk ? '전체화면 미지원' : isFs ? '전체화면 해제' : '전체화면'}
        </button>
      </div>
      {toast && (
        <div role="status" data-fd-toast style={{ position: 'fixed', left: '50%', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)', transform: 'translateX(-50%)', zIndex: 10001, maxWidth: 'calc(100vw - 32px)', borderRadius: 12, background: '#D8324A', color: '#FFFFFF', fontSize: 15, fontWeight: 800, padding: '10px 16px', textAlign: 'center' }}>{toast}</div>
      )}
      {showFrame && (
        <div aria-hidden data-fd-frame style={{ pointerEvents: 'none', position: 'fixed', inset: 0, zIndex: 10002, boxShadow: 'inset 0 0 0 4px #FF1744' }}>
          <span style={{ position: 'absolute', left: 0, top: 0, background: '#FF1744', color: '#FFF', fontSize: 14, fontWeight: 900, padding: '4px 8px' }}>
            {vp.w}×{vp.h} · scale {scale.toFixed(3)} · DPR {typeof window !== 'undefined' ? window.devicePixelRatio : 1}
          </span>
        </div>
      )}
    </div>
  );
}

const ctlStyle = (active: boolean): React.CSSProperties => ({
  minHeight: 44, display: 'inline-flex', alignItems: 'center', borderRadius: 10, border: '1px solid rgba(255,255,255,0.35)',
  background: active ? '#D4AF37' : 'rgba(11,20,36,0.86)', color: active ? '#0B1424' : '#FFFFFF', fontSize: 15, fontWeight: 900,
  padding: '0 14px', cursor: 'pointer', textDecoration: 'none', whiteSpace: 'nowrap',
});

// ─── 화면 본체 ────────────────────────────────────────────────────────────────
function Board({ p, scope, layout, nowMs, link, error, lastSyncedAt }: {
  p: PublicEventPayload; scope: DisplayScope; layout: 'FULL' | 'COURTS' | 'RANKING'; nowMs: number;
  link: 'connecting' | 'live' | 'polling'; error: boolean; lastSyncedAt: Date | null;
}) {
  const theme = useDisplayTheme();
  const kind = displayScreen(p.event.status);
  const view = useMemo(() => resolveDisplayView(p, scope), [p, scope]);
  const players = useMemo(() => playerMap(p), [p]);
  const rankRows = useMemo(() => displayRankingRows(p, scope), [p, scope]);
  const hasResults = rankingHasResults(rankRows);
  const listAll = useMemo(() => rankRows.filter((r) => !(r.games > 0 && r.rank <= 3)), [rankRows]);
  const size = layout === 'RANKING' ? RANK_PAGE_SIZE_BOARD : RANK_PAGE_SIZE_FULL;
  const pages = hasResults ? pageCount(listAll.length, size) : 1;
  const rot = useRotatingPage(kind === 'live' && layout !== 'COURTS' ? pages : 1, `${scope}|${layout}`);
  const listRows = pageSlice(listAll, size, rot.page);
  const clubScore = publicClubScoreView(p);
  const scopeMatches = scope === 'ALL' ? p.matches : p.matches.filter((m) => m.group === scope);
  const counts = matchCounts(scopeMatches);
  const updated = lastSyncedAt ? fmtSeoul(lastSyncedAt) : '--:--';
  const scopeLabel = scope === 'ALL' ? '전체' : `${scope}조`;
  const scopePlayers = scope === 'ALL' ? p.players.length : p.players.filter((x) => x.group === scope).length;

  const errorBanner = error ? (
    <div data-fd-stale role="status" style={{ position: 'absolute', bottom: 3, left: '50%', transform: 'translateX(-50%)', zIndex: 6, borderRadius: 999, background: '#C81E3A', color: '#FFFFFF', fontSize: 22, fontWeight: 900, padding: '3px 22px', whiteSpace: 'nowrap', boxShadow: '0 4px 14px rgba(0,0,0,0.35)' }}>
      서버 응답 지연 · 마지막 정상 갱신 {lastSyncedAt ? fmtSeoul(lastSyncedAt, true) : '없음'} · 자동으로 다시 시도합니다
    </div>
  ) : null;

  if (kind !== 'welcome' && view.scopeStatus !== 'ok') {
    return (
      <NoticeScreen
        tone="warn"
        title={`${scopeName(scope)} 전광판 — 표시할 그룹이 없습니다`}
        body={view.scopeStatus === 'no_groups_event'
          ? <>이 행사는 A/B조로 나누지 않은 통합 운영입니다.<br />전광판 설정에서 ‘전체’로 다시 열어 주세요.</>
          : <>이 행사에는 {scopeName(scope)}가 없습니다(있는 그룹: {view.groupsInEvent.map((g) => `${g}조`).join(' · ') || '없음'}).<br />전광판 설정에서 다시 열어 주세요.</>}
      />
    );
  }

  if (kind === 'welcome') {
    const info = [
      { k: 'DATE', v: formatEventDate(p.event.event_date) },
      { k: 'START', v: formatSeoulTime(p.event.starts_at ?? null) },
      { k: 'VENUE', v: p.event.venue },
      { k: 'PLAYERS', v: p.players.length > 0 ? `${p.players.length}명` : null },
      { k: 'COURTS', v: p.courts.length > 0 ? `${p.courts.length}면` : null },
    ].filter((x): x is { k: string; v: string } => !!x.v);
    return <>{<WelcomeScreen p={p} info={info} scopeLabel={scope === 'ALL' ? null : `${scopeLabel} 전광판`} />}{errorBanner}</>;
  }

  if (kind === 'final') {
    const groups = scope === 'ALL' ? Object.keys(p.ranking.groups ?? {}).sort() : [];
    const groupWinners = groups.map((g) => ({ group: g, row: (p.ranking.groups[g as 'A'] ?? []).find((r) => r.rank === 1 && r.games > 0) ?? null }));
    const stats = [
      { k: '완료 경기', v: `${counts.complete}경기` },
      { k: '참가 선수', v: `${scopePlayers}명` },
    ];
    return <><FinalScreen p={p} label={scope === 'ALL' ? 'FINAL' : `${scopeLabel} FINAL`} rows={rankRows} clubScore={clubScore} stats={stats} groupWinners={groupWinners} />{errorBanner}</>;
  }

  // LIVE
  const courtNos = view.courts.map((c) => c.courtNo);
  const overflow = playingOutsideCourts(p.matches, courtNos, scope);
  const showGroup = scope === 'ALL' && view.groupsInEvent.length > 0;
  const linkPill = error ? { label: '응답 지연', color: '#C81E3A' } : link === 'live' ? { label: '● 실시간 연결', color: '#4ADE80', ink: '#0B1424' } : link === 'polling' ? { label: '자동 갱신 15초', color: '#D9A520', ink: '#0B1424' } : { label: '연결 중', color: '#5B6B82' };
  const headerStats = { playing: counts.playing, waiting: counts.waiting, done: `${counts.complete}/${counts.total}`, percent: counts.percent };
  const clock = fmtSeoul(new Date(nowMs));
  const compact = layout === 'COURTS';
  const header = <LiveHeader p={p} scopeLabel={scopeLabel} compact={compact} stats={headerStats} clock={clock} link={linkPill} overflow={overflow} clubScore={clubScore} />;
  const mainH = H - PAD * 2 - (compact ? HEADER_H_COMPACT : HEADER_H) - STACK_GAP;

  const grid = (rows: GridSlot[][], area: { w: number; h: number }, large: boolean) => {
    if (view.courtsStatus === 'no_courts') {
      return <div style={{ width: area.w, height: area.h, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 18, background: theme.empty.bg, fontSize: 34, fontWeight: 900, color: theme.empty.ink }}>{scopeName(scope)} 활성 코트가 없습니다</div>;
    }
    const sizes = cellSize(area, rows, MAIN_GAP);
    const byNo = new Map(view.courts.map((c) => [c.courtNo, c]));
    return (
      <div data-fd-grid={rows.map((r) => r.length).join('+')} style={{ width: area.w, height: area.h, display: 'flex', flexDirection: 'column', gap: MAIN_GAP, flexShrink: 0 }}>
        {rows.map((row, ri) => (
          <div key={ri} style={{ height: sizes[ri].h, display: 'grid', gridTemplateColumns: `repeat(${row.length}, minmax(0,1fr))`, gap: MAIN_GAP, minHeight: 0 }}>
            {row.map((slot, ci) => {
              if (slot === null) return <div key={`n${ci}`} />;
              if (slot === 'center') return <MatchCenterPanel key="center" counts={counts} courtCount={courtNos.length} recent={recentComplete(p.matches, scope, 3)} players={players} size={sizes[ri]} />;
              const cell = byNo.get(slot);
              return cell ? <CourtCard key={slot} cell={cell} size={sizes[ri]} players={players} nowMs={nowMs} showGroup={showGroup} large={large} /> : <div key={`m${ci}`} />;
            })}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div data-fd-screen="live" data-fd-layout={layout} style={{ position: 'absolute', inset: 0 }}>
      <div aria-hidden style={{ position: 'absolute', inset: 0, background: theme.canvas }} />
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', gap: STACK_GAP, padding: PAD, color: theme.ink }}>
        {header}
        {layout === 'COURTS' && grid(courtsGridRows(courtNos), { w: W - PAD * 2, h: mainH }, true)}
        {layout === 'RANKING' && (
          <RankingBoard label={scopeLabel} rows={rankRows} listRows={listRows} hasResults={hasResults} page={rot.page} pages={pages} showGroup={showGroup} height={mainH} fade={rot.fade} />
        )}
        {layout === 'FULL' && (
          <div style={{ height: mainH, display: 'grid', gridTemplateColumns: `minmax(0,1fr) ${ASIDE_W}px`, gap: MAIN_GAP }}>
            <div style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: MAIN_GAP }}>
              {grid(fullGridRows(courtNos), { w: W - PAD * 2 - ASIDE_W - MAIN_GAP, h: mainH - LANE_H - MAIN_GAP }, false)}
              <UpNextLane items={displayUpNext(view.waiting, p.matches, scope, 4)} waitingTotal={view.waiting.length} players={players} showGroup={showGroup} width={W - PAD * 2 - ASIDE_W - MAIN_GAP} />
            </div>
            <RankingTower label={scopeLabel} rows={rankRows} listRows={listRows} hasResults={hasResults} page={rot.page} pages={pages} showGroup={showGroup} updated={updated} fade={rot.fade} />
          </div>
        )}
      </div>
      {errorBanner}
    </div>
  );
}
