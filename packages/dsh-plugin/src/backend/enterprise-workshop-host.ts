// Compatibility & Legacy Combined Operator Host Facade (`dist/enterprise-workshop/host.js`, ADR-0005).
// Composes lean `createEnterpriseRuntimeHost` (`./enterprise-runtime/runtime-host.ts`) and, when
// `role !== 'workbench'`, immediately activates `createWorkshopExtension` (`./dsh-workshop-plugin.ts`).
// Everyday `@worknerve/dsh-plugin` (`dsh-unified-host.ts`) does NOT import this file!

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compileDeclarativeEndpoints, createConfluencePlugin, createGitHubPlugin, createGitLabPlugin,
  createICalendarPlugin, createJenkinsPlugin, createJsonPortalPlugin, createMattermostPlugin,
  resolveConfiguredPortalPlugins, type DeclarativeEndpointSpec,
  type DeclarativeInstanceEndpointSpec, type JsonPortalPluginOptions
} from '@worknerve/core/structure';
import { createWorkshopExtension } from './dsh-workshop-plugin.ts';
import {
  BUNDLED_WORKNERVE_SKILLS, ENTERPRISE_OFFLINE_MODEL, ENTERPRISE_OFFLINE_PROVIDER,
  connectSourceTool, createEnterpriseRuntimeHost, createInstalledOfflineTrial,
  discoverBundledSkills, enterpriseBasePath, enterpriseWorkshopTool, formatHelpLines,
  formatOnboardingLines, formatSkillsLines, formatStandardsLines, formatTodoLines,
  inject, isCanonicalPathContained, loadEndpointsConfigFromEnv, name, parseEnterpriseIntent,
  parseSkillFrontmatter, readVerifiedBundledSkillFile, renderChatLines, resolveDefaultSubject,
  resolveDefaultWorkNervePaths, sourcesStatusTool, summarizeCorrelationGraph,
  type ApprovalRequestPayload, type AttachEnterpriseWorkshopOptions, type BatchConnectResultItem,
  type BundledSkillDescriptor, type BundledSkillFrontmatter, type BundledSkillName,
  type BundledSkillReference, type BundledSkillsDiscovery, type CredentialPromptPayload,
  type EnterpriseBridgeEvent, type EnterpriseIntent, type EnterpriseIntentAction,
  type EnterpriseIpcChannel, type EnterpriseNativeTurnRequest, type EnterpriseOfflineTrialFactory,
  type EnterpriseStandardSummary, type EnterpriseTopologyHint, type EnterpriseWorkbenchBridge,
  type EnterpriseWorkshopHostDeps, type EnterpriseWorkshopOverview, type HostFsOps,
  type HostPathOps, type LocalAuthDetectionItem, type MultiHopChainSummary,
  type PersistedSessionBindingRecord, type SourceReachabilityEntry, type SourceSyncStateSnapshot,
  type SummarizedCorrelationGraph, type WorkshopProbePortalInput, type WorkspaceGitActivity,
  type WorkspaceGitInfo
} from './enterprise-runtime/runtime-host.ts';
import { parseIcsWithIcalJs } from './icalendar.ts';
import {
  workshopAssembleAdapterTool, workshopBuildAdapterTool, workshopDefineLayerTool,
  workshopDiscoverTool, workshopEvolveTool, workshopPreviewCandidateTool,
  workshopProbeBrowserTool, workshopProbePortalTool
} from './workshop-plugin/workshop-tools.ts';

export {
  BUNDLED_WORKNERVE_SKILLS, ENTERPRISE_OFFLINE_MODEL, ENTERPRISE_OFFLINE_PROVIDER,
  compileDeclarativeEndpoints, connectSourceTool, createJsonPortalPlugin, discoverBundledSkills,
  enterpriseBasePath, enterpriseWorkshopTool, formatHelpLines, formatOnboardingLines,
  formatSkillsLines, formatStandardsLines, formatTodoLines, inject, isCanonicalPathContained,
  name, parseEnterpriseIntent, parseSkillFrontmatter, readVerifiedBundledSkillFile,
  renderChatLines, resolveConfiguredPortalPlugins, resolveDefaultSubject,
  resolveDefaultWorkNervePaths, sourcesStatusTool, summarizeCorrelationGraph,
  workshopAssembleAdapterTool, workshopBuildAdapterTool, workshopDefineLayerTool,
  workshopDiscoverTool, workshopEvolveTool, workshopPreviewCandidateTool,
  workshopProbeBrowserTool, workshopProbePortalTool,
  type ApprovalRequestPayload, type AttachEnterpriseWorkshopOptions, type BatchConnectResultItem,
  type BundledSkillDescriptor, type BundledSkillFrontmatter, type BundledSkillName,
  type BundledSkillReference, type BundledSkillsDiscovery, type CredentialPromptPayload,
  type DeclarativeEndpointSpec, type DeclarativeInstanceEndpointSpec, type EnterpriseBridgeEvent,
  type EnterpriseIntent, type EnterpriseIntentAction, type EnterpriseIpcChannel,
  type EnterpriseNativeTurnRequest, type EnterpriseOfflineTrialFactory, type EnterpriseStandardSummary,
  type EnterpriseTopologyHint, type EnterpriseWorkbenchBridge, type EnterpriseWorkshopHostDeps,
  type EnterpriseWorkshopOverview, type HostFsOps, type HostPathOps, type JsonPortalPluginOptions,
  type LocalAuthDetectionItem, type MultiHopChainSummary, type PersistedSessionBindingRecord,
  type SourceReachabilityEntry, type SourceSyncStateSnapshot, type SummarizedCorrelationGraph,
  type WorkshopProbePortalInput, type WorkspaceGitActivity, type WorkspaceGitInfo
};

