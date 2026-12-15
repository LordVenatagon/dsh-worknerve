import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { formatBusinessZonedTime } from '@worknerve/dsh-plugin/client';
import { publicFixture } from '../fixtures/requirements.mjs';
import { timelineFixture, timelineInitial } from '../fixtures/timeline.mjs';

const capability = 'workbench.timeline.read';
const unavailable = { status: 'unavailable' };

function scratch(t, prefix = 'worknerve-timeline-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return join(root, 'r101.sqlite');
}

function runtimeWithFixture(t) {
  const fixture = timelineFixture();
  const runtime = createBackendRuntime(fixture.ports);
  t.after(() => runtime.close());
  assert.equal(runtime.start(), 'started');
  return { fixture, runtime };
}

test('timeline defaults to active requirements, exposes completed only on explicit query, and keeps A/B worlds isolated', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const b = runtime.openView('B');
  const active = await a.query({ capability });
  assert.equal(active.status, 'ok');
  assert.equal(active.scope, 'active');
  assert.equal(active.businessTimeZone, 'Asia/Singapore');
  // R-103 is partially covered, so the aggregate of the active world is
  // partial even though the source overall coverage is complete.
  assert.equal(active.coverage, 'partial');
  assert.deepEqual(active.items.map(item => item.id),
    ['R-101', 'R-103', 'R-104', 'R-107', 'R-108', 'R-109', 'R-110']);
  assert.ok(active.items.every(item => item.lifecycle === 'active'));
  assert.ok(!active.items.some(item => item.id === 'R-105' || item.id === 'R-102' || item.id === 'R-106'));

  const completed = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(completed.status, 'ok');
  assert.equal(completed.scope, 'completed');
  assert.deepEqual(completed.items.map(item => item.id), ['R-105']);
  assert.equal(completed.items[0].lifecycle, 'completed');

  const targeted = await a.query({ capability, requirementId: 'R-105' });
  assert.equal(targeted.status, 'ok');
  assert.equal(targeted.scope, 'requirement');
  assert.deepEqual(targeted.items.map(item => item.id), ['R-105']);

  // Hidden / unauthorized targets are indistinguishable from unknown ones.
  assert.deepEqual(await a.query({ capability, requirementId: 'R-102' }), unavailable);
  assert.deepEqual(await a.query({ capability, requirementId: 'R-106' }), unavailable);
  assert.deepEqual(await a.query({ capability, requirementId: 'R-000' }), unavailable);
  const bActive = await b.query({ capability });
  assert.equal(bActive.status, 'ok');
  assert.deepEqual(bActive.items.map(item => item.id), ['R-102']);
  assert.ok(!bActive.items.some(item => item.id === 'R-101'));
  assert.deepEqual(await b.query({ capability, requirementId: 'R-101' }), unavailable);
  assert.deepEqual((await b.query({ capability, lifecycle: 'completed' })).items.map(item => item.id), ['R-106']);
  // Legacy requirements.read remains intact and authorized.
  const legacy = await a.query({ capability: 'requirements.read' });
  assert.equal(legacy.status, 'ok');
  assert.ok('requirements' in legacy);
  assert.deepEqual(legacy.requirements.map(item => item.id),
    ['R-101', 'R-103', 'R-104', 'R-105', 'R-107', 'R-108', 'R-109', 'R-110']);
});

