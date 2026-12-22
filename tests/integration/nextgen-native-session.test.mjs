import { dropPhaseWindows } from './fixtures/legacy-phase-windows.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';

const host = { namespace: 'trial-1', workspaceId: 'workspace-1', sessionId: 'session-1', createdAt: 1 };
const req = { kind: 'requirement', requirementId: 'R-101', id: 'R-101' };
const phase = { ...req, kind: 'phase', id: 'PH-101-1' };
const task = { ...req, kind: 'task', id: 'T-101-1-1' };
const at = '2026-12-20T03:30:00Z';
const cmd = (revision, target, action, requestId = 'command-' + revision) =>
  ({ revision, target, action, requestId, version: 1 });

async function environment(t, edit) {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-native-'));
  const databasePath = join(dir, 'workspace.sqlite');
  let runtime = createNextGenWorkspaceRuntime({ databasePath });
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); });
  const observation = structuredClone(buildBuiltinNextGenRevision(1));
  edit?.(observation.requirements.find(r => r.id === req.id));
  const ingest = await runtime.ingest(observation, { expectedEpoch: 1 });
  assert.equal(ingest.status, 'ok');
  return {
    runtime, databasePath, session: runtime.openSession(host),
    restart() {
      runtime.close();
      runtime = createNextGenWorkspaceRuntime({ databasePath });
      return runtime;
    }
  };
}

test('Explicit native links, future scope and witnessed Turn are independent and replay-safe', async t => {
  const { runtime, session, restart } = await environment(t);
  assert.equal(session.page({ ...task, requirementId: 'R-102' }), undefined);
  assert.equal(session.mutate(cmd(0, { ...req, id: 'R-102' }, 'attach')), undefined);
  assert.deepEqual(session.mutate(cmd(0, req, 'attach')), { revision: 1, replayed: false });
  assert.deepEqual(session.mutate(cmd(0, req, 'attach')), { revision: 1, replayed: true });
  assert.equal(session.mutate(cmd(0, phase, 'attach')), undefined);
  assert.equal(session.mutate(cmd(0, phase, 'attach', 'stale')), undefined);
  assert.equal(session.begin(1, 1, 1, at), undefined);
  assert.equal(session.mutate(cmd(1, task, 'focus')).revision, 2);
  const first = session.begin(2, 2, 2, at);
  const facts = first.context();
  assert.equal(facts.target.id, task.id);
  assert.equal(facts.currentPlan, '2026-12-26');
  assert.equal(facts.change.basis.id, 'SYN-R101-2026-12-26');
  assert.ok(Buffer.byteLength(JSON.stringify(facts)) <= 2048);
  for (const extra of ['documents', 'related', 'phases', 'people', 'agentActivities', 'evidence']) assert.ok(!(extra in facts));
  const context = first.businessContext();
  assert.equal(context.status, 'ok');
  assert.equal(context.context.task.id, task.id);
  assert.ok(!Object.hasOwn(context.context, 'status'));
  assert.ok(context.context.documents.every(document => !Object.hasOwn(document, 'text')));
  assert.equal(first.businessContext().context.version, facts.version);
  assert.equal(session.begin(2, 2, 2, at), undefined);
  assert.equal(session.mutate(cmd(2, phase, 'focus')).revision, 3);
  assert.equal(session.begin(3, 3, 2, at), undefined); // queued before the switch
  assert.equal(first.context().target.id, task.id);
  assert.equal(first.read(2), false);
  assert.equal(first.read(1), true);
  assert.equal(first.end('completed'), true);
  assert.equal(first.context(), undefined);
  const selected = session.page(phase);
  assert.equal(selected.links.length, 3);
  assert.deepEqual(selected.links.filter(link => link.primary).map(link => link.id), [phase.id]);
  assert.equal(session.page(task).related[0].activities[0].readVersion, 1);
  assert.equal(runtime.query('A', { kind: 'requirement', requirementId: req.id }).requirement.lifecycle, 'active');
  const pending = session.begin(4, 4, 3, at);
  assert.equal(pending.context().target.id, phase.id);
  assert.equal(pending.businessContext().reason, 'target-not-task');
  const claim = session.admission();
  const resumed = restart().openSession(host);
  assert.equal(resumed.begin(5, 5, claim, at), undefined);
  assert.equal(pending.context(), undefined);
  assert.equal(resumed.page(phase).related[0].activities[0].state, 'unknown');
  assert.equal(resumed.page(phase).related[0].activities[0].observation, 'unknown');
  assert.equal(resumed.page(task).related[0].activities[0].state, 'completed');
  assert.equal(resumed.page(task).related[0].activities[0].observation, 'observed');
  assert.equal(resumed.page(task).related[0].activities[0].endReason, 'completed');
  assert.equal(resumed.begin(4, 4, 3, at), undefined);
  assert.equal(resumed.mutate(cmd(3, phase, 'clear')).revision, 4);
  assert.equal(resumed.begin(5, 5, 4, at), undefined);
  assert.ok(!resumed.page().links.some(link => link.primary));
});

