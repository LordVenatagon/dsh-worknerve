import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createNextGenWorkspaceRuntime as create } from '@worknerve/dsh-plugin/backend';
import { createBuiltinCalendarSource } from '../../packages/dsh-plugin/src/backend/nextgen-calendar.ts';
import { cedarBaseline } from '../../packages/dsh-plugin/src/backend/nextgen-synthetic.ts';
import { trialReleasePages, trialReviewPages } from '../../scripts/trial-release-log.mjs';
import { reviewRelease } from '../../packages/worknerve/src/composition/release-engineering.ts';
import { digestText, packageText } from '../../packages/worknerve/src/composition/release-package.ts';
import { cedarNotice } from '../../packages/worknerve/src/domains/evolution/schedule-review.ts';
import { cedarEvidence } from '../../packages/worknerve/src/domains/integration/cedar.ts';

const read = n => readFileSync(new URL('../../scripts/trial-assets/cedar-' + n + '.json', import.meta.url), 'utf8');
const workspace = { kind: 'workspace' };
const requirement = { kind: 'requirement', requirementId: 'R-101' };
const task = { kind: 'task', requirementId: 'R-101', id: 'T-101-1-1' };
const attachment = 'DOC-101-DESIGN';

// Maintainer gate only. Freeze the public capture independently of the live
// publisher so a changed field can be reported by an existing installation.
test('fixed Cedar materials match the offline engineering pin without promoting the candidate', async () => {
  const samples = JSON.parse(readFileSync(new URL('./fixtures/cedar-baseline.json', import.meta.url), 'utf8'));
  const target = { tenant: 'cedar', project: 'gated' };
  const build = await reviewRelease({ mode: 'build', ...target }, JSON.stringify(samples));
  assert.equal(build.status, 'candidate');
  assert.equal(build.mode, 'reuse');
  assert.equal(build.pin, cedarEvidence);
  assert.equal(build.humanReview, 'pending');
  const replay = await reviewRelease({ mode: 'replay', ...target, pin: cedarEvidence },
    JSON.stringify({ artifact: build.artifact, samples }));
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.coverage, 'consecutive');
  assert.equal(replay.pin, cedarEvidence);
  for (const version of [1, 2]) {
    const profile = JSON.parse(read(version));
    assert.equal(profile.evidence, cedarEvidence);
    assert.equal(profile.field, build.artifact.rule.field);
    assert.equal(profile.rule, build.artifact.rule.id);
    assert.equal(profile.operation, build.artifact.profile.operation);
    assert.equal(profile.cursor, build.artifact.profile.cursorContract);
  }
});

async function exercise(t, member = 'zhou', scheduleReview = false) {
  const dir = mkdtempSync(join(tmpdir(), 'wn-cedar-'));
  const databasePath = join(dir, 'personal.sqlite'), requests = [];
  let runtime, defer, wrong = false, live = true, mutation = false;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const after = Number(url.searchParams.get('since'));
    requests.push(after);
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    if (after >= 8) return res.writeHead(204).end();
    const page = (scheduleReview ? trialReviewPages(after + 1) : trialReleasePages('cedar', after + 1)).find(p => p.cursor === url.searchParams.get('cursor'));
    if (mutation && after === 7) for (const record of page.records) {
      if (record.kind === 'audit') record.reason += '。';
    }
    const send = () => res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({ ...page, account: wrong ? 'other-reader' : 'cedar-' + member }));
    if (defer) { const resolve = defer; defer = undefined; resolve(send); } else send();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    runtime?.close();
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const namespace = (member === 'zhou' ? 'a' : 'b').repeat(64);
  const calendar = member === 'zhou' && await createBuiltinCalendarSource('schedule', namespace);
  const session = { namespace, workspaceId: 'one', sessionId: 'turn', createdAt: 1 };
  const options = {
    databasePath, cedarTrial: { member, namespace, scheduleReview, available: () => live, read },
    r101Source: { operation: 'release.audit.read', tenant: 'cedar', port: server.address().port },
    calendar: calendar ? calendar.subscription : undefined
  };
  const restart = async () => {
    runtime?.close();
    runtime = create(options);
    await runtime.adapter.resume();
  };
  await restart();
  const run = command => runtime.adapter.run(command);
  async function ok(command) {
    const result = await run(command);
    assert.equal(result.status, 'ok', command + ': ' + result.status);
    return result.state;
  }
  async function apply(command) {
    const plan = await run(command);
    assert.equal(plan.status, 'confirm');
    const state = await ok('confirm ' + plan.ticket);
    assert.equal((await run('confirm ' + plan.ticket)).status, 'stale');
    return state;
  }
  async function enable() {
    await apply('install');
    await ok('authorize');
    await ok('enable');
    assert.equal((await runtime.ingest(cedarBaseline(member))).status, 'ok');
  }
  const sql = fn => {
    const db = new DatabaseSync(databasePath);
    try { return fn(db); } finally { db.close(); }
  };
  return { options, session, calendar, sql, requests, apply, run, ok, enable, restart,
    get runtime() { return runtime; }, query: selector => runtime.query('trial-' + member, selector ?? workspace),
    delay: () => new Promise(resolve => { defer = resolve; }), poll: () => runtime.pollR101(),
    set wrong(value) { wrong = value; }, set mutation(value) { mutation = value; }, set live(value) { live = value; } };
}

