import type {
  BindingAction, BindingLabel, BusinessTarget, NativeOutcome, VerifiedSession
} from '@worknerve/contracts/nextgen';
import type { createNextGenStore } from '../infrastructure/nextgen-store.ts';
import { githubSummary } from '../domains/context/github.ts';
import { resolveTarget, targetKey, transition, workSummary } from '../domains/binding/index.ts';

type Store = ReturnType<typeof createNextGenStore>;
type Command = {
  action: BindingAction; requestId: string; revision: number; version: number; target: BusinessTarget;
};

// Called only by the trusted host. No handle, host namespace, subject or
// generation is accepted from a tool argument or deserialized by a ViewClient.
export function bindNativeSession(store: Store, session: VerifiedSession, generation: number, closed: () => boolean, github = false) {
  const subject = store.principal;
  const scope = { ...session, subject, generation, accessEpoch: store.personalControl ? store.meta().epoch : undefined };
  const records = store.sessions(scope);
  const valid = () => {
    if (closed()) return false;
    const grant = store.getGrant(subject);
    return grant?.active === true && grant.generation === generation;
  };
  function branch(t: BusinessTarget) {
    if (!valid()) return;
    const row = store.readRequirementScoped({ kind: 'requirement', requirementId: t.requirementId }, subject, generation);
    if (row.status === 'ok') return row;
  }
  function repository(t: BusinessTarget) {
    if (!valid()) return;
    const summary = githubSummary(store.readCurrentSnapshot(),t);
    if (summary && valid() && store.meta().version === summary.version) return summary;
  }
  function label(t: BusinessTarget): BindingLabel | undefined {
    if (github) return repository(t)?.target;
    const r = branch(t)?.requirement;
    const selected = r && resolveTarget(r, t);
    if (r && selected) return { kind: t.kind, id: t.id, requirementId: r.id, title: selected.title, requirement: r.title };
  }
  function page(target?: BusinessTarget) {
    if (!valid()) return;
    const version = store.meta().version;
    const selected = target && label(target);
    if (target && !selected) return;
    const { revision, edges, primary } = records.snapshot();
    const links = edges.flatMap(({ edge, target: t }) => {
      const text = label(t);
      return text ? [{ ...text, primary: edge === primary, activities: records.activities(edge) }] : [];
    });
    const related = target ? records.reverse(targetKey(target)) : [];
    if (valid() && version === store.meta().version)
      return { version, revision, generation, links, related, ...(selected ? { target: selected } : {}) };
  }
  function mutate(input: Command) {
    const { target, action, requestId, revision, version } = input;
    if (!valid() || !requestId || !label(target)) return;
    const key = targetKey(target);
    return records.mutate({ action, requestId, revision, version, target: key }, (state, id) => {
      const prior = state.edges.find(e => targetKey(e.target) === key);
      const operation = transition(action, !!prior, !!prior && prior.edge === state.primary);
      if (!operation || (!prior && state.edges.length >= 16)) return;
      const add = operation === 'add' || operation === 'add-and-select';
      const remove = operation === 'remove' || operation === 'remove-and-unselect';
      const primary = operation === 'select' || operation === 'add-and-select' ? prior?.edge ?? id
        : operation === 'unselect' || operation === 'remove-and-unselect' ? null : state.primary;
      return { add, remove, primary };
    });
  }
  const revision = () => valid() ? records.snapshot().revision : undefined;
  function begin(start: number, turn: number, expectedRevision: number, observedAt: string) {
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(turn) || turn < 1 ||
        !valid() || !records.begin(start, turn, expectedRevision, observedAt)) return;
    const review = store.review?.projection();
    // The Turn's original edge stays fixed when the user changes the default.
    // Removing that edge or changing the grant invalidates its reads forever.
    function context() {
      if (!valid() || store.review?.projection()?.revision !== review?.revision || store.review?.failed()) return;
      const target = records.active(start);
      if (github) return target && repository(target);
      const record = target && branch(target);
      if (!target || !record || !valid() || store.meta().version !== record.version) return;
      if (target.requirementId === 'R-101' && store.scheduleCursor()?.pendingThrough !== undefined) return;
      const summary = workSummary(record, target);
      if (!review || !summary) return summary;
      if (review.phase === 'pending' || store.review?.blocked()) {
        const { currentPlan, change, plannedDate, ...safe } = summary;
        return { ...safe, scheduleCoverage: 'unknown' as const, scheduleReview: review };
      }
      return { ...summary, scheduleReview: review };
    }
    return {
      context,
      read(version: number) {
        return context()?.version === version && records.read(start, version);
      },
      end(outcome: Exclude<NativeOutcome, 'running'>) {
        return valid() && records.end(start, outcome);
      }
    };
  }
  return { valid, page, mutate, begin, revision, generation };
}
