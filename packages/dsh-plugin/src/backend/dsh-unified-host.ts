// Lean Everyday Workbench DSH Loader Entry for `dist/dsh/host.js` (ADR-0005, P1-4).
// Imports ONLY `./enterprise-runtime/runtime-host.ts` and `./host.ts` —
// ZERO static import of `enterprise-workshop-host.ts`, `dsh-workshop-plugin.ts`,
// `adapter-packager.ts`, `cdp-explorer.ts`, `workshop-tools.ts`, or `stripTypeScriptTypes`!
// Heavy Workshop authoring/L2 packaging attaches dynamically ONLY when the user
// installs & enables `@worknerve/dsh-workshop-plugin`.

import {
  attachEnterpriseRuntime,
  resolveDefaultWorkNervePaths
} from './enterprise-runtime/runtime-host.ts';
import {
  apply as applyStandardWorkbench,
  inject as standardInject,
  installWorkbenchWithEnterprise,
  name,
  subscribeICalendar,
  withCalendarSubscription,
  withNativeSessions
} from './host.ts';

export { name, subscribeICalendar, withCalendarSubscription, withNativeSessions };

const ENTERPRISE_EXTRA_INJECT = [
  'agentLoop',
  'agents',
  'sessions',
  'tools',
  'sessionPersistence',
  'workspaceRegistry',
  'llm'
] as const;

export const inject = process.env.WORKNERVE_ENTERPRISE_ENABLED === '1'
  ? [...standardInject, ...ENTERPRISE_EXTRA_INJECT]
  : [...standardInject];

export type UnifiedWorkbenchConfig = Readonly<{
  mode?: 'standard' | 'enterprise-nextgen';
  role?: 'workbench' | 'unified';
  llmMode?: 'live' | 'offline';
  subject?: string;
  businessDbPath?: string;
  credentialDbPath?: string;
  skillsDir?: string;
  artifactOutputDir?: string;
  cliScriptPath?: string;
  nodeExecutablePath?: string;
  trace?: boolean;
}>;

export async function apply(ctx: any, config?: UnifiedWorkbenchConfig) {
  const enterpriseMode =
    process.env.WORKNERVE_ENTERPRISE_ENABLED === '1' ||
    config?.mode === 'enterprise-nextgen';

  if (enterpriseMode) {
    const startEnterprise = async (targetCtx: any) => {
      const defaults = process.env.WORKNERVE_ENTERPRISE_ENABLED === '1'
        ? undefined
        : resolveDefaultWorkNervePaths('worknerve');
      const role = config?.role ?? 'workbench';
      const enterprise = await attachEnterpriseRuntime(targetCtx, {
        suppressReadyLog: true,
        role,
        ...(config?.llmMode ? { llmMode: config.llmMode } : {}),
        ...(config?.subject ? { defaultSubject: config.subject } : {}),
        ...(config?.businessDbPath || defaults?.businessDbPath ? { businessDbPath: config?.businessDbPath ?? defaults?.businessDbPath } : {}),
        ...(config?.credentialDbPath || defaults?.credentialDbPath ? { credentialDbPath: config?.credentialDbPath ?? defaults?.credentialDbPath } : {}),
        ...(config?.skillsDir ? { skillsDir: config.skillsDir } : {}),
        ...(config?.artifactOutputDir || defaults?.artifactOutputDir ? { artifactOutputDir: config?.artifactOutputDir ?? defaults?.artifactOutputDir } : {}),
        ...(config?.cliScriptPath ? { cliScriptPath: config.cliScriptPath } : {}),
        ...(config?.nodeExecutablePath ? { nodeExecutablePath: config.nodeExecutablePath } : {}),
        ...(config?.trace !== undefined ? { trace: config.trace } : {})
      });
      await installWorkbenchWithEnterprise(targetCtx, enterprise);
    };

    if (process.env.WORKNERVE_ENTERPRISE_ENABLED === '1') {
      await startEnterprise(ctx);
      return;
    }

    ctx.inject([...ENTERPRISE_EXTRA_INJECT], (innerCtx: any) => {
      void startEnterprise(innerCtx).catch((err: unknown) => {
        console.error('[worknerve] enterprise startup failed:', err);
      });
    });
    return;
  }

  return applyStandardWorkbench(ctx);
}
