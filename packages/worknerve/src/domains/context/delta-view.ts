import {
  decodeDelta,
  decideDeltaSubmission,
  type CanonicalSnapshot,
  type DeltaReceipt,
  type DeltaStreamIdentity
} from '@worknerve/contracts/delta';
import type {
  RequirementView,
  ViewDeltaEvent,
  ViewDeltaFrame,
  ViewDeltaHandle,
  ViewDeltaInvalidationReason,
  ViewDeltaObserver,
  ViewDeltaSnapshot,
  ViewSnapshot,
  ViewSnapshotBasis,
  ViewSnapshotCloseReason,
  ViewSnapshotClosed,
  ViewSnapshotData,
  ViewSnapshotHandle,
  ViewSnapshotQuality,
  ViewSnapshotScheduler,
  ViewRequest
} from '@worknerve/contracts/view';
import {
  deepFreezeViewValue,
  describeViewSnapshotData,
  viewContentHash
} from './snapshot.ts';

// Versioned mapping from the complete authorized rc.2 nine-collection snapshot
// to the existing bounded requirements.read projection. It is deliberately not
// a claim that RequirementView is the full rc.2 Snapshot.
export const VIEW_DELTA_PROJECTION = 'worknerve.rc02-requirements-view/v1' as const;

export const VIEW_DELTA_LIMITS = Object.freeze({
  defaultPollIntervalMs: 1_000,
  minPollIntervalMs: 10,
  maxPollIntervalMs: 60_000,
  defaultTtlMs: 300_000,
  minTtlMs: 10,
  maxTtlMs: 3_600_000,
  defaultMaxObservers: 8,
  maxObserversLimit: 64,
  defaultMaxQueue: 8,
  maxQueueLimit: 64,
  defaultMaxResnapshotAttempts: 8,
  maxResnapshotAttemptsLimit: 32
});

export interface ViewDeltaConfig {
  readonly pollIntervalMs?: number;
  readonly ttlMs?: number;
  readonly maxObservers?: number;
  readonly maxQueue?: number;
  readonly maxResnapshotAttempts?: number;
  readonly scheduler?: ViewSnapshotScheduler;
}

export interface NormalizedViewDeltaConfig {
  readonly pollIntervalMs: number;
  readonly ttlMs: number;
  readonly maxObservers: number;
  readonly maxQueue: number;
  readonly maxResnapshotAttempts: number;
  readonly scheduler: ViewSnapshotScheduler;
}

export type ViewDeltaState = Readonly<{
  stream: DeltaStreamIdentity;
  snapshot: CanonicalSnapshot;
  receipts: readonly DeltaReceipt[];
}>;

export type ViewDeltaLeaseResult =
  | Readonly<{ status: 'ok'; state: ViewDeltaState }>
  | Readonly<{ status: 'unauthorized' | 'unavailable' }>;

// A lease is a fresh, trusted handle issued by the owner. The hub never revives
// an old lease after a reset/revoke; a reset notification explicitly asks the
// authority for a brand-new handle and baseline.
export interface ViewDeltaLease {
  read(): ViewDeltaLeaseResult;
}

export type ViewDeltaOpenResult =
  | Readonly<{ status: 'ok'; lease: ViewDeltaLease }>
  | Readonly<{ status: 'unauthorized' | 'unavailable' }>;

export type ViewDeltaNotification =
  | Readonly<{ kind: 'frame'; wire: string | Uint8Array }>
  | Readonly<{ kind: 'reset' }>
  | Readonly<{ kind: 'revoked'; subject: string }>;

// Trusted production/assembly port. Frames are candidate wire bytes/strings;
// the consumer still validates them with the shared C08 decision function.
export interface ViewDeltaSource {
  watch(listener: (notification: ViewDeltaNotification) => void): () => void;
  open(subject: string): ViewDeltaOpenResult;
  // Optional trusted subject authorization state for the same assembly:
  // `revoked` means the stream exists but the subject has no active grant
  // (fail closed for legacy/fallback APIs as well); `ok` includes a genuinely
  // unavailable/not-yet-initialized Delta stream where fallback is allowed.
  authorizeSubject?(subject: string): 'ok' | 'revoked' | 'unavailable';
}

export type ViewDeltaProjectionResult =
  | Readonly<{ status: 'ok'; result: ViewSnapshotData }>
  | Readonly<{ status: 'revoked' | 'unsupported' | 'unavailable' }>;

export type ViewDeltaCheck = 'ok' | 'revoked' | 'unavailable' | 'closed';

export interface ViewDeltaAuthority {
  readonly query: string;
  readonly projection: string;
  readonly subject: string;
  watch(listener: (notification: ViewDeltaNotification) => void): (() => void) | undefined;
  open(): ViewDeltaOpenResult;
  project(state: ViewDeltaState): ViewDeltaProjectionResult;
  stillAuthorized(result: ViewSnapshotData, state?: ViewDeltaState): ViewDeltaCheck;
  revision?(): string | number | undefined;
}

export type ViewDeltaResolved =
  | Readonly<{ status: 'ok'; authority: ViewDeltaAuthority }>
  | Readonly<{ status: 'rejected'; reason: ViewSnapshotCloseReason }>;

