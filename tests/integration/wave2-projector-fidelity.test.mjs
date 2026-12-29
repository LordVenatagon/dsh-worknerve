import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  computeManifestDigest,
  createGitLabPlugin,
  createJenkinsPlugin,
  createUnifiedBusinessContext,
  openPersistentAdapterFoundation,
  projectEnterpriseToNextGen
} from '../../packages/worknerve/src/index.ts';
import {
  coerceValidDate,
  deriveStablePersonId
} from '../../packages/worknerve/src/domains/adapter/projector/identity.ts';
import {
  formatDeliveryBuildTitle
} from '../../packages/worknerve/src/domains/adapter/projector/schedule-projection.ts';
import {
  evaluateEpistemicView
} from '../../packages/worknerve/src/domains/adapter/projector/epistemic-view.ts';
import { validateAndMapNextGenObservation } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';

function emptyCorrSnapshot(overrides = {}) {
  return {
    requirements: [],
    tasks: [],
    standaloneTasks: [],
    codeActivities: [],
    deliveryRecords: [],
    documents: [],
    discussions: [],
    relations: [],
    unresolvedHints: [],
    chains: [],
    truncated: false,
    ...overrides
  };
}

// (a) CJK-safe deterministic person IDs + manifest.identityRules alias merge (T3-05)
test('T3-05: CJK names get distinct arrival-order-independent deterministic IDs & identityRules merges aliases', () => {
  const idZhang = deriveStablePersonId('张三');
  const idLi = deriveStablePersonId('李四');
  assert.notEqual(idZhang, idLi, '张三 and 李四 must never collide');
  assert.match(idZhang, /^P-U[0-9A-F]{8}$/);
  assert.match(idLi, /^P-U[0-9A-F]{8}$/);
  assert.equal(deriveStablePersonId('zhou'), 'P-ZHOU', 'ASCII handles stay clean P-<SLUG>');

  const reqA = {
    kind: 'work.requirement',
    id: 'req-zhang',
    displayId: 'REQ-ZHANG',
    title: '张三负责的需求',
    state: { completion: 'not-complete', sourceState: 'IN_DEV' },
    plannedDate: '2026-12-30',
    ownerRef: '张三',
    source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'REQ-ZHANG' },
    evidenceRefs: ['ev-z'],
    groupKey: 'req-status'
  };
  const reqB = {
    kind: 'work.requirement',
    id: 'req-li',
    displayId: 'REQ-LI',
    title: '李四负责的需求',
    state: { completion: 'not-complete', sourceState: 'IN_DEV' },
    plannedDate: '2026-12-30',
    ownerRef: '李四',
    source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'REQ-LI' },
    evidenceRefs: ['ev-l'],
    groupKey: 'req-status'
  };

  const projOrderAB = projectEnterpriseToNextGen(emptyCorrSnapshot({ requirements: [reqA, reqB] }), [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z'
  });
  const projOrderBA = projectEnterpriseToNextGen(emptyCorrSnapshot({ requirements: [reqB, reqA] }), [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z'
  });

  const zhangAB = projOrderAB.snapshot.people.find(p => p.name === '张三');
  const liAB = projOrderAB.snapshot.people.find(p => p.name === '李四');
  const zhangBA = projOrderBA.snapshot.people.find(p => p.name === '张三');
  const liBA = projOrderBA.snapshot.people.find(p => p.name === '李四');

  assert.ok(zhangAB && liAB && zhangBA && liBA);
  assert.notEqual(zhangAB.id, liAB.id);
  assert.equal(zhangAB.id, zhangBA.id, '张三 ID must be independent of arrival order');
  assert.equal(liAB.id, liBA.id, '李四 ID must be independent of arrival order');
  assert.equal(zhangAB.id, idZhang);
  assert.equal(liAB.id, idLi);

  // identityRules: alias group + cross-source email alignment merge onto ONE canonical person ID
  const aliasSnap = emptyCorrSnapshot({
    requirements: [
      { ...reqA, ownerRef: '张三' },
      { ...reqB, id: 'req-zhou', displayId: 'REQ-ZHOU', ownerRef: 'zhou' }
    ],
    tasks: [
      {
        kind: 'work.task',
        id: 't-zhang-email',
        displayId: 'T-Z1',
        title: '张三邮箱归属任务',
        state: { phase: 'implementation', completion: 'not-complete', sourceState: 'DOING' },
        requirementRef: 'req-zhang',
        ownerRef: 'zhangsan@corp.local',
        source: { sourceInstanceId: 'gitlab-corp', resourceType: 'task', externalId: 'T-Z1' },
        evidenceRefs: ['ev-tz1'],
        groupKey: 'tasks'
      }
    ],
    codeActivities: [
      {
        kind: 'code.commit',
        id: 'c-zhang-user',
        repository: 'pay-core',
        commitSha: '11223344',
        title: 'feat: by zhangsan username',
        mergedAt: '2026-12-29T07:00:00Z',
        authorRef: 'zhangsan',
        source: { sourceInstanceId: 'gitlab-corp', resourceType: 'gitlab.commit', externalId: '11223344' },
        evidenceRefs: ['ev-cz'],
        groupKey: 'gitlab'
      },
      {
        kind: 'code.commit',
        id: 'c-zhou-email',
        repository: 'pay-core',
        commitSha: '55667788',
        title: 'feat: by zhou email',
        mergedAt: '2026-12-29T07:10:00Z',
        authorRef: 'zhou@acme.example',
        source: { sourceInstanceId: 'gitlab-corp', resourceType: 'gitlab.commit', externalId: '55667788' },
        evidenceRefs: ['ev-czhou'],
        groupKey: 'gitlab'
      }
    ]
  });

  const projAlias = projectEnterpriseToNextGen(aliasSnap, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z',
    identityRules: [
      {
        ruleId: 'id-zhang-aliases',
        sourceInstanceId: 'portal-main',
        fieldPath: 'ownerRef',
        identityDomain: 'corp-sso',
        role: 'owner',
        canonicalName: '张三',
        aliases: ['张三', 'zhangsan', 'zhangsan@corp.local']
      },
      {
        ruleId: 'id-gitlab-sso',
        sourceInstanceId: 'gitlab-corp',
        fieldPath: 'authorRef',
        identityDomain: 'corp-sso',
        role: 'author'
      }
    ]
  });

  assert.equal(validateAndMapNextGenObservation(projAlias.snapshot).status, 'ok');
  assert.equal(projAlias.snapshot.people.length, 2, 'zhangsan/email/张三 and zhou/zhou@acme.example must collapse to 2 people');
  const zhangMerged = projAlias.snapshot.people.find(p => p.name === '张三');
  const zhouMerged = projAlias.snapshot.people.find(p => p.id === 'P-ZHOU');
  assert.ok(zhangMerged && zhouMerged);
  const taskZhang = projAlias.snapshot.requirements[0].phases[0].tasks[0];
  assert.deepEqual(taskZhang.ownerIds, [zhangMerged.id], 'Email alias task must bind to canonical 张三 person ID');
});

