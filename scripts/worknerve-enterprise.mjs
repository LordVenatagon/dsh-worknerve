#!/usr/bin/env node
// WorkNerve Enterprise Adapter & Installed DSH Workshop CLI (ADR-0005).
// Subcommands:
//   probe-browser   — Authorized L0/L1/L2 browser exploration (headless by default; --headed opt-in for manual SSO)
//   pack-substrate  — Zero-secret validation + canonical SHA-256 offline substrate packaging
//   rebind-intranet — Dual-network external->intranet topology/host rebinding + fresh SHA-256 digest
//   start-dsh       — Launches real installed DSH Desktop in an isolated DSH_HOME/profile with SQLite/WAL persistence

import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { access, cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  findForbiddenSecretPath,
  isValidSha256Digest,
  validateAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import { computeManifestDigest } from '../packages/worknerve/src/domains/integration/asset-registry.ts';
import { rebindSubstrateForIntranet } from '../packages/worknerve/src/domains/integration/workshop-lifecycle.ts';
import {
  classifyEndpoint,
  createBrowserExplorationEngine,
  importSanitizedBundle
} from '../packages/worknerve/src/domains/adapter/browser-exploration.ts';
import {
  captureAuthBCookiesLocally,
  extractDomSnapshotFromPage,
  runBrowserExplorationSession
} from './workshop-browser-probe.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STATE_MARKER = '.worknerve-enterprise-dsh.json';
const PROFILE_NAME = 'worknerve-enterprise-workshop';
const PACKAGE_NAME = '@worknerve/dsh-plugin';

const DISABLED_TELEMETRY_PLUGINS = [
  'session-log-deepseek', 'session-telemetry-otel', 'otel',
  'web-search-deepseek', 'desktop-product-telemetry', 'product-analytics',
  'deepseek-chat-import'
];

const OFFLINE_TAPE_DISABLED_PLUGINS = [
  'llm-deepseek', 'llm-deepseek-account', 'llm-pi-ai',
  'session-title-llm', 'upstream-skills', 'tool-bash', 'tool-pwsh',
  'tool-web', 'tool-workflow', 'tool-subagent', 'tool-subagent-control',
  'tool-agent-team', 'tool-skill', 'agent-instructions'
];

const LIVE_WORKSHOP_DISABLED_PLUGINS = [
  'session-title-llm', 'upstream-skills', 'tool-bash', 'tool-pwsh',
  'tool-web', 'tool-workflow', 'tool-subagent', 'tool-subagent-control',
  'tool-agent-team', 'agent-instructions'
];

const LIVE_WORKSHOP_ALLOWED_TOOLS = [
  'worknerve_workshop_discover',
  'worknerve_workshop_probe_portal',
  'worknerve_workshop_assemble_adapter',
  'worknerve_workshop_preview_candidate',
  'worknerve_workshop_define_layer',
  'worknerve_enterprise_workshop',
  'skill'
];

const SELF_APPROVAL_KEYS = ['approval', 'approvedDigest', 'approvedBy', 'selfApproved'];
const STATIC_ASSET_EXT_RE = /\.(?:css|js|mjs|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot)(?:\?|$)/i;
const DEFAULT_ALLOWED_LOGIN_PATHS = ['/login', '/api/login', '/sso/login', '/auth/login'];

function usage() {
  return [
    'WorkNerve 企业级 Adapter 维护者与成员命令行工具（ADR-0005）',
    '',
    '用法:',
    '  node scripts/worknerve-enterprise.mjs <subcommand> [options]',
    '',
    '子命令:',
    '  probe-browser    授权浏览器 L0/L1/L2 探索（默认无头 headless: true）',
    '    --url <url>                 目标平台页面地址（必填）',
    '    --out <bundle.json>         导出经验证的零秘密 SanitizedObservationBundle 路径（必填）',
    '    --cookie-out <file.json>    仅在本地保存 Auth-B 会话 Cookie（不打印到终端、不写入 --out）',
    '    --headed                    仅人工交互登录企业 SSO/MFA 时显式启用可视化浏览器',
    '    --login-url <url>           可选独立 SSO 登录地址',
    '    --read-probe <spec>         可选 L1 只读探测（可重复，支持 POST:/api/req/query、/path、opKey 或 JSON）',
    '    --label <name>              可选平台标识名',
    '    --version <ver>             可选声明目标平台版本',
    '    --bundle-id <id>            可选观察包 ID',
    '    --channel <chrome|msedge>   可选浏览器渠道',
    '',
    '  pack-substrate   校验零秘密、计算 SHA-256 摘要并生成自包含离线基板目录',
    '    --manifest <manifest.json>  候选企业/系统资产清单路径（必填）',
    '    --out <dir>                 离线基板输出目录（写入 manifest.json / digest.sha256 / README.txt）',
    '',
    '  rebind-intranet  外网草案带入内网重绑定主机/范围/版本，生成新摘要（需内网重新验证与批准）',
    '    --draft <manifest.json>     外网候选 manifest.json（或含 manifest.json 的目录，必填）',
    '    --overrides <overrides.json> 内网实例覆盖配置（仅非秘密 host/scope/version，必填）',
    '    --out <dir>                 内网重绑定输出目录（写入新 manifest.json / digest.sha256 / README.txt）',
    '',
    '  start-dsh        在完全隔离的 DSH_HOME/profile 中启动真实安装版 DSH 企业工作坊',
    '    --state <dir>               隔离状态目录（保存 enterprise-adapter.sqlite 与 personal-credentials.sqlite）',
    '    --endpoints <endpoints.json> 受信任实例路由配置（不含任何凭据）',
    '    --subject <id>              可选默认本机主体标识（如 zhou）',
    '    --machine-json              终端运维命令按单行 Enterprise {...} JSON 输出（供自动化复跑）',
    '    --keep-state                未指定 --state 时退出后保留自动创建的临时目录',
    '    --live-llm                  使用标准 DSH 会话 LLM（默认使用离线确定性通道 worknerve-enterprise-tape）',
    '    --with-workbench            加载统一 DSH 插件（NextGen 业务地图前端 + 企业工作坊 + 动态图层 + 控制台）',
    '',
    '环境要求（start-dsh）:',
    '  WORKNERVE_DSH_DESKTOP_ROOT    已授权安装的 DSH Desktop 目录（如 D:\\tools\\dsh）',
    '  前置构建: pnpm.cmd install --frozen-lockfile; pnpm.cmd build',
    '',
    'start-dsh 终端交互命令:',
    '  status | onboarding | install <manifestPath> <approvedDigest> <approver>',
    '  grant <subject> | revoke <subject>',
    '  set-token <subject> <sourceId> <secret>',
    '  set-cookie <subject> <sourceId> <cookie> <expiresAt>',
    '  check <subject> | sync <subject> | graph <subject> | standards <subject>',
    '  plan-update <nextManifestPath> | mark-known-bad <digest> | validate-rollback <targetDigest>',
    '  q'
  ].join('\n');
}

function takeValue(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${flag} 需要一个参数值`);
  }
  return value;
}

function hasSelfApprovalField(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return SELF_APPROVAL_KEYS.some(key => key in value);
}

async function readJsonFile(filePath, label) {
  const abs = resolve(filePath);
  let raw;
  try {
    raw = await readFile(abs, 'utf8');
  } catch (error) {
    throw new Error(`无法读取 ${label}: ${abs} (${error?.code ?? error?.message ?? 'read-error'})`);
  }
  try {
    return { abs, data: JSON.parse(raw) };
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON: ${abs} (${error?.message ?? 'parse-error'})`);
  }
}

