import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { contextGraphFixture } from '../fixtures/context-graph.mjs';

const unavailable = { status: 'unavailable' };
const capability = 'requirements.context.read';
const versionPattern = /^v1:[0-9a-f]{16}$/;
const queryR101 = { capability, requirementId: 'R-101' };
const queryR102 = { capability, requirementId: 'R-102' };

const expectedR101Nodes = [
  { id: 'R-101', kind: 'requirement', label: 'Release preparation', plannedDate: '2026-12-18' },
  { id: 'R-101-P1', kind: 'phase', label: 'Design', state: 'done', plannedDate: '2026-12-10' },
  { id: 'R-101-P2', kind: 'phase', label: 'Implementation', state: 'current', plannedDate: '2026-12-18' },
  { id: 'R-101-P3', kind: 'phase', label: 'Verification', state: 'next', plannedDate: '2026-12-20' },
  { id: 'R-101-P4', kind: 'milestone', label: 'Release decision', state: 'later', plannedDate: '2026-12-22' }
];
const expectedR101Edges = [
  { id: 'R-101-E01', from: 'R-101', to: 'R-101-P1', relation: 'has-phase' },
  { id: 'R-101-E02', from: 'R-101-P1', to: 'R-101-P2', relation: 'next' },
  { id: 'R-101-E03', from: 'R-101-P2', to: 'R-101-P3', relation: 'next' },
  { id: 'R-101-E04', from: 'R-101-P3', to: 'R-101-P4', relation: 'next' }
];
const expectedR101Evidence = [
  {
    id: 'R-101-V1', nodeId: 'R-101-P2', label: 'Implementation checkpoint accepted',
    observedAt: '2026-12-18T09:00:00+08:00', source: 'synthetic-ci', version: 1
  },
  {
    id: 'R-101-V2', nodeId: 'R-101-P3', label: 'Verification readiness evidence',
    observedAt: '2026-12-18T09:05:00+08:00', source: 'synthetic-ci', version: 1
  }
];

function expectedR101(overrides = {}) {
  return {
    status: 'ok',
    requirementId: 'R-101',
    quality: { coverage: 'complete', limitations: [] },
    counts: { nodes: 5, edges: 4, evidence: 2 },
    nodes: expectedR101Nodes,
    edges: expectedR101Edges,
    evidence: expectedR101Evidence,
    ...overrides
  };
}

function withoutVersion(result) {
  assert.equal(result.status, 'ok');
  assert.match(result.version, versionPattern);
  const { version, ...body } = result;
  return body;
}

async function queryWorld(world, subject, query, options = {}) {
  const fixture = contextGraphFixture({ world, ...options });
  const runtime = createBackendRuntime(fixture);
  assert.equal(runtime.start(), 'started');
  try {
    return await runtime.openView(subject).query(query);
  } finally {
    assert.equal(runtime.close(), 'closed');
  }
}

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-context-graph-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return join(root, 'r101.sqlite');
}

for (const [name, create] of [
  ['direct', ports => createBackendRuntime(ports)],
  ['managed', ports => createManagedBackendRuntime({ ports })]
]) {
  test(name + ' facade returns A/R-101 authorized phases, next node, evidence, quality and version at one cut', async t => {
    const fixture = contextGraphFixture();
    const runtime = create(fixture);
    t.after(() => runtime.close());
    assert.equal(await runtime.start(), 'started');
    const view = runtime.openView('A');
    const result = await view.query(queryR101);
    assert.match(result.version, versionPattern);
    assert.deepEqual(withoutVersion(result), expectedR101());
    assert.deepEqual(JSON.parse(JSON.stringify(result)), result, 'projection must contain only public fields');
    assert.deepEqual(await view.query({ capability: 'requirements.context.write', requirementId: 'R-101' }),
      { status: 'unsupported' });
    assert.deepEqual(await view.query({ capability }), unavailable);
  });
}

