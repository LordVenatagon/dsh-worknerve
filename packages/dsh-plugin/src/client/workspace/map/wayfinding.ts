import { msg, term } from '../i18n/locale.ts';
import { traceInfo } from '../domain/connections.ts';
import { changeLabel, md, phaseState, taskState } from '../domain/data.ts';
import { clamp } from '../domain/geometry.ts';
import { control, icon, type UI } from '../shell/ui.ts';

// A trace has one origin. We never chain unrelated requirements together
// merely because they share an assignee or participate in the same system.
export function traceKey(ui: UI) {
  const { h, nav, v } = ui;
  const trace = nav.c.trace;
  if (!trace) return null;
  const { kind, id } = trace;
  const matches = nav.visible.filter(({ row }) => traceInfo(nav, row));
  const index = matches.findIndex(r => r.row === nav.row);
  const advance = (direction: number) => {
    if (!matches.length) return;
    const next = matches[index < 0 ? (direction > 0 ? 0 : matches.length - 1)
      : (index + direction + matches.length) % matches.length];
    if (next) ui.visit(next.title);
  };
  const name = kind === 'person' ? v.name(id) : v.systems.get(id)?.name;
  const connection = (from: boolean) => kind === 'system' && v.edges(id)
    .filter(e => e.kind === 'dependsOn' && (from ? e.from : e.to) === id)
    .map(e => {
      const other = from ? e.to : e.from;
      const target = v.systems.get(other);
      return target && h('button', { type: 'button', key: e.id, onClick: () => ui.trace('system', other),
        'data-hop': other }, h('small', null, from ? msg('上游') : msg('下游')), target.name);
    });
  const tasks = matches.flatMap(r => r.row.all).filter(t => t.ownerIds.includes(id));
  return h('section', { className: 'wn-trace', 'data-native': '', 'aria-label': msg('追踪路径') },
    h('div', null, connection(true),
      h('button', { type: 'button', className: 'wn-source', onClick: () => ui.open(trace) },
        icon(h, kind), name), connection(false)),
    h('div', null,
      h('small', null, kind === 'person' ? tasks.length + msg(' 项负责的任务') : msg('同系统及直接上下游')),
      control(h, 'chevron-left', msg('上一个关联需求'), () => advance(-1), { disabled: matches.length < 2 }),
      h('span', null, index < 0 ? matches.length + msg(' 条需求') : matches[index].title.id + ' · ' + (index + 1) + ' / ' + matches.length),
      control(h, 'chevron-right', msg('下一个关联需求'), () => advance(1), { disabled: matches.length < 2 })));
}

export type Preview = { key: string; x: number; y: number; lens: object };
export function preview(ui: UI, target: Preview | null) {
  const { nav, v, h } = ui;
  if (!target || target.lens !== nav.c) return null;
  const node = nav.nodes.get(target.key);
  const row = node && v.byId.get(node.req);
  if (!node || !row) return null;
  const { r } = row;
  const content = [];
  const task = v.tasks.get(node.id);
  const phase = v.phases.get(node.id);
  const item = (label: string, detail: string) => h('span', null, h('b', null, label), h('small', null, detail));
  if (task) {
    content.push(item(task.title, term(v.result(task))),
      item(task.ownerIds.map(v.name).join('、') || msg('负责人未知'),
        task.actualDate ? msg('实际 ') + task.actualDate : msg('计划 ') + (task.plannedDate ?? msg('未知'))),
      item(msg('前置 ') + (v.prerequisites.get(task.id)?.size ?? 0) + msg(' 项 · 影响 ') + (v.dependents.get(task.id)?.size ?? 0) + msg(' 项'),
        v.documentsFor(task).length + msg(' 份交付物')));
  } else if (phase) {
    content.push(item(phase.title, term(phaseState[phase.state])),
      ...phase.tasks.map(t => item(t.title.replace(phase.title + ' · ', ''), term(taskState[t.state]) + ' · ' + md(t.plannedDate))));
  } else if (node.kind === 'change') {
    content.push(item(msg('交付计划变更'), changeLabel(r.originalPlan, r.currentPlan)),
      ...r.changes.slice(-5).map(c => item(md(c.prior) + ' → ' + md(c.next),
        v.time(c.occurredAt).slice(5, 16) + (c.basis ? '' : msg(' · 依据未知')))));
  } else if (node.kind === 'requirement') {
    content.push(item(msg('交付 ') + r.currentPlan, row.late ? msg('已超过计划') : msg('原计划 ') + md(r.originalPlan)),
      ...r.phases.map(p => item(p.title, term(phaseState[p.state]) + ' · ' + md(p.actualDate ?? p.plannedDate))));
  } else return null;
  const width = Math.min(326, nav.d.width - 24);
  const left = clamp(target.x + (target.x + width + 40 > nav.d.width ? -width - 26 : 26), 10, nav.d.width - width - 10);
  const bottom = target.y > nav.d.height / 2;
  return h('div', { className: 'wn-preview', 'aria-hidden': true, 'data-ink': row.hue,
    style: { left, width, [bottom ? 'bottom' : 'top']: (bottom ? nav.d.height - target.y : target.y) + 12 } },
    h('strong', null, r.id, '　', r.title), ...content);
}
