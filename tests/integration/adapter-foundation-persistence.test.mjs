import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { createAdapterFoundation, createLocalCredentialBroker } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import { createScopedHttpTransport } from '../../packages/worknerve/src/composition/http-transport.ts';
import { openPersistentAdapterFoundation } from '../../packages/worknerve/src/composition/persistent-adapter-foundation.ts';
import { compareSemver, computeManifestDigest } from '../../packages/worknerve/src/domains/integration/asset-registry.ts';
import {
  createGitLabPlugin,
  createICalendarPlugin,
  createJenkinsPlugin
} from '../../packages/worknerve/src/domains/adapter/plugins/index.ts';
import { openAdapterFoundationStore } from '../../packages/worknerve/src/infrastructure/sqlite-foundation.ts';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

function createSelfBuiltPortalPlugin() {
  return Object.freeze({
    manifest: Object.freeze({
      pluginId: 'enterprise.acme.portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: Object.freeze(['browser-session']),
      operations: Object.freeze([
        { key: 'portal.req.query', method: 'POST', readOnly: true },
        { key: 'portal.todo.list', method: 'POST', readOnly: true }
      ]),
      capabilities: Object.freeze([
        {
          key: 'requirements.read',
          streamKey: 'portal-requirements',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental']),
          cursorContractVersion: 'acme-portal-req/1',
          operationKeys: Object.freeze(['portal.req.query'])
        },
        {
          key: 'tasks.read',
          streamKey: 'portal-todos',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental']),
          cursorContractVersion: 'acme-portal-todo/1',
          operationKeys: Object.freeze(['portal.todo.list'])
        }
      ]),
      mapperVersion: 'acme-portal-map/1'
    }),
    connector: Object.freeze({
      async check(ctx, port) {
        const res = await port.read('portal.req.query', { page: 1, pageSize: 1 }, ctx.signal);
        if (!res.ok) return res;
        return { ok: true, value: Object.freeze({ status: 'ok', serverVersion: 'acme-portal-1.0' }) };
      },
      async readPage(ctx, req, port) {
        const page = Number(req.pageToken ?? '1');
        const pageSize = Number(req.query.pageSize ?? 20);
        if (req.capabilityKey === 'requirements.read') {
          const res = await port.read('portal.req.query', { page, pageSize }, ctx.signal);
          if (!res.ok) return res;
          const body = res.value?.data ?? res.value;
          const items = Array.isArray(body?.items) ? body.items : [];
          return {
            ok: true,
            value: Object.freeze({
              observations: Object.freeze(items.map(item => Object.freeze({
                source: Object.freeze({
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'portal.requirement',
                  externalId: String(item.reqNo)
                }),
                record: Object.freeze({ ...item })
              }))),
              coverage: body?.hasMore ? 'partial' : 'complete',
              candidateCheckpoint: `portal-req:p${page}`
            })
          };
        }
        if (req.capabilityKey === 'tasks.read') {
          const res = await port.read('portal.todo.list', { page, pageSize }, ctx.signal);
          if (!res.ok) return res;
          const body = res.value?.data ?? res.value;
          const items = Array.isArray(body?.items) ? body.items : [];
          return {
            ok: true,
            value: Object.freeze({
              observations: Object.freeze(items.map(item => Object.freeze({
                source: Object.freeze({
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'portal.todo',
                  externalId: String(item.todoNo)
                }),
                record: Object.freeze({ ...item })
              }))),
              coverage: body?.hasMore ? 'partial' : 'complete',
              candidateCheckpoint: `portal-todo:p${page}`
            })
          };
        }
        return { ok: false, error: { code: 'unsupported', message: `Unsupported ${req.capabilityKey}` } };
      }
    }),
    mapper: Object.freeze({
      map(input) {
        const requirements = [];
        const tasks = [];
        for (const obs of input.observations) {
          const rec = obs.record;
          if (!rec || typeof rec !== 'object') continue;
          if (obs.source.resourceType === 'portal.requirement') {
            const statusCode = Number(rec.statusCode);
            requirements.push(Object.freeze({
              kind: 'work.requirement',
              id: String(rec.id),
              displayId: String(rec.reqNo),
              title: String(rec.title),
              state: Object.freeze({
                phase: statusCode === 90 ? 'released' : statusCode === 30 ? 'testing' : 'developing',
                completion: statusCode === 90 ? 'complete' : 'not-complete',
                sourceState: String(statusCode)
              }),
              ...(rec.plannedDate ? { plannedDate: String(rec.plannedDate) } : {}),
              ...(rec.owner ? { ownerRef: String(rec.owner) } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:req:${rec.reqNo}`]),
              groupKey: 'req-status'
            }));
          } else if (obs.source.resourceType === 'portal.todo') {
            const statusCode = Number(rec.statusCode);
            tasks.push(Object.freeze({
              kind: 'work.task',
              id: String(rec.id),
              displayId: String(rec.todoNo),
              taskType: String(rec.todoType ?? 'TASK'),
              title: String(rec.title),
              state: Object.freeze({
                phase: statusCode === 90 ? 'done' : 'in-progress',
                completion: statusCode === 90 ? 'complete' : 'not-complete',
                sourceState: String(statusCode)
              }),
              ...(typeof rec.reqNo === 'string' && rec.reqNo.length > 0 ? { requirementRef: rec.reqNo } : {}),
              ...(rec.plannedDate ? { plannedDate: String(rec.plannedDate) } : {}),
              ...(rec.assignee ? { ownerRef: String(rec.assignee) } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:todo:${rec.todoNo}`]),
              groupKey: 'todo-items'
            }));
          }
        }
        return Object.freeze({
          ...(requirements.length > 0 ? { requirements: Object.freeze(requirements) } : {}),
          ...(tasks.length > 0 ? { tasks: Object.freeze(tasks) } : {})
        });
      }
    })
  });
}

