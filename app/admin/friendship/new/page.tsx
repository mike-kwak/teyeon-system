'use client';

// /admin/friendship/new — 교류전 행사 생성(CEO/ADMIN · 기존 /admin 규칙 · 서버 create_event 도 CEO/ADMIN 만).
import CreateEventView from '@/components/friendship/admin/CreateEventView';

export default function FriendshipCreatePage() {
  return <CreateEventView />;
}
