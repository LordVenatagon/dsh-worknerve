import { dayCount, language, msg, term } from './locale.ts';
import { day, md, taskName, type Row, type Task, type View } from './data.ts';
import type { LayerView } from './layerModel.ts';

// Personal work comes only from explicit ownership in the authorized source
// observation. Recommendations and AI suggestions stay separate. A viewer
// binding is optional so the map keeps working without a known identity.
export type MineTone = 'blocked' | 'overdue' | 'active' | 'ready' | 'planned' | 'unknown' | 'waiting';
export type PendingAgentAdvice = NonNullable<ReturnType<View['activity']['get']>>;
export type MineItem = {
  id: string; task: Task; row: Row; reqId: string; phaseId: string;
  title: string; shortTitle: string; phaseTitle: string; outcome: string;
  tone: MineTone; plannedDate?: string; when: string; at: number | null;
  overdueDays: number; group: 'current' | 'later';
  /** Observed completed-agent output that still needs the owner to confirm it.
   * It is advice, never a personal task or a formal plan change. */
  pendingAgents: PendingAgentAdvice[];
};
export type PersonalWork = {
  personId: string; binding: string; label?: string;
  name: string; role?: string; title?: string; team?: string;
  current: MineItem[]; later: MineItem[]; all: MineItem[];
  byReq: Map<string, MineItem[]>; currentByReq: Map<string, MineItem[]>;
  pendingAgents: Array<{ item: MineItem; activity: PendingAgentAdvice }>;
  requirementIds: Set<string>; today: string;
};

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

// A layer may declare just one task. The primary action, the +N and
// its scoped list must all operate on that same authorized subset.
export function mapAssignments(mine: PersonalWork | undefined, layers: Pick<LayerView, 'includes'>, req: string) {
  return mine?.byReq.get(req)?.filter(item => layers.includes(req, 'task', item.id)) ?? [];
}

const openStates = new Set(['active', 'blocked', 'ready', 'unknown']);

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
        if (task.state === 'done' || task.state === 'cancelled') continue;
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
          at: plannedDate ? day(plannedDate) : null, overdueDays, group, pendingAgents
        };
        (group === 'current' ? current : later).push(item);
      }
    }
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
  const all = [...current, ...later];
  const pendingAgents = all.flatMap(item => item.pendingAgents.map(activity => ({ item, activity })));
  const byReq = new Map<string, MineItem[]>(), currentByReq = new Map<string, MineItem[]>();
  for (const item of all) {
    if (!byReq.has(item.reqId)) byReq.set(item.reqId, []);
    byReq.get(item.reqId)!.push(item);
    if (item.group !== 'current') continue;
    if (!currentByReq.has(item.reqId)) currentByReq.set(item.reqId, []);
    currentByReq.get(item.reqId)!.push(item);
  }
  return {
    personId: person.id, binding: viewer.binding, ...(viewer.label ? { label: viewer.label } : {}),
    name: person.name, role: person.role, title: person.title, ...(person.team ? { team: person.team } : {}),
    current, later, all, byReq, currentByReq, pendingAgents,
    requirementIds: new Set(current.map(i => i.reqId)), today: v.today
  };
}

export const personalToneLabel: Record<MineTone, string> = {
  blocked: '受阻', overdue: '已超期', active: '进行中', ready: '待开始', planned: '计划中', unknown: '状态未知', waiting: '待确认'
};
