import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

// Additive NextGen Host API smoke through the real installed DSH Web Host and
// trial launcher (WORKNERVE_DSH_WORKBENCH_MODE=nextgen). No R-101 UI or legacy
// workbench route is invoked here; the trial launcher provides authenticated
// owner access exactly like the existing workbench E2E.
const root = fileURLToPath(new URL('../../', import.meta.url));
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (!desktopRoot || process.platform !== 'win32') throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
await assert.ok(existsSync(join(desktopRoot, 'DeepSeek Harness.exe')));
const scratch = join(root, '.nx');
await mkdir(scratch, { recursive: true });
const scratchRoot = await realpath(scratch);
const runRoot = await mkdtemp(join(scratchRoot, 'dsh-nextgen-host-'));
const state = join(runRoot, 'nextgen-state');
let browser;
let child;
let output = '';
let exited;
function start() {
  const env = {
    ...process.env, WORKNERVE_DSH_DESKTOP_ROOT: desktopRoot, WORKNERVE_DSH_WORKBENCH_TRACE: '1',
    WORKNERVE_DSH_WORKBENCH_MODE: 'nextgen', WORKNERVE_DSH_NEXTGEN_DB: join(state, 'nextgen-workspace.sqlite')
  };
  delete env.WORKNERVE_DSH_SYNTHETIC_SOURCE_URL; delete env.WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS; delete env.WORKNERVE_DSH_WORKBENCH_DB;
  output = '';
  child = spawn(process.execPath, [join(root, 'scripts/trial-dsh-workbench.mjs'), '--state', state], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
  let stderr = '';
  exited = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('trial readiness timeout: ' + stderr.slice(-300))), 35000);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      const match = output.match(/^WorkNerve 试用 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)/m);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    child.once('exit', code => {
      if (!output.includes('WorkNerve 试用 URL:')) { clearTimeout(timer); reject(Error('trial exited ' + code + ': ' + stderr.slice(-300))); }
    });
  });
}
async function stop() {
  if (!child) return;
  if (child.exitCode === null && child.signalCode === null) child.stdin.write('q\n');
  const result = await Promise.race([exited, delay(12000, null, { ref: false })]);
  if (!result) { child.kill(); throw Error('trial did not stop after q'); }
  assert.equal(result.code, 0);
  child = undefined;
}
async function startPage(url) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1000, height: 700 } });
  const boot = await page.goto(url, { timeout: 20000 });
  assert.ok(boot?.ok());
  await delay(1600);
  const preview = page.getByRole('button', { name: '继续' });
  if (await preview.isVisible().catch(() => false)) await preview.click();
  await delay(300);
  return page;
}
const headers = origin => ({ Origin: origin, 'Content-Type': 'application/json' });

