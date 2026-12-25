import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ADAPTER_SDK_VERSION, scrubSecretText } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  assembleEnterpriseSubstrate,
  computeManifestDigest,
  createScopedHttpTransport,
  createUnifiedBusinessContext,
  openPersistentAdapterFoundation
} from '../../packages/worknerve/src/index.ts';

function createMockPortalPlugin() {
  return {
    manifest: {
      pluginId: 'enterprise.mock-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token', 'browser-session', 'public'],
      operations: [
        { key: 'portal.requirements.list', method: 'GET', readOnly: true, description: 'Read requirements' },
        { key: 'portal.tasks.list', method: 'GET', readOnly: true, description: 'Read tasks and todos' },
        { key: 'portal.code.list', method: 'GET', readOnly: true, description: 'Read code activities' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'portal-reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'mock/1',
          operationKeys: ['portal.requirements.list']
        },
        {
          key: 'tasks.read',
          streamKey: 'portal-tasks',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'mock/1',
          operationKeys: ['portal.tasks.list']
        },
        {
          key: 'code.read',
          streamKey: 'portal-code',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'mock/1',
          operationKeys: ['portal.code.list']
        }
      ],
      mapperVersion: 'mock-portal-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok', serverVersion: 'mock-2.0' } };
      },
      async readPage(ctx, req, port) {
        const opMap = {
          'requirements.read': { op: 'portal.requirements.list', resourceType: 'requirement' },
          'tasks.read': { op: 'portal.tasks.list', resourceType: 'task' },
          'code.read': { op: 'portal.code.list', resourceType: 'gitlab.commit' }
        };
        const target = opMap[req.capabilityKey];
        if (!target) {
          return { ok: false, error: { code: 'invalid-data', message: `Unsupported capability ${req.capabilityKey}` } };
        }
        const res = await port.read(target.op, { cursor: req.checkpoint ?? null }, ctx.signal);
        if (!res.ok) return res;
        const observations = res.value.items.map(item => ({
          source: {
            sourceInstanceId: ctx.sourceInstanceId,
            resourceType: target.resourceType,
            externalId: item.displayId ?? item.externalId ?? item.commitSha ?? item.id
          },
          record: item
        }));
        return {
          ok: true,
          value: {
            observations,
            candidateCheckpoint: res.value.checkpoint,
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const tasks = [];
        const codeActivities = [];
        for (const obs of input.observations) {
          const r = obs.record;
          if (r._type === 'requirement') {
            requirements.push({
              kind: 'work.requirement',
              id: r.id,
              displayId: r.displayId,
              title: r.title,
              state: r.state,
              ...(r.plannedDate ? { plannedDate: r.plannedDate } : {}),
              ...(r.ownerRef ? { ownerRef: r.ownerRef } : {}),
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey
            });
          } else if (r._type === 'task') {
            tasks.push({
              kind: r.kind ?? 'work.task',
              id: r.id,
              displayId: r.displayId,
              ...(r.taskType ? { taskType: r.taskType } : {}),
              title: r.title,
              state: r.state,
              ...(r.requirementRef ? { requirementRef: r.requirementRef } : {}),
              ...(r.plannedDate ? { plannedDate: r.plannedDate } : {}),
              ...(r.ownerRef ? { ownerRef: r.ownerRef } : {}),
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey
            });
          } else if (r._type === 'code') {
            codeActivities.push({
              kind: 'code.commit',
              id: r.id,
              repository: r.repository ?? 'pay-core',
              branch: r.branch,
              commitSha: r.commitSha,
              title: r.title,
              mergedAt: r.mergedAt,
              authorRef: r.authorRef,
              source: obs.source,
              evidenceRefs: r.evidenceRefs ?? [`ev-${r.id}`],
              groupKey: r.groupKey
            });
          }
        }
        return { requirements, tasks, codeActivities };
      }
    }
  };
}

function buildEnterpriseManifest(version, extra = {}) {
  return {
    formatVersion: '1',
    packageId: 'corp.ubc.test',
    packageVersion: version,
    scope: 'enterprise',
    sdkVersion: ADAPTER_SDK_VERSION,
    protocolVersion: '1.0.0-rc.2',
    plugins: [{ pluginId: 'enterprise.mock-portal', pluginVersion: '1.0.0' }],
    topology: [
      {
        instanceId: 'inst-portal',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: '企业自研需求平台',
        targetPlatformVersion: 'mock-2.0',
        authMode: 'browser-session',
        allowedHosts: ['portal.corp.local'],
        allowedOperations: ['portal.requirements.list', 'portal.tasks.list'],
        scopeConfig: { baseUrl: 'http://portal.corp.local' }
      },
      {
        instanceId: 'inst-gitlab',
        sourceInstanceId: 'gitlab-corp',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: '企业代码仓库',
        targetPlatformVersion: 'mock-2.0',
        authMode: 'token',
        allowedHosts: ['gitlab.corp.local'],
        allowedOperations: ['portal.code.list'],
        scopeConfig: { baseUrl: 'http://gitlab.corp.local' }
      },
      {
        instanceId: 'inst-public',
        sourceInstanceId: 'portal-public',
        pluginId: 'enterprise.mock-portal',
        pluginVersion: '1.0.0',
        label: '公共日历/公告源',
        targetPlatformVersion: 'mock-2.0',
        authMode: 'public',
        allowedHosts: ['portal.corp.local'],
        allowedOperations: ['portal.tasks.list'],
        scopeConfig: { baseUrl: 'http://portal.corp.local' }
      }
    ],
    semantics: [
      {
        mappingId: 'sem-payments-v1',
        version,
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        sourceField: 'status',
        targetField: 'state',
        valueMap: { IN_QA: 'verification', DONE: 'complete' },
        groupKey: 'payments',
        evidenceRefs: ['ev-sem-pay']
      },
      ...(extra.semantics ?? [])
    ],
    correlationRules: [
      {
        ruleId: 'commit-exact-req',
        version: '1',
        description: 'Exact requirement code in commit title links to requirement',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        sourceField: 'title',
        pattern: '((?:PAY|BILL)-\\d{4}-\\d{2})',
        matchMode: 'exact-display-id',
        groupKey: 'gitlab',
        evidenceRefs: ['ev-rule-exact']
      },
      {
        ruleId: 'commit-fuzzy-keyword',
        version: '1',
        description: 'Duplicate requirement title in commit message degrades to candidate relations',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        sourceField: 'title',
        pattern: '\\[title:([^\\]]+)\\]',
        matchMode: 'title-match',
        groupKey: 'gitlab',
        evidenceRefs: ['ev-rule-fuzzy']
      }
    ],
    identityRules: [],
    standards: [],
    authorities: [
      {
        authorityId: 'auth-portal-req',
        version: '1',
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        authoritativeFields: ['title', 'state', 'plannedDate'],
        nonAuthoritativeFields: ['ownerRef'],
        groupKey: 'payments',
        evidenceRefs: ['ev-auth-1']
      }
    ],
    consumptionHints: [],
    layers: [],
    fixtures: [],
    evidenceRefs: ['ev-pkg-1']
  };
}

