// The isolated launcher owns the engineering receipt. The DSH Host can
// request a bounded action for its live session, never supply material,
// validation results, approval data or an output path.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inspectSchedule } from '../packages/worknerve/src/composition/release-workshop.ts';
import { digestId } from '../packages/worknerve/src/composition/release-package.ts';
import { exactRecord } from '../packages/worknerve/src/domains/adapter/release-log.ts';
import { workshopMaterials } from './workshop-materials.mjs';
import { assignment, independentCheck } from '../verification/change-desk/workshop.mjs';

const digest = text => 'sha256:' + createHash('sha256').update(text).digest('hex');
const help = '发送「核对 linden」「核对 orchid」或「核对 cedar」。加空格和「对照」可选另一部署，例如「核对 cedar 对照」。' +
  '「核对 缺证」和「核对 冲突」演示阻塞。「进度」查看依据，「停止」结束当前选择。';
const stale = '本轮选择或对应材料已变化，未提交。请重新核对部署、补证和冻结。';
const changed = '候选文件缺失或与独立保存的摘要不同，已停止交接。请重新核对部署、补证并明确冻结。原文件不会被覆盖。';
const occupied = '导出目录存在意外文件或内容变化，已停止交接。请单独保留并移走可疑文件，再发送「重试验证」。';
const mark = lines => ['接入演练 · 本机合成', ...lines].join('  \n');
function accepts(address, choice) {
  if (!exactRecord(address, ['namespace', 'workspaceId', 'sessionId', 'createdAt']) ||
      !/^[a-f0-9]{64}$/.test(address.namespace) || !Number.isSafeInteger(address.createdAt) ||
      ![address.workspaceId, address.sessionId].every(value => typeof value === 'string' && value.length > 0 && value.length <= 256))
    return false;
  switch (choice?.action) {
    case 'inspect': return exactRecord(choice, ['action', 'key']) && typeof choice.key === 'string';
    case 'freeze': return exactRecord(choice, ['action', 'field']) && ['shipOn', 'plannedDate'].includes(choice.field);
    case 'help': case 'status': case 'supplement': case 'retry': case 'stop': return exactRecord(choice, ['action']);
    default: return false;
  }
}
const directory = (path, create = true) => {
  if (create && !existsSync(path)) mkdirSync(path);
  if (!lstatSync(path).isDirectory() || realpathSync(path) !== path) throw Error('Isolated directory required');
  return path;
};
function read(path) {
  const info = lstatSync(path);
  if (!info.isFile() || info.nlink !== 1 || info.size > 32768 || realpathSync(path) !== path)
    throw Error('Invalid workshop material');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}

// Missing files can be recovered by replaying the same frozen candidate.
// Never repair an unexpected file, extra file, link or replacement in place.
function availability(root, state) {
  try {
    const parent = directory(join(root, 'exports'), false);
    const out = directory(join(parent, state.pin.slice(7)), false);
    const expected = new Map([['schedule.json', state.digest], ['report.json', state.reportDigest]]);
    const actual = readdirSync(out);
    for (const name of actual) {
      if (!expected.has(name) || digest(read(join(out, name))) !== expected.get(name)) return 'conflict';
    }
    return actual.length === expected.size ? 'ready' : 'missing';
  } catch (error) { return error.code === 'ENOENT' ? 'missing' : 'conflict'; }
}
function put(path, text) {
  if (!existsSync(path)) writeFileSync(path, text, { flag: 'wx' });
  if (read(path) !== text) throw Error('Workshop file changed');
}

function describe(state) {
  if (!state) return [help];
  const { phase, detail, field, pin } = state;
  if (phase === 'collect') return [...detail, '发送「补证」读取对应部署的独立材料，或「停止」。尚未冻结。'];
  if (phase === 'blocked') return [...detail, '证据不足，已阻止冻结。请重新选择已核实的部署或发送「停止」。'];
  if (phase === 'ready') return [...detail, '候选摘要 ' + pin,
    '核对无误后发送「冻结 ' + field + '」提交本版独立验证，或「停止」。冻结不授予安装许可。'];
  if (phase === 'retry') return ['已冻结 ' + pin + '。验证或导出暂不可用。排除故障后发送「重试验证」复用同一候选。'];
  if (phase === 'missing') return ['历史验证已通过，当前交接文件缺失。请发送「重试验证」用原候选重验并补齐。'];
  if (phase === 'conflict') return [occupied];
  if (phase === 'changed') return [changed];
  if (phase === 'rejected') return ['冻结版本未通过完整性或独立验证。没有交接文件。请核查工程材料，重新选择、补证和冻结。'];
  if (phase !== 'verified') return [stale];
  return [...detail, '独立验证通过 · 相邻留出修订、日期与审计依据吻合。错字段、非生效动作、错账号和缺页均被拒。',
    '候选 ' + pin, '制品 ' + state.digest, '报告 ' + state.reportDigest,
    '导出目录 exports/' + pin.slice(7) + '，仅交接 schedule.json 和 report.json。',
    '验证报告不授权安装。成员仅可使用与预置许可完全一致的 Linden 版本。'];
}

