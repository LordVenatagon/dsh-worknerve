export const timelineStyles = `
.wn {
  --past: light-dark(#cdd8e2,#465563);
  --later: var(--paper);
  --future-line: light-dark(#abb9c6,#66798a);
  --active: light-dark(#08796b,#65d9be);
  & .wn-time-slice { position: absolute; inset-block: 0; pointer-events: none;
    background: color-mix(in srgb,var(--accent) 5%,transparent);
    box-shadow: inset 1px 0 var(--accent-line), inset -1px 0 var(--accent-line) }
  & .wn-time-slice[data-shift=true] { --accent: var(--warning); --accent-line: var(--warning) }
  & .wn-map-display { display: flex; align-items: center; gap: 2px; background: var(--wash);
    border-radius: 8px; padding: 3px; flex: none }
  & .wn-map-display button { color: var(--muted); padding: 0 10px; font-size: 13px; font-weight: 550; height: 26px }
  & .wn-map-display button[aria-pressed=true] { background: var(--paper); color: var(--text);
    box-shadow: 0 1px 3px #17212c18,inset 0 0 0 1px #17212c0e; border-radius: 6px }
  & .wn-map-display + .wn-totals { margin-right: auto }
  & .wn-lane-note, & .wn-label.wn-short-interval { color: var(--muted); font-size: 13px; font-weight: 500;
    background: transparent; padding: 0; white-space: pre }
  & .wn-lane-note:hover, & .wn-label.wn-short-interval:hover { background: var(--wash); color: var(--accent) }
  & [data-under-day=false], & .wn-strip [data-on-day=false] .wn-entry-main { opacity: .43 }
  & [data-under-day=true] > span { box-shadow: inset 0 0 0 2px var(--accent) }
  & .wn-strip .wn-readout { font-size: 14px; font-weight: 550; color: var(--accent); white-space: pre;
    overflow: hidden; text-overflow: ellipsis }
  & .wn-index.wn-strip .wn-entry[data-reading=true]:not([data-inspect=true]) .wn-entry-main > :not([data-requirement],.wn-readout) { display: none }
  & .wn-index.wn-strip .wn-entry[data-inspect=true] .wn-readout { order: 2; min-width: 0; flex: 1 1 0 }
  & .wn-index.wn-strip .wn-entry[data-inspect=true] :is([data-secondary=true],[data-row-docs]) { display: none }
  & .wn-strip .wn-entry .wn-entry-main { pointer-events: auto }
  & .wn-legend .wn-stage-key i { width: 21px; height: 10px; border-radius: 3px; border: 0; background: var(--past) }
  & .wn-legend .wn-stage-key i.finished { height: 13px; display: inline-grid; place-items: center; color: var(--text) }
  & .wn-legend .wn-stage-key i.working { background: var(--active) }
  & .wn-legend .wn-stage-key i.upcoming { background: var(--accent-bg); border: 1px solid var(--accent-line) }
  & .wn-legend .wn-stage-key i.future { background: var(--later); border: 1px solid var(--future-line) }
  & .wn-index.wn-strip { display: block; position: absolute; inset: 0; width: 100%;
    background: transparent; border: none; pointer-events: none; z-index: 3; container-type: normal }
  & .wn-strip .wn-index-list { height: 100% }
  & .wn-index.wn-strip .wn-entry.wn-progress-entry { display: flex; align-items: center; padding: 0; border: none;
    background: transparent; overflow: visible; box-shadow: none; color: var(--text) }
  & .wn-index.wn-strip .wn-entry .wn-entry-main { display: flex; align-items: center; flex-wrap: nowrap; width: max-content;
    flex: none; max-width: calc(100% - 14px); gap: 12px; height: 28px; transform: translateY(calc(-1 * var(--label)));
    white-space: nowrap; font-size: 13px; color: var(--muted) }
  & .wn-index.wn-strip .wn-entry-main button { pointer-events: auto; flex: none; white-space: nowrap; min-height: 24px;
    color: var(--muted); font-size: 13px; gap: 5px; font-weight: 500; padding: 0; max-width: none }
  & .wn-index.wn-strip .wn-entry-main [data-requirement] { color: var(--text); gap: 10px;
    width: clamp(212px,24cqw,340px); flex: 0 1 auto; min-width: 9em; max-width: min(32vw, 420px) }
  & .wn-index.wn-strip .wn-entry-main [data-requirement] strong { font-weight: 650; font-size: 16px; text-wrap: nowrap }
  & .wn-index.wn-strip .wn-entry-main [data-requirement] small { color: var(--muted); font-weight: 450; font-size: 12px }
  & .wn-index.wn-strip .wn-entry-main [data-current] { color: var(--accent); font-weight: 550 }
  & .wn-index.wn-strip .wn-entry-main [data-current] b { font-weight: 550; font-size: 12px; padding: 1px 5px; border-radius: 5px; color: var(--accent); background: var(--accent-bg) }
  & .wn-index.wn-strip .wn-entry-main .wn-entry-stage { gap: 12px; flex-wrap: nowrap; flex: none }
  & .wn-index.wn-strip .wn-entry-main [data-requirement] strong { overflow: hidden; text-overflow: ellipsis }
  & .wn-index.wn-strip .wn-entry-main .wn-stage-risk { color: var(--warning) }
  & .wn-assignment { display: flex; align-items: center; min-width: 0; gap: 5px; white-space: nowrap }
  & .wn-assignment button[data-mine-task] { min-width: 0; white-space: nowrap }
  & .wn-index.wn-strip .wn-assignment button[data-mine-task] { flex-shrink: 1; gap: 8px }
  & .wn-assignment i { border-radius: 4px; color: var(--accent); background: var(--accent-bg); font-weight: 600;
    font-size: 12px; padding: 2px 4px; font-style: normal }
  & .wn-assignment b { overflow: hidden; text-overflow: ellipsis; font-weight: 600; font-size: 15px; color: var(--text) }
  & .wn-assignment [data-mine-tone=active] span { color: var(--accent) }
  & .wn-assignment [data-mine-tone=overdue] time, & .wn-assignment [data-mine-tone=blocked] span { color: var(--danger) }
  & .wn-assignment button + button { color: var(--accent); padding: 0 4px; font-weight: 600 }
  & .wn-strip .wn-assignment { padding-inline-end: 14px; border-inline-end: 1px solid var(--line); flex-shrink: .25 }
  & .wn-inline .wn-assignment { justify-self: start; max-width: 100% }
  & .wn-inline .wn-assignment b { font-size: 14px }
  & .wn-inline .wn-assignment button { font-size: 13px; gap: 5px }
  & .wn-inline .wn-assignment time { font-variant-numeric: tabular-nums }
  & .wn-index.wn-strip .wn-entry-main [data-change]:is(:hover,:focus-visible) { color: var(--accent) }
  & .wn-index.wn-strip .wn-entry-main [data-due][data-attention] { color: var(--warning); padding-inline: 6px }
  & .wn-index.wn-strip .wn-entry-main [data-attention=overdue] { color: var(--danger) }
  & .wn-index.wn-strip .wn-entry-main button:hover { color: var(--accent); background: var(--accent-bg) }
  & .wn-index.wn-strip .wn-entry-main [data-row-news] { color: var(--accent) }
  @media (hover:hover) and (pointer:fine) {
    & .wn-index.wn-strip .wn-entry[data-condensed=true]:not([data-hot=true],:focus-within) .wn-shortcut[data-fixed=false],
    & .wn-index.wn-strip .wn-entry:not([data-condensed=true],[data-hot=true],:focus-within) .wn-entry-main
      :is(.wn-shortcut[data-secondary=true], [data-row-docs]) { opacity: 0; pointer-events: none }
  }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-entry-main { transform: none; border-radius: 6px;
    max-width: 100%; background: var(--paper); padding: 0 5px; gap: 7px; height: auto }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] [data-requirement] { width: auto; min-width: 0 }
  & .wn-index.wn-strip .wn-entry[data-above=true] .wn-entry-main { position: absolute; top: -3px; height: var(--dense-label); background: transparent; clip-path: inset(0) }
  & .wn-index.wn-strip .wn-entry[data-above=true] .wn-entry-main button { height: 100%; min-height: 0; outline-offset: -2px }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-entry-main button { min-height: var(--dense-label) }
  & .wn-index.wn-strip .wn-entry-main .wn-compact-assignment, & .wn-inline button.wn-compact-assignment {
    font-size: min(12px,var(--dense-label,12px)); color: var(--accent); font-weight: 600; background: var(--accent-bg);
    border-radius: 4px; padding-inline: 4px; line-height: 1 }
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
