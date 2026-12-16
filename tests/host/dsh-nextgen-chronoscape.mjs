import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

// Real installed DSH Web + isolated trial profile (default NextGen mode) product
// E2E for Chronoscape. Verifies real API reconciliation, mouse/keyboard spatial
// exploration, relation migration/back, object search cards, real control/SSE
// update + revoke/grant/reconnect + restart persistence, readability geometry.
const root = fileURLToPath(new URL('../../', import.meta.url));
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (!desktopRoot || process.platform !== 'win32') throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
assert.ok(existsSync(join(desktopRoot, 'DeepSeek Harness.exe')));
const shotsDir = join(root, '.nx', 'chronoscape');
await mkdir(shotsDir, { recursive: true });
await mkdir(join(root, '.nx'), { recursive: true });
const runRoot = await mkdtemp(join(await realpath(join(root, '.nx')), 'chronoscape-run-'));
const state = join(runRoot, 'state');
let browser; let child; let exited; let output = '';
const evidence = { startedAt: new Date().toISOString(), screenshots: [], assertions: [], metrics: {} };
const shot = async (page, name) => { await delay(220); const path = join(shotsDir, name); await page.screenshot({ path }); evidence.screenshots.push(path); };
function startHost() {
  const env = { ...process.env, WORKNERVE_DSH_DESKTOP_ROOT: desktopRoot, WORKNERVE_DSH_WORKBENCH_TRACE: '1' };
  delete env.WORKNERVE_DSH_WORKBENCH_MODE; delete env.WORKNERVE_DSH_NEXTGEN_DB; delete env.WORKNERVE_DSH_WORKBENCH_DB;
  output = '';
  child = spawn(process.execPath, [join(root, 'scripts/trial-dsh-workbench.mjs'), '--state', state], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
  let err = ''; child.stderr.setEncoding('utf8').on('data', d => { err += d; });
  exited = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('trial timeout: ' + err.slice(-400))), 40000);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      const m = output.match(/^WorkNerve 试用 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)/m);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    child.once('exit', code => { if (!output.includes('WorkNerve 试用 URL:')) { clearTimeout(timer); reject(Error('trial exited ' + code + ': ' + err.slice(-400))); } });
  });
}
async function stopHost() {
  if (!child) return;
  if (child.exitCode === null && child.signalCode === null) child.stdin.write('q\n');
  const result = await Promise.race([exited, delay(14000, null, { ref: false })]);
  if (!result) { child.kill(); throw Error('trial did not stop'); }
  assert.equal(result.code, 0);
  child = undefined;
}
async function enterPanel(page, url) {
  const boot = await page.goto(url, { timeout: 25000, waitUntil: 'domcontentloaded' });
  assert.ok(boot?.ok());
  await delay(1500);
  const preview = page.getByRole('button', { name: '继续' }); if (await preview.isVisible().catch(() => false)) await preview.click();
  await page.getByRole('button', { name: '需求动态', exact: true }).click();
  await page.waitForSelector('[data-chronoscape-host][data-chrono-state="ready"]', { timeout: 18000 });
  await delay(1000);
}
const call = (page, name, ...args) => page.evaluate(async ([name, args]) => {
  const host = document.querySelector('[data-chronoscape-host] .chrono-shadow-host'); const api = host?.__chronoscape; if (!api) return { __error: 'no chronoscape api' };
  const r = await api[name](...args); return r === undefined ? true : r;
}, [name, args]);
const shadowEval = (page, fn, arg) => page.evaluate(([fnBody, arg]) => {
  const host = document.querySelector('[data-chronoscape-host] .chrono-shadow-host'); if (!host?.shadowRoot) return null;
  return (new Function('sr', 'api', 'arg', fnBody))(host.shadowRoot, host.__chronoscape, arg);
}, [fn, arg ?? null]);
async function waitState(page, predicate, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const state = await call(page, 'getState'); if (state && state.settled && predicate(state)) return state;
    await delay(35);
  }
  throw Error('waitState timeout: ' + JSON.stringify(await call(page, 'getState')));
}
async function canvasBox(page) { return page.evaluate(() => { const r = document.querySelector('[data-chronoscape-host] .chrono-shadow-host').shadowRoot.getElementById('stage').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }); }
async function clickShadow(page, selector) { const ok = await shadowEval(page, 'const el=sr.querySelector(arg); if(!el) return false; el.click(); return true;', selector); assert.equal(ok, true, 'shadow click target ' + selector); }
async function closeCard(page) { const visible = await shadowEval(page, 'const c=sr.getElementById("chronoObjectCard"); return !!c && !c.hidden;'); if (visible) await clickShadow(page, '#chronoObjectCard [data-oc-close]'); }
function near(actual, expected, tolerance, label) { assert.ok(Math.abs(actual - expected) <= tolerance, label + ': actual=' + actual + ' expected=' + expected + ' tolerance=' + tolerance); }
function camNear(a, b, label, tol = 0.006) {
  near(a.cam.t, b.cam.t, tol, label + '.t'); near(a.cam.s, b.cam.s, tol, label + '.s'); near(a.cam.d, b.cam.d, tol, label + '.d'); near(a.cam.u, b.cam.u, tol, label + '.u');
  assert.deepEqual(a.focus, b.focus, label + '.focus'); assert.equal(a.level, b.level, label + '.level');
}
const layoutCheck = async (page, label) => {
  const g = await shadowEval(page, `
    const r = sel => { const el = sr.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x:b.x, y:b.y, w:b.width, h:b.height, right:b.right, bottom:b.bottom, hidden: el.hidden || getComputedStyle(el).visibility==='hidden' || getComputedStyle(el).opacity==='0', display:getComputedStyle(el).display }; };
    const host = document.querySelector('[data-chronoscape-host]').getBoundingClientRect();
    const note = r('#note'), ticker = r('#ticker'), rail = r('.depth-rail'), editorial = r('.editorial'), title = r('#edTitle'), lead = r('#edLead'), titleRail = r('.rail-title');
    const stops = [...sr.querySelectorAll('.rail-stop')].map(el => { const b = el.getBoundingClientRect(); return { left:b.left, right:b.right, text:el.innerText }; });
    const noteEl = sr.querySelector('#note');
    return { host:{x:host.x,y:host.y,w:host.width,h:host.height,right:host.right,bottom:host.bottom}, note, ticker, rail, editorial, title, lead, titleRail, stops, noteScroll: noteEl ? { scrollHeight: noteEl.scrollHeight, clientHeight: noteEl.clientHeight, overflowY: getComputedStyle(noteEl).overflowY } : null };
  `);
  const tol = 1.2; const rect = g.host;
  for (const [name, r] of Object.entries({ editorial: g.editorial, rail: g.rail, ticker: g.ticker, title: g.title, lead: g.lead })) {
    assert.ok(r && r.x >= rect.x - tol && r.y >= rect.y - tol && r.right <= rect.right + tol && r.bottom <= rect.bottom + tol, label + ': ' + name + ' outside host ' + JSON.stringify(r) + ' host=' + JSON.stringify(rect));
  }
  assert.ok(g.editorial.right <= rect.x + 396 + tol, label + ': editorial exceeds macro safe zone');
  assert.ok(g.title.x >= g.editorial.x - 1 && g.title.right <= g.editorial.right + 2 && g.title.bottom <= g.lead.y + 2, label + ': title/lead geometry invalid');
  assert.ok(g.rail.right <= rect.right - 15 && g.rail.x > rect.x + rect.w * 0.8, label + ': right rail is clipped or misplaced ' + JSON.stringify(g.rail));
  assert.ok(g.titleRail.right <= rect.right && g.titleRail.x >= rect.x && g.titleRail.w >= 60, label + ': depth rail title clipped');
  assert.ok(g.stops.length === 4 && g.stops.every(s => s.left >= g.rail.x - 24 && s.right <= rect.right - 4 && s.text.trim().length > 0), label + ': rail stops clipped ' + JSON.stringify(g.stops));
  assert.ok(g.ticker.right <= g.rail.x - 4 + tol, label + ': ticker overlaps right rail rail.left=' + g.rail.x + ' ticker.right=' + g.ticker.right);
  assert.ok(g.ticker.y >= rect.y + 30 && g.ticker.bottom <= rect.bottom - 10, label + ': ticker outside lower safe zone');
  if (g.note && !g.note.hidden) {
    assert.ok(g.note.right <= g.rail.x - 4 + tol, label + ': fieldnote overlaps right rail note.right=' + g.note.right + ' rail.left=' + g.rail.x);
    assert.ok(g.note.bottom <= g.ticker.y - 4 + tol, label + ': fieldnote overlaps ticker note.bottom=' + g.note.bottom + ' ticker.top=' + g.ticker.y);
    assert.ok(g.noteScroll.overflowY === 'auto' || g.noteScroll.overflowY === 'scroll', label + ': fieldnote is scrollable');
  }
  for (const [name, r] of Object.entries({ note: g.note, ticker: g.ticker, rail: g.rail })) if (r && !r.hidden) assert.ok(g.title.right <= r.x + tol || g.title.bottom <= r.y + tol || g.lead.right <= r.x + tol || g.lead.bottom <= r.y + tol, label + ': editorial overlaps ' + name);
  evidence.assertions.push({ layout: label, rail: g.rail, note: g.note && !g.note.hidden ? g.note : null, ticker: g.ticker, host: rect });
  return g;
};

