// @ts-nocheck
// Visual layer intentionally isolated for realism design integration; data/nav cores remain strictly typed.
// WorkNerve Workspace — realistic professional product surface (initial base).
// Real NextGen data only. Clean business vocabulary; no fantasy art direction.
// The visual layer is intentionally isolated in this component + WS_CSS so the
// realism design exploration can be applied without touching data/API/nav cores.
import { buildWorkspace, searchWorkspace, fmtDate, fmtDateTime, fmtClockSgt, msToDate, PROVENANCE_LABEL, COVERAGE_LABEL, STATE_LABEL, PHASE_STATE_LABEL, LIFECYCLE_LABEL, DAY_MS } from './data.ts';
import { WorkspaceNavigation, timeToX, xToTime, visibleTimeRange, timeZoomFactor, clamp, cloneState, DEPTH_LABELS, DEPTH_SUBLABELS } from './interaction.ts';

const WS_CSS = `
.wnw-root{position:absolute;inset:0;overflow:hidden;background:#f3f1ec;color:#1c292d;font-family:"Segoe UI Variable","Segoe UI","Microsoft YaHei UI","Noto Sans SC",sans-serif;font-size:13px;line-height:1.5;-webkit-font-smoothing:antialiased;outline:none;user-select:none;}
.wnw-root *{box-sizing:border-box;}
.wnw-top{position:absolute;left:0;right:0;top:0;height:54px;background:#fbfaf7;border-bottom:1px solid #d8d5cd;display:flex;align-items:center;gap:18px;padding:0 20px;z-index:20;}
.wnw-brand{display:flex;align-items:center;gap:10px;flex:none;}
.wnw-mark{width:28px;height:28px;border-radius:6px;background:#1e4d50;color:#f7f5ef;display:grid;place-items:center;font:700 15px Georgia,serif;}
.wnw-name{font-weight:700;font-size:15px;letter-spacing:.01em;color:#17262a;}
.wnw-product{font-size:11px;font-weight:600;letter-spacing:.09em;color:#6f7b7c;text-transform:uppercase;border-left:1px solid #d8d5cd;padding-left:12px;margin-left:2px;}
.wnw-crumb{display:flex;align-items:center;gap:7px;min-width:0;font-size:12.5px;color:#5e6b6c;margin-left:8px;overflow:hidden;white-space:nowrap;}
.wnw-crumb button{border:0;background:transparent;padding:3px 5px;border-radius:4px;cursor:pointer;font:inherit;color:#31484a;}
.wnw-crumb button:hover{background:#eae7df;color:#122225;}
.wnw-crumb .sep{opacity:.4;}
.wnw-crumb .curr{color:#17262a;font-weight:600;overflow:hidden;text-overflow:ellipsis;}
.wnw-top-spacer{flex:1;}
.wnw-snapshot{display:flex;align-items:center;gap:8px;font-size:11.5px;color:#586567;font-variant-numeric:tabular-nums;white-space:nowrap;flex:none;}
.wnw-dot{width:7px;height:7px;border-radius:50%;background:#2c7a5a;box-shadow:0 0 0 3px rgba(44,122,90,.12);}
.wnw-dot.busy{background:#ad6a24;box-shadow:0 0 0 3px rgba(173,106,36,.14);}
.wnw-snapshot strong{color:#213236;font-weight:650;}
.wnw-actions{display:flex;align-items:center;gap:6px;flex:none;}
.wnw-btn{display:inline-flex;align-items:center;gap:6px;height:31px;padding:0 11px;border:1px solid #d2cfc7;border-radius:5px;background:#fdfcf9;color:#26393c;font:600 12px inherit;cursor:pointer;white-space:nowrap;}
.wnw-btn:hover{background:#f1efe9;border-color:#bdb9ae;}
.wnw-btn:focus-visible{outline:2px solid #1e4d50;outline-offset:2px;}
.wnw-btn.primary{background:#1e4d50;border-color:#1e4d50;color:#f8f6f0;}
.wnw-btn.primary:hover{background:#173f42;}
.wnw-btn.quiet{border-color:transparent;background:transparent;color:#5d6a6c;}
.wnw-btn.quiet:hover{background:#eeece5;color:#223437;}
.wnw-btn kbd{font:500 10px Consolas,monospace;color:#778385;border:1px solid #d8d4cb;border-radius:3px;padding:1px 4px;background:#f5f3ed;}
.wnw-btn.primary kbd{color:#d3e1df;border-color:#497073;background:#28595c;}
.wnw-sub{position:absolute;left:0;right:0;top:54px;height:42px;background:#f7f5f0;border-bottom:1px solid #dedbd3;display:flex;align-items:center;padding:0 20px;gap:16px;z-index:19;}
.wnw-levels{display:flex;align-items:center;gap:2px;background:#eae8e1;border-radius:6px;padding:3px;}
.wnw-levels .lab{font-size:10.5px;font-weight:650;letter-spacing:.08em;color:#7a8381;padding:0 8px 0 5px;text-transform:uppercase;}
.wnw-level{border:0;background:transparent;border-radius:4px;padding:4px 10px;font:600 12px inherit;color:#637072;cursor:pointer;display:flex;align-items:center;gap:6px;}
.wnw-level .num{font:600 10px Consolas,monospace;color:#8a9290;}
.wnw-level.is-active{background:#fffdf9;color:#17292c;box-shadow:0 1px 2px rgba(32,40,38,.1);}
.wnw-level.is-active .num{color:#1e4d50;}
.wnw-level:hover:not(.is-active){color:#243b3d;}
.wnw-submeta{display:flex;align-items:center;gap:16px;font-size:11.5px;color:#6a7676;white-space:nowrap;overflow:hidden;}
.wnw-submeta b{color:#2e4346;font-weight:650;}
.wnw-submeta .mono{font-family:"Cascadia Mono",Consolas,monospace;font-size:11px;}
.wnw-surface{position:absolute;left:0;right:0;top:96px;bottom:0;overflow:hidden;background:#f3f1ec;}
.wnw-timeline{position:absolute;top:0;bottom:0;left:228px;right:22px;overflow:hidden;cursor:grab;}
.wnw-timeline.is-panning{cursor:grabbing;}
.wnw-timeline svg{position:absolute;inset:0;display:block;}
.wnw-gutter{position:absolute;left:0;top:0;bottom:0;width:228px;padding:38px 14px 16px 20px;background:#f7f5f0;border-right:1px solid #dfdcd4;z-index:3;overflow:hidden;}
.wnw-gutter-title{font-size:10.5px;font-weight:700;letter-spacing:.1em;color:#7a8482;text-transform:uppercase;margin-bottom:10px;}
.wnw-sys{display:flex;align-items:flex-start;gap:9px;padding:0 6px;border-radius:6px;}
.wnw-sys:hover{background:#eeece5;}
.wnw-sys .swatch{width:8px;height:8px;border-radius:2px;margin-top:5px;flex:none;}
.wnw-sys .nm{font-weight:650;font-size:12.5px;color:#23383b;line-height:1.35;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}
.wnw-sys .meta{font-size:11px;color:#748080;margin-top:1px;font-variant-numeric:tabular-nums;}
.wnw-lane{position:absolute;pointer-events:none;}
.wnw-bar{position:absolute;pointer-events:auto;cursor:pointer;border-radius:3px;border:1px solid;background-clip:padding-box;}
.wnw-bar:hover,.wnw-bar.is-hover{border-color:#1e4d50;box-shadow:0 0 0 1px rgba(30,77,80,.35),0 2px 5px rgba(30,45,45,.1);}
.wnw-bar:focus-visible{outline:2px solid #1e4d50;outline-offset:2px;}
.wnw-bar .accent{position:absolute;left:0;top:0;bottom:0;width:3px;border-radius:2px 0 0 2px;}
.wnw-bar-label{position:absolute;pointer-events:none;display:flex;align-items:baseline;gap:6px;white-space:nowrap;overflow:hidden;max-width:280px;font-size:11.5px;line-height:16px;height:16px;color:#223437;}
.wnw-bar-label .id{font:650 11px "Cascadia Mono",Consolas,monospace;color:#1e4d50;flex:none;}
.wnw-bar-label .ttl{font-weight:500;overflow:hidden;text-overflow:ellipsis;color:#354649;}
.wnw-bar-label .flag{font:650 10px inherit;color:#9a4f2b;flex:none;}
.wnw-marker{position:absolute;pointer-events:none;}
.wnw-today{position:absolute;top:0;bottom:0;width:1px;background:#b45532;opacity:.75;pointer-events:none;z-index:1;}
.wnw-today-tag{position:absolute;top:21px;transform:translateX(-50%);background:#b45532;color:#fff9f0;font:650 10px "Segoe UI",sans-serif;letter-spacing:.04em;padding:2px 6px;border-radius:3px;white-space:nowrap;z-index:4;}
.wnw-axis-label{position:absolute;top:4px;transform:translateX(0);font:500 10.5px "Cascadia Mono",Consolas,monospace;color:#7c8684;white-space:nowrap;}
.wnw-toast{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);background:#23373a;color:#f6f3eb;padding:8px 14px;border-radius:5px;font-size:12px;box-shadow:0 4px 14px rgba(20,30,30,.18);z-index:30;max-width:70%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wnw-depth-panel{position:absolute;left:26px;right:26px;top:20px;bottom:18px;display:flex;flex-direction:column;gap:14px;overflow:hidden;}
.wnw-crumbrow{display:flex;align-items:center;gap:10px;flex:none;height:34px;}
.wnw-back{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border:1px solid #d4d0c7;border-radius:5px;background:#fbfaf6;font:600 11.5px inherit;color:#34494b;cursor:pointer;}
.wnw-back:hover{background:#eeebe4;}
.wnw-object-head{display:flex;align-items:baseline;gap:10px;min-width:0;}
.wnw-object-head h1{margin:0;font:650 20px/1.25 inherit;letter-spacing:-.01em;color:#15272a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wnw-object-head .oid{font:600 12px "Cascadia Mono",Consolas,monospace;color:#1e4d50;white-space:nowrap;}
.wnw-chip{display:inline-flex;align-items:center;gap:5px;height:23px;padding:0 8px;border-radius:4px;font:600 11px inherit;white-space:nowrap;border:1px solid transparent;}
.wnw-chip.neutral{background:#eae7df;color:#465759;border-color:#dedad1;}
.wnw-chip.active{background:#e3efea;color:#1f5e4a;border-color:#bfd8cd;}
.wnw-chip.blocked{background:#f6e8df;color:#974a28;border-color:#e8cdbd;}
.wnw-chip.unknown{background:#f2efe4;color:#78652c;border-color:#e3dcc4;}
.wnw-chip.done{background:#e8edf0;color:#3d5a64;border-color:#cfdadd;}
.wnw-chip.warn{background:#f7ece4;color:#9a4f2b;border-color:#e9d0c0;}
.wnw-req-grid{flex:1;min-height:0;display:grid;grid-template-columns:minmax(300px,342px) minmax(0,1fr);gap:22px;}
.wnw-panel{background:#fbfaf7;border:1px solid #dcd9d1;border-radius:7px;min-height:0;overflow:auto;scrollbar-width:thin;}
.wnw-summary{padding:18px 18px 20px;display:flex;flex-direction:column;gap:11px;}
.wnw-kicker{font:700 10px inherit;letter-spacing:.11em;color:#7b8583;text-transform:uppercase;}
.wnw-summary h2{margin:0;font:650 21px/1.3 inherit;letter-spacing:-.01em;color:#16292c;}
.wnw-summary .sub{font:500 11.5px "Cascadia Mono",Consolas,monospace;color:#607173;}
.wnw-cue{margin:0;padding:10px 11px;background:#f1efe8;border-left:2px solid #1e4d50;border-radius:0 4px 4px 0;font-size:12.5px;line-height:1.65;color:#2d4144;}
.wnw-cue b{font-weight:650;color:#17292c;}
.wnw-facts{display:grid;grid-template-columns:1fr 1fr;gap:9px 14px;padding-top:3px;}
.wnw-fact .k{font-size:10.5px;font-weight:650;letter-spacing:.04em;color:#7c8583;margin-bottom:1px;}
.wnw-fact .v{font-size:12.5px;font-weight:550;color:#213639;overflow-wrap:anywhere;}
.wnw-fact.wide{grid-column:1/-1;}
.wnw-sec-title{display:flex;align-items:center;justify-content:space-between;font:650 11px inherit;letter-spacing:.05em;color:#496062;padding-bottom:5px;border-bottom:1px solid #e2dfd7;margin-top:3px;}
.wnw-sec-title span{font-weight:500;color:#7d8886;letter-spacing:0;}
.wnw-list{display:flex;flex-direction:column;gap:6px;}
.wnw-row{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:7px 9px;border:1px solid #e1ded6;border-radius:5px;background:#fffefb;font-size:12px;}
.wnw-row .t{font-weight:600;color:#203538;}
.wnw-row .s{font-size:11px;color:#6a7878;margin-top:1px;font-variant-numeric:tabular-nums;}
.wnw-row.clickable{cursor:pointer;}
.wnw-row.clickable:hover{border-color:#aebcbb;background:#f6f5ef;}
.wnw-muted{color:#748180;font-size:12px;}
.wnw-neighbor{display:flex;align-items:flex-start;gap:8px;padding:7px 9px;border:1px solid #dedbd3;border-radius:5px;background:#fffefb;cursor:pointer;font-size:12px;text-align:left;color:#263c3f;width:100%;}
.wnw-neighbor:hover{border-color:#1e4d50;background:#f4f7f4;}
.wnw-neighbor .nid{font:650 11px "Cascadia Mono",Consolas,monospace;color:#1e4d50;flex:none;}
.wnw-neighbor .note{font-size:11px;color:#6e7b7b;line-height:1.45;}
.wnw-phase-map{position:relative;flex:1;min-height:0;background:#fbfaf7;border:1px solid #dcd9d1;border-radius:7px;overflow:hidden;}
.wnw-phase-canvas{position:absolute;left:0;right:0;top:36px;bottom:0;overflow:hidden;cursor:grab;}
.wnw-phase-canvas.is-panning{cursor:grabbing;}
.wnw-phase-block{position:absolute;pointer-events:auto;background:#fffefb;border:1px solid #cfd5d0;border-radius:6px;padding:8px 11px 9px;cursor:pointer;box-shadow:0 1px 2px rgba(30,45,42,.06);overflow:hidden;}
.wnw-phase-block:hover{border-color:#1e4d50;box-shadow:0 2px 6px rgba(25,50,48,.1);}
.wnw-phase-block.is-current{border-color:#1e4d50;border-left-width:3px;background:#fffefb;}
.wnw-phase-block .ord{font:650 10px "Cascadia Mono",Consolas,monospace;color:#788582;letter-spacing:.03em;}
.wnw-phase-block h3{margin:1px 0 4px;font:650 13.5px/1.3 inherit;color:#14272a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wnw-phase-block .dates{font:500 10.5px "Cascadia Mono",Consolas,monospace;color:#5f7070;font-variant-numeric:tabular-nums;white-space:nowrap;}
.wnw-phase-block .foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:5px;font-size:10.5px;color:#617171;white-space:nowrap;}
.wnw-tasks{display:flex;flex-direction:column;gap:1px;border:1px solid #dcd9d1;border-radius:7px;background:#fbfaf7;overflow:auto;}
.wnw-task-head{display:grid;grid-template-columns:minmax(180px,2.2fr) 104px 140px 118px 126px;gap:12px;padding:9px 14px;border-bottom:1px solid #dcd9d1;font:650 10.5px inherit;letter-spacing:.06em;color:#7c8583;background:#f5f3ed;position:sticky;top:0;z-index:2;}
.wnw-task-row{display:grid;grid-template-columns:minmax(180px,2.2fr) 104px 140px 118px 126px;gap:12px;padding:10px 14px;border-bottom:1px solid #e8e5dd;align-items:start;cursor:pointer;background:#fbfaf7;}
.wnw-task-row:hover{background:#f1f4f1;}
.wnw-task-row .ttl{font-weight:600;color:#1d3235;line-height:1.45;}
.wnw-task-row .tid{font:500 10.5px "Cascadia Mono",Consolas,monospace;color:#788582;display:block;margin-top:1px;}
.wnw-task-row .cell{font-size:11.5px;color:#3f5355;line-height:1.55;}
.wnw-task-row .cell .sub{color:#7a8685;font-size:11px;}
.wnw-deep-grid{flex:1;min-height:0;display:grid;grid-template-columns:minmax(300px,0.92fr) minmax(360px,1.25fr) minmax(260px,0.88fr);gap:16px;}
.wnw-deep-col{padding:16px 17px;display:flex;flex-direction:column;gap:10px;}
.wnw-deep-col h2{margin:0;font:650 20px/1.32 inherit;color:#15282b;}
.wnw-deep-col h3{margin:0 0 2px;font:650 14px/1.4 inherit;color:#1c3336;}
.wnw-evidence{border:1px solid #dedbd3;border-radius:6px;background:#fffefb;padding:9px 10px;cursor:pointer;text-align:left;display:flex;flex-direction:column;gap:3px;width:100%;}
.wnw-evidence:hover{border-color:#1e4d50;background:#f5f8f5;}
.wnw-evidence .lbl{font-weight:600;color:#1d3235;font-size:12.5px;line-height:1.45;}
.wnw-evidence .meta{font-size:11px;color:#6a7979;display:flex;gap:8px;flex-wrap:wrap;font-variant-numeric:tabular-nums;}
.wnw-tag{display:inline-flex;align-items:center;height:20px;padding:0 6px;border-radius:3px;border:1px solid #d7d3ca;background:#f5f3ed;font:600 10.5px inherit;color:#4d6264;white-space:nowrap;}
.wnw-tag.ok{color:#215d4b;border-color:#bfd7cc;background:#e8f1ed;}
.wnw-tag.partial{color:#7a5b1e;border-color:#e0d4b1;background:#f6f0de;}
.wnw-tag.missing{color:#8d4b30;border-color:#e7ccbd;background:#f8ece5;}
.wnw-inspector{position:absolute;right:24px;top:112px;width:356px;max-height:calc(100% - 136px);overflow:auto;background:#fbfaf7;border:1px solid #c9c6bd;border-radius:8px;box-shadow:0 10px 30px rgba(24,38,38,.16);z-index:40;padding:15px 17px 17px;user-select:text;}
.wnw-inspector .ih{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:7px;}
.wnw-inspector .ik{font:700 10px inherit;letter-spacing:.1em;color:#6e7c7c;text-transform:uppercase;}
.wnw-inspector h3{margin:0 0 9px;font:650 17px/1.35 inherit;color:#172b2e;overflow-wrap:anywhere;}
.wnw-close{border:1px solid #d7d3ca;background:#f4f2ec;color:#526365;border-radius:4px;width:25px;height:25px;display:grid;place-items:center;cursor:pointer;font-size:14px;line-height:1;}
.wnw-close:hover{background:#e9e6de;}
.wnw-dl{display:grid;grid-template-columns:92px 1fr;gap:6px 10px;margin:0;font-size:12px;}
.wnw-dl dt{font-weight:650;color:#7a8583;font-size:11px;}
.wnw-dl dd{margin:0;color:#22373a;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;}
.wnw-inspector .isec{margin-top:11px;padding-top:9px;border-top:1px solid #e2dfd7;font-size:11.5px;color:#5c6e70;line-height:1.55;}
.wnw-inspector .isec b{color:#213739;}
.wnw-overlay{position:absolute;inset:0;background:rgba(32,39,38,.26);z-index:60;display:flex;align-items:flex-start;justify-content:center;padding-top:78px;}
.wnw-search{width:min(680px,calc(100% - 48px));background:#fbfaf7;border:1px solid #bbb8ae;border-radius:9px;box-shadow:0 18px 50px rgba(15,28,27,.24);overflow:hidden;user-select:text;}
.wnw-search-head{display:flex;align-items:center;gap:9px;padding:12px 14px;border-bottom:1px solid #e1ded6;}
.wnw-search-head input{flex:1;border:0;outline:0;background:transparent;font:500 15px inherit;color:#17292c;}
.wnw-search-head input::placeholder{color:#8a9390;}
.wnw-search-results{max-height:min(470px,calc(100vh - 210px));overflow:auto;padding:6px;}
.wnw-search-group{font:650 10px inherit;letter-spacing:.09em;color:#818b89;text-transform:uppercase;padding:7px 8px 4px;}
.wnw-search-item{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;text-align:left;padding:7px 9px;border-radius:5px;cursor:pointer;color:#24393b;font:inherit;}
.wnw-search-item:hover,.wnw-search-item.is-active{background:#e9eeea;}
.wnw-badge{display:inline-grid;place-items:center;min-width:26px;height:22px;padding:0 5px;border-radius:4px;background:#e5eae6;color:#1e4d50;font:650 10.5px inherit;flex:none;}
.wnw-search-item .st{display:flex;flex-direction:column;min-width:0;}
.wnw-search-item .st b{font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.wnw-search-item .st span{font-size:11px;color:#73807f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.wnw-search-foot{display:flex;gap:14px;padding:7px 13px;border-top:1px solid #e1ded6;font-size:10.5px;color:#7c8886;background:#f5f3ed;}
.wnw-search-foot kbd{font:500 10px Consolas,monospace;border:1px solid #d7d3ca;border-radius:3px;padding:0 4px;background:#fbfaf7;}
.wnw-state{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:11px;background:#f3f1ec;color:#22373a;text-align:center;padding:36px;font-family:"Segoe UI Variable","Segoe UI","Microsoft YaHei UI",sans-serif;}
.wnw-state .k{font:700 10.5px inherit;letter-spacing:.11em;color:#7a8583;text-transform:uppercase;}
.wnw-state h2{margin:0;font:650 23px/1.3 inherit;color:#172b2e;}
.wnw-state p{margin:0;max-width:540px;font-size:13px;line-height:1.7;color:#5d6e70;}
.wnw-state .acts{display:flex;gap:9px;margin-top:5px;}
.wnw-state.dark{background:#e9e6de;}
.wnw-legend{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:#6e7b7b;}
.wnw-legend i{display:inline-block;width:12px;height:0;border-top:1px solid #7f8d8b;}
.wnw-nowrap{white-space:nowrap;}
`;

