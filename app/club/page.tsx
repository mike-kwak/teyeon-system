'use client';

export const dynamic = 'force-dynamic';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
    Swords, CalendarDays, Layout, Users, Trophy, CircleDollarSign, Settings, Lock, NotebookPen,
    ChevronRight, ArrowUpRight,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import PublicHeader from '@/components/club/PublicHeader';
import { getTeyeonInstagramUrl } from '@/lib/publicClubService';

/**
 * /club — TEYEON 공개 둘러보기 홈.
 * 비로그인 / 게스트 / 회원 누구나 동일 화면. 로그인 회원에게는 우상단에
 * '회원용 앱' 보조 버튼만 추가 노출 (로그인 강요 X).
 *
 * F22 — 회원용 메인(app/page.tsx)과 같은 메뉴 구성 · 순서로 카드를 보여준다.
 *   · 공개 메뉴: 기존 공개 화면(/club/*) 또는 이미 공개된 화면(/tournaments/results)으로 이동.
 *   · 회원 전용 메뉴(RANKING · TEYEON 재무 · TENNIS LOG · 관리자 설정): 카드만 보여주고 href 가 없다(button).
 *     클릭 = 안내 모달만 → 보호 화면 이동 0 · 데이터 조회 0 · prefetch 0. 실제 권한은 각 화면 · RLS 가 그대로 판정.
 *   · 관리자 메뉴는 기능 소개 한 장뿐(세부 관리 메뉴 미노출).
 */

interface MenuItem {
    label: string;
    description: string;
    icon: React.ReactNode;
    /** 공개 메뉴만 href 를 가진다. 회원 전용 메뉴는 href 없이 locked. */
    href?: string;
    locked?: boolean;
    /** 회원 전용 안내 모달의 보조 문구(없으면 로그인 사용자에게만 '회원용 앱' 안내). */
    lockedNote?: string;
    accent: 'teal' | 'aqua' | 'gold';
    badge?: string;
}

const ACCENT = {
    teal: {
        icon: '#0F9F98', iconBg: 'rgba(15,159,152,0.10)', line: 'rgba(15,159,152,0.30)',
        badgeBg: 'rgba(15,159,152,0.09)', badgeFg: '#0E8079', badgeBd: 'rgba(15,159,152,0.22)',
    },
    aqua: {
        icon: '#4B9DB6', iconBg: 'rgba(75,157,182,0.10)', line: 'rgba(75,157,182,0.32)',
        badgeBg: 'rgba(75,157,182,0.09)', badgeFg: '#386F82', badgeBd: 'rgba(75,157,182,0.24)',
    },
    gold: {
        icon: '#C79A32', iconBg: 'rgba(199,154,50,0.10)', line: 'rgba(199,154,50,0.32)',
        badgeBg: 'rgba(199,154,50,0.10)', badgeFg: '#8E6B17', badgeBd: 'rgba(199,154,50,0.24)',
    },
} as const;

