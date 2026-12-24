// Unified floating detail card & compact chrome tooltip styles (`[data-layer-preview]`).
// Mounted at `[data-mp-app]` root so Overview, Lifecycle, Stage, Task, and chrome
// `[data-tip]` tooltips share one visual surface and coordinate frame.
export const floatStyles = `
.wn [data-layer-preview] {
  position: absolute; z-index: var(--float-z, 40); pointer-events: none; overflow: hidden; padding: 10px 13px;
  font-size: 13px; line-height: 1.45; color: var(--text); background: var(--paper);
  border-radius: var(--float-radius, 11px); border: 1px solid var(--line); box-shadow: var(--shadow);
  animation: wn-enter 110ms ease both;
  & > div { display: flex; align-items: center; gap: 7px }
  & :is(strong, span, small) { white-space: nowrap; text-overflow: ellipsis; overflow: hidden }
  & strong { margin-right: auto; font-size: 13.5px; font-weight: 650; color: var(--text) }
  & .wn-lp-badge {
    flex: none; font-style: normal; font-size: 11px; line-height: 17px; font-weight: 620;
    padding: 0 6px; border-radius: 5px; white-space: nowrap;
    color: var(--muted); background: var(--wash);
  }
  & .wn-lp-badge[data-tone=fail] { color: var(--danger); background: var(--red-bg) }
  & .wn-lp-badge[data-tone=blocked] { color: var(--warning); background: var(--warn-bg) }
  & .wn-lp-badge[data-tone=pass] { color: var(--accent); background: var(--accent-bg) }
  & .wn-lp-badge[data-tone=active] { color: var(--blue); background: color-mix(in srgb, var(--blue) 14%, var(--paper)) }
  & .wn-lp-head small { flex: none; color: var(--muted); font-size: 11.5px; font-variant-numeric: tabular-nums }
  & b { font-size: 12px; color: var(--accent) }
  & p { color: var(--body); font-size: 12px; margin-top: 4px; overflow: hidden;
    display: -webkit-box; -webkit-box-orient: vertical; white-space: normal; overflow-wrap: anywhere }
  & [data-preview-fact] { margin-top: 6px; padding-top: 5px; border-top: 1px solid var(--fine); color: var(--body); font-size: 12.5px }
  & [data-preview-fact] + [data-preview-fact] { margin-top: 4px; padding-top: 4px }
  & [data-preview-fact] svg { flex: none; color: var(--muted) }
  & [data-preview-fact] span { flex: 1; min-width: 0 }
  & time { display: block; color: var(--muted); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis }
  & [data-preview-fact] small { flex: none; margin-left: auto; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums }
  & [data-risk=true] svg { color: var(--warning) }
  & [data-risk=true] small { color: var(--warning); background: var(--warn-bg);
    padding: 1px 6px; border-radius: 5px; font-weight: 600 }
}
.wn [data-layer-preview][data-tip-only=true] {
  padding: 6px 10px; border-radius: var(--r-md, 8px);
  box-shadow: var(--shadow-md, var(--shadow));
  & .wn-lp-head strong { font-size: 12px; font-weight: 560; line-height: 1.4; white-space: normal; overflow-wrap: anywhere }
}
`;
