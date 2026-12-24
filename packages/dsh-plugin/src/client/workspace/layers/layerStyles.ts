export const layerStyles = `
.wn {
  & .wn-map-display button.wn-layer-switch, & .wn-compact-summary .wn-layer-switch { color: var(--text); background: var(--paper);
    box-shadow: 0 1px 3px #17212c14; flex: none; border-radius: 6px; gap: 6px }
  & .wn-compact-summary .wn-layer-switch { width: 30px; height: 30px; padding: 0 }
  & .wn-layer-switch b { font: inherit; color: var(--muted); max-width: 13em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
  & .wn-layer-switch[data-lens] b { color: var(--body) }
  & .wn-layer-switch[data-manual=true], & .wn-layer-switch[data-manual=true] b { color: var(--accent) }
  & .wn-map-display button.wn-layer-switch[data-manual=true],
  & .wn-compact-summary .wn-layer-switch[data-manual=true] { background: var(--accent-bg);
    box-shadow: inset 0 0 0 1px var(--accent-line) }
  & .wn-index.wn-strip .wn-entry-main .wn-layer-count, & .wn-inline .wn-layer-count { background: var(--accent-bg);
    color: var(--accent); padding-inline: 6px; border-radius: 6px; gap: 5px; font-weight: 550; flex: none; max-width: 156px }
  & .wn-index.wn-strip .wn-entry[data-condensed=true] .wn-layer-count { padding: 0 4px; gap: 3px; height: var(--dense-label) }
  & .wn-layer-count span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  & .wn-layer-count b { font-size: 12px }
  & .wn-pop.pop-overlays { top: 92px; right: auto; left: 14px; max-height: calc(100% - 107px); width: min(444px,100% - 28px) }
  & .wn-shade:has(+ .pop-overlays) { background: transparent }
  & .wn-layer-menu button { min-height: 32px; margin-block: 2px; padding: 5px 9px; border-radius: var(--r-md, 8px); flex-wrap: nowrap }
  & .wn-layer-menu .wn-layer-grid {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; padding: 3px 2px 2px;
  }
  & .wn-layer-menu .wn-layer-grid button {
    width: 100%; min-height: 32px; margin-block: 0; padding: 5px 8px; gap: 6px; font-size: 12.5px;
    border: 1px solid var(--fine); background: var(--canvas); justify-content: flex-start;
  }
  & .wn-layer-menu .wn-layer-grid button:hover { border-color: var(--accent-line); background: var(--paper) }
  & .wn-layer-menu .wn-layer-grid button[aria-pressed=true] {
    border-color: var(--accent-line); background: var(--accent-bg); color: var(--accent); font-weight: 560;
  }
  & .wn-layer-menu .wn-layer-grid button[data-auto-active=true] {
    border-color: color-mix(in srgb, var(--accent) 26%, var(--fine));
    background: color-mix(in srgb, var(--accent) 5%, var(--canvas));
  }
  & .wn-layer-menu .wn-layer-grid button[data-auto-active=true] i {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
    background: color-mix(in srgb, var(--accent) 16%, var(--paper));
  }
  & .wn-layer-menu .wn-layer-grid button[data-auto-active=true] i::after {
    content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--accent);
  }
  & .wn-layer-menu .wn-layer-presets {
    display: flex; flex-wrap: wrap; gap: 5px; padding: 2px 4px 8px; margin-bottom: 4px;
    border-bottom: 1px solid var(--line);
  }
  & .wn-layer-menu .wn-layer-presets button {
    width: auto; min-height: 27px; margin-block: 0; padding: 2px 9px; border-radius: 99px;
    font-size: 12px; font-weight: 500; background: var(--wash); color: var(--body);
  }
  & .wn-layer-menu .wn-layer-presets button[aria-pressed=true] {
    background: var(--accent-bg); color: var(--accent); font-weight: 600;
    box-shadow: inset 0 0 0 1px var(--accent-line);
  }
  & .wn-layer-menu .wn-layer-section {
    padding: 6px 4px 2px; font-size: 11px; font-weight: 600; letter-spacing: .02em;
    color: var(--muted);
  }
  & .wn-layer-menu span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-layer-menu p { color: var(--muted); font-size: 12px; line-height: 1.45; padding: 4px 5px 2px }
  & .wn-layer-menu i { flex: none; width: 16px; height: 16px; border-radius: 5px; border: 1px solid var(--line); background: var(--canvas);
    box-shadow: inset 0 1px 2px color-mix(in srgb, var(--text) 8%, transparent); display: inline-flex; align-items: center; justify-content: center;
    transition: background-color 120ms, border-color 120ms, box-shadow 120ms }
  & .wn-layer-menu button:hover i { border-color: var(--accent-line) }
  & .wn-layer-menu [aria-pressed=true] i { color: #fff; background: var(--active, var(--accent)); border-color: transparent; box-shadow: none }
  & .wn-layer-menu .wn-lens-gravity { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; padding: 0 4px 2px;
    border-top: 1px solid var(--line) }
  & .wn-layer-menu .wn-lens-gravity .wn-layer-section { margin-top: 8px }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-modes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px;
    border-radius: 10px; background: var(--wash); border: 1px solid var(--fine) }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-modes button { min-height: 30px; margin: 0; padding: 0 6px; border-radius: 8px;
    font-size: 12.5px; font-weight: 550; color: var(--body); justify-content: center; background: transparent }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-modes button:hover { color: var(--text) }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-modes button[aria-pressed=true] { background: var(--paper); color: var(--accent);
    font-weight: 650; box-shadow: 0 1px 3px rgba(15,23,42,.12), inset 0 0 0 1px var(--accent-line) }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-desc { margin: 0; padding: 0 2px; font-size: 12px; line-height: 1.5; color: var(--muted) }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-factors { display: flex; flex-wrap: wrap; gap: 6px }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-factors button { width: auto; min-height: 28px; margin: 0; padding: 0 11px;
    border-radius: 99px; font-size: 12.5px; color: var(--body); background: var(--canvas); border: 1px solid var(--line) }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-factors button:hover { border-color: var(--accent-line); color: var(--text) }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-factors button[aria-pressed=true] { background: var(--accent-bg);
    border-color: var(--accent-line); color: var(--accent); font-weight: 650 }
  & .wn-layer-menu .wn-lens-gravity .wn-gravity-quiet { margin: 0; padding: 2px 2px 0; border: 0; font-size: 11.5px; line-height: 1.5; color: var(--subtle, var(--muted)) }
  &[data-theme=dark] .wn-layer-menu .wn-lens-gravity .wn-gravity-modes { background: var(--rail) }
  &[data-theme=dark] .wn-layer-menu .wn-lens-gravity .wn-gravity-modes button[aria-pressed=true] { background: var(--wash); box-shadow: inset 0 0 0 1px var(--accent-line) }
  &[data-theme=dark] .wn-layer-menu .wn-lens-gravity .wn-gravity-factors button { background: var(--rail) }
  & .wn-layer-menu .wn-layer-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; border-top: 1px solid var(--line); padding-top: 8px }
  & .wn-layer-menu .wn-layer-actions button { width: auto; padding-inline: 15px; border-radius: 8px }
  & .wn-layer-menu .wn-layer-actions button:last-child { height: 32px; min-height: 32px; border-radius: 8px; font-weight: 600; background: var(--active, var(--accent)); color: #fff }
  & .wn-layer-menu .wn-layer-actions button:last-child:hover { filter: brightness(1.08); color: #fff }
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
  & .wn-pop.pop-overlays { border-radius: 14px; padding: 4px 2px }
}
`;
