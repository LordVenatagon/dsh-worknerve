import { msg, term } from '../i18n/locale.ts';
import { activityContext } from './activityContext.ts';
import { activityState, taskName, type Kind, type Target, type Task } from '../domain/data.ts';
import { eventText, tone, type Signal } from '../domain/moments.ts';
import { icon, timeButton, type UI } from '../shell/ui.ts';

type Item = (kind: Kind, id: string, sub?: string) => unknown;
const labels = new Map([
  ['summarize', '摘要'], ['verify-evidence', '校验结果'], ['suggest-plan', '规划建议'],
  ['watch-dependencies', '依赖检查'], ['analyze-failures', '失败分析'], ['observe', '观察记录']
]);

export const activityLabel = (type: string) => labels.has(type) ? term(labels.get(type)!) : type;

export function activityDetails(ui: UI, target: Target, visit: (target: Target) => void, item: Item) {
  const { h, v } = ui;
  const a = v.activity.get(target.id)!;
  const context = activityContext(v, a.id);
  const pending = a.status === 'pending-confirmation';
  const muted = !!ui.acknowledged?.has(a.id);
  const task = a.objectId ? v.tasks.get(a.objectId) : undefined;
  const phase = task && v.phases.get(task.phaseId);
  const closed = task && phase?.kind !== 'verification' && (task.state === 'done' || task.state === 'cancelled');
  const records = (subject: Task, items: Signal[]) => items.map(e => {
    const info = eventText(v, subject, e);
    const detail = [e.environment, e.version].filter(Boolean).join(' · ');
    const time = v.time(e.at);
    return h('button', { key: e.id, type: 'button', className: 'wn-activity-entry', 'data-visit-event': e.id,
      title: [time, e.source, detail].filter(Boolean).join(' · '),
      onClick: () => visit({ kind: 'event', id: e.id, req: subject.requirementId }) },
      h('span', null, h('small', null, time.endsWith(':00') ? time.slice(0, -3) : time, ' · ',
        h('b', { 'data-tone': tone(info.state) }, info.tag, info.state && ' · ' + term(info.state))),
        info.title, detail && h('small', null, detail)), icon(h, 'chevron-right', 14));
  });
  const contents = [
    h('div', { className: 'wn-activity-info' },
      h('strong', { 'data-tone': pending ? 'blocked' : undefined }, term(activityState[a.status])),
      timeButton(ui, target, msg('定位活动时间'), 'stamp') ?? v.time(a.at)),
    h('p', null, a.summary)
  ];
  if (pending) {
    contents.push(h('div', { className: 'wn-advice' },
      h('button', { type: 'button', className: 'wn-shortcut wn-ack-toggle', 'data-ack-toggle': a.id,
        'aria-pressed': muted, onClick: () => ui.toggleAcknowledged(a.id) },
        icon(h, muted ? 'bookmark' : 'close', 15), muted ? msg('恢复提醒（仅本次观察）') : msg('忽略建议（仅本次观察）')),
      h('small', null, muted ? msg('本次已忽略提醒。建议仍待确认。') : msg('只影响本次提醒，建议仍需人工确认。'))));
    if (closed) contents.push(h('p', { className: 'wn-gap', 'data-ack-closed': task.id },
      msg('关联任务已处于“') + term(v.result(task)) + msg('”，建议仅作参考，不计入个人工作。')));
  }
  if (task && phase) {
    const owners = task.ownerIds.map(v.name).join('、') || msg('负责人未知');
    contents.push(h('button', { type: 'button', className: 'wn-activity-task', 'data-target': task.id,
      onClick: () => ui.open({ kind: 'task', id: task.id, req: task.requirementId }) },
      h('span', null, h('small', null, msg('关联任务 · '), owners), taskName(task, phase)),
      h('b', { 'data-tone': tone(v.result(task)) }, term(v.result(task))), icon(h, 'chevron-right', 14)));
  } else if (a.objectId && v.phases.has(a.objectId)) contents.push(item('phase', a.objectId));
  if (context) {
    const { later, cited, documents, proof } = context;
    if (!v.snapshot.activityReferences) contents.push(h('p', { className: 'wn-gap' }, msg('当前版本未提供活动引用，无法核对当时依据。')));
    if (later.length) contents.push(h('section', { key: 'later', className: 'wn-activity-list', 'data-activity-later': a.id },
      h('h3', null, msg('此后同一任务的记录')), ...records(context.task, later)));
    if (cited.length || documents.length) contents.push(h('section', { key: 'cited', className: 'wn-activity-list', 'data-activity-cited': a.id },
      h('h3', null, msg('当时引用的资料和记录')), ...documents.map(d => item('document', d.id, d.version + ' · ' + v.time(d.updatedAt))), ...records(context.task, cited)));
    if (proof.length) contents.push(h('section', { key: 'proof', className: 'wn-activity-list', 'data-activity-proof': a.id },
      h('h3', null, msg('关联证据')), ...proof.map(e => item('evidence', e.id, v.time(e.observedAt) + ' · ' + e.source))));
  }
  contents.push(item('agent', a.agentId, a.agentId + ' · ' + a.activity));
  return contents;
}