test('Revocation, unlink/relink, namespace changes and stale source commands never retarget a live turn', async t => {
  const { runtime, session, restart } = await environment(t);
  session.mutate(cmd(0, req, 'focus'));
  const active = session.begin(10, 1, 1, at);
  for (const replacement of [{ workspaceId: 'other' }, { namespace: 'clone' }, { sessionId: 'fork' }, { createdAt: 2 }]) {
    const other = runtime.openSession({ ...host, ...replacement });
    assert.equal(other.page().links.length, 0);
    if (replacement.namespace || replacement.workspaceId) assert.equal(other.page(req).related.length, 0);
    assert.equal(other.begin(10, 1, 1, at), undefined);
  }
  assert.equal(runtime.openSession({ ...host, sessionId: 'peer' }).page(req).related.length, 1);
  assert.equal(session.mutate(cmd(1, req, 'detach')).revision, 2);
  assert.equal(session.mutate(cmd(2, req, 'focus')).revision, 3);
  assert.equal(active.context(), undefined);
  assert.equal(active.read(1), false);
  assert.deepEqual(session.page(req).related[0].activities, []);
  const later = session.begin(20, 2, 3, at);
  assert.equal((await runtime.ingest(buildBuiltinNextGenRevision(2), { expectedEpoch: runtime.meta().epoch })).status, 'ok');
  assert.equal(later.context().version, 2);
  assert.equal(later.read(1), false);
  assert.equal(session.mutate(cmd(3, req, 'detach')), undefined);
  runtime.revoke('A');
  assert.equal(session.valid(), false);
  assert.equal(session.page(), undefined);
  assert.equal(later.context(), undefined);
  runtime.grant('A');
  assert.equal(later.context(), undefined);
  assert.equal(session.mutate(cmd(0, req, 'focus')), undefined);
  assert.deepEqual(runtime.openSession(host).page().links, []);
  assert.deepEqual(restart().openSession(host).page(req).related, []);
});

test('Business Context loses the original task edge before a removed Turn can read it', async t => {
  const { session } = await environment(t);
  assert.deepEqual(session.mutate(cmd(0, req, 'attach')), { revision: 1, replayed: false });
  assert.equal(session.mutate(cmd(1, task, 'focus')).revision, 2);
  const active = session.begin(1, 1, 2, at);
  assert.equal(active.businessContext().status, 'ok');
  assert.equal(session.mutate(cmd(2, task, 'detach')).revision, 3);
  assert.deepEqual(active.businessContext(), { status: 'unavailable', reason: 'revoked' });
});

test('Partial, unknown and contradictory legacy schedules keep the target without an asserted date or latest basis', async t => {
  for (const coverage of ['unknown', 'partial', 'complete']) {
    const { session, databasePath } = await environment(t, r => {
      if (coverage !== 'complete') { r.scheduleCoverage = coverage; r.currentPlan = '2026-12-31'; }
    });
    if (coverage === 'complete') {
      const db = new DatabaseSync(databasePath);
      try {
        db.prepare("UPDATE nextgen_change SET occurred_at='2026-12-16T06:50:00Z' WHERE requirement_id='R-101' AND prior='2026-12-18'").run();
      } finally { db.close(); }
    }
    session.mutate(cmd(0, task, 'focus'));
    const turn = session.begin(5, 1, 1, at);
    const facts = turn.context();
    assert.equal(facts.target.id, task.id);
    assert.equal(facts.scheduleCoverage, coverage === 'complete' ? 'unknown' : coverage);
    assert.deepEqual(turn.businessContext(), { status: 'unavailable', reason: 'basis-changed' });
    assert.equal(turn.prepareContext(), undefined);
    assert.equal(session.page().links[0].activities[0].readVersion, undefined);
    assert.equal(facts.change, undefined);
    assert.equal(facts.currentPlan, undefined);
    assert.equal(facts.plannedDate, undefined);
  }
});

