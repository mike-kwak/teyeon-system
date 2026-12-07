// FRIENDSHIP 교류전 공식 결과 이미지(F7) — 1080×1350 세로 PNG(카카오톡 공유용 · 밝은 배경).
//
//   기존 KDK 패턴 재사용(파일 수정 없음):
//     · lib/kdk/resultImage.ts — "준비된 행만 받는 순수 렌더러" 원칙 · canvas.toBlob PNG · 저장 helper(downloadImageBlob)
//     · lib/kdk/spotlightPoster.ts — 글꼴 대기(document.fonts.ready) · 시스템 한글 글꼴 stack · Web Share(파일) → 미지원이면 저장 안내
//   교류전 규칙:
//     · 순위 = 서버 공식 결과(get_public_friendship_event 의 ranking) 그대로 — 재계산 · 재정렬 없음(승 → 득실 → 이름). KDK 연장자 규칙 없음.
//     · finished · archived 만 만든다. live 로 돌아가면 만들지 않는다.
//     · 전체 순위 20명씩 페이지 · 조별 순위는 따로(그룹이 있을 때만).
//     · 클럽 점수 = 서버가 공개로 준 club_scores 만(없으면 표시 안 함 · 계산 안 함).
//     · 상금 · 벌금 · 시상 · MVP 없음.

import type { PublicClub, PublicEventPayload, PublicRankingRow } from './types';
import { clubBadge, clubSide, starText } from './publicModel';

export const RESULT_IMAGE_W = 1080;
export const RESULT_IMAGE_H = 1350;
export const RESULT_ROWS_PER_PAGE = 20;
export const RESULT_FONT_STACK = '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", "Pretendard", "Segoe UI", Arial, sans-serif';

export type ResultScope = 'ALL' | string;
export interface ResultImagePage {
  key: string;
  scope: ResultScope;
  heading: string;
  page: number;   // 1부터
  pages: number;
  total: number;
  rows: PublicRankingRow[];
  fileName: string;
}

export const canExportFinal = (status: string): boolean => status === 'finished' || status === 'archived';

function safeSlug(slug: string): string {
  const s = String(slug ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || 'event';
}

/** 만들 이미지 목록. 종료 · 보관이 아니면 빈 목록. 행은 서버 순서 그대로 20명씩 자른다. */
export function planResultImages(p: Pick<PublicEventPayload, 'event' | 'ranking'>): ResultImagePage[] {
  if (!canExportFinal(p.event.status)) return [];
  const out: ResultImagePage[] = [];
  const slug = safeSlug(p.event.slug);
  const add = (scope: ResultScope, heading: string, rows: PublicRankingRow[]) => {
    if (!rows.length) return;
    const pages = Math.ceil(rows.length / RESULT_ROWS_PER_PAGE);
    for (let i = 0; i < pages; i += 1) {
      out.push({
        key: `${scope}-${i + 1}`, scope, heading, page: i + 1, pages, total: rows.length,
        rows: rows.slice(i * RESULT_ROWS_PER_PAGE, (i + 1) * RESULT_ROWS_PER_PAGE),
        fileName: `FRIENDSHIP_${slug}_${scope === 'ALL' ? 'ALL' : `GROUP-${scope}`}_${i + 1}of${pages}.png`,
      });
    }
  };
  add('ALL', '전체 순위', p.ranking.all);
  for (const g of Object.keys(p.ranking.groups ?? {}).sort()) add(g, `${g}조 순위`, p.ranking.groups[g as 'A'] ?? []);
  return out;
}

/** 미리보기 무효화 키 — 상태 · tick 버전 · 순위 내용이 바뀌면 달라진다. */
export function resultSnapshotKey(p: Pick<PublicEventPayload, 'event' | 'ranking' | 'club_scores'>): string {
  const rk = (rows: PublicRankingRow[]) => rows.map((r) => `${r.player_id}:${r.rank}:${r.wins}:${r.losses}:${r.diff}`).join(',');
  const groups = Object.keys(p.ranking.groups ?? {}).sort().map((g) => `${g}=${rk(p.ranking.groups[g as 'A'] ?? [])}`).join('|');
  const cs = (p.club_scores ?? []).map((c) => `${c.club_code}:${c.games}`).join(',');
  return [p.event.event_id ?? p.event.slug, p.event.status, p.event.version ?? '', rk(p.ranking.all), groups, cs].join('#');
}

export function formatResultDate(d: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d ?? ''));
  if (!m) return null;
  const day = '일월화수목금토'[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return `${m[1]}.${m[2]}.${m[3]} (${day})`;
}

