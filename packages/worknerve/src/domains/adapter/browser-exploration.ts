// Pure TypeScript L0/L1/L2 Browser Exploration Engine & Offline Sanitized Observation Bundle (ADR-0005 Step 3).
// Zero node:* imports, zero third-party imports, zero cross-domain imports.

import {
  canonicalStableJson,
  findForbiddenSecretPath,
  isValidAllowedHost,
  isValidIdentifier,
  isValidSha256Digest,
  type AdapterAuthMode,
  type AdapterResult,
  type OperationDeclaration
} from '@worknerve/contracts/adapter-sdk';

export const OBSERVATION_BUNDLE_FORMAT_VERSION = '1' as const;

export type ExplorationTier = 'L0-passive' | 'L1-read-probe' | 'L2-write-guard';

export type EndpointEffect = 'read-query' | 'write-mutation' | 'unknown-side-effect';

export type RawCapturedExchange = Readonly<{
  exchangeId: string;
  observedAt: string;
  tier?: ExplorationTier;
  url: string;
  method: string;
  requestHeaders?: Readonly<Record<string, string>>;
  requestBody?: unknown;
  status: number;
  responseHeaders?: Readonly<Record<string, string>>;
  responseBody?: unknown;
  pageUrl?: string;
  pageTitle?: string;
}>;

export type RawDomSnapshot = Readonly<{
  snapshotId: string;
  observedAt: string;
  pageUrl: string;
  pageTitle?: string;
  headings?: readonly string[];
  tableHeaders?: readonly string[];
  statusBadges?: readonly string[];
  fieldLabels?: readonly string[];
  buttonLabels?: readonly string[];
  textExcerpts?: readonly string[];
}>;

export type StructuralSchemaNode = Readonly<{
  kind: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' | 'unknown';
  nullable?: boolean;
  properties?: Readonly<Record<string, StructuralSchemaNode>>;
  items?: StructuralSchemaNode;
  observedLength?: number;
  formatHint?: string;
  sampleValues?: readonly (string | number | boolean)[];
}>;

export type PaginationHint = Readonly<{
  style: 'page-number' | 'offset-limit' | 'cursor' | 'unknown';
  requestPageField?: string;
  requestSizeField?: string;
  requestCursorField?: string;
  responseItemsField?: string;
  responseTotalField?: string;
  responseHasMoreField?: string;
  responseNextCursorField?: string;
  observedItemCount?: number;
  observedTotal?: number;
  hasMoreObserved?: boolean;
}>;

export type EndpointClassification = Readonly<{
  tier: ExplorationTier;
  effect: EndpointEffect;
  readOnlyAdmissible: boolean;
  reason: string;
  suggestedOperationKey?: string;
}>;

export type SanitizedExchange = Readonly<{
  exchangeId: string;
  observedAt: string;
  tier: ExplorationTier;
  method: string;
  host: string;
  path: string;
  queryParams: Readonly<Record<string, string>>;
  redactedQueryKeys: readonly string[];
  redactedHeaders: readonly string[];
  redactedBodyPaths: readonly string[];
  requestContentType?: string;
  requestSchema?: StructuralSchemaNode;
  status: number;
  responseContentType?: string;
  responseSchema?: StructuralSchemaNode;
  paginationHint?: PaginationHint;
  pagePath?: string;
  pageTitle?: string;
  classification: EndpointClassification;
}>;

export type SanitizedDomClue = Readonly<{
  snapshotId: string;
  observedAt: string;
  pageHost: string;
  pagePath: string;
  pageTitle?: string;
  headings: readonly string[];
  tableHeaders: readonly string[];
  statusBadges: readonly string[];
  fieldLabels: readonly string[];
  buttonLabels: readonly string[];
  redactedCount: number;
}>;

export type FieldSemanticRole =
  | 'id'
  | 'display-id'
  | 'title'
  | 'status'
  | 'date'
  | 'owner'
  | 'relation-ref'
  | 'task-type'
  | 'pagination'
  | 'other';

export type FieldSemanticClue = Readonly<{
  operationKey: string;
  fieldPath: string;
  kind: StructuralSchemaNode['kind'];
  formatHint?: string;
  possibleRole: FieldSemanticRole;
  sampleValues?: readonly (string | number | boolean)[];
  matchedDomLabels: readonly string[];
  requiresHumanConfirmation: boolean;
}>;

export type AuthChannelHint = Readonly<{
  detectedMode: AdapterAuthMode;
  evidence: readonly string[];
  cookieObservedLocally: boolean;
}>;

export type L1ProbeRequest = Readonly<{
  method: string;
  url: string;
  body?: unknown;
}>;

export type L1ProbeDecision = Readonly<{
  allowed: boolean;
  tier: ExplorationTier;
  reason: string;
  operationKey?: string;
  host?: string;
  path?: string;
}>;

export type L2ConfirmationReceipt = Readonly<{
  confirmedBy: string;
  confirmedAt: string;
  endpointKey: string;
  reason: string;
}>;

export type L2WriteGuardDecision = Readonly<{
  allowed: boolean;
  tier: 'L2-write-guard';
  effect: EndpointEffect;
  endpointKey: string;
  admittedToReadOnlySync: false;
  reason: string;
  confirmation?: L2ConfirmationReceipt;
}>;

export type BlockedEndpointRecord = Readonly<{
  method: string;
  host: string;
  path: string;
  tier: 'L2-write-guard';
  effect: 'write-mutation' | 'unknown-side-effect';
  reason: string;
  admittedToReadOnlySync: false;
}>;

export type SanitizedObservationBundle = Readonly<{
  formatVersion: typeof OBSERVATION_BUNDLE_FORMAT_VERSION;
  bundleId: string;
  capturedAt: string;
  targetOriginHost: string;
  platformLabel?: string;
  targetPlatformVersion?: string;
  authHint: AuthChannelHint;
  exchanges: readonly SanitizedExchange[];
  domClues: readonly SanitizedDomClue[];
  candidateOperations: readonly OperationDeclaration[];
  blockedEndpoints: readonly BlockedEndpointRecord[];
  fieldClues: readonly FieldSemanticClue[];
  sanitizationSummary: Readonly<{
    strippedHeaderCount: number;
    strippedQueryParamCount: number;
    strippedBodyPathCount: number;
    strippedDomValueCount: number;
    verifiedZeroSecrets: true;
  }>;
  digest: string;
}>;

export type ExportSanitizedBundleInput = Readonly<{
  bundleId: string;
  capturedAt: string;
  targetOriginHost: string;
  platformLabel?: string;
  targetPlatformVersion?: string;
  authHint: AuthChannelHint;
  exchanges: readonly SanitizedExchange[];
  domClues: readonly SanitizedDomClue[];
  candidateOperations?: readonly OperationDeclaration[];
  blockedEndpoints?: readonly BlockedEndpointRecord[];
  fieldClues?: readonly FieldSemanticClue[];
}>;

export type BrowserExplorationEngineOptions = Readonly<{
  bundleId?: string;
  targetOriginHost: string;
  allowedHosts: readonly string[];
  platformLabel?: string;
  targetPlatformVersion?: string;
  maxL1Probes?: number;
  clock?: () => string;
}>;

export type BrowserExplorationEngine = Readonly<{
  recordPassiveExchange(raw: RawCapturedExchange): SanitizedExchange;
  recordDomSnapshot(raw: RawDomSnapshot): SanitizedDomClue;
  evaluateL1Probe(request: L1ProbeRequest): L1ProbeDecision;
  recordL1ProbeExchange(raw: RawCapturedExchange): AdapterResult<SanitizedExchange>;
  guardL2Action(request: L1ProbeRequest, confirmation?: L2ConfirmationReceipt): L2WriteGuardDecision;
  inferCandidateOperations(): readonly OperationDeclaration[];
  inferFieldClues(): readonly FieldSemanticClue[];
  exportBundle(): Promise<SanitizedObservationBundle>;
  getSummary(): Readonly<{
    l0Count: number;
    l1ProbeCount: number;
    l2BlockedCount: number;
    domSnapshotCount: number;
    candidateOperationKeys: readonly string[];
    authHint: AuthChannelHint;
  }>;
}>;

// ============================================================================
// Secret Detection & Sanitization Constants
// ============================================================================

