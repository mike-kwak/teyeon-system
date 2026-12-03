'use client';

import { ConsolePage } from '@/components/friendship/admin/FaShell';
import PlayersView from '@/components/friendship/admin/PlayersView';

export default function FriendshipPlayersPage() {
  return (
    <ConsolePage title="선수 관리" requireManage>
      <PlayersView />
    </ConsolePage>
  );
}
