'use client';

// 서버 레이아웃 → 클라이언트 Provider 연결(slug 가 바뀌면 key 로 새로 시작해 다른 행사 데이터가 섞이지 않게).
import React from 'react';
import { FriendshipPublicProvider } from './PublicContext';

export default function PublicProviderClient({ slug, children }: { slug: string; children: React.ReactNode }) {
  return <FriendshipPublicProvider key={slug} slug={slug}>{children}</FriendshipPublicProvider>;
}
