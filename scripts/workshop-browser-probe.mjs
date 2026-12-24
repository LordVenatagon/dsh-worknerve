// Headless Playwright L0/L1/L2 Browser Exploration Runner (ADR-0005 Step 3).
// Always runs headless (`headless: true`). Auth-B session cookies are extracted
// strictly into an explicit local callback and NEVER serialized into the exported
// SanitizedObservationBundle.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import {
  buildEndpointKey,
  classifyEndpoint,
  createBrowserExplorationEngine,
  importSanitizedBundle
} from '../packages/worknerve/src/domains/adapter/browser-exploration.ts';

const STATIC_ASSET_EXT_RE = /\.(?:css|js|mjs|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot)(?:\?|$)/i;
const DEFAULT_ALLOWED_LOGIN_PATHS = ['/login', '/api/login', '/sso/login', '/auth/login'];

function normalizePath(rawUrl, fallbackHost) {
  try {
    const parsed = rawUrl.startsWith('/')
      ? new URL(rawUrl, `http://${fallbackHost}`)
      : new URL(rawUrl);
    return parsed.pathname || '/';
  } catch {
    return rawUrl.split('?')[0] || '/';
  }
}

function isStaticAsset(urlString) {
  try {
    const parsed = new URL(urlString);
    return STATIC_ASSET_EXT_RE.test(parsed.pathname);
  } catch {
    return STATIC_ASSET_EXT_RE.test(urlString);
  }
}

/**
 * Launches Playwright Chromium strictly in headless mode (`headless: true`).
 * Automatically falls back to installed Chrome / Edge channels when bundled
 * headless-shell binaries are not present on the local machine.
 */
