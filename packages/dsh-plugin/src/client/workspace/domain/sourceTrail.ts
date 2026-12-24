import { msg, term } from '../i18n/locale.ts';
import { taskName, type Target, type Task, type View } from './data.ts';
import { eventText, sourceEvents } from './eventLinks.ts';
import { tone, type Signal } from './moments.ts';
import { icon, type UI } from '../shell/ui.ts';

// A single run is evidence for its own environment and build. It cannot
// settle other builds or replace the task's independently derived result.
export function runContext(v: View, task: Task, event: Signal) {
  const scopes = v.testScopes.get(task.id);
  const scope = scopes?.find(s => s.runs.includes(event));
  if (!scope || !scopes) return;
  const scopeLabel = [scope.targetId, scope.environment ?? msg('环境未注明'), scope.version ?? msg('构建未注明')].filter(Boolean).join(' · ');
  const failures = scopes.filter(s => s !== scope && s.outcome === '未通过');
  const versions = !!scope.environment && failures.every(s => s.source === scope.source && s.targetId === scope.targetId
    && s.environment === scope.environment && !!s.version);
  const notes = [];
  if (scope.reason === 'disconnected') notes.push(msg('来源断连，当前结果待核'));
  else if (scope.outcome === '结果待核') notes.push(msg('该组结果待核'));
  else if (scope.runs[0] !== event && scope.environment && scope.version)
    notes.push(msg('该构建后续运行') + term(scope.outcome));
  if (failures.length) notes.push(msg('另有 ') + failures.length + (versions ? msg(' 个版本未通过') : msg(' 组测试未通过')));
  if (scopes.some(s => s !== scope && s.outcome === '结果待核')) notes.push(msg('另有结果待核'));
  const outcome = v.result(task);
  if (outcome === '结果不一致') notes.unshift(msg('测试项结果不一致'));
  return { scopeLabel, note: notes.join(' · ') };
}

export function sourceTrail(ui: UI, target: Target, visit: (target: Target) => void) {
  const { h, v } = ui;
  const links = sourceEvents(v, target);
  if (!links.length) return;
  // Follow the design from submission to implementation. New records
  // append below the current one, ahead of any changing recommendation.
  if (target.kind === 'document' && v.documents.get(target.id)?.kind === 'design') links.reverse();
  const entries = links.map(({ event, task }) => {
    const info = eventText(v, task, event);
    const context = runContext(v, task, event);
    const action: Target = { kind: 'event', id: event.id, req: task.requirementId };
    const subject = taskName(task, v.phases.get(task.phaseId)!);
    return h('button', { type: 'button', className: 'wn-source-trail', key: event.id,
      'data-visit-event': event.id, onClick: () => visit(action) },
      h('span', { className: 'wn-trail-title' }, h('strong', null, subject),
        h('b', { 'data-tone': tone(info.state) }, info.tag, context && ' · ' + term(info.state))),
      context ? h('span', null, context.scopeLabel) : h('span', null, info.title),
      h('small', null, context ? msg('执行于 ') : msg('发生于 '), v.time(event.at), ' · ', event.source),
      context?.note && h('span', { className: 'wn-trail-warning' }, context.note),
      h('span', { className: 'wn-trail-open' }, icon(h, 'event', 15), context ? msg('定位这轮测试') : msg('定位这条记录'),
        icon(h, 'chevron-right', 14)));
  });
  return { count: links.length, content: h('div', { key: 'source-trail', className: 'wn-trails' }, ...entries) };
}
