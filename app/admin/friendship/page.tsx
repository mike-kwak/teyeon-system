'use client';

// /admin/friendship — 교류전 행사 열기 · 생성 진입(CEO/ADMIN · 기존 /admin 규칙).
import EventListView from '@/components/friendship/admin/EventListView';

export default function FriendshipAdminIndexPage() {
  return <EventListView />;
}
