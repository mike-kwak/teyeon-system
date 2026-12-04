'use client';

// FRIENDSHIP 전광판(F6) 화면 부품 — 1920×1080 캔버스 px 기준(바깥에서 contain scale).
//
//   KDK 전광판(app/kdk/display/page.tsx · 수정 안 함)에서 옮겨 온 구조:
//     · CourtCard: 왼쪽 세로 COURT 번호 plate + 위 정보줄(라운드 · 경기 · 타이머 · LIVE) + 팀 이름판 2개 + VS 원
//     · UpNextCard / UP NEXT 레인: 왼쪽 큐 plate + 메타 바 + 팀 VS 팀(4칸)
//     · MatchCenterPanel: 3코트일 때 2×2 의 네 번째 칸(진행 · 대기 · 완료 · 진행률 · 최근 결과)
//     · RankingTower: TOP 3 시상대(2 · 1 · 3) + 순위 목록 + TOTAL/UPDATED 바닥줄
//     · HeaderStat · 헤더 3단(왼쪽 행사 · 가운데 경고 · 오른쪽 통계 · 시각 · 상태)
//   교류전 전용:
//     · 선수명 색 = 소속(TEYEON Blue · MINAMZ Burnt Orange) + ★/★★. 카드 배경은 중립색 — A/B조 색과 클럽 색을 섞지 않는다.
//     · 순위 = 서버 값 그대로 · 10명씩 페이지 전환(순위 패널만 바뀌고 코트 · 대기는 고정).
//     · 이름 크기는 카드 폭으로 계산(fitName) — 말줄임으로 이름을 자르지 않는다(너무 길면 두 줄).
//   ⚠ 여백은 inline style 로 준다 — 전역 Stitches '*' { padding: 0 } 리셋이 Tailwind p-* 를 덮는다(KDK 94d5a5a 와 같은 이유).

import React from 'react';
import type { PublicClub, PublicEventPayload, PublicMatch, PublicRankingRow } from '@/lib/friendship/types';
import type { CourtCell } from '@/lib/friendship/displayParams';
import { clubSide, starText, type PlayerMap } from '@/lib/friendship/publicModel';
import { courtNumberPx, fitName, fitTeamNames, formatElapsedClock, podiumSlots, type UpNextItem } from '@/lib/friendship/displayModel';
import type { ClubScoreView } from '@/lib/friendship/ranking';
import { clubLogo, orderedClubs } from '@/components/friendship/public/PublicKit';

export const W = 1920;
export const H = 1080;
export const PAD = 40;
export const HEADER_H = 88;
export const HEADER_H_COMPACT = 72;
export const STACK_GAP = 14;
export const MAIN_GAP = 16;
export const ASIDE_W = 460;
export const LANE_H = 156;

// 클럽 색 — 밝은 카드 위(LIVE 보드) / 어두운 배경 위(WELCOME · FINAL).
export const CLUB_INK = { ty: '#1747C8', mz: '#B4460E', other: '#2A3550' } as const;
export const CLUB_INK_DARK = { ty: '#8DB0FF', mz: '#FFA36B', other: '#E6ECF5' } as const;
const STAR_INK = '#C08A00';
const STAR_INK_DARK = '#E6C14E';
const NUM: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

const sideOfClub = (code: string | undefined) => clubSide(code ?? '');

// ─── 선수명 ──────────────────────────────────────────────────────────────────
export function NameText({ name, club, stars, box = 0, max = 0, min = 0, fit: fixed, dark, align = 'center', testId }: {
  name: string; club: string | undefined; stars: number; box?: number; max?: number; min?: number; fit?: { px: number; wrap: boolean }; dark?: boolean; align?: 'center' | 'left'; testId?: string;
}) {
  const fit = fixed ?? fitName(name, stars, box, max, min);
  const ink = (dark ? CLUB_INK_DARK : CLUB_INK)[sideOfClub(club)];
  return (
    <p
      data-fd-name={testId ?? ''}
      style={{
        margin: 0, maxWidth: '100%', fontSize: fit.px, lineHeight: 1.08, fontWeight: 900, letterSpacing: '-0.02em', color: ink,
        whiteSpace: fit.wrap ? 'normal' : 'nowrap', overflowWrap: 'anywhere', wordBreak: 'keep-all', textAlign: align,
      }}
    >
      {name}
      {stars > 0 && <span aria-label={`입상 ${stars}`} style={{ fontSize: '0.55em', color: dark ? STAR_INK_DARK : STAR_INK, marginLeft: '0.15em', verticalAlign: '0.32em', letterSpacing: 0 }}>{starText(stars)}</span>}
    </p>
  );
}

function playerOf(players: PlayerMap, id: string) {
  const p = players.get(id);
  return { name: p?.name ?? '선수 정보 없음', club: p?.club, stars: p?.stars ?? 0 };
}

export const groupText = (g: string | null | undefined) => (g ? `${g}조` : '');

