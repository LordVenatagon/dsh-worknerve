import { dayCount, language, msg, term } from '../i18n/locale.ts';
import { day, md, taskName, taskState, type Row, type StandaloneTask, type Task, type View } from './data.ts';

// Personal work comes only from explicit ownership in the authorized source
// observation. Recommendations and AI suggestions stay separate. A viewer
// binding is optional so the map keeps working without a known identity.
export type MineTone = 'blocked' | 'overdue' | 'active' | 'ready' | 'planned' | 'unknown' | 'waiting';
export const workScopes = ['mine', 'shared', 'waiting', 'downstream'] as const;
export type WorkScope = typeof workScopes[number];
export const workScopeLabel: Record<WorkScope, string> = {
  mine: '本人负责', shared: '共同负责', waiting: '前置未齐', downstream: '后续依赖我'
};
export type WorkInput = { task: Task; unresolved: boolean };
export type PendingAgentAdvice = NonNullable<ReturnType<View['activity']['get']>>;
export type MineItem = {
  id: string; task: Task; row: Row; reqId: string; phaseId: string;
  title: string; shortTitle: string; phaseTitle: string; outcome: string;
  tone: MineTone; plannedDate?: string; when: string; at: number | null;
  overdueDays: number; group: 'current' | 'later';
  coOwners: string[]; waitingFor: WorkInput[]; followedBy: Task[];
  /** Observed completed-agent output that still needs the owner to confirm it.
   * It is advice, never a personal task or a formal plan change. */
  pendingAgents: PendingAgentAdvice[];
  /** True when this item comes from first-class `snapshot.standaloneTasks` (no parent requirement). */
  standalone?: boolean;
};
export type WorkList = {
  current: MineItem[]; later: MineItem[]; all: MineItem[];
  byReq: Map<string, MineItem[]>; currentByReq: Map<string, MineItem[]>;
  pendingAgents: Array<{ item: MineItem; activity: PendingAgentAdvice }>;
  requirementIds: Set<string>;
};
export type PersonalWork = WorkList & {
  personId: string; binding: string; label?: string;
  name: string; role?: string; title?: string; team?: string; today: string;
};

export function hasWorkScope(item: MineItem, scope: WorkScope): boolean {
  switch (scope) {
    case 'shared': return item.coOwners.length > 0;
    case 'waiting': return item.waitingFor.length > 0;
    case 'downstream': return item.followedBy.length > 0;
    case 'mine': return true;
  }
}

export function selectWork(work: PersonalWork, scope?: WorkScope): WorkList {
  return !scope || scope === 'mine' ? work : workList(
    work.current.filter(item => hasWorkScope(item, scope)),
    work.later.filter(item => hasWorkScope(item, scope)));
}

const open = (task: Task) => task.state !== 'done' && task.state !== 'cancelled';

function workRelations(v: View, task: Task, viewerId: string) {
  const coOwners = [...new Set(task.ownerIds)].filter(id => id !== viewerId && v.people.has(id));
  // Prefer the observed gate result where the source supplied one. Other
  // declared edges carry only the predecessor's observed task state.
  const inputStates = new Map(v.inputs.get(task.id)?.map(input => [input.targetId, input.status]));
  const waitingFor = [...new Set([...(v.prerequisites.get(task.id) ?? []), ...inputStates.keys()])].flatMap(id => {
    const upstream = v.tasks.get(id);
    const status = inputStates.get(id);
    return upstream && upstream.id !== task.id && (status ? status !== 'finished' : open(upstream))
      ? [{ task: upstream, unresolved: status === 'unresolved' }] : [];
  });
  const followedBy = [...new Set(v.dependents.get(task.id) ?? [])].flatMap(id => {
    const downstream = v.tasks.get(id);
    const status = v.inputs.get(id)?.find(input => input.targetId === task.id)?.status;
    return downstream && downstream.id !== task.id && open(downstream) && status !== 'finished'
      ? [downstream] : [];
  });
  return { coOwners, waitingFor, followedBy };
}

