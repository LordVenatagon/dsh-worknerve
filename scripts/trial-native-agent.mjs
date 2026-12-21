// Copied into the isolated profile beside the unmodified host build. The
// provider has no transport, credentials, shell or text generation. Only the
// last message's role and the authorized result of this exact tool matter.
import { lstatSync, realpathSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { withNativeSessions } from './worknerve.js';
import { createTape, loadSdk } from './tape.js';

const home = process.env.DSH_HOME;
function summary(facts) {
  if (!facts) return '本地演练未取得业务摘要。请在「业务关联」核对主目标和授权。';
  const { target, currentPlan, change, changes, changeState, omittedChanges, version, scheduleCoverage } = facts;
  const label = target.reference ? target.reference.source + ' · ' + target.reference.number : target.id;
  const lines = ['本地演练 · 已读取业务版本 ' + version, label + '　' + target.title];
  if (target.reference?.revision) {
    const state = { ready: '待开始', active: '进行中', done: '已完成' }[target.reference.lastState ?? facts.state] ?? '未知';
    lines.push((target.reference.stale ? '来源断连，当前待核。上次确认' : '任务来源') +
      '第 ' + target.reference.revision + ' 版 · ' + state + '。');
  }
  if (target.id !== target.requirementId) lines.push('所属需求　' + target.requirementId + '　' + target.requirement);
  if (facts.repository) {
    lines[0] = 'GitHub 只读 · 公开事项 #' + facts.repository.number + ' · ' + facts.state;
    if (facts.repository.reason) lines[0] += ' · 关闭原因 ' + facts.repository.reason;
    lines[1] = target.title;
    lines.push('观察于 ' + facts.observedAt + ' · v' + version + ' · ' + facts.repository.scope);
    if (facts.repository.children.length) lines.push('原生子项　' + facts.repository.children.map(n=>'#' + n).join('、'));
    lines.push(...facts.repository.pullRequests);
    lines.push('仅含公开证据，私有计划与状态请在工作台核对。');
  }
  else if (facts.scheduleReview?.phase === 'pending') {
    lines.push('R-101 交付日待核。' + (facts.scheduleReview.reported ? '已收到你的报告。' : '') +
      (facts.scheduleReview.diagnostic ? '来源字段异常已记录。' : ''));
  } else if (['quarantined', 'approved'].includes(facts.scheduleReview?.phase))
    lines.push('已隔离错误排期。修正前暂停提供交付日。');
  else if (currentPlan) {
    lines.push('需求计划交付　' + currentPlan);
    if (facts.scheduleReview?.phase === 'restored') lines.push('第 7 版解释已修正，交付日未变。');
    if (facts.scheduleReview?.phase === 'verified') lines.push('第 8 版改期已复验。');
  }
  else lines.push(scheduleCoverage === 'partial' ? '改期记录不完整，交付日待核。' : '交付日待核。');
  if (changeState === 'initial') lines.push('首次核对，已记录当前事实供下次比较。');
  if (changeState === 'unknown') lines.push('变化依据不完整，仅列出本次可核实的事实。');
  if (changeState === 'none') lines.push('与上次收到的第 ' + facts.comparedWith + ' 版相比，本次核对范围无新增变化。');
  if (changeState === 'new') lines.push('与上次收到的第 ' + facts.comparedWith + ' 版相比，以下内容有变化　' + facts.changedFields.join('、'));
  for (const item of changes ?? (change ? [change] : [])) {
    lines.push((changeState === 'unknown' ? '当前可核实的改期　' : '改期　') + item.prior + ' → ' + item.next);
    lines.push(item.basis ? '依据　' + item.basis.label + '（' + item.basis.id + '）' : '改期依据待核。');
  }
  if (omittedChanges) lines.push('另有 ' + omittedChanges + ' 条改期未列出，请在工作台核对。');
  if (facts.verification) {
    const { total, passed, omitted, items } = facts.verification;
    lines.push('验证通过 ' + passed + ' / ' + total + ' 项，仍需发布决策。');
    const status = { passed: '通过', failed: '未通过', mixed: '结果不一致', unresolved: '结果待核',
      planned: '计划中', ready: '待开始', active: '执行中', blocked: '受阻', cancelled: '已取消', unknown: '状态未知' };
    const seen = new Set();
    for (const { taskId, result, observed, scope } of items) {
      if (!seen.has(taskId)) {
        seen.add(taskId);
        lines.push(taskId + '　' + (result !== observed ? status[result] + '，已观察到' : '执行已结束，') +
          status[observed] + (result === 'passed' ? '。' : '，验证前置未满足。'));
      }
      if (!scope) continue;
      const identity = [scope.source, scope.targetId, scope.environment ?? '环境待核', scope.version ?? '版本待核'].filter(Boolean).join(' / ');
      const attempt = scope.attempt ? '尝试 ' + scope.attempt + ' ' : '';
      const failure = scope.lastFailure ? '尝试 ' + scope.lastFailure + ' 未通过，' : '';
      const note = scope.reason === 'disconnected' ? failure + '来源断连，当前待核'
        : scope.reason === 'conflict' ? '同一时刻的结果冲突，待核'
        : scope.reason === 'incomplete' ? '环境或版本缺失，待核'
        : scope.recovered ? failure + attempt + '复测通过'
        : attempt + (scope.outcome === 'failed' ? '未通过，尚未恢复' : status[scope.outcome]);
      lines.push(identity + '　' + note);
    }
    if (omitted) lines.push('另有 ' + omitted + ' 组详情未列出，请在工作台核对。');
  }
  // Treat business text as literals in the native Markdown renderer.
  return lines.map(line => line.replace(/[\r\n]/g, ' ').replace(/[\\`*_{}[\]()#+.!<>|~-]/g, '\\$&')).join('  \n');
}

const trial = JSON.parse(readFileSync(join(home, '.worknerve-dsh-trial.json'), 'utf8'));
function contextSummary(result) {
  if (!result || result.status !== 'ok') return '当前没有可交付的业务上下文。';
  const context = result.context;
  const lines = [
    '业务上下文 · 已授权当前任务 ' + context.task.id,
    '需求　' + context.parent.requirement.title + ' · 阶段　' + context.parent.phase.title,
    '任务　' + context.task.title + ' · 状态　' + context.task.state,
    '观察版本　' + context.version + ' · 来源版本　' + context.sourceRevision + ' · ' + context.observedAt
  ];
  if (context.people.length) lines.push('相关人员　' + context.people.map(person => person.name ?? person.id).join('、'));
  if (context.events.length) lines.push('相关事件　' + context.events.map(event => event.label).join('、'));
  if (context.evidence.length) lines.push('证据　' + context.evidence.map(item => item.label).join('、'));
  if (context.agentActivities.length) lines.push('Agent 活动　' + context.agentActivities.map(item => item.summary).join('、'));
  if (context.documents.length) lines.push('交付物　' + context.documents.map(item => item.title).join('、'));
  lines.push('关系　' + context.edges.length + ' 条，正文需在工作台按当前授权单独读取。');
  return lines.map(line => line.replace(/[\r\n]/g, ' ').replace(/[\\`*_{}[\]()#+.!<>|~-]/g, '\\$&')).join('  \n');
}
const bridge = createTape('worknerve_current_business', '业务演练 · 固定响应', value =>
  value?.context ? contextSummary(value) : summary(value));
bridge.verificationTrial = trial.verification === true;
bridge.taskTrial = trial.tasks === true;

if (process.env.WORKNERVE_TRIAL_GITHUB === '1') {
  const isolated = () => process.connected && bridge.available() &&
    JSON.parse(readFileSync(join(home,'.worknerve-dsh-trial.json'),'utf8')).github === true;
  if (!isolated() || process.env.WORKNERVE_TRIAL_CEDAR !== undefined) throw Error('GitHub isolation required');
  bridge.github = Object.freeze({
    namespace:bridge.namespace,
    available() { try { return !!isolated(); } catch { return false; } },
    read(signal,tracked,baseline) {
      signal.throwIfAborted();
      if (!isolated()) throw Error('Unavailable');
      return new Promise((resolve,reject) => {
        const id = randomUUID();
        const clear = () => {
          process.off('message',reply);
          process.off('disconnect',abort);
          signal.removeEventListener('abort',abort);
        };
        const abort = () => {
          clear();
          if (process.connected) process.send({ type:'github-cancel', id },()=>{});
          reject(Error('Unavailable'));
        };
        let commit = Promise.resolve();
        const reply = message => {
          if (message?.id !== id) return;
          if (message.type === 'github-baseline') {
            commit = commit.then(()=>baseline(message.value)).catch(abort);
            return;
          }
          if (message.type !== 'github-batch') return;
          clear();
          if (signal.aborted || !message.value) reject(Error('Unavailable'));
          else commit.then(()=>resolve(message.value),abort);
        };
        process.on('message',reply);
        process.once('disconnect',abort);
        signal.addEventListener('abort',abort,{ once:true });
        process.send({ type:'github-read', id, tracked },error=>{ if (error) abort(); });
      });
    }
  });
}

const member = process.env.WORKNERVE_TRIAL_CEDAR;
const handoff = process.env.WORKNERVE_TRIAL_HANDOFF;
if (handoff !== undefined) {
  const marker = join(home, '.worknerve-dsh-trial.json');
  const current = () => process.connected && bridge.available() &&
    JSON.parse(readFileSync(marker, 'utf8')).handoff === handoff;
  if (bridge.github || member !== undefined || !globalThis.worknerveHandoff || !current())
    throw Error('Isolated handoff required');
  bridge.handoff = Object.freeze({ ...globalThis.worknerveHandoff, member: handoff, namespace: bridge.namespace,
    available() { try { return !!current(); } catch { return false; } }
  });
}
if (member !== undefined) {
  const marker = join(home, '.worknerve-dsh-trial.json');
  const readProfile = () => JSON.parse(readFileSync(marker, 'utf8'));
  const scheduleReview = readProfile().scheduleReview === true;
  const readMember = () => {
    const profile = readProfile();
    return (profile.scheduleReview === true) === scheduleReview ? profile.cedar : undefined;
  };
  if (!['zhou', 'lin'].includes(member) || readMember() !== member) throw Error('Unknown Cedar member');
  bridge.cedar = Object.freeze({
    member, scheduleReview, namespace: bridge.namespace,
    available() { try { return bridge.available() && readMember() === member; } catch { return false; } },
    read(version) {
      if (version !== 1 && version !== 2) throw Error('Unknown profile version');
      const file = join(home, 'cedar-' + version + '.json');
      const s = lstatSync(file);
      if (!s.isFile() || s.size > 2048 || realpathSync(file) !== file) throw Error('Invalid Cedar profile');
      return readFileSync(file, 'utf8');
    }
  });
}

const plugin = withNativeSessions(bridge);
export const { name, inject } = plugin;
export async function apply(ctx) {
  await loadSdk();
  for (const dir of ['交付演练', '核对演练']) {
    const path = join(home, dir);
    if (!ctx.workspaceRegistry.list().some(space => space.path === path)) await ctx.workspaceRegistry.create(path);
  }
  await plugin.apply(ctx);
}