// ─── 헤더 통계(KDK HeaderStat) ────────────────────────────────────────────────
export function HeaderStat({ title, value, color }: { title: string; value: number | string; color: string }) {
  return (
    <div style={{ height: 56, minWidth: 84, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: 'rgba(255,255,255,0.08)', padding: '0 12px', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)' }}>
      <p style={{ margin: 0, fontSize: 11, fontWeight: 900, letterSpacing: '0.22em', color }}>{title}</p>
      <p style={{ margin: '3px 0 0', fontSize: 24, fontWeight: 900, lineHeight: 1, color: '#FFFFFF', ...NUM }}>{value}</p>
    </div>
  );
}

// ─── 클럽 로고 ───────────────────────────────────────────────────────────────
export function ClubLogo({ club, size, dark }: { club: PublicClub | undefined; size: number; dark?: boolean }) {
  const src = clubLogo(club);
  if (!src) {
    return (
      <span style={{ width: size, height: size, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', background: dark ? '#1B2B44' : '#E6ECF5', color: dark ? '#FFF' : '#0B1424', fontWeight: 900, fontSize: size * 0.28 }}>
        {(club?.short_name || club?.code || '?').slice(0, 3)}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={club?.name ?? ''} width={size} height={size} style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0, display: 'block' }} />;
}

// ─── LIVE 헤더(KDK 헤더 3단 구조 + 교류전 브랜드) ─────────────────────────────
export function LiveHeader({ p, scopeLabel, compact, stats, clock, link, overflow, clubScore }: {
  p: PublicEventPayload; scopeLabel: string; compact?: boolean;
  stats: { playing: number; waiting: number; done: string; percent: number };
  clock: string; link: { label: string; color: string };
  overflow: PublicMatch[]; clubScore: ClubScoreView;
}) {
  const clubs = orderedClubs(p.clubs);
  const h = compact ? HEADER_H_COMPACT : HEADER_H;
  return (
    <header
      data-fd-header
      style={{
        height: h, flexShrink: 0, position: 'relative', overflow: 'hidden', borderRadius: 16,
        display: 'grid', gridTemplateColumns: 'minmax(0,auto) minmax(0,1fr) auto', alignItems: 'center', columnGap: 18,
        padding: '0 28px', background: 'linear-gradient(180deg,#1B2B44 0%,#0E1A2E 100%)',
        boxShadow: '0 14px 28px rgba(15,40,95,0.28), inset 0 1px 0 rgba(255,255,255,0.12), inset 0 -3px 0 #D4AF37',
      }}
    >
      <div aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 150, background: 'linear-gradient(160deg,#3373F2,#1B4BC2)', clipPath: 'polygon(0 0,100% 0,72% 100%,0 100%)', opacity: 0.9 }} />
      <div aria-hidden style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 110, background: 'linear-gradient(200deg,#CB5520,#C24E19 45%,#632D19)', clipPath: 'polygon(28% 0,100% 0,100% 100%,0 100%)', opacity: 0.9 }} />
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, maxWidth: 820 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.94)', borderRadius: 12, padding: '4px 8px', flexShrink: 0 }}>
          <ClubLogo club={clubs[0]} size={compact ? 44 : 54} />
          <span style={{ color: '#0B1424', fontWeight: 900, fontSize: 18 }}>×</span>
          <ClubLogo club={clubs[1]} size={compact ? 44 : 54} />
        </div>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 900, letterSpacing: '0.3em', color: '#E6C14E', whiteSpace: 'nowrap' }}>FRIENDSHIP MATCH · LIVE BOARD · {scopeLabel}</p>
          <h1 style={{ margin: '4px 0 0', fontSize: compact ? 26 : 32, fontWeight: 900, lineHeight: 1.1, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.event.title}</h1>
        </div>
      </div>
      <div style={{ position: 'relative', minWidth: 0, display: 'flex', justifyContent: 'center' }}>
        {overflow.length > 0 ? (
          <div data-fd-overflow style={{ display: 'flex', alignItems: 'center', gap: 10, borderRadius: 12, background: '#F2C765', color: '#3A2600', padding: '8px 16px', maxWidth: '100%', minWidth: 0 }}>
            <span style={{ fontSize: 20 }}>⚠</span>
            <span style={{ fontSize: 17, fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              코트 목록 밖 진행 {overflow.length}경기 · {overflow.map((m) => `#${m.seq} ${m.court ? `코트 ${m.court}` : '코트 없음'}`).join(' / ')}
            </span>
          </div>
        ) : clubScore.visibility === 'shown' ? (
          <ClubScoreStrip rows={clubScore.rows} clubs={clubs} />
        ) : (
          <ClubLegend clubs={clubs} />
        )}
      </div>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <HeaderStat title="PLAYING" value={stats.playing} color="#9BF0BE" />
        <HeaderStat title="WAITING" value={stats.waiting} color="#FFE08A" />
        <HeaderStat title="DONE" value={stats.done} color="#B9D4FF" />
        <HeaderStat title="PROGRESS" value={`${stats.percent}%`} color="#E6C14E" />
        <div style={{ height: 56, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', borderLeft: '1px solid rgba(255,255,255,0.2)', paddingLeft: 14 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 900, letterSpacing: '0.24em', color: '#B6CCE6' }}>TIME</p>
          <p style={{ margin: '3px 0 0', fontSize: 28, fontWeight: 900, lineHeight: 1, color: '#FFFFFF', ...NUM }}>{clock}</p>
        </div>
        <span data-fd-link style={{ borderRadius: 999, background: link.color, color: '#FFFFFF', fontSize: 12, fontWeight: 900, letterSpacing: '0.12em', padding: '5px 12px', whiteSpace: 'nowrap' }}>{link.label}</span>
      </div>
    </header>
  );
}

function ClubLegend({ clubs }: { clubs: PublicClub[] }) {
  return (
    <div style={{ display: 'flex', gap: 18, alignItems: 'center', background: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: '8px 16px' }}>
      {clubs.slice(0, 2).map((c) => (
        <span key={c.code} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 18, fontWeight: 900, color: CLUB_INK_DARK[sideOfClub(c.code)] }}>
          <span style={{ width: 12, height: 12, borderRadius: 3, background: CLUB_INK_DARK[sideOfClub(c.code)] }} />{c.short_name || c.name}
        </span>
      ))}
      <span style={{ fontSize: 15, fontWeight: 800, color: '#E6C14E' }}>★ 입상</span>
    </div>
  );
}

function ClubScoreStrip({ rows, clubs }: { rows: PublicEventPayload['club_scores'] & object; clubs: PublicClub[] }) {
  const byCode = new Map(rows.map((r) => [r.club_code, r]));
  const two = clubs.slice(0, 2);
  return (
    <div aria-label="클럽 스코어" data-fd-clubscore style={{ display: 'flex', alignItems: 'center', gap: 16, background: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: '6px 18px' }}>
      <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: '0.2em', color: '#E6C14E' }}>CLUB SCORE</span>
      {two.map((c, i) => (
        <React.Fragment key={c.code}>
          {i === 1 && <span style={{ fontSize: 24, fontWeight: 900, color: '#8CA0BD' }}>:</span>}
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 17, fontWeight: 900, color: CLUB_INK_DARK[sideOfClub(c.code)] }}>{c.short_name || c.name}</span>
            <span style={{ fontSize: 34, fontWeight: 900, color: '#FFFFFF', ...NUM }}>{byCode.get(c.code)?.games ?? 0}</span>
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

// ─── 코트 카드(KDK CourtCard 구조) ────────────────────────────────────────────
export function CourtCard({ cell, size, players, nowMs, showGroup, large }: {
  cell: CourtCell; size: { w: number; h: number }; players: PlayerMap; nowMs: number; showGroup: boolean; large?: boolean;
}) {
  const compact = size.w < 560;
  const plateW = compact ? 60 : 88;
  const live = cell.state === 'playing';
  const m = live ? cell.match : null;
  const elapsed = m ? formatElapsedClock(m.started_at, nowMs) : '';
  const accent = live ? '#0E2E72' : '#7F90A8';
  const plateBg = live ? 'linear-gradient(180deg,#1E4A9E 0%,#0E2E72 100%)' : 'linear-gradient(180deg,#8A98AD 0%,#5E6B80 100%)';
  const backdrop = live ? 'linear-gradient(165deg,#F5F8FC 0%,#DCE4EF 100%)' : 'linear-gradient(165deg,#E6EAF1 0%,#C4CCDA 100%)';
  const topH = compact ? 46 : 52;
  const padX = compact ? 10 : 14;
  const vsW = compact ? 38 : 58;
  const bodyW = size.w - plateW - padX * 2;
  const colGap = compact ? 4 : 8;
  const teamW = (bodyW - vsW - colGap * 2) / 2;
  const nameBox = teamW - (compact ? 8 : 16);
  const bodyH = size.h - 5 - topH - 1 - 20;
  const maxPx = Math.max(24, Math.min(large ? 80 : 62, Math.floor((bodyH - 18) / 2.35)));
  const numPx = courtNumberPx(cell.courtNo, plateW, Math.min(large ? 110 : 76, Math.floor(size.h * 0.3)));
  const ids4 = m ? [...m.team1, ...m.team2] : [];
  const nameItems = ids4.map((id) => { const pl = playerOf(players, id); return { name: pl.name, stars: pl.stars }; });
  // 세로로 긴 카드(폭/높이 < 1.5 — 6코트 3×2 · COURTS)는 팀을 위아래로 쌓는다(팀 1 / VS / 팀 2) → 이름 칸 폭이 두 배 가까이 넓어진다.
  //   가로로 넓은 카드(4코트 2×2 등)는 KDK 와 같은 좌우 배치.
  const stacked = !!m && size.w / size.h < 1.5;
  const vsRow = compact ? 28 : 34;
  const blockH = (bodyH - vsRow - 12) / 2;
  const fits = stacked
    ? fitTeamNames(nameItems, bodyW - (compact ? 14 : 22), Math.max(24, Math.min(large ? 96 : 72, Math.floor((blockH - 16) / 2.25))), 22, blockH - 12, 6)
    : fitTeamNames(nameItems, nameBox, maxPx, 22, bodyH - (compact ? 12 : 16), compact ? 6 : 10);

  const team = (ids: readonly string[], key: string, off: number) => (
    <div data-fd-team={key} style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: stacked ? 4 : compact ? 6 : 10, borderRadius: 10, background: 'rgba(255,255,255,0.62)', padding: compact ? '6px 4px' : '8px 8px', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.7)' }}>
      {ids.map((id, i) => {
        const pl = playerOf(players, id);
        return <NameText key={`${key}${i}`} testId={`${key}${i}`} name={pl.name} club={pl.club} stars={pl.stars} fit={fits[off + i]} />;
      })}
    </div>
  );

  return (
    <section
      aria-label={`코트 ${cell.courtNo}`}
      data-fd-court={cell.courtNo}
      data-fd-state={cell.state}
      style={{ position: 'relative', width: '100%', height: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 18, background: backdrop, boxShadow: `0 0 0 1.5px ${accent}, 0 10px 22px rgba(20,62,146,0.14), inset 0 1px 0 rgba(255,255,255,0.6)` }}
    >
      <div style={{ height: 5, flexShrink: 0, background: live ? '#22C55E' : accent }} />
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <div style={{ width: plateW, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, background: plateBg, borderRight: '1px solid rgba(255,255,255,0.22)' }}>
          <span style={{ fontSize: compact ? 11 : 13, fontWeight: 900, letterSpacing: '0.2em', color: 'rgba(255,255,255,0.86)' }}>COURT</span>
          <span style={{ fontSize: numPx, fontWeight: 900, lineHeight: 1, color: '#FFFFFF', ...NUM }}>{cell.courtNo}</span>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ height: topH, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: `0 ${padX}px` }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              {m && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', borderRadius: 999, background: '#E3EAF5', border: '1px solid rgba(14,46,114,0.25)', color: '#0E2E72', fontSize: compact ? 15 : 19, fontWeight: 900, padding: compact ? '3px 10px' : '5px 14px', ...NUM }}>
                  R{m.round}<span style={{ opacity: 0.35 }}>·</span>#{m.seq}
                  {showGroup && m.group && <><span style={{ opacity: 0.35 }}>·</span><span style={{ color: '#7A5A00' }}>{groupText(m.group)}</span></>}
                </span>
              )}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              {live ? (
                <>
                  {elapsed && (
                    <span data-fd-timer style={{ display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', borderRadius: 9, background: '#FFFFFF', border: '1.5px solid rgba(14,46,114,0.3)', color: '#0E2E72', fontSize: compact ? 18 : 23, fontWeight: 900, lineHeight: 1, padding: compact ? '4px 8px' : '6px 12px', ...NUM }}>
                      <span style={{ fontSize: '0.62em', opacity: 0.6 }}>⏱</span>{elapsed}
                    </span>
                  )}
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, borderRadius: 8, background: '#16A34A', color: '#FFFFFF', fontSize: compact ? 12 : 15, fontWeight: 900, letterSpacing: '0.14em', padding: compact ? '4px 7px' : '5px 10px' }}>
                    <span style={{ width: 7, height: 7, borderRadius: 99, background: '#FFFFFF' }} />LIVE
                  </span>
                </>
              ) : (
                <span style={{ borderRadius: 8, background: '#7F90A8', color: '#FFFFFF', fontSize: compact ? 12 : 15, fontWeight: 900, letterSpacing: '0.18em', padding: compact ? '4px 8px' : '5px 12px' }}>{cell.state === 'other_group' ? 'OTHER' : 'READY'}</span>
              )}
            </span>
          </div>
          <div style={{ height: 1, flexShrink: 0, margin: `0 ${padX}px`, background: 'rgba(14,46,114,0.18)' }} />
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: m && !stacked ? `minmax(0,1fr) ${vsW}px minmax(0,1fr)` : '1fr', gridTemplateRows: stacked ? `minmax(0,1fr) ${vsRow}px minmax(0,1fr)` : undefined, rowGap: stacked ? 6 : 0, columnGap: colGap, alignItems: 'stretch', padding: `8px ${padX}px 12px` }}>
            {m ? (
              <>
                {team(m.team1, 'a', 0)}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                  {stacked && <span aria-hidden style={{ flex: 1, height: 2, background: 'rgba(14,46,114,0.18)' }} />}
                  <span style={{ flexShrink: 0, width: stacked ? vsRow : vsW - 10, height: stacked ? vsRow : vsW - 10, borderRadius: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0E2E72', color: '#FFFFFF', fontSize: compact ? 13 : 16, fontWeight: 900, letterSpacing: '0.06em' }}>VS</span>
                  {stacked && <span aria-hidden style={{ flex: 1, height: 2, background: 'rgba(14,46,114,0.18)' }} />}
                </div>
                {team(m.team2, 'b', 2)}
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, background: 'rgba(255,255,255,0.28)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.4)', textAlign: 'center' }}>
                {cell.state === 'other_group' ? (
                  <>
                    <p style={{ margin: 0, fontSize: compact ? 26 : 34, fontWeight: 900, color: '#3F506A' }}>{groupText(cell.group) || '다른 조'} 경기 중</p>
                    <p style={{ margin: 0, fontSize: compact ? 14 : 16, fontWeight: 800, color: '#5B6B82' }}>이 전광판 범위 밖 경기</p>
                  </>
                ) : (
                  <>
                    <p style={{ margin: 0, fontSize: compact ? 28 : 38, fontWeight: 900, letterSpacing: '0.22em', color: '#3F506A' }}>STAND BY</p>
                    <p style={{ margin: 0, fontSize: compact ? 15 : 18, fontWeight: 800, color: '#5B6B82' }}>빈 코트 · 다음 경기 배정 대기</p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── MATCH CENTER(KDK MatchCenterPanel) ───────────────────────────────────────
export function MatchCenterPanel({ counts, courtCount, recent, players, size }: {
  counts: { playing: number; waiting: number; complete: number; total: number; percent: number };
  courtCount: number; recent: PublicMatch[]; players: PlayerMap; size: { w: number; h: number };
}) {
  const stats = [
    { label: 'PLAYING', value: `${counts.playing}/${courtCount}`, color: '#16A34A' },
    { label: 'WAITING', value: String(counts.waiting), color: '#B7791F' },
    { label: 'DONE', value: `${counts.complete}/${counts.total}`, color: '#1E4A9E' },
  ];
  const teamBox = (size.w - 88 - 28 - 70 - 64 - 24) / 2;
  const team = (ids: readonly string[], win: boolean) => (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, opacity: win ? 1 : 0.62 }}>
      {ids.map((id) => { const pl = playerOf(players, id); return <NameText key={id} name={pl.name} club={pl.club} stars={pl.stars} box={teamBox} max={19} min={13} align="left" />; })}
    </div>
  );
  return (
    <section data-fd-center aria-label="MATCH CENTER" style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 18, background: 'linear-gradient(165deg,#E9EFF8 0%,#CCD9EC 100%)', boxShadow: '0 0 0 1.5px #0E2E72, 0 10px 22px rgba(20,62,146,0.14)' }}>
      <div style={{ height: 5, flexShrink: 0, background: '#D4AF37' }} />
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <div style={{ width: 88, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, background: 'linear-gradient(180deg,#1E4A9E 0%,#0E2E72 100%)' }}>
          <span style={{ fontSize: 12, fontWeight: 900, letterSpacing: '0.18em', color: '#FFFFFF', textAlign: 'center', lineHeight: 1.3 }}>MATCH<br />CENTER</span>
          <span style={{ fontSize: 30, fontWeight: 900, color: '#FFFFFF', ...NUM }}>{counts.percent}%</span>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, flexShrink: 0 }}>
            {stats.map((s) => (
              <div key={s.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', borderRadius: 10, background: 'rgba(255,255,255,0.75)', padding: '7px 4px' }}>
                <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: '0.2em', color: s.color }}>{s.label}</span>
                <span style={{ fontSize: 28, fontWeight: 900, lineHeight: 1.1, color: '#0A172F', ...NUM }}>{s.value}</span>
              </div>
            ))}
          </div>
          <div style={{ height: 9, flexShrink: 0, borderRadius: 99, background: 'rgba(255,255,255,0.75)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.max(0, Math.min(100, counts.percent))}%`, background: 'linear-gradient(90deg,#2F6FEA,#16A34A)', borderRadius: 99 }} />
          </div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 900, letterSpacing: '0.22em', color: '#3F506A' }}>RECENT RESULTS</p>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 6, overflow: 'hidden' }}>
            {recent.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: 'rgba(255,255,255,0.45)', fontSize: 16, fontWeight: 900, color: '#5B6B82' }}>완료 경기 없음</div>
            ) : recent.map((m) => {
              const s1 = m.score1 ?? 0; const s2 = m.score2 ?? 0;
              return (
                <div key={m.id} style={{ display: 'grid', gridTemplateColumns: `70px minmax(0,1fr) 64px minmax(0,1fr)`, columnGap: 8, alignItems: 'center', borderRadius: 10, background: 'rgba(255,255,255,0.85)', padding: '5px 10px', flexShrink: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 900, color: '#0E2E72', ...NUM }}>#{m.seq}{m.court ? ` · C${m.court}` : ''}</span>
                  {team(m.team1, s1 >= s2)}
                  <span style={{ justifySelf: 'center', borderRadius: 6, background: '#0A172F', color: '#FFFFFF', fontSize: 18, fontWeight: 900, padding: '2px 8px', ...NUM }}>{s1}:{s2}</span>
                  {team(m.team2, s2 >= s1)}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── UP NEXT 레인(KDK UP NEXT LANE + UpNextCard) ─────────────────────────────
export function UpNextLane({ items, waitingTotal, players, showGroup, width }: {
  items: UpNextItem[]; waitingTotal: number; players: PlayerMap; showGroup: boolean; width: number;
}) {
  const slots = 4;
  const cardW = (width - 20 - 92 - 10 - 10 * (slots - 1)) / slots;
  const nameBox = (cardW - 48 - 30 - 12 - 16) / 2;
  return (
    <div data-fd-upnext style={{ height: LANE_H, flexShrink: 0, display: 'flex', gap: 10, borderRadius: 16, background: 'linear-gradient(180deg,#E8ECF2 0%,#D7DEE8 100%)', padding: 10, boxShadow: '0 8px 18px rgba(15,40,95,0.12), inset 0 1px 0 rgba(255,255,255,0.7)' }}>
      <div style={{ width: 92, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRadius: 12, background: 'linear-gradient(160deg,#1E4A9E 0%,#0E2E72 100%)', color: '#FFFFFF' }}>
        <span style={{ fontSize: 12, fontWeight: 900, letterSpacing: '0.2em', color: '#B9D4FF' }}>UP NEXT</span>
        <span style={{ fontSize: 36, fontWeight: 900, lineHeight: 1.05, ...NUM }}>{waitingTotal}</span>
        <span style={{ fontSize: 12, fontWeight: 900, color: '#B9D4FF' }}>대기 경기</span>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: `repeat(${slots},minmax(0,1fr))`, gap: 10 }}>
        {items.length === 0 ? (
          <div style={{ gridColumn: `span ${slots}`, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 12, background: 'rgba(255,255,255,0.75)', fontSize: 20, fontWeight: 900, letterSpacing: '0.12em', color: '#3F506A' }}>대기 경기 없음</div>
        ) : items.map((it, i) => { const fits = fitTeamNames([...it.match.team1, ...it.match.team2].map((id) => { const pl = playerOf(players, id); return { name: pl.name, stars: pl.stars }; }), nameBox, 26, 16, LANE_H - 20 - 30 - 10, 3); return (
          <div key={it.match.id} data-fd-next={it.match.seq} style={{ display: 'flex', minWidth: 0, overflow: 'hidden', borderRadius: 12, background: '#FFFFFF', boxShadow: i === 0 ? '0 0 0 2px #D4AF37, 0 3px 8px rgba(31,75,160,0.18)' : '0 0 0 1px rgba(14,46,114,0.25), 0 2px 6px rgba(31,49,87,0.1)' }}>
            <div style={{ width: 48, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: i === 0 ? 'linear-gradient(180deg,#E6C14E,#B8922A)' : 'linear-gradient(180deg,#1E4A9E,#0E2E72)', color: '#FFFFFF', fontSize: 24, fontWeight: 900, ...NUM }}>
              {String(i + 1).padStart(2, '0')}
            </div>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <div style={{ height: 30, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: '#E8F0FB', borderBottom: '1px solid rgba(26,82,172,0.2)', padding: '0 8px', whiteSpace: 'nowrap' }}>
                <span style={{ borderRadius: 5, background: '#0E2E72', color: '#FFFFFF', fontSize: 15, fontWeight: 900, padding: '1px 8px', ...NUM }}>#{it.match.seq}</span>
                <span style={{ fontSize: 14, fontWeight: 900, color: '#0E2E72', ...NUM }}>R{it.match.round}</span>
                {showGroup && it.match.group && <span style={{ fontSize: 14, fontWeight: 900, color: '#7A5A00' }}>{groupText(it.match.group)}</span>}
                {it.busy && <span title="이 경기 선수가 지금 다른 코트에서 경기 중" style={{ borderRadius: 5, background: '#F2C765', color: '#3A2600', fontSize: 12, fontWeight: 900, padding: '1px 6px' }}>선수 경기 중</span>}
              </div>
              <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 30px minmax(0,1fr)', columnGap: 6, alignItems: 'center', padding: '4px 8px' }}>
                {[it.match.team1, null, it.match.team2].map((ids, k) => ids === null ? (
                  <span key="vs" style={{ width: 28, height: 28, borderRadius: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#050D20', color: '#FFFFFF', fontSize: 11, fontWeight: 900 }}>VS</span>
                ) : (
                  <div key={k} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                    {ids.map((id, j) => { const pl = playerOf(players, id); return <NameText key={id} testId={`n${k}${j}`} name={pl.name} club={pl.club} stars={pl.stars} fit={fits[(k === 0 ? 0 : 2) + j]} />; })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ); })}
      </div>
    </div>
  );
}

// ─── 순위 공용 ───────────────────────────────────────────────────────────────
const diffText = (d: number) => (d > 0 ? `+${d}` : String(d));
const diffInk = (d: number) => (d > 0 ? '#0C6E36' : d < 0 ? '#B12830' : '#5B6B82');

function PodiumCard({ slot, box, big, dark }: { slot: { rank: 1 | 2 | 3; rows: PublicRankingRow[] }; box: number; big?: boolean; dark?: boolean }) {
  const first = slot.rows[0];
  const medal = slot.rank === 1 ? ['#FCEEC0', '#E4C262', '#A87A1E'] : slot.rank === 2 ? ['#ECF1F8', '#B6C5DA', '#7B8AA0'] : ['#F1CFA0', '#B57543', '#8A4E18'];
  return (
    <div data-fd-podium={slot.rank} style={{ minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', gap: 4, borderRadius: 14, border: `1.5px solid ${medal[2]}`, background: `linear-gradient(160deg,${medal[0]} 0%,${medal[1]} 100%)`, padding: big ? '14px 12px' : '8px 6px', textAlign: 'center' }}>
      <span style={{ width: big ? 64 : 38, height: big ? 64 : 38, borderRadius: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', background: medal[2], color: '#FFFFFF', fontSize: big ? 34 : 20, fontWeight: 900 }}>{slot.rank}</span>
      {first ? (
        <>
          <NameText name={first.display_name} club={first.club} stars={first.star_level} box={box} max={big ? 54 : 24} min={big ? 24 : 13} dark={dark && false} />
          {slot.rows.length > 1 && <span style={{ fontSize: big ? 18 : 12, fontWeight: 900, color: '#3A2A08' }}>공동 {slot.rows.length}명</span>}
          <span style={{ fontSize: big ? 24 : 14, fontWeight: 900, color: '#2C1A00', ...NUM }}>{first.wins}승 {first.losses}패 · <span style={{ color: diffInk(first.diff) }}>{diffText(first.diff)}</span></span>
        </>
      ) : <span style={{ fontSize: big ? 22 : 14, fontWeight: 900, color: '#5B4A20' }}>—</span>}
    </div>
  );
}

function RankRow({ r, h, nameBox, nameMax, showGroup }: { r: PublicRankingRow; h: number; nameBox: number; nameMax: number; showGroup: boolean }) {
  const f = Math.max(15, Math.min(26, Math.round(h * 0.36)));
  return (
    <div data-fd-rankrow={r.rank} style={{ height: h, flexShrink: 0, display: 'grid', gridTemplateColumns: `${Math.round(f * 2)}px minmax(0,1fr) ${Math.round(f * 2.1)}px ${Math.round(f * 2.1)}px ${Math.round(f * 2.7)}px`, columnGap: 6, alignItems: 'center', padding: '0 10px', borderBottom: '1px solid rgba(60,80,110,0.18)', background: r.rank % 2 === 0 ? '#FFFFFF' : '#EEF3F9' }}>
      <span style={{ textAlign: 'center', fontSize: f, fontWeight: 900, color: '#3F2C08', ...NUM }}>{r.rank}</span>
      <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
        <NameText name={r.display_name} club={r.club} stars={r.star_level} box={nameBox - (showGroup && r.group_label ? f * 1.6 : 0)} max={nameMax} min={14} align="left" />
        {showGroup && r.group_label && <span style={{ flexShrink: 0, borderRadius: 5, border: '1px solid #B8922A', color: '#7A5A00', fontSize: Math.round(f * 0.62), fontWeight: 900, padding: '0 5px' }}>{r.group_label}</span>}
      </div>
      <span style={{ textAlign: 'center', fontSize: f, fontWeight: 900, color: '#3F2C08', ...NUM }}>{r.wins}</span>
      <span style={{ textAlign: 'center', fontSize: f, fontWeight: 900, color: '#7A6655', ...NUM }}>{r.losses}</span>
      <span style={{ textAlign: 'right', fontSize: f, fontWeight: 900, color: diffInk(r.diff), ...NUM }}>{diffText(r.diff)}</span>
    </div>
  );
}

function RankListHead({ f }: { f: number }) {
  return (
    <div style={{ height: 32, flexShrink: 0, display: 'grid', gridTemplateColumns: `${Math.round(f * 2)}px minmax(0,1fr) ${Math.round(f * 2.1)}px ${Math.round(f * 2.1)}px ${Math.round(f * 2.7)}px`, columnGap: 6, alignItems: 'center', padding: '0 10px', background: '#E8D8A8', fontSize: 13, fontWeight: 900, letterSpacing: '0.1em', color: '#4F3A0D' }}>
      <span style={{ textAlign: 'center' }}>순위</span><span>선수</span><span style={{ textAlign: 'center' }}>승</span><span style={{ textAlign: 'center' }}>패</span><span style={{ textAlign: 'right' }}>득실</span>
    </div>
  );
}

// ─── RANKING TOWER(FULL 오른쪽 · KDK Ranking Tower 구조 + 페이지 전환) ───────
export function RankingTower({ label, rows, listRows, hasResults, page, pages, showGroup, updated, fade }: {
  label: string; rows: PublicRankingRow[]; listRows: PublicRankingRow[]; hasResults: boolean;
  page: number; pages: number; showGroup: boolean; updated: string; fade: boolean;
}) {
  const rowH = 56;
  const f = Math.round(rowH * 0.36);
  const nameBox = ASIDE_W - 20 - 12 - Math.round(f * 2) - Math.round(f * 2.1) * 2 - Math.round(f * 2.7) - 24;
  return (
    <aside data-fd-ranking aria-label={`순위 ${label}`} style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16, background: '#FBF6E5', boxShadow: '0 0 0 1.5px #C9B274, 0 14px 28px rgba(80,60,20,0.16)' }}>
      <div style={{ height: 52, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 18px', background: 'linear-gradient(180deg,#142340 0%,#0A1A33 100%)', boxShadow: 'inset 0 -2px 0 rgba(255,200,90,0.3)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span style={{ width: 3, height: 22, background: '#E6C14E', borderRadius: 2 }} />
          <span style={{ fontSize: 20, fontWeight: 900, letterSpacing: '0.18em', color: '#E6C14E', whiteSpace: 'nowrap' }}>★ RANKING · {label}</span>
        </span>
        {hasResults && pages > 1 && <span data-fd-page style={{ fontSize: 16, fontWeight: 900, color: '#FFFFFF', ...NUM }}>{page + 1} / {pages}</span>}
      </div>
      {!hasResults ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24, textAlign: 'center' }}>
          <span style={{ fontSize: 22, fontWeight: 900, color: '#7A5A00' }}>순위 집계 전</span>
          <span style={{ fontSize: 16, fontWeight: 800, color: '#9C7E3A', lineHeight: 1.5 }}>첫 경기 결과가 확정되면<br />서버 공식 순위가 표시됩니다</span>
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8, padding: 8 }}>
          <div style={{ height: 176, flexShrink: 0, display: 'grid', gridTemplateColumns: '1fr 1.15fr 1fr', gap: 8, alignItems: 'end' }}>
            {podiumSlots(rows).map((s) => (
              <div key={s.rank} style={{ height: s.rank === 1 ? '100%' : s.rank === 2 ? '88%' : '80%', minWidth: 0 }}>
                <PodiumCard slot={s} box={(ASIDE_W - 16 - 16) / 3.15 * (s.rank === 1 ? 1.15 : 1) - 14} />
              </div>
            ))}
          </div>
          <RankListHead f={f} />
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', opacity: fade ? 0 : 1, transition: 'opacity 300ms ease' }} className="fd-fade">
            {listRows.length === 0
              ? <div style={{ padding: 16, fontSize: 16, fontWeight: 800, color: '#9C7E3A', textAlign: 'center' }}>4위 이하 선수 없음</div>
              : listRows.map((r) => <RankRow key={r.player_id} r={r} h={rowH} nameBox={nameBox} nameMax={24} showGroup={showGroup} />)}
          </div>
        </div>
      )}
      <div style={{ height: 40, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 18px', borderTop: '1px solid rgba(201,178,116,0.6)', background: 'linear-gradient(180deg,#F3EAD0 0%,#E5D2A0 100%)', fontSize: 13, fontWeight: 900, letterSpacing: '0.1em', color: '#4F3A0D', whiteSpace: 'nowrap' }}>
        <span>TOTAL {rows.length} PLAYERS</span><span style={NUM}>UPDATED {updated}</span>
      </div>
    </aside>
  );
}

// ─── RANKING 전용 화면(layout=RANKING) ────────────────────────────────────────
export function RankingBoard({ label, rows, listRows, hasResults, page, pages, showGroup, height, fade }: {
  label: string; rows: PublicRankingRow[]; listRows: PublicRankingRow[]; hasResults: boolean; page: number; pages: number; showGroup: boolean; height: number; fade: boolean;
}) {
  const leftW = 560;
  const listW = (W - PAD * 2 - leftW - MAIN_GAP - 16) / 2;
  const rowH = Math.floor((height - 52 - 32 - 16) / 10);
  const f = Math.max(15, Math.min(26, Math.round(rowH * 0.36)));
  const nameBox = listW - 20 - Math.round(f * 2) - Math.round(f * 2.1) * 2 - Math.round(f * 2.7) - 24;
  // 한 페이지 20명 = 왼쪽 10 · 오른쪽 10(서버 순서 그대로).
  const cols = [listRows.slice(0, 10), listRows.slice(10, 20)];
  return (
    <div data-fd-rankingboard style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: `${leftW}px minmax(0,1fr)`, gap: MAIN_GAP }}>
      <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, borderRadius: 16, background: '#FBF6E5', boxShadow: '0 0 0 1.5px #C9B274', padding: 12 }}>
        <p style={{ margin: 0, fontSize: 22, fontWeight: 900, letterSpacing: '0.2em', color: '#7A5A00' }}>★ TOP 3 · {label}</p>
        {hasResults ? (
          [1, 0, 2].map((i) => podiumSlots(rows)[i]).map((s) => (
            <div key={s.rank} style={{ flex: 1, minHeight: 0 }}><PodiumCard slot={s} box={leftW - 60} big /></div>
          ))
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', fontSize: 28, fontWeight: 900, color: '#7A5A00', lineHeight: 1.5 }}>순위 집계 전<br /><span style={{ fontSize: 20, color: '#9C7E3A' }}>첫 경기 결과가 확정되면 표시됩니다</span></div>
        )}
      </div>
      <div style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16, background: '#FBF6E5', boxShadow: '0 0 0 1.5px #C9B274' }}>
        <div style={{ height: 52, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', background: 'linear-gradient(180deg,#142340 0%,#0A1A33 100%)' }}>
          <span style={{ fontSize: 20, fontWeight: 900, letterSpacing: '0.18em', color: '#E6C14E' }}>RANKING · {label} · 전체 {rows.length}명</span>
          {hasResults && pages > 1 && <span data-fd-page style={{ fontSize: 18, fontWeight: 900, color: '#FFFFFF', ...NUM }}>{page + 1} / {pages}</span>}
        </div>
        {hasResults && (
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, padding: 8, opacity: fade ? 0 : 1, transition: 'opacity 300ms ease' }} className="fd-fade">
            {cols.map((c, i) => (
              <div key={i} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <RankListHead f={f} />
                {c.map((r) => <RankRow key={r.player_id} r={r} h={rowH} nameBox={nameBox} nameMax={34} showGroup={showGroup} />)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 어두운 배경(WELCOME · FINAL · 안내) ──────────────────────────────────────
export function ArenaBackdrop() {
  return (
    <>
      <div aria-hidden style={{ position: 'absolute', inset: 0, background: 'radial-gradient(120% 80% at 50% 0%,#13213A 0%,#0B1424 60%)' }} />
      <div aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 520, background: 'linear-gradient(160deg,#3373F2,#1B4BC2)', clipPath: 'polygon(0 0,62% 0,30% 100%,0 100%)', opacity: 0.85 }} />
      <div aria-hidden style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 520, background: 'linear-gradient(200deg,#CB5520,#C24E19 45%,#632D19)', clipPath: 'polygon(70% 0,100% 0,100% 100%,38% 100%)', opacity: 0.85 }} />
    </>
  );
}

function fitTitlePx(title: string, box: number, max: number, min: number) {
  const em = Math.max(1, Array.from(title).reduce((a, ch) => a + (/\s/.test(ch) ? 0.3 : /[\x21-\x7E]/.test(ch) ? 0.62 : 1), 0));
  return Math.max(min, Math.min(max, Math.floor(box / em)));
}

export function WelcomeScreen({ p, info, scopeLabel }: { p: PublicEventPayload; info: Array<{ k: string; v: string }>; scopeLabel: string | null }) {
  const clubs = orderedClubs(p.clubs);
  const stage = p.event.status === 'draw' ? '대진 공개 · 곧 경기를 시작합니다' : '참가 명단 공개 · 대진을 준비하고 있습니다';
  return (
    <div data-fd-screen="welcome" style={{ position: 'absolute', inset: 0, color: '#FFFFFF' }}>
      <ArenaBackdrop />
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 34, padding: PAD }}>
        <p style={{ margin: 0, fontSize: 30, fontWeight: 900, letterSpacing: '0.42em', color: '#E6C14E' }}>FRIENDSHIP MATCH{scopeLabel ? ` · ${scopeLabel}` : ''}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 56 }}>
          <div style={{ background: 'rgba(255,255,255,0.96)', borderRadius: 40, padding: 22 }}><ClubLogo club={clubs[0]} size={260} /></div>
          <span style={{ fontSize: 96, fontWeight: 900, color: '#E6C14E' }}>×</span>
          <div style={{ background: 'rgba(255,255,255,0.96)', borderRadius: 40, padding: 22 }}><ClubLogo club={clubs[1]} size={260} /></div>
        </div>
        <h1 data-fd-title style={{ margin: 0, maxWidth: 1600, textAlign: 'center', fontSize: fitTitlePx(p.event.title, 1600, 112, 56), fontWeight: 900, lineHeight: 1.08, letterSpacing: '-0.01em', overflowWrap: 'anywhere' }}>{p.event.title}</h1>
        <p style={{ margin: 0, fontSize: 40, fontWeight: 900, letterSpacing: '0.24em', color: '#E6ECF5' }}>TWO CLUBS. ONE COURT.</p>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 1760 }}>
          {info.map((x) => (
            <div key={x.k} style={{ minWidth: 220, maxWidth: 640, borderRadius: 16, background: 'rgba(11,20,36,0.82)', border: '1px solid #2A3B57', padding: '14px 26px', textAlign: 'center' }}>
              <p style={{ margin: 0, fontSize: 18, fontWeight: 900, letterSpacing: '0.2em', color: '#8CA0BD' }}>{x.k}</p>
              <p style={{ margin: '6px 0 0', fontSize: 38, fontWeight: 900, color: '#FFFFFF', overflowWrap: 'anywhere', ...NUM }}>{x.v}</p>
            </div>
          ))}
        </div>
        <p data-fd-stage style={{ margin: 0, borderRadius: 999, border: '2px solid #D4AF37', padding: '10px 34px', fontSize: 28, fontWeight: 900, color: '#E6C14E' }}>{stage}</p>
      </div>
    </div>
  );
}

export function FinalScreen({ p, label, rows, clubScore, stats, groupWinners }: {
  p: PublicEventPayload; label: string; rows: PublicRankingRow[]; clubScore: ClubScoreView;
  stats: Array<{ k: string; v: string }>; groupWinners: Array<{ group: string; row: PublicRankingRow | null }>;
}) {
  const clubs = orderedClubs(p.clubs);
  const shown = clubScore.visibility === 'shown';
  const byCode = new Map((shown ? clubScore.rows : []).map((r) => [r.club_code, r]));
  const slots = podiumSlots(rows);
  const hasTop = slots.some((s) => s.rows.length > 0);
  return (
    <div data-fd-screen="final" style={{ position: 'absolute', inset: 0, color: '#FFFFFF' }}>
      <ArenaBackdrop />
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, padding: `${PAD}px ${PAD + 40}px` }}>
        <p style={{ margin: 0, fontSize: 26, fontWeight: 900, letterSpacing: '0.4em', color: '#E6C14E' }}>FRIENDSHIP MATCH · {label}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 40 }}>
          {clubs.slice(0, 2).map((c, i) => (
            <React.Fragment key={c.code}>
              {i === 1 && (
                <div style={{ textAlign: 'center' }}>
                  <p style={{ margin: 0, fontSize: shown ? 120 : 150, fontWeight: 900, lineHeight: 1, letterSpacing: '0.06em' }}>FINAL</p>
                  {shown && <p style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 900, letterSpacing: '0.3em', color: '#E6C14E' }}>FINAL CLUB SCORE</p>}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexDirection: i === 0 ? 'row' : 'row-reverse' }}>
                <div style={{ background: 'rgba(255,255,255,0.96)', borderRadius: 30, padding: 14 }}><ClubLogo club={c} size={shown ? 170 : 200} /></div>
                {shown && <span data-fd-finalscore style={{ fontSize: 130, fontWeight: 900, lineHeight: 1, color: CLUB_INK_DARK[sideOfClub(c.code)], ...NUM }}>{byCode.get(c.code)?.games ?? 0}</span>}
              </div>
            </React.Fragment>
          ))}
        </div>
        <div aria-label="TOP 3" style={{ width: '100%', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1.22fr 1fr', gap: 22, alignItems: 'end', background: 'rgba(11,20,36,0.86)', border: '1px solid #2A3B57', borderTop: '4px solid #D4AF37', borderRadius: 18, padding: 22 }}>
          {hasTop ? slots.map((s) => (
            <div key={s.rank} style={{ height: s.rank === 1 ? '100%' : '86%', minWidth: 0 }}>
              <PodiumCard slot={s} box={(W - 2 * (PAD + 40) - 44 - 44) / 3.22 * (s.rank === 1 ? 1.22 : 1) - 30} big />
            </div>
          )) : (
            <div style={{ gridColumn: 'span 3', alignSelf: 'center', textAlign: 'center', fontSize: 34, fontWeight: 900, color: '#8CA0BD' }}>완료된 경기가 없어 순위가 없습니다</div>
          )}
        </div>
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexShrink: 0 }}>
          <div style={{ display: 'flex', gap: 14 }}>
            {stats.map((x) => (
              <div key={x.k} style={{ borderRadius: 14, background: 'rgba(11,20,36,0.86)', border: '1px solid #2A3B57', padding: '10px 22px', textAlign: 'center' }}>
                <p style={{ margin: 0, fontSize: 15, fontWeight: 900, letterSpacing: '0.18em', color: '#8CA0BD' }}>{x.k}</p>
                <p style={{ margin: '4px 0 0', fontSize: 34, fontWeight: 900, ...NUM }}>{x.v}</p>
              </div>
            ))}
            {groupWinners.map((g) => (
              <div key={g.group} style={{ borderRadius: 14, background: 'rgba(11,20,36,0.86)', border: '1px solid #8A6D1F', padding: '10px 22px', textAlign: 'center', maxWidth: 360 }}>
                <p style={{ margin: 0, fontSize: 15, fontWeight: 900, letterSpacing: '0.18em', color: '#E6C14E' }}>{g.group}조 1위</p>
                {g.row ? <NameText name={g.row.display_name} club={g.row.club} stars={g.row.star_level} box={300} max={32} min={18} dark /> : <p style={{ margin: 0, fontSize: 28, fontWeight: 900 }}>—</p>}
              </div>
            ))}
          </div>
          <p style={{ margin: 0, textAlign: 'right', fontSize: 30, fontWeight: 900, lineHeight: 1.35 }}>
            함께해 주셔서 감사합니다<br />
            <span style={{ color: CLUB_INK_DARK.ty }}>{clubs[0]?.short_name || clubs[0]?.name || 'TEYEON'}</span>
            <span style={{ color: '#E6C14E' }}> × </span>
            <span style={{ color: CLUB_INK_DARK.mz }}>{clubs[1]?.short_name || clubs[1]?.name || 'MINAMZ'}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

export function NoticeScreen({ title, body, tone = 'info', action }: { title: string; body?: React.ReactNode; tone?: 'info' | 'warn'; action?: React.ReactNode }) {
  return (
    <div data-fd-screen="notice" style={{ position: 'absolute', inset: 0, color: '#FFFFFF' }}>
      <ArenaBackdrop />
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 26, padding: PAD, textAlign: 'center' }}>
        <p style={{ margin: 0, fontSize: 28, fontWeight: 900, letterSpacing: '0.4em', color: '#E6C14E' }}>FRIENDSHIP MATCH</p>
        <h1 style={{ margin: 0, fontSize: 76, fontWeight: 900, color: tone === 'warn' ? '#F2C765' : '#FFFFFF', maxWidth: 1600 }}>{title}</h1>
        {body && <div style={{ fontSize: 34, fontWeight: 800, color: '#C9D6EA', lineHeight: 1.5, maxWidth: 1500 }}>{body}</div>}
        {action}
      </div>
    </div>
  );
}
