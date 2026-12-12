'use client';

// D4-01 교류전 운영 홈 — 행사 요약 · 준비 체크(서버 필수 / 권장 구분) · 상태 전환(F1.1 전환표) · 메뉴 타일.
//   숫자는 서버 payload 에서만 계산한다(가짜 숫자 없음). 상태 전환의 최종 판정은 서버(update_event · 트리거).

import React from 'react';
import Link from 'next/link';
import type { FriendshipEventStatus } from '@/lib/friendship/types';
import { listFriendshipStaff, updateFriendshipEvent } from '@/lib/friendship/adminService';
import { FRIENDSHIP_STATUS_LABEL, formatSeoulTime, hasProgressMatches, nextStatusOptions } from '@/lib/friendship/eventRules';
import { canManageConsole, consoleCounts, eventReadiness, type ReadinessItem } from '@/lib/friendship/adminConsole';
import { clubBadge } from '@/lib/friendship/publicModel';
import { useConsole, useConsoleWrite } from './ConsoleContext';
import { NoticeBar } from './FaShell';
import { Alert, ConfirmModal, IcErr, IcInfo, IcLock, IcOk, Tag } from './ui';

const PHASES: Array<[FriendshipEventStatus, string]> = [
  ['draft', '준비'], ['roster', '명단 공개'], ['draw', '대진 공개'], ['live', '진행 중'], ['finished', '종료'], ['archived', '보존'],
];
const STATUS_TAG: Record<FriendshipEventStatus, ['info' | 'live' | 'navy' | 'mute', string]> = {
  draft: ['mute', '준비'], roster: ['info', '명단 공개'], draw: ['info', '대진 공개'], live: ['live', '● 진행 중'], finished: ['navy', '종료'], archived: ['mute', '보존'],
};
/** 상태별 전환 안내(공개 화면 영향). */
const TRANSITION_NOTE: Partial<Record<FriendshipEventStatus, string>> = {
  draft: '참가자 공개 화면이 닫힙니다(공개 RPC 가 행사를 보여 주지 않음).',
  roster: '참가자 공개 화면이 열리고 선수 명단이 보입니다.',
  draw: '공개 화면에 대진표가 보입니다. 대진 교체는 이 단계까지 가능합니다.',
  live: '경기 시작 · 결과 입력이 열립니다. 진행 · 완료 경기가 생기면 대진 단계로 되돌릴 수 없습니다.',
};
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export function formatEventDate(d: string | null | undefined): string | null {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const [y, m, day] = d.split('-').map(Number);
  return `${y}.${String(m).padStart(2, '0')}.${String(day).padStart(2, '0')} (${DOW[new Date(Date.UTC(y, m - 1, day)).getUTCDay()]})`;
}

function CheckRow({ item, base, canManage }: { item: ReadinessItem; base: string; canManage: boolean }) {
  const icon = item.state === 'ok' ? <IcOk /> : item.state === 'fail' ? <IcErr /> : item.state === 'warn' ? <IcErr c="#B45309" /> : <IcInfo />;
  const color = item.state === 'fail' ? 'var(--fa-err)' : item.state === 'warn' ? 'var(--fa-warn)' : 'var(--fa-text-2)';
  const href = item.link ? `${base}/${item.link}` : null;
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 52, padding: '6px 0', borderTop: '1px solid var(--fa-bg)' }}>
      {icon}
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>{item.title}</span>
          {item.level === 'required' && <Tag tone={item.state === 'ok' ? 'ok' : 'err'}>서버 필수</Tag>}
          {item.level === 'recommended' && item.state !== 'ok' && <Tag tone="warn">권장</Tag>}
        </span>
        <span style={{ fontSize: 13, fontWeight: 600, color, overflowWrap: 'anywhere' }}>{item.detail}</span>
      </span>
      {href && item.state !== 'ok' && canManage && <Link className="fa-btn fa-btn--s fa-btn--sm" href={href}>열기</Link>}
    </li>
  );
}

