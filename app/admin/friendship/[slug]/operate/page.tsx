'use client';

// /admin/friendship/[slug]/operate — 경기 운영(F4 · D4 ALive). scorer 이상(서버 get_admin_friendship_event 판정).
//   경기 시작 · 대기 복귀 · 결과 입력(+/−)은 scorer 이상, 정정 · 취소 · 대기 경기 추가/수정은 행사 관리자 이상(서버 RPC 기준).

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import OperateView from '@/components/friendship/admin/OperateView';

export default function FriendshipOperatePage() {
  return (
    <ConsolePage title="경기 운영" wide>
      <OperateView />
    </ConsolePage>
  );
}