// The expected sequence comes from #150's published business description.
// Neither the Builder nor the upstream publisher imports this check.
test('Cedar correction candidate covers the release edit only, never accepts the environment edit as delivery', async () => {
  const expected = Object.freeze({
    release: '2026-12-18', environment: '2026-12-20', next: '2026-12-22', evidence: 'CEDAR-8'
  });
  const source = { tenant: 'cedar', project: 'gated' };
  const seven = trialReviewPages(7), eight = trialReviewPages(8);
  const build = await reviewRelease({ mode: 'build', ...source }, JSON.stringify([eight]));
  assert.equal(build.status, 'candidate');
  assert.equal(build.humanReview, 'pending');
  assert.equal(build.independentValidation, 'not-run');
  assert.deepEqual(build.changes, [{ key: 'field', before: 'shipOn', after: 'plannedDate' }]);
  assert.equal(build.pin, cedarNotice.candidate);
  const [change] = build.artifact.evidence;
  assert.deepEqual([change.prior, change.date, change.auditId], [expected.release, expected.next, expected.evidence]);
  const { process, state, action, field } = build.artifact.rule;
  const bytes = packageText({ ...source, ticket: 'R-101' }, build.pin, { process, state, action, field });
  assert.equal(await digestText(bytes), cedarNotice.artifact);
  const replay = await reviewRelease({ mode: 'replay', ...source, pin: build.pin },
    JSON.stringify({ artifact: build.artifact, samples: [seven] }));
  assert.equal(replay.status, 'blocked');
  assert.equal(replay.reason, 'field');
  assert.equal(replay.comparison.baseline.date, expected.environment);
  const [card, , audit] = seven.flatMap(page => page.records);
  assert.equal(card.plannedDate, expected.release);
  assert.equal(audit.reason, '验收环境调整，正式发布时间不变');
  assert.equal(replay.comparison.proposed.status, 'invalid');
});