test('target-level denial or unknown id before delivery does not poison a handle; each subject still reads its own scope', async t => {
  const fixture = contextGraphFixture();
  const runtime = createBackendRuntime(fixture);
  t.after(() => runtime.close());
  assert.equal(runtime.start(), 'started');
  const a = runtime.openView('A');
  const b = runtime.openView('B');
  assert.deepEqual(await a.query(queryR102), unavailable);
  assert.deepEqual(await a.query({ capability, requirementId: 'R-999' }), unavailable);
  assert.deepEqual(await b.query(queryR101), unavailable);
  assert.deepEqual(await b.query({ capability, requirementId: 'R-999' }), unavailable);
  assert.equal(fixture.stats.versionCalls, 0);
  assert.equal(fixture.stats.snapshotCalls, 0);

  const own = await b.query(queryR102);
  assert.match(own.version, versionPattern);
  assert.deepEqual(withoutVersion(own), {
    status: 'ok',
    requirementId: 'R-102',
    quality: { coverage: 'complete', limitations: [] },
    counts: { nodes: 2, edges: 1, evidence: 1 },
    nodes: [
      { id: 'R-102', kind: 'requirement', label: 'Intake review', plannedDate: '2026-12-21' },
      { id: 'R-102-P1', kind: 'phase', label: 'Intake', state: 'current', plannedDate: '2026-12-21' }
    ],
    edges: [{ id: 'R-102-E01', from: 'R-102', to: 'R-102-P1', relation: 'has-phase' }],
    evidence: [{
      id: 'R-102-V1', nodeId: 'R-102-P1', label: 'Intake request recorded',
      observedAt: '2026-12-15T09:00:00+08:00', source: 'synthetic-intake', version: 1
    }]
  });
  assert.equal(fixture.stats.versionCalls, 1);
  assert.equal(fixture.stats.snapshotCalls, 1);
  assert.deepEqual(withoutVersion(await a.query(queryR101)), expectedR101());
  assert.equal(fixture.stats.versionCalls, 2);
  assert.equal(fixture.stats.snapshotCalls, 2);
  assert.deepEqual(await runtime.openView('A').query({ capability: 'requirements.read' }), unavailable);
});

test('two worlds differing only in hidden nodes, evidence or sort ranks produce identical external output, counts and version', async () => {
  const a1 = await queryWorld('W1', 'A', queryR101);
  const a2 = await queryWorld('W2', 'A', queryR101);
  assert.deepEqual(a2, a1);
  assert.deepEqual(withoutVersion(a1), expectedR101());
  assert.equal(JSON.stringify(a2).includes('HIDDEN'), false);
  assert.equal(JSON.stringify(a2).includes('restricted'), false);
  assert.deepEqual(a2.counts, { nodes: 5, edges: 4, evidence: 2 });
  assert.deepEqual(a2.quality, { coverage: 'complete', limitations: [] });

  const b1 = await queryWorld('W2', 'B', queryR102);
  const b2 = await queryWorld('W1', 'B', queryR102);
  assert.deepEqual(b1, b2);
  assert.equal(b1.requirementId, 'R-102');
  assert.deepEqual(b1.counts, { nodes: 2, edges: 1, evidence: 1 });
});

test('hidden intermediate node breaks traversal even when its descendant and edges are authorized', async () => {
  const c1 = await queryWorld('W1', 'C', queryR101);
  const c2 = await queryWorld('W2', 'C', queryR101);
  assert.deepEqual(c2, c1);
  assert.deepEqual(withoutVersion(c1), {
    status: 'ok',
    requirementId: 'R-101',
    quality: { coverage: 'complete', limitations: [] },
    counts: { nodes: 2, edges: 1, evidence: 0 },
    nodes: [expectedR101Nodes[0], expectedR101Nodes[1]],
    edges: [expectedR101Edges[0]],
    evidence: []
  });
  assert.equal(JSON.stringify(c1).includes('R-101-P3'), false);
  assert.equal(JSON.stringify(c1).includes('R-101-P2'), false);
});

