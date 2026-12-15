import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DELTA_CODEC,
  DELTA_DIGEST_SCHEME,
  DELTA_RECEIPT_SCHEME,
  RC02_EXTENSION_REGISTRY,
  buildDeltaReceipt,
  decodeAuthorizedSnapshot,
  decodeDelta,
  decodeLogicalKey,
  deltaDigest,
  encodeLogicalKey,
  logicalKeyOf,
  validateSnapshotSemantics
} from '../../packages/contracts/dist/delta.js';
import {
  afterSnapshot,
  baseSnapshot,
  deltaEnvelope,
  deltaWire,
  fullWire,
  keys,
  stream
} from '../fixtures/delta.mjs';

const vectors = JSON.parse(readFileSync(new URL('../fixtures/delta-vectors.json', import.meta.url), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const independentDigest = wire => 'sha256:' + sha256(Buffer.concat([
  Buffer.from(DELTA_DIGEST_SCHEME + '\n', 'utf8'), Buffer.from(wire, 'utf8')
]));
const independentReceiptId = (identity) => 'dr1:' + sha256(Buffer.concat([
  Buffer.from(DELTA_RECEIPT_SCHEME + '\n', 'utf8'), Buffer.from(JSON.stringify([
    identity.streamId, identity.viewId, identity.lineageId,
    identity.namespaceId, identity.workspaceId, identity.accessEpoch,
    identity.protocolVersion, identity.codec,
    identity.commitId, identity.digest, identity.baseRevision, identity.revision
  ]), 'utf8')
]));
const withoutKey = (collection, key) => {
  const snapshot = baseSnapshot();
  snapshot[collection] = snapshot[collection].filter(record => logicalKeyOf(collection, record) !== key);
  return snapshot;
};

test('cross-implementation logical key vectors match literal expected values and round-trip', () => {
  assert.equal(vectors.codec, DELTA_CODEC);
  assert.equal(vectors.protocolVersion, '1.0.0-rc.2');
  assert.equal(vectors.keyVectors.length, 18);
  for (const vector of vectors.keyVectors) {
    assert.equal(encodeLogicalKey(vector.collection, vector.parts), vector.expectedKey, vector.name);
    const decoded = decodeLogicalKey(vector.collection, vector.expectedKey);
    assert.equal(decoded.ok, true, vector.name);
    assert.deepEqual(decoded.parts, vector.parts, vector.name);
    assert.equal(decoded.collection, vector.collection, vector.name);
  }
  const byName = Object.fromEntries(vectors.keyVectors.map(vector => [vector.name, vector.expectedKey]));
  assert.notEqual(byName['unicode-precomposed'], byName['unicode-decomposed']);
  assert.match(byName['unicode-precomposed'], /é/);
  assert.match(byName['unicode-decomposed'], /e\u0301/);
  assert.equal(byName['string-null'], '["null"]');
  assert.equal(byName.escapes, '["ns","type\\"x","line\\n\\\\tab\\tid"]');
});

test('record logical keys are extracted from the C08 fields for all nine collections', () => {
  const snapshot = baseSnapshot();
  assert.deepEqual(snapshot.entities.map(record => logicalKeyOf('entities', record)),
    [keys.entities.r101, keys.entities.r102]);
  assert.deepEqual(snapshot.relations.map(record => logicalKeyOf('relations', record)), [keys.relations.rel1]);
  assert.deepEqual(snapshot.bindings.map(record => logicalKeyOf('bindings', record)), [keys.bindings.b1]);
  assert.deepEqual(snapshot.evidence.map(record => logicalKeyOf('evidence', record)), [keys.evidence.ev1]);
  assert.deepEqual(snapshot.assertions.map(record => logicalKeyOf('assertions', record)), [keys.assertions.a1]);
  assert.deepEqual(snapshot.resolutions.map(record => logicalKeyOf('resolutions', record)), [keys.resolutions.r101Title]);
  assert.deepEqual(snapshot.events.map(record => logicalKeyOf('events', record)), [keys.events.e1]);
  assert.deepEqual(snapshot.capabilities.map(record => logicalKeyOf('capabilities', record)), [keys.capabilities.cap1]);
  assert.deepEqual(snapshot.coverage.map(record => logicalKeyOf('coverage', record)), [keys.coverage.cov1]);
  for (const collection of ['relations', 'bindings', 'evidence', 'assertions', 'events', 'capabilities', 'coverage']) {
    assert.throws(() => encodeLogicalKey(collection, ['a', 'b', 'c']), /arity/);
  }
  assert.throws(() => encodeLogicalKey('entities', ['ns', 'type', '']), /Unicode scalar/);
  assert.throws(() => encodeLogicalKey('entities', ['ns', 'type', 7]), /Unicode scalar/);
  assert.throws(() => logicalKeyOf('entities', { ref: { namespaceId: 'ns', type: 't', id: null } }), /Unicode scalar/);
});

test('only the compact canonical tuple codec is accepted; legacy, coerced and non-canonical keys fail closed', () => {
  const invalid = [
    ['resolutions', '[[\"ns\",\"work.requirement\",\"R-101\"],\"status\"]', 'wrong-arity'],
    ['relations', '"rel-1"', 'invalid-key'],
    ['capabilities', '"cap-1"', 'invalid-key'],
    ['coverage', '"src-1"', 'invalid-key'],
    ['events', '["e-1"]', 'ok'],
    ['entities', '["ns", "work.requirement", "R-101"]', 'non-canonical'],
    ['entities', '["ns","work.requirement","\\u0052-101"]', 'non-canonical'],
    ['entities', '["ns","work.requirement","R-101","extra"]', 'wrong-arity'],
    ['entities', '["ns","work.requirement",null]', 'invalid-key'],
    ['entities', '["ns","work.requirement",123]', 'invalid-key'],
    ['entities', '["ns","work.requirement",""]', 'invalid-key'],
    ['entities', '["ns","work.requirement","\\ud800"]', 'invalid-unicode'],
    ['entities', 'not-json', 'invalid-key'],
    ['unknown' , '["x"]', 'unknown-collection']
  ];
  for (const [collection, key, reason] of invalid) {
    const result = decodeLogicalKey(collection, key);
    if (reason === 'ok') assert.equal(result.ok, true, key);
    else {
      assert.equal(result.ok, false, key);
      assert.equal(result.reason, reason, key);
    }
  }
  // String "null" is a legal ID; actual null is rejected above.
  const ok = decodeLogicalKey('entities', '["ns","type","null"]');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.parts, ['ns', 'type', 'null']);
});

test('digest binds the exact wire bytes and domain scheme, matching an independent node:crypto oracle', () => {
  assert.equal(vectors.digestScheme, DELTA_DIGEST_SCHEME);
  const expected = vectors.digestVectors.fullWire7to10;
  assert.equal(expected, 'sha256:617a1ef9dde54e75e8e50df8503eb3b8fd3b0f1c6ea509e87b1af468021bc6a8');
  assert.equal(deltaDigest(fullWire), expected);
  assert.equal(independentDigest(fullWire), expected);
  const bytes = new TextEncoder().encode(fullWire);
  assert.equal(deltaDigest(bytes), expected);
  // Same semantics with different whitespace/key order is NOT the same submission.
  const parsed = JSON.parse(fullWire);
  const pretty = JSON.stringify({
    ...parsed,
    mutations: parsed.mutations.map(mutation => mutation.op === 'put'
      ? { value: mutation.value, reason: mutation.reason, key: mutation.key, collection: mutation.collection, op: mutation.op }
      : mutation)
  }, null, 2);
  assert.notEqual(pretty, fullWire);
  assert.equal(deltaDigest(pretty), vectors.digestVectors.semanticDuplicateWhitespaceAndKeyOrder);
  assert.equal(deltaDigest(pretty), independentDigest(pretty));
  assert.notEqual(deltaDigest(pretty), expected);
  assert.throws(() => deltaDigest('{"x":"\ud800"}'), /Unicode scalar/);
});

test('deterministic receipt identity matches literal vector, independent crypto and stream/revision inputs', () => {
  assert.equal(vectors.receiptScheme, DELTA_RECEIPT_SCHEME);
  const decoded = decodeDelta(fullWire);
  assert.equal(decoded.ok, true);
  const receipt = buildDeltaReceipt(stream, decoded.value, decoded.digest);
  assert.deepEqual(receipt, vectors.receiptVector);
  assert.equal(receipt.receiptId, 'dr1:f41a394da0b5fed326363a7877998b4aada81da6f4db87df9f6e9277504faee2');
  assert.equal(independentReceiptId(receipt), receipt.receiptId);
  assert.equal(receipt.digest, vectors.digestVectors.fullWire7to10);
  // A different stream, commit id or revision yields a different receipt identity.
  const otherCommit = buildDeltaReceipt(stream, { ...decoded.value, commitId: 'commit-other' }, decoded.digest);
  assert.notEqual(otherCommit.receiptId, receipt.receiptId);
  const otherStream = buildDeltaReceipt({ ...stream, lineageId: 'lineage-2' }, decoded.value, decoded.digest);
  assert.notEqual(otherStream.receiptId, receipt.receiptId);
  const otherRevision = buildDeltaReceipt(stream, { ...decoded.value, revision: 11 }, decoded.digest);
  assert.notEqual(otherRevision.receiptId, receipt.receiptId);
});

test('valid full Delta decodes from string or UTF-8 bytes and preserves exact value and digest', () => {
  const fromString = decodeDelta(fullWire);
  assert.equal(fromString.ok, true);
  assert.deepEqual(fromString.value, deltaEnvelope());
  assert.equal(fromString.digest, vectors.digestVectors.fullWire7to10);
  assert.deepEqual([...fromString.bytes], [...Buffer.from(fullWire, 'utf8')]);
  const fromBytes = decodeDelta(Buffer.from(fullWire, 'utf8'));
  assert.equal(fromBytes.ok, true);
  assert.deepEqual(fromBytes.value, deltaEnvelope());
  assert.equal(fromBytes.digest, fromString.digest);
  // JSON Schema integer-equivalent tokens are accepted only when exact and safe.
  const decimalBase = fullWire.replace('"baseRevision":7', '"baseRevision":7.0');
  const decodedDecimal = decodeDelta(decimalBase);
  assert.equal(decodedDecimal.ok, true);
  assert.equal(decodedDecimal.value.baseRevision, 7);
  assert.notEqual(decodedDecimal.digest, fromString.digest);
});

test('strict decoder rejects duplicate properties, lone surrogates, invalid UTF-8 and unsafe numbers', () => {
  const cases = [
    ['duplicate top-level property', fullWire.replace('"commitId":"commit-7-10"', '"commitId":"commit-7-10","commitId":"commit-x"'), 'duplicate-property'],
    ['duplicate nested record property', fullWire.replace('"data":{"title":"需求 é 😀"}', '"data":{"title":"x","title":"需求 é 😀"}'), 'duplicate-property'],
    ['duplicate escaped key property', fullWire.replace('"commitId":"commit-7-10"', '"commitId":"commit-7-10","commit\\u0049d":"commit-x"'), 'duplicate-property'],
    ['raw lone surrogate', fullWire.replace('"commit-7-10"', '"commit-\ud800"'), 'invalid-unicode'],
    ['escaped lone surrogate', fullWire.replace('"commitId":"commit-7-10"', '"commitId":"commit-\\ud800"'), 'invalid-unicode'],
    ['escaped lone low surrogate', fullWire.replace('"commitId":"commit-7-10"', '"commitId":"commit-\\udc00"'), 'invalid-unicode'],
    ['over safe integer revision', fullWire.replace('"revision":10', '"revision":9007199254740992'), 'invalid-number'],
    ['unsafe odd integer revision', fullWire.replace('"revision":10', '"revision":9007199254740993'), 'invalid-number'],
    ['rounded fraction revision', fullWire.replace('"revision":10', '"revision":9007199254740991.1'), 'invalid-number'],
    ['underflow fraction', fullWire.replace('"revision":10', '"revision":1e-400'), 'invalid-number'],
    ['huge exponent base', fullWire.replace('"baseRevision":7', '"baseRevision":1e400'), 'invalid-number'],
    ['fractional revision', fullWire.replace('"revision":10', '"revision":10.5'), 'invalid-schema'],
    ['non-increasing revision', deltaWire({ baseRevision: 10, revision: 10 }), 'invalid-revision'],
    ['decreasing revision', deltaWire({ baseRevision: 10, revision: 9 }), 'invalid-revision'],
    ['negative revision', deltaWire({ baseRevision: -1, revision: 10 }), 'invalid-schema'],
    ['wrong protocol', deltaWire({ protocolVersion: '1.0.0-rc.1' }), 'invalid-schema'],
    ['extra envelope field', JSON.stringify({ ...deltaEnvelope(), generatedAt: '2026-12-15T02:00:00Z' }), 'invalid-schema'],
    ['unknown collection', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'diagnostics', key: '["x"]', reason: 'retire' }] })), 'invalid-schema'],
    ['unknown mutation field', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'events', key: '["e-1"]', reason: 'retire', extra: 1 }] })), 'invalid-schema'],
    ['put missing value', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'put', collection: 'events', key: '["e-1"]', reason: 'upsert' }] })), 'invalid-mutation'],
    ['remove carries value', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'events', key: '["e-1"]', reason: 'retire', value: null }] })), 'invalid-mutation'],
    ['remove reason upsert', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'events', key: '["e-1"]', reason: 'upsert' }] })), 'invalid-mutation'],
    ['put invalid record schema', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'put', collection: 'relations', key: '["rel-x"]', reason: 'upsert', value: { id: 'rel-x' } }] })), 'invalid-record'],
    ['record with numeric id', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'put', collection: 'events', key: '["e-9"]', reason: 'upsert', value: { ...JSON.parse(JSON.stringify(deltaEnvelope())).mutations[6].value, id: 9 } }] })), 'invalid-record'],
    ['key does not match record', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'put', collection: 'events', key: '["e-9"]', reason: 'upsert', value: JSON.parse(fullWire).mutations.find(m => m.collection === 'events' && m.op === 'put').value }] })), 'key-record-mismatch'],
    ['legacy nested resolution key', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'resolutions', key: '[[\"ns-a\",\"work.requirement\",\"R-101\"],\"title\"]', reason: 'evict' }] })), 'invalid-key'],
    ['raw event id key', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'events', key: 'e-1', reason: 'retract' }] })), 'invalid-key'],
    ['non-canonical spaced key', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'events', key: '["e-1", "x"]', reason: 'retract' }] })), 'invalid-key'],
    ['null tuple component key', JSON.stringify(deltaEnvelope({ mutations: [{ op: 'remove', collection: 'relations', key: '["rel-1",null]', reason: 'retract' }] })), 'invalid-key'],
    ['trailing garbage', fullWire + '{}', 'invalid-json'],
    ['truncated JSON', fullWire.slice(0, -1), 'invalid-json'],
    ['BOM prefix', '\ufeff' + fullWire, 'invalid-json']
  ];
  for (const [name, wire, failure] of cases) {
    assert.deepEqual(decodeDelta(wire), { ok: false, failure }, name);
  }
  assert.deepEqual(decodeDelta(new Uint8Array([0x7b, 0xff, 0x7d])), { ok: false, failure: 'invalid-encoding' });
  assert.deepEqual(decodeDelta(new Uint8Array([0x7b, 0x7d, 0x00])), { ok: false, failure: 'invalid-json' });
});

