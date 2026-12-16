// @ts-nocheck
// WorkNerve Current — bright, editorial-map workspace built directly on the
// formal NextGen API/SSE and real data view model. This is a ground-up frontend
// replacement: a shared time atlas with rich requirement identities, continuous
// pointer-targeted semantic zoom (focus + context in the same surface), real
// phase/task journey, real dependency curves and source-aware evidence lens.
import { buildWorkspace, searchWorkspace, fmtDate, fmtDateTime, fmtClockSgt, PROVENANCE_LABEL, COVERAGE_LABEL, STATE_LABEL, PHASE_STATE_LABEL, LIFECYCLE_LABEL, AGENT_STATUS_LABEL, DAY_MS, HOUR_MS, dateToMs, msToDate } from './data.ts';

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const PALETTE = ['#3454e8', '#0b9a90', '#e08932', '#7852d6', '#d9527d', '#3485cf'];
const CSS = `
.cur-root{position:absolute;inset:0;overflow:hidden;display:flex;flex-direction:column;color:#17223b;font-family:"Segoe UI Variable","Segoe UI","Microsoft YaHei UI","Microsoft YaHei","Noto Sans SC",sans-serif;font-size:13px;line-height:1.45;-webkit-font-smoothing:antialiased;outline:none;user-select:none;background:radial-gradient(1100px 520px at 8% -10%,rgba(84,104,255,.16),transparent 62%),radial-gradient(900px 480px at 94% 0%,rgba(255,151,126,.17),transparent 60%),radial-gradient(900px 500px at 55% 110%,rgba(40,181,170,.10),transparent 62%),linear-gradient(180deg,#faf8f3 0%,#f4f2ec 55%,#f1efe9 100%);}
.cur-root *{box-sizing:border-box;}
.cur-top{flex:none;height:54px;display:flex;align-items:center;gap:14px;padding:0 28px;background:rgba(252,251,248,.82);backdrop-filter:blur(16px);border-bottom:1px solid rgba(218,214,204,.72);z-index:30;}
.cur-brand{display:flex;align-items:center;gap:10px;flex:none;}
.cur-mark{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#3454e8,#6e50dc);color:#fff;display:grid;place-items:center;font:800 16px Georgia,serif;box-shadow:0 6px 16px rgba(61,77,210,.28);}
.cur-name{font:730 18px/1 "Segoe UI Variable","Segoe UI","Microsoft YaHei UI",sans-serif;letter-spacing:-.02em;color:#141e36;}
.cur-prod{font:650 10px/1 "Segoe UI",sans-serif;letter-spacing:.12em;color:#5362b9;text-transform:uppercase;background:rgba(70,88,220,.09);padding:5px 8px;border-radius:6px;margin-left:2px;}
.cur-spacer{flex:1;}
.cur-source{display:flex;align-items:center;gap:7px;height:30px;padding:0 11px;border-radius:999px;background:rgba(255,255,255,.72);border:1px solid #dfdcd3;font:500 11px/1 "Segoe UI",sans-serif;color:#536078;white-space:nowrap;box-shadow:0 1px 2px rgba(30,40,62,.04);}
.cur-source i{width:7px;height:7px;border-radius:50%;background:#17a47b;box-shadow:0 0 0 3px rgba(23,164,123,.12);display:block;}
.cur-source i.busy{background:#e59a2f;box-shadow:0 0 0 3px rgba(229,154,47,.15);}
.cur-source b{color:#1d2c46;font-weight:650;}
.cur-btn{display:inline-flex;align-items:center;gap:6px;height:31px;padding:0 12px;border-radius:8px;border:1px solid #dcd9d0;background:rgba(255,255,255,.78);color:#273550;font:600 11.5px inherit;cursor:pointer;white-space:nowrap;box-shadow:0 1px 2px rgba(25,35,55,.04);}
.cur-btn:hover{background:#fff;border-color:#bfc6dc;color:#13203c;}
.cur-btn:focus-visible{outline:2px solid #3454e8;outline-offset:2px;}
.cur-btn.primary{background:linear-gradient(135deg,#3454e8,#5b55dd);border-color:#3c52dc;color:#fff;box-shadow:0 5px 15px rgba(58,78,220,.24);}
.cur-btn.primary:hover{filter:brightness(1.05);}
.cur-btn.ghost{border-color:transparent;background:transparent;color:#6b7488;box-shadow:none;}
.cur-btn.ghost:hover{background:rgba(70,85,125,.07);}
.cur-btn kbd{font:500 9.5px "Segoe UI",sans-serif;border:1px solid #dad7ce;border-radius:4px;padding:1px 5px;color:#7d8799;background:#f7f6f2;}
.cur-btn.primary kbd{color:#e0e5ff;border-color:rgba(255,255,255,.35);background:rgba(255,255,255,.12);}
.cur-hero{flex:none;display:flex;align-items:flex-end;justify-content:space-between;gap:20px;padding:11px 32px 6px;}
.cur-kicker{font:700 9.5px/1 "Segoe UI",sans-serif;letter-spacing:.15em;color:#4656c4;text-transform:uppercase;margin-bottom:4px;display:flex;align-items:center;gap:7px;}
.cur-kicker:before{content:"";width:16px;height:2px;border-radius:2px;background:linear-gradient(90deg,#3454e8,#d9527d);display:block;}
.cur-hero h1{margin:0;font:760 29px/1.14 "Segoe UI Variable","Segoe UI","Microsoft YaHei UI",sans-serif;letter-spacing:-.025em;color:#15203a;}
.cur-hero h1 em{font-style:normal;background:linear-gradient(100deg,#3454e8,#7a50da 55%,#d9527d);-webkit-background-clip:text;background-clip:text;color:transparent;}
.cur-lead{margin:5px 0 0;font-size:12px;line-height:1.5;color:#637086;max-width:880px;}
.cur-lead b{font-weight:650;color:#233252;}
.cur-lead .warm{color:#d2523e;}
.cur-lead .cool{color:#2a50d8;}
.cur-date{flex:none;text-align:right;padding-bottom:2px;}
.cur-date .big{font:700 27px/1 Georgia,"Times New Roman",serif;color:#1c2a46;letter-spacing:-.02em;}
.cur-date .big small{font:600 12px "Segoe UI","Microsoft YaHei UI",sans-serif;color:#7a8498;margin-left:6px;letter-spacing:0;}
.cur-date .sub{margin-top:5px;font:500 10.5px "Segoe UI",sans-serif;color:#7a8597;display:flex;align-items:center;gap:6px;justify-content:flex-end;}
.cur-date .sub i{width:6px;height:6px;border-radius:50%;background:#3454e8;display:block;}
.cur-insights{flex:none;display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:0 32px 9px;}
.cur-stat{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.68);border:1px solid #e0ddd4;color:#4c5a72;font:550 11px inherit;white-space:nowrap;box-shadow:0 1px 2px rgba(30,40,60,.03);}
.cur-stat b{font-weight:700;color:#17233e;font-variant-numeric:tabular-nums;}
.cur-stat i{width:7px;height:7px;border-radius:50%;display:block;}
.cur-stat.warm{color:#b0493a;background:rgba(255,244,240,.85);border-color:#f3d2c8;}
.cur-stat.warm b{color:#c44733;}
.cur-stat.cool{color:#304fc0;background:rgba(243,246,255,.85);border-color:#d6dbf6;}
.cur-stat.cool b{color:#2743bd;}
.cur-stat.quiet{color:#667187;}
.cur-hint{margin-left:auto;font:500 10.5px inherit;color:#7e889a;display:flex;align-items:center;gap:7px;white-space:nowrap;}
.cur-hint kbd{font:600 9.5px "Segoe UI",sans-serif;border:1px solid #d9d6cd;background:#fff;border-radius:4px;padding:1px 5px;color:#5c6780;}
.cur-board{flex:1;min-height:0;display:flex;flex-direction:column;padding:0 28px;}
.cur-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:#cfd4e2 transparent;background:rgba(255,255,255,.44);border:1px solid rgba(219,216,207,.86);border-radius:18px;box-shadow:0 18px 50px rgba(47,56,98,.07),0 2px 6px rgba(47,56,98,.03);}
.cur-axisrow{position:sticky;top:0;z-index:12;display:grid;grid-template-columns:400px minmax(0,1fr);height:46px;background:rgba(253,252,249,.93);backdrop-filter:blur(14px);border-bottom:1px solid rgba(222,219,211,.85);border-radius:18px 18px 0 0;}
.cur-axis-left{display:flex;align-items:center;gap:8px;padding:0 14px 0 20px;font:650 11px inherit;color:#3f4d67;letter-spacing:.02em;white-space:nowrap;overflow:hidden;}
.cur-axis-left span{font-weight:500;color:#939bab;font-size:10.5px;}
.cur-axis-track{position:relative;overflow:hidden;}
.cur-axis-tick{position:absolute;top:9px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:2px;font:600 10px "Segoe UI",sans-serif;color:#66738a;white-space:nowrap;pointer-events:none;}
.cur-axis-tick i{width:1px;height:5px;background:#c8cdd9;display:block;}
.cur-axis-tick.month{color:#1f2d49;font-weight:700;font-size:10.5px;}
.cur-axis-now{position:absolute;top:5px;transform:translateX(-50%);background:#ef5b47;color:#fff;font:700 9.5px "Segoe UI",sans-serif;letter-spacing:.02em;padding:3px 7px;border-radius:999px;white-space:nowrap;z-index:2;box-shadow:0 3px 10px rgba(239,91,71,.26);}
.cur-axis-now:after{content:"";position:absolute;left:50%;top:100%;width:1px;height:14px;background:#ef5b47;opacity:.65;}
.req-row{position:relative;display:grid;grid-template-columns:400px minmax(0,1fr);border-bottom:1px solid rgba(226,223,215,.72);background:transparent;transition:background .22s ease,box-shadow .22s ease;min-height:56px;}
.req-row:hover{background:rgba(255,255,255,.72);}
.req-row.is-focused .req-idcol{padding-top:10px;padding-bottom:10px;}\n.req-row.is-focused{background:rgba(255,255,255,.94);box-shadow:inset 3px 0 0 #3454e8,0 14px 38px rgba(50,62,112,.11);z-index:3;}
.req-row[data-tier="lead"]{min-height:94px;}
.req-row[data-tier="rich"]{min-height:86px;}
.req-row[data-tier="mid"]{min-height:74px;}
.req-row[data-tier="done"]{min-height:56px;opacity:.82;}
.req-idcol{position:relative;padding:9px 12px 9px 20px;display:flex;flex-direction:column;gap:4px;justify-content:center;min-width:0;}
.req-idcol:before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:3px;border-radius:0 3px 3px 0;background:var(--rc,#3454e8);opacity:.9;}
.req-row[data-tier="done"] .req-idcol:before{opacity:.35;}
.req-headline{display:flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap;row-gap:3px;}
.req-id{font:650 9.5px "Cascadia Mono",Consolas,monospace;color:#6a7690;background:#eef1f8;border-radius:5px;padding:2px 6px;flex:none;letter-spacing:.01em;}
.req-title{font:680 15.5px/1.3 inherit;color:#17233c;min-width:0;letter-spacing:-.01em;flex:1 1 140px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.req-row[data-tier="lead"] .req-title{font-size:17px;font-weight:720;}
.req-row[data-tier="mid"] .req-title{font-size:14.5px;font-weight:640;white-space:nowrap;display:block;overflow:hidden;text-overflow:ellipsis;}
.req-row[data-tier="done"] .req-title{font-size:13px;color:#5c6980;font-weight:600;white-space:nowrap;display:block;overflow:hidden;text-overflow:ellipsis;}
.req-badges{display:flex;align-items:center;gap:4px;flex-wrap:wrap;flex:0 1 auto;}
.badge{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 7px;border-radius:999px;font:650 10px inherit;white-space:nowrap;border:1px solid transparent;}
.badge.drift{background:#fff0ea;color:#d45138;border-color:#f8d1c4;}
.badge.overdue{background:#fff2ed;color:#cf4d35;border-color:#f4cabb;}
.badge.blocked{background:#fff1ed;color:#cd4a36;border-color:#f3c9bc;}
.badge.phase{background:#eef2ff;color:#2d4bd1;border-color:#d8defa;}
.badge.next{background:#eef8f5;color:#0b7f74;border-color:#c9e9e2;}
.badge.done{background:#f0f2f6;color:#64718a;border-color:#e0e4ec;}
.badge.unknown{background:#fff7e8;color:#9c6a1d;border-color:#f2dfbc;}
.badge.history{background:#f1f2f6;color:#6a7488;border-color:#e2e4ea;}
.req-meta{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font:500 11.5px inherit;color:#68748a;min-width:0;}
.req-meta .phase-now{color:#243655;font-weight:600;}
.req-meta .sep{width:3px;height:3px;border-radius:50%;background:#bcc3d0;flex:none;}
.req-meta .next-node{color:#0c837b;font-weight:600;}.req-meta .meta-block{color:#cf4d35;font-weight:650;}.req-meta .meta-warn{color:#996819;font-weight:650;}
.req-meta .muted{color:#8a94a6;}
.req-extra{display:flex;align-items:center;gap:7px;flex-wrap:nowrap;overflow:hidden;min-width:0;font:500 11px inherit;color:#647086;}
.avatars{display:flex;align-items:center;gap:-4px;}
.avatar{width:19px;height:19px;border-radius:50%;display:grid;place-items:center;color:#fff;font:700 9px inherit;margin-left:2px;border:1.5px solid #fff;box-shadow:0 1px 2px rgba(20,30,50,.12);flex:none;}
.avatar:first-child{margin-left:0;}
.owner-names{max-width:122px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#5b6880;}
.counts{display:inline-flex;align-items:center;gap:4px;color:#66738a;white-space:nowrap;flex:none;}
.counts i{width:6px;height:6px;border-radius:50%;display:block;}
.rel-chip{border:1px solid #dce2f5;background:#f5f7ff;color:#4053ae;border-radius:999px;padding:1px 7px;font:600 10px inherit;cursor:pointer;white-space:nowrap;flex:none;}
.rel-chip:hover{background:#e8edff;border-color:#b9c5f3;color:#263dc1;}
.rel-more{color:#7d88a0;font-size:10px;white-space:nowrap;flex:none;}
.req-focus-btn{position:absolute;right:8px;top:7px;border:0;background:rgba(52,84,232,.09);color:#304bc7;border-radius:999px;padding:3px 9px;font:650 10px inherit;cursor:pointer;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .15s ease;z-index:4;box-shadow:0 2px 8px rgba(40,60,160,.10);}\n.req-row:hover .req-focus-btn,.req-row:focus-within .req-focus-btn,.req-row.is-focused .req-focus-btn,.req-focus-btn:focus-visible{opacity:1;pointer-events:auto;}
.req-focus-btn:hover{background:#3454e8;color:#fff;}
.req-timeline{position:relative;min-height:inherit;overflow:hidden;cursor:grab;}
.req-timeline:active{cursor:grabbing;}
.req-row.is-focused .req-timeline{cursor:default;}
.tl-grid{position:absolute;top:0;bottom:0;width:1px;background:rgba(223,227,237,.55);pointer-events:none;}
.tl-nowline{position:absolute;top:0;bottom:0;width:1px;background:rgba(239,91,71,.36);pointer-events:none;z-index:1;}
.tl-base{position:absolute;left:0;right:0;top:50%;height:1px;background:linear-gradient(90deg,rgba(198,205,222,.1),rgba(198,205,222,.85) 10%,rgba(198,205,222,.85) 90%,rgba(198,205,222,.1));pointer-events:none;}
.tl-driftband{position:absolute;top:50%;height:18px;transform:translateY(-50%);border-radius:9px;background:linear-gradient(90deg,rgba(239,91,71,.06),rgba(247,120,79,.19));border:1px dashed rgba(231,105,76,.45);pointer-events:none;}
.tl-node{position:absolute;top:50%;transform:translate(-50%,-50%);border:0;padding:0;background:transparent;cursor:pointer;display:grid;place-items:center;z-index:3;}
.tl-node .dot{display:grid;place-items:center;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 3px rgba(25,35,60,.16);transition:transform .18s ease;}
.tl-node:hover .dot{transform:scale(1.28);}
.tl-node.done .dot{background:var(--nc,#3454e8);}\n.tl-node.done .dot:after{content:"✓";color:#fff;font:800 7px "Segoe UI",sans-serif;line-height:1;}
.tl-node.current .dot{background:#fff;border:3px solid var(--nc,#3454e8);box-shadow:0 0 0 4px color-mix(in srgb,var(--nc,#3454e8) 16%,transparent),0 2px 6px rgba(25,35,60,.16);}
.tl-node.current .dot:after{content:"";width:5px;height:5px;border-radius:50%;background:var(--nc,#3454e8);}
.tl-node.future .dot{background:#fff;border:1.8px solid #b8c1d6;}
.tl-node.next .dot{border-color:var(--nc,#3454e8);border-width:2.4px;}
.tl-node.unknown .dot{background:#fff8ec;border:1.6px dashed #d6a24f;}
.tl-label{position:absolute;transform:translateX(-50%);font:600 10px inherit;color:#738099;white-space:nowrap;pointer-events:none;z-index:2;max-width:105px;overflow:hidden;text-overflow:ellipsis;line-height:1.25;}
.tl-label.above{bottom:calc(50% + 12px);}
.tl-label.below{top:calc(50% + 11px);}
.tl-label.current{color:#1d2f56;font-weight:700;background:rgba(255,255,255,.88);border:1px solid #dfe5f5;padding:1px 6px;border-radius:6px;box-shadow:0 1px 2px rgba(30,40,70,.06);}
.req-row.is-focused .req-timeline{min-height:106px;}
.req-row.is-focused .tl-label{max-width:172px;font-size:10.5px;}\n.req-row.is-focused .req-idcol{gap:4px;}
.tl-label.done{color:#586780;}
.tl-label.next{color:#0b8077;}
.tl-due{position:absolute;top:50%;transform:translate(-50%,-50%);width:2px;height:24px;border-radius:2px;background:#ef5b47;pointer-events:none;z-index:2;opacity:.85;}
.tl-due.orig{background:transparent;border-left:1.5px dashed #98a2b8;height:18px;opacity:.8;}
.tl-due-label{position:absolute;top:24%;transform:translateX(6px);font:650 9.5px inherit;color:#ce523c;white-space:nowrap;pointer-events:none;}
.tl-event{position:absolute;width:7px;height:7px;transform:translate(-50%,-50%) rotate(45deg);border-radius:1.5px;background:#f3a63a;box-shadow:0 0 0 1.5px #fff;z-index:4;pointer-events:auto;}
.tl-evidence{position:absolute;width:6px;height:6px;transform:translate(-50%,-50%);border-radius:50%;background:#7860de;box-shadow:0 0 0 1.5px #fff;z-index:4;}
.tl-doc{position:absolute;width:6px;height:7px;transform:translate(-50%,-50%);border-radius:1.5px;background:#2d9b91;box-shadow:0 0 0 1.5px #fff;z-index:4;}
.cur-row-chev{margin-left:auto;flex:none;border:0;background:transparent;color:#8390a8;font:700 12px inherit;cursor:pointer;padding:2px 4px;border-radius:5px;}
.cur-row-chev:hover{background:#eef1fb;color:#3454e8;}
.focus-wrap{grid-column:1/-1;overflow:hidden;background:linear-gradient(180deg,rgba(255,255,255,.96),rgba(250,251,255,.96));border-top:1px dashed #dde2f0;}
.focus-inner{padding:14px 20px 20px 20px;display:flex;flex-direction:column;gap:14px;}
.focus-top{display:grid;grid-template-columns:280px minmax(0,1fr);gap:18px;align-items:start;}
.focus-facts{display:flex;flex-direction:column;gap:9px;padding:14px 15px;border-radius:14px;background:linear-gradient(155deg,#f6f8ff,#fbf7ff 65%,#fff9f4);border:1px solid #e1e5f5;box-shadow:0 4px 16px rgba(53,65,128,.06);}
.focus-facts .fk{font:700 9.5px inherit;letter-spacing:.1em;color:#5063c8;text-transform:uppercase;}
.focus-bigdate{display:flex;align-items:flex-end;gap:10px;}
.focus-bigdate .d{font:700 39px/1 Georgia,"Times New Roman",serif;color:#213bcf;letter-spacing:-.03em;}
.focus-bigdate .drift{margin-bottom:3px;}
.focus-cue{margin:0;font-size:12px;line-height:1.62;color:#475671;}
.focus-cue b{font-weight:680;color:#1d2c4c;}
.fact-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px 10px;}
.fact .k{font:650 9px inherit;letter-spacing:.06em;color:#7c879c;text-transform:uppercase;}
.fact .v{font:600 11.5px/1.45 inherit;color:#213150;overflow-wrap:anywhere;}
.fact.wide{grid-column:1/-1;}
.fact .v.unknown{color:#a36b1f;}
.focus-links{display:flex;flex-direction:column;gap:5px;}
.focus-links .lk{font:700 9.5px inherit;letter-spacing:.09em;color:#7b8598;text-transform:uppercase;}
.history-list{display:flex;flex-direction:column;gap:3px;}
.history-item{display:flex;align-items:flex-start;gap:7px;font-size:10.5px;line-height:1.45;color:#586780;}
.history-item i{width:6px;height:6px;border-radius:50%;background:#ef6a52;margin-top:4px;flex:none;}
.history-item b{color:#263a5e;font-weight:650;}
.focus-journey{min-width:0;display:flex;flex-direction:column;gap:8px;}
.focus-sec-head{display:flex;align-items:center;justify-content:space-between;gap:10px;}
.focus-sec-head .t{font:700 11px inherit;letter-spacing:.03em;color:#253654;display:flex;align-items:center;gap:7px;}
.focus-sec-head .t:before{content:"";width:16px;height:2px;border-radius:2px;background:linear-gradient(90deg,#3454e8,#0b9a90);display:block;}
.focus-sec-head .s{font-size:10px;color:#8a94a8;}
.phase-cols{display:grid;grid-template-columns:repeat(var(--n,4),minmax(0,1fr));gap:9px;}
.phase-col{border-radius:12px;background:rgba(255,255,255,.86);border:1px solid #e2e6f0;padding:8px 8px 9px;display:flex;flex-direction:column;gap:6px;min-width:0;box-shadow:0 2px 8px rgba(40,50,90,.04);}
.phase-col.is-current{border-color:#b8c4fa;background:linear-gradient(180deg,#f7f8ff,#fff);box-shadow:0 4px 15px rgba(60,80,210,.08);}
.phase-col.is-done{background:rgba(248,250,252,.8);}
.phase-col .phead{display:flex;align-items:center;justify-content:space-between;gap:5px;}
.phase-col .pnum{font:700 9px inherit;color:#7d88a0;letter-spacing:.03em;}
.phase-col .pstate{font:650 9px inherit;padding:1px 6px;border-radius:999px;background:#eef1f7;color:#63708a;white-space:nowrap;}
.phase-col.is-current .pstate{background:#e9edff;color:#2e4bce;}
.phase-col.is-done .pstate{background:#eef6f3;color:#1d8575;}
.phase-col h4{margin:0;font:680 12.5px/1.3 inherit;color:#1b2c49;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.phase-col .pdates{font:500 9.5px "Segoe UI",sans-serif;color:#8490a4;white-space:nowrap;}
.task-node{display:flex;flex-direction:column;gap:3px;text-align:left;border:1px solid #e0e5f0;background:#fff;border-radius:9px;padding:6px 7px;cursor:pointer;font:inherit;color:#273958;width:100%;transition:border-color .15s ease,box-shadow .15s ease,transform .15s ease;}
.task-node:hover{border-color:#a6b6f2;box-shadow:0 3px 10px rgba(50,70,160,.09);transform:translateY(-1px);}
.task-node.is-selected{border-color:#3454e8;background:#f5f7ff;box-shadow:0 0 0 1px rgba(52,84,232,.25),0 4px 12px rgba(52,84,232,.12);}
.task-node .tt{display:flex;align-items:flex-start;gap:5px;font:600 10.5px/1.4 inherit;color:#243653;}
.task-node .tt i{width:7px;height:7px;border-radius:50%;margin-top:3px;flex:none;background:#b9c2d4;}
.task-node.st-done .tt i{background:#12a180;}
.task-node.st-active .tt i{background:#3454e8;box-shadow:0 0 0 2.5px rgba(52,84,232,.16);}
.task-node.st-blocked .tt i{background:#ef5b47;box-shadow:0 0 0 2.5px rgba(239,91,71,.15);}
.task-node.st-ready .tt i{background:#e59e35;}
.task-node.st-unknown .tt i{background:#fff;border:1.5px dashed #c99848;}
.task-node .tm{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font:500 9px inherit;color:#7c879a;}
.task-avatar{width:15px;height:15px;border-radius:50%;display:grid;place-items:center;color:#fff;font:700 8px inherit;flex:none;}
.task-mini{display:inline-flex;align-items:center;gap:2px;background:#f3f5fa;border-radius:4px;padding:0 4px;height:15px;font:600 8.5px inherit;color:#6a778e;}
.task-node .dep{font:500 8.8px inherit;color:#c05a47;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.focus-bottom{display:grid;grid-template-columns:1.1fr 1.05fr 1fr;gap:12px;align-items:stretch;}
.lens{border:1px solid #e2e5ee;border-radius:13px;background:rgba(255,255,255,.82);padding:10px 11px 11px;display:flex;flex-direction:column;gap:6px;min-width:0;min-height:148px;box-shadow:0 2px 9px rgba(40,50,90,.035);}
.lens-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font:700 10.5px inherit;color:#2b3d5e;letter-spacing:.02em;}
.lens-head span{font-weight:500;color:#8893a6;font-size:9.5px;letter-spacing:0;}
.dep-svg{width:100%;height:auto;flex:1;min-height:118px;overflow:visible;}
.dep-edge{fill:none;stroke:#c0c8da;stroke-width:1.4;}
.dep-edge.hot{stroke:#ef7a62;stroke-width:1.6;}
.dep-nlabel{font:600 8.5px "Segoe UI",sans-serif;fill:#7c879b;pointer-events:none;}
.dep-node{cursor:pointer;}
.dep-node text{font:600 9px "Segoe UI","Microsoft YaHei UI",sans-serif;fill:#26395a;pointer-events:none;}
.dep-node:hover rect{filter:brightness(.98);}
.lean-list{display:flex;flex-direction:column;gap:5px;overflow:auto;scrollbar-width:thin;max-height:165px;}
.lean-item{display:flex;flex-direction:column;gap:1px;text-align:left;border:1px solid #e5e6ef;border-radius:8px;background:#fff;padding:5px 7px;cursor:pointer;font:inherit;color:#273959;width:100%;}
.lean-item:hover{border-color:#b5c0ee;background:#fafbff;}
.lean-item .l1{font:600 10.5px/1.4 inherit;color:#223553;display:flex;align-items:center;gap:5px;}
.lean-item .l1 .tag{font:650 8.5px inherit;padding:1px 5px;border-radius:4px;background:#eef1f8;color:#63728c;white-space:nowrap;flex:none;}
.lean-item .l1 .tag.warn{background:#fff2e7;color:#aa621d;}
.lean-item .l1 .tag.miss{background:#fff0ea;color:#c14f38;}
.lean-item .l1 .tag.ok{background:#edf8f4;color:#16806d;}
.lean-item .l2{font:500 9.5px inherit;color:#7d899e;line-height:1.4;}
.empty-note{font-size:10.5px;color:#8a94a7;line-height:1.5;padding:6px 2px;}
.task-tray{border-radius:13px;background:linear-gradient(140deg,#f4f7ff,#fbf8ff 70%,#fff8f3);border:1px solid #dce1f5;padding:12px 14px;display:flex;flex-direction:column;gap:10px;animation:curTray .22s ease;}
@keyframes curTray{from{opacity:0;transform:translateY(-4px);}to{opacity:1;transform:none;}}
.tray-head{display:flex;align-items:center;gap:9px;flex-wrap:wrap;}
.tray-head h3{margin:0;font:700 14px/1.3 inherit;color:#18294b;letter-spacing:-.01em;}
.tray-head .tid{font:650 9.5px "Cascadia Mono",Consolas,monospace;color:#596786;background:#fff;border:1px solid #dfe3f0;border-radius:5px;padding:2px 6px;}
.tray-grid{display:grid;grid-template-columns:1.05fr 1fr 1fr;gap:12px;}
.tray-col{display:flex;flex-direction:column;gap:5px;min-width:0;}
.tray-col .tk{font:700 9px inherit;letter-spacing:.09em;color:#6b78a0;text-transform:uppercase;}
.kvline{font-size:10.5px;line-height:1.55;color:#465775;}
.kvline b{font-weight:650;color:#223454;}
.kvline .unk{color:#a26920;}
.tray-chip{display:inline-flex;align-items:center;gap:4px;border:1px solid #e0e4f0;background:#fff;border-radius:7px;padding:4px 7px;font:550 10px inherit;color:#2d4164;cursor:pointer;text-align:left;width:100%;}
.tray-chip:hover{border-color:#aebcef;background:#fafbff;}
.tray-chip small{color:#8390a6;font-weight:500;}
.cur-inspector{position:absolute;right:24px;top:70px;width:360px;max-height:calc(100% - 116px);overflow:auto;border-radius:16px;background:rgba(255,253,249,.97);backdrop-filter:blur(18px);border:1px solid rgba(207,211,226,.9);box-shadow:0 24px 60px rgba(29,39,85,.22);z-index:50;padding:15px 17px 16px;user-select:text;scrollbar-width:thin;}
.ins-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;}
.ins-kind{font:700 9.5px inherit;letter-spacing:.11em;color:#4659c4;text-transform:uppercase;}
.ins-close{border:1px solid #e0e1e8;background:#f7f7fa;color:#62708a;border-radius:7px;width:25px;height:25px;display:grid;place-items:center;cursor:pointer;font-size:14px;}
.ins-close:hover{background:#eef0f8;color:#1f2c48;}
.cur-inspector h3{margin:0 0 9px;font:700 17px/1.35 inherit;color:#182744;overflow-wrap:anywhere;}
.ins-dl{display:grid;grid-template-columns:92px 1fr;gap:6px 10px;margin:0;font-size:11px;}
.ins-dl dt{font-weight:650;color:#7c879d;font-size:10px;}
.ins-dl dd{margin:0;color:#243657;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;}
.ins-sec{margin-top:10px;padding-top:9px;border-top:1px solid #e6e8f0;font-size:10.5px;color:#61708e;line-height:1.58;}
.ins-sec b{color:#26395d;}
.cur-overlay{position:absolute;inset:0;background:rgba(27,35,64,.22);backdrop-filter:blur(4px);z-index:70;display:flex;align-items:flex-start;justify-content:center;padding-top:78px;}
.cur-palette{width:min(700px,calc(100% - 44px));background:#fffdf9;border:1px solid #d3d7e4;border-radius:16px;box-shadow:0 28px 70px rgba(25,35,80,.28);overflow:hidden;user-select:text;}
.palette-head{display:flex;align-items:center;gap:9px;padding:12px 15px;border-bottom:1px solid #e7e8ef;color:#5f6e91;}
.palette-head input{flex:1;border:0;outline:0;background:transparent;font:550 14.5px inherit;color:#172645;}
.palette-head input::placeholder{color:#929cb1;}
.palette-results{max-height:min(470px,calc(100vh - 220px));overflow:auto;padding:7px;scrollbar-width:thin;}
.palette-group{font:700 9px inherit;letter-spacing:.1em;color:#7e8aa3;text-transform:uppercase;padding:7px 8px 4px;}
.palette-item{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;text-align:left;padding:7px 9px;border-radius:9px;cursor:pointer;color:#24385a;font:inherit;}
.palette-item:hover,.palette-item.is-active{background:#eef2ff;}
.palette-badge{display:inline-grid;place-items:center;min-width:32px;height:23px;padding:0 6px;border-radius:7px;background:#edf0fa;color:#4259b4;font:650 9.5px inherit;flex:none;}
.palette-item.is-active .palette-badge{background:#3454e8;color:#fff;}
.palette-item .st{display:flex;flex-direction:column;min-width:0;}
.palette-item .st b{font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1c2b48;}
.palette-item .st span{font-size:10.5px;color:#77849c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.palette-foot{display:flex;gap:14px;padding:7px 14px;border-top:1px solid #e7e8ef;font-size:10px;color:#7e8aa1;background:#faf9f5;}
.palette-foot kbd{font:600 9px "Segoe UI",sans-serif;border:1px solid #dbdce6;border-radius:4px;padding:1px 5px;background:#fff;}
.cur-foot{flex:none;height:34px;display:flex;align-items:center;gap:13px;padding:0 30px;background:rgba(251,250,247,.86);border-top:1px solid rgba(219,215,206,.75);font:500 10px inherit;color:#73809a;white-space:nowrap;overflow:hidden;z-index:25;}
.cur-foot .led{width:6px;height:6px;border-radius:50%;background:#3454e8;flex:none;box-shadow:0 0 0 3px rgba(52,84,232,.12);}
.cur-foot .fmain{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;color:#52617f;font-size:10.5px;}
.cur-foot .fmain b{color:#1f3054;font-weight:650;}
.cur-foot .fk{color:#8a93a7;}
.cur-foot b{color:#4a5c7d;font-weight:650;font-variant-numeric:tabular-nums;}
.cur-toast{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);background:#1c2c52;color:#f8f8ff;padding:8px 15px;border-radius:999px;font:550 11px inherit;box-shadow:0 10px 28px rgba(25,38,86,.24);z-index:65;max-width:70%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.cur-state{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:11px;background:radial-gradient(900px 500px at 35% 10%,#eef1ff,transparent 62%),linear-gradient(180deg,#faf8f3,#f2f0ea);color:#223355;text-align:center;padding:36px;font-family:"Segoe UI Variable","Segoe UI","Microsoft YaHei UI",sans-serif;}
.cur-state .k{font:700 10px inherit;letter-spacing:.12em;color:#4b5fc8;text-transform:uppercase;}
.cur-state h2{margin:0;font:740 25px/1.3 inherit;color:#182b4c;}
.cur-state p{margin:0;max-width:540px;font-size:12.5px;line-height:1.7;color:#68758d;}
.cur-state .acts{display:flex;gap:9px;margin-top:5px;}
.cur-root.is-zoomed .cur-hero{padding-top:9px;padding-bottom:5px;}
.cur-root.is-zoomed .cur-hero h1{font-size:23px;}
.cur-root.is-zoomed .cur-lead{display:none;}
.cur-root.is-zoomed .cur-insights{display:none;}
.cur-root.is-zoomed .cur-date .big{font-size:22px;}
.cur-root.is-zoomed .cur-kicker{margin-bottom:3px;}
@media (max-width:1250px){.cur-hero h1{font-size:30px;}.req-title{font-size:14.5px;}.cur-hint{display:none;}.focus-top{grid-template-columns:250px minmax(0,1fr);}}
@media (max-height:760px){.cur-hero{padding-top:12px;padding-bottom:7px;}.cur-hero h1{font-size:28px;}.cur-date .big{font-size:25px;}.cur-insights{padding-bottom:9px;}.cur-top{height:54px;}}
`;
const TYPE_LABEL: Record<string, string> = { requirement: '需求', phase: '阶段', task: '任务', evidence: '证据', document: '文档', person: '人员', system: '系统', event: '事件', agentActivity: 'Agent 活动', agent: 'Agent 身份' };
function Icons(React: any, name: string, size = 14) {
  const h = React.createElement; const p = { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' };
  if (name === 'search') return h('svg', p, h('circle', { cx: 7, cy: 7, r: 4.3 }), h('path', { d: 'M10.3 10.3 14 14' }));
  if (name === 'spark') return h('svg', p, h('path', { d: 'M8 1.8 9.6 6l4.2 1.6-4.2 1.6L8 13.4 6.4 9.2 2.2 7.6 6.4 6 8 1.8Z' }));
  if (name === 'arrow') return h('svg', p, h('path', { d: 'M3 8h10M9.2 4.2 13 8l-3.8 3.8' }));
  if (name === 'back') return h('svg', p, h('path', { d: 'M9.5 3.5 5 8l4.5 4.5' }));
  return h('svg', p, h('circle', { cx: 8, cy: 8, r: 4 }));
}

export function createCurrentApp(React: any, AtlasFallback: any) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);
  return function CurrentApp() {
    const [phase, setPhase] = React.useState('probing'); const [detail, setDetail] = React.useState('');
    const [view, setView] = React.useState(null); const [state, setState] = React.useState(null);
    const [timelineW, setTimelineW] = React.useState(900);
    const [query, setQuery] = React.useState(''); const [searchOpen, setSearchOpen] = React.useState(false); const [directoryMode, setDirectoryMode] = React.useState(false); const [searchActive, setSearchActive] = React.useState(0);
    const [notice, setNotice] = React.useState(''); const [busy, setBusy] = React.useState(false); const [retryTick, setRetryTick] = React.useState(0); const [animating, setAnimating] = React.useState(false);
    const rootRef = React.useRef(null); const scrollRef = React.useRef(null); const axisRef = React.useRef(null); const searchInputRef = React.useRef(null);
    const viewRef = React.useRef(null); const stateRef = React.useRef(null); const timelineWRef = React.useRef(900); const esRef = React.useRef(null); const aliveRef = React.useRef(true); const noticeTimerRef = React.useRef(null);
    const keyRef = React.useRef(null);
    const historyRef = React.useRef([]); const futureRef = React.useRef([]); const overviewCamRef = React.useRef(null); const gestureRef = React.useRef({ dragging: false, lastX: 0, lastT: 0, vx: 0, timer: 0, wheelTimer: 0, wheelBase: null, proxBase: null, pointerId: null as any, raf: 0 });
    const phaseRef = React.useRef('probing'); phaseRef.current = phase; const latestRef = React.useRef(null); latestRef.current = { view, state, timelineW, query, searchOpen, directoryMode, searchActive, phase };
    function flash(message: string) { setNotice(message); try { clearTimeout(noticeTimerRef.current); noticeTimerRef.current = setTimeout(() => { if (aliveRef.current) setNotice(''); }, 4300); } catch { /* ignore */ } }
    function commit(next: any) { stateRef.current = next; if (aliveRef.current) setState(next); }
    function cloneState(s: any) { return s ? { camera: { ...s.camera }, focusId: s.focusId, proximity: s.proximity, taskId: s.taskId, selection: s.selection ? { ...s.selection } : null, scrollTop: s.scrollTop ?? 0 } : null; }
    function pushHistory(label: string, snapshot?: any) { const cur = snapshot ?? stateRef.current; if (!cur) return; historyRef.current.push({ label, state: cloneState(cur) }); if (historyRef.current.length > 80) historyRef.current.shift(); futureRef.current = []; }
    function restoreState(snap: any) { commit(cloneState(snap)); try { requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = snap.scrollTop ?? 0; }); } catch { /* ignore */ } }
    function back(): boolean { const g = gestureRef.current; g.vx = 0; g.dragging = false; try { clearTimeout(g.timer); clearTimeout(g.wheelTimer); } catch { /* ignore */ } g.dragBase = null; g.wheelBase = null; const prev = historyRef.current.pop(); if (!prev) { if (stateRef.current?.focusId || stateRef.current?.taskId || stateRef.current?.selection) { goOverview(); return true; } return false; } futureRef.current.unshift({ label: 'forward', state: cloneState(stateRef.current) }); restoreState(prev.state); return true; }
    function forward(): boolean { const next = futureRef.current.shift(); if (!next) return false; historyRef.current.push({ label: 'back', state: cloneState(stateRef.current) }); restoreState(next.state); return true; }
    async function readWorkspace() { const response = await fetch('/__worknerve_next/workspace', { headers: { Accept: 'application/json' }, cache: 'no-store' }); const ct = response.headers.get('content-type') || ''; if (!ct.includes('application/json')) return { route: false, status: response.status, body: null }; const body = await response.json().catch(() => null); if (!body) return { route: false, status: response.status, body: null }; if (response.status === 404) return { route: false, status: 404, body }; return { route: true, status: response.status, body }; }
    function closeStream() { try { esRef.current?.close(); } catch { /* ignore */ } esRef.current = null; }
    function openStream() { closeStream(); let es; try { es = new EventSource('/__worknerve_next/events'); } catch { return; } esRef.current = es; es.addEventListener('snapshot', event => { if (esRef.current !== es || !aliveRef.current) return; let payload; try { payload = JSON.parse(event.data); } catch { return; } const snap = payload?.snapshot; if (!snap) return; const cur = viewRef.current; if (cur && cur.version === snap.version && cur.digest === snap.digest) return; const nextView = buildWorkspace(snap); viewRef.current = nextView; setView(nextView); const st = stateRef.current; if (st && st.focusId && !nextView.byId.requirement.has(st.focusId)) { commit({ ...st, focusId: null, proximity: 0, taskId: null }); } else if (st && st.taskId && !nextView.byId.task.has(st.taskId)) commit({ ...st, taskId: null }); flash(`已应用真实快照 v${snap.version} · 来源 rev${snap.sourceRevision} · 你的观察位置、靠近程度与选中对象保持原位`); }); es.addEventListener('invalidate', () => { if (esRef.current !== es) return; flash('收到正式失效通知，正在等待新的已授权快照…'); }); es.addEventListener('closed', event => { if (esRef.current !== es) return; let payload; try { payload = JSON.parse(event.data); } catch { payload = {}; } try { es.close(); } catch { /* ignore */ } esRef.current = null; if (payload.reason === 'revoked' && aliveRef.current) { setView(null); viewRef.current = null; stateRef.current = null; setState(null); setPhase('revoked'); setDetail('访问已撤销，受限内容已清空；真实观察流已关闭 revoked。'); } }); es.onerror = () => { if (esRef.current !== es) return; flash('实时连接短暂中断，正在自动重连；当前视野与焦点保留。'); }; }
    async function control(action: string) { setBusy(true); try { const response = await fetch('/__worknerve_next/control', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action }) }); const body = await response.json().catch(() => null); if (!response.ok || !body) { flash('Host 控制请求失败：HTTP ' + response.status); return null; } if (action === 'revoke' && body.ok) { closeStream(); setView(null); viewRef.current = null; stateRef.current = null; setState(null); setPhase('revoked'); setDetail('访问已撤销，受限内容已清空；旧观察流已关闭。'); return body; } if (action === 'grant') { if (body.ok && aliveRef.current) { setPhase('granted'); setDetail('已恢复授权；旧流不会复活，请重新连接并读取新的已授权基线。'); } else if (aliveRef.current) flash('恢复授权失败：' + (body.result?.status || 'unavailable')); return body; } if (action === 'next') { if (!body.ok) flash('正式来源：' + (body.result?.status || 'up-to-date') + '（已是内置合成源最新 revision，没有本地编造事件）'); return body; } return body; } catch (error) { flash('Host 控制请求不可用：' + String((error as any)?.message || error)); return null; } finally { if (aliveRef.current) setBusy(false); } }
    function fitCamera(v: any): any { const w = Math.max(360, timelineWRef.current); return { centerMs: (v.rangeStartMs + v.rangeEndMs) / 2, msPerPx: (v.rangeEndMs - v.rangeStartMs) / (w * 0.86) }; }
    // Probe real NextGen API; legacy R101 trial carries hash hint, other legacy Hosts fall back to Atlas.
    React.useEffect(() => { let cancelled = false; (async () => { try { if (typeof window !== 'undefined' && String(window.location.hash || '').includes('wnw-r101')) { setPhase('r101'); return; } const probe = await readWorkspace(); if (cancelled) return; if (!probe.route) { setPhase('r101'); return; } if (probe.status === 200 && probe.body?.status === 'ok' && probe.body?.snapshot) { const built = buildWorkspace(probe.body.snapshot); viewRef.current = built; setPhase('ready'); setView(built); return; } if (probe.status === 403 || probe.body?.reason === 'revoked' || probe.body?.reason === 'grant-required') { setPhase('revoked'); setDetail('当前授权已撤销或尚未恢复；没有读取到受限内容。'); return; } setPhase('error'); setDetail('正式 NextGen API 暂不可用：HTTP ' + probe.status + ' ' + (probe.body?.reason || '')); } catch { if (!cancelled) setPhase('r101'); } })(); return () => { cancelled = true; }; }, [retryTick]);
    // When real view first arrives, initialize shared camera/proximity state + resize observer.
    const hasView = !!view;
    React.useEffect(() => { if (phase !== 'ready' || !viewRef.current || !rootRef.current || stateRef.current) return; aliveRef.current = true; const measure = () => { const root = rootRef.current; const w = Math.max(420, (root?.clientWidth || 1440) - 58 - 400); timelineWRef.current = w; setTimelineW(w); }; measure(); const activeView = viewRef.current; const cam = fitCamera(activeView); const initial = { camera: cam, focusId: null, proximity: 0, taskId: null, selection: null, scrollTop: 0 }; overviewCamRef.current = { ...cam }; commit(initial); try { (rootRef.current as any).__current = { getState: () => cloneState(stateRef.current), getView: () => viewRef.current, history: () => historyRef.current.map((x: any) => ({ label: x.label, focusId: x.state.focusId, camera: x.state.camera, proximity: x.state.proximity })) }; } catch { /* debug optional */ } let ro: any; try { ro = new ResizeObserver(measure); ro.observe(rootRef.current); } catch { /* ignore */ } openStream(); try { rootRef.current.focus({ preventScroll: true }); } catch { /* ignore */ } return () => { try { delete (rootRef.current as any).__current; } catch { /* ignore */ } try { ro?.disconnect(); } catch { /* ignore */ } closeStream(); try { cancelAnimationFrame(gestureRef.current.raf); clearTimeout(gestureRef.current.wheelTimer); clearTimeout(gestureRef.current.timer); } catch { /* ignore */ } }; }, [phase, hasView]);
    // Reset stateRef when revoked/reconnected ready arrives with fresh view.
    React.useEffect(() => { if (phase !== 'ready') stateRef.current = null; }, [phase]);
    React.useEffect(() => () => { aliveRef.current = false; closeStream(); }, []);
    React.useEffect(() => { if (searchOpen && searchInputRef.current) { try { searchInputRef.current.focus(); searchInputRef.current.select(); } catch { /* ignore */ } } }, [searchOpen]);
    React.useEffect(() => { if (!searchOpen && phase === 'ready' && rootRef.current) { try { rootRef.current.focus({ preventScroll: true }); } catch { /* ignore */ } } }, [searchOpen]);
    React.useEffect(() => { setSearchActive(0); }, [query, searchOpen]);

    const v = view; const st = state; const cam = st?.camera; const focusId = st?.focusId || null; const proximity = st?.proximity || 0; const taskId = st?.taskId || null; const selection = st?.selection || null;
    const searchResults = v && searchOpen ? (directoryMode && !query.trim() ? v.search : searchWorkspace(v, query)) : [];
    const activeSafe = () => Math.max(0, Math.min(searchResults.length - 1, searchActive));
    const nowMs = Date.now(); const timelineNow = Date.now();
    function timelineX(ms: number, width = timelineW, camera = stateRef.current?.camera) { if (!camera) return 0; return width / 2 + (ms - camera.centerMs) / camera.msPerPx; }
    function xTime(x: number, width = timelineWRef.current, camera = stateRef.current?.camera) { return camera.centerMs + (x - width / 2) * camera.msPerPx; }
    function setScrollTop(top: number) { if (scrollRef.current) scrollRef.current.scrollTop = top; }
    function recordScroll() { const stc = stateRef.current; if (stc && scrollRef.current) stateRef.current = { ...stc, scrollTop: scrollRef.current.scrollTop }; }
    function syncScrollState() { recordScroll(); }
    function selectRow(req: any) { /* single click keeps calm overview; relation chips / double click / button / Alt-wheel explore */ }
    function setCamera(camera: any, opts: { record?: boolean; base?: any } = {}) { const cur = stateRef.current; if (!cur) return; commit({ ...cur, camera }); if (opts.record) { const h = historyRef.current; if (!h.length || h[h.length - 1].state.camera.centerMs !== camera.centerMs || h[h.length - 1].state.camera.msPerPx !== camera.msPerPx) { /* pushed by gesture caller */ } } if (!cur.focusId) overviewCamRef.current = { ...camera }; }
    function animateTo(target: any, opts: { record?: boolean; label?: string } = {}) { const cur = stateRef.current; if (!cur) return; if (opts.record) pushHistory(opts.label || '改变观察'); try { cancelAnimationFrame(gestureRef.current.raf); } catch { /* ignore */ } const from = cloneState(cur); const to = cloneState({ ...cur, ...target }); const start = performance.now(); const dur = opts.opts?.duration ?? 520; setAnimating(true); const step = (now: number) => { const t = smooth(clamp((now - start) / dur, 0, 1)); const next = cloneState(from); next.camera = { centerMs: from.camera.centerMs + (to.camera.centerMs - from.camera.centerMs) * t, msPerPx: from.camera.msPerPx + (to.camera.msPerPx - from.camera.msPerPx) * t }; next.focusId = to.focusId; next.taskId = to.taskId; next.proximity = from.proximity + (to.proximity - from.proximity) * t; next.selection = to.selection; commit(next); if (t < 1) gestureRef.current.raf = requestAnimationFrame(step); else { setAnimating(false); stateRef.current = next; } }; gestureRef.current.raf = requestAnimationFrame(step); }
    function revealRow(id: string) { try { requestAnimationFrame(() => { const sc = scrollRef.current; const el = sc?.querySelector(`[data-req-id="${id}"]`); if (sc && el) { const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 50; sc.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); } }); } catch { /* ignore */ } }
    function focusRequirementAnimated(id: string, opts: { record?: boolean; proximity?: number; label?: string; taskId?: string | null; selection?: any } = {}) { const cur = stateRef.current; const vw = viewRef.current; if (!cur || !vw?.byId.requirement.has(id)) return; if (!cur.focusId) overviewCamRef.current = { ...cur.camera }; const p = opts.proximity ?? 1; animateTo({ focusId: id, proximity: p, taskId: opts.taskId ?? null, selection: opts.selection ?? null }, { record: opts.record !== false, label: opts.label || ('靠近 ' + id) }); revealRow(id); }
    function goOverview(record = true) { const cur = stateRef.current; if (!cur) return; const cam = overviewCamRef.current ? { ...overviewCamRef.current } : cur.camera; if (record) pushHistory('回到全景'); animateTo({ focusId: null, proximity: 0, taskId: null, selection: null, camera: cam }, { record: false }); try { if (scrollRef.current) scrollRef.current.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ } }
    function migrateToRequirement(id: string, opts: { record?: boolean } = {}) { const cur = stateRef.current; if (!cur || !viewRef.current?.byId.requirement.has(id) || id === cur.focusId) return; if (!cur.focusId) overviewCamRef.current = { ...cur.camera }; animateTo({ focusId: id, proximity: Math.max(cur.proximity, 1), taskId: null, selection: null }, { record: opts.record !== false, label: '沿真实关系到 ' + id }); revealRow(id); }
    function selectTask(id: string) { const cur = stateRef.current; if (!cur) return; commit({ ...cur, taskId: cur.taskId === id ? null : id }); }
    function openInspector(type: string, id: string) { const cur = stateRef.current; if (!cur) return; commit({ ...cur, selection: { type, id } }); }
    function closeInspector() { const cur = stateRef.current; if (cur) commit({ ...cur, selection: null }); }
    function navigateTimeZoom(pointerX: number, factor: number, opts: { gesture?: boolean } = {}) { const cur = stateRef.current; const vw = viewRef.current; if (!cur || !vw) return; const w = timelineWRef.current; const world = cur.camera.centerMs + (pointerX - w / 2) * cur.camera.msPerPx; const span = vw.rangeEndMs - vw.rangeStartMs; const fit = span / (w * 0.86); const minMs = Math.max(60000, fit / 5.2); const msPerPx = clamp(cur.camera.msPerPx / factor, minMs, fit * 1.18); let centerMs = world - (pointerX - w / 2) * msPerPx; const pad = (w / 2) * msPerPx * 0.25; centerMs = clamp(centerMs, vw.rangeStartMs - pad * 0.5, vw.rangeEndMs + pad * 0.5); const cam = { centerMs, msPerPx }; if (!cur.focusId) overviewCamRef.current = { ...cam }; commit({ ...cur, camera: cam }); }
    function finishWheelGesture() { const g = gestureRef.current; const base = g.wheelBase; g.wheelBase = null; g.proxBase = null; if (base) { const cur = stateRef.current; if (cur && JSON.stringify(cur.camera) !== JSON.stringify(base.camera)) { historyRef.current.push({ label: base.label || '调整观察', state: cloneState(base) }); futureRef.current = []; } } }
    // Native non-passive wheel: Alt = pointer-targeted continuous semantic proximity; Ctrl/plain = anchored time precision; Shift = time pan.
    const wheelRef = React.useRef(null);
    function onWheel(event: any) {
      const cur = stateRef.current; const vw = viewRef.current; if (!cur || !vw || phaseRef.current !== 'ready') return;
      const target = event.target as HTMLElement; if (target.closest && target.closest('.cur-overlay,.cur-inspector,.cur-state')) return;
      const rowEl = target.closest ? target.closest('[data-req-id]') : null; const rowId = rowEl ? rowEl.getAttribute('data-req-id') : null; const w = timelineWRef.current; const scrollEl = scrollRef.current; const scRect = scrollEl?.getBoundingClientRect(); const tr = target.closest ? target.closest('.req-timeline') : null; const tRect = tr ? tr.getBoundingClientRect() : (scrollEl ? { left: scRect.left + 360, width: w } : { left: 0, width: w }); const px = clamp(event.clientX - tRect.left, 0, w); const g = gestureRef.current;
      if (event.altKey) {
        event.preventDefault(); let targetId = rowId || cur.focusId || null; if (!targetId) { const rows = [...(scrollEl?.querySelectorAll('[data-req-id]') || [])]; const hit = rows.find(r => { const b = r.getBoundingClientRect(); return event.clientY >= b.top && event.clientY <= b.bottom; }); targetId = hit ? hit.getAttribute('data-req-id') : null; }
        if (!targetId) return;
        if (!g.proxBase) { g.proxBase = cloneState(cur); g.wheelBase = { ...cloneState(cur), label: '语义靠近 ' + targetId }; const existingTimer = g.wheelTimer; clearTimeout(g.wheelTimer); }
        const delta = -event.deltaY * 0.00155; let p = (cur.focusId === targetId ? cur.proximity : 0) + delta; if (cur.focusId && cur.focusId !== targetId && delta > 0) p = Math.max(0.2, cur.proximity * 0.45) + delta; p = clamp(p, 0, 1);
        if (p <= 0.015) { if (cur.focusId) revealRow(cur.focusId); commit({ ...cur, proximity: 0, focusId: null, taskId: null, selection: null }); }
        else { if (!cur.focusId) revealRow(targetId); commit({ ...cur, focusId: targetId, proximity: p, taskId: cur.focusId === targetId ? cur.taskId : null, selection: cur.focusId === targetId ? cur.selection : null }); }
        clearTimeout(g.wheelTimer); g.wheelTimer = setTimeout(() => { finishWheelGesture(); }, 260); return;
      }
      if (event.ctrlKey || event.metaKey) { if (!g.wheelBase) g.wheelBase = { ...cloneState(cur), label: '缩放时间精度' }; event.preventDefault(); const factor = Math.exp(-event.deltaY * 0.00155); navigateTimeZoom(px, factor); clearTimeout(g.wheelTimer); g.wheelTimer = setTimeout(finishWheelGesture, 220); return; }
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.2) { event.preventDefault(); if (!g.wheelBase) g.wheelBase = { ...cloneState(cur), label: '平移时间轴' }; const dx = event.shiftKey ? -event.deltaY : event.deltaX; panTimeBy(dx); clearTimeout(g.wheelTimer); g.wheelTimer = setTimeout(finishWheelGesture, 220); return; }
      // ordinary vertical wheel zooms time anchored at pointer when over the timeline; over identity column it scrolls rows naturally.
      if (target.closest && target.closest('.req-timeline,.cur-axis-track')) { event.preventDefault(); if (!g.wheelBase) g.wheelBase = { ...cloneState(cur), label: '缩放时间精度' }; const factor = Math.exp(-event.deltaY * 0.00135); navigateTimeZoom(px, factor); clearTimeout(g.wheelTimer); g.wheelTimer = setTimeout(finishWheelGesture, 220); }
    }
    function panTimeBy(dxPx: number) { const cur = stateRef.current; const vw = viewRef.current; if (!cur || !vw) return; const w = timelineWRef.current; let centerMs = cur.camera.centerMs - dxPx * cur.camera.msPerPx; const pad = w * cur.camera.msPerPx * 0.12; centerMs = clamp(centerMs, vw.rangeStartMs - pad, vw.rangeEndMs + pad); const cam = { centerMs, msPerPx: cur.camera.msPerPx }; if (!cur.focusId) overviewCamRef.current = { ...cam }; commit({ ...cur, camera: cam }); }
    function onPointerDown(event: any) { if (event.button !== 0) return; const target = event.target as HTMLElement; if (target.closest('button,a,input,.task-node,.lean-item,.cur-inspector,.cur-overlay,.focus-wrap')) return; if (!target.closest('.req-timeline,.cur-axis-track')) return; const cur = stateRef.current; if (!cur) return; const g = gestureRef.current; if (!g.dragBase) g.dragBase = { ...cloneState(cur), label: '拖拽平移时间轴' }; g.dragging = true; g.lastX = event.clientX; g.lastT = performance.now(); g.vx = 0; clearTimeout(g.timer); try { clearTimeout(g.wheelTimer); } catch { /* ignore */ } try { (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId); g.pointerId = event.pointerId; } catch { /* ignore */ } event.preventDefault(); }
    function onPointerMove(event: any) { const g = gestureRef.current; const cur = stateRef.current; if (!g.dragging || !cur) return; const now = performance.now(); const dx = event.clientX - g.lastX; const dt = Math.max(1, now - g.lastT); g.vx = dx / dt * 16 * 0.8 + g.vx * 0.2; g.lastX = event.clientX; g.lastT = now; panTimeBy(dx); }
    function endDrag() { const g = gestureRef.current; if (!g.dragging) return; g.dragging = false; if (g.dragBase) { const cur = stateRef.current; if (cur && JSON.stringify(cur.camera) !== JSON.stringify(g.dragBase.camera)) { historyRef.current.push({ label: g.dragBase.label || '拖拽平移时间轴', state: cloneState(g.dragBase) }); futureRef.current = []; } g.dragBase = null; } const step = () => { if (!g.dragging && Math.abs(g.vx) > 0.09) { panTimeBy(g.vx); g.vx *= 0.9; g.timer = setTimeout(step, 16); } }; step(); }
    function handleWheelEvent(event: any) { try { wheelRef.current?.(event); } catch { /* keep ui stable */ } }
    function openSearch(mode: 'search' | 'directory') { setDirectoryMode(mode === 'directory'); setQuery(''); setSearchOpen(true); }
    function openObject(item: any) { const vw = viewRef.current; const cur = stateRef.current; if (!vw || !cur || !item) return; setSearchOpen(false); const go = (id: string, extra: any = {}) => { focusRequirementAnimated(id, { record: true, proximity: 1, label: '定位 ' + item.type + ' ' + item.id, ...extra }); };
      if (item.type === 'requirement') { go(item.id); return; }
      if (item.type === 'phase') { const phase = vw.byId.phase.get(item.id); if (phase) { go(phase.requirementId, { taskId: phase.taskIds[0] || null }); return; } }
      if (item.type === 'task') { const task = vw.byId.task.get(item.id); if (task) { go(task.requirementId, { taskId: task.id }); return; } }
      if (item.type === 'evidence' || item.type === 'document' || item.type === 'agentActivity') { const obj = vw.byId[item.type].get(item.id); const tid = item.type === 'evidence' ? obj?.taskId : item.type === 'document' ? obj?.relatedTaskIds?.[0] : obj?.taskId; if (tid && vw.byId.task.has(tid)) { const task = vw.byId.task.get(tid); go(task.requirementId, { taskId: task.id, selection: { type: item.type, id: item.id } }); return; } if (obj?.requirementId && vw.byId.requirement.has(obj.requirementId)) { go(obj.requirementId, { selection: { type: item.type, id: item.id } }); return; } openInspector(item.type, item.id); return; }
      if (item.type === 'person') { const person = vw.byId.person.get(item.id); const reqId = person?.participatedRequirementIds?.[0] || person?.ownedTaskIds.map((tid: string) => vw.byId.task.get(tid)?.requirementId).find(Boolean); if (reqId && vw.byId.requirement.has(reqId)) { go(reqId, { selection: { type: item.type, id: item.id } }); return; } }
      if (item.type === 'system') { const req = vw.requirements.find((r: any) => r.systemId === item.id); if (req) { go(req.id, { selection: { type: item.type, id: item.id } }); return; } }
      if (item.type === 'event') { const ev = vw.byId.event?.get(item.id) || vw.events.find((e: any) => e.id === item.id); if (ev?.requirementId && vw.byId.requirement.has(ev.requirementId)) { go(ev.requirementId, { selection: { type: item.type, id: item.id } }); return; } }
      openInspector(item.type, item.id);
    }
    function onKeyDown(event: any) { if (phaseRef.current !== 'ready') return; const key = event.key; const mod = event.ctrlKey || event.metaKey; const latest = latestRef.current;
      if (searchOpen) { if (key === 'Escape') { event.preventDefault(); setSearchOpen(false); return; } if (key === 'ArrowDown') { event.preventDefault(); setSearchActive(a => Math.min(searchResults.length - 1, a + 1)); return; } if (key === 'ArrowUp') { event.preventDefault(); setSearchActive(a => Math.max(0, a - 1)); return; } if (key === 'Enter') { event.preventDefault(); const it = searchResults[activeSafe()]; if (it) openObject(it); return; } return; }
      if ((event.target as HTMLElement)?.tagName === 'INPUT' || (event.target as HTMLElement)?.isContentEditable) return;
      if (mod && key.toLowerCase() === 'k') { event.preventDefault(); openSearch('search'); return; } if (key === '/') { event.preventDefault(); openSearch('search'); return; }
      if ((key === 'i' || key === 'I') && !mod) { event.preventDefault(); openSearch('directory'); return; }
      if (key === '?' ) { event.preventDefault(); flash('指向任一需求：Alt + 滚轮靠近 / 拉远；双击需求或点“靠近”进入；时间轴内滚轮或 Ctrl + 滚轮缩放时间精度（指针锚定）；拖拽 / Shift + 滚轮平移时间轴；Backspace / Esc 精确返回；Ctrl+K 搜索；I 打开全部真实对象目录。'); return; }
      if (key === 'Escape') { if (selection) { closeInspector(); return; } if (taskId) { commit({ ...stateRef.current, taskId: null }); return; } back(); return; }
      if (key === 'Backspace' || (event.altKey && key === 'ArrowLeft')) { event.preventDefault(); back(); return; }
      if (event.altKey && key === 'ArrowRight') { event.preventDefault(); forward(); return; }
      if (key === 'Home' || key === 'f' || key === 'F' || key === '0') { event.preventDefault(); if (stateRef.current?.focusId || taskId) goOverview(); else { pushHistory('适配共享时间轴'); animateTo({ camera: fitCamera(viewRef.current) }, { record: false }); } return; }
      if (key === '+' || key === '=') { event.preventDefault(); pushHistory('放大时间精度'); navigateTimeZoom(timelineWRef.current / 2, 1.26); return; }
      if (key === '-' || key === '_') { event.preventDefault(); pushHistory('缩小时间精度'); navigateTimeZoom(timelineWRef.current / 2, 1 / 1.26); return; }
      if (key === 'ArrowLeft') { event.preventDefault(); pushHistory('平移时间轴'); panTimeBy(timelineWRef.current * 0.09); return; }
      if (key === 'ArrowRight') { event.preventDefault(); pushHistory('平移时间轴'); panTimeBy(-timelineWRef.current * 0.09); return; }
    }
    keyRef.current = onKeyDown; wheelRef.current = onWheel;
    React.useEffect(() => { if (!v || phase !== 'ready') return; const root = rootRef.current; const handleKey = (event: any) => { const ae = document.activeElement as HTMLElement | null; const tag = ae?.tagName; const editable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!ae?.isContentEditable; if (editable && !root?.contains(ae)) return; try { keyRef.current?.(event); } catch { /* stable */ } }; const handleWheel = (event: any) => { if (phaseRef.current !== 'ready') return; try { wheelRef.current?.(event); } catch { /* stable */ } }; window.addEventListener('keydown', handleKey); root?.addEventListener('wheel', handleWheel, { passive: false }); return () => { window.removeEventListener('keydown', handleKey); try { root?.removeEventListener('wheel', handleWheel); } catch { /* ignore */ } }; }, [v !== null, phase]);
    async function reconnect() { setPhase('loading'); setDetail('正在通过新的授权代次读取完整基线…'); const probe = await readWorkspace(); if (probe.route && probe.status === 200 && probe.body?.status === 'ok' && probe.body?.snapshot) { stateRef.current = null; const built = buildWorkspace(probe.body.snapshot); viewRef.current = built; setView(built); setPhase('ready'); } else if (probe.route && (probe.status === 403 || probe.body?.reason === 'revoked' || probe.body?.reason === 'grant-required')) { setPhase('revoked'); setDetail('授权不可用或已撤销；未读取到新基线。'); } else { setPhase('error'); setDetail('重新连接失败：HTTP ' + probe.status + ' ' + (probe.body?.reason || '')); } }
    if (phase === 'r101') return h(AtlasFallback, {});
    if (phase !== 'ready' || !v || !st || !cam) {
      const kicker = phase === 'revoked' ? '访问控制 · ACCESS' : phase === 'granted' ? '授权已恢复 · AUTHORIZATION' : phase === 'error' ? '连接问题 · CONNECTION' : 'WORKNERVE CURRENT';
      return h('div', { className: 'cur-root', ref: rootRef, tabIndex: 0, style: { position: 'absolute', inset: '0' }, 'data-cur-state': phase }, h('style', null, CSS), h('div', { className: 'cur-state', 'data-cur-state-panel': phase, role: 'status' },
        h('span', { className: 'k' }, kicker), h('h2', null, phase === 'revoked' ? '访问已撤销，受限内容已清空' : phase === 'granted' ? '已恢复授权，请重新连接并读取新基线' : phase === 'error' ? '暂不可用或无法确认 NextGen 授权' : phase === 'loading' ? '正在读取新的已授权基线…' : '正在打开 WorkNerve 需求动态…'), h('p', null, detail || (phase === 'probing' ? '正在连接正式 NextGen Host API；旧 R101 模式会自动回退 Atlas。' : '')),
        phase === 'revoked' ? h('div', { className: 'acts' }, h('button', { type: 'button', className: 'cur-btn primary', 'data-cur-grant': '', onClick: () => { void control('grant'); } }, '恢复授权')) : phase === 'granted' ? h('div', { className: 'acts' }, h('button', { type: 'button', className: 'cur-btn primary', 'data-cur-reconnect': '', onClick: () => { void reconnect(); } }, '重新连接并读取')) : phase === 'error' ? h('div', { className: 'acts' }, h('button', { type: 'button', className: 'cur-btn primary', 'data-cur-retry': '', onClick: () => { setRetryTick((x: number) => x + 1); setPhase('probing'); } }, '重试读取')) : null
      ));
    }
    // ---- Derived overview prioritisation & real facts --------------------------------------------------------------------
    const systems = new Map((v.systems || []).map((s: any, i: number) => [s.id, { ...s, color: PALETTE[i % PALETTE.length] }]));
    const reqColor = (r: any) => systems.get(r.systemId)?.color || '#3454e8';
    const colorOf = (r: any) => reqColor(r);
    const blockedOf = (r: any) => r.tasks.filter((t: any) => t.state === 'blocked').length;
    const dueDays = (r: any) => Math.round((r.dueMs - nowMs) / DAY_MS);
    const slipDays = (r: any) => Math.round((Date.parse(r.currentPlan) - Date.parse(r.originalPlan)) / DAY_MS);
    const scoreReq = (r: any) => { let s = 0; if (r.lifecycle === 'completed') s -= 1000; if (r.lifecycle === 'active' && r.derivedOverdue) s += 120; const dd = dueDays(r); if (r.lifecycle === 'active' && dd >= 0 && dd <= 3) s += 55; else if (r.lifecycle === 'active' && dd <= 7) s += 25; s += blockedOf(r) * 18 + r.changes.length * 7; if (r.coverage !== 'complete' || r.scheduleCoverage !== 'complete') s += 8; return s; };
    const ordered = [...v.requirements].sort((a: any, b: any) => scoreReq(b) - scoreReq(a) || a.dueMs - b.dueMs || a.id.localeCompare(b.id));
    const stats = v.stats; const activeReqs = v.requirements.filter((r: any) => r.lifecycle === 'active'); const overdueReqs = activeReqs.filter((r: any) => r.derivedOverdue); const changedReqs = v.requirements.filter((r: any) => r.changes.length > 0); const totalChanges = v.requirements.reduce((n: number, r: any) => n + r.changes.length, 0); const incompleteReqs = v.requirements.filter((r: any) => r.coverage !== 'complete' || r.scheduleCoverage !== 'complete'); const missingEvidence = v.evidence.filter((e: any) => e.provenance !== 'documented').length; const blockedTotal = v.tasks.filter((t: any) => t.state === 'blocked').length;
    const r101 = v.byId.requirement.get('R-101'); const r103 = v.byId.requirement.get('R-103'); const latestChanged = [...changedReqs].sort((a: any, b: any) => Date.parse(b.latestChange?.occurredAt || 0) - Date.parse(a.latestChange?.occurredAt || 0))[0];
    const heroLead = `${overdueReqs.length ? `有 ${overdueReqs.length} 条需求已过当前计划` : '所有进行中的需求仍在当前计划内'}，${blockedTotal} 条任务受阻，${changedReqs.length} 条需求留有改期记录（共 ${totalChanges} 次）${r101 ? `；R-101 已改期 ${r101.changes.length} 次，当前计划 ${r101.currentPlan}` : ''}${r103 ? `，R-103 当前计划 ${r103.currentPlan}` : ''}。`;
    // axis ticks adaptive: target spacing >=56px
    const range = { startMs: xTime(0), endMs: xTime(timelineW) }; const pxPerDay = DAY_MS / cam.msPerPx; const stepOptions = [1, 2, 3, 7, 14, 28]; let stepDays = 28; for (const d of stepOptions) { if (d * pxPerDay >= 58) { stepDays = d; break; } } const stepMs = stepDays * DAY_MS; const ticks: any[] = []; const firstTick = Math.ceil(range.startMs / stepMs) * stepMs; for (let t = firstTick; t <= range.endMs; t += stepMs) { const x = timelineX(t); if (x > 8 && x < timelineW - 16) ticks.push({ t, x }); if (ticks.length > 24) break; }
    const nowX = timelineX(nowMs); const visibleDays = ((range.endMs - range.startMs) / DAY_MS).toFixed(1);
    const fmtAxis = (t: number) => { const d = new Date(t + 8 * HOUR_MS); const mm = d.getUTCMonth() + 1; const dd = d.getUTCDate(); return (mm === 1 ? `1月` : `${mm}月`) + ` ${String(dd).padStart(2, '0')}`; };
    const fmtMD = (raw: string | null | undefined) => raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw.slice(5).replace('-', '.') : 'Unknown';
    function reqOwners(req: any) { const ids = [...new Set(req.tasks.flatMap((t: any) => t.ownerIds))]; return ids.map((id: any) => v.byId.person.get(id)).filter(Boolean); }
    function phaseState(req: any) { const cur = req.phases.find((p: any) => p.state === 'current'); const next = req.phases.find((p: any) => p.state === 'next'); return { cur: cur || req.phases.find((p: any) => p.state !== 'done') || req.phases[0], next }; }
    function evidenceOfReq(req: any) { return req.evidenceIds.map((id: string) => v.byId.evidence.get(id)).filter(Boolean); }
    function docsOfReq(req: any) { return req.documentIds.map((id: string) => v.byId.document.get(id)).filter(Boolean); }
    function activitiesOfReq(req: any) { return req.activityIds.map((id: string) => v.byId.agentActivity.get(id)).filter(Boolean); }
    function eventsOfReq(req: any) { return v.events.filter((e: any) => e.requirementId === req.id); }
    function statusColor(task: any) { return task.state === 'done' ? '#12a180' : task.state === 'active' ? '#3454e8' : task.state === 'blocked' ? '#ef5b47' : task.state === 'ready' ? '#e59e35' : '#a4aec2'; }
    function renderTimelineRow(req: any, tier: string) {
      const color = colorOf(req); const showLabels = tier === 'lead' || tier === 'rich'; const phases = req.phases.filter((p: any) => p.plannedDate); const dueX = timelineX(req.dueMs); const origX = timelineX(req.originalMs); const nowLine = timelineX(nowMs);
      const nodes = req.phases.map((p: any, pi: number) => { const ms = dateToMs(p.plannedDate); if (ms === null) return null; const x = timelineX(ms); if (x < -30 || x > timelineW + 30) return null; const cls = p.state === 'done' ? 'done' : p.state === 'current' ? 'current' : p.state === 'next' ? 'future next' : p.state === 'unknown' ? 'unknown' : 'future'; const size = p.state === 'current' ? 18 : p.state === 'next' ? 13 : p.state === 'done' ? 12 : 9; const labelCls = 'tl-label ' + (pi % 2 === 0 ? 'above' : 'below') + (p.state === 'current' ? ' current' : p.state === 'done' ? ' done' : p.state === 'next' ? ' next' : ''); return h(React.Fragment, { key: p.id }, h('button', { type: 'button', className: 'tl-node ' + cls, 'data-phase-node': p.id, style: { left: x + 'px', '--nc': color }, title: `${p.title} · ${p.stateLabel} · 计划 ${p.plannedDate ?? 'Unknown'}${p.actualDate ? ' · 实际 ' + p.actualDate : ''} · 任务 ${p.derivedDoneTasks}/${p.derivedTotalTasks} 已完成（派生计数）`, onClick: (e: any) => { e.stopPropagation(); focusRequirementAnimated(req.id, { record: true, proximity: 1, label: '靠近 ' + req.id }); }, onDoubleClick: (e: any) => { e.stopPropagation(); focusRequirementAnimated(req.id, { record: true, proximity: 1 }); } }, h('span', { className: 'dot', style: { width: size + 'px', height: size + 'px' } })), (showLabels && (p.state === 'current' || p.state === 'next')) ? h('span', { className: labelCls, style: { left: x + 'px' }, title: p.title }, p.state === 'current' ? p.title : '下一 · ' + p.title) : null); }).filter(Boolean);
      const drift = req.changes.length > 0 && slipDays(req) !== 0; const events = eventsOfReq(req).filter((e: any) => e.atMs); const evs = evidenceOfReq(req).filter((e: any) => e.observedMs); const docs = docsOfReq(req).filter((d: any) => d.updatedMs);
      return h('div', { className: 'req-timeline', 'data-role': 'timeline', onPointerDown, onPointerMove: undefined, title: tier === 'done' ? undefined : '双击需求或点“靠近”展开；滚轮缩放共享时间轴' },
        ...ticks.map((t: any) => h('div', { key: 'g' + t.t, className: 'tl-grid', style: { left: t.x + 'px' } })), nowX > -2 && nowX < timelineW + 2 ? h('div', { className: 'tl-nowline', style: { left: nowX + 'px' } }) : null,
        h('div', { className: 'tl-base' }),
        drift ? h('div', { className: 'tl-driftband', style: { left: Math.min(origX, dueX) + 'px', width: Math.max(3, Math.abs(dueX - origX)) + 'px' } }) : null,
        drift ? h('div', { className: 'tl-due orig', style: { left: origX + 'px' }, title: '原计划到期 ' + req.originalPlan }) : null,
        h('div', { className: 'tl-due', style: { left: dueX + 'px' }, title: '当前计划到期 ' + req.currentPlan }),
        ...nodes,
        showLabels ? h('span', { className: 'tl-due-label', style: { left: dueX + 'px' } }, fmtMD(req.currentPlan)) : null,
        tier !== 'done' ? events.slice(0, 5).map((e: any) => { const x = timelineX(e.atMs); return x > 5 && x < timelineW - 5 ? h('span', { key: e.id, className: 'tl-event', style: { left: x + 'px', top: '26%' }, title: `${e.label} · ${fmtDateTime(e.at)}` }) : null; }) : null,
        tier !== 'done' ? evs.slice(0, 6).map((e: any) => { const x = timelineX(e.observedMs); return x > 5 && x < timelineW - 5 ? h('span', { key: e.id, className: 'tl-evidence', style: { left: x + 'px', top: '76%' }, title: `证据 · ${e.label} · ${fmtDateTime(e.observedAt)}` }) : null; }) : null,
        tier !== 'done' ? docs.slice(0, 4).map((d: any) => { const x = timelineX(d.updatedMs); return x > 5 && x < timelineW - 5 ? h('span', { key: d.id, className: 'tl-doc', style: { left: x + 'px', top: '22%' }, title: `文档 · ${d.title} · 更新 ${fmtDateTime(d.updatedAt)}` }) : null; }) : null
      );
    }
    function renderFocusStage(req: any, p: number) {
      if (p <= 0.02) return null; const e = smooth(p); const color = colorOf(req); const reqTasks = req.tasks; const evidence = evidenceOfReq(req); const docs = docsOfReq(req); const acts = activitiesOfReq(req); const events = eventsOfReq(req); const owners = reqOwners(req); const sys = systems.get(req.systemId); const ph = phaseState(req);
      const slip = slipDays(req); const showJourney = smooth((p - 0.16) / 0.28); const showBottom = smooth((p - 0.42) / 0.3);
      const facts = h('div', { className: 'focus-facts' },
        h('div', { className: 'fk' }, req.id + ' · ' + req.systemName + ' · 需求全景'),
        h('div', { className: 'focus-bigdate' }, h('span', { className: 'd' }, fmtMD(req.currentPlan)), h('span', { className: 'drift' }, req.changes.length ? h('span', { className: 'badge drift' }, `改期${req.changes.length}次 · ${slip > 0 ? '+' : ''}${slip}天`) : h('span', { className: 'badge history' }, '暂无改期记录'))),
        h('p', { className: 'focus-cue', 'data-cur-cue': req.id }, `${req.id} · ${req.derivedDoneTasks}/${req.derivedTotalTasks} 任务已完成（派生计数） · ${req.lifecycleLabel} · 当前计划 ${req.currentPlan} · 下一节点 ${req.nextNode ? req.nextNode.title + (req.nextNode.plannedDate ? '（' + req.nextNode.plannedDate + '）' : '（日期 Unknown）') : '暂无记录'}。`),
        h('div', { className: 'fact-grid' },
          h('div', { className: 'fact' }, h('div', { className: 'k' }, '原计划 ORIGINAL'), h('div', { className: 'v' }, req.originalPlan)), h('div', { className: 'fact' }, h('div', { className: 'k' }, '当前计划 CURRENT'), h('div', { className: 'v' }, req.currentPlan)),
          h('div', { className: 'fact' }, h('div', { className: 'k' }, '生命周期'), h('div', { className: 'v' }, req.lifecycleLabel)), h('div', { className: 'fact' }, h('div', { className: 'k' }, '来源覆盖'), h('div', { className: 'v ' + (req.coverage !== 'complete' ? 'unknown' : '') }, req.coverageLabel + ' · 日程 ' + (COVERAGE_LABEL[req.scheduleCoverage] ?? req.scheduleCoverage))),
          h('div', { className: 'fact wide' }, h('div', { className: 'k' }, '来源限制 LIMITATIONS'), h('div', { className: 'v ' + (req.limitations.length ? 'unknown' : '') }, req.limitations.length ? req.limitations.join(' · ') : '来源未提供限制（complete）'))
        ),
        h('div', { className: 'focus-links' }, h('div', { className: 'lk' }, '改期历史 · 真实依据'), req.changes.length ? h('div', { className: 'history-list' }, ...req.changes.slice().reverse().map((c: any, i: number) => h('div', { className: 'history-item', key: i }, h('i', null), h('div', null, h('b', null, c.prior + ' → ' + c.next), (c.basis ? ' · ' + c.basis.label : ' · 依据字段未提供') + ` · 发生 ${fmtDateTime(c.occurredAt)} · ${c.basis?.source ?? '来源 Unknown'}`)))) : h('div', { className: 'empty-note' }, '暂无改期记录；不推测原因。')),
        h('div', { className: 'focus-links' }, h('div', { className: 'lk' }, '真实关系 · 沿关系横向探索'), h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px' } }, ...req.neighbors.slice(0, 8).map((nb: any) => h('button', { type: 'button', key: nb.requirementId, className: 'rel-chip', 'data-rel-target': nb.requirementId, title: nb.links[0]?.label || '真实关系', onClick: (ev: any) => { ev.stopPropagation(); migrateToRequirement(nb.requirementId); } }, nb.requirementId + ' · ' + (nb.links[0]?.kind === 'sharedPerson' ? '共事' : '关联')))), req.neighbors.length === 0 ? h('span', { className: 'empty-note' }, '暂无具名强关系；完整真实边保留在对象字段卡。') : null)
      );
      const journey = h('div', { className: 'focus-journey', style: { opacity: 0.15 + 0.85 * showJourney } },
        h('div', { className: 'focus-sec-head' }, h('span', { className: 't' }, '阶段与任务 · 从需求自然展开'), h('span', { className: 's' }, `${req.phasesCount} 阶段 · ${req.tasksCount} 任务 · 点击任务展开证据与活动`)),
        h('div', { className: 'phase-cols', style: { '--n': req.phases.length } }, ...req.phases.map((phase: any) => h('div', { key: phase.id, className: 'phase-col' + (phase.state === 'current' ? ' is-current' : phase.state === 'done' ? ' is-done' : '') },
          h('div', { className: 'phead' }, h('span', { className: 'pnum' }, `0${phase.ordinal + 1} · ${phase.kind}`), h('span', { className: 'pstate' }, phase.stateLabel)),
          h('h4', { title: phase.title }, phase.title),
          h('div', { className: 'pdates' }, `计划 ${phase.plannedDate ?? 'Unknown'}${phase.actualDate ? ' · 实际 ' + phase.actualDate : ''}`),
          ...phase.taskIds.map((tid: string) => { const task = v.byId.task.get(tid); if (!task) return null; const ownersTask = task.ownerIds.map((id: any) => v.byId.person.get(id)).filter(Boolean); return h('button', { type: 'button', key: task.id, className: 'task-node st-' + task.state + (taskId === task.id ? ' is-selected' : ''), 'data-task-node': task.id, title: `${task.id} · ${task.stateLabel}${task.plannedDate ? ' · 计划 ' + task.plannedDate : ''}`, onClick: (ev: any) => { ev.stopPropagation(); selectTask(task.id); } },
            h('span', { className: 'tt' }, h('i', null), task.title),
            h('span', { className: 'tm' }, ...ownersTask.slice(0, 3).map((p: any) => h('span', { key: p.id, className: 'task-avatar', style: { background: PALETTE[[...v.people].findIndex((x: any) => x.id === p.id) % PALETTE.length] }, title: `${p.name} · ${p.title}` }, p.name.slice(0, 1)))), ownersTask.length === 0 ? h('span', { className: 'muted' }, '负责人 Unknown') : null,
              task.evidenceIds.length ? h('span', { className: 'task-mini', title: '证据条数' }, '证 ' + task.evidenceIds.length) : null,
              task.documentIds.length ? h('span', { className: 'task-mini', title: '文档份数' }, '文 ' + task.documentIds.length) : null,
              task.activityIds.length ? h('span', { className: 'task-mini', title: 'Agent 活动条数' }, 'Agent ' + task.activityIds.length) : null,
            task.dependsOn?.length ? h('span', { className: 'dep' }, '↳ 依赖 ' + task.dependsOn.map((d: string) => d.replace('T-', '')).join(' · ')) : null
          ); })
        ))
      ));
      // Dependency curves: real task dependsOn edges within this requirement.
      const depTasks = req.tasks; const depEdges = (v.rawEdges || []).filter((edge: any) => edge.kind === 'dependsOn' && depTasks.some((t: any) => t.id === edge.from) && depTasks.some((t: any) => t.id === edge.to));
      const svgW = 560, svgH = 188; const maxPerPhase = Math.max(1, ...req.phases.map((p: any) => p.taskIds.length)); const nodePos = new Map(); for (const t of depTasks) { const px = 54 + (t.phaseOrdinal / Math.max(1, req.phases.length - 1)) * (svgW - 108); const localIdx = req.phases[t.phaseOrdinal].taskIds.indexOf(t.id); const py = maxPerPhase === 1 ? 94 : 58 + localIdx * (Math.min(70, 112 / Math.max(1, maxPerPhase - 1))); nodePos.set(t.id, { x: px, y: py }); }
      const depGraph = h('div', { className: 'lens' }, h('div', { className: 'lens-head' }, h('span', null, '任务依赖脉络 · 真实 dependsOn'), h('span', null, depEdges.length ? depEdges.length + ' 条依赖曲线' : '暂无任务依赖记录')),
        h('svg', { className: 'dep-svg', viewBox: `0 0 ${svgW} ${svgH}`, role: 'img', 'aria-label': '任务真实依赖关系曲线' }, h('defs', null, h('marker', { id: 'depArrow', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse' }, h('path', { d: 'M0 0 8 4 0 8Z', fill: '#b0bbd0' }))),
          ...depEdges.map((edge: any) => { const a = nodePos.get(edge.to); const b = nodePos.get(edge.from); if (!a || !b) return null; const dx = b.x - a.x; const c = Math.max(26, Math.abs(dx) * 0.45); const x1 = a.x + 46, y1 = a.y, x2 = b.x - 46, y2 = b.y; return h('path', { key: edge.id, className: 'dep-edge', d: `M${x1} ${y1} C${x1 + c} ${y1},${x2 - c} ${y2},${x2} ${y2}`, markerEnd: 'url(#depArrow)' }); }),
          ...depTasks.map((t: any) => { const pos = nodePos.get(t.id); if (!pos) return null; const selected = taskId === t.id; const col = statusColor(t); return h('g', { key: t.id, className: 'dep-node', transform: `translate(${pos.x - 48},${pos.y - 14})`, onClick: () => selectTask(t.id), style: { cursor: 'pointer' } }, h('rect', { x: 0, y: 0, width: 96, height: 28, rx: 8, fill: selected ? '#eef2ff' : '#fff', stroke: selected ? '#3454e8' : '#dce2ee', strokeWidth: selected ? 1.7 : 1 }), h('circle', { cx: 11, cy: 14, r: 3.6, fill: col }), h('text', { x: 19, y: 17.5 }, t.title.length > 7 ? t.title.slice(0, 7) + '…' : t.title)); })
        ), h('div', { className: 'empty-note', style: { padding: '0 2px' } }, '节点为真实任务；连线为真实 dependsOn；点击任一任务节点，在下方展开任务与来源证据。')
      );
      const evLens = h('div', { className: 'lens' }, h('div', { className: 'lens-head' }, h('span', null, '证据与来源 · 字段纪律'), h('span', null, evidence.length ? evidence.length + ' 条 · 点击查看真实字段卡' : '暂无记录')),
        evidence.length ? h('div', { className: 'lean-list' }, ...evidence.map((ev: any) => h('button', { type: 'button', key: ev.id, className: 'lean-item', 'data-open-inspector': 'evidence:' + ev.id, onClick: () => openInspector('evidence', ev.id) }, h('span', { className: 'l1' }, h('span', { className: 'tag ' + (ev.provenance === 'documented' ? 'ok' : ev.provenance === 'partial' ? 'warn' : 'miss') }, ev.provenance === 'documented' ? '时间+来源齐备' : ev.provenance === 'partial' ? '部分字段缺失 · 不应视为已核实' : '来源字段缺失 · Unknown'), ev.label), h('span', { className: 'l2' }, `${ev.id} · 观察 ${fmtDateTime(ev.observedAt)} · 来源 ${ev.source ?? 'Unknown'} · 版本 ${ev.version ?? 'Unknown'}`)))) : h('div', { className: 'empty-note' }, '暂无证据记录（来源未提供）。不推断已满足或未满足；不以 Agent 活动或空白替代证据。')
      );
      const ctxLens = h('div', { className: 'lens' }, h('div', { className: 'lens-head' }, h('span', null, '交付物 · 协作 · 活动与事件'), h('span', null, `${docs.length} 文档 · ${owners.length} 人员 · ${acts.length} 活动 · ${events.length} 事件`)),
        h('div', { className: 'lean-list' },
          ...docs.map((d: any) => h('button', { type: 'button', key: d.id, className: 'lean-item', 'data-open-inspector': 'document:' + d.id, onClick: () => openInspector('document', d.id) }, h('span', { className: 'l1' }, h('span', { className: 'tag' }, d.kind), d.title), h('span', { className: 'l2' }, `${d.id} · 版本 ${d.version} · 更新 ${fmtDateTime(d.updatedAt)}`))),
          ...owners.slice(0, 6).map((p: any) => h('button', { type: 'button', key: p.id, className: 'lean-item', 'data-open-inspector': 'person:' + p.id, onClick: () => openInspector('person', p.id) }, h('span', { className: 'l1' }, h('span', { className: 'tag' }, p.title), p.name), h('span', { className: 'l2' }, `${p.id} · ${p.role}${p.team ? ' · ' + p.team : ' · 团队 Unknown'} · 负责 ${p.ownedTaskIds.length} 项真实任务`))),
          ...acts.map((a: any) => h('button', { type: 'button', key: a.id, className: 'lean-item', 'data-open-inspector': 'agentActivity:' + a.id, onClick: () => openInspector('agentActivity', a.id) }, h('span', { className: 'l1' }, h('span', { className: 'tag ' + (a.status === 'completed' ? 'ok' : 'warn') }, a.statusLabel), `${a.agentName} · ${a.activity}`), h('span', { className: 'l2' }, `${a.id} · ${fmtDateTime(a.at)} · Agent 活动不代表任务或需求完成`))),
          ...events.slice(0, 3).map((ev: any) => h('button', { type: 'button', key: ev.id, className: 'lean-item', 'data-open-inspector': 'event:' + ev.id, onClick: () => openInspector('event', ev.id) }, h('span', { className: 'l1' }, h('span', { className: 'tag' }, ev.type), ev.label), h('span', { className: 'l2' }, `${ev.id} · ${fmtDateTime(ev.at)} · ${ev.source ?? '来源 Unknown'}`))),
          !docs.length && !owners.length && !acts.length && !events.length ? h('div', { className: 'empty-note' }, '暂无交付物、协作、活动或事件记录。') : null
        )
      );
      const activeTask = taskId ? v.byId.task.get(taskId) : null; const tray = activeTask && activeTask.requirementId === req.id ? h('div', { className: 'task-tray', 'data-task-tray': activeTask.id },
        h('div', { className: 'tray-head' }, h('strong', { style: { color: '#2d47c9', fontSize: '11px', letterSpacing: '.04em' } }, '任务记录'), h('span', { className: 'tid' }, activeTask.id), h('h3', null, activeTask.title), h('span', { className: 'badge ' + (activeTask.state === 'blocked' ? 'blocked' : activeTask.state === 'unknown' ? 'unknown' : activeTask.state === 'done' ? 'done' : 'phase') }, activeTask.stateLabel), h('button', { type: 'button', className: 'cur-btn ghost', style: { height: '24px', marginLeft: 'auto', padding: '0 7px', fontSize: '10px' }, onClick: () => selectTask(activeTask.id) }, '收起任务')),
        h('div', { className: 'tray-grid' },
          h('div', { className: 'tray-col' }, h('div', { className: 'tk' }, '原始字段 · 不补写 Unknown'), h('div', { className: 'kvline' }, '计划日期：', h('b', null, activeTask.plannedDate ?? 'Unknown'), ' · 实际日期：', h('b', { className: activeTask.actualDate ? '' : 'unk' }, activeTask.actualDate ?? '未提供')), h('div', { className: 'kvline' }, '源状态：', h('b', null, activeTask.state), '（' + activeTask.stateLabel + '） · 派生观察：', activeTask.derivedDone ? '源状态 done' : activeTask.derivedOverdue ? '已过计划时点且未完成' : '按源状态展示'), h('div', { className: 'kvline' }, '真实负责人：', activeTask.ownerIds.length ? activeTask.ownerIds.map((id: any) => { const p = v.byId.person.get(id); return p ? p.name + '（' + p.title + '）' : id; }).join('、') : h('span', { className: 'unk' }, '负责人 Unknown / 来源未提供')), h('div', { className: 'tk', style: { marginTop: '4px' } }, '真实前置依赖 dependsOn'), activeTask.dependsOn.length ? activeTask.dependsOn.map((depId: string) => { const d = v.byId.task.get(depId); return h('button', { type: 'button', key: depId, className: 'tray-chip', onClick: () => { if (d) { /* jump within same/other req */ if (d.requirementId === req.id) selectTask(d.id); else { migrateToRequirement(d.requirementId, { record: true }); setTimeout(() => { if (stateRef.current?.focusId === d.requirementId) commit({ ...stateRef.current, taskId: d.id }); }, 560); } } } }, d ? `${d.id} · ${d.title} · ${d.stateLabel}` : depId); }) : h('span', { className: 'kvline muted' }, '暂无前置依赖记录')),
          h('div', { className: 'tray-col' }, h('div', { className: 'tk' }, '证据与来源'), activeTask.evidenceIds.length ? activeTask.evidenceIds.map((id: string) => { const ev = v.byId.evidence.get(id); return ev ? h('button', { type: 'button', key: id, className: 'tray-chip', 'data-open-inspector': 'evidence:' + id, onClick: () => openInspector('evidence', id) }, h('span', { className: 'tag ' + (ev.provenance === 'documented' ? 'ok' : ev.provenance === 'partial' ? 'warn' : 'miss') }, ev.provenanceLabel), ev.label, h('small', null, fmtDateTime(ev.observedAt) + ' · ' + (ev.source ?? '来源 Unknown'))) : null; }) : h('div', { className: 'kvline unk' }, '暂无证据记录；不推断已满足或未满足。'), h('div', { className: 'tk', style: { marginTop: '4px' } }, '文档交付物'), activeTask.documentIds.length ? activeTask.documentIds.map((id: string) => { const d = v.byId.document.get(id); return d ? h('button', { type: 'button', key: id, className: 'tray-chip', 'data-open-inspector': 'document:' + id, onClick: () => openInspector('document', id) }, `${d.title}`, h('small', null, d.id + ' · 版本 ' + d.version)) : null; }) : h('div', { className: 'kvline unk' }, '暂无文档记录')),
          h('div', { className: 'tray-col' }, h('div', { className: 'tk' }, 'Agent 活动 · 不替代人工完成'), activeTask.activityIds.length ? activeTask.activityIds.map((id: string) => { const a = v.byId.agentActivity.get(id); return a ? h('button', { type: 'button', key: id, className: 'tray-chip', 'data-open-inspector': 'agentActivity:' + id, onClick: () => openInspector('agentActivity', id) }, h('span', { className: 'tag ' + (a.status === 'completed' ? 'ok' : 'warn') }, a.statusLabel), `${a.agentName} · ${a.activity}`, h('small', null, fmtDateTime(a.at) + ' · ' + a.summary)) : null; }) : h('div', { className: 'kvline unk' }, '暂无 Agent 活动记录。'), h('div', { className: 'kvline', style: { marginTop: '4px' } }, 'Agent 完成不等于任务或需求完成，也不替代业务验证。')),
        )) : null;
      return h('div', { className: 'focus-wrap', 'data-focus-wrap': req.id, style: { maxHeight: p >= 0.999 ? 'none' : Math.round(e * 1150) + 'px', opacity: clamp(0.15 + e * 1.25, 0, 1) } },
        h('div', { className: 'focus-inner', 'data-cur-focus': req.id, onPointerDown: (ev: any) => ev.stopPropagation(), onDoubleClick: (ev: any) => ev.stopPropagation() },
          h('div', { className: 'focus-top' }, facts, journey),
          showBottom > 0.02 ? h('div', { className: 'focus-bottom', style: { opacity: 0.1 + 0.9 * showBottom } }, depGraph, evLens, ctxLens) : null,
          tray
        )
      );
    }
    function renderRow(req: any, index: number) {
      const tierIdx = index; const isFocused = focusId === req.id && proximity > 0.02; let tier = 'mid'; if (req.lifecycle === 'completed') tier = 'done'; else if (tierIdx < 2) tier = 'lead'; else if (scoreReq(req) > 20) tier = 'rich'; const color = colorOf(req); const ph = phaseState(req); const owners = reqOwners(req); const evCount = req.evidenceIds.length; const docCount = req.documentIds.length; const actCount = req.activityIds.length; const blocked = blockedOf(req); const slip = slipDays(req); const overdue = req.derivedOverdue; const daysOver = overdue ? Math.max(1, Math.floor((nowMs - req.dueMs) / DAY_MS) + 1) : null; const daysLeft = !overdue && req.lifecycle === 'active' ? Math.ceil((req.dueMs - nowMs) / DAY_MS) : null; const showExtra = tier === 'lead' || tier === 'rich'; const showMeta = tier !== 'done';
      const badges = [
        req.changes.length ? h('span', { key: 'drift', className: 'badge drift', title: `原计划 ${req.originalPlan} → 当前计划 ${req.currentPlan} · ${req.changes.length} 次真实改期` }, `改期${req.changes.length}次 · ${slip > 0 ? '+' : ''}${slip}天`) : null,
        overdue ? h('span', { key: 'over', className: 'badge overdue', title: '派生观察：当前计划到期日早于观察时间，且需求仍在进行中' }, `逾期 ${daysOver} 天`) : (daysLeft !== null && daysLeft <= 3 && tier !== 'done' ? h('span', { key: 'soon', className: 'badge overdue', title: '派生观察：距当前计划到期日不足 3 天' }, daysLeft <= 0 ? '今日到期' : `临期 ${daysLeft} 天`) : null),
        null,
        req.lifecycle === 'completed' ? h('span', { key: 'hist', className: 'badge history' }, '已完成历史') : null,
        null,
      ].filter(Boolean);
      const identity = h('div', { className: 'req-idcol', style: { '--rc': color } },
        h('div', { className: 'req-headline' }, h('span', { className: 'req-id' }, req.id), h('span', { className: 'req-title', title: req.title }, req.title), h('span', { className: 'req-badges' }, ...badges), h('button', { type: 'button', className: 'req-focus-btn', title: '在当前位置展开这条需求（Alt + 滚轮或双击同样可连续靠近）', onClick: (ev: any) => { ev.stopPropagation(); if (isFocused) goOverview(); else focusRequirementAnimated(req.id, { record: true, proximity: 1 }); } }, isFocused ? '收起' : '靠近 ›')),
        showMeta ? h('div', { className: 'req-meta' },
          h('span', { className: 'phase-now' }, req.lifecycle === 'completed' ? '生命周期已完成' : (ph.cur ? `0${ph.cur.ordinal + 1} ${ph.cur.stateLabel}` : '阶段 Unknown') + (ph.cur ? ' · ' + ph.cur.title : '')),
          h('i', { className: 'sep' }), h('span', { className: 'next-node', title: '显式下一节点（独立于改期）' }, req.nextNode ? `下一节点 ${req.nextNode.title}${req.nextNode.plannedDate ? ' · ' + fmtMD(req.nextNode.plannedDate) : ' · 日期 Unknown'}` : '下一节点暂无记录'), h('i', { className: 'sep' }), h('span', { className: 'muted' }, `任务 ${req.derivedDoneTasks}/${req.derivedTotalTasks} 已完成（派生计数）`), tier !== 'done' && daysLeft !== null && !overdue ? h(React.Fragment, null, h('i', { className: 'sep' }), h('span', { className: 'muted', title: '当前计划到期日' }, daysLeft > 3 ? `临期 ${daysLeft} 天` : '')) : null
          , blocked > 0 ? h('span', { className: 'meta-block', title: '真实任务状态为 blocked 的数量（派生计数）' }, '· ' + blocked + ' 项任务受阻') : null, (req.coverage !== 'complete' || req.scheduleCoverage !== 'complete') ? h('span', { className: 'meta-warn', title: req.limitations.join('；') || '来源覆盖不完整' }, '· ' + (req.coverage === 'unknown' || req.scheduleCoverage === 'unknown' ? '来源覆盖未知' : '来源覆盖不完整')) : null
        ) : null,
        showExtra ? h('div', { className: 'req-extra' },
          h('span', { className: 'avatars' }, ...owners.slice(0, 3).map((p: any) => { const pi = [...v.people].findIndex((x: any) => x.id === p.id); return h('span', { key: p.id, className: 'avatar', style: { background: PALETTE[pi % PALETTE.length] }, title: `${p.name} · ${p.title}${p.team ? ' · ' + p.team : ''}` }, p.name.slice(0, 1)); })), owners.length ? h('span', { className: 'owner-names', title: owners.map((p: any) => p.name + ' · ' + p.title).join('；') }, owners[0].name + (owners.length > 1 ? ' 等' + owners.length + '人' : '' ) ) : h('span', { className: 'muted' }, '负责人 Unknown'),
          h('span', { className: 'counts', title: '该需求任务关联的真实对象数量' }, h('i', { style: { background: '#7860de' } }), `证${evCount}`, '·', h('i', { style: { background: '#2d9b91' } }), `文${docCount}`, '·', h('i', { style: { background: '#e59a35' } }), `Agent${actCount}`),
          ...req.neighbors.slice(0, 1).map((nb: any) => h('button', { type: 'button', key: nb.requirementId, className: 'rel-chip', 'data-rel-chip': nb.requirementId, title: nb.links[0]?.label || '真实关系', onClick: (ev: any) => { ev.stopPropagation(); migrateToRequirement(nb.requirementId); } }, nb.requirementId + ' · ' + (nb.links[0]?.kind === 'sharedPerson' ? '共事' : '关联'))), req.neighbors.length > 1 ? h('span', { className: 'rel-more', title: req.neighbors.slice(1).map((n: any) => n.requirementId).join('、') }, '+' + (req.neighbors.length - 1) + ' 关联') : null
        ) : null
      );
      return h('div', { key: req.id, className: 'req-row' + (isFocused ? ' is-focused' : ''), 'data-req-id': req.id, 'data-tier': isFocused ? 'lead' : tier, 'aria-label': `${req.id} ${req.title}`, onDoubleClick: (ev: any) => { if ((ev.target as HTMLElement).closest('button,.rel-chip,.req-focus-btn')) return; if (isFocused) goOverview(); else focusRequirementAnimated(req.id, { record: true, proximity: 1 }); }, onClick: (ev: any) => { if ((ev.target as HTMLElement).closest('button,.rel-chip,.tl-event,.focus-wrap')) return; if (!isFocused) { /* keep pointer-target stable; single click only highlights */ } } },
        identity, renderTimelineRow(req, isFocused ? 'lead' : tier), isFocused ? renderFocusStage(req, proximity) : null
      );
    }
    // ---- Inspector real-field card ----------------------------------------------------------------------------------------
    function renderInspector() { if (!selection) return null; const type = selection.type; const mapKey = type === 'agent' ? 'agent' : type; const obj = type === 'agent' ? { id: selection.id, title: v.agentActivities.find((a: any) => a.agentId === selection.id)?.agentName || selection.id } : v.byId[mapKey]?.get(selection.id); if (!obj) return null; let kind = TYPE_LABEL[type] || '对象'; let title = obj.title || obj.name || obj.label || obj.id; let rows: any[] = []; let sec: any = null;
      if (type === 'evidence') { kind = '证据 · EVIDENCE'; rows = [['对象 ID', obj.id], ['所属需求', obj.requirementId + ' · ' + obj.requirementTitle], ['关联任务', obj.taskId ?? 'Unknown'], ['节点 nodeId', obj.nodeId ?? 'Unknown'], ['观察时间 observedAt', fmtDateTime(obj.observedAt)], ['来源 source', obj.source ?? 'Unknown / 暂无记录'], ['版本 version', obj.version ?? 'Unknown'], ['来源字段', obj.provenance === 'documented' ? obj.provenanceLabel + '（仅字段齐备度，不代表业务已验证）' : obj.provenanceLabel + ' · 部分字段缺失 · 不应视为已核实（仅字段齐备度，不代表业务已验证）']]; sec = h('div', { className: 'ins-sec' }, h('b', null, '正式边 ' + obj.edges.length + ' 条'), ' · 来源快照 v' + v.version + '；supports/about 等真实关系保留在正式 edges 中。'); }
      else if (type === 'document') { kind = '文档 · DOCUMENT'; rows = [['对象 ID', obj.id], ['类型 kind', obj.kind], ['版本 version', obj.version], ['更新时间 updatedAt', fmtDateTime(obj.updatedAt)], ['关联引用 links', obj.links.length ? obj.links.join('、') : '暂无记录'], ['挂接任务', obj.relatedTaskIds.length ? obj.relatedTaskIds.join('、') : '暂无记录']]; sec = h('div', { className: 'ins-sec' }, '版本与 updatedAt 均为源字段；不推断审批或已签发状态。'); }
      else if (type === 'person') { kind = '人员 · PERSON'; const owned = obj.ownedTaskIds.map((id: any) => { const t = v.byId.task.get(id); return `${t.requirementId} / ${t.id} · ${t.title}`; }); rows = [['对象 ID', obj.id], ['角色 role', obj.role ?? 'Unknown'], ['职务 title', obj.title], ['团队 team', obj.team ?? 'Unknown / 暂无记录'], ['负责真实任务', owned.length ? owned.length + ' 项 · ' + owned.slice(0, 8).join('；') + (owned.length > 8 ? ' 等' : '') : '暂无 owned 记录'], ['参与需求', obj.participatedRequirementIds?.length ? obj.participatedRequirementIds.join('、') : '暂无 participatesIn 记录']]; sec = h('div', { className: 'ins-sec' }, h('b', null, '直接正式边 ' + obj.edges.length + ' 条'), '（owns/participatesIn/operates/supportedBy/collaboratesWith 等）；缺失只显示 Unknown。'); }
      else if (type === 'system') { kind = '系统 · SYSTEM'; const reqs = v.requirements.filter((r: any) => r.systemId === obj.id); rows = [['系统 ID', obj.id], ['名称', obj.name], ['类型 kind', obj.kind], ['承接需求', reqs.length + ' 条 · ' + reqs.map((r: any) => r.id).join('、')], ['正式边', String(v.rawEdges.filter((e: any) => e.from === obj.id || e.to === obj.id).length) + ' 条']]; sec = h('div', { className: 'ins-sec' }, '同系统需求在共享时间面上同色标识；可沿真实 belongsTo/relatedTo 关系迁移。'); }
      else if (type === 'event') { kind = '事件 · EVENT'; rows = [['事件 ID', obj.id], ['类型', obj.type], ['发生时间 at', fmtDateTime(obj.at)], ['内容', obj.label], ['所属需求', obj.requirementId ? obj.requirementId + ' · ' + obj.requirementTitle : 'Unknown'], ['对象 objectId', obj.objectId ?? 'Unknown'], ['来源 source', obj.source ?? 'Unknown']]; }
      else if (type === 'agentActivity') { kind = 'Agent 活动 · ACTIVITY'; rows = [['活动 ID', obj.id], ['Agent', obj.agentName + ' · ' + obj.agentId], ['活动类型', obj.activity], ['状态（源字段）', obj.status + '（' + obj.statusLabel + '）'], ['发生时间 at', fmtDateTime(obj.at)], ['所属需求', obj.requirementId ? obj.requirementId + ' · ' + obj.requirementTitle : 'Unknown'], ['对象 objectId', obj.objectId ?? 'Unknown'], ['摘要 summary', obj.summary]]; sec = h('div', { className: 'ins-sec' }, 'Agent 完成不是需求完成，也不替代业务验证。'); }
      else if (type === 'agent') { kind = 'Agent 身份 · AGENT'; const acts = v.agentActivities.filter((a: any) => a.agentId === obj.id); rows = [['Agent ID', obj.id], ['名称 agentName', acts[0]?.agentName ?? obj.title], ['活动数', String(acts.length)], ['状态（源字段）', acts.map((a: any) => `${a.id}:${a.status}`).join('；') || 'Unknown']]; sec = h('div', { className: 'ins-sec' }, h('b', null, acts.map((a: any) => a.id).join('、')), h('br', null), acts.map((a: any) => `${a.activity} · ${fmtDateTime(a.at)} · ${a.summary}`).join('；') + '。Agent 活动不代表需求完成或业务验证。'); }
      else if (type === 'requirement' || type === 'phase' || type === 'task') { kind = TYPE_LABEL[type]; rows = [['对象 ID', obj.id], ['标题', obj.title], ['状态', obj.stateLabel || obj.lifecycleLabel || obj.state || 'Unknown'], ['所属需求', obj.requirementId || obj.id]]; }
      else return null;
      return h('aside', { className: 'cur-inspector', id: 'cur-inspector', 'data-cur-inspector': type + ':' + obj.id, role: 'dialog', 'aria-label': kind + ' 真实字段卡' }, h('div', { className: 'ins-head' }, h('span', { className: 'ins-kind' }, kind + ' · 真实字段卡'), h('button', { type: 'button', className: 'ins-close', 'data-cur-close': '', 'aria-label': '关闭字段卡', onClick: closeInspector }, '×')), h('h3', null, title), h('dl', { className: 'ins-dl' }, ...rows.flatMap(([k, val], i) => [h('dt', { key: 'k' + i }, k), h('dd', { key: 'v' + i }, String(val ?? 'Unknown / 暂无记录'))])), sec, h('div', { className: 'ins-sec' }, '真实来源：正式授权 NextGen Workspace 快照 v' + v.version + ' · sourceRevision ' + v.sourceRevision + ' · digest ' + String(v.digest || '').slice(0, 24) + '…'));
    }
    // ---- Search / Accessible directory ------------------------------------------------------------------------------------
    function renderSearch() { if (!searchOpen) return null; const items = searchResults; const active = activeSafe(); const grouped: any[] = []; for (const it of items) { const last = grouped[grouped.length - 1]; if (last && last.type === it.type) last.items.push(it); else grouped.push({ type: it.type, items: [it] }); } const resultNodes: any[] = []; if (!items.length) resultNodes.push(h('div', { key: 'empty', style: { padding: '20px 15px', color: '#77849c', fontSize: '12px', lineHeight: 1.6 } }, query.trim() ? `未找到「${query}」对应的真实对象。试试对象 ID（R-101、PH-101-3、T-101-2-1、EVD-101-1、P-LIN、SYS-ATLAS）或业务关键词；输入 Unknown / partial 可定位真实缺失或部分字段对象。` : `输入关键词或对象 ID，跨 ${v.search.length} 个真实对象搜索：需求、阶段、任务、证据、文档、人员、系统、事件、Agent 活动。`)); for (const group of grouped) { resultNodes.push(h('div', { key: 'g-' + group.type, className: 'palette-group' }, TYPE_LABEL[group.type] + ' · ' + group.items.length)); (directoryMode && !query.trim() ? group.items : group.items.slice(0, 8)).forEach((it: any) => { const idx = Math.min(items.indexOf(it), items.length - 1); resultNodes.push(h('button', { type: 'button', key: it.type + ':' + it.id, className: 'palette-item' + (idx === active ? ' is-active' : ''), 'data-cur-result': it.type + ':' + it.id, onMouseEnter: () => setSearchActive(idx), onClick: () => openObject(it) }, h('span', { className: 'palette-badge' }, TYPE_LABEL[it.type].slice(0, 2)), h('span', { className: 'st' }, h('b', null, it.title), h('span', null, it.sub)))); }); }
      return h('div', { className: 'cur-overlay', onMouseDown: (e: any) => { if (e.target === e.currentTarget) setSearchOpen(false); } }, h('div', { className: 'cur-palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': directoryMode ? '真实业务对象目录' : '搜索真实对象' }, h('div', { className: 'palette-head' }, Icons(React, 'search', 16), h('input', { ref: searchInputRef, id: 'cur-search-input', value: query, placeholder: directoryMode ? '可访问目录 · Tab 浏览全部真实对象按钮；输入关键词筛选…' : '搜索需求、阶段、任务、证据、文档、人员、系统、事件、Agent… 试试 Unknown / partial', 'aria-label': directoryMode ? '真实业务对象目录' : '搜索真实对象', autoComplete: 'off', spellCheck: false, onChange: (e: any) => setQuery(e.target.value) }), h('kbd', { style: { font: '600 9.5px "Segoe UI",sans-serif', border: '1px solid #dbdce6', borderRadius: '5px', padding: '2px 6px', color: '#7b88a0', background: '#faf9f5' } }, 'Esc')), h('div', { className: 'palette-results', id: 'cur-search-results' }, ...resultNodes), h('div', { className: 'palette-foot' }, h('span', null, h('kbd', null, '↑'), h('kbd', null, '↓'), ' 选择'), h('span', null, h('kbd', null, 'Enter'), ' 定位并打开真实对象'), h('span', null, h('kbd', null, 'Esc'), ' 关闭'), h('span', { style: { marginLeft: 'auto' } }, `${items.length} 条结果 / ${v.search.length} 个真实对象`)))); }
    // ---- Main render -------------------------------------------------------------------------------------------------------
    const header = h('header', { className: 'cur-top' },
      h('div', { className: 'cur-brand' }, h('span', { className: 'cur-mark' }, 'W'), h('span', { className: 'cur-name' }, 'WorkNerve'), h('span', { className: 'cur-prod' }, 'Current · 需求动态')),
      h('div', { className: 'cur-spacer' }),
      h('div', { className: 'cur-source', title: '唯一事实来源：正式 NextGen Host 授权快照与真实 SSE；所有计数/对象由 API 数据实时派生' }, h('i', { className: busy ? 'busy' : '' }), h('b', null, 'NextGen 合成组合源'), h('span', null, `· REV ${v.sourceRevision} · 快照 v${v.version} · 观察 ${fmtClockSgt(v.observedAtMs)} SGT`)),
      h('div', { className: 'cur-actions', style: { display: 'flex', gap: '6px' } },
        h('button', { type: 'button', className: 'cur-btn', id: 'cur-search-btn', title: '搜索全部真实业务对象（Ctrl K 或 /）', onClick: () => openSearch('search') }, Icons(React, 'search'), '搜索 ', h('kbd', null, 'Ctrl K')),
        h('button', { type: 'button', className: 'cur-btn', id: 'cur-index-btn', title: '打开可访问业务对象目录（I）：全部真实对象的语义化按钮列表', onClick: () => openSearch('directory') }, '目录'),
        h('button', { type: 'button', className: 'cur-btn primary', id: 'cur-next-btn', disabled: busy, title: '调用正式 Host /control {action:"next"} 接收下一真实 revision；SSE 原位更新，保持当前观察', onClick: () => { void control('next'); } }, busy ? '正在接收…' : '接收 rev2 真实更新'),
        h('button', { type: 'button', className: 'cur-btn ghost', id: 'cur-revoke-btn', title: '调用正式 /control revoke：立即清空受限内容并关闭真实 SSE', onClick: () => { void control('revoke'); } }, '撤权'),
        h('button', { type: 'button', className: 'cur-btn ghost', title: '真实操作与数据说明（?）', onClick: () => flash('指向任一需求：Alt + 滚轮靠近 / 拉远（围绕指针下的对象连续展开，不换页）· 双击需求或点“靠近” · 滚轮 / Ctrl + 滚轮缩放共享时间精度 · 拖拽 / Shift + 滚轮平移 · Backspace / Esc 精确返回 · Ctrl+K 搜索 · I 目录。') }, '?')
      )
    );
    const hero = h('section', { className: 'cur-hero' },
      h('div', null, h('div', { className: 'cur-kicker' }, 'WORKNERVE CURRENT · 需求态势'), h('h1', null, '把每一条需求，', h('em', null, '放在同一张时间地图上。')), h('p', { className: 'cur-lead' }, heroLead)),
      h('div', { className: 'cur-date' }, h('div', { className: 'big' }, `${msToDate(nowMs).slice(5, 7)}.${msToDate(nowMs).slice(8, 10)}`, h('small', null, '周三 · 观察基准')), h('div', { className: 'sub' }, h('i', null), `快照观察 ${fmtDateTime(v.observedAt)} · 真实数据`))
    );
    const insights = h('div', { className: 'cur-insights' },
      h('span', { className: 'cur-stat cool' }, h('i', { style: { background: '#3454e8' } }), h('b', null, stats.requirements), ' 条需求'), h('span', { className: 'cur-stat' }, h('i', { style: { background: '#0b9a90' } }), h('b', null, stats.active), ' 进行中'), h('span', { className: 'cur-stat quiet' }, h('i', { style: { background: '#9aa5b8' } }), h('b', null, stats.completed), ' 已完成历史'),
      h('span', { className: 'cur-stat warm' }, h('i', { style: { background: '#ef5b47' } }), h('b', null, overdueReqs.length), ' 条已过当前计划（派生）'), h('span', { className: 'cur-stat warm' }, h('i', { style: { background: '#e98a52' } }), h('b', null, totalChanges), ` 次真实改期 · ${changedReqs.length} 条需求`), h('span', { className: 'cur-stat' }, h('i', { style: { background: '#9c6a1d' } }), h('b', null, incompleteReqs.length), ' 条来源不完整/未知'), h('span', { className: 'cur-stat' }, h('i', { style: { background: '#7860de' } }), h('b', null, missingEvidence), ' 条证据来源字段有缺口'), h('span', { className: 'cur-stat quiet' }, h('b', null, stats.phases), ' 阶段 · ', h('b', null, stats.tasks), ' 任务 · ', h('b', null, stats.people), ' 人员 · ', h('b', null, stats.evidence), ' 证据 · ', h('b', null, stats.agentActivities), ' Agent 活动 · ', h('b', null, stats.edges), ' 真实关系'),
      h('span', { className: 'cur-hint' }, h('kbd', null, 'Alt'), '+ 滚轮 靠近', h('span', { style: { opacity: .45 } }, '·'), h('kbd', null, 'Ctrl'), '+ 滚轮 时间精度', h('span', { style: { opacity: .45 } }, '·'), '双击深入', h('span', { style: { opacity: .45 } }, '·'), 'Backspace 返回')
    );
    const axisRow = h('div', { className: 'cur-axisrow' }, h('div', { className: 'cur-axis-left' }, '需求 / 当前阶段', h('span', null, `${v.requirements.length} 项 · 按关注度与时间组织`)), h('div', { className: 'cur-axis-track', ref: axisRef }, ...ticks.map((t: any) => h('div', { key: 'ax' + t.t, className: 'cur-axis-tick' + (new Date(t.t + 8 * HOUR_MS).getUTCDate() === 1 ? ' month' : ''), style: { left: t.x + 'px' } }, fmtAxis(t.t), h('i', null))), nowX > -30 && nowX < timelineW + 30 ? h('div', { className: 'cur-axis-now', style: { left: nowX + 'px' } }, '现在 ' + fmtClockSgt(nowMs) + ' SGT') : null));
    const rows = ordered.map((req: any, idx: number) => renderRow(req, idx));
    const board = h('main', { className: 'cur-board' }, h('div', { className: 'cur-scroll', ref: scrollRef, onScroll: syncScrollState }, axisRow, ...rows));
    const footMain = focusId && v.byId.requirement.get(focusId) ? (() => { const r = v.byId.requirement.get(focusId); const t = taskId ? v.byId.task.get(taskId) : null; return t ? `任务 ${t.id} · ${t.title} · ${t.stateLabel} · ${r.id}` : `正在贴近 ${r.id} · ${r.title} · ${Math.round(proximity * 100)}% 靠近 · ${r.derivedDoneTasks}/${r.derivedTotalTasks} 任务已完成（派生）· 当前计划 ${r.currentPlan}`; })() : `全景观察 · ${stats.requirements} 条真实需求 · ${stats.phases} 阶段 · ${stats.tasks} 任务 · 已完成 ${stats.tasksByState.done ?? 0} 条（真实状态计数）· 观察基准 ${fmtClockSgt(nowMs)} SGT`;
    const footer = h('footer', { className: 'cur-foot' }, h('span', { className: 'led' }), h('span', { className: 'fmain' }, footMain), h('span', { className: 'fk' }, '指向需求 · Alt+滚轮靠近 / 拉远'), h('span', null, h('span', { className: 'fk' }, '时间精度 '), h('b', null, visibleDays), ' 天'), h('span', { className: 'fk' }, '拖拽平移 · 滚轮缩放时间'), h('span', null, h('b', null, focusId ? '聚焦 ' + focusId + ' · ' + Math.round(proximity * 100) + '%' : '全景 · 共享时间轴')));
    const attachRoot = (el: any) => { rootRef.current = el; if (el) { el.__current = { getState: () => cloneState(stateRef.current), getView: () => viewRef.current, history: () => historyRef.current.map((x: any) => ({ label: x.label, focusId: x.state.focusId, camera: x.state.camera, proximity: x.state.proximity })) }; } }; return h('div', { className: 'cur-root' + (focusId ? ' is-zoomed' : ''), ref: attachRoot, tabIndex: 0, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, 'data-cur-app': '', 'data-cur-version': v.version, 'data-cur-focus-id': focusId || '', 'data-cur-proximity': proximity.toFixed(3), 'aria-label': 'WorkNerve Current 需求动态：共享时间地图与连续语义靠近' },
      h('style', null, CSS), header, hero, insights, board, footer,
      renderInspector(), notice ? h('div', { className: 'cur-toast', role: 'status' }, notice) : null, renderSearch()
    );
  };
}