test('unauthorized fields are omitted before versioning and changing only those values cannot change D output', async () => {
  const d1 = await queryWorld('W1', 'D', queryR101);
  const d3 = await queryWorld('W3', 'D', queryR101);
  assert.deepEqual(d3, d1);
  const expectedNodes = expectedR101Nodes.map(node => {
    if (node.id !== 'R-101-P3') return node;
    const { plannedDate, ...trimmed } = node;
    return trimmed;
  });
  const expectedEvidence = expectedR101Evidence.map(item => {
    if (item.id !== 'R-101-V2') return item;
    const { version, ...trimmed } = item;
    return trimmed;
  });
  assert.deepEqual(withoutVersion(d1), expectedR101({ nodes: expectedNodes, evidence: expectedEvidence }));
  assert.equal('plannedDate' in d1.nodes.find(node => node.id === 'R-101-P3'), false);
  assert.equal('version' in d1.evidence.find(item => item.id === 'R-101-V2'), false);

  const a1 = await queryWorld('W1', 'A', queryR101);
  const a3 = await queryWorld('W3', 'A', queryR101);
  assert.notEqual(a3.version, a1.version);
  assert.notDeepEqual(a3, a1);
  assert.equal(a3.nodes.find(node => node.id === 'R-101-P3').plannedDate, '2026-12-31');
  assert.equal(a3.evidence.find(item => item.id === 'R-101-V2').version, 99);
});

test('partial and unknown source quality is returned as limitations, never as complete', async t => {
  const complete = await queryWorld('W1', 'A', queryR101);
  const partial = await queryWorld('W1', 'A', queryR101, { coverage: 'partial' });
  assert.deepEqual(withoutVersion(partial), expectedR101({
    quality: { coverage: 'partial', limitations: ['source-partial'] }
  }));
  assert.notEqual(partial.version, complete.version);

  const unknown = await queryWorld('W1', 'A', queryR101, { coverage: 'unknown' });
  assert.deepEqual(withoutVersion(unknown), expectedR101({
    quality: { coverage: 'unknown', limitations: ['source-unknown'] }
  }));
  assert.notEqual(unknown.version, complete.version);

  const fixture = contextGraphFixture();
  fixture.context.snapshot = () => ({ status: 'unavailable' });
  const runtime = createBackendRuntime(fixture);
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  assert.deepEqual(await runtime.openView('A').query(queryR101), unavailable);
});

test('missing fine-grained context authorization fails closed even when the coarse requirement is granted', async t => {
  const fixture = contextGraphFixture();
  const runtime = createBackendRuntime({
    access: { mayRead: () => true },
    source: fixture.source,
    context: fixture.context
  });
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  assert.deepEqual(await runtime.openView('A').query(queryR101), unavailable);
  const second = await runtime.openView('A').query(queryR101);
  assert.deepEqual(second, unavailable);
});

test('a bounded query applies node and evidence budgets only after authorization trimming', async t => {
  const nodes = [{ id: 'R-101', kind: 'requirement', label: 'Root', plannedDate: '2026-12-18' }];
  const edges = [];
  for (let index = 1; index <= 40; index += 1) {
    const suffix = String(index).padStart(2, '0');
    nodes.push({ id: 'R-101-P' + suffix, kind: 'phase', label: 'Phase ' + suffix, state: 'later', plannedDate: '2026-12-20' });
    edges.push({ id: 'R-101-E' + suffix, from: 'R-101', to: 'R-101-P' + suffix, relation: 'has-phase' });
  }
  const evidence = Array.from({ length: 20 }, (_, index) => ({
    id: 'R-101-V' + String(index + 1).padStart(2, '0'),
    nodeId: 'R-101', label: 'Evidence ' + (index + 1), observedAt: '2026-12-18T09:00:00+08:00',
    source: 'synthetic-budget', version: 1
  }));
  const source = {
    version: () => ({ status: 'ok', version: 1 }),
    snapshot: () => ({ status: 'ok', version: 1, coverage: 'complete', nodes, edges, evidence })
  };
  // Explicit context authorization permits the whole synthetic source for A;
  // the projection still must obey the bounded query limits.
  const runtime = createBackendRuntime({
    access: {
      mayRead: (subject, requirementId) => subject === 'A' && requirementId === 'R-101',
      mayReadContext: (subject, resource) => subject === 'A' && resource.requirementId === 'R-101',
      contextRevision: () => 1
    },
    source: { listIds: () => ({ status: 'unavailable' }), find: () => undefined },
    context: source
  });
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const result = await runtime.openView('A').query(queryR101);
  assert.equal(result.status, 'ok');
  assert.match(result.version, versionPattern);
  assert.equal(result.counts.nodes, 32);
  assert.equal(result.counts.edges, 31);
  assert.equal(result.counts.evidence, 16);
  assert.deepEqual(result.nodes[0], {
    id: 'R-101', kind: 'requirement', label: 'Root', plannedDate: '2026-12-18'
  });
  assert.equal(result.nodes[1].id, 'R-101-P01');
  assert.equal(result.nodes.at(-1).id, 'R-101-P31');
  assert.equal(result.evidence[0].id, 'R-101-V01');
  assert.equal(result.evidence.at(-1).id, 'R-101-V16');
  assert.deepEqual(result.quality, {
    coverage: 'partial',
    limitations: ['node-budget', 'evidence-budget']
  });
});