// (b) Standalone tasks retain correlated GitLab MRs, commits, and Jenkins builds (T3-06)
test('T3-06: standaloneTasks retain correlated GitLab MRs, commits, and Jenkins builds without fake requirements', () => {
  const snapshot = emptyCorrSnapshot({
    tasks: [
      {
        kind: 'work.incident',
        id: 'todo-901',
        displayId: 'TODO-901',
        taskType: 'hotfix',
        title: '独立网关热修复',
        state: { phase: 'implementation', completion: 'not-complete', sourceState: 'DOING' },
        plannedDate: '2026-12-30',
        ownerRef: '张三',
        source: {
          sourceInstanceId: 'portal-main',
          resourceType: 'todo',
          externalId: 'TODO-901',
          locator: 'https://portal.corp.local/tasks/TODO-901'
        },
        evidenceRefs: ['ev-todo-901'],
        groupKey: 'ops'
      }
    ],
    codeActivities: [
      {
        kind: 'code.merge-request',
        id: 'gl:mr:pay-service:55',
        repository: 'pay-service',
        branch: 'hotfix/TODO-901',
        title: 'fix(TODO-901): gateway timeout guard',
        mergedAt: '2026-12-29T06:00:00Z',
        authorRef: '张三',
        source: {
          sourceInstanceId: 'gitlab-corp',
          resourceType: 'gitlab.merge-request',
          externalId: 'pay-service:55',
          locator: 'https://gitlab.corp.local/pay/pay-service/-/merge_requests/55'
        },
        evidenceRefs: ['gitlab:mr:55'],
        groupKey: 'gitlab-merge-requests'
      }
    ],
    deliveryRecords: [
      {
        kind: 'delivery.build',
        id: 'jk:pay-service#42',
        jobName: 'pay-service',
        environment: 'SIT',
        status: 'failed',
        commitSha: 'deadbeef1234',
        observedAt: '2026-12-29T06:30:00Z',
        source: {
          sourceInstanceId: 'jenkins-sit',
          resourceType: 'jenkins.build',
          externalId: 'pay-service#42',
          revision: '42',
          locator: 'https://jenkins.corp.local/job/pay-service/42/'
        },
        evidenceRefs: ['jenkins:pay-service#42'],
        groupKey: 'jenkins-delivery'
      }
    ],
    relations: [
      {
        relationId: 'rel-mr-todo',
        status: 'confirmed',
        relationType: 'implements',
        fromKind: 'code.merge-request',
        fromId: 'gl:mr:pay-service:55',
        toKind: 'work.incident',
        toId: 'todo-901',
        ruleId: 'mr-todo-rule',
        matchMode: 'exact-display-id',
        rawValue: 'TODO-901',
        evidenceRefs: ['gitlab:mr:55']
      },
      {
        relationId: 'rel-jk-todo',
        status: 'confirmed',
        relationType: 'verifies',
        fromKind: 'delivery.build',
        fromId: 'jk:pay-service#42',
        toKind: 'work.incident',
        toId: 'todo-901',
        ruleId: 'jk-todo-rule',
        matchMode: 'commit-sha',
        rawValue: 'deadbeef1234',
        evidenceRefs: ['jenkins:pay-service#42']
      }
    ]
  });

  const projected = projectEnterpriseToNextGen(snapshot, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z'
  });
  const validated = validateAndMapNextGenObservation(projected.snapshot);
  assert.equal(validated.status, 'ok', validated.status === 'invalid' ? validated.errors.join('\n') : '');

  assert.equal(projected.snapshot.requirements.length, 0);
  assert.equal(projected.snapshot.standaloneTasks?.length, 1);
  const st = projected.snapshot.standaloneTasks[0];
  assert.equal(st.id, 'TODO-901');
  assert.equal(st.url, 'https://portal.corp.local/tasks/TODO-901');
  assert.equal(st.evidenceIds.length, 2, 'Standalone task must retain both correlated MR and Jenkins build event IDs');

  const correlatedEvents = projected.snapshot.events.filter(e => st.evidenceIds.includes(e.id));
  assert.equal(correlatedEvents.length, 2);
  const mrEvt = correlatedEvents.find(e => e.type === 'code-activity');
  const buildEvt = correlatedEvents.find(e => e.type === 'delivery-build');
  assert.ok(mrEvt && buildEvt);
  assert.equal(mrEvt.url, 'https://gitlab.corp.local/pay/pay-service/-/merge_requests/55');
  assert.equal(buildEvt.url, 'https://jenkins.corp.local/job/pay-service/42/');
  assert.ok(buildEvt.label.includes('pay-service #42'), `Expected clean Jenkins title, got: ${buildEvt.label}`);
  assert.equal(buildEvt.label.includes('#pay-service#'), false, 'Jenkins build title must never contain double #');
});

