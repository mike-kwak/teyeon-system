'use client';

// FRIENDSHIP 운영 콘솔 공통 UI(D4 컴포넌트 단위: FaAlert · FaLock · FaConfirmModal · FsPlayerToken 라이트판 등).
//   스타일 = faStyles.ts(.fa-root 범위). 아이콘은 D4 원본 SVG 를 그대로 옮겼다(lucide 의존 없음).

import React from 'react';
import type { FriendshipStarLevel } from '@/lib/friendship/types';
import { clubBadge } from '@/lib/friendship/publicModel';

// ─── 아이콘(D4 원본) ────────────────────────────────────────────────────────
export const IcBack = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
);
export const IcLock = ({ c = '#B45309', s = 14 }: { c?: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="1" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
);
export const IcOk = ({ c = '#047857' }: { c?: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}><circle cx="12" cy="12" r="9.5" /><path d="M7.5 12.5l3 3 6-6.5" /></svg>
);
export const IcErr = ({ c = '#B91C1C' }: { c?: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.6" strokeLinecap="round" aria-hidden="true" style={{ flex: 'none' }}><circle cx="12" cy="12" r="9.5" /><path d="M12 7v6.5M12 16.5v.5" /></svg>
);
export const IcInfo = ({ c = '#1D4ED8' }: { c?: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.6" strokeLinecap="round" aria-hidden="true" style={{ flex: 'none' }}><circle cx="12" cy="12" r="9.5" /><path d="M12 11v6M12 7.5v.5" /></svg>
);
export const IcRefresh = ({ c = '#0F1B33' }: { c?: string }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></svg>
);
export const IcChev = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="2.6" strokeLinecap="square" aria-hidden="true" style={{ flex: 'none' }}><path d="M9 5l7 7-7 7" /></svg>
);
export const IcX = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
);

// ─── 알림 · 태그 · 잠금 ─────────────────────────────────────────────────────
export type Tone = 'ok' | 'warn' | 'err' | 'info';
export function Alert({ tone, children, live, action }: { tone: Tone; children: React.ReactNode; live?: boolean; action?: React.ReactNode }) {
  const icon = tone === 'ok' ? <IcOk /> : tone === 'err' ? <IcErr /> : tone === 'warn' ? <IcErr c="#B45309" /> : <IcInfo />;
  return (
    <div className={`fa-alert fa-a-${tone}`} role={live ? (tone === 'err' ? 'alert' : 'status') : undefined}>
      {icon}
      <span style={{ flex: 1 }}>{children}</span>
      {action}
    </div>
  );
}
export function Tag({ tone = 'mute', children }: { tone?: 'ok' | 'warn' | 'err' | 'info' | 'mute' | 'live' | 'navy'; children: React.ReactNode }) {
  return <span className={`fa-tag fa-t-${tone}`}>{children}</span>;
}
export function LockLine({ children }: { children: React.ReactNode }) {
  return (
    <div className="fa-alert fa-a-warn" style={{ padding: '10px 12px' }}>
      <IcLock s={18} />
      <span>{children}</span>
    </div>
  );
}
export function Spinner({ dark }: { dark?: boolean }) {
  return <span className={`fa-spin${dark ? ' fa-spin--dark' : ''}`} aria-hidden="true" />;
}

// ─── 선수 표시(TY/MN 배지 + 소속색 이름 + 골드 별) ─────────────────────────────
//   색만으로 소속을 구분하지 않는다(배지 항상 함께). 이름 잘림 금지(keep-all · anywhere).
//   배지 글자는 공개 화면과 같은 단일 정의(publicModel.clubBadge)를 쓴다.
export function clubTone(code: string | null | undefined): { name: string; badge: string; key: string } {
  if (code === 'MINAMZ') return { name: 'var(--fa-mz-name)', badge: 'var(--fa-mz-badge)', key: clubBadge(code) };
  if (code === 'TEYEON') return { name: 'var(--fa-ty-name)', badge: 'var(--fa-ty-badge)', key: clubBadge(code) };
  return { name: 'var(--fa-text)', badge: 'var(--fa-text-3)', key: (code || '?').slice(0, 2).toUpperCase() };
}
export const starText = (s: FriendshipStarLevel | number | null | undefined) => (s === 2 ? '★★' : s === 1 ? '★' : '');
export function PlayerToken({ name, clubCode, stars, size = 16, dim }: { name: string; clubCode: string | null; stars?: FriendshipStarLevel | number; size?: number; dim?: boolean }) {
  const t = clubTone(clubCode);
  return (
    <span className="fa-pl" style={dim ? { opacity: 0.6 } : undefined}>
      <span className="fa-bd" style={{ color: t.badge, borderColor: t.badge }}>{t.key}</span>
      <span className="fa-nm" style={{ fontSize: size, color: t.name }}>{name}</span>
      {starText(stars ?? 0) && <span className="fa-st" aria-label={stars === 2 ? '별 2개' : '별 1개'}>{starText(stars ?? 0)}</span>}
    </span>
  );
}

// ─── 빈 상태 · 오류 · 로딩 ──────────────────────────────────────────────────
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="fa-empty">
      <h2>{title}</h2>
      {children && <p className="fa-muted">{children}</p>}
      {action}
    </div>
  );
}
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="fa-stack" aria-busy="true" aria-label="불러오는 중">
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="fa-skel" style={{ height: i === 0 ? 120 : 72 }} />)}
    </div>
  );
}

