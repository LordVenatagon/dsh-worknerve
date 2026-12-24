import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADAPTER_SDK_VERSION,
  validateAssetPackageManifest,
  validatePluginManifest
} from '../../packages/contracts/src/adapter-sdk.ts';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import { isAuthoritativeCompletionSource } from '../../packages/worknerve/src/domains/adapter/correlation-engine.ts';
import { computeManifestDigest } from '../../packages/worknerve/src/domains/integration/asset-registry.ts';

function makePlugins() {
  const selfBuiltReq = {
    manifest: {
      pluginId: 'enterprise.self-built-req',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['browser-session'],
      operations: [
        { key: 'requirements.query', method: 'POST', readOnly: true, description: 'Self-built POST read query' }
      ],
      capabilities: [{
        key: 'requirements.read',
        streamKey: 'requirements',
        dependsOn: [],
        modes: ['baseline', 'incremental'],
        cursorContractVersion: 'self-req/v1',
        operationKeys: ['requirements.query']
      }],
      mapperVersion: 'req-map/1'
    },
    connector: {
      async check(_ctx, port) {
        const res = await port.read('requirements.query', { limit: 1 }, _ctx.signal);
        return res.ok ? { ok: true, value: { status: 'ok' } } : res;
      },
      async readPage(ctx, req, port) {
        const res = await port.read('requirements.query', req.query, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            observations: res.value.items.map(item => ({
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'requirement', externalId: item.id },
              record: item
            })),
            coverage: 'complete',
            candidateCheckpoint: 'req-cp-1'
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
            displayId: obs.record.code,
            title: obs.record.title,
            state: { phase: obs.record.phase, completion: obs.record.completion, sourceState: obs.record.rawStatus },
            plannedDate: obs.record.plannedDate,
            source: obs.source,
            evidenceRefs: [`ev:${obs.record.id}`],
            groupKey: 'req-status'
          }))
        };
      }
    }
  };

  const selfBuiltTodo = {
    manifest: {
      pluginId: 'enterprise.self-built-todo',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['browser-session'],
      operations: [{ key: 'todos.list', method: 'POST', readOnly: true }],
      capabilities: [{
        key: 'tasks.read',
        streamKey: 'todos',
        dependsOn: [],
        modes: ['baseline', 'incremental'],
        cursorContractVersion: 'self-todo/v1',
        operationKeys: ['todos.list']
      }],
      mapperVersion: 'todo-map/1'
    },
    connector: {
      async check(ctx, port) {
        const res = await port.read('todos.list', { limit: 1 }, ctx.signal);
        return res.ok ? { ok: true, value: { status: 'ok' } } : res;
      },
      async readPage(ctx, req, port) {
        const res = await port.read('todos.list', req.query, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            observations: res.value.items.map(item => ({
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'todo', externalId: item.id },
              record: item
            })),
            coverage: 'complete',
            candidateCheckpoint: 'todo-cp-1'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          tasks: input.observations.map(obs => ({
            kind: 'work.task',
            id: obs.record.id,
            displayId: obs.record.code,
            taskType: obs.record.taskType,
            title: obs.record.title,
            state: { completion: obs.record.completion, sourceState: obs.record.status },
            ...(obs.record.requirementCode ? { requirementRef: obs.record.requirementCode } : {}),
            source: obs.source,
            evidenceRefs: [`ev:${obs.record.id}`],
            groupKey: 'todo-items'
          }))
        };
      }
    }
  };

  const publicGitlab = {
    manifest: {
      pluginId: 'public.gitlab',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [{ key: 'gitlab.activity.read', method: 'GET', readOnly: true }],
      capabilities: [{
        key: 'code.read',
        streamKey: 'gitlab-activity',
        dependsOn: [],
        modes: ['baseline', 'incremental'],
        cursorContractVersion: 'gitlab/v1',
        operationKeys: ['gitlab.activity.read']
      }],
      mapperVersion: 'gitlab-map/1'
    },
    connector: {
      async check(ctx, port) {
        const res = await port.read('gitlab.activity.read', { probe: true }, ctx.signal);
        return res.ok ? { ok: true, value: { status: 'ok' } } : res;
      },
      async readPage(ctx, req, port) {
        const res = await port.read('gitlab.activity.read', req.query, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            observations: res.value.items.map(item => ({
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: item.kind, externalId: item.id },
              record: item
            })),
            coverage: 'complete',
            candidateCheckpoint: 'gl-cp-1'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          codeActivities: input.observations.map(obs => ({
            ...obs.record,
            source: obs.source,
            evidenceRefs: [`ev:${obs.record.id}`],
            groupKey: 'gitlab-code'
          }))
        };
      }
    }
  };

  const publicJenkins = {
    manifest: {
      pluginId: 'public.jenkins',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [{ key: 'jenkins.builds.read', method: 'GET', readOnly: true }],
      capabilities: [{
        key: 'deployments.read',
        streamKey: 'jenkins-builds',
        dependsOn: [],
        modes: ['baseline', 'incremental'],
        cursorContractVersion: 'jenkins/v1',
        operationKeys: ['jenkins.builds.read']
      }],
      mapperVersion: 'jenkins-map/1'
    },
    connector: {
      async check(ctx, port) {
        const res = await port.read('jenkins.builds.read', { probe: true }, ctx.signal);
        return res.ok ? { ok: true, value: { status: 'ok' } } : res;
      },
      async readPage(ctx, req, port) {
        const res = await port.read('jenkins.builds.read', req.query, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            observations: res.value.items.map(item => ({
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'build', externalId: item.id },
              record: item
            })),
            coverage: 'complete',
            candidateCheckpoint: `jk-cp-${ctx.sourceInstanceId}`
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          deliveryRecords: input.observations.map(obs => ({
            kind: 'delivery.build',
            id: `${input.sourceInstanceId}:${obs.record.id}`,
            jobName: obs.record.jobName,
            environment: obs.record.environment,
            status: obs.record.status,
            branch: obs.record.branch,
            commitSha: obs.record.commitSha,
            observedAt: input.observedAt,
            source: obs.source,
            evidenceRefs: [`ev:${input.sourceInstanceId}:${obs.record.id}`],
            groupKey: 'jenkins-delivery'
          }))
        };
      }
    }
  };

  const publicIcal = {
    manifest: {
      pluginId: 'public.ical',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public', 'token'],
      operations: [{ key: 'calendar.window.read', method: 'ICAL', readOnly: true }],
      capabilities: [{
        key: 'calendar.read',
        streamKey: 'calendar',
        dependsOn: [],
        modes: ['replace-window'],
        cursorContractVersion: 'ical/v1',
        operationKeys: ['calendar.window.read']
      }],
      mapperVersion: 'ical-map/1'
    },
    connector: {
      async check(ctx, port) {
        const res = await port.read('calendar.window.read', { probe: true }, ctx.signal);
        return res.ok ? { ok: true, value: { status: 'ok' } } : res;
      },
      async readPage(ctx, req, port) {
        const res = await port.read('calendar.window.read', req.query, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            observations: [{
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'calendar', externalId: res.value.id },
              record: res.value
            }],
            coverage: 'complete',
            candidateCheckpoint: `cal-${res.value.revision}`
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          calendars: input.observations.map(obs => ({
            kind: 'calendar.window',
            ...obs.record,
            mode: 'replace-window',
            coverage: 'complete',
            observedAt: input.observedAt,
            source: obs.source,
            groupKey: 'calendar-window'
          }))
        };
      }
    }
  };

  return { selfBuiltReq, selfBuiltTodo, publicGitlab, publicJenkins, publicIcal };
}

