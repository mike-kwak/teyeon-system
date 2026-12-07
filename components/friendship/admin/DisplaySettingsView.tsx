'use client';

// D4-07 전광판 설정(F6) — 모니터마다 열 공개 전광판 URL 을 만든다(쓰기 없음 · 서버 원격 제어 없음 · 새 권한 없음).
//   · 범위 ALL / A / B(실제 그룹이 있을 때만) · 레이아웃 FULL / COURTS / RANKING · 빠른 구성(모니터 1 · 2).
//   · 전광판은 URL 만으로 독립 동작한다 — 여기서 고른 값은 이 기기에만 쓰이고 다른 모니터 · 참가자 화면에 영향이 없다.

import React from 'react';
import { DISPLAY_PRESETS, type DisplayLayout, type DisplayScope } from '@/lib/friendship/displayParams';
import { displayPath } from '@/lib/friendship/displayModel';
import { useConsole } from './ConsoleContext';
import { Alert, Tag } from './ui';

const LAYOUT_TEXT: Record<DisplayLayout, { t: string; d: string }> = {
  FULL: { t: 'FULL', d: '코트 + 대기 경기 + 순위(기본)' },
  COURTS: { t: 'COURTS', d: '코트만 크게' },
  RANKING: { t: 'RANKING', d: '순위만 크게(20명씩 전환)' },
};
const scopeText = (s: DisplayScope) => (s === 'ALL' ? '전체' : `${s}조`);

