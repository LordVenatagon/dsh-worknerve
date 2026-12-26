import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  analyzeEnterpriseAskMap,
  computeManifestDigest,
  createScopedHttpTransport,
  createUnifiedBusinessContext,
  matchEntityInPrompt,
  openPersistentAdapterFoundation,
  projectEnterpriseToNextGen
} from '../../packages/worknerve/src/index.ts';
import { project as projectWorkbenchView } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';

async function makeTempDir(prefix) {
  const base = await realpath(tmpdir());
  return mkdtemp(join(base, prefix));
}

function listenServer(server) {
  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({
        port: addr.port,
        host: `127.0.0.1:${addr.port}`,
        baseUrl: `http://127.0.0.1:${addr.port}`
      });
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

function pad4(n) {
  return String(n).padStart(4, '0');
}

function createScaleEnterprisePlugins() {
  const portalPlugin = {
    manifest: {
      pluginId: 'enterprise.sim08.portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['browser-session', 'token'],
      operations: [
        { key: 'portal.requirements.page', method: 'GET', readOnly: true, description: 'Paginated requirements' },
        { key: 'portal.tasks.page', method: 'GET', readOnly: true, description: 'Paginated tasks' },
        { key: 'portal.documents.page', method: 'GET', readOnly: true, description: 'Paginated documents' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'sim08-reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'sim08/1',
          operationKeys: ['portal.requirements.page']
        },
        {
          key: 'tasks.read',
          streamKey: 'sim08-tasks',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'sim08/1',
          operationKeys: ['portal.tasks.page']
        },
        {
          key: 'documents.read',
          streamKey: 'sim08-docs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'sim08/1',
          operationKeys: ['portal.documents.page']
        }
      ],
      mapperVersion: 'sim08-portal/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok', serverVersion: 'sim08-portal-1.0' } };
      },
      async readPage(ctx, req, port) {
        const opByCap = {
          'requirements.read': { op: 'portal.requirements.page', resourceType: 'requirement' },
          'tasks.read': { op: 'portal.tasks.page', resourceType: 'task' },
          'documents.read': { op: 'portal.documents.page', resourceType: 'wiki.page' }
        };
        const spec = opByCap[req.capabilityKey];
        if (!spec) {
          return { ok: false, error: { code: 'invalid-data', message: `Unsupported capability ${req.capabilityKey}` } };
        }
        const res = await port.read(spec.op, { cursor: req.checkpoint ?? '0' }, ctx.signal);
        if (!res.ok) return res;
        const payload = res.value?.data ?? res.value;
        return {
          ok: true,
          value: {
            observations: (payload.items ?? []).map(item => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: spec.resourceType,
                externalId: item.displayId ?? item.id,
                ...(item.revision ? { revision: item.revision } : {})
              },
              record: item
            })),
            candidateCheckpoint: payload.nextCursor ?? payload.checkpoint ?? 'done',
            ...(payload.hasMore && payload.nextCursor ? { nextPageToken: payload.nextCursor } : {}),
            coverage: payload.hasMore ? 'partial' : 'complete'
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
          if (r._kind === 'requirement') {
            requirements.push({
              kind: 'work.requirement',
              id: r.id,
              displayId: r.displayId,
              title: r.title,
              state: r.state,
              ...(r.plannedDate ? { plannedDate: r.plannedDate } : {}),
              ...(r.actualDate ? { actualDate: r.actualDate } : {}),
              ...(r.ownerRef ? { ownerRef: r.ownerRef } : {}),
              ...(r.rawMeta ? { rawMeta: r.rawMeta } : {}),
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey ?? 'portal-reqs'
            });
          } else if (r._kind === 'task') {
            tasks.push({
              kind: r.entityKind ?? 'work.task',
              id: r.id,
              displayId: r.displayId,
              ...(r.taskType ? { taskType: r.taskType } : {}),
              title: r.title,
              state: r.state,
              ...(r.requirementRef ? { requirementRef: r.requirementRef } : {}),
              ...(r.plannedDate ? { plannedDate: r.plannedDate } : {}),
              ...(r.actualDate ? { actualDate: r.actualDate } : {}),
              ...(r.ownerRef ? { ownerRef: r.ownerRef } : {}),
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey ?? 'portal-tasks'
            });
          } else if (r._kind === 'document') {
            documents.push({
              kind: 'work.document',
              id: r.id,
              entityId: r.id,
              sourceInstanceId: obs.source.sourceInstanceId,
              resourceType: obs.source.resourceType,
              title: r.title,
              ...(r.body ? { summary: r.body } : {}),
              version: r.version ?? '1',
              updatedAt: r.updatedAt ?? '2026-12-26T08:00:00Z',
              ...(r.author ? { author: r.author } : {}),
              ...(r.url ? { url: r.url } : {}),
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey ?? 'portal-docs'
            });
          }
        }
        return { requirements, tasks, documents };
      }
    }
  };

  const codePlugin = {
    manifest: {
      pluginId: 'enterprise.sim08.code',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [
        { key: 'code.commits.page', method: 'GET', readOnly: true, description: 'Paginated code commits' }
      ],
      capabilities: [
        {
          key: 'code.read',
          streamKey: 'sim08-commits',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'sim08/1',
          operationKeys: ['code.commits.page']
        }
      ],
      mapperVersion: 'sim08-code/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok', serverVersion: 'sim08-code-1.0' } };
      },
      async readPage(ctx, req, port) {
        const res = await port.read('code.commits.page', { cursor: req.checkpoint ?? '0' }, ctx.signal);
        if (!res.ok) return res;
        const payload = res.value?.data ?? res.value;
        return {
          ok: true,
          value: {
            observations: (payload.items ?? []).map(item => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'gitlab.commit',
                externalId: item.commitSha ?? item.id
              },
              record: item
            })),
            candidateCheckpoint: payload.nextCursor ?? payload.checkpoint ?? 'done',
            ...(payload.hasMore && payload.nextCursor ? { nextPageToken: payload.nextCursor } : {}),
            coverage: payload.hasMore ? 'partial' : 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          codeActivities: input.observations.map(obs => {
            const r = obs.record;
            return {
              kind: 'code.commit',
              id: r.id,
              repository: r.repository ?? 'acme/core-ledger',
              branch: r.branch,
              commitSha: r.commitSha,
              title: r.title,
              mergedAt: r.mergedAt,
              authorRef: r.authorRef,
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey ?? 'code-commits'
            };
          })
        };
      }
    }
  };

  const ciPlugin = {
    manifest: {
      pluginId: 'enterprise.sim08.ci',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [
        { key: 'ci.builds.page', method: 'GET', readOnly: true, description: 'Paginated CI builds' }
      ],
      capabilities: [
        {
          key: 'deployments.read',
          streamKey: 'sim08-builds',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'sim08/1',
          operationKeys: ['ci.builds.page']
        }
      ],
      mapperVersion: 'sim08-ci/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok', serverVersion: 'sim08-ci-1.0' } };
      },
      async readPage(ctx, req, port) {
        const res = await port.read('ci.builds.page', { cursor: req.checkpoint ?? '0' }, ctx.signal);
        if (!res.ok) return res;
        const payload = res.value?.data ?? res.value;
        return {
          ok: true,
          value: {
            observations: (payload.items ?? []).map(item => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'jenkins.build',
                externalId: item.id
              },
              record: item
            })),
            candidateCheckpoint: payload.nextCursor ?? payload.checkpoint ?? 'done',
            ...(payload.hasMore && payload.nextCursor ? { nextPageToken: payload.nextCursor } : {}),
            coverage: payload.hasMore ? 'partial' : 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          deliveryRecords: input.observations.map(obs => {
            const r = obs.record;
            return {
              kind: 'delivery.build',
              id: r.id,
              jobName: r.jobName,
              buildNumber: r.buildNumber,
              environment: r.environment ?? 'SIT',
              status: r.status,
              branch: r.branch,
              commitSha: r.commitSha,
              observedAt: r.observedAt,
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey ?? 'ci-builds'
            };
          })
        };
      }
    }
  };

  return [portalPlugin, codePlugin, ciPlugin];
}

