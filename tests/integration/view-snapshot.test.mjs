import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { renderRequirements } from '@worknerve/dsh-plugin/client';
import { contextGraphFixture } from '../fixtures/context-graph.mjs';
import { publicFixture } from '../fixtures/requirements.mjs';
import {
  contextSnapshotFixture,
  manualScheduler,
  viewSnapshotFixture
} from '../fixtures/view-snapshot.mjs';

const read = { capability: 'requirements.read' };
const unavailable = { status: 'unavailable' };
const versionPattern = /^vs1:[0-9a-f]{16}$/;
const contextVersionPattern = /^v1:[0-9a-f]{16}$/;
const basisPattern = /^sb1:[0-9a-f]{16}:\d+$/;
const readA = {
  status: 'ok',
  coverage: 'complete',
  requirements: [
    { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' },
    { id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24' }
  ]
};

function recorder(options = {}) {
  const events = [];
  const closed = [];
  return {
    events,
    closed,
    observer: {
      onEvent(event) {
        events.push(event);
        if (options.throwOnEvent?.(event)) throw new Error('synthetic observer failure');
      },
      onClosed(close) {
        closed.push(close);
      }
    }
  };
}

function snapshots(record) {
  return record.events.filter(event => event.type === 'snapshot').map(event => event.snapshot);
}

function lastSnapshot(record) {
  const list = snapshots(record);
  return list[list.length - 1];
}

function openSynthetic(fixture, scheduler, policy = {}) {
  const ports = fixture.ports({ scheduler, pollIntervalMs: 250, ttlMs: 10_000, ...policy }, scheduler.clock);
  const runtime = createBackendRuntime(ports);
  assert.equal(runtime.start(), 'started');
  return runtime;
}

function r101Ports(scheduler, policy = {}) {
  const base = publicFixture();
  return {
    ...base,
    access: { ...base.access, contextRevision: () => 1 },
    clock: scheduler.clock,
    snapshot: { scheduler, pollIntervalMs: 1_000, ttlMs: 30_000, ...policy }
  };
}

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-view-snapshot-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return path;
}

const reschedule = (command, date) => ({
  command,
  digest: 'digest-' + command,
  expectedEpoch: 1,
  subject: 'A',
  requirementId: 'R-101',
  date
});

test('legacy queries and close listeners stay unchanged; snapshot-less and invalid requests fail closed', async () => {
  const runtime = createBackendRuntime(publicFixture());
  const before = publicFixture().access.mayRead('A', 'R-101');
  assert.equal(before, true);
  assert.equal(runtime.start(), 'started');
  try {
    const view = runtime.openView('A');
    assert.deepEqual(await view.query(read), {
      status: 'ok',
      coverage: 'complete',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' }]
    });
    let legacyClosed = 0;
    const stopLegacy = view.onClose(() => { legacyClosed += 1; });
    const rec = recorder();
    const handle = view.observe(read, rec.observer);
    assert.equal(handle.active(), false);
    assert.deepEqual(rec.events, []);
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'unsupported' }]);
    assert.equal(runtime.openView('A').observe(read, rec.observer).active(), false);
    assert.equal(rec.closed.at(-1).reason, 'unsupported');
    const invalid = recorder();
    view.observe({ ...read, pageSize: 2 }, invalid.observer);
    assert.equal(invalid.closed.at(-1).reason, 'invalid-request');
    view.observe({ ...read, offset: 1 }, invalid.observer);
    assert.equal(invalid.closed.at(-1).reason, 'invalid-request');
    view.observe({ capability: 'requirements.write' }, invalid.observer);
    assert.equal(invalid.closed.at(-1).reason, 'unsupported');
    view.observe({ capability: 'requirements.context.read' }, invalid.observer);
    assert.equal(invalid.closed.at(-1).reason, 'unavailable');
    view.observe({ capability: 'requirements.context.read', requirementId: 'R-101' }, invalid.observer);
    assert.equal(invalid.closed.at(-1).reason, 'unavailable');
    assert.equal(runtime.close(), 'closed');
    assert.equal(legacyClosed, 1);
    handle.cancel();
    stopLegacy();
  } finally {
    runtime.close();
  }

  const defaultRuntime = createBackendRuntime();
  assert.equal(defaultRuntime.start(), 'started');
  try {
    const rec = recorder();
    const handle = defaultRuntime.openView('A').observe(read, rec.observer);
    assert.equal(handle.active(), false);
    assert.equal(rec.closed[0].reason, 'unavailable');
    assert.deepEqual(await defaultRuntime.openView('A').query(read), unavailable);
  } finally {
    defaultRuntime.close();
  }
});

test('real facade delivers a full authorized initial snapshot with basis, version, quality, coverage and bounded freshness', async () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler, { pollIntervalMs: 400, ttlMs: 5_000 });
  try {
    const view = runtime.openView('A');
    const rec = recorder();
    const handle = view.observe(read, rec.observer);
    assert.equal(handle.active(), true);
    assert.equal(rec.events.length, 1);
    const event = rec.events[0];
    assert.equal(event.type, 'snapshot');
    assert.equal(event.sequence, 1);
    assert.equal(event.incarnation, handle.incarnation);
    const snapshot = event.snapshot;
    assert.equal(snapshot.status, 'ok');
    assert.equal(snapshot.basis.query, 'requirements.read:*');
    assert.match(snapshot.basis.version, versionPattern);
    assert.match(snapshot.basis.basis, basisPattern);
    assert.ok(snapshot.basis.basis.endsWith(':' + handle.incarnation));
    assert.equal(snapshot.basis.incarnation, handle.incarnation);
    assert.equal(snapshot.mode, 'invalidation');
    assert.deepEqual(snapshot.freshness, { pollIntervalMs: 400, maxStalenessMs: 400 });
    assert.deepEqual(snapshot.quality, { coverage: 'complete', limitations: [] });
    assert.deepEqual(snapshot.result, readA);
    assert.equal(JSON.stringify(snapshot.result).includes('R-102'), false);
    assert.equal(JSON.stringify(snapshot.result).includes('hidden-note'), false);
    assert.equal(Object.isFrozen(event), true);
    assert.equal(Object.isFrozen(snapshot), true);
    assert.equal(Object.isFrozen(snapshot.result), true);
    assert.equal(Object.isFrozen(snapshot.result.requirements[0]), true);
    assert.throws(() => { snapshot.result.requirements.push({ id: 'X' }); }, TypeError);
    assert.equal(fixture.stats.watchRegistrations, 1);
    assert.equal(fixture.listeners(), 1);
    assert.equal(scheduler.pendingTimers(), 1);
    assert.deepEqual(rec.closed, []);
    assert.equal(await view.query(read).then(result => result.status), 'ok');
    assert.equal(runtime.close(), 'closed');
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'generation-closed' }]);
    assert.equal(handle.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.equal(scheduler.pendingDeferred(), 0);
    assert.equal(fixture.listeners(), 0);
  } finally {
    runtime.close();
  }
});

test('without a wake transport the snapshot explicitly declares bounded polling and hides hidden commits', () => {
  const fixture = viewSnapshotFixture({ watch: false });
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler, { pollIntervalMs: 250, ttlMs: 10_000 });
  try {
    const rec = recorder();
    const handle = runtime.openView('A').observe(read, rec.observer);
    const initial = lastSnapshot(rec);
    assert.equal(initial.mode, 'polling');
    assert.deepEqual(initial.freshness, { pollIntervalMs: 250, maxStalenessMs: 250 });
    assert.equal(fixture.stats.watchRegistrations, 0);
    assert.equal(scheduler.pendingTimers(), 1);
    assert.equal(fixture.head(), 1);

    // Hidden for A: another subject's record changes and head advances.
    fixture.setPlannedDate('R-102', '2026-12-28');
    assert.equal(scheduler.advance(250), 1);
    assert.equal(rec.events.length, 1);
    assert.equal(lastSnapshot(rec).basis.version, initial.basis.version);
    assert.equal(lastSnapshot(rec).basis.basis, initial.basis.basis);
    assert.equal(scheduler.pendingTimers(), 1);

    // Authorized visible change: no push exists, so nothing is observable until the poll.
    fixture.setPlannedDate('R-101', '2026-12-25');
    assert.equal(rec.events.length, 1, 'polling must not pretend to push immediately');
    assert.equal(scheduler.advance(249), 0);
    assert.equal(rec.events.length, 1);
    assert.equal(scheduler.advance(1), 1);
    assert.equal(rec.events.length, 3);
    assert.equal(rec.events[1].type, 'invalidate');
    assert.equal(rec.events[2].type, 'snapshot');
    const refreshed = lastSnapshot(rec);
    assert.equal(refreshed.mode, 'polling');
    assert.notEqual(refreshed.basis.version, initial.basis.version);
    assert.deepEqual(refreshed.result.requirements, [
      { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-25' },
      { id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24' }
    ]);
    assert.equal(scheduler.pendingTimers(), 1);

    // Non-projected field of an authorized row is also unobservable.
    fixture.touchInternalNote('R-101', 'changed-note');
    assert.equal(scheduler.advance(250), 1);
    assert.equal(rec.events.length, 3);
    assert.equal(lastSnapshot(rec).basis.version, refreshed.basis.version);

    handle.cancel();
    assert.equal(handle.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    fixture.setPlannedDate('R-101', '2026-12-26');
    assert.equal(scheduler.advance(1_000), 0);
    assert.equal(rec.events.length, 3);
  } finally {
    runtime.close();
  }
});

test('wake invalidation emits one coalesced invalidation plus consistent fresh snapshot; hidden changes stay silent', () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler);
  try {
    const rec = recorder();
    const handle = runtime.openView('A').observe(read, rec.observer);
    const initial = lastSnapshot(rec);
    assert.equal(rec.events.length, 1);
    assert.equal(scheduler.pendingTimers(), 1);

    // Hidden change wakes the transport hint but produces no observable event,
    // version, count or cadence change.
    fixture.setPlannedDate('R-102', '2026-12-29');
    assert.ok(scheduler.pendingDeferred() >= 1);
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 1);
    assert.equal(lastSnapshot(rec).basis.version, initial.basis.version);
    assert.equal(lastSnapshot(rec).basis.basis, initial.basis.basis);
    assert.equal(scheduler.pendingTimers(), 1);
    assert.equal(scheduler.pendingDeferred(), 0);

    fixture.touchInternalNote('R-101', 'changed-note');
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 1);
    assert.equal(lastSnapshot(rec).basis.version, initial.basis.version);

    fixture.grant('C', 'R-101');
    assert.equal(scheduler.pendingDeferred(), 1);
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 1);
    assert.equal(lastSnapshot(rec).basis.version, initial.basis.version);

    // Authorized visible change: invalidation + fresh snapshot with new basis/version.
    fixture.setPlannedDate('R-101', '2026-12-20');
    assert.equal(rec.events.length, 1);
    assert.equal(scheduler.pendingDeferred(), 1);
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 3);
    const invalidation = rec.events[1];
    assert.equal(invalidation.type, 'invalidate');
    assert.equal(invalidation.sequence, 2);
    assert.equal(invalidation.incarnation, handle.incarnation);
    assert.equal(invalidation.reason, 'changed');
    assert.deepEqual(invalidation.previous, {
      basis: initial.basis.basis,
      version: initial.basis.version
    });
    const changed = rec.events[2];
    assert.equal(changed.type, 'snapshot');
    assert.equal(changed.sequence, 3);
    assert.equal(changed.incarnation, handle.incarnation);
    assert.notEqual(changed.snapshot.basis.version, initial.basis.version);
    assert.notEqual(changed.snapshot.basis.basis, initial.basis.basis);
    assert.equal(changed.snapshot.basis.query, 'requirements.read:*');
    assert.deepEqual(changed.snapshot.quality, { coverage: 'complete', limitations: [] });
    assert.deepEqual(changed.snapshot.result.requirements, [
      { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' },
      { id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24' }
    ]);
    assert.equal(scheduler.pendingTimers(), 1);

    // A burst of visible commits coalesces into one invalidation + one final snapshot.
    fixture.setPlannedDate('R-101', '2026-12-21');
    fixture.setPlannedDate('R-101', '2026-12-22');
    fixture.setTitle('R-103', 'Pilot rollout updated');
    assert.equal(scheduler.pendingDeferred(), 1);
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 5);
    assert.equal(rec.events[3].type, 'invalidate');
    assert.equal(rec.events[3].sequence, 4);
    assert.equal(rec.events[4].type, 'snapshot');
    assert.equal(rec.events[4].sequence, 5);
    assert.deepEqual(rec.events[4].snapshot.result.requirements, [
      { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-22' },
      { id: 'R-103', title: 'Pilot rollout updated', plannedDate: '2026-12-24' }
    ]);
    handle.cancel();
  } finally {
    runtime.close();
  }
});

