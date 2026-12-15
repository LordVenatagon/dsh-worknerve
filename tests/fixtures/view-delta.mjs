// Public synthetic M3 #65 view-delta fixture. The canonical snapshots/wires
// are valid rc.2 nine-collection documents (literal keys/records below); the
// expected authorized visible results are spelled out independently instead of
// calling the production mapping.

export const viewDeltaAuthority = Object.freeze({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1'
});

export const viewDeltaStream = Object.freeze({
  streamId: 'stream-view-delta-65',
  viewId: 'view-delta-requirements-65',
  lineageId: 'lineage-view-delta-65',
  ...viewDeltaAuthority,
  codec: 'c08-json-tuple/v1'
});

export const viewDeltaT0 = '2026-12-15T02:00:00Z';
export const viewDeltaT1 = '2026-12-15T05:00:00Z';

const source = externalId => ({ sourceInstanceId: 'src-1', resourceType: 'requirement', externalId });
const ref = id => Object.freeze({ namespaceId: 'ns-a', type: 'work.requirement', id });
const planRef = id => Object.freeze({ namespaceId: 'ns-a', type: 'schedule.revision', id });
const r101 = ref('R-101');
const r102 = ref('R-102');
const r103 = ref('R-103');
const r101Plan = planRef('R-101-plan-1');
const r102Plan = planRef('R-102-plan-1');
const r103Plan = planRef('R-103-plan-1');
const calendar = 'workspace-calendar';
const dateFact = value => ({ kind: 'date', calendarRef: calendar, value });
const planData = (subject, previous, next) => ({
  subject: { ...subject },
  previous: dateFact(previous),
  next: dateFact(next)
});
const titleResolution = (subject, value, assertionId, evidenceId) => ({
  subject: { ...subject },
  property: 'title',
  state: 'resolved',
  value,
  selectedAssertions: [assertionId],
  policyRef: 'policy-1',
  policyVersion: 'v1',
  quality: {
    availability: 'present', freshness: 'fresh', consistency: 'consistent', access: 'allowed'
  }
});
const titleAssertion = (id, subject, value, evidenceId, observedAt) => ({
  id, subject: { ...subject }, property: 'title', value,
  formation: 'observed', authority: 'enterprise', evidenceRefs: [evidenceId], observedAt
});
const liveEvent = (id, type, subject, externalId, evidenceId, occurredAt, label) => ({
  id, type, subject: { ...subject },
  occurredAt: { kind: 'instant', value: occurredAt },
  observedAt: occurredAt,
  sourceRefs: [source(externalId)], evidenceRefs: [evidenceId],
  detection: 'native', arrival: 'live', label
});
const relatedPlan = (id, subject, plan, externalId, evidenceId) => ({
  id, type: 'related_to', from: { ...subject }, to: { ...plan },
  sourceRefs: [source(externalId)], evidenceRefs: [evidenceId]
});
const binding = (id, subject, externalId, evidenceId) => ({
  id, canonicalRef: { ...subject }, externalIdentity: source(externalId),
  state: 'active', evidenceRefs: [evidenceId]
});
const capability = coverage => ({
  key: 'requirements.read', platform: 'supported', access: 'allowed',
  implementation: 'ready', health: 'ready', coverage
});
const coverage = (cursor, state = 'complete') => ({
  sourceInstanceId: 'src-1', scope: 'requirements', state, cursor
});

