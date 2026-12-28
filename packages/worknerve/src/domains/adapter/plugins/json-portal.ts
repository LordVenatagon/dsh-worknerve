import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath,
  type AdapterCapabilityKey,
  type AdapterPlugin,
  type RequirementCandidate,
  type SemanticMapper,
  type SourceConnector,
  type SourceTopologyInstance,
  type TaskCandidate
} from '@worknerve/contracts/adapter-sdk';

type JsonRecord = Readonly<Record<string, unknown>>;

export type DeclarativeTokenHeader = 'private-token' | 'bearer' | 'basic';

/**
 * Pure domain HTTP endpoint descriptor structurally identical to
 * `HttpOperationEndpoint` in `ScopedHttpTransport` (zero upward dependency).
 */
export type DeclarativeHttpEndpoint = Readonly<{
  method: 'GET' | 'POST';
  baseUrl: string;
  buildRequest: (params: Readonly<Record<string, unknown>>) => Readonly<{
    path: string;
    body?: string;
    contentType?: string;
    headers?: Readonly<Record<string, string>>;
  }>;
  tokenHeader?: DeclarativeTokenHeader;
  responseKind?: 'json' | 'text';
}>;

export type DeclarativeEndpointSpec = Readonly<{
  method: 'GET' | 'POST';
  baseUrl: string;
  path?: string;
  pathTemplate?: string;
  queryParams?: Readonly<Record<string, unknown>>;
  preserveQueryParams?: readonly string[];
  forwardUnconsumedQueryParams?: boolean;
  bodyDefaults?: Readonly<Record<string, unknown>>;
  bodyTemplate?: Readonly<Record<string, unknown>>;
  headers?: Readonly<Record<string, string>>;
  tokenHeader?: DeclarativeTokenHeader;
  responseKind?: 'json' | 'text';
}>;

export type DeclarativeInstanceEndpointSpec = Readonly<{
  baseUrl: string;
  pluginId: string;
  tokenHeader?: DeclarativeTokenHeader;
  path?: string;
  scopeConfig?: Readonly<Record<string, unknown>>;
}>;

export type DeclarativeScopeOperationSpec = Readonly<{
  operation: string;
  method?: 'GET' | 'POST';
  path: string;
  queryParams?: Readonly<Record<string, unknown>>;
  bodyTemplate?: Readonly<Record<string, unknown>>;
  bodyDefaults?: Readonly<Record<string, unknown>>;
  headers?: Readonly<Record<string, string>>;
  responseKind?: 'json' | 'text';
}>;

export type JsonPortalPluginOptions = Readonly<{
  pluginId: string;
  pluginVersion?: string;
  reqOpKey?: string;
  todoOpKey?: string;
  serverVersion?: string;
}>;

export type SyncUnitSpec = Readonly<{
  scopeKey: string;
  query: Readonly<Record<string, unknown>>;
}>;

export type SyncQueryOptions = Readonly<{
  nowIso?: string | (() => string);
  activeDemandIds?: readonly string[];
}>;

const MAX_DEMAND_DRIVEN_SEARCH_IDS = 20;

const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'authorization',
  'cookie',
  'cookies',
  'set-cookie',
  'private-token',
  'proxy-authorization',
  'host'
]);
const CALENDAR_LOOKBACK_DAYS = 30;
const CALENDAR_LOOKAHEAD_DAYS = 180;

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function sanitizeDeclarativeHeaders(
  rawHeaders: Readonly<Record<string, unknown>> | undefined
): Readonly<Record<string, string>> | undefined {
  if (!rawHeaders) return undefined;
  if (findForbiddenSecretPath(rawHeaders)) return undefined;
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    const trimmedKey = k.trim();
    if (!trimmedKey || /[\r\n\0]/.test(trimmedKey)) continue;
    if (FORBIDDEN_CUSTOM_HEADERS.has(trimmedKey.toLowerCase())) continue;
    if (typeof v === 'string' && v.trim().length > 0 && !/[\r\n\0]/.test(v)) {
      clean[trimmedKey] = v.trim();
    }
  }
  return Object.keys(clean).length > 0 ? Object.freeze(clean) : undefined;
}

function expandTemplatePath(
  template: string,
  params: Readonly<Record<string, unknown>>,
  consumedKeys?: Set<string>
): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_match, key: string) => {
    consumedKeys?.add(key);
    const value = params[key];
    return encodeURIComponent(value === undefined || value === null ? '' : String(value));
  });
}

function interpolateTemplateValue(
  template: unknown,
  params: Readonly<Record<string, unknown>>
): unknown {
  if (typeof template === 'string') {
    const exactMatch = /^\{([A-Za-z0-9_]+)\}$/.exec(template.trim());
    if (exactMatch) {
      const val = params[exactMatch[1]];
      return val !== undefined ? val : '';
    }
    return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, key: string) => {
      const val = params[key];
      return val === undefined || val === null ? '' : String(val);
    });
  }
  if (Array.isArray(template)) {
    return template.map(item => interpolateTemplateValue(item, params));
  }
  const rec = asRecord(template);
  if (rec) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (FORBIDDEN_PATH_SEGMENTS.has(k)) continue;
      out[k] = interpolateTemplateValue(v, params);
    }
    return out;
  }
  return template;
}

function appendQueryEntries(
  basePath: string,
  entries: readonly (readonly [string, string])[]
): string {
  if (entries.length === 0) return basePath;
  const qIndex = basePath.indexOf('?');
  const existingQuery = qIndex >= 0 ? basePath.slice(qIndex + 1) : '';
  const existingKeys = new Set(
    existingQuery
      .split('&')
      .map(pair => pair.split('=')[0]?.trim())
      .filter((k): k is string => Boolean(k))
  );
  const additions: string[] = [];
  for (const [key, value] of entries) {
    const encodedKey = encodeURIComponent(key);
    if (existingKeys.has(key) || existingKeys.has(encodedKey)) continue;
    existingKeys.add(key);
    additions.push(`${encodedKey}=${encodeURIComponent(value)}`);
  }
  if (additions.length === 0) return basePath;
  const sep = qIndex >= 0 ? (basePath.endsWith('?') || basePath.endsWith('&') ? '' : '&') : '?';
  return `${basePath}${sep}${additions.join('&')}`;
}

function isScalarQueryValue(val: unknown): val is string | number | boolean {
  return (
    (typeof val === 'string' && val.length > 0) ||
    (typeof val === 'number' && Number.isFinite(val)) ||
    typeof val === 'boolean'
  );
}

