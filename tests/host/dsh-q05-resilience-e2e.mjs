// Formal Q-05 / FR-11 / FR-13 Real-DSH Host Lifecycle & Resilience E2E Verification.
// Runs against real installed Windows Desktop DSH (`WORKNERVE_DSH_DESKTOP_ROOT`, e.g. `D:\tools\dsh`)
// via headless Playwright inside a strictly isolated temporary `DSH_HOME`:
//   1. Repeated Mount/Unmount Leak Check:
//      14 rapid mount/unmount switches between DSH Chat (`会话`) and Business Map (`业务地图` / `需求动态`)
//      + 12 open/close cycles of Space Governance Drawer (`[data-space-drawer]`).
//      Asserts 0 `pageErrors`, 0 `consoleErrors`, bounded DOM node count, and 0 leaked/growing
//      `EventSource` connections (verified via window EventSource hook + Playwright network SSE tracking
//      + PerformanceResourceTiming).
//   2. XSS & Malicious String Rendering Safety:
//      Renders an installed Enterprise Adapter containing XSS payloads
//      (`<img src=x onerror="window.__xss=1">`, `<script>window.__xss=2</script>`)
//      in requirement titles, source labels, and a created personal layer name.
//      Asserts `window.__xss === undefined`, zero `<img src="x">` DOM injection, and literal escaped text.
//   3. Super-Long Title (180-char CJK + Latin) & 780x800 Narrow Overflow Guard:
//      Renders 180-char CJK + Latin titles at `780x800` viewport across Business Map, Inspector,
//      and Space Governance Drawer. Asserts `0px` horizontal document overflow and zero clipped
//      primary action buttons.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { dismissDshPreview } from './atlas-ui-helpers.mjs';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { assembleEnterpriseSubstrate } from '../../packages/worknerve/src/domains/integration/workshop-lifecycle.ts';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const distDshDir = resolve(repoRoot, 'packages/dsh-plugin/dist/dsh');
const distWorkshopDir = resolve(repoRoot, 'packages/dsh-plugin/dist/dsh-workshop');
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
const exePath = join(desktopRoot, 'DeepSeek Harness.exe');
const cliPath = join(desktopRoot, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');

assert.ok(existsSync(distDshDir), `Missing built bundle: ${distDshDir}`);
assert.ok(existsSync(distWorkshopDir), `Missing built workshop bundle: ${distWorkshopDir}`);
assert.ok(existsSync(exePath), `Missing Desktop DSH executable: ${exePath}`);

const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

// Exact XSS & malicious payloads
const XSS_IMG_PAYLOAD = '<img src=x onerror="window.__xss=1">';
const XSS_SCRIPT_PAYLOAD = '<script>window.__xss=2</script>';
const XSS_REQ_TITLE = `REQ-XSS 安全呈现核验 ${XSS_IMG_PAYLOAD} ${XSS_SCRIPT_PAYLOAD}`;
const XSS_SOURCE_LABEL = `恶意门户源 ${XSS_IMG_PAYLOAD} ${XSS_SCRIPT_PAYLOAD}`;
const XSS_PERSONAL_LAYER_TITLE = `个人风险层 ${XSS_IMG_PAYLOAD} ${XSS_SCRIPT_PAYLOAD}`;

// Exact 180-char CJK + Latin super-long strings (including long unbroken Latin tokens)
const LONG_SEED = '超长标题窄屏防溢出压测_CrossBorderSettlementGateway_IdempotentFailover_2026_跨时区清算对账与自动熔断治理闭环_';
const LONG_180_REQ_TITLE = LONG_SEED.repeat(4).slice(0, 180);
const LONG_180_SOURCE_LABEL = ('长标签数据源_EnterpriseCorePortal_HighAvailabilityObservability_2026_' + LONG_SEED).repeat(3).slice(0, 180);
assert.equal(LONG_180_REQ_TITLE.length, 180, 'Expected exact 180-char requirement title');
assert.equal(LONG_180_SOURCE_LABEL.length, 180, 'Expected exact 180-char source label');

function listenServer(server) {
  return new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      res({ port: addr.port, host: `127.0.0.1:${addr.port}`, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(r => (server ? server.close(() => r()) : r()));
}

async function killTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  try { proc.kill('SIGTERM'); } catch {}
  await new Promise(r => setTimeout(r, 400));
  if (proc.exitCode === null && proc.pid) {
    await new Promise(done => {
      const killer = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      });
      killer.on('exit', () => done());
      killer.on('error', () => done());
    });
  }
}

const tempHome = await mkdtemp(join(await realpath(tmpdir()), 'wn-q05-resilience-e2e-'));
let portalServer;
let dshProc;
let browser;
let context;
let page;
let origin = '';
let dshStderr = '';
const pageErrors = [];
const consoleErrors = [];
const activeSseRequests = new Set();
let totalSseNetworkOpens = 0;

