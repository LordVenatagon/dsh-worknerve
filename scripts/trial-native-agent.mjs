// Copied into the isolated profile beside the unmodified host build. The
// provider has no transport, credentials, shell or text generation. Only the
// last message's role and the authorized result of this exact tool matter.
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withNativeSessions } from './worknerve.js';

const home = process.env.DSH_HOME;
const archive = join(dirname(process.execPath), 'resources', 'app.asar', 'dsh');
const fromHost = createRequire(join(archive, 'package.json'));
const provider = 'worknerve-local-tape';
const model = 'fixed-responses';
const tool = 'worknerve_current_business';
function namespace() {
  if (!globalThis.worknerveOffline || !home || realpathSync(home) !== home) throw Error('Isolated launcher required');
  const files = [home, join(home, 'sessions'), join(home, '.worknerve-dsh-trial.json')];
  const identity = files.map((file, i) => {
    const s = lstatSync(file, { bigint: true });
    if (realpathSync(file) !== file || !s.ino || (i === 2 ? !s.isFile() : !s.isDirectory()))
      throw Error('Unrecognized trial store');
    return [s.dev, s.ino, s.birthtimeNs].join('-');
  });
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}
function summary(facts) {
  if (!facts) return '本地演练未取得业务摘要。请在「业务关联」核对主目标和授权。';
  const { target, currentPlan, change, version, scheduleCoverage } = facts;
  const label = target.reference ? target.reference.source + ' · ' + target.reference.number : target.id;
  const lines = ['本地演练 · 已读取业务版本 ' + version, label + '　' + target.title];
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
  if (change) {
    lines.push('改期　' + change.prior + ' → ' + change.next);
    lines.push(change.basis ? '依据　' + change.basis.label + '（' + change.basis.id + '）' : '改期依据待核。');
  }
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

function* recording(render) {
  // The host may suspend this generator after opening a block. Redeem the
  // live one-use receipt only when handing off its first and only text.
  yield { type: 'block-start', index: 0, blockType: render ? 'text' : 'tool-call' };
  const block = render === undefined
    ? { type: 'tool-call', id: randomUUID(), name: tool, arguments: '{}' } : { type: 'text', text: render() };
  yield block.type === 'text' ? { type: 'text-delta', index: 0, text: block.text }
    : { type: 'tool-call-delta', index: 0, id: block.id, name: tool, argumentsDelta: '{}' };
  yield { type: 'block-end', index: 0, block };
  yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
  yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } };
}

const trial = JSON.parse(readFileSync(join(home, '.worknerve-dsh-trial.json'), 'utf8'));
const bridge = {
  provider, model, namespace: namespace(),
  verificationTrial: trial.verification === true, taskTrial: trial.tasks === true,
  available() { try { return namespace() === bridge.namespace; } catch { return false; } },
  install(ctx, receive) {
    class Offline extends LlmAdapter {
      async listModels(p) { return [{ id: model, name: '业务演练 · 固定响应', provider: p }]; }
      async *stream(req) {
        const last = req.messages?.at(-1);
        if (req.provider === provider && req.model === model && !req.purpose && req.sessionId && bridge.available() &&
            req.tools?.length === 1 && req.tools[0].name === tool) {
          if (last?.role === 'user') return yield* recording();
          if (last?.role === 'tool' && last.content?.length === 1 && last.content[0].type === 'text') {
            return yield* recording(() => summary(receive(req.sessionId, last.toolCallId, last.content[0].text)));
          }
        }
        yield* recording(() => summary());
      }
    }
    if (ctx.llm.listProviders().length) throw Error('Isolated provider required');
    ctx.llm.registerAdapter([provider], new Offline());
  }
};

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

let LlmAdapter;
const plugin = withNativeSessions(bridge);
export const { name, inject } = plugin;
export async function apply(ctx) {
  const sdk = fromHost.resolve('@deepseek-ai/dsh-llm');
  if (!sdk.startsWith(join(archive, 'node_modules') + sep)) throw Error('Installed DSH SDK required');
  ({ LlmAdapter } = await import(pathToFileURL(sdk).href));
  for (const dir of ['交付演练', '核对演练']) {
    const path = join(home, dir);
    if (!ctx.workspaceRegistry.list().some(space => space.path === path)) await ctx.workspaceRegistry.create(path);
  }
  await plugin.apply(ctx);
}
