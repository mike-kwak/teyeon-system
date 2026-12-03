'use client';

// FRIENDSHIP 당일 대진 변경 — 대기 경기 1건 추가 · 수정 · 취소(F1.1 friendship_save_waiting_match · set_match_cancelled).
//   · 행사 관리자 이상(서버 판정). 진행 · 완료 · 취소 경기는 수정할 수 없다(서버 not_waiting).
//   · 자동 대진 · 자동 선수 생성 · 순서 변경 없음. 운영자가 고른 값만 보낸다.
//   · 저장 전 checkWaitingDraft(서버와 같은 규칙)로 미리 막고, 서버 거부 문구는 그대로 보여 준다.
//   · 수정은 창을 연 시점의 경기 version 으로 보낸다(stale → 내 입력 보존 + 최신 상태 재조회).

import React from 'react';
import type { AdminEventPayload, AdminMatchRow } from '@/lib/friendship/types';
import { saveFriendshipWaitingMatch, setFriendshipMatchCancelled } from '@/lib/friendship/adminService';
import {
  checkWaitingDraft, draftFromMatch, matchDrift, newWaitingDefaults, WAITING_ISSUE_TEXT, type WaitingDraft,
} from '@/lib/friendship/operateModel';
import { Alert, ConfirmModal, Sheet, Spinner, starText } from './ui';
import { matchLabel, teamText, useOperateWrite, type PlayerIndex } from './OperateKit';
import { NoticeBar } from './FaShell';

const SLOT_LABEL = ['1팀 선수 1', '1팀 선수 2', '2팀 선수 1', '2팀 선수 2'];

