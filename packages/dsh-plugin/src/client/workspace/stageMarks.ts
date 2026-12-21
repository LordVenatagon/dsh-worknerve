import { msg, term } from './locale.ts';
import { iso, md, phaseState } from './data.ts';
import { clamp, projection, unit, type Route, type Stop } from './geometry.ts';
import { icon, type UI } from './ui.ts';
import { durationLabel, intervalLabel } from './workIntervals.ts';

// Coalesce only the hit targets. Every deadline retains its own x on the
// canvas and every name in the chooser keeps the original object identity.
export function closeStages(stops: Stop[], x: (n: number) => number, width: number, gap: number) {
  const groups: Stop[][] = [];
  for (const s of stops.filter(s => !!s.date && x(s.x) >= 0 && x(s.x) <= width).sort((a, b) => a.x - b.x)) {
    const last = groups.at(-1);
    if (last && x(s.x) - x(last.at(-1)!.x) < gap) last.push(s);
    else groups.push([s]);
  }
  return groups.filter(group => group.length > 1);
}

function risk(ui: UI, s: Stop) {
  return s.source.tasks.some(t => t.state === 'blocked' || ui.v.checks.get(t.id)?.result === 'failed');
}
export function stageChoices(ui: UI, keys: string[], close: () => void) {
  const { h, nav } = ui;
  const stages = nav.visible.flatMap(r => r.stops).filter(s => keys.includes(s.id));
  return h('div', { className: 'wn-menu wn-stage-choices' },
    h('p', null, stages.length ? ui.v.req.get(stages[0].req)?.title : msg('这些阶段已不在当前视野')),
    stages.map(s => h('button', { type: 'button', key: s.id, 'data-phase-choice': s.id, 'data-return-group': keys[0],
      onClick: () => { close(); nav.go(s); } },
      h('span', null, s.source.title,
        h('small', null, term(phaseState[s.source.state]), ' · ', s.source.actualDate ? msg('实际 ') : msg('计划 '), s.date,
          s.spans.map(span => ' · ' + intervalLabel(span)))),
      risk(ui, s) && h('strong', null, msg('需关注')), icon(h, 'chevron-right'))));
}

export function stageMarks(ui: UI, route: Route, y: number) {
  const { h, nav } = ui;
  const { width } = nav.d;
  const { x } = projection(nav.c, nav.d);
  const { row, stops } = route;
  const phone = nav.inlineRows;
  const groups = closeStages(stops, x, width, phone ? 42 : 30);
  const grouped = new Set(groups.flat());
  const targets = [];
  const groupCenters: number[] = [];
  const short: { s: Stop; x: number; y: number; duration: string; hint: string }[] = [];
  const small = nav.c.z < .48;
  const attrs = { type: 'button', 'data-ink': row.hue };
  const bands = stops.flatMap(s => s.spans.map(span => ({ s, span }))).sort((a, b) => a.span.from - b.span.from);
  const last: number[] = [];
  for (const { s, span } of bands) {
    const a = x(span.from * unit), b = x(span.to * unit);
    if (b < 0 || a > width) continue;
    const left = Math.max(0, a), right = Math.min(width, b), length = right - left;
    const lane = last.findIndex(end => end <= a);
    const n = lane < 0 ? last.length : lane;
    last[n] = b;
    const label = intervalLabel(span);
    const hint = [row.r.title, s.source.title, span.precision === 'day' ? msg('任务覆盖日期') : msg('实际工作时段'), label].join(' · ');
    // Expand only the button. The inner ink is never widened to fit text.
    const hit = Math.max(length, phone ? 36 : 28);
    const origin = clamp((left + right - hit) / 2, 0, width - hit);
    const edge = clamp(x(s.x) - left - 16, 0, length);
    const room = Math.max(edge, length - edge - 32);
    const duration = durationLabel(span);
    const caption = room >= 185 && span.precision === 'minute' ? label : room >= 65 ? duration : '';
    const top = y - (small ? 5 : 15) * n;
    if (!caption && duration && b - a < 65 && !phone && !small) {
      short.push({ s, x: (left + right) / 2, y: top, duration, hint });
    }
    targets.push(h('button', { ...attrs, key: s.id + '/' + span.from, className: 'wn-interval',
      title: hint, 'aria-label': hint, 'data-stage-span': s.id, 'data-stage-start': span.from, 'data-place': s.id,
      'data-precision': span.precision, 'data-planned': span.planned, 'data-small': small,
      'data-left': a < 0, 'data-right': b > width, style: { top, left: origin, width: hit },
      onClick: () => nav.go(s) },
      h('span', { style: { left: left - origin, width: length } },
        !small && !phone && caption && h('b', { style: { left: (edge === room ? 0 : edge + 32), width: room } }, caption))));
  }
  for (const group of groups) {
    const ids = group.map(s => s.id);
    const problem = group.some(s => risk(ui, s));
    const center = clamp((x(group[0].x) + x(group.at(-1)!.x)) / 2, 16, width - 16);
    groupCenters.push(center);
    const label = group.map(s => md(s.date) + ' ' + s.source.title).join('、');
    targets.push(h('button', { ...attrs, key: 'group/' + group[0].id, className: 'wn-stage-group',
      'data-stage-group': row.r.id, 'data-risk': problem, 'data-place': group[0].id,
      'data-small': small, title: label, 'aria-label': row.r.title + msg(' · 选择阶段 · ') + label + (problem ? msg(' · 需关注') : ''),
      style: { top: y, left: center },
      onClick: () => ui.chooseStage(ids) }, problem && icon(h, 'alert', 12), group.length));
  }
  if (nav.aligned && !phone && !small && (x(route.left) > width || x(route.right) < 0)) {
    const before = x(route.right) < 0;
    const edge = before ? route.right : route.left;
    targets.push(h('button', { ...attrs, key: 'edge/' + row.r.id, className: 'wn-return-range',
      'data-range-edge': row.r.id, style: { top: y, [before ? 'left' : 'right']: before ? 16 : 66 },
      onClick: () => nav.locate(edge / unit) },
      before && icon(h, 'chevron-left', 14), msg('定位进度 '), md(iso(edge / unit)), !before && icon(h, 'chevron-right', 14)));
  }
  return { targets, grouped, short, groupCenters };
}
