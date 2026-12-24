import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath
} from '../../packages/contracts/src/adapter-sdk.ts';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import { createScopedHttpTransport } from '../../packages/worknerve/src/composition/http-transport.ts';
import { createWorkshopSession } from '../../packages/worknerve/src/composition/workshop-session.ts';
import {
  importSanitizedBundle
} from '../../packages/worknerve/src/domains/adapter/browser-exploration.ts';
import { isAuthoritativeCompletionSource } from '../../packages/worknerve/src/domains/adapter/correlation-engine.ts';
import {
  createGitLabPlugin,
  createICalendarPlugin,
  createJenkinsPlugin
} from '../../packages/worknerve/src/domains/adapter/plugins/index.ts';
import { runBrowserExplorationSession } from '../../scripts/workshop-browser-probe.mjs';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

/**
 * Custom enterprise read-only AdapterPlugin for the self-built undocumented
 * Requirement & Standalone Todo platform (ADR-0005 Step 2/3/4).
 * Uses strictly `ReadPort` with Auth-B local browser SSO cookie; never touches
 * raw cookies, URLs, or write endpoints like `/api/req/approve`.
 */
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
        {
          key: 'portal.req.query',
          method: 'POST',
          readOnly: true,
          description: 'Read-only POST query for self-built requirements'
        },
        {
          key: 'portal.todo.list',
          method: 'POST',
          readOnly: true,
          description: 'Read-only POST query for linked & standalone todos'
        }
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
        return {
          ok: true,
          value: Object.freeze({
            status: 'ok',
            serverVersion: 'acme-portal-1.0'
          })
        };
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
              ...(body?.hasMore ? { nextPageToken: String(page + 1) } : {}),
              coverage: body?.hasMore ? 'partial' : 'complete',
              ...(!body?.hasMore ? { candidateCheckpoint: `portal-req:p${page}:${ctx.observedAt}` } : {})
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
              ...(body?.hasMore ? { nextPageToken: String(page + 1) } : {}),
              coverage: body?.hasMore ? 'partial' : 'complete',
              ...(!body?.hasMore ? { candidateCheckpoint: `portal-todo:p${page}:${ctx.observedAt}` } : {})
            })
          };
        }
        return { ok: false, error: { code: 'unsupported', message: `Unsupported capability ${req.capabilityKey}` } };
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
            const state = statusCode === 90
              ? { phase: 'released', completion: 'complete', sourceState: String(statusCode) }
              : statusCode === 30
                ? { phase: 'testing', completion: 'not-complete', sourceState: String(statusCode) }
                : { phase: 'developing', completion: 'not-complete', sourceState: String(statusCode) };
            requirements.push(Object.freeze({
              kind: 'work.requirement',
              id: String(rec.id),
              displayId: String(rec.reqNo),
              title: String(rec.title),
              state: Object.freeze(state),
              ...(rec.plannedDate ? { plannedDate: String(rec.plannedDate) } : {}),
              ...(rec.owner ? { ownerRef: String(rec.owner) } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:req:${rec.reqNo}`]),
              groupKey: 'req-status'
            }));
          } else if (obs.source.resourceType === 'portal.todo') {
            const statusCode = Number(rec.statusCode);
            const state = statusCode === 90
              ? { phase: 'done', completion: 'complete', sourceState: String(statusCode) }
              : { phase: 'in-progress', completion: 'not-complete', sourceState: String(statusCode) };
            tasks.push(Object.freeze({
              kind: 'work.task',
              id: String(rec.id),
              displayId: String(rec.todoNo),
              taskType: String(rec.todoType ?? 'TASK'),
              title: String(rec.title),
              state: Object.freeze(state),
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

test('ADR-0005 Step 4 full end-to-end closure: headless L0/L1/L2 exploration -> dual-network substrate -> onboarding & check() -> worst-case async multi-hop -> fail-closed expiry/revocation -> 4-type evolution & safe rollback', async t => {
  const intranet = await startSimulatedIntranet();
  t.after(async () => {
    await intranet.close();
  });

  // =========================================================================
  // PHASE 1: Real headless Playwright L0/L1/L2 exploration on self-built portal
  // =========================================================================
  let capturedAuthBCookie;
  const exploreResult = await runBrowserExplorationSession({
    bundleId: 'acme-portal-l0-l2-20261224',
    entryUrl: `${intranet.portal.baseUrl}/login`,
    allowedHosts: [intranet.portal.host],
    platformLabel: 'Acme Self-Built Requirement & Todo Portal',
    targetPlatformVersion: 'acme-portal-1.0',
    onAuthBSessionCookie(cookieInfo) {
      capturedAuthBCookie = cookieInfo;
    },
    async browseScenario({ page, captureDom, waitForNetworkIdle }) {
      await page.fill('#username', intranet.credentials.portalUsername);
      await page.fill('#password', intranet.credentials.portalPassword);
      await Promise.all([
        page.waitForURL('**/portal'),
        page.click('#btn-login')
      ]);
      await page.waitForSelector('#portal-status[data-loaded="true"]');
      await waitForNetworkIdle();
      await captureDom();

      // Trigger dangerous write button during browsing — Playwright L2 route guard MUST abort it in-flight!
      await page.click('#btn-approve-req');
      await waitForNetworkIdle();
    },
    l1Probes: [
      { method: 'POST', path: '/api/req/query', body: { page: 2, pageSize: 2, scope: 'my-team' } },
      { method: 'POST', path: '/api/todo/list', body: { page: 1, pageSize: 2, includeStandalone: true } },
      // Attempting L1 probe against dangerous write endpoint MUST be rejected!
      { method: 'POST', path: '/api/req/approve', body: { reqNo: 'REQ-501', decision: 'APPROVE' } }
    ],
    l2GuardChecks: [
      { method: 'POST', path: '/api/req/approve', body: { reqNo: 'REQ-501', decision: 'APPROVE' } }
    ]
  });

  // Auth-B cookie captured strictly in local callback, NEVER leaked into SanitizedObservationBundle!
  assert.ok(capturedAuthBCookie, 'Auth-B cookie must be delivered to local callback');
  assert.equal(capturedAuthBCookie.cookieHeader, intranet.getActiveSessionCookie());
  assert.ok(capturedAuthBCookie.cookieNames.includes('SID'));
  assert.equal(exploreResult.authBCaptureMeta.captured, true);
  assert.equal(exploreResult.authBCaptureMeta.deliveredToLocalCallback, true);

  const rawSidValue = intranet.getActiveSessionCookie().split('=')[1];
  assert.equal(exploreResult.bundleJson.includes(rawSidValue), false, 'Raw SID cookie MUST NOT appear in bundle');
  assert.equal(exploreResult.bundleJson.includes(intranet.credentials.portalPassword), false, 'SSO password MUST NOT appear in bundle');
  assert.equal(exploreResult.bundle.sanitizationSummary.verifiedZeroSecrets, true);
  assert.equal(findForbiddenSecretPath(exploreResult.bundle), undefined);
  assert.equal(exploreResult.bundle.authHint.detectedMode, 'browser-session');
  assert.equal(exploreResult.bundle.authHint.cookieObservedLocally, true);

  // L0 passive captured BOTH read-only POST query APIs + DOM clues (status 30 & standalone todo)
  const l0Paths = new Set(exploreResult.l0Exchanges.map(e => `${e.method} ${e.path}`));
  assert.ok(l0Paths.has('POST /api/req/query'), 'L0 must capture POST /api/req/query');
  assert.ok(l0Paths.has('POST /api/todo/list'), 'L0 must capture POST /api/todo/list');
  assert.ok(exploreResult.domClues.length >= 1);
  assert.ok(exploreResult.domClues.some(d => d.statusBadges.includes('30') || d.statusBadges.includes('测试中')));

  // L1 read probes: POST queries allowed & succeeded, dangerous approve rejected!
  const reqL1 = exploreResult.l1ProbeResults.find(r => r.path === '/api/req/query');
  const todoL1 = exploreResult.l1ProbeResults.find(r => r.path === '/api/todo/list');
  const approveL1 = exploreResult.l1ProbeResults.find(r => r.path === '/api/req/approve');
  assert.equal(reqL1?.allowed, true);
  assert.equal(reqL1?.status, 200);
  assert.equal(todoL1?.allowed, true);
  assert.equal(todoL1?.status, 200);
  assert.equal(approveL1?.allowed, false);

  // L2 guard blocked /api/req/approve (0 real server hits!) and excluded it from readOnly candidateOperations
  assert.equal(intranet.stats.approveCalls.length, 0, 'Dangerous /api/req/approve MUST NEVER reach server');
  assert.ok(exploreResult.bundle.blockedEndpoints.some(b => b.path === '/api/req/approve' && b.admittedToReadOnlySync === false));
  assert.ok(exploreResult.bundle.candidateOperations.length >= 2);
  assert.ok(exploreResult.bundle.candidateOperations.every(op => op.readOnly === true));
  assert.equal(exploreResult.bundle.candidateOperations.some(op => op.key.includes('approve')), false);

  // Offline dual-network bundle round-trip verification
  const reimportedBundle = await importSanitizedBundle(exploreResult.bundleJson);
  assert.equal(reimportedBundle.ok, true);
  assert.equal(reimportedBundle.value.digest, exploreResult.bundle.digest);

  // =========================================================================
  // PHASE 2: External-network draft assembly -> intranet rebind -> holdout -> digest lock & install
  // =========================================================================
  let virtualNowMs = Date.parse('2026-12-24T10:00:00Z');
  const clock = () => virtualNowMs;
  const nowIso = () => new Date(virtualNowMs).toISOString();

  const transport = createScopedHttpTransport({
    endpoints: {
      'acme-portal::portal.req.query': {
        method: 'POST',
        baseUrl: intranet.portal.baseUrl,
        buildRequest: p => ({
          path: '/api/req/query',
          contentType: 'application/json',
          body: JSON.stringify({ page: p.page ?? 1, pageSize: p.pageSize ?? 20 })
        })
      },
      'acme-portal::portal.todo.list': {
        method: 'POST',
        baseUrl: intranet.portal.baseUrl,
        buildRequest: p => ({
          path: '/api/todo/list',
          contentType: 'application/json',
          body: JSON.stringify({ page: p.page ?? 1, pageSize: p.pageSize ?? 20 })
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
        buildRequest: p => ({
          path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/repository/branches?page=${encodeURIComponent(String(p.page ?? '1'))}`
        })
      },
      'acme-gitlab::gitlab.merge_requests.list': {
        method: 'GET',
        baseUrl: intranet.gitlab.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: p => ({
          path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/merge_requests`
        })
      },
      'acme-gitlab::gitlab.commits.list': {
        method: 'GET',
        baseUrl: intranet.gitlab.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: p => ({
          path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/repository/commits`
        })
      },
      'acme-jenkins-sit::jenkins.info.read': {
        method: 'GET',
        baseUrl: intranet.jenkinsSit.baseUrl,
        tokenHeader: 'basic',
        buildRequest: () => ({ path: '/api/json?tree=mode,jobs[name]' })
      },
      'acme-jenkins-sit::jenkins.job.builds.list': {
        method: 'GET',
        baseUrl: intranet.jenkinsSit.baseUrl,
        tokenHeader: 'basic',
        buildRequest: p => ({
          path: `/job/${encodeURIComponent(String(p.job))}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]`
        })
      },
      'acme-jenkins-prod::jenkins.info.read': {
        method: 'GET',
        baseUrl: intranet.jenkinsProd.baseUrl,
        tokenHeader: 'basic',
        buildRequest: () => ({ path: '/api/json?tree=mode,jobs[name]' })
      },
      'acme-jenkins-prod::jenkins.job.builds.list': {
        method: 'GET',
        baseUrl: intranet.jenkinsProd.baseUrl,
        tokenHeader: 'basic',
        buildRequest: p => ({
          path: `/job/${encodeURIComponent(String(p.job))}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]`
        })
      },
      'acme-jenkins-uat::jenkins.info.read': {
        method: 'GET',
        baseUrl: intranet.jenkinsUat.baseUrl,
        tokenHeader: 'basic',
        buildRequest: () => ({ path: '/api/json?tree=mode,jobs[name]' })
      },
      'acme-jenkins-uat::jenkins.job.builds.list': {
        method: 'GET',
        baseUrl: intranet.jenkinsUat.baseUrl,
        tokenHeader: 'basic',
        buildRequest: p => ({
          path: `/job/${encodeURIComponent(String(p.job))}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]`
        })
      },
      'acme-cal-public::calendar.feed.read': {
        method: 'GET',
        baseUrl: intranet.ical.baseUrl,
        responseKind: 'text',
        buildRequest: () => ({ path: '/public-holidays.ics' })
      },
      'acme-cal-enterprise::calendar.feed.read': {
        method: 'GET',
        baseUrl: intranet.ical.baseUrl,
        tokenHeader: 'bearer',
        responseKind: 'text',
        buildRequest: () => ({ path: '/enterprise-freeze.ics' })
      },
      'personal-zhou-cal::calendar.feed.read': {
        method: 'GET',
        baseUrl: intranet.ical.baseUrl,
        tokenHeader: 'bearer',
        responseKind: 'text',
        buildRequest: () => ({ path: '/personal-zhou.ics' })
      }
    }
  });

  const foundation = createAdapterFoundation({
    plugins: [
      createSelfBuiltPortalPlugin(),
      createGitLabPlugin(),
      createJenkinsPlugin(),
      createICalendarPlugin()
    ],
    transport,
    clock,
    nowIso
  });

  const workshop = createWorkshopSession({ foundation, nowIso });

  // Step 2a: Start external-network dual-network prep session & submit sanitized bundle
  const started = workshop.startSession({
    sessionId: 'ws-acme-e2e-v1',
    mode: 'dual-network-prep',
    packageId: 'enterprise.acme.dev',
    packageVersion: '1.0.0-draft',
    networkOrigin: 'external-prep',
    targetGoal: 'Connect self-built req/todo portal, GitLab 15.11, dual Jenkins, and enterprise calendars'
  });
  assert.equal(started.ok, true);

  const cluesRes = workshop.submitObservedClues({
    bundleId: reimportedBundle.value.bundleId,
    sourceInstanceId: 'acme-portal',
    observationSummary: 'Headless L0/L1/L2 exploration of self-built req/todo portal with Auth-B SSO cookie',
    observedOperations: reimportedBundle.value.candidateOperations,
    observedFields: reimportedBundle.value.fieldClues.map(c => c.fieldPath),
    observedStatuses: ['20=开发中', '30=测试中(未完成)', '90=已上线完成'],
    sanitizedBundle: reimportedBundle.value,
    evidenceRefs: [`bundle-digest:${reimportedBundle.value.digest}`]
  });
  assert.equal(cluesRes.ok, true);

  // Step 2b: Confirm 6-layer enterprise substrate with external-prep placeholder hosts & targetPlatformVersions
  const externalPrepTopology = [
    {
      instanceId: 'inst-portal',
      sourceInstanceId: 'acme-portal',
      pluginId: 'enterprise.acme.portal',
      pluginVersion: '1.0.0',
      label: '自研需求与独立待办平台',
      targetPlatformVersion: 'acme-portal-1.0',
      authMode: 'browser-session',
      allowedHosts: ['portal.external-prep.invalid'],
      allowedOperations: ['portal.req.query', 'portal.todo.list'],
      scopeConfig: { pageSize: 20 }
    },
    {
      instanceId: 'inst-gitlab',
      sourceInstanceId: 'acme-gitlab',
      pluginId: 'public.gitlab',
      pluginVersion: '1.0.0',
      label: '内网 GitLab',
      targetPlatformVersion: 'gitlab-15.11',
      authMode: 'token',
      allowedHosts: ['gitlab.external-prep.invalid'],
      allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
      scopeConfig: { project: 'pay' }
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
      allowedHosts: ['jenkins-sit.external-prep.invalid'],
      allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
      scopeConfig: { job: 'pay-sit' }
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
      allowedHosts: ['jenkins-prod.external-prep.invalid'],
      allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
      scopeConfig: { job: 'pay-prod' }
    },
    {
      instanceId: 'inst-cal-public',
      sourceInstanceId: 'acme-cal-public',
      pluginId: 'public.ical',
      pluginVersion: '1.0.0',
      label: '法定节假日日历',
      authMode: 'public',
      allowedHosts: ['cal.external-prep.invalid'],
      allowedOperations: ['calendar.feed.read'],
      scopeConfig: { calendarRole: 'public-statutory' }
    },
    {
      instanceId: 'inst-cal-enterprise',
      sourceInstanceId: 'acme-cal-enterprise',
      pluginId: 'public.ical',
      pluginVersion: '1.0.0',
      label: '企业封网与调休日历',
      authMode: 'token',
      allowedHosts: ['cal.external-prep.invalid'],
      allowedOperations: ['calendar.feed.read'],
      scopeConfig: { calendarRole: 'enterprise-freeze' }
    }
  ];

  const baseSemantics = [
    {
      formatVersion: '0.1',
      semanticId: 'acme.req.status.30',
      version: '1.0.0',
      kind: 'state-term',
      applicability: { source: 'acme-portal', entity: 'work.requirement' },
      definition: '状态码 30 表示测试中，尚未正式上线完成 (not-complete)',
      canonicalTarget: 'state.testing.not-complete',
      groupKey: 'req-status',
      evidenceRefs: ['dom:status-legend', 'human:maint-lin']
    },
    {
      formatVersion: '0.1',
      semanticId: 'acme.todo.type.ops_standalone',
      version: '1.0.0',
      kind: 'task-type-term',
      applicability: { source: 'acme-portal', entity: 'work.task' },
      definition: 'OPS_STANDALONE 为不绑定需求的独立运维待办，核心必须保留且不得伪造父需求',
      canonicalTarget: 'work.task.standalone',
      groupKey: 'todo-items',
      evidenceRefs: ['dom:todo-table', 'human:maint-lin']
    }
  ];

  const baseCorrelationRules = [
    {
      ruleId: 'portal.todo.to.req',
      version: '1.0.0',
      description: 'Todo requirementRef -> Requirement displayId',
      fromKinds: ['work.task'],
      targetKind: 'work.requirement',
      relationType: 'belongs_to',
      matchMode: 'exact-display-id',
      sourceField: 'requirementRef',
      groupKey: 'corr-portal',
      evidenceRefs: ['ws-acme-e2e-v1']
    },
    {
      ruleId: 'gl.mr.title.to.todo',
      version: '1.0.0',
      description: 'GitLab MR title (TODO-xxx) -> Task displayId',
      fromKinds: ['code.merge-request'],
      targetKind: 'work.task',
      relationType: 'implements',
      matchMode: 'exact-display-id',
      sourceField: 'title',
      pattern: '(TODO-\\d+)',
      groupKey: 'corr-gitlab',
      evidenceRefs: ['ws-acme-e2e-v1']
    },
    {
      ruleId: 'gl.commit.msg.to.todo',
      version: '1.0.0',
      description: 'GitLab commit message (TODO-xxx) -> Task displayId',
      fromKinds: ['code.commit'],
      targetKind: 'work.task',
      relationType: 'implements',
      matchMode: 'exact-display-id',
      sourceField: 'message',
      pattern: '(TODO-\\d+)',
      groupKey: 'corr-gitlab',
      evidenceRefs: ['ws-acme-e2e-v1']
    },
    {
      ruleId: 'gl.commit.title.to.req',
      version: '1.0.0',
      description: 'GitLab commit [TITLE:...] -> Requirement title-match (duplicate degrades to candidate)',
      fromKinds: ['code.commit'],
      targetKind: 'work.requirement',
      relationType: 'related_to',
      matchMode: 'title-match',
      sourceField: 'message',
      pattern: '\\[TITLE:([^\\]]+)\\]',
      groupKey: 'corr-gitlab',
      evidenceRefs: ['ws-acme-e2e-v1']
    },
    {
      ruleId: 'gl.branch.to.req',
      version: '1.0.0',
      description: 'GitLab branch feat/REQ-xxx -> Requirement displayId',
      fromKinds: ['code.branch'],
      targetKind: 'work.requirement',
      relationType: 'implements',
      matchMode: 'exact-display-id',
      sourceField: 'branch',
      pattern: '(REQ-\\d+)',
      groupKey: 'corr-gitlab',
      evidenceRefs: ['ws-acme-e2e-v1']
    },
    {
      ruleId: 'jk.sha.to.mr',
      version: '1.0.0',
      description: 'Jenkins commitSha -> GitLab MR mergedCommitShas',
      fromKinds: ['delivery.build'],
      targetKind: 'code.merge-request',
      relationType: 'produces',
      matchMode: 'commit-sha',
      sourceField: 'commitSha',
      groupKey: 'corr-jenkins',
      evidenceRefs: ['ws-acme-e2e-v1']
    },
    {
      ruleId: 'jk.branch.to.gl-branch',
      version: '1.0.0',
      description: 'Jenkins branch -> GitLab branch',
      fromKinds: ['delivery.build'],
      targetKind: 'code.branch',
      relationType: 'produces',
      matchMode: 'branch-name',
      sourceField: 'branch',
      groupKey: 'corr-jenkins',
      evidenceRefs: ['ws-acme-e2e-v1']
    }
  ];

  const baseStandards = [
    {
      standardId: 'std-git-commit',
      version: '1.0.0',
      category: 'git-commit',
      title: 'Acme Git 提交规范',
      summary: 'Commit message 必须包含 TODO-xxx 任务编号',
      rules: ['format: <type>(TODO-<id>): <subject>']
    },
    {
      standardId: 'std-branch-naming',
      version: '1.0.0',
      category: 'branch-naming',
      title: 'Acme 分支命名规范',
      summary: '开发分支包含 REQ-xxx 需求编号',
      rules: ['pattern: feat/REQ-<id>-<slug>']
    }
  ];

  const baseCalendarPolicy = {
    policyId: 'acme-cal-policy',
    version: '1.0.0',
    businessTimeZone: 'Asia/Shanghai',
    precedence: ['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend'],
    freezeBlocksRelease: true
  };

  const baseAuthorities = [
    {
      declarationId: 'auth-portal-req',
      sourceInstanceId: 'acme-portal',
      entityKind: 'work.requirement',
      authoritativeFields: ['state', 'plannedDate', 'title'],
      groupKey: 'req-status'
    },
    {
      declarationId: 'auth-jenkins-non-completion',
      sourceInstanceId: 'acme-jenkins-prod',
      entityKind: 'delivery.build',
      authoritativeFields: ['status', 'observedAt'],
      nonAuthoritativeClaims: ['work.requirement.completion', 'work.task.completion'],
      groupKey: 'jenkins-delivery'
    }
  ];

  const baseHints = [
    {
      hintId: 'hint-status-30',
      targetSemanticId: 'acme.req.status.30',
      surface: 'both',
      label: '测试中(30)',
      explanation: '仅表示提测中，即便 Jenkins PROD 构建成功也不能视为需求正式完成'
    }
  ];

  const baseFixtures = [
    { fixtureId: 'fx-multihop-pos', description: 'Jenkins -> MR -> Todo -> Req multi-hop', kind: 'positive', groupKey: 'corr-jenkins' },
    { fixtureId: 'fx-dup-title-counter', description: 'Duplicate req title degrades to candidate', kind: 'counterexample', groupKey: 'corr-gitlab' },
    { fixtureId: 'fx-l2-approve-counter', description: 'L2 /api/req/approve blocked from read-only sync', kind: 'counterexample', groupKey: 'req-status' }
  ];

  const confirmed = workshop.confirmRulesAndStandards({
    confirmedBy: 'maint-lin',
    confirmerKind: 'human-maintainer',
    topology: externalPrepTopology,
    semantics: baseSemantics,
    correlationRules: baseCorrelationRules,
    identityRules: [
      { ruleId: 'id-gitlab-author', sourceInstanceId: 'acme-gitlab', fieldPath: 'authorRef', identityDomain: 'corp-sso', role: 'author' }
    ],
    standards: baseStandards,
    calendarPolicy: baseCalendarPolicy,
    authorities: baseAuthorities,
    consumptionHints: baseHints,
    fixtures: baseFixtures,
    evidenceRefs: ['review:external-prep']
  });
  assert.equal(confirmed.ok, true);

  // Freeze external-prep draft
  const draftFrozen = await workshop.freezeCandidate({
    packageVersion: '1.0.0-draft',
    networkOrigin: 'external-prep'
  });
  assert.equal(draftFrozen.ok, true);
  assert.equal(draftFrozen.value.status, 'candidate-unapproved');
  assert.equal(draftFrozen.value.networkOrigin, 'external-prep');
  const externalDraftDigest = draftFrozen.value.digest;

  // Rebind external-prep draft to real intranet loopback hosts!
  const rebound = await workshop.rebindIntranetDraft({
    packageVersion: '1.0.0',
    instances: {
      'inst-portal': { allowedHosts: [intranet.portal.host] },
      'inst-gitlab': { allowedHosts: [intranet.gitlab.host] },
      'inst-jenkins-sit': { allowedHosts: [intranet.jenkinsSit.host] },
      'inst-jenkins-prod': { allowedHosts: [intranet.jenkinsProd.host] },
      'inst-cal-public': { allowedHosts: [intranet.ical.host] },
      'inst-cal-enterprise': { allowedHosts: [intranet.ical.host] }
    },
    evidenceRefs: ['intranet-rebind:2026-12-24']
  });
  assert.equal(rebound.ok, true);
  assert.equal(rebound.value.networkOrigin, 'intranet');
  assert.equal(rebound.value.digestChanged, true);
  assert.notEqual(rebound.value.digest, externalDraftDigest);
  assert.equal(rebound.value.requiresFreshVerification, true);
  const v1Digest = rebound.value.digest;

  // Reject unverified install & reject agent self-approval!
  const unverifiedInstall = await workshop.approveAndInstall({
    approvedDigest: v1Digest,
    approvedBy: 'maint-lin',
    approvedAt: nowIso(),
    approverKind: 'human-maintainer'
  });
  assert.equal(unverifiedInstall.ok, false);
  assert.equal(unverifiedInstall.error.code, 'forbidden');

  // Run fresh intranet holdout verification
  const holdoutV1 = await workshop.runHoldoutVerification({
    requireCounterexample: true,
    cases: [
      { caseId: 'h-multihop', kind: 'positive', groupKey: 'corr-jenkins', passed: true },
      { caseId: 'h-standalone', kind: 'positive', groupKey: 'todo-items', passed: true },
      { caseId: 'h-dup-title', kind: 'counterexample', groupKey: 'corr-gitlab', passed: true },
      { caseId: 'h-l2-blocked', kind: 'counterexample', groupKey: 'req-status', passed: true }
    ]
  });
  assert.equal(holdoutV1.ok, true);
  assert.equal(holdoutV1.value.passed, true);
  assert.equal(holdoutV1.value.verifiedDigest, v1Digest);

  // Agent self-approval MUST be rejected even after passing holdout verification!
  const agentSelfApprove = await workshop.approveAndInstall({
    approvedDigest: v1Digest,
    approvedBy: 'workshop-agent',
    approvedAt: nowIso(),
    approverKind: 'agent'
  });
  assert.equal(agentSelfApprove.ok, false);
  assert.equal(agentSelfApprove.error.code, 'forbidden');

  // External human approval with old external-prep digest MUST be rejected!
  const staleDigestInstall = await workshop.approveAndInstall({
    approvedDigest: externalDraftDigest,
    approvedBy: 'maint-lin',
    approvedAt: nowIso(),
    approverKind: 'human-maintainer'
  });
  assert.equal(staleDigestInstall.ok, false);
  assert.equal(staleDigestInstall.error.code, 'forbidden');

  // External human digest lock & install SUCCEEDS!
  const installedV1 = await workshop.approveAndInstall({
    approvedDigest: v1Digest,
    approvedBy: 'maint-lin',
    approvedAt: nowIso(),
    approverKind: 'human-maintainer'
  });
  assert.equal(installedV1.ok, true);
  assert.equal(installedV1.value.installed.digest, v1Digest);

  // =========================================================================
  // PHASE 3: Member onboarding checklist -> Auth-A/B/C binding (incl. personal private calendar outside enterprise artifact) -> real HTTP check() version probing
  // =========================================================================
  const checklistBefore = workshop.getMemberOnboardingChecklist({});
  assert.equal(checklistBefore.ok, true);
  assert.equal(checklistBefore.value.totalDeclaredSources, 6);
  assert.equal(checklistBefore.value.readyCount, 1); // Only Auth-C public holidays auto-ready
  assert.equal(checklistBefore.value.pendingCount, 5);
  assert.equal(checklistBefore.value.allReady, false);
  assert.deepEqual(checklistBefore.value.inspectedCliTools, []); // Never scans unrelated local tools!

  const portalChecklist = checklistBefore.value.items.find(i => i.sourceInstanceId === 'acme-portal');
  assert.equal(portalChecklist?.authChannel, 'Auth-B');
  assert.equal(portalChecklist?.actionRequired, 'browser-sso-login');
  assert.equal(portalChecklist?.storesLocallyOnly, true);

  const pubCalChecklist = checklistBefore.value.items.find(i => i.sourceInstanceId === 'acme-cal-public');
  assert.equal(pubCalChecklist?.authChannel, 'Auth-C');
  assert.equal(pubCalChecklist?.status, 'ready');

  // Personal private calendar is strictly OUTSIDE the shared enterprise artifact!
  const installedManifest = foundation.assets.getEnterprisePackage().manifest;
  assert.equal(
    installedManifest.topology.some(i => i.sourceInstanceId === 'personal-zhou-cal'),
    false,
    'Personal private calendar must stay outside shared enterprise artifact'
  );

  // Bind member 'zhou' local credentials (Auth-A tokens + Auth-B cookie from real Playwright capture + personal private calendar)
  const grant = foundation.broker.grant('zhou');
  const cookieExpiresAt = new Date(virtualNowMs + 60 * 60 * 1000).toISOString();
  foundation.broker.setCredential('zhou', 'acme-portal', {
    mode: 'browser-session',
    cookieHeader: capturedAuthBCookie.cookieHeader,
    expiresAt: cookieExpiresAt
  });
  foundation.broker.setCredential('zhou', 'acme-gitlab', { mode: 'token', secret: intranet.credentials.gitlabToken });
  foundation.broker.setCredential('zhou', 'acme-jenkins-sit', { mode: 'token', secret: intranet.credentials.jenkinsSitSecret });
  foundation.broker.setCredential('zhou', 'acme-jenkins-prod', { mode: 'token', secret: intranet.credentials.jenkinsProdSecret });
  foundation.broker.setCredential('zhou', 'acme-cal-enterprise', { mode: 'token', secret: intranet.credentials.enterpriseCalToken });
  foundation.broker.setCredential('zhou', 'personal-zhou-cal', { mode: 'token', secret: intranet.credentials.personalCalToken });

  const checklistAfter = workshop.getMemberOnboardingChecklist({
    configuredCredentials: {
      'acme-portal': { mode: 'browser-session', valid: true, expiresAt: cookieExpiresAt },
      'acme-gitlab': { mode: 'token', valid: true },
      'acme-jenkins-sit': { mode: 'token', valid: true },
      'acme-jenkins-prod': { mode: 'token', valid: true },
      'acme-cal-enterprise': { mode: 'token', valid: true }
    }
  });
  assert.equal(checklistAfter.ok, true);
  assert.equal(checklistAfter.value.allReady, true);
  assert.equal(checklistAfter.value.pendingCount, 0);

  // Bind all enterprise topology instances + local personal private calendar binding
  const topoBySource = new Map(installedManifest.topology.map(i => [i.sourceInstanceId, i]));
  const bPortalReq = foundation.bindTopologyInstance(topoBySource.get('acme-portal'), 'requirements.read').value;
  const bPortalTodo = foundation.bindTopologyInstance(topoBySource.get('acme-portal'), 'tasks.read').value;
  const bGitlab = foundation.bindTopologyInstance(topoBySource.get('acme-gitlab'), 'code.read').value;
  const bJenkinsSit = foundation.bindTopologyInstance(topoBySource.get('acme-jenkins-sit'), 'deployments.read').value;
  const bJenkinsProd = foundation.bindTopologyInstance(topoBySource.get('acme-jenkins-prod'), 'deployments.read').value;
  const bCalPublic = foundation.bindTopologyInstance(topoBySource.get('acme-cal-public'), 'calendar.read').value;
  const bCalEnterprise = foundation.bindTopologyInstance(topoBySource.get('acme-cal-enterprise'), 'calendar.read').value;
  const bCalPersonal = foundation.bindTopologyInstance({
    instanceId: 'local-personal-zhou-cal',
    sourceInstanceId: 'personal-zhou-cal',
    pluginId: 'public.ical',
    pluginVersion: '1.0.0',
    label: 'Zhou Personal Private Calendar',
    authMode: 'token',
    allowedHosts: [intranet.ical.host],
    allowedOperations: ['calendar.feed.read'],
    scopeConfig: { calendarRole: 'personal-private' }
  }, 'calendar.read').value;

  const ac = new AbortController();

  // Real HTTP check() version probing across GitLab 15.11 + Jenkins 2.387 + Jenkins 2.440 + Portal + iCal
  const [chkPortal, chkGitlab, chkSit, chkProd, chkCalPub, chkCalEnt, chkCalPer] = await Promise.all([
    foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bPortalReq, runId: 'chk-portal', scopeKey: 'portal', signal: ac.signal }),
    foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bGitlab, runId: 'chk-gl', scopeKey: 'gl', signal: ac.signal }),
    foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bJenkinsSit, runId: 'chk-sit', scopeKey: 'sit', signal: ac.signal }),
    foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bJenkinsProd, runId: 'chk-prod', scopeKey: 'prod', signal: ac.signal }),
    foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bCalPublic, runId: 'chk-cal-pub', scopeKey: 'cal-pub', signal: ac.signal }),
    foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bCalEnterprise, runId: 'chk-cal-ent', scopeKey: 'cal-ent', signal: ac.signal }),
    foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bCalPersonal, runId: 'chk-cal-per', scopeKey: 'cal-per', signal: ac.signal })
  ]);

  assert.equal(chkPortal.ok, true);
  assert.equal(chkGitlab.ok, true);
  assert.equal(chkGitlab.value.serverVersion, '15.11.4-ee');
  assert.equal(chkGitlab.value.versionDrift, false);
  assert.equal(chkSit.ok, true);
  assert.equal(chkSit.value.serverVersion, '2.387.3');
  assert.equal(chkSit.value.versionDrift, false);
  assert.equal(chkProd.ok, true);
  assert.equal(chkProd.value.serverVersion, '2.440.1');
  assert.equal(chkProd.value.versionDrift, false);
  assert.equal(chkCalPub.ok, true);
  assert.equal(chkCalEnt.ok, true);
  assert.equal(chkCalPer.ok, true);

  // =========================================================================
  // PHASE 4: Worst-case reverse async sync order -> multi-hop stitching ->
  //          standalone ops todo -> duplicate title candidate -> authority boundary ->
  //          Auth-B cookie expiry & revocation fail closed
  // =========================================================================
  const cursorsByInstance = new Map();

  // 1) Jenkins PROD arrives FIRST (overlapping build #42, SUCCEEDED)
  const syncProd = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bJenkinsProd,
    request: { capabilityKey: 'deployments.read', mode: 'baseline', query: { job: 'pay-prod', environment: 'prod' } },
    runId: 'sync-1-prod', scopeKey: 'prod', signal: ac.signal
  });
  assert.equal(syncProd.ok, true);
  cursorsByInstance.set('acme-jenkins-prod', syncProd.value.candidateCheckpoint);
  assert.equal(syncProd.value.mapped.deliveryRecords[0].id, 'acme-jenkins-prod:pay-prod#42');
  assert.equal(syncProd.value.mapped.deliveryRecords[0].status, 'succeeded');

  // 2) Jenkins SIT arrives SECOND (overlapping build #42, legacy branch-only, DB_PASSWORD stripped!)
  const syncSit = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bJenkinsSit,
    request: { capabilityKey: 'deployments.read', mode: 'baseline', query: { job: 'pay-sit', environment: 'sit' } },
    runId: 'sync-2-sit', scopeKey: 'sit', signal: ac.signal
  });
  assert.equal(syncSit.ok, true);
  cursorsByInstance.set('acme-jenkins-sit', syncSit.value.candidateCheckpoint);
  const sitBuild = syncSit.value.mapped.deliveryRecords[0];
  assert.equal(sitBuild.id, 'acme-jenkins-sit:pay-sit#42');
  assert.equal(sitBuild.status, 'failed');
  assert.equal(sitBuild.branch, 'feat/REQ-501-reconcile');
  assert.equal(sitBuild.commitSha, undefined);
  assert.equal(sitBuild.buildParams.DEPLOY_ENV, 'sit-blue');
  assert.equal(sitBuild.buildParams.DB_PASSWORD, undefined, 'Secret Jenkins build param must be stripped');
  assert.ok(syncSit.value.mapped.diagnostics.some(d => d.code === 'jenkins-commit-sha-missing-degraded-to-branch'));

  // 3) GitLab arrives THIRD
  const syncGl = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bGitlab,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { resource: 'all', project: 'pay' } },
    runId: 'sync-3-gl', scopeKey: 'gl', signal: ac.signal
  });
  assert.equal(syncGl.ok, true);
  cursorsByInstance.set('acme-gitlab', syncGl.value.candidateCheckpoint);

  // 4) Portal Todos arrive FOURTH (before Requirements!)
  const syncTodos = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bPortalTodo,
    request: { capabilityKey: 'tasks.read', mode: 'baseline', query: { pageSize: 20 } },
    runId: 'sync-4-todos', scopeKey: 'portal-todo', signal: ac.signal
  });
  assert.equal(syncTodos.ok, true);
  cursorsByInstance.set('acme-portal-todo', syncTodos.value.candidateCheckpoint);

  // Before requirements arrive, todos are safely preserved with unresolved hints (zero fabricated requirements)
  const midGraph = foundation.querySubjectGraph('zhou', grant.accessEpoch, grant.generation).value;
  assert.equal(midGraph.requirements.length, 0);
  assert.equal(midGraph.tasks.length, 3);
  assert.ok(midGraph.unresolvedHints.some(h => h.fromId === 'todo-801' && h.rawValue === 'REQ-501'));

  // 5) Portal Requirements arrive LAST!
  const syncReqs = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bPortalReq,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: { pageSize: 20 } },
    runId: 'sync-5-reqs', scopeKey: 'portal-req', signal: ac.signal
  });
  assert.equal(syncReqs.ok, true);
  cursorsByInstance.set('acme-portal-req', syncReqs.value.candidateCheckpoint);

  // 6) Sync all 3 iCalendar feeds (Auth-C public, Auth-A enterprise freeze/workday, Auth-A personal private)
  const [syncCalPub, syncCalEnt, syncCalPer] = await Promise.all([
    foundation.syncInstancePage({
      subject: 'zhou', ...grant, binding: bCalPublic,
      request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31', calendarRole: 'public-statutory' } },
      runId: 'sync-cal-pub', scopeKey: 'cal-pub', signal: ac.signal
    }),
    foundation.syncInstancePage({
      subject: 'zhou', ...grant, binding: bCalEnterprise,
      request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31', calendarRole: 'enterprise-freeze' } },
      runId: 'sync-cal-ent', scopeKey: 'cal-ent', signal: ac.signal
    }),
    foundation.syncInstancePage({
      subject: 'zhou', ...grant, binding: bCalPersonal,
      request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31', calendarRole: 'personal-private' } },
      runId: 'sync-cal-per', scopeKey: 'cal-per', signal: ac.signal
    })
  ]);
  assert.equal(syncCalPub.ok, true);
  assert.equal(syncCalEnt.ok, true);
  assert.equal(syncCalPer.ok, true);
  assert.deepEqual(syncCalPub.value.mapped.calendars[0].days, [{ date: '2027-01-01', kind: 'holiday', label: '元旦法定休假' }]);
  assert.deepEqual(syncCalEnt.value.mapped.calendars[0].days, [
    { date: '2026-12-31', kind: 'freeze', label: '年底封网禁发期' },
    { date: '2027-01-04', kind: 'workday', label: '元旦企业调休上班' }
  ]);
  assert.equal(syncCalPer.value.mapped.calendars[0].calendarRole, 'personal-private');
  assert.equal(syncCalPer.value.mapped.calendars[0].entries.length, 2);

  // Verify complete multi-hop correlation graph stitched cleanly after worst-case async order!
  const graph = foundation.querySubjectGraph('zhou', grant.accessEpoch, grant.generation).value;

  // 3-hop chain: jenkins-prod#42 -> GitLab MR #108 -> TODO-801 -> REQ-501
  const prodToReqChain = graph.chains.find(c =>
    c.fromId === 'acme-jenkins-prod:pay-prod#42' &&
    c.toKind === 'work.requirement' &&
    c.toId === 'req-501' &&
    c.hops.length === 3
  );
  assert.ok(prodToReqChain, 'Must stitch 3-hop chain: jenkins-prod#42 -> MR #108 -> TODO-801 -> REQ-501');
  assert.deepEqual(
    prodToReqChain.hops.map(h => `${h.fromKind}:${h.fromId}->${h.toKind}:${h.toId}`),
    [
      'delivery.build:acme-jenkins-prod:pay-prod#42->code.merge-request:acme-gitlab:mr:pay:108',
      'code.merge-request:acme-gitlab:mr:pay:108->work.task:todo-801',
      'work.task:todo-801->work.requirement:req-501'
    ]
  );

  // 2-hop chain: jenkins-sit#42 (legacy branch-only) -> GitLab branch -> REQ-501
  const sitToReqChain = graph.chains.find(c =>
    c.fromId === 'acme-jenkins-sit:pay-sit#42' &&
    c.toKind === 'work.requirement' &&
    c.toId === 'req-501' &&
    c.hops.length === 2
  );
  assert.ok(sitToReqChain, 'Must stitch 2-hop chain: jenkins-sit#42 -> GitLab branch -> REQ-501');

  // Commit with task ID -> TODO-801 confirmed relation
  assert.ok(
    graph.relations.some(r =>
      r.status === 'confirmed' &&
      r.fromId === 'acme-gitlab:commit:pay:sha-commit-801' &&
      r.toKind === 'work.task' &&
      r.toId === 'todo-801'
    ),
    'Commit with TODO-801 must stitch confirmed relation to todo-801'
  );

  // Standalone ops todo (TODO-802) preserved without fabricating a parent requirement
  assert.ok(graph.standaloneTasks.some(task => task.id === 'todo-802' && task.requirementRef === undefined));

  // Restricted-req todo (TODO-803 -> REQ-999) preserved without fabricating or leaking REQ-999
  assert.ok(graph.tasks.some(task => task.id === 'todo-803'));
  assert.ok(graph.unresolvedHints.some(h => h.fromId === 'todo-803' && h.rawValue === 'REQ-999'));
  assert.equal(graph.requirements.some(r => r.displayId === 'REQ-999' || r.id === 'req-999'), false);

  // Duplicate requirement title ('结算渠道参数优化' on REQ-502 & REQ-503) degrades to status='candidate'
  const dupCandidate = graph.relations.find(r =>
    r.fromId === 'acme-gitlab:commit:pay:sha-commit-dup-title' &&
    r.toKind === 'work.requirement'
  );
  assert.ok(dupCandidate, 'Duplicate title commit must emit a candidate relation');
  assert.equal(dupCandidate.status, 'candidate');
  assert.deepEqual(dupCandidate.candidateTargetIds, ['req-502', 'req-503']);

  // Authority invariant: Jenkins PROD `succeeded` NEVER completes Requirement REQ-501 (still status 30 / not-complete)
  assert.equal(isAuthoritativeCompletionSource('delivery.build'), false);
  assert.equal(isAuthoritativeCompletionSource('work.requirement'), true);
  const req501 = graph.requirements.find(r => r.id === 'req-501');
  assert.equal(req501?.state.sourceState, '30');
  assert.equal(req501?.state.completion, 'not-complete');

  // Dangerous write endpoint still NEVER called!
  assert.equal(intranet.stats.approveCalls.length, 0);

  // Auth-B cookie expiry fail closed (1: local broker clock expiry)
  virtualNowMs += 2 * 60 * 60 * 1000; // Advance 2h past cookieExpiresAt
  const expiredLocalSync = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bPortalReq,
    request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
    runId: 'sync-expired-local', scopeKey: 'portal-req', signal: ac.signal
  });
  assert.equal(expiredLocalSync.ok, false);
  assert.equal(expiredLocalSync.error.code, 'unauthenticated');

  // Auth-B cookie expiry fail closed (2: server-side SSO session invalidated -> HTTP 401 -> unauthenticated)
  foundation.broker.setCredential('zhou', 'acme-portal', {
    mode: 'browser-session',
    cookieHeader: capturedAuthBCookie.cookieHeader,
    expiresAt: new Date(virtualNowMs + 60 * 60 * 1000).toISOString()
  });
  intranet.expirePortalSession();
  const expiredServerSync = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bPortalReq,
    request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
    runId: 'sync-expired-server', scopeKey: 'portal-req', signal: ac.signal
  });
  assert.equal(expiredServerSync.ok, false);
  assert.equal(expiredServerSync.error.code, 'unauthenticated');

  // Subject revocation fail closed immediately across graph, assets, and sync!
  foundation.revokeSubject('zhou');
  assert.equal(foundation.querySubjectGraph('zhou', grant.accessEpoch, grant.generation).ok, false);
  assert.equal(foundation.querySubjectGraph('zhou', grant.accessEpoch, grant.generation).error.code, 'revoked');
  assert.equal(foundation.querySubjectAssets('zhou', grant.accessEpoch, grant.generation).ok, false);
  assert.equal(foundation.querySubjectAssets('zhou', grant.accessEpoch, grant.generation).error.code, 'revoked');
  const revokedSync = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bGitlab,
    request: { capabilityKey: 'code.read', mode: 'incremental', query: { project: 'pay' } },
    runId: 'sync-revoked', scopeKey: 'gl', signal: ac.signal
  });
  assert.equal(revokedSync.ok, false);
  assert.equal(revokedSync.error.code, 'revoked');

  // =========================================================================
  // PHASE 5: Evolution updates (a) standard-refresh, (b) topology addition,
  //          (c) mapping-correction + KnowledgeGuard, (d) safe rollback rejecting known-bad digest
  // =========================================================================
  const grantAfterEvo = foundation.broker.grant('zhou');
  // P0-1 security invariant: re-grant after revocation must NOT resurrect revoked credentials!
  const postRevokeRegrantCheck = await foundation.checkInstanceConnection({
    subject: 'zhou', ...grantAfterEvo, binding: bJenkinsSit,
    runId: 'chk-sit-post-regrant', scopeKey: 'sit', signal: ac.signal
  });
  assert.equal(postRevokeRegrantCheck.ok, false);
  assert.equal(postRevokeRegrantCheck.error.code, 'unauthenticated');
  // Explicitly re-bind zhou's credentials under the new grant before topology evolution.
  foundation.broker.setCredential('zhou', 'acme-jenkins-sit', { mode: 'token', secret: intranet.credentials.jenkinsSitSecret });
  foundation.broker.setCredential('zhou', 'acme-gitlab', { mode: 'token', secret: intranet.credentials.gitlabToken });

  // (a) standard-refresh: update Git commit convention (zero fact quarantine!)
  assert.equal(workshop.startSession({
    sessionId: 'ws-evo-standard',
    mode: 'evolution-update',
    packageId: 'enterprise.acme.dev',
    packageVersion: '1.1.0'
  }).ok, true);
  assert.equal(workshop.confirmRulesAndStandards({
    confirmedBy: 'maint-lin',
    confirmerKind: 'human-maintainer',
    standards: [
      {
        standardId: 'std-git-commit',
        version: '1.1.0',
        category: 'git-commit',
        title: 'Acme Git 提交规范',
        summary: 'Commit message 必须包含 TODO-xxx，且跨需求关联需标注 Req trailer',
        rules: [
          'format: <type>(TODO-<id>): <subject>',
          'trailer: Req: REQ-<id> (when linked to a requirement)'
        ]
      },
      baseStandards[1]
    ]
  }).ok, true);
  const candStd = await workshop.freezeCandidate({ packageVersion: '1.1.0' });
  assert.equal(candStd.ok, true);

  const planStd = workshop.planUpdate();
  assert.equal(planStd.ok, true);
  assert.equal(planStd.value.updateType, 'standard-refresh');
  assert.equal(planStd.value.requiresKnowledgeGuard, false);
  assert.equal(planStd.value.refreshRegistryOnly, true);
  assert.deepEqual(planStd.value.affectedGroups, []);
  assert.ok(planStd.value.changedStandards.includes('std-git-commit'));

  assert.equal((await workshop.runHoldoutVerification({
    cases: [{ caseId: 'evo-std-1', kind: 'positive', groupKey: 'standards', passed: true }]
  })).value.passed, true);
  const instStd = await workshop.approveAndInstall({
    approvedDigest: candStd.value.digest,
    approvedBy: 'maint-lin',
    approvedAt: nowIso(),
    approverKind: 'human-maintainer'
  });
  assert.equal(instStd.ok, true);
  assert.equal(instStd.value.revisionImpact.impact, 'standard-refresh');
  assert.equal(instStd.value.revisionImpact.requiresKnowledgeGuard, false);

  const projectedAfterStd = foundation.querySubjectAssets('zhou', grantAfterEvo.accessEpoch, grantAfterEvo.generation, {
    categories: ['git-commit']
  });
  assert.equal(projectedAfterStd.ok, true);
  assert.equal(projectedAfterStd.value.standards[0].standard.version, '1.1.0');

  // (b) Topology addition: add 3rd Jenkins instance (acme-jenkins-uat, 2.426) preserving existing cursors & credentials!
  const currentTopo = foundation.assets.getEnterprisePackage().manifest.topology;
  const uatTopologyEntry = {
    instanceId: 'inst-jenkins-uat',
    sourceInstanceId: 'acme-jenkins-uat',
    pluginId: 'public.jenkins',
    pluginVersion: '1.0.0',
    label: 'Jenkins UAT',
    environment: 'uat',
    targetPlatformVersion: 'jenkins-2.426',
    authMode: 'token',
    allowedHosts: [intranet.jenkinsUat.host],
    allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
    scopeConfig: { job: 'pay-uat' }
  };

  assert.equal(workshop.startSession({
    sessionId: 'ws-evo-topo-uat',
    mode: 'evolution-update',
    packageId: 'enterprise.acme.dev',
    packageVersion: '1.2.0'
  }).ok, true);
  assert.equal(workshop.confirmRulesAndStandards({
    confirmedBy: 'maint-lin',
    confirmerKind: 'human-maintainer',
    topology: [...currentTopo, uatTopologyEntry]
  }).ok, true);
  const candUat = await workshop.freezeCandidate({ packageVersion: '1.2.0' });
  assert.equal(candUat.ok, true);

  const planUat = workshop.planUpdate();
  assert.equal(planUat.ok, true);
  assert.equal(planUat.value.updateType, 'topology-change');
  assert.equal(planUat.value.addedInstances.length, 1);
  assert.equal(planUat.value.addedInstances[0].sourceInstanceId, 'acme-jenkins-uat');
  assert.equal(planUat.value.removedInstances.length, 0);
  assert.equal(planUat.value.preservedInstances.length, 6);
  assert.equal(planUat.value.preserveExistingCursorsAndCredentials, true);

  // Probe the real 3rd Jenkins instance before installing!
  foundation.broker.setCredential('zhou', 'acme-jenkins-uat', { mode: 'token', secret: intranet.credentials.jenkinsUatSecret });
  const bJenkinsUat = foundation.bindTopologyInstance(uatTopologyEntry, 'deployments.read').value;
  const chkUat = await foundation.checkInstanceConnection({
    subject: 'zhou', ...grantAfterEvo, binding: bJenkinsUat,
    runId: 'chk-uat', scopeKey: 'uat', signal: ac.signal
  });
  assert.equal(chkUat.ok, true);
  assert.equal(chkUat.value.serverVersion, '2.426.3');
  assert.equal(chkUat.value.versionDrift, false);

  assert.equal((await workshop.runHoldoutVerification({
    cases: [{ caseId: 'evo-uat-1', kind: 'positive', groupKey: 'jenkins-delivery', passed: true }],
    probeReports: [{ sourceInstanceId: 'acme-jenkins-uat', ok: true, serverVersion: chkUat.value.serverVersion, versionDrift: false }]
  })).value.passed, true);
  const instUat = await workshop.approveAndInstall({
    approvedDigest: candUat.value.digest,
    approvedBy: 'maint-lin',
    approvedAt: nowIso(),
    approverKind: 'human-maintainer'
  });
  assert.equal(instUat.ok, true);
  const goodDigestV12 = instUat.value.installed.digest;

  // Verify existing cursors & credentials preserved and 3rd Jenkins instance syncs & stitches cleanly!
  assert.equal(cursorsByInstance.get('acme-jenkins-sit'), 'jk:acme-jenkins-sit:pay-sit:42');
  assert.equal(cursorsByInstance.get('acme-jenkins-prod'), 'jk:acme-jenkins-prod:pay-prod:42');
  const chkSitPreserved = await foundation.checkInstanceConnection({
    subject: 'zhou', ...grantAfterEvo, binding: bJenkinsSit,
    runId: 'chk-sit-after-uat', scopeKey: 'sit', signal: ac.signal
  });
  assert.equal(chkSitPreserved.ok, true);
  assert.equal(chkSitPreserved.value.serverVersion, '2.387.3');

  const syncUat = await foundation.syncInstancePage({
    subject: 'zhou', ...grantAfterEvo, binding: bJenkinsUat,
    request: { capabilityKey: 'deployments.read', mode: 'baseline', query: { job: 'pay-uat', environment: 'uat' } },
    runId: 'sync-uat', scopeKey: 'uat', signal: ac.signal
  });
  assert.equal(syncUat.ok, true);
  assert.equal(syncUat.value.mapped.deliveryRecords[0].id, 'acme-jenkins-uat:pay-uat#7');
  assert.equal(syncUat.value.mapped.deliveryRecords[0].commitSha, 'sha-head-108');
  const syncGlAfterUat = await foundation.syncInstancePage({
    subject: 'zhou', ...grantAfterEvo, binding: bGitlab,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { resource: 'merge_requests', project: 'pay' } },
    runId: 'sync-gl-after-uat', scopeKey: 'gl', signal: ac.signal
  });
  assert.equal(syncGlAfterUat.ok, true);
  const uatGraph = foundation.querySubjectGraph('zhou', grantAfterEvo.accessEpoch, grantAfterEvo.generation).value;
  assert.ok(
    uatGraph.relations.some(r =>
      r.status === 'confirmed' &&
      r.fromId === 'acme-jenkins-uat:pay-uat#7' &&
      r.toId === 'acme-gitlab:mr:pay:108'
    ),
    '3rd Jenkins UAT build #7 must stitch to GitLab MR #108 via mergedCommitShas'
  );

  // (c) mapping-correction: status 30 semantic/mapping drift requires KnowledgeGuard!
  assert.equal(workshop.startSession({
    sessionId: 'ws-evo-mapping-drift',
    mode: 'evolution-update',
    packageId: 'enterprise.acme.dev',
    packageVersion: '1.3.0'
  }).ok, true);
  assert.equal(workshop.confirmRulesAndStandards({
    confirmedBy: 'maint-lin',
    confirmerKind: 'human-maintainer',
    semantics: [
      {
        ...baseSemantics[0],
        version: '1.1.0',
        definition: '错误实验映射: 误将状态码 30 标记为待验收 (将标记为 known-bad)'
      },
      baseSemantics[1]
    ]
  }).ok, true);
  const candBadMap = await workshop.freezeCandidate({ packageVersion: '1.3.0' });
  assert.equal(candBadMap.ok, true);

  const planBadMap = workshop.planUpdate();
  assert.equal(planBadMap.ok, true);
  assert.equal(planBadMap.value.updateType, 'mapping-correction');
  assert.equal(planBadMap.value.requiresKnowledgeGuard, true);
  assert.equal(planBadMap.value.refreshRegistryOnly, false);
  assert.ok(planBadMap.value.affectedGroups.includes('req-status'));

  assert.equal((await workshop.runHoldoutVerification({
    cases: [{ caseId: 'evo-map-1', kind: 'positive', groupKey: 'req-status', passed: true }]
  })).value.passed, true);
  const instBadMap = await workshop.approveAndInstall({
    approvedDigest: candBadMap.value.digest,
    approvedBy: 'maint-lin',
    approvedAt: nowIso(),
    approverKind: 'human-maintainer'
  });
  assert.equal(instBadMap.ok, true);
  assert.equal(instBadMap.value.revisionImpact.impact, 'mapping-correction');
  assert.equal(instBadMap.value.revisionImpact.requiresKnowledgeGuard, true);
  const knownBadDigestV13 = instBadMap.value.installed.digest;

  // Ship corrected v1.3.1 remediation and mark v1.3.0 as known-bad!
  assert.equal(workshop.startSession({
    sessionId: 'ws-evo-mapping-fix',
    mode: 'evolution-update',
    packageId: 'enterprise.acme.dev',
    packageVersion: '1.3.1'
  }).ok, true);
  assert.equal(workshop.confirmRulesAndStandards({
    confirmedBy: 'maint-lin',
    confirmerKind: 'human-maintainer',
    semantics: [
      {
        ...baseSemantics[0],
        version: '1.2.0',
        definition: '修正映射: 状态码 30 明确为测试中/待发版 (not-complete)'
      },
      baseSemantics[1]
    ]
  }).ok, true);
  const candFixMap = await workshop.freezeCandidate({ packageVersion: '1.3.1' });
  assert.equal(candFixMap.ok, true);
  assert.equal((await workshop.runHoldoutVerification({
    cases: [{ caseId: 'evo-fix-1', kind: 'positive', groupKey: 'req-status', passed: true }]
  })).value.passed, true);
  const instFixMap = await workshop.approveAndInstall({
    approvedDigest: candFixMap.value.digest,
    approvedBy: 'maint-lin',
    approvedAt: nowIso(),
    approverKind: 'human-maintainer'
  });
  assert.equal(instFixMap.ok, true);

  // (d) Safe rollback rejecting known-bad digest while allowing clean prior digest!
  const markedBad = workshop.markDigestKnownBad(knownBadDigestV13, 'incorrect-status-30-interpretation');
  assert.equal(markedBad.ok, true);

  const badRollback = workshop.validateRollback(knownBadDigestV13);
  assert.equal(badRollback.ok, false);
  assert.equal(badRollback.allowed, false);
  assert.equal(badRollback.reason, 'known-bad-digest');

  const safeRollback = workshop.validateRollback(goodDigestV12);
  assert.equal(safeRollback.ok, true);
  assert.equal(safeRollback.allowed, true);
  assert.equal(safeRollback.target.digest, goodDigestV12);
  assert.equal(safeRollback.preserveRevocationFence, true);
  assert.equal(safeRollback.restoresRevokedData, false);
  assert.equal(safeRollback.requiresKnowledgeGuardCheck, true);

  // Final safety invariant: dangerous write endpoint was NEVER invoked across the entire E2E closure!
  assert.equal(intranet.stats.approveCalls.length, 0);
});