test('R-101 keeps original plan, shows two reschedules with occurrence instants and authorized evidence, and never guesses unknown dates or next nodes', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const result = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(result.status, 'ok');
  const item = result.items[0];
  // Independent expected values for the public synthetic fixture.
  assert.equal(item.title, 'Release preparation');
  assert.equal(item.lifecycle, 'active');
  assert.equal(item.schedule.original, '2026-12-18');
  assert.equal(item.schedule.current, '2026-12-22');
  assert.equal(item.schedule.rescheduled, true);
  assert.deepEqual(item.schedule.changes, [
    { prior: '2026-12-18', next: '2026-12-20', occurredAt: timelineInitial.INSTANT_1 },
    { prior: '2026-12-20', next: '2026-12-22', occurredAt: timelineInitial.INSTANT_2 }
  ]);
  assert.deepEqual(item.nextNode, { id: 'R-101-P3', label: 'Verification', plannedDate: '2026-12-22' });
  assert.deepEqual(item.nodes, [
    { id: 'R-101-P1', kind: 'phase', label: 'Design', state: 'done', plannedDate: '2026-12-10' },
    { id: 'R-101-P2', kind: 'phase', label: 'Implementation', state: 'current', plannedDate: '2026-12-18' },
    { id: 'R-101-P3', kind: 'phase', label: 'Verification', state: 'next', plannedDate: '2026-12-22' },
    { id: 'R-101-P4', kind: 'milestone', label: 'Release decision', state: 'later' }
  ]);
  // P4 has no plannedDate in the committed source: the field is absent, not guessed.
  assert.equal('plannedDate' in item.nodes[3], false);
  assert.deepEqual(item.evidence.map(evidence => [evidence.id, evidence.nodeId, evidence.source, evidence.version]), [
    ['R-101-V1', 'R-101-P2', 'synthetic-ci', 1],
    ['R-101-V2', 'R-101-P3', 'synthetic-review', 2]
  ]);
  assert.equal(item.evidence[0].observedAt, '2026-12-15T02:25:00Z');
  assert.equal(item.quality.coverage, 'complete');

  const all = await a.query({ capability });
  const byId = new Map(all.items.map(entry => [entry.id, entry]));
  // Next node with explicit state but no date: date stays absent.
  assert.deepEqual(byId.get('R-104').nextNode, { id: 'R-104-P1', label: 'Pilot readiness' });
  // No explicit next node: null, even though R-107-P1 has an earlier date than R-107-P2.
  assert.equal(byId.get('R-107').nextNode, null);
  assert.equal(byId.get('R-107').nodes.find(node => node.id === 'R-107-P2').plannedDate, undefined);

  // Partial coverage with zero visible nodes is still a visible requirement
  // with a partial quality, never silently dropped or rendered as empty complete.
  const partial = byId.get('R-103');
  assert.deepEqual(partial.nodes, []);
  assert.deepEqual(partial.evidence, []);
  assert.equal(partial.nextNode, null);
  assert.equal(partial.schedule.coverage, 'partial');
  assert.equal(partial.quality.coverage, 'partial');
  assert.ok(partial.quality.limitations.includes('source-partial'));
  assert.equal(all.coverage, 'partial');
  assert.ok(all.limitations.includes('source-partial'));
});

test('business time zone conversion separates occurrence instants from date-only planned dates', async t => {
  assert.equal(formatBusinessZonedTime('2026-12-15T02:30:00Z', 'Asia/Singapore'), '2026-12-15 10:30:00');
  assert.equal(formatBusinessZonedTime('2026-12-15T06:45:00Z', 'Asia/Singapore'), '2026-12-15 14:45:00');
  // 18:30Z is already the next calendar day in Singapore; planned dates must not move.
  assert.equal(formatBusinessZonedTime('2026-12-15T18:30:00Z', 'Asia/Singapore'), '2026-12-16 02:30:00');
  assert.equal(formatBusinessZonedTime('2026-12-15T18:30:00+08:00', 'Asia/Singapore'), '2026-12-15 18:30:00');
  assert.equal(formatBusinessZonedTime('2026-12-15T18:30:00', 'Asia/Singapore'), '');
  assert.equal(formatBusinessZonedTime('not-a-time', 'Asia/Singapore'), '');
  const { runtime } = runtimeWithFixture(t);
  const result = await runtime.openView('A').query({ capability, requirementId: 'R-101' });
  assert.equal(result.items[0].schedule.changes[0].next, '2026-12-20');
  assert.equal(result.items[0].schedule.original, '2026-12-18');
  assert.equal(result.items[0].nextNode.plannedDate, '2026-12-22');
});

