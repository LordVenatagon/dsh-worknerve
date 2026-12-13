import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { publicFixture } from '../fixtures/requirements.mjs';

const query = { capability: 'requirements.read' };
const unavailable = { status: 'unavailable' };
const binding = (subject, channel = subject) => ({ channel, subject, destination: 'screen', scope: 'demo' });

test('a synchronous restart has its full budget before old promises settle', () => {
  const runtime = createBackendRuntime({ ...publicFixture(), maxPending: 1 });
  assert.equal(runtime.start(), 'started');
  const old = runtime.openView('A').query(query);
  assert.equal(runtime.close(), 'closed');
  assert.equal(runtime.start(), 'started');
  const fresh = runtime.openView('B').query(query);
  return Promise.all([old, fresh]).then(([stale, current]) => {
    assert.deepEqual(stale, unavailable);
    assert.equal(current.requirements[0].id, 'R-102');
  }).finally(() => runtime.close());
});

for (const [name, create] of [
  ['direct', createBackendRuntime],
  ['managed', ports => createManagedBackendRuntime({ ports })],
]) {
  test(name + ' keeps the peer boundary when a bootstrap resolver disappears', async t => {
    const ports = { ...publicFixture(), authorizePeer: () => binding('A') };
    const runtime = create(ports);
    t.after(() => runtime.close());
    await runtime.start();
    const live = runtime.connectView({});
    assert.equal((await live.query(query)).status, 'ok');
    delete ports.authorizePeer;
    assert.deepEqual(await live.query(query), unavailable);
    assert.equal(runtime.connectView({}), undefined);
    assert.deepEqual(await runtime.openView('A').query(query), unavailable);
    await runtime.close();
    await runtime.start();
    assert.deepEqual(await runtime.openView('A').query(query), unavailable);
  });

  test(name + ' unsubscribes only the selected registration of a close listener', async t => {
    const runtime = create({ ...publicFixture(), authorizePeer: () => binding('A') });
    t.after(() => runtime.close());
    await runtime.start();
    const live = runtime.connectView({});
    let calls = 0;
    const increment = () => ++calls;
    const remove = live.onClose(increment);
    live.onClose(increment);
    remove();
    remove();
    live.disconnect();
    live.disconnect();
    assert.equal(calls, 1);
  });

  test(name + ' limits work before touching the source and frees capacity on cancellation', async t => {
    const fixture = publicFixture();
    let reads = 0;
    const runtime = create({
      ...fixture, maxPending: 1,
      source: { ...fixture.source, find(id) { reads++; return fixture.source.find(id); } }
    });
    t.after(() => runtime.close());
    assert.equal(await runtime.start(), 'started');
    const a = runtime.openView('A');
    const b = runtime.openView('B');
    const controller = new AbortController();
    const first = a.query(query, controller.signal);
    const denied = b.query(query);
    controller.abort();
    const next = b.query(query);
    assert.deepEqual(await denied, unavailable);
    assert.deepEqual(await first, { status: 'cancelled' });
    assert.equal((await next).requirements[0].id, 'R-102');
    assert.equal(reads, 1);
  });

  test(name + ' rechecks the admitted peer, route and generation at the actual handoff', async t => {
    const a = {}, b = {}, replacement = {}, hidden = {};
    const peers = new WeakMap([[a, binding('A')], [replacement, binding('A')], [b, binding('B')],
      [hidden, { ...binding('A'), destination: 'external' }]]);
    const fixture = publicFixture();
    let duringRead;
    const runtime = create({
      ...fixture, maxPending: 2,
      access: { mayRead(subject, id, context) {
        return context?.destination === 'screen' && context.scope === 'demo' && fixture.access.mayRead(subject, id);
      } },
      authorizePeer(peer) {
        const grant = peers.get(peer);
        return grant?.destination === 'screen' ? grant : undefined;
      },
      source: { ...fixture.source, find(id) {
        if (duringRead) {
          const replace = duringRead;
          duringRead = undefined;
          replace();
          return { ...fixture.source.find(id), title: 'obsolete payload' };
        }
        return fixture.source.find(id);
      } }
    });
    t.after(() => runtime.close());
    assert.equal(runtime.connectView(a), undefined);
    assert.equal(await runtime.start(), 'started');
    assert.equal(runtime.connectView(hidden), undefined);
    assert.equal(runtime.connectView(binding('A')), undefined);
    const restricted = {};
    peers.set(restricted, { ...binding('A', 'restricted'), scope: 'different' });
    const limited = runtime.connectView(restricted);
    assert.deepEqual(await limited.query({ ...query, requirementId: 'R-101' }), unavailable);
    limited.disconnect();
    assert.deepEqual(await runtime.openView('A').query(query), unavailable);
    const old = runtime.connectView(a);
    const other = runtime.connectView(b);
    const original = await old.query({ ...query, subject: 'B', destination: 'external', scope: 'other' });
    assert.deepEqual(original.requirements.map(row => row.id), ['R-101']);
    let closed = 0;
    old.onClose(() => ++closed);
    let fresh;
    duringRead = () => { fresh = runtime.connectView(replacement); };
    assert.deepEqual(await old.query(query), unavailable);
    old.disconnect();
    assert.equal(closed, 1);
    assert.deepEqual(await old.query(query), unavailable);
    assert.equal((await fresh.query(query)).requirements[0].title, 'Release preparation');
    const x = fresh.query(query);
    const y = fresh.query(query);
    const overflow = other.query(query);
    fresh.disconnect();
    const stillActive = other.query(query);
    assert.deepEqual(await Promise.all([x, y, overflow]), [unavailable, unavailable, unavailable]);
    assert.equal((await stillActive).requirements[0].id, 'R-102');
    duringRead = () => { peers.get(b).scope = 'new-scope'; };
    assert.deepEqual(await other.query(query), unavailable);
    peers.get(b).scope = 'demo';
    assert.deepEqual(await other.query(query), unavailable);
    const live = runtime.connectView(b);
    const pending = live.query(query);
    peers.delete(b);
    assert.deepEqual(await pending, unavailable);
    assert.equal(await runtime.close(), 'closed');
    assert.equal(await runtime.start(), 'started');
    peers.set(b, binding('B'));
    assert.deepEqual(await live.query(query), unavailable);
    assert.equal((await runtime.connectView(b).query(query)).status, 'ok');
  });
}

