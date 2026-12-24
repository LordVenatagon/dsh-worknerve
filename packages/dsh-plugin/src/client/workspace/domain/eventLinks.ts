import { language, msg, term } from '../i18n/locale.ts';
import { keyOf, type Snapshot, type Target, type View } from './data.ts';

type Signal = Snapshot['events'][number];

export function eventText(v: View, branch: { id: string }, e: Signal) {
  const runs = v.testRuns.get(branch.id) ?? [];
  const i = runs.indexOf(e);
  if (i >= 0) return { tag: language() === 'en' ? 'Run ' + (runs.length - i) : '第 ' + (runs.length - i) + ' 轮', state: e.type === 'test-passed' ? '通过' : '未通过', title: e.label };
  if (e.type === 'task-started') return { tag: msg('开始'), state: '', title: msg('开始执行') };
  if (e.type === 'document-revised') return { tag: msg('修订'), state: '', title: e.label };
  if (e.type === 'repair') return { tag: msg('修复'), state: '', title: e.label };
  if (e.type === 'blocked') return { tag: msg('受阻'), state: '受阻', title: e.label };
  return { tag: msg('进展'), state: '', title: e.label };
}

// One directed relation governs entry from a run, reverse lookup from a
// deliverable, and placement on the task timeline. A shared task, timestamp
// or version is never enough to associate a source with a specific run.
function sourceRelation(v: View, edge: Snapshot['edges'][number]) {
  const event = v.events.get(edge.to);
  if (!event?.objectId || !event.requirementId) return;
  const task = v.tasks.get(event.objectId);
  if (!task || task.requirementId !== event.requirementId || !v.taskHistory.get(task.id)?.includes(event)) return;
  const req = task.requirementId, id = edge.from;
  const doc = edge.kind === 'about' && v.documents.get(id);
  const proof = edge.kind === 'supports' && v.evidence.get(id);
  let source: Target, at: string | undefined;
  if (doc && v.documentOrigin(id, req)) {
    source = { kind: 'document', id, req };
    at = doc.updatedAt;
  } else if (proof && proof.requirementId === req && (!proof.taskId || proof.taskId === task.id)
    && (!proof.nodeId || proof.nodeId === task.id || proof.nodeId === task.phaseId)) {
    source = { kind: 'evidence', id, req };
    at = proof.observedAt;
  } else return;
  if (!v.places.has(keyOf(source)) || (at && !(Date.parse(at) <= Date.parse(v.snapshot.observedAt)))) return;
  return { event, source, at, task };
}

export function sourceEvents(v: View, target: Target) {
  const req = target.kind === 'document' ? v.documentOrigin(target.id, target.req) : v.evidence.get(target.id)?.requirementId;
  if (!req || (target.req && req !== target.req)) return [];
  const seen = new Set<string>();
  return v.edges(target.id).flatMap(edge => {
    if (edge.from !== target.id || seen.has(edge.to)) return [];
    const link = sourceRelation(v, edge);
    if (!link || link.source.kind !== target.kind || link.source.req !== req) return [];
    seen.add(edge.to);
    return [link];
  }).sort((a, b) => Date.parse(b.event.at!) - Date.parse(a.event.at!) || a.event.id.localeCompare(b.event.id));
}

/** A shared date, similar title or shared task does not prove that a repair
 * belongs to a failed run. Follow only explicit, authorized source links. */
export function eventLinks(view: View, id: string) {
  const here = view.events.get(id);
  const owner = here?.requirementId;
  if (!owner || !here.objectId || !view.taskHistory.get(here.objectId)?.some(e => e.id === id)) return [];
  const seen = new Set<string>([id]);
  return view.edges(id).flatMap(edge => {
    const other = edge.from === id ? edge.to : edge.from;
    if (seen.has(other)) return [];
    const event = view.events.get(other);
    let target: Target;
    let caption: string;
    let at: string | undefined;
    if (event && edge.kind === 'relatedTo' && event.requirementId === owner && event.objectId
        && view.taskHistory.get(event.objectId)?.some(e => e.id === other)) {
      target = { kind: 'event', id: other, req: owner };
      const info = eventText(view, { id: event.objectId }, event);
      caption = info.state && term(info.state) !== info.tag ? info.tag + ' · ' + term(info.state) : info.tag;
      at = event.at;
    } else {
      const link = edge.to === id && sourceRelation(view, edge);
      if (!link) return [];
      target = link.source;
      caption = target.kind === 'document' ? msg('原文 · ') + view.documents.get(other)!.version : msg('证据');
      at = link.at;
    }
    const place = view.places.get(keyOf(target));
    if (!place || (at && !(Date.parse(at) <= Date.parse(view.snapshot.observedAt)))) return [];
    seen.add(other);
    return [{ target, caption, at, title: place.title, source: edge.label, task: event?.objectId }];
  }).sort((a, b) => (a.at ? Date.parse(a.at) : Infinity) - (b.at ? Date.parse(b.at) : Infinity)
    || a.target.id.localeCompare(b.target.id));
}
