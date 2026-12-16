// Atlas 4.5.6 semantic tokens and shell chrome. Light and dark values follow
// docs baseline 01-Frontend-Design-Language §3; business components consume
// semantic variables only (no raw palette literals in component CSS modules).

export const TOKENS_CSS = `
.atlas-app {
  --atlas-font: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "Noto Sans CJK SC", sans-serif;
  /* Host DSH aliases drive the shared chrome surfaces; tuned fallbacks keep the
     Atlas observation palette if a host token is renamed or absent. */
  --atlas-shell:var(--dsw-alias-bg-base,#F6F7F9); --atlas-canvas:var(--dsw-alias-bg-layer-1,#FFFFFF);
  --atlas-header:var(--dsw-alias-bg-base,#F8F9FB); --atlas-index:var(--dsw-specific-sidebar-fill,#FBFCFD);
  --atlas-inspector:var(--dsw-alias-bg-layer-1,#FFFFFF);
  --atlas-ink:var(--dsw-alias-label-primary,#1C2129); --atlas-text:var(--dsw-alias-label-secondary,#394454);
  --atlas-muted:#536173; --atlas-dim:#606D7D;
  --atlas-border:var(--dsw-alias-border-l1,#DCE1E8); --atlas-hair:#E8EBEF; --atlas-grid:#EDF0F3; --atlas-weekend:#F7F8FA;
  --atlas-hover:#F3F6FA; --atlas-selected:#EDF3FC; --atlas-accent:var(--dsw-alias-brand-primary,#345FA6);
  --atlas-actual:#65768D; --atlas-plan:#A3AFBF;
  --atlas-activebg:var(--dsw-alias-bg-layer-2,#E9EFF9); --atlas-risk:#A23C24; --atlas-riskbg:#FDF0EA; --atlas-riskborder:#D49B87;
  --atlas-live:#247A59; --atlas-livebg:#E9F4EE; --atlas-today:#7A9DCD;
  --atlas-soon:#9A641B; --atlas-soon-bg:#FBEFD9; --atlas-today-deadline:#9A461B; --atlas-today-deadline-bg:#F9E4D5;
  --atlas-late:#B13C2D; --atlas-late-bg:#FCE9E5; --atlas-signal:#436EB5; --atlas-signal-success:#287B60;
  --atlas-brand-bg:#1C2129; --atlas-brand-ink:#FFFFFF; --atlas-pop-shadow:0 12px 34px rgba(28,33,41,.18); --atlas-modal-scrim:rgba(28,33,41,.24);
  --atlas-index-w:316px; --atlas-inspector-w:410px; --atlas-topbar-h:48px; --atlas-heading-h:76px;
  --atlas-toolbar-h:43px; --atlas-axis-h:58px; --atlas-footer-h:33px;
  --atlas-row-h:120px; --atlas-track-y:38px; --atlas-label-top:48px; --atlas-label-step:18px;
  --atlas-event-top-1:86px; --atlas-event-top-2:104px; --atlas-event-h:16px; --atlas-flag-top:5px;
  --atlas-ease:cubic-bezier(.2,.75,.2,1);
  height:100%; flex:1 1 auto; min-height:0; width:100%; position:relative; overflow:hidden; isolation:isolate;
  container-type:inline-size; container-name:atlas-app; display:flex; flex-direction:column; box-sizing:border-box;
  background:var(--atlas-shell); color:var(--atlas-ink); font:400 13px/1.45 var(--atlas-font);
  -webkit-font-smoothing:antialiased; text-align:left; letter-spacing:0;
}
.atlas-app[data-atlas-theme="dark"] {
  --atlas-shell:var(--dsw-alias-bg-base,#15171B); --atlas-canvas:var(--dsw-alias-bg-layer-1,#1C1F24);
  --atlas-header:var(--dsw-alias-bg-base,#20242A); --atlas-index:var(--dsw-specific-sidebar-fill,#1F2227);
  --atlas-inspector:var(--dsw-alias-bg-layer-1,#20242A);
  --atlas-ink:var(--dsw-alias-label-primary,#EDF0F4); --atlas-text:var(--dsw-alias-label-secondary,#C4CBD5);
  --atlas-muted:#AEB7C4; --atlas-dim:#929DAA;
  --atlas-border:var(--dsw-alias-border-l1,#343A43); --atlas-hair:#2B3139; --atlas-grid:#292E35; --atlas-weekend:#22262C;
  --atlas-hover:#282E37; --atlas-selected:#29384C; --atlas-accent:var(--dsw-alias-brand-primary,#91B6EF);
  --atlas-actual:#91A2B9; --atlas-plan:#687687;
  --atlas-activebg:var(--dsw-alias-bg-layer-2,#2A394E); --atlas-risk:#EAA18A; --atlas-riskbg:#382B28; --atlas-riskborder:#8D5E51;
  --atlas-live:#80C6A6; --atlas-livebg:#23392F; --atlas-today:#7294C4;
  --atlas-soon:#E8BD76; --atlas-soon-bg:#423523; --atlas-today-deadline:#FFC29B; --atlas-today-deadline-bg:#483029;
  --atlas-late:#F2A192; --atlas-late-bg:#442B2A; --atlas-signal:#9ABDF7; --atlas-signal-success:#8BC9AC;
  --atlas-brand-bg:#EDF0F4; --atlas-brand-ink:#1C2129; --atlas-pop-shadow:0 14px 38px rgba(0,0,0,.48); --atlas-modal-scrim:rgba(0,0,0,.46);
}
.atlas-app[data-density="compact"] {
  --atlas-row-h:96px; --atlas-track-y:30px; --atlas-label-top:39px; --atlas-label-step:16px;
  --atlas-event-top-1:59px; --atlas-event-top-2:77px; --atlas-event-h:16px; --atlas-flag-top:4px;
}
.atlas-app *, .atlas-app *::before, .atlas-app *::after { box-sizing:border-box; }
:where(.atlas-app) :where(button, input, select) { font-family:inherit; font-size:inherit; line-height:inherit; color:inherit; margin:0; }
:where(.atlas-app) :where(button) { border:0; background:none; padding:0; cursor:pointer; text-align:inherit; -webkit-tap-highlight-color:transparent; }
.atlas-app button:disabled { cursor:default; opacity:.55; }
.atlas-app button:focus-visible, .atlas-app input:focus-visible, .atlas-app select:focus-visible, .atlas-app [tabindex]:focus-visible {
  outline:2px solid var(--atlas-accent); outline-offset:2px;
}
.atlas-app .atlas-num { font-variant-numeric:tabular-nums; }
.atlas-app .atlas-sr { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; }

/* Top bar: 48px module identity, command hint, synthetic/demo badge, live state, theme */
.atlas-topbar { height:var(--atlas-topbar-h); flex:none; display:flex; align-items:center; gap:12px; padding:0 20px; background:var(--atlas-header); border-bottom:1px solid var(--atlas-border); }
.atlas-brand { display:flex; align-items:center; gap:9px; min-width:0; white-space:nowrap; }
.atlas-brand-mark { display:inline-flex; width:24px; height:24px; color:var(--atlas-brand-bg); flex:none; }
.atlas-brand-mark svg { display:block; width:24px; height:24px; }
.atlas-brand-name { font-size:13.5px; font-weight:620; color:var(--atlas-ink); letter-spacing:-.005em; }
.atlas-brand-sep { color:var(--atlas-dim); font-size:13px; margin:0 1px; }
.atlas-brand-module { color:var(--atlas-text); font-size:13px; }
.atlas-topbar-spacer { flex:1 1 auto; }
.atlas-topbar-actions { display:flex; align-items:center; gap:8px; min-width:0; }
.atlas-search-trigger { display:inline-flex; align-items:center; gap:7px; height:28px; padding:0 10px; color:var(--atlas-muted); border:1px solid transparent; border-radius:6px; font-size:12.5px; white-space:nowrap; }
.atlas-search-trigger:hover { background:var(--atlas-hover); color:var(--atlas-text); border-color:var(--atlas-hair); }
.atlas-kbd { display:inline-flex; align-items:center; height:18px; padding:0 5px; border:1px solid var(--atlas-border); border-radius:4px; background:var(--atlas-canvas); color:var(--atlas-dim); font:500 10.5px/1 var(--atlas-font); font-variant-numeric:tabular-nums; }
.atlas-synth-wrap { position:relative; }
.atlas-synth-trigger { display:inline-flex; align-items:center; gap:6px; height:28px; padding:0 9px; border:1px solid var(--atlas-border); border-radius:6px; background:var(--atlas-canvas); color:var(--atlas-text); font-size:12px; white-space:nowrap; }
.atlas-synth-trigger:hover, .atlas-synth-trigger[aria-expanded="true"] { background:var(--atlas-hover); border-color:var(--atlas-plan); }
.atlas-synth-trigger .atlas-synth-dot { width:7px; height:7px; border-radius:50%; border:1.5px solid var(--atlas-live); background:transparent; flex:none; }
.atlas-live-state { display:inline-flex; align-items:center; gap:5px; font-size:11.5px; color:var(--atlas-muted); white-space:nowrap; }
.atlas-live-state i { width:6px; height:6px; border-radius:50%; background:var(--atlas-live); display:inline-block; }
.atlas-live-state[data-state="unavailable"] i { background:var(--atlas-risk); }
.atlas-live-state[data-state="loading"] i { background:var(--atlas-plan); }
.atlas-icon-btn { width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; border:1px solid transparent; border-radius:6px; color:var(--atlas-muted); flex:none; }
.atlas-icon-btn:hover { background:var(--atlas-hover); color:var(--atlas-text); border-color:var(--atlas-hair); }
.atlas-icon-btn[aria-pressed="true"], .atlas-icon-btn[aria-expanded="true"] { background:var(--atlas-selected); color:var(--atlas-accent); border-color:color-mix(in srgb, var(--atlas-accent) 20%, transparent); }

/* 76px page title + real summary */
.atlas-heading { height:var(--atlas-heading-h); flex:none; display:flex; align-items:center; justify-content:space-between; gap:16px; padding:0 20px; background:var(--atlas-header); }
.atlas-heading-main { min-width:0; display:flex; flex-direction:column; justify-content:center; gap:4px; }
.atlas-heading h1 { margin:0; font-size:26px; line-height:1.2; font-weight:620; color:var(--atlas-ink); letter-spacing:-.015em; }
.atlas-summary { display:flex; align-items:center; flex-wrap:wrap; gap:4px 13px; min-height:18px; font-size:12px; color:var(--atlas-text); }
.atlas-summary-item { display:inline-flex; align-items:center; white-space:nowrap; }
.atlas-summary-item[data-tone="accent"] { color:var(--atlas-accent); }
.atlas-summary-item[data-tone="risk"] { color:var(--atlas-risk); }
.atlas-summary-item[data-tone="warning"] { color:var(--atlas-soon); }
.atlas-summary-empty { color:var(--atlas-dim); }
.atlas-observe-date { flex:none; text-align:right; }
.atlas-observe-date strong { display:block; font-size:13px; font-weight:600; color:var(--atlas-ink); line-height:1.5; white-space:nowrap; }
.atlas-observe-date span { display:block; margin-top:2px; font-size:11.5px; color:var(--atlas-dim); white-space:nowrap; }

/* 43px local toolbar */
.atlas-toolbar { height:var(--atlas-toolbar-h); flex:none; display:flex; align-items:center; gap:5px; padding:0 14px; background:var(--atlas-header); border-top:1px solid var(--atlas-border); border-bottom:1px solid var(--atlas-border); min-width:0; }
.atlas-tool-group { display:inline-flex; align-items:center; gap:2px; flex:none; }
.atlas-tool-btn { height:28px; min-width:28px; display:inline-flex; align-items:center; justify-content:center; gap:4px; padding:0 7px; border:1px solid transparent; border-radius:6px; color:var(--atlas-text); font-size:12px; white-space:nowrap; }
.atlas-tool-btn:hover { background:var(--atlas-hover); color:var(--atlas-ink); }
.atlas-tool-btn[data-active="true"] { background:var(--atlas-selected); color:var(--atlas-accent); border-color:color-mix(in srgb, var(--atlas-accent) 20%, transparent); }
.atlas-range-label { font-size:12.5px; font-weight:550; color:var(--atlas-ink); padding:0 5px; white-space:nowrap; font-variant-numeric:tabular-nums; }
.atlas-tool-sep { width:1px; height:18px; background:var(--atlas-border); margin:0 5px; flex:none; }
.atlas-tool-spacer { flex:1 1 auto; min-width:4px; }
.atlas-tool-label { font-size:11.5px; color:var(--atlas-muted); white-space:nowrap; }
.atlas-segmented { display:inline-flex; align-items:center; height:28px; padding:2px; background:var(--atlas-canvas); border:1px solid var(--atlas-border); border-radius:6px; flex:none; }
.atlas-segmented button { height:22px; padding:0 8px; border-radius:4px; font-size:11.5px; color:var(--atlas-muted); white-space:nowrap; }
.atlas-segmented button[aria-pressed="true"] { background:var(--atlas-selected); color:var(--atlas-accent); font-weight:600; }
.atlas-select { height:28px; max-width:128px; padding:0 22px 0 8px; border:1px solid var(--atlas-border); border-radius:6px; background:var(--atlas-canvas); color:var(--atlas-text); font-size:12px; white-space:nowrap; appearance:none; -webkit-appearance:none;
  background-image:linear-gradient(45deg, transparent 50%, var(--atlas-muted) 50%), linear-gradient(135deg, var(--atlas-muted) 50%, transparent 50%); background-position:calc(100% - 12px) 12px, calc(100% - 8px) 12px; background-size:4px 4px, 4px 4px; background-repeat:no-repeat; }
.atlas-select:hover { background-color:var(--atlas-hover); }
.atlas-zoom-readout { font-size:11px; color:var(--atlas-dim); min-width:58px; text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
.atlas-notice { font-size:11.5px; color:var(--atlas-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:250px; padding:0 4px; }

/* 33px footer legend */
.atlas-footer { height:var(--atlas-footer-h); flex:none; display:flex; align-items:center; gap:14px; padding:0 16px; background:var(--atlas-header); border-top:1px solid var(--atlas-border); font-size:11.5px; color:var(--atlas-muted); min-width:0; }
.atlas-legend { display:flex; align-items:center; flex-wrap:nowrap; gap:13px; min-width:0; white-space:nowrap; overflow:hidden; }
.atlas-legend-item { display:inline-flex; align-items:center; gap:5px; }
.atlas-legend-mark { width:10px; height:10px; display:inline-flex; align-items:center; justify-content:center; flex:none; color:var(--atlas-actual); }
.atlas-legend-mark.atlas-line-solid { width:15px; height:2px; border-radius:1px; background:var(--atlas-actual); }
.atlas-legend-mark.atlas-line-dash { width:15px; height:0; border-top:2px dotted var(--atlas-plan); }
.atlas-legend-mark.atlas-circle-outline { width:9px; height:9px; border-radius:50%; border:1.5px solid var(--atlas-accent); }
.atlas-legend-mark.atlas-flag { color:var(--atlas-accent); }
.atlas-legend-mark.atlas-event { color:var(--atlas-signal); }
.atlas-footer-hint { margin-left:auto; display:flex; align-items:center; gap:12px; color:var(--atlas-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.atlas-footer-hint b { font-weight:500; color:var(--atlas-muted); }

/* Quiet loading / empty / permission-unavailable states */
.atlas-state { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; padding:32px; text-align:center; background:var(--atlas-canvas); color:var(--atlas-text); }
.atlas-state-icon { width:34px; height:34px; display:flex; align-items:center; justify-content:center; border-radius:50%; background:var(--atlas-hover); color:var(--atlas-muted); }
.atlas-state[data-kind="revoked"] .atlas-state-icon { background:var(--atlas-late-bg); color:var(--atlas-late); }
.atlas-state h2 { margin:0; font-size:17px; font-weight:620; color:var(--atlas-ink); }
.atlas-state p { margin:0; max-width:440px; font-size:12.5px; color:var(--atlas-muted); line-height:1.65; }
.atlas-state-actions { display:flex; align-items:center; gap:8px; margin-top:6px; }
.atlas-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:30px; padding:0 11px; border:1px solid var(--atlas-border); border-radius:6px; background:var(--atlas-canvas); color:var(--atlas-text); font-size:12px; white-space:nowrap; }
.atlas-btn:hover:not(:disabled) { background:var(--atlas-hover); color:var(--atlas-ink); }
.atlas-btn[data-variant="primary"] { border-color:var(--atlas-accent); color:var(--atlas-accent); background:var(--atlas-selected); font-weight:550; }
.atlas-btn[data-variant="danger"] { color:var(--atlas-risk); border-color:var(--atlas-riskborder); background:var(--atlas-riskbg); }

@media (prefers-reduced-motion: reduce) {
  .atlas-app *, .atlas-app *::before, .atlas-app *::after { animation-duration:.001ms !important; animation-iteration-count:1 !important; transition-duration:.001ms !important; scroll-behavior:auto !important; }
}
`;
