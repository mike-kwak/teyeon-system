'use client';

// FRIENDSHIP 전광판 화면 부품 — 1920×1080 캔버스 px 기준(바깥에서 contain scale).
//
//   KDK 전광판(app/kdk/display/page.tsx · 수정 안 함)에서 옮겨 온 구조(F6):
//     · CourtCard: 왼쪽 세로 COURT 번호 plate + 위 정보줄(라운드 · 경기 · 타이머 · LIVE) + 팀 이름판 2개 + VS
//     · UP NEXT 레인 · MATCH CENTER(3코트 4번째 칸) · RANKING TOWER(시상대 2·1·3 + 목록 + TOTAL/UPDATED)
//   F8 디자인 통합:
//     · 색은 displayTheme 토큰(light · dark) — 부품 · 배치는 하나. 기본 테마는 FriendshipDisplay 가 정한다.
//     · 숫자 · 영문 = Barlow Condensed(next/font 자체 호스팅 · 없으면 시스템 글꼴) · 한글 = Noto Sans KR → 시스템 한글.
//     · 선수명 = 소속색 + TY/MZ 배지(색만으로 소속을 구분하지 않음 · Handoff 03) + ★/★★. A/B조 = 회색 중립 라벨.
//     · 헤더 장식은 아래 2색 띠(파랑 | 주황 같은 폭)로만 — 상태 표시와 겹치지 않는다.
//   ⚠ 여백은 inline style — 전역 Stitches '*' { padding: 0 } 리셋이 Tailwind p-* 를 덮는다(KDK 94d5a5a 와 같은 이유).

import React from 'react';
import type { PublicClub, PublicEventPayload, PublicMatch, PublicRankingRow } from '@/lib/friendship/types';
import type { CourtCell } from '@/lib/friendship/displayParams';
import { clubBadge, clubSide, starText, type PlayerMap } from '@/lib/friendship/publicModel';
import { courtNumberPx, fitName, fitTeamNames, formatElapsedClock, podiumSlots, type UpNextItem } from '@/lib/friendship/displayModel';
import type { ClubScoreView } from '@/lib/friendship/ranking';
import { clubLogo, orderedClubs } from '@/components/friendship/public/PublicKit';
import { FONT_KR, FONT_NUM, useDisplayTheme, type DisplayTheme } from './displayTheme';

export const W = 1920;
export const H = 1080;
export const PAD = 40;
export const HEADER_H = 92;
export const HEADER_H_COMPACT = 76;
export const STACK_GAP = 14;
export const MAIN_GAP = 16;
export const ASIDE_W = 470;
export const LANE_H = 176;

/** 어두운 배경(WELCOME · FINAL) 이름색 — Handoff 다크 소속색(MINAMZ 는 톤다운). */
export const CLUB_INK_DARK = { ty: '#8DB0FF', mz: '#F0985F', other: '#E6ECF5' } as const;
const NUM: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', fontFamily: FONT_NUM };
/** 소속 배지(TY/MZ) 폭 — 이름 크기 계산에 더하는 em. */
export const BADGE_EM = 0.95;

const sideOfClub = (code: string | undefined) => clubSide(code ?? '');
const nameInk = (t: DisplayTheme, club: string | undefined) => t.club[sideOfClub(club)];
const badgeBg = (t: DisplayTheme, club: string | undefined) => {
  const s = sideOfClub(club);
  return s === 'ty' ? t.club.badgeTy : s === 'mz' ? t.club.badgeMz : t.club.badgeOther;
};

// ─── 선수명(배지 · 이름 · 별) ─────────────────────────────────────────────────
export function NameText({ name, club, stars, box = 0, max = 0, min = 0, fit: fixed, dark, align = 'center', testId, badge = false }: {
  name: string; club: string | undefined; stars: number; box?: number; max?: number; min?: number; fit?: { px: number; wrap: boolean }; dark?: boolean; align?: 'center' | 'left'; testId?: string; badge?: boolean;
}) {
  const t = useDisplayTheme();
  const fit = fixed ?? fitName(name, stars + (badge ? BADGE_EM / 0.62 : 0), box, max, min);
  const ink = dark !== undefined ? (dark ? CLUB_INK_DARK : { ty: '#1747C8', mz: '#B0480F', other: '#2A3550' })[sideOfClub(club)] : nameInk(t, club);
  const star = dark === undefined ? t.club.star : dark ? '#E6C14E' : '#A87F12';
  return (
    <p
      data-fd-name={testId ?? ''}
      style={{
        margin: 0, maxWidth: '100%', fontSize: fit.px, lineHeight: 1.1, fontWeight: 900, letterSpacing: '-0.015em', color: ink, fontFamily: FONT_KR,
        whiteSpace: fit.wrap ? 'normal' : 'nowrap', overflowWrap: 'anywhere', wordBreak: 'keep-all', textAlign: align,
      }}
    >
      {badge && (
        <span data-fd-badge aria-label={`소속 ${clubBadge(club ?? '')}`} style={{ display: 'inline-block', verticalAlign: '0.18em', marginRight: '0.22em', fontSize: '0.38em', lineHeight: 1, padding: '0.2em 0.3em', borderRadius: '0.18em', fontFamily: FONT_NUM, fontWeight: 700, letterSpacing: '0.04em', ...(t.club.badgeSolid ? { background: badgeBg(t, club), color: '#FFFFFF' } : { background: 'transparent', color: badgeBg(t, club), boxShadow: `inset 0 0 0 1.5px ${badgeBg(t, club)}`, opacity: 0.85 }) }}>
          {clubBadge(club ?? '').slice(0, 3)}
        </span>
      )}
      {name}
      {stars > 0 && <span aria-label={`입상 ${stars}`} style={{ fontSize: '0.55em', color: star, marginLeft: '0.15em', verticalAlign: '0.32em', letterSpacing: 0 }}>{starText(stars)}</span>}
    </p>
  );
}

function playerOf(players: PlayerMap, id: string) {
  const p = players.get(id);
  return { name: p?.name ?? '선수 정보 없음', club: p?.club, stars: p?.stars ?? 0 };
}