test('depth budget reports partial with a limitation rather than silently omitting a successor', async t => {
  const nodes = [{ id: 'R-101', kind: 'requirement', label: 'Root' }];
  const edges = [];
  for (let index = 1; index <= 6; index += 1) {
    const suffix = String(index).padStart(2, '0');
    nodes.push({ id: 'R-101-P' + suffix, kind: 'phase', label: 'Phase ' + suffix });
    edges.push({
      id: 'R-101-E' + suffix,
      from: index === 1 ? 'R-101' : 'R-101-P' + String(index - 1).padStart(2, '0'),
      to: 'R-101-P' + suffix,
      relation: index === 1 ? 'has-phase' : 'next'
    });
  }
  const runtime = createBackendRuntime({
    access: {
      mayRead: (subject, requirementId) => subject === 'A' && requirementId === 'R-101',
      mayReadContext: (subject, resource) => subject === 'A' && resource.requirementId === 'R-101',
      contextRevision: () => 1
    },
    source: { listIds: () => ({ status: 'unavailable' }), find: () => undefined },
    context: {
      version: () => ({ status: 'ok', version: 1 }),
      snapshot: () => ({ status: 'ok', version: 1, coverage: 'complete', nodes, edges, evidence: [] })
    }
  });
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const result = await runtime.openView('A').query(queryR101);
  assert.equal(result.status, 'ok');
  assert.equal(result.counts.nodes, 5);
  assert.equal(result.counts.edges, 4);
  assert.deepEqual(result.nodes.map(node => node.id),
    ['R-101', 'R-101-P01', 'R-101-P02', 'R-101-P03', 'R-101-P04']);
  assert.deepEqual(result.quality, { coverage: 'partial', limitations: ['depth-budget'] });
});

test('cache hits still revalidate current authorization; root revocation blocks without reading the snapshot', async t => {
  const fixture = contextGraphFixture();
  const runtime = createBackendRuntime(fixture);
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  const first = await view.query(queryR101);
  assert.deepEqual(withoutVersion(first), expectedR101());
  assert.equal(fixture.stats.versionCalls, 1);
  assert.equal(fixture.stats.snapshotCalls, 1);

  const cached = await view.query(queryR101);
  assert.deepEqual(cached, first);
  assert.equal(fixture.stats.versionCalls, 2);
  assert.equal(fixture.stats.snapshotCalls, 1, 'the second identical query must hit the bounded cache');

  fixture.revokeRequirement('A', 'R-101');
  assert.deepEqual(await view.query(queryR101), unavailable);
  assert.equal(fixture.stats.versionCalls, 2, 'coarse denial must happen before a cache-hit version read');
  assert.equal(fixture.stats.snapshotCalls, 1);
});

test('partial evidence revocation fences the old handle; a fresh handle returns only currently authorized evidence', async t => {
  const fixture = contextGraphFixture();
  const runtime = createBackendRuntime(fixture);
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  const first = await view.query(queryR101);
  assert.deepEqual(withoutVersion(first), expectedR101());
  assert.deepEqual(await view.query(queryR101), first);
  assert.equal(fixture.stats.snapshotCalls, 1);

  fixture.revokeEvidence('A', 'R-101-V2');
  assert.deepEqual(await view.query(queryR101), unavailable);
  assert.deepEqual(await view.query(queryR101), unavailable);
  assert.equal(fixture.stats.snapshotCalls, 1, 'the fenced handle must not rebuild or return cached data');

  const afterRevoke = await runtime.openView('A').query(queryR101);
  assert.equal(afterRevoke.status, 'ok');
  assert.equal(fixture.stats.snapshotCalls, 2, 'a fresh handle rebuilds from current permission');
  assert.deepEqual(withoutVersion(afterRevoke), expectedR101({
    counts: { nodes: 5, edges: 4, evidence: 1 },
    evidence: [expectedR101Evidence[0]]
  }));
  assert.notEqual(afterRevoke.version, first.version);
});