export default function DashboardView() {
  const { payload, slug, role } = useConsole();
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const [confirmTo, setConfirmTo] = React.useState<FriendshipEventStatus | null>(null);
  const [staffCount, setStaffCount] = React.useState<number | null | undefined>(undefined);
  const canManage = !!role && canManageConsole(role);
  const eventId = payload?.event.id;

  React.useEffect(() => {
    if (!eventId || !canManage) { setStaffCount(undefined); return; }
    let alive = true;
    void listFriendshipStaff({ eventId }).then((r) => { if (alive) setStaffCount(r.ok ? r.data.staff.length : null); });
    return () => { alive = false; };
  }, [eventId, canManage]);

  if (!payload || !role) return null;
  const e = payload.event;
  const base = `/admin/friendship/${encodeURIComponent(slug)}`;
  const c = consoleCounts(payload);
  const ready = eventReadiness(payload, { staffCount: staffCount ?? null });
  const progress = hasProgressMatches(payload.matches);
  const options = canManage ? nextStatusOptions(e.status, payload.is_full_admin, progress).filter((s) => s !== 'finished' && s !== 'archived') : [];
  const ci = PHASES.findIndex(([k]) => k === e.status);
  const clubLabel = payload.clubs.length ? payload.clubs.map((x) => x.code).join(' × ') : '참가 클럽 미등록';
  const dateTxt = formatEventDate(e.event_date);
  const timeTxt = formatSeoulTime(e.starts_at ?? null);
  const showChecklist = e.status === 'draft' || e.status === 'roster' || e.status === 'draw';
  const [stTone, stTxt] = STATUS_TAG[e.status];

  const doTransition = async (to: FriendshipEventStatus) => {
    await run(() => updateFriendshipEvent({ eventId: e.id, patch: { status: to }, expectedVersion: e.version }), {
      success: `행사 상태를 ‘${FRIENDSHIP_STATUS_LABEL[to]}’(으)로 바꿨습니다.`,
    });
    setConfirmTo(null);
  };

  const tile = (title: string, sub: string, href: string | null, locked: string | null) => locked || !href ? (
    <div key={title} className="fa-tile" aria-disabled="true">
      <span className="fa-between"><b>{title}</b><IcLock c="#94A3B8" s={16} /></span>
      <small>{locked ?? sub}</small>
    </div>
  ) : (
    <Link key={title} className="fa-tile" href={href}>
      <b>{title}</b>
      <small>{sub}</small>
    </Link>
  );
  const manageLock = canManage ? null : '행사 관리자 이상';

  return (
    <>
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      <section className="fa-card fa-stack">
        <div className="fa-between" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <p className="fa-num" style={{ margin: 0, fontSize: 22, fontWeight: 800, lineHeight: 1.1, overflowWrap: 'anywhere' }}>{e.title}</p>
            <p className="fa-muted" style={{ marginTop: 4 }}>
              {clubLabel}
              {dateTxt ? ` · ${dateTxt}` : ' · 날짜 미입력'}
              {timeTxt ? ` ${timeTxt}` : ''}
              {e.venue ? ` · ${e.venue}` : ''}
            </p>
          </div>
          <Tag tone={stTone}>{stTxt}</Tag>
        </div>
        <div>
          <p className="fa-lab" style={{ margin: '0 0 6px' }}>행사 상태 <span style={{ fontWeight: 500, color: 'var(--fa-text-3)' }}>· 공개 화면에 보이는 단계</span></p>
          <ol className="fa-phase" aria-label="행사 상태 단계">
            {PHASES.map(([k, label], i) => (
              <li key={k} data-s={i < ci ? 'done' : i === ci ? 'cur' : 'next'} aria-current={i === ci ? 'step' : undefined}><i /><span>{label}</span></li>
            ))}
          </ol>
        </div>
      </section>

      <div className="fa-kpi">
        <div>
          <span>참가 선수</span><b>{c.players.active}</b>
          <small>
            <span style={{ color: 'var(--fa-ty-name)' }}>{clubBadge('TEYEON')} {c.players.byClub.TEYEON ?? 0}</span> · <span style={{ color: 'var(--fa-mz-name)' }}>{clubBadge('MINAMZ')} {c.players.byClub.MINAMZ ?? 0}</span>
            {c.players.inactive ? ` · 비활성 ${c.players.inactive}` : ''}
          </small>
        </div>
        <div><span>등록 경기</span><b>{c.matches.total - c.matches.cancelled}</b><small>{c.matches.rounds ? `${c.matches.rounds}라운드` : '대진 없음'}{c.matches.cancelled ? ` · 취소 ${c.matches.cancelled}` : ''}</small></div>
        <div><span>운영 코트</span><b>{c.courts.active}</b><small>{c.courts.active ? c.courts.activeNos.join('·') + '번' : '코트 없음'}</small></div>
      </div>
      <div className="fa-card" style={{ padding: '10px 12px', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, textAlign: 'center' }}>
        <div><b className="fa-num" style={{ fontSize: 26, color: 'var(--fa-ok)' }}>{c.matches.playing}</b><div className="fa-lab">진행 중</div></div>
        <div style={{ borderLeft: '1px solid var(--fa-line-soft)', borderRight: '1px solid var(--fa-line-soft)' }}><b className="fa-num" style={{ fontSize: 26 }}>{c.matches.complete}</b><div className="fa-lab">완료</div></div>
        <div><b className="fa-num" style={{ fontSize: 26, color: 'var(--fa-text-3)' }}>{c.matches.waiting}</b><div className="fa-lab">대기</div></div>
      </div>

      {e.status === 'live' && (
        <Alert tone="info" action={<Link className="fa-btn fa-btn--p fa-btn--sm" href={`${base}/operate`}>경기 운영</Link>}>행사가 <b>진행 중</b>입니다. 경기 시작 · 결과 입력은 경기 운영 화면에서 합니다.</Alert>
      )}

      {showChecklist && (
        <section className="fa-card fa-stack" aria-label="운영 준비 상태">
          <div className="fa-between">
            <h2 className="fa-ct">운영 준비 체크</h2>
            <Tag tone={ready.requiredFailing ? 'err' : 'ok'}>{ready.requiredFailing ? `서버 필수 ${ready.requiredFailing}건 남음` : '서버 필수 조건 충족'}</Tag>
          </div>
          <p className="fa-muted">‘서버 필수’는 ‘진행 중’ 전환 때 서버가 실제로 확인하는 조건입니다. ‘권장’은 전환을 막지 않습니다. 최종 판정은 서버가 합니다.</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {ready.items.map((it) => <CheckRow key={it.key} item={it} base={base} canManage={canManage} />)}
          </ul>
          {staffCount === null && <p className="fa-hint">운영진 목록을 불러오지 못해 운영진 항목은 빠졌습니다.</p>}
        </section>
      )}

      {canManage && (
        <section className="fa-card fa-stack" aria-label="행사 상태 변경">
          <div className="fa-between"><h2 className="fa-ct">행사 상태</h2><Tag tone={stTone}>{stTxt}</Tag></div>
          {e.status === 'archived' && <Alert tone="warn">보존된 행사입니다. 기록을 바꿀 수 없습니다(보존 해제는 전체 관리자 · 결과 확정 화면).</Alert>}
          {options.length === 0 && e.status !== 'archived' && (
            <p className="fa-muted">
              {e.status === 'live' ? '종료는 결과 확정 화면(경기 운영 → 결과 확정 · 운영 종료)에서 합니다. 진행 · 완료 경기가 있으면 대진 단계로 되돌릴 수 없습니다.'
                : e.status === 'finished' ? '종료된 행사입니다. 보존(전체 관리자) · 종료 취소는 결과 확정 화면에서 합니다.'
                : '지금 바꿀 수 있는 단계가 없습니다.'}
            </p>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {options.map((to) => {
              const forward = PHASES.findIndex(([k]) => k === to) > ci;
              const liveBlocked = to === 'live' && !ready.canGoLive;
              return (
                <div key={to} className="fa-stack" style={{ gap: 6 }}>
                  <button type="button" className={`fa-btn fa-btn--big ${forward ? 'fa-btn--p' : 'fa-btn--s'}`}
                    disabled={busy || liveBlocked} onClick={() => setConfirmTo(to)}>
                    {liveBlocked && <IcLock c="#94A3B8" s={16} />}
                    {forward ? `‘${FRIENDSHIP_STATUS_LABEL[to]}’ 단계로 전환` : `‘${FRIENDSHIP_STATUS_LABEL[to]}’ 단계로 되돌리기`}
                  </button>
                  {liveBlocked && <span className="fa-err-text">서버 필수 조건 {ready.requiredFailing}건이 남아 ‘진행 중’으로 바꿀 수 없습니다.</span>}
                </div>
              );
            })}
          </div>
          <p className="fa-muted">상태는 한 단계씩만 바뀝니다. 바꾸면 참가자 화면이 즉시 바뀝니다.</p>
        </section>
      )}

      <section aria-label="운영 메뉴" className="fa-tiles">
        {tile('행사 설정', '기본 정보 · 운영 방식 · 코트 · 규칙', `${base}/settings`, manageLock)}
        {tile('선수 관리', `활성 ${c.players.active}명`, `${base}/players`, manageLock)}
        {tile('대진표 등록', c.matches.total ? `${c.matches.total - c.matches.cancelled}경기 등록됨` : '대진 미등록', `${base}/draw`, manageLock)}
        {tile('운영진', staffCount === undefined || staffCount === null ? '행사 관리자 · 경기 입력 담당' : `${staffCount}명 지정`, `${base}/staff`, manageLock)}
        {tile('참가자 입력 링크', '이전 방식(개인 링크) 현황 · 폐기 — 결과 입력은 TEYEON 회원 로그인', `${base}/passes`, manageLock)}
        {tile('경기 운영', e.status === 'live' ? `진행 ${c.matches.playing} · 대기 ${c.matches.waiting}` : '코트 · 대기열 · 결과 입력(진행 중 단계)', `${base}/operate`, null)}
        {canManage && (e.status === 'live' || e.status === 'finished' || e.status === 'archived') && tile('결과 확정 · 운영 종료', e.status === 'live' ? '미완료 경기 확인 후 종료' : '종료 취소 · 보존', `${base}/close`, null)}
        {tile('전광판 설정', 'MAIN TV · SUB MONITOR 주소', `${base}/display`, null)}
      </section>
      {role === 'scorer' && (
        <Alert tone="info">경기 입력 담당은 <b>경기 시작 · 대기 복귀 · 결과 입력</b>만 할 수 있습니다. 설정 · 선수 · 대진 · 정정 · 결과 확정은 행사 관리자 이상.</Alert>
      )}

      {confirmTo && (
        <ConfirmModal
          title={`행사 상태를 ‘${FRIENDSHIP_STATUS_LABEL[confirmTo]}’(으)로 바꿉니다`}
          rows={[
            ['현재', FRIENDSHIP_STATUS_LABEL[e.status]],
            ['변경', FRIENDSHIP_STATUS_LABEL[confirmTo]],
            ...(confirmTo === 'live' ? [['대기 경기', `${c.matches.waiting}경기`] as [string, string], ['활성 코트', `${c.courts.active}면`] as [string, string]] : []),
          ]}
          confirmLabel="상태 변경"
          danger={confirmTo === 'live'}
          busy={busy}
          onCancel={() => setConfirmTo(null)}
          onConfirm={() => { void doTransition(confirmTo); }}
        >
          <p className="fa-muted">{TRANSITION_NOTE[confirmTo] ?? ''}</p>
        </ConfirmModal>
      )}
    </>
  );
}
