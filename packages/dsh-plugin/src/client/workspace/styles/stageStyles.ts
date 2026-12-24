export const stageStyles = `
.wn {
  & .wn-pinch-return { position: absolute; left: 50%; transform: translateX(-50%); top: 15px;
    display: none; align-items: center; gap: 7px; border: 1px solid var(--line); background: var(--paper);
    box-shadow: var(--shadow); padding: 8px 14px; border-radius: 9px; z-index: 10; pointer-events: none; white-space: nowrap }
  &[data-map-return] .wn-pinch-return { display: flex }
  &[data-map-return=ready] .wn-pinch-return { background: var(--accent); color: var(--paper) }
  &[data-map-return=ready] .wn-pinch-return span, &[data-map-return=pull] .wn-pinch-return b { display: none }
  & button.wn-interval, & .wn-stage-group, & .wn-return-range {
    position: absolute; transform: translateY(-50%); color: var(--route);
    touch-action: none; cursor: pointer; z-index: 1;
  }
  & .wn-interval[data-trace-muted=true], & .wn-stage-mark[data-trace-muted=true] { opacity: .22 }
  /* Keep the next button's pixel rounding out of a neighboring one-day span. */
  & button.wn-interval { padding: 0; background: transparent; clip-path: inset(-3px 0 -6px 0) }
  & .wn-interval > span {
    position: absolute; line-height: 1.2; pointer-events: none;
    overflow: hidden; border: 0; border-radius: 7px;
    color: var(--body); background: var(--past);
    box-shadow: inset 0 0 0 1px var(--past-line, color-mix(in srgb, var(--text) 8%, transparent));
    transition: box-shadow 120ms ease, filter 120ms ease;
  }
  & .wn-interval:not([data-state=done]) > span {
    color: var(--body); background-color: var(--later);
    box-shadow: inset 0 0 0 1px var(--future-line);
  }
  & .wn-interval[data-state=next] > span {
    color: var(--accent); background-color: var(--accent-bg);
    box-shadow: inset 0 0 0 1px var(--accent-line);
  }
  & .wn-interval[data-state=current] > span, & .wn-interval[data-ribbon=focus] > span {
    color: #ffffff; background-color: var(--active);
    box-shadow: 0 1px 3px var(--active-shadow, rgba(12,122,107,.22)), inset 0 1px 0 rgba(255,255,255,.18);
  }
  & .wn-interval[data-source=tasks] > span {
    background-image: repeating-linear-gradient(-52deg,transparent 0 4px,color-mix(in srgb,currentColor 12%,transparent) 4px 6px) }
  & .wn-interval[data-small=true] > span { border-radius: 3px }
  & .wn-interval[data-left=true] > span { border-start-start-radius: 0; border-end-start-radius: 0 }
  & .wn-interval[data-right=true] > span { border-start-end-radius: 0; border-end-end-radius: 0 }
  & .wn-interval > span b { position: absolute; inset: 0 7px; display: flex; gap: 7px;
    align-items: center; justify-content: center; white-space: nowrap; font-size: 13px; overflow: hidden }
  & .wn-interval > span b svg { flex: none; margin-right: -3px; opacity: .78 }
  & .wn-interval > span strong { overflow: hidden; text-overflow: ellipsis; font-weight: 600; letter-spacing: -.01em }
  & .wn-interval > span small { color: inherit; font-size: 11.5px; font-weight: 500; flex-shrink: 0; opacity: .82; font-variant-numeric: tabular-nums }
  /* Keep the actual date anchor in the shared calendar coordinate. The
     range remains its one interactive owner, even for a one-day phase. */
  & .wn-interval [data-band-tick] { position: absolute; pointer-events: none; inset-block: 0; width: 6px; transform: translateX(-50%) }
  /* Open starts and dated milestones occupy the top and bottom margins,
     respectively. No calendar coordinate competes with the text line. */
  & .wn-interval [data-band-tick]::after { content: ''; position: absolute; left: 2px; bottom: 0; width: 2px;
    height: clamp(3px,50% - 7px,6px); border-radius: 1px; background: currentColor }
  & .wn-interval [data-band-tick][data-planned=true]::after { background: none; left: 1px; width: 4px;
    border-radius: 1px; box-sizing: border-box; border-inline: 1px solid }
  & .wn-interval:not([data-ribbon=focus]):not(:hover,:focus) [data-repeated=true]::after,
  & .wn-interval[data-small=true] [data-repeated=true]::after { display: none }
  & .wn-interval [data-stage-open] { position: absolute; pointer-events: none; top: 0;
    height: clamp(4px, 50% - 7px, 7px); width: 2.5px; border-radius: 0 0 2px 2px; background: currentColor; opacity: .82 }
  & .wn-interval [data-stage-open][data-source=plan] {
    background: repeating-linear-gradient(to bottom, currentColor 0 2.5px, transparent 2.5px 4.5px);
  }
  & .wn-interval:hover > span, & .wn-interval:focus-visible > span {
    box-shadow: inset 0 0 0 1.5px var(--accent), 0 2px 6px rgba(15,23,42,.08);
  }
  & .wn-interval:is([data-state=current],[data-ribbon=focus]):is(:hover,:focus-visible) > span {
    box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.55), 0 2px 8px rgba(12,122,107,.28);
    filter: brightness(1.04);
  }
  & .wn-legend :is(i.wn-date-actual, i.wn-date-plan) {
    position: relative; width: 8px; height: 8px; border-radius: 2px; border: 1.6px solid currentColor;
    transform: rotate(45deg); flex: none; margin-inline: 2px;
  }
  & .wn-legend i.wn-date-actual { background: currentColor }
  & .wn-legend i.wn-date-plan { background: color-mix(in srgb, currentColor 14%, var(--paper)) }
  & .wn-legend i.wn-date-plan::after {
    content: ''; position: absolute; inset: 0; margin: auto; width: 2.5px; height: 2.5px;
    border-radius: 50%; background: currentColor;
  }
  & .wn-legend i.wn-date-open {
    position: relative; width: 13px; height: 10px; flex: none; border-radius: 2px 3px 3px 2px;
    border-left: 3px solid currentColor;
    background: linear-gradient(90deg, color-mix(in srgb, currentColor 26%, transparent), color-mix(in srgb, currentColor 4%, transparent));
  }
  & .wn-stage-mark { position: absolute; width: 16px; height: 27px; transform: translate(-50%,-50%); color: var(--route); z-index: 2 }
  & .wn-stage-mark i {
    position: relative; height: 9px; width: 9px; background: currentColor;
    border-radius: 2px; border: 1.6px solid currentColor; transform: rotate(45deg);
    box-shadow: 0 0 0 2px var(--paper); transition: box-shadow 120ms;
  }
  & .wn-stage-mark[data-planned=true] i {
    background: color-mix(in srgb, currentColor 14%, var(--paper));
  }
  & .wn-stage-mark[data-planned=true] i::after {
    content: ''; position: absolute; inset: 0; margin: auto; width: 3px; height: 3px;
    border-radius: 50%; background: currentColor;
  }
  & .wn-stage-mark:is(:hover,:focus-visible) i {
    box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 18%, transparent);
  }
  & .wn-stage-mark.wn-offset-date { height: 18px }
  & .wn-offset-date[data-small=true] { height: 10px }
  & .wn-offset-date[data-small=true] i { height: 7px; width: 7px; border-radius: 1.5px }
  & .wn-stage-mark[data-stage-open] { height: 20px; width: 18px; color: var(--route); background: transparent }
  & .wn-stage-mark[data-stage-open] i {
    height: 12px; width: 13px; transform: none; border: 0; border-left: 3px solid currentColor;
    border-radius: 2px 3px 3px 2px; box-shadow: 0 0 0 1.5px var(--paper);
    background: linear-gradient(90deg, color-mix(in srgb, currentColor 28%, var(--paper)), color-mix(in srgb, currentColor 4%, transparent));
  }
  & .wn-stage-mark[data-stage-open][data-source=plan] i {
    border-left-width: 2.5px; border-left-style: dashed;
  }
  & .wn-stage-mark[data-stage-open]:is(:hover,:focus-visible) i {
    box-shadow: 0 0 0 2px var(--paper), 0 0 0 4px color-mix(in srgb, currentColor 18%, transparent);
  }
  & .wn-compare-span { position: absolute; height: 22px; color: var(--route); font-size: 12px }
  & .wn-compare-span:before { content: ''; position: absolute; inset: 50% 0 auto; border-top: 2px solid }
  & .wn-compare-span[data-planned=true]:before { border-top-style: dashed }
  & .wn-compare-span[data-source=tasks] { color: var(--blue) }
  & .wn-compare-span span { position: relative; padding: 1px 7px; background: var(--paper);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-compare-span:hover span { text-decoration: underline }
  & .wn-parent-axis:has(.wn-compare-span) { min-height: 127px }
  & .wn-parent-axis:has(.wn-compare-span[data-source=plan]):has(.wn-compare-span[data-source=tasks]) { min-height: 149px }
  & .wn-stage-group {
    transform: translate(-50%, -50%); z-index: 4; background: var(--paper); height: 22px; min-width: 27px;
    border-radius: 7px; font-weight: 700; font-size: 12px; gap: 2px; padding: 0 5px;
    border: 1px solid var(--line); color: var(--body); box-shadow: 0 1px 3px #14203814;
  }
  & .wn-stage-group[data-small=true] { height: 17px; min-width: 19px; font-size: 11px; padding: 0 3px }
  & .wn-stage-group svg { color: var(--muted); flex: none }
  & .wn-return-range { font-size: 12px; height: 28px; padding: 0 9px; background: var(--wash); color: var(--muted) }
  & .wn-stage-choices p { font-weight: 600; margin: 5px 8px 10px }
  & .wn-stage-choices button > b:first-child { width: 22px; flex: none; text-align: center; margin-left: 0 }
  & .wn-stage-choices button > span { overflow-wrap: anywhere; text-align: left }
  & .wn-stage-choices [aria-current=step] { background: var(--accent-bg); color: var(--accent) }
  & .wn-stage-choices small { color: var(--muted); display: block; margin-top: 4px }
  & .wn-stage-choices strong { flex: none; color: var(--danger); font-size: 12px; white-space: nowrap }
  & .wn-inline-pin { z-index: 2 }
}
`;
