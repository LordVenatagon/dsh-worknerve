// Built-in synthetic NextGen portfolio provider. Emits a raw structured source
// observation only; it never writes SQLite or builds final views. The trusted
// adapter/runtime validates and commits each revision.
import type { NextGenSourceSnapshot } from '@worknerve/contracts/nextgen';

const PEOPLE = [
  ['P-LIN', '林晓', 'product', '产品负责人', 'Product'],
  ['P-ZHOU', '周岚', 'engineering', '平台工程师', 'Platform'],
  ['P-CHEN', '陈拓', 'engineering', '集成工程师', 'Platform'],
  ['P-WANG', '王宁', 'design', '体验设计师', 'Product'],
  ['P-ZHAO', '赵清', 'qa', '验证工程师', 'Delivery'],
  ['P-SUN', '孙禾', 'reliability', '可靠性工程师', 'Reliability'],
  ['P-XU', '许澄', 'data', '数据治理分析师', 'Data'],
  ['P-HE', '何川', 'security', '安全审查员', 'Trust']
] as const;
const SYSTEMS = [
  ['SYS-ATLAS', 'Atlas 观察台', 'frontend'],
  ['SYS-INGEST', '需求来源接入', 'integration'],
  ['SYS-CORE', '业务内核', 'kernel'],
  ['SYS-SIGNAL', '实时信号与通知', 'service'],
  ['SYS-WEB', 'DSH Web 宿主', 'host']
] as const;
const TITLES = [
  'Release preparation', '供应商准入复核', '支付回执对账优化', '客户数据迁移演练',
  'Incident 复盘与可靠性改进', '多区域部署策略确认', '权限边界季度复核', '需求来源接入扩容',
  'Synthetic telemetry retention policy', '移动端离线审批体验', '合同变更通知链路', '数据质量规则校准',
  '身份绑定审计追踪', '跨团队依赖清理', '发布窗口与冻结合规', '客户支持知识库同步',
  '观察台无障碍验收', '通知模板迁移', '历史事件归档核验', '测试环境成本治理',
  '供应商门户单点登录', '年度演练与运营复盘'
];
const PHASE_KINDS = ['discovery', 'design', 'implementation', 'verification', 'release', 'operations'] as const;
const PHASE_TITLES: Record<string, string> = {
  discovery: '发现与范围界定', design: '方案设计', implementation: '实施与集成',
  verification: '验证与试点', release: '发布决策', operations: '运行与复盘'
};
const TASK_LABELS = ['梳理输入与约束', '完成评审与交付'];
function addDays(date: string, days: number): string {
  const ms = Date.parse(date + 'T00:00:00Z') + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}
function instant(date: string, dayOffset = 0, time = '09:00:00'): string {
  return addDays(date, dayOffset) + 'T' + time + 'Z';
}

