import type { NextGenApplyResult, NextGenBasis, NextGenSourceSnapshot } from '@worknerve/contracts/nextgen';
import { canonicalJsonText, parseNextGenInstant } from '../domains/adapter/nextgen.ts';
import { applyDelivery, readDelivery, type Delivery } from '../domains/adapter/r101-delivery.ts';
import { pinReleaseSource, readReleaseCandidate, type ReleaseSource } from '../domains/adapter/release-mapping.ts';
import { businessDateFormatter } from '../domains/perception/nextgen.ts';
import { validateReadUnit } from '../infrastructure/r101-store.ts';
import { releaseReadPort } from '../infrastructure/release-read.ts';
import type { NextGenStore, ScheduleCommit } from '../infrastructure/nextgen-store.ts';
import { boundedSourceRead, sharedSourceRead } from './source-read.ts';
import { scheduleCorrection, type Commit } from './schedule-review.ts';
import { nextReview } from '../domains/evolution/schedule-review.ts';

type Outcome = NextGenApplyResult['status'] | 'incomplete' | 'replayed' | 'gap' | 'revoked' | 'rate-limited';

type Candidate = Readonly<{
  status: 'ok'; sourceRevision: number; date: string; prior?: string;
  basis: NextGenBasis; occurredAt?: string; delivery?: Delivery;
  origin?: ScheduleCommit['origin']; native?: string;
}>;
type Reading = Candidate | Readonly<{ status: 'invalid' | 'unavailable' | 'rate-limited' | 'incomplete' | 'unchanged' }>;
type Read = (after: number, authorized: () => boolean,
  target?: ReturnType<typeof pinReleaseSource>['target']) => Promise<Reading>;

// Compatibility boundary only. Keep the exact digest of existing editions.
function twoPageCandidate(pages: unknown): Reading {
  if (pages && typeof pages === 'object' && 'status' in pages && pages.status === 'unchanged')
    return { status: 'unchanged' };
  const unit = validateReadUnit(pages, 'R-101');
  if (unit.status !== 'ok') return unit;
  const { sourceRevision, basis } = unit;
  const delivery = readDelivery(pages);
  if (sourceRevision === undefined || !basis || delivery === 'invalid') return { status: 'invalid' };
  return { ...unit, sourceRevision, basis, ...(delivery ? { delivery } : {}) };
}