test('hidden commits yield exactly the same observable client sequence as a control world', () => {
  const control = viewSnapshotFixture();
  const hidden = viewSnapshotFixture();
  const controlScheduler = manualScheduler();
  const hiddenScheduler = manualScheduler();
  const controlRuntime = openSynthetic(control, controlScheduler, { pollIntervalMs: 300, ttlMs: 20_000 });
  const hiddenRuntime = openSynthetic(hidden, hiddenScheduler, { pollIntervalMs: 300, ttlMs: 20_000 });
  try {
    const a = recorder();
    const b = recorder();
    controlRuntime.openView('A').observe(read, a.observer);
    hiddenRuntime.openView('A').observe(read, b.observer);

    // Identical visible timeline; the hidden world interleaves hidden commits.
    control.setPlannedDate('R-101', '2026-12-20');
    hidden.setPlannedDate('R-101', '2026-12-20');
    controlScheduler.flushDeferred();
    hiddenScheduler.flushDeferred();

    hidden.setPlannedDate('R-102', '2026-12-30');
    hidden.touchInternalNote('R-101', 'hidden-note-mutated');
    hidden.touchInternalNote('R-103', 'another-hidden-note');
    hidden.grant('C', 'R-101');
    hidden.revoke('C', 'R-101');
    hiddenScheduler.flushDeferred();

    control.touchInternalNote('R-101', 'control-hidden-note');
    controlScheduler.flushDeferred();

    hidden.setCoverage('unknown');
    control.setCoverage('unknown');
    hiddenScheduler.flushDeferred();
    controlScheduler.flushDeferred();

    control.setTitle('R-103', 'Rollout revised');
    hidden.setTitle('R-103', 'Rollout revised');
    hidden.setPlannedDate('R-102', '2026-12-31');
    hiddenScheduler.flushDeferred();
    controlScheduler.flushDeferred();

    // Same number of bounded poll ticks on both worlds (hidden commits add none).
    for (let index = 0; index < 4; index += 1) {
      assert.equal(controlScheduler.advance(300), 1);
      assert.equal(hiddenScheduler.advance(300), 1);
    }
    assert.equal(controlScheduler.pendingTimers(), hiddenScheduler.pendingTimers());

    const normalize = record => record.events.map(event => event.type === 'snapshot'
      ? {
          type: event.type,
          sequence: event.sequence,
          snapshot: {
            basis: {
              query: event.snapshot.basis.query,
              version: event.snapshot.basis.version
            },
            quality: event.snapshot.quality,
            mode: event.snapshot.mode,
            freshness: event.snapshot.freshness,
            result: event.snapshot.result
          }
        }
      : {
          type: event.type,
          sequence: event.sequence,
          reason: event.reason,
          previous: {
            basis: event.previous.basis.replace(/:\d+$/, ''),
            version: event.previous.version
          }
        });
    assert.deepEqual(normalize(b), normalize(a));
    assert.ok(snapshots(a).length >= 4);
    assert.deepEqual(snapshots(b).at(-1).result.requirements, [
      { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' },
      { id: 'R-103', title: 'Rollout revised', plannedDate: '2026-12-24' }
    ]);
    assert.deepEqual(b.closed, []);
    assert.deepEqual(a.closed, []);
  } finally {
    controlRuntime.close();
    hiddenRuntime.close();
  }
});

const initialRaceWindows = [
  ['watch registration window', fixture => fixture.barrier('watch', () => fixture.setPlannedDate('R-101', '2026-12-30'), { once: true })],
  ['consistent cut read window', fixture => fixture.barrier('cut', () => fixture.setPlannedDate('R-101', '2026-12-30'), { once: true })],
  ['head recheck window', fixture => fixture.barrier('head', () => fixture.setPlannedDate('R-101', '2026-12-30'), { once: true })],
  ['authorization revision recheck window', fixture => {
    let calls = 0;
    fixture.barrier('revision', () => {
      calls += 1;
      if (calls === 2) fixture.setPlannedDate('R-101', '2026-12-30');
    });
  }],
  ['authorization mayRead recheck window', fixture => {
    let calls = 0;
    fixture.barrier('mayRead', () => {
      calls += 1;
      if (calls === 3) fixture.setPlannedDate('R-101', '2026-12-30');
    });
  }]
];

for (const [name, arm] of initialRaceWindows) {
  for (const dropped of [false, true]) {
    test(`initial snapshot includes a commit inserted in the ${name}${dropped ? ' even when wake is dropped' : ''}`, () => {
      const fixture = viewSnapshotFixture();
      fixture.setDropWake(dropped);
      const scheduler = manualScheduler();
      arm(fixture);
      const runtime = openSynthetic(fixture, scheduler);
      try {
        const rec = recorder();
        const handle = runtime.openView('A').observe(read, rec.observer);
        assert.equal(rec.events.length, 1, name);
        assert.deepEqual(rec.closed, [], name);
        const snapshot = lastSnapshot(rec);
        assert.equal(snapshot.result.requirements[0].plannedDate, '2026-12-30', name);
        assert.equal(snapshot.result.requirements[1].plannedDate, '2026-12-24', name);
        assert.equal(handle.active(), true, name);
        assert.equal(scheduler.pendingTimers(), 1, name);
        assert.ok(fixture.stats.cutCalls >= 1);
      } finally {
        runtime.close();
      }
    });
  }
}

const refetchRaceWindows = [
  ['consistent cut read', (fixture) => fixture.barrier('cut', () => fixture.setPlannedDate('R-101', '2026-12-31'), { once: true })],
  ['head recheck', (fixture) => fixture.barrier('head', () => fixture.setPlannedDate('R-101', '2026-12-31'), { once: true })],
  ['authorization revision recheck', (fixture) => {
    let calls = 0;
    fixture.barrier('revision', () => {
      calls += 1;
      // Armed after the initial snapshot: #1 is the refetch entry fence and #2
      // is the authA recheck after the new cut has already been read.
      if (calls === 2) fixture.setPlannedDate('R-101', '2026-12-31');
    });
  }],
  ['authorization mayRead recheck', (fixture) => {
    let calls = 0;
    fixture.barrier('mayRead', () => {
      calls += 1;
      // Armed after the initial snapshot: #1/#2 are the cut projection; #3..#6
      // are the validation stillAuthorized checks of delivered and new rows.
      if (calls === 3) fixture.setPlannedDate('R-101', '2026-12-31');
    });
  }]
];

for (const [name, arm] of refetchRaceWindows) {
  test(`subsequent refetch includes a commit inserted during its ${name} window`, () => {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const runtime = openSynthetic(fixture, scheduler);
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-18');
      arm(fixture);
      fixture.setPlannedDate('R-101', '2026-12-29');
      scheduler.flushDeferred();
      assert.deepEqual(rec.closed, []);
      const snaps = snapshots(rec);
      assert.equal(snaps.length, 2, name);
      assert.equal(snaps[1].result.requirements[0].plannedDate, '2026-12-31', name);
      assert.equal(rec.events[1].type, 'invalidate', name);
      assert.equal(handle.active(), true, name);
    } finally {
      runtime.close();
    }
  });
}

test('lost wake is reconciled by explicit refresh or bounded polling', () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler, { pollIntervalMs: 200, ttlMs: 10_000 });
  try {
    const rec = recorder();
    const handle = runtime.openView('A').observe(read, rec.observer);
    assert.equal(rec.events.length, 1);
    fixture.setDropWake(true);
    fixture.setPlannedDate('R-101', '2026-12-27');
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 1);
    handle.refresh();
    assert.equal(rec.events.length, 3);
    assert.equal(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-27');
    assert.equal(scheduler.pendingTimers(), 1);

    // Drop only the next wake; the bounded poll catches the commit.
    fixture.setDropWake(false);
    fixture.dropNextWakes(1);
    fixture.setPlannedDate('R-101', '2026-12-28');
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 3);
    assert.equal(scheduler.advance(199), 0);
    assert.equal(rec.events.length, 3);
    assert.equal(scheduler.advance(1), 1);
    assert.equal(rec.events.length, 5);
    assert.equal(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-28');
    assert.equal(rec.events[3].type, 'invalidate');
    assert.equal(rec.events[4].type, 'snapshot');
    handle.cancel();
  } finally {
    runtime.close();
  }
});