export function buildDeclarativeEndpoint(spec: DeclarativeEndpointSpec): DeclarativeHttpEndpoint {
  if (spec.method !== 'GET' && spec.method !== 'POST') {
    throw new Error(`Unsupported HTTP method in endpoint spec: ${String(spec.method)}`);
  }
  if (typeof spec.baseUrl !== 'string' || !/^https?:\/\//.test(spec.baseUrl)) {
    throw new Error(`Invalid baseUrl in endpoint spec: ${String(spec.baseUrl)}`);
  }
  const safeHeaders = sanitizeDeclarativeHeaders(spec.headers);

  return Object.freeze({
    method: spec.method,
    baseUrl: spec.baseUrl,
    ...(spec.tokenHeader ? { tokenHeader: spec.tokenHeader } : {}),
    ...(spec.responseKind ? { responseKind: spec.responseKind } : {}),
    buildRequest(params: Readonly<Record<string, unknown>>) {
      const consumedKeys = new Set<string>();
      const rawTemplate = spec.pathTemplate ?? (spec.path && /\{[A-Za-z0-9_]+\}/.test(spec.path) ? spec.path : undefined);
      let path = rawTemplate
        ? expandTemplatePath(rawTemplate, params, consumedKeys)
        : (spec.path ?? '/');

      if (spec.queryParams) {
        const staticAndTemplated: Array<readonly [string, string]> = [];
        for (const [qk, qv] of Object.entries(spec.queryParams)) {
          if (FORBIDDEN_PATH_SEGMENTS.has(qk)) continue;
          if (typeof qv === 'string' && /\{[A-Za-z0-9_]+\}/.test(qv)) {
            const interpolated = qv.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, pKey: string) => {
              consumedKeys.add(pKey);
              const pv = params[pKey];
              return pv === undefined || pv === null ? '' : String(pv);
            });
            if (interpolated.length > 0) staticAndTemplated.push([qk, interpolated]);
          } else if (isScalarQueryValue(qv)) {
            const runtimeOverride = params[qk];
            if (isScalarQueryValue(runtimeOverride)) {
              consumedKeys.add(qk);
              staticAndTemplated.push([qk, String(runtimeOverride)]);
            } else {
              staticAndTemplated.push([qk, String(qv)]);
            }
          }
        }
        path = appendQueryEntries(path, staticAndTemplated);
      }

      if (spec.method === 'GET') {
        const dynamicEntries: Array<readonly [string, string]> = [];
        if (spec.preserveQueryParams && spec.preserveQueryParams.length > 0) {
          for (const key of spec.preserveQueryParams) {
            if (consumedKeys.has(key)) continue;
            const val = params[key];
            if (isScalarQueryValue(val)) {
              consumedKeys.add(key);
              dynamicEntries.push([key, String(val)]);
            }
          }
        }
        if (spec.forwardUnconsumedQueryParams) {
          for (const [key, val] of Object.entries(params)) {
            if (consumedKeys.has(key) || FORBIDDEN_PATH_SEGMENTS.has(key) || key.startsWith('_')) continue;
            if (isScalarQueryValue(val)) {
              dynamicEntries.push([key, String(val)]);
            }
          }
        }
        path = appendQueryEntries(path, dynamicEntries);

        return Object.freeze({
          path,
          ...(safeHeaders ? { headers: safeHeaders } : {})
        });
      }

      // POST read-only query endpoint
      const templatedBody = spec.bodyTemplate
        ? (interpolateTemplateValue(spec.bodyTemplate, params) as Record<string, unknown>)
        : undefined;
      const merged = templatedBody
        ? { ...(spec.bodyDefaults ?? {}), ...templatedBody }
        : { ...(spec.bodyDefaults ?? {}), ...params };
      return Object.freeze({
        path,
        contentType: 'application/json',
        body: JSON.stringify(merged),
        ...(safeHeaders ? { headers: safeHeaders } : {})
      });
    }
  });
}

function parseDeclarativeOperationsConfig(
  rawOperations: unknown
): readonly DeclarativeScopeOperationSpec[] {
  if (!rawOperations) return [];
  const specs: DeclarativeScopeOperationSpec[] = [];

  const pushNormalized = (fallbackOpKey: string | undefined, rawEntry: unknown) => {
    if (typeof rawEntry === 'string' && fallbackOpKey && rawEntry.trim().startsWith('/')) {
      specs.push(Object.freeze({
        operation: fallbackOpKey.trim(),
        method: 'GET',
        path: rawEntry.trim()
      }));
      return;
    }
    const rec = asRecord(rawEntry);
    if (!rec) return;
    if (findForbiddenSecretPath(rec)) return;
    const opKey =
      asNonEmptyString(rec.operation) ??
      asNonEmptyString(rec.operationKey) ??
      asNonEmptyString(rec.key) ??
      fallbackOpKey?.trim();
    const rawPath = asNonEmptyString(rec.path) ?? asNonEmptyString(rec.pathTemplate);
    if (!opKey || !rawPath || !rawPath.startsWith('/')) return;
    if (rawPath.includes('..') || rawPath.includes('//') || rawPath.includes('\\')) return;
    const rawMethod = typeof rec.method === 'string' ? rec.method.trim().toUpperCase() : 'GET';
    if (rawMethod !== 'GET' && rawMethod !== 'POST') return;

    const queryParams = asRecord(rec.queryParams);
    const bodyTemplate = asRecord(rec.bodyTemplate);
    const bodyDefaults = asRecord(rec.bodyDefaults);
    const headers = sanitizeDeclarativeHeaders(asRecord(rec.headers));
    const responseKind = rec.responseKind === 'text' ? 'text' : rec.responseKind === 'json' ? 'json' : undefined;

    specs.push(Object.freeze({
      operation: opKey,
      method: rawMethod,
      path: rawPath,
      ...(queryParams ? { queryParams } : {}),
      ...(bodyTemplate ? { bodyTemplate } : {}),
      ...(bodyDefaults ? { bodyDefaults } : {}),
      ...(headers ? { headers } : {}),
      ...(responseKind ? { responseKind } : {})
    }));
  };

  if (Array.isArray(rawOperations)) {
    for (const item of rawOperations) {
      pushNormalized(undefined, item);
    }
  } else {
    const mapRec = asRecord(rawOperations);
    if (mapRec) {
      for (const [opKey, entry] of Object.entries(mapRec)) {
        if (FORBIDDEN_PATH_SEGMENTS.has(opKey)) continue;
        pushNormalized(opKey, entry);
      }
    }
  }

  return Object.freeze(specs);
}