// 순서 = 회원용 메인(대진 생성 · TEYEON 일정 · 멤버 프로필 · RANKING · TEYEON 재무 · TEYEON OPEN · 관리자 설정).
// 스페셜 매치는 메인에서는 숨겨졌지만 기존 공개 메뉴라 유지 · TENNIS LOG 는 회원 전용 소개 카드(관리자 카드 앞).
const MENU: MenuItem[] = [
    {
        label: 'KDK 경기',
        description: '대진과 경기 결과를 둘러볼 수 있습니다.',
        icon: <Swords size={21} strokeWidth={1.7} />,
        href: '/club/kdk',
        accent: 'teal',
        badge: 'KDK',
    },
    {
        label: 'TEYEON 일정',
        description: '정모와 클럽 일정을 한곳에서 확인합니다.',
        icon: <CalendarDays size={21} strokeWidth={1.7} />,
        href: '/club/schedule',
        accent: 'aqua',
        badge: 'SCHEDULE',
    },
    {
        label: '멤버 프로필',
        description: '클럽 멤버를 둘러보세요.',
        icon: <Users size={21} strokeWidth={1.7} />,
        href: '/club/members',
        accent: 'aqua',
    },
    {
        label: 'RANKING',
        description: '시즌 랭킹 · 어워즈 · 상대 전적',
        icon: <Trophy size={21} strokeWidth={1.7} />,
        locked: true,
        accent: 'aqua',
    },
    {
        label: 'TEYEON 재무',
        description: '회비 · 클럽 재무 관리',
        icon: <CircleDollarSign size={21} strokeWidth={1.7} />,
        locked: true,
        accent: 'gold',
        badge: 'FINANCE',
    },
    {
        label: 'TEYEON OPEN',
        description: '공식 대회 결과 · 역대 입상팀 · 대진 기록',
        icon: <Trophy size={21} strokeWidth={1.7} />,
        href: '/tournaments/results',
        accent: 'teal',
        badge: 'RESULTS',
    },
    {
        label: '스페셜 매치',
        description: '특별 매치 운영 결과를 보여드립니다.',
        icon: <Layout size={21} strokeWidth={1.7} />,
        href: '/club/special',
        accent: 'teal',
    },
    {
        // 회원 메인에서는 MY PROFILE 안으로 옮겨진 메뉴 — 공개 둘러보기에서는 소개 카드만(이동 · 조회 0).
        label: 'TENNIS LOG',
        description: '나만의 대회 및 레슨 기록',
        icon: <NotebookPen size={21} strokeWidth={1.7} />,
        locked: true,
        accent: 'aqua',
    },
    {
        label: '관리자 설정',
        description: '클럽 운영진 전용 관리 도구',
        icon: <Settings size={21} strokeWidth={1.7} />,
        locked: true,
        // 운영진 전용 — 일반 회원도 쓸 수 있는 것처럼 보이는 '회원용 앱' 안내 대신 이 문구만.
        lockedNote: '클럽 운영진에게만 제공되는 기능입니다.',
        accent: 'gold',
        badge: 'ADMIN',
    },
];

