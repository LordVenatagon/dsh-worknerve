import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath,
  isValidIdentifier,
  isValidSha256Digest,
  validateAssetPackageManifest,
  type AdapterResult,
  type AdapterTestFixture,
  type AssetRevisionImpact,
  type AssetScope,
  type AuthorityDeclaration,
  type CalendarPolicySpec,
  type ConsumptionHint,
  type CorrelationRuleSpec,
  type EnterpriseStandardSpec,
  type IdentityAlignmentRule,
  type OperationDeclaration,
  type SemanticDescriptor,
  type SourceTopologyInstance,
  type SystemResourceDescriptorRef,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import {
  computeManifestDigest,
  createTrustedAssetRegistry,
  type ExternalApprovalRecord,
  type InstalledAssetPackage
} from '../domains/integration/asset-registry.ts';
import {
  assembleEnterpriseSubstrate,
  buildMemberOnboardingChecklist,
  planWorkshopUpdate,
  rebindSubstrateForIntranet,
  validateSafeRollback,
  type IntranetRebindOverrides,
  type MemberLocalCapabilities,
  type MemberOnboardingChecklist,
  type NetworkOrigin,
  type ReboundSubstrateCandidate,
  type RollbackHistoryEntry,
  type RollbackValidationResult,
  type SubstrateCandidate,
  type WorkshopUpdatePlan
} from '../domains/integration/workshop-lifecycle.ts';
import type { createAdapterFoundation } from './adapter-foundation.ts';

export type WorkshopSessionPhase =
  | 'idle'
  | 'started'
  | 'clues-collected'
  | 'rules-confirmed'
  | 'candidate-frozen'
  | 'rebound-for-intranet'
  | 'verified'
  | 'installed';

export type WorkshopStartInput = Readonly<{
  sessionId: string;
  mode: 'initial-onboarding' | 'evolution-update' | 'dual-network-prep';
  packageId: string;
  packageVersion: string;
  scope?: AssetScope;
  systemId?: string;
  dependsOnEnterprise?: Readonly<{ packageId: string; minVersion: string }>;
  networkOrigin?: NetworkOrigin;
  protocolVersion?: string;
  sdkVersion?: string;
  targetGoal?: string;
  initiatedBy?: string;
}>;

export type WorkshopObservedCluesInput = Readonly<{
  bundleId?: string;
  sourceInstanceId?: string;
  observationSummary?: string;
  observedOperations?: readonly OperationDeclaration[];
  observedFields?: readonly string[];
  observedStatuses?: readonly string[];
  topologyDraft?: readonly SourceTopologyInstance[];
  evidenceRefs?: readonly string[];
  sanitizedBundle?: Readonly<Record<string, unknown>>;
}>;

export type WorkshopConfirmRulesInput = Readonly<{
  confirmedBy: string;
  confirmerKind?: 'human-maintainer' | 'domain-owner' | 'agent' | 'assistant' | 'model' | (string & {});
  plugins?: readonly Readonly<{ pluginId: string; pluginVersion: string }>[];
  topology?: readonly SourceTopologyInstance[];
  semantics?: readonly SemanticDescriptor[];
  correlationRules?: readonly CorrelationRuleSpec[];
  identityRules?: readonly IdentityAlignmentRule[];
  standards?: readonly EnterpriseStandardSpec[];
  calendarPolicy?: CalendarPolicySpec;
  authorities?: readonly AuthorityDeclaration[];
  consumptionHints?: readonly ConsumptionHint[];
  resourceDescriptors?: readonly SystemResourceDescriptorRef[];
  fixtures?: readonly AdapterTestFixture[];
  evidenceRefs?: readonly string[];
  protocolVersion?: string;
  sdkVersion?: string;
}>;

export type FreezeCandidateOverrides = Readonly<{
  packageVersion?: string;
  networkOrigin?: NetworkOrigin;
}>;

export type HoldoutVerificationCase = Readonly<{
  caseId: string;
  kind: 'positive' | 'counterexample';
  groupKey: string;
  passed: boolean;
  detail?: string;
}>;

