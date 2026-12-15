import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDeltaReceipt,
  decodeDelta,
  decideDeltaSubmission,
  encodeLogicalKey,
  logicalKeyOf,
  stageDeltaSnapshot,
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
import vectors from '../fixtures/delta-vectors.json' with { type: 'json' };

const collections = ['entities', 'relations', 'bindings', 'evidence', 'assertions', 'resolutions', 'events', 'capabilities', 'coverage'];
const source = (externalId = 'E-1') => ({ sourceInstanceId: 'src-1', resourceType: 'requirement', externalId });
const r102 = { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-102' };

function keysOf(snapshot) {
  return Object.fromEntries(collections.map(collection =>
    [collection, snapshot[collection].map(record => logicalKeyOf(collection, record))]));
}

function decodeValid(envelope) {
  const decoded = decodeDelta(JSON.stringify(envelope));
  assert.equal(decoded.ok, true, decoded.ok ? '' : decoded.failure);
  return decoded.value;
}

let revisionSequence = 0;
function envelopeFor(current, mutations, overrides = {}) {
  revisionSequence += 1;
  return deltaEnvelope({
    baseRevision: current.revision,
    revision: current.revision + 1,
    commitId: 'commit-unit-' + revisionSequence,
    mutations,
    ...overrides
  });
}

function stageOk(current, mutations, overrides = {}) {
  const delta = decodeValid(envelopeFor(current, mutations, overrides));
  const staged = stageDeltaSnapshot(current, delta);
  assert.equal(staged.ok, true, staged.ok ? '' : JSON.stringify(staged));
  return staged.snapshot;
}

function stageEnvelope(current, envelope) {
  return stageDeltaSnapshot(current, decodeValid(envelope));
}

test('full 7 -> 10 batch matches literal before/after sets, keeps baseline time and is immutable', () => {
  const before = baseSnapshot();
  const beforeCopy = structuredClone(before);
  const decoded = decodeDelta(fullWire);
  assert.equal(decoded.ok, true);
  const staged = stageDeltaSnapshot(before, decoded.value);
  assert.equal(staged.ok, true, staged.ok ? '' : JSON.stringify(staged));
  assert.deepEqual(staged.snapshot, afterSnapshot());
  assert.deepEqual(before, beforeCopy, 'staging must not mutate the current snapshot');
  assert.equal(staged.snapshot.revision, 10);
  assert.equal(staged.snapshot.generatedAt, '2026-12-15T02:00:00Z');
  assert.equal(validateSnapshotSemantics(staged.snapshot).ok, true);
  const beforeKeys = keysOf(baseSnapshot());
  const afterKeys = keysOf(staged.snapshot);
  assert.deepEqual(beforeKeys, vectors.setDiffVector.before);
  assert.deepEqual(afterKeys, vectors.setDiffVector.after);
  for (const collection of collections) {
    const beforeSet = new Set(beforeKeys[collection]);
    const afterSet = new Set(afterKeys[collection]);
    assert.ok([...beforeSet].some(key => !afterSet.has(key)), collection + ' should have a removed key');
    assert.ok([...afterSet].some(key => !beforeSet.has(key)), collection + ' should have an added key');
  }
});

test('each of the nine collections performs put and remove with literal before/after sets', () => {
  const entityR103 = {
    ref: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-103' }, revision: 'r2',
    sourceRefs: [source('E-3')], data: { title: '需求 é 😀' }
  };
  const keyR103 = '["ns-a","work.requirement","R-103"]';
  const rel102 = {
    id: 'rel-102', type: 'contains', from: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' },
    to: r102, sourceRefs: [source('E-1')], evidenceRefs: ['ev-1']
  };
  const binding2 = {
    id: 'b-2', canonicalRef: r102, externalIdentity: source('E-2'), state: 'active', evidenceRefs: ['ev-1']
  };
  const evidence3 = { id: 'ev-3', source: source('E-9'), observedAt: '2026-12-15T04:00:00Z' };
  const assertion3 = {
    id: 'a-3', subject: r102, property: 'title', value: 'Pilot rollout', formation: 'observed',
    authority: 'enterprise', evidenceRefs: ['ev-1'], observedAt: '2026-12-15T01:00:00Z'
  };
  const resolution2 = {
    subject: r102, property: 'title', state: 'resolved', value: 'Pilot rollout', selectedAssertions: ['a-3'],
    policyRef: 'policy-1', policyVersion: 'v1'
  };
  const event3 = {
    id: 'e-3', type: 'work.requirement.updated', subject: r102,
    occurredAt: { kind: 'instant', value: '2026-12-15T01:00:00Z' }, observedAt: '2026-12-15T01:00:00Z',
    sourceRefs: [source('E-2')], evidenceRefs: ['ev-1'], detection: 'native', arrival: 'live', label: 'Updated'
  };
  const capability2 = {
    key: 'cap-2', platform: 'supported', access: 'allowed', implementation: 'ready', health: 'ready', coverage: 'ctx-1'
  };
  const coverage3 = { sourceInstanceId: 'src-1', scope: 'issues', state: 'partial', cursor: 'cursor-i' };

  const scenarios = [
    {
      name: 'entities put', collection: 'entities', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'entities', key: keyR103, reason: 'upsert', value: entityR103 },
      expected: [keys.entities.r101, keys.entities.r102, keyR103]
    },
    {
      name: 'entities remove', collection: 'entities',
      current: () => { const value = baseSnapshot(); value.relations = []; return value; },
      mutation: { op: 'remove', collection: 'entities', key: keys.entities.r102, reason: 'retire' },
      expected: [keys.entities.r101]
    },
    {
      name: 'relations put', collection: 'relations', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'relations', key: '["rel-102"]', reason: 'upsert', value: rel102 },
      expected: [keys.relations.rel1, '["rel-102"]']
    },
    {
      name: 'relations remove', collection: 'relations', current: () => baseSnapshot(),
      mutation: { op: 'remove', collection: 'relations', key: keys.relations.rel1, reason: 'retract' },
      expected: []
    },
    {
      name: 'bindings put', collection: 'bindings', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'bindings', key: '["b-2"]', reason: 'upsert', value: binding2 },
      expected: [keys.bindings.b1, '["b-2"]']
    },
    {
      name: 'bindings remove', collection: 'bindings', current: () => baseSnapshot(),
      mutation: { op: 'remove', collection: 'bindings', key: keys.bindings.b1, reason: 'retire' },
      expected: []
    },
    {
      name: 'evidence put', collection: 'evidence', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'evidence', key: '["ev-3"]', reason: 'upsert', value: evidence3 },
      expected: [keys.evidence.ev1, '["ev-3"]']
    },
    {
      name: 'evidence remove', collection: 'evidence',
      current: () => stageOk(baseSnapshot(), [
        { op: 'put', collection: 'evidence', key: '["ev-3"]', reason: 'upsert', value: evidence3 }
      ]),
      mutation: { op: 'remove', collection: 'evidence', key: '["ev-3"]', reason: 'retract' },
      expected: [keys.evidence.ev1]
    },
    {
      name: 'assertions put', collection: 'assertions', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'assertions', key: '["a-3"]', reason: 'upsert', value: assertion3 },
      expected: [keys.assertions.a1, '["a-3"]']
    },
    {
      name: 'assertions remove', collection: 'assertions',
      current: () => stageOk(baseSnapshot(), [
        { op: 'put', collection: 'assertions', key: '["a-3"]', reason: 'upsert', value: assertion3 }
      ]),
      mutation: { op: 'remove', collection: 'assertions', key: '["a-3"]', reason: 'retract' },
      expected: [keys.assertions.a1]
    },
    {
      name: 'resolutions put', collection: 'resolutions',
      current: () => stageOk(baseSnapshot(), [
        { op: 'put', collection: 'assertions', key: '["a-3"]', reason: 'upsert', value: assertion3 }
      ]),
      mutation: {
        op: 'put', collection: 'resolutions', key: '["ns-a","work.requirement","R-102","title"]',
        reason: 'upsert', value: resolution2
      },
      expected: [keys.resolutions.r101Title, '["ns-a","work.requirement","R-102","title"]']
    },
    {
      name: 'resolutions remove', collection: 'resolutions', current: () => baseSnapshot(),
      mutation: { op: 'remove', collection: 'resolutions', key: keys.resolutions.r101Title, reason: 'evict' },
      expected: []
    },
    {
      name: 'events put', collection: 'events', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'events', key: '["e-3"]', reason: 'upsert', value: event3 },
      expected: [keys.events.e1, '["e-3"]']
    },
    {
      name: 'events remove', collection: 'events', current: () => baseSnapshot(),
      mutation: { op: 'remove', collection: 'events', key: keys.events.e1, reason: 'retract' },
      expected: []
    },
    {
      name: 'capabilities put', collection: 'capabilities', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'capabilities', key: '["cap-2"]', reason: 'upsert', value: capability2 },
      expected: [keys.capabilities.cap1, '["cap-2"]']
    },
    {
      name: 'capabilities remove', collection: 'capabilities', current: () => baseSnapshot(),
      mutation: { op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict' },
      expected: []
    },
    {
      name: 'coverage put', collection: 'coverage', current: () => baseSnapshot(),
      mutation: { op: 'put', collection: 'coverage', key: '["src-1","issues"]', reason: 'upsert', value: coverage3 },
      expected: [keys.coverage.cov1, '["src-1","issues"]']
    },
    {
      name: 'coverage remove', collection: 'coverage', current: () => baseSnapshot(),
      mutation: { op: 'remove', collection: 'coverage', key: keys.coverage.cov1, reason: 'retire' },
      expected: []
    }
  ];

  for (const scenario of scenarios) {
    const current = structuredClone(scenario.current());
    const beforeKeys = keysOf(current);
    const overrides = scenario.collection === 'events' && scenario.mutation.op === 'put'
      ? { cause: 'business' } : {};
    const delta = decodeValid(envelopeFor(current, [scenario.mutation], overrides));
    const staged = stageDeltaSnapshot(current, delta);
    assert.equal(staged.ok, true, scenario.name + ': ' + (staged.ok ? '' : JSON.stringify(staged)));
    const afterKeys = keysOf(staged.snapshot);
    assert.deepEqual(afterKeys[scenario.collection], scenario.expected, scenario.name);
    for (const collection of collections) {
      if (collection !== scenario.collection) assert.deepEqual(afterKeys[collection], beforeKeys[collection], scenario.name + ' ' + collection);
    }
    assert.equal(staged.snapshot.revision, current.revision + 1, scenario.name);
    assert.equal(staged.snapshot.generatedAt, current.generatedAt, scenario.name);
    assert.equal(validateSnapshotSemantics(staged.snapshot).ok, true, scenario.name);
  }
});

