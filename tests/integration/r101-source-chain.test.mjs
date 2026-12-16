import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  canonicalReadUnitText,
  createBuiltinSyntheticRequirementsSource,
  createHttpSyntheticRequirementsSource,
  createManagedBackendRuntime,
  readRequirementReadUnit,
  sourceCommandIdentity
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

test('F-109-01: content-addressed trusted source command survives Host restart; first post-restart updates commit in order without conflict and same-observation retry is exact replay without duplicate event', async t => {
  const path = scratch(t);
  const mapped = [];
  for (const [date, occurredAt, id, observedAt, version] of [
    ['2026-12-20', '2026-12-15T02:30:00Z', 'PROBE-1', '2026-12-15T02:30:05Z', 1],
    ['2026-12-22', '2026-12-15T06:45:00Z', 'PROBE-2', '2026-12-15T06:45:05Z', 2],
    ['2026-12-24', '2026-12-16T02:30:00Z', 'PROBE-3', '2026-12-16T02:30:05Z', 3],
    ['2026-12-26', '2026-12-16T06:45:00Z', 'PROBE-4', '2026-12-16T06:45:05Z', 4]
  ]) {
    const unit = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
      date, occurredAt, revision: version + 6,
      basis: { id, label: 'Synthetic source update ' + id, observedAt, source: 'synthetic-restart-source', version }
    }));
    assert.equal(unit.status, 'ok');
    mapped.push(unit);
  }
  const identities = await Promise.all(mapped.map(unit => sourceCommandIdentity(unit.pages)));
  // Deterministic across calls, distinct for each source observation/version.
  assert.deepEqual(await sourceCommandIdentity(mapped[2].pages), identities[2]);
  assert.equal(new Set(identities.map(identity => identity.command)).size, 4);
  assert.match(identities[0].command, /^dsh-workbench-source:[0-9a-f]{64}$/);

  const first = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await first.start(), 'started');
  try {
    const store = first.r101();
    for (const index of [0, 1]) {
      const applied = store.applyReadUnit({
        command: identities[index].command, digest: identities[index].digest,
        expectedEpoch: 1, subject: 'A', requirementId, readUnit: mapped[index]
      });
      assert.equal(applied.status, 'ok');
      assert.equal(applied.replayed, false);
    }
    const beforeRestart = await first.openView('A').query({ capability, requirementId });
    assert.equal(beforeRestart.items[0].schedule.current, '2026-12-22');
    assert.deepEqual(beforeRestart.items[0].schedule.changes.map(change => change.basis.id), ['PROBE-1', 'PROBE-2']);
  } finally {
    assert.equal(await first.close(), 'closed');
  }

  // Real restart: same SQLite/WAL receipts persist; new runtime has no local
  // source command counter. Same-observation retry is an exact idempotent replay.
  const second = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await second.start(), 'started');
  try {
    const store = second.r101();
    const view = second.openView('A');
    const events = [];
    const handle = view.observe({ capability, lifecycle: 'active' }, { onEvent: event => events.push(event) });
    assert.equal(handle.active(), true);
    assert.equal(events.length, 1);
    const retry = store.applyReadUnit({
      command: identities[1].command, digest: identities[1].digest,
      expectedEpoch: 1, subject: 'A', requirementId, readUnit: mapped[1]
    });
    assert.equal(retry.status, 'ok');
    assert.equal(retry.replayed, true);
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(events.length, 1, 'exact replay of committed source observation must not emit another event');
    const afterRetry = await view.query({ capability, requirementId });
    assert.equal(afterRetry.items[0].schedule.changes.length, 2);
    assert.deepEqual(afterRetry.items[0].schedule.changes.map(change => change.basis.id), ['PROBE-1', 'PROBE-2']);

    // First post-restart source observations commit on their first request, in
    // order, with no conflict and no skipped intermediate update.
    const appliedThree = store.applyReadUnit({
      command: identities[2].command, digest: identities[2].digest,
      expectedEpoch: 1, subject: 'A', requirementId, readUnit: mapped[2]
    });
    assert.equal(appliedThree.status, 'ok');
    assert.equal(appliedThree.replayed, false);
    await waitFor(() => events.filter(event => event.type === 'snapshot').length === 2);
    const appliedFour = store.applyReadUnit({
      command: identities[3].command, digest: identities[3].digest,
      expectedEpoch: 1, subject: 'A', requirementId, readUnit: mapped[3]
    });
    assert.equal(appliedFour.status, 'ok');
    assert.equal(appliedFour.replayed, false);
    await waitFor(() => events.filter(event => event.type === 'snapshot').length === 3);
    const final = await view.query({ capability, requirementId });
    assert.equal(final.items[0].schedule.original, '2026-12-18');
    assert.equal(final.items[0].schedule.current, '2026-12-26');
    assert.deepEqual(final.items[0].schedule.changes, [
      { prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z', basis: { id: 'PROBE-1', label: 'Synthetic source update PROBE-1', observedAt: '2026-12-15T02:30:05Z', source: 'synthetic-restart-source', version: 1 } },
      { prior: '2026-12-20', next: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z', basis: { id: 'PROBE-2', label: 'Synthetic source update PROBE-2', observedAt: '2026-12-15T06:45:05Z', source: 'synthetic-restart-source', version: 2 } },
      { prior: '2026-12-22', next: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z', basis: { id: 'PROBE-3', label: 'Synthetic source update PROBE-3', observedAt: '2026-12-16T02:30:05Z', source: 'synthetic-restart-source', version: 3 } },
      { prior: '2026-12-24', next: '2026-12-26', occurredAt: '2026-12-16T06:45:00Z', basis: { id: 'PROBE-4', label: 'Synthetic source update PROBE-4', observedAt: '2026-12-16T06:45:05Z', source: 'synthetic-restart-source', version: 4 } }
    ]);
    // Same observation retry after later commits still replays the original receipt.
    const retryAfter = store.applyReadUnit({
      command: identities[2].command, digest: identities[2].digest,
      expectedEpoch: 1, subject: 'A', requirementId, readUnit: mapped[2]
    });
    assert.equal(retryAfter.status, 'ok');
    assert.equal(retryAfter.replayed, true);
    assert.equal((await view.query({ capability, requirementId })).items[0].schedule.changes.length, 4);
    handle.cancel();
  } finally {
    assert.equal(await second.close(), 'closed');
  }
});

test('F-109-02: canonical identity ignores nested object key order/JSON whitespace, preserves array order and unknown fields; reordered retry of an old committed observation is idempotent and never reverts current plan', async t => {
  const path = scratch(t);
  const updates = [];
  for (const [date, occurredAt, id, version] of [
    ['2026-12-20', '2026-12-15T02:30:00Z', 'CANON-1', 1],
    ['2026-12-22', '2026-12-15T06:45:00Z', 'CANON-2', 2],
    ['2026-12-24', '2026-12-16T02:30:00Z', 'CANON-3', 3],
    ['2026-12-26', '2026-12-16T06:45:00Z', 'CANON-4', 4]
  ]) {
    const mapped = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
      date, occurredAt, revision: version + 6,
      basis: { id, label: 'Canonical source update ' + id, observedAt: occurredAt, source: 'synthetic-canonical-source', version }
    }));
    assert.equal(mapped.status, 'ok');
    updates.push(mapped);
  }
  const reverseKeys = value => {
    if (Array.isArray(value)) return value.map(reverseKeys);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).reverse().map(key => [key, reverseKeys(value[key])]));
  };
  const originalIdentity = await sourceCommandIdentity(updates[0].pages);
  // Semantically identical pages: every object key order reversed recursively
  // (including occurrence: basis before occurredAt; basis fields reversed).
  const reorderedOne = reverseKeys(updates[0].pages);
  const reorderedIdentity = await sourceCommandIdentity(reorderedOne);
  assert.deepEqual(reorderedIdentity, originalIdentity);
  assert.equal(canonicalReadUnitText(reorderedOne), canonicalReadUnitText(updates[0].pages));
  assert.equal(reorderedIdentity.command, originalIdentity.command);
  assert.equal(reorderedIdentity.digest, originalIdentity.digest);
  // JSON whitespace is gone after HTTP JSON parsing; canonical output is also stable from raw roundtrip.
  const whitespaceRoundtrip = JSON.parse(JSON.stringify(updates[0].pages, null, 2));
  assert.deepEqual(await sourceCommandIdentity(whitespaceRoundtrip), originalIdentity);
  // Arrays remain ordered: reversing the page array or item array changes identity.
  assert.notEqual((await sourceCommandIdentity([...updates[0].pages].reverse())).command, originalIdentity.command);
  // Unknown fields are preserved in canonical input (not dropped to bypass strict store validation).
  const withUnknown = structuredClone(updates[0].pages);
  withUnknown[0].occurrence.basis.unknownVendorField = 'keep-me';
  withUnknown[1].occurrence.basis.unknownVendorField = 'keep-me';
  const unknownText = canonicalReadUnitText(withUnknown);
  assert.ok(unknownText.includes('"unknownVendorField":"keep-me"'));
  assert.notEqual((await sourceCommandIdentity(withUnknown)).command, originalIdentity.command);

  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  try {
    const store = runtime.r101();
    for (const mapped of updates) {
      const identity = await sourceCommandIdentity(mapped.pages);
      const applied = store.applyReadUnit({
        command: identity.command, digest: identity.digest, expectedEpoch: 1,
        subject: 'A', requirementId, readUnit: mapped
      });
      assert.equal(applied.status, 'ok');
      assert.equal(applied.replayed, false);
    }
    // Unknown-field variant is still rejected by the trusted store (identity preserves it, validation rejects it).
    assert.deepEqual(store.applyReadUnit({
      command: (await sourceCommandIdentity(withUnknown)).command,
      digest: (await sourceCommandIdentity(withUnknown)).digest,
      expectedEpoch: 1, subject: 'A', requirementId, readUnit: { status: 'ok', pages: withUnknown }
    }), { status: 'invalid' });
    const view = runtime.openView('A');
    const before = await view.query({ capability, requirementId });
    assert.equal(before.items[0].schedule.current, '2026-12-26');
    assert.equal(before.items[0].schedule.changes.length, 4);
    const events = [];
    const handle = view.observe({ capability, lifecycle: 'active' }, { onEvent: event => events.push(event) });
    assert.equal(events.length, 1);
    const beforeVersion = events[0].snapshot.basis.version;
    const result = store.applyReadUnit({
      command: reorderedIdentity.command, digest: reorderedIdentity.digest, expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: { status: 'ok', pages: reorderedOne }
    });
    assert.equal(result.status, 'ok');
    assert.equal(result.replayed, true);
    await new Promise(resolve => setTimeout(resolve, 50));
    // No new event, no version change, no reverted current plan, no duplicate history.
    assert.equal(events.length, 1);
    assert.equal(handle.active(), true);
    const after = await view.query({ capability, requirementId });
    assert.equal(after.version, before.version);
    assert.equal(after.items[0].schedule.current, '2026-12-26');
    assert.equal(after.items[0].schedule.changes.length, 4);
    assert.deepEqual(after.items[0].schedule.changes.map(change => change.next),
      ['2026-12-20', '2026-12-22', '2026-12-24', '2026-12-26']);
    assert.deepEqual(after.items[0].schedule.changes.map(change => change.basis.id),
      ['CANON-1', 'CANON-2', 'CANON-3', 'CANON-4']);
    handle.cancel();
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('durable R-101 sourced-revision watermark: stricter source observations advance atomically and persist; equal/lower new observations are stale with zero side effects; exact old replays remain idempotent; legacy minimal units stay compatible', async t => {
  const path = scratch(t);
  const makeUnit = async (date, occurredAt, id, revision) => {
    const mapped = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
      date, occurredAt, revision,
      basis: { id, label: 'Watermark source ' + id, observedAt: occurredAt, source: 'synthetic-watermark-source', version: revision }
    }));
    assert.equal(mapped.status, 'ok');
    assert.equal(mapped.pages[0].revision, revision);
    assert.equal(mapped.pages[1].revision, revision);
    return mapped;
  };
  // Built-in provider revisions are monotonic across the built-in update sequence.
  const builtinSequence = [];
  for (const [date, occurredAt, version] of [
    ['2026-12-20', '2026-12-15T02:30:00Z', 7],
    ['2026-12-22', '2026-12-15T06:45:00Z', 8],
    ['2026-12-24', '2026-12-16T02:30:00Z', 9],
    ['2026-12-26', '2026-12-16T06:45:00Z', 10]
  ]) {
    const mapped = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
      date, occurredAt, revision: version
    }));
    assert.equal(mapped.status, 'ok');
    builtinSequence.push(mapped.pages[0].revision);
  }
  assert.deepEqual(builtinSequence, [7, 8, 9, 10]);

  const first = await makeUnit('2026-12-20', '2026-12-15T02:30:00Z', 'W-1', 7);
  const staleSame = await makeUnit('2026-12-21', '2026-12-15T03:00:00Z', 'W-STALE-7', 7);
  const staleLower = await makeUnit('2026-12-22', '2026-12-15T03:10:00Z', 'W-STALE-6', 6);
  const higher = await makeUnit('2026-12-22', '2026-12-15T06:45:00Z', 'W-2', 8);
  const invalidHigher = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
    date: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z', revision: 9,
    basis: { id: 'W-BAD', label: 'Bad', observedAt: '2026-12-16T02:30:05Z', source: 'synthetic-watermark-source', version: 9, extra: 'unknown' }
  }));
  const validNine = await makeUnit('2026-12-24', '2026-12-16T02:30:00Z', 'W-3', 9);
  const invalidSameDate = await makeUnit('2026-12-24', '2026-12-16T03:00:00Z', 'W-SAME-DATE', 10);
  const validTen = await makeUnit('2026-12-26', '2026-12-16T06:45:00Z', 'W-4', 10);

  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  try {
    const store = runtime.r101();
    const view = runtime.openView('A');
    const events = [];
    const handle = view.observe({ capability, lifecycle: 'active' }, { onEvent: event => events.push(event) });
    const apply = async mapped => {
      const identity = await sourceCommandIdentity(mapped.pages);
      return store.applyReadUnit({
        command: identity.command, digest: identity.digest, expectedEpoch: 1,
        subject: 'A', requirementId, readUnit: mapped
      });
    };
    const firstResult = await apply(first);
    assert.equal(firstResult.status, 'ok');
    assert.equal(firstResult.replayed, false);
    await waitFor(() => events.filter(event => event.type === 'snapshot').length === 2);
    const snapshotAfterFirst = events.filter(event => event.type === 'snapshot').length;
    const versionAfterFirst = (await view.query({ capability, requirementId })).version;
    const inspectDb = () => {
      const database = new DatabaseSync(path);
      try {
        return {
          events: database.prepare('SELECT COUNT(*) AS n FROM event').get().n,
          receipts: database.prepare('SELECT COUNT(*) AS n FROM receipt').get().n,
          basis: database.prepare('SELECT COUNT(*) AS n FROM reschedule_basis').get().n,
          watermark: database.prepare('SELECT requirement_id, revision, seq FROM source_watermark').all().map(row => [row.requirement_id, row.revision, row.seq])
        };
      } finally { database.close(); }
    };
    assert.deepEqual(inspectDb().watermark, [['R-101', 7, 1]]);

    // Different observations at equal or lower revision fail stale with zero writes/notifications.
    assert.deepEqual(await apply(staleSame), { status: 'stale' });
    assert.deepEqual(await apply(staleLower), { status: 'stale' });
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(events.filter(event => event.type === 'snapshot').length, snapshotAfterFirst);
    assert.equal((await view.query({ capability, requirementId })).version, versionAfterFirst);
    assert.deepEqual((await view.query({ capability, requirementId })).items[0].schedule.changes.length, 1);
    assert.deepEqual(inspectDb(), {
      events: 1, receipts: 1, basis: 1, watermark: [['R-101', 7, 1]]
    });

    // Higher revision commits atomically and advances the watermark.
    const higherResult = await apply(higher);
    assert.equal(higherResult.status, 'ok');
    assert.equal(higherResult.replayed, false);
    await waitFor(() => events.filter(event => event.type === 'snapshot').length === 3);
    assert.deepEqual(inspectDb().watermark, [['R-101', 8, 2]]);

    // Exact old observation replay is still idempotent after newer revision, while
    // a different old observation is stale and cannot roll current back.
    assert.equal((await apply(first)).replayed, true);
    assert.deepEqual(await apply(staleSame), { status: 'stale' });
    const afterOld = await view.query({ capability, requirementId });
    assert.equal(afterOld.items[0].schedule.current, '2026-12-22');
    assert.equal(afterOld.items[0].schedule.changes.length, 2);
    assert.deepEqual(inspectDb(), {
      events: 2, receipts: 2, basis: 2, watermark: [['R-101', 8, 2]]
    });

    // Malformed higher revision does not advance the watermark or write anything.
    assert.deepEqual(await apply(invalidHigher), { status: 'invalid' });
    assert.deepEqual(inspectDb().watermark, [['R-101', 8, 2]]);
    assert.equal((await apply(validNine)).status, 'ok');
    assert.deepEqual(inspectDb().watermark, [['R-101', 9, 3]]);
    // Failure on same current date (higher revision) is invalid and zero-advance.
    assert.deepEqual(await apply(invalidSameDate), { status: 'invalid' });
    assert.deepEqual(inspectDb().watermark, [['R-101', 9, 3]]);
    assert.equal((await apply(validTen)).status, 'ok');
    await waitFor(() => events.filter(event => event.type === 'snapshot').length === 5);
    assert.deepEqual(inspectDb().watermark, [['R-101', 10, 4]]);
    const final = await view.query({ capability, requirementId });
    assert.equal(final.items[0].schedule.current, '2026-12-26');
    assert.deepEqual(final.items[0].schedule.changes.map(change => change.basis.id), ['W-1', 'W-2', 'W-3', 'W-4']);
    handle.cancel();
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // Reopen same SQLite: the high-water mark persists and fences a different
  // equal-revision observation; strictly higher revisions continue in order.
  const reopened = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await reopened.start(), 'started');
  try {
    const store = reopened.r101();
    const apply = async mapped => {
      const identity = await sourceCommandIdentity(mapped.pages);
      return store.applyReadUnit({
        command: identity.command, digest: identity.digest, expectedEpoch: 1,
        subject: 'A', requirementId, readUnit: mapped
      });
    };
    const staleAfterRestart = await makeUnit('2026-12-28', '2026-12-17T02:30:00Z', 'W-OLD-10', 10);
    assert.deepEqual(await apply(staleAfterRestart), { status: 'stale' });
    assert.equal((await reopened.openView('A').query({ capability, requirementId })).items[0].schedule.current, '2026-12-26');
    const eleven = await makeUnit('2026-12-28', '2026-12-17T02:30:00Z', 'W-5', 11);
    assert.equal((await apply(eleven)).status, 'ok');
    assert.equal((await reopened.openView('A').query({ capability, requirementId })).items[0].schedule.current, '2026-12-28');
    // Legacy minimal read-unit (no occurrence) remains accepted, does not advance
    // the source watermark, and keeps date-only behavior.
    const legacy = {
      status: 'ok',
      pages: [1, 2].map(page => ({
        page, totalPages: 2, requirementId, plannedDate: '2026-12-30', coverage: 'complete',
        revision: 99, complete: true, items: [{ requirementId, plannedDate: '2026-12-30' }]
      }))
    };
    assert.equal(store.applyReadUnit({
      command: 'legacy-after-watermark', digest: 'legacy-after-watermark-d', expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: legacy
    }).status, 'ok');
    const database = new DatabaseSync(path);
    try {
      assert.deepEqual(database.prepare('SELECT requirement_id, revision, seq FROM source_watermark').all().map(row => [row.requirement_id, row.revision, row.seq]), [['R-101', 11, 5]]);
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM event').get().n, 6);
    } finally { database.close(); }
    const legacyTimeline = await reopened.openView('A').query({ capability, requirementId });
    assert.equal(legacyTimeline.items[0].schedule.current, '2026-12-30');
    assert.equal(legacyTimeline.items[0].schedule.changes.at(-1).prior, '2026-12-28');
    assert.equal('basis' in legacyTimeline.items[0].schedule.changes.at(-1), false);
  } finally {
    assert.equal(await reopened.close(), 'closed');
  }
});