test('disconnect and same-channel reconnect drop late old callbacks and never overwrite the new baseline', async () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const peerA = {};
  const runtime = createBackendRuntime({
    ...fixture.ports({ scheduler, pollIntervalMs: 250, ttlMs: 10_000 }, scheduler.clock),
    authorizePeer(candidate) {
      return candidate === peerA
        ? { channel: 'screen-A', subject: 'A', destination: 'screen', scope: 'demo' }
        : undefined;
    }
  });
  assert.equal(runtime.start(), 'started');
  try {
    const oldConnection = runtime.connectView(peerA);
    assert.ok(oldConnection);
    const oldRec = recorder();
    const oldHandle = oldConnection.observe(read, oldRec.observer);
    const first = lastSnapshot(oldRec);
    assert.equal(first.result.requirements[0].plannedDate, '2026-12-18');
    assert.equal(scheduler.pendingTimers(), 1);

    // Commit wakes the old subscription and queues its deferred refetch.
    fixture.setPlannedDate('R-101', '2026-12-20');
    assert.ok(scheduler.pendingDeferred() >= 1);
    oldConnection.disconnect();
    oldConnection.disconnect();
    assert.equal(oldHandle.active(), false);
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'disconnected' }]);
    assert.equal(scheduler.pendingDeferred(), 0);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.equal(fixture.listeners(), 0);
    assert.deepEqual(await oldConnection.query(read), unavailable);

    // New connection reaches a fresh authorized baseline at the new durable state.
    const freshConnection = runtime.connectView(peerA);
    assert.ok(freshConnection);
    const freshRec = recorder();
    const freshHandle = freshConnection.observe(read, freshRec.observer);
    const freshBaseline = lastSnapshot(freshRec);
    assert.notEqual(freshHandle.incarnation, oldHandle.incarnation);
    assert.equal(freshBaseline.basis.incarnation, freshHandle.incarnation);
    assert.equal(freshBaseline.result.requirements[0].plannedDate, '2026-12-20');

    // Any late task from the old generation is a no-op; old callbacks never fire.
    scheduler.flushDeferred();
    oldHandle.refresh();
    oldHandle.cancel();
    assert.equal(oldRec.events.length, 1);
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'disconnected' }]);
    assert.equal(freshRec.events.length, 1);
    assert.deepEqual(lastSnapshot(freshRec), freshBaseline);
    assert.equal(freshRec.events[0].incarnation, freshHandle.incarnation);
    assert.equal(freshHandle.active(), true);

    // Replacing the same channel disconnects the old connection first.
    const replacedRec = recorder();
    const replacedHandle = freshConnection.observe(read, replacedRec.observer);
    assert.equal(snapshots(replacedRec).length, 1);
    fixture.setPlannedDate('R-101', '2026-12-23');
    assert.ok(scheduler.pendingDeferred() >= 1);
    const connectionTwo = runtime.connectView(peerA);
    assert.ok(connectionTwo);
    assert.equal(freshHandle.active(), false);
    assert.equal(replacedHandle.active(), false);
    assert.equal(freshRec.closed.at(-1).reason, 'disconnected');
    assert.equal(replacedRec.closed.at(-1).reason, 'disconnected');
    const newRec = recorder();
    const newHandle = connectionTwo.observe(read, newRec.observer);
    assert.equal(lastSnapshot(newRec).result.requirements[0].plannedDate, '2026-12-23');
    scheduler.flushDeferred();
    assert.equal(freshRec.events.length, 1);
    assert.equal(replacedRec.events.length, 1);
    assert.equal(newRec.events.length, 1);
    assert.equal(lastSnapshot(newRec).result.requirements[0].plannedDate, '2026-12-23');
    assert.equal(newHandle.active(), true);
  } finally {
    runtime.close();
  }
});

test('revocation immediately closes display and re-authorization never revives the old handle or observer', async () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler);
  try {
    const oldView = runtime.openView('A');
    const oldRec = recorder();
    const oldHandle = oldView.observe(read, oldRec.observer);
    assert.equal(snapshots(oldRec).length, 1);
    fixture.revoke('A', 'R-103');
    assert.equal(fixture.revision('A'), 2);
    scheduler.flushDeferred();
    assert.equal(oldRec.events.length, 1, 'no new snapshot may be delivered after revocation');
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'revoked' }]);
    assert.equal(oldHandle.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.equal(scheduler.pendingDeferred(), 0);
    assert.equal(fixture.listeners(), 0);
    assert.deepEqual(await oldView.query(read), unavailable, 'the fenced old handle query also fails closed');

    // Re-authorization must not revive the old handle, observer, or callbacks.
    fixture.grant('A', 'R-103');
    assert.equal(fixture.revision('A'), 3);
    const staleCuts = fixture.stats.cutCalls;
    const lateRec = recorder();
    const lateHandle = oldView.observe(read, lateRec.observer);
    assert.equal(lateHandle.active(), false);
    assert.deepEqual(lateRec.events, []);
    assert.deepEqual(lateRec.closed, [{ type: 'closed', incarnation: lateHandle.incarnation, reason: 'revoked' }]);
    assert.equal(fixture.stats.cutCalls, staleCuts, 'fenced handle never reads the source again');
    oldHandle.refresh();
    oldHandle.cancel();
    scheduler.flushDeferred();
    assert.equal(oldRec.events.length, 1);
    assert.equal(oldRec.closed.length, 1);
    assert.deepEqual(await oldView.query(read), unavailable);

    // Only a brand new handle/incarnation can read the re-authorized view.
    const freshView = runtime.openView('A');
    const freshRec = recorder();
    const freshHandle = freshView.observe(read, freshRec.observer);
    assert.ok(freshHandle.incarnation > oldHandle.incarnation);
    assert.equal(freshHandle.active(), true);
    assert.deepEqual(lastSnapshot(freshRec).result, readA);
    assert.equal(snapshots(freshRec).length, 1);
    const queried = await freshView.query(read);
    assert.equal(queried.status, 'ok');
    assert.deepEqual(queried.requirements, readA.requirements);
    freshHandle.cancel();
  } finally {
    runtime.close();
  }
});

test('revocation inserted during an authorization recheck fences the handle and discards the pending snapshot', () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler);
  try {
    const view = runtime.openView('A');
    const rec = recorder();
    const handle = view.observe(read, rec.observer);
    assert.equal(snapshots(rec).length, 1);
    let calls = 0;
    fixture.barrier('mayRead', () => {
      calls += 1;
      // Let the refresh read both rows, then revoke during the recheck of delivered rows.
      if (calls === 4) fixture.revoke('A', 'R-103');
    });
    fixture.setPlannedDate('R-101', '2026-12-20');
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 1);
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
    assert.equal(handle.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    fixture.clearBarriers();
    fixture.grant('A', 'R-103');
    assert.equal(view.observe(read, recorder().observer).active(), false);
    const fresh = runtime.openView('A');
    const freshRec = recorder();
    const freshHandle = fresh.observe(read, freshRec.observer);
    assert.equal(freshHandle.active(), true);
    assert.equal(lastSnapshot(freshRec).result.requirements[0].plannedDate, '2026-12-20');
    freshHandle.cancel();
  } finally {
    runtime.close();
  }
});

test('cancelling one observer releases only its resources; other observers keep receiving updates', async () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler);
  try {
    const view = runtime.openView('A');
    const first = recorder();
    const second = recorder();
    const otherSubject = recorder();
    const handleOne = view.observe(read, first.observer);
    const handleTwo = view.observe(read, second.observer);
    const handleOther = runtime.openView('B').observe(read, otherSubject.observer);
    assert.equal(fixture.listeners(), 3);
    assert.equal(scheduler.pendingTimers(), 3);
    assert.equal(fixture.stats.watchRegistrations, 3);

    handleOne.cancel();
    handleOne.cancel();
    assert.equal(handleOne.active(), false);
    assert.equal(handleTwo.active(), true);
    assert.equal(handleOther.active(), true);
    assert.equal(fixture.listeners(), 2);
    assert.equal(scheduler.pendingTimers(), 2);
    assert.equal(fixture.stats.watchUnsubscribes, 1);
    assert.deepEqual(first.closed, []);
    assert.equal(first.events.length, 1);

    fixture.setPlannedDate('R-101', '2026-12-22');
    scheduler.flushDeferred();
    assert.equal(first.events.length, 1);
    assert.equal(first.closed.length, 0);
    assert.equal(second.events.length, 3);
    assert.equal(lastSnapshot(second).result.requirements[0].plannedDate, '2026-12-22');
    assert.equal(otherSubject.events.length, 1);

    fixture.setPlannedDate('R-102', '2026-12-27');
    scheduler.flushDeferred();
    assert.equal(second.events.length, 3);
    assert.equal(otherSubject.events.length, 3);
    assert.equal(lastSnapshot(otherSubject).result.requirements[0].plannedDate, '2026-12-27');
    assert.equal(snapshots(first).length, 1);

    // The cancelled observer's query still works: unsubscribe releases the
    // subscription, not the whole view or runtime.
    assert.equal((await view.query(read)).status, 'ok');
    handleTwo.cancel();
    handleOther.cancel();
    assert.equal(scheduler.pendingTimers(), 0);
    assert.equal(fixture.listeners(), 0);
  } finally {
    runtime.close();
  }
});

test('runtime close fences all generations and restart requires fresh views and observers', async () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = openSynthetic(fixture, scheduler);
  const view = runtime.openView('A');
  const recA = recorder();
  const recB = recorder();
  const handleA = view.observe(read, recA.observer);
  const handleB = runtime.openView('B').observe(read, recB.observer);
  const staleQuery = view.query(read);
  assert.equal(runtime.close(), 'closed');
  assert.equal(runtime.close(), 'closed');
  assert.deepEqual(recA.closed, [{ type: 'closed', incarnation: handleA.incarnation, reason: 'generation-closed' }]);
  assert.deepEqual(recB.closed, [{ type: 'closed', incarnation: handleB.incarnation, reason: 'generation-closed' }]);
  assert.equal(handleA.active(), false);
  assert.equal(handleB.active(), false);
  assert.equal(scheduler.pendingTimers(), 0);
  assert.equal(scheduler.pendingDeferred(), 0);
  assert.equal(fixture.listeners(), 0);
  handleA.refresh();
  handleA.cancel();
  assert.equal(recA.events.length, 1);
  const staleRec = recorder();
  const staleHandle = view.observe(read, staleRec.observer);
  assert.equal(staleHandle.active(), false);
  assert.equal(staleRec.closed[0].reason, 'unavailable');
  assert.equal(runtime.start(), 'started');
  assert.deepEqual(await staleQuery, unavailable);
  assert.deepEqual(await view.query(read), unavailable);
  const stillStale = recorder();
  assert.equal(view.observe(read, stillStale.observer).active(), false);
  const freshRec = recorder();
  const freshHandle = runtime.openView('A').observe(read, freshRec.observer);
  assert.equal(freshHandle.active(), true);
  assert.ok(freshHandle.incarnation > handleA.incarnation);
  assert.deepEqual(lastSnapshot(freshRec).result, readA);
  freshHandle.cancel();
  runtime.close();
});