test('Unicode NFC and NFD entity ids stay distinct through put and selective removal', () => {
  const nfcId = '\u00e9';
  const nfdId = 'e\u0301';
  const astralId = '😀';
  const nfcKey = '["ns-a","work.requirement","\u00e9"]';
  const nfdKey = '["ns-a","work.requirement","e\u0301"]';
  const astralKey = '["ns-a","work.requirement","😀"]';
  assert.notEqual(nfcKey, nfdKey);
  const entity = (id, externalId) => ({
    ref: { namespaceId: 'ns-a', type: 'work.requirement', id }, revision: 'r1',
    sourceRefs: [source(externalId)], data: { title: id }
  });
  const mutations = [
    { op: 'put', collection: 'entities', key: nfcKey, reason: 'upsert', value: entity(nfcId, 'E-NFC') },
    { op: 'put', collection: 'entities', key: nfdKey, reason: 'upsert', value: entity(nfdId, 'E-NFD') },
    { op: 'put', collection: 'entities', key: astralKey, reason: 'upsert', value: entity(astralId, 'E-ASTRAL') }
  ];
  const after = stageOk(baseSnapshot(), mutations);
  const afterKeys = keysOf(after).entities;
  assert.deepEqual(afterKeys, [keys.entities.r101, keys.entities.r102, nfcKey, nfdKey, astralKey]);
  assert.equal(afterKeys.filter(key => key === nfcKey).length, 1);
  assert.equal(afterKeys.filter(key => key === nfdKey).length, 1);
  assert.notEqual(after.entities[2].ref.id, after.entities[3].ref.id);
  assert.equal(after.entities[2].data.title, nfcId);
  assert.equal(after.entities[3].data.title, nfdId);
  const removed = stageOk(after, [{ op: 'remove', collection: 'entities', key: nfcKey, reason: 'retire' }]);
  assert.deepEqual(keysOf(removed).entities, [keys.entities.r101, keys.entities.r102, nfdKey, astralKey]);
});