export type InstanceProbeReport = Readonly<{
  sourceInstanceId: string;
  ok: boolean;
  serverVersion?: string;
  versionDrift?: boolean;
  limitations?: readonly string[];
}>;

export type HoldoutVerificationInput = Readonly<{
  cases?: readonly HoldoutVerificationCase[];
  probeReports?: readonly InstanceProbeReport[];
  requireCounterexample?: boolean;
}>;

export type HoldoutVerificationReport = Readonly<{
  passed: boolean;
  verifiedDigest: string;
  networkOrigin: NetworkOrigin;
  verifiedAt: string;
  totalCases: number;
  passedCases: number;
  failedCases: readonly HoldoutVerificationCase[];
  probeFailures: readonly InstanceProbeReport[];
  versionDrifts: readonly InstanceProbeReport[];
  reasons: readonly string[];
}>;

export type WorkshopApprovalInput = Readonly<{
  approvedDigest: string;
  approvedBy: string;
  approvedAt: string;
  approverKind: 'human-maintainer' | 'external-reviewer' | 'agent' | 'assistant' | 'model' | 'workshop-agent' | (string & {});
  reviewRef?: string;
}>;

export type WorkshopSessionSnapshot = Readonly<{
  sessionId?: string;
  mode?: WorkshopStartInput['mode'];
  phase: WorkshopSessionPhase;
  networkOrigin: NetworkOrigin;
  packageId?: string;
  packageVersion?: string;
  cluesCount: number;
  evidenceRefs: readonly string[];
  candidateDigest?: string;
  lastVerification?: HoldoutVerificationReport;
  installedDigest?: string;
  historyCount: number;
  knownBadDigests: readonly string[];
}>;

export type WorkshopSessionOptions = Readonly<{
  foundation?: ReturnType<typeof createAdapterFoundation>;
  assetRegistry?: ReturnType<typeof createTrustedAssetRegistry>;
  nowIso?: () => string;
  holdoutVerifier?: (input: Readonly<{
    candidate: SubstrateCandidate | ReboundSubstrateCandidate;
    holdoutCases: readonly HoldoutVerificationCase[];
    probeReports: readonly InstanceProbeReport[];
  }>) => Promise<HoldoutVerificationReport> | HoldoutVerificationReport;
}>;

const ALLOWED_APPROVER_KINDS = new Set(['human-maintainer', 'external-reviewer']);
const FORBIDDEN_AGENT_ACTOR_RE = /^(?:agent|assistant|llm|model|bot|workshop[-_]?agent|auto[-_]?approver)(?:[:/._-]|$)/i;

function isAgentActor(actorName: string): boolean {
  return FORBIDDEN_AGENT_ACTOR_RE.test(actorName.trim());
}

/**
 * DSH Native Session Workshop Tool Facade (ADR-0005 Step 3).
 * Exposes narrow trusted actions wired to `createAdapterFoundation` /
 * `TrustedAssetRegistry` and strictly enforces zero-secret clues, fresh
 * intranet holdout verification after rebinding, and human/external approval.
 */
