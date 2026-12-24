import type {
  AdapterAuthMode,
  AdapterCapabilityKey,
  AdapterPlugin,
  AdapterResult,
  CorrelationExtractor,
  MappingOutput,
  ReadRequest,
  RunContext,
  SourceTopologyInstance
} from '@worknerve/contracts/adapter-sdk';
import {
  createOpenPluginRegistry,
  createScopedReadPort,
  type BoundSourceInstance,
  type ResolvedCredentialHandle,
  type ScopedTransportRequest
} from '../domains/adapter/plugin-registry.ts';
import {
  createCorrelationEngine,
  type CorrelationSnapshot
} from '../domains/adapter/correlation-engine.ts';
import {
  createTrustedAssetRegistry,
  type ExternalApprovalRecord,
  type ProjectedContextAssets
} from '../domains/integration/asset-registry.ts';
import type { TrustedAssetPackageManifest } from '@worknerve/contracts/adapter-sdk';

export type StoredPersonalCredential =
  | Readonly<{ mode: 'token'; secret: string }>
  | Readonly<{ mode: 'browser-session'; cookieHeader: string; expiresAt: string }>;

type SubjectGrant = {
  active: boolean;
  accessEpoch: number;
  generation: number;
};

/**
 * Local personal Credential Broker (ADR-0005).
 * Holds per-subject Auth-A tokens and Auth-B local browser SSO cookies strictly
 * in local private state — never serialized into shared Enterprise/System
 * Adapter artifacts, logs, or external model prompts.
 */
export function createLocalCredentialBroker(clock: () => number = () => Date.now()) {
  const grants = new Map<string, SubjectGrant>();
  const credentials = new Map<string, StoredPersonalCredential>();
  const handles = new Map<string, Readonly<{ subject: string; sourceInstanceId: string; credential: StoredPersonalCredential }>>();
  let seq = 0;

  const credKey = (subject: string, sourceInstanceId: string) => `${subject}::${sourceInstanceId}`;

  function grant(subject: string): Readonly<{ accessEpoch: string; generation: string }> {
    const prev = grants.get(subject);
    const next: SubjectGrant = {
      active: true,
      accessEpoch: (prev?.accessEpoch ?? 0) + 1,
      generation: (prev?.generation ?? 0) + 1
    };
    grants.set(subject, next);
    return Object.freeze({
      accessEpoch: `epoch-${next.accessEpoch}`,
      generation: `gen-${next.generation}`
    });
  }

  function revoke(subject: string): void {
    const prev = grants.get(subject);
    grants.set(subject, {
      active: false,
      accessEpoch: (prev?.accessEpoch ?? 0) + 1,
      generation: (prev?.generation ?? 0) + 1
    });
    for (const [handleId, entry] of handles.entries()) {
      if (entry.subject === subject) handles.delete(handleId);
    }
  }

  function isAuthorized(subject: string, accessEpoch: string, generation: string): boolean {
    const current = grants.get(subject);
    return !!current && current.active &&
      `epoch-${current.accessEpoch}` === accessEpoch &&
      `gen-${current.generation}` === generation;
  }

  function setCredential(subject: string, sourceInstanceId: string, credential: StoredPersonalCredential): void {
    credentials.set(credKey(subject, sourceInstanceId), Object.freeze({ ...credential }));
  }

  function clearCredential(subject: string, sourceInstanceId: string): void {
    credentials.delete(credKey(subject, sourceInstanceId));
    for (const [handleId, entry] of handles.entries()) {
      if (entry.subject === subject && entry.sourceInstanceId === sourceInstanceId) {
        handles.delete(handleId);
      }
    }
  }

  function resolve(
    subject: string,
    sourceInstanceId: string,
    authMode: AdapterAuthMode
  ): AdapterResult<ResolvedCredentialHandle> {
    if (authMode === 'public') return { ok: true, value: { mode: 'public' } };
    const stored = credentials.get(credKey(subject, sourceInstanceId));
    if (!stored || stored.mode !== authMode) {
      return { ok: false, error: { code: 'unauthenticated', message: `Missing local ${authMode} credential` } };
    }
    if (stored.mode === 'browser-session') {
      const expiresMs = Date.parse(stored.expiresAt);
      if (!Number.isFinite(expiresMs) || expiresMs <= clock()) {
        return {
          ok: false,
          error: {
            code: 'unauthenticated',
            message: 'Local browser session cookie expired; user re-authentication required'
          }
        };
      }
      const handleId = `cred-cookie-${++seq}`;
      handles.set(handleId, Object.freeze({ subject, sourceInstanceId, credential: stored }));
      return { ok: true, value: Object.freeze({ mode: 'browser-session', handleId, expiresAt: stored.expiresAt }) };
    }
    const handleId = `cred-token-${++seq}`;
    handles.set(handleId, Object.freeze({ subject, sourceInstanceId, credential: stored }));
    return { ok: true, value: Object.freeze({ mode: 'token', handleId }) };
  }

  /** Trusted transport-only materialization. Never exposed to plugins or mappers. */
  function materializeForTrustedTransport(handleId: string): StoredPersonalCredential | undefined {
    return handles.get(handleId)?.credential;
  }

  return Object.freeze({
    grant,
    revoke,
    isAuthorized,
    setCredential,
    clearCredential,
    resolve,
    materializeForTrustedTransport
  });
}

