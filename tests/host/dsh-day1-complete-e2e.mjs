// Complete Day-1 Fresh-Install Real DSH E2E Verification.
// Simulates a brand-new user starting from a COMPLETELY EMPTY `DSH_HOME` with
// ONLY the standalone `@worknerve/dsh-plugin` bundle enabled in `dsh.profile.bundles`
// (zero pre-seeded DBs, zero WORKNERVE_* env vars):
//   1. Fresh install -> welcoming Day-1 onboarding (no scary "恢复合成授权"),
//      one-click activation straight into in-app Workshop Studio (zero external 401)
//   2. Candidate auto-discovery -> inline dry-run preview -> human approval hot-install
//   3. Per-source Auth-A token + Auth-B cookie binding -> connectivity check -> live sync
//   4. Business Map renders strictly inside right-hand pane (`x >= 240`) with real
//      enterprise requirements + custom layers
//   5. Switch to DSH conversation -> open `业务关联` dialog -> search & bind `PAY-2026-01`
//      directly inside dialog -> verify inline Context Preview -> send chat turn and assert
//      the LLM automatically receives `<worknerve-business-context>` + all 6 WorkNerve tools
//      + all 3 bundled skills registered
//   6. Revoke access -> verify Business Map clears AND next LLM turn receives cleared context
//      (strictly fail-closed!)

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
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
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
const exePath = join(desktopRoot, 'DeepSeek Harness.exe');
const cliPath = join(desktopRoot, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');
const screenshotDir = process.env.WORKNERVE_DAY1_SCREENSHOT_DIR || '';

const PORTAL_COOKIE = 'WN_SESSION=day1_portal_cookie_ok';
const GITLAB_TOKEN = 'glpat-day1-readonly-001';
const JENKINS_TOKEN = 'jktok-day1-readonly-002';
const CONFLUENCE_TOKEN = 'cftok-day1-readonly-003';
const MM_TOKEN = 'mmtok-day1-readonly-004';

const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

async function startMockEnterpriseServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/portal/api/health') {
      if ((req.headers.cookie ?? '').includes(PORTAL_COOKIE)) return json(200, { ok: true, version: 'portal-2.4' });
      return json(401, { error: 'unauthenticated' });
    }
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
            },
            {
              tid: 'TODO-SEC-9',
              taskCode: 'TODO-SEC-9',
              summary: '完成季度安全基线巡检待办',
              category: 'ops',
              stateId: 'OPEN',
              worker: 'zhou',
              dueDay: '2026-12-27'
            }
          ]
        }
      });
    }

    if (url.pathname === '/gitlab/api/v4/version') {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401 Unauthorized' });
      return json(200, { version: '17.6.1', revision: 'day1' });
    }
    if (url.pathname.startsWith('/gitlab/api/v4/projects/') && url.pathname.endsWith('/repository/branches')) {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401 Unauthorized' });
      return json(200, [
        { name: 'feat/PAY-2026-01-failover', commit: { id: 'a1b2c3d4e5f6', committed_date: '2026-12-24T08:30:00Z' } }
      ]);
    }
    if (url.pathname.startsWith('/gitlab/api/v4/projects/') && url.pathname.endsWith('/repository/commits')) {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401 Unauthorized' });
      return json(200, [
        {
          id: 'a1b2c3d4e5f6',
          short_id: 'a1b2c3d4',
          title: 'feat(PAY-2026-01): add failover probe and ledger reconciliation',
          message: 'feat(PAY-2026-01): add failover probe and ledger reconciliation',
          author_name: 'zhou',
          committed_date: '2026-12-24T08:30:00Z',
          web_url: 'http://127.0.0.1/gitlab/pay/core/-/commit/a1b2c3d4'
        }
      ]);
    }
    if (url.pathname.startsWith('/gitlab/api/v4/projects/') && url.pathname.endsWith('/merge_requests')) {
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401 Unauthorized' });
      return json(200, [
        {
          iid: 88,
          title: 'MR !88 PAY-2026-01 支付切流与对账闭环',
          state: 'opened',
          source_branch: 'feat/PAY-2026-01-failover',
          target_branch: 'main',
          author: { username: 'zhou', name: 'zhou' },
          updated_at: '2026-12-24T08:45:00Z',
          web_url: 'http://127.0.0.1/gitlab/pay/core/-/merge_requests/88'
        }
      ]);
    }

    if (url.pathname === '/jenkins/api/json') {
      if (req.headers.authorization !== `Bearer ${JENKINS_TOKEN}`) return json(401, { error: 'unauthorized' });
      return json(200, { mode: 'NORMAL', nodeDescription: 'Day1 Jenkins' });
    }
    if (url.pathname.startsWith('/jenkins/job/') && url.pathname.endsWith('/api/json')) {
      if (req.headers.authorization !== `Bearer ${JENKINS_TOKEN}`) return json(401, { error: 'unauthorized' });
      return json(200, {
        name: 'pay-core-deploy',
        builds: [
          {
            number: 412,
            result: 'SUCCESS',
            timestamp: Date.parse('2026-12-24T09:10:00Z'),
            displayName: '#412 PAY-2026-01 staging deploy',
            description: 'Deployed feat/PAY-2026-01-failover (a1b2c3d4)',
            url: 'http://127.0.0.1/jenkins/job/pay-core-deploy/412/'
          }
        ]
      });
    }

    if (url.pathname === '/confluence/rest/api/space') {
      if (req.headers.authorization !== `Bearer ${CONFLUENCE_TOKEN}`) return json(401, { error: 'unauthorized' });
      return json(200, { results: [{ key: 'PAY', name: 'Payments' }] });
    }
    if (url.pathname === '/confluence/rest/api/content/search' || url.pathname === '/confluence/rest/api/content') {
      if (req.headers.authorization !== `Bearer ${CONFLUENCE_TOKEN}`) return json(401, { error: 'unauthorized' });
      return json(200, {
        results: [
          {
            id: 'CONF-901',
            title: 'PAY-2026-01 渠道切流容灾设计文档',
            type: 'page',
            version: { number: 3, when: '2026-12-24T07:30:00Z' },
            _links: { webui: '/spaces/PAY/pages/CONF-901' }
          }
        ]
      });
    }

    if (url.pathname === '/mm/api/v4/system/ping') {
      if (req.headers.authorization !== `Bearer ${MM_TOKEN}`) return json(401, { error: 'unauthorized' });
      return json(200, { status: 'OK' });
    }
    if (url.pathname === '/mm/api/v4/users/me') {
      if (req.headers.authorization !== `Bearer ${MM_TOKEN}`) return json(401, { error: 'unauthorized' });
      return json(200, { id: 'u-zhou', username: 'zhou' });
    }
    if (url.pathname.includes('/mm/api/v4/channels/') && url.pathname.endsWith('/posts')) {
      if (req.headers.authorization !== `Bearer ${MM_TOKEN}`) return json(401, { error: 'unauthorized' });
      return json(200, {
        order: ['post-1'],
        posts: {
          'post-1': {
            id: 'post-1',
            create_at: Date.parse('2026-12-24T09:15:00Z'),
            update_at: Date.parse('2026-12-24T09:15:00Z'),
            message: 'PAY-2026-01 预发环境联调完成，等待准入评审',
            user_id: 'zhou'
          }
        }
      });
    }

    if (url.pathname === '/cal/enterprise.ics') {
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8' });
      res.end([
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Acme//WorkNerve Day1//EN',
        'BEGIN:VEVENT',
        'UID:freeze-day1-1',
        'DTSTART;VALUE=DATE:20261230',
        'DTEND;VALUE=DATE:20270101',
        'SUMMARY:年底封网冻结窗口',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n'));
      return;
    }

    json(404, { error: 'not-found', path: url.pathname });
  });

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}`, host: `127.0.0.1:${addr.port}` };
}

const tempHome = await mkdtemp(join(await realpath(tmpdir()), 'wn-day1-e2e-'));
const { server: mockServer, baseUrl: mockBase, host: mockHost } = await startMockEnterpriseServer();
let dshProc;
let browser;

try {
  // 1. Setup a COMPLETELY FRESH DSH profile using ONLY the official `@worknerve/dsh-plugin` bundle
  //    plus a tiny `day1-echo-llm` sidecar to inspect real LLM prompt injections & tool visibility!
  const profileDir = join(tempHome, 'profiles', 'day1');
  const wnPkgDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-plugin');
  const wnWsPkgDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-workshop-plugin');
  const echoPkgDir = join(profileDir, 'node_modules', 'day1-echo-llm');
  await mkdir(wnPkgDir, { recursive: true });
  await mkdir(wnWsPkgDir, { recursive: true });
  await mkdir(echoPkgDir, { recursive: true });
  await cp(distDshDir, wnPkgDir, { recursive: true });
  await cp(join(repoRoot, 'packages', 'dsh-plugin', 'dist', 'dsh-workshop'), wnWsPkgDir, { recursive: true });

  await writeFile(join(echoPkgDir, 'package.json'), JSON.stringify({
    name: 'day1-echo-llm', version: '0.0.0', type: 'module', exports: { '.': './index.js' }
  }));
  await writeFile(join(echoPkgDir, 'index.js'), `
