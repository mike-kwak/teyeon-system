'use client';

// FRIENDSHIP 결과 입력 · 정정(D4 AScore · +/− 채택안).
//
//   · +/− 는 화면 안의 임시 값이다. 서버에는 '결과 저장(완료)' · '정정 확인' 때 한 번만 보낸다(누를 때마다 쓰지 않는다).
//   · 임시 값은 이 기기에 경기 version 단위로 보관(KDK kdk_score_buffer_ 패턴) — 화면이 꺼져도 남고, 복귀 · 재투입 뒤에는 되살아나지 않는다.
//   · 창을 연 시점의 경기 version 으로 저장한다(KDK scoreModalBaseRef 패턴). 그사이 다른 운영자가 바꾸면 저장을 막고 알린다(덮어쓰지 않음).
//   · 승리 점수 · 동점 규칙은 행사 설정 값 그대로(precheckScore = 서버와 같은 규칙 · 최종 판정은 서버).
//   · 정정은 행사 관리자(서버 amend_score = admin) · 사유 필수 · 기존 → 변경 비교 · 승패가 바뀌면 영향 안내.

import React from 'react';
import type { AdminEventPayload, AdminMatchRow } from '@/lib/friendship/types';
import { completeFriendshipMatch } from '@/lib/friendship/operateService';
import { amendFriendshipScore } from '@/lib/friendship/adminService';
import {
  amendFlipsWinner, bumpScore, matchDrift, parseScoreBuffer, scoreBufferKey, scorePreview, SCORE_MAX, SCORE_MIN,
} from '@/lib/friendship/operateModel';
import { Alert, PlayerToken, Sheet, Spinner } from './ui';
import { GroupChip, matchLabel, useOperateWrite, type PlayerIndex } from './OperateKit';
import { NoticeBar } from './FaShell';

const TIE_TEXT: Record<string, string> = { reject: '동점 불가', exclude: '동점 허용(순위 집계 제외)' };

function readBuffer(key: string) {
  try { return parseScoreBuffer(window.localStorage.getItem(key)); } catch { return null; }
}
function writeBuffer(key: string, v: { s1: number; s2: number } | null) {
  try {
    if (v) window.localStorage.setItem(key, JSON.stringify(v));
    else window.localStorage.removeItem(key);
  } catch { /* 저장소 차단 — 임시 보관만 빠진다 */ }
}

