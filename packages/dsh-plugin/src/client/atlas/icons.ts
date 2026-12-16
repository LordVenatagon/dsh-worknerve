// Inline, consistent 1.5px stroke icon set for the Atlas workbench. No external
// icon package, font CDN or emoji is used; all icons are decorative unless a
// button supplies its own accessible label.

export type AtlasH = (type: any, props: any, ...children: any[]) => any;

export function atlasIcon(h: AtlasH, name: string, size = 16, extra: Record<string, any> = {}) {
  const base = {
    width: size, height: size, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
    focusable: 'false', ...extra
  };
  const path = (d: string, key?: string) => h('path', { d, key });
  const line = (x1: number, y1: number, x2: number, y2: number, key?: string) =>
    h('line', { x1, y1, x2, y2, key });
  const circle = (cx: number, cy: number, r: number, key?: string) =>
    h('circle', { cx, cy, r, key });
  const rect = (x: number, y: number, width: number, height: number, rx = 1.5, key?: string) =>
    h('rect', { x, y, width, height, rx, key });
  let children: any[];
  switch (name) {
    case 'search':
      children = [circle(8.6, 8.6, 5.1, 'c'), line(12.5, 12.5, 17, 17, 'l')];
      break;
    case 'sun':
      children = [circle(10, 10, 3.1, 'c'), line(10, 2.2, 10, 4, 'a'), line(10, 16, 10, 17.8, 'b'),
        line(2.2, 10, 4, 10, 'c'), line(16, 10, 17.8, 10, 'd'), line(4.5, 4.5, 5.8, 5.8, 'e'),
        line(14.2, 14.2, 15.5, 15.5, 'f'), line(15.5, 4.5, 14.2, 5.8, 'g'), line(5.8, 14.2, 4.5, 15.5, 'h')];
      break;
    case 'moon':
      children = [path('M15.9 12.4A6.6 6.6 0 0 1 7.6 4.1 6.6 6.6 0 1 0 15.9 12.4Z')];
      break;
    case 'chevron-left':
      children = [path('M12.2 4.6 6.8 10l5.4 5.4')];
      break;
    case 'chevron-right':
      children = [path('M7.8 4.6 13.2 10l-5.4 5.4')];
      break;
    case 'minus':
      children = [line(5, 10, 15, 10)];
      break;
    case 'plus':
      children = [line(5, 10, 15, 10, 'h'), line(10, 5, 10, 15, 'v')];
      break;
    case 'fit':
      children = [path('M3.5 7.5V4.5h3M16.5 7.5v-3h-3M3.5 12.5v3h3M16.5 12.5v3h-3')];
      break;
    case 'today':
      children = [rect(3, 4.5, 14, 12.5, 2), line(3, 8.4, 17, 8.4), line(6.5, 2.8, 6.5, 5.6),
        line(13.5, 2.8, 13.5, 5.6), circle(10, 12.6, 1.4, 'd')];
      break;
    case 'close':
      children = [path('M5 5l10 10M15 5 5 15')];
      break;
    case 'check':
      children = [path('M4.5 10.4 8.3 14l7.2-8')];
      break;
    case 'chevron-down':
      children = [path('M5 7.8 10 12.8l5-5')];
      break;
    case 'lock':
      children = [rect(4.2, 9, 11.6, 8, 1.8), path('M6.8 9V6.6a3.2 3.2 0 0 1 6.4 0V9')];
      break;
    case 'refresh':
      children = [path('M16.2 8.2A6.6 6.6 0 1 0 16 12.2'), path('M16.2 3.8v4.5h-4.5')];
      break;
    case 'flask':
      children = [path('M7.2 2.8h5.6M8.3 2.8v5.1l-4.4 7.3a1.3 1.3 0 0 0 1.1 2h10a1.3 1.3 0 0 0 1.1-2L11.7 7.9V2.8'), line(6.8, 12.5, 13.2, 12.5)];
      break;
    case 'undo':
      children = [path('M6.2 5.4 3 8.6l3.2 3.2'), path('M3.4 8.6h8.3a4.4 4.4 0 0 1 4.4 4.4v2.2')];
      break;
    case 'shield':
      children = [path('M10 2.8 16 5v4.8c0 3.4-2.2 5.8-6 7.4-3.8-1.6-6-4-6-7.4V5l6-2.2Z'), path('m7.2 10 1.9 1.9 3.7-3.8')];
      break;
    case 'external':
      children = [path('M8.2 4.5H4.5v11h11v-3.7M11.5 4h4.5v4.5M15.7 4.3 8.8 11.2')];
      break;
    case 'layers':
      children = [path('m10 2.8 6.5 3.5L10 9.8 3.5 6.3 10 2.8Z'), path('m3.5 10 6.5 3.5 6.5-3.5'), path('m3.5 13.7 6.5 3.5 6.5-3.5')];
      break;
    case 'flag':
      children = [path('M5 17V3.5M5 4h8.2l-1.6 3 1.6 3H5')];
      break;
    case 'diamond':
      children = [path('m10 2.8 7.2 7.2-7.2 7.2L2.8 10 10 2.8Z')];
      break;
    case 'dot':
      children = [circle(10, 10, 3.2)];
      break;
    case 'brand':
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true', ...extra },
        h('rect', { x: 1, y: 1, width: 22, height: 22, rx: 5.5, fill: 'currentColor' }),
        h('path', { d: 'M5.2 15.6 9.1 8.6h2.2l3.7 7M7.3 13h6.1M13.2 8.6l2.5 7h2.1', stroke: 'var(--atlas-brand-ink, #fff)', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }));
    case 'chevron-up':
      children = [path('m5 12.2 5-5 5 5')];
      break;
    case 'clock':
      children = [circle(10, 10, 7), path('M10 5.8v4.5l2.9 1.8')];
      break;
    case 'info':
      children = [circle(10, 10, 7.2), line(10, 9, 10, 13.6), circle(10, 6.4, .55)];
      break;
    case 'sliders':
      children = [line(3.5, 6, 16.5, 6), line(3.5, 10, 16.5, 10), line(3.5, 14, 16.5, 14),
        circle(7, 6, 1.8, 'a'), circle(12.5, 10, 1.8, 'b'), circle(8.5, 14, 1.8, 'c')];
      break;
    case 'eye':
      children = [path('M2.6 10S5.4 4.8 10 4.8 17.4 10 17.4 10 14.6 15.2 10 15.2 2.6 10 2.6 10Z'), circle(10, 10, 2.3)];
      break;
    default:
      children = [circle(10, 10, 6.5)];
  }
  return h('svg', base, ...children);
}
