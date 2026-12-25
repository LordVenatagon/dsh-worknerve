import { msg, term } from '../i18n/locale.ts';
import { day, iso, md, phaseState } from '../domain/data.ts';
import { calendarMarksFit, clamp, ownsDate, projection, rowPitch, unit, type Route, type Stop } from '../domain/geometry.ts';
import { captionWidth } from '../domain/rail.ts';
import { phaseHint, phaseReferences, phaseRibbon } from './phaseRibbon.ts';
import { icon, type UI } from '../shell/ui.ts';
import { phaseSummary } from '../domain/phaseTime.ts';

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
      onClick: () => { close(); if (nav.c.key !== s.key) ui.visit(s); } },
      focused && h('b', null, i + 1),
      h('span', null, s.source.title,
        h('small', null, term(phaseState[s.source.state]), ' · ', phaseSummary(s.source, s.timing).detail)),
      risk(ui, s) && h('strong', null, msg('需关注')), icon(h, 'chevron-right'))));
}

export function stageMarks(ui: UI, route: Route, y: number, rowHeight = rowPitch * ui.nav.c.z) {
  const { h, nav } = ui;
  const { width } = nav.d;
  const { x } = projection(nav.c, nav.d);
  const { row, stops } = route;
  const phone = nav.inlineRows;
  const px = nav.c.z * nav.c.time * unit;
  // When zoomed in on time or row density, unfold same-day parallel stages
  // into stacked lane pills instead of trapping them behind a numeric badge.
  const unfoldSameDay = !phone && (nav.c.z >= 1.15 || px >= 90);
  const groups = unfoldSameDay ? [] : closeStages(stops, x, width, phone ? 42 : 30);
  const grouped = new Set(groups.flat());
  const { targets, named, marked, short, reserved } = phaseRibbon(ui, route, stops, 'map', x, y, s => ui.visit(s));
  targets.push(...phaseReferences(ui, route, stops, x, y, marked, false, s => ui.visit(s), true));
  const small = nav.c.z < .52;
  const attrs = { type: 'button', 'data-ink': row.hue };
  if (unfoldSameDay) {
    const laneStep = clamp(rowHeight * .22, 24, 32);
    for (const s of stops) {
      if (named.has(s) || !s.date || s.timing.bands.length) continue;
      const anchor = x(s.x);
      if (anchor < 0 || anchor > width) continue;
      const dateTag = md(s.date);
      const pillW = Math.min(width - 16, Math.max(96, captionWidth(s.source.title, 13) + captionWidth(dateTag, 11.5) + 16));
      const left = clamp(anchor - pillW / 2, 8, Math.max(8, width - pillW - 8));
      const overlapping = reserved.filter(b => Math.abs((left + pillW / 2) - b.x) < (pillW + b.w) / 2 + 4);
      const top = overlapping.length
        ? Math.max(...overlapping.map(b => b.y + b.h / 2)) + laneStep / 2 + 3
        : y;
      const hint = phaseHint(route, s);
      targets.push(h('button', { ...attrs, key: 'sameday/' + s.id, className: 'wn-interval wn-same-day-bar',
        'data-stage-span': s.id, 'data-phase': s.id, 'data-place': s.id, 'data-state': s.source.state,
        'data-label': s.id, 'data-ribbon': 'map', 'aria-label': hint,
        style: { top, left, width: pillW, height: laneStep },
        onMouseEnter: () => { if (!nav.moving) ui.hover(s.key); },
        onMouseLeave: () => { if (!nav.overviewHover) ui.hover(null); },
        onFocus: () => ui.hover(s.key), onBlur: () => ui.hover(null),
        onClick: () => ui.visit(s) },
        h('span', { style: { left: 0, width: pillW, height: Math.max(20, laneStep - 4) } },
          h('b', null, h('strong', null, s.source.title), h('small', null, md(s.date))))));
      named.add(s);
      marked.add(s);
      reserved.push({ x: left + pillW / 2, y: top, w: pillW, h: laneStep, reserved: true });
    }
  }
  // A milestone can fall inside another stage's interval. Keep the date
  // aligned but put its own target alongside the band, never over it.
  for (const s of stops) {
    if (!s.date || !ownsDate(s) || marked.has(s) || grouped.has(s)) continue;
    const left = x(s.x);
    if (left < 0 || left > width) continue;
    const crossing = reserved.filter(b => Math.abs(left - b.x) < b.w / 2 + (phone ? 21 : 14));
    if (!crossing.length) continue;
    const top = Math.max(...crossing.map(b => b.y + b.h / 2)) + (small ? 6 : 10);
    const hint = phaseHint(route, s);
    targets.push(h('button', { ...attrs, key: 'date/' + s.id, className: 'wn-stage-mark wn-offset-date',
      'data-small': small, 'data-pin': s.id, 'data-planned': s.timing.milestone?.kind === 'plan', 'data-place': s.id, 'data-phase': s.id,
      style: { left, top }, title: hint, 'aria-label': hint, onClick: () => ui.visit(s) }, h('i', { 'aria-hidden': true })));
    marked.add(s);
  }
  // At map scale, merge nearby date choosers into a single list on the
  // free side of the row. A short interval stays directly selectable.
  const dates = stops.flatMap(s => [
    ...(s.date ? [x(s.x)] : []),
    ...[s.timing.actual, s.timing.plan].flatMap(t => t && !t.end ? [x(t.from * unit)] : [])
  ]).filter(at => at >= 0 && at <= width);
  const left = Math.min(width, ...dates, ...reserved.map(b => b.x - b.w / 2));
  const right = Math.max(0, ...dates, ...reserved.map(b => b.x + b.w / 2));
  const side = (phone || !calendarMarksFit(nav.c)) && groups.length > 0 && (left >= 43 || right <= width - 43);
  const before = left >= 43 && (right > width - 43 || small && !nav.aligned && left < width - right);
  // On dense handheld rows put one chooser in the heading. The normal
  // hit area would cover both the requirement name and its time span.
  const inHeader = phone && small && groups.length > 0;
  let inlineChoice: unknown;
  for (const group of inHeader || side && (small || groups.length > 1) ? [stops] : groups) {
    const ids = group.map(s => s.id);
    const problem = group.some(s => risk(ui, s));
    const anchor = (x(group[0].x) + x(group.at(-1)!.x)) / 2;
    const center = side ? (before ? left - 22 : right + 22) : clamp(anchor, 19, width - 19);
    // Account for the expanded touch area as well as the paint. If a row
    // reaches both viewport edges, place the chooser above its top lane.
    const top = side ? y + (small && !phone ? clamp(rowHeight / 2 - 9, 0, 6) : 0) : nav.aligned && !ui.records && !small
      ? Math.max(y, ...reserved.filter(b => Math.abs(b.x - center) < b.w / 2 + 19)
        .map(b => b.y + b.h / 2 + 16)) : Math.min(y, ...reserved.filter(b => Math.abs(b.x - center) < b.w / 2 + 19)
      .map(b => b.y - b.h / 2 - 16));
    if (!inHeader) reserved.push({ x: center, y: top, w: 38, h: small ? 17 : 23, reserved: true });
    const label = group.map(s => s.source.title + (s.date ? ' ' + md(s.date) : '')).join('、');
    const choice = h('button', { ...attrs, key: 'group/' + group[0].id, className: inHeader ? 'wn-inline-choice' : 'wn-stage-group',
      'data-under-day': ui.dayCursor == null ? undefined : group.some(s => s.date && Math.floor(day(s.date)) === ui.dayCursor),
      'data-stage-group': row.r.id, 'data-risk': problem, 'data-place': group[0].id,
      'data-small': small, title: msg('选择阶段') + ' · ' + label, 'aria-label': row.r.title + msg(' · 选择阶段 · ') + label + (problem ? msg(' · 需关注') : ''),
      style: inHeader ? undefined : { top, left: center },
      onClick: () => ui.chooseStage(ids) }, icon(h, 'layers', 12), group.length);
    if (inHeader) inlineChoice = choice;
    else targets.push(choice);
  }
  if (nav.aligned && !phone && !small && (x(route.left) > width || x(route.right) < 0)) {
    const before = x(route.right) < 0;
    const edge = before ? route.right : route.left;
    targets.push(h('button', { ...attrs, key: 'edge/' + row.r.id, className: 'wn-return-range',
      'data-range-edge': row.r.id, style: { top: y, [before ? 'left' : 'right']: before ? 16 : 66 },
      onClick: () => ui.locateDay(edge / unit) },
      before && icon(h, 'chevron-left', 14), msg('定位进度 '), md(iso(edge / unit)), !before && icon(h, 'chevron-right', 14)));
  }
  return { targets, named, marked, grouped, short, reserved, dates, inlineChoice,
    leftRoom: left - (side && before ? 41 : 0), rightRoom: width - right - (side && !before ? 41 : 0) };
}
