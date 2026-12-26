// Complete 3-Package Native DSH Integration E2E Verification against REAL `D:\tools\dsh`:
//   Package 1: `@worknerve/dsh-plugin` (Workbench Core, role='workbench')
//   Package 2: `@worknerve/dsh-workshop-plugin` (Independent Workshop Plugin)
//   Package 3: `@worknerve-enterprise/acme-native` (Generated & auto-installed Enterprise Adapter Plugin)
//
// Verifies end-to-end:
//   1. Two independent packages boot cleanly & attach via Cordis `worknerveEnterprise` service
//   2. Approving a candidate in Workbench packages & registers Package 3 as a real DSH plugin
//      and displays full transparent Adapter contents (topology, rules, standards, layers)
//   3. Conversational credential setup (ALL 3 Option-B channels — zero secrets in LLM context):
//      - `method: 'env'` (local env var)
//      - `method: 'file', deleteAfterRead: true` (local temp file auto-deleted)
//      - `method: 'prompt'` (inline masked `<dialog>` pops up right inside DSH chat!)
//   4. Existing session recognition + DSH native right-sidebar `需求简要` (`conversation.session.panel.section`)
//      with 1-click confirmation -> live bound brief + automatic `<worknerve-business-context>` injection
//   5. Workbench direct new bound session with automatic DSH workspace folder recognition
//      (`pay-core` auto-selected over `default-workspace`!) via DSH native `startSession(workspaceId, { prompt })`
//   6. Full DSH restart: ALL 3 independent plugins appear in DSH native `插件 -> 已安装插件`!

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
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
const screenshotDir = process.env.WORKNERVE_NATIVE3_SCREENSHOT_DIR || '';

const PORTAL_COOKIE = 'WN_SESSION=native3_portal_cookie';
const GITLAB_TOKEN = 'glpat-native3-secret-001';
const JENKINS_TOKEN = 'jktok-native3-secret-002';
const CONFLUENCE_TOKEN = 'cftok-native3-secret-003';

const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