function makeEnterpriseManifest(overrides = {}) {
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.adapter',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      { pluginId: 'enterprise.self-built-req', pluginVersion: '1.0.0' },
      { pluginId: 'enterprise.self-built-todo', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
      { pluginId: 'public.ical', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-req-main',
        sourceInstanceId: 'acme-req',
        pluginId: 'enterprise.self-built-req',
        pluginVersion: '1.0.0',
        label: 'Acme 自研需求平台',
        authMode: 'browser-session',
        allowedHosts: ['req.internal.example'],
        allowedOperations: ['requirements.query'],
        scopeConfig: { module: 'requirements' }
      },
      {
        instanceId: 'inst-todo-main',
        sourceInstanceId: 'acme-todo',
        pluginId: 'enterprise.self-built-todo',
        pluginVersion: '1.0.0',
        label: 'Acme 待办任务平台',
        authMode: 'browser-session',
        allowedHosts: ['todo.internal.example'],
        allowedOperations: ['todos.list'],
        scopeConfig: { module: 'todos' }
      },
      {
        instanceId: 'inst-gitlab-main',
        sourceInstanceId: 'acme-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'Acme GitLab',
        authMode: 'token',
        allowedHosts: ['git.internal.example'],
        allowedOperations: ['gitlab.activity.read'],
        scopeConfig: { group: 'core' }
      },
      {
        instanceId: 'inst-jenkins-sit',
        sourceInstanceId: 'acme-jenkins-sit',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins SIT',
        environment: 'sit',
        authMode: 'token',
        allowedHosts: ['jenkins-sit.internal.example'],
        allowedOperations: ['jenkins.builds.read'],
        scopeConfig: { folder: 'sit-deploy' }
      },
      {
        instanceId: 'inst-jenkins-prod',
        sourceInstanceId: 'acme-jenkins-prod',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins PROD',
        environment: 'prod',
        authMode: 'token',
        allowedHosts: ['jenkins-prod.internal.example'],
        allowedOperations: ['jenkins.builds.read'],
        scopeConfig: { folder: 'prod-release' }
      },
      {
        instanceId: 'inst-cal-statutory',
        sourceInstanceId: 'acme-cal-cn',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '中国大陆法定节假日',
        authMode: 'public',
        allowedHosts: ['cal.internal.example'],
        allowedOperations: ['calendar.window.read'],
        scopeConfig: { role: 'public-statutory' }
      },
      {
        instanceId: 'inst-cal-corp-freeze',
        sourceInstanceId: 'acme-cal-freeze',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '企业封网与调休日历',
        authMode: 'token',
        allowedHosts: ['oa-cal.internal.example'],
        allowedOperations: ['calendar.window.read'],
        scopeConfig: { role: 'enterprise-freeze' }
      }
    ],
    semantics: [
      {
        formatVersion: '0.1',
        semanticId: 'enterprise.acme.req.status-30',
        version: '1',
        kind: 'state-term',
        applicability: { sourceInstanceId: 'acme-req', flow: 'standard' },
        definition: '等待代码审核，不代表需求已完成',
        canonicalTarget: 'work.requirement.state',
        groupKey: 'req-status',
        evidenceRefs: ['obs-1']
      }
    ],
    correlationRules: [
      {
        ruleId: 'acme.todo.to.req',
        version: '1',
        description: 'Todo requirementRef matches requirement displayId',
        fromKinds: ['work.task'],
        targetKind: 'work.requirement',
        relationType: 'belongs_to',
        matchMode: 'exact-display-id',
        sourceField: 'requirementRef',
        groupKey: 'corr-todo-req',
        evidenceRefs: ['workshop-dialogue-1']
      },
      {
        ruleId: 'acme.branch.to.req',
        version: '1',
        description: 'GitLab branch name encodes requirement displayId',
        fromKinds: ['code.branch'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'branch',
        pattern: '(REQ-\\d+)',
        groupKey: 'corr-git-req',
        evidenceRefs: ['workshop-dialogue-2']
      },
      {
        ruleId: 'acme.mr.to.todo',
        version: '1',
        description: 'GitLab merge request title references task displayId',
        fromKinds: ['code.merge-request'],
        targetKind: 'work.task',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '(TODO-\\d+)',
        groupKey: 'corr-git-todo',
        evidenceRefs: ['workshop-dialogue-3']
      },
      {
        ruleId: 'acme.commit.title.to.req',
        version: '1',
        description: 'GitLab commit message may quote requirement title',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        matchMode: 'title-match',
        sourceField: 'message',
        pattern: '\\[([^\\]]+)\\]',
        groupKey: 'corr-commit-title',
        evidenceRefs: ['workshop-dialogue-4']
      },
      {
        ruleId: 'acme.jenkins.sha.to.mr',
        version: '1',
        description: 'Jenkins build commitSha resolves to GitLab merge request',
        fromKinds: ['delivery.build'],
        targetKind: 'code.merge-request',
        relationType: 'produces',
        matchMode: 'commit-sha',
        sourceField: 'commitSha',
        groupKey: 'corr-jenkins-mr',
        evidenceRefs: ['workshop-dialogue-5']
      },
      {
        ruleId: 'acme.jenkins.branch.to.branch',
        version: '1',
        description: 'Jenkins build branch resolves to GitLab branch',
        fromKinds: ['delivery.build'],
        targetKind: 'code.branch',
        relationType: 'produces',
        matchMode: 'branch-name',
        sourceField: 'branch',
        groupKey: 'corr-jenkins-branch',
        evidenceRefs: ['workshop-dialogue-5']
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
        summary: '提交信息须包含任务编号或需求标题，关联对应工作项',
        rules: [
          '格式: <type>(<TODO-编号>): <简要说明>',
          '非需求独立待办使用独立 TODO 编号，禁止编造 REQ 编号'
        ],
        docLinks: ['https://wiki.internal.example/standards/git-commit']
      },
      {
        standardId: 'acme.branch.naming',
        version: '1',
        category: 'branch-naming',
        title: 'Acme 分支命名规范',
        summary: '特性分支包含需求编号以便自动串联',
        rules: ['格式: feat/REQ-<编号>-<短名>']
      }
    ],
    calendarPolicy: {
      policyId: 'acme.cal.policy',
      version: '1',
      businessTimeZone: 'Asia/Shanghai',
      precedence: ['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend'],
      freezeBlocksRelease: true
    },
    authorities: [
      {
        declarationId: 'acme.req.auth',
        sourceInstanceId: 'acme-req',
        entityKind: 'work.requirement',
        authoritativeFields: ['state.completion', 'plannedDate'],
        groupKey: 'req-status'
      },
      {
        declarationId: 'acme.jenkins.non-auth',
        sourceInstanceId: 'acme-jenkins-prod',
        entityKind: 'delivery.build',
        authoritativeFields: ['status'],
        nonAuthoritativeClaims: ['work.requirement.state.completion'],
        groupKey: 'jenkins-delivery'
      }
    ],
    consumptionHints: [
      {
        hintId: 'hint-status-30',
        targetSemanticId: 'enterprise.acme.req.status-30',
        surface: 'both',
        label: '待代码审核',
        explanation: '尚未进入测试或上线，不可据此认为已完成',
        constraints: ['no-inferred-completion']
      }
    ],
    fixtures: [
      { fixtureId: 'fx-standalone-todo', description: '独立待办不丢弃', kind: 'positive', groupKey: 'todo-items' },
      { fixtureId: 'fx-dup-title', description: '同名需求标 candidate', kind: 'counterexample', groupKey: 'corr-commit-title' }
    ],
    evidenceRefs: ['workshop-session-1'],
    ...overrides
  };
}

