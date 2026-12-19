import type { NextGenApplyResult, NextGenSourceSnapshot } from '@worknerve/contracts/nextgen';
import { canonicalJsonText, parseNextGenInstant } from '../domains/adapter/nextgen.ts';
import { applyDelivery, readDelivery } from '../domains/adapter/r101-delivery.ts';
import { businessDateFormatter } from '../domains/perception/nextgen.ts';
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
      const delivery = readDelivery(pages);
      if (delivery === 'invalid') return 'invalid';
      const at = parseNextGenInstant(unit.occurredAt);
      if (delivery && (!at || !parseNextGenInstant(observedAt) || !unit.basis?.source?.trim() ||
          unit.basis.version !== revision)) return 'invalid';
      if (revision > prior.revision + 1) {
        if ((prior.pendingThrough ?? 0) >= revision) return 'gap';
        return store.recordScheduleGap(prior, revision, grant.subject, grant.generation) ? 'gap' : 'stale';
      }
      // Preserve the exact identity of existing schedule-only revisions.
      const digest = await hash(canonicalJsonText(delivery ? { ...unit, delivery } : unit));
      if (!authorized()) return 'revoked';
      if (store.meta().version !== base.version) return 'stale';
      if (revision === prior.revision) return digest === prior.digest ? 'replayed' : 'conflict';

      const previous = store.readCurrentSnapshot();
      if (!previous || previous.version !== base.version) return 'stale';
      if (Date.parse(observedAt) < Date.parse(previous.observedAt)) return 'stale';
      const target = previous.requirements.find(r => r.id === 'R-101');
      if (!target || target.scheduleCoverage !== 'complete') return 'invalid';
      // One transition per revision. A new edition has to confirm the
      // current delivery date, never create a fictitious reschedule.
      if ((target.currentPlan === unit.date) !== !!delivery) return 'invalid';
      const { businessTimeZone, calendar, requirements, people, documents, systems, events, evidence, agentActivities, edges } = previous;
      const source: NextGenSourceSnapshot = {
        schema: 'worknerve.nextgen.source.v1', sourceRevision: previous.sourceRevision + 1,
        observedAt, businessTimeZone, ...(calendar ? { calendar } : {}),
        requirements, people, documents, systems, events, evidence, agentActivities, edges
      };
      const next = delivery
        ? applyDelivery(source, delivery, unit.basis!, at!, businessDateFormatter(businessTimeZone).format(new Date(at!)))
        : { ...source, requirements: requirements.map(r => r !== target ? r : {
          ...r, currentPlan: unit.date, changes: [...r.changes, {
            prior: r.currentPlan, next: unit.date, basis: unit.basis,
            ...(unit.occurredAt ? { occurredAt: unit.occurredAt } : {})
          }]
        }) };
      if (!next) return 'invalid';
      const result = await commit(next, base.epoch, {
        expectedVersion: base.version, subject: grant.subject, generation: grant.generation,
        cursor: { stream, revision, digest }
      });
      return result.status;
    } catch { return 'unavailable'; }
  }
  return { bootstrap, receive };
}
