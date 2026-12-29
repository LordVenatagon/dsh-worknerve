import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { cedarBaseline } from '../../packages/dsh-plugin/src/backend/nextgen-synthetic.ts';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { rememberReader } from '../../packages/dsh-plugin/src/client/workspace/session/listReturn.ts';
import { projection, rowPitch } from '../../packages/dsh-plugin/src/client/workspace/domain/geometry.ts';
import { CameraDriver } from '../../packages/dsh-plugin/src/client/workspace/camera/camera.ts';
import { bindReading, sanitizeScene, sceneKey, scenePrefix, loadScene, saveScene, clearSceneStorage,
  sanitizeSceneBundle, loadSceneBundle, saveSceneBundle } from '../../packages/dsh-plugin/src/client/workspace/session/scene.ts';
import { resolveTarget, rebindTargets } from '../../packages/dsh-plugin/src/client/workspace/session/targetResolve.ts';


const viewer = { personId: 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份' };
const make = (rev = 1, bound = viewer) => {
  const obj = buildBuiltinNextGenRevision(rev);
  return project({ ...obj, schema: 'worknerve.nextgen.workspace.v1', version: obj.sourceRevision, digest: 'scene-' + rev }, bound);
};

test('automatic opening frames are exact return destinations across single and multiple lanes and resizes', () => {
  const single = project({ ...cedarBaseline('zhou'), schema: 'worknerve.nextgen.workspace.v1',
    version: 1, digest: 'personal-scene' }, viewer);
  for (const view of [single, make()]) {
    const driver = new CameraDriver(view, () => {});
    for (const [width, height] of [[900, 582], [390, 744], [1440, 714], [900, 582]]) {
      driver.resize({ width, height });
      const initial = driver.c;
      assert.equal(driver.restore({ c: initial }), true);
      for (const k of ['x', 'y', 'z', 'time']) assert.equal(driver.c[k], initial[k], width + ' ' + k);
      if (view === single) assert.equal(initial.y, driver.world.byId.get('R-101').center.y);
    }
  }
});
test('a filter compresses only hidden rows and never serializes their projected positions as slots', () => {
  const v = make(), driver = new CameraDriver(v, () => {});
  driver.resize({ width: 1440, height: 651 });
  const home = driver.c;
  const slots = driver.world.slots;
  const order = rows => [...rows].sort((a, b) => a.center.y - b.center.y);
  const all = order(driver.layout('all').routes);
  for (const filter of ['late', 'completed', 'blocked', 'changed']) {
    driver.restore({ c: { ...home, filter }, slots });
    const rows = order(driver.visible);
    assert.equal(driver.visible, driver.visible);
    assert.deepEqual(rows.map(r => r.row.r.id), all.filter(r => v.filtered(filter).includes(r.row)).map(r => r.row.r.id));
    for (const [i, r] of rows.entries()) {
      if (i) assert.equal(r.center.y - rows[i - 1].center.y, rowPitch);
      assert.equal(driver.world.byId.get(r.row.r.id), r);
      for (const phase of r.stops) {
        assert.equal(phase, driver.nodes.get(phase.id));
        assert.equal(phase.x, all.find(route => route.row === r.row).stops.find(s => s.id === phase.id).x);
      }
    }
    assert.deepEqual(driver.world.slots, slots);
    driver.reduceMotion = true;
    driver.fit();
    const fit = driver.c;
    const fitScreen = projection(fit, driver.d);
    for (const row of rows) {
      const y = fitScreen.y(row.center.y);
      assert.ok(y > 0 && y < driver.d.height);
      assert.equal(driver.requirementAt(y), row.row.r.id);
      assert.ok(fitScreen.x(row.left) > 0 && fitScreen.x(row.right) < driver.d.width);
    }
    // R2-16 / T2-05: when content is narrower than viewport (lo > hi), horizontal pan is unlocked
    // within safe bounds (including Today centering) rather than dead-locked at fit.x, while
    // vertical bounds remain clamped and rows stay visible.
    for (const delta of [1900, -3500]) {
      driver.pan(delta, delta);
      assert.equal(driver.c.y, fit.y);
      assert.ok(Number.isFinite(driver.c.x) && Math.abs(driver.c.x - fit.x) < driver.d.width * 2);
      const screen = projection(driver.c, driver.d);
      for (const row of rows) {
        const y = screen.y(row.center.y);
        assert.ok(y > 0 && y < driver.d.height);
        assert.equal(driver.requirementAt(y), row.row.r.id);
      }
    }
    const resumed = new CameraDriver(v, () => {});
    resumed.resize(driver.d);
    resumed.restore({ c: driver.c, slots });
    assert.deepEqual(order(resumed.visible).map(r => r.center), rows.map(r => r.center));
  }
});

const camera = { x: 998621, y: 68, z: 4.66221793635487, time: 1.3115547539464538, key: 'T-101-2-1',
  filter: 'active', trace: null };
const rawScene = () => ({
  version: 1,
  camera: { ...camera },
  stack: [{ c: { x: 998648.688, y: -4, z: .8670588235294118, time: 1.3115547539464538, key: '', filter: 'active', trace: null } }],
  details: [{ kind: 'task', id: 'T-101-2-1', req: 'R-101' }, { kind: 'document', id: 'DOC-101-DESIGN', req: 'R-101' }],
  compare: [{ kind: 'document', id: 'DOC-101-DESIGN', req: 'R-101' }, { kind: 'task', id: 'T-104-4-4', req: 'R-104' }],
  fixed: [['R-101', { kind: 'document', id: 'DOC-101-DESIGN', req: 'R-101' }]]
});

test('observation memory is scoped to the same authorized workspace and viewer, across source revisions', () => {
  const rev1 = make(1), rev2 = make(2);
  assert.ok(sceneKey(rev1).startsWith(scenePrefix));
  assert.equal(sceneKey(rev1), sceneKey(rev2), 'a normal data revision does not lose the observation');
  assert.notEqual(sceneKey(rev1), sceneKey(make(1, { personId: 'P-CHEN', binding: 'synthetic-demo', label: '合成演示身份' })));
  assert.notEqual(sceneKey(rev1), sceneKey(make(1, null)));
  const changed = structuredClone(buildBuiltinNextGenRevision(1));
  changed.requirements.pop();
  const other = project({ ...changed, schema: 'worknerve.nextgen.workspace.v1', version: 1, digest: 'other' }, viewer);
  assert.notEqual(sceneKey(rev1), sceneKey(other), 'a different authorized portfolio never reuses the scene');
});

test('only state valid for the current view survives; revoked or unknown objects are dropped', () => {
  const v = make(1);
  const saved = sanitizeScene(v, rawScene());
  assert.ok(saved);
  assert.deepEqual(saved.camera, camera);
  assert.equal(saved.stack.length, 1);
  assert.deepEqual(saved.details.map(t => t.kind + '/' + t.id), ['task/T-101-2-1', 'document/DOC-101-DESIGN']);
  assert.deepEqual(saved.compare.map(t => t.id), ['DOC-101-DESIGN', 'T-104-4-4']);
  assert.equal(saved.fixed.length, 1);

  const dirty = rawScene();
  dirty.details.push({ kind: 'task', id: 'T-REVOKED', req: 'R-101' }, { kind: 'task', id: 'T-104-4-2', req: 'R-104' });
  dirty.compare.push({ kind: 'document', id: 'DOC-SECRET' });
  dirty.fixed.push(['R-101', { kind: 'document', id: 'DOC-SECRET' }]);
  dirty.camera.trace = { kind: 'person', id: 'P-MISSING' };
  dirty.camera.filter = 'invented';
  dirty.stack.push({ c: { x: 'bad' } });
  dirty.acknowledged = ['ACT-101-2', 'ACT-104-2', 'ACT-UNKNOWN', 'T-101-2-1'];
  const cleaned = sanitizeScene(v, dirty);
  assert.ok(cleaned);
  assert.equal(cleaned.camera.trace, null, 'a revoked person trace is not kept');
  assert.equal(cleaned.camera.filter, 'active', 'unknown filter falls back to the safe default');
  assert.equal(cleaned.stack.length, 1, 'malformed bookmarks are dropped');
  // T-104-4-2 exists in the view but is just another person's task; it is still
  // a valid authorized object, while objects absent from the view disappear.
  assert.ok(cleaned.details.every(t => t.id !== 'T-REVOKED'));
  assert.ok(cleaned.compare.every(t => t.id !== 'DOC-SECRET'));
  assert.equal(cleaned.fixed.length, 1);
  assert.deepEqual(cleaned.acknowledged, ['ACT-101-2', 'ACT-104-2'], 'only real pending-confirmation activities keep an observation-only mute');
  assert.deepEqual(sanitizeScene(v, rawScene()).acknowledged, []);
  assert.equal(sanitizeScene(v, { ...rawScene(), camera: { ...camera, z: 'x' } }), undefined);
  assert.equal(sanitizeScene(v, { ...rawScene(), version: 2 }), undefined);
  assert.equal(sanitizeScene(v, null), undefined);
});

test('stored bookmarks omit search words and extra fields even in nested targets and legacy entries', t => {
  const v = make(), stored = new Map(), prior = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value),
    removeItem: key => stored.delete(key), key: index => [...stored.keys()][index],
    get length() { return stored.size; }
  } });
  t.after(() => prior ? Object.defineProperty(globalThis, 'sessionStorage', prior) : Reflect.deleteProperty(globalThis, 'sessionStorage'));
  const raw = rawScene();
  const phrase = '异常回滚步骤';
  raw.details[1].match = phrase;
  raw.details[1].cluster = [{ ...raw.details[1], title: phrase }];
  raw.compare[0].match = phrase;
  raw.fixed[0][1].text = phrase;
  raw.stack.push({ c: { ...camera, key: phrase }, focus: phrase });
  raw.camera.text = phrase;
  stored.set('different-app', 'keep');
  saveScene(v, raw);
  const encoded = stored.get(sceneKey(v));
  assert.ok(encoded && !encoded.includes(phrase));
  assert.equal(JSON.parse(encoded).details[1].cluster[0].id, 'DOC-101-DESIGN');
  stored.set(sceneKey(v), JSON.stringify(raw));
  assert.equal(loadScene(v).details[1].id, 'DOC-101-DESIGN');
  assert.equal(stored.get(sceneKey(v)), encoded, 'old memory is sanitized immediately on read');
  clearSceneStorage();
  assert.deepEqual([...stored], [['different-app', 'keep']]);
});

