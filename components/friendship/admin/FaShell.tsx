'use client';

// FRIENDSHIP 운영 콘솔 Shell — D4 FaHeader(네이비 · OPERATION CENTER · 화면 제목 · 권한 배지) + FaNav(운영 하단 메뉴).
//   행사 콘솔(/admin/friendship/[slug]/**)은 Admin Sidebar 없이 이 Shell 만 쓴다(app/admin/layout.tsx 분기).
//   경기 운영(F4)은 /operate · /close. 전광판 설정(F6)은 아직 없다 → 메뉴에 '준비 중'으로 잠가 둔다(쓸 수 있는 것처럼 보이지 않게).

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { FA_CSS } from './faStyles';
import { useConsole, useConsoleOptional, type WriteNotice } from './ConsoleContext';
import { Alert, Empty, IcBack, IcRefresh, Skeleton } from './ui';
import { CONSOLE_ROLE_LABEL, canManageConsole } from '@/lib/friendship/adminConsole';

export function FaStyleTag() {
  return <style>{FA_CSS}</style>;
}

const NAV: Array<{ key: string; label: string; path: string; soon?: string; d: React.ReactNode }> = [
  { key: 'home', label: '홈', path: '', d: <><path d="M3 11l9-7 9 7" /><path d="M5.5 9.5V20h13V9.5" /></> },
  { key: 'players', label: '선수', path: '/players', d: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><circle cx="17" cy="9" r="2.5" /><path d="M17 14.5c2.4.3 4 1.9 4.5 4.5" /></> },
  { key: 'draw', label: '대진', path: '/draw', d: <><rect x="3" y="4" width="18" height="16" /><path d="M3 9h18M3 14.5h18M9 4v16" /></> },
  { key: 'operate', label: '경기 운영', path: '/operate', d: <><circle cx="12" cy="12" r="2.6" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></> },
  { key: 'display', label: '전광판', path: '', soon: 'F6', d: <><rect x="2.5" y="4" width="19" height="13" rx="1" /><path d="M8 21h8M12 17v4" /></> },
];

export function FaNav({ slug }: { slug: string }) {
  const pathname = usePathname() || '';
  const base = `/admin/friendship/${encodeURIComponent(slug)}`;
  return (
    <nav className="fa-nav" aria-label="교류전 운영 메뉴">
      {NAV.map((n) => {
        const icon = <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{n.d}</svg>;
        if (n.key === 'display') {
          return <span key={n.key} aria-disabled="true" title="전광판 설정은 F6 에서 제공합니다">{icon}{n.label}<em className="fa-nav-soon">{n.soon}</em></span>;
        }
        const href = base + n.path;
        const active = n.path === '' ? pathname === base || pathname === `${base}/` || pathname.startsWith(`${base}/settings`) || pathname.startsWith(`${base}/staff`) : pathname.startsWith(href) || (n.key === 'operate' && pathname.startsWith(`${base}/close`));
        return (
          <Link key={n.key} href={href} aria-current={active ? 'page' : undefined}>
            {icon}{n.label}{n.soon && <em className="fa-nav-soon">{n.soon}</em>}
          </Link>
        );
      })}
    </nav>
  );
}

export function FaHeader({ title, backHref, backLabel = '뒤로 가기' }: { title: string; backHref: string; backLabel?: string }) {
  // 행사 콘솔 밖(F1.2 행사 목록 · 운영진 화면)에서도 쓴다 — 그때는 권한 배지 없음.
  const role = useConsoleOptional()?.role ?? null;
  return (
    <header className="fa-head">
      <div className="fa-head-row">
        <Link className="fa-ib" href={backHref} aria-label={backLabel}><IcBack /></Link>
        <div className="fa-head-tt"><span className="fa-head-e">OPERATION CENTER · FRIENDSHIP</span><span className="fa-head-t">{title}</span></div>
        {role && <span className={`fa-role${role === 'full' ? ' fa-role--full' : role === 'scorer' ? ' fa-role--scorer' : ''}`}>{CONSOLE_ROLE_LABEL[role]}</span>}
      </div>
    </header>
  );
}