// (c) Missing planned date generates 0 fake today+7d schedule_history / changes + no observedAt stretching + unassigned/cancelled honesty (T3-10, T3-11, T3-12)
test('T3-10/T3-11/T3-12: no fake today+7d reschedules, no observedAt forward stretch, unassigned tasks stay unassigned, cancelled not active', () => {
  const gapSnap = emptyCorrSnapshot({
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-gap-1',
        displayId: 'GAP-01',
        title: '无计划日期需求',
        state: { phase: 'implementation', completion: 'not-complete', sourceState: 'DOING' },
        ownerRef: 'pm-wang',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'GAP-01' },
        evidenceRefs: ['ev-gap'],
        groupKey: 'req-status'
      },
      {
        kind: 'work.requirement',
        id: 'req-cancel-1',
        displayId: 'CAN-01',
        title: '已取消需求',
        state: { completion: 'cancelled', sourceState: 'CANCELLED' },
        plannedDate: '2026-12-01',
        ownerRef: 'pm-wang',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'CAN-01' },
        evidenceRefs: ['ev-can'],
        groupKey: 'req-status'
      }
    ],
    tasks: [
      {
        kind: 'work.task',
        id: 'task-unassigned',
        displayId: 'T-UNASSIGNED',
        title: '未指派任务',
        state: { phase: 'implementation', completion: 'not-complete', sourceState: 'READY' },
        requirementRef: 'req-gap-1',
        // ownerRef intentionally omitted
        source: { sourceInstanceId: 'portal-main', resourceType: 'task', externalId: 'T-UNASSIGNED' },
        evidenceRefs: ['ev-tu'],
        groupKey: 'tasks'
      }
    ],
    codeActivities: [
      {
        kind: 'code.commit',
        id: 'c-future',
        repository: 'pay-core',
        commitSha: 'aabbccdd',
        title: 'future skewed commit',
        mergedAt: '2026-12-29T12:30:00Z', // 4h30m ahead of observedAt
        authorRef: 'dev-chen',
        source: { sourceInstanceId: 'gitlab-skew', resourceType: 'gitlab.commit', externalId: 'aabbccdd' },
        evidenceRefs: ['ev-cf'],
        groupKey: 'gitlab'
      }
    ]
  });

  // Day 1 projection
  const day1 = projectEnterpriseToNextGen(gapSnap, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z'
  });
  assert.equal(validateAndMapNextGenObservation(day1.snapshot).status, 'ok');
  assert.equal(day1.snapshot.observedAt, '2026-12-29T08:00:00Z', 'observedAt must NEVER be stretched forward by future upstream commits');
  assert.equal(day1.clockSkewWarnings?.length, 1, 'Clock skew warning must still be emitted');

  const gapDay1 = day1.snapshot.requirements.find(r => r.id === 'GAP-01');
  assert.ok(gapDay1);
  assert.equal(gapDay1.scheduleCoverage, 'partial');
  assert.notEqual(gapDay1.currentPlan, '2027-01-05', 'Must NEVER fabricate today + 7d fallbackPlanDate');
  assert.deepEqual(gapDay1.changes, []);

  // Unassigned task MUST remain unassigned (ownerIds: []), NEVER assigned onto PM (pm-wang)
  const unassignedTask = gapDay1.phases[0].tasks[0];
  assert.deepEqual(unassignedTask.ownerIds, [], 'Unassigned task must NEVER fall back to requirement PM');

  // Cancelled requirement must NOT be coerced into active lifecycle
  const cancelledReq = day1.snapshot.requirements.find(r => r.id === 'CAN-01');
  assert.ok(cancelledReq);
  assert.equal(cancelledReq.lifecycle, 'completed');

  // Day 2 projection (even if legacy priorScheduleHistory held a prior date!) -> STILL 0 fake reschedules!
  const legacyPrior = new Map([
    ['GAP-01', { originalPlan: '2027-01-05', currentPlan: '2027-01-05', changes: [] }]
  ]);
  const day2 = projectEnterpriseToNextGen(gapSnap, [], [], {
    sourceRevision: 2,
    observedAt: '2026-12-30T08:00:00Z',
    priorScheduleHistory: legacyPrior
  });
  assert.equal(day2.snapshot.observedAt, '2026-12-30T08:00:00Z', 'observedAt must NEVER add +1000ms from priorScheduleHistory');
  const gapDay2 = day2.snapshot.requirements.find(r => r.id === 'GAP-01');
  assert.ok(gapDay2);
  assert.deepEqual(gapDay2.changes, [], 'Missing planned date across days must generate ZERO fake reschedule changes');
});

