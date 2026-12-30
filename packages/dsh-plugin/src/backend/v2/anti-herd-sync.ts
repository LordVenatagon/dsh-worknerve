/**
 * Anti-Herd Sync Coordinator (ADR-0008 v2 · Layer 2 Track B).
 *
 * Prevents 50+ developer workstations or multi-unit sync loops from DDoS-ing
 * intranet GitLab/Jenkins/Portal instances via:
 * - ±25% random jitter + idle-window backoff (`idleMultiplier`, default 2x);
 * - Per-host concurrency cap (`maxConcurrentPerHost`, default 2);
 * - Per-source conditional HTTP headers (`ETag` / `Last-Modified`);
 * - Clean `quiesce()` / `resume()` barrier before GitOps hot-reload/rollback
 *   so Windows never hits `EBUSY` / `.git/index.lock`.
 */

export type JitterIntervalOptions = Readonly<{
  randomFn?: () => number;
  isIdle?: boolean;
  idleMultiplier?: number;
}>;

export type CachedConditionalValidators = Readonly<{
  etag?: string;
  lastModified?: string;
}>;

export type HeaderBag =
  | Headers
  | Readonly<Record<string, string | readonly string[] | undefined>>
  | null
  | undefined;

export type SourceSyncRunContext = Readonly<{
  sourceId: string;
  host: string;
  conditionalHeaders: Readonly<Record<string, string>>;
  recordResponseHeaders: (headers: HeaderBag) => void;
}>;

export type SourceSyncSkipReason = 'quiesced' | 'already-running';

export type SourceSyncRunResult<T = unknown> = Readonly<{
  skipped: boolean;
  reason?: SourceSyncSkipReason;
  durationMs: number;
  result?: T;
}>;

export type HostConcurrencyStats = Readonly<{
  active: number;
  queued: number;
  peak: number;
}>;

export type ScheduledSourceSpec = Readonly<{
  sourceId: string;
  host: string;
  baseIntervalMs: number;
  task: (ctx: SourceSyncRunContext) => Promise<unknown>;
  onResult?: (result: SourceSyncRunResult<unknown>) => void;
  onError?: (error: unknown) => void;
}>;

export type AntiHerdSyncCoordinatorOptions = Readonly<{
  maxConcurrentPerHost?: number;
  idleMultiplier?: number;
  randomFn?: () => number;
  nowMs?: () => number;
  isWindowIdle?: () => boolean;
}>;

export type AntiHerdSyncCoordinator = Readonly<{
  computeNextIntervalMs: (baseMs: number, isIdleOverride?: boolean) => number;
  setIdle: (idle: boolean) => void;
  isIdle: () => boolean;
  getConditionalHeaders: (sourceId: string) => Record<string, string>;
  recordResponseHeaders: (sourceId: string, headers: HeaderBag) => void;
  getCachedValidators: (sourceId: string) => CachedConditionalValidators | undefined;
  clearConditionalHeaders: (sourceId?: string) => void;
  runSourceSync: <T>(
    sourceId: string,
    host: string,
    task: (ctx: SourceSyncRunContext) => Promise<T>
  ) => Promise<SourceSyncRunResult<T>>;
  scheduleSource: (spec: ScheduledSourceSpec) => () => void;
  quiesce: () => Promise<void>;
  resume: () => void;
  isQuiesced: () => boolean;
  getInFlightCount: (host?: string) => number;
  getHostStats: () => Readonly<Record<string, HostConcurrencyStats>>;
  dispose: () => Promise<void>;
}>;

/**
 * Strictly applies ±25% jitter (`baseMs * (0.75 + 0.5 * r)`), with optional
 * idle-window backoff (`idleMultiplier`, default `2x` when window is idle).
 */
