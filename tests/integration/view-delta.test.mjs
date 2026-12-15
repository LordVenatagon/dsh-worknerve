import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import {
  createViewDeltaStore,
  renderRequirements,
  renderViewDeltaState
} from '@worknerve/dsh-plugin/client';
import { manualScheduler } from '../fixtures/view-snapshot.mjs';
import * as f from '../fixtures/view-delta.mjs';

const read = { capability: 'requirements.read' };
const projection = 'worknerve.rc02-requirements-view/v1';
const versionPattern = /^vs1:[0-9a-f]{16}$/;
const basisPattern = /^sb1:[0-9a-f]{16}:\d+$/;

function scratchDir(t, prefix = 'worknerve-view-delta-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const path = join(root, 'delta.sqlite');
  return {
    root,
    path,
    cleanup() {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          rmSync(root, { recursive: true, force: true, maxRetries: 3 });
          return;
        } catch { /* SQLite/Windows may release file handles briefly. */ }
      }
    }
  };
}

function recorder(options = {}) {
  const events = [];
  const closed = [];
  return {
    events,
    closed,
    observer: {
      onEvent(event) {
        events.push(event);
        if (options.throwOnEvent?.(event)) throw new Error('synthetic delta observer failure');
      },
      onClosed(close) {
        closed.push(close);
      }
    }
  };
}

function deltaFrames(rec) {
  return rec.events.filter(event => event.type === 'delta').map(event => event.frame);
}

function snapshotEvents(rec) {
  return rec.events.filter(event => event.type === 'snapshot');
}

function lastVisibleResult(rec) {
  for (let index = rec.events.length - 1; index >= 0; index -= 1) {
    const event = rec.events[index];
    if (event.type === 'delta') return event.frame.result;
    if (event.type === 'snapshot') return event.snapshot.result;
  }
  return undefined;
}

function trackedStore(view, request = read) {
  const store = createViewDeltaStore(view, request);
  const states = [];
  const unsubscribe = store.subscribe(() => {
    states.push(store.getSnapshot());
  });
  return {
    store,
    states,
    unsubscribe,
    state: () => store.getSnapshot(),
    rendered: () => renderViewDeltaState(store.getSnapshot())
  };
}

function controlledSource(backend) {
  const listeners = new Set();
  let active = true;
  let dropNext = 0;
  let tamperReceipts;
  let onWatch;
  let watchAdded = 0;
  let watchRemoved = 0;
  return {
    watch(listener) {
      listeners.add(listener);
      watchAdded += 1;
      if (typeof onWatch === 'function') {
        const hook = onWatch;
        onWatch = undefined;
        hook();
      }
      return () => {
        if (listeners.delete(listener)) watchRemoved += 1;
      };
    },
    ...(typeof backend.authorizeSubject === 'function'
      ? { authorizeSubject: backend.authorizeSubject }
      : {}),
    open(subject) {
      if (!active) return { status: 'unavailable' };
      let opened;
      try { opened = backend.openHandle(subject); } catch { return { status: 'unavailable' }; }
      if (!opened || opened.status !== 'ok') return { status: 'unavailable' };
      const handle = opened.handle;
      return {
        status: 'ok',
        lease: {
          read() {
            if (!active) return { status: 'unavailable' };
            let result;
            try { result = backend.read(handle); } catch { return { status: 'unavailable' }; }
            if (result && result.status === 'ok') {
              let receipts = result.receipts;
              if (typeof tamperReceipts === 'function') receipts = tamperReceipts(receipts);
              return {
                status: 'ok',
                state: { stream: result.stream, snapshot: result.snapshot, receipts }
              };
            }
            return { status: result && result.status === 'unauthorized' ? 'unauthorized' : 'unavailable' };
          }
        }
      };
    },
    emit(notification) {
      if (dropNext > 0) {
        dropNext -= 1;
        return false;
      }
      for (const listener of [...listeners]) {
        try { listener(notification); } catch { /* One observer cannot block others. */ }
      }
      return true;
    },
    dropNext(count = 1) { dropNext = count; },
    setActive(value) { active = value === true; },
    setTamper(fn) { tamperReceipts = fn; },
    setOnWatch(fn) { onWatch = fn; },
    listenerCount: () => listeners.size,
    watchStats: () => ({
      added: watchAdded,
      removed: watchRemoved,
      current: listeners.size
    })
  };
}

async function managedEnv(t, options = {}) {
  const scratch = scratchDir(t);
  const scheduler = options.scheduler ?? manualScheduler();
  const access = options.access ?? f.viewDeltaAccess();
  const fallback = options.fallback ?? f.fallbackRequirementsSource();
  const pollIntervalMs = options.pollIntervalMs ?? 500;
  const ttlMs = options.ttlMs ?? 30_000;
  const ports = {
    access: access.access,
    source: fallback.source,
    clock: scheduler.clock,
    snapshot: { scheduler, pollIntervalMs, ttlMs },
    delta: { scheduler, pollIntervalMs, ttlMs, ...(options.delta ?? {}) },
    ...(options.authorizePeer ? { authorizePeer: options.authorizePeer } : {})
  };
  const runtime = createManagedBackendRuntime({ deltaDatabasePath: scratch.path, ports });
  t.after(async () => {
    try { await runtime.close(); } finally { scratch.cleanup(); }
  });
  assert.equal(await runtime.start(), 'started');
  const store = runtime.delta();
  assert.deepEqual(store.initialize(f.viewDeltaStream, f.baselineWire()), {
    status: 'ok', revision: 7, baselineGeneratedAt: f.viewDeltaT0
  });
  assert.deepEqual(store.grant('A'), { status: 'ok', generation: 1 });
  assert.deepEqual(store.grant('B'), { status: 'ok', generation: 1 });
  const openedA = store.openHandle('A');
  const openedB = store.openHandle('B');
  assert.equal(openedA.status, 'ok');
  assert.equal(openedB.status, 'ok');
  return {
    runtime, store, scheduler, access, fallback, ports, scratch,
    handleA: openedA.handle, handleB: openedB.handle
  };
}

async function controlledEnv(t, options = {}) {
  const scratch = scratchDir(t);
  const scheduler = options.scheduler ?? manualScheduler();
  const access = options.access ?? f.viewDeltaAccess();
  const fallback = options.fallback === false ? undefined : (options.fallback ?? f.fallbackRequirementsSource());
  const pollIntervalMs = options.pollIntervalMs ?? 500;
  const ttlMs = options.ttlMs ?? 30_000;
  const producer = createManagedBackendRuntime({ deltaDatabasePath: scratch.path });
  let consumer;
  t.after(async () => {
    try {
      try { consumer?.close(); } catch { /* Closed already. */ }
      await producer.close();
    } finally {
      scratch.cleanup();
    }
  });
  assert.equal(await producer.start(), 'started');
  const store = producer.delta();
  assert.equal(store.initialize(f.viewDeltaStream, options.baselineWire ?? f.baselineWire()).status, 'ok');
  assert.deepEqual(store.grant('A'), { status: 'ok', generation: 1 });
  assert.deepEqual(store.grant('B'), { status: 'ok', generation: 1 });
  const handles = {
    A: store.openHandle('A').handle,
    B: store.openHandle('B').handle
  };
  const authorizeSubject = options.authorizeSubject === true
    ? subject => {
        try {
          const state = store.authorizationState(subject);
          return state.status === 'inactive' ? 'revoked' :
            state.status === 'unavailable' ? 'unavailable' : 'ok';
        } catch {
          return 'unavailable';
        }
      }
    : undefined;
  const source = controlledSource({
    openHandle: subject => store.openHandle(subject),
    read: handle => store.read(handle),
    ...(authorizeSubject ? { authorizeSubject } : {})
  });
  const ports = {
    access: access.access,
    clock: scheduler.clock,
    deltaView: source,
    delta: { scheduler, pollIntervalMs, ttlMs, ...(options.delta ?? {}) },
    ...(fallback ? {
      source: fallback.source,
      snapshot: { scheduler, pollIntervalMs, ttlMs }
    } : {})
  };
  consumer = createBackendRuntime(ports);
  assert.equal(consumer.start(), 'started');
  function apply(wire, subject = 'A') {
    return store.apply(handles[subject], wire);
  }
  function applyAndEmit(wire, subject = 'A') {
    const result = apply(wire, subject);
    if (result.status === 'applied') source.emit({ kind: 'frame', wire });
    return result;
  }
  function emitFrame(wire) {
    return source.emit({ kind: 'frame', wire });
  }
  return {
    producer, consumer, store, source, scheduler, access, fallback, scratch,
    handles, apply, applyAndEmit, emitFrame
  };
}

test('managed producer -> real ViewClient -> presentation store delivers baseline and two complete frames against literal full results', async t => {
  const env = await managedEnv(t);
  const view = env.runtime.openView('A');
  const rec = recorder();
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(handle.active(), true);
  const live = trackedStore(view, read);
  assert.equal(rec.events.length, 1);
  const baseline = snapshotEvents(rec)[0];
  assert.equal(baseline.type, 'snapshot');
  assert.equal(baseline.sequence, 1);
  assert.equal(baseline.reason, 'baseline');
  assert.equal(baseline.incarnation, handle.incarnation);
  assert.equal(baseline.snapshot.mode, 'delta');
  assert.equal(baseline.snapshot.projection, projection);
  assert.equal(baseline.snapshot.revision, 7);
  assert.equal(baseline.snapshot.basis.query, 'requirements.read:*');
  assert.match(baseline.snapshot.basis.basis, basisPattern);
  assert.match(baseline.snapshot.basis.version, versionPattern);
  assert.equal(baseline.snapshot.basis.incarnation, handle.incarnation);
  assert.deepEqual(baseline.snapshot.quality, { coverage: 'complete', limitations: [] });
  assert.deepEqual(baseline.snapshot.result, f.expectedBaselineA());
  assert.deepEqual(live.state().view, f.expectedBaselineA());
  assert.equal(live.state().kind, 'ready');
  assert.equal(live.state().source, 'delta');
  assert.equal(live.state().mode, 'delta');
  assert.equal(live.rendered(), 'R-101 Release preparation · 2026-12-18');
  // Legacy query is unchanged and still uses the #64 source contract.
  assert.deepEqual(await view.query(read), f.expectedBaselineA());

  const first = env.store.apply(env.handleA, f.change1Wire());
  assert.equal(first.status, 'applied');
  assert.equal(first.currentRevision, 10);
  assert.equal(first.receipt.commitId, 'view-commit-1');
  assert.equal(first.receipt.baseRevision, 7);
  assert.equal(first.receipt.revision, 10);
  // The raw frame is queued for next-turn consumption; no partial frame has
  // been published to the observer or to the visible store yet.
  assert.equal(rec.events.length, 1);
  assert.deepEqual(live.state().view, f.expectedBaselineA());
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 2);
  const frameOne = deltaFrames(rec)[0];
  assert.equal(rec.events[1].type, 'delta');
  assert.equal(rec.events[1].sequence, 2);
  assert.equal(rec.events[1].incarnation, handle.incarnation);
  assert.equal(frameOne.projection, projection);
  assert.equal(frameOne.baseRevision, 7);
  assert.equal(frameOne.revision, 10);
  assert.equal(frameOne.commitId, 'view-commit-1');
  assert.equal(frameOne.receiptId, first.receipt.receiptId);
  assert.equal(frameOne.digest, first.receipt.digest);
  assert.equal(frameOne.basis.query, 'requirements.read:*');
  assert.equal(frameOne.basis.incarnation, handle.incarnation);
  assert.notEqual(frameOne.basis.version, baseline.snapshot.basis.version);
  assert.match(frameOne.basis.version, versionPattern);
  assert.deepEqual(frameOne.quality, { coverage: 'complete', limitations: [] });
  assert.deepEqual(frameOne.result, f.expectedAfterChange1A());
  assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange1A());
  assert.deepEqual(live.state().view, f.expectedAfterChange1A());
  assert.equal(live.rendered(), 'R-101 Release preparation · 2026-12-20');

  const second = env.store.apply(env.handleA, f.change2Wire());
  assert.equal(second.status, 'applied');
  assert.equal(second.currentRevision, 12);
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 3);
  const frameTwo = deltaFrames(rec)[1];
  assert.equal(rec.events[2].type, 'delta');
  assert.equal(frameTwo.baseRevision, 10);
  assert.equal(frameTwo.revision, 12);
  assert.equal(frameTwo.commitId, 'view-commit-2');
  assert.equal(frameTwo.receiptId, second.receipt.receiptId);
  assert.notEqual(frameTwo.basis.version, frameOne.basis.version);
  assert.equal(frameTwo.basis.incarnation, handle.incarnation);
  assert.deepEqual(frameTwo.result, f.expectedAfterChange2A());
  assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange2A());
  assert.deepEqual(live.state().view, f.expectedAfterChange2A());
  assert.equal(live.rendered(), 'R-101 Release ready · 2026-12-22\nR-103 Pilot rollout · 2026-12-24');
  assert.equal(live.states.length, 2);
  assert.equal(live.states[0].kind, 'ready');
  assert.deepEqual(live.states[0].view, f.expectedAfterChange1A());
  assert.equal(live.states[1].kind, 'ready');
  assert.deepEqual(live.states[1].view, f.expectedAfterChange2A());
  // Actual producer/consumer compatibility read-back.
  const readBack = env.store.read(env.handleA);
  assert.equal(readBack.status, 'ok');
  assert.equal(readBack.stream.protocolVersion, '1.0.0-rc.2');
  assert.equal(readBack.stream.codec, 'c08-json-tuple/v1');
  assert.equal(readBack.revision, 12);
  assert.equal(readBack.receipts.length, 2);
  assert.equal(readBack.baselineGeneratedAt, f.viewDeltaT0);
  assert.deepEqual(rec.closed, []);
  handle.cancel();
  live.store.dispose();
  assert.equal(handle.active(), false);
});

