import {
  ADAPTER_SDK_VERSION,
  canonicalStableJson,
  findForbiddenSecretPath,
  isValidIdentifier,
  isValidSha256Digest,
  validateAssetPackageManifest,
  type AdapterAuthMode,
  type AdapterResult,
  type AssetRevisionImpact,
  type AssetScope,
  type AdapterTestFixture,
  type AuthorityDeclaration,
  type CalendarPolicySpec,
  type ConsumptionHint,
  type CorrelationRuleSpec,
  type CustomModuleSpec,
  type EnterpriseStandardSpec,
  type IdentityAlignmentRule,
  type SemanticDescriptor,
  type SourceTopologyInstance,
  type SystemResourceDescriptorRef,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import {
  classifyAssetRevision,
  computeManifestDigest
} from './asset-registry.ts';

export type NetworkOrigin = 'external-prep' | 'intranet';

export type DeclaredTargetVersion = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  pluginId: string;
  targetPlatformVersion: string;
}>;

export type AssembleEnterpriseSubstrateInput = Readonly<{
  packageId: string;
  packageVersion: string;
  scope?: AssetScope;
  systemId?: string;
  dependsOnEnterprise?: Readonly<{ packageId: string; minVersion: string }>;
  protocolVersion?: string;
  sdkVersion?: string;
  networkOrigin?: NetworkOrigin;
  plugins?: readonly Readonly<{ pluginId: string; pluginVersion: string }>[];
  customModules?: readonly CustomModuleSpec[];
  topology: readonly SourceTopologyInstance[];
  semantics: readonly SemanticDescriptor[];
  correlationRules: readonly CorrelationRuleSpec[];
  identityRules: readonly IdentityAlignmentRule[];
  standards: readonly EnterpriseStandardSpec[];
  calendarPolicy?: CalendarPolicySpec;
  authorities: readonly AuthorityDeclaration[];
  consumptionHints: readonly ConsumptionHint[];
  layers?: TrustedAssetPackageManifest['layers'];
  resourceDescriptors?: readonly SystemResourceDescriptorRef[];
  fixtures: readonly AdapterTestFixture[];
  evidenceRefs: readonly string[];
}>;

export type SubstrateCandidate = Readonly<{
  status: 'candidate-unapproved';
  networkOrigin: NetworkOrigin;
  requiresFreshVerification: boolean;
  requiresExternalApproval: true;
  manifest: TrustedAssetPackageManifest;
  digest: string;
  declaredTargetVersions: readonly DeclaredTargetVersion[];
}>;

export type IntranetInstanceOverride = Readonly<{
  instanceId?: string;
  sourceInstanceId?: string;
  allowedHosts?: readonly string[];
  scopeConfig?: Readonly<Record<string, unknown>>;
  /** When true (default), shallow-merges scopeConfig into existing scopeConfig. */
  mergeScopeConfig?: boolean;
  targetPlatformVersion?: string;
  allowedOperations?: readonly string[];
  label?: string;
  environment?: string;
}>;

export type IntranetRebindOverrides = Readonly<{
  packageVersion?: string;
  instances:
    | readonly IntranetInstanceOverride[]
    | Readonly<Record<string, Omit<IntranetInstanceOverride, 'instanceId' | 'sourceInstanceId'>>>;
  evidenceRefs?: readonly string[];
  calendarPolicy?: CalendarPolicySpec;
}>;

export type ReboundInstanceSummary = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  previousHosts: readonly string[];
  allowedHosts: readonly string[];
  previousTargetPlatformVersion?: string;
  targetPlatformVersion?: string;
  scopeConfigUpdated: boolean;
}>;

export type ReboundSubstrateCandidate = Readonly<{
  status: 'candidate-unapproved';
  networkOrigin: 'intranet';
  previousDraftDigest: string;
  digest: string;
  digestChanged: boolean;
  requiresFreshVerification: true;
  requiresExternalApproval: true;
  reboundInstances: readonly ReboundInstanceSummary[];
  manifest: TrustedAssetPackageManifest;
  declaredTargetVersions: readonly DeclaredTargetVersion[];
}>;

export type WorkshopUpdateType =
  | 'no-change'
  | 'mapping-correction'
  | 'topology-change'
  | 'standard-refresh';

export type PlatformUpgradeRecord = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  pluginId: string;
  previousTargetPlatformVersion?: string;
  nextTargetPlatformVersion?: string;
  previousPluginVersion: string;
  nextPluginVersion: string;
}>;

export type WorkshopUpdatePlan = Readonly<{
  updateType: WorkshopUpdateType;
  impact: AssetRevisionImpact['impact'];
  requiresKnowledgeGuard: boolean;
  refreshRegistryOnly: boolean;
  requiresFreshDigestApproval: boolean;
  affectedGroups: readonly string[];
  changedSections: readonly string[];
  changedStandards: readonly string[];
  addedInstances: readonly SourceTopologyInstance[];
  removedInstances: readonly SourceTopologyInstance[];
  modifiedInstances: readonly SourceTopologyInstance[];
  preservedInstances: readonly SourceTopologyInstance[];
  preserveExistingCursorsAndCredentials: boolean;
  platformUpgrades: readonly PlatformUpgradeRecord[];
  registryClassification: AssetRevisionImpact;
}>;

