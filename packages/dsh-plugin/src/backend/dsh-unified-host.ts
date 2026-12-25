// Unified DSH Loader entry for `dist/dsh/host.js`.
// Keeps `@worknerve/dsh-plugin/backend` (`src/backend/host.ts`) completely pure
// of Node child_process/fs host bindings while allowing a single installed DSH
// plugin package to run either:
//   - standard Workbench (R-101 / NextGen synthetic), OR
//   - unified Enterprise Adapter + Workshop + NextGen Workbench mode
//     via `WORKNERVE_ENTERPRISE_ENABLED=1` OR Cordis plugin config
//     `{ mode: 'enterprise-nextgen', llmMode: 'live', ... }` in `cordis.patch.yml`.

import { attachEnterpriseWorkshop, resolveDefaultWorkNervePaths } from './enterprise-workshop-host.ts';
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
      const role = process.env.WORKNERVE_ENTERPRISE_ENABLED === '1'
        ? 'unified'
        : (config?.role ?? 'workbench');
      const enterprise = await attachEnterpriseWorkshop(targetCtx, {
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
      // Single-Backbone: served directly from UnifiedBusinessContext over enterprise-adapter.sqlite
      // (zero second worknerve-nextgen.sqlite DB!).
      await installWorkbenchWithEnterprise(targetCtx, enterprise);
    };

    if (process.env.WORKNERVE_ENTERPRISE_ENABLED === '1') {
      await startEnterprise(ctx);
      return;
    }

    // In Desktop profile (loaded via cordis.patch.yml config without env vars),
    // wait for DSH's native tools/agents/sessions/llm services via ctx.inject.
    ctx.inject([...ENTERPRISE_EXTRA_INJECT], (innerCtx: any) => {
      void startEnterprise(innerCtx).catch((err: unknown) => {
        console.error('[worknerve] enterprise startup failed:', err);
      });
    });
    return;
  }

  return applyStandardWorkbench(ctx);
}