test('camera restore accepts coordinates in the authorized world and rejects stale selections', () => {
  const v = make(1);
  const driver = new CameraDriver(v, () => {});
  assert.equal(driver.restore({ c: { ...camera, x: 'broken' } }), false, 'malformed camera never replaces the view');
  assert.equal(driver.restore(savedDriverState()), true);
  assert.equal(driver.c.key, 'T-101-2-1');
  assert.equal(driver.c.filter, 'active');
  assert.ok(Math.abs(driver.c.z - camera.z) < 1e-9);
  assert.equal(driver.stack.length, 1);
  // A task that no longer belongs to the active filter is an invalid target.
  assert.equal(driver.restore({ c: { ...camera, key: 'T-101-2-1', filter: 'changed', trace: null } }), true);
  assert.equal(driver.c.key, 'T-101-2-1', 'R-101 has changes so it is still a valid active target');
  assert.equal(driver.restore({ c: { ...camera, key: 'T-NO-LONGER-THERE', trace: { kind: 'person', id: 'P-REVOKED' } } }), true);
  assert.equal(driver.c.key, '');
  assert.equal(driver.c.trace, null);
});

function savedDriverState() {
  const scene = sanitizeScene(make(1), rawScene());
  return { c: scene.camera, stack: scene.stack };
}