export type RollbackHistoryEntry = Readonly<{
  packageId: string;
  packageVersion: string;
  digest: string;
  approvedBy: string;
  approvedAt: string;
  installedAt?: string;
  revoked?: boolean;
  revokedReason?: string;
  brokenInterpretation?: boolean;
}>;

export type RollbackRejectionReason =
  | 'invalid-target-digest'
  | 'known-bad-digest'
  | 'not-in-approved-history'
  | 'revoked-or-broken-revision'
  | 'missing-approval-record'
  | 'package-id-mismatch'
  | 'already-active-digest';

export type RollbackValidationResult =
  | Readonly<{
      ok: true;
      allowed: true;
      target: RollbackHistoryEntry;
      preserveRevocationFence: true;
      restoresRevokedData: false;
      requiresKnowledgeGuardCheck: boolean;
    }>
  | Readonly<{
      ok: false;
      allowed: false;
      reason: RollbackRejectionReason;
      message: string;
    }>;

export type LocalCliProbeStatus = Readonly<{
  available: boolean;
  authenticated?: boolean;
  accountRef?: string;
  version?: string;
}>;

export type MemberLocalCredentialStatus = Readonly<{
  mode: AdapterAuthMode;
  valid: boolean;
  expiresAt?: string;
}>;

export type MemberLocalCapabilities = Readonly<{
  configuredCredentials?: Readonly<Record<string, MemberLocalCredentialStatus>>;
  cliTools?: Readonly<Record<string, LocalCliProbeStatus>>;
}>;

export type MemberOnboardingAction =
  | 'none'
  | 'configure-token'
  | 'browser-sso-login'
  | 'cli-login'
  | 'install-or-authenticate-cli';

export type MemberOnboardingItem = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  pluginId: string;
  label: string;
  environment?: string;
  targetPlatformVersion?: string;
  authMode: AdapterAuthMode;
  authChannel: 'Auth-A' | 'Auth-B' | 'Auth-C';
  transportStrategy: 'rest' | 'cli';
  requiredCli?: string;
  cliStatus?: 'ready' | 'unauthenticated' | 'missing';
  accountRef?: string;
  status: 'ready' | 'action-required';
  actionRequired: MemberOnboardingAction;
  guidance: string;
  storesLocallyOnly: boolean;
}>;

export type MemberOnboardingChecklist = Readonly<{
  packageId: string;
  packageVersion: string;
  totalDeclaredSources: number;
  readyCount: number;
  pendingCount: number;
  allReady: boolean;
  inspectedCliTools: readonly string[];
  items: readonly MemberOnboardingItem[];
}>;

function collectDeclaredTargetVersions(
  topology: readonly SourceTopologyInstance[]
): readonly DeclaredTargetVersion[] {
  const declared: DeclaredTargetVersion[] = [];
  for (const inst of topology) {
    if (inst.targetPlatformVersion !== undefined) {
      declared.push(Object.freeze({
        instanceId: inst.instanceId,
        sourceInstanceId: inst.sourceInstanceId,
        pluginId: inst.pluginId,
        targetPlatformVersion: inst.targetPlatformVersion
      }));
    }
  }
  return Object.freeze(declared);
}

function validateTargetPlatformVersions(topology: readonly SourceTopologyInstance[]): string | undefined {
  for (const inst of topology) {
    if (inst.targetPlatformVersion !== undefined && !isValidIdentifier(inst.targetPlatformVersion)) {
      return `Invalid targetPlatformVersion on instance ${inst.instanceId}`;
    }
  }
  return undefined;
}

function derivePluginPins(
  topology: readonly SourceTopologyInstance[]
): readonly Readonly<{ pluginId: string; pluginVersion: string }>[] {
  const seen = new Map<string, Readonly<{ pluginId: string; pluginVersion: string }>>();
  for (const inst of topology) {
    const key = `${inst.pluginId}@${inst.pluginVersion}`;
    if (!seen.has(key)) {
      seen.set(key, Object.freeze({ pluginId: inst.pluginId, pluginVersion: inst.pluginVersion }));
    }
  }
  return Object.freeze(
    [...seen.values()].sort((a, b) =>
      `${a.pluginId}@${a.pluginVersion}`.localeCompare(`${b.pluginId}@${b.pluginVersion}`)
    )
  );
}

function hasSelfApprovalField(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const rec = input as Record<string, unknown>;
  return 'approval' in rec || 'approvedDigest' in rec || 'approvedBy' in rec || 'selfApproved' in rec;
}

/**
 * Pure TS Workshop substrate assembler (ADR-0005 Step 3).
 * Validates zero inline secrets & schema integrity and computes the canonical
 * SHA-256 digest while strictly remaining `candidate-unapproved` (never self-approves).
 */
