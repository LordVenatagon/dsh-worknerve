import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk';
import { openPersistentAdapterFoundation } from '../../packages/worknerve/src/composition/persistent-adapter-foundation.ts';
import { createUnifiedBusinessContext } from '../../packages/worknerve/src/composition/unified-business-context.ts';
import {
  computeManifestDigest,
  createTrustedAssetRegistry
} from '../../packages/worknerve/src/domains/integration/asset-registry.ts';
import {
  classifyNetworkDiagnostics,
  fingerprintHttpPlatform,
  normalizeSourceOriginKey
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/protocol-fingerprint.ts';
import {
  createEnterpriseRuntimeHost,
  enterpriseBasePath
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/runtime-host.ts';

function makeTempDir(prefix = 'wn-wave3-space-acl-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

function makeMockPlugin(pluginId = 'enterprise.wave3-portal') {
  return {
    manifest: {
      pluginId,
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public', 'token'],
      operations: [{ key: 'wave3.reqs.list', method: 'GET', readOnly: true }],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'wave3-reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'wave3/1',
          operationKeys: ['wave3.reqs.list']
        }
      ],
      mapperVersion: 'wave3-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok' } };
      },
      async readPage(ctx) {
        return {
          ok: true,
          value: {
            observations: [
              {
                source: {
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'req',
                  externalId: 'REQ-W3-1',
                  revision: '1'
                },
                record: { id: 'REQ-W3-1', title: `Wave3 Req from ${ctx.sourceInstanceId}` }
              }
            ],
            coverage: 'complete',
            candidateCheckpoint: 'cp-w3-1'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          requirements: input.observations.map(obs => ({
            kind: 'work.requirement',
            id: obs.record.id,
            displayId: obs.record.id,
            title: obs.record.title,
            state: { completion: 'not-complete', sourceState: 'IN_DEV' },
            source: obs.source,
            evidenceRefs: [`ev-${obs.record.id}`],
            groupKey: 'core'
          }))
        };
      }
    }
  };
}

function makeTopology(sourceInstanceId, pluginId = 'enterprise.wave3-portal', baseUrl = 'https://portal.corp.internal', authMode = 'public') {
  const host = new URL(baseUrl).host;
  return {
    instanceId: sourceInstanceId,
    sourceInstanceId,
    pluginId,
    pluginVersion: '1.0.0',
    label: `Instance ${sourceInstanceId}`,
    authMode,
    allowedHosts: [host],
    allowedOperations: ['wave3.reqs.list'],
    scopeConfig: { baseUrl }
  };
}

function makeManifest({
  scope = 'enterprise',
  packageId = 'enterprise.wave3.base',
  packageVersion = '1.0.0',
  systemId,
  dependsOnEnterprise,
  topology = [makeTopology('adapter-a')],
  standards = [],
  authorities = []
} = {}) {
  return {
    formatVersion: '1',
    scope,
    packageId,
    packageVersion,
    ...(systemId ? { systemId } : {}),
    ...(dependsOnEnterprise ? { dependsOnEnterprise } : {}),
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      {
        pluginId: topology[0]?.pluginId ?? 'enterprise.wave3-portal',
        pluginVersion: '1.0.0',
        capabilities: ['requirements.read']
      }
    ],
    topology,
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards,
    authorities,
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: []
  };
}

function createMockDshCtx() {
  const routes = new Map();
  const disposers = [];
  const ctx = {
    name: 'wave3-test-host',
    connection: {
      admit: () => ({ peer: { principal: { kind: 'owner' } } }),
      authentication: { authenticate: () => ({ ok: true, owner: true }) }
    },
    webServer: {
      register(spec) {
        routes.set(spec.path, spec.handler);
        return () => routes.delete(spec.path);
      }
    },
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') disposers.push(d);
      return d;
    },
    provide() {},
    on() {
      return () => {};
    },
    _routes: routes,
    async dispose() {
      for (const d of disposers.splice(0)) {
        try { await d(); } catch { /* ignore */ }
      }
    }
  };
  return ctx;
}