export function expandPortalEndpoints(
  sourceInstanceId: string,
  baseUrl: string,
  scopeConfig?: Readonly<Record<string, unknown>>,
  tokenHeader?: DeclarativeTokenHeader
): Record<string, DeclarativeHttpEndpoint> {
  const out: Record<string, DeclarativeHttpEndpoint> = {};
  const reqCfg = asRecord(scopeConfig?.reqEndpoint);
  const todoCfg = asRecord(scopeConfig?.todoEndpoint);

  const reqMethod = reqCfg?.method === 'GET' ? 'GET' : 'POST';
  const reqPath = typeof reqCfg?.path === 'string' && reqCfg.path.startsWith('/') ? reqCfg.path : '/api/req/query';
  const reqQueryParams = asRecord(reqCfg?.queryParams);
  const reqBodyTemplate = asRecord(reqCfg?.bodyTemplate);
  const reqCursorParam = asNonEmptyString(reqCfg?.cursorParam);
  const reqBodyDefaults = asRecord(reqCfg?.bodyDefaults)
    ?? (reqMethod === 'POST' && !reqBodyTemplate
      ? (reqCursorParam ? { pageSize: 20 } : { page: 1, pageSize: 20 })
      : undefined);
  const reqHeaders = sanitizeDeclarativeHeaders(asRecord(reqCfg?.headers));

  const todoMethod = todoCfg?.method === 'GET' ? 'GET' : 'POST';
  const todoPath = typeof todoCfg?.path === 'string' && todoCfg.path.startsWith('/') ? todoCfg.path : '/api/todo/list';
  const todoQueryParams = asRecord(todoCfg?.queryParams);
  const todoBodyTemplate = asRecord(todoCfg?.bodyTemplate);
  const todoCursorParam = asNonEmptyString(todoCfg?.cursorParam);
  const todoBodyDefaults = asRecord(todoCfg?.bodyDefaults)
    ?? (todoMethod === 'POST' && !todoBodyTemplate
      ? (todoCursorParam ? { pageSize: 20 } : { page: 1, pageSize: 20 })
      : undefined);
  const todoHeaders = sanitizeDeclarativeHeaders(asRecord(todoCfg?.headers));

  out[`${sourceInstanceId}::portal.req.query`] = buildDeclarativeEndpoint({
    method: reqMethod,
    baseUrl,
    ...(tokenHeader ? { tokenHeader } : {}),
    path: reqPath,
    ...(reqQueryParams ? { queryParams: reqQueryParams } : {}),
    ...(reqMethod === 'GET'
      ? { preserveQueryParams: ['page', 'pageSize', ...(reqCursorParam ? [reqCursorParam] : ['cursor', 'pageToken'])] }
      : {}),
    ...(reqBodyDefaults ? { bodyDefaults: reqBodyDefaults } : {}),
    ...(reqBodyTemplate ? { bodyTemplate: reqBodyTemplate } : {}),
    ...(reqHeaders ? { headers: reqHeaders } : {})
  });
  out[`${sourceInstanceId}::portal.todo.list`] = buildDeclarativeEndpoint({
    method: todoMethod,
    baseUrl,
    ...(tokenHeader ? { tokenHeader } : {}),
    path: todoPath,
    ...(todoQueryParams ? { queryParams: todoQueryParams } : {}),
    ...(todoMethod === 'GET'
      ? { preserveQueryParams: ['page', 'pageSize', ...(todoCursorParam ? [todoCursorParam] : ['cursor', 'pageToken'])] }
      : {}),
    ...(todoBodyDefaults ? { bodyDefaults: todoBodyDefaults } : {}),
    ...(todoBodyTemplate ? { bodyTemplate: todoBodyTemplate } : {}),
    ...(todoHeaders ? { headers: todoHeaders } : {})
  });
  return out;
}

export function expandInstanceEndpoints(
  sourceInstanceId: string,
  spec: DeclarativeInstanceEndpointSpec
): Record<string, DeclarativeHttpEndpoint> {
  const out: Record<string, DeclarativeHttpEndpoint> = {};
  if (spec.pluginId === 'public.gitlab') {
    const tokenHeader = spec.tokenHeader ?? 'private-token';
    const perPage = typeof spec.scopeConfig?.perPage === 'number' && spec.scopeConfig.perPage > 0
      ? Math.min(100, Math.floor(spec.scopeConfig.perPage))
      : 10;
    const demandPerPage = typeof spec.scopeConfig?.perPage === 'number' && spec.scopeConfig.perPage > 0
      ? Math.min(100, Math.floor(spec.scopeConfig.perPage))
      : 20;
    const buildPageSuffix = (page: unknown): string => {
      if (typeof page === 'string' && page.trim().length > 0 && page.trim() !== '1') {
        return `&page=${encodeURIComponent(page.trim())}`;
      }
      if (typeof page === 'number' && Number.isSafeInteger(page) && page > 1) {
        return `&page=${page}`;
      }
      return '';
    };
    out[`${sourceInstanceId}::gitlab.version.read`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      path: '/api/v4/version'
    });
    out[`${sourceInstanceId}::gitlab.branches.list`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      pathTemplate: `/api/v4/projects/{project}/repository/branches?per_page=${perPage}&page={page}`
    });
    out[`${sourceInstanceId}::gitlab.merge_requests.list`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      pathTemplate: `/api/v4/projects/{project}/merge_requests?per_page=${perPage}&page={page}`
    });
    out[`${sourceInstanceId}::gitlab.commits.list`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      pathTemplate: `/api/v4/projects/{project}/repository/commits?all=true&per_page=${perPage}&page={page}`
    });
    out[`${sourceInstanceId}::gitlab.merge_requests.search`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: spec.baseUrl,
      tokenHeader,
      buildRequest(params: Readonly<Record<string, unknown>>) {
        const rawQuery = typeof params.query === 'string'
          ? params.query
          : (typeof params.search === 'string' ? params.search : '');
        return Object.freeze({
          path: `/api/v4/merge_requests?scope=all&search=${encodeURIComponent(rawQuery)}&per_page=${demandPerPage}${buildPageSuffix(params.page)}`
        });
      }
    });
    out[`${sourceInstanceId}::gitlab.merge_requests.mine`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: spec.baseUrl,
      tokenHeader,
      buildRequest(params: Readonly<Record<string, unknown>>) {
        return Object.freeze({
          path: `/api/v4/merge_requests?scope=assigned_to_me&state=opened&per_page=${demandPerPage}${buildPageSuffix(params.page)}`
        });
      }
    });
    out[`${sourceInstanceId}::gitlab.projects.list`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: spec.baseUrl,
      tokenHeader,
      buildRequest(params: Readonly<Record<string, unknown>>) {
        return Object.freeze({
          path: `/api/v4/projects?membership=true&simple=true&order_by=last_activity_at&per_page=${demandPerPage}${buildPageSuffix(params.page)}`
        });
      }
    });
  } else if (spec.pluginId === 'public.jenkins') {
    const tokenHeader = spec.tokenHeader ?? 'basic';
    const maxBuilds = typeof spec.scopeConfig?.maxBuilds === 'number' && spec.scopeConfig.maxBuilds > 0
      ? Math.min(100, Math.floor(spec.scopeConfig.maxBuilds))
      : 20;
    out[`${sourceInstanceId}::jenkins.info.read`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      path: '/api/json?tree=mode,jobs[name]'
    });
    out[`${sourceInstanceId}::jenkins.jobs.list`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      path: '/api/json?tree=jobs[name,url,color]'
    });
    out[`${sourceInstanceId}::jenkins.job.builds.list`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: spec.baseUrl,
      tokenHeader,
      buildRequest(params: Readonly<Record<string, unknown>>) {
        const rawJob = typeof params.job === 'string' ? params.job : 'default';
        const segments = rawJob.split('/').map(s => s.trim()).filter(Boolean);
        const jobPath = segments.length > 0
          ? segments.map(seg => `/job/${encodeURIComponent(seg)}`).join('')
          : '/job/default';
        return Object.freeze({
          path: `${jobPath}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]{0,${maxBuilds}}`
        });
      }
    });
  } else if (spec.pluginId === 'public.confluence') {
    const tokenHeader = spec.tokenHeader;
    const parsedBase = new URL(spec.baseUrl);
    const origin = parsedBase.origin;
    const rawPrefix = (spec.path ?? parsedBase.pathname).replace(/\/+$/, '');
    const prefix = rawPrefix === '/' ? '' : rawPrefix;
    out[`${sourceInstanceId}::confluence.spaces.list`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: origin,
      ...(tokenHeader ? { tokenHeader } : {}),
      buildRequest(params: Readonly<Record<string, unknown>>) {
        const limit = typeof params.limit === 'number' && params.limit > 0 ? Math.min(25, Math.floor(params.limit)) : 5;
        return Object.freeze({ path: `${prefix}/rest/api/space?limit=${limit}` });
      }
    });
    out[`${sourceInstanceId}::confluence.content.list`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: origin,
      ...(tokenHeader ? { tokenHeader } : {}),
      buildRequest(params: Readonly<Record<string, unknown>>) {
        const limit = typeof params.limit === 'number' && params.limit > 0 ? Math.min(25, Math.floor(params.limit)) : 10;
        const start = typeof params.start === 'string' && /^\d+$/.test(params.start) ? params.start : '0';
        const type = typeof params.type === 'string' && params.type.length > 0 ? encodeURIComponent(params.type) : 'page';
        const spaceKey = typeof params.spaceKey === 'string' && params.spaceKey.trim().length > 0
          ? `&spaceKey=${encodeURIComponent(params.spaceKey.trim())}`
          : '';
        return Object.freeze({
          path: `${prefix}/rest/api/content?type=${type}${spaceKey}&limit=${limit}&start=${start}&expand=version,space`
        });
      }
    });
  } else if (spec.pluginId === 'public.mattermost') {
    const tokenHeader = spec.tokenHeader ?? 'bearer';
    out[`${sourceInstanceId}::mattermost.system.ping`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      path: '/api/v4/system/ping'
    });
    out[`${sourceInstanceId}::mattermost.user.me`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      path: '/api/v4/users/me'
    });
    out[`${sourceInstanceId}::mattermost.channel.posts.list`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      tokenHeader,
      pathTemplate: '/api/v4/channels/{channelId}/posts?per_page={perPage}&page={page}'
    });
  } else if (spec.pluginId === 'public.ical') {
    out[`${sourceInstanceId}::calendar.feed.read`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      ...(spec.tokenHeader ? { tokenHeader: spec.tokenHeader } : {}),
      responseKind: 'text',
      path: spec.path ?? '/calendar.ics'
    });
  } else if (spec.pluginId.startsWith('enterprise.') || spec.pluginId === 'custom.rest-portal') {
    Object.assign(out, expandPortalEndpoints(sourceInstanceId, spec.baseUrl, spec.scopeConfig, spec.tokenHeader));
  }

  // P0-1.4: Layer any declarative `scopeConfig.operations` on top so L2 custom
  // TS/ESM connectors and extended enterprise plugins register trusted endpoints
  // generically without hardcoding operation keys!
  const customOps = parseDeclarativeOperationsConfig(spec.scopeConfig?.operations);
  for (const opSpec of customOps) {
    const method = opSpec.method ?? 'GET';
    out[`${sourceInstanceId}::${opSpec.operation}`] = buildDeclarativeEndpoint({
      method,
      baseUrl: spec.baseUrl,
      ...(spec.tokenHeader ? { tokenHeader: spec.tokenHeader } : {}),
      path: opSpec.path,
      ...(opSpec.queryParams ? { queryParams: opSpec.queryParams } : {}),
      ...(method === 'GET' ? { forwardUnconsumedQueryParams: true } : {}),
      ...(opSpec.bodyDefaults ? { bodyDefaults: opSpec.bodyDefaults } : {}),
      ...(opSpec.bodyTemplate ? { bodyTemplate: opSpec.bodyTemplate } : {}),
      ...(opSpec.headers ? { headers: opSpec.headers } : {}),
      ...(opSpec.responseKind ? { responseKind: opSpec.responseKind } : {})
    });
  }

  return out;
}