test('single delete of a referenced entity fails with zero update; joint deletion in one batch succeeds', () => {
  const single = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-single-delete',
    mutations: [{ op: 'remove', collection: 'entities', key: keys.entities.r102, reason: 'retire' }]
  }));
  assert.equal(single.ok, false);
  assert.equal(single.reason, 'invalid-result');
  assert.match(single.detail, /dangling reference/);
  const joint = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-joint-delete',
    mutations: [
      { op: 'remove', collection: 'relations', key: keys.relations.rel1, reason: 'retract' },
      { op: 'remove', collection: 'entities', key: keys.entities.r102, reason: 'retire' }
    ]
  }));
  assert.equal(joint.ok, true, joint.ok ? '' : JSON.stringify(joint));
  assert.deepEqual(keysOf(joint.snapshot).entities, [keys.entities.r101]);
  assert.deepEqual(keysOf(joint.snapshot).relations, []);
  assert.equal(validateSnapshotSemantics(joint.snapshot).ok, true);
});

test('residual dangling references and half-removals fail; complete joint evidence deletion succeeds', () => {
  // Remove evidence and one dependent only: relation/binding/event/resolution still dangle.
  const residual = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-residual',
    mutations: [
      { op: 'remove', collection: 'evidence', key: keys.evidence.ev1, reason: 'retract' },
      { op: 'remove', collection: 'assertions', key: keys.assertions.a1, reason: 'retract' }
    ]
  }));
  assert.equal(residual.ok, false);
  assert.equal(residual.reason, 'invalid-result');
  // Put relation whose target entity does not exist.
  const danglingPut = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-dangling-put',
    mutations: [{
      op: 'put', collection: 'relations', key: '["rel-x"]', reason: 'upsert',
      value: { id: 'rel-x', type: 'contains', from: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' }, to: { namespaceId: 'ns-a', type: 'work.requirement', id: 'missing' }, sourceRefs: [source('E-1')] }
    }]
  }));
  assert.equal(danglingPut.ok, false);
  assert.equal(danglingPut.reason, 'invalid-result');
  assert.match(danglingPut.detail, /dangling reference/);
  // Updating an existing event to a missing subject fails final closure.
  const badUpdate = baseSnapshot();
  const event = { ...structuredClone(badUpdate.events[0]), subject: { namespaceId: 'ns-a', type: 'work.requirement', id: 'missing' } };
  const updatedEvent = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-bad-update',
    mutations: [{ op: 'put', collection: 'events', key: keys.events.e1, reason: 'correct', value: event }]
  }));
  assert.equal(updatedEvent.ok, false);
  assert.equal(updatedEvent.reason, 'invalid-result');
  // Complete joint delete with all dependents in one batch.
  const complete = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-joint-evidence',
    mutations: [
      { op: 'remove', collection: 'relations', key: keys.relations.rel1, reason: 'retract' },
      { op: 'remove', collection: 'bindings', key: keys.bindings.b1, reason: 'retire' },
      { op: 'remove', collection: 'assertions', key: keys.assertions.a1, reason: 'retract' },
      { op: 'remove', collection: 'resolutions', key: keys.resolutions.r101Title, reason: 'evict' },
      { op: 'remove', collection: 'events', key: keys.events.e1, reason: 'retract' },
      { op: 'remove', collection: 'evidence', key: keys.evidence.ev1, reason: 'retract' }
    ]
  }));
  assert.equal(complete.ok, true, complete.ok ? '' : JSON.stringify(complete));
  assert.deepEqual(keysOf(complete.snapshot).evidence, []);
  assert.deepEqual(keysOf(complete.snapshot).relations, []);
});

