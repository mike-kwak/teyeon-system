// FRIENDSHIP 전광판(F8) — 화면 색 토큰 2종(같은 부품 · 같은 배치 · 색만 다름).
//   light = KDK 실사용 밝은 보드(F6 기본)를 다듬은 것 · dark = Claude Design Handoff 'Premium Broadcast Arena'(네이비).
//   기본값은 FriendshipDisplay 의 DEFAULT_DISPLAY_THEME(비교 결과로 선정). ?theme=light|dark 는 현장 비상 · QA 비교용(관리자 설정에 노출 안 함).
//   소속색: TEYEON Blue · MINAMZ Burnt Orange(형광 · 과채도 금지 → 톤다운). A/B조는 회색 계열 중립 라벨(클럽 색과 섞지 않음).

import React from 'react';

export type DisplayThemeName = 'light' | 'dark';

export interface DisplayTheme {
  name: DisplayThemeName;
  canvas: string;
  letterbox: string;
  ink: string;
  muted: string;
  card: { liveBg: string; emptyBg: string; liveBorder: string; emptyBorder: string; strip: string; emptyStrip: string; plateLive: string; plateEmpty: string; plateInk: string; teamBg: string; teamBorder: string; divider: string; standby: string; shadow: string };
  vs: { bg: string; ink: string };
  chip: { bg: string; ink: string; border: string };
  timer: { bg: string; ink: string; border: string };
  live: { bg: string; ink: string };
  ready: { bg: string; ink: string };
  club: { ty: string; mz: string; other: string; star: string; badgeTy: string; badgeMz: string; badgeOther: string; badgeSolid: boolean };
  group: { bg: string; ink: string; border: string };
  lane: { bg: string; border: string; card: string; cardBorder: string; meta: string; metaBorder: string; plate: string; plateFirst: string; head: string; headInk: string; ink: string; busyBg: string; busyInk: string };
  rank: { bg: string; border: string; head: string; headInk: string; listHead: string; listHeadInk: string; rowEven: string; rowOdd: string; rowLine: string; ink: string; lossInk: string; plus: string; minus: string; zero: string; foot: string; footInk: string; emptyInk: string };
  center: { bg: string; border: string; tile: string; tileInk: string; plate: string };
  empty: { bg: string; ink: string };
}

export const LIGHT: DisplayTheme = {
  name: 'light',
  canvas: 'linear-gradient(180deg,#E9F0FA 0%,#D6E0EF 55%,#C3D1E6 100%)',
  letterbox: '#050B16',
  ink: '#0A172F',
  muted: '#4A5A72',
  card: {
    liveBg: 'linear-gradient(165deg,#F8FAFD 0%,#E3E9F2 100%)', emptyBg: 'linear-gradient(165deg,#E4E9F0 0%,#C9D1DD 100%)',
    liveBorder: '#0E2E72', emptyBorder: '#8392A8', strip: '#16A34A', emptyStrip: '#8392A8',
    plateLive: 'linear-gradient(180deg,#1E4A9E 0%,#0E2E72 100%)', plateEmpty: 'linear-gradient(180deg,#8A98AD 0%,#5E6B80 100%)', plateInk: '#FFFFFF',
    teamBg: 'rgba(255,255,255,0.78)', teamBorder: 'rgba(14,46,114,0.14)', divider: 'rgba(14,46,114,0.18)', standby: '#3F506A',
    shadow: '0 10px 22px rgba(20,62,146,0.14)',
  },
  vs: { bg: '#0E2E72', ink: '#FFFFFF' },
  chip: { bg: '#E3EAF5', ink: '#0E2E72', border: 'rgba(14,46,114,0.25)' },
  timer: { bg: '#FFFFFF', ink: '#0E2E72', border: 'rgba(14,46,114,0.3)' },
  live: { bg: '#15803D', ink: '#FFFFFF' },
  ready: { bg: '#7F90A8', ink: '#FFFFFF' },
  // 흰 바탕 MINAMZ 이름 = #9A3E0B(흰색 대비 ≈ 7:1 · TEYEON #1747C8 ≈ 7.5:1 과 비슷하게) · 배지는 테두리형(이름보다 약하게)
  club: { ty: '#1747C8', mz: '#9A3E0B', other: '#2A3550', star: '#A87F12', badgeTy: '#1D4ED8', badgeMz: '#9A3E0B', badgeOther: '#475569', badgeSolid: false },
  group: { bg: '#FFFFFF', ink: '#334155', border: '#7C8799' },
  lane: { bg: 'linear-gradient(180deg,#E8ECF2 0%,#D7DEE8 100%)', border: 'rgba(14,46,114,0.12)', card: '#FFFFFF', cardBorder: 'rgba(14,46,114,0.25)', meta: '#E8F0FB', metaBorder: 'rgba(26,82,172,0.2)', plate: 'linear-gradient(180deg,#1E4A9E,#0E2E72)', plateFirst: 'linear-gradient(180deg,#D9B648,#A8871F)', head: 'linear-gradient(160deg,#1E4A9E 0%,#0E2E72 100%)', headInk: '#FFFFFF', ink: '#0A172F', busyBg: '#F2C765', busyInk: '#3A2600' },
  rank: { bg: '#FBF6E5', border: '#C9B274', head: 'linear-gradient(180deg,#142340 0%,#0A1A33 100%)', headInk: '#E6C14E', listHead: '#E8D8A8', listHeadInk: '#4F3A0D', rowEven: '#FFFFFF', rowOdd: '#EEF3F9', rowLine: 'rgba(60,80,110,0.18)', ink: '#2A1F08', lossInk: '#6B5A48', plus: '#0C6E36', minus: '#B12830', zero: '#5B6B82', foot: 'linear-gradient(180deg,#F3EAD0 0%,#E5D2A0 100%)', footInk: '#4F3A0D', emptyInk: '#7A5A00' },
  center: { bg: 'linear-gradient(165deg,#E9EFF8 0%,#CCD9EC 100%)', border: '#0E2E72', tile: 'rgba(255,255,255,0.8)', tileInk: '#0A172F', plate: 'linear-gradient(180deg,#1E4A9E 0%,#0E2E72 100%)' },
  empty: { bg: 'rgba(255,255,255,0.6)', ink: '#3F506A' },
};

