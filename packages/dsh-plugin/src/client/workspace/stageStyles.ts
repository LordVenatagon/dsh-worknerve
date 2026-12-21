export const stageStyles = `
.wn {
  & button.wn-interval, & .wn-stage-group, & .wn-return-range {
    position: absolute; transform: translateY(-50%); color: var(--route);
    touch-action: none; cursor: pointer; z-index: 1;
  }
  & button.wn-interval { height: 24px; padding: 0; background: transparent }
  & .wn-interval > span, & .wn-legend .sample-span {
    background: color-mix(in srgb,var(--route,var(--accent)) 18%,transparent);
    border-radius: 4px; border: 0; box-shadow: inset 0 -2px currentColor; overflow: hidden;
  }
  & .wn-interval[data-planned=true] > span, & .wn-legend .sample-span.plan {
    background: repeating-linear-gradient(-52deg, transparent 0 5px, color-mix(in srgb,currentColor 9%,transparent) 5px 7px),
      color-mix(in srgb, currentColor 9%,transparent); box-shadow: none; border-bottom: 2px dashed currentColor;
  }
  & .wn-interval > span { position: absolute; height: 20px; line-height: 18px }
  & .wn-interval[data-precision=minute] > span { background: var(--route); color: var(--paper); box-shadow: none }
  & .wn-label.wn-short-interval { background: var(--soft); color: var(--route); font-size: 12px;
    border: 1px solid color-mix(in srgb,var(--route) 33%,transparent); height: 22px; border-radius: 5px; font-weight: 650 }
  & .wn-interval[data-left=true] > span { border-start-start-radius: 0; border-end-start-radius: 0 }
  & .wn-interval[data-right=true] > span { border-start-end-radius: 0; border-end-end-radius: 0 }
  & .wn-interval[data-small=true] > span { height: 6px }
  & .wn-interval > span b { text-shadow: 0 0 3px var(--paper), 0 0 3px var(--paper); position: absolute; text-align: center; white-space: nowrap; font-size: 12px; font-weight: 650 }
  & .wn-interval[data-precision=minute] > span b { text-shadow: none }
  & .wn-interval:hover > span, & .wn-interval:focus-visible > span { outline: 1.5px solid currentColor }
  & .wn-stage-group {
    transform: translate(-50%, -50%); z-index: 3; background: var(--paper); height: 22px; min-width: 27px;
    border-radius: 6px; font-weight: 700; font-size: 12px; gap: 2px; padding: 0 5px;
    border: 1.5px solid currentColor; box-shadow: 2px -2px 0 var(--paper), 3px -3px 0 currentColor;
  }
  & .wn-stage-group[data-small=true] { height: 17px; min-width: 19px; font-size: 11px; padding: 0 3px }
  & .wn-stage-group[data-risk=true] { color: var(--danger); background: var(--red-bg) }
  & .wn-return-range { font-size: 12px; height: 28px; padding: 0 9px; background: var(--wash); color: var(--muted) }
  & .wn-stage-choices p { font-weight: 600; margin: 5px 8px 10px }
  & .wn-stage-choices small { color: var(--muted); display: block; margin-top: 4px }
  & .wn-stage-choices strong { color: var(--danger); font-size: 12px; white-space: nowrap }
  & .wn-legend .sample-span { width: 22px; height: 11px; color: var(--accent) }
  & .wn-legend .sample-tick { width: 3px; height: 13px; border: 0; border-radius: 1px; background: var(--muted) }
  & .wn-inline-pin { z-index: 2 }
}
`;