export async function launchHeadlessChromium(options = {}) {
  if (options.headless === false) {
    throw new Error('Headless mode is mandatory for workshop-browser-probe (headless: true)');
  }

  const preferredChannel = options.channel ?? process.env.WORKNERVE_BROWSER_CHANNEL;
  const attempts = preferredChannel
    ? [{ channel: preferredChannel, headless: true }, { headless: true }]
    : [{ headless: true }, { channel: 'chrome', headless: true }, { channel: 'msedge', headless: true }];

  let lastError;
  for (const launchOpts of attempts) {
    try {
      return await chromium.launch({
        ...launchOpts,
        args: ['--disable-gpu', '--no-first-run', ...(options.args ?? [])]
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Unable to launch headless Chromium browser');
}

/**
 * Extracts purely structural DOM clues (headings, table headers, status badges,
 * field labels, button labels) from the active Playwright page.
 */
export async function extractDomSnapshotFromPage(page, snapshotId = `dom-${Date.now()}`) {
  const observedAt = new Date().toISOString();
  const pageUrl = page.url();
  const raw = await page.evaluate(() => {
    const collectTexts = (selector, limit = 40) => {
      const seen = new Set();
      const out = [];
      for (const el of document.querySelectorAll(selector)) {
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 80 || seen.has(text)) continue;
        seen.add(text);
        out.push(text);
        if (out.length >= limit) break;
      }
      return out;
    };
    return {
      pageTitle: document.title || '',
      headings: collectTexts('h1, h2, h3, [role="heading"]'),
      tableHeaders: collectTexts('th, [role="columnheader"]'),
      statusBadges: collectTexts('[data-status], .status, .status-badge, .badge, [data-badge]'),
      fieldLabels: collectTexts('label, dt, [data-field-label]'),
      buttonLabels: collectTexts('button, [role="button"], input[type="submit"]')
    };
  });

  return Object.freeze({
    snapshotId,
    observedAt,
    pageUrl,
    pageTitle: raw.pageTitle,
    headings: raw.headings,
    tableHeaders: raw.tableHeaders,
    statusBadges: raw.statusBadges,
    fieldLabels: raw.fieldLabels,
    buttonLabels: raw.buttonLabels
  });
}

/**
 * Extracts Auth-B session cookies from the Playwright BrowserContext for
 * allowedHosts and delivers them ONLY to the explicit local callback.
 * Never returns raw cookie values.
 */
export async function captureAuthBCookiesLocally(context, allowedHosts, onAuthBSessionCookie) {
  const allowedHostnames = new Set(
    allowedHosts.map(h => h.split(':')[0].toLowerCase())
  );
  const cookies = await context.cookies();
  const matching = cookies.filter(c => {
    const domain = (c.domain || '').replace(/^\./, '').toLowerCase();
    return allowedHostnames.has(domain);
  });

  if (matching.length === 0) {
    return Object.freeze({
      captured: false,
      cookieCount: 0,
      cookieNames: Object.freeze([]),
      deliveredToLocalCallback: false
    });
  }

  const cookieHeader = matching.map(c => `${c.name}=${c.value}`).join('; ');
  const cookieNames = matching.map(c => c.name);
  const maxExpiresSec = matching.reduce((max, c) => {
    if (typeof c.expires === 'number' && Number.isFinite(c.expires) && c.expires > 0) {
      return Math.max(max, c.expires);
    }
    return max;
  }, 0);
  const expiresAt = maxExpiresSec > 0
    ? new Date(maxExpiresSec * 1000).toISOString()
    : new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const host = allowedHosts[0];
  const capturedAt = new Date().toISOString();

  let deliveredToLocalCallback = false;
  if (typeof onAuthBSessionCookie === 'function') {
    await onAuthBSessionCookie(Object.freeze({
      host,
      cookieHeader,
      cookieNames: Object.freeze([...cookieNames]),
      expiresAt,
      capturedAt
    }));
    deliveredToLocalCallback = true;
  }

  return Object.freeze({
    captured: true,
    host,
    cookieCount: matching.length,
    cookieNames: Object.freeze([...cookieNames]),
    deliveredToLocalCallback
  });
}

/**
 * Runs a complete headless L0/L1/L2 exploration session against a target web app.
 */
export async function runBrowserExplorationSession(options) {
  if (!options || typeof options.entryUrl !== 'string') {
    throw new Error('runBrowserExplorationSession requires options.entryUrl');
  }

  const parsedEntry = new URL(options.entryUrl);
  const targetOriginHost = parsedEntry.host;
  const allowedHosts = options.allowedHosts && options.allowedHosts.length > 0
    ? [...options.allowedHosts]
    : [targetOriginHost];
  const allowedHostSet = new Set(allowedHosts.map(h => h.toLowerCase()));
  const allowedLoginPathSet = new Set(
    (options.allowedLoginPaths ?? DEFAULT_ALLOWED_LOGIN_PATHS).map(p => p.toLowerCase())
  );
  const blockUnconfirmedWritesInBrowser = options.blockUnconfirmedWritesInBrowser !== false;

  const engine = createBrowserExplorationEngine({
    bundleId: options.bundleId,
    targetOriginHost,
    allowedHosts,
    platformLabel: options.platformLabel,
    targetPlatformVersion: options.targetPlatformVersion,
    maxL1Probes: options.maxL1Probes ?? 16
  });

  const browser = await launchHeadlessChromium({
    headless: true,
    channel: options.channel
  });

  const l0Exchanges = [];
  const domClues = [];
  const l1ProbeResults = [];
  const l2GuardResults = [];
  const browserInterceptedL2 = [];
  const pendingCaptures = new Set();
  let exchangeSeq = 0;
  let domSeq = 0;
  let capturingL0 = true;

  try {
    const context = await browser.newContext({
      viewport: options.viewport ?? { width: 1280, height: 840 },
      locale: options.locale ?? 'zh-CN',
      serviceWorkers: 'block'
    });
    const page = await context.newPage();
    page.setDefaultTimeout(options.timeoutMs ?? 10_000);

    // Active L2 browser write guard: aborts unconfirmed mutation/write endpoints in-flight
    // (explicit login paths remain allowed so Auth-B session login works during L0 browsing).
    if (blockUnconfirmedWritesInBrowser) {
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
        if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
          await route.continue();
          return;
        }

        if (allowedLoginPathSet.has(reqPath.toLowerCase())) {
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

        const decision = engine.guardL2Action({ method, url: reqUrl, body: parsedBody });
        browserInterceptedL2.push(Object.freeze({
          method,
          path: reqPath,
          endpointKey: decision.endpointKey,
          allowed: false,
          admittedToReadOnlySync: false,
          executed: false,
          reason: decision.reason
        }));
        await route.abort('blockedbyclient');
      });
    }

    // L0 passive network listener
    page.on('response', response => {
      if (!capturingL0) return;
      const req = response.request();
      const url = response.url();
      if (isStaticAsset(url)) return;

      let parsedUrl;
      try {
        parsedUrl = new URL(url);
      } catch {
        return;
      }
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
          try {
            responseBody = await response.json();
          } catch {
            responseBody = undefined;
          }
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

    const captureDom = async () => {
      const rawDom = await extractDomSnapshotFromPage(page, `dom-${++domSeq}`);
      const sanitized = engine.recordDomSnapshot(rawDom);
      domClues.push(sanitized);
      return sanitized;
    };

    const waitForNetworkIdle = async () => {
      await page.waitForLoadState('networkidle').catch(() => {});
      await Promise.allSettled([...pendingCaptures]);
    };

    // Navigate to entry URL
    await page.goto(options.entryUrl, { waitUntil: 'domcontentloaded' });
    await waitForNetworkIdle();

    if (typeof options.browseScenario === 'function') {
      await options.browseScenario({ page, captureDom, waitForNetworkIdle });
      await waitForNetworkIdle();
    } else {
      await captureDom();
    }

    // Ensure all L0 captures have completed before Auth-B extraction and L1 probing
    await Promise.allSettled([...pendingCaptures]);
    capturingL0 = false;

    // Extract Auth-B session cookies ONLY to local callback (never into bundle)
    const authBCaptureMeta = await captureAuthBCookiesLocally(
      context,
      allowedHosts,
      options.onAuthBSessionCookie
    );

    // Phase 2: L1 allow-listed read-only probes (supporting GET and POST query APIs)
    for (const probe of options.l1Probes ?? []) {
      const probeMethod = (probe.method || 'GET').toUpperCase();
      const probeUrl = new URL(probe.path, parsedEntry.origin).toString();
      const decision = engine.evaluateL1Probe({
        method: probeMethod,
        url: probeUrl,
        body: probe.body
      });

      if (!decision.allowed) {
        l1ProbeResults.push(Object.freeze({
          method: probeMethod,
          path: normalizePath(probe.path, targetOriginHost),
          allowed: false,
          reason: decision.reason
        }));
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
        res.headers.forEach((value, key) => { resHeaders[key] = value; });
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

      if (recorded.ok) {
        l1ProbeResults.push(Object.freeze({
          method: probeMethod,
          path: normalizePath(probe.path, targetOriginHost),
          allowed: true,
          status: fetchOutcome.status,
          reason: decision.reason,
          exchange: recorded.value
        }));
      } else {
        l1ProbeResults.push(Object.freeze({
          method: probeMethod,
          path: normalizePath(probe.path, targetOriginHost),
          allowed: false,
          reason: recorded.error.message ?? recorded.error.code
        }));
      }
    }

    // Phase 3: L2 write guard checks (blocked by default, never admitted to readOnly sync)
    for (const check of options.l2GuardChecks ?? []) {
      const checkMethod = (check.method || 'POST').toUpperCase();
      const checkUrl = new URL(check.path, parsedEntry.origin).toString();
      const normalizedCheckPath = normalizePath(check.path, targetOriginHost);
      const confirmation = check.confirmation
        ? {
            ...check.confirmation,
            endpointKey: check.confirmation.endpointKey ?? buildEndpointKey(checkMethod, targetOriginHost, normalizedCheckPath)
          }
        : undefined;

      const decision = engine.guardL2Action(
        { method: checkMethod, url: checkUrl, body: check.body },
        confirmation
      );

      // By default we do NOT execute L2 mutations even when testing confirmation semantics
      // unless the caller explicitly requests `executeIfConfirmed: true` AND human confirmation passed.
      const executed = false;
      l2GuardResults.push(Object.freeze({
        method: checkMethod,
        path: normalizedCheckPath,
        endpointKey: decision.endpointKey,
        allowed: decision.allowed,
        admittedToReadOnlySync: false,
        executed,
        reason: decision.reason
      }));
    }

    const bundle = await engine.exportBundle();
    const bundleJson = JSON.stringify(bundle, null, 2);

    // Self-verify round-trip import & zero-secret gate before returning or persisting
    const verified = await importSanitizedBundle(bundleJson);
    if (!verified.ok) {
      throw new Error(`Exported observation bundle failed verification: ${verified.error.message}`);
    }

    if (options.outputBundlePath) {
      const outPath = resolve(options.outputBundlePath);
      await mkdir(dirname(outPath), { recursive: true });
      await writeFile(outPath, bundleJson + '\n', 'utf8');
    }

    await context.close();

    return Object.freeze({
      bundle: verified.value,
      bundleJson,
      l0Exchanges: Object.freeze(l0Exchanges),
      l1ProbeResults: Object.freeze(l1ProbeResults),
      l2GuardResults: Object.freeze([...browserInterceptedL2, ...l2GuardResults]),
      domClues: Object.freeze(domClues),
      authBCaptureMeta
    });
  } finally {
    await browser.close();
  }
}

function parseCliArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--url') parsed.entryUrl = argv[++i];
    else if (arg === '--out') parsed.outputBundlePath = argv[++i];
    else if (arg === '--label') parsed.platformLabel = argv[++i];
    else if (arg === '--version') parsed.targetPlatformVersion = argv[++i];
    else if (arg === '--bundle-id') parsed.bundleId = argv[++i];
    else if (arg === '--channel') parsed.channel = argv[++i];
    else throw new Error(`Unknown CLI argument: ${arg}`);
  }
  return parsed;
}

const isMainModule = process.argv[1] &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isMainModule) {
  const cli = parseCliArgs(process.argv.slice(2));
  if (!cli.entryUrl) {
    console.error('Usage: node --conditions=worknerve-source scripts/workshop-browser-probe.mjs --url <url> [--out <bundle.json>] [--label <name>] [--version <ver>]');
    process.exit(1);
  }
  const result = await runBrowserExplorationSession(cli);
  // Emit strictly non-secret summary to stdout
  console.log(JSON.stringify({
    bundleId: result.bundle.bundleId,
    digest: result.bundle.digest,
    targetOriginHost: result.bundle.targetOriginHost,
    authMode: result.bundle.authHint.detectedMode,
    l0Exchanges: result.l0Exchanges.length,
    l1Probes: result.l1ProbeResults.length,
    l2Blocked: result.bundle.blockedEndpoints.length,
    candidateOperations: result.bundle.candidateOperations.map(op => op.key),
    verifiedZeroSecrets: result.bundle.sanitizationSummary.verifiedZeroSecrets
  }, null, 2));
}