// Only surface exceptions for current work. An incomplete prerequisite
// does not promote a later plan, change an owner's state or create a receipt.
export function prerequisiteHint(v: View, item: MineItem) {
  if (item.group !== 'current') return;
  const pending = v.inputs.get(item.id)?.filter(input => input.status !== 'finished');
  if (!pending?.length) return;
  if (pending.length > 1) return pending.length + msg(' 项前置需核对');
  const input = pending[0];
  const upstream = v.tasks.get(input.targetId);
  if (!upstream || upstream.requirementId !== item.reqId) return msg('前置范围待核');
  const phase = v.phases.get(upstream.phaseId);
  const status = input.status === 'unresolved' ? msg('待核') : term(v.result(upstream));
  const owners = upstream.ownerIds.map(v.name).join('、') || msg('负责人未知');
  return [msg('前置'), (phase?.title ?? msg('任务')) + (language() === 'en' ? ' · ' : '') + status, owners].join(' · ');
}

export function workReason(v: View, item: MineItem, scope: WorkScope): string | undefined {
  const owners = (ids: readonly string[]) => ids.filter(id => v.people.has(id)).map(v.name).join(language() === 'en' ? ', ' : '、');
  const taskLabel = (task: Task) => {
    const phase = v.phases.get(task.phaseId);
    return [task.requirementId !== item.reqId ? task.requirementId : '',
      phase ? taskName(task, phase) : task.title, owners(task.ownerIds) || msg('负责人未知')].filter(Boolean).join(' · ');
  };
  switch (scope) {
    case 'shared': return item.coOwners.length ? term(workScopeLabel.shared) + ' · ' + owners(item.coOwners) : undefined;
    case 'waiting': return item.waitingFor.length ? term(workScopeLabel.waiting) + ' · ' + item.waitingFor.map(({ task, unresolved }) =>
      taskLabel(task) + ' · ' + (unresolved ? msg('待核') : term(v.result(task)))).join(' / ') : undefined;
    case 'downstream': return item.followedBy.length ? term(workScopeLabel.downstream) + ' · ' + item.followedBy.map(taskLabel).join(' / ') : undefined;
    case 'mine': return prerequisiteHint(v, item);
  }
}

// Keep the dated queue intact. The map puts work in progress and urgent
// responsibilities at the centre, then fills adjacent lanes in queue order.
export function mapPriority(item: MineItem, today: string) {
  if (item.group === 'later') return 5;
  if (item.task.state === 'blocked') return 0;
  const active = item.task.state === 'active';
  if (item.overdueDays || item.plannedDate === today) return active ? 1 : 2;
  return active ? 3 : 4;
}

export function mapItem(items: MineItem[], today: string) {
  return items.reduce<MineItem | undefined>((best, item) =>
    !best || mapPriority(item, today) < mapPriority(best, today) ? item : best, undefined);
}

const openStates = new Set(['active', 'blocked', 'ready', 'unknown']);

function standaloneRelations(v: View, st: StandaloneTask, viewerId: string) {
  const coOwners = [...new Set(st.ownerIds)].filter(id => id !== viewerId && v.people.has(id));
  const waitingFor = [...new Set(st.dependsOn)].flatMap(id => {
    const upstream = v.tasks.get(id);
    return upstream && upstream.id !== st.id && open(upstream) ? [{ task: upstream, unresolved: false }] : [];
  });
  return { coOwners, waitingFor, followedBy: [] as Task[] };
}

