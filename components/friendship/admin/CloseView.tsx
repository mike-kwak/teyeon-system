'use client';

// /admin/friendship/[slug]/close — 결과 확정 · 운영 종료(D4 AClose · ACloseReady · ACloseFinished).
//
//   서버 계약(F1.1 update_event status):
//     live → finished      행사 admin 이상 · 대기 · 진행 경기 0(취소 경기는 제외)
//     finished → live      행사 admin 이상 · (F1 트리거) 대기 경기 ≥1 · 규칙 설정 · 활성 코트
//     finished → archived  CEO/ADMIN 만 · archived → finished 도 CEO/ADMIN 만
//   ⚠ 종료 뒤에도 정정은 행사 관리자가 할 수 있다(amend: draw · live · finished). archived 는 정정 불가.
//   F1.2(서버 적용 시): 종료 취소는 대기 경기 0 이어도 허용 · 종료 행사에서 직접 복원은 금지 → '종료 취소 → 진행 → 추가 · 복원'.
//   F1.1(서버 미적용 · 목록 RPC 없음으로 판별): 기존 흐름 유지 — 종료 취소에 대기 경기 1개 이상 필요 → 취소 경기 복원 후 종료 취소.
//   서버 계약 판별(detectFriendshipServerContract)이 끝나기 전 · 알 수 없으면 F1.1 규칙으로 보수적으로 동작한다. 화면이 우회하지 않는다.

import React from 'react';
import Link from 'next/link';
import type { AdminEventPayload, FriendshipEventStatus } from '@/lib/friendship/types';
import { detectFriendshipServerContract, setFriendshipMatchCancelled, updateFriendshipEvent, type FriendshipServerContract } from '@/lib/friendship/adminService';
import { closeState, matchDrift, operateCaps } from '@/lib/friendship/operateModel';
import { FRIENDSHIP_STATUS_LABEL } from '@/lib/friendship/eventRules';
import { useConsole, useConsoleWrite } from './ConsoleContext';
import { NoticeBar } from './FaShell';
import { Alert, ConfirmModal, PlayerToken, Tag } from './ui';
import { GroupChip, matchLabel, OpStyleTag, playerIndex, teamText } from './OperateKit';

type Ask = { to: FriendshipEventStatus } | { restore: string } | null;

export default function CloseView() {
  const { payload, slug } = useConsole();
  if (!payload) return null;
  return <CloseBody payload={payload} slug={slug} />;
}

