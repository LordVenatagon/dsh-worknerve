import { msg, term } from '../i18n/locale.ts';
import { intervalLabel } from '../domain/workIntervals.ts';
import { keyOf, md, taskName } from '../domain/data.ts';
import { eventLinks } from '../domain/eventLinks.ts';
import { clamp, projection, unit, type Branch, type Stop } from '../domain/geometry.ts';
import { eventText, relevance, taskMoments, tone, type Moment } from '../domain/moments.ts';
import { schedule } from '../domain/progress.ts';
import { captionWidth, freeLabel, markerSize, packCaptions, packMarkers, placePins } from '../domain/rail.ts';
import { icon, type UI } from '../shell/ui.ts';

function annotation(ui: UI, b: Branch, m: Moment, reading: boolean) {
  const { v, nav } = ui;
  const e = m.event, item = m.asset;
  if (!e && item) {
    const design = v.documents.get(item.id)?.kind === 'design';
    const agent = v.activity.get(item.id);
    const pending = agent?.status === 'pending-confirmation' && !ui.acknowledged?.has(item.id);
    const text = design ? (reading ? msg('设计依据') : item.title) + ' ' + item.detail : agent ? pending ? msg('Agent · 待确认') : 'Agent'
      : item.kind === 'document' ? item.title : msg('证据');
    return { text, state: design ? '通过' : '', hint: [v.time(m.at), item.title, item.detail].join(' · '),
      priority: design ? 7 : pending ? 4 : 1, quiet: !design && !pending };
  }
  const { title, tag, state } = eventText(v, b, e!);
  const run = e!.type === 'test-passed' || e!.type === 'test-failed';
  const latest = v.testRuns.get(b.id)?.[0];
  const unresolved = run && v.testScopes.get(b.id)?.some(s => s.lastFailureId === e!.id && !s.recoveredBy);
  const earlier = run && latest && e !== latest && !unresolved;
  const active = nav.c.event === m.target.id;
  const caption = run ? tag + ' · ' + term(state) : e!.type === 'repair' ? msg('修复') : title;
  const urgent = run && !earlier && state === '未通过';
  const text = !reading && urgent ? tag + ' · ' + title : caption;
  const hint = [run && tag, v.time(m.at), title, e!.source, e!.targetId, e!.environment, e!.version].filter(Boolean).join(' · ');
  return { text, state, hint, priority: active ? 10 : urgent || e!.type === 'blocked' ? 8 : run && !earlier ? 7
    : run ? 4 : e!.type === 'repair' ? 2 : 3,
    quiet: !active && !!(earlier || e!.type === 'repair' && latest && Date.parse(m.at) < Date.parse(latest.at!)) };
}

function openMoment(ui: UI, task: string, m: Moment) {
  if (m.asset) { ui.open(m.target); return; }
  if (ui.nav.c.key === task) {
    if (ui.nav.c.event !== m.target.id) ui.followEvent(task, m.target.id);
    ui.open(m.target);
    return;
  }
  ui.followEvent(task, m.target.id);
}

// Keep only identities while the selector is open. A replacement snapshot
// or language change must use the latest admitted records and captions.
export function recordChoices(ui: UI, group: { task: string; keys: string[] }, close: () => void) {
  const { h, nav, v } = ui;
  const stage = nav.local?.stage;
  const branch = stage?.branches.find(b => b.id === group.task);
  const keys = new Set(group.keys);
  const records = stage && branch ? taskMoments(v, branch, ui.layers, nav.c.event).moments.filter(m => keys.has(keyOf(m.target))
    && (nav.c.key === group.task || !m.asset || relevance(v, stage, branch, m.asset) === 'work')) : [];
  return h('div', { className: 'wn-menu wn-stage-choices' },
    h('p', null, stage && branch && records.length ? taskName(branch.source, stage.source) : msg('这些记录已不在当前视野')),
    branch && records.map(m => {
      const { text, hint } = annotation(ui, branch, m, false);
      return h('button', { type: 'button', key: keyOf(m.target), 'data-record-choice': m.target.id,
        'data-record-group': group.keys[0], 'data-place': group.task,
        onClick: () => { close(); openMoment(ui, group.task, m); } },
        h('span', null, text, h('small', null, hint)), icon(h, 'chevron-right'));
    }));
}

