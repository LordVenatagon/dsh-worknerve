// Workshop Builder & Evolution LLM Tool Definitions (ADR-0005 §6, Fix P0-2.4 & P0-5).
// Physically owned by `@worknerve/dsh-workshop-plugin` (`workshop-plugin/`) so
// everyday `@worknerve/dsh-plugin` workbench installs carry zero Workshop
// authoring, schema assembly, L2 compilation, or evolution tool overhead.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath,
  validateAssetPackageManifest,
  validateCustomLayerSpec,
  type AdapterPlugin,
  type AdapterResult,
  type AdapterTestFixture,
  type AdapterValidationReport,
  type ConsumptionHint,
  type CustomConnectorModuleSpec,
  type CustomLayerSpec,
  type EnterpriseStandardCategory,
  type IdentityAlignmentRule,
  type ProposalEnvelope,
  type SemanticDescriptor,
  type SourceTopologyInstance,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import {
  assembleEnterpriseSubstrate,
  computeManifestDigest,
  planWorkshopUpdate,
  rebindSubstrateForIntranet,
  validateSafeRollback,
  type InstalledAssetPackage,
  type IntranetRebindOverrides,
  type ProjectedLayerView,
  type RollbackHistoryEntry,
  type SubjectGrantInfo
} from '@worknerve/core/structure';
import {
  BASE_ENTERPRISE_ADAPTER_TEMPLATE,
  runIndependentAdapterValidator,
  type IndependentHoldoutCase
} from '../adapter-packager.ts';
import {
  classifyNetworkDiagnostics,
  fingerprintHttpPlatform,
  normalizeSourceOriginKey
} from '../enterprise-runtime/protocol-fingerprint.ts';
import {
  parseCookieHeaderToCdpCookies,
  summarizeWorkshopPortalProbe,
  type CdpCapturedHostCookies,
  type WorkshopPortalProbeInput
} from './cdp-explorer.ts';
import {
  compileAndLoadL2CustomModules,
  type LoadedL2CustomPlugin
} from './l2-hot-loader.ts';
import type {
  ProposePublishInput,
  ProposePublishResult
} from './controlled-publish-gate.ts';
import {
  WORKSHOP_WORKFLOW_STAGE_ORDER,
  isValidWorkshopWorkflowStage,
  mutateWorkshopWorkflowState,
  readWorkshopWorkflowState,
  reconcileWorkshopWorkflowState,
  sanitizeWorkflowBaseUrl,
  type ReconciledWorkshopWorkflowState,
  type WorkshopWorkflowChoice,
  type WorkshopWorkflowDryRunSummary,
  type WorkshopWorkflowFacts,
  type WorkshopWorkflowMutationInput,
  type WorkshopWorkflowTarget
} from './workshop-workspace-scope.ts';

export const enterpriseWorkshopTool = 'worknerve_enterprise_workshop';
export const workshopWorkflowTool = 'worknerve_workshop_workflow';
export const workshopDiscoverTool = 'worknerve_workshop_discover';
export const workshopProbeSourceTool = 'worknerve_workshop_probe_source';
export const workshopRequestProbeCredentialTool = 'worknerve_workshop_request_probe_credential';
export const workshopProbePortalTool = 'worknerve_workshop_probe_portal';
export const workshopProbeBrowserTool = 'worknerve_workshop_probe_browser';
export const workshopAssembleAdapterTool = 'worknerve_workshop_assemble_adapter';
export const workshopBuildAdapterTool = 'worknerve_workshop_build_adapter';
export const workshopPreviewCandidateTool = 'worknerve_workshop_preview_candidate';
export const workshopDefineLayerTool = 'worknerve_workshop_define_layer';
export const workshopEvolveTool = 'worknerve_workshop_evolve';
export const workshopPublishTool = 'worknerve_workshop_publish';

export const WORKSHOP_TOOL_NAMES = Object.freeze([
  workshopWorkflowTool,
  workshopDiscoverTool,
  workshopProbeSourceTool,
  workshopRequestProbeCredentialTool,
  workshopProbePortalTool,
  workshopProbeBrowserTool,
  workshopAssembleAdapterTool,
  workshopBuildAdapterTool,
  workshopPreviewCandidateTool,
  workshopDefineLayerTool,
  workshopEvolveTool,
  workshopPublishTool
] as const);

// Verbatim enums aligned 100% with `packages/contracts/src/adapter-sdk.ts`!
export const WORKSHOP_ENTITY_KIND_ENUM = Object.freeze([
  'work.requirement',
  'work.task',
  'work.defect',
  'work.incident',
  'work.change',
  'work.document',
  'work.discussion',
  'code.branch',
  'code.commit',
  'code.merge-request',
  'delivery.build',
  'delivery.deployment',
  'calendar.window'
] as const);

export const WORKSHOP_SEMANTIC_KIND_ENUM: readonly SemanticDescriptor['kind'][] = Object.freeze([
  'state-term',
  'milestone-term',
  'relation-term',
  'task-type-term',
  'calendar-term'
]);

export const WORKSHOP_STANDARD_CATEGORY_ENUM: readonly EnterpriseStandardCategory[] = Object.freeze([
  'git-commit',
  'branch-naming',
  'merge-policy',
  'release-window',
  'calendar-policy',
  'documentation',
  'engineering-constraint',
  'system-knowledge'
]);

export const WORKSHOP_IDENTITY_ROLE_ENUM: readonly IdentityAlignmentRule['role'][] = Object.freeze([
  'owner',
  'developer',
  'author',
  'triggerer',
  'reviewer'
]);

export const WORKSHOP_CONSUMPTION_SURFACE_ENUM: readonly ConsumptionHint['surface'][] = Object.freeze([
  'workbench',
  'agent',
  'both'
]);

export type WorkshopToolMetricHook = (
  tool: string,
  startedAt: number,
  ok: boolean,
  summary?: string
) => void;

export type WorkshopProducedArtifactRecord = Readonly<{
  packageId: string;
  packageVersion: string;
  digest: string;
  manifestPath: string;
  producedAt: string;
}>;

export type WorkshopInlineApprovalRegistration = Readonly<{
  manifest: TrustedAssetPackageManifest;
  digest: string;
  manifestPath?: string;
  workspaceCwd?: string;
  customModulesSource?: Readonly<Record<string, string>>;
  loadedCustomPlugins?: readonly LoadedL2CustomPlugin[];
  validationReport: AdapterValidationReport;
}>;

export type WorkshopWorkspaceGuardResult =
  | Readonly<{ ok: true; workspaceCwd?: string }>
  | Readonly<{ ok: false; reason: string }>;

export type WorkshopPreviewCandidateOptions = Readonly<{
  customPlugins?: readonly AdapterPlugin[];
  customModulesSource?: Readonly<Record<string, string>>;
}>;

export type WorkshopAssetHistoryItem = Readonly<{
  packageId: string;
  packageVersion: string;
  scope?: string;
  digest: string;
  approvedBy: string;
  approvedAt: string;
  revoked?: boolean;
  knownBad?: boolean;
}>;

export type WorkshopToolsDeps = Readonly<{
  getPlugins: () => readonly AdapterPlugin[];
  getBundledSkillNames: () => readonly string[];
  getActiveSubject: () => string;
  getActiveGrant: (subject?: string) => SubjectGrantInfo | undefined;
  getInstalledAdapterDetails: () => unknown;
  getInstalledEnterprisePackage: () => InstalledAssetPackage | undefined;
  artifactOutputDir: string;
  nodeExecutablePath?: string;
  nowIso?: () => string;
  recordToolMetric?: WorkshopToolMetricHook;
  onArtifactProduced?: (record: WorkshopProducedArtifactRecord) => void;
  onCandidateValidated?: (params: Readonly<{
    digest: string;
    validationReport: AdapterValidationReport;
    customModulesSource?: Readonly<Record<string, string>>;
    loadedCustomPlugins?: readonly LoadedL2CustomPlugin[];
  }>) => void;
  getCustomModulesSourceByDigest?: (digest: string) => Readonly<Record<string, string>> | undefined;
  requestInlineApproval?: (registration: WorkshopInlineApprovalRegistration) => string;
  emitCredentialPrompt?: (input: Readonly<{
    isCandidateProbe: true;
    promptId?: string;
    sourceInstanceId: string;
    originHost: string;
    label: string;
    authMode: 'token' | 'basic' | 'bearer' | 'browser-session' | 'custom-header' | 'username-password' | 'multi-field' | 'form' | 'otp' | 'qr';
    platformHint: string;
    placeholder?: string;
    reason?: string;
    fields?: readonly Readonly<{
      key: string;
      label: string;
      kind?: 'text' | 'secret' | 'url';
      placeholder?: string;
      required?: boolean;
      defaultValue?: string;
    }>[];
    allowBrowserFallback?: boolean;
    browserLoginUrl?: string;
  }>) => Readonly<{ promptId: string; originHost: string }>;
  hasCandidateProbeCredential?: (originHost: string) => boolean;
  fetchCandidateSourceGet?: (req: Readonly<{
    url: string;
    platformHint?: string;
    useStoredCredential?: boolean;
    timeoutMs?: number;
  }>) => Promise<Readonly<{
    ok: boolean;
    status: number;
    contentType: string;
    bodyText: string;
    finalUrl: string;
    headers: Readonly<Record<string, string>>;
    usedCredential: boolean;
    hasStoredCredential: boolean;
    redirectedCrossHost?: boolean;
    error?: string;
  }>>;
  upsertWorkflowTarget?: (
    workspaceCwd: string,
    target: Readonly<{
      label: string;
      platform?: string;
      baseUrl?: string;
      status: 'selected' | 'auth-required' | 'probed' | 'excluded';
    }>,
    options?: Readonly<{ stage?: string; note?: string; advanceOnly?: boolean }>
  ) => void;
  runBrowserProbe?: (input: WorkshopPortalProbeInput) => Promise<Readonly<Record<string, unknown>>>;
  onLocalCookieCaptured?: (host: string, cookie: CdpCapturedHostCookies) => void;
  hasLocalCookieForHost?: (host: string) => boolean;
  getLocalCookieForHost?: (host: string) => CdpCapturedHostCookies | undefined;
  previewCandidateManifest: (
    manifestPath: string,
    subject: string,
    options?: WorkshopPreviewCandidateOptions
  ) => Promise<Readonly<{
    ok: true;
    data: Readonly<{ sources: readonly unknown[]; [k: string]: unknown }>;
  } | {
    ok: false;
    error: Readonly<{ code: string; message?: string }>;
  }>>;
  layerOps: Readonly<{
    upsertPersonalLayer: (
      subject: string,
      accessEpoch: string,
      generation: string,
      spec: CustomLayerSpec
    ) => AdapterResult<unknown>;
    deletePersonalLayer: (
      subject: string,
      accessEpoch: string,
      generation: string,
      layerId: string
    ) => AdapterResult<Readonly<{ deleted: boolean }>>;
    projectSubjectLayers: (
      subject: string,
      accessEpoch: string,
      generation: string
    ) => AdapterResult<readonly ProjectedLayerView[]>;
    previewEnterpriseLayer: (
      subject: string,
      accessEpoch: string,
      generation: string,
      spec: CustomLayerSpec
    ) => ProjectedLayerView | undefined;
    notifyLayersChanged?: (subject: string) => void;
  }>;
  evolutionOps?: Readonly<{
    listFeedbackRecords?: (options?: Readonly<{ includeResolved?: boolean }>) => readonly unknown[];
    listQuarantines?: (options?: Readonly<{ includeResolved?: boolean }>) => readonly unknown[];
    listAssetHistory?: () => readonly WorkshopAssetHistoryItem[];
    hasArchivedManifest?: (digest: string) => boolean;
    recoverQuarantinedGroup?: (
      params: Readonly<{ groupKey: string; note?: string; subject?: string }>
    ) => Promise<Readonly<Record<string, unknown>>> | Readonly<Record<string, unknown>>;
  }>;
  executeNativeCommand?: (
    cmd: 'status' | 'skills' | 'standards' | 'todo' | 'layers' | 'onboarding' | 'check' | 'sync'
  ) => Promise<string>;
  assertWorkspaceAllowed?: (exec: any) => WorkshopWorkspaceGuardResult;
  defaultWorkshopCwd?: string;
  getWorkflowFacts?: (workspaceCwd: string) => WorkshopWorkflowFacts;
  onWorkflowChanged?: (
    workspaceCwd: string,
    workflow: ReconciledWorkshopWorkflowState,
    meta?: Readonly<{ action?: string }>
  ) => void;
  publishGate?: Readonly<{
    proposePublish: (input: ProposePublishInput) => Promise<ProposePublishResult>;
  }>;
  emitPublishGateProposal?: (input: Readonly<{
    subject: string;
    proposal: ProposalEnvelope<any>;
  }>) => void;
}>;

export type DshWorkshopToolDefinition = Readonly<{
  name: string;
  host: 'independent';
  description: string;
  parameters: Readonly<Record<string, unknown>>;
  output: Readonly<{
    schema: Readonly<{ type: string }>;
    render: (args: unknown, value: unknown) => readonly Readonly<{ type: 'text'; text: string }>[];
  }>;
  execute: (args?: unknown, exec?: any) => Promise<string>;
}>;

function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Readonly<Record<string, unknown>>;
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const renderStringToolOutput = (_args: unknown, value: unknown) => [
  { type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }
];

function parseHoldoutCases(rawList: unknown): readonly IndependentHoldoutCase[] | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const out = rawList
    .map(c => asRecord(c))
    .filter((c): c is Readonly<Record<string, unknown>> => Boolean(c && asNonEmptyString(c.caseId)))
    .map(c => Object.freeze({
      caseId: asNonEmptyString(c.caseId)!,
      kind: (c.kind === 'counterexample' ? 'counterexample' : 'positive') as 'positive' | 'counterexample',
      groupKey: asNonEmptyString(c.groupKey) ?? 'default',
      ...(asNonEmptyString(c.pluginId) ? { pluginId: asNonEmptyString(c.pluginId)! } : {}),
      input: c.input,
      ...(typeof c.expectedMinItems === 'number' ? { expectedMinItems: c.expectedMinItems } : {}),
      ...(typeof c.expectReject === 'boolean' ? { expectReject: c.expectReject } : {})
    }));
  return out.length > 0 ? Object.freeze(out) : undefined;
}

