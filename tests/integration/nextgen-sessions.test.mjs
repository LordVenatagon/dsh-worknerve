import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import {
  clearSceneStorage, loadSceneBundle, saveSceneBundle, sceneKey
} from '../../packages/dsh-plugin/src/client/workspace/session/scene.ts';
import {
  createWorkspaceSessionManager, MAX_SCENES
} from '../../packages/dsh-plugin/src/client/workspace/session/workspaceSessions.ts';

const viewer = { personId: 'P-ZHOU', binding: 'synthetic-demo' };
function make(version = 1, who = viewer) {
  return project({
    ...buildBuiltinNextGenRevision(version),
    schema: 'worknerve.nextgen.workspace.v1',
    version,
    digest: 'sessions-' + version
  }, who);
}

function createManualHost(width = 1440) {
  let time = 0, nextId = 1;
  const frames = new Map();
  return {
    width,
    now: () => time,
    frame: fn => {
      const id = nextId++;
      frames.set(id, fn);
      return id;
    },
    cancel: id => { frames.delete(id); },
    scrollBy() {},
    tick() { return undefined; },
    origin: () => ({}),
    focus() {},
    runNext(now) {
      time = now;
      const entry = frames.entries().next().value;
      if (!entry) return false;
      const [id, fn] = entry;
      frames.delete(id);
      fn(now);
      return true;
    },
    peekNext() {
      const entry = frames.entries().next().value;
      return entry ? entry[1] : undefined;
    },
    get pending() { return frames.size; }
  };
}

function mockSessionStorage(t) {
  const stored = new Map();
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: key => stored.get(key) ?? null,
      setItem: (key, value) => { stored.set(key, String(value)); },
      removeItem: key => { stored.delete(key); },
      key: index => [...stored.keys()][index] ?? null,
      get length() { return stored.size; }
    }
  });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'sessionStorage', prior);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  });
  return stored;
}