test('duplicate logical keys in one batch are rejected; the same tuple in different collections is independent', () => {
  const entity = {
    ref: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-103' }, revision: 'r1',
    sourceRefs: [source('E-3')], data: { title: 'One' }
  };
  const duplicatePut = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-dup-put',
    mutations: [
      { op: 'put', collection: 'entities', key: '["ns-a","work.requirement","R-103"]', reason: 'upsert', value: entity },
      { op: 'put', collection: 'entities', key: '["ns-a","work.requirement","R-103"]', reason: 'upsert', value: { ...entity, data: { title: 'Two' } } }
    ]
  }));
  assert.deepEqual(duplicatePut, { ok: false, reason: 'duplicate-mutation-key' });
  const putRemove = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-dup-remove',
    mutations: [
      { op: 'put', collection: 'evidence', key: '["ev-9"]', reason: 'upsert', value: { id: 'ev-9', source: source('E-9'), observedAt: '2026-12-15T04:00:00Z' } },
      { op: 'remove', collection: 'evidence', key: '["ev-9"]', reason: 'retract' }
    ]
  }));
  assert.deepEqual(putRemove, { ok: false, reason: 'duplicate-mutation-key' });
  // Relations and events both use [id], but collections do not collide on the key bytes.
  const relationX = {
    id: 'x', type: 'contains', from: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' },
    to: r102, sourceRefs: [source('E-1')]
  };
  const eventX = {
    id: 'x', type: 'work.requirement.updated', subject: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' },
    occurredAt: { kind: 'instant', value: '2026-12-15T01:00:00Z' }, observedAt: '2026-12-15T01:00:00Z',
    sourceRefs: [source('E-1')], evidenceRefs: ['ev-1'], detection: 'native', arrival: 'live', label: 'Same id'
  };
  const independent = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-cross-collection',
    mutations: [
      { op: 'put', collection: 'relations', key: '["x"]', reason: 'upsert', value: relationX },
      { op: 'put', collection: 'events', key: '["x"]', reason: 'upsert', value: eventX }
    ]
  }));
  assert.equal(independent.ok, true, independent.ok ? '' : JSON.stringify(independent));
  assert.deepEqual(keysOf(independent.snapshot).relations, ['["rel-1"]', '["x"]']);
  assert.deepEqual(keysOf(independent.snapshot).events, ['["e-1"]', '["x"]']);
});

test('base revision must match current; revisions may skip but must strictly increase', () => {
  const wrongBase = stageEnvelope(baseSnapshot(), deltaEnvelope({ commitId: 'commit-base6', baseRevision: 6, revision: 10 }));
  assert.deepEqual(wrongBase, { ok: false, reason: 'base-mismatch' });
  const zeroGap = stageDeltaSnapshot(baseSnapshot(), { ...deltaEnvelope(), baseRevision: 7, revision: 7 });
  assert.deepEqual(zeroGap, { ok: false, reason: 'revision-invalid' });
  const jumpTwo = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-7-9', baseRevision: 7, revision: 9, mutations: []
  }));
  assert.equal(jumpTwo.ok, true);
  assert.equal(jumpTwo.snapshot.revision, 9);
  const scope = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'commit-scope', mutations: [], namespaceId: 'ns-b'
  }));
  assert.deepEqual(scope, { ok: false, reason: 'scope-mismatch' });
});

test('event arrival rules follow C08 cause semantics and immutability', () => {
  const event = {
    id: 'e-3', type: 'work.requirement.updated', subject: r102,
    occurredAt: { kind: 'instant', value: '2026-12-15T01:00:00Z' }, observedAt: '2026-12-15T01:00:00Z',
    sourceRefs: [source('E-2')], evidenceRefs: ['ev-1'], detection: 'native', arrival: 'live', label: 'Updated'
  };
  const put = value => [{ op: 'put', collection: 'events', key: '["e-3"]', reason: 'upsert', value }];
  assert.equal(stageEnvelope(baseSnapshot(), deltaEnvelope({ commitId: 'ev-1', mutations: put(event), cause: 'business' })).ok, true);
  assert.equal(stageEnvelope(baseSnapshot(), deltaEnvelope({ commitId: 'ev-2', mutations: put({ ...event, arrival: 'backfill' }), cause: 'business' })).reason, 'event-arrival');
  assert.equal(stageEnvelope(baseSnapshot(), deltaEnvelope({ commitId: 'ev-3', mutations: put(event), cause: 'backfill' })).reason, 'event-arrival');
  assert.equal(stageEnvelope(baseSnapshot(), deltaEnvelope({ commitId: 'ev-4', mutations: put({ ...event, arrival: 'backfill' }), cause: 'backfill' })).ok, true);
  for (const cause of ['knowledge', 'operational', 'scope', 'migration']) {
    assert.equal(stageEnvelope(baseSnapshot(), deltaEnvelope({ commitId: 'ev-' + cause, mutations: put(event), cause })).reason, 'event-arrival', cause);
  }
  const existing = baseSnapshot().events[0];
  const changedArrival = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'ev-update-arrival', mutations: put({ ...existing, arrival: 'backfill' }).map(m => ({ ...m, key: keys.events.e1 }))
  }));
  assert.equal(changedArrival.reason, 'event-arrival');
  const updateOk = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'ev-update-label', mutations: [{ op: 'put', collection: 'events', key: keys.events.e1, reason: 'correct', value: { ...existing, label: 'Updated label' } }]
  }));
  assert.equal(updateOk.ok, true);
  assert.equal(updateOk.snapshot.events[0].label, 'Updated label');
});

