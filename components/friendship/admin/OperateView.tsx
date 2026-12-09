'use client';

// /admin/friendship/[slug]/operate — 경기 운영(D4 ALive · KDK LIVE COURT 흐름).
//
//   흐름(KDK 와 같게): 대기 경기 확인 → 경기 투입(코트) → 코트 확인 → 결과 입력(+/−) → 경기 완료 → 다음 경기 투입.
//   서버 계약(F1 · F1.1)만 사용:
//     start_match(경기 version · 실제 코트 번호 또는 null=서버 자동) · return_match · complete_match   — scorer 이상 · live
//     amend_score · set_match_cancelled · save_waiting_match                                             — 행사 admin 이상
//   ⚠ 버튼 노출은 operateCaps · buildOperateBoard 의 '사전 판정'이다. 최종 판정은 서버이고, 거부 문구는 그대로 보여 준 뒤 최신 상태를 다시 읽는다.
//   ⚠ 데이터는 교류전 전용 RPC 로만 읽고 쓴다(KDK matches · kdk_session_meta · Archive · Finance 와 무관).

import React from 'react';
import Link from 'next/link';
import type { AdminEventPayload, AdminMatchRow } from '@/lib/friendship/types';
import { startFriendshipMatch, returnFriendshipMatch } from '@/lib/friendship/operateService';
import { setFriendshipMatchCancelled } from '@/lib/friendship/adminService';
import {
  buildOperateBoard, checkWaitingDraft, draftFromMatch, elapsedMinutes, operateCaps, QUEUE_BLOCK_TEXT, rankingFor,
  WAITING_ISSUE_TEXT, type OperateCourt, type QueueItem,
} from '@/lib/friendship/operateModel';
import { FRIENDSHIP_STATUS_LABEL } from '@/lib/friendship/eventRules';
import { useConsole } from './ConsoleContext';
import { NoticeBar } from './FaShell';
import { Alert, ConfirmModal, Empty, PlayerToken, Sheet, Spinner, Tag } from './ui';
import { GroupChip, MatchTeams, matchLabel, OpStyleTag, playerIndex, teamText, useOperateWrite, type PlayerIndex } from './OperateKit';
import { ScoreSheet } from './ScoreSheet';
import { listParticipantResults } from '@/lib/friendship/participantPass';
import { WaitingMatchSheet } from './WaitingMatchSheet';

function useNow(ms: number) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

type Dialog =
  | { kind: 'score'; base: AdminMatchRow; mode: 'complete' | 'amend' }
  | { kind: 'start'; base: AdminMatchRow }
  | { kind: 'return'; base: AdminMatchRow }
  | { kind: 'waiting'; base: AdminMatchRow | null }
  | { kind: 'restore'; base: AdminMatchRow }
  | null;

const RECENT_SHOWN = 6;

export default function OperateView() {
  const { payload, slug } = useConsole();
  if (!payload) return null;
  return <OperateBoardView payload={payload} slug={slug} />;
}

