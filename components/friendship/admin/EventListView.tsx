'use client';

// /admin/friendship — 교류전 행사 목록 · 열기.
//   F1.2: 서버 목록 RPC friendship_list_admin_events 로 권한별 목록을 받는다.
//     · CEO/ADMIN: 전체 행사(Admin shell 안) · '+ 새 행사' 버튼
//     · 행사 운영진(admin · scorer): 자기 행사만(교류전 화면만 · 다른 관리자 메뉴 없음) · 새 행사 버튼 없음
//     · 운영진 아닌 회원: forbidden → 안내만(행사 정보 없음)
//   운영 SQL 이 아직 F1.1(목록 RPC 없음 · PGRST202)이면 기존 방식으로 대체한다: '행사 주소로 열기' + '이 기기에서 최근 연 행사'.
//   ⚠ 가짜 · 예시 행사를 보여 주지 않는다. 테이블 직접 조회 없음(RPC 만).

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { isFullAdminRole } from '@/lib/admin/adminAccess';
import { checkSlug, normalizeSlugInput, parseRecentEvents, RECENT_EVENTS_KEY, type RecentEvent } from '@/lib/friendship/adminConsole';
import { isMissingRpcError, listFriendshipAdminEvents } from '@/lib/friendship/adminService';
import { FRIENDSHIP_STATUS_LABEL, formatSeoulTime } from '@/lib/friendship/eventRules';
import type { AdminEventListItem, FriendshipError } from '@/lib/friendship/types';
import { FaHeader, FaStyleTag } from './FaShell';
import { Alert, Empty, Skeleton, Tag } from './ui';

type ListState =
  | { phase: 'loading' }
  | { phase: 'ready'; events: AdminEventListItem[]; full: boolean }
  | { phase: 'forbidden' }
  | { phase: 'unsupported' }
  | { phase: 'error'; error: FriendshipError };

const STATUS_TONE: Record<string, 'mute' | 'info' | 'live' | 'navy'> = {
  draft: 'mute', roster: 'info', draw: 'info', live: 'live', finished: 'navy', archived: 'mute',
};