test('authorized Snapshot decoder enforces strict bytes, rc.2 schema, scope and full semantic closure', () => {
  const raw = JSON.stringify(baseSnapshot());
  const ok = decodeAuthorizedSnapshot(raw, stream);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, baseSnapshot());
  assert.equal(decodeAuthorizedSnapshot(Buffer.from(raw, 'utf8'), stream).ok, true);
  for (const scope of [
    { ...stream, namespaceId: 'ns-b' }, { ...stream, workspaceId: 'ws-b' }, { ...stream, accessEpoch: 'epoch-2' }
  ]) {
    assert.deepEqual(decodeAuthorizedSnapshot(raw, scope), { ok: false, failure: 'scope-mismatch' });
  }
  assert.deepEqual(decodeAuthorizedSnapshot(raw.replace('"revision":7', '"revision":7,"revision":7'), stream),
    { ok: false, failure: 'duplicate-property' });
  assert.deepEqual(decodeAuthorizedSnapshot(raw.replace('"revision":7', '"revision":9007199254740992'), stream),
    { ok: false, failure: 'invalid-number' });
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify({ ...baseSnapshot(), protocolVersion: '1.0.0-rc.1' }), stream),
    { ok: false, failure: 'invalid-schema' });
  // Residual dangling reference after removing the referenced entity.
  const dangling = withoutKey('entities', keys.entities.r102);
  assert.equal(dangling.relations.length, 1);
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(dangling), stream), { ok: false, failure: 'invalid-snapshot' });
  // Evidence closure: a relation still naming removed evidence must fail.
  const missingEvidence = baseSnapshot();
  missingEvidence.evidence = [];
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(missingEvidence), stream), { ok: false, failure: 'invalid-snapshot' });
  // Duplicate entity key in Snapshot.
  const duplicate = baseSnapshot();
  duplicate.entities = [...duplicate.entities, { ...duplicate.entities[0] }];
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(duplicate), stream), { ok: false, failure: 'invalid-snapshot' });
  // Active binding with duplicate external identity.
  const duplicateBinding = baseSnapshot();
  duplicateBinding.bindings = [...duplicateBinding.bindings, { ...duplicateBinding.bindings[0], id: 'b-dup' }];
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(duplicateBinding), stream), { ok: false, failure: 'invalid-snapshot' });
  // Event arrival rule from public validate.py.
  const missingArrival = baseSnapshot();
  delete missingArrival.events[0].arrival;
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(missingArrival), stream), { ok: false, failure: 'invalid-snapshot' });
});