test('unrelated hidden/internal changes do not advance A visible version or emit; B sees its own visible delta', async t => {
  const env = await managedEnv(t);
  const viewA = env.runtime.openView('A');
  const viewB = env.runtime.openView('B');
  const recA = recorder();
  const recB = recorder();
  const handleA = viewA.observeDelta(read, recA.observer);
  const handleB = viewB.observeDelta(read, recB.observer);
  assert.deepEqual(lastVisibleResult(recA), f.expectedBaselineA());
  assert.deepEqual(lastVisibleResult(recB), f.expectedBaselineB());
  const baselineAVersion = snapshotEvents(recA)[0].snapshot.basis.version;
  const baselineBVersion = snapshotEvents(recB)[0].snapshot.basis.version;

  assert.equal(env.store.apply(env.handleA, f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(deltaFrames(recA).length, 1);
  assert.equal(recB.events.length, 1, 'B does not see a change to hidden R-101 records');
  assert.equal(env.store.apply(env.handleA, f.change2Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(deltaFrames(recA).length, 2);
  assert.equal(recB.events.length, 1, 'B still has its unchanged R-102 view');
  const aAfterTwo = recA.events.at(-1).frame;

  const hidden = env.store.apply(env.handleB, f.hiddenChangeWire());
  assert.equal(hidden.status, 'applied');
  assert.equal(hidden.currentRevision, 13);
  env.scheduler.flushDeferred();
  // A: canonical revision advanced 12 -> 13, but every visible field and the
  // visible version/basis stayed identical; no event/notification occurred.
  assert.equal(recA.events.length, 3);
  assert.equal(recA.events.at(-1).frame.basis.version, aAfterTwo.basis.version);
  assert.equal(recA.events.at(-1).frame.basis.basis, aAfterTwo.basis.basis);
  assert.equal(recA.events.at(-1).frame.revision, 12);
  assert.deepEqual(lastVisibleResult(recA), f.expectedAfterChange2A());
  // B: the same commit changes its authorized visible row and baseRevision
  // reflects the internal commits B silently absorbed while its version held.
  assert.equal(deltaFrames(recB).length, 1);
  const bFrame = deltaFrames(recB)[0];
  assert.equal(bFrame.baseRevision, 12);
  assert.equal(bFrame.revision, 13);
  assert.equal(bFrame.commitId, 'view-commit-3-hidden');
  assert.deepEqual(bFrame.result, f.expectedAfterHiddenB());
  assert.notEqual(bFrame.basis.version, baselineBVersion);
  assert.notEqual(baselineAVersion, aAfterTwo.basis.version);
  // A later legitimate visible frame from revision 13 still applies.
  const readA = env.store.read(env.handleA);
  assert.equal(readA.status, 'ok');
  assert.equal(readA.revision, 13);
  assert.equal(readA.receipts.length, 3);
  assert.equal(readA.snapshot.entities.find(entity => entity.ref.id === 'R-102').data.title, 'Intake review (internal)');
  assert.notEqual(handleA.incarnation, handleB.incarnation);
  handleA.cancel();
  handleB.cancel();
});

test('single-requirement delta projection stays filtered, reports unknown coverage and denies unauthorized id', async t => {
  const env = await managedEnv(t);
  const view = env.runtime.openView('A');
  const request = { capability: 'requirements.read', requirementId: 'R-101' };
  const rec = recorder();
  const handle = view.observeDelta(request, rec.observer);
  assert.equal(handle.active(), true);
  assert.equal(rec.events.length, 1);
  const baseline = rec.events[0].snapshot;
  assert.equal(baseline.basis.query, 'requirements.read:R-101');
  assert.deepEqual(baseline.quality, { coverage: 'unknown', limitations: ['coverage-unknown'] });
  assert.deepEqual(baseline.result, {
    status: 'ok', coverage: 'unknown',
    requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' }]
  });
  assert.equal(env.store.apply(env.handleA, f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.deepEqual(deltaFrames(rec)[0].result, {
    status: 'ok', coverage: 'unknown',
    requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' }]
  });
  assert.equal(env.store.apply(env.handleA, f.change2Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  // R-103 is authorized for A but excluded by the requested requirementId.
  assert.deepEqual(deltaFrames(rec)[1].result, {
    status: 'ok', coverage: 'unknown',
    requirements: [{ id: 'R-101', title: 'Release ready', plannedDate: '2026-12-22' }]
  });
  assert.deepEqual(deltaFrames(rec)[1].quality, { coverage: 'unknown', limitations: ['coverage-unknown'] });
  // Unauthorized targeted id fails closed (no rows/ids leaked via events).
  const denied = recorder();
  const deniedHandle = view.observeDelta(
    { capability: 'requirements.read', requirementId: 'R-102' },
    denied.observer
  );
  assert.equal(deniedHandle.active(), false);
  assert.deepEqual(denied.events, []);
  assert.equal(denied.closed[0].reason, 'unavailable');
  handle.cancel();
});

test('exact commit retransmission and stale duplicate frames are idempotent and never replay an event', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(rec.events.length, 1);
  const first = env.store.apply(env.handles.A, f.change1Wire());
  assert.equal(first.status, 'applied');
  env.emitFrame(f.change1Wire());
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 2);
  const firstVersion = rec.events[1].frame.basis.version;
  // Producer store retransmit: returns the original receipt, emits no frame.
  const replay = env.store.apply(env.handles.A, f.change1Wire());
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.receipt.receiptId, first.receipt.receiptId);
  assert.equal(replay.currentRevision, 10);
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 2);
  // Even if a faulty transport retransmits the exact raw frame again, the
  // consumer's shared decide() recognizes the receipt and ignores it.
  env.emitFrame(f.change1Wire());
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 2);
  assert.equal(lastVisibleResult(rec).requirements[0].plannedDate, '2026-12-20');
  // Advance legitimately, then replay the older exact frame out of order.
  assert.equal(env.applyAndEmit(f.change2Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 3);
  const secondVersion = rec.events[2].frame.basis.version;
  assert.notEqual(secondVersion, firstVersion);
  env.emitFrame(f.change1Wire());
  env.emitFrame(f.change2Wire());
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 3);
  assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange2A());
  assert.equal(env.store.read(env.handles.A).receipts.length, 2);
  assert.deepEqual(rec.closed, []);
  handle.cancel();
});

test('wrong stream, old epoch and missing-base frames never stitch partial state and trigger authorized resnapshot', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(rec.events.length, 1);
  const baselineVersion = snapshotEvents(rec)[0].snapshot.basis.version;
  const faults = [
    {
      name: 'wrong stream workspace',
      wire: JSON.stringify({ ...f.change1Envelope(), workspaceId: 'ws-other' }),
      reason: 'stream-mismatch'
    },
    {
      name: 'old epoch',
      wire: JSON.stringify({ ...f.change1Envelope(), accessEpoch: 'epoch-old' }),
      reason: 'epoch-mismatch'
    },
    {
      name: 'missing dependency frame (base 10 expected, local is 7)',
      wire: f.change2Wire(),
      reason: 'base-mismatch'
    }
  ];
  for (const fault of faults) {
    const before = rec.events.length;
    env.emitFrame(fault.wire);
    env.scheduler.flushDeferred();
    const added = rec.events.slice(before);
    assert.equal(added.length, 2, fault.name);
    assert.equal(added[0].type, 'invalidate', fault.name);
    assert.equal(added[0].reason, fault.reason, fault.name);
    assert.equal(added[0].previous.version, baselineVersion, fault.name);
    assert.equal(added[0].previous.revision, 7, fault.name);
    assert.equal(added[1].type, 'snapshot', fault.name);
    assert.equal(added[1].reason, 'resnapshot', fault.name);
    assert.equal(added[1].snapshot.mode, 'delta', fault.name);
    assert.equal(added[1].snapshot.revision, 7, fault.name);
    assert.equal(added[1].snapshot.basis.version, baselineVersion, fault.name);
    assert.deepEqual(added[1].snapshot.result, f.expectedBaselineA(), fault.name);
    assert.deepEqual(lastVisibleResult(rec), f.expectedBaselineA(), fault.name);
    assert.equal(deltaFrames(rec).length, 0, fault.name);
    assert.equal(live.state().kind, 'ready', fault.name);
    assert.deepEqual(live.state().view, f.expectedBaselineA(), fault.name);
  }
  // A legal 7 -> 10 revision jump with matching base is accepted as one full
  // batch; no intermediate collection state is exposed.
  assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(deltaFrames(rec).length, 1);
  assert.equal(deltaFrames(rec)[0].baseRevision, 7);
  assert.equal(deltaFrames(rec)[0].revision, 10);
  assert.deepEqual(deltaFrames(rec)[0].result, f.expectedAfterChange1A());
  assert.equal(env.store.read(env.handles.A).revision, 10);
  assert.deepEqual(rec.closed, []);
  handle.cancel();
  live.store.dispose();
});

test('malformed, legacy codec, digest conflict and receipt conflict invalidate/resnapshot and resume', async t => {
  // Malformed + legacy codec + same-commit-id different-digest conflict.
  {
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    const rec = recorder();
    const handle = view.observeDelta(read, rec.observer);
    const initialVersion = rec.events[0].snapshot.basis.version;
    env.emitFrame('{ not-json');
    env.scheduler.flushDeferred();
    assert.equal(rec.events.length, 3);
    assert.equal(rec.events[1].type, 'invalidate');
    assert.equal(rec.events[1].reason, 'malformed');
    assert.equal(rec.events[2].type, 'snapshot');
    assert.equal(rec.events[2].reason, 'resnapshot');
    assert.equal(rec.events[2].snapshot.basis.version, initialVersion);
    assert.deepEqual(rec.events[2].snapshot.result, f.expectedBaselineA());
    assert.equal(deltaFrames(rec).length, 0);

    const legacyKey = JSON.stringify({
      ...f.change1Envelope(),
      mutations: [{
        op: 'put', collection: 'entities', key: 'R-101-plan-1', reason: 'upsert',
        value: f.change1Envelope().mutations[0].value
      }]
    });
    const beforeLegacy = rec.events.length;
    env.emitFrame(legacyKey);
    env.scheduler.flushDeferred();
    assert.equal(rec.events.length, beforeLegacy + 2);
    assert.equal(rec.events[beforeLegacy].type, 'invalidate');
    assert.equal(rec.events[beforeLegacy].reason, 'codec-mismatch');
    assert.equal(rec.events[beforeLegacy + 1].type, 'snapshot');
    assert.equal(rec.events[beforeLegacy + 1].reason, 'resnapshot');
    assert.equal(deltaFrames(rec).length, 0);

    // Commit 1 is applied and consumed; then same commitId with different
    // bytes/digest is delivered. Shared decide() reports commit-id-reuse and
    // the consumer refuses to apply it, invalidates, and re-reads the current
    // authorized full state from the producer.
    assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(deltaFrames(rec).length, 1);
    const afterFirstVersion = deltaFrames(rec)[0].basis.version;
    assert.deepEqual(deltaFrames(rec)[0].result, f.expectedAfterChange1A());
    const conflictWire = JSON.stringify({ ...f.change1Envelope(), revision: 11 });
    const beforeConflict = rec.events.length;
    env.emitFrame(conflictWire);
    env.scheduler.flushDeferred();
    const conflictEvents = rec.events.slice(beforeConflict);
    assert.equal(conflictEvents.length, 2);
    assert.equal(conflictEvents[0].type, 'invalidate');
    assert.equal(conflictEvents[0].reason, 'digest-conflict');
    assert.equal(conflictEvents[0].previous.revision, 10);
    assert.equal(conflictEvents[0].previous.version, afterFirstVersion);
    assert.equal(conflictEvents[1].type, 'snapshot');
    assert.equal(conflictEvents[1].reason, 'resnapshot');
    assert.equal(conflictEvents[1].snapshot.revision, 10);
    assert.deepEqual(conflictEvents[1].snapshot.result, f.expectedAfterChange1A());
    assert.equal(env.store.read(env.handles.A).revision, 10);
    assert.equal(env.store.read(env.handles.A).receipts.length, 1);
    // Legitimate next commit still resumes from the recovered baseline.
    assert.equal(env.applyAndEmit(f.change2Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(deltaFrames(rec).length, 2);
    assert.deepEqual(deltaFrames(rec)[1].result, f.expectedAfterChange2A());
    assert.deepEqual(rec.closed, []);
    handle.cancel();
  }
  // Receipt-integrity conflict: same digest/commitId but a corrupted receipt
  // identity observed in the baseline. The exact retransmitted wire must not
  // be accepted as a valid replay.
  {
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    assert.equal(env.apply(f.change1Wire()).status, 'applied');
    env.source.setTamper(receipts => receipts.map(receipt => ({
      ...receipt, receiptId: 'dr1:tampered-receipt'
    })));
    const rec = recorder();
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(rec.events.length, 1);
    assert.equal(rec.events[0].type, 'snapshot');
    assert.deepEqual(rec.events[0].snapshot.result, f.expectedAfterChange1A());
    env.emitFrame(f.change1Wire());
    env.scheduler.flushDeferred();
    assert.equal(rec.events.length, 3);
    assert.equal(rec.events[1].type, 'invalidate');
    assert.equal(rec.events[1].reason, 'receipt-conflict');
    assert.equal(rec.events[2].type, 'snapshot');
    assert.equal(rec.events[2].reason, 'resnapshot');
    assert.deepEqual(rec.events[2].snapshot.result, f.expectedAfterChange1A());
    assert.equal(deltaFrames(rec).length, 0);
    assert.equal(env.store.read(env.handles.A).receipts.length, 1);
    handle.cancel();
  }
});

function capturedScheduler(start = 1_000_000) {
  let now = start;
  const defers = [];
  const timers = [];
  return {
    defer(task) {
      const entry = { task, cancelled: false };
      defers.push(entry);
      return () => { entry.cancelled = true; };
    },
    timer(delay, task) {
      const entry = { task, cancelled: false, due: now + delay };
      timers.push(entry);
      return () => { entry.cancelled = true; };
    },
    clock: () => now,
    flushDeferred(runCancelled = false) {
      for (const entry of defers.splice(0)) {
        if (!entry.cancelled || runCancelled) entry.task();
      }
    },
    pendingDefers: () => defers.length,
    activeTimers: () => timers.filter(entry => !entry.cancelled).length,
    advance(ms) {
      now += ms;
      for (const entry of timers.filter(timer => !timer.cancelled && timer.due <= now)) {
        entry.cancelled = true;
        entry.task();
      }
    }
  };
}

test('slow-consumer queue overflow discards queued frames and publishes only fresh complete state; late callbacks are rejected', async t => {
  const scheduler = capturedScheduler();
  const env = await controlledEnv(t, { scheduler, delta: { maxQueue: 1 } });
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(rec.events.length, 1);
  // Two commits apply at the producer before the slow consumer drains the
  // first queued frame. The queue bound is exceeded on the second push, so
  // neither queued frame may be applied as a delta.
  assert.equal(env.apply(f.change1Wire()).status, 'applied');
  env.emitFrame(f.change1Wire());
  assert.equal(deltaFrames(rec).length, 0);
  assert.equal(env.apply(f.change2Wire()).status, 'applied');
  env.emitFrame(f.change2Wire());
  const afterOverflow = rec.events.map(event => event.type === 'invalidate' ? 'invalidate:' + event.reason : event.type);
  assert.deepEqual(afterOverflow, ['snapshot', 'invalidate:slow-consumer', 'snapshot']);
  assert.equal(rec.events[2].reason, 'resnapshot');
  assert.equal(rec.events[2].snapshot.revision, 12);
  assert.deepEqual(rec.events[2].snapshot.result, f.expectedAfterChange2A());
  assert.equal(deltaFrames(rec).length, 0, 'no half or queued old frame was published');
  assert.equal(live.state().kind, 'ready');
  assert.deepEqual(live.state().view, f.expectedAfterChange2A());
  // Simulate a broken scheduler invoking an already-cancelled late task. The
  // hub token/cancelled guard rejects it and no queued frame/event appears.
  scheduler.flushDeferred(true);
  assert.equal(rec.events.length, 3);
  // Late raw frame from before the refetch is a receipted replay and ignored.
  env.emitFrame(f.change1Wire());
  scheduler.flushDeferred();
  assert.equal(rec.events.length, 3);
  assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange2A());
  assert.equal(env.store.read(env.handles.A).receipts.length, 2);
  assert.deepEqual(rec.closed, []);
  handle.cancel();
  live.store.dispose();
});

test('revocation clears display immediately, drops queued frames, preserves durable receipts and never revives old handle/observer', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  const oldProducerHandle = env.store.openHandle('A').handle;
  assert.deepEqual(live.state().view, f.expectedBaselineA());
  // A frame is queued but not yet delivered when the subject is revoked.
  assert.equal(env.apply(f.change1Wire()).status, 'applied');
  env.emitFrame(f.change1Wire());
  assert.equal(rec.events.length, 1);
  assert.deepEqual(env.store.revoke('A'), { status: 'ok' });
  env.source.emit({ kind: 'revoked', subject: 'A' });
  assert.equal(handle.active(), false);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
  assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
  assert.equal(renderViewDeltaState(live.state()), 'revoked');
  // Late callback/frame cannot deliver the queued change or revive old screen.
  env.scheduler.flushDeferred();
  env.emitFrame(f.change1Wire());
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 1);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
  assert.equal(env.store.read(oldProducerHandle).status, 'unauthorized');
  assert.equal(env.store.apply(oldProducerHandle, f.change2Wire()).status, 'unauthorized');
  // The UI revocation of A does not stop the independent background store:
  // B's authorized handle commits the next change and its receipt persists.
  assert.equal(env.store.apply(env.handles.B, f.change2Wire()).status, 'applied');
  env.source.emit({ kind: 'frame', wire: f.change2Wire() });
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 1);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
  // Re-authorization creates a new handle/generation and a new baseline. The
  // old observer/handle and old view never resume or display old data.
  assert.deepEqual(env.store.grant('A'), { status: 'ok', generation: 3 });
  assert.equal(env.store.read(oldProducerHandle).status, 'unauthorized');
  const oldViewDenied = recorder();
  const deniedHandle = view.observeDelta(read, oldViewDenied.observer);
  assert.equal(deniedHandle.active(), false);
  assert.deepEqual(oldViewDenied.events, []);
  assert.equal(oldViewDenied.closed[0].reason, 'revoked');
  assert.deepEqual(await view.query(read), { status: 'unavailable' });
  assert.equal(handle.active(), false);
  const freshProducer = env.store.openHandle('A');
  assert.equal(freshProducer.status, 'ok');
  assert.notEqual(freshProducer.handle.handleId, oldProducerHandle.handleId);
  // Durable background obligation: the committed receipt/state remain
  // present and are visible as the fresh authorized baseline, independent of
  // the cancelled/overflowed UI observer.
  const durable = env.store.read(freshProducer.handle);
  assert.equal(durable.status, 'ok');
  assert.equal(durable.revision, 12);
  assert.equal(durable.receipts.length, 2);
  const freshView = env.consumer.openView('A');
  const fresh = recorder();
  const freshHandle = freshView.observeDelta(read, fresh.observer);
  assert.equal(freshHandle.active(), true);
  assert.notEqual(freshHandle.incarnation, handle.incarnation);
  assert.deepEqual(lastVisibleResult(fresh), f.expectedAfterChange2A());
  assert.equal(fresh.events[0].snapshot.revision, 12);
  assert.equal(fresh.events[0].incarnation, freshHandle.incarnation);
  assert.equal(rec.events.length, 1);
  freshHandle.cancel();
  live.store.dispose();
});