export const groupText = (g: string | null | undefined) => (g ? `${g}조` : '');

/** A/B조 중립 라벨 — 회색 테두리(클럽 파랑 · 주황과 섞지 않는다). */
export function GroupTag({ g, size = 16 }: { g: string | null | undefined; size?: number }) {
  const t = useDisplayTheme();
  if (!g) return null;
  return (
    <span data-fd-group style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', borderRadius: 6, border: `1.5px solid ${t.group.border}`, background: t.group.bg, color: t.group.ink, fontSize: size, fontWeight: 800, lineHeight: 1, padding: `${Math.round(size * 0.22)}px ${Math.round(size * 0.4)}px`, fontFamily: FONT_KR, whiteSpace: 'nowrap' }}>
      {g}조
    </span>
  );
}

// ─── 헤더 통계(KDK HeaderStat) ────────────────────────────────────────────────
export function HeaderStat({ title, value, color }: { title: string; value: number | string; color: string }) {
  return (
    <div style={{ height: 60, minWidth: 92, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: 'rgba(255,255,255,0.08)', padding: '0 12px', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)' }}>
      <p style={{ margin: 0, fontSize: 13, fontWeight: 800, letterSpacing: '0.18em', color, fontFamily: FONT_NUM }}>{title}</p>
      <p style={{ margin: '2px 0 0', fontSize: 32, fontWeight: 800, lineHeight: 1, color: '#FFFFFF', ...NUM }}>{value}</p>
    </div>
  );
}

// ─── 클럽 로고(공식 파일 그대로 · 같은 크기) ───────────────────────────────────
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

/** 양 클럽 브랜드 띠(파랑 | 주황 같은 폭). */
function BrandBar({ height }: { height: number }) {
  return (
    <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height, display: 'flex' }}>
      <span style={{ flex: 1, background: 'linear-gradient(90deg,#1B4BC2,#3373F2)' }} />
      <span style={{ flex: 1, background: 'linear-gradient(90deg,#C24E19,#9C4119)' }} />
    </div>
  );
}