function OperateBoardView({ payload, slug }: { payload: AdminEventPayload; slug: string }) {
  const caps = operateCaps(payload);
  const split = payload.event.ops_mode === 'split';
  const [group, setGroup] = React.useState<string | 'all'>('all');
  const board = buildOperateBoard(payload, { group });
  const idx = React.useMemo(() => playerIndex(payload), [payload]);
  const w = useOperateWrite();
  // F11: 참가자(승리팀 대표)가 최초 입력한 결과 표시 — 운영진 확인 · 정정 판단용. 서버가 F1.3 전이면 표시만 생략.
  const [byParticipant, setByParticipant] = React.useState<Map<string, string>>(new Map());
  React.useEffect(() => {
    let alive = true;
    void listParticipantResults(payload.event.id).then((r) => {
      if (alive && r.ok) setByParticipant(new Map(r.data.results.map((x) => [x.match_id, x.name ?? '참가자'])));
    });
    return () => { alive = false; };
  }, [payload.event.id, payload.tick]);
  const [dialog, setDialog] = React.useState<Dialog>(null);
  const [pickCourt, setPickCourt] = React.useState<number | null>(null);
  const now = useNow(30_000);
  const e = payload.event;
  const base = `/admin/friendship/${encodeURIComponent(slug)}`;
  const progress = board.counts.total ? Math.round((board.counts.complete / board.counts.total) * 100) : 0;

  const done = (msg: string) => { setDialog(null); w.setNotice({ tone: 'ok', text: msg }); };

  const start = async (m: AdminMatchRow, courtNo: number | null) => {
    await w.run({ kind: 'start', matchId: m.id, baseVersion: m.version, courtNo },
      () => startFriendshipMatch({ matchId: m.id, courtNo, expectedVersion: m.version }),
      {
        onOk: (d) => { setDialog(null); w.setNotice({ tone: 'ok', text: `${matchLabel(m)} 경기를 코트 ${d.court}에서 시작했습니다.` }); },
        // 실패 안내(시작 실패 · 응답 유실의 '반영 여부 확인')는 운영 화면 상단에 보인다 → 시트를 닫는다(ALiveStartErr)
        onFail: () => setDialog(null),
      });
  };
  const doReturn = async (m: AdminMatchRow) => {
    await w.run({ kind: 'return', matchId: m.id, baseVersion: m.version },
      () => returnFriendshipMatch({ matchId: m.id, expectedVersion: m.version }),
      { success: `${matchLabel(m)} 경기를 대기로 되돌렸습니다. 코트 ${m.court_no}이(가) 비었습니다.`, onOk: () => setDialog(null) });
    setDialog(null);
  };
  const doRestore = async (m: AdminMatchRow) => {
    await w.run({ kind: 'cancel', matchId: m.id, baseVersion: m.version, cancel: false },
      () => setFriendshipMatchCancelled({ matchId: m.id, cancel: false, expectedVersion: m.version }),
      { success: `${matchLabel(m)} 경기를 대기로 복원했습니다.`, onOk: () => setDialog(null) });
    setDialog(null);
  };

  const ranking = rankingFor(payload, group, 5);

  return (
    <>
      <OpStyleTag />
      {e.status !== 'live' && (
        <Alert tone={e.status === 'finished' ? 'info' : 'warn'}>
          행사 상태가 <b>{FRIENDSHIP_STATUS_LABEL[e.status]}</b>입니다. 경기 시작 · 결과 입력은 <b>진행</b> 상태에서만 할 수 있습니다.
          {e.status === 'finished' && caps.amend ? ' 완료 결과 정정은 계속 할 수 있습니다.' : ''}
          {(e.status === 'draw') && caps.isManager ? ' 대시보드에서 ‘진행’으로 전환하세요.' : ''}
        </Alert>
      )}
      {!caps.isManager && (
        <p className="fa-hint" style={{ margin: 0 }}>경기 입력 담당: 경기 시작 · 대기로 복귀 · 결과 입력만 할 수 있습니다. 정정 · 취소 · 대진 변경 · 종료는 행사 관리자가 합니다.</p>
      )}

      <div className="op-kpi" aria-label="경기 현황">
        <div><b style={{ color: 'var(--fa-ok)' }}>{board.counts.playing}</b><span>진행</span></div>
        <div><b>{board.counts.freeCourts}</b><span>빈 코트</span></div>
        <div><b style={{ color: 'var(--fa-primary)' }}>{board.counts.startable}</b><span>시작 가능</span></div>
        <div><b>{board.counts.waiting}</b><span>대기</span></div>
      </div>
      <div className="fa-stack" style={{ gap: 4 }}>
        <div className="fa-between"><span className="fa-hint">완료 {board.counts.complete} / {board.counts.total}경기{board.counts.cancelled ? ` · 취소 ${board.counts.cancelled}` : ''}</span><span className="fa-hint">{progress}%</span></div>
        <div className="op-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="전체 진행률"><i style={{ width: `${progress}%` }} /></div>
      </div>

      {split && board.groups.length > 0 && (
        <div className="op-filter" role="group" aria-label="그룹 필터">
          {(['all', ...board.groups] as const).map((g) => (
            <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>{g === 'all' ? '전체' : `${g}조`}</button>
          ))}
        </div>
      )}

      <NoticeBar notice={w.notice} onVerify={() => { void w.verify(); }} onClose={() => w.setNotice(null)} />

      <section aria-label="코트">
        {board.courts.length === 0 ? (
          <Empty title="활성 코트가 없습니다">행사 설정에서 코트를 등록해 주세요.</Empty>
        ) : (
          <div className="op-courts">
            {board.courts.map((c) => (
              <CourtCard key={c.courtNo} c={c} idx={idx} now={now} byParticipant={c.match ? byParticipant.get(c.match.id) : undefined} canPlay={caps.play} busy={w.busy}
                onScore={(m) => setDialog({ kind: 'score', base: m, mode: 'complete' })}
                onReturn={(m) => setDialog({ kind: 'return', base: m })}
                onStartNext={(m) => { void start(m, c.courtNo); }} />
            ))}
          </div>
        )}
      </section>

      <section className="fa-card fa-stack" aria-label="대기 경기">
        <div className="fa-between">
          <h2 className="fa-ct">대기 경기 <span className="fa-hint">{board.queue.length}</span></h2>
          {caps.editWaiting && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => setDialog({ kind: 'waiting', base: null })}>+ 경기 추가</button>}
        </div>
        <p className="fa-hint" style={{ margin: 0 }}>대진 순서 그대로 · 시작할 수 없는 경기는 이유를 표시합니다.</p>
        {board.queue.length === 0 ? <p className="fa-muted" style={{ margin: 0 }}>대기 경기가 없습니다.</p> : (
          <div>
            {board.queue.map((q) => (
              <QueueRow key={q.match.id} q={q} idx={idx} canPlay={caps.play} canEdit={caps.editWaiting} busy={w.busy}
                onStart={() => { setPickCourt(null); setDialog({ kind: 'start', base: q.match }); }}
                onEdit={() => setDialog({ kind: 'waiting', base: q.match })} />
            ))}
          </div>
        )}
      </section>

      <section className="fa-card fa-stack" aria-label="최근 완료 경기">
        <h2 className="fa-ct">최근 완료 <span className="fa-hint">{board.recent.length}</span></h2>
        {board.recent.length === 0 ? <p className="fa-muted" style={{ margin: 0 }}>아직 완료된 경기가 없습니다.</p> : (
          <>
            <div>{board.recent.slice(0, RECENT_SHOWN).map((m) => <RecentRow key={m.id} m={m} idx={idx} byParticipant={byParticipant.get(m.id)} canAmend={caps.amend} busy={w.busy} onAmend={() => setDialog({ kind: 'score', base: m, mode: 'amend' })} />)}</div>
            {board.recent.length > RECENT_SHOWN && (
              <details className="fa-more"><summary>나머지 {board.recent.length - RECENT_SHOWN}경기 보기</summary>
                <div>{board.recent.slice(RECENT_SHOWN).map((m) => <RecentRow key={m.id} m={m} idx={idx} byParticipant={byParticipant.get(m.id)} canAmend={caps.amend} busy={w.busy} onAmend={() => setDialog({ kind: 'score', base: m, mode: 'amend' })} />)}</div>
              </details>
            )}
          </>
        )}
      </section>

      {board.cancelled.length > 0 && (
        <section className="fa-card fa-stack" aria-label="취소 경기">
          <h2 className="fa-ct">취소 경기 <span className="fa-hint">{board.cancelled.length}</span></h2>
          {board.cancelled.map((m) => (
            <div key={m.id} className="op-q">
              <div className="fa-between"><span className="op-meta">{matchLabel(m)} <GroupChip g={m.group_label} /></span>
                {caps.restore && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" disabled={w.busy} onClick={() => setDialog({ kind: 'restore', base: m })}>복원</button>}
              </div>
              <MatchTeams m={m} idx={idx} size={14} />
            </div>
          ))}
        </section>
      )}

      <section className="fa-card fa-stack" aria-label="순위 요약">
        <div className="fa-between"><h2 className="fa-ct">순위 요약 {group !== 'all' && <GroupChip g={group} />}</h2><span className="fa-hint">서버 순위 그대로</span></div>
        {ranking.length === 0 ? <p className="fa-muted" style={{ margin: 0 }}>완료 경기가 생기면 표시됩니다.</p> : ranking.map((r) => (
          <div key={r.player_id} className="op-rk">
            <b>{r.rank}</b>
            <PlayerToken name={r.display_name} clubCode={r.club_code} stars={r.star_level} size={15} />
            <span>{r.wins}승 {r.losses}패</span>
            <span className="fa-mono" style={{ color: r.diff > 0 ? 'var(--fa-ok)' : r.diff < 0 ? 'var(--fa-err)' : undefined }}>{r.diff > 0 ? `+${r.diff}` : r.diff}</span>
          </div>
        ))}
      </section>

      {caps.isManager && (e.status === 'live' || e.status === 'finished' || e.status === 'archived') && (
        <Link href={`${base}/close`} className="fa-btn fa-btn--s fa-btn--block">결과 확정 · 운영 종료 화면</Link>
      )}

      {dialog?.kind === 'score' && (
        <ScoreSheet base={dialog.base} mode={dialog.mode} payload={payload} idx={idx} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.kind === 'waiting' && (
        <WaitingMatchSheet base={dialog.base} payload={payload} idx={idx} defaultGroup={group === 'all' ? null : group}
          canCancel={caps.cancel} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.kind === 'start' && (
        <StartSheet m={dialog.base} payload={payload} idx={idx} pick={pickCourt} setPick={setPickCourt} busy={w.busy}
          onStart={(court) => { void start(dialog.base, court); }} onClose={() => { if (!w.busy) setDialog(null); }} />
      )}
      {dialog?.kind === 'return' && (
        <ConfirmModal title="이 경기를 대기로 되돌릴까요?" confirmLabel="대기로 복귀" busy={w.busy}
          rows={[['코트', `${dialog.base.court_no}`], ['경기', matchLabel(dialog.base)], ['선수', teamText(dialog.base, idx)]]}
          onConfirm={() => { void doReturn(dialog.base); }} onCancel={() => setDialog(null)}>
          <p className="fa-muted" style={{ margin: 0 }}>잘못 투입한 경기를 대기열로 되돌립니다. 코트가 비고, 입력 중이던 점수는 저장되지 않습니다.</p>
        </ConfirmModal>
      )}
      {dialog?.kind === 'restore' && (
        <RestoreConfirm m={dialog.base} payload={payload} idx={idx} busy={w.busy} onConfirm={() => { void doRestore(dialog.base); }} onCancel={() => setDialog(null)} />
      )}
    </>
  );
}

function CourtCard({ c, idx, now, canPlay, busy, onScore, onReturn, onStartNext, byParticipant }: {
  c: OperateCourt; idx: PlayerIndex; now: number; canPlay: boolean; busy: boolean; byParticipant?: string;
  onScore: (m: AdminMatchRow) => void; onReturn: (m: AdminMatchRow) => void; onStartNext: (m: AdminMatchRow) => void;
}) {
  const m = c.match;
  return (
    <article className={`op-court op-court--${c.state}`} aria-label={`코트 ${c.courtNo}`}>
      <div className="op-ch">
        <div className="op-cno"><small>COURT</small><b>{c.courtNo}</b><GroupChip g={c.group} /></div>
        {c.state === 'live' && m && <span className="op-state op-state--live">● 진행 {elapsedMinutes(m.started_at, now)}분</span>}
        {c.state === 'result' && <span className="op-state op-state--result">종료 결과 · 다음 경기 대기</span>}
        {c.state === 'empty' && <span className="op-state op-state--empty">빈 코트</span>}
      </div>
      {m && <span className="op-meta">{matchLabel(m)}{m.kind === 'club_battle' ? ' · 클럽 대항' : ''}</span>}
      {c.state === 'result' && byParticipant && <span><Tag tone="info">참가자 입력 · {byParticipant}</Tag></span>}
      {m && <MatchTeams m={m} idx={idx} showScore={c.state === 'result'} />}
      {c.state === 'live' && m && canPlay && (
        <div className="op-acts">
          <button type="button" className="fa-btn fa-btn--s" disabled={busy} onClick={() => onReturn(m)}>대기로 복귀</button>
          <button type="button" className="fa-btn fa-btn--p" disabled={busy} onClick={() => onScore(m)}>결과 입력</button>
        </div>
      )}
      {c.state !== 'live' && canPlay && (c.next ? (
        <div className="fa-stack" style={{ gap: 6 }}>
          <span className="fa-hint">다음: {matchLabel(c.next)} · {teamText(c.next, idx)}</span>
          <button type="button" className="fa-btn fa-btn--p fa-btn--block" disabled={busy} onClick={() => onStartNext(c.next!)}>
            {busy ? <Spinner /> : null}다음 경기 시작 · {matchLabel(c.next)}
          </button>
        </div>
      ) : <span className="fa-hint">이 코트에서 바로 시작할 수 있는 대기 경기가 없습니다.</span>)}
    </article>
  );
}

function QueueRow({ q, idx, canPlay, canEdit, busy, onStart, onEdit }: {
  q: QueueItem; idx: PlayerIndex; canPlay: boolean; canEdit: boolean; busy: boolean; onStart: () => void; onEdit: () => void;
}) {
  const m = q.match;
  return (
    <div className="op-q">
      <div className="fa-between">
        <span className="op-meta">{matchLabel(m)} <GroupChip g={m.group_label} />{m.kind === 'club_battle' ? ' · 클럽 대항' : ''}</span>
        {q.startable ? <Tag tone="ok">시작 가능</Tag> : <Tag tone="mute">대기</Tag>}
      </div>
      <MatchTeams m={m} idx={idx} size={15} />
      {q.block && (
        <span className={`op-why${q.block === 'not_live' || q.block === 'no_free_court' ? ' op-why--mute' : ''}`}>
          {QUEUE_BLOCK_TEXT[q.block]}{q.block === 'player_busy' && q.busyNames.length ? ` — ${q.busyNames.join(', ')}` : ''}
        </span>
      )}
      {(canPlay || canEdit) && (
        <div className="fa-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {canPlay && q.startable && <button type="button" className="fa-btn fa-btn--p fa-btn--sm" disabled={busy} onClick={onStart}>코트 선택 후 시작</button>}
          {canEdit && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" disabled={busy} onClick={onEdit}>수정 · 취소</button>}
        </div>
      )}
    </div>
  );
}

function RecentRow({ m, idx, canAmend, busy, onAmend, byParticipant }: { m: AdminMatchRow; idx: PlayerIndex; canAmend: boolean; busy: boolean; onAmend: () => void; byParticipant?: string }) {
  return (
    <div className="op-q">
      <div className="fa-between">
        <span className="op-meta">{matchLabel(m)} <GroupChip g={m.group_label} />{m.court_no ? ` · 코트 ${m.court_no}` : ''}{byParticipant ? <> <Tag tone="info">참가자 입력 · {byParticipant}</Tag></> : null}</span>
        {canAmend && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" disabled={busy} onClick={onAmend}>정정</button>}
      </div>
      <MatchTeams m={m} idx={idx} size={14} showScore />
    </div>
  );
}

function StartSheet({ m, payload, idx, pick, setPick, busy, onStart, onClose }: {
  m: AdminMatchRow; payload: AdminEventPayload; idx: PlayerIndex; pick: number | null; setPick: (n: number | null) => void;
  busy: boolean; onStart: (court: number | null) => void; onClose: () => void;
}) {
  // 최신 payload 기준으로 다시 판정(창을 연 뒤 다른 운영자가 코트를 썼을 수 있다)
  const q = buildOperateBoard(payload).queue.find((x) => x.match.id === m.id);
  const latest = payload.matches.find((x) => x.id === m.id);
  const moved = !latest || latest.version !== m.version;
  const free = q?.freeCourts ?? [];
  const chosen = pick !== null && free.includes(pick) ? pick : null;
  return (
    <Sheet title={`경기 시작 · ${matchLabel(m)}`} onClose={onClose}>
      <div className="fa-stack">
        <span className="op-meta"><GroupChip g={m.group_label} />{m.kind === 'club_battle' ? ' 클럽 대항' : ''}</span>
        <MatchTeams m={m} idx={idx} size={16} />
        {moved ? (
          <Alert tone="warn" live>다른 운영진이 이 경기를 먼저 바꿨습니다(이미 시작 · 수정 · 취소). 창을 닫고 최신 상태를 확인해 주세요.</Alert>
        ) : !q?.startable ? (
          <Alert tone="warn" live>{q?.block ? QUEUE_BLOCK_TEXT[q.block] : '지금은 시작할 수 없습니다'}{q?.busyNames.length ? ` — ${q.busyNames.join(', ')}` : ''}</Alert>
        ) : (
          <>
            <span className="fa-lab">코트 선택 (실제 코트 번호{payload.event.ops_mode === 'split' ? ` · ${m.group_label}조 코트만` : ''})</span>
            <div className="op-pick" role="group" aria-label="빈 코트">
              {free.map((n) => (
                <button key={n} type="button" aria-pressed={chosen === n} onClick={() => setPick(chosen === n ? null : n)}>
                  <small>COURT</small><b>{n}</b>
                </button>
              ))}
            </div>
            <p className="fa-hint" style={{ margin: 0 }}>{chosen === null ? '코트를 고르지 않으면 서버가 빈 코트 중 가장 낮은 번호를 배정합니다.' : `코트 ${chosen}에서 시작합니다.`}</p>
            <button type="button" className="fa-btn fa-btn--p fa-btn--big" disabled={busy} onClick={() => onStart(chosen)}>
              {busy ? <><Spinner />시작 중… 다시 누르지 마세요</> : chosen === null ? '빈 코트 자동 배정으로 시작' : `코트 ${chosen}에서 시작`}
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}

function RestoreConfirm({ m, payload, idx, busy, onConfirm, onCancel }: {
  m: AdminMatchRow; payload: AdminEventPayload; idx: PlayerIndex; busy: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  // 서버(F1.2)가 복원 시 비활성 · 그룹 · 같은 라운드 중복을 거부한다. 화면은 같은 규칙으로 미리 알린다(F1.1 서버면 이 경고가 유일한 안내).
  const warn = checkWaitingDraft(payload, { ...draftFromMatch(m), matchId: null, seq: null })
    .issues.filter((i) => i.code !== 'seq_invalid');
  return (
    <ConfirmModal title="취소 경기를 복원할까요?" confirmLabel="대기로 복원" busy={busy}
      rows={[['경기', matchLabel(m)], ['선수', teamText(m, idx)]]} onConfirm={onConfirm} onCancel={onCancel}>
      <p className="fa-muted" style={{ margin: 0 }}>복원한 경기는 대기열 · 공개 화면에 다시 나타납니다.</p>
      {warn.length > 0 && (
        <Alert tone="warn">
          복원 전에 확인하세요:
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{warn.map((i) => <li key={i.code}>{WAITING_ISSUE_TEXT[i.code]}{i.detail ? ` (${i.detail})` : ''}</li>)}</ul>
        </Alert>
      )}
    </ConfirmModal>
  );
}
