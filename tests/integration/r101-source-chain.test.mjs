import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  createBuiltinSyntheticRequirementsSource,
  createHttpSyntheticRequirementsSource,
  createManagedBackendRuntime,
  readRequirementReadUnit
} from '@worknerve/dsh-plugin/backend';

const capability = 'workbench.timeline.read';
const requirementId = 'R-101';
const unavailable = { status: 'unavailable' };

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-source-chain-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return path;
}

async function waitFor(predicate, timeoutMs = 1500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for observed source update');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function startSource(t, updates) {
  let index = 0;
  let requests = 0;
  let active = updates[0];
  let fail = false;
  const server = createServer((incoming, response) => {
    requests += 1;
    const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/requirements') { response.writeHead(404).end(); return; }
    if (fail) { response.writeHead(500).end('synthetic source failed'); return; }
    const page = Number(url.searchParams.get('page'));
    if (page === 1) active = updates[Math.min(index, updates.length - 1)];
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({
      page, totalPages: 2, requirementId, plannedDate: active.plannedDate,
      coverage: 'complete', revision: active.revision, complete: true,
      items: [{ requirementId, plannedDate: active.plannedDate }],
      occurrence: active.occurrence
    }));
    if (page === 2) index += 1;
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  t.after(() => new Promise(resolve => server.close(() => resolve())));
  return {
    url: 'http://127.0.0.1:' + address.port + '/requirements',
    requests: () => requests,
    setFailing(value) { fail = value; }
  };
}

const updateOne = {
  plannedDate: '2026-12-20', revision: 7,
  occurrence: {
    occurredAt: '2026-12-15T02:30:00Z',
    basis: {
      id: 'SRC-R101-01', label: 'Loopback source reschedule 1', observedAt: '2026-12-15T02:30:05Z',
      source: 'synthetic-loopback-requirements', version: 1
    }
  }
};
const updateTwo = {
  plannedDate: '2026-12-22', revision: 8,
  occurrence: {
    occurredAt: '2026-12-15T06:45:00Z',
    basis: {
      id: 'SRC-R101-02', label: 'Loopback source reschedule 2', observedAt: '2026-12-15T06:45:05Z',
      source: 'synthetic-loopback-requirements', version: 2
    }
  }
};

test('formal R-101 source chain: loopback two-page source -> product adapter/read-unit -> atomic commit persists occurredAt and basis -> timeline query/observe/reopen consume the same facts', async t => {
  const path = scratch(t);
  const source = await startSource(t, [updateOne, updateTwo]);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  try {
    const store = runtime.r101();
    const view = runtime.openView('A');
    const events = [];
    const handle = view.observe({ capability, lifecycle: 'active' }, { onEvent: event => events.push(event) });
    assert.equal(handle.active(), true);
    assert.equal(events.length, 1);
    const initial = events[0].snapshot;
    assert.equal(initial.result.items[0].schedule.changes.length, 0);

    // Update 1: two real HTTP page reads through the product synthetic adapter.
    const reader = createHttpSyntheticRequirementsSource(source.url);
    const mappedOne = await readRequirementReadUnit(reader);
    assert.equal(mappedOne.status, 'ok');
    assert.equal(mappedOne.pages.length, 2);
    assert.equal(source.requests(), 2);
    assert.deepEqual((mappedOne.pages[0]).occurrence, updateOne.occurrence);
    const appliedOne = store.applyReadUnit({
      command: 'source-chain-1', digest: 'source-chain-d1', expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: mappedOne
    });
    assert.equal(appliedOne.status, 'ok');
    assert.equal(appliedOne.replayed, false);
    await waitFor(() => events.filter(event => event.type === 'snapshot').length === 2);
    const afterOne = events.filter(event => event.type === 'snapshot').at(-1).snapshot;
    assert.notEqual(afterOne.basis.version, initial.basis.version);
    assert.deepEqual(afterOne.result.items[0].schedule, {
      original: '2026-12-18', current: '2026-12-20', rescheduled: true,
      coverage: 'complete', changes: [{
        prior: '2026-12-18', next: '2026-12-20', occurredAt: updateOne.occurrence.occurredAt,
        basis: updateOne.occurrence.basis
      }]
    });
    assert.equal(afterOne.result.items[0].quality.coverage, 'complete');
    assert.deepEqual(await view.query({ capability }), afterOne.result);

    // Update 2: the external loopback source advances to 12-22 with its own basis.
    const mappedTwo = await readRequirementReadUnit(createHttpSyntheticRequirementsSource(source.url));
    assert.equal(mappedTwo.status, 'ok');
    assert.equal(source.requests(), 4);
    const appliedTwo = store.applyReadUnit({
      command: 'source-chain-2', digest: 'source-chain-d2', expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: mappedTwo
    });
    assert.equal(appliedTwo.status, 'ok');
    await waitFor(() => events.filter(event => event.type === 'snapshot').length === 3);
    const afterTwo = events.filter(event => event.type === 'snapshot').at(-1).snapshot;
    assert.equal(afterTwo.result.items[0].schedule.original, '2026-12-18');
    assert.equal(afterTwo.result.items[0].schedule.current, '2026-12-22');
    assert.deepEqual(afterTwo.result.items[0].schedule.changes, [
      { prior: '2026-12-18', next: '2026-12-20', occurredAt: updateOne.occurrence.occurredAt, basis: updateOne.occurrence.basis },
      { prior: '2026-12-20', next: '2026-12-22', occurredAt: updateTwo.occurrence.occurredAt, basis: updateTwo.occurrence.basis }
    ]);
    assert.deepEqual(afterTwo.result.items[0].evidence, afterOne.result.items[0].evidence);
    assert.equal(afterTwo.result.items[0].quality.coverage, 'complete');

    // Legacy M2 read shape remains date-only occurrences and reflects both commits.
    assert.deepEqual(await runtime.r101View('A').query({ capability: 'requirements.read' }), {
      status: 'ok', requirements: [{ id: requirementId, title: 'Release preparation', plannedDate: '2026-12-22' }],
      coverage: 'complete'
    });
    // Exact read-unit replay is idempotent; changed occurrence/basis under the same command conflicts.
    assert.equal(store.applyReadUnit({
      command: 'source-chain-1', digest: 'source-chain-d1', expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: mappedOne
    }).replayed, true);
    const tampered = structuredClone(mappedOne);
    tampered.pages[0].occurrence.basis.id = 'SRC-R101-OTHER';
    tampered.pages[1].occurrence.basis.id = 'SRC-R101-OTHER';
    assert.deepEqual(store.applyReadUnit({
      command: 'source-chain-1', digest: 'source-chain-d1', expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: tampered
    }), { status: 'conflict' });
    handle.cancel();
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // Reopen the same SQLite/WAL database: occurrence instants and source basis persist.
  const reopened = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await reopened.start(), 'started');
  try {
    const result = await reopened.openView('A').query({ capability, requirementId });
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.items[0].schedule.changes, [
      { prior: '2026-12-18', next: '2026-12-20', occurredAt: updateOne.occurrence.occurredAt, basis: updateOne.occurrence.basis },
      { prior: '2026-12-20', next: '2026-12-22', occurredAt: updateTwo.occurrence.occurredAt, basis: updateTwo.occurrence.basis }
    ]);
    assert.equal(result.items[0].schedule.current, '2026-12-22');
  } finally {
    assert.equal(await reopened.close(), 'closed');
  }
});

