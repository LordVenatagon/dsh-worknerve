import type { View } from './data.ts';

// A task's history is not an Agent's input. Only directed links in the
// authorized view identify referenced runs, editions and supporting proof.
export function activityContext(v: View, id: string) {
  const activity = v.activity.get(id);
  const task = activity?.objectId && v.tasks.get(activity.objectId);
  const req = activity?.requirementId;
  if (!task || !req || task.requirementId !== req || !task.agentActivityIds.includes(id)) return;
  const at = Date.parse(activity.at ?? ''), observed = Date.parse(v.snapshot.observedAt);
  if (!(at <= observed)) return;
  const edges = v.edges(id);
  const references = new Set(edges.filter(e => e.from === id && e.kind === 'about').map(e => e.to));
  const support = new Set(edges.filter(e => e.to === id && e.kind === 'supports').map(e => e.from));
  const history = v.taskHistory.get(task.id) ?? [];
  const cited = history.filter(e => references.has(e.id) && Date.parse(e.at!) <= at);
  const documents = [...references].flatMap(docId => {
    const doc = v.documents.get(docId);
    return doc?.updatedAt && Date.parse(doc.updatedAt) <= at && v.documentOrigin(docId, req) ? [doc] : [];
  });
  // A verification receipt can be written *after* the activity. Show its
  // own timestamp, without crediting the Agent with a task outcome.
  const proof = [...support].flatMap(proofId => {
    const e = v.evidence.get(proofId);
    return e?.source && e.observedAt && Date.parse(e.observedAt) <= observed
      && v.taskForEvidence(e) === task ? [e] : [];
  });
  const later = history.filter(e => Date.parse(e.at!) > at);
  return { task, cited, documents, proof, later };
}
