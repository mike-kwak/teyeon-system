// FRIENDSHIP 경기 운영(F4) 전용 스타일 — .fa-root 아래에서만(전역 CSS 변경 없음).
//   D4 ALive · AScore · AClose 기준. 그룹(A/B) 칩은 중립 슬레이트 — 클럽 색(TEYEON Blue · MINAMZ Burnt Orange)과 섞지 않는다.

export const OP_CSS = `
.fa-root .op-kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.fa-root .op-kpi > div{background:#FFFFFF;border:1px solid var(--fa-line);border-radius:12px;padding:8px 6px;display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0}
.fa-root .op-kpi b{font-family:var(--fa-num);font-size:26px;font-weight:800;line-height:1}
.fa-root .op-kpi span{font-size:12px;font-weight:800;color:var(--fa-text-2);white-space:nowrap}
.fa-root .op-prog{height:8px;border-radius:999px;background:var(--fa-line-soft);overflow:hidden}
.fa-root .op-prog > i{display:block;height:100%;background:var(--fa-ok)}
.fa-root .op-filter{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;-webkit-overflow-scrolling:touch}
.fa-root .op-filter button{flex:none;min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--fa-line-input);background:#FFFFFF;color:var(--fa-text);font-size:14px;font-weight:900}
.fa-root .op-filter button[aria-pressed="true"]{background:var(--fa-header);border-color:var(--fa-header);color:#FFFFFF}
.fa-root .op-courts{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
@media (min-width:700px){.fa-root .op-courts{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-width:1200px){.fa-root .op-courts{grid-template-columns:repeat(3,minmax(0,1fr))}}
.fa-root .op-court{background:#FFFFFF;border:1px solid var(--fa-line);border-top:4px solid var(--fa-line-input);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.fa-root .op-court--live{border-top-color:var(--fa-ok)}
.fa-root .op-court--result{border-top-color:#C99A1E}
.fa-root .op-court--empty{border-style:dashed;border-top-style:solid}
.fa-root .op-ch{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.fa-root .op-cno{display:flex;align-items:baseline;gap:6px;min-width:0}
.fa-root .op-cno small{font-size:11px;font-weight:800;letter-spacing:.14em;color:var(--fa-text-3)}
.fa-root .op-cno b{font-family:var(--fa-num);font-size:30px;font-weight:800;line-height:1}
.fa-root .op-grp{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;border:1px solid #94A3B8;background:#F1F5F9;color:#334155;font-size:12px;font-weight:900;white-space:nowrap}
.fa-root .op-meta{font-size:13px;font-weight:700;color:var(--fa-text-2);overflow-wrap:anywhere}
.fa-root .op-state{font-size:12px;font-weight:900;white-space:nowrap}
.fa-root .op-state--live{color:var(--fa-ok)}
.fa-root .op-state--result{color:#8A6510}
.fa-root .op-state--empty{color:var(--fa-text-3)}
.fa-root .op-teams{display:flex;flex-direction:column;gap:6px;min-width:0}
.fa-root .op-team{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;min-width:0}
.fa-root .op-team-p{display:flex;flex-wrap:wrap;gap:4px 10px;min-width:0}
.fa-root .op-team-p .fa-pl{min-width:0;max-width:100%}
.fa-root .op-team-p .fa-nm{overflow-wrap:anywhere;word-break:keep-all}
.fa-root .op-sc{font-family:var(--fa-num);font-size:26px;font-weight:800;line-height:1;min-width:28px;text-align:right}
.fa-root .op-sc--win{color:var(--fa-ok)}
.fa-root .op-vs{font-size:11px;font-weight:900;letter-spacing:.2em;color:var(--fa-text-4)}
.fa-root .op-acts{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:8px}
.fa-root .op-acts .fa-btn{padding:0 10px;white-space:normal}
.fa-root .op-q{display:flex;flex-direction:column;gap:8px;padding:12px 0;border-top:1px solid var(--fa-line-soft);min-width:0}
.fa-root .op-q:first-child{border-top:0;padding-top:0}
.fa-root .op-why{font-size:13px;font-weight:800;color:var(--fa-warn)}
.fa-root .op-why--mute{color:var(--fa-text-3)}
.fa-root .op-mini{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--fa-line-soft);min-width:0}
.fa-root .op-mini:first-child{border-top:0}
.fa-root .op-mini-s{font-family:var(--fa-num);font-size:20px;font-weight:800;white-space:nowrap}
.fa-root .op-rk{display:grid;grid-template-columns:28px minmax(0,1fr) auto auto;align-items:center;gap:8px;padding:6px 0;font-size:14px;font-weight:800}
.fa-root .op-rk b{font-family:var(--fa-num);font-size:20px}
.fa-root .op-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:8px}
.fa-root .op-pick button{min-height:64px;border-radius:12px;border:2px solid var(--fa-line-input);background:#FFFFFF;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-weight:900;color:var(--fa-text)}
.fa-root .op-pick button b{font-family:var(--fa-num);font-size:28px;line-height:1}
.fa-root .op-pick button small{font-size:11px;color:var(--fa-text-3)}
.fa-root .op-pick button[aria-pressed="true"]{border-color:var(--fa-primary);background:var(--fa-info-bg)}
/* 점수 +/− (D4 AScore 채택안) — 버튼 최소 64px(현장 한 손 조작) */
.fa-root .op-score{display:flex;flex-direction:column;gap:10px}
.fa-root .op-st{border:2px solid var(--fa-line);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:10px;background:#FFFFFF;min-width:0}
.fa-root .op-st--win{border-color:var(--fa-ok);background:var(--fa-ok-bg)}
.fa-root .op-st-h{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:900;color:var(--fa-text-3)}
.fa-root .op-stepper{display:grid;grid-template-columns:64px minmax(0,1fr) 64px;align-items:center;gap:8px}
.fa-root .op-stepper button{height:64px;border-radius:14px;border:1px solid var(--fa-line-input);background:#FFFFFF;font-size:32px;font-weight:900;color:var(--fa-text);touch-action:manipulation;-webkit-user-select:none;user-select:none}
.fa-root .op-stepper button:disabled{opacity:.4}
.fa-root .op-stepper output{font-family:var(--fa-num);font-size:52px;font-weight:800;line-height:1;text-align:center}
.fa-root .op-cmp{display:flex;align-items:center;justify-content:center;gap:10px;font-family:var(--fa-num);font-size:24px;font-weight:800}
.fa-root .op-sel{width:100%;min-height:48px;border-radius:10px;border:1px solid var(--fa-line-input);background:#FFFFFF;padding:0 10px;font-size:15px;font-weight:700;color:var(--fa-text)}
.fa-root .op-sel--err{border-color:var(--fa-err)}
.fa-root .op-slots{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
@media (min-width:560px){.fa-root .op-slots{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fa-root .op-sum{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.fa-root .op-sum > div{border:1px solid var(--fa-line);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:2px;background:#FFFFFF}
.fa-root .op-sum b{font-family:var(--fa-num);font-size:28px;font-weight:800;line-height:1}
.fa-root .op-sum span{font-size:12px;font-weight:800;color:var(--fa-text-2)}
`;
