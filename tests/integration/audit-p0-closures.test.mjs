import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  assembleEnterpriseSubstrate,
  buildSyncQueryForInstance,
  computeDynamicCalendarWindow,
  computeManifestDigest,
  createConfluencePlugin,
  createGitHubPlugin,
  createMattermostPlugin,
  createScopedHttpTransport,
  createUnifiedBusinessContext,
  deriveEndpointsForTopologyInstance,
  expandInstanceEndpoints,
  openPersistentAdapterFoundation,
  projectEnterpriseToNextGen
} from '../../packages/worknerve/src/index.ts';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import { createCorrelationEngine } from '../../packages/worknerve/src/domains/adapter/correlation-engine.ts';
import { validateAndMapNextGenObservation } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';
import {
  computeSha256Digest,
  runIndependentAdapterValidator
} from '../../packages/dsh-plugin/src/backend/adapter-packager.ts';
import { hotRegisterL2CustomModules } from '../../packages/dsh-plugin/src/backend/workshop-plugin/l2-hot-loader.ts';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ host: `127.0.0.1:${addr.port}`, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(resolve => server.close(() => resolve()));
}

// ============================================================================
// Test 1: P0-1 L2 Custom TS/ESM End-to-End
// ============================================================================
test('P0-1 E2E: L2 custom TypeScript module -> independent zero-env validator -> hot-register -> live HTTP read', async t => {
  let liveRequestUrl = '';
  const server = createServer((req, res) => {
    liveRequestUrl = req.url ?? '';
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/api/v2/custom-reqs') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        items: [
          {
            code: 'L2-REQ-01',
            title: '自研平台 L2 TypeScript 连接器实测需求',
            status: 'IN_PROGRESS',
            plannedDate: '2026-12-30'
          }
        ]
      }));
      return;
    }
    res.writeHead(404).end();
  });

  const srv = await listen(server);
  t.after(() => closeServer(server));

  const tsCustomSource = `
import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk';

interface CustomReqRow {
  code: string;
  title: string;
  status: string;
  plannedDate?: string;
}

export function createCustomL2Plugin() {
  return {
    manifest: {
      pluginId: 'enterprise.l2-ts-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public'],
      operations: [
        { key: 'custom.req.list', method: 'GET', readOnly: true, description: 'List custom L2 requirements' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'l2-reqs',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: 'l2/1',
          operationKeys: ['custom.req.list']
        }
      ],
      mapperVersion: 'l2-ts-map/1'
    },
    connector: {
      async check(ctx: { signal: AbortSignal }, port: { read: (op: string, params: Record<string, unknown>, sig: AbortSignal) => Promise<any> }) {
        const res = await port.read('custom.req.list', { page: 1 }, ctx.signal);
        if (!res.ok) return res;
        return { ok: true, value: { status: 'ok', serverVersion: 'l2-ts-2.0' } };
      },
      async readPage(ctx: { sourceInstanceId: string; signal: AbortSignal }, _req: unknown, port: { read: (op: string, params: Record<string, unknown>, sig: AbortSignal) => Promise<any> }) {
        const res = await port.read('custom.req.list', { page: 1 }, ctx.signal);
        if (!res.ok) return res;
        const body = res.value?.data ?? res.value;
        const rows: CustomReqRow[] = Array.isArray(body?.items) ? body.items : [];
        return {
          ok: true,
          value: {
            observations: rows.map((row: CustomReqRow) => ({
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'custom.requirement', externalId: row.code },
              record: row
            })),
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input: { observations: Array<{ source: any; record: any }>; sourceInstanceId: string }) {
        const requirements: any[] = [];
        for (const obs of input.observations) {
          const r = obs.record;
          if (!r || typeof r.code !== 'string' || typeof r.title !== 'string') continue;
          requirements.push({
            kind: 'work.requirement',
            id: input.sourceInstanceId + ':' + r.code,
            displayId: r.code,
            title: r.title,
            state: { phase: 'implementation', completion: 'not-complete', sourceState: String(r.status ?? 'OPEN') },
            ...(typeof r.plannedDate === 'string' ? { plannedDate: r.plannedDate } : {}),
            source: obs.source,
            evidenceRefs: ['custom:' + r.code],
            groupKey: 'custom-l2'
          });
        }
        return { requirements };
      }
    }
  };
}
`.trim();

  const moduleSha = computeSha256Digest(tsCustomSource);
  const entry = 'connectors/custom-l2.ts';
  const customModulesSource = { [entry]: tsCustomSource };

  const assembled = await assembleEnterpriseSubstrate({
    packageId: 'enterprise.l2-ts-demo',
    packageVersion: '1.0.0',
    plugins: [{ pluginId: 'enterprise.l2-ts-portal', pluginVersion: '1.0.0' }],
    customModules: [
      {
        moduleId: 'mod-l2-ts',
        pluginId: 'enterprise.l2-ts-portal',
        entry,
        exportName: 'createCustomL2Plugin',
        sha256: moduleSha,
        language: 'ts',
        groupKey: 'custom-l2'
      }
    ],
    topology: [
      {
        instanceId: 'inst-l2',
        sourceInstanceId: 'corp-l2',
        pluginId: 'enterprise.l2-ts-portal',
        pluginVersion: '1.0.0',
        label: 'L2 自研需求系统',
        authMode: 'public',
        allowedHosts: [srv.host],
        allowedOperations: ['custom.req.list'],
        scopeConfig: {
          baseUrl: srv.baseUrl,
          operations: {
            'custom.req.list': {
              method: 'GET',
              path: '/api/v2/custom-reqs',
              queryParams: { team: 'pay' }
            }
          }
        }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['ev-l2-ts']
  });
  assert.equal(assembled.ok, true);
  const manifest = assembled.value.manifest;

  // 1) Independent zero-env subprocess validator must PASS on TS custom module + holdout positive & counterexample cases
  const report = await runIndependentAdapterValidator({
    manifest,
    customModulesSource,
    holdoutCases: [
      {
        caseId: 'hc-pos',
        kind: 'positive',
        groupKey: 'custom-l2',
        pluginId: 'enterprise.l2-ts-portal',
        expectedMinItems: 1,
        input: { code: 'L2-HOLD-1', title: 'Valid item', status: 'OPEN' }
      },
      {
        caseId: 'hc-neg',
        kind: 'counterexample',
        groupKey: 'custom-l2',
        pluginId: 'enterprise.l2-ts-portal',
        expectReject: true,
        input: { broken: true }
      }
    ]
  });
  assert.equal(report.validatorMode, 'independent-subprocess');
  assert.equal(report.passed, true, JSON.stringify(report.cases));
  assert.equal(report.failedCases, 0);

  // 2) Hot-register L2 custom plugin + deriveEndpointsForTopologyInstance + live HTTP transport read
  const inst = manifest.topology[0];
  const endpoints = deriveEndpointsForTopologyInstance(inst);
  assert.ok(endpoints['corp-l2::custom.req.list'], 'scopeConfig.operations must derive trusted endpoint');
  const transport = createScopedHttpTransport({ endpoints });
  const foundation = createAdapterFoundation({ plugins: [], transport });

  const loaded = await hotRegisterL2CustomModules(manifest, foundation.pluginRegistry, { customModulesSource });
  t.after(() => {
    for (const item of loaded) item.dispose();
  });
  assert.equal(loaded.length, 1);

  const grant = foundation.broker.grant('zhou');
  const binding = foundation.bindTopologyInstance(inst, 'requirements.read');
  assert.equal(binding.ok, true);

  const chk = await foundation.checkInstanceConnection({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    runId: 'chk-l2',
    scopeKey: 'corp-l2',
    signal: new AbortController().signal
  });
  assert.equal(chk.ok, true);
  assert.equal(chk.value.serverVersion, 'l2-ts-2.0');

  const synced = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: 'sync-l2',
    scopeKey: 'corp-l2',
    signal: new AbortController().signal
  });
  assert.equal(synced.ok, true);
  assert.match(liveRequestUrl, /^\/api\/v2\/custom-reqs\?.*team=pay/);
  assert.equal(synced.value.mapped.requirements?.length, 1);
  assert.equal(synced.value.mapped.requirements[0].displayId, 'L2-REQ-01');
  assert.equal(synced.value.mapped.requirements[0].title, '自研平台 L2 TypeScript 连接器实测需求');
});

