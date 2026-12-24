import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildR101SourceBaseline, createBuiltinSyntheticRequirementsSource,
  createNextGenWorkspaceRuntime, readRequirementReadUnit } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { collectReadings, finishLabel } from '../../packages/dsh-plugin/src/client/workspace/domain/signals.ts';
import { personalWork } from '../../packages/dsh-plugin/src/client/workspace/domain/personal.ts';

async function setup(t, at, fixture = buildR101SourceBaseline()) {
  const dir = mkdtempSync(join(tmpdir(), 'wn-clock-'));
  let now = Date.parse(at);
  const options = { databasePath: join(dir, 'db'), r101Stream: 'example', evaluationClock: { kind: 'trial', now: () => now } };
  let rt = createNextGenWorkspaceRuntime(options);
  t.after(() => { rt.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); });
  assert.equal((await rt.ingest(fixture)).status, 'ok');
  const frames = [];
  const listener = rt.openView('A').observe({ kind: 'workspace' }, { onEvent(e) { frames.push(e); } });
  return {
    get rt() { return rt; }, frames, listener,
    move(date) { now = Date.parse(date); listener.reassess(); },
    read(version) { return rt.query('A', { kind: 'workspace', version }).snapshot; },
    restart() { rt.close(); rt = createNextGenWorkspaceRuntime(options); }
  };
}

test('authorized midnight reassesses the node, delivery and my tasks without fabricating a source revision or receipt', async t => {
  const env = await setup(t, '2026-12-19T15:59:59.999Z');
  for (const [revision, date, occurredAt] of [
    [7, '2026-12-20', '2026-12-15T02:30:00Z'], [8, '2026-12-22', '2026-12-15T06:45:00Z']
  ]) {
    const source = createBuiltinSyntheticRequirementsSource({ revision, date, occurredAt });
    assert.equal(await env.rt.receiveR101(() => readRequirementReadUnit(source)), 'ok');
  }
  assert.equal(env.rt.openView('A').markSeen(env.read().unread[0].receipt), true);
  const base = env.read();
  const viewer = { personId: 'P-ZHOU', binding: 'synthetic-demo' };
  const before = project(base, viewer);
  const item = v => personalWork(v).current.find(i => i.id === 'T-101-2-1');
  const row = v => v.byId.get('R-101');
  assert.equal(before.today, '2026-12-19');
  assert.equal(row(before).nodes[0].days, 1);
  assert.equal(item(before).overdueDays, 1);
  const first = env.frames.length;
  for (let i = 0; i < 100; i++) env.listener.reassess();
  assert.equal(env.frames.length, first);
  env.move('2026-12-19T16:00:00Z');
  const today = project(env.read(), viewer);
  assert.equal(row(today).nodes[0].state, 'today');
  assert.equal(row(today).delivery.days, 2);
  env.move('2026-12-20T15:59:59Z');
  assert.equal(env.frames.length, first + 1);
  env.move('2026-12-20T16:00:00Z');
  const now = env.read();
  const after = project(now, viewer);
  assert.equal(after.today, '2026-12-21');
  assert.equal(row(after).nodes[0].days, -1);
  assert.equal(finishLabel(row(after)), '明天交付');
  assert.equal(item(after).overdueDays, 3);
  assert.equal(now.unread.length, 1);
  assert.deepEqual({ ...base, outlook: now.outlook }, now);
  const updates = env.frames.slice(first);
  assert.deepEqual(updates.map(e => e.type), ['outlook', 'outlook']);
  for (const e of updates)
    assert.deepEqual(e.basis, { version: 3, sourceRevision: 3, digest: base.digest });
  assert.deepEqual(updates[1].outlook, now.outlook);
  assert.equal(env.read(3).outlook.date, '2026-12-15');
  assert.equal(env.read(3).outlook.clock, undefined);
  env.restart();
  assert.deepEqual(env.read(), now);
  env.listener.reassess();
  assert.equal(env.frames.at(-1).type, 'closed');
});

test('current business date never moves the cutoff for a future source fact, revoked observers stay closed', async t => {
  const data = buildR101SourceBaseline();
  data.documents[0].updatedAt = '2026-12-16T02:00:00Z';
  const env = await setup(t, '2026-12-15T12:00:00Z', data);
  const read = () => collectReadings(project(env.read())).all.filter(r => r.target.id === data.documents[0].id);
  const first = read();
  env.move('2026-12-22T00:00:00Z');
  assert.deepEqual(read(), first);
  assert.ok(!read().some(r => r.when !== undefined));
  assert.equal(env.read().observedAt, data.observedAt);
  assert.deepEqual(env.read().unread, []);
  env.rt.revoke('A');
  env.move('2026-12-23T00:00:00Z');
  env.rt.grant('A');
  env.move('2026-12-24T00:00:00Z');
  assert.deepEqual(env.frames.map(e => e.type), ['snapshot', 'outlook', 'closed']);
  assert.equal(env.frames.at(-1).reason, 'revoked');
  assert.equal(env.read().outlook.date, '2026-12-24');
});

test('25-hour business day, skipped wakes and clock rollback never duplicate the live assessment', async t => {
  const data = buildR101SourceBaseline();
  data.businessTimeZone = 'America/New_York';
  const env = await setup(t, '2027-11-07T04:00:00Z', data);
  env.move('2027-11-07T06:30:00Z');
  env.move('2027-11-08T04:59:59.999Z');
  assert.equal(env.frames.length, 1);
  env.move('2027-11-08T05:00:00Z');
  env.move('2027-11-11T05:00:00Z');
  assert.deepEqual(env.frames.slice(1).map(e => e.outlook.date), ['2027-11-08', '2027-11-11']);
  env.move('2027-11-09T05:00:00Z');
  assert.equal(env.frames.at(-1).type, 'closed');
  assert.equal(env.rt.meta().version, 1);
});
