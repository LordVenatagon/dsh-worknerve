import {
  canonicalStableJson,
  isValidSha256Digest,
  validateCustomLayerSpec,
  type AdapterCapabilityKey,
  type AdapterPlugin,
  type AdapterResult,
  type ArchivedAssetManifestRecord,
  type AssetHistoryEntry,
  type AssetRevisionImpact,
  type CalendarCandidate,
  type CodeActivityCandidate,
  type CorrelationExtractor,
  type CustomLayerSpec,
  type DeliveryRecordCandidate,
  type DiscussionCandidate,
  type DocumentCandidate,
  type FeedbackTriageEntry,
  type HostArtifactEntry,
  type LinkHint,
  type MappingOutput,
  type NormalizedEntityKind,
  type PerceptionRuleEntry,
  type QuarantineRecordEntry,
  type ReadRequest,
  type RequirementCandidate,
  type ScheduleHistoryEntry,
  type SeenReceiptRecord,
  type SessionBindingRecord,
  type SourceCheckpointEntry,
  type SourceHealthEntry,
  type SourceTopologyInstance,
  type TaskCandidate,
  type TrustedAssetPackageManifest,
  type WorkshopWorkspaceRecord
} from '@worknerve/contracts/adapter-sdk';
import type { NextGenChange } from '@worknerve/contracts/nextgen';
import {
  createCorrelationEngine,
  shouldOverwriteEntity,
  type CorrelationSnapshot
} from '../domains/adapter/correlation-engine.ts';
import {
  projectEnterpriseToNextGen,
  type EnterpriseScheduleHistoryEntry
} from '../domains/adapter/enterprise-nextgen-projector.ts';
import {
  projectCustomLayers,
  type ProjectedLayerView
} from '../domains/adapter/layer-projector.ts';
import type {
  BoundSourceInstance,
  ScopedTransportRequest
} from '../domains/adapter/plugin-registry.ts';
import {
  evaluateKnowledgeGuardTransition,
  isQuarantineBlocking
} from '../domains/evolution/index.ts';
import {
  computeManifestDigest,
  type ExternalApprovalRecord,
  type InstalledAssetPackage,
  type ProjectedContextAssets
} from '../domains/integration/asset-registry.ts';
import {
  DEFAULT_CHECKPOINT_SCOPE_KEY,
  DEFAULT_SPACE_ID,
  type AppendFactInput,
  type ListFactsOptions,
  type RecordSourceWatermarkInput,
  type SourceWatermarkRecord,
  type SpaceAdapterAclRecord,
  type SyncedEntityInput,
  type SyncedLinkHintInput,
  type WitnessedFactRecord
} from '../infrastructure/adapter-foundation-store.ts';
import { openAdapterFoundationStore } from '../infrastructure/sqlite-foundation.ts';
import { createRevisionJournal } from '../kernels/reactive/index.ts';
import {
  assertEpochFence,
  EpochFenceError
} from '../kernels/transaction/index.ts';
import {
  createAdapterFoundation,
  type BrokerGrantInfo,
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

export type SubjectGrantInfo = BrokerGrantInfo;

export type LocalCredentialStatusSummary = Readonly<{
  mode: 'token' | 'browser-session';
  valid: boolean;
  expiresAt?: string;
}>;

export type StagedAssetPackageInstall = Readonly<{
  digest: string;
  installed: InstalledAssetPackage;
  revisionImpact?: AssetRevisionImpact;
  commit: () => Readonly<{
    installed: InstalledAssetPackage;
    revisionImpact?: AssetRevisionImpact;
  }>;
}>;

export type EpochFenceInput = Readonly<{
  accessEpoch: string;
  generation: string;
}>;

export type PersistentAdapterFoundation = Awaited<ReturnType<typeof openPersistentAdapterFoundation>>;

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
  if (
    rec.mode !== 'browser-session' ||
    typeof rec.cookieHeader !== 'string' ||
    rec.cookieHeader.length === 0 ||
    typeof rec.expiresAt !== 'string' ||
    rec.expiresAt.length === 0
  ) {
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

function serializeStandardEntity(entity: {
  kind: SyncedEntityInput['entityKind'];
  id: string;
  source: { sourceInstanceId: string };
}): SyncedEntityInput {
  return Object.freeze({
    entityKind: entity.kind,
    entityId: entity.id,
    sourceInstanceId: entity.source.sourceInstanceId,
    payloadJson: JSON.stringify(entity)
  });
}

function serializeDocOrDiscussion(
  entity: DocumentCandidate | DiscussionCandidate
): SyncedEntityInput {
  const entityId = entity.entityId || entity.id || '';
  const sourceInstanceId = entity.source?.sourceInstanceId ?? entity.sourceInstanceId;
  return Object.freeze({
    entityKind: entity.kind,
    entityId,
    sourceInstanceId,
    payloadJson: JSON.stringify(entity)
  });
}

function serializeLinkHint(hint: LinkHint): SyncedLinkHintInput {
  return Object.freeze({
    hintId: hint.hintId,
    payloadJson: JSON.stringify(hint)
  });
}

function shouldOverwriteDocOrDisc<
  T extends DocumentCandidate | DiscussionCandidate
>(existing: T | undefined, incoming: T): boolean {
  if (!existing) return true;
  // Remote wall-clock timestamps (updatedAt / occurredAt) are provenance metadata only;
  // never drop a newer locally witnessed observation based on remote clock order (ADR 0007 §2.3).
  const exRev =
    existing.source?.revision ??
    (existing.kind === 'work.document' ? existing.version : undefined);
  const inRev =
    incoming.source?.revision ??
    (incoming.kind === 'work.document' ? incoming.version : undefined);
  return shouldOverwriteEntity(
    { source: { ...(exRev !== undefined ? { revision: exRev } : {}) } },
    { source: { ...(inRev !== undefined ? { revision: inRev } : {}) } }
  );
}

function defaultEntityKindsForCapability(
  capabilityKey: AdapterCapabilityKey,
  mapped: MappingOutput
): readonly NormalizedEntityKind[] {
  const kinds = new Set<NormalizedEntityKind>();
  if (capabilityKey === 'requirements.read') {
    kinds.add('work.requirement');
  } else if (capabilityKey === 'tasks.read') {
    kinds.add('work.task');
    kinds.add('work.defect');
    kinds.add('work.incident');
    kinds.add('work.change');
  } else if (capabilityKey === 'code.read') {
    kinds.add('code.branch');
    kinds.add('code.commit');
    kinds.add('code.merge-request');
  } else if (capabilityKey === 'deployments.read') {
    kinds.add('delivery.build');
    kinds.add('delivery.deployment');
  } else if (capabilityKey === 'calendar.read' || capabilityKey === 'calendar.subscribe') {
    kinds.add('calendar.window');
  }
  for (const r of mapped.requirements ?? []) kinds.add(r.kind);
  for (const t of mapped.tasks ?? []) kinds.add(t.kind);
  for (const c of mapped.codeActivities ?? []) kinds.add(c.kind);
  for (const d of mapped.deliveryRecords ?? []) kinds.add(d.kind);
  for (const cal of mapped.calendars ?? []) kinds.add(cal.kind);
  for (const doc of mapped.documents ?? []) kinds.add(doc.kind);
  for (const disc of mapped.discussions ?? []) kinds.add(disc.kind);
  return Object.freeze([...kinds]);
}

function collectVerifiedGroupKeysFromAccepted(params: Readonly<{
  requirements: readonly RequirementCandidate[];
  tasks: readonly TaskCandidate[];
  codeActivities: readonly CodeActivityCandidate[];
  deliveryRecords: readonly DeliveryRecordCandidate[];
  calendars: readonly CalendarCandidate[];
  documents: readonly DocumentCandidate[];
  discussions: readonly DiscussionCandidate[];
}>): ReadonlySet<string> {
  const groups = new Set<string>();
  for (const r of params.requirements) if (r.groupKey) groups.add(r.groupKey);
  for (const t of params.tasks) if (t.groupKey) groups.add(t.groupKey);
  for (const c of params.codeActivities) if (c.groupKey) groups.add(c.groupKey);
  for (const d of params.deliveryRecords) if (d.groupKey) groups.add(d.groupKey);
  for (const cal of params.calendars) if (cal.groupKey) groups.add(cal.groupKey);
  for (const doc of params.documents) if (doc.groupKey) groups.add(doc.groupKey);
  for (const disc of params.discussions) if (disc.groupKey) groups.add(disc.groupKey);
  return groups;
}

/**
 * Durable SQLite/WAL composition root for the Enterprise Adapter Foundation (ADR-0005).
 *
 * Core invariants:
 * - Single epoch authority: `base.broker` hydrated from SQLite `subject_grants` (zero dual epoch maps).
 * - Fenced atomic sync commit: `synced_entities`, `synced_link_hints`, `source_checkpoints`,
 *   `source_health`, `schedule_history`, J02-A post-upgrade quarantine verification, and
 *   `subject_revisions` commit inside ONE SQLite WAL transaction after verifying `accessEpoch`.
 * - Monotonic commit revision journal (`createRevisionJournal()`): advances ONLY on writes, never on read.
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

  const revisionJournal = createRevisionJournal();
  const checkpoints = new Map<string, SourceCheckpointEntry>();
  const subjectStates = new Map<string, SubjectHydratedState>();
  const subjectExplicitHints = new Map<string, Map<string, LinkHint>>();
  const subjectCredentialMeta = new Map<string, Map<string, StoredPersonalCredential>>();
  let closed = false;
  let startupHydrated = false;

  function ensureOpen(): void {
    if (closed) throw new Error('Persistent adapter foundation is closed');
  }

  function assertSubjectFenceInDb(
    subject: string,
    fence: EpochFenceInput | undefined,
    context: string
  ): void {
    const dbGrant = store.loadGrant(subject);
    const memGrant = base.broker.getGrant(subject);
    if (fence) {
      if (!base.broker.isAuthorized(subject, fence.accessEpoch, fence.generation)) {
        throw new EpochFenceError(`Subject revoked or stale epoch during ${context}`);
      }
      assertEpochFence(
        fence,
        dbGrant
          ? {
              active: dbGrant.active,
              accessEpoch: `epoch-${dbGrant.accessEpoch}`,
              generation: `gen-${dbGrant.generation}`
            }
          : undefined,
        context
      );
      return;
    }
    if ((dbGrant && !dbGrant.active) || (memGrant && !memGrant.active)) {
      throw new EpochFenceError(`Subject ${subject} is revoked during ${context}`);
    }
  }

  function normalizeSpaceId(spaceId: string | undefined): string {
    return typeof spaceId === 'string' && spaceId.trim().length > 0 ? spaceId.trim() : DEFAULT_SPACE_ID;
  }

  function deriveAutoSeedCapabilitiesForTopology(inst: SourceTopologyInstance): readonly string[] {
    const plugin = base.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
    if (plugin) {
      const allowedOps = new Set(inst.allowedOperations);
      const caps = plugin.manifest.capabilities
        .filter(c => c.operationKeys.some(op => allowedOps.has(op)))
        .map(c => c.key);
      if (caps.length > 0) return Object.freeze([...new Set(caps)]);
    }
    return Object.freeze(['*']);
  }

  function seedDefaultRootSpaceAclsForManifest(
    manifest: TrustedAssetPackageManifest,
    grantedByHuman: string,
    preserveExistingRows = false
  ): void {
    const existingRootSources = preserveExistingRows
      ? new Set(store.listAllSpaceAdapterAclsForSpace(DEFAULT_SPACE_ID).map(r => r.sourceInstanceId))
      : undefined;
    for (const inst of manifest.topology) {
      if (existingRootSources?.has(inst.sourceInstanceId)) continue;
      store.grantSpaceAdapterAcl({
        spaceId: DEFAULT_SPACE_ID,
        sourceInstanceId: inst.sourceInstanceId,
        allowedCapabilities: deriveAutoSeedCapabilitiesForTopology(inst),
        grantedByHuman,
        grantCommitSeq: 0
      });
    }
  }

  function checkAdapterSpaceAcl(
    spaceId: string | undefined,
    sourceInstanceId: string,
    capability?: string,
    options?: Readonly<{ enforceUnseededNonDefault?: boolean }>
  ): Readonly<{ allowed: true }> | Readonly<{ allowed: false; message: string }> {
    const targetSpace = normalizeSpaceId(spaceId);
    const hasAclPolicy = store.hasAnySpaceAdapterAcl();
    if (!hasAclPolicy) {
      if (targetSpace === DEFAULT_SPACE_ID || options?.enforceUnseededNonDefault !== true) {
        return { allowed: true };
      }
    }
    if (store.isAdapterAllowedForSpace(targetSpace, sourceInstanceId, capability)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      message:
        `Adapter ${sourceInstanceId} is not authorized by space_adapter_acl for space ${targetSpace}` +
        (capability ? ` (capability ${capability})` : '')
    };
  }

  function createEmptySubjectState(): SubjectHydratedState {
    const enterprise = base.assets.getEnterprisePackage()?.manifest;
    return {
      engine: createCorrelationEngine({
        rules: enterprise?.correlationRules ?? [],
        extractors: options.extractors ?? []
      }),
      calendars: new Map()
    };
  }

  function hydrateSubjectFromStore(subject: string): SubjectHydratedState {
    const state = createEmptySubjectState();
    const synced = store.loadSubjectSyncedState(subject);
    const requirements: RequirementCandidate[] = [];
    const tasks: TaskCandidate[] = [];
    const codeActivities: CodeActivityCandidate[] = [];
    const deliveryRecords: DeliveryRecordCandidate[] = [];
    const calendars: CalendarCandidate[] = [];
    const documents: DocumentCandidate[] = [];
    const discussions: DiscussionCandidate[] = [];

    for (const row of synced.entities) {
      const parsed = parseJsonStrict(
        row.payloadJson,
        `synced_entities(${row.subject}:${row.entityKind}:${row.entityId})`
      );
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Invalid persisted entity payload for ${row.subject}:${row.entityKind}:${row.entityId}`);
      }
      const record = parsed as Record<string, unknown>;
      const recId = typeof record.id === 'string' && record.id.length > 0
        ? record.id
        : typeof record.entityId === 'string'
          ? record.entityId
          : undefined;
      if (record.kind !== row.entityKind || recId !== row.entityId) {
        throw new Error(`Persisted entity identity mismatch for ${row.subject}:${row.entityKind}:${row.entityId}`);
      }
      if (row.entityKind === 'work.requirement') {
        requirements.push(parsed as RequirementCandidate);
      } else if (
        row.entityKind === 'work.task' ||
        row.entityKind === 'work.defect' ||
        row.entityKind === 'work.incident' ||
        row.entityKind === 'work.change'
      ) {
        tasks.push(parsed as TaskCandidate);
      } else if (
        row.entityKind === 'code.branch' ||
        row.entityKind === 'code.commit' ||
        row.entityKind === 'code.merge-request'
      ) {
        codeActivities.push(parsed as CodeActivityCandidate);
      } else if (row.entityKind === 'delivery.build' || row.entityKind === 'delivery.deployment') {
        deliveryRecords.push(parsed as DeliveryRecordCandidate);
      } else if (row.entityKind === 'calendar.window') {
        calendars.push(parsed as CalendarCandidate);
      } else if (row.entityKind === 'work.document') {
        documents.push(parsed as DocumentCandidate);
      } else if (row.entityKind === 'work.discussion') {
        discussions.push(parsed as DiscussionCandidate);
      }
    }

    const hintsMap = new Map<string, LinkHint>();
    for (const row of synced.linkHints) {
      const parsed = parseJsonStrict(row.payloadJson, `synced_link_hints(${row.subject}:${row.hintId})`);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Invalid persisted link hint payload for ${row.subject}:${row.hintId}`);
      }
      const hint = parsed as LinkHint;
      if (hint.hintId !== row.hintId) {
        throw new Error(`Persisted link hint identity mismatch for ${row.subject}:${row.hintId}`);
      }
      hintsMap.set(hint.hintId, hint);
    }
    if (hintsMap.size > 0) {
      subjectExplicitHints.set(subject, hintsMap);
    } else {
      subjectExplicitHints.delete(subject);
    }

    if (
      requirements.length > 0 ||
      tasks.length > 0 ||
      codeActivities.length > 0 ||
      deliveryRecords.length > 0 ||
      documents.length > 0 ||
      discussions.length > 0 ||
      hintsMap.size > 0
    ) {
      state.engine.ingest({
        requirements,
        tasks,
        codeActivities,
        deliveryRecords,
        documents,
        discussions,
        ...(hintsMap.size > 0 ? { linkHints: [...hintsMap.values()] } : {})
      });
    }
    for (const cal of calendars) {
      state.calendars.set(cal.id, cal);
    }
    return state;
  }

  function getOrCreateSubjectState(subject: string): SubjectHydratedState {
    let state = subjectStates.get(subject);
    if (!state) {
      state = startupHydrated ? hydrateSubjectFromStore(subject) : createEmptySubjectState();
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
        documents: snapshot.documents,
        discussions: snapshot.discussions,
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
      if (
        manifest.scope !== row.scope ||
        manifest.packageId !== row.packageId ||
        manifest.packageVersion !== row.packageVersion ||
        (row.scope === 'enterprise' && (row.slotKey !== 'enterprise' || row.systemId !== null)) ||
        (row.scope === 'system' && (manifest.systemId !== row.slotKey || row.systemId !== row.slotKey))
      ) {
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
      seedDefaultRootSpaceAclsForManifest(manifest, row.approvedBy, true);
    }

    // Hydrate subject grants solely into base.broker (single source of truth!).
    const inactiveSubjects = new Set<string>();
    for (const row of store.loadGrants()) {
      if (
        !Number.isInteger(row.accessEpoch) ||
        row.accessEpoch < 1 ||
        !Number.isInteger(row.generation) ||
        row.generation < 1 ||
        row.accessEpoch !== row.generation
      ) {
        throw new Error(`Corrupted persisted subject_grants row for subject ${row.subject}`);
      }
      base.broker.hydrateGrant(row.subject, row.active, row.accessEpoch, row.generation);
      if (!row.active) {
        inactiveSubjects.add(row.subject);
      }
    }

    for (const subject of inactiveSubjects) {
      store.purgeInactiveSubjectData(subject);
    }

    for (const [subject, rev] of Object.entries(store.loadAllCommitRevisions())) {
      if (!inactiveSubjects.has(subject)) {
        revisionJournal.hydrate(subject, rev);
      }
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

    // Hydrate checkpoints.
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
      documents: DocumentCandidate[];
      discussions: DiscussionCandidate[];
    }>();

    const ensureBucket = (subject: string) => {
      let bucket = entitiesBySubject.get(subject);
      if (!bucket) {
        bucket = {
          requirements: [],
          tasks: [],
          codeActivities: [],
          deliveryRecords: [],
          calendars: [],
          documents: [],
          discussions: []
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
      const recId = typeof record.id === 'string' && record.id.length > 0
        ? record.id
        : typeof record.entityId === 'string'
          ? record.entityId
          : undefined;
      if (record.kind !== row.entityKind || recId !== row.entityId) {
        throw new Error(`Persisted entity identity mismatch for ${row.subject}:${row.entityKind}:${row.entityId}`);
      }
      const bucket = ensureBucket(row.subject);
      if (row.entityKind === 'work.requirement') {
        bucket.requirements.push(parsed as RequirementCandidate);
      } else if (
        row.entityKind === 'work.task' ||
        row.entityKind === 'work.defect' ||
        row.entityKind === 'work.incident' ||
        row.entityKind === 'work.change'
      ) {
        bucket.tasks.push(parsed as TaskCandidate);
      } else if (
        row.entityKind === 'code.branch' ||
        row.entityKind === 'code.commit' ||
        row.entityKind === 'code.merge-request'
      ) {
        bucket.codeActivities.push(parsed as CodeActivityCandidate);
      } else if (row.entityKind === 'delivery.build' || row.entityKind === 'delivery.deployment') {
        bucket.deliveryRecords.push(parsed as DeliveryRecordCandidate);
      } else if (row.entityKind === 'calendar.window') {
        bucket.calendars.push(parsed as CalendarCandidate);
      } else if (row.entityKind === 'work.document') {
        bucket.documents.push(parsed as DocumentCandidate);
      } else if (row.entityKind === 'work.discussion') {
        bucket.discussions.push(parsed as DiscussionCandidate);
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
        documents: bucket.documents,
        discussions: bucket.discussions,
        ...(hintsMap && hintsMap.size > 0 ? { linkHints: [...hintsMap.values()] } : {})
      });
      for (const cal of bucket.calendars) {
        state.calendars.set(cal.id, cal);
      }
    }
    startupHydrated = true;
  } catch (error) {
    store.close();
    throw error;
  }

  function grant(subject: string): Readonly<{ accessEpoch: string; generation: string }> {
    ensureOpen();
    const prev = base.broker.getGrant(subject);
    const nextEpoch = (prev?.accessEpochNumber ?? 0) + 1;
    const nextGen = (prev?.generationNumber ?? 0) + 1;
    store.saveGrant({
      subject,
      active: true,
      accessEpoch: nextEpoch,
      generation: nextGen
    });
    base.broker.hydrateGrant(subject, true, nextEpoch, nextGen);
    revisionJournal.hydrate(subject, store.getCommitRevision(subject));
    return Object.freeze({
      accessEpoch: `epoch-${nextEpoch}`,
      generation: `gen-${nextGen}`
    });
  }

  function revokeSubject(subject: string): void {
    ensureOpen();
    const prev = base.broker.getGrant(subject);
    const nextEpoch = (prev?.accessEpochNumber ?? 0) + 1;
    const nextGen = (prev?.generationNumber ?? 0) + 1;

    // Single-transaction revocation + purge + feedback_triage anonymization in businessDb + credential purge.
    store.revokeSubjectAtomic(subject, nextEpoch, nextGen);

    // Immediately abort in-flight reads and update base.broker (single source of truth).
    base.revokeSubject(subject);
    base.broker.hydrateGrant(subject, false, nextEpoch, nextGen);
    revisionJournal.clear(subject);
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
  }

  function isAuthorized(subject: string, accessEpoch: string, generation: string): boolean {
    if (closed) return false;
    return base.broker.isAuthorized(subject, accessEpoch, generation);
  }

  function getGrant(subject: string): SubjectGrantInfo | undefined {
    ensureOpen();
    return base.broker.getGrant(subject);
  }

  function listGrants(): readonly SubjectGrantInfo[] {
    ensureOpen();
    return base.broker.listGrants();
  }

  function getCommitRevision(subject: string): number {
    ensureOpen();
    return revisionJournal.currentRevision(subject);
  }

  function bumpSubjectCommitRevision(subject: string): number {
    const rev = store.bumpCommitRevision(subject, nowIso());
    return revisionJournal.hydrate(subject, rev);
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
    const priorHealth = store
      .loadSourceHealth(subject)
      .find(h => h.sourceInstanceId === sourceInstanceId);
    if (priorHealth && priorHealth.status !== 'fresh') {
      store.clearSourceHealth(subject, sourceInstanceId);
    }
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

  /**
   * Stages and validates an asset package install (digest, schema, secrets, knownBad check)
   * WITHOUT mutating SQLite or live `base.assets` until `commit()` is called.
   */
  async function stageAssetPackageInstall(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ): Promise<AdapterResult<StagedAssetPackageInstall>> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    const history = store.loadAssetHistory();
    const knownBad = new Set(history.filter(h => h.knownBad || h.revoked).map(h => h.digest));
    if (approval && isValidSha256Digest(approval.approvedDigest) && knownBad.has(approval.approvedDigest)) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: `Asset digest ${approval.approvedDigest} is marked known-bad/revoked and cannot be installed`
        }
      };
    }

    const prepared = await base.assets.prepareInstall(manifest, approval);
    if (!prepared.ok) return prepared;

    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    const freshHistory = store.loadAssetHistory();
    const freshKnownBad = new Set(freshHistory.filter(h => h.knownBad || h.revoked).map(h => h.digest));
    const installed = prepared.value.installed;
    if (freshKnownBad.has(installed.digest)) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: `Asset digest ${installed.digest} is marked known-bad/revoked and cannot be installed`
        }
      };
    }

    return {
      ok: true,
      value: Object.freeze({
        digest: installed.digest,
        installed,
        ...(prepared.value.revisionImpact ? { revisionImpact: prepared.value.revisionImpact } : {}),
        commit() {
          ensureOpen();
          const recheckHistory = store.loadAssetHistory();
          const recheckKnownBad = new Set(recheckHistory.filter(h => h.knownBad || h.revoked).map(h => h.digest));
          if (recheckKnownBad.has(installed.digest)) {
            throw new Error(`Asset digest ${installed.digest} was marked known-bad before commit`);
          }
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
          seedDefaultRootSpaceAclsForManifest(manifest, approval.approvedBy, false);
          if (manifest.scope === 'enterprise') {
            rebuildAllEnginesForActiveRules();
          }
          return committed;
        }
      })
    };
  }

  async function installAssetPackage(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ) {
    const staged = await stageAssetPackageInstall(manifest, approval);
    if (!staged.ok) return staged;
    const committed = staged.value.commit();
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

  function reconcileSourceBaseline(params: Readonly<{
    subject: string;
    accessEpoch: string;
    generation: string;
    sourceInstanceId: string;
    entityKinds: readonly NormalizedEntityKind[];
    retainEntityIds: readonly string[];
  }>): AdapterResult<Readonly<{ prunedEntityIds: readonly string[] }>> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(params.subject, params.accessEpoch, params.generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const retainSet = new Set(params.retainEntityIds);
    const kindSet = new Set<NormalizedEntityKind>(params.entityKinds);

    let dbPruned: readonly string[];
    try {
      dbPruned = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(
          params.subject,
          { accessEpoch: params.accessEpoch, generation: params.generation },
          'reconcileSourceBaseline'
        );
        const pruned = store.pruneSourceEntities(
          params.subject,
          params.sourceInstanceId,
          params.entityKinds,
          retainSet
        );
        if (pruned.length > 0) {
          const rev = store.bumpCommitRevision(params.subject, nowIso());
          revisionJournal.hydrate(params.subject, rev);
        }
        return pruned;
      });
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }

    const state = getOrCreateSubjectState(params.subject);
    const memPruned = state.engine.pruneBySource(params.sourceInstanceId, kindSet, retainSet);
    const calPruned: string[] = [];
    if (kindSet.has('calendar.window')) {
      for (const [calId, cal] of state.calendars.entries()) {
        if (cal.source.sourceInstanceId === params.sourceInstanceId && !retainSet.has(calId)) {
          state.calendars.delete(calId);
          calPruned.push(calId);
        }
      }
    }
    const allPruned = [...new Set([...dbPruned, ...memPruned, ...calPruned])];
    if (allPruned.length > 0) {
      const prunedSet = new Set(allPruned);
      const hintMap = subjectExplicitHints.get(params.subject);
      if (hintMap) {
        for (const [hintId, hint] of hintMap.entries()) {
          if (
            hint.sourceInstanceId === params.sourceInstanceId &&
            kindSet.has(hint.fromKind) &&
            prunedSet.has(hint.fromId)
          ) {
            hintMap.delete(hintId);
          }
        }
      }
    }
    return {
      ok: true,
      value: Object.freeze({ prunedEntityIds: Object.freeze(allPruned) })
    };
  }

  function clearCheckpoint(
    subject: string,
    sourceInstanceId: string,
    capability: string,
    scopeKey?: string
  ): boolean {
    ensureOpen();
    const normalizedScopeKey = normalizeScopeKey(scopeKey);
    const deletedInStore = store.deleteCheckpoint(subject, sourceInstanceId, capability, normalizedScopeKey);
    const deletedInMem = checkpoints.delete(
      checkpointKey(subject, sourceInstanceId, capability, normalizedScopeKey)
    );
    return deletedInStore || deletedInMem;
  }

  function computePostSyncScheduleUpdates(
    subject: string,
    state: SubjectHydratedState,
    observedAt: string,
    nextRevision: number
  ): readonly ScheduleHistoryEntry[] {
    const existingRows = store.loadScheduleHistory(subject);
    const priorScheduleHistory = new Map<string, EnterpriseScheduleHistoryEntry>();
    const corruptedIds = new Set<string>();
    for (const row of existingRows) {
      try {
        const parsed = JSON.parse(row.changesJson);
        if (!Array.isArray(parsed)) {
          corruptedIds.add(row.requirementId);
          continue;
        }
        priorScheduleHistory.set(
          row.requirementId,
          Object.freeze({
            originalPlan: row.originalPlan,
            currentPlan: row.currentPlan,
            changes: Object.freeze(parsed as NextGenChange[])
          })
        );
      } catch {
        // Never overwrite corrupted schedule_history rows silently; preserve corruption for fail-closed reads.
        corruptedIds.add(row.requirementId);
      }
    }

    const enterprisePkg = base.assets.getEnterprisePackage();
    const businessTimeZone =
      enterprisePkg?.manifest.calendarPolicy?.businessTimeZone ?? 'Asia/Singapore';
    const blockingQuarantines = store.loadQuarantines().filter(isQuarantineBlocking);

    const projected = projectEnterpriseToNextGen(
      state.engine.recompute(),
      [...state.calendars.values()],
      [],
      {
        sourceRevision: nextRevision,
        observedAt,
        businessTimeZone,
        subjectPersonId: subject,
        priorScheduleHistory,
        quarantinedGroups: blockingQuarantines.map(q => ({
          groupKey: q.groupKey,
          reason: q.reason,
          ...(q.feedbackId ? { feedbackId: q.feedbackId } : {}),
          quarantinedAt: q.quarantinedAt
        }))
      }
    );

    const updates: ScheduleHistoryEntry[] = [];
    for (const req of projected.snapshot.requirements) {
      // T3-10: Never persist synthetic fallback dates for undated requirements (scheduleCoverage !== 'complete').
      if (corruptedIds.has(req.id) || req.scheduleCoverage !== 'complete') continue;
      const prior = priorScheduleHistory.get(req.id);
      if (!prior || prior.currentPlan !== req.currentPlan || prior.changes.length !== req.changes.length) {
        updates.push(
          Object.freeze({
            subject,
            requirementId: req.id,
            originalPlan: req.originalPlan,
            currentPlan: req.currentPlan,
            changesJson: JSON.stringify(req.changes),
            updatedAt: observedAt
          })
        );
      }
    }
    return updates;
  }

  async function syncInstancePage(params: Readonly<{
    subject: string;
    accessEpoch: string;
    generation: string;
    binding: BoundSourceInstance;
    request: ReadRequest;
    runId: string;
    scopeKey: string;
    spaceId?: string;
    signal: AbortSignal;
    reconcileBaseline?: boolean;
    reconcileEntityKinds?: readonly NormalizedEntityKind[];
  }>): Promise<
    AdapterResult<
      Readonly<{
        mapped: MappingOutput;
        coverage: 'complete' | 'partial' | 'unknown';
        candidateCheckpoint?: string;
        nextPageToken?: string;
        prunedEntityIds?: readonly string[];
        resolvedQuarantines?: readonly string[];
      }>
    >
  > {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    const targetSpaceId = normalizeSpaceId(params.spaceId);
    const preAcl = checkAdapterSpaceAcl(
      targetSpaceId,
      params.binding.sourceInstanceId,
      params.request.capabilityKey,
      { enforceUnseededNonDefault: true }
    );
    if (!preAcl.allowed) {
      return { ok: false, error: { code: 'forbidden', message: preAcl.message } };
    }
    const fence: EpochFenceInput = {
      accessEpoch: params.accessEpoch,
      generation: params.generation
    };
    const res = await base.syncInstancePage(params);
    if (!res.ok) {
      if (base.broker.isAuthorized(params.subject, params.accessEpoch, params.generation)) {
        try {
          store.runInBusinessTransaction(() => {
            assertSubjectFenceInDb(params.subject, fence, 'syncInstancePage:sync-failure');
            const aclCheck = checkAdapterSpaceAcl(
              targetSpaceId,
              params.binding.sourceInstanceId,
              params.request.capabilityKey,
              { enforceUnseededNonDefault: true }
            );
            if (!aclCheck.allowed) return;
            const priorHealth = store
              .loadSourceHealth(params.subject)
              .find(h => h.sourceInstanceId === params.binding.sourceInstanceId);
            const at = nowIso();
            // Append an immutable SyncFailure fact without ever touching or wiping source_watermarks.
            store.appendFact({
              subject: params.subject,
              spaceId: targetSpaceId,
              principalKind: 'adapter',
              principalId: params.binding.sourceInstanceId,
              occHlc: at,
              factKind: 'SyncFailure',
              entityKey: params.binding.sourceInstanceId,
              payload: {
                sourceInstanceId: params.binding.sourceInstanceId,
                capabilityKey: params.request.capabilityKey,
                scopeKey: normalizeScopeKey(params.scopeKey),
                status: 'failed',
                errorCode: res.error.code,
                reason: res.error.message ?? res.error.code,
                priorLastObservedAt: priorHealth?.lastObservedAt ?? null
              },
              committedAt: at
            });
            // Do not poison an unauthenticated source that has never had a successful sync
            // with 'stale' ("unreachable with cached history").
            if (res.error.code === 'unauthenticated' && !priorHealth?.lastObservedAt) {
              return;
            }
            // Preserve prior lastObservedAt watermark untouched (never overwrite with null!).
            store.saveSourceHealth({
              subject: params.subject,
              sourceInstanceId: params.binding.sourceInstanceId,
              status: 'stale',
              lastObservedAt: priorHealth?.lastObservedAt ?? null,
              reason: res.error.message ?? res.error.code,
              updatedAt: at
            });
            revisionJournal.hydrate(params.subject, store.getCommitRevision(params.subject));
          });
        } catch {
          /* ignore if revoked concurrently before sync failure write */
        }
      }
      return res;
    }

    if (!base.broker.isAuthorized(params.subject, params.accessEpoch, params.generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Authorization revoked before durable commit' } };
    }

    const mapped = res.value.mapped;
    const state = getOrCreateSubjectState(params.subject);
    const acceptedRequirements = (mapped.requirements ?? []).filter(r =>
      shouldOverwriteEntity(state.engine.getEntity(r.kind, r.id), r)
    );
    const acceptedTasks = (mapped.tasks ?? []).filter(t =>
      shouldOverwriteEntity(state.engine.getEntity(t.kind, t.id), t)
    );
    const acceptedCodeActivities = (mapped.codeActivities ?? []).filter(c =>
      shouldOverwriteEntity(state.engine.getEntity(c.kind, c.id), c)
    );
    const acceptedDeliveryRecords = (mapped.deliveryRecords ?? []).filter(d =>
      shouldOverwriteEntity(state.engine.getEntity(d.kind, d.id), d)
    );
    const acceptedCalendars = (mapped.calendars ?? []).filter(cal =>
      shouldOverwriteEntity(state.calendars.get(cal.id), cal)
    );
    const acceptedDocuments = (mapped.documents ?? []).filter(doc => {
      const id = doc.entityId || doc.id;
      return Boolean(id) && shouldOverwriteDocOrDisc(
        state.engine.getEntity('work.document', id!) as DocumentCandidate | undefined,
        doc
      );
    });
    const acceptedDiscussions = (mapped.discussions ?? []).filter(disc => {
      const id = disc.entityId || disc.id;
      return Boolean(id) && shouldOverwriteDocOrDisc(
        state.engine.getEntity('work.discussion', id!) as DiscussionCandidate | undefined,
        disc
      );
    });

    const updatedAt = nowIso();
    const entities: SyncedEntityInput[] = [
      ...acceptedRequirements.map(serializeStandardEntity),
      ...acceptedTasks.map(serializeStandardEntity),
      ...acceptedCodeActivities.map(serializeStandardEntity),
      ...acceptedDeliveryRecords.map(serializeStandardEntity),
      ...acceptedCalendars.map(serializeStandardEntity),
      ...acceptedDocuments.map(serializeDocOrDiscussion),
      ...acceptedDiscussions.map(serializeDocOrDiscussion)
    ];
    const hints: SyncedLinkHintInput[] = (mapped.linkHints ?? []).map(serializeLinkHint);
    const normalizedScopeKey = normalizeScopeKey(params.scopeKey);
    const checkpoint: SourceCheckpointEntry | undefined =
      res.value.candidateCheckpoint && !res.value.nextPageToken
        ? Object.freeze({
            subject: params.subject,
            sourceInstanceId: params.binding.sourceInstanceId,
            capability: params.request.capabilityKey,
            scopeKey: normalizedScopeKey,
            cursor: res.value.candidateCheckpoint,
            updatedAt
          })
        : undefined;

    // Stage in-memory graph update & compute post-sync schedule diffs before atomic DB commit;
    // if fenced DB commit throws, roll back in-memory state cleanly.
    state.engine.ingest({
      requirements: acceptedRequirements,
      tasks: acceptedTasks,
      codeActivities: acceptedCodeActivities,
      deliveryRecords: acceptedDeliveryRecords,
      documents: acceptedDocuments,
      discussions: acceptedDiscussions,
      linkHints: mapped.linkHints
    });
    for (const cal of acceptedCalendars) {
      state.calendars.set(cal.id, cal);
    }

    const hasDiagnosticErrors = (mapped.diagnostics ?? []).length > 0;
    const verifiedGroupCandidates = hasDiagnosticErrors
      ? new Set<string>()
      : collectVerifiedGroupKeysFromAccepted({
          requirements: acceptedRequirements,
          tasks: acceptedTasks,
          codeActivities: acceptedCodeActivities,
          deliveryRecords: acceptedDeliveryRecords,
          calendars: acceptedCalendars,
          documents: acceptedDocuments,
          discussions: acceptedDiscussions
        });

    let committedRevision = 1;
    const resolvedQuarantines: string[] = [];
    let aclDeniedMessage: string | undefined;
    try {
      committedRevision = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(params.subject, fence, 'syncInstancePage:commit');
        const commitAcl = checkAdapterSpaceAcl(
          targetSpaceId,
          params.binding.sourceInstanceId,
          params.request.capabilityKey,
          { enforceUnseededNonDefault: true }
        );
        if (!commitAcl.allowed) {
          aclDeniedMessage = commitAcl.message;
          return store.getCommitRevision(params.subject);
        }

        // J02-A: Resolve 'pending-verification' quarantines ONLY when post-upgrade sync delivers clean records for that groupKey.
        if (verifiedGroupCandidates.size > 0) {
          const currentQuarantines = store.loadQuarantines();
          const transitions = evaluateKnowledgeGuardTransition(currentQuarantines, {
            kind: 'post-upgrade-sync-verified',
            verifiedGroups: verifiedGroupCandidates,
            sourceInstanceId: params.binding.sourceInstanceId,
            at: updatedAt
          });
          for (const t of transitions) {
            if (
              store.verifyAndResolveQuarantine(
                t.groupKey,
                updatedAt,
                t.record.resolutionNote ?? undefined,
                updatedAt
              )
            ) {
              resolvedQuarantines.push(t.groupKey);
            }
          }
        }

        const nextRevPreview = store.getCommitRevision(params.subject) + 1;
        const scheduleUpdates =
          acceptedRequirements.length > 0 || acceptedTasks.length > 0 || resolvedQuarantines.length > 0
            ? computePostSyncScheduleUpdates(params.subject, state, updatedAt, nextRevPreview)
            : [];

        const nextRev = store.commitSyncWithHealthAndSchedule({
          subject: params.subject,
          sourceInstanceId: params.binding.sourceInstanceId,
          capability: params.request.capabilityKey,
          scopeKey: normalizedScopeKey,
          mode: params.request.mode,
          hasMorePages: Boolean(res.value.nextPageToken),
          entities,
          hints,
          ...(checkpoint ? { checkpoint } : {}),
          health: {
            subject: params.subject,
            sourceInstanceId: params.binding.sourceInstanceId,
            status: 'fresh',
            lastObservedAt: updatedAt,
            reason: null,
            updatedAt
          },
          scheduleUpdates,
          updatedAt
        });

        // ADR 0007 §2.3: append witnessed Watermark fact and log-intrinsic source_watermarks row.
        const parsedObservedMs = Date.parse(updatedAt);
        const observedMs = Number.isFinite(parsedObservedMs) ? parsedObservedMs : Math.trunc(clock());
        const watermarkFact = store.appendFact({
          subject: params.subject,
          spaceId: targetSpaceId,
          principalKind: 'adapter',
          principalId: params.binding.sourceInstanceId,
          occHlc: updatedAt,
          factKind: 'Watermark',
          entityKey: params.binding.sourceInstanceId,
          payload: {
            sourceInstanceId: params.binding.sourceInstanceId,
            capabilityKey: params.request.capabilityKey,
            scopeKey: normalizedScopeKey,
            observedMs,
            observedAt: updatedAt,
            coverage: res.value.coverage
          },
          committedAt: updatedAt
        });
        store.recordSourceWatermark({
          subject: params.subject,
          spaceId: targetSpaceId,
          sourceInstanceId: params.binding.sourceInstanceId,
          observedMs,
          commitSeq: watermarkFact.commitSeq
        });

        return nextRev;
      });
    } catch (error) {
      // Roll back staged in-memory mutations so a failed or fenced SQLite commit
      // never leaves uncommitted entities/calendars in memory; next read re-hydrates from SQLite.
      subjectStates.delete(params.subject);
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
    if (aclDeniedMessage) {
      subjectStates.delete(params.subject);
      return { ok: false, error: { code: 'forbidden', message: aclDeniedMessage } };
    }

    revisionJournal.hydrate(params.subject, committedRevision);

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

    const isCalendarReplaceWindow =
      params.request.mode === 'replace-window' &&
      (params.request.capabilityKey === 'calendar.read' ||
        params.request.capabilityKey === 'calendar.subscribe') &&
      params.reconcileBaseline !== false;
    const shouldReconcile =
      !res.value.nextPageToken &&
      res.value.coverage === 'complete' &&
      (params.request.mode === 'baseline' || params.request.mode === 'replace-window') &&
      (params.reconcileBaseline === true || isCalendarReplaceWindow);

    let prunedEntityIds: readonly string[] | undefined;
    if (shouldReconcile) {
      const targetKinds =
        params.reconcileEntityKinds && params.reconcileEntityKinds.length > 0
          ? params.reconcileEntityKinds
          : isCalendarReplaceWindow && params.reconcileBaseline !== true
            ? (['calendar.window'] as const)
            : defaultEntityKindsForCapability(params.request.capabilityKey, mapped);
      const retainedIds = [
        ...(mapped.requirements ?? []).map(r => r.id),
        ...(mapped.tasks ?? []).map(t => t.id),
        ...(mapped.codeActivities ?? []).map(c => c.id),
        ...(mapped.deliveryRecords ?? []).map(d => d.id),
        ...(mapped.calendars ?? []).map(cal => cal.id),
        ...(mapped.documents ?? []).map(doc => doc.entityId || doc.id || '').filter(Boolean),
        ...(mapped.discussions ?? []).map(disc => disc.entityId || disc.id || '').filter(Boolean)
      ];
      const recRes = reconcileSourceBaseline({
        subject: params.subject,
        accessEpoch: params.accessEpoch,
        generation: params.generation,
        sourceInstanceId: params.binding.sourceInstanceId,
        entityKinds: targetKinds,
        retainEntityIds: retainedIds
      });
      if (recRes.ok && recRes.value.prunedEntityIds.length > 0) {
        prunedEntityIds = recRes.value.prunedEntityIds;
      }
    }

    if (prunedEntityIds || resolvedQuarantines.length > 0) {
      return {
        ok: true,
        value: Object.freeze({
          ...res.value,
          ...(prunedEntityIds ? { prunedEntityIds } : {}),
          ...(resolvedQuarantines.length > 0 ? { resolvedQuarantines: Object.freeze(resolvedQuarantines) } : {})
        })
      };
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
    const valid = validateCustomLayerSpec(spec);
    if (!valid.ok) {
      return {
        ok: false,
        error: { code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason }
      };
    }
    try {
      store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'upsertPersonalLayer');
        store.savePersonalLayer(subject, spec.layerId, JSON.stringify(spec), nowIso());
        bumpSubjectCommitRevision(subject);
      });
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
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
    try {
      const deleted = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'deletePersonalLayer');
        const removed = store.deletePersonalLayer(subject, layerId);
        if (removed) bumpSubjectCommitRevision(subject);
        return removed;
      });
      return { ok: true, value: Object.freeze({ deleted }) };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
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
  ): SourceCheckpointEntry | undefined {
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
    const matches: SourceCheckpointEntry[] = [];
    for (const cp of checkpoints.values()) {
      if (cp.subject === subject && cp.sourceInstanceId === sourceInstanceId && cp.capability === capability) {
        matches.push(cp);
      }
    }
    return matches.length === 1 ? matches[0] : undefined;
  }

  function listCheckpoints(subject?: string): readonly SourceCheckpointEntry[] {
    ensureOpen();
    const list: SourceCheckpointEntry[] = [];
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

  function listAssetHistory(): readonly AssetHistoryEntry[] {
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

  function archiveAssetManifest(record: ArchivedAssetManifestRecord): ArchivedAssetManifestRecord {
    ensureOpen();
    return store.archiveAssetManifest(record);
  }

  function loadArchivedAssetManifest(manifestDigest: string): ArchivedAssetManifestRecord | undefined {
    ensureOpen();
    return store.loadArchivedAssetManifest(manifestDigest);
  }

  function listArchivedAssetManifests(packageId?: string): readonly ArchivedAssetManifestRecord[] {
    ensureOpen();
    return store.listArchivedAssetManifests(packageId);
  }

  function quarantineGroup(
    groupKey: string,
    reason: string,
    feedbackId?: string,
    fence?: Readonly<{ subject: string; accessEpoch: string; generation: string }>
  ): QuarantineRecordEntry {
    ensureOpen();
    return store.runInBusinessTransaction(() => {
      if (fence) {
        assertSubjectFenceInDb(
          fence.subject,
          { accessEpoch: fence.accessEpoch, generation: fence.generation },
          'quarantineGroup'
        );
      }
      return store.saveQuarantine({
        groupKey,
        reason,
        feedbackId: feedbackId ?? null,
        quarantinedAt: nowIso(),
        status: 'active'
      });
    });
  }

  function markQuarantinePendingVerification(groupKey: string, pendingSince?: string): boolean {
    ensureOpen();
    return store.markQuarantinePendingVerification(groupKey, pendingSince ?? nowIso());
  }

  function verifyAndResolveQuarantine(
    groupKey: string,
    resolutionNote?: string,
    verifiedBySync = false
  ): boolean {
    ensureOpen();
    const at = nowIso();
    return store.verifyAndResolveQuarantine(
      groupKey,
      at,
      resolutionNote,
      verifiedBySync ? at : null
    );
  }

  function clearQuarantine(groupKey: string, resolutionNote?: string): boolean {
    ensureOpen();
    return store.clearQuarantine(groupKey, nowIso(), resolutionNote);
  }

  function listQuarantines(
    listOptions?: Readonly<{ includeResolved?: boolean }>
  ): readonly QuarantineRecordEntry[] {
    ensureOpen();
    return store.loadQuarantines(listOptions);
  }

  function upsertPerceptionRule(
    subject: string,
    accessEpoch: string,
    generation: string,
    rule: Readonly<{ ruleId: string; kind: string; target: string; value?: string; reason: string }>
  ): AdapterResult<PerceptionRuleEntry> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    const record: PerceptionRuleEntry = Object.freeze({
      subject,
      ruleId: rule.ruleId,
      kind: rule.kind,
      target: rule.target,
      value: rule.value ?? null,
      reason: rule.reason,
      confirmedAt: nowIso()
    });
    try {
      store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'upsertPerceptionRule');
        store.savePerceptionRule(record);
        bumpSubjectCommitRevision(subject);
      });
      return { ok: true, value: record };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function deletePerceptionRule(
    subject: string,
    accessEpoch: string,
    generation: string,
    ruleId: string
  ): AdapterResult<Readonly<{ deleted: boolean }>> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    try {
      const deleted = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'deletePerceptionRule');
        const removed = store.deletePerceptionRule(subject, ruleId);
        if (removed) bumpSubjectCommitRevision(subject);
        return removed;
      });
      return { ok: true, value: Object.freeze({ deleted }) };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function listPerceptionRules(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly PerceptionRuleEntry[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadPerceptionRules(subject) };
  }

  function saveFeedbackRecord(record: FeedbackTriageEntry, fence?: EpochFenceInput): void {
    ensureOpen();
    store.runInBusinessTransaction(() => {
      assertSubjectFenceInDb(record.subject, fence, 'saveFeedbackRecord');
      store.saveFeedback(record);
      bumpSubjectCommitRevision(record.subject);
    });
  }

  function recordFeedbackTriage(
    record: FeedbackTriageEntry,
    fence?: EpochFenceInput
  ): FeedbackTriageEntry {
    ensureOpen();
    const frozen: FeedbackTriageEntry = Object.freeze({ ...record });
    store.runInBusinessTransaction(() => {
      const isAnonymizedSubject =
        !frozen.subject || frozen.subject.startsWith('[') || frozen.subject === 'anonymous';
      if (fence || !isAnonymizedSubject) {
        assertSubjectFenceInDb(frozen.subject, fence, 'recordFeedbackTriage');
      }
      store.saveFeedback(frozen);
      if (!isAnonymizedSubject && base.broker.getGrant(frozen.subject)?.active === true) {
        bumpSubjectCommitRevision(frozen.subject);
      }
    });
    return frozen;
  }

  function submitFeedbackAtomic(params: Readonly<{
    subject: string;
    accessEpoch: string;
    generation: string;
    feedback: FeedbackTriageEntry;
    perceptionRule?: PerceptionRuleEntry;
    quarantine?: Omit<QuarantineRecordEntry, 'status'> & Readonly<{ status?: QuarantineRecordEntry['status'] }>;
  }>): AdapterResult<Readonly<{ committedRevision: number }>> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    try {
      const committedRevision = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(
          params.subject,
          { accessEpoch: params.accessEpoch, generation: params.generation },
          'submitFeedbackAtomic'
        );
        store.commitFeedbackTriageAtomic({
          feedback: params.feedback,
          ...(params.perceptionRule ? { perceptionRule: params.perceptionRule } : {}),
          ...(params.quarantine ? { quarantine: params.quarantine } : {})
        });
        return bumpSubjectCommitRevision(params.subject);
      });
      return { ok: true, value: Object.freeze({ committedRevision }) };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function listFeedbackRecords(): readonly FeedbackTriageEntry[] {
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
  ): AdapterResult<HostArtifactEntry> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    const record: HostArtifactEntry = Object.freeze({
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
    try {
      store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'recordHostArtifact');
        store.saveHostArtifact(record);
        bumpSubjectCommitRevision(subject);
      });
      return { ok: true, value: record };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function listHostArtifacts(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly HostArtifactEntry[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadHostArtifacts(subject) };
  }

  function saveSessionBinding(
    subject: string,
    accessEpoch: string,
    generation: string,
    binding: Omit<SessionBindingRecord, 'subject' | 'updatedAt'> & Readonly<{ updatedAt?: string }>
  ): AdapterResult<SessionBindingRecord> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    const record: SessionBindingRecord = Object.freeze({
      sessionId: binding.sessionId,
      subject,
      targetKind: binding.targetKind,
      targetId: binding.targetId ?? null,
      requirementId: binding.requirementId ?? null,
      workspacePath: binding.workspacePath ?? null,
      status: binding.status,
      confidence: binding.confidence,
      payloadJson: binding.payloadJson,
      updatedAt: binding.updatedAt ?? nowIso(),
      ...(binding.detachedAt !== undefined ? { detachedAt: binding.detachedAt } : {}),
      ...(binding.antiRebindUntilEpoch !== undefined ? { antiRebindUntilEpoch: binding.antiRebindUntilEpoch } : {}),
      ...(binding.boundGitBranch !== undefined ? { boundGitBranch: binding.boundGitBranch } : {}),
      ...(binding.spaceId !== undefined ? { spaceId: binding.spaceId } : {})
    });
    try {
      store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'saveSessionBinding');
        store.saveSessionBinding(record);
      });
      return { ok: true, value: record };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function listSessionBindings(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly SessionBindingRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadSessionBindings(subject) };
  }

  function deleteSessionBinding(
    subject: string,
    accessEpoch: string,
    generation: string,
    sessionId: string
  ): AdapterResult<Readonly<{ deleted: boolean }>> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    try {
      const deleted = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'deleteSessionBinding');
        return store.deleteSessionBinding(subject, sessionId);
      });
      return { ok: true, value: Object.freeze({ deleted }) };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function recordSeenReceipt(
    subject: string,
    accessEpoch: string,
    generation: string,
    targetKey: string,
    seenRevision?: number
  ): AdapterResult<SeenReceiptRecord> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    try {
      const saved = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'recordSeenReceipt');
        const rev = seenRevision ?? revisionJournal.currentRevision(subject);
        return store.recordSeenReceipt({
          subject,
          targetKey,
          seenRevision: rev,
          seenAt: nowIso()
        });
      });
      return { ok: true, value: saved };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function listSeenReceipts(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly SeenReceiptRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadSeenReceipts(subject) };
  }

  function recordSourceHealth(
    subject: string,
    sourceInstanceId: string,
    status: 'fresh' | 'stale' | 'unknown',
    reason?: string,
    fence?: EpochFenceInput
  ): void {
    ensureOpen();
    store.runInBusinessTransaction(() => {
      assertSubjectFenceInDb(subject, fence, 'recordSourceHealth');
      const priorHealth = store
        .loadSourceHealth(subject)
        .find(h => h.sourceInstanceId === sourceInstanceId);
      const at = nowIso();
      store.saveSourceHealth({
        subject,
        sourceInstanceId,
        status,
        lastObservedAt: status === 'fresh' ? at : (priorHealth?.lastObservedAt ?? null),
        reason: reason ?? null,
        updatedAt: at
      });
      revisionJournal.hydrate(subject, store.getCommitRevision(subject));
    });
  }

  function listSourceHealth(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly SourceHealthEntry[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadSourceHealth(subject) };
  }

  function appendWitnessFact(
    subject: string,
    accessEpoch: string,
    generation: string,
    fact: Omit<AppendFactInput, 'subject' | 'committedAt'> & Readonly<{ committedAt?: string }>
  ): AdapterResult<WitnessedFactRecord> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    try {
      let forbiddenMessage: string | undefined;
      const committed = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'appendWitnessFact');
        if (fact.principalKind === 'adapter') {
          const acl = checkAdapterSpaceAcl(fact.spaceId, fact.principalId, undefined, {
            enforceUnseededNonDefault: true
          });
          if (!acl.allowed) {
            forbiddenMessage = acl.message;
            return undefined;
          }
        }
        return store.appendFact({
          ...fact,
          subject,
          committedAt: fact.committedAt ?? nowIso()
        });
      });
      if (forbiddenMessage || !committed) {
        return { ok: false, error: { code: 'forbidden', message: forbiddenMessage ?? 'Adapter forbidden for space' } };
      }
      return { ok: true, value: committed };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function listWitnessFacts(
    subject: string,
    accessEpoch: string,
    generation: string,
    listOptions?: ListFactsOptions
  ): AdapterResult<readonly WitnessedFactRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.listFacts(subject, listOptions) };
  }

  function recordSourceWatermark(
    subject: string,
    accessEpoch: string,
    generation: string,
    input: Omit<RecordSourceWatermarkInput, 'subject'>
  ): AdapterResult<SourceWatermarkRecord> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    try {
      let forbiddenMessage: string | undefined;
      const recorded = store.runInBusinessTransaction(() => {
        assertSubjectFenceInDb(subject, { accessEpoch, generation }, 'recordSourceWatermark');
        const acl = checkAdapterSpaceAcl(input.spaceId, input.sourceInstanceId, undefined, {
          enforceUnseededNonDefault: true
        });
        if (!acl.allowed) {
          forbiddenMessage = acl.message;
          return undefined;
        }
        return store.recordSourceWatermark({ ...input, subject });
      });
      if (forbiddenMessage || !recorded) {
        return { ok: false, error: { code: 'forbidden', message: forbiddenMessage ?? 'Adapter forbidden for space' } };
      }
      return { ok: true, value: recorded };
    } catch (error) {
      if (error instanceof EpochFenceError) {
        return { ok: false, error: { code: 'revoked', message: error.message } };
      }
      throw error;
    }
  }

  function grantSpaceAdapterAcl(
    input: Readonly<{
      spaceId: string;
      sourceInstanceId: string;
      allowedCapabilities?: readonly string[];
      grantedByHuman: string;
      grantCommitSeq?: number;
    }>
  ): SpaceAdapterAclRecord {
    ensureOpen();
    return store.grantSpaceAdapterAcl({
      spaceId: input.spaceId,
      sourceInstanceId: input.sourceInstanceId,
      allowedCapabilities:
        input.allowedCapabilities && input.allowedCapabilities.length > 0
          ? input.allowedCapabilities
          : ['*'],
      grantedByHuman: input.grantedByHuman,
      grantCommitSeq: input.grantCommitSeq ?? 0
    });
  }

  function revokeSpaceAdapterAcl(
    spaceId: string,
    sourceInstanceId: string,
    revokedAt?: string
  ): boolean {
    ensureOpen();
    return store.revokeSpaceAdapterAcl(spaceId, sourceInstanceId, revokedAt ?? nowIso());
  }

  function listSpaceAdapterAcls(spaceId?: string): readonly SpaceAdapterAclRecord[] {
    ensureOpen();
    return store.listActiveSpaceAdapterAcls(spaceId);
  }

  function isAdapterAllowedForSpace(
    spaceId: string,
    sourceInstanceId: string,
    capability?: string
  ): boolean {
    if (closed) return false;
    return store.isAdapterAllowedForSpace(spaceId, sourceInstanceId, capability);
  }

  function listSourceWatermarks(
    subject: string,
    accessEpoch: string,
    generation: string,
    spaceId?: string
  ): AdapterResult<readonly SourceWatermarkRecord[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.listSourceWatermarks(subject, spaceId) };
  }

  function resolveMaxWatermarkAtEvalTime(
    subject: string,
    accessEpoch: string,
    generation: string,
    spaceId: string,
    sourceInstanceId: string,
    evalTimeMs: number
  ): AdapterResult<number | null> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return {
      ok: true,
      value: store.resolveMaxWatermarkAtEvalTime(subject, spaceId, sourceInstanceId, evalTimeMs)
    };
  }

  function saveScheduleHistory(
    subject: string,
    requirementId: string,
    originalPlan: string,
    currentPlan: string,
    changesJson: string,
    fence?: EpochFenceInput
  ): void {
    ensureOpen();
    store.runInBusinessTransaction(() => {
      assertSubjectFenceInDb(subject, fence, 'saveScheduleHistory');
      store.saveScheduleHistory({
        subject,
        requirementId,
        originalPlan,
        currentPlan,
        changesJson,
        updatedAt: nowIso()
      });
      bumpSubjectCommitRevision(subject);
    });
  }

  function listScheduleHistory(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly ScheduleHistoryEntry[]> {
    if (closed) return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return { ok: true, value: store.loadScheduleHistory(subject) };
  }

  function bindWorkshopWorkspace(
    record: Omit<WorkshopWorkspaceRecord, 'boundAt'> & Readonly<{ boundAt?: string }>
  ): WorkshopWorkspaceRecord {
    ensureOpen();
    return store.bindWorkshopWorkspace({
      ...record,
      boundAt: record.boundAt ?? nowIso()
    });
  }

  function unbindWorkshopWorkspace(workspacePath: string): boolean {
    ensureOpen();
    return store.unbindWorkshopWorkspace(workspacePath);
  }

  function listWorkshopWorkspaces(): readonly WorkshopWorkspaceRecord[] {
    ensureOpen();
    return store.listWorkshopWorkspaces();
  }

  function isTrustedWorkshopWorkspace(workspacePath: string): boolean {
    if (closed) return false;
    return store.isTrustedWorkshopWorkspace(workspacePath);
  }

  function getSubjectViewerIdentity(
    subject: string
  ): Readonly<{ personId: string; displayName?: string; confirmedAt: string }> | undefined {
    ensureOpen();
    return store.getSubjectViewerIdentity(subject);
  }

  function setSubjectViewerIdentity(
    subject: string,
    personId: string,
    displayName?: string
  ): Readonly<{ personId: string; displayName?: string; confirmedAt: string }> {
    ensureOpen();
    return store.setSubjectViewerIdentity(subject, personId, displayName, nowIso());
  }

  function clearSubjectViewerIdentity(subject: string): boolean {
    ensureOpen();
    return store.clearSubjectViewerIdentity(subject);
  }

  function getSubjectBaselineState(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<Readonly<{ baselineRevision: number; baselineEntityKeys: ReadonlySet<string> }>> {
    if (closed) {
      return { ok: false, error: { code: 'cancelled', message: 'Persistent adapter foundation is closed' } };
    }
    if (!base.broker.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    return {
      ok: true,
      value: Object.freeze({
        baselineRevision: store.getBaselineRevision(subject),
        baselineEntityKeys: store.loadSubjectBaselineEntityKeys(subject)
      })
    };
  }

  function resetLocalSubjectData(
    subject: string
  ): Readonly<{
    clearedCredentials: number;
    clearedEntities: number;
    clearedLayers: number;
    clearedSeen: number;
    clearedIdentity: boolean;
  }> {
    ensureOpen();
    const syncCounts = store.inspectSubjectSyncResetCounts(subject);
    const clearedLayers = store.loadPersonalLayers(subject).length;
    const clearedCredentials = store.deleteSubjectCredentials(subject);

    const prev = base.broker.getGrant(subject);
    const nextEpoch = (prev?.accessEpochNumber ?? 0) + 1;
    const nextGen = (prev?.generationNumber ?? 0) + 1;

    // Atomically revokes subject_grants and purges synced_entities, synced_link_hints,
    // source_checkpoints, source_baseline_markers, source_health, schedule_history,
    // seen_receipts, subject_revisions, subject_viewer_identities, personal_custom_layers,
    // personal_perception_rules, session_bindings, host_artifacts (preserving installed_assets).
    store.revokeSubjectAtomic(subject, nextEpoch, nextGen);

    base.revokeSubject(subject);
    base.broker.hydrateGrant(subject, false, nextEpoch, nextGen);
    revisionJournal.clear(subject);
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

    return Object.freeze({
      clearedCredentials,
      clearedEntities: syncCounts.entityCount,
      clearedLayers,
      clearedSeen: syncCounts.seenCount,
      clearedIdentity: syncCounts.hadViewerIdentity
    });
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
    getGrant,
    listGrants,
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
    stageInstall: stageAssetPackageInstall,
    installSpaceOverlay: base.assets.installSpaceOverlay,
    unmountSpaceOverlay: base.assets.unmountSpaceOverlay,
    listSpaceOverlays: base.assets.listSpaceOverlays,
    resolveSpaceTopology: base.assets.resolveSpaceTopology,
    unmountSystemPackage,
    getEnterprisePackage: base.assets.getEnterprisePackage,
    getSystemPackage: base.assets.getSystemPackage,
    projectContextAssets: base.assets.projectContextAssets
  });

  return Object.freeze({
    pluginRegistry: base.pluginRegistry,
    broker: persistingBroker,
    assets: persistingAssets,
    stageAssetPackageInstall,
    installAssetPackage,
    unmountSystemPackage,
    bindTopologyInstance,
    checkInstanceConnection,
    syncInstancePage,
    reconcileSourceBaseline,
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
    getCommitRevision,
    setCredential,
    clearCredential,
    listCredentialStatus,
    getCheckpoint,
    clearCheckpoint,
    listCheckpoints,
    listInstalledPackages,
    listAssetHistory,
    markDigestKnownBad,
    archiveAssetManifest,
    loadArchivedAssetManifest,
    listArchivedAssetManifests,
    quarantineGroup,
    markQuarantinePendingVerification,
    verifyAndResolveQuarantine,
    clearQuarantine,
    listQuarantines,
    upsertPerceptionRule,
    deletePerceptionRule,
    listPerceptionRules,
    saveFeedbackRecord,
    recordFeedbackTriage,
    submitFeedbackAtomic,
    listFeedbackRecords,
    recordHostArtifact,
    listHostArtifacts,
    saveSessionBinding,
    listSessionBindings,
    deleteSessionBinding,
    recordSeenReceipt,
    listSeenReceipts,
    recordSourceHealth,
    listSourceHealth,
    appendWitnessFact,
    listWitnessFacts,
    recordSourceWatermark,
    listSourceWatermarks,
    resolveMaxWatermarkAtEvalTime,
    grantSpaceAdapterAcl,
    revokeSpaceAdapterAcl,
    listSpaceAdapterAcls,
    isAdapterAllowedForSpace,
    saveScheduleHistory,
    listScheduleHistory,
    bindWorkshopWorkspace,
    unbindWorkshopWorkspace,
    listWorkshopWorkspaces,
    isTrustedWorkshopWorkspace,
    getSubjectViewerIdentity,
    setSubjectViewerIdentity,
    clearSubjectViewerIdentity,
    getSubjectBaselineState,
    resetLocalSubjectData,
    close
  });
}

export const createPersistentAdapterFoundation = openPersistentAdapterFoundation;
