import type {
  RequirementPage,
  RequirementPageLimitation,
  RequirementView,
  ViewRequest,
  ViewResult
} from '@worknerve/contracts/view';
import type { RequirementSource } from './index.ts';

// Synthetic safety bounds, not performance SLAs. Every page chain carries its
// own total item budget and TTL; the registry is bounded per view handle.
export const REQUIREMENT_CONTINUATION_LIMITS = Object.freeze({
  maxPageSize: 10,
  defaultPageSize: 10,
  maxTotalItems: 50,
  defaultMaxItems: 20,
  maxTitleContainsLength: 80,
  ttlMs: 60_000,
  maxTokens: 64
});

export interface RequirementReadPolicy {
  mayRead(id: string): boolean;
  // Trusted authorization fence. Every continuation requires a valid value and
  // fails closed when it is missing or changes outside a compatible recheck.
  revision(): string | number | undefined;
}

export interface RequirementReadBinding {
  readonly subject: string;
  readonly scope: string | null;
  readonly destination: string | null;
  readonly purpose: 'requirements.read';
}

export interface RequirementQueryControl {
  live(): boolean;
  cancelled(): boolean;
}

export interface RequirementPagerOptions {
  readonly now?: () => number;
  readonly generateToken?: () => string;
}

export interface RequirementPager {
  query(request: ViewRequest, control: RequirementQueryControl): ViewResult;
  close(): void;
}

type Row = Readonly<{ id: string; title: string; plannedDate: string }>;
type NormalizedSort = Readonly<{
  field: 'id' | 'title' | 'plannedDate';
  direction: 'asc' | 'desc';
}>;
type NormalizedFilter = Readonly<{
  plannedDateFrom: string | null;
  plannedDateTo: string | null;
  titleContains: string | null;
}>;
type NormalizedQuery = Readonly<{
  pageSize: number;
  maxItems: number;
  filter: NormalizedFilter;
  sort: NormalizedSort;
}>;
type RowKey = Readonly<{ sortValue: string; id: string }>;
type Projection = Readonly<{ rows: readonly Row[]; coverage: 'complete' | 'unknown' }>;
type Chain = {
  readonly fingerprint: string;
  readonly query: NormalizedQuery;
  readonly binding: RequirementReadBinding;
  readonly authRevision: string | number;
  readonly rows: readonly Row[];
  readonly coverage: 'complete' | 'unknown';
  deliveredCount: number;
};
type Outcome = Readonly<{ result: ViewResult }>;
type TokenEntry = {
  readonly token: string;
  readonly chain: Chain;
  readonly afterKey: RowKey | null;
  readonly remainingBudget: number;
  readonly issuedAt: number;
  readonly expiresAt: number;
  consumed: boolean;
  outcome?: Outcome;
};