// ─── LIVE 헤더(KDK 3단 구조 + 교류전 브랜드) ──────────────────────────────────
export function LiveHeader({ p, scopeLabel, compact, stats, clock, link, overflow, clubScore }: {
  p: PublicEventPayload; scopeLabel: string; compact?: boolean;
  stats: { playing: number; waiting: number; done: string; percent: number };
  clock: string; link: { label: string; color: string; ink?: string };
  overflow: PublicMatch[]; clubScore: ClubScoreView;
}) {
  const clubs = orderedClubs(p.clubs);
  const h = compact ? HEADER_H_COMPACT : HEADER_H;
  return (
    <header
      data-fd-header
      style={{
        height: h, flexShrink: 0, position: 'relative', overflow: 'hidden', borderRadius: 14,
        display: 'grid', gridTemplateColumns: 'minmax(0,auto) minmax(0,1fr) auto', alignItems: 'center', columnGap: 20,
        padding: '0 24px 6px', background: 'linear-gradient(180deg,#1B2B44 0%,#0E1A2E 100%)', color: '#FFFFFF',
        boxShadow: '0 14px 28px rgba(5,11,22,0.32), inset 0 1px 0 rgba(255,255,255,0.1)',
      }}
    >
      <BrandBar height={6} />
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 16, minWidth: 0, maxWidth: 780 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#FFFFFF', borderRadius: 12, padding: '4px 10px', flexShrink: 0 }}>
          <ClubLogo club={clubs[0]} size={compact ? 46 : 56} />
          <span style={{ color: '#0B1424', fontWeight: 900, fontSize: 18 }}>×</span>
          <ClubLogo club={clubs[1]} size={compact ? 46 : 56} />
        </div>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 15, fontWeight: 800, letterSpacing: '0.22em', color: '#E6C14E', whiteSpace: 'nowrap', fontFamily: FONT_NUM }}>FRIENDSHIP MATCH · LIVE · {scopeLabel}</p>
          <h1 style={{ margin: '2px 0 0', fontSize: compact ? 28 : 34, fontWeight: 900, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: FONT_KR }}>{p.event.title}</h1>
        </div>
      </div>
      <div style={{ position: 'relative', minWidth: 0, display: 'flex', justifyContent: 'center' }}>
        {overflow.length > 0 ? (
          <div data-fd-overflow style={{ display: 'flex', alignItems: 'center', gap: 10, borderRadius: 12, background: '#F2C765', color: '#3A2600', padding: '8px 16px', maxWidth: '100%', minWidth: 0 }}>
            <span style={{ fontSize: 20 }}>⚠</span>
            <span style={{ fontSize: 18, fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
        <div style={{ height: 60, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', borderLeft: '1px solid rgba(255,255,255,0.2)', paddingLeft: 14, gap: 4 }}>
          <span data-fd-link style={{ borderRadius: 999, background: link.color, color: link.ink ?? '#FFFFFF', fontSize: 14, fontWeight: 900, letterSpacing: '0.06em', padding: '3px 10px', whiteSpace: 'nowrap', fontFamily: FONT_KR }}>{link.label}</span>
          <p style={{ margin: 0, fontSize: 34, fontWeight: 800, lineHeight: 1, ...NUM }}>{clock}</p>
        </div>
      </div>
    </header>
  );
}

function ClubLegend({ clubs }: { clubs: PublicClub[] }) {
  return (
    <div style={{ display: 'flex', gap: 18, alignItems: 'center', background: 'rgba(255,255,255,0.07)', borderRadius: 12, padding: '8px 18px' }}>
      {clubs.slice(0, 2).map((c) => {
        const s = sideOfClub(c.code);
        return (
          <span key={c.code} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 19, fontWeight: 900, color: CLUB_INK_DARK[s], fontFamily: FONT_KR }}>
            <span style={{ fontSize: 12, fontFamily: FONT_NUM, fontWeight: 800, color: '#FFFFFF', background: s === 'ty' ? '#2F63D6' : s === 'mz' ? '#B9501C' : '#475569', borderRadius: 4, padding: '2px 5px' }}>{clubBadge(c.code)}</span>
            {c.short_name || c.name}
          </span>
        );
      })}
      <span style={{ fontSize: 16, fontWeight: 800, color: '#E6C14E' }}>★ 입상</span>
    </div>
  );
}

function ClubScoreStrip({ rows, clubs }: { rows: PublicEventPayload['club_scores'] & object; clubs: PublicClub[] }) {
  const byCode = new Map(rows.map((r) => [r.club_code, r]));
  const two = clubs.slice(0, 2);
  return (
    <div aria-label="클럽 스코어" data-fd-clubscore style={{ display: 'flex', alignItems: 'center', gap: 16, background: 'rgba(255,255,255,0.07)', borderRadius: 12, padding: '6px 18px' }}>
      <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.18em', color: '#E6C14E', fontFamily: FONT_NUM }}>CLUB SCORE</span>
      {two.map((c, i) => (
        <React.Fragment key={c.code}>
          {i === 1 && <span style={{ fontSize: 26, fontWeight: 900, color: '#8CA0BD' }}>:</span>}
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 18, fontWeight: 900, color: CLUB_INK_DARK[sideOfClub(c.code)], fontFamily: FONT_KR }}>{c.short_name || c.name}</span>
            <span style={{ fontSize: 38, fontWeight: 800, color: '#FFFFFF', ...NUM }}>{byCode.get(c.code)?.games ?? 0}</span>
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
  const t = useDisplayTheme();
  const compact = size.w < 560;
  const plateW = compact ? 70 : 104;
  const live = cell.state === 'playing';
  const m = live ? cell.match : null;
  const elapsed = m ? formatElapsedClock(m.started_at, nowMs) : '';
  const topH = compact ? 50 : 58;
  const padX = compact ? 10 : 14;
  const vsW = compact ? 38 : 58;
  const bodyW = size.w - plateW - padX * 2;
  const colGap = compact ? 4 : 8;
  const teamW = (bodyW - vsW - colGap * 2) / 2;
  const nameBox = teamW - (compact ? 8 : 16);
  const bodyH = size.h - 6 - topH - 1 - 20;
  const maxPx = Math.max(24, Math.min(large ? 84 : 64, Math.floor((bodyH - 18) / 2.35)));
  const numPx = courtNumberPx(cell.courtNo, plateW, Math.min(large ? 120 : 84, Math.floor(size.h * 0.32)));
  const ids4 = m ? [...m.team1, ...m.team2] : [];
  const nameItems = ids4.map((id) => { const pl = playerOf(players, id); return { name: pl.name, stars: pl.stars, extraEm: BADGE_EM }; });
  // 세로로 긴 카드(폭/높이 < 1.5 — 6코트 3×2 · COURTS)는 팀을 위아래로(팀 1 / VS / 팀 2) — 이름 칸 폭이 두 배 가까이.
  const stacked = !!m && size.w / size.h < 1.5;
  const vsRow = compact ? 30 : 36;
  const blockH = (bodyH - vsRow - 12) / 2;
  const fits = stacked
    ? fitTeamNames(nameItems, bodyW - (compact ? 14 : 22), Math.max(24, Math.min(large ? 100 : 76, Math.floor((blockH - 16) / 2.25))), 22, blockH - 12, 6)
    : fitTeamNames(nameItems, nameBox, maxPx, 22, bodyH - (compact ? 12 : 16), compact ? 6 : 10);

  const team = (ids: readonly string[], key: string, off: number) => (
    <div data-fd-team={key} style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: stacked ? 4 : compact ? 6 : 10, borderRadius: 10, background: t.card.teamBg, padding: compact ? '6px 4px' : '8px 8px', boxShadow: `inset 0 0 0 1px ${t.card.teamBorder}` }}>
      {ids.map((id, i) => {
        const pl = playerOf(players, id);
        return <NameText key={`${key}${i}`} testId={`${key}${i}`} name={pl.name} club={pl.club} stars={pl.stars} fit={fits[off + i]} badge />;
      })}
    </div>
  );

  return (
    <section
      aria-label={`코트 ${cell.courtNo}`}
      data-fd-court={cell.courtNo}
      data-fd-state={cell.state}
      style={{ position: 'relative', width: '100%', height: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16, background: live ? t.card.liveBg : t.card.emptyBg, boxShadow: `0 0 0 ${live ? 2 : 1.5}px ${live ? t.card.liveBorder : t.card.emptyBorder}, ${t.card.shadow}` }}
    >
      <div style={{ height: 6, flexShrink: 0, background: live ? t.card.strip : t.card.emptyStrip }} />
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <div style={{ width: plateW, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, background: live ? t.card.plateLive : t.card.plateEmpty, borderRight: '1px solid rgba(255,255,255,0.14)' }}>
          <span style={{ fontSize: compact ? 14 : 17, fontWeight: 800, letterSpacing: '0.14em', color: 'rgba(255,255,255,0.86)', fontFamily: FONT_NUM }}>COURT</span>
          <span style={{ fontSize: numPx, fontWeight: 800, lineHeight: 0.95, color: t.card.plateInk, ...NUM }}>{cell.courtNo}</span>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ height: topH, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: `0 ${padX}px` }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              {m && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap', borderRadius: 999, background: t.chip.bg, border: `1px solid ${t.chip.border}`, color: t.chip.ink, fontSize: compact ? 19 : 23, fontWeight: 800, padding: compact ? '2px 10px' : '3px 14px', ...NUM }}>
                  R{m.round}<span style={{ opacity: 0.4 }}>·</span>#{m.seq}
                </span>
              )}
              {m && showGroup && <GroupTag g={m.group} size={compact ? 16 : 19} />}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              {live ? (
                <>
                  {elapsed && (
                    <span data-fd-timer style={{ display: 'flex', alignItems: 'center', whiteSpace: 'nowrap', borderRadius: 9, background: t.timer.bg, border: `1.5px solid ${t.timer.border}`, color: t.timer.ink, fontSize: compact ? 26 : 32, fontWeight: 800, lineHeight: 1, padding: compact ? '3px 9px' : '4px 12px', ...NUM }}>
                      {elapsed}
                    </span>
                  )}
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, borderRadius: 8, background: t.live.bg, color: t.live.ink, fontSize: compact ? 15 : 18, fontWeight: 800, letterSpacing: '0.12em', padding: compact ? '4px 7px' : '5px 10px', fontFamily: FONT_NUM }}>
                    <span style={{ width: 8, height: 8, borderRadius: 99, background: t.live.ink }} />LIVE
                  </span>
                </>
              ) : (
                <span style={{ borderRadius: 8, background: t.ready.bg, color: t.ready.ink, fontSize: compact ? 15 : 18, fontWeight: 800, letterSpacing: '0.16em', padding: compact ? '4px 8px' : '5px 12px', fontFamily: FONT_NUM }}>{cell.state === 'other_group' ? 'OTHER' : 'READY'}</span>
              )}
            </span>
          </div>
          <div style={{ height: 1, flexShrink: 0, margin: `0 ${padX}px`, background: t.card.divider }} />
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: m && !stacked ? `minmax(0,1fr) ${vsW}px minmax(0,1fr)` : '1fr', gridTemplateRows: stacked ? `minmax(0,1fr) ${vsRow}px minmax(0,1fr)` : undefined, rowGap: stacked ? 6 : 0, columnGap: colGap, alignItems: 'stretch', padding: `8px ${padX}px 12px` }}>
            {m ? (
              <>
                {team(m.team1, 'a', 0)}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                  {stacked && <span aria-hidden style={{ flex: 1, height: 2, background: t.card.divider }} />}
                  <span style={{ flexShrink: 0, width: stacked ? vsRow + 8 : vsW - 10, height: stacked ? vsRow : vsW - 10, borderRadius: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', background: t.vs.bg, color: t.vs.ink, fontSize: compact ? 16 : 19, fontWeight: 800, letterSpacing: '0.06em', fontFamily: FONT_NUM }}>VS</span>
                  {stacked && <span aria-hidden style={{ flex: 1, height: 2, background: t.card.divider }} />}
                </div>
                {team(m.team2, 'b', 2)}
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, border: `2px dashed ${t.card.emptyBorder}`, textAlign: 'center' }}>
                {cell.state === 'other_group' ? (
                  <>
                    <p style={{ margin: 0, fontSize: compact ? 28 : 36, fontWeight: 900, color: t.card.standby, fontFamily: FONT_KR }}>{groupText(cell.group) || '다른 조'} 경기 중</p>
                    <p style={{ margin: 0, fontSize: compact ? 16 : 19, fontWeight: 800, color: t.card.standby }}>이 전광판 범위 밖 경기</p>
                  </>
                ) : (
                  <>
                    <p style={{ margin: 0, fontSize: compact ? 34 : 44, fontWeight: 800, letterSpacing: '0.2em', color: t.card.standby, fontFamily: FONT_NUM }}>STAND BY</p>
                    <p style={{ margin: 0, fontSize: compact ? 17 : 20, fontWeight: 800, color: t.card.standby, fontFamily: FONT_KR }}>빈 코트 · 다음 경기 배정 대기</p>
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
  const t = useDisplayTheme();
  const stats = [
    { label: 'PLAYING', value: `${counts.playing}/${courtCount}` },
    { label: 'WAITING', value: String(counts.waiting) },
    { label: 'DONE', value: `${counts.complete}/${counts.total}` },
  ];
  const teamBox = (size.w - 92 - 28 - 76 - 64 - 24) / 2;
  const team = (ids: readonly string[], win: boolean) => (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, opacity: win ? 1 : 0.6 }}>
      {ids.map((id) => { const pl = playerOf(players, id); return <NameText key={id} name={pl.name} club={pl.club} stars={pl.stars} box={teamBox} max={20} min={13} align="left" />; })}
    </div>
  );
  return (
    <section data-fd-center aria-label="MATCH CENTER" style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16, background: t.center.bg, boxShadow: `0 0 0 1.5px ${t.center.border}, ${t.card.shadow}` }}>
      <div style={{ height: 6, flexShrink: 0, background: '#D4AF37' }} />
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <div style={{ width: 92, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, background: t.center.plate }}>
          <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: '0.12em', color: '#FFFFFF', textAlign: 'center', lineHeight: 1.2, fontFamily: FONT_NUM }}>MATCH<br />CENTER</span>
          <span style={{ fontSize: 38, fontWeight: 800, color: '#FFFFFF', ...NUM }}>{counts.percent}%</span>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, flexShrink: 0 }}>
            {stats.map((s) => (
              <div key={s.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', borderRadius: 10, background: t.center.tile, padding: '7px 4px' }}>
                <span style={{ fontSize: 14, fontWeight: 800, letterSpacing: '0.14em', color: t.muted, fontFamily: FONT_NUM }}>{s.label}</span>
                <span style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.05, color: t.center.tileInk, ...NUM }}>{s.value}</span>
              </div>
            ))}
          </div>
          <div style={{ height: 9, flexShrink: 0, borderRadius: 99, background: t.center.tile, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.max(0, Math.min(100, counts.percent))}%`, background: 'linear-gradient(90deg,#2F6FEA,#16A34A)', borderRadius: 99 }} />
          </div>
          <p style={{ margin: 0, fontSize: 15, fontWeight: 800, letterSpacing: '0.16em', color: t.muted, fontFamily: FONT_NUM }}>RECENT RESULTS</p>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 6, overflow: 'hidden' }}>
            {recent.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: t.center.tile, fontSize: 18, fontWeight: 900, color: t.muted }}>완료 경기 없음</div>
            ) : recent.map((m) => {
              const s1 = m.score1 ?? 0; const s2 = m.score2 ?? 0;
              return (
                <div key={m.id} style={{ display: 'grid', gridTemplateColumns: '76px minmax(0,1fr) 64px minmax(0,1fr)', columnGap: 8, alignItems: 'center', borderRadius: 10, background: t.center.tile, padding: '5px 10px', flexShrink: 0 }}>
                  <span style={{ fontSize: 17, fontWeight: 800, color: t.muted, ...NUM }}>#{m.seq}{m.court ? ` · C${m.court}` : ''}</span>
                  {team(m.team1, s1 >= s2)}
                  <span style={{ justifySelf: 'center', borderRadius: 6, background: '#0A172F', color: '#FFFFFF', fontSize: 22, fontWeight: 800, padding: '2px 8px', ...NUM }}>{s1}:{s2}</span>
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
  const t = useDisplayTheme();
  const slots = 4;
  const cardW = (width - 20 - 96 - 10 - 10 * (slots - 1)) / slots;
  const nameBox = (cardW - 46 - 30 - 12 - 14) / 2;
  const bodyH = LANE_H - 20 - 34 - 8;
  return (
    <div data-fd-upnext style={{ height: LANE_H, flexShrink: 0, display: 'flex', gap: 10, borderRadius: 14, background: t.lane.bg, border: `1px solid ${t.lane.border}`, padding: 10 }}>
      <div style={{ width: 96, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: t.lane.head, color: t.lane.headInk }}>
        <span style={{ fontSize: 16, fontWeight: 800, letterSpacing: '0.14em', color: '#E6C14E', fontFamily: FONT_NUM }}>UP NEXT</span>
        <span style={{ fontSize: 46, fontWeight: 800, lineHeight: 1, ...NUM }}>{waitingTotal}</span>
        <span style={{ fontSize: 14, fontWeight: 800, opacity: 0.8 }}>대기 경기</span>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: `repeat(${slots},minmax(0,1fr))`, gap: 10 }}>
        {items.length === 0 ? (
          <div style={{ gridColumn: `span ${slots}`, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: t.lane.card, fontSize: 24, fontWeight: 900, letterSpacing: '0.1em', color: t.muted }}>대기 경기 없음</div>
        ) : items.map((it, i) => {
          const fits = fitTeamNames([...it.match.team1, ...it.match.team2].map((id) => { const pl = playerOf(players, id); return { name: pl.name, stars: pl.stars }; }), nameBox, 32, 16, bodyH, 3);
          return (
            <div key={it.match.id} data-fd-next={it.match.seq} style={{ display: 'flex', minWidth: 0, overflow: 'hidden', borderRadius: 10, background: t.lane.card, boxShadow: i === 0 ? '0 0 0 2px #D4AF37' : `0 0 0 1px ${t.lane.cardBorder}` }}>
              <div style={{ width: 46, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: i === 0 ? t.lane.plateFirst : t.lane.plate, color: '#FFFFFF', fontSize: 28, fontWeight: 800, ...NUM }}>
                {String(i + 1).padStart(2, '0')}
              </div>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <div style={{ height: 34, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: t.lane.meta, borderBottom: `1px solid ${t.lane.metaBorder}`, padding: '0 8px', whiteSpace: 'nowrap', color: t.lane.ink }}>
                  <span style={{ fontSize: 21, fontWeight: 800, ...NUM }}>#{it.match.seq}</span>
                  <span style={{ fontSize: 18, fontWeight: 800, opacity: 0.75, ...NUM }}>R{it.match.round}</span>
                  {showGroup && <GroupTag g={it.match.group} size={15} />}
                  {it.busy && <span title="이 경기 선수가 지금 다른 코트에서 경기 중" style={{ borderRadius: 5, background: t.lane.busyBg, color: t.lane.busyInk, fontSize: 14, fontWeight: 900, padding: '2px 6px' }}>선수 경기 중</span>}
                </div>
                <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 30px minmax(0,1fr)', columnGap: 6, alignItems: 'center', padding: '4px 7px' }}>
                  {[it.match.team1, null, it.match.team2].map((ids, k) => ids === null ? (
                    <span key="vs" style={{ width: 30, height: 30, borderRadius: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', background: t.vs.bg, color: t.vs.ink, fontSize: 13, fontWeight: 800, fontFamily: FONT_NUM }}>VS</span>
                  ) : (
                    <div key={k} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                      {ids.map((id, j) => { const pl = playerOf(players, id); return <NameText key={id} testId={`n${k}${j}`} name={pl.name} club={pl.club} stars={pl.stars} fit={fits[(k === 0 ? 0 : 2) + j]} />; })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── 순위 공용 ───────────────────────────────────────────────────────────────
const diffText = (d: number) => (d > 0 ? `+${d}` : String(d));

function PodiumCard({ slot, box, big, dark }: { slot: { rank: 1 | 2 | 3; rows: PublicRankingRow[] }; box: number; big?: boolean; dark?: boolean }) {
  const first = slot.rows[0];
  const medal = slot.rank === 1 ? ['#FCEEC0', '#E4C262', '#A87A1E'] : slot.rank === 2 ? ['#EEF2F8', '#BAC8DC', '#7B8AA0'] : ['#F3D6B0', '#C08250', '#8A4E18'];
  const diffColor = (d: number) => (d > 0 ? '#0C6E36' : d < 0 ? '#B12830' : '#3A2A08');
  return (
    <div data-fd-podium={slot.rank} style={{ minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', gap: 4, borderRadius: 12, border: `1.5px solid ${medal[2]}`, background: `linear-gradient(160deg,${medal[0]} 0%,${medal[1]} 100%)`, padding: big ? '14px 12px' : '8px 6px', textAlign: 'center' }}>
      <span style={{ width: big ? 66 : 40, height: big ? 66 : 40, borderRadius: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', background: medal[2], color: '#FFFFFF', fontSize: big ? 38 : 24, fontWeight: 800, ...NUM }}>{slot.rank}</span>
      {first ? (
        <>
          <NameText name={first.display_name} club={first.club} stars={first.star_level} box={box} max={big ? 56 : 25} min={big ? 24 : 14} dark={false} />
          {slot.rows.length > 1 && <span style={{ fontSize: big ? 18 : 13, fontWeight: 900, color: '#3A2A08' }}>공동 {slot.rows.length}명</span>}
          <span style={{ fontSize: big ? 26 : 16, fontWeight: 900, color: '#2C1A00', fontFamily: FONT_KR }}>{first.wins}승 {first.losses}패 · <span style={{ color: diffColor(first.diff), ...NUM }}>{diffText(first.diff)}</span></span>
        </>
      ) : <span style={{ fontSize: big ? 22 : 15, fontWeight: 900, color: '#5B4A20' }}>—</span>}
      {void dark}
    </div>
  );
}

const rankCols = (f: number) => `${Math.round(f * 2)}px minmax(0,1fr) ${Math.round(f * 2)}px ${Math.round(f * 2)}px ${Math.round(f * 2.6)}px`;

function RankRow({ r, h, nameBox, nameMax, showGroup, idx }: { r: PublicRankingRow; h: number; nameBox: number; nameMax: number; showGroup: boolean; idx: number }) {
  const t = useDisplayTheme();
  const f = Math.max(16, Math.min(28, Math.round(h * 0.42)));
  const tagW = showGroup && r.group_label ? f * 2.3 : 0;
  return (
    <div data-fd-rankrow={r.rank} style={{ height: h, flexShrink: 0, display: 'grid', gridTemplateColumns: rankCols(f), columnGap: 6, alignItems: 'center', padding: '0 10px', borderBottom: `1px solid ${t.rank.rowLine}`, background: idx % 2 === 0 ? t.rank.rowEven : t.rank.rowOdd }}>
      <span style={{ textAlign: 'center', fontSize: f + 2, fontWeight: 800, color: t.rank.ink, ...NUM }}>{r.rank}</span>
      <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
        <NameText name={r.display_name} club={r.club} stars={r.star_level} box={nameBox - tagW} max={nameMax} min={11} align="left" badge />
        {showGroup && <GroupTag g={r.group_label} size={Math.round(f * 0.68)} />}
      </div>
      <span style={{ textAlign: 'center', fontSize: f + 2, fontWeight: 800, color: t.rank.ink, ...NUM }}>{r.wins}</span>
      <span style={{ textAlign: 'center', fontSize: f + 2, fontWeight: 800, color: t.rank.lossInk, ...NUM }}>{r.losses}</span>
      <span style={{ textAlign: 'right', fontSize: f + 2, fontWeight: 800, color: r.diff > 0 ? t.rank.plus : r.diff < 0 ? t.rank.minus : t.rank.zero, ...NUM }}>{diffText(r.diff)}</span>
    </div>
  );
}

function RankListHead({ f }: { f: number }) {
  const t = useDisplayTheme();
  return (
    <div style={{ height: 34, flexShrink: 0, display: 'grid', gridTemplateColumns: rankCols(f), columnGap: 6, alignItems: 'center', padding: '0 10px', background: t.rank.listHead, fontSize: 15, fontWeight: 900, letterSpacing: '0.06em', color: t.rank.listHeadInk }}>
      <span style={{ textAlign: 'center' }}>순위</span><span>선수</span><span style={{ textAlign: 'center' }}>승</span><span style={{ textAlign: 'center' }}>패</span><span style={{ textAlign: 'right' }}>득실</span>
    </div>
  );
}

// ─── RANKING TOWER(FULL 오른쪽 · 통합 순위 · 페이지 전환) ─────────────────────
export function RankingTower({ label, rows, listRows, hasResults, page, pages, showGroup, updated, fade }: {
  label: string; rows: PublicRankingRow[]; listRows: PublicRankingRow[]; hasResults: boolean;
  page: number; pages: number; showGroup: boolean; updated: string; fade: boolean;
}) {
  const t = useDisplayTheme();
  const rowH = 54;
  const f = Math.max(16, Math.min(28, Math.round(rowH * 0.42)));
  const nameBox = ASIDE_W - 20 - 12 - Math.round(f * 2) * 3 - Math.round(f * 2.6) - 24;
  return (
    <aside data-fd-ranking aria-label={`순위 ${label}`} style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 14, background: t.rank.bg, boxShadow: `0 0 0 1.5px ${t.rank.border}, ${t.card.shadow}` }}>
      <div style={{ height: 54, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 18px', background: t.rank.head, boxShadow: 'inset 0 -3px 0 #D4AF37' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span style={{ fontSize: 26, fontWeight: 800, letterSpacing: '0.12em', color: t.rank.headInk, whiteSpace: 'nowrap', fontFamily: FONT_NUM }}>RANKING</span>
          <span style={{ fontSize: 18, fontWeight: 900, color: '#FFFFFF', whiteSpace: 'nowrap', fontFamily: FONT_KR }}>{label === '전체' ? '통합 순위' : `${label} 순위`}</span>
        </span>
        {hasResults && pages > 1 && <span data-fd-page style={{ fontSize: 22, fontWeight: 800, color: '#FFFFFF', ...NUM }}>{page + 1} / {pages}</span>}
      </div>
      {!hasResults ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24, textAlign: 'center' }}>
          <span style={{ fontSize: 26, fontWeight: 900, color: t.rank.emptyInk }}>순위 집계 전</span>
          <span style={{ fontSize: 19, fontWeight: 800, color: t.muted, lineHeight: 1.5 }}>첫 경기 결과가 확정되면<br />서버 공식 순위가 표시됩니다</span>
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8, padding: 8 }}>
          <div style={{ height: 180, flexShrink: 0, display: 'grid', gridTemplateColumns: '1fr 1.15fr 1fr', gap: 8, alignItems: 'end' }}>
            {podiumSlots(rows).map((s) => (
              <div key={s.rank} style={{ height: s.rank === 1 ? '100%' : s.rank === 2 ? '88%' : '80%', minWidth: 0 }}>
                <PodiumCard slot={s} box={(ASIDE_W - 16 - 16) / 3.15 * (s.rank === 1 ? 1.15 : 1) - 14} />
              </div>
            ))}
          </div>
          <RankListHead f={f} />
          <div className="fd-fade" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', opacity: fade ? 0 : 1, transition: 'opacity 300ms ease' }}>
            {listRows.length === 0
              ? <div style={{ padding: 16, fontSize: 18, fontWeight: 800, color: t.muted, textAlign: 'center' }}>4위 이하 선수 없음</div>
              : listRows.map((r, i) => <RankRow key={r.player_id} r={r} h={rowH} nameBox={nameBox} nameMax={26} showGroup={showGroup} idx={i} />)}
          </div>
        </div>
      )}
      <div style={{ height: 42, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 18px', background: t.rank.foot, fontSize: 16, fontWeight: 800, letterSpacing: '0.08em', color: t.rank.footInk, whiteSpace: 'nowrap', fontFamily: FONT_NUM }}>
        <span>TOTAL {rows.length} PLAYERS</span><span style={NUM}>UPDATED {updated}</span>
      </div>
    </aside>
  );
}

// ─── RANKING 전용 화면(layout=RANKING) ────────────────────────────────────────
export function RankingBoard({ label, rows, listRows, hasResults, page, pages, showGroup, height, fade }: {
  label: string; rows: PublicRankingRow[]; listRows: PublicRankingRow[]; hasResults: boolean; page: number; pages: number; showGroup: boolean; height: number; fade: boolean;
}) {
  const t = useDisplayTheme();
  const leftW = 560;
  const listW = (W - PAD * 2 - leftW - MAIN_GAP - 16) / 2;
  const rowH = Math.floor((height - 54 - 34 - 16) / 10);
  const f = Math.max(16, Math.min(28, Math.round(rowH * 0.42)));
  const nameBox = listW - 20 - Math.round(f * 2) * 3 - Math.round(f * 2.6) - 24;
  const cols = [listRows.slice(0, 10), listRows.slice(10, 20)];
  return (
    <div data-fd-rankingboard style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: `${leftW}px minmax(0,1fr)`, gap: MAIN_GAP }}>
      <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, borderRadius: 14, background: t.rank.bg, boxShadow: `0 0 0 1.5px ${t.rank.border}`, padding: 12 }}>
        <p style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: '0.12em', color: t.rank.emptyInk, fontFamily: FONT_NUM }}>TOP 3 · {label === '전체' ? '통합' : label}</p>
        {hasResults ? (
          [1, 0, 2].map((i) => podiumSlots(rows)[i]).map((s) => (
            <div key={s.rank} style={{ flex: 1, minHeight: 0 }}><PodiumCard slot={s} box={leftW - 60} big /></div>
          ))
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', fontSize: 30, fontWeight: 900, color: t.rank.emptyInk, lineHeight: 1.5 }}>순위 집계 전<br /><span style={{ fontSize: 21, color: t.muted }}>첫 경기 결과가 확정되면 표시됩니다</span></div>
        )}
      </div>
      <div style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 14, background: t.rank.bg, boxShadow: `0 0 0 1.5px ${t.rank.border}` }}>
        <div style={{ height: 54, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', background: t.rank.head, boxShadow: 'inset 0 -3px 0 #D4AF37' }}>
          <span style={{ fontSize: 24, fontWeight: 900, color: t.rank.headInk, fontFamily: FONT_KR }}>RANKING · {label === '전체' ? '통합 순위' : `${label} 순위`} · 전체 {rows.length}명</span>
          {hasResults && pages > 1 && <span data-fd-page style={{ fontSize: 24, fontWeight: 800, color: '#FFFFFF', ...NUM }}>{page + 1} / {pages}</span>}
        </div>
        {hasResults && (
          <div className="fd-fade" style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, padding: 8, opacity: fade ? 0 : 1, transition: 'opacity 300ms ease' }}>
            {cols.map((c, i) => (
              <div key={i} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <RankListHead f={f} />
                {c.map((r, k) => <RankRow key={r.player_id} r={r} h={rowH} nameBox={nameBox} nameMax={36} showGroup={showGroup} idx={k} />)}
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
      <div aria-hidden style={{ position: 'absolute', inset: 0, background: 'radial-gradient(120% 80% at 50% 0%,#14233C 0%,#0B1424 62%)' }} />
      <div aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 480, background: 'linear-gradient(160deg,#3373F2,#1B4BC2)', clipPath: 'polygon(0 0,58% 0,26% 100%,0 100%)', opacity: 0.85 }} />
      <div aria-hidden style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 480, background: 'linear-gradient(200deg,#CB5520,#C24E19 45%,#632D19)', clipPath: 'polygon(42% 0,100% 0,100% 100%,74% 100%)', opacity: 0.85 }} />
    </>
  );
}

function fitTitlePx(title: string, box: number, max: number, min: number) {
  const em = Math.max(1, Array.from(title).reduce((a, ch) => a + (/\s/.test(ch) ? 0.3 : /[\x21-\x7E]/.test(ch) ? 0.62 : 1), 0));
  return Math.max(min, Math.min(max, Math.floor(box / em)));
}

function LogoTile({ club, size }: { club: PublicClub | undefined; size: number }) {
  return (
    <div style={{ background: '#FFFFFF', borderRadius: Math.round(size * 0.16), padding: Math.round(size * 0.09), boxShadow: '0 18px 40px rgba(0,0,0,0.35)' }}>
      <ClubLogo club={club} size={size} />
    </div>
  );
}

export function WelcomeScreen({ p, info, scopeLabel }: { p: PublicEventPayload; info: Array<{ k: string; v: string }>; scopeLabel: string | null }) {
  const clubs = orderedClubs(p.clubs);
  const stage = p.event.status === 'draw' ? '대진 공개 · 곧 경기를 시작합니다' : '참가 명단 공개 · 대진을 준비하고 있습니다';
  return (
    <div data-fd-screen="welcome" style={{ position: 'absolute', inset: 0, color: '#FFFFFF', fontFamily: FONT_KR }}>
      <ArenaBackdrop />
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 30, padding: PAD }}>
        <p style={{ margin: 0, fontSize: 40, fontWeight: 800, letterSpacing: '0.34em', color: '#E6C14E', fontFamily: FONT_NUM }}>FRIENDSHIP MATCH{scopeLabel ? ` · ${scopeLabel}` : ''}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 60 }}>
          <LogoTile club={clubs[0]} size={250} />
          <span style={{ fontSize: 110, fontWeight: 700, color: '#E6C14E', fontFamily: FONT_NUM }}>×</span>
          <LogoTile club={clubs[1]} size={250} />
        </div>
        <h1 data-fd-title style={{ margin: 0, maxWidth: 1600, textAlign: 'center', fontSize: fitTitlePx(p.event.title, 1600, 104, 56), fontWeight: 900, lineHeight: 1.08, letterSpacing: '-0.01em', overflowWrap: 'anywhere' }}>{p.event.title}</h1>
        <p style={{ margin: 0, fontSize: 48, fontWeight: 800, letterSpacing: '0.2em', color: '#E6ECF5', fontFamily: FONT_NUM }}>TWO CLUBS. ONE COURT.</p>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 1760 }}>
          {info.map((x) => (
            <div key={x.k} style={{ minWidth: 220, maxWidth: 640, borderRadius: 14, background: 'rgba(11,20,36,0.86)', border: '1px solid #2A3B57', borderTop: '3px solid #D4AF37', padding: '12px 26px', textAlign: 'center' }}>
              <p style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: '0.18em', color: '#8CA0BD', fontFamily: FONT_NUM }}>{x.k}</p>
              <p style={{ margin: '4px 0 0', fontSize: 40, fontWeight: 900, color: '#FFFFFF', overflowWrap: 'anywhere' }}>{x.v}</p>
            </div>
          ))}
        </div>
        <p data-fd-stage style={{ margin: 0, borderRadius: 999, border: '2px solid #D4AF37', padding: '10px 34px', fontSize: 30, fontWeight: 900, color: '#E6C14E' }}>{stage}</p>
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
    <div data-fd-screen="final" style={{ position: 'absolute', inset: 0, color: '#FFFFFF', fontFamily: FONT_KR }}>
      <ArenaBackdrop />
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20, padding: `${PAD}px ${PAD + 40}px` }}>
        <p style={{ margin: 0, fontSize: 32, fontWeight: 800, letterSpacing: '0.32em', color: '#E6C14E', fontFamily: FONT_NUM }}>FRIENDSHIP MATCH · {label}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 44 }}>
          {clubs.slice(0, 2).map((c, i) => (
            <React.Fragment key={c.code}>
              {i === 1 && (
                <div style={{ textAlign: 'center' }}>
                  <p style={{ margin: 0, fontSize: shown ? 132 : 160, fontWeight: 800, lineHeight: 0.95, letterSpacing: '0.04em', fontFamily: FONT_NUM }}>FINAL</p>
                  {shown && <p style={{ margin: '8px 0 0', fontSize: 22, fontWeight: 800, letterSpacing: '0.24em', color: '#E6C14E', fontFamily: FONT_NUM }}>FINAL CLUB SCORE</p>}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexDirection: i === 0 ? 'row' : 'row-reverse' }}>
                <LogoTile club={c} size={shown ? 160 : 190} />
                {shown && <span data-fd-finalscore style={{ fontSize: 140, fontWeight: 800, lineHeight: 1, color: CLUB_INK_DARK[sideOfClub(c.code)], ...NUM }}>{byCode.get(c.code)?.games ?? 0}</span>}
              </div>
            </React.Fragment>
          ))}
        </div>
        <div aria-label="TOP 3" style={{ width: '100%', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1.22fr 1fr', gap: 22, alignItems: 'end', background: 'rgba(11,20,36,0.88)', border: '1px solid #2A3B57', borderTop: '4px solid #D4AF37', borderRadius: 16, padding: 22 }}>
          {hasTop ? slots.map((s) => (
            <div key={s.rank} style={{ height: s.rank === 1 ? '100%' : '86%', minWidth: 0 }}>
              <PodiumCard slot={s} box={(W - 2 * (PAD + 40) - 44 - 44) / 3.22 * (s.rank === 1 ? 1.22 : 1) - 30} big />
            </div>
          )) : (
            <div style={{ gridColumn: 'span 3', alignSelf: 'center', textAlign: 'center', fontSize: 36, fontWeight: 900, color: '#8CA0BD' }}>완료된 경기가 없어 순위가 없습니다</div>
          )}
        </div>
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexShrink: 0 }}>
          <div style={{ display: 'flex', gap: 14 }}>
            {stats.map((x) => (
              <div key={x.k} style={{ borderRadius: 12, background: 'rgba(11,20,36,0.88)', border: '1px solid #2A3B57', padding: '10px 22px', textAlign: 'center' }}>
                <p style={{ margin: 0, fontSize: 17, fontWeight: 900, letterSpacing: '0.1em', color: '#8CA0BD' }}>{x.k}</p>
                <p style={{ margin: '2px 0 0', fontSize: 38, fontWeight: 900 }}>{x.v}</p>
              </div>
            ))}
            {groupWinners.map((g) => (
              <div key={g.group} style={{ borderRadius: 12, background: 'rgba(11,20,36,0.88)', border: '1px solid #8A6D1F', padding: '10px 22px', textAlign: 'center', maxWidth: 380 }}>
                <p style={{ margin: 0, fontSize: 17, fontWeight: 900, letterSpacing: '0.1em', color: '#E6C14E' }}>{g.group}조 1위</p>
                {g.row ? <NameText name={g.row.display_name} club={g.row.club} stars={g.row.star_level} box={320} max={34} min={18} dark /> : <p style={{ margin: 0, fontSize: 28, fontWeight: 900 }}>—</p>}
              </div>
            ))}
          </div>
          <p style={{ margin: 0, textAlign: 'right', fontSize: 32, fontWeight: 900, lineHeight: 1.35 }}>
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
    <div data-fd-screen="notice" style={{ position: 'absolute', inset: 0, color: '#FFFFFF', fontFamily: FONT_KR }}>
      <ArenaBackdrop />
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 26, padding: PAD, textAlign: 'center' }}>
        <p style={{ margin: 0, fontSize: 34, fontWeight: 800, letterSpacing: '0.34em', color: '#E6C14E', fontFamily: FONT_NUM }}>FRIENDSHIP MATCH</p>
        <h1 style={{ margin: 0, fontSize: 76, fontWeight: 900, color: tone === 'warn' ? '#F2C765' : '#FFFFFF', maxWidth: 1600 }}>{title}</h1>
        {body && <div style={{ fontSize: 36, fontWeight: 800, color: '#C9D6EA', lineHeight: 1.5, maxWidth: 1500 }}>{body}</div>}
        {action}
      </div>
    </div>
  );
}
