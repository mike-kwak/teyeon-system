// FRIENDSHIP 공개 참가자 화면 스타일 — TEYEON Native · Cool Premium Light(F11).
//   기준: TEYEON KDK LIVE COURT 화면(배경 #F4F8FC · 흰 카드 · radius 14~18 · 남색 본문 #0F2747 · 옅은 파랑 경계 · 파란 주 버튼).
//   .fp-root 아래에서만 적용(전역 CSS 변경 없음). 클래스 이름은 F5~F8 그대로(화면 구조 · 테스트 호환) — 색 · 여백 · 모서리만 바뀐다.
//   클럽 색: TEYEON 파랑 · MINAMZ 번트 오렌지(흰 바탕 대비 4.5:1 이상 톤) · 클럽은 색 + 배지 글자(TY/MN)로 함께 표시.
//   A/B조: 중립 회색 칩(클럽 색과 섞지 않음). LIVE = 초록. 금색은 순위 · 별 보조 강조에만.
//   ⚠ TV 전광판(components/friendship/display)은 이 스타일을 쓰지 않는다(영향 없음).

export const FP_CSS = `
.fp-root{
  --fm-navy:#F4F8FC;--fm-navy-2:#F8FBFE;--fm-panel:#FFFFFF;--fm-panel-head:#F1F6FC;--fm-line:#DCE8F5;--fm-line-soft:#E8EFF7;--fm-line-strong:#C4D4E6;
  --fm-text:#0F2747;--fm-text-2:#24364F;--fm-text-3:#3B5168;--fm-text-4:#5B6F86;--fm-text-5:#7D8FA6;
  --fm-gold:#9A6F00;--fm-gold-soft:#F6E7B8;--fm-gold-muted:#C9A33A;--fm-live:#0E8A63;--fm-live-bg:#EAFBF4;--fm-live-line:#9BDFC6;
  --fm-warn:#B45309;--fm-danger:#B91C1C;--fm-primary:#2563EB;--fm-primary-2:#1D9BF0;
  --fm-blue:#2563EB;--fm-orange:#C24E19;--fm-ty-name:#1D4ED8;--fm-ty-badge:#2563EB;--fm-mz-name:#B4460F;--fm-mz-badge:#C24E19;
  --fm-shadow:0 6px 18px rgba(15,45,85,.06);--fm-r:16px;--fm-r-s:12px;
  --fm-num:var(--font-fm-display),var(--font-rajdhani),'Barlow Condensed','Arial Narrow',sans-serif;
  width:100%;flex:1 0 auto;min-height:100%;display:flex;flex-direction:column;background:var(--fm-navy);color:var(--fm-text);
  /* 앱 GlobalMain(스크롤 컨테이너)의 하단 padding(--page-bottom-safe) 만큼 당겨 맨 아래 띠를 없앤다(저장소 기존 패턴 · 전역 CSS 무변경) */
  margin-bottom:calc(-1 * var(--page-bottom-safe, 0px));
  font-family:var(--font-fm-kr),'Noto Sans KR',system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;-webkit-text-size-adjust:100%;
}
.fp-root *{box-sizing:border-box}
.fp-root a{color:inherit;text-decoration:none}
.fp-root button{font-family:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.fp-root button:disabled{cursor:not-allowed;opacity:.55}
.fp-root :focus-visible{outline:3px solid var(--fm-primary);outline-offset:2px}
.fp-num{font-family:var(--fm-num);font-variant-numeric:tabular-nums}
/* 헤더 */
.fp-head{position:sticky;top:0;z-index:30;background:rgba(255,255,255,.96);border-bottom:1px solid var(--fm-line)}
.fp-head-in{max-width:760px;margin:0 auto;padding:8px 16px;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px}
.fp-brand{display:flex;align-items:center;gap:8px;min-width:0}
.fp-brand img{width:28px;height:28px;object-fit:contain;flex:none}
.fp-brand-x{color:var(--fm-text-5);font-weight:800;font-size:12px;flex:none}
.fp-brand-tt{display:flex;flex-direction:column;min-width:0;line-height:1.2}
.fp-brand-e{font-family:var(--fm-num);font-weight:800;font-size:11px;letter-spacing:.16em;color:var(--fm-text-4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fp-brand-e b{color:var(--fm-gold)}
.fp-brand-t{font-size:15px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-left:1px}
.fp-status{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;border:1px solid var(--fm-line-strong);background:#FFFFFF;color:var(--fm-text-3);font-family:var(--fm-num);font-weight:800;font-size:13px;letter-spacing:.1em;white-space:nowrap}
.fp-status i{width:8px;height:8px;border-radius:50%;background:var(--fm-text-5);display:inline-block}
.fp-status--live{border-color:var(--fm-live-line);background:var(--fm-live-bg);color:var(--fm-live)} .fp-status--live i{background:var(--fm-live)}
.fp-status--final{border-color:var(--fm-gold-muted);background:#FFF9E8;color:var(--fm-gold)} .fp-status--final i{background:var(--fm-gold)}
.fp-conn{max-width:760px;margin:0 auto;padding:6px 16px;font-size:12px;font-weight:700;color:var(--fm-warn);display:flex;gap:8px;align-items:center;justify-content:space-between}
.fp-conn button{min-height:32px;padding:0 10px;border-radius:10px;border:1px solid var(--fm-line-strong);background:#FFFFFF;color:var(--fm-text-2);font-size:12px;font-weight:800}
/* 본문 */
.fp-main{background:transparent;flex:1 1 auto;width:100%;max-width:760px;margin:0 auto;padding:14px 16px 28px;display:flex;flex-direction:column;gap:12px;min-width:0}
.fp-h1{margin:0;font-size:21px;font-weight:900;line-height:1.3;padding-left:1px}
.fp-eyebrow{margin:0;font-family:var(--fm-num);font-weight:800;font-size:12px;letter-spacing:.18em;color:var(--fm-primary)}
.fp-muted{margin:0;color:var(--fm-text-4);font-size:13px;line-height:1.55}
.fp-card{background:var(--fm-panel);border:1px solid var(--fm-line);border-radius:var(--fm-r);padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-width:0;box-shadow:var(--fm-shadow)}
.fp-card--top{border-top:3px solid var(--fm-primary)}
.fp-sec{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
.fp-sec h2{margin:0;font-size:16px;font-weight:900;min-width:0;line-height:1.35}
.fp-sec small{font-size:12px;font-weight:700;color:var(--fm-text-4);white-space:nowrap}
.fp-kpi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.fp-kpi > div{background:var(--fm-navy-2);border:1px solid var(--fm-line-soft);border-radius:var(--fm-r-s);padding:10px 10px;display:flex;flex-direction:column;gap:2px;min-width:0;align-items:flex-start}
.fp-kpi b{font-family:var(--fm-num);font-size:26px;font-weight:800;line-height:1.05}
.fp-kpi span{font-size:12px;font-weight:800;color:var(--fm-text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.fp-legend{display:flex;align-items:center;justify-content:center;gap:10px;min-height:34px;padding:6px 12px;border:1px solid var(--fm-line-soft);border-radius:var(--fm-r-s);background:#FFFFFF;font-size:13px;font-weight:800;color:var(--fm-text-2);white-space:nowrap}
.fp-legend span{display:inline-flex;align-items:center;gap:4px} .fp-legend b{color:#B7791F;letter-spacing:-.05em} .fp-legend i{width:1px;height:14px;background:var(--fm-line-strong)}
.fp-prog{height:8px;border-radius:999px;background:var(--fm-line-soft);overflow:hidden} .fp-prog i{display:block;height:100%;border-radius:999px;background:var(--fm-live)}
.fp-btn{min-height:48px;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:0 16px;border-radius:var(--fm-r-s);font-size:15px;font-weight:900;border:1px solid var(--fm-line-strong);background:#FFFFFF;color:var(--fm-text);text-align:center;line-height:1.25}
.fp-btn--gold,.fp-btn--primary{background:linear-gradient(90deg,var(--fm-primary) 0%,var(--fm-primary-2) 100%);border-color:transparent;color:#FFFFFF;box-shadow:0 10px 22px rgba(37,99,235,.20)}
.fp-btn--block{width:100%}
.fp-btn--sm{min-height:40px;font-size:13px;padding:0 12px}
.fp-btn--ghost{min-height:36px;border:1px solid transparent;background:transparent;color:var(--fm-primary);font-size:13px;padding:0 8px}
.fp-seg{display:flex;gap:6px;overflow-x:auto;padding:2px 1px 4px;-webkit-overflow-scrolling:touch}
.fp-seg button{flex:none;min-height:40px;min-width:52px;padding:0 14px;border-radius:999px;border:1px solid var(--fm-line-strong);background:#FFFFFF;color:var(--fm-text-2);font-size:14px;font-weight:900}
.fp-seg button[aria-pressed="true"]{background:var(--fm-text);border-color:var(--fm-text);color:#FFFFFF}
.fp-search{width:100%;min-height:48px;padding:0 14px;border-radius:var(--fm-r-s);border:1px solid var(--fm-line-strong);background:#FFFFFF;color:var(--fm-text);font-size:16px;font-weight:700}
.fp-search::placeholder{color:var(--fm-text-5)}
.fp-alert{border:1px solid var(--fm-line);border-left:4px solid var(--fm-warn);border-radius:var(--fm-r-s);background:#FFFBEB;padding:10px 12px;font-size:13px;font-weight:700;color:var(--fm-text-2);line-height:1.55}
.fp-alert--err{border-left-color:var(--fm-danger);background:#FEF2F2}
.fp-alert--info{border-left-color:var(--fm-primary);background:#EFF6FF}
.fp-alert--ok{border-left-color:var(--fm-live);background:var(--fm-live-bg)}
.fp-empty{padding:28px 14px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center}
.fp-empty b{font-size:16px;font-weight:900}
.fp-skel{height:72px;border-radius:var(--fm-r);background:linear-gradient(90deg,#EEF3F9 0%,#F7FAFD 50%,#EEF3F9 100%);background-size:200% 100%;animation:fp-sh 1.4s linear infinite}
@keyframes fp-sh{0%{background-position:200% 0}100%{background-position:-200% 0}}
/* 선수 */
.fp-pl{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%}
.fp-bd{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:20px;padding:0 4px;border-radius:6px;border:1px solid currentColor;font-family:var(--fm-num);font-weight:800;font-size:12px;letter-spacing:.04em;background:#FFFFFF}
.fp-pl--ty .fp-bd{color:var(--fm-ty-badge)} .fp-pl--ty .fp-nm{color:var(--fm-ty-name)}
.fp-pl--mz .fp-bd{color:var(--fm-mz-badge)} .fp-pl--mz .fp-nm{color:var(--fm-mz-name)}
.fp-pl--other .fp-bd{color:var(--fm-text-4)}
.fp-nm{font-weight:800;min-width:0;overflow-wrap:anywhere;word-break:keep-all;line-height:1.35;padding-left:1px}
.fp-st{flex:none;color:#B7791F;font-size:12px;letter-spacing:-.05em}
.fp-me .fp-nm{text-decoration:underline;text-decoration-color:var(--fm-primary);text-underline-offset:3px;text-decoration-thickness:2px}
.fp-grp{flex:none;display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:6px;border:1px solid #94A3B8;background:#F1F5F9;color:#334155;font-size:12px;font-weight:800}
.fp-li{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:54px;padding:8px 14px;border-radius:var(--fm-r-s);border:1px solid var(--fm-line);background:#FFFFFF;color:var(--fm-text);width:100%;text-align:left}
.fp-li:hover{border-color:var(--fm-line-strong)}
.fp-li-side{display:flex;align-items:center;gap:6px;flex:none;color:var(--fm-text-4);font-size:12px;font-weight:800}
/* 경기 카드 */
.fp-m{background:var(--fm-panel);border:1px solid var(--fm-line);border-left:4px solid var(--fm-line-strong);border-radius:var(--fm-r-s);padding:10px 14px;display:flex;flex-direction:column;gap:8px;min-width:0;box-shadow:0 2px 8px rgba(15,45,85,.04)}
.fp-m--playing{border-left-color:var(--fm-live)} .fp-m--complete{border-left-color:var(--fm-gold-muted)} .fp-m--next{border-left-color:var(--fm-primary)}
.fp-m-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;font-size:12px;font-weight:800;color:var(--fm-text-4)}
.fp-m-head .fp-num{font-size:14px;color:var(--fm-text-2)}
.fp-m-st{white-space:nowrap;font-weight:900}
.fp-m-st--playing{color:var(--fm-live)} .fp-m-st--complete{color:var(--fm-gold)} .fp-m-st--waiting{color:var(--fm-text-4)}
.fp-team{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;min-width:0}
.fp-team-p{display:flex;flex-wrap:wrap;gap:4px 12px;min-width:0}
.fp-team-p .fp-nm{font-size:16px}
.fp-sc{font-family:var(--fm-num);font-size:26px;font-weight:800;line-height:1;min-width:26px;text-align:right;color:var(--fm-text-5)}
.fp-sc--win{color:var(--fm-text)}
.fp-vs{font-family:var(--fm-num);font-size:11px;font-weight:800;letter-spacing:.25em;color:var(--fm-text-5)}
.fp-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:999px;font-size:12px;font-weight:900;white-space:nowrap;border:1px solid var(--fm-line-strong);background:#FFFFFF}
.fp-tag--win{color:var(--fm-live);border-color:var(--fm-live-line);background:var(--fm-live-bg)} .fp-tag--loss{color:var(--fm-text-4)} .fp-tag--gold{color:var(--fm-gold);border-color:var(--fm-gold-muted);background:#FFF9E8}
/* 코트 */
.fp-courts{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
@media (min-width:640px){.fp-courts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fp-court{background:var(--fm-panel);border:1px solid var(--fm-line);border-top:4px solid var(--fm-line-strong);border-radius:var(--fm-r);padding:10px 14px 12px;display:flex;flex-direction:column;gap:8px;min-width:0;box-shadow:var(--fm-shadow)}
.fp-court--live{border-top-color:var(--fm-live)} .fp-court--done{border-top-color:var(--fm-gold-muted)} .fp-court--empty{border-style:dashed;border-top-style:solid;border-color:var(--fm-line-strong);background:#FAFCFE;box-shadow:none}
.fp-court-h{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.fp-cno{display:flex;align-items:baseline;gap:6px}
.fp-cno small{font-family:var(--fm-num);font-size:12px;font-weight:800;letter-spacing:.18em;color:var(--fm-text-4)}
.fp-cno b{font-family:var(--fm-num);font-size:38px;font-weight:800;line-height:.95}
.fp-court--live .fp-cno b{color:var(--fm-live)}
/* NOW PLAYING · UP NEXT */
.fp-now{border:2px solid var(--fm-live-line);border-radius:var(--fm-r);background:var(--fm-live-bg);padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-width:0;box-shadow:0 10px 24px rgba(14,138,99,.10)}
.fp-now-court{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.fp-now-court b{font-family:var(--fm-num);font-size:60px;font-weight:800;line-height:.9;color:var(--fm-live)}
.fp-now-court small{font-family:var(--fm-num);font-size:14px;font-weight:800;letter-spacing:.18em;color:var(--fm-live)}
.fp-next{border:1px solid #BFD3F2;border-left:4px solid var(--fm-primary);border-radius:var(--fm-r);background:#F5F9FF;padding:12px 16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.fp-role{font-size:12px;font-weight:900;color:var(--fm-text-4);min-width:34px}
/* 순위 */
.fp-rk{display:grid;grid-template-columns:34px minmax(0,1fr) auto;align-items:center;gap:8px;padding:10px 8px;border-bottom:1px solid var(--fm-line-soft);min-width:0}
.fp-rk-n{font-family:var(--fm-num);font-size:22px;font-weight:800;text-align:center}
.fp-rk-s{display:flex;gap:10px;font-size:13px;font-weight:800;color:var(--fm-text-3);white-space:nowrap}
.fp-rk-s b{font-family:var(--fm-num);font-size:17px;color:var(--fm-text)}
.fp-rk--me{background:#EFF6FF;border-radius:10px;outline:1px solid #BFD3F2}
.fp-top{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.fp-top > div{border:1px solid var(--fm-line);border-radius:var(--fm-r-s);background:var(--fm-navy-2);padding:10px 8px;display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0;text-align:center}
.fp-top > div:first-child{border-color:var(--fm-gold-muted);background:#FFFBEF}
.fp-top b{font-family:var(--fm-num);font-size:30px;font-weight:800;color:var(--fm-gold);line-height:1}
/* TOP 3 좁은 칸: 배지 · 이름 · 별을 세로로 쌓아 이름이 한 글자씩 꺾이지 않게(잘라서 숨기지 않음) */
.fp-top .fp-pl{flex-direction:column;gap:3px;max-width:100%}
.fp-top .fp-nm{text-align:center;word-break:keep-all;overflow-wrap:anywhere;font-size:15px}
@media (max-width:374px){.fp-top{gap:6px}.fp-top > div{padding:10px 4px}.fp-top .fp-nm{font-size:13px;letter-spacing:-.03em}.fp-top > div > .fp-muted{font-size:11px !important;white-space:nowrap}}
.fp-club{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:10px}
.fp-club > div{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0}
.fp-club img{width:40px;height:40px;object-fit:contain}
.fp-club b{font-family:var(--fm-num);font-size:34px;font-weight:800;line-height:1}
.fp-logos{display:flex;align-items:center;justify-content:center;gap:14px;padding:2px 0}
.fp-logos img{width:64px;height:64px;object-fit:contain}
.fp-logos span{font-size:20px;font-weight:900;color:var(--fm-text-5)}
.fp-slogan{margin:0;text-align:center;font-family:var(--fm-num);font-weight:800;letter-spacing:.24em;font-size:12px;color:var(--fm-text-4)}
.fp-info{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.fp-info > div,.fp-info > a{background:#FFFFFF;border:1px solid var(--fm-line);border-radius:var(--fm-r-s);padding:10px 12px;min-width:0}
.fp-info small{display:block;font-family:var(--fm-num);font-size:11px;font-weight:800;letter-spacing:.14em;color:var(--fm-text-4)}
.fp-info b{display:block;font-size:15px;font-weight:900;margin-top:2px;overflow-wrap:anywhere;padding-left:1px}
.fp-info .fp-wide{grid-column:1 / -1}
.fp-info a.fp-info-link{display:flex;flex-direction:column;gap:0;color:inherit;box-shadow:0 2px 8px rgba(15,45,85,.04)}
.fp-info a.fp-info-link:active{background:var(--fm-panel-head)}
.fp-info-more{margin-top:6px;font-size:12px;font-weight:900;color:var(--fm-primary)}
.fp-sec-link{color:var(--fm-primary)!important;font-weight:900}
/* 화면 제목 + 뒤로가기(HOME 제외) */
.fp-ptitle{display:flex;align-items:center;gap:8px;min-width:0}
.fp-ptitle > div{min-width:0}
.fp-back{flex:none;width:44px;height:44px;margin-left:-6px;display:inline-flex;align-items:center;justify-content:center;border-radius:12px;border:1px solid var(--fm-line);background:#FFFFFF;color:var(--fm-text-2)}
.fp-back svg{width:20px;height:20px}
.fp-back:active{background:var(--fm-panel-head)}
/* HOME 허브(F11) */
.fp-hero{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;padding:16px 14px 14px}
.fp-hero .fp-h1{font-size:20px}
.fp-mycta{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;min-height:72px;padding:12px 16px;border-radius:var(--fm-r);background:linear-gradient(90deg,var(--fm-primary) 0%,var(--fm-primary-2) 100%);color:#FFFFFF;box-shadow:0 12px 26px rgba(37,99,235,.22)}
.fp-mycta b{display:block;font-family:var(--fm-num);font-size:18px;font-weight:800;letter-spacing:.12em}
.fp-mycta span{display:block;font-size:13px;font-weight:700;color:#E6F0FF;line-height:1.4;overflow-wrap:anywhere}
.fp-mycta svg{width:26px;height:26px;flex:none}
/* 참가자 결과 입력(F11) */
.fp-pass{border:1px solid #BFD3F2;border-radius:var(--fm-r);background:#FFFFFF;padding:12px 14px;display:flex;flex-direction:column;gap:8px;min-width:0}
.fp-pass-h{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;font-size:13px;font-weight:900;color:var(--fm-text-2)}
.fp-sheet-bg{position:fixed;inset:0;z-index:80;background:rgba(15,39,71,.42);display:flex;align-items:flex-end;justify-content:center}
.fp-sheet{width:100%;max-width:560px;max-height:calc(100dvh - 24px);overflow-y:auto;background:#FFFFFF;border-radius:20px 20px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:12px;box-shadow:0 -10px 30px rgba(15,39,71,.18)}
@media (min-width:640px){.fp-sheet-bg{align-items:center}.fp-sheet{border-radius:20px}}
.fp-score{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.fp-score-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;border:1px solid var(--fm-line);border-radius:var(--fm-r-s);padding:10px 12px;background:var(--fm-navy-2)}
.fp-score-row--me{border-color:#BFD3F2;background:#F5F9FF}
.fp-step{display:flex;align-items:center;gap:6px}
.fp-step button{width:44px;height:44px;border-radius:12px;border:1px solid var(--fm-line-strong);background:#FFFFFF;color:var(--fm-text);font-size:22px;font-weight:900;line-height:1}
.fp-step output{min-width:44px;text-align:center;font-family:var(--fm-num);font-size:34px;font-weight:800;line-height:1}
.fp-rules{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:2px;font-size:13px;font-weight:700;color:var(--fm-text-2);line-height:1.5}
/* 하단 메뉴 */
/* sticky 기준선은 스크롤 컨테이너 padding 안쪽 → 같은 값만큼 내려 화면 맨 아래에 붙인다(아래로 본문이 지나가는 띠 제거) · 불투명 배경 */
/* F21: 메뉴 높이 78px(+ 기기 safe-area 는 nav padding 으로 따로) · 아이콘 27px · 글씨 14~15px/700 · 비활성 진한 Slate · 활성 = 아이콘 뒤 연한 Blue pill + Blue 글씨 */
.fp-nav{position:sticky;bottom:calc(-1 * var(--page-bottom-safe, 0px));z-index:30;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));background:#FFFFFF;border-top:1px solid var(--fm-line);box-shadow:0 -4px 16px rgba(15,45,85,.08);padding-bottom:env(safe-area-inset-bottom,0px)}
.fp-nav a{min-height:78px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:6px 2px;font-size:14px;font-weight:700;line-height:1.15;color:var(--fm-text-3);min-width:0;-webkit-tap-highlight-color:transparent}
.fp-nav a[aria-current="page"]{color:var(--fm-primary)}
.fp-nav-ico{display:flex;align-items:center;justify-content:center;width:52px;height:34px;border-radius:999px;flex:none}
.fp-nav a[aria-current="page"] .fp-nav-ico{background:#E6EFFE}
.fp-nav svg{width:27px;height:27px}
.fp-nav-lb{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
@media (min-width:360px){.fp-nav a{font-size:15px}}
/* POWERED BY TEYEON SYSTEM — 경기 정보보다 낮은 우선순위(카드 · 그림자 없음) */
.fp-pw{margin-top:10px;padding:16px 4px 4px;border-top:1px solid var(--fm-line);display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center}
.fp-pw-e{margin:0;font-size:11px;font-weight:800;letter-spacing:.24em;color:var(--fm-text-5)}
.fp-pw-t{margin:0;font-size:15px;font-weight:800;letter-spacing:.2em;color:var(--fm-text-3)}
.fp-pw-d{margin:0;font-size:12px;color:var(--fm-text-4)}
.fp-pw-a{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:8px}
.fp-pw-a a{min-height:40px;display:inline-flex;align-items:center;padding:0 12px;border-radius:10px;border:1px solid var(--fm-line);background:#FFFFFF;color:var(--fm-text-3);font-size:12px;font-weight:800}
@media (prefers-reduced-motion:reduce){.fp-skel{animation:none}.fp-root *{transition:none!important;animation:none!important}}
`;
