// A document is a reading destination. The calendar stays mounted below it.
export const readingStyles = (fullMotion: string) => `
.wn .wn-reading-space {
  position: absolute; inset: 0; z-index: 17; background: rgb(15 23 42 / .34); backdrop-filter: blur(3px);
  display: grid; place-items: center; padding: clamp(16px,4vh,54px) 32px;
  grid-template: minmax(0,1fr) / minmax(0,1fr); overscroll-behavior: contain;
}
.wn .wn-picker.wn-inspector {
  position: relative; inset: auto; width: min(100%,570px); min-height: 0; max-height: 88%;
  border: 1px solid var(--line); border-radius: 18px; box-shadow: var(--shadow);
  & .wn-pop-title { padding: 8px 15px 8px 20px; min-height: 56px; font-size: 16px; font-weight: 620; flex: none }
  & .wn-pop-title .wn-ctl { width: 40px; height: 40px }
  & .wn-reading { gap: 12px; padding: 14px 22px 22px; touch-action: pan-y pinch-zoom }
  & .wn-doc-origin { min-height: 30px; color: var(--muted); gap: 4px; font-size: 14px; line-height: 1.5; align-self: start }
  & .wn-doc-origin:hover { color: var(--accent) }
  & .wn-group { padding: 0; border-top: 0 }
  & .wn-item { min-height: 66px; gap: 12px; padding: 10px 4px }
  & .wn-item > svg:first-child { color: var(--doc) }
  & .wn-item strong { font-size: 16px; line-height: 1.5 }
  & .wn-item small { font-size: 13px; line-height: 1.55; text-wrap: pretty }
}
.wn [data-mp-inspector=evidence] .wn-reading {
  & h2 { text-wrap: balance }
  & .wn-proof-label { color: var(--accent); margin-right: 10px; font-size: 13px }
  & .wn-fact { grid-template-columns: clamp(70px,21cqi,96px) minmax(0,1fr); font-size: 14px }
}
.wn .wn-trails { display: grid; gap: 10px }
.wn .wn-paper .wn-trails { margin-top: 19px }
.wn .wn-source-trail {
  display: flex; flex-direction: column; align-items: stretch; text-align: left; padding: 13px 15px;
  min-width: 0; width: 100%; gap: 5px; background: var(--canvas); border: 1px solid var(--line);
  border-radius: 10px; color: var(--body); font-size: 14px; line-height: 1.5; overflow-wrap: anywhere;
  &:hover, &:focus-visible { border-color: var(--accent-line); background: var(--soft) }
  & .wn-trail-title, & .wn-trail-open { display: flex; align-items: center; gap: 5px 10px; flex-wrap: wrap }
  & strong { font-size: 15px; color: var(--text) }
  & .wn-trail-title { justify-content: space-between }
  & small { color: var(--muted); font-size: 13px }
  & .wn-trail-warning { color: var(--warning); font-size: 13px; font-weight: 600 }
  & .wn-trail-open { color: var(--accent); font-weight: 600; padding-top: 3px }
  & .wn-trail-open svg:last-child { margin-left: auto }
}
.wn .wn-reader.wn-inspector {
  position: relative; inset: auto; width: min(100%,928px); height: 100%; min-height: 0;
  max-height: 1080px; border: 1px solid var(--line); border-radius: 18px; box-shadow: var(--shadow);
  background: var(--paper); color: var(--text); overflow: hidden;
  & .wn-pop-title { flex: none; padding: 0 18px 0 24px; height: 59px; gap: 9px; font-size: 15px; font-weight: 600 }
  & .wn-pop-title > svg { color: var(--doc) }
  & .wn-shortcut { gap: 6px; min-height: 36px; padding-inline: 9px; font-size: 13px; color: var(--muted); font-weight: 500 }
  & .wn-shortcut[aria-pressed=true] { background: var(--accent-bg); color: var(--accent) }
  & .wn-pop-title .wn-ctl { width: 38px; height: 38px }
  & .wn-reading { display: block; overflow-anchor: none; padding: 0; flex: 1; min-height: 0; scrollbar-gutter: stable both-edges; touch-action: pan-y pinch-zoom }
  & .wn-reading:focus-visible { outline: 2px solid var(--accent); outline-offset: -3px }
  & .wn-paper { margin: 0 auto; padding: clamp(34px,5vh,70px) 0 44px; width: min(666px,calc(100% - 94px));
    text-align: start; color: var(--text); font-size: 17px; line-height: 1.94 }
  & .wn-doc-origin { color: var(--muted); font-size: 14px; gap: 4px; line-height: 1.5; min-height: 30px }
  & .wn-doc-origin:hover { color: var(--accent) }
  & .wn-paper h2 { margin: 8px 0 9px; font-size: 30px; font-weight: 680; letter-spacing: -.018em; line-height: 1.38 }
  & .wn-version { flex-wrap: wrap; padding: 0; gap: 8px 13px; color: var(--muted); line-height: 1.55; font-size: 14px }
  & .wn-version b { font-size: 14px; color: var(--doc); background: var(--doc-bg); border-radius: 5px; padding: 1px 7px }
  & .wn-version .wn-locate { display: inline-flex; gap: 5px; font-size: 13px; height: 32px; padding: 0 5px; background: transparent }
  & .wn-doc-kind, & .wn-pop-title button { flex: none }
  & .wn-version-switch { display: flex; min-width: 0; align-items: center;
    gap: 6px; overflow: auto; height: 38px; scrollbar-width: none }
  & .wn-edition { white-space: nowrap; font-size: 14px; font-weight: 600; padding: 6px 9px; gap: 4px; border-radius: 6px }
  & .wn-doc-nav { flex: none; margin: 0; padding: 9px 24px; border: 0; border-bottom: 1px solid var(--line); border-radius: 0 }
  & .wn-doc-nav button { height: 32px }
  & .wn-doc { border-top: 1px solid var(--line); margin-top: 24px; padding-top: 25px; font: inherit;
    letter-spacing: .012em; color: var(--text); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; cursor: text }
  & .wn-doc[data-body=false] { color: var(--muted); padding-bottom: 14px }
  & .wn-doc-references { margin-top: 36px; display: grid; gap: 15px; font-size: 14px; line-height: 1.6 }
  & .wn-doc-references > small { color: var(--muted); font-size: 13px; margin-top: 12px }
  & .wn-spot-reason { background: var(--canvas); border: 1px solid var(--fine); border-left: 3px solid var(--accent);
    color: var(--body); padding: 15px 18px; line-height: 1.7; font-size: 14px }
  & .wn-spot-reason button { color: var(--accent); display: flex }
}
/* Docked: beside the task and map, below the header/summary chrome so top navigation stays reachable. */
.wn .wn-reading-space[data-docked=true] {
  inset: 88px 0 0 0; background: transparent; backdrop-filter: none; justify-items: end; align-items: stretch;
  padding: 0 12px 44px 0; pointer-events: auto;
  & .wn-reader.wn-inspector {
    width: min(54vw,680px); width: min(54cqi,680px); height: 100%; max-height: none; border-radius: 14px;
    box-shadow: -8px 0 32px rgb(15 23 42 / .14), var(--shadow);
  }
  & .wn-reader.wn-inspector .wn-paper { width: min(580px,calc(100% - 52px)); padding: 24px 0 36px; font-size: 15.5px; line-height: 1.82 }
  & .wn-reader.wn-inspector .wn-paper h2 { font-size: 24px }
  & .wn-reader.wn-inspector .wn-pop-title { padding-left: 18px }
  & .wn-reader.wn-inspector .wn-doc-nav { padding: 8px 18px }
}
@container (max-width: 780px) {
  .wn .wn-reading-space { padding: 0; align-items: stretch }
  .wn .wn-reading-space[data-docked=true] { background: rgb(15 23 42 / .34); justify-items: stretch }
  .wn .wn-reading-space[data-docked=true] .wn-reader.wn-inspector { width: 100%; border-radius: 0 }
  .wn .wn-reading-space[data-docked=true] .wn-reader.wn-inspector .wn-paper {
    width: min(605px,calc(100% - 42px)); padding-top: 24px; padding-bottom: 52px; font-size: 17px; line-height: 1.88 }
  .wn .wn-picker.wn-inspector { align-self: end; max-height: 82%; width: 100%; border: none; border-radius: 18px 18px 0 0 }
  .wn .wn-picker.wn-inspector .wn-reading { padding: 12px 18px max(22px,env(safe-area-inset-bottom)) }
  .wn .wn-reader.wn-inspector {
    max-height: none; border-radius: 0; border: none;
    & .wn-pop-title { padding: 0 10px 0 48px; height: 55px; gap: 5px; font-size: 14px }
    & .wn-pop-title > svg { display: none }
    & .wn-shortcut { width: 39px; height: 40px; padding: 0; gap: 0; font-size: 0 }
    & .wn-shortcut svg { width: 18px; height: 18px }
    & .wn-doc-kind:has(+ .wn-version-switch) { display: none }
    & .wn-version-switch { height: 42px }
    & .wn-edition { min-height: 38px; padding-inline: 4px; font-size: 13px }
    & .wn-doc-nav { padding: 8px 16px }
    & .wn-paper { width: min(605px,calc(100% - 42px)); padding-top: 24px; padding-bottom: 52px; font-size: 17px; line-height: 1.88 }
    & .wn-paper h2 { margin: 6px 0 11px; font-size: 24px }
    & .wn-version { font-size: 13px; column-gap: 8px }
    & .wn-version .wn-locate { padding: 0 2px; gap: 3px }
    & .wn-doc { padding-top: 19px; margin-top: 15px }
    & .wn-doc-origin { font-size: 13px }
  }
}
@container (max-width: 370px) {
  .wn .wn-reader.wn-inspector .wn-pop-title { gap: 3px; padding-right: 5px }
  .wn .wn-reader.wn-inspector .wn-edition svg { display: none }
  .wn .wn-reader.wn-inspector .wn-paper { width: calc(100% - 32px) }
  .wn .wn-reader.wn-inspector .wn-paper h2 { font-size: 22px }
  .wn .wn-reader.wn-inspector .wn-version .wn-locate { font-size: 0; gap: 0; width: 30px }
}
@media ${fullMotion} {
  .wn[data-motion=true] .wn-reading-space { animation: wn-read-in 150ms ease-out }
}
@keyframes wn-read-in { from { opacity: 0 } to { opacity: 1 } }
`;
