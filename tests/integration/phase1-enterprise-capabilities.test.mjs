import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createSign, generateKeyPairSync } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { resolveBrowserProfileDir } from '../../packages/dsh-plugin/src/backend/enterprise-runtime/auth-b-login.ts';
import {
  createReachabilityChecker,
  defaultFsOps,
  defaultPathOps,
  TLS_UNTRUSTED_CA_REASON
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/local-auth-detector.ts';
import {
  BUNDLED_WORKNERVE_SKILLS,
  checkAdapterSdkCompatibility,
  classifySourceNetworkError,
  createEnterpriseRuntimeHost,
  discoverBundledSkills
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/runtime-host.ts';
import { installWorkbenchWithEnterprise } from '../../packages/dsh-plugin/src/backend/host.ts';
import { parsePersonalLayerIntent } from '../../packages/dsh-plugin/src/backend/personal-layer-parser.ts';
import {
  buildWorkshopWorkspacePromptContext,
  mutateWorkshopWorkflowState,
  readWorkshopWorkflowState,
  reconcileWorkshopWorkflowState,
  syncAdapterSourcesToWorkspace,
  WORKSHOP_MARKER_FILE,
  WORKSHOP_WORKFLOW_DIR,
  WORKSHOP_WORKFLOW_FILE,
  WORKSHOP_WORKFLOW_SCHEMA_VERSION,
  writeWorkshopWorkflowState
} from '../../packages/dsh-plugin/src/backend/workshop-plugin/workshop-workspace-scope.ts';

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function listenServer(server) {
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({ port: addr.port, host: `127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(resolvePromise => {
    try {
      server.closeAllConnections?.();
      server.close(() => resolvePromise());
    } catch {
      resolvePromise();
    }
  });
}

/**
 * Pure Node.js ephemeral self-signed ECDSA P-256 X.509 certificate generator.
 * Zero external openssl dependency and zero hardcoded key material in repo.
 */
function createEphemeralSelfSignedCert() {
  const derLen = len => {
    if (len < 0x80) return Buffer.from([len]);
    const bytes = [];
    let n = len;
    while (n > 0) {
      bytes.unshift(n & 0xff);
      n >>= 8;
    }
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  };
  const derTag = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
  const seq = (...parts) => derTag(0x30, Buffer.concat(parts));
  const set = (...parts) => derTag(0x31, Buffer.concat(parts));
  const oid = bytes => derTag(0x06, Buffer.from(bytes));
  const intBuf = buf => {
    let b = Buffer.from(buf);
    while (b.length > 1 && b[0] === 0 && (b[1] & 0x80) === 0) b = b.subarray(1);
    if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
    return derTag(0x02, b);
  };
  const bitStr = buf => derTag(0x03, Buffer.concat([Buffer.from([0]), buf]));
  const utcTime = str => derTag(0x17, Buffer.from(str, 'ascii'));
  const utf8 = str => derTag(0x0c, Buffer.from(str, 'utf8'));

  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const ecdsaSha256Alg = seq(oid([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]));
  const cnName = seq(set(seq(oid([0x55, 0x04, 0x03]), utf8('127.0.0.1'))));
  const tbs = seq(
    intBuf(Buffer.from([0x01, 0x02, 0x03, 0x04])),
    ecdsaSha256Alg,
    cnName,
    seq(utcTime('250101000000Z'), utcTime('350101000000Z')),
    cnName,
    spki
  );
  const signer = createSign('sha256');
  signer.update(tbs);
  const signature = signer.sign(privateKey);
  const certDer = seq(tbs, ecdsaSha256Alg, bitStr(signature));
  const certPem = `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').replace(/.{1,64}/g, '$&\n')}-----END CERTIFICATE-----\n`;
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: certPem
  };
}

function createMockCordisCtx() {
  const routes = new Map();
  const globalTools = new Map();
  const disposers = [];
  const provided = new Map();
  const ctx = {
    tools: {
      register: def => {
        globalTools.set(def.name, def);
        return () => globalTools.delete(def.name);
      }
    },
    webServer: {
      register: route => {
        routes.set(route.path, route);
        return () => routes.delete(route.path);
      }
    },
    connection: {
      admit: () => ({ peer: { principal: { kind: 'owner' } } }),
      authentication: { verify: () => true }
    },
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') disposers.push(d);
    },
    provide(key, val) {
      provided.set(key, val);
    },
    get(key) {
      return provided.get(key);
    },
    _routes: routes,
    _disposeAll() {
      for (const d of disposers.splice(0)) {
        try { d(); } catch {}
      }
    }
  };
  return ctx;
}

async function callRoute(ctx, pathWithQuery, method = 'GET', body, opts = {}) {
  const pathname = pathWithQuery.split('?')[0];
  const route = ctx._routes.get(pathname);
  assert.ok(route, `Expected route ${pathname} to be registered`);
  const headers = {
    host: '127.0.0.1:8787',
    ...(opts.skipCsrf ? {} : { 'x-worknerve-owner-action': '1', 'x-worknerve-control': '1' }),
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...(opts.headers ?? {})
  };
  const req = {
    method,
    url: pathWithQuery,
    headers,
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) {
        yield Buffer.from(JSON.stringify(body), 'utf8');
      }
    }
  };
  let status = 200;
  let raw = '';
  const res = {
    destroyed: false,
    writeHead(code) {
      status = code;
    },
    end(chunk = '') {
      raw += String(chunk);
    }
  };
  await route.handler(req, res);
  return { status, body: raw ? JSON.parse(raw) : {} };
}

