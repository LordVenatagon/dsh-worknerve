// Fixed index + shared-coordinate, zoomable Atlas timeline canvas.

export const WORKSPACE_CSS = `
.atlas-workspace { flex:1 1 auto; min-height:0; min-width:0; display:flex; position:relative; background:var(--atlas-canvas); }
.atlas-index-pane { width:var(--atlas-index-w); flex:none; min-width:0; display:flex; flex-direction:column; background:var(--atlas-index); border-right:1px solid var(--atlas-border); position:relative; }
.atlas-index-resizer { position:absolute; top:0; right:-3px; bottom:0; width:6px; cursor:col-resize; z-index:8; }
.atlas-index-resizer:hover::after, .atlas-index-resizer.is-dragging::after { content:""; position:absolute; top:0; bottom:0; left:2px; width:2px; background:var(--atlas-accent); opacity:.45; }
.atlas-index-head { height:var(--atlas-axis-h); flex:none; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:0 18px 0 20px; border-bottom:1px solid var(--atlas-border); background:var(--atlas-header); color:var(--atlas-text); font-size:12.5px; font-weight:600; }
.atlas-index-head .atlas-count { font-size:11.5px; font-weight:450; color:var(--atlas-dim); }
.atlas-index-scroll { flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden; background:var(--atlas-index); }
.atlas-index-row { height:var(--atlas-row-h); position:relative; border-bottom:1px solid var(--atlas-hair); background:var(--atlas-index); }
.atlas-index-row:hover { background:var(--atlas-hover); }
.atlas-index-row.is-selected { background:var(--atlas-selected); }
.atlas-index-row.is-selected::before { content:""; position:absolute; left:0; top:0; bottom:0; width:2px; background:var(--atlas-accent); }
.atlas-index-hit { width:100%; height:100%; display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:12px; align-items:center; padding:12px 16px 12px 20px; position:relative; }
.atlas-index-row.has-changes .atlas-index-hit { padding-bottom:27px; }
.atlas-index-main { min-width:0; display:flex; flex-direction:column; justify-content:center; gap:7px; }
.atlas-index-title { font-size:15px; line-height:19px; font-weight:620; color:var(--atlas-ink); max-height:38px; overflow:hidden; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow-wrap:anywhere; }
.atlas-index-row.is-selected .atlas-index-title { color:var(--atlas-accent); }
.atlas-index-meta { display:flex; align-items:center; flex-wrap:wrap; gap:4px 7px; min-width:0; font-size:12px; line-height:1.35; color:var(--atlas-muted); white-space:nowrap; overflow:hidden; }
.atlas-index-phase { display:inline-flex; align-items:center; gap:5px; color:var(--atlas-text); font-weight:500; max-width:140px; overflow:hidden; text-overflow:ellipsis; }
.atlas-index-phase::before { content:""; width:5px; height:5px; border-radius:50%; background:var(--atlas-actual); flex:none; }
.atlas-index-phase[data-current="true"]::before { background:var(--atlas-accent); }
.atlas-index-id { color:var(--atlas-dim); font-size:11px; font-weight:450; letter-spacing:.01em; }
.atlas-index-change { position:absolute; left:20px; bottom:11px; display:inline-flex; align-items:center; gap:4px; height:19px; padding:0 2px; border-radius:4px; color:var(--atlas-accent); font-size:11.5px; font-weight:500; white-space:nowrap; }
.atlas-index-change:hover { text-decoration:underline; text-underline-offset:2px; }
.atlas-index-change svg { flex:none; }
.atlas-index-nochange { position:absolute; left:20px; bottom:11px; font-size:11px; color:var(--atlas-dim); }
.atlas-countdown { display:flex; flex-direction:column; align-items:flex-end; justify-content:center; gap:2px; min-width:74px; max-width:112px; text-align:right; }
.atlas-countdown-next { font-size:11.5px; font-weight:550; color:var(--atlas-text); line-height:1.3; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:112px; }
.atlas-countdown-primary { font-size:18px; line-height:1.25; font-weight:640; color:var(--atlas-ink); white-space:nowrap; font-variant-numeric:tabular-nums; letter-spacing:-.01em; }
.atlas-countdown-detail { font-size:10.5px; line-height:1.3; color:var(--atlas-dim); white-space:nowrap; font-variant-numeric:tabular-nums; }
.atlas-countdown[data-tone="soon"] .atlas-countdown-primary { color:var(--atlas-soon); }
.atlas-countdown[data-tone="today"] .atlas-countdown-primary { color:var(--atlas-today-deadline); }
.atlas-countdown[data-tone="late"] .atlas-countdown-primary { color:var(--atlas-late); }
.atlas-countdown[data-tone="unknown"] .atlas-countdown-primary, .atlas-countdown[data-tone="done"] .atlas-countdown-primary { color:var(--atlas-muted); font-size:15px; }
.atlas-app[data-density="compact"] .atlas-index-hit { padding-top:7px; padding-bottom:7px; }
.atlas-app[data-density="compact"] .atlas-index-row.has-changes .atlas-index-hit { padding-bottom:23px; }
.atlas-app[data-density="compact"] .atlas-index-main { gap:4px; }
.atlas-app[data-density="compact"] .atlas-index-title { font-size:14.5px; line-height:17px; max-height:34px; }
.atlas-app[data-density="compact"] .atlas-index-change, .atlas-app[data-density="compact"] .atlas-index-nochange { bottom:7px; }
.atlas-app[data-density="compact"] .atlas-countdown-primary { font-size:16px; }

/* Main stage: responsive date ruler + clipped, pannable time canvas */
.atlas-stage { flex:1 1 auto; min-width:0; min-height:0; display:flex; flex-direction:column; position:relative; background:var(--atlas-canvas); }
.atlas-axis { height:var(--atlas-axis-h); flex:none; position:relative; overflow:hidden; background:var(--atlas-header); border-bottom:1px solid var(--atlas-border); cursor:ew-resize; user-select:none; }
.atlas-month { position:absolute; top:6px; transform:translateX(0); font-size:11.5px; line-height:1.4; font-weight:550; color:var(--atlas-muted); white-space:nowrap; pointer-events:none; }
.atlas-axis-tick { position:absolute; top:27px; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:3px; color:var(--atlas-text); font-size:12.5px; line-height:17px; font-weight:450; white-space:nowrap; pointer-events:none; font-variant-numeric:tabular-nums; }
.atlas-axis-tick::after { content:""; width:1px; height:5px; background:var(--atlas-border); }
.atlas-axis-tick.is-weekend { color:var(--atlas-dim); }
.atlas-axis-tick.is-today { color:var(--atlas-accent); font-weight:650; }
.atlas-axis-tick.is-today::after { background:var(--atlas-today); }
.atlas-today-tag { position:absolute; top:5px; transform:translateX(-50%); height:18px; display:inline-flex; align-items:center; padding:0 6px; border:1px solid color-mix(in srgb, var(--atlas-today) 30%, transparent); border-radius:4px; background:var(--atlas-activebg); color:var(--atlas-accent); font-size:10.5px; font-weight:600; line-height:1; white-space:nowrap; pointer-events:none; z-index:2; font-variant-numeric:tabular-nums; }

.atlas-canvas { flex:1 1 auto; min-height:0; position:relative; overflow:hidden; background:var(--atlas-canvas); cursor:grab; user-select:none; }
.atlas-canvas.is-dragging { cursor:grabbing; }
.atlas-canvas-back { position:absolute; inset:0; overflow:hidden; pointer-events:none; z-index:0; }
.atlas-rows { position:absolute; inset:0; overflow-y:auto; overflow-x:hidden; z-index:2; }
.atlas-row { height:var(--atlas-row-h); position:relative; overflow:hidden; border-bottom:1px solid var(--atlas-hair); background:transparent; }
.atlas-row-back, .atlas-row-grid { position:absolute; inset:0; pointer-events:none; }
.atlas-row-back { overflow:hidden; }
.atlas-weekend-col { position:absolute; top:0; bottom:0; background:var(--atlas-weekend); }
.atlas-row-tint { position:absolute; inset:0; background:color-mix(in srgb, var(--atlas-selected) 36%, transparent); }
.atlas-row-grid { z-index:1; overflow:hidden; }
.atlas-grid-line { position:absolute; top:0; bottom:0; width:1px; background:var(--atlas-grid); }
.atlas-grid-today { position:absolute; top:0; bottom:0; width:1px; background:var(--atlas-today); opacity:.8; }
.atlas-track-svg { position:absolute; left:0; top:0; width:100%; height:100%; pointer-events:none; z-index:2; overflow:visible; }
.atlas-track-plan { stroke:var(--atlas-plan); stroke-width:1.5; stroke-dasharray:1.5 4.5; fill:none; stroke-linecap:round; }
.atlas-track-actual { stroke:var(--atlas-actual); stroke-width:2; fill:none; stroke-linecap:round; }

.atlas-plan-flag { position:absolute; top:var(--atlas-flag-top); height:18px; display:inline-flex; align-items:center; gap:4px; padding:0 6px; border:1px solid var(--atlas-border); border-radius:4px; background:var(--atlas-canvas); color:var(--atlas-muted); font-size:11px; line-height:1; white-space:nowrap; z-index:6; font-variant-numeric:tabular-nums; }
.atlas-flag-stem { position:absolute; width:1px; height:10px; background:var(--atlas-plan); opacity:.65; z-index:3; pointer-events:none; }
.atlas-plan-flag:hover { color:var(--atlas-ink); border-color:var(--atlas-plan); background:var(--atlas-hover); }
.atlas-plan-flag[data-atlas-plan-flag="original"] { border-style:dashed; border-color:var(--atlas-plan); color:var(--atlas-text); }
.atlas-plan-flag[data-atlas-plan-flag="current"] { border-color:var(--atlas-accent); color:var(--atlas-accent); background:var(--atlas-activebg); font-weight:600; }
.atlas-plan-flag[data-atlas-plan-flag="intermediate"] { border-color:var(--atlas-border); color:var(--atlas-muted); }
.atlas-plan-flag[data-atlas-plan-flag="planned-only"] { border-color:var(--atlas-plan); color:var(--atlas-text); }
.atlas-plan-flag svg { flex:none; }

.atlas-node { position:absolute; top:calc(var(--atlas-track-y) - 6px); transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:5px; z-index:5; color:var(--atlas-muted); white-space:nowrap; border-radius:5px; }
.atlas-node-glyph { width:10px; height:10px; border-radius:50%; border:1.5px solid var(--atlas-plan); background:var(--atlas-canvas); position:relative; flex:none; box-sizing:border-box; }
.atlas-node.is-done .atlas-node-glyph { background:var(--atlas-canvas); border-color:var(--atlas-plan); border-style:dashed; }
.atlas-node.is-current .atlas-node-glyph { width:14px; height:14px; background:var(--atlas-canvas); border:2px solid var(--atlas-accent); box-shadow:0 0 0 4px color-mix(in srgb, var(--atlas-accent) 18%, transparent); }
.atlas-node.is-current .atlas-node-glyph::after { content:""; position:absolute; inset:-5px; border-radius:50%; border:1.5px solid var(--atlas-accent); opacity:.24; }
.atlas-node.is-next .atlas-node-glyph { width:12px; height:12px; border:1.75px solid var(--atlas-accent); background:var(--atlas-canvas); }
.atlas-node.is-later .atlas-node-glyph { border-color:var(--atlas-plan); background:var(--atlas-canvas); }
.atlas-node.is-unknown .atlas-node-glyph { border-style:dashed; border-color:var(--atlas-plan); }
.atlas-node.is-milestone .atlas-node-glyph { border-radius:2px; transform:rotate(45deg); width:9px; height:9px; }
.atlas-node.is-current.is-milestone .atlas-node-glyph { width:12px; height:12px; }
.atlas-node-label { position:absolute; left:50%; top:16px; font-size:13px; line-height:18px; min-height:18px; font-weight:500; color:var(--atlas-text); padding:0 2px; border-radius:3px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.atlas-node.is-done .atlas-node-label { color:var(--atlas-text); font-weight:550; }
.atlas-node.is-current .atlas-node-label { color:var(--atlas-accent); font-weight:650; }
.atlas-node.is-next .atlas-node-label { color:var(--atlas-ink); font-weight:600; }
.atlas-node.is-later .atlas-node-label { color:var(--atlas-muted); }
.atlas-node:hover .atlas-node-glyph { border-color:var(--atlas-accent); }
.atlas-node:hover .atlas-node-label { background:var(--atlas-hover); color:var(--atlas-ink); }
.atlas-node:focus-visible { outline:2px solid var(--atlas-accent); outline-offset:3px; }
.atlas-node.is-selected .atlas-node-label { background:var(--atlas-selected); color:var(--atlas-accent); }
.atlas-node.is-current.is-selected .atlas-node-glyph { box-shadow:0 0 0 4px color-mix(in srgb, var(--atlas-accent) 28%, transparent), 0 0 0 1px var(--atlas-accent); }

.atlas-change-event { position:absolute; transform:translateX(-50%); height:var(--atlas-event-h,16px); display:inline-flex; align-items:center; gap:4px; padding:0 6px; border:1px solid var(--atlas-border); border-radius:4px; background:var(--atlas-canvas); color:var(--atlas-text); font-size:11.5px; line-height:1; white-space:nowrap; z-index:5; font-variant-numeric:tabular-nums; box-shadow:0 1px 2px color-mix(in srgb, var(--atlas-ink) 6%, transparent); }
.atlas-change-event[data-lane="0"] { top:var(--atlas-event-top-1); }
.atlas-change-event[data-lane="1"] { top:var(--atlas-event-top-2); }
.atlas-change-event svg { flex:none; color:var(--atlas-signal); }
.atlas-change-event:hover { border-color:var(--atlas-accent); background:var(--atlas-hover); color:var(--atlas-ink); }
.atlas-change-event.is-selected { border-color:var(--atlas-accent); background:var(--atlas-activebg); color:var(--atlas-accent); font-weight:550; }
.atlas-change-event.is-selected svg { color:var(--atlas-accent); }
.atlas-canvas-hint { position:absolute; left:18px; bottom:10px; z-index:3; display:inline-flex; align-items:center; gap:5px; color:var(--atlas-dim); font-size:11px; line-height:1.4; pointer-events:none; }
.atlas-app[data-atlas-zoom="overview"] .atlas-plan-flag { height:16px; padding:0 4px; font-size:11px; }
.atlas-app[data-atlas-zoom="overview"] .atlas-plan-flag svg { display:none; }
.atlas-app[data-atlas-zoom="overview"] .atlas-change-event { padding:0 6px; font-size:11.5px; }
.atlas-empty-canvas { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; color:var(--atlas-muted); font-size:12.5px; text-align:center; padding:24px; z-index:3; }
.atlas-empty-canvas strong { font-size:14px; color:var(--atlas-text); font-weight:600; }

@keyframes atlas-breathe {
  0%, 100% { opacity:.08; transform:scale(.94); }
  50% { opacity:.28; transform:scale(1.1); }
}

@container atlas-app (max-width: 1150px) {
  .atlas-search-trigger .atlas-kbd { display:none; }
  .atlas-footer-hint { display:none; }
  .atlas-zoom-readout { display:none; }
  .atlas-index-hit { padding-left:16px; padding-right:12px; }
  .atlas-index-change, .atlas-index-nochange { left:16px; }
  .atlas-toolbar { padding:0 10px; }
  .atlas-heading { padding:0 16px; }
  .atlas-topbar { padding:0 16px; }
}
@container atlas-app (max-width: 860px) {
  .atlas-brand-module, .atlas-brand-sep { display:none; }
  .atlas-search-trigger span.atlas-search-label { display:none; }
  .atlas-toolbar .atlas-tool-label { display:none; }
  .atlas-toolbar .atlas-source-mode { display:none; }
  .atlas-heading h1 { font-size:23px; }
  .atlas-observe-date span { display:none; }
}
/* Explicit type hierarchy (never rely on inherited button shorthand). */
.atlas-tool-btn { font-size:12px; line-height:1.2; }
.atlas-segmented button { font-size:12px; line-height:1.2; }
.atlas-select { font-size:12px; line-height:1.2; }
.atlas-tool-label { font-size:11.5px; }
.atlas-legend-item { font-size:11px; }
.atlas-legend-mark.atlas-circle-current { width:9px; height:9px; border-radius:50%; border:2px solid var(--atlas-accent); background:var(--atlas-canvas); box-shadow:0 0 0 2px color-mix(in srgb, var(--atlas-accent) 18%, transparent); }
`;
