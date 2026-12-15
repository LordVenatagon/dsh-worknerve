import type {
  ViewQueryResult,
  ViewRequest,
  ViewSnapshot,
  ViewSnapshotBasis,
  ViewSnapshotCloseReason,
  ViewSnapshotClosed,
  ViewSnapshotData,
  ViewSnapshotEvent,
  ViewSnapshotHandle,
  ViewSnapshotLimitation,
  ViewSnapshotObserver,
  ViewSnapshotQuality,
  ViewSnapshotScheduler
} from '@worknerve/contracts/view';

// Bounded synthetic limits. These are safety bounds, not latency SLAs. Even
// invalidation-mode subscriptions keep a bounded poll as a lost-wake safety net.
export const VIEW_SNAPSHOT_LIMITS = Object.freeze({
  defaultPollIntervalMs: 1_000,
  minPollIntervalMs: 10,
  maxPollIntervalMs: 60_000,
  defaultTtlMs: 300_000,
  minTtlMs: 10,
  maxTtlMs: 3_600_000,
  defaultMaxObservers: 8,
  maxObserversLimit: 64,
  defaultMaxCaptureAttempts: 8,
  maxCaptureAttemptsLimit: 32
});

// A cut is accepted only after repeated consistent authorized projections.
// Hidden-only commits may advance the durable head between these cuts but
// cannot change the authorized canonical projection, so they never turn into
// observable errors or lost snapshots.
const CUT_CONFIRMATIONS = 3;
const MAX_VALIDATION_ROUNDS = 4;
const MAX_TAIL_ROUNDS = 4;
const VALIDATION_READ_BUDGET = MAX_VALIDATION_ROUNDS + MAX_TAIL_ROUNDS;

export interface ViewSnapshotConfig {
  readonly pollIntervalMs?: number;
  readonly ttlMs?: number;
  readonly maxObservers?: number;
  readonly maxCaptureAttempts?: number;
  readonly scheduler?: ViewSnapshotScheduler;
}

export interface NormalizedViewSnapshotConfig {
  readonly pollIntervalMs: number;
  readonly ttlMs: number;
  readonly maxObservers: number;
  readonly maxCaptureAttempts: number;
  readonly scheduler: ViewSnapshotScheduler;
}

export type ViewSnapshotChangeHead =
  | Readonly<{ status: 'ok'; head: string | number }>
  | Readonly<{ status: 'unavailable' }>;

// Trusted change/head port. watch is optional: when absent the subscription
// explicitly runs in bounded polling mode. Even when present, wake is only a
// hint and a bounded poll remains active.
export interface ViewSnapshotChangeSource {
  head(): ViewSnapshotChangeHead;
  watch?(listener: () => void): (() => void) | undefined;
}

export type SnapshotAuthResult =
  | Readonly<{ status: 'ok'; revision: string | number }>
  | Readonly<{ status: 'revoked' }>
  | Readonly<{ status: 'unavailable' }>
  | Readonly<{ status: 'closed'; reason: 'generation-closed' }>;

export type SnapshotProjectionResult =
  | Readonly<{ status: 'ok'; result: ViewSnapshotData }>
  | Readonly<{ status: 'revoked' }>
  | Readonly<{ status: 'unavailable' }>;

export interface ViewSnapshotAuthority {
  readonly query: string;
  watch(listener: () => void): (() => void) | undefined;
  head(): string | number | undefined;
  authorize(): SnapshotAuthResult;
  read(): SnapshotProjectionResult;
  stillAuthorized(result: ViewSnapshotData): boolean;
  // Optional quiet confirmation used as the very last fence for authorities
  // whose projection itself calls hookable revision readers.
  confirmTail?(
    expected: ViewSnapshotData,
    expectedRevision: string | number
  ): 'same' | 'changed' | 'revoked' | 'unavailable' | 'closed';
}

export type ViewSnapshotResolved =
  | Readonly<{ status: 'ok'; authority: ViewSnapshotAuthority }>
  | Readonly<{ status: 'rejected'; reason: ViewSnapshotCloseReason }>;

