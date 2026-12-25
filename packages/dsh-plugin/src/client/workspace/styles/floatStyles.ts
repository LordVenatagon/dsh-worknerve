// Unified floating detail card & compact chrome tooltip styles (`[data-layer-preview]`).
// Mounted at `[data-mp-app]` root so Overview, Lifecycle, Stage, Task, and chrome
// `[data-tip]` tooltips share one visual surface and coordinate frame.
export const floatStyles = `
.wn [data-layer-preview] {
  position: absolute; z-index: var(--float-z, 40); pointer-events: none; overflow: hidden; padding: 10px 13px;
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

/* Outer-shell status indicators & standalone / dataQuality popovers */
.wn .wn-status-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--accent) }
.wn .wn-status-dot.ok { background: #15803d }
.wn .wn-status-dot.warn { background: var(--warning) }
.wn .wn-status-dot.err { background: var(--danger) }
.wn .wn-quality-btn.warn { color: var(--warning); background: var(--warn-bg) }
.wn .wn-quality-btn.err { color: var(--danger); background: var(--red-bg) }
.wn .wn-pop-note { display: block; margin-bottom: 8px; color: var(--muted) }
.wn .wn-standalone-list { display: grid; gap: 7px; max-height: 360px; overflow: auto }
.wn .wn-standalone-card {
  display: grid; gap: 4px; padding: 9px 10px; border-radius: 9px;
  border: 1px solid var(--line); background: var(--canvas);
}
.wn .wn-standalone-card.highlighted { border-color: var(--accent); background: var(--accent-bg) }
.wn .wn-standalone-head { display: flex; align-items: center; justify-content: space-between; gap: 8px }
.wn .wn-standalone-head strong { font-size: 13px; color: var(--text) }
.wn .wn-standalone-state {
  flex: none; padding: 1px 7px; border-radius: 99px; font-size: 11px; font-weight: 600;
  background: var(--wash); color: var(--body);
}
.wn .wn-standalone-state[data-state=done] { background: var(--accent-bg); color: var(--accent) }
.wn .wn-standalone-state[data-state=blocked] { background: var(--red-bg); color: var(--danger) }
.wn .wn-standalone-actions { display: flex; gap: 6px; margin-top: 3px }
.wn .wn-standalone-actions button {
  padding: 4px 9px; font-size: 12px; border: 1px solid var(--accent-line);
  background: var(--paper); color: var(--accent);
}
.wn .wn-q-section { display: grid; gap: 6px; margin-bottom: 10px }
.wn .wn-q-section h3 { font-size: 12px; color: var(--muted); font-weight: 600 }
.wn .wn-q-chips { display: flex; flex-wrap: wrap; gap: 5px }
.wn .wn-q-chip { padding: 2px 8px; border-radius: 99px; font-size: 11.5px; font-weight: 600; background: var(--wash) }
.wn .wn-q-chip.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-q-card {
  display: grid; gap: 2px; padding: 7px 9px; border-radius: 8px;
  border: 1px solid var(--line); background: var(--canvas); font-size: 12.5px;
}
.wn .wn-q-card.warn { border-color: color-mix(in srgb, var(--warning) 40%, transparent); background: var(--warn-bg) }
.wn .wn-q-card.err { border-color: color-mix(in srgb, var(--danger) 40%, transparent); background: var(--red-bg) }
.wn .wn-q-card.info { border-color: var(--accent-line); background: var(--accent-bg) }

/* Persistent Bottom Unified Omni-Bar */
.wn .wn-omni-anchor {
  position: absolute; left: 50%; transform: translateX(-50%); bottom: 44px; z-index: 32;
  width: min(680px, calc(100% - 28px)); display: flex; flex-direction: column; align-items: stretch;
  pointer-events: auto;
}
.wn .wn-omni {
  display: flex; align-items: center; gap: 7px; padding: 6px 8px 6px 12px;
  border-radius: 13px; border: 1px solid var(--line);
  background: color-mix(in srgb, var(--paper) 94%, transparent);
  backdrop-filter: blur(10px); box-shadow: var(--shadow); color: var(--text);
}
.wn .wn-omni-anchor.is-open .wn-omni {
  border-color: var(--accent-line);
  box-shadow: var(--shadow), 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent);
}
.wn .wn-omni-input {
  flex: 1 1 auto; min-width: 80px; height: 30px; font-size: 13px; color: var(--text);
  background: transparent; border: 0; outline: none;
}
.wn .wn-omni-input::placeholder { color: var(--muted) }
.wn .wn-omni-clear { width: 22px; height: 22px; border-radius: 99px; color: var(--muted); flex: none }
.wn .wn-omni-route {
  flex: none; max-width: 196px; height: 28px; padding: 0 9px; border-radius: 8px;
  font-size: 12px; font-weight: 560; border: 1px solid var(--line); background: var(--wash); color: var(--body);
}
.wn .wn-omni-route.obs { background: var(--accent-bg); border-color: var(--accent-line); color: var(--accent) }
.wn .wn-omni-route.code { background: color-mix(in srgb, var(--blue) 12%, var(--paper)); border-color: color-mix(in srgb, var(--blue) 32%, transparent); color: var(--blue) }
.wn .wn-omni-route-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-omni-send {
  flex: none; height: 28px; padding: 0 11px; border-radius: 8px; font-size: 12px; font-weight: 600;
  background: var(--accent); color: var(--paper);
}
.wn .wn-omni-send:hover:not(:disabled) { filter: brightness(.93); background: var(--accent); color: var(--paper) }
.wn .wn-omni-kbd {
  flex: none; padding: 1px 6px; border-radius: 5px; font-size: 11px;
  color: var(--muted); background: var(--wash); border: 1px solid var(--line);
}
.wn .wn-omni-drop, .wn .wn-omni-ws-menu {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 8px);
  border-radius: 12px; border: 1px solid var(--line); background: var(--paper);
  box-shadow: var(--shadow); overflow: hidden;
}
.wn .wn-omni-results {
  max-height: min(320px, 46dvh); overflow: auto; padding: 6px; display: grid; gap: 2px;
}
.wn .wn-omni-results button {
  display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 9px;
  border-radius: 8px; font-size: 12.5px; color: var(--text); justify-content: flex-start;
}
.wn .wn-omni-results button[aria-selected=true] { background: var(--accent-bg); color: var(--text) }
.wn .wn-omni-item-body { flex: 1 1 auto; min-width: 0; display: grid; gap: 1px }
.wn .wn-omni-item-body strong { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.wn .wn-omni-item-body small { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.wn .wn-omni-kind {
  flex: none; font-style: normal; font-size: 11px; padding: 1px 6px; border-radius: 99px;
  background: var(--wash); color: var(--muted);
}
.wn .wn-omni-kind.standalone { background: var(--accent-bg); color: var(--accent) }
.wn .wn-omni-empty { padding: 12px; font-size: 12.5px; color: var(--muted); text-align: center }
.wn .wn-omni-drop-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 6px 11px; border-top: 1px solid var(--fine); background: var(--rail); font-size: 11.5px;
}
.wn .wn-omni-route-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--body) }
.wn .wn-omni-hints { flex: none; color: var(--muted) }
.wn .wn-omni-ws-menu { left: auto; width: min(360px, 100%); padding: 8px; display: grid; gap: 4px }
.wn .wn-omni-ws-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 4px; font-size: 12.5px }
.wn .wn-omni-ws-reset { padding: 2px 7px; font-size: 11px; color: var(--accent); background: var(--accent-bg); border-radius: 6px }
.wn .wn-omni-ws-reason { padding: 0 4px 4px; color: var(--muted); font-size: 11.5px }
.wn .wn-omni-ws-opt {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 8px; border-radius: 8px;
  justify-content: flex-start;
}
.wn .wn-omni-ws-opt.active { background: var(--accent-bg); color: var(--accent) }
.wn .wn-omni-ws-icon { flex: none; font-size: 14px }
.wn .wn-omni-ws-meta { flex: 1 1 auto; min-width: 0; display: grid; gap: 1px }
.wn .wn-omni-ws-meta strong { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-omni-ws-meta small { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.wn .wn-omni-note {
  margin-top: 5px; align-self: center; padding: 4px 10px; border-radius: 8px;
  background: var(--paper); border: 1px solid var(--line); box-shadow: var(--shadow-sm); font-size: 12px; color: var(--warning);
}

/* Lightweight Connection Checklist & Transparent Adapter Popover */
.wn .wn-adapter-pop-wrap { position: absolute; inset: 0; z-index: 42; pointer-events: none }
.wn .wn-adapter-pop {
  position: absolute; top: 54px; right: 14px; width: min(540px, calc(100% - 28px));
  max-height: calc(100% - 108px); display: flex; flex-direction: column; overflow: hidden;
  border-radius: 14px; border: 1px solid var(--line); background: var(--paper); color: var(--text);
  box-shadow: var(--shadow); font-size: 12.5px; pointer-events: auto;
}
.wn .wn-ap-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 10px 12px; border-bottom: 1px solid var(--line); flex-wrap: wrap;
}
.wn .wn-ap-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap }
.wn .wn-ap-title strong { font-size: 14px }
.wn .wn-ap-actions { display: flex; align-items: center; gap: 5px }
.wn .wn-ap-actions button { padding: 4px 8px; font-size: 12px; border: 1px solid var(--line); background: var(--paper) }
.wn .wn-ap-close { width: 26px; height: 26px; padding: 0 !important; font-size: 16px !important; border: 0 !important }
.wn .wn-ap-health {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
  padding: 8px 12px; background: var(--rail); border-bottom: 1px solid var(--line);
}
.wn .wn-ap-hcell {
  display: grid; gap: 1px; padding: 5px 7px; border-radius: 8px;
  background: var(--paper); border: 1px solid var(--fine);
}
.wn .wn-ap-hcell small { font-size: 11px; color: var(--muted) }
.wn .wn-ap-hcell b { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.wn .wn-ap-hcell b.ok { color: #15803d }
.wn .wn-ap-hcell b.warn { color: var(--warning) }
.wn .wn-ap-hcell b.err { color: var(--danger) }
.wn .wn-ap-hcell b.info { color: var(--blue) }
.wn .wn-ap-tabs { display: flex; gap: 5px; padding: 7px 12px; border-bottom: 1px solid var(--fine) }
.wn .wn-ap-tab { padding: 5px 10px; border-radius: 7px; font-size: 12.5px; color: var(--body) }
.wn .wn-ap-tab.active { background: var(--accent); color: var(--paper); font-weight: 600 }
.wn .wn-ap-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 7px 12px; font-size: 12px; border-bottom: 1px solid var(--fine);
}
.wn .wn-ap-banner.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-ap-banner.err { background: var(--red-bg); color: var(--danger) }
.wn .wn-ap-banner.info { background: var(--wash); color: var(--body) }
.wn .wn-ap-body { flex: 1 1 auto; overflow: auto; padding: 11px 12px }
.wn .wn-ap-stack { display: grid; gap: 10px }
.wn .wn-ap-stack-xs { display: grid; gap: 6px }
.wn .wn-ap-card {
  display: grid; gap: 8px; padding: 10px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--canvas);
}
.wn .wn-ap-list { display: grid; gap: 6px }
.wn .wn-ap-item {
  display: grid; gap: 6px; padding: 8px 9px; border-radius: 9px;
  border: 1px solid var(--line); background: var(--paper);
}
.wn .wn-ap-mini { display: grid; gap: 2px; padding: 6px 8px; border-radius: 7px; background: var(--paper); border: 1px solid var(--fine) }
.wn .wn-ap-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap }
.wn .wn-ap-row.between { justify-content: space-between }
.wn .wn-ap-chips { display: flex; flex-wrap: wrap; gap: 5px }
.wn .wn-ap-pill {
  display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 99px;
  font-size: 11px; font-weight: 600; background: var(--wash); color: var(--body);
}
.wn .wn-ap-pill.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-ap-pill.warn { background: var(--warn-bg); color: var(--warning) }
.wn .wn-ap-pill.err { background: var(--red-bg); color: var(--danger) }
.wn .wn-ap-pill.info { background: color-mix(in srgb, var(--blue) 12%, var(--paper)); color: var(--blue) }
.wn .wn-ap-muted { color: var(--muted); font-size: 11.5px }
.wn .wn-ap-mono, .wn .wn-ap-digest { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; color: var(--muted) }
.wn .wn-ap-empty { padding: 12px; text-align: center; color: var(--muted) }
.wn .wn-ap-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 12px }
.wn .wn-ap-foot-row { padding-top: 4px; border-top: 1px solid var(--fine) }
.wn .wn-ap-quarantine {
  display: grid; gap: 5px; padding: 9px; border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent); background: var(--red-bg);
}
.wn .wn-ap-qrow { display: flex; align-items: center; gap: 6px; font-size: 12px }
.wn .wn-ap-val { display: grid; gap: 2px; padding: 7px 9px; border-radius: 8px; font-size: 12px }
.wn .wn-ap-val.ok { background: var(--accent-bg); color: var(--accent) }
.wn .wn-ap-val.err { background: var(--red-bg); color: var(--danger) }
.wn .wn-ap-code {
  margin: 0; padding: 7px; border-radius: 7px; background: var(--rail); font-size: 11px;
  max-height: 140px; overflow: auto; white-space: pre-wrap; word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.wn .wn-ap-fb { display: grid; gap: 6px; padding-top: 6px; border-top: 1px solid var(--fine) }
.wn .wn-adapter-pop input, .wn .wn-adapter-pop select {
  padding: 5px 8px; border-radius: 7px; border: 1px solid var(--line);
  background: var(--paper); color: var(--text); font-size: 12px; min-width: 120px; flex: 1 1 140px;
}
.wn .wn-ap-sm-input { max-width: 150px; flex: 0 1 150px !important }
.wn .wn-adapter-pop button.wn-ap-primary { background: var(--accent); color: var(--paper); padding: 5px 10px; font-weight: 600 }
.wn .wn-adapter-pop button.wn-ap-primary:hover:not(:disabled) { filter: brightness(.93); background: var(--accent); color: var(--paper) }
.wn .wn-adapter-pop button.wn-ap-danger { border: 1px solid color-mix(in srgb, var(--danger) 42%, transparent); color: var(--danger); padding: 5px 9px }
.wn .wn-adapter-pop button.wn-ap-danger-solid { background: var(--danger); color: #fff; padding: 5px 9px; font-weight: 600 }
.wn .wn-adapter-pop button.wn-ap-link { padding: 2px 6px; font-size: 11.5px; color: var(--accent) }
.wn .wn-adapter-pop button.wn-ap-pill-btn { padding: 4px 8px; border-radius: 7px; border: 1px solid var(--line); font-size: 11.5px }
.wn .wn-adapter-pop button.wn-ap-pill-btn.active { background: var(--accent); border-color: var(--accent); color: var(--paper) }
.wn .wn-adapter-pop summary { cursor: pointer; font-weight: 600; font-size: 12px; padding: 2px 0 }
`;