test('observer capacity, lease expiry and invalid configuration fail closed and release slots', async () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler(1_000_000);
  const runtime = openSynthetic(fixture, scheduler, { maxObservers: 2, pollIntervalMs: 100, ttlMs: 1_000 });
  try {
    const view = runtime.openView('A');
    const first = recorder();
    const second = recorder();
    const third = recorder();
    const handleOne = view.observe(read, first.observer);
    const handleTwo = view.observe(read, second.observer);
    const cutsBefore = fixture.stats.cutCalls;
    const handleThree = view.observe(read, third.observer);
    assert.equal(handleThree.active(), false);
    assert.deepEqual(third.events, []);
    assert.deepEqual(third.closed, [{ type: 'closed', incarnation: handleThree.incarnation, reason: 'capacity' }]);
    assert.equal(fixture.stats.cutCalls, cutsBefore, 'capacity rejection must not read the source');
    assert.equal(fixture.stats.watchRegistrations, 2);
    assert.equal(fixture.listeners(), 2);

    handleOne.cancel();
    const fourth = recorder();
    const handleFour = view.observe(read, fourth.observer);
    assert.equal(handleFour.active(), true);
    assert.equal(fixture.listeners(), 2);
    assert.equal(scheduler.pendingTimers(), 2);

    // Expiry is per-observer lease: second expires at start+1000, fourth at +1400.
    scheduler.advance(400);
    handleFour.cancel();
    const fifth = recorder();
    const handleFive = view.observe(read, fifth.observer);
    assert.equal(handleFive.active(), true);
    assert.equal(fixture.listeners(), 2);
    scheduler.advance(600);
    assert.deepEqual(second.closed, [{ type: 'closed', incarnation: handleTwo.incarnation, reason: 'expired' }]);
    assert.equal(handleTwo.active(), false);
    assert.equal(handleFive.active(), true);
    assert.equal(scheduler.pendingTimers(), 1);
    assert.equal(fixture.listeners(), 1);
    const eventsAtExpiry = fifth.events.length;
    scheduler.advance(400);
    assert.deepEqual(fifth.closed, [{ type: 'closed', incarnation: handleFive.incarnation, reason: 'expired' }]);
    assert.equal(handleFive.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.equal(fixture.listeners(), 0);
    assert.equal(fifth.events.length, eventsAtExpiry);
    await Promise.resolve();

    for (const bad of [
      { pollIntervalMs: 0 },
      { pollIntervalMs: Number.NaN },
      { pollIntervalMs: 60_001 },
      { ttlMs: 0 },
      { ttlMs: 3_600_001 },
      { maxObservers: 0 },
      { maxCaptureAttempts: 0 },
      { scheduler: { defer: 'not-a-function', timer: () => () => {} } }
    ]) {
      const badRuntime = createBackendRuntime({
        ...fixture.ports(bad, scheduler.clock)
      });
      assert.equal(badRuntime.start(), 'started');
      try {
        assert.throws(() => badRuntime.openView('A').observe(read, recorder().observer), error =>
          error instanceof RangeError || error instanceof TypeError);
      } finally {
        badRuntime.close();
      }
    }
  } finally {
    runtime.close();
  }
});

test('source, authorization, clock, observer and contention failures fail closed without unauthorized data', () => {
  // Authorization hook throws: fail closed, never treat the error as an empty authorized view.
  {
    const fixture = viewSnapshotFixture();
    fixture.access.mayRead = () => { throw new Error('private authorization details'); };
    const scheduler = manualScheduler();
    const runtime = openSynthetic(fixture, scheduler);
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(handle.active(), false);
      assert.deepEqual(rec.events, []);
      assert.equal(rec.closed[0].reason, 'unavailable');
      assert.equal(fixture.listeners(), 0);
      assert.equal(scheduler.pendingTimers(), 0);
    } finally {
      runtime.close();
    }
  }
  // Missing trusted authorization fence: fail closed before reading the cut.
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const runtime = createBackendRuntime({
      access: { mayRead: fixture.access.mayRead },
      source: fixture.source,
      clock: scheduler.clock,
      snapshot: { scheduler }
    });
    assert.equal(runtime.start(), 'started');
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(handle.active(), false);
      assert.equal(rec.closed[0].reason, 'unavailable');
      assert.equal(fixture.stats.cutCalls, 0);
      assert.equal(fixture.listeners(), 0);
      assert.equal(scheduler.pendingTimers(), 0);
    } finally {
      runtime.close();
    }
  }
  // Throwing cut, head or invalid clock all fail closed.
  for (const [name, breakIt] of [
    ['cut throws', fixture => { fixture.source.cut = () => { throw new Error('source cut failed'); }; }],
    ['head throws', fixture => { fixture.source.head = () => { throw new Error('source head failed'); }; }],
    ['head malformed', fixture => { fixture.source.head = () => ({ status: 'ok', head: Number.NaN }); }]
  ]) {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    breakIt(fixture);
    const runtime = openSynthetic(fixture, scheduler);
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(handle.active(), false, name);
      assert.deepEqual(rec.events, [], name);
      assert.equal(rec.closed[0].reason, 'unavailable', name);
      assert.equal(fixture.listeners(), 0, name);
      assert.equal(scheduler.pendingTimers(), 0, name);
    } finally {
      runtime.close();
    }
  }
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const runtime = createBackendRuntime(fixture.ports({ scheduler }, () => Number.NaN));
    assert.equal(runtime.start(), 'started');
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(handle.active(), false);
      assert.equal(rec.closed[0].reason, 'unavailable');
      assert.equal(fixture.stats.cutCalls, 0);
      assert.equal(fixture.listeners(), 0);
      assert.equal(scheduler.pendingTimers(), 0);
    } finally {
      runtime.close();
    }
  }
  // Throwing observer callback closes only that observer; the other consumer continues.
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const runtime = openSynthetic(fixture, scheduler);
    try {
      const view = runtime.openView('A');
      let seen = 0;
      const failing = recorder({ throwOnEvent: event => event.type === 'snapshot' && ++seen > 1 });
      const healthy = recorder();
      const handleFailing = view.observe(read, failing.observer);
      const handleHealthy = view.observe(read, healthy.observer);
      fixture.setPlannedDate('R-101', '2026-12-20');
      scheduler.flushDeferred();
      assert.equal(handleFailing.active(), false);
      assert.equal(failing.events.length, 3, 'invalidation and the snapshot were observed before the callback threw');
      assert.equal(failing.events[1].type, 'invalidate');
      assert.equal(failing.events[2].type, 'snapshot');
      assert.deepEqual(failing.closed, [{ type: 'closed', incarnation: handleFailing.incarnation, reason: 'error' }]);
      assert.equal(handleHealthy.active(), true);
      assert.equal(healthy.events.length, 3);
      assert.equal(lastSnapshot(healthy).result.requirements[0].plannedDate, '2026-12-20');
      assert.equal(scheduler.pendingTimers(), 1);
      assert.equal(fixture.listeners(), 1);
      handleHealthy.cancel();
    } finally {
      runtime.close();
    }
  }
  // Continuous head churn exhausts the bounded capture attempts and fails closed.
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    let serial = 0;
    fixture.barrier('cut', () => {
      serial += 1;
      fixture.setPlannedDate('R-101', '2027-01-' + String(serial).padStart(2, '0'), { wake: false });
    });
    const runtime = openSynthetic(fixture, scheduler, { maxCaptureAttempts: 2 });
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(handle.active(), false);
      assert.deepEqual(rec.events, []);
      assert.equal(rec.closed[0].reason, 'unavailable');
      // Three confirmations plus maxCaptureAttempts(2) bounded cut reads; an
      // authorized projection that changes on every cut is never delivered.
      assert.equal(fixture.stats.cutCalls, 5);
      assert.equal(fixture.listeners(), 0);
      assert.equal(scheduler.pendingTimers(), 0);
    } finally {
      runtime.close();
    }
  }
});

test('managed openView and connectView expose the snapshot lifecycle through injected ports', async () => {
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const runtime = createManagedBackendRuntime({
      ports: fixture.ports({ scheduler, pollIntervalMs: 300, ttlMs: 10_000 }, scheduler.clock)
    });
    assert.equal(await runtime.start(), 'started');
    try {
      const view = runtime.openView('A');
      const rec = recorder();
      const handle = view.observe(read, rec.observer);
      assert.equal(handle.active(), true);
      assert.deepEqual(lastSnapshot(rec).result, readA);
      fixture.setPlannedDate('R-101', '2026-12-20');
      scheduler.flushDeferred();
      assert.equal(rec.events.length, 3);
      assert.equal(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-20');
      assert.deepEqual(lastSnapshot(rec).quality, { coverage: 'complete', limitations: [] });
      assert.deepEqual(rec.closed, []);
      assert.equal(scheduler.pendingTimers(), 1);
      handle.cancel();
      assert.equal(scheduler.pendingTimers(), 0);
    } finally {
      assert.equal(await runtime.close(), 'closed');
    }
  }
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const peer = {};
    const runtime = createManagedBackendRuntime({
      ports: {
        ...fixture.ports({ scheduler, pollIntervalMs: 300, ttlMs: 10_000 }, scheduler.clock),
        authorizePeer(candidate) {
          return candidate === peer
            ? { channel: 'managed-peer', subject: 'A', destination: 'screen', scope: 'demo' }
            : undefined;
        }
      }
    });
    assert.equal(await runtime.start(), 'started');
    try {
      const connection = runtime.connectView(peer);
      assert.ok(connection);
      const rec = recorder();
      const handle = connection.observe(read, rec.observer);
      assert.equal(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-18');
      fixture.setPlannedDate('R-101', '2026-12-21');
      scheduler.flushDeferred();
      assert.equal(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-21');
      connection.disconnect();
      assert.equal(handle.active(), false);
      assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'disconnected' }]);
      assert.equal(scheduler.pendingTimers(), 0);
      assert.equal(fixture.listeners(), 0);
    } finally {
      assert.equal(await runtime.close(), 'closed');
    }
  }
});