test('multi-instance binding, Auth-A/B/C broker, asynchronous multi-hop stitching, standalone tasks, ambiguity and authority protection', async () => {
  const plugins = makePlugins();
  let now = Date.parse('2026-12-24T10:00:00Z');
  const transportCalls = [];

  const fixturesBySource = {
    'acme-jenkins-prod': {
      items: [{
        id: 'BUILD-88',
        jobName: 'pay-prod-release',
        environment: 'prod',
        status: 'succeeded',
        branch: 'feat/REQ-108-pay',
        commitSha: 'sha-merge-99'
      }]
    },
    'acme-jenkins-sit': {
      items: [{
        id: 'BUILD-12',
        jobName: 'pay-sit-verify',
        environment: 'sit',
        status: 'failed',
        branch: 'feat/REQ-108-pay',
        commitSha: 'sha-sit-12'
      }]
    },
    'acme-todo': {
      items: [
        { id: 'T-1', code: 'TODO-1', taskType: 'dev', title: '改造清算接口', status: 'doing', completion: 'not-complete', requirementCode: 'REQ-108' },
        { id: 'T-2', code: 'TODO-2', taskType: 'ops', title: '巡检慢 SQL 告警', status: 'open', completion: 'not-complete' },
        { id: 'T-3', code: 'TODO-3', taskType: 'dev', title: '受限项目协助', status: 'open', completion: 'not-complete', requirementCode: 'REQ-SECRET-999' }
      ]
    },
    'acme-gitlab': {
      items: [
        { kind: 'code.branch', id: 'BR-108', repository: 'acme/pay', branch: 'feat/REQ-108-pay' },
        { kind: 'code.merge-request', id: 'MR-42', repository: 'acme/pay', branch: 'feat/REQ-108-pay', targetBranch: 'main', title: 'Merge TODO-1 settlement fix', mergedCommitShas: ['sha-merge-99'] },
        { kind: 'code.commit', id: 'CM-77', repository: 'acme/pay', commitSha: 'sha-dup-77', message: 'perf: [登录性能优化] 缓存预热' }
      ]
    },
    'acme-req': {
      items: [
        { id: 'R-108', code: 'REQ-108', title: '支付结算改造', phase: 'implementation', completion: 'not-complete', rawStatus: '30', plannedDate: '2026-12-30' },
        { id: 'R-201', code: 'REQ-201', title: '登录性能优化', phase: 'implementation', completion: 'not-complete', rawStatus: '30' },
        { id: 'R-202', code: 'REQ-202', title: '登录性能优化', phase: 'testing', completion: 'not-complete', rawStatus: '40' }
      ]
    },
    'acme-cal-cn': {
      id: 'cn-2027-q1',
      calendarRole: 'public-statutory',
      businessTimeZone: 'Asia/Shanghai',
      from: '2027-01-01',
      through: '2027-01-31',
      revision: 1,
      days: [{ date: '2027-01-01', kind: 'holiday', label: '元旦' }]
    },
    'acme-cal-freeze': {
      id: 'corp-freeze-2026',
      calendarRole: 'enterprise-freeze',
      businessTimeZone: 'Asia/Shanghai',
      from: '2026-12-25',
      through: '2026-12-31',
      revision: 2,
      days: [{ date: '2026-12-31', kind: 'freeze', label: '年底封网禁发期' }]
    }
  };

  const foundation = createAdapterFoundation({
    plugins: Object.values(plugins),
    clock: () => now,
    transport: async (req, material) => {
      transportCalls.push({ sourceInstanceId: req.sourceInstanceId, op: req.operationKey, mode: req.credential.mode, hasMaterial: !!material });
      const data = fixturesBySource[req.sourceInstanceId];
      if (!data) return { ok: false, error: { code: 'unavailable' } };
      return { ok: true, value: data };
    }
  });

  // Install digest-pinned enterprise package.
  const enterpriseManifest = makeEnterpriseManifest();
  const digest = await computeManifestDigest(enterpriseManifest);
  const installed = await foundation.installAssetPackage(enterpriseManifest, {
    approvedDigest: digest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-24T09:50:00Z'
  });
  assert.equal(installed.ok, true);

  // Bind multiple instances cleanly from topology (2 Jenkins + 2 Calendars + GitLab + Req + Todo).
  const byId = new Map(enterpriseManifest.topology.map(t => [t.sourceInstanceId, t]));
  const bJenkinsProd = foundation.bindTopologyInstance(byId.get('acme-jenkins-prod'), 'deployments.read');
  const bJenkinsSit = foundation.bindTopologyInstance(byId.get('acme-jenkins-sit'), 'deployments.read');
  const bTodo = foundation.bindTopologyInstance(byId.get('acme-todo'), 'tasks.read');
  const bGitlab = foundation.bindTopologyInstance(byId.get('acme-gitlab'), 'code.read');
  const bReq = foundation.bindTopologyInstance(byId.get('acme-req'), 'requirements.read');
  const bCalCn = foundation.bindTopologyInstance(byId.get('acme-cal-cn'), 'calendar.read');
  const bCalFreeze = foundation.bindTopologyInstance(byId.get('acme-cal-freeze'), 'calendar.read');
  assert.equal(bJenkinsProd.ok && bJenkinsSit.ok && bTodo.ok && bGitlab.ok && bReq.ok && bCalCn.ok && bCalFreeze.ok, true);

  // Personal private calendar reuses the exact same public.ical plugin outside the enterprise artifact.
  const bPersonalCal = foundation.bindTopologyInstance({
    instanceId: 'personal-cal-zhou',
    sourceInstanceId: 'zhou-private-ical',
    pluginId: 'public.ical',
    pluginVersion: '1.0.0',
    label: '周岚个人日历',
    authMode: 'token',
    allowedHosts: ['personal-cal.example'],
    allowedOperations: ['calendar.window.read'],
    scopeConfig: { role: 'personal-private' }
  }, 'calendar.read');
  assert.equal(bPersonalCal.ok, true);

  // Grant subject zhou and configure Auth-A tokens + Auth-B local browser cookies.
  const zhouGrant = foundation.broker.grant('zhou');
  const ac = new AbortController();

  // Auth-C public calendar succeeds with zero credentials!
  const calCnRes = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bCalCn.value,
    request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: {} },
    runId: 'r-cal-cn', scopeKey: 'cal-cn', signal: ac.signal
  });
  assert.equal(calCnRes.ok, true);
  assert.equal(calCnRes.value.mapped.calendars[0].days[0].label, '元旦');

  // Auth-B missing cookie fails closed before transport!
  const unauthReq = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bReq.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: 'r-req-unauth', scopeKey: 'req', signal: ac.signal
  });
  assert.equal(unauthReq.ok, false);
  assert.equal(unauthReq.error.code, 'unauthenticated');

  // Configure local browser SSO cookies (valid until 11:00Z) and tokens.
  foundation.broker.setCredential('zhou', 'acme-req', {
    mode: 'browser-session', cookieHeader: 'SID=local-zhou-1', expiresAt: '2026-12-24T11:00:00Z'
  });
  foundation.broker.setCredential('zhou', 'acme-todo', {
    mode: 'browser-session', cookieHeader: 'SID=local-zhou-2', expiresAt: '2026-12-24T11:00:00Z'
  });
  foundation.broker.setCredential('zhou', 'acme-gitlab', { mode: 'token', secret: 'glpat-local-only' });
  foundation.broker.setCredential('zhou', 'acme-jenkins-prod', { mode: 'token', secret: 'jk-prod-local' });
  foundation.broker.setCredential('zhou', 'acme-jenkins-sit', { mode: 'token', secret: 'jk-sit-local' });
  foundation.broker.setCredential('zhou', 'acme-cal-freeze', { mode: 'token', secret: 'cal-corp-local' });

  // Worst-case asynchronous arrival order:
  // 1) Both Jenkins instances arrive FIRST (before GitLab and Requirement!)
  const jkProdRes = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bJenkinsProd.value,
    request: { capabilityKey: 'deployments.read', mode: 'baseline', query: {} },
    runId: 'r-jk-prod', scopeKey: 'jk-prod', signal: ac.signal
  });
  const jkSitRes = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bJenkinsSit.value,
    request: { capabilityKey: 'deployments.read', mode: 'baseline', query: {} },
    runId: 'r-jk-sit', scopeKey: 'jk-sit', signal: ac.signal
  });
  assert.equal(jkProdRes.ok && jkSitRes.ok, true);

  // 2) Todo tasks arrive SECOND (before Requirements exist!)
  const todoRes = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bTodo.value,
    request: { capabilityKey: 'tasks.read', mode: 'baseline', query: {} },
    runId: 'r-todo', scopeKey: 'todo', signal: ac.signal
  });
  assert.equal(todoRes.ok, true);
  // Before Requirements arrive, all 3 tasks are safely preserved as standalone with unresolved hints.
  const midGraph = foundation.querySubjectGraph('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
  assert.equal(midGraph.ok, true);
  assert.equal(midGraph.value.standaloneTasks.length, 3);
  assert.ok(midGraph.value.unresolvedHints.some(h => h.rawValue === 'REQ-108'));

  // 3) GitLab arrives THIRD
  const glRes = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bGitlab.value,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: {} },
    runId: 'r-gl', scopeKey: 'gl', signal: ac.signal
  });
  assert.equal(glRes.ok, true);

  // 4) Requirements arrive LAST — asynchronous multi-hop recomputation stitches everything!
  const reqRes = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bReq.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: 'r-req', scopeKey: 'req', signal: ac.signal
  });
  assert.equal(reqRes.ok, true);

  const finalGraph = foundation.querySubjectGraph('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
  assert.equal(finalGraph.ok, true);
  const g = finalGraph.value;

  // T-1 stitched to R-108; T-2 (standalone ops) and T-3 (missing/unauthorized REQ-SECRET-999) stay standalone!
  assert.deepEqual(g.standaloneTasks.map(t => t.id).sort(), ['T-2', 'T-3']);
  assert.equal(g.requirements.length, 3); // REQ-SECRET-999 was NEVER fabricated!
  assert.ok(g.unresolvedHints.some(h => h.fromId === 'T-3' && h.rawValue === 'REQ-SECRET-999'));

  // Multi-hop chains stitched asynchronously:
  // Path A: Jenkins PROD BUILD-88 -> MR-42 (via mergedCommitShas) -> T-1 -> R-108 (3 hops!)
  assert.ok(g.chains.some(c =>
    c.fromId === 'acme-jenkins-prod:BUILD-88' && c.toId === 'R-108' && c.hops.length === 3
  ));
  // Path B: Jenkins PROD BUILD-88 -> BR-108 (via branch) -> R-108 (2 hops!)
  assert.ok(g.chains.some(c =>
    c.fromId === 'acme-jenkins-prod:BUILD-88' && c.toId === 'R-108' && c.hops.length === 2
  ));
  // Both Jenkins instances isolated and independently represented.
  assert.deepEqual(g.deliveryRecords.map(d => d.id).sort(), ['acme-jenkins-prod:BUILD-88', 'acme-jenkins-sit:BUILD-12']);

  // Ambiguity protection: commit matching duplicate title "登录性能优化" degrades to candidate!
  const dupRel = g.relations.find(r => r.fromId === 'CM-77');
  assert.ok(dupRel);
  assert.equal(dupRel.status, 'candidate');
  assert.deepEqual(dupRel.candidateTargetIds, ['R-201', 'R-202']);

  // Authority invariant: Jenkins succeeded NEVER marks R-108 complete.
  assert.equal(isAuthoritativeCompletionSource('delivery.build'), false);
  assert.equal(g.requirements.find(r => r.id === 'R-108').state.completion, 'not-complete');

  // Auth-B cookie expiration fails closed automatically!
  now = Date.parse('2026-12-24T11:05:00Z');
  const expiredRes = await foundation.syncInstancePage({
    subject: 'zhou', ...zhouGrant, binding: bReq.value,
    request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
    runId: 'r-req-expired', scopeKey: 'req', signal: ac.signal
  });
  assert.equal(expiredRes.ok, false);
  assert.equal(expiredRes.error.code, 'unauthenticated');

  // Two-subject isolation & immediate revocation fence.
  const linGrant = foundation.broker.grant('lin');
  const linGraph = foundation.querySubjectGraph('lin', linGrant.accessEpoch, linGrant.generation);
  assert.equal(linGraph.ok, true);
  assert.equal(linGraph.value.requirements.length, 0);

  foundation.revokeSubject('zhou');
  const revokedQuery = foundation.querySubjectGraph('zhou', zhouGrant.accessEpoch, zhouGrant.generation);
  assert.equal(revokedQuery.ok, false);
  assert.equal(revokedQuery.error.code, 'revoked');
  // Lin stays unaffected.
  assert.equal(foundation.querySubjectGraph('lin', linGrant.accessEpoch, linGrant.generation).ok, true);
});