// (d) UTC+8 civil date extraction (T3-11)
test('T3-11: 2026-12-29T01:30:00+08:00 projects to 2026-12-29 (never shifted back to 2026-12-28)', () => {
  assert.equal(coerceValidDate('2026-12-29T01:30:00+08:00'), '2026-12-29');
  assert.equal(coerceValidDate('2026-12-28T17:30:00Z', 'Asia/Shanghai'), '2026-12-29');
  assert.equal(coerceValidDate('2026-12-29'), '2026-12-29');

  const projected = projectEnterpriseToNextGen(
    emptyCorrSnapshot({
      requirements: [
        {
          kind: 'work.requirement',
          id: 'req-tz',
          displayId: 'TZ-01',
          title: '凌晨 UTC+8 交付日',
          state: { completion: 'not-complete', sourceState: 'DOING' },
          plannedDate: '2026-12-29T01:30:00+08:00',
          source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'TZ-01' },
          evidenceRefs: ['ev-tz'],
          groupKey: 'req-status'
        }
      ]
    }),
    [],
    [],
    {
      sourceRevision: 1,
      observedAt: '2026-12-29T01:30:00+08:00'
    }
  );
  assert.equal(projected.snapshot.requirements[0].currentPlan, '2026-12-29');
  assert.equal(projected.snapshot.requirements[0].originalPlan, '2026-12-29');
});

