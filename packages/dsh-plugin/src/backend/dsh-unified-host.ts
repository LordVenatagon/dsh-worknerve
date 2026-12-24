// Unified DSH Loader entry for `dist/dsh/host.js`.
// Keeps `@worknerve/dsh-plugin/backend` (`src/backend/host.ts`) completely pure
// of Node child_process/fs host bindings while allowing a single installed DSH
// plugin package to run either standard Workbench (R-101 / NextGen synthetic)
// or unified Enterprise Adapter + Workshop + NextGen Workbench mode
// (`WORKNERVE_ENTERPRISE_ENABLED=1`).

import { attachEnterpriseWorkshop } from './enterprise-workshop-host.ts';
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

export const inject = process.env.WORKNERVE_ENTERPRISE_ENABLED === '1'
  ? [
      ...standardInject,
      'agentLoop',
      'agents',
      'sessions',
      'tools',
      'sessionPersistence',
      'workspaceRegistry',
      'llm'
    ]
  : [...standardInject];

export async function apply(ctx: any) {
  if (process.env.WORKNERVE_ENTERPRISE_ENABLED === '1') {
    const enterprise = await attachEnterpriseWorkshop(ctx, { suppressReadyLog: true });
    await installWorkbenchWithEnterprise(ctx, enterprise);
    return;
  }
  return applyStandardWorkbench(ctx);
}
