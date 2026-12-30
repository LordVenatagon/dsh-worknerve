import type {
  CivilDate,
  ExternalPrincipalRef,
  KernelFactInput,
  SourceWatermark,
  WorkMode
} from '@worknerve/contracts/kernel';

/**
 * T3 Declarative Portal Collector & Day-90 Schema-Drift Circuit Breaker (ADR-0008 v2 · Layer 2 Track A).
 *
 * - Strictly checks portal envelope (`successCodeField` + `itemsPath`) and trips `schema-drift` on mismatch.
 * - Cardinality circuit breaker fails closed whenever `priorBaselineCount >= 4` and count drops >50%, blocking cache pruning.
 * - Unmapped status codes are explicitly recorded (`unmappedStatuses`) and NEVER silently rewritten to `'developing'`.
 * - Produces zero-PII/zero-secret sanitized TL drift reports and 5-minute `dryRunPortalMapping` previews.
 */

export type DeclarativePortalConfig = Readonly<{
  sourceId: string;
  baseUrl: string;
  spaceId: string;
  endpoint: Readonly<{
    method: 'GET' | 'POST';
    path: string;
    body?: Readonly<Record<string, unknown>>;
    headers?: Readonly<Record<string, string>>;
  }>;
  itemsPath: string;
  successCodeField?: string;
  successCodeValue?: string | number | boolean;
  fieldMap: Readonly<{
    id: string; title: string; status: string;
    plannedDate?: string; startDate?: string; owner?: string; workMode?: string; revision?: string;
  }>;
  statusMap: Readonly<Record<string, string>>;
  ttlMs?: number;
}>;

export type ExtractPortalItemsResult =
  | Readonly<{ ok: true; items: readonly Record<string, unknown>[]; observedTopKeys: readonly string[] }>
  | Readonly<{ ok: false; kind: 'schema-drift'; reason: string; observedTopKeys: readonly string[]; observedCode?: string | number | boolean | null }>;

export type CardinalityBreakerResult = Readonly<{
  tripped: boolean; blockCachePruning: boolean; priorBaselineCount: number; currentCount: number; dropRatio: number; reason?: string;
}>;

export type DriftKind = 'schema-drift' | 'cardinality-drop' | 'unmapped-status';

export type SanitizedDriftReportInput = Readonly<{
  sourceId: string; endpointMethod: string; endpointPath: string; kind: DriftKind;
  reason: string; expectedItemsPath: string;
  observedTopKeys?: readonly string[]; observedItemKeys?: readonly string[];
  unmappedStatuses?: readonly string[]; cardinality?: CardinalityBreakerResult;
}>;

export type MappedPortalEntityPreview = Readonly<{
  entityId: string; title: string; rawStatus: string; mappedStatus: string; statusMapped: boolean;
  plannedDate: CivilDate | null; startDate: CivilDate | null; ownerExternalId?: string; workMode: WorkMode; sourceRevision?: number;
}>;

export type PortalDryRunResult = Readonly<{
  ok: boolean; driftKind?: DriftKind; reason?: string;
  observedTopKeys: readonly string[]; observedItemKeys: readonly string[];
  itemCount: number; missingIdCount: number; unmappedStatuses: readonly string[];
  cardinalityBreaker?: CardinalityBreakerResult; sampleEntities: readonly MappedPortalEntityPreview[]; driftReport?: string;
}>;

export type PortalFetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type CollectPortalFactsOptions = Readonly<{
  cookieHeader?: string; authHeader?: string; etag?: string; priorBaselineCount?: number;
  rawBodyOverride?: unknown; fetchImpl?: PortalFetchLike; author?: string; startAuthorSeq?: number; nowMs?: number;
}>;

export type CollectPortalFactsResult = Readonly<{
  ok: boolean; notModified: boolean; preservePriorCache: boolean; etag?: string;
  facts: readonly KernelFactInput[]; watermark: SourceWatermark; unmappedStatuses: readonly string[];
  cardinalityBreaker?: CardinalityBreakerResult; driftReport?: string;
}>;

const CIVIL_DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/;