test('policy revocation closes old display on poll/frame and reauthorization needs a new view/incarnation', async t => {
  {
    const env = await managedEnv(t);
    const view = env.runtime.openView('A');
    const rec = recorder();
    const live = trackedStore(view, read);
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(env.store.apply(env.handleA, f.change1Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(deltaFrames(rec).length, 1);
    assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange1A());
    // Remove R-101 from A's trusted access policy and bump revision. The
    // existing view's bounded poll must recheck permission and clear display.
    env.access.setGrant('A', ['R-103']);
    const eventsBeforePoll = rec.events.length;
    env.scheduler.advance(500);
    assert.equal(handle.active(), false);
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
    assert.equal(rec.events.length, eventsBeforePoll);
    assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
    // Re-granting a row does not revive the old fenced view/handle.
    env.access.setGrant('A', ['R-101', 'R-103']);
    const retry = recorder();
    const denied = view.observeDelta(read, retry.observer);
    assert.equal(denied.active(), false);
    assert.deepEqual(retry.closed, [{ type: 'closed', incarnation: 0, reason: 'revoked' }]);
    assert.equal(handle.active(), false);
    // Fresh view gets a new incarnation and fresh full authorized baseline.
    const freshView = env.runtime.openView('A');
    const fresh = recorder();
    const freshHandle = freshView.observeDelta(read, fresh.observer);
    assert.equal(freshHandle.active(), true);
    assert.notEqual(freshHandle.incarnation, handle.incarnation);
    assert.deepEqual(lastVisibleResult(fresh), f.expectedAfterChange1A());
    assert.equal(fresh.events[0].reason, 'baseline');
    freshHandle.cancel();
    live.store.dispose();
  }
  {
    // Frame-time permission fence: revoke the visible row after the producer
    // committed a valid frame but before the consumer applies it.
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    const rec = recorder();
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(env.apply(f.change1Wire()).status, 'applied');
    env.access.setGrant('A', ['R-103']);
    env.emitFrame(f.change1Wire());
    env.scheduler.flushDeferred();
    assert.equal(handle.active(), false);
    assert.equal(deltaFrames(rec).length, 0);
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
    assert.equal(env.store.read(env.handles.A).receipts.length, 1);
  }
});

test('stream reset moves to a fresh epoch/handle baseline and ignores retired-epoch late frames', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  const oldHandle = env.handles.A;
  assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(deltaFrames(rec).length, 1);
  assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange1A());
  const epoch1Version = rec.events.at(-1).frame.basis.version;
  const reset = env.store.reset(f.epoch2Stream, f.epoch2BaselineWire());
  assert.equal(reset.status, 'ok');
  assert.equal(reset.revision, 3);
  assert.equal(reset.baselineGeneratedAt, f.viewDeltaT1);
  env.source.emit({ kind: 'reset' });
  assert.equal(handle.active(), true);
  const types = rec.events.map(event => event.type);
  assert.deepEqual(types, ['snapshot', 'delta', 'invalidate', 'snapshot']);
  const invalidation = rec.events[2];
  assert.equal(invalidation.reason, 'reset');
  assert.equal(invalidation.previous.version, epoch1Version);
  const baseline2 = rec.events[3];
  assert.equal(baseline2.reason, 'resnapshot');
  assert.equal(baseline2.incarnation, handle.incarnation);
  assert.equal(baseline2.snapshot.mode, 'delta');
  assert.equal(baseline2.snapshot.revision, 3);
  assert.notEqual(baseline2.snapshot.basis.version, epoch1Version);
  assert.deepEqual(baseline2.snapshot.result, f.expectedEpoch2A());
  assert.deepEqual(live.state().view, f.expectedEpoch2A());
  assert.equal(live.rendered(), 'R-101 Release preparation · 2026-12-30');
  // The old handle was revoked permanently by reset; the hub obtained a new
  // handle through fresh openHandle(), never reviving the old one.
  assert.equal(env.store.read(oldHandle).status, 'unauthorized');
  // Late frames from the retired epoch are rejected quietly and cannot
  // overwrite the epoch-2 baseline.
  const eventsAfterReset = rec.events.length;
  env.emitFrame(f.change2Wire());
  env.emitFrame(f.change1Wire());
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, eventsAfterReset);
  assert.deepEqual(lastVisibleResult(rec), f.expectedEpoch2A());
  assert.equal(live.state().revision, 3);
  assert.deepEqual(rec.closed, []);
  // New observers get new incarnation/epoch-2 baseline.
  const fresh = recorder();
  const freshHandle = env.consumer.openView('A').observeDelta(read, fresh.observer);
  assert.notEqual(freshHandle.incarnation, handle.incarnation);
  assert.equal(fresh.events[0].snapshot.revision, 3);
  assert.deepEqual(fresh.events[0].snapshot.result, f.expectedEpoch2A());
  handle.cancel();
  freshHandle.cancel();
  live.store.dispose();
});