async function resolveManifestFile(inputPath) {
  const abs = resolve(inputPath);
  const info = await stat(abs).catch(() => undefined);
  if (info?.isDirectory()) {
    return join(abs, 'manifest.json');
  }
  return abs;
}

function parseReadProbeSpec(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) throw new Error('--read-probe 不能为空');
  if (trimmed.startsWith('{')) {
    const obj = JSON.parse(trimmed);
    if (!obj || typeof obj !== 'object' || typeof obj.path !== 'string' || !obj.path.startsWith('/')) {
      throw new Error('--read-probe JSON 必须包含以 / 开头的 path 字段');
    }
    return {
      method: String(obj.method ?? 'GET').toUpperCase(),
      path: obj.path,
      ...(obj.body !== undefined ? { body: obj.body } : {}),
      ...(obj.headers !== undefined ? { headers: obj.headers } : {})
    };
  }
  const methodMatch = /^(GET|POST|HEAD):(.+)$/i.exec(trimmed);
  if (methodMatch) {
    const method = methodMatch[1].toUpperCase();
    const path = methodMatch[2].trim();
    if (!path.startsWith('/')) throw new Error(`--read-probe 路径必须以 / 开头: ${trimmed}`);
    return {
      method,
      path,
      ...(method === 'POST' ? { body: { page: 2, pageSize: 2 } } : {})
    };
  }
  if (trimmed.startsWith('/')) {
    const method = /query|list|search|filter|page/i.test(trimmed) ? 'POST' : 'GET';
    return {
      method,
      path: trimmed,
      ...(method === 'POST' ? { body: { page: 2, pageSize: 2 } } : {})
    };
  }
  // Support dotted opKey like "portal.req.query" -> POST /api/req/query
  const parts = trimmed.split('.').filter(Boolean);
  if (parts.length >= 2) {
    const path = parts[0].toLowerCase() === 'api'
      ? '/' + parts.join('/')
      : '/api/' + parts.slice(1).join('/');
    const method = /query|list|search|filter|page/i.test(trimmed) ? 'POST' : 'GET';
    return {
      method,
      path,
      ...(method === 'POST' ? { body: { page: 2, pageSize: 2 } } : {})
    };
  }
  throw new Error(`无法解析 --read-probe 参数: ${trimmed}`);
}