export function deriveBaseUrlFromTopology(inst: SourceTopologyInstance): string | undefined {
  const allowedLower = new Set(inst.allowedHosts.map(h => h.toLowerCase()));
  const declared = asNonEmptyString(inst.scopeConfig?.baseUrl);
  if (declared && /^https?:\/\//i.test(declared)) {
    try {
      const parsed = new URL(declared);
      if (allowedLower.has(parsed.host.toLowerCase())) {
        return declared.replace(/\/+$/, '');
      }
    } catch {
      return undefined;
    }
  }
  const firstHost = inst.allowedHosts[0];
  if (!firstHost) return undefined;
  const scheme = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(firstHost) ? 'http' : 'https';
  return `${scheme}://${firstHost}`;
}

/**
 * Derives trusted read-only HTTP endpoints for ANY topology instance, including:
 * - Official public plugins (`public.gitlab`, `public.jenkins`, `public.confluence`, `public.mattermost`, `public.ical`)
 * - Declarative enterprise portals (`enterprise.*`, `custom.rest-portal` with `reqEndpoint` / `todoEndpoint`)
 * - L2 custom TS/ESM connectors declaring `scopeConfig.operations` (array or record of operation specs)!
 */
export function deriveEndpointsForTopologyInstance(
  inst: SourceTopologyInstance
): Record<string, DeclarativeHttpEndpoint> {
  if (inst.pluginId === 'public.github' && !inst.scopeConfig?.operations) return {};
  const baseUrl = deriveBaseUrlFromTopology(inst);
  if (!baseUrl) return {};
  const rawTokenHeader = asNonEmptyString(inst.scopeConfig?.tokenHeader);
  const tokenHeader: DeclarativeTokenHeader | undefined =
    rawTokenHeader === 'private-token' || rawTokenHeader === 'bearer' || rawTokenHeader === 'basic'
      ? rawTokenHeader
      : (inst.pluginId === 'public.ical' && inst.authMode === 'token' ? 'bearer' : undefined);
  const path = asNonEmptyString(inst.scopeConfig?.path) ?? asNonEmptyString(inst.scopeConfig?.feedPath);

  return expandInstanceEndpoints(inst.sourceInstanceId, {
    baseUrl,
    pluginId: inst.pluginId,
    ...(tokenHeader ? { tokenHeader } : {}),
    ...(path ? { path } : {}),
    scopeConfig: inst.scopeConfig
  });
}

/**
 * Compiles a declarative `endpoints.json` configuration (supporting both
 * shorthand `instances` and explicit `"sourceInstanceId::operationKey"`
 * `endpoints`) into `ScopedHttpTransport`-compatible endpoints.
 */
export function compileDeclarativeEndpoints(
  rawConfig: unknown
): Readonly<Record<string, DeclarativeHttpEndpoint>> {
  const compiled: Record<string, DeclarativeHttpEndpoint> = {};
  const root = asRecord(rawConfig);
  if (!root) return Object.freeze(compiled);

  const instances = asRecord(root.instances);
  if (instances) {
    for (const [sourceInstanceId, rawInst] of Object.entries(instances)) {
      const inst = asRecord(rawInst);
      if (!inst || typeof inst.baseUrl !== 'string' || typeof inst.pluginId !== 'string') continue;
      const scopeConfig = asRecord(inst.scopeConfig);
      Object.assign(compiled, expandInstanceEndpoints(sourceInstanceId, {
        baseUrl: inst.baseUrl,
        pluginId: inst.pluginId,
        ...(inst.tokenHeader === 'private-token' || inst.tokenHeader === 'bearer' || inst.tokenHeader === 'basic'
          ? { tokenHeader: inst.tokenHeader } : {}),
        ...(typeof inst.path === 'string' ? { path: inst.path } : {}),
        ...(scopeConfig ? { scopeConfig } : {})
      }));
    }
  }

  const explicit = asRecord(root.endpoints) ?? (!instances ? root : undefined);
  if (explicit) {
    for (const [key, rawSpec] of Object.entries(explicit)) {
      if (!key.includes('::')) continue;
      const spec = asRecord(rawSpec);
      if (!spec || typeof spec.baseUrl !== 'string' || (spec.method !== 'GET' && spec.method !== 'POST')) continue;
      compiled[key] = buildDeclarativeEndpoint({
        method: spec.method,
        baseUrl: spec.baseUrl,
        ...(typeof spec.path === 'string' ? { path: spec.path } : {}),
        ...(typeof spec.pathTemplate === 'string' ? { pathTemplate: spec.pathTemplate } : {}),
        ...(asRecord(spec.queryParams) ? { queryParams: asRecord(spec.queryParams) } : {}),
        ...(Array.isArray(spec.preserveQueryParams)
          ? { preserveQueryParams: spec.preserveQueryParams.filter((x): x is string => typeof x === 'string') }
          : {}),
        ...(spec.tokenHeader === 'private-token' || spec.tokenHeader === 'bearer' || spec.tokenHeader === 'basic'
          ? { tokenHeader: spec.tokenHeader } : {}),
        ...(spec.responseKind === 'json' || spec.responseKind === 'text' ? { responseKind: spec.responseKind } : {}),
        ...(asRecord(spec.bodyDefaults) ? { bodyDefaults: asRecord(spec.bodyDefaults) } : {}),
        ...(asRecord(spec.bodyTemplate) ? { bodyTemplate: asRecord(spec.bodyTemplate) } : {}),
        ...(asRecord(spec.headers) ? { headers: asRecord(spec.headers) as Readonly<Record<string, string>> } : {})
      });
    }
  }

  return Object.freeze(compiled);
}