export function baselineSnapshot() {
  return {
    protocolVersion: '1.0.0-rc.2',
    namespaceId: 'ns-a',
    workspaceId: 'ws-a',
    accessEpoch: 'epoch-1',
    revision: 7,
    generatedAt: viewDeltaT0,
    coverage: [coverage('cursor-1')],
    entities: [
      {
        ref: { ...r101 }, revision: 'r1', sourceRefs: [source('E-101')],
        data: { title: 'Release preparation' }
      },
      {
        ref: { ...r101Plan }, revision: 'r1', sourceRefs: [source('E-101')],
        data: planData(r101, '2026-12-17', '2026-12-18')
      },
      {
        ref: { ...r102 }, revision: 'r1', sourceRefs: [source('E-102')],
        data: { title: 'Intake review' }
      },
      {
        ref: { ...r102Plan }, revision: 'r1', sourceRefs: [source('E-102')],
        data: planData(r102, '2026-12-20', '2026-12-21')
      }
    ],
    relations: [
      relatedPlan('rel-101-plan-1', r101, r101Plan, 'E-101', 'ev-101-1')
    ],
    bindings: [
      binding('b-101-1', r101, 'E-101', 'ev-101-1')
    ],
    evidence: [
      { id: 'ev-101-1', source: source('E-101'), observedAt: '2026-12-15T01:00:00Z' }
    ],
    assertions: [
      titleAssertion('a-101-title-1', r101, 'Release preparation', 'ev-101-1', '2026-12-15T01:00:00Z')
    ],
    resolutions: [
      titleResolution(r101, 'Release preparation', 'a-101-title-1', 'ev-101-1')
    ],
    events: [
      liveEvent('e-101-1', 'work.requirement.created', r101, 'E-101', 'ev-101-1', '2026-12-15T01:00:00Z', 'Created')
    ],
    capabilities: [capability('m3-view-delta-v1')]
  };
}

// Independent literal visible expectations for the full unfiltered query.
export const expectedBaselineA = () => ({
  status: 'ok',
  coverage: 'complete',
  requirements: [
    { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' }
  ]
});

export const expectedAfterChange1A = () => ({
  status: 'ok',
  coverage: 'complete',
  requirements: [
    { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' }
  ]
});

export const expectedAfterChange2A = () => ({
  status: 'ok',
  coverage: 'complete',
  requirements: [
    { id: 'R-101', title: 'Release ready', plannedDate: '2026-12-22' },
    { id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24' }
  ]
});

export const expectedHiddenA = expectedAfterChange2A;

export const expectedBaselineB = () => ({
  status: 'ok',
  coverage: 'complete',
  requirements: [
    { id: 'R-102', title: 'Intake review', plannedDate: '2026-12-21' }
  ]
});

export const expectedAfterHiddenB = () => ({
  status: 'ok',
  coverage: 'complete',
  requirements: [
    { id: 'R-102', title: 'Intake review (internal)', plannedDate: '2026-12-28' }
  ]
});

const entityKey = { R101: '["ns-a","work.requirement","R-101"]' };

export const viewDeltaKeys = Object.freeze({
  entities: Object.freeze({
    r101: entityKey.R101,
    r101Plan: '["ns-a","schedule.revision","R-101-plan-1"]',
    r102: '["ns-a","work.requirement","R-102"]',
    r102Plan: '["ns-a","schedule.revision","R-102-plan-1"]',
    r103: '["ns-a","work.requirement","R-103"]',
    r103Plan: '["ns-a","schedule.revision","R-103-plan-1"]'
  }),
  relations: Object.freeze({
    r101Plan: '["rel-101-plan-1"]',
    r103Plan: '["rel-103-plan-1"]'
  }),
  bindings: Object.freeze({ b101: '["b-101-1"]', b103: '["b-103-1"]' }),
  evidence: Object.freeze({
    ev101_1: '["ev-101-1"]',
    ev101_2: '["ev-101-2"]',
    ev103_1: '["ev-103-1"]',
    ev102_1: '["ev-102-1"]'
  }),
  assertions: Object.freeze({
    a101_1: '["a-101-title-1"]',
    a101_2: '["a-101-title-2"]',
    a103_1: '["a-103-title-1"]',
    a102_1: '["a-102-title-1"]'
  }),
  resolutions: Object.freeze({
    r101Title: '["ns-a","work.requirement","R-101","title"]',
    r102Title: '["ns-a","work.requirement","R-102","title"]',
    r103Title: '["ns-a","work.requirement","R-103","title"]'
  }),
  events: Object.freeze({
    e101_1: '["e-101-1"]',
    e101_2: '["e-101-2"]',
    e102_1: '["e-102-1"]',
    e103_1: '["e-103-1"]'
  }),
  capabilities: Object.freeze({ read: '["requirements.read"]' }),
  coverage: Object.freeze({ requirements: '["src-1","requirements"]' })
});

export const change1Envelope = () => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  baseRevision: 7,
  revision: 10,
  commitId: 'view-commit-1',
  cause: 'business',
  mutations: [
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r101Plan, reason: 'upsert',
      value: {
        ref: { ...r101Plan }, revision: 'r2', sourceRefs: [source('E-101')],
        data: planData(r101, '2026-12-18', '2026-12-20')
      }
    },
    {
      op: 'put', collection: 'capabilities', key: viewDeltaKeys.capabilities.read, reason: 'correct',
      value: capability('m3-view-delta-v2')
    },
    {
      op: 'put', collection: 'coverage', key: viewDeltaKeys.coverage.requirements, reason: 'correct',
      value: coverage('cursor-2')
    }
  ]
});

