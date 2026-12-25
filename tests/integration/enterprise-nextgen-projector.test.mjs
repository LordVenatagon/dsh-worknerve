import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createConfluencePlugin,
  createMattermostPlugin,
  projectCustomLayers,
  projectEnterpriseToNextGen
} from '../../packages/worknerve/src/index.ts';
import { createCorrelationEngine } from '../../packages/worknerve/src/domains/adapter/correlation-engine.ts';
import { validateAndMapNextGenObservation } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';
import { adaptNextGenMapLayer, ADAPTER_LAYER_PREFIX } from '../../packages/dsh-plugin/src/client/workspace/layers/layerSpec.ts';

function buildBaseSnapshot() {
  return {
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-pay-01',
        displayId: 'PAY-2026-01',
        title: '支付渠道自动切换与幂等对账',
        state: { phase: 'verification', completion: 'not-complete', sourceState: 'IN_QA' },
        plannedDate: '2026-12-28',
        ownerRef: 'zhou',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'PAY-2026-01' },
        evidenceRefs: ['ev-req-1'],
        groupKey: 'payments'
      }
    ],
    tasks: [
      {
        kind: 'work.task',
        id: 'task-dev-1',
        displayId: 'TASK-101',
        title: '核心路由切流编码',
        state: { phase: 'implementation', completion: 'complete', sourceState: 'DONE' },
        requirementRef: 'req-pay-01',
        plannedDate: '2026-12-20',
        actualDate: '2026-12-19',
        ownerRef: 'zhou',
        source: { sourceInstanceId: 'portal-main', resourceType: 'task', externalId: 'TASK-101' },
        evidenceRefs: ['ev-t1'],
        groupKey: 'payments'
      },
      {
        kind: 'work.task',
        id: 'task-qa-1',
        displayId: 'TASK-102',
        title: 'SIT 幂等回归验证',
        state: { phase: 'verification', completion: 'not-complete', sourceState: 'BLOCKED' },
        requirementRef: 'req-pay-01',
        plannedDate: '2026-12-26',
        ownerRef: 'zhao',
        source: { sourceInstanceId: 'portal-main', resourceType: 'task', externalId: 'TASK-102' },
        evidenceRefs: ['ev-t2'],
        groupKey: 'payments'
      },
      {
        kind: 'work.incident',
        id: 'todo-ops-1',
        displayId: 'TODO-801',
        taskType: 'ops-check',
        title: '年底证书巡检（独立待办）',
        state: { phase: 'operations', completion: 'not-complete', sourceState: 'OPEN' },
        plannedDate: '2026-12-29',
        ownerRef: 'zhou',
        source: { sourceInstanceId: 'portal-main', resourceType: 'todo', externalId: 'TODO-801' },
        evidenceRefs: ['ev-t3'],
        groupKey: 'ops'
      }
    ],
    standaloneTasks: [],
    codeActivities: [
      {
        kind: 'code.commit',
        id: 'commit-1',
        repository: 'pay-core',
        branch: 'feat/PAY-2026-01',
        commitSha: 'abcdef123456',
        title: 'feat(PAY-2026-01): add idempotent route switch',
        mergedAt: '2026-12-21T08:00:00Z',
        authorRef: 'zhou',
        source: { sourceInstanceId: 'gitlab-corp', resourceType: 'gitlab.commit', externalId: 'abcdef12' },
        evidenceRefs: ['ev-c1'],
        groupKey: 'gitlab'
      },
      {
        kind: 'code.merge-request',
        id: 'doc-conf-1',
        repository: 'wiki-pay',
        title: '支付渠道架构评审纪要',
        mergedAt: '2026-12-20T06:00:00Z',
        authorRef: 'zhou',
        source: { sourceInstanceId: 'confluence-corp', resourceType: 'confluence.page', externalId: '9981' },
        evidenceRefs: ['ev-doc1'],
        groupKey: 'wiki'
      },
      {
        kind: 'code.commit',
        id: 'mm-post-1',
        repository: 'pay-delivery',
        title: 'SIT 环境支付回调超时已定位',
        mergedAt: '2026-12-22T09:30:00Z',
        authorRef: 'zhao',
        source: { sourceInstanceId: 'mattermost-corp', resourceType: 'mattermost.post', externalId: 'p-55' },
        evidenceRefs: ['ev-mm1'],
        groupKey: 'chat'
      }
    ],
    deliveryRecords: [
      {
        kind: 'delivery.build',
        id: 'build-sit-42',
        jobName: 'pay-sit',
        environment: 'SIT',
        status: 'failed',
        commitSha: 'abcdef123456',
        observedAt: '2026-12-22T10:00:00Z',
        source: { sourceInstanceId: 'jenkins-corp', resourceType: 'jenkins.build', externalId: '42' },
        evidenceRefs: ['ev-b42'],
        groupKey: 'ci'
      }
    ],
    relations: [
      {
        relationId: 'rel-1',
        status: 'confirmed',
        relationType: 'implements',
        fromKind: 'code.commit',
        fromId: 'commit-1',
        toKind: 'work.requirement',
        toId: 'req-pay-01',
        ruleId: 'branch-req-id',
        matchMode: 'branch-name',
        rawValue: 'PAY-2026-01',
        evidenceRefs: ['ev-c1']
      },
      {
        relationId: 'rel-2',
        status: 'confirmed',
        relationType: 'related_to',
        fromKind: 'code.merge-request',
        fromId: 'doc-conf-1',
        toKind: 'work.requirement',
        toId: 'req-pay-01',
        ruleId: 'doc-req-id',
        matchMode: 'title-match',
        rawValue: 'PAY-2026-01',
        evidenceRefs: ['ev-doc1']
      },
      {
        relationId: 'rel-3',
        status: 'confirmed',
        relationType: 'verifies',
        fromKind: 'delivery.build',
        fromId: 'build-sit-42',
        toKind: 'work.requirement',
        toId: 'req-pay-01',
        ruleId: 'jenkins-commit',
        matchMode: 'commit-sha',
        rawValue: 'abcdef123456',
        evidenceRefs: ['ev-b42']
      },
      {
        relationId: 'rel-4',
        status: 'confirmed',
        relationType: 'related_to',
        fromKind: 'code.commit',
        fromId: 'mm-post-1',
        toKind: 'work.requirement',
        toId: 'req-pay-01',
        ruleId: 'mm-req-id',
        matchMode: 'exact-display-id',
        rawValue: 'PAY-2026-01',
        evidenceRefs: ['ev-mm1']
      }
    ],
    unresolvedHints: [],
    chains: [],
    truncated: false
  };
}