const unavailable: ViewResult = Object.freeze({ status: 'unavailable' });
const cursorInvalid: ViewResult = Object.freeze({ status: 'cursor-invalid' });
const invalidRequest: ViewResult = Object.freeze({ status: 'invalid-request' });
const cancelled: ViewResult = Object.freeze({ status: 'cancelled' });
const budgetExhausted: readonly RequirementPageLimitation[] = Object.freeze(['budget-exhausted']);
const noLimitations: readonly RequirementPageLimitation[] = Object.freeze([]);
const requestKeys = new Set(['capability', 'requirementId', 'pageSize', 'maxItems', 'filter', 'sort', 'continuation']);
const filterKeys = new Set(['plannedDateFrom', 'plannedDateTo', 'titleContains']);
const sortKeys = new Set(['field', 'direction']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function own(object: object, key: string): unknown {
  return Object.hasOwn(object, key) ? (object as Record<string, unknown>)[key] : undefined;
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareRows(left: Row, right: Row, sort: NormalizedSort): number {
  let primary = sort.field === 'id'
    ? compareText(left.id, right.id)
    : sort.field === 'title'
      ? compareText(left.title, right.title)
      : compareText(left.plannedDate, right.plannedDate);
  if (sort.direction === 'desc') primary = -primary;
  if (primary !== 0) return primary;
  // Canonical tie-break is always the requirement id in ascending code-unit order.
  return compareText(left.id, right.id);
}

function sortValue(row: Row, sort: NormalizedSort): string {
  return sort.field === 'id' ? row.id : sort.field === 'title' ? row.title : row.plannedDate;
}

function compareRowToKey(row: Row, sort: NormalizedSort, key: RowKey): number {
  let primary = compareText(sortValue(row, sort), key.sortValue);
  if (sort.direction === 'desc') primary = -primary;
  if (primary !== 0) return primary;
  return compareText(row.id, key.id);
}

function keyOf(row: Row, sort: NormalizedSort): RowKey {
  return Object.freeze({ sortValue: sortValue(row, sort), id: row.id });
}

function matchesFilter(row: Row, filter: NormalizedFilter): boolean {
  if (filter.plannedDateFrom !== null && row.plannedDate < filter.plannedDateFrom) return false;
  if (filter.plannedDateTo !== null && row.plannedDate > filter.plannedDateTo) return false;
  if (filter.titleContains !== null && !row.title.includes(filter.titleContains)) return false;
  return true;
}

function normalizeRequest(request: ViewRequest):
  | Readonly<{ query: NormalizedQuery; continuation: string | undefined }>
  | undefined {
  if (!isPlainObject(request)) return undefined;
  const raw = request as Record<string, unknown>;
  for (const key of Object.keys(raw)) if (!requestKeys.has(key)) return undefined;
  if (own(raw, 'requirementId') !== undefined) return undefined;

  const rawPageSize = own(raw, 'pageSize');
  let pageSize: number;
  if (rawPageSize === undefined) {
    pageSize = REQUIREMENT_CONTINUATION_LIMITS.defaultPageSize;
  } else if (typeof rawPageSize === 'number' && Number.isSafeInteger(rawPageSize) &&
      rawPageSize >= 1 && rawPageSize <= REQUIREMENT_CONTINUATION_LIMITS.maxPageSize) {
    pageSize = rawPageSize;
  } else {
    return undefined;
  }

  const rawMaxItems = own(raw, 'maxItems');
  let maxItems: number;
  if (rawMaxItems === undefined) {
    maxItems = REQUIREMENT_CONTINUATION_LIMITS.defaultMaxItems;
  } else if (typeof rawMaxItems === 'number' && Number.isSafeInteger(rawMaxItems) &&
      rawMaxItems >= 1 && rawMaxItems <= REQUIREMENT_CONTINUATION_LIMITS.maxTotalItems) {
    maxItems = rawMaxItems;
  } else {
    return undefined;
  }

  let plannedDateFrom: string | null = null;
  let plannedDateTo: string | null = null;
  let titleContains: string | null = null;
  const rawFilter = own(raw, 'filter');
  if (rawFilter !== undefined) {
    if (!isPlainObject(rawFilter)) return undefined;
    for (const key of Object.keys(rawFilter)) if (!filterKeys.has(key)) return undefined;
    const from = own(rawFilter, 'plannedDateFrom');
    const to = own(rawFilter, 'plannedDateTo');
    const title = own(rawFilter, 'titleContains');
    if (from !== undefined) {
      if (!isDate(from)) return undefined;
      plannedDateFrom = from;
    }
    if (to !== undefined) {
      if (!isDate(to)) return undefined;
      plannedDateTo = to;
    }
    if (plannedDateFrom !== null && plannedDateTo !== null && plannedDateFrom > plannedDateTo) return undefined;
    if (title !== undefined) {
      if (typeof title !== 'string' || title.length === 0 ||
          title.length > REQUIREMENT_CONTINUATION_LIMITS.maxTitleContainsLength) return undefined;
      titleContains = title;
    }
  }

  let sort: NormalizedSort = Object.freeze({ field: 'id', direction: 'asc' });
  const rawSort = own(raw, 'sort');
  if (rawSort !== undefined) {
    if (!isPlainObject(rawSort)) return undefined;
    for (const key of Object.keys(rawSort)) if (!sortKeys.has(key)) return undefined;
    const field = own(rawSort, 'field');
    if (field !== 'id' && field !== 'title' && field !== 'plannedDate') return undefined;
    const rawDirection = own(rawSort, 'direction');
    let direction: 'asc' | 'desc' = 'asc';
    if (rawDirection !== undefined) {
      if (rawDirection !== 'asc' && rawDirection !== 'desc') return undefined;
      direction = rawDirection;
    }
    sort = Object.freeze({ field, direction });
  }

  const rawContinuation = own(raw, 'continuation');
  let continuation: string | undefined;
  if (rawContinuation !== undefined) {
    if (typeof rawContinuation !== 'string' || rawContinuation.length === 0 || rawContinuation.length > 128) {
      return undefined;
    }
    continuation = rawContinuation;
  }

  return {
    query: Object.freeze({
      pageSize,
      maxItems,
      filter: Object.freeze({ plannedDateFrom, plannedDateTo, titleContains }),
      sort
    }),
    continuation
  };
}

function fingerprint(query: NormalizedQuery): string {
  return JSON.stringify([
    'requirements.read', 1,
    query.filter.plannedDateFrom, query.filter.plannedDateTo, query.filter.titleContains,
    query.sort.field, query.sort.direction, query.pageSize, query.maxItems
  ]);
}

function readRevision(policy: RequirementReadPolicy): string | number | undefined {
  try {
    const value = policy.revision();
    if ((typeof value === 'string' && value.length > 0) || (typeof value === 'number' && Number.isFinite(value))) {
      return value;
    }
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

function computeCurrent(
  source: RequirementSource,
  policy: RequirementReadPolicy,
  query: NormalizedQuery
): Projection | Readonly<{ status: 'unavailable' }> {
  const selection = source.listIds();
  if ('status' in selection || !Array.isArray(selection.ids)) return { status: 'unavailable' };
  let coverage: 'complete' | 'unknown' = selection.coverage === 'complete' ? 'complete' : 'unknown';
  const rows: Row[] = [];
  for (const id of new Set(selection.ids)) {
    if (typeof id !== 'string' || id.length === 0) {
      coverage = 'unknown';
      continue;
    }
    if (!policy.mayRead(id)) continue;
    const record = source.find(id);
    if (record?.id !== id) {
      coverage = 'unknown';
      continue;
    }
    // Only the public projected fields are inspected or retained. Hidden
    // attributes never participate in filtering, sorting, counting or budgets.
    const { title, plannedDate } = record;
    if (typeof title !== 'string' || typeof plannedDate !== 'string') {
      coverage = 'unknown';
      continue;
    }
    const row: Row = { id, title, plannedDate };
    if (matchesFilter(row, query.filter)) rows.push(row);
  }
  rows.sort((left, right) => compareRows(left, right, query.sort));
  return { rows: Object.freeze(rows), coverage };
}

function sameBaseline(chain: Chain, current: Projection): boolean {
  if (current.coverage !== chain.coverage || current.rows.length !== chain.rows.length) return false;
  for (let index = 0; index < chain.rows.length; index += 1) {
    const baseline = chain.rows[index];
    const candidate = current.rows[index];
    if (baseline.id !== candidate.id || baseline.title !== candidate.title ||
        baseline.plannedDate !== candidate.plannedDate) return false;
  }
  return true;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function sameBinding(left: RequirementReadBinding, right: RequirementReadBinding): boolean {
  return left.subject === right.subject && left.scope === right.scope &&
    left.destination === right.destination && left.purpose === right.purpose;
}

export function isPaginatedRequirementRequest(request: ViewRequest): boolean {
  if (!request || typeof request !== 'object') return false;
  return ['pageSize', 'maxItems', 'filter', 'sort', 'continuation'].some(key =>
    own(request, key) !== undefined);
}

// Legacy unpaginated clients may carry unrelated fields (older tests pass a
// self-asserted subject), but they may never supply their own position or
// remaining budget. Paged requests reject every unknown field in normalizeRequest.
const forbiddenClientFields = new Set([
  'offset', 'skip', 'remainingBudget', 'remaining', 'budget',
  'afterKey', 'lastSortKey', 'sortKey', 'position', 'cursor'
]);

export function hasForbiddenRequirementSelector(request: ViewRequest): boolean {
  if (!request || typeof request !== 'object') return false;
  return [...forbiddenClientFields].some(key => Object.hasOwn(request, key) && own(request, key) !== undefined);
}

export function createRequirementPager(
  source: RequirementSource,
  policy: RequirementReadPolicy,
  binding: RequirementReadBinding,
  options: RequirementPagerOptions = {}
): RequirementPager {
  const clock = options.now ?? (() => Date.now());
  const generateToken = options.generateToken ?? (() => 'rq1.' + globalThis.crypto.randomUUID());
  const bound: RequirementReadBinding = Object.freeze({
    subject: binding.subject,
    scope: binding.scope,
    destination: binding.destination,
    purpose: binding.purpose
  });
  const bindingValid = typeof bound.subject === 'string' && bound.subject.length > 0 &&
    (bound.scope === null || typeof bound.scope === 'string') &&
    (bound.destination === null || typeof bound.destination === 'string') &&
    bound.purpose === 'requirements.read';
  const tokens = new Map<string, TokenEntry>();
  // A handle that observes loss of control over delivered data stays fenced;
  // re-grant or re-connect never revives its tokens. Fresh handles are required.
  let fenced = !bindingValid;

  function latch(): ViewResult {
    fenced = true;
    tokens.clear();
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
    throw new Error('Continuation token unavailable');
  }

  function remember(entry: TokenEntry, protect?: TokenEntry) {
    while (tokens.size >= REQUIREMENT_CONTINUATION_LIMITS.maxTokens) {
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

  function deliveredIds(chain: Chain): string[] {
    return chain.rows.slice(0, chain.deliveredCount).map(row => row.id);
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

  // Final delivery fence: current coarse/resource permission, trusted fence
  // revision and liveness bracket every page and every replayed page.
  function fenceDelivery(
    chain: Chain,
    previous: readonly string[],
    page: readonly Row[],
    control: RequirementQueryControl
  ): 'ok' | 'cancelled' | 'inactive' | 'failed' {
    try {
      if (control.cancelled()) return 'cancelled';
      if (!control.live()) return 'inactive';
      const ids = page.map(row => row.id);
      if (!readable(previous)) return 'failed';
      if (!revisionMatches(chain)) return 'failed';
      if (!readable(ids)) return 'failed';
      if (!revisionMatches(chain)) return 'failed';
      if (!readable(previous)) return 'failed';
      if (!readable(ids)) return 'failed';
      if (!revisionMatches(chain)) return 'failed';
      if (control.cancelled()) return 'cancelled';
      if (!control.live()) return 'inactive';
      return 'ok';
    } catch {
      return 'failed';
    }
  }

  function firstPage(
    query: NormalizedQuery,
    print: string,
    now: number,
    control: RequirementQueryControl
  ): ViewResult {
    const initialRevision = readRevision(policy);
    // A bounded continuation contract needs a trusted authorization fence and
    // expiry clock; without them no data is read or delivered.
    if (initialRevision === undefined) return latch();
    if (control.cancelled()) return cancelled;
    if (!control.live()) return unavailable;

    const current = computeCurrent(source, policy, query);
    if ('status' in current) return unavailable;
    const baselineRows: readonly Row[] = Object.freeze(current.rows.map(row =>
      Object.freeze({ id: row.id, title: row.title, plannedDate: row.plannedDate })));
    const chain: Chain = {
      fingerprint: print,
      query,
      binding: bound,
      authRevision: initialRevision,
      rows: baselineRows,
      coverage: current.coverage,
      deliveredCount: 0
    };
    const take = Math.min(query.pageSize, query.maxItems, baselineRows.length);
    const pageRows = baselineRows.slice(0, take);
    const remaining = query.maxItems - take;
    const hasMore = baselineRows.length > take;
    const limitations = hasMore && remaining === 0 ? budgetExhausted : noLimitations;

    const fence = fenceDelivery(chain, [], pageRows, control);
    if (fence === 'cancelled') return cancelled;
    if (fence === 'inactive') return unavailable;
    if (fence === 'failed') return latch();

    let successorToken: string | undefined;
    let successor: TokenEntry | undefined;
    if (hasMore && remaining > 0 && take > 0) {
      const expiresAt = now + REQUIREMENT_CONTINUATION_LIMITS.ttlMs;
      if (!Number.isFinite(expiresAt)) return unavailable;
      successorToken = mint();
      successor = {
        token: successorToken,
        chain,
        afterKey: keyOf(pageRows[pageRows.length - 1], query.sort),
        remainingBudget: remaining,
        issuedAt: now,
        expiresAt,
        consumed: false
      };
    }

    chain.deliveredCount = take;
    const page: RequirementPage = Object.freeze({
      hasMore,
      remainingBudget: remaining,
      ...(successorToken === undefined ? {} : { continuation: successorToken }),
      limitations
    });
    const result: ViewResult = deepFreeze({
      status: 'ok' as const,
      requirements: Object.freeze([...pageRows]) as readonly RequirementView[],
      coverage: chain.coverage,
      page
    });
    if (successor) remember(successor);
    return result;
  }

  function continuePage(
    query: NormalizedQuery,
    print: string,
    token: string,
    now: number,
    control: RequirementQueryControl
  ): ViewResult {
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

    const previous = deliveredIds(chain);
    if (entryRevision !== chain.authRevision) {
      // Authorization generation changed. Old-generation tokens are discarded.
      if (!readable(previous)) return latch();
      invalidateStale(entryRevision);
      return cursorInvalid;
    }
    if (!readable(previous)) return latch();
    if (control.cancelled()) return cancelled;
    if (!control.live()) return unavailable;

    const current = computeCurrent(source, policy, query);
    if ('status' in current) return unavailable;
    if (!sameBaseline(chain, current)) {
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

    let start = 0;
    if (entry.afterKey !== null) {
      const found = chain.rows.findIndex(row => compareRowToKey(row, query.sort, entry.afterKey as RowKey) > 0);
      start = found < 0 ? chain.rows.length : found;
    }
    const available = chain.rows.slice(start);
    const take = Math.min(query.pageSize, entry.remainingBudget, available.length);
    const pageRows = available.slice(0, take);
    const newRemaining = entry.remainingBudget - take;
    const deliveredAfter = start + take;
    const hasMore = chain.rows.length > deliveredAfter;
    const limitations = hasMore && newRemaining === 0 ? budgetExhausted : noLimitations;

    const fence = fenceDelivery(chain, previous, pageRows, control);
    if (fence === 'cancelled') return cancelled;
    if (fence === 'inactive') return unavailable;
    if (fence === 'failed') return latch();

    let successorToken: string | undefined;
    let successor: TokenEntry | undefined;
    if (hasMore && newRemaining > 0) {
      if (take <= 0) return latch();
      const expiresAt = now + REQUIREMENT_CONTINUATION_LIMITS.ttlMs;
      if (!Number.isFinite(expiresAt)) return unavailable;
      successorToken = mint();
      successor = {
        token: successorToken,
        chain,
        afterKey: keyOf(pageRows[pageRows.length - 1], query.sort),
        remainingBudget: newRemaining,
        issuedAt: now,
        expiresAt,
        consumed: false
      };
    }

    const page: RequirementPage = Object.freeze({
      hasMore,
      remainingBudget: newRemaining,
      ...(successorToken === undefined ? {} : { continuation: successorToken }),
      limitations
    });
    const result: ViewResult = deepFreeze({
      status: 'ok' as const,
      requirements: Object.freeze([...pageRows]) as readonly RequirementView[],
      coverage: chain.coverage,
      page
    });

    // Single synchronous commit: the presented token transitions to consumed
    // exactly once and at most one successor is registered for it. Concurrent
    // or repeated presentations therefore return the same frozen page outcome
    // and the same successor without spending budget again or forking a chain.
    entry.consumed = true;
    entry.outcome = Object.freeze({ result });
    chain.deliveredCount = deliveredAfter;
    if (successor) remember(successor, entry);
    return result;
  }

  return {
    query(request, control) {
      if (fenced) return unavailable;
      const normalized = normalizeRequest(request);
      if (!normalized) return invalidRequest;
      const now = readNow(clock);
      if (now === undefined) {
        tokens.clear();
        return unavailable;
      }
      const print = fingerprint(normalized.query);
      return normalized.continuation === undefined
        ? firstPage(normalized.query, print, now, control)
        : continuePage(normalized.query, print, normalized.continuation, now, control);
    },
    close() {
      fenced = true;
      tokens.clear();
    }
  };
}
