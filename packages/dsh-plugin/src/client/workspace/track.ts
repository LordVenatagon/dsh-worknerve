import { msg, term } from './locale.ts';
import { intervalLabel } from './workIntervals.ts';
import { md, taskName } from './data.ts';
import { eventLinks } from './eventLinks.ts';
import { clamp, projection, unit, type Branch, type Stop } from './geometry.ts';
import { eventText, relevance, taskMoments, tone, type Moment } from './moments.ts';
import { schedule } from './progress.ts';
import { captionWidth, packCaptions } from './rail.ts';
import { icon, type UI } from './ui.ts';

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

export function track(ui: UI, stage: Stop, branch: Branch, selected: boolean) {
  const { h, v, nav, open } = ui;
  const { x } = projection(nav.lens, nav.d);
  const w = nav.d.width;
  const t = branch.source;
  const { start, end, actual, plan, interval } = schedule(v, t);
  const left = start != null ? x(start * unit) : undefined;
  const right = end != null ? x(end * unit) : undefined;
  const span = interval ? x(interval.to * unit) - x(interval.from * unit) : 0;
  const chosen = () => selected ? open(branch) : nav.go(branch);
  const datum = t.actualDate ? msg('实际 ') + md(t.actualDate) : t.plannedDate ? msg('计划 ') + md(t.plannedDate) : msg('尚未排期');
  const opened = (m: Moment) => {
    if (m.asset || nav.c.event === m.target.id) open(m.target);
    else nav.followEvent(branch.id, m.target.id);
  };
  const moments = taskMoments(v, branch).moments.filter(m =>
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
  const labels = packCaptions(points.map(p => ({ ...p, x: Math.min(p.x, safe) })), safe);
  const marks = points.map(({ id, x: point, m, text, state, hint, width, quiet }) => {
    const at = labels.get(id);
    const delta = at == null ? 0 : at - point;
    const current = selected && nav.c.event === id;
    const design = m.asset && v.documents.get(id)?.kind === 'design';
    return h('button', { type: 'button', key: id, className: 'wn-occurrence', 'data-tick': m.event && id,
      'data-marker': id, 'data-quiet': !!quiet || !width, 'data-asset-pin': m.asset?.kind, 'data-track-doc': design ? id : undefined,
      'data-tone': tone(state), 'aria-current': current ? 'step' : undefined,
      'data-place': branch.id, title: hint, 'aria-label': hint, onClick: () => opened(m), style: { left: point } },
      h('i', null),
      at != null && h('svg', { className: 'wn-leader', 'aria-hidden': true },
        h('path', { d: 'M0 -6 L' + delta + ' -21', stroke: 'currentColor', fill: 'none' })),
      at != null && h('span', { 'data-caption': id, style: { left: delta + 9, maxWidth: width } },
        m.asset && icon(h, m.asset.kind, 13), text));
  });
  const center = clamp(right ?? left ?? w / 2, 52, Math.max(w - 57, 52));
  const startEvent = moments.find(m => first && m.event === first);
  const observed = result;
  const label = taskName(t, stage.source);
  const lastObserved = lastEvent && x(lastEvent.n * unit);
  const after = right != null && lastObserved != null && lastObserved > right ? lastObserved : undefined;
  return h('div', { className: 'wn-track', 'data-place': t.id, 'data-task-line': t.id, 'data-tone': tone(observed) },
    interval && h('button', { type: 'button', 'data-duration': t.id, 'data-place': t.id, className: 'wn-duration' + (interval.planned ? ' planned' : ''),
      style: { left: x(interval.from * unit), width: span }, title: label + ' · ' + intervalLabel(interval), onClick: chosen }, h('i', null)),
    right != null && after != null && h('i', { className: 'wn-after-plan',
      style: { left: Math.max(0, right), width: Math.max(0, Math.min(after, w) - Math.max(0, right)) } }),
    left != null && startEvent && h('button', { type: 'button', className: 'wn-start-pin', style: { left },
      'data-tick': startEvent.target.id, 'data-marker': startEvent.target.id,
      onClick: () => opened(startEvent), title: msg('开始 · ') + v.time(startEvent.at), 'aria-label': msg('开始 · ') + v.time(startEvent.at) },
      (!selected && (right == null || span > 144)) && h('small', null, md(startEvent.date), msg(' 开始'))),
    plan != null && actual != null && plan !== actual && h('button', { type: 'button',
      className: 'wn-plan-pin', style: { left: x(plan * unit) }, title: msg('计划 ') + t.plannedDate,
      onClick: chosen }, h('small', null, msg('计划 '), md(t.plannedDate))),
    right != null && h('button', { type: 'button', className: 'wn-end-pin' + (actual == null ? ' planned' : ''),
      style: { left: right }, title: datum, 'aria-label': label + ' · ' + datum,
      'data-deadline': t.id, onClick: chosen }, h('i', null)),
    right != null && (right < 0 || right > w) && h('button', { type: 'button',
      className: 'wn-offscreen', style: { left: center }, onClick: () => nav.locate(end!) },
      right < 0 ? '← ' : '', datum, right > w ? ' →' : ''),
    !selected && right != null && right >= 0 && right <= w && h('button', { type: 'button', className: 'wn-when',
      style: { left: center }, onClick: chosen }, datum),
    right == null && h('span', { className: 'wn-undated' }, icon(h, 'today', 15), start != null ? msg('结束未知') : msg('尚未排期')),
    marks);
}