export function personalWork(v: View, acknowledged?: ReadonlySet<string>): PersonalWork | undefined {
  const viewer = v.viewer;
  if (!viewer) return;
  const person = v.people.get(viewer.personId);
  if (!person) return;
  const today = day(v.today);
  const current: MineItem[] = [], later: MineItem[] = [];
  for (const row of v.rows) {
    for (const phase of row.r.phases) {
      for (const task of phase.tasks) {
        if (!task.ownerIds.includes(person.id)) continue;
        if (!open(task)) continue;
        const group = task.state === 'planned' ? 'later' : openStates.has(task.state) ? 'current' : 'later';
        const plannedDate = task.plannedDate;
        const due = plannedDate ? day(plannedDate) : null;
        const overdueDays = due != null ? Math.max(0, Math.round(today - due)) : 0;
        const outcome = v.result(task);
        const tone: MineTone = task.state === 'blocked' ? 'blocked' : overdueDays > 0 ? 'overdue'
          : task.state === 'active' ? 'active' : task.state === 'ready' ? 'ready'
          : task.state === 'planned' ? 'planned' : task.state === 'unknown' ? 'unknown' : 'waiting';
        const when = overdueDays > 0 ? (language() === 'en' ? 'Overdue by ' : '已超期 ') + dayCount(overdueDays)
          : plannedDate === v.today ? msg('今天')
          : due != null && Math.round(due - today) === 1 ? msg('明天')
          : plannedDate ? msg('计划 ') + md(plannedDate) : msg('日期未知');
        const pendingAgents = task.agentActivityIds.map(id => v.activity.get(id))
          .filter((a): a is PendingAgentAdvice => !!a && a.status === 'pending-confirmation'
            && a.requirementId === row.r.id && a.objectId === task.id
            && !acknowledged?.has(a.id)
            && (!a.at || Date.parse(a.at) <= Date.parse(v.snapshot.observedAt)));
        const item: MineItem = {
          id: task.id, task, row, reqId: row.r.id, phaseId: phase.id,
          title: task.title, shortTitle: taskName(task, phase), phaseTitle: phase.title,
          outcome, tone, ...(plannedDate ? { plannedDate } : {}), when,
          at: plannedDate ? day(plannedDate) : null, overdueDays, group, pendingAgents,
          ...workRelations(v, task, person.id)
        };
        (group === 'current' ? current : later).push(item);
      }
    }
  }
  const standaloneLabel = language() === 'en' ? 'Standalone' : '独立待办';
  for (const st of v.standaloneTasks.values()) {
    if (!st.ownerIds.includes(person.id)) continue;
    if (st.state === 'done' || st.state === 'cancelled') continue;
    const group = st.state === 'planned' ? 'later' : openStates.has(st.state) ? 'current' : 'later';
    const plannedDate = st.plannedDate;
    const due = plannedDate ? day(plannedDate) : null;
    const overdueDays = due != null ? Math.max(0, Math.round(today - due)) : 0;
    const outcome = st.reference?.stale ? '当前待核' : (taskState[st.state] ?? '状态未知');
    const tone: MineTone = st.state === 'blocked' ? 'blocked' : overdueDays > 0 ? 'overdue'
      : st.state === 'active' ? 'active' : st.state === 'ready' ? 'ready'
      : st.state === 'planned' ? 'planned' : st.state === 'unknown' ? 'unknown' : 'waiting';
    const when = overdueDays > 0 ? (language() === 'en' ? 'Overdue by ' : '已超期 ') + dayCount(overdueDays)
      : plannedDate === v.today ? msg('今天')
      : due != null && Math.round(due - today) === 1 ? msg('明天')
      : plannedDate ? msg('计划 ') + md(plannedDate) : msg('日期未知');
    const pendingAgents = st.agentActivityIds.map(id => v.activity.get(id))
      .filter((a): a is PendingAgentAdvice => !!a && a.status === 'pending-confirmation'
        && a.objectId === st.id
        && !acknowledged?.has(a.id)
        && (!a.at || Date.parse(a.at) <= Date.parse(v.snapshot.observedAt)));
    const taskView: Task = {
      id: st.id,
      ...(st.reference ? { reference: st.reference } : {}),
      phaseId: '',
      requirementId: '',
      title: st.title,
      state: st.state,
      ...(plannedDate ? { plannedDate } : {}),
      ...(st.actualDate ? { actualDate: st.actualDate } : {}),
      ownerIds: st.ownerIds,
      dependsOn: st.dependsOn,
      relatedDocumentIds: st.relatedDocumentIds,
      evidenceIds: st.evidenceIds,
      agentActivityIds: st.agentActivityIds
    };
    const rowStub: Row = {
      r: {
        id: '',
        title: st.sourceInstanceId ?? standaloneLabel,
        lifecycle: 'active',
        coverage: 'complete',
        limitations: [],
        originalPlan: plannedDate ?? v.today,
        currentPlan: plannedDate ?? v.today,
        scheduleCoverage: plannedDate ? 'complete' : 'unknown',
        changes: [],
        nextNode: null,
        phases: []
      },
      scheduleConflict: false,
      system: undefined,
      all: [],
      current: undefined,
      activePhases: [],
      relatedTasks: [],
      peopleIds: [...st.ownerIds],
      docs: [...st.relatedDocumentIds],
      evs: [],
      acts: [],
      signals: [],
      blocked: st.state === 'blocked' ? [taskView] : [],
      late: overdueDays > 0,
      hue: 5,
      delivery: undefined,
      nodes: []
    };
    const item: MineItem = {
      id: st.id,
      task: taskView,
      row: rowStub,
      reqId: st.taskType || standaloneLabel,
      phaseId: '',
      title: st.title,
      shortTitle: st.title,
      phaseTitle: standaloneLabel,
      outcome,
      tone,
      ...(plannedDate ? { plannedDate } : {}),
      when,
      at: plannedDate ? day(plannedDate) : null,
      overdueDays,
      group,
      pendingAgents,
      standalone: true,
      ...standaloneRelations(v, st, person.id)
    };
    (group === 'current' ? current : later).push(item);
  }
  // What needs action now comes first: blocked, overdue, due today, then the
  // rest by planned date (active before ready on the same day, unknown last).
  // Later plans follow their own dates.
  const urgency = (i: MineItem) => i.task.state === 'blocked' ? 0 : i.overdueDays > 0 ? 1
    : i.plannedDate === v.today ? 2 : i.task.state === 'unknown' ? 4 : 3;
  const readiness = (i: MineItem) => i.task.state === 'active' ? 0 : i.task.state === 'ready' ? 1 : 2;
  current.sort((a, b) => urgency(a) - urgency(b) || (a.plannedDate ?? '9999').localeCompare(b.plannedDate ?? '9999')
    || readiness(a) - readiness(b) || a.reqId.localeCompare(b.reqId) || a.id.localeCompare(b.id));
  later.sort((a, b) => (a.plannedDate ?? '9999').localeCompare(b.plannedDate ?? '9999')
    || a.reqId.localeCompare(b.reqId) || a.id.localeCompare(b.id));
  return {
    personId: person.id, binding: viewer.binding, ...(viewer.label ? { label: viewer.label } : {}),
    name: person.name, role: person.role, title: person.title, ...(person.team ? { team: person.team } : {}),
    ...workList(current, later), today: v.today
  };
}

function workList(current: MineItem[], later: MineItem[]): WorkList {
  const all = [...current, ...later];
  const pendingAgents = all.flatMap(item => item.pendingAgents.map(activity => ({ item, activity })));
  const byReq = new Map<string, MineItem[]>(), currentByReq = new Map<string, MineItem[]>();
  for (const item of all) {
    if (item.standalone || !item.reqId) continue;
    if (!byReq.has(item.reqId)) byReq.set(item.reqId, []);
    byReq.get(item.reqId)!.push(item);
    if (item.group !== 'current') continue;
    if (!currentByReq.has(item.reqId)) currentByReq.set(item.reqId, []);
    currentByReq.get(item.reqId)!.push(item);
  }
  return {
    current, later, all, byReq, currentByReq, pendingAgents, requirementIds: new Set(currentByReq.keys())
  };
}

export const personalToneLabel: Record<MineTone, string> = {
  blocked: '受阻', overdue: '已超期', active: '进行中', ready: '待开始', planned: '计划中', unknown: '状态未知', waiting: '待确认'
};