test('a correction with unchanged version and date cannot silently replace the open edition', () => {
  const v = make();
  const target = bindReading(v, rawScene().details[1]);
  const corrected = structuredClone(v.snapshot);
  corrected.documents.find(d => d.id === target.id).text += '勘误';
  const updated = project(corrected, viewer);
  assert.equal(bindReading(updated, target).revision, 'changed');
  assert.equal(bindReading(updated, { ...target, req: 'R-104' }), undefined);
  assert.notEqual(bindReading(updated, rawScene().details[1]).revision, 'changed');
});

test('a plan bookmark keeps the selected change through moving indices, comparisons and return', () => {
  const v = make(), raw = { kind: 'change', req: 'R-101', id: 'R-101/change/1' };
  const chosen = bindReading(v, raw), located = { ...chosen, anchor: 'plan' };
  const other = { ...raw, id: 'R-101/change/0' };
  const group = bindReading(v, { ...other, cluster: [other, raw] });
  const c = { ...camera, key: '', located };
  const driver = new CameraDriver(v, () => {});
  assert.ok(driver.restore({ c, stack: [{ c }] }));
  const plan = driver.located.planDate;
  assert.match(driver.located.label, /第 2 次改期 · 当时计划/);
  assert.match(driver.located.hint, /当前交付计划 2026-12-26/);
  const changes = structuredClone(v.snapshot), r = changes.requirements.find(x => x.id === raw.req);
  r.changes.shift();
  r.scheduleCoverage = 'partial';
  const updated = project(changes, viewer);
  driver.reconcile(updated);
  assert.equal(driver.located.planDate, plan);
  assert.doesNotMatch(driver.located.label, /第 1 次|当前计划/);
  assert.equal(driver.stack[0].c.located.id, 'R-101/change/0');
  const saved = { ...rawScene(), camera: c, details: [group], compare: [chosen, raw], fixed: [[raw.req, chosen]] };
  const restored = sanitizeScene(updated, saved);
  assert.deepEqual(restored.compare.map(t => t.id), ['R-101/change/0'], 'unversioned indices cannot be restored');
  assert.equal(restored.fixed[0][1].revision, chosen.revision);
  assert.deepEqual(restored.details[0].cluster.map(t => t.revision), [chosen.revision]);
  assert.deepEqual(bindReading(updated, group), restored.details[0]);
  assert.equal(restored.camera.located.anchor, 'plan');
  r.changes.shift();
  const removed = project(changes, viewer);
  driver.reconcile(removed);
  assert.equal(driver.located, undefined);
  assert.equal(driver.stack[0].c.located, undefined);
  assert.deepEqual(sanitizeScene(removed, saved).compare, []);
  assert.deepEqual(sanitizeScene(removed, saved).fixed, []);
});

