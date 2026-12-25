import type {
  AdapterAuthMode,
  AdapterCapabilityKey,
  AdapterPlugin,
  AdapterResult,
  CorrelationExtractor,
  LinkHint,
  MappingOutput,
  ReadRequest,
  RunContext,
  SourceTopologyInstance,
  TrustedAssetPackageManifest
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

export type StoredPersonalCredential =
  | Readonly<{ mode: 'token'; secret: string }>
  | Readonly<{ mode: 'browser-session'; cookieHeader: string; expiresAt: string }>;

export type BrokerGrantInfo = Readonly<{
  subject: string;
  active: boolean;
  accessEpoch: string;
  generation: string;
  accessEpochNumber: number;
  generationNumber: number;
}>;

type SubjectGrant = {
  active: boolean;
  accessEpoch: number;
  generation: number;
};

function hasVersionDrift(declared: string | undefined, actual: string | undefined): boolean {
  if (!declared || !actual) return false;
  const bare = declared.replace(/^[a-z-]+-/, '');
  if (!bare) return false;
  const matches =
    actual === declared ||
    actual.startsWith(`${declared}.`) ||
    actual.startsWith(`${declared}-`) ||
    actual === bare ||
    actual.startsWith(`${bare}.`) ||
    actual.startsWith(`${bare}-`);
  return !matches;
}

/**
 * Local personal Credential Broker (ADR-0005).
 * Holds per-subject Auth-A tokens and Auth-B local browser SSO cookies strictly
 * in local private state — never serialized into shared Enterprise/System
 * Adapter artifacts, logs, or external model prompts.
 */
export function createLocalCredentialBroker(clock: () => number = () => Date.now()) {
  const grants = new Map<string, SubjectGrant>();
  const credentialsBySubject = new Map<string, Map<string, StoredPersonalCredential>>();
  const handles = new Map<string, Readonly<{ subject: string; sourceInstanceId: string; credential: StoredPersonalCredential }>>();
  let seq = 0;

  function clearHandlesFor(subject: string, sourceInstanceId?: string): void {
    for (const [handleId, entry] of handles.entries()) {
      if (entry.subject === subject && (sourceInstanceId === undefined || entry.sourceInstanceId === sourceInstanceId)) {
        handles.delete(handleId);
      }
    }
  }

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

  function hydrateGrant(
    subject: string,
    active: boolean,
    accessEpoch: number,
    generation: number
  ): void {
    if (!Number.isInteger(accessEpoch) || accessEpoch < 1 ||
        !Number.isInteger(generation) || generation < 1) {
      throw new Error(`Invalid hydrated grant epoch/generation for subject ${subject}`);
    }
    grants.set(subject, { active, accessEpoch, generation });
    if (!active) {
      credentialsBySubject.delete(subject);
      clearHandlesFor(subject);
    }
  }

  function revoke(subject: string): void {
    const prev = grants.get(subject);
    grants.set(subject, {
      active: false,
      accessEpoch: (prev?.accessEpoch ?? 0) + 1,
      generation: (prev?.generation ?? 0) + 1
    });
    credentialsBySubject.delete(subject);
    clearHandlesFor(subject);
  }

  function formatGrantInfo(subject: string, state: SubjectGrant): BrokerGrantInfo {
    return Object.freeze({
      subject,
      active: state.active,
      accessEpoch: `epoch-${state.accessEpoch}`,
      generation: `gen-${state.generation}`,
      accessEpochNumber: state.accessEpoch,
      generationNumber: state.generation
    });
  }

  function getGrant(subject: string): BrokerGrantInfo | undefined {
    const state = grants.get(subject);
    return state ? formatGrantInfo(subject, state) : undefined;
  }

  function listGrants(): readonly BrokerGrantInfo[] {
    return Object.freeze(
      [...grants.entries()].map(([subject, state]) => formatGrantInfo(subject, state))
    );
  }

  function isAuthorized(subject: string, accessEpoch: string, generation: string): boolean {
    const current = grants.get(subject);
    return !!current && current.active &&
      `epoch-${current.accessEpoch}` === accessEpoch &&
      `gen-${current.generation}` === generation;
  }

  function setCredential(subject: string, sourceInstanceId: string, credential: StoredPersonalCredential): void {
    clearHandlesFor(subject, sourceInstanceId);
    let subjectCreds = credentialsBySubject.get(subject);
    if (!subjectCreds) {
      subjectCreds = new Map();
      credentialsBySubject.set(subject, subjectCreds);
    }
    subjectCreds.set(sourceInstanceId, Object.freeze({ ...credential }));
  }

  function clearCredential(subject: string, sourceInstanceId: string): void {
    const subjectCreds = credentialsBySubject.get(subject);
    if (subjectCreds) {
      subjectCreds.delete(sourceInstanceId);
      if (subjectCreds.size === 0) credentialsBySubject.delete(subject);
    }
    clearHandlesFor(subject, sourceInstanceId);
  }

  function resolve(
    subject: string,
    sourceInstanceId: string,
    authMode: AdapterAuthMode
  ): AdapterResult<ResolvedCredentialHandle> {
    if (authMode === 'public') return { ok: true, value: { mode: 'public' } };
    const stored = credentialsBySubject.get(subject)?.get(sourceInstanceId);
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

  /** One-time trusted transport consumption: reads and immediately deletes handle. */
  function consumeForTrustedTransport(handleId: string): StoredPersonalCredential | undefined {
    const entry = handles.get(handleId);
    if (!entry) return undefined;
    handles.delete(handleId);
    return entry.credential;
  }

  function releaseHandle(handleId: string): boolean {
    return handles.delete(handleId);
  }

  function activeHandleCount(): number {
    return handles.size;
  }

  return Object.freeze({
    grant,
    hydrateGrant,
    revoke,
    getGrant,
    listGrants,
    isAuthorized,
    setCredential,
    clearCredential,
    resolve,
    materializeForTrustedTransport,
    consumeForTrustedTransport,
    releaseHandle,
    activeHandleCount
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
  /** Set false when an outer durable composition root owns the authoritative per-subject CorrelationEngine. */
  manageCorrelationGraph?: boolean;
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
  const manageCorrelationGraph = options.manageCorrelationGraph !== false;

  const subjectEngines = new Map<string, ReturnType<typeof createCorrelationEngine>>();
  const subjectExplicitHints = new Map<string, Map<string, LinkHint>>();
  const subjectAbortControllers = new Map<string, Set<AbortController>>();

  function trackSubjectAbortController(subject: string): AbortController {
    const controller = new AbortController();
    let set = subjectAbortControllers.get(subject);
    if (!set) {
      set = new Set();
      subjectAbortControllers.set(subject, set);
    }
    set.add(controller);
    return controller;
  }

  function untrackSubjectAbortController(subject: string, controller: AbortController): void {
    const set = subjectAbortControllers.get(subject);
    if (!set) return;
    set.delete(controller);
    if (set.size === 0) subjectAbortControllers.delete(subject);
  }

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
    if (!manageCorrelationGraph) return;
    const enterprise = assets.getEnterprisePackage()?.manifest;
    for (const [subject, existing] of subjectEngines.entries()) {
      const snapshot = existing.recompute();
      const rebuilt = createCorrelationEngine({
        rules: enterprise?.correlationRules ?? [],
        extractors: options.extractors ?? []
      });
      const explicitHints = subjectExplicitHints.get(subject);
      rebuilt.ingest({
        requirements: snapshot.requirements,
        tasks: snapshot.tasks,
        codeActivities: snapshot.codeActivities,
        deliveryRecords: snapshot.deliveryRecords,
        documents: snapshot.documents,
        discussions: snapshot.discussions,
        ...(explicitHints && explicitHints.size > 0 ? { linkHints: [...explicitHints.values()] } : {})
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
    return pluginRegistry.bindInstance(topology, capabilityKey);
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
    const opController = trackSubjectAbortController(params.subject);
    const combinedSignal = AbortSignal.any([params.signal, opController.signal]);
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
      signal: combinedSignal
    });
    const port = createScopedReadPort({
      binding: params.binding,
      isAuthorized: isAuth,
      resolveCredential: (sourceId, authMode) => broker.resolve(params.subject, sourceId, authMode),
      transport: async req => {
        const handleId = req.credential.mode === 'public' ? undefined : req.credential.handleId;
        try {
          const material = handleId === undefined
            ? undefined
            : broker.consumeForTrustedTransport(handleId);
          if (handleId !== undefined && !material) {
            return { ok: false, error: { code: 'unauthenticated', message: 'Credential handle missing or already consumed' } };
          }
          return await options.transport(req, material);
        } finally {
          if (handleId !== undefined) broker.releaseHandle(handleId);
        }
      }
    });
    try {
      const res = await params.binding.plugin.connector.check(ctx, port);
      if (!isAuth()) {
        return { ok: false as const, error: { code: 'revoked' as const, message: 'Authorization revoked while check in flight' } };
      }
      if (!res.ok) return res;
      const declared = params.binding.targetPlatformVersion;
      const actual = res.value.serverVersion;
      const versionDrift = hasVersionDrift(declared, actual);
      return {
        ok: true as const,
        value: Object.freeze({
          ...res.value,
          ...(declared ? { targetPlatformVersion: declared } : {}),
          versionDrift
        })
      };
    } finally {
      untrackSubjectAbortController(params.subject, opController);
    }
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
  }>): Promise<AdapterResult<Readonly<{ mapped: MappingOutput; coverage: 'complete' | 'partial' | 'unknown'; candidateCheckpoint?: string; nextPageToken?: string }>>> {
    const isAuth = () => broker.isAuthorized(params.subject, params.accessEpoch, params.generation);
    if (!isAuth()) {
      return { ok: false, error: { code: 'revoked', message: 'Subject not authorized for this epoch/generation' } };
    }
    const opController = trackSubjectAbortController(params.subject);
    const combinedSignal = AbortSignal.any([params.signal, opController.signal]);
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
      signal: combinedSignal
    });
    const port = createScopedReadPort({
      binding: params.binding,
      isAuthorized: isAuth,
      resolveCredential: (sourceId, authMode) => broker.resolve(params.subject, sourceId, authMode),
      transport: async req => {
        const handleId = req.credential.mode === 'public' ? undefined : req.credential.handleId;
        try {
          const material = handleId === undefined
            ? undefined
            : broker.consumeForTrustedTransport(handleId);
          if (handleId !== undefined && !material) {
            return { ok: false, error: { code: 'unauthenticated', message: 'Credential handle missing or already consumed' } };
          }
          return await options.transport(req, material);
        } finally {
          if (handleId !== undefined) broker.releaseHandle(handleId);
        }
      }
    });

    try {
      const pageResult = await params.binding.plugin.connector.readPage(ctx, params.request, port);
      if (!isAuth()) {
        return { ok: false, error: { code: 'revoked', message: 'Authorization revoked before commit' } };
      }
      if (!pageResult.ok) return pageResult;

      const enterprise = assets.getEnterprisePackage()?.manifest;
      const mapped = params.binding.plugin.mapper.map({
        observations: pageResult.value.observations,
        observedAt,
        sourceInstanceId: params.binding.sourceInstanceId,
        ruleSetRef: enterprise ? `${enterprise.packageId}@${enterprise.packageVersion}` : 'builtin',
        semanticVersionRef: params.binding.plugin.manifest.mapperVersion
      });

      if (manageCorrelationGraph) {
        const engine = getOrCreateEngine(params.subject);
        engine.ingest({
          requirements: mapped.requirements,
          tasks: mapped.tasks,
          codeActivities: mapped.codeActivities,
          deliveryRecords: mapped.deliveryRecords,
          documents: mapped.documents,
          discussions: mapped.discussions,
          linkHints: mapped.linkHints
        });
        if (mapped.linkHints && mapped.linkHints.length > 0) {
          let hintMap = subjectExplicitHints.get(params.subject);
          if (!hintMap) {
            hintMap = new Map();
            subjectExplicitHints.set(params.subject, hintMap);
          }
          for (const hint of mapped.linkHints) {
            hintMap.set(hint.hintId, hint);
          }
        }
      }

      return {
        ok: true,
        value: Object.freeze({
          mapped,
          coverage: pageResult.value.coverage,
          ...(pageResult.value.candidateCheckpoint ? { candidateCheckpoint: pageResult.value.candidateCheckpoint } : {}),
          ...(pageResult.value.nextPageToken ? { nextPageToken: pageResult.value.nextPageToken } : {})
        })
      };
    } finally {
      untrackSubjectAbortController(params.subject, opController);
    }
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
    const activeControllers = subjectAbortControllers.get(subject);
    if (activeControllers) {
      subjectAbortControllers.delete(subject);
      for (const controller of activeControllers) {
        controller.abort(new Error('Subject authorization revoked'));
      }
    }
    subjectEngines.get(subject)?.clear();
    subjectEngines.delete(subject);
    subjectExplicitHints.delete(subject);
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