export type AdapterFoundationOptions = Readonly<{
  plugins: readonly AdapterPlugin[];
  transport: (
    req: ScopedTransportRequest,
    credentialMaterial?: StoredPersonalCredential
  ) => Promise<AdapterResult<unknown>>;
  extractors?: readonly CorrelationExtractor[];
  clock?: () => number;
  nowIso?: () => string;
}>;

/**
 * Trusted composition root for Step 1 Adapter Foundation (ADR-0005).
 * Wires open plugin registry, multi-instance binding, personal Credential
 * Broker, Trusted Asset Registry, and per-subject isolated asynchronous
 * multi-hop correlation graphs.
 */
export function createAdapterFoundation(options: AdapterFoundationOptions) {
  const pluginRegistry = createOpenPluginRegistry(options.plugins);
  const broker = createLocalCredentialBroker(options.clock);
  const assets = createTrustedAssetRegistry();
  const nowIso = options.nowIso ?? (() => new Date((options.clock ?? Date.now)()).toISOString());

  const subjectEngines = new Map<string, ReturnType<typeof createCorrelationEngine>>();
  const subjectBindings = new Map<string, BoundSourceInstance>();

  function getOrCreateEngine(subject: string) {
    let engine = subjectEngines.get(subject);
    if (!engine) {
      const enterprise = assets.getEnterprisePackage()?.manifest;
      engine = createCorrelationEngine({
        rules: enterprise?.correlationRules ?? [],
        extractors: options.extractors ?? []
      });
      subjectEngines.set(subject, engine);
    }
    return engine;
  }

  function rebuildEnginesForActiveRules() {
    const enterprise = assets.getEnterprisePackage()?.manifest;
    for (const [subject, existing] of subjectEngines.entries()) {
      const snapshot = existing.recompute();
      const rebuilt = createCorrelationEngine({
        rules: enterprise?.correlationRules ?? [],
        extractors: options.extractors ?? []
      });
      rebuilt.ingest({
        requirements: snapshot.requirements,
        tasks: snapshot.tasks,
        codeActivities: snapshot.codeActivities,
        deliveryRecords: snapshot.deliveryRecords
      });
      subjectEngines.set(subject, rebuilt);
    }
  }

  async function installAssetPackage(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ) {
    const result = await assets.installPackage(manifest, approval);
    if (result.ok && manifest.scope === 'enterprise') {
      rebuildEnginesForActiveRules();
    }
    return result;
  }

  function bindTopologyInstance(
    topology: SourceTopologyInstance,
    capabilityKey: AdapterCapabilityKey
  ): AdapterResult<BoundSourceInstance> {
    const bound = pluginRegistry.bindInstance(topology, capabilityKey);
    if (bound.ok) {
      subjectBindings.set(`${topology.instanceId}::${capabilityKey}`, bound.value);
    }
    return bound;
  }

  async function checkInstanceConnection(params: Readonly<{
    subject: string;
    accessEpoch: string;
    generation: string;
    binding: BoundSourceInstance;
    runId: string;
    scopeKey: string;
    signal: AbortSignal;
  }>) {
    const isAuth = () => broker.isAuthorized(params.subject, params.accessEpoch, params.generation);
    if (!isAuth()) {
      return { ok: false as const, error: { code: 'revoked' as const, message: 'Subject not authorized for this epoch/generation' } };
    }
    const observedAt = nowIso();
    const ctx: RunContext = Object.freeze({
      runId: params.runId,
      instanceId: params.binding.instanceId,
      sourceInstanceId: params.binding.sourceInstanceId,
      authorizationPartition: `${params.subject}:${params.binding.sourceInstanceId}`,
      accessEpoch: params.accessEpoch,
      generation: params.generation,
      scopeKey: params.scopeKey,
      observedAt,
      signal: params.signal
    });
    const port = createScopedReadPort({
      binding: params.binding,
      isAuthorized: isAuth,
      resolveCredential: (sourceId, authMode) => broker.resolve(params.subject, sourceId, authMode),
      transport: async req => {
        const material = req.credential.mode === 'public'
          ? undefined
          : broker.materializeForTrustedTransport(req.credential.handleId);
        return options.transport(req, material);
      }
    });
    const res = await params.binding.plugin.connector.check(ctx, port);
    if (!res.ok) return res;
    const declared = params.binding.targetPlatformVersion;
    const actual = res.value.serverVersion;
    const versionDrift = !!(declared && actual && !actual.startsWith(declared.replace(/^[a-z-]+-/, '')));
    return {
      ok: true as const,
      value: Object.freeze({
        ...res.value,
        ...(declared ? { targetPlatformVersion: declared } : {}),
        versionDrift
      })
    };
  }

  async function syncInstancePage(params: Readonly<{
    subject: string;
    accessEpoch: string;
    generation: string;
    binding: BoundSourceInstance;
    request: ReadRequest;
    runId: string;
    scopeKey: string;
    signal: AbortSignal;
  }>): Promise<AdapterResult<Readonly<{ mapped: MappingOutput; coverage: 'complete' | 'partial' | 'unknown'; candidateCheckpoint?: string }>>> {
    const isAuth = () => broker.isAuthorized(params.subject, params.accessEpoch, params.generation);
    if (!isAuth()) {
      return { ok: false, error: { code: 'revoked', message: 'Subject not authorized for this epoch/generation' } };
    }
    const observedAt = nowIso();
    const ctx: RunContext = Object.freeze({
      runId: params.runId,
      instanceId: params.binding.instanceId,
      sourceInstanceId: params.binding.sourceInstanceId,
      authorizationPartition: `${params.subject}:${params.binding.sourceInstanceId}`,
      accessEpoch: params.accessEpoch,
      generation: params.generation,
      scopeKey: params.scopeKey,
      observedAt,
      signal: params.signal
    });
    const port = createScopedReadPort({
      binding: params.binding,
      isAuthorized: isAuth,
      resolveCredential: (sourceId, authMode) => broker.resolve(params.subject, sourceId, authMode),
      transport: async req => {
        const material = req.credential.mode === 'public'
          ? undefined
          : broker.materializeForTrustedTransport(req.credential.handleId);
        return options.transport(req, material);
      }
    });

    const pageResult = await params.binding.plugin.connector.readPage(ctx, params.request, port);
    if (!pageResult.ok) return pageResult;
    if (!isAuth()) {
      return { ok: false, error: { code: 'revoked', message: 'Authorization revoked before commit' } };
    }

    const enterprise = assets.getEnterprisePackage()?.manifest;
    const mapped = params.binding.plugin.mapper.map({
      observations: pageResult.value.observations,
      observedAt,
      sourceInstanceId: params.binding.sourceInstanceId,
      ruleSetRef: enterprise ? `${enterprise.packageId}@${enterprise.packageVersion}` : 'builtin',
      semanticVersionRef: params.binding.plugin.manifest.mapperVersion
    });

    const engine = getOrCreateEngine(params.subject);
    engine.ingest({
      requirements: mapped.requirements,
      tasks: mapped.tasks,
      codeActivities: mapped.codeActivities,
      deliveryRecords: mapped.deliveryRecords,
      linkHints: mapped.linkHints
    });

    return {
      ok: true,
      value: Object.freeze({
        mapped,
        coverage: pageResult.value.coverage,
        ...(pageResult.value.candidateCheckpoint ? { candidateCheckpoint: pageResult.value.candidateCheckpoint } : {})
      })
    };
  }

  function querySubjectGraph(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<CorrelationSnapshot> {
    if (!broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: getOrCreateEngine(subject).recompute() };
  }

  function querySubjectAssets(
    subject: string,
    accessEpoch: string,
    generation: string,
    query?: Parameters<typeof assets.projectContextAssets>[0]
  ): AdapterResult<ProjectedContextAssets> {
    if (!broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: assets.projectContextAssets(query) };
  }

  function revokeSubject(subject: string): void {
    broker.revoke(subject);
    subjectEngines.get(subject)?.clear();
    subjectEngines.delete(subject);
  }

  return Object.freeze({
    pluginRegistry,
    broker,
    assets,
    installAssetPackage,
    bindTopologyInstance,
    checkInstanceConnection,
    syncInstancePage,
    querySubjectGraph,
    querySubjectAssets,
    revokeSubject
  });
}