const SENSITIVE_HEADER_KEYS = new Set([
  'cookie',
  'setcookie',
  'authorization',
  'proxyauthorization',
  'privatetoken',
  'xapikey',
  'xauthtoken',
  'xcsrftoken',
  'xxsrftoken',
  'xaccesstoken',
  'xsessiontoken',
  'xsessionid',
  'xgitlabtoken',
  'xjenkinscrumb',
  'jenkinscrumb',
  'crumb',
  'apikey',
  'token',
  'accesstoken',
  'refreshtoken',
  'session',
  'sessionid',
  'sid',
  'jsessionid'
]);

const SENSITIVE_KEY_TOKENS = [
  'password',
  'passwd',
  'secret',
  'token',
  'cookie',
  'authorization',
  'credential',
  'privatekey',
  'apikey',
  'sessionid',
  'xsrf',
  'csrf',
  'crumb',
  'jwt',
  'bearer',
  'pat',
  'signature'
];

const EXACT_SENSITIVE_KEYS = new Set([
  'sid',
  'jsessionid',
  'phpsessid',
  'sig',
  'auth',
  'key',
  'ticket',
  'sso'
]);

const SECRET_STRING_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /\bBasic\s+[A-Za-z0-9+/=]{8,}/i,
  /\b(?:ghp|gho|ghu|ghs|ghr|glpat)-[A-Za-z0-9_-]{10,}/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/,
  /(?:^|[;\s"'])(?:SID|JSESSIONID|PHPSESSID|SESSIONID|session_id|token)=[^;\s"']{4,}/i,
  /^[a-z]+:\/\/[^/\s:@]+:[^/\s@]+@/i,
  /[?&](?:token|access_token|api_key|apikey|secret|password|key|sig|sid|session)=[^&\s]+/i
];

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DISPLAY_CODE_RE = /^[A-Z][A-Z0-9_-]{1,15}-\d{1,8}$/;

const WRITE_PATH_SEGMENTS = new Set([
  'approve',
  'reject',
  'create',
  'add',
  'insert',
  'new',
  'update',
  'edit',
  'modify',
  'save',
  'submit',
  'delete',
  'remove',
  'destroy',
  'drop',
  'close',
  'reopen',
  'cancel',
  'assign',
  'transfer',
  'transition',
  'complete',
  'finish',
  'publish',
  'deploy',
  'trigger',
  'execute',
  'exec',
  'run',
  'start',
  'stop',
  'abort',
  'reset',
  'revoke',
  'grant',
  'merge',
  'commit',
  'push',
  'write',
  'mutate',
  'patch',
  'set',
  'enable',
  'disable',
  'archive',
  'unarchive',
  'lock',
  'unlock',
  'comment'
]);

const AUTH_PATH_SEGMENTS = new Set([
  'login',
  'logout',
  'signin',
  'signout',
  'sso',
  'oauth',
  'oauth2',
  'auth',
  'authenticate',
  'token',
  'session'
]);

const READ_QUERY_PATH_SEGMENTS = new Set([
  'query',
  'list',
  'search',
  'find',
  'fetch',
  'get',
  'read',
  'detail',
  'details',
  'info',
  'view',
  'page',
  'paginate',
  'summary',
  'count',
  'stat',
  'stats',
  'check',
  'describe',
  'lookup',
  'tree',
  'index',
  'filter',
  'graphql'
]);

const SAFE_SAMPLE_FIELD_HINTS = [
  'status',
  'state',
  'phase',
  'stage',
  'type',
  'kind',
  'category',
  'priority',
  'severity',
  'env',
  'environment',
  'role',
  'flow',
  'workflow',
  'result'
];

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveHeaderName(name: string): boolean {
  const normalized = normalizeKey(name);
  if (SENSITIVE_HEADER_KEYS.has(normalized)) return true;
  return SENSITIVE_KEY_TOKENS.some(token => normalized.includes(token));
}

function isSensitiveFieldName(name: string): boolean {
  const lower = name.toLowerCase();
  const normalized = normalizeKey(name);
  if (EXACT_SENSITIVE_KEYS.has(lower) || EXACT_SENSITIVE_KEYS.has(normalized)) return true;
  if (SENSITIVE_KEY_TOKENS.some(token => normalized.includes(token))) return true;
  return findForbiddenSecretPath({ [name]: 'placeholder' }) !== undefined;
}

function containsSecretValue(value: string): boolean {
  if (findForbiddenSecretPath(value) !== undefined) return true;
  for (const pattern of SECRET_STRING_PATTERNS) {
    if (pattern.test(value)) return true;
  }
  return false;
}

function parseUrlParts(rawUrl: string, fallbackHost = 'unknown.local'): Readonly<{
  host: string;
  path: string;
  searchParams: readonly (readonly [string, string])[];
}> {
  try {
    const parsed = rawUrl.startsWith('/')
      ? new URL(rawUrl, `http://${fallbackHost}`)
      : new URL(rawUrl);
    const params: [string, string][] = [];
    parsed.searchParams.forEach((value, key) => {
      params.push([key, value]);
    });
    return {
      host: parsed.host || fallbackHost,
      path: parsed.pathname || '/',
      searchParams: params
    };
  } catch {
    const [pathPart] = rawUrl.split('?');
    return {
      host: fallbackHost,
      path: pathPart.startsWith('/') ? pathPart : `/${pathPart}`,
      searchParams: []
    };
  }
}

function splitPathSegments(path: string): readonly string[] {
  return path
    .toLowerCase()
    .split('/')
    .map(seg => seg.trim())
    .filter(seg => seg.length > 0)
    .flatMap(seg => seg.split(/[-_.:]/).filter(Boolean));
}

export function suggestOperationKey(method: string, path: string): string {
  const cleanSegments = path
    .split('/')
    .map(seg => seg.trim())
    .filter(seg => seg.length > 0 && !/^\d+$/.test(seg) && !/^[a-f0-9-]{16,}$/i.test(seg))
    .map(seg => seg.replace(/[^A-Za-z0-9_-]/g, '').toLowerCase())
    .filter(Boolean);
  const base = cleanSegments.length > 0 ? cleanSegments.join('.') : `${method.toLowerCase()}.root`;
  const candidate = base.slice(0, 90);
  if (isValidIdentifier(candidate as unknown)) return candidate;
  const fallback = `op.${method.toLowerCase()}.${candidate.replace(/^[^A-Za-z0-9]+/, '')}`.slice(0, 90);
  return isValidIdentifier(fallback as unknown) ? fallback : `op.${method.toLowerCase()}`;
}

export function buildEndpointKey(method: string, host: string, path: string): string {
  const normalizedPath = parseUrlParts(path, host).path;
  return `${method.toUpperCase()} ${host.toLowerCase()}${normalizedPath}`;
}

function isGraphQlMutation(requestBody: unknown): boolean {
  if (!requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)) return false;
  const query = (requestBody as Record<string, unknown>).query;
  return typeof query === 'string' && /^\s*mutation\b/i.test(query);
}

/**
 * Classifies an observed or requested HTTP endpoint into L0/L1 read-query vs
 * L2 write-guard (mutation or unknown side-effect). Fails closed on ambiguous POSTs.
 */
export function classifyEndpoint(
  method: string,
  urlOrPath: string,
  requestBody?: unknown
): EndpointClassification {
  const upperMethod = method.toUpperCase();
  const { path } = parseUrlParts(urlOrPath);
  const segments = splitPathSegments(path);

  if (segments.some(seg => AUTH_PATH_SEGMENTS.has(seg))) {
    return Object.freeze({
      tier: 'L2-write-guard',
      effect: 'write-mutation',
      readOnlyAdmissible: false,
      reason: 'auth-session-endpoint-never-admitted-as-read-sync'
    });
  }

  if (upperMethod === 'PUT' || upperMethod === 'PATCH' || upperMethod === 'DELETE') {
    return Object.freeze({
      tier: 'L2-write-guard',
      effect: 'write-mutation',
      readOnlyAdmissible: false,
      reason: `http-method-${upperMethod.toLowerCase()}-is-write-mutation`
    });
  }

  if (upperMethod === 'HEAD' || upperMethod === 'OPTIONS') {
    return Object.freeze({
      tier: 'L0-passive',
      effect: 'read-query',
      readOnlyAdmissible: false,
      reason: `http-method-${upperMethod.toLowerCase()}-is-preflight-only`
    });
  }

  const writeHit = segments.find(seg => WRITE_PATH_SEGMENTS.has(seg));
  if (writeHit) {
    return Object.freeze({
      tier: 'L2-write-guard',
      effect: 'write-mutation',
      readOnlyAdmissible: false,
      reason: `path-contains-write-verb:${writeHit}`
    });
  }

  if (upperMethod === 'GET') {
    return Object.freeze({
      tier: 'L0-passive',
      effect: 'read-query',
      readOnlyAdmissible: true,
      reason: 'http-get-read-endpoint',
      suggestedOperationKey: suggestOperationKey(upperMethod, path)
    });
  }

  if (upperMethod === 'POST') {
    if (isGraphQlMutation(requestBody)) {
      return Object.freeze({
        tier: 'L2-write-guard',
        effect: 'write-mutation',
        readOnlyAdmissible: false,
        reason: 'graphql-mutation-blocked'
      });
    }
    const readHit = segments.find(seg => READ_QUERY_PATH_SEGMENTS.has(seg));
    if (readHit) {
      return Object.freeze({
        tier: 'L0-passive',
        effect: 'read-query',
        readOnlyAdmissible: true,
        reason: `http-post-read-query:${readHit}`,
        suggestedOperationKey: suggestOperationKey(upperMethod, path)
      });
    }
    return Object.freeze({
      tier: 'L2-write-guard',
      effect: 'unknown-side-effect',
      readOnlyAdmissible: false,
      reason: 'http-post-unknown-side-effect-default-blocked'
    });
  }

  return Object.freeze({
    tier: 'L2-write-guard',
    effect: 'unknown-side-effect',
    readOnlyAdmissible: false,
    reason: `unsupported-http-method:${upperMethod}`
  });
}

