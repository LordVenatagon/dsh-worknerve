// Single source of truth for every WorkNerve / Atlas symbol.
// Zero dependencies, strict 24x24 optical grid (3px safe margin, 1.75 stroke, round caps and joins).
// Every glyph is built from a few clear geometric primitives so it stays recognizable at 14, 16 and 18px.
// All icons are decorative; buttons supply their own accessible labels.

/** Minimal hyperscript signature shared by React and the Atlas renderer (kept local: no cycles). */
export type IconH = (type: any, props: any, ...children: any[]) => any;

type Part = readonly [tag: string, attrs: Record<string, any>];

const path = (d: string, extra: Record<string, any> = {}): Part => ['path', { d, ...extra }];
const line = (x1: number, y1: number, x2: number, y2: number): Part => ['line', { x1, y1, x2, y2 }];
const circle = (cx: number, cy: number, r: number, extra: Record<string, any> = {}): Part =>
  ['circle', { cx, cy, r, ...extra }];
const rect = (x: number, y: number, width: number, height: number, rx = 2.5, extra: Record<string, any> = {}): Part =>
  ['rect', { x, y, width, height, rx, ...extra }];
const polyline = (points: string): Part => ['polyline', { points }];
const polygon = (points: string, extra: Record<string, any> = {}): Part => ['polygon', { points, ...extra }];
/** Solid pinpoint: filled with currentColor and no outline. */
const pin = (cx: number, cy: number, r: number): Part => circle(cx, cy, r, { fill: 'currentColor', stroke: 'none' });