test('an undated reschedule can point at a plan without inventing an occurrence', () => {
  const snapshot = structuredClone(make().snapshot), r = snapshot.requirements.find(x => x.id === 'R-101');
  delete r.changes[0].occurredAt;
  const v = project(snapshot, viewer);
  const change = bindReading(v, { kind: 'change', req: r.id, id: r.id + '/change/0' });
  const driver = new CameraDriver(v, () => {});
  driver.restore({ c: { ...camera, key: '', located: change } });
  assert.equal(driver.located, undefined);
  driver.restore({ c: { ...camera, key: '', located: { ...change, anchor: 'plan' } } });
  assert.equal(driver.located.planDate, '2026-12-20');
  assert.equal(driver.located.at, undefined);
  assert.doesNotMatch(driver.located.hint, /12:00/);
});

test('returning to corrected evidence keeps the old reading separate without persisting either text', () => {
  const v = make(4);
  const item = { kind: 'evidence', id: 'EVD-104-RETEST', req: 'R-104' };
  const bound = bindReading(v, item);
  const cameraScene = { ...rawScene(), details: [bound], camera: { ...camera, located: bound } };
  assert.equal(sanitizeScene(v, cameraScene).details[0].revision, bound.revision);
  const raw = structuredClone(v.snapshot), proof = raw.evidence.find(e => e.id === item.id);
  const original = proof.label;
  proof.label = '更正的同版本证据';
  const updated = project(raw, viewer);
  const restored = sanitizeScene(updated, cameraScene);
  assert.equal(restored.camera.located, undefined);
  assert.equal(restored.details[0].revision, 'changed');
  assert.ok(!JSON.stringify(restored).includes(original) && !JSON.stringify(restored).includes(proof.label));
  assert.equal(bindReading(updated, { ...item, req: 'R-101' }), undefined);
  assert.notEqual(bindReading(updated, item).revision, 'changed');
});