export interface ViewDeltaHubOptions {
  readonly resolve: (request: ViewRequest) => ViewDeltaResolved;
  readonly config?: ViewDeltaConfig;
  readonly now?: () => number;
  readonly onFence?: (reason: 'revoked' | 'generation-closed' | 'disconnected') => void;
}

export interface ViewDeltaHub {
  observe(request: ViewRequest, observer: ViewDeltaObserver): ViewDeltaHandle;
  closeAll(reason: ViewSnapshotCloseReason): void;
  activeCount(): number;
}

const defaultScheduler: ViewSnapshotScheduler = {
  defer(task) {
    let cancelled = false;
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(() => {
        if (!cancelled) task();
      });
    } else {
      Promise.resolve().then(() => {
        if (!cancelled) task();
      });
    }
    return () => {
      cancelled = true;
    };
  },
  timer(delayMs, task) {
    let cancelled = false;
    const handle = globalThis.setTimeout(() => {
      if (!cancelled) task();
    }, delayMs);
    const maybeHandle = handle as unknown as { unref?: () => void };
    if (maybeHandle && typeof maybeHandle.unref === 'function') maybeHandle.unref();
    return () => {
      cancelled = true;
      globalThis.clearTimeout(handle);
    };
  }
};

function boundedInteger(name: string, value: number | undefined, fallback: number, min: number, max: number) {
  const resolved = value === undefined ? fallback : value;
  if (typeof resolved !== 'number' || !Number.isSafeInteger(resolved) || resolved < min || resolved > max) {
    throw new RangeError('Invalid delta view ' + name);
  }
  return resolved;
}

