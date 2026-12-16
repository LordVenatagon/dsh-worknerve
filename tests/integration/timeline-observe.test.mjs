import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { publicFixture } from '../fixtures/requirements.mjs';
import { timelineFixture } from '../fixtures/timeline.mjs';
import { manualScheduler } from '../fixtures/view-snapshot.mjs';

const capability = 'workbench.timeline.read';
const unavailable = { status: 'unavailable' };

function scratch(t, prefix = 'worknerve-timeline-observe-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return join(root, 'r101.sqlite');
}

function recorder() {
  const events = [];
  const closed = [];
  return {
    events,
    closed,
    observer: {
      onEvent(event) { events.push(event); },
      onClosed(message) { closed.push(message); }
    }
  };
}

async function waitFor(predicate, timeoutMs = 1500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for observed event');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

function snapshots(rec) {
  return rec.events.filter(event => event.type === 'snapshot').map(event => event.snapshot);
}

function lastSnapshot(rec) {
  const list = snapshots(rec);
  return list[list.length - 1];
}

test('real managed R-101 observe(workbench.timeline.read): initial snapshot, real reschedule invalidation/fresh snapshots, hidden unauthorized commit not observable, revoke closes revoked, regrant needs fresh handle', async t => {
  const path = scratch(t);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  t.after(() => runtime.close());
  assert.equal(await runtime.start(), 'started');
  const view = runtime.openView('A');
  const rec = recorder();
  const handle = view.observe({ capability, lifecycle: 'active' }, rec.observer);
  assert.equal(handle.active(), true);
  assert.equal(rec.events.length, 1);
  assert.equal(rec.events[0].type, 'snapshot');
  assert.equal(rec.events[0].sequence, 1);
  assert.equal(rec.events[0].incarnation, handle.incarnation);
  const initial = lastSnapshot(rec);
  assert.equal(initial.status, 'ok');
  assert.equal(initial.mode, 'invalidation');
  assert.equal(initial.basis.query, 'workbench.timeline.read:lifecycle:active');
  assert.equal(initial.basis.incarnation, handle.incarnation);
  assert.match(initial.basis.version, /^vs1:[0-9a-f]{16}$/);
  assert.match(initial.basis.basis, /^sb1:[0-9a-f]{16}:\d+$/);
  assert.equal(initial.result.scope, 'active');
  assert.equal(initial.result.businessTimeZone, 'Asia/Singapore');
  assert.equal(initial.result.items.length, 1);
  assert.equal(initial.result.items[0].id, 'R-101');
  assert.equal(initial.result.items[0].schedule.original, '2026-12-18');
  assert.equal(initial.result.items[0].schedule.current, '2026-12-18');
  assert.deepEqual(initial.result.items[0].nextNode, { id: 'R-101-P3', label: 'Verification', plannedDate: '2026-12-20' });
  // Initial checkpoint is still unknown; healthy timeline has no invalid/source-partial.
  assert.equal(initial.quality.coverage, 'unknown');
  assert.deepEqual(initial.quality.limitations, ['source-unknown']);
  assert.equal(initial.result.coverage, 'unknown');
  assert.deepEqual(initial.result.limitations, ['source-unknown']);
  assert.equal(Object.isFrozen(initial), true);
  assert.equal(Object.isFrozen(initial.result), true);
  assert.equal(Object.isFrozen(initial.result.items[0]), true);
  // Canonical projection/version match the real query path.
  const queryBefore = await view.query({ capability });
  assert.deepEqual(initial.result, queryBefore);
  assert.deepEqual(rec.closed, []);

  // Unauthorized reschedule attempt by B must not commit or wake A's observer.
  const denied = runtime.r101().applyReschedule({
    command: 'observe-denied', digest: 'observe-denied-d', expectedEpoch: 1,
    subject: 'B', requirementId: 'R-101', date: '2026-12-21', occurredAt: '2026-12-15T01:00:00Z'
  });
  assert.equal(denied.status, 'unavailable');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(rec.events.length, 1);
  assert.equal(lastSnapshot(rec).basis.version, initial.basis.version);

  // Real #49 reschedule #1: store watch invalidates and a fresh authorized snapshot follows.
  const first = runtime.r101().applyReschedule({
    command: 'observe-1', digest: 'observe-d1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z'
  });
  assert.equal(first.status, 'ok');
  await waitFor(() => rec.events.length >= 3);
  assert.deepEqual(rec.events.map(event => event.type).slice(0, 3), ['snapshot', 'invalidate', 'snapshot']);
  const afterFirst = lastSnapshot(rec);
  assert.notEqual(afterFirst.basis.version, initial.basis.version);
  assert.equal(afterFirst.result.items[0].schedule.original, '2026-12-18');
  assert.equal(afterFirst.result.items[0].schedule.current, '2026-12-20');
  assert.deepEqual(afterFirst.result.items[0].schedule.changes,
    [{ prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z' }]);
  assert.equal(afterFirst.quality.coverage, 'complete');
  assert.deepEqual(afterFirst.quality.limitations, []);
  assert.equal(afterFirst.result.items[0].quality.coverage, 'complete');
  assert.deepEqual(afterFirst.result.items[0].quality.limitations, []);
  assert.ok(rec.events[1].sequence > rec.events[0].sequence);
  assert.match(rec.events[1].reason, /^changed$/);
  assert.equal(rec.events[1].previous.version, initial.basis.version);
  assert.deepEqual(await view.query({ capability, lifecycle: 'active' }), afterFirst.result);

  // Real #49 reschedule #2: another invalidate + fresh snapshot on the same observer.
  const second = runtime.r101().applyReschedule({
    command: 'observe-2', digest: 'observe-d2', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z'
  });
  assert.equal(second.status, 'ok');
  await waitFor(() => rec.events.length >= 5);
  assert.deepEqual(rec.events.map(event => event.type), ['snapshot', 'invalidate', 'snapshot', 'invalidate', 'snapshot']);
  const afterSecond = lastSnapshot(rec);
  assert.equal(afterSecond.result.items[0].schedule.current, '2026-12-22');
  assert.equal(afterSecond.result.items[0].schedule.changes.length, 2);
  assert.equal(afterSecond.result.items[0].quality.coverage, 'complete');
  assert.deepEqual(afterSecond.result.items[0].quality.limitations, []);
  assert.notEqual(afterSecond.basis.version, afterFirst.basis.version);

  // Detail and completed lifecycle observers use the same real authority/projection.
  const detailRec = recorder();
  const detailHandle = view.observe({ capability, requirementId: 'R-101' }, detailRec.observer);
  assert.equal(detailHandle.active(), true);
  assert.equal(detailRec.events.length, 1);
  assert.equal(lastSnapshot(detailRec).basis.query, 'workbench.timeline.read:R-101');
  assert.equal(lastSnapshot(detailRec).result.scope, 'requirement');
  assert.deepEqual(lastSnapshot(detailRec).result.items, afterSecond.result.items);
  const completedRec = recorder();
  const completedHandle = view.observe({ capability, lifecycle: 'completed' }, completedRec.observer);
  assert.equal(completedHandle.active(), true);
  assert.equal(completedRec.events.length, 1);
  assert.equal(lastSnapshot(completedRec).basis.query, 'workbench.timeline.read:lifecycle:completed');
  assert.equal(lastSnapshot(completedRec).result.scope, 'completed');
  assert.deepEqual(lastSnapshot(completedRec).result.items, []);
  assert.equal(lastSnapshot(completedRec).result.coverage, 'complete');
  detailHandle.cancel();
  completedHandle.cancel();
  assert.equal(detailHandle.active(), false);
  assert.equal(completedHandle.active(), false);

  // Revocation closes the real observer as revoked; old view cannot query or observe
  // again, and no snapshot is delivered after revocation.
  const revokeEventsBefore = rec.events.length;
  assert.equal(runtime.r101().revoke('A').status, 'ok');
  await waitFor(() => rec.closed.length === 1);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
  assert.equal(handle.active(), false);
  assert.equal(rec.events.length, revokeEventsBefore);
  assert.deepEqual(await view.query({ capability }), unavailable);
  assert.deepEqual(await view.query({ capability, lifecycle: 'active' }), unavailable);
  assert.deepEqual(await view.query({ capability, requirementId: 'R-101' }), unavailable);
  const oldRejectedRec = recorder();
  const oldRejected = view.observe({ capability, lifecycle: 'active' }, oldRejectedRec.observer);
  assert.equal(oldRejected.active(), false);
  assert.deepEqual(oldRejectedRec.events, []);
  assert.equal(oldRejectedRec.closed[0].reason, 'revoked');

  // Re-grant: old handle stays fenced; a fresh handle gets a fresh authorized baseline.
  assert.equal(runtime.r101().grant('A').status, 'ok');
  assert.deepEqual(await view.query({ capability }), unavailable);
  assert.equal((await view.query({ capability, lifecycle: 'active' })).status, 'unavailable');
  const freshView = runtime.openView('A');
  const freshRec = recorder();
  const freshHandle = freshView.observe({ capability, lifecycle: 'active' }, freshRec.observer);
  assert.equal(freshHandle.active(), true);
  assert.equal(freshRec.events.length, 1);
  const freshSnap = lastSnapshot(freshRec);
  assert.notEqual(freshSnap.incarnation, handle.incarnation);
  assert.equal(freshSnap.result.items[0].schedule.current, '2026-12-22');
  assert.equal(freshSnap.result.items[0].schedule.changes.length, 2);
  assert.deepEqual(await freshView.query({ capability, lifecycle: 'active' }), freshSnap.result);
  freshHandle.cancel();
  assert.equal(await runtime.close(), 'closed');
});

test('injected timeline observe: hidden/unauthorized changes stay silent; visible change invalidates; revoke closes revoked; paging/forbidden selectors rejected', async t => {
  const fixture = timelineFixture();
  const scheduler = manualScheduler();
  let head = 1;
  const listeners = new Set();
  const changes = {
    head: () => ({ status: 'ok', head: 'fake:' + String(head) }),
    watch(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
  };
  const wake = () => { head += 1; for (const listener of [...listeners]) listener(); };
  const runtime = createBackendRuntime({
    ...fixture.ports,
    changes,
    snapshot: { scheduler, pollIntervalMs: 300, ttlMs: 10_000 }
  });
  t.after(() => runtime.close());
  assert.equal(runtime.start(), 'started');
  const view = runtime.openView('A');
  const rec = recorder();
  const handle = view.observe({ capability, lifecycle: 'active' }, rec.observer);
  assert.equal(handle.active(), true);
  assert.equal(rec.events.length, 1);
  const initial = lastSnapshot(rec);
  assert.equal(initial.mode, 'invalidation');
  assert.equal(initial.result.items.length, 7);
  assert.equal(initial.result.version, (await view.query({ capability })).version);
  assert.equal(scheduler.pendingTimers(), 1);
  assert.equal(listeners.size, 1);

  // Hidden/unauthorized change (R-102 belongs to B): wake/head moves but A's
  // authorized canonical projection/version is unchanged -> no observable event.
  fixture.control('update', { id: 'R-102', title: 'Hidden title changed again' });
  wake();
  scheduler.flushDeferred();
  assert.equal(rec.events.length, 1);
  assert.equal(lastSnapshot(rec).basis.version, initial.basis.version);
  assert.deepEqual(rec.closed, []);
  // Visible change for A: invalidate + fresh snapshot with new version/content.
  fixture.control('update', { id: 'R-101', title: 'Release preparation observed update' });
  wake();
  scheduler.flushDeferred();
  await waitFor(() => rec.events.length >= 3, 500);
  assert.deepEqual(rec.events.map(event => event.type), ['snapshot', 'invalidate', 'snapshot']);
  const afterVisible = lastSnapshot(rec);
  assert.notEqual(afterVisible.basis.version, initial.basis.version);
  assert.equal(afterVisible.result.items.find(item => item.id === 'R-101').title, 'Release preparation observed update');
  assert.deepEqual(afterVisible.result, await view.query({ capability }));

  // Observe accepts only the unpaged full timeline projection.
  for (const request of [
    { capability, pageSize: 2 },
    { capability, maxItems: 5 },
    { capability, continuation: 'opaque' },
    { capability, filter: { titleContains: 'R' } },
    { capability, sort: { field: 'id' } },
    { capability, lifecycle: 'later' }
  ]) {
    const rejected = recorder();
    const rejectedHandle = view.observe(request, rejected.observer);
    assert.equal(rejectedHandle.active(), false, JSON.stringify(request));
    assert.equal(rejectedHandle.incarnation, 0);
    assert.deepEqual(rejected.events, []);
    assert.equal(rejected.closed[0].reason, 'invalid-request');
  }

  // Revoke via injected fixture: real observer closes revoked and token/pager is fenced.
  fixture.control('revoke', { subject: 'A' });
  wake();
  scheduler.flushDeferred();
  await waitFor(() => rec.closed.length === 1, 500);
  assert.equal(rec.closed[0].reason, 'revoked');
  assert.equal(handle.active(), false);
  assert.equal(scheduler.pendingTimers(), 0);
  assert.equal(listeners.size, 0);
  assert.deepEqual(await view.query({ capability }), unavailable);
});