async function invokeRoute(ctx, path, method, body, extraHeaders = {}) {
  const handler = ctx._routes.get(path);
  assert.ok(handler, `Expected registered route ${path}`);
  const payloadText = body !== undefined ? JSON.stringify(body) : '';
  const req = {
    method,
    url: path,
    socket: { remoteAddress: '127.0.0.1' },
    headers: {
      host: '127.0.0.1:4100',
      origin: 'http://127.0.0.1:4100',
      'content-type': 'application/json',
      'x-worknerve-owner-action': '1',
      ...extraHeaders
    },
    async *[Symbol.asyncIterator]() {
      if (payloadText) yield Buffer.from(payloadText, 'utf8');
    }
  };
  let status = 200;
  let rawBody = '';
  const res = {
    destroyed: false,
    writeHead(code) {
      status = code;
    },
    end(chunk = '') {
      rawBody += String(chunk);
    }
  };
  await handler(req, res);
  return { status, body: rawBody ? JSON.parse(rawBody) : undefined };
}

test('Wave 3 (a) & (b): Per-Space Adapter ACL enforces space isolation, auto-seeds s_root, and fails closed immediately on revoke', async () => {
  const dir = makeTempDir('wn-w3-acl-');
  const businessDbPath = join(dir, 'business.sqlite');
  const credentialDbPath = join(dir, 'creds.sqlite');

  let nowMs = Date.parse('2026-12-29T10:00:00Z');
  const plugin = makeMockPlugin();
  const foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [plugin],
    transport: async () => ({ ok: true, value: {} }),
    clock: () => nowMs,
    nowIso: () => new Date(nowMs).toISOString().replace('.000Z', 'Z')
  });

  let db;
  try {
    // Verify STRICT DDL for space_adapter_acl
    db = new DatabaseSync(businessDbPath);
    const ddlRow = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'space_adapter_acl'")
      .get();
    assert.ok(ddlRow && /STRICT/i.test(ddlRow.sql), 'space_adapter_acl must be a STRICT table');
    const colNames = db.prepare('PRAGMA table_info(space_adapter_acl)').all().map(c => c.name);
    assert.deepEqual(colNames, [
      'space_id',
      'source_instance_id',
      'allowed_capabilities_json',
      'granted_by_human',
      'grant_commit_seq',
      'revoked_at'
    ]);

    const grant = foundation.grant('alice');
    const topoA = makeTopology('adapter-a');
    const manifest = makeManifest({ topology: [topoA] });
    const digest = await computeManifestDigest(manifest);
    const installed = await foundation.installAssetPackage(manifest, {
      approvedDigest: digest,
      approvedBy: 'human:owner',
      approvedAt: '2026-12-29T10:00:00Z'
    });
    assert.equal(installed.ok, true);

    // Auto-seeded active 's_root' ACL row for declared topology instance
    const rootAcls = foundation.listSpaceAdapterAcls('s_root');
    assert.equal(rootAcls.length, 1);
    assert.equal(rootAcls[0].sourceInstanceId, 'adapter-a');
    assert.equal(rootAcls[0].grantedByHuman, 'human:owner');
    assert.equal(rootAcls[0].revokedAt, null);

    // Default 's_root' sync & fact/watermark writes succeed for auto-seeded adapter-a
    const bindingA = foundation.bindTopologyInstance(topoA, 'requirements.read');
    assert.equal(bindingA.ok, true);
    const ac = new AbortController();
    const syncRoot = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindingA.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-root',
      scopeKey: 'default',
      signal: ac.signal
    });
    assert.equal(syncRoot.ok, true);

    // Grant Adapter A access ONLY to Space A (NOT Space B)
    const aclA = foundation.grantSpaceAdapterAcl({
      spaceId: 'space-a',
      sourceInstanceId: 'adapter-a',
      allowedCapabilities: ['requirements.read'],
      grantedByHuman: 'human:alice',
      grantCommitSeq: 1
    });
    assert.equal(aclA.spaceId, 'space-a');
    assert.equal(aclA.revokedAt, null);

    // Adapter A CAN write facts, watermarks, and sync into Space A
    const factSpaceA = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space-a',
      principalKind: 'adapter',
      principalId: 'adapter-a',
      factKind: 'Observation',
      entityKey: 'REQ-A1',
      payload: { space: 'a' }
    });
    assert.equal(factSpaceA.ok, true);

    const wmSpaceA = foundation.recordSourceWatermark('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space-a',
      sourceInstanceId: 'adapter-a',
      observedMs: nowMs,
      commitSeq: factSpaceA.value.commitSeq
    });
    assert.equal(wmSpaceA.ok, true);

    const syncSpaceA = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindingA.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-space-a',
      scopeKey: 'default',
      spaceId: 'space-a',
      signal: ac.signal
    });
    assert.equal(syncSpaceA.ok, true);

    // Adapter A is BLOCKED from writing facts, watermarks, or syncing into Space B (zero DB mutation!)
    const factsBeforeBlock = Number(db.prepare('SELECT COUNT(*) AS c FROM fact_log').get().c);
    const wmBeforeBlock = Number(db.prepare('SELECT COUNT(*) AS c FROM source_watermarks').get().c);

    const factSpaceB = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space-b',
      principalKind: 'adapter',
      principalId: 'adapter-a',
      factKind: 'Observation',
      entityKey: 'REQ-B1',
      payload: { illegal: true }
    });
    assert.equal(factSpaceB.ok, false);
    assert.equal(factSpaceB.error.code, 'forbidden');

    const wmSpaceB = foundation.recordSourceWatermark('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space-b',
      sourceInstanceId: 'adapter-a',
      observedMs: nowMs + 1000,
      commitSeq: factSpaceA.value.commitSeq
    });
    assert.equal(wmSpaceB.ok, false);
    assert.equal(wmSpaceB.error.code, 'forbidden');

    const syncSpaceB = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindingA.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-space-b',
      scopeKey: 'default',
      spaceId: 'space-b',
      signal: ac.signal
    });
    assert.equal(syncSpaceB.ok, false);
    assert.equal(syncSpaceB.error.code, 'forbidden');

    assert.equal(
      Number(db.prepare('SELECT COUNT(*) AS c FROM fact_log').get().c),
      factsBeforeBlock,
      'Forbidden adapter writes must cause ZERO fact_log mutations'
    );
    assert.equal(
      Number(db.prepare('SELECT COUNT(*) AS c FROM source_watermarks').get().c),
      wmBeforeBlock,
      'Forbidden adapter writes must cause ZERO source_watermarks mutations'
    );

    // Revoking Space A ACL fails closed IMMEDIATELY
    const revoked = foundation.revokeSpaceAdapterAcl('space-a', 'adapter-a');
    assert.equal(revoked, true);
    assert.equal(foundation.listSpaceAdapterAcls('space-a').length, 0);

    const afterRevokeFact = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space-a',
      principalKind: 'adapter',
      principalId: 'adapter-a',
      factKind: 'Observation',
      entityKey: 'REQ-A2',
      payload: { shouldFail: true }
    });
    assert.equal(afterRevokeFact.ok, false);
    assert.equal(afterRevokeFact.error.code, 'forbidden');

    const afterRevokeSync = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindingA.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-space-a-revoked',
      scopeKey: 'default',
      spaceId: 'space-a',
      signal: ac.signal
    });
    assert.equal(afterRevokeSync.ok, false);
    assert.equal(afterRevokeSync.error.code, 'forbidden');

    assert.equal(
      Number(db.prepare('SELECT COUNT(*) AS c FROM fact_log').get().c),
      factsBeforeBlock,
      'Revoked adapter writes must cause ZERO DB mutations'
    );
  } finally {
    db?.close();
    foundation.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});