test('extension registry mirror equals the frozen public registry and registered core rules are enforced', () => {
  const frozen = JSON.parse(readFileSync(new URL('../../reference/S1-RC02-05/registry/extension-registry.json', import.meta.url), 'utf8'));
  assert.deepEqual(JSON.parse(JSON.stringify(RC02_EXTENSION_REGISTRY)), frozen);
  const extension = {
    ref: { namespaceId: 'ns-a', type: 'enterprise.example.sql-review', id: 'sql-1' },
    revision: 'r1',
    sourceRefs: [{ sourceInstanceId: 'src-1', resourceType: 'review', externalId: 'SQL-1' }],
    baseType: 'work.activity',
    extensionVersion: '1.0.0',
    data: { title: 'Script review', subject: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' }, scriptVersion: '2026.12' }
  };
  const withExtension = snapshot => ({ ...snapshot, entities: [...snapshot.entities, extension] });
  assert.equal(decodeAuthorizedSnapshot(JSON.stringify(withExtension(baseSnapshot())), stream).ok, true);
  for (const [name, patch] of [
    ['unregistered type', { ref: { namespaceId: 'ns-a', type: 'enterprise.unknown', id: 'x' } }],
    ['missing baseType', { baseType: 'work.defect' }],
    ['wrong extension version', { extensionVersion: '2.0.0' }],
    ['missing extension required data', { data: { title: 'Script review', subject: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' } } }],
    ['extra extension data', { data: { ...extension.data, unknown: true } }]
  ]) {
    const snapshot = withExtension(baseSnapshot());
    snapshot.entities = snapshot.entities.map(entity => entity.ref.type === extension.ref.type ? { ...entity, ...patch } : entity);
    assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(snapshot), stream), { ok: false, failure: 'invalid-snapshot' }, name);
  }
});

test('public rc.2 default fixture satisfies the ported validate.py invariants', () => {
  const raw = readFileSync(new URL('../../reference/S1-RC02-05/fixtures/default.json', import.meta.url), 'utf8');
  const fixture = JSON.parse(raw);
  const expected = { namespaceId: fixture.namespaceId, workspaceId: fixture.workspaceId, accessEpoch: 'fixture-only' };
  const decoded = decodeAuthorizedSnapshot(raw, expected);
  assert.equal(decoded.ok, true, decoded.ok ? '' : decoded.failure);
  assert.equal(decoded.value.entities.length, 403);
  assert.equal(decoded.value.generatedAt, fixture.generatedAt);
  assert.equal(decoded.value.revision, fixture.revision);
});

test('after literal fixture carries the expected Unicode and baseline metadata', () => {
  const after = afterSnapshot();
  assert.equal(after.revision, 10);
  assert.equal(after.generatedAt, baseSnapshot().generatedAt);
  assert.equal(encodeLogicalKey('entities', ['ns-a', 'work.requirement', 'R-103-需求-😀']), keys.entities.unicode);
});

test('exact instant comparison rejects sub-millisecond reversals, invalid calendar years and bad offsets', () => {
  const instant = value => ({ kind: 'instant', value });
  const date = value => ({ kind: 'date', value, calendarRef: 'gregorian' });
  const interval = (start, end) => ({ kind: 'interval', start, end });
  const uncertain = (earliest, latest) => ({ kind: 'uncertain', earliest, latest });
  const withValidTime = value => {
    const snapshot = baseSnapshot();
    snapshot.assertions[0].validTime = value;
    return snapshot;
  };
  const withActivityTimes = (startedAt, endedAt) => {
    const snapshot = baseSnapshot();
    snapshot.entities.push({
      ref: { namespaceId: 'ns-a', type: 'work.activity', id: 'ACT-1' },
      revision: 'r1',
      sourceRefs: [{ sourceInstanceId: 'src-1', resourceType: 'activity', externalId: 'ACT-1' }],
      data: { title: 'Tracked activity', subject: { ...baseSnapshot().entities[0].ref }, startedAt, endedAt }
    });
    return snapshot;
  };

  // Reviewer counterexample: Date.parse used to collapse both to the same millisecond.
  const reversedMicro = interval(instant('2026-12-15T03:00:00.000900Z'), instant('2026-12-15T03:00:00.000100Z'));
  const reversedMicroSnapshot = withValidTime(reversedMicro);
  assert.deepEqual(validateSnapshotSemantics(reversedMicroSnapshot), { ok: false, error: 'reversed temporal bounds' });
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(reversedMicroSnapshot), stream), { ok: false, failure: 'invalid-snapshot' });

  const reversedNano = interval(instant('2026-12-15T03:00:00.000000900Z'), instant('2026-12-15T03:00:00.000000100Z'));
  assert.equal(validateSnapshotSemantics(withValidTime(reversedNano)).ok, false);
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(withValidTime(reversedNano)), stream), { ok: false, failure: 'invalid-snapshot' });
  const reversedPico = interval(instant('2026-12-15T03:00:00.0000000002Z'), instant('2026-12-15T03:00:00.0000000001Z'));
  assert.equal(validateSnapshotSemantics(withValidTime(reversedPico)).ok, false);

  const reversedUncertain = uncertain(instant('2026-12-15T03:00:00.000900Z'), instant('2026-12-15T03:00:00.000100Z'));
  assert.deepEqual(validateSnapshotSemantics(withValidTime(reversedUncertain)), { ok: false, error: 'reversed temporal bounds' });
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(withValidTime(reversedUncertain)), stream), { ok: false, failure: 'invalid-snapshot' });

  const reversedActivity = withActivityTimes(instant('2026-12-15T03:00:00.000900Z'), instant('2026-12-15T03:00:00.000100Z'));
  assert.deepEqual(validateSnapshotSemantics(reversedActivity), { ok: false, error: 'reversed temporal bounds' });
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(reversedActivity), stream), { ok: false, failure: 'invalid-snapshot' });
  const reversedActivityNano = withActivityTimes(instant('2026-12-15T03:00:00.123456789Z'), instant('2026-12-15T03:00:00.123456788Z'));
  assert.equal(validateSnapshotSemantics(reversedActivityNano).ok, false);

  // Forward/equal instants and offset normalization remain valid.
  for (const value of [
    interval(instant('2026-12-15T03:00:00.000100Z'), instant('2026-12-15T03:00:00.000900Z')),
    interval(instant('2026-12-15T03:00:00.000000100Z'), instant('2026-12-15T03:00:00.000000900Z')),
    interval(instant('2026-12-15T03:00:00.000900+08:00'), instant('2026-12-14T19:00:00.000900Z')),
    interval(instant('2026-12-14T19:00:00.000900Z'), instant('2026-12-15T03:00:00.000900+08:00')),
    interval(instant('2026-12-15T23:59:59.999999999+23:59'), instant('2026-12-15T23:59:59.999999999+23:59')),
    uncertain(instant('2026-12-14T19:00:00.000100Z'), instant('2026-12-15T03:00:00.000900+08:00')),
    interval(instant('0001-01-01T00:00:00.000000000Z'), instant('9999-12-31T23:59:59.999999999Z')),
    interval(date('0001-01-01'), date('9999-12-31')),
    interval(date('2024-02-29'), date('2024-02-29')),
    interval(instant('2026-12-15t03:00:00z'), instant('2026-12-15 03:00:00Z')),
    interval(instant('2026-12-15T03:00:00+00:00'), instant('2026-12-15T03:00:00-00:00'))
  ]) {
    const snapshot = withValidTime(value);
    assert.deepEqual(validateSnapshotSemantics(snapshot), { ok: true }, JSON.stringify(value));
    assert.equal(decodeAuthorizedSnapshot(JSON.stringify(snapshot), stream).ok, true, JSON.stringify(value));
  }
  assert.equal(validateSnapshotSemantics(withActivityTimes(
    instant('2026-12-15T03:00:00.000100+08:00'), instant('2026-12-14T19:00:00.000900Z')
  )).ok, true);

  // Reversed intervals across timezone offsets (not just unequal strings).
  for (const value of [
    interval(instant('2026-12-15T03:00:00.000900+08:00'), instant('2026-12-14T19:00:00.000100Z')),
    interval(date('2024-03-01'), date('2024-02-29'))
  ]) {
    const snapshot = withValidTime(value);
    assert.equal(validateSnapshotSemantics(snapshot).ok, false, JSON.stringify(value));
    assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(snapshot), stream), { ok: false, failure: 'invalid-snapshot' }, JSON.stringify(value));
  }

  // Year zero is rejected by both direct full validation and schema decoding.
  for (const value of [
    interval(date('0000-01-01'), date('0001-01-01')),
    interval(date('0000-12-31'), date('0000-12-31')),
    interval(instant('0000-01-01T00:00:00Z'), instant('0001-01-01T00:00:00Z')),
    date('0000-01-01'),
    instant('0000-12-31T23:59:59Z')
  ]) {
    const snapshot = withValidTime(value);
    assert.equal(validateSnapshotSemantics(snapshot).ok, false, JSON.stringify(value));
    assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(snapshot), stream), { ok: false, failure: 'invalid-schema' }, JSON.stringify(value));
  }
  // Strict RFC 3339 offset profile: only Z/z or ±HH:MM are accepted. ISO-only
  // ±HH/±HHMM, second offsets and Python 3.10-isms such as "+08:60", ".Z",
  // naive timestamps and missing seconds fail closed at the schema boundary.
  for (const value of [
    instant('2026-12-15T03:00:00+0800'),
    instant('2026-12-15T03:00:00+08'),
    instant('2026-12-15T03:00:00-0530'),
    instant('2026-12-15T03:00:00-05'),
    instant('2026-12-15T03:00:00+08:00:00'),
    instant('2026-12-15T03:00:00+080000'),
    instant('2026-12-15T03:00:00+08:60'),
    instant('2026-12-15T03:00:00-00:60'),
    instant('2026-12-15T03:00:00.Z'),
    instant('2026-12-15T03:00:00.'),
    instant('2026-12-15T03:00:00'),
    instant('2026-12-15T03:00Z'),
    instant('2026-12-15T03:00:00,123Z'),
    interval(instant('2026-12-15T03:00:00.000900+0800'), instant('2026-12-15T03:00:00.000100+0800')),
    interval(instant('2026-12-15T03:00:00.000900+08'), instant('2026-12-14T19:00:00.000100Z'))
  ]) {
    const snapshot = withValidTime(value);
    assert.equal(validateSnapshotSemantics(snapshot).ok, false, JSON.stringify(value));
    assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(snapshot), stream), { ok: false, failure: 'invalid-schema' }, JSON.stringify(value));
  }
  // Leap second, hour 24, invalid calendar days and out-of-range offsets fail closed.
  for (const value of [
    instant('2026-12-15T23:59:60Z'),
    instant('2026-12-15T24:00:00Z'),
    instant('2026-12-15T03:00:00+24:00'),
    instant('2026-12-15T03:00:00+08:60'),
    date('2026-02-29'),
    date('1900-02-29')
  ]) {
    const snapshot = withValidTime(value);
    assert.equal(validateSnapshotSemantics(snapshot).ok, false, JSON.stringify(value));
    assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(snapshot), stream), { ok: false, failure: 'invalid-schema' }, JSON.stringify(value));
  }
  // A malformed generatedAt instant is rejected as well.
  const badGeneratedAt = baseSnapshot();
  badGeneratedAt.generatedAt = '0000-01-01T00:00:00Z';
  assert.equal(validateSnapshotSemantics(badGeneratedAt).ok, false);
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(badGeneratedAt), stream), { ok: false, failure: 'invalid-schema' });
});

