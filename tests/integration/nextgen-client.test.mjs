import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { createWorkspaceClient } from '../../packages/dsh-plugin/src/client/workspace/session/viewClient.ts';
import { createMapApp } from '../../packages/dsh-plugin/src/client/workspace/MapApp.ts';
import { buildRealDataAskHints } from '../../packages/dsh-plugin/src/client/workspace/shell/omniBar.ts';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';

// Protocol fault injection only. The host journeys cover the installed DSH
// transport and the real SQLite projection.
function snapshot(version) {
  const source = buildBuiltinNextGenRevision(version);
  return { ...source, schema: 'worknerve.nextgen.workspace.v1', version, digest: 'd' + version };
}
function frame(version) {
  const value = snapshot(version);
  return { type: 'snapshot', snapshot: value, basis: { version, digest: value.digest,
    sourceRevision: value.sourceRevision, query: { kind: 'workspace' } } };
}
function harness(t, override = () => undefined) {
  const original = { fetch: globalThis.fetch, EventSource: globalThis.EventSource };
  const streams = [];
  globalThis.EventSource = class extends EventTarget {
    constructor() { super(); streams.push(this); }
    close() { this.closed = true; }
    emit(data) { this.dispatchEvent(new MessageEvent(data.type, { data: JSON.stringify(data) })); }
  };
  globalThis.fetch = async (path, init) => override(path.split('/').at(-1), init) ??
    Response.json(path.endsWith('/workspace') ? { status: 'ok', snapshot: snapshot(1) }
      : path.endsWith('/viewer') ? { status: 'ok', viewer: { personId: 'P-ZHOU', binding: 'synthetic-demo' } }
      : { ok: true });
  const client = createWorkspaceClient();
  const unmount = client.mount(false);
  t.after(() => { unmount(); Object.assign(globalThis, original); });
  return { client, streams, state: client.getSnapshot, unmount };
}

test('only admitted stream frames paint, invalidate keeps one complete view and duplicates preserve receipts', async t => {
  const { client, state, streams, unmount } = harness(t);
  const notifications = [];
  const unsubscribe = client.subscribe(() => notifications.push(state()));
  await turn();
  assert.equal(state().state, 'loading');
  const [stream] = streams;
  stream.emit(frame(1));
  const first = state().view;
  assert.equal(first.viewer.personId, 'P-ZHOU');
  stream.emit({ type: 'seen', receipt: 'receipt' });
  const same = state();
  stream.emit(frame(1));
  assert.equal(state(), same);
  assert.ok(state().seen.has('receipt'));
  stream.emit({ type: 'invalidate', version: 2 });
  assert.equal(state().refreshing, true);
  assert.equal(state().view, first);
  stream.emit(frame(2));
  assert.equal(state().view.snapshot.version, 2);
  assert.equal(state().refreshing, false);
  assert.equal(notifications.length, 4);
  unsubscribe();
  unmount();
  assert.equal(stream.closed, true);
  assert.equal(state().view, undefined);
  assert.equal(notifications.length, 4);
});

test('while awaiting fresh data, prevent advancing the source twice but keep revocation available', async t => {
  const commands = [];
  const { client, state, streams } = harness(t, (path, init) => {
    if (path === 'control') commands.push(JSON.parse(init.body).action);
  });
  await turn();
  streams[0].emit(frame(1));
  streams[0].emit({ type: 'invalidate', version: 2 });
  await client.control('next');
  assert.deepEqual(commands, []);
  await client.control('revoke');
  assert.deepEqual(commands, ['revoke']);
  assert.equal(state().state, 'revoked');
});

test('revocation takes priority over a slow advance, including after its snapshot has arrived', async t => {
  const commands = [];
  const advance = Promise.withResolvers();
  const revoke = Promise.withResolvers();
  const { client, state, streams } = harness(t, (path, init) => {
    if (path !== 'control') return;
    const action = JSON.parse(init.body).action;
    commands.push({ action, signal: init.signal });
    return action === 'next' ? advance.promise : revoke.promise;
  });
  await turn();
  streams[0].emit(frame(1));
  const delayed = client.control('next');
  streams[0].emit({ type: 'invalidate', version: 2 });
  await client.control('next');
  const revoking = client.control('revoke');
  await client.control('revoke');
  assert.deepEqual(commands.map(c => c.action), ['next', 'revoke']);
  assert.ok(commands[0].signal.aborted);
  streams[0].emit(frame(2));
  advance.resolve(new Response(null, { status: 500 }));
  await delayed;
  assert.equal(state().pendingAction, 'revoke');
  assert.equal(state().failure, '');
  await client.control('next');
  assert.equal(commands.length, 2);
  revoke.resolve(Response.json({ ok: true }));
  await revoking;
  assert.equal(state().state, 'revoked');
  assert.equal(state().view, undefined);
});

test('conflicting, out-of-order and incorrectly scoped frames close without exposing an old view', async t => {
  const { client, state, streams } = harness(t);
  await turn();
  for (const mutate of [
    data => data.snapshot.digest = 'wrong',
    data => data.basis.sourceRevision = 99,
    data => data.basis.query.version = 1,
    data => data.snapshot.version = data.basis.version = 0,
    data => data.basis.digest = data.snapshot.digest = 'conflict',
    (_, stream) => stream.emit({ type: 'invalidate', version: 2 })
  ]) {
    const stream = streams.at(-1);
    stream.emit(frame(1));
    const data = frame(1);
    mutate(data, stream);
    stream.emit(data);
    assert.equal(state().state, 'error');
    assert.equal(state().view, undefined);
    assert.ok(stream.closed);
    await client.reconnect();
  }
});