const baseCalendars = [
  {
    kind: 'calendar.window',
    id: 'cal-cn',
    calendarRole: 'public-statutory',
    businessTimeZone: 'Asia/Singapore',
    from: '2026-12-01',
    through: '2027-01-31',
    mode: 'replace-window',
    coverage: 'complete',
    revision: 1,
    observedAt: '2026-12-22T00:00:00Z',
    days: [
      { date: '2027-01-01', kind: 'holiday', label: '元旦' },
      { date: '2026-12-30', kind: 'freeze', label: '封网期' }
    ],
    source: { sourceInstanceId: 'cal-corp', resourceType: 'icalendar', externalId: 'cn-2027' },
    groupKey: 'calendar'
  }
];

test('projectEnterpriseToNextGen produces first-class standaloneTasks (zero STANDALONE-TODO/ENTERPRISE-INIT shells), delivery events, adapter/* layers, and schedule history', () => {
  const snapshot = buildBaseSnapshot();
  const projectedLayers = projectCustomLayers({
    enterpriseLayers: [
      {
        layerId: 'failed-sit-builds',
        version: '1',
        title: 'SIT 失败构建告警',
        presentation: 'badge-alert',
        defaultVisible: true,
        order: 10,
        groupKey: 'ci',
        filter: { entityKinds: ['delivery.build'], deliveryStatuses: ['failed'] }
      },
      {
        layerId: 'standalone-ops-todos',
        version: '1',
        title: '独立运维待办',
        presentation: 'timeline-track',
        defaultVisible: true,
        order: 20,
        groupKey: 'ops',
        filter: { standaloneOnly: true }
      }
    ],
    personalLayers: [],
    snapshot,
    calendars: baseCalendars
  });

  const projected = projectEnterpriseToNextGen(snapshot, baseCalendars, projectedLayers, {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou',
    ruleVersion: 'corp.pay@1.0.0'
  });

  const validated = validateAndMapNextGenObservation(projected.snapshot);
  assert.equal(validated.status, 'ok', validated.status === 'invalid' ? validated.errors.join('\n') : '');

  // ADR-0005 §6: ZERO fake STANDALONE-TODO or ENTERPRISE-INIT requirement shells
  assert.equal(projected.snapshot.requirements.length, 1);
  assert.equal(projected.snapshot.requirements[0].id, 'PAY-2026-01');
  assert.equal(
    projected.snapshot.requirements.some(r => r.id === 'STANDALONE-TODO' || r.id === 'ENTERPRISE-INIT'),
    false,
    'Must never synthesize fake STANDALONE-TODO or ENTERPRISE-INIT requirements'
  );

  // First-class standaloneTasks carry unlinked tasks natively
  assert.equal(projected.snapshot.standaloneTasks?.length, 1);
  const todo = projected.snapshot.standaloneTasks[0];
  assert.equal(todo.id, 'TODO-801');
  assert.equal(todo.taskType, 'ops-check');
  assert.equal(todo.title, '年底证书巡检（独立待办）');
  assert.equal(todo.sourceInstanceId, 'portal-main');
  assert.equal(todo.groupKey, 'ops');
  assert.deepEqual(todo.ownerIds, ['P-ZHOU']);

  assert.equal(projected.snapshot.documents.length, 1); // Confluence page
  assert.equal(projected.snapshot.calendar?.length, 2); // Both statutory holiday and enterprise freeze preserved
  assert.deepEqual(
    projected.snapshot.calendar.map(d => ({ date: d.date, kind: d.kind, label: d.label })),
    [
      { date: '2026-12-30', kind: 'holiday', label: '封网期' },
      { date: '2027-01-01', kind: 'holiday', label: '元旦' }
    ]
  );
  assert.equal(projected.viewerPersonId, 'P-ZHOU');

  // Verify Jenkins failure mapped cleanly to delivery-build event + evidence
  const buildEvt = projected.snapshot.events.find(e => e.type === 'delivery-build' && e.environment === 'SIT');
  assert.ok(buildEvt, 'Jenkins failed build should project to delivery-build event');
  assert.equal(buildEvt.requirementId, 'PAY-2026-01');
  assert.match(buildEvt.label, /failed/);

  // Verify projected custom layers pass NextGen's strict adaptNextGenMapLayer admission
  assert.equal(projected.mapLayers.length, 2);
  const seen = new Set();
  for (const layer of projected.mapLayers) {
    const spec = adaptNextGenMapLayer(layer, seen);
    assert.ok(spec, `Layer ${layer.id} must be admitted by adaptNextGenMapLayer`);
    assert.ok(spec.id.startsWith(ADAPTER_LAYER_PREFIX));
  }
  const failedBuildLayer = projected.mapLayers.find(l => l.id === 'failed-sit-builds');
  assert.ok(failedBuildLayer && failedBuildLayer.targets.length >= 1, 'failed-sit-builds layer must reference projected build event');

  // Verify multi-round reschedule history tracking across syncs (2026-12-28 -> 2026-12-30 -> 2027-01-04)
  const hist1 = new Map(
    projected.snapshot.requirements.map(r => [r.id, { originalPlan: r.originalPlan, currentPlan: r.currentPlan, changes: r.changes }])
  );
  const shiftedSnap2 = {
    ...snapshot,
    requirements: snapshot.requirements.map(r => ({ ...r, plannedDate: '2026-12-30' }))
  };
  const proj2 = projectEnterpriseToNextGen(shiftedSnap2, baseCalendars, projectedLayers, {
    sourceRevision: 2,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou',
    priorScheduleHistory: hist1
  });
  assert.equal(validateAndMapNextGenObservation(proj2.snapshot).status, 'ok');
  const req2 = proj2.snapshot.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(req2.originalPlan, '2026-12-28');
  assert.equal(req2.currentPlan, '2026-12-30');
  assert.equal(req2.changes.length, 1);
  assert.equal(req2.changes[0].prior, '2026-12-28');
  assert.equal(req2.changes[0].next, '2026-12-30');

  const hist2 = new Map(
    proj2.snapshot.requirements.map(r => [r.id, { originalPlan: r.originalPlan, currentPlan: r.currentPlan, changes: r.changes }])
  );
  const shiftedSnap3 = {
    ...snapshot,
    requirements: snapshot.requirements.map(r => ({ ...r, plannedDate: '2027-01-04' }))
  };
  const proj3 = projectEnterpriseToNextGen(shiftedSnap3, baseCalendars, projectedLayers, {
    sourceRevision: 3,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou',
    priorScheduleHistory: hist2
  });
  assert.equal(validateAndMapNextGenObservation(proj3.snapshot).status, 'ok');
  const req3 = proj3.snapshot.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(req3.originalPlan, '2026-12-28');
  assert.equal(req3.currentPlan, '2027-01-04');
  assert.equal(req3.changes.length, 2);
  assert.equal(req3.changes[1].prior, '2026-12-30');
  assert.equal(req3.changes[1].next, '2027-01-04');
});