test('F-110-01 upgrade baseline: pre-watermark database with reschedule history persists baseline-required and rejects all non-replay sourced observations (old or higher revision) with zero side effects; exact receipt replay and legacy stay compatible; clean history-free upgrade and empty-watermark upgrade are handled', async t => {
  const mappedUnit = async (date, occurredAt, id, revision, source = 'synthetic-upgrade-source') => {
    const mapped = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
      date, occurredAt, revision,
      basis: { id, label: 'Upgrade source ' + id, observedAt: occurredAt, source, version: revision }
    }));
    assert.equal(mapped.status, 'ok');
    return mapped;
  };
  const inspect = path => {
    const database = new DatabaseSync(path);
    try {
      const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name);
      const tableCount = name => tables.includes(name) ? database.prepare('SELECT COUNT(*) AS n FROM ' + name).get().n : 0;
      return {
        tables,
        fact: database.prepare('SELECT id, original, current FROM fact').all().map(row => [row.id, row.original, row.current]),
        events: database.prepare('SELECT seq, prior, next FROM event ORDER BY seq').all().map(row => [row.seq, row.prior, row.next]),
        receipts: database.prepare('SELECT command, date FROM receipt ORDER BY seq').all().map(row => [row.command, row.date]),
        basis: tables.includes('reschedule_basis') ? database.prepare('SELECT seq, id FROM reschedule_basis ORDER BY seq').all().map(row => [row.seq, row.id]) : [],
        times: tables.includes('reschedule_time') ? database.prepare('SELECT seq, occurred_at FROM reschedule_time ORDER BY seq').all().map(row => [row.seq, row.occurred_at]) : [],
        watermark: tables.includes('source_watermark') ? database.prepare('SELECT requirement_id, revision, seq FROM source_watermark').all().map(row => [row.requirement_id, row.revision, row.seq]) : [],
        baseline: tables.includes('source_baseline_required') ? database.prepare('SELECT requirement_id, reason FROM source_baseline_required').all().map(row => [row.requirement_id, row.reason]) : [],
        meta: tables.includes('source_schema_meta') ? database.prepare('SELECT key, value FROM source_schema_meta').all().map(row => [row.key, row.value]) : [],
        count: tableCount
      };
    } finally { database.close(); }
  };

  // Scenario A: current schema database with sourced history, then simulate
  // base #109 by removing only the new watermark/marker/schema-meta tables.
  const oldPath = scratch(t);
  const first = createManagedBackendRuntime({ r101DatabasePath: oldPath });
  assert.equal(await first.start(), 'started');
  const oldUnits = [];
  try {
    const store = first.r101();
    for (const [date, occurredAt, id, revision] of [
      ['2026-12-20', '2026-12-15T02:30:00Z', 'OLD-1', 7],
      ['2026-12-22', '2026-12-15T06:45:00Z', 'OLD-2', 8],
      ['2026-12-26', '2026-12-16T06:45:00Z', 'OLD-4', 10]
    ]) {
      const mapped = await mappedUnit(date, occurredAt, id, revision);
      oldUnits.push(mapped);
      const identity = await sourceCommandIdentity(mapped.pages);
      assert.equal(store.applyReadUnit({
        command: identity.command, digest: identity.digest, expectedEpoch: 1,
        subject: 'A', requirementId, readUnit: mapped
      }).status, 'ok');
    }
  } finally { assert.equal(await first.close(), 'closed'); }
  { const db = new DatabaseSync(oldPath); try { db.exec('DROP TABLE source_watermark; DROP TABLE source_baseline_required; DROP TABLE source_schema_meta;'); } finally { db.close(); } }
  const downgraded = inspect(oldPath);
  assert.deepEqual(downgraded.fact, [['R-101', '2026-12-18', '2026-12-26']]);
  assert.equal(downgraded.events.length, 3);
  assert.equal(downgraded.receipts.length, 3);
  assert.equal(downgraded.basis.length, 3);
  assert.equal(downgraded.times.length, 3);
  assert.deepEqual(downgraded.watermark, []);

  const upgraded = createManagedBackendRuntime({ r101DatabasePath: oldPath });
  assert.equal(await upgraded.start(), 'started');
  try {
    const seeded = inspect(oldPath);
    assert.deepEqual(seeded.baseline, [['R-101', 'legacy-reschedule-history-without-source-watermark']]);
    assert.deepEqual(seeded.watermark, [], 'upgrade must not fabricate a watermark');
    assert.deepEqual(seeded.meta, [['source_watermark', '1']]);
    assert.deepEqual(seeded.fact, [['R-101', '2026-12-18', '2026-12-26']]);
    assert.equal(seeded.events.length, 3);
    assert.deepEqual(seeded.events, downgraded.events);
    assert.deepEqual(seeded.receipts, downgraded.receipts);
    assert.deepEqual(seeded.basis, downgraded.basis);
    assert.deepEqual(seeded.times, downgraded.times);

    const store = upgraded.r101();
    const view = upgraded.openView('A');
    const events = [];
    const handle = view.observe({ capability, lifecycle: 'active' }, { onEvent: event => events.push(event) });
    assert.equal(events.length, 1);
    const before = await view.query({ capability, requirementId });
    assert.equal(before.items[0].schedule.current, '2026-12-26');
    assert.deepEqual(before.items[0].schedule.changes.map(change => change.basis.id), ['OLD-1', 'OLD-2', 'OLD-4']);
    const apply = async mapped => {
      const identity = await sourceCommandIdentity(mapped.pages);
      return store.applyReadUnit({
        command: identity.command, digest: identity.digest, expectedEpoch: 1,
        subject: 'A', requirementId, readUnit: mapped
      });
    };
    const expectUnchanged = async (label, expectedStatus) => {
      const now = inspect(oldPath);
      assert.deepEqual(now.fact, seeded.fact, label + ': fact');
      assert.deepEqual(now.events, seeded.events, label + ': events');
      assert.deepEqual(now.receipts, seeded.receipts, label + ': receipts');
      assert.deepEqual(now.basis, seeded.basis, label + ': basis');
      assert.deepEqual(now.times, seeded.times, label + ': times');
      assert.deepEqual(now.watermark, [], label + ': watermark');
      assert.deepEqual(now.baseline, [['R-101', 'legacy-reschedule-history-without-source-watermark']], label + ': baseline marker');
      assert.deepEqual(now.meta, [['source_watermark', '1']]);
      await new Promise(resolve => setTimeout(resolve, 25));
      assert.equal(events.length, 1, label + ': no observe event');
      const nowView = await view.query({ capability, requirementId });
      assert.equal(nowView.version, before.version, label + ': version unchanged');
      assert.equal(nowView.items[0].schedule.current, '2026-12-26', label + ': current unchanged');
      assert.equal(nowView.items[0].schedule.changes.length, 3, label + ': history unchanged');
      assert.ok(expectedStatus === 'baseline-required');
    };
    // Different old revision7 (the independent counterexample) is not replay.
    const oldDifferent = await mappedUnit('2026-12-20', '2026-12-15T02:30:00Z', 'STALE-DIFFERENT-OLD-7', 7);
    assert.deepEqual(await apply(oldDifferent), { status: 'baseline-required' });
    await expectUnchanged('different old rev7', 'baseline-required');
    // Even a strictly higher revision cannot self-clear or bypass the baseline.
    const higher = await mappedUnit('2026-12-28', '2026-12-17T02:30:00Z', 'NEW-HIGHER-11', 11);
    assert.deepEqual(await apply(higher), { status: 'baseline-required' });
    await expectUnchanged('higher rev11', 'baseline-required');
    // Exact persisted receipt replay of an old committed observation remains ok/replayed:true, zero writes/notifications.
    const oldIdentity = await sourceCommandIdentity(oldUnits[0].pages);
    const replay = store.applyReadUnit({
      command: oldIdentity.command, digest: oldIdentity.digest, expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: oldUnits[0]
    });
    assert.equal(replay.status, 'ok');
    assert.equal(replay.replayed, true);
    await expectUnchanged('exact old receipt replay', 'baseline-required');

    // Legacy minimal read-unit (no occurrence) remains compatible, does not
    // write a watermark or clear the baseline marker; a later sourced update is
    // still baseline-required and cannot advance facts.
    const legacy = {
      status: 'ok',
      pages: [1, 2].map(page => ({
        page, totalPages: 2, requirementId, plannedDate: '2026-12-30', coverage: 'complete',
        revision: 99, complete: true, items: [{ requirementId, plannedDate: '2026-12-30' }]
      }))
    };
    assert.equal(store.applyReadUnit({
      command: 'legacy-upgrade-allowed', digest: 'legacy-upgrade-allowed-d', expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: legacy
    }).status, 'ok');
    const afterLegacy = inspect(oldPath);
    assert.deepEqual(afterLegacy.fact, [['R-101', '2026-12-18', '2026-12-30']]);
    assert.equal(afterLegacy.events.length, 4);
    assert.equal(afterLegacy.receipts.length, 4);
    assert.deepEqual(afterLegacy.watermark, []);
    assert.deepEqual(afterLegacy.baseline, [['R-101', 'legacy-reschedule-history-without-source-watermark']]);
    const afterLegacyHigher = await mappedUnit('2026-12-31', '2026-12-17T06:45:00Z', 'AFTER-LEGACY-12', 12);
    assert.deepEqual(await apply(afterLegacyHigher), { status: 'baseline-required' });
    assert.deepEqual(inspect(oldPath).fact, [['R-101', '2026-12-18', '2026-12-30']]);
    assert.deepEqual(inspect(oldPath).watermark, []);
    assert.deepEqual(inspect(oldPath).baseline, [['R-101', 'legacy-reschedule-history-without-source-watermark']]);
    handle.cancel();
  } finally { assert.equal(await upgraded.close(), 'closed'); }
  // Persistence across another reopen: marker still required; higher revision still rejected.
  const reopened = createManagedBackendRuntime({ r101DatabasePath: oldPath });
  assert.equal(await reopened.start(), 'started');
  try {
    const persisted = inspect(oldPath);
    assert.deepEqual(persisted.baseline, [['R-101', 'legacy-reschedule-history-without-source-watermark']]);
    assert.deepEqual(persisted.watermark, []);
    const higherAgain = await mappedUnit('2026-12-31', '2026-12-17T06:45:00Z', 'AFTER-REOPEN-13', 13);
    const identity = await sourceCommandIdentity(higherAgain.pages);
    assert.deepEqual(reopened.r101().applyReadUnit({
      command: identity.command, digest: identity.digest, expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: higherAgain
    }), { status: 'baseline-required' });
    assert.deepEqual(inspect(oldPath).fact, [['R-101', '2026-12-18', '2026-12-30']]);
    assert.equal(inspect(oldPath).events.length, 4);
  } finally { assert.equal(await reopened.close(), 'closed'); }

  // Scenario B: old database with only initial fact/grant and no reschedule
  // history upgrades cleanly; first sourced observations track normally.
  const cleanPath = scratch(t);
  const cleanInitial = createManagedBackendRuntime({ r101DatabasePath: cleanPath });
  assert.equal(await cleanInitial.start(), 'started');
  assert.equal(await cleanInitial.close(), 'closed');
  { const db = new DatabaseSync(cleanPath); try { db.exec('DROP TABLE source_watermark; DROP TABLE source_baseline_required; DROP TABLE source_schema_meta;'); } finally { db.close(); } }
  const cleanUpgraded = createManagedBackendRuntime({ r101DatabasePath: cleanPath });
  assert.equal(await cleanUpgraded.start(), 'started');
  try {
    assert.deepEqual(inspect(cleanPath).baseline, []);
    assert.deepEqual(inspect(cleanPath).watermark, []);
    assert.deepEqual(inspect(cleanPath).meta, [['source_watermark', '1']]);
    const store = cleanUpgraded.r101();
    const one = await mappedUnit('2026-12-20', '2026-12-15T02:30:00Z', 'CLEAN-1', 7);
    const oneIdentity = await sourceCommandIdentity(one.pages);
    assert.equal(store.applyReadUnit({
      command: oneIdentity.command, digest: oneIdentity.digest, expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: one
    }).status, 'ok');
    assert.deepEqual(inspect(cleanPath).watermark, [['R-101', 7, 1]]);
    assert.equal((await applyClean(store, one)).replayed, true);
    const stale = await mappedUnit('2026-12-21', '2026-12-15T03:00:00Z', 'CLEAN-STALE', 7);
    assert.deepEqual(await applyClean(store, stale), { status: 'stale' });
    assert.deepEqual(inspect(cleanPath).fact, [['R-101', '2026-12-18', '2026-12-20']]);
  } finally { assert.equal(await cleanUpgraded.close(), 'closed'); }

  // Scenario C: a database already opened by the buggy head has an empty
  // source_watermark table but no schema-meta/baseline tables; it must also
  // enter baseline-required rather than treat the empty table as tracked.
  const emptyPath = scratch(t);
  const buggySeed = createManagedBackendRuntime({ r101DatabasePath: emptyPath });
  assert.equal(await buggySeed.start(), 'started');
  try {
    const store = buggySeed.r101();
    const one = await mappedUnit('2026-12-20', '2026-12-15T02:30:00Z', 'BUGGY-1', 7);
    const identity = await sourceCommandIdentity(one.pages);
    assert.equal(store.applyReadUnit({
      command: identity.command, digest: identity.digest, expectedEpoch: 1,
      subject: 'A', requirementId, readUnit: one
    }).status, 'ok');
  } finally { assert.equal(await buggySeed.close(), 'closed'); }
  { const db = new DatabaseSync(emptyPath); try { db.exec('DELETE FROM source_watermark; DROP TABLE source_baseline_required; DROP TABLE source_schema_meta;'); } finally { db.close(); } }
  const emptyUpgraded = createManagedBackendRuntime({ r101DatabasePath: emptyPath });
  assert.equal(await emptyUpgraded.start(), 'started');
  try {
    assert.deepEqual(inspect(emptyPath).baseline, [['R-101', 'legacy-reschedule-history-without-source-watermark']]);
    assert.deepEqual(inspect(emptyPath).watermark, []);
    const two = await mappedUnit('2026-12-22', '2026-12-15T06:45:00Z', 'BUGGY-NEW-8', 8);
    assert.deepEqual(await applyClean(emptyUpgraded.r101(), two), { status: 'baseline-required' });
    assert.deepEqual(inspect(emptyPath).fact, [['R-101', '2026-12-18', '2026-12-20']]);
    assert.equal(inspect(emptyPath).events.length, 1);
  } finally { assert.equal(await emptyUpgraded.close(), 'closed'); }
});

async function applyClean(store, mapped) {
  const identity = await sourceCommandIdentity(mapped.pages);
  return store.applyReadUnit({
    command: identity.command, digest: identity.digest, expectedEpoch: 1,
    subject: 'A', requirementId, readUnit: mapped
  });
}