function buildScaleDataset() {
  const groups = ['payments', 'clearing', 'risk', 'ledger'];
  const owners = ['zhou.lan', 'lin.xiao', 'zhao.qing', 'chen.yu', 'wu.bo', 'su.min'];
  const activePhases = ['discovery', 'design', 'implementation', 'verification', 'release'];

  const requirements = [];
  const tasks = [];
  const commits = [];
  const builds = [];

  for (let i = 1; i <= 500; i += 1) {
    const code = `REQ-${pad4(i)}`;
    const id = `req-${pad4(i)}`;
    const groupKey = groups[(i - 1) % groups.length];
    const ownerRef = owners[(i - 1) % owners.length];
    const isHistorical = i >= 499; // 498 active (1..498) + 2 historical/completed (499, 500)

    const dayOffset = (i % 24) - 6; // mix of overdue (< 2026-12-26) and upcoming dates
    const plannedMs = Date.parse('2026-12-26T00:00:00Z') + dayOffset * 86_400_000;
    const plannedDate = isHistorical
      ? (i === 499 ? '2026-12-12' : '2026-12-15')
      : new Date(plannedMs).toISOString().slice(0, 10);

    const title = i === 500
      ? 'REQ-0500 历史年终总账归档与审计核销闭环 [ITEM-500-HISTORICAL]'
      : i === 499
        ? 'REQ-0499 历史清结算双活演练归档 [ITEM-499-HISTORICAL]'
        : `${code} 核心业务连续性与跨源对账流水线 #${i}`;

    requirements.push({
      _kind: 'requirement',
      id,
      displayId: code,
      title,
      state: isHistorical
        ? { completion: 'complete', phase: 'release', sourceState: 'RELEASED' }
        : {
            completion: 'not-complete',
            phase: activePhases[(i - 1) % activePhases.length],
            sourceState: 'IN_PROGRESS'
          },
      plannedDate,
      ...(isHistorical ? { actualDate: plannedDate } : {}),
      ownerRef,
      groupKey,
      evidenceRefs: [`ev-req-${pad4(i)}`]
    });

    // 2 linked tasks per requirement -> 1,000 linked tasks total
    const taskIdxA = (i - 1) * 2 + 1;
    const taskIdxB = (i - 1) * 2 + 2;
    const isBlockedSample = !isHistorical && i <= 20;

    tasks.push({
      _kind: 'task',
      id: `task-${pad4(taskIdxA)}`,
      displayId: `TASK-${pad4(taskIdxA)}`,
      title: `${code} 实施子任务 A · 核心协议与幂等校验`,
      taskType: 'implementation',
      requirementRef: code,
      state: isHistorical
        ? { completion: 'complete', phase: 'implementation', sourceState: 'DONE' }
        : { completion: 'not-complete', phase: 'implementation', sourceState: 'IN_DEV' },
      plannedDate,
      ...(isHistorical ? { actualDate: plannedDate } : {}),
      ownerRef,
      groupKey,
      evidenceRefs: [`ev-task-${pad4(taskIdxA)}`]
    });

    tasks.push({
      _kind: 'task',
      id: `task-${pad4(taskIdxB)}`,
      displayId: `TASK-${pad4(taskIdxB)}`,
      title: `${code} 验证子任务 B · 联调回归与门禁签收`,
      taskType: 'verification',
      requirementRef: code,
      state: isHistorical
        ? { completion: 'complete', phase: 'verification', sourceState: 'DONE' }
        : isBlockedSample
          ? { completion: 'not-complete', phase: 'blocked', sourceState: 'BLOCKED' }
          : { completion: 'not-complete', phase: 'verification', sourceState: 'READY' },
      plannedDate,
      ...(isHistorical ? { actualDate: plannedDate } : {}),
      ownerRef: owners[i % owners.length],
      groupKey,
      evidenceRefs: [`ev-task-${pad4(taskIdxB)}`]
    });
  }

  // 250 code commits correlated across REQ-0001..REQ-0249 + REQ-0500
  for (let c = 1; c <= 250; c += 1) {
    const reqNum = c === 250 ? 500 : c;
    const reqCode = `REQ-${pad4(reqNum)}`;
    commits.push({
      id: `commit-${pad4(c)}`,
      repository: 'acme/core-ledger',
      branch: `feat/${reqCode}-slice`,
      commitSha: `c0de${pad4(c)}aabbccdd`,
      title: `feat(${reqCode}): commit evidence #${c} for ${reqCode}`,
      mergedAt: '2026-12-25T10:00:00Z',
      authorRef: owners[c % owners.length],
      groupKey: 'code-commits',
      evidenceRefs: [`ev-commit-${pad4(c)}`]
    });
  }

  // 250 CI build/delivery evidence records correlated across REQ-0251..REQ-0500
  for (let b = 1; b <= 250; b += 1) {
    const reqNum = 250 + b;
    const reqCode = `REQ-${pad4(reqNum)}`;
    builds.push({
      id: `build-${pad4(b)}`,
      jobName: 'core-ledger-sit',
      buildNumber: 1000 + b,
      environment: 'SIT',
      status: !reqNum || (reqNum <= 260 && reqNum < 499) ? 'failed' : 'succeeded',
      branch: `origin/feat/${reqCode}-slice`,
      commitSha: `b11d${pad4(b)}eeff0011`,
      observedAt: '2026-12-25T12:00:00Z',
      groupKey: 'ci-builds',
      evidenceRefs: [`ev-build-${pad4(b)}`]
    });
  }

  return { requirements, tasks, commits, builds };
}

