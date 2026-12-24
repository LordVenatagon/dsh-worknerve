import { compactAssignment, mapAssignment } from './personalPanel.ts';
import { msg, term } from '../i18n/locale.ts';
import { md, phaseState, taskName } from '../domain/data.ts';
import { calendarMarksFit, clamp, ownsDate, projection, rowPitch, unit, type Route } from '../domain/geometry.ts';
import { stageMarks } from './stageMarks.ts';
import { intervalLabel } from '../domain/workIntervals.ts';
import { phaseSummary } from '../domain/phaseTime.ts';
import { captionWidth, packCaptions } from '../domain/rail.ts';
import { verificationRisk } from '../domain/progress.ts';
import { finishLabel, shortDocument, urgent } from '../domain/signals.ts';
import { rowLayerButton } from '../layers/layerView.ts';
import { icon, type UI } from '../shell/ui.ts';

/** On a tablet or phone the index is a drawer. Keep the same rows and
 * calendar as desktop. Put the name and the work that needs attention
 * above its line, even if every date on that line is outside the viewport. */
export function inlineRoute(ui: UI, route: Route, y: number, rowHeight = ui.nav.c.z * rowPitch) {
  const { targets, named, marked, grouped, reserved, inlineChoice } = stageMarks(ui, route, 0, rowHeight);
  const { h, nav, v } = ui;
  const { row, stops, title, finish } = route;
  const { r, current, late } = row;
  const { x, px } = projection(nav.c, nav.d);
  const w = nav.d.width;
  const pitch = rowHeight;
  const phone = nav.handset && pitch >= 194;
  const compact = pitch < 124;
  const dense = pitch < 30;
  const automatic = ui.layers.enabled == null;
  const mine = compact ? compactAssignment(ui, r.id) : undefined;
  const assignment = !compact && mapAssignment(ui, r.id);
  const mark = ui.marks.get(r.id);
  const risks = verificationRisk(v, r.id, current);
  const due = ui.nav.caption(finishLabel(row));
  const pending = nav.world.today.readings.byReq.get(r.id)?.filter(a => ui.unread.has(a.key)) ?? [];
  const changed = r.changes.at(-1);
  const reminder = changed
    ? msg('改期 ') + md(changed.prior) + ' → ' + md(changed.next) : r.id;
  const blocked = current?.tasks.filter(t => t.state === 'blocked' && ui.layers.includes(r.id, 'task', t.id)) ?? [];
  const highlightBlock = blocked.length && (!automatic || mark?.target.kind === 'task');
  const mineShowsBlock = dense && blocked.length === 1 && blocked[0].id === mine?.item.id;
  const issue = risks || (highlightBlock ? blocked.length + msg(' 受阻') : '');
  const notice = mark?.fixed ? mark.label : !issue ? mark?.label : !risks && !assignment && w > 540 && current
    ? taskName(blocked[0], current) + msg('受阻') : msg('阶段') + ' · ' + issue;
  const showNotice = notice && (mark?.fixed || issue || mark?.label !== msg('需求说明'));
  const pin = (at: number) => at >= 0 && at <= w;
  const captions = stops.flatMap(s => {
    const at = x(s.x), now = s.source.state === 'current', next = s.id === r.nextNode?.id;
    if ((phone || !s.date || !pin(at)) && !now && !next) return [];
    const priority = now ? 5 : next ? 4 : s.dateAnchor ? 3 : 1;
    const primary = s.timing.actual?.band ?? s.timing.plan?.band;
    const time = primary ? intervalLabel({ ...primary, planned: false }) : undefined;
    const caption = phone && time ? time : named.has(s) ? phaseSummary(s.source, s.timing).caption : !s.date ? msg('日期未知') : (now ? msg('当前 ') : next ? msg('下一步 ') : !ownsDate(s) ? msg('同日 ')
      : s.source.actualDate ? msg('实际 ') : msg('计划 ')) + md(s.date);
    const boundary = !s.date || named.has(s) || phone ? '' : at < 0 ? '← ' : at > w ? ' →' : '';
    return [{ id: s.id, priority, width: phone ? Math.min(w / 2 - 13, Math.max(96, captionWidth(s.source.title, 15), captionWidth(boundary + caption, 13)))
      : Math.max(77, captionWidth(s.source.title, 13), captionWidth(boundary + caption, 11)),
      x: clamp(named.has(s) && s.timing.center != null ? x(s.timing.center * unit) : at, 0, w), at, s, caption, boundary }];
  });
  const positions = packCaptions(captions, w, 3, 6);
  // A parallel track can cross a neighboring phase's caption even when
  // their date anchors are far apart. Keep captions below the last track.
  const lower = Math.max(0, ...reserved.map(b => b.y + b.h / 2));
  const labelTop = Math.max(phone ? 22 : 13, lower + 2);
  const labelHeight = Math.min(phone ? 45 : 38, pitch / 2 - nav.rowLift - labelTop - 1);
  const pair = captions.filter(c => c.s.id === r.nextNode?.id || c.s.id === current?.id);
  const outside = phone && pair.length && pair.every(c => c.s.date) &&
    (pair.every(c => c.at < 0) ? 'before' : pair.every(c => c.at > w) ? 'after' : '');
  const anchorPhase = pair.find(c => c.s.id === current?.id) ?? pair[0];
  const goCurrent = () => ui.current(r.id);
  const docs = (nav.world.today.readings.byReq.get(r.id) ?? [])
    .filter(f => f.target.kind === 'document' && f.when != null && pin(x(f.when * unit)));
  // Reading an older or newer entry must not replace the time anchor.
  const reading = nav.located;
  const located = reading?.req === r.id && reading.when != null && pin(x(reading.when * unit)) ? reading : undefined;
  const lead = compact || located || !automatic ? undefined : docs[0];
  const alert = !!risks || (!!issue && !mineShowsBlock);
  const showMark = (automatic || alert || mark?.fixed) && showNotice && !(phone && mark && !alert && !mark.fixed &&
    (lead?.target.id === mark.target.id || mark.target.kind === 'evidence' && !pending.length));
  const showReminder = automatic && (!phone || (changed && !late && changed.occurredAt && v.businessDate(changed.occurredAt) === v.today));
  const doc = lead && v.documents.get(lead.target.id);
  const at = lead ? x(lead.when! * unit) : 0;
  const flag = x(finish.x);
  const showFlag = pin(flag) && calendarMarksFit(nav.c);
  const space = showFlag ? (flag > w / 2 ? [6, flag - 14] : [flag + 25, w - 6]) : [6, w - 6];
  const extra = (docs.length > 1 ? 44 + Math.max(0, String(docs.length - 1).length - 1) * 7 : 18) + (phone ? 19 : 0);
  const room = space[1] - space[0];
  const name = doc ? shortDocument(doc.title, doc.kind) : '';
  const compactName = name.endsWith(msg('复测报告')) ? msg('复测报告') : name.endsWith(msg('修复记录')) ? msg('修复记录') : msg('交付物');
  const docText = [name + ' ' + doc?.version, compactName + ' ' + doc?.version, compactName, msg('文档')]
    .find(s => captionWidth(s, phone ? 13 : 12) + extra <= room) ?? '';
  const docWidth = captionWidth(docText, phone ? 13 : 12) + extra;
  const center = clamp(at, space[0] + docWidth/2, space[1] - docWidth/2);
  const focused = located?.compact;
  const focusWidth = Math.min(room, captionWidth(focused ?? '', phone ? 13 : 12) + (phone ? 35 : 17));
  const anchor = located ? x(located.when! * unit) : 0;
  const focusAt = clamp(anchor, space[0] + focusWidth/2, space[1] - focusWidth/2);
  const badge = pending.length > 0 && h('button', { type: 'button', className: 'wn-row-news',
    'data-row-news': r.id, 'aria-label': r.title + ' · ' + pending.length + msg(' 条新变化'),
    onClick: () => ui.summary({ kind: 'activity', req: r.id }) }, icon(h, 'activity', 13), pending.length);
  const stem = phone ? 20 : 16;
  return h('div', { key: 'inline/' + r.id, className: phone ? 'wn-inline wn-touch-lane' : 'wn-inline', 'data-inline': r.id, 'data-arrival': ui.live.has(r.id), 'data-ink': row.hue, 'data-compact': compact,
    style: { top: y, '--pin-height': Math.min(24, pitch * .28) + 'px', '--ceiling': -Math.min(128, pitch / 2 + nav.rowLift) + 'px' } },
    compact ? h('div', { className: 'wn-inline-compact', 'data-dense': dense,
      style: { height: clamp(pitch * .39, 12, 32), fontSize: clamp(pitch * .36, 10, 15) } },
      h('button', { type: 'button', 'data-requirement': r.id, 'data-map-req': r.id, 'data-place': r.id, 'data-label': r.id,
        title: r.id + ' · ' + r.title, className: 'wn-inline-title', onClick: () => ui.visit(title) }, r.title),
      rowLayerButton(ui, r.id, true),
      mine?.button,
      current && h('button', { type: 'button', 'data-current': r.id, 'data-place': current.id,
        className: alert ? 'wn-urgent' : '', onClick: goCurrent },
        alert && icon(h, 'alert', dense ? 10 : 13), h('span', null, current.title)),
      pitch >= 50 && h('button', { type: 'button', className: late ? 'wn-danger' : urgent(row.delivery) ? 'wn-urgent' : '',
        'data-place': r.id, onClick: () => ui.open(title) }, due), inlineChoice)
    : h('div', { className: 'wn-inline-head' },
      h('div', { className: 'wn-inline-name' }, h('button', { type: 'button', 'data-requirement': r.id, 'data-map-req': r.id, 'data-place': r.id, 'data-label': r.id,
        title: r.id + ' · ' + r.title, className: 'wn-inline-title', onClick: () => ui.visit(title) }, r.title), badge,
        assignment && rowLayerButton(ui, r.id, true)),
      h('button', { type: 'button', className: late ? 'wn-danger' : urgent(row.delivery) ? 'wn-urgent' : '', 'data-place': r.id, 'data-plan': r.currentPlan,
        'data-attention': urgent(row.delivery) ? row.delivery?.state : undefined,
        onClick: () => ui.open(title) }, icon(h, 'flag', 13), due),
      h('div', { className: 'wn-inline-context' },
        !assignment && rowLayerButton(ui, r.id),
        assignment || (!!showReminder && h('button', { type: 'button', className: 'wn-inline-mine', 'data-place': r.id,
          title: r.title, onClick: () => changed ? ui.open(route.changes.at(-1) ?? title) : goCurrent() }, reminder)),
        !!showMark && h('button', { type: 'button', className: 'wn-inline-note' + (alert ? ' wn-urgent' : ''),
          'data-place': current?.id, 'data-spot': alert && !mark?.fixed ? undefined : mark?.target.id, title: alert && !mark?.fixed ? msg('查看') + current?.title : mark?.reason,
          onClick: () => !mark || alert && !mark.fixed ? goCurrent() : ui.read(mark) },
          icon(h, mark?.fixed ? 'bookmark' : alert ? 'alert' : mark?.target.kind ?? 'document', 14), h('span', null, notice)))),
    !!outside && !lead && !located && h('button', { type: 'button', className: 'wn-out-of-time',
      'data-outside': outside, 'data-place': r.id,
      'aria-label': r.title + msg(' · 定位当前进度 ') + md(anchorPhase.s.date!),
      onClick: () => {
        // Reframe only time. Keep the finger's lane steady and both milestones visible when they fit.
        const other = pair.find(c => c !== anchorPhase);
        const center = other && Math.abs(other.at - anchorPhase.at) <= w - 48
          ? (other.s.x + anchorPhase.s.x) / 2 : anchorPhase.s.x;
        ui.locateDay(center / unit);
      } },
      outside === 'before' && icon(h, 'chevron-left', 15), msg('定位进度 '), md(anchorPhase.s.date), outside === 'after' && icon(h, 'chevron-right', 15)),
    located && h('button', { type: 'button', className: 'wn-inline-doc wn-located', 'data-located': located.target.id,
      'data-place': r.id, title: located.hint, 'aria-label': located.hint, 'data-plan-date': located.planDate,
      style: { left: focusAt, width: focusWidth }, onClick: () => ui.open(located.target) },
      icon(h, located.target.kind, 13), h('span', null, focused),
      h('svg', { className: 'wn-fact-stem', 'aria-hidden': true },
        h('path', { d: 'M0 9 L' + (anchor - focusAt) + ' ' + (stem + 1), stroke: 'currentColor' }),
        h('circle', { cx: anchor - focusAt, cy: stem + 1, r: 2, fill: 'currentColor' }))),
    lead && doc && docText && h('button', { type: 'button', className: 'wn-inline-doc',
      'data-material': doc.id, 'data-spot': !showMark && mark?.target.id === doc.id ? doc.id : undefined, 'data-unread': docs.some(d => ui.unread.has(d.key)), 'data-place': r.id,
      'aria-label': r.title + ' · ' + doc.title + ' ' + doc.version + ' · ' + v.time(doc.updatedAt) + ' · ' + docs.length + msg(' 份交付物'),
      style: { left: center, width: docWidth },
      onClick: () => ui.open(docs.length === 1 ? lead.target : { ...lead.target, cluster: docs.map(d => d.target) }) },
      icon(h, 'document', 13), docText, docs.length > 1 && h('b', null, '+' + (docs.length - 1)),
      h('svg', { className: 'wn-fact-stem', 'aria-hidden': true }, docs.map(d => {
        const offset = x(d.when! * unit) - center;
        return h('g', { key: d.key }, h('path', { d: 'M' + clamp(offset,-docWidth/2,docWidth/2) + ' 9 L' + offset + ' ' + stem,
          fill: 'none', stroke: 'currentColor' }), h('circle', { cx: offset, cy: stem, r: 2.2, fill: 'currentColor' }));
      }))),
    !compact && showFlag && h('button', { type: 'button', className: 'wn-inline-flag', 'data-place': r.id,
      title: due, 'aria-label': r.title + ' · ' + due, style: { left: x(finish.x) + 6 }, onClick: () => ui.open(title) }),
    y > -12 && y < nav.d.height + 12 && targets,
    stops.map(s => {
      if (!s.date || !pin(x(s.x)) || !ownsDate(s) || grouped.has(s) || marked.has(s)) return null;
      return h('button', { key: 'pin/' + s.id, type: 'button', className: 'wn-inline-pin',
        'data-pin': s.id, 'data-phase': s.id, 'data-place': s.id, title: s.source.title,
        'aria-label': [r.title, s.source.title, term(phaseState[s.source.state]), md(s.date)].join(' · '),
        style: { left: x(s.x), width: Math.min(phone ? 42 : 36, Math.max(18, px)) }, onClick: () => ui.visit(s) });
    }),
    !compact && captions.map(({ s, caption, boundary, at, width }) => {
      const center = phone ? w * (s.id === current?.id ? .25 : .75) : positions.get(s.id);
      if (center == null) return null;
      const node = row.nodes.find(d => d.targetId === s.id);
      return h('button', { key: 'name/' + s.id, type: 'button', 'data-place': s.id, 'data-label': s.id,
        'data-same-day': !ownsDate(s) ? s.dateAnchor : undefined,
        'data-due-node': node?.state,
        className: 'wn-inline-phase ' + s.source.state, 'data-named': !phone && named.has(s),
        'aria-label': [s.source.title, term(phaseState[s.source.state]), phaseSummary(s.source, s.timing).detail].join(' · '),
        style: { left: center, width: phone ? w / 2 - 14 : width, top: labelTop, minHeight: labelHeight }, onClick: () => ui.visit(s) },
        !phone && !named.has(s) && s.date && pin(at) && Math.abs(center - at) > 12 && h('svg', { 'aria-hidden': true, className: 'wn-leader' },
          h('path', { d: 'M' + (at - center) + ' -7 L0 2', fill: 'none', stroke: 'currentColor' })),
        (phone || !named.has(s)) && h('b', null, phone && h('em', null, term(phaseState[s.source.state])), s.source.title),
        (labelHeight >= 27 || !phone && named.has(s)) && h('small', { 'data-attention': urgent(node) ? node?.state : undefined }, at < 0 ? boundary : '', caption, at > w ? boundary : ''));
    }));
}
