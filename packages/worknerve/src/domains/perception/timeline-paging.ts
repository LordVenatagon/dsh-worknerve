import type {
  ContextCoverage,
  ContextLimitation,
  TimelineLifecycle,
  TimelinePage,
  TimelinePageLimitation,
  TimelineRequirementView,
  ViewRequest,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';

// Bounded local safety limits for the synthetic timeline list continuation
// (#68b). These are internal bounds, not P2/product SLAs. With default
// pageSize 50 and default maxItems 500 a single lifecycle chain reaches 500
// authorized rows (maxTotalItems 1000 is the hard per-chain bound), so the
// 498 active / 500 completed synthetic world is fully reachable without
// changing the #62 requirements.read limits (50 total items, rq1. tokens).
export const TIMELINE_CONTINUATION_LIMITS = Object.freeze({
  defaultPageSize: 50,
  maxPageSize: 100,
  defaultMaxItems: 500,
  maxTotalItems: 1000,
  ttlMs: 60_000,
  maxTokens: 64
});

export type TimelineContinuationPurpose = 'workbench.timeline.read';

export interface TimelinePagingPolicy {
  // Coarse current authorization for the bound subject/scope. Absence keeps
  // legacy injected sources working; trusted managed/injected assemblies
  // supply it so completed empty chains also fail closed on revocation.
  authorize?(): boolean;
  mayRead(id: string): boolean;
  // Trusted authorization generation fence. Missing/invalid/change handling is
  // identical to #62: paging fails closed without a valid revision.
  revision(): string | number | undefined;
}

export interface TimelinePagingBinding {
  readonly subject: string;
  readonly scope: string | null;
  readonly destination: string | null;
  readonly purpose: TimelineContinuationPurpose;
}

export interface TimelinePagingControl {
  live(): boolean;
  cancelled(): boolean;
}

export interface TimelinePagerOptions {
  readonly now?: () => number;
  readonly generateToken?: () => string;
  // Notified synchronously when this pager latches a permanent authorization
  // fence (revocation/observed permission loss). The owning handle uses it to
  // fence its whole-handle legacy timeline list/detail paths as well (#104 F1).
  readonly onFence?: () => void;
}

export type TimelineBaseline = Readonly<{
  status: 'ok';
  scope: TimelineLifecycle;
  businessTimeZone: string;
  items: readonly TimelineRequirementView[];
  coverage: ContextCoverage;
  limitations: readonly ContextLimitation[];
  version: string;
}>;

export type TimelineBaselineResult =
  | TimelineBaseline
  | Readonly<{ status: 'unavailable' | 'cancelled' | 'unsupported' }>;

export type TimelineBaselineProvider = (lifecycle: TimelineLifecycle) => TimelineBaselineResult;

export interface TimelinePager {
  query(request: ViewRequest, control: TimelinePagingControl): WorkbenchTimelineResult;
  close(): void;
}

type NormalizedQuery = Readonly<{
  lifecycle: TimelineLifecycle;
  pageSize: number;
  maxItems: number;
  continuation?: string;
}>;

type Chain = {
  readonly fingerprint: string;
  readonly query: NormalizedQuery;
  readonly binding: TimelinePagingBinding;
  readonly authRevision: string | number;
  readonly baseline: TimelineBaseline;
  deliveredCount: number;
};

type Outcome = Readonly<{ result: WorkbenchTimelineResult }>;
type TokenEntry = {
  readonly token: string;
  readonly chain: Chain;
  readonly startIndex: number;
  readonly remainingBudget: number;
  readonly issuedAt: number;
  readonly expiresAt: number;
  consumed: boolean;
  outcome?: Outcome;
};

const unavailable: WorkbenchTimelineResult = Object.freeze({ status: 'unavailable' });
const cursorInvalid: WorkbenchTimelineResult = Object.freeze({ status: 'cursor-invalid' });
const invalidRequest: WorkbenchTimelineResult = Object.freeze({ status: 'invalid-request' });
const cancelled: WorkbenchTimelineResult = Object.freeze({ status: 'cancelled' });
const noPageLimitations: readonly TimelinePageLimitation[] = Object.freeze([]);
const budgetExhausted: readonly TimelinePageLimitation[] = Object.freeze(['budget-exhausted']);
const pagedRequestKeys = new Set(['capability', 'lifecycle', 'pageSize', 'maxItems', 'continuation']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function own(object: object, key: string): unknown {
  return Object.hasOwn(object, key) ? (object as Record<string, unknown>)[key] : undefined;
}

function readRevision(policy: TimelinePagingPolicy): string | number | undefined {
  try {
    const value = policy.revision();
    if ((typeof value === 'string' && value.length > 0) ||
        (typeof value === 'number' && Number.isFinite(value))) return value;
  } catch { /* Missing or throwing fences fail closed. */ }
  return undefined;
}

function readNow(clock: () => number): number | undefined {
  try {
    const value = clock();
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function isSafePositiveInteger(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;
}

function normalizePagedRequest(request: ViewRequest): NormalizedQuery | undefined {
  if (!isPlainObject(request)) return undefined;
  const raw = request as Record<string, unknown>;
  for (const key of Object.keys(raw)) if (!pagedRequestKeys.has(key)) return undefined;
  if (own(raw, 'capability') !== 'workbench.timeline.read') return undefined;
  const rawLifecycle = own(raw, 'lifecycle');
  let lifecycle: TimelineLifecycle;
  if (rawLifecycle === undefined || rawLifecycle === 'active') lifecycle = 'active';
  else if (rawLifecycle === 'completed') lifecycle = 'completed';
  else return undefined;
  const rawPageSize = own(raw, 'pageSize');
  let pageSize: number;
  if (rawPageSize === undefined) pageSize = TIMELINE_CONTINUATION_LIMITS.defaultPageSize;
  else if (isSafePositiveInteger(rawPageSize, TIMELINE_CONTINUATION_LIMITS.maxPageSize)) pageSize = rawPageSize;
  else return undefined;
  const rawMaxItems = own(raw, 'maxItems');
  let maxItems: number;
  if (rawMaxItems === undefined) maxItems = TIMELINE_CONTINUATION_LIMITS.defaultMaxItems;
  else if (isSafePositiveInteger(rawMaxItems, TIMELINE_CONTINUATION_LIMITS.maxTotalItems)) maxItems = rawMaxItems;
  else return undefined;
  const rawContinuation = own(raw, 'continuation');
  let continuation: string | undefined;
  if (rawContinuation !== undefined) {
    if (typeof rawContinuation !== 'string' || rawContinuation.length === 0 || rawContinuation.length > 128) {
      return undefined;
    }
    continuation = rawContinuation;
  }
  return Object.freeze({
    lifecycle, pageSize, maxItems,
    ...(continuation === undefined ? {} : { continuation })
  });
}

function fingerprint(query: NormalizedQuery): string {
  return JSON.stringify([
    'workbench.timeline.read', 'timeline-paging/v1',
    query.lifecycle, query.pageSize, query.maxItems
  ]);
}

function sameBinding(left: TimelinePagingBinding, right: TimelinePagingBinding): boolean {
  return left.subject === right.subject && left.scope === right.scope &&
    left.destination === right.destination && left.purpose === right.purpose;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

// Deterministic serialization over the complete authorized projection for the
// full-baseline comparison (not just the current/delivered page).
function stableText(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableText).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + stableText(record[key])).join(',') + '}';
}

function sameBaseline(chain: Chain, current: TimelineBaseline): boolean {
  const baseline = chain.baseline;
  if (current.scope !== baseline.scope || current.businessTimeZone !== baseline.businessTimeZone ||
      current.coverage !== baseline.coverage || current.version !== baseline.version ||
      baseline.limitations.length !== current.limitations.length ||
      baseline.items.length !== current.items.length) return false;
  for (let index = 0; index < baseline.limitations.length; index += 1) {
    if (baseline.limitations[index] !== current.limitations[index]) return false;
  }
  // Full authorized baseline comparison: every item, not merely the delivered
  // page. A visible change beyond the current page still invalidates the old
  // chain; hidden/unauthorized changes never reach this projection.
  for (let index = 0; index < baseline.items.length; index += 1) {
    if (stableText(baseline.items[index]) !== stableText(current.items[index])) return false;
  }
  return true;
}

export function isTimelinePagedRequest(request: ViewRequest): boolean {
  if (!request || typeof request !== 'object') return false;
  return ['pageSize', 'maxItems', 'continuation', 'filter', 'sort'].some(key => own(request, key) !== undefined);
}

export function createTimelinePager(
  provider: TimelineBaselineProvider,
  policy: TimelinePagingPolicy,
  binding: TimelinePagingBinding,
  options: TimelinePagerOptions = {}
): TimelinePager {
  const clock = options.now ?? (() => Date.now());
  const generateToken = options.generateToken ?? (() => 'tlp1.' + globalThis.crypto.randomUUID());
  const bound: TimelinePagingBinding = Object.freeze({
    subject: binding.subject,
    scope: binding.scope,
    destination: binding.destination,
    purpose: binding.purpose
  });
  const bindingValid = typeof bound.subject === 'string' && bound.subject.length > 0 &&
    (bound.scope === null || typeof bound.scope === 'string') &&
    (bound.destination === null || typeof bound.destination === 'string') &&
    bound.purpose === 'workbench.timeline.read';
  const tokens = new Map<string, TokenEntry>();
  let fenced = !bindingValid;

  function latch(): WorkbenchTimelineResult {
    fenced = true;
    tokens.clear();
    try { options.onFence?.(); } catch { /* Callback must not mask the latch. */ }
    return unavailable;
  }

  function invalidateChain(chain: Chain) {
    for (const [token, entry] of tokens) {
      if (entry.chain === chain) tokens.delete(token);
    }
  }

  function invalidateStale(currentRevision: string | number) {
    for (const [token, entry] of tokens) {
      if (entry.chain.authRevision !== currentRevision) tokens.delete(token);
    }
  }

  function prune(now: number) {
    for (const [token, entry] of tokens) {
      if (now < entry.issuedAt || now >= entry.expiresAt) tokens.delete(token);
    }
  }

  function mint(): string {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const raw = generateToken();
      if (typeof raw === 'string' && raw.length > 0 && raw.length <= 128 && !tokens.has(raw)) return raw;
    }
    throw new Error('Timeline continuation token unavailable');
  }

  function remember(entry: TokenEntry, protect?: TokenEntry) {
    while (tokens.size >= TIMELINE_CONTINUATION_LIMITS.maxTokens) {
      let victim: string | undefined;
      for (const key of tokens.keys()) {
        if (protect && tokens.get(key) === protect) continue;
        victim = key;
        break;
      }
      if (victim === undefined) break;
      tokens.delete(victim);
    }
    tokens.set(entry.token, entry);
  }

  function safeAuthorize(): boolean {
    if (typeof policy.authorize !== 'function') return true;
    try {
      return policy.authorize() === true;
    } catch {
      return false;
    }
  }

  function readable(ids: readonly string[]): boolean {
    try {
      return ids.every(id => policy.mayRead(id) === true);
    } catch {
      return false;
    }
  }

  function revisionMatches(chain: Chain): boolean {
    const value = readRevision(policy);
    return value !== undefined && value === chain.authRevision;
  }

  // Final delivery fence: coarse authorization, delivered ids, trusted
  // authorization revision and liveness bracket every page and every replay.
  function fenceDelivery(
    chain: Chain,
    previous: readonly string[],
    page: readonly string[],
    control: TimelinePagingControl
  ): 'ok' | 'cancelled' | 'inactive' | 'failed' {
    try {
      if (control.cancelled()) return 'cancelled';
      if (!control.live()) return 'inactive';
      if (!safeAuthorize() || !readable(previous)) return 'failed';
      if (!revisionMatches(chain)) return 'failed';
      if (!safeAuthorize() || !readable(page)) return 'failed';
      if (!revisionMatches(chain)) return 'failed';
      if (!safeAuthorize() || !readable(previous) || !readable(page) || !revisionMatches(chain)) return 'failed';
      if (control.cancelled()) return 'cancelled';
      if (!control.live()) return 'inactive';
      return 'ok';
    } catch {
      return 'failed';
    }
  }

  function readAuthorizedBaseline(lifecycle: TimelineLifecycle):
    | Readonly<{ baseline: TimelineBaseline }>
    | Readonly<{ status: 'unavailable' | 'cancelled' }> {
    let raw: TimelineBaselineResult;
    try {
      raw = provider(lifecycle);
    } catch {
      return { status: 'unavailable' };
    }
    if (!raw || raw.status !== 'ok') {
      return { status: raw && raw.status === 'cancelled' ? 'cancelled' : 'unavailable' };
    }
    if (raw.scope !== lifecycle || !Array.isArray(raw.items)) return { status: 'unavailable' };
    if (typeof raw.version !== 'string' || raw.version.length === 0 ||
        typeof raw.businessTimeZone !== 'string' || raw.businessTimeZone.length === 0) {
      return { status: 'unavailable' };
    }
    const baseline: TimelineBaseline = deepFreeze({
      status: 'ok' as const,
      scope: raw.scope,
      businessTimeZone: raw.businessTimeZone,
      items: raw.items.map(item => deepFreeze(item)),
      coverage: raw.coverage,
      limitations: Object.freeze([...raw.limitations]),
      version: raw.version
    });
    // Baseline items are already canonically ordered by projectRequirementTimeline;
    // validate that ordering so the chain cannot depend on caller ordering.
    for (let index = 1; index < baseline.items.length; index += 1) {
      if (!(baseline.items[index - 1].id < baseline.items[index].id)) return { status: 'unavailable' };
    }
    return { baseline };
  }

  function buildResult(
    chain: Chain,
    pageItems: readonly TimelineRequirementView[],
    remainingBudget: number,
    hasMore: boolean,
    continuationToken?: string
  ): WorkbenchTimelineResult {
    const page: TimelinePage = Object.freeze({
      hasMore,
      remainingBudget,
      ...(continuationToken === undefined ? {} : { continuation: continuationToken }),
      limitations: hasMore && remainingBudget === 0 ? budgetExhausted : noPageLimitations
    });
    return deepFreeze({
      status: 'ok' as const,
      scope: chain.baseline.scope,
      businessTimeZone: chain.baseline.businessTimeZone,
      items: Object.freeze([...pageItems]),
      coverage: chain.baseline.coverage,
      limitations: chain.baseline.limitations,
      version: chain.baseline.version,
      page
    });
  }

  function firstPage(
    query: NormalizedQuery,
    print: string,
    now: number,
    control: TimelinePagingControl
  ): WorkbenchTimelineResult {
    const initialRevision = readRevision(policy);
    if (initialRevision === undefined) return latch();
    if (!safeAuthorize()) return latch();
    if (control.cancelled()) return cancelled;
    if (!control.live()) return unavailable;
    const baselineRead = readAuthorizedBaseline(query.lifecycle);
    if ('status' in baselineRead) {
      if (!safeAuthorize()) return latch();
      return baselineRead.status === 'cancelled' ? cancelled : unavailable;
    }
    const baseline = baselineRead.baseline;
    const chain: Chain = {
      fingerprint: print,
      query,
      binding: bound,
      authRevision: initialRevision,
      baseline,
      deliveredCount: 0
    };
    const total = baseline.items.length;
    const take = Math.min(query.pageSize, query.maxItems, total);
    const pageItems = baseline.items.slice(0, take);
    const remaining = query.maxItems - take;
    const hasMore = total > take;
    const fence = fenceDelivery(chain, [], pageItems.map(item => item.id), control);
    if (fence === 'cancelled') return cancelled;
    if (fence === 'inactive') return unavailable;
    if (fence === 'failed') return latch();

    let successorToken: string | undefined;
    let successor: TokenEntry | undefined;
    if (hasMore && remaining > 0 && take > 0) {
      const expiresAt = now + TIMELINE_CONTINUATION_LIMITS.ttlMs;
      if (!Number.isFinite(expiresAt)) return unavailable;
      successorToken = mint();
      successor = {
        token: successorToken,
        chain,
        startIndex: take,
        remainingBudget: remaining,
        issuedAt: now,
        expiresAt,
        consumed: false
      };
    }
    chain.deliveredCount = take;
    const result = buildResult(chain, pageItems, remaining, hasMore, successorToken);
    if (successor) remember(successor);
    return result;
  }

  function continuePage(
    query: NormalizedQuery,
    print: string,
    token: string,
    now: number,
    control: TimelinePagingControl
  ): WorkbenchTimelineResult {
    const entryRevision = readRevision(policy);
    if (entryRevision === undefined) return latch();
    prune(now);
    const entry = tokens.get(token);
    if (!entry) return cursorInvalid;
    if (now < entry.issuedAt || now >= entry.expiresAt) {
      tokens.delete(token);
      return cursorInvalid;
    }
    const chain = entry.chain;
    if (!sameBinding(chain.binding, bound) || chain.fingerprint !== print) return cursorInvalid;
    const previous = chain.baseline.items.slice(0, chain.deliveredCount).map(item => item.id);
    if (entryRevision !== chain.authRevision) {
      if (!safeAuthorize() || !readable(previous)) return latch();
      invalidateStale(entryRevision);
      return cursorInvalid;
    }
    if (!safeAuthorize() || !readable(previous)) return latch();
    if (control.cancelled()) return cancelled;
    if (!control.live()) return unavailable;

    const baselineRead = readAuthorizedBaseline(query.lifecycle);
    if ('status' in baselineRead) {
      if (!safeAuthorize() || !readable(previous)) return latch();
      invalidateChain(chain);
      return baselineRead.status === 'cancelled' ? cancelled : unavailable;
    }
    if (!sameBaseline(chain, baselineRead.baseline)) {
      invalidateChain(chain);
      return cursorInvalid;
    }

    if (entry.consumed) {
      const fence = fenceDelivery(chain, previous, [], control);
      if (fence === 'cancelled') return cancelled;
      if (fence === 'inactive') return unavailable;
      if (fence === 'failed') return latch();
      if (!entry.outcome) return latch();
      return entry.outcome.result;
    }

    const total = chain.baseline.items.length;
    const start = entry.startIndex;
    const available = Math.max(0, total - start);
    const take = Math.min(query.pageSize, entry.remainingBudget, available);
    const pageItems = chain.baseline.items.slice(start, start + take);
    const newRemaining = entry.remainingBudget - take;
    const deliveredAfter = start + take;
    const hasMore = total > deliveredAfter;
    const fence = fenceDelivery(chain, previous, pageItems.map(item => item.id), control);
    if (fence === 'cancelled') return cancelled;
    if (fence === 'inactive') return unavailable;
    if (fence === 'failed') return latch();

    let successorToken: string | undefined;
    let successor: TokenEntry | undefined;
    if (hasMore && newRemaining > 0) {
      if (take <= 0) return latch();
      const expiresAt = now + TIMELINE_CONTINUATION_LIMITS.ttlMs;
      if (!Number.isFinite(expiresAt)) return unavailable;
      successorToken = mint();
      successor = {
        token: successorToken,
        chain,
        startIndex: deliveredAfter,
        remainingBudget: newRemaining,
        issuedAt: now,
        expiresAt,
        consumed: false
      };
    }
    const result = buildResult(chain, pageItems, newRemaining, hasMore, successorToken);

    // Single synchronous commit: the presented token transitions to consumed
    // exactly once and at most one successor is registered for it. Concurrent
    // or repeated presentations return the same frozen page/successor without
    // spending budget again or forking a chain.
    entry.consumed = true;
    entry.outcome = Object.freeze({ result });
    chain.deliveredCount = deliveredAfter;
    if (successor) remember(successor, entry);
    return result;
  }

  return {
    query(request, control) {
      if (fenced) return unavailable;
      const normalized = normalizePagedRequest(request);
      if (!normalized) return invalidRequest;
      const now = readNow(clock);
      if (now === undefined) {
        tokens.clear();
        return unavailable;
      }
      const print = fingerprint(normalized);
      return normalized.continuation === undefined
        ? firstPage(normalized, print, now, control)
        : continuePage(normalized, print, normalized.continuation, now, control);
    },
    close() {
      fenced = true;
      tokens.clear();
    }
  };
}