function makePortalManifest(overrides = {}) {
  const baseUrl = overrides.baseUrl ?? 'http://127.0.0.1:18080';
  const host = new URL(baseUrl).host;
  return {
    formatVersion: '1',
    packageId: overrides.packageId ?? 'enterprise.acme.phase1',
    packageVersion: overrides.packageVersion ?? '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: overrides.sdkVersion ?? ADAPTER_SDK_VERSION,
    plugins: overrides.plugins ?? [{ pluginId: 'enterprise.mock-portal', pluginVersion: '1.0.0' }],
    topology: overrides.topology ?? [
      {
        instanceId: 'portal-main',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: 'Acme 需求门户',
        authMode: 'token',
        allowedHosts: [host],
        allowedOperations: ['portal.req.list', 'portal.builds.list'],
        scopeConfig: { baseUrl }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [
      {
        standardId: 'acme.git.commit',
        version: '1',
        category: 'git-commit',
        title: '提交需关联需求号',
        summary: 'Commit 携带 REQ-ID',
        rules: ['feat(REQ-<id>): <summary>']
      }
    ],
    authorities: [
      {
        authorityId: 'auth-portal',
        version: '1',
        sourceInstanceId: (overrides.topology?.[0]?.sourceInstanceId) ?? 'portal-main',
        entityKind: 'work.requirement',
        authoritativeFields: ['title', 'state'],
        groupKey: 'portal-req',
        evidenceRefs: ['phase1-test']
      }
    ],
    consumptionHints: [],
    layers: [],
    fixtures: [],
    evidenceRefs: ['phase1-test']
  };
}

function createMockPortalPlugin(dataProvider) {
  return {
    manifest: {
      pluginId: 'enterprise.mock-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token', 'browser-session', 'public'],
      operations: [
        { key: 'portal.req.list', method: 'GET', readOnly: true, description: 'List requirements' },
        { key: 'portal.builds.list', method: 'GET', readOnly: true, description: 'List builds' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'mock/1',
          operationKeys: ['portal.req.list']
        },
        {
          key: 'deployments.read',
          streamKey: 'builds',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'mock/1',
          operationKeys: ['portal.builds.list']
        }
      ],
      mapperVersion: 'mock-phase1/1'
    },
    connector: {
      async check(ctx, port) {
        const res = await port.read('portal.req.list', {}, ctx.signal);
        return res.ok ? { ok: true, value: { status: 'ok', serverVersion: 'mock-1.0' } } : res;
      },
      async readPage(ctx, req, port) {
        const op = req.capabilityKey === 'deployments.read' ? 'portal.builds.list' : 'portal.req.list';
        const res = await port.read(op, { cursor: req.checkpoint ?? null }, ctx.signal);
        if (!res.ok) return res;
        const payload = res.value?.data ?? res.value;
        const items = Array.isArray(payload?.items) ? payload.items : dataProvider(op, ctx.sourceInstanceId);
        return {
          ok: true,
          value: {
            observations: items.map(item => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: item._kind === 'build' ? 'jenkins.build' : 'requirement',
                externalId: item.id
              },
              record: item
            })),
            candidateCheckpoint: 'cp-1',
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const deliveryRecords = [];
        for (const obs of input.observations) {
          const r = obs.record;
          if (r._kind === 'build') {
            deliveryRecords.push({
              kind: 'delivery.build',
              id: r.id,
              jobName: r.jobName,
              status: r.status,
              observedAt: r.observedAt,
              source: obs.source,
              evidenceRefs: [`ev-${r.id}`],
              groupKey: 'portal-build'
            });
          } else {
            requirements.push({
              kind: 'work.requirement',
              id: r.id,
              displayId: r.displayId,
              title: r.title,
              state: r.state ?? { completion: 'not-complete', phase: 'in-progress' },
              ...(r.plannedDate ? { plannedDate: r.plannedDate } : {}),
              ...(r.ownerRef ? { ownerRef: r.ownerRef } : {}),
              source: obs.source,
              evidenceRefs: [`ev-${r.id}`],
              groupKey: 'portal-req'
            });
          }
        }
        return { requirements, deliveryRecords };
      }
    }
  };
}

// ============================================================================
// Test 1: Repo-First Git Publishing Scaffold
// ============================================================================