test('context delivery fails closed without a trusted authorization revision and never reads the source', async t => {
  const fixture = contextGraphFixture({ exposeRevision: false });
  const runtime = createBackendRuntime(fixture);
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  assert.deepEqual(await view.query(queryR101), unavailable);
  assert.equal(fixture.access.mayRead('A', 'R-101'), true);
  assert.equal(fixture.stats.versionCalls, 0);
  assert.equal(fixture.stats.snapshotCalls, 0);
  assert.deepEqual(await runtime.openView('A').query(queryR101), unavailable);
  assert.equal(fixture.stats.versionCalls, 0);
});

test('connected peer route and destination are bound into the context reader and old handles fence on close', async t => {
  const fixture = contextGraphFixture({ allowedDestination: 'screen' });
  const peer = {};
  const runtime = createBackendRuntime({
    ...fixture,
    authorizePeer(candidate) {
      return candidate === peer ? { channel: 'context-A', subject: 'A', destination: 'screen', scope: 'demo' } : undefined;
    }
  });
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.connectView(peer);
  assert.ok(view);
  const result = await view.query(queryR101, new AbortController().signal);
  assert.deepEqual(withoutVersion(result), expectedR101());
  assert.deepEqual(await runtime.openView('A').query(queryR101), unavailable);
  assert.equal(runtime.connectView({}), undefined);

  const freshRuntime = createBackendRuntime(fixture);
  t.after(freshRuntime.close);
  assert.equal(freshRuntime.start(), 'started');
  const direct = freshRuntime.openView('A');
  const controller = new AbortController();
  const cancelled = direct.query(queryR101, controller.signal);
  controller.abort();
  assert.deepEqual(await cancelled, { status: 'cancelled' });
  assert.equal(fixture.stats.versionCalls, 1);
  assert.equal(freshRuntime.close(), 'closed');
  assert.deepEqual(await direct.query(queryR101), unavailable);
});

test('delivered cached results are deeply immutable and cannot pollute later cache hits', async t => {
  const fixture = contextGraphFixture();
  const runtime = createBackendRuntime(fixture);
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  const first = await view.query(queryR101);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first.nodes));
  assert.ok(Object.isFrozen(first.nodes[0]));
  assert.ok(Object.isFrozen(first.counts));
  assert.ok(Object.isFrozen(first.quality.limitations));
  assert.ok(Object.isFrozen(first.evidence[0]));
  assert.throws(() => { first.nodes.find(node => node.id === 'R-101-P3').label = 'TAMPERED-BY-CONSUMER'; }, TypeError);
  assert.throws(() => { first.counts.nodes = 999; }, TypeError);
  assert.throws(() => { first.nodes.push({ id: 'fake', kind: 'phase' }); }, TypeError);
  const second = await view.query(queryR101);
  assert.deepEqual(second, first);
  assert.equal(fixture.stats.snapshotCalls, 1, 'the immutable result must still be served from cache');
  assert.equal(second.nodes.find(node => node.id === 'R-101-P3').label, 'Verification');
  assert.equal(second.counts.nodes, 5);
});

test('a handle that observed revocation stays fenced after re-grant; fresh handles are required', async () => {
  for (const [name, create] of [
    ['direct', ports => createBackendRuntime(ports)],
    ['managed', ports => createManagedBackendRuntime({ ports })]
  ]) {
    const fixture = contextGraphFixture();
    const runtime = create(fixture);
    try {
      assert.equal(await runtime.start(), 'started');
      const old = runtime.openView('A');
      assert.deepEqual(withoutVersion(await old.query(queryR101)), expectedR101(), name);
      fixture.revokeRequirement('A', 'R-101');
      assert.deepEqual(await old.query(queryR101), unavailable, name + ' revoke');
      fixture.grantRequirement('A', 'R-101');
      assert.deepEqual(await old.query(queryR101), unavailable, name + ' old handle must not revive');
      const fresh = runtime.openView('A');
      assert.deepEqual(withoutVersion(await fresh.query(queryR101)), expectedR101(), name + ' fresh handle');
    } finally {
      assert.equal(await runtime.close(), 'closed');
    }
  }
});