export default function ClubPublicHomePage() {
    const { user, isLoading } = useAuth();
    // 회원 전용 안내 모달(어느 카드에서 열었는지만 기억 — 데이터 조회 없음)
    const [lockedLabel, setLockedLabel] = React.useState<string | null>(null);

    return (
        <main style={pageStyle}>
            <PublicHeader
                rightSlot={user && !isLoading ? (
                    <Link
                        href="/"
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: 4,
                            height: 30, paddingLeft: 10, paddingRight: 10,
                            borderRadius: 999,
                            border: '1px solid rgba(15,23,42,0.10)',
                            backgroundColor: '#FFFFFF',
                            color: '#0F172A',
                            fontSize: 11, fontWeight: 800,
                            textDecoration: 'none',
                            WebkitTapHighlightColor: 'transparent',
                        }}
                    >
                        회원용 앱 <ArrowUpRight size={12} />
                    </Link>
                ) : null}
            />

            <div style={containerStyle}>
                {/* ── Hero ─────────────────────────────────────────────────── */}
                <section
                    style={{
                        position: 'relative',
                        borderRadius: 18,
                        overflow: 'hidden',
                        background: 'linear-gradient(135deg, #0E5A55 0%, #117268 55%, #1B8A7F 100%)',
                        boxShadow: '0 6px 20px rgba(14, 90, 85, 0.20)',
                        paddingTop: 24, paddingRight: 20, paddingBottom: 22, paddingLeft: 20,
                        color: '#FFFFFF',
                    }}
                >
                    <svg
                        aria-hidden
                        viewBox="0 0 120 120"
                        style={{
                            position: 'absolute',
                            right: -32, top: -32,
                            width: 200, height: 200,
                            opacity: 0.06,
                            pointerEvents: 'none',
                        }}
                    >
                        <circle cx="60" cy="60" r="48" fill="#FFFFFF" />
                        <path d="M 18 50 Q 60 18 102 50" fill="none" stroke="#FFFFFF" strokeWidth="2" />
                        <path d="M 18 70 Q 60 102 102 70" fill="none" stroke="#FFFFFF" strokeWidth="2" />
                    </svg>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
                        <div
                            style={{
                                width: 52, height: 52, borderRadius: 13, flexShrink: 0,
                                backgroundColor: 'rgba(255,255,255,0.10)',
                                border: '1px solid rgba(255,255,255,0.18)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                        >
                            <Image
                                src="/logos/teyeon-logo-current.png"
                                alt="TEYEON"
                                width={40}
                                height={40}
                                priority
                                style={{ objectFit: 'contain' }}
                            />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <p style={{
                                margin: 0, fontFamily: 'var(--font-rajdhani), sans-serif',
                                fontSize: 9.5, fontWeight: 800, letterSpacing: '0.26em',
                                textTransform: 'uppercase', color: 'rgba(255,255,255,0.72)',
                            }}>
                                TEYEON TENNIS CLUB
                            </p>
                            <p style={{
                                margin: '4px 0 0', fontSize: 13.5, fontWeight: 700, color: '#FFFFFF',
                                letterSpacing: '-0.01em', lineHeight: 1.25,
                            }}>
                                테니스로 이어진 인연.
                            </p>
                        </div>
                    </div>
                    <p style={{
                        margin: 0, fontSize: 14.5, fontWeight: 800, color: '#FFFFFF',
                        letterSpacing: '-0.01em', lineHeight: 1.45,
                        wordBreak: 'keep-all',
                    }}>
                        TEYEON의 일정과 경기를 둘러보세요.
                    </p>
                </section>

                {/* ── Menu cards ───────────────────────────────────────────── */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                    {MENU.map((m) => {
                        const c = ACCENT[m.accent];
                        const cardStyle: React.CSSProperties = {
                            position: 'relative',
                            display: 'flex', alignItems: 'center', gap: 14,
                            width: '100%', boxSizing: 'border-box',
                            borderRadius: 14,
                            backgroundColor: '#FFFFFF',
                            border: '1px solid rgba(0,0,0,0.06)',
                            boxShadow: '0 1px 5px rgba(0,0,0,0.05)',
                            paddingTop: 13, paddingRight: 14, paddingBottom: 13, paddingLeft: 14,
                            textDecoration: 'none',
                            textAlign: 'left',
                            font: 'inherit',
                            overflow: 'hidden',
                            cursor: 'pointer',
                            WebkitTapHighlightColor: 'transparent',
                        };
                        const inner = (
                            <>
                                {/* 좌측 accent 라인 */}
                                <span
                                    aria-hidden
                                    style={{
                                        position: 'absolute', left: 0, top: 12, bottom: 12,
                                        width: 3, borderRadius: 3,
                                        backgroundColor: c.line,
                                    }}
                                />
                                <span
                                    style={{
                                        width: 38, height: 38, flexShrink: 0,
                                        borderRadius: 10,
                                        backgroundColor: c.iconBg,
                                        color: c.icon,
                                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                    }}
                                >
                                    {m.icon}
                                </span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                        <span style={{
                                            fontSize: 14, fontWeight: 900, color: '#0F172A',
                                            letterSpacing: '-0.01em',
                                        }}>
                                            {m.label}
                                        </span>
                                        {m.badge && (
                                            <span style={{
                                                fontSize: 8.5, fontWeight: 800, letterSpacing: '0.08em',
                                                paddingTop: 1, paddingBottom: 1, paddingLeft: 6, paddingRight: 6,
                                                borderRadius: 4,
                                                backgroundColor: c.badgeBg,
                                                color: c.badgeFg,
                                                border: `1px solid ${c.badgeBd}`,
                                            }}>
                                                {m.badge}
                                            </span>
                                        )}
                                    </div>
                                    <p style={{
                                        margin: '3px 0 0',
                                        fontSize: 11.5, fontWeight: 600, color: '#64748B',
                                        lineHeight: 1.4, wordBreak: 'keep-all',
                                    }}>
                                        {m.description}
                                    </p>
                                </div>
                                {m.locked ? (
                                    // 회원 전용 표시 — 카드는 정상 디자인 그대로, 우측에만 작은 Lock + 라벨
                                    <span
                                        data-members-only
                                        style={{
                                            flexShrink: 0,
                                            display: 'inline-flex', alignItems: 'center', gap: 3,
                                            height: 22, paddingLeft: 7, paddingRight: 7,
                                            borderRadius: 999,
                                            backgroundColor: '#F1F5F9',
                                            border: '1px solid rgba(100,116,139,0.20)',
                                            color: '#475569',
                                            fontSize: 10, fontWeight: 800, whiteSpace: 'nowrap',
                                        }}
                                    >
                                        <Lock size={11} strokeWidth={2.4} aria-hidden />
                                        회원 전용
                                    </span>
                                ) : (
                                    <ChevronRight size={16} strokeWidth={2} style={{ color: '#CBD5E1', flexShrink: 0 }} />
                                )}
                            </>
                        );
                        if (m.locked || !m.href) {
                            // 보호 화면 주소를 갖지 않는다(이동 · prefetch · 조회 0) — 안내 모달만 연다.
                            return (
                                <button
                                    key={m.label}
                                    type="button"
                                    data-locked-menu={m.label}
                                    aria-haspopup="dialog"
                                    aria-label={`${m.label} — 회원 전용`}
                                    onClick={() => setLockedLabel(m.label)}
                                    style={cardStyle}
                                >
                                    {inner}
                                </button>
                            );
                        }
                        return (
                            <Link key={m.href} href={m.href} data-public-menu={m.label} style={cardStyle}>
                                {inner}
                            </Link>
                        );
                    })}
                </div>

                {/* ── 공식 인스타그램 ───────────────────────────────────────── */}
                <a
                    href={getTeyeonInstagramUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                        height: 44, borderRadius: 12,
                        backgroundColor: '#FFFFFF',
                        border: '1px solid rgba(15,23,42,0.10)',
                        color: '#0F172A',
                        fontSize: 12.5, fontWeight: 800,
                        letterSpacing: '-0.01em',
                        textDecoration: 'none',
                        WebkitTapHighlightColor: 'transparent',
                    }}
                >
                    <InstagramGlyph />
                    공식 인스타그램
                    <ArrowUpRight size={13} strokeWidth={2} style={{ color: '#94A3B8' }} />
                </a>

                {/* ── 푸터 brand mark ──────────────────────────────────────── */}
                <p
                    style={{
                        margin: '4px 0 0',
                        textAlign: 'center',
                        fontFamily: 'var(--font-rajdhani), sans-serif',
                        fontSize: 9, fontWeight: 800, letterSpacing: '0.32em',
                        textTransform: 'uppercase', color: '#CBD5E1',
                    }}
                >
                    TEYEON TENNIS CLUB
                </p>
            </div>

            {lockedLabel && (
                <MembersOnlyDialog
                    menuLabel={lockedLabel}
                    note={MENU.find((m) => m.label === lockedLabel)?.lockedNote}
                    signedIn={!!user && !isLoading}
                    onClose={() => setLockedLabel(null)}
                />
            )}
        </main>
    );
}