async function createTempDir() {
  const base = await realpath(tmpdir());
  return mkdtemp(join(base, 'worknerve-ubc-test-'));
}

async function syncAllForSubject(foundation, manifest, subject, grant) {
  const ac = new AbortController();
  const portalInst = manifest.topology.find(x => x.sourceInstanceId === 'portal-main');
  const gitlabInst = manifest.topology.find(x => x.sourceInstanceId === 'gitlab-corp');

  const reqBinding = foundation.bindTopologyInstance(portalInst, 'requirements.read');
  assert.equal(reqBinding.ok, true);
  const taskBinding = foundation.bindTopologyInstance(portalInst, 'tasks.read');
  assert.equal(taskBinding.ok, true);
  const codeBinding = foundation.bindTopologyInstance(gitlabInst, 'code.read');
  assert.equal(codeBinding.ok, true);

  const r1 = await foundation.syncInstancePage({
    subject,
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: reqBinding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: `run-req-${subject}-${Date.now()}`,
    scopeKey: 'default',
    signal: ac.signal
  });
  const r2 = await foundation.syncInstancePage({
    subject,
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: taskBinding.value,
    request: { capabilityKey: 'tasks.read', mode: 'baseline', query: {} },
    runId: `run-task-${subject}-${Date.now()}`,
    scopeKey: 'default',
    signal: ac.signal
  });
  const r3 = await foundation.syncInstancePage({
    subject,
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: codeBinding.value,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: {} },
    runId: `run-code-${subject}-${Date.now()}`,
    scopeKey: 'default',
    signal: ac.signal
  });
  return { r1, r2, r3 };
}

