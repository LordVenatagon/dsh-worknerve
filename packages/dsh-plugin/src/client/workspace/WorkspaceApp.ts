// @ts-nocheck
// Visual layer intentionally isolated for realism design integration; data/nav cores remain strictly typed.
// WorkNerve Workspace — realistic professional product surface (initial base).
// Real NextGen data only. Clean business vocabulary; no fantasy art direction.
// The visual layer is intentionally isolated in this component + WS_CSS so the
// realism design exploration can be applied without touching data/API/nav cores.
import { buildWorkspace, searchWorkspace, fmtDate, fmtDateTime, fmtClockSgt, msToDate, PROVENANCE_LABEL, COVERAGE_LABEL, STATE_LABEL, PHASE_STATE_LABEL, LIFECYCLE_LABEL, DAY_MS } from './data.ts';
import { WorkspaceNavigation, timeToX, xToTime, visibleTimeRange, timeZoomFactor, clamp, cloneState, DEPTH_LABELS, DEPTH_SUBLABELS } from './interaction.ts';

const WS_CSS = `
.wnw-root{position:absolute;inset:0;overflow:hidden;background:#0b1014;color:#eef0e7;font-family:"Segoe UI","Microsoft YaHei UI","Microsoft YaHei","Noto Sans SC",sans-serif;font-size:12.5px;line-height:1.45;-webkit-font-smoothing:antialiased;outline:none;user-select:none;}
.wnw-root *{box-sizing:border-box;}
.wnw-top{position:absolute;left:0;right:0;top:0;height:54px;background:#0a0f13;border-bottom:1px solid #1d2931;display:flex;align-items:center;gap:16px;padding:0 16px 0 18px;z-index:20;}
.wnw-brand{display:flex;align-items:center;gap:10px;flex:none;}
.wnw-mark{width:26px;height:26px;border-radius:5px;background:#ff6b3d;color:#16100d;display:grid;place-items:center;font:800 16px Bahnschrift,"Segoe UI",sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.35);}
.wnw-name{font:700 18px/1 Bahnschrift,"Segoe UI","Microsoft YaHei UI",sans-serif;letter-spacing:-.01em;color:#f4f3ea;}
.wnw-product{font:500 10.5px/1 Bahnschrift,"Segoe UI",sans-serif;letter-spacing:.12em;color:#8b9ca2;border-left:1px solid #2a3840;padding-left:12px;margin-left:2px;white-space:nowrap;}
.wnw-crumb{display:flex;align-items:center;gap:6px;min-width:0;font-size:11.5px;color:#8a9aa0;margin-left:6px;overflow:hidden;white-space:nowrap;}
.wnw-crumb button{border:0;background:transparent;padding:3px 5px;border-radius:4px;cursor:pointer;font:inherit;color:#b6c5c6;}
.wnw-crumb button:hover{background:#162128;color:#fff;}
.wnw-crumb .sep{opacity:.35;}
.wnw-crumb .curr{color:#eef0e7;font-weight:600;overflow:hidden;text-overflow:ellipsis;}
.wnw-top-spacer{flex:1;}
.wnw-snapshot{display:flex;align-items:center;gap:7px;font:500 10.5px/1 "Cascadia Mono",Consolas,monospace;color:#9fb0b4;background:#0f161b;border:1px solid #23323a;border-radius:4px;height:28px;padding:0 10px;white-space:nowrap;flex:none;letter-spacing:-.01em;}
.wnw-dot{width:6px;height:6px;border-radius:50%;background:#5bd3a3;box-shadow:0 0 0 2px rgba(91,211,163,.12);}
.wnw-dot.busy{background:#ff6b3d;box-shadow:0 0 0 2px rgba(255,107,61,.15);}
.wnw-snapshot strong{color:#cfe0da;font-weight:600;}
.wnw-actions{display:flex;align-items:center;gap:7px;flex:none;}
.wnw-btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:1px solid #2a3941;border-radius:4px;background:#10181d;color:#d4dedd;font:500 11.5px inherit;cursor:pointer;white-space:nowrap;}
.wnw-btn:hover{background:#18242b;border-color:#3b4f59;color:#fff;}
.wnw-btn:focus-visible{outline:2px solid #ff6b3d;outline-offset:2px;}
.wnw-btn.primary{background:#ff6b3d;border-color:#ff6b3d;color:#1a0e09;font-weight:650;}
.wnw-btn.primary:hover{background:#ff835c;border-color:#ff835c;}
.wnw-btn.quiet{border-color:transparent;background:transparent;color:#899a9f;}
.wnw-btn.quiet:hover{background:#162128;color:#eef0e7;}
.wnw-btn kbd{font:500 9.5px "Cascadia Mono",Consolas,monospace;color:#9aabb0;border:1px solid #2e3e46;border-radius:3px;padding:1px 4px;background:#0c1318;}
.wnw-btn.primary kbd{color:#3e1a0d;border-color:#d95a30;background:#ff7f55;}
.wnw-sub{position:absolute;left:0;right:0;top:54px;height:44px;background:#0d1419;border-bottom:1px solid #1d2931;display:flex;align-items:center;padding:0 16px 0 18px;gap:14px;z-index:19;}
.wnw-levels{display:flex;align-items:center;gap:3px;flex:none;}
.wnw-levels .lab{font:600 9.5px inherit;letter-spacing:.08em;color:#5e7079;padding:0 8px 0 0;text-transform:uppercase;white-space:nowrap;}
.wnw-level{height:27px;border:1px solid transparent;background:transparent;border-radius:4px;padding:0 10px;font:500 11.5px inherit;color:#8d9da1;cursor:pointer;display:flex;align-items:center;gap:6px;white-space:nowrap;}
.wnw-level .num{font:500 9.5px "Cascadia Mono",Consolas,monospace;color:#5d7078;}
.wnw-level.is-active{background:#182229;color:#ffb092;border-color:#3b4e58;font-weight:600;}
.wnw-level.is-active .num{color:#ff6b3d;}
.wnw-level:hover:not(.is-active){color:#dbe4e2;background:#121b21;}
.wnw-submeta{display:flex;align-items:center;gap:14px;font-size:11px;color:#809197;white-space:nowrap;overflow:hidden;}
.wnw-submeta b{color:#d6e0dd;font-weight:600;font-variant-numeric:tabular-nums;}
.wnw-submeta .mono{font-family:"Cascadia Mono",Consolas,monospace;font-size:10.5px;color:#9eafb3;}
.wnw-legend{display:inline-flex;align-items:center;gap:6px;font-size:10.5px;color:#72858c;white-space:nowrap;}
.wnw-surface{position:absolute;left:56px;right:0;top:98px;bottom:32px;overflow:hidden;background:#0b1014;}
.wnw-timeline{position:absolute;top:0;bottom:0;left:268px;right:24px;overflow:hidden;cursor:grab;}
.wnw-timeline.is-panning{cursor:grabbing;}
.wnw-timeline svg{position:absolute;inset:0;display:block;}
.wnw-gutter{position:absolute;left:0;top:0;bottom:0;width:268px;background:#0d1419;border-right:1px solid #1c2931;z-index:3;overflow:hidden;padding:0;}
.wnw-gutter-title{position:absolute;left:18px;top:14px;font:600 9.5px inherit;letter-spacing:.11em;color:#65777f;text-transform:uppercase;white-space:nowrap;}
.wnw-prog-row{position:absolute;left:0;right:0;padding:0 12px 0 18px;display:flex;align-items:center;gap:9px;cursor:pointer;border-left:2px solid transparent;font-size:12px;color:#b9c6c7;white-space:nowrap;}
.wnw-prog-row:hover,.wnw-prog-row.is-hover{background:#131e25;color:#fff;border-left-color:#ff6b3d;}
.wnw-prog-row .idx{font:500 9.5px "Cascadia Mono",Consolas,monospace;color:#566a72;width:18px;flex:none;text-align:right;}
.wnw-prog-row .pdot{width:5px;height:5px;border-radius:50%;flex:none;}
.wnw-prog-row .pt{overflow:hidden;text-overflow:ellipsis;font-weight:500;min-width:0;flex:1;}
.wnw-prog-row .psys{font:500 8.5px "Cascadia Mono",Consolas,monospace;color:#5e747d;letter-spacing:.02em;flex:none;max-width:56px;overflow:hidden;text-overflow:ellipsis;}
.wnw-bar{position:absolute;pointer-events:auto;cursor:pointer;border-radius:3px;border:1px solid;background-clip:padding-box;}
.wnw-bar:hover,.wnw-bar.is-hover{border-color:#eef2ec !important;box-shadow:0 0 0 1px rgba(238,242,236,.5);}
.wnw-bar:focus-visible{outline:2px solid #ff6b3d;outline-offset:2px;}
.wnw-bar .accent{position:absolute;left:0;top:0;bottom:0;width:3px;border-radius:2px 0 0 2px;}
.wnw-slip{position:absolute;pointer-events:none;border-radius:2px;background:repeating-linear-gradient(135deg,rgba(255,107,61,.9) 0 1.5px,rgba(255,107,61,.18) 1.5px 5px);border:1px solid rgba(255,139,99,.55);overflow:hidden;display:flex;align-items:center;justify-content:center;font:600 9.5px "Segoe UI","Microsoft YaHei UI",sans-serif;color:#fff1e9;text-shadow:0 1px 2px rgba(0,0,0,.55);white-space:nowrap;}
.wnw-bar-label{position:absolute;pointer-events:none;display:flex;align-items:center;gap:7px;white-space:nowrap;overflow:hidden;font-size:11.5px;line-height:16px;height:16px;color:#e3eae8;}
.wnw-bar-label .id{font:600 10px "Cascadia Mono",Consolas,monospace;color:#9eb0b5;flex:none;}
.wnw-bar-label .ttl{font-weight:550;overflow:hidden;text-overflow:ellipsis;color:#eef1eb;}
.wnw-bar-label .flag{font:600 10px inherit;color:#ff9a75;flex:none;}
.wnw-today{position:absolute;top:0;bottom:0;width:1px;background:#ff6b3d;opacity:.82;pointer-events:none;z-index:1;}
.wnw-today-tag{position:absolute;top:8px;transform:translateX(-50%);background:#ff6b3d;color:#1c0e08;font:650 9.5px "Segoe UI","Microsoft YaHei UI",sans-serif;letter-spacing:.02em;padding:2px 6px;border-radius:3px;white-space:nowrap;z-index:4;}
.wnw-axis-label{position:absolute;top:8px;transform:translateX(0);font:500 9.5px "Cascadia Mono",Consolas,monospace;color:#7d9098;white-space:nowrap;}
.wnw-toast{position:absolute;left:50%;bottom:42px;transform:translateX(-50%);background:#172229;color:#eaf0ec;border:1px solid #405560;padding:7px 14px;border-radius:4px;font-size:11.5px;box-shadow:0 5px 18px rgba(0,0,0,.4);z-index:30;max-width:74%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wnw-footbar{position:absolute;left:0;right:0;bottom:0;height:32px;background:#080d10;border-top:1px solid #1c2931;display:flex;align-items:center;gap:14px;padding:0 16px;font:500 10px "Segoe UI","Microsoft YaHei UI",sans-serif;color:#7c8e95;z-index:18;white-space:nowrap;overflow:hidden;}
.wnw-footbar .led{width:5px;height:5px;border-radius:50%;background:#ff6b3d;flex:none;}
.wnw-footbar .fmain{color:#c7d4d4;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1;}
.wnw-footbar .fmain b{color:#eef0e7;font-weight:600;}
.wnw-footbar .fk{color:#5e727a;}
.wnw-footbar b{color:#cdd9d8;font-weight:600;font-variant-numeric:tabular-nums;}
.wnw-depth-panel{position:absolute;left:0;right:0;top:0;bottom:0;display:flex;flex-direction:column;gap:0;padding:12px 20px 12px;overflow:hidden;}
.wnw-crumbrow{display:flex;align-items:center;gap:10px;flex:none;height:34px;}
.wnw-back{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 8px;border:1px solid #2a3941;border-radius:4px;background:#10181d;font:500 11px inherit;color:#c7d4d4;cursor:pointer;}
.wnw-back:hover{background:#18242b;border-color:#3b4f59;color:#fff;}
.wnw-object-head{display:flex;align-items:baseline;gap:10px;min-width:0;}
.wnw-object-head h1{margin:0;font:650 20px/1.25 inherit;letter-spacing:-.01em;color:#f3f4ec;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wnw-object-head .oid{font:600 11.5px "Cascadia Mono",Consolas,monospace;color:#ff9a75;white-space:nowrap;}
.wnw-chip{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 7px;border-radius:3px;font:600 10.5px inherit;white-space:nowrap;border:1px solid transparent;}
.wnw-chip.neutral{background:#141f26;color:#a7b6b8;border-color:#293a43;}
.wnw-chip.active{background:rgba(91,211,163,.1);color:#7fe0bb;border-color:rgba(91,211,163,.34);}
.wnw-chip.blocked{background:rgba(255,115,101,.1);color:#ff9a8d;border-color:rgba(255,115,101,.35);}
.wnw-chip.unknown{background:rgba(240,179,90,.09);color:#f0c47e;border-color:rgba(240,179,90,.3);}
.wnw-chip.done{background:rgba(98,200,242,.08);color:#8ed6f2;border-color:rgba(98,200,242,.26);}
.wnw-chip.warn{background:rgba(255,107,61,.11);color:#ff9a75;border-color:rgba(255,107,61,.38);}
.wnw-req-grid{flex:1;min-height:0;display:grid;grid-template-columns:minmax(300px,336px) minmax(0,1fr);gap:16px;margin-top:10px;}
.wnw-panel{background:#0f161b;border:1px solid #223039;border-radius:5px;min-height:0;overflow:auto;scrollbar-width:thin;scrollbar-color:#2d3e47 #0f161b;}
.wnw-summary{padding:15px 16px 17px;display:flex;flex-direction:column;gap:9px;}
.wnw-kicker{font:600 9.5px inherit;letter-spacing:.12em;color:#ff8e68;text-transform:uppercase;}
.wnw-summary h2{margin:0;font:650 21px/1.28 inherit;letter-spacing:-.01em;color:#f2f3eb;}
.wnw-summary .sub{font:500 10.5px "Cascadia Mono",Consolas,monospace;color:#7f939a;}
.wnw-cue{margin:0;padding:9px 10px;background:#131e25;border-left:2px solid #ff6b3d;border-radius:0 3px 3px 0;font-size:12px;line-height:1.62;color:#c3d0d1;}
.wnw-cue b{font-weight:650;color:#f4f4ed;}
.wnw-facts{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;padding-top:3px;}
.wnw-fact .k{font-size:10px;font-weight:600;letter-spacing:.05em;color:#84989d;margin-bottom:1px;text-transform:uppercase;}
.wnw-fact .v{font-size:12px;font-weight:550;color:#e3eae8;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;}
.wnw-fact.wide{grid-column:1/-1;}
.wnw-sec-title{display:flex;align-items:center;justify-content:space-between;font:600 10.5px inherit;letter-spacing:.06em;color:#a7b6b8;padding-bottom:5px;border-bottom:1px solid #1e2b33;margin-top:3px;text-transform:uppercase;}
.wnw-sec-title span{font-weight:500;color:#6d8188;letter-spacing:0;text-transform:none;}
.wnw-list{display:flex;flex-direction:column;gap:5px;}
.wnw-row{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:6px 8px;border:1px solid #1f2c34;border-radius:3px;background:#111a20;font-size:11.5px;}
.wnw-row .t{font-weight:600;color:#e2eae7;font-variant-numeric:tabular-nums;}
.wnw-row .s{font-size:10.5px;color:#7e9298;margin-top:1px;font-variant-numeric:tabular-nums;line-height:1.5;}
.wnw-row.clickable{cursor:pointer;}.wnw-row.clickable:hover{border-color:#425661;background:#17232a;}
.wnw-muted{color:#74888f;font-size:11.5px;line-height:1.55;}
.wnw-neighbor{display:flex;align-items:flex-start;gap:8px;padding:6px 8px;border:1px solid #1f2c34;border-radius:3px;background:#111a20;cursor:pointer;font-size:11.5px;text-align:left;color:#d3dedd;width:100%;}
.wnw-neighbor:hover{border-color:#ff6b3d;background:#182229;}
.wnw-neighbor .nid{font:600 10px "Cascadia Mono",Consolas,monospace;color:#ff9a75;flex:none;margin-top:1px;}
.wnw-neighbor .note{font-size:10.5px;color:#7f9298;line-height:1.45;}
.wnw-phase-map{position:relative;flex:1;min-height:0;background:#0c1318;border:1px solid #223039;border-radius:5px;overflow:hidden;}
.wnw-phase-canvas{position:absolute;left:0;right:0;top:36px;bottom:0;overflow:hidden;cursor:grab;}
.wnw-phase-canvas.is-panning{cursor:grabbing;}
.wnw-phase-block{position:absolute;pointer-events:auto;background:#111a20;border:1px solid #2b3d47;border-radius:4px;padding:8px 11px 9px;cursor:pointer;overflow:hidden;box-shadow:0 3px 10px rgba(0,0,0,.28);}
.wnw-phase-block:hover{border-color:#6ed1ef;background:#13212a;}
.wnw-phase-block.is-current{border-color:#ff6b3d;border-left-width:3px;background:#131e24;}
.wnw-phase-block .ord{font:600 9px "Cascadia Mono",Consolas,monospace;color:#7f939a;letter-spacing:.05em;}
.wnw-phase-block h3{margin:1px 0 3px;font:600 13.5px/1.3 inherit;color:#f0f2ea;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wnw-phase-block .dates{font:500 10px "Cascadia Mono",Consolas,monospace;color:#8ea1a7;font-variant-numeric:tabular-nums;white-space:nowrap;}
.wnw-phase-block .foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:5px;font-size:10px;color:#8c9fa4;white-space:nowrap;}
.wnw-tasks{display:flex;flex-direction:column;border:1px solid #223039;border-radius:5px;background:#0f161b;overflow:auto;scrollbar-width:thin;}
.wnw-task-head{display:grid;grid-template-columns:minmax(180px,2.2fr) 108px 140px 138px 132px;gap:12px;padding:8px 13px;border-bottom:1px solid #223039;font:600 9.5px inherit;letter-spacing:.09em;color:#748991;text-transform:uppercase;background:#0d1419;position:sticky;top:0;z-index:2;}
.wnw-task-row{display:grid;grid-template-columns:minmax(180px,2.2fr) 108px 140px 138px 132px;gap:12px;padding:10px 13px;border-bottom:1px solid #1b2830;align-items:start;cursor:pointer;background:#10181e;}
.wnw-task-row:hover{background:#17232b;}
.wnw-task-row .ttl{font-weight:550;color:#e5ece9;line-height:1.45;font-size:12px;}
.wnw-task-row .tid{font:500 9.5px "Cascadia Mono",Consolas,monospace;color:#73878e;display:block;margin-top:1px;}
.wnw-task-row .cell{font-size:11px;color:#aababc;line-height:1.55;}
.wnw-task-row .cell .sub{color:#73868d;font-size:10.5px;}
.wnw-deep-grid{flex:1;min-height:0;display:grid;grid-template-columns:minmax(290px,0.9fr) minmax(350px,1.24fr) minmax(250px,0.86fr);gap:14px;margin-top:10px;}
.wnw-deep-col{padding:15px 16px;display:flex;flex-direction:column;gap:9px;}
.wnw-deep-col h2{margin:0;font:650 20px/1.32 inherit;color:#f1f3eb;}
.wnw-evidence{border:1px solid #22323a;border-radius:4px;background:#121b21;padding:8px 10px;cursor:pointer;text-align:left;display:flex;flex-direction:column;gap:3px;width:100%;}
.wnw-evidence:hover{border-color:#ff6b3d;background:#17242b;}
.wnw-evidence .lbl{font-weight:550;color:#e6edea;font-size:12px;line-height:1.45;}
.wnw-evidence .meta{font:500 10px "Cascadia Mono",Consolas,monospace;color:#84979d;display:flex;gap:7px;flex-wrap:wrap;font-variant-numeric:tabular-nums;}
.wnw-tag{display:inline-flex;align-items:center;height:19px;padding:0 6px;border-radius:3px;border:1px solid #2b3d46;background:#152128;font:600 9.5px inherit;color:#a5b7ba;white-space:nowrap;}
.wnw-tag.ok{color:#7fe0bb;border-color:rgba(91,211,163,.34);background:rgba(91,211,163,.08);}
.wnw-tag.partial{color:#f0c47e;border-color:rgba(240,179,90,.32);background:rgba(240,179,90,.08);}
.wnw-tag.missing{color:#ff9a8d;border-color:rgba(255,115,101,.34);background:rgba(255,115,101,.08);}
.wnw-inspector{position:absolute;right:22px;top:108px;width:356px;max-height:calc(100% - 148px);overflow:auto;background:#111a20;border:1px solid #3a505c;border-radius:5px;box-shadow:0 16px 44px rgba(0,0,0,.5);z-index:40;padding:14px 16px 15px;user-select:text;scrollbar-width:thin;}
.wnw-inspector .ih{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px;}
.wnw-inspector .ik{font:600 9.5px inherit;letter-spacing:.09em;color:#ff9a75;text-transform:uppercase;}
.wnw-inspector h3{margin:0 0 9px;font:600 17px/1.35 inherit;color:#f2f4ed;overflow-wrap:anywhere;}
.wnw-close{border:1px solid #31434d;background:#152128;color:#a8b9ba;border-radius:3px;width:24px;height:24px;display:grid;place-items:center;cursor:pointer;font-size:14px;line-height:1;}
.wnw-close:hover{background:#1d303a;color:#fff;}
.wnw-dl{display:grid;grid-template-columns:94px 1fr;gap:6px 10px;margin:0;font-size:11.5px;}
.wnw-dl dt{font-weight:600;color:#788d94;font-size:10.5px;}
.wnw-dl dd{margin:0;color:#dce6e4;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;}
.wnw-inspector .isec{margin-top:10px;padding-top:8px;border-top:1px solid #203039;font-size:11px;color:#8fa2a6;line-height:1.58;}
.wnw-inspector .isec b{color:#d5e1df;}
.wnw-overlay{position:absolute;inset:0;background:rgba(3,7,9,.68);z-index:60;display:flex;align-items:flex-start;justify-content:center;padding-top:76px;}
.wnw-search{width:min(680px,calc(100% - 48px));background:#10191f;border:1px solid #344a56;border-radius:6px;box-shadow:0 22px 60px rgba(0,0,0,.55);overflow:hidden;user-select:text;}
.wnw-search-head{display:flex;align-items:center;gap:9px;padding:11px 14px;border-bottom:1px solid #20313a;color:#93a8ad;}
.wnw-search-head input{flex:1;border:0;outline:0;background:transparent;font:500 14px inherit;color:#f0f2ea;}
.wnw-search-head input::placeholder{color:#6f848c;}
.wnw-search-results{max-height:min(470px,calc(100vh - 220px));overflow:auto;padding:6px;scrollbar-width:thin;}
.wnw-search-group{font:600 9.5px inherit;letter-spacing:.1em;color:#71878f;text-transform:uppercase;padding:7px 8px 4px;}
.wnw-search-item{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;text-align:left;padding:7px 9px;border-radius:4px;cursor:pointer;color:#dce6e4;font:inherit;}
.wnw-search-item:hover,.wnw-search-item.is-active{background:#182831;}
.wnw-badge{display:inline-grid;place-items:center;min-width:28px;height:22px;padding:0 5px;border-radius:3px;background:#17262e;color:#9fadb0;font:600 9.5px inherit;flex:none;}
.wnw-search-item.is-active .wnw-badge{background:#ff6b3d;color:#1c0e08;}
.wnw-search-item .st{display:flex;flex-direction:column;min-width:0;}
.wnw-search-item .st b{font-size:12px;font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#edf1eb;}
.wnw-search-item .st span{font-size:10.5px;color:#82969c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.wnw-search-foot{display:flex;gap:14px;padding:7px 13px;border-top:1px solid #20313a;font-size:10px;color:#7c9198;background:#0c1419;}
.wnw-search-foot kbd{font:500 9.5px Consolas,monospace;border:1px solid #31434d;border-radius:3px;padding:0 4px;background:#121c22;}
.wnw-state{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:11px;background:#0b1014;color:#eef0e7;text-align:center;padding:36px;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif;}
.wnw-state .k{font:600 10px inherit;letter-spacing:.12em;color:#ff8e68;text-transform:uppercase;}
.wnw-state h2{margin:0;font:650 23px/1.3 inherit;color:#f2f3eb;}
.wnw-state p{margin:0;max-width:540px;font-size:12.5px;line-height:1.7;color:#93a5a8;}
.wnw-state .acts{display:flex;gap:9px;margin-top:5px;}
.wnw-nowrap{white-space:nowrap;}

.wnw-rail{position:absolute;left:0;top:98px;bottom:32px;width:56px;background:#090f13;border-right:1px solid #1c2931;z-index:19;display:flex;flex-direction:column;align-items:center;padding:12px 0 10px;gap:6px;}
.wnw-rail .rk{font:600 8px "Cascadia Mono",Consolas,monospace;letter-spacing:.08em;color:#52666e;text-align:center;line-height:1.35;margin-bottom:4px;text-transform:uppercase;}
.wnw-rail .rdepth{display:flex;flex-direction:column;align-items:center;gap:6px;width:56px;}
.wnw-rail .rbtn{width:50px;min-height:42px;border:0;border-left:2px solid transparent;background:transparent;color:#7f9298;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:4px 0;font:500 10px inherit;}
.wnw-rail .rbtn .num{font:500 9px "Cascadia Mono",Consolas,monospace;color:#5d7179;}
.wnw-rail .rbtn:hover{color:#dce6e3;background:#0f191f;}
.wnw-rail .rbtn.is-active{color:#ffb092;background:#131f25;border-left-color:#ff6b3d;font-weight:600;}
.wnw-rail .rbtn.is-active .num{color:#ff6b3d;}
.wnw-rail .rsep{width:28px;height:1px;background:#1e2c34;margin:6px 0;}
.wnw-rail .rtool{width:30px;height:28px;border:1px solid transparent;border-radius:3px;background:transparent;color:#7c9097;cursor:pointer;display:grid;place-items:center;font:500 14px "Cascadia Mono",Consolas,monospace;}
.wnw-rail .rtool:hover{color:#f2f4ed;background:#152128;border-color:#2c3e47;}
.wnw-rail .rtool:focus-visible,.wnw-rail .rbtn:focus-visible{outline:2px solid #ff6b3d;outline-offset:-2px;}
.wnw-today-tag{top:30px !important;}
.wnw-axis-label{top:11px !important;}
.wnw-plan-hero{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;padding:2px 0 4px;}
.wnw-plan-hero .lab{font:600 9px inherit;letter-spacing:.11em;color:#748991;text-transform:uppercase;}
.wnw-plan-hero .big{font:700 38px/1 Bahnschrift,"Segoe UI",sans-serif;letter-spacing:-.01em;color:#ff6b3d;font-variant-numeric:tabular-nums;margin-top:2px;}
.wnw-plan-hero .orig{font:500 10px "Cascadia Mono",Consolas,monospace;color:#82969c;margin-top:4px;}
.wnw-ledger{display:grid;grid-template-columns:1.08fr 1fr 1fr 1.08fr;gap:14px;padding:9px 14px 10px;margin-top:10px;background:#0d1419;border:1px solid #1e2c34;border-radius:5px;overflow:hidden;flex:none;}
.wnw-ledger-col{min-width:0;min-height:0;display:flex;flex-direction:column;gap:5px;overflow:hidden;}
.wnw-ledger-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font:600 9.5px inherit;letter-spacing:.08em;color:#ff9a75;text-transform:uppercase;white-space:nowrap;flex:none;}
.wnw-ledger-title span:last-child{color:#6e838a;font-weight:500;letter-spacing:0;text-transform:none;overflow:hidden;text-overflow:ellipsis;}
.wnw-ledger-body{min-height:0;overflow:auto;display:flex;flex-direction:column;gap:4px;scrollbar-width:thin;}
.wnw-ledger-item{display:flex;flex-direction:column;gap:1px;text-align:left;border:1px solid transparent;border-radius:3px;background:transparent;color:#dce6e3;padding:3px 5px;cursor:pointer;font:inherit;width:100%;}
.wnw-ledger-item:hover,.wnw-ledger-item:focus-visible{background:#142128;border-color:#2f434d;outline:none;}
.wnw-ledger-item .li1{font-size:11px;line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#e6ece8;}
.wnw-ledger-item .li2{font:500 10px "Cascadia Mono",Consolas,monospace;color:#a6b7ba;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wnw-ledger-item .li2.warn{color:#ffc08e;}
.wnw-ledger-col:nth-child(2) .wnw-ledger-title{color:#f0b35a;}
.wnw-ledger-col:nth-child(3) .wnw-ledger-title{color:#8ed6f2;}
.wnw-ledger-col:nth-child(4) .wnw-ledger-title{color:#7fe0bb;}
.wnw-ledger-people{display:flex;flex-wrap:wrap;gap:4px;}
.wnw-ledger-people button{display:inline-flex;align-items:center;gap:4px;border:1px solid #24343d;border-radius:3px;background:#121b21;color:#d3dedc;font:500 10.5px inherit;padding:2px 6px;cursor:pointer;}
.wnw-ledger-people button:hover{border-color:#ff6b3d;color:#fff;}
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
    const [directoryMode, setDirectoryMode] = React.useState(false);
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
    function readDims() { const el = rootRef.current; const w = el?.clientWidth || 1280; const hh = el?.clientHeight || 800; return { width: Math.max(640, w), height: Math.max(480, hh) }; }
    function timelineViewport() { const d = readDims(); const domainW = Math.max(520, d.width - 324 - 24); return { width: domainW, height: Math.max(360, d.height - 130) }; }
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
        // Explicit legacy trial mode (--r101) carries a hash hint so the client
        // falls back to Atlas without issuing a probe request to a non-NextGen Host.
        if (typeof window !== 'undefined' && String(window.location.hash || '').includes('wnw-r101')) { setPhase('r101'); return; }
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
      const onGlobalKey = (event: any) => { const root = rootRef.current; if (!root) return; const ae = document.activeElement as HTMLElement | null; const tag = ae?.tagName; const editable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!ae?.isContentEditable; if (editable && !root.contains(ae)) return; try { keyRef.current?.(event); } catch { /* handler errors must not break the workspace */ } };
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
    const searchResults = view && searchOpen ? (directoryMode && !query.trim() ? view.search : searchWorkspace(view, query)) : [];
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
      const target = event.target as HTMLElement; const canvasEl = target && target.closest ? target.closest('.wnw-phase-canvas') : null; const el = canvasEl || timelineRef.current || surfaceRef.current; if (!el) return; const rect = el.getBoundingClientRect();
      const vp = timelineViewport(); const px = clamp(event.clientX - rect.left, 0, vp.width); const depthGesture = event.altKey;
      const zoomGesture = event.ctrlKey || event.metaKey; n.beginGesture(depthGesture ? '语义深度调整' : zoomGesture ? '时间精度调整' : '平移视图');
      try { clearTimeout(gestureRef.current.wheelTimer); gestureRef.current.wheelTimer = setTimeout(() => { try { navRef.current?.endGesture(); } catch { /* ignore */ } }, 220); } catch { /* ignore */ }
      if (depthGesture) { n.changeDepthBy(clamp(-event.deltaY * 0.0026, -1.2, 1.2)); }
      else if (zoomGesture) { const factor = timeZoomFactor(event.deltaY, 'wheel'); n.zoomTimeAt(px, factor, vp); }
      else { const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY; n.panByPixels(-delta, vp); }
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
      if (mod && key.toLowerCase() === 'k') { event.preventDefault(); setDirectoryMode(false); setSearchOpen(true); setQuery(''); return; } if (key === '/' && !mod) { event.preventDefault(); setDirectoryMode(false); setSearchOpen(true); setQuery(''); return; }
      if ((key === 'i' || key === 'I') && !mod) { event.preventDefault(); setDirectoryMode(true); setSearchOpen(true); setQuery(''); return; }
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
    const domainW = Math.max(520, dims.width - 324 - 24); const timelineVp = { width: domainW, height: Math.max(360, dims.height - 130) };
    const cam = s.camera;
    let crumb = '组合视图'; if (focusReq) crumb = `${focusReq.id} ${focusReq.title}`; if (level >= 2 && focusPhase) crumb = `${focusReq.id} / ${focusPhase.title}`; if (level >= 3 && focusTask) crumb = `${focusReq.id} / ${focusPhase?.title} / ${focusTask.title}`;
    const header = h('header', { className: 'wnw-top' },
      h('div', { className: 'wnw-brand' }, h('span', { className: 'wnw-mark' }, 'W'), h('span', { className: 'wnw-name' }, 'WorkNerve'), h('span', { className: 'wnw-product' }, '交付作业台 · PROGRAMME DESK')),
      h('div', { className: 'wnw-top-spacer' }),
      h('div', { className: 'wnw-snapshot', title: '正式 NextGen Host 授权快照；页面仅由真实 API 数据动态派生视图' }, h('span', { className: 'wnw-dot' + (busy ? ' busy' : '') }), h('strong', null, 'NextGen 合成组合源'), h('span', null, '· REV ' + v.sourceRevision), h('span', null, '· 快照 v' + v.version), h('span', null, '· 观察 ' + fmtClockSgt(v.observedAtMs) + ' SGT')),
      h('div', { className: 'wnw-actions' },
        h('button', { type: 'button', className: 'wnw-btn', id: 'wnw-search-btn', title: '搜索与定位全部真实业务对象 (Ctrl+K 或 /)', onClick: () => { setDirectoryMode(false); setSearchOpen(true); setQuery(''); } }, svgIcon(React, 'search'), '搜索对象、任务、证据… ', h('kbd', null, 'Ctrl K')),
        h('button', { type: 'button', className: 'wnw-btn', id: 'wnw-index-btn', title: '打开真实业务对象目录 (I)：与搜索等价的可访问入口', onClick: () => { setDirectoryMode(true); setSearchOpen(true); setQuery(''); } }, '目录'),
        h('button', { type: 'button', className: 'wnw-btn quiet', id: 'wnw-help-btn', title: '快捷键与真实数据说明 (?)', onClick: () => flash('操作：Ctrl+滚轮 时间精度锚定缩放 · 普通滚轮平移 · Alt+滚轮 语义深度 · 拖拽平移带惯性 · Backspace/Esc 精确返回 · Ctrl+K 搜索 · Home/0 返回组合。真实 NextGen API + SSE，无本地模拟事件。') }, '?')
      )
    );
    const subbar = h('div', { className: 'wnw-sub' },
      h('div', { className: 'wnw-crumb', style: { marginLeft: 0, fontSize: '12px' } },
        h('button', { type: 'button', onClick: () => navigate('portfolio'), title: '返回交付组合态势 (Home / 0)' }, '交付组合'),
        h('span', { className: 'sep' }, '/'),
        level === 0 ? h('span', { className: 'curr' }, '全局态势 · ' + v.requirements.length + ' 项需求')
          : level === 1 && focusReq ? h('button', { type: 'button', onClick: () => navigate('requirement', focusReq.id) }, focusReq.id + ' · ' + focusReq.title)
            : level === 2 && focusPhase ? h('button', { type: 'button', onClick: () => navigate('phase', focusPhase.id) }, `${focusReq?.id ?? ''} / ${focusPhase.title}`)
              : focusTask ? h('span', { className: 'curr' }, `${focusReq?.id ?? ''} / ${focusTask.id} · ${focusTask.title}`) : h('span', { className: 'curr' }, '记录核验')
      ),
      h('div', { className: 'wnw-submeta' }, h('span', null, h('b', null, v.stats.requirements ?? v.stats.needs ?? v.requirements.length), ' 需求'), h('span', null, h('b', null, v.stats.phases), ' 阶段'), h('span', null, h('b', null, v.stats.tasks), ' 任务'), h('span', null, h('b', null, v.stats.people), ' 人员'), h('span', null, h('b', null, v.stats.evidence), ' 证据'), h('span', null, h('b', null, v.stats.documents), ' 文档'), h('span', null, h('b', null, v.stats.agentActivities), ' Agent 活动'), h('span', { className: 'mono' }, h('b', null, v.stats.edges), ' 关系')),
      h('div', { className: 'wnw-top-spacer' }),
      h('div', { className: 'wnw-actions' },
        h('button', { type: 'button', className: 'wnw-btn primary', id: 'wnw-next-btn', disabled: busy, title: '调用正式 Host /control {action:"next"} 推进合成来源 revision；通过真实 SSE 原位更新，保持镜头与选中对象', onClick: () => { void control('next'); } }, busy ? '正在接收真实更新…' : '接收下一步真实更新'),
        h('button', { type: 'button', className: 'wnw-btn quiet', id: 'wnw-revoke-btn', title: '调用正式 /control revoke：立即清空受限内容并关闭真实观察流', onClick: () => { void control('revoke'); } }, '撤权')
      )
    );
    const rail = h('nav', { className: 'wnw-rail', 'aria-label': '语义深度与视图控制' },
      h('div', { className: 'rk' }, '深度', h('br', null), 'DEPTH'),
      h('div', { className: 'rdepth', role: 'tablist', 'aria-label': '业务层次' },
        ...[['00', '态势', 0], ['01', '需求', 1], ['02', '记录', 2]].map(([num, label, idx]: any) => {
          const active = idx === 0 ? level === 0 : idx === 1 ? level === 1 : level >= 2;
          return h('button', { type: 'button', key: num, role: 'tab', 'aria-selected': active, className: 'rbtn' + (active ? ' is-active' : ''), 'data-wn-level': idx, title: idx === 0 ? '00 组合态势 — 全部真实需求的交付时间面' : idx === 1 ? '01 需求作业 — 需求事实、改期历史、阶段与关系' : '02 记录核验 — 阶段任务 / 当前任务、证据、文档与 Agent 活动记录', onClick: () => { if (idx === 0) navigate('depth', 0); else if (idx === 1) navigate('depth', 1); else { if (level >= 2) { /* already inspecting records */ } else navigate('depth', 3); } } }, h('span', { className: 'num' }, num), h('span', null, label));
        })
      ),
      h('div', { className: 'rsep' }),
      h('button', { type: 'button', className: 'rtool', title: '放大时间精度（+）', 'aria-label': '放大时间精度', onClick: () => { const n = navRef.current; if (!n) return; const vp = timelineViewport(); n.beginGesture('时间精度调整'); n.zoomTimeAt(timelineVp.width / 2, 1.28, vp); n.endGesture(); setState(cloneState(n.state)); } }, '+'),
      h('button', { type: 'button', className: 'rtool', title: '缩小时间精度（−）', 'aria-label': '缩小时间精度', onClick: () => { const n = navRef.current; if (!n) return; const vp = timelineViewport(); n.beginGesture('时间精度调整'); n.zoomTimeAt(timelineVp.width / 2, 1 / 1.28, vp); n.endGesture(); setState(cloneState(n.state)); } }, '−'),
      h('button', { type: 'button', className: 'rtool', title: '适配时间范围 / 重置镜头（F / 0）', 'aria-label': '适配时间范围', onClick: () => { const n = navRef.current; if (!n) return; const vp = timelineViewport(); n.beginGesture('适配时间范围'); n.resetTimeView(vp); n.endGesture(); setState(cloneState(n.state)); } }, '⤢'),
      h('button', { type: 'button', className: 'rtool', title: '返回上一镜头与深度（Backspace / Alt+←）', 'aria-label': '返回上一镜头', onClick: () => navigate('back') }, '↶'),
      h('div', { className: 'wnw-top-spacer' }),
      h('button', { type: 'button', className: 'rtool', title: '快捷键与真实数据说明（?）', 'aria-label': '快捷键与真实数据说明', onClick: () => flash('操作：Ctrl+滚轮 时间精度锚定缩放 · 普通滚轮平移 · Alt+滚轮 语义深度 · 拖拽平移带惯性 · Backspace / Esc 返回 · Ctrl+K 或 / 搜索 · Home / F 组合态势。数据仅来自正式 NextGen API / SSE。') }, '?')
    );
    // ---------------- Depth 0: portfolio timeline map ----------------
    function renderPortfolio() {
      const surfaceH = Math.max(360, dims.height - 130); const axisH = 58; const rows = v.requirements.length; const rowH = clamp((surfaceH - axisH - 4) / Math.max(1, rows), 23, 34);
      const range = visibleTimeRange(cam, domainW); const now = Date.now(); const nowX = timeToX(now, cam, domainW);
      const stepMs = timeStepMs(cam.msPerPx); const ticks: any[] = []; const first = Math.ceil(range.startMs / stepMs) * stepMs; for (let t = first; t <= range.endMs; t += stepMs) { const x = timeToX(t, cam, domainW); if (x > 4 && x < domainW - 38) { ticks.push({ t, x, label: new Date(t + 8 * 3600000).toISOString().slice(5, 10).replace('-', '/') }); if (ticks.length > 70) break; } }
      const entries = v.requirements.map((req: any, idx: number) => {
        const starts = req.tasks.map((t: any) => t.displayStartMs).filter((x: any) => Number.isFinite(x)); const ends = req.tasks.map((t: any) => t.displayEndMs).filter((x: any) => Number.isFinite(x));
        const startMs = Math.min(req.originalMs, ...(starts.length ? starts : [req.originalMs])); const endMs = Math.max(req.dueMs, ...(ends.length ? ends : [req.dueMs]));
        const baseEndMs = req.dueMs > req.originalMs ? req.originalMs : req.dueMs; const slip = Date.parse(req.currentPlan) > Date.parse(req.originalPlan) ? Math.round((Date.parse(req.currentPlan) - Date.parse(req.originalPlan)) / DAY_MS) : 0;
        const x0 = timeToX(startMs, cam, domainW), xBase = timeToX(baseEndMs, cam, domainW), xDue = timeToX(req.dueMs, cam, domainW); const top = axisH + idx * rowH; const barH = 18; const y = top + Math.max(2, Math.round((rowH - barH) / 2));
        return { req, idx, top, y, barH, startMs, endMs, x0, xBase, xDue, baseW: Math.max(4, xBase - x0), slipW: Math.max(0, xDue - xBase), slip, sys: req.systemId.replace('SYS-', '') };
      });
      const gutterRows = entries.map((e: any) => h('div', { key: 'row-' + e.req.id, className: 'wnw-prog-row' + (hoverId === e.req.id ? ' is-hover' : ''), style: { top: e.top + 'px', height: rowH + 'px' }, 'data-wn-row': e.req.id, onMouseEnter: () => setHoverId(e.req.id), onMouseLeave: () => setHoverId((h: any) => h === e.req.id ? null : h), onClick: () => navigate('requirement', e.req.id), title: `${e.req.id} · ${e.req.title} · ${e.req.systemName} · ${e.req.lifecycleLabel}` },
        h('span', { className: 'idx' }, String(e.idx + 1).padStart(2, '0')), h('span', { className: 'pdot', style: { background: e.req.color } }), h('span', { className: 'pt' }, e.req.title), h('span', { className: 'psys' }, e.sys)
      ));
      const hovered = hoverId ? v.byId.requirement.get(hoverId) : null;
      return h('div', { className: 'wnw-surface', ref: surfaceRef, style: { position: 'absolute' }, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
        h('div', { className: 'wnw-gutter' }, h('div', { className: 'wnw-gutter-title' }, 'PROGRAMME · 交付组合 · ' + rows + ' 项需求'), h('div', { style: { position: 'absolute', inset: '0' } }, gutterRows)),
        h('div', { className: 'wnw-timeline' + (panning ? ' is-panning' : ''), ref: timelineRef, style: { width: domainW + 'px', pointerEvents: 'auto' } },
          h('svg', { width: domainW, height: surfaceH, viewBox: `0 0 ${domainW} ${surfaceH}`, 'aria-hidden': 'true' },
            ...ticks.map((tick: any) => h('line', { key: 'grid-' + tick.t, x1: tick.x, y1: axisH, x2: tick.x, y2: axisH + rows * rowH, stroke: '#16232a', strokeWidth: 1 })),
            ...ticks.map((tick: any) => h('line', { key: 'tk-' + tick.t, x1: tick.x, y1: 36, x2: tick.x, y2: 42, stroke: '#425760', strokeWidth: 1 })),
            ...entries.map((e: any) => h('line', { key: 'rowline-' + e.req.id, x1: 0, y1: e.top + rowH - 0.5, x2: domainW, y2: e.top + rowH - 0.5, stroke: '#162229', strokeWidth: 1 }))
          ),
          ...ticks.map((tick: any) => h('div', { key: 'lab-' + tick.t, className: 'wnw-axis-label', style: { left: tick.x + 'px' } }, tick.label)),
          nowX > -10 && nowX < domainW + 10 ? h(React.Fragment, null, h('div', { className: 'wnw-today', style: { left: nowX + 'px' } }), h('div', { className: 'wnw-today-tag', style: { left: nowX + 'px' } }, '现在 ' + fmtClockSgt(now) + ' SGT')) : null,
          ...entries.flatMap((e: any) => {
            const req = e.req; const parts: any[] = []; const selected = hoverId === req.id; const y = e.y + 15; // bar aligned within row: labels inside row (row top + (rowH-18)/2); use label at bar y+1
            // base planned span (earliest real schedule start → original due, or current due if no delay)
            if (e.xBase > -40 && e.x0 < domainW + 40) parts.push(h('div', { key: 'bar-' + req.id, className: 'wnw-bar' + (selected ? ' is-hover' : ''), role: 'button', tabIndex: 0, 'data-req-id': req.id, 'aria-label': `${req.id} ${req.title} · 原计划 ${req.originalPlan} · 当前计划 ${req.currentPlan} · ${req.lifecycleLabel}`, style: { left: e.x0 + 'px', top: e.y + 'px', width: e.baseW + 'px', height: '18px', borderColor: req.color + 'aa', background: selected ? req.color + '55' : req.color + '26', opacity: req.lifecycle === 'completed' ? 0.68 : 1 }, onPointerDown: (ev: any) => ev.stopPropagation(), onMouseEnter: () => setHoverId(req.id), onMouseLeave: () => setHoverId((h: any) => h === req.id ? null : h), onClick: (ev: any) => { ev.stopPropagation(); navigate('requirement', req.id); } }, h('span', { className: 'accent', style: { background: req.color } })));
            // orange hatched schedule extension for delayed current plan (original due → current due)
            if (e.slipW > 2 && e.slip > 0) { const slipVisible = e.xBase >= -4 && e.xBase + e.slipW <= domainW + 4; const slipLabel = !slipVisible ? '' : e.slipW >= 104 && req.changes.length ? `改期${req.changes.length}次 · +${e.slip}天` : e.slipW >= 44 ? `+${e.slip}天` : ''; parts.push(h('div', { key: 'slip-' + req.id, className: 'wnw-slip', 'data-wn-slip': req.id, style: { left: e.xBase + 'px', top: e.y + 'px', width: e.slipW + 'px', height: '18px', pointerEvents: 'none', fontSize: '9.5px' } }, slipLabel)); }
            const baseLabelW = Math.max(0, e.baseW - 14); let titleText = req.title; if (baseLabelW < 40) titleText = ''; else { const maxChars = Math.max(2, Math.floor((baseLabelW - 46) / 11.2)); titleText = titleText.length > maxChars ? titleText.slice(0, Math.max(1, maxChars - 1)) + '…' : titleText; }
            if (titleText && e.xBase > -8) { const lLeft = clamp(e.x0 + 7, 6, Math.max(6, domainW - 120)); const lWidth = Math.min(Math.max(0, e.baseW - 10), Math.max(30, domainW - lLeft - 8)); if (lWidth > 36) parts.push(h('div', { key: 'lbl-' + req.id, className: 'wnw-bar-label', style: { left: lLeft + 'px', top: (e.y + 1) + 'px', width: lWidth + 'px', pointerEvents: 'none' } }, h('span', { className: 'id' }, req.id), h('span', { className: 'ttl' }, titleText))); }
            return parts;
          }),
          hovered ? h('div', { style: { position: 'absolute', right: '10px', top: '7px', background: '#18262d', border: '1px solid #3e5560', color: '#e6eeea', fontSize: '11px', padding: '4px 9px', borderRadius: '4px', pointerEvents: 'none', zIndex: 6, whiteSpace: 'nowrap', maxWidth: '88%', overflow: 'hidden', textOverflow: 'ellipsis' } }, `${hovered.id} · ${hovered.title} · 原计划 ${hovered.originalPlan} · 当前计划 ${hovered.currentPlan} · 派生完成 ${hovered.derivedDoneTasks}/${hovered.derivedTotalTasks}` + (hovered.derivedOverdue ? ' · 已过当前计划（派生观察）' : '') + (hovered.changes.length ? ` · 已改期 ${hovered.changes.length} 次` : '')) : null
        )
      );
    }

    // ---------------- Depth 1: requirement focus ----------------
    function renderRequirement(req: any) {
      const axisH = 36; const showLedger = dims.height >= 820; const ledgerH = showLedger ? (dims.height >= 1000 ? 164 : 160) : 0;
      const gridH = Math.max(240, timelineVp.height - 68 - (showLedger ? ledgerH + 12 : 0)); const canvasH = Math.max(220, gridH - axisH); const range = visibleTimeRange(cam, timelineVp.width);
      const stepMs = timeStepMs(cam.msPerPx); const ticks = []; const first = Math.ceil(range.startMs / stepMs) * stepMs; for (let t = first; t <= range.endMs; t += stepMs) { const x = timeToX(t, cam, timelineVp.width); if (x > 3 && x < timelineVp.width - 40) ticks.push({ t, x, label: new Date(t + 8 * 3600000).toISOString().slice(5, 10).replace('-', '/') }); if (ticks.length > 40) break; }
      const phaseRows: any[] = req.phases.map((p: any) => { const x0 = timeToX(p.displayStartMs, cam, timelineVp.width); const x1 = timeToX(p.displayEndMs, cam, timelineVp.width); return { p, x: x0, w: Math.max(232, Math.min(310, x1 - x0 + 28)) }; });
      const rowGap = Math.max(96, Math.min(134, (canvasH - 16 - 96) / 3)); const lanes = [0, 1, 2, 3].map(i => ({ top: 8 + i * rowGap, h: rowGap - 14 }));
      const reqCue = `${req.id} · ${req.derivedDoneTasks}/${req.derivedTotalTasks} 任务已完成（派生计数） · 当前计划 ${req.currentPlan} · 下一节点 ${req.nextNode ? req.nextNode.title + (req.nextNode.plannedDate ? '（' + req.nextNode.plannedDate + '）' : '（日期 Unknown）') : '暂无记录'}` + (req.latestChange ? ` · 最近改期 ${req.latestChange.prior} → ${req.latestChange.next}` : '');
      const summary = h('div', { className: 'wnw-panel wnw-summary' },
        h('div', { className: 'wnw-kicker' }, '需求 · REQUIREMENT'), h('h2', null, req.title), h('div', { className: 'sub' }, req.id + ' · ' + req.systemName),
        (() => { const cur = req.currentPlan.slice(5).replace('-', '.'); const orig = req.originalPlan.slice(5).replace('-', '.'); const slipDays = Math.round((Date.parse(req.currentPlan) - Date.parse(req.originalPlan)) / DAY_MS); return h('div', { className: 'wnw-plan-hero', 'data-wn-plan-hero': req.id },
          h('div', null, h('div', { className: 'lab' }, '当前计划 · CURRENT PLAN'), h('div', { className: 'big' }, cur), h('div', { className: 'orig' }, '原计划 ' + orig + ' · ' + req.originalPlan + ' → ' + req.currentPlan)),
          h('div', { style: { textAlign: 'right', paddingBottom: '2px' } }, req.changes.length ? h('span', { className: 'wnw-chip warn', style: { fontSize: '11px', height: '24px' } }, '改期 ' + req.changes.length + ' 次' + (slipDays > 0 ? ' · +' + slipDays + ' 天' : slipDays < 0 ? ' · ' + slipDays + ' 天' : '')) : h('span', { className: 'wnw-chip neutral' }, '暂无改期记录'))
        ); })(),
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
        h('div', { style: { position: 'absolute', left: 0, right: 0, top: 0, height: axisH + 'px', borderBottom: '1px solid #1f2e36', background: '#0d1419', zIndex: 2 } }, h('div', { style: { position: 'absolute', left: '12px', top: '10px', font: '650 10.5px inherit', letterSpacing: '.08em', color: '#8ea1a7' } }, '阶段时间线 · 单击阶段进入任务'), h('div', { style: { position: 'absolute', right: '12px', top: '11px', font: '500 9.5px "Segoe UI","Microsoft YaHei UI",sans-serif', color: '#6f858c', whiteSpace: 'nowrap' } }, 'Ctrl+滚轮 时间精度 · 滚轮平移 · Alt+滚轮 语义深度 · 拖拽惯性 · Backspace/Esc 返回')),
        h('div', { className: 'wnw-phase-canvas' + (panning ? ' is-panning' : ''), onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
          h('svg', { width: timelineVp.width, height: Math.max(canvasH, 520), viewBox: `0 0 ${timelineVp.width} ${Math.max(canvasH, 520)}`, 'aria-hidden': 'true' }, ...ticks.map((tick: any) => h('line', { key: 'pg-' + tick.t, x1: tick.x, y1: 0, x2: tick.x, y2: '100%', stroke: '#17242b', strokeWidth: 1 })), ...lanes.map((l: any) => h('line', { key: 'pl-' + l.top, x1: 0, y1: l.top + l.h + 6, x2: timelineVp.width, y2: l.top + l.h + 6, stroke: '#142027', strokeWidth: 1 }))),
          ...ticks.slice(0, 24).map((tick: any, i: number) => h('div', { key: 'plab-' + tick.t, className: 'wnw-axis-label', style: { left: (tick.x + 2) + 'px', top: '11px', fontSize: '10px' } }, tick.label)),
          ...phaseRows.map((row: any, i: number) => { const top = 8 + (i % 4) * rowGap; return h('div', { key: row.p.id, className: 'wnw-phase-block' + (row.p.state === 'current' ? ' is-current' : ''), role: 'button', tabIndex: 0, 'data-wn-phase': row.p.id, title: '单击进入阶段 ' + row.p.title, style: { left: clamp(row.x, 8, timelineVp.width - row.w - 8) + 'px', top: top + 'px', width: row.w + 'px', minHeight: '92px', borderTop: '2px solid ' + row.p.color }, onClick: (event: any) => { event.stopPropagation(); navigate('phase', row.p.id); }, onKeyDown: (event: any) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate('phase', row.p.id); } } },
            h('div', { className: 'ord' }, 'PHASE ' + String(row.p.ordinal + 1).padStart(2, '0') + ' · ' + row.p.stateLabel),
            h('h3', null, row.p.title),
            h('div', { className: 'dates' }, '计划 ' + (row.p.plannedDate ?? 'Unknown') + (row.p.actualDate ? ' · 实际 ' + row.p.actualDate : ' · 实际未提供')),
            h('div', { className: 'foot' }, h('span', null, '任务 ' + row.p.derivedDoneTasks + '/' + row.p.derivedTotalTasks + '（派生）'), h('span', { style: { color: '#ff9a75', fontWeight: 600 } }, '进入 ›'))
          ); }),
        )
      );
      const evNodes = req.evidenceIds.map((id: string) => v.byId.evidence.get(id)).filter(Boolean); const docNodes = req.documentIds.map((id: string) => v.byId.document.get(id)).filter(Boolean); const ownerIds = [...new Set(req.tasks.flatMap((t: any) => t.ownerIds))]; const ownerNodes = ownerIds.map((id: any) => v.byId.person.get(id)).filter(Boolean); const sysNode = v.byId.system.get(req.systemId); const actNodes = req.activityIds.map((id: string) => v.byId.agentActivity.get(id)).filter(Boolean); const eventNodes = v.events.filter((e: any) => e.requirementId === req.id);
      const ledger = showLedger ? h('div', { className: 'wnw-ledger', 'data-wn-ledger': req.id, style: { height: ledgerH + 'px' } },
        h('div', { className: 'wnw-ledger-col' }, h('div', { className: 'wnw-ledger-title' }, h('span', null, '证据 · EVIDENCE'), h('span', null, evNodes.length ? evNodes.length + ' 条 · 点击核验字段' : '0 条')), h('div', { className: 'wnw-ledger-body' }, evNodes.length ? evNodes.map((ev: any) => h('button', { type: 'button', key: ev.id, className: 'wnw-ledger-item', 'data-wn-ledger-open': 'evidence:' + ev.id, onClick: () => setSelection({ type: 'evidence', id: ev.id }) }, h('span', { className: 'li1' }, ev.label), h('span', { className: 'li2' + (ev.provenance !== 'documented' ? ' warn' : '') }, `${ev.id} · ${ev.provenance === 'documented' ? '时间+来源齐备' : ev.provenance === 'partial' ? '部分字段缺失 · 不应视为已核实' : '来源字段缺失 · Unknown'}`))) : h('div', { className: 'wnw-muted' }, '暂无证据记录；不推断已满足或未满足。'))),
        h('div', { className: 'wnw-ledger-col' }, h('div', { className: 'wnw-ledger-title' }, h('span', null, '文档 · DOCUMENTS'), h('span', null, docNodes.length ? docNodes.length + ' 份' : '0 份')), h('div', { className: 'wnw-ledger-body' }, docNodes.length ? docNodes.map((d: any) => h('button', { type: 'button', key: d.id, className: 'wnw-ledger-item', 'data-wn-ledger-open': 'document:' + d.id, onClick: () => setSelection({ type: 'document', id: d.id }) }, h('span', { className: 'li1' }, d.title), h('span', { className: 'li2' }, `${d.id} · ${d.kind} · 版本 ${d.version}`))) : h('div', { className: 'wnw-muted' }, '暂无文档记录'))),
        h('div', { className: 'wnw-ledger-col' }, h('div', { className: 'wnw-ledger-title' }, h('span', null, '人员与系统'), h('span', null, ownerNodes.length + ' 人 · ' + (sysNode ? '1 系统' : '0 系统'))), h('div', { className: 'wnw-ledger-body' }, h('div', { className: 'wnw-ledger-people' }, ...ownerNodes.map((person: any) => h('button', { type: 'button', key: person.id, 'data-wn-ledger-open': 'person:' + person.id, title: `${person.name} · ${person.title}${person.team ? ' · ' + person.team : ''}`, onClick: () => setSelection({ type: 'person', id: person.id }) }, h('span', { style: { width: '5px', height: '5px', borderRadius: '50%', background: person.color, display: 'inline-block' } }), person.name))), sysNode ? h('button', { type: 'button', className: 'wnw-ledger-item', 'data-wn-ledger-open': 'system:' + sysNode.id, onClick: () => setSelection({ type: 'system', id: sysNode.id }) }, h('span', { className: 'li1' }, sysNode.name), h('span', { className: 'li2' }, `${sysNode.id} · 承接系统 · 点击查看系统字段卡`)) : null, h('div', { className: 'li2', style: { whiteSpace: 'normal', color: '#7f9298', paddingLeft: '4px' } }, '人员与系统为真实关系对象；点击查看正式字段卡。'))),
        h('div', { className: 'wnw-ledger-col' }, h('div', { className: 'wnw-ledger-title' }, h('span', null, '活动与事件'), h('span', null, `${actNodes.length} 活动 · ${eventNodes.length} 事件`)), h('div', { className: 'wnw-ledger-body' }, ...actNodes.slice(0, 3).map((a: any) => h('button', { type: 'button', key: a.id, className: 'wnw-ledger-item', 'data-wn-ledger-open': 'agentActivity:' + a.id, onClick: () => setSelection({ type: 'agentActivity', id: a.id }) }, h('span', { className: 'li1' }, `${a.agentName} · ${a.activity}`), h('span', { className: 'li2' }, `${a.id} · ${a.statusLabel} · ${fmtDateTime(a.at)}`))), ...eventNodes.slice(0, 2).map((e: any) => h('button', { type: 'button', key: e.id, className: 'wnw-ledger-item', 'data-wn-ledger-open': 'event:' + e.id, onClick: () => setSelection({ type: 'event', id: e.id }) }, h('span', { className: 'li1' }, e.label), h('span', { className: 'li2' }, `${e.id} · ${fmtDateTime(e.at)}`))), !actNodes.length && !eventNodes.length ? h('div', { className: 'wnw-muted' }, '暂无活动或事件记录') : null))
      ) : null;
      return h('div', { className: 'wnw-surface', ref: surfaceRef, style: { position: 'absolute' }, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
        h('div', { className: 'wnw-depth-panel' },
          h('div', { className: 'wnw-crumbrow' }, h('button', { type: 'button', className: 'wnw-back', onClick: () => navigate('portfolio') }, svgIcon(React, 'back'), '组合视图'), h('div', { className: 'wnw-object-head' }, h('span', { className: 'oid' }, req.id), h('h1', null, req.title)), h('div', { style: { flex: 1 } }), h('span', { className: 'wnw-muted' }, '需求层次 · 阶段时间线')),
          h('div', { className: 'wnw-req-grid', style: showLedger ? { flex: '1 1 0', minHeight: 0 } : undefined }, summary, phaseMap), ledger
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
        h('div', { style: { fontSize: '11px', color: '#7f9398', padding: '0 2px' } }, '单击任务进入任务与证据工作区；按 Backspace 精确返回上一相机位置。')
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
        acts.length ? h('div', { className: 'wnw-list' }, ...acts.map((a: any) => h('button', { type: 'button', key: a.id, className: 'wnw-evidence', 'data-wn-open': 'agentActivity:' + a.id, onClick: () => setSelection({ type: 'agentActivity', id: a.id }), title: 'Agent 活动不代表任务或需求完成' }, h('span', { className: 'lbl' }, a.agentName + ' · ' + a.activity), h('span', { className: 'meta' }, h('span', { className: 'wnw-tag ' + (a.status === 'completed' ? 'ok' : a.status === 'failed' ? 'missing' : 'partial') }, a.statusLabel), h('span', null, a.id), h('span', null, fmtDateTime(a.at))), h('span', { style: { fontSize: '11.5px', color: '#9fb0b3', lineHeight: '1.55' } }, a.summary)))) : h('div', { className: 'wnw-muted' }, '暂无 Agent 活动记录；Agent 完成不等于任务或需求完成。'),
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
      if (type === 'evidence') { kind = '证据 · EVIDENCE'; rows = [['对象 ID', obj.id], ['所属需求', obj.requirementId + ' · ' + obj.requirementTitle], ['关联任务', obj.taskId ?? 'Unknown'], ['节点 nodeId', obj.nodeId ?? 'Unknown'], ['观察时间 observedAt', fmtDateTime(obj.observedAt)], ['来源 source', obj.source ?? 'Unknown / 暂无记录'], ['版本 version', obj.version ?? 'Unknown'], ['来源字段', obj.provenance === 'documented' ? obj.provenanceLabel + '（仅字段齐备度，不代表业务已验证）' : obj.provenanceLabel + ' · 部分字段缺失 · 不应视为已核实（仅字段齐备度，不代表业务已验证）']]; sec = h('div', { className: 'isec' }, h('b', null, '正式边 ' + obj.edges.length + ' 条'), ' · 来自快照 v' + v.version + '；supports/about 等原始边保留在 edges 中。'); }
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
      if (items.length === 0) resultNodes.push(h('div', { key: 'empty', style: { padding: '20px 14px', color: '#9eb0b2', fontSize: '12px' } }, emptyText));
      for (const group of grouped) {
        resultNodes.push(h('div', { key: 'g-' + group.type, className: 'wnw-search-group' }, TYPE_LABEL[group.type] + ' · ' + group.items.length));
        (directoryMode && !query.trim() ? group.items : group.items.slice(0, 8)).forEach((it: any) => {
          const idx = Math.min(items.indexOf(it), items.length - 1);
          resultNodes.push(h('button', { type: 'button', key: it.type + ':' + it.id, className: 'wnw-search-item' + (idx === active ? ' is-active' : ''), 'data-wn-result': it.type + ':' + it.id, onMouseEnter: () => setSearchActive(idx), onClick: () => handleSearchSelect(it) },
            h('span', { className: 'wnw-badge' }, TYPE_LABEL[it.type].slice(0, 2)),
            h('span', { className: 'st' }, h('b', null, it.title), h('span', null, it.sub))
          ));
        });
      }
      return h('div', { className: 'wnw-overlay', onMouseDown: (e: any) => { if (e.target === e.currentTarget) setSearchOpen(false); } },
        h('div', { className: 'wnw-search', role: 'dialog', 'aria-modal': 'true', 'aria-label': '搜索真实工作对象' },
          h('div', { className: 'wnw-search-head' }, svgIcon(React, 'search', 16), h('input', { ref: searchInputRef, id: 'wnw-search-input', value: query, placeholder: directoryMode ? '可访问目录 · Tab 浏览全部真实对象；输入关键词筛选…' : '搜索需求、阶段、任务、证据、文档、人员、系统、事件、Agent… 可输入 Unknown / partial', 'aria-label': directoryMode ? '业务对象目录' : '搜索', autoComplete: 'off', spellCheck: false, onChange: (e: any) => setQuery(e.target.value), onKeyDown }), h('kbd', { style: { font: '500 10px Consolas,monospace', border: '1px solid #31434d', borderRadius: '3px', padding: '1px 5px', color: '#9aadb1', background: '#121c22' } }, 'Esc')),
          h('div', { className: 'wnw-search-results', id: 'wnw-search-results' }, ...resultNodes),
          h('div', { className: 'wnw-search-foot' }, h('span', null, h('kbd', null, '↑'), h('kbd', null, '↓'), ' 选择'), h('span', null, h('kbd', null, 'Enter'), ' 定位并打开'), h('span', null, h('kbd', null, 'Esc'), ' 关闭'), h('span', { style: { marginLeft: 'auto' } }, items.length + ' 条结果 / ' + v.search.length + ' 个真实对象'))
        )
      );
    }
    const surface = level >= 3 && focusTask ? renderTask(focusReq, focusPhase ?? v.byId.phase.get(focusTask.phaseId), focusTask) : level >= 2 && focusPhase ? renderPhase(focusReq, focusPhase) : level >= 1 && focusReq ? renderRequirement(focusReq) : renderPortfolio();
    const hoveredReq = hoverId ? v.byId.requirement.get(hoverId) : null;
    const footerMain = hoveredReq ? `已选 ${hoveredReq.id} · ${hoveredReq.title}` + (hoveredReq.changes.length ? ` · ${hoveredReq.changes.length} 次改期` : '') + ` · 当前计划 ${hoveredReq.currentPlan}` + (hoveredReq.nextNode ? ` · 下一节点 ${hoveredReq.nextNode.title}` : ' · 下一节点暂无记录')
      : focusTask ? `记录 ${focusTask.id} · ${focusTask.title} · ${focusTask.stateLabel} · 所属 ${focusReq?.id ?? ''} / ${focusPhase?.title ?? ''}`
        : focusPhase ? `阶段 ${focusPhase.id} · ${focusPhase.title} · ${focusPhase.stateLabel} · 任务 ${focusPhase.derivedDoneTasks}/${focusPhase.derivedTotalTasks} 已完成（派生）`
          : focusReq ? `${focusReq.id} · ${focusReq.title} · ${focusReq.derivedDoneTasks}/${focusReq.derivedTotalTasks} 任务已完成（派生计数） · 当前计划 ${focusReq.currentPlan} · 下一节点 ${focusReq.nextNode ? focusReq.nextNode.title : '暂无记录'}`
            : `交付组合 · ${v.requirements.length} 项真实需求 · ${v.stats.phases} 阶段 · ${v.stats.tasks} 任务 · 已完成 ${v.stats.tasksByState.done ?? 0} 条（客观状态计数）· 真实边 ${v.stats.edges}`;
    const visibleDays = ((timelineVp.width * cam.msPerPx) / DAY_MS).toFixed(1);
    const depthReadout = level === 0 ? '深度 00 · 态势' : level === 1 ? '深度 01 · 需求' : level === 2 ? '深度 02 · 记录 / 阶段任务' : '深度 02 · 记录 / 任务证据';
    const footer = h('footer', { className: 'wnw-footbar' }, h('span', { className: 'led' }), h('span', { className: 'fmain' }, footerMain), h('span', { className: 'fk' }, '拖拽平移 · 滚轮平移 · Ctrl+滚轮 时间精度 · Alt+滚轮 语义深度 · Backspace 返回'), h('span', null, h('span', { className: 'fk' }, '时间精度 '), h('b', null, visibleDays), ' 天'), h('span', { className: 'fk' }, 'SGT ' + fmtClockSgt(Date.now())), h('span', null, h('b', null, depthReadout)));
    return h('div', { className: 'wnw-root', ref: rootRef, tabIndex: 0, 'data-wn-app': '', 'data-wn-depth': cam.depth.toFixed(2), 'data-wn-level': level, 'data-wn-version': v.version, 'aria-label': 'WorkNerve 交付作业台：真实 NextGen 业务工作空间' },
      h('style', null, WS_CSS), header, subbar, rail, surface, footer,
      selectedObject ? renderInspector() : null,
      notice ? h('div', { className: 'wnw-toast', role: 'status' }, notice) : null,
      renderSearch()
    );
  };
}
