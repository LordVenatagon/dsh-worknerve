import { keyOf, type Target, type View } from './data.ts';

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
    const doc = view.documents.get(other);
    const evidence = view.evidence.get(other);
    let target: Target;
    let caption: string;
    let at: string | undefined;
    if (event && edge.kind === 'relatedTo' && event.requirementId === owner && event.objectId
        && view.taskHistory.get(event.objectId)?.some(e => e.id === other)) {
      target = { kind: 'event', id: other, req: owner };
      const runs = view.testRuns.get(event.objectId) ?? [];
      const index = runs.indexOf(event);
      caption = index < 0 ? (event.type === 'repair' ? '修复' : '工作记录')
        : '第 ' + (runs.length - index) + ' 轮 · ' + (event.type === 'test-passed' ? '通过' : '未通过');
      at = event.at;
    } else if (edge.to === id && edge.kind === 'about' && doc && view.byId.get(owner)?.docs.includes(other)) {
      target = { kind: 'document', id: other, req: owner };
      caption = '原文 · ' + doc.version;
      at = doc.updatedAt;
    } else if (edge.to === id && edge.kind === 'supports' && evidence && evidence.requirementId === owner
        && (!evidence.taskId || evidence.taskId === here.objectId)) {
      target = { kind: 'evidence', id: other, req: owner };
      caption = '证据';
      at = evidence.observedAt;
    } else return [];
    const place = view.places.get(keyOf(target));
    if (!place || (at && !(Date.parse(at) <= Date.parse(view.snapshot.observedAt)))) return [];
    seen.add(other);
    return [{ target, caption, at, title: place.title, source: edge.label, task: event?.objectId }];
  }).sort((a, b) => (a.at ? Date.parse(a.at) : Infinity) - (b.at ? Date.parse(b.at) : Infinity)
    || a.target.id.localeCompare(b.target.id));
}
