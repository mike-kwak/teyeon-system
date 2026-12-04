'use client';

// 공식 결과 이미지 공유(F7) — 종료(finished) · 보관(archived) 행사만. 진행 중으로 돌아가면 숨기고 미리보기를 지운다.
//   · 이미지 = lib/friendship/resultImage(1080×1350 · 전체 20명씩 · 조별 따로 · 서버 순위 그대로).
//   · 저장 = KDK downloadImageBlob · 이미지 공유 = Web Share(파일) — KDK SPOTLIGHT 포스터와 같은 순서(미지원이면 저장 안내).
//   · 만드는 중 중복 실행 막음 · 실패해도 결과 화면은 그대로 · 결과가 바뀌면(정정 · 상태 · 버전) 미리보기 무효화.
//   · 서버 저장 · Storage 업로드 없음(기기 안에서만 만든다).

import React from 'react';
import type { PublicEventPayload } from '@/lib/friendship/types';
import {
  canExportFinal, loadLogo, planResultImages, renderResultImageBlob, resultSnapshotKey, waitForFonts, type ResultImagePage,
} from '@/lib/friendship/resultImage';
import { clubSide } from '@/lib/friendship/publicModel';
import { downloadImageBlob } from '@/lib/kdk/resultImage';
import { orderedClubs, STATIC_LOGO } from './PublicKit';

interface Made { page: ResultImagePage; blob: Blob; url: string }
type ShareFile = ShareData & { files?: File[] };

export default function ResultShare({ p }: { p: PublicEventPayload }) {
  const final = canExportFinal(p.event.status);
  const key = resultSnapshotKey(p);
  const [made, setMade] = React.useState<Made[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<{ tone: 'info' | 'err'; text: string } | null>(null);
  const keyRef = React.useRef(key);
  const busyRef = React.useRef(false);
  const madeRef = React.useRef<Made[]>([]);
  madeRef.current = made;

  // 결과 · 상태가 바뀌면 이전 미리보기는 공식 결과가 아니다 → 지운다(이미 저장한 외부 파일은 회수할 수 없음).
  React.useEffect(() => {
    if (keyRef.current === key) return;
    keyRef.current = key;
    if (madeRef.current.length) {
      madeRef.current.forEach((m) => URL.revokeObjectURL(m.url));
      setMade([]);
      setNote({ tone: 'info', text: final ? '결과가 바뀌어 이전 이미지를 지웠습니다. 다시 만들어 주세요.' : '행사가 다시 진행 중이라 결과 이미지를 지웠습니다.' });
    }
  }, [key, final]);
  React.useEffect(() => () => { madeRef.current.forEach((m) => URL.revokeObjectURL(m.url)); }, []);

  const plan = React.useMemo(() => planResultImages(p), [p]);
  if (!final) return null;

  const generate = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNote(null);
    const startKey = keyRef.current;
    const out: Made[] = [];
    try {
      await waitForFonts();
      const clubs = orderedClubs(p.clubs).slice(0, 2);
      const logos = new Map<string, HTMLImageElement | null>();
      for (const c of clubs) {
        const side = clubSide(c.code);
        const fallback = side === 'other' ? null : STATIC_LOGO[side];
        logos.set(c.code, (c.logo_url ? await loadLogo(c.logo_url) : null) ?? await loadLogo(fallback));
      }
      for (const page of plan) {
        const blob = await renderResultImageBlob(p, page, clubs, { logos });
        out.push({ page, blob, url: URL.createObjectURL(blob) });
      }
      if (keyRef.current !== startKey) { out.forEach((m) => URL.revokeObjectURL(m.url)); setNote({ tone: 'info', text: '만드는 동안 결과가 바뀌었습니다. 다시 만들어 주세요.' }); return; }
      madeRef.current.forEach((m) => URL.revokeObjectURL(m.url));
      setMade(out);
    } catch {
      out.forEach((m) => URL.revokeObjectURL(m.url));
      setNote({ tone: 'err', text: '이미지를 만들지 못했습니다. 화면의 결과는 그대로입니다. 잠시 뒤 다시 시도해 주세요.' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const shareOne = async (m: Made) => {
    const file = new File([m.blob], m.page.fileName, { type: 'image/png' });
    const data: ShareFile = { files: [file], title: `${p.event.title} · ${m.page.heading}`, text: 'TEYEON × MINAMZ 공식 결과' };
    const nav = navigator as Navigator & { canShare?: (d?: ShareFile) => boolean };
    if (typeof nav.share !== 'function' || (nav.canShare && !nav.canShare(data))) {
      setNote({ tone: 'info', text: '이 브라우저는 이미지 바로 공유를 지원하지 않습니다. ‘저장’ 후 카카오톡에서 사진으로 보내 주세요.' });
      return;
    }
    try { await nav.share(data); } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') setNote({ tone: 'info', text: '공유하지 못했습니다. ‘저장’ 후 카카오톡에서 사진으로 보내 주세요.' });
    }
  };
  const save = (m: Made) => {
    try { downloadImageBlob(m.blob, m.page.fileName); setNote({ tone: 'info', text: '저장을 요청했습니다. 저장되지 않으면(카카오톡 · 일부 앱 안 브라우저) 미리보기 이미지를 길게 눌러 저장하세요.' }); }
    catch { setNote({ tone: 'err', text: '저장하지 못했습니다. 미리보기 이미지를 길게 눌러 저장해 주세요.' }); }
  };

  const groups = plan.filter((x) => x.scope !== 'ALL').length;
  return (
    <section className="fp-card" aria-label="공식 결과 이미지" data-result-share>
      <div className="fp-sec"><h2>공식 결과 이미지</h2><small>1080×1350 · {plan.length}장{groups ? ' · 조별 포함' : ''}</small></div>
      <p className="fp-muted" style={{ margin: 0 }}>서버 공식 순위 그대로 만든 이미지입니다. 이 기기에서만 만들고 서버에 올리지 않습니다.</p>
      <button type="button" className="fp-btn fp-btn--gold fp-btn--block" disabled={busy || !plan.length} aria-busy={busy} onClick={() => { void generate(); }} data-result-generate>
        {busy ? '이미지 만드는 중…' : made.length ? '다시 만들기' : '결과 이미지 만들기'}
      </button>
      {note && <p role="status" className={`fp-alert ${note.tone === 'err' ? 'fp-alert--err' : 'fp-alert--info'}`} style={{ margin: 0 }} data-result-note>{note.text}</p>}
      {made.map((m) => (
        <figure key={m.page.key} style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }} data-result-image={m.page.key}>
          <figcaption style={{ fontWeight: 900, fontSize: 14 }}>{m.page.heading}{m.page.pages > 1 ? ` ${m.page.page}/${m.page.pages}` : ''} <span className="fp-muted" style={{ fontSize: 12 }}>· {m.page.rows.length}명</span></figcaption>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.url} alt={`${p.event.title} ${m.page.heading} ${m.page.page}/${m.page.pages}`} width={1080} height={1350} style={{ width: '100%', height: 'auto', border: '1px solid var(--fm-line-strong)', background: '#FFFFFF' }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button type="button" className="fp-btn fp-btn--sm" onClick={() => save(m)}>저장</button>
            <button type="button" className="fp-btn fp-btn--sm" onClick={() => { void shareOne(m); }}>이미지 공유</button>
          </div>
        </figure>
      ))}
    </section>
  );
}