test('Wave 3 (c) B-03: Multi-space composable overlays merge base enterprise + per-space standards/topology without clobbering unrelated spaces', async () => {
  const registry = createTrustedAssetRegistry();

  const baseManifest = makeManifest({
    scope: 'enterprise',
    packageId: 'enterprise.acme.base',
    packageVersion: '1.2.0',
    topology: [makeTopology('corp-gitlab', 'enterprise.wave3-portal', 'https://rd.corp/gitlab')],
    standards: [
      {
        standardId: 'std-corp-commit',
        version: '1.0.0',
        category: 'git-commit',
        title: 'Corp Commit Standard',
        summary: 'Include REQ-ID in commit subjects',
        rules: ['Must reference REQ-xxx']
      }
    ]
  });
  const baseDigest = await computeManifestDigest(baseManifest);
  const baseInstall = await registry.installPackage(baseManifest, {
    approvedDigest: baseDigest,
    approvedBy: 'human:admin',
    approvedAt: '2026-12-29T09:00:00Z'
  });
  assert.equal(baseInstall.ok, true);

  const spaceAOverlay = makeManifest({
    scope: 'system',
    packageId: 'system.acme.payments',
    packageVersion: '1.0.0',
    systemId: 'payments',
    dependsOnEnterprise: { packageId: 'enterprise.acme.base', minVersion: '1.0.0' },
    topology: [makeTopology('payments-jenkins', 'enterprise.wave3-portal', 'https://rd.corp/jenkins')],
    standards: [
      {
        standardId: 'std-pay-release',
        version: '1.0.0',
        category: 'release-window',
        title: 'Payments Release Gate',
        summary: 'Dual sign-off required for settlement deploys',
        rules: ['Two reviewers on settlement']
      }
    ]
  });
  const payDigest = await computeManifestDigest(spaceAOverlay);
  const payInstall = await registry.installSpaceOverlay('space:payments', spaceAOverlay, {
    approvedDigest: payDigest,
    approvedBy: 'human:pay-lead',
    approvedAt: '2026-12-29T09:05:00Z'
  });
  assert.equal(payInstall.ok, true);

  const spaceBOverlay = makeManifest({
    scope: 'system',
    packageId: 'system.acme.risk',
    packageVersion: '1.0.0',
    systemId: 'risk',
    dependsOnEnterprise: { packageId: 'enterprise.acme.base', minVersion: '1.0.0' },
    topology: [makeTopology('risk-portal', 'enterprise.wave3-portal', 'https://risk.corp')],
    standards: [
      {
        standardId: 'std-risk-audit',
        version: '1.0.0',
        category: 'engineering-constraint',
        title: 'Risk Audit Standard',
        summary: 'Preserve model lineage tags',
        rules: ['Tag risk rules']
      }
    ]
  });
  const riskDigest = await computeManifestDigest(spaceBOverlay);
  const riskInstall = await registry.installSpaceOverlay('space:risk', spaceBOverlay, {
    approvedDigest: riskDigest,
    approvedBy: 'human:risk-lead',
    approvedAt: '2026-12-29T09:06:00Z'
  });
  assert.equal(riskInstall.ok, true);

  // Space A sees enterprise base + payments overlay ONLY (zero risk bleed)
  const payAssets = registry.projectContextAssets({ spaceId: 'space:payments' });
  assert.deepEqual(
    payAssets.standards.map(s => s.standard.standardId),
    ['std-corp-commit', 'std-pay-release']
  );
  assert.deepEqual(
    payAssets.topology.map(t => t.sourceInstanceId),
    ['corp-gitlab', 'payments-jenkins']
  );

  // Space B sees enterprise base + risk overlay ONLY (zero payments bleed)
  const riskAssets = registry.projectContextAssets({ spaceId: 'space:risk' });
  assert.deepEqual(
    riskAssets.standards.map(s => s.standard.standardId),
    ['std-corp-commit', 'std-risk-audit']
  );
  assert.deepEqual(
    riskAssets.topology.map(t => t.sourceInstanceId),
    ['corp-gitlab', 'risk-portal']
  );

  // Default projection without spaceId stays untouched & backward-compatible
  const defaultAssets = registry.projectContextAssets();
  assert.deepEqual(
    defaultAssets.standards.map(s => s.standard.standardId),
    ['std-corp-commit']
  );
  assert.equal(defaultAssets.spaceOverlays, undefined);

  // Unmounting Space A overlay leaves Space B and enterprise base completely intact
  assert.equal(registry.unmountSpaceOverlay('space:payments', 'payments'), true);
  assert.deepEqual(
    registry.resolveSpaceTopology('space:payments').map(t => t.sourceInstanceId),
    ['corp-gitlab']
  );
  assert.deepEqual(
    registry.resolveSpaceTopology('space:risk').map(t => t.sourceInstanceId),
    ['corp-gitlab', 'risk-portal']
  );
});

