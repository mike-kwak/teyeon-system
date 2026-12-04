import type { Metadata } from 'next';
import PublicProviderClient from '@/components/friendship/public/PublicProviderClient';

/**
 * /tournaments/friendship/[slug]/** — FRIENDSHIP 교류전 공개 참가자 화면(F5 · 로그인 없음).
 *   · /tournaments/** 정책 그대로: 회원 chrome(GlobalHeader · BottomNav · Splash) 숨김 · 셸 전체 폭 · middleware 미적용.
 *   · 정적 세그먼트 'friendship' 은 기존 TEYEON OPEN 의 /tournaments/[slug] 와 겹치지 않는다(정적 경로 우선).
 *   · 데이터 공급(공개 RPC · 실시간 구독)은 이 레이아웃 1곳 — 페이지 이동마다 다시 조회 · 구독하지 않는다.
 *   · 참가자 이름이 보이는 화면이므로 검색 색인은 막는다(공유 링크로 열기만).
 */
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'FRIENDSHIP MATCH · 클럽 교류전',
  description: 'TEYEON × MINAMZ 클럽 교류전 — 선수 명단 · 대진표 · 내 경기 · 실시간 코트 · 순위',
  robots: { index: false, follow: false },
};

export default async function FriendshipPublicLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let s = slug;
  try { s = decodeURIComponent(slug); } catch { /* 잘못된 인코딩은 그대로 → 공개 RPC 가 null */ }
  return <PublicProviderClient slug={s}>{children}</PublicProviderClient>;
}
