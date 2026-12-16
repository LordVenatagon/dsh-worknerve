// Pure NextGen provider adapter: validates a structured synthetic observation
// and maps it to the canonical authorized-query observation. No I/O, storage,
// clock or host access lives here; the trusted runtime hashes/persists the result.
import type {
  NextGenAgentActivity, NextGenChange, NextGenDocument, NextGenEdge, NextGenEvent, NextGenEvidence,
  NextGenPerson, NextGenPhase, NextGenRequirement, NextGenSourceSnapshot, NextGenSystem, NextGenTask,
  NextGenWorkspaceObservation, NextGenWorkspaceStats
} from '@worknerve/contracts/nextgen';

export type NextGenValidation =
  | Readonly<{ status: 'ok'; observation: NextGenWorkspaceObservation }>
  | Readonly<{ status: 'invalid'; errors: readonly string[] }>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/;
const COVERAGE = new Set(['complete', 'partial', 'unknown']);
const LIFECYCLE = new Set(['active', 'completed']);
const PHASE_STATE = new Set(['done', 'current', 'next', 'later', 'planned', 'unknown']);
const TASK_STATE = new Set(['planned', 'ready', 'active', 'blocked', 'done', 'cancelled', 'unknown']);
const AGENT_STATUS = new Set(['completed', 'active', 'queued', 'failed', 'unknown']);

export function canonicalJsonText(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(item => canonicalJsonText(item)).join(',') + ']';
  const object = value as Record<string, unknown>;
  return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + canonicalJsonText(object[key])).join(',') + '}';
}

function object(value: unknown): Record<string, any> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
}
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
function optionalText(value: unknown): string | undefined {
  return value === undefined || value === null || value === '' ? undefined : text(value);
}