export interface ViewSnapshotHubOptions {
  readonly resolve: (request: ViewRequest) => ViewSnapshotResolved;
  readonly config?: ViewSnapshotConfig;
  readonly now?: () => number;
  // Called once when the handle latches a permanent fence (revoked/generation/disconnect).
  readonly onFence?: (reason: 'revoked' | 'generation-closed' | 'disconnected') => void;
}

export interface ViewSnapshotHub {
  observe(request: ViewRequest, observer: ViewSnapshotObserver): ViewSnapshotHandle;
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
    throw new RangeError('Invalid snapshot ' + name);
  }
  return resolved;
}

export function normalizeViewSnapshotConfig(
  config: ViewSnapshotConfig | undefined
): NormalizedViewSnapshotConfig {
  const scheduler = config?.scheduler ?? defaultScheduler;
  if (typeof scheduler !== 'object' || scheduler === null ||
      typeof scheduler.defer !== 'function' || typeof scheduler.timer !== 'function') {
    throw new TypeError('Invalid snapshot scheduler');
  }
  return Object.freeze({
    pollIntervalMs: boundedInteger('poll interval', config?.pollIntervalMs,
      VIEW_SNAPSHOT_LIMITS.defaultPollIntervalMs,
      VIEW_SNAPSHOT_LIMITS.minPollIntervalMs, VIEW_SNAPSHOT_LIMITS.maxPollIntervalMs),
    ttlMs: boundedInteger('ttl', config?.ttlMs,
      VIEW_SNAPSHOT_LIMITS.defaultTtlMs,
      VIEW_SNAPSHOT_LIMITS.minTtlMs, VIEW_SNAPSHOT_LIMITS.maxTtlMs),
    maxObservers: boundedInteger('observer limit', config?.maxObservers,
      VIEW_SNAPSHOT_LIMITS.defaultMaxObservers, 1, VIEW_SNAPSHOT_LIMITS.maxObserversLimit),
    maxCaptureAttempts: boundedInteger('capture attempt limit', config?.maxCaptureAttempts,
      VIEW_SNAPSHOT_LIMITS.defaultMaxCaptureAttempts, 1, VIEW_SNAPSHOT_LIMITS.maxCaptureAttemptsLimit),
    scheduler
  });
}

export function deepFreezeViewValue<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreezeViewValue(child);
  }
  return value;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key =>
    JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
}

export function viewContentHash(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, '0');
}

export function describeViewSnapshotData(result: ViewSnapshotData): Readonly<{
  quality: ViewSnapshotQuality;
  canonical: string;
  version: string;
}> {
  let quality: ViewSnapshotQuality;
  if ('requirements' in result) {
    const coverage: ViewSnapshotQuality['coverage'] = result.coverage === 'complete' ? 'complete' : 'unknown';
    const limitations: readonly ViewSnapshotLimitation[] = coverage === 'unknown' ? Object.freeze(['coverage-unknown']) : Object.freeze([]);
    quality = Object.freeze({ coverage, limitations });
  } else if ('risks' in result) {
    // Additive REQ-050 risk projection (#67): snapshot lifecycle is not a
    // delivery transport for this capability, but keep the shared helper total
    // and conservative if it is ever described.
    const merged: ViewSnapshotLimitation[] = [];
    let partial = false;
    for (const item of result.risks) {
      if (item.signal.coverage === 'partial') partial = true;
      for (const limitation of item.signal.limitations) merged.push(limitation);
    }
    quality = Object.freeze({
      coverage: partial ? 'partial' : 'unknown',
      limitations: Object.freeze([...new Set(merged)])
    });
  } else if ('items' in result && 'businessTimeZone' in result) {
    // Additive Workbench timeline projection (#68): keep this shared snapshot
    // describer total/conservative. Timeline delivery uses its own authorized
    // query and does not claim the #64 push lifecycle.
    quality = Object.freeze({
      coverage: result.coverage,
      limitations: Object.freeze([...result.limitations] as ViewSnapshotLimitation[])
    });
  } else if ('viewToken' in result && 'events' in result) {
    // Additive personal observation projection (#70). It is an explicit
    // authorized query result; snapshots stay total without inventing gaps.
    quality = Object.freeze({ coverage: 'complete', limitations: Object.freeze([]) });
  } else {
    const limitations = Object.freeze([...result.quality.limitations] as ViewSnapshotLimitation[]);
    quality = Object.freeze({ coverage: result.quality.coverage, limitations });
  }
  const normalized = canonical({ result, quality });
  return Object.freeze({ quality, canonical: normalized, version: 'vs1:' + viewContentHash(normalized) });
}

