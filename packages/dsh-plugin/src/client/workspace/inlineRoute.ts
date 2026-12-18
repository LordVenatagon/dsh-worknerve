import { md, phaseState, taskName } from './data.ts';
import { clamp, ownsDate, projection, rowPitch, type Route } from './geometry.ts';
import { captionWidth, packCaptions } from './rail.ts';
import { verificationRisk } from './progress.ts';
import { icon, type UI } from './ui.ts';

/** On a tablet or phone the index is a drawer. Keep the same rows and
 * calendar as desktop. Put the name and the work that needs attention
 * above its line, even if every date on that line is outside the viewport. */
export function inlineRoute(ui: UI, route: Route, y: number) {
  const { h, nav, v, mine } = ui;
  const { row, stops, title, finish } = route;
  const { r, current, late } = row;
  const { x, px } = projection(nav.c, nav.d);
  const w = nav.d.width;
  const pitch = nav.c.z * rowPitch;
  const item = mine?.byReq.get(r.id)?.[0];
  const mark = ui.marks.get(r.id);
  const risks = verificationRisk(v, r.id, current);
  const due = (late ? '超期 ' : '交付 ') + md(r.currentPlan);
  const changed = r.changes.at(-1);
  const reminder = item ? [item.shortTitle, item.when].join(' · ') : changed
    ? '改期 ' + md(changed.prior) + ' → ' + md(changed.next) : r.id;
  const blocked = !mark?.fixed && mark?.target.kind === 'task' && current?.tasks.find(t => t.id === mark.target.id);
  const notice = mark?.fixed ? mark.label : risks || (blocked && current && w > 540
    ? taskName(blocked, current) + '受阻' : mark?.label);
  const showNotice = notice && (mark?.fixed || risks || mark?.label !== '需求说明');
  const pin = (at: number) => at >= 0 && at <= w;
  const captions = stops.flatMap(s => {
    const at = x(s.x), now = s.source.state === 'current', next = s.id === r.nextNode?.id;
    if ((!s.date || !pin(at)) && !now && !next) return [];
    const priority = now ? 5 : next ? 4 : s.dateAnchor ? 3 : 1;
    const caption = !s.date ? '日期未知' : (now ? '当前 ' : next ? '下一步 ' : !ownsDate(s) ? '同日 '
      : s.source.actualDate ? '实际 ' : '计划 ') + md(s.date);
    const boundary = !s.date ? '' : at < 0 ? '← ' : at > w ? ' →' : '';
    return [{ id: s.id, priority, width: Math.max(77, captionWidth(s.source.title, 13), captionWidth(boundary + caption, 11)),
      x: clamp(at, 0, w), at, s, caption, boundary }];
  });
  const positions = packCaptions(captions, w, 3, 6);
  const goCurrent = () => nav.current(r.id);
  const alert = !!risks || mark?.target.kind === 'task' && !mark.fixed;
  return h('div', { key: 'inline/' + r.id, className: 'wn-inline', 'data-inline': r.id, 'data-ink': row.hue,
    style: { top: y, '--ceiling': -pitch / 2 - 6 + 'px' } },
    h('div', { className: 'wn-inline-head' },
      h('button', { type: 'button', 'data-map-req': r.id, 'data-place': r.id, 'data-label': r.id,
        title: r.id + ' · ' + r.title, className: 'wn-inline-title', onClick: () => nav.go(title) }, r.title),
      h('button', { type: 'button', className: late ? 'wn-danger' : '', 'data-place': r.id, 'data-plan': r.currentPlan,
        onClick: () => ui.open(title) }, icon(h, 'flag', 13), due),
      h('button', { type: 'button', className: 'wn-inline-mine', 'data-place': item?.id ?? r.id, 'data-mine-task': item?.id,
        'data-mine-tone': item?.tone, title: item?.title ?? r.title,
        onClick: () => item ? ui.goTask(item) : changed ? ui.open(route.changes.at(-1) ?? title) : goCurrent() },
        item && h('i', null, '我'), reminder),
      !!showNotice && h('button', { type: 'button', className: 'wn-inline-note' + (alert ? ' wn-urgent' : ''),
        'data-place': current?.id, 'data-spot': risks && !mark?.fixed ? undefined : mark?.target.id, title: risks && !mark?.fixed ? '查看' + current?.title : mark?.reason,
        onClick: () => !mark || risks && !mark.fixed ? goCurrent() : ui.read(mark) },
        icon(h, mark?.fixed ? 'bookmark' : alert ? 'alert' : mark?.target.kind ?? 'document', 14), notice)),
    pin(x(finish.x)) && h('button', { type: 'button', className: 'wn-inline-flag', 'data-place': r.id,
      title: due, 'aria-label': r.title + ' · ' + due, style: { left: x(finish.x) + 6 }, onClick: () => ui.open(title) }),
    stops.map(s => {
      if (!s.date || !pin(x(s.x)) || !ownsDate(s)) return null;
      return h('button', { key: 'pin/' + s.id, type: 'button', className: 'wn-inline-pin',
        'data-pin': s.id, 'data-phase': s.id, 'data-place': s.id, title: s.source.title,
        'aria-label': [r.title, s.source.title, phaseState[s.source.state], md(s.date)].join(' · '),
        style: { left: x(s.x), width: Math.min(36, Math.max(18, px)) }, onClick: () => nav.go(s) });
    }),
    captions.map(({ s, caption, boundary, at, width }) => {
      const center = positions.get(s.id);
      if (center == null) return null;
      return h('button', { key: 'name/' + s.id, type: 'button', 'data-place': s.id, 'data-label': s.id,
        'data-same-day': !ownsDate(s) ? s.dateAnchor : undefined,
        className: 'wn-inline-phase ' + s.source.state,
        style: { left: center, width }, onClick: () => nav.go(s) },
        s.date && pin(at) && Math.abs(center - at) > 12 && h('svg', { 'aria-hidden': true, className: 'wn-leader' },
          h('path', { d: 'M' + (at - center) + ' -7 L0 2', fill: 'none', stroke: 'currentColor' })),
        h('b', null, s.source.title), h('small', null, at < 0 ? boundary : '', caption, at > w ? boundary : ''));
    }));
}
