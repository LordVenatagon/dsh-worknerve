import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createNextGenWorkspaceRuntime as create } from '@worknerve/dsh-plugin/backend';
import { personalBaseline } from '../../packages/dsh-plugin/src/backend/nextgen-synthetic.ts';
import { reviewRelease } from '../../packages/worknerve/src/composition/release-engineering.ts';
import { verifyTrial } from '../../verification/change-desk/verify.mjs';
import files from '../../scripts/trial-handoff.cjs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const sample = read('examples/change-desk/sample.json');
const oracle = read('verification/change-desk/expected.json');
const policy = files.policy();
const material = files.distributed();
const report = files.report();
const source = files.source();
const digest = text => 'sha256:' + createHash('sha256').update(text).digest('hex');
const workspace = { kind: 'workspace' };

test('one fixed known-platform holdout checks exact package bytes, provenance, workflow and forbidden outcomes', async () => {
  const checked = await verifyTrial();
  assert.equal(checked.material, material);
  assert.equal(checked.report, report);
  const pinned = JSON.parse(policy);
  assert.equal(digest(material), pinned.artifact);
  assert.equal(digest(report), pinned.report);
  assert.equal(JSON.parse(report).oracle, pinned.oracle);
  assert.equal(JSON.parse(material).candidate, pinned.candidate);
  assert.doesNotMatch(material + report, /reader|"account"|members|zhou|linden-lin|holdout-8|2026-12|approved|secret|token/i);
  await assert.rejects(verifyTrial(sample, oracle.replace('"date":"2026-12-24"', '"date":"2026-12-17"')));
  await assert.rejects(verifyTrial(sample, oracle.replace('"auditId":"DECISION-8"', '"auditId":"OTHER"')));
  await assert.rejects(verifyTrial(sample, oracle.replaceAll('shipOn', 'plannedDate')));
  await assert.rejects(verifyTrial(sample, JSON.stringify({ ...JSON.parse(oracle), pages: JSON.parse(sample)[0] })));
  await assert.rejects(verifyTrial(sample.replaceAll('linden-reader', 'linden-lin'), oracle));
  for (const command of [['scripts/trial-dsh-workbench.mjs', '--package-trial', 'lin', '--approve', pinned.artifact],
    ['verification/change-desk/verify.mjs', '--policy', 'injected']]) {
    const result = spawnSync(process.execPath, command, { windowsHide: true, timeout: 5000, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout, /"material"|WorkNerve 试用 URL/);
  }
});

async function exercise(t, member = 'zhou', data = { policy, material, report, source }) {
  const root = mkdtempSync(join(tmpdir(), 'wn-handoff-'));
  const databasePath = join(root, 'personal.sqlite');
  const entries = JSON.parse(data.source);
  const { account } = JSON.parse(data.policy).members.find(row => row.id === member);
  const { tenant, project } = entries;
  const input = { ...data, account, project };
  const requests = [];
  let runtime, waiting;
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    assert.equal(url.pathname, '/change-desk/' + tenant + '/R-101/audit');
    const after = Number(url.searchParams.get('since'));
    requests.push(after);
    const current = entries.editions.find(item => item.sequence === after + 1);
    if (!current) return response.writeHead(204).end();
    const send = () => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      ...current, api: 'change-desk/1', tenant, project: input.project, account: input.account,
      ticket: 'R-101', cursor: null, next: null, offset: 0, total: 3
    }));
    if (!waiting) send();
    else { waiting(send); waiting = undefined; }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    runtime?.close();
    server.closeAllConnections();
    server.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  const namespace = digest(member).slice(7);
  const options = { databasePath,
    r101Source: { tenant, operation: 'release.audit.read', port: server.address().port },
    handoffTrial: { namespace, member, available: () => true, read: () => input.material,
      policy: () => input.policy, report: () => input.report } };
  async function restart() {
    runtime?.close();
    runtime = create(options);
    await runtime.adapter.resume();
  }
  await restart();
  const run = line => runtime.adapter.run(line);
  const ok = async line => {
    const response = await run(line);
    assert.equal(response.status, 'ok', line);
    return response.state;
  };
  const enable = async () => {
    const proposal = await run('install');
    assert.equal(proposal.status, 'confirm');
    assert.equal((await ok('confirm ' + proposal.ticket)).authorized, false);
    assert.equal((await run('enable')).status, 'blocked');
    await ok('authorize');
    assert.equal(await runtime.pollR101(), 'revoked');
    assert.deepEqual(requests, []);
    await ok('enable');
    assert.equal((await runtime.ingest(personalBaseline(runtime.adapter.design))).status, 'ok');
  };
  const sql = fn => {
    const db = new DatabaseSync(databasePath);
    try { return fn(db); } finally { db.close(); }
  };
  return { input, options, requests, sql, restart, run, ok, enable,
    get runtime() { return runtime; }, query: () => runtime.query(runtime.subject, workspace),
    poll: () => runtime.pollR101(), pause: () => new Promise(resolve => { waiting = resolve; }),
    session: { namespace, workspaceId: 'space', sessionId: 'turn', createdAt: 1 } };
}

