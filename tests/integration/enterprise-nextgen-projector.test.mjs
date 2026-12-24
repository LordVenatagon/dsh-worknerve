import assert from 'node:assert/strict';
import test from 'node:test';
import {
  projectCustomLayers,
  projectEnterpriseToNextGen
} from '../../packages/worknerve/src/index.ts';
import { validateAndMapNextGenObservation } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';
import { adaptNextGenMapLayer, ADAPTER_LAYER_PREFIX } from '../../packages/dsh-plugin/src/client/workspace/layers/layerSpec.ts';

test('projectEnterpriseToNextGen produces valid NextGen observation, standalone tasks container, test events, and adapter/* map layers', () => {
  const snapshot = {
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

  const calendars = [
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
    calendars
  });

  const projected = projectEnterpriseToNextGen(snapshot, calendars, projectedLayers, {
    sourceRevision: 1,
    observedAt: '2026-12-24T12:00:00Z',
    subjectPersonId: 'zhou'
  });

  const validated = validateAndMapNextGenObservation(projected.snapshot);
  assert.equal(validated.status, 'ok', validated.status === 'invalid' ? validated.errors.join('\n') : '');
  assert.equal(projected.snapshot.requirements.length, 2); // PAY-2026-01 + STANDALONE-TODO
  assert.equal(projected.snapshot.documents.length, 1); // Confluence page
  assert.equal(projected.snapshot.calendar?.length, 1); // holiday preserved, freeze filtered from statutory calendar
  assert.equal(projected.viewerPersonId, 'P-ZHOU');

  // Verify Jenkins failure mapped cleanly to delivery-build event + evidence
  const buildEvt = projected.snapshot.events.find(e => e.type === 'delivery-build' && e.environment === 'SIT');
  assert.ok(buildEvt, 'Jenkins failed build should project to delivery-build event');
  assert.equal(buildEvt.requirementId, 'PAY-2026-01');
  assert.match(buildEvt.label, /failed/);

  // Verify projected custom layers pass NextGen's strict adaptNextGenMapLayer admission!
  assert.equal(projected.mapLayers.length, 2);
  const seen = new Set();
  for (const layer of projected.mapLayers) {
    const spec = adaptNextGenMapLayer(layer, seen);
    assert.ok(spec, `Layer ${layer.id} must be admitted by adaptNextGenMapLayer`);
    assert.ok(spec.id.startsWith(ADAPTER_LAYER_PREFIX));
    assert.ok(layer.targets.length >= 1, `Layer ${layer.id} should contain projected targets`);
  }

  // Verify multi-round reschedule history tracking across syncs (2026-12-28 -> 2026-12-30 -> 2027-01-04)
  const hist1 = new Map(
    projected.snapshot.requirements
      .filter(r => r.id !== 'STANDALONE-TODO')
      .map(r => [r.id, { originalPlan: r.originalPlan, currentPlan: r.currentPlan, changes: r.changes }])
  );
  const shiftedSnap2 = {
    ...snapshot,
    requirements: snapshot.requirements.map(r => ({ ...r, plannedDate: '2026-12-30' }))
  };
  const proj2 = projectEnterpriseToNextGen(shiftedSnap2, calendars, projectedLayers, {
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
    proj2.snapshot.requirements
      .filter(r => r.id !== 'STANDALONE-TODO')
      .map(r => [r.id, { originalPlan: r.originalPlan, currentPlan: r.currentPlan, changes: r.changes }])
  );
  const shiftedSnap3 = {
    ...snapshot,
    requirements: snapshot.requirements.map(r => ({ ...r, plannedDate: '2027-01-04' }))
  };
  const proj3 = projectEnterpriseToNextGen(shiftedSnap3, calendars, projectedLayers, {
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
