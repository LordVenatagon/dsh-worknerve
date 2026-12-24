import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime, subscribeICalendar } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { calendarScope, collectReadings } from '../../packages/dsh-plugin/src/client/workspace/domain/signals.ts';

// The enterprise-side reader is synthetic. All mapping, grants, persistence,
// live observations and the browser projection are the product implementations.
const binding = {
  unit: { packageId: 'org', packageVersion: '1', instanceId: 'sample', sourceInstanceId: 'office-a',
    stream: 'business-days', capability: 'calendar.read', scope: 'office', cursorContractVersion: '1' },
  subject: 'A', accountBinding: 'office-reader', label: '演练团队', businessTimeZone: 'Asia/Singapore',
  from: '2026-12-01', through: '2027-01-31'
};
const options = { ...binding, url: 'webcal://example.invalid/calendar.ics?key=demo-not-disclosed',
  dayKinds: { REST: 'holiday', OPEN: 'workday' } };
const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fixture//Test//ZH', ...events, 'END:VCALENDAR', ''].join('\r\n');
const entry = (id, ...fields) => ['BEGIN:VEVENT', 'UID:' + id, 'DTSTAMP:20261216T080000Z', ...fields, 'END:VEVENT'].join('\r\n');
const closure = entry('closure', 'DTSTART;VALUE=DATE:20261231', 'DTEND;VALUE=DATE:20270103', 'SUMMARY:跨年休', ' 假', 'CATEGORIES:REST');
const extra = entry('extra', 'DTSTART;VALUE=DATE:20261219', 'SUMMARY:周末补班', 'CATEGORIES:OPEN');
const standup = entry('meeting', 'DTSTART:20261216T173000Z', 'DTEND:20261216T180000Z',
  'SUMMARY:协调\\,会议', 'CATEGORIES:REST', 'URL:https://example.invalid/demo-not-disclosed');