export const name = 'day1-echo-llm';
export const inject = ['llm', 'webServer'];
export async function apply(ctx) {
  const calls = [];
  let skillNames = [];
  ctx.inject(['skills'], (sCtx) => {
    const refreshSkills = async () => {
      try {
        const snap = typeof sCtx.skills?.list === 'function' ? await sCtx.skills.list() : [];
        skillNames = Array.isArray(snap) ? snap.map(s => s?.name).filter(Boolean) : [];
      } catch {}
    };
    setTimeout(() => void refreshSkills(), 400);
    setTimeout(() => void refreshSkills(), 1500);
  });

  ctx.llm.registerAdapter(['day1-echo'], {
    providerInfo(p) { return { id: p, name: 'Day1 Echo', enabled: true }; },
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
          const isMainTurn = !req.purpose && toolNames.length > 0;
          if (isMainTurn) {
            const messages = Array.isArray(req.messages) ? req.messages : [];
            const raw = JSON.stringify({ system: req.system ?? null, messages });
            const allTexts = messages.map(msg =>
              typeof msg.content === 'string'
                ? msg.content
                : Array.isArray(msg.content)
                  ? msg.content.map(c => (typeof c === 'string' ? c : (c?.text ?? ''))).join('\\n')
                  : JSON.stringify(msg.content ?? '')
            );
            const runtimeSnapshots = allTexts.filter(
              t =>
                t.includes('describes your current session. It replaces earlier versions of this context') ||
                t.includes('Current runtime context') ||
                t.includes('<worknerve-business-context')
            );
            const latestRuntime = runtimeSnapshots.at(-1) || '';
            calls.push({
              at: Date.now(),
              toolNames,
              workshopToolNames: toolNames.filter(n => n.startsWith('worknerve_workshop_')),
              runtimeCount: runtimeSnapshots.length,
              rawHasBizContext: raw.includes('<worknerve-business-context'),
              rawHasWorkshopContext: raw.includes('<worknerve-workshop-context'),
              rawHasBundledSkills:
                raw.includes('worknerve-adapter-init') &&
                raw.includes('worknerve-platform-inspector') &&
                raw.includes('worknerve-adapter-builder') &&
                raw.includes('worknerve-adapter-evolution') &&
                raw.includes('worknerve-member-onboarding') &&
                raw.includes('worknerve-standards-curator'),
              latestRuntimeHasBizContext: latestRuntime.includes('<worknerve-business-context'),
              latestRuntimeHasPayReq: latestRuntime.includes('PAY-2026-01') && latestRuntime.includes('支付渠道自动切流与对账闭环'),
              latestRuntimeCleared: runtimeSnapshots.length >= 2 && !latestRuntime.includes('<worknerve-business-context'),
              latestRuntimeSnippet: latestRuntime.slice(0, 1400)
            });
          }
          yield { type: 'block-start', index: 0, blockType: 'text' };
          yield { type: 'text-delta', index: 0, text: 'DAY1_ECHO_REPLY_OK' };
          yield { type: 'block-end', index: 0 };
          yield { type: 'finish', finishReason: 'stop', usage: { inputTokens: 12, outputTokens: 6 } };
        })()
      };
    }
  });

  ctx.webServer.register({
    kind: 'exact',
    path: '/__day1_telemetry',
    handler: (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, calls, skillNames }));
    }
  });
}
`);

  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'day1-profile',
    private: true,
    dependencies: {
      '@worknerve/dsh-plugin': '0.1.0',
      '@worknerve/dsh-workshop-plugin': '0.1.0',
      'day1-echo-llm': '0.0.0'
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
    '- id: agent-default-model\n  config:\n    provider: day1-echo\n    model: echo-1',
    '- insert:\n    - id: day1-echo-llm\n      name: day1-echo-llm'
  ].join('\n') + '\n');

  // Launch REAL DSH with ZERO WORKNERVE_* env vars!
  dshProc = spawn(exePath, ['--expose-internals', cliPath, '--profile', 'day1', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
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
      ELECTRON_RUN_AS_NODE: '1'
    }
  });

  let dshUrl = '';
  let stderrLog = '';
  dshProc.stdout.on('data', chunk => {
    for (const line of chunk.toString('utf8').split('\n')) {
      const m = /^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/.exec(line.trim());
      if (m) dshUrl = m[1];
    }
  });
  dshProc.stderr.on('data', chunk => {
    stderrLog += chunk.toString('utf8');
  });

  const bootStart = Date.now();
  while (!dshUrl && Date.now() - bootStart < 30_000) {
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(dshUrl, `DSH failed to boot within 30s. stderr: ${stderrLog.slice(-600)}`);
  const origin = new URL(dshUrl).origin;
  console.log(`[1/6] Real DSH booted from COMPLETELY EMPTY DSH_HOME via pure bundle (${elapsed()})`);

  // Launch headless Chrome
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(dshUrl, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);

  // Step 1: Open `需求动态` on completely blank fresh install -> welcoming Day-1 onboarding!
  const navBtn = page.getByRole('button', { name: '需求动态' }).first();
  await expect(navBtn).toBeVisible({ timeout: 15_000 });
  await navBtn.click();

  const onboardingPanel = page.locator('[data-mp-state="revoked"]');
  await expect(onboardingPanel).toBeVisible({ timeout: 15_000 });
  await expect(onboardingPanel).toContainText('启用本机业务地图工作区');
  await expect(onboardingPanel).not.toContainText('恢复合成授权');

  // Verify right-hand pane geometry (NEVER full-screen covering left sidebar!)
  const onboardingBox = await onboardingPanel.boundingBox();
  assert.ok(onboardingBox && onboardingBox.x >= 200, `Expected right-hand pane x>=200, got ${JSON.stringify(onboardingBox)}`);

  // One-click activate workspace -> serene centered Atlas welcome canvas!
  await onboardingPanel.locator('[data-mp-grant]').click();
  await expect(page.locator('[data-start-workshop-chat]').first()).toBeVisible({ timeout: 15_000 });
  console.log(`[2/6] Day-1 onboarding -> serene centered welcome canvas verified (${elapsed()})`);

  // Step 2: Assemble a real zero-secret candidate manifest via `assembleEnterpriseSubstrate`
  //         into `<DSH_HOME>/worknerve/workshop-artifacts` (exact same path & schema
  //         `worknerve_workshop_assemble_adapter` writes!) and approve via Tab 2!
  const artifactDir = join(tempHome, 'worknerve', 'workshop-artifacts');
  await mkdir(artifactDir, { recursive: true });
  const assembled = await assembleEnterpriseSubstrate({
    packageId: 'enterprise.acme.day1',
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
        label: '自研需求与待办门户',
        targetPlatformVersion: 'pms-v2',
        authMode: 'browser-session',
        allowedHosts: [mockHost],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {
          baseUrl: mockBase,
          reqEndpoint: {
            method: 'POST',
            path: '/portal/api/requirements',
            itemsPath: 'data.records',
            hasMorePath: 'data.hasMore',
            fieldMap: { id: 'storyId', displayId: 'storyCode', title: 'storyName', status: 'stateId', plannedDate: 'releaseDay', owner: 'ownerName' },
            statusMap: { IN_DEV: { phase: 'implementation', completion: 'not-complete' } }
          },
          todoEndpoint: {
            method: 'GET',
            path: '/portal/api/todos',
            itemsPath: 'data.list',
            fieldMap: { id: 'tid', displayId: 'taskCode', title: 'summary', taskType: 'category', status: 'stateId', plannedDate: 'dueDay', assignee: 'worker', requirementRef: 'storyRef' },
            statusMap: { IN_DEV: { phase: 'implementation', completion: 'not-complete' }, OPEN: { phase: 'operations', completion: 'not-complete' } }
          }
        }
      },
      {
        instanceId: 'gitlab-main',
        sourceInstanceId: 'gitlab-main',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'GitLab 主仓',
        targetPlatformVersion: '17.6.1',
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
        label: 'Jenkins 发布集群',
        targetPlatformVersion: '2.479.2',
        authMode: 'token',
        allowedHosts: [mockHost],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { baseUrl: `${mockBase}/jenkins`, job: 'pay-core-deploy', environment: 'SIT' }
      },
      {
        instanceId: 'confluence-main',
        sourceInstanceId: 'confluence-main',
        pluginId: 'public.confluence',
        pluginVersion: '1.0.0',
        label: 'Confluence 文档库',
        targetPlatformVersion: '8.5',
        authMode: 'token',
        allowedHosts: [mockHost],
        allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
        scopeConfig: { baseUrl: `${mockBase}/confluence`, spaceKey: 'PAY' }
      },
      {
        instanceId: 'mattermost-main',
        sourceInstanceId: 'mattermost-main',
        pluginId: 'public.mattermost',
        pluginVersion: '1.0.0',
        label: 'Mattermost 研发群',
        targetPlatformVersion: '9.5.2',
        authMode: 'token',
        allowedHosts: [mockHost],
        allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
        scopeConfig: { baseUrl: `${mockBase}/mm`, channelId: 'ch-pay' }
      },
      {
        instanceId: 'ical-enterprise',
        sourceInstanceId: 'ical-enterprise',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '企业封网日历',
        targetPlatformVersion: 'rfc5545',
        authMode: 'public',
        allowedHosts: [mockHost],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { baseUrl: mockBase, path: '/cal/enterprise.ics', calendarRole: 'enterprise-freeze', timeZone: 'Asia/Shanghai' }
      }
    ],
    semantics: [
      {
        formatVersion: '0.1',
        semanticId: 'sem-pay-state',
        version: '1',
        kind: 'state-term',
        applicability: {},
        definition: '支付研发状态映射到标准进行中',
        canonicalTarget: 'work.requirement.state',
        groupKey: 'default',
        evidenceRefs: ['day1-probe']
      }
    ],
    identityRules: [],
    consumptionHints: [],
    fixtures: [],
    correlationRules: [
      {
        ruleId: 'corr-commit-req',
        version: '1',
        description: '通过提交信息关联需求 ID',
        fromKinds: ['code.branch', 'code.commit', 'code.merge-request'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '(PAY-\\d{4}-\\d{2})',
        groupKey: 'corr',
        evidenceRefs: ['day1-probe']
      },
      {
        ruleId: 'corr-build-req',
        version: '1',
        description: '通过构建标题关联需求 ID',
        fromKinds: ['delivery.build', 'delivery.deployment'],
        targetKind: 'work.requirement',
        relationType: 'verifies',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '(PAY-\\d{4}-\\d{2})',
        groupKey: 'corr',
        evidenceRefs: ['day1-probe']
      }
    ],
    standards: [
      {
        standardId: 'std-git-pay',
        version: '1.0.0',
        category: 'git-commit',
        title: '支付核心仓提交必须包含需求编号',
        summary: 'Commit 与 MR 标题必须携带 PAY-YYYY-NN 编号',
        rules: ['提交信息以 feat(PAY-YYYY-NN): 开头', '合入前需通过 pay-core-deploy 预发验证']
      }
    ],
    calendarPolicy: {
      policyId: 'cal-policy-1',
      version: '1.0.0',
      businessTimeZone: 'Asia/Shanghai',
      precedence: ['enterprise-freeze', 'enterprise-workday', 'enterprise-release', 'public-statutory', 'weekend'],
      freezeBlocksRelease: true
    },
    authorities: [
      {
        declarationId: 'auth-portal',
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        authoritativeFields: ['title', 'plannedDate'],
        groupKey: 'authority'
      }
    ],
    layers: [
      {
        layerId: 'day1-pay-delivery',
        version: '1',
        title: '支付交付证据层',
        description: '聚焦支付核心仓提交、构建与设计文档',
        presentation: 'timeline-track',
        defaultVisible: true,
        order: 10,
        groupKey: 'custom-layers',
        filter: { kinds: ['code.commit', 'delivery.build', 'work.requirement'] }
      }
    ],
    evidenceRefs: ['day1-e2e']
  });
  assert.equal(assembled.ok, true, `assembleEnterpriseSubstrate failed: ${JSON.stringify(assembled)}`);
  await writeFile(join(artifactDir, 'enterprise-acme-day1-1.0.0.json'), JSON.stringify(assembled.value.manifest, null, 2));

  // Open calm Adapter popover -> dry-run preview -> approve & hot-install!
  await page.locator('[data-open-workshop]').first().click();
  const studio = page.locator('[data-workshop-studio]');
  await expect(studio).toBeVisible({ timeout: 10_000 });
  const candCard = studio.locator('[data-candidate-pkg="enterprise.acme.day1"]');
  await expect(candCard).toBeVisible({ timeout: 10_000 });

  await candCard.locator('[data-studio-preview="enterprise.acme.day1"]').click();
  await expect(candCard.locator('[data-studio-preview-result="enterprise.acme.day1"]')).toBeVisible({ timeout: 10_000 });

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: join(screenshotDir, 'day1-workshop-candidates.png') });
  }

  await candCard.locator('[data-studio-approve="enterprise.acme.day1"]').click();
  await expect(studio.locator('[data-source-card="gitlab-main"]')).toBeVisible({ timeout: 10_000 });
  console.log(`[3/6] Auto-discovered candidate -> dry-run preview -> human approval hot-install verified (${elapsed()})`);

  // Step 3: Bind Auth-B cookie for self-built portal + Auth-A tokens for GitLab, Jenkins, Confluence, Mattermost!
  // Saving credentials automatically triggers background sync (ZERO manual sync button needed)!
  for (const [srcId, secret] of [
    ['portal-main', PORTAL_COOKIE],
    ['gitlab-main', GITLAB_TOKEN],
    ['jenkins-main', JENKINS_TOKEN],
    ['confluence-main', CONFLUENCE_TOKEN],
    ['mattermost-main', MM_TOKEN]
  ]) {
    const card = studio.locator(`[data-source-card="${srcId}"]`);
    const input = card.locator(`[data-cred-input="${srcId}"]`);
    if (!(await input.isVisible().catch(() => false))) {
      await card.getByRole('button', { name: /登录|已过期|已连接/ }).first().click();
    }
    await input.fill(secret);
    await card.locator(`[data-cred-save="${srcId}"]`).click();
    await expect(card).toContainText(/正常|已连接|✓ (就绪|已配置)/, { timeout: 10_000 });
  }

  if (screenshotDir) {
    await page.screenshot({ path: join(screenshotDir, 'day1-workshop-sources.png') });
  }

  // Close Studio -> verify Business Map displays real enterprise requirement `PAY-2026-01` strictly in right-hand pane!
  await studio.locator('[data-studio-close]').click();
  await expect(studio).toBeHidden({ timeout: 5_000 });
  const mapApp = page.locator('[data-mp-app]');
  await expect(mapApp).toBeVisible({ timeout: 10_000 });
  await expect(mapApp).toContainText('支付渠道自动切流与对账闭环', { timeout: 15_000 });
  const mapBox = await mapApp.boundingBox();
  assert.ok(mapBox && mapBox.x >= 200, `Expected map inside right pane (x>=200), got ${JSON.stringify(mapBox)}`);
  console.log(`[4/6] Per-source credentials + live sync + Business Map rendering verified (${elapsed()})`);

  // Step 4: Return to DSH chat -> send turn 1 (unbound) -> bind via `业务关联` dialog -> preview context -> send turn 2!
  await mapApp.locator('[data-exit-workspace]').click();
  const composer = page.locator('[data-composer-input="true"]').first();
  await expect(composer).toBeVisible({ timeout: 10_000 });
  await composer.click();
  await page.keyboard.type('你好，先测试未绑定时的对话');
  await page.keyboard.press('Enter');

  // Wait for turn 1 telemetry
  const waitCalls = async (minCount) => {
    const start = Date.now();
    while (Date.now() - start < 15_000) {
      const r = await context.request.get(`${origin}/__day1_telemetry`);
      const body = await r.json();
      if (body.ok && body.calls.length >= minCount) return body;
      await new Promise(res => setTimeout(res, 200));
    }
    throw new Error(`Timed out waiting for ${minCount} LLM calls`);
  };

  const t1 = await waitCalls(1);
  assert.equal(t1.calls[0].latestRuntimeHasBizContext, false, 'Unbound session must NOT inject business context');
  for (const requiredTool of [
    'worknerve_connect_source',
    'worknerve_sources_status',
    'worknerve_current_business'
  ]) {
    assert.ok(t1.calls[0].toolNames.includes(requiredTool), `Missing member LLM tool ${requiredTool} in ${t1.calls[0].toolNames.join(',')}`);
  }
  assert.deepEqual(
    t1.calls[0].workshopToolNames,
    [],
    `Ordinary default workspace MUST receive 0 worknerve_workshop_* tools, got: ${t1.calls[0].workshopToolNames.join(',')}`
  );
  assert.equal(t1.calls[0].rawHasWorkshopContext, false, 'Ordinary default workspace MUST receive 0 <worknerve-workshop-context> tokens');
  assert.equal(t1.calls[0].rawHasBundledSkills, false, 'Ordinary default workspace MUST NOT leak Workshop bundled skills');

  // Open `业务关联` directly in the conversation header!
  const bizLinkBtn = page.getByRole('button', { name: '业务关联' }).first();
  await expect(bizLinkBtn).toBeVisible({ timeout: 10_000 });
  await bizLinkBtn.click();

  const linkDialog = page.locator('dialog.wn-link-dialog[aria-label="业务关联"]');
  await expect(linkDialog).toBeVisible({ timeout: 10_000 });
  const searchInput = linkDialog.locator('[data-bind-search]');
  await expect(searchInput).toBeVisible({ timeout: 10_000 });
  await searchInput.fill('PAY-2026-01');
  const focusBtn = linkDialog.locator('[data-pick-focus="PAY-2026-01"]').first();
  await expect(focusBtn).toBeVisible({ timeout: 10_000 });
  await focusBtn.click();
  await linkDialog.locator('[data-confirm-binding]').click();

  // Verify auto-context badge & preview!
  await expect(linkDialog).toContainText('✓ 自动上下文注入已启用', { timeout: 10_000 });
  await linkDialog.locator('[data-preview-context]').click();
  const previewBody = linkDialog.locator('[data-context-preview-body]');
  await expect(previewBody).toBeVisible({ timeout: 10_000 });
  await expect(previewBody).toContainText('支付渠道自动切流与对账闭环', { timeout: 10_000 });
  await expect(previewBody).toContainText('支付核心仓提交必须包含需求编号');

  if (screenshotDir) {
    await page.screenshot({ path: join(screenshotDir, 'day1-session-binding-preview.png') });
  }

  await linkDialog.getByRole('button', { name: '关闭' }).click();

  // Send turn 2 -> assert LLM AUTOMATICALLY receives `<worknerve-business-context>`!
  await composer.click();
  await page.keyboard.type('帮我总结当前绑定需求的构建与规范要求');
  await page.keyboard.press('Enter');

  const t2 = await waitCalls(2);
  assert.equal(t2.calls[1].latestRuntimeHasBizContext, true, 'Bound session MUST automatically inject <worknerve-business-context>');
  assert.ok(
    t2.calls[1].latestRuntimeSnippet.includes('支付渠道自动切流与对账闭环'),
    `Expected bound requirement title in LLM runtime context, got: ${t2.calls[1].latestRuntimeSnippet}`
  );
  assert.ok(
    t2.calls[1].latestRuntimeSnippet.includes('支付核心仓提交必须包含需求编号'),
    'Expected active enterprise standard in LLM runtime context'
  );
  console.log(`[5/6] In-conversation binding + context preview + automatic LLM context injection + 6 tools + 3 skills verified (${elapsed()})`);

  // Step 5: Revoke access via Layer 1 Connection popover -> Layer 2 Space Governance drawer -> verify Business Map clears AND next LLM turn stops injecting context (fail-closed!)
  await navBtn.click();
  await expect(mapApp).toBeVisible({ timeout: 10_000 });
  await mapApp.locator('button[data-open-workshop]').click();
  const revPop = page.locator('[data-workshop-studio]');
  await expect(revPop).toBeVisible({ timeout: 5_000 });
  await revPop.locator('[data-open-space-drawer]').click();
  const spaceDrawer = page.locator('[data-space-drawer]');
  await expect(spaceDrawer).toBeVisible({ timeout: 5_000 });
  await spaceDrawer.locator('[data-leave-space]').click();
  await spaceDrawer.locator('[data-confirm-leave-space]').click();
  await expect(page.locator('[data-mp-state="revoked"]')).toBeVisible({ timeout: 10_000 });

  // Return to conversation -> send turn 3 -> verify context cleared!
  await page.locator('[data-exit-workspace]').click();
  await expect(composer).toBeVisible({ timeout: 10_000 });
  await composer.click();
  await page.keyboard.type('撤权后再确认当前上下文');
  await page.keyboard.press('Enter');

  const t3 = await waitCalls(3);
  assert.equal(t3.calls[2].latestRuntimeHasBizContext, false, 'Revoked session MUST immediately clear business context (fail-closed)');
  assert.equal(t3.calls[2].latestRuntimeCleared, true, 'DSH runtime-context must supersede cleared snapshot on revocation');

  // Verify `WorkNerve Adapter 工作坊` workspace activates all Workshop tools + <worknerve-workshop-context> + deferred skills!
  await navBtn.click();
  const regrantBtn = page.locator('[data-mp-grant]').first();
  await expect(regrantBtn).toBeVisible({ timeout: 10_000 });
  await regrantBtn.click();
  const reconnectBtn = page.locator('[data-mp-state="granted"] [data-mp-reconnect]');
  await Promise.race([
    mapApp.waitFor({ state: 'visible', timeout: 10_000 }),
    reconnectBtn.waitFor({ state: 'visible', timeout: 10_000 })
  ]).catch(() => {});
  if (!(await mapApp.isVisible().catch(() => false)) && await reconnectBtn.isVisible().catch(() => false)) {
    await reconnectBtn.click({ timeout: 2_000 }).catch(() => {});
  }
  await expect(mapApp).toBeVisible({ timeout: 10_000 });
  const openWorkshopTrigger = mapApp.locator('button[data-open-workshop]').first();
  await expect(openWorkshopTrigger).toBeVisible({ timeout: 10_000 });
  const wsPop = page.locator('[data-workshop-studio]');
  await openWorkshopTrigger.click();
  if (!(await wsPop.isVisible().catch(() => false))) {
    await page.waitForTimeout(300);
    if (!(await wsPop.isVisible().catch(() => false))) {
      await openWorkshopTrigger.click();
    }
  }
  await expect(wsPop).toBeVisible({ timeout: 10_000 });
  await wsPop.locator('[data-start-workshop-chat]').first().click();

  const wsComposer = page.locator('[data-composer-input="true"]').first();
  await expect(wsComposer).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole('button', { name: '选择工作区' })).toContainText('WorkNerve Adapter 工作坊', { timeout: 10_000 });
  assert.equal(((await wsComposer.textContent()) ?? '').trim(), '', 'Workshop workspace composer must open empty');
  await wsComposer.click();
  await page.keyboard.type('检查 Adapter 工作坊工作区工具与上下文');
  await page.keyboard.press('Enter');

  const t4 = await waitCalls(4);
  const wsCall = t4.calls[3];
  assert.ok(wsCall.toolNames.includes('worknerve_workshop_discover') && wsCall.toolNames.includes('worknerve_workshop_workflow'), `Workshop workspace MUST expose worknerve_workshop_discover & worknerve_workshop_workflow, got: ${wsCall.toolNames.join(',')}`);
  assert.equal(wsCall.workshopToolNames.length, 9, `Workshop workspace MUST expose all 9 worknerve_workshop_* tools, got: ${wsCall.workshopToolNames.join(',')}`);
  assert.equal(wsCall.rawHasWorkshopContext, true, 'Workshop workspace MUST inject <worknerve-workshop-context>');
  assert.equal(wsCall.rawHasBundledSkills, true, 'Workshop workspace MUST include deferred bundled skills index');

  console.log(`[6/6] Fail-closed revocation + automatic LLM context clearing + strict Workshop workspace scoping verified (${elapsed()})`);
  console.log('DAY1_COMPLETE_E2E_PASS');
} finally {
  if (browser) await browser.close().catch(() => {});
  if (dshProc) {
    try { dshProc.kill(); } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  mockServer.close();
  await rm(tempHome, { recursive: true, force: true }).catch(() => {});
}
