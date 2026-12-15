// Public synthetic rc.2/C08 Delta fixtures for #60. Literal keys and expected
// sets are intentionally spelled out instead of calling the production codec.

export const authority = Object.freeze({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1'
});

export const t0 = '2026-12-15T02:00:00Z';
export const t1 = '2026-12-15T05:00:00Z';

export const stream = Object.freeze({
  streamId: 'stream-a',
  viewId: 'view-requirements-context',
  lineageId: 'lineage-1',
  ...authority,
  codec: 'c08-json-tuple/v1'
});

export function streamWith(overrides = {}) {
  return Object.freeze({ ...stream, ...overrides });
}

const source = (externalId = 'E-1') => ({
  sourceInstanceId: 'src-1', resourceType: 'requirement', externalId
});

export const refs = Object.freeze({
  r101: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-101' },
  r102: { namespaceId: 'ns-a', type: 'work.requirement', id: 'R-102' }
});
// The actual Unicode requirement used by the 7 -> 10 vector.
export const unicodeId = 'R-103-需求-😀';
export const unicodeTitle = '需求 é 😀';
export const r103 = Object.freeze({ namespaceId: 'ns-a', type: 'work.requirement', id: unicodeId });

export const keys = Object.freeze({
  entities: Object.freeze({
    r101: '["ns-a","work.requirement","R-101"]',
    r102: '["ns-a","work.requirement","R-102"]',
    unicode: JSON.stringify(['ns-a', 'work.requirement', unicodeId])
  }),
  relations: Object.freeze({ rel1: '["rel-1"]', rel2: '["rel-2"]' }),
  bindings: Object.freeze({ b1: '["b-1"]', b2: '["b-2"]' }),
  evidence: Object.freeze({ ev1: '["ev-1"]', ev2: '["ev-2"]', ev3: '["ev-3"]' }),
  assertions: Object.freeze({ a1: '["a-1"]', a2: '["a-2"]', a3: '["a-3"]' }),
  resolutions: Object.freeze({
    r101Title: '["ns-a","work.requirement","R-101","title"]',
    r102Title: '["ns-a","work.requirement","R-102","title"]',
    unicodeTitle: JSON.stringify(['ns-a', 'work.requirement', unicodeId, 'title'])
  }),
  events: Object.freeze({ e1: '["e-1"]', e2: '["e-2"]', e3: '["e-3"]' }),
  capabilities: Object.freeze({
    cap1: '["requirements.read"]',
    cap2: '["requirements.context.read"]'
  }),
  coverage: Object.freeze({ cov1: '["src-1","requirements"]', cov2: '["src-1","requirements-v2"]', cov3: '["src-1","issues"]' })
});

export const baseSnapshot = () => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  revision: 7,
  generatedAt: t0,
  coverage: [
    { sourceInstanceId: 'src-1', scope: 'requirements', state: 'complete', cursor: 'cursor-1' }
  ],
  entities: [
    { ref: { ...refs.r101 }, revision: 'r1', sourceRefs: [source('E-1')], data: { title: 'Release preparation' } },
    { ref: { ...refs.r102 }, revision: 'r1', sourceRefs: [source('E-2')], data: { title: 'Pilot rollout' } }
  ],
  relations: [
    {
      id: 'rel-1', type: 'contains', from: { ...refs.r101 }, to: { ...refs.r102 },
      sourceRefs: [source('E-1')], evidenceRefs: ['ev-1']
    }
  ],
  bindings: [
    {
      id: 'b-1', canonicalRef: { ...refs.r101 }, externalIdentity: source('E-1'),
      state: 'active', evidenceRefs: ['ev-1']
    }
  ],
  evidence: [
    { id: 'ev-1', source: source('E-1'), observedAt: '2026-12-15T01:00:00Z' }
  ],
  assertions: [
    {
      id: 'a-1', subject: { ...refs.r101 }, property: 'title', value: 'Release preparation',
      formation: 'observed', authority: 'enterprise', evidenceRefs: ['ev-1'],
      observedAt: '2026-12-15T01:00:00Z'
    }
  ],
  resolutions: [
    {
      subject: { ...refs.r101 }, property: 'title', state: 'resolved', value: 'Release preparation',
      selectedAssertions: ['a-1'], policyRef: 'policy-1', policyVersion: 'v1',
      quality: { availability: 'present', freshness: 'fresh', consistency: 'consistent', access: 'allowed' }
    }
  ],
  events: [
    {
      id: 'e-1', type: 'work.requirement.created', subject: { ...refs.r101 },
      occurredAt: { kind: 'instant', value: '2026-12-15T01:00:00Z' },
      observedAt: '2026-12-15T01:00:00Z', sourceRefs: [source('E-1')], evidenceRefs: ['ev-1'],
      detection: 'native', arrival: 'live', label: 'Created'
    }
  ],
  capabilities: [
    { key: 'requirements.read', platform: 'supported', access: 'allowed', implementation: 'ready', health: 'ready', coverage: 'req-1' }
  ]
});

