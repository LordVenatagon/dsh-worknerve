// Formal Phase-1 Real-DSH UX & Workshop Chat-Flow E2E Verification.
// Runs against real installed Desktop DSH (`WORKNERVE_DSH_DESKTOP_ROOT`) with
// `packages/dsh-plugin/dist/{dsh,dsh-workshop}` inside an isolated temp `DSH_HOME`
// (zero pre-seeded DBs, zero WORKNERVE_* env vars, headless Playwright 1440x900):
//   Act 1: Stage A cold start (0 flashes, lazy `WorkNerve 业务观察`) & direct pull-install hoist
//   Act 2: Workshop chat UX (`DraftWorkshopStarter`, `turnTail` follow-ups, mutually exclusive
//          `Adapter 初始化引导` right panel, hidden `业务关联`, `pay-core` workspace isolation)
//   Act 3: Stage B multi-source no-rug-pull, folded public sources, real self-signed TLS CA,
//          false-affordance suppression & inline multi-row credential save
//   Act 4: Stage C silent baseline, topbar personal layer (no contradiction), ED-07 secret
//          scrubbing, viewer identity disable-when-confirmed, pull-update (^2.0.0 fail-closed
//          vs v1.1.0 preserving creds), post-baseline delta unread & two-step local reset

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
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

const SYNTH_GITLAB_PAT = ['glpat', 'phase1e2e', '99887766'].join('-');
const SYNTH_JENKINS_CRED = ['alice', 'jenkins-api-token'].join(':');
const SYNTH_JENKINS_BASIC = 'Basic ' + Buffer.from(SYNTH_JENKINS_CRED, 'utf8').toString('base64');
const FAKE_SECRET_SUFFIX = 'secret1234567890';
const FAKE_FEEDBACK_SECRET = `glpat-${FAKE_SECRET_SUFFIX}`;

const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

