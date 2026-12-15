import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import {
  afterSnapshot,
  baseSnapshot,
  deltaEnvelope,
  deltaWire,
  fullWire,
  keys,
  stream,
  streamWith,
  t0,
  t1
} from '../fixtures/delta.mjs';
import vectors from '../fixtures/delta-vectors.json' with { type: 'json' };

const digest = value => createHash('sha256').update(value).digest('hex');

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-delta-store-'));
  const path = join(root, 'delta.sqlite');
  t.after(() => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); return; } catch { /* SQLite files may linger briefly on Windows. */ }
    }
  });
  return path;
}

async function open(t, path) {
  const runtime = createManagedBackendRuntime({ deltaDatabasePath: path });
  assert.equal(runtime.delta(), undefined);
  assert.equal(await runtime.start(), 'started');
  const store = runtime.delta();
  assert.ok(store);
  t.after(async () => { await runtime.close(); });
  return { runtime, store };
}

async function bootstrap(t, path, snapshot = baseSnapshot(), currentStream = stream, subject = 'A') {
  const { runtime, store } = await open(t, path);
  const initialized = store.initialize(currentStream, JSON.stringify(snapshot));
  assert.deepEqual(initialized, { status: 'ok', revision: snapshot.revision, baselineGeneratedAt: snapshot.generatedAt });
  assert.deepEqual(store.grant(subject), { status: 'ok', generation: 1 });
  const opened = store.openHandle(subject);
  assert.equal(opened.status, 'ok');
  return { runtime, store, handle: opened.handle };
}

function rawState(path) {
  const database = new DatabaseSync(path);
  try {
    const streamRow = database.prepare(
      'SELECT stream_id, view_id, lineage_id, namespace_id, workspace_id, access_epoch, protocol_version, codec, ' +
      'revision, generated_at, snapshot_json, stream_generation FROM delta_stream WHERE slot = 1'
    ).get();
    const receipts = database.prepare(
      'SELECT receipt_id, stream_id, view_id, lineage_id, namespace_id, workspace_id, access_epoch, protocol_version, ' +
      'codec, commit_id, digest, base_revision, revision, receipt_json FROM delta_receipt ORDER BY rowid'
    ).all();
    const grants = database.prepare('SELECT subject, generation, active FROM delta_grant ORDER BY subject').all();
    const handles = database.prepare(
      'SELECT handle_id, subject, auth_generation, stream_generation, revoked FROM delta_handle ORDER BY rowid'
    ).all();
    const seen = database.prepare('SELECT access_epoch FROM delta_seen_epoch ORDER BY access_epoch').all();
    return {
      stream: streamRow ? {
        streamId: streamRow.stream_id,
        viewId: streamRow.view_id,
        lineageId: streamRow.lineage_id,
        namespaceId: streamRow.namespace_id,
        workspaceId: streamRow.workspace_id,
        accessEpoch: streamRow.access_epoch,
        protocolVersion: streamRow.protocol_version,
        codec: streamRow.codec,
        revision: Number(streamRow.revision),
        generatedAt: streamRow.generated_at,
        snapshotHash: digest(String(streamRow.snapshot_json)),
        streamGeneration: Number(streamRow.stream_generation)
      } : null,
      receipts: receipts.map(row => ({ ...row, base_revision: Number(row.base_revision), revision: Number(row.revision) })),
      grants: grants.map(row => ({ subject: row.subject, generation: Number(row.generation), active: Number(row.active) })),
      handles: handles.map(row => ({
        handleId: row.handle_id, subject: row.subject, authGeneration: Number(row.auth_generation),
        streamGeneration: Number(row.stream_generation), revoked: Number(row.revoked)
      })),
      seen: seen.map(row => row.access_epoch),
      quickCheck: database.prepare('PRAGMA quick_check').all().map(row => Object.values(row)[0]),
      foreignKeyCheck: database.prepare('PRAGMA foreign_key_check').all()
    };
  } finally {
    database.close();
  }
}

test('managed runtime initializes one stream, persists the authorized snapshot and enforces handles', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(t, path);
  assert.equal(store.read({ handleId: 'missing' }).status, 'unauthorized');
  assert.equal(store.reset(streamWith({ accessEpoch: 'epoch-x' }), JSON.stringify(baseSnapshot())).status, 'unavailable');
  assert.equal(store.initialize({ ...stream, codec: 'legacy-codec' }, JSON.stringify(baseSnapshot())).reason, 'invalid-stream');
  const init = store.initialize(stream, JSON.stringify(baseSnapshot()));
  assert.deepEqual(init, { status: 'ok', revision: 7, baselineGeneratedAt: t0 });
  assert.equal(store.initialize(stream, JSON.stringify(baseSnapshot())).status, 'already-initialized');
  assert.equal(store.openHandle('A').status, 'unavailable');
  assert.deepEqual(store.grant('A'), { status: 'ok', generation: 1 });
  const opened = store.openHandle('A');
  assert.equal(opened.status, 'ok');
  assert.equal(opened.handle.subject, 'A');
  assert.equal(opened.handle.authGeneration, 1);
  assert.equal(opened.handle.streamGeneration, 1);
  assert.equal(opened.handle.streamId, 'stream-a');
  assert.equal(opened.handle.accessEpoch, 'epoch-1');
  assert.match(opened.handle.handleId, /^[0-9a-f-]{36}$/);
  const read = store.read(opened.handle);
  assert.equal(read.status, 'ok');
  assert.deepEqual(read.stream, stream);
  assert.deepEqual(read.snapshot, baseSnapshot());
  assert.equal(read.revision, 7);
  assert.equal(read.baselineGeneratedAt, t0);
  assert.deepEqual(read.receipts, []);
  const raw = rawState(path);
  assert.deepEqual(raw.quickCheck, ['ok']);
  assert.deepEqual(raw.foreignKeyCheck, []);
  assert.equal(raw.stream.revision, 7);
  assert.equal(raw.stream.generatedAt, t0);
  assert.equal(raw.stream.accessEpoch, 'epoch-1');
  assert.equal(raw.stream.streamGeneration, 1);
  assert.deepEqual(raw.seen, ['epoch-1']);
  assert.equal(raw.handles.length, 1);
  await runtime.close();
  assert.equal(store.read(opened.handle).status, 'unavailable');
  assert.equal(store.apply(opened.handle, fullWire).status, 'unavailable');
});