export function openWorkshop(root) {
  const db = new DatabaseSync(join(root, 'engineering.sqlite'), { allowExtension: false });
  db.exec('CREATE TABLE IF NOT EXISTS choices (owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, state TEXT NOT NULL)');
  const previous = db.prepare('SELECT revision,state FROM choices WHERE owner=?');
  const write = db.prepare('INSERT OR REPLACE INTO choices VALUES (?,?,?)');
  const candidate = ({ pin, attempt }) => {
    if (!digestId(pin) || !/^[0-9a-f-]{36}$/.test(attempt)) throw Error('Invalid receipt');
    return join(directory(join(root, 'candidates')), attempt + '.json');
  };
  const files = pin => directory(join(directory(join(root, 'exports')), pin.slice(7)));
  const basis = key => digest(JSON.stringify([workshopMaterials(key, true), assignment(key)]));
  const valid = state => !state || state.basis === basis(state.key);
  async function plan(address, choice) {
    if (!accepts(address, choice)) return () => mark(['请求不符合本机工程范围，未提交。']);
    const owner = JSON.stringify([address.namespace, address.workspaceId, address.sessionId, address.createdAt]);
    const record = previous.get(owner);
    const state = record && JSON.parse(record.state);
    const unchanged = () => previous.get(owner)?.revision === record?.revision;
    const say = (...lines) => () => mark(unchanged() ? lines : [stale]);
    function save(next) {
      write.run(owner, (record?.revision ?? 0) + 1, JSON.stringify(next));
      return mark(next ? describe(next) : ['已停止当前选择。既有交接文件保留。', help]);
    }
    const change = (next, material) => () => {
      if (!unchanged()) return mark([stale]);
      if (material) put(candidate(next), material);
      return save(next);
    };
    const { action } = choice;
    if (action === 'stop') return change(null);
    if (action === 'inspect') {
      const key = choice.key;
      const capture = workshopMaterials(key, false);
      const review = await inspectSchedule(capture);
      const detail = review.phase === 'blocked' ? [capture.tenant + ' / ' + capture.project + ' 对照部署 · ' + review.question] :
        [...review.detail, '哪一个日期是正式交付计划，哪一个用于测试？还需该部署的流程与字段定义。'];
      return change({ key, phase: 'collect', detail, basis: basis(key) });
    }
    if (!state || action === 'help') return say(help);
    if (!valid(state)) return say(stale);
    if (action === 'supplement' && state.phase === 'collect') {
      const result = await inspectSchedule(workshopMaterials(state.key, true));
      if (result.phase !== 'ready') return change({ ...state, phase: 'blocked',
        detail: [result.phase === 'blocked' ? result.question : '没有对应的企业字段定义，无法区分测试与交付日期。'] });
      const { text, pin, field, detail } = result;
      return change({ ...state, phase: 'ready', detail, pin, field, attempt: randomUUID() }, text);
    }
    if (!['ready', 'verified', 'retry', 'missing', 'conflict'].includes(state.phase)) return say(...describe(state));
    let bytes;
    try {
      bytes = read(candidate(state));
      if (digest(bytes) !== state.pin) throw Error('Changed candidate');
    } catch { return change({ ...state, phase: 'changed' }); }
    if (state.phase === 'verified' || state.phase === 'conflict') {
      const status = availability(root, state);
      if (status === 'conflict') return say(occupied);
      if (status === 'missing') state.phase = 'missing';
    }
    const first = action === 'freeze' && state.phase === 'ready';
    const again = action === 'retry' && ['retry', 'missing', 'conflict'].includes(state.phase);
    if (first && choice.field !== state.field) return say('所选字段与核实材料不一致，没有冻结。', ...describe(state));
    if (!first && !again) return say(...describe(state));
    // Never rebuild or choose a rule from the held-out deployment. Only the
    // launcher can use this separately retained digest and assignment.
    let checked;
    try { checked = await independentCheck(state.key)(bytes, state.pin); }
    catch { return change({ ...state, phase: 'retry' }); }
    if (!checked) return change({ ...state, phase: 'rejected' });
    return () => {
      if (!unchanged()) return mark([stale]);
      try {
        if (read(candidate(state)) !== bytes) throw Error('Changed candidate');
      } catch { return save({ ...state, phase: 'changed' }); }
      const result = { ...state, digest: checked.digest, reportDigest: checked.reportDigest };
      if (availability(root, result) === 'conflict') return save({ ...result, phase: 'conflict' });
      try {
        const out = files(state.pin);
        put(join(out, 'schedule.json'), checked.material);
        put(join(out, 'report.json'), checked.report);
      } catch { return save({ ...result, phase: 'retry' }); }
      const status = availability(root, result);
      return save({ ...result, phase: status === 'ready' ? 'verified' : status });
    };
  }

  // A second live check by the registered receiver is required before any
  // state or export changes. An old, aborted or repeated reply has no effect.
  function connect(child) {
    const pending = new Map();
    const send = value => { if (child.connected) child.send(value, () => {}); };
    child.on('message', async message => {
      const { id, type } = message ?? {};
      if (typeof id !== 'string') return;
      const respond = text => send({ type: 'workshop-response', id, text });
      try {
        if (type === 'workshop-plan' && pending.size < 16 && !pending.has(id)) {
          const commit = await plan(message.address, message.choice);
          pending.set(id, commit);
          setTimeout(() => pending.delete(id), 8000).unref();
          send({ type: 'workshop-ready', id });
        } else if (type === 'workshop-commit') {
          const commit = pending.get(id);
          pending.delete(id);
          if (commit) respond(commit());
        }
      } catch { respond(mark([stale])); }
    });
  }
  return { plan, connect, close: () => db.close() };
}
