import { msg, term } from '../i18n/locale.ts';
import { type Target, type Task } from './data.ts';
import { eventText, tone } from './moments.ts';
import { icon, type UI } from '../shell/ui.ts';

// The timeline and the reader use the same scoped conclusions. Entering
// from the reader keeps a return address for the exact row activated.
export function testResults(ui: UI, task: Task, visit?: (target: Target) => void) {
  const { v, h } = ui;
  const scopes = v.testScopes.get(task.id);
  if (!scopes?.length) return;
  const status = v.testOutcome(task.id);
  const targets = scopes.some(s => s.targetId) || new Set(scopes.map(s => s.source)).size > 1;
  if (!targets && status !== '结果不一致' && status !== '结果待核') return;
  const common = scopes[0].environment;
  const shared = visit && common && scopes.every(s => s.environment === common) ? common : undefined;
  const build = targets && shared && scopes.every(s => s.version === scopes[0].version) && scopes[0].version;
  const visible = visit ? scopes : scopes.filter(s => ui.layers.includes(task.requirementId, 'event', s.runs[0].id));
  if (!visible.length) return;
  const rows = visible.map(scope => {
    const version = scope.version ?? msg('版本未注明');
    const context = shared ? (build ? '' : version) : (scope.environment ?? msg('环境未注明')) + ' · ' + version;
    const name = [targets && scope.source, scope.targetId, context].filter(Boolean).join(' · ');
    const key = JSON.stringify([scope.source, scope.targetId, scope.environment, scope.version]);
    const state = h('b', { 'data-tone': tone(scope.outcome) }, term(scope.outcome));
    const uncertain = scope.outcome === '结果待核';
    const run = scope.runs[0];
    const failure = scope.lastFailureId && v.events.get(scope.lastFailureId);
    const disconnected = scope.reason === 'disconnected';
    const why = disconnected ? msg('来源断连') + (failure && failure === run ? msg('，上次未通过') : msg('，当前待核'))
      : !scope.environment || !scope.version ? msg('范围不完整，需核对各轮记录') : msg('同一时间的记录相互冲突');
    if (!visit) {
      return h('button', { type: 'button', key, 'data-tone': tone(scope.outcome),
        'data-test-scope': targets ? key : [scope.environment ?? '', scope.version ?? ''].join('|'),
        title: uncertain ? why : msg('查看该目标的最近一次运行'),
        onClick: () => uncertain ? ui.open({ kind: 'task', id: task.id, req: task.requirementId })
          : ui.followEvent(task.id, run.id) }, h('span', null, name, disconnected && msg(' · 断连')), state);
    }
    // Missing scope fields and conflicting simultaneous observations
    // cannot select a winner. Keep the individual runs available below.
    if (uncertain) return h('div', { key }, h('span', null, name, h('small', null, why)), state);
    const info = eventText(v, task, run);
    const time = v.time(run.at);
    return h('button', { type: 'button', key, 'data-visit-event': run.id,
      title: msg('定位') + info.tag + ' · ' + run.label,
      onClick: () => visit({ kind: 'event', id: run.id, req: task.requirementId }) },
      h('span', null, name, h('small', null, info.tag, run.attemptId && msg(' · 尝试 ') + run.attemptId, ' · ',
        time.endsWith(':00') ? time.slice(0, -3) : time,
        targets && (scope.recoveredBy ? msg(' · 复测通过') : failure ? msg(' · 尚未恢复') : ''))),
      state, icon(h, 'chevron-right', 14));
  });
  if (!visit) return h('div', { className: 'wn-test-scopes', 'data-test-scopes': task.id }, ...rows);
  return h('section', { className: 'wn-version-results', 'data-results': task.id },
    h('h3', null, h('strong', { 'data-tone': tone(status) }, term(status)),
      h('span', null, msg('负责人 '), task.ownerIds.map(v.name).join('、') || msg('未知'))),
    task.state !== 'done' && h('p', null, msg('执行状态 · '), term(v.result(task))),
    h('p', null, targets ? [shared, build, v.result(task) === '通过' ? msg('本项验证通过，仍需发布决策') : msg('验证前置未满足')].filter(Boolean).join(' · ')
      : shared ? shared + msg(' · 各版本最近结果') : msg('按环境与版本核对最近结果')),
    ...rows);
}