test('Phase-1 Test 1: Repo-First Git Publishing Scaffold emits clean repo files, preserves publishConfig/private:false, and refuses secrets', t => {
  const root = makeTempDir('wn-p1-t1-scaffold-');
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const repoDir = join(root, 'acme-adapter');
  const manifest = makePortalManifest({ packageId: 'enterprise.acme.payments', packageVersion: '1.0.0' });
  const connectorCode = `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk';\nexport const sdk = ADAPTER_SDK_VERSION;\n`;

  syncAdapterSourcesToWorkspace(repoDir, manifest, {
    'connectors/acme-portal.ts': connectorCode
  });

  // Emits .gitignore, README.md, package.json, manifest.json, marker, connectors/*
  const gitignore = readFileSync(join(repoDir, '.gitignore'), 'utf8');
  assert.match(gitignore, /\.worknerve\//);
  assert.match(gitignore, /\*\.sqlite\*/);
  assert.match(gitignore, /\.env\*/);
  assert.match(gitignore, /node_modules\//);

  const readme = readFileSync(join(repoDir, 'README.md'), 'utf8');
  assert.match(readme, /@worknerve-enterprise\/acme-payments/);
  assert.match(readme, /npm run check:manifest/);
  assert.match(readme, /publishConfig/);

  const pkg = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@worknerve-enterprise/acme-payments');
  assert.equal(pkg.version, '1.0.0');
  assert.equal(pkg.private, true);
  assert.equal(pkg.worknerveAdapter, true);
  assert.equal(pkg.worknerveSdkRange, '^1.0.0');
  assert.ok(pkg.files.includes('manifest.json'));
  assert.ok(pkg.files.includes(WORKSHOP_MARKER_FILE));
  assert.ok(pkg.files.includes('connectors'));
  assert.ok(pkg.files.includes('README.md'));
  assert.equal(typeof pkg.scripts['check:manifest'], 'string');

  // Execute generated zero-dependency check:manifest script in the scaffolded repo
  const checkOut = execSync(pkg.scripts['check:manifest'], { cwd: repoDir, encoding: 'utf8', windowsHide: true });
  assert.match(checkOut, /manifest\.json OK \(enterprise\.acme\.payments@1\.0\.0\)/);

  // Preserve user publishConfig, private: false, custom files/scripts, and custom README on re-sync
  const customPkg = {
    ...pkg,
    private: false,
    worknerveSdkRange: '~1.0.0',
    publishConfig: { registry: 'https://npm.corp.internal/', access: 'restricted' },
    files: [...pkg.files, 'docs'],
    scripts: { ...pkg.scripts, lint: 'echo ok' }
  };
  writeFileSync(join(repoDir, 'package.json'), JSON.stringify(customPkg, null, 2) + '\n', 'utf8');
  writeFileSync(join(repoDir, 'README.md'), '# Custom Team Adapter README\n', 'utf8');

  const manifestV11 = makePortalManifest({ packageId: 'enterprise.acme.payments', packageVersion: '1.1.0' });
  syncAdapterSourcesToWorkspace(repoDir, manifestV11);

  const pkgAfter = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8'));
  assert.equal(pkgAfter.version, '1.1.0');
  assert.equal(pkgAfter.private, false, 'private: false must be preserved');
  assert.deepEqual(pkgAfter.publishConfig, { registry: 'https://npm.corp.internal/', access: 'restricted' });
  assert.equal(pkgAfter.worknerveSdkRange, '~1.0.0');
  assert.ok(pkgAfter.files.includes('docs'));
  assert.equal(pkgAfter.scripts.lint, 'echo ok');
  assert.equal(readFileSync(join(repoDir, 'README.md'), 'utf8'), '# Custom Team Adapter README\n');

  // Refuses inline secrets in manifest, package.json, and connector source
  const leakyManifest = makePortalManifest({
    topology: [
      {
        instanceId: 'bad-src',
        sourceInstanceId: 'bad-src',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: 'Leaky',
        authMode: 'token',
        allowedHosts: ['portal.corp.internal'],
        allowedOperations: ['portal.req.list'],
        scopeConfig: { apiToken: 'glpat-abcdefghijklmnopqrstuv' }
      }
    ]
  });
  assert.throws(() => syncAdapterSourcesToWorkspace(repoDir, leakyManifest), /secret/i);

  assert.throws(
    () =>
      syncAdapterSourcesToWorkspace(repoDir, manifestV11, {
        'connectors/bad.ts': 'export const pat = "glpat-abcdefghijklmnopqrstuv";\n'
      }),
    /secret/i
  );

  writeFileSync(
    join(repoDir, 'package.json'),
    JSON.stringify({ ...pkgAfter, publishConfig: { registry: 'https://user:pass@npm.corp.internal/' } }, null, 2),
    'utf8'
  );
  assert.throws(() => syncAdapterSourcesToWorkspace(repoDir, manifestV11), /secret/i);
});

// ============================================================================
// Test 2: SDK Compatibility Gate & Pull-from-Source
// ============================================================================

test('Phase-1 Test 2: checkAdapterSdkCompatibility & POST /install-from-source stage/approve/upgrade with preservedSourceIds, ^2.0.0 reject, CSRF guard', async t => {
  // 1) Pure SDK SemVer compatibility checks
  assert.equal(checkAdapterSdkCompatibility('^1.0.0', '1.0.0').compatible, true);
  assert.equal(checkAdapterSdkCompatibility('^1.0.0', '1.4.2').compatible, true);
  assert.equal(checkAdapterSdkCompatibility('^1.0.0', '2.0.0').compatible, false);

  assert.equal(checkAdapterSdkCompatibility('~1.0.0', '1.0.5').compatible, true);
  assert.equal(checkAdapterSdkCompatibility('~1.0.0', '1.1.0').compatible, false);

  assert.equal(checkAdapterSdkCompatibility('>=1.0.0', '1.0.0').compatible, true);
  assert.equal(checkAdapterSdkCompatibility('>=1.0.0', '2.3.0').compatible, true);
  assert.equal(checkAdapterSdkCompatibility('>=1.0.0', '0.9.9').compatible, false);

  const rejectV2 = checkAdapterSdkCompatibility('^2.0.0');
  assert.equal(rejectV2.compatible, false);
  assert.equal(rejectV2.requiredRange, '^2.0.0');
  assert.match(rejectV2.reason ?? '', /\^2\.0\.0/);

  // 2) End-to-end HTTP POST /__worknerve_enterprise/install-from-source on local directories
  const root = makeTempDir('wn-p1-t2-pull-');
  const dataDir = join(root, 'data');
  const srcV10Dir = join(root, 'adapter-v1-0');
  const srcV11Dir = join(root, 'adapter-v1-1');
  const srcV20Dir = join(root, 'adapter-v2-0');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(srcV10Dir, { recursive: true });
  mkdirSync(srcV11Dir, { recursive: true });
  mkdirSync(srcV20Dir, { recursive: true });

  const ctx = createMockCordisCtx();
  t.after(() => {
    ctx._disposeAll();
    rmSync(root, { recursive: true, force: true });
  });

  const manifestV10 = makePortalManifest({
    packageId: 'enterprise.acme.pull',
    packageVersion: '1.0.0',
    topology: [
      {
        instanceId: 'gitlab-main',
        sourceInstanceId: 'gitlab-main',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: 'GitLab Main',
        authMode: 'token',
        allowedHosts: ['127.0.0.1:18080'],
        allowedOperations: ['portal.req.list'],
        scopeConfig: { baseUrl: 'http://127.0.0.1:18080' }
      }
    ]
  });
  const manifestV11 = makePortalManifest({
    packageId: 'enterprise.acme.pull',
    packageVersion: '1.1.0',
    topology: [
      manifestV10.topology[0],
      {
        instanceId: 'jenkins-sit',
        sourceInstanceId: 'jenkins-sit',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: 'Jenkins SIT',
        authMode: 'token',
        allowedHosts: ['127.0.0.1:18081'],
        allowedOperations: ['portal.builds.list'],
        scopeConfig: { baseUrl: 'http://127.0.0.1:18081' }
      }
    ]
  });

  writeFileSync(join(srcV10Dir, 'manifest.json'), JSON.stringify(manifestV10, null, 2), 'utf8');
  writeFileSync(join(srcV10Dir, 'package.json'), JSON.stringify({ name: '@worknerve-enterprise/acme-pull', version: '1.0.0', worknerveSdkRange: '^1.0.0' }), 'utf8');
  writeFileSync(join(srcV11Dir, 'manifest.json'), JSON.stringify(manifestV11, null, 2), 'utf8');
  writeFileSync(join(srcV11Dir, 'package.json'), JSON.stringify({ name: '@worknerve-enterprise/acme-pull', version: '1.1.0', worknerveSdkRange: '^1.0.0' }), 'utf8');
  writeFileSync(join(srcV20Dir, 'manifest.json'), JSON.stringify(manifestV11, null, 2), 'utf8');
  writeFileSync(join(srcV20Dir, 'package.json'), JSON.stringify({ name: '@worknerve-enterprise/acme-pull', version: '2.0.0', worknerveSdkRange: '^2.0.0' }), 'utf8');

  const host = createEnterpriseRuntimeHost({
    businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
    defaultSubject: 'member-1',
    llmMode: 'live',
    role: 'workbench',
    plugins: [createMockPortalPlugin(() => [])]
  });
  await host.applyWithService(ctx, { suppressReadyLog: true });

  // Reject missing CSRF header (403)
  const noCsrf = await callRoute(
    ctx,
    '/__worknerve_enterprise/install-from-source',
    'POST',
    { source: srcV10Dir, kind: 'local-dir' },
    { skipCsrf: true }
  );
  assert.equal(noCsrf.status, 403);
  assert.equal(noCsrf.body.code, 'forbidden');

  // Stage v1.0.0 from local-dir
  const stageV10 = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: srcV10Dir,
    kind: 'local-dir'
  });
  assert.equal(stageV10.status, 200);
  assert.equal(stageV10.body.ok, true);
  assert.equal(stageV10.body.staged, true);
  assert.equal(stageV10.body.sdkCheck.compatible, true);
  assert.deepEqual(stageV10.body.newSourceIds, ['gitlab-main']);

  // Approve v1.0.0
  const approveV10 = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: srcV10Dir,
    kind: 'local-dir',
    approve: true,
    expectedDigest: stageV10.body.digest,
    approvedBy: 'owner-li'
  });
  assert.equal(approveV10.status, 200);
  assert.equal(approveV10.body.installed, true);
  assert.equal(approveV10.body.packageVersion, '1.0.0');

  // Connect personal credential for gitlab-main before upgrading v1.0 -> v1.1
  const connRes = await callRoute(ctx, '/__worknerve_enterprise/connect-source', 'POST', {
    sourceInstanceId: 'gitlab-main',
    method: 'token',
    secret: 'tok-local-gitlab-1',
    autoSync: false
  });
  assert.equal(connRes.status, 200);

  // Stage & approve v1.1.0 -> preserves gitlab-main credential in preservedSourceIds!
  const stageV11 = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: srcV11Dir,
    kind: 'local-dir'
  });
  assert.equal(stageV11.status, 200);
  assert.equal(stageV11.body.staged, true);
  assert.deepEqual(stageV11.body.preservedSourceIds, ['gitlab-main']);
  assert.deepEqual(stageV11.body.newSourceIds, ['jenkins-sit']);

  const approveV11 = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: srcV11Dir,
    kind: 'local-dir',
    approve: true,
    expectedDigest: stageV11.body.digest,
    approvedBy: 'owner-li'
  });
  assert.equal(approveV11.status, 200);
  assert.equal(approveV11.body.installed, true);
  assert.equal(approveV11.body.packageVersion, '1.1.0');
  assert.deepEqual(approveV11.body.preservedSourceIds, ['gitlab-main']);
  assert.deepEqual(approveV11.body.newSourceIds, ['jenkins-sit']);

  // Incompatible ^2.0.0: stage flags sdkCheck.compatible === false, approve is rejected with 400 incompatible-sdk
  const stageV20 = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: srcV20Dir,
    kind: 'local-dir'
  });
  assert.equal(stageV20.status, 200);
  assert.equal(stageV20.body.sdkCheck.compatible, false);

  const rejectApproveV20 = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: srcV20Dir,
    kind: 'local-dir',
    approve: true,
    expectedDigest: stageV20.body.digest,
    approvedBy: 'owner-li'
  });
  assert.equal(rejectApproveV20.status, 400);
  assert.equal(rejectApproveV20.body.ok, false);
  assert.equal(rejectApproveV20.body.error.code, 'incompatible-sdk');
});

