'use client';

// /admin/friendship/new — 교류전 행사 생성(CEO/ADMIN · friendship_create_event 는 slug · 제목만 받는다).
//   흐름: ① create_event(slug, title) → ② 행사 조회(version) → ③ update_event(날짜 · 시작 시각 · 장소 · 안내 문구)
//   ⚠ 중복 생성 방지: 버튼 1회만 · 쓰기 자동 재시도 없음 · 응답 유실 / slug_taken 이면 같은 주소로 조회해 '이미 만들어졌는지' 확인.
//   ⚠ '확정 정보 채우기'는 입력칸만 채운다(DB 저장 아님). 실제 생성은 ‘행사 만들기’를 눌러야 한다.

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createFriendshipEvent, fetchAdminFriendshipEvent, updateFriendshipEvent } from '@/lib/friendship/adminService';
import { seoulDateTimeToIso } from '@/lib/friendship/eventRules';
import { checkSlug, FM2026_PREFILL, normalizeSlugInput } from '@/lib/friendship/adminConsole';
import type { FriendshipEventPatch } from '@/lib/friendship/types';
import { FaStyleTag } from './FaShell';
import { Alert, Spinner } from './ui';

type Phase = 'idle' | 'creating' | 'details' | 'checking';

export default function CreateEventView() {
  const router = useRouter();
  const [title, setTitle] = React.useState('');
  const [slug, setSlug] = React.useState('');
  const [date, setDate] = React.useState('');
  const [time, setTime] = React.useState('');
  const [venue, setVenue] = React.useState('');
  const [phase, setPhase] = React.useState<Phase>('idle');
  const [msg, setMsg] = React.useState<{ tone: 'err' | 'warn' | 'info' | 'ok'; text: string; href?: string } | null>(null);
  const lock = React.useRef(false);

  const slugCheck = checkSlug(slug);
  const titleOk = title.trim().length >= 1 && title.trim().length <= 120;
  const timeErr = time && !date ? '시작 시각을 넣으려면 날짜가 필요합니다' : time && date && !seoulDateTimeToIso(date, time) ? '시각 형식이 올바르지 않습니다' : null;
  const canSubmit = titleOk && slugCheck.ok && !timeErr && phase === 'idle';

  const fill = () => {
    setTitle(FM2026_PREFILL.title); setSlug(FM2026_PREFILL.slug); setDate(FM2026_PREFILL.date); setTime(FM2026_PREFILL.time); setVenue(FM2026_PREFILL.venue);
    setMsg({ tone: 'info', text: '확정 정보로 입력칸을 채웠습니다. 아직 저장되지 않았습니다 — 확인한 뒤 ‘행사 만들기’를 눌러 주세요.' });
  };

  /** 생성 뒤 상세 정보 저장(행사 버전이 필요해 한 번 조회한다). 실패해도 행사는 이미 있다 → 설정 화면으로 안내. */
  const saveDetails = async (s: string) => {
    setPhase('details');
    const patch: FriendshipEventPatch = {};
    if (date) patch.event_date = date;
    if (date && time) patch.starts_at = seoulDateTimeToIso(date, time);
    if (venue.trim()) patch.venue = venue.trim();
    if (!Object.keys(patch).length) { router.push(`/admin/friendship/${s}`); return; }
    const got = await fetchAdminFriendshipEvent(s);
    if (!got.ok || !got.data) {
      setPhase('idle'); lock.current = false;
      setMsg({ tone: 'warn', text: '행사는 만들어졌지만 날짜 · 장소를 저장하지 못했습니다. 행사 설정에서 입력해 주세요.', href: `/admin/friendship/${s}/settings` });
      return;
    }
    const u = await updateFriendshipEvent({ eventId: got.data.event.id, patch, expectedVersion: got.data.event.version });
    if (!u.ok) {
      setPhase('idle'); lock.current = false;
      setMsg({ tone: 'warn', text: `행사는 만들어졌지만 날짜 · 장소 저장에 실패했습니다(${u.error.message}). 행사 설정에서 확인해 주세요.`, href: `/admin/friendship/${s}/settings` });
      return;
    }
    router.push(`/admin/friendship/${s}`);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || lock.current || !slugCheck.ok) return;
    lock.current = true;
    setMsg(null);
    setPhase('creating');
    const s = slugCheck.slug;
    const r = await createFriendshipEvent({ slug: s, title: title.trim() });
    if (r.ok) { await saveDetails(s); return; }
    if (r.error.reason === 'slug_taken' || r.error.verifyByRefetch) {
      // 같은 주소 행사가 이미 있는지(내 요청이 반영됐는지 포함) 확인 — 다시 만들지 않는다.
      setPhase('checking');
      const got = await fetchAdminFriendshipEvent(s);
      setPhase('idle'); lock.current = false;
      if (got.ok && got.data) {
        const mine = got.data.event.title === title.trim() && !got.data.event.event_date;
        setMsg({
          tone: mine ? 'ok' : 'warn',
          text: mine ? '행사가 만들어진 것을 확인했습니다(응답만 늦었거나 이미 만든 행사). 이어서 설정을 입력해 주세요.'
            : `‘${s}’ 주소의 행사가 이미 있습니다(${got.data.event.title}). 다른 주소를 쓰거나 기존 행사를 열어 주세요.`,
          href: `/admin/friendship/${s}${mine ? '/settings' : ''}`,
        });
        return;
      }
      if (r.error.reason === 'slug_taken') {
        setMsg({ tone: 'warn', text: `‘${s}’ 주소는 이미 쓰이고 있습니다(내가 열 수 없는 행사). 다른 주소를 써 주세요.` });
        return;
      }
      setMsg({ tone: 'err', text: '응답을 받지 못했고, 같은 주소의 행사도 확인되지 않았습니다. 행사는 만들어지지 않은 것으로 보입니다. 연결을 확인한 뒤 다시 시도해 주세요.' });
      return;
    }
    setPhase('idle'); lock.current = false;
    setMsg({ tone: r.error.kind === 'forbidden' ? 'warn' : 'err', text: r.error.message });
  };

  const busy = phase !== 'idle';
  return (
    <div className="fa-root" style={{ minHeight: 0, background: 'transparent' }}>
      <FaStyleTag />
      <form className="fa-main" style={{ padding: 0, maxWidth: 720, marginLeft: 0 }} onSubmit={submit}>
        <div className="fa-between">
          <div style={{ minWidth: 0 }}>
            <Link href="/admin/friendship" className="fa-hint">← 교류전 행사</Link>
            <h1 style={{ margin: '4px 0 0', fontSize: 22, fontWeight: 900 }}>새 교류전 행사</h1>
          </div>
          <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={fill} disabled={busy}>확정 정보 채우기</button>
        </div>
        {msg && (
          <Alert tone={msg.tone} live action={msg.href ? <Link className="fa-btn fa-btn--s fa-btn--sm" href={msg.href}>열기</Link> : undefined}>{msg.text}</Alert>
        )}
        <section className="fa-card fa-stack">
          <label className="fa-fld"><span className="fa-lab">행사명</span>
            <input className="fa-inp" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
          </label>
          <label className="fa-fld"><span className="fa-lab">행사 주소(slug) <span style={{ fontWeight: 600, color: 'var(--fa-text-3)' }}>· 공개 링크 · 관리 경로에 쓰임 · 만든 뒤 바꿀 수 없음</span></span>
            <input className={`fa-inp${slug && !slugCheck.ok ? ' fa-inp--err' : ''}`} value={slug} maxLength={60} onChange={(e) => setSlug(e.target.value)} disabled={busy}
              autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="영문 소문자 · 숫자 · 하이픈" />
            {slug && normalizeSlugInput(slug) !== slug && <span className="fa-hint">저장될 주소: {normalizeSlugInput(slug)}</span>}
            {slug && !slugCheck.ok && <span className="fa-err-text">{slugCheck.message}</span>}
          </label>
          <div className="fa-grid2">
            <label className="fa-fld"><span className="fa-lab">날짜</span><input className="fa-inp" type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={busy} /></label>
            <label className="fa-fld"><span className="fa-lab">시작 시각(서울)</span><input className={`fa-inp${timeErr ? ' fa-inp--err' : ''}`} type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={busy} /></label>
          </div>
          {timeErr && <span className="fa-err-text">{timeErr}</span>}
          <label className="fa-fld"><span className="fa-lab">장소</span><input className="fa-inp" value={venue} maxLength={200} onChange={(e) => setVenue(e.target.value)} disabled={busy} /></label>
          <p className="fa-muted">참가 클럽 · 운영 방식 · 코트 · 승리 점수 · 동점 처리 · 클럽 스코어는 만든 뒤 행사 설정에서 정합니다(기본값을 미리 정하지 않음). 새 행사는 ‘준비’ 상태로 공개 화면에 보이지 않습니다.</p>
        </section>
        <button type="submit" className="fa-btn fa-btn--p fa-btn--big" disabled={!canSubmit}>
          {busy && <Spinner />}{phase === 'creating' ? '만드는 중 · 다시 누르지 마세요' : phase === 'details' ? '날짜 · 장소 저장 중' : phase === 'checking' ? '생성 여부 확인 중' : '행사 만들기'}
        </button>
      </form>
    </div>
  );
}
