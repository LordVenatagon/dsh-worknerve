// Unified floating detail card, compact chrome tooltips (`[data-layer-preview]`),
// Topbar Unified Ask/Locate Capsule, Right-Lane Non-Blocking Map Brief Card,
// calm first-run welcome canvas, pre-grant activation card, and Atlas Adapter popover.
// Strictly reuses Atlas editorial tokens (--paper, --canvas, --rail, --wash, --line, --fine,
// --text, --body, --muted, --accent, --accent-bg, --accent-line, --shadow, 11px radius).
export const floatStyles = `
.wn { overflow: clip; overflow-x: clip; --wn-dsh-warn: #b45309; --wn-dsh-warn-soft: rgba(180,83,9,.09); --wn-dsh-warn-border: rgba(180,83,9,.28) }
.wn[data-theme=dark] { --on-accent: #010302; --wn-dsh-warn: #f0a868; --wn-dsh-warn-soft: rgba(240,168,104,.11); --wn-dsh-warn-border: rgba(240,168,104,.30) }
.wn .wn-head { min-width: 0; max-width: 100% }
.wn [data-layer-preview] {
  position: absolute; z-index: 12; pointer-events: none; overflow: hidden; padding: 10px 13px;
  font-size: 13px; line-height: 1.45; color: var(--text); background: var(--paper);
  border-radius: var(--float-radius, 11px); border: 1px solid var(--line); box-shadow: var(--shadow);
  animation: wn-enter 110ms ease both;
  & > div { display: flex; align-items: center; gap: 7px }
  & :is(strong, span, small) { white-space: nowrap; text-overflow: ellipsis; overflow: hidden }
  & strong { margin-right: auto; font-size: 13.5px; font-weight: 650; color: var(--text) }
  & .wn-lp-badge {
    flex: none; font-style: normal; font-size: 11px; line-height: 17px; font-weight: 620;
    padding: 0 6px; border-radius: 5px; white-space: nowrap;
    color: var(--muted); background: var(--wash);
  }
  & .wn-lp-badge[data-tone=fail] { color: var(--danger); background: var(--red-bg) }
  & .wn-lp-badge[data-tone=blocked] { color: var(--warning); background: var(--warn-bg) }
  & .wn-lp-badge[data-tone=pass] { color: var(--accent); background: var(--accent-bg) }
  & .wn-lp-badge[data-tone=active] { color: var(--blue); background: color-mix(in srgb, var(--blue) 14%, var(--paper)) }
  & .wn-lp-head small { flex: none; color: var(--muted); font-size: 11.5px; font-variant-numeric: tabular-nums }
  & b { font-size: 12px; color: var(--accent) }
  & p { color: var(--body); font-size: 12px; margin-top: 4px; overflow: hidden;
    display: -webkit-box; -webkit-box-orient: vertical; white-space: normal; overflow-wrap: anywhere }
  & [data-preview-fact] { margin-top: 6px; padding-top: 5px; border-top: 1px solid var(--fine); color: var(--body); font-size: 12.5px }
  & [data-preview-fact] + [data-preview-fact] { margin-top: 4px; padding-top: 4px }
  & [data-preview-fact] svg { flex: none; color: var(--muted) }
  & [data-preview-fact] span { flex: 1; min-width: 0 }
  & time { display: block; color: var(--muted); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis }
  & [data-preview-fact] small { flex: none; margin-left: auto; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums }
  & [data-risk=true] svg { color: var(--warning) }
  & [data-risk=true] small { color: var(--warning); background: var(--warn-bg);
    padding: 1px 6px; border-radius: 5px; font-weight: 600 }
}
.wn [data-layer-preview][data-tip-only=true] {
  padding: 6px 10px; border-radius: var(--r-md, 8px);
  box-shadow: var(--shadow-md, var(--shadow));
  & .wn-lp-head strong { font-size: 12px; font-weight: 560; line-height: 1.4; white-space: normal; overflow-wrap: anywhere }
}

/* Outer-shell calm Figure-Ground connection trigger & standalone / dataQuality popovers */
.wn .wn-sync.wn-adapter-trigger i.wn-status-dot,
.wn .wn-status-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; margin-right: 0; background: var(--subtle) }
.wn .wn-sync.wn-adapter-trigger i.wn-status-dot.warn,
.wn .wn-status-dot.warn { background: var(--warning) }
.wn .wn-sync.wn-adapter-trigger i.wn-status-dot.err,
.wn .wn-status-dot.err { background: var(--danger) }
.wn .wn-adapter-trigger { gap: 6px; color: var(--body); font-weight: 500 }
.wn .wn-adapter-trigger svg { color: var(--muted); opacity: .82; transition: opacity 120ms ease, color 120ms ease }
.wn .wn-adapter-trigger:hover svg { opacity: 1; color: var(--text) }
.wn .wn-adapter-hint { font-size: 12px; font-weight: 560; color: var(--muted) }
.wn .wn-adapter-hint.warn { color: var(--warning) }
.wn .wn-adapter-hint.err { color: var(--danger) }
.wn .wn-quality-btn.warn { color: var(--warning); background: var(--warn-bg) }
.wn .wn-quality-btn.err { color: var(--danger); background: var(--red-bg) }
.wn .wn-pop-note { display: block; margin-bottom: 10px; color: var(--muted); font-size: 12.5px }
.wn .wn-standalone-list { display: grid; gap: 0; max-height: 360px; overflow: auto }
.wn .wn-standalone-card {
  display: grid; gap: 4px; padding: 10px 4px;
  border-top: 1px solid var(--fine); background: transparent;
}
.wn .wn-standalone-card:first-child { border-top: 0 }
.wn .wn-standalone-card.highlighted {
  padding: 10px; border-radius: var(--r-md, 8px); border: 1px solid var(--accent-line); background: var(--accent-bg);
}
.wn .wn-standalone-head { display: flex; align-items: center; justify-content: space-between; gap: 8px }
.wn .wn-standalone-head strong { font-size: 13px; font-weight: 600; color: var(--text) }
.wn .wn-standalone-state {
  flex: none; padding: 1px 7px; border-radius: 99px; font-size: 11px; font-weight: 600;
  background: var(--wash); color: var(--muted);
}
.wn .wn-standalone-state[data-state=done] { background: var(--accent-bg); color: var(--accent) }
.wn .wn-standalone-state[data-state=blocked] { background: var(--red-bg); color: var(--danger) }
.wn .wn-standalone-actions { display: flex; gap: 6px; margin-top: 4px }
.wn .wn-standalone-actions button {
  padding: 4px 9px; font-size: 12px; border-radius: 7px;
  background: var(--accent-bg); color: var(--accent);
}
.wn .wn-q-section { display: grid; gap: 6px; margin-bottom: 12px }
.wn .wn-q-section h3 { font-size: 12px; color: var(--muted); font-weight: 600 }
.wn .wn-q-chips { display: flex; flex-wrap: wrap; gap: 5px }
.wn .wn-q-chip { padding: 2px 8px; border-radius: 99px; font-size: 11.5px; font-weight: 550; background: var(--wash); color: var(--body) }
.wn .wn-q-chip.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-q-card {
  display: grid; gap: 2px; padding: 8px 10px; border-radius: var(--r-md, 8px);
  border: 1px solid var(--fine); background: var(--canvas); font-size: 12.5px;
}
.wn .wn-q-card.warn { border-left: 3px solid var(--warning) }
.wn .wn-q-card.err { border-left: 3px solid var(--danger) }
.wn .wn-q-card.info { border-left: 3px solid var(--accent) }

/* Polished Pre-Grant / Connection State Card ([data-mp-state-panel]) */
.wn[data-mp-state] { background: var(--canvas) }
.wn .wn-status[data-mp-state-panel] {
  width: min(420px, calc(100% - 32px)); max-width: 420px;
  padding: 18px 24px 24px; text-align: left;
  border-radius: var(--r-lg, 11px); border: 1px solid var(--line);
  background: var(--paper); box-shadow: var(--shadow-sm);
}
.wn .wn-state-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding-bottom: 12px; margin-bottom: 16px; border-bottom: 1px solid var(--fine);
}
.wn .wn-status[data-mp-state-panel] .wn-state-brand {
  font-size: 14px; font-weight: 650; color: var(--accent); letter-spacing: -.01em;
}
.wn .wn-state-tools {
  display: inline-flex; align-items: center; gap: 6px; flex: none;
}
.wn .wn-state-tools .wn-language-options {
  right: -4px; transform: none;
}
.wn .wn-state-exit {
  min-height: 28px; padding: 0 10px; border-radius: 7px;
  font-size: 12.5px; font-weight: 550; color: var(--muted); background: var(--rail);
}
.wn .wn-state-exit:hover { color: var(--text); background: var(--wash) }
.wn .wn-status[data-mp-state-panel] h2 {
  font-size: 20px; font-weight: 600; letter-spacing: -.015em; line-height: 1.35;
  color: var(--text); margin: 0 0 8px;
}
.wn .wn-status[data-mp-state-panel] p {
  font-size: 13.5px; line-height: 1.65; color: var(--muted);
}
.wn .wn-status[data-mp-state-panel] .wn-primary {
  margin-top: 20px; padding: 9px 18px; border-radius: 8px; font-size: 13.5px; font-weight: 560;
}

/* Pure Stage A & Stage B empty canvases: hide premature 0-count map chrome & center on --canvas */
.wn[data-empty-stage="a"],
.wn[data-empty-stage="b"] { background: var(--canvas) }
.wn[data-empty-stage="a"] .wn-head,
.wn[data-empty-stage="b"] .wn-head { background: var(--paper) }
.wn[data-empty-stage="a"] .wn-head :is(.wn-mode, .wn-expand, .wn-updated, [data-mine-toggle], .wn-search, .wn-ask-capsule),
.wn[data-empty-stage="b"] .wn-head :is(.wn-mode, .wn-expand, .wn-updated, [data-mine-toggle], .wn-search, .wn-ask-capsule) { display: none }
.wn[data-empty-stage="a"] :is(.wn-summary-strip, .wn-calendar, .wn-legend, .wn-index, .wn-minimap, .wn-map-tools, .wn-trace),
.wn[data-empty-stage="b"] :is(.wn-summary-strip, .wn-calendar, .wn-legend, .wn-index, .wn-minimap, .wn-map-tools, .wn-trace) { display: none }
.wn[data-empty-stage="a"] .wn-content,
.wn[data-empty-stage="a"] .wn-chart,
.wn[data-empty-stage="a"] .wn-plane,
.wn[data-empty-stage="b"] .wn-content,
.wn[data-empty-stage="b"] .wn-chart,
.wn[data-empty-stage="b"] .wn-plane { background: var(--canvas) }
.wn[data-empty-stage="a"] .wn-plane > canvas,
.wn[data-empty-stage="b"] .wn-plane > canvas { visibility: hidden; pointer-events: none }

/* Serene Atlas Stage A Whisper-Quiet Handoff Card */
.wn .wn-welcome {
  position: absolute; inset: 0; z-index: 6;
  display: grid; place-items: center; padding: 24px;
  overflow-y: auto; overscroll-behavior: contain;
  background: var(--canvas);
  pointer-events: auto;
}
.wn .wn-status.wn-welcome-inner,
.wn .wn-welcome-inner {
  pointer-events: auto;
  width: min(460px, calc(100% - 16px)); max-width: 460px;
  text-align: center; padding: 28px 28px 26px;
  border-radius: var(--r-lg, 11px); border: 1px solid var(--line);
  background: var(--paper); box-shadow: var(--shadow-sm);
  display: grid; gap: 14px; justify-items: center;
}
.wn .wn-welcome-head {
  display: grid; gap: 10px; justify-items: center;
}
.wn .wn-welcome-tag {
  display: inline-flex; align-items: center;
  padding: 2px 10px; border-radius: 999px;
  border: 1px solid var(--fine); background: var(--rail);
  color: var(--muted); font-size: 11.5px; font-weight: 560;
  letter-spacing: .01em;
}
.wn .wn-welcome-inner h2 {
  font-size: 20px; font-weight: 600; letter-spacing: -.015em; color: var(--text);
  margin: 0; line-height: 1.3;
}
.wn .wn-welcome-lead {
  margin: 0; max-width: 39ch; font-size: 13.5px; line-height: 1.6; color: var(--muted);
}
.wn .wn-welcome-actions {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px;
  padding-top: 4px; width: 100%;
}
.wn .wn-welcome-cta {
  margin-top: 0; padding: 8px 18px; border-radius: 8px;
  font-size: 13px; font-weight: 560;
  color: var(--on-accent, var(--paper));
}
.wn .wn-welcome-cta:hover:not(:disabled) {
  color: var(--on-accent, var(--paper));
}
.wn .wn-welcome-secondary {
  padding: 8px 14px; border-radius: 8px;
  border: 1px solid var(--line); background: transparent;
  font-size: 13px; font-weight: 520; color: var(--body);
}
.wn .wn-welcome-secondary:hover:not(:disabled) {
  border-color: var(--line); background: var(--wash); color: var(--text);
}
.wn .wn-welcome-inner .wn-welcome-guide {
  width: 100%; margin: 0;
}

/* Stage B Member Day-1 Login Guidance Card ([data-stage-b-onboarding]) */
.wn .wn-status.wn-welcome-inner.wn-stageb-card,
.wn .wn-stageb-card {
  width: min(480px, calc(100% - 16px)); max-width: 480px;
  padding: 24px 26px 22px; text-align: left;
  display: grid; gap: 14px; justify-items: stretch;
}
.wn .wn-stageb-head {
  display: grid; gap: 8px; justify-items: start;
}
.wn .wn-stageb-tag { justify-self: start }
.wn .wn-stageb-title {
  font-size: 19px; font-weight: 600; letter-spacing: -.015em; line-height: 1.32;
  color: var(--text); margin: 0;
}
.wn .wn-stageb-trust {
  margin: 0; font-size: 12.5px; line-height: 1.55; color: var(--muted);
}
.wn .wn-stageb-banner {
  padding: 8px 11px; border-radius: 8px; border: 1px solid var(--fine);
  font-size: 12px; line-height: 1.45; overflow-wrap: anywhere;
}
.wn .wn-stageb-banner.ok { background: var(--accent-bg); border-color: var(--accent-line); color: var(--accent) }
.wn .wn-stageb-banner.info { background: var(--canvas); color: var(--body) }
.wn .wn-stageb-banner.err { background: var(--red-bg); color: var(--danger) }
.wn .wn-stageb-list {
  display: grid; gap: 0; border-radius: 9px; border: 1px solid var(--fine);
  background: var(--canvas); padding: 2px 12px; min-width: 0;
}
.wn .wn-stageb-empty {
  padding: 14px 4px; font-size: 12.5px; color: var(--muted); text-align: center;
}
.wn .wn-stageb-row {
  display: grid; gap: 8px; padding: 10px 0; border-top: 1px solid var(--fine); min-width: 0;
}
.wn .wn-stageb-row:first-child { border-top: 0 }
.wn .wn-stageb-row-main {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0;
}
.wn .wn-stageb-source-meta {
  min-width: 0; flex: 1 1 auto; display: grid; gap: 2px;
}
.wn .wn-stageb-source-name {
  font-size: 13px; font-weight: 560; color: var(--text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-stageb-sub {
  font-size: 11.5px; line-height: 1.35; color: var(--muted); overflow-wrap: anywhere;
}
.wn .wn-stageb-sub.warn { color: var(--warning) }
.wn .wn-stageb-actions {
  display: inline-flex; align-items: center; gap: 7px; flex: none;
}
.wn .wn-stageb-state {
  flex: none; font-size: 12px; font-weight: 500; color: var(--muted); white-space: nowrap;
}
.wn .wn-stageb-state.warn { color: var(--warning); font-weight: 550 }
.wn .wn-stageb-state.ok { color: var(--accent); font-weight: 560 }
.wn .wn-stageb-pill {
  flex: none; display: inline-flex; align-items: center;
  padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 560;
  background: var(--wash); color: var(--muted); white-space: nowrap;
}
.wn .wn-stageb-login-btn {
  flex: none; padding: 3px 10px; border-radius: 7px; font-size: 12px; font-weight: 540;
  color: var(--body); background: var(--paper); border: 1px solid var(--line);
}
.wn .wn-stageb-login-btn:hover:not(:disabled) {
  background: var(--wash); color: var(--text); border-color: var(--line);
}
.wn .wn-stageb-login-btn.is-open {
  color: var(--muted); background: transparent; border-color: transparent;
}
.wn .wn-stageb-login-btn.is-open:hover:not(:disabled) {
  background: var(--wash); color: var(--text); border-color: transparent;
}
.wn .wn-stageb-override {
  flex: none; padding: 2px 6px; border-radius: 5px; font-size: 11.5px; font-weight: 500;
  color: var(--muted); text-decoration: underline; text-underline-offset: 2px;
}
.wn .wn-stageb-override:hover:not(:disabled) {
  color: var(--text); background: var(--wash); text-decoration: none;
}
.wn .wn-stageb-cred {
  display: grid; gap: 6px; padding-top: 2px; min-width: 0;
}
.wn .wn-stageb-cred > .wn-stageb-login-btn { justify-self: start }
.wn .wn-stageb-cred-row {
  display: flex; align-items: center; gap: 6px; min-width: 0;
}
.wn .wn-stageb-input {
  flex: 1 1 auto; min-width: 0; padding: 6px 9px; border-radius: 7px;
  border: 1px solid var(--line); background: var(--paper); color: var(--text);
  font-size: 12.5px;
}
.wn .wn-stageb-input:focus-visible {
  outline: none; border-color: var(--accent-line);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent);
}
.wn .wn-stageb-save-btn {
  flex: none; padding: 6px 11px; border-radius: 7px; font-size: 12px; font-weight: 560;
  border: 1px solid var(--accent-line); background: var(--accent-bg); color: var(--accent);
}
.wn .wn-stageb-save-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 18%, var(--paper));
  border-color: var(--accent); color: var(--accent);
}
.wn .wn-stageb-save-btn:disabled {
  border-color: var(--fine); background: var(--wash); color: var(--muted);
  opacity: .56; cursor: default;
}
.wn .wn-stageb-ready-summary {
  padding: 0 2px; min-width: 0;
}
.wn .wn-stageb-ready-summary > summary {
  cursor: pointer; list-style: none; display: inline-flex; align-items: center; gap: 5px;
  font-size: 12px; font-weight: 500; color: var(--muted); user-select: none;
}
.wn .wn-stageb-ready-summary > summary::-webkit-details-marker { display: none }
.wn .wn-stageb-ready-summary > summary::before {
  content: '›'; font-size: 13px; line-height: 1; color: var(--muted); transition: transform 120ms ease;
}
.wn .wn-stageb-ready-summary[open] > summary::before { transform: rotate(90deg) }
.wn .wn-stageb-ready-summary > summary:hover { color: var(--text) }
.wn .wn-stageb-ready-list {
  display: grid; gap: 4px; margin-top: 6px; padding: 7px 11px;
  border-radius: 8px; background: var(--canvas); border: 1px solid var(--fine);
}
.wn .wn-stageb-ready-item {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 12px; color: var(--muted); min-width: 0;
}
.wn .wn-stageb-ready-item > span:first-child {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--body);
}
.wn .wn-tls-meta {
  display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 8px; row-gap: 3px; min-width: 0;
}
.wn .wn-tls-help {
  display: inline; min-width: 0; max-width: 100%;
}
.wn .wn-tls-help[open] {
  flex: 1 0 100%; display: block;
}
.wn .wn-tls-help > summary {
  cursor: pointer; list-style: none; display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px; font-weight: 530; color: var(--muted);
  text-decoration: underline; text-underline-offset: 2px; user-select: none;
}
.wn .wn-tls-help > summary::-webkit-details-marker { display: none }
.wn .wn-tls-help > summary:hover { color: var(--text); text-decoration: none }
.wn .wn-tls-help-body {
  margin: 5px 0 0; padding: 6px 9px; border-radius: 6px;
  background: var(--paper); border: 1px solid var(--fine);
  font-size: 11.5px; line-height: 1.45; color: var(--body); overflow-wrap: anywhere;
}
.wn .wn-stageb-hint {
  font-size: 11px; color: var(--muted); line-height: 1.4;
}
.wn .wn-stageb-foot {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
  padding-top: 4px;
}
.wn .wn-stageb-cta {
  margin-top: 0; padding: 8px 16px; border-radius: 8px; font-size: 13px; font-weight: 560;
}
.wn .wn-stageb-secondary {
  padding: 6px 8px; border-radius: 7px; font-size: 12.5px; font-weight: 520;
  color: var(--muted); background: transparent;
}
.wn .wn-stageb-secondary:hover:not(:disabled) {
  color: var(--text); background: var(--wash);
}

/* Shared Structured SetupTargetCard (Cold-Start Canvas + Right-Lane Brief Card) */
.wn .wn-setup-card {
  display: grid; gap: 9px; padding: 12px 13px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--canvas); color: var(--text);
  text-align: left;
}
.wn .wn-setup-card.compact { padding: 10px 11px; gap: 8px }
.wn .wn-setup-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;
}
.wn .wn-setup-title {
  font-size: 12.5px; font-weight: 600; color: var(--text);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-setup-readonly {
  flex: none; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 550;
  color: var(--muted); background: var(--wash); white-space: nowrap;
}
.wn .wn-setup-list { display: grid; gap: 6px }
.wn .wn-setup-row {
  display: grid; gap: 6px; padding: 8px 10px; border-radius: 8px;
  border: 1px solid var(--fine); background: var(--paper); min-width: 0;
}
.wn .wn-setup-row-top {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;
}
.wn .wn-setup-name {
  font-size: 12.5px; font-weight: 560; color: var(--text);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-setup-pill {
  flex: none; display: inline-flex; align-items: center;
  padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 560;
  color: var(--muted); background: var(--wash); white-space: nowrap;
}
.wn .wn-setup-pill.teal { color: var(--accent); background: var(--accent-bg) }
.wn .wn-setup-pill.warn { color: var(--warning); background: var(--warn-bg) }
.wn .wn-setup-url-input {
  width: 100%; min-width: 0; padding: 5px 8px; border-radius: 6px;
  border: 1px solid var(--line); background: var(--canvas); color: var(--text);
  font-size: 12px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.wn .wn-setup-url-input:focus-visible {
  outline: none; background: var(--paper); border-color: var(--accent-line);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent);
}
.wn .wn-setup-url-static {
  font-size: 11.5px; color: var(--muted);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-setup-reason {
  font-size: 11.5px; color: var(--warning); line-height: 1.4; overflow-wrap: anywhere;
}
.wn .wn-setup-hint {
  font-size: 11.5px; color: var(--muted); line-height: 1.45; overflow-wrap: anywhere;
}
.wn .wn-setup-error {
  padding: 6px 9px; border-radius: 7px; background: var(--red-bg); color: var(--danger);
  font-size: 12px; line-height: 1.45; text-align: left; overflow-wrap: anywhere;
}
.wn .wn-setup-foot {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 2px;
}
.wn .wn-setup-escalate {
  margin-left: auto; padding: 4px 7px; border-radius: 6px;
  font-size: 11.5px; font-weight: 500; color: var(--muted);
}
.wn .wn-setup-escalate:hover { color: var(--accent); background: var(--accent-bg) }

/* Topbar Unified Ask/Locate Capsule (in .wn-head, 32px single-row, 0px² canvas occlusion) */
.wn .wn-head .wn-ask-capsule,
.wn .wn-ask-capsule.wn-finder {
  display: flex; flex-direction: row; align-items: center; flex: 0 1 auto;
  gap: 7px; width: clamp(210px, 22cqi, 320px); height: 32px;
  padding: 0 7px 0 11px; border-radius: 999px;
  border: 1px solid transparent; background: var(--rail); color: var(--text);
  min-width: 0; min-height: 0; overflow: hidden;
  transition: width 150ms cubic-bezier(.2,.8,.2,1), flex-basis 150ms cubic-bezier(.2,.8,.2,1), background-color 120ms ease, border-color 120ms ease, box-shadow 120ms ease;
}
.wn .wn-head .wn-ask-capsule.has-query { padding-right: 4px }
.wn .wn-head .wn-ask-capsule:hover:not(:focus-within) {
  background: var(--wash); border-color: var(--line);
}
.wn .wn-head .wn-ask-capsule:focus-within {
  width: min(360px, 30cqi);
  background: var(--paper); border-color: var(--accent-line);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 14%, transparent);
}
.wn .wn-ask-icon {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 14px; height: 14px; color: var(--muted);
  transition: color 120ms ease;
}
.wn .wn-head .wn-ask-capsule:focus-within .wn-ask-icon,
.wn .wn-head .wn-ask-capsule.has-query .wn-ask-icon {
  color: var(--accent);
}
.wn .wn-ask-input {
  flex: 1 1 auto; min-width: 0; width: 100%; height: 100%;
  padding: 0; margin: 0; border: 0; outline: none; background: transparent;
  font-size: 12.5px; line-height: 30px; color: var(--text);
  user-select: text;
}
.wn .wn-ask-input::placeholder { color: var(--muted) }
.wn .wn-ask-input:focus-visible { outline: none; box-shadow: none }
.wn .wn-ask-kbd {
  flex: none; margin-left: auto;
  padding: 0 5px; height: 18px;
  display: inline-flex; align-items: center;
  font: 10.5px/16px 'Segoe UI', sans-serif; font-weight: 500;
  color: var(--muted); background: var(--paper);
  border: 1px solid var(--line); border-radius: 5px;
  box-shadow: 0 1px 0 var(--line); white-space: nowrap;
  pointer-events: none;
}
.wn .wn-ask-clear {
  flex: none; width: 20px; height: 20px; border-radius: 50%;
  color: var(--muted); padding: 0;
}
.wn .wn-ask-clear:hover { color: var(--text); background: var(--wash) }
.wn .wn-ask-send {
  flex: none; width: 24px; height: 24px; border-radius: 50%; padding: 0;
  background: var(--accent); color: var(--paper);
  transition: filter 120ms ease, opacity 120ms ease;
}
.wn .wn-ask-send:hover:not(:disabled) {
  background: var(--accent); color: var(--paper); filter: brightness(.93);
}
.wn .wn-ask-send:disabled { opacity: .48; cursor: default }

@container (max-width: 1280px) {
  .wn .wn-head:has(.wn-ask-capsule) { gap: 4px; padding-inline: 10px }
  .wn .wn-head:has(.wn-ask-capsule) .wn-mode { padding-inline: 6px; gap: 4px; font-size: 12.5px }
  .wn .wn-head:has(.wn-ask-capsule) :is(.wn-sync, .wn-updated) { padding-inline: 7px; gap: 4px; font-size: 12.5px }
  .wn .wn-head:has(.wn-ask-capsule) .wn-ctl { width: 30px; height: 30px }
  .wn .wn-head:has(.wn-ask-capsule) .wn-breadcrumb { font-size: 14px }
  .wn .wn-head:has(.wn-ask-capsule) .wn-mine-name { display: none }
  .wn .wn-head:has(.wn-ask-capsule) .wn-updated b > span { display: none }
  .wn .wn-head:has(.wn-ask-capsule) .wn-breadcrumb + .wn-mode { margin-left: 2px; padding-left: 9px }
  .wn .wn-head:has(.wn-ask-capsule) .wn-ask-capsule { flex: 0 1 220px; width: auto; min-width: 148px }
  .wn .wn-head:has(.wn-ask-capsule) .wn-ask-capsule:focus-within { flex: 0 1 260px; width: auto }
  .wn .wn-head:has(.wn-ask-capsule) .wn-ask-kbd { display: none }
  .wn .wn-head:has(.wn-ask-capsule:focus-within) :is(.wn-mine-word, .wn-updated > span) { display: none }
}
@container (max-width: 1220px) {
  .wn .wn-head:has(.wn-ask-capsule) :is(.wn-mine-word, .wn-updated > span, .wn-brand b, .wn-separator) { display: none }
}
@container (max-width: 1120px) {
  .wn .wn-head:has(.wn-ask-capsule) .wn-adapter-hint { display: none }
}
@container (max-width: 1080px) {
  .wn .wn-head .wn-ask-kbd { display: none }
  .wn .wn-head:has(.wn-ask-capsule) .wn-ask-capsule { flex: 0 1 176px; width: auto; min-width: 132px }
}
@container (max-width: 960px) {
  .wn .wn-head .wn-ask-capsule:not(:focus-within):not(.has-query) {
    flex: 0 0 32px; width: 32px; min-width: 32px; padding: 0; gap: 0;
    justify-content: center; background: transparent; border-color: transparent;
    cursor: pointer;
  }
  .wn .wn-head .wn-ask-capsule:not(:focus-within):not(.has-query):hover {
    background: var(--wash); border-color: transparent;
  }
  .wn .wn-head .wn-ask-capsule:not(:focus-within):not(.has-query) .wn-ask-input,
  .wn .wn-head .wn-ask-capsule:not(:focus-within):not(.has-query) .wn-ask-kbd {
    width: 0; min-width: 0; flex: 0 0 0; padding: 0; margin: 0; border: 0;
    opacity: 0; pointer-events: none; overflow: hidden;
  }
  .wn .wn-head:has(.wn-ask-capsule) .wn-ask-capsule:is(:focus-within, .has-query) {
    flex: 0 1 clamp(176px, 34cqi, 260px); width: clamp(176px, 34cqi, 260px);
  }
  .wn .wn-head .wn-ask-kbd { display: none }
}

/* Right-Lane Non-Blocking Map Brief Reply Card & Topbar Locate Dropdown */
.wn .wn-omni-layer {
  position: absolute; inset: 0; pointer-events: none; z-index: 30;
}
.wn .wn-omni-reply {
  position: absolute; top: 148px; right: 14px;
  width: min(356px, calc(100% - 28px)); max-height: calc(100% - 196px); z-index: 30;
  display: flex; flex-direction: column; pointer-events: auto;
  border-radius: 12px; border: 1px solid var(--line);
  background: color-mix(in srgb, var(--paper) 96%, transparent);
  backdrop-filter: blur(12px); box-shadow: var(--shadow);
  color: var(--text); white-space: normal; user-select: text;
  animation: wn-enter 130ms ease both;
}
.wn .wn-omni-reply-head {
  flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 10px 9px 14px;
  border-bottom: 1px solid var(--fine); border-radius: 11px 11px 0 0;
}
.wn .wn-omni-reply-q {
  flex: 1 1 auto; min-width: 0; font-size: 12.5px; font-weight: 560; color: var(--text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-omni-reply-action {
  flex: none; max-width: 152px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 560;
  background: var(--accent-bg); color: var(--accent);
}
.wn .wn-omni-reply-close {
  width: 24px; height: 24px; border-radius: 6px; color: var(--muted); flex: none;
}
.wn .wn-omni-reply-body {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 12px 14px; display: grid; gap: 9px;
}
.wn .wn-omni-reply-text {
  font-size: 13px; line-height: 1.55; color: var(--body); white-space: pre-line;
  overflow-wrap: anywhere;
}
.wn .wn-omni-reply-loading {
  font-size: 12.5px; color: var(--muted);
}
.wn .wn-omni-reply-quality {
  font-size: 11.5px; color: var(--warning); line-height: 1.45;
}
.wn .wn-omni-chips {
  display: flex; flex-wrap: wrap; gap: 6px;
}
.wn .wn-omni-chip {
  max-width: 100%; padding: 4px 9px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--canvas);
  font-size: 12px; color: var(--body); gap: 5px;
}
.wn .wn-omni-chip:hover {
  border-color: var(--accent-line); background: var(--accent-bg); color: var(--accent);
}
.wn .wn-omni-chip span {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 248px;
}
.wn .wn-omni-chip small {
  font-size: 11px; color: var(--muted); flex: none;
}
.wn .wn-omni-reply-foot {
  flex: none; position: relative;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 10px 8px 12px; border-top: 1px solid var(--fine);
  background: color-mix(in srgb, var(--canvas) 94%, transparent);
  border-radius: 0 0 11px 11px; font-size: 12px;
}
.wn .wn-omni-route-inline {
  min-width: 0; max-width: 56%; padding: 3px 6px; border-radius: 6px; gap: 4px;
  font-size: 12px; color: var(--muted); font-weight: 500;
}
.wn .wn-omni-route-inline:hover { color: var(--text); background: var(--wash) }
.wn .wn-omni-route-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-omni-workshop-hint { color: var(--muted); font-size: 11.5px; min-width: 0 }
.wn .wn-omni-continue {
  flex: none; padding: 3px 8px; border-radius: 6px; gap: 4px;
  font-size: 12px; font-weight: 560; color: var(--accent);
}
.wn .wn-omni-continue:hover { background: var(--accent-bg); color: var(--accent) }
.wn .wn-omni-reply-foot.has-escalate-hint {
  flex-wrap: wrap; row-gap: 4px;
}
.wn .wn-omni-escalate-hint {
  flex: 1 0 100%; min-width: 0;
  font-size: 11px; line-height: 1.35; color: var(--muted);
  text-align: right; padding: 0 2px;
  white-space: normal; overflow-wrap: anywhere;
}

/* Stage C First-Map Real-Data Micro-Hints (auto-fades permanently after first ask) */
.wn .wn-ask-hints {
  display: grid; gap: 6px; padding: 6px 6px 8px; margin-bottom: 4px;
  border-bottom: 1px solid var(--fine); min-width: 0;
}
.wn .wn-ask-hints-head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 0 2px;
}
.wn .wn-ask-hints-label {
  font-size: 11px; font-weight: 560; color: var(--muted); letter-spacing: .01em;
}
.wn .wn-ask-hints-list {
  display: flex; flex-wrap: wrap; gap: 5px; min-width: 0;
}
.wn .wn-omni-results .wn-ask-hint-chip,
.wn .wn-ask-hint-chip {
  display: inline-flex; align-items: center; gap: 5px;
  width: auto; max-width: 100%; min-width: 0;
  padding: 4px 9px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--canvas); color: var(--body);
  font-size: 12px; line-height: 1.35; font-weight: 500;
  justify-content: flex-start; text-align: left;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
.wn .wn-omni-results .wn-ask-hint-chip svg,
.wn .wn-ask-hint-chip svg { flex: none; color: var(--muted); transition: color 120ms ease }
.wn .wn-omni-results .wn-ask-hint-chip span,
.wn .wn-ask-hint-chip span {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-omni-results .wn-ask-hint-chip:hover,
.wn .wn-omni-results .wn-ask-hint-chip:focus-visible,
.wn .wn-ask-hint-chip:hover,
.wn .wn-ask-hint-chip:focus-visible {
  border-color: var(--accent-line); background: var(--accent-bg); color: var(--accent);
}
.wn .wn-omni-results .wn-ask-hint-chip:hover svg,
.wn .wn-omni-results .wn-ask-hint-chip:focus-visible svg,
.wn .wn-ask-hint-chip:hover svg,
.wn .wn-ask-hint-chip:focus-visible svg { color: var(--accent) }

/* Quiet Instant Locate Dropdown (top: 52px; right: 14px) & Inline Workspace Override Menu */
.wn .wn-omni-drop {
  position: absolute; top: 52px; right: 14px;
  width: min(400px, calc(100% - 28px)); z-index: 38; pointer-events: auto;
  border-radius: var(--r-lg, 11px); border: 1px solid var(--line); background: var(--paper);
  box-shadow: var(--shadow); overflow: hidden; white-space: normal;
  animation: wn-enter 110ms ease both;
}
.wn .wn-omni-results {
  max-height: min(320px, calc(100dvh - 120px)); overflow: auto; padding: 6px; display: grid; gap: 2px;
}
.wn .wn-omni-results button {
  display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 9px;
  border-radius: 8px; font-size: 12.5px; color: var(--text); justify-content: flex-start;
}
.wn .wn-omni-results button[aria-selected=true] { background: var(--accent-bg); color: var(--text) }
.wn .wn-omni-item-body { flex: 1 1 auto; min-width: 0; display: grid; gap: 1px }
.wn .wn-omni-item-body strong { font-size: 12.5px; font-weight: 560; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.wn .wn-omni-item-body small { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.wn .wn-omni-kind {
  flex: none; font-style: normal; font-size: 11px; padding: 1px 6px; border-radius: 99px;
  background: var(--wash); color: var(--muted);
}
.wn .wn-omni-kind.standalone { background: var(--accent-bg); color: var(--accent) }
.wn .wn-omni-ws-menu {
  position: absolute; left: 8px; right: 8px; bottom: calc(100% + 6px); z-index: 36;
  max-height: 240px; overflow-y: auto; padding: 8px; display: grid; gap: 3px;
  border-radius: var(--r-lg, 11px); border: 1px solid var(--line); background: var(--paper);
  box-shadow: var(--shadow);
}
.wn .wn-omni-ws-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 6px 4px; font-size: 12px; color: var(--muted) }
.wn .wn-omni-ws-reset { padding: 2px 6px; font-size: 11px; color: var(--accent); border-radius: 5px }
.wn .wn-omni-ws-reason { padding: 0 6px 4px; color: var(--muted); font-size: 11.5px; line-height: 1.4; white-space: normal }
.wn .wn-omni-ws-opt {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border-radius: 7px;
  justify-content: flex-start; color: var(--body);
}
.wn .wn-omni-ws-opt.active { background: var(--accent-bg); color: var(--accent) }
.wn .wn-omni-ws-meta { flex: 1 1 auto; min-width: 0; display: grid; gap: 1px }
.wn .wn-omni-ws-meta strong { font-size: 12.5px; font-weight: 560; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-omni-ws-meta small { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-omni-note {
  position: absolute; top: 54px; right: 14px; z-index: 39; pointer-events: auto;
  padding: 6px 12px; border-radius: 8px;
  background: var(--paper); border: 1px solid var(--line); box-shadow: var(--shadow-sm); font-size: 12px; color: var(--warning);
}

/* Layer 1 · Minimal <5s Glanceable Connections Popover (320px, --paper, --line, hairline --fine) */
.wn .wn-adapter-pop-wrap { position: absolute; inset: 0; z-index: 42; pointer-events: none }
.wn .wn-adapter-pop {
  position: absolute; top: 52px; right: 14px; width: min(320px, calc(100% - 24px));
  max-height: calc(100% - 72px); display: flex; flex-direction: column; overflow: hidden;
  border-radius: var(--r-lg, 11px); border: 1px solid var(--line); background: var(--paper); color: var(--text);
  box-shadow: var(--shadow); font-size: 13px; line-height: 1.45; pointer-events: auto;
  animation: wn-enter 110ms ease both;
}
.wn .wn-ap-head {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 11px 10px 10px 15px; border-bottom: 1px solid var(--fine);
}
.wn .wn-ap-title { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 }
.wn .wn-ap-title strong {
  font-size: 13.5px; font-weight: 600; color: var(--text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-ap-head-tools { display: inline-flex; align-items: center; gap: 2px; flex: none }
.wn .wn-ap-icon-btn,
.wn .wn-ap-close {
  width: 26px; height: 26px; border-radius: 7px; color: var(--muted); flex: none; padding: 0;
}
.wn .wn-ap-icon-btn:hover:not(:disabled),
.wn .wn-ap-close:hover:not(:disabled) { color: var(--text); background: var(--wash) }
.wn .wn-ap-status {
  flex: none; display: inline-flex; align-items: center; gap: 5px;
  padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 560;
  background: var(--wash); color: var(--muted);
}
.wn .wn-ap-status.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-ap-status.warn { background: var(--warn-bg); color: var(--warning) }
.wn .wn-ap-status.err { background: var(--red-bg); color: var(--danger) }
.wn .wn-ap-banner {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 14px; font-size: 12px; line-height: 1.4; border-bottom: 1px solid var(--fine);
}
.wn .wn-ap-banner span { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere }
.wn .wn-ap-banner button { width: 22px; height: 22px; border-radius: 6px; flex: none; color: inherit; opacity: .75 }
.wn .wn-ap-banner button:hover { opacity: 1; background: color-mix(in srgb, currentColor 12%, transparent) }
.wn .wn-ap-banner.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-ap-banner.err { background: var(--red-bg); color: var(--danger) }
.wn .wn-ap-banner.info { background: var(--canvas); color: var(--body) }
.wn .wn-ap-body {
  flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain;
  padding: 12px 15px 14px; display: grid; gap: 12px;
}
.wn .wn-ap-intro { display: grid; gap: 10px }
.wn .wn-ap-intro p { font-size: 12.5px; line-height: 1.55; color: var(--body) }
.wn .wn-ap-intro .wn-primary { margin-top: 2px; width: 100%; justify-content: center; padding: 8px 14px; border-radius: 8px; font-size: 13px }
.wn .wn-ap-batch {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 10px; border-radius: 8px; background: var(--canvas); border: 1px solid var(--fine);
}
.wn .wn-ap-text-btn {
  padding: 4px 7px; border-radius: 6px; font-size: 12px; font-weight: 500; color: var(--muted);
}
.wn .wn-ap-text-btn:hover:not(:disabled) { color: var(--text); background: var(--wash) }
.wn .wn-ap-sources { display: grid; gap: 0 }
.wn .wn-ap-source {
  display: grid; gap: 8px; padding: 9px 0; border-top: 1px solid var(--fine);
}
.wn .wn-ap-source:first-child { padding-top: 2px; border-top: 0 }
.wn .wn-ap-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap }
.wn .wn-ap-row.between { justify-content: space-between; flex-wrap: nowrap; gap: 10px }
.wn .wn-ap-source-meta { min-width: 0; flex: 1 1 auto; display: grid; gap: 2px }
.wn .wn-ap-source-meta strong { font-size: 13px; font-weight: 560; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-ap-source-sub { font-size: 11.5px; line-height: 1.35; color: var(--muted); overflow-wrap: anywhere }
.wn .wn-ap-source-sub.warn { color: var(--warning) }
.wn .wn-ap-muted { color: var(--muted); font-size: 12px; line-height: 1.45 }
.wn .wn-ap-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; color: var(--muted); word-break: break-all }
.wn .wn-ap-state-text { flex: none; font-size: 12px; font-weight: 500; color: var(--muted); white-space: nowrap }
.wn .wn-ap-state-text.warn { color: var(--warning); font-weight: 550 }
.wn .wn-ap-login-btn {
  flex: none; padding: 3px 10px; border-radius: 7px; font-size: 12px; font-weight: 560;
  color: var(--accent); background: var(--accent-bg); border: 1px solid var(--accent-line);
}
.wn .wn-ap-login-btn:hover:not(:disabled) { background: var(--accent); color: var(--paper); border-color: var(--accent) }
.wn .wn-ap-cred-form { display: grid; gap: 7px; padding-top: 2px }
.wn .wn-ap-cred-row { display: flex; align-items: center; gap: 6px }
.wn :is(.wn-adapter-pop, .wn-space-drawer) :is(input, select) {
  padding: 6px 9px; border-radius: 7px; border: 1px solid var(--line);
  background: var(--paper); color: var(--text); font-size: 12.5px; min-width: 0; flex: 1 1 auto;
}
.wn :is(.wn-adapter-pop, .wn-space-drawer) :is(input, select):focus-visible {
  outline: none; border-color: var(--accent-line);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent);
}
.wn .wn-ap-btn {
  flex: none; padding: 6px 11px; border-radius: 7px; font-size: 12px; font-weight: 560;
  border: 1px solid var(--line); background: var(--paper); color: var(--body);
}
.wn .wn-ap-btn:hover:not(:disabled) { background: var(--wash); color: var(--text) }
.wn .wn-ap-btn.full { width: 100%; justify-content: center }
.wn .wn-ap-btn.tonal {
  border-color: var(--accent-line); background: var(--accent-bg); color: var(--accent);
}
.wn .wn-ap-btn.tonal:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 18%, var(--paper));
  border-color: var(--accent); color: var(--accent);
}
.wn .wn-ap-btn.tonal:disabled {
  border-color: var(--fine); background: var(--wash); color: var(--muted);
}
.wn .wn-ap-btn.primary {
  border-color: transparent; background: var(--accent); color: var(--on-accent, var(--paper));
}
.wn .wn-ap-btn.primary:hover:not(:disabled) { background: var(--accent); color: var(--on-accent, var(--paper)); filter: brightness(.94) }
.wn .wn-ap-btn.danger { border-color: color-mix(in srgb, var(--danger) 32%, transparent); color: var(--danger) }
.wn .wn-ap-btn.danger:hover:not(:disabled) { background: var(--red-bg); color: var(--danger) }
.wn .wn-ap-btn.danger-solid { border-color: transparent; background: var(--danger); color: var(--paper) }
.wn .wn-ap-btn.danger-solid:hover:not(:disabled) { background: var(--danger); color: var(--paper); filter: brightness(.94) }
.wn .wn-ap-foot {
  flex: none; display: grid; gap: 2px; padding: 7px 10px; border-top: 1px solid var(--fine);
  background: color-mix(in srgb, var(--canvas) 72%, var(--paper));
}
.wn .wn-ap-foot-link {
  width: 100%; justify-content: space-between; padding: 6px 8px; border-radius: 7px;
  font-size: 12.5px; font-weight: 550; color: var(--body);
}
.wn .wn-ap-foot-link svg { color: var(--muted) }
.wn .wn-ap-foot-link:hover { background: var(--wash); color: var(--text) }
.wn .wn-ap-foot-link:hover svg { color: var(--text) }

/* Shared candidate, quarantine, technical & segmented building blocks */
.wn .wn-ap-quarantine {
  display: grid; gap: 5px; padding: 10px 12px; border-radius: 8px;
  background: var(--canvas); border: 1px solid var(--fine); border-left: 3px solid var(--danger);
  font-size: 12px;
}
.wn .wn-ap-section { display: grid; gap: 8px; padding-top: 10px; border-top: 1px solid var(--fine) }
.wn .wn-ap-cand { display: grid; gap: 7px; padding: 10px 0; border-top: 1px solid var(--fine) }
.wn .wn-ap-cand:first-child { border-top: 0; padding-top: 2px }
.wn .wn-ap-code {
  margin: 0; padding: 9px 10px; border-radius: 7px; background: var(--canvas); border: 1px solid var(--fine);
  font-size: 11px; max-height: 140px; overflow: auto; white-space: pre-wrap; word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace; color: var(--body);
}
.wn .wn-ap-code.spacious { max-height: 240px; font-size: 11.5px; line-height: 1.5 }
.wn .wn-ap-kv { display: grid; gap: 5px }
.wn .wn-ap-kv-head { font-size: 11.5px; font-weight: 600; color: var(--muted) }
.wn .wn-ap-mini-list { display: grid; gap: 0 }
.wn .wn-ap-mini-row { display: grid; gap: 2px; padding: 7px 0; border-top: 1px solid var(--fine) }
.wn .wn-ap-mini-row:first-child { border-top: 0; padding-top: 0 }
.wn .wn-ap-val {
  display: grid; gap: 3px; font-size: 12px; padding: 8px 10px; border-radius: 7px;
  background: var(--canvas); border: 1px solid var(--fine); border-left: 3px solid var(--accent);
}
.wn .wn-ap-val-head { display: inline-flex; align-items: center; gap: 6px; color: var(--accent) }
.wn .wn-ap-val.err { border-left-color: var(--danger) }
.wn .wn-ap-val.err .wn-ap-val-head { color: var(--danger) }
.wn .wn-ap-chips { display: flex; flex-wrap: wrap; gap: 6px }
.wn .wn-ap-chip { padding: 3px 8px; border-radius: 6px; font-size: 12px; background: var(--canvas); border: 1px solid var(--fine); color: var(--body) }
.wn .wn-ap-seg {
  display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px;
  border-radius: 8px; background: var(--wash);
}
.wn .wn-ap-seg button { padding: 6px 8px; border-radius: 6px; font-size: 12px; color: var(--muted); justify-content: center }
.wn .wn-ap-seg button.active { background: var(--paper); color: var(--text); font-weight: 600; box-shadow: var(--shadow-sm) }

/* Layer 2 · Spacious Independent Right-Side Drawer ([data-space-drawer]) */
.wn:has([data-space-drawer]) .wn-minimap { right: min(476px, calc(92vw + 16px)) }
.wn .wn-space-drawer {
  position: absolute; top: 48px; bottom: 0; right: 0; z-index: 36;
  width: min(460px, 92vw); display: flex; flex-direction: column; overflow: hidden;
  background: var(--paper); border-left: 1px solid var(--line); box-shadow: var(--shadow);
  color: var(--text); font-size: 13px; line-height: 1.5; pointer-events: auto;
  animation: wn-enter 130ms ease both;
}
.wn .wn-sd-head {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 16px 24px 15px; border-bottom: 1px solid var(--line);
}
.wn .wn-sd-head h2 {
  font-size: 16px; font-weight: 620; letter-spacing: -.01em; color: var(--text); margin: 0;
}
.wn .wn-sd-body {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 18px 22px 28px; display: flex; flex-direction: column; gap: 20px;
}
.wn .wn-sd-section { display: grid; gap: 11px; min-width: 0 }
.wn .wn-sd-section + .wn-sd-section { padding-top: 20px; border-top: 1px solid var(--fine) }
.wn .wn-sd-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 10px }
.wn .wn-sd-sec-head h3 { font-size: 13.5px; font-weight: 620; letter-spacing: -.005em; color: var(--text); margin: 0 }
.wn .wn-sd-account {
  display: grid; gap: 7px; padding: 9px 12px; border-radius: 9px;
  background: var(--canvas); border: 1px solid var(--fine);
}
.wn .wn-sd-account-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0 }
.wn .wn-sd-account-row { display: flex; align-items: center; gap: 10px; flex: 1 1 auto; min-width: 0 }
.wn .wn-sd-account-row > span { flex: none; font-size: 12px; font-weight: 560; color: var(--muted) }
.wn .wn-sd-batch-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap }
.wn .wn-sd-sources {
  display: grid; gap: 0; border-radius: 9px; border: 1px solid var(--fine);
  padding: 2px 13px; background: var(--paper);
}
.wn .wn-sd-source { display: grid; gap: 8px; padding: 9px 0; border-top: 1px solid var(--fine) }
.wn .wn-sd-source:first-child { border-top: 0 }
.wn .wn-sd-source-actions { display: inline-flex; align-items: center; gap: 6px; flex: none }
.wn .wn-sd-leave {
  display: grid; gap: 8px; padding-top: 12px; margin-top: 2px;
  border-top: 1px solid var(--fine); min-width: 0; max-width: 100%;
}
.wn .wn-sd-danger-triggers {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0;
}
.wn .wn-sd-danger-confirm {
  display: grid; gap: 9px; padding: 11px 12px; border-radius: 8px;
  background: var(--red-bg); border: 1px solid color-mix(in srgb, var(--danger) 28%, var(--fine));
  min-width: 0; max-width: 100%;
}
.wn .wn-sd-danger-note {
  margin: 0; font-size: 12px; line-height: 1.5; color: var(--danger); font-weight: 520;
  overflow-wrap: anywhere;
}
.wn .wn-sd-cap-block {
  display: grid; gap: 7px; padding: 10px 12px; border-radius: 9px;
  background: var(--canvas); border: 1px solid var(--fine); min-width: 0;
}
.wn .wn-sd-cap-block > h4,
.wn .wn-sd-block-title {
  margin: 0; font-size: 12px; font-weight: 600; color: var(--muted);
}
.wn .wn-sd-compact-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding: 8px 12px; border-radius: 9px; background: var(--canvas); border: 1px solid var(--fine); min-width: 0;
}
.wn .wn-sd-compact-label {
  font-size: 12px; font-weight: 600; color: var(--muted); flex: none;
}
.wn .wn-sd-cap-fold,
.wn .wn-sd-tech {
  border-radius: 9px; border: 1px solid var(--fine); background: var(--canvas);
  padding: 9px 12px; min-width: 0;
}
.wn .wn-sd-cap-fold > summary,
.wn .wn-sd-tech > summary {
  cursor: pointer; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 12.5px; font-weight: 560; color: var(--muted); min-width: 0; user-select: none;
}
.wn .wn-sd-cap-fold > summary::-webkit-details-marker,
.wn .wn-sd-tech > summary::-webkit-details-marker { display: none }
.wn .wn-sd-cap-fold > summary::after,
.wn .wn-sd-tech > summary::after { content: '›'; flex: none; color: var(--muted); font-size: 14px; transition: transform 120ms ease }
.wn .wn-sd-cap-fold[open] > summary::after,
.wn .wn-sd-tech[open] > summary::after { transform: rotate(90deg) }
.wn .wn-sd-cap-fold > summary:hover,
.wn .wn-sd-tech > summary:hover { color: var(--text) }
.wn .wn-sd-fold-title { flex: none; font-size: 12px; font-weight: 600; color: var(--body) }
.wn .wn-sd-fold-preview {
  flex: 1 1 auto; min-width: 0; text-align: right; font-size: 11.5px; font-weight: 480; color: var(--muted);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-sd-fold-body,
.wn .wn-sd-tech-body {
  display: grid; gap: 9px; padding-top: 10px; margin-top: 9px;
  border-top: 1px solid var(--fine); font-size: 12px; color: var(--body); min-width: 0;
}
.wn .wn-sd-workshop-card {
  display: grid; gap: 8px; padding: 10px 12px; border-radius: 9px;
  background: var(--canvas); border: 1px solid var(--fine); min-width: 0;
}
.wn .wn-sd-ws-main {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0;
}
.wn .wn-sd-ws-meta {
  min-width: 0; flex: 1 1 auto; display: grid; gap: 3px; justify-items: start;
}
.wn .wn-sd-ws-meta strong {
  font-size: 12.5px; font-weight: 600; color: var(--text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%;
}
.wn .wn-sd-folder-name {
  display: inline-block; max-width: 100%; padding: 1px 6px; border-radius: 5px;
  background: var(--paper); border: 1px solid var(--fine);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px; color: var(--muted);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-sd-ws-hint {
  font-size: 11.5px; line-height: 1.4;
}
.wn .wn-sd-feedback {
  display: grid; gap: 9px; padding: 13px 14px; border-radius: 9px;
  background: var(--canvas); border: 1px solid var(--fine);
}
.wn .wn-sd-rollback-row {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-top: 4px;
}
.wn .wn-welcome-guide,
.wn .wn-ap-plugin-guide {
  padding: 9px 12px; border-radius: 8px; font-size: 12.5px; line-height: 1.55;
  color: var(--body); background: var(--canvas); border: 1px solid var(--line);
  text-align: left;
}
.wn .wn-ap-override-link {
  padding: 2px 6px; border-radius: 5px; font-size: 11.5px; font-weight: 500;
  color: var(--muted); text-decoration: underline; text-underline-offset: 2px;
}
.wn .wn-ap-override-link:hover:not(:disabled) {
  color: var(--text); background: var(--wash); text-decoration: none;
}
.wn .wn-ap-cred-hint {
  font-size: 11px; color: var(--muted); line-height: 1.4;
}
.wn .wn-sd-list-block {
  display: grid; gap: 6px; padding-top: 8px; border-top: 1px solid var(--fine);
}
.wn .wn-sd-list-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 12px; font-weight: 600; color: var(--muted);
}
.wn .wn-sd-rule-row,
.wn .wn-sd-fb-row,
.wn .wn-sd-quar-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 7px 9px; border-radius: 7px; background: var(--paper); border: 1px solid var(--fine);
  font-size: 12px;
}
.wn .wn-sd-row-main {
  min-width: 0; flex: 1 1 auto; display: grid; gap: 2px;
}
.wn .wn-sd-row-main strong {
  font-size: 12.5px; font-weight: 560; color: var(--text); overflow-wrap: anywhere;
}
.wn .wn-sd-row-main small {
  font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere;
}
.wn .wn-sd-badge {
  display: inline-flex; align-items: center; width: fit-content;
  padding: 1px 6px; border-radius: 5px; font-size: 11px; font-weight: 560;
  background: var(--wash); color: var(--muted); white-space: nowrap;
}
.wn .wn-sd-badge.warn { background: var(--warn-bg); color: var(--warning) }
.wn .wn-sd-badge.err { background: var(--red-bg); color: var(--danger) }
.wn .wn-sd-badge.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-omni-snooze {
  flex: none; display: inline-flex; align-items: center; gap: 4px;
  padding: 3px 7px; border-radius: 6px; font-size: 11.5px; font-weight: 500;
  color: var(--muted);
}
.wn .wn-omni-snooze:hover { color: var(--text); background: var(--wash) }
.wn .wn-omni-snoozed-note {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 8px; border-radius: 7px; background: var(--canvas); border: 1px solid var(--fine);
  font-size: 11.5px; color: var(--muted);
}
.wn .wn-omni-snoozed-note button {
  padding: 2px 6px; border-radius: 5px; font-size: 11.5px; color: var(--accent);
}
.wn .wn-omni-snoozed-note button:hover { background: var(--accent-bg) }

/* In-Place Topbar Personal Custom Layer Preview / Save / Delete Card ([data-omni-layer-card]) */
.wn .wn-omni-layer-card {
  display: grid; gap: 9px; padding: 11px 12px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--canvas); color: var(--text);
  min-width: 0; max-width: 100%; overflow: hidden;
}
.wn .wn-omni-layer-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;
}
.wn .wn-omni-layer-title-wrap {
  display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto;
}
.wn .wn-omni-layer-title-wrap svg { flex: none; color: var(--accent) }
.wn .wn-omni-layer-title {
  font-size: 13px; font-weight: 600; color: var(--text);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-omni-layer-badge {
  flex: none; display: inline-flex; align-items: center;
  padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 560;
  color: var(--accent); background: var(--accent-bg); border: 1px solid var(--accent-line);
  white-space: nowrap;
}
.wn .wn-omni-layer-meta {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-width: 0;
}
.wn .wn-omni-layer-hits {
  font-size: 12px; font-weight: 560; color: var(--body); font-variant-numeric: tabular-nums;
}
.wn .wn-omni-layer-hits.zero { color: var(--warning) }
.wn .wn-omni-layer-desc {
  font-size: 11.5px; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere;
}
.wn .wn-omni-layer-zero {
  padding: 6px 9px; border-radius: 7px;
  background: var(--warn-bg); border: 1px solid color-mix(in srgb, var(--warning) 26%, var(--fine));
  color: var(--warning); font-size: 11.5px; line-height: 1.45; overflow-wrap: anywhere;
}
.wn .wn-omni-layer-samples {
  display: flex; flex-wrap: wrap; gap: 5px; min-width: 0;
}
.wn .wn-omni-layer-sample {
  display: inline-flex; align-items: center; max-width: 100%; min-width: 0;
  padding: 2px 8px; border-radius: 6px; border: 1px solid var(--fine);
  background: var(--paper); color: var(--body); font-size: 11.5px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-omni-layer-foot {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 2px; min-width: 0;
}
.wn .wn-omni-layer-cta {
  justify-content: center;
}
.wn .wn-omni-layer-cta.primary {
  color: var(--on-accent, var(--paper));
}
.wn .wn-omni-layer-cta.primary:hover:not(:disabled) {
  color: var(--on-accent, var(--paper));
}
.wn .wn-omni-layer-done {
  display: flex; align-items: center; gap: 6px; width: 100%; min-width: 0;
  padding: 6px 9px; border-radius: 7px; border: 1px solid var(--fine);
  background: var(--paper); color: var(--body); font-size: 12px; line-height: 1.4;
}
.wn .wn-omni-layer-done.ok {
  background: var(--accent-bg); border-color: var(--accent-line); color: var(--accent);
}
.wn .wn-omni-layer-done span {
  min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere;
}

/* Layer 2 Drawer · Member One-Click Pull-from-Source & Personal Layers List */
.wn .wn-sd-pull-box {
  display: grid; gap: 9px; padding: 12px 14px; border-radius: 9px;
  background: var(--canvas); border: 1px solid var(--fine); min-width: 0; max-width: 100%;
}
.wn .wn-sd-pull-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;
}
.wn .wn-sd-pull-head h4 {
  margin: 0; font-size: 12.5px; font-weight: 600; color: var(--text);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-sd-registry-details {
  min-width: 0;
}
.wn .wn-sd-registry-details > summary {
  cursor: pointer; list-style: none; display: inline-flex; align-items: center; gap: 5px;
  font-size: 11.5px; font-weight: 520; color: var(--muted); user-select: none;
}
.wn .wn-sd-registry-details > summary::-webkit-details-marker { display: none }
.wn .wn-sd-registry-details > summary::before {
  content: '›'; font-size: 13px; line-height: 1; color: var(--muted); transition: transform 120ms ease;
}
.wn .wn-sd-registry-details[open] > summary::before { transform: rotate(90deg) }
.wn .wn-sd-registry-details > summary:hover { color: var(--text) }
.wn .wn-sd-registry-row {
  display: flex; padding-top: 7px; min-width: 0;
}
.wn .wn-sd-staged-card {
  display: grid; gap: 8px; padding: 10px 12px; border-radius: 8px;
  background: var(--paper); border: 1px solid var(--line); min-width: 0; max-width: 100%;
}
.wn .wn-sd-staged-top {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-width: 0;
}
.wn .wn-sd-staged-top strong {
  font-size: 12.5px; font-weight: 600; color: var(--text); min-width: 0; overflow-wrap: anywhere;
}
.wn .wn-sd-staged-badges {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0;
}
.wn .wn-sd-staged-actions {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 2px;
}
.wn .wn-sd-personal-layers {
  display: grid; gap: 5px; min-width: 0;
}
.wn .wn-sd-layer-line {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 6px 9px; border-radius: 7px; background: var(--paper); border: 1px solid var(--fine);
  min-width: 0;
}
.wn .wn-sd-layer-line-main {
  display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto;
}
.wn .wn-sd-layer-name {
  font-size: 12.5px; font-weight: 560; color: var(--text);
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wn .wn-sd-quiet-del {
  flex: none; padding: 3px 7px; font-size: 11.5px; color: var(--muted);
}
.wn .wn-sd-quiet-del:hover:not(:disabled) {
  color: var(--danger); background: var(--red-bg);
}

/* Batch 2 · Honest TLS/CA Diagnostics, Viewer Identity Picker & Inspector Anomaly Form */
.wn [data-tls-ca-warning] {
  display: inline-flex; align-items: center; flex: none;
  padding: 1px 7px; border-radius: 5px; font-size: 11.5px; font-weight: 600;
  color: var(--warning); background: var(--warn-bg);
  border: 1px solid color-mix(in srgb, var(--warning) 28%, var(--fine));
  white-space: nowrap;
}
.wn .wn-stageb-identity {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 8px 11px; border-radius: 8px;
  border: 1px solid var(--line); background: var(--canvas);
  min-width: 0; max-width: 100%;
}
.wn .wn-stageb-identity-label {
  flex: none; font-size: 12px; font-weight: 560; color: var(--body); white-space: nowrap;
}
.wn .wn-stageb-select {
  flex: 1 1 150px; min-width: 0; padding: 5px 8px; border-radius: 7px;
  border: 1px solid var(--line); background: var(--paper); color: var(--text);
  font-size: 12px; line-height: 1.35;
}
.wn .wn-stageb-select:focus-visible {
  outline: none; border-color: var(--accent-line);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent);
}
.wn .wn-sd-identity {
  display: grid; gap: 7px; padding: 9px 12px; border-radius: 9px;
  background: var(--canvas); border: 1px solid var(--fine);
  min-width: 0; max-width: 100%;
}
.wn .wn-sd-identity-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-width: 0;
}
.wn .wn-sd-identity-title {
  font-size: 12.5px; font-weight: 600; color: var(--text);
}
.wn .wn-sd-identity-status-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-width: 0;
}
.wn .wn-sd-identity-unmatched {
  font-size: 12px; line-height: 1.45; color: var(--warning); overflow-wrap: anywhere;
}
.wn .wn-link-panel .wn-picker-input {
  width: 100%; min-width: 0; padding: 6px 9px; border-radius: 7px;
  border: 1px solid var(--line); background: var(--paper); color: var(--text); font-size: 12px;
}
.wn .wn-link-panel .wn-picker-input:focus-visible {
  outline: none; border-color: var(--accent-line);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent);
}
.wn .wn-link-panel .wn-anomaly-toggle {
  display: inline-flex; align-items: center; justify-content: space-between; gap: 6px;
  width: 100%; padding: 6px 10px; border-radius: 8px;
  border: 1px dashed var(--line); background: transparent; color: var(--muted); opacity: 1;
  font-size: 12px; font-weight: 520;
}
.wn .wn-link-panel .wn-anomaly-toggle:hover:not(:disabled) {
  background: var(--wash); color: var(--text); border-style: solid;
}
.wn .wn-link-panel .wn-anomaly-form {
  display: grid; gap: 7px; padding: 9px 10px; border-radius: 9px;
  border: 1px solid var(--fine); background: var(--canvas); min-width: 0; max-width: 100%;
}
.wn .wn-link-panel .wn-anomaly-submit {
  flex: none; padding: 6px 11px; border-radius: 7px;
  background: var(--accent); color: var(--on-accent, var(--paper));
  font-size: 12px; font-weight: 560;
}
.wn .wn-link-panel .wn-anomaly-submit:hover:not(:disabled) {
  background: var(--accent); color: var(--on-accent, var(--paper)); filter: brightness(.94);
}
.wn .wn-link-panel .wn-anomaly-done {
  display: grid; gap: 6px; padding: 8px 10px; border-radius: 8px;
  background: var(--accent-bg); border: 1px solid var(--accent-line); color: var(--text);
}
.wn .wn-link-panel .wn-anomaly-copy {
  justify-self: start; padding: 4px 9px; border-radius: 6px;
  border: 1px solid var(--accent-line); background: var(--paper); color: var(--accent);
  font-size: 11.5px; font-weight: 560;
}
.wn .wn-link-panel .wn-anomaly-copy:hover:not(:disabled) {
  background: var(--accent); color: var(--on-accent, var(--paper)); border-color: var(--accent);
}
@container (max-width: 780px) {
  .wn .wn-welcome { padding: 14px }
  .wn .wn-status.wn-welcome-inner,
  .wn .wn-welcome-inner,
  .wn .wn-status.wn-welcome-inner.wn-stageb-card,
  .wn .wn-stageb-card {
    width: min(100%, calc(100% - 8px));
    padding: 18px 16px;
  }
  .wn .wn-stageb-cred-row,
  .wn .wn-ap-cred-row,
  .wn .wn-link-panel .wn-anomaly-row {
    flex-wrap: wrap;
  }
  .wn .wn-stageb-input { flex: 1 1 160px }
}
@media (prefers-reduced-motion: reduce) {
  .wn :is([data-layer-preview], .wn-omni-reply, .wn-omni-drop) {
    animation: none;
  }
  .wn :is(.wn-adapter-pop, .wn-space-drawer) {
    animation: wn-reduced-fade 140ms ease-out both;
  }
  .wn :is(.wn-floating-bar, .wn-head .wn-ask-capsule, .wn-ask-icon, .wn-ask-send, .wn-ask-hint-chip, .wn-adapter-trigger svg, .wn-stageb-ready-summary > summary::before, .wn-sd-cap-fold > summary::after, .wn-sd-tech > summary::after, .wn-sd-registry-details > summary::before) {
    transition: none;
  }
}

/* Wave 4 · Lively Translucent Bottom Capsule, Lightweight Floating Insight & Dynamic Arrangement */
.wn .wn-floating-bar {
  position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 12;
  width: min(440px, calc(100% - 48px)); height: 42px; min-width: min(240px, calc(100% - 32px));
  display: flex; align-items: center; gap: 6px; padding: 0 6px 0 8px;
  border-radius: 999px; border: 1px solid rgba(15,23,42,.11);
  background: rgba(255,255,255,.76); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
  box-shadow: 0 8px 26px rgba(15,23,42,.08), 0 1px 3px rgba(15,23,42,.05);
  color: var(--text); pointer-events: auto; cursor: default;
  transition: left 200ms cubic-bezier(0.22, 1, 0.36, 1), width 220ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 180ms ease, box-shadow 200ms ease, border-color 180ms ease;
}
.wn .wn-floating-bar.is-focused,
.wn .wn-floating-bar.is-streaming,
.wn .wn-floating-bar.has-insight {
  width: min(580px, calc(100% - 48px));
  border-radius: 16px;
}
.wn .wn-floating-bar.is-streaming {
  border-color: var(--accent-line);
  box-shadow: 0 10px 32px color-mix(in srgb, var(--accent) 18%, rgba(15,23,42,.10)), 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent);
}
/* Clear .wn-minimap (right: 68px..234px) and right-side drawers (.wn-inspector 410px, [data-space-drawer] 460px) across 960px–1440px+ */
.wn:has(.wn-minimap) .wn-floating-bar {
  width: min(520px, calc(100% - 496px));
}
.wn:has(.wn-inspector) .wn-floating-bar {
  left: calc((100% - 410px) / 2);
  width: min(460px, calc(100% - 410px - 48px));
}
.wn:has(.wn-inspector):has(.wn-minimap) .wn-floating-bar {
  left: calc((100% - 600px) / 2);
  width: min(460px, calc(100% - 600px - 32px));
}
.wn:has([data-space-drawer]) .wn-floating-bar {
  left: calc((100% - 460px) / 2);
  width: min(460px, calc(100% - 460px - 48px));
}
.wn:has([data-space-drawer]):has(.wn-minimap) .wn-floating-bar {
  left: calc((100% - 654px) / 2);
  width: min(460px, calc(100% - 654px - 32px));
}
@container (min-width: 960px) {
  .wn[data-timeline="records"]:has(.wn-content > .wn-index) .wn-floating-bar {
    left: calc((100% + clamp(288px, 22.3%, 382px)) / 2);
    width: min(520px, calc(100% - clamp(288px, 22.3%, 382px) - 48px));
  }
  .wn[data-timeline="records"]:has(.wn-content > .wn-index):has(.wn-minimap) .wn-floating-bar {
    left: calc((100% - 248px + clamp(288px, 22.3%, 382px)) / 2);
    width: min(520px, calc(100% - clamp(288px, 22.3%, 382px) - 248px - 32px));
  }
  .wn[data-timeline="records"]:has(.wn-content > .wn-index):has(.wn-inspector) .wn-floating-bar {
    left: calc((100% - 410px + clamp(288px, 22.3%, 382px)) / 2);
    width: min(460px, calc(100% - 410px - clamp(288px, 22.3%, 382px) - 32px));
  }
  .wn[data-timeline="records"]:has(.wn-content > .wn-index):has([data-space-drawer]) .wn-floating-bar {
    left: calc((100% - 460px + clamp(288px, 22.3%, 382px)) / 2);
    width: min(460px, calc(100% - 460px - clamp(288px, 22.3%, 382px) - 32px));
  }
}
.wn[data-theme=dark] .wn-floating-bar {
  border-color: rgba(255,255,255,.13); background: rgba(22,27,34,.78);
  box-shadow: 0 10px 32px rgba(0,0,0,.42), 0 1px 4px rgba(0,0,0,.28);
}
.wn .wn-floating-bar:focus-within {
  border-color: var(--accent-line);
  box-shadow: 0 10px 30px rgba(15,23,42,.12), 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent);
}
.wn .wn-fb-session-dot.is-live {
  animation: wn-fb-pulse 1.2s ease-in-out infinite;
}
@keyframes wn-fb-pulse {
  0%, 100% { transform: scale(1); opacity: 1 }
  50% { transform: scale(1.45); opacity: .55 }
}
.wn .wn-fb-quick-chips {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 8px); z-index: 28;
  display: flex; align-items: center; justify-content: center; gap: 6px; flex-wrap: wrap;
  pointer-events: auto;
}
.wn .wn-fb-quick-chip {
  height: 26px; padding: 0 10px; border-radius: 999px; font-size: 11.5px; font-weight: 540;
  color: var(--body); background: color-mix(in srgb, var(--paper) 92%, transparent);
  border: 1px solid var(--line); box-shadow: 0 4px 12px rgba(15,23,42,.08);
  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
  transition: border-color 140ms ease, color 140ms ease, transform 140ms ease;
}
.wn .wn-fb-quick-chip:hover {
  border-color: var(--accent-line); color: var(--accent); transform: translateY(-1px);
}
.wn .wn-fb-insight {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 10px); z-index: 30;
  display: grid; gap: 8px; padding: 10px 13px 11px;
  border-radius: 14px; border: 1px solid var(--line);
  background: color-mix(in srgb, var(--paper) 95%, transparent);
  backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
  box-shadow: 0 14px 36px rgba(15,23,42,.14), 0 2px 6px rgba(15,23,42,.06);
  color: var(--text); user-select: text;
  animation: wn-insight-rise 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.wn[data-theme=dark] .wn-fb-insight {
  background: rgba(24,30,38,.94); border-color: rgba(255,255,255,.14);
  box-shadow: 0 16px 40px rgba(0,0,0,.52);
}
@keyframes wn-insight-rise {
  from { opacity: 0; transform: translateY(8px) scale(0.985) }
  to { opacity: 1; transform: translateY(0) scale(1) }
}
.wn .wn-fb-insight-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.wn .wn-fb-insight-badges { display: inline-flex; align-items: center; gap: 6px; min-width: 0 }
.wn .wn-fb-insight-head-acts { display: inline-flex; align-items: center; gap: 6px; flex: none }
.wn .wn-fb-insight-body { display: grid; gap: 7px }
.wn .wn-fb-insight-text {
  margin: 0; font-size: 13px; line-height: 1.54; color: var(--body);
  white-space: pre-wrap; overflow-wrap: anywhere;
}
.wn .wn-fb-insight-text.is-clamped {
  display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden;
}
.wn .wn-fb-insight-more {
  justify-self: start; padding: 0; font-size: 11.5px; font-weight: 560; color: var(--accent);
}
.wn .wn-omni-chip.is-action {
  color: var(--accent); border-color: var(--accent-line); background: var(--accent-bg);
}
.wn .wn-omni-chip.is-reset {
  color: var(--muted); border-style: dashed;
}
/* Dynamic Canvas Arrangement Status Pill & Group Headers (RM-03) */
.wn .wn-arrangement-bar {
  position: absolute; top: 10px; left: 50%; transform: translateX(-50%); z-index: 10;
  display: inline-flex; align-items: center; gap: 8px; max-width: calc(100% - 32px);
  height: 30px; padding: 0 8px 0 11px; border-radius: 999px;
  border: 1px solid var(--accent-line); background: color-mix(in srgb, var(--paper) 92%, transparent);
  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
  box-shadow: 0 4px 14px rgba(15,23,42,.08); font-size: 12px; color: var(--text);
  pointer-events: auto;
}
.wn .wn-arrangement-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); flex: none }
.wn .wn-arrangement-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 560 }
.wn .wn-arrangement-reset {
  flex: none; height: 22px; padding: 0 8px; border-radius: 999px; font-size: 11.5px; font-weight: 560;
  color: var(--accent); background: var(--accent-bg); white-space: nowrap;
}
.wn .wn-arrangement-reset:hover { background: var(--accent); color: var(--on-accent, var(--paper)) }
.wn .wn-arr-group-pill {
  position: absolute; z-index: 4; display: inline-flex; align-items: center; gap: 5px;
  height: 20px; padding: 0 8px; border-radius: 999px; pointer-events: none;
  font-size: 11px; font-weight: 600; border: 1px solid var(--line);
  background: color-mix(in srgb, var(--paper) 92%, transparent); color: var(--body);
}
.wn .wn-arr-group-pill.tone-risk { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 40%, transparent); background: var(--red-bg) }
.wn .wn-arr-group-pill.tone-warn { color: var(--wn-dsh-warn); border-color: var(--wn-dsh-warn-border); background: var(--wn-dsh-warn-soft) }
.wn .wn-arr-group-pill.tone-accent { color: var(--accent); border-color: var(--accent-line); background: var(--accent-bg) }
.wn .wn-arr-group-pill b { font-weight: 650; opacity: .82 }
.wn .wn-fb-composer.is-split {
  position: relative; display: flex; align-items: center; gap: 6px;
  height: 38px; padding: 0 5px 0 10px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--canvas); color: var(--text);
}
.wn .wn-fb-composer.is-split:focus-within {
  background: var(--paper); border-color: var(--accent-line);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 15%, transparent);
}
.wn .wn-fb-input {
  flex: 1 1 auto; min-width: 0; height: 100%; padding: 0 4px;
  border: 0; outline: none; background: transparent; color: var(--text);
  font-size: 13px; user-select: text;
}
.wn .wn-fb-input::placeholder { color: var(--muted) }
.wn .wn-fb-input:focus-visible { outline: none; box-shadow: none }
.wn .wn-fb-meta { position: relative; display: inline-flex; align-items: center; gap: 5px; flex: none; min-width: 0 }
.wn .wn-fb-meta.is-compact { max-width: 152px }
.wn .wn-fb-session-pill {
  display: inline-flex; align-items: center; gap: 5px; max-width: 180px; height: 26px; padding: 0 8px;
  border-radius: 999px; border: 1px solid var(--line); background: color-mix(in srgb, var(--paper) 75%, transparent);
  color: var(--body); font-size: 11.5px; font-weight: 530; white-space: nowrap;
}
.wn .wn-fb-meta.is-compact .wn-fb-session-pill { max-width: 120px; height: 26px; padding: 0 7px }
.wn .wn-fb-session-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); flex: none }
.wn .wn-fb-session-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-fb-model { font-style: normal; font-size: 10.5px; padding: 0 5px; border-radius: 4px; background: var(--wash); color: var(--muted); flex: none }
.wn .wn-fb-session-menu {
  position: absolute; left: 0; bottom: calc(100% + 6px); z-index: 32; min-width: 220px; max-width: 290px;
  max-height: 220px; overflow-y: auto; padding: 5px; display: grid; gap: 2px;
  border-radius: 10px; border: 1px solid var(--line); background: var(--paper); box-shadow: var(--shadow);
}
.wn .wn-copilot-head .wn-fb-session-menu { left: auto; right: 0; bottom: auto; top: calc(100% + 6px) }
.wn .wn-fb-session-opt {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%;
  padding: 6px 8px; border-radius: 7px; font-size: 12px; color: var(--body); justify-content: flex-start;
}
.wn .wn-fb-session-opt span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto }
.wn .wn-fb-session-opt small { flex: none; font-size: 11px; color: var(--muted) }
.wn .wn-fb-session-opt.active { background: var(--accent-bg); color: var(--accent); font-weight: 560 }
.wn .wn-fb-open-dsh {
  flex: none; height: 26px; padding: 0 8px; border-radius: 7px; font-size: 11.5px; font-weight: 560;
  color: var(--accent); background: var(--accent-bg); border: 1px solid var(--accent-line); white-space: nowrap;
}
.wn .wn-fb-open-dsh:hover { background: var(--accent); color: var(--on-accent, var(--paper)); border-color: var(--accent) }
.wn .wn-fb-expand {
  flex: none; height: 26px; padding: 0 8px; border-radius: 7px; font-size: 11.5px; font-weight: 530;
  color: var(--muted); white-space: nowrap;
}
.wn .wn-fb-expand:hover { color: var(--text); background: var(--wash) }
.wn .wn-fb-send {
  flex: none; width: 28px; height: 28px; border-radius: 9px; padding: 0;
  background: var(--accent); color: var(--on-accent, var(--paper));
}
.wn .wn-fb-send:hover:not(:disabled) { background: var(--accent); color: var(--on-accent, var(--paper)); filter: brightness(.93) }
.wn .wn-fb-send:disabled { opacity: .4; cursor: default }
.wn .wn-fb-matches {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 8px); z-index: 30;
  max-height: 240px; overflow-y: auto; padding: 5px; display: grid; gap: 2px;
  border-radius: 11px; border: 1px solid var(--line); background: var(--paper); box-shadow: var(--shadow);
}
.wn .wn-fb-match {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px;
  border-radius: 7px; font-size: 12.5px; color: var(--text); justify-content: flex-start;
}
.wn .wn-fb-match:is(.is-active, [aria-selected=true]) { background: var(--accent-bg); color: var(--accent) }
.wn .wn-fb-match-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-fb-match-kind { flex: none; font-style: normal; font-size: 11px; padding: 1px 6px; border-radius: 99px; background: var(--wash); color: var(--muted) }

/* Integrated Bottom Resizable Split Panel (flex sibling below .wn-content) */
.wn .wn-copilot-split {
  position: relative; flex: 0 0 auto; height: clamp(220px, 34vh, 52vh); min-height: 180px; max-height: calc(100% - 320px);
  display: flex; flex-direction: column; background: var(--paper); border-top: 1px solid var(--line);
  color: var(--text); z-index: 16; user-select: text;
}
.wn:has(.wn-inspector) .wn-copilot-split { margin-right: 410px }
.wn:has([data-space-drawer]) .wn-copilot-split { margin-right: min(460px, 92vw) }
.wn .wn-copilot-handle {
  flex: none; height: 6px; cursor: ns-resize; display: flex; align-items: center; justify-content: center;
  background: transparent; touch-action: none;
}
.wn .wn-copilot-handle i { width: 34px; height: 3px; border-radius: 99px; background: var(--line); transition: background-color 120ms ease }
.wn .wn-copilot-handle:hover i { background: var(--accent) }
.wn .wn-copilot-head {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 4px 12px 7px; border-bottom: 1px solid var(--fine); font-size: 12.5px;
}
.wn .wn-copilot-head-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0 }
.wn .wn-copilot-head-left strong { font-weight: 600; white-space: nowrap }
.wn .wn-copilot-focus { padding: 1px 6px; border-radius: 5px; font-size: 11px; font-weight: 600; background: var(--accent-bg); color: var(--accent) }
.wn .wn-copilot-collapse { width: 24px; height: 24px; border-radius: 6px; color: var(--muted); flex: none }
.wn .wn-copilot-feed {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 10px 14px; display: flex; flex-direction: column; gap: 9px;
}
.wn .wn-copilot-empty { color: var(--muted); font-size: 12.5px; padding: 6px 2px }
.wn .wn-copilot-msg { display: grid; gap: 6px; max-width: 820px; font-size: 13px; line-height: 1.52 }
.wn .wn-copilot-msg.is-user { align-self: flex-end; padding: 6px 11px; border-radius: 10px; background: var(--accent-bg); color: var(--text) }
.wn .wn-copilot-msg.is-assistant { align-self: flex-start; width: 100%; padding: 2px 0; color: var(--body) }
.wn .wn-copilot-text { white-space: pre-wrap; overflow-wrap: anywhere }
.wn .wn-copilot-streaming { color: var(--muted); font-size: 12px }
.wn .wn-copilot-err { padding: 6px 9px; border-radius: 7px; background: var(--red-bg); color: var(--danger); font-size: 12px }
.wn .wn-copilot-quality { color: var(--wn-dsh-warn); font-size: 11.5px }
.wn .wn-copilot-foot { flex: none; padding: 7px 12px 9px; border-top: 1px solid var(--fine); background: var(--paper) }

/* Inline ProposalEnvelope Human Confirmation Card */
.wn .wn-proposal-card {
  display: grid; gap: 7px; padding: 9px 11px; border-radius: 9px;
  border: 1px solid var(--wn-dsh-warn-border); background: var(--wn-dsh-warn-soft); color: var(--text);
}
.wn .wn-proposal-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12.5px }
.wn .wn-proposal-tag {
  padding: 1px 6px; border-radius: 5px; font-size: 11px; font-weight: 600;
  color: var(--wn-dsh-warn); border: 1px solid var(--wn-dsh-warn-border); background: var(--paper);
}
.wn .wn-proposal-actions { display: flex; align-items: center; gap: 7px }
.wn .wn-proposal-done { font-size: 12px; color: var(--muted); font-weight: 550 }
.wn .wn-proposal-done.ok { color: var(--accent) }

@container (max-width: 780px) {
  .wn .wn-floating-bar,
  .wn:has(.wn-minimap) .wn-floating-bar,
  .wn:has(.wn-inspector) .wn-floating-bar,
  .wn:has(.wn-inspector):has(.wn-minimap) .wn-floating-bar,
  .wn:has([data-space-drawer]) .wn-floating-bar,
  .wn:has([data-space-drawer]):has(.wn-minimap) .wn-floating-bar {
    left: 50%; width: calc(100% - 24px); max-width: calc(100% - 24px);
  }
  .wn:has(.wn-floating-bar) .wn-minimap { bottom: 68px }
  .wn:has(.wn-inspector) .wn-copilot-split,
  .wn:has([data-space-drawer]) .wn-copilot-split { margin-right: 0 }
}

/* Wave 2 · MECE 4-State Epistemic Visual Grammar (WCAG 1.4.1), Offline Notice & External Deep Links */
.wn .wn-epistemic-badge {
  display: inline-flex; align-items: center; gap: 5px; flex: none; max-width: 100%;
  padding: 2px 8px; border-radius: 999px; font-size: 11.5px; line-height: 1.35;
  white-space: nowrap; vertical-align: middle;
}
.wn .wn-epistemic-badge.is-compact { padding: 1px 6px; gap: 4px; font-size: 11px }
.wn .wn-epistemic-glyph { flex: none }
.wn .wn-epistemic-label { font-weight: 600 }
.wn .wn-epistemic-sub { color: var(--muted); font-weight: 450; font-size: 11px; overflow: hidden; text-overflow: ellipsis }
.wn .wn-epistemic-badge[data-epistemic=blind] {
  color: var(--muted); background: var(--wash); border: 1px dashed var(--line);
}
.wn .wn-epistemic-badge[data-epistemic=drifted] {
  color: var(--danger); background: var(--red-bg); border: 1.5px solid var(--danger);
}
.wn .wn-epistemic-badge[data-epistemic=unknown] {
  color: var(--wn-dsh-warn); background: var(--wn-dsh-warn-soft); border: 1px dashed var(--wn-dsh-warn-border);
}
.wn .wn-epistemic-badge[data-epistemic=clean] {
  color: var(--accent); background: var(--accent-bg); border: 1px solid var(--accent-line);
}
.wn .wn-offline-pill {
  display: inline-flex; align-items: center; gap: 5px; flex: none;
  padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 560;
  color: var(--wn-dsh-warn); background: var(--wn-dsh-warn-soft);
  border: 1px dashed var(--wn-dsh-warn-border); white-space: nowrap;
}
.wn .wn-q-epistemic-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding-bottom: 9px; margin-bottom: 10px; border-bottom: 1px solid var(--fine);
}
.wn .wn-q-actions {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 6px;
}
.wn .wn-q-act-btn {
  display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 6px;
  font-size: 11.5px; font-weight: 560; border: 1px solid var(--line); background: var(--paper); color: var(--body);
}
.wn .wn-q-act-btn:hover:not(:disabled) { background: var(--wash); color: var(--text) }
.wn .wn-q-act-btn.primary { border-color: var(--accent-line); background: var(--accent-bg); color: var(--accent) }
.wn .wn-q-act-btn.primary:hover:not(:disabled) { background: var(--accent); color: var(--on-accent, var(--paper)); border-color: var(--accent) }
.wn .wn-q-act-btn.quiet { border-color: transparent; background: transparent; color: var(--muted); font-weight: 500 }
.wn .wn-q-act-btn.quiet:hover:not(:disabled) { background: var(--wash); color: var(--text) }
.wn .wn-q-card-head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
}
.wn .wn-q-spaces { display: grid; gap: 5px }
.wn .wn-q-space-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 8px; border-radius: 7px; background: var(--canvas); border: 1px solid var(--fine); font-size: 12px;
}
.wn .wn-external-link {
  display: inline-flex; align-items: center; gap: 5px; width: fit-content;
  padding: 5px 11px; border-radius: 8px; margin: 4px 0 6px;
  border: 1px solid var(--accent-line); background: var(--accent-bg); color: var(--accent);
  font-size: 12.5px; font-weight: 560; text-decoration: none;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.wn .wn-external-link:hover {
  background: var(--accent); color: var(--on-accent, var(--paper)); border-color: var(--accent);
}
.wn .wn-inspector-epistemic { margin: 4px 0 8px }
`;

