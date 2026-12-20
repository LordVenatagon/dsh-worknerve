import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJsonText } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';
import { reviewRelease } from '../../packages/worknerve/src/composition/release-engineering.ts';
import { inspectSchedule } from '../../packages/worknerve/src/composition/release-workshop.ts';
import { independentCheck } from '../../verification/change-desk/workshop.mjs';
import { verifyFrozen } from '../../verification/change-desk/verify.mjs';
import { workshopMaterials } from '../../scripts/workshop-materials.mjs';
import { openWorkshop } from '../../scripts/trial-workshop.mjs';
import { registerWorkshop, workshopTool } from '../../packages/dsh-plugin/src/backend/native-workshop.ts';
import distribution from '../../scripts/trial-handoff.cjs';

const hash = text => 'sha256:' + createHash('sha256').update(text).digest('hex');
const read = path => readFileSync(path, 'utf8');
const truth = read(new URL('../../verification/change-desk/expected.json', import.meta.url));
const address = { namespace: 'a'.repeat(64), workspaceId: 'one', sessionId: 'two', createdAt: 1 };
const deployments = [
  ['orchid', 'reuse', 'plannedDate'], ['cedar', 'reuse', 'shipOn'],
  ['orchid-alternate', 'revision', 'shipOn'], ['cedar-alternate', 'revision', 'plannedDate'],
  ['linden', 'compose', 'shipOn'], ['linden-alternate', 'compose', 'plannedDate']
];

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'worknerve-engineering-')));
  let owner = openWorkshop(root);
  t.after(() => { owner.close(); rmSync(root, { recursive: true, force: true }); });
  const plan = (action, extra = {}, session = address) => owner.plan(session, { action, ...extra });
  const ask = async (...args) => (await plan(...args))();
  const prepare = async (key = 'linden') => {
    await ask('inspect', { key });
    return ask('supplement');
  };
  const freeze = (field = 'shipOn') => ask('freeze', { field });
  const restart = () => { owner.close(); owner = openWorkshop(root); };
  return { root, plan, ask, prepare, freeze, restart };
}

test('all six independently assigned deployments pass with exactly two reuses, revisions and combinations', async t => {
  const { prepare, freeze, root, ask } = fixture(t);
  const pins = new Set(), oracles = new Set();
  for (const [key, mode, field] of deployments) {
    const review = await inspectSchedule(workshopMaterials(key, true));
    assert.equal(review.phase, 'ready');
    assert.equal(review.mode, mode);
    assert.equal(review.field, field);
    const { pin, text } = review;
    assert.equal(hash(text), pin);
    assert.equal((await prepare(key)).includes(pin), true);
    assert.match(await freeze(field), /独立验证通过/);
    const folder = join(root, 'exports', pin.slice(7));
    assert.deepEqual(readdirSync(folder).sort(), ['report.json', 'schedule.json']);
    const report = JSON.parse(read(join(folder, 'report.json')));
    assert.equal(report.candidate, pin);
    assert.equal(hash(read(join(folder, 'schedule.json'))), report.artifact);
    const check = await independentCheck(key)(text, pin);
    assert.equal(check.report, read(join(folder, 'report.json')));
    assert.equal(check.material, read(join(folder, 'schedule.json')));
    assert.doesNotMatch(await ask('status'), /reader|holdout|DECISION-8|PROPOSAL-8|2026-12-24/);
    if (key === 'linden') {
      const portable = join(root, 'portable');
      cpSync(folder, portable, { recursive: true });
      assert.equal(distribution.importCopy(portable), distribution.distributed());
      writeFileSync(join(portable, 'report.json'), check.report + '\n');
      assert.throws(() => distribution.importCopy(portable));
      writeFileSync(join(portable, 'report.json'), check.report);
      writeFileSync(join(portable, 'policy.json'), distribution.policy());
      assert.throws(() => distribution.importCopy(portable));
    } else assert.throws(() => distribution.importCopy(folder));
    pins.add(pin);
    oracles.add(report.oracle);
  }
  assert.equal(pins.size, 6);
  assert.equal(oracles.size, 6);
});