export const DARK: DisplayTheme = {
  name: 'dark',
  canvas: 'radial-gradient(120% 80% at 50% 0%,#14233C 0%,#0B1424 62%)',
  letterbox: '#03070F',
  ink: '#FFFFFF',
  muted: '#A9B8CC',
  card: {
    liveBg: 'linear-gradient(180deg,#1A2A42 0%,#14213A 100%)', emptyBg: 'rgba(23,37,58,0.55)',
    liveBorder: '#35527C', emptyBorder: '#34476A', strip: '#4ADE80', emptyStrip: '#34476A',
    plateLive: 'linear-gradient(180deg,#24406A 0%,#15284A 100%)', plateEmpty: 'linear-gradient(180deg,#1C2A43 0%,#152138 100%)', plateInk: '#FFFFFF',
    teamBg: '#0F1B2E', teamBorder: '#2A3B57', divider: '#2A3B57', standby: '#8A9BB5',
    shadow: '0 14px 30px rgba(0,0,0,0.4)',
  },
  vs: { bg: '#D4AF37', ink: '#0B1424' },
  chip: { bg: 'rgba(255,255,255,0.07)', ink: '#E6ECF5', border: '#3A4F72' },
  timer: { bg: '#0B1424', ink: '#4ADE80', border: '#2F6B48' },
  live: { bg: '#4ADE80', ink: '#0B1424' },
  ready: { bg: '#34476A', ink: '#C9D3E2' },
  club: { ty: '#8DB0FF', mz: '#F0985F', other: '#E6ECF5', star: '#E6C14E', badgeTy: '#2F63D6', badgeMz: '#B9501C', badgeOther: '#475569', badgeSolid: true },
  group: { bg: 'transparent', ink: '#D5DEEA', border: '#8A9BB5' },
  lane: { bg: '#101C30', border: '#2A3B57', card: '#17253A', cardBorder: '#2F4466', meta: '#1D2D47', metaBorder: '#2A3B57', plate: 'linear-gradient(180deg,#24406A,#15284A)', plateFirst: 'linear-gradient(180deg,#D9B648,#A8871F)', head: 'linear-gradient(160deg,#1D3256 0%,#13213A 100%)', headInk: '#FFFFFF', ink: '#FFFFFF', busyBg: '#5C4A12', busyInk: '#F2D06B' },
  rank: { bg: '#101C30', border: '#2A3B57', head: 'linear-gradient(180deg,#0B1424 0%,#0B1424 100%)', headInk: '#E6C14E', listHead: '#1D2D47', listHeadInk: '#C9D3E2', rowEven: '#17253A', rowOdd: '#13213A', rowLine: '#22324D', ink: '#FFFFFF', lossInk: '#A9B8CC', plus: '#4ADE80', minus: '#F87171', zero: '#A9B8CC', foot: '#0B1424', footInk: '#C9D3E2', emptyInk: '#E6C14E' },
  center: { bg: 'linear-gradient(180deg,#1A2A42 0%,#14213A 100%)', border: '#35527C', tile: '#0F1B2E', tileInk: '#FFFFFF', plate: 'linear-gradient(180deg,#24406A 0%,#15284A 100%)' },
  empty: { bg: 'rgba(23,37,58,0.6)', ink: '#C9D3E2' },
};

export const THEMES: Record<DisplayThemeName, DisplayTheme> = { light: LIGHT, dark: DARK };

export const FONT_NUM = 'var(--font-fm-display), "Barlow Condensed", "Arial Narrow", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
export const FONT_KR = 'var(--font-fm-kr), "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

export const ThemeCtx = React.createContext<DisplayTheme>(DARK);
export const useDisplayTheme = () => React.useContext(ThemeCtx);

/** ?theme= 값 → 테마 이름(잘못된 값 · 없음 = 기본). */
export function parseDisplayTheme(raw: string | null | undefined, fallback: DisplayThemeName): DisplayThemeName {
  const v = String(raw ?? '').trim().toLowerCase();
  return v === 'light' || v === 'dark' ? v : fallback;
}