test('HTTP and each admitted live snapshot constrain source revisions even across invalidation', async t => {
  const { client, state, streams } = harness(t);
  await turn();
  for (const [admitted, version, revision] of [
    [null, 1, 4], // Same version and digest as HTTP, conflicting source.
    [null, 2, 1], // A newer snapshot cannot reuse the HTTP revision.
    [2, 2, 4],    // A duplicate must match the last live revision too.
    [2, 3, 1],    // Invalidation advances the expected version, not the source.
    [2, 3, 2]
  ]) {
    const stream = streams.at(-1);
    if (admitted) {
      stream.emit(frame(admitted));
      assert.equal(state().state, 'ready');
      if (version > admitted) stream.emit({ type: 'invalidate', version });
    }
    const next = frame(version);
    next.snapshot.sourceRevision = next.basis.sourceRevision = revision;
    stream.emit(next);
    assert.equal(state().state, 'error');
    assert.equal(state().view, undefined);
    assert.ok(stream.closed);
    await client.reconnect();
  }
  const jumped = frame(3);
  jumped.snapshot.sourceRevision = jumped.basis.sourceRevision = 12;
  streams.at(-1).emit(jumped);
  assert.equal(state().view.snapshot.sourceRevision, 12);
});

test('A fixed portfolio accepts task progress and same-revision recovery only on the pinned evidence', async t => {
  const update = version => {
    const f = frame(1);
    f.snapshot.version = f.basis.version = version;
    f.snapshot.digest = f.basis.digest = 'view-' + version;
    f.snapshot.taskBaseDigest = 'a'.repeat(64);
    f.snapshot.taskSources = [
      { source: '星港', state: version === 2 ? 'unavailable' : 'current', changedIn: version,
        revision: 81, receivedIn: 1, coverage: 'observed' },
      { source: '青禾', state: 'current', changedIn: Math.min(2, version),
        revision: version === 1 ? 13 : 14, receivedIn: Math.min(2, version), coverage: 'observed' }
    ];
    return f;
  };
  const { client, state, streams } = harness(t, path => path === 'workspace'
    ? Response.json({ status: 'ok', snapshot: update(1).snapshot }) : undefined);
  await turn();
  for (const corrupt of [
    s => { s.taskBaseDigest = 'b'.repeat(64); },
    s => { s.taskSources[0].revision = 80; },
    s => { s.taskSources[1].receivedIn = 1; },
    s => { s.taskSources[1].coverage = 'withdrawn'; },
    s => { s.taskSources[0].state = 'unavailable'; },
    s => { s.taskSources[1].source = '星港'; },
    s => { delete s.taskSources; delete s.taskBaseDigest; }
  ]) {
    const stream = streams.at(-1);
    stream.emit(update(1));
    stream.emit(update(2));
    assert.equal(state().view.snapshot.taskSources[1].revision, 14);
    const next = update(3);
    corrupt(next.snapshot);
    stream.emit(next);
    assert.equal(state().state, 'error');
    await client.reconnect();
  }
  const stream = streams.at(-1);
  stream.emit(update(2));
  stream.emit(update(3));
  assert.equal(state().view.snapshot.taskSources[0].state, 'current');
  assert.equal(state().view.snapshot.sourceRevision, 1);
});

test('late events, delayed reads and responses from the previous grant cannot revive or clear a new view', async t => {
  const pending = Promise.withResolvers();
  const { client, state, streams } = harness(t, (path, init) =>
    path === 'control' && JSON.parse(init.body).action === 'seen' ? pending.promise : undefined);
  await turn();
  const [old] = streams;
  old.emit(frame(1));
  const request = client.markSeen('old');
  old.emit({ type: 'closed', reason: 'revoked' });
  assert.ok(old.closed);
  assert.equal(state().state, 'revoked');
  assert.equal(client.canRemember(), false);
  assert.equal(state().view, undefined);
  await client.control('grant');
  assert.equal(state().state, 'granted');
  await client.reconnect();
  assert.equal(state().state, 'loading');
  streams[1].emit(frame(2));
  const current = state();
  old.emit(frame(3));
  old.emit({ type: 'closed', reason: 'revoked' });
  old.onerror();
  pending.resolve(new Response(null, { status: 403 }));
  await request;
  assert.equal(state(), current);
  assert.equal(current.view.snapshot.version, 2);
  streams[1].onerror();
  assert.equal(state().state, 'error');
  assert.equal(state().view, undefined);
});

test('denial on either bootstrap request never falls back to a legacy or personal view', async t => {
  let deny = 'workspace';
  const { client, state, streams } = harness(t, path => path === deny
    ? new Response(null, { status: path === 'viewer' ? 403 : 401 }) : undefined);
  await turn();
  assert.equal(state().state, 'revoked');
  deny = 'viewer';
  await client.reconnect();
  assert.equal(state().state, 'revoked');
  assert.equal(streams.length, 0);
});

