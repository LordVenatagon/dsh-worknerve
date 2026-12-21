// Trusted assembly for the additive NextGen Workspace domain. Raw synthetic
// provider observations pass through the pure adapter validation/canonical map;
// this runtime generates the content-addressed digest/command and commits through
// the private SQLite owner. Views are bound to a grant generation; revoke closes
// observers immediately and grant requires a fresh handle/baseline.
import type {
  NextGenApplyResult, NextGenCalendarSubscription, NextGenGrantResult, NextGenObserveEvent, NextGenQuery, NextGenQueryResult,
  NextGenSourceSnapshot, NextGenWorkspaceSnapshot, TaskReaders, TaskSource
} from '@worknerve/contracts/nextgen';
import type { ScheduleCommit } from '../infrastructure/nextgen-store.ts';
import type { ReleaseSource } from '../domains/adapter/release-mapping.ts';
import { githubController, githubPolicy, type GithubReader } from './github.ts';
import { scheduleSource } from './schedule-source.ts';
import type { CedarTrial } from '../domains/integration/cedar.ts';
import { prepareCedar } from './cedar.ts';
import { adapterController, allowedBaseline } from './personal-adapter.ts';
import { prepareHandoff, type HandoffTrial } from './release-handoff.ts';
import type { VerifiedSession } from '@worknerve/contracts/nextgen';
import { bindNativeSession } from './native-sessions.ts';
import { sha256Hex } from './digest.ts';
import { taskCollection, type RefreshOptions } from './task-collection.ts';
import { subscribeCalendar } from './calendar-subscription.ts';
import { businessDateFormatter, nextGenArrivals, nextGenOutlook } from '../domains/perception/nextgen.ts';
import { githubSummary } from '../domains/context/github.ts';
import { activityReferences } from '../domains/context/activity-references.ts';
import { taskContext } from '../domains/context/task-context.ts';
import { branchVerification, continuesTestFeeds, nextGenVerification } from '../domains/perception/verification.ts';
import { openNextGenStore } from '../infrastructure/sqlite-foundation.ts';
import { canonicalJsonText, validateAndMapNextGenObservation } from '../domains/adapter/nextgen.ts';

// A mixed selector must never widen a request to the full portfolio. Use
// the same exact shapes for a one-shot read and a live observation.
function validSelector(selector: NextGenQuery): boolean {
  if (!selector || typeof selector !== 'object' || !Object.hasOwn(selector, 'kind')) return false;
  const prototype = Object.getPrototypeOf(selector);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const only = (...keys: string[]) => Reflect.ownKeys(selector).every(key =>
    key === 'kind' || (typeof key === 'string' && keys.includes(key)));
  switch (selector.kind) {
    case 'workspace': return only('version');
    case 'requirement': return only('requirementId') && typeof selector.requirementId === 'string'
      && !!selector.requirementId.trim();
    case 'task': return only('taskId') && typeof selector.taskId === 'string' && !!selector.taskId.trim();
    case 'task-document': return only('taskId', 'documentId', 'digest')
      && typeof selector.taskId === 'string' && !!selector.taskId.trim()
      && typeof selector.documentId === 'string' && !!selector.documentId.trim()
      && typeof selector.digest === 'string' && !!selector.digest.trim();
    case 'neighborhood': return only('objectId', 'depth') && typeof selector.objectId === 'string'
      && !!selector.objectId.trim();
    default: return false;
  }
}

export interface NextGenWorkspaceRuntimeOptions {
  readonly databasePath: string;
  readonly taskReaders?: TaskReaders;
  /** Isolated two-page synthetic R-101 stream. Only the initial portfolio is ingested wholesale. */
  readonly r101Stream?: string;
  /** A fixed synthetic audit operation, mutually exclusive with r101Stream. */
  readonly r101Source?: ReleaseSource;
  /** Isolated installed-host exercise only. Never accepted from a browser. */
  readonly cedarTrial?: CedarTrial;
  readonly handoffTrial?: HandoffTrial;
  readonly github?: GithubReader;
  readonly calendar?: NextGenCalendarSubscription;
  /** Only current granted projections use this trusted clock. Omit for fixed replay. */
  readonly evaluationClock?: Readonly<{ kind: 'system' | 'trial'; now(): number }>;
}
export interface NextGenObserveCallbacks {
  onEvent(event: NextGenObserveEvent): void;
  onClosed?(closed: Extract<NextGenObserveEvent, { type: 'closed' }>): void;
}
export type NextGenWorkspaceRuntime = ReturnType<typeof createNextGenWorkspaceRuntime>;

