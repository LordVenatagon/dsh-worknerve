import { day, md, phaseState, taskName } from './data.ts';
import { ownsDate, projection, unit, type Branch, type Route, type Stop } from './geometry.ts';
import { completion, schedule } from './progress.ts';
import { tone } from './moments.ts';
import { captionWidth, packCaptions } from './rail.ts';
import { control, icon, type UI } from './ui.ts';

export function lifecycle(ui: UI, route: Route) {
  const { h, nav, v, open } = ui;
  const { row, stops } = route;
  const { r } = row;
  const { x } = projection(nav.lens, nav.d);
  const w = nav.d.width, compact = !nav.gutter;
  const label = (s: Stop) => s.date ? (s.source.actualDate ? '实际 ' : '计划 ') + md(s.date) : '日期未知';
  const dates = stops.filter(s => s.date);
  const captions = packCaptions(dates.map(s => ({ id: s.id, x: x(s.x),
    width: Math.max(80, captionWidth(s.source.title, 14)), priority: s.source.state === 'current' ? 3 : s.source.state === 'next' ? 2 : 1
  })), w);
  const pin = (s: Stop) => {
    const at = x(s.x);
    if (at < 0 || at > w) return null;
    const text = captions.get(s.id);
    const isCurrent = s.source.state === 'current';
    const anchor = ownsDate(s);
    const action = { type: 'button', key: s.id, 'data-place': s.id, 'data-phase': s.id,
      'aria-label': s.source.title + ' · ' + phaseState[s.source.state] + ' · ' + label(s), onClick: () => nav.go(s) };
    if (!anchor) return text == null ? null : h('button', { ...action, 'data-same-day': s.dateAnchor,
      className: 'wn-station day-peer', style: { left: text } },
      h('svg', { className: 'wn-leader', 'aria-hidden': true },
        h('path', { d: 'M' + (at - text) + ' 26 L0 16', stroke: 'currentColor', fill: 'none' })),
      h('span', null, h('b', null, s.source.title), h('small', null, label(s))));
    return h('button', { ...action, 'data-pin': s.id,
      className: 'wn-station ' + s.source.state + (isCurrent ? ' here' : ''),
      style: { left: at } }, h('i', null),
      text != null && Math.abs(text - at) > 5 && h('svg', { className: 'wn-leader', 'aria-hidden': true },
        h('path', { d: 'M0 -6 L' + (text - at) + ' -15', stroke: 'currentColor', fill: 'none' })),
      text != null && h('span', { style: { left: text - at + 15 } }, h('b', null, s.source.title),
        h('small', null, label(s))));
  };
  function task(s: Stop, b: Branch) {
    const t = b.source;
    const status = v.result(t);
    const mine = v.viewer && t.ownerIds.includes(v.viewer.personId);
    const { start, end, history, runs, actual } = schedule(v, t);
    const event = history.at(-1);
    const observed = v.atDay(event?.at);
    const n = end ?? observed;
    const stamp = end != null ? (actual == null ? '计划 ' + md(t.plannedDate) : '实际 ' + md(t.actualDate))
      : event ? '记录 ' + v.time(event.at) : '尚未排期';
    const name = taskName(t, s.source);
    const hint = [name, status, stamp, t.ownerIds.map(v.name).join('、')].filter(Boolean).join(' · ');
    const action = { type: 'button', 'data-life-task': b.id, 'data-place': b.id, 'data-tone': tone(status),
      title: hint, 'aria-label': hint, onClick: () => nav.go(b) };
    const content = [
      mine && h('small', { className: 'wn-self' }, '我'),
      h('b', null, name),
      (status !== '已完成' && status !== '计划中' || s.source.state === 'current') && h('span', null, status),
      !!runs.length && h('small', null, runs.length, ' 轮')
    ];
    // A relationship can make a task actionable even without a date. Show
    // its status and responsibility at the stage, never invent a position.
    if (n == null) return h('button', { key: b.id, ...action, className: 'wn-life-unscheduled' },
      ...content, h('small', null, '尚未排期'));
    const at = x(n * unit);
    const from = start != null && end != null && start < end ? x(start * unit) : at;
    const safe = w - (compact ? 8 : 62);
    const before = from > safe - at;
    const room = before ? from : safe - at;
    const off = at < 0 || at > w;
    const dateGap = (t.actualDate ?? t.plannedDate) !== s.date;
    const anchor = before ? from : at;
    const afterHours = observed != null && end != null && Math.floor(observed) > Math.floor(end);
    const later = afterHours ? x(observed * unit) : undefined;
    return h('div', { key: b.id, className: 'wn-life-run', 'data-tone': tone(status), 'data-place': b.id,
      'data-planned': actual == null && end != null, 'data-before': before },
      from < at && h('button', { type: 'button', className: 'wn-life-duration', 'data-place': b.id, title: hint,
        style: { left: from, width: at - from }, onClick: action.onClick, 'aria-label': hint, tabIndex: -1 }),
      !off && h('i', { 'data-life-pin': b.id, 'data-date': n, style: { left: at } }),
      h('button', { ...action, className: 'wn-life-work', style: {
        [before ? 'right' : 'left']: room < 145 || off ? 8 : before ? w - anchor + 9 : anchor + 9,
        maxWidth: (room < 145 || off ? safe : room) - 14
      } }, at < 0 && '←', ...content,
        (off || dateGap || end == null) && h('small', null, stamp), at > w && '→'),
      later != null && event && later >= 0 && later <= w && h('button', { type: 'button',
        className: 'wn-life-update', style: { left: later }, title: hint + ' · ' + v.time(event.at) + ' ' + event.label,
        'data-life-update': event.id, onClick: () => nav.followEvent(b.id, event.id) },
        icon(h, 'event', 14), w - later > 131 && '后续记录 ' + md(v.time(event.at).slice(0, 10))));
  }
  const work = (s: Stop) => {
    const p = s.source;
    const hasClock = (b: Branch) => !!(b.source.actualDate || b.source.plannedDate || v.taskHistory.get(b.id)?.length);
    return h('section', { key: s.id, className: 'wn-life-stage', 'data-life-stage': s.id, 'data-place': s.id,
      'data-state': p.state },
      h('div', { className: 'wn-life-name' },
        h('button', { className: 'wn-life-caption', type: 'button', 'data-label': s.id, 'data-place': s.id, onClick: () => nav.go(s) },
          h('strong', null, p.title, icon(h, 'chevron-right', 15)),
          h('small', null, phaseState[p.state], ' · ', label(s), p.tasks.length > 1 && '　' + completion(v, p))),
        s.branches.filter(b => !hasClock(b)).map(b => task(s, b))),
      h('div', { className: 'wn-life-branches' },
        s.branches.filter(hasClock).map(b => task(s, b)),
        !s.branches.length && h('small', null, '暂无可见分项')));
  };
  const changes = r.changes.length;
  const current = dates.find(s => s.id === row.current?.id);
  const final = x(day(r.currentPlan) * unit);
  const mark = ui.marks.get(r.id);
  return h('section', { className: 'wn-explore wn-life' + (compact ? ' narrow' : ''),
    'data-lifecycle': r.id, 'data-ink': row.hue, 'aria-label': r.title + ' · 完整需求',
    style: { '--gutter': nav.gutter + 'px' } },
    h('div', { className: 'wn-parent' },
      h('div', { className: 'wn-life-heading', 'data-native': '' },
        compact && control(h, 'undo', '返回上个位置', () => nav.back()),
        h('button', { type: 'button', 'data-place': r.id, title: '查看需求详情', onClick: () => open(route.title) },
          h('strong', null, r.title), icon(h, 'info', 15)),
        h('small', null, r.id, '　', row.activePhases.map(p => p.title).join('、') ||
          (r.lifecycle === 'completed' ? '已完成' : '当前阶段未知')),
        h('div', null, h('b', { className: row.late ? 'wn-danger' : '' }, '交付 ', md(r.currentPlan)),
          changes > 0 && h('button', { type: 'button', 'data-change': r.id,
            onClick: () => open({ kind: 'change', id: r.id + '/change/' + (changes - 1), req: r.id }) },
            icon(h, 'change', 14), '改期 ', changes, ' 次'),
          mark && h('button', { type: 'button', 'data-spot': mark.target.id, title: mark.reason,
            onClick: () => ui.read(mark) }, icon(h, mark.target.kind, 14), mark.label))),
      h('div', { className: 'wn-parent-axis', 'data-parent-line': r.id },
        h('i', { className: 'wn-span', style: { left: x(route.left), width: x(route.right) - x(route.left) } }),
        current && h('i', { className: 'wn-span solid', style: { left: x(route.left), width: x(current.x) - x(route.left) } }),
        dates.map(pin), final > 0 && final <= w && h('button', { type: 'button', className: 'wn-life-finish',
          onClick: () => open(route.title), title: '计划交付 ' + r.currentPlan, style: { left: final } }, icon(h, 'flag', 16)))),
    h('div', { className: 'wn-work-scroll', 'data-work-scroll': r.id, onScroll: (e: {currentTarget: HTMLElement}) => {
      if (nav.c.key === r.id) nav.c = { ...nav.c, scroll: e.currentTarget.scrollTop };
    } }, stops.map(work), !stops.length && h('p', { className: 'wn-no-activities' }, '暂无正式阶段记录')));
}
