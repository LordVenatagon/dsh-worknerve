// Standalone DSH Plugin entry for `@worknerve/dsh-workshop-plugin` (ADR-0005, P1-4).
// Independently installable & toggleable in DSH `插件 -> 已安装插件`:
// physically owns and bundles:
// - Zero-Playwright pure-CDP L0/L1/L2 browser exploration (`./workshop-plugin/cdp-explorer.ts`)
// - L2 custom TS/ESM connector packaging & isolated Holdout validation (`./adapter-packager.ts`)
// - Zero-restart L2 custom module transpilation & in-memory PluginRegistry hot-loader (`./workshop-plugin/l2-hot-loader.ts`)
// - All 8 Workshop LLM tools including `worknerve_workshop_evolve` (`./workshop-plugin/workshop-tools.ts`)
// - Bundled `skills/` (`worknerve-adapter-builder`, `worknerve-adapter-evolution`, `worknerve-member-onboarding`)
//
// Attaches cleanly onto `ctx.worknerveEnterprise.activateWorkshop(ctx, extension)` so
// `@worknerve/dsh-plugin` (`dist/dsh/host.js`) remains a lean everyday workbench runtime.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE_ENTERPRISE_ADAPTER_TEMPLATE,
  listPackagedEnterprisePlugins,
  packageEnterpriseAdapterPlugin,
  registerPluginInDshProfile,
  runIndependentAdapterValidator,
  slugifyPackageId,
  writeAdapterSdkNodeModulesShim
} from './adapter-packager.ts';
import { detectLocalBrowserExecutable } from './enterprise-runtime/auth-b-login.ts';
import {
  cancelAllLiveQrSessions,
  cancelLiveQrSession,
  cancelLiveQrSessionsForSubject,
  captureLoginQrCode,
  executeHeadlessFormLogin,
  exploreTargetWithCdp,
  summarizeWorkshopPortalProbe
} from './workshop-plugin/cdp-explorer.ts';
import { createControlledPublishGate } from './workshop-plugin/controlled-publish-gate.ts';
import {
  compileAndLoadL2CustomModules,
  hotRegisterL2CustomModules
} from './workshop-plugin/l2-hot-loader.ts';
import {
  WORKSHOP_TOOL_NAMES,
  createWorkshopTools,
  registerWorkshopTools,
  type DshWorkshopToolDefinition,
  type WorkshopInlineApprovalRegistration,
  type WorkshopPreviewCandidateOptions,
  type WorkshopToolsDeps,
  type WorkshopWorkspaceGuardResult
} from './workshop-plugin/workshop-tools.ts';
import {
  DEFAULT_WORKSHOP_WORKSPACE_TITLE,
  WORKSHOP_MARKER_FILE,
  WORKSHOP_MARKER_SCHEMA_VERSION,
  buildWorkshopWorkspacePromptContext,
  detectAdapterRepoCandidate,
  ensureDefaultWorkshopWorkspaceDir,
  isTrustedWorkshopPath,
  normalizeWorkspacePath,
  resolveAgentWorkspaceCwd,
  syncAdapterSourcesToWorkspace,
  writeWorkshopWorkspaceMarker,
  type AdapterRepoCandidateDetection,
  type WorkshopPromptContextInput,
  type WorkshopPromptInstalledAdapterSummary,
  type WorkshopPromptQuarantineSummary
} from './workshop-plugin/workshop-workspace-scope.ts';

export const name = '@worknerve/dsh-workshop-plugin';
export const inject: readonly string[] = [];

export type WorkshopCdpExplorerApi = Readonly<{
  detectLocalBrowserExecutable: typeof detectLocalBrowserExecutable;
  exploreTargetWithCdp: typeof exploreTargetWithCdp;
  summarizeWorkshopPortalProbe: typeof summarizeWorkshopPortalProbe;
  executeHeadlessFormLogin: typeof executeHeadlessFormLogin;
  captureLoginQrCode: typeof captureLoginQrCode;
}>;

export type WorkshopHeadlessAuthBridge = Readonly<{
  executeHeadlessFormLogin: typeof executeHeadlessFormLogin;
  captureLoginQrCode: typeof captureLoginQrCode;
  cancelQrSession: typeof cancelLiveQrSession;
  cancelQrSessionsForSubject: typeof cancelLiveQrSessionsForSubject;
  cancelAllQrSessions: typeof cancelAllLiveQrSessions;
}>;