// ============================================================================
// Test 2: P0-2 / P0-4 Real Public Plugins -> CorrelationEngine -> Projector
// ============================================================================
test('P0-2/P0-4: Real Confluence + Mattermost + GitHub (dedup + headBranch/baseBranch) -> CorrelationEngine -> Projector', async () => {
  let githubRepoReadCalls = 0;
  const foundation = createAdapterFoundation({
    plugins: [createConfluencePlugin(), createMattermostPlugin(), createGitHubPlugin()],
    transport: async req => {
      if (req.operationKey === 'confluence.content.list') {
        return {
          ok: true,
          value: {
            data: {
              results: [
                {
                  id: '8801',
                  type: 'page',
                  status: 'current',
                  title: '#501 支付网关设计方案',
                  space: { key: 'PAY', name: 'Payment' },
                  version: { number: 2, when: '2026-12-22T08:00:00.000Z', by: { username: 'zhou' } },
                  _links: { webui: '/display/PAY/501' }
                }
              ],
              _links: { next: '/rest/api/content?spaceKey=PAY&start=10' }
            }
          }
        };
      }
      if (req.operationKey === 'mattermost.channel.posts.list') {
        return {
          ok: true,
          value: {
            data: {
              order: ['mm-post-01'],
              next_post_id: 'mm-post-02',
              posts: {
                'mm-post-01': {
                  id: 'mm-post-01',
                  user_id: 'u-zhou',
                  username: 'zhou',
                  create_at: Date.parse('2026-12-23T09:00:00Z'),
                  message: '#501 支付联调结论同步：主链路已通过'
                }
              }
            }
          }
        };
      }
      if (req.operationKey === 'github.repository.read') {
        githubRepoReadCalls += 1;
        return {
          ok: true,
          value: {
            repo: 'acme/pay-core',
            issues: [
              {
                number: 501,
                title: '支付网关跨行路由改造',
                state: 'OPEN',
                plannedDate: '2026-12-29',
                author: { login: 'zhou' }
              }
            ],
            pulls: [
              {
                number: 77,
                title: 'feat(#501): implement cross-bank routing',
                headBranch: 'feat/PAY-501',
                baseBranch: 'main',
                headSha: 'abc123456789',
                mergedAt: '2026-12-23T11:00:00Z',
                author: { login: 'zhou' }
              }
            ]
          }
        };
      }
      return { ok: false, error: { code: 'unsupported' } };
    }
  });

  const grant = foundation.broker.grant('zhou');
  const confInst = {
    instanceId: 'inst-conf',
    sourceInstanceId: 'corp-conf',
    pluginId: 'public.confluence',
    pluginVersion: '1.0.0',
    label: 'Confluence',
    authMode: 'public',
    allowedHosts: ['cwiki.local'],
    allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
    scopeConfig: { spaceKey: 'PAY', limit: 10 }
  };
  const mmInst = {
    instanceId: 'inst-mm',
    sourceInstanceId: 'corp-mm',
    pluginId: 'public.mattermost',
    pluginVersion: '1.0.0',
    label: 'Mattermost',
    authMode: 'public',
    allowedHosts: ['mm.local'],
    allowedOperations: ['mattermost.system.ping', 'mattermost.channel.posts.list'],
    scopeConfig: { channelId: 'ch-pay', perPage: 20 }
  };
  const ghInst = {
    instanceId: 'inst-gh',
    sourceInstanceId: 'corp-gh',
    pluginId: 'public.github',
    pluginVersion: '1.0.0',
    label: 'GitHub',
    authMode: 'public',
    allowedHosts: ['github.com'],
    allowedOperations: ['github.cli.check', 'github.repository.read'],
    scopeConfig: { repo: 'acme/pay-core' }
  };

  const ac = new AbortController();
  const confRes = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: foundation.bindTopologyInstance(confInst, 'requirements.read').value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: { spaceKey: 'PAY', limit: 10 } },
    runId: 'run-conf',
    scopeKey: 'corp-conf',
    signal: ac.signal
  });
  const mmRes = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: foundation.bindTopologyInstance(mmInst, 'tasks.read').value,
    request: { capabilityKey: 'tasks.read', mode: 'baseline', query: { channelId: 'ch-pay', perPage: 20 } },
    runId: 'run-mm',
    scopeKey: 'corp-mm',
    signal: ac.signal
  });
  const ghReqRes = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: foundation.bindTopologyInstance(ghInst, 'requirements.read').value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: { repo: 'acme/pay-core' } },
    runId: 'run-gh-1',
    scopeKey: 'corp-gh',
    signal: ac.signal
  });
  const ghCodeRes = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: foundation.bindTopologyInstance(ghInst, 'code.read').value,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { repo: 'acme/pay-core' } },
    runId: 'run-gh-2',
    scopeKey: 'corp-gh',
    signal: ac.signal
  });

  assert.equal(confRes.ok, true);
  assert.equal(mmRes.ok, true);
  assert.equal(ghReqRes.ok, true);
  assert.equal(ghCodeRes.ok, true);
  assert.equal(confRes.value.mapped.requirements, undefined);
  assert.equal(mmRes.value.mapped.tasks, undefined);
  assert.equal(mmRes.value.nextPageToken, '1');
  assert.equal(githubRepoReadCalls, 1, 'GitHub requirements.read + code.read must share one deduplicated readPage call');

  const pr = ghCodeRes.value.mapped.codeActivities?.[0];
  assert.ok(pr);
  assert.equal(pr.branch, 'feat/PAY-501');
  assert.equal(pr.targetBranch, 'main');

  const engine = createCorrelationEngine({
    rules: [
      {
        ruleId: 'issue-ref-link',
        version: '1',
        description: 'Match #NNN issue reference',
        fromKinds: ['code.merge-request', 'work.document', 'work.discussion'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        sourceField: 'title',
        pattern: '(#\\d+)',
        matchMode: 'exact-display-id',
        groupKey: 'links',
        evidenceRefs: ['ev-link']
      }
    ]
  });
  engine.ingest(confRes.value.mapped);
  engine.ingest(mmRes.value.mapped);
  engine.ingest(ghReqRes.value.mapped);
  engine.ingest(ghCodeRes.value.mapped);

  const corr = engine.recompute();
  const projected = projectEnterpriseToNextGen(corr, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou'
  });
  const validated = validateAndMapNextGenObservation(projected.snapshot);
  assert.equal(validated.status, 'ok', validated.status === 'invalid' ? validated.errors.join('\n') : '');

  // Only the real GitHub issue #501 is a requirement (ZERO fake Confluence requirements)
  assert.equal(projected.snapshot.requirements.length, 1);
  assert.equal(projected.snapshot.requirements[0].id, '501');

  // Confluence lands strictly in snapshot.documents
  assert.equal(projected.snapshot.documents.length, 1);
  assert.match(projected.snapshot.documents[0].title, /支付网关设计方案/);

  // Mattermost lands in discussion events, ZERO fake overdue standalone tasks
  assert.equal(projected.snapshot.standaloneTasks, undefined);
  const discEvt = projected.snapshot.events.find(e => e.type === 'discussion');
  assert.ok(discEvt, 'Mattermost post must project to a discussion event');
  assert.match(discEvt.label, /支付联调结论同步/);
});