// ─── 그리기(브라우저 전용) ─────────────────────────────────────────────────────
const INK = { ty: '#1747C8', mz: '#B0480F', other: '#334155' } as const;
const C = { navy: '#0B1424', text: '#111827', muted: '#4B5563', line: '#D9E1EC', alt: '#F6F8FB', head: '#0E1A2E', gold: '#9A7414', star: '#C08A00', plus: '#047857', minus: '#B91C1C' };
const MEDAL: Record<number, { bg: string; ink: string }> = { 1: { bg: '#FBEFC6', ink: '#8A6A12' }, 2: { bg: '#E8EDF4', ink: '#5B6B82' }, 3: { bg: '#F6E1CC', ink: '#8A4E18' } };
const font = (w: number, px: number) => `${w} ${px}px ${RESULT_FONT_STACK}`;

export interface ResultImageAssets { logos: Map<string, HTMLImageElement | null> }

/** 로고 불러오기 — 실패해도 null(이미지는 배지로 대신 그린다). crossOrigin 으로 캔버스 오염 방지. */
export function loadLogo(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:/i.test(src) && !src.startsWith(window.location.origin)) img.crossOrigin = 'anonymous';
    const t = setTimeout(() => resolve(null), 8000);
    img.onload = () => { clearTimeout(t); resolve(img.naturalWidth > 0 ? img : null); };
    img.onerror = () => { clearTimeout(t); resolve(null); };
    img.src = src;
  });
}

/** 글꼴 준비 대기(실패는 무시 — 시스템 글꼴로 그린다). */
export async function waitForFonts(): Promise<void> {
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  try {
    await fonts?.load?.(font(900, 28), '가나다ABC123★');
    await fonts?.ready;
  } catch { /* noop */ }
}

const MEDAL_RING: Record<number, string> = { 1: '#B8902A', 2: '#7B8AA0', 3: '#A0602A' };

/** 행사명 줄 나누기 — 한 줄(46→30px)에 안 들어가면 두 줄(30px · 공백 우선 · 없으면 글자 기준), 두 번째 줄이 넘치면 말줄임. */
function titleLines(ctx: CanvasRenderingContext2D, title: string, width: number): Array<{ text: string; px: number }> {
  const one = fitText(ctx, title, 900, 46, 30, width);
  ctx.font = font(900, one);
  if (ctx.measureText(title).width <= width) return [{ text: title, px: one }];
  const px = 30; ctx.font = font(900, px);
  const words = title.split(/(\s+)/);
  let first = '';
  for (const w of words) { if (ctx.measureText(first + w).width > width) break; first += w; }
  if (!first.trim()) { const ch = Array.from(title); first = ''; for (const c of ch) { if (ctx.measureText(first + c).width > width) break; first += c; } }
  const rest = title.slice(first.length).trim();
  return [{ text: first.trim(), px }, { text: ellipsize(ctx, rest, width), px }];
}

function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, max: number, min: number, width: number): number {
  for (let px = max; px >= min; px -= 1) {
    ctx.font = font(weight, px);
    if (ctx.measureText(text).width <= width) return px;
  }
  return min;
}
function ellipsize(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > width) chars.pop();
  return `${chars.join('')}…`;
}

