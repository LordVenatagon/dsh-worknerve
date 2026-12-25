import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { createObservation } from '../../packages/dsh-plugin/src/client/workspace/session/observation.ts';
import { sanitizeScene } from '../../packages/dsh-plugin/src/client/workspace/session/scene.ts';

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
  assert.equal(s.layers().pick({ req: req.id }).every(x => x.target.kind === 'document' || x.target.kind === 'evidence'), true);
  s.compare(task);
  s.fix(req.id, doc);
  const saved = s.scene();
  s.select(null);
  s.close();
  assert.equal(s.restore(saved), true);
  assert.deepEqual(s.layers().enabled, ['deliverables']);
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

function createManualHost() {
  let time = 0, nextId = 1;
  const frames = new Map();
  const host = {
    width: 1440,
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
      const [id, fn] = frames.entries().next().value ?? [];
      if (id == null) return false;
      frames.delete(id);
      fn(now);
      return true;
    },
    flush(stepMs = 500) {
      let count = 0;
      while (frames.size && count < 10) {
        this.runNext(time + stepMs);
        count++;
      }
      return count;
    },
    get pending() { return frames.size; }
  };
  return host;
}

test('full ADR-0003 workspace operations flow cleanly without browser globals', () => {
  for (const key of ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'])
    assert.equal(typeof globalThis[key], 'undefined');
  const v = make(4);
  const s = createObservation(v);
  let notices = 0;
  s.subscribe(() => notices++);
  const initial = s.context().camera;

  // filter & trace
  assert.equal(s.filter('completed'), 'done');
  assert.equal(s.context().camera.filter, 'completed');
  assert.equal(s.filter('active'), 'done');
  const person = [...v.people.values()][0];
  assert.equal(s.trace({ kind: 'person', id: person.id }), 'done');
  assert.deepEqual(s.context().camera.trace, { kind: 'person', id: person.id });
  assert.equal(s.trace(null), 'done');
  assert.equal(s.context().camera.trace, null);

  // current & returnToPhase & adjacent
  assert.equal(s.current('R-104'), 'done');
  assert.equal(s.camera.row.r.id, 'R-104');
  const startStage = s.camera.local.stage.id;
  const stops = s.camera.local.route.stops;
  const idx = stops.findIndex(st => st.id === startStage);
  const dir = idx > 0 ? -1 : 1;
  assert.equal(s.adjacent(dir), 'done');
  assert.equal(s.camera.local.stage.id, stops[idx + dir].id);

  // visit a task inside current phase, followEvent, returnToPhase
  const phase = s.camera.local.stage;
  const targetTask = [...v.tasks.values()].find(t => t.phaseId === phase.id && v.taskHistory.get(t.id)?.length)
    ?? [...v.tasks.values()].find(t => t.requirementId === 'R-104' && v.taskHistory.get(t.id)?.length);
  const event = v.taskHistory.get(targetTask.id)[0];
  assert.equal(s.followEvent(targetTask.id, event.id), 'done');
  assert.equal(s.context().camera.key, targetTask.id);
  assert.equal(s.context().camera.event, event.id);
  assert.equal(s.returnToPhase(), 'done');
  assert.equal(s.context().camera.key, targetTask.phaseId);

  // locateDay, fit, now, returnToMap, back, reset
  assert.equal(s.returnToMap(), 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.locateDay(1000000), 'done');
  assert.equal(s.fit(), 'done');
  assert.equal(s.now(), 'done');
  assert.equal(s.back(), 'done');
  assert.equal(s.reset(), 'done');
  for (const field of ['x', 'y', 'z', 'time', 'filter']) assert.equal(s.context().camera[field], initial[field]);
  assert.equal(s.context().canGoBack, false);
  assert.ok(notices > 0);
});

test('consecutive navigation interruptions keep origin bookmark and rollback cleanly on stop', async () => {
  const v = make();
  const s = createObservation(v);
  const host = createManualHost();
  s.camera.host = host;
  const overview = s.context().camera;

  // Case A: stop() before frame 1 during visit(R-104)
  const beforeFrame = s.visit({ kind: 'requirement', id: 'R-104' });
  let staleFrame;
  const captureHost = { ...host, frame: fn => { staleFrame = fn; return host.frame(fn); } };
  s.camera.host = captureHost;
  s.stop('interrupted');
  assert.equal(await beforeFrame, 'interrupted');
  assert.equal(s.camera.stack.length, 0);
  assert.equal(s.context().canGoBack, false);
  assert.equal(s.context().camera.key, overview.key);
  assert.equal(s.context().camera.x, overview.x);

  // Case B: stop() before frame 1 during overview now()
  const nowBeforeFrame = s.now();
  s.stop('interrupted');
  assert.equal(await nowBeforeFrame, 'interrupted');
  assert.equal(s.camera.stack.length, 0);
  assert.equal(s.context().canGoBack, false);
  assert.equal(s.context().camera.x, overview.x);

  // Case C: stop() mid-flight during overview now() keeps visual x and origin bookmark
  const nowMid = s.now();
  host.runNext(host.now() + 100);
  const midX = s.camera.c.x;
  assert.notEqual(midX, overview.x);
  let stopNotices = 0;
  const offStop = s.subscribe(() => stopNotices++);
  s.stop('interrupted');
  offStop();
  assert.equal(await nowMid, 'interrupted');
  assert.equal(s.context().camera.x, midX);
  assert.equal(s.camera.c.x, midX);
  assert.equal(s.camera.stack.length, 1);
  assert.ok(stopNotices > 0);
  const backFromNow = s.reset();
  host.flush();
  assert.equal(await backFromNow, 'done');

  // Case D: stop() mid-flight during visit(R-104) restores origin camera & stack; late frame ignored
  const midFlight = s.visit({ kind: 'requirement', id: 'R-104' });
  assert.equal(typeof staleFrame, 'function');
  staleFrame(host.now() + 150);
  assert.equal(s.camera.c.key, 'R-104');
  s.stop('interrupted');
  staleFrame(host.now() + 1000);
  assert.equal(await midFlight, 'interrupted');
  assert.equal(s.camera.stack.length, 0);
  assert.equal(s.context().canGoBack, false);
  assert.equal(s.camera.c.key, '');
  assert.equal(s.camera.c.x, overview.x);
  assert.equal(s.camera.c.y, overview.y);

  // Case E: lateral sibling retargeting Overview -> R-105 [in-flight] -> R-104 [in-flight] -> R-101 [settles]
  const p1 = s.visit({ kind: 'requirement', id: 'R-105' });
  const p1Frame = staleFrame;
  p1Frame(host.now() + 80);
  const p2 = s.visit({ kind: 'requirement', id: 'R-104' });
  host.runNext(host.now() + 80);
  const p3 = s.visit({ kind: 'requirement', id: 'R-101' });
  p1Frame(host.now() + 1000);
  host.flush();
  assert.equal(await p1, 'interrupted');
  assert.equal(await p2, 'interrupted');
  assert.equal(await p3, 'done');
  assert.equal(s.context().camera.key, 'R-101');
  assert.equal(s.camera.stack.length, 1);
  assert.equal(s.camera.stack[0].c.key, '');
  const backToOverview = s.previous();
  host.flush();
  assert.equal(await backToOverview, 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.camera.stack.length, 0);
  assert.equal(s.context().canGoBack, false);

  // Case E2: hierarchical mid-flight drill-down Overview -> PH-104-4 [in-flight] -> CHECK-T-104-4-4-failed
  const d1 = s.visit({ kind: 'phase', id: 'PH-104-4', req: 'R-104' });
  host.runNext(host.now() + 80);
  assert.equal(s.camera.c.key, 'PH-104-4');
  const d2 = s.visit({ kind: 'event', id: 'CHECK-T-104-4-4-failed', req: 'R-104' });
  host.flush();
  assert.equal(await d1, 'interrupted');
  assert.equal(await d2, 'done');
  assert.equal(s.context().camera.key, 'T-104-4-4');
  assert.equal(s.context().camera.event, 'CHECK-T-104-4-4-failed');
  assert.deepEqual(s.camera.stack.map(b => b.c.key), ['', 'PH-104-4']);
  const backToPhase = s.previous();
  host.flush();
  assert.equal(await backToPhase, 'done');
  assert.equal(s.context().camera.key, 'PH-104-4');
  assert.deepEqual(s.camera.stack.map(b => b.c.key), ['']);
  const backFromPhase = s.previous();
  host.flush();
  assert.equal(await backFromPhase, 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.camera.stack.length, 0);

  // Case E2 (stop rollback): Overview -> PH-104-4 [in-flight] -> CHECK-T-104-4-4-failed [in-flight] -> stop() rolls back to PH-104-4
  const s1 = s.visit({ kind: 'phase', id: 'PH-104-4', req: 'R-104' });
  host.runNext(host.now() + 80);
  const s2 = s.visit({ kind: 'event', id: 'CHECK-T-104-4-4-failed', req: 'R-104' });
  host.runNext(host.now() + 80);
  assert.equal(s.camera.c.key, 'T-104-4-4');
  s.stop('interrupted');
  assert.equal(await s1, 'interrupted');
  assert.equal(await s2, 'interrupted');
  assert.equal(s.context().camera.key, 'PH-104-4');
  assert.deepEqual(s.camera.stack.map(b => b.c.key), ['']);
  const backAfterStop = s.previous();
  host.flush();
  assert.equal(await backAfterStop, 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.camera.stack.length, 0);
  assert.equal(s.context().canGoBack, false);

  // Case F: interruption while reading a document restores origin and open document
  const doc = { kind: 'document', id: 'DOC-104-1', req: 'R-104' };
  const docList = { menu: 'mine', place: { target: doc, index: 0, top: 24 } };
  assert.equal(s.open(doc, docList), 'done');
  const v1 = s.visit({ kind: 'requirement', id: 'R-105' });
  host.runNext(host.now() + 60);
  const v2 = s.visit({ kind: 'requirement', id: 'R-104' });
  host.flush();
  assert.equal(await v1, 'interrupted');
  assert.equal(await v2, 'done');
  assert.equal(s.camera.stack.length, 1);
  assert.equal(s.context().details.length, 0);
  const restoreDoc = s.previous();
  host.flush();
  assert.equal(await restoreDoc, 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.context().details.at(-1)?.id, doc.id);
  assert.deepEqual(s.context().origin, docList);
  s.close();

  // Case G: visit(..., inspect=true) does not leave stale details when interrupted; commits on done
  const inspectInterrupted = s.visit({ kind: 'requirement', id: 'R-104' }, undefined, true);
  assert.equal(s.context().details.length, 0);
  const inspectWinner = s.visit({ kind: 'requirement', id: 'R-105' }, undefined, true);
  assert.equal(s.context().details.length, 0);
  host.flush();
  assert.equal(await inspectInterrupted, 'interrupted');
  assert.equal(await inspectWinner, 'done');
  assert.deepEqual(s.context().details.map(t => t.id), ['R-105']);
  s.close();

  // Case H: inspect interrupted by stop() leaves no details
  const inspectStopped = s.visit({ kind: 'requirement', id: 'R-104' }, undefined, true);
  host.runNext(host.now() + 50);
  s.stop('interrupted');
  assert.equal(await inspectStopped, 'interrupted');
  assert.equal(s.context().details.length, 0);
  assert.equal(s.camera.c.key, 'R-105');

  // Case I: consecutive previous() / back() during return flight unwinds stack cleanly
  const rReset = s.reset();
  host.flush();
  await rReset;
  const g1 = s.visit({ kind: 'requirement', id: 'R-104' });
  host.flush();
  await g1;
  const g2 = s.visit({ kind: 'phase', id: 'PH-104-3', req: 'R-104' });
  host.flush();
  await g2;
  assert.equal(s.camera.stack.length, 2);
  const b1 = s.previous();
  host.runNext(host.now() + 80);
  const b2 = s.previous();
  host.flush();
  assert.equal(await b1, 'interrupted');
  assert.equal(await b2, 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.camera.stack.length, 0);
  assert.equal(s.context().canGoBack, false);
});

test('invalid arguments never mutate details/origin and all new operations fail closed after end', () => {
  const v = make(4);
  const s = createObservation(v);
  const doc = { kind: 'document', id: 'DOC-104-1', req: 'R-104' };
  const docList = { menu: 'mine', place: { target: doc, index: 0, top: 10 } };
  assert.equal(s.open(doc, docList), 'done');
  const completedReq = v.rows.find(r => r.r.lifecycle === 'completed')?.r.id;
  assert.ok(completedReq);
  const foreignEvent = v.taskHistory.get('T-104-4-4')[0].id;
  const before = s.scene();
  let notices = 0;
  s.subscribe(() => notices++);

  assert.equal(s.filter('bogus'), 'unavailable');
  assert.equal(s.trace({ kind: 'person', id: 'P-MISSING' }), 'unavailable');
  assert.equal(s.current('R-MISSING'), 'unavailable');
  assert.equal(s.locateDay(NaN), 'unavailable');
  assert.equal(s.locateDay(Infinity), 'unavailable');
  assert.equal(s.followEvent('T-MISSING', foreignEvent), 'unavailable');
  assert.equal(s.followEvent('T-104-3-3', foreignEvent), 'unavailable');
  assert.equal(s.adjacent(-1), 'unavailable');
  assert.equal(s.adjacent(1), 'unavailable');
  assert.equal(s.returnToPhase(), 'unavailable');
  assert.equal(notices, 0);
  assert.deepEqual(s.context().details.map(t => t.id), [doc.id]);
  assert.deepEqual(s.context().origin, docList);
  assert.deepEqual(s.scene(), before);

  // current() on a valid requirement in another filter switches cleanly
  assert.equal(s.current(completedReq), 'done');
  assert.equal(s.context().camera.filter, 'completed');
  assert.equal(s.camera.row.r.id, completedReq);
  assert.equal(s.reset(), 'done');

  // Move to last phase and confirm adjacent(1) fails without clearing details
  assert.equal(s.visit({ kind: 'requirement', id: 'R-104' }), 'done');
  const stops = s.camera.world.byId.get('R-104').stops;
  assert.equal(s.visit({ kind: 'phase', id: stops.at(-1).id, req: 'R-104' }), 'done');
  assert.equal(s.open(doc, docList), 'done');
  assert.equal(s.adjacent(1), 'unavailable');
  assert.equal(s.adjacent(0), 'unavailable');
  assert.deepEqual(s.context().details.map(t => t.id), [doc.id]);
  assert.deepEqual(s.context().origin, docList);

  for (const reason of ['revoked', 'disposed']) {
    const owner = new AbortController();
    const endedObs = createObservation(v, [], owner.signal);
    if (reason === 'revoked') owner.abort();
    else endedObs.dispose();
    assert.equal(endedObs.followEvent('T-104-4-4', foreignEvent), reason);
    assert.equal(endedObs.current('R-104'), reason);
    assert.equal(endedObs.returnToPhase(), reason);
    assert.equal(endedObs.returnToMap(), reason);
    assert.equal(endedObs.reset(), reason);
    assert.equal(endedObs.fit(), reason);
    assert.equal(endedObs.now(), reason);
    assert.equal(endedObs.filter('all'), reason);
    assert.equal(endedObs.trace(null), reason);
    assert.equal(endedObs.adjacent(1), reason);
    assert.equal(endedObs.locateDay(0), reason);
    assert.equal(endedObs.back(), reason);
    endedObs.stop('interrupted');
    assert.equal(endedObs.status, reason);
  }
});

test('Stage 4 adversarial regressions: rollback, followEvent, pan/zoom/observation, compare/fix, reconcile, stop & silent revoke', async () => {
  const v = make(4);
  const doc = { kind: 'document', id: 'DOC-104-1', req: 'R-104' };
  const docList = { menu: 'mine', place: { target: doc, index: 0, top: 18 } };

  // Counterexample 1: stop('interrupted') restores details, origin, memory, and stack
  {
    const s = createObservation(v);
    const host = createManualHost();
    s.camera.host = host;

    // 1a: open(doc, docList) -> visit(R-105) [before f1] -> stop('interrupted')
    assert.equal(s.open(doc, docList), 'done');
    const pBefore = s.visit({ kind: 'requirement', id: 'R-105' });
    assert.equal(s.context().details.length, 0);
    s.stop('interrupted');
    assert.equal(await pBefore, 'interrupted');
    assert.equal(s.camera.c.key, '');
    assert.equal(s.camera.stack.length, 0);
    assert.deepEqual(s.context().details.map(t => t.id), [doc.id]);
    assert.deepEqual(s.context().origin, docList);

    // 1b: open(doc, docList) -> visit(R-105) [after f1] -> stop('interrupted')
    const pAfter = s.visit({ kind: 'requirement', id: 'R-105' });
    host.runNext(host.now() + 100);
    assert.equal(s.camera.c.key, 'R-105');
    s.stop('interrupted');
    assert.equal(await pAfter, 'interrupted');
    assert.equal(s.camera.c.key, '');
    assert.equal(s.camera.stack.length, 0);
    assert.deepEqual(s.context().details.map(t => t.id), [doc.id]);
    assert.deepEqual(s.context().origin, docList);

    // 1c: open(doc, docList) -> visit(R-105) [in-flight] -> visit(R-104) [in-flight] -> stop('interrupted')
    const c1 = s.visit({ kind: 'requirement', id: 'R-105' });
    host.runNext(host.now() + 60);
    const c2 = s.visit({ kind: 'requirement', id: 'R-104' });
    host.runNext(host.now() + 60);
    s.stop('interrupted');
    assert.equal(await c1, 'interrupted');
    assert.equal(await c2, 'interrupted');
    assert.equal(s.camera.c.key, '');
    assert.equal(s.camera.stack.length, 0);
    assert.deepEqual(s.context().details.map(t => t.id), [doc.id]);
    assert.deepEqual(s.context().origin, docList);
    s.close();

    // 1d: R-104 + open(doc, docList) -> visit(PH-104-3) [after f1] -> stop('interrupted')
    const enterR104 = s.visit({ kind: 'requirement', id: 'R-104' });
    host.flush();
    assert.equal(await enterR104, 'done');
    assert.equal(s.open(doc, docList), 'done');
    const pPhase = s.visit({ kind: 'phase', id: 'PH-104-3', req: 'R-104' });
    host.runNext(host.now() + 100);
    assert.equal(s.camera.c.key, 'PH-104-3');
    s.stop('interrupted');
    assert.equal(await pPhase, 'interrupted');
    assert.equal(s.camera.c.key, 'R-104');
    assert.equal(s.camera.stack.length, 1);
    assert.equal(s.camera.stack[0].c.key, '');
    assert.deepEqual(s.context().details.map(t => t.id), [doc.id]);
    assert.deepEqual(s.context().origin, docList);
  }

  // Counterexample 2: mid-flight followEvent settles to true phaseWindow & leaves no phantom stack entry
  {
    const taskId = 'T-104-3-3';
    const task = v.tasks.get(taskId);
    const ev = v.taskHistory.get(taskId)[0].id;

    // Baseline direct followEvent from overview
    const ref = createObservation(v);
    assert.equal(ref.followEvent(taskId, ev), 'done');
    const expectedCam = ref.context().camera;

    // 2a: Overview -> visit(task) [after f1] -> followEvent(task, ev)
    const s = createObservation(v);
    const host = createManualHost();
    s.camera.host = host;
    const pVisit = s.visit({ kind: 'task', id: taskId, req: task.requirementId, phase: task.phaseId });
    host.runNext(host.now() + 80);
    assert.equal(s.camera.c.key, taskId);
    assert.ok(Math.abs(s.camera.c.z - expectedCam.z) > 0.05, 'mid-flight z should be half-zoomed before followEvent');
    const pFollow = s.followEvent(taskId, ev);
    host.flush();
    assert.equal(await pVisit, 'interrupted');
    assert.equal(await pFollow, 'done');
    assert.equal(s.camera.c.key, taskId);
    assert.equal(s.camera.c.event, ev);
    assert.ok(Math.abs(s.camera.c.z - expectedCam.z) < 0.001);
    assert.ok(Math.abs(s.camera.c.x - expectedCam.x) < 0.001);
    assert.ok(Math.abs(s.camera.c.y - expectedCam.y) < 0.001);
    assert.equal(s.camera.stack.length, 1);
    assert.equal(s.camera.stack[0].c.key, '');

    // 2b: at task+ev -> visit(R-105) [before f1] -> followEvent(task, ev) leaves no phantom stack entry
    const pLeave = s.visit({ kind: 'requirement', id: 'R-105' });
    const pStay = s.followEvent(taskId, ev);
    host.flush();
    assert.equal(await pLeave, 'interrupted');
    assert.equal(await pStay, 'done');
    assert.equal(s.camera.c.key, taskId);
    assert.equal(s.camera.c.event, ev);
    assert.equal(s.camera.stack.length, 1);
    assert.equal(s.camera.stack[0].c.key, '');
  }

  // Counterexample 3: pan/zoom rollback mid-flight; locateDay/trace/jump use observation
  {
    const s = createObservation(v);
    const host = createManualHost();
    s.camera.host = host;
    const overview = { ...s.camera.c };

    // 3a: visit(R-104) [before f1] -> pan(-40, 0) leaves empty stack
    const p1 = s.visit({ kind: 'requirement', id: 'R-104' });
    s.camera.pan(-40, 0);
    assert.equal(await p1, 'interrupted');
    assert.equal(s.camera.stack.length, 0);
    assert.equal(s.camera.c.key, '');
    assert.notEqual(s.camera.c.x, overview.x);

    // 3b: visit(R-104) [after f1] -> zoom rolls back cleanly instead of stranding half-zoomed R-104
    const r0 = s.reset();
    host.flush();
    await r0;
    const p2 = s.visit({ kind: 'requirement', id: 'R-104' });
    host.runNext(host.now() + 100);
    assert.equal(s.camera.c.key, 'R-104');
    s.camera.zoom({ x: 720, y: 390 }, 1.25, 'both', true);
    assert.equal(await p2, 'interrupted');
    assert.equal(s.camera.stack.length, 0);
    assert.equal(s.camera.c.key, '');

    // 3c: visit(R-104) [after f1] -> locateDay / trace(null) / jump use observation (settled R-104), not half-zoomed c
    const refR104 = createObservation(v);
    assert.equal(refR104.visit({ kind: 'requirement', id: 'R-104' }), 'done');
    const settledR104 = refR104.context().camera;

    for (const op of ['locateDay', 'traceNull', 'jump']) {
      const r = s.reset();
      host.flush();
      await r;
      const pv = s.visit({ kind: 'requirement', id: 'R-104' });
      host.runNext(host.now() + 80);
      assert.ok(Math.abs(s.camera.c.z - settledR104.z) > 0.05);
      let next;
      if (op === 'locateDay') next = s.locateDay(Math.round(settledR104.x / 22));
      else if (op === 'traceNull') next = s.trace(null);
      else next = s.camera.jump({ x: settledR104.x, y: settledR104.y });
      host.flush();
      assert.equal(await pv, 'interrupted');
      assert.equal(await next, 'done');
      assert.ok(Math.abs(s.camera.c.z - settledR104.z) < 0.001, `${op} should preserve settled R-104 zoom`);
    }

    // 3d: filter('late') [before f1] -> trace(person) uses observation filter 'late', not transient 'active'
    const lateRows = v.filtered('late');
    const personId = lateRows[0]?.peopleIds[0] ?? [...v.people.keys()][0];
    const rReset = s.reset();
    host.flush();
    await rReset;
    const pFilter = s.filter('late');
    assert.equal(s.camera.c.filter, 'active');
    assert.equal(s.camera.observation.filter, 'late');
    const pTrace = s.trace({ kind: 'person', id: personId });
    host.flush();
    assert.equal(await pFilter, 'interrupted');
    assert.equal(await pTrace, 'done');
    assert.equal(s.camera.c.filter, 'late');
  }

  // Counterexample 4: compare/fix strict validation and no-op guards
  {
    const s = createObservation(v);
    let notices = 0;
    s.subscribe(() => notices++);

    s.compare({ kind: 'task', id: 'T-104-3-3', req: 'R-105' });
    assert.equal(s.context().compared.length, 0);
    assert.equal(notices, 0);

    s.fix('R-104', { kind: 'person', id: 'P-LIN' });
    assert.equal(s.context().fixed.size, 0);
    assert.equal(notices, 0);

    const sysId = [...v.systems.keys()][0];
    if (sysId) {
      s.fix('R-104', { kind: 'system', id: sysId });
      assert.equal(s.context().fixed.size, 0);
      assert.equal(notices, 0);
    }

    s.compare();
    s.fix('R-MISSING');
    s.fix('R-104');
    assert.equal(notices, 0);

    // Valid compare/fix and clear still work and notify
    s.compare({ kind: 'task', id: 'T-104-3-3', req: 'R-104' });
    assert.equal(s.context().compared.length, 1);
    assert.equal(notices, 1);
    s.compare();
    assert.equal(s.context().compared.length, 0);
    assert.equal(notices, 2);

    s.fix('R-104', doc);
    assert.equal(s.context().fixed.get('R-104')?.id, doc.id);
    assert.equal(notices, 3);
    s.fix('R-104');
    assert.equal(s.context().fixed.size, 0);
    assert.equal(notices, 4);
  }

  // Counterexample 5: visit(R-104) [after f1] -> replace(v2WithoutR104) rolls back cleanly
  {
    const s = createObservation(v);
    const host = createManualHost();
    s.camera.host = host;

    const pVisit = s.visit({ kind: 'requirement', id: 'R-104' });
    host.runNext(host.now() + 100);
    assert.equal(s.camera.c.key, 'R-104');
    assert.equal(s.camera.stack.length, 1);

    const base2 = buildBuiltinNextGenRevision(2);
    const withoutR104 = project({
      ...base2,
      requirements: base2.requirements.filter(r => r.id !== 'R-104'),
      schema: 'worknerve.nextgen.workspace.v1',
      version: 99,
      digest: 'without-r104'
    }, viewer);
    assert.equal(s.replace(withoutR104), 'done');
    assert.equal(await pVisit, 'interrupted');
    assert.equal(s.context().camera.key, '');
    assert.equal(s.camera.stack.length, 0);
    assert.equal(s.context().canGoBack, false);
  }

  // Counterexample 6 + Non-Blocking #1: nav.stop() notifies on now(), back(false,false) clears origin, zoomStep onBack, silent revoke
  {
    const s = createObservation(v);
    const host = createManualHost();
    s.camera.host = host;

    // 6a: now() [after f1] -> nav.stop() emits notification as moving turns false
    const pNow = s.now();
    host.runNext(host.now() + 80);
    assert.equal(s.camera.moving, true);
    let notices = 0;
    const off = s.subscribe(() => notices++);
    s.camera.stop();
    off();
    assert.equal(await pNow, 'interrupted');
    assert.equal(s.camera.moving, false);
    assert.ok(notices > 0);

    // 6b: zoomStep(< 1) at atFrame stays pure zoom (never triggers onBack); explicit back(false, false) clears stale origin
    const r = s.reset();
    host.flush();
    await r;
    const enter = s.visit({ kind: 'requirement', id: 'R-104' });
    host.flush();
    await enter;
    assert.equal(s.open(doc, docList), 'done');
    assert.deepEqual(s.context().origin, docList);
    let customBackCalled = 0;
    s.camera.zoomStep(0.8, 'both', () => { customBackCalled++; });
    assert.equal(customBackCalled, 0);
    assert.equal(s.context().camera.key, 'R-104');
    const pBack = s.camera.back(false, false);
    host.flush();
    assert.equal(await pBack, 'done');
    assert.equal(s.context().origin, undefined);

    // Non-Blocking #1: silent replace(differentViewer, false) revokes without notifying listeners
    let revokeNotices = 0;
    s.subscribe(() => revokeNotices++);
    const other = make(2, { personId: 'P-LIN', binding: 'synthetic-demo' });
    assert.equal(s.replace(other, false), 'revoked');
    assert.equal(s.status, 'revoked');
    assert.equal(revokeNotices, 0);
  }

  // Departed retarget-back-to-origin rollback regressions (A7a/A7b/A7c, EXTRA-1, EXTRA-2)
  {
    const s = createObservation(v);
    const host = createManualHost();
    s.camera.host = host;

    // A7a/A7b: R-104 -> visit(PH-104-3) [after f1] -> visit(R-104) [before f1 AND after f1] -> stop('interrupted') & pan(40, 0)
    const enterR104 = s.visit({ kind: 'requirement', id: 'R-104' });
    host.flush();
    assert.equal(await enterR104, 'done');
    const trueR104 = { ...s.camera.c };

    for (const mode of ['beforeF1Stop', 'afterF1Stop', 'afterF1Pan']) {
      const pDepart = s.visit({ kind: 'phase', id: 'PH-104-3', req: 'R-104' });
      host.runNext(host.now() + 100);
      assert.equal(s.camera.c.key, 'PH-104-3');
      const pBack = s.visit({ kind: 'requirement', id: 'R-104' });
      if (mode !== 'beforeF1Stop') {
        host.runNext(host.now() + 80);
        assert.equal(s.camera.c.key, 'R-104');
        assert.ok(Math.abs(s.camera.c.z - trueR104.z) > 0.01);
      }
      if (mode === 'afterF1Pan') s.camera.pan(40, 0);
      else s.stop('interrupted');
      assert.equal(await pDepart, 'interrupted');
      assert.equal(await pBack, 'interrupted');
      assert.equal(s.camera.c.key, 'R-104');
      assert.equal(s.camera.c.z, trueR104.z);
      assert.equal(s.camera.c.y, trueR104.y);
      if (mode !== 'afterF1Pan') assert.equal(s.camera.c.x, trueR104.x);
      assert.deepEqual(s.camera.stack.map(b => b.c.key), ['']);
      if (mode === 'afterF1Pan') {
        const reenter = s.visit({ kind: 'requirement', id: 'R-104' });
        host.flush();
        await reenter;
        s.camera.stack = [{ c: s.camera.origin }];
      }
    }

    // EXTRA-1: Overview -> visit(R-104) [after f1] -> filter('active') [before f1] -> stop('interrupted')
    const r0 = s.reset();
    host.flush();
    await r0;
    const ov = { ...s.camera.c };
    const pOvDepart = s.visit({ kind: 'requirement', id: 'R-104' });
    host.runNext(host.now() + 100);
    assert.equal(s.camera.c.key, 'R-104');
    const pOvFilter = s.filter('active');
    s.stop('interrupted');
    assert.equal(await pOvDepart, 'interrupted');
    assert.equal(await pOvFilter, 'interrupted');
    assert.equal(s.camera.c.key, '');
    assert.equal(s.camera.c.z, ov.z);
    assert.equal(s.camera.c.x, ov.x);
    assert.equal(s.camera.c.y, ov.y);
    assert.deepEqual(s.camera.stack, []);

    // EXTRA-2: T-104-4-4+ev -> visit(R-105) [after f1] -> followEvent(T-104-4-4, ev) [after f1] -> stop('interrupted')
    const taskId = 'T-104-4-4';
    const ev = v.taskHistory.get(taskId)[0].id;
    const pEnterTask = s.followEvent(taskId, ev);
    host.flush();
    assert.equal(await pEnterTask, 'done');
    const trueTask = { ...s.camera.c };
    const pLeaveTask = s.visit({ kind: 'requirement', id: 'R-105' });
    host.runNext(host.now() + 100);
    assert.equal(s.camera.c.key, 'R-105');
    const pReturnTask = s.followEvent(taskId, ev);
    host.runNext(host.now() + 80);
    assert.equal(s.camera.c.key, taskId);
    assert.ok(Math.abs(s.camera.c.z - trueTask.z) > 0.01);
    s.stop('interrupted');
    assert.equal(await pLeaveTask, 'interrupted');
    assert.equal(await pReturnTask, 'interrupted');
    assert.equal(s.camera.c.key, taskId);
    assert.equal(s.camera.c.event, ev);
    assert.equal(s.camera.c.z, trueTask.z);
    assert.equal(s.camera.c.x, trueTask.x);
    assert.equal(s.camera.c.y, trueTask.y);
    assert.deepEqual(s.camera.stack.map(b => b.c.key), ['']);
  }
});

test('Phase B Stage 1: session workScope filters map/layers/calendar, preserves launch bookmark, handles cross-scope, interruption, persistence and fail-closed', async () => {
  for (const key of ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'])
    assert.equal(typeof globalThis[key], 'undefined');
  const v = make(1);
  const s = createObservation(v);
  let notices = 0;
  const off = s.subscribe(() => notices++);

  // Read-only work() never emits notifications and returns scoped subsets
  const fullWork = s.work();
  const waitingWork = s.work('waiting');
  const sharedWork = s.work('shared');
  const downstreamWork = s.work('downstream');
  const mineWork = s.work('mine');
  assert.equal(s.work('bogus'), undefined);
  assert.equal(notices, 0, 'work() is strictly read-only');
  assert.equal(fullWork.all.length, 9);
  assert.equal(mineWork.all.length, 9);
  assert.deepEqual(waitingWork.all.map(i => i.id), ['T-113-3-1', 'T-108-3-1', 'T-115-4-1', 'T-107-4-1']);
  assert.deepEqual(sharedWork.all.map(i => i.id), ['T-113-3-1', 'T-104-4-1', 'T-101-2-1', 'T-110-1-1', 'T-107-4-1']);
  assert.equal(downstreamWork.all.length, 7);

  const initialCam = { ...s.context().camera };
  const fullVisibleIds = s.camera.visible.map(r => r.row.r.id);
  const fullCalendarReqs = new Set(s.calendar().rows.map(r => r.r.id));
  assert.ok(fullVisibleIds.length > 4);
  assert.equal(s.context().workScope, undefined);

  // Switch through scopes and verify nav.visible, layers(), calendar(), work() and context().workScope
  assert.equal(s.setWorkScope('waiting'), 'done');
  assert.equal(s.context().workScope, 'waiting');
  assert.deepEqual(s.work().all.map(i => i.id), waitingWork.all.map(i => i.id));
  const waitingReqs = new Set(s.camera.visible.map(r => r.row.r.id));
  assert.deepEqual([...waitingReqs].sort(), ['R-107', 'R-108', 'R-113', 'R-115']);
  assert.ok([...s.layers().rows.keys()].every(reqId => waitingReqs.has(reqId)));
  const waitingCalReqs = new Set(s.calendar().rows.map(r => r.r.id));
  assert.deepEqual([...waitingCalReqs].sort(), [...waitingReqs].sort());
  assert.ok(s.calendar().ordered.every(item => waitingReqs.has(item.req)));
  assert.ok(waitingCalReqs.size < fullCalendarReqs.size);

  // Stack preserves full-map launch bookmark: visit(task) -> previous() -> previous() returns task -> scoped overview -> full map
  const waitingTask = { kind: 'task', id: 'T-113-3-1', req: 'R-113', phase: 'PH-113-3' };
  assert.equal(s.visit(waitingTask), 'done');
  assert.equal(s.context().camera.key, 'T-113-3-1');
  assert.equal(s.context().workScope, 'waiting');
  assert.equal(s.previous(), 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.context().workScope, 'waiting');
  assert.equal(s.previous(), 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.context().workScope, undefined);
  assert.equal(s.context().canGoBack, false);
  for (const field of ['x', 'y', 'z', 'time', 'filter']) assert.equal(s.context().camera[field], initialCam[field]);

  // returnToMap() from inside a scoped visit returns to the active workScope overview
  assert.equal(s.setWorkScope('downstream'), 'done');
  assert.equal(s.visit({ kind: 'requirement', id: 'R-104' }), 'done');
  assert.equal(s.visit({ kind: 'task', id: 'T-104-4-1', req: 'R-104', phase: 'PH-104-4' }), 'done');
  assert.equal(s.context().workScope, 'downstream');
  assert.equal(s.returnToMap(), 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.context().workScope, 'downstream');
  // returnToMap() when already at scoped overview stays in active scope
  assert.equal(s.returnToMap(), 'done');
  assert.equal(s.context().workScope, 'downstream');

  // Switching scope between active scopes keeps single full-map launch bookmark
  assert.equal(s.setWorkScope('shared'), 'done');
  assert.equal(s.context().workScope, 'shared');
  assert.equal(s.camera.stack.length, 1);
  assert.equal(s.camera.stack[0].c.workScope, undefined);
  assert.equal(s.setWorkScope('mine'), 'done');
  assert.equal(s.context().workScope, 'mine');
  assert.equal(s.camera.stack.length, 1);

  // Cross-scope visit temporarily exits workScope and previous() restores it
  assert.equal(s.setWorkScope('waiting'), 'done');
  assert.equal(s.visit({ kind: 'requirement', id: 'R-104' }), 'done');
  assert.equal(s.context().camera.key, 'R-104');
  assert.equal(s.context().workScope, undefined, 'R-104 is outside waiting scope so visit temporarily clears workScope');
  assert.equal(s.previous(), 'done');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.context().workScope, 'waiting', 'previous() restores waiting scope');

  // Clearing workScope returns cleanly to full map
  assert.equal(s.setWorkScope(undefined), 'done');
  assert.equal(s.context().workScope, undefined);
  assert.equal(s.camera.stack.length, 0);
  assert.equal('workScope' in s.context().camera, false);

  // Invalid workScope does not mutate details/origin or notify
  const doc = { kind: 'document', id: 'DOC-104-1', req: 'R-104' };
  const docList = { menu: 'mine', place: { target: doc, index: 0, top: 8 } };
  assert.equal(s.open(doc, docList), 'done');
  const beforeInvalid = notices;
  assert.equal(s.setWorkScope('bogus'), 'unavailable');
  assert.equal(notices, beforeInvalid);
  assert.deepEqual(s.context().details.map(d => d.id), [doc.id]);
  assert.deepEqual(s.context().origin, docList);
  s.close();

  // Mid-flight interruption: visit(R-104) [in-flight] -> setWorkScope('waiting') settles R-104 as interrupted with clean stack
  const host = createManualHost();
  s.camera.host = host;
  const pVisit = s.visit({ kind: 'requirement', id: 'R-104' });
  host.runNext(host.now() + 80);
  assert.equal(s.camera.c.key, 'R-104');
  assert.equal(s.setWorkScope('waiting'), 'done');
  assert.equal(await pVisit, 'interrupted');
  assert.equal(s.context().camera.key, '');
  assert.equal(s.context().workScope, 'waiting');
  assert.equal(s.camera.stack.length, 1);
  assert.equal(s.camera.stack[0].c.key, '');
  assert.equal(s.camera.stack[0].c.workScope, undefined);
  s.camera.host = undefined;

  // scene() / restore() preserves workScope for same viewer and rejects invalid scopes
  const savedWaiting = s.scene();
  assert.equal(savedWaiting.camera.workScope, 'waiting');
  assert.equal(s.setWorkScope(undefined), 'done');
  assert.equal(s.restore(savedWaiting), true);
  assert.equal(s.context().workScope, 'waiting');
  assert.equal(s.restore({ ...savedWaiting, camera: { ...savedWaiting.camera, workScope: 'bogus' } }), false);
  assert.equal(s.context().workScope, 'waiting');
  const sanitizedBogus = sanitizeScene(v, { ...savedWaiting, camera: { ...savedWaiting.camera, workScope: 'bogus' } });
  assert.equal('workScope' in sanitizedBogus.camera, false);

  off();

  // Anonymous viewer: setWorkScope returns unavailable with 0 mutations/notices; restore rejects workScope; sanitizeScene strips it
  const anonView = make(1, null);
  const anon = createObservation(anonView);
  let anonNotices = 0;
  anon.subscribe(() => anonNotices++);
  const anonBefore = anon.scene();
  assert.equal(anon.work(), undefined);
  assert.equal(anon.work('mine'), undefined);
  assert.equal(anon.setWorkScope('mine'), 'unavailable');
  assert.equal(anon.setWorkScope('waiting'), 'unavailable');
  assert.equal(anonNotices, 0);
  assert.deepEqual(anon.scene(), anonBefore);
  assert.equal(anon.restore({ ...anonBefore, camera: { ...anonBefore.camera, workScope: 'mine' } }), false);
  const sanitizedAnon = sanitizeScene(anonView, { ...anonBefore, camera: { ...anonBefore.camera, workScope: 'mine' } });
  assert.equal('workScope' in sanitizedAnon.camera, false);

  // Revoked and disposed sessions fail closed on setWorkScope() and return undefined on work()
  for (const reason of ['revoked', 'disposed']) {
    const owner = new AbortController();
    const endedObs = createObservation(v, [], owner.signal);
    if (reason === 'revoked') owner.abort();
    else endedObs.dispose();
    assert.equal(endedObs.setWorkScope('waiting'), reason);
    assert.equal(endedObs.setWorkScope(undefined), reason);
    assert.equal(endedObs.work(), undefined);
    assert.equal(endedObs.work('waiting'), undefined);
  }

  // Review regressions B1a, B1b, B1c, B2
  {
    const r = createObservation(v);
    let rNotices = 0;
    r.subscribe(() => rNotices++);

    // B1a: overview no-op preserves details and origin with 0 notices
    assert.equal(r.open(doc, docList), 'done');
    const afterOpenFull = rNotices;
    assert.equal(r.setWorkScope(undefined), 'done');
    assert.equal(rNotices, afterOpenFull);
    assert.deepEqual(r.context().details.map(d => d.id), [doc.id]);
    assert.deepEqual(r.context().origin, docList);

    assert.equal(r.setWorkScope('waiting'), 'done');
    assert.equal(r.open(doc, docList), 'done');
    const afterOpenWaiting = rNotices;
    assert.equal(r.setWorkScope('waiting'), 'done');
    assert.equal(rNotices, afterOpenWaiting);
    assert.deepEqual(r.context().details.map(d => d.id), [doc.id]);
    assert.deepEqual(r.context().origin, docList);
    r.close();

    // B1c: waiting -> visit(T-113-3-1) -> setWorkScope('waiting') exits focus to waiting overview
    assert.equal(r.visit(waitingTask), 'done');
    assert.equal(r.context().camera.key, 'T-113-3-1');
    assert.equal(r.context().workScope, 'waiting');
    assert.equal(r.setWorkScope('waiting'), 'done');
    assert.equal(r.context().camera.key, '');
    assert.equal(r.context().workScope, 'waiting');
    assert.equal(r.camera.stack.length, 1);
    assert.equal(r.camera.stack[0].c.workScope, undefined);
    assert.equal(r.setWorkScope(undefined), 'done');

    // B1b: Full map -> visit(R-104) [after f1] -> setWorkScope(undefined) interrupts flight cleanly
    const rHost = createManualHost();
    r.camera.host = rHost;
    const pFlight = r.visit({ kind: 'requirement', id: 'R-104' });
    rHost.runNext(rHost.now() + 80);
    assert.equal(r.camera.c.key, 'R-104');
    assert.equal(r.camera.moving, true);
    assert.equal(r.setWorkScope(undefined), 'done');
    assert.equal(await pFlight, 'interrupted');
    assert.equal(r.camera.moving, false);
    assert.equal(r.context().camera.key, '');
    assert.equal(r.context().workScope, undefined);
    assert.equal(r.camera.stack.length, 0);
    r.camera.host = undefined;

    // B2: Full map -> open(doc, docList) -> visit(R-104) -> setWorkScope('waiting') -> previous() does not resurrect abandoned doc/origin
    assert.equal(r.open(doc, docList), 'done');
    assert.equal(r.visit({ kind: 'requirement', id: 'R-104' }), 'done');
    assert.equal(r.setWorkScope('waiting'), 'done');
    assert.equal(r.previous(), 'done');
    assert.equal(r.context().camera.key, '');
    assert.equal(r.context().workScope, undefined);
    assert.deepEqual(r.context().details, []);
    assert.equal(r.context().origin, undefined);
  }
});

test('W1-C read-only viewport(), allowedLayerIds(), context flags, setScroll() and encapsulated commands', () => {
  for (const key of ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'])
    assert.equal(typeof globalThis[key], 'undefined');
  const v1 = make(1);
  const custom = [{
    id: 'qa.retest',
    label: 'QA Retest',
    targets: [{ requirementId: 'R-104', kind: 'task', id: 'T-104-3-3' }]
  }];
  const owner = new AbortController();
  const s = createObservation(v1, custom, owner.signal);

  // allowedLayerIds includes the 7 built-ins and valid custom adapter layers
  const ids = s.allowedLayerIds();
  for (const builtin of ['my-work', 'risks', 'tasks', 'deliverables', 'changes', 'agent-activity', 'people']) {
    assert.equal(ids.has(builtin), true, 'expected builtin layer ' + builtin);
  }
  assert.equal(ids.has('adapter/qa.retest'), true);

  // Overview context flags & read-only viewport()
  assert.equal(s.context().canGoToMap, false);
  assert.equal(s.context().canGoToPhase, false);
  const vp0 = s.viewport();
  assert.ok(vp0);
  assert.deepEqual(vp0.size, { width: 1440, height: 780 });
  assert.equal(vp0.local, undefined);
  assert.equal(vp0.whole, undefined);
  assert.equal(vp0.moving, false);
  assert.equal(vp0.navigating, false);
  assert.equal(vp0.aligned, true);
  assert.ok(vp0.visible.length > 0);
  assert.equal(vp0.requirementAt(vp0.size.height / 2) !== undefined, true);

  // Encapsulated resize, setIndexOpen, setReduceMotion, pan, zoom
  s.resize({ width: 1200, height: 640 });
  assert.deepEqual(s.viewport().size, { width: 1200, height: 640 });
  s.setIndexOpen(false);
  assert.equal(s.viewport().aligned, false);
  s.setIndexOpen(true);
  assert.equal(s.viewport().aligned, true);
  s.setReduceMotion(true);
  assert.equal(s.camera.reduceMotion, true);
  assert.equal(s.pan(40, 0), 0);
  assert.equal(typeof s.zoom({ x: 600, y: 320 }, 1.15, 'both', true), 'boolean');

  // setScroll is a no-op on overview (no selected key)
  let notices = 0;
  const off = s.subscribe(() => notices++);
  assert.equal(s.setScroll(120), false);
  assert.equal(notices, 0);

  // Context flags across requirement -> phase -> task
  assert.equal(s.visit({ kind: 'requirement', id: 'R-104' }), 'done');
  assert.equal(s.context().canGoToMap, true);
  assert.equal(s.context().canGoToPhase, false);
  assert.equal(s.viewport().whole?.row.r.id, 'R-104');

  assert.equal(s.visit({ kind: 'phase', id: 'PH-104-3', req: 'R-104' }), 'done');
  assert.equal(s.context().canGoToMap, true);
  assert.equal(s.context().canGoToPhase, false);
  assert.equal(s.viewport().local?.stage.id, 'PH-104-3');

  assert.equal(s.visit({ kind: 'task', id: 'T-104-3-3', req: 'R-104', phase: 'PH-104-3' }), 'done');
  assert.equal(s.context().canGoToMap, true);
  assert.equal(s.context().canGoToPhase, true);

  // setScroll records scroll without notifying subscribers, and ignores unchanged value
  const beforeScrollNotices = notices;
  assert.equal(s.setScroll(184), true);
  assert.equal(s.context().camera.scroll, 184);
  assert.equal(notices, beforeScrollNotices);
  assert.equal(s.setScroll(184), false);

  // zoomStep(< 1) at frame stays pure zoom without exiting; explicit back(false, false) returns and clears open details
  const doc = s.describe({ kind: 'task', id: 'T-104-3-3', req: 'R-104' }).documents[0];
  assert.equal(s.open(doc), 'done');
  assert.equal(s.context().details.length, 1);
  assert.equal(s.viewport().atFrame, true);
  s.zoomStep(0.8, 'both');
  assert.equal(s.context().camera.key, 'T-104-3-3');
  assert.equal(s.context().details.length, 1);
  s.back(false, false);
  assert.equal(s.context().camera.key, 'PH-104-3');
  assert.deepEqual(s.context().details, []);

  // restore() distinguishes omitted/null vs explicit [] vs valid array vs invalid IDs
  assert.equal(s.select([]), 'done');
  const emptyLayersSaved = s.scene();
  assert.deepEqual(emptyLayersSaved.enabled, []);
  assert.equal(s.select(['documents']), 'done');
  assert.equal(s.restore(emptyLayersSaved), true);
  assert.deepEqual(s.context().enabled, []);
  const omittedSaved = { ...emptyLayersSaved };
  delete omittedSaved.enabled;
  assert.equal(s.restore(omittedSaved), true);
  assert.equal(s.context().enabled, null);
  assert.equal(s.restore({ ...emptyLayersSaved, enabled: ['bogus-layer'] }), false);
  assert.equal(s.context().enabled, null);

  // Fail-closed after revocation (including stale viewport() closures)
  const staleViewport = s.viewport();
  owner.abort();
  assert.equal(s.status, 'revoked');
  assert.equal(s.viewport(), undefined);
  assert.equal(s.allowedLayerIds().size, 0);
  assert.equal(s.setScroll(50), false);
  assert.equal(s.pan(10, 10), 0);
  assert.equal(s.zoom({ x: 100, y: 100 }, 1.2), false);
  assert.equal(staleViewport.locationOf({ kind: 'task', id: 'T-104-3-3', req: 'R-104' }), undefined);
  assert.equal(staleViewport.requirementAt(300), undefined);
  off();
});

test('open inspector follows map dependency visit(follow=true) and back(), rolls back on stop(), and closes on default visit()', async () => {
  const v = make(1);
  const t1 = { kind: 'task', id: 'T-101-2-1', req: 'R-101' };
  const t2 = { kind: 'task', id: 'T-101-1-1', req: 'R-101' };

  // 1. Synchronous (no host): visit(t1) -> open(t1) -> visit(t2, follow=true) -> back()
  const syncObs = createObservation(v);
  assert.equal(syncObs.visit(t1), 'done');
  assert.equal(syncObs.open(t1), 'done');
  assert.deepEqual(syncObs.context().details.map(d => d.id), ['T-101-2-1']);

  assert.equal(syncObs.visit(t2, undefined, false, true), 'done');
  assert.equal(syncObs.context().camera.key, 'T-101-1-1');
  assert.deepEqual(syncObs.context().details.map(d => d.id), ['T-101-1-1']);

  assert.equal(syncObs.back(), 'done');
  assert.equal(syncObs.context().camera.key, 'T-101-2-1');
  assert.deepEqual(syncObs.context().details.map(d => d.id), ['T-101-2-1']);

  // Returning further to overview clears the open inspector cleanly
  assert.equal(syncObs.back(), 'done');
  assert.equal(syncObs.context().camera.key, '');
  assert.deepEqual(syncObs.context().details, []);

  // Default follow=false (e.g. Inspector "在地图中定位") still closes details
  assert.equal(syncObs.visit(t1), 'done');
  assert.equal(syncObs.open(t1), 'done');
  assert.equal(syncObs.visit(t2), 'done');
  assert.equal(syncObs.context().camera.key, 'T-101-1-1');
  assert.deepEqual(syncObs.context().details, []);

  // 2. Animated (with manual rAF host): follow succeeds, mid-flight stop() rolls back to T-101-2-1, back() restores T-101-2-1
  const animObs = createObservation(v);
  const host = createManualHost();
  animObs.attachHost(host);
  const pEnter = animObs.visit(t1);
  host.flush();
  assert.equal(await pEnter, 'done');
  assert.equal(animObs.open(t1), 'done');
  assert.deepEqual(animObs.context().details.map(d => d.id), ['T-101-2-1']);

  // Mid-flight interruption restores origin camera and inspector details cleanly
  const pInterrupt = animObs.visit(t2, undefined, false, true);
  assert.equal(host.runNext(host.now() + 80), true);
  assert.equal(animObs.context().camera.key, 'T-101-1-1');
  assert.deepEqual(animObs.context().details.map(d => d.id), ['T-101-1-1']);
  animObs.stop('interrupted');
  assert.equal(await pInterrupt, 'interrupted');
  assert.equal(animObs.context().camera.key, 'T-101-2-1');
  assert.deepEqual(animObs.context().details.map(d => d.id), ['T-101-2-1']);

  // Completed animated follow -> animated back() restores T-101-2-1 with inspector open
  const pFollow = animObs.visit(t2, undefined, false, true);
  host.flush();
  assert.equal(await pFollow, 'done');
  assert.equal(animObs.context().camera.key, 'T-101-1-1');
  assert.deepEqual(animObs.context().details.map(d => d.id), ['T-101-1-1']);

  const pBack = animObs.back();
  host.flush();
  assert.equal(await pBack, 'done');
  assert.equal(animObs.context().camera.key, 'T-101-2-1');
  assert.deepEqual(animObs.context().details.map(d => d.id), ['T-101-2-1']);
});

test('W2-C layer presets, legacy alias normalization, workScope soft linkage, and fail-closed restore', () => {
  const v = make(1);
  const s = createObservation(v);

  // Initial state is auto; allowedPresetIds includes all 5 presets for bound viewer
  assert.equal(s.context().layerPreset, 'auto');
  assert.equal(s.layers().activePreset, 'auto');
  assert.equal(s.context().enabled, null);
  for (const id of ['auto', 'my-delivery', 'risks', 'changes-review', 'stages-only']) {
    assert.equal(s.allowedPresetIds().has(id), true);
  }

  // Non-destructive workScope soft linkage in auto mode
  assert.equal(s.setWorkScope('waiting'), 'done');
  assert.equal(s.context().enabled, null);
  assert.equal(s.context().layerPreset, 'auto');
  assert.deepEqual(s.layers().boostedLayers, ['my-work', 'risks']);
  assert.equal(s.setWorkScope(undefined), 'done');
  assert.deepEqual(s.layers().boostedLayers, []);

  // applyPreset('my-delivery'), ('risks'), ('changes-review'), ('stages-only'), ('auto')
  assert.equal(s.applyPreset('my-delivery'), 'done');
  assert.equal(s.context().layerPreset, 'my-delivery');
  assert.equal(s.layers().activePreset, 'my-delivery');
  assert.deepEqual(s.context().enabled, ['my-work', 'deliverables', 'risks']);

  assert.equal(s.applyPreset('risks'), 'done');
  assert.equal(s.context().layerPreset, 'risks');
  assert.equal(s.layers().activePreset, 'risks');
  assert.deepEqual(s.context().enabled, ['risks', 'agent-activity', 'changes']);

  // Explicit selection is NOT overwritten by changing workScope
  assert.equal(s.setWorkScope('waiting'), 'done');
  assert.equal(s.context().layerPreset, 'risks');
  assert.deepEqual(s.layers().boostedLayers, []);
  assert.equal(s.setWorkScope(undefined), 'done');

  assert.equal(s.applyPreset('changes-review'), 'done');
  assert.equal(s.context().layerPreset, 'changes-review');
  assert.deepEqual(s.context().enabled, ['changes', 'deliverables', 'risks']);

  // scene() / restore() preserves layerPreset & rejects unknown presets fail-closed
  const savedChangesReview = s.scene();
  assert.equal(savedChangesReview.layerPreset, 'changes-review');
  assert.equal(s.applyPreset('stages-only'), 'done');
  assert.equal(s.context().layerPreset, 'stages-only');
  assert.deepEqual(s.context().enabled, []);
  assert.equal(s.layers().rows.size, 0);
  assert.ok(s.layers().definitions.length > 0);

  assert.equal(s.restore(savedChangesReview), true);
  assert.equal(s.context().layerPreset, 'changes-review');
  assert.deepEqual(s.context().enabled, ['changes', 'deliverables', 'risks']);
  assert.equal(s.restore({ ...savedChangesReview, layerPreset: 'invented-preset' }), false);
  assert.equal(s.context().layerPreset, 'changes-review');

  // Legacy aliases ('documents' -> ['deliverables'], 'activity' -> ['changes', 'agent-activity'])
  assert.equal(s.select(['activity']), 'done');
  assert.deepEqual(s.context().enabled, ['changes', 'agent-activity']);
  assert.equal(s.context().layerPreset, 'custom');
  assert.equal(s.select(['documents']), 'done');
  assert.deepEqual(s.context().enabled, ['deliverables']);
  assert.equal(s.applyPreset('auto'), 'done');
  assert.equal(s.context().enabled, null);
  assert.equal(s.context().layerPreset, 'auto');

  // Unknown preset fails closed without mutation
  assert.equal(s.applyPreset('not-a-preset'), 'unavailable');
  assert.equal(s.context().layerPreset, 'auto');

  // Anonymous viewer omits viewer-only preset 'my-delivery' and rejects it fail-closed
  const anon = createObservation(make(1, null));
  assert.equal(anon.allowedPresetIds().has('my-delivery'), false);
  assert.equal(anon.applyPreset('my-delivery'), 'unavailable');
  assert.equal(anon.restore({ ...anon.scene(), layerPreset: 'my-delivery' }), false);

  // Revoked session fails closed on applyPreset & allowedPresetIds
  const ctrl = new AbortController();
  const revoked = createObservation(v, [], ctrl.signal);
  ctrl.abort();
  assert.equal(revoked.applyPreset('risks'), 'revoked');
  assert.equal(revoked.allowedPresetIds().size, 0);
});
