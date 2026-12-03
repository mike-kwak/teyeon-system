'use client';

// F3.5 운영진 — 목록(friendship_list_staff · 행사 관리자 이상) · 지정/해제(friendship_set_staff · 전체 관리자만).
//   ⚠ 표시 정보 = RPC 가 돌려주는 user_id · 역할 · 닉네임 · 부여 시각뿐. 이메일 · 전화 등은 조회하지 않는다.
//   ⚠ 운영진 = 로그인 계정 id(auth user id). 후보는 auth_user_id 가 연결된 TEYEON 회원만(이름 · 이메일을 계정 id 로 쓰지 않음).
//   ⚠ 기존 계정의 앱 역할(profiles.role)은 바꾸지 않는다. 행사 권한은 이 행사에만 적용된다. KDK 관리자 등은 자동 포함되지 않는다.

import React from 'react';
import type { FriendshipStaffEntry, FriendshipStaffRole } from '@/lib/friendship/types';
import { listFriendshipStaff, setFriendshipStaff } from '@/lib/friendship/adminService';
import { STAFF_ROLE_LABEL } from '@/lib/friendship/adminConsole';
import { fetchFriendshipMemberDirectory, searchDirectory, type DirectoryMember } from '@/lib/friendship/memberDirectory';
import { getManualMemberGate } from '@/lib/kdk/manualMemberGate';
import { useConsole, useConsoleWrite } from './ConsoleContext';
import { NoticeBar } from './FaShell';
import { Alert, ConfirmModal, Empty, Sheet, Spinner, Tag } from './ui';

const fmtTime = (iso: string) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
};

function GrantSheet({ eventId, staff, onClose, onDone }: { eventId: string; staff: FriendshipStaffEntry[]; onClose: () => void; onDone: (msg: string) => void }) {
  const { run, busy, notice, setNotice, verify } = useConsoleWrite();
  const [dir, setDir] = React.useState<{ loading: boolean; error: string | null; list: DirectoryMember[] }>({ loading: true, error: null, list: [] });
  const [q, setQ] = React.useState('');
  const [pick, setPick] = React.useState<DirectoryMember | null>(null);
  const [role, setRole] = React.useState<FriendshipStaffRole>('scorer');
  const load = React.useCallback(async () => {
    setDir((d) => ({ ...d, loading: true, error: null }));
    const r = await fetchFriendshipMemberDirectory();
    setDir(r.ok ? { loading: false, error: null, list: r.members } : { loading: false, error: r.message, list: [] });
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const withAccount = dir.list.filter((m) => m.authUserId);
  const gate = getManualMemberGate({ isLoading: dir.loading, isError: !!dir.error, memberCount: dir.list.length }, dir.error);
  const current = new Map(staff.map((s) => [s.user_id, s.role]));
  const results = searchDirectory(withAccount, q).slice(0, 60);
  const save = async () => {
    if (!pick?.authUserId || busy) return;
    await run(() => setFriendshipStaff({ eventId, userId: pick.authUserId as string, role }), {
      onOk: () => onDone(`${pick.nickname} 님을 ${STAFF_ROLE_LABEL[role]}(으)로 지정했습니다.`),
    });
  };
  return (
    <Sheet title="운영진 지정" onClose={() => { if (!busy) onClose(); }}>
      <NoticeBar notice={notice} onVerify={verify} onClose={() => setNotice(null)} />
      {!gate.ready ? (
        <Alert tone={gate.kind === 'LOADING' ? 'info' : 'err'} action={gate.kind !== 'LOADING' ? <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void load(); }}>다시 불러오기</button> : undefined}>
          <b>{gate.title}</b> · {gate.detail}
        </Alert>
      ) : (
        <>
          <input className="fa-inp" type="search" placeholder="회원 이름 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="회원 이름 검색" />
          <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--fa-line-soft)', borderRadius: 10, maxHeight: '36dvh', overflowY: 'auto' }}>
            {results.length === 0 && <p className="fa-muted" style={{ padding: 12 }}>검색 결과가 없습니다.</p>}
            {results.map((m) => {
              const cur = current.get(m.authUserId as string);
              const on = pick?.memberId === m.memberId;
              return (
                <button key={m.memberId} type="button" className="fa-li" onClick={() => setPick(m)} aria-pressed={on} style={{ gridTemplateColumns: '24px minmax(0, 1fr) auto', background: on ? 'var(--fa-info-bg)' : undefined }}>
                  <span className="fa-check" data-on={on}>{on ? '✓' : ''}</span>
                  <span className="fa-nm" style={{ fontSize: 15 }}>{m.nickname}</span>
                  {cur && <Tag tone="info">현재 {STAFF_ROLE_LABEL[cur]}</Tag>}
                </button>
              );
            })}
          </div>
          <p className="fa-hint">로그인 계정이 연결된 회원만 표시됩니다({withAccount.length}명 · 전체 회원 {dir.list.length}명). 계정이 없는 회원은 지정할 수 없습니다.</p>
          <div className="fa-fld"><span className="fa-lab">역할</span>
            <div className="fa-seg fa-seg--dark" role="group" aria-label="역할">
              <button type="button" aria-pressed={role === 'scorer'} onClick={() => setRole('scorer')}>경기 입력 담당</button>
              <button type="button" aria-pressed={role === 'admin'} onClick={() => setRole('admin')}>행사 관리자</button>
            </div>
            <span className="fa-hint">{role === 'admin' ? '설정 · 선수 · 대진 · 정정 · 경기 운영 · 결과 확정(보존 · 운영진 지정 제외).' : '경기 시작 · 대기 복귀 · 결과 입력만.'} 이 행사에만 적용되며 앱 역할은 바뀌지 않습니다.</span>
          </div>
          <button type="button" className="fa-btn fa-btn--p fa-btn--big" disabled={!pick || busy} onClick={() => { void save(); }}>
            {busy && <Spinner />}{pick ? `${pick.nickname} · ${STAFF_ROLE_LABEL[role]} 지정` : '회원을 골라 주세요'}
          </button>
        </>
      )}
    </Sheet>
  );
}