/** 실시간 연결 상태 한 줄(FsConnectionBar 라이트판). */
function LinkBar() {
  const { link, lastSyncedAt, refreshing, reload, error, phase } = useConsole();
  if (phase !== 'ready') return null;
  const t = lastSyncedAt ? lastSyncedAt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '-';
  const failed = !!error;
  const color = failed ? 'var(--fa-err)' : link === 'live' ? 'var(--fa-ok)' : link === 'polling' ? 'var(--fa-warn)' : 'var(--fa-text-3)';
  const text = failed ? `최신 정보를 불러오지 못했습니다 · 마지막 수신 ${t}`
    : link === 'live' ? `실시간 연결됨 · ${t} 수신`
    : link === 'polling' ? `실시간 재연결 중 · 15초마다 확인 · 마지막 수신 ${t}`
    : `${t} 수신`;
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 800, color, minWidth: 0 }}>
      <i style={{ width: 8, height: 8, borderRadius: '50%', background: color, flex: 'none' }} />
      <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{text}</span>
      <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void reload(); }} disabled={refreshing} aria-label="새로 고침">
        <IcRefresh />{refreshing ? '불러오는 중' : '새로 고침'}
      </button>
    </div>
  );
}

/**
 * 행사 콘솔 페이지 틀. 데이터 상태(로딩 · 없음/권한 없음 · 오류)를 여기서 처리하고, 준비되면 children 을 그린다.
 *   requireManage: 행사 관리자 이상 화면(설정 · 선수 · 대진 · 운영진). scorer 는 잠긴 안내만 본다(서버도 forbidden).
 */
export function ConsolePage({ title, children, requireManage, wide, back }: {
  title: string;
  children: React.ReactNode;
  requireManage?: boolean;
  wide?: boolean;
  back?: { href: string; label?: string };
}) {
  const { user, isLoading } = useAuth();
  const { slug, phase, error, reload, role, payload } = useConsole();
  const base = `/admin/friendship/${encodeURIComponent(slug)}`;
  const backHref = back?.href ?? base;

  let body: React.ReactNode;
  if (isLoading) body = <Skeleton />;
  else if (!user) body = <Empty title="로그인이 필요합니다">교류전 운영 화면은 로그인한 운영진만 열 수 있습니다.</Empty>;
  else if (phase === 'loading') body = <Skeleton />;
  else if (phase === 'missing') {
    body = (
      <Empty title="행사를 찾을 수 없거나 권한이 없습니다" action={<Link className="fa-btn fa-btn--s" href="/">일반 앱으로</Link>}>
        행사 주소가 맞는지, 이 행사의 운영진으로 지정되어 있는지 확인해 주세요.
      </Empty>
    );
  } else if (phase === 'error' && !payload) {
    body = (
      <Empty title="행사 정보를 불러오지 못했습니다" action={<button type="button" className="fa-btn fa-btn--p" onClick={() => { void reload(); }}>다시 시도</button>}>
        {error?.message ?? '네트워크 연결을 확인해 주세요.'}
      </Empty>
    );
  } else if (requireManage && role && !canManageConsole(role)) {
    body = (
      <Alert tone="info">
        이 화면은 <b>행사 관리자 이상</b>만 사용할 수 있습니다. 경기 입력 담당은 <b>경기 시작 · 대기 복귀 · 결과 입력</b>만 할 수 있습니다(경기 운영 화면).
      </Alert>
    );
  } else {
    body = <>{children}</>;
  }

  return (
    <div className="fa-root">
      <FaStyleTag />
      <FaHeader title={title} backHref={backHref} backLabel={back?.label} />
      <main className={`fa-main${wide ? ' fa-main--wide' : ''}`}>
        {phase === 'ready' && <LinkBar />}
        {body}
      </main>
      {phase === 'ready' && <FaNav slug={slug} />}
    </div>
  );
}

/** 쓰기 결과 안내(응답 유실이면 '반영 여부 확인' 버튼). */
export function NoticeBar({ notice, onVerify, onClose }: { notice: WriteNotice | null; onVerify?: () => void; onClose?: () => void }) {
  if (!notice) return null;
  return (
    <Alert tone={notice.tone} live action={
      notice.verify && onVerify ? <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={onVerify}>반영 여부 확인</button>
        : onClose ? <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={onClose} aria-label="안내 닫기">닫기</button> : undefined
    }>
      {notice.text}
    </Alert>
  );
}
