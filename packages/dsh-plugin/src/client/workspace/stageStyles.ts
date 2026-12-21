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
  & button.wn-interval { height: 26px; padding: 0; background: transparent }
  & .wn-interval > span, & .wn-legend .sample-span {
    background: color-mix(in srgb,var(--route,var(--accent)) 18%,transparent);
    border-radius: 4px; border: 0; box-shadow: inset 0 -2px currentColor; overflow: hidden;
  }
  & .wn-interval[data-planned=true] > span, & .wn-legend .sample-span.plan {
    background: repeating-linear-gradient(-52deg, transparent 0 5px, color-mix(in srgb,currentColor 9%,transparent) 5px 7px),
      color-mix(in srgb, currentColor 9%,transparent); box-shadow: none; border-bottom: 2px dashed currentColor;
  }
  & .wn-interval > span { position: absolute; height: 22px; line-height: 20px;
    background-color: color-mix(in srgb,var(--route) 15%,var(--paper)) }
  & .wn-interval[data-state=current]:not([data-small=true]) > span {
    height: 26px; color: var(--paper); background-color: var(--route); box-shadow: none }
  & .wn-interval[data-planned=true][data-state=current]:not([data-small=true]) > span {
    background-image: repeating-linear-gradient(-52deg,transparent 0 6px,color-mix(in srgb,var(--paper) 10%,transparent) 6px 8px);
    border-bottom: 2px dashed color-mix(in srgb,var(--paper) 75%,transparent) }
  & .wn-interval[data-precision=minute] > span { background: var(--route); color: var(--paper); box-shadow: none }
  & .wn-label.wn-short-interval { background: var(--soft); color: var(--route); font-size: 12px;
    border: 1px solid color-mix(in srgb,var(--route) 33%,transparent); height: 22px; border-radius: 5px; font-weight: 650 }
  & .wn-interval[data-left=true] > span { border-start-start-radius: 0; border-end-start-radius: 0 }
  & .wn-interval[data-right=true] > span { border-start-end-radius: 0; border-end-end-radius: 0 }
  & .wn-interval[data-small=true] > span { height: 6px }
  & .wn-interval > span b { position: absolute; top: 0; bottom: 0; display: flex; gap: 10px;
    align-items: center; justify-content: center; white-space: nowrap; font-size: 14px; overflow: hidden }
  & .wn-interval > span strong { overflow: hidden; text-overflow: ellipsis; font-weight: 650 }
  & .wn-interval > span small { color: inherit; font-size: 12px; font-weight: 500; flex-shrink: 0 }
  & .wn-interval [data-band-tick] { position: absolute; pointer-events: none; top: 50%; transform: translate(-50%,-50%);
    height: 60%; width: 3px; background: currentColor; border-radius: 2px }
  & .wn-interval:not([data-small=true]) [data-symbol=next] { width: 9px; height: 9px; border: 2px solid;
    transform: translate(-50%,-50%) rotate(45deg); background: transparent }
  & .wn-interval:not([data-small=true]) [data-symbol=done] { width: 10px; height: 6px;
    border-left: 2px solid; border-bottom: 2px solid; transform: translate(-50%,-70%) rotate(-45deg); background: transparent }
  & .wn-interval:hover > span, & .wn-interval:focus-visible > span { outline: 1.5px solid currentColor }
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
  & .wn-legend .sample-span { width: 22px; height: 11px; color: var(--accent) }
  & .wn-legend .sample-tick { width: 3px; height: 13px; border: 0; border-radius: 1px; background: var(--muted) }
  & .wn-inline-pin { z-index: 2 }
}
`;
