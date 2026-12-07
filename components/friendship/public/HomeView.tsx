'use client';

// /tournaments/friendship/[slug] — 공개 HOME. 행사 상태(roster · draw · live · finished · archived)에 따라 안내 · CTA 가 바뀐다.
//   날짜 · 시각 · 장소 · 인원 · 코트 수는 모두 서버 데이터(하드코딩 없음). 클럽 점수는 서버가 공개로 준 경우에만 표시.

import React from 'react';
import Link from 'next/link';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { formatSeoulTime } from '@/lib/friendship/eventRules';
import {
  eventGroups, formatEventDate, homeCtas, isFinalStatus, matchCounts, playerCounts, playerMap, topThree, type HomeCta, type PublicStatus,
} from '@/lib/friendship/publicModel';
import { basePath, clubLogo, orderedClubs, PlayerName } from './PublicKit';
import { ClubScoreCard } from './ClubScoreCard';

import ShareLinks from './ShareLinks';
import SignatureIntro from './SignatureIntro';
import PoweredByTeyeon from './PoweredByTeyeon';
const CTA: Record<HomeCta, { path: string; label: string; sub: string }> = {
  players: { path: '/players', label: 'PLAYERS', sub: '선수 명단' },
  draw: { path: '/draw', label: 'DRAW', sub: '전체 대진표' },
  my: { path: '/my', label: 'MY MATCH', sub: '내 경기 찾기' },
  live: { path: '/live', label: 'LIVE COURT', sub: '실시간 코트' },
  ranking: { path: '/results', label: 'RANKING', sub: '전체 · 그룹 순위' },
  final: { path: '/results?tab=final', label: 'FINAL RESULTS', sub: '최종 결과' },
};