function readDotPath(target: unknown, path: string): unknown {
  const trimmed = path.trim();
  if (!trimmed) return target;
  let current: unknown = target;
  for (const segment of trimmed.split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function toCivilDateOrNull(raw: unknown): CivilDate | null {
  if (typeof raw !== 'string') return null;
  const match = CIVIL_DATE_PREFIX.exec(raw.trim());
  if (!match) return null;
  const [y, m, d] = match[1].split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? (match[1] as CivilDate) : null;
}

function toWorkMode(raw: unknown): WorkMode {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'incident-or-todo' || s === 'incident' || s === 'bug' || s === 'todo') return 'incident-or-todo';
  if (s === 'tech-debt' || s === 'debt') return 'tech-debt';
  if (s === 'release-train' || s === 'release') return 'release-train';
  return 'requirement';
}

function stripQueryString(path: string): string {
  const idx = path.indexOf('?');
  return idx >= 0 ? path.slice(0, idx) : path;
}

export function extractPortalItems(rawBody: unknown, config: DeclarativePortalConfig): ExtractPortalItemsResult {
  if (rawBody === null || rawBody === undefined || typeof rawBody !== 'object') {
    return Object.freeze({
      ok: false, kind: 'schema-drift', reason: 'Portal response body is not a JSON object or array', observedTopKeys: Object.freeze([])
    });
  }
  const observedTopKeys = Array.isArray(rawBody)
    ? Object.freeze(['<root-array>'])
    : Object.freeze(Object.keys(rawBody as Record<string, unknown>).slice(0, 25));

  if (config.successCodeField) {
    const observedCode = readDotPath(rawBody, config.successCodeField);
    if (observedCode === undefined) {
      return Object.freeze({
        ok: false, kind: 'schema-drift', reason: `Missing required envelope field "${config.successCodeField}"`,
        observedTopKeys, observedCode: null
      });
    }
    if (config.successCodeValue !== undefined && observedCode !== config.successCodeValue) {
      return Object.freeze({
        ok: false, kind: 'schema-drift',
        reason: `Envelope code mismatch at "${config.successCodeField}": expected ${String(config.successCodeValue)}, got ${String(observedCode)}`,
        observedTopKeys,
        observedCode: typeof observedCode === 'string' || typeof observedCode === 'number' || typeof observedCode === 'boolean' ? observedCode : null
      });
    }
  }

  const extracted = readDotPath(rawBody, config.itemsPath);
  if (!Array.isArray(extracted)) {
    return Object.freeze({
      ok: false, kind: 'schema-drift',
      reason: `Missing or non-array items at itemsPath "${config.itemsPath}" (observed: ${extracted === null ? 'null' : typeof extracted})`,
      observedTopKeys
    });
  }

  const items = extracted.filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object' && !Array.isArray(e));
  return Object.freeze({ ok: true, items: Object.freeze(items), observedTopKeys });
}

export function evaluatePortalCardinalityBreaker(
  input: Readonly<{ priorBaselineCount: number; currentCount: number }>
): CardinalityBreakerResult {
  const prior = Math.max(0, Math.floor(input.priorBaselineCount));
  const current = Math.max(0, Math.floor(input.currentCount));
  const dropRatio = prior > 0 ? Math.max(0, (prior - current) / prior) : 0;
  const tripped = prior >= 4 && current < prior * 0.5;
  return Object.freeze({
    tripped, blockCachePruning: tripped, priorBaselineCount: prior, currentCount: current,
    dropRatio: Number(dropRatio.toFixed(4)),
    ...(tripped ? { reason: `Cardinality breaker tripped: item count dropped from ${prior} to ${current} (>50% drop); cache pruning blocked.` } : {})
  });
}

export function formatSanitizedDriftReport(input: SanitizedDriftReportInput): string {
  const lines = [
    '[WorkNerve Day-90 Drift Report]',
    `sourceId: ${input.sourceId}`,
    `endpoint: ${input.endpointMethod.toUpperCase()} ${stripQueryString(input.endpointPath)}`,
    `kind: ${input.kind}`,
    `reason: ${input.reason.slice(0, 240)}`,
    `expectedItemsPath: ${input.expectedItemsPath}`
  ];
  if (input.observedTopKeys?.length) lines.push(`observedTopKeys: ${input.observedTopKeys.join(', ')}`);
  if (input.observedItemKeys?.length) lines.push(`observedItemKeys: ${input.observedItemKeys.join(', ')}`);
  if (input.unmappedStatuses?.length) {
    lines.push(`unmappedStatuses: ${input.unmappedStatuses.map((s) => s.replace(/[\r\n\t]+/g, ' ').slice(0, 40)).join(', ')}`);
  }
  if (input.cardinality) {
    lines.push(`cardinality: prior=${input.cardinality.priorBaselineCount}, current=${input.cardinality.currentCount}, tripped=${String(input.cardinality.tripped)}`);
  }
  lines.push('privacy: sanitized structural report (zero PII, zero secrets, zero field values)');
  return lines.join('\n');
}

function mapPortalItems(items: readonly Record<string, unknown>[], config: DeclarativePortalConfig) {
  const unmappedSet = new Set<string>();
  const entities: MappedPortalEntityPreview[] = [];
  let missingIdCount = 0;
  const observedItemKeys = items.length > 0 ? Object.freeze(Object.keys(items[0]).slice(0, 25)) : Object.freeze([]);

  const rawStatusMap = config?.statusMap && typeof config.statusMap === 'object' ? config.statusMap : {};
  for (const item of items) {
    const rawId = readDotPath(item, config.fieldMap.id);
    const idStr = rawId === undefined || rawId === null ? '' : String(rawId).trim();
    if (!idStr) { missingIdCount++; continue; }

    const rawTitle = readDotPath(item, config.fieldMap.title);
    const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : idStr;
    const rawStatusVal = readDotPath(item, config.fieldMap.status);
    const rawStatus = rawStatusVal === undefined || rawStatusVal === null ? '' : String(rawStatusVal).trim();
    const statusMapped = Object.prototype.hasOwnProperty.call(rawStatusMap, rawStatus);
    if (!statusMapped) unmappedSet.add(rawStatus || '<empty>');
    const mappedStatus = statusMapped ? rawStatusMap[rawStatus] : `unmapped:${rawStatus || 'empty'}`;

    const plannedDate = config.fieldMap.plannedDate ? toCivilDateOrNull(readDotPath(item, config.fieldMap.plannedDate)) : null;
    const startDate = config.fieldMap.startDate ? toCivilDateOrNull(readDotPath(item, config.fieldMap.startDate)) : null;
    const rawOwner = config.fieldMap.owner ? readDotPath(item, config.fieldMap.owner) : undefined;
    const ownerExternalId = rawOwner === undefined || rawOwner === null ? '' : String(rawOwner).trim();
    const rawRev = config.fieldMap.revision ? readDotPath(item, config.fieldMap.revision) : undefined;
    const sourceRevision = typeof rawRev === 'number' && Number.isFinite(rawRev) ? rawRev : undefined;

    entities.push(Object.freeze({
      entityId: idStr, title, rawStatus, mappedStatus, statusMapped, plannedDate, startDate,
      ...(ownerExternalId ? { ownerExternalId } : {}),
      workMode: config.fieldMap.workMode ? toWorkMode(readDotPath(item, config.fieldMap.workMode)) : 'requirement',
      ...(sourceRevision !== undefined ? { sourceRevision } : {})
    }));
  }

  return Object.freeze({
    entities: Object.freeze(entities),
    unmappedStatuses: Object.freeze([...unmappedSet].sort()),
    missingIdCount,
    observedItemKeys
  });
}

function buildDriftReport(
  config: DeclarativePortalConfig,
  kind: DriftKind,
  reason: string,
  extra?: Partial<Pick<SanitizedDriftReportInput, 'observedTopKeys' | 'observedItemKeys' | 'unmappedStatuses' | 'cardinality'>>
): string {
  return formatSanitizedDriftReport({
    sourceId: config?.sourceId || 'portal',
    endpointMethod: config?.endpoint?.method ?? 'GET',
    endpointPath: config?.endpoint?.path ?? '/',
    kind, reason, expectedItemsPath: config?.itemsPath ?? '', ...extra
  });
}

export function dryRunPortalMapping(
  config: DeclarativePortalConfig,
  sampleJson: unknown,
  options?: Readonly<{ priorBaselineCount?: number }>
): PortalDryRunResult {
  if (!config || typeof config !== 'object' || !config.fieldMap || typeof config.fieldMap.id !== 'string' || !config.fieldMap.id.trim()) {
    const reason = 'Portal config is missing required fieldMap.id';
    return Object.freeze({
      ok: false, driftKind: 'schema-drift', reason,
      observedTopKeys: Object.freeze([]), observedItemKeys: Object.freeze([]),
      itemCount: 0, missingIdCount: 0, unmappedStatuses: Object.freeze([]), sampleEntities: Object.freeze([]),
      driftReport: buildDriftReport(config, 'schema-drift', reason)
    });
  }
  const extracted = extractPortalItems(sampleJson, config);
  if (!extracted.ok) {
    return Object.freeze({
      ok: false, driftKind: 'schema-drift', reason: extracted.reason,
      observedTopKeys: extracted.observedTopKeys, observedItemKeys: Object.freeze([]),
      itemCount: 0, missingIdCount: 0, unmappedStatuses: Object.freeze([]), sampleEntities: Object.freeze([]),
      driftReport: buildDriftReport(config, 'schema-drift', extracted.reason, { observedTopKeys: extracted.observedTopKeys })
    });
  }

  const mapped = mapPortalItems(extracted.items, config);
  const cardinalityBreaker = options?.priorBaselineCount !== undefined
    ? evaluatePortalCardinalityBreaker({ priorBaselineCount: options.priorBaselineCount, currentCount: mapped.entities.length })
    : undefined;

  const finalize = (
    ok: boolean,
    driftKind: DriftKind | undefined,
    reason: string | undefined,
    itemCount: number,
    sampleEntities: readonly MappedPortalEntityPreview[]
  ): PortalDryRunResult => Object.freeze({
    ok, ...(driftKind ? { driftKind } : {}), ...(reason ? { reason } : {}),
    observedTopKeys: extracted.observedTopKeys, observedItemKeys: mapped.observedItemKeys,
    itemCount, missingIdCount: mapped.missingIdCount, unmappedStatuses: mapped.unmappedStatuses,
    ...(cardinalityBreaker ? { cardinalityBreaker } : {}), sampleEntities,
    ...(driftKind && reason ? {
      driftReport: buildDriftReport(config, driftKind, reason, {
        observedTopKeys: extracted.observedTopKeys, observedItemKeys: mapped.observedItemKeys,
        unmappedStatuses: mapped.unmappedStatuses, ...(cardinalityBreaker ? { cardinality: cardinalityBreaker } : {})
      })
    } : {})
  });

  if (extracted.items.length > 0 && mapped.entities.length === 0) {
    return finalize(false, 'schema-drift', `All ${extracted.items.length} items are missing mapped id field "${config.fieldMap.id}"`, extracted.items.length, Object.freeze([]));
  }
  if (cardinalityBreaker?.tripped) {
    return finalize(false, 'cardinality-drop', cardinalityBreaker.reason ?? 'Cardinality drop detected', mapped.entities.length, Object.freeze(mapped.entities.slice(0, 10)));
  }
  const hasUnmapped = mapped.unmappedStatuses.length > 0;
  return finalize(
    !hasUnmapped,
    hasUnmapped ? 'unmapped-status' : undefined,
    hasUnmapped ? `Unmapped portal status codes: ${mapped.unmappedStatuses.join(', ')}` : undefined,
    mapped.entities.length,
    Object.freeze(mapped.entities.slice(0, 10))
  );
}

function makeWatermarkFact(author: string, seq: number, nowMs: number, watermark: SourceWatermark): KernelFactInput<'source.watermark'> {
  return Object.freeze({
    id: `${watermark.sourceId}:wm:${seq}`, author, authorKind: 'adapter', authorSeq: seq,
    occHlc: nowMs + seq, kind: 'source.watermark', payload: watermark
  });
}

export async function collectPortalFacts(
  config: DeclarativePortalConfig,
  options: CollectPortalFactsOptions = {}
): Promise<CollectPortalFactsResult> {
  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = config.ttlMs ?? 5 * 60_000;
  const author = options.author ?? `adapter:${config.sourceId}`;
  let seq = options.startAuthorSeq ?? 1;
  let rawBody: unknown = options.rawBodyOverride;
  let httpStatus = 200;
  let nextEtag = options.etag;

  const failClosedDrift = (
    kind: DriftKind,
    reason: string,
    extra?: Readonly<{
      observedTopKeys?: readonly string[]; observedItemKeys?: readonly string[];
      unmappedStatuses?: readonly string[]; cardinality?: CardinalityBreakerResult; entityCount?: number;
    }>
  ): CollectPortalFactsResult => {
    const watermark: SourceWatermark = Object.freeze({
      sourceId: config.sourceId, kind: 't3-portal', health: 'schema-drift', observedMs: nowMs,
      watermarkAt: new Date(nowMs).toISOString(), ttlMs, httpStatus,
      ...(extra?.entityCount !== undefined ? { entityCount: extra.entityCount } : {}), reason
    });
    return Object.freeze({
      ok: false, notModified: false, preservePriorCache: true, ...(nextEtag ? { etag: nextEtag } : {}),
      facts: Object.freeze([makeWatermarkFact(author, seq++, nowMs, watermark)]),
      watermark, unmappedStatuses: extra?.unmappedStatuses ?? Object.freeze([]),
      ...(extra?.cardinality ? { cardinalityBreaker: extra.cardinality } : {}),
      driftReport: buildDriftReport(config, kind, reason, extra)
    });
  };

  if (rawBody === undefined) {
    const endpointMethod = config?.endpoint?.method ?? 'GET';
    const endpointPath = config?.endpoint?.path ?? '/';
    if (!config?.baseUrl || typeof config.baseUrl !== 'string' || !config.baseUrl.trim() || !config?.endpoint || typeof config.endpoint.path !== 'string' || !config.endpoint.path.trim()) {
      return failClosedDrift('schema-drift', 'Portal config is missing required baseUrl or endpoint.path');
    }
    const url = `${config.baseUrl.trim().replace(/\/+$/, '')}${endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`}`;
    const headers: Record<string, string> = { accept: 'application/json', ...(config.endpoint.headers ?? {}) };
    if (options.cookieHeader) headers.Cookie = options.cookieHeader;
    if (options.authHeader) headers.Authorization = options.authHeader;
    if (options.etag && endpointMethod === 'GET') headers['If-None-Match'] = options.etag;
    if (endpointMethod === 'POST' && config.endpoint.body !== undefined) {
      headers['content-type'] = headers['content-type'] ?? 'application/json';
    }

    let res: Response;
    try {
      res = await (options.fetchImpl ?? ((u, init) => fetch(u, init)))(url, {
        method: endpointMethod, headers, signal: AbortSignal.timeout(15_000),
        ...(endpointMethod === 'POST' && config.endpoint.body !== undefined ? { body: JSON.stringify(config.endpoint.body) } : {})
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const watermark: SourceWatermark = Object.freeze({
        sourceId: config.sourceId, kind: 't3-portal', health: 'error', observedMs: nowMs,
        watermarkAt: new Date(nowMs).toISOString(), ttlMs, reason: `Portal network error: ${msg.slice(0, 180)}`
      });
      return Object.freeze({
        ok: false, notModified: false, preservePriorCache: true, ...(nextEtag ? { etag: nextEtag } : {}),
        facts: Object.freeze([makeWatermarkFact(author, seq++, nowMs, watermark)]),
        watermark, unmappedStatuses: Object.freeze([])
      });
    }
    httpStatus = res.status;
    nextEtag = res.headers.get('etag') ?? options.etag;

    if (res.status === 304) {
      const watermark: SourceWatermark = Object.freeze({
        sourceId: config.sourceId, kind: 't3-portal', health: 'fresh', observedMs: nowMs,
        watermarkAt: new Date(nowMs).toISOString(), ttlMs, httpStatus: 304
      });
      return Object.freeze({
        ok: true, notModified: true, preservePriorCache: true, ...(nextEtag ? { etag: nextEtag } : {}),
        facts: Object.freeze([makeWatermarkFact(author, seq++, nowMs, watermark)]), watermark, unmappedStatuses: Object.freeze([])
      });
    }
    if (res.status === 401 || res.status === 403 || !res.ok) {
      const watermark: SourceWatermark = Object.freeze({
        sourceId: config.sourceId, kind: 't3-portal', health: res.status === 401 || res.status === 403 ? 'expired' : 'error',
        observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs, httpStatus: res.status, reason: `Portal HTTP ${res.status}`
      });
      return Object.freeze({
        ok: false, notModified: false, preservePriorCache: true, ...(nextEtag ? { etag: nextEtag } : {}),
        facts: Object.freeze([makeWatermarkFact(author, seq++, nowMs, watermark)]), watermark, unmappedStatuses: Object.freeze([])
      });
    }
    try { rawBody = await res.json(); } catch { return failClosedDrift('schema-drift', 'Portal returned non-JSON response payload'); }
  }

  const extracted = extractPortalItems(rawBody, config);
  if (!extracted.ok) return failClosedDrift('schema-drift', extracted.reason, { observedTopKeys: extracted.observedTopKeys });

  const mapped = mapPortalItems(extracted.items, config);
  if (extracted.items.length > 0 && mapped.entities.length === 0) {
    return failClosedDrift('schema-drift', `All ${extracted.items.length} portal items missing mapped id field "${config.fieldMap.id}"`, {
      observedTopKeys: extracted.observedTopKeys, observedItemKeys: mapped.observedItemKeys, unmappedStatuses: mapped.unmappedStatuses
    });
  }

  const cardinalityBreaker = options.priorBaselineCount !== undefined
    ? evaluatePortalCardinalityBreaker({ priorBaselineCount: options.priorBaselineCount, currentCount: mapped.entities.length })
    : undefined;
  if (cardinalityBreaker?.tripped) {
    return failClosedDrift('cardinality-drop', cardinalityBreaker.reason ?? 'Cardinality breaker tripped', {
      observedTopKeys: extracted.observedTopKeys, observedItemKeys: mapped.observedItemKeys,
      unmappedStatuses: mapped.unmappedStatuses, cardinality: cardinalityBreaker, entityCount: mapped.entities.length
    });
  }

  const facts: KernelFactInput[] = [];
  for (const entity of mapped.entities) {
    const participants: ExternalPrincipalRef[] = entity.ownerExternalId
      ? [Object.freeze({ sourceInstanceId: config.sourceId, externalId: entity.ownerExternalId })]
      : [];
    const claimSeq = seq++;
    facts.push(Object.freeze({
      id: `${config.sourceId}:entity:${entity.entityId}:${claimSeq}`, author, authorKind: 'adapter',
      authorSeq: claimSeq, occHlc: nowMs + claimSeq, kind: 'entity.claim',
      payload: Object.freeze({
        entityId: entity.entityId, workMode: entity.workMode, spaceId: config.spaceId, title: entity.title,
        sourceId: config.sourceId, facet: 'portal.lifecycle', status: entity.mappedStatus,
        ...(entity.sourceRevision !== undefined ? { sourceRevision: entity.sourceRevision } : {}),
        observedMs: nowMs, scheduleState: entity.plannedDate ? 'scheduled' : 'tbd',
        startDate: entity.startDate, plannedDate: entity.plannedDate,
        ...(participants.length > 0 ? { participants: Object.freeze(participants) } : {}),
        rawMetadata: Object.freeze({ rawStatus: entity.rawStatus, statusMapped: entity.statusMapped })
      })
    }));
  }

  const hasUnmapped = mapped.unmappedStatuses.length > 0;
  const unmappedReason = hasUnmapped ? `Unmapped portal status codes: ${mapped.unmappedStatuses.join(', ')}` : undefined;
  const driftReport = hasUnmapped && unmappedReason
    ? buildDriftReport(config, 'unmapped-status', unmappedReason, {
        observedTopKeys: extracted.observedTopKeys, observedItemKeys: mapped.observedItemKeys, unmappedStatuses: mapped.unmappedStatuses
      })
    : undefined;
  const watermark: SourceWatermark = Object.freeze({
    sourceId: config.sourceId, kind: 't3-portal', health: hasUnmapped ? 'schema-drift' : 'fresh',
    observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs, httpStatus,
    entityCount: mapped.entities.length, ...(unmappedReason ? { reason: unmappedReason } : {})
  });
  facts.push(makeWatermarkFact(author, seq++, nowMs, watermark));

  return Object.freeze({
    ok: true, notModified: false, preservePriorCache: hasUnmapped, ...(nextEtag ? { etag: nextEtag } : {}),
    facts: Object.freeze(facts), watermark, unmappedStatuses: mapped.unmappedStatuses,
    ...(cardinalityBreaker ? { cardinalityBreaker } : {}), ...(driftReport ? { driftReport } : {})
  });
}