function buildSubstrateReadme({ title, manifest, digest, previousDraftDigest, reboundInstances }) {
  const lines = [
    `# ${title}`,
    '',
    `Package ID:       ${manifest.packageId}`,
    `Package Version:  ${manifest.packageVersion}`,
    `Scope:            ${manifest.scope}`,
    `Protocol Version: ${manifest.protocolVersion}`,
    `SDK Version:      ${manifest.sdkVersion}`,
    `SHA-256 Digest:   ${digest}`
  ];
  if (previousDraftDigest) {
    lines.push(`Previous Draft:   ${previousDraftDigest}`);
    lines.push(`Digest Changed:   ${digest !== previousDraftDigest ? 'yes' : 'no'}`);
  }
  lines.push('', 'Topology Instances (zero-secret summary):');
  for (const inst of manifest.topology ?? []) {
    const versionPart = inst.targetPlatformVersion ? ` targetVersion=${inst.targetPlatformVersion}` : '';
    const hostsPart = Array.isArray(inst.allowedHosts) ? inst.allowedHosts.join(', ') : '';
    lines.push(`  - ${inst.instanceId} (${inst.sourceInstanceId}) plugin=${inst.pluginId}@${inst.pluginVersion} auth=${inst.authMode}${versionPart} hosts=[${hostsPart}]`);
  }
  if (Array.isArray(reboundInstances) && reboundInstances.length > 0) {
    lines.push('', 'Rebound Intranet Instances:');
    for (const item of reboundInstances) {
      lines.push(`  - ${item.instanceId}: [${item.previousHosts.join(', ')}] -> [${item.allowedHosts.join(', ')}]`);
    }
  }
  lines.push(
    '',
    'Security & Approval Boundary:',
    '  - Verified zero inline secrets (no tokens, passwords, cookies, or private keys).',
    '  - This package is UNAPPROVED until externally reviewed and installed with the exact SHA-256 digest above.',
    previousDraftDigest
      ? '  - Intranet rebinding requires fresh intranet check() / holdout verification and fresh external approval.'
      : '  - Before installing in an air-gapped intranet, run `rebind-intranet` to bind real intranet hosts and re-approve the new digest.',
    ''
  );
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Subcommand 1: probe-browser
// ---------------------------------------------------------------------------
async function launchHeadedChromium(channel) {
  const { chromium } = await import('@playwright/test');
  const preferredChannel = channel ?? process.env.WORKNERVE_BROWSER_CHANNEL;
  const attempts = preferredChannel
    ? [{ channel: preferredChannel, headless: false }, { headless: false }]
    : [{ headless: false }, { channel: 'chrome', headless: false }, { channel: 'msedge', headless: false }];
  let lastError;
  for (const launchOpts of attempts) {
    try {
      return await chromium.launch({
        ...launchOpts,
        args: ['--no-first-run']
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Unable to launch headed Chromium browser');
}

function waitForEnter(promptText) {
  return new Promise(resolvePromise => {
    process.stderr.write(promptText + '\n');
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      rl.close();
      resolvePromise();
    };
    rl.once('line', finish);
    rl.once('close', finish);
  });
}

async function runHeadedManualSsoProbe(opts) {
  const parsedTarget = new URL(opts.url);
  const parsedLogin = opts.loginUrl ? new URL(opts.loginUrl) : parsedTarget;
  const allowedHosts = [...new Set([parsedTarget.host, parsedLogin.host])];
  const allowedHostSet = new Set(allowedHosts.map(h => h.toLowerCase()));
  const allowedLoginPathSet = new Set([
    ...DEFAULT_ALLOWED_LOGIN_PATHS,
    parsedLogin.pathname.toLowerCase()
  ]);

  const engine = createBrowserExplorationEngine({
    bundleId: opts.bundleId,
    targetOriginHost: parsedTarget.host,
    allowedHosts,
    platformLabel: opts.label,
    targetPlatformVersion: opts.version,
    maxL1Probes: 16
  });

  const browser = await launchHeadedChromium(opts.channel);
  const l0Exchanges = [];
  const l1ProbeResults = [];
  const pendingCaptures = new Set();
  let exchangeSeq = 0;
  let domSeq = 0;
  let capturingL0 = true;

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 840 },
      locale: 'zh-CN',
      serviceWorkers: 'block'
    });
    const page = await context.newPage();
    page.setDefaultTimeout(opts.timeoutMs ?? 15_000);

    await page.route('**/*', async route => {
      const request = route.request();
      const reqUrl = request.url();
      let reqHost = '';
      let reqPath = '/';
      try {
        const parsed = new URL(reqUrl);
        reqHost = parsed.host.toLowerCase();
        reqPath = parsed.pathname || '/';
      } catch {
        await route.continue();
        return;
      }
      if (!allowedHostSet.has(reqHost)) {
        await route.abort('blockedbyclient');
        return;
      }
      const method = request.method().toUpperCase();
      if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || allowedLoginPathSet.has(reqPath.toLowerCase())) {
        await route.continue();
        return;
      }
      let parsedBody;
      const postData = request.postData();
      if (postData) {
        try { parsedBody = JSON.parse(postData); } catch { parsedBody = postData; }
      }
      const classification = classifyEndpoint(method, reqPath, parsedBody);
      if (classification.readOnlyAdmissible) {
        await route.continue();
        return;
      }
      engine.guardL2Action({ method, url: reqUrl, body: parsedBody });
      await route.abort('blockedbyclient');
    });

    page.on('response', response => {
      if (!capturingL0) return;
      const req = response.request();
      const url = response.url();
      if (STATIC_ASSET_EXT_RE.test(url)) return;
      let parsedUrl;
      try { parsedUrl = new URL(url); } catch { return; }
      if (!allowedHostSet.has(parsedUrl.host.toLowerCase())) return;

      const resourceType = req.resourceType();
      const task = (async () => {
        const resHeaders = await response.allHeaders().catch(() => ({}));
        const reqHeaders = await req.allHeaders().catch(() => ({}));
        const contentType = (resHeaders['content-type'] || '').toLowerCase();
        const hasSetCookie = Object.keys(resHeaders).some(k => k.toLowerCase() === 'set-cookie');
        const isApiLike = resourceType === 'xhr' || resourceType === 'fetch' ||
          contentType.includes('application/json') || hasSetCookie;
        if (!isApiLike) return;
        let responseBody;
        if (contentType.includes('application/json')) {
          try { responseBody = await response.json(); } catch { responseBody = undefined; }
        }
        let requestBody;
        const rawPost = req.postData();
        if (rawPost) {
          try { requestBody = JSON.parse(rawPost); } catch { requestBody = rawPost; }
        }
        const pageTitle = await page.title().catch(() => undefined);
        const sanitized = engine.recordPassiveExchange({
          exchangeId: `l0-${++exchangeSeq}`,
          observedAt: new Date().toISOString(),
          tier: 'L0-passive',
          url,
          method: req.method(),
          requestHeaders: reqHeaders,
          requestBody,
          status: response.status(),
          responseHeaders: resHeaders,
          responseBody,
          pageUrl: page.url(),
          pageTitle
        });
        l0Exchanges.push(sanitized);
      })();
      pendingCaptures.add(task);
      task.finally(() => pendingCaptures.delete(task));
    });

    await page.goto(parsedLogin.toString(), { waitUntil: 'domcontentloaded' });
    await waitForEnter('已在浏览器中打开目标站点（--headed 人工交互模式）。请完成企业 SSO/MFA 登录并浏览目标页面后，回到终端按回车继续...');

    if (new URL(page.url()).pathname !== parsedTarget.pathname) {
      await page.goto(parsedTarget.toString(), { waitUntil: 'domcontentloaded' });
    }
    await page.waitForLoadState('networkidle').catch(() => {});
    await Promise.allSettled([...pendingCaptures]);
    const rawDom = await extractDomSnapshotFromPage(page, `dom-${++domSeq}`);
    engine.recordDomSnapshot(rawDom);
    capturingL0 = false;

    const authBCaptureMeta = await captureAuthBCookiesLocally(
      context,
      allowedHosts,
      opts.onAuthBSessionCookie
    );

    for (const probe of opts.l1Probes) {
      const probeMethod = (probe.method || 'GET').toUpperCase();
      const probeUrl = new URL(probe.path, parsedTarget.origin).toString();
      const decision = engine.evaluateL1Probe({ method: probeMethod, url: probeUrl, body: probe.body });
      if (!decision.allowed) {
        l1ProbeResults.push({ method: probeMethod, path: probe.path, allowed: false, reason: decision.reason });
        continue;
      }
      const fetchOutcome = await page.evaluate(async ({ url, method, body, headers }) => {
        const init = {
          method,
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(headers || {})
          }
        };
        if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
          init.body = typeof body === 'string' ? body : JSON.stringify(body);
        }
        const res = await fetch(url, init);
        const resHeaders = {};
        res.headers.forEach((v, k) => { resHeaders[k] = v; });
        const text = await res.text();
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        return { status: res.status, headers: resHeaders, body: json ?? text };
      }, { url: probeUrl, method: probeMethod, body: probe.body, headers: probe.headers });
      const recorded = engine.recordL1ProbeExchange({
        exchangeId: `l1-${++exchangeSeq}`,
        observedAt: new Date().toISOString(),
        tier: 'L1-read-probe',
        url: probeUrl,
        method: probeMethod,
        requestHeaders: {
          ...(probe.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(authBCaptureMeta.captured ? { cookie: '[redacted-browser-managed]' } : {})
        },
        requestBody: probe.body,
        status: fetchOutcome.status,
        responseHeaders: fetchOutcome.headers,
        responseBody: fetchOutcome.body,
        pageUrl: page.url(),
        pageTitle: await page.title().catch(() => undefined)
      });
      l1ProbeResults.push({
        method: probeMethod,
        path: probe.path,
        allowed: recorded.ok,
        status: fetchOutcome.status,
        reason: recorded.ok ? decision.reason : (recorded.error.message ?? recorded.error.code)
      });
    }

    const bundle = await engine.exportBundle();
    const bundleJson = JSON.stringify(bundle, null, 2);
    const verified = await importSanitizedBundle(bundleJson);
    if (!verified.ok) {
      throw new Error(`导出的观察包未通过零秘密核验: ${verified.error.message}`);
    }
    const outPath = resolve(opts.out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, bundleJson + '\n', 'utf8');
    await context.close();

    return {
      bundle: verified.value,
      bundleJson,
      l0Exchanges,
      l1ProbeResults,
      authBCaptureMeta
    };
  } finally {
    await browser.close();
  }
}

