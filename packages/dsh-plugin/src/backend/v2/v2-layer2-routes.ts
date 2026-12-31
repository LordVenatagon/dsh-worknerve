import { createDefaultAdapterRegistry, type AdapterDescriptorPublic } from './adapter-registry.ts';
import {
  exportPersonalProfile,
  importPersonalProfile,
  type EnterpriseGitOpsManager,
  type EnterpriseSubscriptionSourceKind,
  type PersonalProfileExportInput,
  type PersonalProfileV2,
  type PersonalSourceAsset,
  type SubscribeEnterpriseInput
} from './enterprise-config-gitops.ts';
import { WORKNERVE_V2_BASE_PATH, type V2RouterAdmission } from './v2-http-router.ts';

/**
 * Layer 2 `/__worknerve/v2/*` HTTP Routes (ADR-0008 v2 · Layer 2 Track B).
 *
 * Mounts cleanly alongside Layer 1's `createWorkNerveV2RequestHandler` via
 * typed dependency callbacks so Track A and Track B stay decoupled:
 * - `POST /auth/login` (preserves exact `200`/`400`/`422` fail-closed status)
 * - `POST /sources/probe-oss` (1s zero-cred reachability + T1 CLI capability summary)
 * - `POST /portal/dry-run` (5-min TL declarative mapping dry-run)
 * - `GET /gitops/status`, `POST /gitops/subscribe`, `POST /gitops/check-update`,
 *   `POST /gitops/update`, `POST /gitops/rollback`
 * - `GET /profile/export`, `POST /profile/import`
 * - `GET /discovery`, `POST /discovery/rescan`
 */

export type ColdStartDiscoveredTool = Readonly<{
  tool: 'git' | 'gh' | 'glab';
  available: boolean;
  authenticated: boolean;
  label: string;
}>;

export type ColdStartDiscoveryReport = Readonly<{
  ok: true;
  status: 'scanning' | 'ready';
  scannedAtMs: number;
  calendarReady: boolean;
  calendarDayCount: number;
  workspaceDirs: readonly string[];
  discoveredRepos: readonly Readonly<{ repoName: string; branch: string; remoteHost?: string }>[];
  discoveredConfigFiles: readonly string[];
  discoveredIcsFiles: readonly string[];
  signedInTools: readonly ColdStartDiscoveredTool[];
  connectedPlatformCount: number;
  hasTeamConfig: boolean;
  entityCount: number;
}>;

export type LoginRouteResult = Readonly<{
  ok: boolean;
  status: number;
  [key: string]: unknown;
}>;

export type OssReachabilityResult = Readonly<{
  ok: boolean;
  reachable: boolean;
  url: string;
  httpStatus?: number;
  latencyMs: number;
  preservesSubpath?: boolean;
  tlsError?: string;
  reason?: string;
  [key: string]: unknown;
}>;

export type LocalCliProbeReport = Readonly<{
  git?: unknown;
  gh?: unknown;
  glab?: unknown;
  [key: string]: unknown;
}>;

export type PortalDryRunResult = Readonly<{
  ok: boolean;
  [key: string]: unknown;
}>;

export type ConnectedSourceInventoryItem = Readonly<{
  key: string;
  host: string;
  platform: string;
  authMode: string;
  baseUrl: string;
  health: string;
  sourceId?: string;
  name?: string;
  origin?: 'personal' | 'team-package' | 'system-package' | 'local-discovery';
  scope?: 'personal' | 'enterprise' | 'system';
  requiresLocalApproval?: boolean;
}>;

export type AdaptersListResponse = Readonly<{
  ok: true;
  adapters: readonly AdapterDescriptorPublic[];
  scopes: readonly ('personal' | 'enterprise' | 'system')[];
  registeredSources: readonly PersonalSourceAsset[];
  localSources: Readonly<{ dirs: readonly string[]; icsFiles: readonly string[] }>;
}>;

export type LocalAdapterActionResult = Readonly<{
  ok: boolean;
  status?: number;
  reason?: string;
  [key: string]: unknown;
}>;

export type RegisterAdapterActionResult = Readonly<{
  ok: boolean;
  status?: number;
  reason?: string;
  secretViolations?: readonly string[];
  [key: string]: unknown;
}>;

export type ConnectedSourcesResponse = Readonly<{
  ok: true;
  connected: readonly ConnectedSourceInventoryItem[];
  diagnosticsCount: number;
}>;

