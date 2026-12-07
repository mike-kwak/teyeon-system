// FRIENDSHIP 운영 콘솔(D4 OPERATION CENTER) 스타일 — Cool Premium Light.
//   원본: Handoff tokens/tokens.css(--fa-*) · design-source/generators/gen-d4.mjs(CSSA).
//   ⚠ 전역 CSS 를 바꾸지 않는다. 모든 규칙은 .fa-root 안에서만 적용되고 클래스는 fa- 접두사를 쓴다.
//   ⚠ 서체: Handoff 의 Barlow Condensed / Noto Sans KR 을 새로 받지 않는다(빌드 시 외부 폰트 의존 증가 방지).
//     숫자 · 영문 타이틀은 앱에 이미 있는 Rajdhani(var(--font-rajdhani)), 한글은 앱 기본 서체를 쓴다.

export const FA_CSS = `
.fa-root{
  --fa-bg:#EEF2F6;--fa-card:#FFFFFF;--fa-line:#D9E1EC;--fa-line-soft:#E3E9F2;--fa-line-input:#CBD5E1;
  --fa-text:#0F1B33;--fa-text-2:#475569;--fa-text-3:#64748B;--fa-text-4:#94A3B8;--fa-header:#0F1B33;--fa-primary:#2563EB;
  --fa-ok:#047857;--fa-ok-bg:#ECFDF5;--fa-ok-line:#A7F3D0;--fa-warn:#B45309;--fa-warn-bg:#FFFBEB;--fa-warn-line:#FDE68A;
  --fa-err:#B91C1C;--fa-err-bg:#FEF2F2;--fa-err-line:#F3B4B4;--fa-info:#1D4ED8;--fa-info-bg:#EFF6FF;--fa-info-line:#B9CEFB;
  --fa-star:#A87F12;--fa-ty-name:#1D4ED8;--fa-ty-badge:#2563EB;--fa-mz-name:#C2410C;--fa-mz-badge:#C24E19;
  --fa-num:var(--font-rajdhani),'Barlow Condensed','Arial Narrow',sans-serif;
  position:relative;width:100%;min-width:0;min-height:100dvh;background:var(--fa-bg);color:var(--fa-text);
  display:flex;flex-direction:column;-webkit-text-size-adjust:100%;font-size:14px;line-height:1.45;
}
.fa-root *,.fa-root *::before,.fa-root *::after{box-sizing:border-box}
.fa-root a{color:inherit;text-decoration:none}
.fa-root button,.fa-root input,.fa-root select,.fa-root textarea{font-family:inherit}
.fa-root button{cursor:pointer;-webkit-tap-highlight-color:transparent}
.fa-root button:disabled{cursor:not-allowed}
.fa-root button:focus-visible,.fa-root a:focus-visible,.fa-root input:focus-visible,.fa-root textarea:focus-visible,.fa-root select:focus-visible{outline:3px solid #2563EB;outline-offset:2px}
.fa-num{font-family:var(--fa-num);font-variant-numeric:tabular-nums}

/* 상단 바 */
.fa-head{position:sticky;top:0;z-index:30;flex:none;background:var(--fa-header);color:#FFFFFF;padding-top:env(safe-area-inset-top,0px)}
.fa-head-row{height:56px;display:grid;grid-template-columns:48px minmax(0,1fr) auto;align-items:center;gap:4px;padding:0 10px 0 4px;max-width:1280px;margin:0 auto}
.fa-ib{width:48px;height:48px;display:flex;align-items:center;justify-content:center;background:transparent;border:0;color:inherit}
.fa-head-tt{display:flex;flex-direction:column;min-width:0;line-height:1.15}
.fa-head-e{font-family:var(--fa-num);font-size:12px;font-weight:700;letter-spacing:.2em;color:#9FB0C8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fa-head-t{font-size:18px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fa-role{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border-radius:999px;background:#1E2C4A;border:1px solid #33456A;color:#DCE6FF;font-size:12px;font-weight:800;white-space:nowrap}
.fa-role--full{background:#3B2F0B;border-color:#6B5414}
.fa-role--scorer{background:#123B2E;border-color:#1F5C47}

/* 본문 */
.fa-main{flex:1 1 auto;display:flex;flex-direction:column;gap:12px;padding:14px 14px 24px;width:100%;max-width:720px;margin:0 auto;min-width:0}
.fa-main--wide{max-width:1280px}
@media (min-width:1024px){.fa-main{padding:20px 24px 32px}}
.fa-card{background:var(--fa-card);border:1px solid var(--fa-line);border-radius:12px;padding:14px;min-width:0}
.fa-card--flush{padding:0;overflow:hidden}
.fa-stack{display:flex;flex-direction:column;gap:12px;min-width:0}
.fa-row{display:flex;align-items:center;gap:8px;min-width:0}
.fa-between{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.fa-wrap{flex-wrap:wrap}
.fa-ct{margin:0;font-size:17px;font-weight:900;display:flex;align-items:center;gap:8px;line-height:1.3;min-width:0}
.fa-lab{font-size:13px;font-weight:800;color:var(--fa-text-2)}
.fa-muted{margin:0;font-size:13px;font-weight:500;color:var(--fa-text-3);line-height:1.55}
.fa-hr{height:1px;background:var(--fa-line-soft);border:0;margin:0}
.fa-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.fa-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
@media (min-width:1024px){.fa-split{display:grid;grid-template-columns:420px minmax(0,1fr);gap:16px;align-items:start}}

/* 버튼 */
.fa-btn{min-height:48px;border-radius:10px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:15px;font-weight:900;white-space:nowrap;text-align:center;border:1px solid transparent;line-height:1.2}
.fa-btn--p{background:var(--fa-primary);color:#FFFFFF}
.fa-root a.fa-btn--p{color:#FFFFFF} /* 링크형 Primary 버튼 — .fa-root a{color:inherit} 보다 우선(대비 4.5:1 이상) */
.fa-btn--s{border-color:var(--fa-line-input);background:#FFFFFF;color:var(--fa-text);font-weight:800}
.fa-btn--d{background:var(--fa-err);color:#FFFFFF}
.fa-btn--x,.fa-btn:disabled{border:1px dashed var(--fa-line-input);background:var(--fa-bg);color:var(--fa-text-4)}
.fa-btn--sm{min-height:40px;padding:0 12px;font-size:13px}
.fa-btn--big{min-height:56px;font-size:17px;width:100%}
.fa-btn--block{width:100%}
.fa-btn--wrap{white-space:normal}

/* 태그 · 알림 */
.fa-tag{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;border-radius:999px;font-size:12px;font-weight:800;white-space:nowrap;line-height:1;flex:none}
.fa-t-ok{background:var(--fa-ok-bg);color:var(--fa-ok)}
.fa-t-warn{background:var(--fa-warn-bg);color:var(--fa-warn);box-shadow:inset 0 0 0 1px var(--fa-warn-line)}
.fa-t-err{background:var(--fa-err-bg);color:var(--fa-err);box-shadow:inset 0 0 0 1px var(--fa-err-line)}
.fa-t-info{background:var(--fa-info-bg);color:var(--fa-info)}
.fa-t-mute{background:var(--fa-bg);color:var(--fa-text-2)}
.fa-t-live{background:var(--fa-ok);color:#FFFFFF}
.fa-t-navy{background:var(--fa-header);color:#FFFFFF}
.fa-alert{border-radius:10px;padding:12px;display:flex;gap:10px;align-items:flex-start;font-size:14px;font-weight:500;line-height:1.55;min-width:0}
.fa-alert b{font-weight:900}
.fa-alert > span{min-width:0;overflow-wrap:anywhere}
.fa-a-err{background:var(--fa-err-bg);border:1px solid var(--fa-err-line);color:#7F1D1D}
.fa-a-warn{background:var(--fa-warn-bg);border:1px solid var(--fa-warn-line);color:#78350F}
.fa-a-info{background:var(--fa-info-bg);border:1px solid var(--fa-info-line);color:#1E3A8A}
.fa-a-ok{background:var(--fa-ok-bg);border:1px solid var(--fa-ok-line);color:#064E3B}
.fa-lock{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:800;color:var(--fa-warn);white-space:nowrap}

/* 입력 */
.fa-fld{display:flex;flex-direction:column;gap:6px;min-width:0}
.fa-inp{width:100%;min-height:48px;border:1px solid var(--fa-line-input);border-radius:10px;padding:0 12px;font-size:16px;font-weight:600;background:#FFFFFF;color:var(--fa-text);min-width:0}
.fa-inp:disabled{background:#F1F5F9;color:var(--fa-text-3);border-style:dashed}
.fa-inp--err{border-color:var(--fa-err)}
.fa-ta{width:100%;min-height:220px;border:1px solid var(--fa-line-input);border-radius:10px;padding:10px 12px;font-size:16px;line-height:1.7;background:#FBFCFE;color:var(--fa-text);resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (min-width:1024px){.fa-ta{font-size:13px}}
.fa-hint{font-size:12px;font-weight:600;color:var(--fa-text-3)}
.fa-err-text{font-size:12px;font-weight:700;color:var(--fa-err)}
.fa-seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:4px;padding:4px;background:var(--fa-line-soft);border-radius:10px;min-width:0}
.fa-seg button{min-height:44px;border:0;border-radius:8px;font-size:15px;font-weight:800;white-space:nowrap;display:flex;align-items:center;justify-content:center;gap:4px;background:transparent;color:var(--fa-text-2);padding:0 6px;min-width:0;overflow:hidden;text-overflow:ellipsis}
.fa-seg button[aria-pressed="true"]{background:#FFFFFF;color:var(--fa-text);box-shadow:0 1px 2px rgba(15,27,51,.15)}
.fa-seg--dark button[aria-pressed="true"]{background:var(--fa-header);color:#FFFFFF;box-shadow:none}
.fa-seg button:disabled{color:var(--fa-text-4)}
.fa-opt{min-height:52px;padding:8px 12px;border-radius:10px;border:2px solid var(--fa-line-soft);background:#FFFFFF;display:flex;align-items:center;gap:10px;text-align:left;width:100%;color:var(--fa-text)}
.fa-opt[aria-checked="true"]{border-color:var(--fa-primary);background:var(--fa-info-bg)}
.fa-opt:disabled{background:#F8FAFC;color:var(--fa-text-4)}
.fa-dot{width:20px;height:20px;border-radius:50%;border:2px solid var(--fa-line-input);display:flex;align-items:center;justify-content:center;flex:none}
.fa-opt[aria-checked="true"] .fa-dot{border-color:var(--fa-primary)}
.fa-opt[aria-checked="true"] .fa-dot::after{content:'';width:10px;height:10px;border-radius:50%;background:var(--fa-primary)}
.fa-switch{width:52px;height:30px;border-radius:15px;background:var(--fa-line-input);position:relative;flex:none;border:0;padding:0}
.fa-switch::after{content:'';position:absolute;left:3px;top:3px;width:24px;height:24px;border-radius:50%;background:#FFFFFF;transition:left .15s}
.fa-switch[aria-checked="true"]{background:var(--fa-primary)}
.fa-switch[aria-checked="true"]::after{left:25px}
.fa-switch:disabled{opacity:.5}
.fa-check{width:22px;height:22px;border-radius:6px;border:2px solid var(--fa-line-input);background:#FFFFFF;display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-size:14px;font-weight:900;flex:none}
.fa-check[data-on="true"]{border-color:var(--fa-primary);background:var(--fa-primary)}

/* KPI */
.fa-kpi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.fa-kpi > div{background:#FFFFFF;border:1px solid var(--fa-line);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:2px;min-width:0}
.fa-kpi b{font-family:var(--fa-num);font-size:30px;font-weight:800;line-height:1}
.fa-kpi span{font-size:12px;font-weight:800;color:var(--fa-text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fa-kpi small{font-size:12px;font-weight:700;color:var(--fa-text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* 선수 표시(소속 배지 + 소속색 이름 + 골드 별) */
.fa-pl{display:flex;flex-wrap:wrap;align-items:center;gap:2px 4px;min-width:0}
.fa-bd{flex:none;padding:0 3px;border:1.5px solid;border-radius:3px;font-family:var(--fa-num);font-size:12px;font-weight:800;line-height:16px;letter-spacing:.04em}
.fa-nm{min-width:0;font-weight:800;line-height:1.25;word-break:keep-all;overflow-wrap:anywhere}
.fa-st{flex:none;color:var(--fa-star);font-size:13px;letter-spacing:-.06em;line-height:1}

/* 목록 행 */
.fa-li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;min-height:56px;padding:6px 12px;border-bottom:1px solid var(--fa-bg);background:#FFFFFF;width:100%;text-align:left;border-left:0;border-right:0;border-top:0;color:inherit}
.fa-li:last-child{border-bottom:0}
.fa-li[data-dim="true"]{background:#F8FAFC;opacity:.72}

/* 표 */
.fa-tbwrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
table.fa-tb{width:100%;border-collapse:collapse;font-size:14px}
table.fa-tb th{position:sticky;top:0;background:#F5F7FA;text-align:left;font-size:12px;font-weight:800;color:var(--fa-text-2);padding:8px 10px;border-bottom:1px solid var(--fa-line);white-space:nowrap}
table.fa-tb td{padding:8px 10px;border-bottom:1px solid var(--fa-bg);vertical-align:middle}
table.fa-tb tr.fa-tr-err td{background:var(--fa-err-bg)}
table.fa-tb tr.fa-tr-warn td{background:var(--fa-warn-bg)}
.fa-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px}

/* 하단 메뉴 · 저장 바 */
.fa-nav{position:sticky;bottom:0;z-index:30;flex:none;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));background:#FFFFFF;border-top:1px solid var(--fa-line);padding-bottom:env(safe-area-inset-bottom,0px)}
.fa-nav a,.fa-nav span{min-height:60px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--fa-text-3);font-size:12px;font-weight:800;white-space:nowrap;position:relative}
.fa-nav a[aria-current="page"]{color:var(--fa-primary);box-shadow:inset 0 3px 0 var(--fa-primary);background:#F5F8FF}
.fa-nav span[aria-disabled="true"]{color:#B6C2D3}
.fa-nav .fa-nav-soon{position:absolute;top:6px;right:calc(50% - 26px);font-size:9px;font-weight:900;color:#94A3B8}
.fa-savebar{position:sticky;bottom:0;z-index:31;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));background:#FFFFFF;border-top:1px solid var(--fa-line);display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center}
.fa-savebar > *:first-child{min-width:0;font-size:13px;font-weight:800;color:var(--fa-text-2);overflow-wrap:anywhere}

/* 시트 · 모달 */
.fa-overlay{position:fixed;inset:0;z-index:80;background:rgba(15,27,51,.55);display:flex;flex-direction:column;justify-content:flex-end}
.fa-overlay--center{align-items:center;justify-content:center;padding:16px}
.fa-sheet{background:#FFFFFF;border-radius:16px 16px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:12px;max-height:92dvh;overflow:auto;width:100%;max-width:720px;margin:0 auto}
.fa-modal{width:100%;max-width:520px;max-height:90dvh;overflow:auto;background:#FFFFFF;border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:14px;box-shadow:0 24px 60px rgba(15,27,51,.35)}

/* 상태 · 스켈레톤 */
.fa-empty{border:1.5px dashed var(--fa-line-input);border-radius:12px;padding:24px 16px;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;background:#FFFFFF}
.fa-empty h2{margin:0;font-size:19px;font-weight:900}
.fa-skel{border-radius:12px;background:linear-gradient(90deg,#E3E9F2 0%,#F1F5F9 50%,#E3E9F2 100%);background-size:200% 100%;animation:fa-shimmer 1.2s linear infinite}
@keyframes fa-shimmer{to{background-position:-200% 0}}
.fa-spin{width:18px;height:18px;border-radius:50%;border:3px solid rgba(255,255,255,.4);border-top-color:#FFFFFF;animation:fa-rot .8s linear infinite;flex:none}
.fa-spin--dark{border-color:rgba(15,27,51,.2);border-top-color:#2563EB}
@keyframes fa-rot{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.fa-spin,.fa-skel{animation:none}.fa-switch::after{transition:none}}

/* 단계 표시 */
.fa-steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
.fa-step{display:flex;align-items:center;gap:8px;padding:8px;border-radius:10px;border:2px solid var(--fa-line-soft);min-width:0;background:transparent}
.fa-step[aria-current="step"]{background:#FFFFFF;border-color:var(--fa-primary)}
.fa-step-n{width:28px;height:28px;border-radius:50%;background:var(--fa-line-soft);color:#FFFFFF;display:flex;align-items:center;justify-content:center;font-family:var(--fa-num);font-size:16px;font-weight:800;flex:none}
.fa-step-l{font-size:13px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
@media (max-width:719.98px){.fa-step-l{display:none}.fa-step{justify-content:center}}

/* 상태 단계 막대 */
.fa-phase{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:3px}
.fa-phase li{display:flex;flex-direction:column;gap:4px;min-width:0}
.fa-phase i{height:6px;border-radius:3px;background:var(--fa-line-soft);display:block}
.fa-phase span{font-size:11px;font-weight:800;color:var(--fa-text-4);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fa-phase li[data-s="done"] i{background:var(--fa-text-4)}
.fa-phase li[data-s="done"] span{color:var(--fa-text-2)}
.fa-phase li[data-s="cur"] i{background:var(--fa-primary)}
.fa-phase li[data-s="cur"] span{color:var(--fa-info)}

@media (min-width:1024px){.fa-mobile-only{display:none !important}}
details.fa-more > summary{cursor:pointer;list-style:none;font-size:13px;font-weight:800;color:var(--fa-primary);min-height:40px;display:flex;align-items:center}
details.fa-more > summary::-webkit-details-marker{display:none}

/* 타일 */
.fa-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
@media (min-width:768px){.fa-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}}
.fa-tile{min-height:104px;padding:12px;border-radius:12px;background:#FFFFFF;border:1px solid var(--fa-line);display:flex;flex-direction:column;justify-content:space-between;gap:8px;color:var(--fa-text);min-width:0}
.fa-tile[aria-disabled="true"]{background:#F1F5F9;border-color:var(--fa-line-soft);color:var(--fa-text-4)}
.fa-tile b{font-size:16px;font-weight:900}
.fa-tile small{font-size:13px;font-weight:700;color:var(--fa-text-2);line-height:1.4}
.fa-tile[aria-disabled="true"] small{color:var(--fa-text-4)}
`;