/**
 * Computes a dynamic rolling calendar window (`today - 30d .. today + 180d`)
 * anchored to an injected `nowIso` clock rather than hardcoded calendar years.
 */
export function computeDynamicCalendarWindow(
  nowIso?: string | (() => string),
  businessTimeZone?: string
): Readonly<{ from: string; through: string }> {
  const resolvedIso = typeof nowIso === 'function' ? nowIso() : nowIso;
  const parsedMs = resolvedIso ? Date.parse(resolvedIso) : Date.now();
  const baseMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();

  let todayDate: string | undefined;
  if (businessTimeZone) {
    try {
      todayDate = new Intl.DateTimeFormat('sv-SE', {
        timeZone: businessTimeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date(baseMs));
    } catch {
      todayDate = undefined;
    }
  }
  if (!todayDate || !/^\d{4}-\d{2}-\d{2}$/.test(todayDate)) {
    todayDate = new Date(baseMs).toISOString().slice(0, 10);
  }

  const anchorUtcMs = Date.parse(`${todayDate}T00:00:00Z`);
  const from = new Date(anchorUtcMs - CALENDAR_LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const through = new Date(anchorUtcMs + CALENDAR_LOOKAHEAD_DAYS * 86_400_000).toISOString().slice(0, 10);
  return Object.freeze({ from, through });
}

function hasExplicitGitLabProjects(cfg: Readonly<Record<string, unknown>>): boolean {
  if (typeof cfg.project === 'string' && cfg.project.trim().length > 0) return true;
  if (Array.isArray(cfg.projects) && cfg.projects.some(p => typeof p === 'string' && p.trim().length > 0)) {
    return true;
  }
  return false;
}

function resolveGitLabDemandOps(inst: SourceTopologyInstance): Readonly<{ canMine: boolean; canSearch: boolean }> {
  const ops = Array.isArray(inst.allowedOperations) && inst.allowedOperations.length > 0
    ? new Set(inst.allowedOperations)
    : undefined;
  return Object.freeze({
    canMine: !ops || ops.has('gitlab.merge_requests.mine'),
    canSearch: !ops || ops.has('gitlab.merge_requests.search')
  });
}

function normalizeBoundedDemandIds(
  primary?: readonly string[],
  secondary?: unknown
): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed) || out.length >= MAX_DEMAND_DRIVEN_SEARCH_IDS) return;
    seen.add(trimmed);
    out.push(trimmed);
  };
  if (Array.isArray(primary)) {
    for (const item of primary) push(item);
  }
  if (Array.isArray(secondary)) {
    for (const item of secondary) push(item);
  }
  return Object.freeze(out);
}

export function buildSyncQueryForInstance(
  inst: SourceTopologyInstance,
  capabilityKey: AdapterCapabilityKey,
  options?: SyncQueryOptions
): Readonly<Record<string, unknown>> {
  const cfg = inst.scopeConfig ?? {};
  if (capabilityKey === 'deployments.read') {
    const explicitJob = typeof cfg.job === 'string' && cfg.job.trim().length > 0 ? cfg.job.trim() : undefined;
    return Object.freeze({
      ...cfg,
      ...(explicitJob ? { job: explicitJob } : inst.pluginId === 'public.jenkins' ? {} : { job: 'default' }),
      environment: inst.environment ?? (typeof cfg.environment === 'string' ? cfg.environment : 'default')
    });
  }
  if (capabilityKey === 'code.read') {
    if (
      inst.pluginId === 'public.gitlab' &&
      !hasExplicitGitLabProjects(cfg) &&
      !asNonEmptyString(cfg.resource)
    ) {
      const { canMine, canSearch } = resolveGitLabDemandOps(inst);
      if (canMine) {
        return Object.freeze({ ...cfg, resource: 'my-mrs' });
      }
      if (canSearch) {
        const firstId = normalizeBoundedDemandIds(options?.activeDemandIds, cfg.demandIds)[0] ?? '';
        return Object.freeze({ ...cfg, resource: 'mr-search', search: firstId });
      }
    }
    return Object.freeze({
      ...cfg,
      project: typeof cfg.project === 'string' ? cfg.project : 'default',
      resource: typeof cfg.resource === 'string' ? cfg.resource : 'all'
    });
  }
  if (capabilityKey === 'calendar.read' || capabilityKey === 'calendar.subscribe') {
    const businessTimeZone = typeof cfg.businessTimeZone === 'string' ? cfg.businessTimeZone : undefined;
    const dynamicWindow = computeDynamicCalendarWindow(options?.nowIso, businessTimeZone);
    return Object.freeze({
      ...cfg,
      calendarRole: typeof cfg.calendarRole === 'string' ? cfg.calendarRole : 'public-statutory',
      from: typeof cfg.from === 'string' && cfg.from.trim().length > 0 ? cfg.from.trim() : dynamicWindow.from,
      through: typeof cfg.through === 'string' && cfg.through.trim().length > 0 ? cfg.through.trim() : dynamicWindow.through
    });
  }
  return Object.freeze({
    ...cfg,
    pageSize: typeof cfg.pageSize === 'number' && cfg.pageSize > 0 ? cfg.pageSize : 20
  });
}