test('only first open can recognize a missing NextGen route as legacy', async t => {
  const { client, state, streams } = harness(t, () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
  await turn();
  assert.equal(state().state, 'legacy');
  await client.reconnect();
  assert.equal(state().state, 'error');
  assert.equal(streams.length, 0);
});

const accepted = version => Response.json({ ok: true, result: { status: 'ok', version } });

test('an acknowledgement is a lower bound in either delivery order, never a second advance or a new view', async t => {
  const actions = [], pending = Promise.withResolvers();
  const { client, streams, state } = harness(t, (path, init) => {
    if (path !== 'control') return;
    actions.push(JSON.parse(init.body).action);
    return actions.length === 1 ? accepted(2) : pending.promise;
  });
  await turn();
  const stream = streams[0];
  stream.emit(frame(1));
  const v = state().view;
  await client.control('next');
  assert.equal(state().pendingAction, null);
  assert.ok(state().refreshing);
  assert.equal(state().view, v);
  await client.control('next');
  assert.equal(actions.length, 1);
  stream.emit({ type: 'seen', receipt: 'r1' });
  stream.emit(frame(1));
  assert.ok(state().refreshing);
  stream.emit({ type: 'invalidate', version: 2 });
  stream.emit(frame(2));
  assert.equal(state().refreshing, false);
  const next = client.control('next');
  stream.emit(frame(3));
  stream.emit({ type: 'seen', receipt: 'r3' });
  const newest = state().view;
  pending.resolve(accepted(3));
  await next;
  assert.equal(state().view, newest);
  assert.ok(state().seen.has('r3'));
  assert.equal(state().refreshing, false);
  assert.deepEqual(actions, ['next', 'next']);
});

test('a quiet stream cannot hide a committed change or replay the control, even with keepalives', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0, commands = 0;
  const { client, streams, state } = harness(t, path => {
    if (path === 'workspace') return Response.json({ status: 'ok', snapshot: snapshot(++reads === 1 ? 1 : 3) });
    if (path === 'control') { commands++; return accepted(3); }
  });
  await turn();
  const first = streams[0];
  first.emit({ type: 'keepalive' });
  first.emit(frame(1));
  await client.control('next');
  t.mock.timers.tick(4000);
  first.emit(frame(2));
  assert.ok(state().refreshing, 'an earlier snapshot does not settle the receipt');
  first.emit({ type: 'keepalive' });
  t.mock.timers.tick(3999);
  assert.equal(state().state, 'ready');
  t.mock.timers.tick(1);
  assert.equal(state().state, 'recovering');
  assert.equal(state().view, undefined);
  assert.equal(client.canRemember(), false);
  assert.ok(first.closed);
  await turn();
  first.emit({ type: 'closed', reason: 'revoked' });
  first.emit(frame(4));
  assert.equal(state().view, undefined);
  streams[1].emit(frame(3));
  assert.equal(state().view.snapshot.version, 3);
  assert.equal(state().refreshing, false);
  assert.equal(commands, 1);
  assert.equal(reads, 2);
});

test('a silent idle stream rechecks authorization once, and denial removes the workspace', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const { streams, state } = harness(t, path => {
    if (path === 'workspace' && ++reads > 1) return new Response(null, { status: 403 });
  });
  await turn();
  const stream = streams[0];
  stream.emit({ type: 'keepalive' });
  stream.emit(frame(1));
  const opening = state();
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(4000);
    stream.emit({ type: 'keepalive' });
  }
  assert.equal(state(), opening, 'liveness never paints or changes the viewer');
  t.mock.timers.tick(8500);
  assert.ok(state().refreshing);
  stream.emit({ type: 'keepalive' });
  assert.equal(state().refreshing, false);
  assert.equal(state().view, opening.view);
  t.mock.timers.tick(14000);
  assert.ok(stream.closed);
  assert.equal(state().view, undefined);
  await turn();
  assert.equal(state().state, 'revoked');
  t.mock.timers.tick(30000);
  assert.equal(reads, 2);
  assert.equal(streams.length, 1);
});

test('an up-to-date response still requires the current version, with revoke available while waiting', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const actions = [];
  const { client, streams, state } = harness(t, (path, init) => {
    if (path !== 'control') return;
    const action = JSON.parse(init.body).action;
    actions.push(action);
    if (action === 'next') return Response.json({ ok: false, result: { status: 'up-to-date', version: 4 } });
  });
  await turn();
  streams[0].emit(frame(1));
  await client.control('next');
  assert.ok(state().refreshing);
  await client.control('next');
  await client.control('revoke');
  t.mock.timers.tick(30000);
  assert.deepEqual(actions, ['next', 'revoke']);
  assert.equal(state().state, 'revoked');
  assert.equal(state().view, undefined);
  assert.equal(streams.length, 1);
});

test('a stalled open or recovery cannot paint an earlier version or poll without a new user action', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const { client, streams, state } = harness(t, path => {
    if (path === 'workspace') reads++;
    if (path === 'control') return accepted(2);
  });
  await turn();
  streams[0].emit(frame(1));
  await client.control('next');
  t.mock.timers.tick(8000);
  await turn();
  assert.equal(reads, 2);
  assert.equal(state().state, 'error', 'an older HTTP baseline cannot recover a committed version');
  assert.equal(state().view, undefined);
  await client.reconnect();
  streams.at(-1).emit({ type: 'keepalive' });
  t.mock.timers.tick(8000);
  assert.equal(state().state, 'error');
  assert.ok(streams.at(-1).closed);
  t.mock.timers.tick(30000);
  assert.equal(reads, 3);
});