export async function assembleEnterpriseSubstrate(
  input: AssembleEnterpriseSubstrateInput
): Promise<AdapterResult<SubstrateCandidate>> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: { code: 'invalid-data', message: 'Assembly input must be an object' } };
  }
  if (hasSelfApprovalField(input)) {
    return {
      ok: false,
      error: {
        code: 'forbidden',
        message: 'Substrate assembly cannot embed self-approval metadata; external approval is required'
      }
    };
  }
  const inputSecretHit = findForbiddenSecretPath(input);
  if (inputSecretHit) {
    return {
      ok: false,
      error: {
        code: 'invalid-data',
        message: `forbidden-inline-secret at ${inputSecretHit}`
      }
    };
  }
  if (!Array.isArray(input.topology)) {
    return { ok: false, error: { code: 'invalid-data', message: 'topology must be an array' } };
  }
  const versionErr = validateTargetPlatformVersions(input.topology);
  if (versionErr) {
    return { ok: false, error: { code: 'invalid-data', message: versionErr } };
  }

  const plugins = input.plugins ? Object.freeze([...input.plugins]) : derivePluginPins(input.topology);
  const declaredPluginKeys = new Set(plugins.map(p => `${p.pluginId}@${p.pluginVersion}`));
  for (const inst of input.topology) {
    if (!declaredPluginKeys.has(`${inst.pluginId}@${inst.pluginVersion}`)) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: `Topology instance ${inst.instanceId} references undeclared plugin ${inst.pluginId}@${inst.pluginVersion}`
        }
      };
    }
  }

  const scope: AssetScope = input.scope ?? 'enterprise';
  const manifest: TrustedAssetPackageManifest = Object.freeze({
    formatVersion: '1',
    packageId: input.packageId,
    packageVersion: input.packageVersion,
    scope,
    ...(input.systemId !== undefined ? { systemId: input.systemId } : {}),
    ...(input.dependsOnEnterprise !== undefined ? { dependsOnEnterprise: input.dependsOnEnterprise } : {}),
    protocolVersion: input.protocolVersion ?? '1.0.0-rc.2',
    sdkVersion: input.sdkVersion ?? ADAPTER_SDK_VERSION,
    plugins,
    ...(input.customModules !== undefined
      ? { customModules: Object.freeze([...input.customModules]) }
      : {}),
    topology: Object.freeze([...input.topology]),
    semantics: Object.freeze([...input.semantics]),
    correlationRules: Object.freeze([...input.correlationRules]),
    identityRules: Object.freeze([...input.identityRules]),
    standards: Object.freeze([...input.standards]),
    ...(input.calendarPolicy !== undefined ? { calendarPolicy: input.calendarPolicy } : {}),
    authorities: Object.freeze([...input.authorities]),
    consumptionHints: Object.freeze([...input.consumptionHints]),
    ...(input.layers !== undefined ? { layers: Object.freeze([...input.layers]) } : {}),
    ...(input.resourceDescriptors !== undefined
      ? { resourceDescriptors: Object.freeze([...input.resourceDescriptors]) }
      : {}),
    fixtures: Object.freeze([...input.fixtures]),
    evidenceRefs: Object.freeze([...input.evidenceRefs])
  });

  const valid = validateAssetPackageManifest(manifest);
  if (!valid.ok) {
    return {
      ok: false,
      error: {
        code: 'invalid-data',
        message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason
      }
    };
  }

  const digest = await computeManifestDigest(manifest);
  const networkOrigin: NetworkOrigin = input.networkOrigin ?? 'intranet';

  return {
    ok: true,
    value: Object.freeze({
      status: 'candidate-unapproved',
      networkOrigin,
      requiresFreshVerification: true,
      requiresExternalApproval: true,
      manifest,
      digest,
      declaredTargetVersions: collectDeclaredTargetVersions(manifest.topology)
    })
  };
}

function normalizeIntranetOverrides(
  instances: IntranetRebindOverrides['instances']
): readonly IntranetInstanceOverride[] {
  if (Array.isArray(instances)) return instances;
  const list: IntranetInstanceOverride[] = [];
  for (const [key, spec] of Object.entries(instances as Record<string, Omit<IntranetInstanceOverride, 'instanceId' | 'sourceInstanceId'>>)) {
    list.push(Object.freeze({ ...spec, instanceId: key }));
  }
  return list;
}

/**
 * Dual-network external-prep -> intranet substrate rebinding (ADR-0005 §2.5.4).
 * Rebinds allowedHosts, scopeConfig, and/or targetPlatformVersion for real intranet
 * instances, enforces zero inline secrets, and returns a new manifest + NEW SHA-256
 * digest requiring fresh intranet verification and external approval.
 */
