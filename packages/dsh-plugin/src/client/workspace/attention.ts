import { dayCount, language, msg, term } from './locale.ts';
import { personalChanges } from './personalChanges.ts';
import { changeId, day, md, taskName, type Row, type Target, type Task, type View } from './data.ts';
import { collectReadings } from './signals.ts';
import { personalWork } from './personal.ts';

interface Choice {
  target: Target;
  task?: string;
  anchor: string;
  label: string;
  reason: string;
  agent?: string;
  fixed?: boolean;
}
export interface Spotlight extends Choice {
  alternative?: Choice[];
}

// Tied documents can be relevant for different tasks or activities.
export function choiceFor(mark: Spotlight | undefined, id: string) {
  return mark?.target.id === id ? mark : mark?.alternative?.find(c => c.target.id === id);
}
type Candidate = Spotlight & { rank: number; match: number };
const needsWork = (t: Task) => t.state === 'active' || t.state === 'blocked';
const materials: Record<string, [string, string]> = {
  discovery: ['brief', '需求说明'], design: ['brief', '需求说明'],
  implementation: ['design', '设计文档'], verification: ['report', '验证记录'],
  release: ['report', '验证记录'], operations: ['report', '运行报告']
};

// Only compare already-linked candidates. Bigram overlap helps distinguish
// equally named designs for different tasks without inspecting private text
// outside this snapshot. A title match by itself can never create a candidate.
function overlap(a: string, b: string) {
  const tokens = (s: string) => {
    const set = new Set<string>(s.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []);
    for (const [, pair] of s.matchAll(/(?=(\p{Script=Han}{2}))/gu)) set.add(pair);
    return set;
  };
  const query = tokens(a), content = tokens(b);
  return [...query].filter(t => content.has(t)).length;
}

function infer(view: View, row: Row, now: number, person?: string): Spotlight | undefined {
  const { r, current } = row;
  if (!current || r.lifecycle !== 'active') return;
  const anchor = current.id;
  const options = new Map<string, Candidate>();
  const valid = (date?: string) => !!date && Date.parse(date) <= now;
  const better = (a: Candidate, b: Candidate) => b.rank - a.rank || Number(!!b.agent) - Number(!!a.agent)
    || b.match - a.match;
  const offer = (c: Candidate) => {
    const prev = options.get(c.target.id);
    if (!prev || better(c, prev) < 0) options.set(c.target.id, person
      ? { ...c, reason: msg('由') + view.name(person) + msg('负责。') + c.reason } : c);
  };
  const kind = Object.hasOwn(materials, current.kind) ? materials[current.kind] : undefined;
  for (const task of current.tasks) {
    if (person && !task.ownerIds.includes(person)) continue;
    const working = needsWork(task);
    if (!working && task.state !== 'done') continue;
    const work = taskName(task, current);
    const req = r.id;
    const target = (kind: Target['kind'], id: string) => ({ kind, id, req });
    if (task.state === 'blocked') {
      offer({ target: target('task', task.id), anchor, task: task.id, label: msg('受阻任务'), rank: 3, match: 0,
        reason: current.title + msg(' 阶段的「') + work + msg('」仍受阻。') });
    }
    // An observed, sourced check on a finished task is useful at handoff.
    // Agent completion alone never establishes task completion.
    for (const id of task.evidenceIds) {
      const e = view.evidence.get(id);
      if (!e || !e.source || view.taskForEvidence(e)?.id !== task.id || !valid(e.observedAt)) continue;
      const recent = !!e.observedAt && view.businessDate(e.observedAt) === view.today;
      if (!recent && current.kind !== 'verification' && current.kind !== 'release') continue;
      offer({ target: target('evidence', id), anchor, task: task.id, label: recent ? msg('新增证据') : msg('验证证据'),
        reason: '「' + work + msg('」的证据由 ') + e.source + msg(' 提供，观察于 ') + view.time(e.observedAt) + '。',
        rank: recent ? 5 : 3, match: Date.parse(e.observedAt!) });
    }
    if (!working || !kind) continue;
    const [expected, caption] = kind;
    const label = term(caption);
    const upstream = [...view.prerequisites.get(task.id) ?? []].map(id => view.tasks.get(id))
      .filter((t): t is Task => !!t && t.state === 'done'
        && view.phases.get(t.phaseId)?.kind === (expected === 'design' ? 'design' : expected === 'report' ? 'verification' : 'discovery'));
    for (const source of [task, ...upstream]) {
      const phase = view.phases.get(source.phaseId);
      if (!phase) continue;
      for (const id of source.relatedDocumentIds) {
        const doc = view.documents.get(id);
        if (!doc || doc.kind !== expected || !valid(doc.updatedAt) || !doc.text) continue;
        if (view.edges(id).some(e => e.kind === 'supersedes' && e.to === id && source.relatedDocumentIds.includes(e.from)
          && valid(view.documents.get(e.from)?.updatedAt) && view.documents.get(e.from)?.text)) continue;
        // A directly linked material remains eligible on its own. Only
        // confirmed references from this read can break a tie.
        const agent = task.agentActivityIds.find(a => view.activity.get(a)?.status === 'completed'
          && view.referencesFor(task.id, a)?.documentIds.includes(id));
        const reason = source === task
          ? current.title + msg(' 阶段的「') + work + msg('」直接关联了这份') + label + '。'
          : msg('当前在 ') + current.title + '。「' + work + msg('」依赖 ') + phase.title + msg(' 的「') + taskName(source, phase) + msg('」，这份文档来自该前置任务。');
        // Open the authorized edition in the requirement that owns it.
        // A prerequisite does not transfer ownership or citation rights.
        const origin = view.documentOrigin(id, req) ?? view.documentOrigin(id, source.requirementId);
        if (!origin) continue;
        const material: Target = { kind: 'document', id, req: origin,
          ...(origin !== req ? { recommendedFrom: req } : {}) };
        offer({ target: material, anchor, task: task.id, label,
          rank: expected === 'brief' ? 2 : 6, agent, reason,
          match: overlap(work, doc.title + ' ' + doc.text) });
      }
    }
  }
  const list = [...options.values()].sort(better);
  const first = list[0];
  if (!first) return;
  const tied = list.filter(other => !better(first, other) && first.label === other.label);
  if (tied.length > 1) return { ...first, alternative: tied, label: first.label + ' ' + tied.length };
  return first;
}