// ============================================================================
// Test 3: Everyday Personal Custom Layers WITHOUT Workshop Plugin
// ============================================================================

test('Phase-1 Test 3: Everyday Personal Custom Layers work WITHOUT Workshop plugin (ZH/EN parser zero raw-prompt echo, preview/save/list/delete, 403 when revoked)', async t => {
  // 1) ZH & EN natural language intent parser -> structured filter summary with zero raw-prompt echo
  const zhPrompt = '请帮我新建一个只看 Jenkins 构建失败异常的个人图层';
  const zhParsed = parsePersonalLayerIntent(zhPrompt, {
    sourceLabels: [{ id: 'jenkins-sit', label: 'Jenkins SIT', pluginId: 'public.jenkins' }]
  });
  assert.ok(zhParsed && zhParsed.action === 'create');
  assert.deepEqual(zhParsed.spec.filter.sourceInstanceIds, ['jenkins-sit']);
  assert.deepEqual(zhParsed.spec.filter.deliveryStatuses, ['failed']);
  assert.match(zhParsed.spec.description, /^筛选条件：/);
  assert.notEqual(zhParsed.spec.description, zhPrompt);
  assert.equal(zhParsed.spec.description.includes('请帮我新建'), false, 'must not echo raw ZH prompt');

  const enPrompt = 'Please create a personal layer for failed Jenkins builds';
  const enParsed = parsePersonalLayerIntent(enPrompt, {
    sourceLabels: [{ id: 'jenkins-sit', label: 'Jenkins SIT', pluginId: 'public.jenkins' }]
  });
  assert.ok(enParsed && enParsed.action === 'create');
  assert.deepEqual(enParsed.spec.filter.deliveryStatuses, ['failed']);
  assert.match(enParsed.spec.description, /^Filter: /);
  assert.notEqual(enParsed.spec.description, enPrompt);
  assert.equal(enParsed.spec.description.includes('Please create a personal layer'), false, 'must not echo raw EN prompt');

  // Ordinary Q&A must return null
  assert.equal(parsePersonalLayerIntent('怎么查看当前有哪些图层？'), null);

  // 2) HTTP GET/POST /__worknerve_enterprise/personal-layers WITHOUT Workshop plugin activated
  const root = makeTempDir('wn-p1-t3-layers-');
  const dataDir = join(root, 'data');
  const pkgDir = join(root, 'pkg');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(pkgDir, { recursive: true });

  const server = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url?.includes('builds')) {
      res.end(JSON.stringify({
        items: [
          { _kind: 'build', id: 'bld-fail-1', jobName: 'pay-sit', status: 'failed', observedAt: '2026-12-26T06:00:00Z' },
          { _kind: 'build', id: 'bld-ok-2', jobName: 'pay-sit', status: 'succeeded', observedAt: '2026-12-26T06:05:00Z' }
        ]
      }));
      return;
    }
    res.end(JSON.stringify({
      items: [
        { _kind: 'req', id: 'req-1', displayId: 'REQ-101', title: '支付限额改造', ownerRef: '李明', plannedDate: '2026-12-30' }
      ]
    }));
  });
  const srv = await listenServer(server);
  const ctx = createMockCordisCtx();
  t.after(async () => {
    ctx._disposeAll();
    await closeServer(server);
    rmSync(root, { recursive: true, force: true });
  });

  const manifest = makePortalManifest({ baseUrl: `http://${srv.host}`, packageId: 'enterprise.acme.layers' });
  writeFileSync(join(pkgDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const host = createEnterpriseRuntimeHost({
    businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
    defaultSubject: 'everyday-user',
    llmMode: 'live',
    role: 'workbench',
    endpointsConfig: {
      'portal-main::portal.req.list': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/reqs' },
      'portal-main::portal.builds.list': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/builds' }
    },
    plugins: [createMockPortalPlugin(() => [])]
  });
  const { bridge } = await host.applyWithService(ctx, { suppressReadyLog: true });

  // Verify Workshop plugin is NOT active
  const caps = await callRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.equal(caps.status, 200);
  assert.equal(caps.body.workshopPluginActive, false);

  // Install adapter, connect token, sync data
  const stg = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', { source: pkgDir, kind: 'local-dir' });
  await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir', approve: true, expectedDigest: stg.body.digest, approvedBy: 'owner-li'
  });
  await callRoute(ctx, '/__worknerve_enterprise/connect-source', 'POST', {
    sourceInstanceId: 'portal-main', method: 'token', secret: 'tok-everyday', autoSync: false
  });
  await bridge.triggerSync('everyday-user', { force: true });

  const layerSpec = {
    layerId: 'personal-failed-builds',
    version: '1',
    title: '失败构建关注',
    description: '筛选条件：构建失败',
    presentation: 'timeline-track',
    defaultVisible: true,
    order: 80,
    groupKey: 'personal-layer',
    filter: { deliveryStatuses: ['failed'] }
  };

  // Preview
  const prevRes = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'POST', {
    action: 'preview',
    spec: layerSpec
  });
  assert.equal(prevRes.status, 200);
  assert.equal(prevRes.body.ok, true);
  assert.equal(prevRes.body.action, 'preview');
  assert.equal(prevRes.body.hitCount, 1);

  // Save
  const saveRes = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'POST', {
    action: 'save',
    spec: layerSpec
  });
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.body.saved, true);
  assert.equal(saveRes.body.layer.layerId, 'personal-failed-builds');
  assert.equal(saveRes.body.hitCount, 1);

  // List
  const listRes = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'GET');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.layers.length, 1);
  assert.equal(listRes.body.layers[0].layerId, 'personal-failed-builds');

  // Delete
  const delRes = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'POST', {
    action: 'delete',
    layerId: 'personal-failed-builds'
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.body.deleted, true);

  const listAfterDel = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'GET');
  assert.equal(listAfterDel.body.layers.length, 0);

  // Revoke subject -> GET and POST fail closed with 403
  bridge.revokeSubject('everyday-user');
  const revokedGet = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'GET');
  assert.equal(revokedGet.status, 403);
  assert.equal(revokedGet.body.error.code, 'revoked');

  const revokedPost = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'POST', {
    action: 'save',
    spec: layerSpec
  });
  assert.equal(revokedPost.status, 403);
  assert.equal(revokedPost.body.error.code, 'revoked');
});