export async function rebindSubstrateForIntranet(
  draftManifest: TrustedAssetPackageManifest,
  overrides: IntranetRebindOverrides
): Promise<AdapterResult<ReboundSubstrateCandidate>> {
  const draftValid = validateAssetPackageManifest(draftManifest);
  if (!draftValid.ok) {
    return {
      ok: false,
      error: {
        code: 'invalid-data',
        message: draftValid.path ? `${draftValid.reason} at ${draftValid.path}` : draftValid.reason
      }
    };
  }
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return { ok: false, error: { code: 'invalid-data', message: 'Rebind overrides must be an object' } };
  }
  const overrideSecretHit = findForbiddenSecretPath(overrides);
  if (overrideSecretHit) {
    return {
      ok: false,
      error: {
        code: 'invalid-data',
        message: `forbidden-inline-secret at ${overrideSecretHit}`
      }
    };
  }
  if (overrides.instances === undefined || overrides.instances === null ||
      (typeof overrides.instances !== 'object')) {
    return { ok: false, error: { code: 'invalid-data', message: 'Rebind overrides must include instances' } };
  }

  const overrideList = normalizeIntranetOverrides(overrides.instances);
  const byInstanceId = new Map<string, SourceTopologyInstance>();
  const bySourceInstanceId = new Map<string, SourceTopologyInstance>();
  for (const inst of draftManifest.topology) {
    byInstanceId.set(inst.instanceId, inst);
    bySourceInstanceId.set(inst.sourceInstanceId, inst);
  }

  const matchedOverrides = new Map<string, IntranetInstanceOverride>();
  for (const ov of overrideList) {
    let target: SourceTopologyInstance | undefined;
    if (ov.instanceId && byInstanceId.has(ov.instanceId)) {
      target = byInstanceId.get(ov.instanceId);
    } else if (ov.sourceInstanceId && bySourceInstanceId.has(ov.sourceInstanceId)) {
      target = bySourceInstanceId.get(ov.sourceInstanceId);
    } else if (ov.instanceId && bySourceInstanceId.has(ov.instanceId)) {
      // Allow map-style overrides keyed by sourceInstanceId as well.
      target = bySourceInstanceId.get(ov.instanceId);
    }
    if (!target) {
      const ref = ov.instanceId ?? ov.sourceInstanceId ?? '<missing>';
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: `Cannot rebind unknown topology instance: ${ref}`
        }
      };
    }
    if (matchedOverrides.has(target.instanceId)) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: `Duplicate rebind override for topology instance: ${target.instanceId}`
        }
      };
    }
    matchedOverrides.set(target.instanceId, ov);
  }

  const reboundInstances: ReboundInstanceSummary[] = [];
  const nextTopology: SourceTopologyInstance[] = draftManifest.topology.map(inst => {
    const ov = matchedOverrides.get(inst.instanceId);
    if (!ov) return inst;

    const nextHosts = ov.allowedHosts ? Object.freeze([...ov.allowedHosts]) : inst.allowedHosts;
    const nextOps = ov.allowedOperations ? Object.freeze([...ov.allowedOperations]) : inst.allowedOperations;
    const nextScopeConfig = ov.scopeConfig
      ? Object.freeze(
          ov.mergeScopeConfig === false
            ? { ...ov.scopeConfig }
            : { ...inst.scopeConfig, ...ov.scopeConfig }
        )
      : inst.scopeConfig;
    const nextTargetVersion = ov.targetPlatformVersion !== undefined
      ? ov.targetPlatformVersion
      : inst.targetPlatformVersion;
    const nextLabel = ov.label !== undefined ? ov.label : inst.label;
    const nextEnv = ov.environment !== undefined ? ov.environment : inst.environment;

    const updated: SourceTopologyInstance = Object.freeze({
      ...inst,
      label: nextLabel,
      ...(nextEnv !== undefined ? { environment: nextEnv } : {}),
      ...(nextTargetVersion !== undefined ? { targetPlatformVersion: nextTargetVersion } : {}),
      allowedHosts: nextHosts,
      allowedOperations: nextOps,
      scopeConfig: nextScopeConfig
    });

    reboundInstances.push(Object.freeze({
      instanceId: inst.instanceId,
      sourceInstanceId: inst.sourceInstanceId,
      previousHosts: inst.allowedHosts,
      allowedHosts: updated.allowedHosts,
      ...(inst.targetPlatformVersion !== undefined ? { previousTargetPlatformVersion: inst.targetPlatformVersion } : {}),
      ...(updated.targetPlatformVersion !== undefined ? { targetPlatformVersion: updated.targetPlatformVersion } : {}),
      scopeConfigUpdated: canonicalStableJson(inst.scopeConfig) !== canonicalStableJson(updated.scopeConfig)
    }));

    return updated;
  });

  const versionErr = validateTargetPlatformVersions(nextTopology);
  if (versionErr) {
    return { ok: false, error: { code: 'invalid-data', message: versionErr } };
  }

  const mergedEvidenceRefs = overrides.evidenceRefs
    ? Object.freeze([...new Set([...draftManifest.evidenceRefs, ...overrides.evidenceRefs])])
    : draftManifest.evidenceRefs;

  const updatedManifest: TrustedAssetPackageManifest = Object.freeze({
    ...draftManifest,
    packageVersion: overrides.packageVersion ?? draftManifest.packageVersion,
    topology: Object.freeze(nextTopology),
    ...(overrides.calendarPolicy !== undefined ? { calendarPolicy: overrides.calendarPolicy } : {}),
    evidenceRefs: mergedEvidenceRefs
  });

  const updatedValid = validateAssetPackageManifest(updatedManifest);
  if (!updatedValid.ok) {
    return {
      ok: false,
      error: {
        code: 'invalid-data',
        message: updatedValid.path ? `${updatedValid.reason} at ${updatedValid.path}` : updatedValid.reason
      }
    };
  }

  const previousDraftDigest = await computeManifestDigest(draftManifest);
  const digest = await computeManifestDigest(updatedManifest);

  return {
    ok: true,
    value: Object.freeze({
      status: 'candidate-unapproved',
      networkOrigin: 'intranet',
      previousDraftDigest,
      digest,
      digestChanged: digest !== previousDraftDigest,
      requiresFreshVerification: true,
      requiresExternalApproval: true,
      reboundInstances: Object.freeze(reboundInstances),
      manifest: updatedManifest,
      declaredTargetVersions: collectDeclaredTargetVersions(updatedManifest.topology)
    })
  };
}

function collectChangedGroupKeys<T extends Readonly<{ groupKey: string }>>(
  previous: readonly T[],
  next: readonly T[],
  idOf: (item: T) => string
): readonly string[] {
  const prevMap = new Map(previous.map(item => [idOf(item), item]));
  const nextMap = new Map(next.map(item => [idOf(item), item]));
  const groups = new Set<string>();
  for (const id of new Set([...prevMap.keys(), ...nextMap.keys()])) {
    const p = prevMap.get(id);
    const n = nextMap.get(id);
    if (!p && n) groups.add(n.groupKey);
    else if (p && !n) groups.add(p.groupKey);
    else if (p && n && canonicalStableJson(p) !== canonicalStableJson(n)) {
      groups.add(p.groupKey);
      groups.add(n.groupKey);
    }
  }
  return [...groups];
}

