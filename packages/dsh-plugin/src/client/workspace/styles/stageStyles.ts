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
  /* Keep the next button's pixel rounding out of a neighboring one-day span. */
  & button.wn-interval { padding: 0; background: transparent; clip-path: inset(-3px 0) }
  & .wn-interval > span {
    overflow: hidden; border: 0; border-radius: 7px;
    color: var(--text); background: var(--past);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 6%, transparent);
  }
  & .wn-interval > span { position: absolute; line-height: 1.2; pointer-events: none }
  & .wn-interval:not([data-state=done]) > span {
    color: var(--muted); background-color: var(--later);
    box-shadow: inset 0 0 0 1px var(--future-line);
  }
  & .wn-interval[data-state=next] > span { color: var(--accent); background-color: var(--accent-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb,var(--accent) 16%,transparent) }
  & .wn-interval[data-state=current] > span, & .wn-interval[data-ribbon=focus] > span {
    color: var(--paper); background-color: var(--active); box-shadow: inset 0 1px 0 #ffffff18 }
  & .wn-interval[data-source=tasks] > span {
    background-image: repeating-linear-gradient(-52deg,transparent 0 4px,color-mix(in srgb,currentColor 12%,transparent) 4px 6px) }
  & .wn-interval[data-small=true] > span { border-radius: 3px }
  & .wn-interval[data-left=true] > span { border-start-start-radius: 0; border-end-start-radius: 0 }
  & .wn-interval[data-right=true] > span { border-start-end-radius: 0; border-end-end-radius: 0 }
  & .wn-interval > span b { position: absolute; inset: 0 6px; display: flex; gap: 9px;
    align-items: center; justify-content: center; white-space: nowrap; font-size: 14px; overflow: hidden }
  & .wn-interval > span b svg { flex: none; margin-right: -4px }
  & .wn-interval > span strong { overflow: hidden; text-overflow: ellipsis; font-weight: 550 }
  & .wn-interval > span small { color: inherit; font-size: 12px; font-weight: 500; flex-shrink: 0; opacity: .88 }
  /* Keep the actual date anchor in the shared calendar coordinate. The
     range remains its one interactive owner, even for a one-day phase. */
  & .wn-interval [data-band-tick] { position: absolute; pointer-events: none; inset-block: 0; width: 6px; transform: translateX(-50%) }
  /* Open starts and dated milestones occupy the top and bottom margins,
     respectively. No calendar coordinate competes with the text line. */
  & .wn-interval [data-band-tick]::after { content: ''; position: absolute; left: 2px; bottom: 0; width: 2px;
    height: clamp(2px,50% - 8px,6px); background: currentColor }
  & .wn-interval [data-band-tick][data-planned=true]::after { background: none; left: 1px; width: 4px;
    box-sizing: border-box; border-inline: 1px solid }
  & .wn-interval:not([data-ribbon=focus]):not(:hover,:focus) [data-repeated=true]::after,
  & .wn-interval[data-small=true] [data-repeated=true]::after { display: none }
  & .wn-interval [data-stage-open] { position: absolute; pointer-events: none; top: 0;
    width: 6px; height: clamp(2px,50% - 8px,6px); border-left: 2px solid; border-top: 2px solid }
  & .wn-interval [data-stage-open][data-source=plan] { border-left-style: dashed; border-top-style: dashed }
  & .wn-interval:hover > span, & .wn-interval:focus-visible > span { box-shadow: inset 0 0 0 2px var(--accent); filter: brightness(.96) }
  & .wn-legend :is(i.wn-date-actual, i.wn-date-plan) { width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid }
  & .wn-legend i.wn-date-actual { background: currentColor }
  & .wn-legend i.wn-date-open { width: 6px; height: 13px; border: 2px solid; border-right: none }
  & .wn-legend :is(.wn-date-actual,.wn-date-plan,.wn-date-open) { position: relative; margin-left: 9px }
  & .wn-legend :is(.wn-date-actual,.wn-date-plan,.wn-date-open)::before {
    content: ''; position: absolute; right: 100%; margin-right: 5px; top: 50%; transform: translateY(-50%); height: 8px }
  & .wn-legend .wn-date-actual::before { width: 2px; background: currentColor }
  & .wn-legend .wn-date-plan::before { width: 2px; border-inline: 1px solid }
  & .wn-legend .wn-date-open::before { width: 5px; height: 5px; border-left: 2px solid; border-top: 2px solid }
  & .wn-stage-mark { position: absolute; width: 15px; height: 27px; transform: translate(-50%,-50%); color: var(--route); z-index: 2 }
  & .wn-stage-mark i { height: 9px; width: 9px; background: currentColor; border-radius: 50%; border: 2px solid }
  & .wn-stage-mark[data-planned=true] i { background: var(--paper) }
  & .wn-stage-mark.wn-offset-date { height: 18px }
  & .wn-offset-date[data-small=true] { height: 10px }
  & .wn-offset-date[data-small=true] i { height: 7px; width: 7px }
  & .wn-stage-mark[data-stage-open] { height: 20px; width: 11px; box-shadow: 0 0 0 1px var(--paper);
    color: var(--route); background: var(--paper); border-radius: 2px }
  & .wn-stage-mark[data-stage-open] i { height: 16px; width: 6px; border-radius: 0; background: transparent; border: 2px solid; border-right: none }
  & .wn-stage-mark[data-source=plan] i { border-style: dashed }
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
    border-radius: 6px; font-weight: 700; font-size: 12px; gap: 2px; padding: 0 5px;
    border: 1px solid var(--line); color: var(--body); box-shadow: 0 1px 2px #1420380c;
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
