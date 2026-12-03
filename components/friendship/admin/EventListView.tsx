'use client';

// /admin/friendship — 교류전 행사 열기(CEO/ADMIN · Admin shell 안).
//   ⚠ 행사 목록을 조회하는 RPC 가 DB 에 없다(F1 · F1.1 계약). 테이블 직접 조회는 차단돼 있고 우회하지 않는다.
//     → '행사 주소로 열기' + '이 기기에서 최근 연 행사'(localStorage)로 대신한다. 서버 목록 RPC 는 후속 SQL 후보.
//   ⚠ 가짜 · 예시 행사를 보여 주지 않는다.

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { checkSlug, normalizeSlugInput, parseRecentEvents, RECENT_EVENTS_KEY, type RecentEvent } from '@/lib/friendship/adminConsole';
import { FaStyleTag } from './FaShell';
import { Alert, Empty } from './ui';

export default function EventListView() {
  const router = useRouter();
  const [recent, setRecent] = React.useState<RecentEvent[] | null>(null);
  const [slug, setSlug] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    try { setRecent(parseRecentEvents(window.localStorage.getItem(RECENT_EVENTS_KEY))); } catch { setRecent([]); }
  }, []);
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
  return (
    <div className="fa-root" style={{ minHeight: 0, background: 'transparent' }}>
      <FaStyleTag />
      <div className="fa-main" style={{ padding: 0, maxWidth: 720, marginLeft: 0 }}>
        <div className="fa-between">
          <div style={{ minWidth: 0 }}>
            <p className="fa-num" style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '.2em', color: 'var(--fa-text-3)' }}>FRIENDSHIP MATCH</p>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>클럽 교류전</h1>
          </div>
          <Link className="fa-btn fa-btn--p" href="/admin/friendship/new">+ 새 행사</Link>
        </div>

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

        <section className="fa-card fa-stack">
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
        <Alert tone="info">
          전체 행사 목록은 서버 목록 기능이 준비되면 제공됩니다. 지금은 이 기기에서 열었던 행사만 보입니다(다른 기기 · 다른 운영자와 공유되지 않음).
          행사별 운영진에게는 <b>/admin/friendship/행사주소</b> 링크를 전달해 주세요.
        </Alert>
      </div>
    </div>
  );
}
