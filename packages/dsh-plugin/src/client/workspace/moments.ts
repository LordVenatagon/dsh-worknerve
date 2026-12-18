import { day, keyOf, type Snapshot, type Target, type View } from './data.ts';
import { type Branch, type Leaf, type Stop } from './geometry.ts';

export type Signal = Snapshot['events'][number];
export const tone = (s: string) => s === '未通过' ? 'fail'
  : s === '受阻' || s === '结果不一致' || s === '结果待核' ? 'blocked'
  : s === '通过' || s === '已完成' ? 'pass' : s === '进行中' ? 'active' : 'waiting';

export function eventText(v: View, branch: Branch, e: Signal) {
  const runs = v.testRuns.get(branch.id) ?? [];
  const i = runs.indexOf(e);
  if (i >= 0) return { tag: '第 ' + (runs.length - i) + ' 轮', state: e.type === 'test-passed' ? '通过' : '未通过', title: e.label };
  if (e.type === 'task-started') return { tag: '开始', state: '', title: '开始执行' };
  if (e.type === 'repair') return { tag: '修复', state: '', title: e.label };
  if (e.type === 'blocked') return { tag: '受阻', state: '受阻', title: e.label };
  return { tag: '进展', state: '', title: e.label };
}

export function observedAt(v: View, leaf: Leaf) {
  const at = leaf.kind === 'document' ? v.documents.get(leaf.id)?.updatedAt
    : leaf.kind === 'activity' ? v.activity.get(leaf.id)?.at
    : leaf.kind === 'evidence' ? v.evidence.get(leaf.id)?.observedAt : undefined;
  return at && Date.parse(at) <= Date.parse(v.snapshot.observedAt) ? at : undefined;
}

/** References to the whole requirement and reports reused across stages
 * are useful while reading. They should not look like this task progressed
 * every time a shared file changed. A design or an explicit work product
 * can still be reached from the particular work it supports. */
export function relevance(v: View, stage: Stop, b: Branch, leaf: Leaf) {
  if (leaf.kind !== 'document') return 'work';
  const doc = v.documents.get(leaf.id);
  if (!doc) return 'reference';
  const owners = stage.branches.filter(t => doc.links.includes(t.id));
  const belongs = doc.links.includes(stage.id) || owners.length > 0;
  if (belongs && (owners.length > 1 || doc.links.includes(stage.id))) return 'shared';
  if (doc.kind === 'design' && (stage.source.kind === 'implementation' || stage.source.kind === 'design')) return 'work';
  if (!belongs) return 'reference';
  // A cross-stage handoff is identifiable through its source relation.
  const product = v.edges(doc.id).some(edge => edge.from === doc.id && edge.kind === 'about'
    && (edge.to === b.id || v.events.get(edge.to)?.objectId === b.id));
  if (!product && doc.links.some(id => v.tasks.get(id)?.phaseId && v.tasks.get(id)?.phaseId !== stage.id))
    return 'reference';
  return 'work';
}

export type Moment = {
  target: Target; at: string; date: string; n: number; event?: Signal; asset?: Leaf; sources: Leaf[];
};

/** A source is folded into an occurrence only when the source names that
 * event AND the displayed minute agrees. Retain the source's own seconds.
 * Merely updating a document on the
 * same day as a failure is not evidence for the failure. */
export function taskMoments(v: View, b: Branch) {
  const moments: Moment[] = [];
  const references: Leaf[] = [];
  const byEvent = new Map<string, Moment>();
  const add = (target: Target, at: string, event?: Signal, asset?: Leaf) => {
    const m: Moment = { target, at, date: v.time(at).slice(0, 10), n: v.atDay(at)!, event, asset, sources: [] };
    if (event) byEvent.set(event.id, m);
    moments.push(m);
  };
  for (const e of v.taskHistory.get(b.id) ?? []) add({ kind: 'event', id: e.id, req: b.req }, e.at!, e);
  for (const leaf of b.leaves) {
    if (leaf.kind === 'person' || !v.places.has(keyOf(leaf))) continue;
    const at = observedAt(v, leaf);
    if (!at) { references.push(leaf); continue; }
    const parents = v.edges(leaf.id).flatMap(edge => {
      const m = byEvent.get(edge.to);
      if (m && edge.from === leaf.id && Math.floor(Date.parse(m.at) / 60000) === Math.floor(Date.parse(at) / 60000)
          && (leaf.kind === 'document' && edge.kind === 'about'
            || leaf.kind === 'evidence' && edge.kind === 'supports'
              && v.evidence.get(leaf.id)?.requirementId === b.req
              && (!v.evidence.get(leaf.id)?.taskId || v.evidence.get(leaf.id)?.taskId === b.id))) return [m];
      return [];
    });
    if (parents.length === 1) parents[0].sources.push(leaf);
    else add(leaf, at, undefined, leaf);
  }
  moments.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.target.id.localeCompare(b.target.id));
  return { moments, references };
}

/** Ruler positions are never compacted. Only the reading strands below a
 * dense group of marks can share space. Preserve chronological order even
 * on a phone, including the date boundary and precise elapsed times. */
export function strands(moments: Moment[], width: number, x: (n: number) => number, event?: string) {
  const groups: Moment[][] = [];
  for (const m of moments) {
    if (!groups.length || groups.at(-1)![0].date !== m.date) groups.push([]);
    groups.at(-1)!.push(m);
  }
  const slots = Math.max(1, Math.floor(width / 286));
  while (groups.length > slots) {
    let gap = Infinity, pos = 0;
    for (let i = 1; i < groups.length; i++) {
      const a = groups[i - 1], b = groups[i];
      const distance = (day(b[0].date) - day(a.at(-1)!.date)) * (a.length + b.length);
      if (distance < gap) { gap = distance; pos = i; }
    }
    groups[pos - 1].push(...groups.splice(pos, 1)[0]);
  }
  return groups.map(items => {
    const pin = items.find(m => m.target.id === event) ?? items.find(m => m.event?.type.startsWith('test-'))
      ?? items[0];
    return { items, pin, x: x(pin.n) };
  });
}