const ICONS = {
  // ---- business symbols -------------------------------------------------------------------
  agent: [
    path('M10.5 4.5c.5 4 2.5 6.5 6.5 7-4 .5-6 3-6.5 7-.5-4-2.5-6.5-6.5-7 4-.5 6-3 6.5-7Z'),
    pin(19, 5.2, 1.6), pin(19.2, 18.8, 1.1)
  ],
  requirement: [
    rect(3.5, 3.5, 17, 17, 3),
    line(3.5, 8.8, 20.5, 8.8),
    pin(6.7, 6.15, 0.85),
    line(7.5, 13, 16.5, 13), line(7.5, 16.5, 12.5, 16.5)
  ],
  document: [
    path('M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z'),
    path('M14 3v4a1 1 0 0 0 1 1h4'),
    line(8.5, 13, 15.5, 13), line(8.5, 16.5, 13, 16.5)
  ],
  evidence: [
    path('M12 3 19.5 5.8v5.6c0 4.4-3.1 7.7-7.5 9.6-4.4-1.9-7.5-5.2-7.5-9.6V5.8Z'),
    polyline('8.6 12 10.9 14.3 15.4 9.6')
  ],
  alert: [
    path('m21.7 17.4-7.6-13a2.3 2.3 0 0 0-4 0l-7.6 13A2.3 2.3 0 0 0 4.4 21h15.2a2.3 2.3 0 0 0 2.1-3.6Z'),
    line(12, 9.5, 12, 13.6), pin(12, 17.1, 1)
  ],
  change: [
    path('M4 8h15'), polyline('15 4 19 8 15 12'),
    path('M20 16H5'), polyline('9 12 5 16 9 20')
  ],
  phase: [
    line(2.5, 12, 6.2, 12), line(17.8, 12, 21.5, 12),
    path('M12 6.2 17.8 12 12 17.8 6.2 12Z')
  ],
  route: [
    circle(5.5, 5.5, 2.2), circle(18.2, 18.5, 2.2),
    path('M7.7 5.5h7.8a3.25 3.25 0 0 1 0 6.5H8.5a3.25 3.25 0 0 0 0 6.5H16')
  ],
  branch: [
    line(6, 3, 6, 15), circle(6, 18, 3), circle(18, 6, 3), path('M18 9a9 9 0 0 1-9 9')
  ],
  people: [
    circle(9, 8, 3.2), path('M3 20.2c0-3.5 2.7-5.7 6-5.7s6 2.2 6 5.7'),
    path('M15.6 4.9a3.2 3.2 0 0 1 0 6.2'), path('M17.6 14.8c2 .7 3.4 2.5 3.4 5.4')
  ],
  person: [circle(12, 8, 4), path('M4.8 20.5c0-4 3.2-6.5 7.2-6.5s7.2 2.5 7.2 6.5')],
  task: [
    path('M20 12.5V18a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18V6.5A2.5 2.5 0 0 1 6.5 4H15'),
    polyline('8.5 11.5 11.5 14.5 20 6')
  ],
  activity: [polyline('2.5 12 6.5 12 9 5 14 19 16.5 12 21.5 12')],
  event: [
    path('M10.5 21.5s-6-5.2-6-10a6 6 0 0 1 12 0c0 4.8-6 10-6 10Z'), circle(10.5, 11.5, 2),
    line(19.5, 2.2, 19.5, 6.8), line(17.2, 4.5, 21.8, 4.5)
  ],
  layers: [
    path('M12 3.5 20.5 8 12 12.5 3.5 8Z'), path('m3.5 12 8.5 4.5 8.5-4.5'), path('m3.5 16 8.5 4.5 8.5-4.5')
  ],
  map: [
    path('M3.5 6.2 9 3.8l6 2.4 5.5-2.4v13.6L15 20.2l-6-2.4-5.5 2.4Z'), line(9, 3.8, 9, 17.8), line(15, 6.2, 15, 20.2)
  ],
  flag: [
    line(6, 21, 6, 3.5),
    path('M6 4.5h10.5a.8.8 0 0 1 .7 1.2L15.3 9l1.9 3.3a.8.8 0 0 1-.7 1.2H6')
  ],
  diamond: [rect(6.5, 6.5, 11, 11, 2.2, { transform: 'rotate(45 12 12)' })],
  scene: [rect(3, 5, 18, 15, 3), line(3, 10, 21, 10), line(9, 5, 9, 10), line(15, 5, 15, 10)],
  // ---- controls and utilities -------------------------------------------------------------
  search: [circle(10.5, 10.5, 6.5), line(15.3, 15.3, 20, 20)],
  sun: [
    circle(12, 12, 4),
    line(12, 2.5, 12, 4.5), line(12, 19.5, 12, 21.5), line(2.5, 12, 4.5, 12), line(19.5, 12, 21.5, 12),
    line(5.3, 5.3, 6.7, 6.7), line(17.3, 17.3, 18.7, 18.7), line(18.7, 5.3, 17.3, 6.7), line(6.7, 17.3, 5.3, 18.7)
  ],
  moon: [path('M20 14.2A8.2 8.2 0 0 1 9.8 4 8.2 8.2 0 1 0 20 14.2Z')],
  'chevron-left': [polyline('14.5 6 8.5 12 14.5 18')],
  'chevron-right': [polyline('9.5 6 15.5 12 9.5 18')],
  'chevron-up': [polyline('6 14.5 12 8.5 18 14.5')],
  'chevron-down': [polyline('6 9.5 12 15.5 18 9.5')],
  minus: [line(5, 12, 19, 12)],
  plus: [line(5, 12, 19, 12), line(12, 5, 12, 19)],
  fit: [
    path('M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15')
  ],
  today: [rect(3.5, 5, 17, 15.5, 3), line(3.5, 10, 20.5, 10), line(8, 3, 8, 6.5), line(16, 3, 16, 6.5), pin(12, 15, 1.5)],
  close: [line(6, 6, 18, 18), line(18, 6, 6, 18)],
  check: [polyline('5 12.5 9.5 17 19 7.5')],
  complete: [circle(12, 12, 9), polyline('8 12.4 10.8 15.2 16 9.4')],
  lock: [rect(5, 10.5, 14, 10, 2.5), path('M8 10.5V8a4 4 0 0 1 8 0v2.5'), pin(12, 15.5, 1.2)],
  refresh: [path('M20 12a8 8 0 1 1-2.34-5.66L20 8.5'), polyline('20 4 20 8.5 15.5 8.5')],
  flask: [
    path('M9.5 3h5M10 3v6.2l-5.1 8.9a1.6 1.6 0 0 0 1.4 2.4h11.4a1.6 1.6 0 0 0 1.4-2.4L14 9.2V3'), line(7.8, 14.5, 16.2, 14.5)
  ],
  undo: [polyline('9 14 4 9 9 4'), path('M4 9h10.5a5.5 5.5 0 0 1 0 11H11')],
  external: [
    polyline('13 4 20 4 20 11'), line(20, 4, 11, 13),
    path('M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10')
  ],
  dot: [pin(12, 12, 4)],
  clock: [circle(12, 12, 9), polyline('12 7 12 12 15.2 14')],
  info: [circle(12, 12, 9), line(12, 11, 12, 16.5), pin(12, 7.8, 1)],
  sliders: [
    path('M4 6h3M11 6h9'), circle(9, 6, 2), path('M4 12h9M17 12h3'), circle(15, 12, 2), path('M4 18h2M10 18h10'), circle(8, 18, 2)
  ],
  options: [path('M4 8h8M17.5 8H20'), circle(15, 8, 2.5), path('M4 16h2M11 16h9'), circle(8.5, 16, 2.5)],
  eye: [path('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z'), circle(12, 12, 3)],
  play: [path('M7.5 4.8 19 12 7.5 19.2Z')],
  pause: [rect(6.5, 5, 4, 14, 1.2), rect(13.5, 5, 4, 14, 1.2)],
  bookmark: [path('M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V21L12 17l-5.5 4Z')],
  collapse: [rect(3, 4, 18, 16, 2.5), line(9, 4, 9, 20), polyline('16.5 9.5 14 12 16.5 14.5')],
  expand: [rect(3, 4, 18, 16, 2.5), line(9, 4, 9, 20), polyline('13.5 9.5 16 12 13.5 14.5')],
  arrow: [line(4.5, 12, 19.5, 12), polyline('13.5 6 19.5 12 13.5 18')],
  link: [
    path('M10 14a4.2 4.2 0 0 0 5.9 0l3-3a4.2 4.2 0 0 0-5.9-5.9l-1 1'),
    path('M14 10a4.2 4.2 0 0 0-5.9 0l-3 3a4.2 4.2 0 0 0 5.9 5.9l1-1')
  ],
  system: [rect(3, 4, 18, 12.5, 2.5), line(12, 16.5, 12, 20), line(8, 20, 16, 20)],
  help: [circle(12, 12, 9), path('M9.3 9.4a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.3-2.7 4'), pin(12, 17.4, 1)],
  menu: [line(4, 6.5, 20, 6.5), line(4, 12, 20, 12), line(4, 17.5, 20, 17.5)]
} satisfies Record<string, Part[]>;

