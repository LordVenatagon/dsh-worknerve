import { strict as assert } from 'node:assert';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeCanonicalSnapshot } from '@worknerve/contracts/protocol';
import { createManagedBackendRuntime, decodeBackendSnapshot } from '@worknerve/dsh-plugin/backend';
import { renderRequirements } from '@worknerve/dsh-plugin/client';

const trusted = Object.freeze({ namespaceId: 'handover', workspaceId: 'synthetic', accessEpoch: 'epoch-1' });
const envelope = {
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'handover',
  workspaceId: 'synthetic',
  accessEpoch: 'epoch-1',
  revision: 42,
  generatedAt: '2026-12-12T05:00:00Z',
  coverage: [], entities: [], relations: [], bindings: [], evidence: [], assertions: [], resolutions: [], events: [], capabilities: [],
};
const unknown = { status: 'unavailable' };
const list = { capability: 'requirements.read' };

test('trusted Node consumer uses the installed package entry and rejects old epoch/shape', () => {
  const baseline = structuredClone(envelope);
  assert.deepEqual(decodeCanonicalSnapshot(envelope, trusted), { ok: true, value: baseline });
  assert.deepEqual(envelope, baseline);
  assert.deepEqual(decodeCanonicalSnapshot({ ...envelope, accessEpoch: 'epoch-0' }, trusted),
    { ok: false, failure: 'scope-mismatch' });
  assert.deepEqual(decodeCanonicalSnapshot({ ...envelope, relations: [{ subject: {} }] }, trusted),
    { ok: false, failure: 'invalid-envelope' });
  assert.deepEqual(decodeBackendSnapshot(JSON.stringify(envelope), trusted), { ok: true, value: baseline });
  assert.deepEqual(decodeBackendSnapshot(JSON.stringify(envelope), { ...trusted, workspaceId: 'other' }),
    { ok: false, error: { code: 'forbidden' } });
  assert.deepEqual(decodeBackendSnapshot('{"revision":', trusted),
    { ok: false, error: { code: 'invalid-data' } });
});

test('new consumer isolates subjects, tears down once, and rejects stale or cancelled work', async () => {
  const rows = new Map([
    ['R-101', { id: 'R-101', title: 'Synthetic A', plannedDate: '2026-12-18', privateNote: 'not a view field' }],
    ['R-102', { id: 'R-102', title: 'Synthetic B', plannedDate: '2026-12-19' }],
  ]);
  const reads = [];
  const events = [];
  const operations = new Map([['actor-A', 'R-101'], ['actor-B', 'R-102']]);
  let failAcquisition = true;
  let listIds = ['R-101', 'R-102', 'R-101'];
  const location = mkdtempSync(join(tmpdir(), 'wn-m1-handover-'));
  const runtime = createManagedBackendRuntime({
    databasePath: join(location, 'handover.sqlite'),
    ports: {
      access: { mayRead: (subject, id) => operations.get(subject) === id },
      source: {
        listIds: () => ({ ids: listIds, coverage: 'unknown' }),
        find(id) {
          reads.push(id);
          return rows.get(id);
        },
      },
      resources: [
        () => {
          events.push('first:acquire');
          return () => { events.push('first:release'); };
        },
        () => {
          if (failAcquisition) throw Error('synthetic acquire failure');
          events.push('second:acquire');
          return () => { events.push('second:release'); };
        }
      ],
    },
  });
  try {
    assert.deepEqual(await runtime.openView('actor-A').query(list), unknown);
    assert.equal(await runtime.start(), 'unavailable');
    assert.deepEqual(events, ['first:acquire', 'first:release']);
    failAcquisition = false;
    assert.deepEqual(await Promise.all([runtime.start(), runtime.start()]), ['started', 'started']);
    assert.equal(events.filter(x => x === 'second:acquire').length, 1);
    assert.equal(runtime.storageInfo().journalMode, 'wal');
    const a = runtime.openView('actor-A');
    const b = runtime.openView('actor-B');
    let disposedCloseCount = 0;
    const unsubscribe = a.onClose(() => { disposedCloseCount++; });
    unsubscribe();
    let closeCount = 0;
    b.onClose(() => { closeCount++; });
    assert.equal(await renderRequirements(a), 'R-101 Synthetic A · 2026-12-18\nCoverage unknown');
    assert.deepEqual(reads, ['R-101']);
    assert.equal(await renderRequirements(b), 'R-102 Synthetic B · 2026-12-19\nCoverage unknown');
    assert.deepEqual(await a.query({ ...list, requirementId: 'R-102', subject: 'actor-B' }), unknown);
    assert.deepEqual(await a.query({ ...list, requirementId: 'R-404' }), unknown);
    assert.deepEqual(reads, ['R-101', 'R-102']);
    assert.deepEqual(await a.query({ capability: 'requirements.write' }), { status: 'unsupported' });
    listIds = [];
    assert.deepEqual(await a.query(list), { status: 'ok', requirements: [], coverage: 'unknown' });
    const abort = new AbortController();
    const cancelled = b.query(list, abort.signal);
    abort.abort();
    assert.deepEqual(await cancelled, { status: 'cancelled' });
    const pending = b.query(list);
    assert.deepEqual(await Promise.all([runtime.close(), runtime.close()]), ['closed', 'closed']);
    assert.deepEqual(await pending, unknown);
    assert.deepEqual(events.slice(-2), ['second:release', 'first:release']);
    assert.equal(closeCount, 1);
    assert.equal(disposedCloseCount, 0);
    assert.equal(runtime.storageInfo(), undefined);
    assert.equal(await runtime.start(), 'started');
    assert.deepEqual(await b.query(list), unknown);
    listIds = ['R-101', 'R-102'];
    assert.equal(await renderRequirements(runtime.openView('actor-B')), 'R-102 Synthetic B · 2026-12-19\nCoverage unknown');
  } finally {
    await runtime.close();
    rmSync(location, { recursive: true, force: true });
  }
});

test('default trusted runtime exposes no source', async () => {
  const runtime = createManagedBackendRuntime();
  try {
    assert.equal(await runtime.start(), 'started');
    assert.deepEqual(await runtime.openView('actor-A').query(list), unknown);
  } finally {
    await runtime.close();
  }
});