export function createWorkshopSession(options: WorkshopSessionOptions = {}) {
  const foundation = options.foundation;
  const registry = foundation?.assets ?? options.assetRegistry ?? createTrustedAssetRegistry();
  const nowIso = options.nowIso ?? (() => new Date().toISOString());

  let sessionId: string | undefined;
  let mode: WorkshopStartInput['mode'] | undefined;
  let phase: WorkshopSessionPhase = 'idle';
  let networkOrigin: NetworkOrigin = 'intranet';
  let packageId: string | undefined;
  let packageVersion: string | undefined;
  let scope: AssetScope = 'enterprise';
  let systemId: string | undefined;
  let dependsOnEnterprise: Readonly<{ packageId: string; minVersion: string }> | undefined;
  let protocolVersion = '1.0.0-rc.2';
  let sdkVersion: string = ADAPTER_SDK_VERSION;

  const observedClues: WorkshopObservedCluesInput[] = [];
  const evidenceRefs = new Set<string>();
  let confirmedPlugins: readonly Readonly<{ pluginId: string; pluginVersion: string }>[] | undefined;
  let confirmedTopology: readonly SourceTopologyInstance[] = [];
  let confirmedSemantics: readonly SemanticDescriptor[] = [];
  let confirmedCorrelationRules: readonly CorrelationRuleSpec[] = [];
  let confirmedIdentityRules: readonly IdentityAlignmentRule[] = [];
  let confirmedStandards: readonly EnterpriseStandardSpec[] = [];
  let confirmedCalendarPolicy: CalendarPolicySpec | undefined;
  let confirmedAuthorities: readonly AuthorityDeclaration[] = [];
  let confirmedConsumptionHints: readonly ConsumptionHint[] = [];
  let confirmedResourceDescriptors: readonly SystemResourceDescriptorRef[] | undefined;
  let confirmedFixtures: readonly AdapterTestFixture[] = [];

  let currentCandidate: SubstrateCandidate | ReboundSubstrateCandidate | undefined;
  let lastVerification: HoldoutVerificationReport | undefined;

  const history: RollbackHistoryEntry[] = [];
  const knownBadDigests = new Set<string>();

  function getActiveInstalled(): InstalledAssetPackage | undefined {
    if (scope === 'system' && systemId) return registry.getSystemPackage(systemId);
    return registry.getEnterprisePackage();
  }

  function snapshot(): WorkshopSessionSnapshot {
    const installed = getActiveInstalled();
    return Object.freeze({
      ...(sessionId ? { sessionId } : {}),
      ...(mode ? { mode } : {}),
      phase,
      networkOrigin,
      ...(packageId ? { packageId } : {}),
      ...(packageVersion ? { packageVersion } : {}),
      cluesCount: observedClues.length,
      evidenceRefs: Object.freeze([...evidenceRefs]),
      ...(currentCandidate ? { candidateDigest: currentCandidate.digest } : {}),
      ...(lastVerification ? { lastVerification } : {}),
      ...(installed ? { installedDigest: installed.digest } : {}),
      historyCount: history.length,
      knownBadDigests: Object.freeze([...knownBadDigests])
    });
  }

  function startSession(input: WorkshopStartInput): AdapterResult<WorkshopSessionSnapshot> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, error: { code: 'invalid-data', message: 'startSession input must be an object' } };
    }
    const secretHit = findForbiddenSecretPath(input);
    if (secretHit) {
      return { ok: false, error: { code: 'invalid-data', message: `forbidden-inline-secret at ${secretHit}` } };
    }
    if (!isValidIdentifier(input.sessionId) || !isValidIdentifier(input.packageId) || !isValidIdentifier(input.packageVersion)) {
      return { ok: false, error: { code: 'invalid-data', message: 'Invalid sessionId, packageId, or packageVersion' } };
    }

    sessionId = input.sessionId;
    mode = input.mode;
    packageId = input.packageId;
    packageVersion = input.packageVersion;
    scope = input.scope ?? 'enterprise';
    systemId = input.systemId;
    dependsOnEnterprise = input.dependsOnEnterprise;
    networkOrigin = input.networkOrigin ?? (input.mode === 'dual-network-prep' ? 'external-prep' : 'intranet');
    protocolVersion = input.protocolVersion ?? '1.0.0-rc.2';
    sdkVersion = input.sdkVersion ?? ADAPTER_SDK_VERSION;

    observedClues.length = 0;
    evidenceRefs.clear();
    evidenceRefs.add(`workshop-session:${input.sessionId}`);

    const baseline = input.mode === 'evolution-update' ? getActiveInstalled()?.manifest : undefined;
    if (baseline && baseline.packageId === input.packageId) {
      confirmedPlugins = undefined;
      confirmedTopology = baseline.topology;
      confirmedSemantics = baseline.semantics;
      confirmedCorrelationRules = baseline.correlationRules;
      confirmedIdentityRules = baseline.identityRules;
      confirmedStandards = baseline.standards;
      confirmedCalendarPolicy = baseline.calendarPolicy;
      confirmedAuthorities = baseline.authorities;
      confirmedConsumptionHints = baseline.consumptionHints;
      confirmedResourceDescriptors = baseline.resourceDescriptors;
      confirmedFixtures = baseline.fixtures;
    } else {
      confirmedPlugins = undefined;
      confirmedTopology = [];
      confirmedSemantics = [];
      confirmedCorrelationRules = [];
      confirmedIdentityRules = [];
      confirmedStandards = [];
      confirmedCalendarPolicy = undefined;
      confirmedAuthorities = [];
      confirmedConsumptionHints = [];
      confirmedResourceDescriptors = undefined;
      confirmedFixtures = [];
    }
    currentCandidate = undefined;
    lastVerification = undefined;
    phase = 'started';

    return { ok: true, value: snapshot() };
  }

  function submitObservedClues(input: WorkshopObservedCluesInput): AdapterResult<WorkshopSessionSnapshot> {
    if (phase === 'idle') {
      return { ok: false, error: { code: 'invalid-data', message: 'Workshop session has not started' } };
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, error: { code: 'invalid-data', message: 'Observed clues must be an object' } };
    }
    const secretHit = findForbiddenSecretPath(input);
    if (secretHit) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: `Forbidden secret detected in observed clues at ${secretHit}`
        }
      };
    }
    if (input.observedOperations) {
      for (const op of input.observedOperations) {
        if (!op || op.readOnly !== true) {
          return {
            ok: false,
            error: {
              code: 'forbidden',
              message: 'Write or non-readOnly operations cannot be admitted into Workshop sync clues'
            }
          };
        }
      }
    }

    observedClues.push(Object.freeze({ ...input }));
    if (input.bundleId) evidenceRefs.add(`bundle:${input.bundleId}`);
    if (input.evidenceRefs) {
      for (const ref of input.evidenceRefs) evidenceRefs.add(ref);
    }
    if (input.topologyDraft && confirmedTopology.length === 0) {
      confirmedTopology = Object.freeze([...input.topologyDraft]);
    }
    phase = 'clues-collected';
    return { ok: true, value: snapshot() };
  }

  function confirmRulesAndStandards(input: WorkshopConfirmRulesInput): AdapterResult<WorkshopSessionSnapshot> {
    if (phase === 'idle') {
      return { ok: false, error: { code: 'invalid-data', message: 'Workshop session has not started' } };
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, error: { code: 'invalid-data', message: 'Rule confirmation input must be an object' } };
    }
    const secretHit = findForbiddenSecretPath(input);
    if (secretHit) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: `forbidden-inline-secret at ${secretHit}`
        }
      };
    }
    if (typeof input.confirmedBy !== 'string' || input.confirmedBy.trim().length === 0) {
      return { ok: false, error: { code: 'forbidden', message: 'Human confirmation actor (confirmedBy) is required' } };
    }
    if ((input.confirmerKind && !['human-maintainer', 'domain-owner'].includes(input.confirmerKind)) ||
        isAgentActor(input.confirmedBy)) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: 'Agent self-confirmation of enterprise semantics or rules is forbidden'
        }
      };
    }

    if (input.plugins !== undefined) {
      confirmedPlugins = Object.freeze([...input.plugins]);
    } else if (input.topology !== undefined) {
      // Re-derive plugin pins from updated topology when plugins are not explicitly specified.
      confirmedPlugins = undefined;
    }
    if (input.topology !== undefined) confirmedTopology = Object.freeze([...input.topology]);
    if (input.semantics !== undefined) confirmedSemantics = Object.freeze([...input.semantics]);
    if (input.correlationRules !== undefined) confirmedCorrelationRules = Object.freeze([...input.correlationRules]);
    if (input.identityRules !== undefined) confirmedIdentityRules = Object.freeze([...input.identityRules]);
    if (input.standards !== undefined) confirmedStandards = Object.freeze([...input.standards]);
    if (input.calendarPolicy !== undefined) confirmedCalendarPolicy = input.calendarPolicy;
    if (input.authorities !== undefined) confirmedAuthorities = Object.freeze([...input.authorities]);
    if (input.consumptionHints !== undefined) confirmedConsumptionHints = Object.freeze([...input.consumptionHints]);
    if (input.resourceDescriptors !== undefined) {
      confirmedResourceDescriptors = Object.freeze([...input.resourceDescriptors]);
    }
    if (input.fixtures !== undefined) confirmedFixtures = Object.freeze([...input.fixtures]);
    if (input.protocolVersion !== undefined) protocolVersion = input.protocolVersion;
    if (input.sdkVersion !== undefined) sdkVersion = input.sdkVersion;
    if (input.evidenceRefs) {
      for (const ref of input.evidenceRefs) evidenceRefs.add(ref);
    }
    evidenceRefs.add(`confirmed-by:${input.confirmedBy.trim()}`);

    // Changing rules invalidates any previously frozen candidate or verification.
    currentCandidate = undefined;
    lastVerification = undefined;
    phase = 'rules-confirmed';
    return { ok: true, value: snapshot() };
  }

  async function freezeCandidate(
    overrides: FreezeCandidateOverrides = {}
  ): Promise<AdapterResult<SubstrateCandidate>> {
    if (phase === 'idle' || !packageId || !packageVersion) {
      return { ok: false, error: { code: 'invalid-data', message: 'Workshop session has not started' } };
    }
    const targetVersion = overrides.packageVersion ?? packageVersion;
    const targetOrigin = overrides.networkOrigin ?? networkOrigin;

    const assembled = await assembleEnterpriseSubstrate({
      packageId,
      packageVersion: targetVersion,
      scope,
      ...(systemId !== undefined ? { systemId } : {}),
      ...(dependsOnEnterprise !== undefined ? { dependsOnEnterprise } : {}),
      protocolVersion,
      sdkVersion,
      networkOrigin: targetOrigin,
      ...(confirmedPlugins !== undefined ? { plugins: confirmedPlugins } : {}),
      topology: confirmedTopology,
      semantics: confirmedSemantics,
      correlationRules: confirmedCorrelationRules,
      identityRules: confirmedIdentityRules,
      standards: confirmedStandards,
      ...(confirmedCalendarPolicy !== undefined ? { calendarPolicy: confirmedCalendarPolicy } : {}),
      authorities: confirmedAuthorities,
      consumptionHints: confirmedConsumptionHints,
      ...(confirmedResourceDescriptors !== undefined ? { resourceDescriptors: confirmedResourceDescriptors } : {}),
      fixtures: confirmedFixtures,
      evidenceRefs: [...evidenceRefs]
    });
    if (!assembled.ok) return assembled;

    packageVersion = targetVersion;
    networkOrigin = targetOrigin;
    currentCandidate = assembled.value;
    lastVerification = undefined;
    phase = 'candidate-frozen';
    return assembled;
  }

  async function rebindIntranetDraft(
    overrides: IntranetRebindOverrides & Readonly<{ draftManifest?: TrustedAssetPackageManifest }>
  ): Promise<AdapterResult<ReboundSubstrateCandidate>> {
    const baseManifest = overrides?.draftManifest ?? currentCandidate?.manifest;
    if (!baseManifest) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: 'No frozen draft candidate available to rebind for intranet'
        }
      };
    }

    const { draftManifest: _ignored, ...rebindInput } = overrides;
    const rebound = await rebindSubstrateForIntranet(baseManifest, rebindInput);
    if (!rebound.ok) return rebound;

    packageId = rebound.value.manifest.packageId;
    packageVersion = rebound.value.manifest.packageVersion;
    scope = rebound.value.manifest.scope;
    systemId = rebound.value.manifest.systemId;
    networkOrigin = 'intranet';
    currentCandidate = rebound.value;
    // Invalidate any prior verification from external-prep so fresh intranet verification is mandatory.
    lastVerification = undefined;
    phase = 'rebound-for-intranet';
    return rebound;
  }

  async function runHoldoutVerification(
    input: HoldoutVerificationInput = {}
  ): Promise<AdapterResult<HoldoutVerificationReport>> {
    if (!currentCandidate) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: 'No frozen or rebound candidate available for holdout verification'
        }
      };
    }

    const valid = validateAssetPackageManifest(currentCandidate.manifest);
    if (!valid.ok) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason
        }
      };
    }
    const recomputedDigest = await computeManifestDigest(currentCandidate.manifest);
    if (recomputedDigest !== currentCandidate.digest) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: 'Candidate manifest digest tampered before verification'
        }
      };
    }

    const cases = input.cases ?? [];
    const probeReports = input.probeReports ?? [];

    let report: HoldoutVerificationReport;
    if (options.holdoutVerifier) {
      report = await options.holdoutVerifier({
        candidate: currentCandidate,
        holdoutCases: cases,
        probeReports
      });
    } else {
      const reasons: string[] = [];
      const failedCases = cases.filter(c => !c.passed);
      const probeFailures = probeReports.filter(p => !p.ok);
      const versionDrifts = probeReports.filter(p => p.versionDrift === true);

      if (cases.length === 0 && currentCandidate.manifest.fixtures.length === 0) {
        reasons.push('No holdout verification cases or manifest fixtures provided');
      }
      if (input.requireCounterexample) {
        const hasCounterexample =
          cases.some(c => c.kind === 'counterexample' && c.passed) ||
          currentCandidate.manifest.fixtures.some(f => f.kind === 'counterexample');
        if (!hasCounterexample) {
          reasons.push('At least one passing counterexample verification case is required');
        }
      }
      if (failedCases.length > 0) {
        reasons.push(`Holdout verification failed on ${failedCases.length} case(s)`);
      }
      if (probeFailures.length > 0) {
        reasons.push(`Intranet check() probe failed on ${probeFailures.length} instance(s)`);
      }

      const passed = reasons.length === 0;
      report = Object.freeze({
        passed,
        verifiedDigest: recomputedDigest,
        networkOrigin: currentCandidate.networkOrigin,
        verifiedAt: nowIso(),
        totalCases: cases.length > 0 ? cases.length : currentCandidate.manifest.fixtures.length,
        passedCases: cases.length > 0 ? cases.length - failedCases.length : currentCandidate.manifest.fixtures.length,
        failedCases: Object.freeze(failedCases),
        probeFailures: Object.freeze(probeFailures),
        versionDrifts: Object.freeze(versionDrifts),
        reasons: Object.freeze(reasons)
      });
    }

    lastVerification = report;
    if (report.passed) {
      phase = 'verified';
    }
    return { ok: true, value: report };
  }

  async function approveAndInstall(
    approval: WorkshopApprovalInput
  ): Promise<AdapterResult<Readonly<{
    installed: InstalledAssetPackage;
    revisionImpact?: AssetRevisionImpact;
    updatePlan?: WorkshopUpdatePlan;
  }>>> {
    if (!currentCandidate) {
      return { ok: false, error: { code: 'invalid-data', message: 'No candidate manifest ready for approval' } };
    }
    if (!approval || typeof approval !== 'object') {
      return { ok: false, error: { code: 'forbidden', message: 'External human approval record is required' } };
    }
    if (!ALLOWED_APPROVER_KINDS.has(approval.approverKind)) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: `Agent or non-human self-approval (${String(approval.approverKind)}) is strictly forbidden`
        }
      };
    }
    if (typeof approval.approvedBy !== 'string' || approval.approvedBy.trim().length === 0 ||
        isAgentActor(approval.approvedBy)) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: 'Approver identity must be an external human maintainer, not an agent'
        }
      };
    }
    if (!isValidSha256Digest(approval.approvedDigest)) {
      return { ok: false, error: { code: 'forbidden', message: 'Invalid approved SHA-256 digest format' } };
    }
    if (knownBadDigests.has(approval.approvedDigest)) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: `Cannot install known-bad or revoked digest ${approval.approvedDigest}`
        }
      };
    }

    const actualDigest = await computeManifestDigest(currentCandidate.manifest);
    if (actualDigest !== currentCandidate.digest || actualDigest !== approval.approvedDigest) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: `Digest mismatch or tampered candidate: expected ${approval.approvedDigest}, got ${actualDigest}`
        }
      };
    }

    if (!lastVerification || !lastVerification.passed || lastVerification.verifiedDigest !== actualDigest) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: 'Fresh passing holdout verification for the exact candidate digest is required before installation'
        }
      };
    }

    const previousInstalled = getActiveInstalled()?.manifest;
    const updatePlan = previousInstalled
      ? planWorkshopUpdate(previousInstalled, currentCandidate.manifest)
      : undefined;

    const externalApproval: ExternalApprovalRecord = Object.freeze({
      approvedDigest: approval.approvedDigest,
      approvedBy: approval.approvedBy.trim(),
      approvedAt: approval.approvedAt
    });

    const installedRes = foundation
      ? await foundation.installAssetPackage(currentCandidate.manifest, externalApproval)
      : await registry.installPackage(currentCandidate.manifest, externalApproval);

    if (!installedRes.ok) return installedRes;

    history.push(Object.freeze({
      packageId: installedRes.value.installed.manifest.packageId,
      packageVersion: installedRes.value.installed.manifest.packageVersion,
      digest: installedRes.value.installed.digest,
      approvedBy: externalApproval.approvedBy,
      approvedAt: externalApproval.approvedAt,
      installedAt: nowIso()
    }));
    phase = 'installed';

    return {
      ok: true,
      value: Object.freeze({
        installed: installedRes.value.installed,
        ...(installedRes.value.revisionImpact ? { revisionImpact: installedRes.value.revisionImpact } : {}),
        ...(updatePlan ? { updatePlan } : {})
      })
    };
  }

  function planUpdate(
    nextManifest?: TrustedAssetPackageManifest,
    previousManifest?: TrustedAssetPackageManifest
  ): AdapterResult<WorkshopUpdatePlan> {
    const prev = previousManifest ?? getActiveInstalled()?.manifest;
    const next = nextManifest ?? currentCandidate?.manifest;
    if (!prev) {
      return { ok: false, error: { code: 'invalid-data', message: 'No installed baseline manifest available to plan update' } };
    }
    if (!next) {
      return { ok: false, error: { code: 'invalid-data', message: 'No target manifest available to plan update' } };
    }
    const valid = validateAssetPackageManifest(next);
    if (!valid.ok) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason
        }
      };
    }
    return { ok: true, value: planWorkshopUpdate(prev, next) };
  }

  function getMemberOnboardingChecklist(
    localCapabilities: MemberLocalCapabilities = {},
    manifestOverride?: TrustedAssetPackageManifest
  ): AdapterResult<MemberOnboardingChecklist> {
    const installed = manifestOverride ?? registry.getEnterprisePackage()?.manifest;
    if (!installed) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: 'No installed enterprise substrate manifest available for onboarding checklist'
        }
      };
    }
    return {
      ok: true,
      value: buildMemberOnboardingChecklist(installed, localCapabilities)
    };
  }

  function markDigestKnownBad(digest: string, reason = 'revoked'): AdapterResult<Readonly<{ digest: string; reason: string }>> {
    if (!isValidSha256Digest(digest)) {
      return { ok: false, error: { code: 'invalid-data', message: `Invalid SHA-256 digest: ${digest}` } };
    }
    knownBadDigests.add(digest);
    for (let i = 0; i < history.length; i += 1) {
      if (history[i].digest === digest) {
        history[i] = Object.freeze({
          ...history[i],
          revoked: true,
          revokedReason: reason
        });
      }
    }
    return { ok: true, value: Object.freeze({ digest, reason }) };
  }

  function validateRollback(targetDigest: string): RollbackValidationResult {
    const active = getActiveInstalled();
    return validateSafeRollback(targetDigest, history, knownBadDigests, {
      ...(active ? { currentDigest: active.digest, requiredPackageId: active.manifest.packageId } : {})
    });
  }

  return Object.freeze({
    startSession,
    submitObservedClues,
    confirmRulesAndStandards,
    freezeCandidate,
    rebindIntranetDraft,
    runHoldoutVerification,
    approveAndInstall,
    planUpdate,
    getMemberOnboardingChecklist,
    markDigestKnownBad,
    validateRollback,
    getState: snapshot,
    getHistory: () => Object.freeze([...history]),
    assets: registry
  });
}
