import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { day, project } from '../../packages/dsh-plugin/src/client/workspace/data.ts';
import { buildWorld, projection, unit } from '../../packages/dsh-plugin/src/client/workspace/geometry.ts';
import { completion, phaseWindow, PhaseGesture, resolveFocus, schedule } from '../../packages/dsh-plugin/src/client/workspace/progress.ts';

const data = () => structuredClone(buildBuiltinNextGenRevision(1));
const view = source => project({ ...source, schema: 'worknerve.nextgen.workspace.v1', version: 1, digest: 'observed' });

test('task progress uses only observed events from that task and requirement, with stable event identity', () => {
  const source = data();
  const id = 'T-104-4-4';
  const last = source.events.find(e => e.id === 'CHECK-' + id + '-failed');
  source.events.reverse();
  source.events.push({ ...last, id: 'future', at: '2027-01-01T04:00:00Z', type: 'test-passed' },
    { ...last, id: 'wrong-owner', requirementId: 'R-101', type: 'test-passed' },
    { ...last, id: 'no-time', at: undefined }, { ...last, id: 'no-source', source: undefined });
  const v = view(source);
  const item = v.tasks.get(id);
  const { runs, history, start, end } = schedule(v, item);
  assert.equal(start, day('2026-12-14'));
  assert.equal(end, day('2026-12-16'));
  assert.deepEqual(history.map(e => e.type), ['task-started', 'test-failed', 'repair', 'test-failed', 'repair', 'test-failed']);
  assert.deepEqual(runs.map(e => v.time(e.at)), ['2026-12-16 11:20:00', '2026-12-15 10:05:00', '2026-12-14 15:10:00']);
  assert.equal(item.state, 'done');
  assert.equal(v.result(item), '未通过');
  assert.equal(v.result(v.tasks.get('T-104-4-3')), '通过');
  assert.equal(completion(v, v.phases.get(item.phaseId)), '1 / 4 项通过');
  source.events.push({ ...last, id: 'conflicting', type: 'test-passed', at: '2026-12-16T11:20:00+08:00' });
  assert.equal(view(source).result(item), '结果待核', 'a tie across clock offsets is unresolved');
});

test('phase focus uses the shared date transform without assuming a number of branches or inventing a start', () => {
  const raw = data();
  const p = raw.requirements.find(r => r.id === 'R-104').phases[2];
  const t = { ...p.tasks[3], id: 'no-date', plannedDate: undefined, actualDate: undefined };
  p.tasks.push(t, { ...t, id: 'date-only', plannedDate: '2026-12-15' });
  const v = view(raw);
  const world = buildWorld(v);
  const focus = resolveFocus(world, p.id);
  assert.equal(focus.stage.branches.length, 6);
  assert.equal(schedule(v, p.tasks[0]).start, day('2026-12-08'));
  assert.deepEqual(schedule(v, t).points, []);
  assert.deepEqual(schedule(v, p.tasks[5]).points, [day('2026-12-15')]);
  assert.equal(resolveFocus(world, t.id).stage.id, p.id);
  assert.equal(resolveFocus(world, 'R-104'), undefined);
  assert.equal(resolveFocus(world, 'unknown'), undefined);
  for (const width of [390, 712, 1119, 1520]) {
    const size = { width, height: 720 };
    const lens = phaseWindow(v, size, focus, 1.2);
    const pr = projection(lens, size);
    for (const task of p.tasks) {
      for (const at of schedule(v, task).points) {
        assert.ok(pr.x(at * unit) > 0 && pr.x(at * unit) < width, 'dated branch in view');
      }
    }
    assert.equal(pr.x(focus.stage.x), pr.x(day(p.plannedDate) * unit));
  }
});

test('one adjacent stage per Shift burst, reversal unwinds the preview, and normal wheel pauses reset it', () => {
  const g = new PhaseGesture();
  assert.equal(g.feed(160, 1000, 0).step, 0);
  assert.equal(g.feed(-160, 1000, 40).progress, 0);
  assert.equal(g.feed(227, 1000, 90).step, 0);
  assert.equal(g.feed(1, 1000, 130).step, 1);
  assert.equal(g.feed(800, 1000, 210).step, 0);
  assert.equal(g.feed(800, 1000, 415).step, 0);
  assert.equal(g.feed(-228, 1000, 665).step, -1);
  g.clear();
  assert.equal(g.feed(140, 390, 670).step, 1);
});
