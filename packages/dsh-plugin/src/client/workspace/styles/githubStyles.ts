export const githubStyles = `
.wn.wn-gh {
  & header,& footer,& .gh-reference,& .gh-run,& .gh-tools>div,& h3 {display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  & header {padding:9px 18px;border-bottom:1px solid var(--line)}
  & header strong {font-size:16px}
  & footer {justify-content:space-between; padding:7px 20px; background:var(--rail); color:var(--muted);font-size:12px;border-top:1px solid var(--line)}
  & button {padding:6px 9px}
  & button[aria-pressed=true] {background:var(--accent-bg);color:var(--accent);font-weight:600}
  & [data-github-revoke] {color:var(--danger)}
  & .gh-access {padding:14px 24px;background:var(--wash);line-height:1.7;max-height:37%;overflow:auto}
  & .gh-split {display:grid;grid-template-columns:clamp(290px,34%,430px) minmax(0,1fr);flex:1;min-height:0}
  & aside {min-width:0;display:flex;flex-direction:column;min-height:0;border-right:1px solid var(--line);background:var(--rail)}
  & .gh-tools {padding:12px;border-bottom:1px solid var(--line)}
  & .gh-tools>div {gap:3px}
  & .gh-tools>div:last-child {font-size:12px}
  & input {width:100%;margin:10px 0;border-radius:7px;border:1px solid var(--line);background:var(--paper);padding:8px 12px}
  & .gh-list {overflow:auto;scrollbar-gutter:stable}
  & .gh-list>p {padding:20px}
  & .gh-list button {display:grid;width:100%;justify-content:stretch;gap:7px;overflow-wrap:anywhere;font-weight:500;
    padding:15px 18px;border-radius:0;border-bottom:1px solid var(--fine);border-left:3px solid transparent;outline-offset:-3px}
  & .gh-list button[aria-current=true] {border-left-color:var(--accent);background:var(--accent-bg)}
  & .gh-list button>div:last-child {display:flex;align-items:center;gap:12px}
  & article {overflow:auto;outline:none;padding:26px clamp(20px,4cqw,62px) 60px;overflow-wrap:anywhere}
  & article>div {max-width:820px;margin:0 auto}
  & article h2 {font-size:clamp(19px,2.2cqw,26px);line-height:1.48;letter-spacing:-.01em;margin:10px 0 12px}
  & article h3 {font-weight:600; font-size:15px;margin:0 0 9px}
  & article section:not(.wn-link-panel),& details {padding:18px 0;border-top:1px solid var(--line)}
  & article small {font-weight:400}
  & summary {cursor:pointer;color:var(--muted)}
  & details p {margin-top:6px;font:12px/1.6 Consolas,monospace}
  & .gh-state {color:var(--accent);font-size:12px;font-weight:600;white-space:nowrap}
  & .gh-state[data-state=MERGED],& .gh-state[data-state=CLOSED] {color:var(--purple)}
  & .gh-reference {gap:15px}
  & a,& .wn-locate,& .gh-back,& .gh-mobile {color:var(--blue)}
  & a:hover {text-decoration:underline}
  & .gh-fields {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 18px;margin:14px 0}
  & .gh-fields dt {font-size:12px;color:var(--muted);margin-bottom:3px}
  & .gh-fields dd {font-weight:600}
  & .gh-fields [data-null=true] {color:var(--muted);font-weight:400}
  & .gh-history {border-left:3px solid var(--blue);background:var(--wash);padding:10px 14px;line-height:1.6}
  & .gh-tree,& .gh-run {display:grid;gap:14px;width:100%;padding:11px 0;border-bottom:1px solid var(--fine);
    align-items:center;grid-template-columns:minmax(0,1fr) auto auto}
  & .gh-tree b,& .gh-list b {color:var(--muted)}
  & .gh-tree small,& .gh-run small {display:block;margin-top:5px}
  & .gh-run {grid-template-columns:minmax(0,1fr) auto}
  & [data-conclusion=success] {color:var(--accent)}
  & [data-conclusion=failure] {color:var(--danger)}
  & .gh-mobile {display:none}
  & .gh-back {margin-bottom:16px}
  @container(max-width:900px) {& .gh-fields {grid-template-columns:repeat(2,minmax(0,1fr))}}
  @container(max-width:690px) {
    & .gh-split {grid-template-columns:minmax(0,1fr)}
    &[data-detail=true] aside,&[data-detail=false] article {display:none}
    & .gh-mobile {display:inline-flex;margin-bottom:12px}
    & header,& footer {gap:5px;padding:6px 10px}
    & article {padding-top:10px}
    & .gh-tools {padding:8px}
  }
}
`;
