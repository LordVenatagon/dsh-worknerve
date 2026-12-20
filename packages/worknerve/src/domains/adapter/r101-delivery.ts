import type {
  NextGenBasis, NextGenEdge, NextGenEvent, NextGenSourceSnapshot
} from '@worknerve/contracts/nextgen';
import { canonicalJsonText } from './nextgen.ts';

// A synthetic R-101 read may publish a new edition, or record a specific
// implementation finishing against a known edition. It cannot submit a
// partial workspace, free-form edges, test outcomes or a release decision.
export type Delivery = Readonly<{
  taskId: string; eventId: string; summary: string; documentId: string; version: string;
} & ({ kind: 'revision'; replaces: string; previousVersion: string; text: string }
  | { kind: 'implementation-completed' })>;

function decode(value: unknown): Delivery | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const raw = value as Record<string, unknown>;
  const keys = ['kind', 'taskId', 'eventId', 'summary', 'documentId', 'version'];
  if (raw.kind === 'revision') keys.push('replaces', 'previousVersion', 'text');
  else if (raw.kind !== 'implementation-completed') return;
  if (Object.keys(raw).length !== keys.length) return;
  for (const key of keys) {
    const field = raw[key];
    if (!Object.hasOwn(raw, key) || typeof field !== 'string' || !field.trim()) return;
    if (key !== 'text' && key !== 'summary' && field.trim() !== field) return;
  }
  return Object.freeze(Object.fromEntries(keys.map(k => [k, raw[k]]))) as Delivery;
}

/** Called only after the envelope, both pages and their occurrence agree. */
export function readDelivery(unit: unknown): Delivery | 'invalid' | undefined {
  const [a, b] = (unit as { pages: Record<string, unknown>[] }).pages;
  if (!Object.hasOwn(a, 'delivery') && !Object.hasOwn(b, 'delivery')) return;
  const first = decode(a.delivery), second = decode(b.delivery);
  if (!first || !second || canonicalJsonText(first) !== canonicalJsonText(second)) return 'invalid';
  return first;
}

export function applyDelivery(snapshot: NextGenSourceSnapshot, input: Delivery, proof: NextGenBasis,
  at: string, actualDate: string): NextGenSourceSnapshot | undefined {
  const requirementId = 'R-101';
  const row = snapshot.requirements.find(r => r.id === requirementId);
  const phase = row?.phases.find(p => p.tasks.some(t => t.id === input.taskId));
  const task = phase?.tasks.find(t => t.id === input.taskId);
  if (!row || !phase || !task || !proof.source || !proof.observedAt || row.lifecycle !== 'active') return;
  const authoring = input.kind === 'revision';
  const baseId = authoring ? input.replaces : input.documentId;
  const origin = snapshot.documents.find(d => d.id === baseId);
  if (!origin || origin.kind !== 'design' || !origin.updatedAt || Date.parse(origin.updatedAt) > Date.parse(at)
    || snapshot.edges.some(e => e.kind === 'supersedes' && e.to === origin.id)) return;
  const author = row.phases.find(p => p.kind === 'design' && p.tasks.some(t => origin.links.includes(t.id)));
  if (!author) return;
  const { eventId, documentId, version, summary } = input;
  let documents = snapshot.documents;
  const edges: NextGenEdge[] = [...snapshot.edges];
  const edge = (from: string, to: string, kind: string) =>
    edges.push({ id: 'link-' + eventId + '-' + kind + '-' + from, from, to, kind });
  if (input.kind === 'revision') {
    if (phase !== author || !origin.links.includes(task.id) || !task.relatedDocumentIds.includes(origin.id)
      || origin.version !== input.previousVersion || origin.version === version || documentId === origin.id) return;
    documents = [...documents, { id: documentId, title: origin.title, kind: origin.kind, version,
      links: [task.id], updatedAt: at, text: input.text }];
    edge(documentId, origin.id, 'supersedes');
  } else {
    if (phase.kind !== 'implementation' || task.state !== 'active' || task.actualDate
      || origin.version !== version || !author.tasks.some(a => origin.links.includes(a.id) && task.dependsOn.includes(a.id))) return;
  }
  // A version arriving does not complete work. Only the separate, explicit
  // completion occurrence may advance this one implementation task.
  const updated = { ...task, ...(!authoring ? { state: 'done' as const, actualDate } : {}),
    relatedDocumentIds: [...new Set([...task.relatedDocumentIds, documentId])],
    evidenceIds: [...task.evidenceIds, proof.id] };
  const event: NextGenEvent = { id: eventId, label: summary, at, requirementId, objectId: task.id, source: proof.source,
    ...(authoring ? { type: 'document-revised' } : { type: 'task-progress', taskStateAtEvent: 'done' }) };
  edge(eventId, task.id, 'about');
  edge(documentId, eventId, 'about');
  edge(proof.id, eventId, 'supports');
  return { ...snapshot, documents, edges, events: [...snapshot.events, event],
    evidence: [...snapshot.evidence, { ...proof, requirementId, taskId: task.id }],
    requirements: snapshot.requirements.map(r => r !== row ? r : { ...r, phases: r.phases.map(p => p !== phase ? p
      : { ...p, tasks: p.tasks.map(t => t === task ? updated : t) }) }) };
}