test('managed R-101 durable snapshot lifecycle: real commits, cancellation isolation and durable log evidence', async t => {
  const path = scratch(t);
  const scheduler = manualScheduler();
  const ports = r101Ports(scheduler);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path, ports });
  assert.equal(runtime.r101View('A'), undefined);
  assert.equal(await runtime.start(), 'started');
  try {
    const store = runtime.r101();
    assert.deepEqual(store.snapshotHead(), { status: 'ok', head: 'r101:0:1:0' });
    const view = runtime.r101View('A');
    assert.ok(view);
    const first = recorder();
    const second = recorder();
    const handleOne = view.observe(read, first.observer);
    const handleTwo = view.observe(read, second.observer);
    const initial = lastSnapshot(first);
    assert.deepEqual(initial.result, {
      status: 'ok',
      coverage: 'unknown',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' }]
    });
    assert.deepEqual(initial.quality, { coverage: 'unknown', limitations: ['coverage-unknown'] });
    assert.equal(initial.mode, 'invalidation');
    assert.deepEqual(initial.freshness, { pollIntervalMs: 1_000, maxStalenessMs: 1_000 });
    assert.match(initial.basis.version, versionPattern);
    assert.equal(initial.basis.query, 'requirements.read:*');
    assert.equal(scheduler.pendingTimers(), 2);
    assert.deepEqual(await view.query(read), initial.result);
    assert.equal(await renderRequirements(view), 'R-101 Release preparation · 2026-12-18\nCoverage unknown');

    assert.equal(store.applyReschedule(reschedule('snap-1', '2026-12-20')).status, 'ok');
    assert.deepEqual(store.snapshotHead(), { status: 'ok', head: 'r101:1:1:1' });
    assert.equal(first.events.length, 1);
    assert.equal(second.events.length, 1);
    scheduler.flushDeferred();
    for (const rec of [first, second]) {
      assert.equal(rec.events.length, 3);
      assert.equal(rec.events[1].type, 'invalidate');
      assert.equal(rec.events[1].sequence, 2);
      assert.equal(rec.events[2].type, 'snapshot');
      assert.equal(rec.events[2].sequence, 3);
      assert.deepEqual(rec.events[2].snapshot.quality, { coverage: 'complete', limitations: [] });
      assert.deepEqual(rec.events[2].snapshot.result, {
        status: 'ok',
        coverage: 'complete',
        requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' }]
      });
      assert.notEqual(rec.events[2].snapshot.basis.version, initial.basis.version);
    }
    assert.equal(scheduler.pendingTimers(), 2);

    // Cancel one UI observer; the other continues and durable logs remain untouched.
    handleOne.cancel();
    assert.equal(handleOne.active(), false);
    assert.equal(handleTwo.active(), true);
    assert.equal(scheduler.pendingTimers(), 1);
    assert.equal(first.events.length, 3);
    assert.deepEqual(store.read({ subject: 'A', requirementId: 'R-101' }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [{ prior: '2026-12-18', next: '2026-12-20' }],
      coverage: 'complete'
    });
    assert.deepEqual(store.capture({ subject: 'A' }), { status: 'ok', seq: 1, target: 'R-101' });
    assert.equal(store.applyEvaluation({ subject: 'A', capture: { seq: 1, target: 'R-101' }, value: 'accepted' }).status, 'ok');

    assert.equal(store.applyReschedule(reschedule('snap-2', '2026-12-22')).status, 'ok');
    assert.deepEqual(store.snapshotHead(), { status: 'ok', head: 'r101:2:1:2' });
    scheduler.flushDeferred();
    assert.equal(first.events.length, 3, 'cancelled observer receives no later events');
    assert.equal(second.events.length, 5);
    assert.deepEqual(second.events[4].snapshot.result, {
      status: 'ok',
      coverage: 'complete',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-22' }]
    });
    assert.deepEqual(second.events[2].snapshot.basis.version !== second.events[4].snapshot.basis.version, true);
    assert.deepEqual(store.read({ subject: 'A', requirementId: 'R-101' }), {
      original: '2026-12-18',
      current: '2026-12-22',
      occurrences: [
        { prior: '2026-12-18', next: '2026-12-20' },
        { prior: '2026-12-20', next: '2026-12-22' }
      ],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // Verify the real M2 tables survived UI cancellation with all durable obligations.
  const database = new DatabaseSync(path);
  try {
    const count = sql => Number(database.prepare(sql).get().count);
    assert.equal(count('SELECT count(*) AS count FROM event'), 2);
    assert.equal(count('SELECT count(*) AS count FROM journal'), 2);
    assert.equal(count('SELECT count(*) AS count FROM receipt'), 2);
    assert.equal(count('SELECT count(*) AS count FROM capture'), 1);
    assert.equal(database.prepare('SELECT current FROM fact WHERE id = ?').get('R-101').current, '2026-12-22');
    assert.deepEqual(
      database.prepare('SELECT prior, next FROM event ORDER BY seq').all().map(row => ({ prior: row.prior, next: row.next })),
      [{ prior: '2026-12-18', next: '2026-12-20' }, { prior: '2026-12-20', next: '2026-12-22' }]
    );
  } finally {
    database.close();
  }
});

test('managed R-101 runtime close fences views and restart resnapshots from the durable head', async t => {
  const path = scratch(t);
  const scheduler = manualScheduler();
  const ports = r101Ports(scheduler);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path, ports });
  assert.equal(await runtime.start(), 'started');
  let oldView;
  let oldHandle;
  let oldRec;
  let oldEvents;
  try {
    oldView = runtime.r101View('A');
    oldRec = recorder();
    oldHandle = oldView.observe(read, oldRec.observer);
    assert.equal(runtime.r101().applyReschedule(reschedule('restart-1', '2026-12-20')).status, 'ok');
    scheduler.flushDeferred();
    assert.equal(lastSnapshot(oldRec).result.requirements[0].plannedDate, '2026-12-20');
    assert.deepEqual(runtime.r101().snapshotHead(), { status: 'ok', head: 'r101:1:1:1' });
    oldEvents = oldRec.events.length;
    assert.equal(await runtime.close(), 'closed');
    assert.equal(oldHandle.active(), false);
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'generation-closed' }]);
    assert.equal(oldRec.events.length, oldEvents);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.equal(scheduler.pendingDeferred(), 0);
  } finally {
    await runtime.close();
  }

  // A stale view/handle from before close stays dead even after start().
  assert.equal(await runtime.start(), 'started');
  try {
    const stale = recorder();
    assert.equal(runtime.openView('A').observe(read, stale.observer).active(), false);
    assert.equal(runtime.r101View('B').observe(read, stale.observer).active(), false);
    assert.equal((await runtime.r101View('A').query(read)).status, 'ok');
    const freshRec = recorder();
    const freshView = runtime.r101View('A');
    const freshHandle = freshView.observe(read, freshRec.observer);
    assert.equal(freshHandle.active(), true);
    assert.deepEqual(lastSnapshot(freshRec).result, {
      status: 'ok',
      coverage: 'complete',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' }]
    });
    assert.deepEqual(runtime.r101().snapshotHead(), { status: 'ok', head: 'r101:1:1:1' });
    assert.equal(lastSnapshot(freshRec).basis.incarnation, freshHandle.incarnation);
    freshHandle.cancel();
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // A brand new managed runtime on the same durable database sees the persisted head/state.
  const reopened = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await reopened.start(), 'started');
  try {
    assert.deepEqual(reopened.r101().snapshotHead(), { status: 'ok', head: 'r101:1:1:1' });
    const rec = recorder();
    // Default scheduler is a microtask; wait for the initial synchronous observe path to settle.
    const handle = reopened.r101View('A').observe(read, rec.observer);
    assert.equal(handle.active(), true);
    assert.deepEqual(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-20');
    assert.equal(lastSnapshot(rec).quality.coverage, 'complete');
    handle.cancel();
  } finally {
    assert.equal(await reopened.close(), 'closed');
  }
});