test('managed rollback drains async resources in reverse before retry', async () => {
  const events = [];
  let fail = true;
  const runtime = createManagedBackendRuntime({ ports: {
    ...publicFixture(),
    resources: [
      () => () => { events.push('first'); },
      () => async () => { await Promise.resolve(); events.push('second'); },
      () => { if (fail) throw Error('acquire'); return () => {}; }
    ]
  } });
  assert.equal(await runtime.start(), 'unavailable');
  assert.deepEqual(events, ['second', 'first']);
  fail = false;
  assert.equal(await runtime.start(), 'started');
  assert.equal(await runtime.close(), 'closed');
  assert.deepEqual(events, ['second', 'first', 'second', 'first']);
});

test('rejected finalizers fence the runtime and remaining resources are still released', async () => {
  let released = false;
  const runtime = createManagedBackendRuntime({ ports: {
    ...publicFixture(),
    resources: [() => () => { released = true; }, () => async () => { throw Error('release'); }]
  } });
  assert.equal(await runtime.start(), 'started');
  assert.equal(await runtime.close(), 'unavailable');
  assert.equal(released, true);
  assert.equal(await runtime.start(), 'unavailable');
});

test('closing from inside acquisition never reports a completed shutdown', () => {
  let nested;
  const runtime = createBackendRuntime({ ...publicFixture(), resources: [() => {
    nested = runtime.close();
    return () => { throw Error('release'); };
  }] });
  assert.equal(runtime.start(), 'unavailable');
  assert.equal(nested, 'unavailable');
  assert.equal(runtime.close(), 'unavailable');
});
