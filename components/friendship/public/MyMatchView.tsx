'use client';

// /tournaments/friendship/[slug]/my — MY MATCH(조회는 로그인 없이 · 결과 입력은 TEYEON 로그인 회원 본인 경기만 — F24).
//   선수 선택: 이름 검색 · 클럽 표시 · 동명이인 안내 · 선택은 이 기기에 행사별로 기억(useMyPlayer) · ?p=<선수 id> 로도 열림.
//   NOW PLAYING: 서버 상태 playing 인 내 경기(실제 코트 번호 · 경과는 started_at 이 있을 때만).
//   UP NEXT   : 대진 순서상 첫 대기 경기. 코트가 정해지기 전이므로 '코트 배정 전'(예상 시각 · 코트 추정 없음).
//   MY STATS  : 서버 순위 행 그대로(승 · 패 · 득실 · 순위 · 그룹 순위). 독립 계산 없음.
//   실시간 갱신으로 payload 가 바뀌어도 선택 선수 · 스크롤은 그대로(이 화면은 다시 마운트되지 않는다).

import React from 'react';
import Link from 'next/link';
import type { PublicEventPayload, PublicMatch } from '@/lib/friendship/types';
import {
  duplicateNameIds, elapsedMinutes, myMatchView, playerMap, resolveStoredPlayer, searchPlayers, sideOf,
} from '@/lib/friendship/publicModel';
import { basePath, PageTitle, Empty, GroupChip, MatchCard, orderedClubs, PlayerName } from './PublicKit';
import { useMyPlayer } from './useMyPlayer';
import { MemberPanel, PassPanel, playingMatchOf, ResultSheet, useMemberAuth, useParticipantPass, type ResultAuth } from './ParticipantResult';

