// Formal synthetic requirements source + read-unit mapping (#106).
// External enterprise sources are out of scope; this product module models an
// external synthetic requirements provider (built-in or a real loopback HTTP
// source) and maps its two raw pages into the read-unit shape that the trusted
// R-101 owner validates and commits. It never writes storage or the final view.

export type SyntheticOccurrenceBasis = Readonly<{
  id: string;
  label: string;
  observedAt?: string;
  source?: string;
  version?: number;
}>;

export type SyntheticUpdateHint = Readonly<{
  date?: string;
  occurredAt?: string;
  basis?: SyntheticOccurrenceBasis;
  // Additive monotonic source revision for built-in multi-step observations.
  revision?: number;
}>;

export type SyntheticPageRead =
  | Readonly<{ status: 'ok'; body: unknown }>
  | Readonly<{ status: 'invalid' | 'unavailable' | 'unchanged' }>;

export interface SyntheticRequirementsReader {
  readonly name: string;
  readPage(page: number): Promise<SyntheticPageRead>;
}

export type SyntheticReadUnitResult =
  | Readonly<{ status: 'ok'; pages: readonly Readonly<Record<string, unknown>>[] }>
  | Readonly<{ status: 'incomplete' | 'invalid' | 'unavailable' | 'unchanged' }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDateText(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function fallbackObservedAt(hint: SyntheticUpdateHint): string {
  if (typeof hint.basis?.observedAt === 'string') return hint.basis.observedAt;
  if (typeof hint.occurredAt === 'string') {
    const instant = Date.parse(hint.occurredAt);
    if (Number.isFinite(instant)) return new Date(instant + 5000).toISOString().replace('.000Z', 'Z');
  }
  return '2026-12-15T00:00:00Z';
}

// Built-in synthetic provider used when no loopback source URL is configured.
// It behaves as an external source: the requested next source observation is
// materialized as two raw pages with occurrence instant and source basis; the
// trusted store still validates and commits them through applyReadUnit.
export function createBuiltinSyntheticRequirementsSource(hint: SyntheticUpdateHint = {}): SyntheticRequirementsReader {
  const plannedDate = isDateText(hint.date) ? hint.date : '2026-12-20';
  const occurredAt = typeof hint.occurredAt === 'string' ? hint.occurredAt : undefined;
  const revision = typeof hint.revision === 'number' && Number.isSafeInteger(hint.revision) && hint.revision >= 0
    ? hint.revision : 7;
  const basis: SyntheticOccurrenceBasis | undefined = hint.basis ?? {
    id: 'SYN-R101-' + plannedDate,
    label: '合成需求源改期到 ' + plannedDate,
    observedAt: fallbackObservedAt(hint),
    source: 'worknerve-synthetic-requirements',
    version: revision
  };
  const body = (page: number) => ({
    page,
    totalPages: 2,
    requirementId: 'R-101',
    plannedDate,
    coverage: 'complete',
    revision,
    complete: true,
    items: [{ requirementId: 'R-101', plannedDate }],
    occurrence: {
      ...(occurredAt === undefined ? {} : { occurredAt }),
      basis
    }
  });
  return {
    name: 'builtin-synthetic-requirements',
    async readPage(page) {
      if (page !== 1 && page !== 2) return { status: 'invalid' };
      return { status: 'ok', body: body(page) };
    }
  };
}

// Real loopback HTTP reader for an external synthetic requirements provider.
// The provider owns the committed date/occurrence/basis values in its pages.
export function createHttpSyntheticRequirementsSource(baseUrl: string, poll?: {
  after: number; signal: AbortSignal;
}): SyntheticRequirementsReader {
  return {
    name: 'loopback-http-synthetic-requirements',
    async readPage(page) {
      try {
        const separator = baseUrl.includes('?') ? '&' : '?';
        const cursor = poll ? '&after=' + String(poll.after) : '';
        const timeout = AbortSignal.timeout(5000);
        const response = await fetch(baseUrl + separator + 'page=' + String(page) + cursor, {
          method: 'GET', headers: { accept: 'application/json' }, redirect: 'error',
          signal: poll ? AbortSignal.any([poll.signal, timeout]) : timeout
        });
        if (response.status !== 200) {
          await response.body?.cancel();
          return { status: poll && response.status === 204 && page === 1 ? 'unchanged' : 'unavailable' };
        }
        if (poll) {
          // Only a small synthetic page is expected. Bound the decoded bytes
          // even with chunked transfer or a misleading Content-Length.
          if (!response.body) return { status: 'invalid' };
          const reader = response.body.getReader();
          const bytes = new Uint8Array(64 * 1024);
          let size = 0;
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            if (size + chunk.value.length > bytes.length) {
              await reader.cancel(); return { status: 'invalid' };
            }
            bytes.set(chunk.value, size);
            size += chunk.value.length;
          }
          try {
            return { status: 'ok', body: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))) };
          } catch { return { status: 'invalid' }; }
        }
        let body: unknown;
        try { body = await response.json(); } catch { return { status: 'invalid' }; }
        return { status: 'ok', body };
      } catch {
        return { status: 'unavailable' };
      }
    }
  };
}