async function cmdProbeBrowser(argv) {
  let url;
  let out;
  let cookieOut;
  let headed = false;
  let loginUrl;
  let label;
  let version;
  let bundleId;
  let channel;
  let timeoutMs;
  const readProbes = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      return;
    } else if (arg === '--url') { url = takeValue(argv, i++, arg); }
    else if (arg === '--out') { out = takeValue(argv, i++, arg); }
    else if (arg === '--cookie-out') { cookieOut = takeValue(argv, i++, arg); }
    else if (arg === '--headed') { headed = true; }
    else if (arg === '--login-url') { loginUrl = takeValue(argv, i++, arg); }
    else if (arg === '--read-probe') { readProbes.push(parseReadProbeSpec(takeValue(argv, i++, arg))); }
    else if (arg === '--label') { label = takeValue(argv, i++, arg); }
    else if (arg === '--version') { version = takeValue(argv, i++, arg); }
    else if (arg === '--bundle-id') { bundleId = takeValue(argv, i++, arg); }
    else if (arg === '--channel') { channel = takeValue(argv, i++, arg); }
    else if (arg === '--timeout-ms') {
      timeoutMs = Number(takeValue(argv, i++, arg));
      if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('--timeout-ms 必须为正数');
    } else {
      throw new Error(`probe-browser 未知参数: ${arg}`);
    }
  }

  if (!url) throw new Error('probe-browser 必须提供 --url <url>');
  if (!out) throw new Error('probe-browser 必须提供 --out <bundle.json>');
  const parsedTarget = new URL(url);
  const parsedLogin = loginUrl ? new URL(loginUrl) : undefined;
  const allowedHosts = [...new Set([parsedTarget.host, ...(parsedLogin ? [parsedLogin.host] : [])])];

  let capturedCookieSecret;
  let cookieSavedPath;
  const onAuthBSessionCookie = async cookiePayload => {
    capturedCookieSecret = cookiePayload.cookieHeader;
    if (!cookieOut) return;
    const absCookiePath = resolve(cookieOut);
    await mkdir(dirname(absCookiePath), { recursive: true });
    await writeFile(absCookiePath, JSON.stringify({
      kind: 'worknerve-local-auth-b-cookie',
      host: cookiePayload.host,
      cookieHeader: cookiePayload.cookieHeader,
      cookieNames: cookiePayload.cookieNames,
      expiresAt: cookiePayload.expiresAt,
      capturedAt: cookiePayload.capturedAt
    }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    cookieSavedPath = absCookiePath;
  };

  let result;
  if (headed) {
    result = await runHeadedManualSsoProbe({
      url,
      out,
      loginUrl,
      label,
      version,
      bundleId,
      channel,
      timeoutMs,
      l1Probes: readProbes,
      onAuthBSessionCookie
    });
  } else {
    const allowedLoginPaths = [
      ...DEFAULT_ALLOWED_LOGIN_PATHS,
      ...(parsedLogin ? [parsedLogin.pathname] : [])
    ];
    result = await runBrowserExplorationSession({
      entryUrl: loginUrl ?? url,
      allowedHosts,
      allowedLoginPaths,
      platformLabel: label,
      targetPlatformVersion: version,
      bundleId,
      channel,
      timeoutMs,
      outputBundlePath: resolve(out),
      l1Probes: readProbes,
      onAuthBSessionCookie,
      browseScenario: async ({ page, captureDom, waitForNetworkIdle }) => {
        const loginButton = page.locator('#btn-login, form[action*="login"] button[type="submit"]').first();
        if (await loginButton.isVisible().catch(() => false)) {
          const beforeLoginPath = (() => {
            try { return new URL(page.url()).pathname; } catch { return ''; }
          })();
          await Promise.all([
            page.waitForURL(
              nextUrl => nextUrl.pathname === parsedTarget.pathname || nextUrl.pathname !== beforeLoginPath,
              { timeout: 5000 }
            ).catch(() => {}),
            loginButton.click()
          ]);
          await page.waitForLoadState('domcontentloaded').catch(() => {});
          await waitForNetworkIdle();
        }
        if (loginUrl) {
          const currentPath = (() => {
            try { return new URL(page.url()).pathname; } catch { return ''; }
          })();
          if (currentPath !== parsedTarget.pathname) {
            await page.goto(url, { waitUntil: 'domcontentloaded' });
            await waitForNetworkIdle();
          }
        }
        const loadedMarker = page.locator('[data-loaded]');
        if (await loadedMarker.count().catch(() => 0) > 0) {
          await page.locator('[data-loaded="true"]').waitFor({ timeout: 5000 }).catch(() => {});
          await waitForNetworkIdle();
        }
        await captureDom();
      }
    });
  }

  // Defense-in-depth: confirm zero secrets and zero Auth-B cookie leakage in exported bundle
  const secretHit = findForbiddenSecretPath(result.bundle);
  if (secretHit) {
    throw new Error(`导出的观察包检测到禁止字段: ${secretHit}`);
  }
  if (capturedCookieSecret && result.bundleJson.includes(capturedCookieSecret)) {
    throw new Error('导出的观察包意外包含 Auth-B 会话凭据，已中止');
  }

  // Emit strictly non-secret summary to stdout
  console.log(JSON.stringify({
    ok: true,
    command: 'probe-browser',
    mode: headed ? 'headed-manual-sso' : 'headless',
    bundleId: result.bundle.bundleId,
    digest: result.bundle.digest,
    outPath: resolve(out),
    targetOriginHost: result.bundle.targetOriginHost,
    authMode: result.bundle.authHint.detectedMode,
    cookieCaptured: Boolean(result.authBCaptureMeta?.captured),
    cookieCount: result.authBCaptureMeta?.cookieCount ?? 0,
    cookieNames: result.authBCaptureMeta?.cookieNames ?? [],
    cookieOutPath: cookieSavedPath ?? null,
    l0Exchanges: result.l0Exchanges.length,
    l1Probes: result.l1ProbeResults.length,
    l2Blocked: result.bundle.blockedEndpoints.length,
    candidateOperations: result.bundle.candidateOperations.map(op => op.key),
    verifiedZeroSecrets: result.bundle.sanitizationSummary.verifiedZeroSecrets
  }, null, 2));
}

// ---------------------------------------------------------------------------
// Subcommand 2: pack-substrate
// ---------------------------------------------------------------------------
async function cmdPackSubstrate(argv) {
  let manifestPath;
  let outDir;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      return;
    } else if (arg === '--manifest') { manifestPath = takeValue(argv, i++, arg); }
    else if (arg === '--out') { outDir = takeValue(argv, i++, arg); }
    else { throw new Error(`pack-substrate 未知参数: ${arg}`); }
  }
  if (!manifestPath) throw new Error('pack-substrate 必须提供 --manifest <manifest.json>');
  if (!outDir) throw new Error('pack-substrate 必须提供 --out <dir>');

  const resolvedManifest = await resolveManifestFile(manifestPath);
  const { data: manifest } = await readJsonFile(resolvedManifest, 'manifest');

  if (hasSelfApprovalField(manifest)) {
    throw new Error('拒绝打包：manifest 不得内嵌自批准字段（approval/approvedDigest/approvedBy/selfApproved）');
  }
  const secretHit = findForbiddenSecretPath(manifest);
  if (secretHit) {
    throw new Error(`拒绝打包：检测到禁止内联秘密字段 forbidden-inline-secret at ${secretHit}`);
  }
  const valid = validateAssetPackageManifest(manifest);
  if (!valid.ok) {
    throw new Error(`manifest 校验失败: ${valid.path ? `${valid.reason} at ${valid.path}` : valid.reason}`);
  }

  const digest = await computeManifestDigest(manifest);
  const absOutDir = resolve(outDir);
  await mkdir(absOutDir, { recursive: true });
  await writeFile(join(absOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  await writeFile(join(absOutDir, 'digest.sha256'), digest + '\n', 'utf8');
  await writeFile(
    join(absOutDir, 'README.txt'),
    buildSubstrateReadme({ title: 'WorkNerve Offline Enterprise Adapter Substrate (Candidate)', manifest, digest }),
    'utf8'
  );

  console.log(JSON.stringify({
    ok: true,
    command: 'pack-substrate',
    packageId: manifest.packageId,
    packageVersion: manifest.packageVersion,
    scope: manifest.scope,
    digest,
    outDir: absOutDir,
    files: ['manifest.json', 'digest.sha256', 'README.txt'],
    requiresExternalApproval: true,
    verifiedZeroSecrets: true
  }, null, 2));
}

// ---------------------------------------------------------------------------
// Subcommand 3: rebind-intranet
// ---------------------------------------------------------------------------
async function cmdRebindIntranet(argv) {
  let draftPath;
  let overridesPath;
  let outDir;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      return;
    } else if (arg === '--draft') { draftPath = takeValue(argv, i++, arg); }
    else if (arg === '--overrides') { overridesPath = takeValue(argv, i++, arg); }
    else if (arg === '--out') { outDir = takeValue(argv, i++, arg); }
    else { throw new Error(`rebind-intranet 未知参数: ${arg}`); }
  }
  if (!draftPath) throw new Error('rebind-intranet 必须提供 --draft <manifest.json>');
  if (!overridesPath) throw new Error('rebind-intranet 必须提供 --overrides <overrides.json>');
  if (!outDir) throw new Error('rebind-intranet 必须提供 --out <dir>');

  const resolvedDraft = await resolveManifestFile(draftPath);
  const { data: draftManifest } = await readJsonFile(resolvedDraft, 'draft manifest');
  const { data: overrides } = await readJsonFile(overridesPath, 'rebind overrides');

  const rebound = await rebindSubstrateForIntranet(draftManifest, overrides);
  if (!rebound.ok) {
    throw new Error(`内网重绑定失败 (${rebound.error.code}): ${rebound.error.message}`);
  }

  const secretHit = findForbiddenSecretPath(rebound.value.manifest);
  if (secretHit) {
    throw new Error(`重绑定后检测到禁止秘密字段: ${secretHit}`);
  }
  const valid = validateAssetPackageManifest(rebound.value.manifest);
  if (!valid.ok) {
    throw new Error(`重绑定后 manifest 校验失败: ${valid.path ? `${valid.reason} at ${valid.path}` : valid.reason}`);
  }

  const absOutDir = resolve(outDir);
  await mkdir(absOutDir, { recursive: true });
  await writeFile(join(absOutDir, 'manifest.json'), JSON.stringify(rebound.value.manifest, null, 2) + '\n', 'utf8');
  await writeFile(join(absOutDir, 'digest.sha256'), rebound.value.digest + '\n', 'utf8');
  await writeFile(
    join(absOutDir, 'README.txt'),
    buildSubstrateReadme({
      title: 'WorkNerve Intranet-Rebound Enterprise Adapter Substrate (Requires Fresh Verification & Approval)',
      manifest: rebound.value.manifest,
      digest: rebound.value.digest,
      previousDraftDigest: rebound.value.previousDraftDigest,
      reboundInstances: rebound.value.reboundInstances
    }),
    'utf8'
  );

  console.log(JSON.stringify({
    ok: true,
    command: 'rebind-intranet',
    packageId: rebound.value.manifest.packageId,
    packageVersion: rebound.value.manifest.packageVersion,
    previousDraftDigest: rebound.value.previousDraftDigest,
    digest: rebound.value.digest,
    digestChanged: rebound.value.digestChanged,
    requiresFreshVerification: true,
    requiresExternalApproval: true,
    reboundInstances: rebound.value.reboundInstances,
    outDir: absOutDir,
    files: ['manifest.json', 'digest.sha256', 'README.txt'],
    verifiedZeroSecrets: true
  }, null, 2));
}

