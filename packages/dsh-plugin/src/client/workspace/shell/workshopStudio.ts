// Two-Layer Decoupled Enterprise Connections Facade:
//   Layer 1 · `ConnectionPopover` (`[data-workshop-studio]`, 320px <5s glanceable popover)
//   Layer 2 · `SpaceGovernanceDrawer` (`[data-space-drawer]`, 460px right-side governance drawer)
//   Hook    · `useConnectionCapabilities` (capabilities, reachability, credentials, PER-002, ED-07, quarantines)

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { createConnectionPopover } from './ConnectionPopover.ts';
import { createSpaceGovernanceDrawer } from './SpaceGovernanceDrawer.ts';
import type { WorkshopStudioProps } from './useConnectionCapabilities.ts';

export {
  evaluateHonestSourceState,
  extractEndpointHost,
  humanizeAuthMode,
  humanizeEntityKind,
  humanizePerceptionRuleKind,
  isJenkinsSource,
  useConnectionCapabilities,
  type AdapterDetails,
  type CandidateSummary,
  type CapabilitiesPayload,
  type HonestRowEvaluation,
  type OnboardingItem,
  type OpenFeedbackItem,
  type OverviewPayload,
  type PerceptionRuleItem,
  type PerceptionRuleKind,
  type QuarantineItem,
  type ReachabilityInfo,
  type SourceRow,
  type WorkshopStudioProps
} from './useConnectionCapabilities.ts';
export { createConnectionPopover } from './ConnectionPopover.ts';
export { createSpaceGovernanceDrawer } from './SpaceGovernanceDrawer.ts';

export function createWorkshopStudio(React: WorkbenchReact) {
  const h = React.createElement;
  const ConnectionPopover = createConnectionPopover(React);
  const SpaceGovernanceDrawer = createSpaceGovernanceDrawer(React);

  return function ConnectionSurface(props: WorkshopStudioProps) {
    return props.surfaceMode === 'drawer'
      ? h(SpaceGovernanceDrawer, props)
      : h(ConnectionPopover, props);
  };
}
