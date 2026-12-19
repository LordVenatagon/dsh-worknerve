import type {
  NextGenQuery, NextGenQueryResult, NextGenRequirementContext, NextGenTask, NextGenTaskContext, NextGenTaskDocument
} from '@worknerve/contracts/nextgen';

type Selector = Extract<NextGenQuery, { kind: 'task' | 'task-document' }>;

// Local limits for one synthetic read. Never return a truncated history
// that could turn a failed or mixed test into an apparent pass.
function bounded(value: NextGenTaskContext | NextGenTaskDocument): NextGenQueryResult {
  const result = { status: 'ok' as const, ...value };
  const limit = 'document' in value ? 128 * 1024 : 32 * 1024;
  return new TextEncoder().encode(JSON.stringify(result)).byteLength <= limit ? result
    : { status: 'unavailable', reason: 'budget-exceeded' };
}

function reference({ id, title, state, requirementId, phaseId, ownerIds, plannedDate, actualDate }: NextGenTask) {
  return { id, title, state, requirementId, phaseId, ownerIds,
    ...(plannedDate ? { plannedDate } : {}), ...(actualDate ? { actualDate } : {}) };
}

/** Select from one granted requirement. Do not walk through a shared
 * participant, document or neighboring task to discover more work. */
export function taskContext(branch: NextGenRequirementContext, selector: Selector): NextGenQueryResult {
  const { version, digest, sourceRevision, observedAt, businessTimeZone, related, verification, outlook } = branch;
  const basis = { version, digest, sourceRevision, observedAt, businessTimeZone };
  const { taskId } = selector;
  const { phases, changes: _changes, ...requirement } = branch.requirement;
  const tasks = phases.flatMap(p => p.tasks);
  const target = tasks.find(t => t.id === taskId);
  const stage = phases.find(p => p.id === target?.phaseId);
  if (!target || !stage) return { status: 'unavailable', reason: 'not-found' };
  const { tasks: _tasks, ...phase } = stage;

  const cutoff = Date.parse(observedAt);
  const visible = (at?: string) => !at || Date.parse(at) <= cutoff;
  const attributed = (record: { objectId?: string; requirementId?: string; at?: string }) =>
    record.objectId === taskId && (record.requirementId === undefined || record.requirementId === requirement.id)
    && visible(record.at);
  const instant = (at?: string) => at ? Date.parse(at) : Infinity;
  const order = (a: { id: string; at?: string }, b: { id: string; at?: string }) =>
    instant(a.at) - instant(b.at) || a.id.localeCompare(b.id);
  const events = related.events.filter(attributed).sort(order);
  const agentActivities = related.agentActivities.filter(attributed).sort(order);

  const check = verification.checks.find(c => c.taskId === taskId);
  const runs = new Set(check?.scopes.flatMap(scope => scope.runIds));
  const history = new Map(events.filter(e => e.source?.trim() && e.at && e.requirementId === requirement.id)
    .map(e => [e.id, instant(e.at)]));
  const editions = new Map(related.documents.map(d => [d.id, instant(d.updatedAt)]));
  const declared = new Set(target.agentActivityIds);
  const agents = new Map(agentActivities.filter(a => declared.has(a.id) && a.at && a.requirementId === requirement.id)
    .map(a => [a.id, instant(a.at)]));
  const activityIds = new Set(agentActivities.map(a => a.id));
  const reports = new Set<string>(), proofs = new Set<string>(), citations = new Set<string>();
  // An edition can be visible through several routes. Admit each citation
  // independently: a later activity cannot supply an earlier one's basis.
  const edgesInScope = branch.edges.filter(edge => {
    if (edge.kind === 'supports' && runs.has(edge.to)) proofs.add(edge.from);
    if (edge.kind !== 'about') return true;
    if (runs.has(edge.to)) reports.add(edge.from);
    if (!activityIds.has(edge.from) || edge.to === taskId || edge.to === requirement.id) return true;
    const at = agents.get(edge.from);
    const when = editions.get(edge.to) ?? history.get(edge.to);
    if (at === undefined || when === undefined || !(when <= at)) return false;
    if (editions.has(edge.to)) citations.add(edge.to);
    return true;
  });
  const evidence = related.evidence.filter(e => visible(e.observedAt)
    && ((e.taskId ?? e.nodeId) === taskId || (!e.taskId && (!e.nodeId || e.nodeId === phase.id) && proofs.has(e.id))));
  const anchors = new Set([taskId, ...[...events, ...agentActivities, ...evidence].map(r => r.id)]);
  const local = new Set([requirement.id, ...phases.map(p => p.id), ...tasks.map(t => t.id)]);
  const attached = new Set(tasks.flatMap(t => t.relatedDocumentIds));
  const selected = related.documents.filter(d => {
    if (!visible(d.updatedAt)) return false;
    if (target.relatedDocumentIds.includes(d.id) || d.links.includes(taskId)) return true;
    if (!attached.has(d.id) && !d.links.some(id => local.has(id))) return false;
    return (d.kind === 'report' && reports.has(d.id)) || citations.has(d.id);
  });
  if (selector.kind === 'task-document') {
    const match = selected.find(d => d.id === selector.documentId);
    if (!match) return { status: 'unavailable', reason: 'not-found' };
    const { links: _links, ...document } = match;
    return bounded({ ...basis, taskId, document });
  }

  const prerequisites = (verification.prerequisites ?? []).filter(p => p.taskId === taskId || p.targetId === taskId);
  const neighbors = new Set(prerequisites.map(p => p.taskId === taskId ? p.targetId : p.taskId));
  const linkedTasks = tasks.filter(t => neighbors.has(t.id)).map(reference);
  const owners = new Set([target, ...linkedTasks].flatMap(t => t.ownerIds));
  const people = related.people.filter(p => owners.has(p.id));
  const materials = new Set(selected.map(d => d.id));
  const kept = new Set([...anchors, ...materials, ...owners, ...linkedTasks.map(t => t.id), phase.id, requirement.id]);
  const documents = selected.map(({ text: _text, links, ...edition }) =>
    ({ ...edition, links: links.filter(id => kept.has(id)) }));
  const edges = edgesInScope.filter(e => kept.has(e.from) && kept.has(e.to)
    && (anchors.has(e.from) || anchors.has(e.to) || (materials.has(e.from) && materials.has(e.to))));
  const task = { ...target, relatedDocumentIds: target.relatedDocumentIds.filter(id => materials.has(id)),
    evidenceIds: target.evidenceIds.filter(id => anchors.has(id)),
    agentActivityIds: target.agentActivityIds.filter(id => anchors.has(id)) };
  return bounded({ ...basis, outlook, parent: { requirement, phase }, task, people, events, evidence, agentActivities,
    documents, edges, ...(check ? { check } : {}), prerequisites, linkedTasks });
}