test('unprovable mapping fails closed without partial publish; partial coverage maps to unknown quality/version', async t => {
  {
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    const rec = recorder();
    const live = trackedStore(view, read);
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(env.applyAndEmit(f.unmappableWire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(handle.active(), false);
    assert.equal(deltaFrames(rec).length, 0);
    assert.deepEqual(rec.events.map(event => event.type === 'invalidate' ? 'invalidate:' + event.reason : event.type),
      ['snapshot', 'invalidate:projection-unavailable']);
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'unavailable' }]);
    assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'unavailable' });
    // The producer's canonical state and receipt are still durable; only the
    // visible mapping was refused.
    const durable = env.store.read(env.handles.A);
    assert.equal(durable.status, 'ok');
    assert.equal(durable.revision, 8);
    assert.equal(durable.receipts.length, 1);
    live.store.dispose();
  }
  {
    const envPartial = await controlledEnv(t);
    const viewA = envPartial.consumer.openView('A');
    const recA = recorder();
    const handleA = viewA.observeDelta(read, recA.observer);
    assert.equal(envPartial.applyAndEmit(f.coveragePartialWire()).status, 'applied');
    envPartial.scheduler.flushDeferred();
    assert.equal(deltaFrames(recA).length, 1);
    const frame = deltaFrames(recA)[0];
    assert.equal(frame.baseRevision, 7);
    assert.equal(frame.revision, 8);
    assert.deepEqual(frame.result, f.expectedCoveragePartialA());
    assert.deepEqual(frame.quality, { coverage: 'unknown', limitations: ['coverage-unknown'] });
    assert.notEqual(frame.basis.version, recA.events[0].snapshot.basis.version);
    handleA.cancel();
  }
});

test('delta-absent observeDelta falls back to real #64 snapshot invalidation and polling with consistent complete results', async t => {
  // Invalidation fallback: no delta port configured at all.
  {
    const fallback = f.fallbackRequirementsSource();
    const access = f.viewDeltaAccess();
    const scheduler = manualScheduler();
    const runtime = createBackendRuntime({
      access: access.access,
      source: fallback.source,
      clock: scheduler.clock,
      snapshot: { scheduler, pollIntervalMs: 500, ttlMs: 30_000 }
    });
    assert.equal(runtime.start(), 'started');
    t.after(() => { runtime.close(); });
    const view = runtime.openView('A');
    const rec = recorder();
    const live = trackedStore(view, read);
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(handle.active(), true);
    assert.equal(rec.events.length, 1);
    assert.equal(rec.events[0].type, 'snapshot');
    assert.equal(rec.events[0].reason, 'fallback');
    assert.equal(rec.events[0].snapshot.mode, 'invalidation');
    assert.deepEqual(rec.events[0].snapshot.result, f.expectedBaselineA());
    assert.deepEqual(live.state().view, f.expectedBaselineA());
    assert.equal(live.state().source, 'fallback');
    assert.equal(live.state().mode, 'invalidation');
    assert.equal(live.rendered(), 'R-101 Release preparation · 2026-12-18');
    fallback.set(f.expectedAfterChange1A());
    scheduler.flushDeferred();
    assert.equal(rec.events.length, 3);
    assert.equal(rec.events[1].type, 'invalidate');
    assert.equal(rec.events[1].reason, 'changed');
    assert.equal(rec.events[2].type, 'snapshot');
    assert.equal(rec.events[2].reason, 'fallback');
    assert.deepEqual(rec.events[2].snapshot.result, f.expectedAfterChange1A());
    // The same visible result has the same deterministic visible version as a
    // real Delta frame (both use the shared view description).
    assert.match(rec.events[2].snapshot.basis.version, versionPattern);
    assert.equal(live.rendered(), 'R-101 Release preparation · 2026-12-20');
    handle.cancel();
    live.store.dispose();
  }
  // Polling fallback: real snapshot source with no watch transport uses
  // explicit bounded polling and converges to the same result.
  {
    const fallback = f.fallbackRequirementsSource();
    const access = f.viewDeltaAccess();
    const scheduler = manualScheduler();
    const noWatchSource = {
      listIds: fallback.source.listIds,
      find: fallback.source.find,
      cut: fallback.source.cut,
      head: fallback.source.head
    };
    const runtime = createBackendRuntime({
      access: access.access,
      source: noWatchSource,
      clock: scheduler.clock,
      snapshot: { scheduler, pollIntervalMs: 500, ttlMs: 30_000 }
    });
    assert.equal(runtime.start(), 'started');
    t.after(() => { runtime.close(); });
    const rec = recorder();
    const handle = runtime.openView('A').observeDelta(read, rec.observer);
    assert.equal(rec.events.length, 1);
    assert.equal(rec.events[0].reason, 'fallback');
    assert.equal(rec.events[0].snapshot.mode, 'polling');
    assert.deepEqual(rec.events[0].snapshot.result, f.expectedBaselineA());
    fallback.set(f.expectedAfterChange1A());
    assert.equal(rec.events.length, 1);
    scheduler.advance(500);
    assert.equal(rec.events.length, 3);
    assert.equal(rec.events[1].type, 'invalidate');
    assert.equal(rec.events[2].type, 'snapshot');
    assert.equal(rec.events[2].reason, 'fallback');
    assert.equal(rec.events[2].snapshot.mode, 'polling');
    assert.deepEqual(rec.events[2].snapshot.result, f.expectedAfterChange1A());
    handle.cancel();
  }
});

test('delta initial and midstream failures degrade to reusable snapshot fallback with consistent complete visible state', async t => {
  const fallback = f.fallbackRequirementsSource();
  const env = await controlledEnv(t, { fallback });
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  assert.deepEqual(live.state().view, f.expectedBaselineA());
  assert.equal(live.state().source, 'delta');
  // Break the delta source midstream, then let a committed frame arrive. The
  // live delta observer must close unavailable, not show a partial/new frame.
  env.source.setActive(false);
  assert.equal(env.apply(f.change1Wire()).status, 'applied');
  env.emitFrame(f.change1Wire());
  env.scheduler.flushDeferred();
  assert.equal(handle.active(), false);
  assert.equal(deltaFrames(rec).length, 0);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'unavailable' }]);
  assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'unavailable' });
  // Snapshot fallback is a real independent re-read of the current authorized
  // state: update its source to the committed post-change state and start a
  // new opt-in subscription. Delta initial open fails, so observeDelta
  // automatically falls back to the #64 snapshot lifecycle.
  fallback.set(f.expectedAfterChange1A());
  const fallbackRec = recorder();
  const fallbackView = env.consumer.openView('A');
  const fallbackHandle = fallbackView.observeDelta(read, fallbackRec.observer);
  const fallbackLive = trackedStore(fallbackView, read);
  assert.equal(fallbackHandle.active(), true);
  assert.equal(fallbackRec.events.length, 1);
  assert.equal(fallbackRec.events[0].type, 'snapshot');
  assert.equal(fallbackRec.events[0].reason, 'fallback');
  assert.equal(fallbackRec.events[0].snapshot.mode, 'invalidation');
  assert.deepEqual(fallbackRec.events[0].snapshot.result, f.expectedAfterChange1A());
  assert.deepEqual(fallbackLive.state().view, f.expectedAfterChange1A());
  assert.equal(fallbackLive.state().source, 'fallback');
  fallback.set(f.expectedAfterChange2A());
  env.scheduler.flushDeferred();
  assert.equal(fallbackRec.events.length, 3);
  assert.deepEqual(fallbackRec.events[2].snapshot.result, f.expectedAfterChange2A());
  assert.deepEqual(fallbackLive.state().view, f.expectedAfterChange2A());
  assert.equal(fallbackLive.rendered(), 'R-101 Release ready · 2026-12-22\nR-103 Pilot rollout · 2026-12-24');
  fallbackHandle.cancel();
  fallbackLive.store.dispose();
  live.store.dispose();
});

test('connectView delta honors disconnect/new incarnation and drops late old callbacks', async t => {
  const scheduler = manualScheduler();
  const peer = {};
  const env = await managedEnv(t, {
    scheduler,
    authorizePeer(candidate) {
      return candidate === peer
        ? { channel: 'delta-screen-A', subject: 'A', destination: 'screen', scope: 'demo' }
        : undefined;
    }
  });
  const connection = env.runtime.connectView(peer);
  assert.ok(connection);
  const rec = recorder();
  const handle = connection.observeDelta(read, rec.observer);
  assert.equal(handle.active(), true);
  assert.deepEqual(lastVisibleResult(rec), f.expectedBaselineA());
  assert.equal(env.store.apply(env.handleA, f.change1Wire()).status, 'applied');
  // The frame is queued but not yet delivered; disconnect cancels it.
  connection.disconnect();
  connection.disconnect();
  assert.equal(handle.active(), false);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'disconnected' }]);
  scheduler.flushDeferred();
  assert.equal(rec.events.length, 1);
  assert.deepEqual(await connection.query(read), { status: 'unavailable' });
  // New connection gets a new incarnation and fresh baseline at durable rev10.
  const freshConnection = env.runtime.connectView(peer);
  assert.ok(freshConnection);
  const freshRec = recorder();
  const freshHandle = freshConnection.observeDelta(read, freshRec.observer);
  assert.equal(freshHandle.active(), true);
  assert.notEqual(freshHandle.incarnation, handle.incarnation);
  assert.equal(freshRec.events.length, 1);
  assert.equal(freshRec.events[0].type, 'snapshot');
  assert.equal(freshRec.events[0].snapshot.revision, 10);
  assert.deepEqual(freshRec.events[0].snapshot.result, f.expectedAfterChange1A());
  assert.equal(freshRec.events[0].incarnation, freshHandle.incarnation);
  // Late callbacks/refresh from old handle are no-ops and never overwrite.
  scheduler.flushDeferred();
  handle.refresh();
  handle.cancel();
  assert.equal(rec.events.length, 1);
  assert.equal(freshRec.events.length, 1);
  freshHandle.cancel();
  freshConnection.disconnect();
});

test('authorization grant supersedes old generation: old observer is fenced and fresh view gets new baseline', async t => {
  const env = await managedEnv(t);
  const oldView = env.runtime.openView('A');
  const oldRec = recorder();
  const live = trackedStore(oldView, read);
  const oldHandle = oldView.observeDelta(read, oldRec.observer);
  assert.equal(env.store.apply(env.handleA, f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(deltaFrames(oldRec).length, 1);
  assert.deepEqual(lastVisibleResult(oldRec), f.expectedAfterChange1A());
  // A new grant increments authorization generation and revokes every prior
  // handle in the #60 store; the managed runtime fences the old observer.
  assert.deepEqual(env.store.grant('A'), { status: 'ok', generation: 2 });
  assert.equal(oldHandle.active(), false);
  assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'revoked' }]);
  assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
  assert.equal(env.store.read(env.handleA).status, 'unauthorized');
  assert.equal(env.store.apply(env.handleA, f.change2Wire()).status, 'unauthorized');
  const oldViewRetry = recorder();
  assert.equal(oldView.observeDelta(read, oldViewRetry.observer).active(), false);
  assert.equal(oldViewRetry.closed[0].reason, 'revoked');
  // A fresh view opens a brand-new handle under generation 2 and gets a fresh
  // authorized baseline (new incarnation) at the durable revision.
  const freshView = env.runtime.openView('A');
  const freshRec = recorder();
  const freshHandle = freshView.observeDelta(read, freshRec.observer);
  assert.equal(freshHandle.active(), true);
  assert.notEqual(freshHandle.incarnation, oldHandle.incarnation);
  assert.equal(freshRec.events.length, 1);
  assert.equal(freshRec.events[0].reason, 'baseline');
  assert.equal(freshRec.events[0].snapshot.revision, 10);
  assert.deepEqual(freshRec.events[0].snapshot.result, f.expectedAfterChange1A());
  const opened = env.store.openHandle('A');
  assert.equal(opened.status, 'ok');
  assert.equal(opened.handle.authGeneration, 2);
  const durable = env.store.read(opened.handle);
  assert.equal(durable.revision, 10);
  assert.equal(durable.receipts.length, 1);
  freshHandle.cancel();
  live.store.dispose();
});

