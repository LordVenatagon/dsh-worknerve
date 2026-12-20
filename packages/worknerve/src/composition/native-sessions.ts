import type {
  BindingAction, BindingLabel, BusinessTarget, NativeOutcome, VerifiedSession
} from '@worknerve/contracts/nextgen';
import type { createNextGenStore } from '../infrastructure/nextgen-store.ts';
import { githubSummary } from '../domains/context/github.ts';
import { branchVerification } from '../domains/perception/verification.ts';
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
  function repository(t: BusinessTarget, requested?: number, previous?: ReturnType<Store['readVersion']>, previousDelivery = false) {
    if (!valid()) return;
    const current = store.readCurrentSnapshot();
    const summary = githubSummary(current,t,requested,previous,previousDelivery);
    if (summary && valid() && store.meta().version === summary.version) return summary;
  }
  function label(t: BusinessTarget): BindingLabel | undefined {
    if (github) return repository(t)?.target;
    const r = branch(t)?.requirement;
    const selected = r && resolveTarget(r, t);
    if (r && selected) return { kind: t.kind, id: t.id, requirementId: r.id, title: selected.title, requirement: r.title,
      ...('reference' in selected && selected.reference ? { reference: selected.reference } : {}) };
  }
  function page(target?: BusinessTarget) {
    if (!valid()) return;
    const version = store.meta().version;
    const selected = target && label(target);
    if (target && !selected) return;
    const { revision, edges, primary, additionLimit } = records.snapshot(version);
    const links = edges.flatMap(({ edge, target: t }) => {
      const text = label(t);
      return text ? [{ ...text, primary: edge === primary, activities: records.activities(edge) }] : [];
    });
    const related = target ? records.reverse(targetKey(target)) : [];
    const taskSources = !target && store.taskStatus(version);
    if (valid() && version === store.meta().version)
      return { version, revision, generation, links, related, ...(taskSources && { taskSources }), ...(selected ? { target: selected } : {}),
        ...(additionLimit && target && !edges.some(e => targetKey(e.target) === targetKey(target)) && { additionLimit }) };
  }
  function mutate(input: Command) {
    const { target, action, requestId, revision, version } = input;
    if (!valid() || !requestId || !label(target)) return;
    const key = targetKey(target);
    return records.mutate({ action, requestId, revision, version, target: key }, (state, id) => {
      const prior = state.edges.find(e => targetKey(e.target) === key);
      const operation = transition(action, !!prior, !!prior && prior.edge === state.primary);
      if (!operation) return;
      const add = operation === 'add' || operation === 'add-and-select';
      const remove = operation === 'remove' || operation === 'remove-and-unselect';
      const primary = operation === 'select' || operation === 'add-and-select' ? prior?.edge ?? id
        : operation === 'unselect' || operation === 'remove-and-unselect' ? null : state.primary;
      return { add: add ? target : undefined, remove: remove ? prior?.edge : undefined, primary };
    });
  }
  // Same confirmation, revision step and receipt even when nothing is
  // unavailable. The caller cannot supply an id or learn a hidden count.
  function discard(input: Pick<Command, 'requestId' | 'revision' | 'version'>) {
    if (!valid() || !input.requestId) return;
    return records.mutate({ ...input, action: 'discard', target: '' }, state => ({
      discard: true, primary: state.edges.some(e => e.edge === state.primary) ? state.primary : null
    }));
  }
  // A queued claim is local to one live registration. Even a durable
  // primary that survives a compatible activation cannot restore a queue.
  const registration = Symbol();
  function admission() {
    if (!valid()) return;
    const version = store.meta().version;
    const { revision, primary, edges } = records.snapshot();
    const selected = edges.find(e => e.edge === primary);
    if (!selected || !label(selected.target) || !valid() || store.meta().version !== version) return;
    return { registration, revision, edge: selected.edge, since: selected.since, version };
  }
  // A numeric revision remains the trusted synchronous start API. The host
  // inbox must carry the actual edge and uninterrupted visibility from enqueue.
  function begin(start: number, turn: number, expected: number | NonNullable<ReturnType<typeof admission>>, observedAt: string) {
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(turn) || turn < 1) return;
    const now = admission();
    if (!now || (typeof expected === 'number' ? expected !== now.revision :
      expected.registration !== registration || expected.revision !== now.revision ||
      expected.edge !== now.edge || expected.since !== now.since) ||
      !records.begin(start, turn, now.revision, observedAt, now.edge, now.since, now.version)) return;
    const since = now.since;
    const review = store.review?.projection();
    // The Turn's original edge stays fixed when the user changes the default.
    // Removing that edge or changing the grant invalidates its reads forever.
    function context(requested?: number) {
      if (!valid() || store.review?.projection()?.revision !== review?.revision || store.review?.failed()) return;
      const target = records.active(start, since);
      if (github) {
        if (!target) return;
        const delivered = records.prior(start, now.edge, requested);
        const previous = delivered && store.readVersion(Number(delivered.basis_version));
        return repository(target, requested, previous, !!delivered);
      }
      const record = target && branch(target);
      if (!target || !record || !valid() || store.meta().version !== record.version) return;
      if (target.requirementId === 'R-101' && store.scheduleCursor()?.pendingThrough !== undefined) return;
      const delivered = records.prior(start, now.edge, requested);
      const priorSnapshot = delivered && store.readVersion(Number(delivered.basis_version));
      const previousRequirement = priorSnapshot?.requirements.find(r => r.id === target.requirementId);
      return workSummary({ ...record, previousRequirement, previousDelivery: !!delivered }, target,
        branchVerification(record), review, store.review?.blocked());
    }
    return {
      context,
      read(version: number, requested?: number, summary?: unknown) {
        const facts = context(requested);
        return facts?.version === version && records.read(start, version, since, requested, summary ?? facts);
      },
      end(outcome: Exclude<NativeOutcome, 'running'>) {
        return valid() && records.end(start, outcome);
      }
    };
  }
  return { valid, page, mutate, discard, begin, admission, generation,
    revision: () => valid() ? records.snapshot().revision : undefined,
    observing: () => valid() && records.observing() };
}
