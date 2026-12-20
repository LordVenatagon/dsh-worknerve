import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { buildR101SourceBaseline, createNextGenWorkspaceRuntime, subscribeICalendar } from '@worknerve/dsh-plugin/backend';
import { readReleaseLog } from '../../packages/worknerve/src/domains/adapter/release-log.ts';
import { mapRelease, pinReleaseSource, previewReleaseMapping } from '../../packages/worknerve/src/domains/adapter/release-mapping.ts';
import { reviewRelease } from '../../packages/worknerve/src/composition/release-engineering.ts';
import { scheduleFeed } from '../../packages/dsh-plugin/src/backend/nextgen-schedule.ts';
import { trialReleasePages } from '../../scripts/trial-release-log.mjs';

// ED01-A / SDK-01,03,08, DD05 §4 and FR-03/04. The raw publisher does
// not import the mapper. Business expectations here are independent.
const binding = (tenant, port) => ({ operation: 'release.audit.read', tenant, port });
const pages = (sequence = 7) => trialReleasePages('cedar', sequence);
const compact = input => [{ ...input[0], records: input.flatMap(p => p.records), next: null }];
const change = (ps, index, patch) => Object.assign(ps[index].records[0], patch);
const row = snapshot => snapshot.requirements.find(requirement => requirement.id === 'R-101');

test('one native connector, two compiled workflows and two different meanings of plannedDate', async () => {
  for (const tenant of ['orchid', 'cedar']) {
    const { target } = pinReleaseSource(binding(tenant, 12345));
    const raw = trialReleasePages(tenant, 7);
    const cursors = [];
    const unit = await readReleaseLog(target, async cursor => {
      cursors.push(cursor);
      if (cursor) raw[0].records[0].state = 99; // previous buffers may be recycled
      return { status: 'ok', body: raw[cursors.length - 1] };
    });
    assert.deepEqual(cursors, [null, 'part-b-7', 'part-c-7']);
    assert.equal(unit.status, 'ok');
    const mapped = mapRelease(target, unit.observation);
    const { candidate, origin } = mapped;
    assert.equal(mapped.status, 'ok');
    assert.equal(candidate.date, '2026-12-20');
    assert.equal(candidate.prior, '2026-12-18');
    assert.equal(candidate.occurredAt, '2026-12-15T02:30:00Z');
    assert.equal(candidate.basis.observedAt, '2026-12-15T02:30:05Z');
    assert.equal(candidate.basis.id, tenant === 'orchid' ? 'ORCHID-7' : 'CEDAR-7');
    assert.equal(candidate.basis.source, tenant === 'orchid'
      ? 'change-desk/orchid/rollout/R-101/plannedDate' : 'change-desk/cedar/gated/R-101/shipOn');
    assert.equal(origin.rule, tenant === 'orchid' ? 'orchid.release.v1' : 'cedar.window.v1');
    assert.equal(origin.editId, 'CHANGE-7');
    assert.equal(origin.snapshot, 'snapshot-7');
    const input = trialReleasePages(tenant, 7);
    const replay = await previewReleaseMapping(tenant, compact(input));
    assert.deepEqual(replay.candidate, candidate);
    assert.deepEqual(replay.origin, origin);
    assert.deepEqual(await previewReleaseMapping(tenant, input), replay);
  }
});

const negatives = [
  ['scope', p => { p[1].tenant = 'orchid'; }],
  ['scope', p => { p[2].account = 'do-not-disclose'; }],
  ['scope', p => { p[0].project = 'rollout'; }],
  ['scope', p => { p[1].ticket = 'R-102'; }],
  ['scope', p => change(p, 2, { ticket: 'R-102' })],
  ['shape', p => { p[1].extra = 'approved'; }],
  ['shape', p => change(p, 2, { approved: true })],
  ['shape', p => { delete p[2].records[0].id; }],
  ['edition', p => { p[2].snapshot = 'snapshot-8'; }],
  ['edition', p => { p[2].sequence = 8; }],
  ['edition', p => { p[1].captured = '2026-12-15T02:30:08Z'; }],
  ['pagination', p => { p[2].cursor = 'other'; }],
  ['pagination', p => { p[1].next = p[1].cursor; }],
  ['pagination', p => { p[0].next = 'https://example.invalid'; }],
  ['pagination', p => { p[1].offset = 2; }],
  ['pagination', p => { p[2].next = 'again'; }],
  ['coverage', p => { p[0].next = null; }],
  ['coverage', p => { p[2].records = []; }],
  ['coverage', p => { p[0].total = 2; }],
  ['workflow', p => change(p, 0, { state: 30 })],
  ['workflow', p => change(p, 0, { process: 'direct' })],
  ['workflow', p => change(p, 0, { state: '70' })],
  ['workflow', p => change(p, 0, { state: 99 })],
  ['field', p => { // fully corroborated, but only the testing date changed
    change(p, 0, { plannedDate: '2026-12-20' });
    change(p, 1, { field: 'plannedDate' });
    change(p, 2, { field: 'plannedDate' });
  }],
  ['conflict', p => change(p, 0, { shipOn: '2026-12-21' })],
  ['conflict', p => change(p, 2, { before: '2026-12-19' })],
  ['conflict', p => change(p, 2, { field: 'plannedDate' })],
  ['date', p => change(p, 1, { after: '2026-02-29' })],
  ['date', p => change(p, 1, { after: '2026-12-18' })],
  ['evidence', p => change(p, 2, { action: 'requested' })],
  ['evidence', p => change(p, 2, { id: null })],
  ['evidence', p => change(p, 2, { reason: ' ' })],
  ['evidence', p => change(p, 2, { edit: 'unrelated' })],
  ['evidence', p => change(p, 2, { sequence: 8 })],
  ['evidence', p => change(p, 2, { time: '2026-12-15T02:31:00Z' })],
  ['evidence', p => change(p, 2, { time: null })]
];