try {
  // 1. Local loopback synthetic enterprise portal serving XSS payloads + 180-char CJK/Latin records
  portalServer = createHttpServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/portal/api/requirements') {
      return json(200, {
        data: {
          hasMore: false,
          records: [
            {
              storyId: 'REQ-XSS-01',
              storyCode: 'REQ-XSS-01',
              storyName: XSS_REQ_TITLE,
              stateId: 'IN_DEV',
              releaseDay: '2026-12-28',
              ownerName: '周岚'
            },
            {
              storyId: 'REQ-LONG-180',
              storyCode: 'REQ-LONG-180',
              storyName: LONG_180_REQ_TITLE,
              stateId: 'IN_QA',
              releaseDay: '2026-12-29',
              ownerName: '林晓'
            },
            {
              storyId: 'REQ-CORE-03',
              storyCode: 'REQ-CORE-03',
              storyName: '清结算 T+1 批处理窗口与异常对账监控',
              stateId: 'IN_DEV',
              releaseDay: '2026-12-30',
              ownerName: '赵清'
            },
            {
              storyId: 'REQ-HIST-04',
              storyCode: 'REQ-HIST-04',
              storyName: '历史双活演练归档基线核对',
              stateId: 'DONE',
              releaseDay: '2026-12-18',
              ownerName: '周岚'
            }
          ]
        }
      });
    }

    if (url.pathname === '/portal/api/todos') {
      return json(200, {
        data: {
          list: [
            {
              tid: 'TASK-XSS-101',
              taskCode: 'TASK-XSS-101',
              storyRef: 'REQ-XSS-01',
              summary: `子任务 ${XSS_IMG_PAYLOAD} ${XSS_SCRIPT_PAYLOAD}`,
              category: 'dev',
              stateId: 'IN_DEV',
              worker: '周岚',
              dueDay: '2026-12-27'
            },
            {
              tid: 'TASK-LONG-102',
              taskCode: 'TASK-LONG-102',
              storyRef: 'REQ-LONG-180',
              summary: LONG_180_REQ_TITLE,
              category: 'qa',
              stateId: 'BLOCKED',
              worker: '林晓',
              dueDay: '2026-12-28'
            },
            {
              tid: 'TODO-OPS-901',
              taskCode: 'TODO-OPS-901',
              summary: `独立待办 ${XSS_SCRIPT_PAYLOAD}`,
              category: 'ops',
              stateId: 'IN_DEV',
              worker: '周岚',
              dueDay: '2026-12-29'
            }
          ]
        }
      });
    }

    if (url.pathname === '/portal-long/api/requirements') {
      return json(200, { data: { hasMore: false, records: [] } });
    }

    return json(200, { status: 'ok' });
  });

  const portalAddr = await listenServer(portalServer);

  // 2. Setup strictly isolated DSH_HOME profile with built WorkNerve plugin + offline mock LLM
  const profileDir = join(tempHome, 'profiles', 'q05-resilience');
  const wnPkgDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-plugin');
  const wnWsPkgDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-workshop-plugin');
  const mockLlmDir = join(profileDir, 'node_modules', 'q05-mock-llm');
  await Promise.all([
    mkdir(wnPkgDir, { recursive: true }),
    mkdir(wnWsPkgDir, { recursive: true }),
    mkdir(mockLlmDir, { recursive: true })
  ]);
  await cp(distDshDir, wnPkgDir, { recursive: true });
  await cp(distWorkshopDir, wnWsPkgDir, { recursive: true });

  await writeFile(join(mockLlmDir, 'package.json'), JSON.stringify({
    name: 'q05-mock-llm', version: '0.0.0', type: 'module', exports: { '.': './index.js' }
  }));
  await writeFile(join(mockLlmDir, 'index.js'), `
export const name = 'q05-mock-llm';
export const inject = ['llm'];
export async function apply(ctx) {
  ctx.llm.registerAdapter(['q05-mock'], {
    providerInfo(p) { return { id: p, name: 'Q05 Mock', enabled: true }; },
    providerRetryPolicy() { return undefined; },
    capabilities() { return { streaming: true, toolCalling: true }; },
    imageRequestTarget(_p, _m, img) { return { width: img.width, height: img.height, maxImageBytes: img.bytes, imageTargetBytes: img.bytes }; },
    async listModels(p) { return [{ id: 'mock-1', name: 'Mock 1', provider: p }]; },
    async resolveModel(p, m) { return { provider: p, id: m, name: m }; },
    async prepareCall(p, m) {
      return {
        model: { provider: p, id: m, name: m },
        stream: () => (async function* () {
          const text = 'Q05 offline mock response';
          yield { type: 'block-start', index: 0, blockType: 'text' };
          yield { type: 'text-delta', index: 0, text };
          yield { type: 'block-end', index: 0, block: { type: 'text', text } };
          yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 8, outputTokens: 8 } };
        })()
      };
    }
  });
}
`);

  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'q05-resilience-profile',
    private: true,
    dependencies: {
      '@worknerve/dsh-plugin': '0.1.0',
      '@worknerve/dsh-workshop-plugin': '0.1.0',
      'q05-mock-llm': '0.0.0'
    },
    dsh: {
      profile: {
        bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@worknerve/dsh-plugin', '@worknerve/dsh-workshop-plugin']
      }
    }
  }, null, 2));

  await writeFile(join(profileDir, 'cordis.patch.yml'), [
    '- id: session-log-deepseek\n  disabled: true',
    '- id: session-telemetry-otel\n  disabled: true',
    '- id: otel\n  disabled: true',
    '- id: web-search-deepseek\n  disabled: true',
    '- id: llm-deepseek\n  disabled: true',
    '- id: llm-deepseek-account\n  disabled: true',
    '- id: llm-pi-ai\n  disabled: true',
    '- id: session-title-llm\n  disabled: true',
    '- id: agent-default-model\n  config:\n    provider: q05-mock\n    model: mock-1',
    '- insert:\n    - id: q05-mock-llm\n      name: q05-mock-llm'
  ].join('\n') + '\n');

  // Assemble valid Enterprise Adapter package containing XSS & 180-char source labels
  const assembled = await assembleEnterpriseSubstrate({
    packageId: 'enterprise.acme.q05resilience',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    topology: [
      {
        instanceId: 'inst-xss-portal',
        sourceInstanceId: 'portal-xss',
        pluginId: 'enterprise.acme.q05portal',
        pluginVersion: '1.0.0',
        label: XSS_SOURCE_LABEL,
        targetPlatformVersion: 'pms-v2',
        authMode: 'public',
        allowedHosts: [portalAddr.host],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {
          baseUrl: portalAddr.baseUrl,
          reqEndpoint: {
            method: 'POST',
            path: '/portal/api/requirements',
            itemsPath: 'data.records',
            hasMorePath: 'data.hasMore',
            fieldMap: {
              id: 'storyId',
              displayId: 'storyCode',
              title: 'storyName',
              status: 'stateId',
              plannedDate: 'releaseDay',
              owner: 'ownerName'
            },
            statusMap: {
              IN_DEV: { phase: 'implementation', completion: 'not-complete' },
              IN_QA: { phase: 'verification', completion: 'not-complete' },
              DONE: { phase: 'release', completion: 'complete' }
            }
          },
          todoEndpoint: {
            method: 'GET',
            path: '/portal/api/todos',
            itemsPath: 'data.list',
            fieldMap: {
              id: 'tid',
              displayId: 'taskCode',
              title: 'summary',
              taskType: 'category',
              status: 'stateId',
              plannedDate: 'dueDay',
              assignee: 'worker',
              requirementRef: 'storyRef'
            },
            statusMap: {
              IN_DEV: { phase: 'implementation', completion: 'not-complete' },
              BLOCKED: { phase: 'blocked', completion: 'not-complete' }
            }
          }
        }
      },
      {
        instanceId: 'inst-long-portal',
        sourceInstanceId: 'portal-long-180',
        pluginId: 'enterprise.acme.q05long',
        pluginVersion: '1.0.0',
        label: LONG_180_SOURCE_LABEL,
        targetPlatformVersion: 'pms-v2',
        authMode: 'public',
        allowedHosts: [portalAddr.host],
        allowedOperations: ['portal.req.query'],
        scopeConfig: {
          baseUrl: portalAddr.baseUrl,
          reqEndpoint: {
            method: 'GET',
            path: '/portal-long/api/requirements',
            itemsPath: 'data.records',
            hasMorePath: 'data.hasMore',
            fieldMap: { id: 'storyId', displayId: 'storyCode', title: 'storyName', status: 'stateId' },
            statusMap: { IN_DEV: { phase: 'implementation', completion: 'not-complete' } }
          }
        }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    consumptionHints: [],
    fixtures: [],
    standards: [
      {
        standardId: 'std-q05-sec',
        version: '1.0.0',
        category: 'security',
        title: `安全规范 ${XSS_SCRIPT_PAYLOAD}`,
        summary: LONG_180_REQ_TITLE,
        rules: [`禁止未转义输出 ${XSS_IMG_PAYLOAD}`]
      }
    ],
    authorities: [
      {
        declarationId: 'auth-q05-portal',
        sourceInstanceId: 'portal-xss',
        entityKind: 'work.requirement',
        authoritativeFields: ['title', 'plannedDate'],
        groupKey: 'auth'
      }
    ],
    layers: [],
    evidenceRefs: ['q05-e2e']
  });
  assert.equal(assembled.ok, true, `assembleEnterpriseSubstrate failed: ${JSON.stringify(assembled)}`);

  const adapterSourceDir = join(tempHome, 'q05-adapter-pkg');
  await mkdir(adapterSourceDir, { recursive: true });
  await writeFile(join(adapterSourceDir, 'manifest.json'), JSON.stringify(assembled.value.manifest, null, 2));
  await writeFile(
    join(adapterSourceDir, 'package.json'),
    JSON.stringify(
      {
        name: '@worknerve-enterprise/acme-q05',
        version: '1.0.0',
        private: true,
        type: 'module',
        worknerveAdapter: true,
        worknerveSdkRange: '^1.0.0'
      },
      null,
      2
    )
  );

  // 3. Boot real Desktop DSH in headless node mode with isolated DSH_HOME
  dshProc = spawn(
    exePath,
    ['--expose-internals', cliPath, '--profile', 'q05-resilience', '--host', '127.0.0.1', '--port', '0', '--no-open'],
    {
      cwd: tempHome,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        PATH: process.env.PATH,
        TEMP: tempHome,
        TMP: tempHome,
        USERPROFILE: tempHome,
        HOME: tempHome,
        DSH_HOME: tempHome,
        ELECTRON_RUN_AS_NODE: '1'
      }
    }
  );

  let dshUrl = '';
  dshProc.stdout.on('data', chunk => {
    for (const line of chunk.toString('utf8').split('\n')) {
      const m = /^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/.exec(line.trim());
      if (m) dshUrl = m[1];
    }
  });
  dshProc.stderr.on('data', chunk => { dshStderr += chunk.toString('utf8'); });

  const bootStart = Date.now();
  while (!dshUrl && Date.now() - bootStart < 30_000) await new Promise(r => setTimeout(r, 150));
  assert.ok(dshUrl, `DSH failed to boot within 30s. stderr: ${dshStderr.slice(-600)}`);
  origin = new URL(dshUrl).origin;

  // 4. Launch headless Playwright with EventSource tracker + XSS hooks + SSE network tracker
  const launchArgs = ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server', '--disable-gpu'];
  for (const opts of [
    { channel: 'chrome', headless: true, args: launchArgs },
    { channel: 'msedge', headless: true, args: launchArgs },
    { headless: true, args: launchArgs }
  ]) {
    try { browser = await chromium.launch(opts); break; } catch {}
  }
  assert.ok(browser, 'Failed to launch headless Chromium');

  context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1360, height: 860 },
    serviceWorkers: 'block'
  });
  await context.route('**/*', route => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith(origin) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
      return route.continue();
    }
    return route.abort();
  });

  page = await context.newPage();
  page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  const isWorkNerveSseUrl = u =>
    u.includes('/__worknerve_next/events') || u.includes('/__worknerve_enterprise/events');

  page.on('request', req => {
    if (isWorkNerveSseUrl(req.url())) {
      totalSseNetworkOpens += 1;
      activeSseRequests.add(req);
    }
  });
  page.on('requestfinished', req => activeSseRequests.delete(req));
  page.on('requestfailed', req => activeSseRequests.delete(req));

  await page.addInitScript(() => {
    window.__xss = undefined;
    const NativeES = window.EventSource;
    const entries = [];
    class TrackedEventSource extends NativeES {
      constructor(url, init) {
        super(url, init);
        entries.push({ url: String(url), es: this, createdAt: performance.now() });
        window.__WN_ES_HOOK__.totalCreated += 1;
      }
      close() {
        if (this.readyState !== NativeES.CLOSED) {
          window.__WN_ES_HOOK__.totalClosed += 1;
        }
        return super.close();
      }
    }
    window.__WN_ES_HOOK__ = {
      totalCreated: 0,
      totalClosed: 0,
      snapshot() {
        const isMapStream = u => {
          try {
            const parsed = new URL(u, window.location.origin);
            return parsed.pathname === '/__worknerve_next/events' && !parsed.searchParams.has('bindings');
          } catch {
            return u.endsWith('/__worknerve_next/events');
          }
        };
        const isBindingsStream = u => u.includes('/__worknerve_next/events') && u.includes('bindings=1');
        const isEnterpriseStream = u => u.includes('/__worknerve_enterprise/events');
        const worknerveEntries = entries.filter(
          e => e.url.includes('/__worknerve_next/events') || e.url.includes('/__worknerve_enterprise/events')
        );
        const openWorknerve = worknerveEntries.filter(e => e.es.readyState !== NativeES.CLOSED);
        const openMapStreams = openWorknerve.filter(e => isMapStream(e.url));
        const openBindingsStreams = openWorknerve.filter(e => isBindingsStream(e.url));
        const openEnterpriseStreams = openWorknerve.filter(e => isEnterpriseStream(e.url));
        const openAll = entries.filter(e => e.es.readyState !== NativeES.CLOSED);
        const perfSseCount = performance
          .getEntriesByType('resource')
          .filter(r => r.name.includes('/__worknerve_next/events') || r.name.includes('/__worknerve_enterprise/events'))
          .length;
        return {
          totalCreated: this.totalCreated,
          totalClosed: this.totalClosed,
          worknerveCreated: worknerveEntries.length,
          openWorknerveCount: openWorknerve.length,
          openMapStreamCount: openMapStreams.length,
          openBindingsStreamCount: openBindingsStreams.length,
          openEnterpriseStreamCount: openEnterpriseStreams.length,
          openWorknerveUrls: openWorknerve.map(e => e.url),
          openAllCount: openAll.length,
          perfSseCount
        };
      }
    };
    window.EventSource = TrackedEventSource;
  });

  await page.goto(dshUrl, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);

  // Day-1 workspace grant & Adapter pull-install via real UI
  const navMapBtn = page.getByRole('button', { name: '需求动态' }).first();
  await expect(navMapBtn).toBeVisible({ timeout: 15_000 });
  await navMapBtn.click();

  const revokedGate = page.locator('[data-mp-state="revoked"]');
  await expect(revokedGate).toBeVisible({ timeout: 15_000 });
  await revokedGate.locator('[data-mp-grant]').click();

  const welcomeStageA = page.locator('[data-enterprise-welcome]');
  await expect(welcomeStageA).toBeVisible({ timeout: 15_000 });
  // Clear the single expected pre-grant 403 console message if browser logged resource 403 before grant
  consoleErrors.length = 0;

  await welcomeStageA.locator('[data-open-workshop-status]').click();
  const spaceDrawer = page.locator('[data-space-drawer]');
  await expect(spaceDrawer).toBeVisible({ timeout: 10_000 });

  const installBox = spaceDrawer.locator('[data-install-from-source]');
  await installBox.locator('[data-pull-source-input]').fill(adapterSourceDir);
  await installBox.locator('[data-pull-stage-btn]').click();
  await expect(installBox.locator('[data-staged-sdk-status="compatible"]')).toBeVisible({ timeout: 10_000 });
  await installBox.locator('[data-pull-approve-btn]').click();
  await expect(installBox.locator('[data-staged-pull-card]')).toBeHidden({ timeout: 15_000 });

  if (await spaceDrawer.isVisible().catch(() => false)) {
    await spaceDrawer.locator('[data-space-drawer-close]').click();
    await expect(spaceDrawer).toBeHidden({ timeout: 5_000 });
  }

  // Trigger baseline sync and create the XSS personal custom layer via authenticated Owner endpoint
  const syncResp = await (await context.request.post(`${origin}/__worknerve_enterprise/owner/sync`, {
    headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
    data: { force: true }
  })).json();
  assert.equal(syncResp.ok, true, `Baseline sync failed: ${JSON.stringify(syncResp)}`);

  const saveLayerResp = await (await context.request.post(`${origin}/__worknerve_enterprise/personal-layers`, {
    headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
    data: {
      action: 'save',
      spec: {
        layerId: 'q05-xss-layer',
        version: '1',
        title: XSS_PERSONAL_LAYER_TITLE,
        description: LONG_180_REQ_TITLE,
        presentation: 'badge-alert',
        defaultVisible: true,
        order: 55,
        groupKey: 'personal',
        filter: { entityKinds: ['work.requirement'] }
      }
    }
  })).json();
  assert.equal(saveLayerResp.ok, true, `Failed to save XSS personal layer: ${JSON.stringify(saveLayerResp)}`);

  const mapApp = page.locator('[data-mp-app]');
  await expect(mapApp).toBeVisible({ timeout: 15_000 });
  await expect(mapApp).toContainText('REQ-XSS 安全呈现核验', { timeout: 15_000 });

  async function openSpaceGovernanceDrawer() {
    const trigger = mapApp.locator('button[data-open-workshop]').first();
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await trigger.click();
    const studioPop = page.locator('[data-workshop-studio]');
    if (!(await spaceDrawer.isVisible().catch(() => false))) {
      await expect(studioPop).toBeVisible({ timeout: 10_000 });
      await studioPop.locator('[data-open-space-drawer]').click();
    }
    await expect(spaceDrawer).toBeVisible({ timeout: 10_000 });
  }

  async function closeSpaceGovernanceDrawer() {
    await spaceDrawer.locator('[data-space-drawer-close]').click();
    await expect(spaceDrawer).toBeHidden({ timeout: 10_000 });
  }

  async function openRequirementInspector(reqId, exactTitle, titlePattern) {
    const inspectorLoc = mapApp.locator('.wn-inspector').first();
    const backOverview = mapApp.getByRole('button', { name: '返回总览' }).first();
    if (await backOverview.isVisible().catch(() => false)) {
      await backOverview.click();
      await page.waitForTimeout(250);
    }
    const expandIdx = mapApp.locator('button[aria-label="展开需求索引"]').first();
    if (await expandIdx.isVisible().catch(() => false)) {
      await expandIdx.click();
      const popIdx = mapApp.locator('.pop-index');
      await expect(popIdx).toBeVisible({ timeout: 5_000 });
      await popIdx.getByRole('button', { name: titlePattern }).first().click();
    } else {
      await mapApp.getByRole('button', { name: titlePattern }).first().click();
    }
    await page.waitForTimeout(350);
    if (!(await inspectorLoc.isVisible().catch(() => false))) {
      const exactHeadingBtn = mapApp.getByRole('button', { name: exactTitle, exact: true }).first();
      if (await exactHeadingBtn.isVisible().catch(() => false)) {
        await exactHeadingBtn.click();
      } else {
        const detailBtn = mapApp.getByRole('button', { name: '查看当前对象详情' }).first();
        if (await detailBtn.isVisible().catch(() => false)) await detailBtn.click();
      }
    }
    await expect(inspectorLoc).toBeVisible({ timeout: 10_000 });
    await expect(mapApp.locator(`[data-report-data-anomaly="${reqId}"]`)).toBeVisible({ timeout: 10_000 });
    return inspectorLoc;
  }

  // =========================================================================
  // PART 1 · XSS & Malicious String Rendering Safety
  // =========================================================================
  // 1a) Requirement title XSS rendered literally on Business Map & Inspector
  await expect(mapApp).toContainText(XSS_IMG_PAYLOAD);
  await expect(mapApp).toContainText(XSS_SCRIPT_PAYLOAD);

  const inspector = await openRequirementInspector('REQ-XSS-01', XSS_REQ_TITLE, /REQ-XSS 安全呈现核验/);
  await expect(inspector).toContainText(XSS_IMG_PAYLOAD);
  await expect(inspector).toContainText(XSS_SCRIPT_PAYLOAD);
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden({ timeout: 5_000 });

  // 1b) Source label XSS & Personal layer name XSS rendered literally in Space Governance Drawer
  await openSpaceGovernanceDrawer();
  await expect(spaceDrawer).toContainText(XSS_SOURCE_LABEL);
  const xssLayerRow = spaceDrawer.locator('[data-personal-layer-row="q05-xss-layer"]');
  await expect(xssLayerRow).toBeVisible({ timeout: 10_000 });
  await expect(xssLayerRow).toContainText(XSS_IMG_PAYLOAD);
  await expect(xssLayerRow).toContainText(XSS_SCRIPT_PAYLOAD);
  await closeSpaceGovernanceDrawer();

  // 1c) Also verify Unified Lens (`图层`) popover renders personal layer XSS title safely as escaped text
  const lensBtn = mapApp.getByRole('button', { name: '图层' }).first();
  if (await lensBtn.isVisible().catch(() => false)) {
    await lensBtn.click();
    const openPop = mapApp.locator('.wn-pop').first();
    await expect(openPop).toBeVisible({ timeout: 5_000 });
    await expect(openPop).toContainText(XSS_IMG_PAYLOAD);
    await page.keyboard.press('Escape');
  }

  // Return to overview before starting mount/unmount cycles so all 4 requirements render in overview
  const returnOverviewAfterPart1 = mapApp.getByRole('button', { name: '返回总览' }).first();
  if (await returnOverviewAfterPart1.isVisible().catch(() => false)) {
    await returnOverviewAfterPart1.click();
    await expect(mapApp).toContainText('REQ-CORE-03', { timeout: 10_000 });
  }

  const xssCheck = await page.evaluate(() => ({
    xssGlobal: window.__xss,
    injectedImgCount: document.querySelectorAll('img[src="x"]').length,
    injectedScriptCount: Array.from(document.querySelectorAll('script')).filter(s =>
      (s.textContent || '').includes('window.__xss')
    ).length
  }));
  assert.equal(xssCheck.xssGlobal, undefined, `XSS executed! window.__xss=${xssCheck.xssGlobal}`);
  assert.equal(xssCheck.injectedImgCount, 0, 'Found unescaped <img src="x"> element in DOM');
  assert.equal(xssCheck.injectedScriptCount, 0, 'Found unescaped <script>window.__xss</script> element in DOM');
  console.log(`[Q-05 1/3 PASS] XSS & malicious strings safely escaped across Map, Inspector, Lens & Drawer (${elapsed()})`);

  // =========================================================================
  // PART 2 · Repeated Mount/Unmount Leak Check (14 Chat<->Map switches + 12 Drawer cycles)
  // =========================================================================
  const TOTAL_SWITCH_CYCLES = 14;
  const TOTAL_DRAWER_CYCLES = 12;

  // Baseline after warm mount
  await page.waitForTimeout(200);
  const warmMountedStats = await page.evaluate(() => ({
    domNodes: document.getElementsByTagName('*').length,
    es: window.__WN_ES_HOOK__.snapshot()
  }));
  assert.ok(
    warmMountedStats.es.openWorknerveCount >= 1 && warmMountedStats.es.openWorknerveCount <= 2,
    `Expected 1..2 active WorkNerve EventSources when mounted, got ${JSON.stringify(warmMountedStats.es)}`
  );

  const cycleMetrics = [];
  for (let cycle = 1; cycle <= TOTAL_SWITCH_CYCLES; cycle += 1) {
    // Perform Space Governance Drawer open/close cycle for first 12 switches
    if (cycle <= TOTAL_DRAWER_CYCLES) {
      await openSpaceGovernanceDrawer();
      await closeSpaceGovernanceDrawer();
    }

    // Switch from Business Map (`业务地图`) -> DSH Chat (`会话`)
    const exitToChatBtn = mapApp.locator('button[data-exit-workspace]').first();
    await expect(exitToChatBtn).toBeVisible({ timeout: 10_000 });
    await exitToChatBtn.click();

    await expect(mapApp).toHaveCount(0, { timeout: 10_000 });
    const composer = page.locator('[data-composer-input="true"]').first();
    await expect(composer).toBeVisible({ timeout: 10_000 });

    const unmountedEs = await page.evaluate(() => window.__WN_ES_HOOK__.snapshot());
    assert.equal(
      unmountedEs.openMapStreamCount,
      0,
      `Leaked Business Map EventSource (/__worknerve_next/events) on unmount cycle #${cycle}: ${JSON.stringify(unmountedEs)}`
    );
    assert.ok(
      unmountedEs.openEnterpriseStreamCount <= 1 && unmountedEs.openBindingsStreamCount <= 1 && unmountedEs.openWorknerveCount <= 2,
      `Growing WorkNerve EventSources while in Chat on cycle #${cycle}: ${JSON.stringify(unmountedEs)}`
    );
    assert.equal(
      unmountedEs.totalCreated - unmountedEs.totalClosed,
      unmountedEs.openAllCount,
      `Unclosed EventSource handle discrepancy on cycle #${cycle}: ${JSON.stringify(unmountedEs)}`
    );

    // Switch back from DSH Chat (`会话`) -> Business Map (`需求动态` / `业务地图`)
    await navMapBtn.click();
    await expect(mapApp).toBeVisible({ timeout: 15_000 });
    await expect(mapApp).toContainText('REQ-CORE-03', { timeout: 15_000 });

    const mountedStats = await page.evaluate(() => ({
      domNodes: document.getElementsByTagName('*').length,
      es: window.__WN_ES_HOOK__.snapshot()
    }));
    assert.equal(
      mountedStats.es.openMapStreamCount,
      1,
      `Expected exact 1 Business Map EventSource on remount cycle #${cycle}: ${JSON.stringify(mountedStats.es)}`
    );
    assert.ok(
      mountedStats.es.openEnterpriseStreamCount <= 1 && mountedStats.es.openWorknerveCount <= 2,
      `Growing/leaked EventSource on remount cycle #${cycle}: ${JSON.stringify(mountedStats.es)}`
    );
    assert.ok(
      activeSseRequests.size <= 2,
      `Leaked active SSE HTTP connections on cycle #${cycle}: active=${activeSseRequests.size}`
    );

    cycleMetrics.push({
      cycle,
      domNodes: mountedStats.domNodes,
      openEs: mountedStats.es.openWorknerveCount,
      activeNetworkSse: activeSseRequests.size
    });
  }

  const firstCycleDom = cycleMetrics[0].domNodes;
  const midCycleDom = cycleMetrics[6].domNodes;
  const lastCycleDom = cycleMetrics[cycleMetrics.length - 1].domNodes;
  const domDrift = lastCycleDom - firstCycleDom;
  const finalEs = await page.evaluate(() => window.__WN_ES_HOOK__.snapshot());

  assert.ok(
    Math.abs(domDrift) <= 160,
    `Unbounded DOM node growth across ${TOTAL_SWITCH_CYCLES} cycles: cycle1=${firstCycleDom}, cycle7=${midCycleDom}, cycle14=${lastCycleDom} (drift=${domDrift})`
  );
  assert.equal(pageErrors.length, 0, `Unexpected pageErrors during mount/unmount cycles: ${JSON.stringify(pageErrors)}`);
  assert.equal(consoleErrors.length, 0, `Unexpected consoleErrors during mount/unmount cycles: ${JSON.stringify(consoleErrors)}`);

  console.log(
    `[Q-05 2/3 PASS] ${TOTAL_SWITCH_CYCLES} Chat<->Map switches + ${TOTAL_DRAWER_CYCLES} Drawer cycles: ` +
    `domNodes(c1=${firstCycleDom}, c7=${midCycleDom}, c14=${lastCycleDom}, drift=${domDrift}) | ` +
    `EventSource(created=${finalEs.worknerveCreated}, closed=${finalEs.totalClosed}, activeMounted=${finalEs.openWorknerveCount}, activeNetworkSse=${activeSseRequests.size}, perfEntries=${finalEs.perfSseCount}) | ` +
    `pageErrors=0, consoleErrors=0 (${elapsed()})`
  );

  // =========================================================================
  // PART 3 · Super-Long 180-char Title & 780x800 Narrow Viewport Overflow Guard
  // =========================================================================
  await page.setViewportSize({ width: 780, height: 800 });
  await page.waitForTimeout(350);

  async function measureViewportLayout(surfaceLabel, buttonSelectors) {
    return page.evaluate(({ label, selectors }) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const docScrollW = document.documentElement.scrollWidth;
      const bodyScrollW = document.body ? document.body.scrollWidth : 0;
      const horizontalOverflowPx = Math.max(0, docScrollW - vw, bodyScrollW - vw);
      const wn = document.querySelector('[data-mp-app]');
      const wnRect = wn ? wn.getBoundingClientRect() : null;
      const wnOverflowPx = wn ? Math.max(0, wn.scrollWidth - wn.clientWidth) : 0;

      const checkedButtons = [];
      const clippedButtons = [];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (!el) {
          clippedButtons.push({ selector: sel, reason: 'missing' });
          continue;
        }
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const visible = r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
        const clippedHorizontally = r.left < -0.5 || r.right > vw + 0.5;
        const info = {
          selector: sel,
          left: Math.round(r.left * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          top: Math.round(r.top * 10) / 10,
          bottom: Math.round(r.bottom * 10) / 10,
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10
        };
        checkedButtons.push(info);
        if (!visible || clippedHorizontally) {
          clippedButtons.push({ ...info, reason: !visible ? 'not-visible' : `clipped-x(vw=${vw})` });
        }
      }

      return {
        surface: label,
        vw,
        vh,
        docScrollW,
        bodyScrollW,
        horizontalOverflowPx,
        wnOverflowPx,
        wnWidth: wnRect ? Math.round(wnRect.width) : 0,
        checkedButtons,
        clippedButtons
      };
    }, { label: surfaceLabel, selectors: buttonSelectors });
  }

  // 3a) Business Map at 780x800 with 180-char CJK + Latin title rendered
  await expect(mapApp).toBeVisible();
  const mapLayout = await measureViewportLayout('business-map-780x800', [
    '[data-mp-app] button[data-exit-workspace]',
    '[data-mp-app] button[data-open-workshop]',
    '[data-mp-app] button.wn-updated'
  ]);
  assert.equal(mapLayout.vw, 780);
  assert.equal(mapLayout.vh, 800);
  assert.equal(
    mapLayout.horizontalOverflowPx,
    0,
    `Business Map horizontal overflow at 780x800: ${JSON.stringify(mapLayout)}`
  );
  assert.equal(
    mapLayout.wnOverflowPx,
    0,
    `Business Map .wn container overflow at 780x800: ${JSON.stringify(mapLayout)}`
  );
  assert.deepEqual(
    mapLayout.clippedButtons,
    [],
    `Clipped primary header buttons on Business Map at 780x800: ${JSON.stringify(mapLayout.clippedButtons)}`
  );

  // 3b) Inspector at 780x800 displaying the 180-char CJK + Latin requirement title (`REQ-LONG-180`)
  await openRequirementInspector('REQ-LONG-180', LONG_180_REQ_TITLE, /REQ-LONG-180|超长标题窄屏防溢出压测/);
  await expect(inspector).toContainText(LONG_180_REQ_TITLE);

  const inspectorLayout = await measureViewportLayout('inspector-780x800', [
    '[data-mp-app] .wn-inspector .wn-pop-title button.wn-ctl',
    '[data-mp-app] .wn-inspector [data-report-data-anomaly="REQ-LONG-180"]'
  ]);
  const inspectorBoxOverflow = await inspector.evaluate(el => Math.max(0, el.scrollWidth - el.clientWidth));
  assert.equal(
    inspectorLayout.horizontalOverflowPx,
    0,
    `Document horizontal overflow with Inspector open at 780x800: ${JSON.stringify(inspectorLayout)}`
  );
  assert.ok(
    inspectorBoxOverflow <= 1,
    `Inspector internal horizontal overflow (${inspectorBoxOverflow}px) with 180-char title at 780x800`
  );
  assert.deepEqual(
    inspectorLayout.clippedButtons,
    [],
    `Clipped primary action buttons in Inspector at 780x800: ${JSON.stringify(inspectorLayout.clippedButtons)}`
  );
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden({ timeout: 5_000 });

  // 3c) Space Governance Drawer at 780x800 displaying 180-char source label & layer metadata
  await openSpaceGovernanceDrawer();
  await expect(spaceDrawer).toContainText(LONG_180_SOURCE_LABEL.slice(0, 40));
  await expect(spaceDrawer.locator('[data-delete-personal-layer-row="q05-xss-layer"]')).toBeVisible({ timeout: 10_000 });

  const drawerLayout = await measureViewportLayout('governance-drawer-780x800', [
    '[data-space-drawer] [data-space-drawer-close]',
    '[data-space-drawer] [data-pull-stage-btn]',
    '[data-space-drawer] [data-confirm-viewer-identity]',
    '[data-space-drawer] [data-delete-personal-layer-row="q05-xss-layer"]',
    '[data-space-drawer] [data-reset-local-data-trigger]'
  ]);
  const drawerBoxOverflow = await spaceDrawer.evaluate(el => {
    const body = el.querySelector('.wn-sd-body');
    return {
      drawerOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
      bodyOverflow: body ? Math.max(0, body.scrollWidth - body.clientWidth) : 0
    };
  });
  assert.equal(
    drawerLayout.horizontalOverflowPx,
    0,
    `Document horizontal overflow with Governance Drawer open at 780x800: ${JSON.stringify(drawerLayout)}`
  );
  assert.ok(
    drawerBoxOverflow.drawerOverflow <= 1 && drawerBoxOverflow.bodyOverflow <= 1,
    `Governance Drawer internal horizontal overflow at 780x800: ${JSON.stringify(drawerBoxOverflow)}`
  );
  assert.deepEqual(
    drawerLayout.clippedButtons,
    [],
    `Clipped primary action buttons in Governance Drawer at 780x800: ${JSON.stringify(drawerLayout.clippedButtons)}`
  );
  await closeSpaceGovernanceDrawer();

  // Final check: still 0 pageErrors, 0 consoleErrors, and window.__xss === undefined
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.deepEqual(pageErrors, [], `Unexpected pageErrors: ${JSON.stringify(pageErrors)}`);
  assert.deepEqual(consoleErrors, [], `Unexpected consoleErrors: ${JSON.stringify(consoleErrors)}`);

  console.log(
    `[Q-05 3/3 PASS] 180-char CJK+Latin @ 780x800: ` +
    `docOverflow=(map:${mapLayout.horizontalOverflowPx}px, inspector:${inspectorLayout.horizontalOverflowPx}px, drawer:${drawerLayout.horizontalOverflowPx}px), ` +
    `boxOverflow=(inspector:${inspectorBoxOverflow}px, drawer:${drawerBoxOverflow.bodyOverflow}px), ` +
    `clippedButtons=0 (${elapsed()})`
  );
  console.log(`DSH_Q05_RESILIENCE_E2E_PASS (${elapsed()}, totalSseNetworkOpens=${totalSseNetworkOpens})`);
} catch (err) {
  console.error('[DIAG] pageErrors:', pageErrors);
  console.error('[DIAG] consoleErrors:', consoleErrors);
  if (dshStderr.trim()) console.error('[DIAG] dshStderr tail:', dshStderr.slice(-1000));
  throw err;
} finally {
  if (browser) await browser.close().catch(() => {});
  await killTree(dshProc);
  await closeServer(portalServer);
  await rm(tempHome, { recursive: true, force: true }).catch(() => {});
}