test('Cedar reports and diagnostics converge, isolate a verified error and correct only its interpretation', async t => {
  const e = await exercise(t, 'zhou', true);
  assert.equal((await e.run('report')).status, 'blocked');
  await e.enable();
  const baseline = e.query().snapshot;
  assert.equal(await e.poll(), 'ok');
  const old = e.query().snapshot;
  assert.equal(old.requirements[0].currentPlan, '2026-12-20');
  assert.equal(old.unread.length, 1);
  const view = e.runtime.openView(e.runtime.subject);
  const events = [];
  view.observe(workspace, { onEvent: event => events.push(event) });
  const session = e.runtime.openSession(e.session);
  assert.equal(session.mutate({ action: 'focus', target: task, revision: 0, version: 2, requestId: 'first' }).revision, 1);
  const turn = n => e.runtime.openSession(e.session).begin(n * 2, n, 1, '2026-12-20T03:30:00Z');
  const started = turn(1);
  assert.equal(started.context().currentPlan, '2026-12-20');
  const offered = started.prepareContext();
  assert.equal(offered.facts.context.parent.requirement.currentPlan, '2026-12-20');
  const token = old.scheduleReview.reportReceipt;
  assert.equal(view.reportSchedule(1, baseline.digest, token), false);
  assert.equal(view.reportSchedule(2, old.digest, token), true);
  assert.equal(view.reportSchedule(2, old.digest, token), true);
  assert.equal(started.context(), undefined);
  assert.equal(started.businessContext(), undefined);
  assert.equal(offered.commit(), false);
  assert.equal(session.page().links[0].activities[0].readVersion, undefined);
  const reportTurn = turn(2);
  const reported = reportTurn.context();
  assert.equal(reportTurn.businessContext().status, 'unavailable');
  assert.equal(reportTurn.prepareContext(), undefined);
  assert.equal(reported.scheduleReview.phase, 'pending');
  assert.equal(reported.currentPlan, undefined);
  assert.equal(reported.change, undefined);
  assert.equal((await e.run('verify')).status, 'blocked');
  assert.equal(await e.poll(), 'invalid');
  assert.equal(await e.poll(), 'invalid');
  const row = await e.ok('status');
  assert.deepEqual(row.review, { phase: 'pending', revision: 3, reported: true, diagnostic: true });
  assert.deepEqual(events.map(x => x.snapshot.scheduleReview.revision), [1, 2, 3]);
  assert.equal(row.cursor, 7);
  assert.equal(e.query().snapshot.digest, old.digest);
  assert.equal((await e.run('approve')).status, 'blocked');
  assert.equal((await e.run('correct')).status, 'blocked');
  const waiting = turn(3);
  assert.equal(waiting.prepareContext(), undefined);
  const verify = await e.run('verify');
  assert.equal(verify.status, 'confirm');
  assert.equal(verify.target.unchanged, '2026-12-18');
  assert.equal(verify.target.next, '2026-12-22');
  assert.equal(e.query().snapshot.scheduleReview.phase, 'pending');
  const isolated = await e.ok('confirm ' + verify.ticket);
  assert.equal(isolated.review.phase, 'quarantined');
  assert.equal(waiting.context(), undefined);
  const quarantined = turn(4);
  assert.equal(quarantined.context().currentPlan, undefined);
  assert.equal(quarantined.businessContext().status, 'unavailable');
  assert.equal(quarantined.prepareContext(), undefined);
  assert.deepEqual(events.at(-1), { type: 'closed', reason: 'schedule-quarantined' });
  for (const selector of [workspace, { ...workspace, version: 2 }, requirement, { kind: 'task', taskId: task.id },
    { kind: 'neighborhood', objectId: attachment }]) {
    assert.equal(e.query(selector).reason, 'schedule-quarantined');
  }
  assert.equal((await e.run('correct')).status, 'blocked');
  await e.restart();
  assert.equal(e.query().reason, 'schedule-quarantined');
  assert.equal(turn(5).prepareContext(), undefined);
  assert.equal((await e.apply('approve')).review.phase, 'approved');
  assert.equal(turn(6).prepareContext(), undefined);
  assert.equal((await e.ok('reject')).review.phase, 'quarantined');
  assert.equal(turn(7).prepareContext(), undefined);
  await e.apply('approve');
  e.sql(db => db.exec("CREATE TRIGGER abort_change BEFORE INSERT ON schedule_review WHEN NEW.operation='correct' BEGIN SELECT RAISE(ABORT,'fail'); END"));
  assert.equal((await e.run('correct')).status, 'blocked');
  assert.equal(e.query().reason, 'schedule-quarantined');
  assert.equal((await e.ok('status')).cursor, 7);
  e.sql(db => db.exec('DROP TRIGGER abort_change'));
  assert.equal((await e.ok('correct')).review.phase, 'restored');
  const fixed = e.query().snapshot;
  assert.equal(fixed.requirements[0].currentPlan, '2026-12-18');
  assert.deepEqual(fixed.requirements[0].changes, []);
  assert.deepEqual(fixed.unread, []);
  assert.deepEqual(fixed.events, old.events);
  assert.equal(fixed.sourceRevision, old.sourceRevision);
  assert.equal(fixed.observedAt, old.observedAt);
  assert.equal(e.query({ ...workspace, version: 2 }).reason, 'version-unavailable');
  const restored = turn(8);
  assert.equal(restored.context().currentPlan, '2026-12-18');
  assert.equal(restored.businessContext().context.parent.requirement.currentPlan, '2026-12-18');
  assert.equal(await e.poll(), 'replayed');
  await e.restart();
  assert.equal(e.query().snapshot.digest, fixed.digest);
  await e.ok('resume');
  assert.equal(await e.poll(), 'ok');
  const latest = e.query().snapshot;
  assert.equal(latest.scheduleReview.phase, 'verified');
  assert.equal(latest.requirements[0].currentPlan, '2026-12-22');
  assert.deepEqual(latest.requirements[0].changes.map(c => [c.prior, c.next, c.basis.id]),
    [['2026-12-18', '2026-12-22', 'CEDAR-8']]);
  assert.deepEqual(latest.requirements[0].nextNode, baseline.requirements[0].nextNode);
  assert.equal(latest.unread.length, 1);
  const verified = turn(9);
  assert.equal(verified.context().currentPlan, '2026-12-22');
  const received = verified.prepareContext();
  assert.equal(received.facts.context.parent.requirement.currentPlan, '2026-12-22');
  assert.equal(received.commit(), true);
  assert.equal(await e.poll(), 'replayed');
  assert.equal((await e.ok('status')).cursor, 8);
  assert.equal(e.query().snapshot.digest, latest.digest);
  assert.equal(e.sql(db => db.prepare('SELECT COUNT(*) n FROM nextgen_schedule_origin').get().n), 2);
  assert.deepEqual(e.sql(db => db.prepare('SELECT operation FROM schedule_review ORDER BY revision').all()).map(r => r.operation),
    ['observe', 'report', 'diagnostic', 'verify', 'approve', 'reject', 'approve', 'correct', 'resume', 'validate']);
});