export function computeJitteredIntervalMs(
  baseMs: number,
  randomOrOptions?: (() => number) | JitterIntervalOptions,
  extraOptions?: Omit<JitterIntervalOptions, 'randomFn'>
): number {
  if (!Number.isFinite(baseMs) || baseMs <= 0) return 0;

  let randomFn: () => number = Math.random;
  let isIdle = false;
  let idleMultiplier = 2;

  if (typeof randomOrOptions === 'function') {
    randomFn = randomOrOptions;
    if (extraOptions) {
      isIdle = extraOptions.isIdle === true;
      if (extraOptions.idleMultiplier !== undefined) idleMultiplier = extraOptions.idleMultiplier;
    }
  } else if (randomOrOptions) {
    if (randomOrOptions.randomFn) randomFn = randomOrOptions.randomFn;
    isIdle = randomOrOptions.isIdle === true;
    if (randomOrOptions.idleMultiplier !== undefined) idleMultiplier = randomOrOptions.idleMultiplier;
  }

  const rawR = randomFn();
  const clampedR = Number.isFinite(rawR) ? Math.min(1, Math.max(0, rawR)) : 0.5;
  const jitterFactor = 0.75 + 0.5 * clampedR;
  const effectiveMultiplier = isIdle && Number.isFinite(idleMultiplier) && idleMultiplier > 1
    ? idleMultiplier
    : 1;

  return Math.round(baseMs * effectiveMultiplier * jitterFactor);
}

function normalizeHost(host: string): string {
  const cleaned = host.trim().toLowerCase();
  return cleaned || 'default';
}

function readHeaderCaseInsensitive(headers: HeaderBag, target: string): string | undefined {
  if (!headers) return undefined;
  const lowered = target.toLowerCase();
  if (typeof (headers as Headers).get === 'function') {
    const val = (headers as Headers).get(lowered);
    return val && val.trim() ? val.trim() : undefined;
  }
  const record = headers as Readonly<Record<string, string | readonly string[] | undefined>>;
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() !== lowered) continue;
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (Array.isArray(value)) {
      const first = value.find((item) => typeof item === 'string' && item.trim().length > 0);
      if (first) return first.trim();
    }
  }
  return undefined;
}

type HostQueueWaiter = {
  resolve: (acquired: boolean) => void;
};

type ScheduledEntry = {
  spec: ScheduledSourceSpec;
  timer: ReturnType<typeof setTimeout> | null;
  cancelled: boolean;
};

