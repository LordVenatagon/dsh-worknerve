import { msg, term } from './locale.ts';
import { iso, md, phaseState } from './data.ts';
import { clamp, ownsDate, projection, unit, type Route, type Stop } from './geometry.ts';
import { captionWidth } from './rail.ts';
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
  const focused = nav.local;
  const stages = (focused?.route.stops ?? nav.visible.flatMap(r => r.stops)).filter(s => keys.includes(s.id));
  return h('div', { className: 'wn-menu wn-stage-choices' },
    h('p', null, stages.length ? ui.v.req.get(stages[0].req)?.title : msg('这些阶段已不在当前视野')),
    stages.map((s, i) => h('button', { type: 'button', key: s.id, 'data-phase-choice': s.id,
      'aria-current': focused?.stage === s ? 'step' : undefined,
      'data-return-group': focused ? undefined : keys[0], 'data-return-list': focused?.route.row.r.id,
      onClick: () => { close(); if (nav.c.key !== s.key) nav.go(s); } },
      focused && h('b', null, i + 1),
      h('span', null, s.source.title,
        h('small', null, term(phaseState[s.source.state]), ' · ', !s.date ? msg('日期未知') : s.source.actualDate ? msg('实际 ') : msg('计划 '), s.date,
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
  const named = new Set<Stop>();
  const targets = [];
  const groupCenters: number[] = [];
  const short: { s: Stop; x: number; y: number; duration: string; hint: string }[] = [];
  const small = nav.c.z < .48;
  const attrs = { type: 'button', 'data-ink': row.hue };
  const bands = stops.flatMap(s => s.spans.map(span => ({ s, span }))).sort((a, b) => a.span.from - b.span.from);
  const pins = stops.filter(s => s.date && ownsDate(s)).map(s => ({ s, at: x(s.x) })).sort((a,b) => a.at - b.at);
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
    // Keep captions clear of the actual date pin. Never extend a short
    // span or infer phase dates from its tasks to make a name fit.
    const inside = n ? [] : pins.filter(p => p.at >= left && p.at < right);
    let cursor = left, inset = 0, room = 0;
    for (const { at } of inside) {
      const gap = at - 17 - cursor;
      if (gap > room) { inset = cursor - left; room = gap; }
      cursor = at + 17;
    }
    if (right - cursor > room) { inset = cursor - left; room = right - cursor; }
    const duration = durationLabel(span) ?? '';
    const title = s.source.title;
    const nameWidth = captionWidth(title, 14);
    const showName = !small && !phone && !named.has(s) && room >= nameWidth;
    if (showName) named.add(s);
    const free = room - (showName ? nameWidth : 0);
    const caption = span.precision === 'minute' && free >= captionWidth(label) ? label
      : free >= Math.max(58, captionWidth(duration)) ? duration : '';
    const top = y - (small ? 5 : 15) * n;
    if (!showName && !caption && duration && b - a < 65 && !phone && !small) {
      short.push({ s, x: (left + right) / 2, y: top, duration, hint });
    }
    targets.push(h('button', { ...attrs, key: s.id + '/' + span.from, className: 'wn-interval',
      title: hint, 'aria-label': hint, 'data-stage-span': s.id, 'data-stage-start': span.from, 'data-place': s.id,
      'data-precision': span.precision, 'data-planned': span.planned, 'data-small': small, 'data-state': s.source.state,
      'data-left': a < 0, 'data-right': b > width, style: { top, left: origin, width: hit },
      onClick: () => nav.go(s) },
      h('span', { style: { left: left - origin, width: length } },
        inside.map(p => h('i', { key: p.s.id, 'data-band-tick': p.s.id, 'aria-hidden': true,
          'data-symbol': p.s.id === row.r.nextNode?.id ? 'next' : p.s.source.state, style: { left: p.at - left } })),
        !small && !phone && (showName || caption) && h('b', { style: { left: inset, width: room } },
          showName && h('strong', null, title), caption && h('small', null, caption)))));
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
  return { targets, named, grouped, short, groupCenters };
}
