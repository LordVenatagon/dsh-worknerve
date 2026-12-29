export const exploreStyles = `
.wn[data-timeline="records"] .wn-content > .wn-index {
  position: absolute; left: 0; top: 0; bottom: 0; z-index: 6;
}
@container (min-width: 960px) {
  .wn[data-timeline="records"]:has(.wn-content > .wn-index) .wn-calendar .wn-period {
    margin-left: calc(clamp(288px, 22.3%, 382px) - 13px);
  }
  .wn[data-timeline="records"]:has(.wn-content > .wn-index) .wn-map-tools {
    left: calc(clamp(288px, 22.3%, 382px) + 19px);
    max-width: calc(100% - clamp(288px, 22.3%, 382px) - 38px);
  }
}
.wn .exploring {
  position: relative;
  overflow: hidden;
  & .wn-chart, & .wn-plane { overflow: visible; contain: none }
  & .wn-focus-rail {
    position: absolute; left: 0; top: 0; bottom: 0; z-index: 6;
    background: transparent; border-right: none; pointer-events: none;
    will-change: transform, opacity;
    animation: wn-rail-enter 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }
  & .wn-focus-rail .wn-index-title {
    padding-left: 12px; pointer-events: auto;
    border-right: 1px solid var(--line);
  }
}
@keyframes wn-rail-enter {
  from { opacity: 0; transform: translate3d(-18px, 0, 0) }
  to { opacity: 1; transform: translate3d(0, 0, 0) }
}
.wn .wn-explore {
  position: absolute; inset: 0; display: flex; flex-direction: column;
  color: var(--body); overflow: hidden; --cols: var(--gutter) minmax(0, 1fr);
  & [data-tone="pass"] { --tone: var(--accent) }
  & [data-tone="active"] { --tone: var(--blue) }
  & [data-tone="blocked"] { --tone: var(--warning) }
  & [data-tone="fail"] { --tone: var(--danger) }
  & [data-tone="waiting"] { --tone: var(--muted) }
  & .wn-parent, & .wn-work-row, & .wn-work-body { display: grid; grid-template-columns: var(--cols) }
  &:not(.narrow) .wn-parent-name, &:not(.narrow) .wn-work-name {
    grid-column: 1; grid-row: 1; z-index: 3; position: relative;
  }
  &:not(.narrow) .wn-parent-axis, &:not(.narrow) .wn-track {
    grid-column: 1 / -1; grid-row: 1;
  }
  & .wn-parent { position: relative; border-bottom: 1px solid var(--line); z-index: 2; flex: none }
  & .wn-parent-name, & .wn-work-name, & .wn-work-aside { background: var(--paper);
    border-right: 1px solid var(--line); padding: 11px 21px; min-width: 0 }
  & .wn-parent-name, & .wn-work-name { display: flex; flex-direction: column; justify-content: center }
  & .wn-parent-name { gap: 1px; min-height: 96px; padding-block: 7px; cursor: default }
  & .wn-parent-name > div { display: flex; align-items: center; gap: 9px }
  & .wn-parent-name .wn-ctl { width: 25px; height: 25px; color: var(--muted) }
  & .wn-req-name { font-size: 14px; font-weight: 600; color: var(--text); text-align: left; overflow-wrap: anywhere }
  & .wn-parent-name small { white-space: nowrap }
  & .wn-parent-name .wn-stage-extra { grid-column: 1 / -1; color: var(--muted);
    white-space: normal; font-size: 13px; line-height: 18px; padding: 2px 5px }
  & .wn-step-position { gap: 2px; font-size: 13px; font-weight: 650; min-height: 26px; padding: 0 6px;
    color: var(--route); background: color-mix(in srgb,var(--route) 12%,var(--paper)); white-space: nowrap }
  & .wn-phase-name { font-weight: 650; font-size: 17px; color: var(--route); overflow-wrap: anywhere }
  & .wn-phase-total { font-size: 12px; color: var(--muted); white-space: nowrap; gap: 2px }
  & .wn-relevant { align-self: flex-start; font-size: 12px; color: var(--accent); gap: 5px; min-height: 22px }
  & .wn-relevant[data-tone=blocked], & .wn-life-heading .wn-relevant[data-tone=blocked] { color: var(--warning) }
  & .wn-relevant[data-tone=fail], & .wn-life-heading .wn-relevant[data-tone=fail] { color: var(--danger) }
  & .wn-parent-name button:hover, & .wn-work-name button:hover, & .wn-asset:hover { color: var(--accent); text-decoration: underline }
  & .wn-parent-axis { position: relative; min-width: 0; overflow: hidden; background: color-mix(in srgb,var(--route) 3%,transparent) }
  & .wn-stage-time, & .wn-parent-delivery { top: 3px; height: 26px; position: absolute; transform: translateX(-50%);
    color: var(--route); font-size: 13px; font-weight: 600; white-space: nowrap; width: max-content }
  & .wn-stage-time span { text-overflow: ellipsis; overflow: hidden }
  & .wn-stage-time:hover { text-decoration: underline }
  & .wn-parent-delivery { color: var(--muted); font-size: 12px }
  & .wn-adjacent { position: absolute; bottom: 1px; height: 29px; width: max-content; white-space: nowrap; padding: 0 8px; max-width: 46%; font-size: 13px;
    font-weight: 550; gap: 6px; border-radius: 6px; color: var(--body); overflow: hidden }
  & .wn-adjacent.prior { left: 11px }
  /* An idle stage has no progress layer. Only a preview needs a fill. */
  & .wn-adjacent[data-filling]::before { content: ''; position: absolute; inset-block: 0; left: 0; width: var(--fill);
    background: color-mix(in srgb,var(--route) 22%,var(--paper)); z-index: -1; pointer-events: none }
  & .wn-adjacent.prior::before { left: auto; right: 0 }
  & .wn-adjacent.prior svg { transform: rotate(180deg) }
  & .wn-adjacent.after { right: auto }
  & .wn-adjacent svg { color: var(--route); flex: none }
  & .wn-adjacent span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  & .wn-adjacent small { font-weight: 400 }
  & .wn-adjacent:hover, & .wn-adjacent:focus-visible { color: var(--route); background-color: var(--soft) }
  & .wn-work-scroll { position: relative; flex: 1; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; padding-bottom: 68px }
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
  & .wn-track { --axis: min(50%, 100% - 2.5 * var(--hit)); min-height: 104px; position: relative; overflow: hidden; color: var(--tone) }
  & .wn-track button { position: absolute; white-space: nowrap; font-size: 12px; font-weight: 500; gap: 4px }
  & .wn-duration, & .wn-start-pin, & .wn-end-pin, & .wn-plan-pin, & .wn-occurrence {
    top: var(--axis); height: var(--hit); width: 22px; transform: translate(-50%,-50%); border-radius: 0 }
  & .wn-duration { transform: translateY(-50%) }
  & .wn-duration i { display: block; height: 21px; width: 100%; border-radius: 5px;
    background: color-mix(in srgb, currentColor 18%, var(--paper));
    box-shadow: inset 0 0 0 1px color-mix(in srgb,currentColor 28%,transparent) }
  & .wn-duration.planned i { background: color-mix(in srgb,currentColor 10%,var(--paper)) }
  & .wn-duration:hover i { background: color-mix(in srgb,currentColor 25%,transparent) }
  & .wn-start-pin::before {
    content: ''; height: 21px; width: 4px; border-radius: 3px; background: currentColor;
    box-shadow: 0 0 0 1.5px var(--paper); transition: transform .12s ease, box-shadow .12s ease;
  }
  & .wn-start-pin:is(:hover,:focus-visible)::before {
    box-shadow: 0 0 0 1.5px var(--paper), 0 0 0 4px color-mix(in srgb, currentColor 22%, transparent);
  }
  & .wn-end-pin i, & .wn-plan-pin i {
    position: relative; display: block; width: 11px; height: 11px; border-radius: 2.5px;
    border: 1.75px solid currentColor; background: currentColor; transform: rotate(45deg);
    box-shadow: 0 0 0 2px var(--paper); transition: transform .12s ease, box-shadow .12s ease;
  }
  & .wn-end-pin.planned i, & .wn-plan-pin i {
    background: color-mix(in srgb, currentColor 14%, var(--paper));
  }
  & .wn-end-pin.planned i::after, & .wn-plan-pin i::after {
    content: ''; position: absolute; inset: 0; margin: auto; width: 3px; height: 3px;
    border-radius: 50%; background: currentColor;
  }
  & .wn-plan-pin { color: var(--muted) }
  & .wn-end-pin:is(:hover,:focus-visible) i, & .wn-plan-pin:is(:hover,:focus-visible) i {
    transform: rotate(45deg) scale(1.12);
    box-shadow: 0 0 0 2px var(--paper), 0 0 0 4.5px color-mix(in srgb, currentColor 24%, transparent);
  }
  & .wn-occurrence { top: calc(var(--axis) + var(--drop)); color: var(--tone); width: var(--hit) }
  & .wn-record-group { border: 1px solid var(--muted); color: var(--text); background: var(--paper); border-radius: 50%; font-weight: 650 }
  & .wn-record-group:hover, & .wn-record-group:focus-visible { color: var(--paper); background: var(--accent) }
  & .wn-occurrence i { width: 10px; height: 10px; border: 2px solid; border-radius: 2px; border-color: var(--paper); box-shadow: 0 0 0 1px var(--tone); background: var(--tone); transform: rotate(45deg) }
  & .wn-occurrence span { position: absolute; transform: translateX(-50%); bottom: 29px; line-height: 23px;
    text-overflow: ellipsis; overflow: hidden; border-radius: 5px; padding: 0 5px }
  & .wn-occurrence:hover span { background: var(--wash) }
  & .wn-start-pin small { position: absolute; top: 26px; padding: 1px 6px; border-radius: 6px;
    background: color-mix(in srgb, var(--canvas) 90%, transparent); border: 1px solid var(--fine);
    color: var(--muted); font-size: 11px; font-weight: 550; line-height: 18px;
    font-variant-numeric: tabular-nums; pointer-events: none }
  & .wn-end-pin, & .wn-plan-pin { top: calc(var(--axis) + var(--drop)) }
  & .wn-end-pin::after, & .wn-plan-pin::after { position: absolute; content: ''; bottom: calc(50% + 6px);
    height: max(0px, var(--drop) - 6px); width: 1px; background: currentColor; opacity: .55; pointer-events: none }
  & .wn-when { transform: translateX(-50%); top: calc(var(--axis) + 12px); line-height: 22px }
  & .wn-offscreen { top: 50%; transform: translate(-50%,-50%); background: var(--paper); padding: 4px 7px }
  & .wn-undated { position: absolute; display: flex; align-items: center; gap: 4px; color: var(--muted);
    left: calc(var(--gutter, 0px) + 18px); top: 50%; transform: translateY(-50%); font-size: 13px }

  &.reading .wn-work-row { min-height: 113px }
  & .wn-work-body { min-height: calc(100% - 113px); background: var(--paper); cursor: auto; user-select: text }
  & .wn-work-links { display: flex; flex-direction: column; gap: 16px; margin-top: 12px }
  & .wn-work-link { text-align: left; justify-content: flex-start; gap: 10px; padding: 6px 0 }
  & .wn-work-link svg { color: var(--accent) }
  & .wn-work-link span { display: flex; gap: 3px; flex-direction: column; min-width: 0; overflow-wrap: anywhere }
  & .wn-work-link:hover { color: var(--accent) }
  & .wn-work-link .wn-link-state { width: fit-content; padding: 0 5px; border-radius: 4px; line-height: 17px;
    font-size: 11px; font-weight: 600; color: var(--tone); background: color-mix(in srgb, var(--tone) 11%, var(--paper)) }
  & .wn-no-activities { margin-left: 20px; display: flex; gap: 12px; flex-wrap: wrap; align-items: center; padding: 15px 0; color: var(--muted) }
  & .wn-readiness { display: grid; grid-template-columns: var(--cols); align-items: center; border-bottom: 1px solid var(--line);
    background: color-mix(in srgb,var(--route) 3%,var(--paper)) }
  & .wn-check-gap { color: var(--text); font-weight: 600; padding: 5px 6px }
  & .wn-verification { width: 100%; padding: 12px 22px; color: var(--text); min-height: 68px; flex-direction: column;
    align-items: flex-start; gap: 4px; text-align: left; border-right: 1px solid var(--line); border-radius: 0 }
  & .wn-ready-blockers { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; padding: 9px 20px }
  & .wn-ready-blocker { padding: 6px; font-size: 13px; gap: 6px }
  & .wn-ready-blocker span { color: var(--text) }
  & .wn-ready-blocker:hover, & .wn-verification:hover { background: var(--wash) }
  & .wn-ready-clear { color: var(--accent) }
  & .wn-shared-doc { position: absolute; z-index: 3; top: 48px; width: 24px; height: 24px; transform: translate(-50%,-50%);
    border: 1px solid var(--fine); background: var(--paper); color: var(--accent); border-radius: 50% }
  & .wn-shared-doc:has(span) { background: transparent; border: none }
  & .wn-shared-doc i { height: 6px; width: 6px; background: var(--accent); border-radius: 50%; outline: 1px solid var(--paper) }
  & .wn-shared-doc span { display: inline-flex; align-items: center; gap: 5px; position: absolute; bottom: 26px; font-size: 13px; font-weight: 550; transform: translateX(-50%); white-space: nowrap }
  & .wn-shared-doc:hover span { text-decoration: underline }
  & .wn-shared-doc .wn-leader { width: 1px; height: 1px; position: absolute; top: 50%; left: 50%; overflow: visible;
    opacity: .5; pointer-events: none }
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
    & .wn-owners .wn-more-info { margin-left: 6px }
    & .wn-verification { padding: 8px 14px 0; min-height: 38px; flex-direction: row; align-items: baseline; flex-wrap: wrap;
      justify-content: flex-start; gap: 4px 10px; border: 0 }
    & .wn-ready-blockers { padding: 4px 8px 9px; gap: 2px 6px }
    & .wn-ready-blocker { padding: 3px 6px }
  }
}
.wn .exploring .wn-plane:has(.wn-compare) .wn-work-scroll { padding-bottom: 230px }
.wn .exploring .wn-work-scroll { touch-action: pan-y }
@container (max-width: 710px) {
  .wn .exploring .wn-work-scroll { padding-bottom: 15px }
}

.wn .wn-life {
  & .wn-life-heading { display: flex; flex-direction: column; justify-content: center; align-items: flex-start;
    gap: 8px; padding: 15px 22px; border-right: 1px solid var(--line); background: var(--paper); min-height: 138px }
  &:not(.narrow) .wn-life-heading { grid-column: 1; grid-row: 1; z-index: 3; position: relative }
  &:not(.narrow) .wn-life-name { grid-column: 1; grid-row: 1; z-index: 3; position: relative; background: var(--paper) }
  &:not(.narrow) .wn-life-stage[data-state=current] .wn-life-name { background: color-mix(in srgb,var(--route) 4%,var(--paper)) }
  &:not(.narrow) .wn-life-branches { grid-column: 1 / -1; grid-row: 1 }
  & .wn-life-heading strong { font-size: 18px; line-height: 1.3; color: var(--text) }
  & .wn-life-heading > div { display: flex; gap: 8px; font-size: 12px; align-items: center; flex-wrap: wrap }
  & .wn-life-heading button { color: var(--accent) }
  & .wn-life-heading button[data-tone=blocked] { color: var(--warning) }
  & .wn-life-heading button[data-tone=fail] { color: var(--danger) }
  & .wn-life-heading [data-change] { color: var(--warning) }
  & .wn-parent-axis { min-height: 138px }
  & .wn-stage-caption { position: absolute; top: 6px; height: 21px; transform: translateX(-50%);
    font-size: 13px; font-weight: 600; white-space: nowrap; color: var(--body) }
  & .wn-stage-caption:hover, & .wn-life-caption:hover strong { text-decoration: underline }
  & .wn-life-finish { position: absolute; top: 104px; height: 24px; padding: 0 8px; border-radius: 7px;
    gap: 4px; font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap;
    color: var(--route); background: color-mix(in srgb, var(--route) 12%, var(--paper));
    border: 1px solid color-mix(in srgb, var(--route) 32%, transparent);
    transform: translateX(-50%); transition: background-color .14s ease, border-color .14s ease }
  & .wn-life-finish:hover { background: color-mix(in srgb, var(--route) 20%, var(--paper)); border-color: var(--route) }
  & .wn-work-scroll { padding-bottom: 68px; background: color-mix(in srgb,var(--paper) 87%,transparent) }
  & .wn-life-stage { display: grid; grid-template-columns: var(--cols); align-items: stretch; border-bottom: 1px solid var(--fine); min-height: 76px }
  & .wn-life-stage[data-state=current] { background: color-mix(in srgb,var(--route) 4%,transparent); box-shadow: inset 3px 0 var(--route) }
  & .wn-life-name { display: flex; flex-direction: column; align-items: flex-start; justify-content: center;
    border-right: 1px solid var(--line) }
  & .wn-life-caption { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 10px 22px; border-radius: 0; width: 100% }
  & .wn-life-caption strong { font-size: 16px; display: flex; align-items: center; gap: 6px; color: var(--text) }
  & .wn-life-stage[data-state=current] .wn-life-caption strong { color: var(--route) }
  & .wn-order { display: inline-grid; place-items: center; flex: none; font-size: 12px; width: 23px; height: 23px;
    color: var(--muted); background: var(--wash); border-radius: 50%; margin-right: 3px }
  & .wn-life-stage[data-state=current] .wn-order { background: var(--route); color: var(--paper) }
  & .wn-life-caption small { padding-left: 32px; text-align: left }
  & .wn-life-stage[data-state=current] .wn-life-caption small { color: var(--route); font-weight: 550 }
  & .wn-life-branches { display: flex; flex-direction: column; justify-content: center; padding-block: 10px;
    overflow: hidden; gap: 5px; min-width: 0; position: relative; min-height: 46px }
  & .wn-stage-caption .wn-leader { width: 1px; height: 1px; position: absolute; top: 100%; left: 50%; overflow: visible;
    color: var(--route); opacity: .7; pointer-events: none }
  & .wn-life-field { position: absolute; inset-block: 0; border-radius: 0;
    background: color-mix(in srgb,var(--route) 3.5%,transparent);
    box-shadow: inset 1px 0 color-mix(in srgb,var(--route) 18%,transparent), inset -1px 0 color-mix(in srgb,var(--route) 18%,transparent);
    transition: background-color .14s ease }
  & .wn-life-field:hover { background: color-mix(in srgb,var(--route) 9%,transparent) }
  & .wn-life-run { pointer-events: none; position: relative; display: flex; align-items: center; min-height: 32px; color: var(--tone) }
  & .wn-life-run button { pointer-events: auto }
  & .wn-life-branches > small { margin-inline-start: calc(var(--gutter, 0px) + 16px) }
  & .wn-life-run[data-before=true] { justify-content: flex-end }
  & .wn-life-run > i { position: absolute; top: 50%; z-index: 1; width: 9px; height: 9px; border-radius: 2px;
    border: 1.6px solid var(--tone); background: var(--tone); box-shadow: 0 0 0 2px var(--paper);
    pointer-events: none; transform: translate(-50%,-50%) rotate(45deg) }
  & .wn-life-duration { position: absolute; top: 50%; transform: translateY(-50%); height: 24px; border-radius: 0 }
  & .wn-life-duration:before { content: ''; width: 100%; height: 18px; background: color-mix(in srgb,var(--tone) 18%,var(--paper));
    border-radius: 5px; box-shadow: inset 0 0 0 1px color-mix(in srgb,var(--tone) 20%,transparent) }
  & .wn-life-run[data-planned=true] > i { background: color-mix(in srgb, var(--tone) 14%, var(--paper)) }
  & .wn-life-run[data-planned=true] > i::after { content: ''; position: absolute; inset: 0; margin: auto;
    width: 3px; height: 3px; border-radius: 50%; background: var(--tone) }
  & .wn-life-run[data-planned=true] .wn-life-duration:before { background: color-mix(in srgb,var(--tone) 10%,var(--paper)) }
  & .wn-life-work, & .wn-life-unscheduled { display: flex; align-items: center; flex-wrap: nowrap; gap: 6px; position: relative;
    padding: 3px 8px; border-radius: 7px; font-size: 13px; line-height: 1.4; color: var(--tone); min-width: 0; min-height: 28px;
    white-space: nowrap; transition: background-color .14s ease }
  & .wn-life-work b, & .wn-life-unscheduled b { font-weight: 580; color: var(--text); overflow: hidden; text-overflow: ellipsis }
  & .wn-life-work span, & .wn-life-unscheduled span { flex: none; padding: 1px 7px; border-radius: 99px; font-size: 11px;
    line-height: 16px; font-weight: 600; color: var(--tone);
    background: color-mix(in srgb, var(--tone) 12%, var(--paper));
    border: 1px solid color-mix(in srgb, var(--tone) 24%, transparent) }
  & .wn-life-work small, & .wn-life-unscheduled small { flex: none; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums }
  & .wn-life-work .wn-self, & .wn-life-unscheduled .wn-self { color: var(--accent); background: var(--accent-bg);
    padding: 1px 5px; border-radius: 4px; font-weight: 600; font-size: 11px }
  & .wn-life-work:hover, & .wn-life-unscheduled:hover, & .wn-life-duration:hover, & .wn-life-update:hover { background: var(--wash) }
  & .wn-life-unscheduled { margin: 0 12px 6px 16px; justify-content: flex-start }
  & .wn-life-update { position: absolute; transform: translateX(-7px); font-size: 12px; color: var(--accent); gap: 3px; white-space: nowrap }
  &.narrow .wn-life-heading { display: flex; flex-direction: row; align-items: center; flex-wrap: wrap; gap: 3px 10px; padding: 5px 14px; min-height: 72px }
  &.narrow .wn-life-heading strong { font-size: 15px }
  &.narrow .wn-life-heading > div { margin-left: 6px }
  &.narrow .wn-parent-axis { min-height: 94px }
  &.narrow .wn-life-finish { top: 65px }
  &.narrow .wn-life-caption { flex-flow: row wrap; align-items: center; gap: 4px 10px; justify-content: flex-start; padding: 12px 14px 4px }
  &.narrow .wn-life-caption strong { order: -1; font-size: 14px }
  &.narrow .wn-life-name { border-right: 0 }
  &.narrow .wn-life-run { min-height: 34px }
  &.narrow .wn-life-work { font-size: 13px; background: color-mix(in srgb, var(--paper) 90%, transparent) }
}


.wn .wn-explore {
  & .wn-track .wn-occurrence span { bottom: calc(32px + var(--drop)); border-radius: 4px; line-height: 24px; font-weight: 600;
    background: color-mix(in srgb,var(--tone) 6%,var(--paper)); padding: 0 5px }
  & .wn-track .wn-occurrence:hover span, & .wn-track .wn-occurrence:focus-visible span,
  & .wn-occurrence[aria-current] span { background: var(--tone); color: var(--paper) }
  & .wn-occurrence[aria-current] i { box-shadow: 0 0 0 2px var(--tone), 0 0 0 6px color-mix(in srgb,var(--tone) 18%,transparent) }
  & .wn-track .wn-record-caption { top: calc(var(--axis) - 44px); transform: translateX(-50%); height: 24px;
    border-radius: 4px; color: var(--tone); font-weight: 600; padding: 0 5px; background: color-mix(in srgb,var(--tone) 6%,var(--paper)) }
  & .wn-record-caption span { overflow: hidden; text-overflow: ellipsis }
  & .wn-record-caption:is(:hover,:focus-visible,[aria-current]) { color: var(--paper); background: var(--tone) }
  & .wn-record-caption .wn-leader, & .wn-occurrence .wn-leader { width: 1px; height: 1px; position: absolute; top: 50%; left: 50%; overflow: visible;
    opacity: .55; pointer-events: none }
  & .wn-record-caption .wn-leader { top: 100%; color: var(--tone) }
  & .wn-phase-preview { position: absolute; top: 102px; z-index: 4; border: 1px solid var(--line);
    border-radius: var(--float-radius, 11px); background: var(--paper); padding: 14px 16px; box-shadow: var(--shadow); width: min(75%,300px);
    display: flex; flex-direction: column; align-items: stretch; gap: 7px; pointer-events: none }
  & .wn-phase-preview.wn-phase-edge { width: auto; height: auto; color: var(--muted) }
  & .wn-phase-preview > i { height: 3px; background: var(--route); border-radius: 3px }
  & .wn-phase-preview > b { color: var(--route) }
  & .wn-phase-preview strong { color: var(--route); font-size: 16px }
  & .wn-phase-preview span { display: flex; justify-content: space-between; align-items: center; gap: 8px }
  &.narrow .wn-phase-preview { top: 159px }
  &.narrow .wn-work-row .wn-track { min-height: 104px }
}


.wn .wn-far-note { position: absolute; display: flex; gap: 10px; font-size: 12px; white-space: pre; color: var(--muted) }
.wn .wn-far-note button { min-height: 0; font-size: inherit; line-height: 1; color: inherit; padding: 0 }
.wn .wn-far-note button[data-stage-risk] { color: var(--warning); font-weight: 550 }
.wn .wn-far-note[data-late=true] { color: var(--danger) }
.wn .wn-far-stages { position: absolute; z-index: 6; inset-inline: 0; pointer-events: none }
.wn .wn-far-phase { position: absolute; transform: translate(-50%,-50%); pointer-events: auto;
  padding: 0 6px; white-space: nowrap; line-height: 1; border-radius: 4px; background: var(--paper) }
.wn .wn-far-phase b { font-weight: 500 }
.wn .wn-far-phase.current, .wn .wn-far-phase:hover, .wn .wn-far-phase:focus-visible {
  background: var(--soft); color: var(--route); box-shadow: inset 0 0 0 1px var(--route) }
.wn .wn-far-phase.current b { font-weight: 700 }
.wn .wn-far-phase .wn-leader { position: absolute; top: 50%; left: 50%; width: 1px; height: 1px;
  color: var(--route); pointer-events: none; overflow: visible }


.wn .wn-explore {
  & .wn-follow { display: flex; flex-direction: column; align-items: stretch; gap: 4px; margin-block: 8px 16px;
    border-bottom: 1px solid var(--line); padding-bottom: 16px }
  & .wn-follow-title { display: flex; justify-content: space-between; align-items: center; color: var(--text) }
  & .wn-follow button { justify-content: flex-start; text-align: left; color: var(--accent); font-size: 12px; padding: 5px 3px }
  & .wn-follow .wn-counterpart { font-size: 13px; color: var(--accent) }
  & .wn-follow button span { display: grid; color: var(--body); gap: 2px; overflow-wrap: anywhere }
  & .wn-follow button span b { color: var(--accent); font-size: 13px }
  & .wn-follow .wn-follow-entry { color: var(--text); font-size: 13px }
  & .wn-follow svg { flex-shrink: 0 }
  &.narrow .wn-follow { margin: 4px 0; display: flex; flex-flow: row wrap; padding: 2px 0 7px; gap: 0 12px }
  &.narrow .wn-follow-title { width: 100% }
  &.narrow .wn-follow button span { font-size: 0 }
  &.narrow .wn-follow .wn-follow-entry { flex-basis: 100%; padding-block: 0 }
  &.narrow .wn-follow button { padding-block: 5px }
}


.wn .wn-explore {
  & .wn-track .wn-occurrence span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap }
  & .wn-track .wn-occurrence[data-quiet=true]:not(:hover,:focus-visible,[aria-current]) span {
    background: var(--paper); color: var(--muted); font-weight: 450 }
  & .wn-track .wn-occurrence[data-quiet=true]:not([aria-current]) i { background: var(--paper); width: 8px; height: 8px }
  & .wn-track .wn-occurrence[data-asset-pin] i { width: 8px; height: 10px; border-radius: 1px; transform: none }
  & .wn-occurrence[aria-current], & .wn-occurrence:focus-visible, & .wn-occurrence:hover { z-index: 1 }
  & .wn-after-plan { pointer-events: none; position: absolute; top: var(--axis); height: 1px;
    border-top: 1px dotted var(--muted) }
  & .wn-trail { display: flex; align-items: center; gap: 4px; color: var(--muted); font-size: 12px }
  & .wn-trail button { line-height: 1.4; text-align: left }
  & .wn-trail .wn-ctl, & .wn-owners .wn-ctl { flex: none; width: 22px; height: 22px }
  & .wn-trail svg { flex: none }
  &.reading .wn-work-caption strong { font-size: 17px }
  &.reading .wn-work-caption { min-height: 24px }
  &.reading .wn-work-name { padding-top: 8px }
  & .wn-test-scopes { margin-bottom: 14px }
  & .wn-run-summary, & .wn-handoff { align-self: flex-start; font-size: 12px; gap: 5px; min-height: 23px; color: var(--muted) }
  & .wn-handoff b { color: var(--tone); white-space: nowrap }
  & .wn-run-summary:hover, & .wn-handoff:hover { color: var(--accent) }
  & .wn-test-scopes { display: grid; font-variant-numeric: tabular-nums; gap: 1px }
  & .wn-test-scopes button { font-size: 12px; justify-content: space-between; gap: 5px; text-align: left;
    min-height: 24px; color: var(--muted); overflow-wrap: anywhere }
  & .wn-test-scopes b { color: var(--tone); white-space: nowrap }
  & .wn-test-scopes button:first-child { color: var(--text) }
  &.reading .wn-work-row { border-bottom: none; grid-template-rows: minmax(114px, auto) }
  &.reading .wn-work-row .wn-track { height: 114px; align-self: end }
  &.reading .wn-work-name { gap: 5px; min-height: 114px; align-self: stretch; padding-bottom: 9px; z-index: 1 }
  &.reading .wn-work-aside { padding-top: 8px }
  & .wn-work-aside button:hover { background: var(--wash) }
  & .wn-journal { position: relative; min-width: 0; padding: 0 0 28px; cursor: default; overflow: visible;
    font-variant-numeric: tabular-nums; background: color-mix(in srgb,var(--paper) 94%,transparent) }
  & .wn-strands { display: grid; grid-template-columns: minmax(0, 1fr); margin-top: 0 }
  & .wn-strand { grid-area: 1 / 1; position: relative; align-self: start; color: var(--muted) }
  & .wn-drop { position: absolute; width: 1px; height: 1px; left: 50px; top: 0;
    overflow: visible; opacity: .46; pointer-events: none }
  & .wn-strand[data-has-focus] .wn-drop { color: var(--route); opacity: .9; stroke-width: 1.5px }
  & .wn-strand:before { content: ''; position: absolute; width: 1px; top: 0; bottom: 21px; left: 50px;
    background: var(--line); pointer-events: none }
  & .wn-moment { position: relative; min-width: 0 }
  & .wn-date-knot { display: flex; padding-block: 5px 9px; align-items: center; gap: 18px; min-height: 38px }
  & .wn-date-knot button { color: var(--text); width: 50px; flex: none; min-height: 25px; padding-right: 8px; font-weight: 650;
    font-size: 14px; white-space: nowrap; justify-content: flex-end }
  & .wn-date-knot button:hover { color: var(--accent) }
  & .wn-date-knot small { overflow-wrap: anywhere; line-height: 1.35; font-size: 12px }
  & .wn-date-knot:before { content: ''; position: absolute; left: 47px; width: 7px; height: 7px;
    transform: rotate(45deg); background: var(--muted) }
  & .wn-date-knot[data-own=true]:before { background: var(--route) }
  & .wn-moment-content { display: grid; grid-template-columns: 42px minmax(0,1fr); column-gap: 19px;
    padding: 3px 0 8px; position: relative; line-height: 1.5; color: var(--body) }
  & .wn-moment-content time { font-size: 12px; color: var(--muted); text-align: right; padding-top: 7px }
  & .wn-reading-line, & .wn-asset { min-height: 35px; justify-content: flex-start; white-space: normal;
    display: flex; text-align: left; font-size: 14px; width: 100%; line-height: 1.55; position: relative;
    padding: 4px 8px; border-radius: 5px; min-width: 0; overflow-wrap: anywhere }
  & .wn-reading-line:hover, & .wn-asset:hover { background: var(--wash) }
  & .wn-reading-line i { position: absolute; left: -15px; top: 12px; width: 9px; height: 9px;
    background: var(--paper); border: 2px solid var(--tone); border-radius: 50%; box-shadow: 0 0 0 3px var(--paper) }
  & .wn-reading-line:is([data-tone=fail],[data-tone=pass],[data-tone=blocked]) i { background: var(--tone) }
  & .wn-reading-line > span, & .wn-asset span { display: grid; gap: 1px }
  & .wn-reading-line .wn-title { color: var(--body) }
  & .wn-reading-line b { color: var(--tone); font-size: 13px }
  & .wn-reading-line small { overflow-wrap: anywhere }
  & .wn-reading-line[aria-current] { color: var(--text); background: color-mix(in srgb,var(--tone) 7%,var(--paper)) }
  & .wn-reading-line[aria-current] i { box-shadow: 0 0 0 3px var(--paper),0 0 0 5px var(--tone) }
  & .wn-reading-line[data-related] { box-shadow: inset 2px 0 var(--tone) }
  & .wn-asset { align-items: flex-start; color: var(--accent); gap: 7px }
  & .wn-asset svg { flex: none; margin-top: 2px }
  & .wn-asset b { font-size: 13px; font-weight: 550 }
  & .wn-asset[data-agent-hint], & .wn-asset[data-muted=true] { color: var(--body) }
  & .wn-asset[data-muted=true] b { color: var(--muted); font-weight: 400 }
  & .wn-asset small { font-size: 12px }
  & .wn-asset:not(.wn-run-sources *):before { content: ''; position: absolute; left: -14px; top: 12px;
    width: 7px; height: 7px; background: var(--paper); border: 1px solid currentColor; transform: rotate(45deg) }
  & .wn-run-sources { display: flex; flex-wrap: wrap; gap: 0 6px }
  & .wn-run-sources .wn-asset { align-items: center; width: auto; min-height: 26px; font-size: 12px }
  & .wn-run-sources .wn-asset svg { margin: 0 }
  & .wn-references { display: flex; flex-flow: row wrap; padding: 10px 24px; gap: 12px }
  & .wn-references .wn-asset { width: auto }
  &.narrow.reading .wn-work-row { grid-template-rows: 114px }
  &.narrow.reading > .wn-work-name { min-height: 74px; width: 100%; flex: none; border-bottom: 1px solid var(--fine);
    background: var(--paper); padding-block: 5px; gap: 0 }
  &.narrow.reading .wn-work-caption strong { font-size: 15px }
  &.narrow.reading .wn-trail { gap: 5px }
  &.narrow.reading .wn-trail button { font-size: 12px }
  &.narrow.reading .wn-trail button:first-of-type { margin-left: -5px }
  &.narrow.reading .wn-owners .wn-ctl { width: 28px; height: 28px }
  &.narrow.reading .wn-trail .wn-ctl { width: 30px; height: 28px }
  &.narrow.reading .wn-execution { font-size: 11px; margin-bottom: 2px }
  &.narrow.reading .wn-work-aside:empty { display: none }
  &.narrow.reading .wn-work-aside { order: 2; padding-top: 0 !important }
  &.narrow .wn-test-scopes { display: flex; flex-flow: wrap; gap: 2px 12px }
  &.narrow .wn-work-row { padding-block: 3px }
  &.narrow .wn-work-name { gap: 2px }
  &.narrow .wn-run-summary, &.narrow .wn-handoff { min-height: 24px }
  &.narrow.reading .wn-work-row { padding-block: 0 }
}


/* Craft pass: grounded timeline, legible lone dates, clickable stage navigation, calm reading surface. */
.wn .wn-explore {
  /* A real rail for bars and lone milestones to sit on. */
  & .wn-track::before { content: ''; position: absolute; left: 0; right: 0; top: var(--axis); height: 1px;
    background: var(--fine); pointer-events: none; z-index: 0 }
  & .wn-when { background: color-mix(in srgb, var(--canvas) 92%, transparent); border: 1px solid var(--fine);
    border-radius: var(--r-sm, 6px); padding: 1px 7px; font-size: 11.5px; font-weight: 560; line-height: 20px;
    color: var(--muted); font-variant-numeric: tabular-nums;
    box-shadow: var(--shadow-sm); transition: border-color .14s ease, color .14s ease, background-color .14s ease }
  & .wn-when:hover { background: var(--paper); border-color: var(--accent-line); color: var(--accent); text-decoration: none }

  /* Duration bars share the material of the stage bar above. */
  & .wn-duration i { box-sizing: border-box; height: 24px; border-radius: 7px;
    background: color-mix(in srgb, currentColor 14%, var(--paper));
    border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
    box-shadow: inset 3px 0 0 currentColor, var(--shadow-sm);
    transition: background-color .14s ease, border-color .14s ease }
  & .wn-duration.planned i { background: color-mix(in srgb, currentColor 8%, var(--paper));
    border-style: dashed; box-shadow: inset 3px 0 0 color-mix(in srgb, currentColor 55%, transparent) }
  & .wn-duration:hover i, & .wn-duration:focus-visible i { background: color-mix(in srgb, currentColor 22%, var(--paper));
    border-color: color-mix(in srgb, currentColor 48%, transparent) }
  & .wn-after-plan { z-index: 0 }

  /* Unified floating pill-cards for track event callouts matching Overview craft. */
  & .wn-track .wn-occurrence span, & .wn-track .wn-record-caption {
    border-radius: 7px; padding: 0 8px; line-height: 24px; font-size: 12px; font-weight: 560;
    border: 1px solid color-mix(in srgb, var(--tone) 26%, var(--line));
    box-shadow: inset 2.5px 0 0 var(--tone), var(--shadow-md);
    transition: border-color .14s ease, background-color .14s ease, color .14s ease, box-shadow .14s ease }
  & .wn-track .wn-occurrence:not(:hover,:focus-visible,[aria-current]) span,
  & .wn-track .wn-record-caption:not(:hover,:focus-visible,[aria-current]) {
    background: color-mix(in srgb, var(--paper) 94%, transparent); color: var(--text) }
  & .wn-track .wn-occurrence[data-quiet=true]:not(:hover,:focus-visible,[aria-current]) span {
    background: color-mix(in srgb, var(--canvas) 92%, transparent); color: var(--muted); font-weight: 500;
    border-color: var(--fine); box-shadow: var(--shadow-sm) }
  & .wn-track .wn-occurrence:is(:hover,:focus-visible,[aria-current]) span,
  & .wn-track .wn-record-caption:is(:hover,:focus-visible,[aria-current]) {
    background: var(--tone); color: var(--paper); border-color: var(--tone);
    box-shadow: var(--shadow-md) }
  & .wn-record-caption .wn-leader, & .wn-occurrence .wn-leader { opacity: .45 }
  & .wn-record-caption .wn-leader path, & .wn-occurrence .wn-leader path { stroke-width: 1.2 }

  /* Stage-to-stage navigation reads as a button. */
  & .wn-adjacent { bottom: 4px; height: 26px; border-radius: 7px; background: var(--paper); isolation: isolate;
    border: 1px solid var(--line); box-shadow: var(--shadow-sm);
    transition: border-color .14s ease, background-color .14s ease, box-shadow .14s ease }
  & .wn-adjacent:hover, & .wn-adjacent:focus-visible { border-color: var(--route); background-color: var(--soft);
    box-shadow: var(--shadow-md); text-decoration: none }

  /* One calm nameplate rail; row and nameplate tint together. */
  & .wn-work-row { transition: background-color .15s ease }
  & .wn-work-row:hover, & .wn-work-row:focus-within { background: color-mix(in srgb,var(--route) 3.5%,var(--paper)) }
  & .wn-work-name { transition: background-color .15s ease }
  & .wn-work-row:hover .wn-work-name, & .wn-work-row:focus-within .wn-work-name { background: color-mix(in srgb,var(--route) 3.5%,var(--paper)) }
  & .wn-work-state { padding: 2px 8px; border-radius: 99px; background: color-mix(in srgb, var(--tone) 10%, var(--paper)) }
  & .wn-step-position { border-radius: 99px; padding: 0 9px; border: 1px solid color-mix(in srgb,var(--route) 22%,transparent) }

  /* Single-task reading surface. */
  & .wn-work-aside { background: var(--canvas) }
  & .wn-at-hand { display: flex; flex-direction: column; gap: 6px; margin: 10px 0 12px }
  & .wn-at-hand-head { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding: 0 2px }
  & .wn-at-hand-head span { font-size: 11.5px; font-weight: 650; color: var(--muted); letter-spacing: .02em }
  & .wn-at-hand-head small { font-size: 11px; color: var(--subtle) }
  & .wn-at-hand-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px;
    border-radius: var(--r-md, 8px); background: var(--paper); border: 1px solid var(--fine); text-align: left;
    box-shadow: var(--shadow-sm);
    transition: border-color .14s ease, box-shadow .14s ease, background-color .14s ease }
  & .wn-at-hand-item > svg:first-child { color: var(--accent); flex: none }
  & .wn-at-hand-item > svg:last-child { color: var(--subtle); margin-left: auto; flex: none }
  & .wn-at-hand-item span { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 }
  & .wn-at-hand-item b { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600;
    color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-at-hand-item small { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  & .wn-at-hand-item:hover, & .wn-at-hand-item:focus-visible { border-color: var(--accent-line); background: var(--paper);
    box-shadow: 0 1px 4px rgba(15,23,42,.07); text-decoration: none }
  & .wn-at-hand-item:hover b { color: var(--accent) }
  & .wn-at-hand-item[data-fresh=true] { border-color: var(--accent-line); box-shadow: inset 2.5px 0 0 var(--accent) }
  & .wn-at-hand-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); flex: none }
  & .wn-at-hand-entry { display: flex; flex-direction: column; gap: 4px; min-width: 0 }
  & .wn-clause-row { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 2px 0 10px }
  & .wn-clause-chip { max-width: 100%; height: 22px; padding: 0 8px; border-radius: 99px; font-size: 11px; line-height: 20px;
    color: var(--muted); background: transparent; border: 1px solid var(--fine); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    transition: color .14s ease, border-color .14s ease, background-color .14s ease }
  & .wn-clause-chip:hover, & .wn-clause-chip:focus-visible { color: var(--accent); border-color: var(--accent-line); background: var(--accent-bg) }
  & .wn-at-hand-whisper { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 28px; padding: 4px 10px;
    border-radius: 99px; border: 1px solid var(--accent-line); background: var(--accent-bg); color: var(--accent);
    font-size: 12px; font-weight: 560; text-align: left; transition: background-color .14s ease, border-color .14s ease }
  & .wn-at-hand-whisper span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-at-hand-whisper:hover, & .wn-at-hand-whisper:focus-visible { background: var(--paper); text-decoration: none }
  &.narrow .wn-at-hand { margin: 6px 0 8px }
  & .wn-work-links { gap: 8px }
  & .wn-work-link, & .wn-follow { background: var(--paper); border: 1px solid var(--fine); border-radius: 9px;
    padding: 9px 11px; box-shadow: 0 1px 2px rgba(15,23,42,.03);
    transition: border-color .14s ease, box-shadow .14s ease, background-color .14s ease }
  & .wn-work-link:hover, & .wn-work-link:focus-visible, & .wn-follow:hover, & .wn-follow:focus-within {
    background: var(--paper); border-color: var(--accent-line); box-shadow: 0 1px 4px rgba(15,23,42,.07) }
  & .wn-follow { margin-block: 8px 12px }
  & .wn-follow button:hover { background: var(--wash); border-radius: 6px }
  & .wn-journal { background: var(--paper); border-top: 1px solid var(--fine) }
  & .wn-date-knot button { box-sizing: border-box; width: 54px; margin-left: -12px; margin-right: 8px; padding: 2px 5px; justify-content: flex-end;
    background: var(--canvas); border: 1px solid var(--fine); border-radius: 6px; font-size: 11.5px; font-weight: 600 }
  & .wn-date-knot button:hover { background: var(--paper); border-color: var(--accent-line) }
  & .wn-date-knot:before { box-shadow: 0 0 0 3px var(--paper) }
  & .wn-reading-line, & .wn-asset { padding: 7px 11px; border-radius: 8px; background: var(--canvas); border: 1px solid var(--fine);
    transition: border-color .14s ease, background-color .14s ease, box-shadow .14s ease }
  & .wn-reading-line:not([aria-current]):hover, & .wn-asset:hover { background: var(--paper); border-color: var(--accent-line);
    box-shadow: 0 1px 4px rgba(15,23,42,.06); text-decoration: none }
  & .wn-reading-line[aria-current] { border-color: color-mix(in srgb,var(--tone) 30%,var(--fine)) }
  & .wn-reading-line i { top: 14px }
  & .wn-asset:not(.wn-run-sources *):before { top: 14px }
  & .wn-run-sources .wn-asset { padding: 3px 9px; border-radius: 7px }
  & .wn-no-activities { margin: 14px 20px; padding: 12px 16px; border-radius: 9px; background: var(--canvas);
    border: 1px dashed var(--line); color: var(--muted); font-size: 13px }
  &.narrow .wn-work-aside { background: transparent }

  /* Full lifecycle view uses the same radii and calm borders. */
  & .wn-life-field { border-radius: 0 }
  & .wn-life-duration:before { height: 20px; border-radius: 7px; background: color-mix(in srgb,var(--tone) 14%,var(--paper));
    box-shadow: inset 3px 0 0 var(--tone), inset 0 0 0 1px color-mix(in srgb,var(--tone) 30%,transparent) }
  & .wn-life-run[data-planned=true] .wn-life-duration:before { background: color-mix(in srgb,var(--tone) 8%,var(--paper)) }
  & .wn-life-stage { transition: background-color .15s ease }
  & .wn-life-stage:not([data-state=current]):hover { background: color-mix(in srgb,var(--route) 3%,transparent) }

  /* Breathing room between the focused stage bar and adjacent-stage pills. */
  &:not(.narrow) .wn-parent-name, &:not(.narrow) .wn-parent-axis { min-height: 106px }

  /* Eliminate false-green on blocked release readiness panels. */
  & .wn-readiness[data-ready-state=blocked] {
    background: color-mix(in srgb, var(--warning) 6%, var(--paper));
    box-shadow: inset 4px 0 0 var(--warning);
    border-bottom-color: color-mix(in srgb, var(--warning) 26%, var(--line));
  }
  & .wn-readiness[data-ready-state=blocked] .wn-verification b { color: var(--warning) }
  & .wn-readiness[data-ready-state=clear] {
    background: color-mix(in srgb, var(--accent) 5%, var(--paper));
    box-shadow: inset 4px 0 0 var(--accent);
  }
  & .wn-ready-blocker { background: var(--paper); border: 1px solid color-mix(in srgb, var(--tone) 28%, var(--line));
    border-radius: 7px; padding: 4px 9px; box-shadow: 0 1px 2px rgba(15,23,42,.04);
    transition: border-color .14s ease, box-shadow .14s ease, background-color .14s ease }
  & .wn-ready-blocker:hover, & .wn-ready-blocker:focus-visible {
    background: var(--paper); border-color: var(--tone); box-shadow: 0 1px 4px rgba(15,23,42,.08) }
  &[data-release-blocked=true] .wn-parent .wn-interval[data-ribbon=focus] > span {
    background-color: light-dark(#b45309, #9a4a12); color: #ffffff;
    box-shadow: 0 1px 3px rgba(180,83,9,.26), inset 0 1px 0 rgba(255,255,255,.18);
  }
  &[data-release-blocked=true] .wn-parent .wn-stage-time { color: var(--warning) }
  &[data-release-blocked=true] .wn-parent-name .wn-phase-name { color: var(--warning) }
  &[data-release-blocked=true] .wn-parent-name .wn-step-position {
    color: var(--warning); background: var(--warn-bg);
    border-color: color-mix(in srgb, var(--warning) 30%, transparent);
  }
  & .wn-shared-doc span {
    background: color-mix(in srgb, var(--paper) 92%, transparent);
    border: 1px solid var(--fine); border-radius: 6px; padding: 1px 7px;
    box-shadow: 0 1px 3px rgba(15,23,42,.06);
  }
}

/* Unified single-task canvas: flush connected journal + non-duplicated upstream specs below. */
.wn .wn-explore .wn-work-main { min-width: 0; background: var(--paper); cursor: auto; user-select: text }
.wn .wn-explore .wn-work-main > .wn-journal { background: transparent; border-top: 0 }
.wn .wn-asset-wrap { display: flex; flex-direction: column; gap: 5px; min-width: 0; flex: 1 }
.wn .wn-asset-wrap .wn-clause-row { padding: 0 2px 0 6px }
.wn .wn-asset-excerpt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
  font-style: normal; font-size: 12px; line-height: 1.5; color: var(--body); margin-top: 3px; white-space: normal; overflow-wrap: anywhere }
.wn .wn-upstream-strip { padding: 14px 20px 24px; border-top: 1px solid var(--fine); display: flex; flex-direction: column; gap: 10px }
.wn .wn-upstream-strip .wn-spatial-head { margin: 0; font-size: 11.5px; font-weight: 650; letter-spacing: .02em; color: var(--muted) }
.wn .wn-upstream-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; align-items: start }
.wn .wn-spatial-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; width: 100%; box-sizing: border-box;
  padding: 10px 12px; border-radius: 10px; background: var(--canvas); border: 1px solid var(--fine); color: var(--body);
  text-align: left; box-shadow: 0 1px 2px rgba(15,23,42,.03);
  transition: border-color .14s ease, box-shadow .14s ease, background-color .14s ease }
.wn .wn-spatial-card:has(.wn-card-main:hover), .wn .wn-spatial-card:focus-within {
  background: var(--paper); border-color: var(--accent-line); box-shadow: 0 2px 8px rgba(15,23,42,.07) }
.wn .wn-doc-card { padding: 0; gap: 0; overflow: hidden }
.wn .wn-doc-card[data-fresh=true] { border-color: var(--accent-line); box-shadow: inset 2.5px 0 0 var(--accent) }
.wn .wn-card-main { display: flex; align-items: flex-start; gap: 9px; width: 100%; padding: 10px 12px; text-align: left;
  background: transparent; border-radius: 0 }
.wn .wn-card-main > svg { color: var(--accent); flex: none; margin-top: 2px }
.wn .wn-card-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 }
.wn .wn-card-text b { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 620; color: var(--text) }
.wn .wn-card-text small { font-size: 11.5px; color: var(--muted) }
.wn .wn-card-fresh { font-style: normal; font-size: 11.5px; font-weight: 600; color: var(--accent) }
.wn .wn-excerpt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
  margin-top: 3px; font-size: 12.5px; line-height: 1.55; color: var(--body); overflow-wrap: anywhere }
.wn .wn-card-main:hover b { color: var(--accent) }
.wn .wn-doc-card .wn-clause-row { padding: 0 12px 10px 38px }
.wn .wn-explore .wn-work-aside .wn-aside-search { display: flex; align-items: center; gap: 7px; width: 100%; margin: 4px 0 10px;
  padding: 7px 10px; border-radius: 9px; background: var(--paper); border: 1px solid var(--fine); color: var(--muted);
  font-size: 12px; text-align: left; justify-content: flex-start }
.wn .wn-explore .wn-work-aside .wn-aside-search:hover { color: var(--accent); border-color: var(--accent-line) }
.wn .wn-explore .wn-work-aside .wn-aside-shift { display: flex; align-items: center; gap: 8px; width: 100%; margin-bottom: 10px;
  padding: 8px 10px; border-radius: 9px; text-align: left; color: var(--text);
  border: 1px solid color-mix(in srgb, var(--warning) 32%, var(--fine));
  background: color-mix(in srgb, var(--warning) 6%, var(--paper)) }
.wn .wn-explore .wn-work-aside .wn-aside-shift > svg:first-child { color: var(--warning); flex: none }
.wn .wn-explore .wn-work-aside .wn-aside-shift > svg:last-child { color: var(--subtle); margin-left: auto; flex: none }
.wn .wn-explore .wn-work-aside .wn-aside-shift span { display: flex; flex-direction: column; gap: 1px; min-width: 0 }
.wn .wn-explore .wn-work-aside .wn-aside-shift b { font-size: 12.5px; font-weight: 600; color: var(--text) }
.wn .wn-explore .wn-work-aside .wn-aside-shift small { font-size: 11px; color: var(--muted) }
.wn .wn-explore .wn-work-aside .wn-aside-shift:hover { border-color: var(--warning); background: var(--paper) }
.wn .wn-explore .wn-work-aside .wn-pulse-card { margin-top: 8px }

.wn .wn-inline {
  position: absolute; inset-inline: 0; height: 0; pointer-events: none; color: var(--muted); font-size: 12px;
  & button { pointer-events: auto; background: transparent; gap: 4px; padding: 0 }
  & .wn-inline-head { position: absolute; top: var(--ceiling); left: 13px; right: 13px;
    display: grid; grid-template-columns: minmax(0,1fr) auto; column-gap: 5px; align-items: center }
  & .wn-inline-head button { min-height: 22px; white-space: normal; line-height: 1.3; text-align: left; justify-self: end }
  & .wn-inline-head .wn-inline-title, & .wn-inline-head .wn-inline-mine { justify-self: start; min-width: 0 }
  & .wn-inline-head .wn-inline-title { color: var(--text); font-size: 15px; font-weight: 650 }
  & .wn-danger { color: var(--danger) }
  & .wn-inline-note { color: var(--accent) }
  & .wn-inline-note.wn-urgent { color: var(--warning) }
  & .wn-inline-pin, & .wn-inline-flag { position: absolute; height: 24px; transform: translate(-50%,-50%); border-radius: 50% }
  & .wn-inline-flag { width: 26px; height: 16px; top: -18px }
  & .wn-inline-phase { position: absolute; transform: translateX(-50%);
    flex-direction: column; gap: 1px; font-size: 13px; line-height: 1.04; white-space: nowrap }
  & .wn-inline-phase.current { color: var(--route); background: color-mix(in srgb,var(--route) 9%,var(--paper));
    border-radius: 7px; box-shadow: inset 0 2px var(--route) }
  & .wn-inline-phase b { font-weight: 500 }
  & .wn-inline-phase.current b { font-weight: 700 }
  & .wn-inline-phase.next b { color: var(--text); font-weight: 600 }
  & .wn-inline-phase small { font-size: 11px }
  & .wn-inline-phase .wn-leader { position: absolute; left: 50%; top: 0; width: 1px; height: 1px;
    opacity: .55; pointer-events: none; overflow: visible }
  & button:hover { color: var(--accent); text-decoration: underline }
}

`;
