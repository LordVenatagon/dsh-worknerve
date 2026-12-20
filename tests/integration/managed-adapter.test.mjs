import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createNextGenWorkspaceRuntime as create } from '@worknerve/dsh-plugin/backend';
import { createBuiltinCalendarSource } from '../../packages/dsh-plugin/src/backend/nextgen-calendar.ts';
import { cedarBaseline } from '../../packages/dsh-plugin/src/backend/nextgen-synthetic.ts';
import { trialReleasePages } from '../../scripts/trial-release-log.mjs';
import { reviewRelease } from '../../packages/worknerve/src/composition/release-engineering.ts';
import { cedarEvidence } from '../../packages/worknerve/src/domains/integration/cedar.ts';

const read = n => readFileSync(new URL('../../scripts/trial-assets/cedar-' + n + '.json', import.meta.url), 'utf8');
const workspace = { kind: 'workspace' };
const requirement = { kind: 'requirement', requirementId: 'R-101' };
const task = { kind: 'task', requirementId: 'R-101', id: 'T-101-1-1' };
const attachment = 'DOC-101-DESIGN';

// Maintainer gate only. Freeze the public capture independently of the live
// publisher so a changed field can be reported by an existing installation.
test('fixed Cedar materials match the offline engineering pin without promoting the candidate', async () => {
  const samples = JSON.parse(readFileSync(new URL('./fixtures/cedar-baseline.json', import.meta.url), 'utf8'));
  const target = { tenant: 'cedar', project: 'gated' };
  const build = await reviewRelease({ mode: 'build', ...target }, JSON.stringify(samples));
  assert.equal(build.status, 'candidate');
  assert.equal(build.mode, 'reuse');
  assert.equal(build.pin, cedarEvidence);
  assert.equal(build.humanReview, 'pending');
  const replay = await reviewRelease({ mode: 'replay', ...target, pin: cedarEvidence },
    JSON.stringify({ artifact: build.artifact, samples }));
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.coverage, 'consecutive');
  assert.equal(replay.pin, cedarEvidence);
  for (const version of [1, 2]) {
    const profile = JSON.parse(read(version));
    assert.equal(profile.evidence, cedarEvidence);
    assert.equal(profile.field, build.artifact.rule.field);
    assert.equal(profile.rule, build.artifact.rule.id);
    assert.equal(profile.operation, build.artifact.profile.operation);
    assert.equal(profile.cursor, build.artifact.profile.cursorContract);
  }
});

async function exercise(t, member = 'zhou') {
  const dir = mkdtempSync(join(tmpdir(), 'wn-cedar-'));
  const databasePath = join(dir, 'personal.sqlite'), requests = [];
  let runtime, defer, wrong = false, live = true;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const after = Number(url.searchParams.get('since'));
    requests.push(after);
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    if (after >= 8) return res.writeHead(204).end();
    const page = trialReleasePages('cedar', after + 1).find(p => p.cursor === url.searchParams.get('cursor'));
    const send = () => res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({ ...page, account: wrong ? 'other-reader' : 'cedar-' + member }));
    if (defer) { const resolve = defer; defer = undefined; resolve(send); } else send();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    runtime?.close();
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const namespace = (member === 'zhou' ? 'a' : 'b').repeat(64);
  const calendar = member === 'zhou' && await createBuiltinCalendarSource('schedule', namespace);
  const session = { namespace, workspaceId: 'one', sessionId: 'turn', createdAt: 1 };
  const options = {
    databasePath, cedarTrial: { member, namespace, available: () => live, read },
    r101Source: { operation: 'release.audit.read', tenant: 'cedar', port: server.address().port },
    calendar: calendar ? calendar.subscription : undefined
  };
  const restart = async () => {
    runtime?.close();
    runtime = create(options);
    await runtime.adapter.resume();
  };
  await restart();
  const run = command => runtime.adapter.run(command);
  async function ok(command) {
    const result = await run(command);
    assert.equal(result.status, 'ok', command + ': ' + result.status);
    return result.state;
  }
  async function apply(command) {
    const plan = await run(command);
    assert.equal(plan.status, 'confirm');
    const state = await ok('confirm ' + plan.ticket);
    assert.equal((await run('confirm ' + plan.ticket)).status, 'stale');
    return state;
  }
  async function enable() {
    await apply('install');
    await ok('authorize');
    await ok('enable');
    assert.equal((await runtime.ingest(cedarBaseline(member))).status, 'ok');
  }
  const sql = fn => {
    const db = new DatabaseSync(databasePath);
    try { return fn(db); } finally { db.close(); }
  };
  return { options, session, calendar, sql, requests, apply, run, ok, enable, restart,
    get runtime() { return runtime; }, query: selector => runtime.query('trial-' + member, selector ?? workspace),
    delay: () => new Promise(resolve => { defer = resolve; }), poll: () => runtime.pollR101(),
    set wrong(value) { wrong = value; }, set live(value) { live = value; } };
}