test('full 7 -> 10 Delta applies atomically with SQLite durability, preserves baseline time and replays idempotently', async t => {
  const path = scratch(t);
  const { store, handle } = await bootstrap(t, path);
  const beforeRaw = rawState(path);
  const applied = store.apply(handle, fullWire);
  assert.equal(applied.status, 'applied');
  assert.deepEqual(applied.receipt, vectors.receiptVector);
  assert.equal(applied.currentRevision, 10);
  assert.equal(applied.baselineGeneratedAt, t0);
  const afterRaw = rawState(path);
  assert.notDeepEqual(afterRaw.stream.snapshotHash, beforeRaw.stream.snapshotHash);
  assert.equal(afterRaw.stream.revision, 10);
  assert.equal(afterRaw.stream.generatedAt, t0);
  assert.equal(afterRaw.receipts.length, 1);
  assert.equal(afterRaw.receipts[0].receipt_id, vectors.receiptVector.receiptId);
  assert.equal(afterRaw.receipts[0].commit_id, 'commit-7-10');
  assert.equal(afterRaw.receipts[0].digest, vectors.receiptVector.digest);
  assert.equal(afterRaw.receipts[0].access_epoch, 'epoch-1');
  assert.deepEqual(JSON.parse(afterRaw.receipts[0].receipt_json), vectors.receiptVector);
  assert.deepEqual(afterRaw.quickCheck, ['ok']);
  const read = store.read(handle);
  assert.equal(read.status, 'ok');
  assert.deepEqual(read.snapshot, afterSnapshot());
  assert.equal(read.revision, 10);
  assert.equal(read.baselineGeneratedAt, t0);
  assert.deepEqual(read.receipts, [vectors.receiptVector]);

  // Lost receipt response: exact retry after state is already at revision 10.
  const replay = store.apply(handle, fullWire);
  assert.equal(replay.status, 'replayed');
  assert.deepEqual(replay.receipt, applied.receipt);
  assert.equal(replay.currentRevision, 10);
  assert.equal(replay.baselineGeneratedAt, t0);
  assert.deepEqual(rawState(path), afterRaw, 'replay must not write stream or receipt state');
  assert.deepEqual(store.read(handle), read);

  // Same commitId with different exact bytes (even same semantics) conflicts without writes.
  const pretty = JSON.stringify({ ...JSON.parse(fullWire), mutations: JSON.parse(fullWire).mutations.map(m => m.op === 'put'
    ? { value: m.value, reason: m.reason, key: m.key, collection: m.collection, op: m.op } : m) }, null, 2);
  assert.deepEqual(store.apply(handle, pretty), { status: 'conflict', reason: 'commit-id-reuse', commitId: 'commit-7-10' });
  assert.deepEqual(rawState(path), afterRaw);
  assert.deepEqual(store.read(handle), read);
  const sameIdChangedMutations = deltaWire({ commitId: 'commit-7-10', mutations: [] });
  assert.equal(store.apply(handle, sameIdChangedMutations).status, 'conflict');
  assert.deepEqual(rawState(path), afterRaw);

  // Later real commit advances revision 10 -> 12; baseline time still t0 (no new Snapshot).
  const advanceWire = JSON.stringify(deltaEnvelope({ baseRevision: 10, revision: 12, commitId: 'commit-10-12', cause: 'operational', mutations: [] }));
  const advance = store.apply(handle, advanceWire);
  assert.equal(advance.status, 'applied');
  assert.equal(advance.currentRevision, 12);
  assert.equal(advance.baselineGeneratedAt, t0);
  const advancedRaw = rawState(path);
  assert.equal(advancedRaw.stream.revision, 12);
  assert.equal(advancedRaw.stream.generatedAt, t0);
  assert.equal(advancedRaw.receipts.length, 2);
  const advancedRead = store.read(handle);
  assert.equal(advancedRead.revision, 12);
  assert.equal(advancedRead.snapshot.revision, 12);
  assert.equal(advancedRead.snapshot.generatedAt, t0);
  assert.equal(advancedRead.receipts.length, 2);

  // Replaying the earlier 7 -> 10 receipt after revision 12 must not roll back.
  const oldReplay = store.apply(handle, fullWire);
  assert.equal(oldReplay.status, 'replayed');
  assert.equal(oldReplay.receipt.revision, 10);
  assert.equal(oldReplay.currentRevision, 12);
  assert.equal(oldReplay.baselineGeneratedAt, t0);
  assert.deepEqual(rawState(path), advancedRaw);
  assert.equal(store.read(handle).revision, 12);

  // New commitId with stale base is resnapshot, zero writes.
  assert.deepEqual(store.apply(handle, deltaWire({ commitId: 'commit-stale', baseRevision: 7, revision: 11, mutations: [] })),
    { status: 'resnapshot', reason: 'base-mismatch' });
  assert.deepEqual(rawState(path), advancedRaw);
});

