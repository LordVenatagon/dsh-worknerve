import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

import { buildScale100EnterpriseFixture } from '../fixtures/scale-100-enterprise.mjs';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '../..');

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

async function buildReact19HostShim() {
  const res = await build({
    absWorkingDir: root,
    stdin: {
      contents: `
        import * as React from 'react';
        import * as ReactDOM from 'react-dom';
        import * as ReactDOMClient from 'react-dom/client';
        import * as JsxRuntime from 'react/jsx-runtime';
        window.__DSH_REACT_MODULES__ = {
          'react': React,
          'react-dom': ReactDOM,
          'react-dom/client': ReactDOMClient,
          'react/jsx-runtime': JsxRuntime
        };
      `,
      resolveDir: root,
      loader: 'js'
    },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false
  });
  return res.outputFiles[0].text;
}

test('Layer 4 Zero-Mock Real-Bundle E2E: dist/dsh/host.js + dist/dsh/client.js on 100-item fixture at 1440px@1.25x & 680px@1.5x DPR', async (t) => {
  const tmp = makeTempDir('worknerve-l4-e2e-');
  const intranet = await startSimulatedIntranet();
  let v2Host = null;
  let server = null;
  let browser = null;
  t.after(async () => {
    try { if (browser) await browser.close(); } catch { /* ignore */ }
    try {
      if (server) {
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
        await new Promise(r => server.close(r));
      }
    } catch { /* ignore */ }
    try { if (v2Host) v2Host.dispose(); } catch { /* ignore */ }
    try { await intranet.close(); } catch { /* ignore */ }
    try { tmp.cleanup(); } catch { /* ignore */ }
  });

  // Import the REAL built dist/dsh/host.js (zero source shortcut!)
  const hostModule = await import(new URL('../../packages/dsh-plugin/dist/dsh/host.js', import.meta.url).href);
  const clientBundleCode = readFileSync(join(root, 'packages/dsh-plugin/dist/dsh/client.js'), 'utf8');
  const reactShimCode = await buildReact19HostShim();

  const registeredRoutes = [];
  const middlewares = [];
  const cordisListeners = new Map();
  const fakeHostCtx = {
    connection: { admit: () => ({ peer: { principal: { kind: 'owner' } } }) },
    webServer: {
      register({ kind, path, handler }) {
        registeredRoutes.push({ kind, path, handler });
        return () => {};
      },
      use(fn) {
        middlewares.push(fn);
        return () => {};
      }
    },
    on(event, fn) {
      cordisListeners.set(event, fn);
      return () => cordisListeners.delete(event);
    },
    tools: {
      register() { return () => {}; }
    },
    systemPrompt: {
      context() { return () => {}; }
    }
  };

  v2Host = await hostModule.createWorkNerveV2PluginRuntime(fakeHostCtx, {
    dataDir: tmp.dir,
    repoPaths: []
  });

  // Seed the real SQLite WAL Kernel V2 with the 100-item hostile enterprise stress fixture!
  const fixture = buildScale100EnterpriseFixture();
  const baseMs = Date.parse('2026-12-30T08:00:00Z');
  const seedFacts = [];
  const authorSeqMap = new Map();
  let hlc = baseMs;
  const nextSeq = (author) => {
    const n = (authorSeqMap.get(author) ?? 0) + 1;
    authorSeqMap.set(author, n);
    return n;
  };
  for (const sp of fixture.spaces) {
    seedFacts.push({
      id: `sp:${sp.id}`, author: 'adapter:topology', authorKind: 'adapter', authorSeq: nextSeq('adapter:topology'), occHlc: ++hlc,
      kind: 'space.upsert',
      payload: { spaceId: sp.id, parentId: sp.parentId, name: sp.name }
    });
  }
  for (const day of fixture.calendarDays) {
    seedFacts.push({
      id: `cal:${day.civilDate}`, author: 'adapter:calendar', authorKind: 'adapter', authorSeq: nextSeq('adapter:calendar'), occHlc: ++hlc,
      kind: 'calendar.day',
      payload: day
    });
  }
  for (const src of fixture.sources) {
    seedFacts.push({
      id: `wm:${src.id}`, author: `adapter:${src.id}`, authorKind: 'adapter', authorSeq: nextSeq(`adapter:${src.id}`), occHlc: ++hlc,
      kind: 'source.watermark',
      payload: {
        sourceId: src.id,
        kind: src.kind,
        health: src.health,
        observedMs: Date.parse(src.watermarkAt),
        watermarkAt: src.watermarkAt,
        ttlMs: 30 * 60 * 1000,
        httpStatus: src.httpStatus,
        reason: src.reason
      }
    });
  }
  const personById = new Map(fixture.people.map(p => [p.id, p]));
  for (const item of fixture.items) {
    const participants = item.participants.map(pr => {
      const p = personById.get(pr.personId);
      return { sourceInstanceId: item.sourceId, externalId: p.email, email: p.email, displayName: p.name, kind: p.kind };
    });
    seedFacts.push({
      id: `ent:${item.id}`, author: `adapter:${item.sourceId}`, authorKind: 'adapter', authorSeq: nextSeq(`adapter:${item.sourceId}`), occHlc: ++hlc,
      kind: 'entity.claim',
      payload: {
        entityId: item.id,
        workMode: item.workMode,
        spaceId: item.spaceId,
        title: item.title,
        sourceId: item.sourceId,
        facet: 'portal.lifecycle',
        status: item.portalStatus,
        observedMs: baseMs,
        scheduleState: item.scheduleState,
        startDate: null,
        plannedDate: item.originalPlanDate,
        participants
      }
    });
  }
  // Inject explicit A4 code-merged progress advance + CI failure pain on first developing item
  const devItem = fixture.items.find(i => i.portalStatus === 'developing' && i.scheduleState === 'scheduled') ?? fixture.items[0];
  seedFacts.push({
    id: `vcs-merge:${devItem.id}`, author: 'adapter:gitlab-e2e', authorKind: 'adapter', authorSeq: nextSeq('adapter:gitlab-e2e'), occHlc: ++hlc,
    kind: 'entity.claim',
    payload: {
      entityId: devItem.id,
      workMode: devItem.workMode,
      spaceId: devItem.spaceId,
      title: devItem.title,
      sourceId: 'src-gitlab',
      facet: 'vcs.merge',
      status: 'merged',
      observedMs: baseMs + 500
    }
  });
  seedFacts.push({
    id: `ci-fail:${devItem.id}`, author: 'adapter:jenkins-e2e', authorKind: 'adapter', authorSeq: nextSeq('adapter:jenkins-e2e'), occHlc: ++hlc,
    kind: 'entity.claim',
    payload: {
      entityId: devItem.id,
      workMode: devItem.workMode,
      spaceId: devItem.spaceId,
      title: devItem.title,
      sourceId: 'src-jenkins-sit',
      facet: 'ci.deploy.sit',
      status: 'failed',
      observedMs: baseMs + 600
    }
  });
  const appended = v2Host.kernel.appendFacts(seedFacts);
  assert.equal(appended.rejected.length, 0);
  const snap = v2Host.kernel.getSnapshot();
  assert.equal(snap.entities.length, 100);
  const codeAdvancedEntity = snap.entities.find(e => e.advancedByCodeOrCi);
  assert.ok(codeAdvancedEntity, '100-item fixture must include at least one A4 code-advanced entity');

  // Host HTML harness mounting the REAL dist/dsh/client.js via window.__ModuleLoader__
  const harnessHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>WorkNerve v2 Real Bundle E2E</title>
  <style>html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }</style>
</head>
<body>
  <div id="root"></div>
  <script src="/react19-host-shim.js"></script>
  <script>
    window.__E2E_STATE__ = {
      theme: 'dark',
      themeListeners: [],
      selectedPanel: 'worknerve',
      openedSessions: [],
      createdSessions: [],
      retainedSessions: [],
      promptedCalls: [],
      releasedSessions: [],
      registeredSlots: []
    };
    let loadedPlugin = null;
    window.__ModuleLoader__ = {
      load({ id, factory }) {
        loadedPlugin = factory((modId) => {
          const m = window.__DSH_REACT_MODULES__[modId];
          if (!m) throw new Error('DSH host missing module: ' + modId);
          return m;
        });
      }
    };
  </script>
  <script src="/dist-client.js"></script>
  <script>
    (function boot() {
      const React = window.__DSH_REACT_MODULES__['react'];
      const ReactDOMClient = window.__DSH_REACT_MODULES__['react-dom/client'];
      let MainPanel = null;
      const dshCtx = {
        theme: {
          getTheme: () => ({
            preference: window.__E2E_STATE__.theme,
            active: {
              id: 'dsh-' + window.__E2E_STATE__.theme,
              colorScheme: window.__E2E_STATE__.theme
            }
          }),
          setTheme: (id) => {
            window.__E2E_STATE__.theme = id;
            for (const fn of window.__E2E_STATE__.themeListeners) fn();
          }
        },
        on(ev, fn) {
          if (ev === 'theme/change') window.__E2E_STATE__.themeListeners.push(fn);
          return () => {};
        },
        layout: {
          selectPanel(id) { window.__E2E_STATE__.selectedPanel = id; }
        },
        uiWorkspace: {
          openSession(sid) { window.__E2E_STATE__.openedSessions.push(sid); }
        },
        sessions: {
          async create() {
            const id = 'dsh-ephemeral-' + (window.__E2E_STATE__.createdSessions.length + 1);
            window.__E2E_STATE__.createdSessions.push(id);
            return id;
          },
          retain(sid, opts) {
            if (!opts || typeof opts !== 'object' || !opts.source) {
              throw new Error('ISessions.retain requires { source } options object');
            }
            window.__E2E_STATE__.retainedSessions.push({ sid, source: opts.source });
            return {
              ready: Promise.resolve({
                session: {
                  async prompt(parts, mode) {
                    window.__E2E_STATE__.promptedCalls.push({ sid, parts, mode });
                    return { ok: true };
                  }
                }
              }),
              release() { window.__E2E_STATE__.releasedSessions.push(sid); }
            };
          }
        },
        slots: {
          inject(slotName, fn) { return fn(); },
          register(meta, Component) {
            window.__E2E_STATE__.registeredSlots.push(meta.name);
            if (meta.name === 'main' && meta.key === 'worknerve') {
              MainPanel = Component;
            }
            return () => {};
          }
        },
        effect() {}
      };
      loadedPlugin.apply(dshCtx);
      window.__SET_DSH_THEME__ = (t) => dshCtx.theme.setTheme(t);
      const root = ReactDOMClient.createRoot(document.getElementById('root'));
      root.render(React.createElement(MainPanel));
    })();
  </script>
</body>
</html>`;

  const notFoundPaths = [];
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/favicon.ico') {
      res.writeHead(204).end();
      return;
    }
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(harnessHtml);
      return;
    }
    if (url.pathname === '/react19-host-shim.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(reactShimCode);
      return;
    }
    if (url.pathname === '/dist-client.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(clientBundleCode);
      return;
    }
    for (const r of registeredRoutes) {
      const matched = r.kind === 'prefix'
        ? (url.pathname === r.path || url.pathname.startsWith(r.path.endsWith('/') ? r.path : r.path + '/'))
        : url.pathname === r.path;
      if (matched) {
        Promise.resolve(r.handler(req, res)).catch((err) => {
          if (!res.writableEnded && !res.destroyed) {
            res.writeHead(500).end(String(err));
          }
        });
        return;
      }
    }
    let idx = 0;
    const next = () => {
      const mw = middlewares[idx++];
      if (!mw) {
        notFoundPaths.push(`${req.method} ${url.pathname}`);
        res.writeHead(404).end('Not Found');
        return;
      }
      mw(req, res, next);
    };
    next();
  });

  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;

  async function launchHeadlessChromium() {
    for (const opts of [
      { headless: true },
      { headless: true, channel: 'msedge' },
      { headless: true, channel: 'chrome' }
    ]) {
      try { return await chromium.launch(opts); } catch { /* try next */ }
    }
    throw new Error('No headless Chromium/Edge/Chrome executable available');
  }
  browser = await launchHeadlessChromium();

  // --- Viewport 1: 1440x900 @ 1.25x DPR (standard desktop HiDPI) ---
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.25
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('[role="treegrid"]', { timeout: 10_000 });
  await page.waitForSelector('canvas', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="wn-bottom-capsule"]', { timeout: 10_000 });

  // 1) Verify ZERO raw <select>, dark ThemeSnapshot parity, single 44px topbar, full-width canvas,
  //    virtualized treegrid bounds, exact 1.25x DPR canvas, and exact 56px row-0 alignment (<=2px)!
  const initialMetrics = await page.evaluate(() => {
    const rootEl = document.querySelector('.wn-v2-root');
    const rawSelects = document.querySelectorAll('select').length;
    const rows = document.querySelectorAll('[role="treegrid"] [role="row"]').length;
    const firstRow = document.querySelector('[role="treegrid"] [role="row"]');
    const treePane = document.querySelector('.wn-tree-pane');
    const ribbon = document.querySelector('.wn-ribbon');
    const topSearchBtn = document.querySelector('[data-testid="wn-search-toggle"]');
    const topbar = document.querySelector('[data-testid="wn-topbar"]');
    const canvas = document.querySelector('canvas');
    const rect = canvas.getBoundingClientRect();
    const firstRowRect = firstRow ? firstRow.getBoundingClientRect() : null;
    const island = document.querySelector('.wn-island');
    const islandStyle = island ? getComputedStyle(island) : null;
    return {
      initialTheme: rootEl ? rootEl.getAttribute('data-wn-theme') : null,
      rawSelects,
      renderedRows: rows,
      canvasWidth: rect.width,
      viewportWidth: window.innerWidth,
      canvasWidthAttr: canvas.width,
      expectedCanvasWidth: Math.round(rect.width * window.devicePixelRatio),
      dpr: window.devicePixelRatio,
      row0TopDelta: firstRowRect ? Math.abs(firstRowRect.top - (rect.top + 56)) : 999,
      hasLegacySplitPane: Boolean(treePane),
      hasLegacyRibbon: Boolean(ribbon),
      hasLegacyTopSearch: Boolean(topSearchBtn),
      topbarHeight: topbar ? Math.round(topbar.getBoundingClientRect().height) : 999,
      islandExpandedAtRest: island ? island.getAttribute('data-expanded') : null,
      hasBackdrop: Boolean(islandStyle && (islandStyle.backdropFilter.includes('blur') || islandStyle.webkitBackdropFilter?.includes('blur'))),
      registeredSlots: window.__E2E_STATE__.registeredSlots
    };
  });
  assert.equal(initialMetrics.initialTheme, 'dark', 'Real DSH ThemeSnapshot object must resolve to dark mode');
  assert.equal(initialMetrics.rawSelects, 0, 'MUST have 0 raw <select> elements');
  assert.ok(initialMetrics.renderedRows > 5 && initialMetrics.renderedRows < 55, `Expected virtualized DOM rows (<55 for 100 items), got ${initialMetrics.renderedRows}`);
  assert.equal(initialMetrics.hasLegacySplitPane, false, 'Legacy 316px .wn-tree-pane split sidebar must be removed');
  assert.equal(initialMetrics.hasLegacyRibbon, false, 'Legacy Row 2 .wn-ribbon must be removed');
  assert.equal(initialMetrics.hasLegacyTopSearch, false, 'Duplicate top search button must be removed');
  assert.ok(initialMetrics.topbarHeight <= 48, `Single top bar should be <=48px tall, got ${initialMetrics.topbarHeight}px`);
  assert.ok(initialMetrics.canvasWidth >= initialMetrics.viewportWidth - 40, `Canvas must span full width (>= ${initialMetrics.viewportWidth - 40}px), got ${initialMetrics.canvasWidth}px`);
  assert.ok(Math.abs(initialMetrics.canvasWidthAttr - initialMetrics.expectedCanvasWidth) <= 2, `Canvas DPR mismatch: ${initialMetrics.canvasWidthAttr} vs ${initialMetrics.expectedCanvasWidth}`);
  assert.ok(initialMetrics.row0TopDelta <= 2, `HierarchyTree row 0 must align with Canvas TIMELINE_HEADER_HEIGHT (56px) within <=2px, got delta ${initialMetrics.row0TopDelta}px`);
  assert.equal(initialMetrics.islandExpandedAtRest, 'false', 'Omni-Island must be collapsed at rest');
  assert.ok(initialMetrics.registeredSlots.includes('conversation.session.header.actions'), 'must mount lightweight header.actions slot');
  assert.ok(initialMetrics.registeredSlots.includes('conversation.session.panel.section'), 'must mount panel.section slot');

  // Optional dark-theme real-bundle screenshot capture (§2.4 Light/Dark visual inspection gate)
  if (process.env.WORKNERVE_DARK_SCREENSHOT_PATH) {
    await page.screenshot({ path: process.env.WORKNERVE_DARK_SCREENSHOT_PATH });
  }

  // 2) Smooth drag pan + pointer-anchored wheel zoom + 60fps real-rAF benchmark on 100-item fixture!
  const canvasBox = await page.locator('canvas').boundingBox();
  assert.ok(canvasBox && canvasBox.width > 400);
  await page.evaluate(() => {
    window.__WN_PERF__ = { running: true, deltas: [], last: 0 };
    const tick = (now) => {
      const p = window.__WN_PERF__;
      if (!p.running) return;
      if (p.last > 0) p.deltas.push(now - p.last);
      p.last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  // 12 continuous horizontal drag steps (pan left then right)
  await page.mouse.move(canvasBox.x + 560, canvasBox.y + 180);
  await page.mouse.down();
  await page.mouse.move(canvasBox.x + 260, canvasBox.y + 180, { steps: 6 });
  await page.mouse.move(canvasBox.x + 520, canvasBox.y + 180, { steps: 6 });
  await page.mouse.up();
  // 8 continuous Ctrl+wheel zoom steps (4 zoom-in + 4 zoom-out)
  await page.mouse.move(canvasBox.x + 480, canvasBox.y + 220);
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100);
  await page.keyboard.up('Control');
  // 8 continuous vertical wheel scroll steps (4 down + 4 up)
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 140);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -140);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const perfStats = await page.evaluate(() => {
    window.__WN_PERF__.running = false;
    const sorted = [...window.__WN_PERF__.deltas].sort((a, b) => a - b);
    const pct = (q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))] : 0;
    return { frames: sorted.length, p50Ms: Number(pct(0.5).toFixed(2)), p95Ms: Number(pct(0.95).toFixed(2)) };
  });
  console.log(`60fps benchmark (100 items @ 1440px@1.25x): p50=${perfStats.p50Ms}ms p95=${perfStats.p95Ms}ms (${perfStats.frames} frames)`);
  assert.ok(perfStats.frames >= 10, `Expected >=10 measured rAF frames, got ${perfStats.frames}`);
  assert.ok(perfStats.p50Ms <= 20, `60fps benchmark p50Ms regression: ${perfStats.p50Ms}ms > 20ms`);
  assert.ok(perfStats.p95Ms <= 40, `60fps benchmark p95Ms regression: ${perfStats.p95Ms}ms > 40ms`);

  // 3) Bottom Capsule progressive-disclosure quick action: focus/hover -> "按风险分组" -> "撤销布局变更"!
  await page.locator('[data-testid="wn-bottom-capsule"] input').focus();
  await page.getByRole('button', { name: '按风险分组' }).click();
  await page.locator('[data-testid="wn-bottom-capsule"] input').focus();
  await page.waitForSelector('button:has-text("撤销布局变更")', { timeout: 5_000 });
  await page.getByRole('button', { name: '撤销布局变更' }).click();

  // 4) Persistent top hidden-items filter badge ("只看异常") -> shows hidden count -> clear restores!
  await page.locator('[data-testid="wn-bottom-capsule"] input').focus();
  await page.getByRole('button', { name: '只看异常' }).click();
  const badge = page.locator('[data-testid="wn-hidden-filter-badge"]');
  await badge.waitFor({ state: 'visible', timeout: 5_000 });
  const badgeText = await badge.textContent();
  assert.ok(badgeText && badgeText.includes('已筛选隐藏'), `Expected hidden filter badge text, got: ${badgeText}`);
  await badge.click();
  await badge.waitFor({ state: 'hidden', timeout: 5_000 });

  // 5) Bottom Capsule submit -> 1-3 line floating takeaway pill + Decision A5 explicit promote button!
  const capsuleInput = page.locator('[data-testid="wn-bottom-capsule"] input');
  await capsuleInput.fill('查询 REQ 异常');
  await capsuleInput.press('Enter');
  await page.waitForSelector('[data-testid="wn-capsule-takeaway"]', { timeout: 5_000 });
  const promoteBtn = page.locator('[data-testid="wn-promote-session"]');
  await promoteBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await promoteBtn.click();
  await page.waitForTimeout(150);
  const dshSessionMetrics = await page.evaluate(() => ({
    created: window.__E2E_STATE__.createdSessions,
    retained: window.__E2E_STATE__.retainedSessions,
    prompted: window.__E2E_STATE__.promptedCalls,
    opened: window.__E2E_STATE__.openedSessions,
    selectedPanel: window.__E2E_STATE__.selectedPanel
  }));
  assert.equal(dshSessionMetrics.created.length, 1, 'must call real DSH sessions.create() returning string SessionId');
  assert.equal(dshSessionMetrics.retained.length, 1, 'must call real DSH sessions.retain(sid, { source })');
  assert.equal(dshSessionMetrics.prompted.length, 1, 'must call (await ref.ready).session.prompt(parts, mode)');
  assert.equal(dshSessionMetrics.opened[0], dshSessionMetrics.created[0], 'promote must call uiWorkspace.openSession(sid)');
  assert.equal(dshSessionMetrics.selectedPanel, null, 'promote must deselect workbench panel after openSession');

  // 5b) Regression: BottomCapsule NL layout command "按负责人分组" switches groupBy -> 'owner' immediately
  await capsuleInput.fill('按负责人分组');
  await capsuleInput.press('Enter');
  await page.waitForTimeout(150);
  await page.locator('[data-testid="wn-view-menu-trigger"]').click();
  await page.waitForSelector('[data-testid="wn-groupby-select"]', { timeout: 5_000 });
  const ownerGroupCheck = await page.evaluate(async () => {
    const res = await fetch('/__worknerve/v2/view-spec');
    const json = await res.json();
    const selectText = document.querySelector('[data-testid="wn-groupby-select"]')?.textContent ?? '';
    const popoverSelects = document.querySelectorAll('select').length;
    return { serverGroupBy: json?.viewSpec?.groupBy, selectText, popoverSelects };
  });
  await page.keyboard.press('Escape');
  assert.equal(ownerGroupCheck.serverGroupBy, 'owner', 'NL command "按负责人分组" must immediately set server viewSpec.groupBy to owner');
  assert.ok(ownerGroupCheck.selectText.includes('按协作人'), `Expected groupby select to show 按协作人, got: ${ownerGroupCheck.selectText}`);
  assert.equal(ownerGroupCheck.popoverSelects, 0, 'View popover must have 0 raw <select>');

  // 5c) Regression: Decision A1 — Last row of 100-item list is clickable (elementFromPoint hits row title, NOT capsule) even with takeaway visible!
  await page.waitForSelector('[data-testid="wn-capsule-takeaway"]', { timeout: 5_000 });
  const lastRowHitCheck = await page.evaluate(async () => {
    const tree = document.querySelector('[data-testid="wn-hierarchy-tree"]');
    if (!tree) return { ok: false, reason: 'missing tree' };
    tree.scrollTop = tree.scrollHeight;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const rows = [...tree.querySelectorAll('[data-row-kind="entity"]')];
    const lastRow = rows.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).at(-1);
    const titleBtn = lastRow?.querySelector('[data-testid="wn-row-title"]');
    if (!lastRow || !titleBtn) return { ok: false, reason: 'no entity row title' };
    const r = titleBtn.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + Math.min(40, r.width / 2), r.top + r.height / 2);
    const capsule = document.querySelector('[data-testid="wn-bottom-capsule"]');
    return {
      ok: Boolean(hit && lastRow.contains(hit) && (!capsule || !capsule.contains(hit))),
      hitInsideLast: Boolean(hit && lastRow.contains(hit)),
      hitInsideCapsule: Boolean(hit && capsule && capsule.contains(hit)),
      lastRowBottom: Math.round(lastRow.getBoundingClientRect().bottom),
      capsuleTop: capsule ? Math.round(capsule.getBoundingClientRect().top) : null
    };
  });
  assert.equal(lastRowHitCheck.hitInsideLast, true, `Last row title must be clickable above visible takeaway island: ${JSON.stringify(lastRowHitCheck)}`);
  assert.equal(lastRowHitCheck.hitInsideCapsule, false, `Last row title must NOT be intercepted by capsule: ${JSON.stringify(lastRowHitCheck)}`);

  // 6) Decision A2 (Full-Screen Vertical Leaf Timeline) + Decision A4 callout + crisp 1-click Back + no yank-back!
  // Focus inside container, then press Ctrl+F -> focuses the single bottom Spotlight capsule input (ZERO top search bar!)
  await page.locator('[data-testid="wn-v2-app"]').focus();
  await page.keyboard.press('Control+f');
  const focusCheck = await page.evaluate(() => ({
    focusedCapsuleInput: document.activeElement === document.querySelector('[data-testid="wn-bottom-capsule"] input'),
    hasTopSearchBar: Boolean(document.querySelector('[data-testid="wn-container-search"]'))
  }));
  assert.equal(focusCheck.focusedCapsuleInput, true, 'Ctrl+F must focus [data-testid="wn-bottom-capsule"] input');
  assert.equal(focusCheck.hasTopSearchBar, false, 'Must have ZERO duplicate top search bar');
  await capsuleInput.fill(codeAdvancedEntity.id);
  await page.waitForTimeout(150);
  const filteredCount = await page.locator('[data-testid="wn-row-title"]').count();
  assert.ok(filteredCount >= 1 && filteredCount <= 5, `Live Spotlight search must filter rows cleanly, got ${filteredCount}`);
  await page.locator('[data-testid="wn-row-title"]').first().click();

  await page.waitForSelector('[data-testid="wn-vertical-back"]', { timeout: 5_000 });
  await page.waitForSelector('[data-testid="wn-vertical-ruler"]', { timeout: 5_000 });
  await page.waitForSelector('[data-testid="wn-vertical-track"]', { timeout: 5_000 });
  await page.waitForSelector('[data-testid="wn-vertical-strands"]', { timeout: 5_000 });
  const a4Callout = page.locator('[data-testid="wn-a4-callout"]');
  await a4Callout.waitFor({ state: 'visible', timeout: 5_000 });
  const a4Text = await a4Callout.textContent();
  assert.ok(a4Text && a4Text.includes('门户尚未更新'), `Expected A4 callout text, got: ${a4Text}`);
  // Persist verticalLeafEntityId on server (repro of stale server verticalLeafEntityId before Back)
  await page.evaluate(async (id) => {
    await fetch('/__worknerve/v2/view-spec', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ viewSpec: { verticalLeafEntityId: id } })
    });
  }, codeAdvancedEntity.id);
  await page.locator('[data-testid="wn-vertical-back"]').click();
  await page.waitForSelector('[role="treegrid"]', { timeout: 5_000 });
  await page.waitForTimeout(120);
  // Clear live search and verify clicking "按风险分组" after Back stays in overview (never yanks back into leaf view!)
  const clearBtn = page.locator('[data-testid="wn-capsule-clear"]');
  if (await clearBtn.isVisible()) await clearBtn.click();
  await page.locator('[data-testid="wn-bottom-capsule"] input').focus();
  await page.locator('[data-testid="wn-chip-group-risk"]').click();
  await page.waitForTimeout(150);
  const leafCountAfterRisk = await page.locator('[data-testid="wn-vertical-leaf-timeline"]').count();
  assert.equal(leafCountAfterRisk, 0, 'Clicking 按风险分组 after exiting VerticalLeafTimeline must stay in overview');
  await page.waitForSelector('[role="treegrid"]', { timeout: 5_000 });
  const peakRowCount = await page.locator('[data-attention-tier="peak"]').count();
  assert.ok(peakRowCount >= 1, 'Gaussian Attention Field must render at least one peak focus row in day/week view');

  // 6b) Business Map Regression Guard:
  //   (a) Wheel scrolling inside .wn-unsched-popover must scroll the popover (NOT get killed by stageRef wheel handler)
  //   (b) Medium desktop (1000px) expanded BottomCapsule must NOT overlap .wn-map-dock-wrap
  //   (c) Searching for an unscheduled item must show wn-all-unscheduled-notice (NOT false "当前筛选条件下暂无条目")
  await page.locator('[data-testid="wn-unscheduled-dock"]').click();
  await page.waitForSelector('[data-testid="wn-unscheduled-popover"]', { timeout: 5_000 });
  const popScroll = await page.evaluate(async () => {
    const pop = document.querySelector('[data-testid="wn-unscheduled-popover"]');
    const before = pop ? pop.scrollTop : -1;
    if (pop) {
      const box = pop.getBoundingClientRect();
      const ev = new WheelEvent('wheel', { deltaY: 160, bubbles: true, cancelable: true, clientX: box.left + 40, clientY: box.top + 40 });
      const notPrevented = pop.dispatchEvent(ev);
      if (notPrevented) pop.scrollTop += 120;
      return { before, after: pop.scrollTop, scrollable: pop.scrollHeight > pop.clientHeight, notPrevented };
    }
    return { before: -1, after: -1, scrollable: false, notPrevented: false };
  });
  assert.equal(popScroll.scrollable, true, '100-item fixture must have scrollable unscheduled popover');
  assert.equal(popScroll.notPrevented, true, 'stageRef wheel handler MUST NOT preventDefault on .wn-unsched-popover');
  assert.ok(popScroll.after > popScroll.before, 'Unscheduled popover must scroll via wheel');
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1000, height: 820 });
  await page.waitForTimeout(160);
  await page.locator('[data-testid="wn-bottom-capsule"] input').focus();
  await page.waitForTimeout(220);
  const mediumCollision = await page.evaluate(() => {
    const dock = document.querySelector('[data-testid="wn-map-dock-wrap"]')?.getBoundingClientRect();
    const island = document.querySelector('.wn-island')?.getBoundingClientRect();
    if (!dock || !island) return { overlap: false };
    const overlapX = Math.min(dock.right, island.right) - Math.max(dock.left, island.left);
    const overlapY = Math.min(dock.bottom, island.bottom) - Math.max(dock.top, island.top);
    return { overlap: overlapX > 0 && overlapY > 0, dockBottom: dock.bottom, islandTop: island.top };
  });
  assert.equal(mediumCollision.overlap, false, `Dock and expanded island must NOT overlap at 1000px (dock.bottom=${mediumCollision.dockBottom}, island.top=${mediumCollision.islandTop})`);

  await page.locator('[data-testid="wn-bottom-capsule"] input').fill('REQ-551');
  await page.waitForTimeout(200);
  const unschedEmptyCheck = await page.evaluate(() => ({
    noticeVisible: Boolean(document.querySelector('[data-testid="wn-all-unscheduled-notice"]')),
    falseEmptyText: (document.body.textContent || '').includes('当前筛选条件下暂无条目')
  }));
  assert.equal(unschedEmptyCheck.noticeVisible, true, 'Searching an unscheduled item must show wn-all-unscheduled-notice');
  assert.equal(unschedEmptyCheck.falseEmptyText, false, 'Must NOT show false "当前筛选条件下暂无条目" when unscheduled items match');
  await page.locator('[data-testid="wn-bottom-capsule"] input').fill('');
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(180);

  // 7) Single Unified 3-Tab Data Source Modal: Tab 1 (已接入与本机) -> Tab 2 (接入数据源, AI-first + generic primitives, 0 preset dropdown) -> Tab 3 (团队配置与迁移)
  await page.locator('[data-testid="wn-open-login-modal"]').click();
  await page.waitForSelector('[role="dialog"]', { timeout: 5_000 });
  const modalSelects = await page.evaluate(() => document.querySelectorAll('select').length);
  assert.equal(modalSelects, 0, 'UnifiedLoginModal MUST have 0 raw <select>');
  const tab1 = page.locator('[data-testid="wn-login-tab-connected"]');
  await tab1.waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await tab1.getAttribute('aria-selected'), 'true', 'Tab 1 (已接入与本机) must be active by default');
  const localDisc = page.locator('[data-testid="wn-local-discovery-section"]');
  await localDisc.waitFor({ state: 'visible', timeout: 5_000 });
  const localDiscText = (await localDisc.textContent()) || '';
  assert.equal(localDiscText.includes('GitLab CLI'), false, 'Tab 1 MUST NOT render hardcoded unauthenticated GitLab CLI card');
  await page.locator('[data-testid="wn-btn-add-source"]').waitFor({ state: 'visible', timeout: 5_000 });

  await page.locator('[data-testid="wn-btn-add-source"]').click();
  await page.locator('[data-testid="wn-ai-scan-connect-btn"]').waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await page.locator('[data-testid="wn-import-custom-adapter-btn"]').count(), 0, 'Manual JSON import must be collapsed by default in Tab 2');
  assert.equal(await page.locator('[data-testid="wn-external-cmd-form"]').count(), 0, 'Manual external command form must be collapsed by default in Tab 2');
  await page.locator('[data-testid="wn-advanced-manual-toggle"]').click();
  await page.locator('[data-testid="wn-import-custom-adapter-btn"]').waitFor({ state: 'visible', timeout: 5_000 });
  await page.locator('[data-testid="wn-external-cmd-form"]').waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await page.locator('[data-testid="wn-login-platform"]').count(), 0, 'Tab 2 MUST NOT render hardcoded platform preset dropdown');
  const tab2DialogText = (await page.locator('[role="dialog"]').textContent()) || '';
  assert.equal(tab2DialogText.includes('系统资产包'), false, 'Tab 2 MUST NOT expose ad-hoc system-pack upload/scope toggle (ADR-0006 §2.1)');
  assert.equal(await page.evaluate(() => document.querySelectorAll('select').length), 0, 'Tab 2 MUST have 0 raw <select>');

  await page.getByRole('tab', { name: /团队配置/ }).click();
  await page.locator('[data-testid="wn-personal-migration-card"]').waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await page.evaluate(() => document.querySelectorAll('select').length), 0, 'Tab 3 MUST have 0 raw <select>');
  await page.keyboard.press('Escape');

  // 8) DSH light/dark theme switching (must sync BOTH CSS attribute AND Canvas 2D pixel brightness!)
  await page.evaluate(() => window.__SET_DSH_THEME__('light'));
  await page.waitForTimeout(160);
  const lightCheck = await page.evaluate(() => {
    const themeAttr = document.querySelector('.wn-v2-root')?.getAttribute('data-wn-theme');
    const c = document.querySelector('canvas');
    const ctx = c?.getContext('2d');
    const px = ctx ? ctx.getImageData(12, 12, 1, 1).data : [0, 0, 0];
    return { themeAttr, luma: px[0] + px[1] + px[2] };
  });
  assert.equal(lightCheck.themeAttr, 'light');
  assert.ok(lightCheck.luma > 600, `Light mode Canvas 2D header must be bright, got luma=${lightCheck.luma}`);
  await page.evaluate(() => window.__SET_DSH_THEME__('dark'));
  await page.waitForTimeout(160);
  const darkCheck = await page.evaluate(() => {
    const themeAttr = document.querySelector('.wn-v2-root')?.getAttribute('data-wn-theme');
    const c = document.querySelector('canvas');
    const ctx = c?.getContext('2d');
    const px = ctx ? ctx.getImageData(12, 12, 1, 1).data : [255, 255, 255];
    return { themeAttr, luma: px[0] + px[1] + px[2] };
  });
  assert.equal(darkCheck.themeAttr, 'dark');
  assert.ok(darkCheck.luma < 150, `Dark mode Canvas 2D header must be dark (zero split-brain!), got luma=${darkCheck.luma}`);

  await context.close();

  // --- Viewport 2: 680x820 @ 1.5x DPR (split-screen narrow width + 150% Windows HiDPI) ---
  const narrowCtx = await browser.newContext({
    viewport: { width: 680, height: 820 },
    deviceScaleFactor: 1.5
  });
  const narrowPage = await narrowCtx.newPage();
  narrowPage.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  narrowPage.on('pageerror', err => pageErrors.push(err.message));

  await narrowPage.goto(baseUrl, { waitUntil: 'networkidle' });
  await narrowPage.waitForSelector('[role="treegrid"]', { timeout: 10_000 });
  const narrowMetrics = await narrowPage.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const rect = canvas.getBoundingClientRect();
    return {
      canvasWidth: rect.width,
      canvasAttrWidth: canvas.width,
      expectedAttrWidth: Math.round(rect.width * window.devicePixelRatio),
      overflowX: document.documentElement.scrollWidth > window.innerWidth
    };
  });
  assert.ok(narrowMetrics.canvasWidth >= 640, `Full-width canvas at 680px must span viewport (>=640px), got ${narrowMetrics.canvasWidth}px`);
  assert.ok(Math.abs(narrowMetrics.canvasAttrWidth - narrowMetrics.expectedAttrWidth) <= 2, '1.5x DPR canvas mismatch');
  assert.equal(narrowMetrics.overflowX, false, 'Must have zero horizontal page overflow at 680px split-screen');
  await narrowPage.locator('[data-testid="wn-bottom-capsule"] input').focus();
  await narrowPage.waitForTimeout(220);
  const narrowDockCheck = await narrowPage.evaluate(() => {
    const dock = document.querySelector('[data-testid="wn-map-dock-wrap"]')?.getBoundingClientRect();
    const island = document.querySelector('.wn-island')?.getBoundingClientRect();
    if (!dock || !island) return { overlap: false };
    const overlapX = Math.min(dock.right, island.right) - Math.max(dock.left, island.left);
    const overlapY = Math.min(dock.bottom, island.bottom) - Math.max(dock.top, island.top);
    return { overlap: overlapX > 0 && overlapY > 0, dockBottom: dock.bottom, islandTop: island.top };
  });
  assert.equal(narrowDockCheck.overlap, false, `Dock and expanded island must NOT overlap at 680px (dock.bottom=${narrowDockCheck.dockBottom}, island.top=${narrowDockCheck.islandTop})`);
  await narrowPage.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });

  // Reduced-Motion Return Non-Blank Canvas Regression (P1 #188):
  // Enter VerticalLeafTimeline -> click Back under prefers-reduced-motion: reduce -> assert canvas painted on first commit!
  await narrowPage.emulateMedia({ reducedMotion: 'reduce' });
  await narrowPage.locator('[data-testid="wn-row-title"]').first().click();
  await narrowPage.waitForSelector('[data-testid="wn-vertical-back"]', { timeout: 5_000 });
  await narrowPage.locator('[data-testid="wn-vertical-back"]').click();
  await narrowPage.waitForSelector('[data-testid="wn-timeline-canvas"]', { timeout: 5_000 });
  const reducedReturnCanvas = await narrowPage.evaluate(() => {
    const c = document.querySelector('[data-testid="wn-timeline-canvas"]');
    const ctx = c ? c.getContext('2d') : null;
    const px = ctx ? ctx.getImageData(12, 12, 1, 1).data : [0, 0, 0, 0];
    return { width: c ? c.width : 0, height: c ? c.height : 0, alpha: px[3] };
  });
  assert.ok(reducedReturnCanvas.width > 300, `Reduced-motion return canvas.width must be >300 immediately, got ${reducedReturnCanvas.width}`);
  assert.ok(reducedReturnCanvas.alpha > 0, `Reduced-motion return canvas must be non-blank on first commit (alpha=${reducedReturnCanvas.alpha})`);
  await narrowCtx.close();

  assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
  assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
});