for (const failure of ['record', 'barrier']) test('Cedar failed isolation stays closed across shutdown and reinstall: ' + failure, async t => {
  const e = await exercise(t, 'lin', true);
  await e.enable();
  assert.equal(await e.poll(), 'ok');
  assert.equal(await e.poll(), 'invalid');
  const preview = await e.run('verify');
  assert.equal(preview.status, 'confirm');
  const insert = failure === 'record' ? "schedule_review WHEN NEW.operation='verify'" :
    "nextgen_meta WHEN NEW.key='scheduleReviewFence'";
  e.sql(db => db.exec("CREATE TRIGGER disk_error BEFORE INSERT ON " + insert + " BEGIN SELECT RAISE(ABORT,'fail'); END"));
  assert.equal((await e.run('confirm ' + preview.ticket)).status, 'unavailable');
  assert.equal(e.query().reason, 'schedule-quarantined');
  assert.equal((await e.ok('status')).reviewRecovery, true);
  e.sql(db => db.exec('DROP TRIGGER disk_error'));
  await e.restart();
  assert.equal((await e.ok('status')).authorized, false);
  await e.apply('uninstall');
  await e.apply('install');
  await e.ok('authorize');
  await e.ok('enable');
  assert.equal(e.query().reason, 'schedule-quarantined');
  assert.equal(e.query({ ...workspace, version: 2 }).reason, 'schedule-quarantined');
  assert.equal((await e.ok('status')).reviewRecovery, true);
  assert.equal((await e.run('approve')).status, 'blocked');
  assert.equal((await e.run('correct')).status, 'blocked');
  assert.equal((await e.apply('verify')).review.phase, 'quarantined');
  await e.apply('approve');
  await e.ok('correct');
  const snapshot = e.query().snapshot;
  assert.equal(snapshot.requirements[0].currentPlan, '2026-12-18');
  assert.ok(!JSON.stringify(snapshot).includes(attachment));
  assert.equal((await e.run('calendar-on')).status, 'blocked');
});

