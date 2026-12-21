import { compareDelivered } from './session-changes.ts';
import type {
  BindingAction, BindingLabel, BusinessTarget, NativeContextResult, NativeObservation, NativeOutcome, VerifiedSession
} from '@worknerve/contracts/nextgen';
import type { createNextGenStore } from '../infrastructure/nextgen-store.ts';
import { githubSummary } from '../domains/context/github.ts';
import { branchVerification } from '../domains/perception/verification.ts';
import { resolveTarget, targetKey, transition, workSummary } from '../domains/binding/index.ts';
import { taskContext } from '../domains/context/task-context.ts';
import { activityReferences } from '../domains/context/activity-references.ts';
import { nextGenOutlook } from '../domains/perception/nextgen.ts';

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
  function nativeContext(t: BusinessTarget): NativeContextResult {
    if (t.kind !== 'task') return { status: 'unavailable', reason: 'target-not-task' };
    const row = branch(t);
    if (!row) return { status: 'unavailable', reason: 'not-found' };
    const contextBranch = {
      ...row,
      outlook: nextGenOutlook({ observedAt: row.observedAt, businessTimeZone: row.businessTimeZone,
        requirements: [row.requirement] }),
      verification: branchVerification(row),
      activityReferences: activityReferences({ ...row.related, observedAt: row.observedAt,
        requirements: [row.requirement], edges: row.edges }),
      ...(store.review && { scheduleReview: store.review.projection() })
    };
    const projected = taskContext(contextBranch, { kind: 'task', taskId: t.id });
    if (projected.status !== 'ok' || !('task' in projected)) {
      const reason = projected.status === 'unavailable' && projected.reason === 'budget-exceeded'
        ? 'budget-exceeded' : projected.status === 'unavailable' && projected.reason === 'basis-changed'
          ? 'basis-changed' : 'not-found';
      return { status: 'unavailable', reason };
    }
    const { status: _status, ...context } = projected;
    return { status: 'ok', context };
  }
  function repository(t: BusinessTarget, requested?: number) {
    if (!valid()) return;
    const summary = githubSummary(store.readCurrentSnapshot(),t,requested);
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
    const { since, edge } = now;
    const activeTarget = records.active(start, since);
    const targetId = activeTarget?.requirementId;
    const review = store.review?.projection();
    // The Turn's original edge stays fixed when the user changes the default.
    // Removing that edge or changing the grant invalidates its reads forever.
    function select(requested?: number) {
      if (!valid() || store.review?.projection()?.revision !== review?.revision || store.review?.failed()) return;
      if (requested !== undefined && (!github || !Number.isSafeInteger(requested) || requested < 1 || requested > 999999999)) return;
      const target = records.active(start, since);
      if (!target) return;
      const meta = store.meta();
      const selector = requested === undefined ? 'ordinary' : 'pr:' + requested;
      const latest = records.prior(edge, since, selector);
      if (latest && latest.start >= start) return;
      const receipt = { version: meta.version, digest: meta.digest, selector, prior: latest?.start,
        review: review?.revision ?? null };
      const basis = latest?.version === meta.version && latest.digest !== meta.digest ? undefined : latest;
      let facts;
      if (github) {
        const snapshot = store.readCurrentSnapshot();
        const current = snapshot && githubSummary(snapshot, target, requested);
        facts = current && compareDelivered(current, target, snapshot, basis, receipt.review, store.readVersion, requested);
      } else {
        const record = branch(target);
        if (!record || target.requirementId === 'R-101' && store.scheduleCursor()?.pendingThrough !== undefined) return;
        const current = workSummary(record, target, branchVerification(record), review, store.review?.blocked());
        facts = current && compareDelivered(current, target, record.requirement, basis, receipt.review, store.readVersion);
      }
      if (facts && valid() && facts.version === meta.version && store.meta().version === meta.version)
        return { facts, receipt };
    }
    function prepare(requested?: number) {
      const selected = select(requested);
      if (!selected) return;
      const { facts, receipt } = selected;
      return {
        facts, stamp: JSON.stringify(receipt),
        commit() {
          if (!valid() || store.review?.projection()?.revision !== review?.revision || store.review?.failed()) return false;
          if (targetId === 'R-101' && store.scheduleCursor()?.pendingThrough !== undefined) return false;
          return records.read(start, since, edge, receipt);
        }
      };
    }
    return {
      context: (requested?: number) => select(requested)?.facts,
      businessContext: () => {
        if (!valid() || store.review?.projection()?.revision !== review?.revision || store.review?.failed()) return;
        if (!activeTarget) return;
        const currentTarget = records.active(start, since);
        if (!currentTarget || targetKey(currentTarget) !== targetKey(activeTarget))
          return { status: 'unavailable', reason: 'revoked' } as const;
        return nativeContext(activeTarget);
      },
      prepare,
      read(version: number, requested?: number) {
        const current = prepare(requested);
        return !!current && current.facts.version === version && current.commit();
      },
      end(outcome: Exclude<NativeOutcome, 'running'>, observation?: NativeObservation) {
        return valid() && records.end(start, outcome, observation);
      }
    };
  }
  return { valid, page, mutate, discard, begin, admission, generation,
    revision: () => valid() ? records.snapshot().revision : undefined,
    observing: () => valid() && records.observing() };
}