try {
  let url = await start();
  const origin = new URL(url).origin;
  expect(output).toContain('WORKNERVE_NEXTGEN_HOST_MODE nextgen');
  browser = await chromium.launch({ channel: 'chrome' });
  // Anonymous peer must be rejected before touching the NextGen runtime.
  for (const path of ['/__worknerve_next/workspace', '/__worknerve_next/workspace?taskId=T-104-4-4',
    '/__worknerve_next/workspace?taskId=T-104-4-4&documentId=DOC-104-RETEST&digest=old', '/__worknerve_next/events', '/__worknerve_next/viewer']) {
    const response = await fetch(origin + path);
    assert.ok([401, 403].includes(response.status), path + ' anonymous access should be rejected, got ' + response.status);
    if (path.endsWith('/viewer')) {
      const body = await response.text();
      assert.ok(!body.includes('P-ZHOU') && !body.includes('"viewer"'), 'anonymous viewer read must not reveal a demo identity: ' + body);
    }
  }
  const page = await startPage(url);
  const workspace = join(state, 'documents', 'deepseek-harness', 'default-workspace');
  await expect.poll(() => existsSync(workspace), { message: 'DSH creates its workspace inside the trial state' }).toBe(true);
  const api = page.request;
  let response = await api.get(origin + '/__worknerve_next/workspace');
  assert.equal(response.status(), 200);
  const initial = await response.json();
  assert.equal(initial.status, 'ok');
  assert.equal(initial.snapshot.version, 1);
  assert.equal(initial.snapshot.workCalendar.revision, 1);
  assert.equal(initial.snapshot.calendar, undefined);
  assert.equal(initial.snapshot.workCalendar.entries[0].time, '10:00');
  assert.ok(!JSON.stringify(initial).includes('calendar.example.invalid'));
  assert.equal(initial.snapshot.stats.requirements, 22);
  assert.equal(initial.snapshot.stats.activeRequirements, 16);
  assert.equal(initial.snapshot.stats.completedRequirements, 6);
  const req101 = initial.snapshot.requirements.find(r => r.id === 'R-101');
  assert.equal(req101.currentPlan, '2026-12-26');
  assert.equal(req101.changes.length, 4);
  assert.ok(initial.snapshot.edges.length > 200);
  console.log('NextGen Host API authenticated full workspace: ' + JSON.stringify(initial.snapshot.stats));
  // Scoped / neighborhood / version reads.
  response = await api.get(origin + '/__worknerve_next/workspace?requirementId=R-101');
  const scoped = await response.json();
  assert.equal(scoped.status, 'ok'); assert.equal(scoped.requirement.id, 'R-101');
  assert.ok(scoped.related.evidence.every(e => e.requirementId === 'R-101'));
  assert.equal(scoped.observedAt, initial.snapshot.observedAt);
  assert.equal(scoped.businessTimeZone, initial.snapshot.businessTimeZone);
  assert.deepEqual(scoped.outlook.deadlines, initial.snapshot.outlook.deadlines.filter(d => d.requirementId === 'R-101'));
  for (const extra of ['&version=1', '&requirementId=R-104', '&objectId=R-104', '&depth=1']) {
    const ambiguous = await api.get(origin + '/__worknerve_next/workspace?requirementId=R-101' + extra);
    assert.equal(ambiguous.status(), 400);
  }
  const focused = '/__worknerve_next/workspace?taskId=T-104-4-4';
  const report = digest => focused + '&' + new URLSearchParams({ documentId: 'DOC-104-RETEST', digest });
  assert.equal((await api.get(origin + focused.replace('T-104-4-4', 'PH-104-4'))).status(), 404);
  for (const query of ['?taskId=', '?taskId=T-104-4-4&depth=1', '?taskId=T-104-4-4&version=1',
    '?taskId=T-104-4-4&requirementId=R-104', '?taskId=T-104-4-4&taskId=T-104-4-4',
    '?taskId=T-104-4-4&objectId=DOC-104-DESIGN', '?taskId=T-104-4-4&documentId=DOC-104-DESIGN',
    '?taskId=T-104-4-4&documentId=A&documentId=B&digest=old', '?depth=2', '?requirementID=R-101', '?version=1&version=2',
    '?objectId=R-101&version=1', '?objectId=R-101&depth=1&depth=2']) {
    for (const route of ['workspace', 'events']) {
      const ambiguous = await api.get(origin + '/__worknerve_next/' + route + query, { timeout: 4000 });
      assert.equal(ambiguous.status(), 400);
    }
  }
  response = await api.get(origin + '/__worknerve_next/workspace?objectId=T-101-2-1&depth=1');
  const neighborhood = await response.json();
  assert.equal(neighborhood.status, 'ok'); assert.equal(neighborhood.root, 'T-101-2-1');
  assert.ok(neighborhood.objects.some(o => o.id === 'T-101-2-1'));
  assert.ok(neighborhood.edges.length > 0);
  response = await api.get(origin + '/__worknerve_next/workspace?version=1');
  assert.equal((await response.json()).snapshot.version, 1);
  response = await api.get(origin + '/__worknerve_next/workspace?objectId=NOPE');
  assert.equal(response.status(), 404);

  // Authenticated demo viewer binding: readable only with the same grant as the
  // workspace, never part of the source observation or workspace snapshot.
  assert.equal(Object.hasOwn(initial.snapshot, 'viewer'), false);
  assert.ok(initial.snapshot.people.some(person => person.id === 'P-ZHOU'));
  const expectedViewer = { status: 'ok', viewer: { personId: 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份', calendarSimulation: true } };
  response = await api.get(origin + '/__worknerve_next/viewer');
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['cache-control'], 'no-store');
  assert.deepEqual(await response.json(), expectedViewer);
  for (const method of ['POST', 'PUT', 'DELETE']) {
    response = await api.fetch(origin + '/__worknerve_next/viewer', { method, headers: headers(origin), data: method === 'DELETE' ? undefined : {} });
    assert.equal(response.status(), 405, method + ' viewer must be method-not-allowed');
    assert.deepEqual(await response.json(), { status: 'unavailable', reason: 'method-not-allowed' });
  }

  for (const query of ['?version=1', '?requirementId=R-101', '?objectId=R-101', '?taskId=T-104-4-4',
    '?taskId=T-104-4-4&documentId=DOC-104-DESIGN&digest=old']) {
    response = await api.get(origin + '/__worknerve_next/events' + query, { timeout: 4000 });
    assert.equal(response.status(), 400);
    assert.equal((await response.json()).reason, 'invalid-query');
  }
  // Real observe stream: baseline -> control next -> invalidate -> fresh v2 snapshot.
  await page.evaluate(() => {
    window.__nextEvents = [];
    window.__keepalives = [];
    const es = new EventSource('/__worknerve_next/events');
    window.__nextStream = es;
    es.addEventListener('keepalive', event => window.__keepalives.push(JSON.parse(event.data)));
    for (const type of ['snapshot', 'invalidate', 'calendar', 'seen', 'closed']) {
      es.addEventListener(type, event => {
        window.__nextEvents.push({ type, data: JSON.parse(event.data) });
        if (type === 'closed') es.close();
      });
    }
  });
  await expect.poll(() => page.evaluate(() => window.__nextEvents.map(e => e.type).join(','))).toBe('snapshot');
  response = await api.post(origin + '/__worknerve_next/control', { headers: headers(origin), data: { action: 'next' } });
  const advanced = await response.json();
  assert.equal(advanced.ok, true); assert.equal(advanced.result.status, 'ok'); assert.equal(advanced.result.version, 2);
  await expect.poll(() => page.evaluate(() => window.__nextEvents.map(e => e.type).join(','))).toBe('snapshot,invalidate,snapshot');
  const streamState = await page.evaluate(() => window.__nextEvents);
  assert.equal(streamState[0].data.snapshot.version, 1);
  assert.equal(streamState[1].data.version, 2);
  assert.equal(streamState[2].data.snapshot.version, 2);
  assert.equal(streamState[2].data.snapshot.requirements.find(r => r.id === 'R-103').currentPlan, '2026-12-30');
  assert.equal(streamState[2].data.snapshot.requirements.find(r => r.id === 'R-101').phases[1].tasks[0].state, 'done');
  assert.ok(streamState[2].data.snapshot.agentActivities.some(a => a.id === 'ACT-REV2-R101-1'));
  const baseline = streamState[0].data.snapshot;
  const revised = streamState[2].data.snapshot;
  assert.equal(baseline.outlook.date, '2026-12-16');
  assert.deepEqual(baseline.unread, []);
  assert.equal(revised.unread.length, 5);
  const { receipt } = revised.unread.find(record => record.id === 'DOC-101-DESIGN-R3');
  const mark = (value, from = origin) => api.post(origin + '/__worknerve_next/control',
    { headers: headers(from), data: { action: 'seen', receipt: value } });
  assert.equal((await mark('invalid')).status(), 400);
  assert.equal((await mark(receipt, 'https://invalid.example')).status(), 403);
  assert.equal((await mark(receipt)).status(), 200);
  await expect.poll(() => page.evaluate(() => window.__nextEvents.at(-1)?.type)).toBe('seen');
  assert.deepEqual(await page.evaluate(() => window.__nextEvents.at(-1)?.data), { type: 'seen', receipt });
  assert.equal((await mark(receipt)).status(), 200);
  const afterRead = (await (await api.get(origin + '/__worknerve_next/workspace')).json()).snapshot;
  assert.equal(afterRead.unread.length, 4);
  assert.ok(afterRead.unread.every(record => record.receipt !== receipt));
  assert.equal(afterRead.digest, revised.digest);
  assert.equal(afterRead.version, revised.version);
  // A second tab can still carry a restore button after the first reconnects.
  const duplicateGrant = await api.post(origin + '/__worknerve_next/control',
    { headers: headers(origin), data: { action: 'grant' } });
  assert.equal((await duplicateGrant.json()).result.authGeneration, 1);
  const retained = (await (await api.get(origin + '/__worknerve_next/workspace')).json()).snapshot;
  assert.deepEqual(retained.unread, afterRead.unread);
  assert.equal(await page.evaluate(() => window.__nextEvents.at(-1).type), 'seen');
  // The handoff and test run are independent source observations. Neither
  // mutates the previous revision or removes a historical failure.
  let latest;
  for (const revision of [3, 4]) {
    response = await api.post(origin + '/__worknerve_next/control', { headers: headers(origin), data: { action: 'next' } });
    const update = await response.json();
    assert.equal(update.ok, true);
    assert.equal(update.result.version, revision);
    await expect.poll(() => page.evaluate(() => window.__nextEvents.length)).toBe(revision * 2);
    const [invalidation, full] = await page.evaluate(() => window.__nextEvents.slice(-2));
    assert.equal(invalidation.type, 'invalidate');
    assert.equal(invalidation.data.version, revision);
    assert.equal(full.type, 'snapshot');
    latest = full.data.snapshot;
    assert.equal(latest.version, revision);
    assert.ok(latest.events.some(e => e.id === 'CHECK-T-104-4-4-failed'));
    assert.ok(latest.events.some(e => e.id === 'REPAIR-T-104-4-4-2026-12-16'));
    assert.equal(latest.events.some(e => e.id === 'CHECK-T-104-4-4-passed'), revision === 4);
    assert.equal(latest.documents.some(d => d.id === 'DOC-104-RETEST'), revision === 4);
    const branch = await (await api.get(origin + '/__worknerve_next/workspace?requirementId=R-104')).json();
    assert.equal(branch.digest, latest.digest);
    const check = branch.verification.checks.find(c => c.taskId === 'T-104-4-4');
    const release = branch.verification.releases.find(c => c.phaseId === 'PH-104-5');
    assert.deepEqual(check, latest.verification.checks.find(c => c.taskId === check.taskId));
    assert.deepEqual(release, latest.verification.releases.find(c => c.phaseId === release.phaseId));
    assert.equal(check.result, revision === 4 ? 'mixed' : 'failed');
    const task = await (await api.get(origin + focused)).json();
    assert.equal(task.digest, latest.digest);
    assert.equal(task.parent.requirement.id, 'R-104');
    assert.deepEqual(task.check, check);
    const refs = latest.activityReferences.filter(r => r.taskId === task.task.id);
    assert.deepEqual(task.activityReferences, refs);
    assert.deepEqual(branch.activityReferences.filter(r => r.taskId === task.task.id), refs);
    assert.deepEqual(refs, [{ activityId: 'ACT-104-2', taskId: task.task.id, citedEventIds: [
      'TEST-FAILED-T-104-4-4-2026-12-14', 'TEST-FAILED-T-104-4-4-2026-12-15', 'CHECK-T-104-4-4-failed'
    ], documentIds: ['DOC-104-DESIGN'], evidenceIds: [] }]);
    assert.ok(task.documents.every(doc => !('text' in doc)));
    assert.ok(!('unread' in task) && !('workCalendar' in task));
    const material = await api.get(origin + report(task.digest));
    assert.equal(material.status(), revision === 4 ? 200 : 404);
    if (revision === 4) {
      const doc = await material.json();
      assert.equal(doc.document.text, latest.documents.find(d => d.id === doc.document.id).text);
      assert.equal(doc.digest, latest.digest);
      const changed = await api.get(origin + report(initial.snapshot.digest));
      assert.equal(changed.status(), 409);
      assert.deepEqual(await changed.json(), { status: 'unavailable', reason: 'basis-changed' });
      console.log('R-104 context bytes', Buffer.byteLength(JSON.stringify(branch)), Buffer.byteLength(JSON.stringify(task)));
    }
    assert.equal(release.testIds.length, 4);
    assert.equal(release.passed, 1);
  }
  // Re-sending next at the provider horizon is a no-op.
  response = await api.post(origin + '/__worknerve_next/control', { headers: headers(origin), data: { action: 'next' } });
  const exhausted = await response.json();
  assert.equal(exhausted.ok, false); assert.equal(exhausted.result.status, 'up-to-date');
  // Invalid/unknown control does not mutate state.
  response = await api.post(origin + '/__worknerve_next/control', { headers: headers(origin), data: { action: 'malformed-provider-input' } });
  assert.equal((await response.json()).result.status, 'invalid');
  const updateCalendar = (data = {}) => api.post(origin + '/__worknerve_next/control',
    { headers: headers(origin), data: { action: 'calendar-next', ...data } });
  assert.equal((await updateCalendar({ url: 'https://unapproved.invalid/foreign.ics' })).status(), 400);
  assert.equal((await updateCalendar()).status(), 200);
  await expect.poll(() => page.evaluate(() => window.__nextEvents.at(-1)?.type)).toBe('calendar');
  const calendarFrame = await page.evaluate(() => window.__nextEvents.at(-1).data);
  assert.equal(calendarFrame.calendar.revision, 2);
  assert.equal(calendarFrame.basis.version, 4);
  assert.equal(calendarFrame.basis.digest, latest.digest);
  assert.equal(calendarFrame.snapshot, undefined);
  const afterCalendar = (await (await api.get(origin + '/__worknerve_next/workspace')).json()).snapshot;
  assert.deepEqual({ ...afterCalendar, workCalendar: latest.workCalendar }, latest);
  const old = (await (await api.get(origin + '/__worknerve_next/workspace?version=4')).json()).snapshot;
  assert.equal(old.workCalendar, undefined);
  // Transport-only pulses carry no workspace version or permission data.
  await expect.poll(() => page.evaluate(() => window.__keepalives.length), { timeout: 6500 }).toBeGreaterThan(1);
  assert.ok((await page.evaluate(() => window.__keepalives)).every(value => JSON.stringify(value) === '{}'));
  // Revoke closes the observer and denies further reads; grant needs a fresh handle/baseline.
  response = await api.post(origin + '/__worknerve_next/control', { headers: headers(origin), data: { action: 'revoke' } });
  assert.equal((await response.json()).ok, true);
  await expect.poll(() => page.evaluate(() => window.__nextEvents.at(-1)?.type + ':' + window.__nextEvents.at(-1)?.data.reason)).toBe('closed:revoked');
  response = await api.get(origin + '/__worknerve_next/workspace');
  assert.equal(response.status(), 403);
  assert.deepEqual(await response.json(), { status: 'unavailable', reason: 'revoked' });
  response = await api.get(origin + '/__worknerve_next/viewer');
  assert.equal(response.status(), 403);
  for (const path of [focused, report(latest.digest)]) {
    const denied = await api.get(origin + path);
    assert.equal(denied.status(), 403);
    assert.deepEqual(await denied.json(), { status: 'unavailable', reason: 'revoked' });
  }
  assert.equal((await mark(receipt)).status(), 403);
  assert.equal((await updateCalendar()).status(), 403);
  const revokedViewer = await response.text();
  assert.deepEqual(JSON.parse(revokedViewer), { status: 'unavailable', reason: 'revoked' });
  assert.ok(!revokedViewer.includes('P-ZHOU') && !revokedViewer.includes('"viewer"'), 'revoked viewer read must not reveal a demo identity');
  response = await api.post(origin + '/__worknerve_next/control', { headers: headers(origin), data: { action: 'grant' } });
  const granted = await response.json();
  assert.equal(granted.ok, true); assert.equal(granted.result.authGeneration, 3);
  response = await api.get(origin + '/__worknerve_next/workspace');
  assert.equal(response.status(), 200);
  const freshBaseline = await response.json();
  assert.equal(freshBaseline.snapshot.version, 4);
  assert.deepEqual(freshBaseline.snapshot.events, latest.events);
  assert.deepEqual(freshBaseline.snapshot.unread, []);
  response = await api.get(origin + '/__worknerve_next/viewer');
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.json(), expectedViewer);
  const oldClosedCount = await page.evaluate(() => window.__nextEvents.filter(e => e.type === 'closed').length);
  assert.equal(oldClosedCount, 1);
  await page.close();

  // Restart Host with same NextGen SQLite path: all objects/relations/history persist; provider reports up-to-date.
  await stop();
  assert.ok(existsSync(join(state, 'nextgen-workspace.sqlite')));
  url = await start();
  const page2 = await startPage(url);
  assert.ok(existsSync(workspace));
  const origin2 = new URL(url).origin;
  response = await page2.request.get(origin2 + '/__worknerve_next/workspace');
  assert.equal(response.status(), 200);
  const restarted = await response.json();
  assert.equal(restarted.snapshot.version, 4);
  const restoredTask = await (await page2.request.get(origin2 + focused)).json();
  assert.equal(restoredTask.digest, restarted.snapshot.digest);
  assert.equal(restoredTask.check.result, 'mixed');
  assert.match((await (await page2.request.get(origin2 + report(restoredTask.digest))).json()).document.text, /1,280/);
  assert.equal(restarted.snapshot.workCalendar.revision, 2);
  assert.deepEqual(restarted.snapshot.workCalendar.days, calendarFrame.calendar.days);
  assert.deepEqual(restarted.snapshot.events, latest.events);
  assert.deepEqual(restarted.snapshot.evidence, latest.evidence);
  assert.deepEqual(restarted.snapshot.documents, latest.documents);
  assert.deepEqual(restarted.snapshot.stats, latest.stats);
  assert.deepEqual(restarted.snapshot.edges, latest.edges);
  assert.equal(restarted.snapshot.requirements.find(r => r.id === 'R-103').currentPlan, '2026-12-30');
  response = await page2.request.get(origin2 + '/__worknerve_next/workspace?version=1');
  assert.equal((await response.json()).snapshot.version, 1);
  response = await page2.request.get(origin2 + '/__worknerve_next/viewer');
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.json(), expectedViewer);
  response = await page2.request.post(origin2 + '/__worknerve_next/control', { headers: headers(origin2), data: { action: 'next' } });
  const afterRestartNext = await response.json();
  assert.equal(afterRestartNext.ok, false); assert.equal(afterRestartNext.result.status, 'up-to-date');
  await page2.close();
  console.log('NextGen Host API real DSH Web smoke passed: auth filter, full/scoped/neighborhood/version queries, authenticated demo viewer binding (revoke denied / grant restored / method-not-allowed), SSE snapshot/invalidate/snapshot, revoke closed+denied, grant fresh baseline, restart persistence.');
} catch (error) {
  if (output) console.error('trial output tail:', output.split(/\r?\n/).slice(-12).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]'));
  throw error;
} finally {
  try { await browser?.close(); } catch { /* cleanup */ }
  try { await stop(); } catch { try { child?.kill(); } catch { /* own child */ } }
  await rm(runRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
}