test('a lost or malformed control acknowledgement never invites another blind advance', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = Promise.withResolvers();
  const replies = [accepted(1), accepted(2.5), Response.json({ ok: true }), pending.promise];
  const { client, streams, state } = harness(t, path => path === 'control' ? replies.shift() : undefined);
  await turn();
  for (let i = 0; i < 4; i++) {
    if (i) await client.reconnect();
    streams.at(-1).emit(frame(1));
    const sent = client.control('next');
    if (i === 3) {
      t.mock.timers.tick(8000);
      assert.equal(state().state, 'error');
      pending.resolve(accepted(2));
    }
    await sent;
    assert.equal(state().state, 'error');
    assert.equal(state().view, undefined);
  }
});

test('late revoke owns its deadline, hides data at once and cannot be interrupted by the old version timeout', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reply = Promise.withResolvers();
  let revoking;
  const { client, streams, state } = harness(t, (path, init) => {
    if (path !== 'control') return;
    if (JSON.parse(init.body).action === 'next') return accepted(2);
    revoking = init.signal;
    return reply.promise;
  });
  await turn();
  const stream = streams[0];
  stream.emit({ type: 'keepalive' });
  stream.emit(frame(1));
  await client.control('next');
  t.mock.timers.tick(7500);
  const command = client.control('revoke');
  assert.equal(state().state, 'revoking');
  assert.equal(state().view, undefined);
  assert.ok(stream.closed);
  await client.reconnect();
  t.mock.timers.tick(850);
  stream.onerror();
  stream.emit(frame(2));
  assert.equal(state().state, 'revoking');
  assert.equal(revoking.aborted, false);
  reply.resolve(Response.json({ ok: true }));
  await command;
  assert.equal(state().state, 'revoked');
  assert.equal(streams.length, 1);
});

test('an unconfirmed revocation stays closed to data and supports an explicit retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = Promise.withResolvers();
  const actions = [];
  const { client, streams, state } = harness(t, (path, init) => {
    if (path !== 'control') return;
    actions.push(JSON.parse(init.body).action);
    if (actions.length === 1) return pending.promise;
  });
  await turn();
  streams[0].emit(frame(1));
  const first = client.control('revoke');
  t.mock.timers.tick(8000);
  assert.equal(state().state, 'revoke-failed');
  await client.reconnect();
  await client.control('next');
  await client.control('grant');
  assert.equal(streams.length, 1);
  assert.equal(state().view, undefined);
  await client.control('revoke');
  pending.resolve(new Response(null, { status: 500 }));
  await first;
  assert.deepEqual(actions, ['revoke', 'revoke']);
  assert.equal(state().state, 'revoked');
});

const dayFeed = sequence => ({ state: 'current', sequence, revision: sequence, label: '测试工作日历',
  businessTimeZone: 'Asia/Singapore', from: '2026-12-01', through: '2026-12-31', observedAt: '2026-12-16T07:00:00Z',
  days: [{ date: '2026-12-17', label: '测试例外', kind: sequence === 1 ? 'workday' : 'holiday' }] });
const calendarBase = (version = 1, sequence = 1) => {
  const baseline = frame(version);
  baseline.snapshot.workCalendar = dayFeed(sequence);
  return baseline;
};
const changedCalendar = (version, sequence) => ({ type: 'calendar', basis: frame(version).basis, calendar: dayFeed(sequence) });

test('an independent calendar receipt keeps business identity, seen state and a separate delivery floor', async t => {
  const { client, streams, state } = harness(t, path => path === 'control' ? Response.json({ ok: true, sequence: 2 }) : undefined);
  await turn();
  const [stream] = streams;
  stream.emit(calendarBase());
  stream.emit({ type: 'seen', receipt: 'read-1' });
  const { view, seen } = state();
  await client.control('calendar-next');
  assert.equal(state().refreshing, true);
  stream.emit(changedCalendar(1, 2));
  assert.equal(state().refreshing, false);
  assert.equal(state().view.rows, view.rows);
  assert.equal(state().view.tasks, view.tasks);
  assert.equal(state().seen, seen);
  assert.equal(state().view.calendar.get('2026-12-17').kind, 'holiday');
  stream.emit(changedCalendar(1, 1));
  assert.equal(state().view.calendar.get('2026-12-17').kind, 'holiday');
  stream.emit({ type: 'invalidate', version: 2 });
  stream.emit(changedCalendar(1, 3));
  assert.equal(state().refreshing, true, 'a calendar cannot acknowledge a business update');
  stream.emit(calendarBase(2, 3));
  assert.equal(state().refreshing, false);
  assert.equal(state().view.snapshot.version, 2);
  stream.emit({ type: 'calendar', calendar: { state: 'unavailable', sequence: 4 }, basis: frame(2).basis });
  assert.equal(state().view.calendar.size, 0);
  assert.equal(state().view.snapshot.version, 2);
  stream.emit(changedCalendar(1, 5));
  assert.equal(state().state, 'error', 'cross-version update rejected');
});

