import type { View } from './data.ts';

// Resolve IDs from this read only. Raw edges and matching task history
// are never a substitute for the host's activity references.
export function activityContext(v: View, id: string) {
  const activity = v.activity.get(id);
  const task = activity?.objectId && v.tasks.get(activity.objectId);
  const req = activity?.requirementId;
  if (!task || !req || task.requirementId !== req || !task.agentActivityIds.includes(id)) return;
  const at = Date.parse(activity.at ?? ''), observed = Date.parse(v.snapshot.observedAt);
  if (!(at <= observed)) return;
  const refs = v.snapshot.activityReferences?.find(r => r.activityId === id && r.taskId === task.id);
  const history = v.taskHistory.get(task.id) ?? [];
  const cited = history.filter(e => refs?.citedEventIds.includes(e.id));
  const documents = (refs?.documentIds ?? []).flatMap(id => v.documents.get(id) ?? []);
  const proof = (refs?.evidenceIds ?? []).flatMap(id => v.evidence.get(id) ?? []);
  const later = history.filter(e => Date.parse(e.at!) > at);
  return { task, cited, documents, proof, later };
}