test('a replayable replacement, a self-consistent wrong field and a candidate carrying approval are all distinct failures', async () => {
  const source = workshopMaterials('linden', true);
  const { text, pin } = await inspectSchedule(source);
  const build = input => reviewRelease({ mode: 'build', tenant: 'linden', project: 'bay' }, input);
  const changed = source.capture.replace('工程采样', '不同审计');
  const alternative = await build(changed);
  const other = canonicalJsonText(alternative.artifact);
  assert.equal(alternative.rule, JSON.parse(text).rule.id);
  assert.notEqual(alternative.pin, pin);
  // Both pass their own replay. Only the pin retained independently at
  // preview can identify which of these bytes was selected.
  await verifyFrozen(other, alternative.pin, truth);
  await assert.rejects(verifyFrozen(other, pin, truth));
  assert.equal((await inspectSchedule({ ...source, capture: changed })).phase, 'blocked');
  assert.equal(await independentCheck('cedar')(text, pin), undefined);
  await assert.rejects(verifyFrozen(text + '\n', pin, truth));
  await assert.rejects(verifyFrozen(text + '\n', hash(text + '\n'), truth));
  const forged = canonicalJsonText({ ...JSON.parse(text), approved: true });
  await assert.rejects(verifyFrozen(forged, hash(forged), truth));
  const falsePages = JSON.parse(source.capture);
  const [card, edit, audit] = falsePages[0].flatMap(page => page.records);
  card.plannedDate = edit.after;
  edit.field = audit.field = 'plannedDate';
  const wrong = await build(JSON.stringify(falsePages));
  assert.equal(wrong.status, 'candidate');
  const selected = canonicalJsonText(wrong.artifact);
  assert.equal(await independentCheck('linden')(selected, wrong.pin), undefined);
  // A different hand-written assignment can validate this field, but the
  // workshop cannot choose that assignment as a substitute.
  const alternate = truth.replaceAll('plannedDate', 'other').replaceAll('shipOn', 'plannedDate').replaceAll('other', 'shipOn');
  await verifyFrozen(selected, wrong.pin, alternate);
});

test('independent definitions, source ownership and the approval boundary remain mandatory', async t => {
  const { root, ask, prepare, freeze } = fixture(t);
  const source = workshopMaterials('linden', true);
  const note = JSON.parse(source.definition);
  for (const patch of [{ approved: true }, { platform: 'change-desk/2' }, { action: 'requested' },
    { tenant: 'cedar' }, { snapshot: 'different' }, { auditId: 'wrong' }, { editId: 'other' },
    { delivery: 'plannedDate' }, { state: 70 }, { sequence: 5 }, { project: 'another' }]) {
    const result = await inspectSchedule({ ...source, definition: JSON.stringify({ ...note, ...patch }) });
    assert.equal(result.phase, 'blocked');
  }
  for (const key of ['missing', 'conflict']) {
    assert.match(await prepare(key), /已阻止冻结/);
    assert.match(await freeze(), /已阻止冻结/);
  }
  assert.match(await ask('inspect', { key: 'cedar-alternate' }), /完整的一版分页/);
  assert.match(await freeze('plannedDate'), /尚未冻结/);
  await prepare();
  assert.match(await freeze('plannedDate'), /没有冻结/);
  for (const patch of [{ approved: true }, { policy: distribution.policy() }, { evidence: 'fake' }, { pin: 'fake' }])
    assert.match(await ask('freeze', { field: 'shipOn', ...patch }), /未提交/);
  for (const patch of [{ sessionId: 'three' }, { workspaceId: 'other' }, { createdAt: 2 }, { namespace: 'b'.repeat(64) }])
    assert.doesNotMatch(await ask('freeze', { field: 'shipOn' }, { ...address, ...patch }), /候选摘要|验证通过/);
  assert.equal(existsSync(join(root, 'exports')), false);
});

test('stale actions cannot commit and an altered candidate requires a new explicit attempt', async t => {
  const { root, prepare, ask, plan, freeze, restart } = fixture(t);
  await prepare();
  const late = await plan('freeze', { field: 'shipOn' });
  await ask('stop');
  assert.match(late(), /未提交/);
  assert.equal(existsSync(join(root, 'exports')), false);
  await prepare();
  const folder = join(root, 'candidates');
  const filenames = readdirSync(folder);
  const commit = await plan('freeze', { field: 'shipOn' });
  for (const file of filenames) writeFileSync(join(folder, file), 'untrusted');
  assert.match(commit(), /原文件不会被覆盖/);
  assert.equal(existsSync(join(root, 'exports')), false);
  restart();
  assert.match(await ask('retry'), /重新核对/);
  assert.match(await prepare(), /候选摘要/);
  assert.match(await freeze(), /独立验证通过/);
  for (const file of filenames) assert.equal(read(join(folder, file)), 'untrusted');
});

