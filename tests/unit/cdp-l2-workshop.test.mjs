import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  detectLocalBrowserExecutable,
  runCdpBrowserProbe
} from '../../packages/dsh-plugin/src/backend/cdp-browser-probe.ts';
import {
  listPackagedEnterprisePlugins,
  packageEnterpriseAdapterPlugin,
  runIndependentAdapterValidator
} from '../../packages/dsh-plugin/src/backend/adapter-packager.ts';
import {
  apply as applyWorkshopPlugin,
  name as workshopPluginName
} from '../../packages/dsh-plugin/src/backend/dsh-workshop-plugin.ts';

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));

function sha256Digest(content) {
  return `sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`;
}

function buildCustomSelfBuiltReqModuleSource() {
  return `export function createSelfBuiltReqPlugin() {
  // Guard: validator subprocess must never receive parent credentials/canary env
  if (typeof process !== 'undefined' && process.env && process.env.WORKNERVE_TEST_CANARY_SECRET) {
    throw new Error('Parent secret leaked into validator subprocess env!');
  }

  return {
    manifest: {
      pluginId: 'enterprise.acme.selfbuilt-req',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: '1.0.0-draft',
      readOnly: true,
      supportedAuthModes: ['browser-session'],
      operations: [
        { key: 'selfbuilt.req.search', method: 'POST', readOnly: true, description: 'Read-only requirement query' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'requirements',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: '1',
          operationKeys: ['selfbuilt.req.search']
        }
      ],
      mapperVersion: '1.0.0'
    },
    connector: {
      async check(_ctx, port) {
        const res = await port.read('selfbuilt.req.search', { page: 1 }, new AbortController().signal);
        if (!res.ok) return res;
        return { ok: true, value: { status: 'ok', serverVersion: 'selfbuilt-2.1' } };
      },
      async readPage(ctx, req, port) {
        const res = await port.read('selfbuilt.req.search', req.query ?? {}, ctx.signal);
        if (!res.ok) return res;
        const records = Array.isArray(res.value?.records) ? res.value.records : [];
        return {
          ok: true,
          value: {
            observations: records.map((rec, idx) => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'selfbuilt.requirement',
                externalId: String(rec?.id ?? 'rec-' + idx)
              },
              record: rec,
              observedAt: ctx.observedAt
            })),
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const diagnostics = [];
        for (const obs of input.observations ?? []) {
          const rec = obs?.record;
          if (!rec || typeof rec !== 'object' || typeof rec.code !== 'string' || typeof rec.title !== 'string' || !rec.title.trim()) {
            diagnostics.push({
              code: 'invalid-record',
              message: 'Rejected malformed self-built requirement record',
              groupKey: 'selfbuilt-req'
            });
            continue;
          }
          requirements.push({
            kind: 'work.requirement',
            id: String(rec.id || rec.code),
            displayId: rec.code,
            title: rec.title.trim(),
            state: {
              phase: rec.phase || undefined,
              completion: rec.status === 'DONE' ? 'complete' : 'not-complete',
              sourceState: String(rec.status || 'OPEN')
            },
            plannedDate: typeof rec.plannedDate === 'string' ? rec.plannedDate : undefined,
            source: obs.source,
            evidenceRefs: ['selfbuilt-req-mapper'],
            groupKey: 'selfbuilt-req'
          });
        }
        return { requirements, diagnostics };
      }
    }
  };
}
`;
}