test('a new business snapshot cannot acknowledge the wrong calendar or revive a previous grant', async t => {
  const { client, streams, state } = harness(t, path => path === 'control' ? Response.json({ ok: true, sequence: 3 }) : undefined);
  await turn();
  const [stream] = streams;
  stream.emit(calendarBase());
  await client.control('calendar-next');
  stream.emit(calendarBase(2, 2));
  assert.equal(state().refreshing, true);
  stream.emit(changedCalendar(2, 3));
  assert.equal(state().refreshing, false);
  await client.control('revoke');
  stream.emit(changedCalendar(2, 4));
  assert.equal(state().state, 'revoked');
  assert.equal(state().view, undefined);
});

test('independent schedule health is scoped to the live connection and never synthesizes a business revision', async t => {
  const { streams, state } = harness(t);
  await turn();
  const [stream] = streams;
  stream.emit({ type: 'schedule', status: 'connecting' });
  assert.equal(state().state, 'loading');
  stream.emit(frame(1));
  assert.equal(state().schedule, 'connecting');
  const before = state().view;
  for (const status of ['current', 'unavailable', 'invalid', 'gap', 'current']) {
    stream.emit({ type: 'schedule', status });
    assert.equal(state().schedule, status);
    assert.equal(state().view, before);
  }
  stream.emit(frame(2));
  assert.equal(state().schedule, 'current');
  stream.emit({ type: 'closed', reason: 'revoked' });
  stream.emit({ type: 'schedule', status: 'current' });
  assert.equal(state().schedule, undefined);
  assert.equal(state().state, 'revoked');
});

function datedDeadline(date, days, state) {
  return { clock: 'trial', date, deadlines: [
    { requirementId: 'R-101', targetId: 'PH-101-3', kind: 'node', date: '2026-12-20', days, state }
  ] };
}
function dayFrame(date = '2026-12-20', days = 0, state = 'today') {
  return { type: 'outlook', outlook: datedDeadline(date, days, state), basis: { version: 1, digest: 'd1', sourceRevision: 1 } };
}
function dayBaseline() {
  const value = frame(1);
  value.snapshot.outlook = datedDeadline('2026-12-19', 1, 'soon');
  value.snapshot.workCalendar = { state: 'unavailable', sequence: 0 };
  return value;
}

test('day projection is not a same-version source replacement, read acknowledgement or calendar refresh', async t => {
  const { state, streams } = harness(t);
  await turn();
  const [stream] = streams;
  stream.emit(dayBaseline());
  stream.emit({ type: 'seen', receipt: 'already-read' });
  const before = state();
  stream.emit(dayFrame());
  const after = state();
  assert.equal(after.view.today, '2026-12-20');
  assert.equal(after.view.byId.get('R-101').nodes[0].days, 0);
  assert.equal(after.view.snapshot.workCalendar, before.view.snapshot.workCalendar);
  assert.equal(after.view.snapshot.requirements, before.view.snapshot.requirements);
  assert.equal(after.seen, before.seen);
  stream.emit(dayFrame());
  stream.emit(dayFrame('2026-12-19', 1, 'soon'));
  assert.equal(state(), after);
  stream.emit({ type: 'invalidate', version: 2 });
  stream.emit(dayFrame('2026-12-21', -1, 'overdue'));
  assert.equal(state().refreshing, true);
  assert.equal(state().view, after.view);
  stream.emit({ type: 'closed', reason: 'revoked' });
  stream.emit(dayFrame());
  assert.equal(state().state, 'revoked');
});

test('a day wake cannot alter a plan, falsify a state, change clock or cross a workspace basis', async t => {
  const invalid = [
    frame => { frame.basis.digest = 'another'; },
    frame => { frame.basis.sourceRevision = 2; },
    frame => { frame.outlook.deadlines[0].date = '2026-12-23'; },
    frame => { frame.outlook.deadlines[0].state = 'later'; },
    frame => { frame.outlook.deadlines[0].targetId = 'PH-101-2'; },
    frame => { frame.outlook.deadlines.pop(); },
    frame => { frame.outlook.clock = 'system'; },
    frame => { frame.outlook.date = '2026-11-31'; }
  ];
  for (const [index, mutate] of invalid.entries()) {
    await t.test(String(index), async t => {
      const { state, streams } = harness(t);
      await turn();
      const [stream] = streams;
      stream.emit(dayBaseline());
      const wrong = dayFrame();
      mutate(wrong);
      stream.emit(wrong);
      assert.equal(state().state, 'error');
      assert.equal(state().view, undefined);
      assert.equal(stream.closed, true);
    });
  }
});

