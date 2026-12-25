import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { projectSource } from './nextgen-project-source.mjs';
import { day, project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { localClock, minuteStep, calendarMark, datedCaption, timeLabel } from '../../packages/dsh-plugin/src/client/workspace/domain/calendarReference.ts';
import { buildWorld, projection, unit } from '../../packages/dsh-plugin/src/client/workspace/domain/geometry.ts';
import { keepSubjectVisible, panWindow } from '../../packages/dsh-plugin/src/client/workspace/camera/viewport.ts';
import { ZoomPath, ZoomIntent, pixels } from '../../packages/dsh-plugin/src/client/workspace/camera/zoomPath.ts';
import { StageSwipe } from '../../packages/dsh-plugin/src/client/workspace/camera/stageSwipe.ts';
import { closeStages } from '../../packages/dsh-plugin/src/client/workspace/map/stageMarks.ts';
import { taskInterval, phaseIntervals, intervalLabel, durationLabel } from '../../packages/dsh-plugin/src/client/workspace/domain/workIntervals.ts';

const raw = () => structuredClone(buildBuiltinNextGenRevision(1));
const near = (a,b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' ≠ ' + b);

test('minute hand uses device civil time, including midnight and a non-hour device offset', () => {
  const a = localClock(new Date(2026, 11, 31, 23, 59, 58));
  const b = localClock(new Date(2027, 0, 1, 0, 0, 10));
  assert.deepEqual([a.date, a.time, b.date, b.time], ['2026-12-31', '23:59', '2027-01-01', '00:00']);
  near((b.at - a.at) * 1440, 1);
  assert.equal(timeLabel(905), '15:05');
  assert.equal(minuteStep(16000), 5);
  assert.equal(minuteStep(1500), 60);
  assert.ok(minuteStep(180) >= 180);
  assert.equal(datedCaption('明天到期', a.date, b.date), '01/01 到期');
  assert.equal(datedCaption('明天到期', a.date, a.date), '明天到期');
  const source = projectSource(raw());
  const local = project(source.snapshot, undefined, 'Asia/Kathmandu');
  const t = '2026-12-15T17:00:00Z';
  assert.equal(local.time(t), '2026-12-15 22:45:00');
  near(local.atDay(t), day('2026-12-15') - .5 + (22 * 60 + 45) / 1440);
  assert.equal(local.businessDate(t), source.businessDate(t));
  assert.equal(local.today, source.today);
  assert.deepEqual(local.req, source.req);
});

test('Chinese mainland dates are reference marks. Local exceptions stay identifiable and take precedence', () => {
  const v = { calendar: new Map() };
  for (const date of ['2026-02-15','2026-02-23','2026-09-25','2026-10-07','2027-02-05','2027-02-13','2027-06-09']) {
    assert.equal(calendarMark(v, date)?.kind, 'holiday', date);
  }
  for (const date of ['2026-01-04','2026-02-14','2026-02-28','2026-10-10','2027-01-31','2027-02-14','2027-10-09']) {
    assert.equal(calendarMark(v, date)?.kind, 'workday', date);
  }
  assert.equal(calendarMark(v, '2028-02-05'), undefined);
  assert.equal(calendarMark(v, '2026-12-25'), undefined);
  assert.equal(v.calendar.size, 0);
  v.calendar.set('2026-10-01', { kind: 'workday', label: '项目值班' });
  const mark = calendarMark(v, '2026-10-01');
  assert.equal(mark.project, true);
  assert.equal(mark.kind, 'workday');
  assert.match(mark.label, /项目值班.*国庆节/);
});

test('zoom keeps the indicated time and lane, either axis can stop freely at any scale', () => {
  const size = { width: 1120, height: 602 };
  const c = { x: 998402, y: 313, z: .7, time: 1.8 };
  for (const p of [{ x: 33, y: 579 }, { x: 350, y: 221 }, { x: 860, y: 55 }]) {
    const where = projection(c, size).inverse(p);
    for (const axis of ['both', 'time', 'density']) for (const f of [.03, .8, 1.3, 7500]) {
      const next = new ZoomPath(axis, c, p).advance(c, size, p, f, 1.23);
      const projected = projection(next, size);
      const cursor = projected.point(where);
      near(cursor.x, p.x); near(cursor.y, p.y);
      if (axis === 'time') { near(next.y, c.y); near(next.z, c.z); }
      if (axis === 'density') { near(next.x, c.x); near(projected.px, c.z * c.time * unit); }
      assert.ok(projected.px <= 16000.001 && projected.px >= 1.999);
    }
  }
});

test('calendar pans to the data boundary before a pull, and short, cancelled and reversed gestures do not commit', () => {
  const c = { x: 500, y: 0, z: 1, time: 1 };
  const edge = panWindow(c, 500, 0, 1000, 700);
  assert.deepEqual(edge, { x: 840, excess: 360 });
  assert.deepEqual(panWindow(c, 500, 440, 560, 1000), { x: 500, excess: 1000 });
  const swipe = new StageSwipe();
  assert.ok(swipe.pull('stage', 35, 600, 0) < 1);
  assert.equal(swipe.finish('stage'), 0);
  swipe.pull('stage', 700, 600, 0);
  swipe.pull('stage', -12, 600, 10);
  assert.equal(swipe.finish('stage'), 0);
  swipe.pull('stage', -200, 600, 0);
  swipe.clear();
  assert.equal(swipe.finish('stage'), 0);
  swipe.pull('stage', 900, 600, 0);
  assert.equal(swipe.finish('replaced'), 0);
  swipe.pull('stage', -999, 600, 0);
  assert.equal(swipe.finish('stage'), -1);
  assert.equal(swipe.finish('stage'), 0);
  swipe.pull('stage', 65, 600, 0, true);
  swipe.pull('stage', 65, 600, 400, true);
  assert.equal(swipe.finish('stage'), 0);
});

test('same-day and two-hour tasks keep their precision. A missing endpoint never borrows a deadline', () => {
  const v = projectSource(raw());
  const interval = id => taskInterval(v, v.tasks.get(id));
  assert.equal(interval('T-101-3-1'), undefined);
  const review = interval('T-108-1-2');
  assert.equal(review.precision, 'minute');
  assert.equal(durationLabel(review), '2 小时');
  near((review.to - review.from) * 24, 2);
  assert.match(intervalLabel(review), /10:00 – 12:00/);
  const dayWork = interval('T-101-2-3');
  assert.equal(dayWork.to - dayWork.from, 1);
  assert.match(intervalLabel(dayWork), /1 天/);
  const actual = interval('T-104-3-1');
  const plan = interval('T-104-4-1');
  assert.ok(!actual.planned && plan.planned);
  const t = v.tasks.get('T-104-4-1');
  assert.equal(taskInterval(v, { ...t, plannedDate: undefined }), undefined);
  assert.equal(taskInterval(v, { ...t, plannedDate: '2026-10-01' }), undefined);
  const a = v.tasks.get('T-104-3-1');
  const b = v.tasks.get('T-101-2-3');
  assert.equal(phaseIntervals(v, { tasks: [a,b] }).length, 2, 'gaps are not filled in');
  const incomplete = raw();
  incomplete.events.find(e => e.id === 'LOG-task-started-T-108-1-2').source = '';
  const withoutSource = projectSource(incomplete);
  assert.equal(taskInterval(withoutSource, withoutSource.tasks.get('T-108-1-2')), undefined);
});

test('compressed labels group only close siblings. Zooming never moves original coordinates', () => {
  const world = buildWorld(projectSource(raw()));
  const { stops, left } = world.byId.get('R-104');
  const before = stops.map(s => s.x);
  const far = closeStages(stops, x => (x - left) / 20, 1100, 30);
  const near = closeStages(stops, x => x - left, 1100, 30);
  assert.deepEqual(far.flat().map(s => s.id), stops.map(s => s.id));
  assert.deepEqual(near.map(g => g.map(s => s.id)), [['PH-104-5', 'PH-104-6']]);
  assert.deepEqual(stops.map(s => s.x), before);
});

test('linked zoom reverses each detent across both axis limits, without building up extra input', () => {
  const size = { width: 1120, height: 602 };
  const origin = { x: 998402, y: 313, z: .738, time: 1.541 };
  const anchor = { x: 340, y: 223 }, floor = { px: 6, z: .18 };
  const eq = (a,b) => { for (const key of ['x','y','z','time']) near(a[key], b[key]); };
  for (const axis of ['both', 'time', 'density']) {
    const path = new ZoomPath(axis, origin, anchor);
    let lens = origin;
    const step = factor => (lens = path.advance(lens, size, anchor, factor, 1.23, floor));
    const factor = Math.exp(.48);
    for (let i = 0; i < 4; i++) step(factor);
    if (axis !== 'time') near(lens.z, 1.23);
    if (axis !== 'density') assert.ok(pixels(lens) > pixels(origin) * 6);
    for (let i = 0; i < 4 && !path.returned; i++) step(1 / factor);
    eq(lens, origin);
    for (let i = 0; i < 20; i++) step(1 / factor);
    const stopped = lens;
    eq(step(1 / factor), stopped);
    assert.notDeepEqual(step(factor), stopped);
    for (let i = 0; i < 10 && !path.returned; i++) step(factor);
    eq(lens, origin);
  }
});

test('a moving pinch centre translates and zooms in a single transform, then reverses', () => {
  const size = { width: 390, height: 560 };
  const c = { x: 998440, y: 111, z: 1.29, time: .9 };
  const a = { x: 130, y: 217 }, b = { x: 173, y: 250 };
  const path = new ZoomPath('both', c, a);
  const zoomed = path.advance(c, size, a, 2, 1.41, undefined, b);
  const start = projection(c, size).inverse(a);
  const moved = projection(zoomed, size).point(start);
  near(moved.x, b.x); near(moved.y, b.y);
  const returned = path.advance(zoomed, size, b, .5, 1.41, undefined, a);
  for (const key of ['x','y','z','time']) near(returned[key], c[key]);
});

test('outward wheel zooms cleanly at every detail scale without auto-returning, and settle absorbs tail', () => {
  const zoom = new ZoomIntent();
  assert.equal(zoom.wheel(-120, 0, false), 'zoom');
  assert.equal(zoom.wheel(.5, 32, false), 'zoom');
  assert.equal(zoom.wheel(120, 50, false), 'zoom');
  zoom.settle();
  assert.equal(zoom.wheel(120, 90, false), 'hold');
  assert.equal(zoom.wheel(4, 180, true), 'hold');
  assert.equal(zoom.wheel(-10, 200, true), 'zoom');
  assert.equal(zoom.wheel(120, 220, true), 'zoom');
  zoom.settle();
  assert.equal(zoom.wheel(120, 240, true), 'hold');
  assert.equal(zoom.wheel(120, 550, false), 'zoom');
  zoom.reset();
  assert.equal(zoom.wheel(120, 555, true), 'zoom');
});

test('detail zoom keeps a visible edge of the work, without moving an anchor inside it', () => {
  for (const width of [340, 1024]) for (const time of [4, 85]) {
    const lens = { x: 300, y: 0, z: 1, time };
    near(keepSubjectVisible(lens, width, 200, 350), 300);
    const left = keepSubjectVisible({ ...lens, x: -500 }, width, 200, 350);
    const right = keepSubjectVisible({ ...lens, x: 1000 }, width, 200, 350);
    assert.ok((200 - left) * time < width / 10 && (right - 350) * time < width / 10);
  }
});
