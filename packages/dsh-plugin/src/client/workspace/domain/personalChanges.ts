import { msg } from '../i18n/locale.ts';
import { taskName, type Task, type View } from './data.ts';
import type { Reading, Readings } from './signals.ts';

// A personal view is a lens over authorized records. It shares receipt keys
// with the calendar, including documents reached through multiple tasks.
export type PersonalChange = { reading: Reading; reason: string; owned?: string };
export function subjectTask(v: View, r: Reading) {
  const { kind, id } = r.target;
  const proof = kind === 'evidence' && v.evidence.get(id);
  const related = kind === 'event' ? v.events.get(id)?.objectId
    : proof ? v.taskForEvidence(proof)?.id
    : kind === 'activity' ? v.activity.get(id)?.objectId : undefined;
  const t = related ? v.tasks.get(related) : undefined;
  return t?.requirementId === r.req ? t : undefined;
}
export function taskSubject(v: View, r: Reading) {
  const t = subjectTask(v, r);
  if (!t) return;
  const owners = t.ownerIds.map(v.name).join('、');
  return [owners, taskName(t, v.phases.get(t.phaseId)!)].filter(Boolean).join(' · ');
}

export function personalChanges(v: View, readings: Readings) {
  const byKey = new Map<string, PersonalChange>();
  const viewer = v.viewer?.personId;
  if (!viewer || !v.people.has(viewer)) return byKey;
  const owns = (t: Task) => t.ownerIds.includes(viewer) && t.state !== 'cancelled';
  const name = (t: Task) => taskName(t, v.phases.get(t.phaseId)!);
  const names = (list: Task[]) => [...new Set(list.map(name))].join('、');
  for (const { r, all } of v.rows) {
    // Keep explicitly owned completed tasks in history. They no longer
    // contribute to the open-work or requirement reschedule counts.
    const mine = all.filter(owns);
    if (!mine.length) continue;
    const open = mine.filter(t => t.state !== 'done');
    const linkedTo = (id: string) => [...v.dependents.get(id) ?? []].flatMap(owner => {
      const task = v.tasks.get(owner);
      return task && task.requirementId === r.id && owns(task) ? [task] : [];
    });
    for (const reading of readings.byReq.get(r.id) ?? []) {
      const { kind, id } = reading.target;
      const subject = subjectTask(v, reading);
      const docs = kind === 'document' ? (v.documentTasks.get(id) ?? []).filter(t => t.requirementId === r.id) : [];
      const owned = subject ? (owns(subject) ? [subject] : []) : docs.filter(owns);
      const ownerTask = owned.length ? names(owned) : undefined;
      let reason = ownerTask ? msg('我负责 · ') + ownerTask : '';
      if (!ownerTask && kind === 'document') {
        const linked = docs.flatMap(t => linkedTo(t.id));
        if (linked.length) reason = '「' + names(linked) + msg('」的前置交付物');
      } else if (!ownerTask && subject && kind === 'event') {
        const linked = linkedTo(subject.id).filter(t => t.state !== 'done');
        if (linked.length) reason = '「' + names(linked) + msg('」的前置任务');
      } else if (kind === 'change' && open.length) {
        reason = msg('涉及我负责的「') + names(open) + '」';
      }
      if (!reason) continue;
      const prior = byKey.get(reading.key);
      if (!prior || (ownerTask && !prior.owned)) byKey.set(reading.key, { reading, reason, owned: ownerTask });
    }
  }
  return byKey;
}