function createKeyedReactHarness() {
  const depsChanged = (prev, next) => {
    if (!prev || !next || prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i++) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  };
  let rootInst = null;
  let rootTree = null;
  let currentInst = null;
  let hookIdx = 0;
  let scheduled = false;
  const pendingEffects = [];

  function scheduleRender() {
    if (scheduled || !rootInst) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (rootInst) renderRoot();
    });
  }

  function unmountInst(inst) {
    for (const child of inst.children.values()) unmountInst(child);
    inst.children.clear();
    for (const h of inst.hooks) {
      if (h && typeof h.cleanup === 'function') {
        try { h.cleanup(); } catch { /* ignore test teardown errors */ }
        h.cleanup = undefined;
      }
      if (h && typeof h.unsub === 'function') {
        try { h.unsub(); } catch { /* ignore test teardown errors */ }
        h.unsub = undefined;
      }
    }
    inst.mounted = false;
  }

  function reconcileNode(node, parentInst, slotPath, nextChildren) {
    if (node == null || typeof node === 'boolean') return null;
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) {
      return node.map((child, idx) => reconcileNode(child, parentInst, `${slotPath}[${idx}]`, nextChildren));
    }
    if (typeof node === 'object' && 'type' in node) {
      if (typeof node.type === 'function') {
        const keyPart = node.key != null ? `k:${String(node.key)}` : `p:${slotPath}`;
        const existing = parentInst.children.get(keyPart);
        let inst;
        if (existing && existing.type === node.type && existing.key === node.key) {
          inst = existing;
        } else {
          if (existing) unmountInst(existing);
          inst = { type: node.type, key: node.key, hooks: [], children: new Map(), mounted: true };
        }
        nextChildren.set(keyPart, inst);
        const prevInst = currentInst;
        const prevIdx = hookIdx;
        currentInst = inst;
        hookIdx = 0;
        let rendered;
        try {
          rendered = inst.type(node.props ?? {});
        } finally {
          currentInst = prevInst;
          hookIdx = prevIdx;
        }
        const childMap = new Map();
        const resolved = reconcileNode(rendered, inst, '0', childMap);
        for (const [k, oldChild] of inst.children.entries()) {
          if (!childMap.has(k)) unmountInst(oldChild);
        }
        inst.children = childMap;
        return resolved;
      }
      const props = node.props ?? {};
      if (props.ref && typeof props.ref === 'object' && !props.ref.current) {
        const hostEl = Object.assign(new globalThis.HTMLElement(), {
          ownerDocument: globalThis.document,
          clientWidth: 1440,
          clientHeight: 820,
          style: {},
          dataset: {},
          isConnected: true,
          addEventListener() {},
          removeEventListener() {},
          getBoundingClientRect: () => ({ left: 0, top: 0, right: 1440, bottom: 820, width: 1440, height: 820 }),
          getClientRects: () => [{ left: 0, top: 0, right: 1440, bottom: 820, width: 1440, height: 820 }],
          querySelector: () => null,
          querySelectorAll: () => [],
          matches: () => false,
          closest: () => null,
          setAttribute() {},
          removeAttribute() {},
          getRootNode: () => globalThis.document,
          getContext: () => null,
          contains: () => false,
          focus() {},
          blur() {},
          select() {}
        });
        props.ref.current = hostEl;
      }
      const resolvedChildren = (node.children ?? []).map((child, idx) =>
        reconcileNode(child, parentInst, `${slotPath}.${idx}`, nextChildren)
      );
      return { type: node.type, props, children: resolvedChildren };
    }
    return null;
  }

  function flushEffects() {
    while (pendingEffects.length > 0) {
      const item = pendingEffects.shift();
      if (!item.inst.mounted) continue;
      if (typeof item.hook.cleanup === 'function') {
        try { item.hook.cleanup(); } catch { /* ignore */ }
        item.hook.cleanup = undefined;
      }
      const cleanup = item.fn();
      if (typeof cleanup === 'function') item.hook.cleanup = cleanup;
    }
  }

  function renderRoot() {
    const nextChildren = new Map();
    rootTree = reconcileNode(rootInst.el, rootInst, 'root', nextChildren);
    for (const [k, oldChild] of rootInst.children.entries()) {
      if (!nextChildren.has(k)) unmountInst(oldChild);
    }
    rootInst.children = nextChildren;
    flushEffects();
  }

  const React = {
    createElement(type, props, ...children) {
      const normalized = props ? { ...props } : {};
      const key = normalized.key ?? null;
      if ('key' in normalized) delete normalized.key;
      const flat = children.length === 1 ? [children[0]] : children;
      if (flat.length > 0 && normalized.children === undefined) {
        normalized.children = flat.length === 1 ? flat[0] : flat;
      }
      return { type, key, props: normalized, children: flat };
    },
    useState(initial) {
      const inst = currentInst;
      const idx = hookIdx++;
      if (!(idx in inst.hooks)) {
        inst.hooks[idx] = { value: typeof initial === 'function' ? initial() : initial };
      }
      const hook = inst.hooks[idx];
      const setState = next => {
        if (!inst.mounted) return;
        const val = typeof next === 'function' ? next(hook.value) : next;
        if (!Object.is(val, hook.value)) {
          hook.value = val;
          scheduleRender();
        }
      };
      return [hook.value, setState];
    },
    useRef(initial) {
      const inst = currentInst;
      const idx = hookIdx++;
      if (!(idx in inst.hooks)) {
        inst.hooks[idx] = { current: initial };
      }
      return inst.hooks[idx];
    },
    useEffect(fn, deps) {
      const inst = currentInst;
      const idx = hookIdx++;
      const existing = inst.hooks[idx];
      if (!existing) {
        const hook = { deps, cleanup: undefined };
        inst.hooks[idx] = hook;
        pendingEffects.push({ inst, hook, fn });
      } else if (deps === undefined || depsChanged(existing.deps, deps)) {
        existing.deps = deps;
        pendingEffects.push({ inst, hook: existing, fn });
      }
    },
    useLayoutEffect(fn, deps) {
      return React.useEffect(fn, deps);
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const inst = currentInst;
      const idx = hookIdx++;
      const value = getSnapshot();
      const existing = inst.hooks[idx];
      if (!existing) {
        const hook = { subscribe, value, unsub: undefined };
        inst.hooks[idx] = hook;
        hook.unsub = subscribe(() => {
          if (!inst.mounted) return;
          const next = getSnapshot();
          if (!Object.is(next, hook.value)) {
            hook.value = next;
            scheduleRender();
          }
        });
      } else {
        existing.value = value;
        if (existing.subscribe !== subscribe) {
          if (typeof existing.unsub === 'function') existing.unsub();
          existing.subscribe = subscribe;
          existing.unsub = subscribe(() => {
            if (!inst.mounted) return;
            const next = getSnapshot();
            if (!Object.is(next, existing.value)) {
              existing.value = next;
              scheduleRender();
            }
          });
        }
      }
      return value;
    }
  };

  function collectText(node, out = []) {
    if (node == null) return out;
    if (typeof node === 'string') { out.push(node); return out; }
    if (Array.isArray(node)) { for (const c of node) collectText(c, out); return out; }
    if (typeof node === 'object') {
      if (node.type === 'style') return out;
      for (const c of node.children ?? []) collectText(c, out);
    }
    return out;
  }

  function findNode(node, pred) {
    if (node == null || typeof node === 'string') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findNode(c, pred);
        if (hit) return hit;
      }
      return null;
    }
    if (typeof node === 'object') {
      if (pred(node)) return node;
      for (const c of node.children ?? []) {
        const hit = findNode(c, pred);
        if (hit) return hit;
      }
    }
    return null;
  }

  return {
    React,
    mount(Comp) {
      rootInst = { el: React.createElement(Comp, null), children: new Map(), hooks: [], mounted: true };
      renderRoot();
    },
    getTree: () => rootTree,
    text: () => collectText(rootTree).join(' '),
    find: pred => findNode(rootTree, pred),
    rerender: () => { if (rootInst) renderRoot(); },
    unmount() {
      if (rootInst) {
        unmountInst(rootInst);
        rootInst = null;
        rootTree = null;
      }
    }
  };
}