// ============================================================================
// Test 4: Intranet TLS/Self-Signed CA Diagnostics & Network Recovery
// ============================================================================

test('Phase-1 Test 4: Intranet TLS self-signed CA diagnostics (real HTTPS server), DNS/timeout/401 classification, and POST /network-recovery', async t => {
  // 1) Pure classification for TLS, DNS, timeout, 401
  const tlsClass = classifySourceNetworkError(
    Object.assign(new Error('fetch failed'), { cause: Object.assign(new Error('self signed certificate'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }) }),
    'gitlab.corp.internal'
  );
  assert.equal(tlsClass.diagnosticKind, 'tls-untrusted-ca');
  assert.equal(tlsClass.failureKind, 'tls');
  assert.match(tlsClass.reason, /NODE_EXTRA_CA_CERTS/);

  const dnsClass = classifySourceNetworkError(
    Object.assign(new Error('getaddrinfo ENOTFOUND gitlab.corp.internal'), { code: 'ENOTFOUND' }),
    'gitlab.corp.internal'
  );
  assert.equal(dnsClass.diagnosticKind, 'dns-failed');

  const timeoutClass = classifySourceNetworkError(
    Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError', code: 'ETIMEDOUT' }),
    'jenkins.corp.internal'
  );
  assert.equal(timeoutClass.diagnosticKind, 'timeout');
  assert.equal(timeoutClass.failureKind, 'timeout');

  const auth401Class = classifySourceNetworkError(
    Object.assign(new Error('HTTP 401 Unauthorized'), { code: 'UNAUTHENTICATED' }),
    'portal.corp.internal'
  );
  assert.equal(auth401Class.diagnosticKind, 'auth-401');

  // 2) Real local self-signed HTTPS server triggers tls-untrusted-ca + NODE_EXTRA_CA_CERTS hint
  const { key, cert } = createEphemeralSelfSignedCert();
  const httpsServer = createHttpsServer({ key, cert }, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  const httpsSrv = await listenServer(httpsServer);
  t.after(() => closeServer(httpsServer));

  const checker = createReachabilityChecker({
    getTopology: () => [
      {
        instanceId: 'tls-portal',
        sourceInstanceId: 'tls-portal',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: 'Intranet TLS Portal',
        authMode: 'token',
        allowedHosts: [httpsSrv.host],
        allowedOperations: ['portal.req.list'],
        scopeConfig: { baseUrl: `https://${httpsSrv.host}` }
      }
    ],
    nowIso: () => '2026-12-26T08:00:00Z'
  });
  const tlsReach = await checker.checkTopologyReachability({ force: true });
  assert.equal(tlsReach['tls-portal'].reachable, false);
  assert.equal(tlsReach['tls-portal'].diagnosticKind, 'tls-untrusted-ca');
  assert.equal(tlsReach['tls-portal'].failureKind, 'tls');
  assert.equal(tlsReach['tls-portal'].reason, TLS_UNTRUSTED_CA_REASON);
  assert.match(tlsReach['tls-portal'].reason ?? '', /NODE_EXTRA_CA_CERTS/);

  // 3) POST /__worknerve_enterprise/network-recovery resets backoff and recovers reachable source
  let simulateOffline = true;
  const flakyServer = createHttpServer((req, res) => {
    if (simulateOffline) {
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ items: [{ _kind: 'req', id: 'req-rec-1', displayId: 'REQ-REC-1', title: 'VPN 恢复同步' }] }));
  });
  const flakySrv = await listenServer(flakyServer);
  const root = makeTempDir('wn-p1-t4-netrec-');
  const dataDir = join(root, 'data');
  const pkgDir = join(root, 'pkg');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(pkgDir, { recursive: true });

  const ctx = createMockCordisCtx();
  t.after(async () => {
    ctx._disposeAll();
    await closeServer(flakyServer);
    rmSync(root, { recursive: true, force: true });
  });

  const manifest = makePortalManifest({ baseUrl: `http://${flakySrv.host}`, packageId: 'enterprise.acme.vpn' });
  writeFileSync(join(pkgDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const host = createEnterpriseRuntimeHost({
    businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
    defaultSubject: 'vpn-user',
    llmMode: 'live',
    role: 'workbench',
    endpointsConfig: {
      'portal-main::portal.req.list': { method: 'GET', baseUrl: `http://${flakySrv.host}`, path: '/reqs' },
      'portal-main::portal.builds.list': { method: 'GET', baseUrl: `http://${flakySrv.host}`, path: '/builds' }
    },
    plugins: [createMockPortalPlugin(() => [])]
  });
  const { bridge } = await host.applyWithService(ctx, { suppressReadyLog: true });

  const stg = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', { source: pkgDir, kind: 'local-dir' });
  await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir', approve: true, expectedDigest: stg.body.digest, approvedBy: 'owner-li'
  });
  await callRoute(ctx, '/__worknerve_enterprise/connect-source', 'POST', {
    sourceInstanceId: 'portal-main', method: 'token', secret: 'tok-vpn', autoSync: false
  });

  // While offline: reachability fails and sync enters failure/backoff state
  const offlineReach = await callRoute(ctx, '/__worknerve_enterprise/reachability?fresh=1', 'GET');
  assert.equal(offlineReach.status, 200);
  assert.equal(offlineReach.body.reachability['portal-main'].reachable, false);
  await bridge.triggerSync('vpn-user', { force: true });

  const capsOffline = await callRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.ok((capsOffline.body.sourceSyncStates['portal-main']?.consecutiveFailures ?? 0) >= 1);

  // Restore network connectivity and invoke POST /__worknerve_enterprise/network-recovery
  simulateOffline = false;
  const recRes = await callRoute(ctx, '/__worknerve_enterprise/network-recovery', 'POST', {});
  assert.equal(recRes.status, 200);
  assert.equal(recRes.body.ok, true);
  assert.equal(recRes.body.reachability['portal-main'].reachable, true);
  assert.deepEqual(recRes.body.recoveredSourceIds, ['portal-main']);

  // Backoff has been reset
  const capsRecovered = await callRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.equal(capsRecovered.body.sourceSyncStates['portal-main']?.inBackoff ?? false, false);
});

// ============================================================================
// Test 5: Cross-Platform Viewer Identity Alignment
// ============================================================================