export default function HomeView({ p, slug }: { p: PublicEventPayload; slug: string }) {
  const e = p.event;
  const st = e.status as PublicStatus;
  const clubs = orderedClubs(p.clubs);
  const pc = playerCounts(p.players);
  const mc = matchCounts(p.matches);
  const groups = eventGroups(p);
  const date = formatEventDate(e.event_date);
  const time = formatSeoulTime(e.starts_at ?? null);
  const base = basePath(slug);
  const ctas = homeCtas(st, p.matches.length > 0);
  const players = playerMap(p);
  const top = isFinalStatus(st) ? topThree(p.ranking.all) : [];
  return (
    <>
      <SignatureIntro p={p} />
      <section className="fp-card fp-card--top" aria-label="행사">
        {clubs.length >= 2 && (
          <div className="fp-logos">
            {clubs.slice(0, 2).map((c, i) => (
              <React.Fragment key={c.code}>
                {i === 1 && <span aria-hidden="true">×</span>}
                {clubLogo(c) ? <img src={clubLogo(c)!} alt={c.name} /> : <b>{c.name}</b>}
              </React.Fragment>
            ))}
          </div>
        )}
        <p className="fp-eyebrow" style={{ textAlign: 'center' }}>{clubs.map((c) => c.short_name || c.code).join(' × ')}</p>
        <h1 className="fp-h1" style={{ textAlign: 'center' }}>{e.title}</h1>
        <p className="fp-slogan">TWO CLUBS. ONE COURT.</p>
      </section>

      <section className="fp-info" aria-label="행사 정보">
        <div><small>DATE · TIME</small><b>{date ?? '날짜 미정'}{time ? ` ${time}` : ''}</b></div>
        <div><small>VENUE · 장소</small><b>{e.venue || '장소 미정'}</b></div>
        <div>
          <small>PLAYERS · 참가</small>
          <b className="fp-num" style={{ fontSize: 22 }}>{pc.total}명</b>
          <span className="fp-muted" style={{ fontSize: 12 }}>
            {clubs.map((c) => `${c.short_name || c.code} ${pc.byClub[c.code] ?? 0}`).join(' · ')}
          </span>
        </div>
        <div>
          <small>COURTS · 코트</small>
          <b className="fp-num" style={{ fontSize: 22 }}>{p.courts.length}면</b>
          <span className="fp-muted" style={{ fontSize: 12 }}>{e.ops_mode === 'split' && groups.length ? `그룹별 운영 · ${groups.map((g) => `${g}조`).join(' · ')}` : '통합 운영'}</span>
        </div>
      </section>

      {st === 'roster' && <p className="fp-alert fp-alert--info">선수 명단이 공개되었습니다. 대진표는 준비 중입니다 — 공개되면 이 화면에서 바로 볼 수 있습니다.</p>}
      {st === 'draw' && (
        <p className="fp-alert fp-alert--info">
          {p.matches.length ? <>대진표가 공개되었습니다 · <b className="fp-num">{mc.total}</b>경기. 내 이름을 선택하면 내 경기만 모아 볼 수 있습니다.</> : '대진표를 준비하고 있습니다.'}
        </p>
      )}
      {st === 'live' && (
        <section className="fp-card" aria-label="경기 진행 현황">
          <div className="fp-sec"><h2><span style={{ color: 'var(--fm-live)' }}>●</span> 경기 진행 중</h2><small>완료 {mc.complete} / {mc.total}</small></div>
          <div className="fp-kpi">
            <div><b style={{ color: 'var(--fm-live)' }}>{mc.playing}</b><span>진행 중</span></div>
            <div><b>{mc.complete}</b><span>완료</span></div>
            <div><b>{mc.waiting}</b><span>대기</span></div>
          </div>
          <div className="fp-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={mc.percent} aria-label="전체 진행률"><i style={{ width: `${mc.percent}%` }} /></div>
        </section>
      )}
      {isFinalStatus(st) && (
        <section className="fp-card fp-card--top" aria-label="경기 종료">
          <div className="fp-sec"><h2>{st === 'archived' ? '기록 보관된 교류전' : '모든 경기가 끝났습니다'}</h2><small>완료 {mc.complete}경기</small></div>
          <p className="fp-muted">{clubs.map((c) => c.name).join(' · ')} 두 클럽 모두 수고 많으셨습니다. 함께해 주셔서 감사합니다.</p>
          {top.length > 0 && (
            <div className="fp-top">
              {top.slice(0, 3).map((r) => (
                <div key={r.player_id}><b>{r.rank}</b><PlayerName id={r.player_id} players={players} /><span className="fp-muted" style={{ fontSize: 12 }}>{r.wins}승 · 득실 {r.diff > 0 ? `+${r.diff}` : r.diff}</span></div>
              ))}
            </div>
          )}
        </section>
      )}

      <nav className="fp-ctas" aria-label="바로 가기">
        {ctas.map((k, i) => (
          <Link key={k} href={base + CTA[k].path} className={`fp-btn${i === 0 ? ' fp-btn--gold' : ''}`}>
            <span className="fp-num" style={{ letterSpacing: '.12em' }}>{CTA[k].label}</span>
            <small>{CTA[k].sub}</small>
          </Link>
        ))}
      </nav>

      <ClubScoreCard p={p} />
      {e.rules_text && (
        <section className="fp-card" aria-label="경기 방식">
          <div className="fp-sec"><h2>경기 방식 안내</h2></div>
          <p className="fp-muted" style={{ whiteSpace: 'pre-wrap', color: 'var(--fm-text-2)' }}>{e.rules_text}</p>
        </section>
      )}
      <ShareLinks p={p} slug={slug} kinds={e.status === 'finished' || e.status === 'archived' ? ['home', 'results'] : p.matches.length ? ['home', 'draw'] : ['home']} title="교류전 링크 공유" />
      <p className="fp-muted" style={{ textAlign: 'center', fontSize: 12 }}>공개 정보는 로그인 없이 볼 수 있습니다.</p>
      <PoweredByTeyeon />
    </>
  );
}