test('no draft, alternate scope, self-approval, code, extra fields, stale bytes or incompatible combination can activate', async t => {
  const e = await exercise(t);
  const built = await reviewRelease({ mode: 'build', tenant: 'linden', project: 'bay' }, sample);
  const incoming = [JSON.stringify(built.artifact), report, JSON.stringify({ ...JSON.parse(material), approved: true }),
    material.replace('{', '{"publicKey":"embedded","script":"ignore",'), material + ' ',
    material.replace('"version":1', '"version":1,"version":1'), ' '.repeat(2049),
    material.replace('linden', 'orchid'), material.replace('bay', 'other'), material.replace('R-101', 'R-102'),
    material.replace('r101.release/1', 'r101.release/2'), material.replace('"cursorContract":"1"', '"cursorContract":"2"'),
    material.replace('release.audit.read', 'calendar.read'), material.replace('published', 'ratified'),
    material.replace('shipOn', 'plannedDate'), material.replace('sha256:', 'sha256:1')];
  for (const candidate of incoming) {
    assert.notEqual(candidate, material);
    e.input.material = candidate;
    assert.equal((await e.run('install')).status, 'unavailable');
  }
  e.input.material = material;
  const pending = await e.run('install');
  e.input.material = material.replace('shipOn', 'plannedDate');
  assert.equal((await e.run('confirm ' + pending.ticket)).status, 'unavailable');
  assert.equal((await e.ok('status')).version, 0);
  assert.equal((await e.run('authorize')).status, 'blocked');
  assert.equal(e.query().status, 'unavailable');
  assert.deepEqual(e.requests, []);
  e.input.material = material;
  await e.enable();
  await e.poll();
  e.input.material = 'damaged inbox';
  await e.restart();
  assert.equal((await e.run('inspect')).status, 'unavailable');
  assert.equal(e.query().snapshot.requirements[0].currentPlan, '2026-12-21');
  e.sql(db => db.exec("UPDATE installation SET material='damaged registration'"));
  assert.equal(e.query().status, 'unavailable');
  await assert.rejects(e.restart());
  assert.equal(e.query().status, 'unavailable');
});

test('independent current policy pins the report, exact scope and distinct members even on restart', async t => {
  const e = await exercise(t);
  const { handoffTrial: trial, r101Source } = e.options;
  e.runtime.close();
  for (const invalid of [material, '', report, '{}', policy.replace('schedule.read', 'deployment.read'),
    policy.replace('linden-lin', 'linden-zhou'), policy.replace('linden-zhou', 'linden-reader'),
    policy.replace('linden', 'wrong'), policy.replace('2027-12-31', '2020-01-01'),
    policy.replace('bay', 'other'), policy.replace('sha256:', 'sha256:0'),
    policy.replace('{', '{"approved":true,')]) {
    assert.throws(() => create({ ...e.options, handoffTrial: { ...trial, policy: () => invalid } }));
  }
  assert.throws(() => create({ ...e.options, handoffTrial: { ...trial, report: () => report + ' ' } }));
  assert.throws(() => create({ ...e.options, handoffTrial: { ...trial, member: 'unknown' } }));
  assert.throws(() => create({ ...e.options, handoffTrial: undefined }));
  assert.throws(() => create({ ...e.options, r101Source: { ...r101Source, tenant: 'cedar' } }));
  e.input.policy = policy.replace(digest(report), digest('unrelated'));
  await assert.rejects(e.restart(), /profile/);
  const fresh = await exercise(t, 'lin', { policy: e.input.policy, material, report, source });
  assert.equal((await fresh.run('install')).status, 'unavailable');
  assert.equal((await fresh.ok('status')).version, 0);
});

test('the same public build accepts a separately pinned enterprise, workflow, date field and personal mapping', async t => {
  const alternate = text => text.replaceAll('linden', 'maple').replaceAll('bay', 'inlet')
    .replaceAll('"direct"', '"review"').replaceAll('"state":30', '"state":70')
    .replaceAll('"published"', '"ratified"').replaceAll('plannedDate', 'otherField')
    .replaceAll('shipOn', 'plannedDate').replaceAll('otherField', 'shipOn');
  const checked = await verifyTrial(alternate(sample), alternate(oracle));
  const second = { ...JSON.parse(policy),
    scope: { tenant: 'maple', project: 'inlet', ticket: 'R-101' },
    candidate: 'sha256:0eb93b7688ef4f9998be4bf6a08d028948857a1168ae59aae307f281abb92ade',
    oracle: 'sha256:fdb8bea2c061d48a9c11fccb05e891869338273d1e8deb6a1242aaf05f099446',
    artifact: 'sha256:4d2cf0beac929b271387fcdc3b39b64814555c3d2e83e5714fae77177463f1d1',
    report: 'sha256:087803451a57adce30d6b57b82f6691a05afa21128922144cd0aa858f1572d1b',
    members: [{ id: 'other', account: 'maple-read-only', personId: 'P-LIN', design: true }]
  };
  const e = await exercise(t, 'other', { ...checked, policy: JSON.stringify(second),
    source: alternate(source).replace('maple-zhou', 'maple-read-only').replaceAll('2026-12-23', '2026-12-28') });
  assert.equal(e.runtime.adapter.personId, 'P-LIN');
  assert.equal((await e.ok('status')).account, 'maple-read-only');
  e.input.material = material;
  assert.equal((await e.run('install')).status, 'unavailable');
  e.input.material = checked.material;
  await e.enable();
  assert.equal(await e.poll(), 'ok');
  assert.equal(await e.poll(), 'ok');
  const result = e.query().snapshot;
  assert.match(JSON.stringify(result), /DOC-101-DESIGN/);
  assert.equal(result.requirements[0].currentPlan, '2026-12-28');
  assert.equal(result.requirements[0].changes[1].basis.source, 'change-desk/maple/inlet/R-101/plannedDate');
});

