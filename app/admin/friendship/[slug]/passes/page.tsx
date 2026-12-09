'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import PassesView from '@/components/friendship/admin/PassesView';

export default function FriendshipPassesPage() {
  return (
    <ConsolePage title="참가자 입력 링크" requireManage>
      <PassesView />
    </ConsolePage>
  );
}