test('a fresh authorized baseline recovers the same rows as an uninterrupted update, with numeric slots only', () => {
  const prior = make(1), next = make(2);
  const uninterrupted = new CameraDriver(prior, () => {});
  const before = uninterrupted.world.byId.get('R-103').center.y;
  const saved = sanitizeScene(prior, { ...rawScene(), slots: uninterrupted.world.slots });
  const fresh = new CameraDriver(next, () => {});
  assert.notEqual(fresh.world.byId.get('R-103').center.y, before, 'the new urgency order would move the row');
  uninterrupted.reconcile(next);
  assert.ok(saved.slots.every(n => Number.isInteger(n)));
  assert.equal(sceneKey(prior), sceneKey(next));
  assert.equal(fresh.restore({ c: saved.camera, slots: saved.slots, stack: saved.stack }), true);
  assert.equal(fresh.world.byId.get('R-103').center.y, before);
  assert.equal(fresh.world.byId.get('R-103').row.r.currentPlan, '2026-12-30');
  assert.deepEqual(fresh.world.slots, uninterrupted.world.slots);
  for (const [id, route] of uninterrupted.world.byId) {
    assert.equal(fresh.world.byId.get(id).center.y, route.center.y, id);
  }
  const slots = saved.slots;
  for (const bad of [slots.slice(1), slots.with(0, slots[1]), slots.with(0, -1), slots.with(0, 'secret'), slots.with(0, 1e20)]) {
    assert.equal(sanitizeScene(next, { ...saved, slots: bad }).slots, undefined);
  }
});

test('time pins resolve the authorized subject and its own observed instant, including proof seconds', () => {
  const v = make(4), driver = new CameraDriver(v, () => {});
  const proof = { req: 'R-104', kind: 'evidence', id: 'EVD-104-RETEST' };
  const run = driver.locationOf({ req: 'R-104', kind: 'event', id: 'CHECK-T-104-4-4-passed' });
  const anchor = driver.locationOf(proof);
  assert.match(run.label, /^17:12 /);
  assert.match(anchor.label, /^17:12:05 /);
  assert.ok(Math.abs((anchor.when - run.when) * 86400 - 5) < .001);
  assert.equal(driver.locationOf({ ...proof, req: 'R-101' }), undefined);
  assert.equal(driver.locationOf({ ...proof, revision: 'changed' }), undefined);
  assert.equal(driver.locationOf({ ...proof, cluster: [proof] }), undefined);
  assert.equal(driver.locationOf({ req: 'R-101', kind: 'evidence', id: 'EVD-101-2' }), undefined);
  assert.match(driver.locationOf({ req: 'R-101', kind: 'activity', id: 'ACT-REV2-R101-1' }).label, /^16:20 /);
  const data = structuredClone(v.snapshot);
  data.evidence.find(e => e.id === proof.id).observedAt = '2027-01-01T00:00:00Z';
  driver.reconcile(project(data, viewer));
  assert.equal(driver.locationOf(proof), undefined);
});

test('quick day checks return to the map but a version, selection or expanded proof retains its reading', () => {
  const doc = { req: 'R-101', kind: 'document', id: 'DOC-101-DESIGN' };
  const trigger = { action: 'actual' };
  const list = { menu: 'updates', summary: { kind: 'day' }, window: {} };
  const offsets = new Map();
  assert.equal(rememberReader([doc], offsets, list, trigger), undefined);
  assert.equal(rememberReader([doc], offsets, undefined, trigger), undefined);
  assert.ok(rememberReader([{ ...doc, id: doc.id + '-R3' }, doc], offsets, list, trigger));
  assert.ok(rememberReader([doc], offsets, { ...list, window: { filter: 'R-101' } }, trigger));
  offsets.set(1, { top: 54, proofOpen: true });
  const change = { kind: 'change', req: 'R-101', id: 'R-101/change/0' };
  const trip = rememberReader([change], offsets, list, { action: 'plan' });
  offsets.clear();
  assert.equal(trip.offsets.get(1).proofOpen, true);
  assert.equal(trip.offsets.get(1).top, 54);
  assert.equal(trip.trigger.action, 'plan');
});