test('a connected peer handle that observed revocation also stays fenced after re-grant', async () => {
  const fixture = contextGraphFixture();
  const peer = {};
  const runtime = createBackendRuntime({
    ...fixture,
    authorizePeer(candidate) {
      return candidate === peer ? { channel: 'ctx-peer', subject: 'A', destination: 'screen', scope: 'demo' } : undefined;
    }
  });
  try {
    assert.equal(runtime.start(), 'started');
    const old = runtime.connectView(peer);
    assert.ok(old);
    assert.deepEqual(withoutVersion(await old.query(queryR101)), expectedR101());
    fixture.revokeRequirement('A', 'R-101');
    assert.deepEqual(await old.query(queryR101), unavailable);
    fixture.grantRequirement('A', 'R-101');
    assert.deepEqual(await old.query(queryR101), unavailable);
    const fresh = runtime.connectView(peer);
    assert.ok(fresh);
    assert.deepEqual(withoutVersion(await fresh.query(queryR101)), expectedR101());
  } finally {
    assert.equal(runtime.close(), 'closed');
  }
});

for (const [name, create] of [
  ['direct', ports => createBackendRuntime(ports)],
  ['managed', ports => createManagedBackendRuntime({ ports })]
]) {
  test(name + ' mid-query evidence revocation is discarded by the final fence and the old handle stays dead', async t => {
    const fixture = contextGraphFixture();
    const original = fixture.access.mayReadContext;
    let armed = true;
    fixture.access.mayReadContext = (subject, resource, context) => {
      if (armed && subject === 'A' && resource.kind === 'evidence' && resource.evidenceId === 'R-101-V2') {
        armed = false;
        fixture.revokeEvidence('A', 'R-101-V1');
      }
      return original(subject, resource, context);
    };
    const runtime = create(fixture);
    t.after(() => runtime.close());
    assert.equal(await runtime.start(), 'started');
    const old = runtime.openView('A');
    assert.deepEqual(await old.query(queryR101), unavailable);
    assert.equal(fixture.access.mayRead('A', 'R-101'), true);
    assert.equal(fixture.access.mayReadContext('A', {
      kind: 'evidence', requirementId: 'R-101', evidenceId: 'R-101-V1'
    }), false);
    assert.deepEqual(await old.query(queryR101), unavailable);
    const fresh = await runtime.openView('A').query(queryR101);
    assert.deepEqual(withoutVersion(fresh), expectedR101({
      counts: { nodes: 5, edges: 4, evidence: 1 },
      evidence: [expectedR101Evidence[1]]
    }));
  });

  test(name + ' mid-query root revocation is discarded by the final fence and never cached', async t => {
    const fixture = contextGraphFixture();
    const original = fixture.access.mayReadContext;
    let armed = true;
    fixture.access.mayReadContext = (subject, resource, context) => {
      if (armed && subject === 'A' && resource.kind === 'evidence' && resource.evidenceId === 'R-101-V1') {
        armed = false;
        fixture.revokeRequirement('A', 'R-101');
      }
      return original(subject, resource, context);
    };
    const runtime = create(fixture);
    t.after(() => runtime.close());
    assert.equal(await runtime.start(), 'started');
    const old = runtime.openView('A');
    assert.deepEqual(await old.query(queryR101), unavailable);
    assert.equal(fixture.access.mayRead('A', 'R-101'), false);
    assert.deepEqual(await old.query(queryR101), unavailable);
    assert.deepEqual(await runtime.openView('A').query(queryR101), unavailable);
    assert.equal(fixture.stats.snapshotCalls, 1, 'the revoked handle query must not be cached for a retry');
  });
}