// Independent literal expectation of the complete post-batch Snapshot.
export const afterSnapshot = () => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  revision: 10,
  generatedAt: t0,
  coverage: [
    { sourceInstanceId: 'src-1', scope: 'requirements-v2', state: 'complete', cursor: 'cursor-2' }
  ],
  entities: [
    { ref: { ...refs.r101 }, revision: 'r1', sourceRefs: [source('E-1')], data: { title: 'Release preparation' } },
    { ref: { ...r103 }, revision: 'r2', sourceRefs: [source('E-3')], data: { title: unicodeTitle } }
  ],
  relations: [
    {
      id: 'rel-2', type: 'contains', from: { ...refs.r101 }, to: { ...r103 },
      sourceRefs: [source('E-1')], evidenceRefs: ['ev-2']
    }
  ],
  bindings: [
    {
      id: 'b-2', canonicalRef: { ...r103 }, externalIdentity: source('E-3'),
      state: 'active', evidenceRefs: ['ev-2']
    }
  ],
  evidence: [
    { id: 'ev-2', source: source('E-3'), observedAt: '2026-12-15T03:00:00Z' }
  ],
  assertions: [
    {
      id: 'a-2', subject: { ...r103 }, property: 'title', value: unicodeTitle,
      formation: 'observed', authority: 'enterprise', evidenceRefs: ['ev-2'],
      observedAt: '2026-12-15T03:00:00Z'
    }
  ],
  resolutions: [
    {
      subject: { ...r103 }, property: 'title', state: 'resolved', value: unicodeTitle,
      selectedAssertions: ['a-2'], policyRef: 'policy-1', policyVersion: 'v1',
      quality: { availability: 'present', freshness: 'fresh', consistency: 'consistent', access: 'allowed' }
    }
  ],
  events: [
    {
      id: 'e-2', type: 'work.requirement.created', subject: { ...r103 },
      occurredAt: { kind: 'instant', value: '2026-12-15T03:00:00Z' },
      observedAt: '2026-12-15T03:00:00Z', sourceRefs: [source('E-3')], evidenceRefs: ['ev-2'],
      detection: 'native', arrival: 'live', label: '创建 😀'
    }
  ],
  capabilities: [
    { key: 'requirements.context.read', platform: 'supported', access: 'allowed', implementation: 'ready', health: 'ready', coverage: 'ctx-1' }
  ]
});