test('every malformed, dangling, duplicate, old-epoch or legacy-codec submission leaves state, receipts and handles unchanged', async t => {
  const path = scratch(t);
  const { store, handle } = await bootstrap(t, path);
  const rawBefore = rawState(path);
  const readBefore = store.read(handle);
  const parsedFull = JSON.parse(fullWire);
  const cases = [
    ['dangling entity delete', deltaWire({ commitId: 'neg-dangling', mutations: [{ op: 'remove', collection: 'entities', key: keys.entities.r102, reason: 'retire' }] }), { status: 'rejected', reason: 'invalid-result' }],
    ['dangling relation put', deltaWire({ commitId: 'neg-dangling-put', mutations: [{ op: 'put', collection: 'relations', key: '["rel-x"]', reason: 'upsert', value: { id: 'rel-x', type: 'contains', from: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' }, to: { namespaceId: 'ns-a', type: 'work.requirement', id: 'missing' }, sourceRefs: [{ sourceInstanceId: 'src-1', resourceType: 'requirement', externalId: 'E-1' }] } }] }), { status: 'rejected', reason: 'invalid-result' }],
    ['duplicate logical key', deltaWire({ commitId: 'neg-dup', mutations: [{ op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict' }, { op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict' }] }), { status: 'rejected', reason: 'duplicate-mutation-key' }],
    ['duplicate JSON property', fullWire.replace('"commitId":"commit-7-10"', '"commitId":"commit-7-10","commitId":"commit-x"'), { status: 'rejected', reason: 'duplicate-property' }],
    ['raw lone surrogate', fullWire.replace('"commit-7-10"', '"commit-\ud800"'), { status: 'rejected', reason: 'invalid-unicode' }],
    ['escaped lone surrogate', fullWire.replace('"commitId":"commit-7-10"', '"commitId":"commit-\\ud800"'), { status: 'rejected', reason: 'invalid-unicode' }],
    ['invalid UTF-8', new Uint8Array([0x7b, 0xff, 0x7d]), { status: 'rejected', reason: 'invalid-encoding' }],
    ['unsafe revision integer', fullWire.replace('"revision":10', '"revision":9007199254740992'), { status: 'rejected', reason: 'invalid-number' }],
    ['rounded revision fraction', fullWire.replace('"revision":10', '"revision":9007199254740991.1'), { status: 'rejected', reason: 'invalid-number' }],
    ['fractional revision', fullWire.replace('"revision":10', '"revision":10.5'), { status: 'rejected', reason: 'invalid-schema' }],
    ['non-increasing revision', JSON.stringify(deltaEnvelope({ commitId: 'neg-same-rev', baseRevision: 7, revision: 7, mutations: [] })), { status: 'rejected', reason: 'invalid-revision' }],
    ['wrong base', deltaWire({ commitId: 'neg-base6', baseRevision: 6, revision: 10 }), { status: 'resnapshot', reason: 'base-mismatch' }],
    ['old epoch', deltaWire({ commitId: 'neg-old-epoch', accessEpoch: 'epoch-0' }), { status: 'resnapshot', reason: 'epoch-mismatch' }],
    ['foreign namespace', deltaWire({ commitId: 'neg-ns', namespaceId: 'ns-b' }), { status: 'resnapshot', reason: 'stream-mismatch' }],
    ['foreign workspace', deltaWire({ commitId: 'neg-ws', workspaceId: 'ws-b' }), { status: 'resnapshot', reason: 'stream-mismatch' }],
    ['legacy nested resolution key', deltaWire({ commitId: 'neg-legacy-res', mutations: [{ op: 'remove', collection: 'resolutions', key: '[[\"ns-a\",\"work.requirement\",\"R-101\"],\"title\"]', reason: 'evict' }] }), { status: 'resnapshot', reason: 'codec-mismatch' }],
    ['legacy raw event id', deltaWire({ commitId: 'neg-legacy-id', mutations: [{ op: 'remove', collection: 'events', key: 'e-1', reason: 'retract' }] }), { status: 'resnapshot', reason: 'codec-mismatch' }],
    ['non-canonical spaced key', deltaWire({ commitId: 'neg-spaced', mutations: [{ op: 'remove', collection: 'events', key: '["e-1", "x"]', reason: 'retract' }] }), { status: 'resnapshot', reason: 'codec-mismatch' }],
    ['legacy protocol wire', deltaWire({ commitId: 'neg-proto', protocolVersion: '1.0.0-rc.1' }), { status: 'rejected', reason: 'invalid-schema' }],
    ['wrong event arrival cause', JSON.stringify(deltaEnvelope({ commitId: 'neg-arrival', mutations: [{ op: 'put', collection: 'events', key: '["e-3"]', reason: 'upsert', value: { id: 'e-3', type: 'work.requirement.updated', subject: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-102' }, occurredAt: { kind: 'instant', value: '2026-12-15T01:00:00Z' }, observedAt: '2026-12-15T01:00:00Z', sourceRefs: [{ sourceInstanceId: 'src-1', resourceType: 'requirement', externalId: 'E-2' }], evidenceRefs: ['ev-1'], detection: 'native', arrival: 'backfill', label: 'Wrong arrival' } }] })), { status: 'rejected', reason: 'event-arrival' }],
    ['remove reason upsert', JSON.stringify(deltaEnvelope({ commitId: 'neg-remove-reason', mutations: [{ op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'upsert' }] })), { status: 'rejected', reason: 'invalid-mutation' }],
    ['remove missing target', deltaWire({ commitId: 'neg-missing-target', mutations: [{ op: 'remove', collection: 'capabilities', key: '["missing"]', reason: 'evict' }] }), { status: 'rejected', reason: 'missing-remove-target' }],
    ['put missing value', JSON.stringify(deltaEnvelope({ commitId: 'neg-put-no-value', mutations: [{ op: 'put', collection: 'capabilities', key: '["cap-2"]', reason: 'upsert' }] })), { status: 'rejected', reason: 'invalid-mutation' }],
    ['remove carries value', JSON.stringify(deltaEnvelope({ commitId: 'neg-remove-value', mutations: [{ op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict', value: null }] })), { status: 'rejected', reason: 'invalid-mutation' }],
    ['numeric record id', deltaWire({ commitId: 'neg-numeric-id', mutations: [{ op: 'put', collection: 'events', key: '["e-9"]', reason: 'upsert', value: { ...parsedFull.mutations[6].value, id: 9 } }] }), { status: 'rejected', reason: 'invalid-record' }],
    ['key and record mismatch', deltaWire({ commitId: 'neg-key-mismatch', mutations: [{ op: 'put', collection: 'events', key: '["e-9"]', reason: 'upsert', value: parsedFull.mutations[6].value }] }), { status: 'rejected', reason: 'key-record-mismatch' }],
    ['residual evidence reference', deltaWire({ commitId: 'neg-residual-evidence', mutations: [{ op: 'remove', collection: 'evidence', key: keys.evidence.ev1, reason: 'retract' }, { op: 'remove', collection: 'assertions', key: keys.assertions.a1, reason: 'retract' }] }), { status: 'rejected', reason: 'invalid-result' }],
    ['truncated JSON', fullWire.slice(0, -1), { status: 'rejected', reason: 'invalid-json' }]
  ];
  for (const [name, wire, expected] of cases) {
    const result = store.apply(handle, wire);
    assert.deepEqual(result, expected, name);
    assert.deepEqual(rawState(path), rawBefore, name + ' must not write state, receipts, grants or handles');
    assert.deepEqual(store.read(handle), readBefore, name + ' must not change readable state');
  }
  // A valid commit still works after all failed attempts.
  const applied = store.apply(handle, fullWire);
  assert.equal(applied.status, 'applied');
  assert.deepEqual(store.read(handle).snapshot, afterSnapshot());
});

test('authorization precedes receipt lookup; revoke and re-grant never revive an old handle', async t => {
  const path = scratch(t);
  const { store, handle } = await bootstrap(t, path);
  assert.equal(store.apply(handle, fullWire).status, 'applied');
  const committedRaw = rawState(path);
  const committedRead = store.read(handle);

  store.revoke('A');
  const revokedRaw = rawState(path);
  assert.deepEqual(store.read(handle), { status: 'unauthorized' });
  // Exact retry of a committed receipt must be refused after revoke, not replayed.
  assert.deepEqual(store.apply(handle, fullWire), { status: 'unauthorized' });
  assert.deepEqual(rawState(path), revokedRaw);
  assert.equal(store.openHandle('A').status, 'unavailable');

  // Re-grant issues a new authorization generation; old handle remains permanently dead.
  const regranted = store.grant('A');
  assert.equal(regranted.status, 'ok');
  assert.ok(regranted.generation >= 3);
  assert.deepEqual(store.read(handle), { status: 'unauthorized' });
  assert.deepEqual(store.apply(handle, fullWire), { status: 'unauthorized' });
  // Even the new handle cannot replay an old generation's receipt? It can within the same stream/epoch,
  // because the committed receipt still belongs to the active stream; it must not write twice.
  const newHandle = store.openHandle('A');
  assert.equal(newHandle.status, 'ok');
  assert.notEqual(newHandle.handle.handleId, handle.handleId);
  const grantedRaw = rawState(path);
  const replay = store.apply(newHandle.handle, fullWire);
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.currentRevision, 10);
  assert.deepEqual(rawState(path), grantedRaw);

  const nextWire = JSON.stringify(deltaEnvelope({ baseRevision: 10, revision: 11, commitId: 'commit-10-11', cause: 'operational', mutations: [] }));
  const next = store.apply(newHandle.handle, nextWire);
  assert.equal(next.status, 'applied');
  assert.equal(next.currentRevision, 11);
  assert.equal(store.read(handle).status, 'unauthorized');

  // Revoking again kills the new handle too.
  store.revoke('A');
  assert.deepEqual(store.read(newHandle.handle), { status: 'unauthorized' });
  assert.deepEqual(store.apply(newHandle.handle, nextWire), { status: 'unauthorized' });
  assert.equal(store.openHandle('A').status, 'unavailable');
});

test('fresh-epoch Snapshot reset invalidates old handles, refuses epoch reuse and only then moves baseline time', async t => {
  const path = scratch(t);
  const { store, handle: oldHandle } = await bootstrap(t, path);
  assert.equal(store.apply(oldHandle, fullWire).status, 'applied');

  const snapshot2 = afterSnapshot();
  snapshot2.accessEpoch = 'epoch-2';
  snapshot2.revision = 20;
  snapshot2.generatedAt = t1;
  const stream2 = streamWith({ accessEpoch: 'epoch-2', lineageId: 'lineage-2' });
  const reset2 = store.reset(stream2, JSON.stringify(snapshot2));
  assert.deepEqual(reset2, { status: 'ok', revision: 20, baselineGeneratedAt: t1 });
  const rawAfterReset = rawState(path);
  assert.equal(rawAfterReset.stream.accessEpoch, 'epoch-2');
  assert.equal(rawAfterReset.stream.revision, 20);
  assert.equal(rawAfterReset.stream.generatedAt, t1);
  assert.equal(rawAfterReset.stream.streamGeneration, 2);
  assert.deepEqual(rawAfterReset.seen, ['epoch-1', 'epoch-2']);
  assert.ok(rawAfterReset.handles.every(row => row.revoked === 1));

  // Old handle cannot read or apply anything after the reset.
  assert.deepEqual(store.read(oldHandle), { status: 'unauthorized' });
  assert.deepEqual(store.apply(oldHandle, fullWire), { status: 'unauthorized' });
  assert.equal(store.openHandle('A').status, 'ok');
  // The existing grant is still active, so a fresh handle can be opened for the new stream generation.
  const newHandle = store.openHandle('A');
  assert.equal(newHandle.status, 'ok');
  assert.equal(newHandle.handle.authGeneration, 1);
  assert.equal(newHandle.handle.streamGeneration, 2);
  const rawReady = rawState(path);
  const state2 = store.read(newHandle.handle);
  assert.equal(state2.status, 'ok');
  assert.deepEqual(state2.snapshot, snapshot2);
  assert.equal(state2.revision, 20);
  assert.equal(state2.baselineGeneratedAt, t1);
  assert.deepEqual(state2.receipts, []);

  // Old epoch wire is resnapshot before any old receipt lookup; old receipt is not visible.
  assert.deepEqual(store.apply(newHandle.handle, fullWire), { status: 'resnapshot', reason: 'epoch-mismatch' });
  assert.deepEqual(rawState(path), rawReady);
  assert.equal(store.read(newHandle.handle).revision, 20);

  // Fresh epoch advances normally from its own baseline time.
  const deltaNew = JSON.stringify(deltaEnvelope({ baseRevision: 20, revision: 22, commitId: 'commit-20-22', mutations: [], accessEpoch: 'epoch-2' }));
  const advanced = store.apply(newHandle.handle, deltaNew);
  assert.equal(advanced.status, 'applied');
  assert.equal(advanced.currentRevision, 22);
  assert.equal(advanced.baselineGeneratedAt, t1);
  const rawAdvanced = rawState(path);
  assert.equal(rawAdvanced.receipts.length, 2, 'old epoch receipt is retained as history under its own epoch');
  assert.equal(store.read(newHandle.handle).receipts.length, 1, 'new epoch only sees its own receipts');
  assert.deepEqual(store.read(newHandle.handle).snapshot.coverage, snapshot2.coverage);

  // Reusing epoch-1 or the current epoch-2 is refused; state and handles stay unchanged.
  const backSnapshot = baseSnapshot();
  backSnapshot.accessEpoch = 'epoch-1';
  backSnapshot.revision = 30;
  backSnapshot.generatedAt = t1;
  assert.deepEqual(store.reset(stream, JSON.stringify(backSnapshot)), { status: 'epoch-reused' });
  assert.deepEqual(store.reset(stream2, JSON.stringify(snapshot2)), { status: 'epoch-reused' });
  assert.deepEqual(rawState(path), rawAdvanced);

  // Invalid new-epoch snapshot is refused with zero state change.
  const epoch3 = streamWith({ accessEpoch: 'epoch-3', lineageId: 'lineage-3' });
  const cleanEpoch3 = afterSnapshot();
  cleanEpoch3.accessEpoch = 'epoch-3';
  cleanEpoch3.revision = 30;
  cleanEpoch3.generatedAt = t1;
  const validEpoch3Json = JSON.stringify(cleanEpoch3);
  const badDangling = structuredClone(cleanEpoch3);
  badDangling.relations = badDangling.relations.map(relation => ({ ...relation, to: { namespaceId: 'ns-a', type: 'work.requirement', id: 'missing' } }));
  assert.deepEqual(store.reset(epoch3, JSON.stringify(badDangling)), { status: 'invalid', reason: 'invalid-snapshot' });
  assert.deepEqual(store.reset(epoch3, validEpoch3Json.replace('"revision":30', '"revision":30,"revision":30')), { status: 'invalid', reason: 'duplicate-property' });
  const wrongScope = afterSnapshot();
  wrongScope.accessEpoch = 'epoch-2';
  wrongScope.revision = 30;
  assert.deepEqual(store.reset(epoch3, JSON.stringify(wrongScope)), { status: 'invalid', reason: 'scope-mismatch' });
  const unsafe = validEpoch3Json.replace('"revision":30', '"revision":9007199254740992');
  assert.deepEqual(store.reset(epoch3, unsafe), { status: 'invalid', reason: 'invalid-number' });
  assert.deepEqual(rawState(path), rawAdvanced);

  // A valid fresh epoch-3 reset moves baseline time again and kills epoch-2 handles.
  const reset3 = store.reset(epoch3, validEpoch3Json);
  assert.deepEqual(reset3, { status: 'ok', revision: 30, baselineGeneratedAt: t1 });
  assert.deepEqual(store.read(newHandle.handle), { status: 'unauthorized' });
  const handle3 = store.openHandle('A');
  assert.equal(handle3.status, 'ok');
  assert.equal(handle3.handle.streamGeneration, 3);
  assert.equal(store.read(handle3.handle).revision, 30);
  assert.equal(store.read(handle3.handle).baselineGeneratedAt, t1);
  assert.deepEqual(store.read(handle3.handle).receipts, []);
  assert.equal(store.apply(handle3.handle, fullWire).reason, 'epoch-mismatch');
});

test('reopen preserves committed state, receipts, grants and dead handles; mid-transaction trigger failure rolls back', async t => {
  const path = scratch(t);
  const first = await open(t, path);
  assert.deepEqual(first.store.initialize(stream, JSON.stringify(baseSnapshot())), { status: 'ok', revision: 7, baselineGeneratedAt: t0 });
  first.store.grant('A');
  const opened = first.store.openHandle('A');
  assert.equal(opened.status, 'ok');
  const handle = opened.handle;
  assert.equal(first.store.apply(handle, fullWire).status, 'applied');
  const advanceWire = JSON.stringify(deltaEnvelope({ baseRevision: 10, revision: 12, commitId: 'commit-10-12', cause: 'operational', mutations: [] }));
  assert.equal(first.store.apply(handle, advanceWire).status, 'applied');
  // Revoke a second subject to verify revocation survives reopen.
  first.store.grant('B');
  const handleB = first.store.openHandle('B');
  assert.equal(handleB.status, 'ok');
  first.store.revoke('B');
  await first.runtime.close();

  const second = await open(t, path);
  assert.equal(second.store.read(handleB.handle).status, 'unauthorized');
  const read = second.store.read(handle);
  assert.equal(read.status, 'ok');
  assert.equal(read.revision, 12);
  assert.equal(read.baselineGeneratedAt, t0);
  assert.equal(read.snapshot.revision, 12);
  assert.equal(read.snapshot.generatedAt, t0);
  assert.equal(read.receipts.length, 2);
  assert.deepEqual(read.receipts[0], vectors.receiptVector);
  const replay = second.store.apply(handle, fullWire);
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.receipt.receiptId, vectors.receiptVector.receiptId);
  assert.equal(replay.currentRevision, 12);
  const rawBeforeFailure = rawState(path);

  // Inject a real SQLite failure after the stream row update would have happened.
  const injector = new DatabaseSync(path);
  injector.exec("CREATE TRIGGER inject_receipt_failure BEFORE INSERT ON delta_receipt BEGIN SELECT RAISE(ABORT, 'injected receipt failure'); END;");
  injector.close();
  const rollbackWire = JSON.stringify(deltaEnvelope({ baseRevision: 12, revision: 13, commitId: 'commit-rollback', cause: 'operational', mutations: [] }));
  assert.throws(() => second.store.apply(handle, rollbackWire), /injected receipt failure/);
  assert.deepEqual(rawState(path), rawBeforeFailure, 'failed receipt insert must roll back the stream row update');
  assert.equal(second.store.read(handle).revision, 12);
  const remover = new DatabaseSync(path);
  remover.exec('DROP TRIGGER inject_receipt_failure');
  remover.close();
  assert.equal(second.store.apply(handle, rollbackWire).status, 'applied', 'connection remains usable after rollback');
  const rawAfterRetry = rawState(path);
  assert.equal(rawAfterRetry.stream.revision, 13);
  assert.equal(rawAfterRetry.receipts.length, 3);
  // One more commit after removing the trigger keeps baseline time t0.
  const finalWire = JSON.stringify(deltaEnvelope({ baseRevision: 13, revision: 14, commitId: 'commit-final', cause: 'operational', mutations: [] }));
  const final = second.store.apply(handle, finalWire);
  assert.equal(final.status, 'applied');
  assert.equal(final.currentRevision, 14);
  assert.equal(final.baselineGeneratedAt, t0);
  assert.equal(second.store.read(handle).snapshot.generatedAt, t0);
  await second.runtime.close();
});

test('sub-millisecond reversals and year-zero times make zero SQLite updates on apply; valid boundaries persist', async t => {
  const path = scratch(t);
  const { store, handle } = await bootstrap(t, path);
  const rawBefore = rawState(path);
  const readBefore = store.read(handle);
  const putAssertion = (commitId, value) => JSON.stringify(deltaEnvelope({
    commitId,
    mutations: [{ op: 'put', collection: 'assertions', key: keys.assertions.a1, reason: 'correct', value }]
  }));

  const reversedMicro = structuredClone(baseSnapshot().assertions[0]);
  reversedMicro.validTime = {
    kind: 'interval',
    start: { kind: 'instant', value: '2026-12-15T03:00:00.000900Z' },
    end: { kind: 'instant', value: '2026-12-15T03:00:00.000100Z' }
  };
  const reversedNano = structuredClone(baseSnapshot().assertions[0]);
  reversedNano.validTime = {
    kind: 'uncertain',
    earliest: { kind: 'instant', value: '2026-12-15T03:00:00.000000900Z' },
    latest: { kind: 'instant', value: '2026-12-15T03:00:00.000000100Z' }
  };
  const failures = [
    ['store-time-micro-reversed', reversedMicro, { status: 'rejected', reason: 'invalid-result' }],
    ['store-time-nano-reversed', reversedNano, { status: 'rejected', reason: 'invalid-result' }]
  ];
  for (const [label, value] of [
    ['store-time-year-zero-date', { kind: 'date', value: '0000-01-01', calendarRef: 'gregorian' }],
    ['store-time-year-zero-instant', { kind: 'instant', value: '0000-01-01T00:00:00Z' }],
    ['store-time-leap-second', { kind: 'instant', value: '2026-12-15T23:59:60Z' }]
  ]) {
    const assertion = structuredClone(baseSnapshot().assertions[0]);
    assertion.validTime = value;
    failures.push([label, assertion, { status: 'rejected', reason: 'invalid-record' }]);
  }
  for (const [commitId, assertion, expected] of failures) {
    assert.deepEqual(store.apply(handle, putAssertion(commitId, assertion)), expected, commitId);
    assert.deepEqual(rawState(path), rawBefore, commitId + ' must not update SQLite');
    assert.deepEqual(store.read(handle), readBefore, commitId + ' must not change readable state');
  }
  assert.equal(rawState(path).receipts.length, 0);

  const validAssertion = structuredClone(baseSnapshot().assertions[0]);
  validAssertion.validTime = {
    kind: 'interval',
    start: { kind: 'instant', value: '2026-12-15T03:00:00.000000100+08:00' },
    end: { kind: 'instant', value: '2026-12-14T19:00:00.000000900Z' }
  };
  const applied = store.apply(handle, putAssertion('store-time-valid', validAssertion));
  assert.equal(applied.status, 'applied');
  assert.equal(applied.currentRevision, 10);
  assert.equal(applied.baselineGeneratedAt, t0);
  const read = store.read(handle);
  assert.equal(read.status, 'ok');
  assert.equal(read.revision, 10);
  assert.equal(read.baselineGeneratedAt, t0);
  assert.deepEqual(read.snapshot.assertions[0].validTime, validAssertion.validTime);
  assert.deepEqual(read.snapshot.entities, baseSnapshot().entities);
  assert.equal(rawState(path).receipts.length, 1);
  assert.deepEqual(rawState(path).quickCheck, ['ok']);
});

test('BOM is rejected consistently by store apply/initialize/reset for bytes and strings; no-BOM bytes still work', async t => {
  const path = scratch(t);
  const { store, handle } = await bootstrap(t, path);
  const BOM = '\ufeff';
  const bomBytes = Buffer.from([0xef, 0xbb, 0xbf]);
  const rawBefore = rawState(path);
  const readBefore = store.read(handle);
  const bomDelta = Buffer.concat([bomBytes, Buffer.from(fullWire, 'utf8')]);
  assert.deepEqual(store.apply(handle, bomDelta), { status: 'rejected', reason: 'invalid-json' });
  assert.deepEqual(store.apply(handle, BOM + fullWire), { status: 'rejected', reason: 'invalid-json' });
  assert.deepEqual(rawState(path), rawBefore);
  assert.deepEqual(store.read(handle), readBefore);

  // The exact same Delta without BOM is still a valid byte submission.
  const applied = store.apply(handle, Buffer.from(fullWire, 'utf8'));
  assert.equal(applied.status, 'applied');
  assert.deepEqual(applied.receipt, vectors.receiptVector);
  assert.equal(applied.currentRevision, 10);
  const rawApplied = rawState(path);
  assert.equal(rawApplied.receipts.length, 1);
  assert.equal(rawApplied.receipts[0].digest, vectors.receiptVector.digest);
  // BOM-prefixed replay/conflict attempts stay rejected and never become a receipt.
  assert.deepEqual(store.apply(handle, bomDelta), { status: 'rejected', reason: 'invalid-json' });
  assert.deepEqual(store.apply(handle, BOM + fullWire), { status: 'rejected', reason: 'invalid-json' });
  assert.deepEqual(rawState(path), rawApplied);
  // No-BOM exact replay is still the idempotent path.
  const replay = store.apply(handle, fullWire);
  assert.equal(replay.status, 'replayed');
  assert.deepEqual(replay.receipt, vectors.receiptVector);
  assert.deepEqual(rawState(path), rawApplied);

  const snapshot2 = afterSnapshot();
  snapshot2.accessEpoch = 'epoch-2';
  snapshot2.revision = 20;
  snapshot2.generatedAt = t1;
  const stream2 = streamWith({ accessEpoch: 'epoch-2', lineageId: 'lineage-2' });
  const snapshotText = JSON.stringify(snapshot2);
  assert.deepEqual(store.reset(stream2, Buffer.concat([bomBytes, Buffer.from(snapshotText, 'utf8')])),
    { status: 'invalid', reason: 'invalid-json' });
  assert.deepEqual(store.reset(stream2, BOM + snapshotText), { status: 'invalid', reason: 'invalid-json' });
  assert.deepEqual(rawState(path), rawApplied);
  const reset = store.reset(stream2, Buffer.from(snapshotText, 'utf8'));
  assert.deepEqual(reset, { status: 'ok', revision: 20, baselineGeneratedAt: t1 });

  const path2 = scratch(t);
  const second = await open(t, path2);
  assert.deepEqual(second.store.initialize(stream, Buffer.concat([bomBytes, Buffer.from(JSON.stringify(baseSnapshot()), 'utf8')])),
    { status: 'invalid', reason: 'invalid-json' });
  const rawRejected = rawState(path2);
  assert.equal(rawRejected.stream, null);
  assert.equal(rawRejected.receipts.length, 0);
  assert.equal(rawRejected.seen.length, 0);
  const yearZero = baseSnapshot();
  yearZero.generatedAt = '0000-01-01T00:00:00Z';
  assert.deepEqual(second.store.initialize(stream, JSON.stringify(yearZero)),
    { status: 'invalid', reason: 'invalid-schema' });
  assert.equal(rawState(path2).stream, null);
  assert.deepEqual(second.store.initialize(stream, Buffer.from(JSON.stringify(baseSnapshot()), 'utf8')),
    { status: 'ok', revision: 7, baselineGeneratedAt: t0 });
});

test('long fractional seconds apply linearly in SQLite and non-RFC3339 offsets make zero updates', async t => {
  const path = scratch(t);
  const { store, handle } = await bootstrap(t, path);
  const instant = value => ({ kind: 'instant', value });
  const interval = (start, end) => ({ kind: 'interval', start, end });
  const prefix = '2026-12-15T03:00:00.';
  const zeros = '0'.repeat(20000);
  const putAssertion = (commitId, validTime) => JSON.stringify(deltaEnvelope({
    commitId,
    mutations: [{
      op: 'put', collection: 'assertions', key: keys.assertions.a1, reason: 'correct',
      value: { ...structuredClone(baseSnapshot().assertions[0]), validTime }
    }]
  }));
  const rawBefore = rawState(path);
  const readBefore = store.read(handle);

  // Reviewer counterexample at 20k digits is rejected without touching SQLite.
  let started = performance.now();
  const reversed = store.apply(handle, putAssertion('store-long-reversed', interval(
    instant(prefix + zeros + '2Z'), instant(prefix + zeros + '1Z')
  )));
  const reversedMs = performance.now() - started;
  assert.deepEqual(reversed, { status: 'rejected', reason: 'invalid-result' });
  assert.ok(reversedMs < 1500, `20k-digit reversed store.apply took ${reversedMs.toFixed(1)}ms`);
  assert.deepEqual(rawState(path), rawBefore);
  assert.deepEqual(store.read(handle), readBefore);

  for (const [index, value] of [
    '2026-12-15T03:00:00+0800',
    '2026-12-15T03:00:00+08',
    '2026-12-15T03:00:00-0530',
    '2026-12-15T03:00:00+08:60',
    '2026-12-15T03:00:00+08:00:00',
    '2026-12-15T03:00:00.Z',
    '2026-12-15T03:00:00'
  ].entries()) {
    assert.deepEqual(store.apply(handle, putAssertion('store-non-rfc3339-' + index, instant(value))),
      { status: 'rejected', reason: 'invalid-record' }, value);
    assert.deepEqual(rawState(path), rawBefore, value);
    assert.deepEqual(store.read(handle), readBefore, value);
  }
  assert.equal(rawState(path).receipts.length, 0);

  // A 60k-digit valid fraction commits inside the short write transaction well under a second.
  const many = '0'.repeat(60000);
  const valid = interval(instant(prefix + many + '1Z'), instant(prefix + many + '2Z'));
  started = performance.now();
  const applied = store.apply(handle, putAssertion('store-long-valid', valid));
  const appliedMs = performance.now() - started;
  assert.equal(applied.status, 'applied');
  assert.equal(applied.currentRevision, 10);
  assert.equal(applied.baselineGeneratedAt, t0);
  assert.ok(appliedMs < 1500, `60k-digit store.apply took ${appliedMs.toFixed(1)}ms`);
  const read = store.read(handle);
  assert.equal(read.status, 'ok');
  assert.equal(read.revision, 10);
  assert.equal(read.baselineGeneratedAt, t0);
  assert.deepEqual(read.snapshot.assertions[0].validTime, valid);
  assert.equal(rawState(path).receipts.length, 1);
  assert.deepEqual(rawState(path).quickCheck, ['ok']);
});