const useMemoryStorage = t => {
  const stored = new Map(), prior = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, String(value)),
    removeItem: key => stored.delete(key), key: index => [...stored.keys()][index] ?? null,
    get length() { return stored.size; }
  } });
  t.after(() => prior ? Object.defineProperty(globalThis, 'sessionStorage', prior) : Reflect.deleteProperty(globalThis, 'sessionStorage'));
  return stored;
};
const phrase = '异常回滚步骤';

test('a layer choice keeps only allowlisted layer ids; explicit none survives, a vanished choice falls back to automatic', () => {
  const v = make();
  const plain = sanitizeScene(v, rawScene());
  assert.ok(!('enabled' in plain) && !('layerPreset' in plain), 'the default scene is unchanged');
  assert.equal(JSON.stringify(sanitizeScene(v, { ...rawScene(), enabled: null, layerPreset: null })), JSON.stringify(plain));
  const maxAdapter = 'adapter/' + 'a'.repeat(80);
  const tooLongAdapter = 'adapter/' + 'a'.repeat(81);
  const live = new Set(['tasks', 'documents', 'activity', 'adapter/qa.retest', maxAdapter]);
  const noisy = ['tasks', 'adapter/qa.retest', maxAdapter, tooLongAdapter, phrase, 'has space', 'tasks', 'x'.repeat(90), 7, null, { id: 'tasks' }, '-lead'];
  assert.deepEqual(sanitizeScene(v, { ...rawScene(), enabled: noisy }).enabled, ['tasks', 'adapter/qa.retest', maxAdapter]);
  assert.deepEqual(sanitizeScene(v, { ...rawScene(), enabled: [...noisy, 'unknown'] }, live).enabled, ['tasks', 'adapter/qa.retest', maxAdapter]);
  assert.deepEqual(sanitizeScene(v, { ...rawScene(), enabled: [] }, live).enabled, [], 'all layers off is a real choice');
  for (const gone of [['adapter/removed'], [phrase], 'tasks', { 0: 'tasks' }, 3]) {
    const restored = sanitizeScene(v, { ...rawScene(), enabled: gone }, live);
    assert.ok(restored && !('enabled' in restored), JSON.stringify(gone));
  }
  const many = Array.from({ length: 40 }, (_, i) => 'layer-' + i);
  assert.equal(sanitizeScene(v, { ...rawScene(), enabled: many }).enabled.length, 32);

  // Legacy layer IDs from earlier builds migrate cleanly to the 7-layer allowlist.
  const modern = new Set(['my-work', 'risks', 'tasks', 'deliverables', 'changes', 'agent-activity', 'people']);
  assert.deepEqual(sanitizeScene(v, { ...rawScene(), enabled: ['documents'] }, modern).enabled, ['deliverables']);
  assert.deepEqual(sanitizeScene(v, { ...rawScene(), enabled: ['activity'] }, modern).enabled, ['changes', 'agent-activity']);
  assert.deepEqual(sanitizeScene(v, { ...rawScene(), enabled: ['documents', 'activity', 'deliverables'] }, modern).enabled, ['deliverables', 'changes', 'agent-activity']);
});

test('a layer preset fails closed without an explicit allowlist and never accepts free text', () => {
  const v = make();
  assert.ok(!('layerPreset' in sanitizeScene(v, { ...rawScene(), layerPreset: 'my-work' })), 'omitted when no preset allowlist is supplied');
  assert.ok(!('layerPreset' in sanitizeScene(v, { ...rawScene(), layerPreset: 'acquisitiontarget' })));
  const presets = new Set(['today', 'my-work']);
  assert.equal(sanitizeScene(v, { ...rawScene(), layerPreset: 'today' }, undefined, presets).layerPreset, 'today');
  assert.equal(sanitizeScene(v, { ...rawScene(), layerPreset: 'my-work' }, undefined, presets).layerPreset, 'my-work');
  for (const bad of ['My Work', phrase, 'x'.repeat(40), '1st', 5, ['my-work'], '', 'unknown', 'acquisitiontarget']) {
    assert.ok(!('layerPreset' in sanitizeScene(v, { ...rawScene(), layerPreset: bad }, undefined, presets)), String(bad));
  }
});