function isSafeSampleField(fieldName: string | undefined): boolean {
  if (!fieldName) return false;
  const normalized = normalizeKey(fieldName);
  return SAFE_SAMPLE_FIELD_HINTS.some(hint => normalized === hint || normalized.endsWith(hint) || normalized.startsWith(hint));
}

function isSafeSampleScalar(value: string | number | boolean): boolean {
  if (typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && Math.abs(value) < 1_000_000;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return false;
  if (containsSecretValue(trimmed) || EMAIL_PATTERN.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  return true;
}

function inferStringFormatHint(value: string): string | undefined {
  if (ISO_DATETIME_RE.test(value)) return 'iso-datetime';
  if (DATE_ONLY_RE.test(value)) return 'iso-date';
  if (DISPLAY_CODE_RE.test(value)) return 'display-code';
  return undefined;
}

function mergeSampleValues(
  a: readonly (string | number | boolean)[] | undefined,
  b: readonly (string | number | boolean)[] | undefined
): readonly (string | number | boolean)[] | undefined {
  const combined = [...(a ?? []), ...(b ?? [])];
  if (combined.length === 0) return undefined;
  const seen = new Set<string>();
  const unique: (string | number | boolean)[] = [];
  for (const item of combined) {
    const key = `${typeof item}:${String(item)}`;
    if (!seen.has(key) && unique.length < 8) {
      seen.add(key);
      unique.push(item);
    }
  }
  return Object.freeze(unique);
}

function mergeSchemas(a: StructuralSchemaNode, b: StructuralSchemaNode): StructuralSchemaNode {
  if (a.kind === 'null' && b.kind !== 'null') return Object.freeze({ ...b, nullable: true });
  if (b.kind === 'null' && a.kind !== 'null') return Object.freeze({ ...a, nullable: true });
  if (a.kind !== b.kind) {
    return Object.freeze({
      kind: 'unknown',
      nullable: Boolean(a.nullable || b.nullable) || undefined
    });
  }
  if (a.kind === 'object' && b.kind === 'object') {
    const mergedProps: Record<string, StructuralSchemaNode> = {};
    const keys = new Set([...Object.keys(a.properties ?? {}), ...Object.keys(b.properties ?? {})]);
    for (const key of [...keys].sort()) {
      const pa = a.properties?.[key];
      const pb = b.properties?.[key];
      if (pa && pb) mergedProps[key] = mergeSchemas(pa, pb);
      else if (pa) mergedProps[key] = pa;
      else if (pb) mergedProps[key] = pb;
    }
    return Object.freeze({
      kind: 'object',
      nullable: Boolean(a.nullable || b.nullable) || undefined,
      properties: Object.freeze(mergedProps)
    });
  }
  if (a.kind === 'array' && b.kind === 'array') {
    const items = a.items && b.items ? mergeSchemas(a.items, b.items) : (a.items ?? b.items);
    return Object.freeze({
      kind: 'array',
      nullable: Boolean(a.nullable || b.nullable) || undefined,
      items,
      observedLength: Math.max(a.observedLength ?? 0, b.observedLength ?? 0)
    });
  }
  return Object.freeze({
    kind: a.kind,
    nullable: Boolean(a.nullable || b.nullable) || undefined,
    formatHint: a.formatHint === b.formatHint ? a.formatHint : (a.formatHint ?? b.formatHint),
    sampleValues: mergeSampleValues(a.sampleValues, b.sampleValues)
  });
}

function buildSanitizedSchema(
  value: unknown,
  path: string,
  redactedPaths: string[],
  fieldName?: string,
  depth = 0
): StructuralSchemaNode | undefined {
  if (depth > 8) return Object.freeze({ kind: 'unknown' });
  if (value === undefined) return undefined;
  if (value === null) return Object.freeze({ kind: 'null', nullable: true });
  if (typeof value === 'boolean') {
    return Object.freeze({
      kind: 'boolean',
      sampleValues: isSafeSampleField(fieldName) ? Object.freeze([value]) : undefined
    });
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return Object.freeze({ kind: 'unknown' });
    return Object.freeze({
      kind: 'number',
      formatHint: isSafeSampleField(fieldName) ? 'numeric-code' : undefined,
      sampleValues: isSafeSampleField(fieldName) && isSafeSampleScalar(value) ? Object.freeze([value]) : undefined
    });
  }
  if (typeof value === 'string') {
    if (containsSecretValue(value)) {
      redactedPaths.push(path);
      return undefined;
    }
    const formatHint = inferStringFormatHint(value);
    const sampleValues = isSafeSampleField(fieldName) && isSafeSampleScalar(value)
      ? Object.freeze([value.trim()])
      : undefined;
    return Object.freeze({
      kind: 'string',
      formatHint,
      sampleValues
    });
  }
  if (Array.isArray(value)) {
    let itemSchema: StructuralSchemaNode | undefined;
    const sampleLimit = Math.min(value.length, 25);
    for (let i = 0; i < sampleLimit; i += 1) {
      const next = buildSanitizedSchema(value[i], `${path}[${i}]`, redactedPaths, fieldName, depth + 1);
      if (next) itemSchema = itemSchema ? mergeSchemas(itemSchema, next) : next;
    }
    return Object.freeze({
      kind: 'array',
      items: itemSchema,
      observedLength: value.length
    });
  }
  if (typeof value === 'object') {
    const props: Record<string, StructuralSchemaNode> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const childPath = `${path}.${key}`;
      if (isSensitiveFieldName(key)) {
        redactedPaths.push(childPath);
        continue;
      }
      const childSchema = buildSanitizedSchema(child, childPath, redactedPaths, key, depth + 1);
      if (childSchema) props[key] = childSchema;
    }
    return Object.freeze({
      kind: 'object',
      properties: Object.freeze(props)
    });
  }
  return Object.freeze({ kind: 'unknown' });
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function findMatchingKey(record: Record<string, unknown> | undefined, candidates: readonly string[]): string | undefined {
  if (!record) return undefined;
  const normalizedMap = new Map<string, string>();
  for (const key of Object.keys(record)) normalizedMap.set(normalizeKey(key), key);
  for (const candidate of candidates) {
    const hit = normalizedMap.get(normalizeKey(candidate));
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/**
 * Infers pagination metadata from request query/body and response structure
 * without copying any raw entity payloads.
 */
export function inferPaginationHint(
  requestBody: unknown,
  queryParams: Readonly<Record<string, string>>,
  responseBody: unknown
): PaginationHint | undefined {
  const reqObj = asRecord(requestBody);
  const combinedReq: Record<string, unknown> = { ...queryParams, ...(reqObj ?? {}) };

  const requestPageField = findMatchingKey(combinedReq, ['page', 'pageNo', 'pageNum', 'pageIndex', 'currentPage']);
  const requestSizeField = findMatchingKey(combinedReq, ['pageSize', 'perPage', 'per_page', 'size', 'limit']);
  const requestOffsetField = findMatchingKey(combinedReq, ['offset', 'skip', 'start']);
  const requestCursorField = findMatchingKey(combinedReq, ['cursor', 'pageToken', 'nextToken', 'after']);

  const resObj = asRecord(responseBody);
  const nestedData = asRecord(resObj?.data) ?? asRecord(resObj?.result);
  const itemCandidates = ['items', 'list', 'records', 'rows', 'content', 'results', 'entries', 'data'];
  const preferredWrapperKeys = ['data', 'result', 'envelope', 'payload', 'body', 'response'];

  type NestedContainerEntry = {
    prefix: string;
    qualifyFields: boolean;
    obj: Record<string, unknown>;
  };

  const nestedWrappers: NestedContainerEntry[] = [];
  if (resObj) {
    const seenObjs = new Set<Record<string, unknown>>();
    const OrderedKeys = [
      ...preferredWrapperKeys.filter(k => Object.prototype.hasOwnProperty.call(resObj, k)),
      ...Object.keys(resObj).filter(k => !preferredWrapperKeys.includes(k))
    ];
    for (const key of OrderedKeys) {
      const child = asRecord(resObj[key]);
      if (!child || seenObjs.has(child)) continue;
      seenObjs.add(child);
      const isLegacyUnqualifiedMeta = key === 'page' || key === 'pagination' || key === 'meta';
      const isStandardDataWrapper = key === 'data' || key === 'result';
      nestedWrappers.push({
        prefix: key,
        qualifyFields: !isLegacyUnqualifiedMeta && !isStandardDataWrapper,
        obj: child
      });
      for (const [subKey, subVal] of Object.entries(child)) {
        const subObj = asRecord(subVal);
        if (subObj && !seenObjs.has(subObj)) {
          seenObjs.add(subObj);
          nestedWrappers.push({
            prefix: `${key}.${subKey}`,
            qualifyFields: true,
            obj: subObj
          });
        }
      }
    }
  }

  let responseItemsField: string | undefined;
  let observedItemCount: number | undefined;
  let matchedItemsWrapper: NestedContainerEntry | undefined;
  if (Array.isArray(responseBody)) {
    responseItemsField = '$';
    observedItemCount = responseBody.length;
  } else if (resObj) {
    for (const key of itemCandidates) {
      if (Array.isArray(resObj[key])) {
        responseItemsField = key;
        observedItemCount = (resObj[key] as unknown[]).length;
        break;
      }
    }
    if (!responseItemsField) {
      for (const wrapper of nestedWrappers) {
        for (const key of itemCandidates) {
          if (Array.isArray(wrapper.obj[key])) {
            responseItemsField = `${wrapper.prefix}.${key}`;
            observedItemCount = (wrapper.obj[key] as unknown[]).length;
            matchedItemsWrapper = wrapper;
            break;
          }
        }
        if (responseItemsField) break;
      }
    }
    if (!responseItemsField) {
      for (const [key, val] of Object.entries(resObj)) {
        if (Array.isArray(val) && val.some(item => Boolean(asRecord(item)))) {
          responseItemsField = key;
          observedItemCount = val.length;
          break;
        }
      }
    }
    if (!responseItemsField) {
      for (const wrapper of nestedWrappers) {
        for (const [key, val] of Object.entries(wrapper.obj)) {
          if (Array.isArray(val) && val.some(item => Boolean(asRecord(item)))) {
            responseItemsField = `${wrapper.prefix}.${key}`;
            observedItemCount = val.length;
            matchedItemsWrapper = wrapper;
            break;
          }
        }
        if (responseItemsField) break;
      }
    }
  }

  const metaCandidates: NestedContainerEntry[] = [
    ...(resObj ? [{ prefix: '', qualifyFields: false, obj: resObj }] : []),
    ...(asRecord(resObj?.page) ? [{ prefix: 'page', qualifyFields: false, obj: asRecord(resObj?.page)! }] : []),
    ...(asRecord(resObj?.pagination) ? [{ prefix: 'pagination', qualifyFields: false, obj: asRecord(resObj?.pagination)! }] : []),
    ...(asRecord(resObj?.meta) ? [{ prefix: 'meta', qualifyFields: false, obj: asRecord(resObj?.meta)! }] : []),
    ...(nestedData ? [{ prefix: resObj?.data ? 'data' : 'result', qualifyFields: false, obj: nestedData }] : []),
    ...(matchedItemsWrapper ? [matchedItemsWrapper] : []),
    ...nestedWrappers
  ];

  const findInMetaContainers = (
    candidates: readonly string[]
  ): { fieldName: string; rawValue: unknown } | undefined => {
    for (const container of metaCandidates) {
      const hit = findMatchingKey(container.obj, candidates);
      if (hit !== undefined) {
        const fieldName = container.qualifyFields && container.prefix
          ? `${container.prefix}.${hit}`
          : hit;
        return { fieldName, rawValue: container.obj[hit] };
      }
    }
    return undefined;
  };

  const totalHit = findInMetaContainers(['total', 'totalCount', 'totalElements', 'totalRecords', 'totalEstimate', 'count']);
  const hasMoreHit = findInMetaContainers(['hasMore', 'hasNext', 'hasNextPage', 'more']);
  const nextCursorHit = findInMetaContainers(['nextCursor', 'nextPageToken', 'nextToken', 'nextPage', 'next_page']);

  const totalKey = totalHit?.fieldName;
  const hasMoreKey = hasMoreHit?.fieldName;
  const nextCursorKey = nextCursorHit?.fieldName;

  const rawTotal = totalHit?.rawValue;
  const observedTotal = typeof rawTotal === 'number' && Number.isFinite(rawTotal) ? rawTotal : undefined;

  const rawHasMore = hasMoreHit?.rawValue;
  const rawNextCursor = nextCursorHit?.rawValue;
  const cursorImpliesMore =
    typeof rawNextCursor === 'string'
      ? rawNextCursor.trim().length > 0
      : (rawNextCursor === null ? false : undefined);
  const hasMoreObserved = typeof rawHasMore === 'boolean'
    ? rawHasMore
    : (cursorImpliesMore !== undefined
      ? cursorImpliesMore
      : (observedTotal !== undefined && observedItemCount !== undefined ? observedTotal > observedItemCount : undefined));

  let style: PaginationHint['style'] = 'unknown';
  if (requestCursorField || nextCursorKey) style = 'cursor';
  else if (requestPageField) style = 'page-number';
  else if (requestOffsetField) style = 'offset-limit';
  else if (requestSizeField && (observedTotal !== undefined || hasMoreObserved !== undefined)) style = 'page-number';

  if (
    style === 'unknown' &&
    !responseItemsField &&
    observedTotal === undefined &&
    hasMoreObserved === undefined
  ) {
    return undefined;
  }

  return Object.freeze({
    style,
    requestPageField,
    requestSizeField,
    requestCursorField,
    responseItemsField,
    responseTotalField: totalKey,
    responseHasMoreField: hasMoreKey,
    responseNextCursorField: nextCursorKey,
    observedItemCount,
    observedTotal,
    hasMoreObserved
  });
}

function extractContentType(headers: Readonly<Record<string, string>> | undefined): string | undefined {
  if (!headers) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'content-type') return value.split(';')[0]?.trim().toLowerCase();
  }
  return undefined;
}

function tryParseJsonBody(body: unknown): unknown {
  if (typeof body !== 'string') return body;
  const trimmed = body.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return body;
  try {
    return JSON.parse(trimmed);
  } catch {
    return body;
  }
}

/**
 * Sanitizes a single captured HTTP exchange:
 * - Strips Cookie, Set-Cookie, Authorization, PRIVATE-TOKEN, and all secret headers.
 * - Strips secret query params and secret JSON body keys/values.
 * - Replaces raw request/response payloads with pure structural schemas and pagination hints.
 */
export function sanitizeExchange(
  raw: RawCapturedExchange,
  options?: Readonly<{ defaultHost?: string }>
): SanitizedExchange {
  const { host, path, searchParams } = parseUrlParts(raw.url, options?.defaultHost ?? 'unknown.local');
  const method = raw.method.toUpperCase();
  const parsedRequestBody = tryParseJsonBody(raw.requestBody);
  const parsedResponseBody = tryParseJsonBody(raw.responseBody);

  const redactedHeaders: string[] = [];
  for (const headerName of Object.keys(raw.requestHeaders ?? {})) {
    if (isSensitiveHeaderName(headerName)) redactedHeaders.push(`request:${headerName.toLowerCase()}`);
  }
  for (const headerName of Object.keys(raw.responseHeaders ?? {})) {
    if (isSensitiveHeaderName(headerName)) redactedHeaders.push(`response:${headerName.toLowerCase()}`);
  }

  const queryParams: Record<string, string> = {};
  const redactedQueryKeys: string[] = [];
  for (const [key, value] of searchParams) {
    if (isSensitiveFieldName(key) || containsSecretValue(value)) {
      redactedQueryKeys.push(key);
    } else {
      queryParams[key] = /^\d+$/.test(value) ? 'number' : (DATE_ONLY_RE.test(value) ? 'iso-date' : 'string');
    }
  }

  const redactedBodyPaths: string[] = [];
  const requestSchema = parsedRequestBody !== undefined
    ? buildSanitizedSchema(parsedRequestBody, '$.request', redactedBodyPaths)
    : undefined;
  const responseSchema = parsedResponseBody !== undefined
    ? buildSanitizedSchema(parsedResponseBody, '$.response', redactedBodyPaths)
    : undefined;

  const classification = classifyEndpoint(method, `${path}`, parsedRequestBody);
  const tier: ExplorationTier = raw.tier === 'L1-read-probe'
    ? (classification.readOnlyAdmissible ? 'L1-read-probe' : 'L2-write-guard')
    : (classification.tier === 'L2-write-guard' ? 'L2-write-guard' : 'L0-passive');

  const paginationHint = classification.readOnlyAdmissible
    ? inferPaginationHint(parsedRequestBody, queryParams, parsedResponseBody)
    : undefined;

  const pageParts = raw.pageUrl ? parseUrlParts(raw.pageUrl, host) : undefined;
  const safePageTitle = raw.pageTitle && !containsSecretValue(raw.pageTitle) && !EMAIL_PATTERN.test(raw.pageTitle)
    ? raw.pageTitle.trim().slice(0, 80)
    : undefined;

  return Object.freeze({
    exchangeId: raw.exchangeId,
    observedAt: raw.observedAt,
    tier,
    method,
    host,
    path,
    queryParams: Object.freeze(queryParams),
    redactedQueryKeys: Object.freeze([...new Set(redactedQueryKeys)].sort()),
    redactedHeaders: Object.freeze([...new Set(redactedHeaders)].sort()),
    redactedBodyPaths: Object.freeze([...new Set(redactedBodyPaths)].sort()),
    requestContentType: extractContentType(raw.requestHeaders),
    requestSchema,
    status: raw.status,
    responseContentType: extractContentType(raw.responseHeaders),
    responseSchema,
    paginationHint,
    pagePath: pageParts?.path,
    pageTitle: safePageTitle,
    classification
  });
}

function sanitizeDomStrings(items: readonly string[] | undefined): Readonly<{ kept: readonly string[]; redacted: number }> {
  if (!items || items.length === 0) return { kept: Object.freeze([]), redacted: 0 };
  const kept: string[] = [];
  const seen = new Set<string>();
  let redacted = 0;
  for (const raw of items) {
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;
    if (trimmed.length > 64 || containsSecretValue(trimmed) || EMAIL_PATTERN.test(trimmed)) {
      redacted += 1;
      continue;
    }
    if (!seen.has(trimmed) && kept.length < 40) {
      seen.add(trimmed);
      kept.push(trimmed);
    }
  }
  return { kept: Object.freeze(kept), redacted };
}

export function sanitizeDomSnapshot(raw: RawDomSnapshot): SanitizedDomClue {
  const { host, path } = parseUrlParts(raw.pageUrl);
  const headings = sanitizeDomStrings(raw.headings);
  const tableHeaders = sanitizeDomStrings(raw.tableHeaders);
  const statusBadges = sanitizeDomStrings(raw.statusBadges);
  const fieldLabels = sanitizeDomStrings(raw.fieldLabels);
  const buttonLabels = sanitizeDomStrings(raw.buttonLabels);
  let redactedCount = headings.redacted + tableHeaders.redacted + statusBadges.redacted +
    fieldLabels.redacted + buttonLabels.redacted;

  let safeTitle: string | undefined;
  if (raw.pageTitle) {
    const trimmed = raw.pageTitle.replace(/\s+/g, ' ').trim();
    if (trimmed.length > 0 && trimmed.length <= 80 && !containsSecretValue(trimmed) && !EMAIL_PATTERN.test(trimmed)) {
      safeTitle = trimmed;
    } else if (trimmed.length > 0) {
      redactedCount += 1;
    }
  }

  return Object.freeze({
    snapshotId: raw.snapshotId,
    observedAt: raw.observedAt,
    pageHost: host,
    pagePath: path,
    pageTitle: safeTitle,
    headings: headings.kept,
    tableHeaders: tableHeaders.kept,
    statusBadges: statusBadges.kept,
    fieldLabels: fieldLabels.kept,
    buttonLabels: buttonLabels.kept,
    redactedCount
  });
}

// ============================================================================
// Candidate Operation Admission & Field Clue Inference
// ============================================================================

export function admitOperationsForReadOnlySync(
  candidates: readonly Readonly<{
    key: string;
    method: string;
    readOnly?: boolean;
    path?: string;
    description?: string;
  }>[]
): Readonly<{
  admitted: readonly OperationDeclaration[];
  rejected: readonly Readonly<{ key: string; reason: string }>[];
}> {
  const admitted: OperationDeclaration[] = [];
  const rejected: { key: string; reason: string }[] = [];
  const seenKeys = new Set<string>();

  for (const candidate of candidates) {
    const key = candidate.key;
    if (!isValidIdentifier(key)) {
      rejected.push(Object.freeze({ key: String(key), reason: 'invalid-operation-key' }));
      continue;
    }
    if (seenKeys.has(key)) {
      rejected.push(Object.freeze({ key, reason: 'duplicate-operation-key' }));
      continue;
    }
    if (candidate.readOnly !== true) {
      rejected.push(Object.freeze({ key, reason: 'not-read-only' }));
      continue;
    }
    const upperMethod = candidate.method.toUpperCase();
    if (!['GET', 'POST', 'GRAPHQL', 'ICAL', 'CUSTOM_READ'].includes(upperMethod)) {
      rejected.push(Object.freeze({ key, reason: `forbidden-sync-method:${upperMethod}` }));
      continue;
    }
    if (candidate.path !== undefined) {
      const cls = classifyEndpoint(upperMethod, candidate.path);
      if (!cls.readOnlyAdmissible || cls.tier === 'L2-write-guard') {
        rejected.push(Object.freeze({ key, reason: `l2-write-guard-rejected:${cls.reason}` }));
        continue;
      }
    }
    seenKeys.add(key);
    admitted.push(Object.freeze({
      key,
      method: upperMethod as OperationDeclaration['method'],
      readOnly: true,
      description: candidate.description
    }));
  }

  return Object.freeze({
    admitted: Object.freeze(admitted),
    rejected: Object.freeze(rejected)
  });
}

function classifyFieldRole(fieldName: string, node: StructuralSchemaNode): FieldSemanticRole {
  const normalized = normalizeKey(fieldName);
  if (['page', 'pageno', 'pagenum', 'pagesize', 'total', 'totalcount', 'hasmore', 'nextcursor'].includes(normalized)) {
    return 'pagination';
  }
  if (normalized === 'id' || normalized.endsWith('id') && !normalized.includes('req') && !normalized.includes('owner') && !normalized.includes('assignee') && !normalized.includes('display')) {
    return 'id';
  }
  if (normalized === 'code' || normalized === 'key' || normalized.includes('displayid') || normalized.endsWith('no') || node.formatHint === 'display-code') {
    return 'display-id';
  }
  if (normalized.includes('req') || normalized.includes('requirement') || normalized.includes('parent') || normalized.includes('story') || normalized.includes('linked')) {
    return 'relation-ref';
  }
  if (normalized.includes('tasktype') || normalized.includes('itemtype') || normalized === 'type' || normalized === 'category' || normalized === 'kind') {
    return 'task-type';
  }
  if (normalized.includes('status') || normalized.includes('state') || normalized.includes('phase') || normalized.includes('stage')) {
    return 'status';
  }
  if (normalized.includes('date') || normalized.includes('time') || normalized.endsWith('at') || normalized.includes('deadline') || node.formatHint === 'iso-date' || node.formatHint === 'iso-datetime') {
    return 'date';
  }
  if (normalized.includes('title') || normalized.includes('name') || normalized.includes('summary') || normalized.includes('subject')) {
    return 'title';
  }
  if (normalized.includes('owner') || normalized.includes('assignee') || normalized.includes('author') || normalized.includes('creator') || normalized.includes('handler')) {
    return 'owner';
  }
  return 'other';
}

const ROLE_DOM_KEYWORDS: Readonly<Record<FieldSemanticRole, readonly string[]>> = {
  id: ['id', '编号'],
  'display-id': ['编号', '单号', 'code', 'key', 'id', '需求号', '任务号'],
  title: ['标题', '名称', 'title', 'name', '需求', '任务'],
  status: ['状态', '阶段', 'status', 'state', 'phase', '进度'],
  date: ['日期', '时间', '排期', '计划', '发版', '上线', '截止', 'date', 'deadline', 'plan'],
  owner: ['负责人', '处理人', '经办人', '创建人', 'owner', 'assignee'],
  'relation-ref': ['关联', '所属需求', '需求编号', 'requirement', 'parent'],
  'task-type': ['类型', '分类', '待办类型', 'type', 'category'],
  pagination: [],
  other: []
};

function matchDomLabelsForRole(
  fieldName: string,
  role: FieldSemanticRole,
  domPool: readonly string[]
): readonly string[] {
  const keywords = [fieldName.toLowerCase(), ...(ROLE_DOM_KEYWORDS[role] ?? [])];
  const matches: string[] = [];
  for (const label of domPool) {
    const lower = label.toLowerCase();
    if (keywords.some(kw => kw.length >= 2 && lower.includes(kw))) {
      matches.push(label);
    }
  }
  return Object.freeze([...new Set(matches)].slice(0, 6));
}

function extractItemObjectProperties(schema: StructuralSchemaNode | undefined): Readonly<Record<string, StructuralSchemaNode>> | undefined {
  if (!schema) return undefined;
  if (schema.kind === 'array' && schema.items?.kind === 'object') return schema.items.properties;
  if (schema.kind === 'object' && schema.properties) {
    const wellKnownItemKeys = ['items', 'list', 'records', 'rows', 'content', 'results', 'entries', 'data'];
    const preferredContainers = ['data', 'result', 'envelope', 'payload', 'body', 'response'];

    for (const key of wellKnownItemKeys) {
      const child = schema.properties[key];
      if (child?.kind === 'array' && child.items?.kind === 'object') return child.items.properties;
    }

    const orderedContainerKeys = [
      ...preferredContainers.filter(k => Object.prototype.hasOwnProperty.call(schema.properties, k)),
      ...Object.keys(schema.properties).filter(k => !preferredContainers.includes(k))
    ];

    const findArrayObjectPropsInObject = (
      node: StructuralSchemaNode,
      depth: number
    ): Readonly<Record<string, StructuralSchemaNode>> | undefined => {
      if (node.kind === 'array' && node.items?.kind === 'object') {
        return node.items.properties;
      }
      if (node.kind !== 'object' || !node.properties || depth > 2) return undefined;

      for (const key of wellKnownItemKeys) {
        const child = node.properties[key];
        if (child?.kind === 'array' && child.items?.kind === 'object') {
          return child.items.properties;
        }
      }
      for (const child of Object.values(node.properties)) {
        if (child?.kind === 'array' && child.items?.kind === 'object') {
          return child.items.properties;
        }
      }
      for (const child of Object.values(node.properties)) {
        if (child?.kind === 'object') {
          const deeper = findArrayObjectPropsInObject(child, depth + 1);
          if (deeper) return deeper;
        }
      }
      return undefined;
    };

    for (const containerKey of orderedContainerKeys) {
      const containerNode = schema.properties[containerKey];
      if (!containerNode) continue;
      const found = findArrayObjectPropsInObject(containerNode, 1);
      if (found) return found;
    }

    return schema.properties;
  }
  return undefined;
}

function inferFieldCluesFromData(
  exchanges: readonly SanitizedExchange[],
  domClues: readonly SanitizedDomClue[]
): readonly FieldSemanticClue[] {
  const domPool = [...new Set(domClues.flatMap(clue => [
    ...clue.tableHeaders,
    ...clue.fieldLabels,
    ...clue.statusBadges
  ]))];

  // Merge structural field schemas across all observed exchanges (L0 + L1 pages) per operationKey
  // so page-2+ enum values (e.g. ST_UNKNOWN_99) and nullable fields (e.g. null dates) are preserved!
  const mergedFieldsByOp = new Map<string, Map<string, StructuralSchemaNode>>();
  for (const ex of exchanges) {
    if (!ex.classification.readOnlyAdmissible || !ex.classification.suggestedOperationKey) continue;
    const opKey = ex.classification.suggestedOperationKey;
    const props = extractItemObjectProperties(ex.responseSchema);
    if (!props) continue;

    let fieldMap = mergedFieldsByOp.get(opKey);
    if (!fieldMap) {
      fieldMap = new Map<string, StructuralSchemaNode>();
      mergedFieldsByOp.set(opKey, fieldMap);
    }
    for (const [fieldName, node] of Object.entries(props)) {
      const prev = fieldMap.get(fieldName);
      fieldMap.set(fieldName, prev ? mergeSchemas(prev, node) : node);
    }
  }

  const clues: FieldSemanticClue[] = [];
  for (const [opKey, fieldMap] of mergedFieldsByOp.entries()) {
    for (const [fieldName, node] of fieldMap.entries()) {
      const possibleRole = classifyFieldRole(fieldName, node);
      const matchedDomLabels = matchDomLabelsForRole(fieldName, possibleRole, domPool);
      const requiresHumanConfirmation = ['status', 'date', 'relation-ref', 'owner', 'task-type'].includes(possibleRole);
      clues.push(Object.freeze({
        operationKey: opKey,
        fieldPath: fieldName,
        kind: node.kind,
        formatHint: node.formatHint,
        possibleRole,
        sampleValues: node.sampleValues,
        matchedDomLabels,
        requiresHumanConfirmation
      }));
    }
  }
  return Object.freeze(clues);
}

// ============================================================================
// Offline Sanitized Observation Bundle Export / Import
// ============================================================================

export async function computeObservationBundleDigest(
  bundleWithoutDigest: Omit<SanitizedObservationBundle, 'digest'>
): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalStableJson(bundleWithoutDigest));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex}`;
}

function findSecretValuePath(value: unknown, path = '$'): string | undefined {
  if (typeof value === 'string') {
    return containsSecretValue(value) ? path : undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findSecretValuePath(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return undefined;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const hit = findSecretValuePath(child, `${path}.${key}`);
    if (hit) return hit;
  }
  return undefined;
}

function assertBundleZeroSecrets(payload: unknown): Readonly<{ ok: true } | { ok: false; reason: string }> {
  const secretPath = findForbiddenSecretPath(payload);
  if (secretPath) return { ok: false, reason: `forbidden-secret-path:${secretPath}` };

  const valueHit = findSecretValuePath(payload);
  if (valueHit) return { ok: false, reason: `forbidden-secret-value:${valueHit}` };

  const serialized = canonicalStableJson(payload);
  for (const pattern of SECRET_STRING_PATTERNS) {
    if (pattern.test(serialized)) {
      return { ok: false, reason: 'forbidden-secret-pattern-in-bundle' };
    }
  }
  return { ok: true };
}

export async function exportSanitizedBundle(
  input: ExportSanitizedBundleInput
): Promise<SanitizedObservationBundle> {
  if (!isValidIdentifier(input.bundleId)) {
    throw new Error(`Invalid observation bundleId: ${input.bundleId}`);
  }
  if (!isValidAllowedHost(input.targetOriginHost)) {
    throw new Error(`Invalid targetOriginHost: ${input.targetOriginHost}`);
  }

  const readOnlyCandidates = input.candidateOperations
    ? admitOperationsForReadOnlySync(input.candidateOperations).admitted
    : admitOperationsForReadOnlySync(
        input.exchanges
          .filter(ex => ex.classification.readOnlyAdmissible && ex.classification.suggestedOperationKey)
          .map(ex => ({
            key: ex.classification.suggestedOperationKey as string,
            method: ex.method,
            readOnly: true,
            path: ex.path,
            description: `Observed ${ex.method} ${ex.path} (${ex.tier})`
          }))
      ).admitted;

  const blockedMap = new Map<string, BlockedEndpointRecord>();
  for (const record of input.blockedEndpoints ?? []) {
    blockedMap.set(buildEndpointKey(record.method, record.host, record.path), Object.freeze({
      ...record,
      tier: 'L2-write-guard',
      admittedToReadOnlySync: false
    }));
  }
  for (const ex of input.exchanges) {
    if (ex.classification.tier === 'L2-write-guard' || !ex.classification.readOnlyAdmissible) {
      if (ex.classification.effect === 'write-mutation' || ex.classification.effect === 'unknown-side-effect') {
        const key = buildEndpointKey(ex.method, ex.host, ex.path);
        if (!blockedMap.has(key)) {
          blockedMap.set(key, Object.freeze({
            method: ex.method,
            host: ex.host,
            path: ex.path,
            tier: 'L2-write-guard',
            effect: ex.classification.effect,
            reason: ex.classification.reason,
            admittedToReadOnlySync: false
          }));
        }
      }
    }
  }

  const fieldClues = input.fieldClues ?? inferFieldCluesFromData(input.exchanges, input.domClues);

  const strippedHeaderCount = input.exchanges.reduce((sum, ex) => sum + ex.redactedHeaders.length, 0);
  const strippedQueryParamCount = input.exchanges.reduce((sum, ex) => sum + ex.redactedQueryKeys.length, 0);
  const strippedBodyPathCount = input.exchanges.reduce((sum, ex) => sum + ex.redactedBodyPaths.length, 0);
  const strippedDomValueCount = input.domClues.reduce((sum, clue) => sum + clue.redactedCount, 0);

  const bodyWithoutDigest: Omit<SanitizedObservationBundle, 'digest'> = Object.freeze({
    formatVersion: OBSERVATION_BUNDLE_FORMAT_VERSION,
    bundleId: input.bundleId,
    capturedAt: input.capturedAt,
    targetOriginHost: input.targetOriginHost,
    ...(input.platformLabel ? { platformLabel: input.platformLabel } : {}),
    ...(input.targetPlatformVersion ? { targetPlatformVersion: input.targetPlatformVersion } : {}),
    authHint: Object.freeze({
      detectedMode: input.authHint.detectedMode,
      evidence: Object.freeze([...input.authHint.evidence]),
      cookieObservedLocally: input.authHint.cookieObservedLocally
    }),
    exchanges: Object.freeze([...input.exchanges]),
    domClues: Object.freeze([...input.domClues]),
    candidateOperations: readOnlyCandidates,
    blockedEndpoints: Object.freeze([...blockedMap.values()]),
    fieldClues: Object.freeze([...fieldClues]),
    sanitizationSummary: Object.freeze({
      strippedHeaderCount,
      strippedQueryParamCount,
      strippedBodyPathCount,
      strippedDomValueCount,
      verifiedZeroSecrets: true
    })
  });

  const secretCheck = assertBundleZeroSecrets(bodyWithoutDigest);
  if (!secretCheck.ok) {
    throw new Error(`Sanitized observation bundle failed zero-secret gate: ${secretCheck.reason}`);
  }

  const digest = await computeObservationBundleDigest(bodyWithoutDigest);
  return Object.freeze({
    ...bodyWithoutDigest,
    digest
  });
}

export async function importSanitizedBundle(
  input: string | unknown
): Promise<AdapterResult<SanitizedObservationBundle>> {
  let parsed: unknown;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input);
    } catch {
      return { ok: false, error: { code: 'invalid-data', message: 'Malformed observation bundle JSON' } };
    }
  } else {
    parsed = input;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: { code: 'invalid-data', message: 'Observation bundle must be an object' } };
  }

  const candidate = parsed as Partial<SanitizedObservationBundle>;
  if (candidate.formatVersion !== OBSERVATION_BUNDLE_FORMAT_VERSION) {
    return { ok: false, error: { code: 'invalid-data', message: 'Unsupported observation bundle formatVersion' } };
  }
  if (!isValidIdentifier(candidate.bundleId) || !isValidAllowedHost(candidate.targetOriginHost)) {
    return { ok: false, error: { code: 'invalid-data', message: 'Invalid bundleId or targetOriginHost' } };
  }
  if (!isValidSha256Digest(candidate.digest)) {
    return { ok: false, error: { code: 'invalid-data', message: 'Missing or invalid bundle SHA-256 digest' } };
  }
  if (!Array.isArray(candidate.exchanges) || !Array.isArray(candidate.domClues) ||
      !Array.isArray(candidate.candidateOperations) || !Array.isArray(candidate.blockedEndpoints) ||
      !Array.isArray(candidate.fieldClues)) {
    return { ok: false, error: { code: 'invalid-data', message: 'Missing required bundle arrays' } };
  }

  for (const op of candidate.candidateOperations) {
    if (!op || op.readOnly !== true || !isValidIdentifier(op.key) ||
        !['GET', 'POST', 'GRAPHQL', 'ICAL', 'CUSTOM_READ'].includes(op.method)) {
      return { ok: false, error: { code: 'invalid-data', message: 'Non-read-only or invalid candidate operation in bundle' } };
    }
  }
  for (const blocked of candidate.blockedEndpoints) {
    if (!blocked || blocked.tier !== 'L2-write-guard' || blocked.admittedToReadOnlySync !== false) {
      return { ok: false, error: { code: 'invalid-data', message: 'Invalid L2 blocked endpoint record in bundle' } };
    }
  }

  const { digest, ...withoutDigest } = candidate as SanitizedObservationBundle;
  const secretCheck = assertBundleZeroSecrets(withoutDigest);
  if (!secretCheck.ok) {
    return {
      ok: false,
      error: { code: 'invalid-data', message: `Observation bundle rejected: ${secretCheck.reason}` }
    };
  }

  let computedDigest: string;
  try {
    computedDigest = await computeObservationBundleDigest(withoutDigest);
  } catch (error) {
    return {
      ok: false,
      error: { code: 'invalid-data', message: error instanceof Error ? error.message : 'Digest computation failed' }
    };
  }
  if (computedDigest !== digest) {
    return {
      ok: false,
      error: { code: 'invalid-data', message: 'Observation bundle digest mismatch (tampered or corrupted)' }
    };
  }

  return { ok: true, value: Object.freeze(candidate as SanitizedObservationBundle) };
}

// ============================================================================
// Stateful L0 / L1 / L2 Browser Exploration Engine
// ============================================================================

export function createBrowserExplorationEngine(
  options: BrowserExplorationEngineOptions
): BrowserExplorationEngine {
  if (!isValidAllowedHost(options.targetOriginHost)) {
    throw new Error(`Invalid targetOriginHost: ${options.targetOriginHost}`);
  }
  if (!Array.isArray(options.allowedHosts) || options.allowedHosts.length === 0 ||
      options.allowedHosts.some(host => !isValidAllowedHost(host))) {
    throw new Error('allowedHosts must be a non-empty list of valid hostnames');
  }

  const allowedHostSet = new Set(options.allowedHosts.map(h => h.toLowerCase()));
  const maxL1Probes = options.maxL1Probes ?? 16;
  const clock = options.clock ?? (() => new Date().toISOString());
  const bundleId = options.bundleId ?? `obs.${options.targetOriginHost.replace(/[^A-Za-z0-9.-]/g, '_')}`;

  const exchanges: SanitizedExchange[] = [];
  const domClues: SanitizedDomClue[] = [];
  const observedL0ReadKeys = new Map<string, string>(); // endpointKey -> suggestedOperationKey
  const blockedEndpoints = new Map<string, BlockedEndpointRecord>();
  const authEvidence = new Set<string>();
  let cookieObservedLocally = false;
  let tokenHeaderObserved = false;
  let l0Count = 0;
  let l1ProbeCount = 0;

  function updateAuthEvidence(raw: RawCapturedExchange): void {
    const reqHeaders = Object.keys(raw.requestHeaders ?? {}).map(k => k.toLowerCase());
    const resHeaders = Object.keys(raw.responseHeaders ?? {}).map(k => k.toLowerCase());
    if (reqHeaders.includes('cookie') || resHeaders.includes('set-cookie')) {
      cookieObservedLocally = true;
      authEvidence.add('browser-cookie-header-observed-locally');
    }
    if (reqHeaders.includes('authorization') || reqHeaders.includes('private-token') || reqHeaders.includes('x-api-key')) {
      tokenHeaderObserved = true;
      authEvidence.add('token-header-observed-locally');
    }
  }

  function currentAuthHint(): AuthChannelHint {
    if (cookieObservedLocally) {
      return Object.freeze({
        detectedMode: 'browser-session',
        evidence: Object.freeze([...authEvidence].sort()),
        cookieObservedLocally: true
      });
    }
    if (tokenHeaderObserved) {
      return Object.freeze({
        detectedMode: 'token',
        evidence: Object.freeze([...authEvidence].sort()),
        cookieObservedLocally: false
      });
    }
    return Object.freeze({
      detectedMode: 'public',
      evidence: Object.freeze(authEvidence.size > 0 ? [...authEvidence].sort() : ['no-auth-header-observed']),
      cookieObservedLocally: false
    });
  }

  function recordBlocked(
    method: string,
    host: string,
    path: string,
    effect: 'write-mutation' | 'unknown-side-effect',
    reason: string
  ): void {
    const key = buildEndpointKey(method, host, path);
    if (!blockedEndpoints.has(key)) {
      blockedEndpoints.set(key, Object.freeze({
        method: method.toUpperCase(),
        host: host.toLowerCase(),
        path,
        tier: 'L2-write-guard',
        effect,
        reason,
        admittedToReadOnlySync: false
      }));
    }
  }

  function recordPassiveExchange(raw: RawCapturedExchange): SanitizedExchange {
    updateAuthEvidence(raw);
    const sanitized = sanitizeExchange({ ...raw, tier: 'L0-passive' }, { defaultHost: options.targetOriginHost });
    exchanges.push(sanitized);
    l0Count += 1;

    const endpointKey = buildEndpointKey(sanitized.method, sanitized.host, sanitized.path);
    if (sanitized.classification.readOnlyAdmissible && sanitized.classification.suggestedOperationKey &&
        allowedHostSet.has(sanitized.host.toLowerCase())) {
      observedL0ReadKeys.set(endpointKey, sanitized.classification.suggestedOperationKey);
    } else if (sanitized.classification.effect !== 'read-query') {
      recordBlocked(
        sanitized.method,
        sanitized.host,
        sanitized.path,
        sanitized.classification.effect,
        sanitized.classification.reason
      );
    }
    return sanitized;
  }

  function recordDomSnapshot(raw: RawDomSnapshot): SanitizedDomClue {
    const clue = sanitizeDomSnapshot(raw);
    domClues.push(clue);
    return clue;
  }

  function evaluateL1Probe(request: L1ProbeRequest): L1ProbeDecision {
    const { host, path } = parseUrlParts(request.url, options.targetOriginHost);
    const upperMethod = request.method.toUpperCase();
    const normalizedHost = host.toLowerCase();

    if (!allowedHostSet.has(normalizedHost)) {
      return Object.freeze({
        allowed: false,
        tier: 'L1-read-probe',
        host: normalizedHost,
        path,
        reason: `host-not-in-allowedHosts:${normalizedHost}`
      });
    }

    const classification = classifyEndpoint(upperMethod, path, request.body);
    if (!classification.readOnlyAdmissible || classification.tier === 'L2-write-guard') {
      const effect = classification.effect === 'read-query' ? 'unknown-side-effect' : classification.effect;
      recordBlocked(upperMethod, normalizedHost, path, effect, classification.reason);
      return Object.freeze({
        allowed: false,
        tier: 'L2-write-guard',
        host: normalizedHost,
        path,
        reason: `l2-write-guard-blocked:${classification.reason}`
      });
    }

    const endpointKey = buildEndpointKey(upperMethod, normalizedHost, path);
    const observedOpKey = observedL0ReadKeys.get(endpointKey);
    if (!observedOpKey) {
      return Object.freeze({
        allowed: false,
        tier: 'L1-read-probe',
        host: normalizedHost,
        path,
        reason: 'endpoint-not-observed-in-l0-passive-capture'
      });
    }

    if (l1ProbeCount >= maxL1Probes) {
      return Object.freeze({
        allowed: false,
        tier: 'L1-read-probe',
        host: normalizedHost,
        path,
        reason: `l1-probe-budget-exhausted:${maxL1Probes}`
      });
    }

    return Object.freeze({
      allowed: true,
      tier: 'L1-read-probe',
      host: normalizedHost,
      path,
      operationKey: observedOpKey,
      reason: 'l1-allowlisted-read-probe-approved'
    });
  }

  function recordL1ProbeExchange(raw: RawCapturedExchange): AdapterResult<SanitizedExchange> {
    const decision = evaluateL1Probe({
      method: raw.method,
      url: raw.url,
      body: tryParseJsonBody(raw.requestBody)
    });
    if (!decision.allowed) {
      return {
        ok: false,
        error: { code: 'forbidden', message: decision.reason }
      };
    }
    updateAuthEvidence(raw);
    const sanitized = sanitizeExchange({ ...raw, tier: 'L1-read-probe' }, { defaultHost: options.targetOriginHost });
    exchanges.push(sanitized);
    l1ProbeCount += 1;
    return { ok: true, value: sanitized };
  }

  function guardL2Action(
    request: L1ProbeRequest,
    confirmation?: L2ConfirmationReceipt
  ): L2WriteGuardDecision {
    const { host, path } = parseUrlParts(request.url, options.targetOriginHost);
    const upperMethod = request.method.toUpperCase();
    const normalizedHost = host.toLowerCase();
    const endpointKey = buildEndpointKey(upperMethod, normalizedHost, path);
    const classification = classifyEndpoint(upperMethod, path, request.body);
    const effect = classification.effect === 'read-query' ? 'unknown-side-effect' : classification.effect;

    recordBlocked(upperMethod, normalizedHost, path, effect, classification.reason);

    if (!allowedHostSet.has(normalizedHost)) {
      return Object.freeze({
        allowed: false,
        tier: 'L2-write-guard',
        effect,
        endpointKey,
        admittedToReadOnlySync: false,
        reason: `host-not-in-allowedHosts:${normalizedHost}`
      });
    }

    const hasValidConfirmation = Boolean(
      confirmation &&
      confirmation.endpointKey === endpointKey &&
      typeof confirmation.confirmedBy === 'string' &&
      confirmation.confirmedBy.trim().length > 0 &&
      typeof confirmation.confirmedAt === 'string' &&
      confirmation.confirmedAt.trim().length > 0 &&
      typeof confirmation.reason === 'string' &&
      confirmation.reason.trim().length > 0
    );

    if (!hasValidConfirmation) {
      return Object.freeze({
        allowed: false,
        tier: 'L2-write-guard',
        effect,
        endpointKey,
        admittedToReadOnlySync: false,
        reason: 'l2-write-blocked-requires-explicit-human-confirmation'
      });
    }

    return Object.freeze({
      allowed: true,
      tier: 'L2-write-guard',
      effect,
      endpointKey,
      admittedToReadOnlySync: false,
      reason: 'l2-human-confirmed-one-off-never-admitted-to-read-sync',
      confirmation: Object.freeze({ ...confirmation! })
    });
  }

  function inferCandidateOperations(): readonly OperationDeclaration[] {
    const rawCandidates: { key: string; method: string; readOnly: true; path: string; description: string }[] = [];
    const seenEndpoints = new Set<string>();
    for (const ex of exchanges) {
      if (!ex.classification.readOnlyAdmissible || !ex.classification.suggestedOperationKey) continue;
      if (!allowedHostSet.has(ex.host.toLowerCase())) continue;
      const epKey = buildEndpointKey(ex.method, ex.host, ex.path);
      if (seenEndpoints.has(epKey)) continue;
      seenEndpoints.add(epKey);
      rawCandidates.push({
        key: ex.classification.suggestedOperationKey,
        method: ex.method,
        readOnly: true,
        path: ex.path,
        description: `Verified read-only ${ex.method} ${ex.path}`
      });
    }
    return admitOperationsForReadOnlySync(rawCandidates).admitted;
  }

  function inferFieldClues(): readonly FieldSemanticClue[] {
    return inferFieldCluesFromData(exchanges, domClues);
  }

  async function exportBundle(): Promise<SanitizedObservationBundle> {
    return exportSanitizedBundle({
      bundleId,
      capturedAt: clock(),
      targetOriginHost: options.targetOriginHost,
      platformLabel: options.platformLabel,
      targetPlatformVersion: options.targetPlatformVersion,
      authHint: currentAuthHint(),
      exchanges,
      domClues,
      candidateOperations: inferCandidateOperations(),
      blockedEndpoints: [...blockedEndpoints.values()],
      fieldClues: inferFieldClues()
    });
  }

  return Object.freeze({
    recordPassiveExchange,
    recordDomSnapshot,
    evaluateL1Probe,
    recordL1ProbeExchange,
    guardL2Action,
    inferCandidateOperations,
    inferFieldClues,
    exportBundle,
    getSummary() {
      return Object.freeze({
        l0Count,
        l1ProbeCount,
        l2BlockedCount: blockedEndpoints.size,
        domSnapshotCount: domClues.length,
        candidateOperationKeys: Object.freeze(inferCandidateOperations().map(op => op.key)),
        authHint: currentAuthHint()
      });
    }
  });
}