test('UnifiedBusinessContext: single SQLite WAL backbone, queryWorkspace, durable schedule history across reopens, traverse, evidence, and 4-state capabilities', async () => {
  const workDir = await createTempDir();
  const businessDbPath = join(workDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(workDir, 'personal-credentials.sqlite');

  let currentNowMs = Date.parse('2026-12-24T12:00:00Z');
  const clock = () => currentNowMs;
  const nowIso = () => new Date(currentNowMs).toISOString().replace('.000Z', 'Z');

  let pay01PlannedDate = '2026-12-26';
  let gitlabOutage = false;

  const makeTransport = () => async (req) => {
    if (req.operationKey === 'portal.requirements.list') {
      return {
        ok: true,
        value: {
          checkpoint: `req-cp-${pay01PlannedDate}`,
          items: [
            {
              _type: 'requirement',
              id: 'req-pay-01',
              displayId: 'PAY-2026-01',
              title: '共享清算对账',
              state: { phase: 'verification', completion: 'not-complete', sourceState: 'IN_QA' },
              plannedDate: pay01PlannedDate,
              ownerRef: 'alice',
              evidenceRefs: ['ev-pay-01'],
              groupKey: 'payments'
            },
            {
              _type: 'requirement',
              id: 'req-flat-02',
              displayId: 'PAY-2026-02',
              title: '共享清算对账',
              state: { completion: 'not-complete', sourceState: 'DRAFT' },
              plannedDate: '2026-12-31',
              ownerRef: 'alice',
              evidenceRefs: ['ev-pay-02'],
              groupKey: 'payments'
            },
            {
              _type: 'requirement',
              id: 'req-bill-03',
              displayId: 'BILL-2026-03',
              title: '账单分账对账规则',
              state: { phase: 'implementation', completion: 'not-complete', sourceState: 'IN_DEV' },
              plannedDate: '2026-12-29',
              ownerRef: 'alice',
              evidenceRefs: ['ev-bill-03'],
              groupKey: 'billing'
            }
          ]
        }
      };
    }
    if (req.operationKey === 'portal.tasks.list') {
      return {
        ok: true,
        value: {
          checkpoint: 'task-cp-1',
          items: [
            {
              _type: 'task',
              id: 'task-101',
              displayId: 'TASK-101',
              title: '路由熔断回归验证',
              state: { phase: 'verification', completion: 'not-complete', sourceState: 'IN_QA' },
              requirementRef: 'req-pay-01',
              plannedDate: '2026-12-25',
              ownerRef: 'alice',
              evidenceRefs: ['ev-t101'],
              groupKey: 'payments'
            },
            {
              _type: 'task',
              kind: 'work.incident',
              id: 'todo-801',
              displayId: 'TODO-801',
              taskType: 'ops-check',
              title: '独立运维证书巡检待办',
              state: { phase: 'operations', completion: 'not-complete', sourceState: 'OPEN' },
              plannedDate: '2026-12-29',
              ownerRef: 'alice',
              evidenceRefs: ['ev-todo-801'],
              groupKey: 'ops'
            }
          ]
        }
      };
    }
    if (req.operationKey === 'portal.code.list') {
      if (gitlabOutage) {
        return { ok: false, error: { code: 'unavailable', message: 'GitLab 503 maintenance' } };
      }
      return {
        ok: true,
        value: {
          checkpoint: 'code-cp-1',
          items: [
            {
              _type: 'code',
              id: 'commit-exact-1',
              branch: 'feat/PAY-2026-01-failover',
              commitSha: 'aaaa1111bbbb',
              title: 'feat(PAY-2026-01): failover circuit breaker',
              mergedAt: '2026-12-23T10:00:00Z',
              authorRef: 'alice',
              evidenceRefs: ['ev-c-exact'],
              groupKey: 'gitlab'
            },
            {
              _type: 'code',
              id: 'commit-ambig-2',
              branch: 'refactor/settlement-shared',
              commitSha: 'cccc2222dddd',
              title: 'refactor [title:共享清算对账]: shared settlement helper',
              mergedAt: '2026-12-24T08:00:00Z',
              authorRef: 'alice',
              evidenceRefs: ['ev-c-ambig'],
              groupKey: 'gitlab'
            }
          ]
        }
      };
    }
    return { ok: false, error: { code: 'invalid-data', message: `Unexpected op ${req.operationKey}` } };
  };

  const manifestV1 = buildEnterpriseManifest('1.0.0');
  const digestV1 = await computeManifestDigest(manifestV1);

  let foundation;
  try {
    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [createMockPortalPlugin()],
      transport: makeTransport(),
      clock,
      nowIso
    });

  let ubc = createUnifiedBusinessContext(foundation, { nowIso });

  const installed = await foundation.installAssetPackage(manifestV1, {
    approvedDigest: digestV1,
    approvedBy: 'maintainer-test',
    approvedAt: nowIso()
  });
  assert.equal(installed.ok, true);

  const aliceGrant = foundation.grant('alice');

  // Check 4-state capabilities BEFORE credentials are configured:
  // portal-main -> action-required, gitlab-corp -> action-required, portal-public -> ready
  const capBefore = ubc.capabilities('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(capBefore.ok, true);
  assert.equal(capBefore.value.installation.installed, true);
  assert.equal(capBefore.value.installation.enterprise?.packageVersion, '1.0.0');
  assert.equal(capBefore.value.trust.verified, true);
  assert.equal(capBefore.value.trust.digest, digestV1);
  assert.equal(capBefore.value.trust.approvedBy, 'maintainer-test');
  assert.equal(capBefore.value.trust.knownBadCount, 0);
  const authMapBefore = new Map(capBefore.value.personalAuth.map(a => [a.sourceInstanceId, a.status]));
  assert.equal(authMapBefore.get('portal-main'), 'action-required');
  assert.equal(authMapBefore.get('gitlab-corp'), 'action-required');
  assert.equal(authMapBefore.get('portal-public'), 'ready');

  // Set credentials (valid cookie + valid token)
  foundation.setCredential('alice', 'portal-main', {
    mode: 'browser-session',
    cookieHeader: 'SID=alice-session-1',
    expiresAt: '2026-12-25T12:00:00Z'
  });
  foundation.setCredential('alice', 'gitlab-corp', {
    mode: 'token',
    secret: 'glpat-alice-valid-token'
  });

  // Sync Round 1
  const sync1 = await syncAllForSubject(foundation, manifestV1, 'alice', aliceGrant);
  assert.equal(sync1.r1.ok, true);
  assert.equal(sync1.r2.ok, true);
  assert.equal(sync1.r3.ok, true);

  // Record a host execution artifact bound to PAY-2026-01
  const artRes = foundation.recordHostArtifact('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
    artifactId: 'art-branch-1',
    sessionId: 'sess-alice-1',
    workspaceId: 'ws-pay-core',
    targetId: 'req-pay-01',
    kind: 'branch',
    label: 'feat/PAY-2026-01-failover',
    ref: 'refs/heads/feat/PAY-2026-01-failover',
    observedAt: nowIso()
  });
  assert.equal(artRes.ok, true);

  // Query Round 1
  const q1 = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(q1.ok, true);
  const snap1 = q1.value.snapshot;

  // Verify single SQLite WAL backbone: ONLY enterprise-adapter.sqlite + personal-credentials.sqlite (zero second business DB!)
  const filesInWorkDir = await readdir(workDir);
  const sqliteFiles = filesInWorkDir.filter(f => f.endsWith('.sqlite'));
  assert.deepEqual(sqliteFiles.sort(), ['enterprise-adapter.sqlite', 'personal-credentials.sqlite']);
  assert.equal(filesInWorkDir.some(f => f.includes('nextgen')), false, 'Must NOT create a second nextgen SQLite DB');

  // First-class standaloneTasks & ZERO fake requirements
  assert.equal(snap1.requirements.length, 3);
  assert.equal(snap1.requirements.some(r => r.id === 'STANDALONE-TODO' || r.id === 'ENTERPRISE-INIT'), false);
  assert.equal(snap1.standaloneTasks?.length, 1);
  assert.equal(snap1.standaloneTasks[0].id, 'TODO-801');
  assert.equal(snap1.standaloneTasks[0].taskType, 'ops-check');
  assert.equal(snap1.stats.standaloneTasks, 1);

  // Phaseless requirement keeps phases: []
  const flatReq = snap1.requirements.find(r => r.id === 'PAY-2026-02');
  assert.ok(flatReq);
  assert.deepEqual(flatReq.phases, []);
  assert.equal(flatReq.nextNode, null);

  // Candidate relations, provenance, hostArtifacts, dataQuality
  assert.ok((snap1.candidateRelations?.length ?? 0) >= 2, 'Ambiguous settlement commit should yield candidateRelations');
  assert.equal(snap1.provenance?.['PAY-2026-01.title']?.source, 'portal-main');
  assert.equal(snap1.provenance?.['PAY-2026-01.title']?.ruleVersion, 'corp.ubc.test@1.0.0');
  assert.equal(snap1.hostArtifacts?.length, 1);
  assert.equal(snap1.hostArtifacts[0].id, 'art-branch-1');
  assert.ok(snap1.dataQuality?.freshSources.includes('portal-main'));
  assert.ok(snap1.dataQuality?.freshSources.includes('gitlab-corp'));
  assert.deepEqual(snap1.dataQuality?.staleSources, []);

  // Durable schedule-change history across calls AND across close + reopen!
  const pay01R1 = snap1.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(pay01R1.originalPlan, '2026-12-26');
  assert.equal(pay01R1.currentPlan, '2026-12-26');
  assert.equal(pay01R1.changes.length, 0);

  // Round 2: reschedule 2026-12-26 -> 2026-12-30
  currentNowMs += 60_000;
  pay01PlannedDate = '2026-12-30';
  await syncAllForSubject(foundation, manifestV1, 'alice', aliceGrant);
  const q2 = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(q2.ok, true);
  const pay01R2 = q2.value.snapshot.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(pay01R2.originalPlan, '2026-12-26');
  assert.equal(pay01R2.currentPlan, '2026-12-30');
  assert.equal(pay01R2.changes.length, 1);

  // Close & Reopen foundation on the SAME SQLite file!
  foundation.close();
  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [createMockPortalPlugin()],
    transport: makeTransport(),
    clock,
    nowIso
  });
  ubc = createUnifiedBusinessContext(foundation, { nowIso });

  // Round 3 after reopen: reschedule 2026-12-30 -> 2027-01-04 AND simulate GitLab 503 outage (stale source)
  currentNowMs += 60_000;
  pay01PlannedDate = '2027-01-04';
  gitlabOutage = true;
  const sync3 = await syncAllForSubject(foundation, manifestV1, 'alice', aliceGrant);
  assert.equal(sync3.r1.ok, true);
  assert.equal(sync3.r3.ok, false, 'GitLab outage should fail cleanly');

  const q3 = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(q3.ok, true);
  const pay01R3 = q3.value.snapshot.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(pay01R3.originalPlan, '2026-12-26', 'Original plan must persist across SQLite reopen');
  assert.equal(pay01R3.currentPlan, '2027-01-04');
  assert.equal(pay01R3.changes.length, 2, 'Reschedule history must survive close/reopen');
  assert.equal(pay01R3.changes[0].prior, '2026-12-26');
  assert.equal(pay01R3.changes[0].next, '2026-12-30');
  assert.equal(pay01R3.changes[1].prior, '2026-12-30');
  assert.equal(pay01R3.changes[1].next, '2027-01-04');

  // Stale source reported in dataQuality while previously synced GitLab facts are preserved!
  const staleGl = q3.value.snapshot.dataQuality?.staleSources.find(s => s.source === 'gitlab-corp');
  assert.ok(staleGl, 'gitlab-corp must be reported as stale after 503 outage');
  assert.match(staleGl.reason, /503/);
  assert.ok(
    q3.value.snapshot.events.some(e => e.source === 'gitlab-corp'),
    'Stale source must preserve previously committed facts instead of wiping them'
  );

  // Traverse: bounded BFS, candidate relations, hostArtifacts, quarantine exclusion
  const travFull = ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'PAY-2026-01', {
    maxDepth: 2,
    maxEntities: 20
  });
  assert.equal(travFull.ok, true);
  assert.equal(travFull.value.rootId, 'req-pay-01');
  assert.ok(travFull.value.nodes.some(n => n.id === 'task-101'), 'Should reach linked task');
  assert.ok(travFull.value.nodes.some(n => n.id === 'commit-exact-1'), 'Should reach confirmed commit');
  assert.ok(travFull.value.edges.some(e => e.status === 'candidate'), 'Should surface candidate edges');
  assert.equal(travFull.value.hostArtifacts.length, 1);
  assert.equal(travFull.value.hostArtifacts[0].id, 'art-branch-1');

  // Traverse budget truncation (maxEntities=2)
  const travBounded = ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'PAY-2026-01', {
    maxDepth: 2,
    maxEntities: 2
  });
  assert.equal(travBounded.ok, true);
  assert.equal(travBounded.value.nodes.length, 2);
  assert.equal(travBounded.value.truncated, true);
  assert.ok(travBounded.value.limitations.some(l => l.includes('maxEntities=2')));

  // Evidence: field-level provenance (respecting authority declarations), source freshness/staleness, evidenceRefs, hostArtifacts
  const evPay = ubc.evidence('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'PAY-2026-01');
  assert.equal(evPay.ok, true);
  assert.equal(evPay.value.entityId, 'req-pay-01');
  assert.equal(evPay.value.quarantined, false);
  assert.equal(evPay.value.sourceHealth, 'fresh');
  assert.equal(evPay.value.fieldProvenance.title.authoritative, true);
  assert.equal(evPay.value.fieldProvenance.ownerRef.authoritative, false, 'ownerRef is non-authoritative per manifest authority');
  assert.deepEqual(evPay.value.evidenceRefs, ['ev-pay-01']);
  assert.equal(evPay.value.hostArtifacts.length, 1);
  assert.ok(evPay.value.candidateRelations.length >= 1);

  const evCode = ubc.evidence('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'commit-exact-1', 'commitSha');
  assert.equal(evCode.ok, true);
  assert.equal(evCode.value.sourceHealth, 'stale');
  assert.match(evCode.value.sourceHealthReason ?? '', /503/);
  assert.deepEqual(Object.keys(evCode.value.fieldProvenance), ['commitSha']);

  // Capabilities: verify expired browser-session detection independently of installation/trust/runtimeHealth!
  currentNowMs = Date.parse('2026-12-26T00:00:00Z'); // past 2026-12-25T12:00:00Z expiry
  const capAfter = ubc.capabilities('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(capAfter.ok, true);
  const authMapAfter = new Map(capAfter.value.personalAuth.map(a => [a.sourceInstanceId, a.status]));
  assert.equal(authMapAfter.get('portal-main'), 'expired');
  assert.equal(authMapAfter.get('gitlab-corp'), 'ready');
  assert.equal(authMapAfter.get('portal-public'), 'ready');
  const healthMapAfter = new Map(capAfter.value.runtimeHealth.sources.map(s => [s.sourceInstanceId, s.status]));
  assert.equal(healthMapAfter.get('portal-main'), 'fresh');
  assert.equal(healthMapAfter.get('gitlab-corp'), 'stale');
  } finally {
    foundation?.close();
    await rm(workDir, { recursive: true, force: true });
  }
});

