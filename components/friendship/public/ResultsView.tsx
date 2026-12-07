'use client';

// /tournaments/friendship/[slug]/results — RANKING(순위) · FINAL RESULTS(최종 결과)를 한 경로의 탭으로.
//   ?tab=final 로 최종 결과 탭. 최종 결과는 종료(finished) · 보관(archived) 상태에서만 '공식'으로 보인다(그 전에는 집계 중 안내).
//   순위 = 서버 순위 그대로(승수 → 득실 → 이름). 그룹 탭은 서버가 그룹 순위를 준 경우만. 클라이언트 재정렬 · 재계산 없음.
//   클럽 점수 = 서버가 공개로 준 경우에만(ClubScoreCard). 숨김이면 그 영역 자체가 없다(TOP 3 가 그 자리를 채움).
//   ⚠ Archive · 기존 Ranking · Profile · Finance 반영 없음 — 교류전 데이터 조회 화면이다.

import React from 'react';
import Link from 'next/link';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { availableRankingScopes, selectPublicRanking } from '@/lib/friendship/ranking';
import { isFinalStatus, matchCounts, playerCounts, playerMap, topThree } from '@/lib/friendship/publicModel';
import { basePath, clubLogo, Empty, GroupChip, MatchCard, orderedClubs, PlayerName, Seg } from './PublicKit';
import { ClubScoreCard } from './ClubScoreCard';
import { useMyPlayer } from './useMyPlayer';

import ResultShare from './ResultShare';
import PoweredByTeyeon from './PoweredByTeyeon';
import ShareLinks from './ShareLinks';
type Tab = 'ranking' | 'final';

export default function ResultsView({ p, slug }: { p: PublicEventPayload; slug: string }) {
  const [tab, setTab] = React.useState<Tab>('ranking');
  React.useEffect(() => {
    try { if (new URLSearchParams(window.location.search).get('tab') === 'final') setTab('final'); } catch { /* noop */ }
  }, []);
  const changeTab = (t: Tab) => {
    setTab(t);
    try {
      const u = new URL(window.location.href);
      if (t === 'final') u.searchParams.set('tab', 'final'); else u.searchParams.delete('tab');
      window.history.replaceState(window.history.state, '', u.toString());
    } catch { /* noop */ }
  };
  return (
    <>
      <div><p className="fp-eyebrow">{tab === 'final' ? 'FINAL RESULTS' : 'RANKING'}</p><h1 className="fp-h1">{tab === 'final' ? '최종 결과' : '개인 순위'}</h1></div>
      <Seg label="결과 보기" value={tab} onChange={changeTab} options={[{ v: 'ranking', label: '순위' }, { v: 'final', label: '최종 결과' }]} />
      {tab === 'ranking' ? <RankingPanel p={p} /> : <FinalPanel p={p} slug={slug} />}
    </>
  );
}