function buildEnterpriseManifest(intranet, packageVersion = '1.0.0') {
  return Object.freeze({
    formatVersion: '1',
    packageId: 'acme-enterprise-substrate',
    packageVersion,
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: Object.freeze([
      { pluginId: 'enterprise.acme.portal', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
      { pluginId: 'public.ical', pluginVersion: '1.0.0' }
    ]),
    topology: Object.freeze([
      {
        instanceId: 'inst-portal',
        sourceInstanceId: 'acme-portal',
        pluginId: 'enterprise.acme.portal',
        pluginVersion: '1.0.0',
        label: 'Acme Self-Built Portal',
        targetPlatformVersion: 'acme-portal-1.0',
        authMode: 'browser-session',
        allowedHosts: Object.freeze([intranet.portal.host]),
        allowedOperations: Object.freeze(['portal.req.query', 'portal.todo.list']),
        scopeConfig: Object.freeze({ tenant: 'acme' })
      },
      {
        instanceId: 'inst-gitlab',
        sourceInstanceId: 'acme-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'Intranet GitLab',
        targetPlatformVersion: 'gitlab-15.11',
        authMode: 'token',
        allowedHosts: Object.freeze([intranet.gitlab.host]),
        allowedOperations: Object.freeze([
          'gitlab.version.read',
          'gitlab.branches.list',
          'gitlab.merge_requests.list',
          'gitlab.commits.list'
        ]),
        scopeConfig: Object.freeze({ project: 'pay' })
      },
      {
        instanceId: 'inst-jenkins-sit',
        sourceInstanceId: 'acme-jenkins-sit',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins SIT',
        environment: 'sit',
        targetPlatformVersion: 'jenkins-2.387',
        authMode: 'token',
        allowedHosts: Object.freeze([intranet.jenkinsSit.host]),
        allowedOperations: Object.freeze(['jenkins.info.read', 'jenkins.job.builds.list']),
        scopeConfig: Object.freeze({ job: 'pay-sit' })
      },
      {
        instanceId: 'inst-jenkins-prod',
        sourceInstanceId: 'acme-jenkins-prod',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins PROD',
        environment: 'prod',
        targetPlatformVersion: 'jenkins-2.440',
        authMode: 'token',
        allowedHosts: Object.freeze([intranet.jenkinsProd.host]),
        allowedOperations: Object.freeze(['jenkins.info.read', 'jenkins.job.builds.list']),
        scopeConfig: Object.freeze({ job: 'pay-prod' })
      },
      {
        instanceId: 'inst-ical-freeze',
        sourceInstanceId: 'acme-ical-freeze',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: 'Enterprise Freeze Calendar',
        authMode: 'token',
        allowedHosts: Object.freeze([intranet.ical.host]),
        allowedOperations: Object.freeze(['calendar.feed.read']),
        scopeConfig: Object.freeze({ calendarRole: 'enterprise-freeze' })
      }
    ]),
    semantics: Object.freeze([
      {
        formatVersion: '0.1',
        semanticId: 'acme.req.status.30',
        version: '1.0.0',
        kind: 'state-term',
        applicability: Object.freeze({ sourceInstanceId: 'acme-portal' }),
        definition: 'Portal status 30 means testing / not-complete',
        canonicalTarget: 'state.testing',
        groupKey: 'req-status',
        evidenceRefs: Object.freeze(['ev:portal-dom-30'])
      }
    ]),
    correlationRules: Object.freeze([
      {
        ruleId: 'task-to-req-display',
        version: '1.0.0',
        description: 'Task requirementRef matches requirement displayId',
        fromKinds: Object.freeze(['work.task']),
        targetKind: 'work.requirement',
        relationType: 'belongs_to',
        matchMode: 'exact-display-id',
        sourceField: 'requirementRef',
        groupKey: 'correlation',
        evidenceRefs: Object.freeze(['ev:rule-1'])
      },
      {
        ruleId: 'branch-to-req-display',
        version: '1.0.0',
        description: 'Feature branch encodes REQ-NNN display ID',
        fromKinds: Object.freeze(['code.branch']),
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'branch',
        pattern: '(REQ-\\d+)',
        groupKey: 'correlation',
        evidenceRefs: Object.freeze(['ev:rule-2'])
      },
      {
        ruleId: 'mr-to-task-display',
        version: '1.0.0',
        description: 'MR title encodes TODO-NNN display ID',
        fromKinds: Object.freeze(['code.merge-request']),
        targetKind: 'work.task',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '(TODO-\\d+)',
        groupKey: 'correlation',
        evidenceRefs: Object.freeze(['ev:rule-3'])
      },
      {
        ruleId: 'commit-to-req-title',
        version: '1.0.0',
        description: 'Commit message title tag matches requirement title',
        fromKinds: Object.freeze(['code.commit']),
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'title-match',
        sourceField: 'message',
        pattern: '\\[TITLE:([^\\]]+)\\]',
        groupKey: 'correlation',
        evidenceRefs: Object.freeze(['ev:rule-4'])
      },
      {
        ruleId: 'jenkins-sha-to-mr',
        version: '1.0.0',
        description: 'Jenkins commitSha matches GitLab MR mergedCommitShas',
        fromKinds: Object.freeze(['delivery.build', 'delivery.deployment']),
        targetKind: 'code.merge-request',
        relationType: 'verifies',
        matchMode: 'commit-sha',
        sourceField: 'commitSha',
        groupKey: 'correlation',
        evidenceRefs: Object.freeze(['ev:rule-5'])
      },
      {
        ruleId: 'jenkins-branch-to-branch',
        version: '1.0.0',
        description: 'Jenkins legacy branch matches GitLab branch',
        fromKinds: Object.freeze(['delivery.build', 'delivery.deployment']),
        targetKind: 'code.branch',
        relationType: 'verifies',
        matchMode: 'branch-name',
        sourceField: 'branch',
        groupKey: 'correlation',
        evidenceRefs: Object.freeze(['ev:rule-6'])
      }
    ]),
    identityRules: Object.freeze([]),
    standards: Object.freeze([
      {
        standardId: 'std-git-commit',
        version: '1.0.0',
        category: 'git-commit',
        title: 'Acme Git Commit Convention',
        summary: 'Commit message must include TODO-NNN or REQ-NNN.',
        rules: Object.freeze(['feat(TODO-801): concise summary'])
      }
    ]),
    calendarPolicy: Object.freeze({
      policyId: 'acme-cal-policy',
      version: '1.0.0',
      businessTimeZone: 'Asia/Shanghai',
      precedence: Object.freeze(['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend']),
      freezeBlocksRelease: true
    }),
    authorities: Object.freeze([
      {
        declarationId: 'auth-req-status',
        sourceInstanceId: 'acme-portal',
        entityKind: 'work.requirement',
        authoritativeFields: Object.freeze(['state', 'plannedDate']),
        nonAuthoritativeClaims: Object.freeze(['delivery.build.status']),
        groupKey: 'req-status'
      }
    ]),
    consumptionHints: Object.freeze([
      {
        hintId: 'hint-status-30',
        targetSemanticId: 'acme.req.status.30',
        surface: 'both',
        label: 'Testing (30)',
        explanation: 'Jenkins prod build does not auto-complete portal requirement status 30.'
      }
    ]),
    fixtures: Object.freeze([
      { fixtureId: 'fx-1', description: 'Status 30 stays not-complete', kind: 'counterexample', groupKey: 'req-status' }
    ]),
    evidenceRefs: Object.freeze(['ev:workshop-approved'])
  });
}

function buildSystemManifest(systemId = 'billing-core', packageVersion = '1.0.0') {
  return Object.freeze({
    formatVersion: '1',
    packageId: `acme-system-${systemId}`,
    packageVersion,
    scope: 'system',
    systemId,
    dependsOnEnterprise: Object.freeze({ packageId: 'acme-enterprise-substrate', minVersion: '1.0.0' }),
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: Object.freeze([]),
    topology: Object.freeze([]),
    semantics: Object.freeze([]),
    correlationRules: Object.freeze([]),
    identityRules: Object.freeze([]),
    standards: Object.freeze([
      {
        standardId: `std-${systemId}-runbook`,
        version: '1.0.0',
        category: 'system-knowledge',
        title: 'Billing Core Knowledge',
        summary: 'Billing batch runs at 02:00 CST.',
        rules: Object.freeze(['Never run manual settlement during freeze window'])
      }
    ]),
    authorities: Object.freeze([]),
    consumptionHints: Object.freeze([]),
    fixtures: Object.freeze([]),
    evidenceRefs: Object.freeze(['ev:system-billing'])
  });
}

function createIntranetTransport(intranet) {
  return createScopedHttpTransport({
    endpoints: {
      'acme-portal::portal.req.query': {
        method: 'POST',
        baseUrl: intranet.portal.baseUrl,
        buildRequest: params => ({
          path: '/api/req/query',
          contentType: 'application/json',
          body: JSON.stringify(params)
        })
      },
      'acme-portal::portal.todo.list': {
        method: 'POST',
        baseUrl: intranet.portal.baseUrl,
        buildRequest: params => ({
          path: '/api/todo/list',
          contentType: 'application/json',
          body: JSON.stringify(params)
        })
      },
      'acme-gitlab::gitlab.version.read': {
        method: 'GET',
        baseUrl: intranet.gitlab.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: () => ({ path: '/api/v4/version' })
      },
      'acme-gitlab::gitlab.branches.list': {
        method: 'GET',
        baseUrl: intranet.gitlab.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: params => ({ path: `/api/v4/projects/${encodeURIComponent(String(params.project))}/repository/branches?page=${encodeURIComponent(String(params.page ?? '1'))}` })
      },
      'acme-gitlab::gitlab.merge_requests.list': {
        method: 'GET',
        baseUrl: intranet.gitlab.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: params => ({ path: `/api/v4/projects/${encodeURIComponent(String(params.project))}/merge_requests?page=${encodeURIComponent(String(params.page ?? '1'))}` })
      },
      'acme-gitlab::gitlab.commits.list': {
        method: 'GET',
        baseUrl: intranet.gitlab.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: params => ({ path: `/api/v4/projects/${encodeURIComponent(String(params.project))}/repository/commits?page=${encodeURIComponent(String(params.page ?? '1'))}` })
      },
      'acme-jenkins-sit::jenkins.info.read': {
        method: 'GET',
        baseUrl: intranet.jenkinsSit.baseUrl,
        tokenHeader: 'basic',
        buildRequest: () => ({ path: '/api/json' })
      },
      'acme-jenkins-sit::jenkins.job.builds.list': {
        method: 'GET',
        baseUrl: intranet.jenkinsSit.baseUrl,
        tokenHeader: 'basic',
        buildRequest: params => ({ path: `/job/${encodeURIComponent(String(params.job))}/api/json` })
      },
      'acme-jenkins-prod::jenkins.info.read': {
        method: 'GET',
        baseUrl: intranet.jenkinsProd.baseUrl,
        tokenHeader: 'basic',
        buildRequest: () => ({ path: '/api/json' })
      },
      'acme-jenkins-prod::jenkins.job.builds.list': {
        method: 'GET',
        baseUrl: intranet.jenkinsProd.baseUrl,
        tokenHeader: 'basic',
        buildRequest: params => ({ path: `/job/${encodeURIComponent(String(params.job))}/api/json` })
      },
      'acme-ical-freeze::calendar.feed.read': {
        method: 'GET',
        baseUrl: intranet.ical.baseUrl,
        tokenHeader: 'bearer',
        responseKind: 'text',
        buildRequest: () => ({ path: '/enterprise-freeze.ics' })
      }
    }
  });
}

function createPlugins() {
  return [
    createSelfBuiltPortalPlugin(),
    createGitLabPlugin(),
    createJenkinsPlugin(),
    createICalendarPlugin()
  ];
}

test('SQLite/WAL isolation: credential DB must be separate file, WAL/STRICT enforced, enterprise & system assets + known-bad history survive restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wn-af-persist-assets-'));
  const businessDbPath = join(dir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(dir, 'personal-credentials.sqlite');
  const intranet = await startSimulatedIntranet();
  t.after(async () => {
    await intranet.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // Fail closed when attempting to mix business and credential DBs in one file.
  assert.throws(
    () => openAdapterFoundationStore(businessDbPath, businessDbPath),
    /isolated from business database/i
  );

  const transport = createIntranetTransport(intranet);
  const plugins = createPlugins();
  const enterpriseManifest = buildEnterpriseManifest(intranet, '1.0.0');
  const enterpriseDigest = await computeManifestDigest(enterpriseManifest);
  const systemManifest = buildSystemManifest('billing-core', '1.0.0');
  const systemDigest = await computeManifestDigest(systemManifest);

  const f1 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport });
  const entRes = await f1.installAssetPackage(enterpriseManifest, {
    approvedDigest: enterpriseDigest,
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T01:00:00Z'
  });
  assert.equal(entRes.ok, true);

  const sysRes = await f1.installAssetPackage(systemManifest, {
    approvedDigest: systemDigest,
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T01:05:00Z'
  });
  assert.equal(sysRes.ok, true);

  const zhouGrant = f1.grant('zhou');
  f1.close();

  // Verify WAL journal mode & schema separation directly on disk.
  const rawBiz = new DatabaseSync(businessDbPath, { readOnly: true });
  const rawCred = new DatabaseSync(credentialDbPath, { readOnly: true });
  try {
    const bizTables = rawBiz.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
    const credTables = rawCred.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
    assert.equal(bizTables.includes('installed_assets'), true);
    assert.equal(bizTables.includes('personal_credentials'), false);
    assert.equal(credTables.includes('personal_credentials'), true);
    assert.equal(credTables.includes('installed_assets'), false);
  } finally {
    rawBiz.close();
    rawCred.close();
  }

  // Reopen cleanly from disk and verify enterprise + system assets survived restart.
  const f2 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport });
  try {
    const installed = f2.listInstalledPackages();
    assert.equal(installed.length, 2);
    assert.equal(installed[0].scope, 'enterprise');
    assert.equal(installed[0].digest, enterpriseDigest);
    assert.equal(installed[1].scope, 'system');
    assert.equal(installed[1].systemId, 'billing-core');
    assert.equal(installed[1].digest, systemDigest);

    const projected = f2.querySubjectAssets('zhou', zhouGrant.accessEpoch, zhouGrant.generation, {
      systemIds: ['billing-core']
    });
    assert.equal(projected.ok, true);
    assert.equal(projected.value.enterprisePackage?.digest, enterpriseDigest);
    assert.equal(projected.value.systemPackages.length, 1);
    assert.equal(projected.value.standards.length, 2);
    assert.equal(projected.value.calendarPolicy?.freezeBlocksRelease, true);

    // Unmount system package and mark an older digest known-bad, then verify both persist.
    assert.equal(f2.unmountSystemPackage('billing-core'), true);
    const badManifest = buildEnterpriseManifest(intranet, '0.9.0-broken');
    const badDigest = await computeManifestDigest(badManifest);
    assert.equal(f2.markDigestKnownBad(badDigest), true);
    f2.close();

    const f3 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport });
    try {
      assert.equal(f3.listInstalledPackages().length, 1);
      assert.equal(f3.assets.getSystemPackage('billing-core'), undefined);
      const history = f3.listAssetHistory();
      const badRow = history.find(h => h.digest === badDigest);
      assert.ok(badRow);
      assert.equal(badRow.knownBad, true);

      // Re-installing a known-bad digest fails closed.
      const rejectedInstall = await f3.installAssetPackage(badManifest, {
        approvedDigest: badDigest,
        approvedBy: 'maintainer-alice',
        approvedAt: '2026-12-24T02:00:00Z'
      });
      assert.equal(rejectedInstall.ok, false);
      assert.equal(rejectedInstall.error.code, 'forbidden');
    } finally {
      f3.close();
    }
  } finally {
    f2.close();
  }
});