test('zero-secret validation, external digest pinning, system-package layering, and evolution triage (mapping vs standard)', async () => {
  const plugins = makePlugins();
  const foundation = createAdapterFoundation({
    plugins: Object.values(plugins),
    transport: async () => ({ ok: true, value: { items: [] } })
  });

  // 1) Reject inline secret / cookie / private token URL inside shared manifests.
  const leakedCookie = makeEnterpriseManifest({
    topology: [{
      instanceId: 'bad-1',
      sourceInstanceId: 'bad-src',
      pluginId: 'enterprise.self-built-req',
      pluginVersion: '1.0.0',
      label: 'Leaked',
      authMode: 'browser-session',
      allowedHosts: ['req.internal.example'],
      allowedOperations: ['requirements.query'],
      scopeConfig: { cookie: 'SID=secret' }
    }]
  });
  const cookieCheck = validateAssetPackageManifest(leakedCookie);
  assert.equal(cookieCheck.ok, false);
  assert.equal(cookieCheck.reason, 'forbidden-inline-secret');

  const leakedCalUrl = makeEnterpriseManifest({
    standards: [{
      standardId: 'bad.cal',
      version: '1',
      category: 'calendar-policy',
      title: 'Leaked private URL',
      summary: 'Oops',
      rules: ['do not leak'],
      docLinks: ['https://cal.example/private.ics?token=supersecret123']
    }]
  });
  assert.equal(validateAssetPackageManifest(leakedCalUrl).ok, false);

  // 2) Reject non-read-only plugin manifests.
  const writePlugin = validatePluginManifest({
    ...plugins.selfBuiltReq.manifest,
    readOnly: false
  });
  assert.equal(writePlugin.ok, false);

  // 3) Reject digest mismatch.
  const v1 = makeEnterpriseManifest();
  const badInstall = await foundation.installAssetPackage(v1, {
    approvedDigest: 'sha256:' + '0'.repeat(64),
    approvedBy: 'maintainer',
    approvedAt: '2026-12-24T10:00:00Z'
  });
  assert.equal(badInstall.ok, false);
  assert.equal(badInstall.error.code, 'forbidden');

  // 4) Install valid Enterprise v1.0.0.
  const v1Digest = await computeManifestDigest(v1);
  const ok1 = await foundation.installAssetPackage(v1, {
    approvedDigest: v1Digest,
    approvedBy: 'maintainer',
    approvedAt: '2026-12-24T10:00:00Z'
  });
  assert.equal(ok1.ok, true);

  // 5) Mount a future System-level Adapter package cleanly on the SAME skeleton (separate package, layered projection).
  const sysPayManifest = {
    formatVersion: '1',
    packageId: 'system.acme.payment',
    packageVersion: '1.0.0',
    scope: 'system',
    systemId: 'sys-payment',
    dependsOnEnterprise: { packageId: 'enterprise.acme.adapter', minVersion: '1.0.0' },
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [],
    topology: [],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [{
      standardId: 'sys.payment.db-readonly',
      version: '1',
      category: 'system-knowledge',
      title: '支付系统工程规范与测试库说明',
      summary: '清算表变更须经过双跑核对，测试环境仅限只读诊断账号',
      rules: ['禁止在测试库直改账务流水表', '发版前执行清算回归脚本']
    }],
    authorities: [],
    consumptionHints: [],
    resourceDescriptors: [{
      resourceId: 'res-pay-sit-db',
      kind: 'database',
      label: '支付 SIT 只读诊断库',
      environment: 'sit',
      nonSecretSpec: { engine: 'postgres', host: 'pay-sit-ro.internal.example', port: 5432, database: 'payment_sit' }
    }],
    fixtures: [],
    evidenceRefs: ['sys-payment-doc-1']
  };
  const sysDigest = await computeManifestDigest(sysPayManifest);
  const sysOk = await foundation.installAssetPackage(sysPayManifest, {
    approvedDigest: sysDigest,
    approvedBy: 'payment-owner',
    approvedAt: '2026-12-24T10:05:00Z'
  });
  assert.equal(sysOk.ok, true);

  // System package CANNOT weaken/override enterprise calendarPolicy or authority red lines.
  const sysOverreach = { ...sysPayManifest, packageVersion: '1.0.1', calendarPolicy: { ...v1.calendarPolicy, freezeBlocksRelease: false } };
  const overreachRes = await foundation.installAssetPackage(sysOverreach, {
    approvedDigest: await computeManifestDigest(sysOverreach),
    approvedBy: 'payment-owner',
    approvedAt: '2026-12-24T10:06:00Z'
  });
  assert.equal(overreachRes.ok, false);
  assert.equal(overreachRes.error.code, 'forbidden');

  const grant = foundation.broker.grant('zhou');
  const projected = foundation.querySubjectAssets('zhou', grant.accessEpoch, grant.generation, {
    systemIds: ['sys-payment'],
    surface: 'agent'
  });
  assert.equal(projected.ok, true);
  assert.equal(projected.value.standards.length, 3);
  assert.equal(projected.value.standards.filter(s => s.sourceScope === 'enterprise').length, 2);
  assert.equal(projected.value.standards.filter(s => s.sourceScope === 'system' && s.systemId === 'sys-payment').length, 1);
  assert.equal(projected.value.calendarPolicy.freezeBlocksRelease, true);

  // 6) Evolution triage: updating ONLY enterprise Git commit convention -> standard-refresh (NO KnowledgeGuard quarantine!)
  const v101 = makeEnterpriseManifest({
    packageVersion: '1.0.1',
    standards: [
      {
        ...v1.standards[0],
        version: '2',
        rules: [...v1.standards[0].rules, '生产热修使用 hotfix(TODO-编号): 前缀']
      },
      v1.standards[1]
    ]
  });
  const ok101 = await foundation.installAssetPackage(v101, {
    approvedDigest: await computeManifestDigest(v101),
    approvedBy: 'maintainer',
    approvedAt: '2026-12-24T10:10:00Z'
  });
  assert.equal(ok101.ok, true);
  assert.equal(ok101.value.revisionImpact.impact, 'standard-refresh');
  assert.equal(ok101.value.revisionImpact.requiresKnowledgeGuard, false);
  assert.equal(ok101.value.revisionImpact.refreshRegistryOnly, true);
  assert.deepEqual(ok101.value.revisionImpact.changedStandards, ['acme.git.commit']);

  // 7) Evolution triage: changing correlation rule -> mapping-correction (REQUIRES KnowledgeGuard!)
  const v110 = makeEnterpriseManifest({
    packageVersion: '1.1.0',
    standards: v101.standards,
    correlationRules: v101.correlationRules.map(r =>
      r.ruleId === 'acme.branch.to.req' ? { ...r, version: '2', pattern: '(?:REQ|STORY)-(\\d+)' } : r
    )
  });
  const ok110 = await foundation.installAssetPackage(v110, {
    approvedDigest: await computeManifestDigest(v110),
    approvedBy: 'maintainer',
    approvedAt: '2026-12-24T10:15:00Z'
  });
  assert.equal(ok110.ok, true);
  assert.equal(ok110.value.revisionImpact.impact, 'mapping-correction');
  assert.equal(ok110.value.revisionImpact.requiresKnowledgeGuard, true);
  assert.ok(ok110.value.revisionImpact.affectedGroups.includes('corr-git-req'));
});

