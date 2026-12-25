import {
  canonicalStableJson,
  isValidSha256Digest,
  validateCustomLayerSpec,
  type AdapterCapabilityKey,
  type AdapterPlugin,
  type AdapterResult,
  type CalendarCandidate,
  type CodeActivityCandidate,
  type CorrelationExtractor,
  type CustomLayerSpec,
  type DeliveryRecordCandidate,
  type LinkHint,
  type MappingOutput,
  type ReadRequest,
  type RequirementCandidate,
  type SourceTopologyInstance,
  type TaskCandidate,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import {
  createCorrelationEngine,
  type CorrelationSnapshot
} from '../domains/adapter/correlation-engine.ts';
import {
  projectCustomLayers,
  type ProjectedLayerView
} from '../domains/adapter/layer-projector.ts';
import type {
  BoundSourceInstance,
  ScopedTransportRequest
} from '../domains/adapter/plugin-registry.ts';
import {
  computeManifestDigest,
  type ExternalApprovalRecord,
  type ProjectedContextAssets
} from '../domains/integration/asset-registry.ts';
import {
  DEFAULT_CHECKPOINT_SCOPE_KEY,
  type PersistedAssetHistoryRecord,
  type PersistedFeedbackRecord,
  type PersistedHostArtifactRecord,
  type PersistedPerceptionRuleRecord,
  type PersistedQuarantineRecord,
  type PersistedScheduleHistoryRecord,
  type PersistedSourceCheckpoint,
  type PersistedSourceHealthRecord,
  type PersistedSyncedEntityInput,
  type PersistedSyncedLinkHintInput
} from '../infrastructure/adapter-foundation-store.ts';
import { openAdapterFoundationStore } from '../infrastructure/sqlite-foundation.ts';
import {
  createAdapterFoundation,
  type StoredPersonalCredential
} from './adapter-foundation.ts';

export type PersistentAdapterFoundationOptions = Readonly<{
  businessDbPath: string;
  credentialDbPath: string;
  plugins: readonly AdapterPlugin[];
  transport: (
    req: ScopedTransportRequest,
    credentialMaterial?: StoredPersonalCredential
  ) => Promise<AdapterResult<unknown>>;
  extractors?: readonly CorrelationExtractor[];
  clock?: () => number;
  nowIso?: () => string;
}>;

export type InstalledPackageSummary = Readonly<{
  scope: 'enterprise' | 'system';
  slotKey: string;
  packageId: string;
  packageVersion: string;
  systemId?: string;
  digest: string;
  approvedBy: string;
  approvedAt: string;
  installedAt: string;
  manifest: TrustedAssetPackageManifest;
}>;

export type SubjectGrantInfo = Readonly<{
  subject: string;
  active: boolean;
  accessEpoch: string;
  generation: string;
  accessEpochNumber: number;
  generationNumber: number;
}>;

export type LocalCredentialStatusSummary = Readonly<{
  mode: 'token' | 'browser-session';
  valid: boolean;
  expiresAt?: string;
}>;

export type PersistentAdapterFoundation = Awaited<ReturnType<typeof openPersistentAdapterFoundation>>;

type InternalGrantState = {
  active: boolean;
  accessEpoch: number;
  generation: number;
};

type SubjectHydratedState = {
  engine: ReturnType<typeof createCorrelationEngine>;
  calendars: Map<string, CalendarCandidate>;
};

function normalizeScopeKey(scopeKey: string | undefined): string {
  if (typeof scopeKey !== 'string') return DEFAULT_CHECKPOINT_SCOPE_KEY;
  const trimmed = scopeKey.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_CHECKPOINT_SCOPE_KEY;
}

function checkpointKey(
  subject: string,
  sourceInstanceId: string,
  capability: string,
  scopeKey: string
): string {
  return `${subject}::${sourceInstanceId}::${capability}::${scopeKey}`;
}

function parseJsonStrict(json: string, label: string): unknown {
  try {
    return JSON.parse(json);
  } catch (error) {
    throw new Error(`Corrupted JSON in ${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseStoredCredential(
  authMode: 'token' | 'browser-session',
  payloadJson: string,
  expiresAt: string | null,
  label: string
): StoredPersonalCredential {
  const parsed = parseJsonStrict(payloadJson, label);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid credential payload in ${label}`);
  }
  const rec = parsed as Record<string, unknown>;
  if (authMode === 'token') {
    if (rec.mode !== 'token' || typeof rec.secret !== 'string' || rec.secret.length === 0) {
      throw new Error(`Invalid token credential payload in ${label}`);
    }
    return Object.freeze({ mode: 'token', secret: rec.secret });
  }
  if (rec.mode !== 'browser-session' ||
      typeof rec.cookieHeader !== 'string' || rec.cookieHeader.length === 0 ||
      typeof rec.expiresAt !== 'string' || rec.expiresAt.length === 0) {
    throw new Error(`Invalid browser-session credential payload in ${label}`);
  }
  if (expiresAt !== null && expiresAt !== rec.expiresAt) {
    throw new Error(`Mismatched expires_at metadata in ${label}`);
  }
  return Object.freeze({
    mode: 'browser-session',
    cookieHeader: rec.cookieHeader,
    expiresAt: rec.expiresAt
  });
}

function serializeEntity(entity: { kind: PersistedSyncedEntityInput['entityKind']; id: string; source: { sourceInstanceId: string } }): PersistedSyncedEntityInput {
  return Object.freeze({
    entityKind: entity.kind,
    entityId: entity.id,
    sourceInstanceId: entity.source.sourceInstanceId,
    payloadJson: JSON.stringify(entity)
  });
}

function serializeLinkHint(hint: LinkHint): PersistedSyncedLinkHintInput {
  return Object.freeze({
    hintId: hint.hintId,
    payloadJson: JSON.stringify(hint)
  });
}

/**
 * Durable SQLite/WAL composition root for the Enterprise Adapter Foundation (ADR-0005).
 *
 * Startup guarantees:
 * - Verifies every persisted installed asset manifest's SHA-256 digest and schema
 *   BEFORE loading into TrustedAssetRegistry (fails closed on disk tamper).
 * - Reloads subject grants, isolated local personal credentials (Auth-A tokens &
 *   Auth-B browser SSO cookies), source checkpoints, synced entities, and link hints.
 * - Persists every asset install, grant, revocation (clearing revoked subject data &
 *   credentials without affecting other subjects), credential change, and sync page
 *   atomically to SQLite/WAL.
 */
export async function openPersistentAdapterFoundation(
  options: PersistentAdapterFoundationOptions
) {
  const clock = options.clock ?? (() => Date.now());
  const nowIso = options.nowIso ?? (() => new Date(clock()).toISOString());
  const store = openAdapterFoundationStore(options.businessDbPath, options.credentialDbPath);

  const base = createAdapterFoundation({
    plugins: options.plugins,
    transport: options.transport,
    extractors: options.extractors,
    clock,
    nowIso,
    manageCorrelationGraph: false
  });

  const grants = new Map<string, InternalGrantState>();
  const checkpoints = new Map<string, PersistedSourceCheckpoint>();
  const subjectStates = new Map<string, SubjectHydratedState>();
  const subjectExplicitHints = new Map<string, Map<string, LinkHint>>();
  const subjectCredentialMeta = new Map<string, Map<string, StoredPersonalCredential>>();
  let closed = false;

  function ensureOpen(): void {
    if (closed) throw new Error('Persistent adapter foundation is closed');
  }

  function getOrCreateSubjectState(subject: string): SubjectHydratedState {
    let state = subjectStates.get(subject);
    if (!state) {
      const enterprise = base.assets.getEnterprisePackage()?.manifest;
      state = {
        engine: createCorrelationEngine({
          rules: enterprise?.correlationRules ?? [],
          extractors: options.extractors ?? []
        }),
        calendars: new Map()
      };
      subjectStates.set(subject, state);
    }
    return state;
  }

  function rebuildAllEnginesForActiveRules(): void {
    const enterprise = base.assets.getEnterprisePackage()?.manifest;
    for (const [subject, existing] of subjectStates.entries()) {
      const snapshot = existing.engine.recompute();
      const rebuilt = createCorrelationEngine({
        rules: enterprise?.correlationRules ?? [],
        extractors: options.extractors ?? []
      });
      const hints = subjectExplicitHints.get(subject);
      rebuilt.ingest({
        requirements: snapshot.requirements,
        tasks: snapshot.tasks,
        codeActivities: snapshot.codeActivities,
        deliveryRecords: snapshot.deliveryRecords,
        ...(hints && hints.size > 0 ? { linkHints: [...hints.values()] } : {})
      });
      existing.engine = rebuilt;
    }
  }

  function recordCredentialMeta(
    subject: string,
    sourceInstanceId: string,
    credential: StoredPersonalCredential
  ): void {
    let map = subjectCredentialMeta.get(subject);
    if (!map) {
      map = new Map();
      subjectCredentialMeta.set(subject, map);
    }
    map.set(sourceInstanceId, credential);
  }

  function deleteCredentialMeta(subject: string, sourceInstanceId: string): void {
    const map = subjectCredentialMeta.get(subject);
    if (!map) return;
    map.delete(sourceInstanceId);
    if (map.size === 0) subjectCredentialMeta.delete(subject);
  }

  // Startup hydration: verify persisted assets fail-closed BEFORE loading anything else.
  try {
    const persistedAssets = store.loadInstalledAssets();
    for (const row of persistedAssets) {
      if (!isValidSha256Digest(row.digest)) {
        throw new Error(`Persisted asset digest is invalid for ${row.scope}:${row.slotKey}`);
      }
      const parsed = parseJsonStrict(row.manifestJson, `installed_assets(${row.scope}:${row.slotKey})`);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Persisted asset manifest is not an object for ${row.scope}:${row.slotKey}`);
      }
      const manifest = parsed as TrustedAssetPackageManifest;
      const computedDigest = await computeManifestDigest(manifest);
      if (computedDigest !== row.digest) {
        throw new Error(
          `Persisted asset manifest integrity failure for ${row.scope}:${row.slotKey}: ` +
          `expected ${row.digest}, computed ${computedDigest}`
        );
      }
      if (manifest.scope !== row.scope ||
          manifest.packageId !== row.packageId ||
          manifest.packageVersion !== row.packageVersion ||
          (row.scope === 'enterprise' && (row.slotKey !== 'enterprise' || row.systemId !== null)) ||
          (row.scope === 'system' && (manifest.systemId !== row.slotKey || row.systemId !== row.slotKey))) {
        throw new Error(`Persisted asset metadata mismatch for ${row.scope}:${row.slotKey}`);
      }
      const installed = await base.installAssetPackage(manifest, Object.freeze({
        approvedDigest: row.digest,
        approvedBy: row.approvedBy,
        approvedAt: row.approvedAt
      }));
      if (!installed.ok) {
        throw new Error(
          `Persisted asset failed trusted registry verification for ${row.scope}:${row.slotKey}: ` +
          `${installed.error.code} ${installed.error.message ?? ''}`.trim()
        );
      }
    }

    // Hydrate subject grants directly into base.broker without any replay loop.
    // For inactive/revoked grants, purge any crash-leftover data & skip loading it
    // so revoked subject state can NEVER resurrect on later re-grant.
    const inactiveSubjects = new Set<string>();
    for (const row of store.loadGrants()) {
      if (!Number.isInteger(row.accessEpoch) || row.accessEpoch < 1 ||
          !Number.isInteger(row.generation) || row.generation < 1 ||
          row.accessEpoch !== row.generation) {
        throw new Error(`Corrupted persisted subject_grants row for subject ${row.subject}`);
      }
      base.broker.hydrateGrant(row.subject, row.active, row.accessEpoch, row.generation);
      grants.set(row.subject, {
        active: row.active,
        accessEpoch: row.accessEpoch,
        generation: row.generation
      });
      if (!row.active) {
        inactiveSubjects.add(row.subject);
      }
    }

    for (const subject of inactiveSubjects) {
      store.purgeInactiveSubjectData(subject);
    }

    // Hydrate isolated personal credentials (Auth-A tokens & Auth-B browser SSO cookies).
    for (const row of store.loadCredentials()) {
      if (inactiveSubjects.has(row.subject)) continue;
      const cred = parseStoredCredential(
        row.authMode,
        row.payloadJson,
        row.expiresAt,
        `personal_credentials(${row.subject}:${row.sourceInstanceId})`
      );
      base.broker.setCredential(row.subject, row.sourceInstanceId, cred);
      recordCredentialMeta(row.subject, row.sourceInstanceId, cred);
    }

    // Hydrate checkpoints (keyed by subject, sourceInstanceId, capability, scopeKey).
    for (const cp of store.loadCheckpoints()) {
      if (inactiveSubjects.has(cp.subject)) continue;
      checkpoints.set(
        checkpointKey(cp.subject, cp.sourceInstanceId, cp.capability, cp.scopeKey),
        cp
      );
    }

    // Hydrate synced entities and link hints per active subject.
    const synced = store.loadSubjectSyncedState();
    const entitiesBySubject = new Map<string, {
      requirements: RequirementCandidate[];
      tasks: TaskCandidate[];
      codeActivities: CodeActivityCandidate[];
      deliveryRecords: DeliveryRecordCandidate[];
      calendars: CalendarCandidate[];
    }>();

    const ensureBucket = (subject: string) => {
      let bucket = entitiesBySubject.get(subject);
      if (!bucket) {
        bucket = {
          requirements: [],
          tasks: [],
          codeActivities: [],
          deliveryRecords: [],
          calendars: []
        };
        entitiesBySubject.set(subject, bucket);
      }
      return bucket;
    };

    for (const row of synced.entities) {
      if (inactiveSubjects.has(row.subject)) continue;
      const parsed = parseJsonStrict(
        row.payloadJson,
        `synced_entities(${row.subject}:${row.entityKind}:${row.entityId})`
      );
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Invalid persisted entity payload for ${row.subject}:${row.entityKind}:${row.entityId}`);
      }
      const record = parsed as Record<string, unknown>;
      if (record.kind !== row.entityKind || record.id !== row.entityId) {
        throw new Error(`Persisted entity identity mismatch for ${row.subject}:${row.entityKind}:${row.entityId}`);
      }
      const bucket = ensureBucket(row.subject);
      if (row.entityKind === 'work.requirement') {
        bucket.requirements.push(parsed as RequirementCandidate);
      } else if (row.entityKind === 'work.task' || row.entityKind === 'work.defect' ||
                 row.entityKind === 'work.incident' || row.entityKind === 'work.change') {
        bucket.tasks.push(parsed as TaskCandidate);
      } else if (row.entityKind === 'code.branch' || row.entityKind === 'code.commit' ||
                 row.entityKind === 'code.merge-request') {
        bucket.codeActivities.push(parsed as CodeActivityCandidate);
      } else if (row.entityKind === 'delivery.build' || row.entityKind === 'delivery.deployment') {
        bucket.deliveryRecords.push(parsed as DeliveryRecordCandidate);
      } else if (row.entityKind === 'calendar.window') {
        bucket.calendars.push(parsed as CalendarCandidate);
      }
    }

    for (const row of synced.linkHints) {
      if (inactiveSubjects.has(row.subject)) continue;
      const parsed = parseJsonStrict(row.payloadJson, `synced_link_hints(${row.subject}:${row.hintId})`);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Invalid persisted link hint payload for ${row.subject}:${row.hintId}`);
      }
      const hint = parsed as LinkHint;
      if (hint.hintId !== row.hintId) {
        throw new Error(`Persisted link hint identity mismatch for ${row.subject}:${row.hintId}`);
      }
      let map = subjectExplicitHints.get(row.subject);
      if (!map) {
        map = new Map();
        subjectExplicitHints.set(row.subject, map);
      }
      map.set(hint.hintId, hint);
      ensureBucket(row.subject);
    }

    for (const [subject, bucket] of entitiesBySubject.entries()) {
      const state = getOrCreateSubjectState(subject);
      const hintsMap = subjectExplicitHints.get(subject);
      state.engine.ingest({
        requirements: bucket.requirements,
        tasks: bucket.tasks,
        codeActivities: bucket.codeActivities,
        deliveryRecords: bucket.deliveryRecords,
        ...(hintsMap && hintsMap.size > 0 ? { linkHints: [...hintsMap.values()] } : {})
      });
      for (const cal of bucket.calendars) {
        state.calendars.set(cal.id, cal);
      }
    }
  } catch (error) {
    store.close();
    throw error;
  }

  function formatGrant(subject: string, state: InternalGrantState): SubjectGrantInfo {
    return Object.freeze({
      subject,
      active: state.active,
      accessEpoch: `epoch-${state.accessEpoch}`,
      generation: `gen-${state.generation}`,
      accessEpochNumber: state.accessEpoch,
      generationNumber: state.generation
    });
  }

  function grant(subject: string): Readonly<{ accessEpoch: string; generation: string }> {
    ensureOpen();
    const prev = grants.get(subject);
    const next: InternalGrantState = {
      active: true,
      accessEpoch: (prev?.accessEpoch ?? 0) + 1,
      generation: (prev?.generation ?? 0) + 1
    };
    store.saveGrant({
      subject,
      active: true,
      accessEpoch: next.accessEpoch,
      generation: next.generation
    });
    const issued = base.broker.grant(subject);
    grants.set(subject, next);
    return issued;
  }

  function revokeSubject(subject: string): void {
    ensureOpen();
    const prev = grants.get(subject);
    const next: InternalGrantState = {
      active: false,
      accessEpoch: (prev?.accessEpoch ?? 0) + 1,
      generation: (prev?.generation ?? 0) + 1
    };

    // Single-transaction revocation + purge in businessDb + credential purge in credentialDb.
    store.revokeSubjectAtomic(subject, next.accessEpoch, next.generation);

    // Immediately abort in-flight reads and clear in-memory state for this subject only.
    base.revokeSubject(subject);
    subjectCredentialMeta.delete(subject);
    const state = subjectStates.get(subject);
    if (state) {
      state.engine.clear();
      state.calendars.clear();
      subjectStates.delete(subject);
    }
    subjectExplicitHints.delete(subject);
    for (const [key, cp] of checkpoints.entries()) {
      if (cp.subject === subject) checkpoints.delete(key);
    }
    grants.set(subject, next);
  }

  function isAuthorized(subject: string, accessEpoch: string, generation: string): boolean {
    if (closed) return false;
    return base.broker.isAuthorized(subject, accessEpoch, generation);
  }

  function getGrant(subject: string): SubjectGrantInfo | undefined {
    ensureOpen();
    const state = grants.get(subject);
    return state ? formatGrant(subject, state) : undefined;
  }

  function listGrants(): readonly SubjectGrantInfo[] {
    ensureOpen();
    return Object.freeze([...grants.entries()].map(([subject, state]) => formatGrant(subject, state)));
  }

  function setCredential(
    subject: string,
    sourceInstanceId: string,
    credential: StoredPersonalCredential
  ): void {
    ensureOpen();
    const frozen = Object.freeze({ ...credential });
    store.saveCredential({
      subject,
      sourceInstanceId,
      authMode: frozen.mode,
      payloadJson: JSON.stringify(frozen),
      expiresAt: frozen.mode === 'browser-session' ? frozen.expiresAt : null,
      updatedAt: nowIso()
    });
    base.broker.setCredential(subject, sourceInstanceId, frozen);
    recordCredentialMeta(subject, sourceInstanceId, frozen);
  }

  function clearCredential(subject: string, sourceInstanceId: string): void {
    ensureOpen();
    store.deleteCredential(subject, sourceInstanceId);
    base.broker.clearCredential(subject, sourceInstanceId);
    deleteCredentialMeta(subject, sourceInstanceId);
  }

  function listCredentialStatus(
    subject: string
  ): Readonly<Record<string, LocalCredentialStatusSummary>> {
    ensureOpen();
    const map = subjectCredentialMeta.get(subject);
    const summary: Record<string, LocalCredentialStatusSummary> = {};
    if (map) {
      const nowMs = clock();
      for (const [sourceInstanceId, cred] of map.entries()) {
        if (cred.mode === 'token') {
          summary[sourceInstanceId] = Object.freeze({ mode: 'token', valid: cred.secret.length > 0 });
        } else {
          const expiresMs = Date.parse(cred.expiresAt);
          summary[sourceInstanceId] = Object.freeze({
            mode: 'browser-session',
            valid: Number.isFinite(expiresMs) && expiresMs > nowMs,
            expiresAt: cred.expiresAt
          });
        }
      }
    }
    return Object.freeze(summary);
  }

  async function installAssetPackage(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ) {
    if (closed) {
      return { ok: false as const, error: { code: 'cancelled' as const, message: 'Persistent adapter foundation is closed' } };
    }
    const history = store.loadAssetHistory();
    const knownBad = new Set(history.filter(h => h.knownBad || h.revoked).map(h => h.digest));
    if (approval && isValidSha256Digest(approval.approvedDigest) && knownBad.has(approval.approvedDigest)) {
      return {
        ok: false as const,
        error: {
          code: 'forbidden' as const,
          message: `Asset digest ${approval.approvedDigest} is marked known-bad/revoked and cannot be installed`
        }
      };
    }

    // Validate manifest, approval, SHA-256 digest, system scope & minVersion BEFORE mutating memory.
    const prepared = await base.assets.prepareInstall(manifest, approval);
    if (!prepared.ok) return prepared;

    if (closed) {
      return { ok: false as const, error: { code: 'cancelled' as const, message: 'Persistent adapter foundation is closed' } };
    }
    const freshHistory = store.loadAssetHistory();
    const freshKnownBad = new Set(freshHistory.filter(h => h.knownBad || h.revoked).map(h => h.digest));
    const installed = prepared.value.installed;
    if (freshKnownBad.has(installed.digest)) {
      return {
        ok: false as const,
        error: {
          code: 'forbidden' as const,
          message: `Asset digest ${installed.digest} is marked known-bad/revoked and cannot be installed`
        }
      };
    }

    // Persist to SQLite FIRST so DB write failures never diverge from active in-memory registry.
    const slotKey = manifest.scope === 'system' ? manifest.systemId! : 'enterprise';
    store.saveInstalledAsset({
      scope: manifest.scope,
      slotKey,
      packageId: manifest.packageId,
      packageVersion: manifest.packageVersion,
      systemId: manifest.scope === 'system' ? manifest.systemId! : null,
      digest: installed.digest,
      manifestJson: canonicalStableJson(manifest),
      approvedBy: approval.approvedBy,
      approvedAt: approval.approvedAt,
      installedAt: nowIso()
    });

    const committed = base.assets.commitPreparedInstall(prepared.value);
    if (manifest.scope === 'enterprise') {
      rebuildAllEnginesForActiveRules();
    }

    return { ok: true as const, value: committed };
  }

  function unmountSystemPackage(systemId: string): boolean {
    ensureOpen();
    const removedInStore = store.unmountSystemAsset(systemId);
    const removedInMemory = base.assets.unmountSystemPackage(systemId);
    return removedInStore || removedInMemory;
  }

  function bindTopologyInstance(
    topology: SourceTopologyInstance,
    capabilityKey: AdapterCapabilityKey
  ): AdapterResult<BoundSourceInstance> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    return base.bindTopologyInstance(topology, capabilityKey);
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
    if (closed) {
      return { ok: false as const, error: { code: 'cancelled' as const, message: 'Persistent adapter foundation is closed' } };
    }
    return base.checkInstanceConnection(params);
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
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    const res = await base.syncInstancePage(params);
    if (!res.ok) {
      if (base.broker.isAuthorized(params.subject, params.accessEpoch, params.generation)) {
        store.saveSourceHealth({
          subject: params.subject,
          sourceInstanceId: params.binding.sourceInstanceId,
          status: 'stale',
          lastObservedAt: null,
          reason: res.error.message ?? res.error.code,
          updatedAt: nowIso()
        });
      }
      return res;
    }

    // Re-check authorization right before committing to durable storage.
    if (!base.broker.isAuthorized(params.subject, params.accessEpoch, params.generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Authorization revoked before durable commit' } };
    }

    const mapped = res.value.mapped;
    const updatedAt = nowIso();
    store.saveSourceHealth({
      subject: params.subject,
      sourceInstanceId: params.binding.sourceInstanceId,
      status: 'fresh',
      lastObservedAt: updatedAt,
      reason: null,
      updatedAt
    });
    const entities: PersistedSyncedEntityInput[] = [
      ...(mapped.requirements ?? []).map(serializeEntity),
      ...(mapped.tasks ?? []).map(serializeEntity),
      ...(mapped.codeActivities ?? []).map(serializeEntity),
      ...(mapped.deliveryRecords ?? []).map(serializeEntity),
      ...(mapped.calendars ?? []).map(serializeEntity)
    ];
    const hints: PersistedSyncedLinkHintInput[] = (mapped.linkHints ?? []).map(serializeLinkHint);
    const normalizedScopeKey = normalizeScopeKey(params.scopeKey);
    const checkpoint: PersistedSourceCheckpoint | undefined = res.value.candidateCheckpoint
      ? Object.freeze({
          subject: params.subject,
          sourceInstanceId: params.binding.sourceInstanceId,
          capability: params.request.capabilityKey,
          scopeKey: normalizedScopeKey,
          cursor: res.value.candidateCheckpoint,
          updatedAt
        })
      : undefined;

    store.commitSyncBatch({
      subject: params.subject,
      entities,
      hints,
      ...(checkpoint ? { checkpoint } : {}),
      updatedAt
    });

    const state = getOrCreateSubjectState(params.subject);
    state.engine.ingest({
      requirements: mapped.requirements,
      tasks: mapped.tasks,
      codeActivities: mapped.codeActivities,
      deliveryRecords: mapped.deliveryRecords,
      linkHints: mapped.linkHints
    });
    for (const cal of mapped.calendars ?? []) {
      state.calendars.set(cal.id, cal);
    }
    if (mapped.linkHints && mapped.linkHints.length > 0) {
      let map = subjectExplicitHints.get(params.subject);
      if (!map) {
        map = new Map();
        subjectExplicitHints.set(params.subject, map);
      }
      for (const hint of mapped.linkHints) map.set(hint.hintId, hint);
    }
    if (checkpoint) {
      checkpoints.set(
        checkpointKey(checkpoint.subject, checkpoint.sourceInstanceId, checkpoint.capability, checkpoint.scopeKey),
        checkpoint
      );
    }

    return res;
  }

  function querySubjectGraph(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<CorrelationSnapshot> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: getOrCreateSubjectState(subject).engine.recompute() };
  }

  function querySubjectCalendars(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly CalendarCandidate[]> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: Object.freeze([...getOrCreateSubjectState(subject).calendars.values()]) };
  }

  function querySubjectAssets(
    subject: string,
    accessEpoch: string,
    generation: string,
    query?: Parameters<typeof base.assets.projectContextAssets>[0]
  ): AdapterResult<ProjectedContextAssets> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    return base.querySubjectAssets(subject, accessEpoch, generation, query);
  }

  function listPersonalLayers(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly CustomLayerSpec[]> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const rows = store.loadPersonalLayers(subject);
    const layers: CustomLayerSpec[] = [];
    for (const row of rows) {
      const parsed = parseJsonStrict(row.specJson, `personal_custom_layers[${row.layerId}]`);
      const valid = validateCustomLayerSpec(parsed);
      if (valid.ok) layers.push(Object.freeze(parsed as CustomLayerSpec));
    }
    return { ok: true, value: Object.freeze(layers) };
  }

  function upsertPersonalLayer(
    subject: string,
    accessEpoch: string,
    generation: string,
    spec: CustomLayerSpec
  ): AdapterResult<CustomLayerSpec> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const valid = validateCustomLayerSpec(spec);
    if (!valid.ok) {
      return {
        ok: false,
        error: { code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason }
      };
    }
    store.savePersonalLayer(subject, spec.layerId, JSON.stringify(spec), nowIso());
    return { ok: true, value: Object.freeze(spec) };
  }

  function deletePersonalLayer(
    subject: string,
    accessEpoch: string,
    generation: string,
    layerId: string
  ): AdapterResult<Readonly<{ deleted: boolean }>> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: Object.freeze({ deleted: store.deletePersonalLayer(subject, layerId) }) };
  }

  function projectSubjectLayers(
    subject: string,
    accessEpoch: string,
    generation: string,
    maxItemsPerLayer?: number
  ): AdapterResult<readonly ProjectedLayerView[]> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const enterpriseLayers = base.assets.getEnterprisePackage()?.manifest.layers ?? [];
    const personalRes = listPersonalLayers(subject, accessEpoch, generation);
    if (!personalRes.ok) return personalRes;
    const state = getOrCreateSubjectState(subject);
    const projected = projectCustomLayers({
      enterpriseLayers,
      personalLayers: personalRes.value,
      snapshot: state.engine.recompute(),
      calendars: [...state.calendars.values()],
      ...(maxItemsPerLayer !== undefined ? { maxItemsPerLayer } : {})
    });
    return { ok: true, value: projected };
  }

  function getCheckpoint(
    subject: string,
    sourceInstanceId: string,
    capability: string,
    scopeKey?: string
  ): PersistedSourceCheckpoint | undefined {
    ensureOpen();
    if (scopeKey !== undefined) {
      return checkpoints.get(
        checkpointKey(subject, sourceInstanceId, capability, normalizeScopeKey(scopeKey))
      );
    }
    const defaultHit = checkpoints.get(
      checkpointKey(subject, sourceInstanceId, capability, DEFAULT_CHECKPOINT_SCOPE_KEY)
    );
    if (defaultHit) return defaultHit;
    const matches: PersistedSourceCheckpoint[] = [];
    for (const cp of checkpoints.values()) {
      if (cp.subject === subject && cp.sourceInstanceId === sourceInstanceId && cp.capability === capability) {
        matches.push(cp);
      }
    }
    return matches.length === 1 ? matches[0] : undefined;
  }

  function listCheckpoints(subject?: string): readonly PersistedSourceCheckpoint[] {
    ensureOpen();
    const list: PersistedSourceCheckpoint[] = [];
    for (const cp of checkpoints.values()) {
      if (subject === undefined || cp.subject === subject) list.push(cp);
    }
    return Object.freeze(list);
  }

  function listInstalledPackages(): readonly InstalledPackageSummary[] {
    ensureOpen();
    return Object.freeze(store.loadInstalledAssets().map(row => Object.freeze({
      scope: row.scope,
      slotKey: row.slotKey,
      packageId: row.packageId,
      packageVersion: row.packageVersion,
      ...(row.systemId ? { systemId: row.systemId } : {}),
      digest: row.digest,
      approvedBy: row.approvedBy,
      approvedAt: row.approvedAt,
      installedAt: row.installedAt,
      manifest: JSON.parse(row.manifestJson) as TrustedAssetPackageManifest
    })));
  }

  function listAssetHistory(): readonly PersistedAssetHistoryRecord[] {
    ensureOpen();
    return store.loadAssetHistory();
  }

  function markDigestKnownBad(
    digest: string,
    markOptions?: Readonly<{ revoked?: boolean }>
  ): boolean {
    ensureOpen();
    return store.markDigestKnownBad(digest, markOptions);
  }

  function quarantineGroup(groupKey: string, reason: string, feedbackId?: string): PersistedQuarantineRecord {
    ensureOpen();
    const record: PersistedQuarantineRecord = Object.freeze({
      groupKey,
      reason,
      feedbackId: feedbackId ?? null,
      quarantinedAt: nowIso()
    });
    store.saveQuarantine(record);
    return record;
  }

  function clearQuarantine(groupKey: string, resolutionNote?: string): boolean {
    ensureOpen();
    return store.clearQuarantine(groupKey, nowIso(), resolutionNote);
  }

  function listQuarantines(): readonly PersistedQuarantineRecord[] {
    ensureOpen();
    return store.loadQuarantines();
  }

  function upsertPerceptionRule(
    subject: string,
    accessEpoch: string,
    generation: string,
    rule: Readonly<{ ruleId: string; kind: string; target: string; value?: string; reason: string }>
  ): AdapterResult<PersistedPerceptionRuleRecord> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const record: PersistedPerceptionRuleRecord = Object.freeze({
      subject,
      ruleId: rule.ruleId,
      kind: rule.kind,
      target: rule.target,
      value: rule.value ?? null,
      reason: rule.reason,
      confirmedAt: nowIso()
    });
    store.savePerceptionRule(record);
    return { ok: true, value: record };
  }

  function deletePerceptionRule(
    subject: string,
    accessEpoch: string,
    generation: string,
    ruleId: string
  ): AdapterResult<Readonly<{ deleted: boolean }>> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: Object.freeze({ deleted: store.deletePerceptionRule(subject, ruleId) }) };
  }

  function listPerceptionRules(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly PersistedPerceptionRuleRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadPerceptionRules(subject) };
  }

  function saveFeedbackRecord(record: PersistedFeedbackRecord): void {
    ensureOpen();
    store.saveFeedback(record);
  }

  function listFeedbackRecords(): readonly PersistedFeedbackRecord[] {
    ensureOpen();
    return store.loadFeedback();
  }

  function recordHostArtifact(
    subject: string,
    accessEpoch: string,
    generation: string,
    artifact: Readonly<{
      artifactId: string;
      sessionId: string;
      workspaceId?: string;
      targetId: string;
      kind: 'branch' | 'commit' | 'pr' | 'files';
      label: string;
      ref?: string;
      observedAt?: string;
    }>
  ): AdapterResult<PersistedHostArtifactRecord> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const record: PersistedHostArtifactRecord = Object.freeze({
      subject,
      artifactId: artifact.artifactId,
      sessionId: artifact.sessionId,
      workspaceId: artifact.workspaceId ?? null,
      targetId: artifact.targetId,
      kind: artifact.kind,
      label: artifact.label,
      ref: artifact.ref ?? null,
      observedAt: artifact.observedAt ?? nowIso()
    });
    store.saveHostArtifact(record);
    return { ok: true, value: record };
  }

  function listHostArtifacts(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly PersistedHostArtifactRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadHostArtifacts(subject) };
  }

  function recordSourceHealth(
    subject: string,
    sourceInstanceId: string,
    status: 'fresh' | 'stale' | 'unknown',
    reason?: string
  ): void {
    ensureOpen();
    const at = nowIso();
    store.saveSourceHealth({
      subject,
      sourceInstanceId,
      status,
      lastObservedAt: status === 'fresh' ? at : null,
      reason: reason ?? null,
      updatedAt: at
    });
  }

  function listSourceHealth(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly PersistedSourceHealthRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadSourceHealth(subject) };
  }

  function saveScheduleHistory(
    subject: string,
    requirementId: string,
    originalPlan: string,
    currentPlan: string,
    changesJson: string
  ): void {
    ensureOpen();
    store.saveScheduleHistory({
      subject,
      requirementId,
      originalPlan,
      currentPlan,
      changesJson,
      updatedAt: nowIso()
    });
  }

  function listScheduleHistory(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly PersistedScheduleHistoryRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadScheduleHistory(subject) };
  }

  function close(): void {
    if (closed) return;
    closed = true;
    store.close();
  }

  // Persisting facade over broker & assets so both top-level methods and nested
  // `.broker` / `.assets` calls stay 100% consistent with SQLite.
  const persistingBroker = Object.freeze({
    grant,
    revoke: revokeSubject,
    isAuthorized,
    setCredential,
    clearCredential,
    resolve: base.broker.resolve,
    materializeForTrustedTransport: base.broker.materializeForTrustedTransport,
    consumeForTrustedTransport: base.broker.consumeForTrustedTransport,
    releaseHandle: base.broker.releaseHandle,
    activeHandleCount: base.broker.activeHandleCount
  });

  const persistingAssets = Object.freeze({
    installPackage: installAssetPackage,
    unmountSystemPackage,
    getEnterprisePackage: base.assets.getEnterprisePackage,
    getSystemPackage: base.assets.getSystemPackage,
    projectContextAssets: base.assets.projectContextAssets
  });

  return Object.freeze({
    pluginRegistry: base.pluginRegistry,
    broker: persistingBroker,
    assets: persistingAssets,
    installAssetPackage,
    unmountSystemPackage,
    bindTopologyInstance,
    checkInstanceConnection,
    syncInstancePage,
    querySubjectGraph,
    querySubjectCalendars,
    querySubjectAssets,
    listPersonalLayers,
    upsertPersonalLayer,
    deletePersonalLayer,
    projectSubjectLayers,
    grant,
    revokeSubject,
    isAuthorized,
    getGrant,
    listGrants,
    setCredential,
    clearCredential,
    listCredentialStatus,
    getCheckpoint,
    listCheckpoints,
    listInstalledPackages,
    listAssetHistory,
    markDigestKnownBad,
    quarantineGroup,
    clearQuarantine,
    listQuarantines,
    upsertPerceptionRule,
    deletePerceptionRule,
    listPerceptionRules,
    saveFeedbackRecord,
    listFeedbackRecords,
    recordHostArtifact,
    listHostArtifacts,
    recordSourceHealth,
    listSourceHealth,
    saveScheduleHistory,
    listScheduleHistory,
    close
  });
}

export const createPersistentAdapterFoundation = openPersistentAdapterFoundation;