// Adapter mapping: perform two real page reads and map only the public read-unit
// fields (plus optional occurrence metadata) into the shape the trusted R-101
// owner re-validates. Malformed pages are passed through as invalid/incomplete
// rather than guessed or partially committed.
export async function readRequirementReadUnit(
  reader: SyntheticRequirementsReader, options?: { acceptDelivery: true }
): Promise<SyntheticReadUnitResult> {
  const pages: Readonly<Record<string, unknown>>[] = [];
  for (let pageNumber = 1; pageNumber <= 2; pageNumber += 1) {
    let reading: SyntheticPageRead;
    try {
      reading = await reader.readPage(pageNumber);
    } catch {
      return { status: 'unavailable' };
    }
    if (reading.status === 'unchanged' && pageNumber === 1) return { status: 'unchanged' };
    if (reading.status === 'unavailable') return { status: 'unavailable' };
    if (reading.status !== 'ok') return { status: 'invalid' };
    if (!isRecord(reading.body)) return { status: 'invalid' };
    const body = reading.body;
    if (body.page !== pageNumber || body.totalPages !== 2) return { status: 'incomplete' };
    const mapped: Record<string, unknown> = {
      page: body.page,
      totalPages: body.totalPages,
      requirementId: body.requirementId,
      plannedDate: body.plannedDate,
      coverage: body.coverage,
      revision: body.revision,
      complete: body.complete,
      items: Array.isArray(body.items)
        ? body.items.map(item => isRecord(item)
          ? { requirementId: item.requirementId, plannedDate: item.plannedDate }
          : item)
        : []
    };
    if (body.occurrence !== undefined) mapped.occurrence = body.occurrence;
    // The legacy schedule-only owner must not silently discard a deliverable.
    if (Object.hasOwn(body, 'delivery')) {
      if (!options?.acceptDelivery) return { status: 'invalid' };
      mapped.delivery = body.delivery;
    }
    // A reader may reuse its response buffers on the next call. Capture
    // each page before yielding so page two cannot rewrite page one's facts.
    try { pages.push(Object.freeze(structuredClone(mapped))); }
    catch { return { status: 'invalid' }; }
  }
  return { status: 'ok', pages: Object.freeze(pages) };
}

// Deterministic canonical JSON for identity: recursively sort object keys
// (lexicographic UTF-16 code-unit order, independent of external serializer
// key order), preserve array order, and retain every property including
// unknown fields so the trusted store still strictly validates/rejects them.
// JSON serializers are free to emit occurrence/basis keys in any order; the
// identity must not change for a semantically identical retried observation.
export function canonicalReadUnitText(pages: readonly Readonly<Record<string, unknown>>[]): string {
  const canonical = (value: unknown): string => {
    if (value === null) return 'null';
    if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
    if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
    if (Array.isArray(value)) {
      return '[' + value.map(item => canonical(item === undefined ? null : item)).join(',') + ']';
    }
    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      return '{' + Object.keys(record)
        .filter(key => record[key] !== undefined && typeof record[key] !== 'function' && typeof record[key] !== 'symbol')
        .sort()
        .map(key => JSON.stringify(key) + ':' + canonical(record[key]))
        .join(',') + '}';
    }
    return 'null';
  };
  return canonical(pages);
}

// Trusted Host command/digest identity for one verified source observation.
// It is content-addressed from the canonically serialized mapped read-unit
// pages, so it survives Host restarts, ignores external object key order or
// JSON whitespace, and is identical when the same source observation is
// retried: the R-101 owner then returns the exact persisted receipt replay (no
// second event, no command collision with a later observation). Distinct
// observations get distinct commands because their date/occurrence/basis/pages
// or ordered items differ.
export async function sourceCommandIdentity(
  pages: readonly Readonly<Record<string, unknown>>[]
): Promise<Readonly<{ command: string; digest: string }>> {
  const bytes = new TextEncoder().encode(canonicalReadUnitText(pages));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return Object.freeze({
    command: 'dsh-workbench-source:' + hex,
    digest: 'dsh-workbench-readunit:' + hex
  });
}