test('Cedar checks fresh evidence and permission for each decision, isolates only the affected installation', async t => {
  const a = await exercise(t, 'zhou', true), b = await exercise(t, 'lin', true);
  for (const e of [a, b]) {
    await e.enable();
    assert.equal(await e.poll(), 'ok');
    assert.equal(await e.poll(), 'invalid');
    const status = await e.ok('status');
    assert.equal(status.review.reported, false);
    assert.equal(status.review.diagnostic, true);
    assert.equal(e.query(requirement).scheduleReview.phase, 'pending');
    assert.equal(e.query({ kind: 'task', taskId: task.id }).scheduleReview.phase, 'pending');
    assert.equal(e.query({ ...workspace, version: 2 }).snapshot.scheduleReview.phase, 'pending');
  }
  const old = a.query().snapshot;
  await a.ok('revoke');
  await a.ok('authorize');
  await a.ok('enable');
  const view = a.runtime.openView(a.runtime.subject);
  assert.equal(view.reportSchedule(old.version, old.digest, old.scheduleReview.reportReceipt), false);
  assert.equal(view.reportSchedule(old.version, old.digest, b.query().snapshot.scheduleReview.reportReceipt), false);
  a.wrong = true;
  assert.equal((await a.run('verify')).status, 'blocked');
  a.wrong = false;
  a.mutation = true;
  assert.equal((await a.run('verify')).status, 'blocked');
  a.mutation = false;
  const plan = await a.run('verify');
  assert.equal((await b.run('confirm ' + plan.ticket)).status, 'stale');
  await a.ok('report');
  assert.equal((await a.run('confirm ' + plan.ticket)).status, 'stale');
  await a.apply('verify');
  const pending = a.delay();
  const approving = a.run('approve');
  const send = await pending;
  const revoked = await a.ok('revoke');
  send();
  assert.notEqual((await approving).status, 'confirm');
  assert.equal(revoked.review, undefined);
  assert.equal((await a.run('report')).status, 'blocked');
  assert.equal((await a.run('approve')).status, 'blocked');
  await a.ok('authorize');
  await a.ok('enable');
  assert.equal(a.query().reason, 'schedule-quarantined');
  await a.apply('approve');
  await a.ok('revoke');
  await a.ok('authorize');
  await a.ok('enable');
  assert.equal((await a.ok('status')).review.phase, 'quarantined');
  assert.equal((await a.run('correct')).status, 'blocked');
  await a.apply('upgrade');
  await a.ok('calendar-on');
  await a.runtime.calendarReady();
  await a.apply('approve');
  a.mutation = true;
  assert.equal((await a.run('correct')).status, 'blocked');
  a.mutation = false;
  await a.ok('correct');
  assert.equal(a.query().snapshot.workCalendar.state, 'current');
  await a.ok('resume');
  a.mutation = true;
  assert.equal(await a.poll(), 'conflict');
  assert.equal(a.query().snapshot.requirements[0].currentPlan, '2026-12-18');
  a.mutation = false;
  await a.apply('rollback');
  assert.equal((await a.ok('status')).review.phase, 'restored');
  await a.ok('resume');
  assert.equal(await a.poll(), 'ok');
  await a.restart();
  assert.equal(a.query().snapshot.scheduleReview.phase, 'verified');
  assert.equal(a.query().snapshot.requirements[0].currentPlan, '2026-12-22');
  assert.equal(a.query({ ...workspace, version: 2 }).reason, 'version-unavailable');
  assert.equal(b.query().snapshot.scheduleReview.phase, 'pending');
  assert.equal(b.query().snapshot.scheduleReview.reported, false);
  assert.equal((await b.ok('status')).cursor, 7);
});

