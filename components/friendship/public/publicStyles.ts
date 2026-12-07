// FRIENDSHIP 공개 참가자 화면(F5) 스타일 — Premium Broadcast Arena(다크 · Handoff 03 --fm-* 토큰).
//   .fp-root 아래에서만 적용(전역 CSS 변경 없음). 외부 폰트 추가 없음(숫자는 앱 기존 Rajdhani 변수).
//   ⚠ 세부 디자인 고도화는 F8. 여기서는 가독성 · 잘림 · 가로 넘침 · 터치 영역 · 하단 메뉴 침범을 막는 데 집중한다.

export const FP_CSS = `
.fp-root{
  --fm-navy:#0B1424;--fm-navy-2:#101B2D;--fm-panel:#17253A;--fm-panel-head:#1B2B44;--fm-line:#2A3B57;--fm-line-soft:#22324B;--fm-line-strong:#34476A;
  --fm-text:#FFFFFF;--fm-text-2:#DCE4F0;--fm-text-3:#C9D3E2;--fm-text-4:#9FB0C8;--fm-text-5:#8A9BB5;
  --fm-gold:#D4AF37;--fm-gold-soft:#F1DA8C;--fm-gold-muted:#8A7330;--fm-live:#4ADE80;--fm-warn:#F5B83D;--fm-danger:#F87171;
  --fm-blue:#2563EB;--fm-orange:#C24E19;--fm-ty-name:#8DB0FF;--fm-ty-badge:#5B8BF5;--fm-mz-name:#F0985F;--fm-mz-badge:#D9692C;
  --fm-num:var(--font-fm-display),var(--font-rajdhani),'Barlow Condensed','Arial Narrow',sans-serif;
  width:100%;flex:1 0 auto;min-height:100%;display:flex;flex-direction:column;background:var(--fm-navy);color:var(--fm-text);
  font-family:var(--font-fm-kr),'Noto Sans KR',system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;-webkit-text-size-adjust:100%;
}
.fp-root *{box-sizing:border-box}
.fp-root a{color:inherit;text-decoration:none}
.fp-root button{font-family:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.fp-root :focus-visible{outline:3px solid var(--fm-gold);outline-offset:2px}
.fp-num{font-family:var(--fm-num);font-variant-numeric:tabular-nums}
/* 헤더 */
.fp-head{position:sticky;top:0;z-index:30;background:linear-gradient(180deg,#0E1A2E 0%,#0B1424 100%);border-bottom:1px solid var(--fm-line)}
.fp-head-in{max-width:760px;margin:0 auto;padding:10px 16px 10px;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px}
.fp-brand{display:flex;align-items:center;gap:8px;min-width:0}
.fp-brand img{width:28px;height:28px;object-fit:contain;flex:none;filter:drop-shadow(0 4px 8px rgba(4,10,24,.45))}
.fp-brand-x{color:var(--fm-text-4);font-weight:800;font-size:12px;flex:none}
.fp-brand-tt{display:flex;flex-direction:column;min-width:0;line-height:1.15}
.fp-brand-e{font-family:var(--fm-num);font-weight:800;font-size:12px;letter-spacing:.18em;color:var(--fm-text-4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fp-brand-e b{color:var(--fm-gold)}
.fp-brand-t{font-size:16px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fp-status{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:1px solid var(--fm-line-strong);font-family:var(--fm-num);font-weight:800;font-size:13px;letter-spacing:.1em;white-space:nowrap}
.fp-status i{width:8px;height:8px;border-radius:50%;background:var(--fm-text-4);display:inline-block}
.fp-status--live{border-color:var(--fm-live);color:var(--fm-live)} .fp-status--live i{background:var(--fm-live)}
.fp-status--final{border-color:var(--fm-gold);color:var(--fm-gold)} .fp-status--final i{background:var(--fm-gold)}
.fp-conn{max-width:760px;margin:0 auto;padding:6px 16px;font-size:12px;font-weight:700;color:var(--fm-warn);display:flex;gap:8px;align-items:center;justify-content:space-between}
.fp-conn button{min-height:32px;padding:0 10px;border:1px solid var(--fm-line-strong);background:transparent;color:var(--fm-text-2);font-size:12px;font-weight:800}
/* 본문 */
.fp-main{background:transparent;flex:1 1 auto;width:100%;max-width:760px;margin:0 auto;padding:16px 16px 24px;display:flex;flex-direction:column;gap:14px;min-width:0}
.fp-h1{margin:0;font-size:22px;font-weight:900;line-height:1.25}
.fp-eyebrow{margin:0;font-family:var(--fm-num);font-weight:800;font-size:13px;letter-spacing:.2em;color:var(--fm-gold)}
.fp-muted{margin:0;color:var(--fm-text-4);font-size:13px;line-height:1.55}
.fp-card{background:var(--fm-panel);border:1px solid var(--fm-line);padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;box-shadow:0 8px 20px rgba(0,0,0,.28)}
.fp-card--top{border-top:3px solid var(--fm-gold)}
.fp-sec{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
.fp-sec h2{margin:0;font-size:16px;font-weight:900;min-width:0}
.fp-sec small{font-size:12px;font-weight:700;color:var(--fm-text-4);white-space:nowrap}
.fp-kpi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.fp-kpi > div{background:var(--fm-navy-2);border:1px solid var(--fm-line);padding:10px 8px;display:flex;flex-direction:column;gap:2px;min-width:0;align-items:flex-start}
.fp-kpi b{font-family:var(--fm-num);font-size:28px;font-weight:800;line-height:1}
.fp-kpi span{font-size:12px;font-weight:800;color:var(--fm-text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.fp-prog{height:8px;background:var(--fm-line-soft);overflow:hidden} .fp-prog i{display:block;height:100%;background:var(--fm-live)}
.fp-btn{min-height:48px;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:0 16px;font-size:15px;font-weight:900;border:1px solid var(--fm-line-strong);background:var(--fm-navy-2);color:var(--fm-text);text-align:center;line-height:1.2}
.fp-btn--gold{background:var(--fm-gold);border-color:var(--fm-gold);color:#0B1424;box-shadow:inset 0 -3px 0 #A8871F}
.fp-btn--block{width:100%}
.fp-btn--sm{min-height:40px;font-size:13px;padding:0 12px}
.fp-ctas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.fp-ctas .fp-btn{flex-direction:column;gap:2px;padding:10px 8px;min-height:64px}
.fp-ctas .fp-btn small{font-size:12px;font-weight:700;color:var(--fm-text-4)}
.fp-ctas .fp-btn--gold small{color:#3B2F0C}
.fp-ctas .fp-btn:first-child{grid-column:1 / -1}
.fp-seg{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;-webkit-overflow-scrolling:touch}
.fp-seg button{flex:none;min-height:40px;min-width:52px;padding:0 14px;border:1px solid var(--fm-line-strong);background:transparent;color:var(--fm-text-2);font-size:14px;font-weight:900}
.fp-seg button[aria-pressed="true"]{background:var(--fm-gold);border-color:var(--fm-gold);color:#0B1424}
.fp-search{width:100%;min-height:48px;padding:0 14px;border:1px solid var(--fm-line-strong);background:var(--fm-navy-2);color:var(--fm-text);font-size:16px;font-weight:700}
.fp-search::placeholder{color:var(--fm-text-5)}
.fp-alert{border:1px solid var(--fm-line-strong);border-left:4px solid var(--fm-warn);background:var(--fm-navy-2);padding:10px 12px;font-size:13px;font-weight:700;color:var(--fm-text-2);line-height:1.5}
.fp-alert--err{border-left-color:var(--fm-danger)}
.fp-alert--info{border-left-color:var(--fm-ty-badge)}
.fp-empty{padding:28px 12px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center}
.fp-empty b{font-size:16px;font-weight:900}
.fp-skel{height:72px;background:linear-gradient(90deg,var(--fm-panel) 0%,var(--fm-panel-head) 50%,var(--fm-panel) 100%);background-size:200% 100%;animation:fp-sh 1.4s linear infinite}
@keyframes fp-sh{0%{background-position:200% 0}100%{background-position:-200% 0}}
/* 선수 */
.fp-pl{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%}
.fp-bd{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:20px;padding:0 4px;border:1px solid currentColor;font-family:var(--fm-num);font-weight:800;font-size:12px;letter-spacing:.04em}
.fp-pl--ty .fp-bd{color:var(--fm-ty-badge)} .fp-pl--ty .fp-nm{color:var(--fm-ty-name)}
.fp-pl--mz .fp-bd{color:var(--fm-mz-badge)} .fp-pl--mz .fp-nm{color:var(--fm-mz-name)}
.fp-pl--other .fp-bd{color:var(--fm-text-4)}
.fp-nm{font-weight:800;min-width:0;overflow-wrap:anywhere;word-break:keep-all;line-height:1.3}
.fp-st{flex:none;color:var(--fm-gold);font-size:12px;letter-spacing:-.05em}
.fp-me .fp-nm{text-decoration:underline;text-decoration-color:var(--fm-gold);text-underline-offset:3px;text-decoration-thickness:2px}
.fp-grp{flex:none;display:inline-flex;align-items:center;height:20px;padding:0 6px;border:1px solid var(--fm-line-strong);color:var(--fm-text-3);font-size:12px;font-weight:800}
.fp-li{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:52px;padding:8px 12px;border:1px solid var(--fm-line-soft);background:var(--fm-navy-2);color:var(--fm-text);width:100%;text-align:left}
.fp-li:hover{border-color:var(--fm-line-strong)}
.fp-li-side{display:flex;align-items:center;gap:6px;flex:none;color:var(--fm-text-4);font-size:12px;font-weight:800}
/* 경기 카드 */
.fp-m{background:var(--fm-panel);border:1px solid var(--fm-line);border-left:4px solid var(--fm-line-strong);padding:10px 12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.fp-m--playing{border-left-color:var(--fm-live)} .fp-m--complete{border-left-color:var(--fm-gold-muted)} .fp-m--next{border-left-color:var(--fm-gold)}
.fp-m-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;font-size:12px;font-weight:800;color:var(--fm-text-4)}
.fp-m-head .fp-num{font-size:14px;color:var(--fm-text-2)}
.fp-m-st{white-space:nowrap;font-weight:900}
.fp-m-st--playing{color:var(--fm-live)} .fp-m-st--complete{color:var(--fm-gold-soft)} .fp-m-st--waiting{color:var(--fm-text-3)}
.fp-team{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;min-width:0}
.fp-team-p{display:flex;flex-wrap:wrap;gap:4px 12px;min-width:0}
.fp-team-p .fp-nm{font-size:16px}
.fp-sc{font-family:var(--fm-num);font-size:26px;font-weight:800;line-height:1;min-width:26px;text-align:right;color:var(--fm-text-5)}
.fp-sc--win{color:var(--fm-text)}
.fp-vs{font-family:var(--fm-num);font-size:12px;font-weight:800;letter-spacing:.25em;color:var(--fm-text-5)}
.fp-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;font-size:12px;font-weight:900;white-space:nowrap;border:1px solid var(--fm-line-strong)}
.fp-tag--win{color:var(--fm-live);border-color:var(--fm-live)} .fp-tag--loss{color:var(--fm-text-4)} .fp-tag--gold{color:var(--fm-gold);border-color:var(--fm-gold)}
/* 코트 */
.fp-courts{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
@media (min-width:640px){.fp-courts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fp-court{background:var(--fm-panel);border:1px solid var(--fm-line);border-top:4px solid var(--fm-line-strong);padding:10px 12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.fp-court--live{border-top-color:var(--fm-live)} .fp-court--done{border-top-color:var(--fm-gold)} .fp-court--empty{border-style:dashed;border-top-style:solid;border-color:var(--fm-text-5)}
.fp-court-h{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.fp-cno{display:flex;align-items:baseline;gap:6px}
.fp-cno small{font-family:var(--fm-num);font-size:12px;font-weight:800;letter-spacing:.2em;color:var(--fm-text-4)}
.fp-cno b{font-family:var(--fm-num);font-size:40px;font-weight:800;line-height:.9}
/* NOW PLAYING */
.fp-now{border:2px solid var(--fm-live);background:#102A22;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0}
.fp-now-court{display:flex;align-items:baseline;gap:8px}
.fp-now-court b{font-family:var(--fm-num);font-size:64px;font-weight:800;line-height:.85;color:var(--fm-live)}
.fp-now-court small{font-family:var(--fm-num);font-size:14px;font-weight:800;letter-spacing:.2em;color:var(--fm-live)}
.fp-next{border:2px solid var(--fm-gold);background:#221D0C;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0}
.fp-role{font-size:12px;font-weight:900;color:var(--fm-text-4);min-width:34px}
/* 순위 */
.fp-rk{display:grid;grid-template-columns:34px minmax(0,1fr) auto;align-items:center;gap:8px;padding:10px 8px;border-bottom:1px solid var(--fm-line-soft);min-width:0}
.fp-rk-n{font-family:var(--fm-num);font-size:22px;font-weight:800;text-align:center}
.fp-rk-s{display:flex;gap:10px;font-size:13px;font-weight:800;color:var(--fm-text-3);white-space:nowrap}
.fp-rk-s b{font-family:var(--fm-num);font-size:17px;color:var(--fm-text)}
.fp-rk--me{background:#1E2A12;outline:1px solid var(--fm-gold)}
.fp-top{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.fp-top > div{border:1px solid var(--fm-gold-muted);background:var(--fm-navy-2);padding:10px 8px;display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0;text-align:center}
.fp-top > div:first-child{border-color:var(--fm-gold)}
.fp-top b{font-family:var(--fm-num);font-size:30px;font-weight:800;color:var(--fm-gold);line-height:1}
.fp-club{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:10px}
.fp-club > div{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0}
.fp-club img{width:40px;height:40px;object-fit:contain}
.fp-club b{font-family:var(--fm-num);font-size:34px;font-weight:800;line-height:1}
.fp-logos{display:flex;align-items:center;justify-content:center;gap:14px;padding:6px 0}
.fp-logos img{width:84px;height:84px;object-fit:contain;filter:drop-shadow(0 8px 14px rgba(4,10,24,.45))}
.fp-logos span{font-size:22px;font-weight:900;color:var(--fm-text-4)}
.fp-slogan{margin:0;text-align:center;font-family:var(--fm-num);font-weight:800;letter-spacing:.26em;font-size:13px;color:var(--fm-text-3)}
.fp-info{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.fp-info > div{background:var(--fm-navy-2);border:1px solid var(--fm-line);padding:10px;min-width:0}
.fp-info small{display:block;font-family:var(--fm-num);font-size:12px;font-weight:800;letter-spacing:.14em;color:var(--fm-text-4)}
.fp-info b{display:block;font-size:15px;font-weight:900;margin-top:2px;overflow-wrap:anywhere}
.fp-info .fp-wide{grid-column:1 / -1}
/* 하단 메뉴 */
.fp-nav{position:sticky;bottom:0;z-index:30;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));background:#0A1220;border-top:1px solid var(--fm-line);padding-bottom:env(safe-area-inset-bottom,0px)}
.fp-nav a{min-height:58px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:12px;font-weight:800;color:var(--fm-text-4);border-top:3px solid transparent;min-width:0}
.fp-nav a[aria-current="page"]{color:var(--fm-gold);border-top-color:var(--fm-gold)}
.fp-nav svg{width:22px;height:22px}
.fp-nav span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
/* POWERED BY TEYEON SYSTEM — 경기 정보보다 낮은 우선순위(카드 · 그림자 없음) */
.fp-pw{margin-top:10px;padding:16px 4px 4px;border-top:1px solid var(--fm-line-soft);display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center}
.fp-pw-e{margin:0;font-size:11px;font-weight:800;letter-spacing:.24em;color:var(--fm-text-5)}
.fp-pw-t{margin:0;font-size:15px;font-weight:800;letter-spacing:.2em;color:var(--fm-text-3)}
.fp-pw-d{margin:0;font-size:12px;color:var(--fm-text-4)}
.fp-pw-a{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:8px}
.fp-pw-a a{min-height:40px;display:inline-flex;align-items:center;padding:0 12px;border:1px solid var(--fm-line);color:var(--fm-text-3);font-size:12px;font-weight:800}
@media (prefers-reduced-motion:reduce){.fp-skel{animation:none}.fp-root *{transition:none!important;animation:none!important}}
`;
