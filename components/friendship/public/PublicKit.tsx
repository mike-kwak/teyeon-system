'use client';

// FRIENDSHIP 공개 참가자 화면(F5) — 셸(헤더 · 연결 상태 · 하단 메뉴 · 상태 화면)과 공용 부품.
//   앱 GlobalHeader · BottomNav · Splash 는 /tournaments/** 에서 이미 숨겨진다(lib/navigation/bottomNavPolicy · GlobalHeader).
//   이 셸이 교류전 전용 헤더 · 하단 메뉴(선수 · 대진 · 내 경기 · LIVE · 순위)를 그린다. 홈은 헤더 브랜드로 이동.

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { PublicClub, PublicEventPayload, PublicMatch } from '@/lib/friendship/types';
import {
  clubBadge, clubSide, PUBLIC_STATUS_LABEL, sideOf, starText, winnerTeam, type PlayerMap, type PublicStatus,
} from '@/lib/friendship/publicModel';
import { usePublicEvent } from './PublicContext';
import { FP_CSS } from './publicStyles';
import { backAction, readNavStack } from '@/lib/friendship/publicNav';
import { outOfScopeLinkProps, useStandaloneApp } from './useStandaloneApp';

export const STATIC_LOGO: Record<'ty' | 'mz', string> = {
  ty: '/logos/teyeon-logo-transparent-512.png',
  mz: '/logos/friendship/minamz-logo-512.png',
};
/** 클럽 로고 — friendship_clubs.logo_url 우선, 없으면 정적 파일(Handoff 04). 그 밖 클럽은 null(배지만). */
export function clubLogo(club: Pick<PublicClub, 'code' | 'logo_url'> | undefined): string | null {
  if (!club) return null;
  if (club.logo_url) return club.logo_url;
  const s = clubSide(club.code);
  return s === 'other' ? null : STATIC_LOGO[s];
}
/** 홈 · 로고 순서: TEYEON 왼쪽 · MINAMZ 오른쪽(그 밖은 서버 순서). */
export function orderedClubs(clubs: readonly PublicClub[]): PublicClub[] {
  const rank = (c: PublicClub) => (clubSide(c.code) === 'ty' ? 0 : clubSide(c.code) === 'mz' ? 1 : 2);
  return [...clubs].sort((a, b) => rank(a) - rank(b));
}

export function basePath(slug: string): string {
  return `/tournaments/friendship/${encodeURIComponent(slug)}`;
}

// ─── 공용 부품 ──────────────────────────────────────────────────────────────
export function PlayerName({ id, players, size, me }: { id: string; players: PlayerMap; size?: number; me?: boolean }) {
  const p = players.get(id);
  if (!p) return <span className="fp-pl fp-pl--other"><span className="fp-nm" style={{ color: 'var(--fm-text-5)' }}>명단 밖 선수</span></span>;
  const side = clubSide(p.club);
  const st = starText(p.stars);
  return (
    <span className={`fp-pl fp-pl--${side}${me ? ' fp-me' : ''}`}>
      <span className="fp-bd" aria-label={p.club}>{clubBadge(p.club)}</span>
      <span className="fp-nm" style={size ? { fontSize: size } : undefined}>{p.name}</span>
      {st && <span className="fp-st" aria-label={p.stars === 2 ? '별 2개' : '별 1개'}>{st}</span>}
    </span>
  );
}

export function GroupChip({ g }: { g: string | null | undefined }) {
  return g ? <span className="fp-grp">{g}조</span> : null;
}

const STATUS_TEXT: Record<PublicMatch['status'], string> = { waiting: '대기', playing: '진행 중', complete: '종료' };