export type DisconnectSourceInput = Readonly<{
  key?: string;
  host?: string;
  sourceId?: string;
}>;

export type DisconnectSourceResult = Readonly<{
  ok: boolean;
  removedCount?: number;
  message?: string;
}>;

export type SanitizedDiagnosticsResponse = Readonly<{
  ok: true;
  diagnostics: readonly Readonly<Record<string, unknown>>[];
}>;

export type V2Layer2RoutesDeps = Readonly<{
  admit: (request: any) => V2RouterAdmission;
  basePath?: string;
  submitLogin?: (input: Record<string, unknown>) => Promise<LoginRouteResult> | LoginRouteResult;
  checkOssReachability?: (url: string, platformHint?: string) => Promise<OssReachabilityResult> | OssReachabilityResult;
  probeLocalCliTools?: () => Promise<LocalCliProbeReport> | LocalCliProbeReport;
  dryRunPortalMapping?: (config: Record<string, unknown>, sampleJson: unknown) => Promise<PortalDryRunResult> | PortalDryRunResult;
  gitops?: EnterpriseGitOpsManager;
  resolveLocalConfigPath?: (urlOrPath: string) => string | null;
  getConnectedSources?: () => Promise<ConnectedSourcesResponse> | ConnectedSourcesResponse;
  disconnectSource?: (input: DisconnectSourceInput) => Promise<DisconnectSourceResult> | DisconnectSourceResult;
  getDiagnostics?: (limit: number) => Promise<SanitizedDiagnosticsResponse> | SanitizedDiagnosticsResponse;
  getProfileExportInput?: () => Promise<PersonalProfileExportInput> | PersonalProfileExportInput;
  applyImportedProfile?: (profile: PersonalProfileV2) => Promise<void> | void;
  getColdStartDiscovery?: () => Promise<ColdStartDiscoveryReport> | ColdStartDiscoveryReport;
  rescanColdStartDiscovery?: () => Promise<ColdStartDiscoveryReport> | ColdStartDiscoveryReport;
  getAdapters?: () => Promise<AdaptersListResponse> | AdaptersListResponse;
  manageLocalAdapter?: (input: Record<string, unknown>) => Promise<LocalAdapterActionResult> | LocalAdapterActionResult;
  registerAdapterSource?: (input: Record<string, unknown>) => Promise<RegisterAdapterActionResult> | RegisterAdapterActionResult;
  fetchFn?: typeof fetch;
}>;

const MAX_BODY_BYTES = 1_048_576;
const VALID_SOURCE_KINDS = new Set<EnterpriseSubscriptionSourceKind>([
  'git',
  'http-json',
  'local-file',
  'deploy-token'
]);

function sendJson(res: any, payload: unknown, status = 200): void {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req: any): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        rejectBody(new Error('Request body exceeds 1MB limit'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        const parsed = text ? JSON.parse(text) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          rejectBody(new Error('JSON body must be an object'));
          return;
        }
        resolveBody(parsed as Record<string, unknown>);
      } catch (err) {
        rejectBody(err instanceof Error ? err : new Error('Invalid JSON body'));
      }
    });
    req.on('error', rejectBody);
  });
}