test('two personal installations use the same compiled profile, disjoint grants, documents, history and calendar', async t => {
  const a = await exercise(t), b = await exercise(t, 'lin');
  const catalog = await a.run('inspect');
  assert.deepEqual(catalog.profiles, (await b.run('inspect')).profiles);
  assert.deepEqual(catalog.profiles.map(x => x.optional.length), [0, 1]);
  assert.equal((await a.run('authorize')).status, 'blocked');
  assert.equal((await a.run('enable')).status, 'blocked');
  const installed = await a.apply('install');
  assert.equal(installed.authorized, false);
  assert.equal(installed.running, false);
  assert.equal((await a.run('enable')).status, 'blocked');
  assert.equal(a.runtime.grant('trial-zhou').status, 'invalid');
  assert.equal(a.runtime.grant('A').status, 'invalid');
  assert.equal(a.query().status, 'unavailable');
  assert.equal(await a.poll(), 'revoked');
  await a.ok('authorize');
  assert.equal(await a.poll(), 'revoked');
  assert.equal(a.runtime.openSession(a.session), undefined);
  assert.equal(a.requests.length, 0);
  await a.ok('enable');
  assert.equal((await a.runtime.ingest(cedarBaseline('zhou'))).status, 'ok');
  assert.equal(a.query().snapshot.workCalendar, undefined);
  a.wrong = true;
  assert.equal(await a.poll(), 'invalid');
  a.wrong = false;
  assert.equal(await a.poll(), 'ok');
  await b.enable();
  assert.equal((await b.ok('status')).cursor, 6);
  assert.equal(b.runtime.query('trial-zhou', workspace).status, 'unavailable');
  assert.equal(b.runtime.openSession(a.session), undefined);
  assert.ok(JSON.stringify(a.query()).includes(attachment));
  assert.equal(await b.poll(), 'ok');
  for (const selector of [workspace, { ...workspace, version: 1 }, requirement, { kind: 'task', taskId: task.id },
    { kind: 'neighborhood', objectId: attachment }, { kind: 'task-document', taskId: task.id, documentId: attachment, digest: a.query().snapshot.digest }]) {
    const result = b.query(selector);
    assert.ok(!JSON.stringify(result).includes(attachment));
    if (selector.kind === 'neighborhood' || selector.kind === 'task-document') assert.equal(result.status, 'unavailable');
  }
  const state = await a.apply('upgrade');
  assert.equal(state.calendar, false);
  assert.equal((await b.apply('upgrade')).activeDigest, state.activeDigest);
  assert.equal((await b.run('calendar-on')).status, 'blocked');
  assert.equal(b.query().snapshot.workCalendar, undefined);
  const prior = a.query().snapshot;
  await a.ok('calendar-on');
  await a.runtime.calendarReady();
  await a.calendar.notify();
  const current = a.query().snapshot;
  assert.equal(current.workCalendar.revision, 2);
  assert.equal(current.workCalendar.entries[0].label, '交付协调会');
  assert.deepEqual({ ...prior, workCalendar: current.workCalendar }, current);
  await a.restart();
  await a.runtime.calendarReady();
  assert.equal(a.query().snapshot.workCalendar.revision, 2);
  await a.ok('calendar-off');
  assert.equal(a.query().snapshot.workCalendar?.entries, undefined);
  assert.equal(a.sql(db => db.prepare('SELECT count(*) n FROM nextgen_calendar').get().n), 0);
  await a.ok('disable');
  assert.equal(await a.poll(), 'revoked');
  assert.equal(a.query({ ...workspace, version: 1 }).status, 'unavailable');
  assert.equal(await b.poll(), 'ok');
  assert.equal(b.query(requirement).requirement.currentPlan, '2026-12-22');
  await a.ok('enable');
  assert.equal(a.query(requirement).requirement.currentPlan, '2026-12-20');
  const saved = a.query().snapshot, other = b.query().snapshot;
  const registered = await a.ok('status');
  assert.equal((await a.run('uninstall')).status, 'blocked');
  await a.ok('disable');
  assert.equal((await a.run('uninstall')).status, 'blocked');
  await a.ok('revoke');
  const detached = await a.apply('uninstall');
  assert.equal(detached.version, 0);
  assert.equal(detached.running, false);
  assert.equal(a.sql(db => db.prepare('SELECT COUNT(*) n FROM installation').get().n), 0);
  await a.restart();
  assert.equal(a.query().status, 'unavailable');
  assert.equal((await a.run('enable')).status, 'blocked');
  const installedAgain = await a.apply('install');
  assert.equal(installedAgain.instance, registered.instance);
  assert.equal(installedAgain.authorized, false);
  assert.equal(a.query().status, 'unavailable');
  await a.ok('authorize');
  await a.ok('enable');
  assert.equal(a.query().snapshot.digest, saved.digest);
  assert.equal(await a.poll(), 'ok');
  assert.equal(a.requests.at(-1), 7);
  assert.deepEqual(b.query().snapshot, other);
  assert.throws(() => create(a.options), /locked/);
  a.runtime.close();
  assert.throws(() => create({ ...b.options, databasePath: a.options.databasePath }), /profile/);
  assert.throws(() => create({ databasePath: a.options.databasePath, r101Source: a.options.r101Source }), /profile/);
});