// (e) Real GitLab & Jenkins plugins preserve external URLs + clean Jenkins title (T3-08, T3-13)
test('T3-08/T3-13: GitLab & Jenkins plugins preserve clickable deep link URLs and Jenkins build titles have no double #', async () => {
  assert.equal(formatDeliveryBuildTitle('pay-service', 'pay-service#42'), 'pay-service #42');
  assert.equal(formatDeliveryBuildTitle('pay-sit', '42'), 'pay-sit #42');
  assert.equal(formatDeliveryBuildTitle('pay-sit', '#42'), 'pay-sit #42');

  const gitlab = createGitLabPlugin();
  const jenkins = createJenkinsPlugin();
  const ac = new AbortController();

  const glPort = {
    async read(op) {
      if (op === 'gitlab.branches.list') {
        return {
          ok: true,
          value: [{ name: 'feat/PAY-1', web_url: 'https://gitlab.corp.local/pay/svc/-/tree/feat/PAY-1', commit: { id: 'sha1' } }]
        };
      }
      if (op === 'gitlab.merge_requests.list') {
        return {
          ok: true,
          value: [{
            iid: 17,
            title: 'feat(PAY-1): add url',
            source_branch: 'feat/PAY-1',
            target_branch: 'main',
            merge_commit_sha: 'sha17',
            merged_at: '2026-12-29T05:00:00Z',
            web_url: 'https://gitlab.corp.local/pay/svc/-/merge_requests/17',
            author: { username: 'zhou' }
          }]
        };
      }
      if (op === 'gitlab.commits.list') {
        return {
          ok: true,
          value: [{
            id: 'sha17',
            message: 'feat(PAY-1): commit',
            author_email: 'zhou@corp.local',
            web_url: 'https://gitlab.corp.local/pay/svc/-/commit/sha17'
          }]
        };
      }
      return { ok: false, error: { code: 'not-found' } };
    }
  };

  const glPage = await gitlab.connector.readPage(
    {
      runId: 'r1', instanceId: 'i1', sourceInstanceId: 'gitlab-corp',
      authorizationPartition: 's', accessEpoch: 'e1', generation: 'g1',
      scopeKey: 'default', observedAt: '2026-12-29T08:00:00Z', signal: ac.signal
    },
    { capabilityKey: 'code.read', mode: 'baseline', query: { project: 'pay/svc' } },
    glPort
  );
  assert.equal(glPage.ok, true);
  const glMapped = gitlab.mapper.map({
    observations: glPage.value.observations,
    observedAt: '2026-12-29T08:00:00Z',
    sourceInstanceId: 'gitlab-corp',
    ruleSetRef: 'r',
    semanticVersionRef: 'v1'
  });
  const mr = glMapped.codeActivities.find(c => c.kind === 'code.merge-request');
  const commit = glMapped.codeActivities.find(c => c.kind === 'code.commit');
  assert.equal(mr?.source.locator, 'https://gitlab.corp.local/pay/svc/-/merge_requests/17');
  assert.equal(commit?.source.locator, 'https://gitlab.corp.local/pay/svc/-/commit/sha17');

  const jkPort = {
    async read(op) {
      if (op === 'jenkins.job.builds.list') {
        return {
          ok: true,
          value: {
            builds: [{
              number: 42,
              building: false,
              result: 'FAILURE',
              timestamp: Date.parse('2026-12-29T06:00:00Z'),
              url: 'https://jenkins.corp.local/job/pay-service/42/',
              actions: [{ lastBuiltRevision: { SHA1: 'sha17', branch: [{ name: 'origin/feat/PAY-1' }] } }]
            }]
          }
        };
      }
      return { ok: false, error: { code: 'not-found' } };
    }
  };
  const jkPage = await jenkins.connector.readPage(
    {
      runId: 'r2', instanceId: 'i2', sourceInstanceId: 'jenkins-sit',
      authorizationPartition: 's', accessEpoch: 'e1', generation: 'g1',
      scopeKey: 'default', observedAt: '2026-12-29T08:00:00Z', signal: ac.signal
    },
    { capabilityKey: 'deployments.read', mode: 'baseline', query: { job: 'pay-service', environment: 'SIT' } },
    jkPort
  );
  assert.equal(jkPage.ok, true);
  const jkMapped = jenkins.mapper.map({
    observations: jkPage.value.observations,
    observedAt: '2026-12-29T08:00:00Z',
    sourceInstanceId: 'jenkins-sit',
    ruleSetRef: 'r',
    semanticVersionRef: 'v1'
  });
  const build = jkMapped.deliveryRecords[0];
  assert.equal(build?.source.locator, 'https://jenkins.corp.local/job/pay-service/42/');

  // Project through EnterpriseNextGenProjector and confirm deep links & clean title survive
  const proj = projectEnterpriseToNextGen(
    emptyCorrSnapshot({
      requirements: [{
        kind: 'work.requirement',
        id: 'req-pay-1',
        displayId: 'PAY-1',
        title: '支付链接测试',
        state: { completion: 'not-complete', sourceState: 'DOING' },
        plannedDate: '2026-12-31',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'PAY-1', locator: 'https://portal.corp.local/req/PAY-1' },
        evidenceRefs: ['ev-p1'],
        groupKey: 'req-status'
      }],
      codeActivities: glMapped.codeActivities,
      deliveryRecords: jkMapped.deliveryRecords,
      relations: [
        { relationId: 'r-mr', status: 'confirmed', relationType: 'implements', fromKind: 'code.merge-request', fromId: mr.id, toKind: 'work.requirement', toId: 'req-pay-1', ruleId: 'rule-mr', matchMode: 'exact-display-id', rawValue: 'PAY-1', evidenceRefs: [] },
        { relationId: 'r-jk', status: 'confirmed', relationType: 'verifies', fromKind: 'delivery.build', fromId: build.id, toKind: 'work.requirement', toId: 'req-pay-1', ruleId: 'rule-jk', matchMode: 'commit-sha', rawValue: 'sha17', evidenceRefs: [] }
      ]
    }),
    [],
    [],
    { sourceRevision: 1, observedAt: '2026-12-29T08:00:00Z' }
  );

  assert.equal(proj.snapshot.requirements[0].url, 'https://portal.corp.local/req/PAY-1');
  const projMrEvt = proj.snapshot.events.find(e => e.label.includes('add url'));
  const projBuildEvt = proj.snapshot.events.find(e => e.type === 'delivery-build');
  assert.equal(projMrEvt?.url, 'https://gitlab.corp.local/pay/svc/-/merge_requests/17');
  assert.equal(projBuildEvt?.url, 'https://jenkins.corp.local/job/pay-service/42/');
  assert.equal(projBuildEvt?.label, '[SIT] pay-service #42 (failed)');
  const projBuildEvid = proj.snapshot.evidence.find(e => e.source === 'jenkins-sit');
  assert.equal(projBuildEvid?.url, 'https://jenkins.corp.local/job/pay-service/42/');
});

