'use client';

// /admin/friendship/[slug]/operate — 경기 운영(F4) 연결 지점. F3 에서는 사용할 수 있는 것처럼 보이지 않게 잠금 안내만 둔다.
//   F4 에서 이 경로에 D4-05 경기 운영(코트 · 대기열 · 시작 · 복귀 · 결과 입력 +/−)을 구현한다.
//   연결할 RPC: friendship_start_match · return_match · complete_match · amend_score · set_match_cancelled · save_waiting_match.

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import { useConsole } from '@/components/friendship/admin/ConsoleContext';
import { Alert, Empty } from '@/components/friendship/admin/ui';

function OperatePlaceholder() {
  const { payload } = useConsole();
  if (!payload) return null;
  return (
    <>
      <Empty title="경기 운영 화면 준비 중">코트 · 대기열 · 경기 시작 · 결과 입력(+/−)은 다음 단계(F4)에서 제공합니다.</Empty>
      <Alert tone="info">
        현재 행사 상태: <b>{payload.event.status}</b> · 대기 {payload.matches.filter((m) => m.status === 'waiting').length}경기.
        이 화면이 열리기 전까지 실제 경기 진행 조작은 하지 않습니다.
      </Alert>
    </>
  );
}

export default function FriendshipOperatePage() {
  return (
    <ConsolePage title="경기 운영">
      <OperatePlaceholder />
    </ConsolePage>
  );
}
