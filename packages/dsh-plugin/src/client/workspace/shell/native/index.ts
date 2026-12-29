// Shell composition entry for WorkNerve native DSH UI:
// Keeps `session/native.ts` free of any `shell/`, `map/`, or `styles/` imports while
// composing `DockAuthCard`, `DockPublishGateCard`, and `SessionBriefSidebar`.
import type { BusinessTarget } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../../atlas/WorkbenchApp.ts';
import { msg } from '../../i18n/locale.ts';
import {
  createNativeUI as createCoreNativeUI,
  type NativeUI,
  type SessionBindTarget,
  type SessionCarryOverMeta,
  type WorkshopOpenOptions
} from '../../session/native.ts';
import { subscribeEnterpriseEvents } from '../useConnectionCapabilities.ts';
import { createDockAuthCard } from './DockAuthCard.ts';
import { createDockPublishGateCard } from './DockPublishGateCard.ts';
import { createSessionBriefSidebar } from './SessionBriefSidebar.ts';

export type { NativeUI, SessionBindTarget, SessionCarryOverMeta, WorkshopOpenOptions };
export { createDockAuthCard, createDockPublishGateCard };

export function createNativeUI(React: WorkbenchReact, ctx: any): NativeUI {
  const DockAuthCard = createDockAuthCard(React);
  const DockPublishGateCard = createDockPublishGateCard(React);

  const core = createCoreNativeUI(React, ctx, {
    subscribeEnterpriseEvents,
    skipDefaultBusinessBriefSlot: true,
    renderDockAuthCard: (props) => React.createElement(DockAuthCard, props),
    renderDockPublishGateCard: (props) => React.createElement(DockPublishGateCard, props)
  });

  const SessionBriefSidebar = createSessionBriefSidebar(React, {
    resolveWorkspaceId: (sessionId: string) => core.resolveSessionWorkspaceId(sessionId),
    useHasActiveWorkflow: (sessionId?: string) => core.useHasActiveWorkflow(sessionId),
    navigateToBusinessTarget: (target: BusinessTarget, from?: string) => {
      core.navigateToBusinessTarget(target, from);
    },
    startSessionForTarget: async (workspaceId: string | undefined, target: BusinessTarget) => {
      await core.startSession(
        workspaceId,
        '',
        { kind: target.kind, id: target.id, requirementId: target.requirementId || target.id }
      );
    }
  });

  ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
    name: 'conversation.session.panel.section',
    id: 'worknerve-business-brief',
    label: () => msg('需求简要'),
    order: 50,
    inject: (owner: any) => ({ sessionId: typeof owner === 'string' ? owner : owner?.sessionId })
  }, SessionBriefSidebar));

  return core;
}