// (f) Pure View-Time MECE 4-State Evaluator & Fail-Closed empty sourceHealth (ADR 0007 §3.1)
test('ADR 0007 §3.1: evaluateEpistemicView enforces Blind > Drifted > Unknown > Clean, Drifted+Stale stays drifted, ttlMs=0 returns unknown, empty sourceHealth fails closed', () => {
  const T = Date.parse('2026-12-29T08:00:00Z');
  const TTL = 600_000; // 10 min

  // Priority 1: Blind beats Drifted, Unknown, and Clean
  assert.equal(
    evaluateEpistemicView({ inScope: false, hasDrift: true, hasQuarantine: true, hasSyncFailure: true, watermarksMs: [T], evalTimeMs: T, ttlMs: TTL }),
    'blind'
  );

  // Priority 2: Drifted beats Stale/Expired/Missing watermarks & ttlMs=0
  assert.equal(
    evaluateEpistemicView({ inScope: true, hasDrift: true, watermarksMs: [T - TTL * 10], evalTimeMs: T, ttlMs: TTL }),
    'drifted',
    'Drifted + Stale must stay drifted (staleness never masks drift)'
  );
  assert.equal(
    evaluateEpistemicView({ inScope: true, hasQuarantine: true, watermarksMs: [], evalTimeMs: T, ttlMs: 0 }),
    'drifted'
  );
  assert.equal(
    evaluateEpistemicView({ inScope: true, hasSyncFailure: true, watermarksMs: [], evalTimeMs: T, ttlMs: TTL }),
    'drifted'
  );

  // Priority 3: Unknown (ttlMs === 0, empty watermarks, future-only watermarks, or expired watermark)
  assert.equal(
    evaluateEpistemicView({ inScope: true, watermarksMs: [T], evalTimeMs: T, ttlMs: 0 }),
    'unknown',
    'ttlMs === 0 must disable offline freshness and return unknown'
  );
  assert.equal(
    evaluateEpistemicView({ inScope: true, watermarksMs: [], evalTimeMs: T, ttlMs: TTL }),
    'unknown'
  );
  assert.equal(
    evaluateEpistemicView({ inScope: true, watermarksMs: [T + 60_000], evalTimeMs: T, ttlMs: TTL }),
    'unknown',
    'Future watermark (> evalTimeMs) must never grant freshness'
  );
  assert.equal(
    evaluateEpistemicView({ inScope: true, watermarksMs: [T - TTL - 1], evalTimeMs: T, ttlMs: TTL }),
    'unknown'
  );

  // Priority 4: Clean (inScope, no drift/quarantine/failure, watermark within inclusive TTL)
  assert.equal(
    evaluateEpistemicView({ inScope: true, watermarksMs: [T - TTL], evalTimeMs: T, ttlMs: TTL }),
    'clean'
  );

  // Empty sourceHealth AND empty sourceWatermarks MUST fail closed to unknown + empty freshSources!
  const projEmptyHealth = projectEnterpriseToNextGen(
    emptyCorrSnapshot({
      requirements: [{
        kind: 'work.requirement',
        id: 'req-1',
        displayId: 'REQ-1',
        title: '无健康度报告需求',
        state: { completion: 'not-complete', sourceState: 'DOING' },
        plannedDate: '2026-12-31',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'REQ-1' },
        evidenceRefs: ['ev-1'],
        groupKey: 'req-status'
      }]
    }),
    [],
    [],
    { sourceRevision: 1, observedAt: '2026-12-29T08:00:00Z' }
  );
  assert.equal(projEmptyHealth.snapshot.dataQuality?.epistemicState, 'unknown');
  assert.deepEqual(projEmptyHealth.snapshot.dataQuality?.freshSources, [], 'Must NOT optimistically default observed sources to freshSources');
  assert.equal(projEmptyHealth.snapshot.dataQuality?.spaceId, 's_root');
  assert.equal(projEmptyHealth.snapshot.dataQuality?.watermarkMs, null);
  assert.equal(projEmptyHealth.snapshot.dataQuality?.perSpaceStates?.[0]?.epistemicState, 'unknown');

  // P1 #2 regression: stale-only sourceHealth resolves strictly to 'unknown' (NOT 'drifted' and NOT 'clean')
  // while preserving lastObservedAt in watermarkMs; stale + quarantine or status='failed' resolves to 'drifted'!
  const staleLastAt = '2026-12-29T07:45:00Z';
  const staleOnlyProj = projectEnterpriseToNextGen(
    emptyCorrSnapshot({
      requirements: [{
        kind: 'work.requirement',
        id: 'req-stale',
        displayId: 'REQ-STALE',
        title: '缓存待刷新需求',
        state: { completion: 'not-complete', sourceState: 'DOING' },
        plannedDate: '2026-12-31',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'REQ-STALE' },
        evidenceRefs: ['ev-s'],
        groupKey: 'req-status'
      }]
    }),
    [],
    [],
    {
      sourceRevision: 1,
      observedAt: '2026-12-29T08:00:00Z',
      sourceHealth: [
        { source: 'portal-main', status: 'stale', lastObservedAt: staleLastAt, reason: '暂未刷新，沿用缓存' }
      ]
    }
  );
  assert.equal(staleOnlyProj.snapshot.dataQuality?.epistemicState, 'unknown', 'Stale-only source must map to unknown, never drifted');
  assert.equal(staleOnlyProj.snapshot.dataQuality?.watermarkMs, Date.parse(staleLastAt), 'Stale-only source must preserve lastObservedAt in watermarkMs');

  const mixedFreshAndStaleProj = projectEnterpriseToNextGen(emptyCorrSnapshot(), [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z',
    sourceHealth: [
      { source: 'portal-main', status: 'fresh', lastObservedAt: '2026-12-29T08:00:00Z' },
      { source: 'jenkins-sit', status: 'stale', lastObservedAt: staleLastAt, reason: '缓存待刷新' }
    ]
  });
  assert.equal(mixedFreshAndStaleProj.snapshot.dataQuality?.epistemicState, 'unknown', 'Fresh + stale without drift/failure must resolve to unknown (never clean or drifted)');

  const stalePlusQuarantineProj = projectEnterpriseToNextGen(emptyCorrSnapshot(), [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z',
    sourceHealth: [
      { source: 'portal-main', status: 'stale', lastObservedAt: staleLastAt, reason: '缓存待刷新' }
    ],
    quarantinedGroups: [{ groupKey: 'billing', reason: 'schema drift' }]
  });
  assert.equal(stalePlusQuarantineProj.snapshot.dataQuality?.epistemicState, 'drifted', 'Stale + quarantine must stay drifted');

  const failedSourceProj = projectEnterpriseToNextGen(emptyCorrSnapshot(), [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-29T08:00:00Z',
    sourceHealth: [
      { source: 'portal-main', status: 'failed', lastObservedAt: staleLastAt, reason: 'HTTP 503' }
    ]
  });
  assert.equal(failedSourceProj.snapshot.dataQuality?.epistemicState, 'drifted', 'status=failed must resolve to drifted');
  assert.equal(failedSourceProj.snapshot.dataQuality?.watermarkMs, Date.parse(staleLastAt));
});

