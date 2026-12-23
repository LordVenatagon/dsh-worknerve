import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/data.ts';
import { createObservation } from '../../packages/dsh-plugin/src/client/workspace/observation.ts';

const viewer = { personId: 'P-ZHOU', binding: 'synthetic-demo' };
function make(version = 1, who = viewer) {
  return project({ ...buildBuiltinNextGenRevision(version), schema: 'worknerve.nextgen.workspace.v1',
    version, digest: 'observation-' + version }, who);
}

test('one authorized observation from personal work to a document and back, without browser globals', () => {
  for (const key of ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'])
    assert.equal(typeof globalThis[key], 'undefined');
  const s = createObservation(make());
  let notices = 0;
  const off = s.subscribe(() => notices++);
  const initial = s.context().camera;
  const item = s.mine().current.find(t => t.reqId === 'R-104');
  const req = s.search(item.reqId).find(t => t.kind === 'requirement' && t.id === item.reqId);
  const phase = { kind: 'phase', id: item.phaseId, req: item.reqId };
  const task = { kind: 'task', id: item.id, req: item.reqId, phase: phase.id };
  const doc = s.describe(task).documents[0];
  assert.equal(s.describe(req).action, 'enter');
  assert.equal(s.describe(phase).phase.tasks.some(t => t.id === task.id), true);
  assert.equal(s.describe(doc).document.id, 'DOC-104-1');
  assert.equal(s.context().canGoBack, false);
  assert.equal(notices, 0);
  for (const t of [req, phase, task]) {
    assert.equal(s.visit(t), 'done');
    assert.equal(s.context().selected.id, t.id);
  }
  assert.equal(s.visit(doc), 'done');
  assert.equal(s.context().details.at(-1).id, doc.id);
  assert.equal(s.select(['documents']), 'done');
  assert.equal(s.layers().pick({ req: req.id }).every(x => x.target.kind === 'document'), true);
  s.compare(task);
  s.fix(req.id, doc);
  const saved = s.scene();
  s.select(null);
  s.close();
  assert.equal(s.restore(saved), true);
  assert.deepEqual(s.layers().enabled, ['documents']);
  assert.equal(s.context().details.at(-1).id, doc.id);
  assert.equal(s.context().compared[0].id, task.id);
  assert.equal(s.context().fixed.get(req.id).id, doc.id);
  for (const expected of [task.id, phase.id, req.id, '']) {
    assert.equal(s.previous(), 'done');
    assert.equal(s.context().camera.key, expected);
  }
  for (const field of ['x', 'y', 'z', 'time', 'filter']) assert.equal(s.context().camera[field], initial[field]);
  assert.equal(s.previous(), 'unavailable');
  assert.ok(notices > 0);
  off();
});

test('refused targets, unrelated documents and foreign scenes do not mutate the observation', () => {
  const s = createObservation(make());
  const item = s.mine().current[0];
  const task = { kind: 'task', id: item.id, req: item.reqId };
  const before = s.scene();
  for (const t of [{ ...task, kind: 'phase' }, { ...task, req: 'R-104' }, { ...task, phase: 'PH-104-4' },
    { kind: 'document', id: 'DOC-104-1', req: 'R-104', task: item.id }]) {
    assert.equal(s.visit(t), 'unavailable');
  }
  assert.equal(s.camera.find({ ...task, kind: 'phase', req: 'OTHER' }), undefined);
  assert.equal(s.select(['unknown']), 'unavailable');
  assert.equal(s.restore({ ...before, scope: 'another viewer' }), false);
  assert.equal(s.restore({ ...before, camera: { ...before.camera, x: NaN } }), false);
  assert.deepEqual(s.scene(), before);
});

test('replacing a view rebinds observations, revocation and disposal end pending operations', async () => {
  for (const reason of ['revoked', 'disposed', 'interrupted']) {
    const owner = new AbortController();
    const s = createObservation(make(), [], owner.signal);
    const req = { kind: 'requirement', id: 'R-104' };
    s.replace(make(2));
    assert.equal(s.context().view.snapshot.version, 2);
    // Hold one animation frame, with no DOM or simulated browser globals.
    let step;
    s.camera.host = { now: () => 0, frame: fn => { step = fn; return 1; }, cancel() {}, origin: () => ({}) };
    const result = s.visit(req);
    if (reason === 'revoked') owner.abort();
    else if (reason === 'disposed') s.dispose();
    else s.camera.stop();
    step(1000);
    assert.equal(await result, reason);
    if (reason === 'interrupted') continue;
    assert.equal(s.status, reason);
    assert.equal(s.context(), undefined);
    assert.equal(s.scene(), undefined);
    assert.equal(s.visit(req), reason);
    assert.deepEqual(s.search('R-104'), []);
    assert.equal(s.mine(), undefined);
  }
});