test('runtime close fences old delta observers as generation-closed; reopened runtime resumes durable baseline', async t => {
  const scratch = scratchDir(t);
  const portsFor = scheduler => {
    const access = f.viewDeltaAccess();
    const fallback = f.fallbackRequirementsSource();
    return {
      access: access.access,
      source: fallback.source,
      clock: scheduler.clock,
      snapshot: { scheduler, pollIntervalMs: 500, ttlMs: 30_000 },
      delta: { scheduler, pollIntervalMs: 500, ttlMs: 30_000 }
    };
  };
  const schedulerOne = manualScheduler();
  const runtimeOne = createManagedBackendRuntime({
    deltaDatabasePath: scratch.path,
    ports: portsFor(schedulerOne)
  });
  let runtimeTwo;
  try {
    assert.equal(await runtimeOne.start(), 'started');
    const storeOne = runtimeOne.delta();
    assert.equal(storeOne.initialize(f.viewDeltaStream, f.baselineWire()).status, 'ok');
    assert.deepEqual(storeOne.grant('A'), { status: 'ok', generation: 1 });
    const producerHandle = storeOne.openHandle('A').handle;
    const oldView = runtimeOne.openView('A');
    const oldRec = recorder();
    const oldHandle = oldView.observeDelta(read, oldRec.observer);
    assert.equal(oldRec.events.length, 1);
    assert.equal(storeOne.apply(producerHandle, f.change1Wire()).status, 'applied');
    assert.ok(schedulerOne.pendingDeferred() >= 1);
    assert.equal(await runtimeOne.close(), 'closed');
    assert.equal(oldHandle.active(), false);
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'generation-closed' }]);
    assert.equal(oldRec.events.length, 1);
    assert.equal(schedulerOne.pendingDeferred(), 0);
    assert.equal(schedulerOne.pendingTimers(), 0);
    oldHandle.refresh();
    oldHandle.cancel();
    schedulerOne.flushDeferred();
    assert.equal(oldRec.events.length, 1);
    const retry = recorder();
    assert.equal(oldView.observeDelta(read, retry.observer).active(), false);
    assert.equal(retry.closed[0].reason, 'unavailable');
    assert.deepEqual(await oldView.query(read), { status: 'unavailable' });

    const schedulerTwo = manualScheduler();
    runtimeTwo = createManagedBackendRuntime({
      deltaDatabasePath: scratch.path,
      ports: portsFor(schedulerTwo)
    });
    assert.equal(await runtimeTwo.start(), 'started');
    const storeTwo = runtimeTwo.delta();
    assert.equal(storeTwo.initialize(f.viewDeltaStream, f.baselineWire()).status, 'already-initialized');
    const freshView = runtimeTwo.openView('A');
    const freshRec = recorder();
    const freshHandle = freshView.observeDelta(read, freshRec.observer);
    assert.equal(freshHandle.active(), true);
    assert.notEqual(freshHandle.incarnation, oldHandle.incarnation);
    assert.equal(freshRec.events.length, 1);
    assert.equal(freshRec.events[0].reason, 'baseline');
    assert.equal(freshRec.events[0].snapshot.revision, 10);
    assert.deepEqual(freshRec.events[0].snapshot.result, f.expectedAfterChange1A());
    // Durable receipt/state survive restart; the new generation can continue.
    const producerTwo = storeTwo.openHandle('A');
    assert.equal(producerTwo.status, 'ok');
    assert.equal(producerTwo.handle.authGeneration, 1);
    assert.equal(storeTwo.read(producerTwo.handle).receipts.length, 1);
    assert.equal(storeTwo.apply(producerTwo.handle, f.change2Wire()).status, 'applied');
    schedulerTwo.flushDeferred();
    assert.equal(deltaFrames(freshRec).length, 1);
    assert.equal(deltaFrames(freshRec)[0].baseRevision, 10);
    assert.equal(deltaFrames(freshRec)[0].revision, 12);
    assert.deepEqual(deltaFrames(freshRec)[0].result, f.expectedAfterChange2A());
    freshHandle.cancel();
  } finally {
    try { await runtimeOne.close(); } catch { /* Already closed. */ }
    try { if (runtimeTwo) await runtimeTwo.close(); } catch { /* Already closed. */ }
    scratch.cleanup();
  }
});

test('commit in the watch-registration/baseline window is included once; no lost wake or duplicate event', async t => {
  const env = await controlledEnv(t);
  env.source.setOnWatch(() => {
    // Commit and notify while the observer is registered but before its
    // baseline lease is opened/read. The frame is queued; baseline must read
    // the committed state and the queued raw frame must become an exact replay
    // (no second event, no lost wake).
    const applied = env.apply(f.change1Wire());
    assert.equal(applied.status, 'applied');
    env.emitFrame(f.change1Wire());
  });
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(handle.active(), true);
  assert.equal(rec.events.length, 1);
  assert.equal(rec.events[0].type, 'snapshot');
  assert.equal(rec.events[0].reason, 'baseline');
  assert.equal(rec.events[0].snapshot.revision, 10);
  assert.deepEqual(rec.events[0].snapshot.result, f.expectedAfterChange1A());
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 1, 'the queued same-commit frame is an ignored exact replay');
  assert.equal(deltaFrames(rec).length, 0);
  assert.deepEqual(live.state().view, f.expectedAfterChange1A());
  // The observer continues from its rev10 baseline normally.
  assert.equal(env.applyAndEmit(f.change2Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(deltaFrames(rec).length, 1);
  assert.equal(deltaFrames(rec)[0].baseRevision, 10);
  assert.equal(deltaFrames(rec)[0].revision, 12);
  assert.deepEqual(deltaFrames(rec)[0].result, f.expectedAfterChange2A());
  handle.cancel();
  live.store.dispose();
});

test('lost wake is recovered by bounded polling with a fresh full resnapshot; hidden-only recovery stays silent', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  const baselineVersion = rec.events[0].snapshot.basis.version;
  // Producer commits change1 but the wake/frame notification is lost.
  assert.equal(env.apply(f.change1Wire()).status, 'applied');
  env.source.dropNext(1);
  assert.equal(env.emitFrame(f.change1Wire()), false);
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, 1);
  assert.deepEqual(live.state().view, f.expectedBaselineA());
  // Bounded poll notices the durable revision is ahead of the local canonical
  // revision, stops stale live updates, and emits only a fresh full snapshot.
  env.scheduler.advance(500);
  assert.equal(rec.events.length, 3);
  assert.equal(rec.events[1].type, 'invalidate');
  assert.equal(rec.events[1].reason, 'changed');
  assert.equal(rec.events[1].previous.version, baselineVersion);
  assert.equal(rec.events[2].type, 'snapshot');
  assert.equal(rec.events[2].reason, 'resnapshot');
  assert.equal(rec.events[2].snapshot.revision, 10);
  assert.deepEqual(rec.events[2].snapshot.result, f.expectedAfterChange1A());
  assert.equal(deltaFrames(rec).length, 0);
  assert.deepEqual(live.state().view, f.expectedAfterChange1A());
  // A poll with no change must not emit any event (no spurious invalidation
  // state left behind by the previous poll-detected visible change).
  env.scheduler.advance(500);
  assert.equal(rec.events.length, 3);
  // Legitimate frame continues as a delta from recovered canonical rev10.
  assert.equal(env.applyAndEmit(f.change2Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  const afterSecond = rec.events.length;
  assert.equal(deltaFrames(rec).length, 1);
  assert.equal(deltaFrames(rec)[0].baseRevision, 10);
  assert.equal(deltaFrames(rec)[0].revision, 12);
  assert.deepEqual(deltaFrames(rec)[0].result, f.expectedAfterChange2A());
  const versionAfter2 = deltaFrames(rec)[0].basis.version;
  // Hidden-only commit with another lost wake: canonical revision advances,
  // but polling silently syncs and never bumps visible version or emits.
  assert.equal(env.apply(f.hiddenChangeWire()).status, 'applied');
  env.source.dropNext(1);
  assert.equal(env.emitFrame(f.hiddenChangeWire()), false);
  env.scheduler.flushDeferred();
  assert.equal(rec.events.length, afterSecond);
  env.scheduler.advance(500);
  assert.equal(rec.events.length, afterSecond);
  assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange2A());
  assert.equal(deltaFrames(rec)[0].basis.version, versionAfter2);
  // A later visible commit with dropped wake again polls to a fresh snapshot.
  assert.equal(env.apply(f.change1Wire()).status, 'replayed');
  // Store is at rev13; poll has synced canonical rev13 locally. Emit nothing.
  env.scheduler.advance(500);
  assert.equal(rec.events.length, afterSecond);
  assert.deepEqual(rec.closed, []);
  handle.cancel();
  live.store.dispose();
});

test('observer failure is isolated, cancellation releases callbacks/resources, and invalid requests fail closed', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const failing = recorder({ throwOnEvent: event => event.type === 'delta' });
  const healthy = recorder();
  const failingHandle = view.observeDelta(read, failing.observer);
  const healthyHandle = view.observeDelta(read, healthy.observer);
  assert.equal(failing.events.length, 1);
  assert.equal(healthy.events.length, 1);
  assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(failingHandle.active(), false);
  assert.equal(failing.events.length, 2);
  assert.equal(failing.events[1].type, 'delta');
  assert.deepEqual(failing.closed, [{ type: 'closed', incarnation: failingHandle.incarnation, reason: 'error' }]);
  assert.equal(healthyHandle.active(), true);
  assert.equal(healthy.events.length, 2);
  assert.deepEqual(deltaFrames(healthy)[0].result, f.expectedAfterChange1A());
  // Explicitly cancel releases only that observer; the healthy one continues.
  healthyHandle.cancel();
  assert.equal(healthyHandle.active(), false);
  healthyHandle.refresh();
  assert.equal(env.applyAndEmit(f.change1Wire(), 'A').status, 'replayed');
  assert.equal(env.applyAndEmit(f.change2Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(healthy.events.length, 2);
  assert.equal(healthy.closed.length, 0);
  const readBack = env.store.read(env.handles.A);
  assert.equal(readBack.status, 'ok');
  assert.equal(readBack.revision, 12);
  assert.equal(readBack.receipts.length, 2);
  // New independent observer gets fresh complete baseline (rev12) and works.
  const freshRec = recorder();
  const freshHandle = view.observeDelta(read, freshRec.observer);
  assert.equal(freshHandle.active(), true);
  assert.equal(freshRec.events[0].snapshot.revision, 12);
  assert.deepEqual(freshRec.events[0].snapshot.result, f.expectedAfterChange2A());
  freshHandle.cancel();
  // Invalid observer / requests fail closed without falling back incorrectly.
  assert.throws(() => view.observeDelta(read, {}), /requires onEvent/);
  const invalid = recorder();
  const invalidHandle = view.observeDelta({ ...read, pageSize: 2 }, invalid.observer);
  assert.equal(invalidHandle.active(), false);
  assert.deepEqual(invalid.events, []);
  assert.equal(invalid.closed[0].reason, 'invalid-request');
  const unsupported = recorder();
  const unsupportedHandle = view.observeDelta({ capability: 'requirements.write' }, unsupported.observer);
  assert.equal(unsupportedHandle.active(), false);
  assert.deepEqual(unsupported.events, []);
  assert.equal(unsupported.closed[0].reason, 'unsupported');
  // Legacy query and default snapshot observe remain untouched on old paths.
  const baselineQuery = await view.query(read);
  assert.deepEqual(baselineQuery, f.expectedBaselineA());
  const legacy = recorder();
  const legacyHandle = view.observe(read, legacy.observer);
  // #64 snapshot source reads the fallback fixture (baseline), not Delta.
  assert.equal(legacyHandle.active(), true);
  assert.equal(legacy.events[0].type, 'snapshot');
  assert.equal(legacy.events[0].snapshot.mode, 'invalidation');
  assert.deepEqual(legacy.events[0].snapshot.result, f.expectedBaselineA());
  legacyHandle.cancel();
  assert.equal(env.source.listenerCount(), 0);
});

test('F1 P1a/P1d: client-level permanent fence blocks never-created sibling hub and old ViewClient after re-grant', async t => {
  const env = await managedEnv(t);
  const oldView = env.runtime.openView('A');
  const oldRec = recorder();
  const live = trackedStore(oldView, read);
  const oldHandle = oldView.observeDelta(read, oldRec.observer);
  assert.equal(oldHandle.active(), true);
  assert.deepEqual(live.state().view, f.expectedBaselineA());
  assert.equal(env.store.revoke('A').status, 'ok');
  assert.equal(oldHandle.active(), false);
  assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'revoked' }]);
  assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
  // P1a: the sibling Snapshot hub was never created. The old ViewClient must
  // reject observe(read) immediately instead of lazily creating a fresh hub.
  const sibling = recorder();
  const siblingHandle = oldView.observe(read, sibling.observer);
  assert.equal(siblingHandle.active(), false);
  assert.equal(siblingHandle.incarnation, 0);
  assert.deepEqual(sibling.events, []);
  assert.deepEqual(sibling.closed, [{ type: 'closed', incarnation: 0, reason: 'revoked' }]);
  assert.deepEqual(await oldView.query(read), { status: 'unavailable' });
  const retryDelta = recorder();
  const retryDeltaHandle = oldView.observeDelta(read, retryDelta.observer);
  assert.equal(retryDeltaHandle.active(), false);
  assert.deepEqual(retryDelta.events, []);
  assert.equal(retryDelta.closed[0].reason, 'revoked');
  // P1d: re-authorize before touching the old ViewClient again. The old
  // ViewClient remains permanently fenced on BOTH APIs and query.
  const regrant = env.store.grant('A');
  assert.equal(regrant.status, 'ok');
  assert.equal(regrant.generation, 3);
  const afterGrantDelta = recorder();
  const afterGrantDeltaHandle = oldView.observeDelta(read, afterGrantDelta.observer);
  assert.equal(afterGrantDeltaHandle.active(), false);
  assert.deepEqual(afterGrantDelta.events, []);
  assert.equal(afterGrantDelta.closed[0].reason, 'revoked');
  const afterGrantSnapshot = recorder();
  const afterGrantSnapshotHandle = oldView.observe(read, afterGrantSnapshot.observer);
  assert.equal(afterGrantSnapshotHandle.active(), false);
  assert.deepEqual(afterGrantSnapshot.events, []);
  assert.equal(afterGrantSnapshot.closed[0].reason, 'revoked');
  assert.deepEqual(await oldView.query(read), { status: 'unavailable' });
  assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
  // Only a brand-new ViewClient/handle/incarnation gets the fresh baseline.
  const freshView = env.runtime.openView('A');
  const freshRec = recorder();
  const freshHandle = freshView.observeDelta(read, freshRec.observer);
  assert.equal(freshHandle.active(), true);
  assert.notEqual(freshHandle.incarnation, oldHandle.incarnation);
  assert.equal(freshRec.events.length, 1);
  assert.equal(freshRec.events[0].reason, 'baseline');
  assert.deepEqual(freshRec.events[0].snapshot.result, f.expectedBaselineA());
  freshHandle.cancel();
  live.store.dispose();
});

