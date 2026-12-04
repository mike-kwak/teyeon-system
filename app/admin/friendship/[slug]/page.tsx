'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import DashboardView from '@/components/friendship/admin/DashboardView';

export default function FriendshipDashboardPage() {
  // F1.2: 행사 목록(/admin/friendship)은 행사 운영진도 열 수 있다(서버가 자기 행사만 준다 · F1.1 서버면 주소로 열기).
  return (
    <ConsolePage title="교류전 운영 홈" back={{ href: '/admin/friendship', label: '교류전 행사 목록' }}>
      <DashboardView />
    </ConsolePage>
  );
}