test('A native session keeps a delivery cursor across related changes and reports no-new conservatively', async t => {
  const { runtime, session, restart } = await environment(t, r => { r.currentPlan = '2026-12-18'; r.changes = []; });
  session.mutate(cmd(0, req, 'focus'));
  const first = session.begin(1, 1, 1, at);
  assert.equal(first.context().currentPlan, '2026-12-18');
  assert.equal(first.context().changeState, 'initial');
  assert.equal(first.read(1), true);
  assert.equal(first.end('completed'), true);

  const next = structuredClone(buildBuiltinNextGenRevision(2));
  const requirement = next.requirements.find(r => r.id === req.id);
  requirement.currentPlan = '2026-12-22';
  requirement.changes = [
    { prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-20T01:00:00Z', basis: { id: 'CEDAR-7', label: '改期到 20 日', source: 'cedar', observedAt: '2026-12-20T01:00:01Z', version: 7 } },
    { prior: '2026-12-20', next: '2026-12-22', occurredAt: '2026-12-20T02:00:00Z', basis: { id: 'CEDAR-8', label: '改期到 22 日', source: 'cedar', observedAt: '2026-12-20T02:00:01Z', version: 8 } }
  ];
  assert.equal((await runtime.ingest(next, { expectedEpoch: runtime.meta().epoch })).status, 'ok');
  const second = session.begin(2, 2, 1, at);
  const changed = second.context();
  assert.equal(changed.currentPlan, '2026-12-22');
  assert.equal(changed.changeState, 'new');
  assert.deepEqual(changed.changes.map(c => c.basis.id), ['CEDAR-7', 'CEDAR-8']);
  assert.equal(second.read(2), true);
  assert.equal(second.end('completed'), true);

  const third = session.begin(3, 3, 1, at);
  const unchanged = third.context();
  assert.equal(unchanged.changeState, 'none');
  assert.deepEqual(unchanged.changes, []);
  assert.equal(third.read(2), true);
  assert.equal(third.end('completed'), true);
  const resumed = restart().openSession(host);
  const resumedTurn = resumed.begin(4, 4, 1, at);
  const afterRestart = resumedTurn.context();
  assert.equal(afterRestart.changeState, 'none');
  assert.equal(resumedTurn.read(2), true);
  assert.equal(resumedTurn.end('completed'), true);
});

import { createNativeBindings } from '../../packages/dsh-plugin/src/backend/native-bindings.ts';

// Fault injection only. The separate installed-host journey proves the real
// service contracts, composer, queue, steps, tool, adapter and reverse route.
async function exerciseAgent(t) {
  const { runtime, session } = await environment(t);
  const events = new Map();
  const agent = {
    id: host.sessionId, status: 'running', session: { id: host.sessionId, header: { id: host.sessionId, createdAt: 1 } },
    inbox: { nextTurn: [], nextStep: [] }, options: { provider: 'tape', model: 'fixed' },
    ctx: { on(type, fn) { events.set(type, fn); return () => events.delete(type); } }
  };
  let receive, tool, allowed = true;
  const workspace = { id: host.workspaceId, sessionIds: [host.sessionId] };
  const ctx = {
    agents: { get: id => id === agent.id ? agent : undefined }, sessions: { get: () => agent.session },
    workspaceRegistry: { list: () => [workspace], get: id => id === workspace.id ? workspace : undefined, archivedSessionIds: [] },
    llm: { listProviders: () => [{ id: 'tape' }] },
    tools: { register: definition => { tool = definition; } }, on() {}, effect() {}
  };
  const bridge = createNativeBindings(ctx, runtime, {
    namespace: host.namespace, ...agent.options, available: () => allowed,
    install: (_, handler) => { receive = handler; }
  }, () => {});
  assert.equal(tool.name, 'worknerve_current_business');
  const locator = { sessionId: agent.id, workspaceId: workspace.id, action: 'bindings' };
  const handle = (body, current = () => true) => bridge.handle({ ...locator, ...body }, current);
  const prepare = { mode: 'prepare', target: req, operation: 'focus', revision: 0, generation: 1, version: 1 };
  const first = await handle(prepare);
  const stale = await handle({ ...prepare, target: task });
  const confirm = { mode: 'confirm', ticket: first.ticket };
  assert.equal(await handle({ ...confirm, target: task }), undefined);
  assert.equal(await handle(confirm, () => false), undefined);
  assert.equal((await handle(confirm)).receipt.replayed, false);
  assert.equal((await handle(confirm)).receipt.replayed, true);
  assert.equal(await handle({ ...confirm, ticket: stale.ticket }), undefined);
  const user = { id: 'message-1', source: { kind: 'user' } };
  const event = (type, data) => events.get('session/event')?.(agent.session, { seq: 10, type, data });
  const queue = (message = user) => {
    agent.inbox.nextTurn = [message];
    event('agent/inbox/spliced', { target: 'next-turn', inserted: [message] });
  };
  const exec = { agent, callId: 'call-1', rootCallId: 'call-1', signal: new AbortController().signal,
    definition: tool, toolStep: { agent, declares: definition => definition === tool } };
  function start(message = user, extra) {
    event('turn/start', { turn: 1 });
    event('agent/inbox/spliced', { target: 'next-turn', inserted: [], removedCount: 1 });
    event('step/start', { turn: 1, step: 1 });
    event('user/message', message);
    if (extra) event('user/message', extra);
    event('tool/call', { turn: 1, step: 1, name: tool.name, callId: exec.callId });
  }
  function result(text) {
    event('tool/result', { turn: 1, step: 1, message: { toolCallId: exec.callId, content: [{ type: 'text', text }] } });
    event('step/start', { turn: 1, step: 2 });
  }
  return { queue, start, result, event, tool, exec, session, runtime, handle,
    receive: (text, accept) => receive(agent.id, exec.callId, text, accept), drop: () => { allowed = false; } };
}

const spare = { ...task, id: 'TASK-209' };
function withSpare(revision, label, phase = 0) {
  const next = structuredClone(buildBuiltinNextGenRevision(1));
  next.sourceRevision = revision;
  const r = next.requirements.find(r => r.id === req.id);
  const p = r.phases[phase];
  if (label) p.tasks.push({ ...spare, title: label, phaseId: p.id, state: 'active', ownerIds: [],
    dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: [] });
  return next;
}

test('An inbox entry and its real start both require a continuously verifiable primary', async t => {
  for (const when of ['queue', 'between', 'start', 'before-tool', 'rename']) {
    const a = await exerciseAgent(t);
    let revision = 1;
    const observe = async title => assert.equal((await a.runtime.ingest(withSpare(++revision, title))).status, 'ok');
    await observe('original');
    assert.equal(a.session.mutate({ ...cmd(1, spare, 'focus'), version: 2 }).revision, 2);
    if (when === 'queue') await observe();
    a.queue();
    if (when === 'start' || when === 'between') await observe();
    if (when !== 'start') await observe('renamed');
    a.start();
    if (when === 'before-tool') await observe();
    await observe('returned');
    const accepted = await a.tool.execute({}, a.exec);
    const [{ text }] = a.tool.finalizeContent(a.exec, { value: accepted, isError: false });
    a.result(text);
    assert.equal(a.receive(text)?.target.title, when === 'rename' ? 'returned' : undefined, when);
    const actual = a.session.page(spare);
    const count = Number(when === 'rename' || when === 'before-tool');
    assert.equal(actual.links.find(l => l.primary).activities.length, count, when);
    assert.equal(actual.related[0].activities.length, count, when);
    assert.equal(actual.related[0].activities[0]?.readVersion, when === 'rename' ? revision : undefined);
  }
});

test('A bound native Turn can request its authorized task Context through the same receipt fence', async t => {
  const a = await exerciseAgent(t);
  const contextMessage = { id: 'message-context', source: { kind: 'user' },
    content: [{ type: 'text', text: '读取上下文' }] };
  const plan = await a.handle({ mode: 'prepare', target: task, operation: 'focus', revision: 1, generation: 1, version: 1 });
  assert.equal((await a.handle({ mode: 'confirm', ticket: plan.ticket })).receipt.replayed, false);
  a.queue(contextMessage);
  a.start(contextMessage);
  const accepted = await a.tool.execute({}, a.exec);
  assert.equal(accepted, true);
  const receipt = a.tool.finalizeContent(a.exec, { value: accepted, isError: false })[0].text;
  a.result(receipt);
  const result = a.receive(receipt);
  assert.equal(result.status, 'ok');
  assert.equal(result.context.task.id, task.id);
  assert.ok(result.context.events.every(event => event.requirementId === req.requirementId));
  assert.ok(result.context.documents.every(document => !Object.hasOwn(document, 'text')));
  assert.equal(a.receive(receipt), undefined);
  assert.equal(a.session.page().links.find(l => l.primary).activities[0].readVersion, result.context.version);
});

test('A delivered task Context acknowledges only its own basis and never consumes schedule changes', async t => {
  const { session, runtime, restart } = await environment(t, r => { r.currentPlan = r.originalPlan; r.changes = []; });
  session.mutate(cmd(0, task, 'focus'));
  const first = session.begin(1, 1, 1, at);
  assert.equal(first.read(1), true);
  first.end('completed');
  const stale = session.begin(2, 2, 1, at).prepareContext();
  assert.equal((await runtime.ingest(buildBuiltinNextGenRevision(2))).status, 'ok');
  assert.equal(stale.commit(), false);
  const second = session.begin(3, 3, 1, at);
  const context = second.prepareContext();
  const { status, ...expected } = runtime.query('A', { kind: 'task', taskId: task.id });
  assert.equal(status, 'ok');
  assert.deepEqual(context.facts, { status, context: expected });
  assert.equal(context.commit(), true);
  assert.equal(context.commit(), false);
  second.end('completed');
  const fresh = restart().openSession(host);
  assert.deepEqual(fresh.page().links[0].activities.map(a => a.readVersion), [2, undefined, 1]);
  const summary = fresh.begin(4, 4, 1, at).context();
  assert.equal(summary.comparedWith, 1);
  assert.equal(summary.changeState, 'new');
  assert.equal(summary.changes.at(-1).next, expected.parent.requirement.currentPlan);
});

test('An unverified plan cannot issue a task Context receipt or reach the native receiver', async t => {
  for (const coverage of ['unknown', 'partial']) {
    const a = await exerciseAgent(t);
    const plan = await a.handle({ mode: 'prepare', target: task, operation: 'focus', revision: 1, generation: 1, version: 1 });
    await a.handle({ mode: 'confirm', ticket: plan.ticket });
    const next = structuredClone(buildBuiltinNextGenRevision(2));
    const r = next.requirements.find(r => r.id === task.requirementId);
    r.scheduleCoverage = coverage;
    r.currentPlan = '2026-12-31';
    assert.equal((await a.runtime.ingest(next)).status, 'ok');
    const message = { id: 'context', source: { kind: 'user' }, content: [{ type: 'text', text: 'read business context' }] };
    a.queue(message);
    a.start(message);
    const accepted = await a.tool.execute({}, a.exec);
    assert.equal(accepted, true); // The caller is valid. Issuance still requires a reliable plan.
    const receipt = a.tool.finalizeContent(a.exec, { value: accepted, isError: false })[0].text;
    assert.equal(receipt, '当前没有可交付的业务信息。');
    a.result(receipt);
    assert.equal(a.receive(receipt, () => assert.fail('unexpected task disclosure')), undefined);
    assert.equal(a.session.page().links.find(l => l.primary).activities[0].readVersion, undefined);
  }
});

test('A Context renderer cannot return a projection after authority changes during acceptance', async t => {
  const a = await exerciseAgent(t);
  const contextMessage = { id: 'message-context-revoke', source: { kind: 'user' },
    content: [{ type: 'text', text: '读取上下文' }] };
  const plan = await a.handle({ mode: 'prepare', target: task, operation: 'focus', revision: 1, generation: 1, version: 1 });
  assert.equal((await a.handle({ mode: 'confirm', ticket: plan.ticket })).receipt.replayed, false);
  a.queue(contextMessage);
  a.start(contextMessage);
  const accepted = await a.tool.execute({}, a.exec);
  assert.equal(accepted, true);
  const receipt = a.tool.finalizeContent(a.exec, { value: accepted, isError: false })[0].text;
  a.result(receipt);
  assert.equal(a.receive(receipt, () => { a.runtime.revoke('A'); return true; }), undefined);
});

test('An unrecognized host Turn end reason stays an observed unknown outcome', async t => {
  const a = await exerciseAgent(t);
  a.queue();
  a.start();
  a.event('turn/end', { turn: 1, reason: { kind: 'max-tokens' } });
  const activity = a.session.page(req).links[0].activities[0];
  assert.equal(activity.state, 'unknown');
  assert.equal(activity.observation, 'observed');
  assert.equal(activity.endReason, 'unknown');
});

test('Cleanup always has the same shape, is scoped to this session, and cannot remove a restored target', async t => {
  const a = await exerciseAgent(t);
  const prepare = { mode: 'prepare', operation: 'discard', generation: 1 };
  const confirm = ticket => a.handle({ mode: 'confirm', ticket });
  const empty = await a.handle({ ...prepare, revision: 1, version: 1 });
  assert.deepEqual(Object.keys(empty).sort(), ['operation', 'ticket']);
  assert.deepEqual((await confirm(empty.ticket)).receipt, { revision: 2, replayed: false });
  await a.runtime.ingest(withSpare(2, 'private title'));
  const link = { ...cmd(2, spare, 'focus'), version: 2 };
  assert.ok(a.session.mutate(link));
  const peer = a.runtime.openSession({ ...host, sessionId: 'peer' });
  assert.ok(peer.mutate({ ...link, revision: 0 }));
  const work = a.session.begin(1, 1, 3, at);
  const before = await a.handle({ ...prepare, operation: 'detach', revision: 3, version: 2, target: spare });
  await a.runtime.ingest(withSpare(3));
  assert.equal(work.context(), undefined);
  assert.equal(await confirm(before.ticket), undefined);
  assert.equal(await a.handle({ ...prepare, revision: 3, version: 3, target: spare }), undefined);
  const stale = await a.handle({ ...prepare, revision: 3, version: 3 });
  assert.deepEqual(Object.keys(stale).sort(), Object.keys(empty).sort());
  await a.runtime.ingest(withSpare(4, 'visible again'));
  assert.equal(await confirm(stale.ticket), undefined);
  assert.equal(work.read(4), false);
  assert.equal(a.session.page(spare).related.length, 2);
  await a.runtime.ingest(withSpare(5));
  const eligible = await a.handle({ ...prepare, revision: 3, version: 5 });
  assert.deepEqual((await confirm(eligible.ticket)).receipt, { revision: 4, replayed: false });
  assert.deepEqual((await confirm(eligible.ticket)).receipt, { revision: 4, replayed: true });
  await a.runtime.ingest(withSpare(6, 'returned again'));
  assert.deepEqual(a.session.page(spare).links.map(l => [l.id, l.primary]), [[req.id, false]]);
  assert.deepEqual(a.session.page(spare).related.map(s => s.sessionId), ['peer']);
  assert.equal(peer.page().links[0].primary, true);
  assert.equal(a.session.begin(2, 2, 4, at), undefined);
  const revoked = await a.handle({ ...prepare, revision: 4, version: 6 });
  a.runtime.revoke('A');
  assert.equal(await confirm(revoked.ticket), undefined);
});

test('16 unavailable tasks can be released without names, counts or inferred promotion', async t => {
  const { session, runtime, restart } = await environment(t);
  const pack = revision => {
    const next = withSpare(revision, 'confidential');
    const p = next.requirements.find(r => r.id === req.id).phases[0];
    const row = p.tasks.pop();
    for (let i = 0; i < 16; ++i) p.tasks.push({ ...row, id: spare.id + '-' + i });
    return next;
  };
  await runtime.ingest(pack(2));
  for (let i = 0; i < 16; i++)
    assert.ok(session.mutate({ ...cmd(i, { ...spare, id: spare.id + '-' + i }, i ? 'attach' : 'focus'), version: 2 }));
  assert.equal(session.mutate({ ...cmd(16, req, 'focus'), version: 2 }), undefined);
  await runtime.ingest(withSpare(3));
  assert.deepEqual(session.page(), { revision: 16, version: 3, generation: 1, links: [], related: [] });
  assert.deepEqual(session.discard({ requestId: 'release', revision: 16, version: 3 }), { revision: 17, replayed: false });
  assert.ok(session.mutate({ ...cmd(17, req, 'focus'), version: 3 }));
  const resumed = restart();
  assert.equal((await resumed.ingest(pack(4))).status, 'ok');
  assert.deepEqual(resumed.openSession(host).page().links.map(l => [l.id, l.primary]), [[req.id, true]]);
});

function requirement(n) {
  const id = 'R-' + (101 + n);
  return { kind: 'requirement', id, requirementId: id };
}
const choice = (target, revision, action = 'attach', version = 2) =>
  ({ ...cmd(revision, target, action), version });
const dropCapacity = `${dropPhaseWindows}
    DELETE FROM worknerve_schema_migration WHERE scope='nextgen' AND version=12;
    DROP TABLE nextgen_native_delivery;
    DELETE FROM worknerve_schema_migration WHERE scope='nextgen' AND version=10;
    ALTER TABLE nextgen_native_turn DROP COLUMN end_reason;
    ALTER TABLE nextgen_native_turn DROP COLUMN observation;
    DELETE FROM worknerve_schema_migration WHERE scope='nextgen' AND version=11;
    ALTER TABLE nextgen_session_scope DROP COLUMN capacity_version;
    ALTER TABLE nextgen_session_scope DROP COLUMN reserved;
    DELETE FROM worknerve_schema_migration WHERE scope='nextgen' AND version=9;`;

test('All 17 hidden populations have the same admission, release and refill trace after restart', async t => {
  const env = await environment(t, r => {
    const p = r.phases[0];
    for (let i = 0; i < 16; ++i) p.tasks.push({ ...spare, id: spare.id + '-' + i,
      title: 'Unavailable ' + i, phaseId: p.id, state: 'active', ownerIds: [],
      dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: [] });
  });
  const addresses = Array.from({ length: 17 }, (_, i) => ({ ...host, workspaceId: 'space-' + i, sessionId: 's-' + i }));
  for (const [hidden, address] of addresses.entries()) {
    const s = env.runtime.openSession(address);
    for (let i = 0; i < 16 - hidden; i++)
      assert.ok(s.discard({ version: 1, revision: i, requestId: 'empty-' + i }));
    for (let i = 0; i < hidden; i++)
      assert.ok(s.mutate(choice({ ...spare, id: spare.id + '-' + i }, 16 - hidden + i, 'attach', 1)));
  }
  assert.equal((await env.runtime.ingest(withSpare(2))).status, 'ok');
  const restored = env.restart();
  let baseline;
  for (const address of addresses) {
    const s = restored.openSession(address);
    const page = s.page(req);
    baseline ??= page;
    assert.deepEqual(page, baseline);
    assert.equal(page.additionLimit, 'release');
    assert.deepEqual(page.links, []);
    // Probe each candidate with the live revision just as a caller can.
    let revision = 16;
    for (let i = 0; i < 16; i++)
      if (s.mutate(choice(requirement(i), revision, i % 2 ? 'attach' : 'focus'))) revision++;
    assert.equal(revision, 16);
    const release = { version: 2, revision, requestId: 'release' };
    assert.deepEqual(s.discard(release), { revision: 17, replayed: false });
    assert.equal(s.page(req).additionLimit, undefined);
    for (let i = 0; i < 16; i++) {
      const add = choice(requirement(i), 17 + i, i ? 'attach' : 'focus');
      assert.deepEqual(s.mutate(add), { revision: 18 + i, replayed: false });
      assert.deepEqual(s.mutate(add), { revision: 18 + i, replayed: true });
    }
    assert.deepEqual(s.discard(release), { revision: 17, replayed: true });
    assert.equal(s.page(requirement(16)).additionLimit, 'full');
    assert.equal(s.mutate(choice(requirement(16), 33)), undefined);
  }
  const after = env.restart().openSession(addresses[16]);
  assert.equal(after.page().links.length, 16);
  assert.equal(after.page(requirement(16)).additionLimit, 'full');
});

test('Equal visible choices support replacement and keep a temporary primary, including v8 upgrade', async t => {
  const env = await environment(t, r => {
    const p = r.phases[0];
    p.tasks.push({ ...spare, title: 'temporary', phaseId: p.id, state: 'active', ownerIds: [],
      dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: [] });
  });
  const addresses = [host, { ...host, workspaceId: 'peer' }];
  for (const [i, address] of addresses.entries()) {
    const s = env.runtime.openSession(address);
    if (i) assert.ok(s.discard({ version: 1, revision: 0, requestId: 'no-op' }));
    else assert.ok(s.mutate(choice(spare, 0, 'focus', 1)));
    for (let n = 0; n < 15; n++) assert.ok(s.mutate(choice(requirement(n), 1 + n, 'attach', 1)));
  }
  await env.runtime.ingest(withSpare(2));
  env.runtime.close();
  const db = new DatabaseSync(env.databasePath);
  try { db.exec(dropCapacity); } finally { db.close(); }
  const restored = env.restart();
  for (const address of addresses) {
    const s = restored.openSession(address);
    assert.equal(s.page(requirement(15)).additionLimit, 'release');
    assert.equal(s.mutate(choice(requirement(15), 16)), undefined);
    const drop = choice(requirement(0), 16, 'detach');
    assert.ok(s.mutate(drop));
    assert.ok(s.mutate(drop).replayed);
    assert.equal(s.page(requirement(15)).additionLimit, undefined);
    assert.ok(s.mutate(choice(requirement(15), 17)));
    assert.equal(s.page(requirement(16)).additionLimit, 'release');
    assert.equal(s.mutate(choice(requirement(16), 18)), undefined);
  }
  const rebooted = env.restart();
  assert.equal((await rebooted.ingest(withSpare(3, 'same identity'))).status, 'ok');
  assert.equal(rebooted.openSession(host).page().links.find(l => l.primary).id, spare.id);
  assert.equal(rebooted.openSession(addresses[1]).page().links.length, 15);
});

test('Changing the visible primary consumes no reservations and replacing one at the cap survives restart', async t => {
  const env = await environment(t);
  const s = env.session;
  assert.ok(s.mutate(cmd(0, req, 'focus')));
  for (let i = 1; i <= 20; i++) assert.ok(s.mutate(cmd(i, req, i % 2 ? 'clear' : 'focus')));
  for (let i = 1; i < 16; i++) assert.ok(s.mutate(cmd(20 + i, requirement(i), 'attach')));
  assert.equal(s.page(requirement(16)).additionLimit, 'full');
  assert.equal(s.page(requirement(1)).additionLimit, undefined);
  assert.ok(s.mutate(cmd(36, requirement(1), 'focus')));
  assert.ok(s.mutate(cmd(37, req, 'detach')));
  const next = env.restart().openSession(host);
  assert.equal(next.page(requirement(16)).additionLimit, undefined);
  assert.ok(next.mutate(cmd(38, requirement(16), 'focus')));
  assert.equal(next.page().links.find(l => l.primary).id, requirement(16).id);
  assert.equal(next.page(req).additionLimit, 'full');
});

// Restore the v7 layout with its original command, snapshot and Turn bytes.
// The old owner could also record a new, unread Turn during a gap.
function v7Layout(databasePath, gap) {
  const db = new DatabaseSync(databasePath);
  try {
    db.exec(`DROP TABLE nextgen_task_read;
      DROP TABLE nextgen_task_assignment;
      DROP TABLE nextgen_task_identity;
      ALTER TABLE nextgen_task DROP COLUMN assignment;
      ALTER TABLE nextgen_task DROP COLUMN reference_json;
      DROP INDEX nextgen_active_link;
      ALTER TABLE nextgen_session_edge DROP COLUMN path;
      ALTER TABLE nextgen_session_edge DROP COLUMN visible_since;
      CREATE UNIQUE INDEX nextgen_active_link ON nextgen_session_edge(scope,target) WHERE removed IS NULL;
      ALTER TABLE nextgen_native_turn DROP COLUMN verifiable;
      ${dropCapacity}
      DELETE FROM worknerve_schema_migration WHERE scope='nextgen' AND version=8;`);
    if (gap) db.exec(`INSERT INTO nextgen_native_turn(scope,start,turn,edge,revision,owner,state,observed_at)
      SELECT scope,3,3,edge,revision,owner,state,observed_at FROM nextgen_native_turn WHERE start=1`);
  } finally { db.close(); }
}

test('v7 migration distinguishes continuous evidence, an ambiguous old start, and a changed-then-restored path', async t => {
  for (const mode of ['renamed', 'gap', 'moved', 'absent']) {
    const env = await environment(t);
    const { runtime, session, databasePath } = env;
    await runtime.ingest(withSpare(2, 'initial'));
    assert.ok(session.mutate({ ...cmd(0, spare, 'focus'), version: 2 }));
    const turn = session.begin(1, 1, 1, at);
    assert.equal(turn.read(2), true);
    assert.ok(turn.end('completed'));
    const unread = session.begin(2, 2, 1, at);
    assert.ok(unread.end('completed'));
    await runtime.ingest(withSpare(3, ['gap', 'absent'].includes(mode) ? undefined : 'changed', mode === 'moved' ? 1 : 0));
    if (mode !== 'absent') await runtime.ingest(withSpare(4, 'reappeared'));
    runtime.close();
    v7Layout(databasePath, mode === 'gap');
    const upgraded = env.restart();
    const next = upgraded.openSession(host);
    if (mode === 'absent') {
      assert.equal(next.begin(4, 4, 1, at), undefined);
      await upgraded.ingest(withSpare(4, 'reappeared'));
    }
    const page = next.page(spare);
    if (mode === 'moved') {
      assert.deepEqual(page.links, []);
      assert.deepEqual(page.related, []);
      assert.equal(next.begin(4, 4, 1, at), undefined);
      assert.ok(next.mutate({ ...cmd(1, spare, 'focus'), version: 4 }));
      assert.deepEqual(next.page(spare).related[0].activities, []);
    } else {
      assert.equal(page.links[0].primary, true);
      assert.deepEqual(page.related[0].activities.map(a => a.start), mode === 'renamed' ? [2, 1] : [1]);
      assert.equal(next.begin(4, 4, 1, at).context().target.title, 'reappeared');
    }
    const db = new DatabaseSync(databasePath, { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT count(*) n FROM nextgen_native_turn WHERE start<4').get().n, mode === 'gap' ? 3 : 2);
    } finally { db.close(); }
  }
});

test('A queued input cannot move to a newer choice and a replaced entry is not a proven execution', async t => {
  for (const mode of ['queued', 'replaced', 'steered', 'unobserved', 'injected', 'duplicate']) {
    const a = await exerciseAgent(t);
    if (mode !== 'unobserved') a.queue();
    if (mode === 'queued') a.session.mutate(cmd(1, task, 'focus'));
    const extra = mode === 'injected' ? { id: 'extra', source: { kind: 'agent-instructions', baseline: true } } :
      mode === 'duplicate' ? { id: 'message-1', source: { kind: 'user' } } : undefined;
    a.start(mode === 'replaced' ? { id: 'another', source: { kind: 'user' } } : undefined, extra);
    if (mode === 'steered') a.event('agent/inbox/spliced', { target: 'next-step', inserted: [{ id: 'new' }] });
    assert.equal(await a.tool.execute({}, a.exec), false);
    assert.equal(a.receive('forged'), undefined);
    assert.ok(!a.session.page().links.some(link => link.activities.some(item => item.readVersion)));
  }
});

test('The irreversibility boundary is the verified next step, with one-use receipts and fresh authority', async t => {
  for (const mode of ['revoke', 'route', 'detach', 'tamper', 'stale', 'ok']) {
    const a = await exerciseAgent(t);
    a.queue();
    a.start();
    assert.equal(await a.tool.execute({ subject: 'A' }, a.exec), false);
    assert.equal(await a.tool.execute({}, { ...a.exec, parent: {} }), false);
    assert.equal(await a.tool.execute({}, { ...a.exec, agent: { ...a.exec.agent } }), false);
    const value = await a.tool.execute({}, a.exec);
    assert.equal(value, true);
    const receipt = a.tool.finalizeContent(a.exec, { value })[0].text;
    assert.ok(!receipt.includes('R-101') && !receipt.includes('2026-12'));
    assert.equal(a.receive(receipt), undefined);
    a.result(mode === 'tamper' ? 'tampered' : receipt);
    if (mode === 'route') a.drop();
    if (mode === 'detach') a.session.mutate(cmd(1, req, 'detach'));
    if (mode === 'revoke') a.runtime.revoke('A');
    if (mode === 'stale') await a.runtime.ingest(buildBuiltinNextGenRevision(2));
    assert.equal(a.receive('forged'), undefined);
    assert.equal(a.receive(receipt)?.target.id, mode === 'ok' ? req.id : undefined);
    assert.equal(a.receive(receipt), undefined);
  }
});

test('Accepted receipts outlive the activity window, not the selected edge or visibility interval', async t => {
  const { session, runtime, restart } = await environment(t);
  const another = { ...host, sessionId: 'other' };
  session.mutate(cmd(0, req, 'focus'));
  const first = session.begin(1, 1, 1, at);
  assert.ok(first.read(1));
  first.end('completed');
  for (let n = 2; n < 9; n++) {
    const attempt = session.begin(n, n, 1, at);
    assert.ok(attempt.prepare());
    attempt.end('failed');
  }
  assert.ok(session.page(req).links[0].activities.every(a => !a.readVersion));
  assert.equal((await runtime.ingest(withSpare(2, 'first'))).status, 'ok');
  const resumed = restart(), original = resumed.openSession(host), second = resumed.openSession(another);
  const later = original.begin(9, 9, 1, at);
  assert.equal(later.context().changeState, 'none');
  assert.equal(later.context().comparedWith, 1);
  assert.ok(later.read(2));
  assert.ok(original.mutate({ ...cmd(1, req, 'detach'), version: 2 }));
  assert.ok(original.mutate({ ...cmd(2, req, 'focus'), version: 2 }));
  assert.equal(original.begin(10, 10, 3, at).context().changeState, 'initial');
  assert.ok(second.mutate({ ...cmd(0, spare, 'focus'), version: 2 }));
  assert.ok(second.begin(1, 1, 1, at).read(2));
  for (const input of [withSpare(3), withSpare(4, 'again')]) assert.equal((await resumed.ingest(input)).status, 'ok');
  const returned = second.begin(2, 2, 1, at).context();
  assert.equal(returned.target.title, 'again');
  assert.equal(returned.changeState, 'initial');
  assert.equal(returned.comparedWith, undefined);
});

test('A receipt is single use and cannot jump a competing delivery or a failed transaction', async t => {
  const { session, databasePath } = await environment(t);
  session.mutate(cmd(0, req, 'focus'));
  const first = session.begin(1, 1, 1, at).prepare();
  const second = session.begin(2, 2, 1, at).prepare();
  assert.ok(first.commit());
  assert.equal(second.commit(), false);
  assert.equal(first.commit(), false);
  const late = session.begin(3, 3, 1, at).prepare();
  assert.ok(session.begin(4, 4, 1, at).read(1));
  assert.equal(late.commit(), false);
  const db = new DatabaseSync(databasePath);
  try {
    db.exec("CREATE TRIGGER stop_receipt BEFORE INSERT ON nextgen_native_delivery BEGIN SELECT RAISE(ABORT,'not delivered'); END");
    const next = session.begin(5, 5, 1, at).prepare();
    assert.throws(() => next.commit(), /not delivered/);
    assert.equal(db.prepare('SELECT read_version FROM nextgen_native_turn WHERE start=5').get().read_version, null);
    assert.equal(db.prepare('SELECT count(*) n FROM nextgen_native_delivery').get().n, 2);
    db.exec('DROP TRIGGER stop_receipt');
    assert.ok(next.commit());
    assert.equal(db.prepare('SELECT count(*) n FROM nextgen_native_delivery').get().n, 3);
  } finally { db.close(); }
});

test('Missing coverage, baseline correction and a gap beyond the comparison limit never claim no changes', async t => {
  for (const kind of ['partial', 'correction', 'limit']) {
    const { session, runtime } = await environment(t, r => { r.changes = []; r.currentPlan = r.originalPlan; });
    session.mutate(cmd(0, req, 'focus'));
    assert.ok(session.begin(1, 1, 1, at).read(1));
    const last = kind === 'limit' ? 18 : 3;
    for (let version = 2; version <= last; version++) {
      const input = withSpare(version);
      const r = input.requirements.find(r => r.id === req.id);
      r.changes = [];
      if (kind === 'correction') r.originalPlan = '2026-12-24';
      r.currentPlan = r.originalPlan;
      if (kind === 'partial' && version === 2) r.scheduleCoverage = 'partial';
      assert.equal((await runtime.ingest(input)).status, 'ok');
    }
    const next = session.begin(2, 2, 1, at);
    assert.equal(next.context().changeState, 'unknown', kind);
    assert.equal(next.context().currentPlan, kind === 'correction' ? '2026-12-24' : '2026-12-18');
    assert.ok(next.read(last));
    assert.equal(session.begin(3, 3, 1, at).context().changeState, 'none');
  }
});

test('Long evidence is omitted by encoded size without losing current facts or verification', async t => {
  const { session, runtime } = await environment(t, r => { r.changes = []; r.currentPlan = r.originalPlan; });
  session.mutate(cmd(0, req, 'focus'));
  assert.ok(session.begin(1, 1, 1, at).read(1));
  const next = withSpare(2);
  for (const c of next.requirements.find(r => r.id === req.id).changes) c.basis.label = '证'.repeat(96);
  assert.equal((await runtime.ingest(next)).status, 'ok');
  const facts = session.begin(2, 2, 1, at).context();
  assert.equal(facts.changeState, 'new');
  assert.equal(facts.currentPlan, '2026-12-26');
  assert.ok(facts.verification && facts.omittedChanges > 0);
  assert.equal(facts.changes.length + facts.omittedChanges, 4);
  assert.equal(facts.changes.at(-1).next, facts.currentPlan);
  assert.ok(Buffer.byteLength(JSON.stringify(facts)) <= 2048);
});

test('A refused renderer and authority loss during acceptance cannot advance the installed tool', async t => {
  for (const reason of ['format', 'route', 'detach']) {
    const a = await exerciseAgent(t);
    a.queue(); a.start();
    const value = await a.tool.execute({}, a.exec);
    const key = a.tool.finalizeContent(a.exec, { value })[0].text;
    a.result(key);
    let called = false;
    const result = a.receive(key, facts => {
      called = true;
      assert.equal(facts.target.id, req.id);
      if (reason === 'route') a.drop();
      if (reason === 'detach') a.session.mutate(cmd(1, req, 'detach'));
      return reason !== 'format';
    });
    assert.ok(called);
    assert.equal(result, undefined);
    assert.equal(a.receive(key), undefined);
    assert.ok(!a.session.page().links.some(l => l.activities.some(turn => turn.readVersion)));
  }
});