// Both fixed sources yield one transition. No incoming page is a workspace.
export function scheduleSource(store: NextGenStore, legacyStream: string | undefined, closed: () => boolean,
  hash: (text: string) => Promise<string>, commit: Commit, source?: ReleaseSource,
  personal?: Parameters<typeof pinReleaseSource>[1]) {
  if (legacyStream !== undefined && (source !== undefined || typeof legacyStream !== 'string'
    || !/^[a-zA-Z0-9._-]{1,80}$/.test(legacyStream))) throw new Error('Invalid R-101 stream');
  const release = source === undefined ? undefined : pinReleaseSource(source, personal);
  const stream = release?.target.key ?? legacyStream;
  const checkpoint = store.scheduleCursor();
  if ((checkpoint || store.meta().version > 0) && checkpoint?.stream !== stream)
    throw new Error('Schedule stream does not match this workspace');

  function port(after: number, authorized: () => boolean, signal: AbortSignal) {
    if (!release) throw Error('Missing release source');
    const { target } = release;
    return releaseReadPort({
      tenant: target.tenant, port: release.port, after, authorized, signal,
      deny: () => { store.revoke(target.subject); },
      defer: (status, until) => store.deferSchedule({ stream: target.key, status, until })
    });
  }
  const correction = release && store.review && scheduleCorrection(store, release.target, port, commit, closed);

  function bootstrap(): ScheduleCommit | undefined {
    if (!stream) return;
    const grant = store.getGrant(store.principal);
    if (!grant?.active || store.meta().version !== 0) return;
    return { expectedVersion: 0, subject: grant.subject, generation: grant.generation,
      cursor: { stream, revision: 6, digest: 'initial' } };
  }

  async function collect(read: Read, signal?: AbortSignal): Promise<Outcome> {
    if (!stream || closed()) return 'unavailable';
    const prior = store.scheduleCursor();
    const grant = store.getGrant(store.principal);
    if (!grant?.active) return 'revoked';
    if (!prior || prior.stream !== stream) return 'unavailable';
    const base = store.meta();
    const review = store.review;
    const row = review?.read();
    if (review?.blocked() || row?.phase === 'restored') return 'replayed';
    const revised = row && (row.phase === 'resuming' || row.phase === 'verified') ? row : undefined;
    const authorized = () => {
      if (closed() || signal?.aborted || review?.blocked()) return false;
      const current = store.getGrant(store.principal);
      return current?.active === true && current.generation === grant.generation;
    };
    try {
      if (revised && (!release || !correction)) return 'unavailable';
      const activeTarget = revised && release && correction
        ? { ...release.target, rule: correction.rule(revised) } : release?.target;
      const unit = await read(prior.revision, authorized, activeTarget);
      if (!authorized()) return 'revoked';
      if (unit.status === 'unchanged') return 'replayed';
      if (unit.status !== 'ok') return unit.status;
      const { sourceRevision: revision, delivery } = unit;
      const observedAt = unit.basis.observedAt;
      if (!observedAt ||
          (unit.occurredAt && Date.parse(unit.occurredAt) > Date.parse(observedAt))) return 'invalid';
      const at = parseNextGenInstant(unit.occurredAt);
      if ((release || delivery) && (!at || !parseNextGenInstant(observedAt) || !unit.basis.source?.trim() ||
          unit.basis.version !== revision)) return 'invalid';
      const rule = activeTarget?.rule;
      if (release && (!unit.native || !unit.origin || unit.origin.auditId !== unit.basis.id ||
        !rule || unit.origin.rule !== rule.id || unit.origin.field !== rule.field)) return 'invalid';
      const digest = await hash(unit.native ?? canonicalJsonText(unit));
      if (!authorized()) return 'revoked';
      if (store.meta().version !== base.version) return 'stale';
      if (revised && (revision !== 8 || digest !== revised.second)) return 'conflict';
      const cursor = { stream, revision, digest };
      // A conflicting edition must not even raise the durable gap watermark.
      if (unit.origin && store.hasScheduleConflict(cursor, unit.origin)) return 'conflict';
      if (revision < prior.revision) return 'stale';
      if (revision === prior.revision) return digest === prior.digest ? 'replayed' : 'conflict';
      if (revision > prior.revision + 1) {
        if ((prior.pendingThrough ?? 0) >= revision) return 'gap';
        return store.recordScheduleGap(prior, revision, grant.subject, grant.generation) ? 'gap' : 'stale';
      }

      const previous = store.readCurrentSnapshot();
      if (!previous || previous.version !== base.version) return 'stale';
      if (Date.parse(observedAt) < Date.parse(previous.observedAt)) return 'stale';
      const target = previous.requirements.find(r => r.id === 'R-101');
      if (!target || target.scheduleCoverage !== 'complete') return 'invalid';
      if (release && (unit.prior !== target.currentPlan ||
        target.changes.some(change => change.basis?.id === unit.basis.id))) return 'conflict';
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
        ? applyDelivery(source, delivery, unit.basis, at!, businessDateFormatter(businessTimeZone).format(new Date(at!)))
        : { ...source, requirements: requirements.map(r => r !== target ? r : {
          ...r, currentPlan: unit.date, changes: [...r.changes, {
            prior: r.currentPlan, next: unit.date, basis: unit.basis,
            ...(unit.occurredAt ? { occurredAt: unit.occurredAt } : {})
          }]
        }) };
      if (!next) return 'invalid';
      const validated = revised && nextReview(revised, 'validate');
      if (revised && !validated) return 'conflict';
      const result = await commit(next, base.epoch, {
        ...(validated && { review: { action: 'validate', record: { ...revised!, ...validated } } }),
        expectedVersion: base.version, subject: grant.subject, generation: grant.generation,
        cursor, origin: unit.origin
      }, authorized);
      return result.status;
    } catch { return 'unavailable'; }
  }

  // The compatibility callback cannot inject a release observation. The only
  // online entry for the audit stream reads through the bound operation.
  async function receive(read: (after: number) => Promise<unknown>): Promise<Outcome> {
    if (!legacyStream) return 'unavailable';
    return collect(async after => twoPageCandidate(await read(after)));
  }
  const poll = sharedSourceRead<Outcome>(async lifetime => {
    if (!release || closed()) return 'unavailable';
    return collect(async (after, authorized, target) => {
      if (!target) return { status: 'unavailable' };
      const delayed = store.scheduleDelay(release.target.key);
      if (delayed) return { status: delayed };
      const reading = await boundedSourceRead(lifetime, deadline => readReleaseCandidate(target,
        port(after, authorized, deadline), correction && (observation =>
          correction.diagnose(observation, () => !deadline.aborted && authorized()))));
      if (!reading) return { status: 'unavailable' };
      if (reading.status !== 'ok') return reading;
      return { ...reading.candidate, origin: reading.origin, native: reading.native };
    }, lifetime);
  }, 'unavailable');
  const off = store.subscribe(event => {
    if (event.type === 'review' && store.review?.blocked()) poll.abort();
    if ((event.type === 'revoke' || event.type === 'grant') && event.subject === release?.target.subject) {
      poll.abort();
      correction?.cancel();
    }
  });
  return { bootstrap, receive, correction, poll: poll.request, enabled: !!stream,
    close() { off(); poll.abort(); correction?.cancel(); } };
}