test('simulated intranet fixture enforces Auth-A/B/C isolation and clean ephemeral loopback lifecycle', async t => {
  const intranet = await startSimulatedIntranet();
  t.after(async () => {
    await intranet.close();
  });

  // All 6 servers bind to loopback 127.0.0.1 with distinct ephemeral ports
  const ports = new Set([
    intranet.portal.port,
    intranet.gitlab.port,
    intranet.jenkinsSit.port,
    intranet.jenkinsProd.port,
    intranet.jenkinsUat.port,
    intranet.ical.port
  ]);
  assert.equal(ports.size, 6);

  // Unauthenticated requests fail closed (401) across protected intranet services
  assert.equal((await fetch(`${intranet.portal.baseUrl}/api/req/query`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${intranet.portal.baseUrl}/api/todo/list`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${intranet.gitlab.baseUrl}/api/v4/version`)).status, 401);
  assert.equal((await fetch(`${intranet.jenkinsSit.baseUrl}/api/json`)).status, 401);
  assert.equal((await fetch(`${intranet.jenkinsProd.baseUrl}/api/json`)).status, 401);
  assert.equal((await fetch(`${intranet.ical.baseUrl}/enterprise-freeze.ics`)).status, 401);
  assert.equal((await fetch(`${intranet.ical.baseUrl}/personal-zhou.ics`)).status, 401);

  // Auth-C public statutory calendar succeeds without credentials
  const pubRes = await fetch(`${intranet.ical.baseUrl}/public-holidays.ics`);
  assert.equal(pubRes.status, 200);
  assert.ok((await pubRes.text()).includes('BEGIN:VCALENDAR'));
});