function exercise(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wn-ical-'));
  const path = join(dir, 'subscription.sqlite');
  let runtime;
  t.after(() => {
    runtime?.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return { path, async open(calendar) {
    runtime?.close();
    runtime = createNextGenWorkspaceRuntime({ databasePath: path, calendar });
    if (!runtime.meta().version) assert.equal((await runtime.ingest(buildBuiltinNextGenRevision(1))).status, 'ok');
    await runtime.calendarReady();
    return runtime;
  } };
}
const current = r => r.query('A', { kind: 'workspace' }).snapshot;
const calendar = r => current(r).workCalendar;
const checkpoint = path => {
  const db = new DatabaseSync(path, { readOnly: true });
  try { return db.prepare('SELECT * FROM nextgen_calendar').get(); } finally { db.close(); }
};

test('webcal feed subscribes before reading, maps independent appointments, and persists without URLs or side effects', async t => {
  const { path, open } = exercise(t), calls = [];
  const appointments = [
    entry('birthday', 'DTSTART;VALUE=DATE:20261220', 'SUMMARY:名为调休的普通日程'),
    entry('private', 'DTSTART;VALUE=DATE:20261226', 'CLASS:PRIVATE', 'SUMMARY:demo-not-disclosed'),
    entry('cancelled', 'STATUS:CANCELLED', 'SUMMARY:demo-not-disclosed'),
    entry('early', 'DTSTART;VALUE=DATE:20261128', 'DTEND;VALUE=DATE:20261202', 'SUMMARY:跨月', 'CATEGORIES:REST'),
    entry('local', 'DTSTART;TZID=Asia/Singapore:20270131T140000', 'DTEND;TZID=Asia/Singapore:20270201T000000', 'SUMMARY:本地时间')
  ];
  let text = ics(closure, standup, extra, ...appointments);
  const feed = await subscribeICalendar({ ...options,
    watch() { calls.push('watch'); return () => calls.push('stop'); },
    async read(url, { checkpoint: revision }) {
      assert.equal(url, options.url.replace('webcal:', 'https:'));
      calls.push(revision);
      return text;
    }
  });
  let runtime = await open(feed.subscription);
  const view = runtime.openView('A'), events = [];
  view.observe({ kind: 'workspace' }, { onEvent: event => events.push(event) });
  assert.deepEqual(calls, ['watch', 0]);
  const first = current(runtime), original = calendar(runtime);
  assert.deepEqual(original.days.map(d => [d.date, d.kind]), [['2026-12-01', 'holiday'], ['2026-12-19', 'workday'],
    ['2026-12-31', 'holiday'], ['2027-01-01', 'holiday'], ['2027-01-02', 'holiday']]);
  assert.equal(original.days[2].label, '跨年休假');
  assert.deepEqual(original.entries, [
    { date: '2026-12-17', time: '01:30', label: '协调,会议' },
    { date: '2026-12-20', label: '名为调休的普通日程' },
    { date: '2027-01-31', label: '本地时间', time: '14:00' }
  ]);
  assert.ok(!JSON.stringify([first, events, checkpoint(path)]).includes('demo-not-disclosed'));
  const v = project(first), scope = calendarScope(v.filtered('active'), collectReadings(v));
  assert.equal(v.agenda.get('2026-12-17')[0].time, '01:30');
  assert.equal(v.calendar.has('2026-12-20'), false);
  assert.ok(scope.month.get('2027-01-01').dates.includes('2027-01-31'));
  assert.equal(scope.week.get('2026-12-14').events, 50);
  text = ics(...appointments, extra, closure, standup);
  await Promise.all([feed.refresh(), feed.refresh(), feed.refresh()]);
  assert.deepEqual(calls, ['watch', 0, 1]);
  assert.deepEqual(calendar(runtime), original, 'a re-ordered file and a later fetch time are not a new version');
  assert.deepEqual(events.map(e => e.type), ['snapshot']);
  text = ics(extra);
  await feed.refresh();
  assert.deepEqual(events.map(e => e.type), ['snapshot', 'calendar']);
  assert.equal(events.at(-1).calendar.revision, 2);
  assert.equal(events.at(-1).basis.digest, first.digest);
  const next = current(runtime);
  assert.deepEqual({ ...next, workCalendar: original }, first);
  assert.equal(view.query({ kind: 'workspace', version: 1 }).snapshot.workCalendar, undefined);
  assert.equal(view.query({ kind: 'requirement', requirementId: 'R-104' }).workCalendar, undefined);
  assert.equal(runtime.query('B', { kind: 'workspace' }).status, 'unavailable');
  runtime.close();
  runtime = await open(feed.subscription);
  assert.deepEqual(calls.slice(-3), ['stop', 'watch', 2]);
  assert.equal(calendar(runtime).revision, 2);
  assert.equal(calendar(runtime).observedAt, next.workCalendar.observedAt);
  assert.equal((await runtime.ingest(buildBuiltinNextGenRevision(2))).status, 'ok');
  const receipt = current(runtime).unread[0].receipt;
  assert.ok(runtime.openView('A').markSeen(receipt));
  const prior = current(runtime);
  text = ics(entry('gone', 'STATUS:CANCELLED'));
  await feed.refresh();
  assert.deepEqual(calendar(runtime).days, []);
  assert.deepEqual({ ...current(runtime), workCalendar: prior.workCalendar }, prior);
  feed.unsubscribe();
  assert.equal(calendar(runtime).state, 'unavailable');
  assert.equal(checkpoint(path), undefined);
  assert.equal(current(runtime).unread.length, 4);
  assert.equal(calls.at(-1), 'stop');
  const count = calls.length;
  await feed.refresh();
  assert.equal(calls.length, count);
});

test('malformed, conflicting or unexpanded feeds cannot erase an admitted window or resurrect an inline holiday', async t => {
  const { path, open } = exercise(t);
  let text = ics(extra);
  const feed = await subscribeICalendar({ ...options, read: async () => text });
  const r = await open(feed.subscription);
  const raw = { ...buildBuiltinNextGenRevision(2), calendar: [{ date: '2026-12-20', label: '旧来源', kind: 'holiday' }] };
  assert.equal((await r.ingest(raw)).status, 'ok');
  const stored = checkpoint(path);
  for (const bad of [
    '', ics(extra).replace('END:VCALENDAR', ''), ics(extra).replace('20261219', '20260229'),
    ics(extra, extra), ics(extra, closure.replace('20261231', '20261219')),
    ics(extra.replace('CATEGORIES:OPEN', 'RRULE:FREQ=DAILY;COUNT=10')),
    ics(standup.replace('DTSTART:', 'DTSTART;TZID=Unknown/Elsewhere:')),
    ics(closure.replace('20270103', '20261231')), ics(extra.replace('CATEGORIES:OPEN', 'CATEGORIES:OPEN,REST')),
    ics(extra).replace('VERSION:2.0', 'VERSION:1.0'), ics('X-FILL:' + 'x'.repeat(1000001))
  ]) {
    text = bad;
    await feed.refresh();
    assert.equal(calendar(r).state, 'unavailable', bad.slice(0, 155));
    assert.equal(project(current(r)).calendar.size, 0);
    assert.deepEqual(checkpoint(path), stored);
    text = ics(extra);
    await feed.refresh();
    assert.equal(calendar(r).revision, 1);
    assert.equal(project(current(r)).calendar.size, 1);
  }
  for (const url of ['http://example.invalid/c', 'file:///tmp/a.ics', 'https://user:pass@example.invalid/feed',
    'webcal://example.invalid/c#token', 'https://bad url/a', 'relative']) {
    await assert.rejects(subscribeICalendar({ ...options, url, read() { assert.fail('no transport'); } }), /Unsupported/);
  }
});

test('withdrawal or revoke while reading aborts delivery, including after immediate regrant', async t => {
  const { path, open } = exercise(t), signals = [], hints = [];
  let next = ics(extra);
  const feed = await subscribeICalendar({ ...options,
    async read(_, request) { signals.push(request.signal); return next; },
    watch(changed, withdrawn) { hints.push({ changed, withdrawn }); return () => {}; }
  });
  const r = await open(feed.subscription);
  const old = r.openView('A'), events = [];
  old.observe({ kind: 'workspace' }, { onEvent: e => events.push(e.type) });
  const pending = Promise.withResolvers();
  next = pending.promise;
  const reading = feed.refresh();
  await turn();
  assert.equal(r.revoke('A').status, 'ok');
  assert.ok(signals[1].aborted);
  assert.deepEqual(events, ['snapshot', 'closed']);
  assert.equal(checkpoint(path), undefined);
  next = ics(standup);
  r.grant('A');
  await r.calendarReady();
  pending.resolve(ics(closure));
  await reading;
  await hints[0].changed();
  hints[0].withdrawn();
  assert.equal(signals.length, 3);
  assert.equal(old.query({ kind: 'workspace' }).status, 'unavailable');
  assert.deepEqual(calendar(r).days, []);
  assert.equal(calendar(r).entries[0].time, '01:30');
  const late = Promise.withResolvers();
  next = late.promise;
  const blocked = feed.refresh();
  await turn();
  hints[1].withdrawn();
  await blocked;
  assert.ok(signals.at(-1).aborted);
  late.resolve(ics(extra));
  await turn();
  assert.equal(calendar(r).state, 'unavailable');
  assert.equal(checkpoint(path), undefined);
  // Reopening the workspace is not permission to revive a withdrawn feed.
  const reads = signals.length;
  const reopened = await open(feed.subscription);
  await feed.refresh();
  assert.equal(signals.length, reads);
  assert.equal(hints.length, 2);
  assert.equal(calendar(reopened).state, 'unavailable');
  assert.equal(checkpoint(path), undefined);
});

test('changing address, account or scope never inherits a previous checkpoint', async t => {
  const { path, open } = exercise(t), cursors = [];
  const read = async (_, request) => { cursors.push(request.checkpoint); return ics(extra); };
  for (const override of [{}, { url: 'https://example.invalid/b.ics' }, { accountBinding: 'B' },
    { unit: { ...binding.unit, scope: 'second' } }, { through: '2026-12-22' }]) {
    const feed = await subscribeICalendar({ ...options, ...override, read });
    const r = await open(feed.subscription);
    assert.equal(calendar(r).revision, 1);
    r.close();
  }
  assert.deepEqual(cursors, [0, 0, 0, 0, 0]);
});

test('a versioned enterprise adapter cannot replace a complete set with a partial, stale or foreign read', async t => {
  const { path, open } = exercise(t);
  const first = { schema: 'worknerve.nextgen.calendar.v1', revision: 7, mode: 'replace-window',
    ...binding, coverage: 'complete', observedAt: '2026-12-16T12:00:00Z',
    days: [{ date: '2026-12-19', label: '班', kind: 'workday' }] };
  let hint, response = first;
  const runtime = await open({ ...binding,
    watch(changed) { hint = changed; return () => {}; }, read: async () => response });
  const before = checkpoint(path);
  assert.equal(before.revision, 7);
  for (const override of [{ revision: 6 }, { revision: 7 }, { coverage: 'partial' }, { mode: 'page' },
    { accountBinding: 'other' }, { unit: { ...binding.unit, sourceInstanceId: 'office-b' } },
    { businessTimeZone: 'America/New_York' }, { through: '2027-01-30' },
    { days: [{ date: '2026-11-30', label: 'outside', kind: 'holiday' }] }]) {
    response = { ...first, revision: 8, days: [], ...override };
    await hint();
    assert.deepEqual(checkpoint(path), before);
    assert.equal(calendar(runtime).state, 'unavailable');
    response = first;
    await hint();
    assert.equal(calendar(runtime).revision, 7);
  }
  response = { ...first, revision: 8, days: [] };
  await hint();
  assert.equal(checkpoint(path).revision, 8);
  assert.deepEqual(calendar(runtime).days, []);
  assert.equal(runtime.meta().sourceRevision, 1);
});

test('a change during an active read supersedes it and flushes only the last complete feed', async t => {
  const { open } = exercise(t);
  const pending = Promise.withResolvers();
  let text = ics(extra);
  const feed = await subscribeICalendar({ ...options, read: async () => text });
  const runtime = await open(feed.subscription);
  const frames = [];
  runtime.openView('A').observe({ kind: 'workspace' }, { onEvent: frame => frames.push(frame) });
  text = pending.promise;
  const old = feed.refresh();
  await turn();
  text = ics(standup);
  const fresh = feed.refresh();
  pending.resolve(ics(closure));
  await Promise.all([old, fresh]);
  assert.deepEqual(frames.map(f => f.type), ['snapshot', 'calendar']);
  assert.equal(frames[1].calendar.revision, 2);
  assert.deepEqual(frames[1].calendar.days, []);
  assert.equal(frames[1].calendar.entries[0].time, '01:30');
});

test('a noisy watch cannot starve the calendar, hide a failed read or advance a superseded checkpoint', async t => {
  const { path, open } = exercise(t);
  let hint, mode = 'initial', reads = 0;
  const feed = await subscribeICalendar({ ...options,
    watch(changed) { hint = changed; return () => {}; },
    async read() {
      reads++;
      if (mode === 'initial') return ics(extra);
      if (mode === 'quiet') return ics(standup);
      // Continuous notifications arrive during each read, even when it fails.
      if (reads < 66) void hint();
      if (mode === 'drop') throw Error('disconnected');
      return ics(closure);
    }
  });
  const runtime = await open(feed.subscription);
  const original = checkpoint(path), events = [];
  runtime.openView('A').observe({ kind: 'workspace' }, { onEvent: e => events.push(e) });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  mode = 'noisy';
  await feed.refresh();
  assert.equal(reads, 3, 'one in-flight and at most one immediate follow-up');
  assert.deepEqual(checkpoint(path), original);
  assert.equal(calendar(runtime).state, 'unavailable');
  mode = 'drop';
  for (let i = 0; i < 100; i++) void hint();
  await turn();
  assert.equal(reads, 3, 'notifications share the pending retry');
  t.mock.timers.tick(2000);
  await turn();
  assert.equal(reads, 4);
  assert.equal(calendar(runtime).state, 'unavailable');
  assert.deepEqual(checkpoint(path), original);
  mode = 'quiet';
  t.mock.timers.tick(60000);
  await turn();
  assert.equal(reads, 5);
  assert.equal(checkpoint(path).revision, 2);
  assert.equal(calendar(runtime).entries[0].time, '01:30');
  assert.deepEqual(events.map(e => e.calendar?.state ?? e.type), ['snapshot', 'unavailable', 'current']);
  assert.equal(current(runtime).unread.length, 0);
});

test('watch bursts across turns share a read, keep the last publication and stop on withdrawal', async t => {
  const { open, path } = exercise(t);
  let hint, withdraw, reads = 0, text = ics(extra);
  const feed = await subscribeICalendar({ ...options,
    watch(changed, withdrawn) { hint = changed; withdraw = withdrawn; return () => {}; },
    async read() { reads++; return text; }
  });
  const runtime = await open(feed.subscription);
  const baseline = checkpoint(path);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const input of [text, 'BEGIN:VCALENDAR']) {
    text = input;
    const before = reads, tickets = [];
    for (let i = 0; i < 100; i++) { tickets.push(hint()); await turn(); }
    t.mock.timers.tick(1000);
    await Promise.all(tickets);
    assert.equal(reads, before + 1);
    assert.deepEqual(checkpoint(path), baseline);
  }
  assert.equal(calendar(runtime).state, 'unavailable');
  const recovery = hint();
  await turn();
  text = ics(standup);
  const newer = hint();
  t.mock.timers.tick(1000);
  await Promise.all([recovery, newer]);
  assert.equal(reads, 4);
  assert.equal(calendar(runtime).entries[0].time, '01:30');
  const queued = hint();
  withdraw();
  await queued;
  t.mock.timers.tick(60000);
  await turn();
  assert.equal(reads, 4);
  assert.equal(checkpoint(path), undefined);
});

for (const resume of ['refresh', 'quiet']) test('a persistent push source cannot renew an exhausted recovery budget: ' + resume, async t => {
  const { open } = exercise(t);
  let hint, reads = 0, offline = true;
  const feed = await subscribeICalendar({ ...options,
    watch(changed) { hint = changed; return () => {}; },
    async read() { reads++; if (offline) throw Error('offline'); return ics(extra); }
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runtime = await open(feed.subscription);
  for (let i = 0; i < 240; i++) {
    void hint();
    t.mock.timers.tick(250);
    await turn();
  }
  assert.equal(reads, 4);
  assert.equal(calendar(runtime).state, 'unavailable');
  offline = false;
  if (resume === 'refresh') await feed.refresh();
  else {
    // The last hint is not lost if the storm ends without a manual refresh.
    t.mock.timers.tick(1500);
    await turn();
    t.mock.timers.tick(1500);
    await turn();
  }
  assert.equal(calendar(runtime).state, 'current');
  t.mock.timers.tick(60000);
  await turn();
  assert.equal(reads, 5);
});

for (const mode of ['published', 'echo', 'withdrawn']) test('a hint during the final retry has one trailing opportunity: ' + mode, async t => {
  const { path, open } = exercise(t);
  const last = Promise.withResolvers();
  let reads = 0, hint;
  const feed = await subscribeICalendar({ ...options,
    watch(changed) { hint = changed; return () => {}; },
    async read() {
      reads++;
      if (reads <= 3) throw Error('offline');
      if (reads === 4) return last.promise;
      if (mode === 'echo') { void hint(); throw Error('still offline'); }
      return ics(standup);
    }
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runtime = await open(feed.subscription);
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(8000); await turn(); }
  assert.equal(reads, 4);
  for (let i = 0; i < 100; i++) { void hint(); await turn(); }
  last.reject(Error('lost earlier response'));
  await turn();
  if (mode === 'withdrawn') feed.unsubscribe();
  for (let i = 0; i < 12; i++) { t.mock.timers.tick(10000); await turn(); }
  assert.equal(reads, mode === 'withdrawn' ? 4 : 5);
  assert.equal(calendar(runtime).state, mode === 'published' ? 'current' : 'unavailable');
  assert.equal(checkpoint(path)?.revision, mode === 'published' ? 1 : undefined);
});

test('a watch echo after a rejected read stops until a local refresh', async t => {
  const { open } = exercise(t);
  let hint, reads = 0, offline = true;
  const feed = await subscribeICalendar({ ...options,
    watch(changed) { hint = changed; return () => {}; },
    async read() {
      reads++;
      if (!offline) return ics(extra);
      setImmediate(() => void hint());
      throw Error('failed with asynchronous echo');
    }
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runtime = await open(feed.subscription);
  for (let i = 0; i < 24; i++) {
    await turn();
    t.mock.timers.tick(8000);
    await turn();
  }
  assert.equal(reads, 5);
  assert.equal(calendar(runtime).state, 'unavailable');
  offline = false;
  await feed.refresh();
  assert.equal(calendar(runtime).state, 'current');
  const next = hint();
  t.mock.timers.tick(1000);
  await next;
  assert.equal(reads, 7);
});

test('a failed watch and a silent transport outage have bounded retries and retired callbacks', async t => {
  const { open } = exercise(t), attempts = [];
  let reads = 0, online = false;
  const feed = await subscribeICalendar({ ...options,
    watch(changed, withdrawn) {
      attempts.push({ changed, withdrawn });
      if (attempts.length === 1) { void changed(); throw Error('watch offline'); }
      return () => {};
    },
    async read() { reads++; if (!online) throw Error('drop'); return ics(extra); }
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runtime = await open(feed.subscription);
  assert.equal(reads, 0);
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(60000); await turn(); }
  assert.equal(attempts.length, 2);
  assert.ok(reads > 1 && reads <= 4);
  const stopped = reads;
  await attempts[0].changed();
  attempts[0].withdrawn();
  assert.equal(reads, stopped);
  assert.equal(calendar(runtime).state, 'unavailable');
  online = true;
  await feed.refresh();
  assert.equal(calendar(runtime).state, 'current');
  assert.equal(reads, stopped + 1);
});

test('after the watch retry budget an explicit refresh can reconnect, but old callbacks cannot', async t => {
  const { open } = exercise(t);
  const attempts = [];
  let reads = 0, online = false, stops = 0;
  const feed = await subscribeICalendar({ ...options,
    watch(changed, withdrawn) {
      attempts.push({ changed, withdrawn });
      if (!online) throw Error('offline');
      return () => stops++;
    },
    async read() { reads++; return ics(standup); }
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runtime = await open(feed.subscription);
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(60000); await turn(); }
  assert.equal(attempts.length, 4);
  assert.equal(reads, 0);
  assert.equal(calendar(runtime).state, 'unavailable');
  online = true;
  for (const attempt of attempts.slice()) { await attempt.changed(); attempt.withdrawn(); }
  assert.equal(attempts.length, 4);
  await feed.refresh();
  assert.equal(attempts.length, 5);
  assert.equal(reads, 1);
  assert.equal(calendar(runtime).revision, 1);
  feed.unsubscribe();
  assert.equal(stops, 1);
  assert.equal(calendar(runtime).state, 'unavailable');
});

test('ambiguous access and date fields are rejected before lossy normalization', async t => {
  const { path, open } = exercise(t);
  let text = ics(extra);
  const feed = await subscribeICalendar({ ...options, read: async () => text });
  const runtime = await open(feed.subscription), before = checkpoint(path);
  for (const fields of [
    'CLASS:PUBLIC\r\nCLASS:PRIVATE', 'CLASS:', 'CLASS:UNCLASSIFIED',
    'STATUS:CONFIRMED\r\nSTATUS:cancelled', 'SUMMARY:duplicate',
    'BEGIN:VEVENT\r\nUID:inner\r\nEND:VEVENT'
  ]) {
    text = ics(extra.replace('END:VEVENT', fields + '\r\nEND:VEVENT'));
    await feed.refresh();
    assert.equal(calendar(runtime).state, 'unavailable', fields);
    assert.deepEqual(checkpoint(path), before);
  }
  for (text of [
    ics(extra.replace('END:VEVENT', 'END:VTODO')), ics(extra.replace('20261219', '202612190')),
    ics(standup.replace('173000Z', '173000+0800')),
    ics(standup.replace('DTSTART:20261216T173000Z', 'DTSTART;TZID=Other;tzid=Asia/Singapore:20261216T173000')),
    ics(extra.replace('VALUE=DATE', 'VALUE=DATE;VALUE=DATE')), ics(extra) + ics(closure)
  ]) {
    await feed.refresh();
    assert.equal(calendar(runtime).state, 'unavailable');
    assert.deepEqual(checkpoint(path), before);
  }
  text = ics(extra.replace('END:VEVENT', 'STATUS:can\r\n celled\r\nEND:VEVENT'),
    standup.replace('END:VEVENT', 'CLASS:private\r\nEND:VEVENT'),
    closure.replace('END:VEVENT', 'STATUS:TENTATIVE\r\nEND:VEVENT'));
  await feed.refresh();
  assert.deepEqual(calendar(runtime).days, []);
  assert.equal(calendar(runtime).entries.length, 3);
  assert.ok(calendar(runtime).entries.every(e => e.label === '跨年休假'));
  assert.doesNotMatch(checkpoint(path).reading, /协调|补班/);
});

test('an orphaned event or access flag cannot turn a partial feed into a deletion or publish its title', async t => {
  const { path, open } = exercise(t);
  let text = ics(extra);
  const feed = await subscribeICalendar({ ...options, read: async () => text });
  const runtime = await open(feed.subscription), before = checkpoint(path);
  const view = runtime.openView('A'), frames = [];
  view.observe({ kind: 'workspace' }, { onEvent: frame => frames.push(frame) });
  const broken = extra.split('\r\n').slice(1, -1).join('\r\n');
  const meeting = entry('review', 'DTSTART:20261216T173000Z', 'SUMMARY:withheld-review');
  for (text of [
    ics('LOCATION:room3', 'ATTENDEE:mailto:fake@example.invalid', 'ORGANIZER:mailto:owner@example.invalid'),
    ...['ATTENDEE', 'ORGANIZER', 'LOCATION', 'ATTACH', 'CONTACT', 'RESOURCES', 'PRIORITY', 'GEO',
      'CREATED', 'COMMENT', 'REQUEST-STATUS', 'RELATED-TO', 'CONFERENCE', 'TRIGGER', 'UNKNOWN-FIELD']
      .map(field => ics(field + ':withheld-review')),
    ics(broken), ics(broken, meeting), ics(meeting, 'class:private'), ics('STATUS:CANCELLED', meeting),
    ics(meeting, 'CLASS:CONFI\r\n DENTIAL'), ics(meeting, 'DTEND:20261216T183000Z'),
    ics(meeting.replace('END:VEVENT', 'BEGIN:VALARM\r\nCLASS:PRIVATE\r\nEND:VALARM\r\nEND:VEVENT')),
    ics(extra, 'SUMMARY:withheld-review'), ics().replace(/PRODID:.+\r\n/, ''), ics('PRODID:second'),
    ics().replace(/PRODID:.+/, 'PRODID: '), ics('CALSCALE:unrecognized'),
    ics().replace('VERSION:2.0', 'BEGIN:VEVENT\r\nVERSION:2.0\r\nEND:VEVENT')
  ]) {
    await feed.refresh();
    assert.equal(calendar(runtime).state, 'unavailable');
    assert.deepEqual(checkpoint(path), before);
    assert.doesNotMatch(JSON.stringify([current(runtime), frames, checkpoint(path)]), /withheld-review/);
    text = ics(extra);
    await feed.refresh();
    assert.equal(calendar(runtime).revision, 1);
    assert.deepEqual(checkpoint(path), before);
  }
  assert.ok(frames.slice(1).every(frame => frame.type === 'calendar' && frame.basis.version === 1));
  assert.deepEqual(frames.slice(-2).map(f => f.calendar.state), ['unavailable', 'current']);
  text = ics();
  await feed.refresh();
  assert.equal(calendar(runtime).revision, 2);
  assert.deepEqual(calendar(runtime).days, []);
  assert.equal(checkpoint(path).revision, 2);
  assert.equal(current(runtime).version, 1);
  assert.equal(current(runtime).unread.length, 0);
});

test('calendar metadata, observance dates and alarm summaries are not event records', async t => {
  const { path, open } = exercise(t);
  const timezone = ['BEGIN:VTIMEZONE', 'TZID:Asia/Singapore', 'BEGIN:STANDARD', 'DTSTART:19820101T000000',
    'TZOFFSETFROM:+0730', 'TZOFFSETTO:+0800', 'RDATE:19820101T000000', 'END:STANDARD', 'END:VTIMEZONE'];
  const alarm = ['BEGIN:VALARM', 'ACTION:EMAIL', 'TRIGGER:-PT30M', 'DESCRIPTION:reminder',
    'SUMMARY:ignored-reminder', 'ATTENDEE:mailto:someone@example.invalid', 'END:VALARM'];
  const payload = ics('CALSCALE:GREGORIAN', 'UID:calendar', 'NAME:team', 'CATEGORIES:REST',
    'DESCRIPTION:team schedule', 'URL:https://example.invalid/team', 'LAST-MODIFIED:20261216T080000Z',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-WR-CALNAME:office', 'X-WR-TIMEZONE:Asia/Singapore',
    ...timezone, extra,
    entry('review', 'DTSTART;TZID=Asia/Singapore:20261217T090000', 'SUMMARY:评审', ...alarm));
  const feed = await subscribeICalendar({ ...options, read: async () => payload });
  const runtime = await open(feed.subscription);
  assert.equal(calendar(runtime).days.length, 1);
  assert.deepEqual(calendar(runtime).entries, [{ date: '2026-12-17', time: '09:00', label: '评审' }]);
  assert.doesNotMatch(checkpoint(path).reading, /ignored-reminder|someone@example/);
});

test('synchronous unsubscribe during registration fences the baseline and releases the listener once', async t => {
  const { path, open } = exercise(t);
  let reads = 0, releases = 0;
  const feed = await subscribeICalendar({ ...options,
    watch() { feed.unsubscribe(); return () => releases++; },
    async read() { reads++; return ics(extra); }
  });
  const runtime = await open(feed.subscription);
  await feed.refresh();
  assert.equal(calendar(runtime).state, 'unavailable');
  assert.equal(checkpoint(path), undefined);
  runtime.close();
  assert.equal(reads, 0);
  assert.equal(releases, 1);
});

test('a later retrieval of the same source edition preserves its observation, a changed payload conflicts', async t => {
  const { path, open } = exercise(t);
  let observedAt = '2026-12-19T09:00:00Z', text = ics(extra);
  const feed = await subscribeICalendar({ ...options, versioning: 'source',
    read: async () => ({ text, observedAt, revision: 31 }) });
  const runtime = await open(feed.subscription), first = calendar(runtime), stored = checkpoint(path);
  observedAt = '2026-12-19T09:01:00Z';
  await feed.refresh();
  assert.deepEqual(calendar(runtime), first);
  text = ics(standup);
  await feed.refresh();
  assert.equal(calendar(runtime).state, 'unavailable');
  assert.deepEqual(checkpoint(path), stored);
});

test('UTC instants survive a clock rollback and overnight meetings never turn into all-day entries', async t => {
  const { open } = exercise(t);
  const meeting = (a, b) => ics(entry('m', 'SUMMARY:跨时区会议', 'DTSTART:' + a, 'DTEND:' + b));
  const rollback = await subscribeICalendar({ ...options, from: '2026-11-01', businessTimeZone: 'America/New_York',
    read: async () => meeting('20261101T053000Z', '20261101T061000Z') });
  const runtime = await open(rollback.subscription);
  assert.equal(calendar(runtime).state, 'unavailable', 'New York days must not appear in the Singapore workspace');
  assert.equal((await runtime.ingest({ ...buildBuiltinNextGenRevision(2), businessTimeZone: 'America/New_York' })).status, 'ok');
  assert.deepEqual(calendar(runtime).entries, [{ date: '2026-11-01', label: '跨时区会议', time: '01:30' }]);
  assert.equal((await runtime.ingest(buildBuiltinNextGenRevision(3))).status, 'ok');
  const overnight = await subscribeICalendar({ ...options, read: async () => meeting('20261216T153000Z', '20261216T170000Z') });
  assert.deepEqual(calendar(await open(overnight.subscription)).entries, [
    { date: '2026-12-16', label: '跨时区会议', time: '23:30' },
    { date: '2026-12-17', label: '跨时区会议', time: '00:00' }
  ]);
});
