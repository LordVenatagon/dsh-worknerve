import { dayCount, language, msg, term } from '../i18n/locale.ts';
import { nextGenScheduleIssue } from '@worknerve/contracts/nextgen';
import type {
  NextGenCalendarEntry, NextGenRequirement, NextGenPhase, NextGenStandaloneTask, NextGenTask, NextGenTestCheck, NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';

export type Snapshot = NextGenWorkspaceSnapshot;
/** Optional authenticated viewer binding. Personal work never comes from a
 * guess about the display name; the host supplies this synthetic/real context. */
export type Viewer = Readonly<{ personId: string; binding: string; label?: string; calendarSimulation?: true; nativeSession?: true }>;
export type Req = NextGenRequirement;
export type Phase = NextGenPhase;
export type Task = NextGenTask;
export type StandaloneTask = NextGenStandaloneTask;
export type Kind = 'requirement' | 'phase' | 'task' | 'standalone' | 'document' | 'person' | 'system'
  | 'evidence' | 'activity' | 'agent' | 'event' | 'change';
export type Target = { kind: Kind; id: string; req?: string; recommendedFrom?: string; cluster?: Target[]; match?: string; revision?: string };
export type Filter = 'active' | 'completed' | 'changed' | 'late' | 'blocked' | 'all';
export type Place = Target & { title: string; subtitle: string; keywords: string; snippet?: string };
export const kinds: Record<Kind, string> = {
  requirement: '需求', phase: '阶段', task: '任务', standalone: '独立待办', document: '交付物', person: '人员',
  system: '系统', evidence: '证据', activity: 'Agent 活动', agent: 'Agent', event: '事件', change: '改期记录'
};
export const taskState = {
  active: '进行中', ready: '待开始', blocked: '受阻', done: '已完成',
  planned: '计划中', cancelled: '已取消', unknown: '状态未知'
};
const testLabels = { passed: '通过', failed: '未通过', mixed: '结果不一致', unresolved: '结果待核' } as const;
const resultLabels = { ...taskState, ...testLabels };
export const phaseState = {
  done: '已完成', current: '当前', next: '下一步', later: '后续', planned: '计划', unknown: '状态未知'
};
export const activityState = {
  active: '进行中', queued: '排队中', completed: '已完成', failed: '失败', unknown: '未知',
  'pending-confirmation': '待确认'
};
export const coverage = { complete: '完整', unknown: '未知', partial: '不完整' };
export const dayMs = 86_400_000;
// A business date is a calendar coordinate, not the UTC instant of observation.
// Place date-only marks in the middle of their day, timed events at their wall time.
export const day = (date: string) => Date.parse(date + 'T00:00:00Z') / dayMs + .5;
export const iso = (n: number) => new Date(Math.floor(n) * dayMs).toISOString().slice(0, 10);
export const md = (date?: string) => date ? date.slice(5).replace('-', '/') : msg('日期未知');
export const daysBetween = (a: string, b: string) => day(b) - day(a);
export const changeLabel = (a: string, b: string) => {
  const n = daysBetween(a, b);
  if (n && language() === 'en') return dayCount(Math.abs(n)) + (n > 0 ? ' later' : ' earlier');
  return n === 0 ? msg('回到原计划') : `${n > 0 ? msg('推迟') : msg('提前')} ${dayCount(Math.abs(n))}`;
};
const taskLabel = (t: Task) => t.reference ? t.reference.source + ' · ' + t.reference.number
  + (t.reference.stale ? msg(' · 上次确认 · ') : ' · ') + t.title : t.title;
export const taskName = (t: Task, phase: Phase) =>
  !t.reference && t.title.startsWith(phase.title + ' · ') ? t.title.slice(phase.title.length + 3) : taskLabel(t);
const index = <T extends { id: string }>(list: readonly T[]) => new Map(list.map(item => [item.id, item]));
const unique = <T>(list: T[]) => [...new Set(list)];
export const dateOf = (p: Phase | Task) => p.actualDate ?? p.plannedDate;
export const keyOf = (o: Target) => o.kind + '/' + o.id;
export const changeId = (r: Req, i: number) => r.id + '/change/' + i;
export const rowHasGap = (r: Req) => r.coverage !== 'complete' || r.scheduleCoverage !== 'complete' || !!nextGenScheduleIssue(r);

export function projectLocal(snapshot: Snapshot, viewer?: Viewer) {
  return project(snapshot, viewer, Intl.DateTimeFormat().resolvedOptions().timeZone);
}

export function project(snapshot: Snapshot, viewer?: Viewer, displayZone = snapshot.businessTimeZone) {
  if (snapshot.schema !== 'worknerve.nextgen.workspace.v1' || !Number.isSafeInteger(snapshot.version)
    || !snapshot.digest || !snapshot.businessTimeZone) throw Error('Invalid workspace');
  const sourceClock = new Intl.DateTimeFormat('sv-SE', {
    timeZone: snapshot.businessTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  const clock = displayZone === snapshot.businessTimeZone ? sourceClock
    : new Intl.DateTimeFormat('sv-SE', { timeZone: displayZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const businessDate = (at: string) => sourceClock.format(new Date(at)).slice(0, 10);
  const time = (at?: string) => at ? clock.format(new Date(at)) : msg('时间未知');
  const atDay = (at?: string) => {
    if (!at) return;
    const s = time(at);
    return day(s.slice(0, 10)) - .5 + (+s.slice(11, 13) * 3600 + +s.slice(14, 16) * 60 + +s.slice(17)) / 86400;
  };
  // Only date-based judgments move. Evidence and occurrence eligibility
  // below continue to use the precise, immutable source observation.
  const todayLabel = snapshot.outlook?.clock === 'trial' ? msg('模拟日') : snapshot.outlook?.clock ? msg('业务日') : msg('观察日');
  const today = snapshot.outlook?.clock ? snapshot.outlook.date : businessDate(snapshot.observedAt);
  const { calendar, agenda } = calendarIndex(snapshot);
  const req = index(snapshot.requirements);
  const phases = index(snapshot.requirements.flatMap(r => r.phases));
  const tasks = index([...phases.values()].flatMap(p => p.tasks));
  const standaloneTasks = index(snapshot.standaloneTasks ?? []);
  const people = index(snapshot.people);
  const systems = index(snapshot.systems);
  const documents = index(snapshot.documents);
  const evidence = index(snapshot.evidence);
  // A task node is an explicit attribution. A phase node alone never
  // attributes the evidence to every task or owner in that phase.
  const taskForEvidence = (e: Snapshot['evidence'][number]) => {
    const id = e.taskId ?? e.nodeId;
    const task = id && tasks.get(id);
    return task && task.requirementId === e.requirementId
      && (!e.nodeId || e.nodeId === task.id || e.nodeId === task.phaseId) ? task : undefined;
  };
  const activity = index(snapshot.agentActivities);
  const references = new Map(snapshot.activityReferences?.map(r => [r.activityId, r]));
  const referencesFor = (taskId: string, activityId: string) => {
    const refs = references.get(activityId);
    return refs?.taskId === taskId ? refs : undefined;
  };
  const events = index(snapshot.events);
  const incident = new Map<string, Snapshot['edges'][number][]>();
  for (const edge of snapshot.edges) {
    for (const id of [edge.from, edge.to]) {
      if (!incident.has(id)) incident.set(id, []);
      incident.get(id)!.push(edge);
    }
  }
  const edges = (id: string) => incident.get(id) ?? [];
  // The task records can include additional dependencies not duplicated in
  // the generic edge list. Index both directions without inventing new links.
  const prerequisites = new Map<string, Set<string>>();
  const dependents = new Map<string, Set<string>>();
  for (const task of tasks.values()) {
    const refs = new Set([...task.dependsOn, ...edges(task.id)
      .filter(e => e.kind === 'dependsOn' && e.from === task.id).map(e => e.to)]);
    prerequisites.set(task.id, refs);
    for (const id of refs) {
      if (!dependents.has(id)) dependents.set(id, new Set());
      dependents.get(id)!.add(task.id);
    }
  }
  // Index by authorized references once. A document shared by several tasks
  // in one requirement gets one timeline anchor in that row.
  const group = <T,>(xs: readonly T[], keys: (x: T) => readonly (string | undefined)[]) => {
    const out = new Map<string, T[]>();
    for (const x of xs) for (const key of new Set(keys(x))) if (key) {
      const list = out.get(key);
      if (list) list.push(x); else out.set(key, [x]);
    }
    return out;
  };
  // Browsing follows either direction. Automatic recommendations still
  // require a task-declared attachment and the existing evidence checks.
  const linkedDocs = group(snapshot.documents, d => d.links);
  const linkedIds = (id: string) => (linkedDocs.get(id) ?? []).map(d => d.id);
  const taskDocs = new Map([...tasks.values()].map(task =>
    [task.id, unique([...task.relatedDocumentIds, ...linkedIds(task.id)])]));
  const documentsFor = (task: Task) => taskDocs.get(task.id) ?? [];
  const documentTasks = group([...tasks.values()], documentsFor);
  const evidenceByReq = group(snapshot.evidence, e => [e.requirementId]);
  const binding = (a: (typeof snapshot.agentActivities)[number]) => a.requirementId ?? tasks.get(a.objectId ?? '')?.requirementId;
  const actionsByReq = group(snapshot.agentActivities, a => [binding(a)]);
  const signalsByReq = group(snapshot.events, e => [e.requirementId]);
  const deadlines = group(snapshot.outlook?.deadlines ?? [], d => [d.requirementId]);
  const documentRequirements = new Map<string, string[]>();
  const rows = snapshot.requirements.map(r => {
    const systemId = edges(r.id).find(e => e.kind === 'belongsTo' && e.from === r.id)?.to;
    const system = systemId ? systems.get(systemId) : undefined;
    const all = r.phases.flatMap(p => p.tasks);
    const activePhases = r.phases.filter(p => p.state === 'current');
    const current = activePhases.length === 1 ? activePhases[0] : undefined;
    // An explicit cross-link is navigable without moving or copying the task.
    const relatedTasks = unique(edges(r.id).filter(e => e.kind === 'relatedTo')
      .map(e => e.from === r.id ? e.to : e.from)).filter(id => tasks.has(id));
    const peopleIds = unique([
      ...edges(r.id).filter(e => e.kind === 'participatesIn' && e.to === r.id).map(e => e.from),
      ...all.flatMap(t => t.ownerIds)
    ]);
    const docs = unique([...all.flatMap(documentsFor), ...linkedIds(r.id), ...r.phases.flatMap(p => linkedIds(p.id))]);
    for (const id of docs) {
      const refs = documentRequirements.get(id);
      if (refs) refs.push(r.id); else documentRequirements.set(id, [r.id]);
    }
    const evs = evidenceByReq.get(r.id) ?? [];
    const acts = unique([...(actionsByReq.get(r.id) ?? []), ...all.flatMap(t => t.agentActivityIds)
      .flatMap(id => activity.get(id) ?? [])]);
    const signals = signalsByReq.get(r.id) ?? [];
    const due = deadlines.get(r.id) ?? [];
    const scheduleConflict = !!nextGenScheduleIssue(r) ||
      (r.id === 'R-101' && snapshot.scheduleReview?.phase === 'pending');
    const delivery = scheduleConflict ? undefined : due.find(d => d.kind === 'delivery');
    const nodes = due.filter(d => d.kind === 'node');
    const blocked = all.filter(t => t.state === 'blocked');
    const late = snapshot.outlook ? delivery?.state === 'overdue'
      : !scheduleConflict && r.lifecycle === 'active' && r.scheduleCoverage !== 'unknown' && r.currentPlan < today;
    const hue = system ? snapshot.systems.indexOf(system) % 5 : 5;
    return { r, scheduleConflict, system, all, current, activePhases, relatedTasks, peopleIds, docs, evs, acts, signals, blocked, late, hue, delivery, nodes };
  });
  const byId = new Map(rows.map(row => [row.r.id, row]));
  const filtered = (filter: Filter) => rows.filter(({ r, blocked, late }) => {
    if (filter === 'all') return true;
    if (filter === 'completed') return r.lifecycle === 'completed';
    return r.lifecycle === 'active' && (filter === 'active' || (filter === 'changed' && r.changes.length)
      || (filter === 'late' && late) || (filter === 'blocked' && blocked.length));
  });
  // The map, task history and test outcome use the same admitted, ordered
  // observations. A source can send events out of order or omit a timestamp.
  type Signal = Snapshot['events'][number];
  const eventsByTask = new Map<string, Signal>();
  const taskHistory = new Map<string, Signal[]>();
  const inputs = group(snapshot.verification?.prerequisites ?? [], input => [input.taskId]);
  const checks = new Map(snapshot.verification?.checks.map(check => [check.taskId, check]));
  const releases = new Map(snapshot.verification?.releases.map(check => [check.phaseId, check]));
  const testRuns = new Map<string, Signal[]>();
  type TestScope = Omit<NextGenTestCheck['scopes'][number], 'outcome' | 'runIds'> & {
    outcome: '通过' | '未通过' | '结果待核'; runs: Signal[];
  };
  const testScopes = new Map<string, TestScope[]>();
  for (const e of events.values()) {
    if (!e.objectId || !e.at || !e.source?.trim() || !(Date.parse(e.at) <= Date.parse(snapshot.observedAt))) continue;
    const task = tasks.get(e.objectId);
    if (!task || task.requirementId !== e.requirementId) continue;
    const history = taskHistory.get(task.id) ?? [];
    history.push(e);
    taskHistory.set(task.id, history);
  }
  for (const [id, history] of taskHistory) {
    history.sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!) || a.id.localeCompare(b.id));
    const start = history.find(e => e.type === 'task-started');
    if (start) eventsByTask.set(id, start);
    const task = tasks.get(id)!;
    if (phases.get(task.phaseId)?.kind !== 'verification') continue;
    const runs = history.filter(e => e.type === 'test-passed' || e.type === 'test-failed');
    if (!runs.length) continue;
    testRuns.set(id, runs.reverse());
    // Resolve only this authorized history. Never combine a projection
    // with another task's events or choose a winning run in the browser.
    const scopes = checks.get(id)?.scopes;
    if (!scopes) continue;
    const admitted = index(runs);
    testScopes.set(id, scopes.map(scope => {
      if (!scope.runIds.length) throw Error('Empty verification scope');
      const matched = scope.runIds.map(runId => {
        const run = admitted.get(runId);
        if (!run) throw Error('Unmatched test evidence');
        return run;
      });
      const { runIds, outcome, ...context } = scope;
      return { ...context, outcome: testLabels[outcome], runs: matched };
    }));
  }
  // A pre-projection host can still show the execution history. A task
  // marked done without a verified outcome remains inconclusive.
  const testOutcome = (id: string) => testLabels[checks.get(id)?.observed ?? 'unresolved'];
  const result = (task: Task) => {
    if (task.reference?.stale) return '当前待核';
    const check = checks.get(task.id);
    if (check) return resultLabels[check.result];
    return phases.get(task.phaseId)?.kind === 'verification' && task.state === 'done'
      ? testLabels.unresolved : taskState[task.state];
  };
  const name = (id: string) => people.get(id)?.name ?? id;
  const places = new Map<string, Place>();
  function add(kind: Kind, id: string, title: string, subtitle: string, owner?: string, extra = '') {
    const keywords = [id, title, subtitle, owner, term(kinds[kind]), extra].join(' ').toLowerCase();
    const entry = { kind, id, title, subtitle, req: owner, keywords };
    places.set(keyOf(entry), entry);
  }
  const dates = [day(today)];
  for (const { r, system, all } of rows) {
    const next = r.nextNode;
    dates.push(day(r.originalPlan), day(r.currentPlan));
    add('requirement', r.id, r.title, `${r.id} · ${system?.name ?? msg('系统未知')} · ${msg('计划 ')}${r.currentPlan}`, r.id,
      [r.originalPlan, next?.title, ...r.limitations, rowHasGap(r) ? '未知 缺失 partial' : ''].join(' '));
    for (const p of r.phases) {
      add('phase', p.id, p.title, `${r.id} · ${r.title} · ${term(phaseState[p.state])}`, r.id);
    }
    for (const t of all) {
      // Verification items report their observed test outcome (failed runs,
      // awaiting result) instead of only the source task's execution state.
      add('task', t.id, taskLabel(t), [r.id, term(result(t)), t.ownerIds.map(name).join('、')].filter(Boolean).join(' · '), r.id,
        [t.plannedDate, t.actualDate, ...t.ownerIds].join(' '));
    }
    for (const obj of [...r.phases, ...all]) {
      if (obj.plannedDate) dates.push(day(obj.plannedDate));
      if (obj.actualDate) dates.push(day(obj.actualDate));
    }
    r.changes.forEach((c, i) => {
      dates.push(day(c.prior), day(c.next));
      const at = atDay(c.occurredAt);
      if (at != null) dates.push(at);
      add('change', changeId(r, i), `${c.prior} → ${c.next}`,
        `${r.id} · ${c.basis?.label ?? msg('改期依据未知')}`, r.id, [c.basis?.id, c.basis?.source, time(c.occurredAt)].join(' '));
    });
  }
  // The document ID identifies one edition. Navigation context comes from
  // the entry path. An unscoped search must not pick the first of several rows.
  const documentOrigin = (id: string, from?: string) => {
    const refs = documentRequirements.get(id) ?? [];
    if (from) return refs.includes(from) ? from : undefined;
    return refs.length === 1 ? refs[0] : undefined;
  };
  for (const st of standaloneTasks.values()) {
    const stateText = st.reference?.stale ? '当前待核' : (taskState[st.state] ?? st.state);
    const title = st.reference
      ? st.reference.source + ' · ' + st.reference.number + (st.reference.stale ? msg(' · 上次确认 · ') : ' · ') + st.title
      : st.title;
    add(
      'standalone',
      st.id,
      title,
      [st.taskType, term(stateText), st.ownerIds.map(name).join('、')].filter(Boolean).join(' · '),
      undefined,
      [st.taskType, st.plannedDate, st.actualDate, st.sourceInstanceId, st.groupKey, ...st.ownerIds, '独立待办 standalone'].filter(Boolean).join(' ')
    );
    if (!rows.length) {
      if (st.plannedDate) dates.push(day(st.plannedDate));
      if (st.actualDate) dates.push(day(st.actualDate));
    }
  }
  for (const d of documents.values()) add('document', d.id, d.title, d.version,
    documentOrigin(d.id), [...documentRequirements.get(d.id) ?? [], ...d.links, d.text ?? ''].join(' '));
  for (const p of people.values()) add('person', p.id, p.name, [p.title, p.team].filter(Boolean).join(' '), undefined, p.role);
  for (const s of systems.values()) add('system', s.id, s.name, s.kind);
  for (const e of evidence.values()) add('evidence', e.id, e.label, e.source ?? msg('来源未知'), e.requirementId, taskForEvidence(e)?.id);
  for (const a of activity.values()) {
    add('activity', a.id, a.agentName + ' · ' + a.activity, a.summary, binding(a),
      [a.agentId, a.status, term(activityState[a.status]), a.activity].join(' '));
    add('agent', a.agentId, a.agentName, a.agentId);
  }
  for (const e of events.values()) {
    const context = [e.environment, e.version].filter(Boolean).join(' · ');
    add('event', e.id, e.label, context ? time(e.at) + ' · ' + context : time(e.at), e.requirementId,
      [e.type, e.environment, e.version].filter(Boolean).join(' '));
    const at = atDay(e.at);
    if (at != null) dates.push(at);
  }
  for (const item of [...snapshot.agentActivities, ...snapshot.evidence, ...snapshot.documents]) {
    const n = atDay('at' in item ? item.at : 'observedAt' in item ? item.observedAt : 'updatedAt' in item ? item.updatedAt : undefined);
    if (n != null) dates.push(n);
  }
  const snippetFor = (text: string, terms: string[]) => {
    const lower = text.toLowerCase();
    let best = -1, length = 0;
    for (const term of terms) {
      if (!term) continue;
      const index = lower.indexOf(term);
      if (index >= 0 && (best < 0 || index < best)) { best = index; length = term.length; }
    }
    if (best < 0) return undefined;
    const start = Math.max(0, best - 36), end = Math.min(text.length, best + length + 88);
    return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '');
  };
  const search = (value: string) => {
    const terms = value.toLowerCase().trim().split(/\s+/);
    return [...places.values()].filter(p => terms.every(t => p.keywords.includes(t)))
      .map(p => {
        if (p.kind !== 'document' || !terms.some(Boolean)) return p;
        const snippet = snippetFor(documents.get(p.id)?.text ?? '', terms);
        const matches = documentRequirements.get(p.id)?.filter(id => terms.includes(id.toLowerCase()));
        return { ...p, ...(snippet ? { snippet } : {}), ...(matches?.length === 1 ? { req: matches[0] } : {}) };
      })
      .sort((a, b) => Number(terms.includes(b.id.toLowerCase())) - Number(terms.includes(a.id.toLowerCase())));
  };
  const bound = viewer && people.has(viewer.personId) ? viewer : undefined;
  return { snapshot, language: language(), displayZone, businessDate, viewer: bound, today, todayLabel, calendar, agenda, time, atDay, req, phases, tasks, standaloneTasks, people, systems, documents, evidence,
    documentsFor, documentTasks, documentRequirements, documentOrigin, taskForEvidence,
    activity, referencesFor, events, eventsByTask, taskHistory, checks, releases, testRuns, testScopes, testOutcome, result, edges, prerequisites, dependents, inputs, rows, byId, filtered, places, search, name,
    start: Math.min(...dates) - 3, end: Math.max(...dates) + 3 };
}

function calendarIndex(snapshot: Snapshot) {
  const source = snapshot.workCalendar;
  const feed = source?.state === 'current' && source.businessTimeZone === snapshot.businessTimeZone ? source : undefined;
  const days = source === undefined ? snapshot.calendar : feed?.days;
  const agenda = new Map<string, NextGenCalendarEntry[]>();
  for (const entry of feed?.entries ?? []) {
    const group = agenda.get(entry.date) ?? [];
    group.push(entry);
    agenda.set(entry.date, group);
  }
  return { calendar: new Map(days?.map(d => [d.date, d])), agenda };
}

/** Preserve all business identities, including row references used for
 * the camera and reading history. Only the authorized calendar changed. */
export function withCalendar(view: View, workCalendar: NonNullable<Snapshot['workCalendar']>): View {
  const snapshot = { ...view.snapshot, workCalendar };
  return { ...view, snapshot, ...calendarIndex(snapshot) };
}

export type View = ReturnType<typeof project>;
export type Row = View['rows'][number];

// Direct links and shared people have different meanings. A shared assignee
// never implies a dependency or a change to another requirement's plan.
export function neighbors(view: View, row: Row) {
  const { r, all, system } = row;
  const incoming = new Set(all.flatMap(t => [...view.prerequisites.get(t.id) ?? []]));
  const owns = new Set(all.map(t => t.id));
  return view.rows.flatMap(other => {
    if (other === row) return [];
    const links: string[] = [];
    const id = other.r.id;
    const direct = view.edges(r.id).filter(e => e.to === id || e.from === id);
    if (direct.some(e => e.kind === 'dependsOn' && e.from === r.id)
      || other.all.some(t => incoming.has(t.id))) links.push(msg('依赖此需求'));
    if (direct.some(e => e.kind === 'dependsOn' && e.to === r.id)
      || other.all.some(t => [...view.prerequisites.get(t.id) ?? []].some(d => owns.has(d)))) links.push(msg('此需求依赖当前项'));
    if (direct.some(e => e.kind === 'relatedTo')) links.push(msg('关联需求'));
    const strong = links.length > 0;
    if (system && other.system) {
      if (system.id === other.system.id) links.push(msg('同属') + system.name);
      else {
        const edge = view.edges(system.id).find(e => e.kind === 'dependsOn'
          && (e.from === other.system?.id || e.to === other.system?.id));
        if (edge) links.push(edge.to === other.system.id ? msg('上游系统') : msg('下游系统'));
      }
    }
    const shared = row.peopleIds.filter(pid => other.peopleIds.includes(pid));
    if (shared.length) links.push(msg('共同参与 · ') + shared.map(view.name).join('、'));
    if (!links.length) return [];
    return [{ row: other, links, strong, shared }];
  }).sort((a, b) => Number(b.strong) - Number(a.strong)
    || Number(b.row.r.lifecycle === 'active') - Number(a.row.r.lifecycle === 'active')
    || b.shared.length - a.shared.length);
}