test('remove semantics require an existing target, no value and a removal reason', () => {
  const missing = stageEnvelope(baseSnapshot(), deltaEnvelope({
    commitId: 'remove-missing', mutations: [{ op: 'remove', collection: 'capabilities', key: '["missing"]', reason: 'evict' }]
  }));
  assert.deepEqual(missing, { ok: false, reason: 'missing-remove-target' });
  const badReason = stageDeltaSnapshot(baseSnapshot(), deltaEnvelope({
    commitId: 'remove-reason', mutations: [{ op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'upsert' }]
  }));
  assert.deepEqual(badReason, { ok: false, reason: 'remove-reason' });
  const withValue = stageDeltaSnapshot(baseSnapshot(), deltaEnvelope({
    commitId: 'remove-value', mutations: [{ op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict', value: null }]
  }));
  assert.deepEqual(withValue, { ok: false, reason: 'invalid-mutation' });
  const missingValue = stageDeltaSnapshot(baseSnapshot(), deltaEnvelope({
    commitId: 'put-novalue', mutations: [{ op: 'put', collection: 'capabilities', key: '["cap-2"]', reason: 'upsert' }]
  }));
  assert.deepEqual(missingValue, { ok: false, reason: 'invalid-mutation' });
});

test('decision checks authorization before decoding, receipts, or base; exact replay is idempotent', () => {
  let authorizeCalls = 0;
  const denied = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: '{not-json',
    authorize: () => { authorizeCalls += 1; return false; }
  });
  assert.deepEqual(denied, { status: 'unauthorized' });
  assert.equal(authorizeCalls, 1);
  const throwing = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: fullWire,
    authorize: () => { throw new Error('auth unavailable'); }
  });
  assert.deepEqual(throwing, { status: 'unauthorized' });

  const first = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: fullWire, authorize: () => true
  });
  assert.equal(first.status, 'accepted');
  assert.deepEqual(first.receipt, vectors.receiptVector);
  assert.deepEqual(first.snapshot, afterSnapshot());
  assert.equal(first.receipt.revision, 10);

  // Lost receipt / exact retry after current revision is already 10 (base 7 would fail a new write).
  const retry = decideDeltaSubmission({
    stream, current: first.snapshot, receipts: [first.receipt], wire: fullWire, authorize: () => true
  });
  assert.equal(retry.status, 'replayed');
  assert.deepEqual(retry.receipt, first.receipt);
  assert.equal('snapshot' in retry, false);

  // Revoked after commit: exact old retry must be unauthorized, never replayed.
  const revokedRetry = decideDeltaSubmission({
    stream, current: first.snapshot, receipts: [first.receipt], wire: fullWire, authorize: () => false
  });
  assert.deepEqual(revokedRetry, { status: 'unauthorized' });

  // Same commitId with different bytes (even same semantics) conflicts.
  const pretty = JSON.stringify({ ...JSON.parse(fullWire), mutations: JSON.parse(fullWire).mutations.map(m => m.op === 'put' ? { value: m.value, reason: m.reason, key: m.key, collection: m.collection, op: m.op } : m) }, null, 2);
  const conflict = decideDeltaSubmission({
    stream, current: first.snapshot, receipts: [first.receipt], wire: pretty, authorize: () => true
  });
  assert.deepEqual(conflict, { status: 'conflict', reason: 'commit-id-reuse', commitId: 'commit-7-10' });
  // Same commitId different mutation also conflicts before base comparison.
  const mutated = deltaWire({ commitId: 'commit-7-10', mutations: [] });
  const conflict2 = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [first.receipt], wire: mutated, authorize: () => true
  });
  assert.equal(conflict2.status, 'conflict');
  assert.equal(conflict2.reason, 'commit-id-reuse');
});