export function track(ui: UI, stage: Stop, branch: Branch, selected: boolean, placed?: Set<string>) {
  const { h, v, nav } = ui;
  const { x } = projection(nav.lens, nav.d);
  const w = nav.d.width;
  const t = branch.source;
  const { start, end, actual, plan, interval } = schedule(v, t);
  const left = start != null ? x(start * unit) : undefined;
  const right = end != null ? x(end * unit) : undefined;
  const span = interval ? x(interval.to * unit) - x(interval.from * unit) : 0;
  const chosen = () => selected ? ui.open(branch) : ui.visit(branch);
  const datum = t.actualDate ? msg('实际 ') + md(t.actualDate) : t.plannedDate ? msg('计划 ') + md(t.plannedDate) : msg('尚未排期');
  const opened = (m: Moment) => openMoment(ui, branch.id, m);
  const moments = taskMoments(v, branch, ui.layers, nav.c.event).moments.filter(m =>
    selected || !m.asset || relevance(v, stage, branch, m.asset) === 'work');
  const runs = v.testRuns.get(t.id) ?? [];
  const newest = runs[0];
  // A directly linked failure explains a retest. Keep that pair legible
  // before allocating the remaining space to older, unrelated rounds.
  const comparing = runs.find(e => e.id === nav.c.event) ?? newest;
  const related = new Set(comparing ? eventLinks(v, comparing.id).map(link => link.target.id) : []);
  const result = v.result(t);
  const first = v.eventsByTask.get(t.id);
  const pointsAreSparse = moments.length <= 4;
  const lastEvent = [...moments].reverse().find(m => m.event && m.event !== first);
  const points = moments.flatMap(m => {
    const point = x(m.n * unit);
    if (point < 0 || point > w || (first && m.event === first)) return [];
    const info = annotation(ui, branch, m, selected);
    // In the focused view the full account runs directly from the marks.
    // Reserve labels for outcomes and the active observation, not each file.
    const sequence = m.event && runs.includes(m.event);
    const isCurrentRepair = m.event?.type === 'repair' && (!newest || Date.parse(m.at) > Date.parse(newest.at!));
    const paired = sequence && related.has(m.target.id);
    if (paired || sequence && m.event === comparing) {
      info.priority = Math.max(info.priority, 9);
      info.quiet = false;
    }
    const historyMatters = result === '未通过' || paired || !info.quiet;
    const material = !!m.asset && (info.priority >= 4 || !runs.length && pointsAreSparse);
    const label = selected ? info.priority >= 7 || sequence || isCurrentRepair
      : material || (!m.asset && (sequence ? historyMatters || m.event === newest :
        m.event?.type === 'repair' ? isCurrentRepair : pointsAreSparse || m === lastEvent || info.priority >= 7));
    const width = Math.min(w - 18, 320, captionWidth(info.text, 12) + (m.asset ? 19 : 0));
    return [{ ...info, id: m.target.id, x: point, m, width: label ? width : 0 }];
  });
  // Leave the right edge clear of the floating ruler controls. Constrain
  // captions without shifting the underlying instant or its hit target.
  const safe = w - (nav.gutter ? 66 : 0);
  const startEvent = moments.find(m => first && m.event === first);
  const planned = plan != null && actual != null && plan !== actual ? x(plan * unit) : undefined;
  const pins = placePins(startEvent ? left : undefined, right, planned);
  const maxRows = nav.c.z * nav.c.time * unit >= 160 ? 4 : 2;
  const slots = packMarkers(points, pins.rows, maxRows);
  if (placed) {
    if (startEvent && left != null && left >= 0 && left <= w) placed.add(keyOf(startEvent.target));
    for (const slot of slots) for (const item of slot.items) placed.add(keyOf(item.m.target));
  }
  const planText = t.plannedDate ? msg('计划 ') + md(t.plannedDate) : '';
  const captions = points.map(({ id, x, width, priority }) => ({ id, x: Math.min(x, safe), width, priority }));
  if (planned != null && planned >= 0 && planned <= w) captions.push({
    id: '', x: Math.min(planned, safe), width: captionWidth(planText, 12), priority: pins.planRow == null ? 11 : 3
  });
  const labels = packCaptions(captions, safe, 10);
  const planLabel = labels.get('');
  const below = pins.rows[1].concat(slots.filter(slot => slot.row === 1).map(slot => slot.x));
  const marks = slots.map(({ x: point, row, items }) => {
    const drop = row * markerSize;
    const style = { left: point, '--drop': drop + 'px' };
    if (items.length > 1) {
      const keys = items.map(item => keyOf(item.m.target));
      const title = keys.length + msg(' 条相邻记录') + ' · ' + msg('选择记录');
      // The symbols share a chooser, but any caption with its own clear
      // space stays directly actionable, especially a failure/retest pair.
      const captions = items.map(({ id, m, x, text, width, state, hint }) => {
        const at = labels.get(id);
        if (at == null) return null;
        return h('button', { type: 'button', key: keyOf(m.target), className: 'wn-record-caption',
          'data-tick': m.event && id, 'data-marker': id, 'data-place': branch.id, 'data-tone': tone(state),
          'aria-current': selected && nav.c.event === id ? 'step' : undefined, 'aria-label': hint,
          style: { left: at, maxWidth: width }, onClick: () => opened(m) },
          h('svg', { className: 'wn-leader', 'aria-hidden': true },
            h('path', { d: 'M0 0 L' + (x - at) + ' 18', stroke: 'currentColor', fill: 'none' })),
          h('span', { 'data-caption': id }, text));
      });
      return [...captions, h('button', { type: 'button', key: 'group:' + keys[0], className: 'wn-occurrence wn-record-group',
        'data-record-group': keys[0], 'data-place': branch.id, 'aria-haspopup': 'dialog', 'aria-label': title,
        style, onClick: () => ui.chooseRecord(branch.id, keys) }, keys.length)];
    }
    const { id, m, text, state, hint, width, quiet } = items[0];
    const at = labels.get(id);
    const delta = at == null ? 0 : at - point;
    const current = selected && nav.c.event === id;
    const design = m.asset && v.documents.get(id)?.kind === 'design';
    return h('button', { type: 'button', key: id, className: 'wn-occurrence', 'data-tick': m.event && id,
      'data-marker': id, 'data-quiet': !!quiet || !width, 'data-asset-pin': m.asset?.kind, 'data-track-doc': design ? id : undefined,
      'data-tone': tone(state), 'aria-current': current ? 'step' : undefined,
      'data-place': branch.id, 'aria-label': hint, onClick: () => opened(m), style },
      h('i', null),
      (drop > 0 || at != null) && h('svg', { className: 'wn-leader', 'aria-hidden': true },
        h('path', { d: 'M0 -6 V' + (-drop - 6) + (at == null ? '' : ' L' + delta + ' ' + (-drop - 21)), stroke: 'currentColor', fill: 'none' })),
      at != null && h('span', { 'data-caption': id, style: { left: delta + markerSize / 2, maxWidth: width } },
        m.asset && icon(h, m.asset.kind === 'activity' ? 'agent' : m.asset.kind, 13), text));
  });
  const center = clamp(right ?? left ?? w / 2, 52, Math.max(w - 57, 52));
  const fullX = freeLabel(center, w, Math.ceil((captionWidth(datum, 12) - 14) / 2), below);
  const dateX = fullX ?? freeLabel(center, w, 23, below);
  const startX = left == null ? undefined : freeLabel(left, w, 45, below);
  const observed = result;
  const label = taskName(t, stage.source);
  const lastObserved = lastEvent && x(lastEvent.n * unit);
  const after = right != null && lastObserved != null && lastObserved > right ? lastObserved : undefined;
  return h('div', { className: 'wn-track', style: { '--hit': markerSize + 'px' }, 'data-place': t.id, 'data-task-line': t.id, 'data-tone': tone(observed) },
    interval && h('button', { type: 'button', 'data-duration': t.id, 'data-place': t.id, className: 'wn-duration' + (interval.planned ? ' planned' : ''),
      style: { left: x(interval.from * unit), width: span }, 'aria-label': label + ' · ' + intervalLabel(interval), onClick: chosen }, h('i', null)),
    right != null && after != null && h('i', { className: 'wn-after-plan',
      style: { left: Math.max(0, right), width: Math.max(0, Math.min(after, w) - Math.max(0, right)) } }),
    left != null && startEvent && h('button', { type: 'button', className: 'wn-start-pin', style: { left },
      'data-tick': startEvent.target.id, 'data-marker': startEvent.target.id,
      onClick: () => opened(startEvent), 'aria-label': msg('开始 · ') + v.time(startEvent.at) },
      (!selected && startX != null && left >= 0 && left <= w && (right == null || span > 144) &&
        (dateX == null || Math.abs(startX - dateX) >= 94 || right == null)) &&
        h('small', { style: { transform: 'translateX(' + (startX - left) + 'px)' } }, md(startEvent.date), msg(' 开始'))),
    planned != null && pins.planRow != null && h('button', { type: 'button', 'data-planned': t.id,
      className: 'wn-plan-pin', style: { left: planned, '--drop': pins.planRow * markerSize + 'px' },
      'aria-label': label + ' · ' + planText, onClick: chosen }, h('i', null)),
    planned != null && planLabel != null && h('button', { type: 'button', className: 'wn-record-caption',
      'data-plan-caption': t.id, tabIndex: pins.planRow == null ? 0 : -1,
      style: { left: planLabel }, 'aria-label': msg('计划 ') + t.plannedDate, onClick: chosen },
      h('svg', { className: 'wn-leader', 'aria-hidden': true },
        h('path', { d: 'M0 0 L' + (planned - planLabel) + ' 19', stroke: 'currentColor', fill: 'none' })),
      planText),
    right != null && h('button', { type: 'button', className: 'wn-end-pin' + (actual == null ? ' planned' : ''),
      style: { left: right, '--drop': (pins.endRow ?? 0) * markerSize + 'px' }, 'aria-label': label + ' · ' + datum,
      'data-deadline': t.id, onClick: chosen }, h('i', null)),
    right != null && (right < 0 || right > w) && h('button', { type: 'button',
      className: 'wn-offscreen', style: { left: center }, onClick: () => ui.locateDay(end!) },
      right < 0 ? '← ' : '', datum, right > w ? ' →' : ''),
    // A lone date (no duration bar) keeps its label on the rail even when selected,
    // so the reader never has to look away from the diamond to learn the date.
    (!selected || !interval) && dateX != null && right != null && right >= 0 && right <= w && h('button', { type: 'button', className: 'wn-when',
      'data-when': t.id, style: { left: dateX }, 'aria-label': datum, onClick: chosen },
      fullX == null ? md(t.actualDate ?? t.plannedDate!) : datum),
    right == null && h('span', { className: 'wn-undated' }, icon(h, 'today', 15), start != null ? msg('结束未知') : msg('尚未排期')),
    marks);
}
