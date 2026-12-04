'use client';

// 공개 링크 공유(F7) — 교류전 공개 홈 · 공개 대진표 · 공식 결과.
//   Web Share(공유 시트) → 미지원/거절이면 클립보드 복사 → 복사도 실패하면 주소를 직접 보여 준다.
//   공유 실행 = KDK FINAL REPORT shareOrCopy · 복사 = clubScheduleShare.copyTextSafe(둘 다 기존 코드 · 수정 없음).
//   ⚠ 링크에는 공개 경로만(개인 선택 · 회원 id · 관리자 경로 · 토큰 없음 — lib/friendship/shareLinks).

import React from 'react';
import type { PublicEventPayload } from '@/lib/friendship/types';
import { LINK_LABEL, publicShareData, type PublicLinkKind } from '@/lib/friendship/shareLinks';
import { shareOrCopy, type ShareOutcome } from '@/lib/kdk/finalReport/finalReportShare';
import { copyTextSafe } from '@/lib/clubScheduleShare';

const OUTCOME: Record<ShareOutcome, string | null> = {
  shared: null,
  cancelled: null,
  copied: '링크를 복사했습니다. 카카오톡 대화방에 붙여 넣어 공유하세요.',
  failed: '자동 복사가 되지 않았습니다. 아래 주소를 길게 눌러 복사해 주세요.',
};

export default function ShareLinks({ p, slug, kinds, title = '링크 공유' }: { p: PublicEventPayload; slug: string; kinds: PublicLinkKind[]; title?: string }) {
  const [origin, setOrigin] = React.useState('');
  const [busy, setBusy] = React.useState<PublicLinkKind | null>(null);
  const [res, setRes] = React.useState<{ kind: PublicLinkKind; outcome: ShareOutcome; url: string } | null>(null);
  React.useEffect(() => { setOrigin(window.location.origin); }, []);
  React.useEffect(() => { if (!res || res.outcome === 'failed') return undefined; const t = setTimeout(() => setRes(null), 5000); return () => clearTimeout(t); }, [res]);

  const run = async (kind: PublicLinkKind, preferCopy: boolean) => {
    if (busy) return;
    const data = publicShareData(origin || window.location.origin, slug, p.event.title, kind);
    if (!data) return;
    setBusy(kind);
    try {
      const outcome = await shareOrCopy(data, typeof navigator !== 'undefined' ? navigator : null, copyTextSafe, { preferCopy });
      setRes({ kind, outcome, url: data.url });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="fp-card" aria-label={title} data-share-links>
      <div className="fp-sec"><h2>{title}</h2><small>로그인 없이 열리는 공개 주소</small></div>
      {kinds.map((k) => (
        <div key={k} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto auto', gap: 6, alignItems: 'center' }} data-share-kind={k}>
          <span style={{ fontWeight: 800, fontSize: 14, minWidth: 0 }}>{LINK_LABEL[k]}</span>
          <button type="button" className="fp-btn fp-btn--sm" disabled={!!busy} onClick={() => { void run(k, true); }} aria-label={`${LINK_LABEL[k]} 링크 복사`}>링크 복사</button>
          <button type="button" className="fp-btn fp-btn--sm fp-btn--gold" disabled={!!busy} onClick={() => { void run(k, false); }} aria-label={`${LINK_LABEL[k]} 공유`}>공유</button>
        </div>
      ))}
      {res && OUTCOME[res.outcome] && (
        <p role="status" className={`fp-alert${res.outcome === 'failed' ? ' fp-alert--err' : ' fp-alert--info'}`} style={{ margin: 0 }}>
          {OUTCOME[res.outcome]}
          {res.outcome === 'failed' && <span data-share-url style={{ display: 'block', marginTop: 6, overflowWrap: 'anywhere', userSelect: 'all', fontFamily: 'monospace' }}>{res.url}</span>}
        </p>
      )}
    </section>
  );
}