// (g) T3-04 correlation-error feedback never quarantines broad "req-status" + T3-12 unread gating
test('T3-04 & T3-12: correlation-error never quarantines req-status, and new build failure / MR after prior seen receipt surfaces as unread', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'wn-wave2-fidelity-'));
  let foundation;
  try {
    const plugin = {
      manifest: {
        pluginId: 'enterprise.t304-mock',
        pluginVersion: '1.0.0',
        protocolVersion: '1.0.0-rc.2',
        sdkVersion: ADAPTER_SDK_VERSION,
        readOnly: true,
        supportedAuthModes: ['public'],
        operations: [{ key: 'portal.reqs', method: 'GET', readOnly: true, description: 'Read reqs' }],
        capabilities: [{
          key: 'requirements.read',
          streamKey: 'reqs',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: 'v1',
          operationKeys: ['portal.reqs']
        }],
        mapperVersion: 'v1'
      },
      connector: {
        async check() { return { ok: true, value: { status: 'ok' } }; },
        async readPage(ctx, _req, port) {
          const res = await port.read('portal.reqs', {}, ctx.signal);
          if (!res.ok) return res;
          return {
            ok: true,
            value: {
              observations: res.value.items.map(item => ({
                source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'requirement', externalId: item.displayId },
                record: item
              })),
              coverage: 'complete',
              candidateCheckpoint: 'cp-1'
            }
          };
        }
      },
      mapper: {
        map(input) {
          return {
            requirements: input.observations.map(o => ({
              kind: 'work.requirement',
              id: o.record.id,
              displayId: o.record.displayId,
              title: o.record.title,
              state: o.record.state,
              plannedDate: o.record.plannedDate,
              ownerRef: o.record.ownerRef,
              source: o.source,
              evidenceRefs: ['ev-1'],
              groupKey: 'req-status'
            }))
          };
        }
      }
    };

    const fixedNow = '2026-12-29T08:00:00Z';
    foundation = await openPersistentAdapterFoundation({
      businessDbPath: join(workDir, 'biz.sqlite'),
      credentialDbPath: join(workDir, 'cred.sqlite'),
      plugins: [plugin],
      nowIso: () => fixedNow,
      transport: async () => ({
        ok: true,
        value: {
          items: [
            { id: 'req-1', displayId: 'REQ-101', title: '核心支付需求', state: { completion: 'not-complete', sourceState: 'DOING' }, plannedDate: '2026-12-31', ownerRef: '张三' },
            { id: 'req-2', displayId: 'REQ-102', title: '风控核心需求', state: { completion: 'not-complete', sourceState: 'DOING' }, plannedDate: '2026-12-31', ownerRef: '李四' }
          ]
        }
      })
    });
    const manifest = {
      formatVersion: '1',
      packageId: 'corp.t304',
      packageVersion: '1.0.0',
      scope: 'enterprise',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      plugins: [{ pluginId: 'enterprise.t304-mock', pluginVersion: '1.0.0' }],
      topology: [{
        instanceId: 'inst-portal',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.t304-mock',
        pluginVersion: '1.0.0',
        label: 'Portal',
        authMode: 'public',
        allowedHosts: ['portal.corp.local'],
        allowedOperations: ['portal.reqs'],
        scopeConfig: {}
      }],
      semantics: [],
      correlationRules: [],
      identityRules: [],
      standards: [],
      authorities: [],
      consumptionHints: [],
      fixtures: [],
      evidenceRefs: ['ev-manifest']
    };
    const digest = await computeManifestDigest(manifest);
    assert.equal((await foundation.installAssetPackage(manifest, { approvedDigest: digest, approvedBy: 'm', approvedAt: fixedNow })).ok, true);

    const grant = foundation.grant('alice');
    const binding = foundation.bindTopologyInstance(manifest.topology[0], 'requirements.read');
    assert.equal(binding.ok, true);
    const syncRes = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: binding.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-1',
      scopeKey: 'default',
      signal: new AbortController().signal
    });
    assert.equal(syncRes.ok, true);

    const ubc = createUnifiedBusinessContext(foundation, { nowIso: () => fixedNow });
    const fb = ubc.submitFeedback('alice', grant.accessEpoch, grant.generation, {
      summary: 'REQ-101 关联了错误的 MR',
      category: 'correlation-error',
      targetId: 'REQ-101'
    });
    assert.equal(fb.ok, true);
    assert.equal(fb.value.quarantinedGroupKey, 'correlation:REQ-101');
    assert.notEqual(fb.value.quarantinedGroupKey, 'req-status', 'correlation-error must NEVER quarantine broad entity groupKey req-status');

    const ws = ubc.queryWorkspace('alice', grant.accessEpoch, grant.generation);
    assert.equal(ws.ok, true);
    assert.deepEqual(
      ws.value.snapshot.requirements.map(r => r.id).sort(),
      ['REQ-101', 'REQ-102'],
      'All portal requirements must remain visible after correlation-error feedback'
    );

    // T3-12: Unread/seen gating — prior seen receipt on parent REQ-101 must NOT mute new build failure or new MR
    const seenReceipts = new Map([
      ['REQ-101', 5],
      ['event/EV-DEL-jenkins-sit-pay-service-41', 41]
    ]);
    const projUnread = projectEnterpriseToNextGen(
      emptyCorrSnapshot({
        requirements: [{
          kind: 'work.requirement',
          id: 'req-1',
          displayId: 'REQ-101',
          title: '核心支付需求',
          state: { completion: 'not-complete', sourceState: 'DOING' },
          plannedDate: '2026-12-31',
          source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'REQ-101' },
          evidenceRefs: ['ev-1'],
          groupKey: 'req-status'
        }],
        codeActivities: [{
          kind: 'code.merge-request',
          id: 'mr-99',
          repository: 'pay-service',
          title: 'feat(REQ-101): new MR arriving after REQ-101 was seen',
          mergedAt: '2026-12-29T07:50:00Z',
          source: { sourceInstanceId: 'gitlab-corp', resourceType: 'gitlab.merge-request', externalId: 'pay-service:99' },
          evidenceRefs: ['ev-mr-99'],
          groupKey: 'gitlab'
        }],
        deliveryRecords: [
          {
            kind: 'delivery.build',
            id: 'build-41',
            jobName: 'pay-service',
            status: 'succeeded',
            observedAt: '2026-12-29T06:00:00Z',
            source: { sourceInstanceId: 'jenkins-sit', resourceType: 'jenkins.build', externalId: 'pay-service#41', revision: '41' },
            evidenceRefs: ['ev-b41'],
            groupKey: 'ci'
          },
          {
            kind: 'delivery.build',
            id: 'build-42',
            jobName: 'pay-service',
            status: 'failed',
            observedAt: '2026-12-29T07:55:00Z',
            source: { sourceInstanceId: 'jenkins-sit', resourceType: 'jenkins.build', externalId: 'pay-service#42', revision: '42' },
            evidenceRefs: ['ev-b42'],
            groupKey: 'ci'
          }
        ],
        relations: [
          { relationId: 'r1', status: 'confirmed', relationType: 'implements', fromKind: 'code.merge-request', fromId: 'mr-99', toKind: 'work.requirement', toId: 'req-1', ruleId: 'r', matchMode: 'exact-display-id', rawValue: 'REQ-101', evidenceRefs: [] },
          { relationId: 'r2', status: 'confirmed', relationType: 'verifies', fromKind: 'delivery.build', fromId: 'build-41', toKind: 'work.requirement', toId: 'req-1', ruleId: 'r', matchMode: 'exact-display-id', rawValue: 'REQ-101', evidenceRefs: [] },
          { relationId: 'r3', status: 'confirmed', relationType: 'verifies', fromKind: 'delivery.build', fromId: 'build-42', toKind: 'work.requirement', toId: 'req-1', ruleId: 'r', matchMode: 'exact-display-id', rawValue: 'REQ-101', evidenceRefs: [] }
        ]
      }),
      [],
      [],
      {
        sourceRevision: 6,
        observedAt: fixedNow,
        seenReceipts
      }
    );

    const unreadEventIds = (projUnread.unread ?? []).filter(n => n.kind === 'event').map(n => n.id);
    assert.equal(unreadEventIds.includes('EV-DEL-jenkins-sit-pay-service-41'), false, 'Already-seen build #41 stays muted');
    assert.ok(unreadEventIds.some(id => id.includes('42')), 'New build failure #42 MUST surface as unread despite parent REQ-101 seen receipt');
    assert.ok(unreadEventIds.some(id => id.includes('99')), 'New MR #99 MUST surface as unread despite parent REQ-101 seen receipt');
  } finally {
    foundation?.close();
    rmSync(workDir, { recursive: true, force: true });
  }
});