test('authorized unsupported kinds/relations and invalid fields degrade to partial invalid-source-record', async t => {
  const source = {
    version: () => ({ status: 'ok', version: 1 }),
    snapshot: () => ({
      status: 'ok',
      version: 1,
      coverage: 'complete',
      nodes: [
        { id: 'R-101', kind: 'requirement', label: 'Root' },
        { id: 'R-101-P1', kind: 'phase', label: 'Design', state: 'done', plannedDate: 'not-a-date' },
        { id: 'R-101-P2', kind: 'phase', label: 'Behind unknown relation', state: 'next', plannedDate: '2026-12-20' },
        { id: 'R-101-T1', kind: 'task', label: 'Unsupported kind' }
      ],
      edges: [
        { id: 'R-101-E01', from: 'R-101', to: 'R-101-P1', relation: 'has-phase' },
        { id: 'R-101-E02', from: 'R-101-P1', to: 'R-101-P2', relation: 'depends-on' },
        { id: 'R-101-E03', from: 'R-101', to: 'R-101-T1', relation: 'has-phase' }
      ],
      evidence: [{
        id: 'R-101-V1', nodeId: 'R-101-P1', label: 'Bad timestamp evidence',
        observedAt: 'not-a-time', source: 'synthetic', version: 1
      }]
    })
  };
  const runtime = createBackendRuntime({
    access: { mayRead: () => true, mayReadContext: () => true, contextRevision: () => 1 },
    source: { listIds: () => ({ status: 'unavailable' }), find: () => undefined },
    context: source
  });
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const result = await runtime.openView('A').query(queryR101);
  assert.match(result.version, versionPattern);
  assert.deepEqual(withoutVersion(result), {
    status: 'ok',
    requirementId: 'R-101',
    quality: { coverage: 'partial', limitations: ['invalid-source-record'] },
    counts: { nodes: 2, edges: 1, evidence: 1 },
    nodes: [
      { id: 'R-101', kind: 'requirement', label: 'Root' },
      { id: 'R-101-P1', kind: 'phase', label: 'Design', state: 'done' }
    ],
    edges: [{ id: 'R-101-E01', from: 'R-101', to: 'R-101-P1', relation: 'has-phase' }],
    evidence: [{
      id: 'R-101-V1', nodeId: 'R-101-P1', label: 'Bad timestamp evidence', source: 'synthetic', version: 1
    }]
  });
});

test('managed R-101 store serves context from its authoritative graph and revocation persists across handles and restart', async t => {
  const path = scratch(t);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  try {
    assert.equal(await runtime.start(), 'started');
    const old = runtime.openView('A');
    const result = await old.query(queryR101);
    assert.deepEqual(withoutVersion(result), expectedR101());
    assert.deepEqual(await runtime.openView('B').query(queryR101), unavailable);
    assert.deepEqual(await runtime.openView('A').query(queryR102), unavailable);
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    assert.deepEqual(await old.query(queryR101), unavailable);
    assert.deepEqual(await runtime.openView('A').query(queryR101), unavailable);
    assert.equal(await runtime.close(), 'closed');

    const reopened = createManagedBackendRuntime({ r101DatabasePath: path });
    try {
      assert.equal(await reopened.start(), 'started');
      assert.deepEqual(await reopened.openView('A').query(queryR101), unavailable);
    } finally {
      assert.equal(await reopened.close(), 'closed');
    }
  } finally {
    await runtime.close();
  }
});

test('managed runtime with R-101 store and injected fine-grained fixture still treats the store grant as authoritative', async t => {
  const path = scratch(t);
  const fixture = contextGraphFixture();
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path, ports: fixture });
  try {
    assert.equal(await runtime.start(), 'started');
    const old = runtime.openView('A');
    assert.deepEqual(withoutVersion(await old.query(queryR101)), expectedR101());
    assert.equal(fixture.access.mayRead('A', 'R-101'), true);
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    assert.equal(fixture.access.mayRead('A', 'R-101'), true);
    assert.deepEqual(await old.query(queryR101), unavailable);
    assert.deepEqual(await runtime.openView('A').query(queryR101), unavailable);
  } finally {
    await runtime.close();
  }
});