test('candidate replay reports a bounded reason and page, never installs a rule or echoes rejected material', async () => {
  for (const [reason, mutate] of negatives) {
    const raw = pages();
    mutate(raw);
    const result = await previewReleaseMapping('cedar', raw);
    assert.equal(result.reason, reason, String(mutate));
    assert.equal(result.rule, 'cedar.window.v1');
    assert.ok(result.page >= 1 && result.page <= 3);
    assert.deepEqual(Object.keys(result).sort(), ['field', 'operation', 'page', 'reason', 'rule', 'status']);
    assert.doesNotMatch(JSON.stringify(result), /do-not-disclose/);
  }
  const call = input => spawnSync(process.execPath, ['scripts/replay-r101.mjs', 'cedar', '--stdin'],
    { windowsHide: true, encoding: 'utf8', input: JSON.stringify(input) });
  assert.deepEqual(JSON.parse(call(pages()).stdout), await previewReleaseMapping('cedar', pages()));
  const rejected = call(trialReleasePages('orchid', 7));
  assert.equal(rejected.status, 1);
  assert.equal(JSON.parse(rejected.stdout).reason, 'scope');
  assert.equal(call([compact(pages())[0], pages()[2]]).status, 1);
  assert.equal(call(['x'.repeat(65537)]).status, 2);
});

