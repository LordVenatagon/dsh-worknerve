export const layerStyles = `
.wn {
  & .wn-map-display button.wn-layer-switch, & .wn-compact-summary .wn-layer-switch { color: var(--text); background: var(--paper);
    box-shadow: 0 1px 3px #17212c14; flex: none; border-radius: 6px; gap: 6px }
  & .wn-compact-summary .wn-layer-switch { width: 30px; height: 30px; padding: 0 }
  & .wn-layer-switch b { font: inherit; color: var(--muted); max-width: 8em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
  & .wn-layer-switch[data-manual=true], & .wn-layer-switch[data-manual=true] b { color: var(--accent) }
  & .wn-layer-switch[data-manual=true] { box-shadow: inset 0 0 0 1px var(--accent-line) }
  & .wn-index.wn-strip .wn-entry-main .wn-layer-count, & .wn-inline .wn-layer-count { background: var(--accent-bg);
    color: var(--accent); padding-inline: 6px; border-radius: 6px; gap: 5px; font-weight: 550; flex: none; max-width: 156px }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-layer-count { padding: 0 4px; gap: 3px; height: var(--dense-label) }
  & .wn-layer-count span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  & .wn-layer-count b { font-size: 12px }
  & .wn-pop.pop-overlays { top: 100px; right: auto; left: 14px; max-height: calc(100% - 115px); width: min(328px,100% - 28px) }
  & .wn-shade:has(+ .pop-overlays) { background: transparent }
  & .wn-layer-menu button { min-height: 40px; margin-block: 3px; flex-wrap: nowrap }
  & .wn-layer-menu .wn-layer-presets {
    display: flex; flex-wrap: wrap; gap: 6px; padding: 4px 4px 10px; margin-bottom: 6px;
    border-bottom: 1px solid var(--line);
  }
  & .wn-layer-menu .wn-layer-presets button {
    width: auto; min-height: 28px; margin-block: 0; padding: 3px 9px; border-radius: 99px;
    font-size: 12px; font-weight: 500; background: var(--wash); color: var(--body);
  }
  & .wn-layer-menu .wn-layer-presets button[aria-pressed=true] {
    background: var(--accent-bg); color: var(--accent); font-weight: 600;
    box-shadow: inset 0 0 0 1px var(--accent-line);
  }
  & .wn-layer-menu .wn-layer-section {
    padding: 8px 6px 2px; font-size: 11px; font-weight: 600; letter-spacing: .02em;
    color: var(--muted);
  }
  & .wn-layer-menu span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-layer-menu p { color: var(--muted); font-size: 13px; line-height: 1.5; padding: 12px 7px 4px }
  & .wn-layer-menu i { flex: none; width: 17px; height: 17px; border-radius: 4px; border: 1px solid var(--muted); display: inline-flex }
  & .wn-layer-menu [aria-pressed=true] i { color: var(--paper); background: var(--active); border-color: transparent }
  & .wn-layer-menu .wn-layer-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; border-top: 1px solid var(--line); padding-top: 8px }
  & .wn-layer-menu .wn-layer-actions button { width: auto; padding-inline: 15px }
  & .wn-layer-menu .wn-layer-actions button:last-child { background: var(--active); color: var(--paper) }
  & .wn-stage-context { background: var(--paper); padding: 6px 12px }
  & .wn-stage-context button { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto 14px; align-items: center;
    gap: 10px; width: 100%; min-height: 54px; text-align: start; padding: 7px 10px; border-bottom: 1px solid var(--line); font-size: 14px }
  & .wn-stage-context button > b { text-align: center; color: var(--muted) }
  & .wn-stage-context button:hover { background: var(--wash) }
  & .wn-stage-context button[aria-current=step] { color: var(--accent); background: var(--accent-bg) }
  & .wn-stage-context small { display: block; color: var(--muted); margin-top: 3px; font-size: 13px }
  & .wn-layer-empty, & button.wn-stage-fact { display: flex; gap: 14px; align-items: center; flex-wrap: wrap;
    padding: 16px 22px; width: 100%; background: var(--paper); border-bottom: 1px solid var(--line); text-align: start }
  & .wn-layer-empty button, & .wn-stage-fact b { color: var(--accent) }
  & .wn-layer-empty button { display: flex; align-items: center; gap: 5px; min-height: 32px; padding: 5px 8px; background: var(--wash) }
  & .wn-layer-empty p { margin: 4px 0 0; color: var(--muted); font-size: 13px }
  & .wn-layer-empty [data-tone] { margin-right: 10px }
  & .wn-stage-fact time { margin-left: auto; font-size: 13px; color: var(--muted) }
  & .wn-layer-list { display: grid; grid-template-columns: minmax(0,1fr); padding: 0 12px 12px }
  & .wn-layer-list h3 { font-size: 14px; font-weight: 600; padding: 8px }
  & .wn-layer-list button { display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: 10px;
    text-align: start; padding: 12px 8px; border-bottom: 1px solid var(--line) }
  & .wn-layer-list button :is(span,small,b) { display: block; white-space: normal; overflow-wrap: anywhere }
  & .wn-layer-list b { font-size: 14px; font-weight: 570 }
  & .wn-layer-list :is(small,time) { font-size: 12px; color: var(--muted); line-height: 1.5 }
  & .wn-layer-list time { max-width: 92px; white-space: normal }
  & .wn-label.wn-layer-chip { color: var(--body); height: 24px; padding: 0 6px; border-radius: 6px;
    background: color-mix(in srgb,var(--wash) 85%,transparent); font-size: 12px; font-weight: 500 }
  & .wn-layer-chip > span { display: flex; align-items: center; min-width: 0; gap: 5px }
  & .wn-layer-chip span span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
  & .wn-layer-chip :is(svg,b) { flex: none; color: var(--muted) }
  & .wn-label.wn-layer-chip[data-layer-tone=agent] { color: var(--purple); background: color-mix(in srgb,var(--purple) 9%,var(--paper));
    box-shadow: inset 0 0 0 1px color-mix(in srgb,var(--purple) 22%,transparent) }
  & .wn-layer-chip[data-layer-tone=agent] :is(svg,b) { color: var(--purple) }
  & .wn-label.wn-layer-chip[data-layer-tone=personal] { color: var(--accent); background: color-mix(in srgb,var(--accent) 9%,var(--paper));
    box-shadow: inset 0 0 0 1px color-mix(in srgb,var(--accent) 24%,transparent) }
  & .wn-layer-chip[data-layer-tone=personal] :is(svg,b) { color: var(--accent) }
  & .wn-label.wn-layer-chip[data-layer-tone=deliverable] { background: var(--paper); box-shadow: inset 0 0 0 1px var(--line) }
  & .wn-label.wn-layer-chip[data-layer-tone=change] { color: var(--blue); background: color-mix(in srgb,var(--blue) 8%,var(--paper)) }
  & .wn-layer-chip[data-layer-tone=change] svg { color: var(--blue) }
  & .wn-label.wn-layer-chip[data-risk=true] { color: var(--warning); background: color-mix(in srgb,var(--warning) 7%,var(--paper));
    box-shadow: inset 0 0 0 1px color-mix(in srgb,var(--warning) 24%,transparent) }
  & .wn-layer-chip[data-risk=true] svg { color: var(--warning) }
  & .wn-layer-chip i { position: absolute; left: var(--tick); height: 4px; width: 2px; top: -2px; border-radius: 1px; background: var(--muted) }
  & .wn-layer-chip:is(:hover,:focus-visible) { color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent) }
  /* Tone and risk tints out-rank the plain hover ring above, so restate it for them. */
  & .wn-label.wn-layer-chip:is([data-layer-tone],[data-risk=true]):is(:hover,:focus-visible) {
    color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent), 0 1px 4px color-mix(in srgb, var(--accent) 22%, transparent) }
  & .wn-label.wn-layer-chip { transition: background-color 115ms, box-shadow 115ms, color 115ms }
  & .wn-pop.pop-overlays { border-radius: 12px }
}
`;