function CloseBody({ payload, slug }: { payload: AdminEventPayload; slug: string }) {
  const e = payload.event;
  const caps = operateCaps(payload);
  // 서버 계약(F1.2 적용 여부) — 종료 취소 조건 · 종료 행사 복원 허용 여부가 달라진다.
  const [contract, setContract] = React.useState<FriendshipServerContract>('unknown');
  React.useEffect(() => {
    let alive = true;
    void detectFriendshipServerContract().then((c) => { if (alive) setContract(c); });
    return () => { alive = false; };
  }, []);
  const f12 = contract === 'f12';
  const cs = closeState(payload, { reopenWithoutWaiting: f12 });
  const idx = React.useMemo(() => playerIndex(payload), [payload]);
  const w = useConsoleWrite();
  const [ask, setAsk] = React.useState<Ask>(null);
  // 확인 창을 연 시점의 행사 version(그사이 다른 운영자가 바꾸면 서버가 stale 로 거부 → 최신 상태 재조회)
  const [askVersion, setAskVersion] = React.useState<number | null>(null);
  const base = `/admin/friendship/${encodeURIComponent(slug)}`;
  const total = cs.complete + cs.waiting + cs.playing;
  const pct = total ? Math.round((cs.complete / total) * 100) : 0;

  const open = (a: Ask) => { setAsk(a); setAskVersion(e.version); };

  const transition = async (to: FriendshipEventStatus) => {
    await w.run(() => updateFriendshipEvent({ eventId: e.id, patch: { status: to }, expectedVersion: askVersion ?? e.version }), {
      success: to === 'live' && e.status === 'finished'
        ? `행사 상태를 ‘${FRIENDSHIP_STATUS_LABEL[to]}’(으)로 바꿨습니다. 운영을 다시 진행합니다 — 경기 운영에서 대기 경기를 추가하거나 취소 경기를 복원해 주세요(완료 경기 · 점수는 그대로).`
        : `행사 상태를 ‘${FRIENDSHIP_STATUS_LABEL[to]}’(으)로 바꿨습니다. 서버에서 다시 읽어 확인했습니다.`,
    });
    setAsk(null);
  };
  const restore = async (matchId: string) => {
    const m = payload.matches.find((x) => x.id === matchId);
    if (!m) { setAsk(null); return; }
    await w.run(() => setFriendshipMatchCancelled({ matchId, cancel: false, expectedVersion: m.version }), {
      success: `${matchLabel(m)} 경기를 대기로 복원했습니다.`,
    });
    setAsk(null);
  };

  const cancelledList = payload.matches.filter((m) => m.status === 'cancelled');
  const rank = payload.ranking_all.slice(0, 5);

  return (
    <>
      <OpStyleTag />
      <section className="fa-card fa-stack" aria-label="경기 완료 현황">
        <div className="fa-between"><h2 className="fa-ct">경기 완료</h2><Tag tone={e.status === 'live' ? 'live' : 'navy'}>{FRIENDSHIP_STATUS_LABEL[e.status]}</Tag></div>
        <div className="op-sum">
          <div><b>{cs.complete}<small style={{ fontSize: 16, color: 'var(--fa-text-3)' }}> / {total}</small></b><span>완료</span></div>
          <div><b style={{ color: cs.waiting + cs.playing ? 'var(--fa-warn)' : 'var(--fa-ok)' }}>{cs.waiting + cs.playing}</b><span>미완료(대기 {cs.waiting} · 진행 {cs.playing})</span></div>
        </div>
        <div className="op-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="완료율"><i style={{ width: `${pct}%` }} /></div>
        <span className="fa-hint">취소 {cs.cancelled} · 동점 {cs.ties}</span>
        {cs.open.length > 0 && (
          <div>
            <span className="fa-lab">미완료 경기 {cs.open.length}건</span>
            {cs.open.map((m) => (
              <div key={m.id} className="op-mini">
                <span className="op-meta">{matchLabel(m)}</span>
                <span className="fa-hint" style={{ overflowWrap: 'anywhere' }}>{teamText(m, idx)}</span>
                <Tag tone={m.status === 'playing' ? 'live' : 'mute'}>{m.status === 'playing' ? `진행 · 코트 ${m.court_no}` : '대기'}</Tag>
              </div>
            ))}
            {e.status === 'live' && <Link href={`${base}/operate`} className="fa-btn fa-btn--s fa-btn--block" style={{ marginTop: 8 }}>경기 운영으로 — 남은 경기 진행 · 취소</Link>}
          </div>
        )}
      </section>

      <section className="fa-card fa-stack" aria-label="개인 순위 미리보기">
        <div className="fa-between"><h2 className="fa-ct">개인 순위 미리보기</h2><span className="fa-hint">서버 순위 그대로</span></div>
        {rank.length === 0 ? <p className="fa-muted" style={{ margin: 0 }}>완료 경기가 없습니다.</p> : rank.map((r) => (
          <div key={r.player_id} className="op-rk">
            <b>{r.rank}</b><PlayerToken name={r.display_name} clubCode={r.club_code} stars={r.star_level} size={15} />
            <span>{r.wins}승 {r.losses}패</span><span className="fa-mono">{r.diff > 0 ? `+${r.diff}` : r.diff}</span>
          </div>
        ))}
      </section>

      <section className="fa-card fa-stack" aria-label="클럽 스코어 미리보기">
        <div className="fa-between"><h2 className="fa-ct">클럽 스코어 미리보기</h2><Tag tone="mute">{e.club_score_public ? '공개 중' : '공개 안 함 · 관리자만'}</Tag></div>
        {e.club_score_rule === null ? <p className="fa-muted" style={{ margin: 0 }}>계산 규칙이 정해지지 않았습니다(행사 설정).</p> : payload.club_scores.length === 0
          ? <p className="fa-muted" style={{ margin: 0 }}>집계할 경기가 없습니다.</p>
          : (
            <div className="op-sum">
              {payload.club_scores.map((s) => (
                <div key={s.club_code}><b>{s.games}</b><span>{s.club_name} · {s.matches}경기 집계</span></div>
              ))}
            </div>
          )}
      </section>

      <NoticeBar notice={w.notice} onVerify={() => { void w.verify(); }} onClose={() => w.setNotice(null)} />

      <section className="fa-card fa-stack" aria-label="운영 종료">
        <h2 className="fa-ct">상태 변경</h2>
        <p className="fa-hint" style={{ margin: 0 }}>교류전 기록은 KDK 공식 Archive · Ranking · Finance 에 반영되지 않습니다.</p>
        {e.status === 'live' && (
          <>
            <button type="button" className="fa-btn fa-btn--p fa-btn--big" disabled={!caps.finish || !cs.canFinish || w.busy} onClick={() => open({ to: 'finished' })}>
              {cs.canFinish ? '운영 종료 · 결과 공개' : `운영 종료 · 미완료 ${cs.waiting + cs.playing}건`}
            </button>
            {!cs.canFinish && <p className="fa-hint" style={{ margin: 0 }}>대기 · 진행 경기가 모두 끝나거나 취소되어야 종료할 수 있습니다(서버 규칙).</p>}
          </>
        )}
        {e.status === 'finished' && (
          <>
            <Alert tone="info">운영이 종료되었습니다. 결과 정정은 행사 관리자가 계속 할 수 있습니다(경기 운영 → 최근 완료 → 정정 · 사유 필수).</Alert>
            <button type="button" className="fa-btn fa-btn--s fa-btn--block" disabled={!caps.reopen || !cs.canReopen || w.busy} onClick={() => open({ to: 'live' })}>종료 취소 · 다시 진행</button>
            {cs.reopenBlock && <p className="fa-hint" style={{ margin: 0 }}>{cs.reopenBlock}</p>}
            {f12 && <p className="fa-hint" style={{ margin: 0 }}>대기 경기가 없어도 종료를 취소할 수 있습니다. 진행으로 돌아간 뒤 경기 운영에서 대기 경기 추가 · 취소 경기 복원을 합니다(종료 상태에서 바로 복원은 서버가 막습니다).</p>}
            {!f12 && cancelledList.length > 0 && !cs.canReopen && caps.cancel && (
              <div>
                {cancelledList.map((m) => (
                  <div key={m.id} className="op-mini">
                    <span className="op-meta">{matchLabel(m)} <GroupChip g={m.group_label} /></span>
                    <span className="fa-hint" style={{ overflowWrap: 'anywhere' }}>{teamText(m, idx)}</span>
                    <button type="button" className="fa-btn fa-btn--s fa-btn--sm" disabled={w.busy} onClick={() => open({ restore: m.id })}>복원</button>
                  </div>
                ))}
              </div>
            )}
            {caps.archive ? (
              <button type="button" className="fa-btn fa-btn--x fa-btn--block" disabled={w.busy} onClick={() => open({ to: 'archived' })}>공식 기록으로 보존 (archived)</button>
            ) : <p className="fa-hint" style={{ margin: 0 }}>보존(archived)은 전체 관리자(CEO · ADMIN)만 할 수 있습니다.</p>}
          </>
        )}
        {e.status === 'archived' && (
          <>
            <Alert tone="info">보존된 행사입니다. 정정 · 경기 조작이 잠깁니다.</Alert>
            {caps.unarchive
              ? <button type="button" className="fa-btn fa-btn--s fa-btn--block" disabled={w.busy} onClick={() => open({ to: 'finished' })}>보존 해제(종료 상태로)</button>
              : <p className="fa-hint" style={{ margin: 0 }}>보존 해제는 전체 관리자(CEO · ADMIN)만 할 수 있습니다.</p>}
          </>
        )}
        {(e.status === 'finished' || e.status === 'archived') && (
          // F7 — 공식 결과 공유는 공개 결과 화면에서(참가자와 같은 이미지 · 링크). 관리자 화면에서 따로 만들지 않는다.
          <a className="fa-btn fa-btn--p fa-btn--block" data-close-result-share href={`/tournaments/friendship/${encodeURIComponent(e.slug)}/results?tab=final`} target="_blank" rel="noopener noreferrer">공식 결과 · 결과 이미지 공유 열기</a>
        )}
        {e.status !== 'live' && e.status !== 'finished' && e.status !== 'archived' && (
          <p className="fa-muted" style={{ margin: 0 }}>행사가 아직 진행 전입니다({FRIENDSHIP_STATUS_LABEL[e.status]}). 진행 전환은 대시보드에서 합니다.</p>
        )}
      </section>

      {ask && 'to' in ask && (
        <ConfirmModal
          title={ask.to === 'finished' ? (e.status === 'archived' ? '보존을 해제할까요?' : '운영을 종료할까요?') : ask.to === 'live' ? '종료를 취소하고 다시 진행할까요?' : '공식 기록으로 보존할까요?'}
          confirmLabel={ask.to === 'finished' ? (e.status === 'archived' ? '보존 해제' : '종료하고 결과 공개') : ask.to === 'live' ? '다시 진행' : '보존'}
          danger={ask.to === 'archived'} typeWord={ask.to === 'archived' ? '보존' : undefined} busy={w.busy}
          rows={[['완료', `${cs.complete}경기`], ['취소', `${cs.cancelled}경기`], ['미완료', `${cs.waiting + cs.playing}경기`]]}
          onConfirm={() => { void transition(ask.to); }} onCancel={() => setAsk(null)}>
          <p className="fa-muted" style={{ margin: 0 }}>
            {ask.to === 'finished' && e.status === 'live' ? '경기 시작 · 결과 입력이 잠기고 참가자 화면 · 전광판이 FINAL 결과로 바뀝니다. 결과 정정은 행사 관리자가 계속 할 수 있습니다(사유 필수). 클럽 스코어는 공개 설정이 꺼져 있으면 계속 숨겨집니다.'
              : ask.to === 'live' ? '참가자 화면이 다시 진행 상태가 되고 경기 시작 · 결과 입력이 열립니다.'
                : ask.to === 'archived' ? '보존 후에는 정정할 수 없습니다. 되돌리기는 전체 관리자만 할 수 있습니다.'
                  : '종료 상태로 되돌립니다(정정 가능).'}
          </p>
        </ConfirmModal>
      )}
      {ask && 'restore' in ask && (() => {
        const m = payload.matches.find((x) => x.id === ask.restore);
        if (!m) return null;
        const drift = matchDrift(m, payload.matches);
        return (
          <ConfirmModal title="취소 경기를 대기로 복원할까요?" confirmLabel="대기로 복원" busy={w.busy}
            rows={[['경기', matchLabel(m)], ['선수', teamText(m, idx)]]} onConfirm={() => { void restore(m.id); }} onCancel={() => setAsk(null)}>
            <p className="fa-muted" style={{ margin: 0 }}>종료 상태에서 복원하면 ‘종료’인데 대기 경기가 있는 중간 상태가 됩니다. 복원 뒤 바로 ‘종료 취소 · 다시 진행’을 눌러 주세요.</p>
            {drift !== 'same' && <Alert tone="warn">이 경기가 방금 바뀌었습니다. 최신 상태를 확인해 주세요.</Alert>}
          </ConfirmModal>
        );
      })()}
    </>
  );
}
