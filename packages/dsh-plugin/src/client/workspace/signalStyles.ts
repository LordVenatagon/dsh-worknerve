export const signalStyles = `
.wn {
  --date-height: 57px;
  --doc: light-dark(#415f9e,#aac3ff);
  --doc-bg: light-dark(#edf2fc,#253956);
  --rest: light-dark(#eef3f8,#222f3e);
  --off: light-dark(#efebfa,#372f48);
  --shift: light-dark(#944619,#ffb476);
  --workday: light-dark(#fff6e6,#3b3528);
  font-family: 'Segoe UI','Microsoft YaHei UI','PingFang SC','Noto Sans CJK SC',sans-serif;
  & .wn-updated { background: transparent; padding: 6px 9px; font-size: 14px; color: var(--body) }
  & .wn-updated[data-pending=true] { background: var(--accent-bg); color: var(--accent) }
  & .wn-updated b { margin-left: 0 }
  & .wn-summary-strip { display: flex; flex: none; align-items: center; justify-content: space-between;
    min-width: 0; height: 39px; gap: 16px; border-bottom: 1px solid var(--line); padding: 0 20px;
    background: var(--paper); white-space: nowrap; font-size: 13px; font-weight: 500; color: var(--body) }
  & .wn-totals { display: flex; gap: 17px; overflow-x: auto; scrollbar-width: none; align-items: center }
  & .wn-totals button { flex: none; gap: 7px; height: 31px; padding: 0 3px }
  & .wn-totals button b { font-size: 16px; font-weight: 650 }
  & .wn-totals .is-late { color: var(--danger) }
  & .wn-totals .is-due { color: var(--warning) }
  & .wn-recent { min-width: 0; flex: 1; justify-content: flex-end; font-size: 13px; height: 30px; color: var(--body) }
  & .wn-recent span { min-width: 0; overflow: hidden; text-overflow: ellipsis }
  & .wn-recent b, & .wn-recent svg { color: var(--accent) }
  & .wn-recent[data-unread=true] { color: var(--accent); font-weight: 600 }
  & .wn-recent[data-unread=true] b { border-radius: 4px; padding: 2px 5px; background: var(--accent-bg) }
  & .wn-calendar, & .wn-index-title { height: var(--date-height) }
  & .wn-calendar { isolation: isolate; container-type: inline-size }
  & .wn-period { display: grid; padding: 0 9px; gap: 4px; height: 100%; align-content: center; font-weight: 600 }
  & .wn-period small { font-size: 12px; font-weight: 500 }
  & .wn-day-shade { position: absolute; pointer-events: none; inset-block: 0; z-index: -1; background: var(--rest) }
  & .wn-day-shade[data-calendar-kind=holiday] { background: var(--off) }
  & .wn-day-shade[data-calendar-kind=workday] { background: var(--workday) }
  & .wn-date { top: 4px; color: var(--body); font-size: 14px; font-weight: 600; padding-inline: 3px }
  & .wn-date.current { color: var(--paper); border-radius: 6px; font-size: 13px; padding-inline: 4px }
  & .wn-day-value { position: absolute; top: 30px; transform: translateX(-50%); height: 23px; font-size: 12px;
    color: var(--muted); gap: 1px; border-radius: 4px; line-height: 1 }
  & .wn-day-value[data-has-plans=true] { color: var(--accent); font-weight: 650 }
  & .wn-day-value[data-calendar-kind=holiday] { color: var(--purple); font-weight: 700 }
  & .wn-day-value[data-calendar-kind=workday] { color: var(--shift); font-weight: 650 }
  & .wn-hour { top: 33px; font-size: 12px }
  & .wn-calendar:has(.wn-hour) .wn-date { top: 6px; height: 24px }
  & .wn-calendar:not(:has(.wn-day-value,.wn-hour)) .wn-date { top: 14px }
  & .wn-index-title { font-size: 13px }
  & .wn-aligned:not(.wn-index-wide) .wn-entry { gap: 3px; padding-right: 10px }
  & .wn-aligned .wn-entry-main { gap: 4px }
  & .wn-aligned .wn-entry-main strong { font-weight: 650; font-size: 16px; color: var(--text) }
  & .wn-aligned .wn-entry-main small { font-size: 13px; line-height: 1.35 }
  & .wn-index-wide .wn-entry-main { gap: 1px }
  & .wn-index-wide .wn-entry-main strong { font-size: 13px; font-weight: 600 }
  & .wn-index-wide .wn-entry-main small { font-size: 12px }
  & .wn-commitments { display: flex; gap: 6px; align-items: center }
  & .wn-entry-main .wn-deadline { color: var(--body); font-size: 13px; line-height: 21px; border-radius: 4px }
  & .wn-deadline:is([data-tone=soon],[data-tone=today],[data-tone=overdue]) {
    color: var(--warning); font-weight: 650; padding: 1px 6px; background: var(--warn-bg); font-size: 14px }
  & .wn-deadline[data-tone=overdue] { color: var(--danger); background: var(--red-bg) }
  & .wn-deadline[data-tone=change] { color: var(--shift); font-weight: 600 }
  & .wn-stage[data-due-node=overdue] small, & .wn-inline .wn-inline-phase[data-due-node=overdue] small {
    color: var(--danger); font-weight: 650 }
  & .wn-stage:is([data-due-node=today],[data-due-node=soon]) small,
  & .wn-inline :is([data-due-node=today],[data-due-node=soon]) small { color: var(--warning); font-weight: 650 }
  & .wn-stage.state-current b { font-weight: 700; font-size: 16px }
  & .wn-stage.state-next b, & .wn-my-work-text b { font-size: 14px; font-weight: 650 }
  & .wn-row-links { display: flex; gap: 11px; grid-column: 1/-1; padding-left: 12px }
  & .wn-row-links button, & .wn-inline .wn-row-news { gap: 4px; border-radius: 4px; font-size: 12px;
    color: var(--doc); line-height: 21px; font-weight: 500 }
  & .wn-row-links button[data-row-news], & .wn-inline .wn-row-news { color: var(--accent); font-weight: 650 }
  & .wn-entry[data-pending=true] { box-shadow: inset 3px 0 var(--accent) }
  & .wn-delivery > span { display: inline-flex; align-items: center; gap: 4px }
  & .wn-delivery:is(.wn-danger,.wn-soon) > span { padding: 3px 6px; border-radius: 5px;
    color: var(--warning); background: var(--warn-bg); text-shadow: none; font-weight: 650 }
  & .wn-delivery.wn-danger > span { color: var(--danger); background: var(--red-bg) }
  & .wn-material, & .wn-shift { text-shadow: none; cursor: pointer; gap: 0; color: var(--doc) }
  & .wn-material > span, & .wn-shift.summary > span, & .wn-shift > span { display: inline-flex; align-items: center;
    padding: 3px 6px; gap: 4px; border-radius: 5px; color: var(--doc); background: var(--doc-bg);
    font-size: 13px; font-weight: 600; border: none; box-shadow: inset 0 0 0 1px color-mix(in srgb,currentColor 16%,transparent) }
  & .wn-material small { color: inherit; font-size: 12px; font-weight: 500 }
  & .wn-material em { font-style: normal; font-weight: 650; padding-left: 4px; border-left: 1px solid var(--line) }
  & .wn-material[data-unread=true] > span { box-shadow: inset 0 0 0 2px var(--accent) }
  & .wn-shift[data-later=true], & .wn-shift[data-later=true] > span { color: var(--shift); background: var(--warn-bg) }
  & .wn-shift[data-later=true] { background: none }
  & .wn-fact-stem { position: absolute; top: 50%; left: 50%; width: 1px; height: 1px; overflow: visible;
    pointer-events: none; stroke-width: 1.1; opacity: .78 }
  & .wn-pop.pop-updates { width: min(430px,calc(100% - 24px)); top: 57px }
  & .pop-updates .wn-pop-title { position: sticky; top: 0; z-index: 1; background: var(--paper); color: var(--text); font-size: 16px }
  & .wn-signal-list { display: flex; flex-direction: column; padding: 4px 10px 12px }
  & .wn-signal-list h3 { margin: 10px 9px 5px; color: var(--muted); font-size: 13px }
  & .wn-signal-list p { padding: 13px 9px 3px; font-size: 13px; color: var(--muted) }
  & .wn-signal-row { width: 100%; justify-content: flex-start; align-items: flex-start; text-align: left;
    gap: 12px; padding: 11px 10px; color: var(--body); overflow-wrap: anywhere; border-bottom: 1px solid var(--fine) }
  & .wn-signal-row > span { display: grid; flex: 1; gap: 4px; font-size: 14px }
  & .wn-signal-row strong { color: var(--text); font-size: 15px; font-weight: 650 }
  & .wn-signal-row em { background: var(--accent-bg); color: var(--accent); padding: 2px 6px;
    font-size: 12px; border-radius: 4px; font-style: normal; margin-inline-start: 8px; white-space: nowrap }
  & .wn-signal-row svg { margin-top: 3px; color: var(--muted) }
  & .wn-signal-row[data-tone=overdue] strong { color: var(--danger) }
  & .wn-signal-row:is([data-tone=today],[data-tone=soon]) strong { color: var(--warning) }
  & .wn-signal-row[data-unread=true] svg { color: var(--accent) }
  & .wn-day-caption, & .wn-version, & .wn-edition { display: flex; align-items: center; gap: 8px;
    flex-wrap: wrap; padding: 8px; font-size: 13px; color: var(--body) }
  & .wn-day-caption button, & .wn-version b { color: var(--accent); font-weight: 650 }
  & .wn-version { padding-inline: 0; font-size: 14px }
  & .wn-edition { background: var(--doc-bg); color: var(--doc); font-size: 14px; justify-content: flex-start }
  & .wn-edition[data-newer=true] { background: var(--accent-bg); color: var(--accent) }
  & .wn-moment-content time, & .wn-inline .wn-inline-phase small { font-size: 12px }
  & .wn-inline .wn-inline-head .wn-urgent { color: var(--warning); font-weight: 650 }
}
@keyframes wn-arrived { 0%,36% { background-color: var(--accent-bg) } 100% { background-color: transparent } }
@keyframes wn-follow { 50% { box-shadow: 0 0 0 4px color-mix(in srgb,var(--accent) 18%,transparent) } }
@media (prefers-reduced-motion:no-preference) {
  .wn .wn-entry[data-arrival=true], .wn .wn-inline[data-arrival=true] .wn-inline-head { animation: wn-arrived 1700ms ease-out 2 }
  .wn .wn-label[data-arrival=true] > span { animation: wn-follow 1100ms ease-in-out 3 }
  .wn .wn-entry[data-complete=true] [data-row-news] { animation: wn-follow 3200ms ease-in-out infinite }
}
@container (max-width: 1200px) {
  .wn .wn-summary-strip { padding: 0 12px; gap: 10px }
  .wn .wn-totals { gap: 12px }
  .wn .wn-recent { max-width: 32% }
  .wn .wn-head .wn-search { width: 34px; background: none; border: 0; padding: 0 }
  .wn .wn-head .wn-search :is(span,kbd) { display: none }
}
@container (max-width: 900px) {
  .wn .wn-recent { display: none }
  .wn .wn-totals { gap: 14px }
  .wn .wn-summary-strip { height: 35px; padding-inline: 10px }
}
@container (max-width: 709px) {
  .wn .wn-period { display: none }
  .wn .wn-date { font-size: 12px }
}
@container (max-width: 650px) {
  .wn .wn-head .wn-updated { font-size: 12px; padding: 4px; gap: 3px }
  .wn .wn-head .wn-updated svg, .wn .wn-head .wn-updated b span { display: none }
  .wn .wn-head .wn-updated b { font-weight: 700 }
  .wn .wn-totals { gap: 9px }
  .wn .wn-totals button { font-size: 12px; gap: 3px }
  .wn .wn-totals button b { font-size: 14px }
}
.wn .wn-inline .wn-inline-name { display: flex; align-items: center; min-width: 0; gap: 5px }
.wn .wn-inline .wn-row-news { background: var(--accent-bg); gap: 2px; padding: 0 4px; flex: none }
.wn .wn-inline button.wn-inline-doc { position: absolute; transform: translate(-50%,-50%); top: -25px; height: 21px;
  color: var(--doc); background: var(--doc-bg); font-size: 12px; font-weight: 550; white-space: nowrap; gap: 3px; border-radius: 4px }
.wn .wn-inline button.wn-inline-doc[data-unread=true] { box-shadow: inset 0 0 0 1.5px var(--accent) }
.wn .wn-inline .wn-inline-head { top: calc(var(--ceiling) - 1px) }
@container (max-width: 600px) {
  .wn .wn-totals { gap: 7px }
  .wn .wn-totals button { padding: 0 1px }
  .wn .wn-date, .wn .wn-date.current { padding-inline: 2px; font-size: 12.5px }
}
`;