test('long fractional seconds compare exactly and linearly (no quadratic tail-zero trimming)', () => {
  const instant = value => ({ kind: 'instant', value });
  const interval = (start, end) => ({ kind: 'interval', start, end });
  const withValidTime = value => {
    const snapshot = baseSnapshot();
    snapshot.assertions[0].validTime = value;
    return snapshot;
  };
  const zeros = '0'.repeat(20000);
  const prefix = '2026-12-15T03:00:00.';
  // Reviewer counterexample: 20k leading zeros followed by non-zero digits.
  const reversed = withValidTime(interval(instant(prefix + zeros + '2Z'), instant(prefix + zeros + '1Z')));
  let started = performance.now();
  const semantic = validateSnapshotSemantics(reversed);
  const semanticMs = performance.now() - started;
  assert.deepEqual(semantic, { ok: false, error: 'reversed temporal bounds' });
  const serialized = JSON.stringify(reversed);
  started = performance.now();
  const decoded = decodeAuthorizedSnapshot(serialized, stream);
  const decodeSnapshotMs = performance.now() - started;
  assert.deepEqual(decoded, { ok: false, failure: 'invalid-snapshot' });
  // O(n^2) tail-zero regex work took ~hundreds of ms at n=20k and seconds at
  // larger n; exact linear handling stays far below this robust threshold.
  assert.ok(semanticMs < 250, `20k-digit validation took ${semanticMs.toFixed(1)}ms`);
  assert.ok(decodeSnapshotMs < 500, `20k-digit snapshot decode took ${decodeSnapshotMs.toFixed(1)}ms`);

  // Forward, equal and trailing-zero-equivalent 20k-digit fractions are exact.
  const forward = withValidTime(interval(instant(prefix + zeros + '1Z'), instant(prefix + zeros + '2Z')));
  assert.deepEqual(validateSnapshotSemantics(forward), { ok: true });
  assert.equal(decodeAuthorizedSnapshot(JSON.stringify(forward), stream).ok, true);
  for (const value of [
    interval(instant(prefix + '2' + zeros + 'Z'), instant(prefix + '2Z')),
    interval(instant(prefix + '2Z'), instant(prefix + '2' + zeros + 'Z')),
    interval(instant(prefix + zeros + '2Z'), instant(prefix + zeros + '2' + zeros + 'Z'))
  ]) {
    assert.deepEqual(validateSnapshotSemantics(withValidTime(value)), { ok: true });
    assert.equal(decodeAuthorizedSnapshot(JSON.stringify(withValidTime(value)), stream).ok, true);
  }
  // One more leading zero still reverses the order exactly.
  const deeper = withValidTime(interval(instant(prefix + zeros + '2Z'), instant(prefix + zeros + '02Z')));
  assert.deepEqual(validateSnapshotSemantics(deeper), { ok: false, error: 'reversed temporal bounds' });
  assert.deepEqual(decodeAuthorizedSnapshot(JSON.stringify(deeper), stream), { ok: false, failure: 'invalid-snapshot' });
});

