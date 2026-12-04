'use client';

// TEYEON 메인 — FRIENDSHIP 교류전 배너(F7).
//   데이터: get_friendship_banners(서버가 배너 켜짐 · 기간 · draft/archived 제외를 판정) → 첫 행사의 공개 RPC(get_public_friendship_event)로
//           날짜 · 시작 시각 · 장소 · 인원 · 현재 상태를 채운다(하드코딩 없음). 공개 RPC 가 null(공개 불가)이면 숨긴다.
//   상태: roster = 참가 명단 · draw = 대진표 · MY MATCH · live = LIVE · 실시간 순위 · finished = 공식 결과 · 그 밖 = 숨김.
//   운영진(friendship_list_admin_events 에 이 행사가 있는 로그인 사용자)에게만 운영 콘솔 · 전광판 바로가기.
//   ⚠ 조회 실패 · 렌더 오류는 배너만 숨긴다(메인 화면은 그대로) — ErrorBoundary + try/catch.
//   ⚠ BottomNav 메뉴 추가 없음. 공용 CSS 변경 없음(인라인 스타일).

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import type { AdminEventListItem, FriendshipBanner, PublicEventPayload } from '@/lib/friendship/types';
import { fetchFriendshipBanners, fetchPublicFriendshipEvent } from '@/lib/friendship/publicService';
import { listFriendshipAdminEvents } from '@/lib/friendship/adminService';
import { formatEventDate } from '@/lib/friendship/publicModel';
import { formatSeoulTime } from '@/lib/friendship/eventRules';
import { clubLogo, orderedClubs } from '@/components/friendship/public/PublicKit';
import { bannerCtas, isBannerStatus, staffLinks, type BannerStatus } from '@/lib/friendship/bannerModel';

const STATUS_CHIP: Record<BannerStatus, { label: string; bg: string; ink: string }> = {
  roster: { label: '참가 명단 공개', bg: 'rgba(255,255,255,0.14)', ink: '#E6ECF5' },
  draw: { label: '대진 공개', bg: 'rgba(212,175,55,0.22)', ink: '#F2D06B' },
  live: { label: '● LIVE', bg: '#16A34A', ink: '#FFFFFF' },
  finished: { label: 'FINAL · 공식 결과', bg: '#D4AF37', ink: '#0B1424' },
};

class BannerBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn('[Home] 교류전 배너 숨김(렌더 오류):', e); }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function FriendshipHomeBanner() {
  return <BannerBoundary><BannerInner /></BannerBoundary>;
}