export function readDay(v: View, row: Row) {
  const { r, current, late } = row;
  const today = day(v.today), due = day(r.currentPlan) - today;
  const at = current?.plannedDate;
  const milestone = r.nextNode?.plannedDate;
  const offset = at ? day(at) - today : Infinity;
  const next = milestone ? day(milestone) - today : Infinity;
  const changed = r.changes.findIndex(c => c.occurredAt !== undefined
    && Date.parse(c.occurredAt) <= Date.parse(v.snapshot.observedAt) && v.businessDate(c.occurredAt) === v.today);
  const blocked = row.activePhases.some(p => p.tasks.some(t => t.state === 'blocked'));
  const open = r.lifecycle === 'active';
  const known = r.scheduleCoverage !== 'unknown';
  const near = known ? Math.min(offset >= 0 ? offset : Infinity, next >= 0 ? next : Infinity, due >= 0 ? due : Infinity) : Infinity;
  const word = (n: number) => n === 0 ? msg('今天') : n === 1 ? msg('明天') : msg('后天');
  const signal = !open ? msg('已完成') : !known ? msg('排期待核') : late ? msg('超期 ') + dayCount(-due)
    : due <= 2 ? language() === 'en' ? ['Due today', 'Due tomorrow', 'Due in two days'][due] : word(due) + '交付' : changed >= 0 ? msg('今日改期')
    : blocked ? msg('任务受阻') : next <= 2 && next >= 0 ? word(next) + (language() === 'en' ? ' · Next' : '下一步')
    : offset <= 2 && offset >= 0 ? word(offset) + (language() === 'en' ? ' · Milestone' : '节点') : msg('交付 ') + md(r.currentPlan);
  // Sort by things that can be acted on in this observation. Never use
  // host clock, source array order, a privileged requirement ID or a fake user.
  const priority = !open ? 10 : changed >= 0 ? 0 : near === 0 ? 1 : late ? 2 : due <= 2 ? 3
    : blocked ? 4 : near <= 2 ? 5 : 6;
  const distance = Math.min(Math.abs(offset), Math.abs(next), Math.abs(due));
  return { row, signal, priority, near, distance, blocked,
    change: changed >= 0 ? changeId(r, changed) : undefined };
}
export type DayEntry = ReturnType<typeof readDay>;

export function attention(view: View) {
  const now = Date.parse(view.snapshot.observedAt);
  const entries = view.rows.map(r => readDay(view, r)).sort((a, b) =>
    a.priority - b.priority || a.distance - b.distance || a.row.r.id.localeCompare(b.row.r.id));
  // An explicit person trace is the only personal context in the synthetic
  // host. Never identify a viewer from a display name or a previous visitor.
  const scopes = new Map<string | undefined, Map<string, Spotlight>>();
  const marksFor = (person?: string) => {
    const prior = scopes.get(person);
    if (prior) return prior;
    const marks = new Map<string, Spotlight>();
    for (const row of view.rows) {
      const mark = infer(view, row, now, person);
      if (mark) marks.set(row.r.id, mark);
    }
    scopes.set(person, marks);
    return marks;
  };
  // Start around the work that moved today and the closest live phases.
  // The index also covers overdue work whose entire route lies in the past.
  const atDay = day(view.today);
  const priority = (entry: DayEntry) => {
    if (entry.row.r.lifecycle !== 'active') return Infinity;
    if (entry.change) return -2;
    if (entry.row.current?.plannedDate === view.today) return -1;
    const at = entry.row.current?.plannedDate;
    return at ? Math.abs(atDay - day(at)) : Infinity;
  };
  const usual = entries.slice().sort((a, b) => priority(a) - priority(b) || a.row.r.id.localeCompare(b.row.r.id));
  // With a known viewer, the four most pressing requirements where they have
  // current work lead the spatial attention order, so overdue or due-today
  // responsibility is visible at first open. All remaining requirements keep
  // the normal portfolio order around them; no requirement is removed.
  const personal = personalWork(view);
  const lead: string[] = [];
  for (const item of personal?.current ?? []) {
    if (!lead.includes(item.reqId)) lead.push(item.reqId);
    if (lead.length === 4) break;
  }
  const centers = lead.length ? [
    ...lead.map(id => usual.find(entry => entry.row.r.id === id)).filter((entry): entry is DayEntry => !!entry),
    ...usual.filter(entry => !lead.includes(entry.row.r.id))
  ] : usual;
  const readings = collectReadings(view);
  return { entries, marks: marksFor(), marksFor, centers, readings, personal: personalChanges(view, readings) };
}