/** Deterministic structured synthetic observation; revision 1 is the initial portfolio, revision 2 advances real objects. */
export function buildBuiltinNextGenRevision(revision: 1 | 2 = 1): NextGenSourceSnapshot {
  const requirements: any[] = [];
  const documents: any[] = [];
  const events: any[] = [];
  const evidence: any[] = [];
  const agentActivities: any[] = [];
  const edges: any[] = [];
  const people: any[] = PEOPLE.map(([id, name, role, title, team]) => ({ id, name, role, title, team }));
  const systems: any[] = SYSTEMS.map(([id, name, kind]) => ({ id, name, kind }));
  const observedBase = revision === 1 ? '2026-12-16T07:00:00Z' : '2026-12-16T08:25:00Z';
  let edgeSeq = 0;
  const addEdge = (from: string, to: string, kind: string, label?: string) => {
    edgeSeq += 1;
    edges.push({ id: 'E-' + String(edgeSeq).padStart(4, '0'), from, to, kind, ...(label ? { label } : {}) });
  };

  for (let i = 0; i < 22; i += 1) {
    const num = 101 + i;
    const id = 'R-' + String(num);
    const title = TITLES[i];
    const active = i < 16;
    const systemId = systems[i % systems.length].id;
    const isR101 = i === 0;
    const original = isR101 ? '2026-12-18' : addDays('2026-12-08', (i * 3) % 34);
    const rescheduled = isR101 || i % 4 === 1 || i % 7 === 0;
    const current = isR101 ? '2026-12-26' : addDays(original, rescheduled ? 2 + (i % 3) * 2 : 0);
    const changes: any[] = [];
    if (isR101) {
      changes.push(
        { prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z', basis: { id: 'SYN-R101-2026-12-20', label: '合成需求源改期到 2026-12-20', observedAt: '2026-12-15T02:30:05Z', source: 'worknerve-synthetic-requirements', version: 7 } },
        { prior: '2026-12-20', next: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z', basis: { id: 'SYN-R101-2026-12-22', label: '合成需求源改期到 2026-12-22', observedAt: '2026-12-15T06:45:05Z', source: 'worknerve-synthetic-requirements', version: 8 } },
        { prior: '2026-12-22', next: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z', basis: { id: 'SYN-R101-2026-12-24', label: '合成需求源改期到 2026-12-24', observedAt: '2026-12-16T02:30:05Z', source: 'worknerve-synthetic-requirements', version: 9 } },
        { prior: '2026-12-24', next: '2026-12-26', occurredAt: '2026-12-16T06:45:00Z', basis: { id: 'SYN-R101-2026-12-26', label: '合成需求源改期到 2026-12-26', observedAt: '2026-12-16T06:45:05Z', source: 'worknerve-synthetic-requirements', version: 10 } }
      );
    } else if (rescheduled) {
      const firstNext = addDays(original, 2 + (i % 3));
      const firstBasis = i % 5 === 0 ? undefined : { id: 'SYN-' + num + '-R1', label: '合成组合源改期 ' + id + ' 到 ' + firstNext, observedAt: instant(original, -1, '10:15:05'), source: 'worknerve-nextgen-synthetic', version: 1 };
      const first: any = { prior: original, next: firstNext };
      if (i % 6 !== 0) first.occurredAt = instant(original, -1, '10:15:00');
      if (firstBasis) first.basis = firstBasis;
      changes.push(first);
      if (current !== firstNext) {
        changes.push({ prior: firstNext, next: current, occurredAt: instant(original, 1, '14:20:00'), basis: { id: 'SYN-' + num + '-R2', label: '合成组合源再次改期 ' + id + ' 到 ' + current, observedAt: instant(original, 1, '14:20:05'), source: 'worknerve-nextgen-synthetic', version: 2 } });
      }
    }
    const coverage = i === 11 ? 'partial' : i === 15 ? 'unknown' : i === 20 ? 'partial' : 'complete';
    const limitations = coverage === 'complete' ? [] : coverage === 'partial' ? ['合成观察仅覆盖部分团队与来源页面；缺失字段保持未知。'] : ['该需求的合成来源覆盖尚未确认；日期、负责人和实际完成时间可能缺失。'];
    const scheduleCoverage = i === 15 ? 'unknown' : i === 11 || i === 9 ? 'partial' : 'complete';
    const phaseCount = isR101 ? 4 : 3 + (i % 4);
    const phaseKinds = isR101 ? ['design', 'implementation', 'verification', 'release'] : PHASE_KINDS.slice(0, phaseCount);
    const progressPattern = isR101 ? 'r101' : !active ? 'completed' : ['current-first', 'current-second', 'current-second', 'current-second-unknown', 'current-first'][i % 5];
    const phases: any[] = [];
    let nextNode: any = null;
    for (let pi = 0; pi < phaseKinds.length; pi += 1) {
      const kind = phaseKinds[pi];
      const phaseId = 'PH-' + num + '-' + (pi + 1);
      const phaseTitle = isR101 ? ['Design', 'Implementation', 'Verification', 'Release decision'][pi] : PHASE_TITLES[kind];
      let state: string;
      if (!active) state = 'done';
      else if (progressPattern === 'r101') state = ['done', 'current', 'next', 'later'][pi];
      else if (progressPattern === 'current-first') state = pi === 0 ? 'current' : pi === 1 ? 'next' : 'later';
      else if (progressPattern === 'current-second') state = pi === 0 ? 'done' : pi === 1 ? 'current' : pi === 2 ? 'next' : 'later';
      else if (progressPattern === 'current-second-unknown') state = pi === 0 ? 'done' : pi === 1 ? 'current' : pi === 2 ? 'next' : pi === 3 ? 'planned' : 'unknown';
      else state = 'planned';
      if (i === 11 && pi === phaseKinds.length - 1) state = active ? 'planned' : 'done';
      let planned: string | undefined;
      if (isR101) planned = ['2026-12-10', '2026-12-18', '2026-12-20', '2026-12-22'][pi];
      else if (i === 15) planned = pi < 2 ? addDays(current, (pi - (phaseKinds.length - 1)) * 4) : undefined;
      else if (i === 11 && pi === phaseKinds.length - 1) planned = undefined;
      else planned = addDays(current, (pi - (phaseKinds.length - 1)) * 4);
      let actual: string | undefined;
      if (state === 'done' && !isR101 && i !== 15 && (i % 4 !== 1) && ((i + pi) % 2 === 0)) actual = addDays(planned ?? current, -1);
      const phase: any = { id: phaseId, requirementId: id, title: phaseTitle, kind, state, ...(planned ? { plannedDate: planned } : {}), ...(actual ? { actualDate: actual } : {}), tasks: [] };
      const taskCount = 1 + ((i + pi) % 2);
      for (let ti = 0; ti < taskCount; ti += 1) {
        const taskId = 'T-' + num + '-' + (pi + 1) + '-' + (ti + 1);
        let taskState: string;
        if (!active) taskState = 'done';
        else if (state === 'done') taskState = 'done';
        else if (state === 'current') taskState = ti === 0 ? 'active' : (i % 3 === 0 ? 'blocked' : 'planned');
        else if (state === 'next') taskState = 'ready';
        else if (state === 'later' || state === 'planned') taskState = i === 15 ? 'unknown' : 'planned';
        else taskState = 'unknown';
        if (i === 11 && ti === 1 && state === 'current') taskState = 'unknown';
        let taskPlanned: string | undefined = planned ? (ti === 0 ? planned : addDays(planned, 2)) : undefined;
        if (i === 15 && ti === 1) taskPlanned = undefined;
        let taskActual: string | undefined = undefined;
        if (taskState === 'done' && !isR101 && i !== 15 && (i % 4 !== 1) && actual && ti === 0) taskActual = actual;
        const ownerPool = i === 11 || i === 15 ? [] : [people[(i + pi + ti) % people.length].id, ...(ti === 0 && i % 3 === 0 ? [people[(i + pi + 3) % people.length].id] : [])];
        phase.tasks.push({
          id: taskId, phaseId, requirementId: id, title: phaseTitle + ' · ' + TASK_LABELS[ti], state: taskState,
          ...(taskPlanned ? { plannedDate: taskPlanned } : {}), ...(taskActual ? { actualDate: taskActual } : {}),
          ownerIds: [...new Set(ownerPool)], dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: []
        });
      }
      if (state === 'next' && planned && nextNode === null) nextNode = { id: phaseId, title: phaseTitle, plannedDate: planned, state: 'next' };
      phases.push(phase);
    }
    // Structured documents / evidence / agent activity / events per requirement.
    const doc1Id = 'DOC-' + num + '-1';
    documents.push({ id: doc1Id, title: title + ' · 需求说明', kind: 'brief', version: 'v1.' + ((i % 4) + 1), ...(i === 15 ? {} : { updatedAt: instant(original, -2, '08:30:00') }), links: [id] });
    let doc2Id: string | undefined;
    if (i % 3 === 0) {
      doc2Id = 'DOC-' + num + '-2';
      documents.push({ id: doc2Id, title: title + ' · 验证记录', kind: 'report', version: 'v0.' + (5 + (i % 4)), ...(i === 15 ? {} : { updatedAt: instant(current, -1, '11:10:00') }), links: [] });
    }
    for (let pi = 0; pi < phases.length; pi += 1) {
      for (let ti = 0; ti < phases[pi].tasks.length; ti += 1) {
        const task = phases[pi].tasks[ti];
        task.relatedDocumentIds = [doc1Id, ...(doc2Id && ti === 0 ? [doc2Id] : [])];
        if (doc2Id && ti === 0 && i % 3 === 0) documents[documents.length - 1].links.push(task.id);
        else if (doc2Id && ti === 0) {
          const doc2 = documents.find(doc => doc.id === doc2Id); if (doc2 && !doc2.links.includes(task.id)) doc2.links.push(task.id);
        }
        if (ti === 0 && pi > 0) {
          const priorTask = phases[pi - 1].tasks[0];
          task.dependsOn = [priorTask.id];
          if (i % 5 === 0 && pi > 1) task.dependsOn.push(phases[pi - 2].tasks[0].id);
          addEdge(task.id, priorTask.id, 'dependsOn', '依赖上一阶段交付');
        }
        for (const owner of task.ownerIds) addEdge(owner, task.id, 'owns', '负责交付任务');
      }
    }
    // Evidence: 1-2 per requirement (a few intentionally omit provenance/observedAt).
    const evCount = i % 5 === 0 ? 2 : 1;
    for (let k = 0; k < evCount; k += 1) {
      const chosenPhase = phases[Math.min(phases.length - 1, k === 0 ? 0 : phases.length - 1)];
      const chosenTask = chosenPhase.tasks[0];
      const evidenceId = 'EVD-' + num + '-' + (k + 1);
      const missing = i === 15 || (i === 11 && k === 1) || (i % 9 === 0 && k === 1);
      const observed = missing ? undefined : instant(chosenTask.plannedDate ?? original, -1, '09:00:00');
      const evidenceRecord: any = { id: evidenceId, requirementId: id, taskId: chosenTask.id, label: chosenPhase.title + ' · 合成证据 ' + (k + 1), ...(observed ? { observedAt: observed } : {}), ...(i % 7 === 0 ? {} : { source: i % 4 === 0 ? 'synthetic-ci' : 'worknerve-nextgen-synthetic', version: 1 }) };
      if (!missing) evidenceRecord.nodeId = chosenTask.id;
      evidence.push(evidenceRecord);
      chosenTask.evidenceIds.push(evidenceId);
      addEdge(evidenceId, chosenTask.id, 'supports', '支持任务证据');
    }
    // Agent activity about a real task/phase; some unknown status/time.
    const activityTask = phases[Math.min(phases.length - 1, 1)].tasks[0];
    const activityId = 'ACT-' + num + '-1';
    const missingAgent = i === 15 || i === 11;
    const agentStatus = i === 15 ? 'unknown' : i % 7 === 0 ? 'active' : i === 11 ? 'queued' : 'completed';
    const activity: any = {
      id: activityId, agentId: 'AGT-' + String((i % 4) + 1).padStart(2, '0'),
      agentName: ['规划观测 Agent', '依赖巡检 Agent', '证据校验 Agent', '组合摘要 Agent'][i % 4],
      activity: ['summarize', 'watch-dependencies', 'verify-evidence', 'observe'][i % 4], ...(missingAgent ? {} : { at: instant(current, -1, '12:30:00') }),
      requirementId: id, objectId: activityTask.id, status: agentStatus,
      summary: id + ' · ' + activityTask.title + ' 的合成 Agent 活动（不替代业务事实）。'
    };
    agentActivities.push(activity);
    activityTask.agentActivityIds.push(activityId);
    addEdge(activityId, activityTask.id, 'about', 'Agent 活动关联对象');
    addEdge(activityId, id, 'about', 'Agent 活动关联需求');
    // Events: real timeline records, some without an instant.
    const eventId = 'EVT-' + num + '-1';
    const missingEventAt = i === 15 || i === 11 || i % 8 === 0;
    events.push({
      id: eventId, type: rescheduled ? 'rescheduled' : active ? 'observed' : 'completed',
      ...(missingEventAt ? {} : { at: instant(rescheduled ? original : current, rescheduled ? 0 : -1, '10:00:00') }),
      label: rescheduled ? id + ' 计划发生改期' : active ? id + ' 进入当前观察' : id + ' 生命周期已完成',
      requirementId: id, objectId: phases[0].id, source: i % 5 === 0 ? 'synthetic-event-feed' : 'worknerve-nextgen-synthetic'
    });
    addEdge(eventId, phases[0].id, 'about', '事件关联阶段');
    addEdge(eventId, id, 'about', '事件关联需求');
    // Non-tree portfolio edges.
    addEdge(id, systemId, 'belongsTo', '需求归属系统');
    for (const phase of phases) {
      addEdge(id, phase.id, 'contains', '需求包含阶段');
      for (const task of phase.tasks) addEdge(phase.id, task.id, 'contains', '阶段包含任务');
    }
    addEdge(people[i % people.length].id, id, 'participatesIn', '参与需求');
    if (!isR101 && i > 0 && i % 3 === 0) addEdge(id, 'R-' + String(100 + i), 'relatedTo', '相邻组合需求关联');
    const req: any = {
      id, title, lifecycle: active ? 'active' : 'completed', coverage, limitations,
      originalPlan: original, currentPlan: current, scheduleCoverage, changes, nextNode, phases
    };
    requirements.push(req);
  }

  // System topology / ownership and person↔system links (network beyond the requirement tree).
  for (let s = 1; s < systems.length; s += 1) addEdge(systems[s].id, systems[s - 1].id, 'dependsOn', '系统依赖上游平台');
  for (let s = 0; s < systems.length; s += 1) {
    addEdge(systems[s].id, people[(s + 1) % people.length].id, 'supportedBy', '系统支持负责人');
    addEdge(people[(s + 2) % people.length].id, systems[s].id, 'operates', '系统运营负责人');
  }
  for (let p = 0; p < people.length; p += 1) addEdge(people[p].id, people[(p + 3) % people.length].id, 'collaboratesWith', '跨团队协作');

  let raw: any = {
    schema: 'worknerve.nextgen.source.v1', sourceRevision: revision, observedAt: observedBase,
    businessTimeZone: 'Asia/Singapore', requirements, people, documents, systems, events, evidence, agentActivities, edges
  };
  if (revision === 2) raw = applyRevisionTwo(raw);
  return raw as NextGenSourceSnapshot;
}

function applyRevisionTwo(raw: any): any {
  const next = JSON.parse(JSON.stringify(raw));
  next.sourceRevision = 2;
  next.observedAt = '2026-12-16T08:25:00Z';
  // Real business change 1: reschedule R-103 from 2026-12-28 -> 2026-12-30 with occurrence/basis.
  const r103 = next.requirements.find((r: any) => r.id === 'R-103');
  if (r103) {
    const prior = r103.currentPlan;
    r103.currentPlan = '2026-12-30';
    r103.changes.push({
      prior, next: '2026-12-30', occurredAt: '2026-12-16T08:15:00Z',
      basis: { id: 'SYN-NEXT-103-02', label: '合成组合源改期 R-103 到 2026-12-30', observedAt: '2026-12-16T08:15:05Z', source: 'worknerve-nextgen-synthetic', version: 2 }
    });
  }
  // Real business change 2: advance a real R-101 implementation task and attach sourced evidence/activity/event.
  const r101 = next.requirements.find((r: any) => r.id === 'R-101');
  const phase = r101?.phases.find((p: any) => p.state === 'current') ?? r101?.phases[1];
  const task = phase?.tasks[0];
  if (task) {
    task.state = 'done';
    task.actualDate = '2026-12-16';
    const evidenceId = 'EVD-REV2-R101-1';
    next.evidence.push({ id: evidenceId, requirementId: 'R-101', taskId: task.id, nodeId: task.id, label: 'Implementation 合成检查清单校验通过', observedAt: '2026-12-16T08:20:05Z', source: 'worknerve-nextgen-synthetic', version: 2 });
    task.evidenceIds.push(evidenceId);
    next.edges.push({ id: 'E-REV2-1', from: evidenceId, to: task.id, kind: 'supports', label: '支持任务证据' });
    const activityId = 'ACT-REV2-R101-1';
    next.agentActivities.push({ id: activityId, agentId: 'AGT-03', agentName: '证据校验 Agent', activity: 'verify-evidence', at: '2026-12-16T08:20:00Z', requirementId: 'R-101', objectId: task.id, status: 'completed', summary: 'R-101 Implementation 检查清单校验活动（由合成来源推进）。' });
    task.agentActivityIds.push(activityId);
    next.edges.push({ id: 'E-REV2-2', from: activityId, to: task.id, kind: 'about', label: 'Agent 活动关联对象' });
    next.edges.push({ id: 'E-REV2-3', from: activityId, to: 'R-101', kind: 'about', label: 'Agent 活动关联需求' });
    next.events.push({ id: 'EVT-REV2-R101-1', type: 'task-progress', at: '2026-12-16T08:20:00Z', label: 'R-101 Implementation 检查清单已完成', requirementId: 'R-101', objectId: task.id, source: 'worknerve-nextgen-synthetic' });
    next.edges.push({ id: 'E-REV2-4', from: 'EVT-REV2-R101-1', to: task.id, kind: 'about', label: '事件关联任务' });
    next.edges.push({ id: 'E-REV2-5', from: 'EVT-REV2-R101-1', to: 'R-101', kind: 'about', label: '事件关联需求' });
  }
  return next;
}