export default function StaffView() {
  const { payload, role } = useConsole();
  const { run, busy, notice, setNotice } = useConsoleWrite();
  const [state, setState] = React.useState<{ loading: boolean; error: string | null; list: FriendshipStaffEntry[] }>({ loading: true, error: null, list: [] });
  const [grant, setGrant] = React.useState(false);
  const [revoke, setRevoke] = React.useState<FriendshipStaffEntry | null>(null);
  const eventId = payload?.event.id;
  const load = React.useCallback(async () => {
    if (!eventId) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    const r = await listFriendshipStaff({ eventId });
    setState(r.ok ? { loading: false, error: null, list: r.data.staff } : { loading: false, error: r.error.message, list: [] });
  }, [eventId]);
  React.useEffect(() => { void load(); }, [load]);
  if (!payload || !role) return null;
  const isFull = role === 'full';
  const done = (msg: string) => { setGrant(false); setNotice({ tone: 'ok', text: msg }); void load(); };
  const doRevoke = async (s: FriendshipStaffEntry) => {
    await run(() => setFriendshipStaff({ eventId: payload.event.id, userId: s.user_id, role: null }), {
      reloadOnOk: false,
      onOk: () => { setRevoke(null); setNotice({ tone: 'ok', text: `${s.nickname ?? '운영진'} 님의 권한을 해제했습니다.` }); void load(); },
      onFail: () => setRevoke(null),
    });
  };

  return (
    <>
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      {!isFull && <Alert tone="info">운영진 지정 · 해제는 <b>전체 관리자(CEO · ADMIN)</b>만 할 수 있습니다. 행사 관리자는 목록만 볼 수 있습니다.</Alert>}
      <section className="fa-card fa-card--flush" aria-label="운영진 목록">
        <div className="fa-between" style={{ padding: '10px 12px', background: '#F8FAFC', borderBottom: '1px solid var(--fa-line-soft)' }}>
          <span className="fa-lab">운영진 {state.loading ? '' : `${state.list.length}명`}</span>
          <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void load(); }} disabled={state.loading}>새로 고침</button>
        </div>
        {state.loading && <p className="fa-muted" style={{ padding: 16 }}>불러오는 중…</p>}
        {!state.loading && state.error && (
          <div style={{ padding: 12 }}><Alert tone="err" action={<button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void load(); }}>다시 시도</button>}>{state.error}</Alert></div>
        )}
        {!state.loading && !state.error && state.list.length === 0 && (
          <div style={{ padding: 12 }}><Empty title="지정된 운영진이 없습니다">지금은 전체 관리자(CEO · ADMIN)만 운영할 수 있습니다.</Empty></div>
        )}
        {state.list.map((s) => (
          <div key={s.user_id} className="fa-li" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span className="fa-nm" style={{ fontSize: 15 }}>{s.nickname ?? '(닉네임 없음)'}</span>
              <span className="fa-hint">{fmtTime(s.granted_at)} 지정</span>
            </span>
            <span className="fa-row">
              <Tag tone={s.role === 'admin' ? 'navy' : 'ok'}>{STAFF_ROLE_LABEL[s.role]}</Tag>
              {isFull && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => setRevoke(s)} disabled={busy}>해제</button>}
            </span>
          </div>
        ))}
      </section>
      {isFull && <button type="button" className="fa-btn fa-btn--p fa-btn--big" onClick={() => setGrant(true)}>+ 운영진 지정</button>}
      <p className="fa-muted">행사 권한은 이 행사에만 적용됩니다. 다른 행사 · KDK · TEYEON OPEN 권한과 무관하며, 기존 앱 역할은 바뀌지 않습니다.</p>
      {grant && <GrantSheet eventId={payload.event.id} staff={state.list} onClose={() => setGrant(false)} onDone={done} />}
      {revoke && (
        <ConfirmModal title="운영진 권한을 해제합니다" danger busy={busy} confirmLabel="권한 해제"
          rows={[['운영진', revoke.nickname ?? '(닉네임 없음)'], ['현재 역할', STAFF_ROLE_LABEL[revoke.role]]]}
          onCancel={() => setRevoke(null)} onConfirm={() => { void doRevoke(revoke); }}>
          <p className="fa-muted">해제하면 이 행사 운영 화면을 더 이상 열 수 없습니다.</p>
        </ConfirmModal>
      )}
    </>
  );
}
