// Built-in synthetic NextGen portfolio provider. Emits a raw structured source
// observation only; it never writes SQLite or builds final views. The trusted
// adapter/runtime validates and commits each revision.
import type { NextGenDocument, NextGenEvidence, NextGenSourceSnapshot } from '@worknerve/contracts/nextgen';
import {
  CURATED_TASK_WORKLOGS, syntheticAgentSummary, syntheticBriefText, syntheticReportInfo,
  syntheticSecondaryEvidenceLabel, syntheticTaskLabel, type PhaseKind
} from './nextgen-synthetic-catalog.ts';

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
function addDays(date: string, days: number): string {
  const ms = Date.parse(date + 'T00:00:00Z') + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}
function instant(date: string, dayOffset = 0, time = '09:00:00'): string {
  return addDays(date, dayOffset) + 'T' + time + 'Z';
}
function dateDiff(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
}
function localDate(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

export const builtinNextGenRevisions = [1, 2, 3, 4] as const;

/** Initial portfolio, schedule update, repair handoff and scoped retest. */
export function buildBuiltinNextGenRevision(revision: typeof builtinNextGenRevisions[number] = 1): NextGenSourceSnapshot {
  return buildPortfolio(revision, false);
}

// The independent two-page stream starts before either reschedule. Generate
// the same portfolio as of that morning, never relabel the later demo as past.
export function buildR101SourceBaseline(): NextGenSourceSnapshot {
  return buildPortfolio(1, true);
}

// The isolated publisher grants both readers the release case. Only Zhou
// may receive the design attachment. Cut links before the first persistence,
// so a historical, graph, document or session read sees the same scope.
export function cedarBaseline(member: 'zhou' | 'lin'): NextGenSourceSnapshot {
  return personalBaseline(member === 'zhou');
}

export function personalBaseline(design: boolean): NextGenSourceSnapshot {
  const all = buildR101SourceBaseline();
  const release = all.requirements.find(r => r.id === 'R-101')!;
  const phases = release.phases.map(p => ({ ...p, tasks: p.tasks.map(t => ({ ...t,
    relatedDocumentIds: t.relatedDocumentIds.filter(id => design || id !== 'DOC-101-DESIGN')
  })) }));
  const tasks = phases.flatMap(p => p.tasks);
  const documents = all.documents.filter(d => tasks.some(t => t.relatedDocumentIds.includes(d.id)));
  const people = all.people.filter(p => tasks.some(t => t.ownerIds.includes(p.id)));
  const systems = all.systems.filter(s => s.id === 'SYS-ATLAS');
  const events = all.events.filter(e => e.requirementId === release.id);
  const evidence = all.evidence.filter(e => e.requirementId === release.id);
  const agentActivities = all.agentActivities.filter(a => a.requirementId === release.id);
  const ids = new Set([release, ...phases, ...tasks, ...documents, ...people, ...systems, ...events,
    ...evidence, ...agentActivities].map(item => item.id));
  const edges = all.edges.filter(e => ids.has(e.from) && ids.has(e.to));
  return { ...all, requirements: [{ ...release, phases }], documents, people, systems, events, evidence, agentActivities, edges };
}

// The two sample publishers own these schedules. The reader never estimates
// a phase duration from task dates, neighboring milestones or workflow state.
const plannedDays: Record<string, number> = {
  discovery: 4, design: 4, implementation: 5, verification: 3, release: 1, operations: 4
};
function samplePhaseTimes(id: string, kind: string, due: string, completed?: string) {
  const days = (start: string, end: string) => ({ start, end });
  switch (id) {
    case 'PH-101-1': return { plannedWindow: days('2026-12-06', due), actualWindow: days('2026-12-07', due) };
    case 'PH-101-2': return { plannedWindow: days('2026-12-11', due), actualWindow: { start: '2026-12-11T09:00:00+08:00' } };
    case 'PH-101-3': return { plannedWindow: days('2026-12-18', due) };
    case 'PH-101-4': return { plannedWindow: days(due, due) };
    case 'PH-106-1': return { plannedWindow: days('2026-12-04', due), actualWindow: { start: '2026-12-15' } };
    // A due date only, a recorded two-hour window and an open start.
    case 'PH-108-1':
    case 'PH-109-3': return {};
    case 'PH-103-5': return { plannedWindow: days(due + 'T10:00:00+08:00', due + 'T12:00:00+08:00') };
    case 'PH-112-2': return { actualWindow: { start: '2026-12-11' } };
  }
  const duration = plannedDays[kind];
  return {
    plannedWindow: days(addDays(due, 1 - duration), due),
    ...(completed && { actualWindow: days(addDays(completed, 1 - duration), completed) })
  };
}

function buildPortfolio(revision: typeof builtinNextGenRevisions[number], receiving: boolean): NextGenSourceSnapshot {
  const requirements: any[] = [];
  const documents: any[] = [];
  const events: any[] = [];
  const evidence: any[] = [];
  const agentActivities: any[] = [];
  const edges: any[] = [];
  const people: any[] = PEOPLE.map(([id, name, role, title, team]) => ({ id, name, role, title, team }));
  const systems: any[] = SYSTEMS.map(([id, name, kind]) => ({ id, name, kind }));
  const observedBase = receiving ? '2026-12-15T01:00:00Z' : revision === 1 ? '2026-12-16T07:00:00Z' : '2026-12-16T08:25:00Z';
  // Every generated observation fact anchors to the earlier snapshot instant so
  // revision 2 advances only the real business changes it applies (R-103 and
  // R-101) and never rewrites unrelated samples. The local business day, not
  // the UTC date, decides when an observed instant counts as "today".
  const factObservation = receiving ? observedBase : '2026-12-16T07:00:00Z';
  const today = localDate(factObservation, 'Asia/Singapore');
  const yesterday = addDays(today, -1);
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
    const rescheduled = isR101 ? !receiving : i % 4 === 1 || i % 7 === 0;
    const current = isR101 ? (receiving ? original : '2026-12-26') : addDays(original, rescheduled ? 2 + (i % 3) * 2 : 0);
    const changes: any[] = [];
    if (isR101 && !receiving) {
      changes.push(
        { prior: '2026-12-18', next: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z', basis: { id: 'SYN-R101-2026-12-20', label: '合成需求源改期到 2026-12-20', observedAt: '2026-12-15T02:30:05Z', source: 'worknerve-synthetic-requirements', version: 7 } },
        { prior: '2026-12-20', next: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z', basis: { id: 'SYN-R101-2026-12-22', label: '合成需求源改期到 2026-12-22', observedAt: '2026-12-15T06:45:05Z', source: 'worknerve-synthetic-requirements', version: 8 } },
        { prior: '2026-12-22', next: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z', basis: { id: 'SYN-R101-2026-12-24', label: '合成需求源改期到 2026-12-24', observedAt: '2026-12-16T02:30:05Z', source: 'worknerve-synthetic-requirements', version: 9 } },
        { prior: '2026-12-24', next: '2026-12-26', occurredAt: '2026-12-16T06:45:00Z', basis: { id: 'SYN-R101-2026-12-26', label: '合成需求源改期到 2026-12-26', observedAt: '2026-12-16T06:45:05Z', source: 'worknerve-synthetic-requirements', version: 10 } }
      );
    } else if (rescheduled) {
      const firstNext = addDays(original, 2 + (i % 3));
      // A reschedule is an observed fact: it has to have happened before the
      // snapshot. Plans still ahead of the observation day were adjusted
      // earlier in their preparation window; R-115's second adjustment lands
      // the same evening as its first one because its original date is today.
      const firstDate = original <= today
        ? addDays(original, -1)
        : addDays(today, -(2 + (i % 5)));
      const secondCandidate = original <= today ? addDays(original, 1) : addDays(firstDate, 1);
      const secondDate = secondCandidate <= yesterday ? secondCandidate : firstDate;
      const firstBasis = i % 5 === 0 ? undefined : { id: 'SYN-' + num + '-R1', label: '合成组合源改期 ' + id + ' 到 ' + firstNext, observedAt: instant(firstDate, 0, '10:15:05'), source: 'worknerve-nextgen-synthetic', version: 1 };
      const first: any = { prior: original, next: firstNext };
      if (i % 6 !== 0) first.occurredAt = instant(firstDate, 0, '10:15:00');
      if (firstBasis) first.basis = firstBasis;
      changes.push(first);
      if (current !== firstNext) {
        changes.push({ prior: firstNext, next: current, occurredAt: instant(secondDate, 0, '14:20:00'), basis: { id: 'SYN-' + num + '-R2', label: '合成组合源再次改期 ' + id + ' 到 ' + current, observedAt: instant(secondDate, 0, '14:20:05'), source: 'worknerve-nextgen-synthetic', version: 2 } });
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
      const phase: any = { id: phaseId, requirementId: id, title: phaseTitle, kind, state, ...(planned ? { plannedDate: planned } : {}), tasks: [] };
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
        const ownerPool = i === 11 || i === 15 ? [] : [people[(i + pi + ti) % people.length].id, ...(ti === 0 && i % 3 === 0 ? [people[(i + pi + 3) % people.length].id] : [])];
        phase.tasks.push({
          id: taskId, phaseId, requirementId: id, title: phaseTitle + ' · ' + syntheticTaskLabel(id, kind as PhaseKind, ti), state: taskState,
          ...(taskPlanned ? { plannedDate: taskPlanned } : {}),
          ownerIds: [...new Set(ownerPool)], dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: []
        });
      }
      if (state === 'next' && planned && nextNode === null) nextNode = { id: phaseId, title: phaseTitle, plannedDate: planned, state: 'next' };
      phases.push(phase);
    }
    // Completion dates are observed facts and cannot postdate the local
    // observation day. A done stage whose planned date is still ahead is
    // treated as finished early; the completion timeline shifts as a whole so
    // phase order and spacing remain intact. Requirements that already end in
    // the past keep their original completion dates.
    if (!isR101 && i !== 15 && i % 4 !== 1) {
      const candidates = phases
        .map((phase, pi) => ({ phase, candidate: addDays(phase.plannedDate ?? current, -1) }))
        .filter(({ phase }, pi) => phase.state === 'done' && (i + pi) % 2 === 0);
      const latest = candidates.reduce((max, { candidate }) => candidate > max ? candidate : max, today);
      const overdue = latest > today ? dateDiff(today, latest) : 0;
      const shift = overdue > 0 ? overdue + 1 + (i % 3) : 0;
      for (const { phase, candidate } of candidates) {
        const actualDate = addDays(candidate, -shift);
        phase.actualDate = actualDate;
        if (phase.tasks[0]?.state === 'done') phase.tasks[0].actualDate = actualDate;
      }
    }
    for (const phase of phases) {
      if (phase.plannedDate && phase.state !== 'unknown')
        Object.assign(phase, samplePhaseTimes(phase.id, phase.kind, phase.plannedDate, phase.actualDate));
    }
    // Structured documents / evidence / agent activity / events per requirement.
    const doc1Id = 'DOC-' + num + '-1';
    const brief = i === 15 ? undefined : syntheticBriefText(id);
    // Briefs are dated in the past. A brief whose original plan is still ahead
    // is pulled back before the observation day; metadata-only briefs stagger
    // their revision day so the sample does not collapse to one timestamp.
    const briefDate = original > today ? (i < 6 ? today : addDays(today, -(i % 5))) : original;
    documents.push({ id: doc1Id, title: title + ' · 需求说明', kind: 'brief', version: 'v1.' + ((i % 4) + 1),
      ...(brief ? { text: brief } : {}),
      ...(i === 15 ? {} : { updatedAt: instant(briefDate, -2, '08:30:00') }), links: [id] });
    let doc2Id: string | undefined;
    if (i % 3 === 0) {
      doc2Id = 'DOC-' + num + '-2';
      // Verification records are last revised the day before the planned
      // close, or a few days before the observation when that close is ahead.
      const reportClose = addDays(current, -1);
      const reportDate = reportClose <= yesterday ? reportClose : addDays(today, -(1 + ((i / 3) % 5)));
      const reportTime = ['11:10:00', '10:25:00', '15:40:00', '09:50:00'][i % 4];
      const report = i === 15 ? undefined : syntheticReportInfo(id);
      documents.push({
        id: doc2Id,
        title: title + ' · ' + (report?.suffix ?? '验证记录'),
        kind: 'report',
        version: 'v0.' + (5 + (i % 4)),
        ...(report?.text ? { text: report.text } : {}),
        ...(i === 15 ? {} : { updatedAt: instant(reportDate, 0, reportTime) }),
        links: []
      });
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
    // The design is attached only to the upstream task. An implementation
    // view has to follow its dependency, not guess from the requirement ID.
    if (isR101) {
      const design = phases.find(p => p.kind === 'design').tasks[0];
      design.title = 'Design · 设计发布检查清单';
      phases[1].tasks[0].title = 'Implementation · 实现发布检查清单';
      phases[1].tasks[1].title = 'Implementation · 联调回退演练';
      const spec = {
        id: 'DOC-101-DESIGN', title: title + ' · 发布检查清单设计文档', kind: 'design', version: 'v1.2',
        updatedAt: '2026-12-10T07:40:00Z', links: [design.id],
        text: [
          '发布前，负责人需要知道还缺哪一项检查、谁来补齐，以及复核时从哪里找到依据。',
          '每个候选版本生成一份清单，按构建、配置、回退演练分组。每项记录检查人、结果和证据。缺少依据时保留“待核实”，不计入通过数。',
          '同一版本重复提交只更新对应的检查项。切换候选版本后保留上版记录，新版重新核验。',
          '进入验证阶段前汇总未通过项。检查完成和发布决定分开记录，复核人可以从每一项回到原始证据。'
        ].join('\n\n')
      };
      documents.push(spec);
      design.relatedDocumentIds.push(spec.id);
    }
    // Evidence: 1-2 per requirement (a few intentionally omit provenance/observedAt).
    const evCount = i % 5 === 0 ? 2 : 1;
    for (let k = 0; k < evCount; k += 1) {
      const chosenPhase = phases[Math.min(phases.length - 1, k === 0 ? 0 : phases.length - 1)];
      const chosenTask = chosenPhase.tasks[0];
      const evidenceId = 'EVD-' + num + '-' + (k + 1);
      const missing = i === 15 || (i === 11 && k === 1) || (i % 9 === 0 && k === 1);
      // Evidence is observed before the snapshot: either the day before the
      // task's planned date when that already lies in the past, or a recent
      // past day for work whose planned date is still ahead.
      let observed: string | undefined;
      if (!missing) {
        const plannedObservation = addDays(chosenTask.plannedDate ?? original, -1);
        if (plannedObservation <= yesterday) observed = instant(plannedObservation, 0, '09:00:00');
        else {
          const lag = 1 + ((i + k) % 3);
          observed = instant(addDays(today, -lag), 0, ['09:00:00', '09:20:00', '10:05:00'][(i + k) % 3]);
        }
      }
      const evLabel = k === 1
        ? syntheticSecondaryEvidenceLabel(id, chosenPhase.title + ' · 合成证据 ' + (k + 1))
        : chosenPhase.title + ' · 合成证据 ' + (k + 1);
      const evidenceRecord: any = { id: evidenceId, requirementId: id, taskId: chosenTask.id, label: evLabel, ...(observed ? { observedAt: observed } : {}), ...(i % 7 === 0 ? {} : { source: i % 4 === 0 ? 'synthetic-ci' : 'worknerve-nextgen-synthetic', version: 1 }) };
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
    // Agent activity is observed before the snapshot: the day before the
    // planned close when that is already past, otherwise a recent past day.
    let activityAt: string | undefined;
    if (!missingAgent) {
      const plannedActivity = addDays(current, -1);
      if (plannedActivity <= yesterday) activityAt = instant(plannedActivity, 0, '12:30:00');
      else {
        const lag = 1 + (i % 4);
        activityAt = instant(addDays(today, -lag), 0, ['12:30:00', '10:15:00', '15:05:00', '09:40:00'][i % 4]);
      }
    }
    const activity: any = {
      id: activityId, agentId: 'AGT-' + String((i % 4) + 1).padStart(2, '0'),
      agentName: ['规划观测 Agent', '依赖巡检 Agent', '证据校验 Agent', '组合摘要 Agent'][i % 4],
      activity: ['summarize', 'watch-dependencies', 'verify-evidence', 'observe'][i % 4], ...(activityAt ? { at: activityAt } : {}),
      requirementId: id, objectId: activityTask.id, status: agentStatus,
      summary: syntheticAgentSummary(id, id + ' · ' + activityTask.title + ' 的观察摘要（仅供参考，不替代业务事实）。')
    };
    if (isR101 && !receiving) {
      activity.status = 'completed';
      activity.at = '2026-12-16T04:00:00Z';
      activity.summary = '发布检查清单的实现需要对照设计文档核对三组检查项。回退演练仍在等待联调。';
    }
    agentActivities.push(activity);
    activityTask.agentActivityIds.push(activityId);
    addEdge(activityId, activityTask.id, 'about', 'Agent 活动关联对象');
    addEdge(activityId, id, 'about', 'Agent 活动关联需求');
    // Events: real timeline records, some without an instant.
    const eventId = 'EVT-' + num + '-1';
    const missingEventAt = i === 15 || i === 11 || i % 8 === 0;
    // Events without a deliberately missing instant are anchored to when the
    // reschedule or observation actually happened, never after the snapshot.
    let eventAt: string | undefined;
    if (!missingEventAt) {
      if (rescheduled) {
        if (original <= yesterday) eventAt = instant(original, 0, '10:00:00');
        else {
          const firstChangeDate = original <= today ? addDays(original, -1) : addDays(today, -(2 + (i % 5)));
          eventAt = instant(firstChangeDate, 0, '10:30:00');
        }
      } else {
        const observedDay = addDays(current, -1);
        if (observedDay <= yesterday) eventAt = instant(observedDay, 0, '10:00:00');
        else {
          const lag = 1 + (i % 4);
          eventAt = instant(addDays(today, -lag), 0, ['10:00:00', '10:35:00', '14:10:00', '09:25:00'][i % 4]);
        }
      }
    }
    events.push({
      id: eventId, type: rescheduled ? 'rescheduled' : active ? 'observed' : 'completed',
      ...(eventAt ? { at: eventAt } : {}),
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

  const releaseDesign = documents.find(d => d.id === 'DOC-101-DESIGN');
  if (releaseDesign) {
    addEdge(releaseDesign.id, releaseDesign.links[0], 'about', '设计文档关联任务');
    addEdge(agentActivities[0].id, releaseDesign.id, 'about', '规划摘要引用的设计文档');
  }

  let raw: NextGenSourceSnapshot = {
    schema: 'worknerve.nextgen.source.v1', sourceRevision: revision, observedAt: observedBase,
    businessTimeZone: 'Asia/Singapore',
    requirements, people, documents, systems, events, evidence, agentActivities, edges
  };
  if (receiving) return raw;

  // Two levels of work in the sample: development handoffs and parallel
  // test tracks. A completed test run carries a separate result event.
  const develop = requirements[0].phases[1];
  const migration = requirements[3];
  const verify = migration.phases[3];
  for (const [index, p] of migration.phases.entries()) {
    p.state = ['done', 'done', 'done', 'current', 'next', 'later'][index];
    p.plannedDate = ['2026-12-03', '2026-12-07', '2026-12-12', '2026-12-16', '2026-12-17', '2026-12-17'][index];
    const start = ['2026-12-01', '2026-12-04', '2026-12-08', '2026-12-13', '2026-12-17'][index];
    // Operations has a handoff milestone only. It shares its date with
    // the one-day release decision, but has no known duration.
    if (start) p.plannedWindow = { start, end: p.plannedDate };
    else delete p.plannedWindow;
    if (index < 3) p.actualWindow = { start, end: p.plannedDate };
    if (index === 3) p.actualWindow = { start: '2026-12-13T09:00:00+08:00' };
    for (const task of p.tasks) {
      task.state = index < 3 ? 'done' : index === 3 ? 'active' : index === 4 ? 'ready' : 'planned';
      task.plannedDate = p.plannedDate;
      if (index < 3) task.actualDate = p.plannedDate;
    }
  }
  const release = migration.phases[4];
  migration.nextNode = { id: release.id, title: release.title, plannedDate: release.plannedDate, state: 'next' };
  const addWork = (phase: any, label: string, state: string, date: string, owner: string) => {
    const id = 'T-' + phase.id.slice(3) + '-' + (phase.tasks.length + 1);
    const task = { id, title: phase.title + ' · ' + label, phaseId: phase.id, requirementId: phase.requirementId,
      state, plannedDate: date, ...(state === 'done' ? { actualDate: date } : {}),
      ownerIds: [owner], dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: [] };
    phase.tasks.push(task);
    addEdge(phase.id, id, 'contains');
    addEdge(owner, id, 'owns');
    return task;
  };
  addWork(develop, '接口契约确认', 'done', '2026-12-15', 'P-ZHOU');
  addWork(develop, '代码评审', 'planned', '2026-12-19', 'P-WANG');
  const implementation = migration.phases[2];
  implementation.title = '迁移开发';
  implementation.tasks[0].title = '迁移开发 · 后端 · 增量迁移';
  implementation.tasks[1].title = '迁移开发 · 前端 · 批次控制台';
  addWork(implementation, '数据 · 回执映射', 'done', '2026-12-11', 'P-XU');
  addWork(implementation, '集成 · 回退脚本', 'done', '2026-12-12', 'P-CHEN');
  verify.title = '迁移测试';
  verify.tasks[0].title = verify.title + ' · 全量回归';
  addWork(verify, '异常回退演练', 'blocked', '2026-12-16', 'P-CHEN');
  const smoke = addWork(verify, '冒烟测试', 'done', '2026-12-15', 'P-ZHAO');
  const reconcile = addWork(verify, '数据一致性检查', 'done', '2026-12-16', 'P-XU');
  // A release decision depends on every actual verification item, not only
  // the first one. The review step then follows that decision.
  const releaseDecision = release.tasks[0];
  for (const tested of verify.tasks) {
    if (!releaseDecision.dependsOn.includes(tested.id)) {
      releaseDecision.dependsOn.push(tested.id);
      addEdge(releaseDecision.id, tested.id, 'dependsOn', '发布决策依赖测试结果');
    }
  }
  const releaseReview = release.tasks[1];
  if (releaseReview && !releaseReview.dependsOn.includes(releaseDecision.id)) {
    releaseReview.dependsOn.push(releaseDecision.id);
    addEdge(releaseReview.id, releaseDecision.id, 'dependsOn', '发布复核依赖发布决策');
  }
  // The runbook's rollback and on-call confirmation is its own release step,
  // blocked by the unfinished rollback rehearsal; review waits for it too.
  const rollbackCheck = addWork(release, '确认回滚与值班安排', 'blocked', '2026-12-17', 'P-CHEN');
  (rollbackCheck.dependsOn as string[]).push('T-104-4-2');
  addEdge(rollbackCheck.id, 'T-104-4-2', 'dependsOn', '回滚与值班确认依赖回退演练');
  if (releaseReview && !releaseReview.dependsOn.includes(rollbackCheck.id)) {
    releaseReview.dependsOn.push(rollbackCheck.id);
    addEdge(releaseReview.id, rollbackCheck.id, 'dependsOn', '发布复核依赖回滚与值班确认');
  }
  const operationsTask = migration.phases[5]?.tasks[0];
  if (operationsTask && releaseReview && !operationsTask.dependsOn.includes(releaseReview.id)) {
    operationsTask.dependsOn.push(releaseReview.id);
    addEdge(operationsTask.id, releaseReview.id, 'dependsOn', '运行与复盘依赖发布复核');
  }
  for (const phase of [implementation, verify]) {
    phase.tasks.forEach((task: any, i: number) => {
      const id = 'START-' + task.id;
      const date = (phase === implementation ? ['08','09','08','10'] : ['13','14','13','14'])[i];
      events.push({ id, type: 'task-started', at: '2026-12-' + date + 'T04:00:00Z',
        label: task.title + ' 开始', requirementId: migration.id, objectId: task.id, source: 'synthetic-worklog' });
      addEdge(id, task.id, 'about');
      if (phase === verify) {
        const source = implementation.tasks[[0,3,1,2][i]];
        if (!task.dependsOn.includes(source.id)) {
          task.dependsOn.push(source.id);
          addEdge(task.id, source.id, 'dependsOn');
        }
      }
    });
  }
  // Personal responsibility can be real without a promised date. 周岚 owns an
  // open follow-up in R-106; the source deliberately omits planned/actual
  // dates, so every view must keep it reachable as "日期未知/尚未排期".
  const regional = requirements.find((r: any) => r.id === 'R-106');
  const regionalPhase = regional?.phases.find((p: any) => p.id === 'PH-106-1') ?? regional?.phases[0];
  if (regional && regionalPhase && !regionalPhase.tasks.some((t: any) => t.id === 'T-106-1-3')) {
    const id = 'T-106-1-3';
    regionalPhase.tasks.push({
      id, title: regionalPhase.title + ' · 补齐区域验收清单', phaseId: regionalPhase.id, requirementId: regional.id,
      state: 'ready', ownerIds: ['P-ZHOU'], dependsOn: [],
      relatedDocumentIds: [...(regionalPhase.tasks[0]?.relatedDocumentIds ?? [])], evidenceIds: [], agentActivityIds: []
    });
    addEdge(regionalPhase.id, id, 'contains');
    addEdge('P-ZHOU', id, 'owns');
  }
  for (const [task, outcome, at, label, environment, version] of [
    [smoke, 'failed', '2026-12-15T02:30:00Z', '首次冒烟未通过，迁移服务连接中断', 'preview', 'v1.4.0'],
    [smoke, 'passed', '2026-12-15T06:10:00Z', '冒烟测试通过，迁移服务可读写', 'preview', 'v1.4.0'],
    [reconcile, 'failed', '2026-12-16T03:20:00Z', '数据一致性检查未通过，3 条回执缺失', 'staging', 'migration-2026.12.16']
  ] as const) {
    const id = 'CHECK-' + task.id + '-' + outcome;
    events.push({ id, type: 'test-' + outcome, at, label, requirementId: migration.id, objectId: task.id, source: 'synthetic-ci', environment, version });
    addEdge(id, task.id, 'about', label);
  }

  // Store each run and repair as a distinct source observation. Repair
  // reports do not change execution state, supersede a check or imply a pass.
  for (const [task, type, at, label, source] of [
    [smoke, 'repair', '2026-12-15T04:40:00Z', '恢复迁移服务连接，重新建立读写会话', 'synthetic-worklog'],
    [reconcile, 'test-failed', '2026-12-14T07:10:00Z', '首轮核对，128 条回执缺失', 'synthetic-ci'],
    [reconcile, 'repair', '2026-12-14T09:45:00Z', '补录遗漏的迁移批次，重新生成回执索引', 'synthetic-worklog'],
    [reconcile, 'test-failed', '2026-12-15T02:05:00Z', '批次复测，12 条回执缺失', 'synthetic-ci'],
    [reconcile, 'repair', '2026-12-15T07:30:00Z', '修正空白字符的映射规则，重放未匹配记录', 'synthetic-worklog'],
    [verify.tasks[1], 'blocked', '2026-12-14T06:35:00Z', '回退环境缺少全量快照，等待重新备份', 'synthetic-worklog'],
    [implementation.tasks[0], 'checkpoint', '2026-12-10T01:40:00Z', '完成分批迁移与断点续传验证', 'synthetic-worklog'],
    [implementation.tasks[1], 'checkpoint', '2026-12-11T06:30:00Z', '批次暂停与恢复联调通过', 'synthetic-worklog'],
    [implementation.tasks[2], 'checkpoint', '2026-12-09T07:20:00Z', '完成联合业务键去重规则评审', 'synthetic-worklog'],
    [implementation.tasks[3], 'checkpoint', '2026-12-11T02:00:00Z', '在样本批次验证回退脚本', 'synthetic-worklog']
  ] as const) {
    const id = type.toUpperCase() + '-' + task.id + '-' + at.slice(0, 10);
    events.push({ id, type, at, label, requirementId: migration.id, objectId: task.id, source,
      ...(type === 'test-failed' && task === reconcile ? { environment: 'staging', version: 'migration-' + at.slice(0, 10).replaceAll('-', '.') } : {}) });
    addEdge(id, task.id, 'about', label);
  }
  const rollbackBlockId = 'BLOCKED-' + rollbackCheck.id + '-2026-12-16';
  events.push({ id: rollbackBlockId, type: 'blocked', at: '2026-12-16T06:00:00Z',
    label: '等待异常回退演练完成快照恢复与验证', requirementId: migration.id, objectId: rollbackCheck.id,
    source: 'synthetic-worklog' });
  addEdge(rollbackBlockId, rollbackCheck.id, 'about', '回滚与值班确认受阻原因');

  // R-104 design basis: the failed consistency test item depends on the
  // receipt-mapping development task, which owns the design document. The
  // document was revised before that task finished (2026-12-11) and before
  // both observation instants, so it is readable evidence rather than a plan.
  // An Agent may analyze the failures and propose a hypothesis, but its
  // completed run is advisory: it does not pass the test, repair data or
  // change task state, and the hypothesis still needs human confirmation.
  const failureAnalysis: any = {
    id: 'ACT-104-2', agentId: 'AGT-03', agentName: '证据校验 Agent', activity: 'analyze-failures',
    at: '2026-12-16T04:10:00Z', requirementId: migration.id, objectId: reconcile.id, status: 'pending-confirmation',
    summary: '对照三轮失败的 128→12→3 条回执缺失与回执映射设计，空白字符未进入联合业务键是待验证的根因假设；分析只供研发核实，不改变测试结论或任务状态，需人工确认后再决定下一次修复。'
  };
  agentActivities.push(failureAnalysis);
  (reconcile.agentActivityIds as string[]).push(failureAnalysis.id);
  addEdge(failureAnalysis.id, reconcile.id, 'about', 'Agent 失败分析关联测试项');
  addEdge(failureAnalysis.id, migration.id, 'about', 'Agent 失败分析关联需求');
  const mappingTask = implementation.tasks.find((task: any) => task.id === 'T-104-3-3');
  if (mappingTask) {
    const designId = 'DOC-104-DESIGN';
    const migrationDesign = {
      id: designId, title: migration.title + ' · 回执映射与一致性检查设计文档', kind: 'design', version: 'v1.3',
      updatedAt: '2026-12-10T09:20:00Z', links: [mappingTask.id],
      text: [
        '本设计面向客户数据迁移演练中的回执数据链路，规定回执从源系统迁移到目标系统时的匹配口径、去重规则、一致性判定与失败复测方式。迁移批次、客户数量与关键字段的核对记录沿用需求说明的约定；本文只补充回执映射和一致性检查的实现依据。',
        '回执映射：每条回执以“支付流水号 + 回执编号”作为联合业务键。迁移时先在源端按该业务键建立回执索引，再逐条写入目标端；目标端已有同一业务键且金额、币种、回执状态与回执时间一致的记录视为已迁移，不再重复插入。缺少支付流水号或回执编号的回执不参与自动匹配，单独列入“无法映射”清单并保留原始批次号，交由数据治理分析师确认。',
        '重复回执处理：同一支付流水号下重复出现的同一回执编号只计一次，以回执时间最早的一条为准。若重复记录之间的金额、币种或状态不一致，则不自行合并，标记为“回执冲突”，在批次核对记录中保留全部原始条目，待确认后再决定采用哪一条。源端与目标端分别去重后再比较数量，避免把重复回执误判为缺失或多余。',
        '一致性检查：数据一致性检查按迁移批次对比源端与目标端去重后的回执集合。源端存在、目标端无法按“支付流水号 + 回执编号”匹配到的有效回执，判定为“缺失回执”；目标端多出的回执判定为“多余回执”；业务键匹配但关键字段不一致的判定为“字段不一致”。每次检查都要记录缺失、多余、不一致的回执数量及对应业务键，并保留本次运行的结果事件，供复核时逐条追溯。',
        '失败判定与复测：缺失回执、多余回执或字段不一致任一数量不为零时，本次数据一致性检查即判定为未通过，不因其他批次通过而放行。未通过后先按失败清单区分源端漏迁、映射规则遗漏和目标端写入失败三类原因；修复后只重跑受影响批次的一致性检查，补录或重放的回执必须重新经过映射与去重，再纳入下一轮核对。历史失败记录不会被覆盖，复测通过后以最新一次运行结果作为该测试项的结论。'
      ].join('\n\n')
    };
    documents.push(migrationDesign);
    mappingTask.relatedDocumentIds.push(designId);
    addEdge(designId, mappingTask.id, 'about', '设计文档关联任务');
  }
  // Release decision has its own readable checklist and rollback runbook.
  // It states required conditions and steps, never asserting that they are met.
  const releaseDecisionTask = release.tasks.find((t: any) => t.id === 'T-104-5-1');
  const releaseReviewTask = release.tasks.find((t: any) => t.id === 'T-104-5-2');
  const releaseRollbackTask = release.tasks.find((t: any) => t.id === 'T-104-5-3');
  if (releaseDecisionTask) {
    const releaseDocId = 'DOC-104-RELEASE';
    const releaseDoc = {
      id: releaseDocId, title: migration.title + ' · 发布就绪检查单与回滚清单', kind: 'report', version: 'v0.4',
      updatedAt: '2026-12-16T05:30:00Z', links: [releaseDecisionTask.id, ...(releaseReviewTask ? [releaseReviewTask.id] : []),
        ...(releaseRollbackTask ? [releaseRollbackTask.id] : [])],
      text: [
        '本检查单用于 R-104 的发布决策与发布复核，规定进入发布前必须核实的条件与回滚步骤。它记录要求与操作顺序，不代表任何条件已经自动满足；是否满足以观察到的验证结果、证据和正式发布决定为准。',
        '进入发布前应逐项核实：① 迁移测试的全量回归已完成并取得通过结果；② 异常回退演练在具备全量快照的环境中重新执行并取得通过证据；③ 冒烟测试通过；④ 数据一致性检查针对最新环境版本复测通过，历史失败、修复与来源记录保留；⑤ 发布窗口、值班人、业务确认与回滚责任人均已确认。',
        '异常回滚步骤：暂停新的迁移批次并记录断点；核对全量快照完整性后恢复目标库；按“支付流水号 + 回执编号”的联合业务键重建回执索引，重放未匹配记录并保留原始批次号；重新核对可读写与一致性结果，保留本轮操作、环境和版本证据；确认恢复后再重新开放迁移。',
        '责任与证据：陈拓负责回退演练与快照准备，何川与陈拓梳理发布输入，林晓负责发布复核；测试结论来自各环境与版本的观察结果。Agent 的总结、根因假设或“已完成”状态仅作辅助，不替代测试通过、人工确认或正式发布决定。'
      ].join('\n\n')
    };
    documents.push(releaseDoc);
    (releaseDecisionTask.relatedDocumentIds as string[]).push(releaseDocId);
    if (releaseReviewTask) (releaseReviewTask.relatedDocumentIds as string[]).push(releaseDocId);
    if (releaseRollbackTask) (releaseRollbackTask.relatedDocumentIds as string[]).push(releaseDocId);
    addEdge(releaseDocId, releaseDecisionTask.id, 'about', '发布检查单关联发布决策');
    if (releaseReviewTask) addEdge(releaseDocId, releaseReviewTask.id, 'about', '发布检查单关联发布复核');
    if (releaseRollbackTask) addEdge(releaseDocId, releaseRollbackTask.id, 'about', '发布检查单关联回滚与值班确认');
  }
  // A second pending-confirmation advisory lives on 周岚's own open work:
  // personal work can show “there is an AI suggestion awaiting you” without
  // counting it as a task, a formal plan, or a completed result.
  const releaseTask = requirements.find((r: any) => r.id === 'R-101')?.phases
    .find((p: any) => p.id === 'PH-101-2')?.tasks.find((t: any) => t.id === 'T-101-2-1');
  // Give the release-preparation design stage a second, parallel review
  // branch producing the same design document, rather than one generic card.
  const releaseDesignPhase = requirements.find((r: any) => r.id === 'R-101')?.phases.find((p: any) => p.id === 'PH-101-1');
  if (releaseDesignPhase && !releaseDesignPhase.tasks.some((t: any) => t.id === 'T-101-1-2')) {
    const reviewTask: any = {
      id: 'T-101-1-2', title: 'Design · 评审回退演练分组', phaseId: 'PH-101-1', requirementId: 'R-101',
      state: 'done', plannedDate: '2026-12-10', actualDate: '2026-12-10', ownerIds: ['P-CHEN'], dependsOn: [],
      relatedDocumentIds: ['DOC-101-DESIGN'], evidenceIds: [], agentActivityIds: []
    };
    releaseDesignPhase.tasks.push(reviewTask);
    addEdge(releaseDesignPhase.id, reviewTask.id, 'contains');
    addEdge('P-CHEN', reviewTask.id, 'owns');
    addEdge('DOC-101-DESIGN', reviewTask.id, 'about', '设计文档关联回退演练分组评审');
  }
  if (releaseTask) {
    const pendingPlan: any = {
      id: 'ACT-101-2', agentId: 'AGT-01', agentName: '规划观测 Agent', activity: 'suggest-plan',
      at: '2026-12-16T05:00:00Z', requirementId: 'R-101', objectId: releaseTask.id, status: 'pending-confirmation',
      summary: '建议把回退演练拆为“快照备份完成”与“回滚脚本验证”两个检查点，供周岚确认；这只是规划建议，不改变现有任务、依赖、负责人或计划日期。'
    };
    agentActivities.push(pendingPlan);
    (releaseTask.agentActivityIds as string[]).push(pendingPlan.id);
    addEdge(pendingPlan.id, releaseTask.id, 'about', 'Agent 规划建议关联任务');
    addEdge(pendingPlan.id, 'R-101', 'about', 'Agent 规划建议关联需求');
  }

  // Explicit work logs for the shared calendar. Date-only commitments and
  // timed completions stay distinct in every revision of the exercise.
  const samples = [
    ['T-101-2-2', '11T01:00'],
    ['T-106-1-1', '15T02:00'],
    ['T-108-2-1', '14T01:30'],
    ['T-108-1-2', '15T02:00', '15T04:00'],
    ['T-101-2-3', '15T01:00']
  ];
  for (const [taskId, began, finished] of samples) {
    const task = requirements.flatMap((r: any) => r.phases).flatMap((p: any) => p.tasks)
      .find((t: any) => t.id === taskId);
    if (!task) continue;
    for (const [type, stamp, label] of [['task-started', began, '开始'], ['completed', finished, '完成']]) {
      if (!stamp) continue;
      const id = 'LOG-' + type + '-' + taskId;
      events.push({ id, type, at: '2026-12-' + stamp + ':00Z', label: task.title + ' ' + label,
        requirementId: task.requirementId, objectId: task.id, source: 'synthetic-worklog' });
      addEdge(id, task.id, 'about');
    }
  }

  // Curated chronological worklogs for representative portfolio tasks.
  // Anchored strictly <= 2026-12-13 (prior week) so observation-week event
  // counts (week 2026-12-14) and snapshot chronology remain exact.
  const worklogCeiling = '2026-12-13';
  const obsMs = Math.min(Date.parse(factObservation), Date.parse('2026-12-13T15:59:59Z'));
  for (const [taskId, entries] of Object.entries(CURATED_TASK_WORKLOGS)) {
    const task = requirements.flatMap((r: any) => r.phases).flatMap((p: any) => p.tasks)
      .find((t: any) => t.id === taskId);
    if (!task) continue;
    const anchor = task.actualDate ?? task.plannedDate;
    if (!anchor) continue;
    const baseDay = anchor <= worklogCeiling ? anchor : worklogCeiling;
    entries.forEach((entry, idx) => {
      const at = instant(baseDay, entry.dayOffset, entry.time);
      if (Date.parse(at) > obsMs) return;
      const id = 'WORKLOG-' + taskId + '-' + (idx + 1);
      events.push({
        id,
        type: entry.type,
        at,
        label: entry.label,
        requirementId: task.requirementId,
        objectId: task.id,
        source: 'synthetic-worklog'
      });
      addEdge(id, task.id, 'about', entry.label);
    });
  }

  // The demo source identifies what the analyst examined at 12:10.
  // Later work is recorded against the task and is not part of this input.
  for (const id of ['TEST-FAILED-T-104-4-4-2026-12-14', 'TEST-FAILED-T-104-4-4-2026-12-15',
    'CHECK-T-104-4-4-failed', 'DOC-104-DESIGN']) {
    addEdge(failureAnalysis.id, id, 'about', '失败分析引用的记录');
  }

  if (revision >= 2) raw = applyRevisionTwo(raw);
  if (revision === 3 || revision === 4) return applyMigrationRetest(raw, revision);
  return raw as NextGenSourceSnapshot;
}

function applyRevisionTwo(raw: any): any {
  const next = JSON.parse(JSON.stringify(raw));
  next.sourceRevision = 2;
  next.observedAt = '2026-12-16T08:25:00Z';
  // Real business change 1: reschedule R-103 from 2026-12-14 -> 2026-12-30 with occurrence/basis.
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
  // The provider keeps both readable versions with explicit version identity.
  // A reader who already opened v1.2 must not be silently switched to v1.3.
  const design = next.documents.find((d: NextGenDocument) => d.id === 'DOC-101-DESIGN');
  const authoring = r101?.phases.flatMap((p: any) => p.tasks).find((t: any) => t.id === design?.links[0]);
  if (design && authoring) {
    const id = 'DOC-101-DESIGN-R3';
    next.documents.push({ ...design, id, version: 'v1.3', updatedAt: '2026-12-16T08:18:00Z',
      text: '本次修订补充了回退演练的证据要求。进入复核前需附最近一次快照编号和恢复校验结果。清单通过不代表发布已批准。\n\n' + design.text });
    authoring.relatedDocumentIds.push(id);
    next.edges.push({ id: 'E-101-DESIGN-R3', from: id, to: design.id, kind: 'supersedes', label: '发布检查清单设计修订' });
    next.edges.push({ id: 'E-101-DESIGN-TASK', from: id, to: authoring.id, kind: 'about', label: '发布清单设计交付物' });
  }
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
    next.edges.push({ id: 'E-REV2-PROOF', from: evidenceId, to: activityId, kind: 'supports', label: '检查清单校验记录' });
    next.events.push({ id: 'EVT-REV2-R101-1', type: 'task-progress', taskStateAtEvent: 'done', at: '2026-12-16T08:20:00Z', label: 'R-101 Implementation 检查清单已完成', requirementId: 'R-101', objectId: task.id, source: 'worknerve-nextgen-synthetic' });
    next.edges.push({ id: 'E-REV2-4', from: 'EVT-REV2-R101-1', to: task.id, kind: 'about', label: '事件关联任务' });
    next.edges.push({ id: 'E-REV2-5', from: 'EVT-REV2-R101-1', to: 'R-101', kind: 'about', label: '事件关联需求' });
  }
  return next;
}

// Another observation adds work to the same development and test objects.
// A repair handoff never changes a test result. Only the fourth CI run
// supplies a new conclusion for its own environment and migration version.
function applyMigrationRetest(base: NextGenSourceSnapshot, revision: 3 | 4): NextGenSourceSnapshot {
  const requirementId = 'R-104';
  const mapping = 'T-104-3-3', check = 'T-104-4-4';
  const failed = 'CHECK-T-104-4-4-failed';
  const selfCheck = 'SELF-CHECK-T-104-3-3-2026-12-16';
  const review = 'REVIEW-T-104-3-3-2026-12-16';
  const change = 'DOC-104-MAPPING-CHANGE';
  const delivery = 'DELIVERY-T-104-3-3-2026-12-16';
  const repair = 'REPAIR-T-104-4-4-2026-12-16';
  const passed = 'CHECK-T-104-4-4-passed';
  const scope = { requirementId, environment: 'staging', version: 'migration-2026.12.16' };
  const events = [...base.events], edges = [...base.edges];
  const documents: NextGenDocument[] = [], evidence: NextGenEvidence[] = [];
  const link = (from: string, to: string, kind: string, label: string) => {
    edges.push({ id: 'E-104-' + from + '-' + to, from, to, kind, label });
  };

  events.push(
    { ...scope, id: selfCheck, objectId: mapping, type: 'checkpoint', source: 'synthetic-worklog',
      at: '2026-12-16T08:31:00Z', label: '许澄自测重放清单，6 条样本中选出 3 条，重复执行未新增写入' },
    { ...scope, id: review, objectId: mapping, type: 'checkpoint', source: 'synthetic-worklog',
      at: '2026-12-16T08:38:00Z', label: '赵清独立复核，3 个联合键与第三轮缺失清单逐项一致' },
    { ...scope, id: delivery, objectId: mapping, type: 'checkpoint', source: 'synthetic-worklog',
      at: '2026-12-16T08:42:00Z', label: '许澄完成 M-17 批次的 3 条回执重放，交付映射修复记录' },
    { ...scope, id: repair, objectId: check, type: 'repair', source: 'synthetic-worklog',
      at: '2026-12-16T08:47:00Z', label: '已收到 M-17 批次的 3 条回执重放记录，等待一致性复测' }
  );
  documents.push({
    id: 'DOC-104-REPAIR', title: 'M-17 批次 · 回执映射修复记录', kind: 'report', version: 'v1.0',
    updatedAt: '2026-12-16T08:42:00Z', links: [mapping, check],
    text: [
      '12 月 16 日 11:20，staging 的 migration-2026.12.16 第三轮核对发现 M-17 批次少了 3 条回执。许澄按《回执映射与一致性检查设计文档》v1.3 逐条比对支付流水号和回执编号。',
      '3 条记录均在源端，目标端没有匹配的联合业务键。许澄保留原批次号，按设计重新建立索引，只重放这 3 条记录，跳过已有的匹配项。16:42，工作日志记录了 3 条写入回执。Agent 提出的空白字符假设仍待核实。',
      '接下来由数据一致性检查复测同一环境、同一版本的 M-17 批次。分别核对缺失、多余和字段不一致的数量。写入回执仅证明本次重放已执行，测试结论以独立的运行记录为准。'
    ].join('\n\n')
  });
  evidence.push({ id: 'EVD-104-REPAIR', requirementId, taskId: mapping, label: 'M-17 · 3 条回执重放交付记录',
    observedAt: '2026-12-16T08:42:05Z', source: 'synthetic-worklog', version: 3 });
  link(delivery, mapping, 'about', '回执映射修复交付');
  link(repair, check, 'about', '测试项收到修复记录');
  link(repair, failed, 'relatedTo', '针对第三轮缺失的 3 条回执');
  link(repair, delivery, 'relatedTo', '接收映射任务的修复交付');
  link('DOC-104-REPAIR', mapping, 'about', '映射任务交付的修复记录');
  link('DOC-104-REPAIR', check, 'about', '复测输入');
  link('DOC-104-REPAIR', repair, 'about', '修复记录原文');
  link('DOC-104-REPAIR', 'DOC-104-DESIGN', 'relatedTo', '回执映射与复测依据');
  link('EVD-104-REPAIR', mapping, 'supports', '映射任务的重放回执');
  link('EVD-104-REPAIR', delivery, 'supports', '修复交付证据');

  // This is the development branch's input to the existing handoff.
  // Sample checks and an independent comparison are not CI test runs.
  documents.push({
    id: change, title: 'M-17 批次 · 重放清单修订与复核', kind: 'report', version: 'v1.0',
    updatedAt: '2026-12-16T08:38:00Z', links: [mapping],
    text: [
      '合成演练 · 12 月 16 日 · staging · migration-2026.12.16',
      '16:26　许澄修订了本次重放清单。原清单按 M-17 批次取数，修订后只选第三轮缺失的 3 个联合键。按映射设计 v1.3 逐条匹配支付流水号和回执编号，保留原批次号。已有相同记录就跳过，键不全或字段冲突则先隔离，禁止覆盖。',
      '16:31　许澄在隔离样本中自测。6 条输入包含 3 条缺失、1 条已存在、1 条缺少回执编号、1 条金额冲突。首次试跑新增 3 条、跳过 1 条、隔离 2 条。再次试跑新增 0 条，原有金额未变。',
      '16:38　验证工程师赵清独立从第三轮差异表提取联合键，与待重放清单交叉核对。两边各 3 个键，逐项一致，无遗漏、无额外条目。复核仅覆盖重放范围，缺失原因仍待核实，实际批次须另行复测。'
    ].join('\n\n')
  });
  evidence.push({ id: 'EVD-104-MAPPING-REVIEW', requirementId, taskId: mapping,
    label: '合成复核 · 赵清核对 M-17 重放清单，3 个联合键相符',
    observedAt: '2026-12-16T08:38:05Z', source: 'synthetic-worklog', version: 3 });
  link(selfCheck, mapping, 'about', '映射分支自测');
  link(review, mapping, 'about', '映射分支独立复核');
  link('P-XU', selfCheck, 'participatesIn', '修订与自测');
  link('P-ZHAO', review, 'participatesIn', '独立核对重放范围');
  link(change, mapping, 'about', '本轮重放清单修订');
  link(change, selfCheck, 'about', '隔离样本自测明细');
  link(change, review, 'about', '重放范围复核明细');
  link(change, 'DOC-104-DESIGN', 'relatedTo', '联合业务键与冲突隔离规则');
  link(change, failed, 'relatedTo', '第三轮缺失清单');
  link(change, delivery, 'about', '本次交付的修订依据');
  link('EVD-104-MAPPING-REVIEW', mapping, 'supports', '映射分支范围复核证据');
  link('EVD-104-MAPPING-REVIEW', review, 'supports', '第三轮差异表与重放清单核对结果');

  if (revision === 4) {
    events.push({ ...scope, id: passed, objectId: check, type: 'test-passed', source: 'synthetic-ci',
      at: '2026-12-16T09:12:00Z', label: 'M-17 批次复测通过，缺失、多余和字段不一致均为 0 条' });
    documents.push({
      id: 'DOC-104-RETEST', title: 'M-17 批次 · 一致性复测报告', kind: 'report', version: 'v1.0',
      updatedAt: '2026-12-16T09:12:05Z', links: [check],
      text: [
        '12 月 16 日 17:12，synthetic-ci 在 staging 对 migration-2026.12.16 执行第四轮数据一致性检查。依据许澄交付的修复记录，本轮只重跑第三轮出现缺失的 M-17 批次。',
        '按支付流水号与回执编号组成的联合业务键分别去重，源端和目标端均有 1,280 条有效回执。第三轮缺失的 3 条均已匹配。缺失 0 条，多余 0 条，金额、币种、状态或时间不一致 0 条。本轮通过。',
        '本次结果仅覆盖 staging 的 migration-2026.12.16。12 月 14 日和 15 日的两个版本仍保留各自的失败结论。全量回归和异常回退演练须分别核验，发布决定仍待复核。'
      ].join('\n\n')
    });
    evidence.push({ id: 'EVD-104-RETEST', requirementId, taskId: check, label: 'M-17 · 复测通过，三类差异均为 0 条',
      observedAt: '2026-12-16T09:12:05Z', source: 'synthetic-ci', version: 4 });
    link(passed, check, 'about', '第四轮数据一致性复测');
    link(passed, repair, 'relatedTo', '复测采用的修复交付');
    link(passed, failed, 'relatedTo', '同一环境与版本的上一次运行');
    link('DOC-104-RETEST', check, 'about', '测试项的复测报告');
    link('DOC-104-RETEST', passed, 'about', '复测运行报告原文');
    link('EVD-104-RETEST', check, 'supports', '测试项的复测证据');
    link('EVD-104-RETEST', passed, 'supports', '第四轮运行证据');
  }

  const requirements = base.requirements.map(r => r.id !== requirementId ? r : {
    ...r, phases: r.phases.map(p => ({ ...p, tasks: p.tasks.map(t => {
      if (t.id !== mapping && t.id !== check) return t;
      return {
        ...t,
        relatedDocumentIds: [...t.relatedDocumentIds, ...documents.filter(d => d.links.includes(t.id)).map(d => d.id)],
        evidenceIds: [...t.evidenceIds, ...evidence.filter(e => e.taskId === t.id).map(e => e.id)]
      };
    }) }))
  });
  return { ...base, sourceRevision: revision, observedAt: revision === 3 ? '2026-12-16T08:50:00Z' : '2026-12-16T09:15:00Z',
    requirements, events, edges, documents: [...base.documents, ...documents], evidence: [...base.evidence, ...evidence] };
}
