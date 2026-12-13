// Run explicitly from the built product checkout. No fixtures from the build under review.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const fromProduct = createRequire(resolve('package.json'));
const backend = await import(pathToFileURL(fromProduct.resolve('@worknerve/dsh-plugin/backend')));
const client = await import(pathToFileURL(fromProduct.resolve('@worknerve/dsh-plugin/client')));
console.log('Product checkout', execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
const request = { capability: 'requirements.read' };

function ports(resources = [], onRead = () => {}) {
  return {
    resources,
    access: { mayRead: (actor, id) => (actor === 'A' && id === 'R-101') || (actor === 'B' && id === 'R-102') },
    source: {
      listIds: () => ({ ids: ['R-101', 'R-102'], coverage: 'unknown' }),
      find(id) {
        onRead(id);
        return { id, title: id === 'R-101' ? 'First' : 'Second', plannedDate: '2026-12-18', extra: 'internal' };
      },
    },
  };
}

test('J04 B.1: authorized read reaches the client, restart invalidates the old handle', async () => {
  const runtime = backend.createManagedBackendRuntime({ ports: ports() });
  try {
    assert.equal(await runtime.start(), 'started');
    const a = runtime.openView('A');
    assert.equal(await client.renderRequirements(a), 'R-101 First · 2026-12-18\nCoverage unknown');
    assert.equal(await client.renderRequirements(runtime.openView('B')), 'R-102 Second · 2026-12-18\nCoverage unknown');
    for (const id of ['R-102', 'R-absent']) {
      assert.deepEqual(await a.query({ ...request, requirementId: id }), { status: 'unavailable' });
    }
    assert.equal(await runtime.close(), 'closed');
    assert.equal(await runtime.start(), 'started');
    assert.deepEqual(await a.query(request), { status: 'unavailable' });
    assert.equal((await runtime.openView('A').query(request)).status, 'ok');
  } finally {
    await runtime.close();
  }
});

test('J04 B.1: reentrant close cannot announce success before failed synchronous cleanup', t => {
  let nested;
  const runtime = backend.createBackendRuntime(ports([() => () => {
    nested = runtime.close();
    throw new Error('synthetic release failure');
  }]));
  assert.equal(runtime.start(), 'started');
  const outer = runtime.close();
  const restart = runtime.start();
  t.diagnostic(JSON.stringify({ nested, outer, restart }));
  assert.equal(outer, 'unavailable');
  assert.equal(restart, 'unavailable');
  assert.notEqual(nested, 'closed');
});

test('J04 B.0: completion of close must not precede actual resource release', { timeout: 5000 }, async t => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const events = [];
  let held = 0;
  const acquire = () => {
    events.push('acquire');
    ++held;
    return async () => {
      events.push('releasing');
      entered.resolve();
      await gate.promise;
      --held;
      events.push('released');
    };
  };
  const runtime = backend.createManagedBackendRuntime({ ports: ports([acquire]) });
  try {
    assert.equal(await runtime.start(), 'started');
    const closing = runtime.close().then(status => ({ status, held }));
    await entered.promise;
    const early = await Promise.race([closing, new Promise(resolve => setImmediate(resolve))]);
    if (early?.status === 'closed' && early.held !== 0) {
      t.diagnostic(JSON.stringify({ early, restart: await runtime.start(), held, events }));
    }
    gate.resolve();
    const result = await closing;
    assert.ok(result.status !== 'closed' || result.held === 0, 'closed while a previous resource is still held');
  } finally {
    gate.resolve();
    await runtime.close();
  }
});

test('DD01: reject a fractional wire revision even if Number rounds it to an integer', () => {
  const trusted = { namespaceId: 'sample', workspaceId: 'local', accessEpoch: 'e1' };
  const envelope = {
    ...trusted, protocolVersion: '1.0.0-rc.2', generatedAt: '2026-12-12T05:00:00Z',
    coverage: [], entities: [], relations: [], bindings: [], evidence: [],
    assertions: [], resolutions: [], events: [], capabilities: [],
  };
  const decode = token => backend.decodeBackendSnapshot(
    JSON.stringify(envelope).slice(0, -1) + ',"revision":' + token + '}', trusted);
  for (const valid of ['2', '2.0', '4.2e1', '9007199254740991']) assert.equal(decode(valid).ok, true);
  assert.equal(decode('2.5').ok, false);
  assert.equal(decode('9007199254740992').ok, false);
  assert.equal(decode('2.00000000000000001').ok, false);
});

// A finite burst alone cannot establish or disprove a bound. Inspect admission and overflow separately.
for (const managed of [false, true]) {
  let reads = 0;
  const p = ports([], () => ++reads);
  const runtime = managed ? backend.createManagedBackendRuntime({ ports: p }) : backend.createBackendRuntime(p);
  try {
    assert.equal(await runtime.start(), 'started');
    const view = runtime.openView('A');
    const pending = Array.from({ length: 10000 }, () => view.query(request));
    const beforeAwait = reads;
    const counts = {};
    for (const { status } of await Promise.all(pending)) counts[status] = (counts[status] ?? 0) + 1;
    console.log('DD09 observation', { managed, beforeAwait, reads, counts });
  } finally {
    await runtime.close();
  }
}
