import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import { createWorkshopSession } from '../../packages/worknerve/src/composition/workshop-session.ts';
import { computeManifestDigest } from '../../packages/worknerve/src/domains/integration/asset-registry.ts';
import {
  assembleEnterpriseSubstrate,
  buildMemberOnboardingChecklist,
  planWorkshopUpdate,
  rebindSubstrateForIntranet,
  validateSafeRollback
} from '../../packages/worknerve/src/domains/integration/workshop-lifecycle.ts';

function makeSubstrateInput(overrides = {}) {
  return {
    packageId: 'enterprise.acme.adapter',
    packageVersion: '1.0.0-draft',
    networkOrigin: 'external-prep',
    topology: [
      {
        instanceId: 'inst-req',
        sourceInstanceId: 'acme-req',
        pluginId: 'enterprise.self-built-req',
        pluginVersion: '1.0.0',
        label: '自研需求平台',
        targetPlatformVersion: 'acme-req-2.4',
        authMode: 'browser-session',
        allowedHosts: ['req.mock.local'],
        allowedOperations: ['requirements.query'],
        scopeConfig: { module: 'requirements', pageSize: 50 }
      },
      {
        instanceId: 'inst-gitlab',
        sourceInstanceId: 'acme-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: '企业 GitLab',
        targetPlatformVersion: 'gitlab-15.11',
        authMode: 'token',
        allowedHosts: ['gitlab.mock.local'],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.read'],
        scopeConfig: { group: 'core-platform' }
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
        allowedHosts: ['jenkins-sit.mock.local'],
        allowedOperations: ['jenkins.builds.read'],
        scopeConfig: { folder: 'sit' }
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
        allowedHosts: ['jenkins-prod.mock.local'],
        allowedOperations: ['jenkins.builds.read'],
        scopeConfig: { folder: 'prod' }
      },
      {
        instanceId: 'inst-cal-cn',
        sourceInstanceId: 'acme-cal-statutory',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '中国法定节假日',
        authMode: 'public',
        allowedHosts: ['cal.mock.local'],
        allowedOperations: ['calendar.window.read'],
        scopeConfig: { role: 'public-statutory' }
      },
      {
        instanceId: 'inst-github-oss',
        sourceInstanceId: 'acme-github-mirror',
        pluginId: 'public.github',
        pluginVersion: '1.0.0',
        label: 'GitHub 协同仓',
        authMode: 'token',
        allowedHosts: ['api.github.com'],
        allowedOperations: ['github.cli.check', 'github.repository.read'],
        scopeConfig: { repo: 'acme/worknerve-mirror' }
      }
    ],
    semantics: [
      {
        formatVersion: '0.1',
        semanticId: 'acme.req.status-30',
        version: '1',
        kind: 'state-term',
        applicability: { sourceInstanceId: 'acme-req' },
        definition: '待代码审核，未完成',
        canonicalTarget: 'work.requirement.state',
        groupKey: 'req-status',
        evidenceRefs: ['ev-status-30']
      }
    ],
    correlationRules: [
      {
        ruleId: 'acme.branch.to.req',
        version: '1',
        description: 'Branch name carries REQ displayId',
        fromKinds: ['code.branch'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'branch',
        pattern: '(REQ-\\d+)',
        groupKey: 'corr-branch-req',
        evidenceRefs: ['ev-branch-rule']
      }
    ],
    identityRules: [
      {
        ruleId: 'acme.gitlab.author',
        sourceInstanceId: 'acme-gitlab',
        fieldPath: 'authorRef',
        identityDomain: 'acme-sso',
        role: 'author'
      }
    ],
    standards: [
      {
        standardId: 'acme.git.commit',
        version: '1',
        category: 'git-commit',
        title: 'Acme Git 提交规范',
        summary: 'Commit 须标注任务编号',
        rules: ['格式: <type>(TODO-<id>): <summary>']
      },
      {
        standardId: 'acme.release.window',
        version: '1',
        category: 'release-window',
        title: '发版窗口规范',
        summary: '封网期禁止生产发布',
        rules: ['每周二/四 20:00-22:00 常规发版', '封网期间禁止非紧急上线']
      }
    ],
    calendarPolicy: {
      policyId: 'acme.calendar.policy',
      version: '1',
      businessTimeZone: 'Asia/Shanghai',
      precedence: ['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend'],
      freezeBlocksRelease: true
    },
    authorities: [
      {
        declarationId: 'acme.req.authority',
        sourceInstanceId: 'acme-req',
        entityKind: 'work.requirement',
        authoritativeFields: ['state.completion', 'plannedDate'],
        groupKey: 'req-status'
      }
    ],
    consumptionHints: [
      {
        hintId: 'hint-req-30',
        targetSemanticId: 'acme.req.status-30',
        surface: 'both',
        label: '待代码审核',
        explanation: '不代表需求已完成',
        constraints: ['no-inferred-completion']
      }
    ],
    fixtures: [
      { fixtureId: 'fx-pos-1', description: '正常需求与分支串联', kind: 'positive', groupKey: 'corr-branch-req' },
      { fixtureId: 'fx-neg-1', description: '同名需求降级为 candidate', kind: 'counterexample', groupKey: 'corr-branch-req' }
    ],
    evidenceRefs: ['workshop-initial-1'],
    ...overrides
  };
}

test('assembleEnterpriseSubstrate produces zero-secret unapproved candidate with SHA-256 digest and targetPlatformVersion', async () => {
  const assembled = await assembleEnterpriseSubstrate(makeSubstrateInput());
  assert.equal(assembled.ok, true);
  assert.equal(assembled.value.status, 'candidate-unapproved');
  assert.equal(assembled.value.requiresExternalApproval, true);
  assert.equal(assembled.value.requiresFreshVerification, true);
  assert.equal(assembled.value.networkOrigin, 'external-prep');
  assert.equal(assembled.value.manifest.sdkVersion, ADAPTER_SDK_VERSION);
  assert.equal(assembled.value.manifest.plugins.length, 5); // auto-derived & deduplicated

  const expectedDigest = await computeManifestDigest(assembled.value.manifest);
  assert.equal(assembled.value.digest, expectedDigest);
  assert.match(assembled.value.digest, /^sha256:[a-f0-9]{64}$/);

  assert.deepEqual(
    assembled.value.declaredTargetVersions.map(v => `${v.sourceInstanceId}@${v.targetPlatformVersion}`),
    [
      'acme-req@acme-req-2.4',
      'acme-gitlab@gitlab-15.11',
      'acme-jenkins-sit@jenkins-2.387',
      'acme-jenkins-prod@jenkins-2.440'
    ]
  );

  // Rejects inline secrets in scopeConfig
  const withSecret = await assembleEnterpriseSubstrate(makeSubstrateInput({
    topology: [
      {
        instanceId: 'inst-bad',
        sourceInstanceId: 'acme-bad',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'Bad GitLab',
        authMode: 'token',
        allowedHosts: ['git.internal.example'],
        allowedOperations: ['gitlab.branches.read'],
        scopeConfig: { apiToken: 'glpat-should-never-enter-artifact' }
      }
    ]
  }));
  assert.equal(withSecret.ok, false);
  assert.equal(withSecret.error.code, 'invalid-data');
  assert.match(withSecret.error.message, /forbidden-inline-secret/);

  // Rejects self-approval fields injected into assembly input
  const withSelfApproval = await assembleEnterpriseSubstrate({
    ...makeSubstrateInput(),
    approvedBy: 'agent:builder'
  });
  assert.equal(withSelfApproval.ok, false);
  assert.equal(withSelfApproval.error.code, 'forbidden');
});

test('rebindSubstrateForIntranet rebinds hosts/scopeConfig/targetPlatformVersion, invalidates digest, and blocks secrets', async () => {
  const draftRes = await assembleEnterpriseSubstrate(makeSubstrateInput());
  assert.equal(draftRes.ok, true);
  const draft = draftRes.value;

  const reboundRes = await rebindSubstrateForIntranet(draft.manifest, {
    packageVersion: '1.0.0',
    instances: {
      'inst-req': {
        allowedHosts: ['req.corp.internal'],
        scopeConfig: { tenant: 'acme-cn' }
      },
      'acme-gitlab': {
        allowedHosts: ['gitlab.corp.internal:8443'],
        targetPlatformVersion: 'gitlab-15.11.9'
      },
      'inst-jenkins-sit': {
        allowedHosts: ['jenkins-sit.corp.internal'],
        targetPlatformVersion: 'jenkins-2.387.3',
        scopeConfig: { folder: 'sit-real' },
        mergeScopeConfig: false
      }
    },
    evidenceRefs: ['intranet-rebind-2026-12-24']
  });
  assert.equal(reboundRes.ok, true);
  const rebound = reboundRes.value;

  assert.equal(rebound.status, 'candidate-unapproved');
  assert.equal(rebound.networkOrigin, 'intranet');
  assert.equal(rebound.requiresFreshVerification, true);
  assert.equal(rebound.requiresExternalApproval, true);
  assert.equal(rebound.previousDraftDigest, draft.digest);
  assert.equal(rebound.digestChanged, true);
  assert.notEqual(rebound.digest, draft.digest);
  assert.equal(rebound.digest, await computeManifestDigest(rebound.manifest));

  const reqInst = rebound.manifest.topology.find(t => t.instanceId === 'inst-req');
  assert.deepEqual(reqInst.allowedHosts, ['req.corp.internal']);
  assert.deepEqual(reqInst.scopeConfig, { module: 'requirements', pageSize: 50, tenant: 'acme-cn' });

  const sitInst = rebound.manifest.topology.find(t => t.instanceId === 'inst-jenkins-sit');
  assert.equal(sitInst.targetPlatformVersion, 'jenkins-2.387.3');
  assert.deepEqual(sitInst.scopeConfig, { folder: 'sit-real' });
  assert.equal(rebound.reboundInstances.length, 3);
  assert.ok(rebound.manifest.evidenceRefs.includes('intranet-rebind-2026-12-24'));

  // Rejects secrets injected during intranet rebinding
  const leakyRebind = await rebindSubstrateForIntranet(draft.manifest, {
    instances: [
      {
        instanceId: 'inst-req',
        allowedHosts: ['req.corp.internal'],
        scopeConfig: { cookie: 'SID=secret-session-cookie' }
      }
    ]
  });
  assert.equal(leakyRebind.ok, false);
  assert.equal(leakyRebind.error.code, 'invalid-data');
  assert.match(leakyRebind.error.message, /forbidden-inline-secret/);

  // Rejects unknown topology instance
  const unknownRebind = await rebindSubstrateForIntranet(draft.manifest, {
    instances: [{ instanceId: 'inst-does-not-exist', allowedHosts: ['x.corp.internal'] }]
  });
  assert.equal(unknownRebind.ok, false);
  assert.equal(unknownRebind.error.code, 'invalid-data');
});

test('planWorkshopUpdate classifies platform upgrade/field drift, incremental topology add/remove, and standard-refresh', async () => {
  const baseRes = await assembleEnterpriseSubstrate(makeSubstrateInput({ packageVersion: '1.0.0' }));
  assert.equal(baseRes.ok, true);
  const base = baseRes.value.manifest;

  // 0) No change
  const noChange = planWorkshopUpdate(base, base);
  assert.equal(noChange.updateType, 'no-change');
  assert.equal(noChange.requiresKnowledgeGuard, false);
  assert.equal(noChange.refreshRegistryOnly, false);
  assert.equal(noChange.requiresFreshDigestApproval, false);

  // 1a) Platform upgrade (targetPlatformVersion bump on existing instance) -> mapping-correction + KnowledgeGuard
  const upgradedPlatform = {
    ...base,
    packageVersion: '1.1.0',
    topology: base.topology.map(inst =>
      inst.instanceId === 'inst-gitlab'
        ? { ...inst, targetPlatformVersion: 'gitlab-16.4' }
        : inst
    )
  };
  const upgradePlan = planWorkshopUpdate(base, upgradedPlatform);
  assert.equal(upgradePlan.updateType, 'mapping-correction');
  assert.equal(upgradePlan.impact, 'mapping-correction');
  assert.equal(upgradePlan.requiresKnowledgeGuard, true);
  assert.equal(upgradePlan.refreshRegistryOnly, false);
  assert.deepEqual(upgradePlan.affectedGroups, ['instance:acme-gitlab']);
  assert.equal(upgradePlan.platformUpgrades.length, 1);
  assert.equal(upgradePlan.platformUpgrades[0].previousTargetPlatformVersion, 'gitlab-15.11');
  assert.equal(upgradePlan.platformUpgrades[0].nextTargetPlatformVersion, 'gitlab-16.4');
  assert.equal(upgradePlan.preservedInstances.length, base.topology.length - 1);

  // 1b) Semantic / correlation field drift -> mapping-correction with precise affectedGroups
  const driftedSemantics = {
    ...base,
    packageVersion: '1.1.1',
    semantics: [
      {
        ...base.semantics[0],
        version: '2',
        definition: '自研平台升级后状态 30 拆分为待复核'
      }
    ]
  };
  const driftPlan = planWorkshopUpdate(base, driftedSemantics);
  assert.equal(driftPlan.updateType, 'mapping-correction');
  assert.equal(driftPlan.requiresKnowledgeGuard, true);
  assert.deepEqual(driftPlan.affectedGroups, ['req-status']);

  // 2) Incremental topology add/remove (add 3rd Jenkins UAT + remove GitHub mirror) -> preserves existing cursors & credentials!
  const topologyUpdated = {
    ...base,
    packageVersion: '1.2.0',
    topology: [
      ...base.topology.filter(inst => inst.instanceId !== 'inst-github-oss'),
      {
        instanceId: 'inst-jenkins-uat',
        sourceInstanceId: 'acme-jenkins-uat',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins UAT',
        environment: 'uat',
        targetPlatformVersion: 'jenkins-2.440',
        authMode: 'token',
        allowedHosts: ['jenkins-uat.corp.internal'],
        allowedOperations: ['jenkins.builds.read'],
        scopeConfig: { folder: 'uat' }
      }
    ]
  };
  const topoPlan = planWorkshopUpdate(base, topologyUpdated);
  assert.equal(topoPlan.updateType, 'topology-change');
  assert.equal(topoPlan.requiresKnowledgeGuard, false);
  assert.equal(topoPlan.preserveExistingCursorsAndCredentials, true);
  assert.deepEqual(topoPlan.addedInstances.map(i => i.instanceId), ['inst-jenkins-uat']);
  assert.deepEqual(topoPlan.removedInstances.map(i => i.instanceId), ['inst-github-oss']);
  assert.equal(topoPlan.preservedInstances.length, base.topology.length - 1);
  assert.ok(topoPlan.preservedInstances.some(i => i.instanceId === 'inst-jenkins-sit'));
  assert.ok(topoPlan.preservedInstances.some(i => i.instanceId === 'inst-jenkins-prod'));

  // 3) Enterprise standards + calendarPolicy update -> standard-refresh, zero KnowledgeGuard quarantine!
  const standardUpdated = {
    ...base,
    packageVersion: '1.3.0',
    standards: [
      {
        ...base.standards[0],
        version: '2',
        rules: ['格式: <type>(TODO-<id>): <summary>', '跨系统改动须引用关联需求号']
      },
      base.standards[1]
    ],
    calendarPolicy: {
      ...base.calendarPolicy,
      version: '2',
      freezeBlocksRelease: true
    }
  };
  const stdPlan = planWorkshopUpdate(base, standardUpdated);
  assert.equal(stdPlan.updateType, 'standard-refresh');
  assert.equal(stdPlan.impact, 'standard-refresh');
  assert.equal(stdPlan.requiresKnowledgeGuard, false);
  assert.equal(stdPlan.refreshRegistryOnly, true);
  assert.deepEqual(stdPlan.affectedGroups, []);
  assert.deepEqual(stdPlan.changedStandards, ['acme.git.commit', 'calendar-policy']);
  assert.equal(stdPlan.preservedInstances.length, base.topology.length);
});

test('validateSafeRollback permits clean approved revision and rejects known-bad, revoked, or unapproved digests', () => {
  const d1 = 'sha256:' + '1'.repeat(64);
  const d2Bad = 'sha256:' + '2'.repeat(64);
  const d3Revoked = 'sha256:' + '3'.repeat(64);
  const d4Active = 'sha256:' + '4'.repeat(64);
  const dUnknown = 'sha256:' + '9'.repeat(64);

  const history = [
    { packageId: 'enterprise.acme.adapter', packageVersion: '1.0.0', digest: d1, approvedBy: 'maintainer-zhou', approvedAt: '2026-12-20T09:00:00Z' },
    { packageId: 'enterprise.acme.adapter', packageVersion: '1.1.0', digest: d2Bad, approvedBy: 'maintainer-zhou', approvedAt: '2026-12-21T09:00:00Z' },
    { packageId: 'enterprise.acme.adapter', packageVersion: '1.2.0', digest: d3Revoked, approvedBy: 'maintainer-zhou', approvedAt: '2026-12-22T09:00:00Z', revoked: true, revokedReason: 'wrong completion mapping' },
    { packageId: 'enterprise.acme.adapter', packageVersion: '1.3.0', digest: d4Active, approvedBy: 'maintainer-zhou', approvedAt: '2026-12-24T09:00:00Z' }
  ];

  // Clean historical version is allowed without restoring revoked data
  const okRollback = validateSafeRollback(d1, history, [d2Bad], {
    currentDigest: d4Active,
    requiredPackageId: 'enterprise.acme.adapter'
  });
  assert.equal(okRollback.ok, true);
  assert.equal(okRollback.allowed, true);
  assert.equal(okRollback.target.packageVersion, '1.0.0');
  assert.equal(okRollback.preserveRevocationFence, true);
  assert.equal(okRollback.restoresRevokedData, false);

  // Known-bad digest is rejected
  const badRollback = validateSafeRollback(d2Bad, history, new Set([d2Bad]));
  assert.equal(badRollback.ok, false);
  assert.equal(badRollback.allowed, false);
  assert.equal(badRollback.reason, 'known-bad-digest');

  // Revoked/broken history entry is rejected even if knownBadDigests is empty
  const revokedRollback = validateSafeRollback(d3Revoked, history, []);
  assert.equal(revokedRollback.ok, false);
  assert.equal(revokedRollback.reason, 'revoked-or-broken-revision');

  // Never-approved digest is rejected
  const unknownRollback = validateSafeRollback(dUnknown, history, []);
  assert.equal(unknownRollback.ok, false);
  assert.equal(unknownRollback.reason, 'not-in-approved-history');

  // Already-active digest & malformed digest rejected
  const activeRollback = validateSafeRollback(d4Active, history, [], { currentDigest: d4Active });
  assert.equal(activeRollback.ok, false);
  assert.equal(activeRollback.reason, 'already-active-digest');

  const malformedRollback = validateSafeRollback('not-a-digest', history, []);
  assert.equal(malformedRollback.ok, false);
  assert.equal(malformedRollback.reason, 'invalid-target-digest');
});

test('buildMemberOnboardingChecklist checks only declared sources (Auth-A/B/C + gh CLI) and never scans unrelated local tools', async () => {
  const assembled = await assembleEnterpriseSubstrate(makeSubstrateInput({ packageVersion: '1.0.0' }));
  assert.equal(assembled.ok, true);
  const manifest = assembled.value.manifest;

  // Case 1: Fresh member with gh detected & signed in, Auth-C public auto-ready, Auth-A/B pending, plus unrelated local tools ignored
  const checklist1 = buildMemberOnboardingChecklist(manifest, {
    configuredCredentials: {
      'acme-gitlab': { mode: 'token', valid: true }
    },
    cliTools: {
      gh: { available: true, authenticated: true, accountRef: 'zhou-lan', version: '2.65.0' },
      docker: { available: true, authenticated: true },
      kubectl: { available: true, authenticated: true },
      aws: { available: false }
    }
  });

  assert.equal(checklist1.totalDeclaredSources, 6);
  // Strictly inspected ONLY declared CLI ('gh'), never docker/kubectl/aws!
  assert.deepEqual(checklist1.inspectedCliTools, ['gh']);
  assert.equal(checklist1.readyCount, 3); // acme-cal-statutory (Auth-C), acme-gitlab (Auth-A configured), acme-github-mirror (gh ready)
  assert.equal(checklist1.pendingCount, 3); // acme-req (Auth-B), acme-jenkins-sit (Auth-A), acme-jenkins-prod (Auth-A)
  assert.equal(checklist1.allReady, false);

  const bySource = new Map(checklist1.items.map(i => [i.sourceInstanceId, i]));
  assert.equal(bySource.get('acme-cal-statutory').authChannel, 'Auth-C');
  assert.equal(bySource.get('acme-cal-statutory').status, 'ready');
  assert.equal(bySource.get('acme-cal-statutory').actionRequired, 'none');

  assert.equal(bySource.get('acme-req').authChannel, 'Auth-B');
  assert.equal(bySource.get('acme-req').status, 'action-required');
  assert.equal(bySource.get('acme-req').actionRequired, 'browser-sso-login');
  assert.equal(bySource.get('acme-req').storesLocallyOnly, true);

  assert.equal(bySource.get('acme-jenkins-sit').authChannel, 'Auth-A');
  assert.equal(bySource.get('acme-jenkins-sit').status, 'action-required');
  assert.equal(bySource.get('acme-jenkins-sit').actionRequired, 'configure-token');

  assert.equal(bySource.get('acme-github-mirror').transportStrategy, 'cli');
  assert.equal(bySource.get('acme-github-mirror').requiredCli, 'gh');
  assert.equal(bySource.get('acme-github-mirror').cliStatus, 'ready');
  assert.equal(bySource.get('acme-github-mirror').accountRef, 'zhou-lan');
  assert.equal(bySource.get('acme-github-mirror').status, 'ready');

  // Case 2: gh missing -> actionRequired 'install-or-authenticate-cli'
  const checklistMissingGh = buildMemberOnboardingChecklist(manifest, {
    cliTools: { gh: { available: false } }
  });
  const ghMissingItem = checklistMissingGh.items.find(i => i.sourceInstanceId === 'acme-github-mirror');
  assert.equal(ghMissingItem.cliStatus, 'missing');
  assert.equal(ghMissingItem.actionRequired, 'install-or-authenticate-cli');

  // Case 3: gh present but not logged in -> actionRequired 'cli-login'
  const checklistUnauthGh = buildMemberOnboardingChecklist(manifest, {
    cliTools: { gh: { available: true, authenticated: false } }
  });
  const ghUnauthItem = checklistUnauthGh.items.find(i => i.sourceInstanceId === 'acme-github-mirror');
  assert.equal(ghUnauthItem.cliStatus, 'unauthenticated');
  assert.equal(ghUnauthItem.actionRequired, 'cli-login');

  // Case 4: Manifest without any CLI plugin inspects ZERO CLI tools even when localCapabilities lists many
  const noCliManifest = {
    ...manifest,
    topology: manifest.topology.filter(t => t.pluginId !== 'public.github')
  };
  const noCliChecklist = buildMemberOnboardingChecklist(noCliManifest, {
    cliTools: { gh: { available: true, authenticated: true }, kubectl: { available: true } }
  });
  assert.deepEqual(noCliChecklist.inspectedCliTools, []);
});

test('createWorkshopSession enforces zero-secret clues, fresh intranet verification, human-only approval, and wires to AdapterFoundation', async () => {
  const foundation = createAdapterFoundation({
    plugins: [],
    transport: async () => ({ ok: true, value: {} })
  });
  const session = createWorkshopSession({
    foundation,
    nowIso: () => '2026-12-24T12:00:00Z'
  });

  // 1) Start dual-network prep session
  const started = session.startSession({
    sessionId: 'ws-acme-01',
    mode: 'dual-network-prep',
    packageId: 'enterprise.acme.adapter',
    packageVersion: '1.0.0-draft'
  });
  assert.equal(started.ok, true);
  assert.equal(started.value.phase, 'started');
  assert.equal(started.value.networkOrigin, 'external-prep');

  // 2) Clues reject raw secrets and L2 non-readOnly write operations
  const leakyClue = session.submitObservedClues({
    bundleId: 'bundle-bad',
    sanitizedBundle: { cookie: 'SID=raw-cookie-leak' }
  });
  assert.equal(leakyClue.ok, false);
  assert.equal(leakyClue.error.code, 'invalid-data');

  const writeOpClue = session.submitObservedClues({
    bundleId: 'bundle-write',
    observedOperations: [{ key: 'req.approve', method: 'POST', readOnly: false }]
  });
  assert.equal(writeOpClue.ok, false);
  assert.equal(writeOpClue.error.code, 'forbidden');

  const validClue = session.submitObservedClues({
    bundleId: 'bundle-l0-01',
    sourceInstanceId: 'acme-req',
    observedOperations: [{ key: 'requirements.query', method: 'POST', readOnly: true }],
    observedStatuses: ['30'],
    evidenceRefs: ['obs-l0-01']
  });
  assert.equal(validClue.ok, true);
  assert.equal(validClue.value.phase, 'clues-collected');

  // 3) Confirm rules & standards (rejects agent self-confirmation)
  const baseInput = makeSubstrateInput();
  const agentConfirm = session.confirmRulesAndStandards({
    confirmedBy: 'agent:workshop',
    confirmerKind: 'agent',
    topology: baseInput.topology,
    semantics: baseInput.semantics,
    correlationRules: baseInput.correlationRules,
    identityRules: baseInput.identityRules,
    standards: baseInput.standards,
    calendarPolicy: baseInput.calendarPolicy,
    authorities: baseInput.authorities,
    consumptionHints: baseInput.consumptionHints,
    fixtures: baseInput.fixtures
  });
  assert.equal(agentConfirm.ok, false);
  assert.equal(agentConfirm.error.code, 'forbidden');

  const humanConfirm = session.confirmRulesAndStandards({
    confirmedBy: 'maintainer-zhou',
    confirmerKind: 'human-maintainer',
    topology: baseInput.topology,
    semantics: baseInput.semantics,
    correlationRules: baseInput.correlationRules,
    identityRules: baseInput.identityRules,
    standards: baseInput.standards,
    calendarPolicy: baseInput.calendarPolicy,
    authorities: baseInput.authorities,
    consumptionHints: baseInput.consumptionHints,
    fixtures: baseInput.fixtures
  });
  assert.equal(humanConfirm.ok, true);
  assert.equal(humanConfirm.value.phase, 'rules-confirmed');

  // 4) Freeze external-prep draft and verify it on external network
  const frozen = await session.freezeCandidate();
  assert.equal(frozen.ok, true);
  assert.equal(frozen.value.status, 'candidate-unapproved');
  const externalDraftDigest = frozen.value.digest;

  const extVerify = await session.runHoldoutVerification({
    cases: [
      { caseId: 'c1', kind: 'positive', groupKey: 'corr-branch-req', passed: true },
      { caseId: 'c2', kind: 'counterexample', groupKey: 'corr-branch-req', passed: true }
    ],
    requireCounterexample: true
  });
  assert.equal(extVerify.ok, true);
  assert.equal(extVerify.value.passed, true);

  // 5) Rebind draft for intranet -> invalidates external digest & external verification!
  const rebound = await session.rebindIntranetDraft({
    packageVersion: '1.0.0',
    instances: {
      'inst-req': { allowedHosts: ['req.corp.internal'] },
      'inst-gitlab': { allowedHosts: ['gitlab.corp.internal'] },
      'inst-jenkins-sit': { allowedHosts: ['jenkins-sit.corp.internal'] },
      'inst-jenkins-prod': { allowedHosts: ['jenkins-prod.corp.internal'] },
      'inst-cal-cn': { allowedHosts: ['cal.corp.internal'] }
    },
    evidenceRefs: ['intranet-rebind-1']
  });
  assert.equal(rebound.ok, true);
  assert.notEqual(rebound.value.digest, externalDraftDigest);

  // Installing with stale external digest is REJECTED
  const staleApprove = await session.approveAndInstall({
    approvedDigest: externalDraftDigest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T12:05:00Z',
    approverKind: 'human-maintainer'
  });
  assert.equal(staleApprove.ok, false);
  assert.equal(staleApprove.error.code, 'forbidden');

  // Installing before fresh intranet holdout verification is REJECTED
  const unverifiedApprove = await session.approveAndInstall({
    approvedDigest: rebound.value.digest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T12:05:00Z',
    approverKind: 'human-maintainer'
  });
  assert.equal(unverifiedApprove.ok, false);
  assert.equal(unverifiedApprove.error.code, 'forbidden');
  assert.match(unverifiedApprove.error.message, /holdout verification/i);

  // 6) Run fresh intranet holdout verification
  const intranetVerify = await session.runHoldoutVerification({
    cases: [
      { caseId: 'in-1', kind: 'positive', groupKey: 'corr-branch-req', passed: true },
      { caseId: 'in-2', kind: 'counterexample', groupKey: 'corr-branch-req', passed: true }
    ],
    probeReports: [
      { sourceInstanceId: 'acme-gitlab', ok: true, serverVersion: '15.11.0', versionDrift: false },
      { sourceInstanceId: 'acme-jenkins-sit', ok: true, serverVersion: '2.387.3', versionDrift: false }
    ],
    requireCounterexample: true
  });
  assert.equal(intranetVerify.ok, true);
  assert.equal(intranetVerify.value.passed, true);
  assert.equal(intranetVerify.value.verifiedDigest, rebound.value.digest);

  // 7) Agent self-approval and tampered digest are strictly REJECTED!
  const agentSelfApprove = await session.approveAndInstall({
    approvedDigest: rebound.value.digest,
    approvedBy: 'workshop-agent',
    approvedAt: '2026-12-24T12:06:00Z',
    approverKind: 'agent'
  });
  assert.equal(agentSelfApprove.ok, false);
  assert.equal(agentSelfApprove.error.code, 'forbidden');

  const disguisedAgentApprove = await session.approveAndInstall({
    approvedDigest: rebound.value.digest,
    approvedBy: 'agent:auto-approver',
    approvedAt: '2026-12-24T12:06:00Z',
    approverKind: 'human-maintainer'
  });
  assert.equal(disguisedAgentApprove.ok, false);
  assert.equal(disguisedAgentApprove.error.code, 'forbidden');

  const tamperedDigestApprove = await session.approveAndInstall({
    approvedDigest: 'sha256:' + 'a'.repeat(64),
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T12:06:00Z',
    approverKind: 'human-maintainer'
  });
  assert.equal(tamperedDigestApprove.ok, false);
  assert.equal(tamperedDigestApprove.error.code, 'forbidden');

  // 8) External human maintainer approval SUCCEEDS and installs into AdapterFoundation!
  const installedV1 = await session.approveAndInstall({
    approvedDigest: rebound.value.digest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T12:07:00Z',
    approverKind: 'human-maintainer'
  });
  assert.equal(installedV1.ok, true);
  assert.equal(installedV1.value.installed.digest, rebound.value.digest);

  // Foundation projects installed enterprise standards & calendarPolicy immediately!
  const grant = foundation.broker.grant('zhou');
  const projected = foundation.querySubjectAssets('zhou', grant.accessEpoch, grant.generation);
  assert.equal(projected.ok, true);
  assert.equal(projected.value.enterprisePackage.digest, rebound.value.digest);
  assert.equal(projected.value.standards.length, 2);

  // 9) Member onboarding checklist driven directly by installed foundation manifest
  const onboarding = session.getMemberOnboardingChecklist({
    cliTools: { gh: { available: true, authenticated: true, accountRef: 'zhou-lan' } }
  });
  assert.equal(onboarding.ok, true);
  assert.equal(onboarding.value.totalDeclaredSources, 6);
  assert.deepEqual(onboarding.value.inspectedCliTools, ['gh']);

  // 10) Evolution update via session: standard-refresh -> install v2 -> mark v2 known-bad -> rollback check!
  const v2Manifest = {
    ...rebound.value.manifest,
    packageVersion: '1.1.0',
    standards: [
      {
        ...rebound.value.manifest.standards[0],
        version: '2',
        rules: ['格式: <type>(TODO-<id>): <summary>', '新增安全审查标签']
      },
      rebound.value.manifest.standards[1]
    ]
  };
  const plannedV2 = session.planUpdate(v2Manifest);
  assert.equal(plannedV2.ok, true);
  assert.equal(plannedV2.value.updateType, 'standard-refresh');
  assert.equal(plannedV2.value.refreshRegistryOnly, true);
  assert.equal(plannedV2.value.requiresKnowledgeGuard, false);

  // Confirm v2 through session, freeze, verify, approve & install
  const confirmV2 = session.confirmRulesAndStandards({
    confirmedBy: 'maintainer-zhou',
    topology: v2Manifest.topology,
    standards: v2Manifest.standards
  });
  assert.equal(confirmV2.ok, true);
  const frozenV2 = await session.freezeCandidate({ packageVersion: '1.1.0', networkOrigin: 'intranet' });
  assert.equal(frozenV2.ok, true);
  const verifyV2 = await session.runHoldoutVerification({
    cases: [{ caseId: 'std-1', kind: 'positive', groupKey: 'standards', passed: true }]
  });
  assert.equal(verifyV2.ok, true);
  const installedV2 = await session.approveAndInstall({
    approvedDigest: frozenV2.value.digest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T13:00:00Z',
    approverKind: 'external-reviewer'
  });
  assert.equal(installedV2.ok, true);
  assert.equal(installedV2.value.updatePlan.updateType, 'standard-refresh');
  assert.equal(installedV2.value.revisionImpact.impact, 'standard-refresh');

  // Mark v1 as known-bad vs allow rollback to clean version
  const rollbackToV1Clean = session.validateRollback(installedV1.value.installed.digest);
  assert.equal(rollbackToV1Clean.ok, true);
  assert.equal(rollbackToV1Clean.allowed, true);

  const marked = session.markDigestKnownBad(installedV1.value.installed.digest, 'broken status mapping discovered');
  assert.equal(marked.ok, true);

  const rollbackToV1Bad = session.validateRollback(installedV1.value.installed.digest);
  assert.equal(rollbackToV1Bad.ok, false);
  assert.equal(rollbackToV1Bad.allowed, false);
  assert.equal(rollbackToV1Bad.reason, 'known-bad-digest');
});

test('createWorkshopSession evolution-update pre-seeds installed manifest and rejects post-freeze nested tampering', async () => {
  const session = createWorkshopSession({ nowIso: () => '2026-12-24T14:00:00Z' });
  const input = makeSubstrateInput({ packageVersion: '1.0.0', networkOrigin: 'intranet' });

  // Install v1 cleanly
  assert.equal(session.startSession({
    sessionId: 'ws-evo-init',
    mode: 'initial-onboarding',
    packageId: input.packageId,
    packageVersion: '1.0.0'
  }).ok, true);
  assert.equal(session.confirmRulesAndStandards({
    confirmedBy: 'maintainer-zhou',
    topology: input.topology,
    semantics: input.semantics,
    correlationRules: input.correlationRules,
    identityRules: input.identityRules,
    standards: input.standards,
    calendarPolicy: input.calendarPolicy,
    authorities: input.authorities,
    consumptionHints: input.consumptionHints,
    fixtures: input.fixtures
  }).ok, true);
  const frozenV1 = await session.freezeCandidate();
  assert.equal(frozenV1.ok, true);
  assert.equal((await session.runHoldoutVerification({
    cases: [{ caseId: 'p1', kind: 'positive', groupKey: 'corr-branch-req', passed: true }]
  })).ok, true);
  assert.equal((await session.approveAndInstall({
    approvedDigest: frozenV1.value.digest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T14:01:00Z',
    approverKind: 'human-maintainer'
  })).ok, true);

  // Start evolution-update session: pre-seeds from installed v1 so we only add a 3rd Jenkins instance
  assert.equal(session.startSession({
    sessionId: 'ws-evo-topo',
    mode: 'evolution-update',
    packageId: input.packageId,
    packageVersion: '1.1.0'
  }).ok, true);

  const mutableScope = { folder: 'uat-release' };
  const extraJenkins = {
    instanceId: 'inst-jenkins-uat',
    sourceInstanceId: 'acme-jenkins-uat',
    pluginId: 'public.jenkins',
    pluginVersion: '1.0.0',
    label: 'Jenkins UAT',
    environment: 'uat',
    targetPlatformVersion: 'jenkins-2.440',
    authMode: 'token',
    allowedHosts: ['jenkins-uat.corp.internal'],
    allowedOperations: ['jenkins.builds.read'],
    scopeConfig: mutableScope
  };
  assert.equal(session.confirmRulesAndStandards({
    confirmedBy: 'maintainer-zhou',
    topology: [...input.topology, extraJenkins]
  }).ok, true);

  const frozenV2 = await session.freezeCandidate();
  assert.equal(frozenV2.ok, true);

  const plan = session.planUpdate();
  assert.equal(plan.ok, true);
  assert.equal(plan.value.updateType, 'topology-change');
  assert.deepEqual(plan.value.addedInstances.map(i => i.instanceId), ['inst-jenkins-uat']);
  assert.equal(plan.value.preservedInstances.length, input.topology.length);

  assert.equal((await session.runHoldoutVerification({
    cases: [{ caseId: 'topo-1', kind: 'positive', groupKey: 'jenkins-delivery', passed: true }]
  })).ok, true);

  // Tamper with nested mutable object after freeze & verification -> approveAndInstall MUST reject!
  mutableScope.folder = 'tampered-prod-folder';
  const tamperedInstall = await session.approveAndInstall({
    approvedDigest: frozenV2.value.digest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T14:05:00Z',
    approverKind: 'human-maintainer'
  });
  assert.equal(tamperedInstall.ok, false);
  assert.equal(tamperedInstall.error.code, 'forbidden');
  assert.match(tamperedInstall.error.message, /tampered|mismatch/i);
});