function buildEnterpriseScaleManifest(host) {
  const baseUrl = `http://${host}`;
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.sim08',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      { pluginId: 'enterprise.sim08.portal', pluginVersion: '1.0.0' },
      { pluginId: 'enterprise.sim08.code', pluginVersion: '1.0.0' },
      { pluginId: 'enterprise.sim08.ci', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-portal',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.sim08.portal',
        pluginVersion: '1.0.0',
        label: 'Acme 需求与研发任务门户',
        authMode: 'browser-session',
        allowedHosts: [host],
        allowedOperations: ['portal.requirements.page', 'portal.tasks.page', 'portal.documents.page'],
        scopeConfig: { baseUrl }
      },
      {
        instanceId: 'inst-code',
        sourceInstanceId: 'gitlab-scale',
        pluginId: 'enterprise.sim08.code',
        pluginVersion: '1.0.0',
        label: 'Acme GitLab 核心代码仓',
        authMode: 'token',
        allowedHosts: [host],
        allowedOperations: ['code.commits.page'],
        scopeConfig: { baseUrl }
      },
      {
        instanceId: 'inst-ci',
        sourceInstanceId: 'jenkins-scale',
        pluginId: 'enterprise.sim08.ci',
        pluginVersion: '1.0.0',
        label: 'Acme Jenkins 持续交付网关',
        authMode: 'token',
        allowedHosts: [host],
        allowedOperations: ['ci.builds.page'],
        scopeConfig: { baseUrl }
      }
    ],
    semantics: [],
    correlationRules: [
      {
        ruleId: 'corr-commit-req',
        version: '1',
        description: 'Correlate code commits to requirements by exact display ID',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        sourceField: 'title',
        pattern: '(REQ-(?:[0-9]{4}|[A-Z]+-[0-9]{2}))',
        matchMode: 'exact-display-id',
        groupKey: 'code-commits',
        evidenceRefs: ['sim08-rule-commit']
      },
      {
        ruleId: 'corr-build-req',
        version: '1',
        description: 'Correlate CI builds to requirements by branch display ID',
        fromKinds: ['delivery.build'],
        targetKind: 'work.requirement',
        relationType: 'verifies',
        sourceField: 'branch',
        pattern: '(REQ-(?:[0-9]{4}|[A-Z]+-[0-9]{2}))',
        matchMode: 'exact-display-id',
        groupKey: 'ci-builds',
        evidenceRefs: ['sim08-rule-build']
      }
    ],
    identityRules: [],
    standards: [
      {
        standardId: 'std-sim08-trace',
        version: '1.0.0',
        category: 'git-commit',
        title: '提交关联 REQ 编号',
        summary: '所有变更须关联正式需求号',
        rules: ['feat(REQ-XXXX): summary']
      }
    ],
    authorities: [
      {
        authorityId: 'auth-portal-reqs',
        version: '1',
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        authoritativeFields: ['title', 'state', 'plannedDate'],
        nonAuthoritativeFields: ['ownerRef'],
        groupKey: 'payments',
        evidenceRefs: ['sim08-auth']
      }
    ],
    consumptionHints: [],
    layers: [],
    fixtures: [],
    evidenceRefs: ['sim08-suite']
  };
}

// ============================================================================
// 1. P-01 / SIM-08 Target-Load Scale Benchmark (500 reqs + 1,500 tasks/evidence)
// ============================================================================

