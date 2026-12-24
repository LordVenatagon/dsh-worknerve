// The native DSH navigation owns the first touch target on narrow screens.
export const portraitStyles = `
.wn .wn-inline .wn-inline-compact {
  position: absolute; display: flex; align-items: center; left: 12px; right: 12px; top: var(--ceiling);
  gap: 9px; overflow: hidden; white-space: nowrap;
  & button { height: 100%; min-height: 0; white-space: nowrap; font-size: inherit; flex: none; outline-offset: -2px }
  & .wn-inline-title { display: block; color: var(--text); font-weight: 640; overflow: hidden; text-overflow: ellipsis;
    flex: 0 1 auto; min-width: min(30%,9em); text-align: start }
  & [data-current] { color: var(--accent); font-size: .9em; min-width: 0; flex: 0 1 auto }
  & [data-current] span { overflow: hidden; text-overflow: ellipsis }
  & .wn-urgent { color: var(--warning) }
  &[data-dense=true] { top: min(var(--ceiling), -15px); gap: 6px; overflow: visible; clip-path: inset(-1px 0) }
  &[data-dense=true] .wn-compact-assignment { font-size: inherit }
  & .wn-inline-choice { padding: 0 4px; border-radius: 4px; background: var(--wash) }
  & button:last-child:not([data-current]) { margin-left: auto; font-size: .9em }
}
.wn .wn-inline[data-compact=true] {
  & .wn-inline-pin, & .wn-stage-mark { max-height: var(--pin-height) }
  & .wn-inline-pin i, & .wn-stage-mark i { max-height: 100% }
}
.wn .wn-head.wn-phone-head {
  height: 55px; padding: 0 9px 0 49px; gap: 3px; border: none; flex: none;
  & button { flex: none; min-width: 41px; min-height: 42px; color: var(--body); padding: 0 4px; gap: 3px }
  & button.wn-ctl:last-child { display: inline-flex }
  & .wn-phone-title { font-size: 17px; color: var(--text); font-weight: 650; padding: 0 1px; gap: 0 }
  & .wn-phone-title svg { margin-inline: 2px }
  & .wn-sync { padding: 0 2px; min-width: 37px }
  & .wn-sync span { font-size: 12px; color: var(--muted); padding: 2px 5px; border-radius: 5px; background: var(--wash) }
  & .wn-updated { width: auto; background: none }
  & .wn-updated svg { display: block; width: 20px; height: 20px }
  & .wn-updated[data-pending=true] { color: var(--accent) }
  & button b { background: var(--accent-bg); color: var(--accent); border-radius: 7px; line-height: 19px;
    padding-inline: 4px; font-size: 13px; font-weight: 650 }
}
.wn .wn-compact-summary {
  height: 43px; gap: 5px; padding: 0 8px; border-top: 1px solid var(--fine);
  & .wn-totals { flex: 1; justify-content: flex-start; gap: 4px }
  & .wn-totals button { gap: 3px; height: 28px; font-size: 12px; padding: 0 6px; border-radius: 99px }
  & .wn-totals button:not(.is-late,.is-due) { padding: 0 3px }
  & .wn-open-summary { gap: 2px; height: 36px; font-size: 12.5px; padding: 0 2px; color: var(--muted); min-width: 42px }
  & .wn-totals button b { font-size: 12.5px }
  & .wn-open-summary:has(time) { display: grid; grid-template-columns: 1fr auto; align-content: center;
    justify-items: end; gap: 0 3px; line-height: 1.25 }
  & .wn-open-summary time { grid-column: 1 / -1; font-size: 11.5px }
}
.wn .pop-digest {
  & .wn-summary-strip, & .wn-totals { display: flex; align-items: stretch; flex-direction: column;
    height: auto; gap: 0; padding: 0; border: none }
  & .wn-summary-strip { padding: 6px 12px 15px; font-size: 15px; white-space: normal }
  & .wn-totals button { padding: 0 10px; justify-content: space-between; font-size: 15px; min-height: 44px;
    height: auto; border-radius: 8px; border: none; background: transparent }
  & .wn-totals button b { font-size: 16px }
  & .wn-full-nodes { display: block }
  & .wn-short-nodes { display: none }
  & :is(.wn-recent,.wn-away) { display: flex; justify-content: flex-start; padding: 12px 10px;
    flex: none; width: 100%; max-width: none; border: none; border-top: 1px solid var(--line);
    min-height: 46px; height: auto; font-size: 14px; text-align: left; line-height: 1.55 }
  & .wn-recent span { overflow: visible; overflow-wrap: anywhere; white-space: normal }
  & .wn-recent b, & .wn-recent svg { flex-shrink: 0 }
}
.wn .wn-phone-menu {
  & button { min-height: 44px; font-size: 15px }
  & .wn-tool-row { border-block: 1px solid var(--fine); padding-block: 4px; margin-block: 4px;
    display: grid; grid-template-columns: repeat(4,minmax(0,1fr)) }
  & .wn-tool-row button { flex-direction: column; gap: 5px; min-height: 59px;
    padding: 5px 0; align-items: center; justify-content: center; font-size: 13px }
  & button > svg:only-child { margin-left: 0 }
}
.wn .wn-calendar-day {
  position: absolute; top: 0; height: 100%; transform: translateX(-50%); display: flex; flex-direction: column;
  gap: 3px; padding: 0; border-radius: 0; line-height: 1.15; font-size: 13px; color: var(--muted);
  & b { height: 26px; min-width: 26px; display: grid; place-items: center; color: var(--text); font-size: 15px }
  & span { display: flex; align-items: center; min-height: 17px; gap: 3px }
  &[aria-current=date] b { border-radius: 8px; background: var(--accent); color: var(--paper); padding: 0 5px; font-size: 13px }
  &[data-has-plans=true] span, &[aria-current=date] span { color: var(--accent); font-weight: 600 }
  &[data-calendar-kind=holiday] span { color: var(--purple); font-weight: 650 }
  &[data-calendar-kind=workday] span { color: var(--shift); font-weight: 650 }
}
.wn .wn-inline-context { display: contents }
.wn .wn-inline.wn-touch-lane {
  & .wn-inline-head { top: var(--ceiling); left: 0; right: 0; padding: 8px 16px 0;
    align-items: center; column-gap: 8px; row-gap: 0; background: var(--canvas); font-size: 14px }
  & .wn-inline-head button { min-height: 30px }
  & .wn-inline-head .wn-inline-title { min-height: 32px; font-size: 17px; line-height: 1.25; letter-spacing: -.01em }
  & .wn-inline-head > [data-plan] { font-size: 13px; white-space: nowrap; color: var(--muted); gap: 3px }
  & .wn-inline-head > [data-plan][data-attention] { font-weight: 650; color: var(--warning); padding-inline: 5px }
  & .wn-inline-head > [data-plan][data-attention=overdue] { color: var(--danger) }
  & .wn-inline-context { display: flex; grid-column: 1/-1; justify-content: space-between; align-items: center; gap: 6px }
  & .wn-inline-head .wn-inline-note { margin-left: auto; flex: none; max-width: 45%; font-size: 13px }
  & .wn-inline-note span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-inline-head .wn-inline-mine { grid-column: 1; font-size: 14px; gap: 6px }
  & .wn-inline-head .wn-row-news { padding: 0 5px; font-size: 13px; min-height: 27px }
  & button.wn-inline-doc { top: -32px; height: 29px; font-size: 13px; font-weight: 550; border-radius: 6px; gap: 5px }
  & .wn-inline-phase { gap: 3px; font-size: 14px; line-height: 1.3; color: var(--body) }
  & .wn-inline-phase.current { background: transparent; box-shadow: none; color: var(--accent) }
  & .wn-inline-phase small { font-size: 12px; color: var(--muted); white-space: nowrap }
  & .wn-inline-phase b { white-space: nowrap; text-align: center; line-height: 1.35; font-weight: 600; max-width: 100%;
    overflow: hidden; text-overflow: ellipsis }
  & .wn-inline-phase em { margin-right: 6px; font-size: 12px; font-style: normal; color: var(--muted); font-weight: 400 }
  & .wn-inline-phase.current em { color: var(--accent) }
  & .wn-inline-pin { height: 32px }
  & button.wn-out-of-time { position: absolute; display: inline-flex; padding-inline: 8px; height: 35px; top: -27px;
    font-size: 14px; color: var(--accent); border: 1px solid var(--accent-line); background: var(--paper); gap: 4px; border-radius: 8px }
  & .wn-out-of-time[data-outside=before] { left: 16px }
  & .wn-out-of-time[data-outside=after] { right: 16px }
}
@container (max-width: 600px) {
  /* Keep the viewport identical when switching from daily cells to a full lifecycle. */
  .wn .wn-calendar { height: 59px }
  .wn .wn-pop .wn-pop-title { height: 52px; padding-block: 4px }
  .wn .wn-pop .wn-pop-title .wn-ctl { width: 40px; height: 40px }
  .wn .wn-pop:not(.pop-index) { max-height: calc(100% - 70px) }
  .wn .pop-index .wn-index-title { padding-left: 52px }
  .wn .pop-index .wn-index-title .wn-ctl { width: 42px; height: 42px }
  .wn .wn-life.narrow .wn-life-heading { justify-content: flex-start; min-height: 54px; padding-block: 6px; gap: 6px; flex-wrap: nowrap }
  .wn .wn-life.narrow .wn-life-heading small { flex: none }
  .wn .wn-life.narrow .wn-life-heading strong { font-size: 16px }
  .wn .wn-life.narrow .wn-parent-axis { min-height: 112px }
  .wn .wn-life.narrow .wn-life-finish { top: 76px }
  .wn .wn-life.narrow .wn-life-material { top: 76px; min-height: 29px; font-size: 13px }
  .wn .wn-life.narrow .wn-life-run { min-height: 43px }
  .wn .wn-life.narrow .wn-life-work { font-size: 14px; min-height: 30px }
  .wn .wn-life.narrow .wn-life-caption strong { font-size: 15px }
  .wn .wn-life.narrow .wn-life-caption { padding-top: 16px; padding-bottom: 7px }
  .wn .wn-life.narrow .wn-life-stage { padding-bottom: 5px }
  .wn .wn-inspector:not(.wn-reader) .wn-pop-title { padding-left: 49px; padding-right: 8px; gap: 4px }
  .wn .wn-inspector:not(.wn-reader) .wn-pop-title .wn-shortcut { font-size: 0; gap: 0; width: 36px; min-height: 38px }
  .wn .wn-inspector:not(.wn-reader) .wn-pop-title .wn-shortcut svg { width: 17px; height: 17px }
}
@container (max-width: 440px) {
  /* A translated status and a source name need their own line on narrow
     screens. The two lines share the existing touch target. */
  .wn:lang(en) .wn-touch-lane .wn-assignment [data-mine-task] {
    display: grid; grid-template-columns: auto auto 1fr; column-gap: 4px; row-gap: 0;
    line-height: 1.15; font-size: 12px; justify-items: start }
  .wn:lang(en) .wn-touch-lane .wn-assignment i { grid-row: span 2 }
  .wn:lang(en) .wn-touch-lane .wn-assignment b { grid-column: 2/-1; max-width: 100%; min-width: 0 }
  .wn:lang(en) .wn-touch-lane .wn-inline-note span { white-space: normal; text-wrap: balance; text-align: end; line-height: 1.15 }
}
@container (max-width: 425px) {
  .wn .wn-head.wn-phone-head:has([data-exit-workspace]) { gap: 1px; padding-right: 4px; padding-left: 46px }
  .wn .wn-head.wn-phone-head:has([data-exit-workspace]) .wn-phone-title:not(.wn-scope-active) span { display: none }
}
@container (max-width: 350px) {
  .wn .wn-head.wn-phone-head button:not(.wn-phone-title) { min-width: 34px; gap: 1px; padding-inline: 1px }
  .wn .wn-head.wn-phone-head button b { padding-inline: 2px }
}
@container (max-width: 370px) {
  .wn .wn-head.wn-phone-head { gap: 1px; padding-right: 4px; padding-left: 46px }
  .wn .wn-head.wn-phone-head .wn-phone-title { font-size: 16px }
  .wn .wn-head.wn-phone-head .wn-phone-title:not(.wn-scope-active) span { display: none }
  .wn .wn-head.wn-phone-head .wn-phone-title.wn-scope-active { font-size: 12px; max-width: 112px; padding-inline: 6px }
  .wn .wn-head.wn-phone-head button { padding-inline: 2px; min-width: 38px }
  .wn .wn-compact-summary { padding-inline: 10px }
  .wn .wn-compact-summary .wn-totals { gap: 6px }
  .wn .wn-compact-summary .wn-totals button { font-size: 13px; gap: 2px }
  .wn:lang(en) .wn-compact-summary .wn-totals button { font-size: 12px }
  .wn .wn-inline.wn-touch-lane .wn-inline-head { padding-inline: 11px }
  .wn .wn-inline.wn-touch-lane .wn-inline-head .wn-inline-title { font-size: 16px }
  .wn .wn-inline.wn-touch-lane .wn-inline-head .wn-inline-mine { font-size: 13px }
  .wn .wn-inline.wn-touch-lane .wn-inline-note.wn-urgent > svg { display: none }
  .wn .wn-inline.wn-touch-lane .wn-assignment button { gap: 3px; font-size: 12px }
}
`;