/** Semantic synonyms resolve to the canonical glyph above. */
const ALIASES: Record<string, keyof typeof ICONS> = {
  risk: 'alert', deliverable: 'document', shield: 'evidence', personal: 'person'
};

export type IconName = keyof typeof ICONS | keyof typeof ALIASES;

const own = Object.prototype.hasOwnProperty;
const FALLBACK: Part[] = [circle(12, 12, 6.5)];

const svgBase = (size: number, extra: Record<string, any>) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
  focusable: 'false', ...extra
});

const parts = (h: IconH, list: readonly Part[]) =>
  list.map(([tag, attrs], key) => h(tag, { ...attrs, key }));

export function renderIcon(h: IconH, name: string, size = 16, extra: Record<string, any> = {}) {
  if (name === 'brand') {
    // Rounded badge with a nerve pulse and two end nodes; ink follows the host theme.
    const ink = 'var(--atlas-brand-ink, #fff)';
    return h('svg', svgBase(size, extra),
      h('rect', { key: 'badge', x: 1.5, y: 1.5, width: 21, height: 21, rx: 6, fill: 'currentColor', stroke: 'none' }),
      h('path', { key: 'pulse', d: 'M5.6 13.5H9.5l2-5.5 3 8 1.6-2.5h2.3', stroke: ink, strokeWidth: 1.75 }),
      h('circle', { key: 'a', cx: 5.6, cy: 13.5, r: 1.4, fill: ink, stroke: 'none' }),
      h('circle', { key: 'b', cx: 18.4, cy: 13.5, r: 1.4, fill: ink, stroke: 'none' }));
  }
  const key = own.call(ICONS, name) ? name as keyof typeof ICONS
    : own.call(ALIASES, name) ? ALIASES[name] : undefined;
  const list: readonly Part[] = key ? ICONS[key] : FALLBACK;
  return h('svg', svgBase(size, extra), ...parts(h, list));
}

/** Timeline date marks shared by legends and DOM chips: actual = solid diamond, plan = hollow diamond + pinpoint,
 *  open = started with end unknown (start cap + dashed trail). */
export function timelineMarkSvg(h: IconH, kind: 'actual' | 'plan' | 'open', size = 14) {
  const diamond = 'M12 4.5 19.5 12 12 19.5 4.5 12Z';
  const children = kind === 'actual'
    ? [h('path', { key: 'd', d: diamond, fill: 'currentColor' })]
    : kind === 'plan'
      ? [h('path', { key: 'd', d: diamond, fill: 'var(--paper, transparent)' }),
        h('circle', { key: 'p', cx: 12, cy: 12, r: 1.9, fill: 'currentColor', stroke: 'none' })]
      : [h('line', { key: 'c', x1: 5, y1: 5.5, x2: 5, y2: 18.5, strokeWidth: 2.5 }),
        h('circle', { key: 'n', cx: 5, cy: 12, r: 1.6, fill: 'currentColor', stroke: 'none' }),
        h('path', { key: 't', d: 'M10 12h10', strokeDasharray: '2.6 3.2' })];
  return h('svg', svgBase(size, {}), ...children);
}