test('managed R-101 revocation and re-authorization fence the old handle; fresh handle gets the current view', async t => {
  const path = scratch(t);
  const scheduler = manualScheduler();
  const base = publicFixture();
  let allowA = true;
  let externalRevision = 1;
  const ports = {
    source: base.source,
    access: {
      mayRead: (subject, requirementId) => subject === 'A' && requirementId === 'R-101' && allowA,
      contextRevision: subject => subject === 'A' ? externalRevision : 0
    },
    clock: scheduler.clock,
    snapshot: { scheduler, pollIntervalMs: 500, ttlMs: 30_000 }
  };
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path, ports });
  assert.equal(await runtime.start(), 'started');
  try {
    const oldView = runtime.r101View('A');
    const oldRec = recorder();
    const oldHandle = oldView.observe(read, oldRec.observer);
    assert.equal(lastSnapshot(oldRec).result.requirements[0].plannedDate, '2026-12-18');
    assert.equal(oldHandle.active(), true);

    allowA = false;
    externalRevision = 2;
    oldHandle.refresh();
    assert.equal(oldRec.events.length, 1);
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'revoked' }]);
    assert.equal(oldHandle.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.deepEqual(await oldView.query(read), unavailable);

    allowA = true;
    externalRevision = 3;
    const staleRec = recorder();
    const staleHandle = oldView.observe(read, staleRec.observer);
    assert.equal(staleHandle.active(), false);
    assert.deepEqual(staleRec.events, []);
    assert.equal(staleRec.closed[0].reason, 'revoked');
    assert.deepEqual(await oldView.query(read), unavailable, 'old handle stays fenced after re-authorization');
    oldHandle.refresh();
    assert.equal(oldRec.events.length, 1);

    const freshView = runtime.r101View('A');
    const freshRec = recorder();
    const freshHandle = freshView.observe(read, freshRec.observer);
    assert.equal(freshHandle.active(), true);
    assert.ok(freshHandle.incarnation > oldHandle.incarnation);
    assert.equal(lastSnapshot(freshRec).result.requirements[0].plannedDate, '2026-12-18');
    assert.deepEqual((await freshView.query(read)).requirements, lastSnapshot(freshRec).result.requirements);
    freshHandle.cancel();
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('managed R-101 store revoke closes requirement and Context snapshots and fences all old handles', async t => {
  const path = scratch(t);
  const scheduler = manualScheduler();
  const ports = r101Ports(scheduler);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path, ports });
  assert.equal(await runtime.start(), 'started');
  try {
    const reqView = runtime.r101View('A');
    const ctxView = runtime.openView('A');
    const reqRec = recorder();
    const ctxRec = recorder();
    const reqHandle = reqView.observe(read, reqRec.observer);
    const contextRequest = { capability: 'requirements.context.read', requirementId: 'R-101' };
    const ctxHandle = ctxView.observe(contextRequest, ctxRec.observer);
    assert.equal(reqHandle.active(), true);
    assert.equal(ctxHandle.active(), true);
    const initialReq = lastSnapshot(reqRec);
    const initialCtx = lastSnapshot(ctxRec);
    assert.equal(initialReq.result.requirements[0].plannedDate, '2026-12-18');
    assert.equal(initialCtx.result.status, 'ok');
    assert.equal(initialCtx.result.requirementId, 'R-101');
    assert.match(initialCtx.result.version, contextVersionPattern);
    assert.deepEqual(initialCtx.quality, { coverage: 'complete', limitations: [] });
    assert.equal(initialCtx.basis.query, 'requirements.context.read:R-101');
    assert.equal(scheduler.pendingTimers(), 2);
    const beforeRevoke = await ctxView.query(contextRequest);
    assert.deepEqual(initialCtx.result, beforeRevoke);

    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    assert.deepEqual(runtime.r101().snapshotHead(), { status: 'ok', head: 'r101:0:2:0' });
    scheduler.flushDeferred();
    assert.equal(reqRec.events.length, 1);
    assert.equal(ctxRec.events.length, 1);
    assert.deepEqual(reqRec.closed, [{ type: 'closed', incarnation: reqHandle.incarnation, reason: 'revoked' }]);
    assert.deepEqual(ctxRec.closed, [{ type: 'closed', incarnation: ctxHandle.incarnation, reason: 'revoked' }]);
    assert.equal(reqHandle.active(), false);
    assert.equal(ctxHandle.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.deepEqual(await reqView.query(read), unavailable);
    assert.deepEqual(await ctxView.query(contextRequest), unavailable);
    const staleCtx = recorder();
    const staleReq = recorder();
    assert.equal(ctxView.observe(contextRequest, staleCtx.observer).active(), false);
    assert.equal(reqView.observe(read, staleReq.observer).active(), false);
    assert.equal(staleCtx.closed[0].reason, 'revoked');
    assert.equal(staleReq.closed[0].reason, 'revoked');
    const deniedReq = runtime.r101View('A');
    const deniedRec = recorder();
    const deniedHandle = deniedReq.observe(read, deniedRec.observer);
    assert.equal(deniedHandle.active(), false);
    assert.equal(deniedRec.closed[0].reason, 'unavailable');
    const deniedCtx = recorder();
    const deniedCtxHandle = runtime.openView('A').observe(contextRequest, deniedCtx.observer);
    assert.equal(deniedCtxHandle.active(), false);
    assert.equal(deniedCtx.closed[0].reason, 'unavailable');
    assert.deepEqual(runtime.r101Perception('A'), unavailable);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('Context snapshot reuses authorized Context projection, hides unrelated grants and fences revocation', async () => {
  const fixture = contextGraphFixture();
  const scheduler = manualScheduler();
  let head = 1;
  const listeners = new Set();
  const changes = {
    head: () => ({ status: 'ok', head }),
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  const bump = () => {
    head += 1;
    for (const listener of [...listeners]) listener();
  };
  const runtime = createBackendRuntime({
    ...fixture,
    changes,
    clock: scheduler.clock,
    snapshot: { scheduler, pollIntervalMs: 500, ttlMs: 10_000 }
  });
  assert.equal(runtime.start(), 'started');
  try {
    const contextRequest = { capability: 'requirements.context.read', requirementId: 'R-101' };
    const oldView = runtime.openView('A');
    const oldRec = recorder();
    const oldHandle = oldView.observe(contextRequest, oldRec.observer);
    assert.equal(oldHandle.active(), true);
    const initial = lastSnapshot(oldRec);
    assert.equal(initial.mode, 'invalidation');
    assert.equal(initial.basis.query, 'requirements.context.read:R-101');
    assert.match(initial.basis.version, versionPattern);
    assert.match(initial.result.version, contextVersionPattern);
    assert.deepEqual(initial.quality, { coverage: 'complete', limitations: [] });
    assert.equal(initial.result.counts.nodes, 5);
    assert.equal(initial.result.nodes.some(node => node.id.startsWith('R-101-HIDDEN')), false);
    assert.deepEqual(initial.result, await oldView.query(contextRequest));
    assert.equal(scheduler.pendingTimers(), 1);

    // Hidden change for A: granting another subject changes head/wake but not A's observable view.
    fixture.grantRequirement('B', 'R-101');
    bump();
    scheduler.flushDeferred();
    assert.equal(oldRec.events.length, 1);
    assert.equal(lastSnapshot(oldRec).basis.version, initial.basis.version);
    assert.deepEqual(oldRec.closed, []);

    // Revoking the delivered context closes display and fences the handle.
    fixture.revokeRequirement('A', 'R-101');
    bump();
    scheduler.flushDeferred();
    assert.equal(oldRec.events.length, 1);
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'revoked' }]);
    assert.equal(oldHandle.active(), false);
    assert.equal(scheduler.pendingTimers(), 0);
    assert.equal(scheduler.pendingDeferred(), 0);
    assert.equal(listeners.size, 0);
    assert.deepEqual(await oldView.query(contextRequest), unavailable);

    fixture.grantRequirement('A', 'R-101');
    bump();
    const staleRec = recorder();
    const staleHandle = oldView.observe(contextRequest, staleRec.observer);
    assert.equal(staleHandle.active(), false);
    assert.equal(staleRec.closed[0].reason, 'revoked');
    assert.deepEqual(await oldView.query(contextRequest), unavailable);
    const freshView = runtime.openView('A');
    const freshRec = recorder();
    const freshHandle = freshView.observe(contextRequest, freshRec.observer);
    assert.equal(freshHandle.active(), true);
    assert.ok(freshHandle.incarnation > oldHandle.incarnation);
    assert.match(lastSnapshot(freshRec).result.version, contextVersionPattern);
    assert.deepEqual(lastSnapshot(freshRec).result, await freshView.query(contextRequest));
    freshHandle.cancel();
  } finally {
    runtime.close();
  }
});

// F1 regression: the final stillAuthorized, final revision and final head hooks
// must each be followed by a trusted fence/fresh confirmation. Dropping wake
// must never turn a commit/revocation inserted in those late hooks into a
// stale or revoked delivery.
const finalRequirementWindows = [
  // Initial clean trace: 52 mayRead / 9 revision / 9 head calls. Calls #48/#49
  // are the last stillAuthorized(next) checks before final head/fence/cut.
  { mode: 'initial', kind: 'may', index: 49 },
  { mode: 'initial', kind: 'rev', index: 9 },
  { mode: 'initial', kind: 'head', index: 9 },
  // Refetch clean trace (after initial): 82 mayRead / 9 revision / 9 head calls.
  { mode: 'refetch', kind: 'may', index: 79 },
  { mode: 'refetch', kind: 'rev', index: 9 },
  { mode: 'refetch', kind: 'head', index: 9 }
];

for (const { mode, kind, index } of finalRequirementWindows) {
  for (const action of ['commit', 'revoke']) {
    test(`F1 requirements ${mode} final ${kind} window (${action}) cannot deliver stale/revoked data when wake is dropped`, () => {
      const fixture = viewSnapshotFixture();
      const scheduler = manualScheduler();
      const runtime = openSynthetic(fixture, scheduler);
      try {
        const rec = recorder();
        const view = runtime.openView('A');
        let handle;
        const counts = { may: 0, rev: 0, head: 0 };
        let fired = 0;
        const wrap = () => {
          const originalMay = fixture.access.mayRead;
          fixture.access.mayRead = (...args) => {
            const result = originalMay(...args);
            counts.may += 1;
            if (kind === 'may' && counts.may === index) {
              fired += 1;
              if (action === 'commit') fixture.setPlannedDate('R-101', '2026-12-31');
              else fixture.revoke('A', 'R-101');
            }
            return result;
          };
          const originalRev = fixture.access.contextRevision;
          fixture.access.contextRevision = (...args) => {
            const result = originalRev(...args);
            counts.rev += 1;
            if (kind === 'rev' && counts.rev === index) {
              fired += 1;
              if (action === 'commit') fixture.setPlannedDate('R-101', '2026-12-31');
              else fixture.revoke('A', 'R-101');
            }
            return result;
          };
          const originalHead = fixture.source.head;
          fixture.source.head = (...args) => {
            const result = originalHead(...args);
            counts.head += 1;
            if (kind === 'head' && counts.head === index) {
              fired += 1;
              if (action === 'commit') fixture.setPlannedDate('R-101', '2026-12-31');
              else fixture.revoke('A', 'R-101');
            }
            return result;
          };
        };
        if (mode === 'initial') {
          fixture.setDropWake(true);
          wrap();
          handle = view.observe(read, rec.observer);
        } else {
          handle = view.observe(read, rec.observer);
          assert.equal(rec.events.length, 1);
          wrap();
          fixture.setDropWake(true);
          fixture.setPlannedDate('R-101', '2026-12-20');
          handle.refresh();
        }
        assert.ok(counts[kind] >= index, `hook ${kind}#${index} must fire in the final window`);
        assert.ok(fired >= 1);
        if (action === 'commit') {
          assert.deepEqual(rec.closed, []);
          assert.equal(handle.active(), true);
          const snaps = snapshots(rec);
          assert.equal(snaps.length, mode === 'initial' ? 1 : 2);
          const final = snaps.at(-1);
          assert.deepEqual(final.result.requirements, [
            { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-31' },
            { id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24' }
          ]);
          if (mode === 'refetch') {
            assert.equal(rec.events[1].type, 'invalidate');
            assert.equal(rec.events[2].type, 'snapshot');
            assert.equal(rec.events[2].sequence, 3);
          }
          assert.equal(final.result.requirements.some(r => r.id === 'R-101' && r.plannedDate === '2026-12-18'), false);
        } else {
          assert.equal(handle.active(), false);
          assert.equal(rec.events.length, mode === 'initial' ? 0 : 1);
          assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
          assert.equal(scheduler.pendingTimers(), 0);
          assert.equal(fixture.listeners(), 0);
        }
      } finally {
        runtime.close();
      }
    });
  }
}

function normalizedEvents(record) {
  return record.events.map(event => event.type === 'snapshot'
    ? {
        type: event.type,
        sequence: event.sequence,
        snapshot: {
          basis: { query: event.snapshot.basis.query, version: event.snapshot.basis.version },
          quality: event.snapshot.quality,
          mode: event.snapshot.mode,
          freshness: event.snapshot.freshness,
          result: event.snapshot.result
        }
      }
    : {
        type: event.type,
        sequence: event.sequence,
        reason: event.reason,
        previous: {
          basis: event.previous.basis.replace(/:\d+$/, ''),
          version: event.previous.version
        }
      });
}

function worldSnapshot({ hidden, name, mutation, policy = {}, refetch = false }) {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = createBackendRuntime({
    ...fixture.ports({ scheduler, pollIntervalMs: 250, ttlMs: 10_000, ...policy }, scheduler.clock)
  });
  assert.equal(runtime.start(), 'started');
  try {
    const rec = recorder();
    const view = runtime.openView('A');
    let serial = 0;
    const mutate = () => {
      serial += 1;
      if (mutation === 'internalNote') {
        fixture.touchInternalNote('R-101', 'hidden-' + serial, { wake: false });
      } else if (mutation === 'unauthorized') {
        fixture.setPlannedDate('R-102', serial % 2 ? '2026-12-29' : '2026-12-30', { wake: false });
      } else if (mutation === 'otherGrant') {
        if (serial % 2) fixture.grant('C', 'R-101', { wake: false });
        else fixture.revoke('C', 'R-101', { wake: false });
      }
    };
    let handle;
    if (!refetch) {
      if (hidden) fixture.barrier(name, mutate);
      handle = view.observe(read, rec.observer);
    } else {
      handle = view.observe(read, rec.observer);
      if (hidden) fixture.barrier(name, mutate);
      fixture.setDropWake(true);
      fixture.setPlannedDate('R-101', '2026-12-20');
      handle.refresh();
    }
    return {
      events: normalizedEvents(rec),
      rawEvents: rec.events,
      closed: [...rec.closed],
      active: handle.active(),
      timers: scheduler.pendingTimers(),
      deferred: scheduler.pendingDeferred(),
      listeners: fixture.listeners(),
      stats: {
        cutCalls: fixture.stats.cutCalls,
        headCalls: fixture.stats.headCalls,
        watchRegistrations: fixture.stats.watchRegistrations,
        mayReadCalls: fixture.stats.mayReadCalls,
        revisionCalls: fixture.stats.revisionCalls
      }
    };
  } finally {
    runtime.close();
  }
}

test('F2 regression: hidden-only commits in every hook window are observably identical to control worlds', () => {
  for (const refetch of [false, true]) {
    const control = worldSnapshot({ hidden: false, refetch });
    assert.deepEqual(control.closed, []);
    assert.equal(control.active, true);
    assert.equal(control.timers, 1);
    assert.equal(control.deferred, 0);
    if (refetch) {
      assert.equal(control.events.length, 3);
      assert.equal(control.rawEvents[2].snapshot.result.requirements[0].plannedDate, '2026-12-20');
    } else {
      assert.equal(control.events.length, 1);
    }
    for (const name of ['cut', 'head', 'revision', 'mayRead']) {
      for (const mutation of ['internalNote', 'unauthorized', 'otherGrant']) {
        const hidden = worldSnapshot({ hidden: true, name, mutation, refetch });
        assert.deepEqual(hidden.events, control.events, `${refetch ? 'refetch' : 'initial'} ${name}/${mutation} events`);
        assert.deepEqual(hidden.closed, control.closed, `${refetch ? 'refetch' : 'initial'} ${name}/${mutation} closed`);
        assert.equal(hidden.active, control.active, `${refetch ? 'refetch' : 'initial'} ${name}/${mutation} active`);
        assert.equal(hidden.timers, control.timers, `${refetch ? 'refetch' : 'initial'} ${name}/${mutation} timers`);
        assert.equal(hidden.deferred, control.deferred, `${refetch ? 'refetch' : 'initial'} ${name}/${mutation} deferred`);
        assert.equal(hidden.listeners, control.listeners, `${refetch ? 'refetch' : 'initial'} ${name}/${mutation} listeners`);
        assert.deepEqual(hidden.stats, control.stats, `${refetch ? 'refetch' : 'initial'} ${name}/${mutation} resource stats`);
        assert.equal(hidden.rawEvents.length, refetch ? 3 : 1);
        assert.equal(hidden.rawEvents.at(-1).snapshot.result.requirements[0].plannedDate,
          refetch ? '2026-12-20' : '2026-12-18');
      }
    }
  }
});

test('F2 regression: hidden churn with maxCaptureAttempts=1 neither blocks initial delivery nor a pending visible change', () => {
  for (const policy of [{ maxCaptureAttempts: 1 }]) {
    for (const hidden of [false, true]) {
      const fixture = viewSnapshotFixture();
      const scheduler = manualScheduler();
      if (hidden) {
        let serial = 0;
        fixture.barrier('cut', () => {
          serial += 1;
          fixture.touchInternalNote('R-101', 'hidden-cut-' + serial, { wake: false });
        });
      }
      const runtime = createBackendRuntime({
        ...fixture.ports({ scheduler, pollIntervalMs: 250, ttlMs: 10_000, ...policy }, scheduler.clock)
      });
      assert.equal(runtime.start(), 'started');
      try {
        const rec = recorder();
        const handle = runtime.openView('A').observe(read, rec.observer);
        assert.equal(rec.events.length, 1, 'initial delivery must not be blocked by hidden churn');
        assert.deepEqual(rec.closed, []);
        assert.equal(handle.active(), true);
        assert.equal(lastSnapshot(rec).result.requirements[0].plannedDate, '2026-12-18');
        assert.equal(scheduler.pendingTimers(), 1);
      } finally {
        runtime.close();
      }
    }
  }
  // Reviewer counterexample: healthy observer, maxCaptureAttempts=1, one hidden
  // internalNote commit in the cut hook during the refresh of a visible change.
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const runtime = createBackendRuntime({
      ...fixture.ports({ scheduler, pollIntervalMs: 250, ttlMs: 10_000, maxCaptureAttempts: 1 }, scheduler.clock)
    });
    assert.equal(runtime.start(), 'started');
    try {
      const rec = recorder();
      const view = runtime.openView('A');
      const handle = view.observe(read, rec.observer);
      assert.equal(rec.events.length, 1);
      fixture.setPlannedDate('R-101', '2026-12-20');
      fixture.barrier('cut', () => {
        fixture.touchInternalNote('R-101', 'hidden-once', { wake: false });
      }, { once: true });
      scheduler.flushDeferred();
      assert.equal(handle.active(), true);
      assert.deepEqual(rec.closed, []);
      assert.equal(rec.events.length, 3);
      assert.equal(rec.events[1].type, 'invalidate');
      assert.equal(rec.events[2].type, 'snapshot');
      assert.equal(rec.events[2].snapshot.result.requirements[0].plannedDate, '2026-12-20');
      assert.equal(scheduler.pendingTimers(), 1);
      assert.equal(scheduler.pendingDeferred(), 0);
      assert.equal(fixture.listeners(), 1);
    } finally {
      runtime.close();
    }
  }
});

test('F3: malformed hidden cut records never poison authorized snapshots; rejected observers consume no incarnation', () => {
  {
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const originalCut = fixture.source.cut;
    fixture.source.cut = () => {
      const cut = originalCut();
      return {
        ...cut,
        records: [
          null,
          { title: 'missing-id-hidden' },
          { id: 42, title: 'non-string-id-hidden', plannedDate: '2026-12-01' },
          { id: '', title: 'empty-id-hidden' },
          { id: 'R-102', title: 7, plannedDate: null },
          ...cut.records,
          { id: 'R-999', title: 'unrelated hidden malformed', plannedDate: null }
        ]
      };
    };
    const runtime = openSynthetic(fixture, scheduler);
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(handle.active(), true);
      assert.deepEqual(rec.closed, []);
      assert.deepEqual(lastSnapshot(rec).result, readA);
      assert.deepEqual(lastSnapshot(rec).quality, { coverage: 'complete', limitations: [] });
    } finally {
      runtime.close();
    }
  }
  {
    // A malformed record for an authorized id degrades coverage like
    // readRequirements instead of terminating the subscription.
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const originalCut = fixture.source.cut;
    fixture.source.cut = () => {
      const cut = originalCut();
      return {
        ...cut,
        records: cut.records.map(record =>
          record.id === 'R-101' ? { id: 'R-101', title: 7, plannedDate: null } : record)
      };
    };
    const runtime = openSynthetic(fixture, scheduler);
    try {
      const rec = recorder();
      const handle = runtime.openView('A').observe(read, rec.observer);
      assert.equal(handle.active(), true);
      assert.deepEqual(rec.closed, []);
      assert.deepEqual(lastSnapshot(rec).result, {
        status: 'ok',
        coverage: 'unknown',
        requirements: [{ id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24' }]
      });
      assert.deepEqual(lastSnapshot(rec).quality, { coverage: 'unknown', limitations: ['coverage-unknown'] });
    } finally {
      runtime.close();
    }
  }
  {
    // Rejections use incarnation 0 and do not advance the accepted observer counter.
    const fixture = viewSnapshotFixture();
    const scheduler = manualScheduler();
    const runtime = openSynthetic(fixture, scheduler, { maxObservers: 1 });
    try {
      const view = runtime.openView('A');
      const first = view.observe(read, recorder().observer);
      const capacity = recorder();
      const rejected = view.observe(read, capacity.observer);
      assert.equal(rejected.incarnation, 0);
      assert.equal(capacity.closed[0].reason, 'capacity');
      first.cancel();
      const second = view.observe(read, recorder().observer);
      assert.equal(second.incarnation, first.incarnation + 1, 'rejected observe must not consume an incarnation');
      second.cancel();
    } finally {
      runtime.close();
    }
  }
});

function openContextRuntime() {
  const ctx = contextSnapshotFixture();
  const scheduler = manualScheduler();
  const runtime = createBackendRuntime({
    access: ctx.access,
    source: ctx.source,
    context: ctx.context,
    changes: ctx.changes,
    clock: scheduler.clock,
    snapshot: { scheduler, pollIntervalMs: 500, ttlMs: 10_000 }
  });
  assert.equal(runtime.start(), 'started');
  return { ctx, scheduler, runtime };
}

function contextDate(rec) {
  return lastSnapshot(rec)?.result?.nodes?.find(node => node.id === 'R-101-P3')?.plannedDate;
}

test('F1 Context: final stillAuthorized/permission, revision and head hooks cannot deliver revoked or stale snapshots when wake is dropped', () => {
  const contextQuery = { capability: 'requirements.context.read', requirementId: 'R-101' };
  // Initial clean trace: 53 mayRead / 30 contextRevision / 9 head calls (with
  // quiet final confirmation). Refetch adds a second equivalent tail.
  const windows = [
    { mode: 'initial', kind: 'may', index: 52 },
    { mode: 'initial', kind: 'rev', index: 30 },
    { mode: 'initial', kind: 'head', index: 9 },
    // Refetch clean trace after the initial snapshot: 83 mayRead / 30 contextRevision / 9 head.
    { mode: 'refetch', kind: 'may', index: 83 },
    { mode: 'refetch', kind: 'rev', index: 30 },
    { mode: 'refetch', kind: 'head', index: 9 }
  ];
  for (const { mode, kind, index } of windows) {
    for (const action of ['commit', 'revoke']) {
      test(`F1 Context ${mode} final ${kind} window (${action}) drop wake`, () => {
        const { ctx, scheduler, runtime } = openContextRuntime();
        try {
          const rec = recorder();
          const view = runtime.openView('A');
          const counts = { may: 0, rev: 0, head: 0 };
          let fired = 0;
          const apply = () => {
            fired += 1;
            if (action === 'commit') ctx.mutateDate('2026-12-28', false);
            else ctx.revokeA(false);
          };
          const installHooks = () => {
            const originalMay = ctx.access.mayRead;
            ctx.access.mayRead = (...args) => {
              const result = originalMay(...args);
              counts.may += 1;
              if (kind === 'may' && counts.may === index) apply();
              return result;
            };
            const originalRev = ctx.access.contextRevision;
            ctx.access.contextRevision = (...args) => {
              const result = originalRev(...args);
              counts.rev += 1;
              if (kind === 'rev' && counts.rev === index) apply();
              return result;
            };
            const originalHead = ctx.changes.head;
            ctx.changes.head = (...args) => {
              const result = originalHead(...args);
              counts.head += 1;
              if (kind === 'head' && counts.head === index) apply();
              return result;
            };
          };
          let handle;
          if (mode === 'initial') {
            installHooks();
            handle = view.observe(contextQuery, rec.observer);
          } else {
            handle = view.observe(contextQuery, rec.observer);
            assert.equal(rec.events.length, 1);
            assert.equal(contextDate(rec), '2026-12-20');
            installHooks();
            ctx.mutateDate('2026-12-22', false);
            handle.refresh();
          }
          assert.ok(counts[kind] >= index);
          assert.ok(fired >= 1);
          if (action === 'commit') {
            assert.equal(handle.active(), true);
            assert.deepEqual(rec.closed, []);
            assert.equal(contextDate(rec), '2026-12-28');
            assert.equal(snapshots(rec).length, mode === 'initial' ? 1 : 2);
            if (mode === 'refetch') {
              assert.equal(rec.events[1].type, 'invalidate');
              assert.equal(rec.events[1].sequence, 2);
              assert.equal(rec.events[2].type, 'snapshot');
              assert.equal(rec.events[2].sequence, 3);
            }
            assert.equal(lastSnapshot(rec).result.nodes.some(node => node.id === 'R-101-HIDDEN-01'), false);
            assert.equal(lastSnapshot(rec).quality.coverage, 'complete');
          } else {
            assert.equal(handle.active(), false);
            assert.equal(rec.events.length, mode === 'initial' ? 0 : 1);
            assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
            assert.equal(scheduler.pendingTimers(), 0);
            assert.equal(ctx.listeners(), 0);
          }
        } finally {
          runtime.close();
        }
      });
    }
  }
});

// Second-round F1-a/F1-b/F1-c exact confirm-window regressions.
const requirementConfirmWindows = [
  // Initial clean trace: 9 cuts / 63 mayRead / 10 revision / 13 head.
  // Confirm stage: cut#8 (first confirmation), cut#9 (final confirmation),
  // may#54 (last projection hook of cut#8), may#61 (last projection hook of
  // cut#9), may#63 (last post-cut permission hook), head#13 (final head hook
  // before the last trusted revision read).
  { mode: 'initial', kind: 'cut', index: 8 },
  { mode: 'initial', kind: 'cut', index: 9 },
  { mode: 'initial', kind: 'may', index: 54 },
  { mode: 'initial', kind: 'may', index: 61 },
  { mode: 'initial', kind: 'may', index: 63 },
  { mode: 'initial', kind: 'head', index: 13 },
  // Refetch-only clean trace: 9 cuts / 101 mayRead / 10 revision / 13 head.
  { mode: 'refetch', kind: 'cut', index: 8 },
  { mode: 'refetch', kind: 'cut', index: 9 },
  { mode: 'refetch', kind: 'may', index: 86 },
  { mode: 'refetch', kind: 'may', index: 97 },
  { mode: 'refetch', kind: 'may', index: 101 },
  { mode: 'refetch', kind: 'head', index: 13 }
];

for (const { mode, kind, index } of requirementConfirmWindows) {
  for (const action of ['commit', 'revoke']) {
    for (const dropWake of [true, false]) {
      test(`F1-a requirements ${mode} confirm ${kind}#${index} ${action} ${dropWake ? 'dropWake' : 'wake-normal'}`, () => {
        const fixture = viewSnapshotFixture();
        const scheduler = manualScheduler();
        const runtime = openSynthetic(fixture, scheduler);
        try {
          const rec = recorder();
          const view = runtime.openView('A');
          const counts = { cut: 0, may: 0, head: 0 };
          let fired = 0;
          const apply = () => {
            fired += 1;
            if (action === 'commit') fixture.setPlannedDate('R-101', '2026-12-31');
            else fixture.revoke('A', 'R-101');
          };
          const install = () => {
            const originalCut = fixture.source.cut;
            fixture.source.cut = (...args) => {
              const result = originalCut(...args);
              counts.cut += 1;
              if (kind === 'cut' && counts.cut === index) apply();
              return result;
            };
            const originalMay = fixture.access.mayRead;
            fixture.access.mayRead = (...args) => {
              const result = originalMay(...args);
              counts.may += 1;
              if (kind === 'may' && counts.may === index) apply();
              return result;
            };
            const originalHead = fixture.source.head;
            fixture.source.head = (...args) => {
              const result = originalHead(...args);
              counts.head += 1;
              if (kind === 'head' && counts.head === index) apply();
              return result;
            };
          };
          let handle;
          if (mode === 'initial') {
            fixture.setDropWake(dropWake);
            install();
            handle = view.observe(read, rec.observer);
          } else {
            handle = view.observe(read, rec.observer);
            assert.equal(rec.events.length, 1);
            fixture.setDropWake(dropWake);
            install();
            // Visible base change without wake; explicit refresh drives the
            // deterministic refetch, then the hook action uses the selected
            // wake mode.
            fixture.setPlannedDate('R-101', '2026-12-20', { wake: false });
            handle.refresh();
          }
          assert.ok(counts[kind] >= index, `hook ${kind}#${index} must fire (${counts[kind]})`);
          assert.ok(fired >= 1);
          if (action === 'commit') {
            scheduler.flushDeferred();
            assert.equal(handle.active(), true);
            assert.deepEqual(rec.closed, []);
            const snaps = snapshots(rec);
            assert.equal(snaps.length, mode === 'initial' ? 1 : 2);
            const final = snaps.at(-1);
            assert.deepEqual(final.result.requirements, [
              { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-31' },
              { id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24' }
            ]);
            assert.equal(final.result.requirements.some(row => row.plannedDate === '2026-12-18' || row.plannedDate === '2026-12-20'), false);
            if (mode === 'refetch') {
              assert.equal(rec.events.at(-1).type, 'snapshot');
              assert.equal(rec.events.at(-2).type, 'invalidate');
            }
          } else {
            assert.equal(handle.active(), false);
            assert.equal(rec.events.length, mode === 'initial' ? 0 : 1, 'no revoked snapshot may be emitted first');
            assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
            assert.equal(scheduler.pendingTimers(), 0);
            assert.equal(scheduler.pendingDeferred(), 0);
            assert.equal(fixture.listeners(), 0);
          }
        } finally {
          runtime.close();
        }
      });
    }
  }
}

const contextConfirmWindows = [
  // Initial clean trace: 53 mayRead / 31 revision / 18 source version / 9 head.
  // confirmTail final mayReadRequirement is #53; final version read is #18;
  // #30 is the trusted revision read immediately before the final tail fence.
  { mode: 'initial', kind: 'may', index: 53 },
  { mode: 'initial', kind: 'ver', index: 18 },
  { mode: 'initial', kind: 'rev', index: 30 },
  // Refetch-only clean trace: 83 mayRead / 31 revision / 18 source version / 9 head.
  { mode: 'refetch', kind: 'may', index: 83 },
  { mode: 'refetch', kind: 'ver', index: 18 },
  { mode: 'refetch', kind: 'rev', index: 30 }
];

for (const { mode, kind, index } of contextConfirmWindows) {
  for (const action of ['commit', 'revoke']) {
    for (const dropWake of [true, false]) {
      test(`F1-b Context ${mode} confirm ${kind}#${index} ${action} ${dropWake ? 'dropWake' : 'wake-normal'}`, () => {
        const { ctx, scheduler, runtime } = openContextRuntime();
        const contextQuery = { capability: 'requirements.context.read', requirementId: 'R-101' };
        try {
          const rec = recorder();
          const view = runtime.openView('A');
          const counts = { may: 0, ver: 0, rev: 0 };
          let fired = 0;
          const apply = () => {
            fired += 1;
            if (action === 'commit') ctx.mutateDate('2026-12-31', !dropWake);
            else ctx.revokeA(!dropWake);
          };
          const install = () => {
            const originalMay = ctx.access.mayRead;
            ctx.access.mayRead = (...args) => {
              const result = originalMay(...args);
              counts.may += 1;
              if (kind === 'may' && counts.may === index) apply();
              return result;
            };
            const originalVersion = ctx.context.version;
            ctx.context.version = (...args) => {
              const result = originalVersion(...args);
              counts.ver += 1;
              if (kind === 'ver' && counts.ver === index) apply();
              return result;
            };
            const originalRev = ctx.access.contextRevision;
            ctx.access.contextRevision = (...args) => {
              const result = originalRev(...args);
              counts.rev += 1;
              if (kind === 'rev' && counts.rev === index) apply();
              return result;
            };
          };
          let handle;
          if (mode === 'initial') {
            install();
            handle = view.observe(contextQuery, rec.observer);
          } else {
            handle = view.observe(contextQuery, rec.observer);
            assert.equal(rec.events.length, 1);
            assert.equal(contextDate(rec), '2026-12-20');
            install();
            ctx.mutateDate('2026-12-22', false);
            handle.refresh();
          }
          assert.ok(counts[kind] >= index, `hook ${kind}#${index} must fire (${counts[kind]})`);
          assert.ok(fired >= 1);
          if (action === 'commit') {
            scheduler.flushDeferred();
            assert.equal(handle.active(), true);
            assert.deepEqual(rec.closed, []);
            assert.equal(contextDate(rec), '2026-12-31');
            const snaps = snapshots(rec);
            assert.equal(snaps.length, mode === 'initial' ? 1 : 2);
            assert.equal(lastSnapshot(rec).result.nodes.find(node => node.id === 'R-101-P3').plannedDate, '2026-12-31');
            if (mode === 'refetch') assert.equal(rec.events.at(-1).type, 'snapshot');
          } else {
            assert.equal(handle.active(), false);
            assert.equal(rec.events.length, mode === 'initial' ? 0 : 1, 'no revoked Context snapshot may be emitted first');
            assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
            assert.equal(scheduler.pendingTimers(), 0);
            assert.equal(scheduler.pendingDeferred(), 0);
            assert.equal(ctx.listeners(), 0);
          }
        } finally {
          runtime.close();
        }
      });
    }
  }
}

test('F1-c alternating hidden/visible instability never reaches confirmation and never returns unconfirmed ok or closes', () => {
  const fixture = viewSnapshotFixture();
  const scheduler = manualScheduler();
  let calls = 0;
  fixture.barrier('head', () => {
    calls += 1;
    if (calls % 2 === 1) {
      fixture.touchInternalNote('R-101', 'hidden-alternating-' + calls, { wake: false });
    } else {
      fixture.setPlannedDate('R-101', calls % 4 === 0 ? '2026-12-30' : '2026-12-31', { wake: false });
    }
  });
  const runtime = createBackendRuntime({
    ...fixture.ports({ scheduler, pollIntervalMs: 250, ttlMs: 10_000, maxCaptureAttempts: 4 }, scheduler.clock)
  });
  assert.equal(runtime.start(), 'started');
  try {
    const rec = recorder();
    const handle = runtime.openView('A').observe(read, rec.observer);
    assert.equal(handle.active(), true);
    assert.deepEqual(rec.events, [], 'unconfirmed pending must never be delivered');
    assert.deepEqual(rec.closed, [], 'authorized instability exhaustion is silent, not closed');
    assert.equal(scheduler.pendingTimers(), 1);
    assert.equal(scheduler.pendingDeferred(), 0);
    // A bounded poll retry runs the same alternating instability without
    // delivering or closing.
    scheduler.advance(250);
    assert.deepEqual(rec.events, []);
    assert.deepEqual(rec.closed, []);
    assert.equal(handle.active(), true);
    assert.equal(scheduler.pendingTimers(), 1);
  } finally {
    runtime.close();
  }
});