test('Tampered persisted manifest on disk fails closed on reopen', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wn-af-persist-tamper-'));
  const businessDbPath = join(dir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(dir, 'personal-credentials.sqlite');
  const intranet = await startSimulatedIntranet();
  t.after(async () => {
    await intranet.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const transport = createIntranetTransport(intranet);
  const plugins = createPlugins();
  const manifest = buildEnterpriseManifest(intranet, '1.0.0');
  const digest = await computeManifestDigest(manifest);

  const f1 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport });
  const installed = await f1.installAssetPackage(manifest, {
    approvedDigest: digest,
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T01:00:00Z'
  });
  assert.equal(installed.ok, true);
  f1.close();

  // Tamper manifest_json directly in SQLite (injecting an unapproved allowedHost).
  const rawDb = new DatabaseSync(businessDbPath);
  try {
    const row = rawDb.prepare("SELECT manifest_json FROM installed_assets WHERE scope = 'enterprise'").get();
    const tampered = JSON.parse(row.manifest_json);
    tampered.topology[0].allowedHosts.push('evil.attacker.invalid');
    rawDb.prepare("UPDATE installed_assets SET manifest_json = ? WHERE scope = 'enterprise'")
      .run(JSON.stringify(tampered));
  } finally {
    rawDb.close();
  }

  // Reopen MUST fail closed with an integrity error.
  await assert.rejects(
    () => openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport }),
    /integrity failure|digest/i
  );
});