export const change1Wire = () => JSON.stringify(change1Envelope());

export const change2Envelope = () => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  baseRevision: 10,
  revision: 12,
  commitId: 'view-commit-2',
  cause: 'business',
  mutations: [
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r101, reason: 'upsert',
      value: {
        ref: { ...r101 }, revision: 'r2', sourceRefs: [source('E-101')],
        data: { title: 'Release ready' }
      }
    },
    {
      op: 'put', collection: 'evidence', key: viewDeltaKeys.evidence.ev101_2, reason: 'upsert',
      value: { id: 'ev-101-2', source: source('E-101'), observedAt: '2026-12-15T03:00:00Z' }
    },
    {
      op: 'put', collection: 'assertions', key: viewDeltaKeys.assertions.a101_2, reason: 'upsert',
      value: titleAssertion('a-101-title-2', r101, 'Release ready', 'ev-101-2', '2026-12-15T03:00:00Z')
    },
    {
      op: 'put', collection: 'resolutions', key: viewDeltaKeys.resolutions.r101Title, reason: 'upsert',
      value: titleResolution(r101, 'Release ready', 'a-101-title-2', 'ev-101-2')
    },
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r101Plan, reason: 'upsert',
      value: {
        ref: { ...r101Plan }, revision: 'r3', sourceRefs: [source('E-101')],
        data: planData(r101, '2026-12-20', '2026-12-22')
      }
    },
    {
      op: 'put', collection: 'events', key: viewDeltaKeys.events.e101_2, reason: 'upsert',
      value: liveEvent('e-101-2', 'work.requirement.updated', r101, 'E-101', 'ev-101-2', '2026-12-15T03:00:00Z', 'Updated')
    },
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r103, reason: 'upsert',
      value: {
        ref: { ...r103 }, revision: 'r1', sourceRefs: [source('E-103')],
        data: { title: 'Pilot rollout' }
      }
    },
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r103Plan, reason: 'upsert',
      value: {
        ref: { ...r103Plan }, revision: 'r1', sourceRefs: [source('E-103')],
        data: planData(r103, '2026-12-23', '2026-12-24')
      }
    },
    {
      op: 'put', collection: 'relations', key: viewDeltaKeys.relations.r103Plan, reason: 'upsert',
      value: relatedPlan('rel-103-plan-1', r103, r103Plan, 'E-103', 'ev-103-1')
    },
    {
      op: 'put', collection: 'bindings', key: viewDeltaKeys.bindings.b103, reason: 'upsert',
      value: binding('b-103-1', r103, 'E-103', 'ev-103-1')
    },
    {
      op: 'put', collection: 'evidence', key: viewDeltaKeys.evidence.ev103_1, reason: 'upsert',
      value: { id: 'ev-103-1', source: source('E-103'), observedAt: '2026-12-15T03:00:00Z' }
    },
    {
      op: 'put', collection: 'assertions', key: viewDeltaKeys.assertions.a103_1, reason: 'upsert',
      value: titleAssertion('a-103-title-1', r103, 'Pilot rollout', 'ev-103-1', '2026-12-15T03:00:00Z')
    },
    {
      op: 'put', collection: 'resolutions', key: viewDeltaKeys.resolutions.r103Title, reason: 'upsert',
      value: titleResolution(r103, 'Pilot rollout', 'a-103-title-1', 'ev-103-1')
    },
    {
      op: 'put', collection: 'events', key: viewDeltaKeys.events.e103_1, reason: 'upsert',
      value: liveEvent('e-103-1', 'work.requirement.created', r103, 'E-103', 'ev-103-1', '2026-12-15T03:00:00Z', 'Created')
    },
    {
      op: 'put', collection: 'coverage', key: viewDeltaKeys.coverage.requirements, reason: 'correct',
      value: coverage('cursor-3')
    }
  ]
});