test('ScopedReadPort rejects undeclared/write operations and discards in-flight responses after revocation', async () => {
  const plugins = makePlugins();
  let resolveSlow;
  const slowTransport = new Promise(resolve => { resolveSlow = resolve; });

  const foundation = createAdapterFoundation({
    plugins: [
      {
        ...plugins.publicGitlab,
        connector: {
          ...plugins.publicGitlab.connector,
          async readPage(ctx, req, port) {
            if (req.query.tryWrite) {
              return port.read('gitlab.mr.merge', {}, ctx.signal);
            }
            const res = await port.read('gitlab.activity.read', req.query, ctx.signal);
            if (!res.ok) return res;
            return { ok: true, value: { observations: [], coverage: 'complete' } };
          }
        }
      }
    ],
    transport: async () => slowTransport
  });

  const binding = foundation.bindTopologyInstance(
    makeEnterpriseManifest().topology.find(t => t.sourceInstanceId === 'acme-gitlab'),
    'code.read'
  );
  assert.equal(binding.ok, true);
  const grant = foundation.broker.grant('zhou');
  foundation.broker.setCredential('zhou', 'acme-gitlab', { mode: 'token', secret: 'glpat-1' });
  const ac = new AbortController();

  // Undeclared write operation is rejected before transport.
  const writeAttempt = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: binding.value,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { tryWrite: true } },
    runId: 'r-write', scopeKey: 'gl', signal: ac.signal
  });
  assert.equal(writeAttempt.ok, false);
  assert.equal(writeAttempt.error.code, 'forbidden');

  // Revoking while transport is in flight causes fail-closed 'revoked' when response arrives.
  const pending = foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: binding.value,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: {} },
    runId: 'r-slow', scopeKey: 'gl', signal: ac.signal
  });
  foundation.revokeSubject('zhou');
  resolveSlow({ ok: true, value: { items: [] } });
  const late = await pending;
  assert.equal(late.ok, false);
  assert.equal(late.error.code, 'revoked');
});