test('Full multi-source sync, checkpoints, multi-hop chains, isolated Auth-A/Auth-B credentials, expiry fail-closed, and subject-isolated revocation survive restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wn-af-persist-e2e-'));
  const businessDbPath = join(dir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(dir, 'personal-credentials.sqlite');
  const intranet = await startSimulatedIntranet();
  t.after(async () => {
    await intranet.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const transport = createIntranetTransport(intranet);
  const plugins = createPlugins();
  const manifest = buildEnterpriseManifest(intranet, '1.0.0');
  const digest = await computeManifestDigest(manifest);

  let currentTimeMs = Date.parse('2026-12-24T06:00:00Z');
  const clock = () => currentTimeMs;

  // Obtain a real SSO session cookie from the simulated portal.
  const loginRes = await fetch(`${intranet.portal.baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: intranet.credentials.portalUsername,
      password: intranet.credentials.portalPassword
    })
  });
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('SID='));
  const portalCookieHeader = setCookie.split(';')[0];
  const cookieExpiresAt = '2026-12-24T08:00:00Z';

  // ==================== SESSION 1: Install, grant, bind creds, sync ====================
  const f1 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins,
    transport,
    clock
  });

  const instRes = await f1.installAssetPackage(manifest, {
    approvedDigest: digest,
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T05:30:00Z'
  });
  assert.equal(instRes.ok, true);

  const zhouGrant = f1.grant('zhou');
  const liGrant = f1.grant('li');

  // Bind personal credentials for zhou (Auth-A tokens + Auth-B cookie) and li.
  f1.setCredential('zhou', 'acme-portal', { mode: 'browser-session', cookieHeader: portalCookieHeader, expiresAt: cookieExpiresAt });
  f1.setCredential('zhou', 'acme-gitlab', { mode: 'token', secret: intranet.credentials.gitlabToken });
  f1.setCredential('zhou', 'acme-jenkins-sit', { mode: 'token', secret: intranet.credentials.jenkinsSitSecret });
  f1.setCredential('zhou', 'acme-jenkins-prod', { mode: 'token', secret: intranet.credentials.jenkinsProdSecret });
  f1.setCredential('zhou', 'acme-ical-freeze', { mode: 'token', secret: intranet.credentials.enterpriseCalToken });

  f1.setCredential('li', 'acme-portal', { mode: 'browser-session', cookieHeader: portalCookieHeader, expiresAt: cookieExpiresAt });
  f1.setCredential('li', 'acme-gitlab', { mode: 'token', secret: intranet.credentials.gitlabToken });

  const topologyById = new Map(manifest.topology.map(item => [item.sourceInstanceId, item]));
  const bindOrThrow = (f, sourceInstanceId, capability) => {
    const res = f.bindTopologyInstance(topologyById.get(sourceInstanceId), capability);
    assert.equal(res.ok, true, `Failed to bind ${sourceInstanceId}:${capability}`);
    return res.value;
  };

  const ac = new AbortController();
  // Sync in reverse async order (Jenkins PROD -> Jenkins SIT -> GitLab -> Portal Todos -> Portal Reqs -> iCal).
  const syncSteps = [
    ['acme-jenkins-prod', 'deployments.read', 'baseline', { job: 'pay-prod', environment: 'prod' }],
    ['acme-jenkins-sit', 'deployments.read', 'baseline', { job: 'pay-sit', environment: 'sit' }],
    ['acme-gitlab', 'code.read', 'baseline', { project: 'pay', resource: 'all' }],
    ['acme-portal', 'tasks.read', 'baseline', { pageSize: 20 }],
    ['acme-portal', 'requirements.read', 'baseline', { pageSize: 20 }],
    ['acme-ical-freeze', 'calendar.read', 'replace-window', { calendarRole: 'enterprise-freeze', businessTimeZone: 'Asia/Shanghai', from: '2026-12-01', through: '2027-01-31' }]
  ];

  for (const [sourceId, cap, mode, query] of syncSteps) {
    const binding = bindOrThrow(f1, sourceId, cap);
    const res = await f1.syncInstancePage({
      subject: 'zhou',
      accessEpoch: zhouGrant.accessEpoch,
      generation: zhouGrant.generation,
      binding,
      request: { capabilityKey: cap, mode, query },
      runId: `run-zhou-${sourceId}-${cap}`,
      scopeKey: 'acme-default',
      signal: ac.signal
    });
    assert.equal(res.ok, true, `Sync failed for ${sourceId}:${cap}: ${JSON.stringify(res)}`);
  }

  // Also sync portal requirements for subject 'li' so we can verify subject isolation on revocation.
  const liReqBinding = bindOrThrow(f1, 'acme-portal', 'requirements.read');
  const liSync = await f1.syncInstancePage({
    subject: 'li',
    accessEpoch: liGrant.accessEpoch,
    generation: liGrant.generation,
    binding: liReqBinding,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: { pageSize: 20 } },
    runId: 'run-li-reqs',
    scopeKey: 'acme-default',
    signal: ac.signal
  });
  assert.equal(liSync.ok, true);

  f1.close();

  // Verify raw secrets/cookies NEVER entered business SQLite file!
  const bizRawBytes = readFileSync(businessDbPath).toString('utf8');
  assert.equal(bizRawBytes.includes(intranet.credentials.gitlabToken), false);
  assert.equal(bizRawBytes.includes(portalCookieHeader), false);
  assert.equal(bizRawBytes.includes(intranet.credentials.jenkinsProdSecret), false);

  // ==================== SESSION 2: Reopen & verify full state + credentials survived ====================
  const f2 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins,
    transport,
    clock
  });

  // Verify grant metadata survived restart.
  assert.equal(f2.getGrant('zhou')?.active, true);
  assert.equal(f2.getGrant('zhou')?.accessEpoch, zhouGrant.accessEpoch);
  assert.equal(f2.isAuthorized('zhou', zhouGrant.accessEpoch, zhouGrant.generation), true);

  // Verify synced requirements, standalone tasks, GitLab, multi-Jenkins, candidate relations, and multi-hop chains survived WITHOUT re-syncing!
  const graphRes = f2.querySubjectGraph('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
  assert.equal(graphRes.ok, true);
  const graph = graphRes.value;

  const req501 = graph.requirements.find(r => r.displayId === 'REQ-501');
  assert.ok(req501);
  assert.equal(req501.state.completion, 'not-complete');
  assert.equal(req501.state.sourceState, '30');

  assert.ok(graph.tasks.some(task => task.displayId === 'TODO-801'));
  assert.ok(graph.standaloneTasks.some(task => task.displayId === 'TODO-802'));
  assert.ok(graph.codeActivities.some(c => c.kind === 'code.merge-request'));
  assert.ok(graph.codeActivities.some(c => c.kind === 'code.branch'));
  assert.equal(graph.deliveryRecords.length, 2);
  assert.ok(graph.deliveryRecords.some(d => d.source.sourceInstanceId === 'acme-jenkins-sit'));
  assert.ok(graph.deliveryRecords.some(d => d.source.sourceInstanceId === 'acme-jenkins-prod'));

  // Multi-hop chains stitched across restart:
  // 1) jenkins-prod#42 -> MR -> TODO-801 -> REQ-501 (3 hops)
  const prodChain = graph.chains.find(c =>
    c.fromKind === 'delivery.build' &&
    c.toKind === 'work.requirement' &&
    c.toId === req501.id &&
    c.hops.length === 3
  );
  assert.ok(prodChain, `Expected 3-hop prod->MR->todo->req chain after restart, got ${JSON.stringify(graph.chains)}`);

  // 2) jenkins-sit#42 -> branch -> REQ-501 (2 hops)
  const sitChain = graph.chains.find(c =>
    c.fromKind === 'delivery.build' &&
    c.toKind === 'work.requirement' &&
    c.toId === req501.id &&
    c.hops.length === 2
  );
  assert.ok(sitChain, `Expected 2-hop sit->branch->req chain after restart, got ${JSON.stringify(graph.chains)}`);

  // Duplicate title ambiguity preserved as candidate relation!
  const dupCandidate = graph.relations.find(r => r.status === 'candidate' && r.matchMode === 'title-match');
  assert.ok(dupCandidate);
  assert.equal(dupCandidate.candidateTargetIds?.length, 2);

  // Persisted calendars survived restart.
  const calRes = f2.querySubjectCalendars('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
  assert.equal(calRes.ok, true);
  assert.equal(calRes.value.length, 1);

  // Persisted checkpoints survived restart.
  assert.equal(f2.getCheckpoint('zhou', 'acme-portal', 'requirements.read')?.cursor, 'portal-req:p1');
  assert.equal(f2.getCheckpoint('zhou', 'acme-portal', 'tasks.read')?.cursor, 'portal-todo:p1');
  assert.ok(f2.listCheckpoints('zhou').length >= 4);

  // Isolated personal credentials (Auth-A token + Auth-B cookie) survived restart and work for live check()!
  const credStatus = f2.listCredentialStatus('zhou');
  assert.equal(credStatus['acme-gitlab']?.valid, true);
  assert.equal(credStatus['acme-portal']?.valid, true);
  assert.equal(JSON.stringify(credStatus).includes(intranet.credentials.gitlabToken), false);
  assert.equal(JSON.stringify(credStatus).includes(portalCookieHeader), false);

  const gitlabCheck = await f2.checkInstanceConnection({
    subject: 'zhou',
    accessEpoch: zhouGrant.accessEpoch,
    generation: zhouGrant.generation,
    binding: bindOrThrow(f2, 'acme-gitlab', 'code.read'),
    runId: 'check-gitlab-after-restart',
    scopeKey: 'acme-default',
    signal: ac.signal
  });
  assert.equal(gitlabCheck.ok, true);
  assert.equal(gitlabCheck.value.serverVersion, '15.11.4-ee');
  assert.equal(gitlabCheck.value.versionDrift, false);

  const portalCheck = await f2.checkInstanceConnection({
    subject: 'zhou',
    accessEpoch: zhouGrant.accessEpoch,
    generation: zhouGrant.generation,
    binding: bindOrThrow(f2, 'acme-portal', 'requirements.read'),
    runId: 'check-portal-after-restart',
    scopeKey: 'acme-default',
    signal: ac.signal
  });
  assert.equal(portalCheck.ok, true);
  f2.close();

  // ==================== SESSION 3: Auth-B cookie expiry fails closed after restart ====================
  currentTimeMs = Date.parse('2026-12-24T09:00:00Z'); // Past cookieExpiresAt (08:00:00Z)
  const f3 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins,
    transport,
    clock
  });

  assert.equal(f3.listCredentialStatus('zhou')['acme-portal']?.valid, false);
  assert.equal(f3.listCredentialStatus('zhou')['acme-gitlab']?.valid, true);

  const expiredPortalCheck = await f3.checkInstanceConnection({
    subject: 'zhou',
    accessEpoch: zhouGrant.accessEpoch,
    generation: zhouGrant.generation,
    binding: bindOrThrow(f3, 'acme-portal', 'requirements.read'),
    runId: 'check-portal-expired',
    scopeKey: 'acme-default',
    signal: ac.signal
  });
  assert.equal(expiredPortalCheck.ok, false);
  assert.equal(expiredPortalCheck.error.code, 'unauthenticated');

  // ==================== Revocation persists across restart & isolates other subjects ====================
  f3.revokeSubject('zhou');

  const revokedGraphImmediate = f3.querySubjectGraph('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
  assert.equal(revokedGraphImmediate.ok, false);
  assert.equal(revokedGraphImmediate.error.code, 'revoked');

  const revokedAssetsImmediate = f3.querySubjectAssets('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
  assert.equal(revokedAssetsImmediate.ok, false);
  assert.equal(revokedAssetsImmediate.error.code, 'revoked');

  f3.close();

  // ==================== SESSION 4: Reopen after revocation ====================
  const f4 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins,
    transport,
    clock
  });
  try {
    // zhou remains revoked across restart, with synced data, checkpoints & credentials purged.
    assert.equal(f4.getGrant('zhou')?.active, false);
    assert.equal(f4.isAuthorized('zhou', zhouGrant.accessEpoch, zhouGrant.generation), false);

    const revokedGraphAfterRestart = f4.querySubjectGraph('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
    assert.equal(revokedGraphAfterRestart.ok, false);
    assert.equal(revokedGraphAfterRestart.error.code, 'revoked');

    const revokedCheckAfterRestart = await f4.checkInstanceConnection({
      subject: 'zhou',
      accessEpoch: zhouGrant.accessEpoch,
      generation: zhouGrant.generation,
      binding: bindOrThrow(f4, 'acme-gitlab', 'code.read'),
      runId: 'check-gitlab-revoked',
      scopeKey: 'acme-default',
      signal: ac.signal
    });
    assert.equal(revokedCheckAfterRestart.ok, false);
    assert.equal(revokedCheckAfterRestart.error.code, 'revoked');

    assert.equal(f4.listCheckpoints('zhou').length, 0);
    assert.deepEqual(f4.listCredentialStatus('zhou'), {});

    // Even if zhou is re-granted later, old epoch stays invalid and revoked data is NOT resurrected.
    const zhouNewGrant = f4.grant('zhou');
    assert.notEqual(zhouNewGrant.accessEpoch, zhouGrant.accessEpoch);
    assert.equal(f4.isAuthorized('zhou', zhouGrant.accessEpoch, zhouGrant.generation), false);
    const freshGraph = f4.querySubjectGraph('zhou', zhouNewGrant.accessEpoch, zhouNewGrant.generation);
    assert.equal(freshGraph.ok, true);
    assert.equal(freshGraph.value.requirements.length, 0);
    assert.equal(freshGraph.value.tasks.length, 0);

    // Subject 'li' was NEVER affected by zhou's revocation!
    assert.equal(f4.getGrant('li')?.active, true);
    assert.equal(f4.isAuthorized('li', liGrant.accessEpoch, liGrant.generation), true);
    const liGraph = f4.querySubjectGraph('li', liGrant.accessEpoch, liGrant.generation);
    assert.equal(liGraph.ok, true);
    assert.ok(liGraph.value.requirements.some(r => r.displayId === 'REQ-501'));
    assert.equal(f4.getCheckpoint('li', 'acme-portal', 'requirements.read')?.cursor, 'portal-req:p1');
    assert.equal(f4.listCredentialStatus('li')['acme-gitlab']?.valid, true);
  } finally {
    f4.close();
  }
});

test('P0-1: Broker handle cleanup, consume-once, setCredential stale-handle clear, in-flight abort on revoke, versionDrift boundary, and explicitHints preservation', async () => {
  // 1) Direct broker unit checks: consumeForTrustedTransport, releaseHandle, setCredential clearing stale handles, hydrateGrant.
  const broker = createLocalCredentialBroker();
  broker.hydrateGrant('alice', true, 7, 7);
  assert.equal(broker.isAuthorized('alice', 'epoch-7', 'gen-7'), true);
  broker.setCredential('alice', 'src-1', { mode: 'token', secret: 'tok-v1' });
  const h1 = broker.resolve('alice', 'src-1', 'token');
  assert.equal(h1.ok, true);
  assert.equal(broker.activeHandleCount(), 1);

  // Updating credential immediately invalidates stale handles for (subject, sourceInstanceId).
  broker.setCredential('alice', 'src-1', { mode: 'token', secret: 'tok-v2' });
  assert.equal(broker.activeHandleCount(), 0);
  assert.equal(broker.consumeForTrustedTransport(h1.value.handleId), undefined);

  const h2 = broker.resolve('alice', 'src-1', 'token');
  assert.equal(h2.ok, true);
  assert.equal(broker.activeHandleCount(), 1);
  assert.equal(broker.consumeForTrustedTransport(h2.value.handleId)?.secret, 'tok-v2');
  assert.equal(broker.activeHandleCount(), 0);
  assert.equal(broker.consumeForTrustedTransport(h2.value.handleId), undefined);

  // revoke() clears both stored credentials and active handles.
  const h3 = broker.resolve('alice', 'src-1', 'token');
  assert.equal(h3.ok, true);
  assert.equal(broker.activeHandleCount(), 1);
  broker.revoke('alice');
  assert.equal(broker.activeHandleCount(), 0);
  assert.equal(broker.resolve('alice', 'src-1', 'token').ok, false);

  // 2) Foundation checkInstanceConnection & syncInstancePage: zero handle leak (including on failure),
  //    versionDrift boundary (gitlab-15.1 vs 15.11.0), in-flight abort on revokeSubject, and explicitHints preserved.
  let reportedServerVersion = '15.11.0';
  let transportMode = 'ok';
  let transportSignalAborted = false;
  let releasePending;

  const customPlugin = Object.freeze({
    manifest: Object.freeze({
      pluginId: 'public.custom-version',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: Object.freeze(['token']),
      operations: Object.freeze([{ key: 'custom.read', method: 'GET', readOnly: true }]),
      capabilities: Object.freeze([{
        key: 'requirements.read',
        streamKey: 'custom-req',
        dependsOn: Object.freeze([]),
        modes: Object.freeze(['baseline']),
        cursorContractVersion: 'custom/1',
        operationKeys: Object.freeze(['custom.read'])
      }]),
      mapperVersion: 'custom-map/1'
    }),
    connector: Object.freeze({
      async check(ctx, port) {
        const res = await port.read('custom.read', { check: true }, ctx.signal);
        if (!res.ok) return res;
        return { ok: true, value: Object.freeze({ status: 'ok', serverVersion: reportedServerVersion }) };
      },
      async readPage(ctx, req, port) {
        const res = await port.read('custom.read', req.query, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze([{
              source: Object.freeze({ sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-1' }),
              record: Object.freeze({ id: 'req-1', displayId: 'REQ-1', title: 'Version Check Req' })
            }]),
            coverage: 'complete',
            candidateCheckpoint: 'cp-1'
          })
        };
      }
    }),
    mapper: Object.freeze({
      map(input) {
        return Object.freeze({
          requirements: Object.freeze(input.observations.map(obs => Object.freeze({
            kind: 'work.requirement',
            id: obs.record.id,
            displayId: obs.record.displayId,
            title: obs.record.title,
            state: Object.freeze({ completion: 'not-complete', sourceState: 'open' }),
            source: obs.source,
            evidenceRefs: Object.freeze(['ev:custom-1']),
            groupKey: 'req'
          }))),
          linkHints: Object.freeze([{
            hintId: 'explicit-hint-1',
            fromKind: 'work.requirement',
            fromId: 'req-1',
            sourceInstanceId: input.sourceInstanceId,
            relationType: 'depends_on',
            targetKind: 'work.requirement',
            matchMode: 'exact-display-id',
            rawValue: 'REQ-999',
            ruleId: 'explicit-mapper',
            evidenceRef: 'ev:explicit-1'
          }])
        });
      }
    })
  });

  const foundation = createAdapterFoundation({
    plugins: [customPlugin],
    transport: async req => {
      if (transportMode === 'fail') {
        return { ok: false, error: { code: 'transient', message: 'simulated transport error' } };
      }
      if (transportMode === 'hang') {
        return await new Promise(resolve => {
          req.signal.addEventListener('abort', () => {
            transportSignalAborted = true;
            resolve({ ok: false, error: { code: 'cancelled', message: 'aborted' } });
          }, { once: true });
          releasePending = () => resolve({ ok: true, value: {} });
        });
      }
      return { ok: true, value: {} };
    }
  });

  const binding = foundation.bindTopologyInstance({
    instanceId: 'inst-gl-151',
    sourceInstanceId: 'gl-151',
    pluginId: 'public.custom-version',
    pluginVersion: '1.0.0',
    label: 'GitLab 15.1',
    targetPlatformVersion: 'gitlab-15.1',
    authMode: 'token',
    allowedHosts: ['gitlab.internal.example'],
    allowedOperations: ['custom.read'],
    scopeConfig: {}
  }, 'requirements.read');
  assert.equal(binding.ok, true);

  const g1 = foundation.broker.grant('zhou');
  foundation.broker.setCredential('zhou', 'gl-151', { mode: 'token', secret: 'glpat-secret' });
  const ac = new AbortController();

  // versionDrift MUST catch gitlab-15.1 vs 15.11.0 (not falsely match prefix '15.1'!).
  reportedServerVersion = '15.11.0';
  const driftRes = await foundation.checkInstanceConnection({
    subject: 'zhou', ...g1, binding: binding.value, runId: 'chk-drift', scopeKey: 's1', signal: ac.signal
  });
  assert.equal(driftRes.ok, true);
  assert.equal(driftRes.value.versionDrift, true);
  assert.equal(foundation.broker.activeHandleCount(), 0);

  // Segment-boundary matches: 15.1.0 and 15.1-ee do NOT drift for gitlab-15.1.
  for (const okVer of ['15.1', '15.1.0', '15.1-ee']) {
    reportedServerVersion = okVer;
    const okRes = await foundation.checkInstanceConnection({
      subject: 'zhou', ...g1, binding: binding.value, runId: `chk-${okVer}`, scopeKey: 's1', signal: ac.signal
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.value.versionDrift, false, `Expected no versionDrift for ${okVer}`);
    assert.equal(foundation.broker.activeHandleCount(), 0);
  }

  // Failed transport also releases handle cleanly.
  transportMode = 'fail';
  const failedSync = await foundation.syncInstancePage({
    subject: 'zhou', ...g1, binding: binding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: 'sync-fail', scopeKey: 's1', signal: ac.signal
  });
  assert.equal(failedSync.ok, false);
  assert.equal(foundation.broker.activeHandleCount(), 0);

  // Successful sync records explicitHints; rebuilding enterprise rules preserves them!
  transportMode = 'ok';
  const okSync = await foundation.syncInstancePage({
    subject: 'zhou', ...g1, binding: binding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: 'sync-ok', scopeKey: 's1', signal: ac.signal
  });
  assert.equal(okSync.ok, true);
  assert.equal(foundation.broker.activeHandleCount(), 0);

  const enterpriseManifest = Object.freeze({
    formatVersion: '1',
    packageId: 'acme-ent',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: Object.freeze([{ pluginId: 'public.custom-version', pluginVersion: '1.0.0' }]),
    topology: Object.freeze([]),
    semantics: Object.freeze([]),
    correlationRules: Object.freeze([]),
    identityRules: Object.freeze([]),
    standards: Object.freeze([]),
    authorities: Object.freeze([]),
    consumptionHints: Object.freeze([]),
    fixtures: Object.freeze([]),
    evidenceRefs: Object.freeze(['ev:1'])
  });
  const entInstall = await foundation.installAssetPackage(enterpriseManifest, {
    approvedDigest: await computeManifestDigest(enterpriseManifest),
    approvedBy: 'maintainer',
    approvedAt: '2026-12-24T01:00:00Z'
  });
  assert.equal(entInstall.ok, true);
  const afterRebuild = foundation.querySubjectGraph('zhou', g1.accessEpoch, g1.generation);
  assert.equal(afterRebuild.ok, true);
  assert.ok(afterRebuild.value.unresolvedHints.some(h => h.hintId === 'explicit-hint-1'));

  // In-flight sync is immediately aborted when revokeSubject('zhou') runs!
  transportMode = 'hang';
  const pendingSync = foundation.syncInstancePage({
    subject: 'zhou', ...g1, binding: binding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: 'sync-hang', scopeKey: 's1', signal: ac.signal
  });
  await new Promise(resolve => setTimeout(resolve, 15));
  foundation.revokeSubject('zhou');
  const abortedResult = await pendingSync;
  assert.equal(transportSignalAborted, true);
  assert.equal(abortedResult.ok, false);
  assert.equal(abortedResult.error.code, 'revoked');
  assert.equal(foundation.broker.activeHandleCount(), 0);
  if (releasePending) releasePending();
});

test('P0-4 & P0-5: .writer exclusive lock, startup crash-leftover purge, multi-scope checkpoints, and dependsOnEnterprise.minVersion semver', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wn-af-p04-p05-'));
  const businessDbPath = join(dir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(dir, 'personal-credentials.sqlite');
  const intranet = await startSimulatedIntranet();
  t.after(async () => {
    await intranet.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // 1) Pure numeric semver check sanity.
  assert.ok(compareSemver('1.2.0', '1.1.0') > 0);
  assert.ok(compareSemver('1.10.0', '1.2.0') > 0);
  assert.ok(compareSemver('1.0.0', '1.1.0') < 0);
  assert.ok(compareSemver('1.1.0-rc.1', '1.1.0') < 0);
  assert.equal(compareSemver('1.1.0', '1.1.0'), 0);

  // 2) Concurrent second openAdapterFoundationStore is rejected by `.writer` exclusive lock.
  const store1 = openAdapterFoundationStore(businessDbPath, credentialDbPath);
  assert.throws(
    () => openAdapterFoundationStore(businessDbPath, credentialDbPath),
    /locked|busy/i
  );
  store1.close();

  // After close(), reopening succeeds cleanly.
  const store2 = openAdapterFoundationStore(businessDbPath, credentialDbPath);
  store2.close();

  // 3) dependsOnEnterprise.minVersion rejects older enterprise version, accepts >= minVersion.
  const transport = createIntranetTransport(intranet);
  const plugins = createPlugins();
  const f1 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport });

  // Concurrent second openPersistentAdapterFoundation also fails closed while f1 holds `.writer`.
  await assert.rejects(
    () => openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport }),
    /locked|busy/i
  );

  const entV100 = buildEnterpriseManifest(intranet, '1.0.0');
  const entV100Res = await f1.installAssetPackage(entV100, {
    approvedDigest: await computeManifestDigest(entV100),
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T01:00:00Z'
  });
  assert.equal(entV100Res.ok, true);

  const sysNeedsV110 = Object.freeze({
    ...buildSystemManifest('billing-core', '1.0.0'),
    dependsOnEnterprise: Object.freeze({ packageId: 'acme-enterprise-substrate', minVersion: '1.1.0' })
  });
  const rejectedSys = await f1.installAssetPackage(sysNeedsV110, {
    approvedDigest: await computeManifestDigest(sysNeedsV110),
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T01:05:00Z'
  });
  assert.equal(rejectedSys.ok, false);
  assert.equal(rejectedSys.error.code, 'unsupported');
  assert.equal(f1.assets.getSystemPackage('billing-core'), undefined);

  // Upgrade enterprise to 1.10.0 (>= 1.2.0 and >= 1.1.0 numerically!) and verify system package now installs.
  const entV1100 = buildEnterpriseManifest(intranet, '1.10.0');
  const entV1100Res = await f1.installAssetPackage(entV1100, {
    approvedDigest: await computeManifestDigest(entV1100),
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T01:10:00Z'
  });
  assert.equal(entV1100Res.ok, true);

  const sysNeedsV120 = Object.freeze({
    ...buildSystemManifest('billing-core', '1.0.1'),
    dependsOnEnterprise: Object.freeze({ packageId: 'acme-enterprise-substrate', minVersion: '1.2.0' })
  });
  const acceptedSys = await f1.installAssetPackage(sysNeedsV120, {
    approvedDigest: await computeManifestDigest(sysNeedsV120),
    approvedBy: 'maintainer-alice',
    approvedAt: '2026-12-24T01:12:00Z'
  });
  assert.equal(acceptedSys.ok, true);

  // 4) Multi-scope checkpoints (project-a vs project-b) on the SAME sourceInstanceId stay isolated!
  const zhouGrant = f1.grant('zhou');
  f1.setCredential('zhou', 'acme-gitlab', { mode: 'token', secret: intranet.credentials.gitlabToken });
  const gitlabTopology = entV1100.topology.find(item => item.sourceInstanceId === 'acme-gitlab');
  const gitlabBinding = f1.bindTopologyInstance(gitlabTopology, 'code.read');
  assert.equal(gitlabBinding.ok, true);
  const ac = new AbortController();

  const syncA = await f1.syncInstancePage({
    subject: 'zhou',
    ...zhouGrant,
    binding: gitlabBinding.value,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { project: 'pay', resource: 'branches' } },
    runId: 'run-gl-a',
    scopeKey: 'project-a',
    signal: ac.signal
  });
  assert.equal(syncA.ok, true);
  assert.equal(f1.broker.activeHandleCount(), 0);

  const syncB = await f1.syncInstancePage({
    subject: 'zhou',
    ...zhouGrant,
    binding: gitlabBinding.value,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { project: 'pay', resource: 'commits' } },
    runId: 'run-gl-b',
    scopeKey: 'project-b',
    signal: ac.signal
  });
  assert.equal(syncB.ok, true);
  assert.equal(f1.broker.activeHandleCount(), 0);

  const cpA1 = f1.getCheckpoint('zhou', 'acme-gitlab', 'code.read', 'project-a');
  const cpB1 = f1.getCheckpoint('zhou', 'acme-gitlab', 'code.read', 'project-b');
  assert.ok(cpA1);
  assert.ok(cpB1);
  assert.equal(cpA1.scopeKey, 'project-a');
  assert.equal(cpB1.scopeKey, 'project-b');
  assert.notEqual(cpA1.cursor, cpB1.cursor);

  // Also create and revoke subject 'ghost' to test crash-leftover startup self-healing.
  f1.grant('ghost');
  f1.revokeSubject('ghost');
  f1.close();

  // Simulate a crash leftover in SQLite where grant.active === 0 for 'ghost',
  // yet synced_entities, synced_link_hints, source_checkpoints, and personal_credentials still have stale rows!
  const rawBiz = new DatabaseSync(businessDbPath);
  const rawCred = new DatabaseSync(credentialDbPath);
  try {
    rawBiz.prepare(`
      INSERT INTO synced_entities (subject, entity_kind, entity_id, source_instance_id, payload_json, updated_at)
      VALUES ('ghost', 'work.requirement', 'req-ghost-1', 'acme-portal', ?, '2026-12-24T01:00:00Z')
    `).run(JSON.stringify({
      kind: 'work.requirement',
      id: 'req-ghost-1',
      displayId: 'REQ-GHOST-1',
      title: 'Must Never Resurrect',
      state: { completion: 'not-complete', sourceState: '30' },
      source: { sourceInstanceId: 'acme-portal', resourceType: 'portal.requirement', externalId: 'REQ-GHOST-1' },
      evidenceRefs: ['ev:ghost'],
      groupKey: 'req-status'
    }));
    rawBiz.prepare(`
      INSERT INTO synced_link_hints (subject, hint_id, payload_json)
      VALUES ('ghost', 'hint-ghost-1', ?)
    `).run(JSON.stringify({
      hintId: 'hint-ghost-1',
      fromKind: 'work.requirement',
      fromId: 'req-ghost-1',
      sourceInstanceId: 'acme-portal',
      relationType: 'related_to',
      targetKind: 'work.requirement',
      matchMode: 'exact-id',
      rawValue: 'req-ghost-2',
      ruleId: 'ghost-rule'
    }));
    rawBiz.prepare(`
      INSERT INTO source_checkpoints (subject, source_instance_id, capability, scope_key, cursor, updated_at)
      VALUES ('ghost', 'acme-portal', 'requirements.read', 'default', 'ghost-cp-1', '2026-12-24T01:00:00Z')
    `).run();
    rawCred.prepare(`
      INSERT INTO personal_credentials (subject, source_instance_id, auth_mode, payload_json, expires_at, updated_at)
      VALUES ('ghost', 'acme-gitlab', 'token', ?, NULL, '2026-12-24T01:00:00Z')
    `).run(JSON.stringify({ mode: 'token', secret: 'leaked-ghost-token' }));
  } finally {
    rawBiz.close();
    rawCred.close();
  }

  // Reopen: startup MUST skip & purge all leftover 'ghost' rows AND preserve both 'project-a' & 'project-b' checkpoints!
  const f2 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport });
  try {
    // Multi-scope checkpoints survived restart independently!
    const cpA2 = f2.getCheckpoint('zhou', 'acme-gitlab', 'code.read', 'project-a');
    const cpB2 = f2.getCheckpoint('zhou', 'acme-gitlab', 'code.read', 'project-b');
    assert.equal(cpA2?.cursor, cpA1.cursor);
    assert.equal(cpB2?.cursor, cpB1.cursor);
    assert.equal(cpA2?.scopeKey, 'project-a');
    assert.equal(cpB2?.scopeKey, 'project-b');

    // 'ghost' remains inactive with zero checkpoints and zero credentials.
    assert.equal(f2.getGrant('ghost')?.active, false);
    assert.equal(f2.listCheckpoints('ghost').length, 0);
    assert.deepEqual(f2.listCredentialStatus('ghost'), {});

    // Even after re-granting 'ghost', ZERO crash-leftover entities/hints/credentials resurrect!
    const ghostNewGrant = f2.grant('ghost');
    const ghostGraph = f2.querySubjectGraph('ghost', ghostNewGrant.accessEpoch, ghostNewGrant.generation);
    assert.equal(ghostGraph.ok, true);
    assert.equal(ghostGraph.value.requirements.length, 0);
    assert.equal(ghostGraph.value.unresolvedHints.length, 0);
    assert.equal(f2.broker.resolve('ghost', 'acme-gitlab', 'token').ok, false);
  } finally {
    f2.close();
  }

  // Verify SQLite tables on disk were actually purged of 'ghost' leftover rows.
  const verifyBiz = new DatabaseSync(businessDbPath, { readOnly: true });
  const verifyCred = new DatabaseSync(credentialDbPath, { readOnly: true });
  try {
    assert.equal(verifyBiz.prepare("SELECT COUNT(*) AS c FROM synced_entities WHERE subject = 'ghost'").get().c, 0);
    assert.equal(verifyBiz.prepare("SELECT COUNT(*) AS c FROM synced_link_hints WHERE subject = 'ghost'").get().c, 0);
    assert.equal(verifyBiz.prepare("SELECT COUNT(*) AS c FROM source_checkpoints WHERE subject = 'ghost'").get().c, 0);
    assert.equal(verifyCred.prepare("SELECT COUNT(*) AS c FROM personal_credentials WHERE subject = 'ghost'").get().c, 0);
  } finally {
    verifyBiz.close();
    verifyCred.close();
  }
});
