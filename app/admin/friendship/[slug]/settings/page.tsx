'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import SettingsView from '@/components/friendship/admin/SettingsView';

export default function FriendshipSettingsPage() {
  return (
    <ConsolePage title="행사 · 운영 설정" requireManage>
      <SettingsView />
    </ConsolePage>
  );
}