test('P-01 / SIM-08 Target-Load Scale Benchmark: 500 requirements (498 active + 2 historical) + 1,500 linked tasks/evidence across multi-source SQLite WAL sync, projector, filtered queries, search, and bounded traversal', async t => {
  const workDir = await makeTempDir('wn-sim08-scale-');
  const businessDbPath = join(workDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(workDir, 'personal-credentials.sqlite');

  const dataset = buildScaleDataset();
  assert.equal(dataset.requirements.length, 500);
  assert.equal(dataset.tasks.length, 1000);
  assert.equal(dataset.commits.length, 250);
  assert.equal(dataset.builds.length, 250);

  const paginate = (list, cursorStr, pageSize) => {
    const offset = Math.max(0, Number.parseInt(cursorStr || '0', 10) || 0);
    const items = list.slice(offset, offset + pageSize);
    const nextOffset = offset + items.length;
    const hasMore = nextOffset < list.length;
    return {
      items,
      hasMore,
      nextCursor: hasMore ? String(nextOffset) : `cp-final-${list.length}`
    };
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const cursor = url.searchParams.get('cursor') ?? '0';
    const send = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/api/portal/requirements') {
      if (!String(req.headers.cookie ?? '').includes('PORTAL_SID=scale-ok')) {
        return send(401, { error: 'unauthenticated' });
      }
      return send(200, paginate(dataset.requirements, cursor, 100));
    }
    if (url.pathname === '/api/portal/tasks') {
      if (!String(req.headers.cookie ?? '').includes('PORTAL_SID=scale-ok')) {
        return send(401, { error: 'unauthenticated' });
      }
      return send(200, paginate(dataset.tasks, cursor, 200));
    }
    if (url.pathname === '/api/gitlab/commits') {
      if (req.headers['private-token'] !== 'tok-gitlab-scale') {
        return send(401, { error: 'unauthenticated' });
      }
      return send(200, paginate(dataset.commits, cursor, 125));
    }
    if (url.pathname === '/api/jenkins/builds') {
      if (req.headers.authorization !== 'Bearer tok-jenkins-scale') {
        return send(401, { error: 'unauthenticated' });
      }
      return send(200, paginate(dataset.builds, cursor, 125));
    }
    return send(404, { error: 'not-found' });
  });

  const srv = await listenServer(server);
  let foundation;
  t.after(async () => {
    try { foundation?.close(); } catch {}
    await closeServer(server);
    await rm(workDir, { recursive: true, force: true });
  });

  const transport = createScopedHttpTransport({
    timeoutMs: 10_000,
    maxBytes: 4 * 1024 * 1024,
    endpoints: {
      'portal-main::portal.requirements.page': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        buildRequest: params => ({ path: `/api/portal/requirements?cursor=${encodeURIComponent(String(params.cursor ?? '0'))}` })
      },
      'portal-main::portal.tasks.page': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        buildRequest: params => ({ path: `/api/portal/tasks?cursor=${encodeURIComponent(String(params.cursor ?? '0'))}` })
      },
      'gitlab-scale::code.commits.page': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: params => ({ path: `/api/gitlab/commits?cursor=${encodeURIComponent(String(params.cursor ?? '0'))}` })
      },
      'jenkins-scale::ci.builds.page': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        tokenHeader: 'bearer',
        buildRequest: params => ({ path: `/api/jenkins/builds?cursor=${encodeURIComponent(String(params.cursor ?? '0'))}` })
      }
    }
  });

  const fixedNowIso = () => '2026-12-26T09:00:00Z';
  const fixedClock = () => Date.parse('2026-12-26T09:00:00Z');

  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: createScaleEnterprisePlugins(),
    transport,
    clock: fixedClock,
    nowIso: fixedNowIso
  });
  const ubc = createUnifiedBusinessContext(foundation, { nowIso: fixedNowIso });

  const manifest = buildEnterpriseScaleManifest(srv.host);
  const digest = await computeManifestDigest(manifest);
  const installRes = await foundation.installAssetPackage(manifest, {
    approvedDigest: digest,
    approvedBy: 'maintainer-sim08',
    approvedAt: fixedNowIso()
  });
  assert.equal(installRes.ok, true);

  const subject = 'scale-operator';
  const grant = foundation.grant(subject);
  foundation.setCredential(subject, 'portal-main', {
    mode: 'browser-session',
    cookieHeader: 'PORTAL_SID=scale-ok',
    expiresAt: '2026-12-31T23:59:59Z'
  });
  foundation.setCredential(subject, 'gitlab-scale', {
    mode: 'token',
    secret: 'tok-gitlab-scale'
  });
  foundation.setCredential(subject, 'jenkins-scale', {
    mode: 'token',
    secret: 'tok-jenkins-scale'
  });

  const [portalInst, codeInst, ciInst] = manifest.topology;
  const reqBinding = foundation.bindTopologyInstance(portalInst, 'requirements.read');
  const taskBinding = foundation.bindTopologyInstance(portalInst, 'tasks.read');
  const codeBinding = foundation.bindTopologyInstance(codeInst, 'code.read');
  const ciBinding = foundation.bindTopologyInstance(ciInst, 'deployments.read');
  assert.ok(reqBinding.ok && taskBinding.ok && codeBinding.ok && ciBinding.ok);

  const rssBefore = process.memoryUsage().rss;
  const ac = new AbortController();

  async function drainPaginatedCapability(binding, capabilityKey, expectedPages) {
    let checkpoint;
    let pages = 0;
    while (pages < 20) {
      pages += 1;
      const res = await foundation.syncInstancePage({
        subject,
        accessEpoch: grant.accessEpoch,
        generation: grant.generation,
        binding,
        request: {
          capabilityKey,
          mode: 'baseline',
          ...(checkpoint ? { checkpoint } : {})
        },
        runId: `sim08-${capabilityKey}-p${pages}`,
        scopeKey: 'default',
        signal: ac.signal
      });
      assert.equal(res.ok, true, `Expected page ${pages} of ${capabilityKey} to succeed: ${JSON.stringify(res)}`);
      checkpoint = res.value.nextPageToken ?? res.value.candidateCheckpoint;
      if (res.value.coverage === 'complete') break;
    }
    assert.equal(pages, expectedPages, `Expected ${expectedPages} pages for ${capabilityKey}, ran ${pages}`);
  }

  const syncStart = performance.now();
  await drainPaginatedCapability(reqBinding.value, 'requirements.read', 5);
  await drainPaginatedCapability(taskBinding.value, 'tasks.read', 5);
  await drainPaginatedCapability(codeBinding.value, 'code.read', 2);
  await drainPaginatedCapability(ciBinding.value, 'deployments.read', 2);
  const syncMs = Number((performance.now() - syncStart).toFixed(2));

  // Verify SQLite WAL persistence & zero dropped records directly in enterprise-adapter.sqlite
  {
    const db = new DatabaseSync(businessDbPath, { readOnly: true });
    try {
      const journalMode = String(db.prepare('PRAGMA journal_mode').get().journal_mode).toLowerCase();
      assert.equal(journalMode, 'wal');
      const rows = db.prepare(
        'SELECT entity_kind AS kind, COUNT(*) AS cnt FROM synced_entities WHERE subject = ? GROUP BY entity_kind ORDER BY entity_kind'
      ).all(subject);
      const countsByKind = Object.fromEntries(rows.map(r => [r.kind, Number(r.cnt)]));
      assert.deepEqual(countsByKind, {
        'code.commit': 250,
        'delivery.build': 250,
        'work.requirement': 500,
        'work.task': 1000
      });
    } finally {
      db.close();
    }
  }

  // Measure pure EnterpriseNextGenProjector timing on the 2,000-entity correlated graph
  const graphRes = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
  assert.equal(graphRes.ok, true);
  assert.equal(graphRes.value.requirements.length, 500);
  assert.equal(graphRes.value.tasks.length, 1000);
  assert.equal(graphRes.value.codeActivities.length, 250);
  assert.equal(graphRes.value.deliveryRecords.length, 250);
  assert.equal(graphRes.value.relations.length, 500, 'All 250 commits + 250 builds should correlate cleanly');

  const projStart = performance.now();
  const directProjected = projectEnterpriseToNextGen(graphRes.value, [], [], {
    sourceRevision: foundation.getCommitRevision(subject),
    observedAt: fixedNowIso(),
    businessTimeZone: 'Asia/Singapore',
    subjectPersonId: 'zhou.lan'
  });
  const projectionMs = Number((performance.now() - projStart).toFixed(2));
  assert.equal(directProjected.snapshot.requirements.length, 500);

  // Measure formal BusinessContextService queryWorkspace timing
  const queryStart = performance.now();
  const wsRes = ubc.queryWorkspace(subject, grant.accessEpoch, grant.generation, {
    subjectPersonId: 'zhou.lan'
  });
  const queryWorkspaceMs = Number((performance.now() - queryStart).toFixed(2));
  assert.equal(wsRes.ok, true);

  const snapshot = wsRes.value.snapshot;
  assert.equal(snapshot.requirements.length, 500, 'Must project all 500 requirements with zero drops');
  assert.equal(snapshot.stats.requirements, 500);
  assert.equal(snapshot.stats.activeRequirements, 498, 'Exact active count must be 498');
  assert.equal(snapshot.stats.completedRequirements, 2, 'Exact historical/completed count must be 2');
  assert.equal(snapshot.requirements.filter(r => r.lifecycle === 'active').length, 498);
  assert.equal(snapshot.requirements.filter(r => r.lifecycle === 'completed').length, 2);
  assert.equal(snapshot.stats.tasks, 1000, 'All 1,000 linked tasks must be projected');
  assert.equal(snapshot.stats.standaloneTasks, 0);
  assert.equal(snapshot.stats.evidence, 500, 'All 250 code commits + 250 CI builds must project as 500 evidence records');
  assert.equal(snapshot.stats.tasks + snapshot.stats.evidence, 1500, 'Exact 1,500 linked tasks + evidence records');

  // Measure Filtered Queries + Keyword Search (including item #500 and historical items)
  const filterSearchStart = performance.now();
  const view = projectWorkbenchView(snapshot);
  const activeRows = view.filtered('active');
  const completedRows = view.filtered('completed');
  const allRows = view.filtered('all');
  const blockedRows = view.filtered('blocked');
  const lateRows = view.filtered('late');

  assert.equal(allRows.length, 500);
  assert.equal(activeRows.length, 498);
  assert.equal(completedRows.length, 2);
  assert.deepEqual(completedRows.map(x => x.r.id).sort(), ['REQ-0499', 'REQ-0500']);
  assert.equal(blockedRows.length, 20);
  assert.ok(lateRows.length > 0);

  // Keyword search over indexed places (including item #500, historical #499, and linked task #1000)
  const searchPlaces = needle => {
    const q = needle.toLowerCase();
    return [...view.places.values()].filter(p => p.keywords.includes(q));
  };
  const hit500ByCode = searchPlaces('req-0500');
  assert.ok(hit500ByCode.some(p => p.kind === 'requirement' && p.id === 'REQ-0500'), 'Keyword search must locate item #500');
  const hit500ByHistoricalTag = searchPlaces('item-500-historical');
  assert.equal(hit500ByHistoricalTag.filter(p => p.kind === 'requirement').length, 1);
  assert.equal(hit500ByHistoricalTag.find(p => p.kind === 'requirement').id, 'REQ-0500');
  assert.ok(hit500ByHistoricalTag.every(p => p.req === 'REQ-0500'));
  const hit499Historical = searchPlaces('item-499-historical');
  assert.equal(hit499Historical.filter(p => p.kind === 'requirement').length, 1);
  assert.equal(hit499Historical.find(p => p.kind === 'requirement').id, 'REQ-0499');
  assert.ok(hit499Historical.every(p => p.req === 'REQ-0499'));
  const hitTask1000 = searchPlaces('task-1000');
  assert.ok(hitTask1000.some(p => p.kind === 'task' && p.id === 'TASK-1000'));

  // Headless Business Context Q&A / entity matching on 500-item snapshot
  const matched500 = matchEntityInPrompt(snapshot, '查看 REQ-0500 的历史归档证据');
  assert.ok(matched500 && matched500.id === 'REQ-0500');
  const askCompleted = analyzeEnterpriseAskMap({ snapshot }, { prompt: '已完成的历史需求有哪些' });
  assert.equal(askCompleted.ok, true);
  assert.equal(askCompleted.mapAction.kind, 'apply-filter');
  if (askCompleted.mapAction.kind === 'apply-filter') {
    assert.equal(askCompleted.mapAction.filter, 'completed');
  }
  const filterAndSearchMs = Number((performance.now() - filterSearchStart).toFixed(2));

  // Measure Bounded Graph Traversal (item #500 neighborhood + budget truncation)
  const traverseStart = performance.now();
  const trav500 = ubc.traverse(subject, grant.accessEpoch, grant.generation, 'REQ-0500', {
    maxDepth: 2,
    maxEntities: 25
  });
  const travTruncated = ubc.traverse(subject, grant.accessEpoch, grant.generation, 'REQ-0500', {
    maxDepth: 2,
    maxEntities: 3
  });
  const traverseMs = Number((performance.now() - traverseStart).toFixed(2));

  assert.equal(trav500.ok, true);
  assert.equal(trav500.value.rootId, 'req-0500');
  assert.equal(trav500.value.truncated, false);
  const reachedIds = new Set(trav500.value.nodes.map(n => n.id));
  assert.ok(reachedIds.has('req-0500'));
  assert.ok(reachedIds.has('task-0999') && reachedIds.has('task-1000'), 'Traversal must reach both linked tasks of REQ-0500');
  assert.ok(reachedIds.has('commit-0250'), 'Traversal must reach correlated code commit of REQ-0500');
  assert.ok(reachedIds.has('build-0250'), 'Traversal must reach correlated CI build of REQ-0500');

  assert.equal(travTruncated.ok, true);
  assert.equal(travTruncated.value.nodes.length, 3);
  assert.equal(travTruncated.value.truncated, true);

  const rssAfter = process.memoryUsage().rss;
  const rssDeltaMb = Number(((rssAfter - rssBefore) / (1024 * 1024)).toFixed(2));

  console.log(
    `[SIM-08 P-01 BENCHMARK] entities=2000 (reqs=500 [498 active / 2 historical], linkedTasks=1000, evidence=500) | ` +
    `syncMs=${syncMs}ms | projectionMs=${projectionMs}ms | queryWorkspaceMs=${queryWorkspaceMs}ms | ` +
    `filterAndSearchMs=${filterAndSearchMs}ms | traverseMs=${traverseMs}ms | rssDeltaMb=${rssDeltaMb}MB`
  );

  // Engineering budget assertions
  assert.ok(syncMs < 8_000, `Multi-source SQLite WAL sync (${syncMs}ms) exceeded 8000ms budget`);
  assert.ok(projectionMs < 2_500, `EnterpriseNextGenProjector (${projectionMs}ms) exceeded 2500ms budget`);
  assert.ok(queryWorkspaceMs < 3_000, `BusinessContextService.queryWorkspace (${queryWorkspaceMs}ms) exceeded 3000ms budget`);
  assert.ok(filterAndSearchMs < 1_000, `Filtered queries + keyword search (${filterAndSearchMs}ms) exceeded 1000ms budget`);
  assert.ok(traverseMs < 500, `Bounded graph traversal (${traverseMs}ms) exceeded 500ms budget`);
  assert.ok(rssDeltaMb < 256, `RSS delta (${rssDeltaMb}MB) exceeded 256MB budget`);
});