test('projectEnterpriseToNextGen keeps phaseless requirements at phases: [] and emits zero synthetic requirement shells when empty', () => {
  // 1) Phaseless requirement (no tasks, no state.phase) -> phases: [] and nextNode: null
  const phaselessSnap = {
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-flat-01',
        displayId: 'FLAT-2026-09',
        title: '扁平需求（来源无阶段划分）',
        state: { completion: 'not-complete', sourceState: 'OPEN' },
        plannedDate: '2026-12-31',
        ownerRef: 'lin',
        source: { sourceInstanceId: 'portal-flat', resourceType: 'requirement', externalId: 'FLAT-2026-09' },
        evidenceRefs: ['ev-flat-1'],
        groupKey: 'flat'
      }
    ],
    tasks: [],
    standaloneTasks: [],
    codeActivities: [],
    deliveryRecords: [],
    relations: [],
    unresolvedHints: [],
    chains: [],
    truncated: false
  };

  const projPhaseless = projectEnterpriseToNextGen(phaselessSnap, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'lin'
  });
  assert.equal(validateAndMapNextGenObservation(projPhaseless.snapshot).status, 'ok');
  assert.equal(projPhaseless.snapshot.requirements.length, 1);
  assert.deepEqual(projPhaseless.snapshot.requirements[0].phases, []);
  assert.equal(projPhaseless.snapshot.requirements[0].nextNode, null);

  // 2) Completely empty snapshot -> ZERO requirements (no ENTERPRISE-INIT shell!)
  const emptySnap = {
    requirements: [],
    tasks: [],
    standaloneTasks: [],
    codeActivities: [],
    deliveryRecords: [],
    relations: [],
    unresolvedHints: [],
    chains: [],
    truncated: false
  };
  const projEmpty = projectEnterpriseToNextGen(emptySnap, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou'
  });
  assert.equal(validateAndMapNextGenObservation(projEmpty.snapshot).status, 'ok');
  assert.deepEqual(projEmpty.snapshot.requirements, []);
  assert.equal(projEmpty.snapshot.standaloneTasks, undefined);

  // 3) Standalone-task-only snapshot -> ZERO fake STANDALONE-TODO requirement
  const standaloneOnlySnap = {
    ...emptySnap,
    tasks: [
      {
        kind: 'work.task',
        id: 'solo-1',
        displayId: 'SOLO-01',
        title: '仅独立任务无父需求',
        state: { completion: 'not-complete', sourceState: 'OPEN' },
        plannedDate: '2026-12-29',
        ownerRef: 'zhou',
        source: { sourceInstanceId: 'portal-main', resourceType: 'todo', externalId: 'SOLO-01' },
        evidenceRefs: ['ev-solo-1'],
        groupKey: 'ops'
      }
    ]
  };
  const projSolo = projectEnterpriseToNextGen(standaloneOnlySnap, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou'
  });
  assert.equal(validateAndMapNextGenObservation(projSolo.snapshot).status, 'ok');
  assert.deepEqual(projSolo.snapshot.requirements, []);
  assert.equal(projSolo.snapshot.standaloneTasks?.length, 1);
  assert.equal(projSolo.snapshot.standaloneTasks[0].id, 'SOLO-01');
});