test('Wave 3 (d) R2-13 / T1-02 / T1-03: HTTP protocol fingerprinting, subpath-safe origin keys, and network diagnostics', () => {
  // 1) Jenkins on 401 with X-Jenkins & WWW-Authenticate: Basic -> NEVER misclassified as GitLab!
  const jenkinsFp = fingerprintHttpPlatform({
    url: 'https://rd.corp/jenkins/api/json',
    status: 401,
    headers: {
      'X-Jenkins': '2.452.1',
      'WWW-Authenticate': 'Basic realm="Jenkins"'
    },
    bodySnippet: '<html><head><title>Sign in [Jenkins]</title></head></html>'
  });
  assert.equal(jenkinsFp.platform, 'jenkins');
  assert.equal(jenkinsFp.knownOss, true);
  assert.equal(jenkinsFp.skipStageACredential, true);
  assert.equal(jenkinsFp.authScheme, 'basic');
  assert.equal(jenkinsFp.version, '2.452.1');

  // 2) Bare 401 with no platform headers MUST NOT guess GitLab -> falls back to custom-portal!
  const bare401 = fingerprintHttpPlatform({
    url: 'https://portal.corp.internal/api/items',
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Internal"' },
    bodySnippet: 'Unauthorized'
  });
  assert.notEqual(bare401.platform, 'gitlab', 'Bare 401 must NEVER be guessed as GitLab');
  assert.equal(bare401.platform, 'custom-portal');
  assert.equal(bare401.knownOss, false);
  assert.equal(bare401.skipStageACredential, false);

  // 3) Standard OSS platforms: GitLab, GitHub, Jira, Confluence, iCalendar
  const gitlabFp = fingerprintHttpPlatform({
    url: 'https://rd.corp/gitlab/api/v4/projects',
    status: 401,
    headers: { 'X-GitLab-Meta': '{"correlation_id":"abc"}' }
  });
  assert.equal(gitlabFp.platform, 'gitlab');
  assert.equal(gitlabFp.knownOss, true);
  assert.equal(gitlabFp.skipStageACredential, true);

  const githubFp = fingerprintHttpPlatform({
    url: 'https://git.corp.internal/api/v3',
    status: 401,
    headers: { 'X-GitHub-Request-Id': 'req-123', 'X-GitHub-Enterprise-Version': '3.12.0' }
  });
  assert.equal(githubFp.platform, 'github');
  assert.equal(githubFp.knownOss, true);
  assert.equal(githubFp.skipStageACredential, true);

  const jiraFp = fingerprintHttpPlatform({
    url: 'https://pm.corp.internal/rest/api/2/project',
    status: 401,
    headers: { 'X-Atlassian-Token': 'no-check', 'X-Seraph-LoginReason': 'OUT' }
  });
  assert.equal(jiraFp.platform, 'jira');
  assert.equal(jiraFp.knownOss, true);
  assert.equal(jiraFp.skipStageACredential, true);

  const confluenceFp = fingerprintHttpPlatform({
    url: 'https://wiki.corp.internal/confluence',
    status: 200,
    headers: { 'X-Atlassian-Token': 'no-check', 'X-Confluence-Request-Time': '1735460000' }
  });
  assert.equal(confluenceFp.platform, 'confluence');
  assert.equal(confluenceFp.knownOss, true);
  assert.equal(confluenceFp.skipStageACredential, true);

  const icalFp = fingerprintHttpPlatform({
    url: 'https://cal.corp.internal/holidays.ics',
    status: 200,
    headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
    bodySnippet: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR'
  });
  assert.equal(icalFp.platform, 'ical');
  assert.equal(icalFp.knownOss, true);
  assert.equal(icalFp.skipStageACredential, true);

  // 4) Custom portal with login form hints
  const portalFp = fingerprintHttpPlatform({
    url: 'https://pms.corp.internal/login',
    status: 200,
    headers: { 'Content-Type': 'text/html' },
    bodySnippet: '<form action="/login"><input name="username"/><input type="password" name="pwd"/><input name="csrf_token"/></form>'
  });
  assert.equal(portalFp.platform, 'custom-portal');
  assert.equal(portalFp.knownOss, false);
  assert.equal(portalFp.skipStageACredential, false);
  assert.equal(portalFp.loginFormDetected, true);
  assert.ok(portalFp.loginFormHints.includes('password-input'));
  assert.ok(portalFp.loginFormHints.includes('csrf-token'));

  // 5) Subpath-safe origin keys (T1-02): NEVER collapse /gitlab and /jenkins to https://rd.corp
  const keyGitlab = normalizeSourceOriginKey('https://rd.corp/gitlab/');
  const keyJenkins = normalizeSourceOriginKey('https://rd.corp/jenkins');
  assert.equal(keyGitlab, 'https://rd.corp/gitlab');
  assert.equal(keyJenkins, 'https://rd.corp/jenkins');
  assert.notEqual(keyGitlab, keyJenkins);

  // 6) Enterprise network diagnostics (T1-03): self-signed CA, corporate proxy, DNS, timeout
  const caDiag = classifyNetworkDiagnostics(
    Object.assign(new Error('fetch failed'), {
      cause: Object.assign(new Error('self-signed certificate in certificate chain'), {
        code: 'SELF_SIGNED_CERT_IN_CHAIN'
      })
    }),
    'https://rd.corp/gitlab'
  );
  assert.equal(caDiag.kind, 'self-signed-ca');
  assert.equal(caDiag.code, 'SELF_SIGNED_CERT_IN_CHAIN');
  assert.match(caDiag.guidance, /NODE_EXTRA_CA_CERTS/);

  const leafDiag = classifyNetworkDiagnostics(
    Object.assign(new Error('unable to verify the first certificate'), {
      code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
    }),
    'https://rd.corp/jenkins'
  );
  assert.equal(leafDiag.kind, 'self-signed-ca');

  const proxyDiag = classifyNetworkDiagnostics(
    new Error('407 Proxy Authentication Required'),
    'https://rd.corp/gitlab'
  );
  assert.equal(proxyDiag.kind, 'corporate-proxy');
  assert.match(proxyDiag.guidance, /NO_PROXY|HTTP_PROXY/);

  const dnsDiag = classifyNetworkDiagnostics(
    Object.assign(new Error('getaddrinfo ENOTFOUND rd.corp'), { code: 'ENOTFOUND' }),
    'https://rd.corp/gitlab'
  );
  assert.equal(dnsDiag.kind, 'dns');
  assert.match(dnsDiag.guidance, /DNS|VPN/);

  const timeoutDiag = classifyNetworkDiagnostics(
    Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }),
    'https://rd.corp/gitlab'
  );
  assert.equal(timeoutDiag.kind, 'timeout');
  assert.match(timeoutDiag.guidance, /超时|VPN|防火墙/);
});