export const change2Wire = () => JSON.stringify(change2Envelope());

export const hiddenChangeEnvelope = () => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  baseRevision: 12,
  revision: 13,
  commitId: 'view-commit-3-hidden',
  cause: 'business',
  mutations: [
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r102, reason: 'upsert',
      value: {
        ref: { ...r102 }, revision: 'r2', sourceRefs: [source('E-102')],
        data: { title: 'Intake review (internal)' }
      }
    },
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r102Plan, reason: 'upsert',
      value: {
        ref: { ...r102Plan }, revision: 'r2', sourceRefs: [source('E-102')],
        data: planData(r102, '2026-12-21', '2026-12-28')
      }
    },
    {
      op: 'put', collection: 'evidence', key: viewDeltaKeys.evidence.ev102_1, reason: 'upsert',
      value: { id: 'ev-102-1', source: source('E-102'), observedAt: '2026-12-15T04:00:00Z' }
    },
    {
      op: 'put', collection: 'assertions', key: viewDeltaKeys.assertions.a102_1, reason: 'upsert',
      value: titleAssertion('a-102-title-1', r102, 'Intake review (internal)', 'ev-102-1', '2026-12-15T04:00:00Z')
    },
    {
      op: 'put', collection: 'resolutions', key: viewDeltaKeys.resolutions.r102Title, reason: 'upsert',
      value: titleResolution(r102, 'Intake review (internal)', 'a-102-title-1', 'ev-102-1')
    },
    {
      op: 'put', collection: 'events', key: viewDeltaKeys.events.e102_1, reason: 'upsert',
      value: liveEvent('e-102-1', 'work.requirement.updated', r102, 'E-102', 'ev-102-1', '2026-12-15T04:00:00Z', 'Updated')
    },
    {
      op: 'put', collection: 'capabilities', key: viewDeltaKeys.capabilities.read, reason: 'correct',
      value: capability('m3-view-delta-v3')
    },
    {
      op: 'put', collection: 'coverage', key: viewDeltaKeys.coverage.requirements, reason: 'correct',
      value: coverage('cursor-4')
    }
  ]
});

export const hiddenChangeWire = () => JSON.stringify(hiddenChangeEnvelope());
export const baselineWire = () => JSON.stringify(baselineSnapshot());

export const epoch2Stream = Object.freeze({ ...viewDeltaStream, accessEpoch: 'epoch-2' });

export function epoch2BaselineSnapshot() {
  const snapshot = structuredClone(baselineSnapshot());
  snapshot.accessEpoch = 'epoch-2';
  snapshot.revision = 3;
  snapshot.generatedAt = viewDeltaT1;
  snapshot.coverage = [coverage('epoch2-cursor-1')];
  snapshot.capabilities = [capability('m3-view-delta-epoch2')];
  const plan = snapshot.entities.find(entity => entity.ref.id === 'R-101-plan-1');
  plan.revision = 'epoch2-r1';
  plan.data = planData(r101, '2026-12-18', '2026-12-30');
  return snapshot;
}

export const epoch2BaselineWire = () => JSON.stringify(epoch2BaselineSnapshot());

export const expectedEpoch2A = () => ({
  status: 'ok',
  coverage: 'complete',
  requirements: [
    { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-30' }
  ]
});

// Valid canonical Delta that removes the authorized requirement's only
// linked schedule revision (and its relation). The resulting complete rc.2
// Snapshot is valid, but its plannedDate mapping is no longer provable, so the
// Delta view must not publish a partial/invented projection.
export const unmappableEnvelope = () => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  baseRevision: 7,
  revision: 8,
  commitId: 'view-commit-unmappable',
  cause: 'business',
  mutations: [
    { op: 'remove', collection: 'relations', key: viewDeltaKeys.relations.r101Plan, reason: 'retract' },
    { op: 'remove', collection: 'entities', key: viewDeltaKeys.entities.r101Plan, reason: 'retire' }
  ]
});
export const unmappableWire = () => JSON.stringify(unmappableEnvelope());