test('Phase-1 Test 5: POST /viewer-identity persists to SQLite, reflects in capabilities & GET /__worknerve_next/viewer, clears on null, never mutates snapshot facts', async t => {
  const root = makeTempDir('wn-p1-t5-viewer-');
  const dataDir = join(root, 'data');
  const pkgDir = join(root, 'pkg');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(pkgDir, { recursive: true });

  const server = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url?.includes('builds')) {
      res.end(JSON.stringify({ items: [] }));
      return;
    }
    res.end(JSON.stringify({
      items: [
        { _kind: 'req', id: 'req-v1', displayId: 'REQ-501', title: '跨平台身份对齐需求', ownerRef: '李明', plannedDate: '2026-12-30' },
        { _kind: 'req', id: 'req-v2', displayId: 'REQ-502', title: '协作研发任务', ownerRef: '张伟', plannedDate: '2026-12-31' }
      ]
    }));
  });
  const srv = await listenServer(server);
  const ctx = createMockCordisCtx();
  t.after(async () => {
    ctx._disposeAll();
    await closeServer(server);
    rmSync(root, { recursive: true, force: true });
  });

  const manifest = makePortalManifest({ baseUrl: `http://${srv.host}`, packageId: 'enterprise.acme.viewer' });
  writeFileSync(join(pkgDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const businessDbPath = join(dataDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(dataDir, 'personal-credentials.sqlite');
  const host = createEnterpriseRuntimeHost({
    businessDbPath,
    credentialDbPath,
    defaultSubject: 'dev-account-007',
    llmMode: 'live',
    role: 'workbench',
    endpointsConfig: {
      'portal-main::portal.req.list': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/reqs' },
      'portal-main::portal.builds.list': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/builds' }
    },
    plugins: [createMockPortalPlugin(() => [])]
  });
  const { bridge } = await host.applyWithService(ctx, { suppressReadyLog: true });
  await installWorkbenchWithEnterprise(ctx, bridge);

  const stg = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', { source: pkgDir, kind: 'local-dir' });
  await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir', approve: true, expectedDigest: stg.body.digest, approvedBy: 'owner-li'
  });
  await callRoute(ctx, '/__worknerve_enterprise/connect-source', 'POST', {
    sourceInstanceId: 'portal-main', method: 'token', secret: 'tok-viewer', autoSync: false
  });
  await bridge.triggerSync('dev-account-007', { force: true });

  const capsBefore = await callRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.equal(capsBefore.status, 200);
  assert.equal(capsBefore.body.viewerIdentity.confirmed, false);
  const liMingCandidate = capsBefore.body.viewerIdentity.candidates.find(c => c.name === '李明');
  assert.ok(liMingCandidate, `Expected 李明 in candidates: ${JSON.stringify(capsBefore.body.viewerIdentity.candidates)}`);

  // Capture enterprise snapshot facts BEFORE setting viewer identity
  const wsBefore = await callRoute(ctx, '/__worknerve_next/workspace', 'GET');
  assert.equal(wsBefore.status, 200);
  const beforeReqs = wsBefore.body.snapshot.requirements;
  const beforePeople = wsBefore.body.snapshot.people;

  // Bind viewer identity via POST /__worknerve_enterprise/viewer-identity
  const setRes = await callRoute(ctx, '/__worknerve_enterprise/viewer-identity', 'POST', {
    personId: liMingCandidate.id
  });
  assert.equal(setRes.status, 200);
  assert.equal(setRes.body.ok, true);
  assert.equal(setRes.body.viewerIdentity.matched, true);
  assert.equal(setRes.body.viewerIdentity.confirmed, true);
  assert.equal(setRes.body.viewerIdentity.currentPersonId, liMingCandidate.id);

  // Verify persisted directly in SQLite subject_viewer_identities
  const inspectDb = new DatabaseSync(businessDbPath, { readOnly: true });
  try {
    const row = inspectDb
      .prepare('SELECT subject, person_id, display_name FROM subject_viewer_identities WHERE subject = ?')
      .get('dev-account-007');
    assert.equal(row?.person_id, liMingCandidate.id);
    assert.equal(row?.display_name, '李明');
  } finally {
    inspectDb.close();
  }

  // Reflects in capabilities.viewerIdentity & GET /__worknerve_next/viewer
  const capsAfter = await callRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.equal(capsAfter.body.viewerIdentity.confirmed, true);
  assert.equal(capsAfter.body.viewerIdentity.currentPersonId, liMingCandidate.id);

  const viewerRes = await callRoute(ctx, '/__worknerve_next/viewer', 'GET');
  assert.equal(viewerRes.status, 200);
  assert.equal(viewerRes.body.status, 'ok');
  assert.equal(viewerRes.body.viewer.personId, liMingCandidate.id);
  assert.equal(viewerRes.body.viewer.confirmed, true);
  assert.equal(viewerRes.body.viewer.label, '李明');

  // Enterprise snapshot facts remain 100% unmutated
  const wsAfter = await callRoute(ctx, '/__worknerve_next/workspace', 'GET');
  assert.deepEqual(wsAfter.body.snapshot.requirements, beforeReqs);
  assert.deepEqual(wsAfter.body.snapshot.people, beforePeople);

  // Clear cleanly on null
  const clearRes = await callRoute(ctx, '/__worknerve_enterprise/viewer-identity', 'POST', {
    personId: null
  });
  assert.equal(clearRes.status, 200);
  assert.equal(clearRes.body.viewerIdentity.confirmed, false);

  const viewerCleared = await callRoute(ctx, '/__worknerve_next/viewer', 'GET');
  assert.equal(viewerCleared.status, 200);
  assert.notEqual(viewerCleared.body.viewer.confirmed, true);
});

// ============================================================================
// Test 6: ED-07 Anomaly Feedback Scrubbing & Local Reset
// ============================================================================