test('replay survives later revisions without regression; new commits still check base and scope', () => {
  const first = decideDeltaSubmission({ stream, current: baseSnapshot(), receipts: [], wire: fullWire, authorize: () => true });
  assert.equal(first.status, 'accepted');
  const advanceWire = JSON.stringify(deltaEnvelope({
    baseRevision: 10, revision: 12, commitId: 'commit-10-12', cause: 'operational', mutations: []
  }));
  const advance = decideDeltaSubmission({
    stream, current: first.snapshot, receipts: [first.receipt], wire: advanceWire, authorize: () => true
  });
  assert.equal(advance.status, 'accepted');
  assert.equal(advance.snapshot.revision, 12);
  assert.equal(advance.receipt.baseRevision, 10);
  assert.equal(advance.snapshot.generatedAt, first.snapshot.generatedAt);
  const replayOld = decideDeltaSubmission({
    stream, current: advance.snapshot, receipts: [first.receipt, advance.receipt], wire: fullWire, authorize: () => true
  });
  assert.equal(replayOld.status, 'replayed');
  assert.equal(replayOld.receipt.revision, 10);
  assert.equal(advance.snapshot.revision, 12);

  // New commit id with stale base (7 while current is 12) -> resnapshot, no partial application.
  const staleBase = decideDeltaSubmission({
    stream, current: advance.snapshot, receipts: [first.receipt, advance.receipt],
    wire: deltaWire({ commitId: 'commit-new-stale', baseRevision: 7, revision: 11, mutations: [] }),
    authorize: () => true
  });
  assert.deepEqual(staleBase, { status: 'resnapshot', reason: 'base-mismatch' });

  // Old epoch is rejected before receipt lookup even when a matching old receipt is supplied.
  const oldEpochReceipt = { ...first.receipt, accessEpoch: 'epoch-0' };
  const oldEpochWire = deltaWire({ accessEpoch: 'epoch-0', commitId: 'commit-7-10' });
  const oldEpoch = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [oldEpochReceipt], wire: oldEpochWire, authorize: () => true
  });
  assert.deepEqual(oldEpoch, { status: 'resnapshot', reason: 'epoch-mismatch' });

  const foreignNamespace = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [],
    wire: deltaWire({ namespaceId: 'ns-b', commitId: 'commit-other-ns' }), authorize: () => true
  });
  assert.deepEqual(foreignNamespace, { status: 'resnapshot', reason: 'stream-mismatch' });
  const foreignWorkspace = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [],
    wire: deltaWire({ workspaceId: 'ws-b', commitId: 'commit-other-ws' }), authorize: () => true
  });
  assert.deepEqual(foreignWorkspace, { status: 'resnapshot', reason: 'stream-mismatch' });

  // Trusted stream declared with an old/unknown codec or protocol cannot consume this wire.
  assert.deepEqual(decideDeltaSubmission({
    stream: { ...stream, codec: 'legacy-id-codec/v0' }, current: baseSnapshot(), receipts: [], wire: fullWire, authorize: () => true
  }), { status: 'resnapshot', reason: 'codec-mismatch' });
  assert.deepEqual(decideDeltaSubmission({
    stream: { ...stream, protocolVersion: '1.0.0-rc.1' }, current: baseSnapshot(), receipts: [], wire: fullWire, authorize: () => true
  }), { status: 'resnapshot', reason: 'protocol-mismatch' });

  // Historical nested-resolution key is not mixed into this stream; requires fresh Snapshot.
  const legacyKey = deltaWire({
    commitId: 'commit-legacy-key',
    mutations: [{ op: 'remove', collection: 'resolutions', key: '[[\"ns-a\",\"work.requirement\",\"R-101\"],\"title\"]', reason: 'evict' }]
  });
  assert.deepEqual(decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: legacyKey, authorize: () => true
  }), { status: 'resnapshot', reason: 'codec-mismatch' });

  // Malformed new Delta is rejected (zero effect) and dangling new Delta is rejected.
  assert.deepEqual(decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: deltaWire({ commitId: 'commit-dup', mutations: [
      { op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict' },
      { op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict' }
    ] }), authorize: () => true
  }), { status: 'rejected', reason: 'duplicate-mutation-key' });
  assert.deepEqual(decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [],
    wire: deltaWire({ commitId: 'commit-dangle', mutations: [{ op: 'remove', collection: 'entities', key: keys.entities.r102, reason: 'retire' }] }),
    authorize: () => true
  }), { status: 'rejected', reason: 'invalid-result' });

  // A receipt from a foreign logical stream (other lineage) is not replayed here.
  const foreignReceipt = { ...first.receipt, lineageId: 'lineage-other' };
  const treatedNew = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [foreignReceipt], wire: fullWire, authorize: () => true
  });
  assert.equal(treatedNew.status, 'accepted');
});

test('semantic validator enforces validate.py business invariants on staged results', () => {
  const activeWithOutcome = baseSnapshot();
  activeWithOutcome.entities[0].data.state = { execution: 'active', outcome: 'success' };
  assert.equal(validateSnapshotSemantics(activeWithOutcome).ok, false);

  const divergence = baseSnapshot();
  divergence.entities[0].data.title = 'Changed without resolution';
  assert.equal(validateSnapshotSemantics(divergence).ok, false);

  const localAuthority = baseSnapshot();
  localAuthority.assertions[0].authority = 'local';
  assert.equal(validateSnapshotSemantics(localAuthority).ok, false);

  const derivedWithoutRule = baseSnapshot();
  derivedWithoutRule.assertions[0].formation = 'derived';
  assert.equal(validateSnapshotSemantics(derivedWithoutRule).ok, false);

  const cycle = baseSnapshot();
  cycle.relations.push({
    id: 'rel-cycle', type: 'contains', from: { ...r102 }, to: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' },
    sourceRefs: [source('E-1')]
  });
  assert.equal(validateSnapshotSemantics(cycle).ok, false);

  const reversedTime = baseSnapshot();
  reversedTime.assertions[0].validTime = {
    kind: 'interval', start: { kind: 'instant', value: '2026-12-15T03:00:00Z' },
    end: { kind: 'instant', value: '2026-12-15T02:00:00Z' }
  };
  assert.equal(validateSnapshotSemantics(reversedTime).ok, false);
});

