// Pure NextGen provider adapter: validates a structured synthetic observation
// and maps it to the canonical authorized-query observation. No I/O, storage,
// clock or host access lives here; the trusted runtime hashes/persists the result.
// Every date/instant/enum/version/string-array/reference is validated strictly;
// malformed facts never reach digest, version or SQLite.
import { nextGenScheduleIssue } from '@worknerve/contracts/nextgen';
import type {
  NextGenAgentActivity, NextGenBasis, NextGenCalendarDay, NextGenChange, NextGenDocument, NextGenEdge, NextGenEvent, NextGenEvidence,
  NextGenPerson, NextGenPhase, NextGenRequirement, NextGenSourceSnapshot, NextGenSystem, NextGenTask,
  NextGenTestSource, NextGenWorkspaceObservation, NextGenWorkspaceStats
} from '@worknerve/contracts/nextgen';

export type NextGenValidation =
  | Readonly<{ status: 'ok'; observation: NextGenWorkspaceObservation }>
  | Readonly<{ status: 'invalid'; errors: readonly string[] }>;

const COVERAGE = new Set(['complete', 'partial', 'unknown']);
const LIFECYCLE = new Set(['active', 'completed']);
const PHASE_STATE = new Set(['done', 'current', 'next', 'later', 'planned', 'unknown']);
const TASK_STATE = new Set(['planned', 'ready', 'active', 'blocked', 'done', 'cancelled', 'unknown']);
const AGENT_STATUS = new Set(['completed', 'active', 'queued', 'failed', 'unknown', 'pending-confirmation']);
const DATE_PARTS = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT_PARTS = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;
const MIN_YEAR = 1970;
const MAX_YEAR = 2100;

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}
function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}
/** Real Gregorian date-only value, year 1970..2100; returns canonical original string or undefined. */
export function parseNextGenDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = DATE_PARTS.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12) return undefined;
  if (day < 1 || day > daysInMonth(year, month)) return undefined;
  return value;
}
/** Real instant with calendar/time/offset validation; normalized deterministically to UTC (seconds, optional ms). */
export function parseNextGenInstant(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = INSTANT_PARTS.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  const hour = Number(match[4]); const minute = Number(match[5]); const second = Number(match[6]);
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12) return undefined;
  if (day < 1 || day > daysInMonth(year, month)) return undefined;
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const ms = match[7] === undefined ? 0 : Number(match[7].padEnd(3, '0'));
  let offsetMinutes = 0;
  if (match[8] !== 'Z') {
    const sign = match[8][0] === '+' ? 1 : -1;
    const oh = Number(match[8].slice(1, 3)); const om = Number(match[8].slice(4, 6));
    if (oh > 14 || om > 59 || (oh === 14 && om !== 0)) return undefined;
    offsetMinutes = sign * (oh * 60 + om);
  }
  const epoch = Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMinutes * 60000;
  const utc = new Date(epoch);
  if (!Number.isFinite(epoch) || utc.getUTCFullYear() < MIN_YEAR || utc.getUTCFullYear() > MAX_YEAR + 1) return undefined;
  const base = utc.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return ms === 0 ? base.replace('.000Z', 'Z') : base;
}
export function isValidNextGenTimeZone(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim().length === 0) return undefined;
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
    return typeof resolved === 'string' && resolved.length > 0 ? resolved : undefined;
  } catch { return undefined; }
}

export function canonicalJsonText(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(item => canonicalJsonText(item)).join(',') + ']';
  const object = value as Record<string, unknown>;
  return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + canonicalJsonText(object[key])).join(',') + '}';
}
function object(value: unknown): Record<string, any> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
}

/** Shared by inline providers and independent subscriptions. A date may
 * not be both a rest day and a make-up workday, even across duplicate rows. */
export function parseCalendarDays(input: unknown): readonly NextGenCalendarDay[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const taken = new Set<string>(), days: NextGenCalendarDay[] = [];
  for (const value of input) {
    const item = object(value), date = parseNextGenDate(item?.date);
    if (!item || !date || taken.has(date) || (item.kind !== 'holiday' && item.kind !== 'workday')
      || typeof item.label !== 'string' || !item.label.trim()) return undefined;
    taken.add(date);
    days.push(Object.freeze({ date, label: item.label, kind: item.kind }));
  }
  return Object.freeze(days.sort((a, b) => a.date.localeCompare(b.date)));
}