test('formal read-unit validation keeps legacy minimal pages compatible and fails closed on malformed occurrence metadata, source failure or unauthorized subject with zero side effects', async t => {
  const path = scratch(t);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  try {
    const store = runtime.r101();
    // Built-in synthetic provider is also just an external source -> mapped read unit.
    const builtin = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
      date: '2026-12-26', occurredAt: '2026-12-16T01:00:00Z'
    }));
    assert.equal(builtin.status, 'ok');
    assert.equal(builtin.pages[0].occurrence.basis.source, 'worknerve-synthetic-requirements');

    // Malformed occurrence metadata variants must be rejected by the owner with no mutation.
    const valid = () => ({
      status: 'ok',
      pages: [1, 2].map(page => ({
        page, totalPages: 2, requirementId, plannedDate: '2026-12-20', coverage: 'complete',
        revision: 7, complete: true, items: [{ requirementId, plannedDate: '2026-12-20' }],
        occurrence: {
          occurredAt: '2026-12-15T02:30:00Z',
          basis: { id: 'SRC-1', label: 'Source basis', observedAt: '2026-12-15T02:30:05Z', source: 'synthetic', version: 1 }
        }
      }))
    });
    const cases = [];
    let unit = valid(); unit.pages[1].occurrence.occurredAt = '2026-12-15T06:45:00Z'; cases.push(['mismatched occurredAt across pages', unit]);
    unit = valid(); delete unit.pages[1].occurrence; cases.push(['occurrence missing on one page', unit]);
    unit = valid(); unit.pages[0].occurrence.occurredAt = '2026-12-15 02:30'; unit.pages[1].occurrence.occurredAt = '2026-12-15 02:30'; cases.push(['instant without offset', unit]);
    unit = valid(); unit.pages[0].occurrence.basis.extra = 'x'; unit.pages[1].occurrence.basis.extra = 'x'; cases.push(['unknown basis field', unit]);
    unit = valid(); unit.pages[0].occurrence.basis.version = -1; unit.pages[1].occurrence.basis.version = -1; cases.push(['negative basis version', unit]);
    unit = valid(); unit.pages[0].occurrence = { basis: { id: 'SRC-1' } }; unit.pages[1].occurrence = { basis: { id: 'SRC-1' } }; cases.push(['basis missing label', unit]);
    for (const [label, badUnit] of cases) {
      assert.deepEqual(store.applyReadUnit({
        command: 'bad-' + label, digest: 'bad-' + label, expectedEpoch: 1,
        subject: 'A', requirementId, readUnit: badUnit
      }), { status: 'invalid' }, label);
    }
    // Unauthorized subject and stale epoch do not commit.
    assert.deepEqual(store.applyReadUnit({
      command: 'unauth', digest: 'unauth', expectedEpoch: 1, subject: 'B', requirementId, readUnit: valid()
    }), unavailable);
    assert.deepEqual(store.applyReadUnit({
      command: 'stale', digest: 'stale', expectedEpoch: 9, subject: 'A', requirementId, readUnit: valid()
    }), { status: 'stale-epoch' });

    // Source failure maps to unavailable and does not advance the store.
    const failing = await startSource(t, [updateOne]);
    failing.setFailing(true);
    assert.deepEqual(await readRequirementReadUnit(createHttpSyntheticRequirementsSource(failing.url)), { status: 'unavailable' });
    const afterFailures = await runtime.openView('A').query({ capability, requirementId });
    assert.equal(afterFailures.status, 'ok');
    assert.equal(afterFailures.items[0].schedule.original, '2026-12-18');
    assert.equal(afterFailures.items[0].schedule.current, '2026-12-18');
    assert.deepEqual(afterFailures.items[0].schedule.changes, []);
    assert.equal(afterFailures.items[0].quality.coverage, 'unknown');
    assert.deepEqual(afterFailures.items[0].nextNode,
      { id: 'R-101-P3', label: 'Verification', plannedDate: '2026-12-20' });
    assert.equal(afterFailures.coverage, 'unknown');

    // Legacy minimal read-unit pages (no occurrence object) remain accepted and commit date-only.
    const legacy = {
      status: 'ok',
      pages: [1, 2].map(page => ({
        page, totalPages: 2, requirementId, plannedDate: '2026-12-24', coverage: 'complete',
        revision: 7, complete: true, items: [{ requirementId, plannedDate: '2026-12-24' }]
      }))
    };
    assert.equal(store.applyReadUnit({
      command: 'legacy-unit', digest: 'legacy-unit-d', expectedEpoch: 1, subject: 'A', requirementId, readUnit: legacy
    }).status, 'ok');
    const legacyTimeline = await runtime.openView('A').query({ capability, requirementId });
    assert.deepEqual(legacyTimeline.items[0].schedule.changes, [{ prior: '2026-12-18', next: '2026-12-24' }]);
    assert.equal('occurredAt' in legacyTimeline.items[0].schedule.changes[0], false);
    assert.equal('basis' in legacyTimeline.items[0].schedule.changes[0], false);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
