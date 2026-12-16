// @ts-nocheck
// WorkNerve Workspace — real NextGen data view model (renderer-agnostic).
// All business facts below come exclusively from the authorized NextGen
// snapshot. Derived values are limited to objective task-state counts and date
// comparisons, and are labelled as derived where displayed. No local generator,
// risk score, invented owner, progress percentage or verification claim exists.
export const DAY_MS = 86400000;
export const HOUR_MS = 3600000;
export const SG_OFFSET_MS = 8 * HOUR_MS;
export const STATE_LABEL: Record<string, string> = { planned: '计划中', ready: '待开始', active: '进行中', blocked: '受阻', done: '已完成', cancelled: '已取消', unknown: '状态未知' };
export const PHASE_STATE_LABEL: Record<string, string> = { done: '已完成', current: '当前阶段', next: '下一节点', later: '后续阶段', planned: '计划中', unknown: '状态未知' };
export const COVERAGE_LABEL: Record<string, string> = { complete: '完整', partial: '不完整', unknown: '未知' };
export const LIFECYCLE_LABEL: Record<string, string> = { active: '进行中', completed: '已完成（历史）' };
export const AGENT_STATUS_LABEL: Record<string, string> = { completed: '已完成', active: '进行中', queued: '排队', failed: '失败', unknown: '状态未知' };
export const SYSTEM_COLORS = ['#2f6768', '#365f8d', '#8a6635', '#62527e', '#586773', '#7a5c55'];

export function dateToMs(date: string | null | undefined, endOfDay = false): number | null {
  if (!date) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { const t = Date.parse(date); return Number.isFinite(t) ? t : null; }
  const suffix = endOfDay ? 'T23:59:59+08:00' : 'T00:00:00+08:00';
  const t = Date.parse(date + suffix); return Number.isFinite(t) ? t : null;
}
export function msToDate(ms: number): string { const d = new Date(ms + SG_OFFSET_MS); return d.toISOString().slice(0, 10); }
export function fmtDate(date: string | null | undefined): string { return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(5).replace('-', '/') : 'Unknown'; }
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Unknown';
  const ms = Date.parse(iso); if (!Number.isFinite(ms)) return 'Unknown';
  const d = new Date(ms + SG_OFFSET_MS); return d.toISOString().slice(0, 16).replace('T', ' ') + ' SGT';
}
export function fmtClockSgt(ms: number): string { return new Date(ms + SG_OFFSET_MS).toISOString().slice(11, 16); }
export function provenanceOf(ev: any): 'documented' | 'partial' | 'missing' {
  const hasTime = typeof ev.observedAt === 'string' && Number.isFinite(Date.parse(ev.observedAt));
  const hasSource = typeof ev.source === 'string' && ev.source.length > 0;
  return hasTime && hasSource ? 'documented' : hasTime || hasSource ? 'partial' : 'missing';
}
export const PROVENANCE_LABEL: Record<string, string> = { documented: '时间与来源齐备', partial: '部分来源字段', missing: '来源字段缺失' };

