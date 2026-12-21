import { beforePhaseWindows, dropPhaseWindows } from './fixtures/legacy-phase-windows.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { trialReadings } from '../../scripts/trial-r101-source.mjs';
import { scheduleFeed } from '../../packages/dsh-plugin/src/backend/nextgen-schedule.ts';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  buildBuiltinNextGenRevision, buildR101SourceBaseline, createNextGenWorkspaceRuntime,
  createBuiltinSyntheticRequirementsSource, createHttpSyntheticRequirementsSource, readRequirementReadUnit
} from '@worknerve/dsh-plugin/backend';

function incoming(revision = 7, options = {}) {
  const date = revision === 7 ? '2026-12-20' : '2026-12-22';
  const occurredAt = revision === 7 ? '2026-12-15T02:30:00Z' : '2026-12-15T06:45:00Z';
  return readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({ revision, date, occurredAt, ...options }));
}
async function setup(t, source = buildR101SourceBaseline()) {
  const dir = mkdtempSync(join(tmpdir(), 'nextgen-source-'));
  const options = { databasePath: join(dir, 'trial.sqlite'), r101Stream: 'case' };
  let runtime = createNextGenWorkspaceRuntime(options);
  t.after(() => {
    runtime.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  assert.equal((await runtime.ingest(source)).status, 'ok');
  return {
    get runtime() { return runtime; }, options,
    restart() { runtime.close(); runtime = createNextGenWorkspaceRuntime(options); },
    read(version) { return runtime.query('A', { kind: 'workspace', version }).snapshot; },
    receive: next => runtime.receiveR101(() => next)
  };
}

test('delivery changes preserve separately supplied stage time across SQL reads and restarts', async t => {
  const env = await setup(t);
  const original = env.read().requirements[0].phases;
  assert.equal(original[1].plannedWindow.start, '2026-12-11');
  for (const version of [7, 8]) {
    assert.equal(await env.receive(incoming(version)), 'ok');
    env.restart();
    const scoped = env.runtime.query('A', { kind: 'requirement', requirementId: 'R-101' });
    assert.deepEqual(scoped.requirement.phases, original);
    assert.deepEqual(env.read().requirements[0].phases, original);
  }
});

test('two-page schedule updates the portfolio, both SQL reads, source evidence, receipts and replay across restart', async t => {
  const env = await setup(t, beforePhaseWindows(buildR101SourceBaseline()));
  const view = env.runtime.openView('A');
  const events = [];
  view.observe({ kind: 'workspace' }, { onEvent: e => events.push(e.type) });
  const initial = env.read();
  assert.equal(initial.requirements.length, 22);
  const row = initial.requirements[0];
  assert.equal(row.currentPlan, '2026-12-18');
  assert.deepEqual(row.changes, []);
  assert.equal(initial.events.some(e => e.requirementId === row.id && e.type === 'rescheduled'), false);
  for (const stamp of JSON.stringify(initial).match(/2026-\d\d-\d\dT[^"]+Z/g) ?? [])
    assert.ok(Date.parse(stamp) <= Date.parse(initial.observedAt), stamp);
  assert.equal(await env.runtime.receiveR101(after => { assert.equal(after, 6); return incoming(); }), 'ok');
  const first = env.read();
  assert.equal(first.requirements[0].currentPlan, '2026-12-20');
  assert.deepEqual(first.unread.map(n => n.id), ['R-101/change/0']);
  assert.equal(view.markSeen(first.unread[0].receipt), true);
  assert.equal(await env.receive(incoming()), 'replayed');
  assert.equal(await env.receive({ status: 'unchanged' }), 'replayed');
  assert.equal(await env.receive(incoming(8)), 'ok');
  assert.deepEqual(events, ['snapshot', 'invalidate', 'snapshot', 'seen', 'invalidate', 'snapshot']);
  const last = env.read();
  assert.equal(last.version, 3);
  assert.equal(last.requirements[0].currentPlan, '2026-12-22');
  assert.deepEqual(last.requirements[0].nextNode, row.nextNode);
  assert.deepEqual(last.requirements[0].changes.map(c => c.basis.version), [7, 8]);
  assert.deepEqual(last.requirements.slice(1), initial.requirements.slice(1));
  for (const key of ['people', 'events', 'systems', 'documents', 'edges', 'evidence', 'agentActivities'])
    assert.deepEqual(last[key], initial[key]);
  assert.deepEqual(last.unread.map(n => n.id), ['R-101/change/1']);
  // An existing v4 database has no native audit reference to infer. Simulate
  // that upgrade without modifying its snapshots, receipt or legacy cursor.
  env.runtime.close();
  const old = new DatabaseSync(env.options.databasePath);
  try {
    old.exec(`${dropPhaseWindows}
      DROP TABLE nextgen_task_read;
      DROP TABLE nextgen_task_assignment;
      DROP TABLE nextgen_task_identity;
      ALTER TABLE nextgen_task DROP COLUMN assignment;
      ALTER TABLE nextgen_task DROP COLUMN reference_json;
      DROP TABLE nextgen_native_delivery;
      DROP TABLE nextgen_native_turn;
      DROP TABLE nextgen_session_command;
      DROP TABLE nextgen_session_edge;
      DROP TABLE nextgen_session_scope;
      DROP TABLE nextgen_schedule_origin;
      DROP TABLE nextgen_test_source;
      ALTER TABLE nextgen_event DROP COLUMN phase_id;
      ALTER TABLE nextgen_event DROP COLUMN target_id;
      ALTER TABLE nextgen_event DROP COLUMN attempt_id;
      DELETE FROM worknerve_schema_migration WHERE scope='nextgen' AND version>=5`);
  } finally { old.close(); }
  env.restart();
  const upgraded = new DatabaseSync(env.options.databasePath, { readOnly: true });
  try {
    assert.equal(upgraded.prepare('SELECT COUNT(*) AS n FROM nextgen_schedule_origin').get().n, 0);
  } finally { upgraded.close(); }
  assert.equal(await env.runtime.receiveR101(after => { assert.equal(after, 8); return incoming(8); }), 'replayed');
  assert.equal(await env.receive(incoming(7)), 'stale');
  assert.deepEqual(env.read(), last);
  assert.equal(env.read(2).requirements[0].currentPlan, '2026-12-20');
  assert.equal('unread' in env.read(2), false);
  assert.deepEqual(env.runtime.query('A', { kind: 'requirement', requirementId: 'R-101' }).requirement, last.requirements[0]);
  assert.equal((await env.runtime.ingest(buildBuiltinNextGenRevision(4))).status, 'conflict');
  for (const r101Stream of [undefined, 'different']) {
    assert.throws(() => createNextGenWorkspaceRuntime({ ...env.options, r101Stream }), /stream does not match/);
  }
});

test('second-page mismatch, gap, malformed basis and conflicting repeat never advance or replace a portfolio', async t => {
  const env = await setup(t);
  const before = env.read();
  for (const patch of [
    { revision: 8 }, { requirementId: 'R-102' }, { items: [] }, { coverage: 'partial' },
    { occurrence: { occurredAt: '2026-02-30T12:00:00Z' } },
    { occurrence: { basis: { id: 'other', label: 'other' } } }
  ]) {
    const reading = structuredClone(await incoming());
    Object.assign(reading.pages[1], patch);
    assert.ok(['incomplete', 'invalid'].includes(await env.receive(reading)));
  }
  assert.equal(await env.receive(incoming(8)), 'gap');
  assert.equal(await env.receive(incoming(7, { basis: { id: 'a', label: 'b' } })), 'invalid');
  assert.equal(await env.receive(incoming(7, { basis: { id: 'a', label: 'b', observedAt: '2026-12-15T01:33:00Z' } })), 'invalid');
  assert.equal(await env.receive(incoming(7, { date: '2026-12-18' })), 'invalid');
  assert.equal(await env.receive({ status: 'unavailable' }), 'unavailable');
  assert.deepEqual(env.read(), before);
  const noTime = { occurredAt: undefined, basis: { id: 'ref', label: '来源未给出发生时刻', observedAt: '2026-12-15T02:31:00Z' } };
  assert.equal(await env.receive(incoming(7, noTime)), 'ok');
  assert.equal(await env.receive(incoming()), 'conflict');
  const last = env.read();
  assert.equal('occurredAt' in last.requirements[0].changes[0], false);
  assert.equal(last.unread.length, 0);
  assert.equal(last.version, 2);
});

test('abort inside the SQL transaction rolls back schedule, receipts, current rows and cursor together', async t => {
  const env = await setup(t);
  const db = new DatabaseSync(env.options.databasePath);
  try {
    db.exec("CREATE TRIGGER fail_cursor BEFORE UPDATE OF value ON nextgen_meta WHEN OLD.key='r101Source' BEGIN SELECT RAISE(ABORT, 'rollback'); END");
    assert.equal(await env.receive(incoming()), 'unavailable');
    assert.equal(db.prepare('SELECT count(*) n FROM nextgen_snapshot_version').get().n, 1);
    assert.equal(db.prepare('SELECT count(*) n FROM nextgen_receipt').get().n, 1);
    assert.equal(db.prepare('SELECT count(*) n FROM nextgen_unread').get().n, 0);
    assert.equal(env.read().requirements[0].currentPlan, '2026-12-18');
    db.exec('DROP TRIGGER fail_cursor');
  } finally { db.close(); }
  env.restart();
  assert.equal(await env.receive(incoming()), 'ok');
  assert.equal(env.read().version, 2);
});

test('a pending read cannot cross revocation, a racing writer or shutdown', async t => {
  const env = await setup(t);
  const unit = await incoming();
  const old = env.runtime.openView('A');
  const delayed = Promise.withResolvers();
  const pending = env.receive(delayed.promise);
  env.runtime.revoke('A');
  let calls = 0;
  assert.equal(await env.runtime.receiveR101(() => { calls++; return unit; }), 'revoked');
  assert.equal(calls, 0);
  env.runtime.grant('A');
  delayed.resolve(unit);
  assert.equal(await pending, 'revoked');
  assert.equal(old.query({ kind: 'workspace' }).status, 'unavailable');
  assert.equal(env.read().version, 1);
  const results = await Promise.all([env.receive(unit), env.receive(unit)]);
  assert.deepEqual(results.sort(), ['ok', 'stale']);
  assert.equal(env.read().unread.length, 1);
  const closing = env.receive(incoming(8));
  env.restart();
  assert.equal(await closing, 'revoked');
  assert.equal(env.read().version, 2);
});

test('poll uses one granted two-page request, retries failed reads and cancels pending pages on revoke', { timeout: 12500 }, async t => {
  const env = await setup(t);
  const pages = (await incoming()).pages;
  let reads = 0, mode = 'split';
  const waiting = Promise.withResolvers(), ended = Promise.withResolvers();
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const page = Number(url.searchParams.get('page'));
    reads++;
    res.setHeader('Content-Type', 'application/json');
    if (url.searchParams.get('after') === '7') {
      res.once('close', () => ended.resolve());
      waiting.resolve();
      return;
    }
    const value = mode === 'split' && page === 2 ? { ...pages[1], revision: 8 } : pages[page - 1];
    res.end(JSON.stringify(value));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/requirements/case';
  const feed = scheduleFeed(url, false);
  t.after(() => { feed.stop(); server.close(); server.closeAllConnections(); });
  const statuses = [], versions = [];
  feed.subscribe(status => {
    statuses.push(status);
    versions.push(env.read().version);
    if (status === 'invalid') mode = 'complete';
  });
  feed.start(env.runtime);
  feed.start(env.runtime);
  await waiting.promise;
  assert.deepEqual(statuses, ['connecting', 'invalid', 'current']);
  assert.deepEqual(versions, [1, 1, 2]);
  assert.equal(reads, 5);
  assert.equal(env.read().version, 2);
  env.runtime.revoke('A');
  feed.stop();
  await ended.promise;
  assert.equal(env.runtime.meta().version, 2);
  assert.equal(env.read(), undefined);
});

test('only an explicit loopback path is allowed, no redirect, truncated second page or oversized body advances', async t => {
  for (const invalid of ['https://example.invalid:443/requirements/case','http://user@127.0.0.1:8181/requirements/case',
    'http://localhost:8181/requirements/case', 'http://127.0.0.1:8123/requirements/case?token=t',
    'http://127.0.0.1:8181/requirements/../elsewhere', 'http://127.0.0.1:65536/requirements/case']) {
    assert.throws(() => scheduleFeed(invalid, false), /Invalid local/);
  }
  const pages = (await incoming()).pages;
  const env = await setup(t);
  let mode = 'redirect', redirected = false;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/unexpected') { redirected = true; return res.writeHead(500).end(); }
    if (mode === 'redirect') return res.writeHead(302, { Location: '/unexpected' }).end();
    if (mode === 'empty') return res.writeHead(204).end();
    if (mode === 'big') return res.end(' '.repeat(66000));
    if (url.searchParams.get('page') === '1') return res.end(JSON.stringify(pages[0]));
    if (mode === 'missing') return res.writeHead(204).end();
    res.end('{"page":');
  });
  server.listen(0, '127.0.0.1');
  t.after(() => { server.close(); server.closeAllConnections(); });
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/requirements/case';
  for (const [kind, expected] of [['redirect', 'unavailable'], ['empty', 'replayed'], ['big', 'invalid'],
    ['missing', 'unavailable'], ['truncated', 'invalid']]) {
    mode = kind;
    const result = await env.runtime.receiveR101(after => readRequirementReadUnit(
      createHttpSyntheticRequirementsSource(url, { after, signal: AbortSignal.timeout(2000) })));
    assert.equal(result, expected);
    assert.equal(env.read().version, 1);
  }
  assert.equal(redirected, false);
});

async function afterReschedules(t) {
  const env = await setup(t);
  const [first, second, design, completion] = await Promise.all(trialReadings()
    .map(reader => readRequirementReadUnit(reader, { acceptDelivery: true })));
  assert.equal(await env.receive(first), 'ok');
  assert.equal(await env.receive(second), 'ok');
  return { env, first, second, design, completion };
}

test('a revision remains a separate delivery until its implementation is observed, including after WAL restart', async t => {
  const { env, design, completion } = await afterReschedules(t);
  const row = s => s.requirements.find(r => r.id === 'R-101');
  const original = env.read();
  const edition = 'DOC-101-DESIGN-R3';
  const notices = [], view = env.runtime.openView('A');
  view.observe({ kind: 'workspace' }, { onEvent: e => notices.push(e) });
  assert.equal(await env.receive(design), 'ok');
  const revised = env.read();
  assert.equal(row(revised).phases[1].tasks[0].state, 'active');
  const inputs = snapshot => snapshot.verification.prerequisites.filter(c => c.taskId === 'T-101-3-1')
    .map(c => [c.targetId, c.status]);
  assert.deepEqual(inputs(revised), [['T-101-1-1', 'finished'], ['T-101-2-1', 'open']]);
  assert.deepEqual(revised.documents.find(d => d.id === 'DOC-101-DESIGN'), original.documents.find(d => d.id === 'DOC-101-DESIGN'));
  assert.match(revised.documents.find(d => d.id === edition).text, /快照编号/);
  assert.ok(revised.edges.some(e => e.from === edition && e.to === 'DOC-101-DESIGN' && e.kind === 'supersedes'));
  assert.deepEqual(revised.unread.filter(n => n.arrivedIn === 4).map(n => n.id).sort(),
    [edition, 'REVISION-101-9', 'TRIAL-101-9']);
  const author = view.query({ kind: 'task', taskId: 'T-101-1-1' });
  const work = { kind: 'task', taskId: 'T-101-2-1' };
  assert.equal(author.digest, revised.digest);
  assert.ok(author.edges.some(e => e.from === edition && e.to === 'DOC-101-DESIGN' && e.kind === 'supersedes'));
  assert.ok(!view.query(work).documents.some(d => d.id === edition));
  assert.equal(view.markSeen(revised.unread.find(n => n.id === edition).receipt), true);
  assert.equal(await env.receive(design), 'replayed');
  assert.equal(await env.receive(completion), 'ok');
  assert.equal(await env.receive(completion), 'replayed');
  assert.deepEqual(notices.filter(e => e.type === 'snapshot').map(e => e.snapshot.version), [3, 4, 5]);
  const final = env.read();
  assert.deepEqual(final.requirements.slice(1), original.requirements.slice(1));
  assert.deepEqual(row(final).changes, row(original).changes);
  assert.deepEqual(row(final).nextNode, row(original).nextNode);
  assert.equal(row(final).currentPlan, '2026-12-22');
  assert.deepEqual(row(final).phases[1].tasks.map(t => t.state), ['done', 'blocked']);
  assert.equal(row(final).phases[1].tasks[0].actualDate, '2026-12-15');
  assert.equal(final.verification.releases.find(c => c.phaseId === 'PH-101-4').passed, 0);
  assert.ok(!final.unread.some(n => n.id === edition));
  const scoped = env.runtime.query('A', { kind: 'requirement', requirementId: 'R-101' });
  assert.deepEqual(inputs(scoped), [['T-101-1-1', 'finished'], ['T-101-2-1', 'finished']]);
  assert.deepEqual(inputs(final), inputs(scoped));
  const implementation = view.query(work);
  assert.equal(implementation.task.state, 'done');
  assert.ok(implementation.evidence.some(e => e.id === 'TRIAL-101-10'));
  const read = digest => view.query({ kind: 'task-document', taskId: work.taskId, documentId: edition, digest });
  assert.equal(read(author.digest).reason, 'basis-changed');
  assert.match(read(implementation.digest).document.text, /快照编号/);
  assert.deepEqual(notices.filter(e => e.type === 'snapshot').map(e => inputs(e.snapshot)),
    [inputs(original), inputs(revised), inputs(final)]);
  assert.ok(scoped.edges.some(e => e.from === edition && e.to === 'IMPLEMENTED-101-10' && e.kind === 'about'));
  assert.ok(scoped.edges.some(e => e.from === 'TRIAL-101-10' && e.to === 'IMPLEMENTED-101-10' && e.kind === 'supports'));
  env.restart();
  assert.deepEqual(env.read(), final);
  assert.deepEqual(env.read(3).documents, original.documents);
  assert.deepEqual(env.read(4).requirements, revised.requirements);
  assert.deepEqual(inputs(env.read(4)), inputs(revised));
  assert.equal(await env.receive(completion), 'replayed');
});

test('known gap survives 204, old replay, restart, partial catch-up, revoke and a failed final transaction', async t => {
  const { env, second, design, completion } = await afterReschedules(t);
  const before = env.read(), gap = () => env.runtime.openView('A').hasR101Gap();
  const host = { namespace: 'gap', sessionId: 'context', workspaceId: 'demo', createdAt: 1 };
  const session = env.runtime.openSession(host);
  const target = { kind: 'task', id: 'T-101-1-1', requirementId: 'R-101' };
  const selected = session.mutate({ action: 'focus', target, revision: 0, requestId: 'focus', version: env.runtime.meta().version });
  const begin = n => env.runtime.openSession(host).begin(n, n, selected.revision, before.observedAt);
  const inFlight = begin(1).prepareContext();
  assert.ok(inFlight);
  assert.equal(await env.receive(completion), 'gap');
  assert.equal(inFlight.commit(), false);
  assert.equal(begin(2).businessContext(), undefined);
  assert.deepEqual(env.read(), before);
  assert.equal(gap(), true);
  assert.equal(await env.receive({ status: 'unchanged' }), 'replayed');
  assert.equal(await env.receive(second), 'replayed');
  env.restart();
  assert.equal(gap(), true);
  assert.equal(begin(3).prepareContext(), undefined);
  assert.equal(await env.receive(design), 'ok');
  assert.equal(gap(), true);
  const old = env.runtime.openView('A');
  env.runtime.revoke('A');
  assert.equal(old.hasR101Gap(), false);
  assert.equal(await env.receive(completion), 'revoked');
  env.runtime.grant('A');
  assert.equal(gap(), true);
  const db = new DatabaseSync(env.options.databasePath);
  const revised = env.read();
  try {
    db.exec("CREATE TRIGGER fail_delivery BEFORE UPDATE OF value ON nextgen_meta WHEN OLD.key='r101Source' BEGIN SELECT RAISE(ABORT, 'completion'); END");
    assert.equal(await env.receive(completion), 'unavailable');
    assert.deepEqual(env.read(), revised);
    assert.equal(gap(), true);
    db.exec('DROP TRIGGER fail_delivery');
  } finally { db.close(); }
  env.restart();
  assert.equal(gap(), true);
  assert.equal(await env.receive(completion), 'ok');
  assert.equal(gap(), false);
  assert.equal(env.read().version, 5);
});

test('a two-page gap followed by 204 only returns to current after every revision is committed', { timeout: 16000 }, async t => {
  const { env, second, design, completion } = await afterReschedules(t);
  const ordered = [completion, undefined, second, design, completion];
  const reached = Promise.withResolvers(), requests = [];
  const server = createServer((req, res) => {
    const query = new URL(req.url, 'http://127.0.0.1').searchParams;
    const page = Number(query.get('page'));
    if (page === 1) requests.push(Number(query.get('after')));
    const unit = ordered[requests.length - 1];
    if (!unit) return res.writeHead(204).end();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unit.pages[page - 1]));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const feed = scheduleFeed('http://127.0.0.1:' + server.address().port + '/requirements/case', false);
  t.after(() => { feed.stop(); server.close(); server.closeAllConnections(); });
  const states = [];
  feed.subscribe(status => {
    states.push([status, env.read().version]);
    if (status === 'current') reached.resolve();
  });
  feed.start(env.runtime);
  await reached.promise;
  feed.stop();
  assert.deepEqual(requests, [8, 8, 8, 8, 9]);
  assert.deepEqual(states, [['connecting', 3], ['gap', 3], ['current', 5]]);
});

test('both pages bind one exact R-101 edition and cannot smuggle a different task, schedule or approval', async t => {
  const { env, design, completion } = await afterReschedules(t);
  const before = env.read();
  const shared = { ...design.pages[0].delivery };
  const rewrite = await readRequirementReadUnit({
    name: 'reuses-page-buffer',
    async readPage(page) {
      if (page === 2) shared.text = '第二页被修改';
      return { status: 'ok', body: { ...design.pages[page - 1], delivery: shared } };
    }
  }, { acceptDelivery: true });
  assert.equal(await env.receive(rewrite), 'invalid');
  assert.equal((await readRequirementReadUnit(trialReadings()[2])).status, 'invalid',
    'the schedule-only path cannot silently discard a deliverable');
  async function reject(input, mutate) {
    const copy = structuredClone(input);
    copy.pages.forEach(mutate);
    const status = await env.receive(copy);
    assert.ok(['invalid', 'incomplete', 'conflict'].includes(status), status + ' for ' + copy.pages[0].delivery?.eventId);
  }
  await reject(design, (page, i) => { if (i === 1) delete page.delivery; });
  await reject(design, (page, i) => { if (i === 0) page.delivery.text += '分裂'; });
  await reject(design, page => { page.occurrence.basis.version = 99; });
  await reject(design, page => { delete page.occurrence.occurredAt; });
  await reject(design, page => { delete page.occurrence.basis.source; });
  await reject(design, page => { page.plannedDate = page.items[0].plannedDate = '2026-12-25'; });
  for (const patch of [
    { text: '' }, { version: 'v1.2' }, { previousVersion: 'v1.1' }, { taskId: 'T-102-1-1' },
    { replaces: 'DOC-104-1' }, { documentId: 'DOC-101-DESIGN' }, { eventId: 'EVT-101-1' },
    { kind: 'approval' }, { taskState: 'done' }, { evidence: [] }, { documentId: 'DOC-104-1' }
  ]) await reject(design, page => Object.assign(page.delivery, patch));
  assert.deepEqual(env.read(), before);
  assert.equal(await env.receive(design), 'ok');
  const revised = env.read();
  await reject(design, page => { page.delivery.text += '同版改写'; });
  for (const patch of [
    { documentId: 'DOC-101-DESIGN', version: 'v1.2' }, { version: 'v1.4' },
    { taskId: 'T-101-2-2' }, { taskId: 'T-101-3-1' }, { taskId: 'T-101-4-1' }, { taskId: 'T-102-2-1' },
    { state: 'done' }, { releaseApproved: true }
  ]) await reject(completion, p => Object.assign(p.delivery, patch));
  await reject(completion, p => { p.occurrence.occurredAt = '2026-12-15T07:15:00Z'; });
  assert.deepEqual(env.read(), revised);
  assert.equal(await env.receive(completion), 'ok');
});