export function WaitingMatchSheet({ base, payload, idx, defaultGroup, canCancel, onClose, onDone }: {
  /** 수정할 대기 경기(없으면 새 경기). 창을 연 시점의 값. */
  base: AdminMatchRow | null;
  payload: AdminEventPayload;
  idx: PlayerIndex;
  defaultGroup: string | null;
  canCancel: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [d, setD] = React.useState<WaitingDraft>(() => (base ? draftFromMatch(base) : newWaitingDefaults(payload, defaultGroup)));
  const [note, setNote] = React.useState('');
  const [cancelAsk, setCancelAsk] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');
  const [done, setDone] = React.useState(false);
  const w = useOperateWrite();
  const split = payload.event.ops_mode === 'split';
  const check = checkWaitingDraft(payload, d);
  const drift = base && !done && w.outcome !== 'applied' ? matchDrift(base, payload.matches) : 'same';
  const locked = w.busy || done || drift !== 'same';
  const groups = Array.from(new Set(payload.courts.filter((k) => k.active).map((k) => k.group_label)
    .concat(payload.players.map((p) => p.group_label)).filter((g): g is string => !!g))).sort();

  const ids = [d.team1[0], d.team1[1], d.team2[0], d.team2[1]];
  const setSlot = (i: number, v: string | null) => {
    setD((cur) => {
      const t1: [string | null, string | null] = [...cur.team1];
      const t2: [string | null, string | null] = [...cur.team2];
      if (i < 2) t1[i] = v; else t2[i - 2] = v;
      return { ...cur, team1: t1, team2: t2 };
    });
  };
  const num = (v: string) => (v.trim() === '' ? null : Number(v));

  // 선수 후보: 활성 선수 · 그룹이 정해지면 그 그룹(그룹 없는 선수 포함) · 클럽별. 이미 고른 선수는 다른 칸에서 표시만(중복은 검사로 막음).
  const candidates = payload.players
    .filter((p) => p.active || ids.includes(p.id))
    .filter((p) => !d.group || !p.group_label || p.group_label === d.group || ids.includes(p.id))
    .map((p) => idx.get(p.id)!)
    .sort((a, b) => (a.clubCode ?? '').localeCompare(b.clubCode ?? '') || a.display_name.localeCompare(b.display_name, 'ko'));
  const clubs = Array.from(new Set(candidates.map((c) => c.clubCode ?? '?')));

  const save = async () => {
    if (!check.ok || locked) return;
    const team1 = d.team1 as [string, string];
    const team2 = d.team2 as [string, string];
    await w.run(
      { kind: 'save_waiting', matchId: base?.id ?? null, baseVersion: base?.version ?? null, round: d.round!, seq: d.seq!, team1, team2 },
      () => saveFriendshipWaitingMatch({
        eventId: payload.event.id, matchId: base?.id ?? null, round: d.round!, seq: d.seq!, group: d.group, kind: d.kind,
        team1, team2, expectedVersion: base?.version, note: note.trim() || null,
      }),
      { onOk: () => { setDone(true); onDone(base ? `${matchLabel({ seq: d.seq!, round: d.round! })} 대기 경기를 수정했습니다.` : `${matchLabel({ seq: d.seq!, round: d.round! })} 대기 경기를 추가했습니다.`); } },
    );
  };

  const doCancel = async () => {
    if (!base) return;
    await w.run({ kind: 'cancel', matchId: base.id, baseVersion: base.version, cancel: true },
      () => setFriendshipMatchCancelled({ matchId: base.id, cancel: true, reason: cancelReason.trim() || null, expectedVersion: base.version }),
      { onOk: () => { setDone(true); onDone(`${matchLabel(base)} 경기를 취소했습니다. 취소 경기 목록에서 복원할 수 있습니다.`); } });
    setCancelAsk(false);
  };

  const verify = async () => {
    const o = await w.verify();
    if (o === 'applied') { setDone(true); onDone('저장 반영을 확인했습니다(응답만 늦었음).'); }
  };

  return (
    <Sheet title={base ? `대기 경기 수정 · ${matchLabel(base)}` : '대기 경기 추가'} onClose={() => { if (!w.busy) onClose(); }}>
      <div className="fa-stack">
        <p className="fa-hint" style={{ margin: 0 }}>경기이사가 정한 값을 그대로 입력합니다. 자동 대진 · 자동 선수 추가 · 순서 변경을 하지 않습니다.</p>
        <div className="fa-grid2">
          <label className="fa-fld"><span className="fa-lab">라운드</span>
            <input className="fa-inp" inputMode="numeric" value={d.round ?? ''} disabled={locked} onChange={(e) => setD({ ...d, round: num(e.target.value) })} />
          </label>
          <label className="fa-fld"><span className="fa-lab">경기 번호</span>
            <input className="fa-inp" inputMode="numeric" value={d.seq ?? ''} disabled={locked} onChange={(e) => setD({ ...d, seq: num(e.target.value) })} />
          </label>
        </div>
        <div className="fa-grid2">
          <label className="fa-fld"><span className="fa-lab">그룹{split ? ' (필수)' : ''}</span>
            <select className="op-sel" value={d.group ?? ''} disabled={locked} onChange={(e) => setD({ ...d, group: e.target.value || null })}>
              <option value="">{split ? '선택' : '없음(통합)'}</option>
              {groups.map((g) => <option key={g} value={g}>{g}조</option>)}
            </select>
          </label>
          <label className="fa-fld"><span className="fa-lab">경기 구분</span>
            <select className="op-sel" value={d.kind} disabled={locked} onChange={(e) => setD({ ...d, kind: e.target.value === 'club_battle' ? 'club_battle' : 'mixed' })}>
              <option value="mixed">혼합</option>
              <option value="club_battle">클럽 대항</option>
            </select>
          </label>
        </div>
        <div className="op-slots">
          {SLOT_LABEL.map((lab, i) => (
            <label key={lab} className="fa-fld"><span className="fa-lab">{lab}</span>
              <select className="op-sel" value={ids[i] ?? ''} disabled={locked} onChange={(e) => setSlot(i, e.target.value || null)} aria-label={lab}>
                <option value="">선수 선택</option>
                {clubs.map((c) => (
                  <optgroup key={c} label={c}>
                    {candidates.filter((p) => (p.clubCode ?? '?') === c).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.display_name}{starText(p.star_level) ? ` ${starText(p.star_level)}` : ''}{p.group_label ? ` · ${p.group_label}조` : ''}{!p.active ? ' · 비활성' : ''}{ids.includes(p.id) && ids[i] !== p.id ? ' · 선택됨' : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ))}
        </div>
        <label className="fa-fld"><span className="fa-lab">메모 (선택 · 변경 기록에 남음)</span>
          <input className="fa-inp" value={note} maxLength={200} disabled={locked} placeholder="예: 김OO 부상 — 경기이사 승인" onChange={(e) => setNote(e.target.value)} />
        </label>
        {!check.ok && (
          <Alert tone="err">
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {check.issues.map((i) => <li key={i.code}>{WAITING_ISSUE_TEXT[i.code]}{i.detail ? ` (${i.detail})` : ''}</li>)}
            </ul>
          </Alert>
        )}
        {drift !== 'same' && <Alert tone="warn" live>다른 운영진이 이 경기를 먼저 바꿨습니다. 내 입력은 저장되지 않았습니다 — 창을 닫고 최신 상태에서 다시 열어 주세요.</Alert>}
        <NoticeBar notice={w.notice} onVerify={() => { void verify(); }} />
        {done ? (
          <button type="button" className="fa-btn fa-btn--s fa-btn--big" onClick={onClose}>운영 화면으로</button>
        ) : (
          <button type="button" className="fa-btn fa-btn--p fa-btn--big" disabled={!check.ok || locked} onClick={() => { void save(); }}>
            {w.busy ? <><Spinner />저장 중… 다시 누르지 마세요</> : base ? '대기 경기 수정 저장' : '대기 경기 추가'}
          </button>
        )}
        {base && canCancel && !done && (
          <button type="button" className="fa-btn fa-btn--x fa-btn--block" disabled={locked} onClick={() => setCancelAsk(true)}>이 경기 취소</button>
        )}
      </div>
      {cancelAsk && base && (
        <ConfirmModal title="이 대기 경기를 취소할까요?" confirmLabel="경기 취소" danger busy={w.busy}
          rows={[['경기', matchLabel(base)], ['선수', teamText(base, idx)]]}
          onConfirm={() => { void doCancel(); }} onCancel={() => setCancelAsk(false)}>
          <p className="fa-muted" style={{ margin: 0 }}>취소한 경기는 대기열 · 공개 화면에서 빠집니다. 취소 경기 목록에서 다시 복원할 수 있습니다.</p>
          <label className="fa-fld"><span className="fa-lab">취소 사유 (선택)</span>
            <input className="fa-inp" value={cancelReason} maxLength={200} onChange={(e) => setCancelReason(e.target.value)} />
          </label>
        </ConfirmModal>
      )}
    </Sheet>
  );
}