test('a scene bundle keeps only allowlisted slot ids and sanitized scenes, without titles or search words', () => {
  const v = make();
  const dirty = { ...rawScene(), enabled: ['tasks', phrase], layerPreset: phrase, query: phrase };
  dirty.details[1].match = phrase;
  const raw = { version: 1, activeId: phrase, title: phrase, scenes: [
    { id: phrase, scene: rawScene() }, { id: 'Upper', scene: rawScene() }, { id: 'review', title: phrase, scene: dirty },
    { id: 'review', scene: rawScene() }, { id: 'broken', scene: { ...rawScene(), version: 2 } },
    ...Array.from({ length: 10 }, (_, i) => ({ id: 's' + i, scene: rawScene() }))
  ] };
  const bundle = sanitizeSceneBundle(v, raw);
  assert.equal(bundle.version, 1);
  assert.equal(bundle.activeId, 'review', 'an unknown active slot falls back to the first kept slot');
  assert.deepEqual(bundle.scenes.map(s => s.id), ['review', 's0', 's1', 's2', 's3', 's4', 's5', 's6']);
  assert.deepEqual(Object.keys(bundle).sort(), ['activeId', 'scenes', 'version']);
  assert.deepEqual(bundle.scenes.flatMap(s => Object.keys(s)).filter(k => k !== 'id' && k !== 'scene'), []);
  assert.deepEqual(bundle.scenes[0].scene.enabled, ['tasks']);
  assert.ok(!JSON.stringify(bundle).includes(phrase));
  assert.equal(sanitizeSceneBundle(v, { ...raw, activeId: 's3' }).activeId, 's3');
  for (const bad of [null, {}, { version: 2, activeId: 'a', scenes: [{ id: 'a', scene: rawScene() }] },
    { version: 1, activeId: 'a', scenes: [] }, { version: 1, activeId: 'a', scenes: [{ id: phrase, scene: rawScene() }] }]) {
    assert.equal(sanitizeSceneBundle(v, bad), undefined);
  }
  assert.ok(!('enabled' in sanitizeSceneBundle(v, { version: 1, activeId: 'a',
    scenes: [{ id: 'a', scene: { ...rawScene(), enabled: ['adapter/gone'] } }] }, new Set(['tasks'])).scenes[0].scene));
});

test('a legacy single scene upgrades to a default bundle without writing a bundle key', t => {
  const v = make(), stored = useMemoryStorage(t);
  assert.equal(loadSceneBundle(v), undefined);
  const legacy = rawScene();
  legacy.details[1].match = phrase;
  stored.set(sceneKey(v), JSON.stringify(legacy));
  const bundle = loadSceneBundle(v);
  assert.equal(bundle.activeId, 'default');
  assert.deepEqual(bundle.scenes.map(s => s.id), ['default']);
  assert.ok(!('scope' in bundle.scenes[0].scene));
  assert.deepEqual(bundle.scenes[0].scene, sanitizeScene(v, legacy));
  assert.equal(stored.has(sceneKey(v) + ':scenes'), false);
  assert.ok(!stored.get(sceneKey(v)).includes(phrase), 'the legacy entry is retired and rewritten clean');
});