export default function DisplaySettingsView() {
  const { payload, slug } = useConsole();
  const [scope, setScope] = React.useState<DisplayScope>('ALL');
  const [layout, setLayout] = React.useState<DisplayLayout>('FULL');
  const [copied, setCopied] = React.useState<{ path: string; ok: boolean } | null>(null);
  const [origin, setOrigin] = React.useState('');
  React.useEffect(() => { setOrigin(window.location.origin); }, []);
  React.useEffect(() => { if (!copied) return undefined; const t = setTimeout(() => setCopied(null), 3000); return () => clearTimeout(t); }, [copied]);
  if (!payload) return null;

  const ev = payload.event;
  const groups = Array.from(new Set([
    ...payload.courts.filter((c) => c.active && c.group_label).map((c) => c.group_label as string),
    ...payload.players.filter((x) => x.active && x.group_label).map((x) => x.group_label as string),
  ])).filter((g): g is 'A' | 'B' => g === 'A' || g === 'B').sort();
  const split = ev.ops_mode === 'split' || groups.length > 0;
  const scopes: DisplayScope[] = ['ALL', ...groups];
  const curScope = scopes.includes(scope) ? scope : 'ALL';
  const activeCourts = payload.courts.filter((c) => c.active);
  const courtsOf = (s: DisplayScope) => activeCourts.filter((c) => s === 'ALL' || c.group_label === s || (ev.ops_mode !== 'split' && c.group_label === null)).map((c) => c.court_no).sort((a, b) => a - b);

  // F8 확정(테연배와 같은 역할 분담): 통합 · A/B조 운영 모두 MAIN TV(전체 종합) + SUB MONITOR(전체 코트 전용).
  //   A/B조 범위 전광판은 아래 '직접 설정'에서만(기능 유지 · 기본 구성 아님).
  const presets: Array<{ key: string; title: string; sub: string; scope: DisplayScope; layout: DisplayLayout }> = [
    { key: 'main', title: 'MAIN TV — 전체 종합 전광판', sub: '전체 코트 · 통합 순위 · UP NEXT · 진행 현황', ...DISPLAY_PRESETS.unifiedMain },
    { key: 'sub', title: 'SUB MONITOR — 전체 코트 전용', sub: '전체 코트만 크게(순위 · 대기 없음)', ...DISPLAY_PRESETS.unifiedSub },
  ];

  const copy = async (path: string) => {
    const url = origin + path;
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch {
      try {
        const ta = document.createElement('textarea'); ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); document.body.removeChild(ta);
      } catch { ok = false; }
    }
    setCopied({ path, ok });
  };

  const actions = (path: string, label: string) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6 }}>
      <a className="fa-btn fa-btn--p fa-btn--sm" href={path} aria-label={`${label} 전광판 열기`}>열기</a>
      <a className="fa-btn fa-btn--s fa-btn--sm" href={path} target="_blank" rel="noopener noreferrer" aria-label={`${label} 새 탭에서 열기`}>새 탭</a>
      <button type="button" className="fa-btn fa-btn--s fa-btn--sm" onClick={() => { void copy(path); }} aria-label={`${label} URL 복사`}>URL 복사</button>
    </div>
  );
  const copyNote = (path: string) => copied && copied.path === path && (
    <p role="status" className={copied.ok ? 'fa-hint' : 'fa-err-text'} style={{ margin: 0 }}>{copied.ok ? '복사했습니다. TV 브라우저 주소창에 붙여 넣으세요.' : '복사하지 못했습니다. 아래 주소를 직접 입력해 주세요.'}</p>
  );
  const customPath = displayPath(slug, { scope: curScope, layout });

  return (
    <div className="fa-stack" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {ev.status === 'draft' && <Alert tone="warn">공개 전(초안) 행사는 전광판에 표시되지 않습니다. 명단을 공개하면 WELCOME 화면이 나옵니다.</Alert>}
      <Alert tone="info">
        전광판은 로그인 없이 URL 로 엽니다. 모니터마다 다른 URL 을 열면 서로 영향 없이 따로 동작합니다.
        행사 상태에 따라 WELCOME(시작 전) · LIVE · FINAL(종료 후)로 자동 전환됩니다. TV 에서는 화면을 한 번 눌러 ‘전체화면’ 버튼을 쓰세요.
      </Alert>

      <section className="fa-card" aria-label="빠른 구성" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="fa-between" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <b>빠른 구성</b>
          <Tag tone="navy">{split && groups.length === 2 ? 'A·B조 독립 운영' : '통합 운영'} · 모니터 2대</Tag>
        </div>
        {presets.map((x) => {
          const path = displayPath(slug, x);
          const nos = courtsOf(x.scope);
          return (
            <div key={x.key} data-preset={x.key} style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--fa-line-soft)', paddingTop: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <b style={{ fontSize: 16 }}>{x.title}</b>
                <span className="fa-muted" style={{ fontSize: 13 }}>{nos.length ? `코트 ${nos.join(' · ')}` : '활성 코트 없음'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span className="fa-hint" style={{ margin: 0 }}>{x.sub}</span>
              </div>
              {actions(path, x.title)}
              {copyNote(path)}
            </div>
          );
        })}
      </section>

      <section className="fa-card" aria-label="직접 설정" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <b>직접 설정</b>
        {scopes.length > 1 && (
          <>
            <span className="fa-lab">표시 범위</span>
            <div className="fa-seg" role="group" aria-label="표시 범위">
              {scopes.map((s) => <button key={s} type="button" aria-pressed={curScope === s} onClick={() => setScope(s)}>{scopeText(s)}</button>)}
            </div>
          </>
        )}
        <span className="fa-lab">레이아웃</span>
        <div className="fa-seg" role="group" aria-label="레이아웃">
          {(Object.keys(LAYOUT_TEXT) as DisplayLayout[]).map((l) => <button key={l} type="button" aria-pressed={layout === l} onClick={() => setLayout(l)}>{LAYOUT_TEXT[l].t}</button>)}
        </div>
        <p className="fa-hint" data-display-summary style={{ margin: 0 }}>
          {scopeText(curScope)} · {LAYOUT_TEXT[layout].t} — {LAYOUT_TEXT[layout].d}
          {layout !== 'RANKING' && ` · 코트 ${courtsOf(curScope).join(' · ') || '없음'}`}
        </p>
        <code className="fa-mono" data-display-url style={{ display: 'block', overflowWrap: 'anywhere', fontSize: 13, background: 'var(--fa-line-soft)', borderRadius: 8, padding: '8px 10px' }}>{origin + customPath}</code>
        {actions(customPath, '직접 설정')}
        {copyNote(customPath)}
      </section>
    </div>
  );
}
