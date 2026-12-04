'use client';

// /tournaments/friendship/[slug]/display — FRIENDSHIP 실시간 전광판(F6).
//   레이아웃의 공개 Provider(데이터 · 실시간 1곳)를 그대로 쓰고, 참가자용 헤더 · 하단 메뉴(PublicPage)는 쓰지 않는다.
//   ?scope=ALL|A|B &layout=FULL|COURTS|RANKING — 모니터마다 URL 로 독립 설정.
import { Suspense } from 'react';
import FriendshipDisplay from '@/components/friendship/display/FriendshipDisplay';

export default function FriendshipDisplayPage() {
  return (
    <Suspense fallback={<div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: '#050B16' }} />}>
      <FriendshipDisplay />
    </Suspense>
  );
}
