import type { NextGenApplyResult, NextGenSourceSnapshot } from '@worknerve/contracts/nextgen';
import { canonicalJsonText } from '../domains/adapter/nextgen.ts';
import { validateReadUnit } from '../infrastructure/r101-store.ts';
import type { NextGenStore, ScheduleCommit } from '../infrastructure/nextgen-store.ts';

type Commit = (raw: NextGenSourceSnapshot, epoch: number, schedule: ScheduleCommit) => Promise<NextGenApplyResult>;
type Outcome = NextGenApplyResult['status'] | 'incomplete' | 'replayed' | 'gap' | 'revoked';

// The two-page synthetic feed provides one transition, never a replacement
// workspace. Keep its ordered cursor separate from the portfolio revision.
export function scheduleSource(store: NextGenStore, stream: string | undefined, closed: () => boolean,
  hash: (text: string) => Promise<string>, commit: Commit) {
  if (stream !== undefined && !/^[a-zA-Z0-9._-]{1,80}$/.test(stream)) throw new Error('Invalid R-101 stream');
  const checkpoint = store.scheduleCursor();
  if ((checkpoint || store.meta().version > 0) && checkpoint?.stream !== stream)
    throw new Error('Schedule stream does not match this workspace');

  function bootstrap(): ScheduleCommit | undefined {
    if (!stream) return;
    const grant = store.getGrant('A');
    if (!grant?.active || store.meta().version !== 0) return;
    return { expectedVersion: 0, subject: grant.subject, generation: grant.generation,
      cursor: { stream, revision: 6, digest: 'initial' } };
  }

  async function receive(read: (after: number) => Promise<unknown>): Promise<Outcome> {
    if (!stream || closed()) return 'unavailable';
    const prior = store.scheduleCursor();
    const grant = store.getGrant('A');
    if (!grant?.active) return 'revoked';
    if (!prior || prior.stream !== stream) return 'unavailable';
    const base = store.meta();
    const authorized = () => {
      if (closed()) return false;
      const current = store.getGrant('A');
      return current?.active && current.generation === grant.generation;
    };
    try {
      const pages = await read(prior.revision);
      if (!authorized()) return 'revoked';
      // A 204 on the first page means the provider has no later observation.
      if (pages && typeof pages === 'object' && 'status' in pages && pages.status === 'unchanged') return 'replayed';
      const unit = validateReadUnit(pages, 'R-101');
      if (unit.status !== 'ok') return unit.status;
      const revision = unit.sourceRevision;
      const observedAt = unit.basis?.observedAt;
      if (revision === undefined || !observedAt ||
          (unit.occurredAt && Date.parse(unit.occurredAt) > Date.parse(observedAt))) return 'invalid';
      if (revision < prior.revision) return 'stale';
      if (revision > prior.revision + 1) return 'gap';
      const digest = await hash(canonicalJsonText(unit));
      if (!authorized()) return 'revoked';
      if (store.meta().version !== base.version) return 'stale';
      if (revision === prior.revision) return digest === prior.digest ? 'replayed' : 'conflict';

      const previous = store.readCurrentSnapshot();
      if (!previous || previous.version !== base.version) return 'stale';
      if (Date.parse(observedAt) < Date.parse(previous.observedAt)) return 'stale';
      const target = previous.requirements.find(r => r.id === 'R-101');
      if (!target || target.currentPlan === unit.date || target.scheduleCoverage !== 'complete') return 'invalid';
      const update = { ...target, currentPlan: unit.date, changes: [...target.changes, {
        prior: target.currentPlan, next: unit.date, basis: unit.basis,
        ...(unit.occurredAt ? { occurredAt: unit.occurredAt } : {})
      }] };
      // Copy only source fields. Trusted metadata, calendar subscriptions,
      // status, reader receipts and projections must stay out of the digest.
      const { businessTimeZone, calendar, people, documents, systems, events, evidence, agentActivities, edges } = previous;
      const result = await commit({
        schema: 'worknerve.nextgen.source.v1', sourceRevision: previous.sourceRevision + 1,
        observedAt, businessTimeZone, ...(calendar ? { calendar } : {}),
        requirements: previous.requirements.map(r => r === target ? update : r),
        people, documents, systems, events, evidence, agentActivities, edges
      }, base.epoch, {
        expectedVersion: base.version, subject: grant.subject, generation: grant.generation,
        cursor: { stream, revision, digest }
      });
      return result.status;
    } catch { return 'unavailable'; }
  }
  return { bootstrap, receive };
}