test('coverage partial/unknown with an empty completed scope is never reported as a complete empty list', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  fixture.control('coverage', { value: 'partial' });
  const partialEmpty = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(partialEmpty.status, 'ok');
  assert.deepEqual(partialEmpty.items, []);
  assert.equal(partialEmpty.coverage, 'partial');
  assert.ok(partialEmpty.limitations.includes('source-partial'));
  assert.notEqual(partialEmpty.coverage, 'complete');

  fixture.control('coverage', { value: 'unknown' });
  const unknownEmpty = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(unknownEmpty.coverage, 'unknown');
  assert.deepEqual(unknownEmpty.items, []);
  assert.ok(unknownEmpty.limitations.includes('source-unknown'));
});

test('malformed or missing source dates/instants degrade quality and stay unknown; multiple explicit next nodes do not pick a date', async t => {
  const base = publicFixture();
  const raw = {
    status: 'ok',
    businessTimeZone: 'Asia/Singapore',
    coverage: 'complete',
    records: [
      {
        id: 'R-101', title: 'Synthetic malformed', lifecycle: 'active',
        schedule: {
          original: '2026-12-18', current: '2026-12-20', coverage: 'complete',
          changes: [{ prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15 10:30' }]
        },
        nodes: [
          { id: 'N1', kind: 'phase', label: 'Alpha', state: 'next', plannedDate: '2026-12-20' },
          { id: 'N2', kind: 'phase', label: 'Beta', state: 'next', plannedDate: '2026-12-19' },
          { id: 'N3', kind: 'phase', label: 'Gamma', state: 'current', plannedDate: '2026-13-40' }
        ],
        evidence: [{ id: 'E1', nodeId: 'N1', label: 'Evidence', observedAt: 'yesterday', source: 'synthetic' }]
      }
    ]
  };
  const runtime = createBackendRuntime({
    ...base,
    businessTimeZone: 'Asia/Singapore',
    timeline: { read: () => raw }
  });
  t.after(() => runtime.close());
  assert.equal(runtime.start(), 'started');
  const result = await runtime.openView('A').query({ capability });
  assert.equal(result.status, 'ok');
  const item = result.items[0];
  // Malformed occurrence instant is omitted and degrades quality, never guessed from planned dates.
  assert.deepEqual(item.schedule.changes, [{ prior: '2026-12-18', next: '2026-12-20' }]);
  assert.equal('occurredAt' in item.schedule.changes[0], false);
  // Two explicit next nodes: ambiguous -> null (no earliest-date selection).
  assert.equal(item.nextNode, null);
  // Invalid plannedDate and observedAt omitted; invalid-source-record recorded.
  assert.equal('plannedDate' in item.nodes.find(node => node.id === 'N3'), false);
  assert.equal('observedAt' in item.evidence[0], false);
  assert.equal(item.quality.coverage, 'partial');
  assert.ok(item.quality.limitations.includes('invalid-source-record'));
  assert.equal(result.coverage, 'partial');
});

test('revocation fences old and new handles; re-grant only allows a fresh handle and timeline is authorized before projection', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  const oldA = runtime.openView('A');
  const before = await oldA.query({ capability });
  assert.equal(before.status, 'ok');
  assert.equal(before.items.length, 7);
  fixture.control('revoke', { subject: 'A' });
  assert.deepEqual(await oldA.query({ capability }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability, requirementId: 'R-101' }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability: 'requirements.read' }), {
    status: 'ok', requirements: [], coverage: 'complete'
  });
  fixture.control('grant', { subject: 'A' });
  // The old handle was fenced by the revoked contextRevision and stays unavailable.
  assert.deepEqual(await oldA.query({ capability, requirementId: 'R-101' }), unavailable);
  const fresh = await runtime.openView('A').query({ capability, requirementId: 'R-101' });
  assert.equal(fresh.status, 'ok');
  assert.equal(fresh.items[0].schedule.original, '2026-12-18');
});