test('projectEnterpriseToNextGen projects dataQuality (fresh/stale/partial quarantine), candidateRelations, provenance, and hostArtifacts', () => {
  const base = buildBaseSnapshot();
  const snapshot = {
    ...base,
    requirements: [
      ...base.requirements,
      {
        kind: 'work.requirement',
        id: 'req-pay-02',
        displayId: 'PAY-2026-02',
        title: '清算渠道补偿对账',
        state: { completion: 'not-complete', sourceState: 'IN_DEV' },
        plannedDate: '2026-12-30',
        ownerRef: 'chen',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'PAY-2026-02' },
        evidenceRefs: ['ev-req-2'],
        groupKey: 'payments'
      },
      {
        kind: 'work.requirement',
        id: 'req-bad-99',
        displayId: 'DRIFT-99',
        title: '状态映射漂移需求（应被局部隔离）',
        state: { phase: 'implementation', completion: 'not-complete', sourceState: 'WEIRD_STATE' },
        plannedDate: '2026-12-31',
        ownerRef: 'chen',
        source: { sourceInstanceId: 'portal-drift', resourceType: 'requirement', externalId: 'DRIFT-99' },
        evidenceRefs: ['ev-bad-99'],
        groupKey: 'billing-drift'
      }
    ],
    tasks: [
      ...base.tasks,
      {
        kind: 'work.task',
        id: 'task-drift-1',
        displayId: 'TASK-DRIFT-1',
        title: '被隔离规则组的独立任务',
        state: { completion: 'not-complete', sourceState: 'OPEN' },
        ownerRef: 'chen',
        source: { sourceInstanceId: 'portal-drift', resourceType: 'todo', externalId: 'TASK-DRIFT-1' },
        evidenceRefs: ['ev-td-1'],
        groupKey: 'billing-drift'
      }
    ],
    codeActivities: [
      ...base.codeActivities,
      {
        kind: 'code.commit',
        id: 'commit-ambig-1',
        repository: 'pay-core',
        branch: 'feat/pay-shared',
        commitSha: '998877665544',
        title: 'refactor: shared pay settlement helper',
        mergedAt: '2026-12-23T08:00:00Z',
        authorRef: 'zhou',
        source: { sourceInstanceId: 'gitlab-corp', resourceType: 'gitlab.commit', externalId: '99887766' },
        evidenceRefs: ['ev-ambig-1'],
        groupKey: 'gitlab'
      }
    ],
    relations: [
      ...base.relations,
      {
        relationId: 'rel-cand-1',
        status: 'candidate',
        relationType: 'implements',
        fromKind: 'code.commit',
        fromId: 'commit-ambig-1',
        toKind: 'work.requirement',
        candidateTargetIds: ['req-pay-01', 'req-pay-02'],
        ruleId: 'fuzzy-pay-branch',
        matchMode: 'title-match',
        rawValue: 'pay settlement',
        evidenceRefs: ['ev-ambig-1']
      }
    ]
  };

  const hostArtifacts = [
    {
      id: 'art-1',
      sessionId: 'sess-pay-01',
      workspaceId: 'ws-pay-core',
      targetId: 'PAY-2026-01',
      kind: 'branch',
      label: 'feat/PAY-2026-01-failover',
      ref: 'refs/heads/feat/PAY-2026-01-failover',
      observedAt: '2026-12-24T11:30:00Z'
    }
  ];

  const projected = projectEnterpriseToNextGen(snapshot, baseCalendars, [], {
    sourceRevision: 4,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou',
    ruleVersion: 'corp.acme@1.2.0',
    quarantinedGroups: [
      {
        groupKey: 'billing-drift',
        reason: 'ED-07: 状态枚举漂移',
        feedbackId: 'fb-drift-01',
        quarantinedAt: '2026-12-24T11:00:00Z'
      }
    ],
    sourceHealth: [
      { source: 'portal-main', status: 'fresh', lastObservedAt: '2026-12-24T12:00:00Z' },
      { source: 'gitlab-corp', status: 'fresh', lastObservedAt: '2026-12-24T11:55:00Z' },
      { source: 'jenkins-corp', status: 'stale', lastObservedAt: '2026-12-24T08:00:00Z', reason: 'HTTP 503 维护中，保留历史事实' }
    ],
    hostArtifacts
  });

  assert.equal(validateAndMapNextGenObservation(projected.snapshot).status, 'ok');

  // Partial quarantine: billing-drift excluded, healthy payments & ops remain visible!
  const reqIds = projected.snapshot.requirements.map(r => r.id);
  assert.deepEqual(reqIds, ['PAY-2026-01', 'PAY-2026-02']);
  assert.equal(reqIds.includes('DRIFT-99'), false, 'Quarantined group requirement must be hidden');
  assert.deepEqual(projected.snapshot.standaloneTasks?.map(t => t.id), ['TODO-801']);

  // dataQuality: freshSources, staleSources, quarantinedGroups
  const dq = projected.snapshot.dataQuality;
  assert.ok(dq);
  assert.deepEqual(dq.freshSources, ['portal-main', 'gitlab-corp']);
  assert.equal(dq.staleSources.length, 1);
  assert.equal(dq.staleSources[0].source, 'jenkins-corp');
  assert.equal(dq.staleSources[0].lastObservedAt, '2026-12-24T08:00:00Z');
  assert.match(dq.staleSources[0].reason, /503/);
  assert.equal(dq.quarantinedGroups.length, 1);
  assert.equal(dq.quarantinedGroups[0].groupKey, 'billing-drift');
  assert.equal(dq.quarantinedGroups[0].feedbackId, 'fb-drift-01');

  // candidateRelations preserved explicitly without fabricating confirmed edges
  const cands = projected.snapshot.candidateRelations ?? [];
  assert.equal(cands.length, 2);
  assert.deepEqual(cands.map(c => c.toId).sort(), ['PAY-2026-01', 'PAY-2026-02']);
  assert.ok(cands.every(c => c.relationType === 'implements' && c.groupKey === 'fuzzy-pay-branch'));
  assert.ok(cands.every(c => c.reason.includes('pay settlement')));

  // provenance records authoritative field-level attribution & ruleVersion
  const prov = projected.snapshot.provenance ?? {};
  assert.equal(prov['PAY-2026-01.title']?.source, 'portal-main');
  assert.equal(prov['PAY-2026-01.title']?.ruleVersion, 'corp.acme@1.2.0');
  assert.equal(prov['PAY-2026-01.title']?.authoritative, true);
  assert.equal(prov['PAY-2026-01.plannedDate']?.source, 'portal-main');
  assert.equal(prov['TODO-801.title']?.source, 'portal-main');
  assert.equal(prov['DRIFT-99.title'], undefined, 'Quarantined entity should not emit provenance');

  // hostArtifacts preserved
  assert.deepEqual(projected.snapshot.hostArtifacts, hostArtifacts);
});