export type WorkshopPackagerApi = Readonly<{
  BASE_ENTERPRISE_ADAPTER_TEMPLATE: typeof BASE_ENTERPRISE_ADAPTER_TEMPLATE;
  slugifyPackageId: typeof slugifyPackageId;
  registerPluginInDshProfile: typeof registerPluginInDshProfile;
  listPackagedEnterprisePlugins: typeof listPackagedEnterprisePlugins;
  runIndependentAdapterValidator: typeof runIndependentAdapterValidator;
  packageEnterpriseAdapterPlugin: typeof packageEnterpriseAdapterPlugin;
  writeAdapterSdkNodeModulesShim: typeof writeAdapterSdkNodeModulesShim;
}>;

export type WorkshopL2HotLoaderApi = Readonly<{
  compileAndLoadL2CustomModules: typeof compileAndLoadL2CustomModules;
  hotRegisterL2CustomModules: typeof hotRegisterL2CustomModules;
}>;

export type WorkshopWorkspaceScopeApi = Readonly<{
  DEFAULT_WORKSHOP_WORKSPACE_TITLE: typeof DEFAULT_WORKSHOP_WORKSPACE_TITLE;
  WORKSHOP_MARKER_FILE: typeof WORKSHOP_MARKER_FILE;
  WORKSHOP_MARKER_SCHEMA_VERSION: typeof WORKSHOP_MARKER_SCHEMA_VERSION;
  normalizeWorkspacePath: typeof normalizeWorkspacePath;
  writeWorkshopWorkspaceMarker: typeof writeWorkshopWorkspaceMarker;
  ensureDefaultWorkshopWorkspaceDir: typeof ensureDefaultWorkshopWorkspaceDir;
  detectAdapterRepoCandidate: typeof detectAdapterRepoCandidate;
  resolveAgentWorkspaceCwd: typeof resolveAgentWorkspaceCwd;
  isTrustedWorkshopPath: typeof isTrustedWorkshopPath;
  buildWorkshopWorkspacePromptContext: typeof buildWorkshopWorkspacePromptContext;
  syncAdapterSourcesToWorkspace: typeof syncAdapterSourcesToWorkspace;
}>;

export type WorkshopExtension = Readonly<{
  pluginName: string;
  packageRootDir: string;
  packageVersion?: string;
  skillsDir?: string;
  cliScriptPath?: string;
  toolNames: readonly string[];
  cdpExplorer: WorkshopCdpExplorerApi;
  headlessAuthBridge: WorkshopHeadlessAuthBridge;
  packager: WorkshopPackagerApi;
  l2HotLoader: WorkshopL2HotLoaderApi;
  workspaceScope: WorkshopWorkspaceScopeApi;
  publishGate: ReturnType<typeof createControlledPublishGate>;
  createWorkshopTools: typeof createWorkshopTools;
  registerWorkshopTools: typeof registerWorkshopTools;
}>;

export {
  DEFAULT_WORKSHOP_WORKSPACE_TITLE,
  WORKSHOP_MARKER_FILE,
  WORKSHOP_MARKER_SCHEMA_VERSION,
  buildWorkshopWorkspacePromptContext,
  detectAdapterRepoCandidate,
  ensureDefaultWorkshopWorkspaceDir,
  isTrustedWorkshopPath,
  normalizeWorkspacePath,
  resolveAgentWorkspaceCwd,
  syncAdapterSourcesToWorkspace,
  writeWorkshopWorkspaceMarker
};

export type {
  AdapterRepoCandidateDetection,
  DshWorkshopToolDefinition,
  WorkshopInlineApprovalRegistration,
  WorkshopPreviewCandidateOptions,
  WorkshopPromptContextInput,
  WorkshopPromptInstalledAdapterSummary,
  WorkshopPromptQuarantineSummary,
  WorkshopToolsDeps,
  WorkshopWorkspaceGuardResult
};