test('two personal installations use the same compiled profile, disjoint grants, documents, history and calendar', async t => {
  const a = await exercise(t), b = await exercise(t, 'lin');
  const catalog = await a.run('inspect');
  assert.deepEqual(catalog.profiles, (await b.run('inspect')).profiles);
  assert.deepEqual(catalog.profiles.map(x => x.optional.length), [0, 1]);
  assert.equal((await a.run('authorize')).status, 'blocked');
  assert.equal((await a.run('enable')).status, 'blocked');
  const installed = await a.apply('install');
  assert.equal(installed.authorized, false);
  assert.equal(installed.running, false);
  assert.equal((await a.run('enable')).status, 'blocked');
  assert.equal(a.runtime.grant('trial-zhou').status, 'invalid');
  assert.equal(a.runtime.grant('A').status, 'invalid');
  assert.equal(a.query().status, 'unavailable');
  assert.equal(await a.poll(), 'revoked');
  await a.ok('authorize');
  assert.equal(await a.poll(), 'revoked');
  assert.equal(a.runtime.openSession(a.session), undefined);
  assert.equal(a.requests.length, 0);
  await a.ok('enable');
  assert.equal((await a.runtime.ingest(cedarBaseline('zhou'))).status, 'ok');
  assert.equal(a.query().snapshot.workCalendar, undefined);
  a.wrong = true;
  assert.equal(await a.poll(), 'invalid');
  a.wrong = false;
  assert.equal(await a.poll(), 'ok');
  await b.enable();
  assert.equal((await b.ok('status')).cursor, 6);
  assert.equal(b.runtime.query('trial-zhou', workspace).status, 'unavailable');
  assert.equal(b.runtime.openSession(a.session), undefined);
  assert.ok(JSON.stringify(a.query()).includes(attachment));
  assert.equal(await b.poll(), 'ok');
  for (const selector of [workspace, { ...workspace, version: 1 }, requirement, { kind: 'task', taskId: task.id },
    { kind: 'neighborhood', objectId: attachment }, { kind: 'task-document', taskId: task.id, documentId: attachment, digest: a.query().snapshot.digest }]) {
    const result = b.query(selector);
    assert.ok(!JSON.stringify(result).includes(attachment));
    if (selector.kind === 'neighborhood' || selector.kind === 'task-document') assert.equal(result.status, 'unavailable');
  }
  const state = await a.apply('upgrade');
  assert.equal(state.calendar, false);
  assert.equal((await b.apply('upgrade')).activeDigest, state.activeDigest);
  assert.equal((await b.run('calendar-on')).status, 'blocked');
  assert.equal(b.query().snapshot.workCalendar, undefined);
  const prior = a.query().snapshot;
  await a.ok('calendar-on');
  await a.runtime.calendarReady();
  await a.calendar.notify();
  const current = a.query().snapshot;
  assert.equal(current.workCalendar.revision, 2);
  assert.equal(current.workCalendar.entries[0].label, '交付协调会');
  assert.deepEqual({ ...prior, workCalendar: current.workCalendar }, current);
  await a.restart();
  await a.runtime.calendarReady();
  assert.equal(a.query().snapshot.workCalendar.revision, 2);
  await a.ok('calendar-off');
  assert.equal(a.query().snapshot.workCalendar?.entries, undefined);
  assert.equal(a.sql(db => db.prepare('SELECT count(*) n FROM nextgen_calendar').get().n), 0);
  await a.ok('disable');
  assert.equal(await a.poll(), 'revoked');
  assert.equal(a.query({ ...workspace, version: 1 }).status, 'unavailable');
  assert.equal(await b.poll(), 'ok');
  assert.equal(b.query(requirement).requirement.currentPlan, '2026-12-22');
  await a.ok('enable');
  assert.equal(a.query(requirement).requirement.currentPlan, '2026-12-20');
  const saved = a.query().snapshot, other = b.query().snapshot;
  const registered = await a.ok('status');
  assert.equal((await a.run('uninstall')).status, 'blocked');
  await a.ok('disable');
  assert.equal((await a.run('uninstall')).status, 'blocked');
  await a.ok('revoke');
  const detached = await a.apply('uninstall');
  assert.equal(detached.version, 0);
  assert.equal(detached.running, false);
  assert.equal(a.sql(db => db.prepare('SELECT COUNT(*) n FROM installation').get().n), 0);
  await a.restart();
  assert.equal(a.query().status, 'unavailable');
  assert.equal((await a.run('enable')).status, 'blocked');
  const installedAgain = await a.apply('install');
  assert.equal(installedAgain.instance, registered.instance);
  assert.equal(installedAgain.authorized, false);
  assert.equal(a.query().status, 'unavailable');
  await a.ok('authorize');
  await a.ok('enable');
  assert.equal(a.query().snapshot.digest, saved.digest);
  assert.equal(await a.poll(), 'ok');
  assert.equal(a.requests.at(-1), 7);
  assert.deepEqual(b.query().snapshot, other);
  assert.throws(() => create(a.options), /locked/);
  a.runtime.close();
  assert.throws(() => create({ ...b.options, databasePath: a.options.databasePath }), /profile/);
  assert.throws(() => create({ databasePath: a.options.databasePath, r101Source: a.options.r101Source }), /profile/);
});