function RankingPanel({ p }: { p: PublicEventPayload }) {
  const scopes = availableRankingScopes(p);
  const [scope, setScope] = React.useState<string>('ALL');
  const my = useMyPlayer(p);
  const map = playerMap(p);
  const sel = selectPublicRanking(p, scope);
  const rows = sel.status === 'ok' ? sel.rows : [];
  const meRow = my.playerId ? rows.find((r) => r.playerId === my.playerId) : undefined;
  return (
    <>
      <ClubScoreCard p={p} />
      {scopes.length > 1 && (
        <Seg label="순위 범위" value={scope} onChange={setScope} options={scopes.map((s) => ({ v: s, label: s === 'ALL' ? '통합 순위' : `${s}조` }))} />
      )}
      <p className="fp-muted">순위 기준: 승수 → 득실 → 이름 가나다순 · 서버 공식 집계</p>
      {meRow && (
        <a href={`#rk-${meRow.playerId}`} className="fp-alert fp-alert--info" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>MY · <PlayerName id={meRow.playerId} players={map} me /></span><b className="fp-num" style={{ fontSize: 18 }}>{meRow.rank}위</b>
        </a>
      )}
      {rows.length === 0 ? (
        <Empty title="첫 경기 결과가 확정되면 순위가 표시됩니다">경기가 진행되면 승수 · 득실에 따라 자동으로 갱신됩니다.</Empty>
      ) : (
        <section className="fp-card" style={{ padding: 0, gap: 0 }} aria-label="순위표">
          <div className="fp-rk" style={{ fontSize: 12, color: 'var(--fm-text-4)', fontWeight: 800 }}><span style={{ textAlign: 'center' }}>순위</span><span>선수</span><span>승 · 패 · 득실</span></div>
          {rows.map((r) => (
            <div key={r.playerId} id={`rk-${r.playerId}`} className={`fp-rk${r.playerId === my.playerId ? ' fp-rk--me' : ''}`}>
              <span className="fp-rk-n" style={{ color: r.rank <= 3 ? 'var(--fm-gold)' : undefined }}>{r.rank}</span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                {/* F8: 통합 순위에서는 이름 옆 중립 조 라벨(조별 탭에서는 생략) · 통합 운영(그룹 없음)이면 라벨 없음 */}
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' }}><PlayerName id={r.playerId} players={map} me={r.playerId === my.playerId} />{scope === 'ALL' && scopes.length > 1 && <GroupChip g={r.group} />}</span>
                <span className="fp-muted" style={{ fontSize: 12 }}>득 {r.pointsFor} · 실 {r.pointsAgainst}</span>
              </span>
              <span className="fp-rk-s"><span><b>{r.wins}</b>승</span><span><b>{r.losses}</b>패</span><span><b>{r.diff > 0 ? `+${r.diff}` : r.diff}</b></span></span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function FinalPanel({ p, slug }: { p: PublicEventPayload; slug: string }) {
  const map = playerMap(p);
  const st = p.event.status;
  const base = basePath(slug);
  if (!isFinalStatus(st)) {
    return (
      <Empty title="결과 집계 중입니다" action={<Link href={`${base}/live`} className="fp-btn fp-btn--sm">LIVE COURT 보기</Link>}>
        모든 경기가 끝나고 운영진이 종료하면 최종 결과가 공개됩니다. 지금은 ‘순위’ 탭에서 진행 중 순위를 볼 수 있습니다.
      </Empty>
    );
  }
  const clubs = orderedClubs(p.clubs);
  const top = topThree(p.ranking.all);
  const groups = Object.keys(p.ranking.groups).sort();
  const mc = matchCounts(p.matches);
  const pc = playerCounts(p.players);
  const results = p.matches.filter((m) => m.status === 'complete'); // 서버 순서(라운드 · 경기 번호) 그대로
  return (
    <>
      <section className="fp-card fp-card--top" aria-label="최종">
        <div className="fp-logos">
          {clubs.slice(0, 2).map((c, i) => (
            <React.Fragment key={c.code}>{i === 1 && <span aria-hidden="true">×</span>}{clubLogo(c) ? <img src={clubLogo(c)!} alt={c.name} /> : <b>{c.name}</b>}</React.Fragment>
          ))}
        </div>
        <p className="fp-eyebrow" style={{ textAlign: 'center' }}>{st === 'archived' ? 'ARCHIVED · 기록 보관' : 'FINAL'}</p>
        <h2 className="fp-h1" style={{ textAlign: 'center', fontSize: 20 }}>{p.event.title}</h2>
        <p className="fp-muted" style={{ textAlign: 'center' }}>{clubs.map((c) => c.name).join(' · ')} 모두 고생하셨습니다. 함께해 주셔서 감사합니다.</p>
        <div className="fp-kpi">
          <div><b>{pc.total}</b><span>참가 선수</span></div>
          <div><b>{mc.complete}</b><span>완료 경기</span></div>
          <div><b>{p.courts.length}</b><span>코트</span></div>
        </div>
      </section>
      <ClubScoreCard p={p} title="FINAL CLUB SCORE" />
      <section className="fp-card" aria-label="TOP 3">
        <div className="fp-sec"><h2 className="fp-num" style={{ letterSpacing: '.14em', color: 'var(--fm-gold)' }}>TOP 3</h2><small>전체 순위</small></div>
        {top.length === 0 ? <p className="fp-muted">완료된 경기가 없어 순위가 없습니다.</p> : (
          <div className="fp-top">
            {top.slice(0, 3).map((r) => (
              <div key={r.player_id}><b>{r.rank}</b><PlayerName id={r.player_id} players={map} /><span className="fp-muted" style={{ fontSize: 12 }}>{r.wins}승 {r.losses}패 · {r.diff > 0 ? `+${r.diff}` : r.diff}</span></div>
            ))}
          </div>
        )}
        {top.length > 3 && <p className="fp-muted" style={{ fontSize: 12 }}>동순위가 있어 3위 이내 {top.length}명입니다(서버 순위 그대로).</p>}
      </section>
      {groups.map((g) => {
        const gt = topThree(p.ranking.groups[g] ?? []);
        if (!gt.length) return null;
        return (
          <section key={g} className="fp-card" aria-label={`${g}조 TOP 3`}>
            <div className="fp-sec"><h2>{g}조 TOP 3</h2></div>
            {gt.map((r) => (
              <div key={r.player_id} className="fp-rk"><span className="fp-rk-n" style={{ color: 'var(--fm-gold)' }}>{r.rank}</span><PlayerName id={r.player_id} players={map} /><span className="fp-rk-s"><span><b>{r.wins}</b>승</span><span><b>{r.diff > 0 ? `+${r.diff}` : r.diff}</b></span></span></div>
            ))}
          </section>
        );
      })}
      <ResultShare p={p} />
      <ShareLinks p={p} slug={slug} kinds={['results', 'home']} title="공식 결과 링크 공유" />
      <div className="fp-ctas">
        <Link href={`${base}/my`} className="fp-btn fp-btn--gold"><span>MY MATCH</span><small>내 경기 결과</small></Link>
        <Link href={`${base}/draw`} className="fp-btn"><span>DRAW</span><small>전체 대진표</small></Link>
      </div>
      <details className="fp-card">
        <summary style={{ cursor: 'pointer', fontWeight: 900, minHeight: 32 }}>전체 경기 결과 {results.length}경기</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          {results.map((m) => <MatchCard key={m.id} m={m} players={map} />)}
        </div>
      </details>
      <PoweredByTeyeon />
    </>
  );
}