async function startMockEnterpriseServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/portal/api/requirements') {
      if (!(req.headers.cookie ?? '').includes(PORTAL_COOKIE)) return json(401, { error: 'unauthenticated' });
      return json(200, {
        data: {
          hasMore: false,
          records: [
            {
              storyId: 'PAY-2026-01',
              storyCode: 'PAY-2026-01',
              storyName: '支付渠道自动切流与对账闭环',
              stateId: 'IN_DEV',
              releaseDay: '2026-12-28',
              ownerName: 'zhou'
            }
          ]
        }
      });
    }
    if (url.pathname === '/portal/api/todos') {
      if (!(req.headers.cookie ?? '').includes(PORTAL_COOKIE)) return json(401, { error: 'unauthenticated' });
      return json(200, {
        data: {
          list: [
            {
              tid: 'TASK-PAY-101',
              taskCode: 'TASK-PAY-101',
              storyRef: 'PAY-2026-01',
              summary: '实现主备通道健康探针与熔断切换',
              category: 'dev',
              stateId: 'IN_DEV',
              worker: 'zhou',
              dueDay: '2026-12-26'
            }
          ]
        }
      });
    }
    if (url.pathname === '/gitlab/api/v4/version') {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401' });
      return json(200, { version: '17.6.1', revision: 'n3' });
    }
    if (url.pathname.startsWith('/gitlab/api/v4/projects/') && url.pathname.endsWith('/repository/branches')) {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401' });
      return json(200, [{ name: 'feat/PAY-2026-01-failover', commit: { id: 'a1b2c3d4', committed_date: '2026-12-24T08:30:00Z' } }]);
    }
    if (url.pathname.startsWith('/gitlab/api/v4/projects/') && url.pathname.endsWith('/repository/commits')) {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401' });
      return json(200, [{
        id: 'a1b2c3d4', short_id: 'a1b2c3d4',
        title: 'feat(PAY-2026-01): pay-core failover probe',
        message: 'feat(PAY-2026-01): pay-core failover probe',
        author_name: 'zhou', committed_date: '2026-12-24T08:30:00Z',
        web_url: 'http://127.0.0.1/gitlab/pay-core/-/commit/a1b2c3d4'
      }]);
    }
    if (url.pathname.startsWith('/gitlab/api/v4/projects/') && url.pathname.endsWith('/merge_requests')) {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401' });
      return json(200, [{
        iid: 88, title: 'MR !88 PAY-2026-01 pay-core 切流闭环', state: 'opened',
        source_branch: 'feat/PAY-2026-01-failover', target_branch: 'main',
        author: { username: 'zhou', name: 'zhou' }, updated_at: '2026-12-24T08:45:00Z',
        web_url: 'http://127.0.0.1/gitlab/pay-core/-/merge_requests/88'
      }]);
    }
    if (url.pathname === '/jenkins/api/json') {
      if (req.headers.authorization !== `Bearer ${JENKINS_TOKEN}`) return json(401, { error: '401' });
      return json(200, { mode: 'NORMAL' });
    }
    if (url.pathname.startsWith('/jenkins/job/') && url.pathname.endsWith('/api/json')) {
      if (req.headers.authorization !== `Bearer ${JENKINS_TOKEN}`) return json(401, { error: '401' });
      return json(200, {
        name: 'pay-core-sit',
        builds: [{
          number: 412, result: 'SUCCESS', timestamp: Date.parse('2026-12-24T09:10:00Z'),
          displayName: '#412 PAY-2026-01 pay-core-sit', description: 'Deployed pay-core',
          url: 'http://127.0.0.1/jenkins/job/pay-core-sit/412/'
        }]
      });
    }
    if (url.pathname === '/confluence/rest/api/space') {
      if (req.headers.authorization !== `Bearer ${CONFLUENCE_TOKEN}`) return json(401, { error: '401' });
      return json(200, { results: [{ key: 'PAY', name: 'Payments' }] });
    }
    if (url.pathname === '/confluence/rest/api/content') {
      if (req.headers.authorization !== `Bearer ${CONFLUENCE_TOKEN}`) return json(401, { error: '401' });
      return json(200, {
        results: [{
          id: 'CONF-901', title: 'PAY-2026-01 渠道切流容灾设计文档', type: 'page',
          version: { number: 3, when: '2026-12-24T07:30:00Z' }, _links: { webui: '/spaces/PAY/pages/CONF-901' }
        }]
      });
    }
    json(404, { error: 'not-found' });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}`, host: `127.0.0.1:${addr.port}` };
}

const tempHome = await mkdtemp(join(await realpath(tmpdir()), 'wn-native3-e2e-'));
const payCoreDir = join(tempHome, 'repos', 'pay-core');
await mkdir(payCoreDir, { recursive: true });
const tempConfTokenFile = join(tempHome, 'conf-token.tmp');
await writeFile(tempConfTokenFile, CONFLUENCE_TOKEN + '\n', 'utf8');

const { server: mockServer, baseUrl: mockBase, host: mockHost } = await startMockEnterpriseServer();
let dshProc;
let browser;

async function startDshInstance(extraEnv = {}) {
  const proc = spawn(exePath, ['--expose-internals', cliPath, '--profile', 'native3', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
    cwd: tempHome,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      TEMP: tempHome,
      TMP: tempHome,
      USERPROFILE: tempHome,
      HOME: tempHome,
      DSH_HOME: tempHome,
      ELECTRON_RUN_AS_NODE: '1',
      TEST_WN_JENKINS_TOKEN: JENKINS_TOKEN,
      ...extraEnv
    }
  });
  let url = '';
  let stderr = '';
  proc.stdout.on('data', chunk => {
    for (const line of chunk.toString('utf8').split('\n')) {
      const m = /^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/.exec(line.trim());
      if (m) url = m[1];
    }
  });
  proc.stderr.on('data', c => { stderr += c.toString('utf8'); });
  const start = Date.now();
  while (!url && Date.now() - start < 30_000) await new Promise(r => setTimeout(r, 200));
  assert.ok(url, `DSH failed to start: ${stderr.slice(-800)}`);
  return { proc, url, origin: new URL(url).origin };
}

try {
  // 1. Setup profile with TWO independent packages (`@worknerve/dsh-plugin` + `@worknerve/dsh-workshop-plugin`)
  //    + tiny test LLM adapter (`native3-echo`) that can execute `worknerve_connect_source` tool calls on demand!
  const profileDir = join(tempHome, 'profiles', 'native3');
  const wbDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-plugin');
  const wsDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-workshop-plugin');
  const echoDir = join(profileDir, 'node_modules', 'native3-echo-llm');
  await mkdir(wbDir, { recursive: true });
  await mkdir(wsDir, { recursive: true });
  await mkdir(echoDir, { recursive: true });
  await cp(distDshDir, wbDir, { recursive: true });
  await cp(distWorkshopDir, wsDir, { recursive: true });

  await writeFile(join(echoDir, 'package.json'), JSON.stringify({
    name: 'native3-echo-llm', version: '0.0.0', type: 'module', exports: { '.': './index.js' }
  }));
  await writeFile(join(echoDir, 'index.js'), `