export function expandSyncUnits(
  inst: SourceTopologyInstance,
  capKey: AdapterCapabilityKey,
  options?: SyncQueryOptions
): readonly SyncUnitSpec[] {
  const baseQuery = buildSyncQueryForInstance(inst, capKey, options);
  const cfg = inst.scopeConfig ?? {};

  if (capKey === 'code.read' && inst.pluginId === 'public.gitlab') {
    if (Array.isArray(cfg.projects)) {
      const projects = cfg.projects.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
      if (projects.length > 0) {
        return Object.freeze(projects.map(project => Object.freeze({
          scopeKey: `${inst.sourceInstanceId}::${project.trim()}`,
          query: Object.freeze({ ...baseQuery, project: project.trim() })
        })));
      }
    }
    if (!hasExplicitGitLabProjects(cfg) && !asNonEmptyString(cfg.resource)) {
      const { canMine, canSearch } = resolveGitLabDemandOps(inst);
      if (canMine || canSearch) {
        const units: SyncUnitSpec[] = [];
        if (canMine) {
          units.push(Object.freeze({
            scopeKey: `${inst.sourceInstanceId}::my-mrs`,
            query: Object.freeze({ ...cfg, resource: 'my-mrs' })
          }));
        }
        if (canSearch) {
          const demandIds = normalizeBoundedDemandIds(options?.activeDemandIds, cfg.demandIds);
          for (const demandId of demandIds) {
            units.push(Object.freeze({
              scopeKey: `${inst.sourceInstanceId}::mr-search::${demandId}`,
              query: Object.freeze({ ...cfg, resource: 'mr-search', search: demandId })
            }));
          }
          if (units.length === 0) {
            units.push(Object.freeze({
              scopeKey: `${inst.sourceInstanceId}::mr-search`,
              query: Object.freeze({ ...cfg, resource: 'mr-search', search: '' })
            }));
          }
        }
        return Object.freeze(units);
      }
    }
  }
  if (capKey === 'deployments.read' && inst.pluginId === 'public.jenkins' && Array.isArray(cfg.jobs)) {
    const jobs = cfg.jobs.filter((j): j is string => typeof j === 'string' && j.trim().length > 0);
    if (jobs.length > 0) {
      return Object.freeze(jobs.map(job => Object.freeze({
        scopeKey: `${inst.sourceInstanceId}::${job.trim()}`,
        query: Object.freeze({ ...baseQuery, job: job.trim() })
      })));
    }
  }
  if (capKey === 'requirements.read' && inst.pluginId === 'public.confluence' && Array.isArray(cfg.spaceKeys)) {
    const spaces = cfg.spaceKeys.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
    if (spaces.length > 0) {
      return Object.freeze(spaces.map(spaceKey => Object.freeze({
        scopeKey: `${inst.sourceInstanceId}::${spaceKey.trim()}`,
        query: Object.freeze({ ...baseQuery, spaceKey: spaceKey.trim() })
      })));
    }
  }
  if (capKey === 'tasks.read' && inst.pluginId === 'public.mattermost' && Array.isArray(cfg.channelIds)) {
    const channels = cfg.channelIds.filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
    if (channels.length > 0) {
      return Object.freeze(channels.map(channelId => Object.freeze({
        scopeKey: `${inst.sourceInstanceId}::${channelId.trim()}`,
        query: Object.freeze({ ...baseQuery, channelId: channelId.trim() })
      })));
    }
  }

  return Object.freeze([Object.freeze({ scopeKey: inst.sourceInstanceId, query: baseQuery })]);
}

function readByPath(obj: unknown, pathSpec: string | undefined): unknown {
  if (!pathSpec || obj === null || obj === undefined) return undefined;
  const parts = pathSpec.split('.').map(s => s.trim()).filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (FORBIDDEN_PATH_SEGMENTS.has(part)) return undefined;
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function extractItemsArray(payload: unknown, body: unknown, itemsPath: string | undefined): readonly unknown[] {
  if (itemsPath) {
    const fromPayload = readByPath(payload, itemsPath);
    if (Array.isArray(fromPayload)) return fromPayload;
    const fromBody = readByPath(body, itemsPath);
    return Array.isArray(fromBody) ? fromBody : [];
  }
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(body)) return body;
  const candidates = [
    'items',
    'data.items',
    'data.records',
    'records',
    'list',
    'data.list',
    'results',
    'envelope.records',
    'envelope.items',
    'envelope.list',
    'result.records',
    'result.items',
    'payload.records',
    'payload.items'
  ];
  for (const candidate of candidates) {
    const foundPayload = readByPath(payload, candidate);
    if (Array.isArray(foundPayload)) return foundPayload;
    const foundBody = readByPath(body, candidate);
    if (Array.isArray(foundBody)) return foundBody;
  }
  return [];
}