export function validateAndMapNextGenObservation(input: unknown): NextGenValidation {
  const errors: string[] = [];
  const push = (path: string, problem: string) => { if (errors.length < 120) errors.push(path + ': ' + problem); };
  const raw = object(input);
  if (!raw) return { status: 'invalid', errors: ['observation: expected object'] };
  if (raw.schema !== 'worknerve.nextgen.source.v1') push('schema', 'expected worknerve.nextgen.source.v1');
  if (!Number.isSafeInteger(raw.sourceRevision) || raw.sourceRevision < 1) push('sourceRevision', 'expected positive safe integer');
  const timeZone = isValidNextGenTimeZone(raw.businessTimeZone);
  if (!timeZone) push('businessTimeZone', 'expected valid IANA time zone');
  const observedAt = parseNextGenInstant(raw.observedAt);
  if (!observedAt) push('observedAt', 'expected real ISO instant with valid calendar, time, offset');
  for (const key of ['requirements', 'people', 'documents', 'systems', 'events', 'evidence', 'agentActivities', 'edges']) {
    if (!Array.isArray(raw[key])) push(key, 'expected array');
  }
  if (errors.length) return { status: 'invalid', errors };

  // Strict scalar readers: never coerce objects/numbers through String().
  const str = (value: unknown, path: string, optional = false): string | undefined => {
    if (optional && (value === undefined || value === null)) return undefined;
    if (typeof value !== 'string' || value.trim().length === 0) { push(path, 'expected non-empty string'); return undefined; }
    return value;
  };
  const dateOpt = (value: unknown, path: string): string | undefined => {
    if (value === undefined || value === null) return undefined;
    const parsed = parseNextGenDate(value); if (!parsed) push(path, 'expected real YYYY-MM-DD date (Gregorian, 1970..2100)');
    return parsed;
  };
  const instantOpt = (value: unknown, path: string): string | undefined => {
    if (value === undefined || value === null) return undefined;
    const parsed = parseNextGenInstant(value); if (!parsed) push(path, 'expected real ISO instant with valid date/time/offset');
    return parsed;
  };
  const stringArray = (value: unknown, path: string, allowEmpty = true): string[] => {
    if (!Array.isArray(value)) { push(path, 'expected array of non-empty strings'); return []; }
    if (!allowEmpty && value.length === 0) push(path, 'expected at least one non-empty string');
    const out: string[] = [];
    value.forEach((entry, index) => {
      if (typeof entry !== 'string' || entry.trim().length === 0) push(path + '[' + index + ']', 'expected non-empty string');
      else out.push(entry);
    });
    return out;
  };
  const uniqueStrings = (values: readonly string[]): readonly string[] => Object.freeze([...new Set(values)]);

  const calendar = raw.calendar === undefined ? [] : parseCalendarDays(raw.calendar);
  if (!calendar) push('calendar', 'expected unique real dates, a holiday or workday and a label');
  const ids = new Set<string>();
  const idTypes = new Map<string, string>();
  const register = (id: unknown, path: string, type: string): string => {
    if (typeof id !== 'string' || id.trim().length === 0) { push(path + '.id', 'expected non-empty string'); return ''; }
    if (ids.has(id)) push(path + '.id', 'duplicate global object id ' + id + ' (already ' + idTypes.get(id) + ', now ' + type + ')');
    else { ids.add(id); idTypes.set(id, type); }
    return id;
  };

  const people: NextGenPerson[] = raw.people.map((item: any, i: number) => {
    const p = object(item); const at = `people[${i}]`; if (!p) { push(at, 'expected object'); return undefined as any; }
    const id = register(p.id, at, 'person');
    const name = str(p.name, at + '.name'); const role = str(p.role, at + '.role'); const title = str(p.title, at + '.title');
    const team = str(p.team, at + '.team', true);
    return Object.freeze({ id, name: name ?? '', role: role ?? '', title: title ?? '', ...(team !== undefined ? { team } : {}) });
  });
  const documents: NextGenDocument[] = raw.documents.map((item: any, i: number) => {
    const d = object(item); const at = `documents[${i}]`; if (!d) { push(at, 'expected object'); return undefined as any; }
    const id = register(d.id, at, 'document');
    const title = str(d.title, at + '.title'); const kind = str(d.kind, at + '.kind'); const version = str(d.version, at + '.version');
    const updatedAt = instantOpt(d.updatedAt, at + '.updatedAt');
    const text = str(d.text, at + '.text', true);
    const links = stringArray(d.links, at + '.links');
    return Object.freeze({ id, title: title ?? '', kind: kind ?? '', version: version ?? '', ...(updatedAt !== undefined ? { updatedAt } : {}), ...(text !== undefined ? { text } : {}), links: uniqueStrings(links) });
  });
  const systems: NextGenSystem[] = raw.systems.map((item: any, i: number) => {
    const s = object(item); const at = `systems[${i}]`; if (!s) { push(at, 'expected object'); return undefined as any; }
    const id = register(s.id, at, 'system');
    const name = str(s.name, at + '.name'); const kind = str(s.kind, at + '.kind');
    return Object.freeze({ id, name: name ?? '', kind: kind ?? '' });
  });

  const taskSeed: Array<{ reqId: string; phaseId: string; raw: any; path: string }> = [];
  const phaseIds = new Set<string>();
  const requirements: NextGenRequirement[] = raw.requirements.map((item: any, i: number) => {
    const r = object(item); const at = `requirements[${i}]`; if (!r) { push(at, 'expected object'); return undefined as any; }
    const id = register(r.id, at, 'requirement');
    const title = str(r.title, at + '.title');
    if (!LIFECYCLE.has(r.lifecycle)) push(at + '.lifecycle', 'invalid lifecycle enum');
    if (!COVERAGE.has(r.coverage)) push(at + '.coverage', 'invalid coverage enum');
    const limitations = stringArray(r.limitations, at + '.limitations', r.coverage === 'complete');
    if (r.coverage !== 'complete' && Array.isArray(r.limitations) && r.limitations.length === 0) push(at + '.limitations', 'non-complete requirements need explicit limitations');
    const originalPlan = parseNextGenDate(r.originalPlan); if (!originalPlan) push(at + '.originalPlan', 'expected real YYYY-MM-DD date');
    const currentPlan = parseNextGenDate(r.currentPlan); if (!currentPlan) push(at + '.currentPlan', 'expected real YYYY-MM-DD date');
    if (!COVERAGE.has(r.scheduleCoverage)) push(at + '.scheduleCoverage', 'invalid coverage enum');
    if (!Array.isArray(r.changes)) push(at + '.changes', 'expected array');
    const changeIds = new Set<string>();
    const changes: NextGenChange[] = (Array.isArray(r.changes) ? r.changes : []).map((rawChange: any, ci: number) => {
      const c = object(rawChange); const cp = `${at}.changes[${ci}]`;
      if (!c) { push(cp, 'expected object'); return undefined as any; }
      const prior = parseNextGenDate(c.prior); const next = parseNextGenDate(c.next);
      if (!prior) push(cp + '.prior', 'expected real YYYY-MM-DD date');
      if (!next) push(cp + '.next', 'expected real YYYY-MM-DD date');
      const occurredAtVal = instantOpt(c.occurredAt, cp + '.occurredAt');
      let basis: NextGenBasis | undefined;
      if (c.basis !== undefined && c.basis !== null) {
        const b = object(c.basis);
        if (!b) push(cp + '.basis', 'expected object');
        else {
          const bid = str(b.id, cp + '.basis.id'); const blabel = str(b.label, cp + '.basis.label');
          const observed = instantOpt(b.observedAt, cp + '.basis.observedAt');
          const source = str(b.source, cp + '.basis.source', true);
          let bversion: number | undefined;
          if (b.version !== undefined && b.version !== null) {
            if (!Number.isSafeInteger(b.version) || b.version < 0) push(cp + '.basis.version', 'expected non-negative safe integer');
            else bversion = b.version;
          }
          basis = Object.freeze({ id: bid ?? '', label: blabel ?? '', ...(observed !== undefined ? { observedAt: observed } : {}), ...(source !== undefined ? { source } : {}), ...(bversion !== undefined ? { version: bversion } : {}) });
        }
      }
      // Identical occurrences must never acquire two ordered locators.
      // Compare normalized instants, including equivalent zone offsets.
      const identity = JSON.stringify([basis?.id, occurredAtVal, prior, next]);
      if (changeIds.has(identity)) push(cp, 'duplicate change occurrence');
      changeIds.add(identity);
      return Object.freeze({ prior: prior ?? '', next: next ?? '', ...(occurredAtVal !== undefined ? { occurredAt: occurredAtVal } : {}), ...(basis !== undefined ? { basis } : {}) });
    });
    if (originalPlan && currentPlan && changes.every(Boolean)) {
      const issue = nextGenScheduleIssue({ originalPlan, currentPlan, changes, scheduleCoverage: r.scheduleCoverage });
      if (issue) push(at + '.' + issue.path, issue.message);
    }
    let nextNode: NextGenRequirement['nextNode'] = null;
    if (r.nextNode !== undefined && r.nextNode !== null) {
      const n = object(r.nextNode);
      if (!n) push(at + '.nextNode', 'expected object or null');
      else {
        const nid = str(n.id, at + '.nextNode.id'); const ntitle = str(n.title, at + '.nextNode.title');
        const ndate = dateOpt(n.plannedDate, at + '.nextNode.plannedDate');
        const nstate = str(n.state, at + '.nextNode.state', true);
        nextNode = Object.freeze({ id: nid ?? '', title: ntitle ?? '', ...(ndate !== undefined ? { plannedDate: ndate } : {}), ...(nstate !== undefined ? { state: nstate } : {}) });
      }
    }
    if (!Array.isArray(r.phases)) push(at + '.phases', 'expected array');
    const phases: NextGenPhase[] = (Array.isArray(r.phases) ? r.phases : []).map((rawPhase: any, pi: number) => {
      const p = object(rawPhase); const pp = `${at}.phases[${pi}]`; if (!p) { push(pp, 'expected object'); return undefined as any; }
      const pid = register(p.id, pp, 'phase');
      if (pid) phaseIds.add(pid);
      const ptitle = str(p.title, pp + '.title'); const pkind = str(p.kind, pp + '.kind');
      if (!PHASE_STATE.has(p.state)) push(pp + '.state', 'invalid phase state enum');
      const pplanned = dateOpt(p.plannedDate, pp + '.plannedDate'); const pactual = dateOpt(p.actualDate, pp + '.actualDate');
      if (!Array.isArray(p.tasks)) push(pp + '.tasks', 'expected array');
      const tasks = (Array.isArray(p.tasks) ? p.tasks : []).map((rawTask: any, ti: number) => {
        const t = object(rawTask); const tp = `${pp}.tasks[${ti}]`; if (!t) { push(tp, 'expected object'); return undefined; }
        taskSeed.push({ reqId: id, phaseId: pid || '', raw: t, path: tp });
        return undefined;
      }).filter(Boolean) as any[];
      return { phase: { id: pid || '', requirementId: id, title: ptitle ?? '', kind: pkind ?? '', state: p.state, ...(pplanned !== undefined ? { plannedDate: pplanned } : {}), ...(pactual !== undefined ? { actualDate: pactual } : {}), tasks: [] as NextGenTask[] }, path: pp, raw: p };
    });
    return { rawObject: { id, title: title ?? '', lifecycle: r.lifecycle, coverage: r.coverage, limitations: Object.freeze(limitations), ...(originalPlan !== undefined ? { originalPlan } : {}), ...(currentPlan !== undefined ? { currentPlan } : {}), scheduleCoverage: r.scheduleCoverage, changes: Object.freeze(changes), nextNode, phases }, phaseRows: phases } as any;
  });

  // Register task ids, then validate references after all ids are known.
  const taskRows: Array<{ task: NextGenTask; reqId: string; phaseId: string; raw: any; path: string }> = [];
  for (const seed of taskSeed) {
    const t = seed.raw; const tp = seed.path; const id = register(t.id, tp, 'task');
    const title = str(t.title, tp + '.title');
    if (!TASK_STATE.has(t.state)) push(tp + '.state', 'invalid task state enum');
    const planned = dateOpt(t.plannedDate, tp + '.plannedDate'); const actual = dateOpt(t.actualDate, tp + '.actualDate');
    const ownerIds = stringArray(t.ownerIds, tp + '.ownerIds');
    const dependsOn = stringArray(t.dependsOn, tp + '.dependsOn');
    const relatedDocumentIds = stringArray(t.relatedDocumentIds, tp + '.relatedDocumentIds');
    const evidenceIds = stringArray(t.evidenceIds, tp + '.evidenceIds');
    const agentActivityIds = stringArray(t.agentActivityIds, tp + '.agentActivityIds');
    taskRows.push({ reqId: seed.reqId, phaseId: seed.phaseId, path: tp, raw: t,
      task: Object.freeze({ id, phaseId: seed.phaseId, requirementId: seed.reqId, title: title ?? '', state: t.state, ...(planned !== undefined ? { plannedDate: planned } : {}), ...(actual !== undefined ? { actualDate: actual } : {}), ownerIds: uniqueStrings(ownerIds), dependsOn: uniqueStrings(dependsOn), relatedDocumentIds: uniqueStrings(relatedDocumentIds), evidenceIds: uniqueStrings(evidenceIds), agentActivityIds: uniqueStrings(agentActivityIds) }) });
  }
  const testSources = new Map<string, NextGenTestSource>();
  if (raw.testSources !== undefined) {
    if (!Array.isArray(raw.testSources)) push('testSources', 'expected array');
    else for (const [index, value] of raw.testSources.entries()) {
      const path = 'testSources[' + index + ']';
      const item = object(value);
      const source = str(item?.source, path + '.source');
      const seen = parseNextGenInstant(item?.observedAt);
      if (!source || testSources.has(source) || !seen || Date.parse(seen) > Date.parse(observedAt!)
          || (item?.state !== 'current' && item?.state !== 'disconnected')) {
        push(path, 'expected unique source with known coverage and observation time');
      } else testSources.set(source, Object.freeze({ source, observedAt: seen, state: item.state }));
    }
  }
  const events: NextGenEvent[] = raw.events.map((item: any, i: number) => {
    const e = object(item); const at = `events[${i}]`; if (!e) { push(at, 'expected object'); return undefined as any; }
    const id = register(e.id, at, 'event');
    const type = str(e.type, at + '.type'); const label = str(e.label, at + '.label');
    const time = instantOpt(e.at, at + '.at');
    const requirementId = str(e.requirementId, at + '.requirementId', true);
    const objectId = str(e.objectId, at + '.objectId', true);
    const source = str(e.source, at + '.source', true);
    const environment = str(e.environment, at + '.environment', true);
    const version = str(e.version, at + '.version', true);
    const phaseId = str(e.phaseId, at + '.phaseId', true);
    const targetId = str(e.targetId, at + '.targetId', true);
    const attemptId = str(e.attemptId, at + '.attemptId', true);
    if (e.taskStateAtEvent !== undefined && (type !== 'task-progress' || !TASK_STATE.has(e.taskStateAtEvent)))
      push(at + '.taskStateAtEvent', 'expected a reported state on a task progress event');
    return Object.freeze({ id, type: type ?? '', label: label ?? '',
      ...(phaseId && { phaseId }), ...(targetId && { targetId }), ...(attemptId && { attemptId }),
      ...(e.taskStateAtEvent !== undefined ? { taskStateAtEvent: e.taskStateAtEvent } : {}), ...(time !== undefined ? { at: time } : {}), ...(requirementId !== undefined ? { requirementId } : {}), ...(objectId !== undefined ? { objectId } : {}), ...(source !== undefined ? { source } : {}), ...(environment !== undefined ? { environment } : {}), ...(version !== undefined ? { version } : {}) });
  });
  const evidence: NextGenEvidence[] = raw.evidence.map((item: any, i: number) => {
    const e = object(item); const at = `evidence[${i}]`; if (!e) { push(at, 'expected object'); return undefined as any; }
    const id = register(e.id, at, 'evidence');
    const requirementId = str(e.requirementId, at + '.requirementId'); const label = str(e.label, at + '.label');
    const observed = instantOpt(e.observedAt, at + '.observedAt');
    const nodeId = str(e.nodeId, at + '.nodeId', true); const taskId = str(e.taskId, at + '.taskId', true); const source = str(e.source, at + '.source', true);
    let version: number | undefined;
    if (e.version !== undefined && e.version !== null) {
      if (!Number.isSafeInteger(e.version) || e.version < 0) push(at + '.version', 'expected non-negative safe integer'); else version = e.version;
    }
    return Object.freeze({ id, requirementId: requirementId ?? '', label: label ?? '', ...(nodeId !== undefined ? { nodeId } : {}), ...(taskId !== undefined ? { taskId } : {}), ...(observed !== undefined ? { observedAt: observed } : {}), ...(source !== undefined ? { source } : {}), ...(version !== undefined ? { version } : {}) });
  });
  const agentActivities: NextGenAgentActivity[] = raw.agentActivities.map((item: any, i: number) => {
    const a = object(item); const at = `agentActivities[${i}]`; if (!a) { push(at, 'expected object'); return undefined as any; }
    const id = register(a.id, at, 'agentActivity');
    const agentId = str(a.agentId, at + '.agentId'); const agentName = str(a.agentName, at + '.agentName');
    const activity = str(a.activity, at + '.activity'); const summary = str(a.summary, at + '.summary');
    if (!AGENT_STATUS.has(a.status)) push(at + '.status', 'invalid agent status enum');
    const time = instantOpt(a.at, at + '.at');
    const requirementId = str(a.requirementId, at + '.requirementId', true); const objectId = str(a.objectId, at + '.objectId', true);
    return Object.freeze({ id, agentId: agentId ?? '', agentName: agentName ?? '', activity: activity ?? '', status: a.status, summary: summary ?? '', ...(time !== undefined ? { at: time } : {}), ...(requirementId !== undefined ? { requirementId } : {}), ...(objectId !== undefined ? { objectId } : {}) });
  });
  const edgeIds = new Set<string>();
  const edges: NextGenEdge[] = raw.edges.map((item: any, i: number) => {
    const e = object(item); const at = `edges[${i}]`; if (!e) { push(at, 'expected object'); return undefined as any; }
    const id = str(e.id, at + '.id');
    if (id) { if (edgeIds.has(id)) push(at + '.id', 'duplicate edge id ' + id); else edgeIds.add(id); }
    const from = str(e.from, at + '.from'); const to = str(e.to, at + '.to'); const kind = str(e.kind, at + '.kind'); const label = str(e.label, at + '.label', true);
    if (from && to && from === to) push(at, 'self edge is not allowed');
    return Object.freeze({ id: id ?? '', from: from ?? '', to: to ?? '', kind: kind ?? '', ...(label !== undefined ? { label } : {}) });
  });

  // ---- Referential / semantic integrity checks ---------------------------------
  const requirementMap = new Map<string, any>();
  for (const row of requirements as any[]) if (row?.rawObject) requirementMap.set(row.rawObject.id, row);
  const taskById = new Map<string, NextGenTask>(taskRows.map(row => [row.task.id, row.task]));
  const taskRowById = new Map(taskRows.map(row => [row.task.id, row]));
  const phaseById = new Map<string, NextGenPhase>();
  const phaseReq = new Map<string, string>();
  for (const req of requirements as any[]) {
    if (!req?.rawObject) continue;
    for (const phaseRow of req.phaseRows) {
      if (!phaseRow?.phase) continue;
      phaseById.set(phaseRow.phase.id, phaseRow.phase); phaseReq.set(phaseRow.phase.id, req.rawObject.id);
    }
  }
  const evidenceById = new Map(evidence.map(item => [item.id, item]));
  const docIds = new Set(documents.map(item => item.id));
  const peopleIds = new Set(people.map(item => item.id));
  const activityById = new Map(agentActivities.map(item => [item.id, item]));
  const eventById = new Map(events.map(item => [item.id, item]));
  const taskIds = new Set(taskById.keys());
  const requirementIds = new Set(requirementMap.keys());

  // Documents: links are typed object references in this contract and must all exist (no free-text URLs).
  for (const doc of documents) {
    for (const link of doc.links) if (!ids.has(link)) push('document ' + doc.id + '.links', 'unknown object reference ' + link);
  }
  for (const row of taskRows) {
    const { task, path } = row;
    if (!requirementIds.has(task.requirementId)) push(path, 'unknown requirement ' + task.requirementId);
    for (const owner of task.ownerIds) if (!peopleIds.has(owner)) push(path + '.ownerIds', 'unknown person ' + owner);
    for (const dep of task.dependsOn) {
      if (!taskIds.has(dep)) push(path + '.dependsOn', 'unknown task ' + dep);
      if (dep === task.id) push(path + '.dependsOn', 'task cannot depend on itself');
    }
    for (const doc of task.relatedDocumentIds) if (!docIds.has(doc)) push(path + '.relatedDocumentIds', 'unknown document ' + doc);
    for (const evId of task.evidenceIds) {
      const ev = evidenceById.get(evId);
      if (!ev) { push(path + '.evidenceIds', 'unknown evidence ' + evId); continue; }
      if (ev.requirementId !== task.requirementId) push(path + '.evidenceIds', 'evidence ' + evId + ' belongs to another requirement');
      if (ev.taskId !== task.id && ev.nodeId !== task.id) push(path + '.evidenceIds', 'evidence ' + evId + ' does not reference this task');
    }
    for (const activityId of task.agentActivityIds) {
      const activity = activityById.get(activityId);
      if (!activity) { push(path + '.agentActivityIds', 'unknown agent activity ' + activityId); continue; }
      if (activity.requirementId !== task.requirementId) push(path + '.agentActivityIds', 'agent activity ' + activityId + ' belongs to another requirement');
      if (activity.objectId !== task.id) push(path + '.agentActivityIds', 'agent activity ' + activityId + ' does not reference this task');
    }
  }
  for (const req of requirements as any[]) {
    if (!req?.rawObject) continue;
    const obj = req.rawObject;
    const seenPhase = new Set<string>();
    for (const phaseRow of req.phaseRows) {
      const phase = phaseRow.phase; if (!phase) continue;
      if (seenPhase.has(phase.id)) push('requirement ' + obj.id, 'duplicate phase in requirement'); seenPhase.add(phase.id);
    }
    if (obj.nextNode !== null) {
      const node = obj.nextNode;
      if (!phaseById.has(node.id)) push('requirement ' + obj.id + '.nextNode', 'unknown phase ' + node.id);
      else if (phaseReq.get(node.id) !== obj.id) push('requirement ' + obj.id + '.nextNode', 'phase ' + node.id + ' belongs to another requirement');
      else {
        const target = phaseById.get(node.id)!;
        if (node.title !== target.title) push('requirement ' + obj.id + '.nextNode', 'title does not match referenced phase');
        if (node.plannedDate !== target.plannedDate) push('requirement ' + obj.id + '.nextNode', 'plannedDate does not match referenced phase');
        if (node.state !== undefined && node.state !== target.state) push('requirement ' + obj.id + '.nextNode', 'state does not match referenced phase');
      }
    }
  }
  for (const ev of evidence) {
    if (!requirementIds.has(ev.requirementId)) { push('evidence ' + ev.id, 'unknown requirement ' + ev.requirementId); continue; }
    let ownTask: NextGenTask | undefined;
    if (ev.taskId !== undefined) {
      ownTask = taskById.get(ev.taskId);
      if (!ownTask) push('evidence ' + ev.id + '.taskId', 'unknown task ' + ev.taskId);
      else if (ownTask.requirementId !== ev.requirementId) push('evidence ' + ev.id + '.taskId', 'task belongs to another requirement');
    }
    if (ev.nodeId !== undefined) {
      const isPhase = phaseById.has(ev.nodeId);
      const isTask = taskById.has(ev.nodeId);
      if (!isPhase && !isTask) push('evidence ' + ev.id + '.nodeId', 'unknown phase/task ' + ev.nodeId);
      else if (isPhase) {
        if (phaseReq.get(ev.nodeId) !== ev.requirementId) push('evidence ' + ev.id + '.nodeId', 'phase belongs to another requirement');
        if (ownTask && ownTask.phaseId !== ev.nodeId) push('evidence ' + ev.id + '.nodeId', 'phase does not contain evidence task');
      } else {
        const nodeTask = taskById.get(ev.nodeId)!;
        if (nodeTask.requirementId !== ev.requirementId) push('evidence ' + ev.id + '.nodeId', 'task belongs to another requirement');
        if (ev.taskId !== undefined && ev.taskId !== ev.nodeId) push('evidence ' + ev.id + '.nodeId', 'nodeId/taskId disagree for task evidence');
      }
    }
    if (ev.taskId === undefined && ev.nodeId === undefined) {
      // Requirement-level evidence is allowed, but if it is referenced by a task its taskId/nodeId
      // must reference that task; that reciprocal check is enforced in the task loop.
    }
  }
  const attempts = new Set<string>();
  for (const event of events) {
    if (event.requirementId !== undefined && !requirementIds.has(event.requirementId)) push('event ' + event.id, 'unknown requirement ' + event.requirementId);
    const feed = event.source && testSources.get(event.source);
    if (feed && event.at && (event.type === 'test-passed' || event.type === 'test-failed') &&
        Date.parse(event.at) > Date.parse(feed.observedAt)) push('event ' + event.id, 'test exceeds its source observation');
    if (event.phaseId || event.targetId || event.attemptId) {
      const task = event.objectId && taskById.get(event.objectId);
      if (!task || task.requirementId !== event.requirementId || !event.at || !event.source ||
          (event.type !== 'test-passed' && event.type !== 'test-failed') ||
          phaseById.get(task.phaseId)?.kind !== 'verification' || (event.phaseId && event.phaseId !== task.phaseId)) {
        push('event ' + event.id, 'test identity must match the observed test, phase and requirement');
      } else if (event.attemptId) {
        if (!event.targetId || !event.phaseId || (testSources.size && !feed))
          push('event ' + event.id, 'source attempt needs a bound phase, target and source');
        // The upstream number is local to its source and target. A second
        // global event cannot turn the same attempt into a successful retry.
        const key = JSON.stringify([event.source, task.phaseId, task.id, event.targetId, event.attemptId]);
        if (attempts.has(key)) push('event ' + event.id, 'duplicate test attempt');
        attempts.add(key);
      }
    }
    if (event.taskStateAtEvent !== undefined) {
      const own = event.objectId && taskById.get(event.objectId);
      if (!own || own.requirementId !== event.requirementId || !event.at)
        push('event ' + event.id, 'task state needs its matching task, requirement and occurrence time');
    }
    if (event.objectId !== undefined && !ids.has(event.objectId)) push('event ' + event.id + '.objectId', 'unknown object ' + event.objectId);
  }
  for (const activity of agentActivities) {
    if (activity.requirementId !== undefined && !requirementIds.has(activity.requirementId)) push('agent activity ' + activity.id, 'unknown requirement ' + activity.requirementId);
    if (activity.objectId !== undefined && !ids.has(activity.objectId)) push('agent activity ' + activity.id + '.objectId', 'unknown object ' + activity.objectId);
    if (activity.requirementId !== undefined && activity.objectId !== undefined) {
      const task = taskById.get(activity.objectId);
      if (task && task.requirementId !== activity.requirementId) push('agent activity ' + activity.id, 'requirementId/objectId belong to different requirements');
      const phase = phaseById.get(activity.objectId);
      if (phase && phaseReq.get(activity.objectId) !== activity.requirementId) push('agent activity ' + activity.id, 'requirementId/objectId belong to different requirements');
    }
  }
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) push('edge ' + edge.id, 'endpoint not found');
  }
  // Evidence referenced by a task must reciprocate requirement/task/node compatibility even when only nodeId was set.
  for (const ev of evidence) {
    if (ev.taskId !== undefined && taskIds.has(ev.taskId)) {
      const ownerTask = taskById.get(ev.taskId)!;
      if (!ownerTask.evidenceIds.includes(ev.id)) push('evidence ' + ev.id, 'taskId references task ' + ownerTask.id + ' whose evidenceIds does not include it');
    }
    if (ev.taskId !== undefined && !taskIds.has(ev.taskId)) { /* already pushed */ }
  }
  if (errors.length) return { status: 'invalid', errors };

  const byId = <T extends { id: string }>(values: readonly T[]) => Object.freeze([...values].sort((a, b) => a.id.localeCompare(b.id)));
  const normalizedRequirements = byId((requirements as any[]).filter(Boolean).map(row => {
    const obj = row.rawObject;
    const phases = byId(row.phaseRows.filter(Boolean).map((phaseRow: any) => {
      const tasks = byId(taskRows.filter(taskRow => taskRow.phaseId === phaseRow.phase.id).map(taskRow => taskRow.task));
      return Object.freeze({ ...phaseRow.phase, tasks });
    }));
    return Object.freeze({ ...obj, limitations: Object.freeze(obj.limitations), changes: Object.freeze(obj.changes), phases });
  }));
  const observation: NextGenWorkspaceObservation = Object.freeze({
    schema: 'worknerve.nextgen.observation.v1',
    sourceRevision: raw.sourceRevision,
    observedAt: observedAt as string,
    businessTimeZone: timeZone as string,
    ...(testSources.size && { testSources: Object.freeze([...testSources.values()].sort((a, b) => a.source.localeCompare(b.source))) }),
    ...(calendar?.length ? { calendar } : {}),
    requirements: normalizedRequirements,
    people: byId(people), documents: byId(documents), systems: byId(systems), events: byId(events),
    evidence: byId(evidence), agentActivities: byId(agentActivities), edges: byId(edges)
  });
  return { status: 'ok', observation };
}