test('Wave 3 (e): runtime-host queryWorkspaceCached TTL invalidation, T1-02 subpath credentials, T1-04 custom-header/multi-field seeding, T1-05 cancel-credential resolution, and T1-10 RESET_LOCAL_DATA recovery', async () => {
  const dir = makeTempDir('wn-w3-host-');
  const businessDbPath = join(dir, 'business.sqlite');
  const credentialDbPath = join(dir, 'creds.sqlite');

  let nowMs = Date.parse('2026-12-29T10:00:00Z');
  const nowIso = () => new Date(nowMs).toISOString().replace('.000Z', 'Z');
  const plugin = makeMockPlugin();
  let capturedFoundation;

  const host = createEnterpriseRuntimeHost({
    businessDbPath,
    credentialDbPath,
    defaultSubject: 'alice',
    llmMode: 'live',
    syncIntervalSec: 0,
    workspaceCacheTtlMs: 30_000,
    nowIso,
    plugins: [plugin],
    openFoundation: async ({ businessDbPath: bPath, credentialDbPath: cPath, plugins }) => {
      capturedFoundation = await openPersistentAdapterFoundation({
        businessDbPath: bPath,
        credentialDbPath: cPath,
        plugins,
        transport: async () => ({ ok: true, value: {} }),
        clock: () => nowMs,
        nowIso
      });
      return capturedFoundation;
    },
    log: () => {}
  });

  const ctx = createMockDshCtx();
  const { bridge, runtimeService } = await host.applyWithService(ctx, { suppressReadyLog: true });

  try {
    // 1) Install manifest with two subpath sources on the SAME host (https://rd.corp/gitlab & https://rd.corp/jenkins)
    //    plus a custom-header portal source!
    const glTopo = makeTopology('corp-gitlab', 'enterprise.wave3-portal', 'https://rd.corp/gitlab', 'token');
    const jkTopo = makeTopology('corp-jenkins', 'enterprise.wave3-portal', 'https://rd.corp/jenkins', 'token');
    const chTopo = makeTopology('corp-portal', 'enterprise.wave3-portal', 'https://pms.corp.internal', 'token');
    const manifest = makeManifest({ topology: [glTopo, jkTopo, chTopo] });
    const digest = await computeManifestDigest(manifest);

    bridge.grantSubject('alice');

    // T1-02: Store subpath-scoped credentials on the SAME host (rd.corp/gitlab vs rd.corp/jenkins)
    const glProbeRes = await invokeRoute(ctx, `${enterpriseBasePath}/workshop/probe-credential`, 'POST', {
      originHost: 'https://rd.corp/gitlab',
      platformHint: 'gitlab',
      authMode: 'token',
      secretValue: 'glpat-subpath-only'
    });
    assert.equal(glProbeRes.status, 200);
    assert.equal(glProbeRes.body.originHost, 'https://rd.corp/gitlab');

    const jkProbeRes = await invokeRoute(ctx, `${enterpriseBasePath}/workshop/probe-credential`, 'POST', {
      originHost: 'https://rd.corp/jenkins',
      platformHint: 'jenkins',
      authMode: 'basic',
      secretValue: 'ci-user:jk-subpath-only'
    });
    assert.equal(jkProbeRes.status, 200);
    assert.equal(jkProbeRes.body.originHost, 'https://rd.corp/jenkins');

    // T1-04: Store custom-header Stage A credential and verify Stage B seeding preserves header fields cleanly
    const chProbeRes = await invokeRoute(ctx, `${enterpriseBasePath}/workshop/probe-credential`, 'POST', {
      originHost: 'https://pms.corp.internal',
      platformHint: 'portal',
      authMode: 'custom-header',
      fields: {
        headerName: 'X-Corp-Portal-Key',
        headerValue: 'portal-secret-val',
        'X-Tenant-Id': 'tenant-acme'
      }
    });
    assert.equal(chProbeRes.status, 200);
    assert.equal(chProbeRes.body.authMode, 'custom-header');

    // Install via registerAdapterPlugin -> triggers seedCandidateProbeCredentialsForManifest
    const installRes = await runtimeService.registerAdapterPlugin({
      pluginName: 'worknerve-adapter-wave3',
      manifest,
      approval: { approvedDigest: digest, approvedBy: 'human:alice', approvedAt: nowIso() }
    });
    assert.equal(installRes.ok, true);

    // Verify Stage B credentials did NOT collide between /gitlab and /jenkins (T1-02)
    // and did NOT cram JSON or "HeaderName: value" into custom-header token (T1-04)!
    const credDb = new DatabaseSync(credentialDbPath, { readOnly: true });
    try {
      const readSecret = sid => {
        const row = credDb
          .prepare('SELECT payload_json FROM personal_credentials WHERE subject = ? AND source_instance_id = ?')
          .get('alice', sid);
        assert.ok(row, `Expected seeded credential for ${sid}`);
        return JSON.parse(row.payload_json).secret;
      };
      assert.equal(readSecret('corp-gitlab'), 'glpat-subpath-only');
      assert.equal(readSecret('corp-jenkins'), 'ci-user:jk-subpath-only');
      assert.equal(
        readSecret('corp-portal'),
        'portal-secret-val',
        'T1-04: custom-header secret must store clean headerValue, never JSON or "Header: val"'
      );
    } finally {
      credDb.close();
    }

    const portalExtraHeaders = runtimeService.getStageBSourceAuthHeaders('corp-portal', 'alice');
    assert.deepEqual(portalExtraHeaders, {
      'X-Corp-Portal-Key': 'portal-secret-val',
      'X-Tenant-Id': 'tenant-acme'
    });

    // 2) T1-05: Cancel-credential resolves cleanly with { ok: false, cancelled: true } (never hangs!)
    const emittedPrompt = runtimeService.emitCandidateCredentialPrompt({
      originHost: 'https://rd.corp/custom',
      label: 'Custom Portal',
      authMode: 'custom-header',
      platformHint: 'custom'
    });
    const waitPromise = emittedPrompt.waitForResolution();
    const cancelRes = await invokeRoute(ctx, `${enterpriseBasePath}/owner/credential-cancel`, 'POST', {
      requestId: emittedPrompt.promptId
    });
    assert.equal(cancelRes.status, 200);
    const cancelOutcome = await Promise.race([
      waitPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('T1-05 deadlock: cancel did not resolve')), 1500))
    ]);
    assert.equal(cancelOutcome.ok, false);
    assert.equal(cancelOutcome.cancelled, true);

    // 3) Wave 2 P2 #1: queryWorkspaceCached invalidates after TTL expiry & flips clean -> unknown on idle workspace!
    const aliceGrant = capturedFoundation.getGrant('alice');
    assert.ok(aliceGrant && aliceGrant.active);
    const glBinding = capturedFoundation.bindTopologyInstance(glTopo, 'requirements.read');
    assert.equal(glBinding.ok, true);
    const directSync = await capturedFoundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: aliceGrant.accessEpoch,
      generation: aliceGrant.generation,
      binding: glBinding.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-cache-ttl',
      scopeKey: 'default',
      signal: new AbortController().signal
    });
    assert.equal(directSync.ok, true);

    const q1 = bridge.queryUnifiedWorkspace('alice');
    assert.equal(q1.ok, true);
    assert.equal(q1.result.snapshot.dataQuality?.epistemicState, 'clean');

    // Within 30s cache TTL -> returns exact cached object reference
    nowMs += 10_000;
    const qCached = bridge.queryUnifiedWorkspace('alice');
    assert.equal(qCached.ok, true);
    assert.strictEqual(qCached.result, q1.result, 'Within cache TTL, queryWorkspaceCached should hit cache');

    // Advance past both 30s cache TTL and 60m default epistemic TTL (without any new sync / dataEpoch bump!)
    nowMs += 65 * 60 * 1000;
    const qExpired = bridge.queryUnifiedWorkspace('alice');
    assert.equal(qExpired.ok, true);
    assert.notStrictEqual(qExpired.result, q1.result, 'Past cache TTL, queryWorkspaceCached must invalidate and re-evaluate');
    assert.equal(
      qExpired.result.snapshot.dataQuality?.epistemicState,
      'unknown',
      'Idle workspace must re-evaluate view-time evalTimeMs and flip clean -> unknown after TTL expires'
    );

    // 4) T1-10: RESET_LOCAL_DATA clears local state, and fresh /owner/credential re-grants cleanly (no permanent 403!)
    const resetRes = await invokeRoute(ctx, `${enterpriseBasePath}/reset-local-data`, 'POST', {
      confirm: 'RESET_LOCAL_DATA'
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.body.ok, true);
    assert.equal(bridge.isAuthorized('alice'), false);

    const reenterRes = await invokeRoute(ctx, `${enterpriseBasePath}/owner/credential`, 'POST', {
      sourceInstanceId: 'corp-gitlab',
      mode: 'token',
      secret: 'glpat-fresh-after-reset',
      autoSync: false
    });
    assert.equal(reenterRes.status, 200);
    assert.equal(reenterRes.body.ok, true);
    assert.equal(bridge.isAuthorized('alice'), true, 'T1-10: fresh /owner/credential must cleanly re-grant owner session');

    const postResetQuery = bridge.queryUnifiedWorkspace('alice');
    assert.equal(postResetQuery.ok, true, 'Workspace query must succeed after owner re-enters credentials post-reset');
  } finally {
    await ctx.dispose();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});

