export const exploreStyles = `
.wn .exploring {
  overflow: hidden;
  & .wn-chart, & .wn-plane { overflow: visible; contain: none }
  & .wn-focus-rail { flex-shrink: 0 }
  & .wn-focus-rail .wn-index-title { padding-left: 12px }
}
.wn .wn-explore {
  position: absolute; inset: 0 0 0 calc(-1 * var(--gutter)); display: flex; flex-direction: column;
  color: var(--body); overflow: hidden; --cols: var(--gutter) minmax(0, 1fr);
  & [data-tone="pass"] { --tone: var(--accent) }
  & [data-tone="active"] { --tone: var(--blue) }
  & [data-tone="blocked"] { --tone: var(--warning) }
  & [data-tone="fail"] { --tone: var(--danger) }
  & [data-tone="waiting"] { --tone: var(--muted) }
  & .wn-parent, & .wn-work-row, & .wn-work-body { display: grid; grid-template-columns: var(--cols) }
  & .wn-parent { position: relative; border-bottom: 1px solid var(--line); z-index: 2; flex: none }
  & .wn-parent-name, & .wn-work-name, & .wn-work-aside { background: var(--paper);
    border-right: 1px solid var(--line); padding: 11px 21px; min-width: 0 }
  & .wn-parent-name, & .wn-work-name { display: flex; flex-direction: column; justify-content: center }
  & .wn-parent-name { gap: 1px; min-height: 96px; padding-block: 7px; cursor: default }
  & .wn-parent-name > div { display: flex; align-items: center; gap: 9px }
  & .wn-parent-name .wn-ctl { width: 25px; height: 25px; color: var(--muted) }
  & .wn-req-name { font-size: 14px; font-weight: 600; color: var(--text); text-align: left; overflow-wrap: anywhere }
  & .wn-parent-name small { white-space: nowrap }
  & .wn-phase-name { font-weight: 650; font-size: 17px; color: var(--route) }
  & .wn-phase-total { font-size: 12px; color: var(--muted); white-space: nowrap; gap: 2px }
  & .wn-relevant { align-self: flex-start; font-size: 12px; color: var(--accent); gap: 5px; min-height: 22px }
  & .wn-parent-name button:hover, & .wn-work-name button:hover, & .wn-asset:hover { color: var(--accent); text-decoration: underline }
  & .wn-parent-axis { position: relative; min-width: 0; overflow: hidden; background: color-mix(in srgb,var(--route) 3%,transparent) }
  & .wn-span { position: absolute; top: 47px; border-top: 2px dashed color-mix(in srgb,var(--route) 46%,transparent) }
  & .wn-span.solid { border-top: 2px solid var(--route) }
  & .wn-station { position: absolute; transform: translate(-50%,-50%); top: 48px; width: 30px; height: 30px }
  & .wn-station i { width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--route); background: var(--paper) }
  & .wn-station.done i { background: var(--route) }
  & .wn-station.next i { border-radius: 2px; transform: rotate(45deg) }
  & .wn-station.current i { box-shadow: 0 0 0 5px var(--soft) }
  & .wn-station.here { z-index: 1 }
  & .wn-station.here i { width: 16px; height: 16px; background: var(--route); box-shadow: inset 0 0 0 3px var(--paper), 0 0 0 5px var(--soft) }
  & .wn-milestone, & .wn-parent-delivery { top: 10px; height: 26px; position: absolute; transform: translateX(-50%);
    font-size: 13px; font-weight: 600; color: var(--route); white-space: nowrap }
  & .wn-parent-delivery { color: var(--muted); font-size: 12px }
  & .wn-adjacent { position: absolute; bottom: 6px; height: 31px; padding: 0 8px; max-width: 46%; font-size: 13px;
    font-weight: 550; gap: 6px; border-radius: 6px; color: var(--body);
    background: linear-gradient(to right,color-mix(in srgb,var(--route) 22%,var(--paper)) var(--fill),transparent var(--fill)) }
  & .wn-adjacent.prior { left: 11px; background: linear-gradient(to left,color-mix(in srgb,var(--route) 22%,var(--paper)) var(--fill),transparent var(--fill)) }
  & .wn-adjacent.prior svg { transform: rotate(180deg) }
  & .wn-adjacent.after { right: 11px }
  & .wn-adjacent svg { color: var(--route) }
  & .wn-adjacent small { font-weight: 400 }
  & .wn-adjacent:hover, & .wn-adjacent:focus-visible { color: var(--route); background-color: var(--soft) }
  & .wn-work-scroll { position: relative; flex: 1; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none }
  & .wn-work-row { border-bottom: 1px solid var(--fine); min-height: var(--pitch) }
  & .wn-work-row:hover, & .wn-work-row:focus-within { background: color-mix(in srgb,var(--route) 3.5%,transparent) }
  & .wn-work-name { gap: 9px; text-align: left; position: relative }
  & .wn-work-row:hover .wn-work-name { background: color-mix(in srgb,var(--route) 4%,var(--paper)) }
  & .wn-work-name[data-live=true] { box-shadow: inset 3px 0 var(--accent) }
  & .wn-work-caption { width: 100%; text-align: left; justify-content: space-between; gap: 8px; min-height: 27px }
  & .wn-work-caption strong { color: var(--text); font-size: 15px; overflow-wrap: anywhere }
  & .wn-work-state { display: flex; gap: 5px; align-items: center; color: var(--tone); font-size: 13px; white-space: nowrap; font-weight: 600 }
  & .wn-work-state::before { content: ''; height: 7px; width: 7px; border-radius: 50%; background: currentColor }
  & .wn-owners { display: flex; align-items: center; gap: 8px; flex-wrap: wrap }
  & .wn-owners button { font-size: 12px; color: var(--muted); gap: 5px; min-height: 23px }
  & .wn-owners .wn-face { width: 21px; height: 21px }
  & .wn-owners .wn-more-info { color: var(--accent); margin-left: 8px }
  & .wn-owners .wn-self { color: var(--accent); padding: 0 4px; border-radius: 4px; background: var(--accent-bg) }
  & .wn-track { min-height: 94px; position: relative; overflow: hidden; color: var(--tone) }
  & .wn-track button { position: absolute; white-space: nowrap; font-size: 12px; font-weight: 500; gap: 4px }
  & .wn-duration, & .wn-start-pin, & .wn-end-pin, & .wn-plan-pin, & .wn-occurrence {
    top: 50%; height: 28px; width: 22px; transform: translate(-50%,-50%); border-radius: 0 }
  & .wn-duration { transform: translateY(-50%) }
  & .wn-duration i { display: block; height: 12px; width: 100%; border-radius: 4px;
    background: color-mix(in srgb, currentColor 12%, transparent); position: relative }
  & .wn-duration i:before { content: ''; position: absolute; inset: 5px 0 auto; border-top: 2px solid currentColor }
  & .wn-duration.planned i:before { border-top-style: dashed }
  & .wn-duration:hover i { background: color-mix(in srgb,currentColor 25%,transparent) }
  & .wn-start-pin::before, & .wn-end-pin i, & .wn-plan-pin:before, & .wn-occurrence i {
    content: ''; background: var(--paper); border-radius: 50%; width: 11px; height: 11px; border: 2px solid }
  & .wn-end-pin i { width: 15px; height: 15px; background: currentColor; box-shadow: inset 0 0 0 2px var(--paper) }
  & .wn-end-pin.planned i { background: var(--paper) }
  & .wn-plan-pin:before { border-radius: 2px; transform: rotate(45deg); color: var(--muted) }
  & .wn-occurrence { color: var(--tone); width: 18px }
  & .wn-occurrence i { border-radius: 3px; border-color: var(--paper); box-shadow: 0 0 0 1px var(--tone); background: var(--tone); transform: rotate(45deg) }
  & .wn-occurrence span { position: absolute; transform: translateX(-50%); bottom: 29px; line-height: 23px;
    text-overflow: ellipsis; overflow: hidden; border-radius: 5px; padding: 0 5px }
  & .wn-occurrence:hover span { background: var(--wash) }
  & .wn-start-pin small, & .wn-plan-pin small { position: absolute; top: 28px }
  & .wn-plan-pin small { top: -14px }
  & .wn-when, & .wn-track-doc { transform: translateX(-50%); top: calc(50% + 12px); line-height: 22px }
  & .wn-track-doc { color: var(--accent); font-weight: 600 }
  & .wn-track-doc:hover, & .wn-when:hover { text-decoration: underline }
  & .wn-solo-title { transform: translateX(-50%); bottom: calc(50% + 14px); color: var(--body) }
  & .wn-offscreen { top: 50%; transform: translate(-50%,-50%); background: var(--paper); padding: 4px 7px }
  & .wn-undated, & .wn-run-count { position: absolute; display: flex; align-items: center; gap: 4px; color: var(--muted);
    left: 18px; top: 50%; transform: translateY(-50%); font-size: 13px }
  & .wn-run-count:hover { color: var(--accent) }

  &.reading .wn-work-row { min-height: 113px }
  & .wn-work-body { min-height: calc(100% - 113px); background: var(--paper); cursor: auto; user-select: text }
  & .wn-work-links { display: flex; flex-direction: column; gap: 16px; margin-top: 12px }
  & .wn-work-link { text-align: left; justify-content: flex-start; gap: 10px; padding: 6px 0 }
  & .wn-work-link svg { color: var(--accent) }
  & .wn-work-link span, & .wn-asset span { display: flex; gap: 3px; flex-direction: column; min-width: 0; overflow-wrap: anywhere }
  & .wn-work-link:hover { color: var(--accent) }
  & .wn-work-link .wn-link-state { width: fit-content; padding: 0 5px; border-radius: 4px; line-height: 17px;
    font-size: 11px; font-weight: 600; color: var(--tone); background: color-mix(in srgb, var(--tone) 11%, var(--paper)) }
  & .wn-journal { padding: 18px clamp(60px,10%,136px) 22px 32px; max-width: 1060px }
  & .wn-journal-top, & .wn-assets h3 { display: flex; align-items: center; gap: 10px; height: 28px; font-size: 15px; color: var(--text) }
  & .wn-journal-top .wn-agent-hint { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 7px;
    border: 1px solid var(--line); border-radius: 10px; background: var(--wash); color: var(--muted);
    font-size: 11px; font-weight: 550; white-space: nowrap }
  & .wn-journal-top .wn-agent-hint:hover { color: var(--text); background: var(--paper) }
  & .wn-journal-top .wn-agent-hint svg { color: var(--accent) }
  & .wn-steps, & .wn-assets { display: flex; flex-direction: column; padding-top: 10px }
  & .wn-step { position: relative; display: grid; text-align: left;
    grid-template-columns: 54px 14px minmax(0,1fr) auto 18px; gap: 16px; min-height: 62px;
    padding: 7px 10px 7px 3px; border-radius: 7px }
  & .wn-step time { color: var(--body); display: flex; flex-direction: column; text-align: right }
  & .wn-step i { height: 11px; width: 11px; border-radius: 50%; box-shadow: 0 0 0 4px var(--paper);
    border: 2px solid var(--tone); background: var(--paper); z-index: 1 }
  & .wn-step[data-tone=fail] i, & .wn-step[data-tone=pass] i { background: var(--tone) }
  & .wn-step:not(:last-child):before { content: ''; position: absolute; top: 50%; left: 78px; height: 100%; width: 1px; background: var(--line) }
  & .wn-step-main { display: flex; gap: 2px 13px; flex-wrap: wrap; align-items: center; overflow-wrap: anywhere }
  & .wn-step-main b { font-size: 13px; color: var(--tone) }
  & .wn-step-main span { color: var(--text) }
  & .wn-step-main .wn-step-scope { flex-basis: 100%; align-self: flex-start; width: fit-content; padding: 1px 6px;
    border-radius: 4px; background: var(--wash); color: var(--muted); font-size: 11px; line-height: 17px }
  & .wn-test-scopes { display: flex; flex-direction: column; gap: 2px; align-items: flex-start; margin-top: 3px }
  & .wn-test-scopes small { padding: 1px 6px; border-radius: 4px; font-size: 11px; line-height: 17px; white-space: nowrap;
    color: var(--tone); background: color-mix(in srgb, var(--tone) 11%, var(--paper)) }
  & .wn-step:hover, & .wn-asset:hover { background: var(--wash) }
  & .wn-source, & .wn-step svg { color: var(--muted) }
  & .wn-asset { justify-content: flex-start; text-align: left; gap: 14px; min-height: 58px; padding: 9px 9px 9px 5px }
  & .wn-asset > svg:last-child { margin-left: auto }
  & .wn-asset > svg:first-child { color: var(--accent) }
  & .wn-no-activities { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; padding: 15px 0; color: var(--muted) }
  & .wn-readiness { display: grid; grid-template-columns: var(--cols); border-bottom: 1px solid var(--line);
    background: color-mix(in srgb, var(--warning) 4%, var(--paper)) }
  & .wn-readiness-main { grid-column: 2; padding: 12px 28px 13px 24px; display: flex; flex-direction: column;
    gap: 8px; min-width: 0 }
  & .wn-readiness.wn-coverage { background: color-mix(in srgb, var(--accent) 3%, var(--paper)) }
  & .wn-coverage-line { font-size: 12px; color: var(--body); line-height: 1.55 }
  & .wn-coverage-line b { color: var(--text); font-weight: 700 }
  & .wn-readiness-head { display: flex; align-items: baseline; gap: 4px 10px; flex-wrap: wrap }
  & .wn-readiness-head b { font-size: 13px; color: var(--text) }
  & .wn-readiness-head small { font-size: 11.5px; color: var(--muted) }
  & .wn-ready-counts { display: flex; flex-wrap: wrap; gap: 6px }
  & .wn-ready-counts > span { display: inline-flex; align-items: center; gap: 3px; padding: 1px 8px;
    border-radius: 10px; font-size: 11.5px; font-weight: 550; color: var(--tone);
    background: color-mix(in srgb, var(--tone) 11%, var(--paper)); cursor: default }
  & .wn-ready-counts b { font-weight: 700 }
  & .wn-ready-blockers { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px }
  & .wn-ready-blockers > small { font-size: 11.5px; color: var(--muted) }
  & .wn-ready-blocker { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--line)); background: var(--paper);
    color: var(--text); font-size: 12px; line-height: 19px; text-align: left }
  & .wn-ready-blocker b { color: var(--tone); font-weight: 600 }
  & .wn-ready-blocker:hover { background: var(--wash) }
  & .wn-ready-clear { font-size: 12px; font-weight: 550; color: var(--accent) }
  & .wn-ready-runbook { align-self: flex-start; display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px;
    border: 1px solid var(--line); border-radius: 6px; font-size: 12px; line-height: 19px; color: var(--accent);
    background: var(--paper) }
  & .wn-ready-runbook:hover { background: var(--wash) }
  &.narrow {
    --cols: minmax(0,1fr);
    & .wn-parent-name { padding: 2px 12px; min-height: 56px; display: grid; grid-template-columns: 1fr auto; column-gap: 6px }
    & .wn-parent-name > div:first-child { grid-column: 1 / -1 }
    & .wn-parent-name > div:nth-child(2) { padding-left: 5px }
    & .wn-parent-name .wn-phase-name { font-size: 14px }
    & .wn-parent-axis { height: 94px }
    & .wn-work-name { gap: 1px; padding: 6px 16px; background: transparent; border: 0 }
    & .wn-work-row { min-height: 136px }
    & .wn-work-row .wn-track { min-height: 86px; margin-top: -2px }
    & .wn-work-aside { padding: 4px 12px; border: none }
    & .wn-work-links { flex-direction: row; margin-top: 0; flex-wrap: wrap; gap: 0 12px }
    & .wn-work-caption { justify-content: flex-start; gap: 12px }
    & .wn-journal { padding: 6px 16px 22px }
    & .wn-step { gap: 10px; padding-inline: 0; grid-template-columns: 46px 11px minmax(0,1fr) 14px }
    & .wn-step:not(:last-child):before { left: 61px }
    & .wn-source { display: none }
    & .wn-owners .wn-more-info { margin-left: 6px }
    & .wn-readiness-main { padding: 10px 14px 11px }
    & .wn-ready-blockers > small { flex-basis: 100% }
  }
}
.wn .exploring .wn-plane:has(.wn-compare) .wn-work-scroll { padding-bottom: 230px }
.wn .exploring .wn-work-scroll { touch-action: pan-y }
@container (max-width: 710px) {
  .wn .exploring .wn-zoom { bottom: 6px; padding: 1px; flex-direction: row; gap: 0 }
  .wn .exploring .wn-zoom button:nth-child(3) { border-top: 0 }
  .wn .exploring .wn-work-scroll { padding-bottom: 78px }
}
`;