export function ScoreSheet({ base, mode, payload, idx, onClose, onDone }: {
  /** 창을 연 시점의 경기(version 기준). */
  base: AdminMatchRow;
  mode: 'complete' | 'amend';
  payload: AdminEventPayload;
  idx: PlayerIndex;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const key = scoreBufferKey(base.id, base.version, mode);
  const [s, setS] = React.useState<{ s1: number; s2: number }>(() => {
    const b = typeof window !== 'undefined' ? readBuffer(key) : null;
    if (b) return b;
    return mode === 'amend' ? { s1: base.score1 ?? 0, s2: base.score2 ?? 0 } : { s1: 0, s2: 0 };
  });
  const [reason, setReason] = React.useState('');
  const [confirming, setConfirming] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const w = useOperateWrite();
  const e = payload.event;
  const rules = { winScore: e.win_score, tiePolicy: e.tie_policy };
  const pv = scorePreview(s.s1, s.s2, rules);
  const drift = done || w.outcome === 'applied' ? 'same' : matchDrift(base, payload.matches);
  const unchanged = mode === 'amend' && s.s1 === base.score1 && s.s2 === base.score2;
  const reasonOk = reason.trim().length > 0;
  const locked = w.busy || done || drift !== 'same';
  const canSave = pv.canSave && !locked && !unchanged && (mode === 'complete' || reasonOk);
  const flips = mode === 'amend' && amendFlipsWinner(base.score1, base.score2, s.s1, s.s2);

  React.useEffect(() => {
    if (done) return;
    const initial = mode === 'amend' ? s.s1 === base.score1 && s.s2 === base.score2 : s.s1 === 0 && s.s2 === 0;
    writeBuffer(key, initial ? null : s);
  }, [s, key, mode, base.score1, base.score2, done]);

  const bump = (side: 1 | 2, d: number) => {
    if (locked) return;
    setConfirming(false);
    setS((cur) => (side === 1 ? { ...cur, s1: bumpScore(cur.s1, d) } : { ...cur, s2: bumpScore(cur.s2, d) }));
  };

  const finishOk = (msg: string) => {
    writeBuffer(key, null);
    setDone(true);
    onDone(msg);
  };

  const save = async () => {
    if (!canSave) return;
    if (mode === 'amend' && !confirming) { setConfirming(true); return; }
    const court = base.court_no;
    if (mode === 'complete') {
      await w.run({ kind: 'complete', matchId: base.id, baseVersion: base.version, s1: s.s1, s2: s.s2 },
        () => completeFriendshipMatch({ matchId: base.id, score1: s.s1, score2: s.s2, expectedVersion: base.version }),
        { onOk: () => finishOk(`${matchLabel(base)} 결과 ${s.s1} : ${s.s2} 저장 — 서버에서 다시 읽어 확인했습니다.${court ? ` 코트 ${court}이(가) 비었습니다.` : ''}`) });
    } else {
      await w.run({ kind: 'amend', matchId: base.id, baseVersion: base.version, s1: s.s1, s2: s.s2 },
        () => amendFriendshipScore({ matchId: base.id, score1: s.s1, score2: s.s2, reason: reason.trim(), expectedVersion: base.version }),
        { onOk: () => finishOk(`${matchLabel(base)} 결과를 ${base.score1} : ${base.score2} → ${s.s1} : ${s.s2} 로 정정했습니다.`) });
    }
    setConfirming(false);
  };

  const verify = async () => {
    const o = await w.verify();
    if (o === 'applied') finishOk(`${matchLabel(base)} ${mode === 'complete' ? '결과 저장' : '정정'} 반영을 확인했습니다(응답만 늦었음).`);
  };

  const team = (side: 1 | 2) => {
    const ids = side === 1 ? [base.t1p1, base.t1p2] : [base.t2p1, base.t2p2];
    const score = side === 1 ? s.s1 : s.s2;
    const win = pv.winner === side;
    return (
      <div className={`op-st${win ? ' op-st--win' : ''}`}>
        <div className="op-st-h"><span>{side === 1 ? '1팀' : '2팀'}</span>{win && <span style={{ color: 'var(--fa-ok)' }}>승리</span>}</div>
        <div className="op-team-p">
          {ids.map((id) => {
            const p = idx.get(id);
            return p ? <PlayerToken key={id} name={p.display_name} clubCode={p.clubCode} stars={p.star_level} size={17} /> : <span key={id} className="fa-muted">알 수 없는 선수</span>;
          })}
        </div>
        <div className="op-stepper">
          <button type="button" aria-label={`${side}팀 점수 1 빼기`} disabled={locked || score <= SCORE_MIN} onClick={() => bump(side, -1)}>−</button>
          <output aria-live="polite" aria-label={`${side}팀 점수`}>{score}</output>
          <button type="button" aria-label={`${side}팀 점수 1 더하기`} disabled={locked || score >= SCORE_MAX} onClick={() => bump(side, 1)}>+</button>
        </div>
      </div>
    );
  };

  return (
    <Sheet title={mode === 'complete' ? '결과 입력' : '결과 정정'} onClose={() => { if (!w.busy) onClose(); }} label={mode === 'complete' ? '결과 입력' : '결과 정정'}>
      <div className="op-score">
        <div className="fa-between">
          <div className="op-cno"><small>COURT</small><b>{base.court_no ?? '—'}</b></div>
          <span className="op-meta">{matchLabel(base)} <GroupChip g={base.group_label} />{base.kind === 'club_battle' ? ' · 클럽 대항' : ''}</span>
        </div>
        {mode === 'amend' && (
          <div className="op-cmp" aria-label="기존 결과와 변경 결과">
            <span style={{ color: 'var(--fa-text-3)' }}>기존 {base.score1} : {base.score2}</span><span aria-hidden="true">→</span><span>변경 {s.s1} : {s.s2}</span>
          </div>
        )}
        {team(1)}
        {team(2)}
        <p className="fa-hint" style={{ margin: 0 }}>
          행사 설정: 승리 점수 <b>{e.win_score ?? '미정'}</b> · {e.tie_policy ? TIE_TEXT[e.tie_policy] : '동점 처리 미정'} (최종 판정은 서버)
        </p>
        {pv.warn && <Alert tone="err">{pv.warn}</Alert>}
        {drift !== 'same' && (
          <Alert tone="warn" live>
            다른 운영진이 먼저 바꿨습니다. {drift === 'gone' ? '이 경기를 찾을 수 없습니다.' : '이 경기의 상태가 창을 연 뒤 바뀌었습니다.'} 내 입력은 저장되지 않았습니다 — 창을 닫고 최신 상태를 확인해 주세요.
          </Alert>
        )}
        {mode === 'amend' && (
          <>
            <label className="fa-fld"><span className="fa-lab">정정 사유 (필수)</span>
              <input className={`fa-inp${!reasonOk && confirming ? ' fa-inp--err' : ''}`} value={reason} maxLength={200} disabled={locked}
                placeholder="예: 점수 기록 착오 — 현장 양 팀 확인" onChange={(ev) => { setReason(ev.target.value); setConfirming(false); }} />
            </label>
            {flips && <Alert tone="warn"><b>승패가 바뀝니다.</b> 선수 4명의 승수 · 득실, 개인 · 그룹 순위가 다시 계산되고 클럽 스코어는 계산 규칙에 따라 바뀝니다. 공개 화면에 즉시 반영됩니다.</Alert>}
            {unchanged && <p className="fa-hint" style={{ margin: 0 }}>기존 결과와 같습니다. 바꿀 점수를 입력해 주세요.</p>}
          </>
        )}
        <NoticeBar notice={w.notice} onVerify={() => { void verify(); }} />
        {done ? (
          <button type="button" className="fa-btn fa-btn--s fa-btn--big" onClick={onClose}>운영 화면으로</button>
        ) : (
          <button type="button" className={`fa-btn ${mode === 'amend' ? 'fa-btn--d' : 'fa-btn--p'} fa-btn--big`} disabled={!canSave} onClick={() => { void save(); }}>
            {w.busy ? <><Spinner />저장 중… 다시 누르지 마세요</>
              : mode === 'complete' ? (pv.winner === 1 || pv.winner === 2 ? `${pv.winner}팀 승리 · ${s.s1} : ${s.s2} 결과 저장` : `${s.s1} : ${s.s2} 결과 저장`)
                : confirming ? `정정 확인 — ${s.s1} : ${s.s2} 로 바꿉니다` : '정정하기'}
          </button>
        )}
      </div>
    </Sheet>
  );
}