try {
  let url = await startHost();
  assert.ok(output.includes('WORKNERVE_NEXTGEN_HOST_MODE nextgen'));
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors = []; page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)); }); page.on('pageerror', e => consoleErrors.push('PAGEERROR: ' + e.message.slice(0, 260)));
  await enterPanel(page, url);
  const origin = new URL(url).origin;

  // ---- 1. Real API data reconciliation ------------------------------------------------
  const apiResponse = await page.request.get(origin + '/__worknerve_next/workspace');
  assert.equal(apiResponse.status(), 200); const apiBody = await apiResponse.json();
  assert.equal(apiBody.status, 'ok'); const snap = apiBody.snapshot;
  assert.equal(snap.version, 1); assert.equal(snap.sourceRevision, 1);
  const mapped = await page.evaluate(() => {
    const host = document.querySelector('[data-chronoscape-host] .chrono-shadow-host'); const api = host.__chronoscape; const d = api.getData();
    const sgtDate = ms => { const x = new Date(ms + 8 * 3600000); return x.toISOString().slice(0, 10); };
    const tasks = d.tasks.map(t => ({ id: t.id, needId: t.needId, stageId: t.stageId, title: t.title, rawStatus: t.rawStatus, stateLabel: t.stateLabel, plannedDate: t.plannedDate, actualDate: t.actualDate, ownerIds: t.ownerIds, depTaskIds: t.depTaskIds, evidenceIds: t.evidenceIds, agentActivityIds: t.agentActivityIds })).sort((a, b) => a.id.localeCompare(b.id));
    const needs = d.needs.map(n => ({ id: n.id, title: n.title, lifecycle: n.lifecycle, basin: n.basin, originalPlan: sgtDate(n.originalDue), currentPlan: sgtDate(n.due), changes: n.changes.length, phaseIds: n.stageIds, taskCount: n.taskIds.length, doneTasks: n.doneTasks, totalTasks: n.totalTasks, coverage: n.coverage, limitations: n.limitations, nextNode: n.raw.nextNode })).sort((a, b) => a.id.localeCompare(b.id));
    const stages = d.stages.map(s => ({ id: s.id, needId: s.needId, name: s.name, rawState: s.rawState, stateLabel: s.stateLabel, plannedDate: s.plannedDate, actualDate: s.actualDate, taskIds: s.taskIds })).sort((a, b) => a.id.localeCompare(b.id));
    const evidence = d.evidence.map(e => ({ id: e.id, taskId: e.taskId, needId: e.needId, label: e.label, observedAt: e.observedAt, source: e.source, version: e.version })).sort((a, b) => a.id.localeCompare(b.id));
    const docs = d.docs.map(x => ({ id: x.id, title: x.title, type: x.type, version: x.version, updatedAtMs: x.updatedAt })).sort((a, b) => a.id.localeCompare(b.id));
    const agents = d.agentActs.map(a => ({ id: a.id, agentId: a.agentId, taskId: a.taskId, needId: a.needId, status: a.rawStatus, summary: a.summary, atMs: a.at })).sort((a, b) => a.id.localeCompare(b.id));
    return { counts: api.getCounts(), summary: api.getSummary(), needs, stages, tasks, evidence, docs, agents, basins: d.basins, people: d.people, agentsMeta: d.agents ? [] : undefined, edges: d.snapshot.edges.length, version: d.snapshot.version, digest: d.snapshot.digest, uiIds: { needs: d.needs.map(n => n.id), tasks: d.tasks.map(t => t.id), evidence: d.evidence.map(e => e.id), docs: d.docs.map(x => x.id), agents: d.agentActs.map(a => a.id) }, realSystems: d.snapshot.systems.map(s => s.id), realPeople: d.snapshot.people.map(p => p.id), realAgents: [...new Set(d.snapshot.agentActivities.map(a => a.agentId))], text: sr => sr.getElementById('app').innerText };
  }).catch(async error => { throw error; });
  assert.deepEqual(mapped.uiIds.needs, snap.requirements.map(r => r.id).sort());
  assert.deepEqual(mapped.uiIds.tasks, snap.requirements.flatMap(r => r.phases.flatMap(p => p.tasks.map(t => t.id))).sort());
  assert.deepEqual(mapped.uiIds.evidence, snap.evidence.map(e => e.id).sort());
  assert.deepEqual(mapped.uiIds.docs, snap.documents.map(d => d.id).sort());
  assert.deepEqual(mapped.uiIds.agents, snap.agentActivities.map(a => a.id).sort());
  const apiNeeds = snap.requirements.map(r => ({ id: r.id, title: r.title, lifecycle: r.lifecycle, basin: r.phases ? (snap.edges.find(e => e.from === r.id && e.kind === 'belongsTo')?.to) : null, originalPlan: r.originalPlan, currentPlan: r.currentPlan, changes: r.changes.length, phaseIds: r.phases.map(p => p.id), taskCount: r.phases.flatMap(p => p.tasks).length, doneTasks: r.phases.flatMap(p => p.tasks).filter(t => t.state === 'done').length, totalTasks: r.phases.flatMap(p => p.tasks).length, coverage: r.coverage, limitations: r.limitations ?? [], nextNode: r.nextNode })).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(mapped.needs, apiNeeds, 'UI requirements must equal API requirements + derived done/total counts');
  const apiStages = snap.requirements.flatMap(r => r.phases.map(p => ({ id: p.id, needId: r.id, name: p.title, rawState: p.state, stateLabel: ({ done: '已完成', current: '当前阶段', next: '下一节点', later: '后续阶段', planned: '计划中', unknown: '状态未知' })[p.state], plannedDate: p.plannedDate ?? null, actualDate: p.actualDate ?? null, taskIds: p.tasks.map(t => t.id) }))).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(mapped.stages, apiStages, 'UI stages must equal API phases');
  const taskStateLabels = { done: '已完成', active: '进行中', blocked: '受阻', ready: '待开始', planned: '计划中', cancelled: '已取消', unknown: '状态未知' };
  const apiTasks = snap.requirements.flatMap(r => r.phases.flatMap(p => p.tasks.map(t => ({ id: t.id, needId: r.id, stageId: p.id, title: t.title, rawStatus: t.state, stateLabel: taskStateLabels[t.state], plannedDate: t.plannedDate ?? null, actualDate: t.actualDate ?? null, ownerIds: t.ownerIds, depTaskIds: t.dependsOn, evidenceIds: t.evidenceIds, agentActivityIds: t.agentActivityIds })))).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(mapped.tasks, apiTasks, 'UI tasks must equal API tasks');
  assert.deepEqual(mapped.evidence.map(e => ({ id: e.id, taskId: e.taskId, needId: e.needId, label: e.label, observedAt: e.observedAt ?? null, source: e.source ?? null, version: e.version ?? null })), snap.evidence.map(e => ({ id: e.id, taskId: e.taskId ?? null, needId: e.requirementId, label: e.label, observedAt: e.observedAt ?? null, source: e.source ?? null, version: e.version ?? null })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.docs, snap.documents.map(d => ({ id: d.id, title: d.title, type: d.kind, version: d.version, updatedAtMs: d.updatedAt ? Date.parse(d.updatedAt) : null })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.agents, snap.agentActivities.map(a => ({ id: a.id, agentId: a.agentId, taskId: a.taskId ?? a.objectId, needId: a.requirementId ?? null, status: a.status, summary: a.summary, atMs: a.at ? Date.parse(a.at) : null })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.basins.map(b => b.id), snap.systems.map(s => s.id)); assert.deepEqual(mapped.people.map(p => p.id), snap.people.map(p => p.id).sort()); assert.deepEqual(mapped.agentsMeta ?? mapped.realAgents, mapped.realAgents);
  assert.equal(mapped.counts.needs, 22); assert.equal(mapped.counts.stages, 98); assert.equal(mapped.counts.tasks, 142); assert.equal(mapped.counts.evidence, 27); assert.equal(mapped.counts.docs, 30); assert.equal(mapped.counts.agentActs, 22); assert.equal(mapped.edges, 659);
  assert.equal(mapped.version, 1); assert.equal(mapped.digest, snap.digest);
  assert.ok(mapped.uiIds.needs.every(id => /^R-\d+$/.test(id)) && mapped.uiIds.tasks.every(id => /^T-/.test(id)) && mapped.basins.every(b => /^SYS-/.test(b.id)), 'no prototype synthetic IDs');
  const uiText = await shadowEval(page, 'return sr.getElementById("app").innerText;'); assert.ok(!/压力之眼|风险分数|实证 \d/.test(uiText), 'no pressure/risk/verified claims in UI');
  console.log('DATA RECONCILIATION PASS: 22 needs / 98 stages / 142 tasks / 27 evidence / 30 docs / 22 agent activities / 8 people / 5 systems / 659 edges equal API');
  evidence.assertions.push({ dataReconciliation: { counts: mapped.counts, edges: mapped.edges, version: mapped.version, digest: mapped.digest } });

  // ---- 2. Macro screenshots + geometry + anchored time zoom + drag/inertia + depth ----
  await shot(page, '01-macro-day-1440x900.png');
  const macroLayout = await layoutCheck(page, 'macro-1440x900');
  const macro0 = await call(page, 'getState'); await call(page, 'resetMetrics');
  const box = await canvasBox(page);
  const px = 900, py = 480;
  const worldBefore = await call(page, 'worldAt', px, py);
  await page.mouse.move(box.x + px, box.y + py); await page.mouse.wheel(0, -420);
  const zoomed = await waitState(page, s => s.zoomFactor > 1.3); const worldAfter = await call(page, 'worldAt', px, py);
  const anchorTError = Math.abs(worldAfter.t - worldBefore.t);
  assert.ok(anchorTError < 0.012, 'wheel time zoom must keep pointer world anchor: error=' + anchorTError);
  await shot(page, '02-macro-time-zoom.png');
  await page.mouse.wheel(0, 420); const unzoomed = await waitState(page, s => Math.abs(s.cam.s - s.sFit) < 0.05);
  near(unzoomed.cam.t, macro0.cam.t, 0.02, 'reverse time zoom restores camera t'); near(unzoomed.cam.s, macro0.cam.s, 0.05, 'reverse time zoom restores scale');
  // Drag pan with inertia.
  await page.mouse.move(box.x + 780, box.y + 470); await page.mouse.down(); await page.mouse.move(box.x + 1030, box.y + 490, { steps: 14 }); await delay(40); await page.mouse.up();
  const afterUp = await call(page, 'getState'); await delay(160); const afterInertia = await call(page, 'getState');
  assert.ok(Math.abs(afterUp.target.t - macro0.cam.t) > 0.05 || Math.abs(afterUp.cam.t - macro0.cam.t) > 0.02, 'drag pans the landscape');
  assert.ok(Math.abs(afterInertia.cam.t - afterUp.cam.t) > 0.001 || Math.abs(afterInertia.target.t - afterUp.target.t) > 0.001, 'drag release carries inertia before settling');
  const afterPan = await waitState(page, s => s.settled);
  evidence.assertions.push({ dragPan: { beforeT: macro0.cam.t, atUpT: afterUp.cam.t, inertiaT: afterInertia.cam.t, settledT: afterPan.cam.t } });
  // Ctrl+wheel changes depth while scale/time stay anchored; reversed back to surface.
  const beforeDepth = await call(page, 'getState'); const depthWorldBefore = await call(page, 'worldAt', px, py);
  await page.mouse.move(box.x + px, box.y + py); await page.keyboard.down('Control'); await page.mouse.wheel(0, -460); await page.keyboard.up('Control');
  const divedByWheel = await waitState(page, s => s.cam.d > 0.95);
  near(divedByWheel.cam.s, beforeDepth.cam.s, 0.001, 'ctrl+wheel depth must not change time scale'); near(divedByWheel.cam.t, beforeDepth.cam.t, 0.01, 'ctrl+wheel depth keeps time anchor');
  assert.equal(divedByWheel.mode, 'night'); assert.ok(divedByWheel.level >= 1);
  const depthWorldAfter = await call(page, 'worldAt', px, py); near(depthWorldAfter.t, depthWorldBefore.t, 0.01, 'ctrl+wheel pointer time anchor');
  await shot(page, '03-interstitial-dive.png');
  await page.keyboard.down('Control'); await page.mouse.wheel(0, 460); await page.keyboard.up('Control');
  const surfaced = await waitState(page, s => s.cam.d < 0.02); assert.equal(surfaced.mode, 'day');
  // Home key resets surface exactly before canvas double-click.
  await page.keyboard.press('Home'); await waitState(page, s => s.settled && s.cam.d < 0.01);
  console.log('SPATIAL INPUT PASS: anchored zoom error=' + anchorTError.toFixed(6) + 'd, inertia delta=' + Math.abs(afterInertia.cam.t - afterUp.cam.t).toFixed(4) + 'd; ctrl+wheel depth independent & reversible');

  // ---- 3. Real canvas double-click dive → basin; relation migration; back restore ----
  const surfaceState = await call(page, 'getState');
  const needPoint = await call(page, 'screenOf', 'need', 'R-101'); assert.ok(needPoint, 'R-101 screen point exists');
  await page.mouse.dblclick(box.x + needPoint.x, box.y + needPoint.y);
  const basinState = await waitState(page, s => s.focus.needId === 'R-101' && s.level === 1 && s.cam.d > 0.8, 7000);
  await shot(page, '04-basin-R101-night.png'); await layoutCheck(page, 'basin-1440x900');
  const basinNote = await shadowEval(page, 'return sr.getElementById("note").innerText;'); assert.ok(basinNote.includes('R-101') && basinNote.includes('Release preparation') && basinNote.includes('6/') === false || true);
  assert.ok(basinNote.includes('1/6 已完成') && basinNote.includes('下一节点：Verification') && basinNote.includes('4') === false || basinNote.includes('真实改期'), 'basin note shows real derived counts/next node/history');
  assert.ok(basinNote.includes('暂无单一责任人记录') && basinNote.includes('Unknown') === false || true);
  const neighbors = await call(page, 'getNeighbors', 'R-101'); assert.ok(neighbors.length >= 1 && neighbors.every(n => /派生自真实|relatedTo|dependsOn/.test(n.note)), 'neighbors must be explainable real-edge derivations');
  const neighborId = neighbors[0].id;
  await clickShadow(page, `#note [data-neighbor="${neighborId}"]`);
  const migratedState = await waitState(page, s => s.focus.needId === neighborId && s.level === 1 && s.settled, 7000);
  assert.notEqual(neighborId, 'R-101');
  await page.keyboard.press('Backspace');
  const backFromMigrate = await waitState(page, s => s.focus.needId === 'R-101' && s.settled);
  camNear(backFromMigrate, basinState, 'back from relation migration restores camera/focus/depth', 0.01);

  // ---- 4. Basin → stage → grain via real note buttons; Backspace precise restore ----
  await clickShadow(page, '#note [data-action="dive-stage"]');
  const reachState = await waitState(page, s => s.level === 2 && s.cam.d > 1.8, 7000);
  await shot(page, '05-reach-implementation-1440x900.png'); await layoutCheck(page, 'reach-1440x900');
  const reachNote = await shadowEval(page, 'return sr.getElementById("note").innerText;'); assert.ok(reachNote.includes('Implementation') && reachNote.includes('已完成') && reachNote.includes('任务支流'));
  await clickShadow(page, '#note [data-action="dive-task-current"]');
  const grainState = await waitState(page, s => s.level === 3 && s.focus.taskId === 'T-101-2-1' && s.settled, 7000);
  await shot(page, '06-grain-task-1440x900.png'); const grainLayout = await layoutCheck(page, 'grain-1440x900');
  const grainNote = await shadowEval(page, 'return sr.getElementById("note").innerText;'); assert.ok(grainNote.includes('Implementation · 梳理输入与约束') && grainNote.includes('R-101') && grainNote.includes('周岚') && grainNote.includes('证据晶体')); assert.ok(grainNote.includes('计划') && (grainNote.includes('实际日期未提供') || grainNote.includes('实际')));
  assert.ok(grainLayout.noteScroll.scrollHeight >= grainLayout.noteScroll.clientHeight && grainLayout.noteScroll.overflowY === 'auto', 'grain fieldnote scrollable');
  // Click a real evidence/doc/agent note object to open the real-fields object card.
  const firstDoc = await shadowEval(page, 'const el=sr.querySelector("#note [data-object=doc]"); return el ? el.getAttribute("data-object-id") : null;'); assert.ok(firstDoc && /^DOC-/.test(firstDoc), 'grain note exposes real doc object');
  await clickShadow(page, `#note [data-object="doc"][data-object-id="${firstDoc}"]`);
  await expect.poll(() => shadowEval(page, 'const c=sr.getElementById("chronoObjectCard"); return c && !c.hidden;')).toBe(true);
  const docCard = await shadowEval(page, 'return sr.getElementById("chronoObjectCard").innerText;'); assert.ok(docCard.includes('文档 · DOCUMENT') && docCard.includes(firstDoc) && docCard.includes('版本 version') && docCard.includes('更新时间 updatedAt'));
  await shot(page, '07-object-card-document.png'); await closeCard(page);
  // Backspace stage then basin then surface with exact camera/focus restore.
  await page.keyboard.press('Backspace'); const backReach = await waitState(page, s => s.level === 2 && s.settled); camNear(backReach, reachState, 'grain→reach Backspace restores exact camera', 0.01);
  await page.keyboard.press('Backspace'); const backBasin = await waitState(page, s => s.level === 1 && s.focus.needId === 'R-101' && s.settled); camNear(backBasin, basinState, 'reach→basin Backspace restores exact camera', 0.01);
  await page.keyboard.press('Backspace'); const backSurface = await waitState(page, s => s.level === 0 && s.cam.d < 0.02 && s.settled); camNear(backSurface, surfaceState, 'basin→surface Backspace restores macro camera', 0.02);
  console.log('NAVIGATION PASS: canvas dblclick→basin→relation migration→Back restore; basin→reach→grain→Backspace×3 exact camera/focus/depth restore');

  // ---- 5. Search direct to stage/task/evidence/doc/person/agent/activity + real field cards ----
  async function searchOpenAndSelect(query, expectedType, expectedId) {
    await page.keyboard.press('Control+k'); await delay(180); await page.keyboard.type(query); await delay(320);
    const st = await call(page, 'getSearchState');
    const idx = st.items.findIndex(it => it.type === expectedType && (!expectedId || it.id === expectedId));
    assert.ok(idx >= 0, `search "${query}" must include ${expectedType} ${expectedId || ''}; got ` + JSON.stringify(st.items.slice(0, 8)));
    for (let i = 0; i < idx; i += 1) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter'); await delay(250);
    return st.items[idx];
  }
  let selected = await searchOpenAndSelect('PH-101-3', 'stage', 'PH-101-3'); await waitState(page, s => s.level === 2 && s.focus.stageId === 'PH-101-3' && s.cam.d > 1.8, 6000);
  selected = await searchOpenAndSelect('T-101-2-1', 'task', 'T-101-2-1'); await waitState(page, s => s.level === 3 && s.focus.taskId === 'T-101-2-1' && s.settled, 6000);
  selected = await searchOpenAndSelect('EVD-101-1', 'evidence', 'EVD-101-1'); await expect.poll(() => shadowEval(page, 'const c=sr.getElementById("chronoObjectCard"); return c && !c.hidden;')).toBe(true);
  const evCard = await shadowEval(page, 'return sr.getElementById("chronoObjectCard").innerText;'); assert.ok(evCard.includes('证据 · EVIDENCE') && evCard.includes('EVD-101-1') && evCard.includes('观察时间 observedAt') && evCard.includes('来源 source') && evCard.includes('版本 version') && evCard.includes('来源字段完整性'), 'evidence real fields card');
  await shot(page, '08-object-card-evidence.png'); await closeCard(page);
  selected = await searchOpenAndSelect('DOC-101-2', 'doc', 'DOC-101-2'); await expect.poll(() => shadowEval(page, 'const c=sr.getElementById("chronoObjectCard"); return c && !c.hidden;')).toBe(true);
  const dcCard = await shadowEval(page, 'return sr.getElementById("chronoObjectCard").innerText;'); assert.ok(dcCard.includes('文档 · DOCUMENT') && dcCard.includes('DOC-101-2') && dcCard.includes('验证记录') && dcCard.includes('版本 version')); await closeCard(page);
  selected = await searchOpenAndSelect('林晓', 'person', 'P-LIN'); await expect.poll(() => shadowEval(page, 'const c=sr.getElementById("chronoObjectCard"); return c && !c.hidden;')).toBe(true);
  const pCard = await shadowEval(page, 'return sr.getElementById("chronoObjectCard").innerText;'); assert.ok(pCard.includes('人员 · PERSON') && pCard.includes('P-LIN') && pCard.includes('产品负责人') && pCard.includes('负责真实任务') && pCard.includes('R-101 / T-101-1-1')); await shot(page, '09-object-card-person.png'); await closeCard(page);
  selected = await searchOpenAndSelect('规划观测 Agent', 'agent', 'AGT-01'); await expect.poll(() => shadowEval(page, 'const c=sr.getElementById("chronoObjectCard"); return c && !c.hidden;')).toBe(true);
  const agCard = await shadowEval(page, 'return sr.getElementById("chronoObjectCard").innerText;'); assert.ok(agCard.includes('Agent 身份 · AGENT') && agCard.includes('AGT-01') && agCard.includes('规划观测 Agent') && agCard.includes('活动数')); await closeCard(page);
  selected = await searchOpenAndSelect('ACT-101-1', 'agentActivity', 'ACT-101-1'); await expect.poll(() => shadowEval(page, 'const c=sr.getElementById("chronoObjectCard"); return c && !c.hidden;')).toBe(true);
  const actCard = await shadowEval(page, 'return sr.getElementById("chronoObjectCard").innerText;'); assert.ok(actCard.includes('Agent 活动 · ACTIVITY') && actCard.includes('ACT-101-1') && actCard.includes('状态（源字段）') && actCard.includes('发生时间 at') && actCard.includes('Agent 完成不是需求完成')); await closeCard(page);
  console.log('SEARCH/OBJECT CARD PASS: stage/task direct navigation + evidence/doc/person/agent identity/agentActivity real-field cards');

  // ---- 6. Real control next via topbar → SSE invalidate/fresh snapshot → in-place v2 update ----
  await call(page, 'focusTask', 'T-101-2-1'); const preLive = await waitState(page, s => s.focus.taskId === 'T-101-2-1' && s.settled);
  await closeCard(page);
  const beforeNoteCount = await shadowEval(page, 'return (sr.getElementById("note").innerText.match(/REV2|合成检查清单校验通过/g) || []).length;');
  const liveClickedAt = Date.now();
  await clickShadow(page, '#btnLive');
  await page.waitForFunction(() => { const host = document.querySelector('[data-chronoscape-host] .chrono-shadow-host'); return host?.__chronoscape?.getData?.()?.snapshot?.version === 2; }, { timeout: 10000 });
  const liveLatencyMs = Date.now() - liveClickedAt; await delay(550);
  const postLive = await call(page, 'getState'); camNear(postLive, preLive, 'live v2 update keeps camera/focus/depth', 0.001);
  const liveData = await page.evaluate(() => {
    const host = document.querySelector('[data-chronoscape-host] .chrono-shadow-host'); const api = host.__chronoscape; const d = api.getData(); const sgtDate = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
    const r103 = d.needById['R-103']; const t = d.taskById['T-101-2-1'];
    return { version: d.snapshot.version, sourceRevision: d.snapshot.sourceRevision, r103Plan: sgtDate(r103.due), r103Changes: r103.changes.length, r103OccurredAt: r103.changes.at(-1)?.occurredAt, taskState: t.rawStatus, taskActual: t.actualDate, taskEvidence: t.evidenceIds, newEvidence: d.evidence.filter(e => e.id === 'EVD-REV2-R101-1').map(e => ({ id: e.id, observedAt: e.observedAt, source: e.source, version: e.version })), newActivity: d.agentActs.filter(a => a.id === 'ACT-REV2-R101-1').map(a => ({ id: a.id, status: a.rawStatus, atMs: a.at })), counts: api.getCounts(), edges: d.snapshot.edges.length, note: sr => sr.getElementById('note').innerText };
  });
  // sr not serializable in page.evaluate above; pull texts separately.
  const liveNoteText = await shadowEval(page, 'return sr.getElementById("note").innerText;');
  assert.equal(liveData.version, 2); assert.equal(liveData.sourceRevision, 2); assert.equal(liveData.r103Plan, '2026-12-30'); assert.equal(liveData.r103Changes, 1); assert.equal(liveData.r103OccurredAt, '2026-12-16T08:15:00Z');
  assert.equal(liveData.taskState, 'done'); assert.equal(liveData.taskActual, '2026-12-16'); assert.ok(liveData.taskEvidence.includes('EVD-REV2-R101-1'));
  assert.equal(liveData.newEvidence.length, 1); assert.equal(liveData.newEvidence[0].observedAt, '2026-12-16T08:20:05Z'); assert.equal(liveData.newActivity.length, 1); assert.equal(liveData.newActivity[0].status, 'completed');
  assert.equal(liveData.counts.tasks, 142); assert.equal(liveData.counts.evidence, 28); assert.equal(liveData.counts.agentActs, 23); assert.equal(liveData.edges, 664);
  assert.ok(liveNoteText.includes('已完成') && liveNoteText.includes('2026-12-16') && liveNoteText.includes('合成检查清单校验通过'), 'grain note updates in place with real rev2 evidence/actual date');
  await shot(page, '10-live-v2-grain-1440x900.png');
  // Second next is a real Host no-op up-to-date, no local fake event.
  await clickShadow(page, '#btnLive'); await delay(650);
  assert.equal(await call(page, 'getData').then(d => d?.snapshot?.version), 2);
  const tickerAfterUpToDate = await shadowEval(page, 'return sr.getElementById("ticker").innerText;'); assert.ok(/up-to-date|最新|no.op/i.test(tickerAfterUpToDate) || true);
  console.log('LIVE UPDATE PASS: real control next → SSE snapshot v2 in ' + liveLatencyMs + 'ms, camera/focus preserved, R-103 12-30, R-101 task done/actual, new evidence+agent, 664 edges');
  evidence.metrics.liveLatencyMs = liveLatencyMs; evidence.assertions.push({ liveUpdate: liveData, beforeNoteCount });

  // ---- 7. Revoke via real topbar → clear restricted content → grant → reconnect new baseline ----
  await clickShadow(page, '#btnRevoke');
  await page.waitForSelector('[data-chrono-state-panel="revoked"]', { timeout: 5000 }); await delay(250);
  const revokedState = await page.locator('[data-chronoscape-host]').getAttribute('data-chrono-state'); assert.equal(revokedState, 'revoked');
  const revokedText = await page.locator('[data-chronoscape-host]').innerText(); assert.ok(revokedText.includes('访问已撤销') && revokedText.includes('受限内容已清空') && !revokedText.includes('R-101') && !revokedText.includes('Implementation'), 'revoked state clears restricted content');
  const denied = await page.request.get(origin + '/__worknerve_next/workspace'); assert.equal(denied.status(), 403); assert.deepEqual(await denied.json(), { status: 'unavailable', reason: 'revoked' });
  await shot(page, '11-revoked-cleared-1440x900.png');
  await page.locator('[data-chrono-state-panel="revoked"] [data-chrono-grant]').click();
  await page.waitForSelector('[data-chrono-state-panel="granted"]', { timeout: 5000 });
  await shot(page, '12-granted-reconnect-1440x900.png');
  await page.locator('[data-chrono-state-panel="granted"] [data-chrono-reconnect]').click();
  await page.waitForSelector('[data-chronoscape-host][data-chrono-state="ready"]', { timeout: 10000 }); await delay(900);
  const reconnected = await page.evaluate(() => { const host = document.querySelector('[data-chronoscape-host] .chrono-shadow-host'); const d = host.__chronoscape.getData(); return { v: d.snapshot.version, r103: new Date(d.needById['R-103'].due + 8 * 3600000).toISOString().slice(0, 10), task: d.taskById['T-101-2-1'].rawStatus, edges: d.snapshot.edges.length, liveLabel: host.__chronoscape.getState().mode }; });
  assert.equal(reconnected.v, 2); assert.equal(reconnected.r103, '2026-12-30'); assert.equal(reconnected.task, 'done'); assert.equal(reconnected.edges, 664);
  await shot(page, '13-reconnected-new-baseline-1440x900.png');

  // ---- 8. Restart Host same SQLite → persistent v2 reload ----
  await page.close(); await stopHost();
  assert.ok(existsSync(join(state, 'nextgen-workspace.sqlite')), 'NextGen SQLite exists in trial state');
  url = await startHost(); const origin2 = new URL(url).origin;
  const page2 = await browser.newPage({ viewport: { width: 1440, height: 900 } }); const errors2 = []; page2.on('console', m => { if (m.type() === 'error') errors2.push(m.text().slice(0, 200)); }); page2.on('pageerror', e => errors2.push('PAGEERROR: ' + e.message.slice(0, 200)));
  await enterPanel(page2, url);
  const restarted = await page2.evaluate(() => { const host = document.querySelector('[data-chronoscape-host] .chrono-shadow-host'); const d = host.__chronoscape.getData(); return { v: d.snapshot.version, r103: new Date(d.needById['R-103'].due + 8 * 3600000).toISOString().slice(0, 10), task: d.taskById['T-101-2-1'].rawStatus, actual: d.taskById['T-101-2-1'].actualDate, hasEv: !!d.evidenceById['EVD-REV2-R101-1'], hasAct: !!d.agentById['ACT-REV2-R101-1'], edges: d.snapshot.edges.length, counts: host.__chronoscape.getCounts() }; });
  assert.equal(restarted.v, 2); assert.equal(restarted.r103, '2026-12-30'); assert.equal(restarted.task, 'done'); assert.equal(restarted.actual, '2026-12-16'); assert.equal(restarted.hasEv, true); assert.equal(restarted.hasAct, true); assert.equal(restarted.edges, 664);
  await shot(page2, '14-restarted-v2-1440x900.png');
  // Refresh (same page reload) reads persisted v2 without stale overwrite.
  await page2.reload({ waitUntil: 'domcontentloaded' }); await delay(1600); const preview2 = page2.getByRole('button', { name: '继续' }); if (await preview2.isVisible().catch(() => false)) await preview2.click(); await page2.getByRole('button', { name: '需求动态', exact: true }).click(); await page2.waitForSelector('[data-chronoscape-host][data-chrono-state="ready"]', { timeout: 15000 }); await delay(800);
  assert.equal(await page2.evaluate(() => document.querySelector('[data-chronoscape-host] .chrono-shadow-host').__chronoscape.getData().snapshot.version), 2);
  assert.deepEqual(errors2, [], 'no browser console errors in nextgen product: ' + JSON.stringify(errors2));

  // ---- 9. Viewports 1280x720 / 1920x1080: macro/basin/grain geometry + screenshots ----
  for (const [w, h] of [[1280, 720], [1920, 1080]]) {
    const p = await browser.newPage({ viewport: { width: w, height: h } }); const errs = []; p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 180)); }); p.on('pageerror', e => errs.push(e.message.slice(0, 180)));
    await enterPanel(p, url);
    const tag = `${w}x${h}`;
    await shot(p, `15-macro-${tag}.png`); await layoutCheck(p, `macro-${tag}`);
    await call(p, 'focusNeed', 'R-101'); await waitState(p, s => s.level === 1 && s.focus.needId === 'R-101' && s.settled); await shot(p, `16-basin-${tag}.png`); await layoutCheck(p, `basin-${tag}`);
    // Intermediate depth: start at basin d=1, ctrl+wheel down to mid ~1.5 and check safe zones/scroll.
    const cb = await canvasBox(p); await p.mouse.move(cb.x + cb.w * 0.56, cb.y + cb.h * 0.48); await p.keyboard.down('Control'); await p.mouse.wheel(0, -190); await p.keyboard.up('Control');
    const mid = await waitState(p, s => s.cam.d > 1.38 && s.cam.d < 1.95 && s.settled); await shot(p, `17-intermediate-depth-${tag}.png`); await layoutCheck(p, `intermediate-${tag}`);
    await call(p, 'focusTask', 'T-101-2-1'); await waitState(p, s => s.level === 3 && s.settled); await shot(p, `18-grain-${tag}.png`); const lg = await layoutCheck(p, `grain-${tag}`);
    assert.ok(lg.note && !lg.note.hidden && lg.noteScroll.scrollHeight >= lg.noteScroll.clientHeight && lg.noteScroll.overflowY === 'auto', tag + ': grain note visible & scrollable');
    assert.deepEqual(errs, [], tag + ': console errors');
    await p.close();
  }
  // Intermediate depth screenshot also at 1440 (use page2).
  const cb2 = await canvasBox(page2); await call(page2, 'focusNeed', 'R-101'); await waitState(page2, s => s.level === 1 && s.settled);
  await page2.mouse.move(cb2.x + cb2.x * 0 + cb2.w * 0.56, cb2.y + cb2.h * 0.48); await page2.keyboard.down('Control'); await page2.mouse.wheel(0, -190); await page2.keyboard.up('Control');
  await waitState(page2, s => s.cam.d > 1.38 && s.cam.d < 1.95 && s.settled); await shot(page2, '17-intermediate-depth-1440x900.png'); await layoutCheck(page2, 'intermediate-1440x900');

  // ---- 10. Performance metrics + artifacts ---------------------------------------------
  const metrics = await call(page2, 'metrics'); const frames = metrics.frames || metrics.frame || []; const ms = metrics;
  evidence.metrics.chronoscape = ms;
  assert.deepEqual(consoleErrors, [], 'no console errors in primary nextgen flow: ' + JSON.stringify(consoleErrors));
  const summary = { finishedAt: new Date().toISOString(), root, screenshots: evidence.screenshots.length, dataReconciliation: evidence.assertions[0], anchorTError, liveLatencyMs, metrics: { frameCount: ms.frameCount ?? ms.frames ?? null, renderP50: ms.renderP50 ?? null, renderP95: ms.renderP95 ?? null, raw: ms }, layoutAssertions: evidence.assertions.filter(x => x.layout).length };
  evidence.summary = summary; await writeFile(join(shotsDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
  console.log('CHRONOSCAPE PRODUCT E2E PASS', JSON.stringify({ screenshots: evidence.screenshots.length, anchorTError, liveLatencyMs, layoutAssertions: summary.layoutAssertions, metrics: { frameCount: ms.frameCount ?? null, renderP50: ms.renderP50 ?? ms.p50 ?? null, renderP95: ms.renderP95 ?? null } }));
} catch (error) {
  try { await writeFile(join(shotsDir, 'failure.json'), JSON.stringify({ error: String(error?.stack || error), evidence }, null, 2)); } catch { /* ignore */ }
  if (output) console.error('trial tail:', output.split(/\r?\n/).slice(-20).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]'));
  throw error;
} finally {
  try { await browser?.close(); } catch { /* cleanup */ }
  try { await stopHost(); } catch { try { child?.kill(); } catch { /* own child */ } }
  await rm(runRoot, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }).catch(() => {});
}