/** 경기 카드 — 선수 4명 · 소속 · 별 · 상태 · 코트(진행 중일 때만) · 점수(완료). meId 가 있으면 그 선수 강조 · 결과 표시. */
export function MatchCard({ m, players, meId, tone, extra }: {
  m: PublicMatch; players: PlayerMap; meId?: string | null; tone?: 'next'; extra?: React.ReactNode;
}) {
  const w = winnerTeam(m);
  const done = m.status === 'complete';
  const me = meId ? sideOf(m, meId) : null;
  const myOutcome = me && done && w !== null ? (w === 'tie' ? 'tie' : w === me.team ? 'win' : 'loss') : null;
  const row = (team: 1 | 2) => {
    const ids = team === 1 ? m.team1 : m.team2;
    const score = team === 1 ? m.score1 : m.score2;
    return (
      <div className="fp-team">
        <div className="fp-team-p">{ids.map((id) => <PlayerName key={id} id={id} players={players} me={id === meId} />)}</div>
        {done && score !== null && <span className={`fp-sc${w === team ? ' fp-sc--win' : ''}`}>{score}</span>}
      </div>
    );
  };
  return (
    <article className={`fp-m fp-m--${tone === 'next' ? 'next' : m.status}`} aria-label={`경기 ${m.seq}`}>
      <div className="fp-m-head">
        <span><span className="fp-num">#{m.seq}</span> · R{m.round}{m.group ? ` · ${m.group}조` : ''}{m.kind === 'club_battle' ? ' · 클럽 대항' : ''}</span>
        <span className={`fp-m-st fp-m-st--${m.status}`}>
          {m.status === 'playing' && m.court !== null ? `● ${m.court}번 코트` : STATUS_TEXT[m.status]}
          {myOutcome === 'win' && <span className="fp-tag fp-tag--win" style={{ marginLeft: 6 }}>승</span>}
          {myOutcome === 'loss' && <span className="fp-tag fp-tag--loss" style={{ marginLeft: 6 }}>패</span>}
          {myOutcome === 'tie' && <span className="fp-tag" style={{ marginLeft: 6 }}>무</span>}
        </span>
      </div>
      {row(1)}
      <span className="fp-vs" aria-hidden="true">VS</span>
      {row(2)}
      {extra}
    </article>
  );
}

/** 작은 뒤로가기 — 교류전 안에서 왔으면 직전 화면(브라우저 뒤로 · URL 상태 그대로), 외부 직접 진입이면 교류전 HOME. */
export function BackButton() {
  const { slug } = usePublicEvent();
  const router = useRouter();
  const pathname = usePathname() || '';
  const home = basePath(slug);
  const onClick = () => {
    if (backAction(readNavStack(slug), pathname, home) === 'back') router.back();
    else router.push(home);
  };
  return (
    <button type="button" className="fp-back" onClick={onClick} aria-label="이전 화면으로">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
    </button>
  );
}