test('BOM is rejected identically for string and UTF-8 bytes on Delta and Snapshot; no-BOM bytes stay valid', () => {
  const BOM = '\ufeff';
  const bomBytes = Buffer.from([0xef, 0xbb, 0xbf]);
  const rawDelta = Buffer.from(fullWire, 'utf8');
  const rawSnapshot = Buffer.from(JSON.stringify(baseSnapshot()), 'utf8');
  for (const [label, wire] of [
    ['delta string BOM', BOM + fullWire],
    ['delta bytes BOM', Buffer.concat([bomBytes, rawDelta])],
    ['delta TextEncoder BOM', new TextEncoder().encode(BOM + fullWire)],
    ['delta whitespace then BOM bytes', Buffer.concat([Buffer.from(' \t'), bomBytes, rawDelta])]
  ]) {
    assert.deepEqual(decodeDelta(wire), { ok: false, failure: 'invalid-json' }, label);
  }
  for (const [label, wire] of [
    ['snapshot string BOM', BOM + rawSnapshot.toString('utf8')],
    ['snapshot bytes BOM', Buffer.concat([bomBytes, rawSnapshot])],
    ['snapshot TextEncoder BOM', new TextEncoder().encode(BOM + rawSnapshot.toString('utf8'))]
  ]) {
    assert.deepEqual(decodeAuthorizedSnapshot(wire, stream), { ok: false, failure: 'invalid-json' }, label);
  }
  // Exactly the same bytes without the BOM still decode and bind their digest.
  assert.equal(decodeDelta(rawDelta).ok, true);
  assert.equal(decodeDelta(rawDelta).digest, vectors.digestVectors.fullWire7to10);
  assert.equal(decodeAuthorizedSnapshot(rawSnapshot, stream).ok, true);
  // U+FEFF remains a legal scalar inside a JSON string value, for both entries.
  const inside = fullWire.replace('"commitId":"commit-7-10"', '"commitId":"\ufeffcommit-7-10"');
  const insideFromString = decodeDelta(inside);
  const insideFromBytes = decodeDelta(Buffer.from(inside, 'utf8'));
  assert.equal(insideFromString.ok, true);
  assert.equal(insideFromBytes.ok, true);
  assert.equal(insideFromString.digest, insideFromBytes.digest);
  assert.equal(insideFromString.value.commitId, '\ufeffcommit-7-10');
});
