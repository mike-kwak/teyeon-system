'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import DisplaySettingsView from '@/components/friendship/admin/DisplaySettingsView';

// D4-07 전광판 설정 — 행사 운영진(입력 담당 포함)이 공개 전광판 URL 만 만든다. 쓰기 없음 · 새 권한 없음.
export default function FriendshipDisplaySettingsPage() {
  return (
    <ConsolePage title="전광판">
      <DisplaySettingsView />
    </ConsolePage>
  );
}