test('F1 P1c: snapshot-detected policy revocation fences old ViewClient across both hubs; no later delta revives old view', async t => {
  {
    const env = await managedEnv(t);
    const oldView = env.runtime.openView('A');
    const snapRec = recorder();
    const snapHandle = oldView.observe(read, snapRec.observer);
    assert.equal(snapHandle.active(), true);
    assert.deepEqual(lastVisibleResult(snapRec), f.expectedBaselineA());
    // Only the Snapshot hub exists so far. Remove R-101 from the policy and
    // let the bounded Snapshot poll detect revocation.
    env.access.setGrant('A', ['R-103']);
    env.scheduler.advance(500);
    assert.equal(snapHandle.active(), false);
    assert.deepEqual(snapRec.closed, [{ type: 'closed', incarnation: snapHandle.incarnation, reason: 'revoked' }]);
    assert.equal(snapRec.events.length, 1);
    // Old ViewClient must not lazily create the delta hub/serve empty or later
    // re-granted data.
    const lateDelta = recorder();
    const lateDeltaHandle = oldView.observeDelta(read, lateDelta.observer);
    assert.equal(lateDeltaHandle.active(), false);
    assert.deepEqual(lateDelta.events, []);
    assert.equal(lateDelta.closed[0].reason, 'revoked');
    const lateSnapshot = recorder();
    assert.equal(oldView.observe(read, lateSnapshot.observer).active(), false);
    assert.deepEqual(lateSnapshot.events, []);
    assert.equal(lateSnapshot.closed[0].reason, 'revoked');
    env.access.setGrant('A', ['R-101', 'R-103']);
    env.scheduler.advance(500);
    assert.deepEqual(lateDelta.events, []);
    assert.deepEqual(lateSnapshot.events, []);
    assert.deepEqual(await oldView.query(read), { status: 'unavailable' });
    // A new ViewClient under fresh authorization works with a new incarnation.
    const freshRec = recorder();
    const freshHandle = env.runtime.openView('A').observeDelta(read, freshRec.observer);
    assert.equal(freshHandle.active(), true);
    assert.notEqual(freshHandle.incarnation, snapHandle.incarnation);
    assert.deepEqual(lastVisibleResult(freshRec), f.expectedBaselineA());
    freshHandle.cancel();
  }
  {
    // Both hubs already exist on the same old ViewClient: a terminal fence
    // from either must close the sibling observer as well.
    const env = await managedEnv(t);
    const oldView = env.runtime.openView('A');
    const snapRec = recorder();
    const deltaRec = recorder();
    const snapHandle = oldView.observe(read, snapRec.observer);
    const deltaHandle = oldView.observeDelta(read, deltaRec.observer);
    const live = trackedStore(oldView, read);
    assert.equal(snapHandle.active(), true);
    assert.equal(deltaHandle.active(), true);
    env.access.setGrant('A', ['R-103']);
    env.scheduler.advance(500);
    assert.equal(snapHandle.active(), false);
    assert.equal(deltaHandle.active(), false);
    assert.equal(snapRec.closed[0].reason, 'revoked');
    assert.equal(deltaRec.closed[0].reason, 'revoked');
    assert.equal(deltaRec.events.length, 1);
    assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
    const replay = recorder();
    assert.equal(oldView.observeDelta(read, replay.observer).active(), false);
    assert.equal(oldView.observe(read, replay.observer).active(), false);
    assert.deepEqual(replay.events, []);
    assert.deepEqual(await oldView.query(read), { status: 'unavailable' });
    live.store.dispose();
  }
});

test('F2 P5: revoked or missing #60 grant blocks new ViewClient observeDelta/Snapshot/query without old fallback picture', async t => {
  {
    const env = await managedEnv(t);
    // A fallback Snapshot source is configured and would return R-101@12-18 if
    // the revoked delta binding were allowed to degrade into it.
    const oldView = env.runtime.openView('A');
    const oldRec = recorder();
    const oldHandle = oldView.observeDelta(read, oldRec.observer);
    const snapOnlyView = env.runtime.openView('A');
    const snapOnlyRec = recorder();
    const snapOnlyHandle = snapOnlyView.observe(read, snapOnlyRec.observer);
    assert.equal(oldHandle.active(), true);
    assert.equal(snapOnlyHandle.active(), true);
    assert.deepEqual(lastVisibleResult(snapOnlyRec), f.expectedBaselineA());
    assert.equal(env.store.revoke('A').status, 'ok');
    assert.equal(oldHandle.active(), false);
    assert.deepEqual(oldRec.closed, [{ type: 'closed', incarnation: oldHandle.incarnation, reason: 'revoked' }]);
    // A snapshot-only old ViewClient on the same managed assembly is fenced
    // immediately by the trusted authorization watch (no poll delay needed).
    assert.equal(snapOnlyHandle.active(), false);
    assert.deepEqual(snapOnlyRec.closed, [{ type: 'closed', incarnation: snapOnlyHandle.incarnation, reason: 'revoked' }]);
    assert.equal(snapOnlyRec.events.length, 1);
    assert.equal(snapOnlyView.observeDelta(read, recorder().observer).active(), false);
    const newView = env.runtime.openView('A');
    const newRec = recorder();
    const newHandle = newView.observeDelta(read, newRec.observer);
    assert.equal(newHandle.active(), false);
    assert.deepEqual(newRec.events, []);
    assert.equal(newRec.closed.length, 1);
    assert.equal(newRec.closed[0].reason, 'revoked');
    // createViewDeltaStore must be cleared unavailable, never ready/complete
    // or rendering the old fallback picture.
    const oldFallbackStore = trackedStore(env.runtime.openView('A'), read);
    assert.deepEqual(oldFallbackStore.state(), { kind: 'unavailable', reason: 'revoked' });
    assert.equal(renderViewDeltaState(oldFallbackStore.state()), 'revoked');
    assert.equal(oldFallbackStore.states.length, 0);
    assert.equal(oldFallbackStore.rendered().includes('R-101 Release preparation'), false);
    assert.equal(oldFallbackStore.rendered().includes('2026-12-18'), false);
    oldFallbackStore.store.dispose();
    // Legacy Snapshot observe and query on brand-new ViewClients also fail
    // closed under the managed Delta subject guard.
    const snapView = env.runtime.openView('A');
    const snapRec = recorder();
    const snapHandle = snapView.observe(read, snapRec.observer);
    assert.equal(snapHandle.active(), false);
    assert.deepEqual(snapRec.events, []);
    assert.equal(snapRec.closed[0].reason, 'revoked');
    assert.deepEqual(await env.runtime.openView('A').query(read), { status: 'unavailable' });
    // Granting A again must not revive the ViewClients already fenced.
    assert.equal(env.store.grant('A').status, 'ok');
    const staleDelta = recorder();
    assert.equal(newView.observeDelta(read, staleDelta.observer).active(), false);
    assert.equal(staleDelta.closed[0].reason, 'revoked');
    const staleSnap = recorder();
    assert.equal(newView.observe(read, staleSnap.observer).active(), false);
    assert.equal(staleSnap.closed[0].reason, 'revoked');
    assert.deepEqual(await newView.query(read), { status: 'unavailable' });
    // A brand-new ViewClient gets the fresh baseline.
    const fresh = recorder();
    const freshHandle = env.runtime.openView('A').observeDelta(read, fresh.observer);
    assert.equal(freshHandle.active(), true);
    assert.deepEqual(fresh.events[0].snapshot.result, f.expectedBaselineA());
    assert.equal(fresh.events[0].reason, 'baseline');
    freshHandle.cancel();
  }
  {
    // Stream initialized but the subject has no grant at all: not a fallback
    // condition either.
    const scratch = scratchDir(t);
    const scheduler = manualScheduler();
    const access = f.viewDeltaAccess();
    const fallback = f.fallbackRequirementsSource();
    const runtime = createManagedBackendRuntime({
      deltaDatabasePath: scratch.path,
      ports: {
        access: access.access,
        source: fallback.source,
        clock: scheduler.clock,
        snapshot: { scheduler, pollIntervalMs: 500, ttlMs: 30_000 },
        delta: { scheduler, pollIntervalMs: 500, ttlMs: 30_000 }
      }
    });
    t.after(async () => {
      try { await runtime.close(); } finally { scratch.cleanup(); }
    });
    assert.equal(await runtime.start(), 'started');
    const store = runtime.delta();
    assert.equal(store.initialize(f.viewDeltaStream, f.baselineWire()).status, 'ok');
    const deniedView = runtime.openView('A');
    const deniedRec = recorder();
    const deniedHandle = deniedView.observeDelta(read, deniedRec.observer);
    assert.equal(deniedHandle.active(), false);
    assert.deepEqual(deniedRec.events, []);
    assert.equal(deniedRec.closed[0].reason, 'revoked');
    const deniedSnap = recorder();
    const deniedSnapHandle = runtime.openView('A').observe(read, deniedSnap.observer);
    assert.equal(deniedSnapHandle.active(), false);
    assert.deepEqual(deniedSnap.events, []);
    assert.equal(deniedSnap.closed[0].reason, 'revoked');
    assert.deepEqual(await runtime.openView('A').query(read), { status: 'unavailable' });
    assert.deepEqual(store.grant('A'), { status: 'ok', generation: 1 });
    // Already-fenced old ViewClient stays dead; fresh one gets baseline.
    const oldRetry = recorder();
    assert.equal(deniedView.observeDelta(read, oldRetry.observer).active(), false);
    assert.equal(oldRetry.closed[0].reason, 'revoked');
    const fresh = recorder();
    const freshHandle = runtime.openView('A').observeDelta(read, fresh.observer);
    assert.equal(freshHandle.active(), true);
    assert.deepEqual(fresh.events[0].snapshot.result, f.expectedBaselineA());
    freshHandle.cancel();
  }
});