// ---------------------------------------------------------------------------
// Subcommand 4: start-dsh (Real installed DSH Host launcher + operator IPC)
// ---------------------------------------------------------------------------
function tokenizeOperatorLine(line) {
  const tokens = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && i + 1 < line.length && line[i + 1] === quote) {
        current += line[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (quote) throw new Error('命令中存在未闭合引号');
  if (current.length > 0) tokens.push(current);
  return tokens;
}

async function parseOperatorCommand(line, defaultSubject) {
  const tokens = tokenizeOperatorLine(line);
  if (tokens.length === 0) return null;
  const cmd = tokens[0].toLowerCase();

  if (cmd === 'q' || cmd === 'quit' || cmd === 'exit') {
    return { quit: true };
  }
  if (cmd === 'status') {
    const subject = tokens[1] ?? defaultSubject;
    return { cmd: 'status', payload: subject ? { subject } : {} };
  }
  if (cmd === 'metrics') {
    return { cmd: 'metrics', payload: {} };
  }
  if (cmd === 'onboarding') {
    const subject = tokens[1] ?? defaultSubject;
    return { cmd: 'onboarding', payload: subject ? { subject } : {} };
  }
  if (cmd === 'install') {
    if (tokens.length < 4) {
      throw new Error('用法: install <manifestPath> <approvedDigest> <approver>');
    }
    const manifestPath = await resolveManifestFile(tokens[1]);
    const approvedDigest = tokens[2];
    const approver = tokens[3];
    const { data: manifest } = await readJsonFile(manifestPath, 'manifest');
    return {
      cmd: 'install-substrate',
      payload: {
        manifest,
        approvedDigest,
        approvedBy: approver,
        approvedAt: new Date().toISOString()
      }
    };
  }
  if (cmd === 'grant') {
    const subject = tokens[1] ?? defaultSubject;
    if (!subject) throw new Error('用法: grant <subject>');
    return { cmd: 'grant', payload: { subject } };
  }
  if (cmd === 'revoke') {
    const subject = tokens[1] ?? defaultSubject;
    if (!subject) throw new Error('用法: revoke <subject>');
    return { cmd: 'revoke', payload: { subject } };
  }
  if (cmd === 'set-token') {
    if (tokens.length < 4) throw new Error('用法: set-token <subject> <sourceId> <secret>');
    return {
      cmd: 'set-token',
      payload: {
        subject: tokens[1],
        sourceInstanceId: tokens[2],
        secret: tokens.slice(3).join(' ')
      }
    };
  }
  if (cmd === 'set-cookie') {
    if (tokens.length < 5) throw new Error('用法: set-cookie <subject> <sourceId> <cookie> <expiresAt>');
    const subject = tokens[1];
    const sourceInstanceId = tokens[2];
    const expiresAt = tokens[tokens.length - 1];
    const cookieHeader = tokens.slice(3, -1).join(' ');
    return {
      cmd: 'set-cookie',
      payload: {
        subject,
        sourceInstanceId,
        cookieHeader,
        expiresAt
      }
    };
  }
  if (cmd === 'check') {
    const subject = tokens[1] ?? defaultSubject;
    return { cmd: 'check', payload: subject ? { subject } : {} };
  }
  if (cmd === 'sync') {
    const subject = tokens[1] ?? defaultSubject;
    return { cmd: 'sync', payload: subject ? { subject } : {} };
  }
  if (cmd === 'graph') {
    const subject = tokens[1] ?? defaultSubject;
    return { cmd: 'graph', payload: subject ? { subject } : {} };
  }
  if (cmd === 'layers') {
    const subject = tokens[1] ?? defaultSubject;
    return { cmd: 'layers', payload: subject ? { subject } : {} };
  }
  if (cmd === 'set-layer') {
    if (tokens.length < 3) throw new Error('用法: set-layer <subject> <layerJson>');
    const subject = tokens[1];
    const layer = JSON.parse(tokens.slice(2).join(' '));
    return { cmd: 'set-layer', payload: { subject, layer } };
  }
  if (cmd === 'delete-layer') {
    if (tokens.length < 3) throw new Error('用法: delete-layer <subject> <layerId>');
    return { cmd: 'delete-layer', payload: { subject: tokens[1], layerId: tokens[2] } };
  }
  if (cmd === 'preview-candidate') {
    if (tokens.length < 2) throw new Error('用法: preview-candidate <manifestPath>');
    const manifestPath = await resolveManifestFile(tokens[1]);
    return { cmd: 'preview-candidate', payload: { manifestPath, ...(defaultSubject ? { subject: defaultSubject } : {}) } };
  }
  if (cmd === 'renew-cookie') {
    if (tokens.length < 3) throw new Error('用法: renew-cookie <subject> <sourceId> [url] [loginUrl]');
    return {
      cmd: 'renew-cookie',
      payload: {
        subject: tokens[1],
        sourceInstanceId: tokens[2],
        ...(tokens[3] ? { url: tokens[3] } : {}),
        ...(tokens[4] ? { loginUrl: tokens[4] } : {})
      }
    };
  }
  if (cmd === 'set-sync-schedule') {
    if (tokens.length < 2) throw new Error('用法: set-sync-schedule <intervalSec>');
    return { cmd: 'set-sync-schedule', payload: { intervalSec: Number(tokens[1]) || 0 } };
  }
  if (cmd === 'standards') {
    const subject = tokens[1] ?? defaultSubject;
    return { cmd: 'standards', payload: subject ? { subject } : {} };
  }
  if (cmd === 'plan-update') {
    if (tokens.length < 2) throw new Error('用法: plan-update <nextManifestPath>');
    const manifestPath = await resolveManifestFile(tokens[1]);
    const { data: nextManifest } = await readJsonFile(manifestPath, 'next manifest');
    return { cmd: 'plan-update', payload: { nextManifest } };
  }
  if (cmd === 'mark-known-bad') {
    if (tokens.length < 2 || !isValidSha256Digest(tokens[1])) {
      throw new Error('用法: mark-known-bad <sha256Digest> [reason]');
    }
    const reason = tokens.length > 2 ? tokens.slice(2).join(' ') : undefined;
    return {
      cmd: 'mark-known-bad',
      payload: {
        digest: tokens[1],
        ...(reason ? { reason } : {})
      }
    };
  }
  if (cmd === 'validate-rollback') {
    if (tokens.length < 2) {
      throw new Error('用法: validate-rollback <targetDigest>');
    }
    return { cmd: 'validate-rollback', payload: { targetDigest: tokens[1] } };
  }
  throw new Error(`未知命令: ${cmd}`);
}

function formatOperatorOutput(machineJson, payload) {
  if (machineJson) {
    console.log('Enterprise ' + JSON.stringify(payload));
    return;
  }
  console.log(JSON.stringify(payload, null, 2));
}

/**
 * Extracts ONLY `llm-pi-ai`, `llm-deepseek`, `llm-deepseek-api-key`, `llm-deepseek-account`,
 * and `agent-default-model` top-level YAML list entries from the user's host DSH desktop
 * `cordis.patch.yml` so an isolated `--state` DSH Workshop can reuse the user's configured
 * model WITHOUT modifying `%USERPROFILE%\.dsh` or loading unrelated MCPs/plugins.
 * Never prints or logs any line of the extracted YAML.
 */
async function extractHostLlmPatchBlocks(hostDshHome) {
  const patchPath = join(hostDshHome, 'profiles', 'desktop', 'cordis.patch.yml');
  if (!existsSync(patchPath)) return [];
  const raw = await readFile(patchPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const blocks = [];
  let current = [];
  for (const line of lines) {
    if (/^- /.test(line)) {
      if (current.length > 0) blocks.push(current.join('\n'));
      current = [line];
    } else if (current.length > 0) {
      current.push(line);
    }
  }
  if (current.length > 0) blocks.push(current.join('\n'));
  const allowedIds = new Set([
    'llm-pi-ai',
    'llm-deepseek',
    'llm-deepseek-api-key',
    'llm-deepseek-account',
    'agent-default-model'
  ]);
  return blocks.filter(block => {
    const m = /^- id:\s*(\S+)/.exec(block);
    return Boolean(m && allowedIds.has(m[1]));
  });
}

async function cmdStartDsh(argv) {
  let explicitState;
  let endpointsPath;
  let subject;
  let machineJson = false;
  let keepState = false;
  let liveLlm = false;
  let useHostDshLlm = false;
  let modelOverride;
  let providerOverride;
  let reasoningEffortOverride;
  let syncIntervalSec;
  let withWorkbench = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      return;
    } else if (arg === '--state') { explicitState = resolve(takeValue(argv, i++, arg)); }
    else if (arg === '--endpoints') { endpointsPath = resolve(takeValue(argv, i++, arg)); }
    else if (arg === '--subject') { subject = takeValue(argv, i++, arg); }
    else if (arg === '--machine-json') { machineJson = true; }
    else if (arg === '--keep-state') { keepState = true; }
    else if (arg === '--live-llm') { liveLlm = true; }
    else if (arg === '--use-host-dsh-llm') { useHostDshLlm = true; liveLlm = true; }
    else if (arg === '--with-workbench') { withWorkbench = true; }
    else if (arg === '--model') { modelOverride = takeValue(argv, i++, arg); }
    else if (arg === '--provider') { providerOverride = takeValue(argv, i++, arg); }
    else if (arg === '--reasoning-effort') { reasoningEffortOverride = takeValue(argv, i++, arg); }
    else if (arg === '--sync-interval') { syncIntervalSec = Number(takeValue(argv, i++, arg)) || 0; }
    else { throw new Error(`start-dsh 未知参数: ${arg}`); }
  }

  const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
  if (typeof desktopRoot !== 'string' || desktopRoot.trim() === '') {
    throw new Error('缺少环境变量 WORKNERVE_DSH_DESKTOP_ROOT（PowerShell 示例: $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh"）');
  }

  let desktop;
  try {
    desktop = await realpath(desktopRoot);
  } catch {
    throw new Error('无法访问 WORKNERVE_DSH_DESKTOP_ROOT=' + desktopRoot);
  }
  const executable = join(desktop, 'DeepSeek Harness.exe');
  const cli = join(desktop, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');
  try {
    await access(executable);
  } catch {
    throw new Error('WORKNERVE_DSH_DESKTOP_ROOT 下未找到已验证的 DSH Desktop 安装（需要 DeepSeek Harness.exe）');
  }

  const builtPackage = join(root, 'packages', 'dsh-plugin', 'dist', withWorkbench ? 'dsh' : 'enterprise-workshop');
  for (const file of (withWorkbench ? ['host.js', 'client.js', 'package.json'] : ['host.js', 'package.json'])) {
    if (!existsSync(join(builtPackage, file))) {
      throw new Error(`未找到企业工作坊构建产物: ${join(builtPackage, file)}；请先执行 pnpm.cmd install --frozen-lockfile; pnpm.cmd build`);
    }
  }

  if (endpointsPath) {
    const { data: epData } = await readJsonFile(endpointsPath, 'endpoints');
    const secretHit = findForbiddenSecretPath(epData);
    if (secretHit) {
      throw new Error(`endpoints 配置不得包含秘密字段: ${secretHit}`);
    }
  }

  let stateDir;
  let ephemeral = false;
  if (explicitState) {
    stateDir = explicitState;
    if (existsSync(stateDir)) {
      const entries = await readdir(stateDir);
      if (entries.length > 0 && !existsSync(join(stateDir, STATE_MARKER))) {
        throw new Error('拒绝使用非空且不是 WorkNerve 企业工作坊状态的 --state 目录: ' + stateDir);
      }
    } else {
      await mkdir(stateDir, { recursive: true });
    }
  } else {
    stateDir = await mkdtemp(join(tmpdir(), 'worknerve-enterprise-dsh-'));
    ephemeral = true;
  }
  stateDir = await realpath(stateDir);
  const removeStateOnExit = ephemeral && !keepState;

  const markerPath = join(stateDir, STATE_MARKER);
  if (existsSync(markerPath)) {
    const prior = JSON.parse(await readFile(markerPath, 'utf8'));
    if (prior.kind !== 'worknerve-enterprise-dsh-state') {
      throw new Error('状态目录标记不匹配，请使用独立的 --state 目录');
    }
  } else {
    await writeFile(markerPath, JSON.stringify({
      kind: 'worknerve-enterprise-dsh-state',
      version: 1,
      createdAt: new Date().toISOString()
    }, null, 2) + '\n', { flag: 'wx' });
  }

  const profileDir = join(stateDir, 'profiles', PROFILE_NAME);
  const pluginDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-plugin');
  const tempDir = join(stateDir, 'temp');
  const businessDbPath = join(stateDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(stateDir, 'personal-credentials.sqlite');

  await mkdir(tempDir, { recursive: true });
  await mkdir(join(stateDir, 'sessions'), { recursive: true });
  await mkdir(join(stateDir, 'documents'), { recursive: true });
  await rm(pluginDir, { recursive: true, force: true });
  await mkdir(pluginDir, { recursive: true });
  await cp(builtPackage, pluginDir, { recursive: true });

  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'worknerve-enterprise-workshop-profile',
    private: true,
    dependencies: { [PACKAGE_NAME]: '0.0.0' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } }
  }, null, 2) + '\n');

  const disabledIds = [
    ...DISABLED_TELEMETRY_PLUGINS,
    ...(!liveLlm ? OFFLINE_TAPE_DISABLED_PLUGINS : LIVE_WORKSHOP_DISABLED_PLUGINS)
  ];
  const hostLlmBlocks = [];
  let copiedHostCredPath;
  if (useHostDshLlm) {
    const userProfile = process.env.USERPROFILE || process.env.HOME;
    if (userProfile) {
      const hostDshHome = join(userProfile, '.dsh');
      const extracted = await extractHostLlmPatchBlocks(hostDshHome);
      for (const block of extracted) {
        if (/^- id:\s*agent-default-model\b/.test(block)) {
          if (modelOverride || providerOverride) continue;
          if (reasoningEffortOverride) {
            const cleaned = block
              .split(/\r?\n/)
              .filter(l => !/^\s*reasoningEffort:/.test(l));
            cleaned.push(`    reasoningEffort: ${reasoningEffortOverride}`);
            hostLlmBlocks.push(cleaned.join('\n'));
            continue;
          }
        }
        hostLlmBlocks.push(block);
      }
      if (modelOverride || providerOverride) {
        hostLlmBlocks.push([
          '- id: agent-default-model',
          '  config:',
          ...(providerOverride ? [`    provider: ${providerOverride}`] : []),
          ...(modelOverride ? [`    model: ${modelOverride}`] : []),
          ...(reasoningEffortOverride ? [`    reasoningEffort: ${reasoningEffortOverride}`] : [])
        ].join('\n'));
      }
      const hostCred = join(hostDshHome, '.credentials.yaml');
      if (existsSync(hostCred)) {
        copiedHostCredPath = join(stateDir, '.credentials.yaml');
        await cp(hostCred, copiedHostCredPath, { force: true });
      }
    }
  }
  await writeFile(join(profileDir, 'cordis.patch.yml'), [
    ...disabledIds.map(id => `- id: ${id}\n  disabled: true`),
    `- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(join(stateDir, 'documents'))}`,
    ...(!liveLlm ? [
      ...Object.entries({ standard: 1, ptc: 3, cordis: 5 }).map(([id, order]) =>
        `- id: preset-${id}\n  config:\n    id: ${id}\n    order: ${order}\n    plugins: []`),
      '- id: agent-default-model\n  config:\n    provider: worknerve-enterprise-tape\n    model: fixed-responses',
      '- id: tool-registry-native\n  config:\n    allow: ["worknerve_enterprise_workshop"]'
    ] : [
      ...hostLlmBlocks,
      `- id: tool-registry-native\n  config:\n    allow: ${JSON.stringify(LIVE_WORKSHOP_ALLOWED_TOOLS)}`
    ]),
    `- insert:\n    - id: ${withWorkbench ? 'worknerve-workbench' : 'worknerve-enterprise-workshop'}\n      name: ${JSON.stringify(PACKAGE_NAME)}`
  ].join('\n') + '\n');

    const childEnv = {
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.SystemRoot,
    SystemDrive: process.env.SystemDrive,
    ProgramFiles: process.env.ProgramFiles,
    'ProgramFiles(x86)': process.env['ProgramFiles(x86)'],
    ALLUSERSPROFILE: process.env.ALLUSERSPROFILE,
    PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ms-playwright') : undefined),
    WORKNERVE_PROBE_USERPROFILE: process.env.USERPROFILE,
    WORKNERVE_PROBE_LOCALAPPDATA: process.env.LOCALAPPDATA,
    WORKNERVE_PROBE_APPDATA: process.env.APPDATA,
    PATH: process.env.PATH,
    TEMP: tempDir,
    TMP: tempDir,
    USERPROFILE: stateDir,
    HOME: stateDir,
    APPDATA: stateDir,
    LOCALAPPDATA: stateDir,
    DSH_HOME: stateDir,
    ELECTRON_RUN_AS_NODE: '1',
    WORKNERVE_ENTERPRISE_DB: businessDbPath,
    WORKNERVE_ENTERPRISE_CRED_DB: credentialDbPath,
    WORKNERVE_ENTERPRISE_LLM_MODE: liveLlm ? 'live' : 'offline',
    WORKNERVE_ENTERPRISE_CLI_SCRIPT: fileURLToPath(import.meta.url),
    WORKNERVE_ENTERPRISE_NODE_BIN: process.execPath,
    ...(withWorkbench ? { WORKNERVE_ENTERPRISE_ENABLED: '1', WORKNERVE_DSH_WORKBENCH_MODE: 'nextgen' } : {}),
    ...(syncIntervalSec && syncIntervalSec > 0 ? { WORKNERVE_ENTERPRISE_SYNC_INTERVAL_SEC: String(syncIntervalSec) } : {}),
    ...(endpointsPath ? { WORKNERVE_ENTERPRISE_ENDPOINTS_FILE: endpointsPath } : {}),
    ...(subject ? { WORKNERVE_ENTERPRISE_SUBJECT: subject } : {}),
    ...(process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1' ? { WORKNERVE_DSH_WORKBENCH_TRACE: '1' } : {})
  };
  for (const key of Object.keys(childEnv)) {
    if (childEnv[key] === undefined) delete childEnv[key];
  }

  let child;
  let childExit = Promise.resolve({ code: 0, signal: null });
  let stopping = false;
  let shuttingDown;
  let rl;
  let url;
  let hostReady = false;
  let launchUrl;
  let outputBuffer = '';
  let stderrTail = '';
  let reqSeq = 0;
  const pendingIpc = new Map();

  let resolveReady;
  let rejectReady;
  const ready = new Promise((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });

  function sendIpcRequest(cmd, payload, timeoutMs = 30_000) {
    if (!child || !child.connected) {
      return Promise.reject(new Error('DSH Host IPC 未连接'));
    }
    const id = `op-${++reqSeq}`;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        pendingIpc.delete(id);
        rejectPromise(new Error(`命令超时: ${cmd}`));
      }, timeoutMs);
      pendingIpc.set(id, {
        resolve: value => { clearTimeout(timer); resolvePromise(value); },
        reject: err => { clearTimeout(timer); rejectPromise(err); }
      });
      child.send({ type: 'enterprise-op', id, cmd, payload }, error => {
        if (error) {
          clearTimeout(timer);
          pendingIpc.delete(id);
          rejectPromise(error);
        }
      });
    });
  }

  async function shutdown(reason, code = 0) {
    if (shuttingDown) return shuttingDown;
    stopping = true;
    shuttingDown = (async () => {
      try { rl?.close(); } catch { /* ignore */ }
      for (const [id, entry] of pendingIpc.entries()) {
        pendingIpc.delete(id);
        entry.reject(new Error('Host shutting down'));
      }
      if (child && child.exitCode === null && child.signalCode === null) {
        if (child.connected) {
          const closed = new Promise(res => {
            const onMsg = msg => {
              if (msg === 'WORKNERVE_TRIAL_CLOSED' || msg?.type === 'WORKNERVE_TRIAL_CLOSED') {
                child.off('message', onMsg);
                res(true);
              }
            };
            child.on('message', onMsg);
            child.send('WORKNERVE_TRIAL_CLOSE', error => { if (error) res(false); });
          });
          await Promise.race([closed, childExit.then(() => false), delay(3000, false, { ref: false })]);
        }
        try { child.kill(); } catch { /* ignore */ }
        const stopped = await Promise.race([childExit.then(() => true), delay(5000, false, { ref: false })]);
        if (!stopped) {
          try { child.kill('SIGKILL'); } catch { /* ignore */ }
        }
      }
      if (copiedHostCredPath && existsSync(copiedHostCredPath)) {
        try {
          await rm(copiedHostCredPath, { force: true, maxRetries: 5, retryDelay: 100 });
        } catch { /* ignore */ }
      }
      if (removeStateOnExit && stateDir && existsSync(stateDir)) {
        try {
          await rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        } catch (error) {
          console.error(`清理临时状态目录失败: ${stateDir} (${error?.code ?? 'error'})`);
        }
      }
      if (reason === 'host-exit' || reason === 'error') {
        const tail = stderrTail.trim().split(/\r?\n/).slice(-8).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]');
        if (tail) console.error('DSH Host stderr（末尾）:\n' + tail);
      }
      if (['user-quit', 'SIGINT', 'SIGTERM'].includes(reason) && !machineJson) {
        console.log('已停止本脚本启动的 DSH Host。');
        if (!removeStateOnExit) {
          console.log(`已保留状态目录: ${stateDir}`);
        }
      }
      process.exit(code);
    })();
    return shuttingDown;
  }

  process.on('SIGINT', () => { void shutdown('SIGINT', 0); });
  process.on('SIGTERM', () => { void shutdown('SIGTERM', 0); });
  process.on('exit', () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      try { child.kill(); } catch { /* ignore */ }
    }
    if (copiedHostCredPath && existsSync(copiedHostCredPath)) {
      try { rmSync(copiedHostCredPath, { force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* ignore */ }
    }
    if (removeStateOnExit && stateDir && existsSync(stateDir)) {
      try { rmSync(stateDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* ignore */ }
    }
  });

  child = spawn(executable, [
    '--expose-internals',
    cli, '--profile', PROFILE_NAME, '--host', '127.0.0.1', '--port', '0', '--no-open'
  ], {
    cwd: stateDir,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: childEnv
  });

  childExit = new Promise(res => {
    child.once('close', (code, signal) => res({ code, signal }));
  });
  child.once('error', err => rejectReady(err));
  child.once('exit', (code, signal) => {
    if (!stopping) {
      rejectReady(new Error(`DSH Host 提前退出（code=${String(code)}, signal=${String(signal)}）`));
      void shutdown('host-exit', 1);
    }
  });

  child.on('message', msg => {
    if (
      msg &&
      typeof msg === 'object' &&
      msg.type === 'enterprise-op-result' &&
      typeof msg.id === 'string' &&
      pendingIpc.has(msg.id)
    ) {
      const entry = pendingIpc.get(msg.id);
      pendingIpc.delete(msg.id);
      entry.resolve(msg);
    }
  });

  child.stdout.setEncoding('utf8').on('data', chunk => {
    outputBuffer += chunk;
    let nl = outputBuffer.indexOf('\n');
    while (nl >= 0) {
      const line = outputBuffer.slice(0, nl).trimEnd();
      outputBuffer = outputBuffer.slice(nl + 1);
      const urlMatch = line.match(/^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/);
      if (urlMatch) url = urlMatch[1];
      if (line.includes('WORKNERVE_DSH_WORKBENCH_READY')) hostReady = true;
      if (url && hostReady && launchUrl === undefined) {
        launchUrl = url;
        resolveReady(launchUrl);
      }
      nl = outputBuffer.indexOf('\n');
    }
  });
  let activationErrorTimer;
  child.stderr.setEncoding('utf8').on('data', chunk => {
    stderrTail = (stderrTail + chunk).slice(-3000);
    if (!hostReady && !activationErrorTimer && /did not activate/i.test(stderrTail)) {
      activationErrorTimer = setTimeout(() => {
        if (!hostReady && !stopping) {
          rejectReady(new Error('DSH Host 插件激活失败（详情见下方 stderr）'));
        }
      }, 600);
    }
  });

  let readyTimer;
  try {
    await Promise.race([
      ready,
      new Promise((_, rej) => {
        readyTimer = setTimeout(() => rej(new Error('等待 DSH Web 启动超时（30 秒）')), 30_000);
      })
    ]);
  } catch (error) {
    console.error('worknerve-enterprise start-dsh 启动失败: ' + String(error?.message ?? error));
    await shutdown('error', 1);
    return;
  } finally {
    clearTimeout(readyTimer);
    clearTimeout(activationErrorTimer);
  }

  console.log('WorkNerve 企业工作坊 URL: ' + launchUrl);
  if (!machineJson) {
    console.log('隔离状态目录: ' + stateDir);
    console.log('业务数据库（SQLite/WAL）: ' + businessDbPath);
    console.log('独立个人凭据库（SQLite/WAL）: ' + credentialDbPath);
    console.log('请仅在本机浏览器打开上述 URL（勿分享）。输入 status / onboarding / install / grant / revoke / set-token / set-cookie / check / sync / graph / standards / q。');
  }

  rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  rl.on('line', rawLine => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    chain = chain.then(async () => {
      try {
        const parsed = await parseOperatorCommand(trimmed, subject);
        if (!parsed) return;
        if (parsed.quit) {
          await shutdown('user-quit', 0);
          return;
        }
        const reply = await sendIpcRequest(parsed.cmd, parsed.payload);
        formatOperatorOutput(machineJson, reply);
      } catch (error) {
        formatOperatorOutput(machineJson, {
          type: 'enterprise-op-result',
          id: null,
          cmd: trimmed.split(/\s+/)[0]?.toLowerCase() ?? 'unknown',
          ok: false,
          error: { code: 'invalid-command', message: String(error?.message ?? error) }
        });
      }
    });
  });
  rl.on('close', () => {
    chain = chain.finally(() => {
      if (!stopping) void shutdown('user-quit', 0);
    });
  });
}

// ---------------------------------------------------------------------------
// CLI Entrypoint
// ---------------------------------------------------------------------------
async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    console.log(usage());
    process.exit(0);
  }
  const subcommand = argv[0];
  const rest = argv.slice(1);
  if (subcommand === 'probe-browser') {
    await cmdProbeBrowser(rest);
  } else if (subcommand === 'pack-substrate') {
    await cmdPackSubstrate(rest);
  } else if (subcommand === 'rebind-intranet') {
    await cmdRebindIntranet(rest);
  } else if (subcommand === 'start-dsh') {
    await cmdStartDsh(rest);
  } else {
    throw new Error(`未知子命令: ${subcommand}`);
  }
}

try {
  await main();
} catch (error) {
  const safe = String(error?.message ?? error).replace(/Cookie:\s*[^\r\n]+/gi, 'Cookie: [redacted]');
  console.error('worknerve-enterprise 错误: ' + safe);
  process.exit(1);
}