function listenServer(server) {
  return new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      res({ port: addr.port, host: `127.0.0.1:${addr.port}` });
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

function generateSelfSignedTlsPem() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const derLen = len => {
    if (len < 128) return Buffer.from([len]);
    const hex = len.toString(16);
    const bytes = Buffer.from(hex.length % 2 === 0 ? hex : '0' + hex, 'hex');
    return Buffer.concat([Buffer.from([0x80 | bytes.length]), bytes]);
  };
  const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
  const seq = (...items) => tlv(0x30, Buffer.concat(items));
  const set = (...items) => tlv(0x31, Buffer.concat(items));
  const oid = bytes => tlv(0x06, Buffer.from(bytes));
  const utf8 = str => tlv(0x0c, Buffer.from(str, 'utf8'));
  const utc = d => {
    const p = n => String(n).padStart(2, '0');
    const s = String(d.getUTCFullYear()).slice(-2) + p(d.getUTCMonth() + 1) + p(d.getUTCDate())
      + p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + 'Z';
    return tlv(0x17, Buffer.from(s, 'ascii'));
  };
  const alg = seq(oid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]), Buffer.from([0x05, 0x00]));
  const cn = seq(set(seq(oid([0x55, 0x04, 0x03]), utf8('127.0.0.1'))));
  const validity = seq(utc(new Date(Date.now() - 60_000)), utc(new Date(Date.now() + 48 * 3600_000)));
  const ver = tlv(0xa0, Buffer.from([0x02, 0x01, 0x02]));
  const serial = tlv(0x02, Buffer.from([0x01, 0x23, 0x45, 0x67]));
  const san = seq(tlv(0x87, Buffer.from([127, 0, 0, 1])));
  const ext = tlv(0xa3, seq(seq(oid([0x55, 0x1d, 0x11]), tlv(0x04, san))));
  const tbs = seq(ver, serial, alg, cn, validity, cn, spkiDer, ext);
  const sig = cryptoSign('sha256', tbs, privateKey);
  const certDer = seq(tbs, alg, tlv(0x03, Buffer.concat([Buffer.from([0x00]), sig])));
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  return { keyPem, certPem: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n` };
}

const tempHome = await mkdtemp(join(await realpath(tmpdir()), 'wn-phase1-ux-e2e-'));
let gitlabServer;
let jenkinsServer;
let portalConfServer;
let tlsServer;
let dshProc;
let browser;
let context;
let page;
let origin = '';
let dshStderr = '';
const pageErrors = [];
const consoleErrors = [];
const spurious403s = [];

try {
  // 1. Start 4 local mock servers (GitLab HTTP, Jenkins HTTP, Portal+Confluence HTTP, Real Self-Signed HTTPS)
  let postBaselineDelta = false;
  let portalBaseUrl = '';

  gitlabServer = createHttpServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/') return json(200, { service: 'gitlab', status: 'ok' });
    if (req.headers['private-token'] !== SYNTH_GITLAB_PAT) return json(401, { message: '401 Unauthorized' });
    if (url.pathname === '/api/v4/version') return json(200, { version: '17.6.2-ee', revision: 'p1' });
    if (url.pathname.endsWith('/repository/branches')) {
      const list = [{ name: 'feat/PAY-2026-01-failover', commit: { id: 'c100001aabbcc', committed_date: '2026-12-24T08:30:00Z' } }];
      if (postBaselineDelta) list.unshift({ name: 'fix/PAY-2026-01-retry', commit: { id: 'd200002ddeeff', committed_date: '2026-12-26T02:30:00Z' } });
      return json(200, list);
    }
    if (url.pathname.endsWith('/repository/commits')) {
      const list = [{ id: 'c100001aabbcc', short_id: 'c100001a', title: 'feat(PAY-2026-01): failover probe', message: 'feat(PAY-2026-01): failover probe', author_name: '周岚', committed_date: '2026-12-24T08:30:00Z' }];
      if (postBaselineDelta) list.unshift({ id: 'd200002ddeeff', short_id: 'd200002d', title: 'fix(PAY-2026-01): standby callback retry', message: 'fix(PAY-2026-01): standby callback retry', author_name: '周岚', committed_date: '2026-12-26T02:35:00Z' });
      return json(200, list);
    }
    if (url.pathname.endsWith('/merge_requests')) {
      const list = [{ iid: 88, title: 'MR !88 PAY-2026-01 支付渠道自动切流与对账闭环', state: 'opened', source_branch: 'feat/PAY-2026-01-failover', target_branch: 'main', sha: 'c100001aabbcc', author: { username: 'zhoulan', name: '周岚' }, updated_at: '2026-12-24T08:45:00Z' }];
      if (postBaselineDelta) list.unshift({ iid: 89, title: 'MR !89 PAY-2026-01 备通道回执重试热修复', state: 'opened', source_branch: 'fix/PAY-2026-01-retry', target_branch: 'main', sha: 'd200002ddeeff', author: { username: 'zhoulan', name: '周岚' }, updated_at: '2026-12-26T02:36:00Z' });
      return json(200, list);
    }
    return json(404, { error: 'not-found' });
  });

  jenkinsServer = createHttpServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Jenkins': '2.479.2' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/') return json(200, { service: 'jenkins', version: '2.479.2' });
    if (req.headers.authorization !== SYNTH_JENKINS_BASIC) return json(401, { error: '401 Unauthorized' });
    if (url.pathname === '/api/json') return json(200, { mode: 'NORMAL', jobs: [{ name: 'pay-core-sit' }] });
    if (url.pathname === '/job/pay-core-sit/api/json') {
      return json(200, {
        name: 'pay-core-sit',
        builds: [
          { number: 88, building: false, result: 'FAILURE', timestamp: Date.parse('2026-12-25T10:15:00Z'), actions: [{ lastBuiltRevision: { SHA1: 'c100001aabbcc', branch: [{ name: 'origin/feat/PAY-2026-01-failover' }] } }] },
          { number: 87, building: false, result: 'SUCCESS', timestamp: Date.parse('2026-12-24T09:10:00Z'), actions: [{ lastBuiltRevision: { SHA1: 'b099999001122', branch: [{ name: 'origin/feat/SETTLE-2026-02-batch' }] } }] }
        ]
      });
    }
    return json(404, { error: 'not-found' });
  });

  portalConfServer = createHttpServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Confluence-Version': '8.5.14' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/rest/api/space') return json(200, { results: [{ key: 'PAY', name: '支付知识库' }] });
    if (url.pathname === '/rest/api/content' || url.pathname === '/rest/api/content/search') {
      return json(200, {
        results: [{ id: 'CONF-101', type: 'page', status: 'current', title: 'PAY-2026-01 支付切流设计方案', space: { key: 'PAY' }, version: { number: 3, when: '2026-12-24T07:30:00Z', by: { displayName: '周岚' } }, body: { storage: { value: '<p>关联需求 PAY-2026-01。</p>' } }, _links: { base: portalBaseUrl, webui: '/pages/CONF-101' } }]
      });
    }
    if (url.pathname === '/portal/api/requirements') {
      return json(200, {
        data: {
          hasMore: false,
          records: [
            { storyId: 'PAY-2026-01', storyCode: 'PAY-2026-01', storyName: '支付渠道自动切流与对账闭环', stateId: 'IN_DEV', releaseDay: '2026-12-24', ownerName: '周岚' },
            { storyId: 'SETTLE-2026-02', storyCode: 'SETTLE-2026-02', storyName: '清结算 T+1 批处理窗口优化', stateId: 'IN_DEV', releaseDay: '2026-12-30', ownerName: '林晓' }
          ]
        }
      });
    }
    if (url.pathname === '/portal/api/todos') {
      return json(200, {
        data: {
          list: [
            { tid: 'TASK-101', taskCode: 'TASK-101', storyRef: 'PAY-2026-01', summary: '实现主备通道健康探针与熔断切换', category: 'dev', stateId: 'IN_DEV', worker: '周岚', dueDay: '2026-12-24' },
            { tid: 'TASK-102', taskCode: 'TASK-102', storyRef: 'PAY-2026-01', summary: '备通道回执异步补单与重试队列', category: 'dev', stateId: 'BLOCKED', worker: '赵清', dueDay: '2026-12-25' }
          ]
        }
      });
    }
    return json(404, { error: 'not-found' });
  });

  const { keyPem, certPem } = generateSelfSignedTlsPem();
  tlsServer = createHttpsServer({ key: keyPem, cert: certPem }, (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ status: 'OK' }));
  });

  const [glAddr, jkAddr, pcAddr, tlsAddr] = await Promise.all([
    listenServer(gitlabServer),
    listenServer(jenkinsServer),
    listenServer(portalConfServer),
    listenServer(tlsServer)
  ]);
  const glBaseUrl = `http://${glAddr.host}`;
  const jkBaseUrl = `http://${jkAddr.host}`;
  portalBaseUrl = `http://${pcAddr.host}`;
  const tlsBaseUrl = `https://${tlsAddr.host}`;

  let tlsErrCode = '';
  try { await fetch(`${tlsBaseUrl}/api/v4/system/ping`); } catch (e) { tlsErrCode = String(e?.cause?.code || e?.code || e?.message || ''); }
  assert.match(tlsErrCode, /DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN/i, `Expected real self-signed TLS cert error, got: ${tlsErrCode}`);

  // 2. Setup isolated DSH profile using packages/dsh-plugin/dist/{dsh,dsh-workshop} + deterministic mock LLM
  const profileDir = join(tempHome, 'profiles', 'phase1-ux');
  const wnPkgDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-plugin');
  const wnWsPkgDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-workshop-plugin');
  const mockLlmDir = join(profileDir, 'node_modules', 'phase1-mock-llm');
  const payCoreDir = join(tempHome, 'repos', 'pay-core');
  await Promise.all([
    mkdir(wnPkgDir, { recursive: true }),
    mkdir(wnWsPkgDir, { recursive: true }),
    mkdir(mockLlmDir, { recursive: true }),
    mkdir(payCoreDir, { recursive: true })
  ]);
  await cp(distDshDir, wnPkgDir, { recursive: true });
  await cp(distWorkshopDir, wnWsPkgDir, { recursive: true });

  await writeFile(join(mockLlmDir, 'package.json'), JSON.stringify({
    name: 'phase1-mock-llm', version: '0.0.0', type: 'module', exports: { '.': './index.js' }
  }));
  await writeFile(join(mockLlmDir, 'index.js'), `
export const name = 'phase1-mock-llm';
export const inject = ['llm', 'webServer', 'workspaceRegistry'];
export async function apply(ctx) {
  const calls = [];
  const toolQueue = [];
  ctx.llm.registerAdapter(['phase1-mock'], {
    providerInfo(p) { return { id: p, name: 'Phase1 Mock', enabled: true }; },
    providerRetryPolicy() { return undefined; },
    capabilities() { return { streaming: true, toolCalling: true }; },
    imageRequestTarget(_p, _m, img) { return { width: img.width, height: img.height, maxImageBytes: img.bytes, imageTargetBytes: img.bytes }; },
    async listModels(p) { return [{ id: 'mock-1', name: 'Mock 1', provider: p }]; },
    async resolveModel(p, m) { return { provider: p, id: m, name: m }; },
    async prepareCall(p, m) {
      return {
        model: { provider: p, id: m, name: m },
        stream: (req) => (async function* () {
          const toolNames = (req.tools || []).map(t => t.name);
          const msgs = Array.isArray(req.messages) ? req.messages : [];
          const realUserMsgs = msgs.filter(x => x?.source?.kind === 'user');
          const userMsgs = realUserMsgs.length > 0 ? realUserMsgs : msgs.filter(x => x?.role === 'user');
          const lastMsg = userMsgs[userMsgs.length - 1];
          const lastUserText = !lastMsg ? '' : typeof lastMsg.content === 'string'
            ? lastMsg.content
            : Array.isArray(lastMsg.content) ? lastMsg.content.filter(b => typeof b?.text === 'string').map(b => b.text).join('\\n') : '';
          if (!req.purpose && toolNames.length > 0) {
            const raw = JSON.stringify({ system: req.system ?? null, messages: msgs });
            calls.push({
              at: Date.now(),
              lastUserText: lastUserText.slice(0, 200),
              toolNames,
              workshopToolNames: toolNames.filter(n => n.startsWith('worknerve_workshop_')),
              hasWorkshopContext: raw.includes('<worknerve-workshop-context')
            });
            if (toolQueue.length > 0) {
              const tc = toolQueue.shift();
              const callId = 'tc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
              const argStr = JSON.stringify(tc.args || {});
              yield { type: 'block-start', index: 0, blockType: 'tool-call' };
              yield { type: 'tool-call-delta', index: 0, id: callId, name: tc.name, argumentsDelta: argStr };
              yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: callId, name: tc.name, arguments: argStr } };
              yield { type: 'finish', reason: { kind: 'tool-calls' }, usage: { inputTokens: 16, outputTokens: 8 } };
              return;
            }
          }
          let replyText;
          if (lastUserText.includes('pay-core 普通测试')) {
            replyText = '普通代码工作区回复：\\n1. 检查支付路由幂等锁\\n2. 补充单元测试断言';
          } else if (lastUserText.includes('1. 接入已发现平台')) {
            replyText = [
              '已完成 3 个企业数据源只读字段探测。',
              '',
              '请选择下一步操作：',
              '1. **生成 6 层 Adapter 配置（推荐）**：组装并打包零秘密企业 Adapter',
              '2. **补充其他自建平台地址**：贴出未发现的内部服务链接'
            ].join('\\n');
          } else if (lastUserText.includes('1. 生成 6 层 Adapter 配置')) {
            replyText = '已完成本机审批打包与企业 Adapter 热安装。';
          } else {
            replyText = [
              '已完成本机环境与可用平台扫描，发现 3 个企业数据源端点。',
              '',
              '请选择下一步操作：',
              '1. **接入已发现平台（推荐）**：对已发现端点执行只读字段探测',
              '2. **输入自建平台地址**：贴出其他内部平台链接或 URL',
              '3. **查看当前初始化检查点**：核对 6 步引导状态'
            ].join('\\n');
          }
          yield { type: 'block-start', index: 0, blockType: 'text' };
          yield { type: 'text-delta', index: 0, text: replyText };
          yield { type: 'block-end', index: 0, block: { type: 'text', text: replyText } };
          yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 16, outputTokens: 24 } };
        })()
      };
    }
  });
  ctx.webServer.register({
    kind: 'exact',
    path: '/__phase1_control',
    handler: async (req, res) => {
      if (req.method === 'POST') {
        let body = '';
        for await (const c of req) body += c;
        const parsed = JSON.parse(body || '{}');
        if (parsed.action === 'add-workspace') {
          const ws = await ctx.workspaceRegistry.create(parsed.cwd, parsed.title);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, workspace: ws }));
          return;
        }
        if (parsed.action === 'queue-tools' && Array.isArray(parsed.tools)) {
          toolQueue.push(...parsed.tools);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, queued: toolQueue.length }));
        return;
      }
      const workspaces = ctx.workspaceRegistry.list().map(w => ({ id: w.id, title: w.title, cwd: w.cwd }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, calls, workspaces, pendingQueue: toolQueue.length }));
    }
  });
}
`);

  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'phase1-ux-profile',
    private: true,
    dependencies: {
      '@worknerve/dsh-plugin': '0.1.0',
      '@worknerve/dsh-workshop-plugin': '0.1.0',
      'phase1-mock-llm': '0.0.0'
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
    '- id: agent-default-model\n  config:\n    provider: phase1-mock\n    model: mock-1',
    '- insert:\n    - id: phase1-mock-llm\n      name: phase1-mock-llm'
  ].join('\n') + '\n');

  dshProc = spawn(exePath, ['--expose-internals', cliPath, '--profile', 'phase1-ux', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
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
  });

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

  for (const opts of [{ channel: 'chrome', headless: true }, { channel: 'msedge', headless: true }, { headless: true }]) {
    try { browser = await chromium.launch(opts); break; } catch {}
  }
  assert.ok(browser, 'Failed to launch headless Chromium');
  context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
  page = await context.newPage();

  page.on('pageerror', e => pageErrors.push(e.stack || e.message || String(e)));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', res => {
    const u = res.url();
    if (res.status() === 403 && u.includes('127.0.0.1')) {
      spurious403s.push(`${res.request().method()} ${new URL(u).pathname}`);
    }
  });
  await page.addInitScript(() => {
    window.__WN_FLASH_LOG__ = { emptyFilter: false, syntheticRevoke: false, whiteScreen: false };
    const scan = () => {
      const txt = document.body?.innerText || '';
      if (txt.includes('当前筛选没有需求')) window.__WN_FLASH_LOG__.emptyFilter = true;
      if (txt.includes('恢复合成授权')) window.__WN_FLASH_LOG__.syntheticRevoke = true;
      const mp = document.querySelector('[data-mp-app]');
      if (mp && (mp.innerHTML || '').trim().length === 0) window.__WN_FLASH_LOG__.whiteScreen = true;
    };
    const start = () => {
      if (!document.documentElement) { requestAnimationFrame(start); return; }
      scan();
      new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    };
    start();
  });

  const getCtrl = async () => (await context.request.get(`${origin}/__phase1_control`)).json();
  await page.goto(dshUrl, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);

  // =========================================================================
  // ACT 1 · Stage A Cold Start & Direct Pull-Install Goal Alignment
  // =========================================================================
  const bootCtrl = await getCtrl();
  assert.equal(bootCtrl.workspaces.some(w => (w.title || '').includes('WorkNerve 业务观察')), false, 'WorkNerve 业务观察 must be lazy on boot');

  const navBtn = page.getByRole('button', { name: '需求动态' }).first();
  await expect(navBtn).toBeVisible({ timeout: 15_000 });
  await navBtn.click();

  const revokedGate = page.locator('[data-mp-state="revoked"]');
  await expect(revokedGate).toBeVisible({ timeout: 15_000 });
  await expect(revokedGate).toContainText('启用本机业务地图工作区');
  await expect(revokedGate).not.toContainText('恢复合成授权');
  await revokedGate.locator('[data-mp-grant]').click();

  const welcomeStageA = page.locator('[data-enterprise-welcome]');
  await expect(welcomeStageA).toBeVisible({ timeout: 15_000 });
  // Only the single expected pre-grant `/__worknerve_next/workspace` probe may return 403 before Day-1 grant.
  const preGrantUnexpected403s = spurious403s.filter(x => x !== 'GET /__worknerve_next/workspace');
  assert.deepEqual(preGrantUnexpected403s, [], `Unexpected pre-grant 403s: ${JSON.stringify(preGrantUnexpected403s)}`);
  spurious403s.length = 0;
  consoleErrors.length = 0;
  const act1Flash = await page.evaluate(() => window.__WN_FLASH_LOG__);
  assert.equal(act1Flash.emptyFilter, false, 'Unexpected "当前筛选没有需求" flash on Stage A cold start');
  assert.equal(act1Flash.syntheticRevoke, false, 'Unexpected "恢复合成授权" flash on Stage A cold start');
  assert.equal((await getCtrl()).workspaces.some(w => (w.title || '').includes('WorkNerve 业务观察')), false, 'WorkNerve 业务观察 must not be created in Stage A');

  // Click `[data-open-workshop-status]` -> Layer 2 SpaceGovernanceDrawer opens directly with `[data-install-from-source]` hoisted at top!
  const openStatusBtn = welcomeStageA.locator('[data-open-workshop-status]');
  await expect(openStatusBtn).toContainText('已有团队连接包？查看连接');
  await openStatusBtn.click();
  const spaceDrawer = page.locator('[data-space-drawer]');
  await expect(spaceDrawer).toBeVisible({ timeout: 10_000 });
  const hoistedInstallBox = spaceDrawer.locator('[data-install-from-source]');
  await expect(hoistedInstallBox).toBeVisible({ timeout: 5_000 });
  const firstChunkAttr = await spaceDrawer.locator('.wn-sd-body > [data-space-chunk]').first().getAttribute('data-space-chunk');
  assert.equal(firstChunkAttr, 'install', `Expected [data-install-from-source] hoisted in first chunk ("install"), got "${firstChunkAttr}"`);
  const [installRect, connRect] = await Promise.all([
    hoistedInstallBox.boundingBox(),
    spaceDrawer.locator('[data-space-chunk="connections"]').boundingBox()
  ]);
  assert.ok(installRect && connRect && installRect.y < connRect.y, 'Expected [data-install-from-source] positioned above connections chunk');
  await spaceDrawer.locator('[data-space-drawer-close]').click();
  await expect(spaceDrawer).toBeHidden({ timeout: 5_000 });
  console.log(`[Act 1/4 PASS] Stage A cold start (0 flashes, lazy observation ws) & hoisted pull-install drawer verified (${elapsed()})`);

  // =========================================================================
  // ACT 2 · Workshop Chat UX & Ordinary Workspace (`pay-core`) Isolation
  // =========================================================================
  const addWs = await (await context.request.post(`${origin}/__phase1_control`, {
    data: { action: 'add-workspace', cwd: payCoreDir, title: 'pay-core' }
  })).json();
  assert.equal(addWs.ok, true);

  // Verify ordinary workspace `pay-core` has 0 workshop tools, 0 `<worknerve-workshop-context>`, and 0 workshop DOM nodes!
  await page.getByRole('button', { name: '返回会话' }).first().click();
  const composer = page.locator('[data-composer-input="true"]').first();
  await expect(composer).toBeVisible({ timeout: 10_000 });

  const wsPicker = page.getByRole('button', { name: /选择工作区|默认工作区|default-workspace/i }).first();
  if (await wsPicker.isVisible().catch(() => false)) {
    await wsPicker.click();
    await page.locator('[role="menu"], [role="listbox"]').getByText('pay-core').first().click();
    await expect(wsPicker).toContainText('pay-core', { timeout: 5_000 });
    await page.waitForFunction(() => {
      const items = Array.from(document.querySelectorAll('[role="treeitem"]'));
      const payIdx = items.findIndex(el => (el.textContent || '').trim() === 'pay-core');
      return payIdx >= 0 && items[payIdx]?.getAttribute('aria-expanded') === 'true' && items[payIdx + 1]?.getAttribute('aria-selected') === 'true';
    }, undefined, { timeout: 5_000 });
  }
  await expect(composer).toBeVisible({ timeout: 10_000 });
  assert.equal(await page.locator('[data-workshop-draft-chip], [data-workshop-draft-bar]').count(), 0, 'pay-core draft must have 0 workshop DOM nodes');
  await composer.click();
  await page.keyboard.insertText('pay-core 普通测试');
  await page.keyboard.press('Enter');
  await expect(page.getByText('检查支付路由幂等锁').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(250);
  const payCtrl = await getCtrl();
  const payCall = payCtrl.calls.at(-1);
  assert.ok(payCall, 'Expected pay-core LLM call telemetry');
  assert.deepEqual(payCall.workshopToolNames, [], `pay-core must have 0 workshop tools, got: ${payCall.workshopToolNames.join(',')}`);
  assert.equal(payCall.hasWorkshopContext, false, 'pay-core must have 0 <worknerve-workshop-context>');
  assert.equal(
    await page.locator('[data-workshop-draft-chip], [data-workshop-turn-followups], [data-workshop-workflow-bar], [data-workshop-workflow-brief]').count(),
    0,
    'pay-core must render 0 workshop DOM nodes'
  );
  const payAutoKeys = await page.evaluate(() => Object.keys(window.sessionStorage).filter(k => k.startsWith('wn.workshopAutoOpened.')));
  assert.equal(payAutoKeys.length, 0, 'pay-core must write 0 wn.workshopAutoOpened sessionStorage keys');
  const panelToggle = page.locator('[data-session-panel-toggle]').first();
  if ((await panelToggle.getAttribute('aria-expanded')) === 'true') {
    await panelToggle.click();
    await expect(panelToggle).toHaveAttribute('aria-expanded', 'false');
  }

  // Open `WorkNerve Adapter 工作坊` -> blank composer + serene `[data-workshop-draft-chip]` -> 1-click auto-send Turn 1!
  await navBtn.click();
  await expect(welcomeStageA).toBeVisible({ timeout: 10_000 });
  await welcomeStageA.locator('[data-start-workshop-chat]').click();
  await expect(composer).toBeVisible({ timeout: 10_000 });
  assert.equal(((await composer.textContent()) ?? '').trim(), '', 'Workshop composer must be blank on open');
  assert.equal((await getCtrl()).workspaces.some(w => (w.title || '').includes('WorkNerve 业务观察')), false, 'Opening Workshop must not create WorkNerve 业务观察');

  const draftChip = page.locator('[data-workshop-draft-chip]').first();
  await expect(draftChip).toBeVisible({ timeout: 10_000 });
  await expect(draftChip).toContainText('初始化 1/6 · 开始引导');
  await draftChip.click(); // 1-click auto-send (zero manual Enter!)

  await expect(page.getByText('已完成本机环境与可用平台扫描').first()).toBeVisible({ timeout: 15_000 });
  const wsTurn1Call = (await getCtrl()).calls.at(-1);
  assert.equal(wsTurn1Call.workshopToolNames.length, 11, `Workshop must expose all 11 workshop tools, got ${wsTurn1Call.workshopToolNames.length}`);
  assert.equal(wsTurn1Call.workshopToolNames.includes('worknerve_workshop_probe_source'), true, 'Workshop must expose worknerve_workshop_probe_source');
  assert.equal(wsTurn1Call.workshopToolNames.includes('worknerve_workshop_request_probe_credential'), true, 'Workshop must expose worknerve_workshop_request_probe_credential');
  assert.equal(wsTurn1Call.hasWorkshopContext, true, 'Workshop must inject <worknerve-workshop-context>');

  // Verify right-side `Adapter 初始化引导` panel auto-opened ONCE (mutually exclusive title, NOT `需求简要`) & `业务关联` hidden!
  const briefPanel = page.locator('[data-workshop-workflow-brief]').first();
  await expect(briefPanel).toBeVisible({ timeout: 8_000 });
  await expect(panelToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Adapter 初始化引导').first()).toBeVisible({ timeout: 5_000 });
  assert.equal(await page.locator('[data-business-brief]').count(), 0, 'Workshop right panel must NOT mount [data-business-brief]');
  const bizTitleVisible = await page.evaluate(() =>
    Array.from(document.querySelectorAll('*')).some(n => {
      if (n.children.length > 0 || (n.textContent || '').trim() !== '需求简要') return false;
      const r = n.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    })
  );
  assert.equal(bizTitleVisible, false, 'Workshop right panel must hide mutually exclusive "需求简要" title');
  assert.equal(await page.getByRole('button', { name: '业务关联' }).count(), 0, '业务关联 must be hidden in Workshop Stage A header');
  const autoKeys = await page.evaluate(() => Object.keys(window.sessionStorage).filter(k => k.startsWith('wn.workshopAutoOpened.') && window.sessionStorage.getItem(k) === '1'));
  assert.equal(autoKeys.length, 1, `Expected 1 wn.workshopAutoOpened key, got ${JSON.stringify(autoKeys)}`);

  // Verify `[data-workshop-turn-followups]` under Turn 1 (`/grill-me`-style inline choice + supplement):
  // Single-click selects (`aria-pressed="true"`) without premature send; typing supplement + clicking submit sends combined reply & clears card!
  const turn1Followups = page.locator('[data-workshop-turn-followups][data-workshop-followup-turn="1"]');
  await expect(turn1Followups).toBeVisible({ timeout: 5_000 });
  const turn1Chips = turn1Followups.locator('[data-workshop-followup-chip]');
  const turn1Input = turn1Followups.locator('[data-workshop-followup-input]');
  const turn1Submit = turn1Followups.locator('[data-workshop-followup-submit]');
  assert.equal(await turn1Chips.count(), 3, 'Expected 3 follow-up chips under Turn 1');
  assert.equal(await turn1Chips.nth(0).getAttribute('data-workshop-followup-mode'), 'send');
  assert.equal(await turn1Chips.nth(1).getAttribute('data-workshop-followup-mode'), 'fill');
  await expect(turn1Submit).toBeDisabled();

  await turn1Chips.nth(1).click();
  await expect(turn1Chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(turn1Chips.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(turn1Submit).toBeEnabled();
  await page.waitForTimeout(150);
  assert.equal(await turn1Followups.count(), 1, 'Single-clicking fill option must select without prematurely submitting Turn 2');

  await turn1Chips.nth(0).click();
  await expect(turn1Chips.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(turn1Chips.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(150);
  assert.equal(await turn1Followups.count(), 1, 'Single-clicking send option must select without prematurely submitting Turn 2');

  const turn1Supplement = '先聚焦支付核心仓';
  await turn1Input.fill(turn1Supplement);
  await turn1Submit.click();
  await expect(page.getByText('已完成 3 个企业数据源只读字段探测').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-workshop-turn-followups][data-workshop-followup-turn="2"]')).toBeVisible({ timeout: 5_000 });
  assert.equal(await page.locator('[data-workshop-turn-followups][data-workshop-followup-turn="1"]').count(), 0, 'Turn 1 follow-up card must clear once Turn 2 is sent');
  assert.equal(
    ((await getCtrl()).calls.at(-1)?.lastUserText ?? '').trim(),
    `1. 接入已发现平台\n补充说明：${turn1Supplement}`
  );

  // Close right panel manually -> confirm it stays closed across Turn 3 (once-only auto-open, zero nagging!)
  await panelToggle.click();
  await expect(panelToggle).toHaveAttribute('aria-expanded', 'false');
  console.log(`[Act 2/4 PASS] Workshop chat UX (blank composer, 1-click draft, inline choice + supplement submit, mutually exclusive panel, pay-core isolation) verified (${elapsed()})`);

  // =========================================================================
  // ACT 3 · Stage B Multi-Source No-Rug-Pull & Real Self-Signed TLS CA
  // =========================================================================
  const assembled = await assembleEnterpriseSubstrate({
    packageId: 'enterprise.acme.phase1',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    topology: [
      {
        instanceId: 'inst-portal', sourceInstanceId: 'portal-main', pluginId: 'enterprise.acme.portal', pluginVersion: '1.0.0',
        label: '内网研发需求门户', targetPlatformVersion: 'pms-v2', authMode: 'public',
        allowedHosts: [pcAddr.host], allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {
          baseUrl: portalBaseUrl,
          reqEndpoint: {
            method: 'POST', path: '/portal/api/requirements', itemsPath: 'data.records', hasMorePath: 'data.hasMore',
            fieldMap: { id: 'storyId', displayId: 'storyCode', title: 'storyName', status: 'stateId', plannedDate: 'releaseDay', owner: 'ownerName' },
            statusMap: { IN_DEV: { phase: 'implementation', completion: 'not-complete' } }
          },
          todoEndpoint: {
            method: 'GET', path: '/portal/api/todos', itemsPath: 'data.list',
            fieldMap: { id: 'tid', displayId: 'taskCode', title: 'summary', taskType: 'category', status: 'stateId', plannedDate: 'dueDay', assignee: 'worker', requirementRef: 'storyRef' },
            statusMap: { IN_DEV: { phase: 'implementation', completion: 'not-complete' }, BLOCKED: { phase: 'blocked', completion: 'not-complete' } }
          }
        }
      },
      {
        instanceId: 'inst-confluence', sourceInstanceId: 'confluence-main', pluginId: 'public.confluence', pluginVersion: '1.0.0',
        label: 'Confluence 研发知识库', targetPlatformVersion: '8.5.14', authMode: 'public',
        allowedHosts: [pcAddr.host], allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
        scopeConfig: { baseUrl: portalBaseUrl, spaceKey: 'PAY', limit: 10 }
      },
      {
        instanceId: 'inst-gitlab', sourceInstanceId: 'gitlab-main', pluginId: 'public.gitlab', pluginVersion: '1.0.0',
        label: 'GitLab 支付核心仓', targetPlatformVersion: '17.6.2-ee', authMode: 'token',
        allowedHosts: [glAddr.host], allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { baseUrl: glBaseUrl, project: 'pay-core' }
      },
      {
        instanceId: 'inst-jenkins', sourceInstanceId: 'jenkins-main', pluginId: 'public.jenkins', pluginVersion: '1.0.0',
        label: 'Jenkins 持续集成 (SIT)', environment: 'SIT', targetPlatformVersion: '2.479.2', authMode: 'token',
        allowedHosts: [jkAddr.host], allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { baseUrl: jkBaseUrl, job: 'pay-core-sit', environment: 'SIT' }
      },
      {
        instanceId: 'inst-tls', sourceInstanceId: 'tls-gateway', pluginId: 'public.mattermost', pluginVersion: '1.0.0',
        label: '内网自签证书协同网关', targetPlatformVersion: '9.5.0', authMode: 'token',
        allowedHosts: [tlsAddr.host], allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
        scopeConfig: { baseUrl: tlsBaseUrl, channelId: 'ch-pay' }
      }
    ],
    semantics: [{ formatVersion: '0.1', semanticId: 'sem-pay', version: '1', kind: 'state-term', applicability: {}, definition: 'IN_DEV -> implementation', canonicalTarget: 'work.requirement.state', groupKey: 'sem', evidenceRefs: ['p1'] }],
    identityRules: [], consumptionHints: [], fixtures: [],
    correlationRules: [
      { ruleId: 'corr-code', version: '1', description: '代码关联需求', fromKinds: ['code.branch', 'code.commit', 'code.merge-request'], targetKind: 'work.requirement', relationType: 'implements', matchMode: 'exact-display-id', sourceField: 'title', pattern: '((?:PAY|SETTLE)-\\d{4}-\\d{2})', groupKey: 'corr', evidenceRefs: ['p1'] },
      { ruleId: 'corr-build', version: '1', description: '构建关联需求', fromKinds: ['delivery.build'], targetKind: 'work.requirement', relationType: 'verifies', matchMode: 'exact-display-id', sourceField: 'branch', pattern: '((?:PAY|SETTLE)-\\d{4}-\\d{2})', groupKey: 'corr', evidenceRefs: ['p1'] }
    ],
    standards: [{ standardId: 'std-git', version: '1.0.0', category: 'git-commit', title: '支付核心仓提交规范', summary: '提交标题须携带需求编号', rules: ['提交标题携带 PAY-YYYY-NN'] }],
    authorities: [{ declarationId: 'auth-portal', sourceInstanceId: 'portal-main', entityKind: 'work.requirement', authoritativeFields: ['title', 'plannedDate'], groupKey: 'auth' }],
    layers: [],
    evidenceRefs: ['p1-e2e']
  });
  assert.equal(assembled.ok, true, `assembleEnterpriseSubstrate failed: ${JSON.stringify(assembled)}`);
  const baseManifest = assembled.value.manifest;
  const artifactDir = join(tempHome, 'worknerve', 'workshop-artifacts');
  await mkdir(artifactDir, { recursive: true });
  const manifestPath = join(artifactDir, 'enterprise-acme-phase1-1.0.0.json');
  await writeFile(manifestPath, JSON.stringify(baseManifest, null, 2));

  // Trigger Turn 3 via Turn 2 inline choice selection + submit with queued `worknerve_workshop_build_adapter` -> inline human approval!
  await context.request.post(`${origin}/__phase1_control`, {
    data: { action: 'queue-tools', tools: [{ name: 'worknerve_workshop_build_adapter', args: { manifestPath } }] }
  });
  const turn2Followups = page.locator('[data-workshop-turn-followups][data-workshop-followup-turn="2"]');
  const turn2Chip0 = turn2Followups.locator('[data-workshop-followup-chip]').first();
  await turn2Chip0.click();
  await expect(turn2Chip0).toHaveAttribute('aria-pressed', 'true');
  await turn2Followups.locator('[data-workshop-followup-submit]').click();

  const approvalDialog = page.locator('dialog[data-inline-approval-dialog]');
  await expect(approvalDialog).toBeVisible({ timeout: 15_000 });
  await expect(approvalDialog).toContainText('enterprise.acme.phase1@1.0.0');
  await approvalDialog.locator('[data-inline-approval-approver]').fill('maintainer-phase1');
  await approvalDialog.locator('[data-inline-approval-accept]').click();
  await expect(approvalDialog).toBeHidden({ timeout: 15_000 });
  await expect(panelToggle).toHaveAttribute('aria-expanded', 'false'); // Right panel stayed closed across Turn 3!

  // Navigate to `需求动态` -> Stage B mounts immediately (`< 1s` click latency)!
  await navBtn.click();
  const stageBCard = page.locator('[data-stage-b-onboarding]');
  await expect(stageBCard).toBeVisible({ timeout: 10_000 });
  await expect(stageBCard.locator('[data-stageb-login="gitlab-main"]')).toBeVisible({ timeout: 5_000 });

  // Verify public sources folded into `[data-stageb-ready-summary]` & real self-signed TLS CA warning + `如何信任` `NODE_EXTRA_CA_CERTS`!
  const readySummary = stageBCard.locator('[data-stageb-ready-summary]');
  await expect(readySummary).toBeVisible({ timeout: 5_000 });
  await expect(readySummary).toContainText('2 个免凭据源已就绪');
  const tlsRow = stageBCard.locator('[data-stageb-source="tls-gateway"]');
  await expect(tlsRow.locator('[data-tls-ca-warning="tls-gateway"]')).toContainText('证书未受信任', { timeout: 10_000 });
  const tlsHelpToggle = tlsRow.locator('[data-tls-ca-help-toggle="tls-gateway"]');
  await expect(tlsHelpToggle).toContainText('如何信任');
  await tlsHelpToggle.click();
  await expect(tlsRow.locator('.wn-tls-help-body')).toContainText('NODE_EXTRA_CA_CERTS');

  // Measure immediate click latency (< 1s) & verify false-affordance `[data-stageb-connect-batch]` hides once both token forms expand!
  const tClickStart = Date.now();
  await stageBCard.locator('[data-stageb-login="gitlab-main"]').click();
  await expect(stageBCard.locator('[data-stageb-input="gitlab-main"]')).toBeVisible({ timeout: 1_500 });
  await stageBCard.locator('[data-stageb-login="jenkins-main"]').click();
  await expect(stageBCard.locator('[data-stageb-input="jenkins-main"]')).toBeVisible({ timeout: 1_500 });
  const clickLatencyMs = Date.now() - tClickStart;
  assert.ok(clickLatencyMs < 1_000, `Stage B click latency ${clickLatencyMs}ms exceeded 1000ms threshold`);
  assert.equal(await stageBCard.locator('[data-stageb-connect-batch]').count(), 0, 'False-affordance [data-stageb-connect-batch] must hide when both open token forms are expanded');

  // Fill both rows -> save Row 1 (`gitlab-main`) -> Stage B stays open (NO rug-pull!) with `[data-stageb-enter-map]` so Row 2 saves inline cleanly!
  await stageBCard.locator('[data-stageb-input="gitlab-main"]').fill(SYNTH_GITLAB_PAT);
  await stageBCard.locator('[data-stageb-input="jenkins-main"]').fill(SYNTH_JENKINS_CRED);
  await stageBCard.locator('[data-stageb-save="gitlab-main"]').click();

  await expect(stageBCard.locator('[data-stageb-enter-map]')).toBeVisible({ timeout: 10_000 });
  await expect(stageBCard.locator('[data-stageb-save="jenkins-main"]')).toBeVisible({ timeout: 2_000 });
  await stageBCard.locator('[data-stageb-save="jenkins-main"]').click();

  await expect(stageBCard).toBeHidden({ timeout: 15_000 });
  const mapApp = page.locator('[data-mp-app]');
  await expect(mapApp).toBeVisible({ timeout: 10_000 });
  await expect(mapApp).toContainText('支付渠道自动切流与对账闭环', { timeout: 15_000 });
  console.log(`[Act 3/4 PASS] Stage B (<1s click=${clickLatencyMs}ms, folded public summary, real TLS CA, hidden batch CTA, multi-source no-rug-pull) verified (${elapsed()})`);

  // =========================================================================
  // ACT 4 · Stage C Silent Baseline, Personal Layer, ED-07, Identity,
  //         Pull-Update, Post-Baseline Delta & Two-Step Local Reset
  // =========================================================================
  let initialWs;
  const syncWaitStart = Date.now();
  while (Date.now() - syncWaitStart < 15_000) {
    const ws = await (await context.request.get(`${origin}/__worknerve_next/workspace`)).json();
    const evs = ws?.snapshot?.events ?? [];
    if (evs.some(e => e.source === 'jenkins-main') && evs.some(e => e.source === 'gitlab-main')) {
      initialWs = ws;
      break;
    }
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(initialWs, 'Timed out waiting for initial GitLab + Jenkins sync events');

  // 4.1 First-Sync Silent Baseline (`unreadCount === 0`)
  const initialUnread = Array.isArray(initialWs.snapshot?.unread) ? initialWs.snapshot.unread.length : 0;
  assert.equal(initialUnread, 0, `First-Sync Silent Baseline violated: expected unreadCount === 0, got ${initialUnread}`);
  assert.notEqual(await page.locator('.wn-updated').first().getAttribute('data-pending'), 'true');

  // 4.2 Topbar Personal Layer (`筛选条件：` structured summary, no raw prompt echo, post-save no contradiction)
  const rawLayerPrompt = '建一个只看 Jenkins 失败构建的个人图层';
  const askInput = page.locator('.wn-ask-capsule [data-ask-input]');
  await askInput.click();
  await askInput.fill(rawLayerPrompt);
  await askInput.press('Enter');

  const layerCard = page.locator('[data-omni-layer-card="create"]');
  await expect(layerCard).toBeVisible({ timeout: 10_000 });
  const hitCount = Number((await layerCard.locator('[data-omni-layer-hits]').getAttribute('data-omni-layer-hits')) ?? '0');
  assert.ok(hitCount > 0, `Expected personal layer hitCount > 0, got ${hitCount}`);
  const summaryText = ((await layerCard.locator('[data-omni-layer-summary]').textContent()) ?? '').trim();
  assert.ok(summaryText.startsWith('筛选条件：'), `Expected structured "筛选条件：" summary, got "${summaryText}"`);
  assert.equal(summaryText.includes(rawLayerPrompt), false, `Summary must not echo raw prompt: "${summaryText}"`);

  const saveLayerBtn = layerCard.locator('[data-save-personal-layer]');
  const savedLayerId = await saveLayerBtn.getAttribute('data-save-personal-layer');
  assert.ok(savedLayerId, 'Expected data-save-personal-layer id');
  await saveLayerBtn.click();
  await expect(layerCard.locator('[data-omni-layer-saved]')).toBeVisible({ timeout: 10_000 });
  const postSaveAnswer = ((await page.locator('[data-omni-answer]').textContent()) ?? '').trim();
  assert.match(postSaveAnswer, /已保存并点亮/, `Expected clean post-save text, got "${postSaveAnswer}"`);
  assert.equal(postSaveAnswer.includes('点击下方'), false, `Post-save text must not contradict saved state: "${postSaveAnswer}"`);

  await askInput.click();
  await page.keyboard.press('Escape');
  if (await page.locator('[data-omni-reply]').isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('[data-omni-reply]')).toBeHidden({ timeout: 5_000 });

  // 4.3 Inspector ED-07 Feedback scrubs fake secret
  const reqBtn = mapApp.getByRole('button', { name: /支付渠道自动切流与对账闭环/ }).first();
  await expect(reqBtn).toBeVisible({ timeout: 10_000 });
  await reqBtn.click();
  const anomalyBtn = page.locator('[data-report-data-anomaly="PAY-2026-01"]');
  if (!(await anomalyBtn.isVisible().catch(() => false))) {
    await mapApp.getByRole('button', { name: '支付渠道自动切流与对账闭环', exact: true }).first().click();
  }
  await expect(anomalyBtn).toBeVisible({ timeout: 10_000 });
  await anomalyBtn.click();
  const anomalyForm = page.locator('[data-anomaly-form="PAY-2026-01"]');
  await expect(anomalyForm).toBeVisible({ timeout: 5_000 });
  const fbRespPromise = page.waitForResponse(r => r.url().includes('/__worknerve_enterprise/feedback/report') && r.request().method() === 'POST');
  await anomalyForm.locator('[data-anomaly-summary]').fill(`构建失败状态异常，令牌 ${FAKE_FEEDBACK_SECRET} 勿泄露`);
  await anomalyForm.locator('[data-anomaly-submit]').click();
  const fbBody = await (await fbRespPromise).json();
  assert.equal(fbBody.ok, true);
  assert.equal(String(fbBody.copyableSummary || '').includes(FAKE_SECRET_SUFFIX), false, 'copyableSummary leaked fake secret');
  assert.match(String(fbBody.copyableSummary || ''), /REDACTED|\*\*\*/i);
  const capsFb = await (await context.request.get(`${origin}/__worknerve_enterprise/capabilities`)).json();
  const persistedFb = (capsFb.openFeedback || []).find(f => f.feedbackId === fbBody.feedbackId);
  assert.ok(persistedFb && !JSON.stringify(persistedFb).includes(FAKE_SECRET_SUFFIX), 'Persisted ED-07 feedback leaked fake secret');
  await page.keyboard.press('Escape');

  // 4.4 Layer 2 SpaceGovernanceDrawer: delete personal layer, confirm identity (button disables!), pull-update (^2.0.0 vs v1.1.0)
  await mapApp.locator('button[data-open-workshop]').first().click();
  const studioPop = page.locator('[data-workshop-studio]');
  await expect(studioPop).toBeVisible({ timeout: 10_000 });
  if (await studioPop.locator('[data-open-space-drawer]').isVisible().catch(() => false)) {
    await studioPop.locator('[data-open-space-drawer]').click();
  }
  await expect(spaceDrawer).toBeVisible({ timeout: 10_000 });

  // Confirm viewer identity -> verify confirmed & button becomes disabled!
  const idSection = spaceDrawer.locator('[data-viewer-identity-section]');
  await expect(idSection).toBeVisible({ timeout: 10_000 });
  const idSelect = idSection.locator('[data-viewer-identity-select]');
  const idOpts = await idSelect.locator('option').evaluateAll(o => o.map(x => ({ value: x.getAttribute('value') || '', label: x.textContent || '' })));
  const chosenPerson = idOpts.find(o => o.label.includes('周岚')) ?? idOpts[0];
  await idSelect.selectOption(chosenPerson.value);
  const confirmIdBtn = idSection.locator('[data-confirm-viewer-identity]');
  await confirmIdBtn.click();
  await expect(idSection.locator('[data-viewer-identity-status="confirmed"]')).toBeVisible({ timeout: 10_000 });
  await expect(confirmIdBtn).toBeDisabled({ timeout: 5_000 });
  const viewerRes = await (await context.request.get(`${origin}/__worknerve_next/viewer`)).json();
  assert.equal(viewerRes?.viewer?.personId, chosenPerson.value);

  // Delete personal layer in Layer 2 Drawer
  const savedLayerRow = spaceDrawer.locator(`[data-personal-layer-row="${savedLayerId}"]`);
  await expect(savedLayerRow).toBeVisible({ timeout: 10_000 });
  await savedLayerRow.locator(`[data-delete-personal-layer-row="${savedLayerId}"]`).click();
  await expect(savedLayerRow).toBeHidden({ timeout: 10_000 });

  // Pull-update: incompatible `^2.0.0` blocked fail-closed; compatible `v1.1.0` preserves creds!
  const pullIncompatDir = join(tempHome, 'pull-incompat-v2');
  const pullCompatDir = join(tempHome, 'pull-compat-v110');
  await Promise.all([mkdir(pullIncompatDir, { recursive: true }), mkdir(pullCompatDir, { recursive: true })]);
  await writeFile(join(pullIncompatDir, 'manifest.json'), JSON.stringify({ ...baseManifest, packageVersion: '2.0.0' }, null, 2));
  await writeFile(join(pullIncompatDir, 'package.json'), JSON.stringify({ name: '@worknerve-enterprise/acme-phase1', version: '2.0.0', private: true, type: 'module', worknerveAdapter: true, worknerveSdkRange: '^2.0.0' }, null, 2));
  await writeFile(join(pullCompatDir, 'manifest.json'), JSON.stringify({ ...baseManifest, packageVersion: '1.1.0' }, null, 2));
  await writeFile(join(pullCompatDir, 'package.json'), JSON.stringify({ name: '@worknerve-enterprise/acme-phase1', version: '1.1.0', private: true, type: 'module', worknerveAdapter: true, worknerveSdkRange: '^1.0.0' }, null, 2));

  const installBox = spaceDrawer.locator('[data-install-from-source]');
  await installBox.scrollIntoViewIfNeeded();
  await installBox.locator('[data-pull-source-input]').fill(pullIncompatDir);
  await installBox.locator('[data-pull-stage-btn]').click();
  await expect(installBox.locator('[data-staged-sdk-status="incompatible"]')).toBeVisible({ timeout: 10_000 });
  await expect(installBox.locator('[data-pull-approve-btn]')).toBeDisabled();
  const bypassRes = await context.request.post(`${origin}/__worknerve_enterprise/install-from-source`, {
    headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
    data: { source: pullIncompatDir, approve: true }
  });
  assert.ok(bypassRes.status() >= 400, `Incompatible ^2.0.0 bypass must fail closed, got ${bypassRes.status()}`);
  await installBox.locator('[data-pull-cancel-btn]').click();

  await installBox.locator('[data-pull-source-input]').fill(pullCompatDir);
  const stageV110Promise = page.waitForResponse(r => r.url().includes('/__worknerve_enterprise/install-from-source') && r.request().method() === 'POST');
  await installBox.locator('[data-pull-stage-btn]').click();
  const stageV110 = await (await stageV110Promise).json();
  assert.equal(stageV110.ok, true);
  assert.ok(stageV110.preservedSourceIds?.includes('gitlab-main') && stageV110.preservedSourceIds?.includes('jenkins-main'), `Expected preserved creds, got ${JSON.stringify(stageV110.preservedSourceIds)}`);
  await expect(installBox.locator('[data-staged-sdk-status="compatible"]')).toBeVisible({ timeout: 10_000 });
  await installBox.locator('[data-pull-approve-btn]').click();
  await expect(installBox.locator('[data-staged-pull-card]')).toBeHidden({ timeout: 15_000 });

  const capsV110 = await (await context.request.get(`${origin}/__worknerve_enterprise/capabilities`)).json();
  assert.equal(capsV110.installation?.enterprise?.packageVersion, '1.1.0');
  for (const sid of ['gitlab-main', 'jenkins-main']) {
    const auth = (capsV110.personalAuth || []).find(a => a.sourceInstanceId === sid);
    assert.ok(auth && auth.status !== 'action-required', `Credential lost on v1.1.0 pull for ${sid}`);
  }
  await spaceDrawer.waitFor({ state: 'hidden', timeout: 800 }).catch(() => {});
  if (await spaceDrawer.isVisible().catch(() => false)) {
    await spaceDrawer.locator('[data-space-drawer-close]').click({ timeout: 1_500 }).catch(() => {});
  }
  await expect(spaceDrawer).toBeHidden({ timeout: 10_000 });

  // 4.5 Post-baseline delta raises `unreadCount > 0`
  postBaselineDelta = true;
  const syncRes = await (await context.request.post(`${origin}/__worknerve_enterprise/owner/sync`, {
    headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
    data: { force: true }
  })).json();
  assert.equal(syncRes.ok, true);
  let deltaUnread = 0;
  const deltaStart = Date.now();
  while (Date.now() - deltaStart < 10_000) {
    const ws = await (await context.request.get(`${origin}/__worknerve_next/workspace`)).json();
    deltaUnread = Array.isArray(ws.snapshot?.unread) ? ws.snapshot.unread.length : 0;
    if (deltaUnread > 0) break;
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(deltaUnread > 0, `Expected post-baseline delta unreadCount > 0, got ${deltaUnread}`);
  await expect(page.locator('.wn-updated').first()).toHaveAttribute('data-pending', 'true', { timeout: 10_000 });

  // 4.6 Two-step `[data-confirm-reset-local-data]` revokes fail-closed while preserving installed Adapter!
  const openTrigger46 = mapApp.locator('button[data-open-workshop]').first();
  await expect(openTrigger46).toBeVisible({ timeout: 10_000 });
  await openTrigger46.click();
  if (!(await studioPop.isVisible().catch(() => false)) && !(await spaceDrawer.isVisible().catch(() => false))) {
    await page.waitForTimeout(300);
    if (!(await studioPop.isVisible().catch(() => false)) && !(await spaceDrawer.isVisible().catch(() => false))) {
      await openTrigger46.click();
    }
  }
  if (await studioPop.isVisible().catch(() => false) && await studioPop.locator('[data-open-space-drawer]').isVisible().catch(() => false)) {
    await studioPop.locator('[data-open-space-drawer]').click();
  }
  await expect(spaceDrawer).toBeVisible({ timeout: 10_000 });
  const resetTrigger = spaceDrawer.locator('[data-reset-local-data-trigger]');
  await resetTrigger.scrollIntoViewIfNeeded();
  await resetTrigger.click();
  const confirmReset = spaceDrawer.locator('[data-confirm-reset-local-data]');
  await expect(confirmReset).toBeVisible({ timeout: 5_000 });
  await confirmReset.click();

  await expect(page.locator('[data-mp-state="revoked"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-mp-state="revoked"]')).not.toContainText('支付渠道自动切流与对账闭环');
  assert.equal((await context.request.get(`${origin}/__worknerve_next/workspace`)).status(), 403, 'Workspace endpoint must fail closed (403) after reset');
  const capsReset = await (await context.request.get(`${origin}/__worknerve_enterprise/capabilities`)).json();
  assert.equal(capsReset.authorized, false);
  assert.equal(capsReset.installation?.installed, true, 'Installed Adapter must be preserved after local reset');
  assert.equal(capsReset.installation?.enterprise?.packageVersion, '1.1.0');

  // Final cleanliness assertions: 0 flashes, 0 pageErrors, 0 consoleErrors, 0 spurious 403s
  const finalFlash = await page.evaluate(() => window.__WN_FLASH_LOG__);
  assert.equal(finalFlash.emptyFilter, false, 'Detected empty-filter flash during run');
  assert.equal(finalFlash.syntheticRevoke, false, 'Detected synthetic-revoke flash during run');
  assert.equal(finalFlash.whiteScreen, false, 'Detected map white-screen flash during run');
  assert.deepEqual(pageErrors, [], `Unexpected pageErrors: ${JSON.stringify(pageErrors)}`);
  assert.deepEqual(consoleErrors, [], `Unexpected consoleErrors: ${JSON.stringify(consoleErrors)}`);
  assert.deepEqual(spurious403s, [], `Unexpected spurious 403s: ${JSON.stringify(spurious403s)}`);

  console.log(`[Act 4/4 PASS] Silent baseline (0), personal layer, ED-07 scrubbing, identity disable, pull v1.1.0, delta unread (${deltaUnread}), & two-step reset verified (${elapsed()})`);
  console.log(`PHASE1_UX_FLOWS_E2E_PASS (${elapsed()})`);
} catch (err) {
  console.error('[DIAG] pageErrors:', pageErrors);
  console.error('[DIAG] consoleErrors:', consoleErrors);
  console.error('[DIAG] spurious403s:', spurious403s);
  if (dshStderr.trim()) console.error('[DIAG] dshStderr tail:', dshStderr.slice(-1000));
  throw err;
} finally {
  if (browser) await browser.close().catch(() => {});
  await killTree(dshProc);
  await Promise.all([closeServer(gitlabServer), closeServer(jenkinsServer), closeServer(portalConfServer), closeServer(tlsServer)]);
  await rm(tempHome, { recursive: true, force: true }).catch(() => {});
}
