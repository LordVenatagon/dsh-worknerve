import { language, msg, runCount, term } from '../i18n/locale.ts';
import { phaseHint, phaseReferences, phaseRibbon } from './phaseRibbon.ts';
import { phaseSummary } from '../domain/phaseTime.ts';
import { intervalLabel } from '../domain/workIntervals.ts';
import { changeCount, shortDocument, urgent, type Reading } from '../domain/signals.ts';
import { day, md, phaseState, taskName } from '../domain/data.ts';
import { clamp, ownsDate, projection, unit, type Branch, type Route, type Stop } from '../domain/geometry.ts';
import { completion, schedule } from '../domain/progress.ts';
import { tone } from '../domain/moments.ts';
import { captionWidth, packCaptions } from '../domain/rail.ts';
import { control, icon, type UI } from '../shell/ui.ts';

// The lifecycle has one shared track below the phase line. Keep the plan
// flag at its real date, move only captions and show each actual time stem.
function datedMaterial(ui: UI, route: Route, finish: number) {
  const { h, nav, v, open } = ui;
  const { x } = projection(nav.lens, nav.d);
  const width = nav.d.width;
  const req = route.row.r.id;
  const placed = (nav.world.today.readings.byReq.get(req) ?? []).flatMap(f => {
    if (!ui.layers.includes(req, f.target.kind, f.target.id) || !['document', 'change'].includes(f.target.kind) || f.when == null) return [];
    const at = x(f.when * unit);
    return at >= 0 && at <= width ? [{ f, at }] : [];
  }).sort((a, b) => a.at - b.at);
  const en = language() === 'en';
  const caption = (f: Reading) => {
    const d = f.target.kind === 'document' && v.documents.get(f.target.id);
    if (d) return shortDocument(d.title, d.kind) + ' ' + d.version;
    if (f.target.kind === 'change') {
      const idx = Number(f.target.id.split('/').at(-1));
      const ch = Number.isFinite(idx) ? route.row.r.changes[idx] : undefined;
      if (ch) return (en ? 'Moved → ' : '改期 → ') + md(ch.next);
    }
    return f.title;
  };
  function pack(points: typeof placed, left: number, right: number) {
    if (!points.length || right - left < 70) return [];
    const room = right - left;
    const groups: (typeof placed)[] = [];
    const stride = Math.max(40, (points.at(-1)!.at - points[0].at) / Math.max(1, Math.floor(room / 100)));
    for (const p of points) {
      const last = groups.at(-1);
      if (last && p.at - last[0].at < stride && p.f.target.kind === last[0].f.target.kind) last.push(p);
      else groups.push([p]);
    }
    const compact = !nav.gutter;
    const gap = compact ? 6 : 10;
    const margin = compact ? 5 : 8;
    // At tight scales combine the nearest labels, never trim the members.
    const size = (group: typeof placed) => Math.min(room - margin * 2,
      captionWidth(caption(group.at(-1)!.f), 12) + 24 + (group.length > 1 ? 28 : 0));
    while (groups.length > 1 && groups.reduce((n, g) => n + size(g) + gap, gap) > room) {
      let nearest = 0, min = Infinity;
      for (let i = 1; i < groups.length; i++) {
        const gapDist = groups[i][0].at - groups[i-1].at(-1)!.at;
        if (gapDist < min) { nearest = i - 1; min = gapDist; }
      }
      groups[nearest].push(...groups.splice(nearest + 1, 1)[0]);
    }
    const labels = groups.map(group => {
      const { f, at } = group.at(-1)!;
      return { id: f.key, group, f, width: size(group), x: clamp(at - left, 0, room) };
    });
    const positions = packCaptions(labels, room, gap, margin);
    return labels.flatMap(({ id, group, f, width: size }) => {
      const pos = positions.get(id);
      if (pos == null) return [];
      const center = left + pos;
      const hint = group.map(p => v.time(p.f.at) + ' · ' + p.f.title + ' · ' + p.f.detail).join('；');
      const members = group.slice().reverse().map(p => p.f.target);
      return [h('button', { type: 'button', key: id, className: 'wn-life-material', 'data-place': req,
        'data-life-material': f.target.id, 'data-kind': f.target.kind, 'data-unread': group.some(p => ui.unread.has(p.f.key)),
        style: { left: center, width: size }, 'aria-label': hint,
        onClick: () => open(members.length === 1 ? f.target : { ...f.target, cluster: members }) },
        icon(h, f.target.kind, 13), h('span', null, caption(f)), members.length > 1 && h('b', null, '+' + (members.length - 1)),
        h('svg', { className: 'wn-fact-stem', 'aria-hidden': true }, group.map(p => {
          const delta = p.at - center;
          return h('g', { key: p.f.key, 'data-life-time': p.f.target.id },
            h('path', { d: 'M' + clamp(delta,-size/2,size/2) + ' -12 L' + delta + ' -20', fill: 'none', stroke: 'currentColor' }),
            h('circle', { cx: delta, cy: -20, r: 2.2, fill: 'currentColor' }));
        })))];
    });
  }
  const flagGap = nav.gutter ? 42 : 24;
  if (finish <= 0 || finish > width) return pack(placed, 0, width);
  if (finish < 174) return pack(placed, finish + flagGap, width);
  if (width - finish < 174) return pack(placed, 0, finish - flagGap);
  return [...pack(placed.filter(p => p.at < finish), 0, finish - flagGap),
    ...pack(placed.filter(p => p.at >= finish), finish + flagGap, width)];
}