/** 회원 전용 안내 — Premium Light. 확인 · 배경 · Esc 로 닫으면 둘러보기 화면 그대로(이동 없음). */
function MembersOnlyDialog({ menuLabel, note, signedIn, onClose }: { menuLabel: string; note?: string; signedIn: boolean; onClose: () => void }) {
    const okRef = React.useRef<HTMLButtonElement>(null);
    React.useEffect(() => {
        okRef.current?.focus();
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div
            onClick={onClose}
            style={{
                position: 'fixed', inset: 0, zIndex: 3000,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                backgroundColor: 'rgba(15,23,42,0.42)',
                backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)',
                padding: 20,
                paddingTop: 'calc(20px + env(safe-area-inset-top))',
                paddingBottom: 'calc(20px + env(safe-area-inset-bottom))',
                boxSizing: 'border-box',
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="club-members-only-title"
                aria-describedby="club-members-only-body"
                data-members-only-dialog
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: '100%', maxWidth: 328,
                    backgroundColor: '#FFFFFF',
                    borderRadius: 18,
                    border: '1px solid rgba(15,23,42,0.06)',
                    boxShadow: '0 22px 54px rgba(15,23,42,0.22)',
                    padding: '24px 20px 20px',
                    textAlign: 'center',
                    boxSizing: 'border-box',
                }}
            >
                <div
                    aria-hidden
                    style={{
                        width: 48, height: 48, margin: '0 auto', borderRadius: '50%',
                        backgroundColor: 'rgba(15,159,152,0.10)', color: '#0E8079',
                        border: '1px solid rgba(15,159,152,0.20)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                >
                    <Lock size={20} strokeWidth={2.2} />
                </div>
                <p style={{
                    margin: '14px 0 0', fontSize: 11, fontWeight: 800, color: '#94A3B8',
                    letterSpacing: '-0.01em',
                }}>
                    {menuLabel}
                </p>
                <h2
                    id="club-members-only-title"
                    style={{
                        margin: '4px 0 0',
                        fontFamily: 'var(--font-rajdhani), sans-serif',
                        fontSize: 19, fontWeight: 800, letterSpacing: '0.08em',
                        color: '#0F172A',
                    }}
                >
                    TEYEON MEMBERS ONLY
                </h2>
                <p
                    id="club-members-only-body"
                    style={{
                        margin: '8px 0 0', fontSize: 13, fontWeight: 600, color: '#475569',
                        lineHeight: 1.6, wordBreak: 'keep-all',
                    }}
                >
                    해당 기능은 이용 권한이 있는 TEYEON 회원에게 제공됩니다.
                </p>
                {(note || signedIn) && (
                    <p data-members-only-note style={{ margin: '6px 0 0', fontSize: 11.5, fontWeight: 600, color: '#94A3B8', lineHeight: 1.5, wordBreak: 'keep-all' }}>
                        {note || '회원은 우측 상단 ‘회원용 앱’에서 이용할 수 있습니다.'}
                    </p>
                )}
                <button
                    ref={okRef}
                    type="button"
                    onClick={onClose}
                    style={{
                        marginTop: 18, width: '100%', height: 46,
                        borderRadius: 12, border: 'none',
                        backgroundColor: '#0F766E', color: '#FFFFFF',
                        fontSize: 14, fontWeight: 800, cursor: 'pointer',
                        WebkitTapHighlightColor: 'transparent',
                    }}
                >
                    확인
                </button>
            </div>
        </div>
    );
}

const InstagramGlyph = ({ size = 15, color = 'currentColor' }: { size?: number; color?: string }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3" y="3" width="18" height="18" rx="5" ry="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="0.6" fill={color} stroke="none" />
    </svg>
);

const pageStyle: React.CSSProperties = {
    width: '100%',
    minHeight: '100dvh',
    backgroundColor: '#F2F4F7',
    paddingBottom: 'calc(36px + env(safe-area-inset-bottom))',
};

const containerStyle: React.CSSProperties = {
    width: '100%',
    maxWidth: 430,
    margin: '0 auto',
    paddingTop: 16,
    paddingRight: 16,
    paddingBottom: 16,
    paddingLeft: 16,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    boxSizing: 'border-box',
};