// ============================================================================
// 2. FR-09 Headless / UI-Closed Business Context Consumption & Epoch Fencing
// ============================================================================

test('FR-09 Headless Business Context Consumption: serves query, traverse, evidence, capabilities, and feedback with zero Workbench UI, strict two-subject isolation, and immediate accessEpoch revocation fencing', async t => {
  const workDir = await makeTempDir('wn-fr09-headless-');
  const businessDbPath = join(workDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(workDir, 'personal-credentials.sqlite');

  const transport = async (req, cred) => {
    const tok = cred?.mode === 'token' ? cred.secret : cred?.mode === 'browser-session' ? cred.cookieHeader : '';
    if (tok.includes('alice')) {
      if (req.operationKey === 'portal.requirements.page') {
        return {
          ok: true,
          value: {
            hasMore: false,
            checkpoint: 'cp-alice-req-1',
            items: [
              {
                _kind: 'requirement',
                id: 'req-alpha-01',
                displayId: 'REQ-ALPHA-01',
                title: 'Alice 跨境清算主通道架构升级',
                state: { completion: 'not-complete', phase: 'verification', sourceState: 'IN_QA' },
                plannedDate: '2026-12-29',
                ownerRef: 'alice.chen',
                groupKey: 'payments',
                evidenceRefs: ['ev-alpha-req-01']
              }
            ]
          }
        };
      }
      if (req.operationKey === 'portal.tasks.page') {
        return {
          ok: true,
          value: {
            hasMore: false,
            checkpoint: 'cp-alice-task-1',
            items: [
              {
                _kind: 'task',
                id: 'task-alpha-01',
                displayId: 'TASK-ALPHA-01',
                title: 'Alice 联调幂等切流核对',
                taskType: 'verification',
                requirementRef: 'REQ-ALPHA-01',
                state: { completion: 'not-complete', phase: 'verification', sourceState: 'IN_QA' },
                plannedDate: '2026-12-28',
                ownerRef: 'alice.chen',
                groupKey: 'payments',
                evidenceRefs: ['ev-alpha-task-01']
              }
            ]
          }
        };
      }
      if (req.operationKey === 'code.commits.page') {
        return {
          ok: true,
          value: {
            hasMore: false,
            checkpoint: 'cp-alice-code-1',
            items: [
              {
                id: 'commit-alpha-01',
                branch: 'feat/REQ-ALPHA-01-settlement',
                commitSha: 'aa11bb22cc33',
                title: 'feat(REQ-ALPHA-01): deterministic settlement lock',
                mergedAt: '2026-12-25T08:00:00Z',
                authorRef: 'alice.chen',
                groupKey: 'code-commits',
                evidenceRefs: ['ev-alpha-commit-01']
              }
            ]
          }
        };
      }
    }

    if (tok.includes('bob')) {
      if (req.operationKey === 'portal.requirements.page') {
        return {
          ok: true,
          value: {
            hasMore: false,
            checkpoint: 'cp-bob-req-1',
            items: [
              {
                _kind: 'requirement',
                id: 'req-beta-01',
                displayId: 'REQ-BETA-01',
                title: 'Bob 风控实时黑名单拦截引擎',
                state: { completion: 'not-complete', phase: 'implementation', sourceState: 'IN_DEV' },
                plannedDate: '2026-12-30',
                ownerRef: 'bob.wu',
                groupKey: 'risk-only',
                evidenceRefs: ['ev-beta-req-01']
              }
            ]
          }
        };
      }
    }

    return { ok: true, value: { hasMore: false, checkpoint: 'cp-empty', items: [] } };
  };

  let foundation;
  t.after(async () => {
    try { foundation?.close(); } catch {}
    await rm(workDir, { recursive: true, force: true });
  });

  const nowIso = () => '2026-12-26T10:00:00Z';
  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: createScaleEnterprisePlugins(),
    transport,
    clock: () => Date.parse('2026-12-26T10:00:00Z'),
    nowIso
  });

  // Headless BusinessContextService instantiated directly with ZERO Workbench UI mounted
  const ubc = createUnifiedBusinessContext(foundation, { nowIso });
  const manifest = buildEnterpriseScaleManifest('127.0.0.1:19090');
  const digest = await computeManifestDigest(manifest);
  assert.equal(
    (await foundation.installAssetPackage(manifest, {
      approvedDigest: digest,
      approvedBy: 'maintainer-fr09',
      approvedAt: nowIso()
    })).ok,
    true
  );

  const aliceGrant = foundation.grant('alice');
  const bobGrant = foundation.grant('bob');

  foundation.setCredential('alice', 'portal-main', {
    mode: 'browser-session',
    cookieHeader: 'SID=alice-headless',
    expiresAt: '2026-12-30T00:00:00Z'
  });
  foundation.setCredential('alice', 'gitlab-scale', { mode: 'token', secret: 'tok-alice-code' });
  foundation.setCredential('bob', 'portal-main', {
    mode: 'browser-session',
    cookieHeader: 'SID=bob-headless',
    expiresAt: '2026-12-30T00:00:00Z'
  });

  const reqBinding = foundation.bindTopologyInstance(manifest.topology[0], 'requirements.read');
  const taskBinding = foundation.bindTopologyInstance(manifest.topology[0], 'tasks.read');
  const codeBinding = foundation.bindTopologyInstance(manifest.topology[1], 'code.read');
  const ac = new AbortController();

  for (const [subj, g, bindings] of [
    ['alice', aliceGrant, [
      [reqBinding.value, 'requirements.read'],
      [taskBinding.value, 'tasks.read'],
      [codeBinding.value, 'code.read']
    ]],
    ['bob', bobGrant, [[reqBinding.value, 'requirements.read']]]
  ]) {
    for (const [b, cap] of bindings) {
      const r = await foundation.syncInstancePage({
        subject: subj,
        accessEpoch: g.accessEpoch,
        generation: g.generation,
        binding: b,
        request: { capabilityKey: cap, mode: 'baseline' },
        runId: `fr09-${subj}-${cap}`,
        scopeKey: 'default',
        signal: ac.signal
      });
      assert.equal(r.ok, true);
    }
  }

  // Subject-scoped host artifact & personal layer for alice vs bob
  assert.equal(
    foundation.recordHostArtifact('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
      artifactId: 'art-alice-branch-1',
      sessionId: 'dsh-sess-alice',
      workspaceId: 'ws-settlement',
      targetId: 'req-alpha-01',
      kind: 'branch',
      label: 'feat/REQ-ALPHA-01-settlement',
      ref: 'refs/heads/feat/REQ-ALPHA-01-settlement',
      observedAt: nowIso()
    }).ok,
    true
  );
  assert.equal(
    foundation.upsertPersonalLayer('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
      layerId: 'alice-qa-track',
      version: '1',
      title: 'Alice 专属验收轨',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 50,
      groupKey: 'personal-alice',
      filter: { entityKinds: ['work.requirement'] }
    }).ok,
    true
  );
  assert.equal(
    foundation.upsertPersonalLayer('bob', bobGrant.accessEpoch, bobGrant.generation, {
      layerId: 'bob-risk-track',
      version: '1',
      title: 'Bob 专属风控轨',
      presentation: 'badge-alert',
      defaultVisible: true,
      order: 50,
      groupKey: 'personal-bob',
      filter: { entityKinds: ['work.requirement'] }
    }).ok,
    true
  );

  // (1) query: headless workspace query + two-subject isolation
  const aliceQuery = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  const bobQuery = ubc.queryWorkspace('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(aliceQuery.ok, true);
  assert.equal(bobQuery.ok, true);
  assert.deepEqual(aliceQuery.value.snapshot.requirements.map(r => r.id), ['REQ-ALPHA-01']);
  assert.deepEqual(bobQuery.value.snapshot.requirements.map(r => r.id), ['REQ-BETA-01']);
  assert.ok(aliceQuery.value.mapLayers.some(l => l.id.includes('alice-qa-track')));
  assert.equal(aliceQuery.value.mapLayers.some(l => l.id.includes('bob-risk-track')), false);
  assert.equal(bobQuery.value.mapLayers.some(l => l.id.includes('alice-qa-track')), false);
  assert.equal(aliceQuery.value.snapshot.hostArtifacts?.length, 1);
  assert.equal(bobQuery.value.snapshot.hostArtifacts?.length ?? 0, 0);

  // (2) traverse: headless graph traversal + cross-subject non-leakage
  const aliceTrav = ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'REQ-ALPHA-01', {
    maxDepth: 2,
    maxEntities: 10
  });
  assert.equal(aliceTrav.ok, true);
  assert.deepEqual(
    aliceTrav.value.nodes.map(n => n.id).sort(),
    ['commit-alpha-01', 'req-alpha-01', 'task-alpha-01']
  );
  assert.equal(aliceTrav.value.hostArtifacts.length, 1);
  const aliceCrossTrav = ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'REQ-BETA-01');
  assert.equal(aliceCrossTrav.ok, false, 'Alice must never traverse Bob entities');

  // (3) evidence: field-level provenance + cross-subject non-leakage
  const aliceEv = ubc.evidence('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'REQ-ALPHA-01');
  assert.equal(aliceEv.ok, true);
  assert.equal(aliceEv.value.entityId, 'req-alpha-01');
  assert.equal(aliceEv.value.sourceHealth, 'fresh');
  assert.equal(aliceEv.value.fieldProvenance.title.authoritative, true);
  assert.equal(aliceEv.value.fieldProvenance.ownerRef.authoritative, false);
  assert.deepEqual(aliceEv.value.evidenceRefs, ['ev-alpha-req-01']);
  assert.equal(aliceEv.value.hostArtifacts.length, 1);
  const bobCrossEv = ubc.evidence('bob', bobGrant.accessEpoch, bobGrant.generation, 'REQ-ALPHA-01');
  assert.equal(bobCrossEv.ok, false, 'Bob must never read Alice evidence');

  // (4) capabilities: headless installation, trust, personalAuth, runtimeHealth
  const aliceCaps = ubc.capabilities('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  const bobCaps = ubc.capabilities('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(aliceCaps.ok, true);
  assert.equal(bobCaps.ok, true);
  assert.equal(aliceCaps.value.installation.installed, true);
  assert.equal(aliceCaps.value.trust.verified, true);
  assert.equal(aliceCaps.value.trust.digest, digest);
  const aliceAuth = Object.fromEntries(aliceCaps.value.personalAuth.map(a => [a.sourceInstanceId, a.status]));
  const bobAuth = Object.fromEntries(bobCaps.value.personalAuth.map(a => [a.sourceInstanceId, a.status]));
  assert.equal(aliceAuth['gitlab-scale'], 'ready');
  assert.equal(bobAuth['gitlab-scale'], 'action-required', 'Alice token must never leak to Bob auth status');

  // (5) feedback: PER-002 personal perception rule + secret scrubbing
  const fakeInlineToken = ['glpat', 'fr09headlesssecret9988'].join('-');
  const fbPersonal = ubc.submitFeedback('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
    category: 'personal-preference',
    targetId: 'REQ-ALPHA-01',
    summary: `把 REQ-ALPHA-01 别名设为重点清算 (token ${fakeInlineToken})`,
    perceptionRule: {
      kind: 'label-alias',
      target: 'REQ-ALPHA-01',
      value: 'Alice 重点清算升级'
    }
  });
  assert.equal(fbPersonal.ok, true);
  assert.equal(fbPersonal.value.feedback.status, 'confirmed-local');
  assert.equal(fbPersonal.value.feedback.summary.includes('fr09headlesssecret9988'), false, 'Inline secret must be scrubbed');
  const aliceAfterAlias = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(aliceAfterAlias.ok, true);
  assert.equal(aliceAfterAlias.value.snapshot.requirements[0].title, 'Alice 重点清算升级');

  // Immediate fail-closed revocation (accessEpoch fencing)
  ubc.leaveSpace('alice');

  assert.deepEqual(
    ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation).error?.code,
    'revoked'
  );
  assert.deepEqual(
    ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'REQ-ALPHA-01').error?.code,
    'revoked'
  );
  assert.deepEqual(
    ubc.evidence('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'REQ-ALPHA-01').error?.code,
    'revoked'
  );
  assert.deepEqual(
    ubc.capabilities('alice', aliceGrant.accessEpoch, aliceGrant.generation).error?.code,
    'revoked'
  );
  assert.deepEqual(
    ubc.submitFeedback('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
      summary: '撤权后晚到写入必须拒绝'
    }).error?.code,
    'revoked'
  );

  // Re-granting alice advances accessEpoch; stale epoch-1 token MUST still fail closed, and Bob is completely unaffected!
  const aliceRegrant = foundation.grant('alice');
  assert.notEqual(aliceRegrant.accessEpoch, aliceGrant.accessEpoch);
  assert.equal(
    ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation).error?.code,
    'revoked',
    'Stale accessEpoch must fail closed even after re-grant'
  );
  const aliceFreshEmpty = ubc.queryWorkspace('alice', aliceRegrant.accessEpoch, aliceRegrant.generation);
  assert.equal(aliceFreshEmpty.ok, true);
  assert.equal(aliceFreshEmpty.value.snapshot.requirements.length, 0, 'Revocation must purge prior subject entities');

  const bobStillOk = ubc.queryWorkspace('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(bobStillOk.ok, true);
  assert.deepEqual(bobStillOk.value.snapshot.requirements.map(r => r.id), ['REQ-BETA-01']);
});