function buildEnterpriseManifest(customModuleSource, overrides = {}) {
  const entry = 'connectors/selfbuilt-req.mjs';
  const digest = overrides.sha256 ?? sha256Digest(customModuleSource);
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.l2-custom',
    packageVersion: '1.2.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: '1.0.0-draft',
    plugins: [
      { pluginId: 'enterprise.acme.selfbuilt-req', pluginVersion: '1.0.0' }
    ],
    customModules: [
      {
        moduleId: 'selfbuilt-req',
        pluginId: 'enterprise.acme.selfbuilt-req',
        entry,
        exportName: 'createSelfBuiltReqPlugin',
        sha256: digest,
        language: 'esm',
        description: 'Custom L2 self-built portal requirement connector & mapper',
        groupKey: 'selfbuilt-req'
      }
    ],
    topology: [
      {
        instanceId: 'portal-main',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.acme.selfbuilt-req',
        pluginVersion: '1.0.0',
        label: 'ACME 自研需求门户',
        authMode: 'browser-session',
        allowedHosts: ['127.0.0.1:8080'],
        allowedOperations: ['selfbuilt.req.search'],
        scopeConfig: { baseUrl: 'http://127.0.0.1:8080' }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [
      {
        standardId: 'std-commit',
        version: '1.0.0',
        category: 'git-commit',
        title: 'Commit must reference requirement code',
        summary: 'Attach requirement code to commits',
        rules: ['feat(PAY-2026-01): description']
      }
    ],
    authorities: [],
    consumptionHints: [],
    fixtures: [
      { fixtureId: 'fx-pos-1', description: 'Valid requirement record', kind: 'positive', groupKey: 'selfbuilt-req' },
      { fixtureId: 'fx-neg-1', description: 'Malformed record rejected', kind: 'counterexample', groupKey: 'selfbuilt-req' }
    ],
    evidenceRefs: ['cdp-probe-01']
  };
}

test('cdp-browser-probe has zero Playwright imports and detects local Edge/Chrome', () => {
  const src = readFileSync(
    join(repoRoot, 'packages/dsh-plugin/src/backend/cdp-browser-probe.ts'),
    'utf8'
  );
  assert.ok(!/playwright/i.test(src.replace(/Zero-Playwright|without any Playwright dependency|without requiring Playwright binaries/gi, '')));
  const executable = detectLocalBrowserExecutable();
  assert.ok(executable && existsSync(executable), `Expected local Chrome or Edge binary, got: ${executable}`);
});

test('runCdpBrowserProbe captures L0 requests, executes L1 GET/POST probes, blocks L2 mutations, and captures Auth-B cookies cleanly', async () => {
  let mutationHits = 0;
  let l1PostProbeSeen = false;
  let l1GetProbeSeen = false;

  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'PUT' || req.method === 'DELETE' || req.method === 'PATCH' || reqUrl.pathname.includes('delete')) {
      mutationHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ mutated: true }));
      return;
    }

    if (reqUrl.pathname === '/' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': [
          'PORTAL_SSO=mock-sso-session-token-987; Path=/; Max-Age=3600; HttpOnly',
          'PORTAL_PREF=compact; Path=/; Max-Age=7200'
        ]
      });
      res.end(`<!doctype html>
<html>
<head><title>ACME Self-Built Portal</title></head>
<body>
  <h1>ACME Self-Built Portal</h1>
  <script>
    fetch('/api/todos');
    fetch('/api/requirements/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: 1 })
    });
  </script>
</body>
</html>`);
      return;
    }

    if (reqUrl.pathname === '/api/todos' && req.method === 'GET') {
      l1GetProbeSeen = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        items: [{ id: 'TODO-1', title: 'Review reconciliation checklist' }],
        total: 1,
        secretToken: 'should-never-appear-in-sample-keys'
      }));
      return;
    }

    if (reqUrl.pathname === '/api/requirements/search' && req.method === 'POST') {
      l1PostProbeSeen = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        code: 0,
        records: [{ id: 'REQ-101', code: 'PAY-2026-01', title: 'Settlement cutover' }],
        totalCount: 1
      }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not-found' }));
  });

  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const result = await runCdpBrowserProbe({
      url: `${baseUrl}/`,
      mode: 'headless-explore',
      timeoutMs: 25_000,
      allowedReadOnlyPaths: [
        'POST /api/requirements/search',
        'GET /api/todos',
        'DELETE /api/requirements/1'
      ],
      probeMutationUrls: [
        { method: 'PUT', url: `${baseUrl}/api/requirements/1` },
        { method: 'POST', url: `${baseUrl}/api/requirements/delete` }
      ],
      cookieDomainFilter: '127.0.0.1',
      waitForCookieNames: ['PORTAL_SSO']
    });

    assert.equal(result.ok, true, `Expected CDP probe ok=true, got error: ${result.error}`);
    assert.ok(result.browserPath);
    assert.equal(result.pageTitle, 'ACME Self-Built Portal');
    assert.ok(result.finalUrl?.startsWith(baseUrl));

    // L0 assertions
    const l0Todos = result.l0ObservedRequests.find(r => r.url.includes('/api/todos') && r.method === 'GET');
    const l0Reqs = result.l0ObservedRequests.find(r => r.url.includes('/api/requirements/search') && r.method === 'POST');
    assert.ok(l0Todos, 'Expected L0 observation of GET /api/todos');
    assert.equal(l0Todos.status, 200);
    assert.equal(l0Todos.isQueryLike, true);
    assert.ok(l0Todos.sampleKeys?.includes('items'));
    assert.ok(!l0Todos.sampleKeys?.includes('secretToken'), 'Sensitive key names must be filtered from sampleKeys');

    assert.ok(l0Reqs, 'Expected L0 observation of POST /api/requirements/search');
    assert.equal(l0Reqs.status, 200);
    assert.equal(l0Reqs.isQueryLike, true);
    assert.ok(l0Reqs.sampleKeys?.includes('records'));

    // L1 assertions
    assert.equal(l1PostProbeSeen, true);
    assert.equal(l1GetProbeSeen, true);
    const l1Post = result.l1ProbedEndpoints.find(e => e.method === 'POST' && e.url.includes('/api/requirements/search'));
    const l1Get = result.l1ProbedEndpoints.find(e => e.method === 'GET' && e.url.includes('/api/todos'));
    assert.ok(l1Post, 'Expected L1 POST query probe result');
    assert.equal(l1Post.status, 200);
    assert.deepEqual([...l1Post.sampleKeys].sort(), ['code', 'records', 'totalCount']);
    assert.ok(l1Get, 'Expected L1 GET probe result');
    assert.equal(l1Get.status, 200);
    assert.ok(l1Get.sampleKeys.includes('items'));
    assert.ok(!l1Get.sampleKeys.includes('secretToken'));

    // L2 mutation blocking assertions
    assert.equal(mutationHits, 0, 'ZERO mutating HTTP requests may ever execute against the mock portal');
    assert.ok(result.l2BlockedMutations.length >= 3, `Expected >=3 blocked mutations, got ${result.l2BlockedMutations.length}`);
    assert.ok(result.l2BlockedMutations.some(m => m.method === 'PUT' && m.url.includes('/api/requirements/1')));
    assert.ok(result.l2BlockedMutations.some(m => m.method === 'DELETE' && m.url.includes('/api/requirements/1')));
    assert.ok(result.l2BlockedMutations.some(m => m.method === 'POST' && m.url.includes('/api/requirements/delete')));

    // Auth-B cookie capture assertions (including HttpOnly cookie via CDP Network.getCookies)
    assert.ok(result.capturedCookieHeader?.includes('PORTAL_SSO=mock-sso-session-token-987'));
    assert.ok(result.capturedCookieHeader?.includes('PORTAL_PREF=compact'));
    assert.ok(result.capturedCookieExpiresAt, 'Expected capturedCookieExpiresAt ISO timestamp');
    const expDeltaMs = Date.parse(result.capturedCookieExpiresAt) - Date.now();
    // Min positive cookie TTL is 3600s (~1h), strictly less than 2h
    assert.ok(expDeltaMs > 1_800_000 && expDeltaMs < 5_400_000, `Expected min expiry ~1h, got delta=${expDeltaMs}ms`);
  } finally {
    await new Promise((resolvePromise) => server.close(resolvePromise));
  }
});