test('Phase-1 Test 6: POST /feedback/report scrubs credentials in summary & SQLite feedback_triage; POST /reset-local-data clears subject state while preserving Adapter', async t => {
  const root = makeTempDir('wn-p1-t6-fb-reset-');
  const dataDir = join(root, 'data');
  const pkgDir = join(root, 'pkg');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(pkgDir, { recursive: true });

  const server = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url?.includes('builds')) {
      res.end(JSON.stringify({ items: [] }));
      return;
    }
    res.end(JSON.stringify({
      items: [
        { _kind: 'req', id: 'req-fb-1', displayId: 'REQ-601', title: '反馈与本地重置验证', ownerRef: '王敏', plannedDate: '2026-12-30' }
      ]
    }));
  });
  const srv = await listenServer(server);
  const ctx = createMockCordisCtx();
  t.after(async () => {
    ctx._disposeAll();
    await closeServer(server);
    rmSync(root, { recursive: true, force: true });
  });

  const manifest = makePortalManifest({ baseUrl: `http://${srv.host}`, packageId: 'enterprise.acme.reset' });
  writeFileSync(join(pkgDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const businessDbPath = join(dataDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(dataDir, 'personal-credentials.sqlite');
  const host = createEnterpriseRuntimeHost({
    businessDbPath,
    credentialDbPath,
    defaultSubject: 'reset-tester',
    llmMode: 'live',
    role: 'workbench',
    endpointsConfig: {
      'portal-main::portal.req.list': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/reqs' },
      'portal-main::portal.builds.list': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/builds' }
    },
    plugins: [createMockPortalPlugin(() => [])]
  });
  const { bridge } = await host.applyWithService(ctx, { suppressReadyLog: true });

  const stg = await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', { source: pkgDir, kind: 'local-dir' });
  await callRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir', approve: true, expectedDigest: stg.body.digest, approvedBy: 'owner-li'
  });
  await callRoute(ctx, '/__worknerve_enterprise/connect-source', 'POST', {
    sourceInstanceId: 'portal-main', method: 'token', secret: 'tok-reset-123', autoSync: false
  });
  await bridge.triggerSync('reset-tester', { force: true });

  // 1) ED-07 Anomaly Feedback Scrubbing (glpat-*, Bearer, basic-URL credentials)
  const rawPat = 'glpat-FAKE1234567890ABCDEF';
  const rawBearer = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload123456.sig789';
  const rawBasicPass = 'SuperSecretPass99';
  const fbRes = await callRoute(ctx, '/__worknerve_enterprise/feedback/report', 'POST', {
    targetKind: 'requirement',
    targetId: 'req-fb-1',
    targetTitle: `状态异常 ${rawPat}`,
    category: 'wrong-status',
    sourceName: 'Acme 需求门户',
    summary: `同步报错 Authorization: Bearer ${rawBearer} 拉取 https://alice:${rawBasicPass}@gitlab.corp.internal/org/repo?token=${rawPat}`
  });
  assert.equal(fbRes.status, 200);
  assert.equal(fbRes.body.ok, true);
  assert.ok(typeof fbRes.body.feedbackId === 'string' && fbRes.body.feedbackId.startsWith('fb-'));
  const summaryMd = fbRes.body.copyableSummary;
  for (const secret of [rawPat, rawBearer, rawBasicPass, 'alice:SuperSecretPass99']) {
    assert.equal(summaryMd.includes(secret), false, `copyableSummary must not contain secret: ${secret}`);
  }

  // Verify persisted feedback_triage row in SQLite is scrubbed and anonymized
  const dbBefore = new DatabaseSync(businessDbPath, { readOnly: true });
  try {
    const row = dbBefore
      .prepare('SELECT feedback_id, subject, summary, sanitized_detail FROM feedback_triage WHERE feedback_id = ?')
      .get(fbRes.body.feedbackId);
    assert.ok(row, 'feedback_triage row must be persisted');
    assert.equal(row.subject, '[anonymous]');
    const combined = `${row.summary}\n${row.sanitized_detail}`;
    for (const secret of [rawPat, rawBearer, rawBasicPass]) {
      assert.equal(combined.includes(secret), false, `feedback_triage must not persist secret: ${secret}`);
    }
  } finally {
    dbBefore.close();
  }

  // 2) Seed personal layer, seen receipt, viewer identity, and subject browser profile before local reset
  const saveLayer = await callRoute(ctx, '/__worknerve_enterprise/personal-layers', 'POST', {
    action: 'save',
    spec: {
      layerId: 'personal-reset-layer',
      version: '1',
      title: '待重置个人图层',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 80,
      groupKey: 'personal-layer',
      filter: { entityKinds: ['work.requirement'] }
    }
  });
  assert.equal(saveLayer.status, 200);

  const seenRes = await callRoute(ctx, '/__worknerve_enterprise/seen', 'POST', { targetKey: 'req-fb-1', revision: 1 });
  assert.equal(seenRes.status, 200);

  const capsMid = await callRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  const wangMin = capsMid.body.viewerIdentity.candidates.find(c => c.name === '王敏');
  assert.ok(wangMin);
  const idRes = await callRoute(ctx, '/__worknerve_enterprise/viewer-identity', 'POST', { personId: wangMin.id });
  assert.equal(idRes.status, 200);

  const browserProfileDir = resolveBrowserProfileDir(join(dataDir, 'browser-profiles'), 'reset-tester');
  mkdirSync(join(browserProfileDir, 'Default'), { recursive: true });
  writeFileSync(join(browserProfileDir, 'Default', 'Cookies'), 'synthetic-cookie-db', 'utf8');
  assert.equal(existsSync(browserProfileDir), true);

  // Reject missing/wrong confirmation token
  const badReset = await callRoute(ctx, '/__worknerve_enterprise/reset-local-data', 'POST', { confirm: 'NOPE' });
  assert.equal(badReset.status, 400);
  assert.equal(badReset.body.error.code, 'invalid-data');

  // Execute confirmed RESET_LOCAL_DATA
  const resetRes = await callRoute(ctx, '/__worknerve_enterprise/reset-local-data', 'POST', {
    confirm: 'RESET_LOCAL_DATA'
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.body.ok, true);
  assert.equal(resetRes.body.reset, true);
  assert.ok(resetRes.body.clearedCredentials >= 1);
  assert.ok(resetRes.body.clearedEntities >= 1);
  assert.ok(resetRes.body.clearedLayers >= 1);
  assert.equal(resetRes.body.clearedBrowserProfile, true);
  assert.equal(existsSync(browserProfileDir), false, 'subject browser profile directory must be purged');

  // Verify SQLite cleared creds/entities/layers/seen/identity while PRESERVING installed Adapter!
  const dbAfter = new DatabaseSync(businessDbPath, { readOnly: true });
  const credDbAfter = new DatabaseSync(credentialDbPath, { readOnly: true });
  try {
    const count = (db, sql) => Number(db.prepare(sql).get('reset-tester').c);
    assert.equal(count(credDbAfter, 'SELECT COUNT(*) AS c FROM personal_credentials WHERE subject = ?'), 0);
    assert.equal(count(dbAfter, 'SELECT COUNT(*) AS c FROM synced_entities WHERE subject = ?'), 0);
    assert.equal(count(dbAfter, 'SELECT COUNT(*) AS c FROM personal_custom_layers WHERE subject = ?'), 0);
    assert.equal(count(dbAfter, 'SELECT COUNT(*) AS c FROM seen_receipts WHERE subject = ?'), 0);
    assert.equal(count(dbAfter, 'SELECT COUNT(*) AS c FROM subject_viewer_identities WHERE subject = ?'), 0);
    const installedCount = Number(dbAfter.prepare("SELECT COUNT(*) AS c FROM installed_assets WHERE scope = 'enterprise'").get().c);
    assert.equal(installedCount, 1, 'installed Enterprise Adapter must be preserved after local reset');
  } finally {
    dbAfter.close();
    credDbAfter.close();
  }

  const capsAfterReset = await callRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.equal(capsAfterReset.status, 200);
  assert.equal(capsAfterReset.body.authorized, false);
  assert.equal(capsAfterReset.body.installation.installed, true);
  assert.equal(capsAfterReset.body.installation.enterprise.packageId, 'enterprise.acme.reset');
});

// ============================================================================
// Test 7: Workshop 6-Stage Workflow State & 6 Bundled Skills
// ============================================================================