test('UnifiedBusinessContext: submitFeedback auto-triage (PER-002 personal isolation + ED-07 secret redaction & KnowledgeGuard partial quarantine + upgrade recovery), installWithRollback & knownBad blocking, and dual-user leaveSpace atomic cleanup', async () => {
  const workDir = await createTempDir();
  const businessDbPath = join(workDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(workDir, 'personal-credentials.sqlite');

  const nowMs = Date.parse('2026-12-24T12:00:00Z');
  const clock = () => nowMs;
  const nowIso = () => new Date(nowMs).toISOString().replace('.000Z', 'Z');

  const transport = async (req) => {
    if (req.operationKey === 'portal.requirements.list') {
      return {
        ok: true,
        value: {
          checkpoint: 'req-cp-1',
          items: [
            {
              _type: 'requirement',
              id: 'req-pay-01',
              displayId: 'PAY-2026-01',
              title: '支付渠道自动切换',
              state: { phase: 'verification', completion: 'not-complete', sourceState: 'IN_QA' },
              plannedDate: '2026-12-28',
              ownerRef: 'alice',
              groupKey: 'payments'
            },
            {
              _type: 'requirement',
              id: 'req-bill-03',
              displayId: 'BILL-2026-03',
              title: '账单分账异常状态需求',
              state: { phase: 'implementation', completion: 'not-complete', sourceState: 'BROKEN_ENUM' },
              plannedDate: '2026-12-29',
              ownerRef: 'alice',
              groupKey: 'billing'
            }
          ]
        }
      };
    }
    if (req.operationKey === 'portal.tasks.list') {
      return {
        ok: true,
        value: {
          checkpoint: 'task-cp-1',
          items: [
            {
              _type: 'task',
              id: 'todo-801',
              displayId: 'TODO-801',
              title: '年底证书巡检',
              state: { phase: 'operations', completion: 'not-complete', sourceState: 'OPEN' },
              plannedDate: '2026-12-29',
              ownerRef: 'alice',
              groupKey: 'ops'
            }
          ]
        }
      };
    }
    if (req.operationKey === 'portal.code.list') {
      return {
        ok: true,
        value: {
          checkpoint: 'code-cp-1',
          items: [
            {
              _type: 'code',
              id: 'commit-1',
              branch: 'feat/PAY-2026-01',
              commitSha: '11223344',
              title: 'feat(PAY-2026-01): core route switch',
              mergedAt: '2026-12-24T09:00:00Z',
              authorRef: 'alice',
              groupKey: 'gitlab'
            }
          ]
        }
      };
    }
    return { ok: false, error: { code: 'invalid-data', message: `Unexpected op ${req.operationKey}` } };
  };

  let foundation;
  try {
    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [createMockPortalPlugin()],
      transport,
      clock,
      nowIso
    });

  let ubc = createUnifiedBusinessContext(foundation, { nowIso });

  const manifestV1 = buildEnterpriseManifest('1.0.0');
  const digestV1 = await computeManifestDigest(manifestV1);
  assert.equal((await foundation.installAssetPackage(manifestV1, {
    approvedDigest: digestV1,
    approvedBy: 'maintainer-v1',
    approvedAt: nowIso()
  })).ok, true);

  // Grant TWO users (alice & bob) and populate isolated credentials, synced data, personal layers & host artifacts
  const aliceGrant = foundation.grant('alice');
  const bobGrant = foundation.grant('bob');

  for (const [subj, g] of [['alice', aliceGrant], ['bob', bobGrant]]) {
    foundation.setCredential(subj, 'portal-main', {
      mode: 'browser-session',
      cookieHeader: `SID=${subj}-cookie`,
      expiresAt: '2026-12-30T00:00:00Z'
    });
    foundation.setCredential(subj, 'gitlab-corp', {
      mode: 'token',
      secret: `glpat-${subj}-secret-token`
    });
    const syncRes = await syncAllForSubject(foundation, manifestV1, subj, g);
    assert.equal(syncRes.r1.ok, true);
    assert.equal(syncRes.r2.ok, true);
    assert.equal(syncRes.r3.ok, true);

    assert.equal(foundation.upsertPersonalLayer(subj, g.accessEpoch, g.generation, {
      layerId: `my-ops-${subj}`,
      version: '1',
      title: `${subj} 个人待办层`,
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 30,
      groupKey: 'ops',
      filter: { standaloneOnly: true }
    }).ok, true);

    assert.equal(foundation.recordHostArtifact(subj, g.accessEpoch, g.generation, {
      artifactId: `art-${subj}`,
      sessionId: `sess-${subj}`,
      targetId: 'req-pay-01',
      kind: 'branch',
      label: `feat/${subj}-pay`,
      observedAt: nowIso()
    }).ok, true);
  }

  // 1) PER-002 personal preference feedback (mute-source + label-alias) affects ONLY alice, NEVER bob!
  const fbMute = ubc.submitFeedback('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
    summary: '个人偏好：暂时静音 gitlab-corp 提交动态',
    detail: '专注看需求状态',
    category: 'personal-preference',
    perceptionRule: { kind: 'mute-source', target: 'gitlab-corp' }
  });
  assert.equal(fbMute.ok, true);
  assert.equal(fbMute.value.feedback.status, 'confirmed-local');
  assert.equal(fbMute.value.appliedPersonalRule?.kind, 'mute-source');
  assert.equal(fbMute.value.quarantinedGroupKey, undefined);

  const fbAlias = ubc.submitFeedback('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
    summary: '给 PAY-2026-01 设置个人别名',
    category: 'personal-preference',
    targetId: 'PAY-2026-01',
    perceptionRule: { kind: 'label-alias', target: 'PAY-2026-01', value: '【Alice置顶】支付切流' }
  });
  assert.equal(fbAlias.ok, true);

  const aliceQ = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  const bobQ = ubc.queryWorkspace('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(aliceQ.ok, true);
  assert.equal(bobQ.ok, true);

  assert.equal(aliceQ.value.snapshot.requirements.find(r => r.id === 'PAY-2026-01')?.title, '【Alice置顶】支付切流');
  assert.equal(aliceQ.value.snapshot.events.some(e => e.source === 'gitlab-corp'), false, 'gitlab-corp muted for Alice');
  assert.equal(bobQ.value.snapshot.requirements.find(r => r.id === 'PAY-2026-01')?.title, '支付渠道自动切换');
  assert.equal(bobQ.value.snapshot.events.some(e => e.source === 'gitlab-corp'), true, 'gitlab-corp stays visible for Bob');

  // 2) ED-07 enterprise semantic error: strips secrets from detail & quarantines ONLY 'billing' groupKey!
  const fbEd07 = ubc.submitFeedback('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
    summary: '账单需求状态枚举 BROKEN_ENUM 映射错误',
    detail: '请求携带 Bearer secret-jwt-99999 和 glpat-leak12345678 以及 cookie: SID=leak-cookie 与 https://admin:pass123@corp.local/api',
    category: 'enterprise-semantic-error',
    targetId: 'BILL-2026-03'
  });
  assert.equal(fbEd07.ok, true);
  assert.equal(fbEd07.value.feedback.status, 'quarantined');
  assert.equal(fbEd07.value.quarantinedGroupKey, 'billing');
  // Verify secrets are scrubbed from sanitizedDetail
  const detail = fbEd07.value.feedback.sanitizedDetail;
  assert.equal(detail.includes('secret-jwt-99999'), false);
  assert.equal(detail.includes('glpat-leak12345678'), false);
  assert.equal(detail.includes('leak-cookie'), false);
  assert.equal(detail.includes('pass123'), false);
  assert.match(detail, /\[REDACTED\]/);

  // Partial quarantine: 'billing' hidden from workspace & traverse, while 'payments' & 'ops' stay healthy & visible!
  const aliceQuar = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(aliceQuar.ok, true);
  assert.deepEqual(aliceQuar.value.snapshot.requirements.map(r => r.id), ['PAY-2026-01']);
  assert.deepEqual(aliceQuar.value.snapshot.standaloneTasks?.map(t => t.id), ['TODO-801']);
  assert.equal(aliceQuar.value.snapshot.dataQuality?.quarantinedGroups.length, 1);
  assert.equal(aliceQuar.value.snapshot.dataQuality?.quarantinedGroups[0].groupKey, 'billing');

  const travQuarRoot = ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'BILL-2026-03');
  assert.equal(travQuarRoot.ok, false, 'Traversing quarantined root must fail closed');
  const travHealthy = ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'PAY-2026-01');
  assert.equal(travHealthy.ok, true);
  assert.ok(travHealthy.value.limitations.some(l => l.includes('billing')));

  const evBill = ubc.evidence('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'BILL-2026-03');
  assert.equal(evBill.ok, true);
  assert.equal(evBill.value.quarantined, true);
  assert.match(evBill.value.quarantineReason ?? '', /enterprise-semantic-error/);

  // 3) installWithRollback: bad upgrade fails verifyAfterInstall -> auto-rollback to 1.0.0 + mark bad digest knownBad!
  const manifestBad = buildEnterpriseManifest('1.1.0-bad');
  const digestBad = await computeManifestDigest(manifestBad);
  const badRes = await ubc.installWithRollback(
    manifestBad,
    { approvedDigest: digestBad, approvedBy: 'maintainer-bad', approvedAt: nowIso() },
    async () => ({ ok: false, reason: 'post-install holdout assertion failed' })
  );
  assert.equal(badRes.ok, false);
  assert.equal(badRes.rolledBack, true);
  assert.equal(badRes.restoredPackageVersion, '1.0.0');
  assert.equal(badRes.markedKnownBadDigest, digestBad);

  // Confirm active package rolled back to 1.0.0 and knownBadCount === 1
  const capPostRollback = ubc.capabilities('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(capPostRollback.ok, true);
  assert.equal(capPostRollback.value.installation.enterprise?.packageVersion, '1.0.0');
  assert.equal(capPostRollback.value.trust.knownBadCount, 1);
  assert.equal(capPostRollback.value.openFeedbackCount, 1);

  // Re-installing the knownBad digest MUST be blocked!
  const retryBad = await ubc.installWithRollback(
    manifestBad,
    { approvedDigest: digestBad, approvedBy: 'maintainer-retry', approvedAt: nowIso() }
  );
  assert.equal(retryBad.ok, false);
  assert.equal(retryBad.rolledBack, false);
  assert.match(retryBad.reason, /known-bad|revoked/i);

  // 4) J02-A: Good upgrade addressing 'billing' groupKey moves quarantine to 'pending-verification' on install,
  //    keeping unverified stale data guarded until post-upgrade sync/replay verifies clean records!
  const manifestV2 = buildEnterpriseManifest('1.2.0', {
    semantics: [
      {
        mappingId: 'sem-billing-fix',
        version: '1.2.0',
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        sourceField: 'status',
        targetField: 'state',
        valueMap: { BROKEN_ENUM: 'implementation', DONE: 'complete' },
        groupKey: 'billing',
        evidenceRefs: ['ev-sem-bill-fix']
      }
    ]
  });
  const digestV2 = await computeManifestDigest(manifestV2);
  const goodUpgrade = await ubc.installWithRollback(
    manifestV2,
    { approvedDigest: digestV2, approvedBy: 'maintainer-v2', approvedAt: nowIso() },
    async () => ({ ok: true })
  );
  assert.equal(goodUpgrade.ok, true);
  assert.equal(goodUpgrade.packageVersion, '1.2.0');
  assert.deepEqual(goodUpgrade.pendingQuarantines, ['billing']);
  assert.deepEqual(goodUpgrade.clearedQuarantines, []);

  // Before post-upgrade sync runs, 'billing' remains guarded in 'pending-verification' (J02-A: install != repair complete)!
  const alicePendingVerify = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(alicePendingVerify.ok, true);
  assert.deepEqual(alicePendingVerify.value.snapshot.requirements.map(r => r.id), ['PAY-2026-01']);
  assert.equal(ubc.listQuarantines()[0]?.status, 'pending-verification');

  // Post-upgrade sync delivers fresh 'billing' records -> verifies & resolves 'pending-verification' quarantine atomically!
  const postUpgradeSync = await syncAllForSubject(foundation, manifestV2, 'alice', aliceGrant);
  assert.equal(postUpgradeSync.r1.ok, true);
  assert.deepEqual(postUpgradeSync.r1.value.resolvedQuarantines, ['billing']);

  const aliceRecovered = ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  assert.equal(aliceRecovered.ok, true);
  assert.deepEqual(aliceRecovered.value.snapshot.requirements.map(r => r.id).sort(), ['BILL-2026-03', 'PAY-2026-01']);
  assert.deepEqual(aliceRecovered.value.snapshot.dataQuality?.quarantinedGroups, []);

  // 5) leaveSpace('alice'): atomic cleanup for Alice while Bob remains 100% intact!
  ubc.leaveSpace('alice');

  // Alice's old epoch immediately fails closed across all UBC operations
  assert.equal(ubc.queryWorkspace('alice', aliceGrant.accessEpoch, aliceGrant.generation).ok, false);
  assert.equal(ubc.traverse('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'PAY-2026-01').ok, false);
  assert.equal(ubc.evidence('alice', aliceGrant.accessEpoch, aliceGrant.generation, 'PAY-2026-01').ok, false);
  assert.equal(ubc.capabilities('alice', aliceGrant.accessEpoch, aliceGrant.generation).ok, false);
  assert.equal(ubc.submitFeedback('alice', aliceGrant.accessEpoch, aliceGrant.generation, { summary: 'denied' }).ok, false);

  // Alice's checkpoints & credentials wiped immediately
  assert.deepEqual(foundation.listCheckpoints('alice'), []);
  assert.deepEqual(foundation.listCredentialStatus('alice'), {});

  // Bob's checkpoints, credentials, personal layers, host artifacts, and workspace stay 100% intact!
  assert.ok(foundation.listCheckpoints('bob').length >= 3);
  assert.equal(foundation.listCredentialStatus('bob')['portal-main']?.valid, true);
  assert.equal(foundation.listCredentialStatus('bob')['gitlab-corp']?.valid, true);
  const bobAfterAliceLeave = ubc.queryWorkspace('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(bobAfterAliceLeave.ok, true);
  assert.equal(bobAfterAliceLeave.value.snapshot.requirements.length, 2);
  assert.equal(bobAfterAliceLeave.value.snapshot.standaloneTasks?.length, 1);
  assert.equal(bobAfterAliceLeave.value.snapshot.hostArtifacts?.length, 1);
  assert.equal(bobAfterAliceLeave.value.snapshot.hostArtifacts[0].id, 'art-bob');
  const bobLayers = foundation.listPersonalLayers('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(bobLayers.ok, true);
  assert.equal(bobLayers.value.length, 1);

  // Close & reopen DB, then re-grant Alice: verify ZERO leaked entities, personal layers, perception rules, host artifacts, or schedule history!
  foundation.close();
  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [createMockPortalPlugin()],
    transport,
    clock,
    nowIso
  });
  ubc = createUnifiedBusinessContext(foundation, { nowIso });

  const aliceRegrant = foundation.grant('alice');
  const aliceFreshQ = ubc.queryWorkspace('alice', aliceRegrant.accessEpoch, aliceRegrant.generation);
  assert.equal(aliceFreshQ.ok, true);
  assert.deepEqual(aliceFreshQ.value.snapshot.requirements, []);
  assert.equal(aliceFreshQ.value.snapshot.standaloneTasks, undefined);
  assert.equal(aliceFreshQ.value.snapshot.hostArtifacts, undefined);
  const aliceRulesAfter = foundation.listPerceptionRules('alice', aliceRegrant.accessEpoch, aliceRegrant.generation);
  assert.equal(aliceRulesAfter.ok, true);
  assert.deepEqual(aliceRulesAfter.value, []);
  const aliceLayersAfter = foundation.listPersonalLayers('alice', aliceRegrant.accessEpoch, aliceRegrant.generation);
  assert.equal(aliceLayersAfter.ok, true);
  assert.deepEqual(aliceLayersAfter.value, []);
  const aliceSchedAfter = foundation.listScheduleHistory('alice', aliceRegrant.accessEpoch, aliceRegrant.generation);
  assert.equal(aliceSchedAfter.ok, true);
  assert.deepEqual(aliceSchedAfter.value, []);

  // Bob is STILL intact after reopen!
  const bobReopenQ = ubc.queryWorkspace('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(bobReopenQ.ok, true);
  assert.equal(bobReopenQ.value.snapshot.requirements.length, 2);
  assert.equal(bobReopenQ.value.snapshot.hostArtifacts?.length, 1);

  // Verify shared ED-07 feedback_triage record survived leaveSpace('alice') with subject anonymized to '[revoked]'!
  const feedbackAfterLeave = ubc.listFeedbackRecords();
  const ed07Row = feedbackAfterLeave.find(f => f.groupKey === 'billing');
  assert.ok(ed07Row, 'Shared ED-07 feedback record must remain available for enterprise evolution');
  assert.equal(ed07Row.subject, '[revoked]', 'Departed subject must be anonymized to [revoked]');
  assert.equal(feedbackAfterLeave.some(f => f.subject === 'alice'), false);
  } finally {
    foundation?.close();
    await rm(workDir, { recursive: true, force: true });
  }
});

test('Core Invariants: P0-1.1 customModules assembly, P0-3 CQRS pure read & corrupted schedule_history fail-closed, 4-repo SQLite tables (session_bindings, asset_manifest_archive, seen_receipts), DocumentCandidate/DiscussionCandidate cross-links, and HTTP transport 3xx/404/429', async () => {
  // 1) P0-1.1: assembleEnterpriseSubstrate preserves customModules & computes digest over them
  const baseInput = {
    packageId: 'corp.l2.test',
    packageVersion: '1.0.0',
    topology: [
      {
        instanceId: 'inst-l2',
        sourceInstanceId: 'l2-portal',
        pluginId: 'enterprise.l2-portal',
        pluginVersion: '1.0.0',
        label: 'L2 TS Portal',
        authMode: 'public',
        allowedHosts: ['127.0.0.1'],
        allowedOperations: ['l2.read'],
        scopeConfig: {}
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['ev-l2'],
    customModules: [
      {
        moduleId: 'mod-l2-portal',
        pluginId: 'enterprise.l2-portal',
        entry: 'connectors/l2-portal.ts',
        exportName: 'createL2PortalPlugin',
        sha256: 'sha256:' + 'a'.repeat(64),
        language: 'ts',
        groupKey: 'l2-group'
      }
    ]
  };
  const assembled = await assembleEnterpriseSubstrate(baseInput);
  assert.equal(assembled.ok, true);
  assert.equal(assembled.value.manifest.customModules?.length, 1);
  assert.equal(assembled.value.manifest.customModules[0].moduleId, 'mod-l2-portal');
  assert.equal(scrubSecretText('Authorization: Bearer secret-token-xyz12345'), 'Authorization: [REDACTED]');

  // 2) HTTP transport: safe same-host 3xx redirect (up to 3 hops), 404 -> not-found, 429 <=2500ms single retry
  let retryHits = 0;
  let redirectChainHits = 0;
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (u.pathname === '/hop1') {
      redirectChainHits += 1;
      res.writeHead(302, { location: '/hop2' }).end();
      return;
    }
    if (u.pathname === '/hop2') {
      redirectChainHits += 1;
      res.writeHead(307, { location: '/final-json' }).end();
      return;
    }
    if (u.pathname === '/final-json') {
      redirectChainHits += 1;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, hopped: 2 }));
      return;
    }
    if (u.pathname === '/missing') {
      res.writeHead(404).end('not here');
      return;
    }
    if (u.pathname === '/flaky-429') {
      retryHits += 1;
      if (retryHits === 1) {
        res.writeHead(429, { 'retry-after': '0' }).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ retried: true }));
      return;
    }
    res.writeHead(500).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const host = `127.0.0.1:${port}`;
  const baseUrl = `http://${host}`;

  try {
    const httpTransport = createScopedHttpTransport({
      endpoints: {
        's::redir': { method: 'GET', baseUrl, buildRequest: () => ({ path: '/hop1' }) },
        's::missing': { method: 'GET', baseUrl, buildRequest: () => ({ path: '/missing' }) },
        's::retry429': { method: 'GET', baseUrl, buildRequest: () => ({ path: '/flaky-429' }) }
      }
    });
    const ac = new AbortController();

    const redirRes = await httpTransport({
      sourceInstanceId: 's',
      operationKey: 'redir',
      params: {},
      allowedHosts: [host],
      credential: { mode: 'public' },
      signal: ac.signal
    });
    assert.equal(redirRes.ok, true);
    assert.equal(redirRes.value.data.hopped, 2);
    assert.equal(redirectChainHits, 3);

    const notFoundRes = await httpTransport({
      sourceInstanceId: 's',
      operationKey: 'missing',
      params: {},
      allowedHosts: [host],
      credential: { mode: 'public' },
      signal: ac.signal
    });
    assert.equal(notFoundRes.ok, false);
    assert.equal(notFoundRes.error.code, 'not-found');

    const retry429Res = await httpTransport({
      sourceInstanceId: 's',
      operationKey: 'retry429',
      params: {},
      allowedHosts: [host],
      credential: { mode: 'public' },
      signal: ac.signal
    });
    assert.equal(retry429Res.ok, true);
    assert.equal(retry429Res.value.data.retried, true);
    assert.equal(retryHits, 2);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }

  // 3) CQRS pure read queryWorkspace, corrupted schedule_history fail-closed, 4-repo tables, and Document/Discussion persistence
  const workDir = await createTempDir();
  const businessDbPath = join(workDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(workDir, 'personal-credentials.sqlite');

  const docDiscPlugin = {
    manifest: {
      pluginId: 'enterprise.doc-disc',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public'],
      operations: [{ key: 'dd.read', method: 'GET', readOnly: true }],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'dd',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: '1',
          operationKeys: ['dd.read']
        }
      ],
      mapperVersion: '1'
    },
    connector: {
      async check() { return { ok: true, value: { status: 'ok' } }; },
      async readPage(ctx) {
        return {
          ok: true,
          value: {
            observations: [{ source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'bundle', externalId: '1' }, record: {} }],
            coverage: 'complete',
            candidateCheckpoint: 'cp-dd-1'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          requirements: [
            {
              kind: 'work.requirement',
              id: 'req-doc-1',
              displayId: 'REQ-777',
              title: '跨域文档关联需求',
              state: { phase: 'implementation', completion: 'not-complete', sourceState: 'OPEN' },
              plannedDate: '2026-12-28',
              source: { sourceInstanceId: input.sourceInstanceId, resourceType: 'req', externalId: 'REQ-777', revision: '1' },
              evidenceRefs: ['ev-req-777'],
              groupKey: 'core-docs'
            }
          ],
          documents: [
            {
              kind: 'work.document',
              entityId: 'doc-wiki-777',
              sourceInstanceId: input.sourceInstanceId,
              resourceType: 'confluence.page',
              title: 'REQ-777 架构设计方案',
              summary: '详细说明 REQ-777 的接口与权限边界',
              version: '3',
              updatedAt: '2026-12-25T06:00:00Z',
              spaceKey: 'ARCH',
              linkedEntityIds: ['REQ-777'],
              groupKey: 'core-docs'
            }
          ],
          discussions: [
            {
              kind: 'work.discussion',
              entityId: 'disc-chat-777',
              sourceInstanceId: input.sourceInstanceId,
              resourceType: 'mattermost.post',
              title: '关于 REQ-777 联调排期确认',
              body: '确认本周完成联调',
              occurredAt: '2026-12-25T06:30:00Z',
              channelName: 'arch-sync',
              groupKey: 'core-docs'
            }
          ]
        };
      }
    }
  };

  let foundation;
  try {
    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [docDiscPlugin],
      transport: async () => ({ ok: true, value: {} })
    });
    let ubc = createUnifiedBusinessContext(foundation);

    const manifest = {
      formatVersion: '1',
      packageId: 'corp.dd.pkg',
      packageVersion: '1.0.0',
      scope: 'enterprise',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      plugins: [{ pluginId: 'enterprise.doc-disc', pluginVersion: '1.0.0' }],
      topology: [
        {
          instanceId: 'inst-dd',
          sourceInstanceId: 'dd-main',
          pluginId: 'enterprise.doc-disc',
          pluginVersion: '1.0.0',
          label: 'Doc & Chat',
          authMode: 'public',
          allowedHosts: ['corp.local'],
          allowedOperations: ['dd.read'],
          scopeConfig: {}
        }
      ],
      semantics: [],
      correlationRules: [],
      identityRules: [],
      standards: [],
      authorities: [],
      consumptionHints: [],
      fixtures: [],
      evidenceRefs: ['ev-dd']
    };
    const digest = await computeManifestDigest(manifest);
    assert.equal((await foundation.installAssetPackage(manifest, {
      approvedDigest: digest,
      approvedBy: 'maintainer',
      approvedAt: '2026-12-25T06:00:00Z'
    })).ok, true);

    // Archive manifest & retrieve from SQLite asset_manifest_archive
    foundation.archiveAssetManifest({
      packageId: 'corp.dd.pkg',
      version: '1.0.0',
      manifestDigest: digest,
      manifestJson: JSON.stringify(manifest),
      validationReportJson: JSON.stringify({ passed: true }),
      archivedAt: '2026-12-25T06:00:00Z'
    });
    assert.equal(foundation.loadArchivedAssetManifest(digest)?.packageId, 'corp.dd.pkg');

    const g = foundation.grant('chen');
    const binding = foundation.bindTopologyInstance(manifest.topology[0], 'requirements.read');
    assert.equal(binding.ok, true);
    const synced = await foundation.syncInstancePage({
      subject: 'chen',
      accessEpoch: g.accessEpoch,
      generation: g.generation,
      binding: binding.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-dd-1',
      scopeKey: 'default',
      signal: new AbortController().signal
    });
    assert.equal(synced.ok, true);

    // Session bindings & seen receipts persisted in SQLite
    assert.equal(foundation.saveSessionBinding('chen', g.accessEpoch, g.generation, {
      sessionId: 'sess-chen-1',
      targetKind: 'requirement',
      targetId: 'REQ-777',
      requirementId: 'REQ-777',
      workspacePath: 'D:/repo',
      status: 'bound',
      confidence: 0.95,
      payloadJson: '{"primary":true}'
    }).ok, true);
    assert.equal(foundation.listSessionBindings('chen', g.accessEpoch, g.generation).value.length, 1);

    assert.equal(ubc.recordSeenReceipt('chen', g.accessEpoch, g.generation, 'REQ-777', 1).ok, true);
    assert.equal(ubc.listSeenReceipts('chen', g.accessEpoch, g.generation).value.length, 1);

    // CQRS pure read: repeated queryWorkspace calls NEVER increment version or sourceRevision!
    const read1 = ubc.queryWorkspace('chen', g.accessEpoch, g.generation, { nowIso: '2026-12-25T07:00:00Z' });
    const read2 = ubc.queryWorkspace('chen', g.accessEpoch, g.generation, { nowIso: '2026-12-25T07:00:00Z' });
    assert.equal(read1.ok, true);
    assert.equal(read2.ok, true);
    assert.equal(read1.value.snapshot.version, read2.value.snapshot.version, 'Pure read must NEVER bump snapshot.version');
    assert.equal(read1.value.snapshot.sourceRevision, read2.value.snapshot.sourceRevision);

    // Document & Discussion cross-links resolved in CorrelationEngine + traverse + evidence
    const graph = foundation.querySubjectGraph('chen', g.accessEpoch, g.generation);
    assert.equal(graph.ok, true);
    assert.equal(graph.value.documents.length, 1);
    assert.equal(graph.value.discussions.length, 1);
    const trav = ubc.traverse('chen', g.accessEpoch, g.generation, 'REQ-777');
    assert.equal(trav.ok, true);
    assert.ok(trav.value.nodes.some(n => n.id === 'doc-wiki-777'), 'Document cross-link must connect to REQ-777');
    assert.ok(trav.value.nodes.some(n => n.id === 'disc-chat-777'), 'Discussion token cross-link must connect to REQ-777');
    assert.equal(ubc.evidence('chen', g.accessEpoch, g.generation, 'doc-wiki-777').ok, true);

    // Close, corrupt schedule_history.changes_json in SQLite, reopen, and verify fail-closed scheduleCoverage === 'unknown'!
    foundation.close();
    const rawDb = new DatabaseSync(businessDbPath);
    try {
      rawDb.prepare("UPDATE schedule_history SET changes_json = '{corrupted-json' WHERE subject = 'chen'").run();
    } finally {
      rawDb.close();
    }

    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [docDiscPlugin],
      transport: async () => ({ ok: true, value: {} })
    });
    ubc = createUnifiedBusinessContext(foundation);

    // Verify Document/Discussion + session_bindings + seen_receipts survived reopen
    assert.equal(foundation.querySubjectGraph('chen', g.accessEpoch, g.generation).value.documents.length, 1);
    assert.equal(foundation.listSessionBindings('chen', g.accessEpoch, g.generation).value.length, 1);
    assert.equal(ubc.listSeenReceipts('chen', g.accessEpoch, g.generation).value.length, 1);

    const corruptedRead = ubc.queryWorkspace('chen', g.accessEpoch, g.generation);
    assert.equal(corruptedRead.ok, true);
    const req777 = corruptedRead.value.snapshot.requirements.find(r => r.id === 'REQ-777');
    assert.ok(req777);
    assert.equal(req777.scheduleCoverage, 'unknown', 'Corrupted schedule_history JSON must fail closed to unknown');
    assert.ok(req777.limitations.some(l => l.includes('scheduleCoverage=unknown')));
  } finally {
    foundation?.close();
    await rm(workDir, { recursive: true, force: true });
  }
});
