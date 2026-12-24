export const signalStyles = (fullMotion: string) => `
.wn {
  --date-height: 54px;
  --doc: light-dark(#415f9e,#aac3ff);
  --doc-bg: light-dark(#edf2fc,#253956);
  --rest: light-dark(#f2f5f8,#1b232d);
  --off: light-dark(#f3f0fa,#252035);
  --shift: light-dark(#944619,#ffb476);
  --workday: light-dark(#fdf6e8,#2c261c);
  font-family: 'Segoe UI','Microsoft YaHei UI','PingFang SC','Noto Sans CJK SC',sans-serif;
  & .wn-updated { background: transparent; padding: 0 10px; min-height: 30px; font-size: 13px; color: var(--body) }
  & .wn-updated[data-pending=true] { background: var(--accent-bg); color: var(--accent) }
  & .wn-updated b { margin-left: 0 }
  & .wn-summary-strip { display: flex; flex: none; align-items: center; justify-content: space-between;
    min-width: 0; height: 40px; gap: 14px; border-bottom: 1px solid var(--fine); padding: 0 20px;
    background: var(--paper); white-space: nowrap; font-size: 13px; font-weight: 500; color: var(--body) }
  & .wn-totals { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; align-items: center; padding-block: 2px }
  & .wn-totals button { flex: none; gap: 5px; height: 25px; padding: 0 9px; border-radius: 99px; font-size: 12.5px;
    background: var(--canvas); border: 1px solid var(--fine); color: var(--body) }
  & .wn-short-nodes { display: none }
  & .wn-totals button b { font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums }
  & .wn-totals .is-late { color: var(--danger); background: var(--red-bg); border-color: color-mix(in srgb, var(--danger) 22%, transparent) }
  & .wn-totals .is-due { color: var(--warning); background: var(--warn-bg); border-color: color-mix(in srgb, var(--warning) 24%, transparent) }
  & .wn-totals button { transition: background-color 115ms, color 115ms, border-color 115ms }
  & .wn-totals button:not(.is-late):not(.is-due) {
    position: relative; background: transparent; border-color: transparent; color: var(--muted);
    height: 24px; padding: 0 7px; border-radius: 6px; font-size: 12px; font-weight: 500 }
  & .wn-summary-strip:not(.wn-compact-summary) .wn-totals > :is(.is-late, .is-due, button:not(.is-late):not(.is-due)) + button:not(.is-late):not(.is-due) {
    margin-left: 3px }
  & .wn-summary-strip:not(.wn-compact-summary) .wn-totals > :is(.is-late, .is-due, button:not(.is-late):not(.is-due)) + button:not(.is-late):not(.is-due)::before {
    content: ''; position: absolute; left: -5px; top: 50%; transform: translateY(-50%);
    width: 1px; height: 12px; background: var(--line); pointer-events: none }
  & .wn-totals button:not(.is-late):not(.is-due):hover { background: var(--wash); border-color: transparent; color: var(--text) }
  & .wn-totals button:not(.is-late):not(.is-due) b { color: var(--body); font-size: 12.5px; font-weight: 600 }
  & .wn-totals button:not(.is-late):not(.is-due):hover b { color: var(--text) }
  & .wn-totals :is(.is-late,.is-due) b { font-weight: 650 }
  & .wn-totals .is-late:hover { background: var(--red-bg); border-color: var(--danger) }
  & .wn-totals .is-due:hover { background: var(--warn-bg); border-color: var(--warning) }
  & .wn-totals button.wn-digest-btn {
    gap: 5px; margin-left: auto; padding: 0 8px; color: var(--muted); font-size: 12.5px; font-weight: 450;
    background: transparent; border-color: transparent; box-shadow: none; white-space: nowrap }
  & .wn-totals button.wn-digest-btn::before { display: none }
  & .wn-totals button.wn-digest-btn svg { opacity: .7; transition: transform 120ms ease }
  & .wn-totals button.wn-digest-btn:hover { background: var(--wash); color: var(--text); border-color: transparent }
  & .wn-totals button.wn-digest-btn:hover svg { opacity: 1 }
  & .wn-totals button.wn-digest-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px }
  & .wn-recent { min-width: 0; flex: 0 1 auto; margin-left: auto; justify-content: flex-end; font-size: 12.5px; height: 28px; padding: 0 10px;
    border-radius: 99px; background: var(--canvas); border: 1px solid var(--fine); color: var(--body) }
  & .wn-recent:hover { background: var(--wash); border-color: var(--line) }
  & .wn-recent span { min-width: 0; overflow: hidden; text-overflow: ellipsis }
  & .wn-recent b, & .wn-recent svg { color: var(--accent) }
  & .wn-recent[data-unread=true] { color: var(--accent); font-weight: 600; background: var(--accent-bg); border-color: var(--accent-line) }
  & .wn-recent[data-unread=true] b { border-radius: 4px; padding: 2px 5px; background: var(--accent-bg) }
  & .wn-calendar, & .wn-index-title { height: var(--date-height) }
  & .wn-calendar { isolation: isolate; container-type: inline-size }
  & .wn-period { display: grid; pointer-events: auto; text-align: left; cursor: pointer; padding: 0 14px 0 13px; gap: 3px; height: 100%; align-content: center; font-weight: 600;
    border-right: 1px solid var(--fine); border-radius: 0; transition: background-color 115ms }
  & .wn-period:hover { background: var(--wash) }
  & .wn-period small { font-size: 12px; font-weight: 500 }
  & .wn-day-shade { position: absolute; pointer-events: none; inset-block: 0; z-index: -1; background: var(--rest) }
  & .wn-day-shade[data-calendar-kind=holiday] { background: var(--off) }
  & .wn-day-shade[data-calendar-kind=workday] { background: var(--workday) }
  & .wn-date { top: 4px; color: var(--body); font-size: 14px; font-weight: 600; padding-inline: 3px }
  & .wn-date.current { color: #fff; border-radius: 6px; font-size: 13px; padding: 1px 6px; font-weight: 650 }
  & .wn-date[data-reference-day=true] { color: var(--warning); background: var(--warn-bg); border-radius: 6px; padding: 1px 6px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warning) 32%, transparent), inset 0 -2px 0 var(--warning) }
  & .wn-day-value { position: absolute; top: 30px; transform: translateX(-50%); height: 23px; font-size: 12px;
    color: var(--muted); gap: 1px; border-radius: 4px; line-height: 1 }
  & .wn-day-value[data-has-plans=true]:hover { color: var(--accent) }
  & .wn-day-value[data-calendar-kind=holiday] { color: var(--purple); font-weight: 600 }
  & .wn-day-value[data-calendar-kind=workday] { color: var(--shift); font-weight: 600 }
  & .wn-range-value { position: absolute; top: 30px; height: 23px; gap: 4px; border-radius: 4px;
    overflow: hidden; color: var(--body); background: color-mix(in srgb,var(--accent) 7%,transparent);
    font-size: 12px; white-space: nowrap; line-height: 1; padding: 2px }
  & .wn-range-value b { color: var(--accent); font-weight: 650 }
  & .wn-period-back { align-self: flex-start; color: var(--accent); font-size: 13px; padding: 7px }
  & .wn-local-clock { font-weight: 650; color: var(--accent); font-variant-numeric: tabular-nums; white-space: nowrap; padding: 5px 7px }
  & .wn-hour.wn-now { color: var(--accent); font-weight: 700; font-variant-numeric: tabular-nums }
  & .wn-hour { top: 33px; font-size: 12px }
  & .wn-calendar:has(.wn-hour) .wn-date { top: 6px; height: 24px }
  & .wn-calendar:not(:has(.wn-day-value,.wn-hour,.wn-range-value)) .wn-date { top: 14px }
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
  & .wn-inline .wn-row-news { gap: 4px; border-radius: 4px; font-size: 12px; line-height: 21px;
    color: var(--accent); font-weight: 650 }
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
  & .wn-material[data-unread=false]:not(:hover,:focus-visible) > span,
  & .wn-shift.summary:not(:hover,:focus-visible) > span {
    background: color-mix(in srgb,var(--paper) 76%,transparent); box-shadow: none;
    color: var(--muted); font-weight: 500; font-size: 12px }
  & .wn-material .wn-fact-stem, & .wn-shift .wn-fact-stem { opacity: .3 }
  & .wn-material:hover .wn-fact-stem, & .wn-shift:hover .wn-fact-stem { opacity: .78 }
  & .wn-fact-stem { position: absolute; top: 50%; left: 50%; width: 1px; height: 1px; overflow: visible;
    pointer-events: none; stroke-width: 1; opacity: .38; transition: opacity 120ms ease }
  & .wn-pop.pop-updates { width: min(430px,calc(100% - 24px)); top: 56px }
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
  & .wn-signal-row[data-signal-tier=decision] { box-shadow: inset 3px 0 0 var(--accent); padding-left: 13px }
  & .wn-signal-row[data-signal-tier=decision] strong { font-weight: 680 }
  & .wn-signal-row[data-signal-tier=decision][data-unread=true] em { font-weight: 600 }
  & .wn-signal-row[data-signal-tier=decision]:has([data-attention=overdue]) { box-shadow: inset 3px 0 0 var(--danger) }
  & .wn-signal-row[data-signal-tier=trail] { padding-block: 8px }
  & .wn-signal-row[data-signal-tier=trail] strong { font-size: 13.5px; font-weight: 560; color: var(--body) }
  & .wn-signal-row[data-signal-tier=trail] > span { gap: 2px }
  & .wn-signal-row[data-signal-tier=trail] em { background: var(--wash); color: var(--muted) }
  & .wn-day-caption, & .wn-version, & .wn-edition { display: flex; align-items: center; gap: 8px;
    flex-wrap: wrap; padding: 8px; font-size: 13px; color: var(--body) }
  & .wn-day-caption button, & .wn-version b { color: var(--accent); font-weight: 650 }
  & .wn-version { padding-inline: 0; font-size: 14px }
  & .wn-edition { background: var(--doc-bg); color: var(--doc); font-size: 14px; justify-content: flex-start }
  & .wn-edition[data-newer=true] { background: var(--accent-bg); color: var(--accent) }
  & .wn-moment-content time, & .wn-inline .wn-inline-phase small { font-size: 12px }
  & .wn-inline .wn-inline-head .wn-urgent { color: var(--warning); font-weight: 650 }
}
@keyframes wn-arrived { 0%,36% { background-color: color-mix(in srgb, var(--accent) 9%, transparent) } 100% { background-color: transparent } }
@keyframes wn-follow { 50% { box-shadow: 0 0 0 4px color-mix(in srgb,var(--accent) 18%,transparent) } }
.wn [data-attention] { --notice: var(--warning); border-radius: 4px }
.wn [data-attention=overdue] { --notice: var(--danger) }
.wn [data-attention=complete] { --notice: var(--accent) }
.wn .wn-life [data-attention] { color: var(--notice); font-weight: 650 }
@keyframes wn-attention {
  0%,65%,100% { box-shadow: 0 0 0 0 transparent }
  23%,39% { box-shadow: 0 0 0 1px color-mix(in srgb,var(--notice) 45%,transparent),
    0 0 0 5px color-mix(in srgb,var(--notice) 18%,transparent) }
}
@media ${fullMotion} {
  .wn .wn-entry[data-arrival=true], .wn .wn-inline[data-arrival=true] .wn-inline-head { animation: wn-arrived 1700ms ease-out 2 }
  .wn .wn-label[data-arrival=true] > span { animation: wn-follow 1100ms ease-in-out 3 }
  .wn[data-motion=true] [data-attention-visible] { animation: wn-attention 3600ms ease-in-out infinite }
  .wn[data-motion=true] [data-attention-visible][data-attention=overdue] { animation-delay: -800ms }
  .wn[data-motion=true] [data-attention-visible][data-attention=complete] { animation-delay: -1900ms }
  .wn[data-motion=true] :is(.wn-stage,.wn-inline-phase) [data-attention-visible] { animation-delay: -1400ms }
}
@container (max-width: 1200px) {
  .wn .wn-summary-strip { padding: 0 12px; gap: 10px }
  .wn .wn-totals { gap: 6px }
  .wn .wn-recent { max-width: 32% }
  .wn .wn-head .wn-search { width: 34px; background: none; border: 0; padding: 0 }
  .wn .wn-head .wn-search :is(span,kbd) { display: none }
}
@container (max-width: 900px) {
  .wn .wn-recent { display: none }
  .wn .wn-totals { gap: 6px }
  .wn .wn-summary-strip { height: 38px; padding-inline: 10px }
}
@container (max-width: 709px) {
  .wn .wn-period { display: none }
  .wn .wn-date { font-size: 12px }
}
@container (max-width: 650px) {
  .wn .wn-head .wn-updated { font-size: 12px; padding: 4px; gap: 3px }
  .wn .wn-head .wn-updated svg, .wn .wn-head .wn-updated b span { display: none }
  .wn .wn-head .wn-updated b { font-weight: 700 }
  .wn .wn-totals { gap: 5px }
  .wn .wn-totals button { font-size: 12px; gap: 3px; padding: 0 7px }
  .wn .wn-totals button b { font-size: 12.5px }
  .wn .wn-summary-strip .wn-totals > button + button { margin-left: 0 }
  .wn .wn-summary-strip .wn-totals > button + button::before { display: none }
}
.wn .wn-inline .wn-inline-name { display: flex; align-items: center; min-width: 0; gap: 5px }
.wn .wn-inline .wn-row-news { background: var(--accent-bg); gap: 2px; padding: 0 4px; flex: none }
.wn .wn-inline button.wn-inline-doc { position: absolute; transform: translate(-50%,-50%); top: -25px; height: 21px;
  color: var(--doc); background: var(--doc-bg); font-size: 12px; font-weight: 550; white-space: nowrap; gap: 3px; border-radius: 4px }
.wn .wn-inline button.wn-inline-doc[data-unread=true] { box-shadow: inset 0 0 0 1.5px var(--accent) }
.wn .wn-inline .wn-inline-head { top: calc(var(--ceiling) - 1px) }
@container (max-width: 600px) {
  .wn .wn-totals { gap: 4px }
  .wn .wn-totals button { padding: 0 6px }
  .wn .wn-date, .wn .wn-date.current { padding-inline: 2px; font-size: 12.5px }
}
.wn .wn-head .wn-play, .wn .wn-info .wn-play {
  display: inline-flex; color: var(--accent); border: 1px solid transparent; font-size: 13px; font-weight: 550;
  padding: 0 11px; height: 30px; gap: 5px; flex: none; border-radius: 99px;
  background: color-mix(in srgb, var(--accent) 9%, var(--paper)) }
.wn .wn-head .wn-play:hover, .wn .wn-info .wn-play:hover { background: var(--accent-bg); border-color: var(--accent-line) }
.wn .wn-play[data-playing=true] { background: var(--accent-bg); border-color: var(--accent-line) }
.wn .wn-head .wn-updated b { display: inline; font-size: 13px }
.wn[data-motion=false] :is(.wn-entry,.wn-inline-head,.wn-label>span,[data-row-news],.is-live small i,.is-live .wn-location i) { animation: none!important }
.wn .wn-day-caption button { padding: 4px; min-height: 28px }
.wn .wn-signal-row small { font-size: 13px }
.wn .wn-entry .wn-commitments { flex-wrap: wrap; gap: 3px }
.wn .wn-commitments .wn-deadline[data-node-alert] { white-space: nowrap; font-size: 13px }
@container (max-width: 1320px) {
  .wn .wn-head .wn-search { width: 34px; justify-content: center; background: none; padding: 0; border: none }
  .wn .wn-head .wn-search :is(span,kbd) { display: none }
}
@container (max-width: 1060px) {
  .wn .wn-head .wn-play { display: none }
}
@container (max-width: 380px) {
  .wn .wn-full-nodes { display: none }
  .wn .wn-short-nodes { display: inline }
  .wn .wn-totals { gap: 3px }
  .wn .wn-totals button { padding: 0 4px; font-size: 11.5px; gap: 2px }
  .wn .wn-summary-strip { padding-inline: 5px }
  .wn .wn-head .wn-updated { padding: 2px }
}
.wn .wn-away { white-space: nowrap; flex: none; gap: 5px; color: var(--accent); font-size: 12.5px; font-weight: 600;
  height: 26px; padding: 0 10px; line-height: 24px; border-radius: 99px; background: var(--accent-bg);
  border: 1px solid var(--accent-line) }
.wn .wn-away:hover { background: color-mix(in srgb, var(--accent) 16%, var(--paper)) }
.wn .wn-activity-scope { display: flex; align-items: center; gap: 4px; padding: 0 }
.wn .wn-activity-scope button { font-size: 14px; min-height: 36px; padding: 0 9px; white-space: nowrap; color: var(--body) }
.wn .wn-activity-scope button[aria-pressed=true] { font-weight: 600; color: var(--accent); background: var(--accent-bg) }
.wn .wn-signal-row .wn-record-context { color: var(--blue); font-size: 13px }
.wn .wn-mine-updates { display: flex; margin: 10px 12px; width: calc(100% - 24px); justify-content: space-between;
  color: var(--accent); background: var(--accent-bg); padding: 11px 12px; font-size: 14px }
.wn .wn-mine-updates small { display: block; font-size: 13px; margin-top: 4px; color: var(--body); overflow-wrap: anywhere }
.wn .wn-source-line { display: flex; align-items: center; border-bottom: 1px solid var(--fine) }
.wn .wn-source-line .wn-signal-row { min-width: 0; flex: 1; border-bottom: none }
.wn .wn-source-line .wn-signal-row > span { min-width: 0 }
.wn .wn-find-reading { flex-direction: column; flex: none; gap: 3px; font-size: 12px; font-weight: 600;
  color: var(--accent); padding: 6px; width: 44px; min-height: 44px }
@container (max-width: 780px) {
  .wn .wn-away { display: none }
}
.wn .wn-life-material { position: absolute; top: 104px; height: 24px; transform: translateX(-50%);
  border-radius: 7px; color: var(--text); background: color-mix(in srgb, var(--paper) 94%, transparent);
  gap: 5px; font-size: 12px; font-weight: 560; padding: 0 8px; font-variant-numeric: tabular-nums;
  border: 1px solid color-mix(in srgb, var(--doc) 30%, var(--line));
  box-shadow: inset 2.5px 0 0 var(--doc), 0 1px 4px rgba(15,23,42,.12);
  transition: border-color .14s ease, background-color .14s ease, color .14s ease }
.wn .wn-life-material svg { color: var(--doc); flex: none }
.wn .wn-life-material[data-kind=change] { border-color: color-mix(in srgb, var(--shift) 34%, var(--line));
  box-shadow: inset 2.5px 0 0 var(--shift), 0 1px 4px rgba(15,23,42,.12) }
.wn .wn-life-material[data-kind=change] svg { color: var(--shift) }
.wn .wn-life-material[data-unread=true] { border-color: var(--accent); box-shadow: inset 2.5px 0 0 var(--accent), 0 1px 5px rgba(15,23,42,.16) }
.wn .wn-life-material span { white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis }
.wn .wn-life-material b { padding-left: 5px; border-left: 1px solid var(--fine); color: var(--muted); font-weight: 600 }
.wn .wn-life.narrow .wn-life-material { top: 66px; height: 24px; font-size: 11.5px }
.wn .wn-life-material:hover { color: var(--accent); border-color: var(--accent-line); background: var(--paper) }
.wn .wn-life-material:hover svg { color: var(--accent) }
@keyframes wn-inline-attention {
  0%,65%,100% { background-color: transparent }
  23%,39% { background-color: color-mix(in srgb,var(--notice) 16%,transparent) }
}
@media ${fullMotion} {
  .wn[data-motion=true] .wn-totals[data-scoped=true] [data-attention-visible] { animation-name: wn-inline-attention }
}
.wn .wn-entry-main .wn-test-alert { display: inline-block; color: var(--warning); font-weight: 600; text-wrap: balance }
.wn .wn-entry-main [data-current] small { text-wrap: pretty }
.wn .wn-totals[data-scoped=true] button { font-weight: 600 }
.wn .wn-totals[data-scoped=true] .is-late { background: var(--red-bg) }
.wn .wn-totals[data-scoped=true] .is-due { background: var(--warn-bg) }
.wn .wn-label.wn-located > span, .wn .wn-inline button.wn-located {
  display: inline-flex; align-items: center; gap: 5px; padding: 4px 7px; color: var(--accent);
  font-weight: 650; border-radius: 5px; background: var(--accent-bg); box-shadow: inset 0 0 0 1px var(--accent);
  white-space: nowrap; text-shadow: none }
.wn .wn-located { color: var(--accent) }
.wn .wn-label.wn-located > span, .wn .wn-inline .wn-located > span { overflow: hidden; text-overflow: ellipsis; max-width: 100% }
.wn .pop-updates .wn-pop-title { height: 50px; z-index: 2 }
.wn .wn-record-bar { position: sticky; top: 50px; z-index: 1; padding: 6px 6px 2px; background: var(--paper);
  border-bottom: 1px solid var(--line); font-size: 13px; color: var(--muted) }
.wn .wn-record-bar label, .wn .wn-record-bar > div { display: flex; align-items: center; gap: 4px }
.wn .wn-record-bar label { border-radius: 8px; border: 1px solid var(--line); padding: 0 9px; gap: 8px }
.wn .wn-record-bar label:focus-within { border-color: var(--accent) }
.wn .wn-record-bar input { min-width: 0; flex: 1; font-size: 15px; color: var(--text); height: 34px; padding: 2px }
.wn .wn-record-bar [role=status] { margin-right: auto; font-variant-numeric: tabular-nums }
.wn .wn-record-bar > div { min-height: 33px }
.wn .wn-record-bar button { min-width: 32px; min-height: 32px; color: var(--accent); font-weight: 600; padding: 0 3px }
.wn .wn-record-bar input:focus-visible { outline: none }
.wn .wn-record-bar label:focus-within { outline: 2px solid var(--accent); outline-offset: 1px }
.wn .wn-record-bar .wn-record-groups { flex-wrap: wrap; gap: 3px; padding-top: 4px }
.wn .wn-record-groups button { font-size: 13px; gap: 3px; min-height: 29px; padding-inline: 5px; color: var(--body) }
.wn .wn-record-groups button[aria-pressed=true] { background: var(--accent-bg); color: var(--accent) }
.wn .wn-record-bar button[aria-disabled=true] { color: var(--muted); opacity: .55; cursor: default }
.wn .wn-record-window .wn-signal-row, .wn .wn-record-window .wn-find-reading { scroll-margin-top: 177px }
.wn .wn-record-window:has(.wn-record-bar) h3 { margin-top: 12px }
`;