const workshopCdpExplorerApi: WorkshopCdpExplorerApi = Object.freeze({
  detectLocalBrowserExecutable,
  exploreTargetWithCdp,
  summarizeWorkshopPortalProbe,
  executeHeadlessFormLogin,
  captureLoginQrCode
});

const workshopHeadlessAuthBridge: WorkshopHeadlessAuthBridge = Object.freeze({
  executeHeadlessFormLogin,
  captureLoginQrCode,
  cancelQrSession: cancelLiveQrSession,
  cancelQrSessionsForSubject: cancelLiveQrSessionsForSubject,
  cancelAllQrSessions: cancelAllLiveQrSessions
});

const workshopPackagerApi: WorkshopPackagerApi = Object.freeze({
  BASE_ENTERPRISE_ADAPTER_TEMPLATE,
  slugifyPackageId,
  registerPluginInDshProfile,
  listPackagedEnterprisePlugins,
  runIndependentAdapterValidator,
  packageEnterpriseAdapterPlugin,
  writeAdapterSdkNodeModulesShim
});

const workshopL2HotLoaderApi: WorkshopL2HotLoaderApi = Object.freeze({
  compileAndLoadL2CustomModules,
  hotRegisterL2CustomModules
});

const workshopWorkspaceScopeApi: WorkshopWorkspaceScopeApi = Object.freeze({
  DEFAULT_WORKSHOP_WORKSPACE_TITLE,
  WORKSHOP_MARKER_FILE,
  WORKSHOP_MARKER_SCHEMA_VERSION,
  normalizeWorkspacePath,
  writeWorkshopWorkspaceMarker,
  ensureDefaultWorkshopWorkspaceDir,
  detectAdapterRepoCandidate,
  resolveAgentWorkspaceCwd,
  isTrustedWorkshopPath,
  buildWorkshopWorkspacePromptContext,
  syncAdapterSourcesToWorkspace
});

function readPackageVersion(packageRootDir: string): string | undefined {
  const pkgJsonPath = join(packageRootDir, 'package.json');
  if (!existsSync(pkgJsonPath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim().length > 0
      ? parsed.version.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

export function createWorkshopExtension(explicitPackageRootDir?: string): WorkshopExtension {
  const packageRootDir = explicitPackageRootDir ?? dirname(fileURLToPath(import.meta.url));
  const skillsDir = join(packageRootDir, 'skills');
  const cliScriptPath = join(packageRootDir, 'worknerve-enterprise.mjs');
  const packageVersion = readPackageVersion(packageRootDir);

  return Object.freeze({
    pluginName: name,
    packageRootDir,
    ...(packageVersion ? { packageVersion } : {}),
    ...(existsSync(skillsDir) ? { skillsDir } : {}),
    ...(existsSync(cliScriptPath) ? { cliScriptPath } : {}),
    toolNames: WORKSHOP_TOOL_NAMES,
    cdpExplorer: workshopCdpExplorerApi,
    headlessAuthBridge: workshopHeadlessAuthBridge,
    packager: workshopPackagerApi,
    l2HotLoader: workshopL2HotLoaderApi,
    workspaceScope: workshopWorkspaceScopeApi,
    publishGate: createControlledPublishGate(),
    createWorkshopTools,
    registerWorkshopTools
  });
}

export async function apply(ctx: any): Promise<void> {
  const activate = async (targetCtx: any): Promise<void> => {
    let runtime: any;
    try {
      runtime = typeof targetCtx?.get === 'function'
        ? targetCtx.get('worknerveEnterprise')
        : targetCtx?.worknerveEnterprise;
    } catch {
      runtime = undefined;
    }
    if (!runtime || typeof runtime.activateWorkshop !== 'function') {
      return;
    }
    const extension = createWorkshopExtension();
    await runtime.activateWorkshop(targetCtx, extension);
  };

  if (typeof ctx?.inject === 'function') {
    const scope = ctx.inject(['worknerveEnterprise'], (entCtx: any) => {
      void activate(entCtx);
    });
    if (typeof ctx?.effect === 'function') {
      const dispose = typeof scope === 'function'
        ? scope
        : (scope && typeof scope.dispose === 'function' ? () => scope.dispose() : undefined);
      if (dispose) ctx.effect(() => dispose);
    }
    return;
  }

  await activate(ctx);
}