export const newEvidence = () => ({
  id: 'ev-2', source: source('E-3'), observedAt: '2026-12-15T03:00:00Z'
});
export const newAssertion = () => ({
  id: 'a-2', subject: { ...r103 }, property: 'title', value: unicodeTitle,
  formation: 'observed', authority: 'enterprise', evidenceRefs: ['ev-2'],
  observedAt: '2026-12-15T03:00:00Z'
});
export const newResolution = () => ({
  subject: { ...r103 }, property: 'title', state: 'resolved', value: unicodeTitle,
  selectedAssertions: ['a-2'], policyRef: 'policy-1', policyVersion: 'v1',
  quality: { availability: 'present', freshness: 'fresh', consistency: 'consistent', access: 'allowed' }
});
export const newEvent = () => ({
  id: 'e-2', type: 'work.requirement.created', subject: { ...r103 },
  occurredAt: { kind: 'instant', value: '2026-12-15T03:00:00Z' },
  observedAt: '2026-12-15T03:00:00Z', sourceRefs: [source('E-3')], evidenceRefs: ['ev-2'],
  detection: 'native', arrival: 'live', label: '创建 😀'
});
export const newRelation = () => ({
  id: 'rel-2', type: 'contains', from: { ...refs.r101 }, to: { ...r103 },
  sourceRefs: [source('E-1')], evidenceRefs: ['ev-2']
});
export const newBinding = () => ({
  id: 'b-2', canonicalRef: { ...r103 }, externalIdentity: source('E-3'),
  state: 'active', evidenceRefs: ['ev-2']
});
export const newEntity = () => ({
  ref: { ...r103 }, revision: 'r2', sourceRefs: [source('E-3')], data: { title: unicodeTitle }
});
export const newCapability = () => ({
  key: 'requirements.context.read', platform: 'supported', access: 'allowed',
  implementation: 'ready', health: 'ready', coverage: 'ctx-1'
});
export const newCoverage = () => ({
  sourceInstanceId: 'src-1', scope: 'requirements-v2', state: 'complete', cursor: 'cursor-2'
});

export const fullMutations = () => [
  { op: 'put', collection: 'evidence', key: keys.evidence.ev2, reason: 'upsert', value: newEvidence() },
  { op: 'put', collection: 'entities', key: keys.entities.unicode, reason: 'upsert', value: newEntity() },
  { op: 'put', collection: 'assertions', key: keys.assertions.a2, reason: 'upsert', value: newAssertion() },
  { op: 'put', collection: 'resolutions', key: keys.resolutions.unicodeTitle, reason: 'upsert', value: newResolution() },
  { op: 'put', collection: 'relations', key: keys.relations.rel2, reason: 'upsert', value: newRelation() },
  { op: 'put', collection: 'bindings', key: keys.bindings.b2, reason: 'upsert', value: newBinding() },
  { op: 'put', collection: 'events', key: keys.events.e2, reason: 'upsert', value: newEvent() },
  { op: 'put', collection: 'capabilities', key: keys.capabilities.cap2, reason: 'upsert', value: newCapability() },
  { op: 'put', collection: 'coverage', key: keys.coverage.cov2, reason: 'upsert', value: newCoverage() },
  { op: 'remove', collection: 'entities', key: keys.entities.r102, reason: 'retire' },
  { op: 'remove', collection: 'relations', key: keys.relations.rel1, reason: 'retract' },
  { op: 'remove', collection: 'bindings', key: keys.bindings.b1, reason: 'retire' },
  { op: 'remove', collection: 'assertions', key: keys.assertions.a1, reason: 'retract' },
  { op: 'remove', collection: 'resolutions', key: keys.resolutions.r101Title, reason: 'evict' },
  { op: 'remove', collection: 'events', key: keys.events.e1, reason: 'retract' },
  { op: 'remove', collection: 'capabilities', key: keys.capabilities.cap1, reason: 'evict' },
  { op: 'remove', collection: 'coverage', key: keys.coverage.cov1, reason: 'retire' },
  { op: 'remove', collection: 'evidence', key: keys.evidence.ev1, reason: 'retract' }
];

export const deltaEnvelope = (overrides = {}) => ({
  protocolVersion: '1.0.0-rc.2',
  namespaceId: 'ns-a',
  workspaceId: 'ws-a',
  accessEpoch: 'epoch-1',
  baseRevision: 7,
  revision: 10,
  commitId: 'commit-7-10',
  cause: 'business',
  mutations: fullMutations(),
  ...overrides
});

export const deltaWire = (overrides = {}) => JSON.stringify(deltaEnvelope(overrides));

export const fullWire = deltaWire();