function isValidRevision(value: unknown): value is string | number {
  return (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value));
}

function isValidHead(value: unknown): value is string | number {
  return (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value));
}

let nextIncarnation = 0;
function allocateIncarnation(): number {
  nextIncarnation += 1;
  return nextIncarnation;
}

const inactiveHandle = (incarnation: number): ViewSnapshotHandle => Object.freeze({
  incarnation,
  refresh() {},
  cancel() {},
  active: () => false
});

export function rejectViewSnapshot(
  observer: ViewSnapshotObserver,
  reason: ViewSnapshotCloseReason
): ViewSnapshotHandle {
  // Rejections never consume an incarnation, so observing another subject's
  // refusal cannot influence a later accepted observer's generation number.
  const incarnation = 0;
  const closed: ViewSnapshotClosed = Object.freeze({ type: 'closed', incarnation, reason });
  try {
    observer.onClosed?.(closed);
  } catch { /* The rejection is already fail closed. */ }
  return inactiveHandle(incarnation);
}

type ObserverRecord = {
  incarnation: number;
  authority: ViewSnapshotAuthority;
  observer: ViewSnapshotObserver;
  query: string;
  mode: 'invalidation' | 'polling';
  startedAt: number;
  expiresAt: number;
  lastNow: number;
  sequence: number;
  active: boolean;
  wakeCounter: number;
  watchUnsubscribe?: () => void;
  deferredCancel?: () => void;
  pollCancel?: () => void;
  pollStarted: boolean;
  refreshing: boolean;
  delivered?: Readonly<{
    basis: ViewSnapshotBasis;
    canonical: string;
    version: string;
    result: ViewSnapshotData;
  }>;
};