export const sessionSidebarStyles = `
.wn-sbs { --wn-dsh-warn:#b45309; --wn-dsh-warn-soft:rgba(180,83,9,.09); --wn-dsh-warn-border:rgba(180,83,9,.28); --wn-sbs-accent:var(--accent,#2557d6); --wn-sbs-err:var(--danger,#c82829); display:grid; gap:6px; font-size:12px; line-height:1.4; color:inherit; min-width:0 }
body[data-ds-dark-theme] .wn-sbs,[data-theme="dark"] .wn-sbs,.dark .wn-sbs { --wn-dsh-warn:#f0a868; --wn-dsh-warn-soft:rgba(240,168,104,.11); --wn-dsh-warn-border:rgba(240,168,104,.30); --wn-sbs-accent:var(--accent,#7aaaff); --wn-sbs-err:var(--danger,#ff7b7b) }
@media (prefers-color-scheme:dark) { :root:not([data-theme="light"]):not([style*="color-scheme: light"]) .wn-sbs { --wn-dsh-warn:#f0a868; --wn-dsh-warn-soft:rgba(240,168,104,.11); --wn-dsh-warn-border:rgba(240,168,104,.30); --wn-sbs-accent:var(--accent,#7aaaff); --wn-sbs-err:var(--danger,#ff7b7b) } }
.wn-sbs-quiet-row,.wn-sbs-row { display:flex; align-items:center; justify-content:space-between; gap:6px; min-height:26px; min-width:0 }
.wn-sbs-muted { opacity:.62; font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-sbs-target { display:inline-flex; align-items:center; gap:5px; min-width:0; flex:1 1 auto; padding:2px 4px; margin-left:-4px; border:0; border-radius:6px; background:transparent; color:inherit; cursor:pointer; font:inherit; text-align:left }
.wn-sbs-target:hover { background:color-mix(in srgb,currentColor 6%,transparent) }
.wn-sbs-id { flex:none; padding:1px 5px; border-radius:4px; font-size:11px; font-weight:600; background:color-mix(in srgb,var(--wn-sbs-accent) 12%,transparent); color:var(--wn-sbs-accent) }
.wn-sbs-title { min-width:0; font-weight:600; font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-sbs-ghost { flex:none; padding:2px 7px; border-radius:6px; border:1px solid color-mix(in srgb,currentColor 13%,transparent); background:transparent; color:inherit; opacity:.78; cursor:pointer; font:inherit; font-size:11.5px; line-height:1.4 }
.wn-sbs-ghost:hover:not(:disabled) { opacity:1; background:color-mix(in srgb,currentColor 7%,transparent) }
.wn-sbs-meta { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; font-size:11.5px; color:inherit; min-width:0 }
.wn-sbs-facts { opacity:.68; white-space:nowrap }
.wn-sbs-ctx-toggle { padding:1px 5px; border:0; border-radius:5px; background:transparent; color:var(--wn-sbs-accent); cursor:pointer; font:inherit; font-size:11.5px; font-weight:540 }
.wn-sbs-ctx-toggle:hover { background:color-mix(in srgb,var(--wn-sbs-accent) 10%,transparent) }
.wn-sbs-lock { opacity:.62; font-size:11px; white-space:nowrap }
.wn-sbs-confirm { display:grid; gap:5px; padding:6px 8px; border-radius:7px; border:1px solid color-mix(in srgb,var(--wn-sbs-err) 28%,transparent); background:color-mix(in srgb,var(--wn-sbs-err) 6%,transparent); font-size:11.5px }
.wn-sbs-confirm-text { line-height:1.4; opacity:.9 }
.wn-sbs-confirm-actions { display:flex; align-items:center; gap:6px }
.wn-sbs-btn-danger { padding:2px 8px; border-radius:5px; border:0; background:var(--wn-sbs-err); color:#fff; cursor:pointer; font:inherit; font-size:11.5px; font-weight:560 }
.wn-sbs-drift { display:grid; gap:5px; padding:6px 8px; border-radius:7px; border:1px solid var(--wn-dsh-warn-border); background:var(--wn-dsh-warn-soft); color:var(--wn-dsh-warn); font-size:11.5px }
.wn-sbs-drift-text { line-height:1.38; overflow-wrap:anywhere }
.wn-sbs-drift-actions { display:flex; align-items:center; flex-wrap:wrap; gap:5px }
.wn-sbs-drift-primary { padding:2px 7px; border-radius:5px; border:1px solid var(--wn-dsh-warn-border); background:color-mix(in srgb,var(--wn-dsh-warn) 14%,transparent); color:var(--wn-dsh-warn); cursor:pointer; font:inherit; font-size:11px; font-weight:600 }
.wn-sbs-drift-btn { padding:2px 6px; border-radius:5px; border:0; background:transparent; color:var(--wn-dsh-warn); opacity:.84; cursor:pointer; font:inherit; font-size:11px }
.wn-sbs-drift-btn:hover,.wn-sbs-drift-primary:hover { opacity:1; background:color-mix(in srgb,var(--wn-dsh-warn) 18%,transparent) }
.wn-sbs-branch-pill { display:flex; align-items:center; gap:5px; min-height:24px; padding:2px 7px; border-radius:6px; border:1px solid color-mix(in srgb,var(--wn-sbs-accent) 24%,transparent); background:color-mix(in srgb,var(--wn-sbs-accent) 7%,transparent); font-size:11.5px; min-width:0 }
.wn-sbs-branch-label { min-width:0; flex:1 1 auto; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:540 }
.wn-sbs-branch-sep { opacity:.45 }
.wn-sbs-branch-act { flex:none; padding:1px 5px; border:0; border-radius:4px; background:transparent; color:var(--wn-sbs-accent); cursor:pointer; font:inherit; font-size:11.5px; font-weight:600 }
.wn-sbs-branch-dismiss { flex:none; width:18px; height:18px; padding:0; border:0; border-radius:4px; background:transparent; color:inherit; opacity:.6; cursor:pointer; font:inherit; line-height:1 }
.wn-sbs-branch-dismiss:hover { opacity:1; background:color-mix(in srgb,currentColor 8%,transparent) }
.wn-sbs-search { display:grid; gap:4px; padding-top:4px; border-top:1px solid color-mix(in srgb,currentColor 8%,transparent) }
.wn-sbs-input { width:100%; box-sizing:border-box; padding:5px 8px; border-radius:6px; border:1px solid color-mix(in srgb,currentColor 15%,transparent); background:transparent; color:inherit; font:inherit; font-size:12px }
.wn-sbs-pick { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:3px 0; min-width:0 }
.wn-sbs-pick-text { min-width:0; flex:1 1 auto; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:11.5px }
.wn-sbs-pre { margin:2px 0 0; padding:7px 9px; max-height:180px; overflow:auto; font-size:11px; line-height:1.45; white-space:pre-wrap; word-break:break-word; border-radius:7px; border:1px solid color-mix(in srgb,currentColor 9%,transparent); background:color-mix(in srgb,currentColor 3%,transparent); font-family:ui-monospace,SFMono-Regular,Consolas,monospace }
.wn-sbs-err { color:var(--wn-sbs-err); font-size:11.5px }
`;

