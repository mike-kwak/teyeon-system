'use client';

// /tournaments/friendship/[slug]/live — 참가자 모바일용 실시간 코트(F6 전광판과 별개). 조회 전용 · 쓰기 기능 없음.
//   코트 = 서버의 활성 코트 실제 번호(개수 · 번호 하드코딩 없음 · 비연속 지원). 그룹 운영이면 전체 / 그룹 필터.
//   코트 상태: 진행(LIVE · 경과) / 종료 결과(다음 경기 시작 전까지) / 빈 코트.

import React from 'react';
import Link from 'next/link';
import type { PublicEventPayload } from '@/lib/friendship/types';
import {
  courtCards, elapsedMinutes, eventGroups, formatEventDate, isFinalStatus, matchCounts, playerMap, recentComplete, upNext, winnerTeam,
} from '@/lib/friendship/publicModel';
import { formatSeoulTime } from '@/lib/friendship/eventRules';
import { basePath, Empty, GroupChip, MatchCard, PlayerName, Seg } from './PublicKit';
import { ClubScoreCard } from './ClubScoreCard';
import { useMyPlayer } from './useMyPlayer';

function useNow(ms: number) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export default function LiveView({ p, slug }: { p: PublicEventPayload; slug: string }) {
  const groups = eventGroups(p).filter((g) => p.courts.some((k) => k.group_label === g));
  const [group, setGroup] = React.useState<string>('ALL');
  const now = useNow(30_000);
  const my = useMyPlayer(p);
  const map = playerMap(p);
  const st = p.event.status;
  const cards = courtCards(p, group);
  const queue = upNext(p.matches, group, 6);
  const recent = recentComplete(p.matches, group, 4);
  const mc = matchCounts(group === 'ALL' ? p.matches : p.matches.filter((m) => m.group === group));
  const nLive = cards.filter((c) => c.state === 'live').length;
  const nEmpty = cards.filter((c) => c.state !== 'live').length;
  const before = (st === 'roster' || st === 'draw') && mc.playing === 0 && mc.complete === 0;
  const date = formatEventDate(p.event.event_date);
  const time = formatSeoulTime(p.event.starts_at ?? null);
  return (
    <>
      <div><p className="fp-eyebrow">LIVE COURT</p><h1 className="fp-h1">실시간 코트</h1></div>
      {isFinalStatus(st) && (
        <p className="fp-alert fp-alert--info">경기가 모두 끝났습니다. <Link href={`${basePath(slug)}/results?tab=final`} style={{ textDecoration: 'underline' }}>최종 결과 보기</Link></p>
      )}
      {before && (
        <section className="fp-card fp-card--top" aria-label="경기 시작 전">
          <p className="fp-eyebrow">BEFORE FIRST SERVE</p>
          <h2 className="fp-h1" style={{ fontSize: 18 }}>경기 시작 전입니다</h2>
          <p className="fp-muted">{[date, time, p.event.venue].filter(Boolean).join(' · ') || '일정 안내 준비 중'}</p>
          <p className="fp-muted">운영진이 경기를 시작하면 코트 현황이 자동으로 바뀝니다.</p>
        </section>
      )}
      <ClubScoreCard p={p} />
      {groups.length > 0 && (
        <Seg label="그룹 필터" value={group} onChange={setGroup} options={[{ v: 'ALL', label: '전체' }, ...groups.map((g) => ({ v: g, label: `${g}조` }))]} />
      )}
      <div className="fp-kpi" aria-label="코트 현황">
        <div><b style={{ color: 'var(--fm-live)' }}>{nLive}</b><span>진행 중</span></div>
        <div><b>{nEmpty}</b><span>빈 코트 · 종료</span></div>
        <div><b>{mc.waiting}</b><span>대기 경기</span></div>
      </div>
      <div className="fp-stack" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="fp-muted" style={{ fontSize: 12 }}>완료 {mc.complete} / {mc.total}경기 · {mc.percent}%</span>
        <div className="fp-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={mc.percent} aria-label="진행률"><i style={{ width: `${mc.percent}%` }} /></div>
      </div>

      {cards.length === 0 ? (
        <Empty title="공개된 코트가 없습니다">코트가 정해지면 여기에 표시됩니다.</Empty>
      ) : (
        <div className="fp-courts">
          {cards.map((c) => {
            const m = c.match;
            const w = m ? winnerTeam(m) : null;
            const el = c.state === 'live' && m ? elapsedMinutes(m.started_at, now) : null;
            return (
              <article key={c.courtNo} className={`fp-court fp-court--${c.state}`} aria-label={`코트 ${c.courtNo}`}>
                <div className="fp-court-h">
                  <div className="fp-cno"><small>COURT</small><b>{c.courtNo}</b><GroupChip g={c.group} /></div>
                  {c.state === 'live' && <span className="fp-m-st fp-m-st--playing">● LIVE{el !== null ? ` · ${el}분` : ''}</span>}
                  {c.state === 'done' && <span className="fp-m-st fp-m-st--complete">경기 종료</span>}
                  {c.state === 'empty' && <span className="fp-m-st fp-m-st--waiting">{before ? '시작 전' : '빈 코트'}</span>}
                </div>
                {m && <span className="fp-muted" style={{ fontSize: 12 }}>R{m.round} · 경기 #{m.seq}{m.kind === 'club_battle' ? ' · 클럽 대항' : ''}</span>}
                {m && ([1, 2] as const).map((team) => (
                  <div key={team} className="fp-team">
                    <div className="fp-team-p">{(team === 1 ? m.team1 : m.team2).map((id) => <PlayerName key={id} id={id} players={map} me={id === my.playerId} />)}</div>
                    {c.state === 'done' && <span className={`fp-sc${w === team ? ' fp-sc--win' : ''}`}>{team === 1 ? m.score1 : m.score2}</span>}
                  </div>
                ))}
                {c.state === 'done' && <span className="fp-muted" style={{ fontSize: 12 }}>확정 점수 · 다음 경기 대기</span>}
                {c.state === 'empty' && <span className="fp-muted" style={{ fontSize: 12 }}>다음 경기 배정 대기</span>}
              </article>
            );
          })}
        </div>
      )}

      {queue.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="대기 순서">
          <div className="fp-sec"><h2>UP NEXT · 대기 순서</h2><small>코트 배정 전</small></div>
          {queue.map((m) => <MatchCard key={m.id} m={m} players={map} meId={my.playerId} />)}
        </section>
      )}
      {recent.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="최근 완료">
          <div className="fp-sec"><h2>최근 완료</h2><Link href={`${basePath(slug)}/draw`} className="fp-muted" style={{ fontSize: 12, fontWeight: 800 }}>전체 대진표 ›</Link></div>
          {recent.map((m) => <MatchCard key={m.id} m={m} players={map} meId={my.playerId} />)}
        </section>
      )}
    </>
  );
}