test('a handle revalidates every requirement it delivered, not only its most recent query', async t => {
  const allowedEvidence = new Set(['R-1-V1', 'R-2-V1']);
  const source = {
    version: requirementId => ['R-1', 'R-2'].includes(requirementId)
      ? { status: 'ok', version: 1 }
      : { status: 'unavailable' },
    snapshot: requirementId => {
      if (!['R-1', 'R-2'].includes(requirementId)) return { status: 'unavailable' };
      return {
        status: 'ok',
        version: 1,
        coverage: 'complete',
        nodes: [
          { id: requirementId, kind: 'requirement', label: 'Requirement ' + requirementId },
          { id: requirementId + '-P1', kind: 'phase', label: 'Phase', state: 'current' }
        ],
        edges: [{ id: requirementId + '-E01', from: requirementId, to: requirementId + '-P1', relation: 'has-phase' }],
        evidence: [{
          id: requirementId + '-V1', nodeId: requirementId + '-P1', label: 'Evidence',
          observedAt: '2026-12-18T09:00:00+08:00', source: 'synthetic', version: 1
        }]
      };
    }
  };
  const runtime = createBackendRuntime({
    access: {
      mayRead: (subject, requirementId) => subject === 'A' && ['R-1', 'R-2'].includes(requirementId),
      mayReadContext: (subject, resource) => {
        if (subject !== 'A') return false;
        if (resource.kind === 'evidence' || resource.kind === 'evidence-field') {
          return allowedEvidence.has(resource.evidenceId);
        }
        return ['R-1', 'R-2'].includes(resource.requirementId);
      },
      // Deliberately constant to prove the delivered-resource history check
      // independently catches a between-query revocation on an earlier scope.
      contextRevision: () => 1
    },
    source: { listIds: () => ({ status: 'unavailable' }), find: () => undefined },
    context: source
  });
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  const q1 = { capability, requirementId: 'R-1' };
  const q2 = { capability, requirementId: 'R-2' };
  const first = await view.query(q1);
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.evidence.map(item => item.id), ['R-1-V1']);
  const second = await view.query(q2);
  assert.equal(second.status, 'ok');
  assert.deepEqual(second.evidence.map(item => item.id), ['R-2-V1']);

  allowedEvidence.delete('R-1-V1');
  assert.deepEqual(await view.query(q1), unavailable);
  assert.deepEqual(await view.query(q2), unavailable, 'losing an earlier delivered scope fences the whole handle');
  const fresh = await runtime.openView('A').query(q1);
  assert.equal(fresh.status, 'ok');
  assert.deepEqual(fresh.evidence, []);
  assert.deepEqual(fresh.counts, { nodes: 2, edges: 1, evidence: 0 });
});

test('an unrelated grant or revision change does not poison an already delivered requirement on the same handle', async t => {
  const fixture = contextGraphFixture();
  const runtime = createBackendRuntime(fixture);
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  const first = await view.query(queryR101);
  assert.deepEqual(withoutVersion(first), expectedR101());
  fixture.grantRequirement('A', 'R-102');
  const afterRevision = await view.query(queryR101);
  assert.deepEqual(afterRevision, first);
  assert.equal(fixture.stats.snapshotCalls, 2, 'a changed authorization revision rebuilds the cache instead of poisoning the handle');
  assert.deepEqual(await view.query(queryR102), unavailable, 'an unrelated target denial must not kill the handle');
  const snapshotsAfterUnrelatedTarget = fixture.stats.snapshotCalls;
  const afterDenial = await view.query(queryR101);
  assert.deepEqual(afterDenial, first);
  assert.equal(fixture.stats.snapshotCalls, snapshotsAfterUnrelatedTarget,
    'the surviving requirement still hits its rebuilt cache entry');
});

test('a transient malformed snapshot with stable authorization fails only that query, not the handle', async t => {
  let malformed = true;
  const runtime = createBackendRuntime({
    access: {
      mayRead: () => true,
      mayReadContext: () => true,
      contextRevision: () => 1
    },
    source: { listIds: () => ({ status: 'unavailable' }), find: () => undefined },
    context: {
      version: () => ({ status: 'ok', version: 1 }),
      snapshot: () => malformed
        ? {
            status: 'ok', version: 1, coverage: 'complete',
            nodes: [{ id: 'R-101', kind: 'requirement', label: 'Root' }, { id: 'R-101', kind: 'phase', label: 'Duplicate' }],
            edges: [], evidence: []
          }
        : {
            status: 'ok', version: 1, coverage: 'complete',
            nodes: [{ id: 'R-101', kind: 'requirement', label: 'Root' }],
            edges: [], evidence: []
          }
    }
  });
  t.after(runtime.close);
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  assert.deepEqual(await view.query(queryR101), unavailable);
  malformed = false;
  const recovered = await view.query(queryR101);
  assert.equal(recovered.status, 'ok');
  assert.deepEqual(recovered.nodes, [{ id: 'R-101', kind: 'requirement', label: 'Root' }]);
  assert.deepEqual(recovered.counts, { nodes: 1, edges: 0, evidence: 0 });
});