export function createViewSnapshotHub(options: ViewSnapshotHubOptions): ViewSnapshotHub {
  const config = normalizeViewSnapshotConfig(options.config);
  const clock = options.now ?? (() => Date.now());
  const active = new Set<ObserverRecord>();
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

  function closeRecord(record: ObserverRecord, reason: ViewSnapshotCloseReason, notify: boolean) {
    if (!record.active) return;
    record.active = false;
    active.delete(record);
    const deferred = record.deferredCancel;
    record.deferredCancel = undefined;
    callCancel(deferred);
    const poll = record.pollCancel;
    record.pollCancel = undefined;
    callCancel(poll);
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

  function scheduleDeferred(record: ObserverRecord) {
    if (!record.active || record.deferredCancel) return;
    let cancelled = false;
    let inner: (() => void) | undefined;
    try {
      inner = config.scheduler.defer(() => {
        record.deferredCancel = undefined;
        if (cancelled || !record.active) return;
        refreshRecord(record);
      });
    } catch {
      closeRecord(record, 'error', true);
      return;
    }
    record.deferredCancel = () => {
      cancelled = true;
      if (typeof inner === 'function') inner();
    };
  }

  function onWake(record: ObserverRecord) {
    if (!record.active) return;
    record.wakeCounter += 1;
    scheduleDeferred(record);
  }

  function schedulePoll(record: ObserverRecord) {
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
        refreshRecord(record);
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

  function safeAuthorize(authority: ViewSnapshotAuthority): SnapshotAuthResult {
    try {
      const auth = authority.authorize();
      if (!auth || typeof auth !== 'object') return { status: 'unavailable' };
      if (auth.status === 'ok') {
        return isValidRevision(auth.revision)
          ? { status: 'ok', revision: auth.revision }
          : { status: 'unavailable' };
      }
      if (auth.status === 'revoked' || auth.status === 'closed') return auth;
      return { status: 'unavailable' };
    } catch {
      return { status: 'unavailable' };
    }
  }

  function safeHead(authority: ViewSnapshotAuthority): string | number | undefined {
    try {
      const head = authority.head();
      return isValidHead(head) ? head : undefined;
    } catch {
      return undefined;
    }
  }

  function safeRead(authority: ViewSnapshotAuthority): SnapshotProjectionResult {
    try {
      const read = authority.read();
      if (!read || typeof read !== 'object') return { status: 'unavailable' };
      if (read.status === 'ok') {
        const result = read.result;
        if (!result || typeof result !== 'object' || result.status !== 'ok') return { status: 'unavailable' };
        return { status: 'ok', result };
      }
      if (read.status === 'revoked') return { status: 'revoked' };
      return { status: 'unavailable' };
    } catch {
      return { status: 'unavailable' };
    }
  }

  function safeStill(authority: ViewSnapshotAuthority, result: ViewSnapshotData): boolean {
    try {
      return authority.stillAuthorized(result) === true;
    } catch {
      return false;
    }
  }

  function failClosed(record: ObserverRecord, reason: ViewSnapshotCloseReason) {
    if (!record.active) return;
    if (reason === 'revoked' || reason === 'generation-closed' || reason === 'disconnected') {
      closeAll(reason);
    } else {
      // A transient source/fence error clears this observer and releases its
      // resources; other consumers keep their own subscriptions and fresh
      // observe() must start from a verified cut.
      closeRecord(record, reason, true);
    }
  }

  function handleAuth(record: ObserverRecord, auth: SnapshotAuthResult): boolean {
    if (auth.status === 'ok') return true;
    if (auth.status === 'revoked') {
      failClosed(record, 'revoked');
    } else if (auth.status === 'closed') {
      failClosed(record, auth.reason);
    } else {
      failClosed(record, 'unavailable');
    }
    return false;
  }

  function emit(record: ObserverRecord, event: ViewSnapshotEvent): boolean {
    if (!record.active) return false;
    try {
      record.observer.onEvent(event);
      return true;
    } catch {
      closeRecord(record, 'error', true);
      return false;
    }
  }

  function deliver(
    record: ObserverRecord,
    result: ViewSnapshotData,
    described: Readonly<{ quality: ViewSnapshotQuality; canonical: string; version: string }>
  ) {
    if (!record.active) return;
    const previous = record.delivered;
    if (previous && previous.canonical === described.canonical) return;
    const version = described.version;
    const basis: ViewSnapshotBasis = Object.freeze({
      query: record.query,
      basis: 'sb1:' + viewContentHash(record.query + '|' + version) + ':' + String(record.incarnation),
      version,
      incarnation: record.incarnation
    });
    const freshness = Object.freeze({
      pollIntervalMs: config.pollIntervalMs,
      maxStalenessMs: config.pollIntervalMs
    });
    const snapshot: ViewSnapshot = deepFreezeViewValue({
      status: 'ok' as const,
      basis,
      quality: described.quality,
      mode: record.mode,
      freshness,
      result
    });
    record.delivered = Object.freeze({
      basis,
      canonical: described.canonical,
      version,
      result
    });
    if (previous) {
      record.sequence += 1;
      const invalidation: ViewSnapshotEvent = deepFreezeViewValue({
        type: 'invalidate' as const,
        sequence: record.sequence,
        incarnation: record.incarnation,
        reason: 'changed' as const,
        previous: { basis: previous.basis.basis, version: previous.version }
      });
      if (!emit(record, invalidation)) return;
      if (!record.active) return;
    }
    record.sequence += 1;
    const event: ViewSnapshotEvent = deepFreezeViewValue({
      type: 'snapshot' as const,
      sequence: record.sequence,
      incarnation: record.incarnation,
      snapshot
    });
    emit(record, event);
  }

  type PendingProjection = Readonly<{
    result: ViewSnapshotData;
    described: Readonly<{ quality: ViewSnapshotQuality; canonical: string; version: string }>;
  }>;

  // Reads one consistent authorized cut and turns any failure into a terminal
  // fail-closed/handled outcome. Revocation of already delivered or pending
  // authorized rows is always classified as revoked, never as a normal diff.
  function readPending(
    record: ObserverRecord,
    pending?: PendingProjection
  ): Readonly<{ status: 'ok'; pending: PendingProjection }> | Readonly<{ status: 'stop' }> {
    const read = safeRead(record.authority);
    if (!record.active) return { status: 'stop' };
    if (read.status === 'revoked') {
      failClosed(record, 'revoked');
      return { status: 'stop' };
    }
    if (read.status !== 'ok') {
      const authAfter = safeAuthorize(record.authority);
      if (!handleAuth(record, authAfter)) return { status: 'stop' };
      if (record.delivered && !safeStill(record.authority, record.delivered.result)) {
        failClosed(record, 'revoked');
        return { status: 'stop' };
      }
      if (pending && !safeStill(record.authority, pending.result)) {
        failClosed(record, 'revoked');
        return { status: 'stop' };
      }
      failClosed(record, 'unavailable');
      return { status: 'stop' };
    }
    return {
      status: 'ok',
      pending: Object.freeze({ result: read.result, described: describeViewSnapshotData(read.result) })
    };
  }

  // Permission checks are deliberately separate from the fence reads so every
  // permission hook has a later revision/head/fresh-cut check and every fence
  // hook has a later permission or fresh-cut check.
  function checkPermissions(record: ObserverRecord, pending: PendingProjection): boolean {
    if (!record.active) return false;
    if (record.delivered && !safeStill(record.authority, record.delivered.result)) {
      failClosed(record, 'revoked');
      return false;
    }
    if (!safeStill(record.authority, pending.result)) {
      failClosed(record, 'revoked');
      return false;
    }
    return record.active;
  }

  // Called whenever a fence/revision change forces a fresh capture. If the
  // permission loss is visible on data already read into pending/delivered,
  // the handle is permanently fenced as revoked instead of silently reviving
  // that scope after a later re-authorization.
  function restartOrRevoked(record: ObserverRecord, pending: PendingProjection): Readonly<{ status: 'restart' | 'stop' }> {
    if (!safeStill(record.authority, pending.result)) {
      failClosed(record, 'revoked');
      return { status: 'stop' };
    }
    return { status: 'restart' };
  }

  function acquireConfirmedCut(record: ObserverRecord): Readonly<{
    status: 'ok';
    pending: PendingProjection;
    head: string | number;
    wakeMark: number;
  }> | Readonly<{ status: 'stop' | 'restart' }> {
    const budget = CUT_CONFIRMATIONS + config.maxCaptureAttempts;
    let previous: PendingProjection | undefined;
    let canonical = '';
    let count = 0;
    let pending: PendingProjection | undefined;
    for (let index = 0; index < budget; index += 1) {
      if (!record.active) return { status: 'stop' };
      const cut = readPending(record, previous);
      if (cut.status !== 'ok') return { status: 'stop' };
      if (previous && previous.described.canonical !== cut.pending.described.canonical) {
        // A previously authorized projection lost rows/fields. Treat it as an
        // observed revocation even before the first delivery.
        if (!safeStill(record.authority, previous.result)) {
          failClosed(record, 'revoked');
          return { status: 'stop' };
        }
      }
      previous = cut.pending;
      if (cut.pending.described.canonical === canonical) {
        count += 1;
      } else {
        canonical = cut.pending.described.canonical;
        count = 1;
      }
      pending = cut.pending;
      if (count >= CUT_CONFIRMATIONS) {
        const head = safeHead(record.authority);
        if (head === undefined) {
          failClosed(record, 'unavailable');
          return { status: 'stop' };
        }
        return { status: 'ok', pending, head, wakeMark: record.wakeCounter };
      }
    }
    // No confirmed authorized projection within the bounded read budget:
    // authorized content is changing on every cut, so fail closed rather than
    // delivering an unconfirmed pending snapshot.
    failClosed(record, 'unavailable');
    return { status: 'stop' };
  }

  function finishTail(
    record: ObserverRecord,
    initial: PendingProjection,
    revision: string | number,
    budget: { remaining: number },
    strictInitial: boolean
  ): Readonly<{ status: 'ok'; pending: PendingProjection }> | Readonly<{ status: 'stop' | 'restart' | 'exhausted' }> {
    let pending = initial;
    let confirmations = 0;
    let sawInstability = !strictInitial;
    for (let round = 0; round < MAX_TAIL_ROUNDS; round += 1) {
      if (!checkPermissions(record, pending)) return { status: 'stop' };
      const authBefore = safeAuthorize(record.authority);
      if (!handleAuth(record, authBefore)) return { status: 'stop' };
      if (authBefore.status !== 'ok') return { status: 'stop' };
      if (authBefore.revision !== revision) return restartOrRevoked(record, pending);
      if (!checkPermissions(record, pending)) return { status: 'stop' };
      const headBefore = safeHead(record.authority);
      if (headBefore === undefined) {
        failClosed(record, 'unavailable');
        return { status: 'stop' };
      }
      const wakeStart = record.wakeCounter;
      if (budget.remaining <= 0) return { status: 'exhausted' };
      budget.remaining -= 1;
      const cut = readPending(record, pending);
      if (cut.status !== 'ok') return { status: 'stop' };
      if (cut.pending.described.canonical !== pending.described.canonical) {
        return restartOrRevoked(record, pending);
      }
      pending = cut.pending;
      const authAfter = safeAuthorize(record.authority);
      if (!handleAuth(record, authAfter)) return { status: 'stop' };
      if (authAfter.status !== 'ok') return { status: 'stop' };
      if (authAfter.revision !== revision) return restartOrRevoked(record, pending);
      if (!checkPermissions(record, pending)) return { status: 'stop' };
      const headAfter = safeHead(record.authority);
      if (headAfter === undefined) {
        failClosed(record, 'unavailable');
        return { status: 'stop' };
      }
      const unstable = headAfter !== headBefore || record.wakeCounter !== wakeStart;
      if (unstable) sawInstability = true;
      confirmations += 1;
      if (confirmations >= 2) {
        if (record.authority.confirmTail) {
          const result = record.authority.confirmTail(pending.result, revision);
          if (result === 'same') return { status: 'ok', pending };
          if (result === 'revoked') {
            failClosed(record, 'revoked');
            return { status: 'stop' };
          }
          if (result === 'changed') return restartOrRevoked(record, pending);
          if (result === 'closed') {
            failClosed(record, 'generation-closed');
            return { status: 'stop' };
          }
          failClosed(record, 'unavailable');
          return { status: 'stop' };
        }
        // Final closed confirmation stage. Two consecutive fresh reads must
        // preserve the authorized canonical projection. Every fresh read is
        // followed by permission checks, a trusted head re-read and (in the
        // strict clean path) head/wake stability enforcement. The very last
        // external call is the trusted authorization revision read; only equal
        // revision and live/authorization status may return ok.
        const strict = !sawInstability;
        let confirmation = pending;
        for (let confirmRound = 0; confirmRound < 2; confirmRound += 1) {
          if (!record.active) return { status: 'stop' };
          if (!checkPermissions(record, confirmation)) return { status: 'stop' };
          const confirmHeadBefore = safeHead(record.authority);
          if (confirmHeadBefore === undefined) {
            failClosed(record, 'unavailable');
            return { status: 'stop' };
          }
          const confirmWakeBefore = record.wakeCounter;
          if (budget.remaining <= 0) return { status: 'exhausted' };
          budget.remaining -= 1;
          const cut = readPending(record, confirmation);
          if (cut.status !== 'ok') return { status: 'stop' };
          if (cut.pending.described.canonical !== confirmation.described.canonical) {
            return restartOrRevoked(record, confirmation);
          }
          confirmation = cut.pending;
          if (!checkPermissions(record, confirmation)) return { status: 'stop' };
          const confirmHeadAfter = safeHead(record.authority);
          if (confirmHeadAfter === undefined) {
            failClosed(record, 'unavailable');
            return { status: 'stop' };
          }
          const confirmUnstable =
            confirmHeadAfter !== confirmHeadBefore || record.wakeCounter !== confirmWakeBefore;
          if (confirmUnstable) {
            sawInstability = true;
            if (strict) return restartOrRevoked(record, confirmation);
          }
        }
        if (strict && sawInstability) return restartOrRevoked(record, confirmation);
        const finalAuth = safeAuthorize(record.authority);
        if (!handleAuth(record, finalAuth)) return { status: 'stop' };
        if (finalAuth.status !== 'ok') return { status: 'stop' };
        if (finalAuth.revision !== revision) return restartOrRevoked(record, confirmation);
        return { status: 'ok', pending: confirmation };
      }
    }
    // Never return unconfirmed ok when clean/neutral never converged.
    return { status: 'exhausted' };
  }

  function validatePending(
    record: ObserverRecord,
    initial: PendingProjection,
    baselineHead: string | number,
    revision: string | number,
    initialWakeMark: number,
    budget: { remaining: number }
  ): Readonly<{ status: 'ok'; pending: PendingProjection }> | Readonly<{ status: 'stop' | 'restart' | 'exhausted' }> {
    let pending = initial;
    let expectedHead = baselineHead;
    let wakeExpected = initialWakeMark;
    let confirmations = 0;
    let sawInstability = false;
    for (let round = 0; round < MAX_VALIDATION_ROUNDS; round += 1) {
      if (!record.active) return { status: 'stop' };
      if (!checkPermissions(record, pending)) return { status: 'stop' };
      const authA = safeAuthorize(record.authority);
      if (!handleAuth(record, authA)) return { status: 'stop' };
      if (authA.status !== 'ok') return { status: 'stop' };
      if (authA.revision !== revision) return restartOrRevoked(record, pending);
      if (!checkPermissions(record, pending)) return { status: 'stop' };
      const headA = safeHead(record.authority);
      if (headA === undefined) {
        failClosed(record, 'unavailable');
        return { status: 'stop' };
      }
      let unstable = headA !== expectedHead || record.wakeCounter !== wakeExpected;
      if (budget.remaining <= 0) return { status: 'exhausted' };
      budget.remaining -= 1;
      const cut = readPending(record, pending);
      if (cut.status !== 'ok') return { status: 'stop' };
      if (cut.pending.described.canonical !== pending.described.canonical) {
        // An authorized change occurred inside a permission/fence hook. Never
        // deliver the old pending snapshot; re-acquire from fresh cuts.
        return restartOrRevoked(record, pending);
      }
      pending = cut.pending;
      if (!checkPermissions(record, pending)) return { status: 'stop' };
      const authB = safeAuthorize(record.authority);
      if (!handleAuth(record, authB)) return { status: 'stop' };
      if (authB.status !== 'ok') return { status: 'stop' };
      if (authB.revision !== revision) return restartOrRevoked(record, pending);
      if (!checkPermissions(record, pending)) return { status: 'stop' };
      const headB = safeHead(record.authority);
      if (headB === undefined) {
        failClosed(record, 'unavailable');
        return { status: 'stop' };
      }
      if (headB !== headA || headB !== expectedHead || record.wakeCounter !== wakeExpected) unstable = true;
      if (unstable) sawInstability = true;
      confirmations += 1;
      expectedHead = headB;
      wakeExpected = record.wakeCounter;
      if (confirmations >= 2) {
        return finishTail(record, pending, revision, budget, !sawInstability);
      }
    }
    return { status: 'exhausted' };
  }

  function refreshRecord(record: ObserverRecord) {
    if (!record.active) return;
    if (record.refreshing) {
      scheduleDeferred(record);
      return;
    }
    record.refreshing = true;
    try {
      const initialNow = readNow();
      if (initialNow === undefined || initialNow < record.startedAt || initialNow < record.lastNow) {
        failClosed(record, 'unavailable');
        return;
      }
      record.lastNow = initialNow;
      if (initialNow >= record.expiresAt) {
        closeRecord(record, 'expired', true);
        return;
      }
      for (let attempt = 0; attempt < config.maxCaptureAttempts; attempt += 1) {
        if (!record.active) return;
        const authStart = safeAuthorize(record.authority);
        if (!handleAuth(record, authStart)) return;
        if (authStart.status !== 'ok') return;
        const revision = authStart.revision;
        if (record.delivered && !safeStill(record.authority, record.delivered.result)) {
          failClosed(record, 'revoked');
          return;
        }
        const acquired = acquireConfirmedCut(record);
        if (acquired.status !== 'ok') return;
        const budget = { remaining: VALIDATION_READ_BUDGET };
        const outcome = validatePending(
          record,
          acquired.pending,
          acquired.head,
          revision,
          acquired.wakeMark,
          budget
        );
        if (outcome.status !== 'ok') {
          // Persistent authorized churn is retried silently under the existing
          // poll lease/TTL; never turn hidden competition into an error.
          if (outcome.status === 'restart') continue;
          return;
        }
        const now = readNow();
        if (now === undefined || now < record.startedAt || now < record.lastNow) {
          if (record.active) failClosed(record, 'unavailable');
          return;
        }
        record.lastNow = now;
        if (now >= record.expiresAt) {
          closeRecord(record, 'expired', true);
          return;
        }
        deliver(record, outcome.pending.result, outcome.pending.described);
        return;
      }
      // Bounded restart budget was exhausted by repeated authorized changes
      // inside hooks. Keep the observer and its existing baseline; the bounded
      // poll/timer can retry silently without an observable error transition.
    } catch {
      if (record.active) failClosed(record, 'error');
    } finally {
      record.refreshing = false;
    }
  }

  return {
    observe(request, observer) {
      if (!observer || typeof observer !== 'object' || typeof observer.onEvent !== 'function') {
        throw new TypeError('View snapshot observer requires onEvent');
      }
      if (fenced) return rejectViewSnapshot(observer, fenced);
      if (active.size >= config.maxObservers) return rejectViewSnapshot(observer, 'capacity');
      let resolved: ViewSnapshotResolved;
      try {
        resolved = options.resolve(request);
      } catch {
        return rejectViewSnapshot(observer, 'error');
      }
      if (!resolved || resolved.status !== 'ok') {
        return rejectViewSnapshot(observer, resolved?.status === 'rejected' ? resolved.reason : 'error');
      }
      const now = readNow();
      if (now === undefined) return rejectViewSnapshot(observer, 'unavailable');
      const record: ObserverRecord = {
        incarnation: allocateIncarnation(),
        authority: resolved.authority,
        observer,
        query: resolved.authority.query,
        mode: 'polling',
        startedAt: now,
        expiresAt: now + config.ttlMs,
        lastNow: now,
        sequence: 0,
        active: true,
        wakeCounter: 0,
        pollStarted: false,
        refreshing: false
      };
      // Register the observer before wake registration and the capture barrier so
      // a synchronous runtime close/disconnect inside an authority hook can close it.
      active.add(record);
      let unsubscribe: (() => void) | undefined;
      try {
        const candidate = resolved.authority.watch(() => onWake(record));
        if (typeof candidate === 'function') unsubscribe = candidate;
      } catch {
        unsubscribe = undefined;
      }
      record.watchUnsubscribe = unsubscribe;
      record.mode = unsubscribe ? 'invalidation' : 'polling';
      refreshRecord(record);
      if (record.active && !record.pollStarted) schedulePoll(record);
      const incarnation = record.incarnation;
      return Object.freeze({
        incarnation,
        refresh() {
          if (!record.active) return;
          refreshRecord(record);
        },
        cancel() {
          closeRecord(record, 'unavailable', false);
        },
        active: () => record.active
      });
    },
    closeAll,
    activeCount: () => active.size
  };
}