test('purpose isolation: timeline rejects pagination fields and invalid lifecycle; absent resolver is unavailable', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  assert.deepEqual(await a.query({ capability, pageSize: 2 }), { status: 'invalid-request' });
  assert.deepEqual(await a.query({ capability, continuation: 'opaque' }), { status: 'invalid-request' });
  assert.deepEqual(await a.query({ capability, lifecycle: 'later' }), { status: 'invalid-request' });
  const plain = createBackendRuntime(publicFixture());
  t.after(() => plain.close());
  assert.equal(plain.start(), 'started');
  assert.deepEqual(await plain.openView('A').query({ capability }), unavailable);
  assert.deepEqual(await plain.openView('A').query({ capability: 'workbench.timeline.write' }), { status: 'unsupported' });
});

test('hidden or unrelated changes do not alter the authorized timeline version; authorized changes do', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const first = await a.query({ capability });
  const second = await a.query({ capability });
  assert.equal(first.version, second.version);
  assert.match(first.version, /^tl1:[0-9a-f]{16}$/);
  const r101Before = first.items.find(item => item.id === 'R-101');
  fixture.control('update', { id: 'R-102', title: 'Hidden world changed' });
  const afterHidden = await a.query({ capability });
  assert.equal(afterHidden.version, first.version);
  assert.deepEqual(afterHidden.items.find(item => item.id === 'R-101'), r101Before);
  fixture.control('update', { id: 'R-101', title: 'Release preparation revised' });
  const afterVisible = await a.query({ capability });
  assert.notEqual(afterVisible.version, first.version);
  assert.equal(afterVisible.items.find(item => item.id === 'R-101').title, 'Release preparation revised');
});