export function createEnterpriseWorkshopHost(deps: EnterpriseWorkshopHostDeps) {
  const runtimeHost = createEnterpriseRuntimeHost(deps);
  const hostRole = deps.role ?? 'unified';
  const log = deps.log ?? ((line: string) => console.log(line));
  return Object.freeze({
    name,
    inject: [...inject],
    async apply(ctx: any, applyOptions?: Readonly<{ suppressReadyLog?: boolean }>): Promise<EnterpriseWorkbenchBridge> {
      const { bridge, runtimeService } = await runtimeHost.applyWithService(ctx, {
        ...applyOptions,
        suppressReadyLog: true
      });
      if (hostRole !== 'workbench') {
        const baseExt = createWorkshopExtension(deps.packageRootDir);
        await runtimeService.activateWorkshop(ctx, {
          ...baseExt,
          ...(deps.skillsDir ? { skillsDir: deps.skillsDir } : {}),
          ...(deps.cliScriptPath ? { cliScriptPath: deps.cliScriptPath } : {})
        });
      }
      if (!applyOptions?.suppressReadyLog) {
        log('WORKNERVE_DSH_WORKBENCH_READY');
      }
      return bridge;
    }
  });
}

export async function attachEnterpriseWorkshop(
  ctx: any,
  applyOptions?: AttachEnterpriseWorkshopOptions
): Promise<EnterpriseWorkbenchBridge> {
  const packageRootDir = dirname(fileURLToPath(import.meta.url));
  const configuredSkills = applyOptions?.skillsDir || process.env.WORKNERVE_ENTERPRISE_SKILLS_DIR;
  const skillsDir = typeof configuredSkills === 'string' && configuredSkills.trim().length > 0 ? configuredSkills : join(packageRootDir, 'skills');
  const dshHome = process.env.DSH_HOME || process.env.TEMP || process.cwd();
  const llmMode = applyOptions?.llmMode ?? (process.env.WORKNERVE_ENTERPRISE_LLM_MODE === 'live' ? 'live' : 'offline');
  const endpointsConfig = loadEndpointsConfigFromEnv();
  const host = createEnterpriseWorkshopHost({
    businessDbPath: applyOptions?.businessDbPath || process.env.WORKNERVE_ENTERPRISE_DB || join(dshHome, 'enterprise-adapter.sqlite'),
    credentialDbPath: applyOptions?.credentialDbPath || process.env.WORKNERVE_ENTERPRISE_CRED_DB || join(dshHome, 'personal-credentials.sqlite'),
    skillsDir,
    packageRootDir: configuredSkills ? undefined : packageRootDir,
    artifactOutputDir: applyOptions?.artifactOutputDir || process.env.WORKNERVE_ENTERPRISE_ARTIFACT_DIR || join(dshHome, 'documents', 'workshop-artifacts'),
    cliScriptPath: applyOptions?.cliScriptPath || process.env.WORKNERVE_ENTERPRISE_CLI_SCRIPT || undefined,
    nodeExecutablePath: applyOptions?.nodeExecutablePath || process.env.WORKNERVE_ENTERPRISE_NODE_BIN || undefined,
    defaultSubject: resolveDefaultSubject(applyOptions?.defaultSubject),
    llmMode,
    ...(applyOptions?.role ? { role: applyOptions.role } : {}),
    ...(typeof applyOptions?.syncIntervalSec === 'number' ? { syncIntervalSec: applyOptions.syncIntervalSec } : {}),
    trace: applyOptions?.trace ?? (process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1'),
    endpointsConfig,
    plugins: [
      createConfluencePlugin(), createGitLabPlugin(), createJenkinsPlugin(),
      createICalendarPlugin({ parseFeed: parseIcsWithIcalJs }), createGitHubPlugin(),
      createMattermostPlugin(), ...resolveConfiguredPortalPlugins(endpointsConfig)
    ],
    createOfflineTrial: llmMode === 'offline' ? createInstalledOfflineTrial : undefined,
    ipc: {
      connected: () => Boolean(process.connected && typeof process.send === 'function'),
      onMessage: listener => process.on('message', listener),
      offMessage: listener => process.off('message', listener),
      send: message => { if (process.connected && typeof process.send === 'function') process.send(message); }
    }
  });
  return host.apply(ctx, applyOptions);
}

export async function apply(ctx: any): Promise<void> {
  await attachEnterpriseWorkshop(ctx);
}