export function lifecycle(ui: UI, route: Route) {
  const { h, nav, v, open } = ui;
  const { row, stops } = route;
  const { r } = row;
  const { x } = projection(nav.lens, nav.d);
  const w = nav.d.width, compact = !nav.gutter;
  const center = compact ? (nav.handset ? 51 : 43) : 58;
  const enter = (s: Stop) => ui.visit(s);
  const ribbon = phaseRibbon(ui, route, stops, 'requirement', x, center, enter);
  // Keep the label of a narrow stage outside its true time interval.
  const callouts = stops.flatMap(s => {
    if (ribbon.named.has(s) || (!s.date && s.timing.center == null)) return [];
    const anchor = s.timing.center != null ? x(s.timing.center * unit) : x(s.x);
    return [{ id: s.id, s, x: anchor, width: captionWidth(s.source.title, 13),
      priority: s.source.state === 'current' ? 4 : s.source.state === 'next' ? 3 : 1 }];
  });
  const captions = packCaptions(callouts, w, 5, 6);
  function caption({ s, x: anchor }: typeof callouts[number]) {
    const left = captions.get(s.id);
    if (left == null) return null;
    const hint = phaseHint(route, s);
    return h('button', { type: 'button', key: s.id, 'data-place': s.id,
      'data-phase': !ownsDate(s) ? s.id : undefined, 'data-same-day': !ownsDate(s) ? s.dateAnchor : undefined,
      'aria-label': hint, className: 'wn-stage-caption', style: { left }, onClick: () => enter(s) },
      h('span', null, s.source.title),
      h('svg', { className: 'wn-leader', 'aria-hidden': true },
        h('path', { d: 'M0 0 L' + (anchor - left) + ' ' + (center - 38), stroke: 'currentColor', fill: 'none' })));
  }
  function task(s: Stop, b: Branch) {
    const t = b.source;
    const status = v.result(t);
    const mine = v.viewer && t.ownerIds.includes(v.viewer.personId);
    const { interval, end, history, runs, actual } = schedule(v, t);
    const event = history.at(-1);
    const observed = v.atDay(event?.at);
    const n = end ?? observed;
    const stamp = end != null ? (actual == null ? msg('计划 ') + md(t.plannedDate) : msg('实际 ') + md(t.actualDate))
      : event ? msg('记录 ') + v.time(event.at) : msg('尚未排期');
    const name = taskName(t, s.source);
    const hint = [name, term(status), interval && intervalLabel(interval), stamp, t.ownerIds.map(v.name).join('、')].filter(Boolean).join(' · ');
    const action = { type: 'button', 'data-life-task': b.id, 'data-place': b.id, 'data-tone': tone(status),
      'aria-label': hint, onClick: () => ui.visit(b) };
    const content = [
      mine && h('small', { className: 'wn-self' }, msg('我')),
      h('b', null, name),
      (status !== '已完成' && status !== '计划中' || s.source.state === 'current') && h('span', null, term(status)),
      !!runs.length && h('small', null, runCount(runs.length))
    ];
    // A relationship can make a task actionable even without a date. Show
    // its status and responsibility at the stage, never invent a position.
    if (n == null) return h('button', { key: b.id, ...action, className: 'wn-life-unscheduled' },
      ...content, h('small', null, msg('尚未排期')));
    const at = x(n * unit);
    const from = interval ? x(interval.from * unit) : at;
    const to = interval ? x(interval.to * unit) : at;
    const barStart = Math.min(at, from);
    const barEnd = Math.max(at, to);
    const safe = w - (compact ? 8 : 62);
    const rightRoom = safe - barEnd;
    const neededRight = Math.min(300, captionWidth(name, 13) + 84);
    // Keep task labels consistently on the right of their bar/pin whenever
    // room permits, flipping left only when right room would truncate the label.
    const before = rightRoom < neededRight && barStart > rightRoom;
    const room = before ? barStart : rightRoom;
    const off = barEnd < 0 || barStart > w;
    const dateGap = (t.actualDate ?? t.plannedDate) !== s.date;
    const anchor = before ? barStart : barEnd;
    const afterHours = observed != null && end != null && Math.floor(observed) > Math.floor(end);
    const later = afterHours ? x(observed * unit) : undefined;
    return h('div', { key: b.id, className: 'wn-life-run', 'data-tone': tone(status), 'data-place': b.id,
      'data-planned': actual == null && end != null, 'data-before': before },
      interval && h('button', { type: 'button', className: 'wn-life-duration', 'data-duration': b.id, 'data-place': b.id,
        style: { left: from, width: to - from }, onClick: action.onClick, 'aria-label': hint, tabIndex: -1 }),
      !off && h('i', { 'data-life-pin': b.id, 'data-date': n, style: { left: at } }),
      h('button', { ...action, className: 'wn-life-work', style: {
        [before ? 'right' : 'left']: room < 145 || off ? 8 : before ? w - anchor + 10 : anchor + 10,
        maxWidth: (room < 145 || off ? safe : room) - 16
      } }, at < 0 && '←', ...content,
        (off || dateGap || end == null) && h('small', null, stamp), at > w && '→'),
      later != null && event && ui.layers.includes(r.id, 'event', event.id) && later >= 0 && later <= w && h('button', { type: 'button',
        className: 'wn-life-update', style: { left: later }, 'aria-label': hint + ' · ' + v.time(event.at) + ' ' + event.label,
        'data-life-update': event.id, onClick: () => ui.followEvent(b.id, event.id) },
        icon(h, 'event', 14), w - later > 131 && msg('后续记录 ') + md(v.time(event.at).slice(0, 10))));
  }
  const work = (s: Stop, i: number) => {
    const p = s.source;
    const time = phaseSummary(p, s.timing);
    const hint = phaseHint(route, s);
    const branches = s.branches.filter(b => ui.layers.includes(r.id, 'task', b.id));
    const hasClock = (b: Branch) => !!(b.source.actualDate || b.source.plannedDate || v.taskHistory.get(b.id)?.length);
    return h('section', { key: s.id, className: 'wn-life-stage', 'data-life-stage': s.id, 'data-place': s.id,
      'data-state': p.state },
      h('div', { className: 'wn-life-name' },
        h('button', { className: 'wn-life-caption', type: 'button', 'aria-label': hint, 'data-label': s.id, 'data-place': s.id, onClick: () => ui.visit(s) },
          h('strong', null, h('span', { className: 'wn-order' }, i + 1), p.title, icon(h, 'chevron-right', 15)),
          h('small', null, term(phaseState[p.state]), ' · ', time.caption),
          p.tasks.length > 1 && h('small', null, completion(v, p))),
        branches.filter(b => !hasClock(b)).map(b => task(s, b))),
      h('div', { className: 'wn-life-branches' },
        s.timing.bands.map(span => {
          const left = Math.max(0, x(span.from * unit)), right = Math.min(w, x(span.to * unit));
          return right > left && h('button', { className: 'wn-life-field', key: span.from, type: 'button',
            'data-phase-field': s.id, 'data-place': s.id, 'data-source': span.kind,
            'aria-label': hint, tabIndex: -1, onClick: () => enter(s),
            style: { left, width: right - left } });
        }),
        branches.filter(hasClock).map(b => task(s, b)),
        !s.branches.length && h('small', null, msg('暂无可见分项'))));
  };
  const changes = r.changes.length;
  const final = x(day(r.currentPlan) * unit);
  const mark = ui.marks.get(r.id);
  return h('section', { className: 'wn-explore wn-life' + (compact ? ' narrow' : ''),
    'data-lifecycle': r.id, 'data-ink': row.hue, 'aria-label': r.title + msg(' · 完整需求'),
    style: { '--gutter': nav.gutter + 'px' } },
    h('div', { className: 'wn-parent' },
      h('div', { className: 'wn-life-heading', 'data-native': '' },
        compact && control(h, 'undo', msg('返回上个位置'), () => ui.back()),
        h('button', { type: 'button', 'data-place': r.id, title: msg('查看需求详情'), onClick: () => open(route.title) },
          h('strong', null, r.title), icon(h, 'info', 15)),
        nav.handset ? h('small', null, r.id) : h('small', null, r.id, '　', row.activePhases.map(p => p.title).join('、') ||
          (r.lifecycle === 'completed' ? msg('已完成') : msg('当前阶段未知'))),
        !nav.handset && h('div', null, h('b', { 'data-attention': urgent(row.delivery) ? row.delivery?.state : undefined, className: row.late ? 'wn-danger' : '' }, msg('交付 '), md(r.currentPlan)),
          changes > 0 && ui.layers.includes(r.id, 'change', r.id + '/change/' + (changes - 1)) && h('button', { type: 'button', 'data-change': r.id,
            onClick: () => open({ kind: 'change', id: r.id + '/change/' + (changes - 1), req: r.id }) },
            icon(h, 'change', 14), changeCount(row)),
          mark && ui.layers.includes(r.id, mark.target.kind, mark.target.id) && (() => {
            const mt = mark.target.kind === 'task' ? v.tasks.get(mark.target.id) : undefined;
            const mTone = mt ? tone(v.result(mt)) : undefined;
            const risky = mTone === 'fail' || mTone === 'blocked';
            return h('button', { type: 'button', className: 'wn-relevant', 'data-spot': mark.target.id,
              'data-tone': risky ? mTone : undefined, title: mark.reason,
              onClick: () => ui.read(mark) }, icon(h, risky ? 'alert' : mark.target.kind, 14), mark.label);
          })())),
      h('div', { className: 'wn-parent-axis', 'data-parent-line': r.id },
        ribbon.targets, phaseReferences(ui, route, stops, x, center, ribbon.marked, false, enter),
        callouts.map(caption), datedMaterial(ui, route, final), final > 0 && final <= w && h('button', { type: 'button', className: 'wn-life-finish',
          onClick: () => open(route.title), 'aria-label': msg('计划交付 ') + r.currentPlan, style: { left: final } },
          icon(h, 'flag', 13), h('span', null, md(r.currentPlan))))),
    h('div', { className: 'wn-work-scroll', 'data-work-scroll': r.id },
      stops.map(work), !stops.length && h('p', { className: 'wn-no-activities' }, msg('暂无正式阶段记录'))));
}
