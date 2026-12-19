import type {
  NextGenActivityReferences, NextGenSourceSnapshot, NextGenTask
} from '@worknerve/contracts/nextgen';

type Source = Pick<NextGenSourceSnapshot,
  'requirements' | 'events' | 'documents' | 'evidence' | 'agentActivities' | 'observedAt' | 'edges'>;

const instant = (at?: string) => Date.parse(at ?? '');
const index = <T extends { id: string }>(records: readonly T[]) => new Map(records.map(item => [item.id, item]));

/** Resolve the original inputs and subsequent verification against the
 * same granted observation. No traversal through other tasks or actors. */
export function activityReferences(source: Source): NextGenActivityReferences[] {
  const cutoff = instant(source.observedAt);
  const tasks = new Map<string, NextGenTask>();
  const requirementOf = new Map<string, string>();
  const editions = new Map<string, Set<string>>();
  for (const r of source.requirements) {
    requirementOf.set(r.id, r.id);
    const attached = new Set<string>();
    for (const phase of r.phases) {
      requirementOf.set(phase.id, r.id);
      for (const task of phase.tasks) {
        tasks.set(task.id, task);
        requirementOf.set(task.id, r.id);
        for (const id of task.relatedDocumentIds) attached.add(id);
      }
    }
    editions.set(r.id, attached);
  }
  for (const doc of source.documents) for (const link of doc.links) {
    const requirement = requirementOf.get(link);
    if (requirement) editions.get(requirement)!.add(doc.id);
  }

  const events = index(source.events), documents = index(source.documents), evidence = index(source.evidence);
  const activities = index(source.agentActivities);
  const references = new Map<string, Set<string>>();
  const support = new Map<string, Set<string>>();
  for (const { from, to, kind } of source.edges) {
    const links = kind === 'about' ? references : kind === 'supports' ? support : undefined;
    const id = kind === 'about' ? from : to;
    if (!links || !activities.has(id)) continue;
    if (!links.has(id)) links.set(id, new Set());
    links.get(id)!.add(kind === 'about' ? to : from);
  }

  const result: NextGenActivityReferences[] = [];
  for (const a of source.agentActivities) {
    const at = instant(a.at);
    const task = a.objectId && tasks.get(a.objectId);
    if (!task || !a.requirementId || a.requirementId !== task.requirementId
      || !task.agentActivityIds.includes(a.id) || !(at <= cutoff)) continue;
    const citedEventIds: string[] = [], documentIds: string[] = [], evidenceIds: string[] = [];
    for (const id of references.get(a.id) ?? []) {
      const event = events.get(id);
      if (event?.objectId === task.id && event.requirementId === a.requirementId
        && event.source?.trim() && instant(event.at) <= at) citedEventIds.push(id);
      const doc = documents.get(id);
      if (doc && editions.get(a.requirementId)?.has(id) && instant(doc.updatedAt) <= at) documentIds.push(id);
    }
    // Supporting proof may arrive later than the action. A timestamp on
    // the same task alone does not establish an input or a result.
    for (const id of support.get(a.id) ?? []) {
      const proof = evidence.get(id);
      if (proof?.requirementId === a.requirementId && (proof.taskId ?? proof.nodeId) === task.id
        && (!proof.nodeId || proof.nodeId === task.id || proof.nodeId === task.phaseId)
        && proof.source?.trim() && instant(proof.observedAt) <= cutoff) evidenceIds.push(id);
    }
    if (!citedEventIds.length && !documentIds.length && !evidenceIds.length) continue;
    citedEventIds.sort((x, y) => instant(events.get(x)!.at) - instant(events.get(y)!.at) || x.localeCompare(y));
    result.push({ activityId: a.id, taskId: task.id, citedEventIds, documentIds, evidenceIds });
  }
  return result;
}
