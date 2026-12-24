export const indexStyles = `
.wn .wn-aligned .wn-index-title {
  padding-inline: 21px 13px; background: var(--paper); gap: 12px;
  & b { font-size: 15px; font-weight: 650 }
  & .wn-all { color: var(--muted); font-weight: 500; padding-inline: 6px; font-size: 13px }
}
.wn .wn-index.wn-aligned:not(.wn-index-wide) .wn-progress-entry {
  grid-template-columns: minmax(0,1fr); padding: 0 18px 0 22px; border-color: var(--fine);
}
.wn .wn-index .wn-progress-entry {
  & .wn-entry-main { gap: 6px; grid-template-columns: minmax(0,1fr); width: 100% }
  & .wn-entry-heading, & .wn-entry-stage, & .wn-entry-actions { display: flex; align-items: center; gap: 8px; min-width: 0 }
  & .wn-entry-heading { justify-content: space-between; gap: 12px }
  & [data-requirement] { color: var(--text); line-height: 1.36 }
  & [data-requirement] strong { font-size: 16px; font-weight: 650; text-wrap: pretty }
  & .wn-ref { font-size: 12px; font-weight: 500; color: var(--muted); white-space: nowrap; letter-spacing: .02em }
  & [data-current] { color: var(--route); font-size: 14px; font-weight: 600; gap: 4px; min-width: 0; min-height: 22px }
  & [data-current] .wn-rank { flex: none; font-size: 12px; font-weight: 650; padding: 1px 5px; margin-right: 2px;
    color: var(--route); border-radius: 5px; background: color-mix(in srgb,var(--route) 11%,var(--paper)) }
  & [data-current] svg { color: var(--muted); flex: none }
  & .wn-entry-stage { gap: 7px; flex-wrap: wrap }
  & .wn-entry-stage .wn-stage-risk { color: var(--warning); font-size: 13px; font-weight: 580 }
  & .wn-owned { margin-left: auto; font-size: 13px; color: var(--accent) }
  & .wn-commitments { gap: 6px; flex-wrap: wrap; align-items: center; min-height: 25px }
  & .wn-commitments .wn-deadline { font-size: 14px; line-height: 22px; font-weight: 600; gap: 5px; white-space: nowrap; padding-inline: 5px }
  & .wn-deadline[data-tone=normal] { color: var(--muted); font-size: 13px; font-weight: 500; padding-inline: 0 }
  & .wn-deadline[data-tone=change] { padding-inline: 0 }
  & .wn-reference { display: grid; flex: none; justify-items: end; align-items: center }
  & .wn-reference > * { grid-area: 1 / 1 }
  & .wn-reference:has(.wn-entry-actions) .wn-ref { opacity: 0; pointer-events: none }
  & .wn-entry-actions { gap: 3px }
  & .wn-personal-row { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--accent) }
  & .wn-owned:is([data-mine-tone=blocked],[data-mine-tone=overdue]) { color: var(--danger) }
  & .wn-entry-actions button { color: var(--muted); font-size: 13px; padding: 3px; gap: 3px; min-height: 25px }
  & .wn-entry-actions .wn-shortcut { color: var(--accent) }
  & [data-row-news] { color: var(--accent); font-size: 13px; font-weight: 600; gap: 4px; min-height: 24px }
  & .wn-personal-action { color: var(--accent); font-size: 13px; gap: 6px; min-height: 22px }
  & .wn-personal-action span { font-size: 12px; color: var(--muted); white-space: nowrap; flex-shrink: 0 }
  & .wn-personal-action:is([data-mine-tone=blocked],[data-mine-tone=overdue]) span { color: var(--danger) }
  &:is(:hover,:focus-within,[data-hot=true]) { background: var(--soft); box-shadow: inset 3px 0 var(--route) }
}
.wn .wn-aligned .wn-progress-entry:not(:has(.wn-personal-action)) .wn-entry-main { gap: 8px }
@media (hover:hover) and (pointer:fine) {
  .wn .wn-aligned .wn-progress-entry:not(:hover,:focus-within,[data-hot=true],[data-active=true]) {
    & .wn-entry-actions:not(:has([data-fixed=true])), & .wn-owned[data-urgent=false] { opacity: 0 }
    & .wn-reference:not(:has([data-fixed=true])) .wn-ref { opacity: 1 }
    & [data-current] svg { opacity: .5 }
  }
}
.wn .wn-index.compact .wn-progress-entry {
  padding: 14px 17px; border-bottom: 1px solid var(--fine);
  & .wn-entry-main { gap: 4px }
  & [data-current], & [data-requirement], & .wn-entry-actions button, & .wn-personal-action { min-height: 30px }
  & .wn-entry-actions button { padding: 3px 7px }
}
@container (max-width: 305px) {
  .wn .wn-index.wn-aligned:not(.wn-index-wide) .wn-progress-entry { padding-inline: 17px 13px }
  .wn .wn-index .wn-progress-entry .wn-entry-stage { gap: 5px }
  .wn .wn-index.wn-aligned .wn-progress-entry .wn-entry-main { gap: 5px }
}
`;