/* Wave 3 · In-Place Zero-Echo Dock Auth Card (Form / OTP / Dark-Mode-Safe QR) & 4-Chunk Publish Gate */
export const dockAuthPublishStyles = `
.wn-dock-auth,.wn-publish-gate { --wn-dsh-font:var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Helvetica Neue",Helvetica,Arial,sans-serif); --wn-dsh-mono:var(--dsh-font-family-code,var(--dsh-font-family-code-default,"SF Mono","JetBrains Mono","Fira Code",Consolas,monospace)); --wn-dsh-surface:#ffffff; --wn-dsh-subtle:#f7f8fa; --wn-dsh-input-bg:#f8f9fb; --wn-dsh-pill-bg:rgba(15,17,21,.05); --wn-dsh-hover:var(--dsw-alias-interactive-bg-hover,rgba(15,17,21,.045)); --wn-dsh-border:rgba(15,17,21,.095); --wn-dsh-border-strong:rgba(15,17,21,.14); --wn-dsh-divider:rgba(15,17,21,.065); --wn-dsh-fg:var(--dsw-alias-label-primary,#0f1115); --wn-dsh-body:var(--dsw-alias-label-secondary,#343942); --wn-dsh-muted:var(--dsw-alias-label-tertiary,#68707c); --wn-dsh-faint:var(--dsw-alias-label-caption,#8a929e); --wn-dsh-accent:var(--dsw-alias-button-info-fill,#2557d6); --wn-dsh-accent-hover:var(--dsw-alias-button-info-hover,#1d49be); --wn-dsh-accent-ink:var(--dsw-alias-state-business-primary,#2557d6); --wn-dsh-on-accent:var(--dsw-alias-label-on-color,#ffffff); --wn-dsh-accent-soft:rgba(37,87,214,.065); --wn-dsh-accent-border:rgba(37,87,214,.24); --wn-dsh-focus-ring:rgba(37,87,214,.18); --wn-dsh-disabled-bg:rgba(15,17,21,.065); --wn-dsh-disabled-fg:rgba(15,17,21,.34); --wn-dsh-ok:#157a4c; --wn-dsh-ok-soft:rgba(21,122,76,.08); --wn-dsh-ok-border:rgba(21,122,76,.22); --wn-dsh-warn:#b45309; --wn-dsh-warn-soft:rgba(180,83,9,.09); --wn-dsh-warn-border:rgba(180,83,9,.28); --wn-dsh-err:#c82829; --wn-dsh-err-soft:rgba(200,40,41,.07); --wn-dsh-err-border:rgba(200,40,41,.24) }
body[data-ds-dark-theme] .wn-dock-auth,body[data-ds-dark-theme] .wn-publish-gate,[data-theme="dark"] .wn-dock-auth,[data-theme="dark"] .wn-publish-gate,.dark .wn-dock-auth,.dark .wn-publish-gate { --wn-dsh-surface:#202125; --wn-dsh-subtle:#191a1e; --wn-dsh-input-bg:#17181c; --wn-dsh-pill-bg:rgba(255,255,255,.075); --wn-dsh-hover:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.055)); --wn-dsh-border:rgba(255,255,255,.11); --wn-dsh-border-strong:rgba(255,255,255,.155); --wn-dsh-divider:rgba(255,255,255,.075); --wn-dsh-fg:var(--dsw-alias-label-primary,#f3f5f8); --wn-dsh-body:var(--dsw-alias-label-secondary,#c8cfd8); --wn-dsh-muted:var(--dsw-alias-label-tertiary,#949ca8); --wn-dsh-faint:var(--dsw-alias-label-caption,#78808c); --wn-dsh-accent:#3867f4; --wn-dsh-accent-hover:#4b78ff; --wn-dsh-accent-ink:var(--dsw-alias-state-business-primary,#7aaaff); --wn-dsh-on-accent:#ffffff; --wn-dsh-accent-soft:rgba(122,170,255,.10); --wn-dsh-accent-border:rgba(122,170,255,.28); --wn-dsh-focus-ring:rgba(122,170,255,.22); --wn-dsh-disabled-bg:rgba(255,255,255,.08); --wn-dsh-disabled-fg:rgba(255,255,255,.36); --wn-dsh-ok:#4fd288; --wn-dsh-ok-soft:rgba(79,210,136,.10); --wn-dsh-ok-border:rgba(79,210,136,.26); --wn-dsh-warn:#f0a868; --wn-dsh-warn-soft:rgba(240,168,104,.11); --wn-dsh-warn-border:rgba(240,168,104,.30); --wn-dsh-err:#ff7b7b; --wn-dsh-err-soft:rgba(255,123,123,.10); --wn-dsh-err-border:rgba(255,123,123,.28) }
@media (prefers-color-scheme:dark) {
  :root:not([data-theme="light"]):not([style*="color-scheme: light"]) .wn-dock-auth,:root:not([data-theme="light"]):not([style*="color-scheme: light"]) .wn-publish-gate { --wn-dsh-surface:#202125; --wn-dsh-subtle:#191a1e; --wn-dsh-input-bg:#17181c; --wn-dsh-pill-bg:rgba(255,255,255,.075); --wn-dsh-hover:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.055)); --wn-dsh-border:rgba(255,255,255,.11); --wn-dsh-border-strong:rgba(255,255,255,.155); --wn-dsh-divider:rgba(255,255,255,.075); --wn-dsh-fg:var(--dsw-alias-label-primary,#f3f5f8); --wn-dsh-body:var(--dsw-alias-label-secondary,#c8cfd8); --wn-dsh-muted:var(--dsw-alias-label-tertiary,#949ca8); --wn-dsh-faint:var(--dsw-alias-label-caption,#78808c); --wn-dsh-accent:#3867f4; --wn-dsh-accent-hover:#4b78ff; --wn-dsh-accent-ink:var(--dsw-alias-state-business-primary,#7aaaff); --wn-dsh-on-accent:#ffffff; --wn-dsh-accent-soft:rgba(122,170,255,.10); --wn-dsh-accent-border:rgba(122,170,255,.28); --wn-dsh-focus-ring:rgba(122,170,255,.22); --wn-dsh-disabled-bg:rgba(255,255,255,.08); --wn-dsh-disabled-fg:rgba(255,255,255,.36); --wn-dsh-ok:#4fd288; --wn-dsh-ok-soft:rgba(79,210,136,.10); --wn-dsh-ok-border:rgba(79,210,136,.26); --wn-dsh-warn:#f0a868; --wn-dsh-warn-soft:rgba(240,168,104,.11); --wn-dsh-warn-border:rgba(240,168,104,.30); --wn-dsh-err:#ff7b7b; --wn-dsh-err-soft:rgba(255,123,123,.10); --wn-dsh-err-border:rgba(255,123,123,.28) }
}

.wn-dock-auth { container-type:inline-size; padding:8px 12px 9px; gap:7px }
.wn-dock-auth .wn-dock-zero-echo-pill { display:inline-flex; align-items:center; gap:4px; flex:none; padding:1.5px 8px; border-radius:999px; border:1px solid var(--wn-dsh-ok-border); background:var(--wn-dsh-ok-soft); color:var(--wn-dsh-ok); font-size:11px; font-weight:580; line-height:16px; white-space:nowrap }
.wn-dock-auth .wn-dock-otp-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap }
.wn-dock-auth .wn-dock-otp-input { flex:0 1 196px; min-width:132px; height:38px; box-sizing:border-box; padding:0 12px; border-radius:9px; border:1px solid var(--wn-dsh-border-strong); background:var(--wn-dsh-input-bg); color:var(--wn-dsh-fg); font-family:var(--wn-dsh-mono); font-size:17px; font-weight:600; letter-spacing:0.32em; text-align:center; font-variant-numeric:tabular-nums; outline:none; transition:border-color 120ms ease,box-shadow 120ms ease,background-color 120ms ease }
.wn-dock-auth .wn-dock-otp-input::placeholder { letter-spacing:0.06em; font-size:12.5px; font-weight:450; color:var(--wn-dsh-faint) }
.wn-dock-auth .wn-dock-otp-input:focus-visible { border-color:var(--wn-dsh-accent-ink); background:var(--wn-dsh-surface); box-shadow:0 0 0 2px var(--wn-dsh-focus-ring) }
.wn-dock-auth .wn-dock-countdown { font-family:var(--wn-dsh-mono); font-size:11.5px; color:var(--wn-dsh-muted); font-variant-numeric:tabular-nums; white-space:nowrap }
.wn-dock-auth .wn-dock-countdown.is-expired { color:var(--wn-dsh-err); font-weight:560 }
.wn-dock-auth .wn-dock-qr-row { display:flex; align-items:center; gap:12px; padding:6px 8px; border-radius:10px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-subtle); min-width:0 }
/* Mandatory white quiet-zone for QR scannability in both Light and Dark Mode */
.wn-dock-auth .wn-dock-qr-frame { flex:none; display:inline-flex; align-items:center; justify-content:center; width:108px; height:108px; box-sizing:border-box; background:#ffffff !important; color:#0f1115 !important; padding:8px; border-radius:8px; border:1px solid rgba(15,17,21,.12); box-shadow:0 1px 3px rgba(0,0,0,.08) }
.wn-dock-auth .wn-dock-qr-img { display:block; width:92px; height:92px; object-fit:contain; image-rendering:pixelated; background:#ffffff }
.wn-dock-auth .wn-dock-qr-fallback { font-family:var(--wn-dsh-mono); font-size:10.5px; line-height:1.35; text-align:center; color:#0f1115; word-break:break-all; overflow:hidden; max-height:92px }
.wn-dock-auth .wn-dock-qr-meta { display:flex; flex-direction:column; gap:6px; flex:1 1 auto; min-width:0 }
.wn-dock-auth .wn-dock-qr-instr { font-size:12.5px; line-height:1.42; color:var(--wn-dsh-body) }
.wn-dock-auth .wn-dock-qr-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap }
.wn-dock-auth .wn-dock-escape-row { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding-top:4px; border-top:1px solid var(--wn-dsh-divider); min-width:0 }
.wn-dock-auth .wn-dock-escape-sub { font-size:11px; line-height:1.4; color:var(--wn-dsh-muted); min-width:0 }
.wn-dock-auth button.wn-dock-escape-btn { flex:none; height:24px; padding:0 8px; border-radius:6px; border:1px solid var(--wn-dsh-border); background:transparent; color:var(--wn-dsh-body); display:inline-flex; align-items:center; gap:4px; font-size:11.5px; font-weight:500; line-height:1; white-space:nowrap; cursor:pointer }
.wn-dock-auth button.wn-dock-escape-btn:hover:not(:disabled) { background:var(--wn-dsh-hover); border-color:var(--wn-dsh-border-strong); color:var(--wn-dsh-fg) }
.wn-dock-auth button.wn-dock-escape-btn:focus-visible { outline:none; box-shadow:0 0 0 2px var(--wn-dsh-focus-ring) }

/* 2-Second 4-Chunk Controlled Publish Gate UI */
.wn-publish-gate { padding:10px 12px; gap:7px }
.wn-publish-gate .wn-pg-chunk { display:flex; align-items:center; gap:8px; min-width:0; flex-wrap:wrap }
.wn-publish-gate .wn-pg-what { justify-content:space-between }
.wn-publish-gate .wn-pg-what-main { display:flex; align-items:center; gap:7px; flex-wrap:wrap; min-width:0; flex:1 1 auto }
.wn-publish-gate .wn-pg-verb { font-size:13px; font-weight:620; color:var(--wn-dsh-fg); white-space:nowrap }
.wn-publish-gate .wn-pg-arrow { color:var(--wn-dsh-faint); font-size:12px }
.wn-publish-gate .wn-pg-target { padding:1.5px 7px; border-radius:5.5px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-subtle); color:var(--wn-dsh-fg); font-family:var(--wn-dsh-mono); font-size:11.5px; font-weight:520; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-publish-gate .wn-pg-proofs { justify-content:space-between; font-size:12px; color:var(--wn-dsh-body); padding:4px 8px; border-radius:8px; background:var(--wn-dsh-subtle); border:1px solid var(--wn-dsh-divider) }
.wn-publish-gate .wn-pg-proof-line { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; font-variant-numeric:tabular-nums }
.wn-publish-gate .wn-pg-sep { color:var(--wn-dsh-faint) }
.wn-publish-gate .wn-pg-ok { color:var(--wn-dsh-ok); font-weight:560 }
.wn-publish-gate .wn-pg-fail { color:var(--wn-dsh-err); font-weight:600 }
.wn-publish-gate .wn-pg-owner-chip { display:inline-flex; align-items:center; gap:4px; padding:1px 7px; border-radius:999px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-surface); color:var(--wn-dsh-muted); font-size:11px; font-weight:520; white-space:nowrap }
.wn-publish-gate .wn-pg-reversibility { font-size:12px; line-height:1.42; color:var(--wn-dsh-muted); padding:2px 2px }
.wn-publish-gate .wn-pg-reversibility.is-warn { padding:5px 9px; border-radius:7px; border:1px solid var(--wn-dsh-warn-border); background:var(--wn-dsh-warn-soft); color:var(--wn-dsh-warn); font-weight:550 }
.wn-publish-gate .wn-pg-actions { justify-content:space-between; padding-top:4px; border-top:1px solid var(--wn-dsh-divider) }
.wn-publish-gate .wn-pg-cta-group { display:inline-flex; align-items:center; gap:6px; margin-left:auto }
.wn-publish-gate .wn-pg-diff-panel { display:grid; gap:5px; padding:7px 9px; border-radius:8px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-subtle); font-size:11.5px }
.wn-publish-gate .wn-pg-digest { font-family:var(--wn-dsh-mono); font-size:11px; color:var(--wn-dsh-muted); word-break:break-all }
.wn-publish-gate .wn-pg-file-list { margin:0; padding:0; list-style:none; max-height:144px; overflow-y:auto; display:grid; gap:2px }
.wn-publish-gate .wn-pg-file-item { display:flex; align-items:center; justify-content:space-between; gap:8px; font-family:var(--wn-dsh-mono); font-size:11px; color:var(--wn-dsh-body) }
.wn-publish-gate .wn-pg-err { font-size:11.5px; color:var(--wn-dsh-err); font-weight:550 }
@media (prefers-reduced-motion:reduce) {
  .wn-dock-auth .wn-dock-otp-input { transition:none }
}
`;
