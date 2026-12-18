import { md, phaseState, taskName } from './data.ts';
import { clamp, ownsDate, projection, rowPitch, unit, type Route } from './geometry.ts';
import { captionWidth, packCaptions } from './rail.ts';
import { verificationRisk } from './progress.ts';
import { finishLabel, shortDocument, urgent } from './signals.ts';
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
  const phone = nav.handset && pitch >= 194;
  const item = mine?.byReq.get(r.id)?.[0];
  const mark = ui.marks.get(r.id);
  const risks = verificationRisk(v, r.id, current);
  const due = finishLabel(row);
  const pending = nav.world.today.readings.byReq.get(r.id)?.filter(a => ui.unread.has(a.key)) ?? [];
  const changed = r.changes.at(-1);
  const redundant = phone && item && item.plannedDate &&
    (item.plannedDate === row.delivery?.date || row.nodes.some(n => n.date === item.plannedDate));
  const reminder = item ? redundant ? item.shortTitle : [item.shortTitle, item.when].join(' · ') : changed
    ? '改期 ' + md(changed.prior) + ' → ' + md(changed.next) : r.id;
  const blocked = !mark?.fixed && mark?.target.kind === 'task' && current?.tasks.find(t => t.id === mark.target.id);
  const notice = mark?.fixed ? mark.label : risks || (blocked && current && w > 540
    ? taskName(blocked, current) + '受阻' : mark?.label);
  const showNotice = notice && (mark?.fixed || risks || mark?.label !== '需求说明');
  const pin = (at: number) => at >= 0 && at <= w;
  const captions = stops.flatMap(s => {
    const at = x(s.x), now = s.source.state === 'current', next = s.id === r.nextNode?.id;
    if ((phone || !s.date || !pin(at)) && !now && !next) return [];
    const priority = now ? 5 : next ? 4 : s.dateAnchor ? 3 : 1;
    const caption = !s.date ? '日期未知' : (now ? '当前 ' : next ? '下一步 ' : !ownsDate(s) ? '同日 '
      : s.source.actualDate ? '实际 ' : '计划 ') + md(s.date);
    const boundary = !s.date ? '' : at < 0 ? '← ' : at > w ? ' →' : '';
    return [{ id: s.id, priority, width: phone ? Math.min(w / 2 - 13, Math.max(96, captionWidth(s.source.title, 15), captionWidth(boundary + caption, 13)))
      : Math.max(77, captionWidth(s.source.title, 13), captionWidth(boundary + caption, 11)),
      x: clamp(at, 0, w), at, s, caption, boundary }];
  });
  const positions = packCaptions(captions, w, 3, 6);
  const pair = captions.filter(c => c.s.id === r.nextNode?.id || c.s.id === current?.id);
  const outside = phone && pair.length && pair.every(c => c.s.date) &&
    (pair.every(c => c.at < 0) ? 'before' : pair.every(c => c.at > w) ? 'after' : '');
  const anchorPhase = pair.find(c => c.s.id === current?.id) ?? pair[0];
  const goCurrent = () => nav.current(r.id);
  const docs = (nav.world.today.readings.byReq.get(r.id) ?? [])
    .filter(f => f.target.kind === 'document' && f.when != null && pin(x(f.when * unit)));
  // Reading an older or newer entry must not replace the time anchor.
  const reading = nav.located;
  const located = reading?.req === r.id && reading.when != null && pin(x(reading.when * unit)) ? reading : undefined;
  const lead = located ? undefined : docs[0];
  const alert = !!risks || mark?.target.kind === 'task' && !mark.fixed;
  const showMark = showNotice && !(phone && mark && !alert && !mark.fixed &&
    (lead?.target.id === mark.target.id || mark.target.kind === 'evidence' && !pending.length));
  const showReminder = !phone || item || (changed && !late && (changed.occurredAt && v.time(changed.occurredAt).startsWith(v.today)));
  const doc = lead && v.documents.get(lead.target.id);
  const at = lead ? x(lead.when! * unit) : 0;
  const flag = x(finish.x);
  const space = pin(flag) ? (flag > w / 2 ? [6, flag - 14] : [flag + 25, w - 6]) : [6, w - 6];
  const extra = (docs.length > 1 ? 44 + Math.max(0, String(docs.length - 1).length - 1) * 7 : 18) + (phone ? 19 : 0);
  const room = space[1] - space[0];
  const name = doc ? shortDocument(doc.title, doc.kind) : '';
  const compactName = name.endsWith('复测报告') ? '复测报告' : name.endsWith('修复记录') ? '修复记录' : '交付物';
  const docText = [name + ' ' + doc?.version, compactName + ' ' + doc?.version, compactName, '文档']
    .find(s => captionWidth(s, phone ? 13 : 12) + extra <= room) ?? '';
  const docWidth = captionWidth(docText, phone ? 13 : 12) + extra;
  const center = clamp(at, space[0] + docWidth/2, space[1] - docWidth/2);
  const focused = located && v.time(located.at).slice(11,16) + ' ' +
    (located.target.kind === 'change' ? located.detail : located.title);
  const focusWidth = Math.min(room, captionWidth(focused ?? '', phone ? 13 : 12) + (phone ? 35 : 17));
  const anchor = located ? x(located.when! * unit) : 0;
  const focusAt = clamp(anchor, space[0] + focusWidth/2, space[1] - focusWidth/2);
  const badge = pending.length > 0 && h('button', { type: 'button', className: 'wn-row-news',
    'data-row-news': r.id, 'aria-label': r.title + ' · ' + pending.length + ' 条新变化',
    onClick: () => ui.summary({ kind: 'activity', req: r.id }) }, icon(h, 'activity', 13), pending.length);
  const stem = phone ? 20 : 16;
  return h('div', { key: 'inline/' + r.id, className: phone ? 'wn-inline wn-touch-lane' : 'wn-inline', 'data-inline': r.id, 'data-arrival': ui.live.has(r.id), 'data-ink': row.hue,
    style: { top: y, '--ceiling': -pitch / 2 - (phone ? 14 : 6) + 'px' } },
    h('div', { className: 'wn-inline-head' },
      h('div', { className: 'wn-inline-name' }, h('button', { type: 'button', 'data-map-req': r.id, 'data-place': r.id, 'data-label': r.id,
        title: r.id + ' · ' + r.title, className: 'wn-inline-title', onClick: () => nav.go(title) }, r.title), badge),
      h('button', { type: 'button', className: late ? 'wn-danger' : urgent(row.delivery) ? 'wn-urgent' : '', 'data-place': r.id, 'data-plan': r.currentPlan,
        'data-attention': urgent(row.delivery) ? row.delivery?.state : undefined,
        onClick: () => ui.open(title) }, icon(h, 'flag', 13), due),
      h('div', { className: 'wn-inline-context' },
        !!showReminder && h('button', { type: 'button', className: 'wn-inline-mine', 'data-place': item?.id ?? r.id, 'data-mine-task': item?.id,
          'data-mine-tone': item?.tone, title: item?.title ?? r.title,
          onClick: () => item ? ui.goTask(item) : changed ? ui.open(route.changes.at(-1) ?? title) : goCurrent() },
          item && h('i', null, '我'), reminder),
        !!showMark && h('button', { type: 'button', className: 'wn-inline-note' + (alert ? ' wn-urgent' : ''),
          'data-place': current?.id, 'data-spot': risks && !mark?.fixed ? undefined : mark?.target.id, title: risks && !mark?.fixed ? '查看' + current?.title : mark?.reason,
          onClick: () => !mark || risks && !mark.fixed ? goCurrent() : ui.read(mark) },
          icon(h, mark?.fixed ? 'bookmark' : alert ? 'alert' : mark?.target.kind ?? 'document', 14), notice))),
    !!outside && !lead && !located && h('button', { type: 'button', className: 'wn-out-of-time',
      'data-outside': outside, 'data-place': r.id,
      'aria-label': r.title + ' · 定位当前进度 ' + md(anchorPhase.s.date!),
      onClick: () => {
        // Reframe only time. Keep the finger's lane steady and both milestones visible when they fit.
        const other = pair.find(c => c !== anchorPhase);
        const center = other && Math.abs(other.at - anchorPhase.at) <= w - 48
          ? (other.s.x + anchorPhase.s.x) / 2 : anchorPhase.s.x;
        nav.locate(center / unit);
      } },
      outside === 'before' && icon(h, 'chevron-left', 15), '定位进度', outside === 'after' && icon(h, 'chevron-right', 15)),
    located && h('button', { type: 'button', className: 'wn-inline-doc wn-located', 'data-located': located.target.id,
      'data-place': r.id, title: v.time(located.at) + ' · ' + located.title + ' · ' + located.detail,
      style: { left: focusAt, width: focusWidth }, onClick: () => ui.open(located.target) },
      icon(h, located.target.kind, 13), h('span', null, focused),
      h('svg', { className: 'wn-fact-stem', 'aria-hidden': true },
        h('path', { d: 'M0 9 L' + (anchor - focusAt) + ' ' + (stem + 1), stroke: 'currentColor' }),
        h('circle', { cx: anchor - focusAt, cy: stem + 1, r: 2, fill: 'currentColor' }))),
    lead && doc && docText && h('button', { type: 'button', className: 'wn-inline-doc',
      'data-material': doc.id, 'data-spot': !showMark && mark?.target.id === doc.id ? doc.id : undefined, 'data-unread': docs.some(d => ui.unread.has(d.key)), 'data-place': r.id,
      'aria-label': r.title + ' · ' + doc.title + ' ' + doc.version + ' · ' + v.time(doc.updatedAt) + ' · ' + docs.length + ' 份交付物',
      style: { left: center, width: docWidth },
      onClick: () => ui.open(docs.length === 1 ? lead.target : { ...lead.target, cluster: docs.map(d => d.target) }) },
      icon(h, 'document', 13), docText, docs.length > 1 && h('b', null, '+' + (docs.length - 1)),
      h('svg', { className: 'wn-fact-stem', 'aria-hidden': true }, docs.map(d => {
        const offset = x(d.when! * unit) - center;
        return h('g', { key: d.key }, h('path', { d: 'M' + clamp(offset,-docWidth/2,docWidth/2) + ' 9 L' + offset + ' ' + stem,
          fill: 'none', stroke: 'currentColor' }), h('circle', { cx: offset, cy: stem, r: 2.2, fill: 'currentColor' }));
      }))),
    pin(x(finish.x)) && h('button', { type: 'button', className: 'wn-inline-flag', 'data-place': r.id,
      title: due, 'aria-label': r.title + ' · ' + due, style: { left: x(finish.x) + 6 }, onClick: () => ui.open(title) }),
    stops.map(s => {
      if (!s.date || !pin(x(s.x)) || !ownsDate(s)) return null;
      return h('button', { key: 'pin/' + s.id, type: 'button', className: 'wn-inline-pin',
        'data-pin': s.id, 'data-phase': s.id, 'data-place': s.id, title: s.source.title,
        'aria-label': [r.title, s.source.title, phaseState[s.source.state], md(s.date)].join(' · '),
        style: { left: x(s.x), width: Math.min(phone ? 42 : 36, Math.max(18, px)) }, onClick: () => nav.go(s) });
    }),
    captions.map(({ s, caption, boundary, at, width }) => {
      const center = positions.get(s.id);
      if (center == null) return null;
      const node = row.nodes.find(d => d.targetId === s.id);
      return h('button', { key: 'name/' + s.id, type: 'button', 'data-place': s.id, 'data-label': s.id,
        'data-same-day': !ownsDate(s) ? s.dateAnchor : undefined,
        'data-due-node': node?.state,
        className: 'wn-inline-phase ' + s.source.state,
        style: { left: center, width }, onClick: () => nav.go(s) },
        s.date && pin(at) && Math.abs(center - at) > 12 && h('svg', { 'aria-hidden': true, className: 'wn-leader' },
          h('path', { d: 'M' + (at - center) + ' -7 L0 2', fill: 'none', stroke: 'currentColor' })),
        h('b', null, s.source.title), h('small', { 'data-attention': urgent(node) ? node?.state : undefined }, at < 0 && !outside ? boundary : '', caption, at > w && !outside ? boundary : ''));
    }));
}
