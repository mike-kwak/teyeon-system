'use client';

// F8 Signature Intro — 공개 교류전 홈(/tournaments/friendship/[slug]) 첫 진입에서만 약 1.6초.
//   · TEYEON × MINAMZ 로고(같은 크기 · 공식 파일 그대로) · FRIENDSHIP MATCH {행사 연도} · TWO CLUBS. ONE COURT.
//   · fade-in → 유지 → fade-out 만(네온 · 회전 · 글리치 없음). 화면을 누르면 바로 닫힌다.
//   · 같은 행사는 이 탭(sessionStorage)에서 한 번만 — 메뉴 이동 · 새로고침마다 반복하지 않는다.
//   · MY MATCH · LIVE · DRAW 직접 링크에는 나오지 않는다(홈 화면에서만 그린다).
//   · 움직임 줄이기(prefers-reduced-motion) 설정이면 재생하지 않는다.
//   · 데이터를 받은 뒤(HomeView)에만 그린다 → 조회 오류 · 공개 불가 안내를 가리지 않는다.
//   · 앱 Splash 는 /tournaments/** 에서 이미 숨겨져 겹치지 않는다.

import React from 'react';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { clubLogo, orderedClubs } from './PublicKit';

export const INTRO_KEY_PREFIX = 'teyeon.friendship.intro.v1:';
export const INTRO_MS = 1600;

const CSS = `
.fp-intro{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;
  background:radial-gradient(120% 80% at 50% 0%,#14233C 0%,#0B1424 62%);color:#fff;text-align:center;cursor:pointer;
  animation:fp-intro-fade ${INTRO_MS}ms ease-in-out both}
.fp-intro::before,.fp-intro::after{content:"";position:absolute;top:0;bottom:0;width:34%;opacity:.8;pointer-events:none}
.fp-intro::before{left:0;background:linear-gradient(160deg,#3373F2,#1B4BC2);clip-path:polygon(0 0,60% 0,22% 100%,0 100%)}
.fp-intro::after{right:0;background:linear-gradient(200deg,#CB5520,#C24E19 45%,#632D19);clip-path:polygon(40% 0,100% 0,100% 100%,78% 100%)}
.fp-intro>*{position:relative;z-index:1}
.fp-intro-logos{display:flex;align-items:center;gap:18px}
.fp-intro-logos span.l{width:96px;height:96px;background:#fff;border-radius:20px;display:flex;align-items:center;justify-content:center;padding:8px;box-shadow:0 14px 30px rgba(0,0,0,.35)}
.fp-intro-logos img{width:100%;height:100%;object-fit:contain}
.fp-intro-logos b{font-family:var(--fm-num);font-size:40px;color:#E6C14E;font-weight:700}
.fp-intro-t{margin:0;font-family:var(--fm-num);font-weight:800;font-size:30px;letter-spacing:.14em;line-height:1.1}
.fp-intro-t em{font-style:normal;color:#E6C14E}
.fp-intro-s{margin:0;font-family:var(--fm-num);font-weight:700;font-size:15px;letter-spacing:.24em;color:#C9D6EA}
@keyframes fp-intro-fade{0%{opacity:0}22%{opacity:1}75%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion: reduce){.fp-intro{display:none}}
`;

export function introYear(date: string | null | undefined): string | null {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(String(date ?? ''));
  return m ? m[1] : null;
}

export default function SignatureIntro({ p }: { p: PublicEventPayload }) {
  const [show, setShow] = React.useState(false);
  const key = INTRO_KEY_PREFIX + (p.event.event_id ?? `slug:${p.event.slug}`);
  React.useLayoutEffect(() => {
    let reduce = false;
    try { reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false; } catch { /* noop */ }
    if (reduce) return undefined;
    try {
      if (sessionStorage.getItem(key)) return undefined;
      sessionStorage.setItem(key, '1');
    } catch { /* 저장소를 못 쓰면 이번만 보여 준다 */ }
    setShow(true);
    const t = setTimeout(() => setShow(false), INTRO_MS);
    return () => clearTimeout(t);
  }, [key]);
  if (!show) return null;
  const clubs = orderedClubs(p.clubs).slice(0, 2);
  const year = introYear(p.event.event_date);
  return (
    <div className="fp-intro" data-fp-intro role="presentation" onClick={() => setShow(false)}>
      <style>{CSS}</style>
      <div className="fp-intro-logos">
        {clubs.map((c, i) => {
          const src = clubLogo(c);
          return (
            <React.Fragment key={c.code}>
              {i === 1 && <b aria-hidden>×</b>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <span className="l">{src ? <img src={src} alt={c.name} /> : <strong style={{ color: '#0B1424' }}>{c.name}</strong>}</span>
            </React.Fragment>
          );
        })}
      </div>
      <p className="fp-intro-t">FRIENDSHIP MATCH{year && <> <em>{year}</em></>}</p>
      <p className="fp-intro-s">TWO CLUBS. ONE COURT.</p>
    </div>
  );
}