test('runIndependentAdapterValidator + packageEnterpriseAdapterPlugin verify L2 custom ESM connector/mapper, persist validation-report.json, and emit static ESM index.mjs', async () => {
  const customSource = buildCustomSelfBuiltReqModuleSource();
  const manifest = buildEnterpriseManifest(customSource);
  const customModulesSource = { 'connectors/selfbuilt-req.mjs': customSource };

  // Set parent canary secret to prove validator subprocess receives a clean zero-secret env
  const prevCanary = process.env.WORKNERVE_TEST_CANARY_SECRET;
  process.env.WORKNERVE_TEST_CANARY_SECRET = 'ghp-canarysecretvalue999999';

  const tempRoot = mkdtempSync(join(tmpdir(), 'worknerve-l2-test-'));
  try {
    const report = await runIndependentAdapterValidator({
      manifest,
      customModulesSource,
      holdoutCases: [
        {
          caseId: 'pos-mapper-direct',
          kind: 'positive',
          groupKey: 'selfbuilt-req',
          pluginId: 'enterprise.acme.selfbuilt-req',
          input: { id: 'R1', code: 'PAY-2026-01', title: 'Settlement cutover', status: 'OPEN', plannedDate: '2026-06-30' },
          expectedMinItems: 1
        },
        {
          caseId: 'pos-connector-readpage',
          kind: 'positive',
          groupKey: 'selfbuilt-req',
          pluginId: 'enterprise.acme.selfbuilt-req',
          input: {
            capabilityKey: 'requirements.read',
            mode: 'baseline',
            query: { page: 1 },
            mockPortResponses: {
              'selfbuilt.req.search': {
                records: [
                  { id: 'R2', code: 'PAY-2026-02', title: 'Ledger reconciliation', status: 'DONE' }
                ]
              }
            }
          },
          expectedMinItems: 1
        },
        {
          caseId: 'neg-malformed-record',
          kind: 'counterexample',
          groupKey: 'selfbuilt-req',
          pluginId: 'enterprise.acme.selfbuilt-req',
          input: { id: 'BAD', code: 12345, title: '' },
          expectReject: true
        }
      ]
    });

    assert.equal(report.passed, true, `Expected validator pass, got: ${JSON.stringify(report.cases)}`);
    assert.equal(report.validatorMode, 'independent-subprocess');
    assert.equal(report.failedCases, 0);
    assert.equal(report.totalCases, 6); // 3 gates + 3 holdout cases

    // Clear parent canary secret before importing generated index.mjs in-process
    delete process.env.WORKNERVE_TEST_CANARY_SECRET;

    // Create mock DSH profile to test registerPluginInDshProfile integration
    const profileDir = join(tempRoot, 'profile-desktop');
    mkdirSync(profileDir, { recursive: true });
    writeFileSync(
      join(profileDir, 'package.json'),
      JSON.stringify({ name: 'dsh-profile', dependencies: {}, dsh: { profile: { bundles: [] } } }, null, 2),
      'utf8'
    );

    const adaptersRoot = join(tempRoot, 'adapters');
    const packaged = packageEnterpriseAdapterPlugin({
      manifest,
      approvedDigest: report.manifestDigest,
      approvedBy: 'maintainer-alice',
      approvedAt: '2026-12-25T10:00:00.000Z',
      adaptersRootDir: adaptersRoot,
      profileDir,
      customModulesSource,
      validationReport: report
    });

    assert.equal(packaged.pluginName, '@worknerve-enterprise/acme-l2-custom');
    assert.equal(packaged.customModulesCount, 1);
    assert.equal(packaged.registeredInProfile, true);
    assert.ok(packaged.validationReportPath && existsSync(packaged.validationReportPath));

    // Verify generated connector file, validation-report.json, and static ESM index.mjs
    const connectorPath = join(packaged.pluginDir, 'connectors', 'selfbuilt-req.mjs');
    assert.ok(existsSync(connectorPath));
    assert.equal(readFileSync(connectorPath, 'utf8'), customSource);

    const persistedReport = JSON.parse(readFileSync(packaged.validationReportPath, 'utf8'));
    assert.equal(persistedReport.passed, true);
    assert.equal(persistedReport.totalCases, 6);

    const indexSource = readFileSync(join(packaged.pluginDir, 'index.mjs'), 'utf8');
    assert.ok(indexSource.includes(`import { createSelfBuiltReqPlugin as __customPlugin0 } from "./connectors/selfbuilt-req.mjs";`));
    assert.ok(indexSource.includes('ctx.worknerveEnterprise.registerCustomPlugin('));
    assert.ok(indexSource.includes('ctx.worknerveEnterprise.registerAdapterPlugin('));
    assert.ok(!/\bimport\s*\(/.test(indexSource), 'Generated index.mjs must use static ESM imports only');

    // Actually load generated index.mjs and execute apply(ctx) to prove runtime registration works!
    const registeredCustomPlugins = [];
    let registeredAdapterPayload;
    const generatedMod = await import(pathToFileURL(join(packaged.pluginDir, 'index.mjs')).href);
    assert.equal(generatedMod.name, '@worknerve-enterprise/acme-l2-custom');
    await generatedMod.apply({
      worknerveEnterprise: {
        async registerCustomPlugin(plugin, meta) {
          registeredCustomPlugins.push({ plugin, meta });
        },
        async registerAdapterPlugin(payload) {
          registeredAdapterPayload = payload;
        }
      }
    });

    assert.equal(registeredCustomPlugins.length, 1);
    assert.equal(registeredCustomPlugins[0].plugin.manifest.pluginId, 'enterprise.acme.selfbuilt-req');
    assert.equal(registeredCustomPlugins[0].meta.moduleId, 'selfbuilt-req');
    assert.equal(registeredAdapterPayload.pluginName, '@worknerve-enterprise/acme-l2-custom');
    assert.equal(registeredAdapterPayload.validationReport.passed, true);

    // Verify listPackagedEnterprisePlugins and DSH profile registration
    const listed = listPackagedEnterprisePlugins(adaptersRoot);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].pluginName, '@worknerve-enterprise/acme-l2-custom');
    assert.equal(listed[0].hasValidationReport, true);
    assert.equal(listed[0].customModuleCount, 1);

    const profilePkg = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
    assert.equal(profilePkg.dependencies['@worknerve-enterprise/acme-l2-custom'], `link:${packaged.pluginDir.replace(/\\/g, '/')}`);
    assert.ok(profilePkg.dsh.profile.bundles.includes('@worknerve-enterprise/acme-l2-custom'));
    assert.ok(existsSync(join(profileDir, 'node_modules', '@worknerve-enterprise', 'acme-l2-custom', 'index.mjs')));
  } finally {
    if (prevCanary === undefined) {
      delete process.env.WORKNERVE_TEST_CANARY_SECRET;
    } else {
      process.env.WORKNERVE_TEST_CANARY_SECRET = prevCanary;
    }
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('runIndependentAdapterValidator and packageEnterpriseAdapterPlugin reject tampered SHA-256, secret leaks, and non-read-only plugins', async () => {
  const cleanSource = buildCustomSelfBuiltReqModuleSource();
  const manifest = buildEnterpriseManifest(cleanSource);
  const tempRoot = mkdtempSync(join(tmpdir(), 'worknerve-l2-neg-'));

  try {
    // 1. Tampered SHA-256
    const tamperedSource = cleanSource + '\n// tampered\n';
    const tamperedReport = await runIndependentAdapterValidator({
      manifest,
      customModulesSource: { 'connectors/selfbuilt-req.mjs': tamperedSource }
    });
    assert.equal(tamperedReport.passed, false);
    assert.ok(tamperedReport.cases.some(c => c.caseId === 'gate:custom-module:selfbuilt-req' && !c.passed && c.detail.includes('SHA-256 mismatch')));

    assert.throws(
      () => packageEnterpriseAdapterPlugin({
        manifest,
        approvedDigest: tamperedReport.manifestDigest,
        approvedBy: 'maintainer-alice',
        approvedAt: '2026-12-25T10:00:00.000Z',
        adaptersRootDir: tempRoot,
        registerInProfile: false,
        customModulesSource: { 'connectors/selfbuilt-req.mjs': tamperedSource }
      }),
      /SHA-256 mismatch/
    );

    // 2. Embedded secret leak in custom module source (even with valid matching SHA-256!)
    const leakySource = `const leaked = "glpat-supersecret123456789";\n` + cleanSource;
    const leakyManifest = buildEnterpriseManifest(leakySource);
    const leakyReport = await runIndependentAdapterValidator({
      manifest: leakyManifest,
      customModulesSource: { 'connectors/selfbuilt-req.mjs': leakySource }
    });
    assert.equal(leakyReport.passed, false);
    assert.ok(leakyReport.cases.some(c => c.caseId === 'gate:zero-secret' && !c.passed));

    assert.throws(
      () => packageEnterpriseAdapterPlugin({
        manifest: leakyManifest,
        approvedDigest: leakyReport.manifestDigest,
        approvedBy: 'maintainer-alice',
        approvedAt: '2026-12-25T10:00:00.000Z',
        adaptersRootDir: tempRoot,
        registerInProfile: false,
        customModulesSource: { 'connectors/selfbuilt-req.mjs': leakySource }
      }),
      /Forbidden secret/
    );

    // 3. Mutating / non-read-only custom plugin rejected in isolated subprocess
    const mutatingSource = cleanSource.replace("method: 'POST', readOnly: true", "method: 'DELETE', readOnly: true");
    const mutatingManifest = buildEnterpriseManifest(mutatingSource);
    const mutatingReport = await runIndependentAdapterValidator({
      manifest: mutatingManifest,
      customModulesSource: { 'connectors/selfbuilt-req.mjs': mutatingSource }
    });
    assert.equal(mutatingReport.passed, false);
    assert.ok(mutatingReport.cases.some(c => c.caseId === 'gate:custom-module:selfbuilt-req' && !c.passed && c.detail.includes('Non-read-only')));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('runIndependentAdapterValidator + packageEnterpriseAdapterPlugin compile TypeScript (language: ts) L2 connector/mapper to runnable static ESM', async () => {
  const tsSource = `import type { AdapterPlugin } from '@worknerve/contracts/adapter-sdk';

interface RawPortalTicket {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly state?: 'DONE' | 'IN_PROGRESS';
}

type PortalPriority = 'normal' | 'high';

function normalizeTicketTitle<T extends RawPortalTicket>(raw: T, _prio: PortalPriority): string {
  return raw.title.trim();
}

export function createTsPortalPlugin(): AdapterPlugin {
  const pluginId = 'enterprise.acme.ts-portal' as const;
  return {
    manifest: {
      pluginId,
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: '1.0.0-draft',
      readOnly: true,
      supportedAuthModes: ['browser-session'],
      operations: [
        { key: 'ts.portal.query', method: 'POST', readOnly: true, description: 'Read-only TS portal query' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'requirements',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: '1',
          operationKeys: ['ts.portal.query']
        }
      ],
      mapperVersion: '1.0.0'
    },
    connector: {
      async check(_ctx, port) {
        const res = await port.read('ts.portal.query', { page: 1 }, new AbortController().signal);
        return res.ok ? { ok: true, value: { status: 'ok', serverVersion: 'ts-portal-1.0' } } : res;
      },
      async readPage(ctx, req, port) {
        const res = await port.read('ts.portal.query', req.query ?? {}, ctx.signal);
        if (!res.ok) return res;
        const rows = (res.value as { items?: RawPortalTicket[] })?.items ?? [];
        return {
          ok: true,
          value: {
            observations: rows.map((row: RawPortalTicket) => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'ts.requirement',
                externalId: row.id
              },
              record: row,
              observedAt: ctx.observedAt
            })),
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const diagnostics = [];
        for (const obs of input.observations) {
          const rec = obs.record as Partial<RawPortalTicket> | null;
          if (!rec || typeof rec.code !== 'string' || typeof rec.title !== 'string' || !rec.title.trim()) {
            diagnostics.push({ code: 'invalid-ts-record', message: 'Invalid TS portal record', groupKey: 'ts-portal' });
            continue;
          }
          requirements.push({
            kind: 'work.requirement' as const,
            id: String(rec.id || rec.code),
            displayId: rec.code,
            title: normalizeTicketTitle(rec as RawPortalTicket, 'high'),
            state: {
              completion: rec.state === 'DONE' ? ('complete' as const) : ('not-complete' as const),
              sourceState: rec.state ?? 'IN_PROGRESS'
            },
            source: obs.source,
            evidenceRefs: ['ts-portal-mapper'],
            groupKey: 'ts-portal'
          });
        }
        return { requirements, diagnostics };
      }
    }
  };
}
`;

  const tsEntry = 'connectors/selfbuilt-ts.ts';
  const tsManifest = {
    formatVersion: '1',
    packageId: 'enterprise.acme.ts-l2',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: '1.0.0-draft',
    plugins: [{ pluginId: 'enterprise.acme.ts-portal', pluginVersion: '1.0.0' }],
    customModules: [
      {
        moduleId: 'selfbuilt-ts',
        pluginId: 'enterprise.acme.ts-portal',
        entry: tsEntry,
        exportName: 'createTsPortalPlugin',
        sha256: sha256Digest(tsSource),
        language: 'ts',
        description: 'TypeScript L2 connector & mapper compiled via Node stripTypeScriptTypes',
        groupKey: 'ts-portal'
      }
    ],
    topology: [
      {
        instanceId: 'ts-portal-main',
        sourceInstanceId: 'ts-portal-main',
        pluginId: 'enterprise.acme.ts-portal',
        pluginVersion: '1.0.0',
        label: 'ACME TypeScript Portal',
        authMode: 'browser-session',
        allowedHosts: ['127.0.0.1:8080'],
        allowedOperations: ['ts.portal.query'],
        scopeConfig: { baseUrl: 'http://127.0.0.1:8080' }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [
      { fixtureId: 'ts-pos-1', description: 'Valid TS requirement', kind: 'positive', groupKey: 'ts-portal' },
      { fixtureId: 'ts-neg-1', description: 'Invalid TS record', kind: 'counterexample', groupKey: 'ts-portal' }
    ],
    evidenceRefs: ['ts-l2-evidence']
  };

  const tempRoot = mkdtempSync(join(tmpdir(), 'worknerve-l2-ts-'));
  try {
    const report = await runIndependentAdapterValidator({
      manifest: tsManifest,
      customModulesSource: { [tsEntry]: tsSource },
      holdoutCases: [
        {
          caseId: 'ts-pos-record',
          kind: 'positive',
          groupKey: 'ts-portal',
          pluginId: 'enterprise.acme.ts-portal',
          input: { id: 'TS-1', code: 'PAY-2026-99', title: 'TS Compiled Settlement', state: 'DONE' },
          expectedMinItems: 1
        },
        {
          caseId: 'ts-neg-record',
          kind: 'counterexample',
          groupKey: 'ts-portal',
          pluginId: 'enterprise.acme.ts-portal',
          input: { id: 'TS-BAD', code: 999, title: '' },
          expectReject: true
        }
      ]
    });

    assert.equal(report.passed, true, `Expected TS L2 validator pass, got: ${JSON.stringify(report.cases)}`);
    assert.equal(report.failedCases, 0);
    assert.equal(report.totalCases, 5); // 3 gates + 2 holdout cases

    const packaged = packageEnterpriseAdapterPlugin({
      manifest: tsManifest,
      approvedDigest: report.manifestDigest,
      approvedBy: 'maintainer-alice',
      approvedAt: '2026-12-25T10:15:00.000Z',
      adaptersRootDir: tempRoot,
      registerInProfile: false,
      customModulesSource: { [tsEntry]: tsSource },
      validationReport: report
    });

    const compiledPath = join(packaged.pluginDir, 'connectors', 'selfbuilt-ts.mjs');
    assert.ok(existsSync(compiledPath), 'Expected compiled connectors/selfbuilt-ts.mjs');
    const compiledText = readFileSync(compiledPath, 'utf8');
    assert.ok(!compiledText.includes('interface RawPortalTicket'), 'TS interfaces must be stripped from compiled .mjs');
    assert.ok(!compiledText.includes('import type'), 'TS import type must be stripped from compiled .mjs');

    const indexSource = readFileSync(join(packaged.pluginDir, 'index.mjs'), 'utf8');
    assert.ok(indexSource.includes('./connectors/selfbuilt-ts.mjs'));

    // Execute generated index.mjs in plain Node ESM to prove zero SyntaxError and working mapper!
    const registeredPlugins = [];
    const generatedMod = await import(pathToFileURL(join(packaged.pluginDir, 'index.mjs')).href);
    await generatedMod.apply({
      worknerveEnterprise: {
        async registerCustomPlugin(plugin) {
          registeredPlugins.push(plugin);
        },
        async registerAdapterPlugin() {}
      }
    });
    assert.equal(registeredPlugins.length, 1);
    const mapped = registeredPlugins[0].mapper.map({
      observations: [{
        source: { sourceInstanceId: 'ts-portal-main', resourceType: 'ts.requirement', externalId: 'TS-1' },
        record: { id: 'TS-1', code: 'PAY-2026-99', title: 'TS Compiled Settlement', state: 'DONE' }
      }],
      observedAt: '2026-12-25T10:15:00.000Z',
      sourceInstanceId: 'ts-portal-main',
      ruleSetRef: 'r1',
      semanticVersionRef: 's1'
    });
    assert.equal(mapped.requirements.length, 1);
    assert.equal(mapped.requirements[0].displayId, 'PAY-2026-99');
    assert.equal(mapped.requirements[0].state.completion, 'complete');
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('dsh-workshop-plugin activates cleanly with package metadata', async () => {
  let activatedOpts;
  await applyWorkshopPlugin({
    worknerveEnterprise: {
      activateWorkshop(_ctx, opts) {
        activatedOpts = opts;
      }
    }
  });
  assert.equal(workshopPluginName, '@worknerve/dsh-workshop-plugin');
  assert.ok(activatedOpts);
  assert.equal(activatedOpts.pluginName, '@worknerve/dsh-workshop-plugin');
  assert.ok(typeof activatedOpts.packageRootDir === 'string' && activatedOpts.packageRootDir.length > 0);
});