export function validateAndMapNextGenObservation(input: unknown): NextGenValidation {
  const errors: string[] = [];
  const push = (path: string, problem: string) => { if (errors.length < 80) errors.push(path + ': ' + problem); };
  const raw = object(input);
  if (!raw) return { status: 'invalid', errors: ['observation: expected object'] };
  if (raw.schema !== 'worknerve.nextgen.source.v1') push('schema', 'expected worknerve.nextgen.source.v1');
  if (!Number.isInteger(raw.sourceRevision) || raw.sourceRevision < 1) push('sourceRevision', 'expected positive integer');
  if (!text(raw.businessTimeZone)) push('businessTimeZone', 'expected non-empty string');
  if (!optionalText(raw.observedAt) || !INSTANT.test(String(raw.observedAt))) push('observedAt', 'expected ISO instant with zone');
  for (const key of ['requirements', 'people', 'documents', 'systems', 'events', 'evidence', 'agentActivities', 'edges']) {
    if (!Array.isArray(raw[key])) push(key, 'expected array');
  }
  if (errors.length) return { status: 'invalid', errors };

  const ids = new Set<string>();
  const register = (id: unknown, path: string): string => {
    const value = text(id); if (!value) { push(path + '.id', 'expected non-empty string'); return ''; }
    if (ids.has(value)) push(path + '.id', 'duplicate object id ' + value);
    ids.add(value); return value;
  };
  const people: NextGenPerson[] = raw.people.map((item: any, i: number) => {
    const p = object(item); const at = `people[${i}]`; if (!p) { push(at, 'expected object'); return undefined as any; }
    const id = register(p.id, at); if (!text(p.name) || !text(p.role) || !text(p.title)) push(at, 'name/role/title required');
    return Object.freeze({ id, name: String(p.name ?? ''), role: String(p.role ?? ''), title: String(p.title ?? ''), ...(optionalText(p.team) ? { team: String(p.team) } : {}) });
  });
  const documents: NextGenDocument[] = raw.documents.map((item: any, i: number) => {
    const d = object(item); const at = `documents[${i}]`; if (!d) { push(at, 'expected object'); return undefined as any; }
    const id = register(d.id, at); if (!text(d.title) || !text(d.kind) || !text(d.version)) push(at, 'title/kind/version required');
    if (optionalText(d.updatedAt) && !INSTANT.test(String(d.updatedAt))) push(at + '.updatedAt', 'invalid instant');
    const links = Array.isArray(d.links) ? d.links.map(String) : (push(at + '.links', 'expected string array'), []);
    return Object.freeze({ id, title: String(d.title ?? ''), kind: String(d.kind ?? ''), version: String(d.version ?? ''), ...(optionalText(d.updatedAt) ? { updatedAt: String(d.updatedAt) } : {}), links: Object.freeze(links) });
  });
  const systems: NextGenSystem[] = raw.systems.map((item: any, i: number) => {
    const s = object(item); const at = `systems[${i}]`; if (!s) { push(at, 'expected object'); return undefined as any; }
    const id = register(s.id, at); if (!text(s.name) || !text(s.kind)) push(at, 'name/kind required');
    return Object.freeze({ id, name: String(s.name ?? ''), kind: String(s.kind ?? '') });
  });
  const taskSeed: Array<{ reqId: string; phaseId: string; raw: any; path: string }> = [];
  const phaseIds = new Set<string>();
  const requirements: NextGenRequirement[] = raw.requirements.map((item: any, i: number) => {
    const r = object(item); const at = `requirements[${i}]`; if (!r) { push(at, 'expected object'); return undefined as any; }
    const id = register(r.id, at);
    if (!text(r.title)) push(at + '.title', 'required');
    if (!LIFECYCLE.has(r.lifecycle)) push(at + '.lifecycle', 'invalid');
    if (!COVERAGE.has(r.coverage)) push(at + '.coverage', 'invalid');
    if (r.coverage !== 'complete' && (!Array.isArray(r.limitations) || r.limitations.length === 0)) push(at + '.limitations', 'non-complete requirements need explicit limitations');
    const limitations = Array.isArray(r.limitations) ? r.limitations.map(String) : (push(at + '.limitations', 'expected array'), []);
    if (!DATE.test(String(r.originalPlan)) || !DATE.test(String(r.currentPlan))) push(at, 'originalPlan/currentPlan must be date-only');
    if (!COVERAGE.has(r.scheduleCoverage)) push(at + '.scheduleCoverage', 'invalid');
    const changes: NextGenChange[] = (Array.isArray(r.changes) ? r.changes : (push(at + '.changes', 'expected array'), [])).map((rawChange: any, ci: number) => {
      const c = object(rawChange); const cp = `${at}.changes[${ci}]`;
      if (!c || !DATE.test(String(c.prior)) || !DATE.test(String(c.next))) { push(cp, 'prior/next date-only required'); return undefined as any; }
      const mapped: any = { prior: String(c.prior), next: String(c.next) };
      if (c.occurredAt !== undefined && c.occurredAt !== null) {
        if (!INSTANT.test(String(c.occurredAt))) push(cp + '.occurredAt', 'invalid instant'); else mapped.occurredAt = String(c.occurredAt);
      }
      if (c.basis !== undefined && c.basis !== null) {
        const b = object(c.basis);
        if (!b || !text(b.id) || !text(b.label)) push(cp + '.basis', 'id/label required');
        else {
          const out: any = { id: String(b.id), label: String(b.label) };
          if (optionalText(b.observedAt)) { if (!INSTANT.test(String(b.observedAt))) push(cp + '.basis.observedAt', 'invalid instant'); else out.observedAt = String(b.observedAt); }
          if (optionalText(b.source)) out.source = String(b.source);
          if (b.version !== undefined) { if (!Number.isInteger(b.version)) push(cp + '.basis.version', 'integer required'); else out.version = b.version; }
          mapped.basis = out;
        }
      }
      return Object.freeze(mapped);
    });
    let nextNode: NextGenRequirement['nextNode'] = null;
    if (r.nextNode !== undefined && r.nextNode !== null) {
      const n = object(r.nextNode);
      if (!n || !text(n.id) || !text(n.title)) push(at + '.nextNode', 'id/title required');
      else {
        if (optionalText(n.plannedDate) && !DATE.test(String(n.plannedDate))) push(at + '.nextNode.plannedDate', 'date-only required');
        nextNode = Object.freeze({ id: String(n.id), title: String(n.title), ...(optionalText(n.plannedDate) ? { plannedDate: String(n.plannedDate) } : {}), ...(optionalText(n.state) ? { state: String(n.state) } : {}) });
      }
    }
    const phases: NextGenPhase[] = (Array.isArray(r.phases) ? r.phases : (push(at + '.phases', 'expected array'), [])).map((rawPhase: any, pi: number) => {
      const p = object(rawPhase); const pp = `${at}.phases[${pi}]`; if (!p) { push(pp, 'expected object'); return undefined as any; }
      const pid = text(p.id); if (!pid) push(pp + '.id', 'required'); else if (phaseIds.has(pid)) push(pp + '.id', 'duplicate phase id'); else { phaseIds.add(pid); ids.add(pid); }
      if (!text(p.title) || !text(p.kind)) push(pp, 'title/kind required');
      if (!PHASE_STATE.has(p.state)) push(pp + '.state', 'invalid');
      if (p.plannedDate !== undefined && p.plannedDate !== null && !DATE.test(String(p.plannedDate))) push(pp + '.plannedDate', 'date-only required');
      if (p.actualDate !== undefined && p.actualDate !== null && !DATE.test(String(p.actualDate))) push(pp + '.actualDate', 'date-only required');
      const tasks: NextGenTask[] = (Array.isArray(p.tasks) ? p.tasks : (push(pp + '.tasks', 'expected array'), [])).map((rawTask: any, ti: number) => {
        const t = object(rawTask); const tp = `${pp}.tasks[${ti}]`; if (!t) { push(tp, 'expected object'); return undefined as any; }
        taskSeed.push({ reqId: id, phaseId: pid || '', raw: t, path: tp });
        return undefined as any;
      }).filter(Boolean);
      return { phase: { id: pid || '', requirementId: id, title: String(p.title ?? ''), kind: String(p.kind ?? ''), state: p.state, ...(optionalText(p.plannedDate) ? { plannedDate: String(p.plannedDate) } : {}), ...(optionalText(p.actualDate) ? { actualDate: String(p.actualDate) } : {}), tasks: [] as NextGenTask[] }, path: pp, raw: p };
    });
    return { rawObject: { id, title: String(r.title ?? ''), lifecycle: r.lifecycle, coverage: r.coverage, limitations, originalPlan: String(r.originalPlan), currentPlan: String(r.currentPlan), scheduleCoverage: r.scheduleCoverage, changes, nextNode, phases }, phaseRows: phases } as any;
  });

  // Register task ids, then validate references after all ids are known.
  const taskRows: Array<{ task: NextGenTask; reqId: string; phaseId: string; raw: any; path: string }> = [];
  for (const seed of taskSeed) {
    const t = seed.raw; const id = register(t.id, seed.path);
    if (!text(t.title)) push(seed.path + '.title', 'required');
    if (!TASK_STATE.has(t.state)) push(seed.path + '.state', 'invalid');
    if (optionalText(t.plannedDate) && !DATE.test(String(t.plannedDate))) push(seed.path + '.plannedDate', 'date-only required');
    if (optionalText(t.actualDate) && !DATE.test(String(t.actualDate))) push(seed.path + '.actualDate', 'date-only required');
    const list = (key: string): string[] => {
      const value = t[key]; if (!Array.isArray(value)) { push(seed.path + '.' + key, 'expected string array'); return []; }
      return value.map((entry: any) => String(entry));
    };
    taskRows.push({ reqId: seed.reqId, phaseId: seed.phaseId, path: seed.path, raw: t,
      task: { id, phaseId: seed.phaseId, requirementId: seed.reqId, title: String(t.title ?? ''), state: t.state, ...(optionalText(t.plannedDate) ? { plannedDate: String(t.plannedDate) } : {}), ...(optionalText(t.actualDate) ? { actualDate: String(t.actualDate) } : {}), ownerIds: Object.freeze(list('ownerIds')), dependsOn: Object.freeze(list('dependsOn')), relatedDocumentIds: Object.freeze(list('relatedDocumentIds')), evidenceIds: Object.freeze(list('evidenceIds')), agentActivityIds: Object.freeze(list('agentActivityIds')) } });
  }
  const events: NextGenEvent[] = raw.events.map((item: any, i: number) => {
    const e = object(item); const at = `events[${i}]`; if (!e) { push(at, 'expected object'); return undefined as any; }
    const id = register(e.id, at); if (!text(e.type) || !text(e.label)) push(at, 'type/label required');
    if (optionalText(e.at) && !INSTANT.test(String(e.at))) push(at + '.at', 'invalid instant');
    return Object.freeze({ id, type: String(e.type ?? ''), label: String(e.label ?? ''), ...(optionalText(e.at) ? { at: String(e.at) } : {}), ...(optionalText(e.requirementId) ? { requirementId: String(e.requirementId) } : {}), ...(optionalText(e.objectId) ? { objectId: String(e.objectId) } : {}), ...(optionalText(e.source) ? { source: String(e.source) } : {}) });
  });
  const evidence: NextGenEvidence[] = raw.evidence.map((item: any, i: number) => {
    const e = object(item); const at = `evidence[${i}]`; if (!e) { push(at, 'expected object'); return undefined as any; }
    const id = register(e.id, at); if (!text(e.requirementId) || !text(e.label)) push(at, 'requirementId/label required');
    if (optionalText(e.observedAt) && !INSTANT.test(String(e.observedAt))) push(at + '.observedAt', 'invalid instant');
    if (e.version !== undefined && e.version !== null && !Number.isInteger(e.version)) push(at + '.version', 'integer required');
    return Object.freeze({ id, requirementId: String(e.requirementId ?? ''), label: String(e.label ?? ''), ...(optionalText(e.nodeId) ? { nodeId: String(e.nodeId) } : {}), ...(optionalText(e.taskId) ? { taskId: String(e.taskId) } : {}), ...(optionalText(e.observedAt) ? { observedAt: String(e.observedAt) } : {}), ...(optionalText(e.source) ? { source: String(e.source) } : {}), ...(Number.isInteger(e.version) ? { version: e.version } : {}) });
  });
  const agentActivities: NextGenAgentActivity[] = raw.agentActivities.map((item: any, i: number) => {
    const a = object(item); const at = `agentActivities[${i}]`; if (!a) { push(at, 'expected object'); return undefined as any; }
    const id = register(a.id, at); if (!text(a.agentId) || !text(a.agentName) || !text(a.activity) || !text(a.summary)) push(at, 'agentId/agentName/activity/summary required');
    if (!AGENT_STATUS.has(a.status)) push(at + '.status', 'invalid');
    if (optionalText(a.at) && !INSTANT.test(String(a.at))) push(at + '.at', 'invalid instant');
    return Object.freeze({ id, agentId: String(a.agentId ?? ''), agentName: String(a.agentName ?? ''), activity: String(a.activity ?? ''), status: a.status, summary: String(a.summary ?? ''), ...(optionalText(a.at) ? { at: String(a.at) } : {}), ...(optionalText(a.requirementId) ? { requirementId: String(a.requirementId) } : {}), ...(optionalText(a.objectId) ? { objectId: String(a.objectId) } : {}) });
  });
  const edgeIds = new Set<string>();
  const edges: NextGenEdge[] = raw.edges.map((item: any, i: number) => {
    const e = object(item); const at = `edges[${i}]`; if (!e) { push(at, 'expected object'); return undefined as any; }
    if (!text(e.id)) push(at + '.id', 'required'); else if (edgeIds.has(e.id)) push(at + '.id', 'duplicate edge id ' + e.id); else edgeIds.add(e.id);
    if (!text(e.from) || !text(e.to) || !text(e.kind)) push(at, 'from/to/kind required');
    return Object.freeze({ id: String(e.id ?? ''), from: String(e.from ?? ''), to: String(e.to ?? ''), kind: String(e.kind ?? ''), ...(optionalText(e.label) ? { label: String(e.label) } : {}) });
  });

  // Referential integrity checks (single transaction write is still guarded by store constraints).
  const requirementMap = new Map<string, any>();
  for (const row of requirements as any[]) {
    if (!row || !row.rawObject) continue;
    requirementMap.set(row.rawObject.id, row);
  }
  const taskIds = new Set(taskRows.map(row => row.task.id));
  const evidenceById = new Map(evidence.map(item => [item.id, item]));
  const docIds = new Set(documents.map(item => item.id));
  const peopleIds = new Set(people.map(item => item.id));
  for (const row of taskRows) {
    const { task, path } = row;
    if (!requirementMap.has(task.requirementId)) push(path, 'unknown requirement ' + task.requirementId);
    for (const owner of task.ownerIds) if (!peopleIds.has(owner)) push(path + '.ownerIds', 'unknown person ' + owner);
    for (const dep of task.dependsOn) if (!taskIds.has(dep)) push(path + '.dependsOn', 'unknown task ' + dep);
    if (task.dependsOn.includes(task.id)) push(path + '.dependsOn', 'task cannot depend on itself');
    for (const doc of task.relatedDocumentIds) if (!docIds.has(doc)) push(path + '.relatedDocumentIds', 'unknown document ' + doc);
    for (const ev of task.evidenceIds) if (!evidenceById.has(ev)) push(path + '.evidenceIds', 'unknown evidence ' + ev);
  }
  for (const req of requirements as any[]) {
    if (!req || !req.rawObject) continue;
    const obj = req.rawObject;
    for (const change of obj.changes) if (!DATE.test(change.prior) || !DATE.test(change.next)) push('requirement ' + obj.id + '.changes', 'dates invalid');
    for (const phaseRow of req.phaseRows) {
      const phase = phaseRow.phase; if (!phase) continue;
      const tasks = taskRows.filter(row => row.phaseId === phase.id).map(row => row.task);
      if (obj.nextNode && obj.nextNode.id === phase.id && obj.nextNode.title !== phase.title) push('requirement ' + obj.id + '.nextNode', 'title does not match phase');
    }
  }
  for (const ev of evidence) {
    if (!requirementMap.has(ev.requirementId)) push('evidence ' + ev.id, 'unknown requirement');
    const req: any = requirementMap.get(ev.requirementId);
    if (ev.nodeId && !phaseIds.has(ev.nodeId) && !taskIds.has(ev.nodeId)) push('evidence ' + ev.id + '.nodeId', 'unknown phase/task');
    if (ev.taskId && !taskIds.has(ev.taskId)) push('evidence ' + ev.id + '.taskId', 'unknown task');
    if (req && ev.nodeId && !ev.taskId) {
      const own = req.phaseRows.some((row: any) => row.phase?.id === ev.nodeId) || taskRows.some(row => row.task.id === ev.nodeId && row.reqId === ev.requirementId);
      if (!own) push('evidence ' + ev.id + '.nodeId', 'does not belong to requirement');
    }
  }
  for (const event of events) {
    if (event.requirementId && !requirementMap.has(event.requirementId)) push('event ' + event.id, 'unknown requirement');
    if (event.objectId && !ids.has(event.objectId)) push('event ' + event.id + '.objectId', 'unknown object');
  }
  for (const activity of agentActivities) {
    if (activity.requirementId && !requirementMap.has(activity.requirementId)) push('agent activity ' + activity.id, 'unknown requirement');
    if (activity.objectId && !ids.has(activity.objectId)) push('agent activity ' + activity.id + '.objectId', 'unknown object');
  }
  const edgesSeen = new Set<string>();
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) push('edge ' + edge.id, 'endpoint not found');
    if (edge.from === edge.to) push('edge ' + edge.id, 'self edge is not allowed');
    if (edgesSeen.has(edge.id)) push('edge ' + edge.id, 'duplicate'); else edgesSeen.add(edge.id);
    for (const taskId of taskRows.filter(row => row.task.id === edge.from || row.task.id === edge.to).map(row => row.task.id)) {
      if (!taskIds.has(taskId)) push('edge ' + edge.id, 'unknown task');
    }
  }
  if (errors.length) return { status: 'invalid', errors };

  const byId = <T extends { id: string }>(values: readonly T[]) => Object.freeze([...values].sort((a, b) => a.id.localeCompare(b.id)));
  const normalizedRequirements = byId((requirements as any[]).filter(Boolean).map(row => {
    const obj = row.rawObject;
    const phases = byId(row.phaseRows.filter(Boolean).map((phaseRow: any) => {
      const tasks = byId(taskRows.filter(taskRow => taskRow.phaseId === phaseRow.phase.id).map(taskRow => taskRow.task));
      return Object.freeze({ ...phaseRow.phase, tasks });
    }));
    return Object.freeze({ ...obj, phases });
  }));
  const observation: NextGenWorkspaceObservation = Object.freeze({
    schema: 'worknerve.nextgen.observation.v1',
    sourceRevision: raw.sourceRevision,
    observedAt: String(raw.observedAt),
    businessTimeZone: String(raw.businessTimeZone),
    requirements: normalizedRequirements,
    people: byId(people), documents: byId(documents), systems: byId(systems), events: byId(events),
    evidence: byId(evidence), agentActivities: byId(agentActivities), edges: byId(edges)
  });
  return { status: 'ok', observation };
}

export function computeNextGenStats(observation: Pick<NextGenSourceSnapshot, 'requirements' | 'people' | 'documents' | 'systems' | 'events' | 'evidence' | 'agentActivities' | 'edges'>): NextGenWorkspaceStats {
  let phases = 0; let tasks = 0;
  for (const requirement of observation.requirements) {
    phases += requirement.phases.length;
    for (const phase of requirement.phases) tasks += phase.tasks.length;
  }
  return Object.freeze({
    requirements: observation.requirements.length,
    activeRequirements: observation.requirements.filter(r => r.lifecycle === 'active').length,
    completedRequirements: observation.requirements.filter(r => r.lifecycle === 'completed').length,
    phases, tasks, people: observation.people.length, documents: observation.documents.length,
    systems: observation.systems.length, events: observation.events.length, evidence: observation.evidence.length,
    agentActivities: observation.agentActivities.length, edges: observation.edges.length
  });
}
