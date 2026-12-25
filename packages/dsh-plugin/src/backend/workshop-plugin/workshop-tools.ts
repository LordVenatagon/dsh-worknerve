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
  summarizeWorkshopPortalProbe,
  type CdpCapturedHostCookies,
  type WorkshopPortalProbeInput
} from './cdp-explorer.ts';
import {
  compileAndLoadL2CustomModules,
  type LoadedL2CustomPlugin
} from './l2-hot-loader.ts';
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
export const workshopProbePortalTool = 'worknerve_workshop_probe_portal';
export const workshopProbeBrowserTool = 'worknerve_workshop_probe_browser';
export const workshopAssembleAdapterTool = 'worknerve_workshop_assemble_adapter';
export const workshopBuildAdapterTool = 'worknerve_workshop_build_adapter';
export const workshopPreviewCandidateTool = 'worknerve_workshop_preview_candidate';
export const workshopDefineLayerTool = 'worknerve_workshop_define_layer';
export const workshopEvolveTool = 'worknerve_workshop_evolve';

export const WORKSHOP_TOOL_NAMES = Object.freeze([
  workshopWorkflowTool,
  workshopDiscoverTool,
  workshopProbePortalTool,
  workshopProbeBrowserTool,
  workshopAssembleAdapterTool,
  workshopBuildAdapterTool,
  workshopPreviewCandidateTool,
  workshopDefineLayerTool,
  workshopEvolveTool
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
  runBrowserProbe?: (input: WorkshopPortalProbeInput) => Promise<Readonly<Record<string, unknown>>>;
  onLocalCookieCaptured?: (host: string, cookie: CdpCapturedHostCookies) => void;
  hasLocalCookieForHost?: (host: string) => boolean;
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
  onWorkflowChanged?: (workspaceCwd: string, workflow: ReconciledWorkshopWorkflowState) => void;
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
    if (deps.runBrowserProbe) {
      return deps.runBrowserProbe(input);
    }
    return summarizeWorkshopPortalProbe(input, {
      ...(deps.onLocalCookieCaptured ? { onLocalCookieCaptured: deps.onLocalCookieCaptured } : {}),
      ...(deps.hasLocalCookieForHost ? { hasLocalCookieForHost: deps.hasLocalCookieForHost } : {})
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
      deps.onWorkflowChanged?.(cwd, reconciled);
    } catch {
      /* auto-checkpoint is non-fatal if synthetic test workspace is read-only */
    }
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
              status: { type: 'string', enum: ['selected', 'probed', 'excluded'] }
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
          description: '2-4 concise numbered choices (< 14 chars label; Option 1 recommended).',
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
        deps.onWorkflowChanged?.(cwd, reconciled);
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
        starterBaseTemplate: BASE_ENTERPRISE_ADAPTER_TEMPLATE,
        currentInstalledAdapter: deps.getInstalledAdapterDetails(),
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
          'public.gitlab': { project: '<owner/repo>', projects: ['<owner/repo-a>', '<owner/repo-b>'], baseUrl: 'https://gitlab.corp.internal' },
          'public.jenkins': { job: '<job-or-folder/job>', jobs: ['pay-sit', 'pay-prod'], baseUrl: 'https://jenkins.corp.internal' },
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
        autoCheckpointWorkflow({
          action: 'update',
          stage: 'S1_PROBE',
          advanceOnly: true,
          mergeTargets: true,
          selectedTargets: [
            {
              label: asNonEmptyString(rec?.label) ?? probeHost,
              platform: 'portal',
              ...(sanitizeWorkflowBaseUrl(url) ? { baseUrl: sanitizeWorkflowBaseUrl(url)! } : {}),
              status: 'probed'
            }
          ],
          note: `Probed portal ${probeHost}`
        });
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
        autoCheckpointWorkflow({
          action: 'update',
          stage: 'S1_PROBE',
          advanceOnly: true,
          mergeTargets: true,
          selectedTargets: [
            {
              label: probeHost,
              platform: 'browser-portal',
              ...(sanitizeWorkflowBaseUrl(url) ? { baseUrl: sanitizeWorkflowBaseUrl(url)! } : {}),
              status: 'probed'
            }
          ],
          note: `Probed browser target ${probeHost}`
        });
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
          result.ok && loadedL2.length > 0
            ? {
                ...result,
                data: {
                  ...result.data,
                  hotLoadedL2PluginIds: loadedL2.map(item => item.pluginId)
                }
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

  const tools: DshWorkshopToolDefinition[] = [
    workflowDef,
    discoverDef,
    probePortalDef,
    probeBrowserDef,
    assembleAdapterDef,
    buildAdapterDef,
    previewCandidateDef,
    defineLayerDef,
    evolveDef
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
