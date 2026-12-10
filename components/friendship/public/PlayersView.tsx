'use client';

// /tournaments/friendship/[slug]/players — 공개 선수 명단(활성 선수만 · 이름 · 클럽 · 별 · 그룹).
//   검색 · 클럽 필터 · 그룹 필터(실제 그룹이 있을 때만). 선수를 누르면 MY MATCH(선수 id)로 이동.

import React from 'react';
import { useRouter } from 'next/navigation';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { eventGroups, playerCounts, playerMap, searchPlayers } from '@/lib/friendship/publicModel';
import { basePath, PageTitle, Empty, GroupChip, orderedClubs, PlayerName, Seg } from './PublicKit';
import { useMyPlayer } from './useMyPlayer';

export default function PlayersView({ p, slug }: { p: PublicEventPayload; slug: string }) {
  const router = useRouter();
  const my = useMyPlayer(p);
  const [q, setQ] = React.useState('');
  const [club, setClub] = React.useState<string>('ALL');
  const [group, setGroup] = React.useState<string>('ALL');
  const clubs = orderedClubs(p.clubs);
  const groups = eventGroups(p).filter((g) => p.players.some((x) => x.group === g));
  const pc = playerCounts(p.players);
  const map = playerMap(p);
  const list = searchPlayers(p.players, q).filter((x) => (club === 'ALL' || x.club === club) && (group === 'ALL' || x.group === group));
  const open = (id: string) => {
    my.select(id);
    router.push(`${basePath(slug)}/my`);
  };
  return (
    <>
      <PageTitle eyebrow="PLAYERS" title="선수 명단" />
      {p.players.length === 0 ? (
        <Empty title="선수 명단을 준비하고 있습니다">명단이 공개되면 여기에 표시됩니다.</Empty>
      ) : (
        <>
          <div className="fp-legend" aria-label="등급 범례: 별 1개 입상자, 별 2개 오픈부">
            <span><b aria-hidden="true">★</b>입상자</span><i aria-hidden="true" /><span><b aria-hidden="true">★★</b>오픈부</span>
          </div>
          <div className="fp-kpi" aria-label="참가 인원">
            <div><b>{pc.total}</b><span>전체</span></div>
            {clubs.slice(0, 2).map((c) => <div key={c.code}><b>{pc.byClub[c.code] ?? 0}</b><span>{c.short_name || c.name}</span></div>)}
          </div>
          <input className="fp-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색" aria-label="선수 이름 검색" enterKeyHint="search" />
          <Seg label="클럽 필터" value={club} onChange={setClub}
            options={[{ v: 'ALL', label: '전체' }, ...clubs.map((c) => ({ v: c.code, label: c.short_name || c.name }))]} />
          {groups.length > 0 && (
            <Seg label="그룹 필터" value={group} onChange={setGroup} options={[{ v: 'ALL', label: '전체 그룹' }, ...groups.map((g) => ({ v: g, label: `${g}조` }))]} />
          )}
          <p className="fp-muted" aria-live="polite">{list.length}명 · 이름을 누르면 그 선수의 경기를 볼 수 있습니다.</p>
          {list.length === 0 ? (
            <Empty title={`‘${q}’ 이름이 명단에 없습니다`}>등록된 이름과 다를 수 있습니다. 현장 운영진에게 문의해 주세요.</Empty>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {list.map((x) => (
                <button key={x.id} type="button" className="fp-li" onClick={() => open(x.id)} aria-label={`${x.name} 경기 보기`}>
                  <PlayerName id={x.id} players={map} me={x.id === my.playerId} />
                  <span className="fp-li-side"><GroupChip g={x.group} />{x.id === my.playerId ? <span className="fp-tag fp-tag--gold">MY</span> : <span aria-hidden="true">›</span>}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