test('multi-scene lifecycle: create, switchTo, duplicate, close, and MAX_SCENES cap without browser globals', () => {
  for (const key of ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'])
    assert.equal(typeof globalThis[key], 'undefined');

  const v = make(1);
  const manager = createWorkspaceSessionManager(v);
  let notices = 0;
  const off = manager.subscribe(() => notices++);

  assert.equal(manager.status, 'ready');
  assert.equal(manager.activeId, 'default');
  assert.equal(manager.list().length, 1);
  assert.deepEqual(manager.list().map(s => [s.id, s.active]), [['default', true]]);

  // Mutate default scene
  const def = manager.active;
  assert.equal(def.visit({ kind: 'requirement', id: 'R-104' }), 'done');
  assert.equal(def.select(['documents']), 'done');
  assert.ok(notices >= 2);

  // Invalid scene ids fail closed
  assert.equal(manager.create('bad id with spaces'), undefined);
  assert.equal(manager.create('bad/slash'), undefined);
  assert.equal(manager.create('UPPERCASE'), undefined);
  assert.equal(manager.create('default'), undefined);
  assert.equal(manager.create('valid-id', 'nonexistent'), undefined);
  assert.equal(manager.switchTo('nonexistent'), 'unavailable');
  assert.equal(manager.close('nonexistent'), 'unavailable');

  // Create a second independent scene and switch to it
  const workId = manager.create('my-focus');
  assert.equal(workId, 'my-focus');
  assert.equal(manager.switchTo('my-focus'), 'done');
  assert.equal(manager.activeId, 'my-focus');
  assert.equal(manager.active.context().camera.key, '');
  assert.equal(manager.active.setWorkScope('waiting'), 'done');
  assert.equal(manager.active.select([]), 'done');

  // Switching back to default preserves R-104 and ['deliverables'] (from 'documents' alias)
  assert.equal(manager.switchTo('default'), 'done');
  assert.equal(manager.active.context().camera.key, 'R-104');
  assert.deepEqual(manager.active.context().enabled, ['deliverables']);
  assert.equal(manager.active.context().workScope, undefined);

  // Duplicate clones active scene independently
  const dupId = manager.duplicate();
  assert.ok(dupId);
  assert.equal(manager.switchTo(dupId), 'done');
  assert.equal(manager.active.context().camera.key, 'R-104');
  assert.deepEqual(manager.active.context().enabled, ['deliverables']);
  // Mutating duplicate does not mutate default
  assert.equal(manager.active.reset(), 'done');
  assert.equal(manager.switchTo('default'), 'done');
  assert.equal(manager.active.context().camera.key, 'R-104');

  // Inactive scene mutations do not emit spurious manager notifications
  const beforeInactive = notices;
  assert.equal(manager.switchTo('my-focus'), 'done');
  const myFocusSession = manager.active;
  assert.equal(manager.switchTo('default'), 'done');
  const afterSwitch = notices;
  myFocusSession.select(['tasks']);
  assert.equal(notices, afterSwitch);
  assert.ok(afterSwitch > beforeInactive);

  // Enforce MAX_SCENES cap
  while (manager.list().length < MAX_SCENES) {
    assert.ok(manager.create());
  }
  assert.equal(manager.list().length, MAX_SCENES);
  assert.equal(manager.create(), undefined);
  assert.equal(manager.duplicate(), undefined);

  // Close inactive scene frees a slot
  const inactiveId = manager.list().find(s => !s.active).id;
  assert.equal(manager.close(inactiveId), 'done');
  assert.equal(manager.list().length, MAX_SCENES - 1);

  // Close all remaining scenes down to 1, then close the last active scene -> recreates fresh 'default'
  const host = createManualHost(1280);
  manager.attachHost(host, { width: 1280, height: 700 }, true, false);
  while (manager.list().length > 1) {
    const id = manager.list().find(s => s.id !== manager.activeId).id;
    assert.equal(manager.close(id), 'done');
  }
  const onlyId = manager.activeId;
  const oldOnlySession = manager.active;
  assert.equal(manager.close(onlyId), 'done');
  assert.equal(oldOnlySession.status, 'disposed');
  assert.equal(oldOnlySession.camera, undefined);
  assert.equal(manager.activeId, 'default');
  assert.equal(manager.list().length, 1);
  assert.equal(manager.active.camera.host, host);
  assert.deepEqual(manager.active.viewport().size, { width: 1280, height: 700 });
  assert.equal(manager.active.camera.reduceMotion, true);
  assert.equal(manager.active.camera.indexOpen, false);

  off();
  manager.dispose();
});

test('single CameraHost invariant: switchTo interrupts in-flight navigation and hands off host cleanly', async () => {
  const v = make(1);
  const manager = createWorkspaceSessionManager(v);
  const host = createManualHost(1366);
  manager.attachHost(host, { width: 1366, height: 720 }, false, true);

  const sceneA = manager.active;
  assert.equal(sceneA.camera.host, host);

  const secondId = manager.create('scene-b');
  assert.equal(secondId, 'scene-b');

  // Start animated visit on Scene A and step once (mid-flight)
  const inFlight = sceneA.visit({ kind: 'requirement', id: 'R-104' });
  assert.equal(host.pending, 1);
  assert.equal(host.runNext(80), true);
  assert.equal(sceneA.camera.moving, true);
  const staleStep = host.peekNext();
  assert.equal(typeof staleStep, 'function');

  // Switch to Scene B while Scene A is mid-flight
  assert.equal(manager.switchTo('scene-b'), 'done');
  assert.equal(await inFlight, 'interrupted');
  assert.equal(sceneA.camera.host, undefined);
  assert.equal(sceneA.camera.moving, false);
  assert.equal(sceneA.context().camera.key, '');
  assert.equal(host.pending, 0);

  // Scene B now owns the exact host and viewport dimensions
  const sceneB = manager.active;
  assert.equal(sceneB.camera.host, host);
  assert.deepEqual(sceneB.viewport().size, { width: 1366, height: 720 });
  assert.equal(sceneB.camera.reduceMotion, false);
  assert.equal(sceneB.camera.indexOpen, true);

  // A late stale rAF callback from Scene A cannot mutate Scene A or Scene B
  staleStep(1000);
  assert.equal(sceneA.context().camera.key, '');
  assert.equal(sceneB.context().camera.key, '');

  manager.dispose();
});

test('replace(v) reconciles both active and background scenes with one notification', () => {
  const v1 = make(1);
  const v2 = make(2);
  const manager = createWorkspaceSessionManager(v1);
  const sceneA = manager.active;
  assert.equal(sceneA.visit({ kind: 'requirement', id: 'R-104' }), 'done');
  assert.equal(manager.create('bg'), 'bg');
  assert.equal(manager.switchTo('bg'), 'done');
  const sceneB = manager.active;
  assert.equal(sceneB.visit({ kind: 'requirement', id: 'R-101' }), 'done');
  assert.equal(manager.switchTo('default'), 'done');

  let notices = 0;
  manager.subscribe(() => notices++);
  assert.equal(manager.replace(v2), 'done');
  assert.equal(notices, 1);
  assert.equal(sceneA.context().view.snapshot.version, 2);
  assert.equal(sceneB.context().view.snapshot.version, 2);

  assert.equal(manager.switchTo('bg'), 'done');
  assert.equal(manager.active.context().view.snapshot.version, 2);
  assert.equal(manager.active.context().camera.key, 'R-101');
  manager.dispose();
});

test('exportBundle/restoreBundle round-trip via sessionStorage with zero free-text leakage', t => {
  const stored = mockSessionStorage(t);
  const v = make(1);
  const manager = createWorkspaceSessionManager(v);
  const host = createManualHost(1200);
  manager.attachHost(host, { width: 1200, height: 680 }, false, true);

  // Configure default scene with document reading carrying search match text + layers
  const doc = manager.active.describe({ kind: 'task', id: 'T-104-3-3', req: 'R-104' }).documents[0];
  const secretPhrase = '敏感搜索关键词不应落盘';
  assert.equal(manager.active.open({ ...doc, match: secretPhrase }), 'done');
  assert.equal(manager.active.select(['documents']), 'done');

  // Configure second scene with workScope and explicit empty layers []
  assert.equal(manager.create('waiting-view'), 'waiting-view');
  assert.equal(manager.switchTo('waiting-view'), 'done');
  assert.equal(manager.active.setWorkScope('waiting'), 'done');
  assert.equal(manager.active.select([]), 'done');

  const bundle = manager.exportBundle();
  assert.ok(bundle);
  assert.equal(bundle.activeId, 'waiting-view');
  assert.equal(bundle.scenes.length, 2);
  saveSceneBundle(v, bundle, manager.allowedLayerIds());

  // Verify zero free-text leakage across all sessionStorage values
  for (const val of stored.values()) {
    assert.equal(val.includes(secretPhrase), false);
  }
  assert.ok(stored.has(sceneKey(v)));
  assert.ok(stored.has(sceneKey(v) + ':scenes'));

  // Restore into a brand-new manager with a host attached
  const loaded = loadSceneBundle(v, manager.allowedLayerIds());
  assert.ok(loaded);
  const restored = createWorkspaceSessionManager(v);
  const host2 = createManualHost(1200);
  restored.attachHost(host2, { width: 1200, height: 680 }, false, true);
  assert.equal(restored.restoreBundle(loaded), true);
  assert.equal(restored.activeId, 'waiting-view');
  assert.equal(restored.active.camera.host, host2);
  assert.equal(restored.active.context().workScope, 'waiting');
  assert.deepEqual(restored.active.context().enabled, []);

  assert.equal(restored.switchTo('default'), 'done');
  assert.equal(restored.active.camera.host, host2);
  assert.deepEqual(restored.active.context().enabled, ['deliverables']);
  assert.equal(restored.active.context().details.at(-1).id, doc.id);
  assert.equal(restored.active.context().details.at(-1).match, undefined);

  // Invalid bundle fails closed without corrupting live sessions
  assert.equal(restored.restoreBundle({ version: 2, activeId: 'x', scenes: [] }), false);
  assert.equal(restored.activeId, 'default');
  assert.equal(restored.list().length, 2);

  // Normal dispose() tears down all child sessions cleanly without wiping sessionStorage
  const sceneRef0 = restored.active;
  restored.dispose();
  assert.equal(restored.status, 'disposed');
  assert.equal(sceneRef0.status, 'disposed');
  assert.ok(stored.has(sceneKey(v)));
  assert.ok(stored.has(sceneKey(v) + ':scenes'));

  manager.dispose();
});

test('atomic synchronous revocation wipes ALL active & background scenes and clears sessionStorage', async t => {
  const stored = mockSessionStorage(t);
  const v = make(1);
  stored.set('unrelated-app-key', 'keep-me');

  // Case 1: AbortSignal revocation with in-flight navigation on active scene + 2 background scenes
  const ctrl = new AbortController();
  const m1 = createWorkspaceSessionManager(v, [], ctrl.signal);
  const host = createManualHost(1440);
  m1.attachHost(host, { width: 1440, height: 780 }, false, true);
  const sceneA = m1.active;
  assert.equal(m1.create('bg-1'), 'bg-1');
  assert.equal(m1.create('bg-2'), 'bg-2');
  assert.equal(m1.switchTo('bg-1'), 'done');
  const sceneB = m1.active;
  assert.equal(m1.switchTo('bg-2'), 'done');
  const sceneC = m1.active;
  assert.equal(m1.switchTo('default'), 'done');

  saveSceneBundle(v, m1.exportBundle(), m1.allowedLayerIds());
  assert.ok(stored.has(sceneKey(v)));
  assert.ok(stored.has(sceneKey(v) + ':scenes'));

  const flight = sceneA.visit({ kind: 'requirement', id: 'R-104' });
  const staleFrame = host.peekNext();
  let revokeNotices = 0;
  m1.subscribe(() => revokeNotices++);

  ctrl.abort();

  // Synchronous wipe of manager, ALL scenes, and storage
  assert.equal(m1.status, 'revoked');
  assert.equal(m1.active, undefined);
  assert.equal(m1.activeId, undefined);
  assert.deepEqual(m1.list(), []);
  assert.equal(m1.exportBundle(), undefined);
  assert.equal(m1.create('after'), undefined);
  assert.equal(m1.switchTo('bg-1'), 'revoked');
  assert.equal(m1.close('bg-1'), 'revoked');
  assert.equal(m1.replace(make(2)), 'revoked');
  assert.equal(revokeNotices, 1);

  for (const child of [sceneA, sceneB, sceneC]) {
    assert.equal(child.status, 'revoked');
    assert.equal(child.context(), undefined);
    assert.equal(child.viewport(), undefined);
    assert.equal(child.camera, undefined);
    assert.equal(child.scene(), undefined);
  }
  staleFrame?.(1000);
  assert.equal(await flight, 'revoked');
  assert.equal(stored.has(sceneKey(v)), false);
  assert.equal(stored.has(sceneKey(v) + ':scenes'), false);
  assert.equal(stored.get('unrelated-app-key'), 'keep-me');

  // Case 2: Viewer identity mismatch in replace(v) triggers atomic cross-scene revocation + storage wipe
  const m2 = createWorkspaceSessionManager(v);
  const s1 = m2.active;
  assert.equal(m2.create('second'), 'second');
  assert.equal(m2.switchTo('second'), 'done');
  const s2 = m2.active;
  saveSceneBundle(v, m2.exportBundle(), m2.allowedLayerIds());
  assert.ok(stored.has(sceneKey(v)));
  assert.ok(stored.has(sceneKey(v) + ':scenes'));

  const otherViewer = make(1, { personId: 'P-CHEN', binding: 'synthetic-demo' });
  assert.equal(m2.replace(otherViewer), 'revoked');
  assert.equal(m2.status, 'revoked');
  assert.equal(s1.status, 'revoked');
  assert.equal(s2.status, 'revoked');
  assert.equal(stored.has(sceneKey(v)), false);
  assert.equal(stored.has(sceneKey(v) + ':scenes'), false);
  assert.equal(stored.get('unrelated-app-key'), 'keep-me');

  // Case 3: Pre-aborted AbortSignal initializes already revoked and wipes storage
  saveSceneBundle(v, { version: 1, activeId: 'default', scenes: [{ id: 'default', scene: createWorkspaceSessionManager(v).exportBundle().scenes[0].scene }] });
  assert.ok(stored.has(sceneKey(v)));
  const preAborted = new AbortController();
  preAborted.abort();
  const m3 = createWorkspaceSessionManager(v, [], preAborted.signal);
  assert.equal(m3.status, 'revoked');
  assert.equal(m3.active, undefined);
  assert.equal(stored.has(sceneKey(v)), false);
  clearSceneStorage();
});

test('managed active proxy enforces revocation fence, safe disposal, host factory binding, and clock sync', t => {
  const stored = mockSessionStorage(t);
  const v = make(1);

  // 1. BLOCKING-1: m.active.replace(otherViewer, false) revokes ALL active & background scenes + clears storage
  const m1 = createWorkspaceSessionManager(v);
  const activeHandle = m1.active;
  assert.equal(m1.active, activeHandle, 'active proxy reference is stable across reads');
  assert.equal(m1.create('bg'), 'bg');
  assert.equal(m1.switchTo('bg'), 'done');
  const bgHandle = m1.active;
  assert.equal(m1.switchTo('default'), 'done');
  saveSceneBundle(v, m1.exportBundle(), m1.allowedLayerIds());
  assert.ok(stored.has(sceneKey(v)));
  assert.ok(stored.has(sceneKey(v) + ':scenes'));

  const otherViewer = make(1, { personId: 'P-CHEN', binding: 'synthetic-demo' });
  assert.equal(m1.active.replace(otherViewer, false), 'revoked');
  assert.equal(m1.status, 'revoked');
  assert.equal(activeHandle.status, 'revoked');
  assert.equal(bgHandle.status, 'revoked');
  assert.equal(m1.switchTo('bg'), 'revoked');
  assert.equal(m1.active, undefined);
  assert.equal(stored.has(sceneKey(v)), false);
  assert.equal(stored.has(sceneKey(v) + ':scenes'), false);

  // 2. BLOCKING-1: m.active.dispose() closes cleanly via manager instead of stranding a disposed active scene
  const m2 = createWorkspaceSessionManager(v);
  assert.equal(m2.create('second'), 'second');
  const firstHandle = m2.active;
  firstHandle.dispose();
  assert.equal(firstHandle.status, 'disposed');
  assert.equal(firstHandle.replace(make(2)), 'disposed');
  assert.equal(m2.status, 'ready');
  assert.equal(m2.activeId, 'second');
  assert.equal(m2.active.status, 'ready');
  // Disposing the last remaining active scene recreates a fresh ready 'default' scene
  const secondHandle = m2.active;
  secondHandle.dispose();
  assert.equal(secondHandle.status, 'disposed');
  assert.equal(m2.status, 'ready');
  assert.equal(m2.activeId, 'default');
  assert.equal(m2.active.status, 'ready');
  m2.dispose();

  // 3. BLOCKING-2: host factory binds each scene to its OWN CameraDriver on attach, switchTo, close, and restoreBundle
  const m3 = createWorkspaceSessionManager(v);
  const boundCameras = [];
  const makeCameraHost = cam => {
    boundCameras.push(cam);
    return { ...createManualHost(1320), boundCamera: cam };
  };
  m3.attachHost(makeCameraHost, { width: 1320, height: 700 }, false, true);
  const camDefault = m3.active.camera;
  assert.equal(camDefault.host.boundCamera, camDefault);

  assert.equal(m3.create('scene-b'), 'scene-b');
  assert.equal(m3.switchTo('scene-b'), 'done');
  const camB = m3.active.camera;
  assert.notEqual(camB, camDefault);
  assert.equal(camDefault.host, undefined);
  assert.equal(camB.host.boundCamera, camB);

  // Closing active scene-b hands off a host freshly bound to default's own camera
  assert.equal(m3.close('scene-b'), 'done');
  assert.equal(m3.active.camera, camDefault);
  assert.equal(camDefault.host.boundCamera, camDefault);

  // restoreBundle also invokes the host factory with the newly restored active camera
  assert.equal(m3.create('scene-c'), 'scene-c');
  const bundle = m3.exportBundle();
  assert.equal(m3.restoreBundle(bundle), true);
  const camRestored = m3.active.camera;
  assert.notEqual(camRestored, camDefault);
  assert.equal(camRestored.host.boundCamera, camRestored);

  // 4. NB #4: clock sync across active, background, newly created, and restored scenes
  const midnightClock = { date: '2026-12-24', time: '00:05', at: 20811.003472 };
  m3.active.setClock(midnightClock);
  assert.equal(m3.active.viewport().today, '2026-12-24');
  assert.equal(m3.active.viewport().clock.time, '00:05');
  assert.equal(m3.switchTo('scene-c'), 'done');
  assert.equal(m3.active.viewport().today, '2026-12-24');
  assert.equal(m3.active.viewport().clock.time, '00:05');
  assert.equal(m3.create('after-midnight'), 'after-midnight');
  assert.equal(m3.switchTo('after-midnight'), 'done');
  assert.equal(m3.active.viewport().today, '2026-12-24');
  assert.equal(m3.restoreBundle(m3.exportBundle()), true);
  assert.equal(m3.active.viewport().today, '2026-12-24');

  m3.dispose();
  assert.ok(boundCameras.length >= 4);
});

test('multi-scene bundles persist per-scene layerPreset + enabled and fail closed on revocation', t => {
  const stored = mockSessionStorage(t);
  const v = make(1);
  const ctrl = new AbortController();
  const manager = createWorkspaceSessionManager(v, [], ctrl.signal);

  assert.equal(manager.active.applyPreset('my-delivery'), 'done');
  assert.equal(manager.create('risk-review'), 'risk-review');
  assert.equal(manager.switchTo('risk-review'), 'done');
  assert.equal(manager.active.applyPreset('risks'), 'done');
  assert.equal(manager.create('clean-stages'), 'clean-stages');
  assert.equal(manager.switchTo('clean-stages'), 'done');
  assert.equal(manager.active.applyPreset('stages-only'), 'done');

  const summaries = manager.list();
  assert.deepEqual(summaries.map(s => [s.id, s.layerPreset]), [
    ['default', 'my-delivery'],
    ['risk-review', 'risks'],
    ['clean-stages', 'stages-only']
  ]);

  const bundle = manager.exportBundle();
  assert.ok(bundle);
  saveSceneBundle(v, bundle, manager.allowedLayerIds(), manager.allowedPresetIds());

  const loaded = loadSceneBundle(v, manager.allowedLayerIds(), manager.allowedPresetIds());
  assert.ok(loaded);
  const restored = createWorkspaceSessionManager(v);
  assert.equal(restored.restoreBundle(loaded), true);
  assert.deepEqual(restored.list().map(s => [s.id, s.layerPreset]), [
    ['default', 'my-delivery'],
    ['risk-review', 'risks'],
    ['clean-stages', 'stages-only']
  ]);
  assert.deepEqual(restored.active.context().enabled, []);
  assert.equal(restored.switchTo('risk-review'), 'done');
  assert.deepEqual(restored.active.context().enabled, ['risks', 'agent-activity', 'changes']);
  assert.equal(restored.switchTo('default'), 'done');
  assert.deepEqual(restored.active.context().enabled, ['my-work', 'deliverables', 'risks']);
  restored.dispose();

  // Revoking manager wipes all scenes & persisted preset bundle synchronously
  ctrl.abort();
  assert.equal(manager.status, 'revoked');
  assert.equal(manager.allowedPresetIds().size, 0);
  assert.equal(stored.has(sceneKey(v)), false);
  assert.equal(stored.has(sceneKey(v) + ':scenes'), false);
});

test('abort-reason storage fence: reload/reconnect/error preserve sessionStorage; revocation/default/viewer-mismatch wipe it', t => {
  const stored = mockSessionStorage(t);
  const v = make(1);
  stored.set('unrelated-app-key', 'keep-me');

  // Non-revocation host lifecycle teardowns end all in-memory scenes synchronously
  // while preserving sessionStorage so reload/reconnect restores the user's bookmark.
  for (const reason of ['loading', 'recovering', 'error']) {
    const ctrl = new AbortController();
    const m = createWorkspaceSessionManager(v, [], ctrl.signal);
    const activeRef = m.active;
    assert.equal(m.active.visit({ kind: 'requirement', id: 'R-104' }), 'done');
    assert.equal(m.create('second'), 'second');
    assert.equal(m.switchTo('second'), 'done');
    const secondRef = m.active;
    assert.equal(m.active.applyPreset('risks'), 'done');
    saveSceneBundle(v, m.exportBundle(), m.allowedLayerIds(), m.allowedPresetIds());
    assert.ok(stored.has(sceneKey(v)), reason + ': single key saved');
    assert.ok(stored.has(sceneKey(v) + ':scenes'), reason + ': bundle key saved');

    ctrl.abort(reason);
    assert.equal(m.status, 'revoked', reason + ': manager ended');
    assert.equal(m.active, undefined);
    assert.equal(m.list().length, 0);
    assert.equal(activeRef.status, 'revoked');
    assert.equal(secondRef.status, 'revoked');
    assert.ok(stored.has(sceneKey(v)), reason + ': single key preserved');
    assert.ok(stored.has(sceneKey(v) + ':scenes'), reason + ': bundle key preserved');

    // Reconnecting into a fresh manager restores the preserved multi-scene bundle cleanly
    const reconnected = createWorkspaceSessionManager(v);
    const loaded = loadSceneBundle(v, reconnected.allowedLayerIds(), reconnected.allowedPresetIds());
    assert.ok(loaded, reason + ': bundle loads after reconnect');
    assert.equal(reconnected.restoreBundle(loaded), true);
    assert.equal(reconnected.activeId, 'second');
    assert.equal(reconnected.active.context().layerPreset, 'risks');
    assert.equal(reconnected.switchTo('default'), 'done');
    assert.equal(reconnected.active.context().camera.key, 'R-104');
    reconnected.dispose();
  }

  // Plain abort (no reason) and every revocation/quarantine/legacy/unknown reason fail closed:
  // end all scenes synchronously AND wipe both single & bundle storage keys.
  for (const reason of [undefined, 'revoked', 'revoking', 'quarantined', 'legacy', 'unexpected-reason']) {
    const ctrl = new AbortController();
    const m = createWorkspaceSessionManager(v, [], ctrl.signal);
    const firstRef = m.active;
    assert.equal(m.create('bg'), 'bg');
    assert.equal(m.switchTo('bg'), 'done');
    const bgRef = m.active;
    saveSceneBundle(v, m.exportBundle(), m.allowedLayerIds(), m.allowedPresetIds());
    assert.ok(stored.has(sceneKey(v)));
    assert.ok(stored.has(sceneKey(v) + ':scenes'));

    if (reason === undefined) ctrl.abort();
    else ctrl.abort(reason);

    assert.equal(m.status, 'revoked', String(reason) + ': manager revoked');
    assert.equal(m.list().length, 0);
    assert.equal(firstRef.status, 'revoked');
    assert.equal(bgRef.status, 'revoked');
    assert.equal(stored.has(sceneKey(v)), false, String(reason) + ': single key wiped');
    assert.equal(stored.has(sceneKey(v) + ':scenes'), false, String(reason) + ': bundle key wiped');
    assert.equal(stored.get('unrelated-app-key'), 'keep-me');
  }

  // Cross-viewer replace(otherViewer) also fails closed and wipes both keys
  const mCross = createWorkspaceSessionManager(v);
  assert.equal(mCross.create('bg'), 'bg');
  const firstCross = mCross.active;
  assert.equal(mCross.switchTo('bg'), 'done');
  const bgCross = mCross.active;
  saveSceneBundle(v, mCross.exportBundle(), mCross.allowedLayerIds(), mCross.allowedPresetIds());
  assert.ok(stored.has(sceneKey(v)));
  assert.ok(stored.has(sceneKey(v) + ':scenes'));

  const otherViewer = make(1, { personId: 'P-CHEN', binding: 'synthetic-demo' });
  assert.equal(mCross.replace(otherViewer), 'revoked');
  assert.equal(mCross.status, 'revoked');
  assert.equal(mCross.list().length, 0);
  assert.equal(firstCross.status, 'revoked');
  assert.equal(bgCross.status, 'revoked');
  assert.equal(stored.has(sceneKey(v)), false);
  assert.equal(stored.has(sceneKey(v) + ':scenes'), false);
  assert.equal(stored.get('unrelated-app-key'), 'keep-me');
});