test('MapApp cleanly dissolves Stage B to Stage C when viewer transitions from anon to matched enterprise person', async t => {
  const mockMatchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const mockLocalStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const managedKeys = [
    'fetch', 'EventSource', 'location', 'window', 'document',
    'matchMedia', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame',
    'IntersectionObserver', 'ResizeObserver', 'MutationObserver', 'Node', 'Element', 'HTMLElement'
  ];
  const savedGlobals = managedKeys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  const streams = [];
  globalThis.location = { hash: '' };
  globalThis.matchMedia = mockMatchMedia;
  globalThis.localStorage = mockLocalStorage;
  globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
  globalThis.Node = class {};
  globalThis.Element = class extends globalThis.Node {};
  globalThis.HTMLElement = class extends globalThis.Element {};
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    addEventListener() {},
    removeEventListener() {},
    matchMedia: mockMatchMedia,
    localStorage: mockLocalStorage
  };
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    documentElement: { setAttribute() {}, style: {} }
  };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.EventSource = class extends EventTarget {
    constructor(url) { super(); this.url = url; streams.push(this); }
    close() { this.closed = true; }
    emit(data) { this.dispatchEvent(new MessageEvent(data.type, { data: JSON.stringify(data) })); }
  };

  const emptySnap = {
    schema: 'worknerve.nextgen.workspace.v1',
    version: 1,
    digest: 'stage-b-empty-v1',
    command: 'enterprise-init',
    committedAt: '2026-12-25T09:00:00Z',
    sourceRevision: 1,
    observedAt: '2026-12-25T09:00:00Z',
    businessTimeZone: 'Asia/Shanghai',
    stats: { requirements: 0, activeRequirements: 0, tasks: 0, documents: 0, people: 0, systems: 0, events: 0, evidence: 0 },
    requirements: [],
    standaloneTasks: [],
    documents: [],
    people: [],
    systems: [],
    events: [],
    evidence: [],
    agentActivities: [],
    edges: []
  };

  const populatedSnap = {
    ...structuredClone(buildBuiltinNextGenRevision(2)),
    schema: 'worknerve.nextgen.workspace.v1',
    version: 2,
    digest: 'stage-c-populated-v2',
    sourceRevision: 2
  };
  populatedSnap.requirements[0].title = '支付渠道自动切流与对账闭环';

  let synced = false;
  globalThis.fetch = async url => {
    const pathname = String(url).split('?')[0];
    if (pathname.endsWith('/__worknerve_next/workspace')) {
      return Response.json({ status: 'ok', snapshot: synced ? populatedSnap : emptySnap });
    }
    if (pathname.endsWith('/__worknerve_next/viewer')) {
      return Response.json({
        status: 'ok',
        viewer: { personId: 'P-ZHOU', binding: 'enterprise-subject', label: '周岚', nativeSession: true }
      });
    }
    if (pathname.endsWith('/__worknerve_next/mode')) {
      return Response.json({ status: 'ok', enterpriseMode: true, installed: true, workshopPluginActive: true });
    }
    if (pathname.endsWith('/__worknerve_next/adapter-layers')) {
      return Response.json({
        status: 'ok',
        enterpriseMode: true,
        consoleUrl: '/__worknerve_enterprise/console',
        layers: [],
        workshop: { installedPackageId: 'enterprise.acme.adapter', workshopPluginActive: true },
        workshopPluginActive: true
      });
    }
    if (pathname.endsWith('/__worknerve_enterprise/capabilities')) {
      return Response.json({
        ok: true,
        workshopPluginActive: true,
        installation: {
          installed: true,
          enterprise: { packageId: 'enterprise.acme.adapter', packageVersion: '1.2.0', digest: 'sha256:acme-v120' }
        },
        reachability: { 'jenkins-main': { reachable: true, statusCode: 401, endpoint: 'https://ci.acme.internal' } },
        personalAuth: [{
          sourceInstanceId: 'jenkins-main',
          label: 'Jenkins 交付构建',
          authMode: 'token',
          status: synced ? 'ready' : 'action-required'
        }],
        runtimeHealth: { sources: [{ sourceInstanceId: 'jenkins-main', status: synced ? 'fresh' : 'unknown' }], quarantinedGroups: [] }
      });
    }
    if (pathname.endsWith('/__worknerve_enterprise/overview')) {
      return Response.json({
        ok: true,
        authorized: true,
        onboarding: [{
          sourceInstanceId: 'jenkins-main',
          pluginId: 'public.jenkins',
          label: 'Jenkins 交付构建',
          authMode: 'token',
          authChannel: 'Auth-A',
          status: synced ? 'ready' : 'action-required'
        }]
      });
    }
    return Response.json({ ok: true });
  };

  const ui = createKeyedReactHarness();
  t.after(async () => {
    ui.unmount();
    await new Promise(r => setTimeout(r, 10));
    for (const [key, desc] of savedGlobals) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });

  const MapApp = createMapApp(ui.React, () => null);
  ui.mount(MapApp);
  await turn();
  await turn();

  const nextStream = streams.find(s => String(s.url).includes('/__worknerve_next/events'));
  assert.ok(nextStream, 'MapApp should open the NextGen SSE stream');

  // 1) Empty enterprise snapshot (people: []) -> viewer projects to undefined ('anon'), Stage B renders.
  nextStream.emit({
    type: 'snapshot',
    snapshot: emptySnap,
    basis: { version: 1, digest: emptySnap.digest, sourceRevision: 1, query: { kind: 'workspace' } }
  });
  await turn();
  await turn();
  await turn();

  assert.ok(ui.getTree(), 'Stage B surface must render');
  assert.ok(
    ui.find(n => n.props?.['data-empty-stage'] === 'b'),
    'Empty installed enterprise snapshot should enter Stage B'
  );
  assert.ok(
    ui.find(n => 'data-stage-b-onboarding' in (n.props ?? {})),
    'Stage B onboarding card should be visible before first sync'
  );

  // 2) Populated SSE snapshot arrives containing P-ZHOU -> viewer flips undefined -> enterprise-subject:P-ZHOU.
  // Surface must remount cleanly via viewerKey (NOT revoke/blank out) and render the synced requirement!
  synced = true;
  nextStream.emit({
    type: 'snapshot',
    snapshot: populatedSnap,
    basis: { version: 2, digest: populatedSnap.digest, sourceRevision: 2, query: { kind: 'workspace' } }
  });
  await turn();
  await turn();
  await turn();

  assert.ok(ui.getTree(), 'Stage B -> Stage C dissolve must NOT blank out / revoke Surface');
  assert.equal(ui.find(n => n.props?.['data-empty-stage'] === 'b'), null, 'Stage B empty marker must clear');
  assert.equal(ui.find(n => 'data-stage-b-onboarding' in (n.props ?? {})), null, 'Stage B card must dissolve');
  assert.ok(ui.find(n => 'data-ask-capsule' in (n.props ?? {})), 'Stage C topbar ask capsule must appear');
  assert.ok(ui.text().includes('支付渠道自动切流与对账闭环'), 'Synced requirement title must render on the map');
});