test('managed R-101 store feeds real phases, next node, evidence and #49 reschedule results with occurrence instants', async t => {
  const path = scratch(t);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  const a = runtime.openView('A');
  const initial = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(initial.status, 'ok');
  const before = initial.items[0];
  assert.equal(before.schedule.original, '2026-12-18');
  assert.equal(before.schedule.current, '2026-12-18');
  assert.deepEqual(before.schedule.changes, []);
  assert.deepEqual(before.nodes.map(node => [node.id, node.kind, node.label, node.state, node.plannedDate]), [
    ['R-101-P1', 'phase', 'Design', 'done', '2026-12-10'],
    ['R-101-P2', 'phase', 'Implementation', 'current', '2026-12-18'],
    ['R-101-P3', 'phase', 'Verification', 'next', '2026-12-20'],
    ['R-101-P4', 'milestone', 'Release decision', 'later', '2026-12-22']
  ]);
  assert.deepEqual(before.nextNode, { id: 'R-101-P3', label: 'Verification', plannedDate: '2026-12-20' });
  assert.deepEqual(before.evidence.map(item => [item.id, item.nodeId, item.source, item.version, item.observedAt]), [
    ['R-101-V1', 'R-101-P2', 'synthetic-ci', 1, '2026-12-18T09:00:00+08:00'],
    ['R-101-V2', 'R-101-P3', 'synthetic-ci', 1, '2026-12-18T09:05:00+08:00']
  ]);
  assert.equal(runtime.r101Perception('A').original, '2026-12-18');

  const first = runtime.r101().applyReschedule({
    command: 'timeline-cmd-1', digest: 'timeline-digest-1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z'
  });
  assert.equal(first.status, 'ok');
  const second = runtime.r101().applyReschedule({
    command: 'timeline-cmd-2', digest: 'timeline-digest-2', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z'
  });
  assert.equal(second.status, 'ok');
  const replay = runtime.r101().applyReschedule({
    command: 'timeline-cmd-1', digest: 'timeline-digest-1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z'
  });
  assert.equal(replay.status, 'ok');
  assert.equal(replay.replayed, true);
  // Invalid occurrence instant is rejected without mutating schedule or occurrences.
  const rejected = runtime.r101().applyReschedule({
    command: 'timeline-cmd-bad', digest: 'timeline-digest-bad', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-23', occurredAt: '2026-12-15 10:30'
  });
  assert.equal(rejected.status, 'invalid');

  const after = await runtime.openView('A').query({ capability, requirementId: 'R-101' });
  assert.equal(after.status, 'ok');
  const item = after.items[0];
  assert.equal(item.schedule.original, '2026-12-18');
  assert.equal(item.schedule.current, '2026-12-22');
  assert.equal(item.schedule.rescheduled, true);
  assert.deepEqual(item.schedule.changes, [
    { prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z' },
    { prior: '2026-12-20', next: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z' }
  ]);
  assert.equal(formatBusinessZonedTime(item.schedule.changes[0].occurredAt, after.businessTimeZone), '2026-12-15 10:30:00');
  assert.equal(formatBusinessZonedTime(item.schedule.changes[1].occurredAt, after.businessTimeZone), '2026-12-15 14:45:00');
  // The committed Context nodes stay as recorded; rescheduling the requirement
  // does not rewrite phase facts or evidence observation times.
  assert.deepEqual(item.nextNode, { id: 'R-101-P3', label: 'Verification', plannedDate: '2026-12-20' });
  assert.deepEqual(item.evidence.map(evidence => evidence.id), ['R-101-V1', 'R-101-V2']);
  // Legacy M2 reads and the #61 graph remain unchanged by the additive projection.
  assert.deepEqual(await runtime.r101View('A').query({ capability: 'requirements.read' }), {
    status: 'ok', requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-22' }], coverage: 'complete'
  });
  const graph = await runtime.openView('A').query({ capability: 'requirements.context.read', requirementId: 'R-101' });
  assert.equal(graph.status, 'ok');
  assert.deepEqual(graph.nodes.map(node => node.id), ['R-101', 'R-101-P1', 'R-101-P2', 'R-101-P3', 'R-101-P4']);
  const completed = await runtime.openView('A').query({ capability, lifecycle: 'completed' });
  assert.equal(completed.status, 'ok');
  assert.deepEqual(completed.items, []);
  assert.equal(completed.coverage, 'complete');
  assert.deepEqual(await runtime.openView('B').query({ capability, requirementId: 'R-101' }), unavailable);

  runtime.r101().revoke('A');
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101' }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability, requirementId: 'R-101' }), unavailable);
  assert.equal(await runtime.close(), 'closed');

  // Restart on the same database: revoked remains unreadable and old handle cannot resurrect.
  const reopened = createManagedBackendRuntime({ r101DatabasePath: path });
  t.after(() => reopened.close());
  assert.equal(await reopened.start(), 'started');
  assert.deepEqual(await reopened.openView('A').query({ capability, requirementId: 'R-101' }), unavailable);
  assert.equal(await reopened.close(), 'closed');
});

test('managed R-101 reschedule without an occurrence instant keeps occurredAt unknown instead of guessing', async t => {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: scratch(t) });
  t.after(() => runtime.close());
  assert.equal(await runtime.start(), 'started');
  const applied = runtime.r101().applyReschedule({
    command: 'timeline-cmd-no-time', digest: 'timeline-digest-no-time', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20'
  });
  assert.equal(applied.status, 'ok');
  const result = await runtime.openView('A').query({ capability, requirementId: 'R-101' });
  assert.equal(result.status, 'ok');
  assert.equal(result.items[0].schedule.current, '2026-12-20');
  assert.deepEqual(result.items[0].schedule.changes, [{ prior: '2026-12-18', next: '2026-12-20' }]);
  assert.equal('occurredAt' in result.items[0].schedule.changes[0], false);
});
