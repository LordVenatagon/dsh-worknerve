// DSH Native Session Binding, WorkSummary, and Viewer contracts for NextGen Workspace.
// Re-exported by ./nextgen.ts for full backwards compatibility.

import type {
  NextGenCoverage,
  ScheduleReview,
  TaskReference,
  TaskSourceStatus
} from './synthetic-trials.ts';
import type {
  NextGenChange,
  NextGenEdge,
  NextGenRequirementContext,
  NextGenTaskContext,
  NextGenTaskDocument,
  NextGenTestCheck,
  NextGenTestOutcome,
  NextGenWorkspaceSnapshot
} from './workspace-view.ts';

export type BusinessTarget = Readonly<{
  kind: 'requirement' | 'phase' | 'task';
  requirementId: string;
  id: string;
}>;

export type NativeAddress = Readonly<{ workspaceId: string; sessionId: string }>;
export type VerifiedSession = NativeAddress & Readonly<{ namespace: string; createdAt: number }>;
export type BindingAction = 'attach' | 'focus' | 'clear' | 'detach';
export type NativeOutcome = 'running' | 'completed' | 'failed' | 'cancelled' | 'unknown';
export type NativeObservation = 'observed' | 'unknown';
export type NativeActivity = Readonly<{
  start: number;
  turn: number;
  state: NativeOutcome;
  observedAt: string;
  observation: NativeObservation;
  endReason?: Exclude<NativeOutcome, 'running'>;
  readVersion?: number;
}>;

export type BindingLabel = BusinessTarget & Readonly<{
  title: string;
  requirement: string;
  reference?: TaskReference;
}>;

export type NativeLink = BindingLabel & Readonly<{
  primary: boolean;
  activities: readonly NativeActivity[];
}>;

export type BindingPage = Readonly<{
  revision: number;
  generation: number;
  version: number;
  taskSources?: readonly TaskSourceStatus[];
  links: readonly NativeLink[];
  related: readonly (NativeAddress & Pick<NativeLink, 'primary' | 'activities'>)[];
  target?: BindingLabel;
  /** Only for a new target. Derived from visible choices and the public revision. */
  additionLimit?: 'release' | 'full';
}>;

export type WorkSummary = Readonly<{
  scheduleReview?: ScheduleReview;
  /** Only the selected verification or its explicitly declared tests. */
  verification?: Readonly<{
    total: number;
    passed: number;
    omitted: number;
    items: readonly Readonly<{
      taskId: string;
      phaseId: string;
      result: NextGenTestCheck['result'];
      observed: NextGenTestOutcome;
      scope?: Readonly<{
        source: string;
        targetId?: string;
        environment?: string;
        version?: string;
        outcome: NextGenTestCheck['scopes'][number]['outcome'];
        reason?: NextGenTestCheck['scopes'][number]['reason'];
        attempt?: string;
        lastFailure?: string;
        recovered?: true;
      }>;
    }>[];
  }>;
  target: BindingLabel;
  state: string;
  plannedDate?: string;
  currentPlan?: string;
  coverage: NextGenCoverage;
  scheduleCoverage: NextGenCoverage;
  change?: NextGenChange;
  /** Changes since the same native session/target delivery basis. */
  changes?: readonly NextGenChange[];
  changeState?: 'initial' | 'new' | 'none' | 'unknown';
  comparedWith?: number;
  changedFields?: readonly string[];
  omittedChanges?: number;
  /** Public evidence only. Project fields never enter a native turn. */
  repository?: Readonly<{
    number: number;
    pullRequests: readonly string[];
    children: readonly number[];
    reason?: string;
    scope: string;
  }>;
  observedAt: string;
  version: number;
  sourceRevision: number;
}>;

/** Bounded task context handed to an already-bound native Turn. The query
 * projection is owned by Business Context and carries no document body. */
export type NativeContextResult =
  | Readonly<{ status: 'ok'; context: NextGenTaskContext }>
  | Readonly<{
      status: 'unavailable';
      reason: 'target-not-task' | 'not-found' | 'basis-changed' | 'budget-exceeded' | 'revoked';
    }>;

export type NextGenQueryResult =
  | Readonly<{ status: 'ok'; publicSummary: WorkSummary }>
  | Readonly<{ status: 'ok'; snapshot: NextGenWorkspaceSnapshot }>
  | (Readonly<{ status: 'ok' }> & (NextGenRequirementContext | NextGenTaskContext | NextGenTaskDocument))
  | Readonly<{
      status: 'ok';
      scheduleReview?: ScheduleReview;
      root: string;
      depth: number;
      objects: readonly unknown[];
      edges: readonly NextGenEdge[];
      version: number;
      digest: string;
    }>
  | Readonly<{
      status: 'unavailable';
      reason:
        | 'unavailable'
        | 'revoked'
        | 'grant-required'
        | 'not-found'
        | 'version-unavailable'
        | 'invalid-query'
        | 'basis-changed'
        | 'budget-exceeded'
        | 'schedule-quarantined';
    }>;

/** Authenticated demo viewer binding for the personal default view.
 * Only the built-in synthetic demonstration environment supplies this
 * identity. It is a demo binding for presentation, not part of a source
 * observation or workspace snapshot, and it grants no access or authority of
 * its own: the viewer route is readable only while the same owner grant that
 * authorizes the workspace read is active. */
export type NextGenViewer = Readonly<{
  personId: string;
  binding: 'synthetic-demo' | 'enterprise-subject';
  label: string;
  /** Presentation hint for the built-in calendar rehearsal only. */
  calendarSimulation?: true;
  nativeSession?: true;
}>;

/** Result of the authenticated viewer read. `viewer: null` means the
 * authorized snapshot is readable but does not contain the demo person, so no
 * identity is asserted. Unavailable reasons mirror the workspace read. */
export type NextGenViewerResult =
  | Readonly<{ status: 'ok'; viewer: NextGenViewer | null }>
  | Readonly<{
      status: 'unavailable';
      reason: 'unavailable' | 'revoked' | 'grant-required' | 'not-found' | 'unauthorized' | 'method-not-allowed';
    }>;