function extractCustomModulesSourceMap(raw: unknown): Record<string, string> {
  const rec = asRecord(raw);
  const out: Record<string, string> = {};
  if (!rec) return out;
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function collectAvailableGroupKeys(manifest: TrustedAssetPackageManifest | undefined): readonly string[] {
  if (!manifest) return Object.freeze([]);
  const keys = new Set<string>();
  for (const s of manifest.semantics) if (s.groupKey) keys.add(s.groupKey);
  for (const r of manifest.correlationRules) if (r.groupKey) keys.add(r.groupKey);
  for (const a of manifest.authorities) if (a.groupKey) keys.add(a.groupKey);
  for (const l of manifest.layers ?? []) if (l.groupKey) keys.add(l.groupKey);
  for (const m of manifest.customModules ?? []) if (m.groupKey) keys.add(m.groupKey);
  for (const f of manifest.fixtures) if (f.groupKey) keys.add(f.groupKey);
  for (const inst of manifest.topology) if (inst.sourceInstanceId) keys.add(inst.sourceInstanceId);
  return Object.freeze([...keys].sort());
}

/**
 * Builds the complete set of typed Workshop LLM tools (`worknerve_workshop_*` +
 * `worknerve_workshop_evolve`, plus optional `worknerve_enterprise_workshop`).
 */
export function createWorkshopTools(deps: WorkshopToolsDeps): readonly DshWorkshopToolDefinition[] {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const localCustomSourceByDigest = new Map<string, Readonly<Record<string, string>>>();
  const capturedCookiesByHost = new Map<string, CdpCapturedHostCookies>();

  const recordCapturedHostCookie = (host: string, cookie: CdpCapturedHostCookies): void => {
    const key = host.trim().toLowerCase();
    if (key && cookie.cookieHeader.trim()) {
      capturedCookiesByHost.set(key, cookie);
    }
    deps.onLocalCookieCaptured?.(host, cookie);
  };

  const resolveCapturedHostCookie = (host: string): CdpCapturedHostCookies | undefined => {
    const key = host.trim().toLowerCase();
    const hit = deps.getLocalCookieForHost?.(host) ?? capturedCookiesByHost.get(key);
    if (!hit || !hit.cookieHeader.trim()) return undefined;
    const expMs = Date.parse(hit.expiresAt);
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      capturedCookiesByHost.delete(key);
      return undefined;
    }
    return hit;
  };

  let activeExecutionWorkspaceCwd: string | undefined;

  const recordMetric = (tool: string, startedAt: number, ok: boolean, summary?: string) => {
    deps.recordToolMetric?.(tool, startedAt, ok, summary);
  };

  const guardToolDefinition = (def: DshWorkshopToolDefinition): DshWorkshopToolDefinition => {
    if (!deps.assertWorkspaceAllowed) return def;
    return Object.freeze({
      ...def,
      async execute(args?: unknown, exec?: any): Promise<string> {
        const startedAt = Date.now();
        const verdict = deps.assertWorkspaceAllowed!(exec);
        if (!verdict.ok) {
          recordMetric(def.name, startedAt, false, 'workspace-not-trusted');
          return JSON.stringify({
            ok: false,
            error: {
              code: 'forbidden',
              message: verdict.reason
            }
          });
        }
        const prevWorkspaceCwd = activeExecutionWorkspaceCwd;
        activeExecutionWorkspaceCwd = verdict.workspaceCwd;
        try {
          return await def.execute(args, exec);
        } finally {
          activeExecutionWorkspaceCwd = prevWorkspaceCwd;
        }
      }
    });
  };

  const executeProbe = async (input: WorkshopPortalProbeInput) => {
    // T1-01: Wire locally captured SSO cookies into headless probe calls so
    // post-SSO headless verification stays authenticated instead of bouncing to /login.
    let probeInput = input;
    if (input.headed !== true && (!input.cookies || input.cookies.length === 0)) {
      try {
        const parsed = new URL(input.url);
        const cached =
          resolveCapturedHostCookie(parsed.host) ??
          (input.loginUrl ? resolveCapturedHostCookie(new URL(input.loginUrl).host) : undefined);
        if (cached?.cookieHeader?.trim()) {
          const parsedCookies = parseCookieHeaderToCdpCookies(cached.cookieHeader, input.url);
          if (parsedCookies.length > 0) {
            probeInput = Object.freeze({ ...input, cookies: parsedCookies });
          }
        }
      } catch {
        /* ignore invalid URL before probe validation */
      }
    }
    if (deps.runBrowserProbe) {
      return deps.runBrowserProbe(probeInput);
    }
    return summarizeWorkshopPortalProbe(probeInput, {
      onLocalCookieCaptured: recordCapturedHostCookie,
      hasLocalCookieForHost: (host: string) =>
        Boolean(deps.hasLocalCookieForHost?.(host) || resolveCapturedHostCookie(host)),
      getLocalCookieForHost: resolveCapturedHostCookie
    });
  };

  const resolveActiveWorkflowCwd = (): string | undefined =>
    activeExecutionWorkspaceCwd ?? (!deps.assertWorkspaceAllowed ? deps.defaultWorkshopCwd : undefined);

  const readWorkflowFactsForCwd = (workspaceCwd: string): WorkshopWorkflowFacts => {
    if (deps.getWorkflowFacts) {
      return deps.getWorkflowFacts(workspaceCwd);
    }
    const pkg = deps.getInstalledEnterprisePackage();
    return Object.freeze({
      installedAdapter: pkg
        ? Object.freeze({
            packageId: pkg.manifest.packageId,
            packageVersion: pkg.manifest.packageVersion,
            digest: pkg.digest,
            topologyCount: pkg.manifest.topology.length
          })
        : null,
      hasManifestOnDisk: existsSync(join(workspaceCwd, 'manifest.json')),
      hasSyncedBusinessData: false,
      pendingLoginCount: 0
    });
  };

  const autoCheckpointWorkflow = (
    mutation: Omit<WorkshopWorkflowMutationInput, 'nowIso' | 'installed' | 'hasManifestOnDisk'>
  ): void => {
    const cwd = resolveActiveWorkflowCwd();
    if (!cwd || !existsSync(cwd)) return;
    try {
      const facts = readWorkflowFactsForCwd(cwd);
      const persisted = mutateWorkshopWorkflowState(cwd, {
        ...mutation,
        nowIso,
        installed: Boolean(facts.installedAdapter),
        hasManifestOnDisk: facts.hasManifestOnDisk
      });
      const reconciled = reconcileWorkshopWorkflowState(persisted, readWorkflowFactsForCwd(cwd));
      deps.onWorkflowChanged?.(cwd, reconciled, { action: mutation.action });
    } catch {
      /* auto-checkpoint is non-fatal if synthetic test workspace is read-only */
    }
  };

  const upsertTargetCheckpoint = (
    target: Readonly<{
      label: string;
      platform?: string;
      baseUrl?: string;
      status: 'selected' | 'auth-required' | 'probed' | 'excluded';
    }>,
    note: string
  ): void => {
    const cwd = resolveActiveWorkflowCwd();
    if (!cwd || !existsSync(cwd)) return;
    if (deps.upsertWorkflowTarget) {
      deps.upsertWorkflowTarget(cwd, target, { stage: 'S1_PROBE', advanceOnly: true, note });
      return;
    }
    autoCheckpointWorkflow({
      action: 'update',
      stage: 'S1_PROBE',
      advanceOnly: true,
      mergeTargets: true,
      selectedTargets: [
        {
          label: target.label,
          ...(target.platform ? { platform: target.platform } : {}),
          ...(target.baseUrl ? { baseUrl: target.baseUrl } : {}),
          status: target.status === 'auth-required' ? 'selected' : target.status
        }
      ],
      note
    });
  };

  const didBrowserProbeObserveBusinessData = (summary: Readonly<Record<string, unknown>>): boolean => {
    if (summary.ok === false) return false;
    if (summary.loginRequired === true || summary.detectedLoginForm === true || summary.authRequired === true) {
      return false;
    }
    const candOps = Array.isArray(summary.candidateOperations) ? summary.candidateOperations.length : 0;
    const l1Count =
      typeof summary.l1Probes === 'number'
        ? summary.l1Probes
        : Array.isArray(summary.l1ProbedEndpoints)
          ? summary.l1ProbedEndpoints.length
          : 0;
    const l0List = Array.isArray(summary.l0ObservedRequests) ? summary.l0ObservedRequests : [];
    const l0HasData = l0List.some(r => {
      const rec = asRecord(r);
      const st = typeof rec?.status === 'number' ? rec.status : 0;
      const keys = Array.isArray(rec?.sampleKeys) ? rec.sampleKeys.length : 0;
      return st >= 200 && st < 300 && (rec?.isQueryLike === true || keys > 0);
    });
    return candOps > 0 || l1Count > 0 || l0HasData;
  };

  // 0. `worknerve_workshop_workflow`
  const workflowDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopWorkflowTool,
    host: 'independent',
    description:
      'Read or persist zero-secret Stage A / Evolution onboarding workflow checkpoints (.worknerve/workflow.json) in the active trusted Workshop workspace, automatically reconciled against objective runtime truth (installed adapter, manifest.json on disk, synced business data). Supports action="get" | "update" | "rewind" | "reset".',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['get', 'update', 'rewind', 'reset'],
          description: 'Workflow checkpoint operation.'
        },
        stage: {
          type: 'string',
          enum: [...WORKSHOP_WORKFLOW_STAGE_ORDER],
          description: 'Target stage for update or explicit target stage for rewind.'
        },
        selectedTargets: {
          type: 'array',
          description: 'Zero-secret selected/probed/excluded platform targets (URL credentials stripped automatically).',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              platform: { type: 'string' },
              baseUrl: { type: 'string' },
              status: { type: 'string', enum: ['selected', 'auth-required', 'probed', 'excluded'] }
            },
            required: ['label'],
            additionalProperties: false
          }
        },
        excludedTargets: {
          type: 'array',
          items: { type: 'string' },
          description: 'Platform labels explicitly excluded by the user.'
        },
        candidateManifestPath: {
          type: 'string',
          description: 'Optional candidate manifest.json path.'
        },
        lastDryRunSummary: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            requirementCount: { type: 'number' },
            taskCount: { type: 'number' },
            documentCount: { type: 'number' },
            checkedAt: { type: 'string' }
          },
          required: ['ok'],
          additionalProperties: false
        },
        nextChoices: {
          type: 'array',
          description: '2-4 concise numbered outcome-driven choices (<= 36 chars label; Option 1 recommended).',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              prompt: { type: 'string' },
              recommended: { type: 'boolean' }
            },
            required: ['label', 'prompt'],
            additionalProperties: false
          }
        },
        note: {
          type: 'string',
          description: 'Concise zero-secret checkpoint history note.'
        }
      },
      required: ['action'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const action = asNonEmptyString(rec?.action);
      if (!action || !['get', 'update', 'rewind', 'reset'].includes(action)) {
        recordMetric(workshopWorkflowTool, startedAt, false, 'invalid action');
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-data', message: 'action must be one of: get, update, rewind, reset' }
        });
      }
      const cwd = resolveActiveWorkflowCwd();
      if (!cwd || !existsSync(cwd)) {
        recordMetric(workshopWorkflowTool, startedAt, false, 'missing trusted workspace cwd');
        return JSON.stringify({
          ok: false,
          error: { code: 'forbidden', message: 'Active trusted WorkNerve Adapter Workshop workspace CWD is required' }
        });
      }

      try {
        if (action === 'get') {
          const persisted = readWorkshopWorkflowState(cwd);
          const reconciled = reconcileWorkshopWorkflowState(persisted, readWorkflowFactsForCwd(cwd));
          recordMetric(workshopWorkflowTool, startedAt, true, `get ${reconciled.stage}`);
          return JSON.stringify({
            ok: true,
            action: 'get',
            workspaceCwd: cwd,
            persistedExists: Boolean(persisted),
            workflow: reconciled
          });
        }

        const requestedStage =
          rec?.stage !== undefined
            ? (isValidWorkshopWorkflowStage(rec.stage) ? rec.stage : undefined)
            : undefined;
        if (rec?.stage !== undefined && !requestedStage) {
          recordMetric(workshopWorkflowTool, startedAt, false, 'invalid stage');
          return JSON.stringify({
            ok: false,
            error: { code: 'invalid-data', message: `Invalid workflow stage: ${String(rec.stage)}` }
          });
        }

        const factsBefore = readWorkflowFactsForCwd(cwd);
        const rawTargets: WorkshopWorkflowTarget[] | undefined = Array.isArray(rec?.selectedTargets)
          ? rec.selectedTargets
              .map(t => asRecord(t))
              .filter((t): t is Readonly<Record<string, unknown>> => Boolean(t && asNonEmptyString(t.label)))
              .map(t => ({
                label: asNonEmptyString(t.label)!,
                ...(asNonEmptyString(t.platform) ? { platform: asNonEmptyString(t.platform)! } : {}),
                ...(sanitizeWorkflowBaseUrl(t.baseUrl) ? { baseUrl: sanitizeWorkflowBaseUrl(t.baseUrl)! } : {}),
                status: (t.status === 'probed' || t.status === 'excluded' ? t.status : 'selected') as WorkshopWorkflowTarget['status']
              }))
          : undefined;

        const rawExcluded: string[] | undefined = Array.isArray(rec?.excludedTargets)
          ? rec.excludedTargets.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          : undefined;

        const rawDryRunRecord = asRecord(rec?.lastDryRunSummary);
        const rawDryRun: WorkshopWorkflowDryRunSummary | undefined =
          rawDryRunRecord && typeof rawDryRunRecord.ok === 'boolean'
            ? {
                ok: rawDryRunRecord.ok,
                requirementCount: typeof rawDryRunRecord.requirementCount === 'number' ? rawDryRunRecord.requirementCount : 0,
                taskCount: typeof rawDryRunRecord.taskCount === 'number' ? rawDryRunRecord.taskCount : 0,
                documentCount: typeof rawDryRunRecord.documentCount === 'number' ? rawDryRunRecord.documentCount : 0,
                checkedAt: asNonEmptyString(rawDryRunRecord.checkedAt) ?? nowIso()
              }
            : undefined;

        const rawChoices: WorkshopWorkflowChoice[] | undefined = Array.isArray(rec?.nextChoices)
          ? rec.nextChoices
              .map((c, idx) => {
                const cr = asRecord(c);
                const label = asNonEmptyString(cr?.label);
                const prompt = asNonEmptyString(cr?.prompt);
                if (!label || !prompt) return undefined;
                return {
                  id: asNonEmptyString(cr?.id) ?? `choice-${idx + 1}`,
                  label,
                  prompt,
                  ...(cr?.recommended === true ? { recommended: true } : {})
                };
              })
              .filter((c): c is WorkshopWorkflowChoice => Boolean(c))
          : undefined;

        const persisted = mutateWorkshopWorkflowState(cwd, {
          action: action as 'update' | 'rewind' | 'reset',
          ...(requestedStage ? { stage: requestedStage } : {}),
          ...(rawTargets !== undefined ? { selectedTargets: rawTargets } : {}),
          ...(rawExcluded !== undefined ? { excludedTargets: rawExcluded } : {}),
          ...(asNonEmptyString(rec?.candidateManifestPath)
            ? { candidateManifestPath: asNonEmptyString(rec?.candidateManifestPath)! }
            : {}),
          ...(rawDryRun ? { lastDryRunSummary: rawDryRun } : {}),
          ...(rawChoices ? { nextChoices: rawChoices } : {}),
          ...(asNonEmptyString(rec?.note) ? { note: asNonEmptyString(rec?.note)! } : {}),
          nowIso,
          installed: Boolean(factsBefore.installedAdapter),
          hasManifestOnDisk: factsBefore.hasManifestOnDisk
        });

        const reconciled = reconcileWorkshopWorkflowState(persisted, readWorkflowFactsForCwd(cwd));
        deps.onWorkflowChanged?.(cwd, reconciled, { action });
        recordMetric(workshopWorkflowTool, startedAt, true, `${action} -> ${reconciled.stage}`);
        return JSON.stringify({
          ok: true,
          action,
          workspaceCwd: cwd,
          workflow: reconciled
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        recordMetric(workshopWorkflowTool, startedAt, false, msg.slice(0, 120));
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-data', message: msg }
        });
      }
    }
  });

  // 1. `worknerve_workshop_discover`
  const discoverDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopDiscoverTool,
    host: 'independent',
    description:
      'Discover available WorkNerve Adapter SDK plugins, starterBaseTemplate (ready-to-customize 6-layer skeleton), exact allowedOperations, scopeConfig keys (including declarative portal & L2 custom operations), correlationRule/semantic/standard enums, calendarRoles, and bundled skills in one compact call. Call this FIRST before assembling or evolving an enterprise adapter.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute() {
      const startedAt = Date.now();
      const registeredPlugins = deps.getPlugins();
      const plugins = registeredPlugins.map(p => ({
        pluginId: p.manifest.pluginId,
        pluginVersion: p.manifest.pluginVersion,
        supportedAuthModes: p.manifest.supportedAuthModes,
        allowedOperations: p.manifest.operations.map(o => o.key),
        capabilities: p.manifest.capabilities.map(c => c.key)
      }));
      const payload = {
        sdkVersion: ADAPTER_SDK_VERSION,
        protocolVersion: '1.0.0-rc.2',
        assumeNothing: true,
        guidance:
          '不要向用户预设或罗列要接入哪些业务平台；直接询问用户第一个想接入的数据源网址，对标准开源平台默认采用地址零凭据直连组装，仅在需要实时采样或自定义业务门户时再按单步交互引导认证。',
        starterBaseTemplate: BASE_ENTERPRISE_ADAPTER_TEMPLATE,
        currentInstalledAdapter: deps.getInstalledAdapterDetails(),
        internalSupportedPlugins: plugins,
        plugins,
        sdkEnums: {
          entityKinds: WORKSHOP_ENTITY_KIND_ENUM,
          semanticKinds: WORKSHOP_SEMANTIC_KIND_ENUM,
          standardCategories: WORKSHOP_STANDARD_CATEGORY_ENUM,
          identityRoles: WORKSHOP_IDENTITY_ROLE_ENUM,
          consumptionSurfaces: WORKSHOP_CONSUMPTION_SURFACE_ENUM
        },
        customPortalConvention: {
          pluginIdPattern: 'enterprise.<tenant>.portal',
          pluginVersion: '1.0.0',
          supportedAuthModes: ['browser-session', 'token', 'public'],
          allowedOperations: ['portal.req.query', 'portal.todo.list'],
          declarativeScopeConfig: {
            baseUrl: 'https://portal.corp.internal',
            reqEndpoint: {
              method: 'POST',
              path: '/pms/v2/story/search',
              itemsPath: 'data.records',
              fieldMap: { id: 'id', displayId: 'storyCode', title: 'storyName', status: 'stateId', plannedDate: 'releaseDay', owner: 'ownerName' },
              statusMap: { '30': { phase: 'testing', completion: 'not-complete' }, '90': { phase: 'released', completion: 'complete' } }
            },
            todoEndpoint: {
              method: 'POST',
              path: '/pms/v2/todo/list',
              itemsPath: 'data.records',
              fieldMap: { id: 'id', displayId: 'taskCode', title: 'title', taskType: 'category', requirementRef: 'storyCode', status: 'stateId' }
            },
            operations: {
              'custom.op.read': { method: 'POST', path: '/api/custom/query' }
            }
          }
        },
        scopeConfigHints: {
          'public.gitlab': {
            baseUrl: 'https://gitlab.corp.internal',
            tokenHeader: 'private-token',
            note: 'Demand-Driven by default (active requirement/task ID MR search + my MRs + local workspace/System anchors); projects/groups are strictly OPTIONAL narrowing filters, NEVER required.'
          },
          'public.jenkins': {
            baseUrl: 'https://jenkins.corp.internal',
            environment: 'sit',
            tokenHeader: 'basic',
            note: 'Auto-discovers jobs by default; jobs is strictly an OPTIONAL narrowing filter, NEVER required.'
          },
          'public.confluence': { spaceKey: '<optional-space-key>', limit: 10, baseUrl: 'https://wiki.corp.internal/confluence' },
          'public.mattermost': { channelId: '<channel-id>', perPage: 20, baseUrl: 'https://mm.corp.internal' },
          'public.github': { repo: '<owner/repo>', perPage: 10 },
          'public.ical': {
            baseUrl: 'https://cal.corp.internal',
            path: '/enterprise-freeze.ics',
            calendarRole: 'public-statutory | enterprise-freeze | enterprise-workday | enterprise-release',
            from: 'YYYY-MM-DD',
            through: 'YYYY-MM-DD',
            businessTimeZone: 'Asia/Shanghai'
          }
        },
        bundledSkills: deps.getBundledSkillNames()
      };
      autoCheckpointWorkflow({
        action: 'update',
        stage: 'S0_DISCOVER',
        advanceOnly: true,
        note: `Discovered ${plugins.length} SDK plugins`
      });
      recordMetric(workshopDiscoverTool, startedAt, true, `${plugins.length} plugins`);
      return JSON.stringify(payload);
    }
  });

  const defaultAuthModeForPlatform = (platform: string): 'token' | 'basic' | 'bearer' => {
    if (platform === 'jenkins') return 'basic';
    if (platform === 'github' || platform === 'mattermost' || platform === 'jira') return 'bearer';
    return 'token';
  };

  const defaultPlaceholderForPlatform = (platform: string, authMode: string): string => {
    if (platform === 'gitlab') return 'GitLab 只读 PAT（glpat-...，需 read_api 权限）';
    if (platform === 'jenkins' || authMode === 'basic') return '格式：用户名:API Token（仅需只读权限）';
    if (platform === 'github') return 'GitHub 只读 PAT（ghp_... / github_pat_...）';
    if (platform === 'jira') return 'Jira 只读 API Token 或 邮箱:Token';
    if (platform === 'confluence') return 'Confluence 只读 API Token 或 用户名:Token';
    if (platform === 'mattermost') return 'Mattermost 只读 Personal Access Token';
    return '请输入业务平台只读 Access Token（仅存本机隔离凭据库）';
  };

  const normalizeOriginHostArg = (raw: string | undefined): string | undefined => {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    if (!trimmed || /\s/.test(trimmed)) return undefined;
    try {
      const u = /^https?:\/\//i.test(trimmed) ? new URL(trimmed) : new URL(`https://${trimmed}`);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
      return u.host.toLowerCase();
    } catch {
      return undefined;
    }
  };

  const parseIcalSummary = (icsText: string) => {
    const lines = icsText.replace(/\r\n[ \t]/g, '').split(/\r?\n/);
    const sampleEvents: Array<Readonly<{ summary: string; dtstart?: string; dtend?: string }>> = [];
    let eventCount = 0;
    let inEvent = false;
    let summary = '';
    let dtstart: string | undefined;
    let dtend: string | undefined;
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === 'BEGIN:VEVENT') {
        inEvent = true;
        eventCount += 1;
        summary = '';
        dtstart = undefined;
        dtend = undefined;
      } else if (trimmed === 'END:VEVENT' && inEvent) {
        inEvent = false;
        if (sampleEvents.length < 15) {
          sampleEvents.push(Object.freeze({
            summary: summary || '(untitled event)',
            ...(dtstart ? { dtstart } : {}),
            ...(dtend ? { dtend } : {})
          }));
        }
      } else if (inEvent) {
        if (trimmed.startsWith('SUMMARY')) {
          const idx = trimmed.indexOf(':');
          if (idx > 0) summary = trimmed.slice(idx + 1).trim().slice(0, 120);
        } else if (trimmed.startsWith('DTSTART')) {
          const idx = trimmed.indexOf(':');
          if (idx > 0) dtstart = trimmed.slice(idx + 1).trim().slice(0, 40);
        } else if (trimmed.startsWith('DTEND')) {
          const idx = trimmed.indexOf(':');
          if (idx > 0) dtend = trimmed.slice(idx + 1).trim().slice(0, 40);
        }
      }
    }
    return Object.freeze({ eventCount, sampleEvents: Object.freeze(sampleEvents) });
  };

  const tryParseJson = (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  };

  const fallbackReadOnlyGet = async (
    url: string,
    timeoutMs = 6_000
  ): Promise<Readonly<{
    ok: boolean;
    status: number;
    contentType: string;
    bodyText: string;
    finalUrl: string;
    headers: Readonly<Record<string, string>>;
    usedCredential: boolean;
    hasStoredCredential: boolean;
    redirectedCrossHost?: boolean;
    error?: string;
  }>> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(6_000, timeoutMs));
    if (typeof timer.unref === 'function') timer.unref();
    try {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal });
      const headers: Record<string, string> = {};
      for (const h of [
        'content-type',
        'x-jenkins',
        'x-hudson',
        'x-jenkins-session',
        'x-gitlab-meta',
        'x-gitlab-feature-category',
        'gitlab-lb',
        'x-github-request-id',
        'x-github-enterprise-version',
        'x-atlassian-token',
        'x-seraph-loginreason',
        'x-ausername',
        'x-confluence-request-time',
        'x-version-id',
        'www-authenticate',
        'set-cookie',
        'server',
        'location'
      ]) {
        const val = res.headers.get(h);
        if (val) headers[h] = val.slice(0, 200);
      }
      const bodyText = (await res.text().catch(() => '')).slice(0, 128 * 1024);
      return Object.freeze({
        ok: res.ok,
        status: res.status,
        contentType: headers['content-type'] ?? '',
        bodyText,
        finalUrl: sanitizeWorkflowBaseUrl(url) ?? url,
        headers: Object.freeze(headers),
        usedCredential: false,
        hasStoredCredential: false
      });
    } catch (err) {
      return Object.freeze({
        ok: false,
        status: 0,
        contentType: '',
        bodyText: '',
        finalUrl: sanitizeWorkflowBaseUrl(url) ?? url,
        headers: Object.freeze({}),
        usedCredential: false,
        hasStoredCredential: false,
        error: err instanceof Error ? err.message : String(err)
      });
    } finally {
      clearTimeout(timer);
    }
  };

  // 1b. `worknerve_workshop_request_probe_credential`
  const requestProbeCredentialDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopRequestProbeCredentialTool,
    host: 'independent',
    description:
      'Immediately open a native zero-echo schema-driven credential card in the DSH Native Dock during Stage A probing (even before any Adapter is installed) when a platform URL returns 401/403 or requires custom multi-field auth. Declare dynamic `fields` matching the actual platform login shape (e.g. tenant+username+password, appKey+appSecret+tokenUrl, or headerName+headerValue). Credentials stay strictly in host memory/SQLite and NEVER enter chat or LLM context.',
    parameters: {
      type: 'object',
      properties: {
        originHost: { type: 'string', description: 'Target platform host[:port] or URL (e.g. gitlab.corp.internal or 127.0.0.1:8080).' },
        label: { type: 'string', description: 'Human-readable platform name shown on the credential card.' },
        platformHint: {
          type: 'string',
          enum: ['gitlab', 'jenkins', 'github', 'jira', 'confluence', 'mattermost', 'ical', 'portal', 'unknown'],
          description: 'Detected or hinted business platform / data source type.'
        },
        authMode: {
          type: 'string',
          enum: ['token', 'basic', 'bearer', 'browser-session', 'custom-header', 'username-password', 'multi-field', 'form', 'otp', 'qr'],
          description:
            'Suggested auth archetype fallback (defaults to basic for Jenkins, bearer for GitHub/Jira/Mattermost, token otherwise). Supports in-place Dock form, otp, qr, and custom multi-field credentials.'
        },
        placeholder: { type: 'string', description: 'Optional single-field masked input placeholder text.' },
        reason: { type: 'string', description: 'Short plain-language reason shown to the user on the credential card.' },
        fields: {
          type: 'array',
          description:
            'Context-driven dynamic credential fields matching the actual login shape of the target platform (1, 2, 3, or more fields, e.g. domain/tenant + username + password, appKey + appSecret + tokenUrl, or custom headerName + headerValue).',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'Field identifier (e.g. "tenant", "username", "password", "appKey", "appSecret", "headerName", "headerValue").' },
              label: { type: 'string', description: 'Concise human-readable field label.' },
              kind: {
                type: 'string',
                enum: ['text', 'secret', 'url'],
                description: 'Input kind ("secret" for masked password/token/secret inputs, "text" or "url" for non-secret inputs).'
              },
              placeholder: { type: 'string', description: 'Optional input placeholder.' },
              required: { type: 'boolean', description: 'Whether this field is required (defaults to true).' },
              defaultValue: {
                type: 'string',
                description: 'Optional non-secret default value (e.g. headerName "X-API-Key" or default tenant code). NEVER pass secrets!'
              }
            },
            required: ['key', 'label'],
            additionalProperties: false
          }
        },
        allowBrowserFallback: {
          type: 'boolean',
          description: 'Set true when the platform also supports 1-click controlled [WorkNerve Agent] browser SSO login.'
        },
        browserLoginUrl: {
          type: 'string',
          description: 'Optional SSO login URL used when the user triggers controlled browser login.'
        }
      },
      required: ['originHost'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const rawHost = asNonEmptyString(rec?.originHost);
      const originHost = normalizeOriginHostArg(rawHost);
      if (!originHost) {
        recordMetric(workshopRequestProbeCredentialTool, startedAt, false, 'invalid originHost');
        return JSON.stringify({ ok: false, error: 'Valid originHost (host[:port] or http(s) URL) is required' });
      }
      const platformHint = asNonEmptyString(rec?.platformHint) ?? 'unknown';
      const rawAuth = asNonEmptyString(rec?.authMode);
      const rawFieldsList = Array.isArray(rec?.fields)
        ? rec.fields
            .map(item => {
              const fr = asRecord(item);
              const key = asNonEmptyString(fr?.key) ?? asNonEmptyString(fr?.name);
              const fldLabel = asNonEmptyString(fr?.label);
              if (!key || !fldLabel) return undefined;
              const rawKind = asNonEmptyString(fr?.kind) ?? asNonEmptyString(fr?.type);
              const kind: 'text' | 'secret' | 'url' | undefined =
                rawKind === 'secret' || rawKind === 'password'
                  ? 'secret'
                  : rawKind === 'url'
                    ? 'url'
                    : rawKind === 'text'
                      ? 'text'
                      : undefined;
              const fldPlaceholder = asNonEmptyString(fr?.placeholder);
              const rawDef = asNonEmptyString(fr?.defaultValue);
              const safeDef =
                rawDef &&
                kind !== 'secret' &&
                !/password|passwd|pwd|secret|token|cookie|pat|apikey|api[_-]?key|credential|headervalue/i.test(key) &&
                !/密码|密钥|口令|凭据/i.test(fldLabel) &&
                !findForbiddenSecretPath(rawDef)
                  ? rawDef.slice(0, 160)
                  : undefined;
              return Object.freeze({
                key: key.slice(0, 48),
                label: fldLabel.slice(0, 48),
                ...(kind ? { kind } : {}),
                ...(fldPlaceholder ? { placeholder: fldPlaceholder.slice(0, 120) } : {}),
                ...(typeof fr?.required === 'boolean' ? { required: fr.required } : {}),
                ...(safeDef ? { defaultValue: safeDef } : {})
              });
            })
            .filter((x): x is NonNullable<typeof x> => Boolean(x))
            .slice(0, 8)
        : [];
      const authMode: 'token' | 'basic' | 'bearer' | 'browser-session' | 'custom-header' | 'username-password' | 'multi-field' | 'form' | 'otp' | 'qr' =
        rawAuth === 'basic' ||
        rawAuth === 'bearer' ||
        rawAuth === 'token' ||
        rawAuth === 'browser-session' ||
        rawAuth === 'custom-header' ||
        rawAuth === 'username-password' ||
        rawAuth === 'multi-field' ||
        rawAuth === 'form' ||
        rawAuth === 'otp' ||
        rawAuth === 'qr'
          ? rawAuth
          : rawFieldsList.length >= 3
            ? 'multi-field'
            : defaultAuthModeForPlatform(platformHint);
      const label = asNonEmptyString(rec?.label) ?? originHost;
      const placeholder = asNonEmptyString(rec?.placeholder) ?? defaultPlaceholderForPlatform(platformHint, authMode);
      const reason =
        asNonEmptyString(rec?.reason) ??
        `需要只读凭据以自动发现 ${label} 可访问的项目、任务或空间（凭据仅存本机，不进入聊天记录）`;
      const allowBrowserFallback = rec?.allowBrowserFallback === true;
      const browserLoginUrl = sanitizeWorkflowBaseUrl(rec?.browserLoginUrl);
      const promptId = `cand-cred-${globalThis.crypto.randomUUID()}`;
      const emitted = deps.emitCredentialPrompt
        ? deps.emitCredentialPrompt({
            isCandidateProbe: true,
            promptId,
            sourceInstanceId: `candidate:${originHost}`,
            originHost,
            label,
            authMode,
            platformHint,
            placeholder,
            reason,
            ...(rawFieldsList.length > 0 ? { fields: Object.freeze(rawFieldsList) } : {}),
            ...(allowBrowserFallback ? { allowBrowserFallback: true } : {}),
            ...(browserLoginUrl ? { browserLoginUrl } : {})
          })
        : Object.freeze({ promptId, originHost });

      upsertTargetCheckpoint(
        {
          label,
          ...(platformHint !== 'unknown' ? { platform: platformHint } : {}),
          ...(rawHost && /^https?:\/\//i.test(rawHost) && sanitizeWorkflowBaseUrl(rawHost)
            ? { baseUrl: sanitizeWorkflowBaseUrl(rawHost)! }
            : { baseUrl: `https://${originHost}` }),
          status: 'auth-required'
        },
        `Requested masked probe credential for ${originHost}`
      );
      recordMetric(workshopRequestProbeCredentialTool, startedAt, true, `${platformHint}:${originHost}`);
      return JSON.stringify({
        ok: true,
        status: 'awaiting-user-credential',
        promptId: emitted.promptId,
        originHost: emitted.originHost,
        nextStepNote:
          '已在界面弹出安全掩码凭据卡，请等待用户输入；严禁让用户在聊天里粘贴 Token 或去终端设环境变量。'
      });
    }
  });

  // 1c. `worknerve_workshop_probe_source`
  const probeSourceDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopProbeSourceTool,
    host: 'independent',
    description:
      'Unified strict GET read-only business platform / data source prober (6s timeout, zero-echo). Uses real HTTP protocol fingerprinting first (never guesses GitLab on bare 401), preserves subpaths (e.g. /gitlab vs /jenkins), enables zero-credential Stage A assembly for known OSS platforms unless live sampling is requested, and reports actionable CA/proxy diagnostics on network failures.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target business platform / data source URL (http:// or https://, subpath preserved).' },
        platformHint: {
          type: 'string',
          enum: ['auto', 'gitlab', 'jenkins', 'github', 'jira', 'confluence', 'mattermost', 'ical', 'portal'],
          description: 'Optional data source hint (defaults to auto).'
        },
        label: { type: 'string', description: 'Optional human-readable data source label.' },
        requestLiveSampling: {
          type: 'boolean',
          description:
            'Set true ONLY when the user explicitly requests live API sampling at Stage A. Standard OSS platforms default to address-only zero-cred Stage A assembly (skipStageACredential: true).'
        },
        sampleQueries: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional known requirement/task IDs (e.g. ["REQ-501", "TODO-801"]) from an already-probed portal to verify Demand-Driven GitLab MR search.'
        },
        projectPaths: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional explicit GitLab project paths (e.g. ["group/repo"]) to additionally sample repository branches and merge requests.'
        }
      },
      required: ['url'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const rawUrl = asNonEmptyString(rec?.url);
      if (!rawUrl) {
        recordMetric(workshopProbeSourceTool, startedAt, false, 'missing url');
        return JSON.stringify({ ok: false, error: 'url is required' });
      }
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Invalid protocol');
      } catch {
        recordMetric(workshopProbeSourceTool, startedAt, false, 'invalid url');
        return JSON.stringify({ ok: false, error: 'url must be a valid http:// or https:// URL' });
      }

      const origin = parsed.origin;
      const originHost = parsed.host.toLowerCase();
      const basePath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
      const originKey = normalizeSourceOriginKey(parsed.toString()) ?? `${origin}${basePath}`;
      const baseUrl = `${origin}${basePath}`;
      const sanitizedUrl = sanitizeWorkflowBaseUrl(parsed.toString()) ?? baseUrl;
      const label = asNonEmptyString(rec?.label) ?? originHost;
      const rawHint = asNonEmptyString(rec?.platformHint) ?? 'auto';
      const requestLiveSampling = rec?.requestLiveSampling === true;
      const hasStoredCred =
        (deps.hasCandidateProbeCredential?.(originKey) ?? false) ||
        (deps.hasCandidateProbeCredential?.(originHost) ?? false);
      const KNOWN_OSS_STAGE_A_PLATFORMS = new Set(['gitlab', 'jenkins', 'github', 'jira', 'confluence', 'ical']);
      const sampleQueries = Array.isArray(rec?.sampleQueries)
        ? [...new Set(rec.sampleQueries.map(q => asNonEmptyString(q)).filter((q): q is string => Boolean(q)))].slice(0, 5)
        : [];
      const projectPaths = Array.isArray(rec?.projectPaths)
        ? [...new Set(rec.projectPaths.map(p => asNonEmptyString(p)).filter((p): p is string => Boolean(p)))].slice(0, 5)
        : [];

      const SECRET_PARAM_NAME_RE =
        /token|secret|password|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|cred|auth|cookie|bearer|cert|pem|signature|sig/i;
      const SECRET_VALUE_RE =
        /\b(?:glpat|ghp|gho|ghu|ghs|ghr)-[A-Za-z0-9_-]{8,}|\bBearer\s+[A-Za-z0-9._~+/=-]{8,}|[a-z]+:\/\/[^/\s:@]+:[^/\s@]+@|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i;

      const extractProjectPathFromMr = (mr: Readonly<Record<string, unknown>>, fallbackPath = ''): string => {
        const direct = asNonEmptyString(mr.path_with_namespace) ?? asNonEmptyString(mr.project_path);
        if (direct) return direct;
        const refs = asRecord(mr.references);
        const fullRef = asNonEmptyString(refs?.full);
        if (fullRef && fullRef.includes('!')) {
          const beforeBang = fullRef.split('!')[0]?.trim();
          if (beforeBang) return beforeBang;
        }
        const webUrl = asNonEmptyString(mr.web_url);
        if (webUrl) {
          try {
            const u = new URL(webUrl);
            const clean = u.pathname.replace(/^\/+/, '');
            const idx = clean.indexOf('/-/merge_requests/');
            if (idx > 0) return clean.slice(0, idx);
            const legacyIdx = clean.indexOf('/merge_requests/');
            if (legacyIdx > 0) return clean.slice(0, legacyIdx);
          } catch {
            /* ignore malformed web_url */
          }
        }
        return fallbackPath;
      };

      const sanitizeGitLabMr = (
        raw: unknown,
        options?: Readonly<{ fallbackProjectPath?: string; matchedQuery?: string }>
      ) => {
        const m = asRecord(raw);
        if (!m) return undefined;
        const iid = typeof m.iid === 'number' ? m.iid : (typeof m.id === 'number' ? m.id : undefined);
        const rawTitle = asNonEmptyString(m.title) ?? '';
        const title = SECRET_VALUE_RE.test(rawTitle) ? '[REDACTED]' : rawTitle.slice(0, 160);
        const sourceBranch = asNonEmptyString(m.source_branch) ?? '';
        const state = asNonEmptyString(m.state) ?? 'unknown';
        const projectPath = extractProjectPathFromMr(m, options?.fallbackProjectPath ?? '');
        if (iid === undefined && !title && !sourceBranch) return undefined;
        return Object.freeze({
          ...(iid !== undefined ? { iid } : {}),
          title,
          sourceBranch,
          state,
          projectPath,
          ...(options?.matchedQuery ? { matchedQuery: options.matchedQuery } : {})
        });
      };

      const sanitizeJenkinsParameter = (raw: unknown) => {
        const p = asRecord(raw);
        const name = asNonEmptyString(p?.name);
        if (!name) return undefined;
        const rawVal = p?.value;
        const valStr = rawVal === null || rawVal === undefined ? '' : String(rawVal);
        const isSecret = SECRET_PARAM_NAME_RE.test(name) || SECRET_VALUE_RE.test(valStr);
        return Object.freeze({
          name,
          value: isSecret ? '[REDACTED]' : valStr.slice(0, 80),
          ...(isSecret ? { redacted: true } : {})
        });
      };

      const doGet = (targetUrl: string, hint: string) =>
        deps.fetchCandidateSourceGet
          ? deps.fetchCandidateSourceGet({ url: targetUrl, platformHint: hint, useStoredCredential: true, timeoutMs: 6_000 })
          : fallbackReadOnlyGet(targetUrl, 6_000);

      const inferFromUrl = (): string => {
        if (rawHint !== 'auto') return rawHint;
        const lower = `${originHost}${basePath}`.toLowerCase();
        if (lower.endsWith('.ics') || /\/(?:ical|calendar)[^/]*\.ics$/.test(lower)) return 'ical';
        if (/(?:^|[./-])gitlab(?:[./-]|$)/.test(lower)) return 'gitlab';
        if (/(?:^|[./-])jenkins(?:[./-]|$)/.test(lower)) return 'jenkins';
        if (parsed.hostname.toLowerCase() === 'github.com' || parsed.hostname.toLowerCase() === 'api.github.com' || /(?:^|[./-])github(?:[./-]|$)/.test(lower)) return 'github';
        if (/(?:^|[./-])jira(?:[./-]|$)/.test(lower)) return 'jira';
        if (/(?:^|[./-])confluence(?:[./-]|$)/.test(lower) || lower.includes('/wiki')) return 'confluence';
        if (/(?:^|[./-])mattermost(?:[./-]|$)/.test(lower)) return 'mattermost';
        return 'auto';
      };

      const returnZeroCredOssReady = (
        platform: string,
        fingerprint?: ReturnType<typeof fingerprintHttpPlatform>,
        httpStatus?: number
      ) => {
        upsertTargetCheckpoint(
          { label, platform, baseUrl, status: 'probed' },
          `Identified standard OSS ${platform} at ${originKey} (Stage A zero-cred address-only ready)`
        );
        recordMetric(workshopProbeSourceTool, startedAt, true, `oss-zero-cred:${platform}:${originKey}`);
        return JSON.stringify({
          ok: true,
          authenticated: false,
          knownOss: true,
          skipStageACredential: true,
          stageACredentialSkipped: true,
          originHost,
          originKey,
          baseUrl,
          detectedPlatform: platform,
          suggestedAuthMode: defaultAuthModeForPlatform(platform),
          ...(httpStatus !== undefined ? { httpStatus } : {}),
          ...(fingerprint?.version ? { serverVersion: fingerprint.version } : {}),
          ...(fingerprint?.evidence ? { evidence: fingerprint.evidence } : {}),
          nextAction:
            '已识别为标准开源业务平台，Stage A 可直接凭地址生成零凭据连接包，无需现在输入 Token 或密码（每位成员安装后按需登录即可）。如需立刻做实时样本采集，可指定 requestLiveSampling=true。'
        });
      };

      const returnAuthRequired = (
        platform: string,
        httpStatus: number,
        usedCred: boolean,
        fingerprint?: ReturnType<typeof fingerprintHttpPlatform>
      ) => {
        const detectedPlatform = platform === 'auto' ? 'custom-portal' : platform;
        if (KNOWN_OSS_STAGE_A_PLATFORMS.has(detectedPlatform) && !requestLiveSampling && !hasStoredCred && !usedCred) {
          return returnZeroCredOssReady(detectedPlatform, fingerprint, httpStatus);
        }
        const suggestedAuthMode =
          fingerprint?.authScheme === 'basic'
            ? 'basic'
            : fingerprint?.authScheme === 'bearer'
              ? 'bearer'
              : defaultAuthModeForPlatform(detectedPlatform);
        upsertTargetCheckpoint(
          {
            label,
            ...(detectedPlatform !== 'unknown' ? { platform: detectedPlatform } : {}),
            baseUrl: sanitizedUrl,
            status: 'auth-required'
          },
          `Probe ${originKey} (${detectedPlatform}) returned HTTP ${httpStatus}; auth required`
        );
        recordMetric(workshopProbeSourceTool, startedAt, false, `${detectedPlatform}:${originKey} HTTP ${httpStatus}`);
        return JSON.stringify({
          ok: false,
          authRequired: true,
          originHost,
          originKey,
          baseUrl,
          detectedPlatform,
          knownOss: fingerprint?.knownOss ?? KNOWN_OSS_STAGE_A_PLATFORMS.has(detectedPlatform),
          skipStageACredential: fingerprint?.skipStageACredential ?? false,
          suggestedAuthMode,
          httpStatus,
          ...(fingerprint?.evidence ? { evidence: fingerprint.evidence } : {}),
          ...(usedCred ? { credentialRejected: true } : {}),
          nextAction:
            '请调用 worknerve_workshop_request_probe_credential 为用户弹出原位掩码凭据卡（单步仅发起一次人机交互），不要让用户在聊天中粘贴密钥或去终端设置环境变量。'
        });
      };

      let detected = inferFromUrl();
      let rootRes: Awaited<ReturnType<typeof doGet>> | undefined;
      let rootFingerprint: ReturnType<typeof fingerprintHttpPlatform> | undefined;

      // R2-13: For explicit/URL-matched known OSS platforms when user did NOT request live
      // sampling and no credential is stored yet, probe root headers safely without forcing
      // Stage A credentials (and NEVER guess GitLab on bare 401!).
      rootRes = await doGet(parsed.toString(), detected);
      if (rootRes.status === 0 && rootRes.error) {
        const diagnostics = classifyNetworkDiagnostics(rootRes.error, parsed.toString());
        recordMetric(workshopProbeSourceTool, startedAt, false, `unreachable ${originKey} (${diagnostics.kind})`);
        return JSON.stringify({
          ok: false,
          unreachable: true,
          originHost,
          originKey,
          baseUrl,
          error: rootRes.error,
          networkDiagnostics: diagnostics
        });
      }
      rootFingerprint = fingerprintHttpPlatform({
        url: parsed.toString(),
        status: rootRes.status,
        headers: rootRes.headers,
        bodySnippet: rootRes.bodyText
      });
      // HTTP protocol fingerprint overrides bare URL heuristics when high/medium confidence matches!
      if (rootFingerprint.platform !== 'custom-portal') {
        detected = rootFingerprint.platform;
      }

      if (
        KNOWN_OSS_STAGE_A_PLATFORMS.has(detected) &&
        detected !== 'ical' &&
        !requestLiveSampling &&
        !hasStoredCred
      ) {
        return returnZeroCredOssReady(detected, rootFingerprint, rootRes.status);
      }

      const probePlatform = async (platform: string): Promise<string | undefined> => {
        if (platform === 'ical') {
          const res = rootRes ?? (await doGet(parsed.toString(), 'ical'));
          if (res.status === 401 || res.status === 403) return returnAuthRequired('ical', res.status, res.usedCredential);
          if (res.ok && (res.contentType.toLowerCase().includes('text/calendar') || res.bodyText.includes('BEGIN:VCALENDAR'))) {
            const summary = parseIcalSummary(res.bodyText);
            upsertTargetCheckpoint(
              { label, platform: 'ical', baseUrl: sanitizedUrl, status: 'probed' },
              `Probed iCal ${originHost} (${summary.eventCount} events)`
            );
            recordMetric(workshopProbeSourceTool, startedAt, true, `ical:${originHost} (${summary.eventCount} events)`);
            return JSON.stringify({
              ok: true,
              authenticated: true,
              originHost,
              detectedPlatform: 'ical',
              eventCount: summary.eventCount,
              sampleEvents: summary.sampleEvents,
              usedStoredCredential: res.usedCredential
            });
          }
          return undefined;
        }

        if (platform === 'gitlab') {
          const gitlabApiBase = `${baseUrl}/api/v4`;
          const verRes = await doGet(`${gitlabApiBase}/version`, 'gitlab');
          if (verRes.status === 401 || verRes.status === 403) {
            // Pass original user URL (NOT synthetic /api/v4/version) so URL path heuristic cannot self-trigger!
            const verFp = fingerprintHttpPlatform({
              url: parsed.toString(),
              status: verRes.status,
              headers: verRes.headers,
              bodySnippet: verRes.bodyText
            });
            const hasStrongGitLabSignal =
              verFp.platform === 'gitlab' &&
              verFp.evidence.some(e => e.startsWith('header:') || e.startsWith('cookie:') || e.startsWith('body:'));
            // Never assume GitLab on a bare 401 without real GitLab headers/cookie/body unless caller explicitly hinted gitlab!
            if (rawHint !== 'gitlab' && rootFingerprint?.platform !== 'gitlab' && !hasStrongGitLabSignal) {
              return undefined;
            }
            return returnAuthRequired('gitlab', verRes.status, verRes.usedCredential, verFp);
          }
          const verJson = asRecord(tryParseJson(verRes.bodyText));
          if (verRes.ok && verJson && typeof verJson.version === 'string') {
            let usedStoredCred = verRes.usedCredential;

            // 1) Demand-Driven MR Search: global scope=all + optional requirement/task sampleQueries
            const mrAllRes = await doGet(`${gitlabApiBase}/merge_requests?scope=all&per_page=10`, 'gitlab');
            usedStoredCred = usedStoredCred || mrAllRes.usedCredential;
            const mergeRequestsHttpStatus = mrAllRes.status;
            const mrAllParsed = tryParseJson(mrAllRes.bodyText);
            let demandDrivenSearchSupported = mrAllRes.ok && Array.isArray(mrAllParsed);

            const sampleMergeRequests: Array<Readonly<{
              iid?: number;
              title: string;
              sourceBranch: string;
              state: string;
              projectPath: string;
              matchedQuery?: string;
            }>> = [];
            const seenMrKeys = new Set<string>();
            const pushSanitizedMr = (raw: unknown, matchedQuery?: string) => {
              const sanitized = sanitizeGitLabMr(raw, matchedQuery ? { matchedQuery } : undefined);
              if (!sanitized) return;
              const dedupeKey = `${sanitized.projectPath}#${sanitized.iid ?? ''}#${sanitized.sourceBranch}#${sanitized.title}`;
              if (seenMrKeys.has(dedupeKey)) return;
              seenMrKeys.add(dedupeKey);
              if (sampleMergeRequests.length < 15) {
                sampleMergeRequests.push(sanitized);
              }
            };

            if (Array.isArray(mrAllParsed)) {
              for (const item of mrAllParsed) pushSanitizedMr(item);
            }

            const sampleQuerySummary: Array<Readonly<{ query: string; httpStatus: number; matchCount: number }>> = [];
            for (const q of sampleQueries) {
              const qRes = await doGet(
                `${gitlabApiBase}/merge_requests?scope=all&search=${encodeURIComponent(q)}&per_page=5`,
                'gitlab'
              );
              usedStoredCred = usedStoredCred || qRes.usedCredential;
              const qParsed = tryParseJson(qRes.bodyText);
              const qList = qRes.ok && Array.isArray(qParsed) ? qParsed : [];
              if (qRes.ok && Array.isArray(qParsed)) {
                demandDrivenSearchSupported = true;
                for (const item of qList) pushSanitizedMr(item, q);
              }
              sampleQuerySummary.push(Object.freeze({
                query: q,
                httpStatus: qRes.status,
                matchCount: qList.length
              }));
            }

            // 2) Probe /api/v4/projects?membership=true&per_page=20 and report EXACT projectsHttpStatus
            //    (NEVER misleadingly conflating 404 with "0 projects / permission denied")
            const membershipProjRes = await doGet(`${gitlabApiBase}/projects?membership=true&per_page=20`, 'gitlab');
            usedStoredCred = usedStoredCred || membershipProjRes.usedCredential;
            const projectsHttpStatus = membershipProjRes.status;
            const membershipParsed = tryParseJson(membershipProjRes.bodyText);
            let projList: unknown[] =
              membershipProjRes.ok && Array.isArray(membershipParsed) ? membershipParsed : [];

            if (membershipProjRes.ok && projList.length === 0) {
              const pubRes = await doGet(`${gitlabApiBase}/projects?per_page=20`, 'gitlab');
              usedStoredCred = usedStoredCred || pubRes.usedCredential;
              if (pubRes.ok) {
                const pubJson = tryParseJson(pubRes.bodyText);
                if (Array.isArray(pubJson)) {
                  projList = pubJson;
                }
              }
            }

            const discoveredProjects = projList
              .map(p => asRecord(p))
              .filter((p): p is Readonly<Record<string, unknown>> => Boolean(p && asNonEmptyString(p.path_with_namespace)))
              .slice(0, 20)
              .map(p => ({
                pathWithNamespace: asNonEmptyString(p.path_with_namespace)!,
                name: asNonEmptyString(p.name) ?? asNonEmptyString(p.path_with_namespace)!,
                defaultBranch: asNonEmptyString(p.default_branch) ?? 'main'
              }));

            const projectsStatusNote =
              projectsHttpStatus === 200
                ? undefined
                : projectsHttpStatus === 404
                  ? 'GET /api/v4/projects returned HTTP 404 (endpoint not exposed on this server/mock; NOT a permission denial and does NOT block Demand-Driven MR search).'
                  : projectsHttpStatus === 403
                    ? 'GET /api/v4/projects returned HTTP 403 (project enumeration restricted; Demand-Driven MR search and local workspace/System anchors remain usable).'
                    : `GET /api/v4/projects returned HTTP ${projectsHttpStatus}.`;

            // 3) Optional explicit projectPaths sampling (branches + MRs)
            const sampledProjectDetails: Array<Readonly<{
              projectPath: string;
              branchesHttpStatus: number;
              sampleBranches: readonly Readonly<{ name: string; default?: boolean; merged?: boolean; commitSha?: string }>[];
              mergeRequestsHttpStatus: number;
              sampleMergeRequests: readonly Readonly<{
                iid?: number;
                title: string;
                sourceBranch: string;
                state: string;
                projectPath: string;
              }>[];
            }>> = [];

            for (const projectPath of projectPaths) {
              const encoded = encodeURIComponent(projectPath);
              const [brRes, prMrRes] = await Promise.all([
                doGet(`${gitlabApiBase}/projects/${encoded}/repository/branches?per_page=5`, 'gitlab'),
                doGet(`${gitlabApiBase}/projects/${encoded}/merge_requests?per_page=5`, 'gitlab')
              ]);
              usedStoredCred = usedStoredCred || brRes.usedCredential || prMrRes.usedCredential;
              const brParsed = tryParseJson(brRes.bodyText);
              const sampleBranches = (brRes.ok && Array.isArray(brParsed) ? brParsed : [])
                .map(b => asRecord(b))
                .filter((b): b is Readonly<Record<string, unknown>> => Boolean(b && asNonEmptyString(b.name)))
                .slice(0, 5)
                .map(b => {
                  const commit = asRecord(b.commit);
                  const commitSha = asNonEmptyString(commit?.short_id) ?? asNonEmptyString(commit?.id);
                  return Object.freeze({
                    name: asNonEmptyString(b.name)!,
                    ...(typeof b.default === 'boolean' ? { default: b.default } : {}),
                    ...(typeof b.merged === 'boolean' ? { merged: b.merged } : {}),
                    ...(commitSha ? { commitSha: commitSha.slice(0, 40) } : {})
                  });
                });
              const prMrParsed = tryParseJson(prMrRes.bodyText);
              const projectMrs = (prMrRes.ok && Array.isArray(prMrParsed) ? prMrParsed : [])
                .map(m => sanitizeGitLabMr(m, { fallbackProjectPath: projectPath }))
                .filter((m): m is NonNullable<typeof m> => Boolean(m))
                .slice(0, 5);
              sampledProjectDetails.push(Object.freeze({
                projectPath,
                branchesHttpStatus: brRes.status,
                sampleBranches: Object.freeze(sampleBranches),
                mergeRequestsHttpStatus: prMrRes.status,
                sampleMergeRequests: Object.freeze(projectMrs)
              }));
            }

            upsertTargetCheckpoint(
              { label, platform: 'gitlab', baseUrl, status: 'probed' },
              `Probed GitLab ${originKey} v${verJson.version} (demandDriven=${demandDrivenSearchSupported}, sampleMRs=${sampleMergeRequests.length}, projectsHTTP=${projectsHttpStatus})`
            );
            recordMetric(
              workshopProbeSourceTool,
              startedAt,
              true,
              `gitlab:${originKey} (mrSearch=${demandDrivenSearchSupported}, mrs=${sampleMergeRequests.length}, projHTTP=${projectsHttpStatus})`
            );
            return JSON.stringify({
              ok: true,
              authenticated: true,
              knownOss: true,
              skipStageACredential: true,
              originHost,
              originKey,
              baseUrl,
              detectedPlatform: 'gitlab',
              serverVersion: verJson.version,
              demandDrivenSearchSupported,
              mergeRequestsHttpStatus,
              sampleMergeRequests,
              ...(sampleQuerySummary.length > 0 ? { sampleQuerySummary } : {}),
              projectsHttpStatus,
              ...(projectsStatusNote ? { projectsStatusNote } : {}),
              discoveredProjects,
              ...(sampledProjectDetails.length > 0 ? { sampledProjectDetails } : {}),
              architectureNote:
                '接入 GitLab 无需静态枚举公司所有项目或组；默认按活跃需求单号反查 MR + 本人 MR + 本地工作区锚点驱动。只需确认实例连通与单号关联规则即可。',
              usedStoredCredential: usedStoredCred
            });
          }
          return undefined;
        }

        if (platform === 'jenkins') {
          const apiUrl = `${origin}${basePath}/api/json?tree=jobs[name,url,color]`;
          const res = await doGet(apiUrl, 'jenkins');
          if (res.status === 401 || res.status === 403) {
            const fp = fingerprintHttpPlatform({
              url: parsed.toString(),
              status: res.status,
              headers: res.headers,
              bodySnippet: res.bodyText
            });
            const hasStrongSignal =
              fp.platform === 'jenkins' &&
              fp.evidence.some(e => e.startsWith('header:') || e.startsWith('body:'));
            if (rawHint !== 'jenkins' && rootFingerprint?.platform !== 'jenkins' && !hasStrongSignal) {
              return undefined;
            }
            return returnAuthRequired('jenkins', res.status, res.usedCredential, fp);
          }
          const json = asRecord(tryParseJson(res.bodyText));
          if (res.ok && json && Array.isArray(json.jobs)) {
            let usedStoredCred = res.usedCredential;
            const discoveredJobs = json.jobs
              .map(j => asRecord(j))
              .filter((j): j is Readonly<Record<string, unknown>> => Boolean(j && asNonEmptyString(j.name)))
              .slice(0, 30)
              .map(j => ({
                name: asNonEmptyString(j.name)!,
                color: asNonEmptyString(j.color) ?? 'notbuilt'
              }));

            // R2-08: Automatically sample 1 discovered job's latest <=3 builds so the Agent
            // immediately observes real Jenkins build fields (number, result, timestamp, branch, sha1) in ONE call!
            let sampledJobName: string | undefined;
            let sampleBuildsHttpStatus: number | undefined;
            const sampleBuilds: Array<Readonly<{
              jobName: string;
              number?: number;
              result: string;
              timestamp?: number;
              branch?: string;
              sha1?: string;
              parameters?: readonly Readonly<{ name: string; value: string; redacted?: boolean }>[];
            }>> = [];

            if (discoveredJobs.length > 0) {
              const firstJob = discoveredJobs[0]!;
              sampledJobName = firstJob.name;
              const encodedJobPath = firstJob.name
                .split('/')
                .filter(Boolean)
                .map(seg => `job/${encodeURIComponent(seg)}`)
                .join('/');
              const treeParam =
                'name,color,builds[number,result,timestamp,url,actions[lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]{0,3}';
              const sampleUrl = `${origin}${basePath}/${encodedJobPath}/api/json?tree=${treeParam}`;
              const sampleRes = await doGet(sampleUrl, 'jenkins');
              usedStoredCred = usedStoredCred || sampleRes.usedCredential;
              sampleBuildsHttpStatus = sampleRes.status;
              const sampleJson = asRecord(tryParseJson(sampleRes.bodyText));
              const rawBuilds = sampleRes.ok && sampleJson && Array.isArray(sampleJson.builds) ? sampleJson.builds : [];
              for (const rawBuild of rawBuilds.slice(0, 3)) {
                const b = asRecord(rawBuild);
                if (!b) continue;
                let branch: string | undefined;
                let sha1: string | undefined;
                const sanitizedParams: Array<Readonly<{ name: string; value: string; redacted?: boolean }>> = [];
                if (Array.isArray(b.actions)) {
                  for (const rawAction of b.actions) {
                    const act = asRecord(rawAction);
                    if (!act) continue;
                    const rev = asRecord(act.lastBuiltRevision);
                    if (rev) {
                      if (!sha1) sha1 = asNonEmptyString(rev.SHA1)?.slice(0, 40);
                      if (!branch && Array.isArray(rev.branch)) {
                        for (const br of rev.branch) {
                          const brName = asNonEmptyString(asRecord(br)?.name);
                          if (brName) {
                            branch = brName.slice(0, 120);
                            break;
                          }
                        }
                      }
                    }
                    if (Array.isArray(act.parameters)) {
                      for (const rawParam of act.parameters.slice(0, 20)) {
                        const sp = sanitizeJenkinsParameter(rawParam);
                        if (sp) sanitizedParams.push(sp);
                      }
                    }
                  }
                }
                const number = typeof b.number === 'number' ? b.number : undefined;
                const result = asNonEmptyString(b.result) ?? (b.building === true ? 'BUILDING' : 'UNKNOWN');
                const timestamp = typeof b.timestamp === 'number' ? b.timestamp : undefined;
                sampleBuilds.push(Object.freeze({
                  jobName: firstJob.name,
                  ...(number !== undefined ? { number } : {}),
                  result,
                  ...(timestamp !== undefined ? { timestamp } : {}),
                  ...(branch ? { branch } : {}),
                  ...(sha1 ? { sha1 } : {}),
                  ...(sanitizedParams.length > 0 ? { parameters: Object.freeze(sanitizedParams) } : {})
                }));
              }
            }

            upsertTargetCheckpoint(
              { label, platform: 'jenkins', baseUrl: `${origin}${basePath}`, status: 'probed' },
              `Probed Jenkins ${originHost} (${discoveredJobs.length} jobs, ${sampleBuilds.length} sample builds)`
            );
            recordMetric(
              workshopProbeSourceTool,
              startedAt,
              true,
              `jenkins:${originHost} (${discoveredJobs.length} jobs, ${sampleBuilds.length} sampleBuilds)`
            );
            return JSON.stringify({
              ok: true,
              authenticated: true,
              originHost,
              detectedPlatform: 'jenkins',
              ...(res.headers['x-jenkins'] ? { serverVersion: res.headers['x-jenkins'] } : {}),
              discoveredJobs,
              ...(sampledJobName ? { sampledJobName } : {}),
              ...(sampleBuildsHttpStatus !== undefined ? { sampleBuildsHttpStatus } : {}),
              sampleBuilds,
              architectureNote:
                '企业级 Adapter 接入 Jenkins 无需用户手填静态 Job 名单；默认按需自动发现 Job 并采样构建字段，jobs 仅为可选收窄过滤项。',
              usedStoredCredential: usedStoredCred
            });
          }
          return undefined;
        }

        if (platform === 'confluence') {
          let res = await doGet(`${origin}${basePath}/rest/api/space?limit=20`, 'confluence');
          if (res.status === 404 && !basePath.endsWith('/wiki')) {
            res = await doGet(`${origin}/wiki/rest/api/space?limit=20`, 'confluence');
          }
          if (res.status === 401 || res.status === 403) {
            const fp = fingerprintHttpPlatform({
              url: parsed.toString(),
              status: res.status,
              headers: res.headers,
              bodySnippet: res.bodyText
            });
            const hasStrongSignal =
              fp.platform === 'confluence' &&
              fp.evidence.some(e => e.startsWith('header:') || e.startsWith('body:'));
            if (rawHint !== 'confluence' && rootFingerprint?.platform !== 'confluence' && !hasStrongSignal) {
              return undefined;
            }
            return returnAuthRequired('confluence', res.status, res.usedCredential, fp);
          }
          const json = asRecord(tryParseJson(res.bodyText));
          if (res.ok && json && Array.isArray(json.results)) {
            const discoveredSpaces = json.results
              .map(s => asRecord(s))
              .filter((s): s is Readonly<Record<string, unknown>> => Boolean(s && asNonEmptyString(s.key)))
              .slice(0, 20)
              .map(s => ({
                key: asNonEmptyString(s.key)!,
                name: asNonEmptyString(s.name) ?? asNonEmptyString(s.key)!,
                ...(asNonEmptyString(s.type) ? { type: asNonEmptyString(s.type)! } : {})
              }));
            upsertTargetCheckpoint(
              { label, platform: 'confluence', baseUrl: `${origin}${basePath}`, status: 'probed' },
              `Probed Confluence ${originHost} (${discoveredSpaces.length} spaces)`
            );
            recordMetric(workshopProbeSourceTool, startedAt, true, `confluence:${originHost} (${discoveredSpaces.length} spaces)`);
            return JSON.stringify({
              ok: true,
              authenticated: true,
              originHost,
              detectedPlatform: 'confluence',
              discoveredSpaces,
              usedStoredCredential: res.usedCredential
            });
          }
          return undefined;
        }

        if (platform === 'mattermost') {
          const res = await doGet(`${baseUrl}/api/v4/users/me/teams`, 'mattermost');
          if (res.status === 401 || res.status === 403) {
            const fp = fingerprintHttpPlatform({
              url: parsed.toString(),
              status: res.status,
              headers: res.headers,
              bodySnippet: res.bodyText
            });
            const hasStrongSignal =
              fp.platform === 'mattermost' &&
              fp.evidence.some(e => e.startsWith('header:') || e.startsWith('body:'));
            if (rawHint !== 'mattermost' && rootFingerprint?.platform !== 'mattermost' && !hasStrongSignal) {
              return undefined;
            }
            return returnAuthRequired('mattermost', res.status, res.usedCredential, fp);
          }
          const json = tryParseJson(res.bodyText);
          if (res.ok && Array.isArray(json)) {
            const discoveredTeams = json
              .map(t => asRecord(t))
              .filter((t): t is Readonly<Record<string, unknown>> => Boolean(t && asNonEmptyString(t.name)))
              .slice(0, 20)
              .map(t => ({
                id: asNonEmptyString(t.id) ?? '',
                name: asNonEmptyString(t.name)!,
                displayName: asNonEmptyString(t.display_name) ?? asNonEmptyString(t.name)!
              }));
            upsertTargetCheckpoint(
              { label, platform: 'mattermost', baseUrl, status: 'probed' },
              `Probed Mattermost ${originKey} (${discoveredTeams.length} teams)`
            );
            recordMetric(workshopProbeSourceTool, startedAt, true, `mattermost:${originKey} (${discoveredTeams.length} teams)`);
            return JSON.stringify({
              ok: true,
              authenticated: true,
              originHost,
              originKey,
              baseUrl,
              detectedPlatform: 'mattermost',
              discoveredTeams,
              usedStoredCredential: res.usedCredential
            });
          }
          return undefined;
        }

        if (platform === 'jira') {
          const res = await doGet(`${baseUrl}/rest/api/2/project`, 'jira');
          if (res.status === 401 || res.status === 403) {
            const fp = fingerprintHttpPlatform({
              url: parsed.toString(),
              status: res.status,
              headers: res.headers,
              bodySnippet: res.bodyText
            });
            const hasStrongSignal =
              fp.platform === 'jira' &&
              fp.evidence.some(e => e.startsWith('header:') || e.startsWith('body:'));
            if (rawHint !== 'jira' && rootFingerprint?.platform !== 'jira' && !hasStrongSignal) {
              return undefined;
            }
            return returnAuthRequired('jira', res.status, res.usedCredential, fp);
          }
          const json = tryParseJson(res.bodyText);
          if (res.ok && Array.isArray(json)) {
            const discoveredProjects = json
              .map(p => asRecord(p))
              .filter((p): p is Readonly<Record<string, unknown>> => Boolean(p && asNonEmptyString(p.key)))
              .slice(0, 20)
              .map(p => ({ key: asNonEmptyString(p.key)!, name: asNonEmptyString(p.name) ?? asNonEmptyString(p.key)! }));
            upsertTargetCheckpoint(
              { label, platform: 'jira', baseUrl, status: 'probed' },
              `Probed Jira ${originKey} (${discoveredProjects.length} projects)`
            );
            recordMetric(workshopProbeSourceTool, startedAt, true, `jira:${originKey} (${discoveredProjects.length} projects)`);
            return JSON.stringify({
              ok: true,
              authenticated: true,
              knownOss: true,
              skipStageACredential: true,
              originHost,
              originKey,
              baseUrl,
              detectedPlatform: 'jira',
              discoveredProjects,
              usedStoredCredential: res.usedCredential
            });
          }
          return undefined;
        }

        if (platform === 'github') {
          const apiBase =
            parsed.hostname.toLowerCase() === 'github.com' || parsed.hostname.toLowerCase() === 'api.github.com'
              ? 'https://api.github.com'
              : `${baseUrl}/api/v3`;
          const res = await doGet(`${apiBase}/user/repos?per_page=20&sort=updated`, 'github');
          if (res.status === 401 || res.status === 403) {
            const fp = fingerprintHttpPlatform({
              url: parsed.toString(),
              status: res.status,
              headers: res.headers,
              bodySnippet: res.bodyText
            });
            const hasStrongSignal =
              fp.platform === 'github' &&
              fp.evidence.some(e => e.startsWith('header:') || e.startsWith('host:'));
            if (rawHint !== 'github' && rootFingerprint?.platform !== 'github' && !hasStrongSignal) {
              return undefined;
            }
            return returnAuthRequired('github', res.status, res.usedCredential, fp);
          }
          const json = tryParseJson(res.bodyText);
          if (res.ok && Array.isArray(json)) {
            const discoveredRepos = json
              .map(r => asRecord(r))
              .filter((r): r is Readonly<Record<string, unknown>> => Boolean(r && asNonEmptyString(r.full_name)))
              .slice(0, 20)
              .map(r => ({
                fullName: asNonEmptyString(r.full_name)!,
                name: asNonEmptyString(r.name) ?? asNonEmptyString(r.full_name)!,
                defaultBranch: asNonEmptyString(r.default_branch) ?? 'main'
              }));
            upsertTargetCheckpoint(
              { label, platform: 'github', baseUrl, status: 'probed' },
              `Probed GitHub ${originKey} (${discoveredRepos.length} repos)`
            );
            recordMetric(workshopProbeSourceTool, startedAt, true, `github:${originKey} (${discoveredRepos.length} repos)`);
            return JSON.stringify({
              ok: true,
              authenticated: true,
              knownOss: true,
              skipStageACredential: true,
              originHost,
              originKey,
              baseUrl,
              detectedPlatform: 'github',
              discoveredRepos,
              usedStoredCredential: res.usedCredential
            });
          }
          return undefined;
        }

        return undefined;
      };

      if (detected !== 'auto' && detected !== 'portal' && detected !== 'custom-portal') {
        const direct = await probePlatform(detected);
        if (direct) return direct;
      }

      const looksLikeLogin =
        rootRes.redirectedCrossHost === true ||
        rootFingerprint.loginFormDetected === true ||
        /login|signin|sso|auth/i.test(rootRes.headers.location ?? '') ||
        /<input[^>]+type=["']?password["']?/i.test(rootRes.bodyText);

      // RM-06: Do NOT skip lightweight protocol probing just because GET / returned 401 or 404!
      // When hasStoredCred is true on auto (even if rootRes is 404/401), probe standard OSS platforms.
      // When unauthenticated on auto without a login form, run lightweight Jenkins/GitLab header checks
      // (strictly requiring real platform headers — NEVER guessing GitLab/Jenkins on bare 401!).
      if (detected === 'auto') {
        if (rootRes.status < 400 || hasStoredCred) {
          for (const cand of ['jenkins', 'gitlab', 'confluence', 'jira', 'mattermost'] as const) {
            const hit = await probePlatform(cand);
            if (hit) return hit;
          }
        } else if ((rootRes.status === 401 || rootRes.status === 404) && !looksLikeLogin) {
          for (const cand of ['jenkins', 'gitlab'] as const) {
            const hit = await probePlatform(cand);
            if (hit) return hit;
          }
        }
      }

      const finalRes = rootRes;
      // RM-06 Step 1 Platform Identification Gate: when platformHint === 'auto' CANNOT prove the platform
      // (no OSS header/endpoint match and no login-form clue), return detectedPlatform: 'unknown' +
      // needsPlatformConfirmation: true — NEVER mislabel as 'custom-portal'!
      if (detected === 'auto' && !looksLikeLogin) {
        const authRequired = finalRes.status === 401 || finalRes.status === 403;
        upsertTargetCheckpoint(
          {
            label,
            baseUrl: sanitizedUrl,
            status: authRequired ? 'auth-required' : 'selected'
          },
          `Could not prove platform type for ${originKey} (HTTP ${finalRes.status}); awaiting Step 1 user platform confirmation`
        );
        recordMetric(workshopProbeSourceTool, startedAt, false, `unknown:${originKey} HTTP ${finalRes.status}`);
        return JSON.stringify({
          ok: false,
          detectedPlatform: 'unknown',
          needsPlatformConfirmation: true,
          suggestedPlatformChoices: ['gitlab', 'jenkins', 'portal', 'ical', 'jira', 'confluence', 'github', 'mattermost'],
          authRequired,
          originHost,
          originKey,
          baseUrl,
          knownOss: false,
          skipStageACredential: false,
          httpStatus: finalRes.status,
          hasStoredCredential: hasStoredCred,
          contentType: finalRes.contentType,
          nextAction:
            '无法仅凭响应头确认该地址属于哪个平台；请先用编号选项请用户确认平台类型（如 1. GitLab / 2. Jenkins / 3. 自建网页门户 / 4. iCalendar 日历 / 5. 其他），确认后再按该平台走零凭据直连或对应认证卡片；切勿在未知平台前弹通用凭据卡或轮询全部平台。'
        });
      }

      if (finalRes.status === 401 || finalRes.status === 403) {
        return returnAuthRequired(
          detected === 'auto' ? 'custom-portal' : detected,
          finalRes.status,
          finalRes.usedCredential,
          rootFingerprint
        );
      }

      const fallbackPlatform = detected === 'auto' ? 'custom-portal' : detected;
      upsertTargetCheckpoint(
        {
          label,
          platform: fallbackPlatform,
          baseUrl: sanitizedUrl,
          status: 'auth-required'
        },
        looksLikeLogin
          ? `Detected login gate on ${originKey}; browser SSO or Dock credential required`
          : `Reached ${originKey} (HTTP ${finalRes.status}); no REST API auto-discovered`
      );
      recordMetric(workshopProbeSourceTool, startedAt, true, `${fallbackPlatform}:${originKey} HTTP ${finalRes.status}`);
      return JSON.stringify({
        ok: false,
        authRequired: looksLikeLogin,
        ...(looksLikeLogin ? { loginRequired: true } : {}),
        originHost,
        originKey,
        baseUrl,
        detectedPlatform: fallbackPlatform,
        knownOss: rootFingerprint.knownOss,
        skipStageACredential: rootFingerprint.skipStageACredential,
        httpStatus: finalRes.status,
        hasStoredCredential: hasStoredCred,
        contentType: finalRes.contentType,
        ...(rootFingerprint.loginFormHints ? { loginFormHints: rootFingerprint.loginFormHints } : {}),
        nextAction: looksLikeLogin
          ? '检测到业务平台登录门禁，请先调用 worknerve_workshop_probe_portal（无头）预检表单结构：普通账号密码/OTP/扫码可直接在工作台原位零回显卡片登录，验证码或统一 SSO 需告知用户后使用受控浏览器。'
          : '未自动识别到标准开源接口；若为自建业务 Web 门户，请调用 worknerve_workshop_probe_portal 进行只读 L0/L1 探测。'
      });
    }
  });

  // 2. `worknerve_workshop_probe_portal`
  const probePortalDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopProbePortalTool,
    host: 'independent',
    description:
      'Run authorized headless browser L0/L1/L2 exploration on a self-built web portal. Auth-B cookies stay strictly local and are NEVER returned. Returns a compact zero-secret structural and semantic summary.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target portal page URL (e.g. http://127.0.0.1:PORT/portal).' },
        loginUrl: { type: 'string', description: 'Optional SSO login page URL.' },
        readProbes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional read probe specs (e.g. ["POST:/api/req/query", "POST:/api/req/approve"]).'
        },
        label: { type: 'string', description: 'Optional platform label.' },
        version: { type: 'string', description: 'Optional declared platform version.' },
        headed: {
          type: 'boolean',
          description: 'Set true ONLY when user needs a visible browser window for manual corporate SSO/QR/MFA login (defaults to headless false).'
        }
      },
      required: ['url'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const url = asNonEmptyString(rec?.url);
      if (!url) {
        recordMetric(workshopProbePortalTool, startedAt, false, 'missing url');
        return JSON.stringify({ ok: false, error: 'url is required' });
      }
      try {
        const summary = await executeProbe({
          url,
          ...(asNonEmptyString(rec?.loginUrl) ? { loginUrl: asNonEmptyString(rec?.loginUrl)! } : {}),
          ...(Array.isArray(rec?.readProbes)
            ? { readProbes: rec.readProbes.filter((x): x is string => typeof x === 'string') }
            : {}),
          ...(asNonEmptyString(rec?.label) ? { label: asNonEmptyString(rec?.label)! } : {}),
          ...(asNonEmptyString(rec?.version) ? { version: asNonEmptyString(rec?.version)! } : {}),
          ...(rec?.headed === true ? { headed: true } : {})
        });
        const probeHost = String(summary.targetOriginHost ?? sanitizeWorkflowBaseUrl(url) ?? 'portal');
        const observedData = didBrowserProbeObserveBusinessData(summary);
        upsertTargetCheckpoint(
          {
            label: asNonEmptyString(rec?.label) ?? probeHost,
            platform: 'portal',
            ...(sanitizeWorkflowBaseUrl(url) ? { baseUrl: sanitizeWorkflowBaseUrl(url)! } : {}),
            status: observedData ? 'probed' : 'auth-required'
          },
          observedData ? `Probed portal ${probeHost}` : `Portal ${probeHost} requires authentication`
        );
        recordMetric(workshopProbePortalTool, startedAt, true, String(summary.targetOriginHost ?? url));
        return JSON.stringify(summary);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        recordMetric(workshopProbePortalTool, startedAt, false, msg.slice(0, 120));
        return JSON.stringify({ ok: false, error: msg });
      }
    }
  });

  // 3. `worknerve_workshop_probe_browser`
  const probeBrowserDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopProbeBrowserTool,
    host: 'independent',
    description:
      'Run pure-CDP local Chrome/Edge browser exploration (L0 observed network, L1 read-only probes, L2 blocked mutations). Auth-B cookies are captured strictly locally and NEVER returned.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target portal URL.' },
        mode: { type: 'string', enum: ['headless-explore', 'headed-login'], description: 'Defaults to headless-explore.' },
        loginUrl: { type: 'string', description: 'Optional login URL when headed-login.' },
        readProbes: { type: 'array', items: { type: 'string' }, description: 'Optional read-only probe paths/specs.' }
      },
      required: ['url'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const url = asNonEmptyString(rec?.url);
      if (!url) {
        recordMetric(workshopProbeBrowserTool, startedAt, false, 'missing url');
        return JSON.stringify({ ok: false, error: 'url is required' });
      }
      try {
        const summary = await executeProbe({
          url,
          ...(asNonEmptyString(rec?.loginUrl) ? { loginUrl: asNonEmptyString(rec?.loginUrl)! } : {}),
          ...(Array.isArray(rec?.readProbes)
            ? { readProbes: rec.readProbes.filter((x): x is string => typeof x === 'string') }
            : {}),
          headed: rec?.mode === 'headed-login'
        });
        const probeHost = String(summary.targetOriginHost ?? sanitizeWorkflowBaseUrl(url) ?? 'browser-target');
        const observedData = didBrowserProbeObserveBusinessData(summary);
        upsertTargetCheckpoint(
          {
            label: probeHost,
            platform: 'portal',
            ...(sanitizeWorkflowBaseUrl(url) ? { baseUrl: sanitizeWorkflowBaseUrl(url)! } : {}),
            status: observedData ? 'probed' : 'auth-required'
          },
          observedData ? `Probed browser target ${probeHost}` : `Browser target ${probeHost} requires authentication`
        );
        recordMetric(workshopProbeBrowserTool, startedAt, true, String(summary.targetOriginHost ?? url));
        return JSON.stringify(summary);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        recordMetric(workshopProbeBrowserTool, startedAt, false, msg.slice(0, 120));
        return JSON.stringify({ ok: false, error: msg });
      }
    }
  });

  // 4. `worknerve_workshop_assemble_adapter` (Fixed JSON Schema aligned 100% with `adapter-sdk.ts`!)
  const assembleAdapterDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopAssembleAdapterTool,
    host: 'independent',
    description:
      'Assemble, validate (zero-secret + SDK schema + isolated L2 compilation & Holdout gates), and stage a candidate-unapproved 6-layer Enterprise Adapter substrate (manifest.json + digest.sha256). Auto-derives plugins from topology. Set requestApproval=true to emit a native inline 1-click approval card in chat. NEVER self-approves or installs.',
    parameters: {
      type: 'object',
      properties: {
        packageId: { type: 'string', description: 'Reverse-DNS package ID (e.g. enterprise.acme.live).' },
        packageVersion: { type: 'string', description: 'Semver version (e.g. 1.0.0).' },
        outputName: { type: 'string', description: 'Optional safe directory name under workshop-artifacts/.' },
        topology: {
          type: 'array',
          description: 'Layer 1 SourceTopologyInstance list.',
          items: {
            type: 'object',
            properties: {
              instanceId: { type: 'string' },
              sourceInstanceId: { type: 'string' },
              pluginId: { type: 'string' },
              pluginVersion: { type: 'string' },
              label: { type: 'string' },
              environment: { type: 'string' },
              targetPlatformVersion: { type: 'string' },
              authMode: { type: 'string', enum: ['token', 'browser-session', 'public'] },
              allowedHosts: { type: 'array', items: { type: 'string' } },
              allowedOperations: { type: 'array', items: { type: 'string' } },
              scopeConfig: { type: 'object' }
            },
            required: ['instanceId', 'sourceInstanceId', 'pluginId', 'authMode', 'allowedHosts', 'allowedOperations'],
            additionalProperties: false
          }
        },
        semantics: {
          type: 'array',
          description: 'Layer 2 enterprise semantic dictionary entries.',
          items: {
            type: 'object',
            properties: {
              formatVersion: { type: 'string', enum: ['0.1'] },
              semanticId: { type: 'string' },
              version: { type: 'string' },
              kind: { type: 'string', enum: [...WORKSHOP_SEMANTIC_KIND_ENUM] },
              applicability: { type: 'object' },
              definition: { type: 'string' },
              canonicalTarget: { type: 'string' },
              groupKey: { type: 'string' },
              evidenceRefs: { type: 'array', items: { type: 'string' } }
            },
            required: ['semanticId', 'definition', 'canonicalTarget'],
            additionalProperties: false
          }
        },
        correlationRules: {
          type: 'array',
          description: 'Layer 3 cross-platform correlation rules.',
          items: {
            type: 'object',
            properties: {
              ruleId: { type: 'string' },
              version: { type: 'string' },
              description: { type: 'string' },
              fromKinds: { type: 'array', items: { type: 'string', enum: [...WORKSHOP_ENTITY_KIND_ENUM] } },
              targetKind: { type: 'string', enum: [...WORKSHOP_ENTITY_KIND_ENUM] },
              relationType: {
                type: 'string',
                enum: ['belongs_to', 'implements', 'verifies', 'produces', 'depends_on', 'blocked_by', 'related_to']
              },
              matchMode: {
                type: 'string',
                enum: ['exact-id', 'exact-display-id', 'title-match', 'branch-name', 'commit-sha']
              },
              sourceField: {
                type: 'string',
                description: 'Exact entity field name, e.g. requirementRef, branch, title, message, commitSha.'
              },
              pattern: { type: 'string', description: 'Optional JS regex with capture group 1, e.g. (REQ-\\d+).' },
              groupKey: { type: 'string' },
              evidenceRefs: { type: 'array', items: { type: 'string' } }
            },
            required: ['ruleId', 'fromKinds', 'targetKind', 'relationType', 'matchMode', 'sourceField'],
            additionalProperties: false
          }
        },
        identityRules: {
          type: 'array',
          description: 'Layer 3 identity alignment rules (alignment != permission union).',
          items: {
            type: 'object',
            properties: {
              ruleId: { type: 'string' },
              sourceInstanceId: { type: 'string' },
              fieldPath: { type: 'string' },
              identityDomain: { type: 'string' },
              role: { type: 'string', enum: [...WORKSHOP_IDENTITY_ROLE_ENUM] }
            },
            required: ['ruleId', 'sourceInstanceId', 'fieldPath', 'identityDomain', 'role'],
            additionalProperties: false
          }
        },
        standards: {
          type: 'array',
          description: 'Layer 4 enterprise standards & reusable engineering knowledge.',
          items: {
            type: 'object',
            properties: {
              standardId: { type: 'string' },
              version: { type: 'string' },
              category: { type: 'string', enum: [...WORKSHOP_STANDARD_CATEGORY_ENUM] },
              title: { type: 'string' },
              summary: { type: 'string' },
              rules: { type: 'array', items: { type: 'string' } },
              docLinks: { type: 'array', items: { type: 'string' } },
              applicableScopes: { type: 'array', items: { type: 'string' } },
              evidenceRefs: { type: 'array', items: { type: 'string' } }
            },
            required: ['standardId', 'category', 'title', 'summary', 'rules'],
            additionalProperties: false
          }
        },
        calendarPolicy: {
          type: 'object',
          description: 'Layer 4 enterprise calendar policy.',
          properties: {
            policyId: { type: 'string' },
            version: { type: 'string' },
            businessTimeZone: { type: 'string' },
            precedence: {
              type: 'array',
              items: {
                type: 'string',
                enum: ['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend']
              }
            },
            freezeBlocksRelease: { type: 'boolean' }
          },
          required: ['policyId', 'businessTimeZone', 'precedence'],
          additionalProperties: false
        },
        authorities: {
          type: 'array',
          description: 'Layer 5 field-level source authority boundaries.',
          items: {
            type: 'object',
            properties: {
              declarationId: { type: 'string' },
              sourceInstanceId: { type: 'string' },
              entityKind: { type: 'string', enum: [...WORKSHOP_ENTITY_KIND_ENUM] },
              authoritativeFields: { type: 'array', items: { type: 'string' } },
              nonAuthoritativeClaims: { type: 'array', items: { type: 'string' } },
              groupKey: { type: 'string' }
            },
            required: ['declarationId', 'sourceInstanceId', 'entityKind', 'authoritativeFields'],
            additionalProperties: false
          }
        },
        consumptionHints: {
          type: 'array',
          description: 'Layer 5 pure-data consumption hints for Workbench and Agent.',
          items: {
            type: 'object',
            properties: {
              hintId: { type: 'string' },
              targetSemanticId: { type: 'string' },
              surface: { type: 'string', enum: [...WORKSHOP_CONSUMPTION_SURFACE_ENUM] },
              label: { type: 'string' },
              explanation: { type: 'string' },
              constraints: { type: 'array', items: { type: 'string' } }
            },
            required: ['hintId', 'targetSemanticId', 'surface', 'label', 'explanation'],
            additionalProperties: false
          }
        },
        layers: {
          type: 'array',
          description: 'Optional Layer 6 enterprise-shared declarative custom workbench layer presets.',
          items: {
            type: 'object',
            properties: {
              layerId: { type: 'string' },
              version: { type: 'string' },
              title: { type: 'string' },
              description: { type: 'string' },
              presentation: { type: 'string', enum: ['timeline-track', 'overlay-band', 'side-feed', 'badge-alert'] },
              defaultVisible: { type: 'boolean' },
              order: { type: 'number' },
              groupKey: { type: 'string' },
              filter: { type: 'object' },
              evidenceRefs: { type: 'array', items: { type: 'string' } }
            },
            required: ['layerId', 'title', 'presentation', 'filter'],
            additionalProperties: false
          }
        },
        fixtures: {
          type: 'array',
          description: 'Optional Layer 6 verification fixture metadata.',
          items: {
            type: 'object',
            properties: {
              fixtureId: { type: 'string' },
              description: { type: 'string' },
              kind: { type: 'string', enum: ['positive', 'counterexample'] },
              groupKey: { type: 'string' }
            },
            required: ['fixtureId', 'description', 'kind', 'groupKey'],
            additionalProperties: false
          }
        },
        evidenceRefs: { type: 'array', items: { type: 'string' } },
        customModules: {
          type: 'array',
          description: 'Optional L2 custom ESM/TS connector/mapper module metadata.',
          items: {
            type: 'object',
            properties: {
              moduleId: { type: 'string' },
              pluginId: { type: 'string' },
              entry: { type: 'string' },
              exportName: { type: 'string' },
              sha256: { type: 'string' },
              language: { type: 'string', enum: ['esm', 'ts'] },
              description: { type: 'string' },
              groupKey: { type: 'string' }
            },
            required: ['moduleId', 'pluginId', 'entry', 'exportName', 'groupKey'],
            additionalProperties: false
          }
        },
        customModulesSource: {
          type: 'object',
          description: 'Optional map of relative entry path (e.g. connectors/selfbuilt-req.ts) -> TS/ESM source code.'
        },
        holdoutCases: {
          type: 'array',
          description: 'Optional independent Holdout/Oracle positive & counterexample verification cases.',
          items: {
            type: 'object',
            properties: {
              caseId: { type: 'string' },
              kind: { type: 'string', enum: ['positive', 'counterexample'] },
              groupKey: { type: 'string' },
              pluginId: { type: 'string' },
              input: {},
              expectedMinItems: { type: 'number' },
              expectReject: { type: 'boolean' }
            },
            required: ['caseId', 'kind', 'groupKey', 'input'],
            additionalProperties: false
          }
        },
        requestApproval: {
          type: 'boolean',
          description:
            'When true, emits a lightweight native inline approval dialog event (`approval-request`) so the user can approve & hot-install with 1 click.'
        }
      },
      required: ['packageId', 'packageVersion', 'topology'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      if (!rec) {
        recordMetric(workshopAssembleAdapterTool, startedAt, false, 'invalid args');
        return JSON.stringify({ ok: false, error: { code: 'invalid-data', message: 'Arguments must be an object' } });
      }
      const packageId = asNonEmptyString(rec.packageId);
      const packageVersion = asNonEmptyString(rec.packageVersion);
      if (!packageId || !packageVersion || !Array.isArray(rec.topology)) {
        recordMetric(workshopAssembleAdapterTool, startedAt, false, 'missing required fields');
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-data', message: 'packageId, packageVersion, and topology[] are required' }
        });
      }

      const pluginVersionById = new Map<string, string>();
      for (const p of deps.getPlugins()) {
        pluginVersionById.set(p.manifest.pluginId, p.manifest.pluginVersion);
      }

      const normalizedTopology = rec.topology.map((raw, idx) => {
        const item = asRecord(raw) ?? {};
        const pluginId = asNonEmptyString(item.pluginId) ?? '';
        const resolvedVersion = asNonEmptyString(item.pluginVersion)
          ?? pluginVersionById.get(pluginId)
          ?? '1.0.0';
        const sourceInstanceId = asNonEmptyString(item.sourceInstanceId) ?? '';
        return {
          ...item,
          instanceId: asNonEmptyString(item.instanceId) ?? `inst-${idx + 1}`,
          sourceInstanceId,
          pluginId,
          pluginVersion: resolvedVersion,
          label: asNonEmptyString(item.label) ?? sourceInstanceId,
          scopeConfig: asRecord(item.scopeConfig) ?? {}
        };
      }) as unknown as SourceTopologyInstance[];

      const validSemanticKinds = new Set<string>(WORKSHOP_SEMANTIC_KIND_ENUM);
      const normalizedSemantics = (Array.isArray(rec.semantics) ? rec.semantics : []).map((raw, idx) => {
        const item = asRecord(raw) ?? {};
        const semanticId = asNonEmptyString(item.semanticId) ?? `sem-${idx + 1}`;
        const rawKind = asNonEmptyString(item.kind);
        const kind: SemanticDescriptor['kind'] =
          rawKind && validSemanticKinds.has(rawKind)
            ? (rawKind as SemanticDescriptor['kind'])
            : 'state-term';
        return {
          formatVersion: '0.1',
          version: asNonEmptyString(item.version) ?? '1',
          applicability: asRecord(item.applicability) ?? {},
          definition: asNonEmptyString(item.definition) ?? asNonEmptyString(item.meaning) ?? semanticId,
          canonicalTarget: asNonEmptyString(item.canonicalTarget) ?? 'work.requirement.state',
          groupKey: asNonEmptyString(item.groupKey) ?? 'default',
          evidenceRefs: Array.isArray(item.evidenceRefs)
            ? item.evidenceRefs.filter((x): x is string => typeof x === 'string')
            : ['dsh-workshop'],
          ...item,
          semanticId,
          kind
        };
      }) as unknown as TrustedAssetPackageManifest['semantics'];

      const normalizedRules = (Array.isArray(rec.correlationRules) ? rec.correlationRules : []).map((raw, idx) => {
        const item = asRecord(raw) ?? {};
        const ruleId = asNonEmptyString(item.ruleId) ?? `rule-${idx + 1}`;
        const fromKinds = Array.isArray(item.fromKinds)
          ? item.fromKinds
          : typeof item.fromKinds === 'string'
            ? [item.fromKinds]
            : typeof item.fromKind === 'string'
              ? [item.fromKind]
              : [];
        return {
          version: asNonEmptyString(item.version) ?? '1',
          description: asNonEmptyString(item.description) ?? ruleId,
          groupKey: asNonEmptyString(item.groupKey) ?? 'corr',
          evidenceRefs: Array.isArray(item.evidenceRefs)
            ? item.evidenceRefs.filter((x): x is string => typeof x === 'string')
            : ['dsh-workshop'],
          ...item,
          ruleId,
          fromKinds
        };
      }) as unknown as TrustedAssetPackageManifest['correlationRules'];

      const validIdentityRoles = new Set<string>(WORKSHOP_IDENTITY_ROLE_ENUM);
      const normalizedIdentityRules = (Array.isArray(rec.identityRules) ? rec.identityRules : []).map((raw, idx) => {
        const item = asRecord(raw) ?? {};
        const rawRole = asNonEmptyString(item.role);
        const role: IdentityAlignmentRule['role'] =
          rawRole && validIdentityRoles.has(rawRole)
            ? (rawRole as IdentityAlignmentRule['role'])
            : 'owner';
        return Object.freeze({
          ruleId: asNonEmptyString(item.ruleId) ?? `id-rule-${idx + 1}`,
          sourceInstanceId: asNonEmptyString(item.sourceInstanceId) ?? '',
          fieldPath: asNonEmptyString(item.fieldPath) ?? 'owner',
          identityDomain: asNonEmptyString(item.identityDomain) ?? 'corporate',
          role
        });
      }) as readonly IdentityAlignmentRule[];

      const validStandardCategories = new Set<string>(WORKSHOP_STANDARD_CATEGORY_ENUM);
      const normalizedStandards = (Array.isArray(rec.standards) ? rec.standards : []).map((raw, idx) => {
        const item = asRecord(raw) ?? {};
        const standardId = asNonEmptyString(item.standardId) ?? `std-${idx + 1}`;
        const title = asNonEmptyString(item.title)
          ?? asNonEmptyString(item.name)
          ?? asNonEmptyString(item.summary)
          ?? standardId;
        const summary = asNonEmptyString(item.summary)
          ?? asNonEmptyString(item.description)
          ?? title;
        let rules: string[] = [];
        if (Array.isArray(item.rules)) {
          rules = item.rules.filter((r): r is string => typeof r === 'string' && r.trim().length > 0);
        } else if (typeof item.rules === 'string' && item.rules.trim().length > 0) {
          rules = [item.rules.trim()];
        } else if (typeof item.rule === 'string' && item.rule.trim().length > 0) {
          rules = [item.rule.trim()];
        }
        if (rules.length === 0) rules = [summary];
        const rawCat = asNonEmptyString(item.category);
        const category: EnterpriseStandardCategory =
          rawCat && validStandardCategories.has(rawCat)
            ? (rawCat as EnterpriseStandardCategory)
            : 'engineering-constraint';
        return {
          version: asNonEmptyString(item.version) ?? '1.0.0',
          ...item,
          standardId,
          category,
          title,
          summary,
          rules
        };
      }) as unknown as TrustedAssetPackageManifest['standards'];

      const normalizedAuthorities = (Array.isArray(rec.authorities) ? rec.authorities : []).map((raw, idx) => {
        const item = asRecord(raw) ?? {};
        return {
          groupKey: asNonEmptyString(item.groupKey) ?? 'authority',
          ...item,
          declarationId: asNonEmptyString(item.declarationId) ?? `auth-${idx + 1}`
        };
      }) as unknown as TrustedAssetPackageManifest['authorities'];

      const validSurfaces = new Set<string>(WORKSHOP_CONSUMPTION_SURFACE_ENUM);
      const normalizedConsumptionHints = (Array.isArray(rec.consumptionHints) ? rec.consumptionHints : []).map((raw, idx) => {
        const item = asRecord(raw) ?? {};
        const rawSurface = asNonEmptyString(item.surface);
        const surface: ConsumptionHint['surface'] =
          rawSurface && validSurfaces.has(rawSurface)
            ? (rawSurface as ConsumptionHint['surface'])
            : 'both';
        const constraints = Array.isArray(item.constraints)
          ? item.constraints.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          : undefined;
        return Object.freeze({
          hintId: asNonEmptyString(item.hintId) ?? `hint-${idx + 1}`,
          targetSemanticId: asNonEmptyString(item.targetSemanticId) ?? '',
          surface,
          label: asNonEmptyString(item.label) ?? `Hint ${idx + 1}`,
          explanation: asNonEmptyString(item.explanation) ?? '',
          ...(constraints && constraints.length > 0 ? { constraints } : {})
        });
      }) as readonly ConsumptionHint[];

      const normalizedLayers = Array.isArray(rec.layers)
        ? (rec.layers.map((raw, idx) => {
            const item = asRecord(raw) ?? {};
            const layerId = asNonEmptyString(item.layerId) ?? `layer-${idx + 1}`;
            return {
              version: asNonEmptyString(item.version) ?? '1',
              defaultVisible: typeof item.defaultVisible === 'boolean' ? item.defaultVisible : true,
              order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : (idx + 1) * 10,
              groupKey: asNonEmptyString(item.groupKey) ?? 'custom-layers',
              ...item,
              layerId,
              title: asNonEmptyString(item.title) ?? layerId,
              presentation: asNonEmptyString(item.presentation) ?? 'timeline-track',
              filter: asRecord(item.filter) ?? {}
            };
          }) as unknown as NonNullable<TrustedAssetPackageManifest['layers']>)
        : undefined;

      const normalizedFixtures: readonly AdapterTestFixture[] = Array.isArray(rec.fixtures)
        ? rec.fixtures.map((raw, idx) => {
            const item = asRecord(raw) ?? {};
            return Object.freeze({
              fixtureId: asNonEmptyString(item.fixtureId) ?? `fx-${idx + 1}`,
              description: asNonEmptyString(item.description) ?? `Fixture ${idx + 1}`,
              kind: item.kind === 'counterexample' ? ('counterexample' as const) : ('positive' as const),
              groupKey: asNonEmptyString(item.groupKey) ?? 'default'
            });
          })
        : [];

      const customModulesSource = extractCustomModulesSourceMap(rec.customModulesSource);
      const normalizedCustomModules: CustomConnectorModuleSpec[] | undefined =
        Array.isArray(rec.customModules) && rec.customModules.length > 0
          ? rec.customModules.map((raw, idx) => {
              const item = asRecord(raw) ?? {};
              const entry = asNonEmptyString(item.entry) ?? `connectors/custom-${idx + 1}.mjs`;
              const src = customModulesSource[entry];
              const computedSha = src
                ? `sha256:${createHash('sha256').update(src, 'utf8').digest('hex')}`
                : undefined;
              return Object.freeze({
                moduleId: asNonEmptyString(item.moduleId) ?? `mod-${idx + 1}`,
                pluginId: asNonEmptyString(item.pluginId) ?? `enterprise.custom.mod${idx + 1}`,
                entry,
                exportName: asNonEmptyString(item.exportName) ?? 'createPlugin',
                sha256: asNonEmptyString(item.sha256) ?? computedSha ?? `sha256:${'0'.repeat(64)}`,
                language: item.language === 'ts' ? ('ts' as const) : ('esm' as const),
                ...(asNonEmptyString(item.description) ? { description: asNonEmptyString(item.description)! } : {}),
                groupKey: asNonEmptyString(item.groupKey) ?? 'custom-modules'
              });
            })
          : undefined;

      // Pass `customModules` to `assembleEnterpriseSubstrate`; also guard against
      // older in-flight `assembleEnterpriseSubstrate` versions that dropped `customModules`
      // by ensuring `customModules` is preserved & re-digesting if needed!
      const assembleInput = {
        packageId,
        packageVersion,
        scope: 'enterprise' as const,
        protocolVersion: '1.0.0-rc.2',
        sdkVersion: ADAPTER_SDK_VERSION,
        topology: normalizedTopology,
        semantics: normalizedSemantics,
        correlationRules: normalizedRules,
        identityRules: normalizedIdentityRules,
        standards: normalizedStandards,
        ...(asRecord(rec.calendarPolicy)
          ? {
              calendarPolicy: {
                version: '1',
                freezeBlocksRelease: true,
                ...asRecord(rec.calendarPolicy)
              } as NonNullable<TrustedAssetPackageManifest['calendarPolicy']>
            }
          : {}),
        authorities: normalizedAuthorities,
        consumptionHints: normalizedConsumptionHints,
        ...(normalizedLayers !== undefined ? { layers: normalizedLayers } : {}),
        ...(normalizedCustomModules !== undefined ? { customModules: normalizedCustomModules } : {}),
        fixtures: normalizedFixtures,
        evidenceRefs:
          Array.isArray(rec.evidenceRefs) && rec.evidenceRefs.length > 0
            ? rec.evidenceRefs.filter((x): x is string => typeof x === 'string')
            : ['dsh-workshop'],
        networkOrigin: 'intranet' as const
      };

      const assembled = await assembleEnterpriseSubstrate(assembleInput as any);
      if (!assembled.ok) {
        const diagHint = normalizedTopology.map((t, idx) => ({
          idx,
          instanceId: t.instanceId,
          sourceInstanceId: t.sourceInstanceId,
          pluginId: t.pluginId,
          pluginVersion: t.pluginVersion,
          allowedHosts: t.allowedHosts,
          allowedOperationsCount: Array.isArray(t.allowedOperations) ? t.allowedOperations.length : 0
        }));
        recordMetric(
          workshopAssembleAdapterTool,
          startedAt,
          false,
          (assembled.error.message ?? assembled.error.code).slice(0, 120)
        );
        return JSON.stringify({
          ok: false,
          error: assembled.error,
          topologySummaryForDebug: diagHint
        });
      }

      // Defensive guarantee: preserve `customModules` even if core `assembleEnterpriseSubstrate`
      // hasn't finished merging its `customModules` pass-through yet.
      let finalManifest: TrustedAssetPackageManifest = assembled.value.manifest;
      let finalDigest = assembled.value.digest;
      if (normalizedCustomModules && !finalManifest.customModules) {
        finalManifest = Object.freeze({
          ...finalManifest,
          customModules: normalizedCustomModules
        });
        const recheck = validateAssetPackageManifest(finalManifest);
        if (!recheck.ok) {
          recordMetric(workshopAssembleAdapterTool, startedAt, false, recheck.reason);
          return JSON.stringify({
            ok: false,
            error: { code: 'invalid-data', message: recheck.path ? `${recheck.reason} at ${recheck.path}` : recheck.reason }
          });
        }
        finalDigest = await computeManifestDigest(finalManifest);
      }

      const safeDirName = (asNonEmptyString(rec.outputName) ?? `${packageId}-${packageVersion}`)
        .replace(/[^A-Za-z0-9._-]/g, '_');
      const outDir = join(deps.artifactOutputDir, safeDirName);
      mkdirSync(outDir, { recursive: true });
      const manifestPath = join(outDir, 'manifest.json');
      const digestPath = join(outDir, 'digest.sha256');
      const readmePath = join(outDir, 'README.txt');
      const reportPath = join(outDir, 'validation-report.json');

      const holdoutCases = parseHoldoutCases(rec.holdoutCases);
      const hasCustomModulesSource = Object.keys(customModulesSource).length > 0;

      const validationReport = await runIndependentAdapterValidator({
        manifest: finalManifest,
        ...(hasCustomModulesSource ? { customModulesSource } : {}),
        ...(holdoutCases ? { holdoutCases } : {}),
        ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
      });

      if (hasCustomModulesSource) {
        const frozenSource = Object.freeze({ ...customModulesSource });
        localCustomSourceByDigest.set(finalDigest, frozenSource);
        for (const [relEntry, src] of Object.entries(customModulesSource)) {
          if (!relEntry.includes('..') && !relEntry.startsWith('/') && !relEntry.startsWith('\\')) {
            const targetFile = join(outDir, relEntry);
            mkdirSync(dirname(targetFile), { recursive: true });
            writeFileSync(targetFile, src, 'utf8');
          }
        }
      }

      // Pre-compile & verify L2 hot-loadable plugins when validation passed so
      // 1-click inline approval hot-registers them into PluginRegistry with ZERO DSH restart!
      let loadedCustomPlugins: readonly LoadedL2CustomPlugin[] | undefined;
      if (validationReport.passed && (finalManifest.customModules?.length ?? 0) > 0) {
        try {
          loadedCustomPlugins = await compileAndLoadL2CustomModules(finalManifest, {
            baseDir: outDir,
            ...(hasCustomModulesSource ? { customModulesSource } : {}),
            ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
          });
        } catch {
          /* validator report remains authoritative; preview/approve can retry compilation */
        }
      }

      deps.onCandidateValidated?.({
        digest: finalDigest,
        validationReport,
        ...(hasCustomModulesSource ? { customModulesSource: Object.freeze({ ...customModulesSource }) } : {}),
        ...(loadedCustomPlugins ? { loadedCustomPlugins } : {})
      });

      writeFileSync(manifestPath, JSON.stringify(finalManifest, null, 2) + '\n', 'utf8');
      writeFileSync(digestPath, finalDigest + '\n', 'utf8');
      writeFileSync(reportPath, JSON.stringify(validationReport, null, 2) + '\n', 'utf8');
      writeFileSync(
        readmePath,
        [
          `WorkNerve Enterprise Adapter Candidate (Unapproved)`,
          `Package: ${packageId}@${packageVersion}`,
          `Digest:  ${finalDigest}`,
          `Validator: ${validationReport.passed ? 'PASSED' : 'FAILED'} (${validationReport.passedCases}/${validationReport.totalCases})`,
          `Status:  candidate-unapproved (requires external human review & digest approval before installation)`,
          `Instances: ${finalManifest.topology.length}`,
          `Correlation Rules: ${finalManifest.correlationRules.length}`,
          `Identity Rules: ${finalManifest.identityRules.length}`,
          `Standards: ${finalManifest.standards.length}`,
          `Consumption Hints: ${finalManifest.consumptionHints.length}`,
          `Custom L2 Modules: ${finalManifest.customModules?.length ?? 0}`
        ].join('\n') + '\n',
        'utf8'
      );

      deps.onArtifactProduced?.(Object.freeze({
        packageId,
        packageVersion,
        digest: finalDigest,
        manifestPath,
        producedAt: nowIso()
      }));
      recordMetric(workshopAssembleAdapterTool, startedAt, true, `${packageId}@${packageVersion}`);

      let approvalId: string | undefined;
      if (rec.requestApproval === true && deps.requestInlineApproval) {
        approvalId = deps.requestInlineApproval({
          manifest: finalManifest,
          digest: finalDigest,
          manifestPath,
          ...(activeExecutionWorkspaceCwd ? { workspaceCwd: activeExecutionWorkspaceCwd } : {}),
          ...(hasCustomModulesSource ? { customModulesSource: Object.freeze({ ...customModulesSource }) } : {}),
          ...(loadedCustomPlugins ? { loadedCustomPlugins } : {}),
          validationReport
        });
      }

      autoCheckpointWorkflow({
        action: 'update',
        stage: approvalId ? 'S4_APPROVE' : 'S2_AUTHOR',
        advanceOnly: true,
        mergeTargets: true,
        selectedTargets: finalManifest.topology.map(inst => {
          const cfgUrl = sanitizeWorkflowBaseUrl(asRecord(inst.scopeConfig)?.baseUrl);
          return {
            label: inst.label || inst.sourceInstanceId,
            platform: inst.pluginId,
            ...(cfgUrl ? { baseUrl: cfgUrl } : {}),
            status: 'selected' as const
          };
        }),
        candidateManifestPath: manifestPath,
        note: approvalId
          ? `Assembled ${packageId}@${packageVersion} and requested human approval`
          : `Assembled candidate ${packageId}@${packageVersion}`
      });

      return JSON.stringify({
        ok: true,
        status: approvalId ? 'pending-approval' : 'candidate-unapproved',
        ...(approvalId ? { approvalId } : {}),
        requiresExternalApproval: true,
        verifiedZeroSecrets: true,
        packageId,
        packageVersion,
        digest: finalDigest,
        manifestPath,
        validationReport,
        l2HotLoaderReady: Boolean(loadedCustomPlugins && loadedCustomPlugins.length > 0),
        counts: {
          topology: finalManifest.topology.length,
          semantics: finalManifest.semantics.length,
          correlationRules: finalManifest.correlationRules.length,
          identityRules: finalManifest.identityRules.length,
          standards: finalManifest.standards.length,
          authorities: finalManifest.authorities.length,
          consumptionHints: finalManifest.consumptionHints.length,
          customModules: finalManifest.customModules?.length ?? 0
        }
      });
    }
  });

  // 5. `worknerve_workshop_build_adapter` (wired with `l2-hot-loader` for zero-restart L2 hot registration!)
  const buildAdapterDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopBuildAdapterTool,
    host: 'independent',
    description:
      'Validate a candidate adapter manifest (plus optional L2 customModulesSource & Holdout cases) via the independent subprocess validator, compile L2 modules via l2-hot-loader for zero-restart hot-registration, and emit a native inline approval dialog (`approval-request`) for 1-click user confirmation & packaging. NEVER self-approves.',
    parameters: {
      type: 'object',
      properties: {
        manifestPath: { type: 'string', description: 'Path to candidate manifest.json (if already assembled).' },
        manifest: { type: 'object', description: 'Or inline manifest object.' },
        customModulesSource: { type: 'object', description: 'Optional map of entry -> TS/ESM source code.' },
        holdoutCases: {
          type: 'array',
          items: { type: 'object' },
          description: 'Optional Holdout positive/counterexample cases.'
        }
      },
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      if (!rec) {
        recordMetric(workshopBuildAdapterTool, startedAt, false, 'invalid args');
        return JSON.stringify({ ok: false, error: 'Arguments must be an object' });
      }
      let manifest: TrustedAssetPackageManifest | undefined;
      const manifestPath = asNonEmptyString(rec.manifestPath);
      if (manifestPath && existsSync(manifestPath)) {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest;
      } else if (asRecord(rec.manifest)) {
        manifest = rec.manifest as unknown as TrustedAssetPackageManifest;
      }
      if (!manifest) {
        recordMetric(workshopBuildAdapterTool, startedAt, false, 'missing manifest');
        return JSON.stringify({ ok: false, error: 'manifestPath or manifest object is required' });
      }
      const secretHit = findForbiddenSecretPath(manifest);
      if (secretHit) {
        recordMetric(workshopBuildAdapterTool, startedAt, false, 'secret leak');
        return JSON.stringify({ ok: false, error: `Forbidden secret in manifest at ${secretHit}` });
      }
      const valid = validateAssetPackageManifest(manifest);
      if (!valid.ok) {
        recordMetric(workshopBuildAdapterTool, startedAt, false, valid.reason);
        return JSON.stringify({ ok: false, error: valid.reason });
      }
      const digest = await computeManifestDigest(manifest);
      let customModulesSource = extractCustomModulesSourceMap(rec.customModulesSource);
      if (Object.keys(customModulesSource).length === 0) {
        const cached =
          localCustomSourceByDigest.get(digest) ??
          deps.getCustomModulesSourceByDigest?.(digest);
        if (cached) {
          customModulesSource = { ...cached };
        } else if (manifestPath && Array.isArray(manifest.customModules)) {
          const baseDir = dirname(manifestPath);
          for (const mod of manifest.customModules) {
            const candidateFile = join(baseDir, mod.entry);
            if (!mod.entry.includes('..') && existsSync(candidateFile)) {
              customModulesSource[mod.entry] = readFileSync(candidateFile, 'utf8');
            }
          }
        }
      }

      const holdoutCases = parseHoldoutCases(rec.holdoutCases);
      const hasCustomSource = Object.keys(customModulesSource).length > 0;

      const validationReport = await runIndependentAdapterValidator({
        manifest,
        ...(hasCustomSource ? { customModulesSource } : {}),
        ...(holdoutCases ? { holdoutCases } : {}),
        ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
      });

      let loadedCustomPlugins: readonly LoadedL2CustomPlugin[] | undefined;
      if (validationReport.passed && (manifest.customModules?.length ?? 0) > 0) {
        loadedCustomPlugins = await compileAndLoadL2CustomModules(manifest, {
          ...(manifestPath ? { baseDir: dirname(manifestPath) } : {}),
          ...(hasCustomSource ? { customModulesSource } : {}),
          ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
        });
      }

      if (hasCustomSource) {
        localCustomSourceByDigest.set(digest, Object.freeze({ ...customModulesSource }));
      }
      deps.onCandidateValidated?.({
        digest,
        validationReport,
        ...(hasCustomSource ? { customModulesSource: Object.freeze({ ...customModulesSource }) } : {}),
        ...(loadedCustomPlugins ? { loadedCustomPlugins } : {})
      });

      const approvalId = deps.requestInlineApproval?.({
        manifest,
        digest,
        ...(manifestPath ? { manifestPath } : {}),
        ...(activeExecutionWorkspaceCwd ? { workspaceCwd: activeExecutionWorkspaceCwd } : {}),
        ...(hasCustomSource ? { customModulesSource: Object.freeze({ ...customModulesSource }) } : {}),
        ...(loadedCustomPlugins ? { loadedCustomPlugins } : {}),
        validationReport
      });

      autoCheckpointWorkflow({
        action: 'update',
        stage: approvalId ? 'S4_APPROVE' : 'S2_AUTHOR',
        advanceOnly: true,
        mergeTargets: true,
        selectedTargets: manifest.topology.map(inst => {
          const cfgUrl = sanitizeWorkflowBaseUrl(asRecord(inst.scopeConfig)?.baseUrl);
          return {
            label: inst.label || inst.sourceInstanceId,
            platform: inst.pluginId,
            ...(cfgUrl ? { baseUrl: cfgUrl } : {}),
            status: 'selected' as const
          };
        }),
        ...(manifestPath ? { candidateManifestPath: manifestPath } : {}),
        note: approvalId
          ? `Validated ${manifest.packageId}@${manifest.packageVersion} and requested human approval`
          : `Validated candidate ${manifest.packageId}@${manifest.packageVersion}`
      });

      recordMetric(
        workshopBuildAdapterTool,
        startedAt,
        validationReport.passed,
        `${manifest.packageId}@${manifest.packageVersion}`
      );
      return JSON.stringify({
        ok: true,
        status: approvalId ? 'pending-approval' : 'candidate-validated',
        ...(approvalId ? { approvalId } : {}),
        packageId: manifest.packageId,
        packageVersion: manifest.packageVersion,
        digest,
        l2HotLoaderReady: Boolean(loadedCustomPlugins && loadedCustomPlugins.length > 0),
        loadedCustomPluginIds: loadedCustomPlugins?.map(p => p.pluginId) ?? [],
        validationReport
      });
    }
  });

  // 6. `worknerve_workshop_preview_candidate` (wired with `l2-hot-loader` so L2 modules preview live!)
  const previewCandidateDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopPreviewCandidateTool,
    host: 'independent',
    description:
      'Run an ephemeral read-only dry-run preview of an unapproved candidate manifest.json (including live l2-hot-loader execution of any L2 custom TS/ESM modules: check + 3 sample records per source) WITHOUT installing or self-approving.',
    parameters: {
      type: 'object',
      properties: {
        manifestPath: {
          type: 'string',
          description: 'Absolute path to the candidate manifest.json produced by assemble_adapter.'
        },
        customModulesSource: {
          type: 'object',
          description: 'Optional in-memory map of L2 custom module entry -> TS/ESM source code.'
        }
      },
      required: ['manifestPath'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const manifestPath = asNonEmptyString(rec?.manifestPath);
      if (!manifestPath) {
        recordMetric(workshopPreviewCandidateTool, startedAt, false, 'missing manifestPath');
        return JSON.stringify({ ok: false, error: 'manifestPath is required' });
      }
      if (!existsSync(manifestPath)) {
        recordMetric(workshopPreviewCandidateTool, startedAt, false, 'manifest not found');
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-data', message: `Manifest file not found: ${manifestPath}` }
        });
      }

      let loadedL2: LoadedL2CustomPlugin[] = [];
      try {
        let parsedManifest: TrustedAssetPackageManifest | undefined;
        try {
          parsedManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest;
        } catch {
          /* previewCandidateManifest will surface invalid JSON error cleanly */
        }

        const inlineSource = extractCustomModulesSourceMap(rec?.customModulesSource);
        if (parsedManifest && Array.isArray(parsedManifest.customModules) && parsedManifest.customModules.length > 0) {
          const digest = await computeManifestDigest(parsedManifest).catch(() => undefined);
          const cachedSource = digest
            ? (localCustomSourceByDigest.get(digest) ?? deps.getCustomModulesSourceByDigest?.(digest))
            : undefined;
          const mergedSource = Object.keys(inlineSource).length > 0
            ? inlineSource
            : (cachedSource ? { ...cachedSource } : undefined);

          loadedL2 = await compileAndLoadL2CustomModules(parsedManifest, {
            baseDir: dirname(manifestPath),
            ...(mergedSource ? { customModulesSource: mergedSource } : {}),
            ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
          });
        }

        const activeSubject = deps.getActiveSubject();
        const result = await deps.previewCandidateManifest(manifestPath, activeSubject, {
          ...(loadedL2.length > 0 ? { customPlugins: loadedL2.map(item => item.plugin) } : {}),
          ...(Object.keys(inlineSource).length > 0 ? { customModulesSource: inlineSource } : {})
        });
        if (result.ok) {
          let requirementCount = 0;
          let taskCount = 0;
          let documentCount = 0;
          let allSourcesOk = result.data.sources.length > 0;
          for (const src of result.data.sources) {
            const sRec = asRecord(src);
            if (sRec?.checkOk === false) allSourcesOk = false;
            const samples = asRecord(sRec?.samples);
            if (Array.isArray(samples?.requirements)) requirementCount += samples.requirements.length;
            if (Array.isArray(samples?.tasks)) taskCount += samples.tasks.length;
            if (Array.isArray(samples?.documents)) documentCount += samples.documents.length;
          }
          autoCheckpointWorkflow({
            action: 'update',
            stage: 'S3_DRY_RUN',
            advanceOnly: true,
            candidateManifestPath: manifestPath,
            lastDryRunSummary: {
              ok: allSourcesOk || requirementCount + taskCount + documentCount > 0,
              requirementCount,
              taskCount,
              documentCount,
              checkedAt: nowIso()
            },
            note: `Dry-run previewed ${result.data.sources.length} sources (req=${requirementCount}, task=${taskCount}, doc=${documentCount})`
          });
        }
        recordMetric(
          workshopPreviewCandidateTool,
          startedAt,
          result.ok,
          result.ok
            ? `${result.data.sources.length} sources previewed`
            : (result.error.message ?? result.error.code)
        );
        return JSON.stringify(
          result.ok
            ? {
                ...result,
                nextStepNote:
                  '候选包已校验完成但尚未安装；请展示预览摘要并等待用户人工审批，严禁在审批安装前调用 worknerve_connect_source。',
                ...(loadedL2.length > 0
                  ? {
                      data: {
                        ...result.data,
                        hotLoadedL2PluginIds: loadedL2.map(item => item.pluginId)
                      }
                    }
                  : {})
              }
            : result
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        recordMetric(workshopPreviewCandidateTool, startedAt, false, msg.slice(0, 120));
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-data', message: msg }
        });
      } finally {
        for (const item of loadedL2) {
          item.dispose();
        }
      }
    }
  });

  // 7. `worknerve_workshop_define_layer`
  const defineLayerDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopDefineLayerTool,
    host: 'independent',
    description:
      'Design, validate, preview, or save a declarative custom workbench layer over already-authorized facts. Use mode="personal-save" for a user-local layer (saved to SQLite), mode="personal-delete" to remove a personal layer, or mode="enterprise-preview" to validate & preview a layer candidate for inclusion in assemble_adapter.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['personal-save', 'personal-delete', 'enterprise-preview'] },
        layerId: { type: 'string', description: 'Identifier such as layer.risk-freeze or layer.my-mm.' },
        title: { type: 'string', description: 'Human-readable layer title.' },
        description: { type: 'string' },
        presentation: { type: 'string', enum: ['timeline-track', 'overlay-band', 'side-feed', 'badge-alert'] },
        defaultVisible: { type: 'boolean' },
        order: { type: 'number' },
        filter: {
          type: 'object',
          description:
            'Declarative filter: entityKinds, sourceInstanceIds, resourceTypes, groupKeys, taskTypes, standaloneOnly, linkedOnly, completionStates, phases, deliveryStatuses, calendarRoles, includeRelations, includeAmbiguitiesOnly, ownerRefs, titleContains.',
          properties: {
            entityKinds: { type: 'array', items: { type: 'string', enum: [...WORKSHOP_ENTITY_KIND_ENUM] } },
            sourceInstanceIds: { type: 'array', items: { type: 'string' } },
            resourceTypes: { type: 'array', items: { type: 'string' } },
            groupKeys: { type: 'array', items: { type: 'string' } },
            taskTypes: { type: 'array', items: { type: 'string' } },
            standaloneOnly: { type: 'boolean' },
            linkedOnly: { type: 'boolean' },
            completionStates: {
              type: 'array',
              items: { type: 'string', enum: ['not-complete', 'complete', 'cancelled', 'unknown'] }
            },
            phases: { type: 'array', items: { type: 'string' } },
            deliveryStatuses: {
              type: 'array',
              items: { type: 'string', enum: ['running', 'succeeded', 'failed', 'aborted', 'unknown'] }
            },
            calendarRoles: {
              type: 'array',
              items: {
                type: 'string',
                enum: ['public-statutory', 'enterprise-workday', 'enterprise-freeze', 'enterprise-release', 'personal-private']
              }
            },
            includeRelations: { type: 'boolean' },
            includeAmbiguitiesOnly: { type: 'boolean' },
            ownerRefs: { type: 'array', items: { type: 'string' } },
            titleContains: { type: 'string' }
          },
          additionalProperties: false
        }
      },
      required: ['mode', 'layerId'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const mode = asNonEmptyString(rec?.mode);
      const layerId = asNonEmptyString(rec?.layerId);
      if (!mode || !layerId) {
        recordMetric(workshopDefineLayerTool, startedAt, false, 'missing mode or layerId');
        return JSON.stringify({ ok: false, error: 'mode and layerId are required' });
      }
      const activeSubject = deps.getActiveSubject();
      const grant = deps.getActiveGrant(activeSubject);
      if (!grant) {
        recordMetric(workshopDefineLayerTool, startedAt, false, 'revoked');
        return JSON.stringify({ ok: false, error: { code: 'revoked', message: 'Subject not authorized' } });
      }
      if (mode === 'personal-delete') {
        const delRes = deps.layerOps.deletePersonalLayer(activeSubject, grant.accessEpoch, grant.generation, layerId);
        if (delRes.ok) deps.layerOps.notifyLayersChanged?.(activeSubject);
        recordMetric(workshopDefineLayerTool, startedAt, delRes.ok, `delete ${layerId}`);
        return JSON.stringify(delRes.ok ? { ok: true, mode, layerId, deleted: delRes.value.deleted } : delRes);
      }

      const spec: CustomLayerSpec = Object.freeze({
        layerId,
        version: '1',
        title: asNonEmptyString(rec?.title) ?? layerId,
        ...(asNonEmptyString(rec?.description) ? { description: asNonEmptyString(rec?.description)! } : {}),
        presentation: (asNonEmptyString(rec?.presentation) ?? 'timeline-track') as CustomLayerSpec['presentation'],
        defaultVisible: typeof rec?.defaultVisible === 'boolean' ? rec.defaultVisible : true,
        order: typeof rec?.order === 'number' && Number.isFinite(rec.order) ? rec.order : 50,
        groupKey: 'custom-layers',
        filter: (asRecord(rec?.filter) ?? {}) as CustomLayerSpec['filter']
      });

      const valid = validateCustomLayerSpec(spec);
      if (!valid.ok) {
        recordMetric(workshopDefineLayerTool, startedAt, false, valid.reason);
        return JSON.stringify({ ok: false, error: { code: 'invalid-data', reason: valid.reason, path: valid.path } });
      }

      if (mode === 'personal-save') {
        const saved = deps.layerOps.upsertPersonalLayer(activeSubject, grant.accessEpoch, grant.generation, spec);
        if (!saved.ok) {
          recordMetric(workshopDefineLayerTool, startedAt, false, saved.error.code);
          return JSON.stringify(saved);
        }
        deps.layerOps.notifyLayersChanged?.(activeSubject);
        const projected = deps.layerOps.projectSubjectLayers(activeSubject, grant.accessEpoch, grant.generation);
        const hit = projected.ok ? projected.value.find(l => l.layerId === layerId) : undefined;
        recordMetric(
          workshopDefineLayerTool,
          startedAt,
          true,
          `personal-save ${layerId} (${hit?.itemCount ?? 0} items)`
        );
        return JSON.stringify({
          ok: true,
          mode,
          savedTo: 'personal-sqlite',
          layer: spec,
          preview: hit ? { itemCount: hit.itemCount, sampleItems: hit.items.slice(0, 5) } : null
        });
      }

      const preview = deps.layerOps.previewEnterpriseLayer(activeSubject, grant.accessEpoch, grant.generation, spec);
      recordMetric(
        workshopDefineLayerTool,
        startedAt,
        true,
        `enterprise-preview ${layerId} (${preview?.itemCount ?? 0} items)`
      );
      return JSON.stringify({
        ok: true,
        mode,
        requiresExternalApprovalToPublishEnterprise: true,
        layerCandidate: spec,
        preview: preview ? { itemCount: preview.itemCount, sampleItems: preview.items.slice(0, 5) } : null
      });
    }
  });

  // 8. NEW `worknerve_workshop_evolve` (Closes P0-2.3 & P0-5: ED-07 triage, J02-A KnowledgeGuard, Update Plan, Intranet Rebind & Safe Rollback!)
  const evolveDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopEvolveTool,
    host: 'independent',
    description:
      'Enterprise Adapter Day-2 evolution & governance tool. Supports actions: ' +
      '"list-open-feedback" (open ED-07 feedback_triage records + active/pending-verification KnowledgeGuard quarantines), ' +
      '"plan-update" (compare candidate manifest against installed manifest via planWorkshopUpdate), ' +
      '"rebind-intranet" (apply intranet host/URL/version overrides via rebindSubstrateForIntranet), ' +
      '"validate-rollback" (list archived SQLite manifests & verify safe rollback target via validateSafeRollback), and ' +
      '"recover-quarantine" (explicitly verify & resolve a KnowledgeGuard quarantine per J02-A). Never self-approves.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list-open-feedback',
            'plan-update',
            'rebind-intranet',
            'validate-rollback',
            'recover-quarantine'
          ],
          description: 'Evolution or governance operation to execute.'
        },
        includeResolved: {
          type: 'boolean',
          description: 'For list-open-feedback: include already-resolved feedback and quarantines when true.'
        },
        manifestPath: {
          type: 'string',
          description: 'For plan-update or rebind-intranet: path to candidate or draft manifest.json.'
        },
        manifest: {
          type: 'object',
          description: 'For plan-update or rebind-intranet: inline candidate or draft manifest object.'
        },
        overrides: {
          type: 'object',
          description: 'For rebind-intranet: IntranetRebindOverrides ({ packageVersion?, instances, evidenceRefs?, calendarPolicy? }).',
          properties: {
            packageVersion: { type: 'string' },
            instances: {},
            evidenceRefs: { type: 'array', items: { type: 'string' } },
            calendarPolicy: { type: 'object' }
          },
          required: ['instances'],
          additionalProperties: false
        },
        outputName: {
          type: 'string',
          description: 'For rebind-intranet: optional artifact subdirectory under workshop-artifacts/.'
        },
        targetDigest: {
          type: 'string',
          description: 'For validate-rollback: target sha256:<hex> digest to validate (defaults to latest previous approved digest).'
        },
        groupKey: {
          type: 'string',
          description: 'For recover-quarantine: quarantined groupKey to verify and resolve.'
        },
        note: {
          type: 'string',
          description: 'For recover-quarantine: verification or resolution note.'
        }
      },
      required: ['action'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      const action = asNonEmptyString(rec?.action);
      if (!action) {
        recordMetric(workshopEvolveTool, startedAt, false, 'missing action');
        return JSON.stringify({ ok: false, error: 'action is required' });
      }

      const loadInputManifest = (): Readonly<{ ok: true; manifest: TrustedAssetPackageManifest } | { ok: false; error: string }> => {
        const mPath = asNonEmptyString(rec?.manifestPath);
        let candidate: unknown;
        if (mPath) {
          if (!existsSync(mPath)) {
            return { ok: false, error: `Manifest file not found: ${mPath}` };
          }
          try {
            candidate = JSON.parse(readFileSync(mPath, 'utf8'));
          } catch {
            return { ok: false, error: `Invalid JSON in manifestPath: ${mPath}` };
          }
        } else if (asRecord(rec?.manifest)) {
          candidate = rec?.manifest;
        }
        if (!candidate) {
          return { ok: false, error: 'manifestPath or manifest object is required' };
        }
        const secretHit = findForbiddenSecretPath(candidate);
        if (secretHit) {
          return { ok: false, error: `Forbidden inline secret in manifest at ${secretHit}` };
        }
        const valid = validateAssetPackageManifest(candidate);
        if (!valid.ok) {
          return { ok: false, error: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason };
        }
        return { ok: true, manifest: candidate as TrustedAssetPackageManifest };
      };

      try {
        if (action === 'list-open-feedback') {
          const includeResolved = rec?.includeResolved === true;
          const installed = deps.getInstalledEnterprisePackage();
          const rawFeedback = deps.evolutionOps?.listFeedbackRecords?.({ includeResolved }) ?? [];
          const rawQuarantines = deps.evolutionOps?.listQuarantines?.({ includeResolved }) ?? [];

          const openFeedback = includeResolved
            ? rawFeedback
            : rawFeedback.filter((f: any) => f && f.status !== 'resolved' && f.category !== 'personal-preference');
          const quarantines = includeResolved
            ? rawQuarantines
            : rawQuarantines.filter((q: any) => q && q.status !== 'resolved');

          recordMetric(
            workshopEvolveTool,
            startedAt,
            true,
            `list-open-feedback (${openFeedback.length} feedback, ${quarantines.length} quarantines)`
          );
          return JSON.stringify({
            ok: true,
            action,
            installedPackage: installed
              ? {
                  packageId: installed.manifest.packageId,
                  packageVersion: installed.manifest.packageVersion,
                  digest: installed.digest
                }
              : null,
            availableGroupKeys: collectAvailableGroupKeys(installed?.manifest),
            openFeedback,
            quarantines
          });
        }

        if (action === 'plan-update') {
          const installed = deps.getInstalledEnterprisePackage();
          if (!installed) {
            recordMetric(workshopEvolveTool, startedAt, false, 'not-installed');
            return JSON.stringify({
              ok: false,
              error: { code: 'not-installed', message: 'No installed enterprise adapter baseline to compare against' }
            });
          }
          const loaded = loadInputManifest();
          if (!loaded.ok) {
            recordMetric(workshopEvolveTool, startedAt, false, loaded.error);
            return JSON.stringify({ ok: false, error: { code: 'invalid-data', message: loaded.error } });
          }
          const plan = planWorkshopUpdate(installed.manifest, loaded.manifest);
          const nextDigest = await computeManifestDigest(loaded.manifest);
          recordMetric(workshopEvolveTool, startedAt, true, `plan-update ${plan.updateType}`);
          return JSON.stringify({
            ok: true,
            action,
            baseline: {
              packageId: installed.manifest.packageId,
              packageVersion: installed.manifest.packageVersion,
              digest: installed.digest
            },
            candidate: {
              packageId: loaded.manifest.packageId,
              packageVersion: loaded.manifest.packageVersion,
              digest: nextDigest
            },
            plan
          });
        }

        if (action === 'rebind-intranet') {
          const rawOverrides = asRecord(rec?.overrides);
          if (!rawOverrides || rawOverrides.instances === undefined) {
            recordMetric(workshopEvolveTool, startedAt, false, 'missing overrides.instances');
            return JSON.stringify({
              ok: false,
              error: { code: 'invalid-data', message: 'overrides.instances is required for rebind-intranet' }
            });
          }
          let draftManifest: TrustedAssetPackageManifest | undefined;
          if (asNonEmptyString(rec?.manifestPath) || asRecord(rec?.manifest)) {
            const loaded = loadInputManifest();
            if (!loaded.ok) {
              recordMetric(workshopEvolveTool, startedAt, false, loaded.error);
              return JSON.stringify({ ok: false, error: { code: 'invalid-data', message: loaded.error } });
            }
            draftManifest = loaded.manifest;
          } else {
            draftManifest = deps.getInstalledEnterprisePackage()?.manifest;
          }
          if (!draftManifest) {
            recordMetric(workshopEvolveTool, startedAt, false, 'missing draft manifest');
            return JSON.stringify({
              ok: false,
              error: {
                code: 'invalid-data',
                message: 'Provide manifestPath/manifest or install an enterprise package before calling rebind-intranet'
              }
            });
          }

          const rebound = await rebindSubstrateForIntranet(
            draftManifest,
            rawOverrides as unknown as IntranetRebindOverrides
          );
          if (!rebound.ok) {
            recordMetric(workshopEvolveTool, startedAt, false, rebound.error.message ?? rebound.error.code);
            return JSON.stringify({ ok: false, error: rebound.error });
          }

          const safeDirName = (
            asNonEmptyString(rec?.outputName) ??
            `${rebound.value.manifest.packageId}-${rebound.value.manifest.packageVersion}-intranet`
          ).replace(/[^A-Za-z0-9._-]/g, '_');
          const outDir = join(deps.artifactOutputDir, safeDirName);
          mkdirSync(outDir, { recursive: true });
          const manifestPath = join(outDir, 'manifest.json');
          const digestPath = join(outDir, 'digest.sha256');
          writeFileSync(manifestPath, JSON.stringify(rebound.value.manifest, null, 2) + '\n', 'utf8');
          writeFileSync(digestPath, rebound.value.digest + '\n', 'utf8');

          deps.onArtifactProduced?.(Object.freeze({
            packageId: rebound.value.manifest.packageId,
            packageVersion: rebound.value.manifest.packageVersion,
            digest: rebound.value.digest,
            manifestPath,
            producedAt: nowIso()
          }));

          recordMetric(
            workshopEvolveTool,
            startedAt,
            true,
            `rebind-intranet (${rebound.value.reboundInstances.length} instances)`
          );
          return JSON.stringify({
            ok: true,
            action,
            status: 'candidate-unapproved',
            requiresExternalApproval: true,
            previousDraftDigest: rebound.value.previousDraftDigest,
            digest: rebound.value.digest,
            digestChanged: rebound.value.digestChanged,
            manifestPath,
            reboundInstances: rebound.value.reboundInstances,
            declaredTargetVersions: rebound.value.declaredTargetVersions
          });
        }

        if (action === 'validate-rollback') {
          const activePkg = deps.getInstalledEnterprisePackage();
          const historyRows = deps.evolutionOps?.listAssetHistory?.() ?? [];
          const knownBad = new Set<string>();
          const history: RollbackHistoryEntry[] = historyRows.map(row => {
            if (row.knownBad) knownBad.add(row.digest);
            return Object.freeze({
              packageId: row.packageId,
              packageVersion: row.packageVersion,
              digest: row.digest,
              approvedBy: row.approvedBy,
              approvedAt: row.approvedAt,
              revoked: Boolean(row.revoked),
              brokenInterpretation: Boolean(row.knownBad)
            });
          });

          const archivedHistory = historyRows.map(row => ({
            packageId: row.packageId,
            packageVersion: row.packageVersion,
            scope: row.scope ?? 'enterprise',
            digest: row.digest,
            approvedBy: row.approvedBy,
            approvedAt: row.approvedAt,
            revoked: Boolean(row.revoked),
            knownBad: Boolean(row.knownBad),
            active: Boolean(activePkg && activePkg.digest === row.digest),
            archivedManifestAvailable: deps.evolutionOps?.hasArchivedManifest
              ? deps.evolutionOps.hasArchivedManifest(row.digest)
              : true
          }));

          let targetDigest = asNonEmptyString(rec?.targetDigest);
          if (!targetDigest) {
            for (let i = archivedHistory.length - 1; i >= 0; i -= 1) {
              const candidate = archivedHistory[i]!;
              if (candidate.scope !== 'enterprise' || candidate.active || candidate.revoked || candidate.knownBad) {
                continue;
              }
              if (candidate.archivedManifestAvailable) {
                targetDigest = candidate.digest;
                break;
              }
            }
          }

          if (!targetDigest) {
            recordMetric(workshopEvolveTool, startedAt, true, 'validate-rollback (no previous target)');
            return JSON.stringify({
              ok: true,
              action,
              canRollback: false,
              reason: 'No previous approved enterprise package available for rollback',
              activeDigest: activePkg?.digest ?? null,
              archivedHistory
            });
          }

          const verdict = validateSafeRollback(targetDigest, history, knownBad, {
            ...(activePkg
              ? { currentDigest: activePkg.digest, requiredPackageId: activePkg.manifest.packageId }
              : {})
          });
          const hasArchive = deps.evolutionOps?.hasArchivedManifest
            ? deps.evolutionOps.hasArchivedManifest(targetDigest)
            : true;

          recordMetric(
            workshopEvolveTool,
            startedAt,
            true,
            `validate-rollback ${verdict.allowed && hasArchive ? 'allowed' : 'rejected'}`
          );
          return JSON.stringify({
            ok: true,
            action,
            targetDigest,
            canRollback: verdict.allowed && hasArchive,
            archivedManifestAvailable: hasArchive,
            verdict,
            activeDigest: activePkg?.digest ?? null,
            archivedHistory
          });
        }

        if (action === 'recover-quarantine') {
          const groupKey = asNonEmptyString(rec?.groupKey);
          if (!groupKey) {
            recordMetric(workshopEvolveTool, startedAt, false, 'missing groupKey');
            return JSON.stringify({
              ok: false,
              error: { code: 'invalid-data', message: 'groupKey is required for recover-quarantine' }
            });
          }
          if (!deps.evolutionOps?.recoverQuarantinedGroup) {
            recordMetric(workshopEvolveTool, startedAt, false, 'recover hook unavailable');
            return JSON.stringify({
              ok: false,
              error: { code: 'unsupported', message: 'Quarantine recovery service is not wired on this host' }
            });
          }
          const outcome = await deps.evolutionOps.recoverQuarantinedGroup({
            groupKey,
            ...(asNonEmptyString(rec?.note) ? { note: asNonEmptyString(rec?.note)! } : {}),
            subject: deps.getActiveSubject()
          });
          const ok = outcome.ok !== false;
          recordMetric(workshopEvolveTool, startedAt, ok, `recover-quarantine ${groupKey}`);
          return JSON.stringify({
            ok,
            action,
            groupKey,
            ...outcome
          });
        }

        recordMetric(workshopEvolveTool, startedAt, false, `unknown action ${action}`);
        return JSON.stringify({ ok: false, error: `Unsupported action: ${action}` });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        recordMetric(workshopEvolveTool, startedAt, false, msg.slice(0, 120));
        return JSON.stringify({ ok: false, error: msg });
      }
    }
  });

  // 11. `worknerve_workshop_publish` (R2-14 Controlled Publish Gate proposal -> DockPublishGateCard)
  const publishDef: DshWorkshopToolDefinition = Object.freeze({
    name: workshopPublishTool,
    host: 'independent',
    description:
      'Propose a Zero-Secret controlled Git publish ("create-and-push" or "branch-and-mr") for the trusted Workshop adapter repository. Scans every file for secrets, locks full-tree repoTreeDigest + manifestDigest in a 5-minute single-use ProposalEnvelope, and emits the publish-gate event so DockPublishGateCard pops up for explicit local owner confirmation. NEVER pushes without human confirmation.',
    parameters: {
      type: 'object',
      properties: {
        repoDir: {
          type: 'string',
          description: 'Optional adapter repository directory (defaults to the active trusted Workshop workspace CWD).'
        },
        remoteUrl: {
          type: 'string',
          description: 'Target Git remote URL (https://, http://, ssh://, or git@host:owner/repo; no embedded credentials).'
        },
        projectPath: {
          type: 'string',
          description: 'Target repository project path (e.g. "platform/acme-adapter").'
        },
        mode: {
          type: 'string',
          enum: ['create-and-push', 'branch-and-mr'],
          description: 'Publish mode: create-and-push (create remote repo if missing and push) or branch-and-mr.'
        },
        branchName: {
          type: 'string',
          description: 'Source/target branch name to commit and push (e.g. "main" or "chore/adapter-1.1.0").'
        },
        targetBranch: {
          type: 'string',
          description: 'Merge target branch (defaults to "main").'
        },
        version: {
          type: 'string',
          description: 'Adapter package version being published (e.g. "1.0.0").'
        },
        spaceId: {
          type: 'string',
          description: 'Optional target spaceId (defaults to "s_root").'
        },
        sessionId: {
          type: 'string',
          description: 'Optional originating DSH sessionId.'
        }
      },
      required: ['remoteUrl', 'projectPath', 'mode', 'branchName', 'version'],
      additionalProperties: false
    },
    output: {
      schema: { type: 'string' },
      render: renderStringToolOutput
    },
    async execute(args: unknown) {
      const startedAt = Date.now();
      const rec = asRecord(args);
      if (!deps.publishGate) {
        recordMetric(workshopPublishTool, startedAt, false, 'publishGate unavailable');
        return JSON.stringify({
          ok: false,
          error: { code: 'unsupported', message: 'Controlled publish gate is not wired on this host' }
        });
      }
      const subject = deps.getActiveSubject();
      const grant = deps.getActiveGrant(subject);
      if (!grant) {
        recordMetric(workshopPublishTool, startedAt, false, 'subject not authorized');
        return JSON.stringify({
          ok: false,
          error: { code: 'forbidden', message: 'Authenticated local subject grant is required to propose publish' }
        });
      }
      const repoDir = asNonEmptyString(rec?.repoDir) ?? resolveActiveWorkflowCwd();
      const remoteUrl = asNonEmptyString(rec?.remoteUrl);
      const projectPath = asNonEmptyString(rec?.projectPath);
      const rawMode = asNonEmptyString(rec?.mode);
      const branchName = asNonEmptyString(rec?.branchName);
      const targetBranch = asNonEmptyString(rec?.targetBranch) ?? 'main';
      const version = asNonEmptyString(rec?.version);
      if (!repoDir || !remoteUrl || !projectPath || !branchName || !version || (rawMode !== 'create-and-push' && rawMode !== 'branch-and-mr')) {
        recordMetric(workshopPublishTool, startedAt, false, 'invalid args');
        return JSON.stringify({
          ok: false,
          error: {
            code: 'invalid-data',
            message: 'repoDir (or active Workshop workspace), remoteUrl, projectPath, mode ("create-and-push" | "branch-and-mr"), branchName, and version are required'
          }
        });
      }

      try {
        const res = await deps.publishGate.proposePublish({
          subject,
          authGeneration: grant.generationNumber,
          ...(asNonEmptyString(rec?.spaceId) ? { spaceId: asNonEmptyString(rec?.spaceId)! } : {}),
          ...(asNonEmptyString(rec?.sessionId) ? { sessionId: asNonEmptyString(rec?.sessionId)! } : {}),
          repoDir,
          remoteUrl,
          projectPath,
          mode: rawMode,
          branchName,
          targetBranch,
          version
        });
        if (!res.ok) {
          recordMetric(workshopPublishTool, startedAt, false, res.error.code);
          return JSON.stringify({ ok: false, error: res.error });
        }
        deps.emitPublishGateProposal?.({ subject, proposal: res.proposal });
        recordMetric(workshopPublishTool, startedAt, true, `${rawMode} ${projectPath}@${version}`);
        return JSON.stringify({
          ok: true,
          requiresHumanConfirmation: true,
          proposal: res.proposal
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        recordMetric(workshopPublishTool, startedAt, false, msg.slice(0, 120));
        return JSON.stringify({ ok: false, error: { code: 'publish-propose-failed', message: msg } });
      }
    }
  });

  const tools: DshWorkshopToolDefinition[] = [
    workflowDef,
    discoverDef,
    probeSourceDef,
    requestProbeCredentialDef,
    probePortalDef,
    probeBrowserDef,
    assembleAdapterDef,
    buildAdapterDef,
    previewCandidateDef,
    defineLayerDef,
    evolveDef,
    publishDef
  ];

  // Optional backwards-compatible post-install query tool (`worknerve_enterprise_workshop`)
  if (deps.executeNativeCommand) {
    const allowedLiveActions = new Set([
      'status',
      'skills',
      'standards',
      'todo',
      'layers',
      'onboarding',
      'check',
      'sync'
    ] as const);
    tools.push(Object.freeze({
      name: enterpriseWorkshopTool,
      host: 'independent',
      description:
        'Read-only post-install enterprise adapter query tool (status, skills, standards, todo, layers, onboarding, check, sync). Never approves digests, installs packages, writes credentials, or mutates external platforms.',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            enum: ['status', 'skills', 'standards', 'todo', 'layers', 'onboarding', 'check', 'sync']
          }
        },
        required: ['command'],
        additionalProperties: false
      },
      output: {
        schema: { type: 'string' },
        render: renderStringToolOutput
      },
      async execute(args: unknown) {
        const startedAt = Date.now();
        const rec = asRecord(args);
        const cmd = asNonEmptyString(rec?.command) as
          | 'status'
          | 'skills'
          | 'standards'
          | 'todo'
          | 'layers'
          | 'onboarding'
          | 'check'
          | 'sync'
          | undefined;
        if (!cmd || !allowedLiveActions.has(cmd)) {
          recordMetric(enterpriseWorkshopTool, startedAt, false, 'invalid command');
          return 'Unsupported command. Use one of: status, skills, standards, todo, layers, onboarding, check, sync.';
        }
        const out = await deps.executeNativeCommand!(cmd);
        recordMetric(enterpriseWorkshopTool, startedAt, true, cmd);
        return out;
      }
    }));
  }

  return Object.freeze(tools.map(guardToolDefinition));
}