test('F3: v1 mapping accepts only kind:date; all equivalent instant forms fail closed consistently without guessing a date', async t => {
  for (const value of f.instantPlanValues) {
    const env = await controlledEnv(t, { fallback: false, baselineWire: f.instantBaselineWire(value) });
    const view = env.consumer.openView('A');
    const rec = recorder();
    const live = trackedStore(view, read);
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(handle.active(), false, value);
    assert.deepEqual(rec.events, [], value);
    assert.equal(rec.closed.length, 1, value);
    assert.equal(rec.closed[0].reason, 'unavailable', value);
    assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'unavailable' }, value);
    assert.equal(live.states.length, 0, value);
    live.store.dispose();
    // The canonical Snapshot is genuinely schema/semantics-valid and stored;
    // only the plannedDate mapping refuses instant guessing.
    const durable = env.store.read(env.handles.A);
    assert.equal(durable.status, 'ok', value);
    assert.equal(durable.snapshot.revision, 7, value);
    const plan = durable.snapshot.entities.find(entity => entity.ref.id === 'R-101-plan-1');
    assert.equal(plan.data.next.kind, 'instant', value);
    assert.equal(plan.data.next.value, value, value);
  }
  // Midstream date -> instant change is a valid canonical batch but mapping is
  // no longer provable: no delta/partial state is published and the old date
  // is not reused.
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(handle.active(), true);
  assert.deepEqual(lastVisibleResult(rec), f.expectedBaselineA());
  const instantWire = f.instantChangeWire('2026-12-19T00:30:00+08:00');
  assert.equal(env.applyAndEmit(instantWire).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(handle.active(), false);
  assert.equal(deltaFrames(rec).length, 0);
  assert.deepEqual(rec.events.map(event =>
    event.type === 'invalidate' ? 'invalidate:' + event.reason : event.type
  ), ['snapshot', 'invalidate:projection-unavailable']);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'unavailable' }]);
  const durable = env.store.read(env.handles.A);
  assert.equal(durable.status, 'ok');
  assert.equal(durable.revision, 10);
  assert.equal(durable.receipts.length, 1);
});

test('F4: frame path revalidates authorization revision before decode and final commit; change/missing/throw never publishes delta', async t => {
  // P2: revision bumps after baseline without changing mayRead. The queued
  // Change1 frame must not be published as delta from the old revision; it is
  // re-confirmed as a fresh complete Snapshot under the new revision.
  {
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    const rec = recorder();
    const live = trackedStore(view, read);
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(rec.events.length, 1);
    assert.equal(env.access.bumpRevision(), 2);
    assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(handle.active(), true);
    assert.equal(deltaFrames(rec).length, 0, 'no delta under stale confirmed revision');
    assert.deepEqual(rec.events.map(event =>
      event.type === 'invalidate' ? 'invalidate:' + event.reason : event.type === 'snapshot' ? 'snapshot:' + event.reason : event.type
    ), ['snapshot:baseline', 'invalidate:refresh', 'snapshot:resnapshot']);
    assert.equal(rec.events[1].previous.revision, 7);
    assert.equal(rec.events[2].snapshot.revision, 10);
    assert.deepEqual(rec.events[2].snapshot.result, f.expectedAfterChange1A());
    assert.deepEqual(live.state().view, f.expectedAfterChange1A());
    // The new confirmed revision permits subsequent deltas.
    assert.equal(env.applyAndEmit(f.change2Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(deltaFrames(rec).length, 1);
    assert.equal(deltaFrames(rec)[0].baseRevision, 10);
    assert.equal(deltaFrames(rec)[0].revision, 12);
    assert.deepEqual(deltaFrames(rec)[0].result, f.expectedAfterChange2A());
    handle.cancel();
    live.store.dispose();
  }
  // Revision hook throws at frame time: fail closed unavailable, no delta.
  {
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    const rec = recorder();
    const handle = view.observeDelta(read, rec.observer);
    env.access.access.contextRevision = () => { throw new Error('synthetic revision failure'); };
    assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(handle.active(), false);
    assert.equal(deltaFrames(rec).length, 0);
    assert.equal(rec.events.length, 1);
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'unavailable' }]);
    assert.equal(env.store.read(env.handles.A).receipts.length, 1);
  }
  // Revision hook becomes undefined: fail closed unavailable, no delta.
  {
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    const rec = recorder();
    const handle = view.observeDelta(read, rec.observer);
    env.access.access.contextRevision = () => undefined;
    assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(handle.active(), false);
    assert.equal(deltaFrames(rec).length, 0);
    assert.equal(rec.events.length, 1);
    assert.equal(rec.closed[0].reason, 'unavailable');
  }
  // Revision changes between the pre-decode read and the final commit read:
  // the candidate frame is not committed; a fresh baseline is re-confirmed.
  {
    const env = await controlledEnv(t);
    const view = env.consumer.openView('A');
    const rec = recorder();
    const handle = view.observeDelta(read, rec.observer);
    let calls = 0;
    env.access.access.contextRevision = () => {
      calls += 1;
      return calls === 1 ? 1 : 2;
    };
    assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(handle.active(), true);
    assert.equal(calls >= 2, true);
    assert.equal(deltaFrames(rec).length, 0);
    assert.deepEqual(rec.events.map(event =>
      event.type === 'invalidate' ? 'invalidate:' + event.reason : event.type === 'snapshot' ? 'snapshot:' + event.reason : event.type
    ), ['snapshot:baseline', 'invalidate:refresh', 'snapshot:resnapshot']);
    assert.deepEqual(rec.events[2].snapshot.result, f.expectedAfterChange1A());
    // Subsequent frame under stable revision 2 applies normally.
    env.access.access.contextRevision = () => 2;
    assert.equal(env.applyAndEmit(f.change2Wire()).status, 'applied');
    env.scheduler.flushDeferred();
    assert.equal(deltaFrames(rec).length, 1);
    assert.equal(deltaFrames(rec)[0].revision, 12);
    assert.deepEqual(deltaFrames(rec)[0].result, f.expectedAfterChange2A());
    handle.cancel();
  }
});

test('F5: reset notification lost but detected by poll closes old observer fail-closed; fresh observe gets epoch-2 baseline', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  const handle = view.observeDelta(read, rec.observer);
  const oldProducerHandle = env.handles.A;
  assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(deltaFrames(rec).length, 1);
  assert.deepEqual(lastVisibleResult(rec), f.expectedAfterChange1A());
  const eventsBeforeReset = rec.events.length;
  assert.equal(env.store.reset(f.epoch2Stream, f.epoch2BaselineWire()).status, 'ok');
  // Deliberately do not emit the reset notification; only the bounded poll can
  // discover that the old handle/epoch is gone.
  env.scheduler.advance(500);
  assert.equal(handle.active(), false);
  assert.equal(rec.events.length, eventsBeforeReset, 'no stale frame or snapshot from old epoch');
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
  assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
  assert.equal(env.store.read(oldProducerHandle).status, 'unauthorized');
  assert.deepEqual(await view.query(read), { status: 'unavailable' });
  // The old ViewClient/hub is permanently fenced; a fresh observe obtains a
  // new handle and the authorized epoch-2 baseline.
  const oldRetry = recorder();
  assert.equal(view.observeDelta(read, oldRetry.observer).active(), false);
  assert.equal(oldRetry.closed[0].reason, 'revoked');
  const freshRec = recorder();
  const freshHandle = env.consumer.openView('A').observeDelta(read, freshRec.observer);
  assert.equal(freshHandle.active(), true);
  assert.notEqual(freshHandle.incarnation, handle.incarnation);
  assert.equal(freshRec.events.length, 1);
  assert.equal(freshRec.events[0].reason, 'baseline');
  assert.equal(freshRec.events[0].snapshot.revision, 3);
  assert.deepEqual(freshRec.events[0].snapshot.result, f.expectedEpoch2A());
  freshHandle.cancel();
  live.store.dispose();
});

test('client delta store hardening ignores mismatched incarnation/sequence and late events after close or dispose', async () => {
  let observer;
  let active = true;
  const fakeView = {
    async query() { return { status: 'unavailable' }; },
    onClose() { return () => {}; },
    observeDelta(_request, candidate) {
      observer = candidate;
      active = true;
      const baseline = {
        status: 'ok',
        basis: { query: 'requirements.read:*', basis: 'sb1:0000000000000000:7', version: 'vs1:0000000000000000', incarnation: 7 },
        quality: { coverage: 'complete', limitations: [] },
        mode: 'delta',
        projection,
        freshness: { pollIntervalMs: 500, maxStalenessMs: 500 },
        revision: 7,
        result: f.expectedBaselineA()
      };
      candidate.onEvent({ type: 'snapshot', sequence: 1, incarnation: 7, reason: 'baseline', snapshot: baseline });
      return {
        incarnation: 7,
        refresh() {},
        cancel() { active = false; },
        active: () => active
      };
    }
  };
  const store = createViewDeltaStore(fakeView, read);
  assert.equal(store.getSnapshot().kind, 'ready');
  assert.deepEqual(store.getSnapshot().view, f.expectedBaselineA());
  let notifications = 0;
  const unsubscribe = store.subscribe(() => { notifications += 1; });
  const frame = (revision, baseRevision, version, result, commitId) => ({
    type: 'delta',
    sequence: 2,
    incarnation: 7,
    frame: {
      status: 'ok',
      basis: { query: 'requirements.read:*', basis: 'sb1:0000000000000000:7', version, incarnation: 7 },
      quality: { coverage: 'complete', limitations: [] },
      projection,
      freshness: { pollIntervalMs: 500, maxStalenessMs: 500 },
      result,
      baseRevision,
      revision,
      commitId,
      receiptId: 'dr1:test',
      digest: 'sha256:test'
    }
  });
  // Duplicate sequence and wrong incarnation are rejected before publishing.
  const duplicateSequence = frame(10, 7, 'vs1:1111111111111111', f.expectedAfterChange1A(), 'dup-seq');
  duplicateSequence.sequence = 1;
  observer.onEvent(duplicateSequence);
  assert.equal(notifications, 0);
  const wrongIncarnation = frame(10, 7, 'vs1:2222222222222222', f.expectedAfterChange1A(), 'wrong-inc');
  wrongIncarnation.incarnation = 8;
  observer.onEvent(wrongIncarnation);
  assert.equal(notifications, 0);
  assert.deepEqual(store.getSnapshot().view, f.expectedBaselineA());
  // A valid increasing frame updates atomically.
  observer.onEvent(frame(10, 7, 'vs1:c017d0afd065796b', f.expectedAfterChange1A(), 'view-commit-1'));
  assert.equal(notifications, 1);
  assert.equal(store.getSnapshot().kind, 'ready');
  assert.deepEqual(store.getSnapshot().view, f.expectedAfterChange1A());
  observer.onClosed({ type: 'closed', incarnation: 7, reason: 'revoked' });
  assert.equal(notifications, 2);
  assert.deepEqual(store.getSnapshot(), { kind: 'unavailable', reason: 'revoked' });
  // Late events after close can never republish an old/new frame.
  const late = frame(12, 10, 'vs1:3333333333333333', f.expectedAfterChange2A(), 'late');
  late.sequence = 3;
  observer.onEvent(late);
  assert.equal(notifications, 2);
  assert.deepEqual(store.getSnapshot(), { kind: 'unavailable', reason: 'revoked' });
  unsubscribe();
  store.dispose();
  observer.onEvent({ ...late, sequence: 4 });
  assert.equal(notifications, 2);
  assert.equal(active, false);
});

function injectFinalMayReadRevocation(env, triggerCall, id = 'R-101') {
  const access = env.access.access;
  const original = access.mayRead;
  let calls = 0;
  access.mayRead = function (subject, requirementId, context) {
    const allowed = original(subject, requirementId, context);
    if (subject === 'A' && requirementId === id) {
      calls += 1;
      if (allowed && calls === triggerCall) {
        // Reproduce the reviewer's P9c hook: compute true, then revoke and
        // advance the trusted revision before returning the captured true.
        env.access.removeGrant('A', id);
      }
    }
    return allowed;
  };
  return { calls: () => calls };
}