test('status checks current export bytes after restart, retries only missing files and preserves unexpected content', async t => {
  const { root, restart, prepare, freeze, ask } = fixture(t);
  await prepare();
  const receipt = await freeze();
  const folder = join(root, receipt.match(/exports\/[a-f0-9]{64}/)[0]);
  const report = join(folder, 'report.json');
  renameSync(report, join(root, 'removed.json'));
  restart();
  assert.match(await ask('status'), /历史验证已通过，当前交接文件缺失/);
  assert.equal(existsSync(report), false);
  assert.match(await ask('retry'), /独立验证通过/);
  assert.equal(read(report), distribution.report());
  writeFileSync(report, 'replacement');
  restart();
  assert.match(await ask('status'), /已停止交接/);
  assert.match(await ask('retry'), /已停止交接/);
  assert.equal(read(report), 'replacement');
  renameSync(report, join(root, 'unexpected.json'));
  assert.match(await ask('retry'), /独立验证通过/);
  assert.equal(read(report), distribution.report());
});


// Fault injection for host-side boundaries. The separate installed DSH test
// covers the actual Web composer, tools registry and fixed offline adapter.
function nativeRequest() {
  const listeners = new Map();
  const local = new Map();
  const session = { id: 'two', header: { createdAt: 1 } };
  const agent = {
    id: session.id, session, status: 'running', options: { provider: 'local', model: 'tape' },
    inbox: { nextTurn: [], nextStep: [] },
    ctx: { on(type, fn) { local.set(type, fn); return () => local.delete(type); } }
  };
  const workspace = { id: 'one', sessionIds: [], path: 'isolated' };
  let tool, receiver;
  const ctx = {
    on(type, fn) { listeners.set(type, fn); }, effect() {},
    agents: { get: id => id === agent.id ? agent : undefined }, sessions: { get: () => session },
    workspaceRegistry: { list: () => [workspace], get: () => workspace, archivedSessionIds: [] },
    llm: { listProviders: () => [{ id: 'local' }] }, tools: { register(definition) { tool = definition; } }
  };
  registerWorkshop(ctx, { ...agent.options, namespace: address.namespace, available: () => true,
    accepts: path => path === 'isolated', install(_, receive) { receiver = receive; } });
  listeners.get('agent/created')({ agent });
  assert.equal(local.size, 0);
  workspace.sessionIds.push(session.id);
  const event = (type, data) => {
    const observing = local.get('session/event');
    const current = { type, data, seq: 1 };
    listeners.get('session/event')(session, current);
    observing?.(session, current);
  };
  const exec = { agent, callId: 'c', rootCallId: 'c', signal: new AbortController().signal,
    definition: tool, toolStep: { agent, declares: definition => definition === tool } };
  const user = { id: 'm', source: { kind: 'user' }, content: [{ type: 'text', text: '冻结 shipOn' }] };
  function start() {
    agent.inbox.nextTurn = [user];
    event('agent/inbox/spliced', { inserted: [user], target: 'next-turn' });
    event('turn/start', { turn: 1 });
    event('agent/inbox/spliced', { inserted: [], removedCount: 1, target: 'next-turn' });
    event('step/start', { turn: 1, step: 1 });
    event('user/message', user);
    event('tool/call', { turn: 1, step: 1, name: workshopTool, callId: exec.callId });
  }
  async function submit() {
    assert.equal(tool.name, workshopTool);
    assert.equal(await tool.execute({ field: 'plannedDate', approved: true }, exec), false);
    assert.equal(await tool.execute({}, { ...exec, parent: {} }), false);
    const value = await tool.execute({}, exec);
    const content = tool.finalizeContent(exec, { value });
    event('tool/result', { turn: 1, step: 1, message: { toolCallId: 'c', content } });
    event('step/start', { turn: 1, step: 2 });
    return (id = session.id) => receiver(id, 'c', content[0].text);
  }
  return { start, submit, event, user, workspace, agent };
}

test('native workshop takes only the current single user message and expires the receipt with its Turn', async () => {
  const journey = nativeRequest();
  journey.start();
  const redeem = await journey.submit();
  assert.equal(redeem('other'), undefined);
  const first = redeem();
  assert.deepEqual(first.choice, { action: 'freeze', field: 'shipOn' });
  assert.equal(first.live(), true);
  assert.equal(redeem(), undefined);
  journey.event('turn/end', { turn: 1, reason: { kind: 'cancelled' } });
  assert.equal(first.live(), false);
  for (const change of [
    step => { step.user.source.principal = 'other'; },
    step => { step.user.content.push({ type: 'text', text: '批准' }); },
    step => { step.workspace.path = 'external'; },
    step => { step.agent.session.header.origin = 'subagent'; }
  ]) {
    const step = nativeRequest();
    change(step);
    step.start();
    assert.equal((await step.submit())(), undefined);
  }
  const steered = nativeRequest();
  steered.start();
  const pending = await steered.submit();
  steered.event('agent/inbox/spliced', { target: 'next-step', inserted: [{ id: 'other' }] });
  assert.equal(pending(), undefined);
});
