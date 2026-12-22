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
  & .wn-interval > span, & .wn-legend .sample-span {
    background: color-mix(in srgb,var(--route,var(--accent)) 16%,var(--paper));
    border-radius: 5px; border: 0; box-shadow: inset 0 -2px currentColor, inset 0 0 0 1px var(--paper);
    overflow: hidden;
  }
  & .wn-interval > span { position: absolute; line-height: 1.15; pointer-events: none }
  & .wn-interval[data-planned=true] > span, & .wn-legend .sample-span.plan {
    background-color: color-mix(in srgb,currentColor 8%,var(--paper));
    box-shadow: inset 0 0 0 1px color-mix(in srgb,currentColor 23%,var(--paper));
  }
  & .wn-interval[data-state=next] > span { background-color: color-mix(in srgb,currentColor 14%,var(--paper)) }
  & .wn-interval[data-state=current] > span, & .wn-interval[data-ribbon=focus] > span {
    color: var(--paper); background-color: var(--route); box-shadow: none }
  & .wn-interval[data-planned=true] > span:after, & .wn-legend .sample-span.plan:after {
    content: ''; position: absolute; inset: auto 0 0; border-bottom: 2px dashed currentColor; opacity: .8 }
  & .wn-interval[data-source=tasks] > span, & .wn-legend .sample-span.tasks {
    background-image: repeating-linear-gradient(-52deg,transparent 0 4px,color-mix(in srgb,currentColor 18%,transparent) 4px 6px) }
  & .wn-interval[data-small=true] > span { border-radius: 2px; box-shadow: none }
  & .wn-interval[data-small=true]:not([data-state=current]) > span {
    background-color: color-mix(in srgb,var(--route) 42%,var(--paper)) }
  & .wn-interval[data-small=true] > span:after { border-width: 1px }
  & .wn-label.wn-short-interval { background: var(--soft); color: var(--route); font-size: 12px;
    border: 1px solid color-mix(in srgb,var(--route) 33%,transparent); height: 22px; border-radius: 5px; font-weight: 650 }
  & .wn-interval[data-left=true] > span { border-start-start-radius: 0; border-end-start-radius: 0 }
  & .wn-interval[data-right=true] > span { border-start-end-radius: 0; border-end-end-radius: 0 }
  & .wn-interval > span b { position: absolute; inset: 0 5px; display: flex; gap: 9px;
    align-items: center; justify-content: center; white-space: nowrap; font-size: 14px; overflow: hidden }
  & .wn-interval > span strong { overflow: hidden; text-overflow: ellipsis; font-weight: 650 }
  & .wn-interval > span small { color: inherit; font-size: 12px; font-weight: 500; flex-shrink: 0 }
  & .wn-interval [data-band-tick] { position: absolute; pointer-events: auto; top: 50%; transform: translate(-50%,-50%);
    height: 100%; width: 2px; background: linear-gradient(currentColor 0 23%,transparent 23% 80%,currentColor 80%) }
  & .wn-interval:hover > span, & .wn-interval:focus-visible > span { outline: 1.5px solid var(--route); outline-offset: 1px }
  & .wn-stage-mark { position: absolute; width: 15px; height: 27px; transform: translate(-50%,-50%); color: var(--route); z-index: 2 }
  & .wn-stage-mark i { height: 20px; width: 2px; background: currentColor; border-radius: 1px }
  & .wn-stage-mark.wn-offset-date { height: 18px }
  & .wn-offset-date i { height: 13px }
  & .wn-offset-date[data-small=true] { height: 10px }
  & .wn-offset-date[data-small=true] i { height: 7px }
  & .wn-stage-mark[data-stage-open] { height: 20px; width: 11px; box-shadow: 0 0 0 1px var(--paper);
    color: var(--route); background: var(--paper); border-radius: 2px }
  & .wn-stage-mark[data-stage-open] i { height: 16px; width: 6px; background: transparent; border: 2px solid; border-right: none }
  & .wn-stage-mark[data-overlay=true] {
    color: var(--route); background: transparent; box-shadow: none; transform: translate(-50%,-4px) }
  & .wn-stage-mark[data-overlay=true] i { height: 9px; width: 7px; border: 0; border-left: 2px solid;
    border-bottom: 2px solid; transform: translate(2px,6px); filter: drop-shadow(0 0 1px var(--paper)) }
  & .wn-parent-axis .wn-stage-mark[data-overlay=true] {
    height: 16px; background: var(--paper); transform: translate(-50%,5px) }
  & .wn-parent-axis .wn-stage-mark[data-overlay=true] i {
    height: 12px; width: 6px; transform: translateX(2px); border-top: 2px solid; filter: none }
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
    border: 1.5px solid currentColor; box-shadow: 2px -2px 0 var(--paper), 3px -3px 0 currentColor;
  }
  & .wn-stage-group[data-small=true] { height: 17px; min-width: 19px; font-size: 11px; padding: 0 3px }
  & .wn-stage-group[data-risk=true] { color: var(--danger); background: var(--red-bg) }
  & .wn-return-range { font-size: 12px; height: 28px; padding: 0 9px; background: var(--wash); color: var(--muted) }
  & .wn-stage-choices p { font-weight: 600; margin: 5px 8px 10px }
  & .wn-stage-choices button > b:first-child { width: 22px; flex: none; text-align: center; margin-left: 0 }
  & .wn-stage-choices button > span { overflow-wrap: anywhere; text-align: left }
  & .wn-stage-choices [aria-current=step] { background: var(--accent-bg); color: var(--accent) }
  & .wn-stage-choices small { color: var(--muted); display: block; margin-top: 4px }
  & .wn-stage-choices strong { flex: none; color: var(--danger); font-size: 12px; white-space: nowrap }
  & .wn-legend .sample-span { position: relative; width: 22px; height: 11px; color: var(--accent) }
  & .wn-legend .sample-tick { width: 3px; height: 13px; border: 0; border-radius: 1px; background: var(--muted) }
  & .wn-inline-pin { z-index: 2 }
}
`;