function drawLogo(ctx: CanvasRenderingContext2D, club: PublicClub | undefined, img: HTMLImageElement | null | undefined, x: number, y: number, size: number) {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 24);
  ctx.fill(); ctx.stroke();
  if (img) {
    const pad = 10;
    const r = Math.min((size - pad * 2) / img.naturalWidth, (size - pad * 2) / img.naturalHeight);
    const w = img.naturalWidth * r; const h = img.naturalHeight * r;
    ctx.drawImage(img, x + (size - w) / 2, y + (size - h) / 2, w, h);
  } else {
    ctx.fillStyle = INK[clubSide(club?.code ?? '')];
    ctx.font = font(900, 30);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((club?.short_name || club?.code || '?').slice(0, 6), x + size / 2, y + size / 2);
  }
  ctx.restore();
}

/** 한 페이지 그리기 → PNG Blob(1080×1350). */
export async function renderResultImageBlob(p: PublicEventPayload, page: ResultImagePage, clubs: PublicClub[], assets: ResultImageAssets): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = RESULT_IMAGE_W;
  canvas.height = RESULT_IMAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not supported.');
  const W = RESULT_IMAGE_W; const PADX = 56;
  ctx.textBaseline = 'alphabetic';

  // 배경 · 위 브랜드 띠(왼쪽 TEYEON 파랑 · 오른쪽 MINAMZ 주황 · 같은 폭)
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, RESULT_IMAGE_H);
  const grd = ctx.createLinearGradient(0, 0, 0, 300);
  grd.addColorStop(0, '#EEF3FA'); grd.addColorStop(1, '#FFFFFF');
  ctx.fillStyle = grd; ctx.fillRect(0, 0, W, 300);
  ctx.fillStyle = '#2F6FEA'; ctx.fillRect(0, 0, W / 2, 12);
  ctx.fillStyle = '#C24E19'; ctx.fillRect(W / 2, 0, W / 2, 12);

  // 로고(같은 크기) + 가운데 제목
  const L = 128;
  drawLogo(ctx, clubs[0], assets.logos.get(clubs[0]?.code ?? '') ?? null, PADX, 44, L);
  drawLogo(ctx, clubs[1], assets.logos.get(clubs[1]?.code ?? '') ?? null, W - PADX - L, 44, L);
  ctx.textAlign = 'center';
  ctx.fillStyle = C.gold; ctx.font = font(900, 22);
  ctx.fillText('F R I E N D S H I P   M A T C H', W / 2, 74);
  const titleW = W - (PADX + L + 24) * 2;
  // F8: 긴 행사명은 말줄임 대신 두 줄(그래도 넘치면 두 번째 줄만 말줄임).
  const lines = titleLines(ctx, p.event.title, titleW);
  ctx.fillStyle = C.navy;
  if (lines.length === 1) { ctx.font = font(900, lines[0].px); ctx.fillText(lines[0].text, W / 2, 128); }
  else { ctx.font = font(900, lines[0].px); ctx.fillText(lines[0].text, W / 2, 110); ctx.fillText(lines[1].text, W / 2, 144); }
  const names = clubs.slice(0, 2).map((c) => c.short_name || c.name);
  ctx.font = font(900, 24);
  const vs = `${names[0] ?? 'TEYEON'}  ×  ${names[1] ?? 'MINAMZ'}`;
  ctx.fillStyle = C.text; ctx.fillText(vs, W / 2, lines.length === 1 ? 166 : 178);
  const meta = [formatResultDate(p.event.event_date), p.event.venue].filter(Boolean).join(' · ');
  if (meta) { ctx.font = font(700, 22); ctx.fillStyle = C.muted; ctx.fillText(ellipsize(ctx, meta, titleW), W / 2, lines.length === 1 ? 200 : 208); }

  // 제목 줄: 공식 결과 · 범위 · 페이지
  let y = 252;
  ctx.textAlign = 'left';
  ctx.fillStyle = C.head; ctx.beginPath(); ctx.roundRect(PADX, y - 34, 168, 46, 23); ctx.fill();
  ctx.fillStyle = '#F2D06B'; ctx.font = font(900, 21); ctx.textAlign = 'center';
  ctx.fillText('공식 최종 결과', PADX + 84, y - 4);
  ctx.textAlign = 'left'; ctx.fillStyle = C.navy; ctx.font = font(900, 34);
  ctx.fillText(page.heading, PADX + 186, y);
  ctx.textAlign = 'right'; ctx.font = font(900, 26); ctx.fillStyle = C.muted;
  ctx.fillText(page.pages > 1 ? `${page.page} / ${page.pages}` : '', W - PADX, y);

  // 클럽 점수(서버가 공개로 준 경우만)
  y = 292;
  if (p.club_scores && p.club_scores.length) {
    const by = new Map(p.club_scores.map((c) => [c.club_code, c.games]));
    ctx.textAlign = 'center'; ctx.font = font(900, 22);
    const a = clubs[0]; const b = clubs[1];
    const txt = `CLUB SCORE   ${a?.short_name || a?.name || ''} ${by.get(a?.code ?? '') ?? 0}  :  ${by.get(b?.code ?? '') ?? 0} ${b?.short_name || b?.name || ''}`;
    ctx.fillStyle = C.gold; ctx.fillText(txt, W / 2, y);
    y += 14;
  } else {
    y -= 10;
  }

  // 표 머리
  const showGroup = page.scope === 'ALL' && Object.keys(p.ranking.groups ?? {}).length > 0;
  const col = { rank: PADX + 44, name: PADX + 112, group: W - PADX - 330, win: W - PADX - 238, loss: W - PADX - 146, diff: W - PADX - 14 };
  const headY = y + 8;
  ctx.fillStyle = C.head; ctx.fillRect(PADX, headY, W - PADX * 2, 46);
  ctx.fillStyle = '#FFFFFF'; ctx.font = font(900, 20);
  ctx.textAlign = 'center'; ctx.fillText('순위', col.rank, headY + 30);
  ctx.textAlign = 'left'; ctx.fillText('선수 · 소속', col.name, headY + 30);
  ctx.textAlign = 'center';
  if (showGroup) ctx.fillText('조', col.group, headY + 30);
  ctx.fillText('승', col.win, headY + 30); ctx.fillText('패', col.loss, headY + 30);
  ctx.textAlign = 'right'; ctx.fillText('득실', col.diff, headY + 30);

  // 행(20개 기준 높이 · 적으면 같은 높이로 위에서부터)
  const top = headY + 46;
  const footerTop = RESULT_IMAGE_H - 72;
  const rowH = Math.min(52, Math.floor((footerTop - 10 - top) / RESULT_ROWS_PER_PAGE));
  const nameMaxW = (showGroup ? col.group - 40 : col.win - 50) - (col.name + 64);
  page.rows.forEach((r, i) => {
    const ry = top + i * rowH;
    const medal = r.games > 0 ? MEDAL[r.rank] : undefined;
    ctx.fillStyle = medal ? medal.bg : i % 2 ? C.alt : '#FFFFFF';
    ctx.fillRect(PADX, ry, W - PADX * 2, rowH);
    ctx.fillStyle = C.line; ctx.fillRect(PADX, ry + rowH - 1, W - PADX * 2, 1);
    const mid = ry + rowH / 2 + 9;
    ctx.textAlign = 'center'; ctx.font = font(900, 26);
    if (medal) {
      // F8: TOP 3(서버 rank 1~3 · 경기 있음) = 메달 원 배지
      ctx.fillStyle = MEDAL_RING[r.rank]; ctx.beginPath(); ctx.arc(col.rank, ry + rowH / 2, 19, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF'; ctx.font = font(900, 23); ctx.fillText(String(r.rank), col.rank, ry + rowH / 2 + 8);
    } else {
      ctx.fillStyle = C.text; ctx.fillText(String(r.rank), col.rank, mid);
    }
    // 소속 배지
    const side = clubSide(r.club);
    ctx.fillStyle = INK[side]; ctx.beginPath(); ctx.roundRect(col.name, ry + (rowH - 30) / 2, 52, 30, 6); ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.font = font(900, 16); ctx.textAlign = 'center';
    ctx.fillText(clubBadge(r.club).slice(0, 4), col.name + 26, ry + rowH / 2 + 6);
    // 이름 + 별
    const stars = starText(r.star_level);
    ctx.textAlign = 'left';
    ctx.font = font(900, 22);
    const starW = stars ? ctx.measureText(stars).width + 8 : 0;
    const npx = fitText(ctx, r.display_name, 900, 28, 21, nameMaxW - starW);
    ctx.font = font(900, npx); ctx.fillStyle = INK[side];
    const nm = ellipsize(ctx, r.display_name, nameMaxW - starW);
    ctx.fillText(nm, col.name + 64, mid);
    if (stars) { const nw = ctx.measureText(nm).width; ctx.font = font(900, 22); ctx.fillStyle = C.star; ctx.fillText(stars, col.name + 64 + nw + 8, mid - 2); }
    ctx.textAlign = 'center';
    if (showGroup && r.group_label) { ctx.font = font(900, 20); ctx.fillStyle = '#475569'; ctx.fillText(`${r.group_label}조`, col.group, mid); } // F8: 조 = 중립 회색(클럽 색과 구분)
    ctx.font = font(900, 26); ctx.fillStyle = C.text; ctx.fillText(String(r.wins), col.win, mid);
    ctx.fillStyle = C.muted; ctx.fillText(String(r.losses), col.loss, mid);
    ctx.textAlign = 'right'; ctx.fillStyle = r.diff > 0 ? C.plus : r.diff < 0 ? C.minus : C.muted;
    ctx.fillText(r.diff > 0 ? `+${r.diff}` : String(r.diff), col.diff, mid);
  });

  // F8: 마지막 페이지 아래 빈 공간 — 마무리 패널(브랜드 · 감사 문구 · 실제 클럽 이름만)
  const lastBottom = top + page.rows.length * rowH;
  const spare = footerTop - 24 - (lastBottom + 28);
  if (page.page === page.pages && spare >= 190) {
    const py = lastBottom + 28; const ph = spare; // 남은 공간을 채워 아래가 비지 않게
    ctx.fillStyle = '#F4F7FC'; ctx.beginPath(); ctx.roundRect(PADX, py, W - PADX * 2, ph, 20); ctx.fill();
    ctx.fillStyle = '#2F6FEA'; ctx.fillRect(PADX + 40, py + 28, (W - PADX * 2 - 80) / 2, 6);
    ctx.fillStyle = '#C24E19'; ctx.fillRect(PADX + 40 + (W - PADX * 2 - 80) / 2, py + 28, (W - PADX * 2 - 80) / 2, 6);
    const cy = py + ph / 2 + 10;
    ctx.textAlign = 'center'; ctx.fillStyle = C.navy; ctx.font = font(900, 38);
    ctx.fillText('TWO CLUBS. ONE COURT.', W / 2, cy - 18);
    ctx.font = font(800, 24); ctx.fillStyle = C.muted;
    const nm2 = clubs.slice(0, 2).map((c) => c.short_name || c.name).join(' × ');
    ctx.fillText(`${nm2 || 'TEYEON × MINAMZ'} · 함께해 주셔서 감사합니다`, W / 2, cy + 28);
  }

  // 바닥줄
  ctx.fillStyle = C.line; ctx.fillRect(PADX, footerTop, W - PADX * 2, 2);
  ctx.textAlign = 'left'; ctx.font = font(700, 19); ctx.fillStyle = C.muted;
  ctx.fillText('서버 공식 집계 · 순위 기준: 승 → 득실 → 이름', PADX, footerTop + 40);
  ctx.textAlign = 'right'; ctx.font = font(900, 20); ctx.fillStyle = C.navy;
  const first = page.rows[0]; const last = page.rows[page.rows.length - 1];
  const from = (page.page - 1) * RESULT_ROWS_PER_PAGE + 1;
  const to = from + page.rows.length - 1;
  const range = page.pages > 1 && first && last ? ` · ${from === to ? `${from}번째` : `${from}–${to}번째`}` : '';
  ctx.fillText(`전체 ${page.total}명${range}${page.pages > 1 ? ` · ${page.page}/${page.pages}` : ''}`, W - PADX, footerTop + 40);

  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to create result image.'))), 'image/png');
    } catch (e) { reject(e); }
  });
}
