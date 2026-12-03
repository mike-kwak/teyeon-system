'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import DashboardView from '@/components/friendship/admin/DashboardView';
import { useAuth } from '@/context/AuthContext';
import { isFullAdminRole } from '@/lib/admin/adminAccess';

export default function FriendshipDashboardPage() {
  const { role } = useAuth();
  // 전체 관리자는 행사 목록으로, 행사 운영진은 일반 앱으로 돌아간다(행사 목록은 CEO/ADMIN 전용 경로).
  const back = isFullAdminRole(role) ? { href: '/admin/friendship', label: '교류전 행사 목록' } : { href: '/', label: '일반 앱으로' };
  return (
    <ConsolePage title="교류전 운영 홈" back={back}>
      <DashboardView />
    </ConsolePage>
  );
}