// ============================================================================
// Test 3: P0-5/P0-6 J02-A Quarantine, CQRS Pure Read, PER-002 All 5 Rules,
// Seen Receipts Persistence, Asset Archive & SQLite Atomic Revocation
// ============================================================================
test('P0-5/P0-6: CQRS pure read, J02-A staged install & pending-verification quarantine, PER-002 all 5 rules, seenReceipts, archive & atomic revocation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wn-audit-p0-closures-'));
  const bizDb = join(dir, 'biz.sqlite');
  const credDb = join(dir, 'cred.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const mockPlugin = {
    manifest: {
      pluginId: 'enterprise.audit-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public'],
      operations: [{ key: 'audit.read', method: 'GET', readOnly: true, description: 'Read audit fixture items' }],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'audit-all',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: 'audit/1',
          operationKeys: ['audit.read']
        }
      ],
      mapperVersion: 'audit-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok', serverVersion: '1.0' } };
      },
      async readPage(ctx, _req, port) {
        const res = await port.read('audit.read', {}, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            observations: res.value.items.map(item => ({
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: item.resourceType, externalId: item.id },
              record: item
            })),
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const tasks = [];
        const documents = [];
        for (const obs of input.observations) {
          const r = obs.record;
          if (r.kind === 'work.requirement') requirements.push({ ...r, source: obs.source });
          else if (r.kind === 'work.task') tasks.push({ ...r, source: obs.source });
          else if (r.kind === 'work.document') documents.push({ ...r, source: obs.source, sourceInstanceId: obs.source.sourceInstanceId });
        }
        return { requirements, tasks, documents };
      }
    }
  };

  const buildManifest = version => ({
    formatVersion: '1',
    packageId: 'corp.audit.p0',
    packageVersion: version,
    scope: 'enterprise',
    sdkVersion: ADAPTER_SDK_VERSION,
    protocolVersion: '1.0.0-rc.2',
    plugins: [{ pluginId: 'enterprise.audit-portal', pluginVersion: '1.0.0' }],
    topology: [
      {
        instanceId: 'inst-main',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.audit-portal',
        pluginVersion: '1.0.0',
        label: '主业务平台',
        authMode: 'public',
        allowedHosts: ['portal.local'],
        allowedOperations: ['audit.read']
      },
      {
        instanceId: 'inst-noise',
        sourceInstanceId: 'noise-src',
        pluginId: 'enterprise.audit-portal',
        pluginVersion: '1.0.0',
        label: '噪声源',
        authMode: 'public',
        allowedHosts: ['noise.local'],
        allowedOperations: ['audit.read']
      }
    ],
    semantics: [
      {
        mappingId: 'sem-pay',
        version,
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        sourceField: 'status',
        targetField: 'state',
        valueMap: { OPEN: 'active' },
        groupKey: 'payments',
        evidenceRefs: ['ev-sem']
      }
    ],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    layers: [],
    fixtures: [],
    evidenceRefs: [`ev-${version}`]
  });

  let includePostBaselineDelta = false;
  const transport = async req => {
    if (req.sourceInstanceId === 'portal-main') {
      const items = [
        {
          kind: 'work.requirement',
          resourceType: 'requirement',
          id: 'PAY-01',
          displayId: 'PAY-01',
          title: '核心支付清结算改造',
          state: { phase: 'implementation', completion: 'not-complete', sourceState: 'OPEN' },
          plannedDate: '2026-12-28',
          ownerRef: 'zhou',
          evidenceRefs: ['ev-pay-01'],
          groupKey: 'payments'
        },
        {
          kind: 'work.requirement',
          resourceType: 'requirement',
          id: 'OPS-01',
          displayId: 'OPS-01',
          title: '值班监控大盘治理',
          state: { phase: 'operations', completion: 'not-complete', sourceState: 'OPEN' },
          plannedDate: '2026-12-30',
          ownerRef: 'zhou',
          evidenceRefs: ['ev-ops-01'],
          groupKey: 'ops'
        },
        {
          kind: 'work.task',
          resourceType: 'task',
          id: 'TASK-OPS-1',
          displayId: 'TASK-OPS-1',
          taskType: 'ops-check',
          title: '证书巡检子任务',
          requirementRef: 'PAY-01',
          state: { phase: 'operations', completion: 'not-complete', sourceState: 'OPEN' },
          plannedDate: '2026-12-27',
          ownerRef: 'zhou',
          evidenceRefs: ['ev-task-ops-1'],
          groupKey: 'ops'
        },
        {
          kind: 'work.document',
          resourceType: 'confluence.page',
          id: 'doc-pay-1',
          entityId: 'doc-pay-1',
          title: 'PAY-01 架构设计说明',
          version: '2',
          updatedAt: '2026-12-23T08:00:00Z',
          linkedEntityIds: ['PAY-01'],
          evidenceRefs: ['ev-doc-1'],
          groupKey: 'ops'
        }
      ];
      if (includePostBaselineDelta) {
        items.push({
          kind: 'work.document',
          resourceType: 'confluence.page',
          id: 'doc-pay-delta-1',
          entityId: 'doc-pay-delta-1',
          title: 'PAY-01 联调变更补充说明',
          version: '1',
          updatedAt: '2026-12-24T12:30:00Z',
          linkedEntityIds: ['PAY-01'],
          evidenceRefs: ['ev-doc-delta-1'],
          groupKey: 'ops'
        });
      }
      return {
        ok: true,
        value: { items }
      };
    }
    return {
      ok: true,
      value: {
        items: [
          {
            kind: 'work.requirement',
            resourceType: 'requirement',
            id: 'NOISE-01',
            displayId: 'NOISE-01',
            title: '无关噪声需求',
            state: { phase: 'discovery', completion: 'not-complete', sourceState: 'OPEN' },
            plannedDate: '2026-12-31',
            ownerRef: 'lin',
            evidenceRefs: ['ev-noise-1'],
            groupKey: 'ops'
          }
        ]
      }
    };
  };

  const v1 = buildManifest('1.0.0');
  const v2 = buildManifest('2.0.0');
  const v3 = buildManifest('3.0.0');
  const digestV1 = await computeManifestDigest(v1);
  const digestV2 = await computeManifestDigest(v2);
  const digestV3 = await computeManifestDigest(v3);
  const fixedNow = '2026-12-24T12:00:00.000Z';

  const f1 = await openPersistentAdapterFoundation({
    businessDbPath: bizDb,
    credentialDbPath: credDb,
    plugins: [mockPlugin],
    transport,
    nowIso: () => fixedNow
  });
  try {
    const ubc = createUnifiedBusinessContext(f1, { nowIso: () => fixedNow });
    const inst1 = await ubc.installWithRollback(v1, {
      approvedDigest: digestV1,
      approvedBy: 'maintainer',
      approvedAt: fixedNow
    });
    assert.equal(inst1.ok, true);

    const grant = f1.grant('zhou');
    for (const inst of v1.topology) {
      const b = f1.bindTopologyInstance(inst, 'requirements.read');
      assert.equal(b.ok, true);
      const s = await f1.syncInstancePage({
        subject: 'zhou',
        accessEpoch: grant.accessEpoch,
        generation: grant.generation,
        binding: b.value,
        request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
        runId: `run-${inst.sourceInstanceId}`,
        scopeKey: inst.sourceInstanceId,
        signal: new AbortController().signal
      });
      assert.equal(s.ok, true);
    }

    // 1) CQRS Pure Read: repeated queryWorkspace performs ZERO SQLite writes & deterministic commit revision
    const revBefore = f1.getCommitRevision('zhou');
    const spyDb = new DatabaseSync(bizDb, { readOnly: true });
    const dataVerBefore = Number(spyDb.prepare('PRAGMA data_version').get().data_version);
    const q1 = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    const q2 = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    const dataVerAfter = Number(spyDb.prepare('PRAGMA data_version').get().data_version);
    spyDb.close();
    assert.equal(q1.ok, true);
    assert.equal(q2.ok, true);
    assert.equal(dataVerAfter, dataVerBefore, 'CQRS pure read must perform ZERO SQLite writes');
    assert.equal(f1.getCommitRevision('zhou'), revBefore);
    assert.equal(q1.value.snapshot.version, revBefore);
    assert.equal(q2.value.snapshot.version, revBefore);
    assert.equal(q1.value.snapshot.digest, q2.value.snapshot.digest);
    assert.equal(q1.value.unreadCount, 0, 'First-Sync Silent Baseline must keep unreadCount === 0 after initial baseline sync');

    // 2) J02-A Quarantine + Staged installWithRollback rejection + pending-verification upgrade
    const fb = ubc.submitFeedback('zhou', grant.accessEpoch, grant.generation, {
      summary: 'payments 映射口径偏差',
      category: 'enterprise-semantic',
      groupKey: 'payments'
    });
    assert.equal(fb.ok, true);
    assert.equal(fb.value.quarantinedGroupKey, 'payments');
    assert.equal(ubc.listQuarantines().find(q => q.groupKey === 'payments')?.status, 'active');

    const failedUpgrade = await ubc.installWithRollback(
      v2,
      { approvedDigest: digestV2, approvedBy: 'maintainer', approvedAt: fixedNow },
      async () => ({ ok: false, reason: 'synthetic verification failure' })
    );
    assert.equal(failedUpgrade.ok, false);
    assert.equal(failedUpgrade.rolledBack, true);
    assert.equal(failedUpgrade.restoredPackageVersion, '1.0.0');
    assert.equal(failedUpgrade.markedKnownBadDigest, digestV2);
    assert.equal(f1.listInstalledPackages().find(p => p.scope === 'enterprise')?.packageVersion, '1.0.0');
    assert.equal(ubc.listQuarantines().find(q => q.groupKey === 'payments')?.status, 'active');

    const validUpgrade = await ubc.installWithRollback(
      v3,
      { approvedDigest: digestV3, approvedBy: 'maintainer', approvedAt: fixedNow },
      async () => ({ ok: true })
    );
    assert.equal(validUpgrade.ok, true);
    assert.deepEqual(validUpgrade.pendingQuarantines, ['payments']);
    assert.deepEqual(validUpgrade.clearedQuarantines, []);
    assert.equal(ubc.listQuarantines().find(q => q.groupKey === 'payments')?.status, 'pending-verification');

    // Still quarantined while pending-verification!
    const qPending = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    assert.equal(qPending.ok, true);
    assert.equal(qPending.value.snapshot.requirements.some(r => r.id === 'PAY-01'), false);
    assert.equal(qPending.value.snapshot.dataQuality?.quarantinedGroups.some(q => q.groupKey === 'payments'), true);

    // Recover quarantined group -> PAY-01 reappears
    assert.equal(ubc.recoverQuarantinedGroup('payments', 'verified post-upgrade'), true);
    const qRecovered = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    assert.equal(qRecovered.ok, true);
    assert.equal(qRecovered.value.snapshot.requirements.some(r => r.id === 'PAY-01'), true);
    assert.equal(qRecovered.value.snapshot.dataQuality?.quarantinedGroups.length, 0);

    // 3) PER-002 All 5 Rules + deletePerceptionRule
    assert.equal(f1.upsertPerceptionRule('zhou', grant.accessEpoch, grant.generation, {
      ruleId: 'r-mute', kind: 'mute-source', target: 'noise-src', reason: 'mute noise'
    }).ok, true);
    assert.equal(f1.upsertPerceptionRule('zhou', grant.accessEpoch, grant.generation, {
      ruleId: 'r-alias', kind: 'label-alias', target: 'PAY-01', value: '支付核心别名', reason: 'alias'
    }).ok, true);
    assert.equal(f1.upsertPerceptionRule('zhou', grant.accessEpoch, grant.generation, {
      ruleId: 'r-pin', kind: 'pin-target', target: 'PAY-01', reason: 'pin'
    }).ok, true);
    assert.equal(f1.upsertPerceptionRule('zhou', grant.accessEpoch, grant.generation, {
      ruleId: 'r-highlight', kind: 'highlight-task-type', target: 'ops-check', value: '运维巡检', reason: 'highlight'
    }).ok, true);
    assert.equal(f1.upsertPerceptionRule('zhou', grant.accessEpoch, grant.generation, {
      ruleId: 'r-focus', kind: 'focus-filter', target: 'PAY-01', reason: 'focus'
    }).ok, true);

    const qRules = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    assert.equal(qRules.ok, true);
    assert.equal(qRules.value.snapshot.requirements.some(r => r.id === 'NOISE-01'), false, 'mute-source must hide noise-src');
    assert.equal(qRules.value.snapshot.requirements.find(r => r.id === 'PAY-01')?.title, '支付核心别名');
    assert.ok(qRules.value.mapLayers.some(l => l.id === 'per-pinned-targets' && l.targets.length > 0));
    assert.ok(qRules.value.mapLayers.some(l => l.id === 'per-highlight-task-type' && l.targets.some(x => x.id === 'TASK-OPS-1')));
    assert.ok(qRules.value.mapLayers.some(l => l.id === 'per-focus-filter' && l.targets.length > 0));

    // deletePerceptionRule reverts label-alias
    const delRes = ubc.deletePerceptionRule('zhou', grant.accessEpoch, grant.generation, 'r-alias');
    assert.equal(delRes.ok, true);
    assert.equal(delRes.value.deleted, true);
    const qAfterDel = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    assert.equal(qAfterDel.ok, true);
    assert.equal(qAfterDel.value.snapshot.requirements.find(r => r.id === 'PAY-01')?.title, '核心支付清结算改造');

    // 4) First-Sync Silent Baseline + Post-baseline delta unread + persisted seenReceipts across close/reopen
    assert.equal(
      qAfterDel.value.unreadCount,
      0,
      'First-Sync Silent Baseline must suppress unread notices for untouched initial baseline entities'
    );

    includePostBaselineDelta = true;
    const portalInst = v3.topology.find(inst => inst.sourceInstanceId === 'portal-main');
    assert.ok(portalInst, 'portal-main topology instance must exist');
    const deltaBind = f1.bindTopologyInstance(portalInst, 'requirements.read');
    assert.equal(deltaBind.ok, true);
    const deltaSync = await f1.syncInstancePage({
      subject: 'zhou',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: deltaBind.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-portal-main-delta-1',
      scopeKey: portalInst.sourceInstanceId,
      signal: new AbortController().signal
    });
    assert.equal(deltaSync.ok, true);

    const qDelta = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    assert.equal(qDelta.ok, true);
    assert.ok((qDelta.value.unreadCount ?? 0) > 0, 'Expected post-baseline delta to surface unread notices');
    for (const notice of qDelta.value.unread ?? []) {
      const rec = ubc.recordSeenReceipt('zhou', grant.accessEpoch, grant.generation, notice.receipt);
      assert.equal(rec.ok, true);
    }
    const qSeen = ubc.queryWorkspace('zhou', grant.accessEpoch, grant.generation, { nowIso: fixedNow });
    assert.equal(qSeen.ok, true);
    assert.equal(qSeen.value.unreadCount, 0);

    // Save session binding & archive manifest before restart
    assert.equal(f1.saveSessionBinding('zhou', grant.accessEpoch, grant.generation, {
      sessionId: 'sess-pay-1',
      targetKind: 'requirement',
      targetId: 'PAY-01',
      requirementId: 'PAY-01',
      workspacePath: '/repo/pay-core',
      status: 'confirmed',
      confidence: 0.95,
      payloadJson: JSON.stringify({ branch: 'feat/PAY-01' })
    }).ok, true);

    f1.archiveAssetManifest({
      packageId: v3.packageId,
      version: v3.packageVersion,
      manifestDigest: digestV3,
      manifestJson: JSON.stringify(v3),
      validationReportJson: JSON.stringify({ passed: true, totalCases: 2 }),
      archivedAt: fixedNow
    });
  } finally {
    f1.close();
  }

  // Reopen SQLite -> verify persisted seenReceipts, archived manifest & atomic revocation
  const f2 = await openPersistentAdapterFoundation({
    businessDbPath: bizDb,
    credentialDbPath: credDb,
    plugins: [mockPlugin],
    transport,
    nowIso: () => fixedNow
  });
  try {
    const ubc2 = createUnifiedBusinessContext(f2, { nowIso: () => fixedNow });
    const grant2 = f2.getGrant('zhou');
    assert.ok(grant2 && grant2.active);

    const qReopened = ubc2.queryWorkspace('zhou', grant2.accessEpoch, grant2.generation, { nowIso: fixedNow });
    assert.equal(qReopened.ok, true);
    assert.equal(qReopened.value.unreadCount, 0, 'seenReceipts must persist across SQLite close/reopen');
    const seenAfterReopen = f2.listSeenReceipts('zhou', grant2.accessEpoch, grant2.generation);
    assert.equal(seenAfterReopen.ok, true);
    assert.ok(seenAfterReopen.value.length > 0, 'Expected recorded seenReceipts to survive SQLite close/reopen');

    const archived = f2.loadArchivedAssetManifest(digestV3);
    assert.ok(archived);
    assert.equal(archived.packageId, v3.packageId);
    assert.equal(archived.version, '3.0.0');
    assert.equal(JSON.parse(archived.manifestJson).packageVersion, '3.0.0');
    assert.equal(JSON.parse(archived.validationReportJson).passed, true);

    // Atomic revocation clears session_bindings + seen_receipts + perception_rules & anonymizes feedback_triage
    f2.revokeSubject('zhou');
  } finally {
    f2.close();
  }

  const rawDb = new DatabaseSync(bizDb, { readOnly: true });
  try {
    const count = (table, subjectVal) =>
      Number(rawDb.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE subject = ?`).get(subjectVal).c);
    assert.equal(count('session_bindings', 'zhou'), 0);
    assert.equal(count('seen_receipts', 'zhou'), 0);
    assert.equal(count('personal_perception_rules', 'zhou'), 0);
    assert.equal(count('feedback_triage', 'zhou'), 0);
    assert.ok(count('feedback_triage', '[revoked]') >= 1, 'feedback_triage.subject must be anonymized to [revoked]');
  } finally {
    rawDb.close();
  }
});

// ============================================================================
// Test 4: P1-1/P1-2 Same-Host 3xx, Cross-Host Fail-Closed, 404 not-found,
// 429 Retry, GitLab/Jenkins/Portal Endpoints & Dynamic Calendar Window
// ============================================================================
test('P1-1/P1-2: Same-host 307, cross-host fail-closed (0 hits), 404 not-found, 429 retry, endpoint pagination & dynamic calendar window', async t => {
  let crossHostHits = 0;
  let flaky429Hits = 0;

  const evilServer = createServer((_req, res) => {
    crossHostHits += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ leaked: true }));
  });
  const evilSrv = await listen(evilServer);
  t.after(() => closeServer(evilServer));

  const mainServer = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/same-307') {
      res.writeHead(307, { location: '/same-target' });
      res.end();
      return;
    }
    if (url.pathname === '/same-target') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ hopped: true }));
      return;
    }
    if (url.pathname === '/cross-307') {
      res.writeHead(307, { location: `${evilSrv.baseUrl}/steal` });
      res.end();
      return;
    }
    if (url.pathname === '/missing') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: 'not found' }));
      return;
    }
    if (url.pathname === '/flaky-429') {
      flaky429Hits += 1;
      if (flaky429Hits === 1) {
        res.writeHead(429, { 'retry-after': '0' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ retried: true }));
      return;
    }
    res.writeHead(404).end();
  });
  const mainSrv = await listen(mainServer);
  t.after(() => closeServer(mainServer));

  const transport = createScopedHttpTransport({
    endpoints: {
      's1::same.redir': { method: 'GET', baseUrl: mainSrv.baseUrl, buildRequest: () => ({ path: '/same-307' }) },
      's1::cross.redir': { method: 'GET', baseUrl: mainSrv.baseUrl, buildRequest: () => ({ path: '/cross-307' }) },
      's1::missing.read': { method: 'GET', baseUrl: mainSrv.baseUrl, buildRequest: () => ({ path: '/missing' }) },
      's1::flaky.429': { method: 'GET', baseUrl: mainSrv.baseUrl, buildRequest: () => ({ path: '/flaky-429' }) }
    }
  });

  const ac = new AbortController();
  const sameRes = await transport({
    sourceInstanceId: 's1', operationKey: 'same.redir', params: {},
    allowedHosts: [mainSrv.host], credential: { mode: 'public' }, signal: ac.signal
  });
  assert.equal(sameRes.ok, true);
  assert.equal(sameRes.value.data.hopped, true);

  const crossRes = await transport({
    sourceInstanceId: 's1', operationKey: 'cross.redir', params: {},
    allowedHosts: [mainSrv.host], credential: { mode: 'public' }, signal: ac.signal
  });
  assert.equal(crossRes.ok, false);
  assert.equal(crossRes.error.code, 'transient');
  assert.equal(crossHostHits, 0, 'Cross-host 307 redirect must fail closed with ZERO target hits');

  const notFoundRes = await transport({
    sourceInstanceId: 's1', operationKey: 'missing.read', params: {},
    allowedHosts: [mainSrv.host], credential: { mode: 'public' }, signal: ac.signal
  });
  assert.equal(notFoundRes.ok, false);
  assert.equal(notFoundRes.error.code, 'not-found');

  const retryRes = await transport({
    sourceInstanceId: 's1', operationKey: 'flaky.429', params: {},
    allowedHosts: [mainSrv.host], credential: { mode: 'public' }, signal: ac.signal
  });
  assert.equal(retryRes.ok, true);
  assert.equal(retryRes.value.data.retried, true);
  assert.equal(flaky429Hits, 2);

  // GitLab MR/commits pagination (&page={page})
  const glEndpoints = expandInstanceEndpoints('gl-1', {
    baseUrl: 'https://git.corp.local',
    pluginId: 'public.gitlab',
    scopeConfig: { perPage: 25 }
  });
  assert.match(glEndpoints['gl-1::gitlab.merge_requests.list'].buildRequest({ project: 'pay/core', page: 3 }).path, /&page=3(?:&|$)/);
  assert.match(glEndpoints['gl-1::gitlab.commits.list'].buildRequest({ project: 'pay/core', page: 4 }).path, /&page=4(?:&|$)/);

  // Jenkins bounded build slice {0,20}
  const jkEndpoints = expandInstanceEndpoints('jk-1', {
    baseUrl: 'https://ci.corp.local',
    pluginId: 'public.jenkins'
  });
  assert.match(jkEndpoints['jk-1::jenkins.job.builds.list'].buildRequest({ job: 'pay/sit' }).path, /\{0,20\}$/);

  // Declarative GET portal preserves { page, pageSize } query params
  const portalEndpoints = expandInstanceEndpoints('portal-1', {
    baseUrl: 'https://portal.corp.local',
    pluginId: 'enterprise.demo-portal',
    scopeConfig: {
      reqEndpoint: { method: 'GET', path: '/api/reqs' },
      todoEndpoint: { method: 'GET', path: '/api/todos' }
    }
  });
  const portalReqPath = portalEndpoints['portal-1::portal.req.query'].buildRequest({ page: 2, pageSize: 30 }).path;
  assert.match(portalReqPath, /^\/api\/reqs\?/);
  assert.match(portalReqPath, /(?:^|[?&])page=2(?:&|$)/);
  assert.match(portalReqPath, /(?:^|[?&])pageSize=30(?:&|$)/);

  // Dynamic non-hardcoded calendar windows anchored to injected clock
  const win2028 = computeDynamicCalendarWindow('2028-06-15T00:00:00Z', 'Asia/Shanghai');
  const win2029 = computeDynamicCalendarWindow('2029-01-10T00:00:00Z', 'Asia/Shanghai');
  assert.equal(win2028.from, '2028-05-16');
  assert.equal(win2028.through, '2028-12-12');
  assert.notEqual(win2028.from, win2029.from);

  const calQuery = buildSyncQueryForInstance(
    {
      instanceId: 'inst-cal',
      sourceInstanceId: 'cal-1',
      pluginId: 'public.ical',
      pluginVersion: '1.0.0',
      label: 'Calendar',
      authMode: 'public',
      allowedHosts: ['cal.corp.local'],
      allowedOperations: ['calendar.feed.read'],
      scopeConfig: { businessTimeZone: 'Asia/Shanghai' }
    },
    'calendar.read',
    { nowIso: '2028-06-15T00:00:00Z' }
  );
  assert.equal(calQuery.from, '2028-05-16');
  assert.equal(calQuery.through, '2028-12-12');
});