async function exercise(t, tenant = 'cedar', calendar) {
  const dir = mkdtempSync(join(tmpdir(), 'wn-release-'));
  const databasePath = join(dir, 'workspace.sqlite');
  const requests = [];
  let runtime, source = trialReleasePages(tenant, 7);
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const cursor = url.searchParams.get('cursor');
    assert.equal(req.method, 'GET');
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    assert.equal(url.pathname, '/change-desk/' + tenant + '/R-101/audit');
    assert.deepEqual([...url.searchParams.keys()], cursor ? ['since', 'cursor'] : ['since']);
    requests.push([Number(url.searchParams.get('since')), cursor]);
    const index = cursor === null ? 0 : cursor.startsWith('part-b') ? 1 : 2;
    res.setHeader('Content-Type', 'application/json');
    if (typeof source === 'function') return source(index, res);
    if (!source[index]) return res.writeHead(204).end();
    res.end(JSON.stringify(source[index]));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const options = { databasePath, calendar, r101Source: binding(tenant, server.address().port) };
  t.after(() => {
    runtime?.close();
    server.close();
    server.closeAllConnections();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  runtime = createNextGenWorkspaceRuntime(options);
  assert.equal((await runtime.ingest(buildR101SourceBaseline())).status, 'ok');
  const sql = callback => {
    const db = new DatabaseSync(databasePath);
    try { return callback(db); } finally { db.close(); }
  };
  return {
    options, requests, sql,
    state: () => sql(db => db.prepare(`SELECT
      (SELECT value FROM nextgen_meta WHERE key='r101Source') AS checkpoint,
      (SELECT COUNT(*) FROM nextgen_snapshot_version) AS versions,
      (SELECT COUNT(*) FROM nextgen_schedule_origin) AS origins,
      (SELECT COUNT(*) FROM nextgen_receipt) AS receipts,
      (SELECT COUNT(*) FROM nextgen_unread) AS unread,
      (SELECT COUNT(*) FROM nextgen_change WHERE requirement_id='R-101') AS changes`).get()),
    get runtime() { return runtime; },
    set source(input) { source = input; },
    poll: signal => runtime.pollR101(signal),
    read: version => runtime.query('A', { kind: 'workspace', version }).snapshot,
    restart() { runtime.close(); runtime = createNextGenWorkspaceRuntime(options); }
  };
}

test('a changed Cedar interpretation is reviewable without changing the live rule, checkpoint or plan', async t => {
  const env = await exercise(t);
  assert.equal(await env.poll(), 'ok');
  const state = env.state(), snapshot = env.read(), requests = env.requests.length, events = [];
  env.runtime.openView('A').observe({ kind: 'workspace' }, { onEvent: event => events.push(event.type) });
  const changed = pages(8);
  change(changed, 0, { plannedDate: '2026-12-22', shipOn: '2026-12-19' });
  change(changed, 1, { field: 'plannedDate' });
  change(changed, 2, { field: 'plannedDate' });
  const scope = { tenant: 'cedar', project: 'gated' };
  const draft = await reviewRelease({ mode: 'build', ...scope }, JSON.stringify([changed]));
  assert.equal(draft.status, 'candidate');
  assert.equal(draft.mode, 'revision');
  assert.deepEqual(draft.changes, [{ key: 'field', before: 'shipOn', after: 'plannedDate' }]);
  assert.deepEqual(draft.checks[0].baseline, { status: 'invalid', reason: 'field', page: 2 });
  assert.equal(draft.checks[0].proposed.date, '2026-12-22');
  assert.equal(draft.artifact.baseline.id, 'cedar.window.v1');
  assert.notEqual(draft.rule, 'cedar.window.v1');
  const historical = await reviewRelease({ mode: 'replay', ...scope, pin: draft.pin },
    JSON.stringify({ artifact: draft.artifact, samples: [pages()] }));
  assert.equal(historical.status, 'blocked');
  assert.equal(historical.sequence, 7);
  assert.equal(historical.comparison.baseline.date, '2026-12-20');
  assert.equal(historical.comparison.proposed.reason, 'field');
  assert.equal(historical.expectedField, 'plannedDate');
  assert.equal(historical.observedField, 'shipOn');
  assert.equal(env.requests.length, requests);
  assert.deepEqual(env.state(), state);
  assert.deepEqual(env.read(), snapshot);
  assert.deepEqual(events, ['snapshot']);
  assert.throws(() => pinReleaseSource({ ...env.options.r101Source, rule: draft.artifact.rule }));
  env.source = changed;
  assert.equal(await env.poll(), 'invalid');
  assert.deepEqual(env.state(), state);
  assert.deepEqual(env.read(), snapshot);
  assert.deepEqual(events, ['snapshot']);
  env.restart();
  assert.deepEqual(env.state(), state);
  env.source = pages(8);
  assert.equal(await env.poll(), 'ok');
  assert.equal(row(env.read()).currentPlan, '2026-12-22');
  assert.equal(env.state().origins, 2);
});

test('only a bound operation can read and commit. Native editions survive restart and do not inherit a different cursor', async t => {
  const env = await exercise(t, 'orchid');
  const initial = env.read(), events = [];
  env.runtime.openView('A').observe({ kind: 'workspace' }, { onEvent: event => events.push(event.type) });
  assert.equal(await env.runtime.receiveR101(() => assert.fail('no injection')), 'unavailable');
  assert.deepEqual(await Promise.all([env.poll(), env.poll()]), ['ok', 'ok']);
  assert.deepEqual(env.requests, [[6, null], [6, 'part-b-7'], [6, 'part-c-7']]);
  const first = env.read();
  assert.equal(row(first).currentPlan, '2026-12-20');
  assert.equal(first.unread.length, 1);
  assert.equal(row(first).changes[0].basis.id, 'ORCHID-7');
  const previous = env.state();
  assert.equal(previous.origins, 1);
  env.source = compact(trialReleasePages('orchid', 7));
  assert.equal(await env.poll(), 'replayed');
  const mismatch = trialReleasePages('orchid', 7);
  mismatch.forEach(page => { page.snapshot = 'replacement'; });
  env.source = mismatch;
  assert.equal(await env.poll(), 'conflict');
  const renamed = trialReleasePages('orchid', 7);
  change(renamed, 1, { id: 'other' });
  change(renamed, 2, { edit: 'other' });
  env.source = renamed;
  assert.equal(await env.poll(), 'conflict');
  assert.deepEqual(env.state(), previous);
  assert.deepEqual(events, ['snapshot', 'invalidate', 'snapshot']);
  env.restart();
  env.source = trialReleasePages('orchid', 7);
  assert.equal(await env.poll(), 'replayed');
  env.source = trialReleasePages('orchid', 8);
  assert.equal(await env.poll(), 'ok');
  assert.equal(await env.poll(), 'replayed');
  assert.equal(env.requests.at(-1)[0], 8);
  env.source = trialReleasePages('orchid', 7);
  assert.equal(await env.poll(), 'stale');
  const last = env.read();
  assert.deepEqual([last.version, row(last).originalPlan, row(last).currentPlan], [3, '2026-12-18', '2026-12-22']);
  assert.deepEqual(row(last).nextNode, row(initial).nextNode);
  assert.deepEqual(last.requirements.slice(1), initial.requirements.slice(1));
  assert.deepEqual(row(env.read(2)), row(first));
  assert.deepEqual(env.runtime.query('A', { kind: 'requirement', requirementId: 'R-101' }).requirement, row(last));
  assert.equal(env.runtime.query('B', { kind: 'workspace' }).status, 'unavailable');
  env.restart();
  const refs = env.sql(db => db.prepare(`SELECT * FROM nextgen_schedule_origin
    WHERE audit_id=? AND source_revision=?`).get(row(first).changes[0].basis.id, 7));
  assert.equal(refs.workspace_version, first.version);
  assert.equal(refs.binding, JSON.parse(previous.checkpoint).stream);
  assert.equal(refs.generation, 1);
  assert.deepEqual(JSON.parse(refs.refs_json), {
    format: 1, rule: 'orchid.release.v1', field: 'plannedDate', process: 'direct', state: 30, action: 'published',
    snapshot: 'snapshot-7', editId: 'CHANGE-7'
  });
  assert.equal(env.state().origins, 2);
  assert.doesNotMatch(JSON.stringify(env.read()), /orchid\.release\.v1|snapshot-7|CHANGE-7|orchid-reader/);
  assert.equal((await env.runtime.ingest(buildR101SourceBaseline())).status, 'conflict');
  env.runtime.close();
  for (const r101Source of [undefined, null, binding('cedar', 12345), binding('unknown', 12345), binding('orchid', 65536),
    { ...binding('orchid', 12345), url: 'https://example.invalid' }, { ...binding('orchid', 12345), operation: 'other' },
    { ...binding('orchid', 12345), rule: 'local' }])
    assert.throws(() => createNextGenWorkspaceRuntime({ ...env.options, r101Source }), /stream|release/);
  assert.throws(() => createNextGenWorkspaceRuntime({ ...env.options, r101Stream: 'orchid' }), /stream/);
});

test('native identity covers all normalized records and each committed edit, snapshot and audit before gap detection', async t => {
  const env = await exercise(t);
  assert.equal(await env.poll(), 'ok');
  const reverse = row => Object.fromEntries(Object.entries(row).reverse());
  const equivalent = compact(pages());
  equivalent[0].records[2].time = '2026-12-15T10:30:00+08:00';
  equivalent[0].captured = '2026-12-15T10:30:05+08:00';
  equivalent[0].records = equivalent[0].records.map(reverse);
  env.source = equivalent.map(reverse);
  assert.equal(await env.poll(), 'replayed');

  function edition(sequence) {
    const raw = pages(8);
    if (sequence === 8) return raw;
    raw.forEach(page => Object.assign(page, { sequence, snapshot: 'snapshot-' + sequence }));
    const edit = 'CHANGE-' + sequence;
    const values = { before: '2026-12-22', after: '2026-12-24' };
    change(raw, 0, { shipOn: values.after });
    change(raw, 1, { ...values, id: edit });
    change(raw, 2, { ...values, id: 'CEDAR-' + sequence, edit, sequence });
    return raw;
  }
  function editId(raw, id) { change(raw, 1, { id }); change(raw, 2, { edit: id }); }
  for (const next of [8, 9]) {
    env.restart();
    const before = env.state(), baseline = env.read(), events = [];
    env.runtime.openView('A').observe({ kind: 'workspace' }, { onEvent: event => events.push(event.type) });
    const changed = pages();
    change(changed, 0, { plannedDate: '2026-12-21' }); // testing date is still part of the source edition
    env.source = changed;
    assert.equal(await env.poll(), 'conflict');
    for (const sequence of [next, 11]) for (const reuse of [
      raw => editId(raw, 'CHANGE-7'),
      raw => change(raw, 2, { id: 'CEDAR-7' }),
      raw => raw.forEach(page => { page.snapshot = 'snapshot-7'; })
    ]) {
      const raw = edition(sequence);
      reuse(raw);
      env.source = raw;
      assert.equal(await env.poll(), 'conflict', String(reuse));
    }
    env.source = pages();
    assert.equal(await env.poll(), next === 8 ? 'replayed' : 'stale');
    assert.deepEqual(env.state(), before);
    assert.deepEqual(env.read(), baseline);
    assert.deepEqual(events, ['snapshot']);
    assert.equal(env.runtime.openView('A').hasR101Gap(), false);
    const valid = edition(next);
    if (next === 9) {
      // The same text can legitimately identify different kinds of record.
      editId(valid, 'CEDAR-7');
      change(valid, 2, { id: 'CHANGE-7' });
    }
    env.source = valid;
    assert.equal(await env.poll(), 'ok');
  }
  assert.equal(env.state().origins, 3);
  assert.equal(row(env.read()).currentPlan, '2026-12-24');
});

test('invalid and incomplete native observations have no business, receipt, unread, checkpoint or stream effects', async t => {
  const env = await exercise(t);
  const before = env.state(), events = [];
  env.runtime.openView('A').observe({ kind: 'workspace' }, { onEvent: event => events.push(event.type) });
  for (const [, mutate] of negatives) {
    const raw = pages();
    mutate(raw);
    env.source = raw;
    assert.ok(['invalid', 'incomplete'].includes(await env.poll()), String(mutate));
  }
  const wrongPrior = pages();
  change(wrongPrior, 1, { before: '2026-12-17' });
  change(wrongPrior, 2, { before: '2026-12-17' });
  env.source = wrongPrior;
  assert.equal(await env.poll(), 'conflict');
  env.source = pages().slice(0, 2);
  assert.equal(await env.poll(), 'incomplete');
  for (const [reply, expected] of [
    [(_, res) => res.writeHead(302, { Location: '/different' }).end(), 'unavailable'],
    [(_, res) => res.writeHead(429).end(), 'rate-limited'],
    [(_, res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end('{}'), 'invalid'],
    [(_, res) => res.end('{'), 'invalid'],
    [(index, res) => res.end(' '.repeat(32000) + JSON.stringify(pages()[index])), 'invalid']
  ]) {
    env.source = reply;
    assert.equal(await env.poll(), expected);
  }
  assert.deepEqual(env.state(), before);
  assert.deepEqual(events, ['snapshot']);
  env.source = pages();
  assert.equal(await env.poll(), 'ok');
  const duplicate = pages(8);
  change(duplicate, 2, { id: 'CEDAR-7' });
  env.source = duplicate;
  assert.equal(await env.poll(), 'conflict');
  assert.equal(env.read().version, 2);
});

test('a durable gap survives 204, restart, an intervening revision and failure inside the final SQL transaction', async t => {
  const env = await exercise(t);
  const pending = () => env.runtime.openView('A').hasR101Gap();
  env.source = pages(8);
  assert.equal(await env.poll(), 'gap');
  assert.equal(pending(), true);
  const gap = env.state();
  assert.equal(JSON.parse(gap.checkpoint).revision, 6);
  assert.equal(JSON.parse(gap.checkpoint).pendingThrough, 8);
  assert.deepEqual([gap.versions, gap.receipts, gap.unread, gap.changes], [1, 1, 0, 0]);
  env.restart();
  env.source = [];
  assert.equal(await env.poll(), 'replayed');
  assert.deepEqual(env.state(), gap);
  env.source = pages();
  assert.equal(await env.poll(), 'ok');
  assert.equal(pending(), true);
  const first = env.state();
  env.sql(db => db.exec("CREATE TRIGGER block_cursor BEFORE UPDATE ON nextgen_meta WHEN OLD.key='r101Source' BEGIN SELECT RAISE(ABORT,'fixture'); END"));
  env.source = pages(8);
  assert.equal(await env.poll(), 'unavailable');
  assert.deepEqual(env.state(), first);
  env.sql(db => db.exec('DROP TRIGGER block_cursor'));
  env.restart();
  assert.equal(pending(), true);
  assert.equal(await env.poll(), 'ok');
  assert.equal(pending(), false);
  assert.equal(row(env.read()).currentPlan, '2026-12-22');
});

test('online and captured input reject duplicate keys, rounded numeric tokens and malformed Unicode before mapping', async t => {
  const env = await exercise(t);
  const wire = JSON.stringify(compact(pages())[0]);
  const initial = env.state();
  for (const text of [
    wire.replace('"tenant":', '"tenant":"orchid","tenant":'),
    wire.replace('"state":70', '"state":70.0000000000000001'),
    wire.replace('"sequence":7', '"sequence":9007199254740993'),
    wire.replace('联调窗口', '\\ud800'),
    '\uFEFF' + wire
  ]) {
    env.source = (_, res) => res.end(text);
    assert.equal(await env.poll(), 'invalid');
    const result = spawnSync(process.execPath, ['scripts/replay-r101.mjs', 'cedar', '--stdin'],
      { windowsHide: true, encoding: 'utf8', input: '[' + text + ']' });
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
  }
  assert.deepEqual(env.state(), initial);
});

for (const status of [401, 403]) test('authorization loss on a continuation requires explicit recovery (' + status + ')', async t => {
  const env = await exercise(t);
  assert.equal(await env.poll(), 'ok');
  const original = env.read(), before = env.state();
  const events = [], view = env.runtime.openView('A');
  view.observe({ kind: 'workspace' }, { onEvent: e => events.push(e.reason ?? e.type) });
  env.source = (index, res) => index
    ? res.writeHead(status, { 'Retry-After': '45' }).end()
    : res.end(JSON.stringify(pages(8)[0]));
  assert.equal(await env.poll(), 'revoked');
  assert.deepEqual(events, ['snapshot', 'revoked']);
  assert.equal(view.query({ kind: 'workspace', version: 1 }).status, 'unavailable');
  assert.equal(view.markSeen(original.unread[0].receipt), false);
  env.source = pages(8);
  for (let i = 0; i < 2; i++) {
    assert.equal(env.read(), undefined);
    assert.equal(env.read(2), undefined);
    assert.equal(env.runtime.openView('A'), undefined);
    assert.equal(await env.poll(), 'revoked');
    assert.equal(env.requests.length, 5);
    assert.equal(env.state().checkpoint, before.checkpoint);
    assert.equal(env.state().origins, 1);
    env.restart();
  }
  assert.equal(env.runtime.grant('A').status, 'ok');
  assert.equal(env.read().version, 2);
  assert.deepEqual(env.read().unread, []);
  assert.equal(await env.poll(), 'ok');
  assert.equal(row(env.read()).currentPlan, '2026-12-22');
  assert.equal(view.query({ kind: 'workspace' }).status, 'unavailable');
  assert.deepEqual(events, ['snapshot', 'revoked']);
});

test('one retry deadline for manual and background reads, independent of authorized current and historical queries',
  { timeout: 10000 }, async t => {
  const env = await exercise(t);
  let now = Math.floor(Date.now() / 1000) * 1000;
  t.mock.method(Date, 'now', () => now);
  assert.equal(await env.poll(), 'ok');
  const before = env.state(), previous = env.read();
  for (const [status, expected, after] of [
    [429, 'rate-limited', '45'],
    [503, 'unavailable', new Date(now + 90000).toUTCString()]
  ]) {
    env.source = (index, res) => index
      ? res.writeHead(status, { 'Retry-After': after }).end() : res.end(JSON.stringify(pages(8)[0]));
    assert.equal(await env.poll(), expected);
    const count = env.requests.length;
    env.source = pages(8);
    assert.equal(await env.poll(), expected);
    env.restart();
    assert.equal(await env.poll(), expected);
    assert.deepEqual(env.read(), previous);
    assert.equal(env.read(1).version, 1);
    const feed = scheduleFeed({ audit: env.options.r101Source }, false);
    const notified = Promise.withResolvers();
    feed.subscribe(state => { if (state !== 'connecting') notified.resolve(state); });
    try {
      feed.start(env.runtime);
      assert.equal(await notified.promise, 'unavailable');
    } finally { feed.stop(); }
    now += 44999;
    assert.equal(await env.poll(), expected);
    assert.equal(env.requests.length, count);
    assert.deepEqual(env.state(), before);
    now++;
  }
  env.source = (_, res) => res.writeHead(503).end();
  assert.equal(await env.poll(), 'unavailable');
  assert.deepEqual(env.read(), previous);
  env.source = pages(8);
  assert.equal(await env.poll(), 'ok');
  assert.equal(env.read().version, 3);
});

test('failed authorization persistence closes observers and active reads until a verified new grant', { timeout: 9000 }, async t => {
  const env = await exercise(t);
  assert.equal(await env.poll(), 'ok');
  const initial = env.read(), events = [], view = env.runtime.openView('A');
  const started = Promise.withResolvers(), disconnected = Promise.withResolvers();
  env.source = (index, res) => {
    if (!index) return res.end(JSON.stringify(pages(8)[0]));
    res.once('close', disconnected.resolve);
    started.resolve();
  };
  view.observe({ kind: 'workspace' }, { onEvent: e => {
    events.push(e.reason ?? e.type);
    if (e.type === 'closed') events.push(view.query({ kind: 'workspace' }).status);
  } });
  const pending = env.poll();
  await started.promise;
  env.sql(db => {
    db.exec('BEGIN IMMEDIATE');
    assert.equal(env.runtime.revoke('A').status, 'unavailable');
    assert.deepEqual(events, ['snapshot', 'revoked', 'unavailable']);
    assert.equal(env.read(1), undefined);
    assert.equal(env.runtime.openView('A'), undefined);
    assert.equal(view.markSeen(initial.unread[0].receipt), false);
    assert.equal(env.runtime.grant('A').status, 'unavailable');
    assert.equal(env.read(), undefined);
    db.exec('ROLLBACK');
  });
  assert.equal(await pending, 'revoked');
  await disconnected.promise;
  env.source = pages(8);
  for (let i = 0; i < 2; i++) {
    env.restart();
    assert.equal(env.read(), undefined);
    assert.equal(env.read(2), undefined);
    assert.equal(await env.poll(), 'revoked');
    assert.equal(env.requests.length, 5);
  }
  assert.equal(env.runtime.grant('B').status, 'invalid');
  assert.equal(env.read(), undefined);
  const granted = env.runtime.grant('A');
  assert.equal(granted.status, 'ok');
  assert.ok(granted.authGeneration > view.generation);
  assert.deepEqual(env.read().unread, []);
  assert.deepEqual(row(env.read(2)), row(initial));
  assert.equal(await env.poll(), 'ok');
  env.restart();
  assert.equal(env.read().version, 3);
  assert.equal(env.read().unread.length, 1);
  assert.deepEqual(events, ['snapshot', 'revoked', 'unavailable']);
});

function calendarFeed(reader) {
  return subscribeICalendar({
    unit: { packageId: 'fixture', packageVersion: '1', instanceId: 'cal', sourceInstanceId: 'cedar',
      stream: 'calendar', capability: 'calendar.read', scope: 'project', cursorContractVersion: '1' },
    accountBinding: 'cedar-reader', subject: 'A', label: '项目日历', businessTimeZone: 'Asia/Singapore',
    from: '2026-12-01', through: '2026-12-31', url: 'webcal://calendar.example.invalid/events.ics',
    ...reader
  });
}

test('one caller leaving a shared audit read cannot stop background delivery or a calendar recovery',
  { timeout: 12000 }, async t => {
  let watches = 0, reads = 0;
  const entries = [];
  const feed = await calendarFeed({
    watch() {
      if (++watches === 1) throw Error('temporary watch failure');
      return () => {};
    },
    async read(_, { checkpoint }) {
      entries.push(checkpoint);
      if (++reads === 1) throw Error('disconnected');
      return 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Synthetic//EN\r\nEND:VCALENDAR\r\n';
    }
  });
  const env = await exercise(t, 'cedar', feed.subscription);
  const background = scheduleFeed({ audit: env.options.r101Source }, false);
  t.after(() => background.stop());
  const health = [], ready = Promise.withResolvers(), calendar = Promise.withResolvers();
  background.subscribe(state => { health.push(state); if (state === 'current') ready.resolve(); });
  env.runtime.openView('A').observe({ kind: 'workspace' }, { onEvent(event) {
    if (event.type === 'calendar' && event.calendar.state === 'current') calendar.resolve();
  } });
  await Promise.all(Array.from({ length: 10 }, () => feed.refresh()));
  const started = Promise.withResolvers();
  env.source = (_, response) => started.resolve(response);
  const first = new AbortController(), last = new AbortController();
  const pending = env.poll(first.signal);
  const response = await started.promise;
  background.start(env.runtime);
  const shared = env.poll(), following = env.poll(last.signal);
  first.abort();
  last.abort();
  assert.deepEqual(await Promise.all([pending, following]), ['unavailable', 'unavailable']);
  assert.ok(env.runtime.openView('A'));
  env.source = pages();
  response.end(JSON.stringify(pages()[0]));
  assert.equal(await shared, 'ok');
  await ready.promise;
  assert.deepEqual(env.requests, [[6, null], [6, 'part-b-7'], [6, 'part-c-7']]);
  env.source = pages(8);
  await calendar.promise;
  assert.deepEqual(health, ['connecting', 'current']);
  assert.equal(watches, 2);
  assert.deepEqual(entries, [0, 0]);
  assert.equal(env.read().workCalendar.revision, 1);
  assert.deepEqual(row(env.read()).changes.map(c => c.basis.id), ['CEDAR-7', 'CEDAR-8']);
  assert.equal(JSON.parse(env.state().checkpoint).revision, 8);
  assert.equal(env.state().origins, 2);
  assert.equal(env.state().unread, 2);
  assert.equal(env.runtime.query('B', { kind: 'workspace' }).status, 'unavailable');
  background.stop();
  env.restart();
  await env.runtime.calendarReady();
  assert.deepEqual(entries, [0, 0, 1]);
  assert.equal(row(env.read()).currentPlan, '2026-12-22');
  assert.equal(env.read().workCalendar.revision, 1);
});

test('the last caller leaving aborts transport and a new caller never joins an abandoned read',
  { timeout: 8000 }, async t => {
  const env = await exercise(t), initial = env.state();
  const started = Promise.withResolvers(), disconnected = Promise.withResolvers();
  env.source = (_, response) => {
    response.once('close', disconnected.resolve);
    started.resolve();
  };
  const first = new AbortController(), last = new AbortController();
  const pending = env.poll(first.signal), following = env.poll(last.signal);
  await started.promise;
  first.abort();
  assert.equal(await pending, 'unavailable');
  assert.equal(env.requests.length, 1);
  last.abort();
  env.source = pages();
  const next = env.poll();
  assert.equal(await following, 'unavailable');
  assert.deepEqual(env.state(), initial);
  await disconnected.promise;
  assert.equal(await next, 'ok');
  assert.equal(env.requests.length, 4);
  assert.equal(env.state().changes, 1);
});

test('revocation cancels both source readers, old grants cannot commit and a regrant reads its own calendar', { timeout: 8000 }, async t => {
  const calendarStarted = Promise.withResolvers();
  let reads = 0;
  const feed = await calendarFeed({
    async read(_, { signal, checkpoint }) {
      assert.equal(checkpoint, 0);
      if (++reads === 1) {
        calendarStarted.resolve(signal);
        return new Promise(() => {}); // deliberately ignores abort
      }
      return 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Synthetic//EN\r\nEND:VCALENDAR\r\n';
    }
  });
  const env = await exercise(t, 'cedar', feed.subscription);
  const calendarSignal = await calendarStarted.promise;
  const waiting = Promise.withResolvers(), cancelled = Promise.withResolvers();
  env.source = (index, response) => {
    if (!index) return response.end(JSON.stringify(pages()[0]));
    response.once('close', cancelled.resolve);
    waiting.resolve();
  };
  const owner = env.runtime.openView('A');
  const pending = env.poll();
  await waiting.promise;
  env.runtime.revoke('A');
  assert.equal(calendarSignal.aborted, true);
  assert.equal(await env.poll(), 'revoked');
  assert.equal(env.requests.length, 2);
  assert.equal(env.read(), undefined);
  env.source = pages();
  env.runtime.grant('A');
  const fresh = env.poll();
  assert.equal(await pending, 'revoked');
  await cancelled.promise;
  assert.equal(await fresh, 'ok');
  await env.runtime.calendarReady();
  assert.equal(owner.query({ kind: 'workspace' }).status, 'unavailable');
  assert.equal(env.read().workCalendar.state, 'current');
  assert.equal(env.read().version, 2);
  assert.equal(reads, 2);
  assert.equal(env.requests.length, 5);
});

test('cancel, revoke or close at the final workspace hash fences the write. An immediate retry cannot join a cancelled poll', async t => {
  const env = await exercise(t);
  env.source = compact(pages());
  const initial = env.state();
  const subtle = globalThis.crypto.subtle, hash = subtle.digest.bind(subtle);
  let interrupt;
  t.mock.method(subtle, 'digest', async (algorithm, bytes) => {
    const result = await hash(algorithm, bytes);
    if (interrupt && bytes.length > 10000) {
      const action = interrupt;
      interrupt = undefined;
      action();
    }
    return result;
  });
  for (const action of ['abort', 'revoke', 'close']) {
    const controller = new AbortController();
    const events = [];
    const handle = env.runtime.openView('A').observe({ kind: 'workspace' }, { onEvent: e => events.push(e.type) });
    interrupt = () => {
      if (action === 'abort') controller.abort();
      else if (action === 'close') env.runtime.close();
      else { env.runtime.revoke('A'); env.runtime.grant('A'); }
    };
    assert.notEqual(await env.poll(controller.signal), 'ok');
    assert.equal(interrupt, undefined);
    assert.deepEqual(env.state(), initial);
    assert.deepEqual(events, action === 'abort' ? ['snapshot'] : ['snapshot', 'closed']);
    handle.cancel();
    if (action === 'close') env.restart();
  }
  const controller = new AbortController();
  let fresh;
  interrupt = () => { controller.abort(); fresh = env.poll(); };
  assert.notEqual(await env.poll(controller.signal), 'ok');
  assert.equal(await fresh, 'ok');
  assert.equal(env.state().changes, 1);
  assert.equal(env.read().version, 2);
});