/** 화면 제목(HOME 제외) — 왼쪽 뒤로가기 + eyebrow · 제목. */
export function PageTitle({ eyebrow, title }: { eyebrow: React.ReactNode; title: React.ReactNode }) {
  return (
    <div className="fp-ptitle">
      <BackButton />
      <div><p className="fp-eyebrow">{eyebrow}</p><h1 className="fp-h1">{title}</h1></div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="fp-card fp-empty" role="status">
      <b>{title}</b>
      {children && <p className="fp-muted">{children}</p>}
      {action}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T; options: ReadonlyArray<{ v: T; label: string }>; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="fp-seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

// ─── 셸 ─────────────────────────────────────────────────────────────────────
const NAV: Array<{ key: string; path: string; label: string; d: React.ReactNode }> = [
  // F11: 경기 당일 사용 순서 — 홈 · 내 경기 · LIVE · 대진표 · 순위. 선수 명단은 HOME 바로가기 · MY MATCH 선택 화면에서 연결.
  { key: 'home', path: '', label: '홈', d: <><path d="M3 11l9-7 9 7" /><path d="M5.5 9.5V20h13V9.5" /></> },
  { key: 'my', path: '/my', label: '내 경기', d: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4.4 4.2-6.5 8-6.5s7 2.1 8 6.5" /></> },
  { key: 'live', path: '/live', label: 'LIVE', d: <><circle cx="12" cy="12" r="2.6" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></> },
  { key: 'draw', path: '/draw', label: '대진표', d: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M3 14.5h18M9 4v16" /></> },
  { key: 'results', path: '/results', label: '순위', d: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" /></> },
];

function Header({ payload, slug }: { payload: PublicEventPayload | null; slug: string }) {
  const clubs = payload ? orderedClubs(payload.clubs) : [];
  const logos = clubs.map((c) => ({ c, src: clubLogo(c) })).filter((x) => x.src).slice(0, 2);
  const st = payload ? (payload.event.status as PublicStatus) : null;
  const s = st ? PUBLIC_STATUS_LABEL[st] : null;
  return (
    <header className="fp-head">
      <div className="fp-head-in">
        <Link href={basePath(slug)} className="fp-brand" aria-label="교류전 홈">
          {logos.length === 2 && (
            <>
              <img src={logos[0].src!} alt={logos[0].c.name} />
              <span className="fp-brand-x" aria-hidden="true">×</span>
              <img src={logos[1].src!} alt={logos[1].c.name} />
            </>
          )}
          <span className="fp-brand-tt">
            <span className="fp-brand-e">FRIENDSHIP MATCH</span>
            <span className="fp-brand-t">{payload?.event.title ?? '클럽 교류전'}</span>
          </span>
        </Link>
        {s && (
          <span className={`fp-status${st === 'live' ? ' fp-status--live' : st === 'finished' || st === 'archived' ? ' fp-status--final' : ''}`} aria-label={`행사 상태: ${s.label}`}>
            <i aria-hidden="true" />{s.code}
          </span>
        )}
      </div>
    </header>
  );
}

function ConnBar() {
  const { error, payload, link, lastSyncedAt, reload } = usePublicEvent();
  if (!payload) return null;
  const t = lastSyncedAt ? lastSyncedAt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' }) : null;
  if (error) {
    return (
      <div className="fp-conn" role="status" style={{ color: 'var(--fm-danger)' }}>
        <span>최신 정보를 받지 못했습니다{t ? ` · 마지막 수신 ${t}` : ''} — 실제 상황과 다를 수 있습니다.</span>
        <button type="button" onClick={() => { void reload(); }}>다시 시도</button>
      </div>
    );
  }
  if (link === 'polling' && (payload.event.status === 'live')) {
    return <div className="fp-conn" role="status"><span>실시간 연결 재시도 중 · 15초마다 자동 갱신{t ? ` · ${t} 수신` : ''}</span></div>;
  }
  return null;
}

function Nav({ slug }: { slug: string }) {
  const pathname = usePathname() || '';
  const base = basePath(slug);
  return (
    <nav className="fp-nav" aria-label="교류전 메뉴">
      {NAV.map((n) => {
        const href = base + n.path;
        const active = n.path === '' ? pathname === base || pathname === `${base}/` : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link key={n.key} href={href} aria-current={active ? 'page' : undefined}>
            <span className="fp-nav-ico" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{n.d}</svg>
            </span>
            <span className="fp-nav-lb">{n.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** 공개 페이지 틀 — 데이터 상태(로딩 · 없음 · 오류)를 여기서 처리하고, 준비되면 children(payload) 을 그린다. */
export function PublicPage({ children }: { children: (p: PublicEventPayload) => React.ReactNode }) {
  const { slug, phase, payload, error, reload } = usePublicEvent();
  // F15.1 — 홈 화면 앱에서 '/' 는 앱 scope 밖 → 새 창으로 연다(일반 브라우저는 기존처럼 같은 탭).
  const standalone = useStandaloneApp();
  let body: React.ReactNode;
  if (phase === 'loading') {
    body = <><div className="fp-skel" aria-label="불러오는 중" /><div className="fp-skel" /><div className="fp-skel" /></>;
  } else if (phase === 'missing') {
    body = (
      <Empty title="공개된 교류전을 찾을 수 없습니다" action={<Link className="fp-btn fp-btn--sm" href="/" {...outOfScopeLinkProps(standalone)}>TEYEON 홈으로</Link>}>
        주소가 맞는지 확인해 주세요. 아직 공개 전이거나 없는 행사일 수 있습니다.
      </Empty>
    );
  } else if (phase === 'error' || !payload) {
    body = (
      <Empty title="정보를 불러오지 못했습니다" action={<button type="button" className="fp-btn fp-btn--gold fp-btn--sm" onClick={() => { void reload(); }}>다시 시도</button>}>
        {error?.message ?? '네트워크 연결을 확인해 주세요.'}
      </Empty>
    );
  } else {
    body = children(payload);
  }
  return (
    <div className="fp-root">
      <style>{FP_CSS}</style>
      <Header payload={phase === 'ready' ? payload : null} slug={slug} />
      <ConnBar />
      {/* 앱 셸에 이미 <main> 이 있다 → 중첩 main 과 전역 main 스타일을 피하려고 div 사용 */}
      <div className="fp-main" role="region" aria-label="교류전 내용">{body}</div>
      {phase === 'ready' && <Nav slug={slug} />}
    </div>
  );
}