async function defaultCheckOssReachability(
  url: string,
  fetchFn: typeof fetch
): Promise<OssReachabilityResult> {
  const startedAt = Date.now();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return Object.freeze({ ok: false, reachable: false, url, latencyMs: 0, reason: 'Invalid URL' });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1_000);
  timer.unref?.();
  try {
    const response = await fetchFn(parsed.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal
    });
    return Object.freeze({
      ok: true,
      reachable: true,
      url: parsed.toString(),
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      preservesSubpath: parsed.pathname !== '/' && parsed.pathname.length > 1
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return Object.freeze({
      ok: false,
      reachable: false,
      url: parsed.toString(),
      latencyMs: Date.now() - startedAt,
      reason: msg
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseSubscribeInput(body: Record<string, unknown>): { ok: true; input: SubscribeEnterpriseInput } | { ok: false; message: string } {
  const sourceKind = body.sourceKind;
  if (typeof sourceKind !== 'string' || !VALID_SOURCE_KINDS.has(sourceKind as EnterpriseSubscriptionSourceKind)) {
    return { ok: false, message: 'sourceKind must be one of git | http-json | local-file | deploy-token' };
  }
  if (typeof body.urlOrPath !== 'string' || !body.urlOrPath.trim()) {
    return { ok: false, message: 'urlOrPath must be a non-empty string' };
  }
  return {
    ok: true,
    input: {
      sourceKind: sourceKind as EnterpriseSubscriptionSourceKind,
      urlOrPath: body.urlOrPath.trim(),
      ...(typeof body.ref === 'string' && body.ref.trim() ? { ref: body.ref.trim() } : {}),
      ...(typeof body.configSubpath === 'string' && body.configSubpath.trim() ? { configSubpath: body.configSubpath.trim() } : {}),
      ...(typeof body.deployToken === 'string' && body.deployToken.trim() ? { deployToken: body.deployToken.trim() } : {}),
      ...(typeof body.deployTokenHeader === 'string' && body.deployTokenHeader.trim() ? { deployTokenHeader: body.deployTokenHeader.trim() } : {}),
      ...(typeof body.deployTokenQueryParam === 'string' && body.deployTokenQueryParam.trim() ? { deployTokenQueryParam: body.deployTokenQueryParam.trim() } : {})
    }
  };
}

const HANDLED_ROUTES = new Set([
  'POST /auth/login',
  'POST /sources/probe-oss',
  'GET /sources/connected',
  'POST /sources/disconnect',
  'POST /portal/dry-run',
  'GET /gitops/status',
  'POST /gitops/subscribe',
  'POST /gitops/check-update',
  'POST /gitops/update',
  'POST /gitops/rollback',
  'GET /profile/export',
  'POST /profile/import',
  'GET /discovery',
  'POST /discovery/rescan',
  'GET /adapters',
  'POST /adapters/local',
  'POST /adapters/register'
]);

const DEFAULT_ADAPTER_DESCRIPTORS = createDefaultAdapterRegistry().list();

function createDefaultAdaptersResponse(): AdaptersListResponse {
  return Object.freeze({
    ok: true,
    adapters: DEFAULT_ADAPTER_DESCRIPTORS,
    scopes: Object.freeze(['personal', 'enterprise', 'system'] as const),
    registeredSources: Object.freeze([]),
    localSources: Object.freeze({ dirs: Object.freeze([]), icsFiles: Object.freeze([]) })
  });
}

function createDefaultColdStartDiscoveryReport(): ColdStartDiscoveryReport {
  return Object.freeze({
    ok: true, status: 'ready', scannedAtMs: Date.now(),
    calendarReady: false, calendarDayCount: 0,
    workspaceDirs: Object.freeze([]), discoveredRepos: Object.freeze([]),
    discoveredConfigFiles: Object.freeze([]), discoveredIcsFiles: Object.freeze([]),
    signedInTools: Object.freeze([]),
    connectedPlatformCount: 0, hasTeamConfig: false, entityCount: 0
  });
}

export function createWorkNerveV2Layer2Handler(deps: V2Layer2RoutesDeps) {
  const basePath = (deps.basePath ?? WORKNERVE_V2_BASE_PATH).replace(/\/+$/, '');
  const fetchFn = deps.fetchFn ?? globalThis.fetch;

  return async function handleV2Layer2Request(req: any, res: any): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith(basePath + '/')) return false;

    const subPath = url.pathname.slice(basePath.length);
    const method = String(req.method ?? 'GET').toUpperCase();
    const routeKey = `${method} ${subPath}`;
    const handlesDiagnostics = routeKey === 'GET /diagnostics' && Boolean(deps.getDiagnostics);
    if (!HANDLED_ROUTES.has(routeKey) && !handlesDiagnostics) return false;

    const admitted = deps.admit(req);
    if (!admitted.ok) {
      sendJson(res, { ok: false, code: 'unauthorized' }, admitted.status);
      return true;
    }

    try {
      if (routeKey === 'POST /auth/login') {
        if (!deps.submitLogin) {
          sendJson(res, { ok: false, code: 'not-configured', message: 'submitLogin handler not configured' }, 501);
          return true;
        }
        const body = await readJsonBody(req);
        const result = await deps.submitLogin(body);
        const status = typeof result.status === 'number' && result.status >= 200 && result.status < 600
          ? result.status
          : (result.ok ? 200 : 422);
        sendJson(res, result, status);
        return true;
      }

      if (routeKey === 'POST /sources/probe-oss') {
        const body = await readJsonBody(req);
        const targetUrl = typeof body.url === 'string' ? body.url.trim() : '';
        if (!targetUrl) {
          sendJson(res, { ok: false, code: 'invalid-data', message: 'url is required' }, 400);
          return true;
        }
        const platformHint = typeof body.platformHint === 'string' ? body.platformHint.trim() : undefined;
        const [reachability, localCli] = await Promise.all([
          deps.checkOssReachability
            ? Promise.resolve(deps.checkOssReachability(targetUrl, platformHint))
            : defaultCheckOssReachability(targetUrl, fetchFn),
          deps.probeLocalCliTools ? Promise.resolve(deps.probeLocalCliTools()) : Promise.resolve(null)
        ]);
        sendJson(res, {
          ok: true,
          reachable: reachability.reachable,
          ...(reachability.httpStatus !== undefined ? { httpStatus: reachability.httpStatus } : {}),
          latencyMs: reachability.latencyMs,
          ...(reachability.reason ? { reason: reachability.reason } : {}),
          reachability,
          localCli
        }, 200);
        return true;
      }

      if (routeKey === 'GET /sources/connected') {
        const inventory = deps.getConnectedSources
          ? await deps.getConnectedSources()
          : Object.freeze({ ok: true as const, connected: Object.freeze([]), diagnosticsCount: 0 });
        sendJson(res, inventory, 200);
        return true;
      }

      if (routeKey === 'POST /sources/disconnect') {
        if (!deps.disconnectSource) {
          sendJson(res, { ok: false, code: 'not-configured', message: 'disconnectSource handler not configured' }, 501);
          return true;
        }
        const body = await readJsonBody(req);
        const key = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : undefined;
        const host = typeof body.host === 'string' && body.host.trim() ? body.host.trim() : undefined;
        const sourceId = typeof body.sourceId === 'string' && body.sourceId.trim() ? body.sourceId.trim() : undefined;
        if (!key && !host && !sourceId) {
          sendJson(res, { ok: false, code: 'invalid-data', message: 'key, host, or sourceId is required' }, 400);
          return true;
        }
        const result = await deps.disconnectSource({ ...(key ? { key } : {}), ...(host ? { host } : {}), ...(sourceId ? { sourceId } : {}) });
        sendJson(res, result, result.ok ? 200 : 400);
        return true;
      }

      if (routeKey === 'GET /diagnostics' && deps.getDiagnostics) {
        const rawLimit = Number(url.searchParams.get('limit'));
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 50;
        const payload = await deps.getDiagnostics(limit);
        sendJson(res, payload, 200);
        return true;
      }

      if (routeKey === 'POST /portal/dry-run') {
        if (!deps.dryRunPortalMapping) {
          sendJson(res, { ok: false, code: 'not-configured', message: 'dryRunPortalMapping handler not configured' }, 501);
          return true;
        }
        const body = await readJsonBody(req);
        if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) {
          sendJson(res, { ok: false, code: 'invalid-data', message: 'config object is required' }, 400);
          return true;
        }
        if (body.sampleJson === undefined) {
          sendJson(res, { ok: false, code: 'invalid-data', message: 'sampleJson is required' }, 400);
          return true;
        }
        const result = await deps.dryRunPortalMapping(body.config as Record<string, unknown>, body.sampleJson);
        sendJson(res, result, result.ok ? 200 : 422);
        return true;
      }

      if (routeKey.startsWith('GET /gitops/') || routeKey.startsWith('POST /gitops/')) {
        if (!deps.gitops) {
          sendJson(res, { ok: false, code: 'not-configured', message: 'gitops manager not configured' }, 501);
          return true;
        }
        if (routeKey === 'GET /gitops/status') {
          sendJson(res, { ok: true, ...deps.gitops.getStatus() }, 200);
          return true;
        }
        if (routeKey === 'POST /gitops/subscribe') {
          const body = await readJsonBody(req);
          const parsed = parseSubscribeInput(body);
          if (!parsed.ok) {
            sendJson(res, { ok: false, code: 'invalid-data', message: parsed.message }, 400);
            return true;
          }
          let subscribeInput = parsed.input;
          if (subscribeInput.sourceKind === 'local-file' && deps.resolveLocalConfigPath) {
            const resolvedPath = deps.resolveLocalConfigPath(subscribeInput.urlOrPath);
            if (resolvedPath) subscribeInput = { ...subscribeInput, urlOrPath: resolvedPath };
          }
          const result = await deps.gitops.subscribe(subscribeInput);
          const status = result.ok ? 200 : result.authRequired ? 401 : (result.secretViolations?.length ? 422 : 400);
          sendJson(res, result, status);
          return true;
        }
        if (routeKey === 'POST /gitops/check-update') {
          const body = await readJsonBody(req);
          const deployToken = typeof body.deployToken === 'string' ? body.deployToken : undefined;
          const result = await deps.gitops.checkForUpdates(deployToken ? { deployToken } : undefined);
          const status = result.ok ? 200 : result.authRequired ? 401 : 400;
          sendJson(res, result, status);
          return true;
        }
        if (routeKey === 'POST /gitops/update') {
          const body = await readJsonBody(req);
          const ref = typeof body.ref === 'string' && body.ref.trim() ? body.ref.trim() : undefined;
          const deployToken = typeof body.deployToken === 'string' ? body.deployToken : undefined;
          const result = await deps.gitops.applyUpdate({ ...(ref ? { ref } : {}), ...(deployToken ? { deployToken } : {}) });
          const status = result.ok ? 200 : result.authRequired ? 401 : (result.secretViolations?.length ? 422 : 400);
          sendJson(res, result, status);
          return true;
        }
        if (routeKey === 'POST /gitops/rollback') {
          const result = await deps.gitops.rollbackToPrevious();
          sendJson(res, result, result.ok ? 200 : 400);
          return true;
        }
      }

      if (routeKey === 'GET /profile/export') {
        const baseInput = deps.getProfileExportInput ? await deps.getProfileExportInput() : {};
        const subscription = baseInput.subscription !== undefined
          ? baseInput.subscription
          : (deps.gitops?.getStatus().subscriptions.active ?? null);
        const profile = exportPersonalProfile({ ...baseInput, subscription });
        sendJson(res, { ok: true, profile }, 200);
        return true;
      }

      if (routeKey === 'POST /profile/import') {
        const body = await readJsonBody(req);
        const rawProfile = body.profile !== undefined ? body.profile : body;
        const imported = importPersonalProfile(rawProfile);
        if (!imported.ok) {
          const status = imported.secretViolations.length > 0 ? 422 : 400;
          sendJson(res, imported, status);
          return true;
        }
        await deps.applyImportedProfile?.(imported.profile);
        sendJson(res, { ok: true, profile: imported.profile }, 200);
        return true;
      }

      if (routeKey === 'GET /discovery') {
        const report = deps.getColdStartDiscovery
          ? await deps.getColdStartDiscovery()
          : createDefaultColdStartDiscoveryReport();
        sendJson(res, report, 200);
        return true;
      }

      if (routeKey === 'POST /discovery/rescan') {
        const report = deps.rescanColdStartDiscovery
          ? await deps.rescanColdStartDiscovery()
          : (deps.getColdStartDiscovery ? await deps.getColdStartDiscovery() : createDefaultColdStartDiscoveryReport());
        sendJson(res, report, 200);
        return true;
      }

      if (routeKey === 'GET /adapters') {
        const payload = deps.getAdapters ? await deps.getAdapters() : createDefaultAdaptersResponse();
        sendJson(res, payload, 200);
        return true;
      }

      if (routeKey === 'POST /adapters/local') {
        if (!deps.manageLocalAdapter) {
          sendJson(res, { ok: false, code: 'not-configured', message: 'manageLocalAdapter handler not configured' }, 501);
          return true;
        }
        const body = await readJsonBody(req);
        const result = await deps.manageLocalAdapter(body);
        const status = typeof result.status === 'number' && result.status >= 200 && result.status < 600
          ? result.status : (result.ok ? 200 : 400);
        sendJson(res, result, status);
        return true;
      }

      if (routeKey === 'POST /adapters/register') {
        if (!deps.registerAdapterSource) {
          sendJson(res, { ok: false, code: 'not-configured', message: 'registerAdapterSource handler not configured' }, 501);
          return true;
        }
        const body = await readJsonBody(req);
        const result = await deps.registerAdapterSource(body);
        const status = typeof result.status === 'number' && result.status >= 200 && result.status < 600
          ? result.status : (result.ok ? 200 : (result.secretViolations?.length ? 422 : 400));
        sendJson(res, result, status);
        return true;
      }

      return false;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, { ok: false, code: 'bad-request', message: msg }, 400);
      return true;
    }
  };
}