export default function EventListView() {
  const { role } = useAuth();
  const full = isFullAdminRole(role);
  const router = useRouter();
  const [recent, setRecent] = React.useState<RecentEvent[] | null>(null);
  const [slug, setSlug] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);
  const [list, setList] = React.useState<ListState>({ phase: 'loading' });

  const load = React.useCallback(async () => {
    setList({ phase: 'loading' });
    const r = await listFriendshipAdminEvents();
    if (r.ok) setList({ phase: 'ready', events: r.data.events, full: r.data.is_full_admin });
    else if (isMissingRpcError(r.error)) setList({ phase: 'unsupported' });
    else if (r.error.kind === 'forbidden') setList({ phase: 'forbidden' });
    else setList({ phase: 'error', error: r.error });
  }, []);

  React.useEffect(() => {
    try { setRecent(parseRecentEvents(window.localStorage.getItem(RECENT_EVENTS_KEY))); } catch { setRecent([]); }
    void load();
  }, [load]);

  const open = (e: React.FormEvent) => {
    e.preventDefault();
    const c = checkSlug(slug);
    if (!c.ok) { setErr(c.message); return; }
    router.push(`/admin/friendship/${c.slug}`);
  };
  const forget = () => {
    try { window.localStorage.removeItem(RECENT_EVENTS_KEY); } catch { /* noop */ }
    setRecent([]);
  };

  const showFallback = list.phase === 'unsupported' || list.phase === 'error';
  const body = (
    <>
      <div className="fa-between">
        <div style={{ minWidth: 0 }}>
          <p className="fa-num" style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '.2em', color: 'var(--fa-text-3)' }}>FRIENDSHIP MATCH</p>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>클럽 교류전</h1>
        </div>
        {full && <Link className="fa-btn fa-btn--p" href="/admin/friendship/new">+ 새 행사</Link>}
      </div>

      <section className="fa-card fa-stack" aria-label="행사 목록">
        <div className="fa-between">
          <h2 className="fa-ct">{full ? '교류전 행사' : '내가 운영하는 행사'}</h2>
          {list.phase !== 'loading' && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void load(); }}>새로 고침</button>}
        </div>
        {list.phase === 'loading' && <Skeleton rows={3} />}
        {list.phase === 'ready' && list.events.length === 0 && (
          <Empty title="행사가 없습니다">{full ? '‘+ 새 행사’로 교류전을 만들어 주세요.' : '운영진으로 지정된 행사가 없습니다.'}</Empty>
        )}
        {list.phase === 'ready' && list.events.map((ev) => (
          <Link key={ev.event_id} href={`/admin/friendship/${ev.slug}`} className="fa-li" style={{ border: '1px solid var(--fa-line-soft)', borderRadius: 10 }}>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <b style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{ev.title}</b>
              <span className="fa-hint" style={{ overflowWrap: 'anywhere' }}>
                {ev.event_date ? ev.event_date.replace(/-/g, '.') : '날짜 미정'}
                {ev.starts_at && formatSeoulTime(ev.starts_at) ? ` ${formatSeoulTime(ev.starts_at)}` : ''}
                {ev.venue ? ` · ${ev.venue}` : ''}
              </span>
              <span className="fa-hint">{ev.slug} · {ev.my_role === 'admin' ? (ev.staff_role ? '행사 관리자' : '전체 관리자') : '경기 입력 담당'}</span>
            </span>
            <Tag tone={STATUS_TONE[ev.status] ?? 'mute'}>{FRIENDSHIP_STATUS_LABEL[ev.status] ?? ev.status}</Tag>
          </Link>
        ))}
        {list.phase === 'forbidden' && (
          <Empty title="운영진으로 지정된 교류전 행사가 없습니다" action={<Link className="fa-btn fa-btn--s" href="/">일반 앱으로</Link>}>
            행사 운영진 지정은 CEO · ADMIN 이 합니다. 받은 행사 주소가 있다면 그 링크로 열어 주세요.
          </Empty>
        )}
        {list.phase === 'unsupported' && (
          <Alert tone="info">서버 목록 기능이 아직 적용되지 않았습니다(운영 SQL F1.2 적용 전). 아래 ‘행사 주소로 열기’ · ‘이 기기에서 최근 연 행사’를 이용해 주세요.</Alert>
        )}
        {list.phase === 'error' && (
          <Alert tone="err" action={<button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void load(); }}>다시 시도</button>}>
            행사 목록을 불러오지 못했습니다. {list.error.message}
          </Alert>
        )}
      </section>

      {(full || showFallback) && (
        <form className="fa-card fa-stack" onSubmit={open}>
          <h2 className="fa-ct">행사 주소로 열기</h2>
          <div className="fa-row">
            <input className={`fa-inp${err ? ' fa-inp--err' : ''}`} value={slug} placeholder="예) 행사-주소" aria-label="행사 주소"
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
              onChange={(e) => { setSlug(e.target.value); setErr(null); }} />
            <button type="submit" className="fa-btn fa-btn--s" disabled={!slug.trim()}>열기</button>
          </div>
          {slug && normalizeSlugInput(slug) !== slug && <span className="fa-hint">열 주소: {normalizeSlugInput(slug)}</span>}
          {err && <span className="fa-err-text">{err}</span>}
        </form>
      )}

      {showFallback && (
        <section className="fa-card fa-stack" aria-label="이 기기에서 최근 연 행사">
          <div className="fa-between">
            <h2 className="fa-ct">이 기기에서 최근 연 행사</h2>
            {recent && recent.length > 0 && <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={forget}>목록 지우기</button>}
          </div>
          {recent === null && <p className="fa-muted">불러오는 중…</p>}
          {recent && recent.length === 0 && (
            <Empty title="아직 연 행사가 없습니다">새 행사를 만들거나, 행사 주소로 열면 여기에 표시됩니다.</Empty>
          )}
          {recent && recent.map((r) => (
            <Link key={r.slug} href={`/admin/friendship/${r.slug}`} className="fa-li" style={{ border: '1px solid var(--fa-line-soft)', borderRadius: 10 }}>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <b style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{r.title}</b>
                <span className="fa-hint">{r.slug}</span>
              </span>
              <span className="fa-hint">열기 →</span>
            </Link>
          ))}
        </section>
      )}
    </>
  );

  // 전체 관리자: Admin shell 안(기존과 같음) · 행사 운영진: 교류전 화면만(app/admin/layout 이 shell 을 씌우지 않음)
  if (full) {
    return (
      <div className="fa-root" style={{ minHeight: 0, background: 'transparent' }}>
        <FaStyleTag />
        <div className="fa-main" style={{ padding: 0, maxWidth: 720, marginLeft: 0 }}>{body}</div>
      </div>
    );
  }
  return (
    <div className="fa-root">
      <FaStyleTag />
      <FaHeader title="교류전 행사" backHref="/" backLabel="일반 앱으로" />
      <main className="fa-main">{body}</main>
    </div>
  );
}