test('a failed switch restores a new generation, rejects late HTTP, SSE, tool and replayed controls and keeps committed facts on rollback', async t => {
  const e = await exercise(t);
  await e.enable();
  assert.equal(await e.poll(), 'ok');
  const session = e.runtime.openSession(e.session);
  const command = { action: 'focus', target: task, revision: 0, version: 2, requestId: 'first' };
  assert.equal(session.mutate(command).revision, 1);
  const turn = session.begin(2, 1, 1, '2026-12-20T03:30:00Z');
  assert.equal(turn.context().currentPlan, '2026-12-20');
  const view = e.runtime.openView(e.runtime.subject);
  const events = [];
  view.observe(workspace, { onEvent: event => events.push(event.type) });
  const waiting = e.delay();
  const oldPoll = e.poll();
  const release = await waiting;
  const before = e.query().snapshot;
  const plan = await e.run('upgrade');
  // Exercise an actual failure of the final atomic SQLite transaction.
  e.sql(db => db.exec("CREATE TRIGGER stop_switch BEFORE UPDATE ON adapter_instance WHEN NEW.version=2 BEGIN SELECT RAISE(ABORT,'preflight'); END"));
  const restored = await e.run('confirm ' + plan.ticket);
  assert.equal(restored.status, 'restored');
  assert.equal(restored.state.version, 1);
  assert.ok(restored.state.generation > view.generation);
  assert.equal((await e.run('confirm ' + plan.ticket)).status, 'stale');
  release();
  assert.equal(await oldPoll, 'revoked');
  assert.deepEqual(events, ['snapshot', 'closed']);
  assert.equal(turn.context(), undefined);
  const renewed = e.runtime.openSession(e.session);
  const [link] = renewed.page().links;
  assert.equal(link.primary, true);
  assert.equal(link.activities[0].state, 'unknown');
  assert.equal(renewed.begin(2, 1, 1, '2026-12-20T03:30:01Z'), undefined);
  assert.equal(renewed.mutate(command), undefined);
  assert.equal(view.query(workspace).status, 'unavailable');
  assert.deepEqual(e.query().snapshot, before);
  assert.equal(e.sql(db => db.prepare('SELECT COUNT(*) n FROM installation').get().n), 1);
  e.sql(db => db.exec('DROP TRIGGER stop_switch'));
  const upgraded = await e.apply('upgrade');
  assert.equal(upgraded.epoch, restored.state.epoch);
  assert.equal(await e.poll(), 'ok');
  const newer = e.query().snapshot;
  assert.equal(newer.requirements[0].currentPlan, '2026-12-22');
  await e.ok('calendar-on');
  await e.runtime.calendarReady();
  await e.apply('rollback');
  assert.equal(renewed.valid(), false);
  assert.deepEqual(e.runtime.adapter.linkedSessions(), [e.session]);
  assert.equal(e.runtime.openSession(e.session).page().links[0].primary, true);
  assert.deepEqual({ ...e.query().snapshot, workCalendar: newer.workCalendar }, newer);
  assert.equal((await e.ok('status')).cursor, 8);
  assert.equal((await e.run('calendar-on')).status, 'blocked');
  assert.equal(await e.poll(), 'replayed');
  assert.equal(e.requests.at(-1), 8);
  const versions = e.sql(db => db.prepare("SELECT json_extract(refs_json,'$.version') AS v FROM nextgen_schedule_origin ORDER BY workspace_version").all());
  assert.deepEqual(versions.map(row => row.v), [1, 2]);
  await e.restart();
  assert.equal(e.query().snapshot.digest, newer.digest);
  const revokedPlan = await e.run('upgrade');
  await e.ok('revoke');
  assert.equal((await e.run('confirm ' + revokedPlan.ticket)).status, 'stale');
  assert.equal(e.query().status, 'unavailable');
  await e.restart();
  assert.equal((await e.run('enable')).status, 'blocked');
  await e.ok('authorize');
  await e.ok('enable');
  assert.equal(e.query().snapshot.digest, newer.digest);
  assert.deepEqual(e.runtime.adapter.linkedSessions(), []);
  assert.deepEqual(e.runtime.openSession(e.session).page().links, []);
  e.live = false;
  assert.equal(e.query().status, 'unavailable');
  assert.equal(await e.poll(), 'revoked');
});