test('a failed switch restores a new generation, rejects late HTTP, SSE, tool and replayed controls and keeps committed facts on rollback', async t => {
  const e = await exercise(t);
  await e.enable();
  assert.equal(await e.poll(), 'ok');
  const session = e.runtime.openSession(e.session);
  const command = { action: 'focus', target: task, revision: 0, version: 2, requestId: 'first' };
  assert.equal(session.mutate(command).revision, 1);
  const turn = session.begin(2, 1, 1, '2026-12-20T03:30:00Z');
  assert.equal(turn.context().currentPlan, '2026-12-20');
  const view = e.runtime.openView(e.runtime.subject);
  const events = [];
  view.observe(workspace, { onEvent: event => events.push(event.type) });
  const waiting = e.delay();
  const oldPoll = e.poll();
  const release = await waiting;
  const before = e.query().snapshot;
  const plan = await e.run('upgrade');
  // Exercise an actual failure of the final atomic SQLite transaction.
  e.sql(db => db.exec("CREATE TRIGGER stop_switch BEFORE UPDATE ON adapter_instance WHEN NEW.version=2 BEGIN SELECT RAISE(ABORT,'preflight'); END"));
  const restored = await e.run('confirm ' + plan.ticket);
  assert.equal(restored.status, 'restored');
  assert.equal(restored.state.version, 1);
  assert.ok(restored.state.generation > view.generation);
  assert.equal((await e.run('confirm ' + plan.ticket)).status, 'stale');
  release();
  assert.equal(await oldPoll, 'revoked');
  assert.deepEqual(events, ['snapshot', 'closed']);
  assert.equal(turn.context(), undefined);
  const renewed = e.runtime.openSession(e.session);
  const [link] = renewed.page().links;
  assert.equal(link.primary, true);
  assert.equal(link.activities[0].state, 'unknown');
  assert.equal(renewed.begin(2, 1, 1, '2026-12-20T03:30:01Z'), undefined);
  assert.equal(renewed.mutate(command), undefined);
  assert.equal(view.query(workspace).status, 'unavailable');
  assert.deepEqual(e.query().snapshot, before);
  assert.equal(e.sql(db => db.prepare('SELECT COUNT(*) n FROM installation').get().n), 1);
  e.sql(db => db.exec('DROP TRIGGER stop_switch'));
  const upgraded = await e.apply('upgrade');
  assert.equal(upgraded.epoch, restored.state.epoch);
  assert.equal(await e.poll(), 'ok');
  const newer = e.query().snapshot;
  assert.equal(newer.requirements[0].currentPlan, '2026-12-22');
  await e.ok('calendar-on');
  await e.runtime.calendarReady();
  await e.apply('rollback');
  assert.equal(renewed.valid(), false);
  assert.deepEqual(e.runtime.adapter.linkedSessions(), [e.session]);
  assert.equal(e.runtime.openSession(e.session).page().links[0].primary, true);
  assert.deepEqual({ ...e.query().snapshot, workCalendar: newer.workCalendar }, newer);
  assert.equal((await e.ok('status')).cursor, 8);
  assert.equal((await e.run('calendar-on')).status, 'blocked');
  assert.equal(await e.poll(), 'replayed');
  assert.equal(e.requests.at(-1), 8);
  const versions = e.sql(db => db.prepare("SELECT json_extract(refs_json,'$.version') AS v FROM nextgen_schedule_origin ORDER BY workspace_version").all());
  assert.deepEqual(versions.map(row => row.v), [1, 2]);
  await e.restart();
  assert.equal(e.query().snapshot.digest, newer.digest);
  const revokedPlan = await e.run('upgrade');
  await e.ok('revoke');
  assert.equal((await e.run('confirm ' + revokedPlan.ticket)).status, 'stale');
  assert.equal(e.query().status, 'unavailable');
  await e.restart();
  assert.equal((await e.run('enable')).status, 'blocked');
  await e.ok('authorize');
  await e.ok('enable');
  assert.equal(e.query().snapshot.digest, newer.digest);
  assert.deepEqual(e.runtime.adapter.linkedSessions(), []);
  assert.deepEqual(e.runtime.openSession(e.session).page().links, []);
  e.live = false;
  assert.equal(e.query().status, 'unavailable');
  assert.equal(await e.poll(), 'revoked');
});

