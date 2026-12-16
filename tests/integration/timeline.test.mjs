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

test('purpose isolation: timeline paged list accepts only lifecycle paging fields; detail/filter/sort/invalid lifecycle rejected; absent resolver unavailable', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  // Since #68(b), lifecycle list paging is the explicit supported timeline
  // contract (purpose-bound tlp1 tokens), replacing the old rejection of
  // pageSize/opaque continuation here. Detail/filter/sort remain rejected.
  const paged = await a.query({ capability, pageSize: 2, maxItems: 5 });
  assert.equal(paged.status, 'ok');
  assert.ok(paged.page && typeof paged.page.continuation === 'string');
  assert.ok(paged.page.continuation.startsWith('tlp1.'));
  assert.deepEqual(await a.query({ capability, continuation: 'opaque' }), { status: 'cursor-invalid' });
  assert.deepEqual(await a.query({ capability, filter: { titleContains: 'review' } }), { status: 'invalid-request' });
  assert.deepEqual(await a.query({ capability, sort: { field: 'id' } }), { status: 'invalid-request' });
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101', pageSize: 2 }), { status: 'invalid-request' });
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
  // F3: the healthy managed R-101 timeline must not degrade because Context
  // includes its structured requirement root or because the initial
  // checkpoint is still unknown. Only the authoritative source-unknown is allowed.
  assert.equal(before.quality.coverage, 'unknown');
  assert.deepEqual(before.quality.limitations, ['source-unknown']);
  assert.equal(initial.coverage, 'unknown');
  assert.deepEqual(initial.limitations, ['source-unknown']);
  assert.ok(!before.quality.limitations.includes('invalid-source-record'));
  assert.ok(!initial.limitations.includes('invalid-source-record'));
  assert.ok(!initial.limitations.includes('source-partial'));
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
  // Reusing the same command/digest/date with a different or missing
  // occurrence instant is a conflict; it cannot silently rewrite history.
  assert.deepEqual(runtime.r101().applyReschedule({
    command: 'timeline-cmd-1', digest: 'timeline-digest-1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20', occurredAt: '2026-12-15T02:31:00Z'
  }), { status: 'conflict' });
  assert.deepEqual(runtime.r101().applyReschedule({
    command: 'timeline-cmd-1', digest: 'timeline-digest-1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20'
  }), { status: 'conflict' });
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
  // After committed reschedules the schedule coverage is complete and the
  // healthy item/aggregate carry no invalid-source-record or source-partial.
  assert.equal(item.quality.coverage, 'complete');
  assert.deepEqual(item.quality.limitations, []);
  assert.equal(after.coverage, 'complete');
  assert.deepEqual(after.limitations, []);
  assert.ok(!after.limitations.includes('invalid-source-record'));
  assert.ok(!after.limitations.includes('source-partial'));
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

test('managed default R-101 same handle: active→completed→requirement→refresh→reschedule stays authorized and healthy; real revocation still fences', async t => {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: scratch(t) });
  t.after(() => runtime.close());
  assert.equal(await runtime.start(), 'started');
  // Default managed assembly: no fixture/access ports at all. The store grant
  // is the only authority for both authorization and delivery fencing.
  const a = runtime.openView('A');
  assert.ok(a);

  const active1 = await a.query({ capability });
  assert.equal(active1.status, 'ok');
  assert.equal(active1.scope, 'active');
  assert.deepEqual(active1.items.map(item => item.id), ['R-101']);
  assert.equal(active1.coverage, 'unknown');
  assert.deepEqual(active1.limitations, ['source-unknown']);
  assert.equal(active1.items[0].quality.coverage, 'unknown');
  assert.deepEqual(active1.items[0].quality.limitations, ['source-unknown']);

  // F2: authorized completed scope is an explicit empty complete slice; it
  // must not be reachable by unauthorized/revoked subjects below.
  const completed1 = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(completed1.status, 'ok');
  assert.equal(completed1.scope, 'completed');
  assert.deepEqual(completed1.items, []);
  assert.equal(completed1.coverage, 'complete');
  assert.deepEqual(completed1.limitations, []);

  const targeted1 = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(targeted1.status, 'ok');
  assert.equal(targeted1.scope, 'requirement');
  assert.deepEqual(targeted1.items.map(item => item.id), ['R-101']);
  assert.equal(targeted1.items[0].schedule.original, '2026-12-18');
  assert.equal(targeted1.items[0].schedule.current, '2026-12-18');

  // F1: repeating/refreshing the same handle never falsely fences it.
  const active2 = await a.query({ capability });
  assert.equal(active2.status, 'ok');
  assert.equal(active2.version, active1.version);
  const completed2 = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(completed2.status, 'ok');
  assert.equal(completed2.version, completed1.version);
  const targeted2 = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(targeted2.status, 'ok');
  assert.equal(targeted2.version, targeted1.version);
  const targeted3 = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(targeted3.status, 'ok');
  assert.equal(targeted3.version, targeted1.version);

  // A real #49 reschedule becomes visible on the same handle after refresh.
  const first = runtime.r101().applyReschedule({
    command: 'same-handle-1', digest: 'same-handle-digest-1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z'
  });
  assert.equal(first.status, 'ok');
  const afterFirst = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(afterFirst.status, 'ok');
  assert.equal(afterFirst.items[0].schedule.current, '2026-12-20');
  assert.deepEqual(afterFirst.items[0].schedule.changes, [
    { prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z' }
  ]);
  assert.equal(afterFirst.items[0].quality.coverage, 'complete');
  assert.deepEqual(afterFirst.items[0].quality.limitations, []);
  assert.equal(afterFirst.coverage, 'complete');
  assert.deepEqual(afterFirst.limitations, []);
  const activeAfterFirst = await a.query({ capability });
  assert.equal(activeAfterFirst.status, 'ok');
  assert.equal(activeAfterFirst.items[0].schedule.current, '2026-12-20');
  assert.notEqual(activeAfterFirst.version, active1.version);

  const second = runtime.r101().applyReschedule({
    command: 'same-handle-2', digest: 'same-handle-digest-2', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z'
  });
  assert.equal(second.status, 'ok');
  const afterSecond = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(afterSecond.status, 'ok');
  assert.equal(afterSecond.items[0].schedule.original, '2026-12-18');
  assert.equal(afterSecond.items[0].schedule.current, '2026-12-22');
  assert.deepEqual(afterSecond.items[0].schedule.changes, [
    { prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z' },
    { prior: '2026-12-20', next: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z' }
  ]);
  assert.equal(afterSecond.items[0].quality.coverage, 'complete');
  assert.deepEqual(afterSecond.items[0].quality.limitations, []);
  const completedAfterReschedule = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(completedAfterReschedule.status, 'ok');
  assert.deepEqual(completedAfterReschedule.items, []);
  const activeAfterSecond = await a.query({ capability });
  assert.equal(activeAfterSecond.status, 'ok');
  assert.equal(activeAfterSecond.items[0].schedule.current, '2026-12-22');

  // F2: unauthorized subjects and unknown subjects fail closed for EVERY
  // timeline scope, including the completed/empty branch.
  const b = runtime.openView('B');
  const mallory = runtime.openView('Mallory');
  assert.deepEqual(await b.query({ capability }), unavailable);
  assert.deepEqual(await b.query({ capability, lifecycle: 'completed' }), unavailable);
  assert.deepEqual(await b.query({ capability, requirementId: 'R-101' }), unavailable);
  assert.deepEqual(await mallory.query({ capability }), unavailable);
  assert.deepEqual(await mallory.query({ capability, lifecycle: 'completed' }), unavailable);
  assert.deepEqual(await mallory.query({ capability, requirementId: 'R-101' }), unavailable);
  // Still authorized A can query all scopes on its handle before revocation.
  assert.equal((await a.query({ capability })).status, 'ok');
  assert.equal((await a.query({ capability, lifecycle: 'completed' })).status, 'ok');

  // True revocation fences the previously healthy handle (delivered scope
  // lost) permanently, and fresh handles also fail closed on completed.
  runtime.r101().revoke('A');
  assert.deepEqual(await a.query({ capability }), unavailable);
  assert.deepEqual(await a.query({ capability, lifecycle: 'completed' }), unavailable);
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101' }), unavailable);
  const fresh = runtime.openView('A');
  assert.deepEqual(await fresh.query({ capability }), unavailable);
  assert.deepEqual(await fresh.query({ capability, lifecycle: 'completed' }), unavailable);
  assert.deepEqual(await fresh.query({ capability, requirementId: 'R-101' }), unavailable);
  assert.equal(runtime.r101Perception('A').status, 'unavailable');
  assert.equal(await runtime.close(), 'closed');
});

test('lifecycle projection ignores the structured requirement root but still degrades on unknown node kinds', async t => {
  const base = publicFixture();
  const makeRuntime = (nodes) => createBackendRuntime({
    ...base,
    timeline: {
      read: () => ({
        status: 'ok',
        businessTimeZone: 'Asia/Singapore',
        coverage: 'complete',
        records: [{
          id: 'R-101', title: 'Release preparation', lifecycle: 'active',
          schedule: { original: '2026-12-18', current: '2026-12-18', coverage: 'complete', changes: [] },
          nodes, evidence: [], coverage: 'complete'
        }]
      })
    }
  });
  const healthy = makeRuntime([
    { id: 'R-101', kind: 'requirement', label: 'Release preparation' },
    { id: 'R-101-P1', kind: 'phase', label: 'Implementation', state: 'next', plannedDate: '2026-12-18' }
  ]);
  t.after(() => healthy.close());
  assert.equal(healthy.start(), 'started');
  const ok = await healthy.openView('A').query({ capability, requirementId: 'R-101' });
  assert.equal(ok.status, 'ok');
  assert.deepEqual(ok.items[0].nodes.map(node => node.id), ['R-101-P1']);
  assert.deepEqual(ok.items[0].nextNode, { id: 'R-101-P1', label: 'Implementation', plannedDate: '2026-12-18' });
  assert.equal(ok.items[0].quality.coverage, 'complete');
  assert.deepEqual(ok.items[0].quality.limitations, []);
  assert.equal(ok.coverage, 'complete');
  assert.deepEqual(ok.limitations, []);

  const malformed = makeRuntime([
    { id: 'R-101', kind: 'requirement', label: 'Release preparation' },
    { id: 'R-101-P1', kind: 'phase', label: 'Implementation', state: 'next', plannedDate: '2026-12-18' },
    { id: 'R-101-X1', kind: 'task', label: 'Unknown kind', state: 'later' }
  ]);
  t.after(() => malformed.close());
  assert.equal(malformed.start(), 'started');
  const degraded = await malformed.openView('A').query({ capability, requirementId: 'R-101' });
  assert.equal(degraded.status, 'ok');
  assert.deepEqual(degraded.items[0].nodes.map(node => node.id), ['R-101-P1']);
  assert.equal(degraded.items[0].quality.coverage, 'partial');
  assert.deepEqual(degraded.items[0].quality.limitations, ['invalid-source-record']);
  assert.equal(degraded.coverage, 'partial');
  assert.ok(degraded.limitations.includes('invalid-source-record'));
});