/**
 * Classifies Workshop evolution updates (ADR-0005 §2.5.5):
 * 1) Platform upgrade / field drift -> 'mapping-correction' (requiresKnowledgeGuard: true, affectedGroups)
 * 2) Incremental topology add/remove -> 'topology-change' (reports added/removed/preserved instances without wiping existing cursors & credentials)
 * 3) Enterprise standards / calendar / consumption hint update -> 'standard-refresh' (requiresKnowledgeGuard: false, refreshRegistryOnly: true)
 */
export function planWorkshopUpdate(
  previousManifest: TrustedAssetPackageManifest,
  nextManifest: TrustedAssetPackageManifest
): WorkshopUpdatePlan {
  const registryClassification = classifyAssetRevision(previousManifest, nextManifest);

  const prevTopo = new Map(previousManifest.topology.map(inst => [inst.instanceId, inst]));
  const nextTopo = new Map(nextManifest.topology.map(inst => [inst.instanceId, inst]));

  const addedInstances: SourceTopologyInstance[] = [];
  const removedInstances: SourceTopologyInstance[] = [];
  const modifiedInstances: SourceTopologyInstance[] = [];
  const preservedInstances: SourceTopologyInstance[] = [];
  const platformUpgrades: PlatformUpgradeRecord[] = [];

  for (const [id, nextInst] of nextTopo.entries()) {
    const prevInst = prevTopo.get(id);
    if (!prevInst) {
      addedInstances.push(nextInst);
    } else if (canonicalStableJson(prevInst) === canonicalStableJson(nextInst)) {
      preservedInstances.push(nextInst);
    } else {
      modifiedInstances.push(nextInst);
      if (
        prevInst.targetPlatformVersion !== nextInst.targetPlatformVersion ||
        prevInst.pluginVersion !== nextInst.pluginVersion
      ) {
        platformUpgrades.push(Object.freeze({
          instanceId: nextInst.instanceId,
          sourceInstanceId: nextInst.sourceInstanceId,
          pluginId: nextInst.pluginId,
          ...(prevInst.targetPlatformVersion !== undefined
            ? { previousTargetPlatformVersion: prevInst.targetPlatformVersion }
            : {}),
          ...(nextInst.targetPlatformVersion !== undefined
            ? { nextTargetPlatformVersion: nextInst.targetPlatformVersion }
            : {}),
          previousPluginVersion: prevInst.pluginVersion,
          nextPluginVersion: nextInst.pluginVersion
        }));
      }
    }
  }
  for (const [id, prevInst] of prevTopo.entries()) {
    if (!nextTopo.has(id)) {
      removedInstances.push(prevInst);
    }
  }

  // Detect changed standards, calendarPolicy, consumptionHints.
  const changedStandards: string[] = [];
  const prevStandards = new Map(previousManifest.standards.map(s => [s.standardId, canonicalStableJson(s)]));
  const nextStandards = new Map(nextManifest.standards.map(s => [s.standardId, canonicalStableJson(s)]));
  for (const id of new Set([...prevStandards.keys(), ...nextStandards.keys()])) {
    if (prevStandards.get(id) !== nextStandards.get(id)) changedStandards.push(id);
  }
  const policyChanged =
    canonicalStableJson(previousManifest.calendarPolicy ?? null) !==
    canonicalStableJson(nextManifest.calendarPolicy ?? null);
  const hintsChanged =
    canonicalStableJson(previousManifest.consumptionHints) !==
    canonicalStableJson(nextManifest.consumptionHints);
  const layersChanged =
    canonicalStableJson(previousManifest.layers ?? []) !==
    canonicalStableJson(nextManifest.layers ?? []);
  if (policyChanged) changedStandards.push('calendar-policy');
  if (hintsChanged) changedStandards.push('consumption-hints');
  if (layersChanged) changedStandards.push('custom-layers');
  changedStandards.sort();

  // Detect fine-grained interpretation / drift changes.
  const changedSections: string[] = [];
  const affectedGroups = new Set<string>();

  const semanticsChanged = canonicalStableJson(previousManifest.semantics) !== canonicalStableJson(nextManifest.semantics);
  if (semanticsChanged) {
    changedSections.push('semantics');
    for (const g of collectChangedGroupKeys(previousManifest.semantics, nextManifest.semantics, s => s.semanticId)) {
      affectedGroups.add(g);
    }
  }

  const correlationChanged =
    canonicalStableJson(previousManifest.correlationRules) !== canonicalStableJson(nextManifest.correlationRules);
  if (correlationChanged) {
    changedSections.push('correlationRules');
    for (const g of collectChangedGroupKeys(previousManifest.correlationRules, nextManifest.correlationRules, r => r.ruleId)) {
      affectedGroups.add(g);
    }
  }

  const identityChanged =
    canonicalStableJson(previousManifest.identityRules) !== canonicalStableJson(nextManifest.identityRules);
  if (identityChanged) {
    changedSections.push('identityRules');
    const prevIdMap = new Map(previousManifest.identityRules.map(r => [r.ruleId, r]));
    const nextIdMap = new Map(nextManifest.identityRules.map(r => [r.ruleId, r]));
    for (const id of new Set([...prevIdMap.keys(), ...nextIdMap.keys()])) {
      const p = prevIdMap.get(id);
      const n = nextIdMap.get(id);
      if (!p || !n || canonicalStableJson(p) !== canonicalStableJson(n)) {
        affectedGroups.add(`identity:${(n ?? p)!.sourceInstanceId}`);
      }
    }
  }

  const authoritiesChanged =
    canonicalStableJson(previousManifest.authorities) !== canonicalStableJson(nextManifest.authorities);
  if (authoritiesChanged) {
    changedSections.push('authorities');
    for (const g of collectChangedGroupKeys(previousManifest.authorities, nextManifest.authorities, a => a.declarationId)) {
      affectedGroups.add(g);
    }
  }

  const customModulesChanged =
    canonicalStableJson(previousManifest.customModules ?? []) !==
    canonicalStableJson(nextManifest.customModules ?? []);
  if (customModulesChanged) {
    changedSections.push('customModules');
    for (const g of collectChangedGroupKeys(
      previousManifest.customModules ?? [],
      nextManifest.customModules ?? [],
      m => m.moduleId
    )) {
      affectedGroups.add(g);
    }
  }

  // Check plugin upgrades affecting preserved or existing instances.
  const prevPluginVersions = new Map<string, Set<string>>();
  for (const p of previousManifest.plugins) {
    const set = prevPluginVersions.get(p.pluginId) ?? new Set();
    set.add(p.pluginVersion);
    prevPluginVersions.set(p.pluginId, set);
  }
  const existingPluginChanged = modifiedInstances.some(inst => {
    const prev = prevTopo.get(inst.instanceId);
    return prev && (prev.pluginId !== inst.pluginId || prev.pluginVersion !== inst.pluginVersion);
  });
  const pluginsChanged = canonicalStableJson(previousManifest.plugins) !== canonicalStableJson(nextManifest.plugins);
  if (pluginsChanged) changedSections.push('plugins');

  const topologyChanged = addedInstances.length > 0 || removedInstances.length > 0 || modifiedInstances.length > 0;
  if (topologyChanged) changedSections.push('topology');

  for (const inst of modifiedInstances) {
    affectedGroups.add(`instance:${inst.sourceInstanceId}`);
  }

  const topologyAddRemoveOnly = addedInstances.length > 0 || removedInstances.length > 0;
  const standalonePluginChange = pluginsChanged && !topologyAddRemoveOnly;

  const hasMappingDrift =
    semanticsChanged ||
    correlationChanged ||
    identityChanged ||
    authoritiesChanged ||
    customModulesChanged ||
    modifiedInstances.length > 0 ||
    existingPluginChanged ||
    standalonePluginChange;

  if (hasMappingDrift) {
    if (affectedGroups.size === 0) affectedGroups.add('topology-or-plugin');
    return Object.freeze({
      updateType: 'mapping-correction',
      impact: 'mapping-correction',
      requiresKnowledgeGuard: true,
      refreshRegistryOnly: false,
      requiresFreshDigestApproval: true,
      affectedGroups: Object.freeze([...affectedGroups].sort()),
      changedSections: Object.freeze(changedSections),
      changedStandards: Object.freeze(changedStandards),
      addedInstances: Object.freeze(addedInstances),
      removedInstances: Object.freeze(removedInstances),
      modifiedInstances: Object.freeze(modifiedInstances),
      preservedInstances: Object.freeze(preservedInstances),
      preserveExistingCursorsAndCredentials: true,
      platformUpgrades: Object.freeze(platformUpgrades),
      registryClassification
    });
  }

  if (addedInstances.length > 0 || removedInstances.length > 0) {
    return Object.freeze({
      updateType: 'topology-change',
      impact: registryClassification.impact,
      requiresKnowledgeGuard: false,
      refreshRegistryOnly: false,
      requiresFreshDigestApproval: true,
      affectedGroups: Object.freeze([]),
      changedSections: Object.freeze(changedSections),
      changedStandards: Object.freeze(changedStandards),
      addedInstances: Object.freeze(addedInstances),
      removedInstances: Object.freeze(removedInstances),
      modifiedInstances: Object.freeze([]),
      preservedInstances: Object.freeze(preservedInstances),
      preserveExistingCursorsAndCredentials: true,
      platformUpgrades: Object.freeze([]),
      registryClassification
    });
  }

  if (changedStandards.length > 0) {
    return Object.freeze({
      updateType: 'standard-refresh',
      impact: 'standard-refresh',
      requiresKnowledgeGuard: false,
      refreshRegistryOnly: true,
      requiresFreshDigestApproval: true,
      affectedGroups: Object.freeze([]),
      changedSections: Object.freeze(['standards']),
      changedStandards: Object.freeze(changedStandards),
      addedInstances: Object.freeze([]),
      removedInstances: Object.freeze([]),
      modifiedInstances: Object.freeze([]),
      preservedInstances: Object.freeze(preservedInstances),
      preserveExistingCursorsAndCredentials: true,
      platformUpgrades: Object.freeze([]),
      registryClassification
    });
  }

  return Object.freeze({
    updateType: 'no-change',
    impact: 'no-change',
    requiresKnowledgeGuard: false,
    refreshRegistryOnly: false,
    requiresFreshDigestApproval: false,
    affectedGroups: Object.freeze([]),
    changedSections: Object.freeze([]),
    changedStandards: Object.freeze([]),
    addedInstances: Object.freeze([]),
    removedInstances: Object.freeze([]),
    modifiedInstances: Object.freeze([]),
    preservedInstances: Object.freeze(preservedInstances),
    preserveExistingCursorsAndCredentials: true,
    platformUpgrades: Object.freeze([]),
    registryClassification
  });
}

