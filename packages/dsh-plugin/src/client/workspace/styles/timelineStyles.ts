export const timelineStyles = `
.wn {
  --past: light-dark(#e3e9ef, #26313d);
  --past-line: light-dark(#cfd8e3, #344353);
  --later: var(--paper);
  --future-line: light-dark(#cbd5e1, #3a4858);
  --active: light-dark(#0c7a6b, #1f7a6a);
  --active-shadow: light-dark(rgba(12,122,107,.22), rgba(0,0,0,.34));
  & .wn-time-slice { position: absolute; inset-block: 0; pointer-events: none;
    background: color-mix(in srgb,var(--accent) 5%,transparent);
    box-shadow: inset 1px 0 var(--accent-line), inset -1px 0 var(--accent-line) }
  & .wn-time-slice[data-shift=true] { --accent: var(--warning); --accent-line: var(--warning) }
  & .wn-map-display { display: flex; align-items: center; gap: 2px; background: var(--wash);
    border-radius: 8px; padding: 3px; flex: none }
  & .wn-map-display button { color: var(--muted); padding: 0 10px; font-size: 13px; font-weight: 550; height: 26px }
  & .wn-map-display button[aria-pressed=true] { background: var(--paper); color: var(--text);
    box-shadow: 0 1px 3px #17212c18, inset 0 0 0 1px var(--fine); border-radius: 6px }
  & .wn-map-display + .wn-totals { margin-right: auto }
  & .wn-lane-note, & .wn-label.wn-short-interval { color: var(--muted); font-size: 13px; font-weight: 500;
    background: transparent; padding: 0; white-space: pre }
  & .wn-lane-note:hover, & .wn-label.wn-short-interval:hover { background: var(--wash); color: var(--accent) }
  & [data-under-day=false], & .wn-strip [data-on-day=false] .wn-entry-main { opacity: .43 }
  & [data-under-day=true] > span { box-shadow: inset 0 0 0 2px var(--accent) }
  & .wn-strip .wn-readout { display: inline-block; height: 24px; line-height: 22px; font-size: 12px; font-weight: 500;
    color: var(--muted); background: var(--canvas); border: 1px solid var(--fine); border-radius: 6px; padding: 0 7px;
    white-space: pre; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums }
  & .wn-index.wn-strip .wn-entry[data-reading=true]:not([data-inspect=true]) .wn-entry-main > :not([data-requirement],.wn-readout) { display: none }
  & .wn-index.wn-strip .wn-entry[data-inspect=true] .wn-readout { order: 2; min-width: 0; flex: 1 1 0 }
  & .wn-index.wn-strip .wn-entry[data-inspect=true] :is([data-secondary=true],[data-row-docs]) { display: none }
  & .wn-strip .wn-entry .wn-entry-main { pointer-events: auto }
  & .wn-legend .wn-stage-key i { width: 21px; height: 10px; border-radius: 3px; border: 0; background: var(--past);
    box-shadow: inset 0 0 0 1px var(--past-line) }
  & .wn-legend .wn-stage-key i.finished { height: 13px; display: inline-grid; place-items: center; color: var(--body) }
  & .wn-legend .wn-stage-key i.working { background: var(--active); box-shadow: inset 0 1px 0 rgba(255,255,255,.18) }
  & .wn-legend .wn-stage-key i.upcoming { background: var(--accent-bg); border: 1px solid var(--accent-line); box-shadow: none }
  & .wn-legend .wn-stage-key i.future { background: var(--later); border: 1px solid var(--future-line); box-shadow: none }
  & .wn-index.wn-strip { display: block; position: absolute; inset: 0; width: 100%;
    background: transparent; border: none; pointer-events: none; z-index: 3; container-type: normal }
  & .wn-index.wn-strip:has(.wn-stage-risk:is(:hover, :focus-visible)) { z-index: 25 }
  & .wn-strip .wn-index-list { height: 100% }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry { display: flex; align-items: center; padding: 0; border: none;
    background: transparent; overflow: visible; box-shadow: none; color: var(--text);
    transition: opacity 220ms ease, background-color 220ms ease }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry:has(.wn-stage-risk:is(:hover, :focus-visible)) { z-index: 25 }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=peak]:not([data-condensed=true]) {
    background: color-mix(in srgb, var(--accent) 5%, transparent);
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--accent) 16%, transparent),
      inset 0 -1px 0 color-mix(in srgb, var(--accent) 16%, transparent);
    border-radius: 10px }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=peak]:not([data-condensed=true])::before {
    content: ''; position: absolute; left: -14px; top: 8px; bottom: 8px; width: 3.5px;
    border-radius: 99px; background: var(--accent); pointer-events: none }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=peak]:not([data-condensed=true]) [data-requirement] strong {
    font-size: 15.5px; font-weight: 680 }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=peak][data-condensed=true] .wn-entry-main {
    box-shadow: inset 2.5px 0 0 var(--accent) }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry .wn-peak-note {
    position: absolute; left: 2px; bottom: 8px; max-width: min(340px, calc(100% - 28px));
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 11.5px; line-height: 16px; font-weight: 500; color: var(--muted);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    pointer-events: none; user-select: none }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry .wn-peak-note span {
    overflow: hidden; text-overflow: ellipsis }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry .wn-peak-note .wn-peak-dot {
    width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--warning);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--warning) 18%, transparent) }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry .wn-peak-note[data-tone=fail] .wn-peak-dot {
    background: var(--danger);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 20%, transparent) }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=near] { opacity: .94 }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:not(:hover, :focus-within, [data-hot=true]) .wn-entry-main [data-requirement] {
    opacity: .62; transition: opacity 180ms ease 0ms }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:not(:hover, :focus-within, [data-hot=true]) .wn-entry-main [data-requirement] strong {
    font-size: 13.5px; font-weight: 520; color: var(--muted) }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:not(:hover, :focus-within, [data-hot=true]) .wn-entry-main > .wn-assignment,
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:not(:hover, :focus-within, [data-hot=true]) .wn-entry-stage > [data-current] {
    opacity: .34; filter: grayscale(.85); transition: opacity 180ms ease 0ms, filter 180ms ease 0ms }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:not(:hover, :focus-within, [data-hot=true]) .wn-entry-main > :is([data-change], [data-due]:not([data-attention]), .wn-shortcut, [data-row-docs], [data-row-layers], .wn-focus-pin) {
    opacity: 0; transition: opacity 180ms ease 0ms }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:not([data-attention-pop=true]):not(:hover, :focus-within, [data-hot=true]) .wn-risk-wrap {
    opacity: 0; transition: opacity 180ms ease 0ms }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery][data-attention-pop=true]:not(:hover, :focus-within, [data-hot=true]) :is(.wn-risk-wrap, [data-due][data-attention]) {
    opacity: .9; transition: opacity 180ms ease 0ms }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:is(:hover, [data-hot=true]):not(:focus-within),
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:is(:hover, [data-hot=true]):not(:focus-within) .wn-entry-main > *,
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:is(:hover, [data-hot=true]):not(:focus-within) .wn-entry-stage > * {
    opacity: 1; filter: none; transition: opacity 200ms ease 140ms, filter 200ms ease 140ms }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:focus-within,
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:focus-within .wn-entry-main > *,
  & .wn-index.wn-strip .wn-entry.wn-progress-entry[data-attention-tier=periphery]:focus-within .wn-entry-stage > * {
    opacity: 1; filter: none; transition: opacity 140ms ease 0ms, filter 140ms ease 0ms }
  & .wn-index.wn-strip .wn-entry-main .wn-focus-reason {
    display: inline-flex; align-items: center; flex: none; height: 20px; padding: 0 7px;
    border-radius: 99px; font-size: 11px; line-height: 18px; font-weight: 600; letter-spacing: .01em;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--paper));
    border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent); white-space: nowrap; pointer-events: none }
  & .wn-index.wn-strip .wn-entry-main button.wn-focus-pin {
    display: inline-flex; align-items: center; gap: 3px; height: 22px; min-height: 22px; padding: 0 7px;
    border-radius: 99px; font-size: 11px; font-weight: 600; color: var(--muted);
    background: var(--canvas); border: 1px solid var(--fine); opacity: 0;
    transition: opacity 160ms ease, color 120ms ease, border-color 120ms ease, background-color 120ms ease }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry:is(:hover, :focus-within, [data-hot=true]) .wn-focus-pin,
  & .wn-index.wn-strip .wn-entry-main button.wn-focus-pin[aria-pressed=true] { opacity: 1 }
  & .wn-index.wn-strip .wn-entry-main button.wn-focus-pin[aria-pressed=true] {
    color: var(--accent); background: var(--accent-bg); border-color: var(--accent-line) }
  & .wn-index.wn-strip .wn-entry-main button.wn-focus-pin:hover {
    color: var(--accent); border-color: var(--accent-line); background: var(--accent-bg) }
  & .wn-row-stages { display: contents }
  & .wn-row-stages > :is(.wn-interval, .wn-stage-mark, .wn-stage-group) {
    transition: opacity 180ms ease 0ms, filter 180ms ease 0ms }
  & .wn-row-stages[data-attention-tier=periphery]:not([data-hot=true]) > :is(.wn-interval, .wn-stage-mark, .wn-stage-group):not([data-trace-muted=true]):not(:hover, :focus-visible) {
    opacity: .44; filter: saturate(.25); transition: opacity 180ms ease 0ms, filter 180ms ease 0ms }
  & .wn-row-stages[data-attention-tier=periphery][data-hot=true] > :is(.wn-interval, .wn-stage-mark, .wn-stage-group):not([data-trace-muted=true]):not(:focus-visible),
  & .wn-row-stages[data-attention-tier=periphery] > :is(.wn-interval, .wn-stage-mark, .wn-stage-group):hover:not(:focus-visible) {
    opacity: 1; filter: none; transition: opacity 200ms ease 140ms, filter 200ms ease 140ms }
  & .wn-row-stages[data-attention-tier=periphery] > :is(.wn-interval, .wn-stage-mark, .wn-stage-group):focus-visible {
    opacity: 1; filter: none; transition: opacity 140ms ease 0ms, filter 140ms ease 0ms }
  & :is(.wn-stage, .wn-short-interval, .wn-lane-note)[data-attention-tier=periphery]:not([data-hot=true], :hover, :focus-visible) {
    opacity: .34; filter: saturate(.3); transition: opacity 180ms ease 0ms, filter 180ms ease 0ms }
  & :is(.wn-stage, .wn-short-interval, .wn-lane-note)[data-attention-tier=periphery]:is(:hover, [data-hot=true]):not(:focus-visible) {
    opacity: 1; filter: none; transition: opacity 200ms ease 140ms, filter 200ms ease 140ms }
  & :is(.wn-stage, .wn-short-interval, .wn-lane-note)[data-attention-tier=periphery]:focus-visible {
    opacity: 1; filter: none; transition: opacity 140ms ease 0ms, filter 140ms ease 0ms }
  & .wn-far-note[data-attention-tier=periphery]:not([data-attention-pop=true], [data-hot=true], :hover, :focus-within) {
    opacity: .36; transition: opacity 180ms ease 0ms }
  & .wn-far-note[data-attention-tier=periphery]:is([data-hot=true], :hover):not(:focus-within) {
    opacity: 1; transition: opacity 200ms ease 140ms }
  & .wn-far-note[data-attention-tier=periphery]:focus-within {
    opacity: 1; transition: opacity 140ms ease 0ms }
  & .wn-index.wn-strip .wn-entry .wn-entry-main { display: flex; align-items: center; flex-wrap: nowrap; width: max-content;
    flex: none; max-width: calc(100% - 14px); gap: 8px; height: 28px; transform: translateY(calc(-1 * var(--label)));
    white-space: nowrap; font-size: 12.5px; color: var(--muted) }
  & .wn-index.wn-strip .wn-entry-main button { pointer-events: auto; flex: none; white-space: nowrap; min-height: 24px;
    color: var(--muted); font-size: 12px; gap: 4px; font-weight: 550; padding: 0; max-width: none; border-radius: 6px }
  & .wn-index.wn-strip .wn-entry-main button:hover { color: var(--accent); background: var(--accent-bg); text-decoration: none }
  & .wn-index.wn-strip .wn-entry-main button:hover small { text-decoration: none }
  & .wn-index.wn-strip .wn-entry-main [data-requirement] { color: var(--text); gap: 8px; align-items: center;
    height: 26px; padding: 0 6px 0 2px; border-radius: 6px;
    width: clamp(206px,23cqw,330px); flex: 0 1 auto; min-width: 9em; max-width: min(32vw, 400px) }
  & .wn-index.wn-strip .wn-entry-main [data-requirement] strong { font-weight: 650; font-size: 15px; line-height: 24px;
    letter-spacing: -.015em; text-wrap: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text) }
  & .wn-index.wn-strip .wn-entry-main [data-requirement] small { color: var(--muted); font-weight: 500; font-size: 11.5px;
    line-height: 18px; padding: 0 5px; border-radius: 4px; background: var(--wash);
    font-variant-numeric: tabular-nums; flex: none; letter-spacing: .01em }
  & .wn-index.wn-strip .wn-entry-main [data-requirement]:hover { background: var(--wash); color: var(--accent) }
  & .wn-index.wn-strip .wn-entry-main [data-requirement]:hover strong { color: var(--accent) }
  & .wn-index.wn-strip .wn-entry-main [data-requirement]:hover small { color: var(--accent); background: var(--accent-bg) }
  & .wn-index.wn-strip .wn-entry-main .wn-entry-stage { gap: 6px; flex-wrap: nowrap; flex: none }
  & .wn-index.wn-strip .wn-entry-main [data-current] { color: var(--body); font-size: 12px; font-weight: 550;
    height: 24px; line-height: 22px; gap: 5px; padding: 0 }
  & .wn-index.wn-strip .wn-entry-main [data-current]:not(:has(b)) { padding: 0 7px; background: var(--wash); color: var(--muted) }
  & .wn-index.wn-strip .wn-entry-main [data-current] b { display: inline-flex; align-items: center; height: 24px;
    font-weight: 520; font-size: 12px; line-height: 22px; padding: 0 7px; border-radius: 6px;
    color: var(--muted); background: color-mix(in srgb, var(--wash) 65%, transparent); font-variant-numeric: tabular-nums }
  & .wn-index.wn-strip .wn-entry-main [data-current]:hover { color: var(--accent); background: var(--accent-bg) }
  & .wn-index.wn-strip .wn-entry-main [data-current]:hover b { color: var(--accent); background: var(--accent-bg) }
  & .wn-index.wn-strip .wn-entry-main .wn-risk-wrap { position: relative; display: inline-flex; align-items: center; flex: none }
  & .wn-index.wn-strip .wn-entry-main .wn-stage-risk { height: 24px; border-radius: 6px; padding: 0 7px;
    font-size: 12px; line-height: 22px; font-weight: 580; color: var(--warning); background: var(--warn-bg) }
  & .wn-index.wn-strip .wn-entry-main .wn-stage-risk:hover { color: var(--warning); background: var(--warn-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warning) 36%, transparent) }
  & .wn-risk-peek {
    position: absolute; top: calc(100% + 6px); left: 0; z-index: 30;
    display: flex; flex-direction: column; gap: 6px;
    min-width: 210px; max-width: 280px; width: max-content; padding: 10px 13px;
    border-radius: var(--float-radius, 11px); border: 1px solid var(--line); background: var(--paper);
    box-shadow: var(--shadow); color: var(--body); text-align: left; white-space: normal;
    pointer-events: none; opacity: 0; visibility: hidden; transform: translateY(-2px);
    transition: opacity 140ms ease, transform 140ms ease, visibility 140ms ease;
  }
  & .wn-stage-risk:is(:hover, :focus-visible) + .wn-risk-peek {
    opacity: 1; visibility: visible; transform: translateY(0) }
  & .wn-risk-peek-item { display: flex; flex-direction: column; gap: 2px }
  & .wn-risk-peek-item + .wn-risk-peek-item { padding-top: 6px; border-top: 1px solid var(--fine) }
  & .wn-risk-peek-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px }
  & .wn-risk-peek-head b { font-size: 12px; line-height: 1.35; font-weight: 620; color: var(--text); overflow-wrap: anywhere }
  & .wn-risk-peek-head em {
    flex: none; font-style: normal; font-size: 10.5px; line-height: 16px; font-weight: 620;
    padding: 0 5px; border-radius: 4px; color: var(--warning); background: var(--warn-bg); white-space: nowrap }
  & .wn-risk-peek-item[data-tone=fail] .wn-risk-peek-head em { color: var(--danger); background: var(--red-bg) }
  & .wn-risk-peek-meta { font-size: 11px; line-height: 1.35; color: var(--muted) }
  & .wn-risk-peek-reason { font-size: 11.5px; line-height: 1.4; color: var(--body); overflow-wrap: anywhere }
  & .wn-assignment { display: flex; align-items: center; min-width: 0; gap: 5px; white-space: nowrap }
  & .wn-assignment button[data-mine-task] { min-width: 0; white-space: nowrap }
  & .wn-assignment i { border-radius: 4px; color: var(--accent); background: var(--accent-bg); font-weight: 600;
    font-size: 11px; line-height: 16px; padding: 1px 5px; font-style: normal; flex: none }
  & .wn-assignment b { overflow: hidden; text-overflow: ellipsis; font-weight: 560; font-size: 13px; color: var(--text) }
  & .wn-assignment span { font-size: 12px; color: var(--muted); font-weight: 500 }
  & .wn-assignment time { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums }
  & .wn-assignment [data-mine-tone=active] span { color: var(--accent) }
  & .wn-assignment [data-mine-tone=overdue] time, & .wn-assignment [data-mine-tone=blocked] span { color: var(--danger); font-weight: 600 }
  & .wn-assignment button + button { color: var(--accent); padding: 0 5px; font-size: 11.5px; font-weight: 600;
    border-radius: 4px; min-height: 20px }
  & .wn-strip .wn-assignment { height: 26px; padding: 2px 9px 2px 7px; gap: 4px; flex-shrink: .25;
    background: var(--canvas); border: 1px solid var(--fine); border-radius: 7px; border-inline-end: 1px solid var(--fine);
    box-shadow: inset 2.5px 0 0 var(--accent);
    transition: border-color 115ms ease, background-color 115ms ease, box-shadow 115ms ease }
  & .wn-strip .wn-assignment:has([data-mine-tone=overdue], [data-mine-tone=blocked]) {
    box-shadow: inset 2.5px 0 0 var(--danger) }
  & .wn-strip .wn-assignment:has(button:hover),
  & .wn-strip .wn-assignment:focus-within { border-color: var(--accent-line); background: var(--paper);
    box-shadow: inset 2.5px 0 0 var(--accent), 0 1px 3px rgba(15,23,42,.06) }
  & .wn-strip .wn-assignment:has([data-mine-tone=overdue], [data-mine-tone=blocked]):is(:has(button:hover), :focus-within) {
    border-color: color-mix(in srgb, var(--danger) 42%, var(--line));
    box-shadow: inset 2.5px 0 0 var(--danger), 0 1px 3px rgba(15,23,42,.06) }
  & .wn-index.wn-strip .wn-assignment button[data-mine-task] { flex-shrink: 1; gap: 6px; min-height: 20px; height: 22px;
    padding: 0; background: transparent }
  & .wn-index.wn-strip .wn-assignment button[data-mine-task]:hover { background: transparent; color: var(--accent) }
  & .wn-index.wn-strip .wn-assignment button[data-mine-task]:hover b { color: var(--accent) }
  & .wn-index.wn-strip .wn-assignment button[data-mine-more] { border-inline-start: 1px solid var(--fine); margin-inline-start: 2px }
  & .wn-index.wn-strip .wn-assignment button[data-mine-more]:hover { background: var(--accent-bg); color: var(--accent) }
  & .wn-inline .wn-assignment { justify-self: start; max-width: 100% }
  & .wn-inline .wn-assignment b { font-size: 13.5px }
  & .wn-inline .wn-assignment button { font-size: 13px; gap: 5px }
  & .wn-inline .wn-assignment time { font-variant-numeric: tabular-nums }
  & .wn-index.wn-strip .wn-entry-main [data-change] { height: 24px; border-radius: 6px; padding: 0 7px;
    font-size: 12px; line-height: 22px; font-weight: 550; color: var(--warning); background: var(--warn-bg);
    font-variant-numeric: tabular-nums }
  & .wn-index.wn-strip .wn-entry-main [data-change]:is(:hover,:focus-visible) { color: var(--warning); background: var(--warn-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warning) 36%, transparent) }
  & .wn-index.wn-strip .wn-entry-main [data-due] { height: 24px; border-radius: 6px; padding: 0 7px;
    font-size: 12px; line-height: 22px; font-weight: 520; color: var(--muted);
    background: color-mix(in srgb, var(--wash) 65%, transparent); font-variant-numeric: tabular-nums }
  & .wn-index.wn-strip .wn-entry-main [data-due]:hover { color: var(--accent); background: var(--accent-bg) }
  & .wn-index.wn-strip .wn-entry-main [data-due][data-attention] { color: var(--warning); background: var(--warn-bg);
    font-weight: 600; padding: 0 7px; font-size: 13px; line-height: 22px }
  & .wn-index.wn-strip .wn-entry-main [data-due][data-attention]:hover { color: var(--warning); background: var(--warn-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warning) 36%, transparent) }
  & .wn-index.wn-strip .wn-entry-main [data-due][data-attention=overdue] { color: var(--danger); background: var(--red-bg) }
  & .wn-index.wn-strip .wn-entry-main [data-due][data-attention=overdue]:hover { color: var(--danger); background: var(--red-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger) 36%, transparent) }
  & .wn-index.wn-strip .wn-entry-main [data-row-news] { height: 24px; border-radius: 6px; padding: 0 7px;
    font-size: 12px; line-height: 22px; font-weight: 600; color: var(--accent); background: var(--accent-bg) }
  & .wn-index.wn-strip .wn-entry-main :is(.wn-shortcut, [data-row-docs]) { height: 24px; border-radius: 6px;
    padding: 0 7px; font-size: 12px; line-height: 22px }
  @media (hover:hover) and (pointer:fine) {
    & .wn-index.wn-strip .wn-entry[data-condensed=true]:not([data-hot=true],:focus-within) .wn-shortcut[data-fixed=false],
    & .wn-index.wn-strip .wn-entry:not([data-condensed=true],[data-hot=true],:focus-within) .wn-entry-main
      :is(.wn-shortcut[data-secondary=true], [data-row-docs]) { opacity: 0; pointer-events: none }
  }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-entry-main { transform: none; border-radius: 6px;
    max-width: 100%; background: var(--paper); padding: 0 5px; gap: 6px; height: auto }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] [data-requirement] { width: auto; min-width: 0; max-width: none;
    height: auto; padding: 0 }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-stage-risk { height: auto; padding: 0 4px; background: transparent }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-shortcut { height: auto; padding: 0 4px }
  & .wn-index.wn-strip .wn-entry[data-above=true] .wn-entry-main { position: absolute; top: -3px; height: var(--dense-label); background: transparent; clip-path: inset(0) }
  & .wn-index.wn-strip .wn-entry[data-above=true] .wn-entry-main button { height: 100%; min-height: 0; outline-offset: -2px }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-entry-main button { min-height: var(--dense-label) }
  & .wn-index.wn-strip .wn-entry-main .wn-compact-assignment, & .wn-inline button.wn-compact-assignment {
    font-size: min(12px,var(--dense-label,12px)); color: var(--accent); font-weight: 600; background: var(--accent-bg);
    border-radius: 4px; padding-inline: 5px; line-height: 1 }
  & .wn-index.wn-strip .wn-entry-main .wn-compact-assignment:is([data-mine-tone=blocked],[data-mine-tone=overdue]),
  & .wn-inline button.wn-compact-assignment:is([data-mine-tone=blocked],[data-mine-tone=overdue]) {
    background: color-mix(in srgb,var(--danger) 8%,var(--paper)); color: var(--danger) }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] [data-requirement] strong { font-size: min(13px, var(--dense-label)); line-height: 1 }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-entry-stage { display: none }
  & .wn-strip [data-condensed=true] [data-requirement] strong { max-width: 189px; overflow: hidden; text-overflow: ellipsis }
  & .wn-strip .wn-entry .wn-entry-main .wn-shortcut[data-fixed=true] { opacity: 1 }
  &[data-timeline=stages] .wn-plane { background: var(--paper) }
  & .wn-explore[data-ink], & .wn-explore .wn-parent [data-ink], & .wn-inline[data-ink] { --route: var(--accent) }
  & .wn-label.wn-short-interval { color: var(--body); font-weight: 520 }
  & .wn-legend .wn-all { gap: 6px; color: var(--muted) }
}
`;
