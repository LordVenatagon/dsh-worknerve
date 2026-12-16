import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

// Real installed DSH Web + isolated trial profile (default NextGen mode) E2E for
// the realistic WorkNerve delivery-desk workspace. Verifies real API data
// reconciliation, anchored time precision vs independent semantic depth, drag
// inertia / exact return, real relation migration, search real-object cards,
// live control/SSE in-place update, revoke/grant/reconnect, restart persistence,
// and three-viewport geometry of the dark professional product surface.
const root = fileURLToPath(new URL('../../', import.meta.url));
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (!desktopRoot || process.platform !== 'win32') throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
assert.ok(existsSync(join(desktopRoot, 'DeepSeek Harness.exe')));
const shotsDir = join(root, '.nx', 'workspace'); await mkdir(shotsDir, { recursive: true });
const runRoot = await mkdtemp(join(await realpath(join(root, '.nx')), 'workspace-run-')); const state = join(runRoot, 'state');
let browser; let child; let exited; let output = '';
const evidence = { startedAt: new Date().toISOString(), screenshots: [], geometry: [], assertions: [], metrics: {} };
const shot = async (page, name) => { await delay(220); const path = join(shotsDir, name); await page.screenshot({ path }); evidence.screenshots.push(path); };
function startHost() {
  const env = { ...process.env, WORKNERVE_DSH_DESKTOP_ROOT: desktopRoot, WORKNERVE_DSH_WORKBENCH_TRACE: '1' };
  delete env.WORKNERVE_DSH_WORKBENCH_MODE; delete env.WORKNERVE_DSH_NEXTGEN_DB; delete env.WORKNERVE_DSH_WORKBENCH_DB;
  output = ''; child = spawn(process.execPath, [join(root, 'scripts/trial-dsh-workbench.mjs'), '--state', state], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
  let err = ''; child.stderr.setEncoding('utf8').on('data', d => { err += d; }); exited = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('trial timeout: ' + err.slice(-400))), 45000);
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; const m = output.match(/^WorkNerve 试用 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)/m); if (m) { clearTimeout(timer); resolve(m[1]); } });
    child.once('exit', code => { if (!output.includes('WorkNerve 试用 URL:')) { clearTimeout(timer); reject(Error('trial exited ' + code + ': ' + err.slice(-400))); } });
  });
}
async function stopHost() { if (!child) return; if (child.exitCode === null && child.signalCode === null) child.stdin.write('q\n'); const result = await Promise.race([exited, delay(14000, null, { ref: false })]); if (!result) { child.kill(); throw Error('trial did not stop'); } assert.equal(result.code, 0); child = undefined; }
async function enterPanel(page, url) {
  const boot = await page.goto(url, { timeout: 25000, waitUntil: 'domcontentloaded' }); assert.ok(boot?.ok()); await delay(1500);
  const preview = page.getByRole('button', { name: '继续' }); if (await preview.isVisible().catch(() => false)) await preview.click();
  await page.getByRole('button', { name: '需求动态', exact: true }).click(); await page.waitForSelector('[data-wn-app]', { timeout: 18000 }); await delay(900);
}
const getState = page => page.evaluate(() => { const el = document.querySelector('[data-wn-app]'); const s = el?.__wnw?.getState?.(); return s ? { camera: s.camera, focus: s.focus, selected: s.selected, level: Math.round(s.camera.depth) } : null; });
async function waitState(page, predicate, timeout = 6000) { const start = Date.now(); while (Date.now() - start < timeout) { const s = await getState(page); if (s && predicate(s)) return s; await delay(40); } throw Error('waitState timeout: ' + JSON.stringify(await getState(page))); }
function near(actual, expected, tolerance, label) { assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: actual=${actual} expected=${expected} tol=${tolerance}`); }
function camNear(a, b, label, tol = 0.006) { near(a.camera.centerMs, b.camera.centerMs, tol, label + '.centerMs'); near(a.camera.msPerPx, b.camera.msPerPx, tol, label + '.msPerPx'); near(a.camera.depth, b.camera.depth, tol, label + '.depth'); assert.deepEqual(a.focus, b.focus, label + '.focus'); }
async function clickShadow(page, selector) { await page.locator(selector).click(); }
const layout = page => page.evaluate(() => {
  const q = s => document.querySelector(s); const r = s => { const el = q(s); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom, hidden: el.hidden || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden' }; };
  const all = s => [...document.querySelectorAll(s)].map(el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom, text: el.innerText.slice(0, 80), id: el.getAttribute('data-wn-phase') || el.getAttribute('id') || el.getAttribute('data-wn-row') || el.getAttribute('data-obj') || '' }; });
  return { vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, docH: document.documentElement.scrollHeight, root: r('.wnw-root'), top: r('.wnw-top'), sub: r('.wnw-sub'), rail: r('.wnw-rail'), surface: r('.wnw-surface'), footer: r('.wnw-footbar'), gutter: r('.wnw-gutter'), timeline: r('.wnw-timeline'), rows: all('.wnw-prog-row'), bars: all('.wnw-bar'), labels: all('.wnw-bar-label'), slips: all('.wnw-slip'), summary: r('.wnw-summary'), phaseMap: r('.wnw-phase-map'), phases: all('.wnw-phase-block'), tasksTable: r('.wnw-tasks'), taskRows: all('.wnw-task-row'), deepCols: all('.wnw-deep-col'), inspector: r('#wnw-inspector'), railBtns: all('.wnw-rail .rbtn'), footerText: q('.wnw-footbar')?.innerText || '', topScroll: q('.wnw-top') ? { sw: q('.wnw-top').scrollWidth, cw: q('.wnw-top').clientWidth } : null, subScroll: q('.wnw-sub') ? { sw: q('.wnw-sub').scrollWidth, cw: q('.wnw-sub').clientWidth } : null };
});
function inside(inner, outer, label, tol = 1.5) { assert.ok(inner && outer, label + ': missing rect'); assert.ok(inner.x >= outer.x - tol && inner.y >= outer.y - tol && inner.right <= outer.right + tol && inner.bottom <= outer.bottom + tol, `${label}: [${inner.x.toFixed(1)},${inner.y.toFixed(1)}..${inner.right.toFixed(1)},${inner.bottom.toFixed(1)}] outside [${outer.x.toFixed(1)},${outer.y.toFixed(1)}..${outer.right.toFixed(1)},${outer.bottom.toFixed(1)}]`); }
async function checkMacroLayout(page, tag) {
  const g = await layout(page);
  assert.equal(g.docW, g.vw, tag + ': no horizontal document overflow'); assert.equal(g.docH, g.vh, tag + ': no vertical document overflow');
  inside(g.top, g.root, tag + ' topbar'); inside(g.sub, g.root, tag + ' subbar'); inside(g.rail, g.root, tag + ' rail'); inside(g.surface, g.root, tag + ' surface'); inside(g.footer, g.root, tag + ' footer');
  assert.ok(g.surface.y >= g.sub.bottom - 1 && g.surface.bottom <= g.footer.y + 1, tag + ': surface between subbar and footer');
  inside(g.gutter, g.surface, tag + ' gutter'); inside(g.timeline, g.surface, tag + ' timeline');
  assert.equal(g.rows.length, 22, tag + ': 22 real requirement rows'); assert.equal(g.bars.length, 22, tag + ': 22 real timeline bars');
  for (const row of g.rows) inside(row, g.gutter, tag + ' requirement row ' + row.id, 1);
  for (const bar of g.bars) { assert.ok(bar.x >= g.timeline.x - 2 && bar.right <= g.timeline.right + 2, tag + ': bar within timeline ' + JSON.stringify(bar)); assert.ok(bar.y >= g.timeline.y && bar.bottom <= g.footer.y, tag + ': bar within vertical surface'); }
  for (const lab of g.labels) { assert.ok(lab.x >= g.root.x - 1 && lab.right <= g.root.right + 1, tag + ': label within root horizontally ' + JSON.stringify(lab)); assert.ok(lab.y >= g.surface.y - 1 && lab.bottom <= g.footer.y + 1, tag + ': label within surface vertically'); }
  for (const slip of g.slips) assert.ok(slip.bottom <= g.footer.y && slip.right <= g.timeline.right + 2, tag + ': slip extension visible');
  assert.ok(g.topScroll.sw <= g.topScroll.cw + 1, tag + ': topbar has no horizontal clipping ' + JSON.stringify(g.topScroll));
  assert.ok(g.subScroll.sw <= g.subScroll.cw + 1, tag + ': subbar has no horizontal clipping ' + JSON.stringify(g.subScroll));
  assert.ok(g.footerText.includes('时间精度') && g.footerText.includes('SGT') && /深度 0[0-2]/.test(g.footerText), tag + ': footer readouts complete');
  evidence.geometry.push({ tag, macro: { root: g.root, surface: g.surface, rail: g.rail, footer: g.footer, timeline: g.timeline } });
  return g;
}
async function checkDeeperLayout(page, tag) {
  const g = await layout(page);
  assert.equal(g.docW, g.vw, tag + ': no horizontal doc overflow'); assert.equal(g.docH, g.vh, tag + ': no vertical doc overflow');
  inside(g.surface, g.root, tag + ' surface'); assert.ok(g.surface.bottom <= g.footer.y + 1, tag + ': surface clears footer');
  if (g.summary && g.phaseMap) { inside(g.summary, g.surface, tag + ' summary'); inside(g.phaseMap, g.surface, tag + ' phase map'); assert.ok(g.summary.right <= g.phaseMap.x + 1 || g.phaseMap.x >= g.summary.right - 1, tag + ': summary and phase map do not overlap'); for (const p of g.phases) inside(p, g.phaseMap, tag + ' phase block ' + p.id, 2); for (let i = 0; i < g.phases.length; i++) for (let j = i + 1; j < g.phases.length; j++) { const a = g.phases[i], b = g.phases[j]; assert.ok(a.right <= b.x + 1 || b.right <= a.x + 1 || a.bottom <= b.y + 1 || b.bottom <= a.y + 1, tag + ': phase blocks do not overlap ' + a.id + '/' + b.id); } }
  if (g.tasksTable) inside(g.tasksTable, g.surface, tag + ' tasks table');
  if (g.deepCols.length) for (const c of g.deepCols) inside(c, g.surface, tag + ' deep column');
  if (g.inspector && !g.inspector.hidden) inside(g.inspector, g.root, tag + ' inspector');
  evidence.geometry.push({ tag, deeper: { summary: g.summary, phaseMap: g.phaseMap, phases: g.phases?.length, deepCols: g.deepCols.length, inspector: g.inspector } });
  return g;
}

try {
  let url = await startHost(); assert.ok(output.includes('WORKNERVE_NEXTGEN_HOST_MODE nextgen'));
  browser = await chromium.launch({ channel: 'chrome' }); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text().slice(0, 240)); }); page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 260)));
  await enterPanel(page, url); const origin = new URL(url).origin;

  // ---- 1. API ↔ UI reconciliation -----------------------------------------------------------
  const apiRes = await page.request.get(origin + '/__worknerve_next/workspace'); assert.equal(apiRes.status(), 200); const snap = (await apiRes.json()).snapshot; assert.equal(snap.version, 1);
  const mapped = await page.evaluate(() => {
    const v = document.querySelector('[data-wn-app]').__wnw.getView();
    const sgtDate = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
    return {
      stats: v.stats, version: v.version, digest: v.digest,
      requirements: v.requirements.map(r => ({ id: r.id, title: r.title, lifecycle: r.lifecycle, originalPlan: r.originalPlan, currentPlan: r.currentPlan, changes: r.changes.length, systemId: r.systemId, phaseIds: r.phaseIds, taskIds: r.taskIds, doneTasks: r.derivedDoneTasks, totalTasks: r.derivedTotalTasks, coverage: r.coverage, limitations: r.limitations, nextNode: r.nextNode, dueMs: sgtDate(r.dueMs), originalMs: sgtDate(r.originalMs) })).sort((a, b) => a.id.localeCompare(b.id)),
      phases: v.phases.map(p => ({ id: p.id, requirementId: p.requirementId, title: p.title, kind: p.kind, state: p.state, plannedDate: p.plannedDate, actualDate: p.actualDate, taskIds: p.taskIds })).sort((a, b) => a.id.localeCompare(b.id)),
      tasks: v.tasks.map(t => ({ id: t.id, requirementId: t.requirementId, phaseId: t.phaseId, title: t.title, state: t.state, plannedDate: t.plannedDate, actualDate: t.actualDate, ownerIds: t.ownerIds, dependsOn: t.dependsOn, documentIds: t.documentIds, evidenceIds: t.evidenceIds, activityIds: t.activityIds })).sort((a, b) => a.id.localeCompare(b.id)),
      evidence: v.evidence.map(e => ({ id: e.id, requirementId: e.requirementId, taskId: e.taskId, nodeId: e.nodeId, label: e.label, observedAt: e.observedAt, source: e.source, version: e.version, provenance: e.provenance })).sort((a, b) => a.id.localeCompare(b.id)),
      documents: v.documents.map(d => ({ id: d.id, title: d.title, kind: d.kind, version: d.version, updatedAt: d.updatedAt, links: d.links })).sort((a, b) => a.id.localeCompare(b.id)),
      people: v.people.map(p => ({ id: p.id, name: p.name, role: p.role, title: p.title, team: p.team })).sort((a, b) => a.id.localeCompare(b.id)),
      systems: v.systems.map(s => ({ id: s.id, name: s.name, kind: s.kind })).sort((a, b) => a.id.localeCompare(b.id)),
      events: v.events.map(e => ({ id: e.id, type: e.type, label: e.label, at: e.at, requirementId: e.requirementId, objectId: e.objectId })).sort((a, b) => a.id.localeCompare(b.id)),
      activities: v.agentActivities.map(a => ({ id: a.id, agentId: a.agentId, agentName: a.agentName, activity: a.activity, status: a.status, at: a.at, requirementId: a.requirementId, objectId: a.objectId, summary: a.summary })).sort((a, b) => a.id.localeCompare(b.id)),
      edges: v.rawEdges.length, searchTypes: [...new Set(v.search.map(x => x.type))].sort(), text: document.querySelector('[data-wn-app]').innerText
    };
  });
  assert.equal(mapped.version, snap.version); assert.equal(mapped.digest, snap.digest); assert.equal(mapped.stats.requirements, 22); assert.equal(mapped.stats.phases, 98); assert.equal(mapped.stats.tasks, 142); assert.equal(mapped.stats.evidence, 27); assert.equal(mapped.stats.documents, 30); assert.equal(mapped.stats.people, 8); assert.equal(mapped.stats.systems, 5); assert.equal(mapped.stats.events, 22); assert.equal(mapped.stats.agentActivities, 22); assert.equal(mapped.edges, 659);
  assert.equal(mapped.requirements.length, 22); assert.deepEqual(mapped.requirements.map(r => r.id), snap.requirements.map(r => r.id).sort());
  for (const ui of mapped.requirements) { const api = snap.requirements.find(r => r.id === ui.id); assert.ok(api, 'api requirement ' + ui.id); assert.equal(ui.title, api.title); assert.equal(ui.lifecycle, api.lifecycle); assert.equal(ui.originalPlan, api.originalPlan); assert.equal(ui.currentPlan, api.currentPlan); assert.equal(ui.changes, api.changes.length); assert.equal(ui.originalMs, api.originalPlan); assert.equal(ui.dueMs, api.currentPlan); assert.deepEqual(ui.phaseIds, api.phases.map(p => p.id)); assert.deepEqual(ui.taskIds, api.phases.flatMap(p => p.tasks.map(t => t.id))); assert.equal(ui.totalTasks, ui.taskIds.length); assert.equal(ui.doneTasks, api.phases.flatMap(p => p.tasks).filter(t => t.state === 'done').length); assert.equal(ui.coverage, api.coverage); assert.deepEqual(ui.limitations, api.limitations ?? []); assert.deepEqual(ui.nextNode, api.nextNode ?? null); }
  const apiPhases = snap.requirements.flatMap(r => r.phases.map(p => ({ id: p.id, requirementId: r.id, title: p.title, kind: p.kind, state: p.state, plannedDate: p.plannedDate ?? null, actualDate: p.actualDate ?? null, taskIds: p.tasks.map(t => t.id) }))).sort((a, b) => a.id.localeCompare(b.id)); assert.deepEqual(mapped.phases, apiPhases);
  const apiTasks = snap.requirements.flatMap(r => r.phases.flatMap(p => p.tasks.map(t => ({ id: t.id, requirementId: r.id, phaseId: p.id, title: t.title, state: t.state, plannedDate: t.plannedDate ?? null, actualDate: t.actualDate ?? null, ownerIds: t.ownerIds, dependsOn: t.dependsOn, documentIds: t.relatedDocumentIds, evidenceIds: t.evidenceIds, activityIds: t.agentActivityIds })))).sort((a, b) => a.id.localeCompare(b.id)); assert.deepEqual(mapped.tasks, apiTasks);
  assert.deepEqual(mapped.evidence.map(e => ({ id: e.id, requirementId: e.requirementId, taskId: e.taskId, nodeId: e.nodeId, label: e.label, observedAt: e.observedAt, source: e.source, version: e.version })), snap.evidence.map(e => ({ id: e.id, requirementId: e.requirementId, taskId: e.taskId ?? null, nodeId: e.nodeId ?? null, label: e.label, observedAt: e.observedAt ?? null, source: e.source ?? null, version: e.version ?? null })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.documents, snap.documents.map(d => ({ id: d.id, title: d.title, kind: d.kind, version: d.version, updatedAt: d.updatedAt ?? null, links: d.links ?? [] })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.people, snap.people.map(p => ({ id: p.id, name: p.name, role: p.role, title: p.title, team: p.team ?? null })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.systems, snap.systems.map(s => ({ id: s.id, name: s.name, kind: s.kind })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.events, snap.events.map(e => ({ id: e.id, type: e.type, label: e.label, at: e.at ?? null, requirementId: e.requirementId ?? null, objectId: e.objectId ?? null })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.activities, snap.agentActivities.map(a => ({ id: a.id, agentId: a.agentId, agentName: a.agentName, activity: a.activity, status: a.status, at: a.at ?? null, requirementId: a.requirementId ?? null, objectId: a.objectId ?? null, summary: a.summary })).sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mapped.searchTypes, ['agent', 'agentActivity', 'document', 'event', 'evidence', 'person', 'phase', 'requirement', 'system', 'task']);
  assert.ok(mapped.requirements.every(r => /^R-\d+$/.test(r.id)) && mapped.phases.every(p => /^PH-/.test(p.id)) && mapped.tasks.every(t => /^T-/.test(t.id)), 'real ID namespaces only');
  assert.ok(!/压力之眼|风险分数|实证|天象|流域|河谷|潮汐报|潜深仪|寻脉|星域|指挥厅/.test(mapped.text), 'no fantasy vocabulary in product shell');
  console.log('DATA RECONCILIATION PASS: all 22 requirements / 98 phases / 142 tasks / 27 evidence / 30 documents / 8 people / 5 systems / 22 events / 22 agent activities equal API; 659 real edges; 10 searchable object kinds');
  evidence.assertions.push({ dataReconciliation: { stats: mapped.stats, edges: mapped.edges, version: mapped.version, digest: mapped.digest } });

  // ---- 2. Macro screenshots/geometry + anchored time zoom + independent depth + drag inertia ----
  await shot(page, '01-macro-1440x900.png'); await checkMacroLayout(page, 'macro-1440x900');
  const initial = await getState(page); const timelineRect = await page.evaluate(() => { const r = document.querySelector('.wnw-timeline').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const px = 620, py = Math.min(360, timelineRect.h * 0.5); const worldBefore = initial.camera.centerMs + (px - timelineRect.w / 2) * initial.camera.msPerPx;
  await page.mouse.move(timelineRect.x + px, timelineRect.y + py); await page.keyboard.down('Control'); await page.mouse.wheel(0, -380); await page.keyboard.up('Control'); await delay(380); const zoomed = await getState(page); const worldAfter = zoomed.camera.centerMs + (px - timelineRect.w / 2) * zoomed.camera.msPerPx; const anchorError = Math.abs(worldAfter - worldBefore);
  assert.ok(zoomed.camera.msPerPx < initial.camera.msPerPx * 0.8, 'Ctrl+wheel zooms time in'); assert.ok(anchorError < 5000, 'pointer time anchor preserved: errorMs=' + anchorError);
  await shot(page, '02-macro-time-zoomed-1440x900.png');
  await page.keyboard.down('Control'); await page.mouse.wheel(0, 380); await page.keyboard.up('Control'); await delay(380); const unzoomed = await getState(page); near(unzoomed.camera.msPerPx, initial.camera.msPerPx, 1, 'reverse time zoom restores precision'); near(unzoomed.camera.centerMs, initial.camera.centerMs, 10, 'reverse time zoom restores center');
  // Ordinary wheel pans time only; it must not change time precision or depth.
  const beforePlain = await getState(page); await page.mouse.wheel(0, 150); await delay(400); const afterPlain = await getState(page); near(afterPlain.camera.msPerPx, beforePlain.camera.msPerPx, 0.01, 'plain wheel keeps time precision'); assert.ok(Math.abs(afterPlain.camera.centerMs - beforePlain.camera.centerMs) > 50000, 'plain wheel pans time horizontally'); assert.equal(afterPlain.level, 0); await page.keyboard.press('Home'); await delay(400);
  // Alt + wheel changes continuous semantic depth only; time precision and center stay exactly unchanged.
  const beforeDepth = await getState(page); await page.mouse.move(timelineRect.x + 500, timelineRect.y + 260); await page.keyboard.down('Alt'); await page.mouse.wheel(0, -430); await page.keyboard.up('Alt'); const dived = await waitState(page, s => s.camera.depth > 0.9);
  near(dived.camera.msPerPx, beforeDepth.camera.msPerPx, 0.01, 'Alt+wheel depth keeps time precision'); near(dived.camera.centerMs, beforeDepth.camera.centerMs, 1, 'Alt+wheel depth keeps time center'); assert.equal(dived.level, 1); assert.ok(dived.focus.requirementId, 'depth focuses a real requirement');
  await shot(page, '03-interstitial-depth-1440x900.png');
  await page.keyboard.down('Alt'); await page.mouse.wheel(0, 430); await page.keyboard.up('Alt'); await waitState(page, s => s.camera.depth < 0.02); await page.keyboard.press('Home'); await delay(350);
  // Drag pan with inertia; Backspace restores exact starting camera.
  const beforeDrag = await waitState(page, s => s.level === 0 && s.camera.depth < 0.01); const dragY = timelineRect.y + timelineRect.h - 28;
  await page.mouse.move(timelineRect.x + 460, dragY); await page.mouse.down(); await page.mouse.move(timelineRect.x + 580, dragY, { steps: 10 }); await delay(25); await page.mouse.up(); const atUp = await getState(page); await delay(180); const midInertia = await getState(page); await delay(700); const settledDrag = await getState(page);
  assert.ok(Math.abs(atUp.camera.centerMs - beforeDrag.camera.centerMs) > 6 * 3600000, 'drag moves camera');
  assert.ok(Math.abs(midInertia.camera.centerMs - atUp.camera.centerMs) > 1000, 'drag release continues with inertia');
  assert.ok(Math.abs(settledDrag.camera.centerMs - atUp.camera.centerMs) > Math.abs(midInertia.camera.centerMs - atUp.camera.centerMs), 'inertia glides further before damping');
  await page.keyboard.press('Backspace'); await delay(350); const afterBackDrag = await waitState(page, s => Math.abs(s.camera.centerMs - beforeDrag.camera.centerMs) < 5000); camNear(afterBackDrag, beforeDrag, 'Backspace restores exact pre-drag camera', 0.01);
  console.log(`SPATIAL INPUT PASS: wheel anchor error=${anchorError}ms, reverse exact; Alt-depth keeps msPerPx/center identical; drag inertia glide=${Math.round(Math.abs(settledDrag.camera.centerMs - atUp.camera.centerMs) / 3600000)}h; Backspace exact`);
  evidence.assertions.push({ spatial: { anchorError, zoomedMsPerPx: zoomed.camera.msPerPx, initialMsPerPx: initial.camera.msPerPx, depthIndependent: { beforeDepth: beforeDepth.camera, dived: dived.camera }, drag: { before: beforeDrag.camera.centerMs, atUp: atUp.camera.centerMs, midInertia: midInertia.camera.centerMs, settled: settledDrag.camera.centerMs }, backRestored: afterBackDrag.camera.centerMs } });

  // ---- 3. Macro click → requirement → relation migration → Backspace exact restore ----
  const macroState = await getState(page); await page.locator('.wnw-bar[data-req-id="R-101"]').click(); const basin = await waitState(page, s => s.level === 1 && s.focus.requirementId === 'R-101');
  await shot(page, '04-requirement-R101-rev1-1440x900.png'); await checkDeeperLayout(page, 'requirement-1440x900');
  const reqText = await page.locator('[data-wn-app]').innerText(); assert.ok(reqText.includes('R-101 · 1/6 任务已完成（派生计数）') || reqText.includes('1/6 任务已完成（派生计数）'), 'real derived cue'); assert.ok(reqText.includes('2026-12-26') && reqText.includes('Verification') && reqText.includes('2026-12-18') && reqText.includes('4 次（真实历史）'), 'real plans/next/history shown');
  assert.ok(reqText.includes('来源未提供限制（complete）') && reqText.includes('2026-12-16 14:45 SGT') && reqText.includes('worknerve-synthetic-requirements'), 'real limitations/basis fields shown');
  const neigh = await page.locator('.wnw-neighbor[data-wn-neighbor]').first(); const neighborId = await neigh.getAttribute('data-wn-neighbor'); await neigh.click(); const migrated = await waitState(page, s => s.level === 1 && s.focus.requirementId === neighborId);
  assert.notEqual(neighborId, 'R-101'); await page.keyboard.press('Backspace'); const backBasin = await waitState(page, s => s.focus.requirementId === 'R-101' && s.level === 1); camNear(backBasin, basin, 'Backspace after relation migration restores camera/focus/depth');
  // Left rail explicit depth levels: 01 requirement → 02 record (current task) → Backspace restores.
  await page.locator('.wnw-rail .rbtn[data-wn-level="0"]').click(); const rail0 = await waitState(page, s => s.level === 0); camNear(rail0, macroState, 'rail 00 returns portfolio camera', 0.02);
  await page.locator('.wnw-rail .rbtn[data-wn-level="1"]').click(); const rail1 = await waitState(page, s => s.level === 1 && s.focus.requirementId === 'R-101'); await page.locator('.wnw-rail .rbtn[data-wn-level="2"]').click(); const railRec = await waitState(page, s => s.level === 3 && s.settled === undefined && s.focus.taskId === 'T-101-2-1');
  await shot(page, '06-task-record-1440x900.png'); await checkDeeperLayout(page, 'record-task-1440x900');
  await page.keyboard.press('Backspace'); const backRailReq = await waitState(page, s => s.level === 1 && s.focus.requirementId === 'R-101'); camNear(backRailReq, rail1, 'Backspace from record restores requirement camera', 0.01);
  // Requirement → phase card → task row → Backspace chain.
  await page.locator('[data-wn-phase="PH-101-2"]').click(); const phaseState = await waitState(page, s => s.level === 2 && s.focus.phaseId === 'PH-101-2'); await shot(page, '05-phase-implementation-1440x900.png'); await checkDeeperLayout(page, 'phase-1440x900');
  const phaseText = await page.locator('[data-wn-app]').innerText(); assert.ok(phaseText.includes('Implementation') && phaseText.includes('已完成（派生计数）') && phaseText.includes('任务（真实标题）'), 'phase view shows real task list');
  await page.locator('.wnw-task-row[data-wn-task="T-101-2-1"]').click(); const taskState = await waitState(page, s => s.level === 3 && s.focus.taskId === 'T-101-2-1'); await checkDeeperLayout(page, 'task-1440x900');
  const taskText = await page.locator('[data-wn-app]').innerText(); assert.ok(taskText.includes('Implementation · 梳理输入与约束') && taskText.includes('T-101-2-1') && taskText.includes('周岚') && taskText.includes('赵清') && taskText.includes('实际日期') && taskText.includes('暂无证据记录'), 'task record shows real owners/unknown evidence');
  await page.keyboard.press('Backspace'); const backPhase = await waitState(page, s => s.level === 2 && s.focus.phaseId === 'PH-101-2'); camNear(backPhase, phaseState, 'Backspace task→phase restores camera');
  await page.keyboard.press('Backspace'); const backReq2 = await waitState(page, s => s.level === 1 && s.focus.requirementId === 'R-101'); camNear(backReq2, backRailReq, 'Backspace phase→requirement restores camera', 0.01);
  console.log('NAVIGATION PASS: real bar click→requirement; neighbor migration→Backspace exact; rail 00/01/02; phase card→task row; Backspace chain restores exact camera/focus/depth');

  // ---- 4. Search direct to all 10 real object kinds + real-field inspector ----
  async function openSearch(query) { await page.locator('#wnw-search-btn').click(); await page.waitForSelector('#wnw-search-input'); await page.locator('#wnw-search-input').fill(query); await delay(220); }
  async function pickResult(type, id) { const sel = `.wnw-search-item[data-wn-result="${type}:${id}"]`; await expect(page.locator(sel)).toBeVisible(); await page.locator(sel).click(); await delay(320); if (['evidence', 'document', 'person', 'system', 'event', 'agentActivity', 'agent'].includes(type)) { await expect(page.locator('#wnw-inspector')).toHaveAttribute('data-wn-inspector', `${type}:${id}`, { timeout: 6000 }); await delay(120); } }
  await openSearch('EVD-101-1'); await shot(page, '07-search-real-objects-1440x900.png'); await pickResult('evidence', 'EVD-101-1'); await expect(page.locator('#wnw-inspector')).toBeVisible();
  let inspectorText = await page.locator('#wnw-inspector').innerText(); assert.ok(inspectorText.includes('证据 · EVIDENCE') && inspectorText.includes('EVD-101-1') && inspectorText.includes('Design · 合成证据 1') && inspectorText.includes('观察时间 observedAt') && inspectorText.includes('来源 source') && inspectorText.includes('Unknown / 暂无记录') && inspectorText.includes('部分来源字段'), 'evidence real fields and honest missing source/version'); await shot(page, '08-evidence-record-card-1440x900.png'); await page.locator('[data-wn-close]').click();
  await openSearch('林晓'); await pickResult('person', 'P-LIN'); inspectorText = await page.locator('#wnw-inspector').innerText(); assert.ok(inspectorText.includes('人员 · PERSON') && inspectorText.includes('P-LIN') && inspectorText.includes('产品负责人') && inspectorText.includes('Product') && inspectorText.includes('R-101 / T-101-1-1')); await shot(page, '09-person-record-card-1440x900.png'); await page.locator('[data-wn-close]').click();
  await openSearch('DOC-101-2'); await pickResult('document', 'DOC-101-2'); inspectorText = await page.locator('#wnw-inspector').innerText(); assert.ok(inspectorText.includes('文档 · DOCUMENT') && inspectorText.includes('DOC-101-2') && inspectorText.includes('验证记录') && inspectorText.includes('版本 version') && inspectorText.includes('更新时间 updatedAt')); await page.locator('[data-wn-close]').click();
  await openSearch('ACT-101-1'); await pickResult('agentActivity', 'ACT-101-1'); inspectorText = await page.locator('#wnw-inspector').innerText(); assert.ok(inspectorText.toUpperCase().includes('AGENT 活动 · ACTIVITY') && inspectorText.includes('ACT-101-1') && inspectorText.includes('规划观测 Agent') && inspectorText.includes('Agent 完成不是需求完成') && inspectorText.includes('状态（源字段）')); await page.locator('[data-wn-close]').click();
  await openSearch('SYS-ATLAS'); await pickResult('system', 'SYS-ATLAS'); inspectorText = await page.locator('#wnw-inspector').innerText(); assert.ok(inspectorText.includes('系统 · SYSTEM') && inspectorText.includes('SYS-ATLAS') && inspectorText.includes('Atlas 观察台') && inspectorText.includes('承接需求')); await page.locator('[data-wn-close]').click();
  await openSearch('规划观测 Agent'); await pickResult('agent', 'AGT-01'); inspectorText = await page.locator('#wnw-inspector').innerText(); assert.ok(inspectorText.toUpperCase().includes('AGENT 身份 · AGENT') && inspectorText.includes('AGT-01') && inspectorText.includes('规划观测 Agent') && inspectorText.includes('活动数')); await page.locator('[data-wn-close]').click();
  await openSearch('EVT-101-1'); await pickResult('event', 'EVT-101-1'); inspectorText = await page.locator('#wnw-inspector').innerText(); assert.ok(inspectorText.includes('事件 · EVENT') && inspectorText.includes('EVT-101-1') && inspectorText.includes('所属需求') && inspectorText.includes('来源 source')); await page.locator('[data-wn-close]').click();
  // stage and task direct navigation.
  await openSearch('PH-101-3'); await pickResult('phase', 'PH-101-3'); await waitState(page, s => s.level >= 2 && s.focus.phaseId === 'PH-101-3');
  await openSearch('T-101-1-1'); await pickResult('task', 'T-101-1-1'); await waitState(page, s => s.level === 3 && s.focus.taskId === 'T-101-1-1');
  await openSearch('R-101'); await pickResult('requirement', 'R-101'); await waitState(page, s => s.level === 1 && s.focus.requirementId === 'R-101');
  console.log('SEARCH/INSPECTOR PASS: real stage/task/requirement navigation + evidence/document/person/agent/system/activity real-field cards with honest Unknown');
  // Accessible directory (I) as semantic DOM button list; Ctrl+K opens search; Unknown finds only real incomplete objects.
  const searchableTotal = await page.evaluate(() => document.querySelector('[data-wn-app]').__wnw.getView().search.length);
  await page.keyboard.press('i'); await expect(page.locator('#wnw-search-results')).toBeVisible(); const dirButtons = await page.locator('#wnw-search-results .wnw-search-item').count(); assert.equal(dirButtons, searchableTotal, 'directory lists every real searchable object as a button'); assert.ok(dirButtons >= 376, 'directory covers all real objects including people/systems/events/agents');
  assert.equal(await page.locator('#wnw-search-results .wnw-search-item').first().evaluate(el => el.tagName), 'BUTTON'); await page.keyboard.press('Tab'); assert.ok(await page.evaluate(() => !!document.activeElement?.closest?.('.wnw-search')), 'Tab moves within accessible directory');
  await page.keyboard.press('Escape'); await expect(page.locator('#wnw-search-results')).toBeHidden();
  await page.keyboard.press('Control+k'); await expect(page.locator('#wnw-search-input')).toBeFocused(); await page.keyboard.type('Unknown'); await delay(300); assert.ok(await page.locator('#wnw-search-results .wnw-search-item').count() > 0, 'Unknown query returns real incomplete objects'); await shot(page, '07b-search-unknown-1440x900.png'); await page.keyboard.press('Escape');
  console.log('DIRECTORY/KEYBOARD PASS: I opens semantic DOM button directory (' + dirButtons + ' real objects); Tab/Escape work; Ctrl+K opens search; Unknown query surfaces real incomplete objects only');
  evidence.assertions.push({ directory: { buttonCount: dirButtons, searchableTotal, unknownResults: true } });

  // ---- 5. Real control next via button → SSE in-place v2 update preserving camera/focus ----
  await waitState(page, s => s.level === 1 && s.focus.requirementId === 'R-101');
  // open current implementation task directly via phase
  await page.locator('[data-wn-phase="PH-101-2"]').click(); await waitState(page, s => s.level === 2 && s.focus.phaseId === 'PH-101-2'); await page.locator('.wnw-task-row[data-wn-task="T-101-2-1"]').click(); const beforeLive = await waitState(page, s => s.level === 3 && s.focus.taskId === 'T-101-2-1');
  await shot(page, '10-task-before-rev2-1440x900.png');
  const liveStart = Date.now(); await page.locator('#wnw-next-btn').click(); await page.waitForFunction(() => document.querySelector('[data-wn-app]')?.getAttribute('data-wn-version') === '2', { timeout: 12000 }); const liveMs = Date.now() - liveStart; await delay(500); const afterLive = await getState(page); camNear(afterLive, beforeLive, 'real rev2 update keeps camera/focus/record depth', 0.0005);
  const liveView = await page.evaluate(() => { const v = document.querySelector('[data-wn-app]').__wnw.getView(); const sgtDate = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10); const r103 = v.byId.requirement.get('R-103'); const t = v.byId.task.get('T-101-2-1'); return { version: v.version, sourceRevision: v.sourceRevision, r103Plan: r103.currentPlan, r103Due: sgtDate(r103.dueMs), r103Changes: r103.changes.length, r103OccurredAt: r103.changes.at(-1)?.occurredAt, taskState: t.state, taskActual: t.actualDate, taskEvidence: t.evidenceIds, evidence: v.evidence.filter(e => e.id === 'EVD-REV2-R101-1').map(e => ({ observedAt: e.observedAt, source: e.source, version: e.version })), activity: v.agentActivities.filter(a => a.id === 'ACT-REV2-R101-1').map(a => ({ status: a.status, at: a.at })), counts: { evidence: v.stats.evidence, docs: v.stats.documents, agents: v.stats.agentActivities, tasks: v.stats.tasks, edges: v.stats.edges } }; });
  assert.equal(liveView.version, 2); assert.equal(liveView.sourceRevision, 2); assert.equal(liveView.r103Plan, '2026-12-30'); assert.equal(liveView.r103Due, '2026-12-30'); assert.equal(liveView.r103Changes, 1); assert.equal(liveView.r103OccurredAt, '2026-12-16T08:15:00Z'); assert.equal(liveView.taskState, 'done'); assert.equal(liveView.taskActual, '2026-12-16'); assert.ok(liveView.taskEvidence.includes('EVD-REV2-R101-1')); assert.equal(liveView.evidence[0].observedAt, '2026-12-16T08:20:05Z'); assert.equal(liveView.evidence[0].source, 'worknerve-nextgen-synthetic'); assert.equal(liveView.evidence[0].version, 2); assert.equal(liveView.activity[0].status, 'completed'); assert.equal(liveView.counts.evidence, 28); assert.equal(liveView.counts.agents, 23); assert.equal(liveView.counts.tasks, 142); assert.equal(liveView.counts.edges, 664);
  const liveTaskText = await page.locator('[data-wn-app]').innerText(); assert.ok(liveTaskText.includes('已完成') && liveTaskText.includes('2026-12-16') && liveTaskText.includes('Implementation 合成检查清单校验通过') && liveTaskText.includes('证据 · EVIDENCE'), 'task record updates in place with real rev2 evidence/actual date/status');
  await shot(page, '11-task-live-rev2-1440x900.png');
  await page.locator('#wnw-next-btn').click(); await delay(550); assert.equal(await page.locator('[data-wn-app]').getAttribute('data-wn-version'), '2');
  console.log(`LIVE UPDATE PASS: real control next → SSE snapshot v2 in ${liveMs}ms; camera/focus/depth preserved; R-103 12-30, R-101 task done/actual, new evidence+activity; 664 edges`);
  evidence.metrics.liveLatencyMs = liveMs; evidence.assertions.push({ live: liveView });

  // ---- 6. Revoke clears → API denied → grant → explicit reconnect new baseline ----
  await page.locator('#wnw-revoke-btn').click(); await page.waitForSelector('[data-wn-state-panel="revoked"]', { timeout: 5000 }); await delay(250);
  const revokedText = await page.locator('[data-wn-state-panel="revoked"]').innerText(); assert.ok(revokedText.includes('访问已撤销') && revokedText.includes('受限内容已清空') && !revokedText.includes('R-101') && !revokedText.includes('Implementation'), 'revoked clears restricted content');
  assert.equal(await page.locator('[data-wn-app]').count(), 0, 'workspace removed after revoke'); const denied = await page.request.get(origin + '/__worknerve_next/workspace'); assert.equal(denied.status(), 403); assert.deepEqual(await denied.json(), { status: 'unavailable', reason: 'revoked' });
  await shot(page, '12-revoked-cleared-1440x900.png'); await page.locator('[data-wn-state-panel="revoked"] [data-wn-grant]').click(); await page.waitForSelector('[data-wn-state-panel="granted"]'); await shot(page, '13-granted-reconnect-1440x900.png');
  await page.locator('[data-wn-state-panel="granted"] [data-wn-reconnect]').click(); await page.waitForSelector('[data-wn-app][data-wn-version="2"]', { timeout: 12000 }); await delay(800); await shot(page, '14-reconnected-baseline-1440x900.png');
  const reconnectedVersion = await page.evaluate(() => document.querySelector('[data-wn-app]').__wnw.getView().version); assert.equal(reconnectedVersion, 2);
  await page.locator('.wnw-bar[data-req-id="R-103"]').click(); await waitState(page, s => s.level === 1 && s.focus.requirementId === 'R-103'); assert.ok((await page.locator('[data-wn-app]').innerText()).includes('2026-12-30'));
  console.log('ACCESS CONTROL PASS: revoke immediately clears restricted UI + API 403 revoked; grant requires explicit reconnect to a new v2 baseline');

  // ---- 7. Restart same SQLite → v2 persisted; refresh reads v2 ----
  await page.close(); await stopHost(); assert.ok(existsSync(join(state, 'worknerve-nextgen-workspace.sqlite')), 'NextGen SQLite persisted');
  url = await startHost(); const origin2 = new URL(url).origin; const page2 = await browser.newPage({ viewport: { width: 1440, height: 900 } }); const errors2 = []; page2.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors2.push(m.type() + ': ' + m.text().slice(0, 200)); }); page2.on('pageerror', e => errors2.push('PAGEERROR: ' + e.message.slice(0, 200))); await enterPanel(page2, url);
  const restarted = await page2.evaluate(() => { const v = document.querySelector('[data-wn-app]').__wnw.getView(); return { version: v.version, sourceRevision: v.sourceRevision, r103Plan: v.byId.requirement.get('R-103').currentPlan, r103Changes: v.byId.requirement.get('R-103').changes.length, taskState: v.byId.task.get('T-101-2-1').state, actual: v.byId.task.get('T-101-2-1').actualDate, evidence: !!v.byId.evidence.get('EVD-REV2-R101-1'), activity: !!v.byId.agentActivity.get('ACT-REV2-R101-1'), docs: v.stats.documents, agents: v.stats.agentActivities, edges: v.stats.edges }; });
  assert.equal(restarted.version, 2); assert.equal(restarted.sourceRevision, 2); assert.equal(restarted.r103Plan, '2026-12-30'); assert.equal(restarted.r103Changes, 1); assert.equal(restarted.taskState, 'done'); assert.equal(restarted.actual, '2026-12-16'); assert.equal(restarted.evidence, true); assert.equal(restarted.activity, true); assert.equal(restarted.docs, 30); assert.equal(restarted.agents, 23); assert.equal(restarted.edges, 664);
  await shot(page2, '15-restarted-rev2-1440x900.png'); await page2.reload({ waitUntil: 'domcontentloaded' }); await delay(1500); const pv2 = page2.getByRole('button', { name: '继续' }); if (await pv2.isVisible().catch(() => false)) await pv2.click(); await page2.getByRole('button', { name: '需求动态', exact: true }).click(); await page2.waitForSelector('[data-wn-app][data-wn-version="2"]', { timeout: 18000 }); await delay(700);
  assert.deepEqual(errors2, [], 'no browser console errors/warnings on restarted product: ' + JSON.stringify(errors2));

  // ---- 8. Viewports 1280x720 / 1920x1080: layout geometry + screenshots ----
  for (const [w, h] of [[1280, 720], [1920, 1080]]) {
    const p = await browser.newPage({ viewport: { width: w, height: h } }); const errs = []; p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 180)); }); p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message.slice(0, 180))); await enterPanel(p, url); const tag = `${w}x${h}`;
    await shot(p, `16-macro-${tag}.png`); await checkMacroLayout(p, 'macro-' + tag);
    await p.locator('.wnw-bar[data-req-id="R-101"]').click(); await waitState(p, s => s.level === 1 && s.focus.requirementId === 'R-101'); await shot(p, `17-requirement-${tag}.png`); await checkDeeperLayout(p, 'requirement-' + tag);
    await p.locator('[data-wn-phase="PH-101-2"]').click(); await waitState(p, s => s.level === 2 && s.focus.phaseId === 'PH-101-2'); await shot(p, `18-phase-${tag}.png`); await checkDeeperLayout(p, 'phase-' + tag);
    await p.locator('.wnw-task-row[data-wn-task="T-101-2-1"]').click(); await waitState(p, s => s.level === 3 && s.focus.taskId === 'T-101-2-1'); await shot(p, `19-task-${tag}.png`); await checkDeeperLayout(p, 'task-' + tag);
    await p.locator('.wnw-evidence[data-wn-open="document:DOC-101-1"]').click(); await expect(p.locator('#wnw-inspector')).toBeVisible(); await shot(p, `20-object-card-${tag}.png`); await checkDeeperLayout(p, 'card-' + tag); await p.locator('[data-wn-close]').click();
    assert.deepEqual(errs, [], tag + ': no console errors/warnings');
    await p.close();
  }
  assert.deepEqual(errors, [], 'no console errors/warnings in primary 1440 flow: ' + JSON.stringify(errors));
  evidence.metrics.anchorError = anchorError; evidence.metrics.dragInertiaHours = Math.abs(settledDrag.camera.centerMs - atUp.camera.centerMs) / 3600000; evidence.metrics.finishedAt = new Date().toISOString();
  await writeFile(join(shotsDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
  console.log('WORKNERVE DELIVERY-DESK E2E PASS', JSON.stringify({ screenshots: evidence.screenshots.length, geometryChecks: evidence.geometry.length, anchorError, liveLatencyMs: liveMs, dragInertiaHours: evidence.metrics.dragInertiaHours }));
} catch (error) {
  try { await shot(page, '99-failure.png'); } catch { /* ignore */ }
  try { await writeFile(join(shotsDir, 'failure.json'), JSON.stringify({ error: String(error?.stack || error), evidence }, null, 2)); } catch { /* ignore */ }
  if (output) console.error('trial tail:', output.split(/\r?\n/).slice(-18).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]'));
  throw error;
} finally {
  try { await browser?.close(); } catch { /* cleanup */ }
  try { await stopHost(); } catch { try { child?.kill(); } catch { /* own child */ } }
  await rm(runRoot, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }).catch(() => {});
}