test('Phase-1 Test 7: Workshop 6-stage .worknerve/workflow.json (write/read/reconcile/rewind/reset, symlink & secret reject) and <450-token context with all 6 skills', t => {
  const root = makeTempDir('wn-p1-t7-wf-');
  const wsDir = join(root, 'workshop-ws');
  const symlinkWsDir = join(root, 'symlink-ws');
  const escapeDir = join(root, 'outside-target');
  mkdirSync(wsDir, { recursive: true });
  mkdirSync(symlinkWsDir, { recursive: true });
  mkdirSync(escapeDir, { recursive: true });
  t.after(() => rmSync(root, { recursive: true, force: true }));

  // 1) Write & read .worknerve/workflow.json
  const written = writeWorkshopWorkflowState(wsDir, {
    stage: 'S1_PROBE',
    updatedAt: '2026-12-26T08:00:00Z',
    selectedTargets: [
      { label: '企业 GitLab', platform: 'public.gitlab', baseUrl: 'https://gitlab.corp.internal', status: 'probed' }
    ],
    history: [{ stage: 'S1_PROBE', note: 'Probed GitLab v4 API', at: '2026-12-26T08:00:00Z' }]
  });
  assert.equal(written.schemaVersion, WORKSHOP_WORKFLOW_SCHEMA_VERSION);
  assert.equal(written.stage, 'S1_PROBE');
  assert.equal(written.stepNumber, 2);
  assert.equal(written.totalSteps, 6);
  assert.equal(existsSync(join(wsDir, WORKSHOP_WORKFLOW_DIR, WORKSHOP_WORKFLOW_FILE)), true);

  const readBack = readWorkshopWorkflowState(wsDir);
  assert.ok(readBack);
  assert.equal(readBack.stage, 'S1_PROBE');
  assert.equal(readBack.selectedTargets.length, 1);
  assert.equal(readBack.selectedTargets[0].baseUrl, 'https://gitlab.corp.internal');

  // 2) Reconcile against objective runtime facts
  const recManifestOnly = reconcileWorkshopWorkflowState(undefined, {
    installedAdapter: null,
    hasManifestOnDisk: true,
    hasSyncedBusinessData: false,
    pendingLoginCount: 0
  });
  assert.equal(recManifestOnly.stage, 'S2_AUTHOR');

  const recInstalledUnsynced = reconcileWorkshopWorkflowState(readBack, {
    installedAdapter: { packageId: 'enterprise.acme.wf', packageVersion: '1.0.0' },
    hasManifestOnDisk: true,
    hasSyncedBusinessData: false,
    pendingLoginCount: 1
  });
  assert.equal(recInstalledUnsynced.stage, 'S5_MEMBER_VERIFY');

  const recCompleted = reconcileWorkshopWorkflowState(readBack, {
    installedAdapter: { packageId: 'enterprise.acme.wf', packageVersion: '1.0.0' },
    hasManifestOnDisk: true,
    hasSyncedBusinessData: true,
    pendingLoginCount: 0
  });
  assert.equal(recCompleted.stage, 'COMPLETED');
  assert.equal(recCompleted.steps.every(s => s.status === 'done'), true);

  // 3) Mutate update -> rewind -> reconcile preserves explicit rewind -> reset
  const advanced = mutateWorkshopWorkflowState(wsDir, {
    action: 'update',
    stage: 'S3_DRY_RUN',
    lastDryRunSummary: { ok: true, requirementCount: 5, taskCount: 3, documentCount: 1, checkedAt: '2026-12-26T08:05:00Z' },
    nowIso: () => '2026-12-26T08:05:00Z'
  });
  assert.equal(advanced.stage, 'S3_DRY_RUN');

  const rewound = mutateWorkshopWorkflowState(wsDir, {
    action: 'rewind',
    stage: 'S2_AUTHOR',
    note: 'Adjust field mapping',
    nowIso: () => '2026-12-26T08:06:00Z'
  });
  assert.equal(rewound.stage, 'S2_AUTHOR');
  assert.equal(rewound.rewound, true);

  const recRewound = reconcileWorkshopWorkflowState(rewound, {
    installedAdapter: { packageId: 'enterprise.acme.wf', packageVersion: '1.0.0' },
    hasManifestOnDisk: true,
    hasSyncedBusinessData: true,
    pendingLoginCount: 0
  });
  assert.equal(recRewound.stage, 'S2_AUTHOR', 'explicit rewind must not be overridden back to COMPLETED');

  const resetEmpty = mutateWorkshopWorkflowState(wsDir, {
    action: 'reset',
    installed: false,
    hasManifestOnDisk: false
  });
  assert.equal(resetEmpty, undefined);
  assert.equal(existsSync(join(wsDir, WORKSHOP_WORKFLOW_DIR, WORKSHOP_WORKFLOW_FILE)), false);

  // 4) Symlink & secret rejection
  const symlinkDotDir = join(symlinkWsDir, WORKSHOP_WORKFLOW_DIR);
  symlinkSync(escapeDir, symlinkDotDir, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(
    () => writeWorkshopWorkflowState(symlinkWsDir, { stage: 'S0_DISCOVER' }),
    /symlink/i
  );
  writeFileSync(join(escapeDir, WORKSHOP_WORKFLOW_FILE), JSON.stringify({ schemaVersion: WORKSHOP_WORKFLOW_SCHEMA_VERSION, stage: 'S2_AUTHOR' }), 'utf8');
  assert.equal(readWorkshopWorkflowState(symlinkWsDir), undefined, 'must refuse reading workflow.json through symlinked .worknerve');

  assert.throws(
    () =>
      writeWorkshopWorkflowState(wsDir, {
        stage: 'S0_DISCOVER',
        token: 'glpat-shouldneverbewritten12345'
      }),
    /secret/i
  );

  // 5) 6 bundled skills verification + < 450 token <worknerve-workshop-context>
  const skillsDir = resolve(import.meta.dirname, '../../packages/dsh-plugin/skills');
  const pkgRoot = resolve(import.meta.dirname, '../../packages/dsh-plugin');
  const discovered = discoverBundledSkills(skillsDir, defaultFsOps, defaultPathOps, pkgRoot);
  assert.equal(discovered.verified, true, `Skill discovery errors: ${discovered.errors.join('; ')}`);
  assert.equal(discovered.skills.length, 6);
  assert.equal(BUNDLED_WORKNERVE_SKILLS.length, 6);
  assert.equal(BUNDLED_WORKNERVE_SKILLS[0], 'worknerve-adapter-init');
  assert.ok(BUNDLED_WORKNERVE_SKILLS.includes('worknerve-standards-curator'));

  const promptBlock = buildWorkshopWorkspacePromptContext({
    workspaceCwd: wsDir,
    installedAdapter: { packageId: 'enterprise.acme.wf', packageVersion: '1.0.0', topologyCount: 2, platforms: ['public.gitlab', 'public.jenkins'] },
    localHosts: ['gitlab.corp.internal'],
    openFeedbackCount: 0,
    quarantines: [],
    skillsDir,
    skillNames: BUNDLED_WORKNERVE_SKILLS,
    workflowState: recRewound
  });
  assert.ok(promptBlock.startsWith('<worknerve-workshop-context mode="adapter-workshop">'));
  assert.ok(promptBlock.endsWith('</worknerve-workshop-context>'));
  const approxTokens = Math.ceil(promptBlock.length / 4);
  assert.ok(approxTokens < 450, `Expected < 450 tokens for <worknerve-workshop-context>, got ~${approxTokens} (${promptBlock.length} chars)`);
  for (const skill of BUNDLED_WORKNERVE_SKILLS) {
    assert.ok(promptBlock.includes(`${skill}/SKILL.md`), `Missing ${skill}/SKILL.md in prompt context`);
  }
  assert.ok(promptBlock.includes('worknerve-adapter-init/SKILL.md'));
  assert.ok(promptBlock.includes('worknerve-standards-curator/SKILL.md'));
});