for (const action of ['disable', 'revoke']) test(action + ' interrupts an in-flight switch before activation', async t => {
  const e = await exercise(t);
  await e.enable();
  const before = e.query().snapshot;
  const proposal = await e.run('upgrade');
  let reads = 0, stop;
  e.options.cedarTrial.read = version => {
    // The second verification runs after quiescing the old instance.
    if (++reads === 2) stop = e.run(action);
    return read(version);
  };
  const switched = await e.run('confirm ' + proposal.ticket);
  assert.equal(switched.status, 'stale');
  assert.equal((await stop).status, 'ok');
  const state = await e.ok('status');
  assert.equal(state.pending, false);
  assert.equal(state.version, 1);
  assert.equal(state.running, false);
  assert.equal(state.authorized, action === 'disable');
  assert.equal(e.sql(db => db.prepare('SELECT outcome FROM lifecycle_journal WHERE id=?').get(proposal.ticket).outcome), 'cancelled');
  assert.equal(e.query().status, 'unavailable');
  if (action === 'revoke') await e.ok('authorize');
  await e.ok('enable');
  assert.equal(e.query().snapshot.digest, before.digest);
});

test('reject self-asserted or damaged packages and a mismatched source; never recover a revoked authorization', async t => {
  const e = await exercise(t, 'lin');
  e.options.cedarTrial.read = n => JSON.stringify({ ...JSON.parse(read(n)), approved: true });
  assert.equal((await e.run('install')).status, 'unavailable');
  assert.equal(e.requests.length, 0);
  e.options.cedarTrial.read = read;
  await e.enable();
  const plan = await e.run('upgrade');
  e.options.cedarTrial.read = () => read(1);
  assert.equal((await e.run('confirm ' + plan.ticket)).status, 'unavailable');
  assert.equal((await e.ok('status')).version, 1);
  assert.equal(await e.poll(), 'ok');
  e.options.cedarTrial.read = read;
  await e.apply('upgrade');
  await e.ok('revoke');
  const result = await e.apply('rollback');
  assert.equal(result.authorized, false);
  assert.equal(result.running, false);
  assert.equal(e.query().status, 'unavailable');
  assert.throws(() => create({ ...e.options, r101Source: { ...e.options.r101Source, tenant: 'orchid' } }), /binding/);
  e.runtime.close();
  e.sql(db => db.exec("UPDATE installation SET material='corrupt' WHERE version=1"));
  await assert.rejects(e.restart, /profile/);
});

for (const committed of [false, true]) test('crash ' + (committed ? 'after' : 'before') +
    ' activation recovers only the durable pointer and requires fresh authority', async t => {
  const e = await exercise(t, 'lin');
  await e.apply('install');
  await e.ok('authorize');
  await e.ok('enable');
  assert.equal((await e.runtime.ingest(cedarBaseline('zhou'))).status, 'unavailable');
  assert.equal((await e.runtime.ingest(cedarBaseline('lin'))).status, 'ok');
  assert.equal(await e.poll(), 'ok');
  const before = e.query().snapshot;
  e.runtime.close();
  const child = spawnSync(process.execPath, ['--conditions=worknerve-source', '--input-type=module', '-'], {
    cwd: new URL('../../', import.meta.url), windowsHide: true, timeout: 12000, encoding: 'utf8',
    input: `
      import { createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
      import { readFileSync } from 'node:fs';
      const options = ${JSON.stringify(e.options)};
      let reads = 0;
      options.cedarTrial.available = () => true;
      options.cedarTrial.read = n => {
        if (++reads === 3 && !${committed}) process.exit(31);
        return readFileSync('scripts/trial-assets/cedar-' + n + '.json','utf8');
      };
      const runtime = createNextGenWorkspaceRuntime(options);
      await runtime.adapter.resume();
      const plan = await runtime.adapter.run('upgrade');
      const result = await runtime.adapter.run('confirm ' + plan.ticket);
      if (result.status === 'ok') process.exit(32);
    `
  });
  assert.equal(child.status, committed ? 32 : 31, child.stderr);
  await e.restart();
  const recovered = await e.ok('status');
  assert.equal(recovered.version, committed ? 2 : 1);
  assert.equal(recovered.authorized, false);
  assert.equal(recovered.pending, false);
  assert.equal(e.query().status, 'unavailable');
  assert.equal(await e.poll(), 'revoked');
  await e.ok('authorize');
  await e.ok('enable');
  assert.equal(e.query().snapshot.digest, before.digest);
  assert.equal(await e.poll(), 'ok');
  assert.equal(e.requests.at(-1), 7);
});
