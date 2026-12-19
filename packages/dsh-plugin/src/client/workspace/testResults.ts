import { type Target, type Task } from './data.ts';
import { eventText, tone } from './moments.ts';
import { icon, type UI } from './ui.ts';

// The timeline and the reader use the same scoped conclusions. Entering
// from the reader keeps a return address for the exact row activated.
export function testResults(ui: UI, task: Task, visit?: (target: Target) => void) {
  const { v, h, nav } = ui;
  const scopes = v.testScopes.get(task.id);
  if (!scopes?.length) return;
  const status = v.testOutcome(task.id);
  if (status !== '结果不一致' && status !== '结果待核') return;
  const common = scopes[0].environment;
  const shared = visit && common && scopes.every(s => s.environment === common) ? common : undefined;
  const rows = scopes.map(scope => {
    const version = scope.version ?? '版本未注明';
    const name = shared ? version : (scope.environment ?? '环境未注明') + ' · ' + version;
    const key = JSON.stringify([scope.environment, scope.version]);
    const state = h('b', { 'data-tone': tone(scope.outcome) }, scope.outcome);
    const uncertain = scope.outcome === '结果待核';
    const run = scope.runs[0];
    if (!visit) {
      return h('button', { type: 'button', key, 'data-tone': tone(scope.outcome),
        'data-test-scope': [scope.environment ?? '', scope.version ?? ''].join('|'),
        title: uncertain ? '查看相互冲突的测试记录' : '查看该环境与版本的最近一次运行',
        onClick: () => uncertain ? ui.open({ kind: 'task', id: task.id, req: task.requirementId })
          : nav.followEvent(task.id, run.id) }, h('span', null, name), state);
    }
    // Missing scope fields and conflicting simultaneous observations
    // cannot select a winner. Keep the individual runs available below.
    if (uncertain) return h('div', { key }, h('span', null, name,
      h('small', null, !scope.environment || !scope.version ? '范围不完整，需核对各轮记录' : '同一时间的记录相互冲突')), state);
    const info = eventText(v, task, run);
    const time = v.time(run.at);
    return h('button', { type: 'button', key, 'data-visit-event': run.id,
      title: '定位' + info.tag + ' · ' + run.label,
      onClick: () => visit({ kind: 'event', id: run.id, req: task.requirementId }) },
      h('span', null, name, h('small', null, info.tag, ' · ', time.endsWith(':00') ? time.slice(0, -3) : time)),
      state, icon(h, 'chevron-right', 14));
  });
  if (!visit) return h('div', { className: 'wn-test-scopes', 'data-test-scopes': task.id }, ...rows);
  return h('section', { className: 'wn-version-results', 'data-results': task.id },
    h('h3', null, h('strong', { 'data-tone': tone(status) }, status),
      h('span', null, '负责人 ', task.ownerIds.map(v.name).join('、') || '未知')),
    task.state !== 'done' && h('p', null, '执行状态 · ', v.result(task)),
    h('p', null, shared ? shared + ' · 各版本最近结果' : '按环境与版本核对最近结果'),
    ...rows);
}