test('projectEnterpriseToNextGen applies PER-002 personal perception rules (mute-source and label-alias) on read projection only', () => {
  const snapshot = buildBaseSnapshot();
  const rules = [
    {
      ruleId: 'per-mute-mm',
      subject: 'zhou',
      kind: 'mute-source',
      target: 'mattermost-corp',
      reason: '聚焦研发状态，暂不看聊天消息',
      confirmedAt: '2026-12-24T10:00:00Z'
    },
    {
      ruleId: 'per-alias-req',
      subject: 'zhou',
      kind: 'label-alias',
      target: 'PAY-2026-01',
      value: '【P0 必保】支付切流',
      reason: '个人优先级备注',
      confirmedAt: '2026-12-24T10:01:00Z'
    },
    {
      ruleId: 'per-alias-todo',
      subject: 'zhou',
      kind: 'label-alias',
      target: 'TODO-801',
      value: '证书年检（周五前）',
      reason: '个人待办别名',
      confirmedAt: '2026-12-24T10:02:00Z'
    }
  ];

  const projectedForZhou = projectEnterpriseToNextGen(snapshot, baseCalendars, [], {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou',
    personalPerceptionRules: rules
  });
  const projectedForZhao = projectEnterpriseToNextGen(snapshot, baseCalendars, [], {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhao',
    personalPerceptionRules: []
  });

  // Zhou sees aliased labels and muted mattermost-corp hidden
  assert.equal(projectedForZhou.snapshot.requirements[0].title, '【P0 必保】支付切流');
  assert.equal(projectedForZhou.snapshot.standaloneTasks?.[0].title, '证书年检（周五前）');
  assert.equal(
    projectedForZhou.snapshot.events.some(e => e.source === 'mattermost-corp'),
    false,
    'Muted source events must be filtered out for Zhou'
  );
  assert.ok(
    projectedForZhou.snapshot.events.some(e => e.source === 'jenkins-corp'),
    'Non-muted sources must remain visible for Zhou'
  );

  // Zhao sees untouched official enterprise titles and mattermost-corp events
  assert.equal(projectedForZhao.snapshot.requirements[0].title, '支付渠道自动切换与幂等对账');
  assert.equal(projectedForZhao.snapshot.standaloneTasks?.[0].title, '年底证书巡检（独立待办）');
  assert.equal(
    projectedForZhao.snapshot.events.some(e => e.source === 'mattermost-corp'),
    true,
    'Other subjects must still see mattermost-corp'
  );
});