test('F6 P9c initial finalAuth mayRead revocation+bump never emits old baseline', async t => {
  const env = await managedEnv(t);
  // R-101 mayRead calls on initial resnapshot: #1 project, #2 pendingCheck,
  // #3 finalAuth. Inject revocation+bump inside #3 after it computed true.
  const hook = injectFinalMayReadRevocation(env, 3);
  const view = env.runtime.openView('A');
  const rec = recorder();
  const live = trackedStore(view, read);
  // createViewDeltaStore registers its own observer first; both must fail
  // closed. (The hook revokes on the first observer's finalAuth; the later
  // observer starts already revoked.)
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(hook.calls() >= 3, true);
  assert.equal(handle.active(), false);
  assert.deepEqual(rec.events, [], 'no old baseline may be emitted');
  assert.equal(rec.closed.length, 1);
  assert.equal(rec.closed[0].reason, 'revoked');
  assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' });
  assert.equal(live.states.length, 0);
  assert.equal(live.rendered(), 'revoked');
  assert.equal(live.rendered().includes('R-101'), false);
  assert.equal(env.access.revision(), 2);
  assert.deepEqual(await view.query(read), { status: 'unavailable' });
  const sibling = recorder();
  assert.equal(view.observe(read, sibling.observer).active(), false);
  assert.deepEqual(sibling.events, []);
  assert.equal(sibling.closed[0].reason, 'revoked');
  // Store canonical state is untouched by the failed authorization attempt.
  const durable = env.store.read(env.handleA);
  assert.equal(durable.status, 'ok');
  assert.equal(durable.revision, 7);
  live.store.dispose();
});

test('F6 poll/refresh finalAuth mayRead revocation+bump never emits a fresh old baseline and clears store', async t => {
  for (const mode of ['poll', 'refresh']) {
    const env = await managedEnv(t);
    const view = env.runtime.openView('A');
    const rec = recorder();
    const live = trackedStore(view, read);
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(handle.active(), true, mode);
    assert.equal(rec.events.length, 1, mode);
    assert.deepEqual(lastVisibleResult(rec), f.expectedBaselineA(), mode);
    assert.deepEqual(live.state().view, f.expectedBaselineA(), mode);
    // Poll/refresh resnapshot with delivered baseline: #1 previousCheck,
    // #2 project, #3 pendingCheck, #4 finalAuth.
    const hook = injectFinalMayReadRevocation(env, 4);
    if (mode === 'poll') env.scheduler.advance(500);
    else handle.refresh();
    assert.equal(hook.calls() >= 4, true, mode);
    assert.equal(handle.active(), false, mode);
    assert.equal(rec.events.length, 1, mode + ': no new snapshot/old baseline emitted');
    assert.deepEqual(lastVisibleResult(rec), f.expectedBaselineA(), mode);
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }], mode);
    assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' }, mode);
    assert.equal(live.rendered(), 'revoked', mode);
    assert.equal(env.access.revision(), 2, mode);
    assert.deepEqual(await view.query(read), { status: 'unavailable' }, mode);
    // Old ViewClient stays fenced even if policy is restored; a new observer
    // would be required for a new baseline.
    env.access.setGrant('A', ['R-101', 'R-103']);
    const retry = recorder();
    assert.equal(view.observeDelta(read, retry.observer).active(), false, mode);
    assert.deepEqual(retry.events, [], mode);
    assert.equal(retry.closed[0].reason, 'revoked', mode);
    assert.equal(env.store.read(env.handleA).status, 'ok', mode);
    live.store.dispose();
  }
});

test('F6 frame-triggered refetch finalAuth mayRead revocation+bump emits no replacement baseline and fences', async t => {
  const env = await controlledEnv(t);
  const view = env.consumer.openView('A');
  const rec = recorder();
  const handle = view.observeDelta(read, rec.observer);
  assert.equal(handle.active(), true);
  assert.equal(rec.events.length, 1);
  // A wrong-epoch frame triggers handleFailure -> resnapshot. R-101 mayRead:
  // #1 frame authorize safeStill, #2 previousCheck, #3 project, #4 pendingCheck,
  // #5 finalAuth. Inject revocation+bump inside #5 after true is computed.
  const hook = injectFinalMayReadRevocation(env, 5);
  env.emitFrame(JSON.stringify({ ...f.change1Envelope(), accessEpoch: 'epoch-old' }));
  env.scheduler.flushDeferred();
  assert.equal(hook.calls() >= 5, true);
  assert.equal(handle.active(), false);
  assert.equal(deltaFrames(rec).length, 0);
  assert.deepEqual(rec.events.map(event =>
    event.type === 'invalidate' ? 'invalidate:' + event.reason : event.type
  ), ['snapshot', 'invalidate:epoch-mismatch']);
  assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }]);
  assert.equal(env.access.revision(), 2);
  assert.deepEqual(await view.query(read), { status: 'unavailable' });
  assert.equal(env.store.read(env.handles.A).status, 'ok');
});

test('F6 final commit revision read missing/throw after finalAuth fails closed without emit or Snapshot fallback', async t => {
  for (const mode of ['throw', 'undefined']) {
    const env = await managedEnv(t);
    let calls = 0;
    const originalRevision = env.access.access.contextRevision;
    env.access.access.contextRevision = function (subject, context) {
      calls += 1;
      // Initial resnapshot: #1 revisionBefore, #2 revisionAfter,
      // #3 revisionFinal, #4 final commit revision read after finalAuth.
      if (calls === 4) {
        if (mode === 'throw') throw new Error('synthetic final revision failure');
        return undefined;
      }
      return originalRevision(subject, context);
    };
    const view = env.runtime.openView('A');
    const rec = recorder();
    const live = trackedStore(view, read);
    const handle = view.observeDelta(read, rec.observer);
    assert.equal(calls >= 4, true, mode);
    assert.equal(handle.active(), false, mode);
    assert.deepEqual(rec.events, [], mode + ': no delta/snapshot fallback emit');
    assert.deepEqual(rec.closed, [{ type: 'closed', incarnation: handle.incarnation, reason: 'revoked' }], mode);
    assert.deepEqual(live.state(), { kind: 'unavailable', reason: 'revoked' }, mode);
    assert.equal(live.states.length, 0, mode);
    assert.equal(live.rendered(), 'revoked', mode);
    assert.equal(live.rendered().includes('R-101'), false, mode);
    assert.deepEqual(await view.query(read), { status: 'unavailable' }, mode);
    const sibling = recorder();
    assert.equal(view.observe(read, sibling.observer).active(), false, mode);
    assert.deepEqual(sibling.events, [], mode);
    assert.equal(sibling.closed[0].reason, 'revoked', mode);
    live.store.dispose();
  }
});

test('F7 client authorization watch is reference-counted across Snapshot/Delta/mixed/repeated cancel+dispose', async t => {
  const env = await controlledEnv(t, { authorizeSubject: true });
  const stats = () => env.source.watchStats();
  assert.deepEqual(stats(), { added: 0, removed: 0, current: 0 });
  // Snapshot-only observe/cancel releases its client auth watch and can be
  // observed again later (lazy re-registration).
  const snapView = env.consumer.openView('A');
  const snapRec = recorder();
  const snapHandle = snapView.observe(read, snapRec.observer);
  assert.equal(snapHandle.active(), true);
  assert.equal(snapRec.events.length, 1);
  assert.deepEqual(stats(), { added: 1, removed: 0, current: 1 });
  snapHandle.cancel();
  assert.deepEqual(stats(), { added: 1, removed: 1, current: 0 });
  const snapRecTwo = recorder();
  const snapHandleTwo = snapView.observe(read, snapRecTwo.observer);
  assert.equal(snapHandleTwo.active(), true);
  assert.deepEqual(stats(), { added: 2, removed: 1, current: 1 });
  snapHandleTwo.cancel();
  assert.deepEqual(stats(), { added: 2, removed: 2, current: 0 });
  // Delta observer owns one hub watcher + one client auth watch; cancel
  // releases both.
  const deltaView = env.consumer.openView('A');
  const deltaRec = recorder();
  const deltaHandle = deltaView.observeDelta(read, deltaRec.observer);
  assert.equal(deltaHandle.active(), true);
  assert.equal(stats().current, 2);
  deltaHandle.cancel();
  assert.equal(stats().current, 0);
  // createViewDeltaStore dispose releases both watchers.
  const live = trackedStore(env.consumer.openView('A'), read);
  assert.equal(live.state().kind, 'ready');
  assert.equal(stats().current, 2);
  live.store.dispose();
  assert.equal(stats().current, 0);
  // Re-observe after dispose/cancel works and re-registers lazily.
  const againRec = recorder();
  const againHandle = env.consumer.openView('A').observeDelta(read, againRec.observer);
  assert.equal(againHandle.active(), true);
  assert.equal(stats().current, 2);
  againHandle.cancel();
  assert.equal(stats().current, 0);
  // Mixed on the same ViewClient: one shared auth watch stays while either
  // hub has an observer, and is released only when both are cancelled.
  const mixedView = env.consumer.openView('A');
  const mixedSnap = mixedView.observe(read, recorder().observer);
  assert.equal(stats().current, 1);
  const mixedDelta = mixedView.observeDelta(read, recorder().observer);
  assert.equal(stats().current, 2);
  mixedSnap.cancel();
  assert.equal(stats().current, 2, 'auth watch retained for the remaining delta observer');
  mixedDelta.cancel();
  assert.equal(stats().current, 0);
  // Failure/rejection paths (invalid request) must not leak the auth watch.
  const rejectedDelta = env.consumer.openView('A').observeDelta(
    { ...read, pageSize: 2 }, recorder().observer
  );
  assert.equal(rejectedDelta.active(), false);
  assert.equal(stats().current, 0);
  const rejectedSnap = env.consumer.openView('A').observe(
    { ...read, pageSize: 2 }, recorder().observer
  );
  assert.equal(rejectedSnap.active(), false);
  assert.equal(stats().current, 0);
  // Repeated openView -> observeDelta -> cancel cycles return to zero watchers.
  for (let index = 0; index < 25; index += 1) {
    const rec = recorder();
    const handle = env.consumer.openView('A').observeDelta(read, rec.observer);
    assert.equal(handle.active(), true);
    assert.equal(stats().current, 2);
    handle.cancel();
    assert.equal(stats().current, 0);
  }
  assert.equal(stats().added, stats().removed);
  // A final Snapshot/Delta observation after all loops still works and cleans.
  const finalSnap = env.consumer.openView('A').observe(read, recorder().observer);
  assert.equal(stats().current, 1);
  finalSnap.cancel();
  assert.equal(stats().current, 0);
  const finalDelta = env.consumer.openView('A').observeDelta(read, recorder().observer);
  assert.equal(stats().current, 2);
  finalDelta.cancel();
  assert.equal(stats().current, 0);
  assert.equal(stats().added, stats().removed);
  // Observer failure closes only that observer; its tracking ref is released
  // while the shared auth watch remains for the healthy observer, then reaches
  // zero when the healthy observer cancels.
  const failView = env.consumer.openView('A');
  const failingRec = recorder({ throwOnEvent: event => event.type === 'delta' });
  const healthyRec = recorder();
  const failingHandle = failView.observeDelta(read, failingRec.observer);
  const healthyHandle = failView.observeDelta(read, healthyRec.observer);
  assert.equal(stats().current, 3, 'one auth watch + two delta hub watchers');
  assert.equal(env.applyAndEmit(f.change1Wire()).status, 'applied');
  env.scheduler.flushDeferred();
  assert.equal(failingHandle.active(), false);
  assert.equal(failingRec.closed[0].reason, 'error');
  assert.equal(healthyHandle.active(), true);
  assert.equal(healthyRec.events.length, 2);
  assert.equal(stats().current, 2, 'auth watch retained for healthy observer');
  healthyHandle.cancel();
  assert.equal(stats().current, 0);
  // Permanent revocation fence releases the shared watch and all hub watchers.
  const fenceView = env.consumer.openView('A');
  const fenceSnap = fenceView.observe(read, recorder().observer);
  const fenceDelta = fenceView.observeDelta(read, recorder().observer);
  assert.equal(fenceSnap.active(), true);
  assert.equal(fenceDelta.active(), true);
  assert.equal(stats().current, 2);
  env.source.emit({ kind: 'revoked', subject: 'A' });
  assert.equal(fenceSnap.active(), false);
  assert.equal(fenceDelta.active(), false);
  assert.equal(stats().current, 0);
  assert.equal(stats().added, stats().removed);
});