test('Wave 3.5 P1 #4 & Constitution #3: Unseeded non-default spaces fail closed on fact/watermark writes and submitFeedback rejects non-human principals', async () => {
  const dir = makeTempDir('wn-w35-acl-human-');
  const businessDbPath = join(dir, 'business.sqlite');
  const credentialDbPath = join(dir, 'creds.sqlite');

  const foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [makeMockPlugin()],
    transport: async () => ({ ok: true, value: {} })
  });
  const businessContext = createUnifiedBusinessContext(foundation);

  try {
    const grant = foundation.grant('alice');

    // space_adapter_acl is completely empty (unseeded): non-default spaceId MUST fail closed!
    const factUnseeded = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space-unseeded',
      principalKind: 'adapter',
      principalId: 'adapter-x',
      factKind: 'Observation',
      entityKey: 'REQ-U1',
      payload: { blocked: true }
    });
    assert.equal(factUnseeded.ok, false);
    assert.equal(factUnseeded.error.code, 'forbidden');

    const wmUnseeded = foundation.recordSourceWatermark('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space-unseeded',
      sourceInstanceId: 'adapter-x',
      observedMs: Date.now(),
      commitSeq: 1
    });
    assert.equal(wmUnseeded.ok, false);
    assert.equal(wmUnseeded.error.code, 'forbidden');

    // Default s_root remains backward-compatible when unseeded
    const factRoot = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
      spaceId: 's_root',
      principalKind: 'adapter',
      principalId: 'adapter-x',
      factKind: 'Observation',
      entityKey: 'REQ-ROOT-1',
      payload: { ok: true }
    });
    assert.equal(factRoot.ok, true);

    // Kernel defense-in-depth: submitFeedback rejects principalKind: 'agent' and 'adapter'
    const agentFb = businessContext.submitFeedback('alice', grant.accessEpoch, grant.generation, {
      summary: 'Agent attempting feedback mutation',
      principalKind: 'agent'
    });
    assert.equal(agentFb.ok, false);
    assert.equal(agentFb.error.code, 'forbidden');
    assert.match(agentFb.error.message, /human principals/i);

    const adapterFb = businessContext.submitFeedback('alice', grant.accessEpoch, grant.generation, {
      summary: 'Adapter attempting feedback mutation',
      principalKind: 'adapter'
    });
    assert.equal(adapterFb.ok, false);
    assert.equal(adapterFb.error.code, 'forbidden');

    assert.equal(businessContext.listFeedbackRecords().length, 0, 'Rejected non-human feedback must leave zero records');

    // Human principal and omitted principalKind (backward-compatible) succeed
    const humanFb = businessContext.submitFeedback('alice', grant.accessEpoch, grant.generation, {
      summary: 'Human feedback works',
      principalKind: 'human'
    });
    assert.equal(humanFb.ok, true);
  } finally {
    foundation.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});
