import { decodeCanonicalSnapshot as decodeSnapshot } from '@worknerve/contracts/protocol';
import type {
  DeploymentReadUnitCommand,
  RequirementReadUnitCommand,
  SourceRole
} from '@worknerve/contracts/sources';
import type {
  PersonalObservationProjection, RequirementSituationResult, RiskQueryResult, TimelineLifecycle, ViewRequest,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';
import { openDeltaStore, openFoundationDatabase, openR101Store, openReq050Store } from '../infrastructure/sqlite-foundation.ts';
import { createFoundationScope } from '../runtime/foundation-scope.ts';
import type { Owner, StructureReport } from '@worknerve/contracts/structure';
import { createRuntime, type AcquireResource } from '../runtime/index.ts';
import {
  bindContextReader, bindRequirementReader, type RequirementAccess, type ReadContext
} from '../kernels/authorization/index.ts';
import {
  createRequirementContextReader, type ContextReadPolicy, type RequirementContextReader, type RequirementContextSource
} from '../domains/context/graph.ts';
import { createR101RequirementSource, type RequirementSource } from '../domains/context/index.ts';
import { projectRequirementSituation } from '../domains/context/situation.ts';
import { resolveReadUnitKey } from '../domains/adapter/read-unit-key.ts';
import {
  validateDeploymentReadUnit,
  validateRequirementReadUnit
} from '../domains/adapter/read-unit.ts';
import { createViewClient, requestUnavailable } from '../capabilities/index.ts';
import { createViewSessions, type ViewAdmission } from '../capabilities/view-sessions.ts';
import { createViewSnapshotResolver } from '../capabilities/view-snapshot.ts';
import { createViewDeltaResolver } from '../capabilities/view-delta.ts';
import { rejectViewDelta } from '../domains/context/delta-view.ts';
import {
  rejectViewSnapshot,
  type ViewSnapshotChangeSource,
  type ViewSnapshotConfig
} from '../domains/context/snapshot.ts';
import type {
  ViewDeltaConfig,
  ViewDeltaNotification,
  ViewDeltaSource
} from '../domains/context/delta-view.ts';
import { checkAvailability as checkIntegration, owner as integration } from '../domains/integration/index.ts';
import { checkAvailability as checkAdapter, owner as adapter } from '../domains/adapter/index.ts';
import { owner as context } from '../domains/context/index.ts';
import {
  checkAvailability as checkPerception, deriveR101Perception, deriveReq050Perception, owner as perception
} from '../domains/perception/index.ts';
import {
  evaluateRiskEpisode, projectRiskView, riskIntentView, riskPoliciesForSubject
} from '../domains/perception/risk-episode.ts';
import {
  projectRequirementTimeline, type RequirementTimelineSource, type TimelineSourceRecord
} from '../domains/perception/timeline.ts';
import {
  createTimelinePager,
  type TimelinePager,
  type TimelinePagingControl,
  type TimelinePagingPolicy
} from '../domains/perception/timeline-paging.ts';
import { checkAvailability as checkBinding, owner as binding } from '../domains/binding/index.ts';
import { checkAvailability as checkEvolution, owner as evolution } from '../domains/evolution/index.ts';
import { checkAvailability as checkData, owner as data } from '../kernels/data/index.ts';
import { evaluateRecoveryGate, RECOVERY_GATE_VERSION } from '../kernels/data/recovery-gate.ts';
import { checkAvailability as checkTransaction, owner as transaction } from '../kernels/transaction/index.ts';
import { owner as authorization } from '../kernels/authorization/index.ts';
import { checkAvailability as checkReactive, owner as reactive } from '../kernels/reactive/index.ts';
import { owner as infrastructure } from '../infrastructure/index.ts';

// Dependency inversion: the pure Perception risk evaluator/projector is wired
// here into the narrow SQLite owner; infrastructure never imports domain code.
const req050RiskDomain = Object.freeze({
  riskPoliciesForSubject,
  evaluateRiskEpisode,
  projectRiskView,
  riskIntentView
});

const owners: readonly Owner[] = [
  integration, adapter, context, perception, binding, evolution, data, transaction, authorization, reactive, infrastructure
];

const ownerAvailability = new Map<string, typeof requestUnavailable>([
  [integration.id, checkIntegration],
  [adapter.id, checkAdapter],
  [perception.id, checkPerception],
  [binding.id, checkBinding],
  [evolution.id, checkEvolution],
  [data.id, checkData],
  [transaction.id, checkTransaction],
  [reactive.id, checkReactive]
]);

export function createStructureProbe() {
  const runtime = createRuntime([]);
  return {
    start: () => { runtime.start(); },
    stop: () => { runtime.close(); },
    report(): StructureReport {
      return {
        lifecycle: runtime.generation() ? 'started' : 'stopped',
        availability: 'unavailable',
        owners: owners.map(owner => ({ ...owner }))
      };
    },
    request: requestUnavailable,
    probeOwner(id: string) {
      const checkAvailability = ownerAvailability.get(id);
      return checkAvailability ? checkAvailability() : { status: 'unsupported' as const };
    }
  };
}

/** Trusted bootstrap ports. The default assembly exposes no requirement access. */
export interface RuntimePorts extends ViewAdmission {
  readonly access: RequirementAccess;
  readonly source: RequirementSource;
  readonly context?: RequirementContextSource;
  // Additive authorized committed source for the Workbench timeline (#68).
  // Managed R-101 assemblies use the store instead when no source is needed.
  readonly timeline?: RequirementTimelineSource;
  // Confirmed business time zone for occurrence rendering; synthetic default.
  readonly businessTimeZone?: string;
  readonly resources?: readonly AcquireResource[];
  // Trusted clock for bounded requirements.read continuation expiry. Tests can
  // inject a deterministic clock here; production defaults to Date.now().
  readonly clock?: () => number;
  // Additive bounded policy/scheduler for snapshot subscriptions.
  readonly snapshot?: ViewSnapshotConfig;
  // Additive trusted change/head port for Context snapshots when no managed
  // store already supplies one. Absence selects explicit bounded polling.
  readonly changes?: ViewSnapshotChangeSource;
  // Additive trusted Delta-view source/hub config (#65). Absence keeps the
  // legacy snapshot-only default; observeDelta falls back to real snapshots.
  readonly deltaView?: ViewDeltaSource;
  readonly delta?: ViewDeltaConfig;
}

type R101Store = ReturnType<typeof openR101Store>;
type Req050Store = ReturnType<typeof openReq050Store>;

function createStoreContextPolicy(
  store: R101Store,
  ports: RuntimePorts | undefined,
  subject: string,
  context?: ReadContext
): ContextReadPolicy {
  return {
    mayReadRequirement(requirementId) {
      if (!store.contextReadable(subject, requirementId)) return false;
      return ports ? ports.access.mayRead(subject, requirementId, context) === true : true;
    },
    mayReadResource(resource) {
      if (!store.contextReadable(subject, resource.requirementId)) return false;
      if (!ports) return true;
      if (ports.access.mayRead(subject, resource.requirementId, context) !== true) return false;
      if (typeof ports.access.mayReadContext === 'function') {
        return ports.access.mayReadContext(subject, resource, context) === true;
      }
      return true;
    },
    revision() {
      const stored = store.contextRevision();
      if (!ports) return stored;
      const external = ports.access.contextRevision?.(subject, context);
      return external === undefined ? undefined : stored + ':' + String(external);
    }
  };
}

function assemble(
  ports?: RuntimePorts,
  contextStore?: () => R101Store | undefined,
  storeChanges?: ViewSnapshotChangeSource,
  managedDeltaSource?: ViewDeltaSource,
  sourceStore?: () => Req050Store | undefined
) {
  const runtime = createRuntime(ports?.resources ?? []);
  return {
    start: runtime.start,
    close: runtime.close,
    released: runtime.released,
    generation: runtime.generation,
    openView(verifiedSubject: string, current: () => boolean, context?: ReadContext) {
      const generation = runtime.generation();
      if (!generation) return;
      const mayRead = ports ? bindRequirementReader(ports.access, verifiedSubject, context) : () => false;
      const revision = ports
        ? () => ports.access.contextRevision?.(verifiedSubject, context)
        : undefined;
      const store = contextStore?.();
      let contextBinding: Readonly<{
        reader: RequirementContextReader;
        policy: ContextReadPolicy;
        source: RequirementContextSource;
      }> | undefined;
      if (store) {
        const policy = createStoreContextPolicy(store, ports, verifiedSubject, context);
        const source: RequirementContextSource = {
          version: requirementId => store.contextVersion(requirementId),
          snapshot: requirementId => store.contextSnapshot(requirementId)
        };
        contextBinding = {
          reader: createRequirementContextReader(source, policy),
          policy,
          source
        };
      } else if (ports?.context) {
        const policy = bindContextReader(ports.access, verifiedSubject, context);
        contextBinding = {
          reader: createRequirementContextReader(ports.context, policy),
          policy,
          source: ports.context
        };
      }
      const contextReader = contextBinding?.reader;
      let timelineResolver: Readonly<{
        read: (request: ViewRequest) => WorkbenchTimelineResult;
        paged?: (request: ViewRequest, control: TimelinePagingControl) => WorkbenchTimelineResult;
      }> | undefined;
      let timelineSnapshotRevision: (() => string | number | undefined) | undefined;
      let timelineSnapshotAuthorize: (() => boolean) | undefined;
      let timelineSnapshotMayRead: ((id: string) => boolean) | undefined;
      // Per-handle delivery fence for the timeline projection. Once a
      // previously delivered requirement is no longer readable the old
      // handle is permanently fenced and cannot resurrect after re-grant;
      // a fresh handle reads the new authorized baseline.
      let timelineFenced = false;
      let timelineDelivered: string[] = [];
      let timelinePager: TimelinePager | undefined;
      // Managed R-101 assemblies may have no external `ports` at all. Their
      // authoritative permission is the store grant (plus the optional
      // external access port), never the legacy `mayRead` above which
      // defaults to false without ports. Reusing that default here fenced a
      // healthy R-101 handle after its first successful query (#68 F1).
      const managedTimelineAllowed = () => {
        if (!store) return false;
        try {
          if (!store.contextReadable(verifiedSubject, 'R-101')) return false;
          if (ports && ports.access.mayRead(verifiedSubject, 'R-101', context) !== true) return false;
          return true;
        } catch {
          return false;
        }
      };
      const timelineStillAllowed = () => {
        if (store) return managedTimelineAllowed();
        for (const id of timelineDelivered) {
          try {
            if (mayRead(id) !== true) return false;
          } catch {
            return false;
          }
        }
        return true;
      };
      const businessTimeZone = ports?.businessTimeZone ?? 'Asia/Singapore';
      const timelineRequest = (request: ViewRequest) => {
        const raw = request as ViewRequest & { lifecycle?: unknown };
        const lifecycle: TimelineLifecycle | undefined =
          raw.lifecycle === 'completed' ? 'completed' : raw.lifecycle === 'active' ? 'active' : undefined;
        const requirementId = typeof request.requirementId === 'string' ? request.requirementId : undefined;
        return { requirementId, lifecycle };
      };
      if (store && contextBinding) {
        const reader = contextBinding.reader;
        timelineResolver = {
          read(request) {
            try {
              const selector = timelineRequest(request);
              if (!generation.active() || timelineFenced) return { status: 'unavailable' as const };
              if (!timelineStillAllowed()) {
                timelineFenced = true;
                timelinePager?.close();
                return { status: 'unavailable' as const };
              }
              // Every managed timeline request, including the completed and
              // empty-set branches, must pass the store's current grant (and
              // optional external access port) before any projection (#68 F2).
              if (!managedTimelineAllowed()) return { status: 'unavailable' as const };
              if (selector.requirementId !== undefined && selector.requirementId !== 'R-101') {
                return { status: 'unavailable' as const };
              }
              if (selector.requirementId === undefined && selector.lifecycle === 'completed') {
                // Quality comes from the authorized Context projection, never a
                // hardcoded "complete" for unauthorized or revoked subjects.
                const contextResult = reader.query('R-101');
                if (!contextResult || contextResult.status !== 'ok') return { status: 'unavailable' as const };
                return projectRequirementTimeline({
                  status: 'ok',
                  businessTimeZone,
                  coverage: contextResult.quality.coverage,
                  limitations: contextResult.quality.limitations,
                  records: []
                }, { lifecycle: 'completed' });
              }
              const contextResult = reader.query('R-101');
              if (!contextResult || contextResult.status !== 'ok') return { status: 'unavailable' as const };
              const schedule = store.readTimelineSchedule({ subject: verifiedSubject, requirementId: 'R-101' });
              if (schedule.status !== 'ok') return { status: 'unavailable' as const };
              if (ports && ports.access.mayRead(verifiedSubject, 'R-101', context) !== true) {
                return { status: 'unavailable' as const };
              }
              const rootNode = contextResult.nodes.find(node => node.id === 'R-101' && node.kind === 'requirement');
              const record: TimelineSourceRecord = {
                id: 'R-101',
                title: rootNode?.label && rootNode.label.length > 0 ? rootNode.label : 'Release preparation',
                lifecycle: 'active',
                schedule: {
                  original: schedule.original,
                  current: schedule.current,
                  coverage: schedule.coverage,
                  changes: schedule.changes
                },
                nodes: contextResult.nodes.map(node => ({
                  id: node.id, kind: node.kind, label: node.label,
                  state: node.state, plannedDate: node.plannedDate
                })),
                edges: contextResult.edges.map(edge => ({
                  id: edge.id, from: edge.from, to: edge.to, relation: edge.relation
                })),
                evidence: contextResult.evidence.map(item => ({
                  id: item.id, nodeId: item.nodeId, label: item.label,
                  observedAt: item.observedAt, source: item.source, version: item.version
                })),
                coverage: contextResult.quality.coverage,
                limitations: contextResult.quality.limitations
              };
              const managedProjected = projectRequirementTimeline({
                status: 'ok',
                businessTimeZone,
                coverage: contextResult.quality.coverage,
                limitations: contextResult.quality.limitations,
                records: [record]
              }, selector);
              if (managedProjected.status === 'ok') {
                if (!managedTimelineAllowed()) return { status: 'unavailable' as const };
                timelineDelivered = [...new Set([...timelineDelivered, ...managedProjected.items.map(item => item.id)])];
              }
              return managedProjected;
            } catch {
              return { status: 'unavailable' as const };
            }
          }
        };
      } else if (ports?.timeline) {
        const source = ports.timeline;
        timelineResolver = {
          read(request) {
            try {
              const selector = timelineRequest(request);
              if (!generation.active() || timelineFenced) return { status: 'unavailable' as const };
              if (!timelineStillAllowed()) {
                timelineFenced = true;
                timelinePager?.close();
                return { status: 'unavailable' as const };
              }
              const raw = source.read(verifiedSubject, selector);
              if (!raw || raw.status !== 'ok') {
                if (!timelineStillAllowed()) { timelineFenced = true; timelinePager?.close(); }
                return raw && (raw.status === 'cancelled' || raw.status === 'unsupported')
                  ? { status: raw.status }
                  : { status: 'unavailable' as const };
              }
              // Trusted authorization is applied before lifecycle filtering and
              // projection. Hidden records never take part in the result,
              // counts, quality or version.
              const records: TimelineSourceRecord[] = [];
              for (const record of raw.records) {
                if (selector.requirementId !== undefined) {
                  if (record?.id !== selector.requirementId) continue;
                } else if (record?.lifecycle !== (selector.lifecycle ?? 'active')) {
                  continue;
                }
                let allowed = false;
                try { allowed = mayRead(record.id) === true; } catch { allowed = false; }
                if (!allowed) continue;
                records.push(record);
              }
              if (selector.requirementId !== undefined && records.length === 0) {
                if (!timelineStillAllowed()) { timelineFenced = true; timelinePager?.close(); }
                return { status: 'unavailable' as const };
              }
              const projected = projectRequirementTimeline({
                status: 'ok',
                businessTimeZone: raw.businessTimeZone ?? businessTimeZone,
                coverage: raw.coverage ?? 'complete',
                limitations: raw.limitations ?? [],
                records
              }, selector);
              if (projected.status !== 'ok') return projected;
              // Final coarse permission recheck before delivery.
              for (const item of projected.items) {
                let allowed = false;
                try { allowed = mayRead(item.id) === true; } catch { allowed = false; }
                if (!allowed) {
                  timelineFenced = true;
                  timelinePager?.close();
                  return { status: 'unavailable' as const };
                }
              }
              timelineDelivered = [...new Set([...timelineDelivered, ...projected.items.map(item => item.id)])];
              return projected;
            } catch {
              return { status: 'unavailable' as const };
            }
          }
        };
      }
      if (timelineResolver) {
        const unpagedRead = timelineResolver.read.bind(timelineResolver);
        const pagingPolicy: TimelinePagingPolicy = store && contextBinding
          ? {
              authorize: () => {
                try { return generation.active() && current() && managedTimelineAllowed(); } catch { return false; }
              },
              mayRead: id => {
                if (id !== 'R-101') return false;
                try { return managedTimelineAllowed(); } catch { return false; }
              },
              revision: () => {
                try {
                  const stored = store.contextRevision();
                  if (ports) {
                    const external = ports.access.contextRevision?.(verifiedSubject, context);
                    return external === undefined ? undefined : String(stored) + ':' + String(external);
                  }
                  return stored;
                } catch {
                  return undefined;
                }
              }
            }
          : {
              authorize: () => {
                try {
                  const source = ports?.timeline;
                  return typeof source?.authorize === 'function'
                    ? source.authorize(verifiedSubject) === true
                    : true;
                } catch {
                  return false;
                }
              },
              mayRead: id => {
                try { return mayRead(id) === true; } catch { return false; }
              },
              revision: () => {
                try { return ports?.access.contextRevision?.(verifiedSubject, context); } catch { return undefined; }
              }
            };
        const pagingBinding = Object.freeze({
          subject: verifiedSubject,
          scope: context?.scope ?? null,
          destination: context?.destination ?? null,
          purpose: 'workbench.timeline.read' as const
        });
        const timelineNow = ports?.clock ?? (() => Date.now());
        timelineSnapshotRevision = pagingPolicy.revision;
        timelineSnapshotAuthorize = pagingPolicy.authorize ?? (() => true);
        timelineSnapshotMayRead = pagingPolicy.mayRead;
        generation.onClose(() => { timelinePager?.close(); });
        timelineResolver = {
          read: unpagedRead,
          paged(request, control) {
            if (!timelinePager) {
              timelinePager = createTimelinePager(
                lifecycle => {
                  const raw = unpagedRead({
                    capability: 'workbench.timeline.read',
                    lifecycle
                  } as ViewRequest);
                  if (raw.status !== 'ok') {
                    return {
                      status: raw.status === 'cancelled' || raw.status === 'unsupported'
                        ? raw.status
                        : 'unavailable' as const
                    };
                  }
                  return {
                    status: 'ok' as const,
                    scope: raw.scope === 'completed' ? 'completed' as const : 'active' as const,
                    businessTimeZone: raw.businessTimeZone,
                    items: raw.items,
                    coverage: raw.coverage,
                    limitations: raw.limitations,
                    version: raw.version
                  };
                },
                pagingPolicy,
                pagingBinding,
                {
                  now: timelineNow,
                  onFence: () => {
                    // Any path (paged or unpaged) observing authorization loss
                    // fences the whole timeline handle: legacy list/detail on
                    // the same handle must never resurrect after re-grant.
                    timelineFenced = true;
                    timelinePager?.close();
                  }
                }
              );
            }
            return timelinePager.query(request, control);
          }
        };
      }
      const req050Store = sourceStore?.();
      let observationsResolver: Readonly<{
        read: (requirementId: string) => PersonalObservationProjection | Readonly<{ status: 'unavailable' | 'invalid' }>;
      }> | undefined;
      if (store) {
        // Per-view permanent authorization fence (#70 review observation).
        // The personal observation view is bound to the authorization
        // generation current when the view was opened. Once the subject is
        // revoked/regranted (or the view observes any authorization loss), the
        // old view object is fenced forever and cannot read a later baseline;
        // consumers must open a fresh view after regrant.
        const observationsGeneration = typeof store.personalGeneration === 'function'
          ? store.personalGeneration(verifiedSubject)
          : null;
        let observationsFenced = false;
        observationsResolver = {
          read(requirementId) {
            try {
              if (!generation.active() || observationsFenced || requirementId !== 'R-101') {
                return { status: 'unavailable' as const };
              }
              const currentGeneration = store.personalGeneration(verifiedSubject);
              const allowed = store.contextReadable(verifiedSubject, requirementId) &&
                (!ports || ports.access.mayRead(verifiedSubject, requirementId, context) === true);
              if (observationsGeneration === null || currentGeneration === null ||
                  currentGeneration !== observationsGeneration || !allowed) {
                observationsFenced = true;
                return { status: 'unavailable' as const };
              }
              const result = store.readPersonal({ subject: verifiedSubject, requirementId });
              if (result.status !== 'ok') {
                if (result.status === 'unavailable' || result.status === 'invalid') observationsFenced = true;
                return result;
              }
              if (result.authGeneration !== observationsGeneration ||
                  (ports && ports.access.mayRead(verifiedSubject, requirementId, context) !== true)) {
                observationsFenced = true;
                return { status: 'unavailable' as const };
              }
              return result;
            } catch {
              observationsFenced = true;
              return { status: 'unavailable' as const };
            }
          }
        };
      }
      let situationResolver: Readonly<{ read: (requirementId: string) => RequirementSituationResult }> | undefined;
      let riskResolver: Readonly<{
        read: (requirementId: string) => RiskQueryResult | Readonly<{ status: 'unavailable' }>;
      }> | undefined;
      if (req050Store) {
        situationResolver = {
          read(requirementId) {
            try {
              if (ports && ports.access.mayRead(verifiedSubject, requirementId, context) !== true) {
                return { status: 'unavailable' as const };
              }
              const raw = req050Store.readSituationSnapshot({ subject: verifiedSubject, requirementId });
              return raw.status === 'ok'
                ? projectRequirementSituation(raw)
                : { status: 'unavailable' as const };
            } catch {
              return { status: 'unavailable' as const };
            }
          }
        };
        riskResolver = {
          read(requirementId) {
            try {
              if (ports && ports.access.mayRead(verifiedSubject, requirementId, context) !== true) {
                return { status: 'unavailable' as const };
              }
              return req050Store.risk.readProjection({ subject: verifiedSubject, requirementId });
            } catch {
              return { status: 'unavailable' as const };
            }
          }
        };
      }
      const contextChanges = store && storeChanges ? storeChanges : ports?.changes;
      const live = () => generation.active() && current();
      const deltaSource = managedDeltaSource ?? ports?.deltaView;
      // Managed Delta store authorization is authoritative for its subject:
      // when the stream exists but the grant is missing/inactive, all legacy
      // query/Snapshot paths and Delta fallback must fail closed rather than
      // serving an older #64 picture. A genuinely absent/uninitialized stream
      // returns ok here so real Snapshot fallback remains available.
      const deltaGuard = deltaSource && typeof deltaSource.authorizeSubject === 'function'
        ? () => {
            try {
              const status = deltaSource.authorizeSubject?.(verifiedSubject);
              return status === 'revoked' ? 'revoked' as const :
                status === 'unavailable' ? 'unavailable' as const : 'ok' as const;
            } catch {
              return 'unavailable' as const;
            }
          }
        : undefined;
      const snapshotResolver = createViewSnapshotResolver({
        requirements: ports?.source ? {
          source: ports.source,
          revision: () => revision?.(),
          mayRead,
          stillReadable: mayRead,
          live,
          authorize: deltaGuard
        } : undefined,
        context: contextBinding && contextChanges ? {
          reader: contextBinding.reader,
          policy: contextBinding.policy,
          source: contextBinding.source,
          changes: contextChanges,
          live,
          authorize: deltaGuard
        } : undefined,
        timeline: timelineResolver && timelineSnapshotRevision ? {
          read: request => timelineResolver?.read(request) ?? { status: 'unavailable' as const },
          revision: timelineSnapshotRevision,
          live,
          authorize: deltaGuard,
          revoked: () => timelineFenced,
          stillAllowed: () => {
            try {
              return generation.active() && current() && (timelineSnapshotAuthorize?.() ?? true);
            } catch {
              return false;
            }
          },
          mayRead: id => {
            try {
              return timelineSnapshotMayRead ? timelineSnapshotMayRead(id) === true : true;
            } catch {
              return false;
            }
          },
          changes: storeChanges ?? ports?.changes
        } : undefined
      });
      const authorizationWatch = deltaGuard && deltaSource && typeof deltaSource.watch === 'function'
        ? (listener: () => void) => {
            try {
              const unsubscribe = deltaSource.watch(notification => {
                if (notification && notification.kind === 'revoked' &&
                    notification.subject === verifiedSubject) {
                  listener();
                }
              });
              return typeof unsubscribe === 'function' ? unsubscribe : () => {};
            } catch {
              return () => {};
            }
          }
        : undefined;
      const deltaMayRead = ports
        ? bindRequirementReader(ports.access, verifiedSubject, context)
        : () => true;
      const deltaRevision = ports && typeof ports.access.contextRevision === 'function'
        ? () => ports.access.contextRevision?.(verifiedSubject, context)
        : undefined;
      const deltaResolver = deltaSource
        ? createViewDeltaResolver({
            requirements: {
              source: deltaSource,
              subject: verifiedSubject,
              mayRead: deltaMayRead,
              live,
              revision: deltaRevision
            }
          })
        : undefined;
      return {
        ...createViewClient(generation, ports?.source, mayRead, current, contextReader, {
          subject: verifiedSubject,
          readContext: context,
          revision,
          now: ports?.clock,
          ...(situationResolver ? { situation: situationResolver } : {}),
          ...(riskResolver ? { risk: riskResolver } : {}),
          ...(timelineResolver ? { timeline: timelineResolver } : {}),
          ...(observationsResolver ? { observations: observationsResolver } : {}),
          snapshot: { resolve: snapshotResolver, config: ports?.snapshot },
          ...(deltaResolver ? { delta: { resolve: deltaResolver, config: ports?.delta } } : {}),
          ...(deltaGuard ? { authorize: deltaGuard } : {}),
          ...(authorizationWatch ? { watchAuthorization: authorizationWatch } : {})
        }),
        active: generation.active
      };
    }
  };
}

export function createWorkNerveRuntime(ports?: RuntimePorts) {
  const { start, close, openView } = assemble(ports);
  return { start, close, ...createViewSessions(ports, openView) };
}

export interface ManagedRuntimeOptions {
  readonly ports?: RuntimePorts;
  readonly databasePath?: string;
  readonly r101DatabasePath?: string;
  // Additive narrow owner for the rc.2/C08 nine-collection Delta stream (#60).
  // Absence keeps the existing snapshot/invalidation-only runtime unchanged.
  readonly deltaDatabasePath?: string;
  // Additive synthetic REQ-050 dual-source store (#66). Its absence keeps all
  // existing R-101/Context/Perception behavior unchanged.
  readonly req050DatabasePath?: string;
  // Additive recovery-aware admission (#71 follow-up). Absence keeps the
  // legacy runtime unchanged. When present, the runtime starts persisted
  // blocked/fail-closed until recovery().admit(input) supplies a valid current
  // trusted reconfirmation; see ManagedRecoveryOptions.
  readonly recovery?: ManagedRecoveryOptions;
}

export interface ManagedRecoveryOptions {
  // Only the conservative fail-closed recovery-aware mode is supported. It is
  // explicitly enabled by the host; it cannot authenticate current trusted
  // inputs and does not prove rollback resistance or a production recovery
  // plan. Requires both r101DatabasePath and req050DatabasePath.
  readonly mode: 'fail-closed';
}

type RecoveryReconfirmation = Readonly<{ subject: string; scope: string }>;
type RuntimeRecoveryState = Readonly<{
  status: 'blocked' | 'fresh-baseline-only';
  incarnation: number;
  continuity: 'verified' | 'unknown' | 'broken';
  delivery: 'closed';
  reconfirmations: readonly RecoveryReconfirmation[];
  gateJson: string;
  updatedAt: string;
}>;

// JSON.parse can round a non-integer onto an integer. Count decimal places in
// the original numeric token, including exponent shifts and trailing zeros.
function exactInteger(token: string) {
  const [mantissa, exponent = '0'] = token.split(/[eE]/);
  const [whole, fraction = ''] = mantissa.replace(/^-/, '').split('.');
  const digits = whole + fraction;
  let last = digits.length;
  while (last && digits[last - 1] === '0') last--;
  return !last || Number(exponent) >= fraction.length - (digits.length - last);
}

export function decodeCanonicalSnapshot(wire: string, expected: Parameters<typeof decodeSnapshot>[1]) {
  let candidate: unknown;
  const invalid = new WeakSet<object>();
  try {
    candidate = JSON.parse(wire, function (this: object, key: string, value: unknown, context?: { source?: string }) {
      if (key === 'revision' && typeof value === 'number' &&
          (!context?.source || !exactInteger(context.source))) invalid.add(this);
      return value;
    });
  } catch {
    return { ok: false, error: { code: 'invalid-data' } } as const;
  }
  if (candidate && typeof candidate === 'object' && invalid.has(candidate)) {
    return { ok: false, error: { code: 'invalid-data' } } as const;
  }
  const decoded = decodeSnapshot(candidate, expected);
  return decoded.ok ? decoded : {
    ok: false, error: { code: decoded.failure === 'scope-mismatch' ? 'forbidden' : 'invalid-data' }
  } as const;
}

export { admitAtGate, evaluateRecoveryGate, RECOVERY_GATE_VERSION } from '../kernels/data/recovery-gate.ts';

export function createManagedWorkNerveRuntime(options: ManagedRuntimeOptions = {}) {
  let unusable = false;
  const recoveryRequested = options.recovery !== undefined;
  const recoveryConfigValid = !recoveryRequested ||
    (options.recovery?.mode === 'fail-closed' &&
      options.r101DatabasePath !== undefined && options.req050DatabasePath !== undefined);
  let recoveryState: RuntimeRecoveryState | undefined;
  let legacyUnavailableReason: 'recovery-marked-requires-recovery-mode' | 'legacy-runtime-unavailable' | undefined;
  const changeListeners = new Set<() => void>();
  const deltaListeners = new Set<(notification: ViewDeltaNotification) => void>();

  function watchViewChange(listener: () => void) {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  }

  function notifyViewChange() {
    for (const listener of [...changeListeners]) {
      try { listener(); } catch { /* One wake listener cannot block others. */ }
    }
  }

  function watchDelta(listener: (notification: ViewDeltaNotification) => void) {
    deltaListeners.add(listener);
    return () => {
      deltaListeners.delete(listener);
    };
  }

  function notifyDelta(notification: ViewDeltaNotification) {
    for (const listener of [...deltaListeners]) {
      try { listener(notification); } catch { /* One delta observer cannot block others. */ }
    }
  }

  function persistedRecovery(): RuntimeRecoveryState | null | undefined {
    if (!recoveryRequested || !current?.r101) return undefined;
    try {
      return current.r101.recoveryState();
    } catch {
      return undefined;
    }
  }
  function recoverySuperseded() {
    if (!recoveryRequested || !current?.r101) return false;
    const persisted = persistedRecovery();
    if (!persisted || !recoveryState) return persisted !== recoveryState;
    return persisted.status !== recoveryState.status ||
      persisted.incarnation !== recoveryState.incarnation ||
      persisted.reconfirmations.length !== recoveryState.reconfirmations.length;
  }
  function recoveryFresh() {
    if (!recoveryRequested) return true;
    const memory = recoveryState;
    if (!memory || memory.status !== 'fresh-baseline-only' || memory.reconfirmations.length === 0) return false;
    const persisted = persistedRecovery();
    return persisted?.status === 'fresh-baseline-only' &&
      persisted.incarnation === memory.incarnation &&
      persisted.reconfirmations.length > 0;
  }
  // Long-lived facades (r101(), req050(), risk(), r101Source/r101View) capture
  // the recovery incarnation they were issued under. Any new admission
  // (including a blocked one) advances the incarnation and fences them all.
  function recoveryFacadeAlive(expectedIncarnation: number | undefined) {
    if (!recoveryRequested) return true;
    const memory = recoveryState;
    if (!memory || memory.status !== 'fresh-baseline-only' || memory.reconfirmations.length === 0 ||
        memory.incarnation !== expectedIncarnation) return false;
    const persisted = persistedRecovery();
    return persisted?.status === 'fresh-baseline-only' &&
      persisted.incarnation === expectedIncarnation &&
      persisted.reconfirmations.length > 0;
  }
  function recoverySubjectAllowed(subject: string) {
    if (!recoveryRequested) return true;
    // F3: subject/scope predicates are also admission predicates; never rely on
    // stale in-memory reconfirmations after another instance superseded us.
    if (!recoveryFresh()) return false;
    return Boolean(subject) && recoveryState?.status === 'fresh-baseline-only' &&
      recoveryState.reconfirmations.some(entry => entry.subject === subject);
  }
  function recoveryScopeAllowed(subject: string, scope: string) {
    if (!recoveryRequested) return true;
    if (!recoveryFresh()) return false;
    return Boolean(subject) && Boolean(scope) && recoveryState?.status === 'fresh-baseline-only' &&
      recoveryState.reconfirmations.some(entry => entry.subject === subject && entry.scope === scope);
  }
  function recoverySummary() {
    if (!recoveryRequested) {
      if (legacyUnavailableReason) {
        return Object.freeze({
          enabled: false, status: 'unavailable' as const, admission: 'closed' as const,
          delivery: 'closed' as const, realtime: false, recoveryClaim: 'unverified' as const,
          reason: legacyUnavailableReason
        });
      }
      return Object.freeze({
        enabled: false, status: 'legacy' as const, delivery: 'legacy' as const, realtime: true
      });
    }
    if (!recoveryConfigValid || !recoveryState) {
      return Object.freeze({
        enabled: true, status: 'unavailable' as const, recoveryClaim: 'unverified' as const,
        admission: 'closed' as const, delivery: 'closed' as const, realtime: false
      });
    }
    if (recoverySuperseded()) {
      return Object.freeze({
        enabled: true, status: 'unavailable' as const, reason: 'recovery-state-superseded' as const,
        recoveryClaim: 'unverified' as const, admission: 'closed' as const,
        delivery: 'closed' as const, realtime: false
      });
    }
    const state = recoveryState;
    return Object.freeze({
      enabled: true,
      status: state.status,
      recoveryIncarnation: state.incarnation,
      incarnation: state.incarnation,
      continuity: state.continuity,
      recoveryClaim: 'unverified' as const,
      admission: state.status === 'fresh-baseline-only' ? 'fresh-baseline-only' as const : 'closed' as const,
      delivery: 'closed' as const,
      realtime: false,
      reconfirmations: Object.freeze(state.reconfirmations.map(entry => Object.freeze({ ...entry }))),
      gateVersion: RECOVERY_GATE_VERSION,
      updatedAt: state.updatedAt
    });
  }

  // Persist the recovery decision and apply owner-level fencing. Risk fencing
  // runs first because it can only remove old delivery capability; the R-101
  // owner transaction then records the new incarnation and rotates grants.
  function commitRecovery(
    acquired: NonNullable<typeof current>,
    status: 'blocked' | 'fresh-baseline-only',
    continuity: 'verified' | 'unknown' | 'broken',
    reconfirmations: readonly RecoveryReconfirmation[],
    gateJson: string,
    previousIncarnation: number,
    missingAcceptanceKeys: readonly string[] = []
  ): RuntimeRecoveryState {
    const updatedAt = new Date().toISOString();
    const nextIncarnation = previousIncarnation + 1;
    if (!acquired.r101 || !acquired.req050) throw new Error('Recovery-aware runtime requires R-101 and REQ-050 stores');
    // Preflight the R-101 write lock before touching either owner: a BUSY lock
    // on R-101 then leaves both SQLite files unchanged (no partial fence).
    if (!acquired.r101.probeRecoveryWriteLock()) throw new Error('Recovery R-101 write lock unavailable');
    const riskResult = acquired.req050.applyRecoveryFence({
      status, recoveryIncarnation: nextIncarnation, continuity, reconfirmations, gateJson, updatedAt, missingAcceptanceKeys
    });
    if (riskResult.status !== 'ok') throw new Error('Recovery risk fence unavailable');
    const r101Result = acquired.r101.commitRecoveryDecision({
      status, continuity, reconfirmations, gateJson, updatedAt
    });
    if (r101Result.status !== 'ok') throw new Error('Recovery R-101 fence unavailable');
    if (r101Result.state.incarnation !== nextIncarnation ||
        !riskResult.grantedSubjects.every(subject =>
          reconfirmations.some(entry => entry.subject === subject && entry.scope === 'REQ-050'))) {
      throw new Error('Recovery fence state mismatch');
    }
    recoveryState = r101Result.state;
    return r101Result.state;
  }

  function createOwner() {
    return createFoundationScope(() => {
      let store: ReturnType<typeof openFoundationDatabase> | undefined;
      let r101: ReturnType<typeof openR101Store> | undefined;
      let delta: ReturnType<typeof openDeltaStore> | undefined;
      let req050: ReturnType<typeof openReq050Store> | undefined;
      let sourceActive = false;
      const storeChanges: ViewSnapshotChangeSource = {
        head: () => r101 ? r101.snapshotHead() : { status: 'unavailable' as const },
        watch: listener => watchViewChange(listener)
      };
      // Trusted managed Delta source: handle/grant checks live in the #60
      // store; only post-commit raw wire frames are published to observers.
      const deltaSource: ViewDeltaSource = {
        watch(listener) {
          return watchDelta(listener);
        },
        authorizeSubject(subject) {
          if (!sourceActive || !delta) return 'ok';
          try {
            const state = delta.authorizationState(subject);
            if (state.status === 'inactive') return 'revoked';
            return state.status === 'unavailable' ? 'unavailable' : 'ok';
          } catch {
            return 'unavailable';
          }
        },
        open(subject) {
          if (!sourceActive || !delta) return { status: 'unavailable' as const };
          try {
            const authorization = delta.authorizationState(subject);
            if (authorization.status === 'inactive') return { status: 'unauthorized' as const };
            if (authorization.status !== 'active') return { status: 'unavailable' as const };
            const opened = delta.openHandle(subject);
            if (opened.status !== 'ok') {
              const again = delta.authorizationState(subject);
              return again.status === 'inactive'
                ? { status: 'unauthorized' as const }
                : { status: 'unavailable' as const };
            }
            const handle = opened.handle;
            return {
              status: 'ok' as const,
              lease: {
                read() {
                  if (!sourceActive || !delta) return { status: 'unavailable' as const };
                  try {
                    const read = delta.read(handle);
                    if (read.status === 'ok') {
                      return {
                        status: 'ok' as const,
                        state: { stream: read.stream, snapshot: read.snapshot, receipts: read.receipts }
                      };
                    }
                    return read.status === 'unauthorized'
                      ? { status: 'unauthorized' as const }
                      : { status: 'unavailable' as const };
                  } catch {
                    return { status: 'unavailable' as const };
                  }
                }
              }
            };
          } catch {
            return { status: 'unavailable' as const };
          }
        }
      };
      const runtime = assemble(
        options.ports,
        () => r101,
        storeChanges,
        options.deltaDatabasePath === undefined ? undefined : deltaSource,
        () => req050
      );
      try {
        store = options.databasePath === undefined ? undefined : openFoundationDatabase(options.databasePath);
        r101 = options.r101DatabasePath === undefined ? undefined : openR101Store(options.r101DatabasePath);
        delta = options.deltaDatabasePath === undefined ? undefined : openDeltaStore(options.deltaDatabasePath);
        req050 = options.req050DatabasePath === undefined ? undefined : openReq050Store(options.req050DatabasePath, req050RiskDomain);
        sourceActive = true;
        const acquired = { runtime, store, r101, delta, req050, started: runtime.start() === 'started' };
        if (!acquired.started) sourceActive = false;
        return { ...acquired, deactivate: () => { sourceActive = false; } };
      } catch (error) {
        sourceActive = false;
        try { req050?.close(); } catch { /* Preserve the acquisition failure. */ }
        try { delta?.close(); } catch { /* Preserve the acquisition failure. */ }
        try { r101?.close(); } catch { /* Preserve the acquisition failure. */ }
        try { store?.close(); } catch { /* Preserve the acquisition failure. */ }
        throw error;
      }
    }, async ({ runtime, store, r101, delta, req050, deactivate }) => {
      deactivate();
      try {
        runtime.close();
        if (!await runtime.released()) unusable = true;
      } finally {
        try { store?.close(); } catch { unusable = true; }
        try { r101?.close(); } catch { unusable = true; }
        try { delta?.close(); } catch { unusable = true; }
        try { req050?.close(); } catch { unusable = true; }
      }
    });
  }

  let owner: ReturnType<typeof createOwner> | undefined;
  let current: Awaited<ReturnType<ReturnType<typeof createOwner>['ready']>> | undefined;
  let closing: Promise<'closed' | 'unavailable'> | undefined;

  function buildR101Source(subject: string) {
    const generation = owner;
    const activeStore = current?.r101;
    if (!generation || !activeStore) return undefined;
    const sourceRecoveryIncarnation = recoveryState?.incarnation;
    const sourceRecoveryAllowed = () => !recoveryRequested ||
      (recoveryFacadeAlive(sourceRecoveryIncarnation) && recoveryScopeAllowed(subject, 'R-101'));
    if (!sourceRecoveryAllowed()) return undefined;
    const read = (requestedSubject: string, requirementId: string) => {
      if (owner !== generation || !sourceRecoveryAllowed()) throw new Error('R-101 source unavailable');
      return activeStore.read({ subject: requestedSubject, requirementId });
    };
    const legacy = createR101RequirementSource(subject, read, 'Release preparation');
    return {
      ...legacy,
      cut() {
        if (owner !== generation || !sourceRecoveryAllowed()) return { status: 'unavailable' as const };
        try {
          const snapshot = activeStore.read({ subject, requirementId: 'R-101' });
          if ('status' in snapshot) return { status: 'unavailable' as const };
          return {
            status: 'ok' as const,
            ids: ['R-101'],
            coverage: snapshot.coverage,
            records: [{ id: 'R-101', title: 'Release preparation', plannedDate: snapshot.current }]
          };
        } catch {
          return { status: 'unavailable' as const };
        }
      },
      head() {
        if (owner !== generation || !sourceRecoveryAllowed()) return { status: 'unavailable' as const };
        try {
          return activeStore.snapshotHead();
        } catch {
          return { status: 'unavailable' as const };
        }
      },
      watch(listener: () => void) {
        if (owner !== generation || !sourceRecoveryAllowed()) return () => {};
        return watchViewChange(listener);
      }
    };
  }

  function close(): Promise<'closed' | 'unavailable'> {
    if (closing) return closing;
    const previous = owner;
    if (!previous) return Promise.resolve(unusable ? 'unavailable' : 'closed');
    owner = undefined;
    current = undefined;
    closing = Promise.resolve().then(() => previous.close()).then(
      () => unusable ? 'unavailable' as const : 'closed' as const,
      () => {
        unusable = true;
        return 'unavailable' as const;
      }
    ).finally(() => { closing = undefined; });
    return closing;
  }

  return {
    async start(): Promise<'started' | 'unavailable'> {
      if (closing || unusable) return 'unavailable';
      const generation = owner ??= createOwner();
      try {
        const acquired = await generation.ready();
        if (owner !== generation) return 'unavailable';
        if (!acquired.started) {
          await close();
          return 'unavailable';
        }
        if (recoveryRequested) {
          if (!recoveryConfigValid) {
            await close();
            return 'unavailable';
          }
          // Conservative option A: every recovery-aware start is a new
          // recovery incarnation persisted blocked. Previous fresh
          // reconfirmations are never reconstructed automatically; the host
          // must call recovery().admit(input) again with current evidence.
          const existing = acquired.r101?.recoveryState() ?? null;
          const gateJson = JSON.stringify({
            gateVersion: RECOVERY_GATE_VERSION,
            decision: 'blocked',
            recoveryClaim: 'unverified',
            continuity: 'unknown',
            admission: 'closed',
            delivery: 'closed',
            realtime: false,
            reconfirmedBaselines: [],
            reasons: [{ code: 'recovery-required-on-start', detail: 'every recovery-aware start begins blocked and requires explicit admission' }]
          });
          commitRecovery(
            acquired, 'blocked', 'unknown', Object.freeze([]), gateJson, existing?.incarnation ?? 0
          );
        } else {
          // Legacy opt-out is refused for any database carrying a durable
          // recovery marker (R-101 recovery_state row, REQ-050 recovery_fence/
          // fenced-intent row, or recovery-* canceled reminder/due residue).
          // A never-recovery-marked ordinary legacy database is unaffected.
          const r101Marked = acquired.r101?.hasRecoveryMarker() ?? false;
          const req050Marked = acquired.req050?.hasRecoveryMarker() ?? false;
          if (r101Marked || req050Marked) {
            legacyUnavailableReason = 'recovery-marked-requires-recovery-mode';
            await close();
            return 'unavailable';
          }
        }
        // O3: a successful start (including a retry after a transient legacy
        // acquisition failure on the same runtime) clears any stale refusal
        // marker so recovery().state() reports the live legacy path again.
        legacyUnavailableReason = undefined;
        current = acquired;
        return 'started';
      } catch {
        if (recoveryRequested) unusable = true;
        else legacyUnavailableReason ??= 'legacy-runtime-unavailable';
        if (owner === generation) await close();
        return 'unavailable';
      }
    },
    close,
    recovery() {
      return {
        enabled: recoveryRequested,
        state: () => recoverySummary(),
        admit(input: any) {
          if (!recoveryRequested) {
            return Object.freeze({ status: 'unavailable' as const, reason: 'recovery-not-enabled' });
          }
          if (!recoveryConfigValid || !current || !recoveryState || unusable || recoverySuperseded()) {
            return Object.freeze({ status: 'unavailable' as const, reason: 'runtime-unavailable' });
          }
          try {
            const gate = evaluateRecoveryGate(input);
            const status = gate.decision === 'fresh-baseline-only' ? 'fresh-baseline-only' as const : 'blocked' as const;
            const reconfirmations: readonly RecoveryReconfirmation[] = status === 'fresh-baseline-only'
              ? (gate.reconfirmedBaselines as readonly any[]).map(entry => Object.freeze({
                  subject: String(entry.subject),
                  scope: String(entry.scope)
                }))
              : Object.freeze([]);
            commitRecovery(
              current, status, gate.continuity, reconfirmations, JSON.stringify(gate),
              recoveryState?.incarnation ?? 0,
              gate.missingEvidence.flatMap((item: { kind: unknown; reflectedInBackup: boolean; id: unknown }) =>
                item.kind === 'risk-acceptance' && !item.reflectedInBackup && typeof item.id === 'string' && item.id
                  ? [item.id] : [])
            );
            return Object.freeze({ ...gate, runtime: recoverySummary() });
          } catch {
            // A failed fence never leaves a previously open fresh baseline
            // usable; the caller must reopen the runtime and re-admit.
            recoveryState = undefined;
            unusable = true;
            return Object.freeze({ status: 'unavailable' as const, reason: 'recovery-fence-failed' });
          }
        }
      };
    },
    storageInfo: () => current?.store?.info,
    foundationChecks() {
      const generation = owner;
      const checks = current?.store?.checks;
      if (!generation || !checks) return undefined;
      function assertActive() {
        if (owner !== generation) throw new Error('Foundation store unavailable');
      }
      return {
        record(...args: Parameters<typeof checks.record>) {
          assertActive();
          checks.record(...args);
        },
        lookup(run: string, name: string) {
          assertActive();
          return checks.lookup(run, name);
        }
      };
    },
    r101() {
      const generation = owner;
      const activeStore = current?.r101;
      if (!generation || !activeStore) return undefined;
      if (recoveryRequested && !recoveryFresh()) {
        const unavailable = (..._args: any[]) => ({ status: 'unavailable' as const });
        return {
          read: unavailable, applyReschedule: unavailable, applyReadUnit: unavailable,
          capture: unavailable, applyEvaluation: unavailable, applyDelta: unavailable,
          deltaState: unavailable, revoke: unavailable, grant: unavailable,
          markSeen: unavailable, seenReceipt: unavailable, snapshotHead: unavailable
        };
      }
      const assertActive = () => {
        if (owner !== generation) throw new Error('R-101 store unavailable');
      };
      const facadeRecoveryIncarnation = recoveryState?.incarnation;
      const fenced = () => recoveryRequested && !recoveryFacadeAlive(facadeRecoveryIncarnation);
      const recoveryUnavailable = { status: 'unavailable' as const };
      return {
        read(request: Parameters<typeof activeStore.read>[0]) {
          if (fenced()) return recoveryUnavailable;
          assertActive();
          return activeStore.read(request);
        },
        applyReschedule(command: Parameters<typeof activeStore.applyReschedule>[0]) {
          if (fenced()) return recoveryUnavailable;
          assertActive();
          const result = activeStore.applyReschedule(command);
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        applyReadUnit(command: Parameters<typeof activeStore.applyReadUnit>[0]) {
          if (fenced()) return recoveryUnavailable;
          assertActive();
          const result = activeStore.applyReadUnit(command);
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        capture(request: Parameters<typeof activeStore.capture>[0]) {
          if (fenced() || owner !== generation) return recoveryUnavailable;
          const result = activeStore.capture(request);
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        applyEvaluation(command: Parameters<typeof activeStore.applyEvaluation>[0]) {
          if (fenced() || owner !== generation) return recoveryUnavailable;
          const result = activeStore.applyEvaluation(command);
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        applyDelta(command: Parameters<typeof activeStore.applyDelta>[0]) {
          if (fenced() || owner !== generation) return recoveryUnavailable;
          const result = activeStore.applyDelta(command);
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        deltaState(request: Parameters<typeof activeStore.deltaState>[0]) {
          if (fenced() || owner !== generation) return recoveryUnavailable;
          return activeStore.deltaState(request);
        },
        revoke(subject: string) {
          if (fenced()) return recoveryUnavailable;
          assertActive();
          const result = activeStore.revoke(subject);
          if (recoveryRequested && recoveryFresh()) {
            const updated = activeStore.withdrawRecoveryScope(subject, 'R-101');
            if (updated) {
              recoveryState = updated;
              if (updated.status === 'blocked' || updated.reconfirmations.length === 0) {
                // O1: last reconfirmation withdrawn -> persist blocked in both
                // owners and advance incarnation; no fresh+[] window survives.
                if (current) {
                  commitRecovery(current, 'blocked', 'unknown', Object.freeze([]), updated.gateJson, updated.incarnation);
                }
              }
            }
          }
          notifyViewChange();
          return result;
        },
        grant(subject: string) {
          if (fenced()) return recoveryUnavailable;
          assertActive();
          // Recovery-aware authorization comes only from explicit admit(input);
          // direct grants are disabled so an explicit revoke cannot be undone
          // inside the same fresh incarnation.
          if (recoveryRequested) return recoveryUnavailable;
          const result = activeStore.grant(subject);
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        markSeen(command: Parameters<typeof activeStore.markSeen>[0]) {
          if (fenced()) return recoveryUnavailable;
          assertActive();
          const result = activeStore.markSeen(command);
          if (result.status === 'ok' || result.status === 'already-seen') notifyViewChange();
          return result;
        },
        seenReceipt(request: Parameters<typeof activeStore.seenReceipt>[0]) {
          if (fenced()) return recoveryUnavailable;
          assertActive();
          return activeStore.seenReceipt(request);
        },
        snapshotHead() {
          if (fenced() || owner !== generation) return recoveryUnavailable;
          return activeStore.snapshotHead();
        }
      };
    },
    r101Source(subject: string) {
      return buildR101Source(subject);
    },
    delta() {
      const generation = owner;
      const activeStore = current?.delta;
      if (!generation || !activeStore) return undefined;
      if (recoveryRequested) {
        const unavailable = (..._args: any[]) => ({ status: 'unavailable' as const });
        return {
          initialize: unavailable, reset: unavailable, grant: unavailable, revoke: unavailable,
          openHandle: unavailable, authorizationState: unavailable, apply: unavailable, read: unavailable
        };
      }
      return {
        initialize(stream: Parameters<typeof activeStore.initialize>[0], wire: Parameters<typeof activeStore.initialize>[1]) {
          if (owner !== generation) return { status: 'unavailable' } as const;
          return activeStore.initialize(stream, wire);
        },
        reset(stream: Parameters<typeof activeStore.reset>[0], wire: Parameters<typeof activeStore.reset>[1]) {
          if (owner !== generation) return { status: 'unavailable' } as const;
          const result = activeStore.reset(stream, wire);
          if (result.status === 'ok') notifyDelta({ kind: 'reset' });
          return result;
        },
        grant(subject: Parameters<typeof activeStore.grant>[0]) {
          if (owner !== generation) return { status: 'invalid' } as const;
          const result = activeStore.grant(subject);
          // A new grant increments the authorization generation and revokes
          // prior handles: old observers are fenced; new observe gets a new
          // handle/generation and fresh baseline.
          if (result.status === 'ok') notifyDelta({ kind: 'revoked', subject });
          return result;
        },
        revoke(subject: Parameters<typeof activeStore.revoke>[0]) {
          if (owner !== generation) return { status: 'unavailable' } as const;
          const result = activeStore.revoke(subject);
          if (result.status === 'ok') notifyDelta({ kind: 'revoked', subject });
          return result;
        },
        openHandle(subject: Parameters<typeof activeStore.openHandle>[0]) {
          if (owner !== generation) return { status: 'unavailable' } as const;
          return activeStore.openHandle(subject);
        },
        authorizationState(subject: Parameters<typeof activeStore.authorizationState>[0]) {
          if (owner !== generation) return { status: 'unavailable' as const };
          return activeStore.authorizationState(subject);
        },
        apply(handle: Parameters<typeof activeStore.apply>[0], wire: Parameters<typeof activeStore.apply>[1]) {
          if (owner !== generation) return { status: 'unavailable' } as const;
          const result = activeStore.apply(handle, wire);
          if (result.status === 'applied') {
            notifyViewChange();
            notifyDelta({ kind: 'frame', wire });
          }
          return result;
        },
        read(handle: Parameters<typeof activeStore.read>[0]) {
          if (owner !== generation) return { status: 'unavailable' } as const;
          return activeStore.read(handle);
        }
      };
    },
    r101View(subject: string) {
      const generation = owner;
      const acquired = current;
      if (!generation || !acquired) return undefined;
      const source = buildR101Source(subject);
      if (!source) return undefined;
      // The store grant is enforced in the R-101 source; when the assembly has
      // app-wide trusted access ports, the same view must also respect them.
      const mayRead = options.ports
        ? bindRequirementReader(options.ports.access, subject)
        : () => true;
      const activeStore = acquired.r101;
      if (!activeStore) return undefined;
      const ports = options.ports;
      const revision = ports
        ? () => {
            const stored = activeStore.contextRevision();
            const external = ports.access.contextRevision?.(subject);
            return external === undefined ? undefined : stored + ':' + String(external);
          }
        : () => activeStore.contextRevision();
      const runtimeGeneration = acquired.runtime.generation();
      const viewRecoveryIncarnation = recoveryState?.incarnation;
      const live = () => owner === generation && runtimeGeneration?.active() === true &&
        recoveryFacadeAlive(viewRecoveryIncarnation) &&
        (!recoveryRequested || recoveryScopeAllowed(subject, 'R-101'));
      const stillReadable = (id: string) => {
        if (!live()) return false;
        try {
          if (!activeStore.contextReadable(subject, id)) return false;
          return mayRead(id) === true;
        } catch {
          return false;
        }
      };
      const snapshotResolver = createViewSnapshotResolver({
        requirements: { source, revision, mayRead, stillReadable, live }
      });
      return createViewClient(runtimeGeneration, source, mayRead,
        () => owner === generation && recoveryFacadeAlive(viewRecoveryIncarnation), undefined, {
        subject,
        revision,
        now: options.ports?.clock ?? (() => Date.now()),
        snapshot: { resolve: snapshotResolver, config: options.ports?.snapshot }
      });
    },
    r101Perception(subject: string) {
      const generation = owner;
      const activeStore = current?.r101;
      if (!generation || !activeStore) return undefined;
      if (recoveryRequested && (!recoveryFresh() || !recoveryScopeAllowed(subject, 'R-101'))) {
        return deriveR101Perception({ status: 'unavailable' });
      }
      return deriveR101Perception(activeStore.read({ subject, requirementId: 'R-101' }));
    },
    // Synthetic REQ-050 dual-source collection facade (#66). Source observations
    // are validated by the pure Adapter domain first; the narrow store owner
    // then rechecks current authorization, account binding, generation, CAS,
    // approval and receipts inside one short write transaction.
    req050() {
      const generation = owner;
      const activeStore = current?.req050;
      if (!generation || !activeStore) return undefined;
      const unavailable = { status: 'unavailable' as const };
      if (recoveryRequested && !recoveryFresh()) {
        const closed = (..._args: any[]) => ({ status: 'unavailable' as const });
        const closedRisk = () => ({
          evaluate: closed, projection: closed, due: closed, candidates: closed, history: closed,
          claim: closed, accept: closed, setConnectivity: closed
        });
        return {
          applyRequirementReadUnit: closed, applyDeploymentReadUnit: closed, checkpoint: closed,
          receipt: closed, notifications: closed, risk: closedRisk, revoke: closed, grant: closed
        };
      }
      const facadeRecoveryIncarnation = recoveryState?.incarnation;
      const fenced = () => recoveryRequested && !recoveryFacadeAlive(facadeRecoveryIncarnation);
      const recoverySubjectDenied = (subject: unknown) =>
        recoveryRequested && (typeof subject !== 'string' || !recoveryScopeAllowed(subject, 'REQ-050'));
      return {
        applyRequirementReadUnit(command: RequirementReadUnitCommand) {
          if (owner !== generation || fenced() || recoverySubjectDenied(command?.subject)) return unavailable;
          const resolved = resolveReadUnitKey(command?.unit);
          if (resolved.status !== 'ok') return { status: 'invalid' as const };
          const gate = activeStore.gate({
            role: 'requirements',
            partitionKey: resolved.key,
            subject: command.subject,
            account: command.account,
            generation: command.generation
          });
          if (gate.status !== 'ok') return gate;
          const validation = validateRequirementReadUnit(resolved.unit, command.readUnit);
          if (validation.status !== 'ok') return { status: validation.status };
          const result = activeStore.commitRequirement({
            partitionKey: resolved.key,
            subject: command.subject,
            account: command.account,
            generation: command.generation,
            mode: command.mode,
            command: command.command,
            digest: command.digest,
            expectedCursor: command.expectedCursor,
            plan: validation.plan
          });
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        applyDeploymentReadUnit(command: DeploymentReadUnitCommand) {
          if (owner !== generation || fenced() || recoverySubjectDenied(command?.subject)) return unavailable;
          const resolved = resolveReadUnitKey(command?.unit);
          if (resolved.status !== 'ok') return { status: 'invalid' as const };
          const gate = activeStore.gate({
            role: 'deployments',
            partitionKey: resolved.key,
            subject: command.subject,
            account: command.account,
            generation: command.generation
          });
          if (gate.status !== 'ok') return gate;
          const validation = validateDeploymentReadUnit(resolved.unit, command.readUnit);
          const result = activeStore.commitDeployment({
            partitionKey: resolved.key,
            subject: command.subject,
            account: command.account,
            generation: command.generation,
            mode: command.mode,
            command: command.command,
            digest: command.digest,
            expectedCursor: command.expectedCursor,
            failedAfterMs: validation.failedAfterMs,
            plan: validation.status === 'ok' ? validation.plan : { kind: 'read-failed', status: validation.status }
          });
          if (result.status === 'ok' || validation.status !== 'ok' ||
            (result.status === 'not-approved' && validation.failedAfterMs !== undefined)) notifyViewChange();
          return result;
        },
        checkpoint(request: Readonly<{ subject: string; source: SourceRole }>) {
          if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
          try {
            return activeStore.checkpoint(request);
          } catch {
            return unavailable;
          }
        },
        receipt(request: Readonly<{ subject: string; source: SourceRole; commandId: string }>) {
          if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return { status: 'unavailable' as const };
          try {
            return activeStore.receipt(request);
          } catch {
            return { status: 'unavailable' as const };
          }
        },
        notifications(request: Readonly<{ subject: string; source: SourceRole }>) {
          if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return { status: 'unavailable' as const };
          try {
            return activeStore.notifications(request);
          } catch {
            return { status: 'unavailable' as const };
          }
        },
        // Trusted Perception risk commands (#67): fixed evaluation clock is
        // supplied by the host/scheduler per call; no wall clock or default
        // threshold exists here. Query/projection goes through openView's
        // additive `perception.risk.read` capability.
        risk() {
          const riskOwner = activeStore.risk;
          function changed<T extends { status: string }>(result: T): T {
            if (result.status === 'ok') notifyViewChange();
            return result;
          }
          const unavailable = { status: 'unavailable' as const };
          if (owner !== generation || fenced()) {
            const closed = (..._args: any[]) => ({ status: 'unavailable' as const });
            return {
              evaluate: closed, projection: closed, due: closed, candidates: closed, history: closed,
              claim: closed, accept: closed, setConnectivity: closed
            };
          }
          return {
            evaluate(request: Readonly<{ subject: string; evaluatedAt: string; dueToken?: string }>) {
              if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
              return changed(riskOwner.evaluate(request));
            },
            projection(request: Readonly<{ subject: string }>) {
              if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
              try {
                return riskOwner.readProjection({ subject: request?.subject, requirementId: 'REQ-050' });
              } catch {
                return unavailable;
              }
            },
            due(request: Readonly<{ subject: string }>) {
              if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
              try {
                return riskOwner.due(request);
              } catch {
                return unavailable;
              }
            },
            candidates(request: Readonly<{ subject: string }>) {
              if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
              try {
                return riskOwner.candidates(request);
              } catch {
                return unavailable;
              }
            },
            history(request: Readonly<{ subject: string }>) {
              if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
              try {
                return riskOwner.history(request);
              } catch {
                return unavailable;
              }
            },
            claim(request: Readonly<{ subject: string; intentKey: string; at: string }>) {
              if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
              return changed(riskOwner.claim(request));
            },
            accept(request: Readonly<{ subject: string; intentKey: string; at: string }>) {
              if (owner !== generation || fenced() || recoverySubjectDenied(request?.subject)) return unavailable;
              return changed(riskOwner.accept(request));
            },
            setConnectivity(request: Readonly<{ connectivity: 'connected' | 'disconnected'; at: string }>) {
              if (owner !== generation || fenced()) return unavailable;
              return changed(riskOwner.setConnectivity(request));
            }
          };
        },
        revoke(request: Readonly<{ subject: string; source: SourceRole; at?: string }>) {
          if (owner !== generation || fenced()) return { status: 'unavailable' as const };
          const result = activeStore.revoke(request);
          if (result.status === 'ok' && recoveryRequested && recoveryFresh() && typeof request?.subject === 'string') {
            const updated = current?.r101?.withdrawRecoveryScope(request.subject, 'REQ-050');
            if (updated) {
              recoveryState = updated;
              if (updated.status === 'blocked' || updated.reconfirmations.length === 0) {
                if (current) {
                  commitRecovery(current, 'blocked', 'unknown', Object.freeze([]), updated.gateJson, updated.incarnation);
                }
              }
            }
          }
          if (result.status === 'ok') notifyViewChange();
          return result;
        },
        grant(request: Readonly<{ subject: string; source: SourceRole }>) {
          if (owner !== generation || fenced() || recoveryRequested) return { status: 'unavailable' as const };
          const result = activeStore.grant(request);
          if (result.status === 'ok') notifyViewChange();
          return result;
        }
      };
    },
    // Perception consumes only Context's committed authorized projection. It
    // never reads storage, models or an external clock.
    req050Perception(subject: string) {
      const generation = owner;
      const activeStore = current?.req050;
      if (!generation || !activeStore) return undefined;
      try {
        if (recoveryRequested && (!recoveryFresh() || !recoveryScopeAllowed(subject, 'REQ-050'))) {
          return deriveReq050Perception({ status: 'unavailable' });
        }
        const ports = options.ports;
        if (ports && (typeof subject !== 'string' || ports.access.mayRead(subject, 'REQ-050') !== true)) {
          return deriveReq050Perception({ status: 'unavailable' });
        }
        const raw = activeStore.readSituationSnapshot({ subject, requirementId: 'REQ-050' });
        const contextResult = raw.status === 'ok'
          ? projectRequirementSituation(raw)
          : { status: 'unavailable' as const };
        return deriveReq050Perception(contextResult);
      } catch {
        return deriveReq050Perception({ status: 'unavailable' });
      }
    },
    ...createViewSessions(options.ports, (verifiedSubject, connected, context) => {
      const generation = owner;
      if (!generation || !current) return;
      const openedIncarnation = recoveryState?.incarnation;
      const recoveryStillAllowed = () => {
        if (!recoveryRequested) return true;
        return recoveryFresh() && recoveryState?.incarnation === openedIncarnation &&
          recoverySubjectAllowed(verifiedSubject);
      };
      const requestAllowed = (request: any) => {
        if (!recoveryRequested) return true;
        if (!recoveryStillAllowed()) return false;
        const scope = request && typeof request === 'object' && typeof request.requirementId === 'string'
          ? request.requirementId : undefined;
        return scope !== undefined && recoveryScopeAllowed(verifiedSubject, scope);
      };
      if (!recoveryStillAllowed()) return;
      const view = current.runtime.openView(
        verifiedSubject, () => owner === generation && connected() && recoveryStillAllowed(), context
      );
      if (!view) return;
      return {
        active: () => owner === generation && view.active() && recoveryStillAllowed(),
        async query(request, signal) {
          if (owner !== generation || !recoveryStillAllowed() || !requestAllowed(request)) return requestUnavailable();
          if (signal?.aborted) return { status: 'cancelled' };
          try {
            const result = await generation.run((_, interrupted) => view.query(request, interrupted), signal);
            if (owner !== generation || !recoveryStillAllowed()) return requestUnavailable();
            return signal?.aborted ? { status: 'cancelled' } : result;
          } catch {
            return owner === generation && signal?.aborted ? { status: 'cancelled' } : requestUnavailable();
          }
        },
        onClose: listener => view.onClose(listener),
        observe(request, observer) {
          if (!requestAllowed(request)) return rejectViewSnapshot(observer, 'unavailable');
          if (typeof view.observe !== 'function') return rejectViewSnapshot(observer, 'unsupported');
          return view.observe(request, observer);
        },
        observeDelta(request, observer) {
          if (!requestAllowed(request)) return rejectViewDelta(observer, 'unavailable');
          if (typeof view.observeDelta !== 'function') return rejectViewDelta(observer, 'unsupported');
          return view.observeDelta(request, observer);
        }
      };
    })
  };
}

export { createNextGenWorkspaceRuntime } from './nextgen.ts';

// Approved Step 1–4 Enterprise Adapter Foundation & Workshop public composition
// factories and real TypeScript types exposed through @worknerve/core/structure.
export {
  openPersistentAdapterFoundation,
  type InstalledPackageSummary,
  type LocalCredentialStatusSummary,
  type PersistentAdapterFoundation,
  type PersistentAdapterFoundationOptions,
  type SubjectGrantInfo
} from './persistent-adapter-foundation.ts';
export {
  type StoredPersonalCredential
} from './adapter-foundation.ts';
export {
  createScopedHttpTransport,
  type HttpOperationEndpoint,
  type ScopedHttpTransportOptions
} from './http-transport.ts';
export {
  createWorkshopSession,
  type HoldoutVerificationCase,
  type HoldoutVerificationInput,
  type HoldoutVerificationReport,
  type InstanceProbeReport,
  type WorkshopApprovalInput,
  type WorkshopConfirmRulesInput,
  type WorkshopObservedCluesInput,
  type WorkshopSessionOptions,
  type WorkshopSessionPhase,
  type WorkshopSessionSnapshot,
  type WorkshopStartInput
} from './workshop-session.ts';
export {
  assembleEnterpriseSubstrate,
  buildMemberOnboardingChecklist,
  planWorkshopUpdate,
  rebindSubstrateForIntranet,
  validateSafeRollback,
  type AssembleEnterpriseSubstrateInput,
  type IntranetRebindOverrides,
  type LocalCliProbeStatus,
  type MemberLocalCapabilities,
  type MemberLocalCredentialStatus,
  type MemberOnboardingChecklist,
  type MemberOnboardingItem,
  type ReboundSubstrateCandidate,
  type RollbackHistoryEntry,
  type RollbackValidationResult,
  type SubstrateCandidate,
  type WorkshopUpdatePlan
} from '../domains/integration/workshop-lifecycle.ts';
export {
  computeManifestDigest,
  type ExternalApprovalRecord,
  type InstalledAssetPackage,
  type LayeredStandardEntry,
  type ProjectedContextAssets
} from '../domains/integration/asset-registry.ts';
export {
  buildDeclarativeEndpoint,
  buildSyncQueryForInstance,
  compileDeclarativeEndpoints,
  computeDynamicCalendarWindow,
  createConfluencePlugin,
  createGitHubPlugin,
  createGitLabPlugin,
  createICalendarPlugin,
  createJenkinsPlugin,
  createJsonPortalPlugin,
  createMattermostPlugin,
  deriveBaseUrlFromTopology,
  deriveEndpointsForTopologyInstance,
  expandInstanceEndpoints,
  expandPortalEndpoints,
  expandSyncUnits,
  parseStrictIcsWindow,
  resolveConfiguredPortalPlugins,
  type DeclarativeEndpointSpec,
  type DeclarativeHttpEndpoint,
  type DeclarativeInstanceEndpointSpec,
  type DeclarativeScopeOperationSpec,
  type DeclarativeTokenHeader,
  type GitHubPluginOptions,
  type ICalendarPluginOptions,
  type IcsFeedParseOptions,
  type IcsFeedParseResult,
  type IcsFeedParser,
  type IcsParsedDay,
  type IcsParsedEntry,
  type JsonPortalPluginOptions,
  type SyncQueryOptions,
  type SyncUnitSpec
} from '../domains/adapter/plugins/index.ts';
export {
  DEFAULT_CALENDAR_CADENCE_MS,
  DEFAULT_MAX_PAGES_PER_UNIT,
  DEFAULT_STANDARD_CADENCE_MS,
  MAX_SYNC_BACKOFF_MS,
  computeExponentialBackoffMs,
  computeSourceCadenceMs,
  createSyncScheduler,
  entityKindsForSyncCapability,
  isCalendarSource,
  type ReconcileBaselineCallbackInput,
  type RunScheduledSyncInput,
  type RunScheduledSyncResult,
  type SkippedSourceRecord,
  type SourceSyncStateSnapshot,
  type SyncPageCallbackInput,
  type SyncPageCallbackOutput,
  type SyncSchedulerOptions,
  type SyncSchedulerService,
  type SyncUnitRunResult,
  type SyncedEntityCounts
} from '../domains/adapter/sync-scheduler.ts';
export {
  type CorrelationSnapshot,
  type MultiHopChain,
  type ResolvedRelation
} from '../domains/adapter/correlation-engine.ts';
export {
  projectCustomLayers,
  type ProjectCustomLayersInput,
  type ProjectedLayerItem,
  type ProjectedLayerView
} from '../domains/adapter/layer-projector.ts';
export {
  projectEnterpriseToNextGen,
  type EnterpriseClockSkewWarning,
  type EnterpriseNextGenProjection,
  type EnterpriseScheduleHistoryEntry,
  type ProjectEnterpriseToNextGenOptions,
  type ProjectableCorrelationSnapshot
} from '../domains/adapter/enterprise-nextgen-projector.ts';
export {
  type BoundSourceInstance,
  type OpenPluginRegistry
} from '../domains/adapter/plugin-registry.ts';
export {
  analyzeEnterpriseAskMap,
  buildAskMapLlmContext,
  collectRequirementHostArtifacts,
  matchEntityInPrompt,
  type AskMapAction,
  type AskMapBridgePort,
  type AskMapDataSource,
  type AskMapDirectSnapshotInput,
  type AskMapHighlight,
  type AskMapLlmPromptPayload,
  type AskMapOutcome,
  type AskMapRequest,
  type AskMapResponse,
  type AskMapRuntimeHealth,
  type AskMapSuggestedWorkspace,
  type MatchedAskEntity
} from '../domains/context/ask-map-analyzer.ts';
export {
  analyzeSetupIntent,
  buildSetupAssemblyInput,
  buildSetupIntentLlmPrompt,
  type ParsedPlatformHint,
  type SetupIntentAnalysis,
  type SetupIntentKind
} from '../domains/context/setup-intent-parser.ts';
export {
  DEFAULT_MAX_CONTEXT_CHARS,
  formatPortfolioOverviewContext,
  formatSnapshotContextForTarget,
  resolveTargetLabelFromSnapshot,
  truncateContextText,
  type ContextStandardSummary,
  type FormatPortfolioOverviewOptions
} from '../domains/context/context-formatter.ts';
export {
  MAX_LINKS_PER_SESSION,
  canResolveTargetInSnapshot,
  createSessionBindingTransition,
  sameBusinessTarget,
  scoreSessionAgainstSnapshot,
  type SessionBindingMutationAction,
  type SessionBindingTransitionInput,
  type SessionBindingTransitionResult,
  type SessionSearchContextText,
  type SessionTargetSuggestion,
  type StoredSessionLink,
  type TopologyRepoHint,
  type WorkspaceGitClue
} from '../domains/binding/session-matcher.ts';
export {
  evaluateKnowledgeGuardTransition,
  isQuarantineBlocking,
  triageFeedbackSubmission,
  validateRollbackSafety,
  type EvolutionRollbackCheckInput,
  type EvolutionRollbackCheckResult,
  type KnowledgeGuardEvent,
  type QuarantineTransition,
  type TriageFeedbackDecision,
  type TriageFeedbackInput
} from '../domains/evolution/index.ts';
export {
  createUnifiedBusinessContext,
  type BusinessCapabilitiesReport,
  type BusinessEvidenceResult,
  type BusinessTraverseEdge,
  type BusinessTraverseNode,
  type BusinessTraverseOptions,
  type BusinessTraverseResult,
  type InstallWithRollbackResult,
  type SubmitBusinessFeedbackInput,
  type SubmitBusinessFeedbackResult,
  type UnifiedBusinessContextService,
  type UnifiedBusinessQueryOptions,
  type UnifiedBusinessQueryResult
} from './unified-business-context.ts';
export {
  openWorkNerveKernelV2,
  type KernelV2DeltaListener,
  type OpenWorkNerveKernelV2Options,
  type WorkNerveKernelV2
} from './v2-kernel.ts';
