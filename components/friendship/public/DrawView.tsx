'use client';

// /tournaments/friendship/[slug]/draw — 전체 대진표(서버 순서 그대로 · 라운드별). 취소 경기는 서버가 빼서 준다(복원 표시 없음).
//   그룹 필터는 실제 그룹이 있을 때만. 내 경기 강조 · '내 경기만' 보기(선택 기억 선수가 있을 때).

import React from 'react';
import Link from 'next/link';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { eventGroups, involves, matchCounts, playerMap, roundsOf } from '@/lib/friendship/publicModel';
import { basePath, Empty, MatchCard, PlayerName, Seg } from './PublicKit';
import { useMyPlayer } from './useMyPlayer';

export default function DrawView({ p, slug }: { p: PublicEventPayload; slug: string }) {
  const my = useMyPlayer(p);
  const groups = eventGroups(p);
  const [group, setGroup] = React.useState<string>('ALL');
  const [mine, setMine] = React.useState(false);
  const map = playerMap(p);
  const mc = matchCounts(p.matches);
  const onlyMine = mine && !!my.playerId;
  const rounds = roundsOf(onlyMine ? p.matches.filter((m) => involves(m, my.playerId!)) : p.matches, group);
  return (
    <>
      <div><p className="fp-eyebrow">DRAW</p><h1 className="fp-h1">대진표</h1></div>
      {p.matches.length === 0 ? (
        <Empty title="대진표를 준비하고 있습니다">대진이 공개되면 라운드별 경기가 여기에 표시됩니다.</Empty>
      ) : (
        <>
          <p className="fp-muted">전체 <b className="fp-num">{mc.total}</b>경기 · 완료 {mc.complete} · 진행 {mc.playing} · 대기 {mc.waiting}</p>
          {groups.length > 0 && (
            <Seg label="그룹 필터" value={group} onChange={setGroup} options={[{ v: 'ALL', label: '전체' }, ...groups.map((g) => ({ v: g, label: `${g}조` }))]} />
          )}
          {my.playerId ? (
            <div className="fp-seg" role="group" aria-label="내 경기 보기">
              <button type="button" aria-pressed={!mine} onClick={() => setMine(false)}>전체 경기</button>
              <button type="button" aria-pressed={mine} onClick={() => setMine(true)}>내 경기만</button>
              <span style={{ alignSelf: 'center', marginLeft: 4 }}><PlayerName id={my.playerId} players={map} me /></span>
            </div>
          ) : (
            <Link href={`${basePath(slug)}/my`} className="fp-btn fp-btn--sm">내 이름을 선택하면 내 경기를 강조해 보여 줍니다</Link>
          )}
          {rounds.length === 0 ? (
            <Empty title="조건에 맞는 경기가 없습니다">필터를 바꿔 보세요.</Empty>
          ) : rounds.map((r) => (
            <section key={r.round} aria-label={`${r.round}라운드`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="fp-sec"><h2 className="fp-num" style={{ letterSpacing: '.12em' }}>ROUND {r.round}</h2><small>{r.matches.length}경기</small></div>
              {r.matches.map((m) => <MatchCard key={m.id} m={m} players={map} meId={my.playerId} />)}
            </section>
          ))}
        </>
      )}
    </>
  );
}