// ─── 시트 · 확인 모달(FaConfirmModal) ───────────────────────────────────────
export function Sheet({ title, onClose, children, label }: { title: string; onClose: () => void; children: React.ReactNode; label?: string }) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="fa-overlay" onClick={onClose}>
      <div className="fa-sheet" role="dialog" aria-modal="true" aria-label={label ?? title} onClick={(e) => e.stopPropagation()}>
        <div className="fa-between">
          <h2 className="fa-ct">{title}</h2>
          <button type="button" className="fa-ib" aria-label="닫기" onClick={onClose} style={{ width: 44, height: 44, color: 'var(--fa-text)' }}><IcX /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal(props: {
  title: string;
  children?: React.ReactNode;
  rows?: Array<[string, React.ReactNode]>;
  confirmLabel: string;
  danger?: boolean;
  /** 위험 작업: 이 단어를 입력해야 확인 버튼이 열린다. */
  typeWord?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = React.useState('');
  const ready = !props.typeWord || typed.trim() === props.typeWord;
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !props.busy) props.onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);
  return (
    <div className="fa-overlay fa-overlay--center" onClick={() => { if (!props.busy) props.onCancel(); }}>
      <div className="fa-modal" role="dialog" aria-modal="true" aria-label={props.title} onClick={(e) => e.stopPropagation()}>
        <h2 className="fa-ct" style={{ fontSize: 20 }}>{props.danger ? <IcErr /> : <IcInfo />} {props.title}</h2>
        {props.rows && (
          <table className="fa-tb"><tbody>
            {props.rows.map(([k, v]) => <tr key={k}><td>{k}</td><td style={{ textAlign: 'right', fontWeight: 900 }}>{v}</td></tr>)}
          </tbody></table>
        )}
        {props.children}
        {props.typeWord && (
          <label className="fa-fld">
            <span className="fa-lab">확인을 위해 <b style={{ color: 'var(--fa-err)' }}>{props.typeWord}</b>(이)라고 입력</span>
            <input className="fa-inp" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" disabled={props.busy} />
          </label>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
          <button type="button" className="fa-btn fa-btn--s" onClick={props.onCancel} disabled={props.busy}>취소</button>
          <button type="button" className={`fa-btn ${props.danger ? 'fa-btn--d' : 'fa-btn--p'}`} onClick={props.onConfirm} disabled={!ready || props.busy}>
            {props.busy && <Spinner />}{props.busy ? '처리 중 · 다시 누르지 마세요' : props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 라디오 묶음(D4 RADIO). */
export function RadioList<T extends string>(props: {
  label: string;
  value: T | null;
  options: Array<{ value: T; title: string; sub?: string }>;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={props.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={props.value === o.value} className="fa-opt"
          disabled={props.disabled} onClick={() => props.onChange(o.value)}>
          <span className="fa-dot" />
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={{ fontSize: 15, fontWeight: 800 }}>{o.title}</span>
            {o.sub && <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fa-text-3)' }}>{o.sub}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