test('receipt identity helper and encoded keys are deterministic for the full vector', () => {
  const decoded = decodeDelta(fullWire);
  assert.equal(decoded.ok, true);
  const receipt = buildDeltaReceipt(stream, decoded.value, decoded.digest);
  assert.equal(receipt.receiptId, vectors.receiptVector.receiptId);
  assert.equal(encodeLogicalKey('resolutions', ['ns-a', 'work.requirement', 'R-103-需求-😀', 'title']), keys.resolutions.unicodeTitle);
});

test('sub-millisecond reversals and year-zero times are rejected by staging and decision', () => {
  const assertPut = (collection, key, value, commitId) => deltaEnvelope({
    commitId,
    mutations: [{ op: 'put', collection, key, reason: 'correct', value }]
  });
  const reversedAssertion = structuredClone(baseSnapshot().assertions[0]);
  reversedAssertion.validTime = {
    kind: 'interval',
    start: { kind: 'instant', value: '2026-12-15T03:00:00.000900Z' },
    end: { kind: 'instant', value: '2026-12-15T03:00:00.000100Z' }
  };
  const reversedAssertionEnvelope = assertPut('assertions', keys.assertions.a1, reversedAssertion, 'time-assertion-reversed');
  const decodedAssertion = decodeDelta(JSON.stringify(reversedAssertionEnvelope));
  assert.equal(decodedAssertion.ok, true);
  assert.deepEqual(stageDeltaSnapshot(baseSnapshot(), decodedAssertion.value),
    { ok: false, reason: 'invalid-result', detail: 'reversed temporal bounds' });
  assert.deepEqual(decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: JSON.stringify(reversedAssertionEnvelope), authorize: () => true
  }), { status: 'rejected', reason: 'invalid-result' });

  const reversedEvent = structuredClone(baseSnapshot().events[0]);
  reversedEvent.occurredAt = {
    kind: 'uncertain',
    earliest: { kind: 'instant', value: '2026-12-15T03:00:00.000000900Z' },
    latest: { kind: 'instant', value: '2026-12-15T03:00:00.000000100Z' }
  };
  const reversedEventEnvelope = assertPut('events', keys.events.e1, reversedEvent, 'time-event-reversed');
  const decodedEvent = decodeDelta(JSON.stringify(reversedEventEnvelope));
  assert.equal(decodedEvent.ok, true);
  assert.deepEqual(stageDeltaSnapshot(baseSnapshot(), decodedEvent.value),
    { ok: false, reason: 'invalid-result', detail: 'reversed temporal bounds' });
  assert.deepEqual(decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: JSON.stringify(reversedEventEnvelope), authorize: () => true
  }), { status: 'rejected', reason: 'invalid-result' });

  const reversedActivity = {
    ref: { namespaceId: 'ns-a', type: 'work.activity', id: 'ACT-1' },
    revision: 'r1',
    sourceRefs: [{ sourceInstanceId: 'src-1', resourceType: 'activity', externalId: 'ACT-1' }],
    data: {
      title: 'Tracked activity',
      subject: { ...baseSnapshot().entities[0].ref },
      startedAt: { kind: 'instant', value: '2026-12-15T03:00:00.000900+08:00' },
      endedAt: { kind: 'instant', value: '2026-12-14T19:00:00.000100Z' }
    }
  };
  const reversedActivityEnvelope = assertPut('entities', '["ns-a","work.activity","ACT-1"]', reversedActivity, 'time-activity-reversed');
  const decodedActivity = decodeDelta(JSON.stringify(reversedActivityEnvelope));
  assert.equal(decodedActivity.ok, true);
  assert.deepEqual(stageDeltaSnapshot(baseSnapshot(), decodedActivity.value),
    { ok: false, reason: 'invalid-result', detail: 'reversed temporal bounds' });
  assert.deepEqual(decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: JSON.stringify(reversedActivityEnvelope), authorize: () => true
  }), { status: 'rejected', reason: 'invalid-result' });

  for (const [commitId, validTime] of [
    ['time-year-zero-date', { kind: 'date', value: '0000-01-01', calendarRef: 'gregorian' }],
    ['time-year-zero-instant', { kind: 'instant', value: '0000-12-31T23:59:59Z' }],
    ['time-leap-second', { kind: 'instant', value: '2026-12-15T23:59:60Z' }],
    ['time-offset-overflow', { kind: 'instant', value: '2026-12-15T03:00:00+24:00' }]
  ]) {
    const invalidAssertion = structuredClone(baseSnapshot().assertions[0]);
    invalidAssertion.validTime = validTime;
    const envelope = assertPut('assertions', keys.assertions.a1, invalidAssertion, commitId);
    assert.deepEqual(decodeDelta(JSON.stringify(envelope)), { ok: false, failure: 'invalid-record' }, commitId);
    assert.deepEqual(decideDeltaSubmission({
      stream, current: baseSnapshot(), receipts: [], wire: JSON.stringify(envelope), authorize: () => true
    }), { status: 'rejected', reason: 'invalid-record' }, commitId);
  }

  const validAssertion = structuredClone(baseSnapshot().assertions[0]);
  validAssertion.validTime = {
    kind: 'interval',
    start: { kind: 'instant', value: '2026-12-15T03:00:00.000000100+08:00' },
    end: { kind: 'instant', value: '2026-12-14T19:00:00.000000900Z' }
  };
  const validEnvelope = assertPut('assertions', keys.assertions.a1, validAssertion, 'time-valid-boundary');
  const accepted = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: JSON.stringify(validEnvelope), authorize: () => true
  });
  assert.equal(accepted.status, 'accepted');
  assert.deepEqual(accepted.snapshot.assertions[0].validTime, validAssertion.validTime);
  assert.equal(accepted.snapshot.generatedAt, baseSnapshot().generatedAt);
});