export function normalizeViewDeltaConfig(config: ViewDeltaConfig | undefined): NormalizedViewDeltaConfig {
  const scheduler = config?.scheduler ?? defaultScheduler;
  if (typeof scheduler !== 'object' || scheduler === null ||
      typeof scheduler.defer !== 'function' || typeof scheduler.timer !== 'function') {
    throw new TypeError('Invalid delta view scheduler');
  }
  return Object.freeze({
    pollIntervalMs: boundedInteger('poll interval', config?.pollIntervalMs,
      VIEW_DELTA_LIMITS.defaultPollIntervalMs,
      VIEW_DELTA_LIMITS.minPollIntervalMs, VIEW_DELTA_LIMITS.maxPollIntervalMs),
    ttlMs: boundedInteger('ttl', config?.ttlMs,
      VIEW_DELTA_LIMITS.defaultTtlMs,
      VIEW_DELTA_LIMITS.minTtlMs, VIEW_DELTA_LIMITS.maxTtlMs),
    maxObservers: boundedInteger('observer limit', config?.maxObservers,
      VIEW_DELTA_LIMITS.defaultMaxObservers, 1, VIEW_DELTA_LIMITS.maxObserversLimit),
    maxQueue: boundedInteger('queue limit', config?.maxQueue,
      VIEW_DELTA_LIMITS.defaultMaxQueue, 1, VIEW_DELTA_LIMITS.maxQueueLimit),
    maxResnapshotAttempts: boundedInteger('resnapshot attempt limit', config?.maxResnapshotAttempts,
      VIEW_DELTA_LIMITS.defaultMaxResnapshotAttempts, 1, VIEW_DELTA_LIMITS.maxResnapshotAttemptsLimit),
    scheduler
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function sameRef(left: unknown, right: unknown): boolean {
  return isPlainObject(left) && isPlainObject(right) &&
    left.namespaceId === right.namespaceId && left.type === right.type && left.id === right.id;
}

function plannedDateFrom(plan: Record<string, unknown>): string | undefined {
  const data = plan.data;
  if (!isPlainObject(data)) return undefined;
  const next = data.next;
  if (!isPlainObject(next) || typeof next.value !== 'string') return undefined;
  // v1 is deliberately conservative: a plannedDate is only projected from an
  // explicit calendar date (`kind: 'date'`). Instants are rejected as
  // unprovable mapping even when they carry a date prefix: the same instant
  // can serialize with different offsets/Z/case/separator forms whose literal
  // dates differ, so taking a prefix would invent an unstable calendar date.
  if (next.kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(next.value)) return next.value;
  return undefined;
}

export interface RequirementsViewProjectionOptions {
  readonly requirementId?: string;
  readonly mayRead: (id: string) => boolean;
}

// Pure, deterministic versioned mapping. Only authorized work.requirement
// entities in the canonical namespace are considered. Each authorized
// requirement must have a non-empty data.title and exactly one linked
// schedule.revision entity whose next TimeFact is `kind: 'date'` (the
// plannedDate). Any `instant`/interval/uncertain time, missing or ambiguous
// mapping fails closed instead of inventing or guessing a calendar date.
// Coverage is complete only for an unfiltered view whose canonical
// `requirements` coverage records are all complete; hidden/unmapped records
// are never used for counts.
export function projectRequirementsView(
  state: ViewDeltaState,
  options: RequirementsViewProjectionOptions
): ViewDeltaProjectionResult {
  const { stream, snapshot } = state;
  if (!stream || !snapshot || stream.protocolVersion !== '1.0.0-rc.2' ||
      stream.codec !== 'c08-json-tuple/v1' || snapshot.protocolVersion !== stream.protocolVersion) {
    return { status: 'unsupported' };
  }
  if (snapshot.namespaceId !== stream.namespaceId || snapshot.workspaceId !== stream.workspaceId ||
      snapshot.accessEpoch !== stream.accessEpoch) {
    return { status: 'unavailable' };
  }
  const entities = snapshot.entities;
  if (!Array.isArray(entities)) return { status: 'unavailable' };
  const plans = entities.filter(entity => {
    if (!isPlainObject(entity) || !isPlainObject(entity.ref)) return false;
    return entity.ref.namespaceId === snapshot.namespaceId && entity.ref.type === 'schedule.revision';
  });
  const rows: RequirementView[] = [];
  for (const entity of entities) {
    if (!isPlainObject(entity) || !isPlainObject(entity.ref)) continue;
    const ref = entity.ref;
    if (ref.namespaceId !== snapshot.namespaceId || ref.type !== 'work.requirement' ||
        typeof ref.id !== 'string' || ref.id.length === 0) continue;
    if (options.requirementId !== undefined && ref.id !== options.requirementId) continue;
    let allowed: boolean;
    try {
      allowed = options.mayRead(ref.id) === true;
    } catch {
      return { status: 'unavailable' };
    }
    if (!allowed) continue;
    const data = entity.data;
    if (!isPlainObject(data) || typeof data.title !== 'string' || data.title.length === 0) {
      return { status: 'unavailable' };
    }
    const linked = plans.filter(plan => {
      if (!isPlainObject(plan) || !isPlainObject(plan.ref)) return false;
      return sameRef(plan.data && (plan.data as Record<string, unknown>).subject, ref);
    });
    if (linked.length !== 1) return { status: 'unavailable' };
    const plannedDate = plannedDateFrom(linked[0] as Record<string, unknown>);
    if (plannedDate === undefined) return { status: 'unavailable' };
    rows.push(Object.freeze({ id: ref.id, title: data.title, plannedDate }));
  }
  if (options.requirementId !== undefined && rows.length === 0) return { status: 'unavailable' };
  rows.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  let coverage: 'complete' | 'unknown' = 'unknown';
  if (options.requirementId === undefined && Array.isArray(snapshot.coverage)) {
    const coverageRecords = snapshot.coverage.filter(record =>
      isPlainObject(record) && record.scope === 'requirements');
    if (coverageRecords.length > 0 && coverageRecords.every(record =>
      isPlainObject(record) && record.state === 'complete')) {
      coverage = 'complete';
    }
  }
  const result: ViewSnapshotData = Object.freeze({
    status: 'ok' as const,
    requirements: Object.freeze(rows),
    coverage
  }) as ViewSnapshotData;
  return { status: 'ok', result };
}

export function rejectViewDelta(
  observer: ViewDeltaObserver,
  reason: ViewSnapshotCloseReason
): ViewDeltaHandle {
  const incarnation = 0;
  const closed: ViewSnapshotClosed = Object.freeze({ type: 'closed', incarnation, reason });
  try {
    observer.onClosed?.(closed);
  } catch { /* The rejection is already fail closed. */ }
  return Object.freeze({
    incarnation,
    refresh() {},
    cancel() {},
    active: () => false
  });
}

function validRevision(value: unknown): value is string | number {
  return (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value));
}

function scopeKey(value: Pick<DeltaStreamIdentity, 'protocolVersion' | 'namespaceId' | 'workspaceId' | 'accessEpoch'>): string {
  return [value.protocolVersion, value.namespaceId, value.workspaceId, value.accessEpoch].join('\u001f');
}

function cloneWire(wire: string | Uint8Array): string | Uint8Array {
  return wire instanceof Uint8Array ? new Uint8Array(wire) : wire;
}

type DescribedView = Readonly<{
  quality: ViewSnapshotQuality;
  canonical: string;
  version: string;
}>;

type DeliveredDelta = Readonly<{
  basis: ViewSnapshotBasis;
  canonical: string;
  version: string;
  result: ViewSnapshotData;
  quality: ViewSnapshotQuality;
  revision: number;
}>;

type DeltaObserverRecord = {
  incarnation: number;
  authority: ViewDeltaAuthority;
  observer: ViewDeltaObserver;
  query: string;
  projection: string;
  subject: string;
  active: boolean;
  sequence: number;
  startedAt: number;
  expiresAt: number;
  lastNow: number;
  wakeCounter: number;
  watchUnsubscribe?: () => void;
  lease?: ViewDeltaLease;
  current?: ViewDeltaState;
  delivered?: DeliveredDelta;
  // Trusted authorization revision at which the current canonical/visible
  // baseline was confirmed. Frame application requires the same revision
  // before decode and again before the atomic commit.
  confirmedRevision?: string | number;
  pending: Array<{ wire: string | Uint8Array }>;
  queueToken: number;
  drainCancel?: () => void;
  pollCancel?: () => void;
  pollStarted: boolean;
  refreshing: boolean;
  invalidated: boolean;
  retiredEpochs: Set<string>;
};

let nextDeltaIncarnation = 0;
function allocateDeltaIncarnation(): number {
  nextDeltaIncarnation += 1;
  return nextDeltaIncarnation;
}

function makeBasis(query: string, version: string, incarnation: number): ViewSnapshotBasis {
  return Object.freeze({
    query,
    basis: 'sb1:' + viewContentHash(query + '|' + version) + ':' + String(incarnation),
    version,
    incarnation
  });
}

function readAuthorityRevision(authority: ViewDeltaAuthority): Readonly<{ status: 'ok'; value?: string | number }> | Readonly<{ status: 'unavailable' }> {
  if (typeof authority.revision !== 'function') return { status: 'ok' };
  try {
    const value = authority.revision();
    return validRevision(value) ? { status: 'ok', value } : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export function createViewDeltaHub(options: ViewDeltaHubOptions): ViewDeltaHub {
  const config = normalizeViewDeltaConfig(options.config);
  const clock = options.now ?? (() => Date.now());
  const active = new Set<DeltaObserverRecord>();
  let fenced: ViewSnapshotCloseReason | undefined;

  function readNow(): number | undefined {
    try {
      const value = clock();
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }

  function callCancel(cancel: (() => void) | undefined) {
    if (!cancel) return;
    try { cancel(); } catch { /* Release remaining resources. */ }
  }

  function clearPending(record: DeltaObserverRecord) {
    record.pending.length = 0;
    record.queueToken += 1;
    const cancel = record.drainCancel;
    record.drainCancel = undefined;
    callCancel(cancel);
  }

  function closeRecord(record: DeltaObserverRecord, reason: ViewSnapshotCloseReason, notify: boolean) {
    if (!record.active) return;
    record.active = false;
    active.delete(record);
    clearPending(record);
    const poll = record.pollCancel;
    record.pollCancel = undefined;
    callCancel(poll);
    record.lease = undefined;
    const unsubscribe = record.watchUnsubscribe;
    record.watchUnsubscribe = undefined;
    if (unsubscribe) {
      try { unsubscribe(); } catch { /* Continue releasing resources. */ }
    }
    if (notify) {
      const closed: ViewSnapshotClosed = Object.freeze({ type: 'closed', incarnation: record.incarnation, reason });
      try { record.observer.onClosed?.(closed); } catch { /* A close listener cannot block other cleanup. */ }
    }
  }

  function closeAll(reason: ViewSnapshotCloseReason) {
    if (reason === 'revoked' || reason === 'generation-closed' || reason === 'disconnected') {
      if (!fenced) {
        fenced = reason;
        try { options.onFence?.(reason); } catch { /* Fencing still closes all observers. */ }
      }
    }
    for (const record of [...active]) closeRecord(record, reason, true);
  }

  function emit(record: DeltaObserverRecord, event: ViewDeltaEvent): boolean {
    if (!record.active) return false;
    try {
      record.observer.onEvent(event);
      return true;
    } catch {
      closeRecord(record, 'error', true);
      return false;
    }
  }

  function failClosed(record: DeltaObserverRecord, reason: ViewSnapshotCloseReason) {
    if (!record.active) return;
    if (reason === 'revoked' || reason === 'generation-closed' || reason === 'disconnected') {
      closeAll(reason);
    } else {
      closeRecord(record, reason, true);
    }
  }

  function handleCheck(record: DeltaObserverRecord, check: ViewDeltaCheck): boolean {
    if (check === 'ok') return true;
    if (check === 'revoked') failClosed(record, 'revoked');
    else if (check === 'closed') failClosed(record, 'generation-closed');
    else failClosed(record, 'unavailable');
    return false;
  }

  function safeStill(
    record: DeltaObserverRecord,
    result: ViewSnapshotData,
    state?: ViewDeltaState
  ): ViewDeltaCheck {
    try {
      const check = record.authority.stillAuthorized(result, state);
      if (check === 'ok' || check === 'revoked' || check === 'unavailable' || check === 'closed') return check;
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  function emitInvalidation(record: DeltaObserverRecord, reason: ViewDeltaInvalidationReason): boolean {
    if (!record.active) return false;
    clearPending(record);
    record.invalidated = true;
    const previous = record.delivered;
    if (!previous) return true;
    record.sequence += 1;
    const event: ViewDeltaEvent = deepFreezeViewValue({
      type: 'invalidate' as const,
      sequence: record.sequence,
      incarnation: record.incarnation,
      reason,
      previous: Object.freeze({
        basis: previous.basis.basis,
        version: previous.version,
        revision: previous.revision
      })
    });
    return emit(record, event);
  }

  function scheduleDrain(record: DeltaObserverRecord) {
    if (!record.active || record.drainCancel || record.pending.length === 0) return;
    const token = record.queueToken;
    let cancelled = false;
    let inner: (() => void) | undefined;
    try {
      inner = config.scheduler.defer(() => {
        record.drainCancel = undefined;
        if (cancelled || !record.active || record.queueToken !== token) return;
        drainQueue(record);
      });
    } catch {
      closeRecord(record, 'error', true);
      return;
    }
    record.drainCancel = () => {
      cancelled = true;
      if (typeof inner === 'function') inner();
    };
  }

  function drainQueue(record: DeltaObserverRecord) {
    const token = record.queueToken;
    while (record.active && record.queueToken === token && record.pending.length > 0) {
      const next = record.pending.shift();
      if (!next) break;
      processFrame(record, next.wire);
    }
  }

  function schedulePoll(record: DeltaObserverRecord) {
    if (!record.active || record.pollCancel) return;
    const now = readNow();
    if (now === undefined || now < record.startedAt || now < record.lastNow) {
      closeRecord(record, 'unavailable', true);
      return;
    }
    record.lastNow = now;
    const remaining = record.expiresAt - now;
    if (remaining <= 0) {
      closeRecord(record, 'expired', true);
      return;
    }
    const delay = Math.min(config.pollIntervalMs, remaining);
    let cancelled = false;
    let inner: (() => void) | undefined;
    try {
      inner = config.scheduler.timer(delay, () => {
        record.pollCancel = undefined;
        if (cancelled || !record.active) return;
        const tick = readNow();
        if (tick === undefined || tick < record.startedAt || tick < record.lastNow) {
          closeRecord(record, 'unavailable', true);
          return;
        }
        record.lastNow = tick;
        if (tick >= record.expiresAt) {
          closeRecord(record, 'expired', true);
          return;
        }
        if (record.pending.length > 0) {
          scheduleDrain(record);
        } else if (record.delivered) {
          resnapshot(record, { allowReopen: false, trigger: 'poll', changeReason: 'changed' });
        }
        if (record.active) schedulePoll(record);
      });
    } catch {
      closeRecord(record, 'error', true);
      return;
    }
    record.pollStarted = true;
    record.pollCancel = () => {
      cancelled = true;
      if (typeof inner === 'function') inner();
    };
  }

  function retiredFrame(record: DeltaObserverRecord, wire: string | Uint8Array): boolean {
    if (record.retiredEpochs.size === 0) return false;
    try {
      const decoded = decodeDelta(wire);
      if (!decoded.ok) return false;
      const delta = decoded.value;
      return record.retiredEpochs.has(scopeKey({
        protocolVersion: delta.protocolVersion,
        namespaceId: delta.namespaceId,
        workspaceId: delta.workspaceId,
        accessEpoch: delta.accessEpoch
      }));
    } catch {
      return false;
    }
  }

  function handleFailure(record: DeltaObserverRecord, reason: ViewDeltaInvalidationReason) {
    if (!record.active) return;
    if (!emitInvalidation(record, reason)) return;
    if (!record.active) return;
    resnapshot(record, { allowReopen: false, trigger: 'resnapshot', changeReason: 'changed' });
  }

  function processFrame(record: DeltaObserverRecord, wire: string | Uint8Array) {
    if (!record.active) return;
    const current = record.current;
    const delivered = record.delivered;
    if (!current || !delivered) {
      handleFailure(record, 'base-mismatch');
      return;
    }
    // Authorization/revision fence before the wire is decoded or authorized.
    // A missing/throwing revision or a revision different from the confirmed
    // baseline must not produce a Delta frame; re-confirm complete state.
    const revisionBefore = readAuthorityRevision(record.authority);
    if (revisionBefore.status !== 'ok') {
      failClosed(record, 'unavailable');
      return;
    }
    if (revisionBefore.value !== record.confirmedRevision) {
      handleFailure(record, 'refresh');
      return;
    }
    let authCheck: ViewDeltaCheck = 'ok';
    let decision;
    try {
      decision = decideDeltaSubmission({
        stream: current.stream,
        current: current.snapshot,
        receipts: current.receipts,
        wire,
        authorize: () => {
          if (!record.active) {
            authCheck = 'closed';
            return false;
          }
          const lease = record.lease;
          if (!lease) {
            authCheck = 'unavailable';
            return false;
          }
          let verified;
          try {
            verified = lease.read();
          } catch {
            authCheck = 'unavailable';
            return false;
          }
          if (verified.status === 'unauthorized') {
            authCheck = 'revoked';
            return false;
          }
          if (verified.status !== 'ok') {
            authCheck = 'unavailable';
            return false;
          }
          const still = safeStill(record, delivered.result, current);
          if (still !== 'ok') {
            authCheck = still;
            return false;
          }
          authCheck = 'ok';
          return true;
        }
      });
    } catch {
      handleFailure(record, 'malformed');
      return;
    }
    if (!record.active) return;
    if (decision.status === 'unauthorized') {
      handleCheck(record, authCheck === 'ok' ? 'revoked' : authCheck);
      return;
    }
    if (decision.status === 'replayed') {
      // Same exact commit bytes/digest already reflected in the applied state:
      // no state change, no event, no visible version bump.
      return;
    }
    if (decision.status === 'conflict') {
      handleFailure(record,
        decision.reason === 'commit-id-reuse' ? 'digest-conflict' : 'receipt-conflict');
      return;
    }
    if (decision.status === 'resnapshot') {
      if (retiredFrame(record, wire)) return;
      const reason: ViewDeltaInvalidationReason =
        decision.reason === 'base-mismatch' ? 'base-mismatch' :
        decision.reason === 'epoch-mismatch' ? 'epoch-mismatch' :
        decision.reason === 'stream-mismatch' ? 'stream-mismatch' :
        decision.reason === 'protocol-mismatch' ? 'protocol-mismatch' : 'codec-mismatch';
      handleFailure(record, reason);
      return;
    }
    if (decision.status === 'rejected') {
      const malformedReasons = new Set([
        'invalid-encoding', 'invalid-unicode', 'duplicate-property', 'invalid-number',
        'invalid-json', 'invalid-schema', 'invalid-record', 'invalid-mutation', 'invalid-revision'
      ]);
      handleFailure(record, malformedReasons.has(decision.reason) ? 'malformed' : 'rejected');
      return;
    }
    // accepted: stage and validate the complete authorized projection before
    // atomically updating the applied canonical state or emitting anything.
    const nextState: ViewDeltaState = Object.freeze({
      stream: current.stream,
      snapshot: decision.snapshot,
      receipts: Object.freeze([...current.receipts, decision.receipt])
    });
    let projected: ViewDeltaProjectionResult;
    try {
      projected = record.authority.project(nextState);
    } catch {
      projected = { status: 'unavailable' };
    }
    if (!record.active) return;
    if (projected.status === 'revoked') {
      failClosed(record, 'revoked');
      return;
    }
    if (projected.status !== 'ok') {
      handleFailure(record, 'projection-unavailable');
      return;
    }
    const previousCheck = safeStill(record, delivered.result, nextState);
    if (!handleCheck(record, previousCheck)) return;
    const nextCheck = safeStill(record, projected.result, nextState);
    if (!handleCheck(record, nextCheck)) return;
    const lease = record.lease;
    if (!lease) {
      handleCheck(record, 'unavailable');
      return;
    }
    let finalRead: ViewDeltaLeaseResult;
    try {
      finalRead = lease.read();
    } catch {
      finalRead = { status: 'unavailable' };
    }
    if (!record.active) return;
    if (finalRead.status !== 'ok') {
      handleCheck(record, finalRead.status === 'unauthorized' ? 'revoked' : 'unavailable');
      return;
    }
    // Final revision fence immediately before the atomic commit. Any change,
    // missing value or thrown hook discards this candidate frame and either
    // re-confirms a complete fresh baseline or fails closed.
    const revisionFinal = readAuthorityRevision(record.authority);
    if (revisionFinal.status !== 'ok') {
      failClosed(record, 'unavailable');
      return;
    }
    if (revisionFinal.value !== revisionBefore.value) {
      handleFailure(record, 'refresh');
      return;
    }
    // Atomic commit of the complete post-batch state and receipt.
    record.current = nextState;
    const described = describeViewSnapshotData(projected.result);
    const previous = record.delivered;
    if (previous && previous.canonical === described.canonical) {
      // Unrelated hidden/internal canonical change: applied state advances so
      // the next frame's base matches, but the visible version/event does not.
      return;
    }
    const revision = nextState.snapshot.revision;
    const basis = makeBasis(record.query, described.version, record.incarnation);
    const freshness = Object.freeze({
      pollIntervalMs: config.pollIntervalMs,
      maxStalenessMs: config.pollIntervalMs
    });
    const frame: ViewDeltaFrame = deepFreezeViewValue({
      status: 'ok' as const,
      basis,
      quality: described.quality,
      projection: record.projection,
      freshness,
      result: projected.result,
      baseRevision: decision.delta.baseRevision,
      revision,
      commitId: decision.delta.commitId,
      receiptId: decision.receipt.receiptId,
      digest: decision.receipt.digest
    });
    record.delivered = Object.freeze({
      basis,
      canonical: described.canonical,
      version: described.version,
      result: projected.result,
      quality: described.quality,
      revision
    });
    record.sequence += 1;
    const event: ViewDeltaEvent = deepFreezeViewValue({
      type: 'delta' as const,
      sequence: record.sequence,
      incarnation: record.incarnation,
      frame
    });
    emit(record, event);
  }

  type ResnapshotOptions = Readonly<{
    allowReopen: boolean;
    trigger: 'initial' | 'resnapshot' | 'reset' | 'poll' | 'refresh';
    changeReason: ViewDeltaInvalidationReason;
  }>;

  function resnapshot(record: DeltaObserverRecord, request: ResnapshotOptions) {
    if (!record.active || record.refreshing) return;
    record.refreshing = true;
    try {
      if (request.allowReopen) {
        record.lease = undefined;
      }
      let lease = record.lease;
      if (!lease) {
        let opened: ViewDeltaOpenResult;
        try {
          opened = record.authority.open();
        } catch {
          opened = { status: 'unavailable' };
        }
        if (!record.active) return;
        if (opened.status !== 'ok') {
          failClosed(record, opened.status === 'unauthorized' ? 'revoked' : 'unavailable');
          return;
        }
        record.lease = opened.lease;
        lease = opened.lease;
      }
      let confirmed:
        | Readonly<{
            state: ViewDeltaState;
            result: ViewSnapshotData;
            described: DescribedView;
            revisionValue?: string | number;
          }>
        | undefined;
      for (let attempt = 0; attempt < config.maxResnapshotAttempts; attempt += 1) {
        if (!record.active) return;
        const revisionBefore = readAuthorityRevision(record.authority);
        if (revisionBefore.status !== 'ok') {
          failClosed(record, 'unavailable');
          return;
        }
        let read: ViewDeltaLeaseResult;
        try {
          read = lease.read();
        } catch {
          read = { status: 'unavailable' };
        }
        if (!record.active) return;
        if (read.status === 'unauthorized') {
          failClosed(record, 'revoked');
          return;
        }
        if (read.status !== 'ok') {
          failClosed(record, 'unavailable');
          return;
        }
        const state = read.state;
        if (record.delivered) {
          const previousCheck = safeStill(record, record.delivered.result, state);
          if (!handleCheck(record, previousCheck)) return;
        }
        let projected: ViewDeltaProjectionResult;
        try {
          projected = record.authority.project(state);
        } catch {
          projected = { status: 'unavailable' };
        }
        if (!record.active) return;
        if (projected.status === 'revoked') {
          failClosed(record, 'revoked');
          return;
        }
        if (projected.status === 'unsupported') {
          failClosed(record, 'unsupported');
          return;
        }
        if (projected.status !== 'ok') {
          failClosed(record, 'unavailable');
          return;
        }
        const pendingCheck = safeStill(record, projected.result, state);
        if (!handleCheck(record, pendingCheck)) return;
        const revisionAfter = readAuthorityRevision(record.authority);
        if (revisionAfter.status !== 'ok') {
          failClosed(record, 'unavailable');
          return;
        }
        if (revisionAfter.value !== revisionBefore.value) continue;
        let verifyRead: ViewDeltaLeaseResult;
        try {
          verifyRead = lease.read();
        } catch {
          verifyRead = { status: 'unavailable' };
        }
        if (!record.active) return;
        if (verifyRead.status === 'unauthorized') {
          failClosed(record, 'revoked');
          return;
        }
        if (verifyRead.status !== 'ok') {
          failClosed(record, 'unavailable');
          return;
        }
        if (scopeKey(verifyRead.state.stream) !== scopeKey(state.stream) ||
            verifyRead.state.snapshot.revision !== state.snapshot.revision ||
            verifyRead.state.receipts.length !== state.receipts.length) {
          continue;
        }
        const revisionFinal = readAuthorityRevision(record.authority);
        if (revisionFinal.status !== 'ok') {
          failClosed(record, 'unavailable');
          return;
        }
        if (revisionFinal.value !== revisionBefore.value) continue;
        const described = describeViewSnapshotData(projected.result);
        confirmed = { state, result: projected.result, described, revisionValue: revisionFinal.value };
        break;
      }
      if (!confirmed) {
        failClosed(record, 'unavailable');
        return;
      }
      const { state, result, described } = confirmed;
      if (!record.active) return;
      const finalAuth = safeStill(record, result, state);
      if (!handleCheck(record, finalAuth)) return;
      // The last external authorization check before commit/emit is the
      // trusted revision read AFTER finalAuth. finalAuth itself calls
      // live/mayRead hooks; a hook may revoke/advance revision after computing
      // its boolean return. Never commit or emit in that window.
      const commitRevision = readAuthorityRevision(record.authority);
      if (commitRevision.status !== 'ok') {
        // A missing/throwing final revision read after finalAuth is also a
        // terminal fence: never fall through to a Snapshot fallback or emit
        // the captured baseline from this handle.
        failClosed(record, 'revoked');
        return;
      }
      if (commitRevision.value !== confirmed.revisionValue) {
        // The authorization revision moved during the final permission hooks.
        // Fail closed as a revoked handle; no old baseline may be emitted and
        // a new ViewClient/baseline is required.
        failClosed(record, 'revoked');
        return;
      }
      record.confirmedRevision = commitRevision.value;
      const oldCurrent = record.current;
      if (oldCurrent && scopeKey(oldCurrent.stream) !== scopeKey(state.stream)) {
        record.retiredEpochs.add(scopeKey(oldCurrent.stream));
      }
      const previous = record.delivered;
      const wasInvalidated = record.invalidated;
      record.current = state;
      record.invalidated = false;
      const revision = state.snapshot.revision;
      if (!previous) {
        const basis = makeBasis(record.query, described.version, record.incarnation);
        record.delivered = Object.freeze({
          basis,
          canonical: described.canonical,
          version: described.version,
          result,
          quality: described.quality,
          revision
        });
        const snapshot: ViewDeltaSnapshot = deepFreezeViewValue({
          status: 'ok' as const,
          basis,
          quality: described.quality,
          mode: 'delta' as const,
          projection: record.projection,
          freshness: Object.freeze({
            pollIntervalMs: config.pollIntervalMs,
            maxStalenessMs: config.pollIntervalMs
          }),
          revision,
          result
        });
        record.sequence += 1;
        const event: ViewDeltaEvent = deepFreezeViewValue({
          type: 'snapshot' as const,
          sequence: record.sequence,
          incarnation: record.incarnation,
          reason: 'baseline' as const,
          snapshot
        });
        if (!emit(record, event)) return;
      } else if (previous.canonical === described.canonical) {
        if (wasInvalidated) {
          const basis = makeBasis(record.query, described.version, record.incarnation);
          record.delivered = Object.freeze({
            basis,
            canonical: described.canonical,
            version: described.version,
            result,
            quality: described.quality,
            revision
          });
          const snapshot: ViewDeltaSnapshot = deepFreezeViewValue({
            status: 'ok' as const,
            basis,
            quality: described.quality,
            mode: 'delta' as const,
            projection: record.projection,
            freshness: Object.freeze({
              pollIntervalMs: config.pollIntervalMs,
              maxStalenessMs: config.pollIntervalMs
            }),
            revision,
            result
          });
          record.sequence += 1;
          const event: ViewDeltaEvent = deepFreezeViewValue({
            type: 'snapshot' as const,
            sequence: record.sequence,
            incarnation: record.incarnation,
            reason: 'resnapshot' as const,
            snapshot
          });
          if (!emit(record, event)) return;
        }
        // Otherwise this is a silent hidden/internal-only update: the
        // canonical applied revision advances without a visible event/version.
      } else {
        if (!wasInvalidated) {
          if (!emitInvalidation(record, request.changeReason)) return;
          if (!record.active) return;
        }
        const basis = makeBasis(record.query, described.version, record.incarnation);
        record.delivered = Object.freeze({
          basis,
          canonical: described.canonical,
          version: described.version,
          result,
          quality: described.quality,
          revision
        });
        const snapshot: ViewDeltaSnapshot = deepFreezeViewValue({
          status: 'ok' as const,
          basis,
          quality: described.quality,
          mode: 'delta' as const,
          projection: record.projection,
          freshness: Object.freeze({
            pollIntervalMs: config.pollIntervalMs,
            maxStalenessMs: config.pollIntervalMs
          }),
          revision,
          result
        });
        record.sequence += 1;
        const event: ViewDeltaEvent = deepFreezeViewValue({
          type: 'snapshot' as const,
          sequence: record.sequence,
          incarnation: record.incarnation,
          reason: 'resnapshot' as const,
          snapshot
        });
        if (!emit(record, event)) return;
      }
      if (!record.active) return;
      // Any invalidation raised by this refresh (e.g. a poll-detected visible
      // change) is resolved by the fresh snapshot emitted above.
      record.invalidated = false;
      if (!record.pollStarted) schedulePoll(record);
      if (record.pending.length > 0) scheduleDrain(record);
    } finally {
      record.refreshing = false;
    }
  }

  function onNotification(record: DeltaObserverRecord, notification: ViewDeltaNotification) {
    if (!record.active) return;
    try {
      if (!notification || typeof notification !== 'object') return;
      if (notification.kind === 'revoked') {
        if (notification.subject === record.subject) failClosed(record, 'revoked');
        return;
      }
      if (notification.kind === 'reset') {
        if (record.current) record.retiredEpochs.add(scopeKey(record.current.stream));
        if (!emitInvalidation(record, 'reset')) return;
        resnapshot(record, { allowReopen: true, trigger: 'reset', changeReason: 'reset' });
        return;
      }
      if (notification.kind === 'frame' &&
          (typeof notification.wire === 'string' || notification.wire instanceof Uint8Array)) {
        if (record.pending.length >= config.maxQueue) {
          handleFailure(record, 'slow-consumer');
          return;
        }
        record.pending.push({ wire: cloneWire(notification.wire) });
        if (!record.drainCancel) scheduleDrain(record);
      }
    } catch {
      if (record.active) failClosed(record, 'error');
    }
  }

  return {
    observe(request, observer) {
      if (!observer || typeof observer !== 'object' || typeof observer.onEvent !== 'function') {
        throw new TypeError('View delta observer requires onEvent');
      }
      if (fenced) return rejectViewDelta(observer, fenced);
      if (active.size >= config.maxObservers) return rejectViewDelta(observer, 'capacity');
      let resolved: ViewDeltaResolved;
      try {
        resolved = options.resolve(request);
      } catch {
        return rejectViewDelta(observer, 'error');
      }
      if (!resolved || resolved.status !== 'ok') {
        return rejectViewDelta(observer, resolved?.status === 'rejected' ? resolved.reason : 'error');
      }
      const now = readNow();
      if (now === undefined) return rejectViewDelta(observer, 'unavailable');
      const authority = resolved.authority;
      const record: DeltaObserverRecord = {
        incarnation: allocateDeltaIncarnation(),
        authority,
        observer,
        query: authority.query,
        projection: authority.projection,
        subject: authority.subject,
        active: true,
        sequence: 0,
        startedAt: now,
        expiresAt: now + config.ttlMs,
        lastNow: now,
        wakeCounter: 0,
        pending: [],
        queueToken: 0,
        pollStarted: false,
        refreshing: false,
        invalidated: false,
        retiredEpochs: new Set()
      };
      active.add(record);
      // Register the watcher before opening/reading the baseline so a frame
      // committed in that window is either already in the baseline (and then
      // replayed/ignored) or queued for validation against it. No lost wake.
      let unsubscribe: (() => void) | undefined;
      try {
        const candidate = authority.watch(notification => onNotification(record, notification));
        if (typeof candidate === 'function') unsubscribe = candidate;
      } catch {
        unsubscribe = undefined;
      }
      record.watchUnsubscribe = unsubscribe;
      resnapshot(record, { allowReopen: true, trigger: 'initial', changeReason: 'changed' });
      if (record.active && !record.pollStarted) schedulePoll(record);
      const incarnation = record.incarnation;
      return Object.freeze({
        incarnation,
        refresh() {
          if (!record.active) return;
          if (record.pending.length > 0) {
            scheduleDrain(record);
          }
          resnapshot(record, { allowReopen: false, trigger: 'refresh', changeReason: 'refresh' });
        },
        cancel() {
          closeRecord(record, 'unavailable', false);
        },
        active: () => record.active
      }) as ViewDeltaHandle;
    },
    closeAll,
    activeCount: () => active.size
  };
}
