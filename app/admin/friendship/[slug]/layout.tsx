'use client';

// /admin/friendship/[slug]/** — 교류전 행사 운영 콘솔 공통 데이터(행사 payload · 실시간 · 권한).
//   접근: middleware 는 로그인만 확인(lib/friendship/consolePath) · 행사 권한은 get_admin_friendship_event 가 판정.

import React from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { FriendshipConsoleProvider } from '@/components/friendship/admin/ConsoleContext';

export default function FriendshipConsoleLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ slug: string | string[] }>();
  const raw = Array.isArray(params?.slug) ? params.slug[0] : params?.slug;
  const slug = typeof raw === 'string' ? decodeURIComponent(raw) : '';
  const { user, isLoading } = useAuth();
  return (
    <FriendshipConsoleProvider key={slug} slug={slug} enabled={!isLoading && !!user && !!slug}>
      {children}
    </FriendshipConsoleProvider>
  );
}
