'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import DrawWizard from '@/components/friendship/admin/DrawWizard';

export default function FriendshipDrawPage() {
  return (
    <ConsolePage title="대진표 등록 — 경기이사 작성 대진 그대로" requireManage wide>
      <DrawWizard />
    </ConsolePage>
  );
}