/** The explicit test feeds publish complete, cumulative attempt logs.
 * An unavailable feed may keep its last observation, never silently drop a
 * failure or replace it with a different outcome under the same number. */
export function continuesTestFeeds(prior: Pick<NextGenWorkspaceObservation, 'testSources' | 'events'>, next: NextGenWorkspaceObservation) {
  if (!prior.testSources?.length) return true;
  const feeds = new Map(next.testSources?.map(s => [s.source, s]));
  for (const old of prior.testSources) {
    const current = feeds.get(old.source);
    if (!current || Date.parse(current.observedAt) < Date.parse(old.observedAt) ||
        (old.state === 'disconnected' && current.state === 'current' &&
          Date.parse(current.observedAt) === Date.parse(old.observedAt))) return false;
  }
  const events = new Map(next.events.map(e => [e.id, e]));
  for (const old of prior.events) {
    if (!old.attemptId) continue;
    const run = events.get(old.id);
    if (!run || run.source !== old.source || run.attemptId !== old.attemptId || run.type !== old.type ||
        run.phaseId !== old.phaseId || run.objectId !== old.objectId || run.requirementId !== old.requirementId ||
        run.targetId !== old.targetId || run.at !== old.at || run.environment !== old.environment || run.version !== old.version)
      return false;
  }
  return true;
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