// ============================================================================
// 3. Malicious Payload Backend Safety (XSS, SQLi, 200-char CJK/Latin)
// ============================================================================

test('Malicious Payload Backend Safety: <script>, <img onerror>, SQL injection quotes, and 200-char CJK/Latin strings persist across SQLite WAL reopen and project as inert literal strings with zero SQL errors or corruption', async t => {
  const workDir = await makeTempDir('wn-sim08-malicious-');
  const businessDbPath = join(workDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(workDir, 'personal-credentials.sqlite');

  const XSS_SCRIPT = '<script>alert(1)</script>';
  const XSS_IMG = '<img src=x onerror="window.__xss=1">';
  const SQLI_QUOTES = "'; DROP TABLE synced_entities; DROP TABLE personal_custom_layers; -- \" OR '1'='1";
  const CJK_LATIN_SEED = '【核心账务安全压力回归】CrossBorderSettlement_2026_高并发幂等对账与异常熔断核销_';
  const LONG_200_CJK_LATIN = CJK_LATIN_SEED.repeat(5).slice(0, 200);
  assert.equal(LONG_200_CJK_LATIN.length, 200, 'Expected exact 200-char CJK/Latin string');

  const MALICIOUS_REQ_TITLE = `${XSS_SCRIPT} ${XSS_IMG} ${SQLI_QUOTES}`;
  const MALICIOUS_DOC_BODY = `设计正文：${XSS_SCRIPT} | ${XSS_IMG} | ${SQLI_QUOTES} | ${LONG_200_CJK_LATIN}`;
  const MALICIOUS_LAYER_TITLE = `图层 ${XSS_SCRIPT} ${XSS_IMG} '; DROP TABLE --`;
  const MALICIOUS_FEEDBACK_DETAIL = `反馈详情 ${XSS_SCRIPT} ${XSS_IMG} ${SQLI_QUOTES} ${LONG_200_CJK_LATIN}`;

  const makeTransport = () => async req => {
    if (req.operationKey === 'portal.requirements.page') {
      return {
        ok: true,
        value: {
          hasMore: false,
          checkpoint: 'cp-mal-req-1',
          items: [
            {
              _kind: 'requirement',
              id: 'req-mal-xss',
              displayId: 'REQ-MAL-01',
              title: MALICIOUS_REQ_TITLE,
              state: { completion: 'not-complete', phase: 'implementation', sourceState: 'IN_DEV' },
              plannedDate: '2026-12-28',
              ownerRef: "o'malley<script>alert(2)</script>",
              rawMeta: { description: MALICIOUS_DOC_BODY },
              groupKey: 'payments'
            },
            {
              _kind: 'requirement',
              id: 'req-mal-200',
              displayId: 'REQ-MAL-02',
              title: LONG_200_CJK_LATIN,
              state: { completion: 'not-complete', phase: 'verification', sourceState: 'IN_QA' },
              plannedDate: '2026-12-29',
              ownerRef: 'zhou.lan',
              rawMeta: { description: SQLI_QUOTES },
              groupKey: 'payments'
            }
          ]
        }
      };
    }
    if (req.operationKey === 'portal.tasks.page') {
      return {
        ok: true,
        value: {
          hasMore: false,
          checkpoint: 'cp-mal-task-1',
          items: [
            {
              _kind: 'task',
              id: 'task-mal-01',
              displayId: 'TASK-MAL-01',
              title: `子任务 ${XSS_IMG} ${SQLI_QUOTES}`,
              taskType: 'implementation',
              requirementRef: 'REQ-MAL-01',
              state: { completion: 'not-complete', phase: 'implementation', sourceState: 'IN_DEV' },
              plannedDate: '2026-12-28',
              ownerRef: 'zhou.lan',
              groupKey: 'payments'
            }
          ]
        }
      };
    }
    if (req.operationKey === 'portal.documents.page') {
      return {
        ok: true,
        value: {
          hasMore: false,
          checkpoint: 'cp-mal-doc-1',
          items: [
            {
              _kind: 'document',
              id: 'doc-mal-01',
              title: `REQ-MAL-01 方案 ${XSS_SCRIPT} ${SQLI_QUOTES}`,
              body: MALICIOUS_DOC_BODY,
              version: '1',
              updatedAt: '2026-12-25T09:00:00Z',
              author: 'zhou.lan',
              groupKey: 'payments'
            }
          ]
        }
      };
    }
    return { ok: true, value: { hasMore: false, checkpoint: 'cp-empty', items: [] } };
  };

  let foundation;
  t.after(async () => {
    try { foundation?.close(); } catch {}
    await rm(workDir, { recursive: true, force: true });
  });

  const nowIso = () => '2026-12-26T11:00:00Z';
  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: createScaleEnterprisePlugins(),
    transport: makeTransport(),
    clock: () => Date.parse('2026-12-26T11:00:00Z'),
    nowIso
  });

  let ubc = createUnifiedBusinessContext(foundation, { nowIso });
  const manifest = buildEnterpriseScaleManifest('127.0.0.1:19091');
  const digest = await computeManifestDigest(manifest);
  assert.equal(
    (await foundation.installAssetPackage(manifest, {
      approvedDigest: digest,
      approvedBy: 'maintainer-sec',
      approvedAt: nowIso()
    })).ok,
    true
  );

  const subject = "sec-user'; DROP TABLE subject_grants; --";
  const grant = foundation.grant(subject);
  foundation.setCredential(subject, 'portal-main', {
    mode: 'browser-session',
    cookieHeader: 'SID=sec-ok',
    expiresAt: '2026-12-31T00:00:00Z'
  });

  const ac = new AbortController();
  for (const cap of ['requirements.read', 'tasks.read', 'documents.read']) {
    const binding = foundation.bindTopologyInstance(manifest.topology[0], cap);
    assert.equal(binding.ok, true);
    const syncRes = await foundation.syncInstancePage({
      subject,
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: binding.value,
      request: { capabilityKey: cap, mode: 'baseline' },
      runId: `mal-${cap}`,
      scopeKey: "scope'; DROP TABLE source_checkpoints; --",
      signal: ac.signal
    });
    assert.equal(syncRes.ok, true);
  }

  // Personal layer with XSS + SQLi title and 200-char + XSS + SQLi description
  const layerRes = foundation.upsertPersonalLayer(subject, grant.accessEpoch, grant.generation, {
    layerId: 'sec-malicious-layer',
    version: '1',
    title: MALICIOUS_LAYER_TITLE,
    description: `${LONG_200_CJK_LATIN} ${XSS_SCRIPT} ${SQLI_QUOTES}`,
    presentation: 'timeline-track',
    defaultVisible: true,
    order: 40,
    groupKey: 'sec-personal',
    filter: {
      entityKinds: ['work.requirement'],
      titleContains: '<script>alert(1)</script>'
    }
  });
  assert.equal(layerRes.ok, true);

  // Feedback containing XSS + SQLi + 200-char CJK/Latin (record-only / personal-preference so group stays active)
  const fbRes = ubc.submitFeedback(subject, grant.accessEpoch, grant.generation, {
    category: 'personal-preference',
    targetId: 'REQ-MAL-02',
    summary: `${XSS_SCRIPT} ${SQLI_QUOTES}`,
    detail: MALICIOUS_FEEDBACK_DETAIL,
    perceptionRule: {
      kind: 'pin-target',
      target: 'REQ-MAL-02'
    }
  });
  assert.equal(fbRes.ok, true);

  // Close & Reopen SQLite WAL foundation to prove zero corruption on disk hydration!
  foundation.close();
  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: createScaleEnterprisePlugins(),
    transport: makeTransport(),
    clock: () => Date.parse('2026-12-26T11:05:00Z'),
    nowIso
  });
  ubc = createUnifiedBusinessContext(foundation, { nowIso });

  // Inspect raw SQLite schema integrity: zero dropped tables, exact row counts
  {
    const db = new DatabaseSync(businessDbPath, { readOnly: true });
    try {
      const tableNames = new Set(
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name)
      );
      for (const expectedTable of [
        'installed_assets',
        'subject_grants',
        'synced_entities',
        'source_checkpoints',
        'personal_custom_layers',
        'feedback_triage'
      ]) {
        assert.ok(tableNames.has(expectedTable), `SQLite table ${expectedTable} must remain intact`);
      }
      const entityCount = Number(
        db.prepare('SELECT COUNT(*) AS n FROM synced_entities WHERE subject = ?').get(subject).n
      );
      assert.equal(entityCount, 4, 'All 4 malicious entities must persist intact');
    } finally {
      db.close();
    }
  }

  // Verify literal inert string projection through BusinessContextService & EnterpriseNextGenProjector
  const ws = ubc.queryWorkspace(subject, grant.accessEpoch, grant.generation);
  assert.equal(ws.ok, true);
  const reqMal1 = ws.value.snapshot.requirements.find(r => r.id === 'REQ-MAL-01');
  const reqMal2 = ws.value.snapshot.requirements.find(r => r.id === 'REQ-MAL-02');
  assert.ok(reqMal1 && reqMal2);

  assert.equal(reqMal1.title, MALICIOUS_REQ_TITLE, 'XSS + SQLi requirement title must project byte-for-byte as inert literal string');
  assert.equal(reqMal2.title, LONG_200_CJK_LATIN, '200-char CJK/Latin title must project without truncation or corruption');
  assert.equal(reqMal2.title.length, 200);

  const taskMal1 = reqMal1.phases.flatMap(p => p.tasks).find(t => t.id === 'TASK-MAL-01');
  assert.ok(taskMal1);
  assert.equal(taskMal1.title, `子任务 ${XSS_IMG} ${SQLI_QUOTES}`);

  const docMal1 = ws.value.snapshot.documents.find(d => d.title.includes('REQ-MAL-01'));
  assert.ok(docMal1);
  assert.equal(docMal1.title, `REQ-MAL-01 方案 ${XSS_SCRIPT} ${SQLI_QUOTES}`);
  assert.equal(docMal1.text, MALICIOUS_DOC_BODY);

  const personalLayer = ws.value.mapLayers.find(l => l.id.includes('sec-malicious-layer'));
  assert.ok(personalLayer, 'Personal layer with XSS/SQLi title must project cleanly');
  assert.equal(personalLayer.label, MALICIOUS_LAYER_TITLE);
  assert.equal(personalLayer.targets.length, 1, 'titleContains literal <script> filter must match REQ-MAL-01');

  const feedbackRows = ubc.listFeedbackRecords();
  assert.equal(feedbackRows.length, 1);
  assert.equal(feedbackRows[0].summary, `${XSS_SCRIPT} ${SQLI_QUOTES}`);
  assert.equal(feedbackRows[0].sanitizedDetail, MALICIOUS_FEEDBACK_DETAIL);

  const evMal1 = ubc.evidence(subject, grant.accessEpoch, grant.generation, 'REQ-MAL-01');
  assert.equal(evMal1.ok, true);
  assert.equal(evMal1.value.title, MALICIOUS_REQ_TITLE);
});
