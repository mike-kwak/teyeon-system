'use client';

// /admin/friendship/[slug]/close — 결과 확정 · 운영 종료(D4 AClose). 행사 관리자 이상.
//   보존(archived) 진입 · 해제는 CEO/ADMIN 만(서버 update_event 판정).

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import CloseView from '@/components/friendship/admin/CloseView';
import { useConsole } from '@/components/friendship/admin/ConsoleContext';

export default function FriendshipClosePage() {
  const { slug } = useConsole();
  return (
    <ConsolePage title="결과 확정 · 운영 종료" requireManage back={{ href: `/admin/friendship/${encodeURIComponent(slug)}/operate`, label: '경기 운영으로' }}>
      <CloseView />
    </ConsolePage>
  );
}