test('buildRealDataAskHints keeps concise display labels while preserving full askMap prompts', () => {
  const raw = structuredClone(buildBuiltinNextGenRevision(2));
  raw.requirements[0].id = 'PAY-2026-01';
  raw.requirements[0].title = '支付渠道自动切流与对账闭环';
  raw.requirements[0].phases[0].tasks[0].state = 'blocked';
  const view = project({ ...raw, schema: 'worknerve.nextgen.workspace.v1', version: 2, digest: 'd2' });

  const zhHints = buildRealDataAskHints(view, 'zh-CN');
  assert.equal(zhHints.length, 3);
  assert.equal(zhHints[0].prompt, '「PAY-2026-01 支付渠道自动切流与对账闭环」为什么有风险？');
  assert.ok(zhHints[0].label.includes('PAY-2026-01'), 'label should include requirement code');
  assert.ok(zhHints[0].label.endsWith('」为什么有风险？'), `label must keep question verb intact, got: ${zhHints[0].label}`);
  assert.ok(zhHints[0].label.length < zhHints[0].prompt.length, 'long title label should be compacted for 380px dropdown');

  const enHints = buildRealDataAskHints(view, 'en');
  assert.equal(enHints[0].prompt, 'Why is "PAY-2026-01 支付渠道自动切流与对账闭环" at risk?');
  assert.ok(enHints[0].label.endsWith('" at risk?'), `English label must keep question verb intact, got: ${enHints[0].label}`);
});
