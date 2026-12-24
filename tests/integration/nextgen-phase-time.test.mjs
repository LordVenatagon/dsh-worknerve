import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision, buildR101SourceBaseline } from '@worknerve/dsh-plugin/backend';
import { projectSource } from './nextgen-project-source.mjs';
import { day, project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { buildWorld, projection, unit } from '../../packages/dsh-plugin/src/client/workspace/domain/geometry.ts';
import { phaseTime, phaseSummary } from '../../packages/dsh-plugin/src/client/workspace/domain/phaseTime.ts';
import { phaseExtent, phaseWindow, resolveFocus } from '../../packages/dsh-plugin/src/client/workspace/domain/progress.ts';
import { projectBands } from '../../packages/dsh-plugin/src/client/workspace/map/phaseRibbon.ts';

const near = (a,b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b);
const make = () => projectSource(buildBuiltinNextGenRevision(1));
const empty = { tasks: [], state: 'current' };
const current = { start: '2026-12-13', end: '2026-12-16' };

test('both demos expose real source durations without filling gaps or moving the schedule milestone', () => {
  for (const raw of [buildBuiltinNextGenRevision(1), buildR101SourceBaseline()]) {
    const v = projectSource(raw);
    const active = raw.requirements.filter(r => r.lifecycle === 'active');
    const release = v.phases.get('PH-101-2');
    const t = phaseTime(v, release);
    assert.equal(t.bands.length, 1);
    assert.equal(t.bands[0].kind, 'plan');
    near(t.bands[0].from, day('2026-12-11') - .5);
    near(t.bands[0].to, day('2026-12-18') + .5);
    assert.equal(t.actual.band, undefined);
    assert.match(phaseSummary(release, t).detail, /实际开始 12\/11 09:00 · 结束未知/);
    assert.equal(release.plannedDate, '2026-12-18');
    assert.ok(active.every(r => r.phases.some(p => phaseTime(v, p).bands.length)), 'every sample has an interval');
    assert.ok(active.some(r => r.phases.some(p => !p.plannedWindow && !p.actualWindow)), 'sample still exercises missing intervals');
  }
});

test('a date alone is a milestone, a single day occupies one cell, an open start is never closed by another fact', () => {
  const v = make();
  const date = '2026-12-17';
  const milestone = { ...empty, plannedDate: date };
  for (const p of [empty, milestone, { ...milestone, actualDate: date }])
    assert.deepEqual(phaseTime(v, p).limits, []);
  const t = phaseTime(v, { ...milestone, plannedWindow: { start: date, end: date } });
  assert.equal(t.bands[0].to - t.bands[0].from, 1);
  const start = phaseTime(v, { ...milestone, actualWindow: { start: current.start } });
  assert.deepEqual(start.limits, [day(current.start) - .5]);
  assert.deepEqual(start.bands, []);
  const combined = phaseTime(v, { ...milestone, plannedWindow: current, actualWindow: { start: current.start, end: date } });
  assert.equal(combined.bands[0].kind, 'actual');
  assert.equal(combined.plan.band.to, day(current.end) + .5);
  assert.equal(combined.actual.band.to, day(date) + .5);
  assert.equal(combined.bands[0].to, day(date) + .5);
});

test('only the matching civil end of the same source can defer its date marker', () => {
  const v = make(), plan = { ...empty, plannedWindow: current, plannedDate: current.end };
  const marker = phaseTime(v, plan).milestone;
  assert.equal(phaseTime(v, { ...plan, actualWindow: current }).milestone.repeated, true,
    'the same source plan is also represented by a matching actual date range');
  assert.deepEqual(marker, { date: current.end, at: day(current.end), kind: 'plan', repeated: true });
  for (const patch of [
    { plannedDate: current.start },
    { plannedWindow: { start: current.start } },
    { actualDate: current.end },
    { plannedWindow: { start: current.end + 'T10:00:00+08:00', end: current.end + 'T12:00:00+08:00' } }
  ]) assert.equal(phaseTime(v, { ...plan, ...patch }).milestone.repeated, false);
  const completed = { ...plan, actualWindow: current, actualDate: current.end, plannedDate: '2026-12-15' };
  const timing = phaseTime(v, completed);
  assert.equal(timing.milestone.repeated, true);
  assert.match(phaseSummary(completed, timing).detail, /计划日期 12\/15 · 实际日期 12\/16/);
});

test('a late task and a planned stage keep their own independent endpoints and can both be inspected', () => {
  const v = make();
  const world = buildWorld(v);
  const implementation = resolveFocus(world,'PH-101-2');
  const t = implementation.stage.timing;
  assert.equal(t.coverage[0].kind, 'tasks');
  assert.ok(t.coverage[0].to > t.bands[0].to);
  assert.ok(phaseExtent(v, implementation).last >= t.coverage[0].to);
  const taskOnly = resolveFocus(world, 'PH-108-1').stage;
  assert.equal(taskOnly.timing.bands[0].kind, 'tasks');
  assert.equal(taskOnly.date, '2026-12-13');
  assert.match(phaseSummary(taskOnly.source, taskOnly.timing).detail, /任务覆盖 12\/15 10:00 – 12:00/);
  const span = phaseTime(v, { ...empty, tasks: [v.tasks.get('T-104-3-1'), v.tasks.get('T-101-2-3')] });
  assert.equal(span.bands.length, 2);
  assert.ok(span.bands[0].to < span.bands[1].from);
});

test('short and concurrent spans keep their time, only the hit area grows, and the selected period frames both hours', () => {
  const v = make(), world = buildWorld(v);
  const brief = resolveFocus(world, 'PH-103-5');
  const origin = day('2026-12-14') - .5;
  const next = { source: empty, timing: phaseTime(v, { ...empty, plannedWindow: current }) };
  for (const scale of [2, 12, 48, 170]) {
    const x = at => 320 + (at / unit - origin) * scale;
    const bands = projectBands([brief.stage, next], x, 900, 36);
    const period = bands.find(b => b.stage === brief.stage);
    near(period.right - period.left, scale / 12);
    near(period.left, x((origin + 10 / 24) * unit));
    assert.equal(period.hit, 36);
    assert.equal(period.lanes, 2);
    assert.equal(bands.find(b => b.stage === next).lane, 0);
    assert.notEqual(bands[0].lane, bands[1].lane);
  }
  for (const width of [390, 1119]) {
    const d = { width, height: 640 };
    const { x } = projection(phaseWindow(v, d, brief, 1), d);
    const [band] = projectBands([brief.stage], x, width, 36);
    assert.ok(band.left > 0 && band.right < width && band.right - band.left > width * .6);
  }
});

test('consecutive short stages share a single lane at every scale and do not steal each other’s clicks', () => {
  const world = buildWorld(make());
  const stages = ['PH-104-3', 'PH-104-4', 'PH-104-5'].map(id => resolveFocus(world, id).stage);
  const start = stages[0].timing.bands[0].from;
  for (const px of [2, 8, 10.5, 24.3, 56]) {
    const spans = projectBands(stages, at => 50 + (at / unit - start) * px, 900, 38);
    assert.equal(spans.length, 3);
    for (const [i, s] of spans.entries()) {
      assert.equal(s.lanes, 1);
      assert.ok(s.origin <= s.left && s.origin + s.hit >= s.right - 1e-8);
      if (i) assert.ok(spans[i - 1].origin + spans[i - 1].hit <= s.origin + 1e-8);
    }
    near(spans[2].right - spans[2].left, px);
    near(spans[2].hit, Math.max(38, px));
    const parallel = resolveFocus(world, 'PH-101-2').route.stops;
    const bars = projectBands(parallel, at => 180 + (at / unit - start) * px, 1300, 38);
    const check = bars.find(b => b.stage.id === 'PH-101-3');
    const release = bars.find(b => b.stage.id === 'PH-101-4');
    assert.equal(check.lanes, 2);
    assert.ok(check.origin + check.hit <= release.origin + 1e-8);
  }
});

test('a source instant follows the display zone while civil dates stay fixed', () => {
  const data = make().snapshot;
  const shanghai = project(data, undefined, 'Asia/Shanghai'), ny = project(data, undefined, 'America/New_York');
  const input = { ...empty, plannedWindow: current, actualWindow: { start: '2026-12-14T02:00:00Z', end: '2026-12-14T04:00:00Z' } };
  const east = phaseTime(shanghai, input), west = phaseTime(ny, input);
  near((east.actual.band.from - west.actual.band.from) * 24, 13);
  near(east.plan.from, west.plan.from);
  const fold = { ...empty, actualWindow: { start: '2026-11-01T05:50:00Z', end: '2026-11-01T06:10:00Z' } };
  const repeated = phaseTime(ny, fold);
  assert.equal(repeated.bands.length, 0);
  assert.match(phaseSummary(fold, repeated).detail, /05:50:00Z.*06:10:00Z/);
});