export const coveragePartialEnvelope = () => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  baseRevision: 7,
  revision: 8,
  commitId: 'view-commit-coverage-partial',
  cause: 'business',
  mutations: [
    {
      op: 'put', collection: 'coverage', key: viewDeltaKeys.coverage.requirements, reason: 'correct',
      value: coverage('cursor-partial', 'partial')
    }
  ]
});
export const coveragePartialWire = () => JSON.stringify(coveragePartialEnvelope());

export const expectedCoveragePartialA = () => ({
  status: 'ok',
  coverage: 'unknown',
  requirements: [
    { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' }
  ]
});

// Valid rc.2 Snapshot/Delta variants whose schedule.revision.next is an
// instant instead of an explicit `kind:'date'`. The same instant can appear
// with different offsets, Z/z, T/t or space; none of these may be guessed into
// a plannedDate by the v1 mapping.
export const instantPlanValues = Object.freeze([
  '2026-12-19T00:30:00+08:00',
  '2026-12-18T16:30:00Z',
  '2026-12-18t16:30:00z',
  '2026-12-18 16:30:00+00:00',
  '2026-12-18T23:30:00-05:00'
]);

export function instantBaselineSnapshot(value) {
  const snapshot = structuredClone(baselineSnapshot());
  const plan = snapshot.entities.find(entity => entity.ref.id === 'R-101-plan-1');
  plan.data = {
    subject: { ...r101 },
    previous: dateFact('2026-12-17'),
    next: { kind: 'instant', value }
  };
  return snapshot;
}
export const instantBaselineWire = value => JSON.stringify(instantBaselineSnapshot(value));

export const instantChangeEnvelope = value => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  baseRevision: 7,
  revision: 10,
  commitId: 'view-commit-instant-plan',
  cause: 'business',
  mutations: [
    {
      op: 'put', collection: 'entities', key: viewDeltaKeys.entities.r101Plan, reason: 'upsert',
      value: {
        ref: { ...r101Plan }, revision: 'r2', sourceRefs: [source('E-101')],
        data: {
          subject: { ...r101 },
          previous: dateFact('2026-12-18'),
          next: { kind: 'instant', value }
        }
      }
    }
  ]
});
export const instantChangeWire = value => JSON.stringify(instantChangeEnvelope(value));

// Controllable public authorization/grant state for tests. It does not
// authorize anything by itself: the managed Delta store still owns the handle
// grant, and the assembly applies this policy as an additional visible-row
// filter.
export function viewDeltaAccess(initial = { A: ['R-101', 'R-103'], B: ['R-102'] }) {
  const grants = new Map(Object.entries(initial).map(([subject, ids]) => [subject, new Set(ids)]));
  let revision = 1;
  const state = {
    access: {
      mayRead(subject, requirementId) {
        return grants.get(subject)?.has(requirementId) === true;
      },
      contextRevision(subject) {
        return revision;
      }
    },
    revision: () => revision,
    bumpRevision() {
      revision += 1;
      return revision;
    },
    setGrant(subject, ids) {
      grants.set(subject, new Set(ids));
      revision += 1;
      return revision;
    },
    removeGrant(subject, id) {
      grants.get(subject)?.delete(id);
      revision += 1;
      return revision;
    }
  };
  return state;
}

// Minimal #64 requirements snapshot source used only to prove the fallback
// path gives the same visible result. Tests advance `visible` literally.
export function fallbackRequirementsSource(initial = expectedBaselineA()) {
  let result = structuredClone(initial);
  let head = 1;
  const listeners = new Set();
  function notify() {
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* A wake listener cannot block others. */ }
    }
  }
  const source = {
    listIds() {
      return { ids: result.requirements.map(row => row.id), coverage: result.coverage };
    },
    find(id) {
      return result.requirements.find(row => row.id === id);
    },
    cut() {
      return {
        status: 'ok',
        ids: result.requirements.map(row => row.id),
        coverage: result.coverage,
        records: result.requirements.map(row => ({ ...row }))
      };
    },
    head() {
      return { status: 'ok', head };
    },
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  return {
    source,
    set(next) {
      result = structuredClone(next);
      head += 1;
      notify();
    },
    stats: () => ({ listeners: listeners.size, head })
  };
}