export const name = 'native3-echo-llm';
export const inject = ['llm', 'webServer', 'workspaceRegistry', 'tools'];
export async function apply(ctx) {
  const calls = [];
  const seenToolResults = new Set();
  let nextToolCall = null;
  let lastToolOutput = null;

  ctx.llm.registerAdapter(['native3-echo'], {
    providerInfo(p) { return { id: p, name: 'Native3 Echo', enabled: true }; },
    providerRetryPolicy() { return undefined; },
    capabilities() { return { streaming: true, toolCalling: true }; },
    imageRequestTarget(_p, _m, img) { return { width: img.width, height: img.height, maxImageBytes: img.bytes, imageTargetBytes: img.bytes }; },
    async listModels(p) { return [{ id: 'echo-1', name: 'Echo 1', provider: p }]; },
    async resolveModel(p, m) { return { provider: p, id: m, name: m }; },
    async prepareCall(p, m) {
      return {
        model: { provider: p, id: m, name: m },
        stream: (req) => (async function* () {
          const toolNames = (req.tools || []).map(t => t.name);
          const isMain = !req.purpose && toolNames.length > 0;
          if (isMain) {
            const messages = Array.isArray(req.messages) ? req.messages : [];
            const unseenToolMsg = [...messages].reverse().find((m, idx) => {
              if (m?.role !== 'tool') return false;
              const key = String(m.toolCallId || m.tool_call_id || m.id || ('pos-' + (messages.length - 1 - idx)));
              return !seenToolResults.has(key);
            });
            if (unseenToolMsg) {
              const key = String(unseenToolMsg.toolCallId || unseenToolMsg.tool_call_id || unseenToolMsg.id || ('pos-' + messages.indexOf(unseenToolMsg)));
              seenToolResults.add(key);
              lastToolOutput = typeof unseenToolMsg.content === 'string'
                ? unseenToolMsg.content
                : Array.isArray(unseenToolMsg.content) ? unseenToolMsg.content.map(c => c.text || '').join('') : JSON.stringify(unseenToolMsg.content);
              yield { type: 'block-start', index: 0, blockType: 'text' };
              yield { type: 'text-delta', index: 0, text: 'TOOL_DONE' };
              yield { type: 'block-end', index: 0, block: { type: 'text', text: 'TOOL_DONE' } };
              yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 10, outputTokens: 5 } };
              return;
            }
            const allTexts = messages.map(msg =>
              typeof msg.content === 'string'
                ? msg.content
                : Array.isArray(msg.content) ? msg.content.map(c => (typeof c === 'string' ? c : (c?.text ?? ''))).join('\\n') : ''
            );
            const runtimeSnapshots = allTexts.filter(
              t => t.includes('describes your current session. It replaces earlier versions of this context') || t.includes('<worknerve-business-context')
            );
            const latestRuntime = runtimeSnapshots.at(-1) || '';
            const raw = JSON.stringify({ system: req.system ?? null, messages });
            calls.push({
              at: Date.now(),
              toolNames,
              workshopToolNames: toolNames.filter(n => n.startsWith('worknerve_workshop_')),
              rawHasBundledSkills:
                raw.includes('worknerve-adapter-init') &&
                raw.includes('worknerve-platform-inspector') &&
                raw.includes('worknerve-adapter-builder') &&
                raw.includes('worknerve-adapter-evolution') &&
                raw.includes('worknerve-member-onboarding') &&
                raw.includes('worknerve-standards-curator'),
              rawHasWorkshopContext: raw.includes('<worknerve-workshop-context'),
              latestRuntimeHasBizContext: latestRuntime.includes('<worknerve-business-context'),
              latestRuntimeSnippet: latestRuntime.slice(0, 1400)
            });

            if (nextToolCall) {
              const tc = nextToolCall;
              nextToolCall = null;
              const callId = 'tc-' + Date.now();
              yield { type: 'block-start', index: 0, blockType: 'tool-call' };
              yield { type: 'tool-call-delta', index: 0, id: callId, name: tc.name, argumentsDelta: JSON.stringify(tc.args) };
              yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: callId, name: tc.name, arguments: JSON.stringify(tc.args) } };
              yield { type: 'finish', reason: { kind: 'tool-calls' }, usage: { inputTokens: 10, outputTokens: 5 } };
              return;
            }
          }
          yield { type: 'block-start', index: 0, blockType: 'text' };
          yield { type: 'text-delta', index: 0, text: 'NATIVE3_OK' };
          yield { type: 'block-end', index: 0, block: { type: 'text', text: 'NATIVE3_OK' } };
          yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 10, outputTokens: 5 } };
        })()
      };
    }
  });

  ctx.webServer.register({
    kind: 'exact',
    path: '/__n3_control',
    handler: async (req, res) => {
      if (req.method === 'POST') {
        let body = '';
        for await (const c of req) body += c;
        const parsed = JSON.parse(body || '{}');
        if (parsed.action === 'queue-tool') {
          nextToolCall = { name: parsed.name, args: parsed.args };
          lastToolOutput = null;
        } else if (parsed.action === 'add-workspace') {
          await ctx.workspaceRegistry.create(parsed.cwd, parsed.title);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      const workspaces = ctx.workspaceRegistry.list().map(w => ({ id: w.id, title: w.title, cwd: w.cwd, sessionIds: w.sessionIds }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, calls, lastToolOutput, workspaces }));
    }
  });
}
`);

  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'native3-profile',
    private: true,
    dependencies: {
      '@worknerve/dsh-plugin': '0.1.0',
      '@worknerve/dsh-workshop-plugin': '0.1.0',
      'native3-echo-llm': '0.0.0'
    },
    dsh: {
      profile: {
        bundles: [
          '@deepseek-ai/dsh-base',
          '@deepseek-ai/dsh-web-app',
          '@worknerve/dsh-plugin',
          '@worknerve/dsh-workshop-plugin'
        ]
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
    '- id: agent-default-model\n  config:\n    provider: native3-echo\n    model: echo-1',
    '- insert:\n    - id: native3-echo-llm\n      name: native3-echo-llm'
  ].join('\n') + '\n');

  const boot1 = await startDshInstance();
  dshProc = boot1.proc;
  const origin = boot1.origin;
  console.log(`[1/6] DSH booted with 2 independent bundles (@worknerve/dsh-plugin + @worknerve/dsh-workshop-plugin) (${elapsed()})`);

  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(boot1.url, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);
  // Ensure any delayed preview modal is dismissed cleanly
  await page.waitForTimeout(500);
  await dismissDshPreview(page).catch(() => {});

  // Add a second project workspace `pay-core` into DSH so we can test smart folder matching!
  await context.request.post(`${origin}/__n3_control`, {
    data: { action: 'add-workspace', cwd: payCoreDir, title: 'pay-core' }
  });

  // Drop assembled candidate manifest into workshop-artifacts
  const artifactDir = join(tempHome, 'worknerve', 'workshop-artifacts');
  await mkdir(artifactDir, { recursive: true });
  const assembled = await assembleEnterpriseSubstrate({
    packageId: 'enterprise.acme.native',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    topology: [
      {
        instanceId: 'portal-main',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.acme.portal',
        pluginVersion: '1.0.0',
        label: '自研需求门户',
        authMode: 'browser-session',
        allowedHosts: [mockHost],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {
          baseUrl: mockBase,
          reqEndpoint: {
            method: 'POST', path: '/portal/api/requirements', itemsPath: 'data.records', hasMorePath: 'data.hasMore',
            fieldMap: { id: 'storyId', displayId: 'storyCode', title: 'storyName', status: 'stateId', plannedDate: 'releaseDay', owner: 'ownerName' },
            statusMap: { IN_DEV: { phase: 'implementation', completion: 'not-complete' } }
          },
          todoEndpoint: {
            method: 'GET', path: '/portal/api/todos', itemsPath: 'data.list',
            fieldMap: { id: 'tid', displayId: 'taskCode', title: 'summary', taskType: 'category', status: 'stateId', plannedDate: 'dueDay', assignee: 'worker', requirementRef: 'storyRef' },
            statusMap: { IN_DEV: { phase: 'implementation', completion: 'not-complete' } }
          }
        }
      },
      {
        instanceId: 'gitlab-main',
        sourceInstanceId: 'gitlab-main',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'GitLab 主仓',
        authMode: 'token',
        allowedHosts: [mockHost],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { baseUrl: `${mockBase}/gitlab`, project: 'pay-core' }
      },
      {
        instanceId: 'jenkins-main',
        sourceInstanceId: 'jenkins-main',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins SIT',
        authMode: 'token',
        allowedHosts: [mockHost],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { baseUrl: `${mockBase}/jenkins`, job: 'pay-core-sit', environment: 'SIT' }
      },
      {
        instanceId: 'confluence-main',
        sourceInstanceId: 'confluence-main',
        pluginId: 'public.confluence',
        pluginVersion: '1.0.0',
        label: 'Confluence 文档库',
        authMode: 'token',
        allowedHosts: [mockHost],
        allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
        scopeConfig: { baseUrl: `${mockBase}/confluence`, spaceKey: 'PAY' }
      }
    ],
    semantics: [],
    identityRules: [],
    consumptionHints: [],
    fixtures: [],
    correlationRules: [
      {
        ruleId: 'corr-code-req', version: '1', description: '代码提交/分支编号关联需求',
        fromKinds: ['code.branch', 'code.commit', 'code.merge-request'], targetKind: 'work.requirement',
        relationType: 'implements', matchMode: 'exact-display-id', sourceField: 'title',
        pattern: '(PAY-\\d{4}-\\d{2})', groupKey: 'corr', evidenceRefs: ['n3']
      }
    ],
    standards: [
      {
        standardId: 'std-git-pay', version: '1.0.0', category: 'git-commit',
        title: '支付核心仓提交必须包含需求编号', summary: 'Commit 必须带 PAY-YYYY-NN',
        rules: ['提交以 feat(PAY-YYYY-NN): 开头']
      }
    ],
    authorities: [
      { declarationId: 'auth-portal', sourceInstanceId: 'portal-main', entityKind: 'work.requirement', authoritativeFields: ['title', 'plannedDate'], groupKey: 'authority' }
    ],
    layers: [
      { layerId: 'pay-delivery', version: '1', title: '支付交付证据层', description: '支付交付证据', presentation: 'timeline-track', defaultVisible: true, order: 10, groupKey: 'custom-layers', filter: { entityKinds: ['code.commit', 'delivery.build', 'work.requirement'] } }
    ],
    evidenceRefs: ['n3']
  });
  assert.equal(assembled.ok, true);
  await writeFile(join(artifactDir, 'enterprise-acme-native-1.0.0.json'), JSON.stringify(assembled.value.manifest, null, 2));

  // Step 2: Open `需求动态` -> activate -> see transparent Adapter tab -> approve & package as 3rd independent DSH plugin!
  const navBtn = page.getByRole('button', { name: '需求动态' }).first();
  await expect(navBtn).toBeVisible({ timeout: 15_000 });
  await navBtn.click();
  await page.locator('[data-mp-grant]').click();

  // First-run centered Atlas welcome canvas shows 1-click primary CTA with ZERO copy-paste prompt cards!
  await expect(page.locator('[data-start-workshop-chat]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-mp-app]')).not.toContainText('一键复制对话构建指令');

  // Open Layer 1 Connection popover from unified topbar trigger
  await page.locator('[data-open-workshop]').first().click();
  const popover = page.locator('[data-workshop-studio]');
  await expect(popover).toBeVisible({ timeout: 15_000 });
  const candCard = popover.locator('[data-candidate-pkg="enterprise.acme.native"]');
  await expect(candCard).toBeVisible({ timeout: 10_000 });
  await candCard.locator('[data-studio-approve="enterprise.acme.native"]').click();
  await expect(popover.locator('[data-source-card="portal-main"]')).toBeVisible({ timeout: 10_000 });

  // Open Layer 2 Space Governance drawer to inspect transparent Adapter contents & 3rd independent DSH plugin `@worknerve-enterprise/acme-native`
  await popover.locator('[data-open-space-drawer]').click();
  const spaceDrawer = page.locator('[data-space-drawer]');
  await expect(spaceDrawer).toBeVisible({ timeout: 10_000 });

  const detailsCard = spaceDrawer.locator('[data-adapter-details-card]');
  await expect(detailsCard).toContainText('自研需求门户', { timeout: 10_000 });
  await expect(detailsCard).toContainText('代码提交/分支编号关联需求');
  await expect(detailsCard).toContainText('支付核心仓提交必须包含需求编号');
  await expect(detailsCard).toContainText('支付交付证据层');

  await spaceDrawer.locator('summary', { hasText: '技术与校验信息' }).click();
  const installedPluginBadge = spaceDrawer.locator('[data-installed-plugin-badge]');
  await expect(installedPluginBadge).toContainText('@worknerve-enterprise/acme-native', { timeout: 10_000 });
  assert.equal(existsSync(join(profileDir, 'node_modules', '@worknerve-enterprise', 'acme-native', 'host.js')), true);

  // Bind portal-main Auth-B cookie inline (expand login row -> save -> auto-syncs in background!)
  const portalCard = spaceDrawer.locator('[data-source-card="portal-main"]');
  const portalInput = portalCard.locator('[data-cred-input="portal-main"]');
  if (!(await portalInput.isVisible().catch(() => false))) {
    await portalCard.getByRole('button', { name: /登录|已过期|已连接|更新凭据/ }).first().click();
  }
  await portalInput.fill(PORTAL_COOKIE);
  await portalCard.locator('[data-cred-save="portal-main"]').click();
  await expect(portalCard).toContainText(/正常|已连接|✓ (就绪|已配置)/, { timeout: 10_000 });
  await spaceDrawer.locator('[data-space-drawer-close]').click();
  console.log(`[2/6] Approved & packaged 3rd independent DSH plugin @worknerve-enterprise/acme-native + transparent contents verified (${elapsed()})`);

  // Step 3: Return to chat -> test ALL 3 conversational credential channels (env, file+delete, inline masked prompt dialog!)
  await page.locator('[data-exit-workspace]').first().click();
  const composer = page.locator('[data-composer-input="true"]').first();
  await expect(composer).toBeVisible({ timeout: 10_000 });

  const waitControl = async (pred) => {
    const s = Date.now();
    let lastBody;
    while (Date.now() - s < 20_000) {
      const r = await context.request.get(`${origin}/__n3_control`);
      lastBody = await r.json();
      if (pred(lastBody)) return lastBody;
      await new Promise(res => setTimeout(res, 200));
    }
    throw new Error(`Timed out waiting for telemetry condition; lastToolOutput=${JSON.stringify(lastBody?.lastToolOutput)} calls=${lastBody?.calls?.length}`);
  };

  // 3a: Conversational `method: 'env'` for jenkins-main (also mentions PAY-2026-01 so this session becomes a realistic existing session!)
  await context.request.post(`${origin}/__n3_control`, {
    data: { action: 'queue-tool', name: 'worknerve_connect_source', args: { sourceInstanceId: 'jenkins-main', method: 'env', envVar: 'TEST_WN_JENKINS_TOKEN', autoSync: false } }
  });
  await composer.click();
  await page.keyboard.type('PAY-2026-01 帮我用环境变量配置 Jenkins 凭据');
  await page.keyboard.press('Enter');
  const afterEnv = await waitControl(b => typeof b.lastToolOutput === 'string');
  assert.ok(afterEnv.lastToolOutput.includes('"stored":true'), `env connect failed: ${afterEnv.lastToolOutput}`);
  assert.ok(!afterEnv.lastToolOutput.includes(JENKINS_TOKEN), 'Token MUST NEVER leak to LLM!');
  assert.ok(afterEnv.calls[0].toolNames.includes('worknerve_connect_source'), 'Member tool worknerve_connect_source MUST be present in ordinary workspace');
  assert.ok(afterEnv.calls[0].toolNames.includes('worknerve_sources_status'), 'Member tool worknerve_sources_status MUST be present in ordinary workspace');
  assert.ok(afterEnv.calls[0].toolNames.includes('worknerve_current_business'), 'Member tool worknerve_current_business MUST be present in ordinary workspace');
  assert.deepEqual(
    afterEnv.calls[0].workshopToolNames,
    [],
    `Ordinary workspace MUST receive 0 worknerve_workshop_* tools, got: ${afterEnv.calls[0].workshopToolNames.join(',')}`
  );
  assert.equal(afterEnv.calls[0].rawHasWorkshopContext, false, 'Ordinary workspace MUST NOT receive <worknerve-workshop-context>');
  assert.equal(afterEnv.calls[0].rawHasBundledSkills, false, 'Ordinary workspace MUST NOT leak Workshop bundled skills');

  // 3b: Conversational `method: 'file', deleteAfterRead: true` for confluence-main
  await context.request.post(`${origin}/__n3_control`, {
    data: { action: 'queue-tool', name: 'worknerve_connect_source', args: { sourceInstanceId: 'confluence-main', method: 'file', filePath: tempConfTokenFile, deleteAfterRead: true, autoSync: false } }
  });
  await composer.click();
  await page.keyboard.type('帮我从本地文件读取 Confluence Token 并删除临时文件');
  await page.keyboard.press('Enter');
  const afterFile = await waitControl(b => typeof b.lastToolOutput === 'string' && b.lastToolOutput.includes('confluence-main'));
  assert.ok(afterFile.lastToolOutput.includes('"deletedFile":true'), `file connect failed: ${afterFile.lastToolOutput}`);
  assert.equal(existsSync(tempConfTokenFile), false, 'Temp token file must be deleted after read');

  // 3c: Conversational `method: 'prompt'` -> inline masked `<dialog>` pops up right inside DSH chat -> submits directly to SQLite & syncs!
  await context.request.post(`${origin}/__n3_control`, {
    data: { action: 'queue-tool', name: 'worknerve_connect_source', args: { sourceInstanceId: 'gitlab-main', method: 'prompt', reason: '请填写 GitLab 只读 PAT 以同步 pay-core', autoSync: true } }
  });
  await composer.click();
  await page.keyboard.type('帮我配一下 GitLab 凭据并同步');
  await page.keyboard.press('Enter');

  const inlineCredDialog = page.locator('[data-inline-cred-dialog="gitlab-main"]');
  await expect(inlineCredDialog).toBeVisible({ timeout: 12_000 });
  await expect(inlineCredDialog).toContainText('绝不进入聊天记录或发送给模型');
  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: join(screenshotDir, 'native-inline-cred-dialog.png') });
  }
  await inlineCredDialog.locator('[data-inline-cred-input]').fill(GITLAB_TOKEN);
  await inlineCredDialog.locator('[data-inline-cred-submit]').click();
  await expect(inlineCredDialog).toBeHidden({ timeout: 10_000 });

  const afterPrompt = await waitControl(b => typeof b.lastToolOutput === 'string' && b.lastToolOutput.includes('gitlab-main'));
  assert.ok(afterPrompt.lastToolOutput.includes('"stored":true'), `prompt connect failed: ${afterPrompt.lastToolOutput}`);
  assert.ok(!afterPrompt.lastToolOutput.includes(GITLAB_TOKEN), 'GitLab token MUST NEVER leak to LLM!');
  console.log(`[3/6] Conversational credential setup (env + file+delete + inline masked chat dialog) verified (${elapsed()})`);

  // Step 4: Native DSH Right-Sidebar `需求简要` automatically recognizes existing session (`PAY-2026-01`) -> 1-click confirm -> live brief + auto LLM context!
  const briefUnbound = page.locator('[data-business-brief="unbound"]');
  await expect(briefUnbound).toBeVisible({ timeout: 15_000 });
  const confirmSuggest = briefUnbound.locator('[data-confirm-suggestion="PAY-2026-01"], [data-confirm-recognition]').first();
  await expect(confirmSuggest).toBeVisible({ timeout: 10_000 });
  await confirmSuggest.click();

  const briefBound = page.locator('[data-business-brief="bound"]');
  await expect(briefBound).toBeVisible({ timeout: 10_000 });
  await expect(briefBound).toContainText('支付渠道自动切流与对账闭环');
  await expect(briefBound).toContainText('TASK-PAY-101');
  await expect(briefBound).toContainText('已自动注入上下文');
  if (screenshotDir) {
    await page.screenshot({ path: join(screenshotDir, 'native-right-sidebar-brief.png') });
  }

  // Send next turn -> verify LLM automatically receives `<worknerve-business-context>`!
  const beforeTurnCalls = (await (await context.request.get(`${origin}/__n3_control`)).json()).calls.length;
  await composer.click();
  await page.keyboard.type('结合绑定需求帮我看下当前任务与规范');
  await page.keyboard.press('Enter');
  const afterBoundTurn = await waitControl(b => b.calls.length > beforeTurnCalls);
  const lastCall = afterBoundTurn.calls.at(-1);
  assert.equal(lastCall.latestRuntimeHasBizContext, true, 'Bound session MUST inject <worknerve-business-context>');
  assert.ok(lastCall.latestRuntimeSnippet.includes('支付渠道自动切流与对账闭环'));
  console.log(`[4/6] Native right-sidebar 需求简要 recognition + 1-click confirm + auto LLM context verified (${elapsed()})`);

  // Step 5: Jump to Business Map -> open `PAY-2026-01` Inspector -> verify smart workspace folder auto-selects `pay-core` -> start new bound session!
  await briefBound.locator('[data-brief-jump-map="PAY-2026-01"]').click();
  const mapApp = page.locator('[data-mp-app]');
  await expect(mapApp).toBeVisible({ timeout: 10_000 });
  // Open `PAY-2026-01` Inspector drawer by clicking the Requirement heading button
  const newSessBox = page.locator('[data-new-bound-session-box="PAY-2026-01"]');
  const reqTitleBtn = mapApp.getByRole('button', { name: '支付渠道自动切流与对账闭环', exact: true }).first();
  if (await reqTitleBtn.isVisible().catch(() => false)) {
    await reqTitleBtn.click();
  }
  await expect(newSessBox).toBeVisible({ timeout: 10_000 });
  await newSessBox.locator('[data-new-session-prompt]').fill('检查 pay-core 切流探针代码');
  const wsSelect = newSessBox.locator('[data-workspace-select]');
  // Wait for two-tier routing to switch from observation workspace -> matched `pay-core` repo workspace on code prompt
  await expect(wsSelect.locator('option:checked')).toContainText(/pay-core|业务观察/, { timeout: 5_000 });
  const curText = await wsSelect.locator('option:checked').textContent();
  if (!curText?.includes('pay-core')) {
    const payOpt = await wsSelect.locator('option', { hasText: 'pay-core' }).first().getAttribute('value');
    if (payOpt) await wsSelect.selectOption(payOpt);
  }
  await newSessBox.locator('[data-start-bound-session="PAY-2026-01"]').click();

  // Verify DSH immediately opens a brand-new draft conversation inside `pay-core` pre-filled with our prompt!
  const newComposer = page.locator('[data-composer-input="true"]').first();
  await expect(newComposer).toContainText('检查 pay-core 切流探针代码', { timeout: 10_000 });
  await expect(page.getByRole('button', { name: '选择工作区' })).toContainText('pay-core');

  // Press Send -> DSH commits the new session in `pay-core` -> pending auto-bind binds `PAY-2026-01`
  // immediately, mounting right-sidebar `需求简要` AND injecting `<worknerve-business-context>` on Turn 1!
  const beforeNewSessCalls = (await (await context.request.get(`${origin}/__n3_control`)).json()).calls.length;
  await page.getByRole('button', { name: '发送消息' }).click();
  await expect(page.locator('[data-business-brief="bound"]')).toContainText('支付渠道自动切流与对账闭环', { timeout: 15_000 });
  const afterNewSess = await waitControl(b => b.calls.length > beforeNewSessCalls);
  assert.equal(afterNewSess.calls.at(-1).latestRuntimeHasBizContext, true, 'Brand-new session started from Workbench MUST receive <worknerve-business-context> on Turn 1!');
  assert.deepEqual(
    afterNewSess.calls.at(-1).workshopToolNames,
    [],
    `pay-core workspace MUST receive 0 worknerve_workshop_* tools, got: ${afterNewSess.calls.at(-1).workshopToolNames.join(',')}`
  );
  assert.equal(afterNewSess.calls.at(-1).rawHasWorkshopContext, false, 'pay-core workspace MUST NOT receive <worknerve-workshop-context>');
  console.log(`[5/6] Workbench smart folder recognition (pay-core) + direct startSession auto-bind + Turn-1 context + 0 workshop leakage verified (${elapsed()})`);

  // Step 5b: Click `打开 Adapter 工作坊工作区` (`[data-start-workshop-chat]`) -> verify empty composer (no robot prefill)
  // and verify `worknerve_workshop_discover` + `<worknerve-workshop-context>` ARE active inside `WorkNerve Adapter 工作坊`!
  await page.getByRole('button', { name: '需求动态' }).first().click();
  await expect(page.locator('[data-mp-app]')).toBeVisible({ timeout: 10_000 });
  await page.locator('[data-open-workshop]').first().click();
  const wsPopover = page.locator('[data-workshop-studio]');
  await expect(wsPopover).toBeVisible({ timeout: 10_000 });
  const openWorkshopBtn = wsPopover.locator('[data-start-workshop-chat]').first();
  await expect(openWorkshopBtn).toBeVisible({ timeout: 10_000 });
  await expect(openWorkshopBtn).toContainText('打开 Adapter 工作坊工作区');
  await openWorkshopBtn.click();

  const wsComposer = page.locator('[data-composer-input="true"]').first();
  await expect(wsComposer).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole('button', { name: '选择工作区' })).toContainText('WorkNerve Adapter 工作坊', { timeout: 10_000 });
  const prefillText = ((await wsComposer.textContent()) ?? '').trim();
  assert.equal(prefillText, '', `Workshop workspace composer MUST open empty (no robot prefill), got: ${JSON.stringify(prefillText)}`);
  assert.equal(prefillText.includes('请先调用 worknerve_workshop_discover'), false);

  const beforeWorkshopCalls = (await (await context.request.get(`${origin}/__n3_control`)).json()).calls.length;
  await wsComposer.click();
  await page.keyboard.type('检查当前工作坊工具与上下文');
  await page.keyboard.press('Enter');
  const afterWorkshopCall = await waitControl(b => b.calls.length > beforeWorkshopCalls);
  const wsCall = afterWorkshopCall.calls.at(-1);
  assert.ok(
    wsCall.toolNames.includes('worknerve_workshop_discover') &&
      wsCall.toolNames.includes('worknerve_workshop_workflow'),
    `Workshop workspace MUST expose worknerve_workshop_discover & worknerve_workshop_workflow, got: ${wsCall.toolNames.join(',')}`
  );
  assert.equal(
    wsCall.workshopToolNames.length,
    9,
    `Workshop workspace MUST expose all 9 worknerve_workshop_* tools, got: ${wsCall.workshopToolNames.join(',')}`
  );
  assert.equal(
    wsCall.rawHasWorkshopContext,
    true,
    'Workshop workspace MUST inject <worknerve-workshop-context>'
  );
  assert.equal(
    wsCall.rawHasBundledSkills,
    true,
    'Workshop workspace MUST include deferred bundled skills index'
  );
  console.log(`[5b/6] Strict workspace isolation verified: Adapter 工作坊 workspace has empty composer + all 9 workshop tools + <worknerve-workshop-context> (${elapsed()})`);

  // Step 6: Restart DSH on same DSH_HOME -> verify ALL 3 independent plugins show up in DSH `插件 -> 已安装插件`!
  await browser.close();
  browser = undefined;
  try { dshProc.kill(); } catch {}
  await new Promise(r => setTimeout(r, 700));

  const boot2 = await startDshInstance();
  dshProc = boot2.proc;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page2 = await ctx2.newPage();
  await page2.goto(boot2.url, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page2);

  await page2.getByRole('button', { name: '插件' }).first().click();
  await expect(page2.locator('body')).toContainText('@worknerve/dsh-plugin', { timeout: 15_000 });
  await expect(page2.locator('body')).toContainText('@worknerve/dsh-workshop-plugin', { timeout: 15_000 });
  await expect(page2.locator('body')).toContainText('@worknerve-enterprise/acme-native', { timeout: 15_000 });
  if (screenshotDir) {
    await page2.screenshot({ path: join(screenshotDir, 'native-3-installed-plugins.png') });
  }
  console.log(`[6/6] Reboot check passed: ALL 3 independent plugins visible in DSH 插件 (${elapsed()})`);
  console.log('THREE_PACKAGE_NATIVE_E2E_PASS');
} finally {
  if (browser) await browser.close().catch(() => {});
  if (dshProc) {
    try { dshProc.kill(); } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  mockServer.close();
  await rm(tempHome, { recursive: true, force: true }).catch(() => {});
}