export function buildWorkspace(snapshot: any) {
  const referenceTime = Date.parse(snapshot.observedAt); const nowMs = Number.isFinite(referenceTime) ? referenceTime : Date.now();
  const rawEdges: any[] = snapshot.edges ?? [];
  const systems = (snapshot.systems ?? []).map((s: any, i: number) => ({ id: s.id, name: s.name, kind: s.kind, color: SYSTEM_COLORS[i % SYSTEM_COLORS.length] }));
  const systemById = new Map(systems.map(s => [s.id, s]));
  const belongs = new Map<string, string>();
  for (const e of rawEdges) if (e.kind === 'belongsTo') belongs.set(e.from, e.to);
  const rawTasks = new Map<string, any>(); const allTasks: any[] = []; const allPhases: any[] = []; const allEvidence: any[] = []; const allDocs: any[] = []; const allActs: any[] = [];
  const evidenceById = new Map<string, any>(); const docById = new Map<string, any>(); const activityById = new Map<string, any>(); const taskById = new Map<string, any>(); const phaseById = new Map<string, any>(); const requirementById = new Map<string, any>();
  let minMs = Infinity; let maxMs = -Infinity;
  const track = (ms: number | null) => { if (ms !== null && Number.isFinite(ms)) { minMs = Math.min(minMs, ms); maxMs = Math.max(maxMs, ms); } };
  for (const r of snapshot.requirements ?? []) { track(dateToMs(r.originalPlan)); track(dateToMs(r.currentPlan)); for (const c of r.changes ?? []) { track(dateToMs(c.prior)); track(dateToMs(c.next)); if (c.occurredAt) track(Date.parse(c.occurredAt)); } }
  const tasksRaw: any[] = [];
  for (const r of snapshot.requirements ?? []) for (const p of r.phases ?? []) { track(dateToMs(p.plannedDate)); track(dateToMs(p.actualDate)); for (const t of p.tasks ?? []) { track(dateToMs(t.plannedDate)); track(dateToMs(t.actualDate)); tasksRaw.push({ req: r, phase: p, task: t }); } }

  const requirements: any[] = [];
  for (const r of snapshot.requirements ?? []) {
    const systemId = belongs.get(r.id) ?? systems[0]?.id ?? ''; const system = systemById.get(systemId);
    const originalMs = dateToMs(r.originalPlan) ?? nowMs; const dueMs = dateToMs(r.currentPlan, true) ?? nowMs;
    const phases: any[] = [];
    const tasks: any[] = [];
    r.phases.forEach((p: any, pi: number) => {
      const pStart = dateToMs(p.plannedDate) ?? dateToMs(r.currentPlan, false) ?? nowMs;
      const pEnd = pStart + 4 * DAY_MS;
      const pTasks = p.tasks.map((t: any, ti: number) => {
        const tPlanned = dateToMs(t.plannedDate); const tStart = tPlanned ?? pStart + ti * DAY_MS; const tEnd = tStart + DAY_MS;
        const rec: any = {
          id: t.id, requirementId: r.id, requirementTitle: r.title, phaseId: p.id, phaseTitle: p.title, phaseOrdinal: pi,
          title: t.title, state: t.state, stateLabel: STATE_LABEL[t.state] ?? '状态未知', plannedDate: t.plannedDate ?? null, actualDate: t.actualDate ?? null,
          plannedMs: tPlanned, actualMs: dateToMs(t.actualDate), displayStartMs: tStart, displayEndMs: tEnd,
          ownerIds: t.ownerIds ?? [], dependsOn: t.dependsOn ?? [], documentIds: t.relatedDocumentIds ?? [], evidenceIds: t.evidenceIds ?? [], activityIds: t.agentActivityIds ?? [],
          derivedDone: t.state === 'done', derivedOverdue: t.state !== 'done' && t.state !== 'cancelled' && tPlanned !== null && tEnd < nowMs,
          systemId, systemName: system?.name ?? '未归属系统', color: system?.color ?? SYSTEM_COLORS[0]
        };
        allTasks.push(rec); taskById.set(rec.id, rec); tasks.push(rec); rawTasks.set(rec.id, t); return rec;
      });
      const done = pTasks.filter((t: any) => t.state === 'done').length;
      const rec: any = {
        id: p.id, requirementId: r.id, requirementTitle: r.title, ordinal: pi, title: p.title, kind: p.kind, state: p.state, stateLabel: PHASE_STATE_LABEL[p.state] ?? '状态未知',
        plannedDate: p.plannedDate ?? null, actualDate: p.actualDate ?? null, displayStartMs: pStart, displayEndMs: pEnd, taskIds: pTasks.map((t: any) => t.id),
        derivedDoneTasks: done, derivedTotalTasks: pTasks.length, derivedRatio: pTasks.length ? done / pTasks.length : 0, systemId, color: system?.color ?? SYSTEM_COLORS[0]
      };
      allPhases.push(rec); phaseById.set(rec.id, rec); phases.push(rec);
    });
    const reqTasks: any[] = phases.flatMap(p => p.taskIds.map((id: string) => taskById.get(id)));
    const doneTasks = reqTasks.filter(t => t.state === 'done').length;
    const changes = (r.changes ?? []).map((c: any) => ({ prior: c.prior, next: c.next, occurredAt: c.occurredAt ?? null, basis: c.basis ? { id: c.basis.id, label: c.basis.label, observedAt: c.basis.observedAt ?? null, source: c.basis.source ?? null, version: c.basis.version ?? null } : null }));
    const evidenceIds = [...new Set(reqTasks.flatMap(t => t.evidenceIds).filter((id: string) => snapshot.evidence.some((e: any) => e.id === id)))];
    const docIds = [...new Set(reqTasks.flatMap(t => t.documentIds))];
    const activityIds = [...new Set(reqTasks.flatMap(t => t.activityIds))];
    const req: any = {
      id: r.id, title: r.title, lifecycle: r.lifecycle, lifecycleLabel: LIFECYCLE_LABEL[r.lifecycle] ?? r.lifecycle, coverage: r.coverage, coverageLabel: COVERAGE_LABEL[r.coverage] ?? r.coverage,
      limitations: r.limitations ?? [], scheduleCoverage: r.scheduleCoverage, originalPlan: r.originalPlan, currentPlan: r.currentPlan, originalMs, dueMs,
      changes, latestChange: changes.at(-1) ?? null, nextNode: r.nextNode ?? null, systemId, systemName: system?.name ?? '未归属系统', color: system?.color ?? SYSTEM_COLORS[0],
      phases, tasks: reqTasks, phasesCount: phases.length, tasksCount: reqTasks.length, derivedDoneTasks: doneTasks, derivedTotalTasks: reqTasks.length,
      derivedRatio: reqTasks.length ? doneTasks / reqTasks.length : 0, derivedOverdue: r.lifecycle === 'active' && dueMs < nowMs,
      evidenceIds, documentIds: docIds, activityIds, phaseIds: phases.map(p => p.id), taskIds: reqTasks.map(t => t.id), searchText: `${r.id} ${r.title} ${r.currentPlan} ${r.originalPlan} ${system?.name ?? ''} ${(r.limitations ?? []).join(' ')}`
    };
    requirements.push(req); requirementById.set(req.id, req);
  }
  // Evidence, documents, activities: real objects with real links.
  for (const ev of snapshot.evidence ?? []) {
    const rec: any = { id: ev.id, requirementId: ev.requirementId, requirementTitle: requirementById.get(ev.requirementId)?.title, taskId: ev.taskId ?? null, nodeId: ev.nodeId ?? null, label: ev.label, observedAt: ev.observedAt ?? null, observedMs: ev.observedAt ? Date.parse(ev.observedAt) : null, source: ev.source ?? null, version: ev.version ?? null, provenance: provenanceOf(ev), provenanceLabel: PROVENANCE_LABEL[provenanceOf(ev)], edges: rawEdges.filter(e => e.from === ev.id || e.to === ev.id) };
    allEvidence.push(rec); evidenceById.set(rec.id, rec);
  }
  for (const d of snapshot.documents ?? []) {
    const relatedTaskIds = allTasks.filter(t => t.documentIds.includes(d.id)).map(t => t.id);
    const rec: any = { id: d.id, title: d.title, kind: d.kind, version: d.version, updatedAt: d.updatedAt ?? null, updatedMs: d.updatedAt ? Date.parse(d.updatedAt) : null, links: d.links ?? [], relatedTaskIds, relatedRequirementIds: [...new Set(relatedTaskIds.map(id => taskById.get(id).requirementId))] };
    allDocs.push(rec); docById.set(rec.id, rec);
  }
  for (const a of snapshot.agentActivities ?? []) {
    const rec: any = { id: a.id, agentId: a.agentId, agentName: a.agentName, activity: a.activity, status: a.status, statusLabel: AGENT_STATUS_LABEL[a.status] ?? '状态未知', at: a.at ?? null, atMs: a.at ? Date.parse(a.at) : null, requirementId: a.requirementId ?? null, requirementTitle: a.requirementId ? requirementById.get(a.requirementId)?.title : null, objectId: a.objectId ?? null, taskId: null as string | null, summary: a.summary };
    if (rec.objectId && taskById.has(rec.objectId)) rec.taskId = rec.objectId;
    allActs.push(rec); activityById.set(rec.id, rec);
  }
  const people = (snapshot.people ?? []).map((p: any) => ({ id: p.id, name: p.name, role: p.role, title: p.title, team: p.team ?? null, ownedTaskIds: allTasks.filter(t => t.ownerIds.includes(p.id)).map(t => t.id), participatedRequirementIds: [...new Set(rawEdges.filter(e => e.kind === 'participatesIn' && e.from === p.id && requirementById.has(e.to)).map(e => e.to))], edges: rawEdges.filter(e => e.from === p.id || e.to === p.id) }));
  const events = (snapshot.events ?? []).map((e: any) => ({ id: e.id, type: e.type, label: e.label, at: e.at ?? null, atMs: e.at ? Date.parse(e.at) : null, requirementId: e.requirementId ?? null, requirementTitle: e.requirementId ? requirementById.get(e.requirementId)?.title : null, objectId: e.objectId ?? null, source: e.source ?? null }));
  // Real relation channels (named + explainable); weak/remaining edges stay in full edge list for object cards.
  const relations: any[] = []; const relSeen = new Set<string>();
  const addRel = (fromReq: string, toReq: string, kind: string, label: string, evidenceIds: string[] = []) => {
    if (!fromReq || !toReq || fromReq === toReq || !requirementById.has(fromReq) || !requirementById.has(toReq)) return;
    const key = [fromReq, toReq].sort().join('|') + '|' + kind + '|' + label; if (relSeen.has(key)) return; relSeen.add(key);
    relations.push({ id: 'rel-' + relations.length, fromRequirementId: fromReq, toRequirementId: toReq, kind, label, evidenceIds });
  };
  for (const e of rawEdges) {
    if (e.kind === 'relatedTo') { const a = requirementById.has(e.from) ? e.from : requirementById.has(e.to) ? e.to : null; const b = a === e.from ? e.to : e.from; if (a && requirementById.has(b)) { addRel(a, b, 'relatedTo', '需求关联 relatedTo', [e.id]); addRel(b, a, 'relatedTo', '需求关联 relatedTo', [e.id]); } }
    if (e.kind === 'dependsOn' && taskById.has(e.from) && taskById.has(e.to)) {
      const dependent = taskById.get(e.from); const provider = taskById.get(e.to);
      if (dependent.requirementId !== provider.requirementId) { addRel(dependent.requirementId, provider.requirementId, 'dependsOn', `任务依赖 dependsOn · ${provider.id} → ${dependent.id}`, [e.id]); addRel(provider.requirementId, dependent.requirementId, 'dependsOn', `被依赖 · ${dependent.id} 依赖 ${provider.id}`, [e.id]); }
    }
  }
  const personNeeds = new Map<string, Set<string>>();
  for (const p of people) { const s = new Set<string>([...p.participatedRequirementIds, ...p.ownedTaskIds.map(id => taskById.get(id).requirementId)]); personNeeds.set(p.id, s); }
  for (const [pid, set] of personNeeds) { const list = [...set]; const person = people.find(p => p.id === pid); if (list.length < 2) continue; for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) { if (relations.length > 80) break; addRel(list[i], list[j], 'sharedPerson', `共同参与人 ${person.name}（${pid}）· 派生自真实 owns/participatesIn`); addRel(list[j], list[i], 'sharedPerson', `共同参与人 ${person.name}（${pid}）· 派生自真实 owns/participatesIn`); } }
  for (const req of requirements) {
    const rels = relations.filter(x => x.fromRequirementId === req.id || x.toRequirementId === req.id); const map = new Map<string, any>();
    for (const r of rels) { const other = r.fromRequirementId === req.id ? r.toRequirementId : r.fromRequirementId; if (!map.has(other)) map.set(other, { requirementId: other, title: requirementById.get(other).title, status: requirementById.get(other).lifecycle, links: [] }); map.get(other).links.push(r); }
    req.neighbors = [...map.values()].sort((a, b) => (b.links.some((l: any) => l.kind === 'dependsOn') ? 3 : b.links.some((l: any) => l.kind === 'relatedTo') ? 2 : 1) - (a.links.some((l: any) => l.kind === 'dependsOn') ? 3 : a.links.some((l: any) => l.kind === 'relatedTo') ? 2 : 1)).slice(0, 8);
    req.edgeCount = rawEdges.filter(e => e.from === req.id || e.to === req.id).length + req.phases.reduce((n, p) => n + rawEdges.filter(e => e.from === p.id || e.to === p.id).length, 0) + req.tasks.reduce((n, t) => n + rawEdges.filter(e => e.from === t.id || e.to === t.id).length, 0);
  }
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) { minMs = nowMs - 15 * DAY_MS; maxMs = nowMs + 15 * DAY_MS; }
  const rangeStartMs = Math.min(minMs, nowMs) - 8 * DAY_MS; const rangeEndMs = Math.max(maxMs, nowMs) + 12 * DAY_MS;
  const stats = {
    requirements: requirements.length, active: requirements.filter(r => r.lifecycle === 'active').length, completed: requirements.filter(r => r.lifecycle === 'completed').length,
    phases: allPhases.length, tasks: allTasks.length, evidence: allEvidence.length, documents: allDocs.length, people: people.length, systems: systems.length, events: events.length, agentActivities: allActs.length, edges: rawEdges.length,
    tasksByState: allTasks.reduce((acc: Record<string, number>, t: any) => { acc[t.state] = (acc[t.state] ?? 0) + 1; return acc; }, {} as Record<string, number>),
    evidenceProvenance: allEvidence.reduce((acc: Record<string, number>, e: any) => { acc[e.provenance] = (acc[e.provenance] ?? 0) + 1; return acc; }, {} as Record<string, number>),
    derivedOverdueRequirements: requirements.filter(r => r.derivedOverdue).length
  };
  // Real search index across all object kinds.
  const search: any[] = [];
  for (const r of requirements) search.push({ type: 'requirement', id: r.id, title: r.title, sub: `${r.id} · ${r.systemName} · ${r.lifecycleLabel} · 当前计划 ${r.currentPlan}`, hay: `${r.searchText} ${r.nextNode?.title ?? ''} ${r.changes.map(c => c.basis?.label ?? '').join(' ')} ${r.coverageLabel} ${r.scheduleCoverage} ${r.coverage !== 'complete' || r.scheduleCoverage !== 'complete' ? 'Unknown partial 未确认 不完整 部分字段缺失' : ''} ${r.nextNode ? '' : 'Unknown 暂无下一节点'} ${r.changes.some(c => !c.occurredAt || !c.basis) ? 'Unknown 缺失改期依据' : ''}` });
  for (const p of allPhases) search.push({ type: 'phase', id: p.id, title: p.title, sub: `${p.requirementId} · 第 ${p.ordinal + 1} 阶段 · ${p.stateLabel}`, hay: `${p.id} ${p.title} ${p.requirementId} ${p.requirementTitle} ${p.state} ${p.plannedDate ?? 'Unknown'} ${p.plannedDate ? '' : 'Unknown 缺失计划日期'} ${p.actualDate ? '' : 'actualDate Unknown 实际未提供'} ${p.state === 'unknown' ? 'Unknown 状态未知' : ''}`, requirementId: p.requirementId });
  for (const t of allTasks) search.push({ type: 'task', id: t.id, title: t.title, sub: `${t.requirementId} / ${t.phaseTitle} · ${t.stateLabel}`, hay: `${t.id} ${t.title} ${t.requirementId} ${t.requirementTitle} ${t.phaseTitle} ${t.stateLabel} ${t.ownerIds.join(' ')} ${t.plannedDate ?? 'Unknown'} ${t.actualDate ?? 'Unknown'} ${t.plannedDate ? '' : '缺失计划日期'} ${t.actualDate ? '' : '缺失实际日期 partial'} ${t.ownerIds.length ? '' : 'Unknown 缺失负责人'} ${t.state === 'unknown' ? 'Unknown 状态未知' : ''}`, requirementId: t.requirementId, phaseId: t.phaseId });
  for (const e of allEvidence) search.push({ type: 'evidence', id: e.id, title: e.label, sub: `${e.id} · ${e.requirementId} · ${e.provenanceLabel}`, hay: `${e.id} ${e.label} ${e.requirementId} ${e.source ?? 'Unknown'} ${e.provenanceLabel} ${e.provenance === 'missing' ? 'Unknown partial 缺失来源 缺失观察时间' : e.provenance === 'partial' ? 'partial Unknown 部分字段缺失' : ''}`, requirementId: e.requirementId, taskId: e.taskId });
  for (const d of allDocs) search.push({ type: 'document', id: d.id, title: d.title, sub: `${d.id} · ${d.kind} · 版本 ${d.version}`, hay: `${d.id} ${d.title} ${d.kind} ${d.version} ${d.relatedRequirementIds.join(' ')} ${d.updatedAt ? '' : 'Unknown partial 缺失更新时间'}`, requirementId: d.relatedRequirementIds[0] });
  for (const p of people) search.push({ type: 'person', id: p.id, title: p.name, sub: `${p.id} · ${p.title}${p.team ? ' · ' + p.team : ''}`, hay: `${p.id} ${p.name} ${p.title} ${p.team ?? 'Unknown'} ${p.role} ${p.team ? '' : 'Unknown 缺失团队'}` });
  for (const s of systems) search.push({ type: 'system', id: s.id, title: s.name, sub: `${s.id} · ${s.kind} · ${requirements.filter(r => r.systemId === s.id).length} 条需求`, hay: `${s.id} ${s.name} ${s.kind}` });
  for (const e of events) search.push({ type: 'event', id: e.id, title: e.label, sub: `${e.id} · ${e.type} · ${fmtDateTime(e.at)}`, hay: `${e.id} ${e.label} ${e.type} ${e.requirementId ?? ''}`, requirementId: e.requirementId });
  for (const a of allActs) search.push({ type: 'agentActivity', id: a.id, title: `${a.agentName} · ${a.activity}`, sub: `${a.id} · ${a.statusLabel} · ${a.requirementId ?? 'Unknown'}`, hay: `${a.id} ${a.agentId} ${a.agentName} ${a.activity} ${a.summary} ${a.statusLabel} ${a.requirementId ?? ''}`, requirementId: a.requirementId, taskId: a.taskId });
  for (const id of new Set(allActs.map(a => a.agentId))) { const acts = allActs.filter(a => a.agentId === id); search.push({ type: 'agent', id, title: acts[0].agentName, sub: `${id} · ${acts.length} 条活动`, hay: `${id} ${acts[0].agentName} ${acts.map(a => a.activity + ' ' + a.summary).join(' ')}` }); }
  const agentIds = [...new Set(allActs.map(a => a.agentId))]; const agentEntities = new Map(agentIds.map(id => [id, { id, title: allActs.find(a => a.agentId === id)?.agentName ?? id }]));
  const view = {
    version: snapshot.version, digest: snapshot.digest, sourceRevision: snapshot.sourceRevision, observedAt: snapshot.observedAt, observedAtMs: Date.parse(snapshot.observedAt), businessTimeZone: snapshot.businessTimeZone,
    referenceTimeMs: nowMs, referenceDate: msToDate(nowMs), rangeStartMs, rangeEndMs, stats,
    systems, people, requirements, phases: allPhases, tasks: allTasks, evidence: allEvidence, documents: allDocs, events, agentActivities: allActs, rawEdges, relations, search,
    byId: { requirement: requirementById, phase: phaseById, task: taskById, evidence: evidenceById, document: docById, person: new Map(people.map(p => [p.id, p])), system: systemById, event: new Map(events.map(e => [e.id, e])), agentActivity: activityById, agent: agentEntities }
  };
  return view;
}
export type WorkspaceView = ReturnType<typeof buildWorkspace>;

export function searchWorkspace(view: WorkspaceView, query: string, limit = 24) {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean); if (!tokens.length) return [];
  const results: any[] = [];
  for (const item of view.search) {
    const title = item.title.toLowerCase(); const hay = item.hay.toLowerCase(); let score = 0; let all = true;
    for (const tk of tokens) { const idx = hay.indexOf(tk); if (idx < 0) { all = false; break; } score += 8; if (title.includes(tk)) score += 24 + (title.startsWith(tk) ? 12 : 0); if (item.id.toLowerCase() === tk) score += 30; score += Math.max(0, 6 - idx / 16); }
    if (!all) continue; score += ({ requirement: 16, task: 8, phase: 6, evidence: 5, document: 4, person: 6, system: 3, event: 4, agentActivity: 5, agent: 4 } as Record<string, number>)[item.type] ?? 0;
    results.push({ item, score });
  }
  results.sort((a, b) => b.score - a.score); return results.slice(0, limit).map(r => r.item);
}