test('projectEnterpriseToNextGen real-plugin pipeline: real Confluence + Mattermost mapper outputs (zero fake codeActivities) and freeze/release-window calendar days', () => {
  const confluence = createConfluencePlugin();
  const mattermost = createMattermostPlugin();

  const confMapped = confluence.mapper.map({
    sourceInstanceId: 'confluence-real',
    observedAt: '2026-12-24T10:00:00Z',
    ruleSetRef: 'corp@1.0.0',
    semanticVersionRef: confluence.manifest.mapperVersion,
    observations: [
      {
        source: {
          sourceInstanceId: 'confluence-real',
          resourceType: 'confluence.page',
          externalId: '8801',
          resourceScope: 'PAY',
          revision: '4',
          locator: '/display/PAY/PAY-2026-01'
        },
        record: {
          id: '8801',
          type: 'page',
          status: 'current',
          title: 'PAY-2026-01 支付幂等架构评审文档',
          space: { key: 'PAY', name: 'Payments' },
          version: { number: 4, when: '2026-12-23T08:00:00Z', by: { username: 'zhou' } },
          body: { storage: { value: '<p>针对 PAY-2026-01 与 TASK-101 的幂等设计方案。</p>' } },
          _links: { base: 'https://cwiki.corp.local', webui: '/display/PAY/PAY-2026-01' },
          _spaceKey: 'PAY'
        }
      }
    ]
  });

  const mmMapped = mattermost.mapper.map({
    sourceInstanceId: 'mattermost-real',
    observedAt: '2026-12-24T10:30:00Z',
    ruleSetRef: 'corp@1.0.0',
    semanticVersionRef: mattermost.manifest.mapperVersion,
    observations: [
      {
        source: {
          sourceInstanceId: 'mattermost-real',
          resourceType: 'mattermost.post',
          externalId: 'post-771',
          resourceScope: 'ch-pay',
          revision: '1798108200000'
        },
        record: {
          id: 'post-771',
          user_id: 'u-zhao',
          username: 'zhao',
          create_at: Date.parse('2026-12-24T09:30:00Z'),
          message: 'PAY-2026-01 回调超时已定位，封网前可合入主干',
          _channelId: 'ch-pay',
          _channelName: 'pay-warroom'
        }
      }
    ]
  });

  // Verify real plugin ACL isolation before correlation/projection
  assert.equal(confMapped.requirements, undefined);
  assert.equal(confMapped.documents?.length, 1);
  assert.equal(confMapped.documents[0].kind, 'work.document');
  assert.equal(mmMapped.tasks, undefined);
  assert.equal(mmMapped.discussions?.length, 1);
  assert.equal(mmMapped.discussions[0].kind, 'work.discussion');

  const engine = createCorrelationEngine();
  engine.ingest({
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-pay-01',
        displayId: 'PAY-2026-01',
        title: '支付渠道自动切换与幂等对账',
        state: { phase: 'verification', completion: 'not-complete', sourceState: 'IN_QA' },
        plannedDate: '2026-12-28',
        ownerRef: 'zhou',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'PAY-2026-01' },
        evidenceRefs: ['ev-req-1'],
        groupKey: 'payments'
      }
    ],
    tasks: [
      {
        kind: 'work.task',
        id: 'task-101',
        displayId: 'TASK-101',
        title: '幂等对账核心实现',
        state: { phase: 'implementation', completion: 'not-complete', sourceState: 'IN_DEV' },
        requirementRef: 'req-pay-01',
        plannedDate: '2026-12-26',
        ownerRef: 'zhou',
        source: { sourceInstanceId: 'portal-main', resourceType: 'task', externalId: 'TASK-101' },
        evidenceRefs: ['ev-task-101'],
        groupKey: 'payments'
      }
    ],
    documents: confMapped.documents,
    discussions: mmMapped.discussions,
    linkHints: [...(confMapped.linkHints ?? []), ...(mmMapped.linkHints ?? [])]
  });

  const corrSnap = engine.recompute();
  assert.equal(corrSnap.codeActivities.length, 0, 'Must not use fake mocked codeActivities for docs/discussions');
  assert.equal(corrSnap.documents.length, 1);
  assert.equal(corrSnap.discussions.length, 1);

  const calendarsWithRelease = [
    ...baseCalendars,
    {
      kind: 'calendar.window',
      id: 'cal-release',
      calendarRole: 'enterprise-release',
      businessTimeZone: 'Asia/Singapore',
      from: '2026-12-01',
      through: '2027-01-31',
      mode: 'replace-window',
      coverage: 'complete',
      revision: 1,
      observedAt: '2026-12-22T00:00:00Z',
      days: [
        { date: '2027-01-08', kind: 'release-window', label: '一月常规窗口' }
      ],
      source: { sourceInstanceId: 'cal-release-corp', resourceType: 'icalendar', externalId: 'rel-2027' },
      groupKey: 'calendar'
    }
  ];

  const projected = projectEnterpriseToNextGen(corrSnap, calendarsWithRelease, [], {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou',
    ruleVersion: 'corp.pay@2.0.0'
  });

  const validated = validateAndMapNextGenObservation(projected.snapshot);
  assert.equal(validated.status, 'ok', validated.status === 'invalid' ? validated.errors.join('\n') : '');

  // Only the 1 real requirement exists (zero fake +7d Confluence requirements) and 0 fake standalone tasks
  assert.equal(projected.snapshot.requirements.length, 1);
  assert.equal(projected.snapshot.requirements[0].id, 'PAY-2026-01');
  assert.equal(projected.snapshot.standaloneTasks, undefined);

  // Confluence document landed natively in snapshot.documents linked to PAY-2026-01
  assert.equal(projected.snapshot.documents.length, 1);
  assert.equal(projected.snapshot.documents[0].kind, 'confluence');
  assert.equal(projected.snapshot.documents[0].version, 'v4');
  assert.ok(projected.snapshot.documents[0].links.includes('PAY-2026-01'));

  // Mattermost discussion landed natively as a discussion event linked to PAY-2026-01
  const discEvt = projected.snapshot.events.find(e => e.type === 'discussion' && e.source === 'mattermost-real');
  assert.ok(discEvt, 'Real Mattermost post must project to a discussion event');
  assert.equal(discEvt.requirementId, 'PAY-2026-01');
  assert.match(discEvt.label, /\[#pay-warroom\]/);

  // Freeze + release-window + statutory holiday days all preserved
  assert.equal(projected.snapshot.calendar?.length, 3);
  const releaseDay = projected.snapshot.calendar.find(d => d.date === '2027-01-08');
  assert.ok(releaseDay);
  assert.equal(releaseDay.kind, 'workday');
  assert.match(releaseDay.label, /发布窗口/);
  assert.equal(projected.snapshot.provenance?.['calendar:2026-12-30']?.source, 'cal-corp');
  assert.equal(projected.snapshot.provenance?.['calendar:2027-01-08']?.source, 'cal-release-corp');
});