function BannerInner() {
  const { user, isLoading } = useAuth();
  const [data, setData] = React.useState<{ banner: FriendshipBanner; detail: PublicEventPayload | null } | null>(null);
  const [staff, setStaff] = React.useState<AdminEventListItem | null>(null);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetchFriendshipBanners();
        if (!alive || !r.ok) return;
        const first = r.data.find((b) => isBannerStatus(b.status));
        if (!first) return;
        const d = await fetchPublicFriendshipEvent(first.slug);
        if (!alive) return;
        if (d.ok && d.data === null) return;                       // 공개 불가 → 숨김
        const detail = d.ok ? d.data : null;
        if (detail && !isBannerStatus(detail.event.status)) return; // archived 등 → 숨김
        setData({ banner: first, detail });
      } catch (e) {
        console.warn('[Home] 교류전 배너 조회 실패 — 숨김:', e);
      }
    })();
    return () => { alive = false; };
  }, []);

  const slug = data?.banner.slug ?? '';
  React.useEffect(() => {
    if (isLoading || !user || !slug) { setStaff(null); return undefined; }
    let alive = true;
    listFriendshipAdminEvents()
      .then((r) => { if (alive) setStaff(r.ok ? r.data.events.find((e) => e.slug === slug) ?? null : null); })
      .catch(() => { if (alive) setStaff(null); });
    return () => { alive = false; };
  }, [isLoading, user, slug]);

  if (!data) return null;
  const { banner, detail } = data;
  const status = (detail?.event.status ?? banner.status) as BannerStatus;
  if (!isBannerStatus(status)) return null;
  const base = `/tournaments/friendship/${encodeURIComponent(banner.slug)}`;
  const clubs = orderedClubs((detail?.clubs ?? banner.clubs.map((c) => ({ ...c, short_name: null }))) as PublicEventPayload['clubs']).slice(0, 2);
  const date = formatEventDate(detail?.event.event_date ?? banner.event_date);
  const time = formatSeoulTime(detail?.event.starts_at ?? null);
  const venue = detail?.event.venue ?? null;
  const players = detail?.players.length ?? 0;
  const chip = STATUS_CHIP[status];
  const ctas = bannerCtas(status);

  return (
    <section
      aria-label="FRIENDSHIP MATCH 교류전"
      data-friendship-banner={status}
      style={{ marginTop: 12, position: 'relative', overflow: 'hidden', borderRadius: 18, background: 'linear-gradient(180deg,#17253A 0%,#0B1424 100%)', color: '#FFFFFF', boxShadow: '0 10px 24px rgba(11,20,36,0.22)', borderBottom: '3px solid #D4AF37' }}
    >
      <div aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 64, background: 'linear-gradient(160deg,#3373F2,#1B4BC2)', clipPath: 'polygon(0 0,100% 0,40% 100%,0 100%)', opacity: 0.9 }} />
      <div aria-hidden style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 64, background: 'linear-gradient(200deg,#CB5520,#C24E19 45%,#632D19)', clipPath: 'polygon(60% 0,100% 0,100% 100%,0 100%)', opacity: 0.9 }} />
      <div style={{ position: 'relative', padding: '14px 18px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.95)', borderRadius: 10, padding: '3px 8px' }}>
            {clubs.map((c, i) => {
              const src = clubLogo(c);
              return (
                <React.Fragment key={c.code}>
                  {i === 1 && <span style={{ color: '#0B1424', fontWeight: 900, fontSize: 13 }}>×</span>}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {src ? <img src={src} alt={c.name} width={32} height={32} style={{ width: 32, height: 32, objectFit: 'contain' }} /> : <b style={{ color: '#0B1424', fontSize: 12 }}>{c.name}</b>}
                </React.Fragment>
              );
            })}
          </div>
          <span data-banner-status style={{ borderRadius: 999, background: chip.bg, color: chip.ink, fontSize: 12, fontWeight: 900, padding: '4px 10px', whiteSpace: 'nowrap' }}>{chip.label}</span>
        </div>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 900, letterSpacing: '0.24em', color: '#E6C14E' }}>
            {clubs.map((c) => c.short_name || c.name).join(' × ') || 'TEYEON × MINAMZ'} · FRIENDSHIP MATCH
          </p>
          <h2 style={{ margin: '4px 0 0', fontSize: 20, fontWeight: 900, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{banner.title}</h2>
          {(date || time || venue) && (
            <p data-banner-info style={{ margin: '6px 0 0', fontSize: 13, fontWeight: 700, color: '#C9D6EA', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
              {[date, time, venue].filter(Boolean).join(' · ')}{players > 0 ? ` · 참가 ${players}명` : ''}
            </p>
          )}
          {banner.text && <p style={{ margin: '6px 0 0', fontSize: 13, fontWeight: 700, color: '#E6ECF5', lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{banner.text}</p>}
          <p style={{ margin: '6px 0 0', fontSize: 11, fontWeight: 900, letterSpacing: '0.2em', color: '#8CA0BD' }}>TWO CLUBS. ONE COURT.</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {ctas.map((c) => (
            <Link key={c.label} href={base + c.path} data-banner-cta={c.label}
              style={{ minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, fontSize: 14, fontWeight: 900, textAlign: 'center', padding: '0 8px', background: c.primary ? '#D4AF37' : 'rgba(255,255,255,0.1)', color: c.primary ? '#0B1424' : '#FFFFFF', border: c.primary ? 'none' : '1px solid rgba(255,255,255,0.22)' }}>
              {c.label}
            </Link>
          ))}
        </div>
        {staff && (
          <div data-banner-staff style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', borderTop: '1px solid rgba(255,255,255,0.14)', paddingTop: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 900, color: '#8CA0BD', marginRight: 2 }}>운영진</span>
            {staffLinks(banner.slug, staff.my_role).map((l) => <Link key={l.href} href={l.href} style={staffLink}>{l.label}</Link>)}
          </div>
        )}
      </div>
    </section>
  );
}

const staffLink: React.CSSProperties = { minHeight: 36, display: 'inline-flex', alignItems: 'center', borderRadius: 8, padding: '0 12px', fontSize: 13, fontWeight: 900, color: '#FFFFFF', background: 'rgba(91,139,245,0.25)', border: '1px solid rgba(91,139,245,0.5)' };