function useNow(ms: number) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export default function MyMatchView({ p, slug }: { p: PublicEventPayload; slug: string }) {
  const my = useMyPlayer(p);
  const [picking, setPicking] = React.useState(false);
  const [q, setQ] = React.useState('');
  const now = useNow(30_000);
  const map = playerMap(p);
  const base = basePath(slug);
  // F11 개인 입력 링크(#pass=…) — 확인되면 그 선수를 MY PLAYER 로 맞춰 준다(조회 편의). 권한 판정은 서버.
  const pass = useParticipantPass(p, (id) => my.select(id));
  // F24 TEYEON 회원 로그인 — 서버가 계정 ↔ 참가 선수 연결을 확인하면 진입 때 본인을 MY PLAYER 로 자동 선택(이후 변경은 조회 전용).
  const member = useMemberAuth(p, (id) => my.select(id));
  // 시트는 '연 시점의 경기' 스냅숏으로 유지 — 저장 직후 재조회로 경기가 complete 가 돼도 완료 안내가 사라지지 않게(닫기는 사용자가)
  const [sheet, setSheet] = React.useState<PublicMatch | null>(null);

  // ?p=<선수 id> 공유 링크 — 공개 명단에 있는 id 만 받아 기억한다.
  const playersRef = React.useRef(p.players);
  playersRef.current = p.players;
  React.useEffect(() => {
    try {
      const id = new URLSearchParams(window.location.search).get('p');
      const ok = resolveStoredPlayer(id, playersRef.current);
      if (ok) my.select(ok);
      // F18.3 — 한 번 기억한 뒤 주소에서 ?p= 를 지운다(새로고침 때 다시 적용돼 '변경 · 해제'가 되돌아가지 않게).
      if (id !== null) {
        const u = new URL(window.location.href);
        u.searchParams.delete('p');
        window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
      }
    } catch { /* noop */ }
    // 최초 1회만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!my.loaded) return <div className="fp-skel" aria-label="불러오는 중" />;

  const view = my.playerId ? myMatchView(p, my.playerId) : null;
  const changing = picking && !!view;   // F18.3 — 이미 선택한 선수가 있는 상태에서 '선수 변경'
  if (!view || picking) {
    const dup = duplicateNameIds(p.players);
    const list = searchPlayers(p.players, q);
    const clubs = orderedClubs(p.clubs);
    return (
      <>
        <PageTitle eyebrow="MY MATCH" title={changing ? '선수 변경' : '내 이름을 선택하세요'} />
        {changing && view && (
          <div className="fp-card" data-my-changing style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px 10px 14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
              <small style={{ color: 'var(--fm-text-4)', fontWeight: 800, fontSize: 12 }}>현재</small>
              <PlayerName id={view.player.id} players={map} /><GroupChip g={view.player.group} />
            </span>
            <button type="button" className="fp-btn fp-btn--sm" style={{ minHeight: 44, flex: 'none' }} onClick={() => { setPicking(false); setQ(''); }} data-my-cancel>취소</button>
          </div>
        )}
        <MemberPanel member={member} selectedId={my.playerId} />
        <PassPanel pass={pass} selectedId={my.playerId} />
        <p className="fp-muted">참가 명단에서 선택합니다 · 조회 전용 · 선택은 이 기기에만 기억됩니다.</p>
        {my.stale && !picking && <p className="fp-alert">이 기기에 기억된 선수가 지금 명단에 없습니다. 다시 선택해 주세요.</p>}
        {p.players.length === 0 ? (
          <Empty title="선수 명단을 준비하고 있습니다">명단이 공개되면 이름을 선택할 수 있습니다.</Empty>
        ) : (
          <>
            <input className="fp-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색" aria-label="내 이름 검색" autoFocus={picking} enterKeyHint="search" />
            {list.length === 0 ? (
              <Empty title={`‘${q}’ 이름이 명단에 없습니다`}>등록된 이름과 다를 수 있습니다. 현장 운영진에게 문의해 주세요.</Empty>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} aria-label="선수 목록">
                {list.map((x) => {
                  const club = clubs.find((c) => c.code === x.club);
                  const cnt = p.matches.filter((m) => m.team1.includes(x.id) || m.team2.includes(x.id)).length;
                  return (
                    <button key={x.id} type="button" className="fp-li" onClick={() => { my.select(x.id); setPicking(false); setQ(''); }}>
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <PlayerName id={x.id} players={map} />
                        {dup.has(x.id) && <span className="fp-muted" style={{ fontSize: 12 }}>동명이인 · {club?.name ?? x.club} 소속을 확인하세요</span>}
                      </span>
                      <span className="fp-li-side"><GroupChip g={x.group} />{cnt}경기</span>
                    </button>
                  );
                })}
              </div>
            )}
            {changing && <button type="button" className="fp-btn fp-btn--block" onClick={() => { setPicking(false); setQ(''); }}>취소</button>}
          </>
        )}
      </>
    );
  }

  const me = view.player;
  const nowM = view.now;
  const el = nowM ? elapsedMinutes(nowM.started_at, now) : null;
  // 서버 순위에는 아직 경기를 치르지 않은 선수도 들어 있다 → 완료 경기가 있을 때만 순위를 보여 준다(서버 값 그대로).
  const ra = view.rankAll && view.rankAll.games > 0 ? view.rankAll : null;
  const rg = ra && view.rankGroup && view.rankGroup.games > 0 ? view.rankGroup : null;
  const roleLine = (m: NonNullable<typeof nowM>) => {
    const s = sideOf(m, me.id)!;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="fp-team"><div className="fp-team-p" style={{ alignItems: 'center' }}><span className="fp-role">우리</span><PlayerName id={me.id} players={map} me /><PlayerName id={s.partner} players={map} /></div></div>
        <div className="fp-team"><div className="fp-team-p" style={{ alignItems: 'center' }}><span className="fp-role">상대</span>{s.opponents.map((o) => <PlayerName key={o} id={o} players={map} />)}</div></div>
      </div>
    );
  };
  // 입력 권한: 회원 로그인(F24)이 있으면 우선, 없으면 기존 개인 링크. 화면에서 고른 선수(me)는 권한이 아니다.
  const auth: ResultAuth | null = member.state.kind === 'member'
    ? { kind: 'member', who: member.state.who }
    : pass.state.kind === 'valid' ? { kind: 'pass', token: pass.state.token, who: pass.state.who } : null;
  const passMatch = auth ? playingMatchOf(p, auth.who.player_id) : null;
  // 버튼은 '입력 권한 선수의 진행 중(playing) 경기'에만 보인다 → 시트는 진행 중 경기로만 열린다(최종 판정은 서버)
  const resultButton = (m: PublicMatch) => (
    <button type="button" className="fp-btn fp-btn--primary fp-btn--block" data-result-open onClick={() => { if (m.status === 'playing') setSheet(m); }}>
      경기 결과 입력
    </button>
  );
  return (
    <>
      <PageTitle eyebrow="MY MATCH" title="내 경기" />
      <section className="fp-card" aria-label="내 선수" data-my-player style={{ padding: '12px 12px 12px 14px', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minWidth: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <small className="fp-num" style={{ letterSpacing: '.16em', color: 'var(--fm-text-4)', fontWeight: 800, fontSize: 11 }}>MY PLAYER</small>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
              <PlayerName id={me.id} players={map} size={19} /><GroupChip g={me.group} />
            </span>
          </div>
          <button type="button" data-my-clear aria-label="선수 선택 해제" title="선택 해제"
            onClick={() => { my.select(null); setPicking(false); setQ(''); }}
            style={{ width: 44, height: 44, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, border: '1px solid var(--fm-line-strong)', background: '#FFFFFF', color: 'var(--fm-text-3)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <button type="button" className="fp-btn fp-btn--block" data-my-change style={{ minHeight: 44, fontSize: 14, color: 'var(--fm-primary)' }}
          onClick={() => { setPicking(true); setQ(''); try { window.scrollTo({ top: 0 }); } catch { /* noop */ } }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" /></svg>
          선수 변경
        </button>
        <p className="fp-muted" style={{ fontSize: 12 }}>이 기기에만 기억 · 조회 전용(선수 선택은 결과 입력 권한이 아닙니다)</p>
      </section>
      <MemberPanel member={member} selectedId={me.id} />
      {member.state.kind !== 'member' && <PassPanel pass={pass} selectedId={me.id} />}
      {/* F24 — 입력 권한이 없는 기기(비로그인 · MINAMZ · 관람)에 정책 안내만(팝업 · 강제 로그인 없음). 대진 공개 ~ 진행 중에만. */}
      {!auth && member.state.kind === 'none' && (p.event.status === 'draw' || p.event.status === 'live') && (
        <p className="fp-muted" style={{ fontSize: 12 }} data-pass-hint="none">
          경기 결과는 TEYEON 참가자가 TEYEON 앱에 로그인해 입력합니다. MINAMZ끼리의 경기나 입력이 어려운 경우 운영진에게 요청해 주세요.
        </p>
      )}
      {nowM && (
        <section className="fp-now" aria-label="지금 경기 중">
          <div className="fp-sec"><h2 style={{ color: 'var(--fm-live)' }}>● NOW PLAYING · 지금 경기 중</h2>{el !== null && <small>경과 {el}분</small>}</div>
          <div className="fp-now-court"><small>COURT</small><b>{nowM.court ?? '—'}</b><span className="fp-muted">#{nowM.seq} · R{nowM.round}{nowM.group ? ` · ${nowM.group}조` : ''}</span></div>
          {roleLine(nowM)}
          {passMatch && passMatch.id === nowM.id && resultButton(nowM)}
        </section>
      )}
      {passMatch && (!nowM || passMatch.id !== nowM.id) && (
        <section className="fp-now" aria-label="입력 권한 선수의 진행 중 경기">
          <div className="fp-sec"><h2 style={{ color: 'var(--fm-live)' }}>● 내 결과 입력 대상 경기</h2><small>{passMatch.court !== null ? `${passMatch.court}번 코트` : ''}</small></div>
          <span className="fp-muted">#{passMatch.seq} · R{passMatch.round}{passMatch.group ? ` · ${passMatch.group}조` : ''} — 본인({map.get(auth!.who.player_id)?.name ?? auth!.who.name})이 출전 중인 경기입니다.</span>
          {resultButton(passMatch)}
        </section>
      )}
      {view.next && (
        <section className="fp-next" aria-label="다음 경기">
          <div className="fp-sec"><h2 style={{ color: 'var(--fm-primary)' }}>UP NEXT · 다음 경기</h2><small>코트 배정 전</small></div>
          <span className="fp-muted">#{view.next.seq} · R{view.next.round}{view.next.group ? ` · ${view.next.group}조` : ''} · 대기 중 — 배정되면 코트 번호가 표시됩니다.</span>
          {roleLine(view.next)}
        </section>
      )}
      {!nowM && !view.next && view.counts.total > 0 && (
        <p className="fp-alert fp-alert--info">남은 경기가 없습니다. 모든 경기를 마쳤습니다 — 결과는 아래 일정과 순위에서 볼 수 있습니다.</p>
      )}

      <section className="fp-card" aria-label="내 기록">
        <div className="fp-sec"><h2>MY STATS</h2><Link href={`${base}/results`} className="fp-muted" style={{ fontSize: 12, fontWeight: 800 }}>순위 보기 ›</Link></div>
        <div className="fp-kpi">
          <div><b>{view.counts.total}</b><span>배정 경기</span></div>
          <div><b>{view.counts.complete}</b><span>완료</span></div>
          <div><b style={{ color: ra ? 'var(--fm-gold)' : undefined }}>{ra ? ra.rank : '—'}</b><span>전체 순위</span></div>
        </div>
        {ra ? (
          <p className="fp-muted" style={{ color: 'var(--fm-text-2)' }}>
            <b className="fp-num" style={{ fontSize: 17 }}>{ra.wins}</b>승 <b className="fp-num" style={{ fontSize: 17 }}>{ra.losses}</b>패 · 득실 <b className="fp-num" style={{ fontSize: 17 }}>{ra.diff > 0 ? `+${ra.diff}` : ra.diff}</b>
            {' '}({ra.points_for}:{ra.points_against}){rg ? ` · ${me.group}조 ${rg.rank}위` : ''}
          </p>
        ) : <p className="fp-muted">첫 경기 결과가 확정되면 승패 · 순위가 표시됩니다(서버 공식 집계).</p>}
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="내 전체 일정">
        <div className="fp-sec"><h2>MY SCHEDULE</h2><small>전체 {view.counts.total}경기 · 완료 {view.counts.complete} · 진행 {view.counts.playing} · 대기 {view.counts.waiting}</small></div>
        {view.schedule.length === 0 ? (
          <Empty title="배정된 경기가 없습니다">대진이 공개되면 내 경기가 여기에 표시됩니다.</Empty>
        ) : view.schedule.map((m) => (
          <MatchCard key={m.id} m={m} players={map} meId={me.id} tone={view.next && m.id === view.next.id ? 'next' : undefined} />
        ))}
      </section>
      {sheet && auth && (
        <ResultSheet p={p} auth={auth} match={sheet} onClose={() => setSheet(null)} />
      )}
    </>
  );
}