function readMappedString(
  rec: Readonly<Record<string, unknown>>,
  fieldPath: string | undefined,
  fallbacks: readonly string[]
): string | undefined {
  if (fieldPath) {
    const val = readByPath(rec, fieldPath);
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    return undefined;
  }
  for (const fb of fallbacks) {
    const val = readByPath(rec, fb);
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return undefined;
}

function resolveDeclarativeState(
  rawStatus: unknown,
  statusMap: Readonly<Record<string, unknown>> | undefined,
  defaults: Readonly<{ doneCode: number; testingCode?: number; defaultPhase: string }>
): Readonly<{ phase?: string; completion: 'not-complete' | 'complete' | 'cancelled' | 'unknown'; sourceState?: string }> {
  const key = rawStatus !== undefined && rawStatus !== null ? String(rawStatus).trim() : '';
  const hasExplicitStatusMap = Boolean(statusMap && Object.keys(statusMap).length > 0);
  if (key && statusMap && Object.prototype.hasOwnProperty.call(statusMap, key)) {
    const mapped = asRecord(statusMap[key]);
    const comp = mapped?.completion;
    if (comp === 'not-complete' || comp === 'complete' || comp === 'cancelled' || comp === 'unknown') {
      return Object.freeze({
        ...(typeof mapped?.phase === 'string' && mapped.phase ? { phase: mapped.phase } : {}),
        completion: comp,
        sourceState: key
      });
    }
  }
  if (hasExplicitStatusMap) {
    // Evidence-insufficient safe degradation: unmapped status enum codes must preserve
    // `completion: 'unknown'` without fabricating a phase or completion commitment.
    return Object.freeze({
      completion: 'unknown',
      ...(key ? { sourceState: key } : {})
    });
  }
  if (key.length > 0 && /(?:^|[_.:-])(?:unknown|unrecognized|unspecified)(?:$|[_.:-]|\d)/i.test(key)) {
    return Object.freeze({ completion: 'unknown', sourceState: key });
  }
  const num = Number(key);
  if (Number.isFinite(num) && key.length > 0) {
    if (num === defaults.doneCode) {
      return Object.freeze({ phase: defaults.testingCode ? 'released' : 'done', completion: 'complete', sourceState: key });
    }
    if (defaults.testingCode !== undefined && num === defaults.testingCode) {
      return Object.freeze({ phase: 'testing', completion: 'not-complete', sourceState: key });
    }
    if (num === 40) {
      return Object.freeze({ phase: 'blocked', completion: 'not-complete', sourceState: key });
    }
    return Object.freeze({ phase: defaults.defaultPhase, completion: 'not-complete', sourceState: key });
  }
  if (key.length > 0) {
    const lower = key.toLowerCase();
    if (['done', 'closed', 'released', 'completed', 'finished'].includes(lower)) {
      return Object.freeze({ phase: 'done', completion: 'complete', sourceState: key });
    }
    if (['cancelled', 'canceled', 'rejected', 'dropped'].includes(lower)) {
      return Object.freeze({ phase: 'cancelled', completion: 'cancelled', sourceState: key });
    }
    return Object.freeze({ phase: lower, completion: 'not-complete', sourceState: key });
  }
  return Object.freeze({ completion: 'unknown' });
}

/**
 * Generic parameterized read-only AdapterPlugin for self-built REST (GET/POST)
 * Requirement & Standalone Todo portals (ADR-0005).
 * Uses strictly `ReadPort` with Auth-A/Auth-B/Auth-C; never touches raw cookies,
 * URLs, or write endpoints.
 */
export function createJsonPortalPlugin(options: JsonPortalPluginOptions): AdapterPlugin {
  const pluginId = options.pluginId;
  const pluginVersion = options.pluginVersion ?? '1.0.0';
  const reqOpKey = options.reqOpKey ?? 'portal.req.query';
  const todoOpKey = options.todoOpKey ?? 'portal.todo.list';
  const serverVersion = options.serverVersion ?? `${pluginId}-${pluginVersion}`;

  return Object.freeze({
    manifest: Object.freeze({
      pluginId,
      pluginVersion,
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['browser-session', 'token', 'public'] as const),
      operations: Object.freeze([
        {
          key: reqOpKey,
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Declarative read-only query (GET/POST) for self-built requirements'
        },
        {
          key: todoOpKey,
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Declarative read-only query (GET/POST) for linked & standalone todos'
        }
      ]),
      capabilities: Object.freeze([
        {
          key: 'requirements.read' as const,
          streamKey: 'portal-requirements',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: `${pluginId}-req/1`,
          operationKeys: Object.freeze([reqOpKey])
        },
        {
          key: 'tasks.read' as const,
          streamKey: 'portal-todos',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: `${pluginId}-todo/1`,
          operationKeys: Object.freeze([todoOpKey])
        }
      ]),
      mapperVersion: `${pluginId}-map/1`
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const res = await port.read(reqOpKey, { page: 1, pageSize: 1 }, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true as const,
          value: Object.freeze({
            status: 'ok' as const,
            serverVersion
          })
        };
      },
      async readPage(ctx, req, port) {
        const rawPageToken = typeof req.pageToken === 'string' && req.pageToken.trim().length > 0
          ? req.pageToken.trim()
          : undefined;
        const isNumericToken = rawPageToken === undefined || /^\d+$/.test(rawPageToken);
        const rawPage = Number(rawPageToken ?? '1');
        const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
        const rawSize = Number(req.query.pageSize ?? 20);
        const pageSize = Number.isFinite(rawSize) && rawSize > 0 ? Math.min(200, Math.floor(rawSize)) : 20;

        const buildPaginationRequestParams = (cursorParam: string | undefined): Record<string, unknown> => {
          if (cursorParam) {
            return {
              pageSize,
              ...(rawPageToken !== undefined ? { [cursorParam]: rawPageToken } : {})
            };
          }
          if (!isNumericToken && rawPageToken !== undefined) {
            return { pageSize, cursor: rawPageToken };
          }
          return { page, pageSize };
        };

        const resolveNextPagination = (
          payload: JsonRecord | undefined,
          body: JsonRecord | undefined,
          cursorParam: string | undefined,
          nextCursorPath: string | undefined,
          hasMorePath: string | undefined
        ): { nextPageToken?: string; hasMore: boolean; pageLabel: string } => {
          const rawCursorVal = nextCursorPath
            ? (readByPath(payload, nextCursorPath) ?? readByPath(body, nextCursorPath))
            : (
                readByPath(payload, 'nextCursor') ??
                readByPath(payload, 'envelope.nextCursor') ??
                readByPath(body, 'nextCursor')
              );
          const nextCursor =
            typeof rawCursorVal === 'string' && rawCursorVal.trim().length > 0 && rawCursorVal.trim() !== rawPageToken
              ? rawCursorVal.trim()
              : undefined;
          const explicitHasMore = hasMorePath
            ? (readByPath(payload, hasMorePath) ?? readByPath(body, hasMorePath))
            : (
                readByPath(payload, 'hasMore') ??
                readByPath(payload, 'data.hasMore') ??
                readByPath(payload, 'envelope.hasMore') ??
                readByPath(body, 'hasMore')
              );

          if (nextCursor) {
            return {
              nextPageToken: nextCursor,
              hasMore: true,
              pageLabel: rawPageToken ?? 'cursor-initial'
            };
          }
          const isCursorDriven = Boolean(cursorParam || nextCursorPath || !isNumericToken);
          if (isCursorDriven) {
            return {
              hasMore: false,
              pageLabel: rawPageToken ?? 'cursor-end'
            };
          }
          const hasMore = Boolean(explicitHasMore);
          return {
            ...(hasMore ? { nextPageToken: String(page + 1) } : {}),
            hasMore,
            pageLabel: `p${page}`
          };
        };

        if (req.capabilityKey === 'requirements.read') {
          const epCfg = asRecord(req.query.reqEndpoint);
          const fieldMap = asRecord(epCfg?.fieldMap);
          const statusMap = asRecord(epCfg?.statusMap);
          const itemsPath = asNonEmptyString(epCfg?.itemsPath);
          const hasMorePath = asNonEmptyString(epCfg?.hasMorePath);
          const cursorParam = asNonEmptyString(epCfg?.cursorParam);
          const nextCursorPath = asNonEmptyString(epCfg?.nextCursorPath);
          const res = await port.read(reqOpKey, buildPaginationRequestParams(cursorParam), ctx.signal);
          if (!res.ok) return res;
          const payload = asRecord(res.value);
          const body = asRecord(payload?.data) ?? payload;
          const items = extractItemsArray(payload, body, itemsPath);
          const pageMeta = resolveNextPagination(payload, body, cursorParam, nextCursorPath, hasMorePath);
          return {
            ok: true as const,
            value: Object.freeze({
              observations: Object.freeze(items.map((rawItem: unknown, idx: number) => {
                const rec = asRecord(rawItem) ?? {};
                const extId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['reqNo', 'code', 'key', 'id'])
                  ?? `req-${pageMeta.pageLabel}-${idx}`;
                const revision = readMappedString(rec, asNonEmptyString(fieldMap?.revision), ['revision', 'version', 'updatedAt']);
                return Object.freeze({
                  source: Object.freeze({
                    sourceInstanceId: ctx.sourceInstanceId,
                    resourceType: 'portal.requirement',
                    externalId: extId,
                    ...(revision ? { revision } : {})
                  }),
                  record: Object.freeze({
                    ...rec,
                    ...(fieldMap ? { __fieldMap: fieldMap } : {}),
                    ...(statusMap ? { __statusMap: statusMap } : {})
                  })
                });
              })),
              ...(pageMeta.nextPageToken ? { nextPageToken: pageMeta.nextPageToken } : {}),
              coverage: (pageMeta.hasMore ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!pageMeta.hasMore ? { candidateCheckpoint: `portal-req:${pageMeta.pageLabel}:${ctx.observedAt}` } : {})
            })
          };
        }

        if (req.capabilityKey === 'tasks.read') {
          const epCfg = asRecord(req.query.todoEndpoint);
          const fieldMap = asRecord(epCfg?.fieldMap);
          const statusMap = asRecord(epCfg?.statusMap);
          const itemsPath = asNonEmptyString(epCfg?.itemsPath);
          const hasMorePath = asNonEmptyString(epCfg?.hasMorePath);
          const cursorParam = asNonEmptyString(epCfg?.cursorParam);
          const nextCursorPath = asNonEmptyString(epCfg?.nextCursorPath);
          const res = await port.read(todoOpKey, buildPaginationRequestParams(cursorParam), ctx.signal);
          if (!res.ok) return res;
          const payload = asRecord(res.value);
          const body = asRecord(payload?.data) ?? payload;
          const items = extractItemsArray(payload, body, itemsPath);
          const pageMeta = resolveNextPagination(payload, body, cursorParam, nextCursorPath, hasMorePath);
          return {
            ok: true as const,
            value: Object.freeze({
              observations: Object.freeze(items.map((rawItem: unknown, idx: number) => {
                const rec = asRecord(rawItem) ?? {};
                const extId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['todoNo', 'taskNo', 'code', 'id'])
                  ?? `todo-${pageMeta.pageLabel}-${idx}`;
                const revision = readMappedString(rec, asNonEmptyString(fieldMap?.revision), ['revision', 'version', 'updatedAt']);
                return Object.freeze({
                  source: Object.freeze({
                    sourceInstanceId: ctx.sourceInstanceId,
                    resourceType: 'portal.todo',
                    externalId: extId,
                    ...(revision ? { revision } : {})
                  }),
                  record: Object.freeze({
                    ...rec,
                    ...(fieldMap ? { __fieldMap: fieldMap } : {}),
                    ...(statusMap ? { __statusMap: statusMap } : {})
                  })
                });
              })),
              ...(pageMeta.nextPageToken ? { nextPageToken: pageMeta.nextPageToken } : {}),
              coverage: (pageMeta.hasMore ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!pageMeta.hasMore ? { candidateCheckpoint: `portal-todo:${pageMeta.pageLabel}:${ctx.observedAt}` } : {})
            })
          };
        }

        return {
          ok: false as const,
          error: { code: 'unsupported' as const, message: `Unsupported capability ${req.capabilityKey}` }
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const requirements: RequirementCandidate[] = [];
        const tasks: TaskCandidate[] = [];

        for (const obs of input.observations) {
          const rec = asRecord(obs.record);
          if (!rec) continue;
          const fieldMap = asRecord(rec.__fieldMap);
          const statusMap = asRecord(rec.__statusMap);

          if (obs.source.resourceType === 'portal.requirement') {
            const displayId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['reqNo', 'code', 'key', 'id'])
              ?? obs.source.externalId;
            const id = readMappedString(rec, asNonEmptyString(fieldMap?.id), ['id', 'reqNo', 'code']) ?? displayId;
            const title = readMappedString(rec, asNonEmptyString(fieldMap?.title), ['title', 'name', 'summary']) ?? displayId;
            const rawStatus = asNonEmptyString(fieldMap?.status)
              ? readByPath(rec, asNonEmptyString(fieldMap?.status))
              : (rec.statusCode ?? rec.status ?? rec.state);
            const state = resolveDeclarativeState(rawStatus, statusMap, {
              doneCode: 90,
              testingCode: 30,
              defaultPhase: 'developing'
            });
            const plannedDate = readMappedString(rec, asNonEmptyString(fieldMap?.plannedDate), ['plannedDate', 'dueDate', 'releaseDate']);
            const actualDate = readMappedString(rec, asNonEmptyString(fieldMap?.actualDate), ['actualDate', 'completedDate']);
            const ownerRef = readMappedString(rec, asNonEmptyString(fieldMap?.owner), ['owner', 'ownerName', 'assignee']);
            requirements.push(Object.freeze({
              kind: 'work.requirement' as const,
              id,
              displayId,
              title,
              state,
              ...(plannedDate ? { plannedDate } : {}),
              ...(actualDate ? { actualDate } : {}),
              ...(ownerRef ? { ownerRef } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:req:${displayId}`]),
              groupKey: 'req-status'
            }));
          } else if (obs.source.resourceType === 'portal.todo') {
            const displayId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['todoNo', 'taskNo', 'code', 'id'])
              ?? obs.source.externalId;
            const id = readMappedString(rec, asNonEmptyString(fieldMap?.id), ['id', 'todoNo', 'taskNo']) ?? displayId;
            const title = readMappedString(rec, asNonEmptyString(fieldMap?.title), ['title', 'name', 'summary']) ?? displayId;
            const taskType = readMappedString(rec, asNonEmptyString(fieldMap?.taskType), ['todoType', 'taskType', 'type']) ?? 'TASK';
            const rawStatus = asNonEmptyString(fieldMap?.status)
              ? readByPath(rec, asNonEmptyString(fieldMap?.status))
              : (rec.statusCode ?? rec.status ?? rec.state);
            const state = resolveDeclarativeState(rawStatus, statusMap, {
              doneCode: 90,
              defaultPhase: 'in-progress'
            });
            const requirementRef = readMappedString(rec, asNonEmptyString(fieldMap?.requirementRef), ['reqNo', 'requirementRef', 'storyCode']);
            const plannedDate = readMappedString(rec, asNonEmptyString(fieldMap?.plannedDate), ['plannedDate', 'dueDate']);
            const actualDate = readMappedString(rec, asNonEmptyString(fieldMap?.actualDate), ['actualDate', 'completedDate']);
            const ownerRef = readMappedString(rec, asNonEmptyString(fieldMap?.assignee), ['assignee', 'owner', 'ownerName']);
            tasks.push(Object.freeze({
              kind: 'work.task' as const,
              id,
              displayId,
              taskType,
              title,
              state,
              ...(requirementRef ? { requirementRef } : {}),
              ...(plannedDate ? { plannedDate } : {}),
              ...(actualDate ? { actualDate } : {}),
              ...(ownerRef ? { ownerRef } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:todo:${displayId}`]),
              groupKey: 'todo-items'
            }));
          }
        }

        return Object.freeze({
          ...(requirements.length > 0 ? { requirements: Object.freeze(requirements) } : {}),
          ...(tasks.length > 0 ? { tasks: Object.freeze(tasks) } : {})
        });
      }
    })
  });
}