const ICON_SEARCH = null;
function svgIcon(React: any, name: string, size = 14) {
  const h = React.createElement; const p = { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' };
  if (name === 'search') return h('svg', p, h('circle', { cx: 7, cy: 7, r: 4.4 }), h('path', { d: 'M10.4 10.4 14 14' }));
  if (name === 'chevron') return h('svg', p, h('path', { d: 'm6 3.5 4.5 4.5L6 12.5' }));
  if (name === 'back') return h('svg', p, h('path', { d: 'M9.5 3.5 5 8l4.5 4.5' }));
  if (name === 'layers') return h('svg', p, h('path', { d: 'M8 1.8 14 5l-6 3.2L2 5l6-3.2Z' }), h('path', { d: 'M2 8l6 3.2L14 8M2 11l6 3.2L14 11' }));
  if (name === 'clock') return h('svg', p, h('circle', { cx: 8, cy: 8, r: 5.6 }), h('path', { d: 'M8 4.8V8l2.1 1.4' }));
  if (name === 'lock') return h('svg', p, h('rect', { x: 3, y: 7, width: 10, height: 7, rx: 1.5 }), h('path', { d: 'M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7' }));
  if (name === 'relation') return h('svg', p, h('circle', { cx: 3.2, cy: 8, r: 1.8 }), h('circle', { cx: 12.8, cy: 4, r: 1.8 }), h('circle', { cx: 12.8, cy: 12, r: 1.8 }), h('path', { d: 'M4.8 7.3 11 4.7M4.8 8.7 11 11.3' }));
  return h('svg', p, h('circle', { cx: 8, cy: 8, r: 4 }));
}
const TYPE_LABEL: Record<string, string> = { requirement: '需求', phase: '阶段', task: '任务', evidence: '证据', document: '文档', person: '人员', system: '系统', event: '事件', agentActivity: 'Agent 活动', agent: 'Agent 身份' };
function timeStepMs(msPerPx: number): number {
  const pxPerDay = DAY_MS / msPerPx; const options = [1, 2, 3, 7, 14, 28, 56, 112];
  for (const d of options) if (d * pxPerDay >= 68) return d * DAY_MS;
  return 112 * DAY_MS;
}

export function createWorkspaceApp(React: any, AtlasFallback: any) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);
  return function WorkspaceApp() {
    const [phase, setPhase] = React.useState('probing');
    const [detail, setDetail] = React.useState('');
    const [snapshot, setSnapshot] = React.useState(null);
    const [view, setView] = React.useState(null);
    const [state, setState] = React.useState(null);
    const [hoverId, setHoverId] = React.useState(null);
    const [dims, setDims] = React.useState({ width: 1000, height: 700 });
    const [query, setQuery] = React.useState('');
    const [searchOpen, setSearchOpen] = React.useState(false);
    const [searchActive, setSearchActive] = React.useState(0);
    const [selection, setSelection] = React.useState(null as any);
    const [notice, setNotice] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [retryTick, setRetryTick] = React.useState(0);
    const [panning, setPanning] = React.useState(false);
    const rootRef = React.useRef(null); const surfaceRef = React.useRef(null); const timelineRef = React.useRef(null); const searchInputRef = React.useRef(null);
    const keyRef = React.useRef(null); const wheelRef = React.useRef(null);
    const navRef = React.useRef(null); const viewRef = React.useRef(null); const esRef = React.useRef(null); const aliveRef = React.useRef(true); const noticeTimerRef = React.useRef(null); const gestureRef = React.useRef({ dragging: false, moved: false, lastX: 0, lastY: 0, lastT: 0, vx: 0, vy: 0, raf: 0, wheelTimer: 0, pointerId: null as any });
    const phaseRef = React.useRef('probing'); phaseRef.current = phase;
    function flash(message: string) { setNotice(message); try { clearTimeout(noticeTimerRef.current); noticeTimerRef.current = setTimeout(() => { if (aliveRef.current) setNotice(''); }, 4200); } catch { /* ignore */ } }
    function readDims() { const el = surfaceRef.current; const w = el?.clientWidth || rootRef.current?.clientWidth || 1280; const hh = el?.clientHeight || rootRef.current?.clientHeight || 800; return { width: Math.max(640, w), height: Math.max(480, hh) }; }
    function timelineViewport() { const d = readDims(); const domainW = Math.max(520, d.width - 228 - 22); return { width: domainW, height: Math.max(360, d.height - 96) }; }
    async function readWorkspace() {
      const response = await fetch('/__worknerve_next/workspace', { headers: { Accept: 'application/json' }, cache: 'no-store' }); const ct = response.headers.get('content-type') || ''; if (!ct.includes('application/json')) return { route: false, status: response.status, body: null };
      const body = await response.json().catch(() => null); if (!body) return { route: false, status: response.status, body: null }; if (response.status === 404) return { route: false, status: 404, body }; return { route: true, status: response.status, body };
    }
    function closeStream() { try { esRef.current?.close(); } catch { /* ignore */ } esRef.current = null; }
    function openStream() {
      closeStream(); let es; try { es = new EventSource('/__worknerve_next/events'); } catch { return; } esRef.current = es;
      es.addEventListener('snapshot', event => { if (esRef.current !== es || !aliveRef.current) return; let payload; try { payload = JSON.parse(event.data); } catch { return; } const snap = payload?.snapshot; if (!snap) return; const nav = navRef.current; if (!nav) return; const cur = viewRef.current; if (cur && cur.version === snap.version && cur.digest === snap.digest) return; const nextView = buildWorkspace(snap); viewRef.current = nextView; nav.replaceView(nextView); setView(nextView); setState(cloneState(nav.state)); flash(`已应用真实快照 v${snap.version} · 来源 rev${snap.sourceRevision} · 镜头、层次与选中对象保持不变`); });
      es.addEventListener('invalidate', () => { if (esRef.current !== es) return; flash('收到正式失效通知，正在等待新的已授权快照…'); });
      es.addEventListener('closed', event => { if (esRef.current !== es) return; let payload; try { payload = JSON.parse(event.data); } catch { payload = {}; } try { es.close(); } catch { /* ignore */ } esRef.current = null; if (payload.reason === 'revoked' && aliveRef.current) { navRef.current = null; setSelection(null); setState(null); setPhase('revoked'); setDetail('访问已撤销，受限内容已清空；真实观察流已关闭 revoked。'); } });
      es.onerror = () => { if (esRef.current !== es) return; flash('实时连接中断，等待自动重连；当前视图保留。'); };
    }
    async function control(action: string) {
      setBusy(true);
      try {
        const response = await fetch('/__worknerve_next/control', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action }) });
        const body = await response.json().catch(() => null); if (!response.ok || !body) { flash('Host 控制请求失败：HTTP ' + response.status); return null; }
        if (action === 'revoke' && body.ok) { closeStream(); navRef.current = null; setSelection(null); setState(null); setPhase('revoked'); setDetail('访问已撤销，受限内容已清空；旧观察流已关闭。'); return body; }
        if (action === 'grant') { if (body.ok && aliveRef.current) { setPhase('granted'); setDetail('已恢复授权；旧流不会复活，请重新连接并读取新的已授权基线。'); } else if (aliveRef.current) flash('恢复授权失败：' + (body.result?.status || 'unavailable')); return body; }
        if (action === 'next') { if (!body.ok) flash('正式来源：' + (body.result?.status || 'up-to-date') + '（当前已是内置合成来源最新 revision，未在本地编造事件）'); return body; }
        return body;
      } catch (error) { flash('Host 控制请求不可用：' + String((error as any)?.message || error)); return null; } finally { if (aliveRef.current) setBusy(false); }
    }
    // Probe NextGen API; legacy R101 host (no nextgen route) falls back to existing Atlas v1.
    React.useEffect(() => {
      let cancelled = false;
      (async () => { try {
        const probe = await readWorkspace(); if (cancelled) return;
        if (!probe.route) { setPhase('r101'); return; }
        if (probe.status === 200 && probe.body?.status === 'ok' && probe.body?.snapshot) { setSnapshot(probe.body.snapshot); setPhase('ready'); return; }
        if (probe.status === 403 || probe.body?.reason === 'revoked' || probe.body?.reason === 'grant-required') { setPhase('revoked'); setDetail('当前授权已撤销或尚未恢复；没有读取到受限内容。'); return; }
        setPhase('error'); setDetail('正式 NextGen API 暂不可用：HTTP ' + probe.status + ' ' + (probe.body?.reason || ''));
      } catch { if (!cancelled) setPhase('r101'); } })();
      return () => { cancelled = true; };
    }, [retryTick]);
    // Build real view + navigation core when initial snapshot is ready.
    React.useEffect(() => {
      if (phase !== 'ready' || !snapshot || !rootRef.current) return; aliveRef.current = true;
      const built = buildWorkspace(snapshot); const vp = timelineViewport(); const nav = new WorkspaceNavigation(built, vp); navRef.current = nav; viewRef.current = built; setView(built); setState(cloneState(nav.state));
      try { (rootRef.current as any).__wnw = { navigation: nav, getState: () => cloneState(nav.state), getView: () => viewRef.current }; } catch { /* debug hook optional */ }
      const unsub = nav.subscribe(s => { if (aliveRef.current) setState(s); });
      const updateDims = () => { const d = readDims(); setDims(d); }; updateDims();
      let ro: any; try { ro = new ResizeObserver(updateDims); ro.observe(rootRef.current); } catch { /* ignore */ }
      const onResize = () => updateDims(); window.addEventListener('resize', onResize);
      const onGlobalKey = (event: any) => { const root = rootRef.current; if (!root) return; const ae = document.activeElement; if (!(root.contains(ae) || ae === document.body || ae === document.documentElement)) return; try { keyRef.current?.(event); } catch { /* handler errors must not break the workspace */ } };
      window.addEventListener('keydown', onGlobalKey);
      const onNativeWheel = (event: any) => { const target = event.target as HTMLElement; if (target.closest && target.closest('.wnw-overlay,.wnw-inspector,.wnw-gutter')) return; try { wheelRef.current?.(event); } catch { /* keep UI stable */ } };
      try { rootRef.current.addEventListener('wheel', onNativeWheel, { passive: false }); } catch { /* ignore */ }
      openStream();
      try { rootRef.current.focus({ preventScroll: true }); } catch { /* ignore */ }
      return () => { unsub(); try { delete (rootRef.current as any).__wnw; } catch { /* ignore */ } try { ro?.disconnect(); } catch { /* ignore */ } window.removeEventListener('resize', onResize); window.removeEventListener('keydown', onGlobalKey); try { rootRef.current?.removeEventListener('wheel', onNativeWheel); } catch { /* ignore */ } closeStream(); try { clearTimeout(gestureRef.current.raf); clearTimeout(gestureRef.current.wheelTimer); } catch { /* ignore */ } };
    }, [phase]);
    React.useEffect(() => () => { aliveRef.current = false; closeStream(); }, []);
    React.useEffect(() => { if (searchOpen && searchInputRef.current) { try { searchInputRef.current.focus(); searchInputRef.current.select(); } catch { /* ignore */ } } }, [searchOpen]);
    React.useEffect(() => { if (!searchOpen && phase === 'ready' && rootRef.current) { try { rootRef.current.focus({ preventScroll: true }); } catch { /* ignore */ } } }, [searchOpen]);

    const nav = navRef.current; const depth = state?.camera.depth ?? 0; const level = Math.round(depth);
    const searchResults = view && searchOpen ? searchWorkspace(view, query) : [];
    React.useEffect(() => { setSearchActive(0); }, [query, searchOpen]);

    function navigate(action: string, arg?: any) {
      const n = navRef.current; if (!n) return; const vp = timelineViewport();
      try { (rootRef.current as any).__wnwDragDebug = { vx: g.vx, vy: g.vy }; } catch { /* debug */ }
      if (action === 'requirement') { n.focusRequirement(arg, vp); setSelection(null); }
      else if (action === 'phase') { n.focusPhase(arg, vp); setSelection(null); }
      else if (action === 'task') { n.focusTask(arg, vp); setSelection(null); }
      else if (action === 'migrate') { n.migrateToRequirement(arg, vp); setSelection(null); }
      else if (action === 'portfolio') { n.returnToPortfolio(vp); setSelection(null); }
      else if (action === 'depth') {
        const targetLevel = clamp(Math.round(arg), 0, 3); const v = viewRef.current; if (targetLevel === 0) { n.returnToPortfolio(vp); }
        else if (targetLevel === 1) { const reqId = n.state.focus.requirementId || v.requirements[0]?.id; if (reqId) n.focusRequirement(reqId, vp); }
        else if (targetLevel === 2) { let phaseId = n.state.focus.phaseId; if (!phaseId) { const req = v.byId.requirement.get(n.state.focus.requirementId) || v.requirements[0]; phaseId = req?.phases.find((p: any) => p.state === 'current')?.id ?? req?.phases[0]?.id; } if (phaseId) n.focusPhase(phaseId, vp); }
        else { let taskId = n.state.focus.taskId; if (!taskId) { const phase = n.state.focus.phaseId ? v.byId.phase.get(n.state.focus.phaseId) : null; taskId = phase?.taskIds[0] ?? v.tasks[0]?.id; } if (taskId) n.focusTask(taskId, vp); }
        setSelection(null);
      }
      else if (action === 'back') { const r = n.back(); if (!r.restored) flash('已经是最初视图'); }
      else if (action === 'forward') { n.forward(); }
      setState(cloneState(n.state));
    }
    function openObject(item: any) {
      const v = viewRef.current; const n = navRef.current; if (!v || !item) return; setSearchOpen(false); const vp = timelineViewport();
      if (item.type === 'requirement') { navigate('requirement', item.id); return; }
      if (item.type === 'phase') { navigate('phase', item.id); return; }
      if (item.type === 'task') { navigate('task', item.id); return; }
      const targetTask = item.type === 'evidence' ? (v.byId.task.get(item.taskId) ? item.taskId : null) : item.type === 'document' ? (v.byId.document.get(item.id)?.relatedTaskIds?.[0] ?? null) : item.type === 'agentActivity' ? (v.byId.agentActivity.get(item.id)?.taskId ?? null) : null;
      if (targetTask) { navigate('task', targetTask); } else if (item.requirementId && v.byId.requirement.has(item.requirementId) && ['evidence', 'document', 'agentActivity'].includes(item.type)) { navigate('requirement', item.requirementId); }
      else if (item.type === 'event' && item.requirementId && v.byId.requirement.has(item.requirementId)) { navigate('requirement', item.requirementId); }
      else if (item.type === 'person') { const reqId = v.people.find(p => p.id === item.id)?.ownedTaskIds.map(tid => v.byId.task.get(tid)?.requirementId)[0]; if (reqId) navigate('requirement', reqId); }
      else if (item.type === 'system') { const req = v.requirements.find(r => r.systemId === item.id); if (req) navigate('requirement', req.id); }
      setSelection({ type: item.type, id: item.id });
    }
    function handleSearchSelect(item: any) { if (!item) return; const n = navRef.current; setSearchOpen(false); openObject(item); }

    // ---- Pointer/wheel gestures (time anchored zoom, horizontal pan + inertia, independent depth) ----
    function onWheel(event: any) {
      const n = navRef.current; if (!n || phase !== 'ready') return; event.preventDefault();
      const el = timelineRef.current || surfaceRef.current; if (!el) return; const rect = el.getBoundingClientRect();
      const domainW = Math.max(520, rect.width); const vp = { width: domainW, height: Math.max(360, rect.height) };
      const px = clamp(event.clientX - rect.left, 0, domainW);
      n.beginGesture(event.ctrlKey || event.metaKey ? '业务层次调整' : '时间精度调整');
      try { clearTimeout(gestureRef.current.wheelTimer); gestureRef.current.wheelTimer = setTimeout(() => { try { navRef.current?.endGesture(); } catch { /* ignore */ } }, 220); } catch { /* ignore */ }
      if (event.ctrlKey || event.metaKey) { n.changeDepthBy(clamp(-event.deltaY * 0.0026, -1.2, 1.2)); }
      else if (event.shiftKey) { n.panByPixels(-event.deltaY, vp); }
      else { const factor = timeZoomFactor(event.deltaY, 'wheel'); n.zoomTimeAt(px, factor, vp); }
      setState(cloneState(n.state));
    }
    function endDrag(event?: any) {
      const g = gestureRef.current; if (!g.dragging) return; g.dragging = false; setPanning(false); try { clearTimeout(g.raf); } catch { /* ignore */ }
      const n = navRef.current; if (!n) return; const vp = timelineViewport();
      const stepInertia = () => { if (!n || Math.abs(g.vx) < 0.04) { try { n.endGesture(); } catch { /* ignore */ } setState(cloneState(n.state)); return; } n.panByPixels(g.vx, vp); g.vx *= 0.86; setState(cloneState(n.state)); g.raf = setTimeout(stepInertia, 16) as any; }; stepInertia();
      try { gestureRef.current.pointerId = null; } catch { /* ignore */ }
    }
    function onPointerDown(event: any) {
      if (event.button !== 0) return; const target = event.target as HTMLElement; if (target.closest('button,a,input,.wnw-bar,.wnw-phase-block,.wnw-row,.wnw-task-row,.wnw-evidence,.wnw-neighbor,.wnw-inspector,.wnw-overlay')) return; if (!target.closest('.wnw-timeline') && !target.closest('.wnw-phase-canvas')) return;
      const n = navRef.current; if (!n) return; const g = gestureRef.current; g.dragging = true; g.moved = false; g.lastX = event.clientX; g.lastY = event.clientY; g.lastT = performance.now(); g.vx = 0; g.vy = 0; setPanning(true); n.beginGesture('平移视图');
      try { (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId); g.pointerId = event.pointerId; } catch { /* ignore */ }
    }
    function onPointerMove(event: any) {
      const g = gestureRef.current; const n = navRef.current; if (!g.dragging || !n) return; const now = performance.now(); const dx = event.clientX - g.lastX; const dy = event.clientY - g.lastY; const dt = Math.max(1, now - g.lastT);
      if (Math.abs(dx) + Math.abs(dy) > 1) g.moved = true; g.vx = dx / dt * 16 * 0.72 + g.vx * 0.28; g.vy = dy; g.lastX = event.clientX; g.lastY = event.clientY; g.lastT = now;
      n.panByPixels(dx, timelineViewport()); setState(cloneState(n.state));
    }
    function onPointerUp() { endDrag(); }
    function onKeyDown(event: any) {
      if (phase !== 'ready') return; const key = event.key; const mod = event.ctrlKey || event.metaKey;
      if (searchOpen) { if (key === 'Escape') { event.preventDefault(); setSearchOpen(false); return; } if (key === 'ArrowDown') { event.preventDefault(); setSearchActive(a => Math.min(searchResults.length - 1, a + 1)); return; } if (key === 'ArrowUp') { event.preventDefault(); setSearchActive(a => Math.max(0, a - 1)); return; } if (key === 'Enter') { event.preventDefault(); handleSearchSelect(searchResults[activeSafe()]); return; } return; }
      if ((event.target as HTMLElement)?.tagName === 'INPUT') return;
      const n = navRef.current; if (!n) return; const vp = timelineViewport();
      if (mod && key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(true); setQuery(''); return; } if (key === '/' && !mod) { event.preventDefault(); setSearchOpen(true); setQuery(''); return; }
      if (key === 'Escape') { if (selection) { setSelection(null); return; } setSearchOpen(false); return; }
      if (key === 'Backspace' || (event.altKey && key === 'ArrowLeft')) { event.preventDefault(); navigate('back'); return; }
      if (event.altKey && key === 'ArrowRight') { event.preventDefault(); navigate('forward'); return; }
      if (key === 'Home' || key === '0') { event.preventDefault(); navigate('portfolio'); return; }
      if (key === ']') { event.preventDefault(); navigate('depth', Math.min(3, Math.round(n.state.camera.depth) + 1)); return; }
      if (key === '[') { event.preventDefault(); navigate('depth', Math.max(0, Math.round(n.state.camera.depth) - 1)); return; }
      if (key === '+' || key === '=') { event.preventDefault(); n.beginGesture('时间精度调整'); n.zoomTimeAt(vp.width / 2, 1.28, vp); setState(cloneState(n.state)); return; }
      if (key === '-' || key === '_') { event.preventDefault(); n.beginGesture('时间精度调整'); n.zoomTimeAt(vp.width / 2, 1 / 1.28, vp); setState(cloneState(n.state)); return; }
      if (key === 'ArrowLeft') { event.preventDefault(); n.beginGesture('平移视图'); n.panByPixels(vp.width * 0.1, vp); setState(cloneState(n.state)); return; }
      if (key === 'ArrowRight') { event.preventDefault(); n.beginGesture('平移视图'); n.panByPixels(-vp.width * 0.1, vp); setState(cloneState(n.state)); return; }
      if (key === 'Enter' && searchResults.length === 0) { /* reserved */ }
    }
    function activeSafe() { return Math.max(0, Math.min(searchResults.length - 1, searchActive)); }
    keyRef.current = onKeyDown;
    wheelRef.current = onWheel;
    async function reconnect() { setPhase('loading'); setDetail('正在通过新的授权代次读取完整基线…'); const probe = await readWorkspace(); if (probe.route && probe.status === 200 && probe.body?.status === 'ok' && probe.body?.snapshot) { setSnapshot(probe.body.snapshot); setPhase('ready'); } else if (probe.route && (probe.status === 403 || probe.body?.reason === 'revoked' || probe.body?.reason === 'grant-required')) { setPhase('revoked'); setDetail('授权不可用或已撤销；未读取到新基线。'); } else { setPhase('error'); setDetail('重新连接失败：HTTP ' + probe.status + ' ' + (probe.body?.reason || '')); } }

    if (phase === 'r101') return h(AtlasFallback, {});
    if (phase !== 'ready') {
      const kicker = phase === 'revoked' ? '访问控制 · ACCESS' : phase === 'granted' ? '授权已恢复 · AUTHORIZATION' : phase === 'error' ? '连接问题 · CONNECTION' : 'WORKNERVE WORKSPACE';
      return h('div', { className: 'wnw-root', style: { position: 'absolute', inset: '0' }, 'data-wn-state': phase },
        h('style', null, WS_CSS),
        h('div', { className: 'wnw-state' + (phase === 'revoked' || phase === 'error' ? ' dark' : ''), 'data-wn-state-panel': phase, role: 'status' },
          h('span', { className: 'k' }, kicker),
          h('h2', null, phase === 'revoked' ? '访问已撤销，受限内容已清空' : phase === 'granted' ? '已恢复授权，请重新连接并读取新基线' : phase === 'error' ? '暂不可用或无法确认 NextGen 授权' : phase === 'loading' ? '正在读取新的已授权基线…' : '正在打开 WorkNerve Workspace…'),
          h('p', null, detail || (phase === 'probing' ? '正在探测正式 /__worknerve_next/* Host API；旧 R101 模式会回退到 Atlas v1。' : '')),
          phase === 'revoked' ? h('div', { className: 'acts' }, h('button', { type: 'button', className: 'wnw-btn primary', 'data-wn-grant': '', onClick: () => { void control('grant'); } }, '恢复授权')) : phase === 'granted' ? h('div', { className: 'acts' }, h('button', { type: 'button', className: 'wnw-btn primary', 'data-wn-reconnect': '', onClick: () => { void reconnect(); } }, '重新连接并读取')) : phase === 'error' ? h('div', { className: 'acts' }, h('button', { type: 'button', className: 'wnw-btn primary', 'data-wn-retry': '', onClick: () => { setRetryTick((v: number) => v + 1); setPhase('probing'); } }, '重试读取')) : null
        ));
    }
    const v = view; const s = state; if (!v || !s) return h('div', { className: 'wnw-root', ref: rootRef, style: { position: 'absolute', inset: '0' } }, h('style', null, WS_CSS), h('div', { className: 'wnw-state' }, h('span', { className: 'k' }, 'WORKNERVE WORKSPACE'), h('p', null, '正在准备真实快照视图…')));
    const focusReq = s.focus.requirementId ? v.byId.requirement.get(s.focus.requirementId) : null; const focusPhase = s.focus.phaseId ? v.byId.phase.get(s.focus.phaseId) : null; const focusTask = s.focus.taskId ? v.byId.task.get(s.focus.taskId) : null;
    const selected = selection || s.selected; const selectedObject = selected ? (v.byId[selected.type === 'requirement' ? 'requirement' : selected.type === 'document' ? 'document' : selected.type === 'system' ? 'system' : selected.type === 'person' ? 'person' : selected.type === 'event' ? 'event' : selected.type === 'system' ? 'system' : selected.type === 'phase' ? 'phase' : selected.type === 'task' ? 'task' : selected.type === 'evidence' ? 'evidence' : selected.type === 'agentActivity' ? 'agentActivity' : 'agent']?.get(selected.id)) : null;
    const domainW = Math.max(520, dims.width - 228 - 22); const timelineVp = { width: domainW, height: Math.max(360, dims.height - 96) };
    const cam = s.camera;
    let crumb = '组合视图'; if (focusReq) crumb = `${focusReq.id} ${focusReq.title}`; if (level >= 2 && focusPhase) crumb = `${focusReq.id} / ${focusPhase.title}`; if (level >= 3 && focusTask) crumb = `${focusReq.id} / ${focusPhase?.title} / ${focusTask.title}`;
    const header = h('header', { className: 'wnw-top' },
      h('div', { className: 'wnw-brand' }, h('span', { className: 'wnw-mark' }, 'W'), h('span', { className: 'wnw-name' }, 'WorkNerve'), h('span', { className: 'wnw-product' }, 'Workspace')),
      h('div', { className: 'wnw-crumb' },
        h('button', { type: 'button', onClick: () => navigate('portfolio'), title: '返回组合视图 (Home)' }, '组合'),
        level > 0 && focusReq ? [h('span', { className: 'sep', key: 's1' }, '/'), h('button', { type: 'button', key: 'r', onClick: () => navigate('requirement', focusReq.id) }, focusReq.id + ' · ' + focusReq.title)] : null,
        level >= 2 && focusPhase ? [h('span', { className: 'sep', key: 's2' }, '/'), h('button', { type: 'button', key: 'p', onClick: () => navigate('phase', focusPhase.id) }, focusPhase.title)] : null,
        level >= 3 && focusTask ? [h('span', { className: 'sep', key: 's3' }, '/'), h('span', { className: 'curr', key: 't' }, focusTask.title)] : null
      ),
      h('div', { className: 'wnw-top-spacer' }),
      h('div', { className: 'wnw-snapshot', title: '真实 NextGen 快照状态' }, h('span', { className: 'wnw-dot' + (busy ? ' busy' : '') }), h('strong', null, '快照 v' + v.version), h('span', null, '· 来源 rev' + v.sourceRevision), h('span', null, '· 观察于 ' + fmtDateTime(v.observedAt))),
      h('div', { className: 'wnw-actions' },
        h('button', { type: 'button', className: 'wnw-btn', id: 'wnw-search-btn', title: '搜索需求、阶段、任务、证据、文档、人员、系统、事件与 Agent', onClick: () => { setSearchOpen(true); setQuery(''); } }, svgIcon(React, 'search'), '搜索 ', h('kbd', null, 'Ctrl K')),
        h('button', { type: 'button', className: 'wnw-btn', id: 'wnw-next-btn', disabled: busy, title: '调用正式 Host /control {action:"next"} 推进合成来源 revision，通过 SSE 原位更新', onClick: () => { void control('next'); } }, '读取下一步数据'),
        h('button', { type: 'button', className: 'wnw-btn quiet', id: 'wnw-revoke-btn', title: '调用正式 /control revoke：立即清空受限内容并关闭观察流', onClick: () => { void control('revoke'); } }, '撤权')
      )
    );
    const subbar = h('div', { className: 'wnw-sub' },
      h('div', { className: 'wnw-levels', role: 'tablist', 'aria-label': '业务层次' }, h('span', { className: 'lab' }, '业务层次'), ...DEPTH_LABELS.map((label, idx) => h('button', { type: 'button', key: label, role: 'tab', 'aria-selected': level === idx, className: 'wnw-level' + (level === idx ? ' is-active' : ''), 'data-wn-level': idx, onClick: () => navigate('depth', idx), title: DEPTH_SUBLABELS[idx] }, h('span', { className: 'num' }, '0' + (idx + 1)), label))),
      h('span', { className: 'wnw-legend', style: { marginLeft: '6px' } }, h(React.Fragment, null), '时间精度 ', h('b', { style: { color: '#33494b', fontWeight: 600 } }, (Math.round(cam.msPerPx / 60000) / 60).toFixed(1) + ' h / px'), h('span', { style: { color: '#a5aaa4' } }, '|'), '业务层次 ', h('b', { style: { color: '#33494b', fontWeight: 600 } }, cam.depth.toFixed(2)), h('span', { style: { color: '#8b9592' } }, '（两轴独立）')),
      h('div', { className: 'wnw-top-spacer' }),
      h('div', { className: 'wnw-submeta' }, h('span', null, h('b', null, v.stats.active), ' 条进行中 · ', h('b', null, v.stats.completed), ' 条历史'), h('span', null, h('b', null, v.stats.tasks), ' 任务（已完成 ', h('b', null, v.stats.tasksByState.done ?? 0), '）'), h('span', null, h('b', null, v.stats.evidence), ' 证据 · ', h('b', null, v.stats.documents), ' 文档 · ', h('b', null, v.stats.agentActivities), ' Agent 活动'), h('span', { className: 'mono' }, '真实边 ' + v.stats.edges))
    );

    // ---------------- Depth 0: portfolio timeline map ----------------
    function renderPortfolio() {
      const surfaceH = Math.max(360, dims.height - 96); const axisH = 36; const padBottom = 10;
      const range = visibleTimeRange(cam, domainW); const nowX = timeToX(v.referenceTimeMs, cam, domainW);
      const stepMs = timeStepMs(cam.msPerPx); const ticks: any[] = []; const first = Math.ceil(range.startMs / stepMs) * stepMs; for (let t = first; t <= range.endMs; t += stepMs) { const x = timeToX(t, cam, domainW); if (x > 4 && x < domainW - 4) { ticks.push({ t, x, label: new Date(t + 8 * 3600000).toISOString().slice(5, 10).replace('-', '/') }); if (ticks.length > 60) break; } }
      // Pack overlapping requirement schedules into subrows inside each real system lane so every bar is visible and clickable.
      const lanesInput = v.systems.map((sys: any) => {
        const reqs = v.requirements.filter((r: any) => r.systemId === sys.id).map((req: any) => { const starts = req.tasks.map((t: any) => t.displayStartMs).filter((x: any) => Number.isFinite(x)); const ends = req.tasks.map((t: any) => t.displayEndMs).filter((x: any) => Number.isFinite(x)); return { req, startMs: Math.min(req.originalMs, ...(starts.length ? starts : [req.originalMs])), endMs: Math.max(req.dueMs, ...(ends.length ? ends : [req.dueMs])) }; }).sort((a: any, b: any) => a.startMs - b.startMs);
        const rowEnds: number[] = []; for (const item of reqs) { let row = rowEnds.findIndex((end, i) => end <= item.startMs); if (row < 0) { row = rowEnds.length; rowEnds.push(item.endMs); } else rowEnds[row] = item.endMs; item.row = row; } return { sys, items: reqs, rows: Math.max(1, rowEnds.length) };
      });
      const totalRows = Math.max(1, lanesInput.reduce((n: number, l: any) => n + l.rows, 0)); const rowH = Math.max(42, (surfaceH - axisH - padBottom) / totalRows);
      let cursorY = axisH; const lanes: any[] = []; const bars: any[] = []; const labels: any[] = []; const gutters: any[] = [];
      for (const lane of lanesInput) {
        const laneTop = cursorY; const laneH = lane.rows * rowH; cursorY += laneH;
        const laneData = { ...lane, top: laneTop, height: laneH }; lanes.push(laneData);
        const barH = Math.min(22, Math.max(17, rowH - 30));
        for (const item of lane.items) {
          const { req, startMs, endMs, row } = item; const x0 = timeToX(startMs, cam, domainW); const x1 = timeToX(endMs, cam, domainW); if (x1 < -30 || x0 > domainW + 30) continue;
          const width = Math.max(7, x1 - x0); const rowTop = laneTop + row * rowH; const y = rowTop + rowH - barH - 6;
          bars.push({ req, x: x0, y, w: width, h: barH, color: lane.sys.color, completed: req.lifecycle === 'completed', overdue: req.derivedOverdue, changes: req.changes.length, startMs, endMs });
          const title = req.title.length > 17 ? req.title.slice(0, 17) + '…' : req.title; const approxW = 12 + 42 + title.length * 11.3 + (req.changes.length ? 46 : 0);
          // Place label directly above the bar; if it would collide with a previous label in the same subrow, move it right on the same baseline; if no room, omit only the title flag (bar remains accessible via title/aria/search).
          let lx = Math.max(6, x0 + 1); let labelRow = barH + 22; const occupied = labels.filter((l: any) => l.rowTop === rowTop); if (occupied.some((l: any) => !(lx + approxW < l.x || l.x + l.w < lx))) { const rightMost = Math.max(...occupied.map((l: any) => l.x + l.w)); lx = Math.max(lx, rightMost + 10); if (lx + Math.min(approxW, 190) > domainW - 6) lx = Math.max(6, x0 + 1); }
          const maxW = Math.min(approxW, domainW - lx - 6); if (maxW > 46) labels.push({ req, x: lx, y: y - 19, w: maxW, title, showFlag: req.changes.length > 0 && maxW > approxW - 8, rowTop });
        }
        gutters.push(h('div', { key: 'g-' + lane.sys.id, className: 'wnw-sys', style: { position: 'absolute', left: '20px', right: '14px', top: (laneTop + 6) + 'px', height: '46px' } }, h('span', { className: 'swatch', style: { background: lane.sys.color, marginTop: '5px' } }), h('div', { style: { minWidth: 0 } }, h('div', { className: 'nm', title: lane.sys.name }, lane.sys.name), h('div', { className: 'meta' }, lane.sys.id + ' · ' + lane.items.length + ' 条需求 · ' + lane.items.reduce((n: number, it: any) => n + it.req.tasksCount, 0) + ' 任务'))));
      }
      return h('div', { className: 'wnw-surface', ref: surfaceRef, style: { position: 'absolute' }, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
        h('div', { className: 'wnw-gutter' }, h('div', { className: 'wnw-gutter-title' }, '承接系统 · 真实分组'), h('div', { style: { position: 'relative', height: '100%' } }, gutters)),
        h('div', { className: 'wnw-timeline' + (panning ? ' is-panning' : ''), ref: timelineRef, style: { width: domainW + 'px', pointerEvents: 'auto' } },
          h('svg', { width: domainW, height: surfaceH, viewBox: `0 0 ${domainW} ${surfaceH}`, 'aria-hidden': 'true' },
            ...ticks.map((tick: any) => h('line', { key: 'grid-' + tick.t, x1: tick.x, y1: axisH, x2: tick.x, y2: surfaceH - 6, stroke: '#dedbd2', strokeWidth: 1 })),
            ...ticks.map((tick: any) => h('line', { key: 'tk-' + tick.t, x1: tick.x, y1: 1, x2: tick.x, y2: 7, stroke: '#9aa3a0', strokeWidth: 1 })),
            ...lanes.map((lane: any) => h('line', { key: 'lane-' + lane.sys.id, x1: 0, y1: lane.top + lane.height - 0.5, x2: domainW, y2: lane.top + lane.height - 0.5, stroke: '#dedbd2', strokeWidth: 1 })),
            ...bars.flatMap((bar: any) => { const origX = timeToX(bar.req.originalMs, cam, domainW); const dueX = timeToX(bar.req.dueMs, cam, domainW); if (origX < -8 || origX > domainW + 8) return []; const parts: any[] = [h('line', { key: 'orig-' + bar.req.id, x1: origX, y1: bar.y - 4, x2: origX, y2: bar.y + bar.h + 4, stroke: '#6c7d7b', strokeWidth: 1, strokeDasharray: '2 2' })]; if (Math.abs(dueX - origX) > 2 && dueX > -4 && dueX < domainW + 4) parts.push(h('line', { key: 'due-' + bar.req.id, x1: dueX, y1: bar.y - 4, x2: dueX, y2: bar.y + bar.h + 4, stroke: bar.req.derivedOverdue ? '#b45532' : '#2b4b4e', strokeWidth: 1.5 })); return parts; })
          ),
          ...ticks.map((tick: any) => h('div', { key: 'lab-' + tick.t, className: 'wnw-axis-label', style: { left: tick.x + 'px' } }, tick.label)),
          nowX > -10 && nowX < domainW + 10 ? h(React.Fragment, null, h('div', { className: 'wnw-today', style: { left: nowX + 'px' } }), h('div', { className: 'wnw-today-tag', style: { left: nowX + 'px' } }, '观察时间 ' + fmtDateTime(v.observedAt).slice(0, 16))) : null,
          ...bars.map((bar: any) => h('div', { key: 'bar-' + bar.req.id, className: 'wnw-bar' + (hoverId === bar.req.id ? ' is-hover' : ''), tabIndex: 0, role: 'button', 'aria-label': `${bar.req.id} ${bar.req.title} · 当前计划 ${bar.req.currentPlan} · ${bar.req.lifecycleLabel}`, 'data-req-id': bar.req.id, style: { left: bar.x + 'px', top: bar.y + 'px', width: bar.w + 'px', height: bar.h + 'px', borderColor: bar.color + '99', background: bar.completed ? 'rgba(104,116,116,.08)' : bar.color + '1f', opacity: bar.completed ? 0.78 : 1 }, onPointerDown: (event: any) => event.stopPropagation(), onMouseEnter: () => setHoverId(bar.req.id), onMouseLeave: () => setHoverId((h: any) => h === bar.req.id ? null : h), onFocus: () => setHoverId(bar.req.id), onBlur: () => setHoverId((h: any) => h === bar.req.id ? null : h), onClick: (event: any) => { event.stopPropagation(); navigate('requirement', bar.req.id); }, onDoubleClick: (event: any) => { event.stopPropagation(); navigate('requirement', bar.req.id); } }, h('span', { className: 'accent', style: { background: bar.color } }), bar.overdue ? h('span', { style: { position: 'absolute', right: '-5px', top: '-4px', width: '8px', height: '8px', borderRadius: '50%', background: '#b45532', border: '1px solid #f4f1ea' }, title: '派生观察：当前计划日期早于观察时间且需求仍在进行中' }) : null)),
          ...labels.map((lab: any) => h('div', { key: 'lbl-' + lab.req.id, className: 'wnw-bar-label', style: { left: lab.x + 'px', top: lab.y + 'px', width: lab.w + 'px', pointerEvents: 'none' }, onPointerDown: (e: any) => e.stopPropagation() }, h('span', { className: 'id' }, lab.req.id), h('span', { className: 'ttl' }, lab.title), lab.showFlag ? h('span', { className: 'flag' }, '改期 ' + lab.req.changes.length) : null)),
          hoverId ? (() => { const req = v.byId.requirement.get(hoverId); if (!req) return null; return h('div', { style: { position: 'absolute', right: '12px', top: '5px', background: '#243a3d', color: '#f6f3eb', fontSize: '11.5px', padding: '3px 9px', borderRadius: '4px', pointerEvents: 'none', zIndex: 5, whiteSpace: 'nowrap', maxWidth: '82%', overflow: 'hidden', textOverflow: 'ellipsis' } }, `${req.id} · ${req.title} · 原计划 ${req.originalPlan} · 当前计划 ${req.currentPlan} · 派生完成 ${req.derivedDoneTasks}/${req.derivedTotalTasks}` + (req.derivedOverdue ? ' · 已过当前计划（派生观察）' : '') + (req.changes.length ? ` · 已改期 ${req.changes.length} 次` : '')); })() : null
        )
      );
    }

    // ---------------- Depth 1: requirement focus ----------------
    function renderRequirement(req: any) {
      const axisH = 36; const canvasH = Math.max(260, timelineVp.height - axisH); const range = visibleTimeRange(cam, timelineVp.width);
      const stepMs = timeStepMs(cam.msPerPx); const ticks = []; const first = Math.ceil(range.startMs / stepMs) * stepMs; for (let t = first; t <= range.endMs; t += stepMs) { const x = timeToX(t, cam, timelineVp.width); if (x > 3 && x < timelineVp.width - 3) ticks.push({ t, x, label: new Date(t + 8 * 3600000).toISOString().slice(5, 10).replace('-', '/') }); if (ticks.length > 40) break; }
      const phaseRows: any[] = req.phases.map((p: any) => { const x0 = timeToX(p.displayStartMs, cam, timelineVp.width); const x1 = timeToX(p.displayEndMs, cam, timelineVp.width); return { p, x: x0, w: Math.max(232, Math.min(310, x1 - x0 + 28)) }; });
      const lanes = [0, 1, 2, 3].map(i => ({ top: 8 + i * 122, h: 108 }));
      const reqCue = `${req.id} · ${req.derivedDoneTasks}/${req.derivedTotalTasks} 任务已完成（派生计数） · 当前计划 ${req.currentPlan} · 下一节点 ${req.nextNode ? req.nextNode.title + (req.nextNode.plannedDate ? '（' + req.nextNode.plannedDate + '）' : '（日期 Unknown）') : '暂无记录'}` + (req.latestChange ? ` · 最近改期 ${req.latestChange.prior} → ${req.latestChange.next}` : '');
      const summary = h('div', { className: 'wnw-panel wnw-summary' },
        h('div', { className: 'wnw-kicker' }, '需求 · REQUIREMENT'), h('h2', null, req.title), h('div', { className: 'sub' }, req.id + ' · ' + req.systemName),
        h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } }, h('span', { className: 'wnw-chip ' + (req.lifecycle === 'completed' ? 'done' : 'active') }, req.lifecycleLabel), h('span', { className: 'wnw-chip ' + (req.coverage === 'complete' ? 'neutral' : 'unknown') }, '覆盖 ' + req.coverageLabel), h('span', { className: 'wnw-chip ' + (req.scheduleCoverage === 'complete' ? 'neutral' : 'unknown') }, '日程覆盖 ' + (COVERAGE_LABEL[req.scheduleCoverage] ?? req.scheduleCoverage)), req.derivedOverdue ? h('span', { className: 'wnw-chip warn', title: '派生观察：currentPlan 早于观察时间且仍进行中' }, '已过当前计划（派生）') : null),
        h('p', { className: 'wnw-cue', 'data-wn-cue': 'requirement' }, reqCue + '。'),
        h('div', { className: 'wnw-facts' },
          h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '原计划 ORIGINAL'), h('div', { className: 'v' }, req.originalPlan)), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '当前计划 CURRENT'), h('div', { className: 'v' }, req.currentPlan)),
          h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '承接系统'), h('div', { className: 'v' }, req.systemName)), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '阶段 / 任务'), h('div', { className: 'v' }, req.phasesCount + ' 阶段 · ' + req.tasksCount + ' 任务')),
          h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '任务完成（派生计数）'), h('div', { className: 'v' }, req.derivedDoneTasks + ' / ' + req.derivedTotalTasks)), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '改期次数'), h('div', { className: 'v' }, req.changes.length ? req.changes.length + ' 次（真实历史）' : '暂无记录')),
          h('div', { className: 'wnw-fact wide' }, h('div', { className: 'k' }, '来源限制 LIMITATIONS'), h('div', { className: 'v' }, req.limitations.length ? req.limitations.join(' · ') : '来源未提供限制（complete）')),
          req.latestChange ? h('div', { className: 'wnw-fact wide' }, h('div', { className: 'k' }, '最近改期依据'), h('div', { className: 'v' }, `${req.latestChange.prior} → ${req.latestChange.next}` + (req.latestChange.basis ? ` · ${req.latestChange.basis.label}` : ' · 依据字段未提供') + ` · 发生 ${fmtDateTime(req.latestChange.occurredAt)}`)) : null
        ),
        h('div', { className: 'wnw-sec-title' }, '改期历史', h('span', null, req.changes.length ? req.changes.length + ' 条真实记录' : '暂无记录')),
        req.changes.length ? h('div', { className: 'wnw-list' }, ...req.changes.slice().reverse().map((c: any, i: number) => h('div', { className: 'wnw-row', key: i }, h('div', null, h('div', { className: 't' }, c.prior + ' → ' + c.next), h('div', { className: 's' }, (c.basis?.label ?? '依据字段未提供') + ' · 版本 ' + (c.basis?.version ?? 'Unknown')), h('div', { className: 's' }, '发生 ' + fmtDateTime(c.occurredAt) + ' · 观察 ' + fmtDateTime(c.basis?.observedAt) + ' · 来源 ' + (c.basis?.source ?? 'Unknown')))))) : h('div', { className: 'wnw-muted' }, '暂无改期记录；当前计划与原计划一致或来源未提供历史。'),
        h('div', { className: 'wnw-sec-title' }, '关键关系', h('span', null, req.neighbors.length + ' 个具名邻居（强关联优先）')),
        h('div', { className: 'wnw-list' }, ...req.neighbors.slice(0, 6).map((nb: any) => h('button', { type: 'button', className: 'wnw-neighbor', key: nb.requirementId, 'data-wn-neighbor': nb.requirementId, onClick: () => navigate('migrate', nb.requirementId), title: '沿真实关系迁移；Backspace 返回原镜头' }, h('span', { className: 'nid' }, nb.requirementId), h('span', null, h('div', { style: { fontWeight: 600 } }, nb.title), h('div', { className: 'note' }, nb.links[0]?.label ?? '真实关系'))))),
        req.neighbors.length === 0 ? h('div', { className: 'wnw-muted' }, '暂无具名强关系；完整 659 条边保留在对象字段卡的正式边计数中。') : null
      );
      const phaseMap = h('div', { className: 'wnw-phase-map' },
        h('div', { style: { position: 'absolute', left: 0, right: 0, top: 0, height: axisH + 'px', borderBottom: '1px solid #dedbd2', background: '#f7f5ef', zIndex: 2 } }, h('div', { style: { position: 'absolute', left: '12px', top: '10px', font: '650 10.5px inherit', letterSpacing: '.08em', color: '#6e7d7c' } }, '阶段时间线 · 单击阶段进入任务')),
        h('div', { className: 'wnw-phase-canvas' + (panning ? ' is-panning' : ''), onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
          h('svg', { width: timelineVp.width, height: Math.max(canvasH, 520), viewBox: `0 0 ${timelineVp.width} ${Math.max(canvasH, 520)}`, 'aria-hidden': 'true' }, ...ticks.map((tick: any) => h('line', { key: 'pg-' + tick.t, x1: tick.x, y1: 0, x2: tick.x, y2: '100%', stroke: '#e5e2da', strokeWidth: 1 })), ...lanes.map((l: any) => h('line', { key: 'pl-' + l.top, x1: 0, y1: l.top + l.h + 6, x2: timelineVp.width, y2: l.top + l.h + 6, stroke: '#ebe8e0', strokeWidth: 1 }))),
          ...ticks.slice(0, 24).map((tick: any, i: number) => h('div', { key: 'plab-' + tick.t, className: 'wnw-axis-label', style: { left: (tick.x + 2) + 'px', top: '11px', fontSize: '10px' } }, tick.label)),
          ...phaseRows.map((row: any, i: number) => { const top = 8 + (i % 4) * 122; return h('div', { key: row.p.id, className: 'wnw-phase-block' + (row.p.state === 'current' ? ' is-current' : ''), role: 'button', tabIndex: 0, 'data-wn-phase': row.p.id, title: '单击进入阶段 ' + row.p.title, style: { left: clamp(row.x, 8, timelineVp.width - row.w - 8) + 'px', top: top + 'px', width: row.w + 'px', minHeight: '100px', borderTop: '2px solid ' + row.p.color }, onClick: (event: any) => { event.stopPropagation(); navigate('phase', row.p.id); }, onKeyDown: (event: any) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate('phase', row.p.id); } } },
            h('div', { className: 'ord' }, 'PHASE ' + String(row.p.ordinal + 1).padStart(2, '0') + ' · ' + row.p.stateLabel),
            h('h3', null, row.p.title),
            h('div', { className: 'dates' }, '计划 ' + (row.p.plannedDate ?? 'Unknown') + (row.p.actualDate ? ' · 实际 ' + row.p.actualDate : ' · 实际未提供')),
            h('div', { className: 'foot' }, h('span', null, '任务 ' + row.p.derivedDoneTasks + '/' + row.p.derivedTotalTasks + '（派生）'), h('span', { style: { color: '#1e4d50', fontWeight: 650 } }, '进入 ›'))
          ); }),
          h('div', { style: { position: 'absolute', left: '16px', bottom: '14px', fontSize: '11px', color: '#7c8784' } }, '同一时间轴：滚轮改变时间精度并锚定指针；Ctrl + 滚轮调整业务层次；拖拽平移，Backspace 返回上一视图。')
        )
      );
      return h('div', { className: 'wnw-surface', ref: surfaceRef, style: { position: 'absolute' }, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
        h('div', { className: 'wnw-depth-panel' },
          h('div', { className: 'wnw-crumbrow' }, h('button', { type: 'button', className: 'wnw-back', onClick: () => navigate('portfolio') }, svgIcon(React, 'back'), '组合视图'), h('div', { className: 'wnw-object-head' }, h('span', { className: 'oid' }, req.id), h('h1', null, req.title)), h('div', { style: { flex: 1 } }), h('span', { className: 'wnw-muted' }, '需求层次 · 阶段时间线')),
          h('div', { className: 'wnw-req-grid' }, summary, phaseMap)
        )
      );
    }

    // ---------------- Depth 2: phase focus (task rows) ----------------
    function renderPhase(req: any, phase: any) {
      const tasks = phase.taskIds.map((id: string) => v.byId.task.get(id)).filter(Boolean);
      const peopleNames = (task: any) => task.ownerIds.map((id: string) => v.byId.person.get(id)?.name || id).join('、') || '负责人 Unknown';
      const summary = h('div', { className: 'wnw-panel wnw-summary' },
        h('div', { className: 'wnw-kicker' }, '阶段 · PHASE'), h('h2', null, phase.title), h('div', { className: 'sub' }, `${req.id} ${req.title} · 第 ${phase.ordinal + 1}/${req.phasesCount} 阶段`),
        h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } }, h('span', { className: 'wnw-chip ' + (phase.state === 'current' ? 'active' : phase.state === 'done' ? 'done' : 'neutral') }, phase.stateLabel), h('span', { className: 'wnw-chip neutral' }, '任务 ' + phase.derivedDoneTasks + '/' + phase.derivedTotalTasks + ' 已完成（派生计数）'), h('span', { className: 'wnw-chip neutral' }, '来源字段：' + (phase.plannedDate ? '计划日期有记录' : '计划日期 Unknown'))),
        h('p', { className: 'wnw-cue', 'data-wn-cue': 'phase' }, `${req.id} · 阶段「${phase.title}」 · ${phase.stateLabel} · 计划 ${phase.plannedDate ?? 'Unknown'}${phase.actualDate ? ' · 实际 ' + phase.actualDate : ' · 实际日期未提供'} · ${phase.derivedDoneTasks}/${phase.derivedTotalTasks} 条任务已完成（派生计数） · 本阶段证据 ${tasks.reduce((n: number, t: any) => n + t.evidenceIds.length, 0)} 条、文档 ${new Set(tasks.flatMap((t: any) => t.documentIds)).size} 份。`),
        h('div', { className: 'wnw-facts' }, h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '计划日期 plannedDate'), h('div', { className: 'v' }, phase.plannedDate ?? 'Unknown')), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '实际日期 actualDate'), h('div', { className: 'v' }, phase.actualDate ?? '未提供')), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '阶段类型 kind'), h('div', { className: 'v' }, phase.kind)), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '承接系统'), h('div', { className: 'v' }, phase.systemName))),
        h('div', { className: 'wnw-sec-title' }, '负责人', h('span', null, '来自真实任务 ownerIds')), h('div', { className: 'wnw-list' }, ...Array.from(new Set(tasks.flatMap((t: any) => t.ownerIds))).map((pid: any) => { const person = v.byId.person.get(pid); return person ? h('div', { className: 'wnw-row' }, h('div', null, h('div', { className: 't' }, person.name), h('div', { className: 's' }, person.title + (person.team ? ' · ' + person.team : ''))), h('button', { type: 'button', className: 'wnw-btn quiet', style: { height: '24px', padding: '0 6px' }, onClick: () => navigate('requirement', req.id) }, '所在需求')) : null; })),
        h('div', { className: 'wnw-sec-title' }, '返回与关系', h('span', null, '沿真实关系迁移')), h('div', { className: 'wnw-list' }, ...req.neighbors.slice(0, 4).map((nb: any) => h('button', { type: 'button', className: 'wnw-neighbor', key: nb.requirementId, onClick: () => navigate('migrate', nb.requirementId) }, h('span', { className: 'nid' }, nb.requirementId), h('span', null, h('div', { style: { fontWeight: 600 } }, nb.title), h('div', { className: 'note' }, nb.links[0]?.label ?? '真实关系')))))
      );
      const rows = h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '10px' } },
        h('div', { className: 'wnw-tasks' }, h('div', { className: 'wnw-task-head' }, h('span', null, '任务（真实标题）'), h('span', null, '状态'), h('span', null, '负责人'), h('span', null, '计划 / 实际'), h('span', null, '证据 · 文档 · 活动')),
          ...tasks.map((task: any) => h('div', { key: task.id, className: 'wnw-task-row', role: 'button', tabIndex: 0, 'data-wn-task': task.id, onClick: () => navigate('task', task.id), onKeyDown: (e: any) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('task', task.id); } } },
            h('div', { className: 'ttl' }, task.title, h('span', { className: 'tid' }, task.id)),
            h('div', { className: 'cell' }, h('span', { className: 'wnw-chip ' + (task.state === 'blocked' ? 'blocked' : task.state === 'active' ? 'active' : task.state === 'unknown' ? 'unknown' : task.state === 'done' ? 'done' : 'neutral') }, task.stateLabel)),
            h('div', { className: 'cell' }, peopleNames(task), h('div', { className: 'sub' }, task.ownerIds.length > 1 ? '共同负责人 ' + task.ownerIds.length + ' 人' : task.ownerIds.length ? '单一负责人' : '来源未提供负责人')),
            h('div', { className: 'cell' }, '计划 ' + (task.plannedDate ?? 'Unknown'), h('div', { className: 'sub' }, task.actualDate ? '实际 ' + task.actualDate : '实际日期未提供')),
            h('div', { className: 'cell' }, `${task.evidenceIds.length} 证据 · ${task.documentIds.length} 文档`, h('div', { className: 'sub' }, task.activityIds.length + ' Agent 活动'))
          )),
          tasks.length === 0 ? h('div', { style: { padding: '20px' }, className: 'wnw-muted' }, '该阶段暂无任务记录（Unknown / 来源未提供）。') : null
        ),
        h('div', { style: { fontSize: '11.5px', color: '#778381', padding: '0 2px' } }, '单击任务进入任务与证据工作区；按 Backspace 精确返回上一相机位置。')
      );
      return h('div', { className: 'wnw-surface', ref: surfaceRef, style: { position: 'absolute' }, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
        h('div', { className: 'wnw-depth-panel' },
          h('div', { className: 'wnw-crumbrow' }, h('button', { type: 'button', className: 'wnw-back', onClick: () => navigate('requirement', req.id) }, svgIcon(React, 'back'), req.id + ' 需求'), h('div', { className: 'wnw-object-head' }, h('span', { className: 'oid' }, phase.id), h('h1', null, phase.title)), h('div', { style: { flex: 1 } }), h('span', { className: 'wnw-muted' }, '阶段层次 · 任务列表')),
          h('div', { className: 'wnw-req-grid' }, summary, rows)
        )
      );
    }

    // ---------------- Depth 3: task + evidence workspace ----------------
    function renderTask(req: any, phase: any, task: any) {
      const owners = task.ownerIds.map((id: string) => v.byId.person.get(id)).filter(Boolean);
      const evidence = task.evidenceIds.map((id: string) => v.byId.evidence.get(id)).filter(Boolean); const docs = task.documentIds.map((id: string) => v.byId.document.get(id)).filter(Boolean); const acts = task.activityIds.map((id: string) => v.byId.agentActivity.get(id)).filter(Boolean);
      const deps = task.dependsOn.map((id: string) => v.byId.task.get(id)).filter(Boolean);
      const taskCue = `${req.id} / ${phase.title} · ${task.stateLabel} · 负责人 ${owners.map((p: any) => p.name).join('、') || 'Unknown'} · 计划 ${task.plannedDate ?? 'Unknown'}${task.actualDate ? ' · 实际 ' + task.actualDate : ' · 实际日期未提供'} · 证据 ${evidence.length} 条 · 文档 ${docs.length} 份 · Agent 活动 ${acts.length} 条。`;
      const left = h('div', { className: 'wnw-panel wnw-deep-col' },
        h('div', { className: 'wnw-kicker' }, '任务 · TASK'), h('h2', null, task.title), h('div', { className: 'wnw-chip ' + (task.state === 'blocked' ? 'blocked' : task.state === 'active' ? 'active' : task.state === 'unknown' ? 'unknown' : task.state === 'done' ? 'done' : 'neutral'), style: { alignSelf: 'flex-start' } }, task.stateLabel),
        h('p', { className: 'wnw-cue', 'data-wn-cue': 'task' }, taskCue),
        h('div', { className: 'wnw-facts' }, h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '任务 ID'), h('div', { className: 'v', style: { fontFamily: 'Consolas,monospace', fontSize: '12px' } }, task.id)), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '源状态 rawStatus'), h('div', { className: 'v' }, task.state)), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '计划日期'), h('div', { className: 'v' }, task.plannedDate ?? 'Unknown')), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '实际日期'), h('div', { className: 'v' }, task.actualDate ?? '未提供')), h('div', { className: 'wnw-fact wide' }, h('div', { className: 'k' }, '所属'), h('div', { className: 'v' }, `${req.id} ${req.title} / 阶段 ${phase.ordinal + 1} ${phase.title}`)), h('div', { className: 'wnw-fact wide' }, h('div', { className: 'k' }, '派生观察'), h('div', { className: 'v' }, (task.derivedDone ? '真实状态 done' : task.derivedOverdue ? '计划日期早于观察时间且未完成（派生观察）' : '未完成，按源状态展示')))) ,
        h('div', { className: 'wnw-sec-title' }, '负责人', h('span', null, '真实 ownerIds')), owners.length ? h('div', { className: 'wnw-list' }, ...owners.map((p: any) => h('button', { type: 'button', key: p.id, className: 'wnw-neighbor', 'data-wn-open': 'person:' + p.id, onClick: () => { setSelection({ type: 'person', id: p.id }); } }, h('span', { className: 'nid' }, p.id), h('span', null, h('div', { style: { fontWeight: 600 } }, p.name), h('div', { className: 'note' }, p.title + (p.team ? ' · ' + p.team : '') + ' · ' + p.role))))) : h('div', { className: 'wnw-muted' }, '负责人 Unknown / 来源未提供'),
        h('div', { className: 'wnw-sec-title' }, '真实依赖 dependsOn', h('span', null, deps.length ? deps.length + ' 条' : '暂无记录')), deps.length ? h('div', { className: 'wnw-list' }, ...deps.map((dep: any) => h('button', { type: 'button', key: dep.id, className: 'wnw-neighbor', onClick: () => navigate('task', dep.id) }, h('span', { className: 'nid' }, dep.id), h('span', null, h('div', { style: { fontWeight: 600 } }, dep.title), h('div', { className: 'note' }, `${dep.requirementId} · ${dep.stateLabel} · 计划 ${dep.plannedDate ?? 'Unknown'}`))))) : h('div', { className: 'wnw-muted' }, '暂无前置依赖记录')
      );
      const middle = h('div', { className: 'wnw-panel wnw-deep-col' },
        h('div', { className: 'wnw-sec-title', style: { marginTop: 0 } }, '证据 · EVIDENCE', h('span', null, evidence.length ? evidence.length + ' 条 · 点击查看真实字段卡' : '暂无记录')),
        evidence.length ? h('div', { className: 'wnw-list' }, ...evidence.map((ev: any) => h('button', { type: 'button', key: ev.id, className: 'wnw-evidence', 'data-wn-open': 'evidence:' + ev.id, onClick: () => setSelection({ type: 'evidence', id: ev.id }) }, h('span', { className: 'lbl' }, ev.label), h('span', { className: 'meta' }, h('span', { className: 'wnw-tag ' + (ev.provenance === 'documented' ? 'ok' : ev.provenance === 'partial' ? 'partial' : 'missing') }, ev.provenanceLabel), h('span', null, ev.id), h('span', null, '观察 ' + fmtDateTime(ev.observedAt)), h('span', null, '来源 ' + (ev.source ?? 'Unknown')), h('span', null, '版本 ' + (ev.version ?? 'Unknown')))))) : h('div', { className: 'wnw-muted' }, '暂无证据记录（来源未提供），不推断已满足或未满足。'),
        h('div', { className: 'wnw-sec-title' }, '文档 · DOCUMENTS', h('span', null, docs.length ? docs.length + ' 份 · 点击查看真实字段卡' : '暂无记录')),
        docs.length ? h('div', { className: 'wnw-list' }, ...docs.map((d: any) => h('button', { type: 'button', key: d.id, className: 'wnw-evidence', 'data-wn-open': 'document:' + d.id, onClick: () => setSelection({ type: 'document', id: d.id }), style: { cursor: 'pointer' } }, h('span', { className: 'lbl' }, d.title), h('span', { className: 'meta' }, h('span', { className: 'wnw-tag' }, d.kind), h('span', null, d.id), h('span', null, '版本 ' + d.version), h('span', null, '更新 ' + fmtDateTime(d.updatedAt)))))) : h('div', { className: 'wnw-muted' }, '暂无关联文档记录')
      );
      const right = h('div', { className: 'wnw-panel wnw-deep-col' },
        h('div', { className: 'wnw-sec-title', style: { marginTop: 0 } }, 'Agent 活动', h('span', null, acts.length ? acts.length + ' 条 · 点击查看真实字段卡' : '暂无记录')),
        acts.length ? h('div', { className: 'wnw-list' }, ...acts.map((a: any) => h('button', { type: 'button', key: a.id, className: 'wnw-evidence', 'data-wn-open': 'agentActivity:' + a.id, onClick: () => setSelection({ type: 'agentActivity', id: a.id }), title: 'Agent 活动不代表任务或需求完成' }, h('span', { className: 'lbl' }, a.agentName + ' · ' + a.activity), h('span', { className: 'meta' }, h('span', { className: 'wnw-tag ' + (a.status === 'completed' ? 'ok' : a.status === 'failed' ? 'missing' : 'partial') }, a.statusLabel), h('span', null, a.id), h('span', null, fmtDateTime(a.at))), h('span', { style: { fontSize: '11.5px', color: '#526466', lineHeight: '1.55' } }, a.summary)))) : h('div', { className: 'wnw-muted' }, '暂无 Agent 活动记录；Agent 完成不等于任务或需求完成。'),
        h('div', { className: 'wnw-sec-title' }, '本任务来源计数', h('span', null, '客观统计')),
        h('div', { className: 'wnw-facts' }, h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '证据'), h('div', { className: 'v' }, evidence.length + ' 条')), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '文档'), h('div', { className: 'v' }, docs.length + ' 份')), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, 'Agent 活动'), h('div', { className: 'v' }, acts.length + ' 条')), h('div', { className: 'wnw-fact' }, h('div', { className: 'k' }, '证据字段齐备'), h('div', { className: 'v' }, evidence.filter((e: any) => e.provenance === 'documented').length + ' / ' + evidence.length))),
        h('div', { className: 'wnw-sec-title' }, '继续关系迁移', h('span', null, '真实 neighbors')), h('div', { className: 'wnw-list' }, ...req.neighbors.slice(0, 4).map((nb: any) => h('button', { type: 'button', key: nb.requirementId, className: 'wnw-neighbor', onClick: () => navigate('migrate', nb.requirementId) }, h('span', { className: 'nid' }, nb.requirementId), h('span', null, h('div', { style: { fontWeight: 600 } }, nb.title), h('div', { className: 'note' }, nb.links[0]?.label ?? '真实关系')))))
      );
      return h('div', { className: 'wnw-surface', ref: surfaceRef, style: { position: 'absolute' } },
        h('div', { className: 'wnw-depth-panel' },
          h('div', { className: 'wnw-crumbrow' }, h('button', { type: 'button', className: 'wnw-back', onClick: () => navigate('phase', phase.id) }, svgIcon(React, 'back'), phase.title + ' 阶段'), h('div', { className: 'wnw-object-head' }, h('span', { className: 'oid' }, task.id), h('h1', null, task.title)), h('div', { style: { flex: 1 } }), h('span', { className: 'wnw-muted' }, '任务与证据工作区')),
          h('div', { className: 'wnw-deep-grid' }, left, middle, right)
        )
      );
    }

    // ---------------- Object inspector (real fields only) ----------------
    function renderInspector() {
      if (!selection || !selectedObject) return null; const type = selection.type; const obj = selectedObject;
      let kind = TYPE_LABEL[type] ?? '对象'; let title = obj.title || obj.name || obj.label || obj.id; let rows: any[] = []; let sec: any = null;
      if (type === 'evidence') { kind = '证据 · EVIDENCE'; rows = [['对象 ID', obj.id], ['所属需求', obj.requirementId + ' · ' + obj.requirementTitle], ['关联任务', obj.taskId ?? 'Unknown'], ['节点 nodeId', obj.nodeId ?? 'Unknown'], ['观察时间 observedAt', fmtDateTime(obj.observedAt)], ['来源 source', obj.source ?? 'Unknown / 暂无记录'], ['版本 version', obj.version ?? 'Unknown'], ['来源字段', obj.provenanceLabel + '（仅字段齐备度，不代表业务已验证）']]; sec = h('div', { className: 'isec' }, h('b', null, '正式边 ' + obj.edges.length + ' 条'), ' · 来自快照 v' + v.version + '；supports/about 等原始边保留在 edges 中。'); }
      else if (type === 'document') { kind = '文档 · DOCUMENT'; rows = [['对象 ID', obj.id], ['类型 kind', obj.kind], ['版本 version', obj.version], ['更新时间 updatedAt', fmtDateTime(obj.updatedAt)], ['关联引用 links', obj.links.length ? obj.links.join('、') : '暂无记录'], ['挂接任务', obj.relatedTaskIds.length ? obj.relatedTaskIds.join('、') : '暂无记录']]; sec = h('div', { className: 'isec' }, '版本与 updatedAt 均为源字段；不推断审批或已签发状态。'); }
      else if (type === 'person') { kind = '人员 · PERSON'; const owned = obj.ownedTaskIds.map((id: string) => { const t = v.byId.task.get(id); return `${t.requirementId} / ${t.id} · ${t.title}`; }); rows = [['对象 ID', obj.id], ['角色 role', obj.role ?? 'Unknown'], ['职务 title', obj.title], ['团队 team', obj.team ?? 'Unknown / 暂无记录'], ['负责真实任务', owned.length ? owned.join('；') : '暂无 owned 记录']]; sec = h('div', { className: 'isec' }, h('b', null, '直接正式边 ' + obj.edges.length + ' 条'), '（owns/participatesIn/operates/supportedBy/collaboratesWith 等）；缺失只显示 Unknown。'); }
      else if (type === 'system') { kind = '系统 · SYSTEM'; const reqs = v.requirements.filter((r: any) => r.systemId === obj.id); rows = [['系统 ID', obj.id], ['名称', obj.name], ['类型 kind', obj.kind], ['承接需求', reqs.length + ' 条 · ' + reqs.map((r: any) => r.id).join('、')], ['正式边', String(obj.id ? v.rawEdges.filter((e: any) => e.from === obj.id || e.to === obj.id).length : 0) + ' 条']]; }
      else if (type === 'event') { kind = '事件 · EVENT'; rows = [['事件 ID', obj.id], ['类型', obj.type], ['发生时间 at', fmtDateTime(obj.at)], ['内容', obj.label], ['所属需求', obj.requirementId ? obj.requirementId + ' · ' + obj.requirementTitle : 'Unknown'], ['对象 objectId', obj.objectId ?? 'Unknown'], ['来源 source', obj.source ?? 'Unknown']]; }
      else if (type === 'agentActivity') { kind = 'Agent 活动 · ACTIVITY'; rows = [['活动 ID', obj.id], ['Agent', obj.agentName + ' · ' + obj.agentId], ['活动类型', obj.activity], ['状态（源字段）', obj.status + '（' + obj.statusLabel + '）'], ['发生时间 at', fmtDateTime(obj.at)], ['所属需求', obj.requirementId ? obj.requirementId + ' · ' + obj.requirementTitle : 'Unknown'], ['对象 objectId', obj.objectId ?? 'Unknown'], ['摘要 summary', obj.summary]]; sec = h('div', { className: 'isec' }, 'Agent 完成不是需求完成，也不替代业务验证。'); }
      else if (type === 'agent') { kind = 'Agent 身份 · AGENT'; const acts = v.agentActivities.filter((a: any) => a.agentId === obj.id); rows = [['Agent ID', obj.id], ['名称 agentName', acts[0]?.agentName ?? obj.title], ['活动数', String(acts.length)], ['状态（源字段）', acts.map((a: any) => `${a.id}:${a.status}`).join('；') || 'Unknown']]; sec = h('div', { className: 'isec' }, h('b', null, acts.map((a: any) => a.id).join('、')), h('br', null), acts.map((a: any) => `${a.activity} · ${fmtDateTime(a.at)} · ${a.summary}`).join('；') + '。Agent 活动不代表需求完成或业务验证。'); }
      else { return null; }
      return h('aside', { className: 'wnw-inspector', id: 'wnw-inspector', 'data-wn-inspector': type + ':' + obj.id, role: 'dialog', 'aria-label': kind },
        h('div', { className: 'ih' }, h('span', { className: 'ik' }, kind + ' · 真实字段卡'), h('button', { type: 'button', className: 'wnw-close', 'data-wn-close': '', 'aria-label': '关闭对象字段卡', onClick: () => setSelection(null) }, '×')),
        h('h3', null, title), h('dl', { className: 'wnw-dl' }, ...rows.flatMap(([k, val], i) => [h('dt', { key: 'k' + i }, k), h('dd', { key: 'v' + i }, String(val ?? 'Unknown / 暂无记录'))])), sec,
        h('div', { className: 'isec' }, '数据来源：正式授权 NextGen Workspace 快照 v' + v.version + ' · digest ' + String(v.digest || '').slice(0, 22) + '…')
      );
    }
    function renderSearch() {
      if (!searchOpen) return null;
      const items = searchResults; const active = activeSafe(); const grouped: any[] = [];
      for (const it of items) { const last = grouped[grouped.length - 1]; if (last && last.type === it.type) last.items.push(it); else grouped.push({ type: it.type, items: [it] }); }
      const emptyText = query.trim()
        ? `未找到「${query}」对应的真实对象。可尝试对象 ID（如 R-101、EVD-101-1、T-101-2-1、P-LIN）或标题/摘要关键词。`
        : `输入关键词或真实对象 ID，跨 ${v.search.length} 个真实对象直达：需求、阶段、任务、证据、文档、人员、系统、事件、Agent 活动。`;
      const resultNodes: any[] = [];
      if (items.length === 0) resultNodes.push(h('div', { key: 'empty', style: { padding: '20px 14px', color: '#68797a', fontSize: '12.5px' } }, emptyText));
      for (const group of grouped) {
        resultNodes.push(h('div', { key: 'g-' + group.type, className: 'wnw-search-group' }, TYPE_LABEL[group.type] + ' · ' + group.items.length));
        group.items.slice(0, 8).forEach((it: any) => {
          const idx = Math.min(items.indexOf(it), items.length - 1);
          resultNodes.push(h('button', { type: 'button', key: it.type + ':' + it.id, className: 'wnw-search-item' + (idx === active ? ' is-active' : ''), 'data-wn-result': it.type + ':' + it.id, onMouseEnter: () => setSearchActive(idx), onClick: () => handleSearchSelect(it) },
            h('span', { className: 'wnw-badge' }, TYPE_LABEL[it.type].slice(0, 2)),
            h('span', { className: 'st' }, h('b', null, it.title), h('span', null, it.sub))
          ));
        });
      }
      return h('div', { className: 'wnw-overlay', onMouseDown: (e: any) => { if (e.target === e.currentTarget) setSearchOpen(false); } },
        h('div', { className: 'wnw-search', role: 'dialog', 'aria-modal': 'true', 'aria-label': '搜索真实工作对象' },
          h('div', { className: 'wnw-search-head' }, svgIcon(React, 'search', 16), h('input', { ref: searchInputRef, id: 'wnw-search-input', value: query, placeholder: '搜索需求、阶段、任务、证据、文档、人员、系统、事件、Agent…', 'aria-label': '搜索', autoComplete: 'off', spellCheck: false, onChange: (e: any) => setQuery(e.target.value), onKeyDown }), h('kbd', { style: { font: '500 10px Consolas,monospace', border: '1px solid #d7d3ca', borderRadius: '3px', padding: '1px 5px', color: '#7c8785' } }, 'Esc')),
          h('div', { className: 'wnw-search-results', id: 'wnw-search-results' }, ...resultNodes),
          h('div', { className: 'wnw-search-foot' }, h('span', null, h('kbd', null, '↑'), h('kbd', null, '↓'), ' 选择'), h('span', null, h('kbd', null, 'Enter'), ' 定位并打开'), h('span', null, h('kbd', null, 'Esc'), ' 关闭'), h('span', { style: { marginLeft: 'auto' } }, items.length + ' 条结果 / ' + v.search.length + ' 个真实对象'))
        )
      );
    }
    const surface = level >= 3 && focusTask ? renderTask(focusReq, focusPhase ?? v.byId.phase.get(focusTask.phaseId), focusTask) : level >= 2 && focusPhase ? renderPhase(focusReq, focusPhase) : level >= 1 && focusReq ? renderRequirement(focusReq) : renderPortfolio();
    return h('div', { className: 'wnw-root', ref: rootRef, tabIndex: 0, 'data-wn-app': '', 'data-wn-depth': cam.depth.toFixed(2), 'data-wn-level': level, 'data-wn-version': v.version, 'aria-label': 'WorkNerve Workspace 真实工作空间' },
      h('style', null, WS_CSS), header, subbar, surface,
      selectedObject ? renderInspector() : null,
      notice ? h('div', { className: 'wnw-toast', role: 'status' }, notice) : null,
      renderSearch()
    );
  };
}