/**
 * Registers all Workshop LLM tools on `targetCtx` (scoping disposers to
 * `targetCtx.effect` so disabling `@worknerve/dsh-workshop-plugin` in DSH
 * cleanly unregisters every Workshop builder/evolution tool immediately).
 */
export function registerWorkshopTools(
  targetCtx: any,
  deps: WorkshopToolsDeps,
  toolsService?: Readonly<{ register: (def: DshWorkshopToolDefinition) => unknown }>,
  onDisposer?: (dispose: () => void) => void
): readonly DshWorkshopToolDefinition[] {
  const registrar = toolsService ?? targetCtx?.tools;
  const definitions = createWorkshopTools(deps);
  if (!registrar || typeof registrar.register !== 'function') {
    return definitions;
  }

  for (const def of definitions) {
    const disposer = registrar.register(def);
    const cleanup =
      typeof disposer === 'function'
        ? disposer
        : disposer && typeof (disposer as { dispose?: () => void }).dispose === 'function'
          ? () => (disposer as { dispose: () => void }).dispose()
          : undefined;
    if (cleanup) {
      let called = false;
      const onceCleanup = () => {
        if (called) return;
        called = true;
        cleanup();
      };
      onDisposer?.(onceCleanup);
      if (typeof targetCtx?.effect === 'function') {
        targetCtx.effect(() => onceCleanup);
      }
    }
  }

  return definitions;
}