test('long fractional seconds decide linearly and only strict RFC 3339 offsets are accepted', () => {
  const instant = value => ({ kind: 'instant', value });
  const interval = (start, end) => ({ kind: 'interval', start, end });
  const zeros = '0'.repeat(20000);
  const prefix = '2026-12-15T03:00:00.';
  const putAssertion = (commitId, validTime) => JSON.stringify(deltaEnvelope({
    commitId,
    mutations: [{
      op: 'put', collection: 'assertions', key: keys.assertions.a1, reason: 'correct',
      value: { ...structuredClone(baseSnapshot().assertions[0]), validTime }
    }]
  }));
  const validWire = putAssertion('long-fraction-valid', interval(
    instant(prefix + zeros + '1Z'), instant(prefix + zeros + '2Z')
  ));
  let started = performance.now();
  const decoded = decodeDelta(validWire);
  const decodeMs = performance.now() - started;
  assert.equal(decoded.ok, true);
  started = performance.now();
  const staged = stageDeltaSnapshot(baseSnapshot(), decoded.value);
  const stageMs = performance.now() - started;
  assert.equal(staged.ok, true);
  started = performance.now();
  const decided = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: validWire, authorize: () => true
  });
  const decideMs = performance.now() - started;
  assert.equal(decided.status, 'accepted');
  assert.ok(decodeMs < 500, `20k-digit decode took ${decodeMs.toFixed(1)}ms`);
  assert.ok(stageMs < 500, `20k-digit stage took ${stageMs.toFixed(1)}ms`);
  assert.ok(decideMs < 1500, `20k-digit decide took ${decideMs.toFixed(1)}ms`);

  const reversedWire = putAssertion('long-fraction-reversed', interval(
    instant(prefix + zeros + '2Z'), instant(prefix + zeros + '1Z')
  ));
  started = performance.now();
  const reversed = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: reversedWire, authorize: () => true
  });
  const reversedMs = performance.now() - started;
  assert.deepEqual(reversed, { status: 'rejected', reason: 'invalid-result' });
  assert.ok(reversedMs < 1500, `20k-digit reversed decide took ${reversedMs.toFixed(1)}ms`);

  // A larger 60k-digit valid fraction remains far below a second on the exact path;
  // restoring the old tail-zero regex would make this grow quadratically (>seconds).
  const many = '0'.repeat(60000);
  const largeWire = putAssertion('long-fraction-60k', interval(
    instant(prefix + many + '1Z'), instant(prefix + many + '2Z')
  ));
  started = performance.now();
  const large = decideDeltaSubmission({
    stream, current: baseSnapshot(), receipts: [], wire: largeWire, authorize: () => true
  });
  const largeMs = performance.now() - started;
  assert.equal(large.status, 'accepted');
  assert.ok(largeMs < 1500, `60k-digit decide took ${largeMs.toFixed(1)}ms`);

  for (const [index, value] of [
    '2026-12-15T03:00:00+0800',
    '2026-12-15T03:00:00+08',
    '2026-12-15T03:00:00-0530',
    '2026-12-15T03:00:00-05',
    '2026-12-15T03:00:00+08:60',
    '2026-12-15T03:00:00+08:00:00',
    '2026-12-15T03:00:00.Z',
    '2026-12-15T03:00:00',
    '2026-12-15T03:00Z'
  ].entries()) {
    const wire = putAssertion('non-rfc3339-offset-' + index, instant(value));
    assert.deepEqual(decodeDelta(wire), { ok: false, failure: 'invalid-record' }, value);
    assert.deepEqual(decideDeltaSubmission({
      stream, current: baseSnapshot(), receipts: [], wire, authorize: () => true
    }), { status: 'rejected', reason: 'invalid-record' }, value);
  }
  for (const value of [
    '2026-12-15T03:00:00Z',
    '2026-12-15T03:00:00z',
    '2026-12-15t03:00:00Z',
    '2026-12-15 03:00:00+08:00',
    '2026-12-15T03:00:00.1Z',
    '2026-12-15T03:00:00.12Z',
    '2026-12-15T03:00:00.000000001+08:00',
    '2026-12-15T03:00:00-23:59',
    '2026-12-15T03:00:00+23:59'
  ]) {
    const wire = putAssertion('rfc3339-valid-' + value, instant(value));
    assert.equal(decodeDelta(wire).ok, true, value);
    assert.equal(decideDeltaSubmission({
      stream, current: baseSnapshot(), receipts: [], wire, authorize: () => true
    }).status, 'accepted', value);
  }
});
