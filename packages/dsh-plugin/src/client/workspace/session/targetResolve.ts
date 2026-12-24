import { keyOf, type Target, type View } from '../domain/data.ts';
import { bindReading } from './scene.ts';

// A reference may carry the caller's parent hints. They only narrow the
// match: a hint can reject a reference, never move it to another owner.
export type Reference = Target & { phase?: string; task?: string };

// Resolve references against the live projection. A label, array position or
// a caller's parent hint cannot move an object to a different requirement.
// Pure and stateless: no DOM, no storage, no observation lifetime.
export function resolveTarget(v: View, t: Reference): Target | undefined {
  const { kind, id, req, revision, match, recommendedFrom } = t;
  const base: Target = { kind, id, req, revision, match, recommendedFrom };
  if (t.cluster && kind !== 'change') {
    const cluster = t.cluster.flatMap(item => item.cluster ? [] : resolveTarget(v, item) ?? []);
    return cluster.length ? { ...cluster[0], cluster } : undefined;
  }
  const bound = bindReading(v, t.cluster ? { ...base, cluster: t.cluster } : base);
  const p = bound && v.places.get(keyOf(bound));
  if (!bound || !p || p.kind !== kind || p.id !== bound.id) return;
  if (req != null && (!v.byId.has(req) || (kind !== 'document' && p.req && p.req !== req))) return;
  if (recommendedFrom && kind === 'document' && !v.documentOrigin(id, recommendedFrom)) return;
  if (t.task && kind === 'document') {
    const source = v.tasks.get(t.task);
    if (!source || (req && source.requirementId !== req) || !v.documentsFor(source).includes(id)) return;
    bound.req = source.requirementId;
  }
  if (kind === 'task') {
    const task = v.tasks.get(id);
    if (!task || task.requirementId !== p.req || (t.phase && t.phase !== task.phaseId) || !v.phases.get(task.phaseId)?.tasks.includes(task)) return;
  }
  if (kind === 'phase' && v.phases.get(id)?.requirementId !== p.req) return;
  return { ...bound, req: bound.req ?? p.req };
}

// Rebind a remembered path after a refresh; references that no longer resolve
// in the authorized projection are dropped rather than guessed.
export function rebindTargets(v: View, path: readonly Target[]): Target[] {
  return path.flatMap(t => resolveTarget(v, t) ?? []);
}