/**
 * Validates whether rolling back to `targetDigest` is safe (ADR-0005 §2.5.5).
 * Rejects malformed digests, digests not present in approved history, revoked
 * revisions, and any digest in `knownBadDigests` so rollback NEVER resurrects
 * revoked data or known-broken interpretations.
 */
export function validateSafeRollback(
  targetDigest: string,
  history: readonly RollbackHistoryEntry[],
  knownBadDigests: readonly string[] | ReadonlySet<string> = [],
  options: Readonly<{ currentDigest?: string; requiredPackageId?: string }> = {}
): RollbackValidationResult {
  if (!isValidSha256Digest(targetDigest)) {
    return Object.freeze({
      ok: false,
      allowed: false,
      reason: 'invalid-target-digest',
      message: `Invalid SHA-256 target digest: ${String(targetDigest)}`
    });
  }

  const badSet = knownBadDigests instanceof Set ? knownBadDigests : new Set(knownBadDigests);
  if (badSet.has(targetDigest)) {
    return Object.freeze({
      ok: false,
      allowed: false,
      reason: 'known-bad-digest',
      message: `Rollback target ${targetDigest} is listed as known-bad or revoked`
    });
  }

  const entry = history.find(item => item.digest === targetDigest);
  if (!entry) {
    return Object.freeze({
      ok: false,
      allowed: false,
      reason: 'not-in-approved-history',
      message: `Rollback target ${targetDigest} was never approved and installed in history`
    });
  }

  if (entry.revoked === true || entry.brokenInterpretation === true) {
    return Object.freeze({
      ok: false,
      allowed: false,
      reason: 'revoked-or-broken-revision',
      message: entry.revokedReason
        ? `Rollback target ${targetDigest} is revoked/broken: ${entry.revokedReason}`
        : `Rollback target ${targetDigest} is marked revoked or has broken interpretation`
    });
  }

  if (typeof entry.approvedBy !== 'string' || entry.approvedBy.trim().length === 0 ||
      typeof entry.approvedAt !== 'string' || entry.approvedAt.trim().length === 0) {
    return Object.freeze({
      ok: false,
      allowed: false,
      reason: 'missing-approval-record',
      message: `Rollback target ${targetDigest} is missing external approval metadata`
    });
  }

  if (options.requiredPackageId && entry.packageId !== options.requiredPackageId) {
    return Object.freeze({
      ok: false,
      allowed: false,
      reason: 'package-id-mismatch',
      message: `Rollback target belongs to ${entry.packageId}, expected ${options.requiredPackageId}`
    });
  }

  if (options.currentDigest && entry.digest === options.currentDigest) {
    return Object.freeze({
      ok: false,
      allowed: false,
      reason: 'already-active-digest',
      message: `Rollback target ${targetDigest} is already the active digest`
    });
  }

  return Object.freeze({
    ok: true,
    allowed: true,
    target: entry,
    preserveRevocationFence: true,
    restoresRevokedData: false,
    requiresKnowledgeGuardCheck: true
  });
}