for (const action of ['disable', 'revoke']) test(action + ' interrupts an in-flight switch before activation', async t => {
  const e = await exercise(t);
  await e.enable();
  const before = e.query().snapshot;
  const proposal = await e.run('upgrade');
  let reads = 0, stop;
  e.options.cedarTrial.read = version => {
    // The second verification runs after quiescing the old instance.
    if (++reads === 2) stop = e.run(action);
    return read(version);
  };
  const switched = await e.run('confirm ' + proposal.ticket);
  assert.equal(switched.status, 'stale');
  assert.equal((await stop).status, 'ok');
  const state = await e.ok('status');
  assert.equal(state.pending, false);
  assert.equal(state.version, 1);
  assert.equal(state.running, false);
  assert.equal(state.authorized, action === 'disable');
  assert.equal(e.sql(db => db.prepare('SELECT outcome FROM lifecycle_journal WHERE id=?').get(proposal.ticket).outcome), 'cancelled');
  assert.equal(e.query().status, 'unavailable');
  if (action === 'revoke') await e.ok('authorize');
  await e.ok('enable');
  assert.equal(e.query().snapshot.digest, before.digest);
});

test('reject self-asserted or damaged packages and a mismatched source; never recover a revoked authorization', async t => {
  const e = await exercise(t, 'lin');
  e.options.cedarTrial.read = n => JSON.stringify({ ...JSON.parse(read(n)), approved: true });
  assert.equal((await e.run('install')).status, 'unavailable');
  assert.equal(e.requests.length, 0);
  e.options.cedarTrial.read = read;
  await e.enable();
  const plan = await e.run('upgrade');
  e.options.cedarTrial.read = () => read(1);
  assert.equal((await e.run('confirm ' + plan.ticket)).status, 'unavailable');
  assert.equal((await e.ok('status')).version, 1);
  assert.equal(await e.poll(), 'ok');
  e.options.cedarTrial.read = read;
  await e.apply('upgrade');
  await e.ok('revoke');
  const result = await e.apply('rollback');
  assert.equal(result.authorized, false);
  assert.equal(result.running, false);
  assert.equal(e.query().status, 'unavailable');
  assert.throws(() => create({ ...e.options, r101Source: { ...e.options.r101Source, tenant: 'orchid' } }), /binding/);
  e.runtime.close();
  e.sql(db => db.exec("UPDATE installation SET material='corrupt' WHERE version=1"));
  await assert.rejects(e.restart, /profile/);
});

for (const committed of [false, true]) test('crash ' + (committed ? 'after' : 'before') +
    ' activation recovers only the durable pointer and requires fresh authority', async t => {
  const e = await exercise(t, 'lin');
  await e.apply('install');
  await e.ok('authorize');
  await e.ok('enable');
  assert.equal((await e.runtime.ingest(cedarBaseline('zhou'))).status, 'unavailable');
  assert.equal((await e.runtime.ingest(cedarBaseline('lin'))).status, 'ok');
  assert.equal(await e.poll(), 'ok');
  const before = e.query().snapshot;
  e.runtime.close();
  const child = spawnSync(process.execPath, ['--conditions=worknerve-source', '--input-type=module', '-'], {
    cwd: new URL('../../', import.meta.url), windowsHide: true, timeout: 12000, encoding: 'utf8',
    input: `
      import { createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
      import { readFileSync } from 'node:fs';
      const options = ${JSON.stringify(e.options)};
      let reads = 0;
      options.cedarTrial.available = () => true;
      options.cedarTrial.read = n => {
        if (++reads === 3 && !${committed}) process.exit(31);
        return readFileSync('scripts/trial-assets/cedar-' + n + '.json','utf8');
      };
      const runtime = createNextGenWorkspaceRuntime(options);
      await runtime.adapter.resume();
      const plan = await runtime.adapter.run('upgrade');
      const result = await runtime.adapter.run('confirm ' + plan.ticket);
      if (result.status === 'ok') process.exit(32);
    `
  });
  assert.equal(child.status, committed ? 32 : 31, child.stderr);
  await e.restart();
  const recovered = await e.ok('status');
  assert.equal(recovered.version, committed ? 2 : 1);
  assert.equal(recovered.authorized, false);
  assert.equal(recovered.pending, false);
  assert.equal(e.query().status, 'unavailable');
  assert.equal(await e.poll(), 'revoked');
  await e.ok('authorize');
  await e.ok('enable');
  assert.equal(e.query().snapshot.digest, before.digest);
  assert.equal(await e.poll(), 'ok');
  assert.equal(e.requests.at(-1), 7);
});