test('two readers and one package keep independent cursors, evidence and grants across late HTTP and native Turns', async t => {
  const a = await exercise(t), b = await exercise(t, 'lin');
  await a.enable();
  assert.equal(b.query().status, 'unavailable');
  assert.equal(await a.poll(), 'ok');
  await b.enable();
  assert.equal((await a.ok('status')).cursor, 7);
  assert.equal((await b.ok('status')).cursor, 6);
  assert.equal(b.runtime.openSession(a.session), undefined);
  assert.equal(b.runtime.query(a.runtime.subject, workspace).status, 'unavailable');
  assert.match(JSON.stringify(a.query()), /DOC-101-DESIGN/);
  assert.doesNotMatch(JSON.stringify(b.query()), /DOC-101-DESIGN/);
  b.input.account = a.input.account;
  assert.equal(await b.poll(), 'invalid');
  b.input.account = 'linden-lin';
  b.input.project = 'wrong';
  assert.equal(await b.poll(), 'invalid');
  b.input.project = 'bay';
  assert.equal((await b.ok('status')).cursor, 6);
  const scope = a.runtime.openSession(a.session);
  const target = { kind: 'requirement', id: 'R-101', requirementId: 'R-101' };
  assert.equal(scope.mutate({ action: 'focus', target, revision: 0, version: 2, requestId: 'first' }).revision, 1);
  const turn = scope.begin(2, 1, 1, '2026-12-20T03:30:00Z');
  assert.equal(turn.context().currentPlan, '2026-12-21');
  const events = [];
  const old = a.runtime.openView(a.runtime.subject);
  old.observe(workspace, { onEvent: event => events.push(event.type) });
  const waiting = a.pause();
  const before = a.poll();
  const finish = await waiting;
  await a.ok('revoke');
  await a.ok('authorize');
  await a.ok('enable');
  finish();
  assert.equal(await before, 'revoked');
  assert.equal(turn.context(), undefined);
  assert.equal(old.query(workspace).status, 'unavailable');
  assert.deepEqual(events, ['snapshot', 'closed']);
  assert.equal((await a.ok('status')).cursor, 7);
  assert.equal(await b.poll(), 'ok');
  assert.equal(await b.poll(), 'ok');
  assert.equal(b.query().snapshot.requirements[0].currentPlan, '2026-12-23');
  assert.equal(a.query().snapshot.requirements[0].currentPlan, '2026-12-21');
  const origins = e => e.sql(db => db.prepare('SELECT * FROM nextgen_schedule_origin ORDER BY source_revision').all());
  const [origin] = origins(b);
  assert.notEqual(origin.binding, origins(a)[0].binding);
  assert.notEqual(origin.source_digest, origins(a)[0].source_digest);
  const refs = JSON.parse(origin.refs_json);
  assert.equal(refs.profileDigest, digest(material));
  assert.equal(refs.rule, 'trial.' + JSON.parse(material).candidate.slice(7));
  assert.equal(refs.editId, 'BAY-EDIT-7');
  assert.equal(refs.field, 'shipOn');
  const closed = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('Idle subscriber still open')), 4000);
    b.runtime.openView(b.runtime.subject).observe(workspace, {
      onEvent() {}, onClosed(event) { clearTimeout(timeout); resolve(event.reason); }
    });
  });
  b.input.policy = '';
  assert.equal(b.query().status, 'unavailable');
  assert.equal(await b.poll(), 'revoked');
  b.input.policy = policy;
  assert.equal(b.query().status, 'unavailable');
  assert.equal(await closed, 'revoked');
  await b.restart();
  assert.equal((await b.ok('status')).authorized, false);
  a.input.report = '';
  assert.equal(a.query().status, 'unavailable');
  a.input.report = report;
  await a.restart();
  assert.equal((await a.ok('status')).authorized, false);
  a.runtime.close();
  assert.throws(() => create({ ...b.options, databasePath: a.options.databasePath }), /profile/);
});
