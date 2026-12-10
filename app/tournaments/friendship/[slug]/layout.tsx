import type { Metadata, Viewport } from 'next';
import {
  FRIENDSHIP_PWA_ICONS, FRIENDSHIP_PWA_SHORT_NAME, FRIENDSHIP_PWA_THEME, friendshipManifestPath, isFriendshipSlug,
} from '@/lib/friendship/pwaManifest';
import { Barlow_Condensed, Noto_Sans_KR } from 'next/font/google';
import PublicProviderClient from '@/components/friendship/public/PublicProviderClient';

/**
 * /tournaments/friendship/[slug]/** — FRIENDSHIP 교류전 공개 참가자 화면(F5 · 로그인 없음).
 *   · /tournaments/** 정책 그대로: 회원 chrome(GlobalHeader · BottomNav · Splash) 숨김 · 셸 전체 폭 · middleware 미적용.
 *   · 정적 세그먼트 'friendship' 은 기존 TEYEON OPEN 의 /tournaments/[slug] 와 겹치지 않는다(정적 경로 우선).
 *   · 데이터 공급(공개 RPC · 실시간 구독)은 이 레이아웃 1곳 — 페이지 이동마다 다시 조회 · 구독하지 않는다.
 *   · 참가자 이름이 보이는 화면이므로 검색 색인은 막는다(공유 링크로 열기만).
 */
// F8 글꼴 — Handoff 03(숫자 · 영문 Barlow Condensed · 한글 Noto Sans KR). next/font 가 build 시 내려받아 자체 호스팅한다
//   (화면을 열 때 외부 글꼴 서버 요청 없음 · TEYEON OPEN Signature 와 같은 방식). 못 받으면 CSS 의 시스템 글꼴로 대체.
const fmDisplay = Barlow_Condensed({ variable: '--font-fm-display', subsets: ['latin'], weight: ['600', '700', '800'], display: 'swap' });
const fmKorean = Noto_Sans_KR({ variable: '--font-fm-kr', subsets: ['latin'], weight: ['500', '700', '800', '900'], display: 'swap', preload: false });

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const BASE_METADATA: Metadata = {
  title: 'FRIENDSHIP MATCH · 클럽 교류전',
  description: 'TEYEON × MINAMZ 클럽 교류전 — 선수 명단 · 대진표 · 내 경기 · 실시간 코트 · 순위',
  robots: { index: false, follow: false },
};

/**
 * F15.1 독립 PWA — 루트(TEYEON) manifest · 홈 화면 메타를 이 행사 것으로 덮어쓴다(Next metadata 는 키 단위 교체).
 *   · manifest = 행사별 Route(id · start_url · scope = 행사 HOME). 루트 public/manifest.json 은 그대로.
 *   · icons 를 덮지 않으면 iOS 가 루트 apple-touch-icon(TEYEON)을 쓴다 → apple 만 교류전 것, 탭 favicon 은 루트와 같게 유지.
 *   · 상태 표시줄 = default(밝은 화면 · 내용이 상태 표시줄 밑으로 들어가지 않음).
 *   · slug 형식이 아니면 PWA 메타를 붙이지 않는다(공개 화면은 '찾을 수 없음').
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug: raw } = await params;
  let slug = raw;
  try { slug = decodeURIComponent(raw); } catch { /* noop */ }
  if (!isFriendshipSlug(slug)) return BASE_METADATA;
  return {
    ...BASE_METADATA,
    manifest: friendshipManifestPath(slug),
    appleWebApp: { capable: true, title: FRIENDSHIP_PWA_SHORT_NAME, statusBarStyle: 'default' },
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: 'any' },
        { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
        { url: '/favicon.png', sizes: '96x96', type: 'image/png' },
      ],
      apple: [{ url: FRIENDSHIP_PWA_ICONS.apple180, sizes: '180x180', type: 'image/png' }],
      shortcut: '/favicon.ico',
    },
  };
}

/** 루트 viewport(폭 · 확대 금지)는 그대로 두고 상태 표시줄 · 주소창 색만 교류전 배경으로. */
export const viewport: Viewport = {
  themeColor: FRIENDSHIP_PWA_THEME,
};

export default async function FriendshipPublicLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let s = slug;
  try { s = decodeURIComponent(slug); } catch { /* 잘못된 인코딩은 그대로 → 공개 RPC 가 null */ }
  // display:contents — 글꼴 변수만 물려주고 배치(GlobalMain flex)는 바꾸지 않는다.
  return <div className={`${fmDisplay.variable} ${fmKorean.variable}`} style={{ display: 'contents' }}><PublicProviderClient slug={s}>{children}</PublicProviderClient></div>;
}