test('saving bundles mirrors the active scene, drops the bundle key for a lone default, and is cleared with the scene', t => {
  const v = make(), stored = useMemoryStorage(t), key = sceneKey(v), scenesKey = key + ':scenes';
  assert.ok(scenesKey.startsWith(scenePrefix));
  stored.set('different-app', 'keep');
  const presets = new Set(['review']);
  const review = { ...rawScene(), camera: { ...camera, filter: 'late' }, enabled: ['documents'], layerPreset: 'review' };
  saveSceneBundle(v, { version: 1, activeId: 'review', scenes: [{ id: 'default', scene: rawScene() }, { id: 'review', scene: review }] }, undefined, presets);
  assert.ok(stored.has(scenesKey));
  assert.deepEqual(JSON.parse(stored.get(key)), sanitizeScene(v, review, undefined, presets), 'the single-scene key holds the active scene');
  assert.deepEqual(loadScene(v, undefined, presets).enabled, ['documents']);
  assert.equal(loadScene(v, undefined, presets).layerPreset, 'review');
  const loaded = loadSceneBundle(v, undefined, presets);
  assert.deepEqual(loaded.scenes.map(s => s.id), ['default', 'review']);
  assert.equal(loaded.activeId, 'review');
  assert.equal(loaded.scenes[1].scene.layerPreset, 'review');

  // A plain flush of the active scene is newer than its bundle copy.
  saveScene(v, { ...review, camera: { ...camera, filter: 'blocked' } });
  assert.equal(loadSceneBundle(v).scenes[1].scene.camera.filter, 'blocked');
  assert.equal(JSON.parse(stored.get(scenesKey)).scenes[1].scene.camera.filter, 'blocked');

  // Tampered bundle text is retired and rewritten clean on read.
  const tampered = JSON.parse(stored.get(scenesKey));
  tampered.title = phrase;
  tampered.scenes[0].scene.details[0].match = phrase;
  tampered.scenes.push({ id: phrase, scene: rawScene() });
  stored.set(scenesKey, JSON.stringify(tampered));
  assert.deepEqual(loadSceneBundle(v).scenes.map(s => s.id), ['default', 'review']);
  assert.ok(!stored.get(scenesKey).includes(phrase));
  stored.set(scenesKey, '{not json');
  assert.deepEqual(loadSceneBundle(v).scenes.map(s => s.id), ['default'], 'unreadable bundles fall back to the active scene');
  assert.equal(stored.has(scenesKey), false);

  saveSceneBundle(v, { version: 1, activeId: 'review', scenes: [{ id: 'default', scene: rawScene() }, { id: 'review', scene: review }] });
  saveSceneBundle(v, { version: 1, activeId: 'default', scenes: [{ id: 'default', scene: rawScene() }] });
  assert.equal(stored.has(scenesKey), false, 'a lone default scene removes the stale bundle key');
  assert.deepEqual(JSON.parse(stored.get(key)), sanitizeScene(v, rawScene()));

  saveSceneBundle(v, { version: 1, activeId: 'review', scenes: [{ id: 'default', scene: rawScene() }, { id: 'review', scene: review }] });
  assert.ok(stored.has(key) && stored.has(scenesKey));
  clearSceneStorage();
  assert.deepEqual([...stored], [['different-app', 'keep']], 'both keys are wiped synchronously');
  assert.equal(loadSceneBundle(v), undefined);
});

test('reference resolution is pure: a parent hint narrows a match but never moves an object', () => {
  const v = make();
  const task = v.tasks.get('T-101-2-1');
  const resolved = resolveTarget(v, { kind: 'task', id: task.id });
  assert.equal(resolved.req, task.requirementId);
  assert.equal(resolveTarget(v, { kind: 'task', id: task.id, phase: task.phaseId }).id, task.id);
  assert.equal(resolveTarget(v, { kind: 'task', id: task.id, phase: 'P-OTHER' }), undefined);
  assert.equal(resolveTarget(v, { kind: 'task', id: task.id, req: 'R-104' }), undefined);
  assert.equal(resolveTarget(v, { kind: 'task', id: task.id, req: 'R-MISSING' }), undefined);
  assert.equal(resolveTarget(v, { kind: 'task', id: 'T-REVOKED' }), undefined);
  assert.equal(resolveTarget(v, { kind: 'document', id: 'DOC-101-DESIGN', task: 'T-104-4-4' }), undefined);
  const doc = resolveTarget(v, { kind: 'document', id: 'DOC-101-DESIGN', req: 'R-101' });
  assert.equal(doc.req, 'R-101');
  assert.ok(doc.revision, 'documents are bound to the open edition');
  assert.deepEqual(rebindTargets(v, [{ kind: 'task', id: task.id }, { kind: 'task', id: 'T-REVOKED' },
    { kind: 'document', id: 'DOC-101-DESIGN', req: 'R-101' }]).map(t => t.id), [task.id, 'DOC-101-DESIGN']);
});
