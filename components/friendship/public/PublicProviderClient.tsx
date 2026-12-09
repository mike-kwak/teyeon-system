'use client';

// 서버 레이아웃 → 클라이언트 Provider 연결(slug 가 바뀌면 key 로 새로 시작해 다른 행사 데이터가 섞이지 않게).
import React from 'react';
import { usePathname } from 'next/navigation';
import { FriendshipPublicProvider } from './PublicContext';
import { nextNavStack, readNavStack, writeNavStack } from '@/lib/friendship/publicNav';

/** 교류전 내부 이동 기록(뒤로가기 버튼용). 레이아웃이 처음 붙을 때 = 외부 진입 · 새로 고침 → [현재 화면] 으로 초기화. */
function NavTracker({ slug }: { slug: string }) {
  const pathname = usePathname() || '';
  const first = React.useRef(true);
  React.useEffect(() => {
    if (!pathname) return;
    if (first.current) { first.current = false; writeNavStack(slug, [pathname]); return; }
    writeNavStack(slug, nextNavStack(readNavStack(slug), pathname));
  }, [slug, pathname]);
  return null;
}

export default function PublicProviderClient({ slug, children }: { slug: string; children: React.ReactNode }) {
  return (
    <FriendshipPublicProvider key={slug} slug={slug}>
      <NavTracker key={`nav:${slug}`} slug={slug} />
      {children}
    </FriendshipPublicProvider>
  );
}