export function createAntiHerdSyncCoordinator(
  options: AntiHerdSyncCoordinatorOptions = {}
): AntiHerdSyncCoordinator {
  const maxConcurrentPerHost = Math.max(1, Math.floor(options.maxConcurrentPerHost ?? 2));
  const defaultIdleMultiplier = options.idleMultiplier !== undefined && options.idleMultiplier > 1
    ? options.idleMultiplier
    : 2;
  const randomFn = options.randomFn ?? Math.random;
  const nowMs = options.nowMs ?? (() => Date.now());

  let idleFlag = false;
  let quiesced = false;

  const validatorsBySource = new Map<string, { etag?: string; lastModified?: string }>();
  const activeSources = new Set<string>();
  const activeByHost = new Map<string, number>();
  const peakByHost = new Map<string, number>();
  const waitersByHost = new Map<string, HostQueueWaiter[]>();
  const inFlightPromises = new Set<Promise<void>>();
  const schedules = new Map<string, ScheduledEntry>();

  const isIdle = (): boolean => {
    if (options.isWindowIdle) return Boolean(options.isWindowIdle()) || idleFlag;
    return idleFlag;
  };

  const computeNextIntervalMs = (baseMs: number, isIdleOverride?: boolean): number =>
    computeJitteredIntervalMs(baseMs, {
      randomFn,
      isIdle: isIdleOverride !== undefined ? isIdleOverride : isIdle(),
      idleMultiplier: defaultIdleMultiplier
    });

  const getConditionalHeaders = (sourceId: string): Record<string, string> => {
    const entry = validatorsBySource.get(sourceId);
    const out: Record<string, string> = {};
    if (entry?.etag) out['If-None-Match'] = entry.etag;
    if (entry?.lastModified) out['If-Modified-Since'] = entry.lastModified;
    return out;
  };

  const recordResponseHeaders = (sourceId: string, headers: HeaderBag): void => {
    const etag = readHeaderCaseInsensitive(headers, 'etag');
    const lastModified = readHeaderCaseInsensitive(headers, 'last-modified');
    if (!etag && !lastModified) return;
    const prev = validatorsBySource.get(sourceId) ?? {};
    validatorsBySource.set(sourceId, {
      ...(prev.etag ? { etag: prev.etag } : {}),
      ...(prev.lastModified ? { lastModified: prev.lastModified } : {}),
      ...(etag ? { etag } : {}),
      ...(lastModified ? { lastModified } : {})
    });
  };

  const getCachedValidators = (sourceId: string): CachedConditionalValidators | undefined => {
    const entry = validatorsBySource.get(sourceId);
    return entry ? Object.freeze({ ...entry }) : undefined;
  };

  const clearConditionalHeaders = (sourceId?: string): void => {
    if (sourceId === undefined) validatorsBySource.clear();
    else validatorsBySource.delete(sourceId);
  };

  const acquireHostSlot = (hostKey: string): Promise<boolean> => {
    if (quiesced) return Promise.resolve(false);
    const active = activeByHost.get(hostKey) ?? 0;
    if (active < maxConcurrentPerHost) {
      const next = active + 1;
      activeByHost.set(hostKey, next);
      peakByHost.set(hostKey, Math.max(peakByHost.get(hostKey) ?? 0, next));
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const queue = waitersByHost.get(hostKey) ?? [];
      queue.push({ resolve });
      waitersByHost.set(hostKey, queue);
    });
  };

  const releaseHostSlot = (hostKey: string): void => {
    const active = activeByHost.get(hostKey) ?? 0;
    const next = Math.max(0, active - 1);
    if (next === 0) activeByHost.delete(hostKey);
    else activeByHost.set(hostKey, next);

    if (quiesced) return;
    const queue = waitersByHost.get(hostKey);
    if (!queue || queue.length === 0) return;

    while (queue.length > 0 && (activeByHost.get(hostKey) ?? 0) < maxConcurrentPerHost) {
      const waiter = queue.shift()!;
      const incremented = (activeByHost.get(hostKey) ?? 0) + 1;
      activeByHost.set(hostKey, incremented);
      peakByHost.set(hostKey, Math.max(peakByHost.get(hostKey) ?? 0, incremented));
      waiter.resolve(true);
    }
    if (queue.length === 0) waitersByHost.delete(hostKey);
  };

  const runSourceSync = async <T>(
    sourceId: string,
    host: string,
    task: (ctx: SourceSyncRunContext) => Promise<T>
  ): Promise<SourceSyncRunResult<T>> => {
    const startedAt = nowMs();
    if (quiesced) {
      return Object.freeze({ skipped: true, reason: 'quiesced', durationMs: 0 });
    }
    if (activeSources.has(sourceId)) {
      return Object.freeze({ skipped: true, reason: 'already-running', durationMs: 0 });
    }

    const hostKey = normalizeHost(host);
    activeSources.add(sourceId);

    let acquired = false;
    try {
      acquired = await acquireHostSlot(hostKey);
      if (!acquired) {
        return Object.freeze({
          skipped: true,
          reason: 'quiesced',
          durationMs: Math.max(0, nowMs() - startedAt)
        });
      }

      const ctx: SourceSyncRunContext = Object.freeze({
        sourceId,
        host: hostKey,
        conditionalHeaders: Object.freeze(getConditionalHeaders(sourceId)),
        recordResponseHeaders: (headers: HeaderBag) => recordResponseHeaders(sourceId, headers)
      });

      const taskPromise = Promise.resolve().then(() => task(ctx));
      const tracked = taskPromise.then(() => undefined, () => undefined);
      inFlightPromises.add(tracked);

      try {
        const result = await taskPromise;
        return Object.freeze({
          skipped: false,
          durationMs: Math.max(0, nowMs() - startedAt),
          result
        });
      } finally {
        inFlightPromises.delete(tracked);
      }
    } finally {
      if (acquired) releaseHostSlot(hostKey);
      activeSources.delete(sourceId);
    }
  };

  const armSchedule = (entry: ScheduledEntry): void => {
    if (entry.cancelled || quiesced) return;
    if (entry.timer) clearTimeout(entry.timer);
    const delayMs = Math.max(10, computeNextIntervalMs(entry.spec.baseIntervalMs));
    entry.timer = setTimeout(() => {
      entry.timer = null;
      if (entry.cancelled || quiesced) return;
      runSourceSync(entry.spec.sourceId, entry.spec.host, entry.spec.task)
        .then((res) => {
          entry.spec.onResult?.(res);
        })
        .catch((err) => {
          entry.spec.onError?.(err);
        })
        .finally(() => {
          if (!entry.cancelled && !quiesced) armSchedule(entry);
        });
    }, delayMs);
    entry.timer.unref?.();
  };

  const scheduleSource = (spec: ScheduledSourceSpec): (() => void) => {
    const existing = schedules.get(spec.sourceId);
    if (existing) {
      existing.cancelled = true;
      if (existing.timer) clearTimeout(existing.timer);
      schedules.delete(spec.sourceId);
    }
    const entry: ScheduledEntry = { spec, timer: null, cancelled: false };
    schedules.set(spec.sourceId, entry);
    if (!quiesced) armSchedule(entry);
    return () => {
      entry.cancelled = true;
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      if (schedules.get(spec.sourceId) === entry) schedules.delete(spec.sourceId);
    };
  };

  const quiesce = async (): Promise<void> => {
    quiesced = true;
    for (const entry of schedules.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
    }
    for (const [, queue] of waitersByHost) {
      while (queue.length > 0) {
        queue.shift()!.resolve(false);
      }
    }
    waitersByHost.clear();

    while (inFlightPromises.size > 0) {
      await Promise.allSettled([...inFlightPromises]);
    }
  };

  const resume = (): void => {
    if (!quiesced) return;
    quiesced = false;
    for (const entry of schedules.values()) {
      if (!entry.cancelled && !entry.timer) armSchedule(entry);
    }
  };

  const getInFlightCount = (host?: string): number => {
    if (host !== undefined) return activeByHost.get(normalizeHost(host)) ?? 0;
    let total = 0;
    for (const count of activeByHost.values()) total += count;
    return total;
  };

  const getHostStats = (): Readonly<Record<string, HostConcurrencyStats>> => {
    const hosts = new Set<string>([
      ...activeByHost.keys(),
      ...peakByHost.keys(),
      ...waitersByHost.keys()
    ]);
    const stats: Record<string, HostConcurrencyStats> = {};
    for (const host of hosts) {
      stats[host] = Object.freeze({
        active: activeByHost.get(host) ?? 0,
        queued: waitersByHost.get(host)?.length ?? 0,
        peak: peakByHost.get(host) ?? 0
      });
    }
    return Object.freeze(stats);
  };

  const dispose = async (): Promise<void> => {
    for (const entry of schedules.values()) {
      entry.cancelled = true;
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
    }
    schedules.clear();
    await quiesce();
  };

  return Object.freeze({
    computeNextIntervalMs,
    setIdle: (idle: boolean) => { idleFlag = Boolean(idle); },
    isIdle,
    getConditionalHeaders,
    recordResponseHeaders,
    getCachedValidators,
    clearConditionalHeaders,
    runSourceSync,
    scheduleSource,
    quiesce,
    resume,
    isQuiesced: () => quiesced,
    getInFlightCount,
    getHostStats,
    dispose
  });
}