/**
 * Derives optional custom read-only portal plugins declared in a trusted
 * endpoints configuration so custom enterprise portals register generically
 * without hardcoding any tenant plugin into default production builds.
 */
export function resolveConfiguredPortalPlugins(rawConfig: unknown): readonly AdapterPlugin[] {
  const root = asRecord(rawConfig);
  if (!root) return Object.freeze([]);
  const seen = new Set<string>();
  const plugins: AdapterPlugin[] = [];

  const registerSpec = (spec: JsonPortalPluginOptions) => {
    const key = `${spec.pluginId}@${spec.pluginVersion ?? '1.0.0'}`;
    if (seen.has(key)) return;
    seen.add(key);
    plugins.push(createJsonPortalPlugin(spec));
  };

  if (Array.isArray(root.customPortalPlugins)) {
    for (const item of root.customPortalPlugins) {
      const rec = asRecord(item);
      if (!rec || typeof rec.pluginId !== 'string') continue;
      registerSpec({
        pluginId: rec.pluginId,
        ...(typeof rec.pluginVersion === 'string' ? { pluginVersion: rec.pluginVersion } : {}),
        ...(typeof rec.reqOpKey === 'string' ? { reqOpKey: rec.reqOpKey } : {}),
        ...(typeof rec.todoOpKey === 'string' ? { todoOpKey: rec.todoOpKey } : {}),
        ...(typeof rec.serverVersion === 'string' ? { serverVersion: rec.serverVersion } : {})
      });
    }
  }

  const instances = asRecord(root.instances);
  if (instances) {
    for (const rawInst of Object.values(instances)) {
      const inst = asRecord(rawInst);
      if (!inst || typeof inst.pluginId !== 'string') continue;
      if (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal') {
        registerSpec({
          pluginId: inst.pluginId,
          ...(typeof inst.pluginVersion === 'string' ? { pluginVersion: inst.pluginVersion } : {}),
          ...(typeof inst.serverVersion === 'string' ? { serverVersion: inst.serverVersion } : {})
        });
      }
    }
  }

  return Object.freeze(plugins);
}