export function createNextGenWorkspaceRuntime(options: NextGenWorkspaceRuntimeOptions) {
  if (options.handoffTrial && (options.cedarTrial || options.calendar || options.r101Stream !== undefined))
    throw Error('Change Desk handoff requires a separate personal workspace');
  const personal = options.handoffTrial ? prepareHandoff(options.handoffTrial, options.r101Source)
    : options.cedarTrial && prepareCedar(options.cedarTrial, options.r101Source, options.calendar);
  if (options.github && (personal || options.r101Stream !== undefined || options.r101Source || options.calendar ||
    options.evaluationClock)) throw Error('GitHub requires an isolated workspace');
  const policy = options.github && githubPolicy(options.github);
  if (options.taskReaders && (personal || policy || options.r101Stream !== undefined || options.r101Source))
    throw Error('Task sources require an isolated synthetic workspace');
  const store = openNextGenStore(options.databasePath, policy?.identity ?? personal?.identity, !!options.taskReaders);
  let closed = false;
  let tasks: ReturnType<typeof taskCollection> | undefined;
  try { if (options.taskReaders) tasks = taskCollection(store, options.taskReaders, () => closed); }
  catch (error) { store.close(); throw error; }
  const github = policy && githubController(store,policy,()=>closed);
  let schedule: ReturnType<typeof scheduleSource>;
  try { schedule = scheduleSource(store, options.r101Stream, () => closed, sha256Hex, commit, options.r101Source, personal?.identity); }
  catch (error) { store.close(); throw error; }
  // A pending control may have started without any readable view. Even a
  // failed withdrawal retires it. This local guard is never serialized.
  let access = Symbol();
  const unbindAccess = store.subscribe(event => {
    if ((event.type === 'grant' || event.type === 'revoke' || event.type === 'calendar-access') &&
        event.subject === store.principal) { access = Symbol(); tasks?.invalidate(); }
  });
  const calendar = options.calendar && subscribeCalendar(store, options.calendar);
  const clock = options.evaluationClock;
  const observerClosers = new Set<(reason: 'revoked' | 'cancelled' | 'closed' | 'schedule-quarantined') => void>();

  async function ingest(raw: unknown, opts: RefreshOptions = {}): Promise<NextGenApplyResult> {
    if (closed) return { status: 'unavailable' };
    if (github) return { status: 'unavailable' };
    const bootstrap = schedule.bootstrap();
    if (schedule.enabled && !bootstrap) return { status: 'conflict' };
    return commit(raw, opts.expectedEpoch ?? store.meta().epoch, bootstrap, opts.stillCurrent, opts.signal);
  }

  async function commit(raw: unknown, expectedEpoch: number, schedule?: ScheduleCommit,
    authorized?: () => boolean, signal?: AbortSignal): Promise<NextGenApplyResult> {
    const grant = store.getGrant(store.principal);
    if (!grant?.active) return { status: 'unavailable' };
    const mapped = validateAndMapNextGenObservation(raw as NextGenSourceSnapshot);
    if (mapped.status !== 'ok') return { status: 'invalid', errors: mapped.errors };
    if (tasks) return tasks.collect(mapped.observation, undefined, { expectedEpoch, stillCurrent: authorized, signal });
    const observation = mapped.observation;
    if (personal && !allowedBaseline(observation, personal.design)) return { status: 'unavailable' };
    const canonical = canonicalJsonText(observation);
    const hex = await sha256Hex(canonical);
    // After the final yield, cancel before entering the synchronous transaction.
    // The store still checks the durable generation and predecessor under lock.
    if (closed || signal?.aborted || (authorized && !authorized())) return { status: 'unavailable' };
    return store.applyObservation({
      observation, arrivals: nextGenArrivals, continuesTestFeeds,
      command: (schedule?.review?.action === 'correct' ? 'nextgen-knowledge:' : 'nextgen-source:') + hex,
      digest: 'nextgen-observation:' + hex,
      expectedEpoch, generation: grant.generation, ...(schedule ? { schedule } : {}),
      committedAt: schedule?.review?.action === 'correct' ? new Date().toISOString() : observation.observedAt,
      sourceRevision: observation.sourceRevision
    });
  }

  // Only project after a successful grant check. Historical queries use
  // their own observation date, not the latest date in the database.
  function instant(observedAt: string) {
    const value = clock?.now() ?? NaN;
    if (!Number.isSafeInteger(value) || !Number.isFinite(new Date(value).getTime()))
      throw new Error('Invalid business clock');
    return Math.max(value, Date.parse(observedAt));
  }
  const assess = (snapshot: NextGenWorkspaceSnapshot, reader?: { subject: string; generation: number }): NextGenWorkspaceSnapshot =>
    Object.freeze({ ...snapshot, verification: nextGenVerification(snapshot), activityReferences: activityReferences(snapshot),
      outlook: reader && clock
      ? nextGenOutlook(snapshot, instant(snapshot.observedAt), clock.kind) : nextGenOutlook(snapshot),
      ...(reader && schedule.correction ? { scheduleReview: schedule.correction.projection() } : {}),
      ...(reader ? { unread: store.unread(reader.subject, reader.generation) } : {}),
      ...(reader && calendar && (!personal || personal.identity.permitsCalendar(store.personalControl!.read().version))
        ? { workCalendar: calendar.projection(reader.subject, snapshot.businessTimeZone) } : {}) });

  function runQuery(selector: NextGenQuery, reader: { subject: string; generation: number }): NextGenQueryResult {
    const review = store.review;
    if (review?.blocked()) return { status: 'unavailable', reason: 'schedule-quarantined' };
    if (!validSelector(selector)) return { status: 'unavailable', reason: 'invalid-query' };
    if (github && selector.kind === 'requirement') {
      const id = selector.requirementId;
      const publicSummary = githubSummary(store.readCurrentSnapshot(), {kind:'requirement',id,requirementId:id});
      return publicSummary ? { status:'ok',publicSummary } : { status:'unavailable',reason:'not-found' };
    }
    if (github && (selector.kind !== 'workspace' || selector.version !== undefined))
      return { status:'unavailable', reason:'invalid-query' };
    if (selector.kind === 'workspace') {
      const m = store.meta();
      const version = selector.version === undefined ? m.version : selector.version;
      if (!Number.isInteger(version)) return { status: 'unavailable', reason: 'invalid-query' };
      if (version === 0) return { status: 'unavailable', reason: 'not-found' };
      if (version < 0) return { status: 'unavailable', reason: 'invalid-query' };
      const caseRecord = review?.read();
      if (caseRecord && caseRecord.replacement && version === caseRecord.base)
        return { status: 'unavailable', reason: 'version-unavailable' };
      const snapshot = store.readVersion(version);
      if (!snapshot) return { status: 'unavailable', reason: version === 0 || version > m.version ? 'not-found' : 'version-unavailable' };
      if (caseRecord?.phase === 'pending' && version === caseRecord.base && selector.version !== undefined)
        return { status: 'ok', snapshot: { ...assess(snapshot), scheduleReview: review!.projection() } };
      return { status: 'ok', snapshot: assess(snapshot, selector.version === undefined ? reader : undefined) };
    }
    if (selector.kind === 'requirement' || selector.kind === 'task' || selector.kind === 'task-document') {
      const scoped = store.readRequirementScoped(selector, reader.subject, reader.generation);
      if (scoped.status !== 'ok') return { status: 'unavailable', reason: scoped.status };
      const { observedAt, businessTimeZone, requirement } = scoped;
      const outlook = nextGenOutlook({ observedAt, businessTimeZone, requirements: [requirement] },
        clock ? instant(observedAt) : observedAt, clock?.kind);
      const verification = branchVerification(scoped);
      const branch = { ...scoped, outlook, verification, ...(review && { scheduleReview: review.projection() }),
        activityReferences: activityReferences({
        ...scoped.related, observedAt, requirements: [requirement], edges: scoped.edges
      }) };
      return selector.kind === 'requirement' ? branch : taskContext(branch, selector);
    }
    if (selector.kind === 'neighborhood') {
      const m = store.meta();
      const depth = selector.depth === undefined ? 1 : selector.depth;
      if (!Number.isInteger(depth) || depth < 1 || depth > 2) return { status: 'unavailable', reason: 'invalid-query' };
      const found = store.readNeighborhood(selector.objectId, depth);
      if (!found) return { status: 'unavailable', reason: 'not-found' };
      return { status: 'ok', ...found, version: m.version, digest: m.digest,
        ...(review && { scheduleReview: review.projection() }) };
    }
    return { status: 'unavailable', reason: 'invalid-query' };
  }

  function snapshotResult(subject: string, generation: number): { snapshot: NextGenWorkspaceSnapshot; version: number; digest: string; sourceRevision: number } | undefined {
    const current = store.readCurrentSnapshot();
    if (!current) return undefined;
    return { snapshot: assess(current, { subject, generation }), version: current.version, digest: current.digest, sourceRevision: current.sourceRevision };
  }

  function openView(subject: string) {
    if (closed) return undefined;
    if (github && !github.visible()) return;
    const first = store.getGrant(subject);
    if (!first || !first.active) return undefined;
    const generation = first.generation;
    const fence = store.review?.fence();
    const authorized = () => {
      if (closed || (github && !github.visible()) || fence !== store.review?.fence()) return false;
      const grant = store.getGrant(subject);
      return !!grant && grant.active && grant.generation === generation;
    };
    return {
      subject, generation,
      hasR101Gap() {
        return !closed && schedule.enabled && authorized() && store.scheduleCursor()?.pendingThrough !== undefined;
      },
      query(selector: NextGenQuery): NextGenQueryResult {
        if (closed || !authorized()) return { status: 'unavailable', reason: 'grant-required' };
        const result = runQuery(selector, { subject, generation });
        return !closed && authorized() ? result : { status: 'unavailable', reason: 'grant-required' };
      },
      reportSchedule(version: number, digest: string, receipt: string) {
        return !closed && authorized() && !store.review?.blocked() &&
          !!schedule.correction?.report(version, digest, receipt);
      },
      markSeen(receipt: string) {
        return !closed && authorized() && !store.review?.blocked() && store.markSeen(subject, generation, receipt);
      },
      observe(selector: NextGenQuery, callbacks: NextGenObserveCallbacks) {
        let cancelled = false;
        let unsubscribe: (() => void) | undefined;
        let leaveCalendar: (() => void) | undefined;
        // Retain only the granted basis and its date between wakes. A same-day
        // heartbeat does not query storage or walk any business objects.
        let assessed: { version: number; date: string; observedAt: string; format: Intl.DateTimeFormat } | undefined;
        const emitSnapshot = () => {
          if (cancelled || !authorized()) return;
          const current = snapshotResult(subject, generation);
          if (!current || cancelled || !authorized()) return;
          if (clock && current.snapshot.outlook) assessed = {
            version: current.version, date: current.snapshot.outlook.date, observedAt: current.snapshot.observedAt,
            format: businessDateFormatter(current.snapshot.businessTimeZone)
          };
          callbacks.onEvent({
            type: 'snapshot', snapshot: current.snapshot,
            basis: { version: current.version, digest: current.digest, sourceRevision: current.sourceRevision, query: { kind: 'workspace' } }
          });
        };
        const finish = (reason: 'revoked' | 'cancelled' | 'closed' | 'schedule-quarantined') => {
          if (cancelled) return;
          cancelled = true; unsubscribe?.(); unsubscribe = undefined;
          leaveCalendar?.(); leaveCalendar = undefined;
          assessed = undefined;
          observerClosers.delete(finish);
          const event: Extract<NextGenObserveEvent, { type: 'closed' }> = { type: 'closed', reason };
          try { callbacks.onEvent(event); } catch { /* observer isolated */ }
          try { callbacks.onClosed?.(event); } catch { /* observer isolated */ }
        };
        const reassess = () => {
          if (closed || cancelled || !clock || !assessed) return;
          try {
            const when = instant(assessed.observedAt);
            const date = assessed.format.format(when);
            if (date === assessed.date) return;
            if (date < assessed.date) return finish('closed');
            if (!authorized()) return finish('revoked');
            const snapshot = store.readCurrentSnapshot();
            if (!snapshot || snapshot.version !== assessed.version) return finish('closed');
            const { version, digest, sourceRevision } = snapshot;
            const outlook = nextGenOutlook(snapshot, when, clock.kind);
            assessed.date = date;
            callbacks.onEvent({ type: 'outlook', outlook, basis: { version, digest, sourceRevision } });
          } catch { finish('closed'); }
        };
        if (closed || !authorized()) { finish('revoked'); return { cancel: () => {}, reassess }; }
        if (store.review?.blocked()) { finish('schedule-quarantined'); return { cancel: () => {}, reassess }; }
        // Only a live workspace observation has the same disclosure shape
        // as the current snapshot and its personal read receipts.
        if (!validSelector(selector) || selector.kind !== 'workspace' || selector.version !== undefined) {
          finish('cancelled');
          return { cancel: () => {}, reassess };
        }
        observerClosers.add(finish);
        unsubscribe = store.subscribe(change => {
          if (cancelled) return;
          if (change.type === 'review') {
            if (store.review?.blocked()) finish('schedule-quarantined');
            else if (authorized()) emitSnapshot();
          } else if (change.type === 'seen') {
            if (change.subject === subject && change.generation === generation && authorized())
              callbacks.onEvent({ type: 'seen', receipt: change.receipt });
          } else if (change.type === 'commit') {
            if (!authorized()) return;
            callbacks.onEvent({ type: 'invalidate', reason: 'source-updated', version: change.version });
            emitSnapshot();
          } else if (!authorized()) finish('revoked');
        });
        leaveCalendar = calendar?.subscribe(() => {
          if (cancelled || !authorized()) return;
          const snapshot = store.readCurrentSnapshot();
          if (!snapshot) return;
          const projection = calendar.projection(subject, snapshot.businessTimeZone);
          if (!projection) return;
          const { version, digest, sourceRevision } = snapshot;
          callbacks.onEvent({ type: 'calendar', calendar: projection, basis: { version, digest, sourceRevision } });
        });
        // Subscribe first. A caller may consume a read or withdraw the
        // grant while receiving the baseline. Neither wake may be lost.
        try { emitSnapshot(); }
        catch (error) { finish('cancelled'); throw error; }
        return { cancel: () => finish('cancelled'), reassess };
      }
    };
  }

  // Every read/commit checks live trust synchronously. Also invalidate idle
  // observers without waiting for another publication or a normal sync.
  let trustWatch: ReturnType<typeof setInterval> | undefined;
  function checkTrust() {
    if (!trustWatch || personal?.identity.live()) return;
    clearInterval(trustWatch);
    trustWatch = undefined;
    store.revoke(store.principal);
  }
  if (options.handoffTrial) trustWatch = setInterval(checkTrust, 1000).unref();
  return {
    subject: store.principal, github,
    adapter: personal && adapterController(store, personal, () => closed, calendar?.start, schedule.correction),
    ingest,
    async refreshTasks(name?: TaskSource, options: RefreshOptions = {}): Promise<NextGenApplyResult> {
      return tasks ? tasks.collect(undefined, name, options) : { status: 'unavailable' };
    },
    receiveR101: schedule.receive,
    pollR101: schedule.poll,
    calendarReady: () => calendar?.ready() ?? Promise.resolve(),
    openView,
    openSession(session: VerifiedSession) {
      if (!session || !Number.isSafeInteger(session.createdAt) || session.createdAt < 0 ||
          ![session.namespace, session.workspaceId, session.sessionId].every(v => typeof v === 'string' && v.trim() && v.length <= 128)) return;
      if (personal && session.namespace !== personal.namespace) return;
      if (policy && session.namespace !== policy.port.namespace) return;
      const view = openView(store.principal);
      if (view) return bindNativeSession(store, session, view.generation, () => closed || !!github && !github.visible(),
        requirementId => openView(view.subject)?.query({ kind: 'requirement', requirementId }), !!github);
    },
    beginControl() {
      const start = access;
      return { view: openView(store.principal), current: () => !closed && start === access };
    },
    query(subject: string, selector: NextGenQuery): NextGenQueryResult {
      if (closed) return { status: 'unavailable', reason: 'grant-required' };
      const view = openView(subject);
      if (!view) {
        const existing = store.getGrant(subject);
        return { status: 'unavailable', reason: existing && !existing.active ? 'revoked' : 'grant-required' };
      }
      return view.query(selector);
    },
    revoke(subject: string): NextGenGrantResult { return closed ? { status: 'unavailable' } : github && subject === store.principal ? github.revoke() : store.revoke(subject); },
    grant(subject: string): NextGenGrantResult { return closed ? { status: 'unavailable' } : store.grant(subject); },
    meta: () => store.meta(),
    close(): void {
      if (closed) return;
      closed = true;
      tasks?.invalidate();
      // A known withdrawal must survive an exit before the next idle check.
      checkTrust();
      clearInterval(trustWatch);
      github?.shutdown();
      unbindAccess();
      for (const finish of [...observerClosers]) {
        try { finish('closed'); } catch { /* observer isolated */ }
      }
      observerClosers.clear();
      schedule.close();
      calendar?.close();
      store.close();
    }
  };
}