function detectRequiredCli(inst: SourceTopologyInstance): string | undefined {
  const explicitCli = inst.scopeConfig.cliTool;
  if (typeof explicitCli === 'string' && explicitCli.trim().length > 0) {
    return explicitCli.trim();
  }
  if (inst.pluginId === 'public.github' || inst.allowedOperations.includes('github.cli.check')) {
    return 'gh';
  }
  return undefined;
}

function authChannelForMode(mode: AdapterAuthMode): 'Auth-A' | 'Auth-B' | 'Auth-C' {
  if (mode === 'token') return 'Auth-A';
  if (mode === 'browser-session') return 'Auth-B';
  return 'Auth-C';
}

/**
 * Builds the member first-time onboarding checklist strictly driven by the
 * installed enterprise substrate manifest (ADR-0005 §2.5.4).
 * Checks ONLY declared sources and declared CLI strategies (e.g. `gh`),
 * never scanning unrelated local software.
 */
export function buildMemberOnboardingChecklist(
  installedManifest: TrustedAssetPackageManifest,
  localCapabilities: MemberLocalCapabilities = {}
): MemberOnboardingChecklist {
  const configuredCredentials = localCapabilities.configuredCredentials ?? {};
  const cliTools = localCapabilities.cliTools ?? {};
  const inspectedCliSet = new Set<string>();
  const items: MemberOnboardingItem[] = [];

  for (const inst of installedManifest.topology) {
    const authChannel = authChannelForMode(inst.authMode);
    const requiredCli = detectRequiredCli(inst);
    const cred = configuredCredentials[inst.sourceInstanceId];

    if (inst.authMode === 'public') {
      items.push(Object.freeze({
        instanceId: inst.instanceId,
        sourceInstanceId: inst.sourceInstanceId,
        pluginId: inst.pluginId,
        label: inst.label,
        ...(inst.environment ? { environment: inst.environment } : {}),
        ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
        authMode: inst.authMode,
        authChannel,
        transportStrategy: 'rest',
        status: 'ready',
        actionRequired: 'none',
        guidance: 'Public or intranet unauthenticated read-only source is automatically ready.',
        storesLocallyOnly: false
      }));
      continue;
    }

    if (requiredCli) {
      inspectedCliSet.add(requiredCli);
      const cliProbe = cliTools[requiredCli];
      if (cliProbe?.available && cliProbe.authenticated) {
        items.push(Object.freeze({
          instanceId: inst.instanceId,
          sourceInstanceId: inst.sourceInstanceId,
          pluginId: inst.pluginId,
          label: inst.label,
          ...(inst.environment ? { environment: inst.environment } : {}),
          ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
          authMode: inst.authMode,
          authChannel,
          transportStrategy: 'cli',
          requiredCli,
          cliStatus: 'ready',
          ...(cliProbe.accountRef ? { accountRef: cliProbe.accountRef } : {}),
          status: 'ready',
          actionRequired: 'none',
          guidance: `Local ${requiredCli} CLI detected and authenticated; WorkNerve will reuse it read-only without managing CLI installation.`,
          storesLocallyOnly: true
        }));
      } else if (cliProbe?.available && !cliProbe.authenticated) {
        items.push(Object.freeze({
          instanceId: inst.instanceId,
          sourceInstanceId: inst.sourceInstanceId,
          pluginId: inst.pluginId,
          label: inst.label,
          ...(inst.environment ? { environment: inst.environment } : {}),
          ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
          authMode: inst.authMode,
          authChannel,
          transportStrategy: 'cli',
          requiredCli,
          cliStatus: 'unauthenticated',
          status: 'action-required',
          actionRequired: 'cli-login',
          guidance: `Local ${requiredCli} CLI detected but not signed in; run \`${requiredCli} auth login\` locally.`,
          storesLocallyOnly: true
        }));
      } else if (cred && cred.mode === 'token' && cred.valid) {
        items.push(Object.freeze({
          instanceId: inst.instanceId,
          sourceInstanceId: inst.sourceInstanceId,
          pluginId: inst.pluginId,
          label: inst.label,
          ...(inst.environment ? { environment: inst.environment } : {}),
          ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
          authMode: inst.authMode,
          authChannel,
          transportStrategy: 'cli',
          requiredCli,
          cliStatus: 'missing',
          status: 'ready',
          actionRequired: 'none',
          guidance: `Local ${requiredCli} CLI not detected, using locally stored Auth-A token credential.`,
          storesLocallyOnly: true
        }));
      } else {
        items.push(Object.freeze({
          instanceId: inst.instanceId,
          sourceInstanceId: inst.sourceInstanceId,
          pluginId: inst.pluginId,
          label: inst.label,
          ...(inst.environment ? { environment: inst.environment } : {}),
          ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
          authMode: inst.authMode,
          authChannel,
          transportStrategy: 'cli',
          requiredCli,
          cliStatus: 'missing',
          status: 'action-required',
          actionRequired: 'install-or-authenticate-cli',
          guidance: `Local ${requiredCli} CLI was not detected; install and sign in to ${requiredCli} locally or configure a personal Auth-A token.`,
          storesLocallyOnly: true
        }));
      }
      continue;
    }

    if (inst.authMode === 'browser-session') {
      const ready = !!cred && cred.mode === 'browser-session' && cred.valid;
      items.push(Object.freeze({
        instanceId: inst.instanceId,
        sourceInstanceId: inst.sourceInstanceId,
        pluginId: inst.pluginId,
        label: inst.label,
        ...(inst.environment ? { environment: inst.environment } : {}),
        ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
        authMode: inst.authMode,
        authChannel,
        transportStrategy: 'rest',
        status: ready ? 'ready' : 'action-required',
        actionRequired: ready ? 'none' : 'browser-sso-login',
        guidance: ready
          ? 'Local personal browser SSO session cookie is active in the Credential Broker.'
          : 'Complete Auth-B local browser SSO login to store a personal session cookie locally (never shared or bypassing MFA).',
        storesLocallyOnly: true
      }));
      continue;
    }

    // Auth-A personal token (REST / iCal with token)
    const ready = !!cred && cred.mode === 'token' && cred.valid;
    items.push(Object.freeze({
      instanceId: inst.instanceId,
      sourceInstanceId: inst.sourceInstanceId,
      pluginId: inst.pluginId,
      label: inst.label,
      ...(inst.environment ? { environment: inst.environment } : {}),
      ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
      authMode: inst.authMode,
      authChannel,
      transportStrategy: 'rest',
      status: ready ? 'ready' : 'action-required',
      actionRequired: ready ? 'none' : 'configure-token',
      guidance: ready
        ? 'Personal Auth-A token is configured in the local Credential Broker.'
        : 'Configure a personal Auth-A PAT/API token in the local Credential Broker (never written into shared artifacts).',
      storesLocallyOnly: true
    }));
  }

  const readyCount = items.filter(i => i.status === 'ready').length;
  const pendingCount = items.length - readyCount;

  return Object.freeze({
    packageId: installedManifest.packageId,
    packageVersion: installedManifest.packageVersion,
    totalDeclaredSources: items.length,
    readyCount,
    pendingCount,
    allReady: pendingCount === 0,
    inspectedCliTools: Object.freeze([...inspectedCliSet].sort()),
    items: Object.freeze(items)
  });
}
