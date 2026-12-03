'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import StaffView from '@/components/friendship/admin/StaffView';

export default function FriendshipStaffPage() {
  return (
    <ConsolePage title="운영진" requireManage>
      <StaffView />
    </ConsolePage>
  );
}
