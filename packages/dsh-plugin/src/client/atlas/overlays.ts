// On-demand adaptive Inspector, restrained synthetic-source popover and command palette.

export const OVERLAYS_CSS = `
/* Inspector: closed by default; 410px inline in wide main panels, overlay drawer in narrow ones */
.atlas-inspector { width:var(--atlas-inspector-w); flex:none; min-width:0; display:flex; flex-direction:column; background:var(--atlas-inspector); border-left:1px solid var(--atlas-border); position:relative; z-index:20; animation:atlas-inspector-in .24s var(--atlas-ease); }
@keyframes atlas-inspector-in { from { opacity:.55; transform:translateX(10px); } to { opacity:1; transform:translateX(0); } }
.atlas-inspector-head { flex:none; position:relative; padding:15px 44px 13px 18px; border-bottom:1px solid var(--atlas-hair); background:var(--atlas-inspector); }
.atlas-inspector-eyebrow { display:flex; align-items:center; gap:6px; font-size:11px; line-height:1.3; color:var(--atlas-muted); font-weight:500; margin-bottom:4px; }
.atlas-inspector-eyebrow svg { color:var(--atlas-accent); }
.atlas-inspector-title { margin:0; font-size:21px; line-height:1.35; font-weight:650; color:var(--atlas-ink); letter-spacing:-.01em; overflow-wrap:anywhere; }
.atlas-inspector-sub { margin-top:5px; display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:12px; color:var(--atlas-muted); }
.atlas-inspector-close { position:absolute; top:12px; right:12px; }
.atlas-inspector-scroll { flex:1 1 auto; min-height:0; overflow-y:auto; padding:14px 18px 26px; scrollbar-gutter:stable; }
.atlas-insp-section { padding-bottom:14px; margin-bottom:14px; border-bottom:1px solid var(--atlas-hair); }
.atlas-insp-section:last-child { border-bottom:0; margin-bottom:0; padding-bottom:0; }
.atlas-insp-section > h3 { margin:0 0 8px; font-size:12px; line-height:1.4; font-weight:650; color:var(--atlas-text); letter-spacing:.01em; display:flex; align-items:center; gap:6px; }
.atlas-insp-section > h3 .atlas-insp-hint { margin-left:auto; font-weight:450; font-size:11px; color:var(--atlas-dim); }
.atlas-insp-note { margin:6px 0 0; font-size:11.5px; line-height:1.6; color:var(--atlas-dim); }
.atlas-badge { display:inline-flex; align-items:center; height:20px; padding:0 7px; border:1px solid var(--atlas-border); border-radius:999px; font-size:11px; line-height:1; font-weight:550; color:var(--atlas-text); white-space:nowrap; }
.atlas-badge[data-tone="accent"] { border-color:color-mix(in srgb, var(--atlas-accent) 32%, transparent); color:var(--atlas-accent); background:var(--atlas-activebg); }
.atlas-badge[data-tone="live"] { border-color:color-mix(in srgb, var(--atlas-live) 32%, transparent); color:var(--atlas-live); background:var(--atlas-livebg); }
.atlas-badge[data-tone="risk"] { border-color:var(--atlas-riskborder); color:var(--atlas-risk); background:var(--atlas-riskbg); }
.atlas-badge[data-tone="muted"] { color:var(--atlas-muted); background:var(--atlas-hover); }

.atlas-insp-primary { display:flex; flex-direction:column; gap:6px; }
.atlas-insp-kicker { font-size:11px; color:var(--atlas-muted); }
.atlas-insp-primary-main { font-size:19px; font-weight:620; line-height:1.3; color:var(--atlas-ink); font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
.atlas-insp-primary-main[data-tone="accent"] { color:var(--atlas-accent); }
.atlas-insp-primary-main[data-tone="soon"] { color:var(--atlas-soon); }
.atlas-insp-primary-main[data-tone="today"] { color:var(--atlas-today-deadline); }
.atlas-insp-primary-main[data-tone="late"], .atlas-insp-primary-main[data-tone="risk"] { color:var(--atlas-late); }
.atlas-insp-primary-sub { font-size:12px; color:var(--atlas-muted); line-height:1.55; }

.atlas-insp-plans { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.atlas-insp-plan { padding:8px 10px; border:1px solid var(--atlas-hair); border-radius:6px; background:var(--atlas-canvas); min-width:0; }
.atlas-insp-plan[data-plan="current"] { border-color:var(--atlas-accent); background:var(--atlas-activebg); }
.atlas-insp-plan[data-plan="original"] { border-style:dashed; border-color:var(--atlas-plan); background:var(--atlas-index); }
.atlas-insp-plan-label { display:block; font-size:10.5px; color:var(--atlas-muted); margin-bottom:3px; }
.atlas-insp-plan-value { display:block; font-size:17px; line-height:1.25; font-weight:620; color:var(--atlas-ink); font-variant-numeric:tabular-nums; white-space:nowrap; }
.atlas-insp-plan[data-plan="current"] .atlas-insp-plan-value { color:var(--atlas-accent); }
.atlas-insp-plan-sub { display:block; margin-top:3px; font-size:10.5px; color:var(--atlas-dim); }

.atlas-insp-change-focus { padding:10px 11px; border:1px solid color-mix(in srgb, var(--atlas-accent) 24%, var(--atlas-border)); border-left:3px solid var(--atlas-accent); border-radius:6px; background:var(--atlas-activebg); }
.atlas-insp-change-focus[data-tone="muted"] { border-color:var(--atlas-hair); border-left-color:var(--atlas-plan); background:var(--atlas-index); }
.atlas-change-route { display:flex; align-items:center; flex-wrap:wrap; gap:5px 7px; font-size:14px; font-weight:620; color:var(--atlas-ink); font-variant-numeric:tabular-nums; }
.atlas-change-route .atlas-route-arrow { color:var(--atlas-dim); font-weight:450; }
.atlas-change-route .atlas-route-next { color:var(--atlas-accent); }
.atlas-change-delta { display:inline-flex; align-items:center; height:18px; padding:0 5px; border-radius:4px; background:var(--atlas-canvas); border:1px solid var(--atlas-border); color:var(--atlas-muted); font-size:10.5px; font-weight:500; }
.atlas-change-meta { margin-top:6px; display:grid; gap:3px; font-size:11.5px; line-height:1.55; color:var(--atlas-text); }
.atlas-change-meta b { font-weight:600; color:var(--atlas-muted); margin-right:4px; }
.atlas-basis-box { margin-top:8px; padding:7px 8px; border:1px solid var(--atlas-hair); border-radius:5px; background:var(--atlas-canvas); font-size:11.5px; line-height:1.55; color:var(--atlas-text); overflow-wrap:anywhere; }
.atlas-basis-box strong { display:block; font-weight:600; color:var(--atlas-ink); }
.atlas-basis-box span { display:block; color:var(--atlas-muted); }
.atlas-basis-box .atlas-basis-id { font-size:10.5px; color:var(--atlas-dim); }

.atlas-insp-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:1px; }
.atlas-insp-list > li { min-width:0; }
.atlas-insp-row-btn { width:100%; display:flex; align-items:center; gap:8px; padding:6px 7px; margin:0 -7px; border-radius:5px; width:calc(100% + 14px); font-size:12px; line-height:1.45; color:var(--atlas-text); }
.atlas-insp-row-btn:hover { background:var(--atlas-hover); color:var(--atlas-ink); }
.atlas-insp-row-btn.is-selected { background:var(--atlas-selected); color:var(--atlas-accent); }
.atlas-insp-row-btn svg { flex:none; color:var(--atlas-muted); }
.atlas-insp-row-btn.is-current svg { color:var(--atlas-accent); }
.atlas-insp-node-state { flex:none; min-width:50px; font-size:10.5px; color:var(--atlas-muted); }
.atlas-insp-row-main { flex:1 1 auto; min-width:0; overflow-wrap:anywhere; }
.atlas-insp-row-main strong { font-weight:600; color:inherit; }
.atlas-insp-row-main small { display:block; font-size:10.5px; font-weight:400; color:var(--atlas-dim); margin-top:1px; }
.atlas-insp-date { flex:none; font-size:11px; color:var(--atlas-muted); font-variant-numeric:tabular-nums; white-space:nowrap; }
.atlas-insp-change-btn { align-items:flex-start; }
.atlas-insp-change-index { flex:none; width:19px; height:19px; display:inline-flex; align-items:center; justify-content:center; border-radius:50%; border:1px solid var(--atlas-plan); color:var(--atlas-muted); font-size:10.5px; font-weight:550; margin-top:1px; font-variant-numeric:tabular-nums; }
.atlas-insp-row-btn.is-selected .atlas-insp-change-index { border-color:var(--atlas-accent); color:var(--atlas-accent); background:var(--atlas-canvas); }
.atlas-insp-evidence-btn { align-items:flex-start; }
.atlas-insp-evidence-btn svg { margin-top:2px; }
.atlas-insp-evidence-label { display:block; font-weight:550; color:inherit; overflow-wrap:anywhere; }
.atlas-insp-evidence-meta { display:block; font-size:10.5px; color:var(--atlas-dim); margin-top:2px; overflow-wrap:anywhere; }
.atlas-insp-kv { display:grid; grid-template-columns:88px minmax(0,1fr); gap:5px 10px; margin:0; font-size:12px; line-height:1.55; }
.atlas-insp-kv dt { color:var(--atlas-muted); font-weight:450; }
.atlas-insp-kv dd { margin:0; color:var(--atlas-text); overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
.atlas-insp-kv dd strong { font-weight:600; color:var(--atlas-ink); }
.atlas-insp-actions { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }
.atlas-insp-actions .atlas-btn { height:28px; font-size:11.5px; padding:0 9px; }

.atlas-app[data-atlas-inspector-mode="overlay"] .atlas-inspector { position:absolute; top:0; right:0; bottom:0; width:min(var(--atlas-inspector-w), calc(100% - 48px)); z-index:40; box-shadow:-10px 0 30px color-mix(in srgb, var(--atlas-ink) 14%, transparent); border-left-color:var(--atlas-border); }

/* Restrained demo control popover anchored to the top-bar synthetic badge */
.atlas-demo-popover { position:absolute; top:36px; right:0; width:344px; max-width:calc(100vw - 28px); z-index:65; background:var(--atlas-canvas); border:1px solid var(--atlas-border); border-radius:10px; box-shadow:var(--atlas-pop-shadow); padding:14px; color:var(--atlas-text); text-align:left; animation:atlas-pop-in .16s var(--atlas-ease); }
@keyframes atlas-pop-in { from { opacity:0; transform:translateY(-4px); } to { opacity:1; transform:translateY(0); } }
.atlas-demo-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-bottom:4px; }
.atlas-demo-head h2 { margin:0; font-size:14px; font-weight:620; color:var(--atlas-ink); }
.atlas-demo-sub { margin:0 0 10px; font-size:11.5px; line-height:1.55; color:var(--atlas-muted); }
.atlas-demo-section { padding-top:10px; margin-top:10px; border-top:1px solid var(--atlas-hair); }
.atlas-demo-section h3 { margin:0 0 6px; font-size:11px; font-weight:600; color:var(--atlas-muted); letter-spacing:.01em; }
.atlas-demo-actions { display:flex; flex-wrap:wrap; gap:6px; }
.atlas-demo-actions .atlas-btn { height:30px; font-size:11.5px; }
.atlas-demo-status { margin:8px 0 0; min-height:0; font-size:11.5px; line-height:1.55; color:var(--atlas-muted); overflow-wrap:anywhere; }
.atlas-demo-status:empty { display:none; }
.atlas-demo-foot { margin-top:10px; padding-top:9px; border-top:1px solid var(--atlas-hair); font-size:11px; line-height:1.55; color:var(--atlas-dim); }

/* Command/search palette (Ctrl+K) */
.atlas-command-layer { position:absolute; inset:0; z-index:80; display:flex; justify-content:center; align-items:flex-start; padding:72px 16px 24px; background:var(--atlas-modal-scrim); }
.atlas-command { width:min(520px, 100%); max-height:min(430px, calc(100% - 40px)); display:flex; flex-direction:column; background:var(--atlas-canvas); border:1px solid var(--atlas-border); border-radius:10px; box-shadow:var(--atlas-pop-shadow); overflow:hidden; animation:atlas-pop-in .16s var(--atlas-ease); }
.atlas-command-input-wrap { display:flex; align-items:center; gap:9px; padding:0 14px; height:46px; border-bottom:1px solid var(--atlas-hair); flex:none; color:var(--atlas-muted); }
.atlas-command-input { flex:1 1 auto; height:44px; border:0; outline:none; background:transparent; color:var(--atlas-ink); font-size:14px; }
.atlas-command-input::placeholder { color:var(--atlas-dim); }
.atlas-command-list { padding:6px; overflow-y:auto; min-height:0; }
.atlas-command-group { padding:5px 8px 4px; font-size:10.5px; color:var(--atlas-dim); }
.atlas-command-result { width:100%; display:flex; align-items:center; gap:8px; padding:8px 8px; border-radius:6px; font-size:12.5px; color:var(--atlas-text); }
.atlas-command-result:hover, .atlas-command-result.is-active { background:var(--atlas-selected); color:var(--atlas-accent); }
.atlas-command-result-id { font-size:11px; color:var(--atlas-dim); font-variant-numeric:tabular-nums; }
.atlas-command-result strong { font-weight:600; color:var(--atlas-ink); }
.atlas-command-result:hover strong, .atlas-command-result.is-active strong { color:var(--atlas-accent); }
.atlas-command-result small { margin-left:auto; font-size:11px; color:var(--atlas-muted); }
.atlas-command-empty { padding:18px 12px; text-align:center; font-size:12px; color:var(--atlas-muted); }
.atlas-command-foot { flex:none; display:flex; gap:12px; align-items:center; padding:8px 12px; border-top:1px solid var(--atlas-hair); font-size:10.5px; color:var(--atlas-dim); background:var(--atlas-header); }
.atlas-command-foot span { margin-left:auto; }
`;
