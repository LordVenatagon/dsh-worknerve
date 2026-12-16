import type {
  ContextResourceRef,
  RequirementView,
  ViewRequest,
  ViewSnapshotData,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';
import type { RequirementSource } from '../domains/context/index.ts';
import {
  hasForbiddenRequirementSelector,
  isPaginatedRequirementRequest
} from '../domains/context/continuation.ts';
import type {
  ContextReadPolicy,
  RequirementContextReader,
  RequirementContextSource
} from '../domains/context/graph.ts';
import type {
  SnapshotAuthResult,
  SnapshotProjectionResult,
  ViewSnapshotAuthority,
  ViewSnapshotChangeSource,
  ViewSnapshotResolved
} from '../domains/context/snapshot.ts';

function validRevision(value: unknown): value is string | number {
  return (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value));
}

function readRevision(read: () => string | number | undefined): string | number | undefined {
  try {
    const value = read();
    return validRevision(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function safePermit(check: () => boolean): boolean {
  try {
    return check() === true;
  } catch {
    return false;
  }
}

type SnapshotAccessGuard = () => 'ok' | 'revoked' | 'unavailable';
function snapshotGuard(guard: SnapshotAccessGuard | undefined): 'ok' | 'revoked' | 'unavailable' {
  if (typeof guard !== 'function') return 'ok';
  try {
    const status = guard();
    return status === 'revoked' ? 'revoked' : status === 'unavailable' ? 'unavailable' : 'ok';
  } catch {
    return 'unavailable';
  }
}

export interface RequirementSnapshotOptions {
  readonly source?: RequirementSource;
  readonly revision: () => string | number | undefined;
  readonly mayRead: (id: string) => boolean;
  // Current permission for already delivered requirement ids. Defaults to mayRead.
  readonly stillReadable?: (id: string) => boolean;
  readonly live: () => boolean;
  // Optional trusted client-level authorization guard (for example the
  // managed Delta store subject grant). Revoked/unavailable fails closed
  // before reading or delivering a Snapshot fallback.
  readonly authorize?: SnapshotAccessGuard;
}

export interface ContextSnapshotOptions {
  readonly reader?: RequirementContextReader;
  readonly policy?: ContextReadPolicy;
  readonly source?: RequirementContextSource;
  readonly changes?: ViewSnapshotChangeSource;
  readonly live: () => boolean;
  readonly authorize?: SnapshotAccessGuard;
}

export interface ViewSnapshotResolverOptions {
  readonly requirements?: RequirementSnapshotOptions;
  readonly context?: ContextSnapshotOptions;
  // Additive authorized timeline snapshot lifecycle (#68 real managed entry).
  // `read` is the same authorized projection used by timeline query.
  readonly timeline?: TimelineSnapshotOptions;
}

export interface TimelineSnapshotOptions {
  readonly read: (request: ViewRequest) => WorkbenchTimelineResult;
  readonly revision: () => string | number | undefined;
  readonly live: () => boolean;
  readonly authorize?: SnapshotAccessGuard;
  // True once the owning ViewClient observed authorization loss; closes the
  // snapshot permanently as revoked.
  readonly revoked?: () => boolean;
  readonly stillAllowed?: () => boolean;
  readonly mayRead?: (id: string) => boolean;
  readonly changes?: ViewSnapshotChangeSource;
}

const nodeFields = ['label', 'state', 'plannedDate'] as const;
const evidenceFields = ['label', 'observedAt', 'source', 'version'] as const;

function deliveryRefs(result: Extract<ViewSnapshotData, { requirementId: string }>): ContextResourceRef[] {
  const refs: ContextResourceRef[] = [];
  const requirementId = result.requirementId;
  // The additive REQ-050 situation result shares the `status: 'ok'` +
  // requirementId shape but is not a graph snapshot projection.
  if (!('nodes' in result)) return refs;
  for (const node of result.nodes) {
    refs.push({ kind: 'node', requirementId, nodeId: node.id });
    for (const field of nodeFields) {
      if (node[field] !== undefined) {
        refs.push({ kind: 'node-field', requirementId, nodeId: node.id, field });
      }
    }
  }
  for (const edge of result.edges) {
    refs.push({ kind: 'edge', requirementId, edgeId: edge.id });
  }
  for (const item of result.evidence) {
    refs.push({ kind: 'evidence', requirementId, evidenceId: item.id });
    for (const field of evidenceFields) {
      if (item[field] !== undefined) {
        refs.push({ kind: 'evidence-field', requirementId, evidenceId: item.id, field });
      }
    }
  }
  return refs;
}

function createRequirementAuthority(
  request: ViewRequest & { capability: 'requirements.read' },
  options: RequirementSnapshotOptions
): ViewSnapshotAuthority | undefined {
  const source = options.source;
  if (!source || typeof source.cut !== 'function' || typeof source.head !== 'function') return undefined;
  const trustedSource = source as RequirementSource & {
    cut: NonNullable<RequirementSource['cut']>;
    head: NonNullable<RequirementSource['head']>;
  };
  const requirementId = request.requirementId;
  const query = 'requirements.read:' + (requirementId === undefined ? '*' : String(requirementId));
  const stillReadable = options.stillReadable ?? options.mayRead;

  function read(): SnapshotProjectionResult {
    const guard = snapshotGuard(options.authorize);
    if (guard === 'revoked') return { status: 'revoked' };
    if (guard === 'unavailable') return { status: 'unavailable' };
    let cut;
    try {
      cut = trustedSource.cut();
    } catch {
      return { status: 'unavailable' };
    }
    if (!cut || cut.status !== 'ok') return { status: 'unavailable' };
    if (!Array.isArray(cut.ids) || !Array.isArray(cut.records)) return { status: 'unavailable' };
    const byId = new Map<string, RequirementView>();
    for (const record of cut.records) {
      // Ignore records without a usable public id. A malformed hidden or
      // unauthorized record must never make an authorized observer fail; an
      // authorized id whose record is missing/invalid is handled below like
      // readRequirements (coverage becomes unknown).
      if (!record || typeof record !== 'object') continue;
      const recordId = (record as { id?: unknown }).id;
      if (typeof recordId !== 'string' || recordId.length === 0) continue;
      if (!byId.has(recordId)) byId.set(recordId, record);
    }
    const selection = requirementId === undefined
      ? { ids: cut.ids, coverage: cut.coverage === 'complete' ? 'complete' as const : 'unknown' as const }
      : { ids: [requirementId as string], coverage: 'unknown' as const };
    let coverage: 'complete' | 'unknown' = selection.coverage;
    const rows: RequirementView[] = [];
    for (const id of new Set(selection.ids)) {
      if (typeof id !== 'string' || id.length === 0) {
        coverage = 'unknown';
        continue;
      }
      let allowed: boolean;
      try {
        allowed = options.mayRead(id) === true;
      } catch {
        return { status: 'unavailable' };
      }
      if (!allowed) continue;
      const record = byId.get(id);
      if (!record || record.id !== id) {
        coverage = 'unknown';
        continue;
      }
      if (typeof record.title !== 'string' || typeof record.plannedDate !== 'string') {
        coverage = 'unknown';
        continue;
      }
      rows.push(Object.freeze({ id, title: record.title, plannedDate: record.plannedDate }));
    }
    if (requirementId !== undefined && rows.length === 0) return { status: 'unavailable' };
    return {
      status: 'ok',
      result: Object.freeze({
        status: 'ok' as const,
        requirements: Object.freeze(rows),
        coverage
      })
    };
  }

  return {
    query,
    watch(listener) {
      if (typeof source.watch !== 'function') return undefined;
      try {
        const unsubscribe = source.watch(listener);
        return typeof unsubscribe === 'function' ? unsubscribe : undefined;
      } catch {
        return undefined;
      }
    },
    head() {
      try {
        const result = source.head?.();
        if (!result || result.status !== 'ok') return undefined;
        const head = result.head;
        return (typeof head === 'string' && head.length > 0) ||
          (typeof head === 'number' && Number.isFinite(head)) ? head : undefined;
      } catch {
        return undefined;
      }
    },
    authorize(): SnapshotAuthResult {
      const guard = snapshotGuard(options.authorize);
      if (guard === 'revoked') return { status: 'revoked' };
      if (guard === 'unavailable') return { status: 'unavailable' };
      if (!safePermit(options.live)) return { status: 'closed', reason: 'generation-closed' };
      const revision = readRevision(options.revision);
      return revision === undefined ? { status: 'unavailable' } : { status: 'ok', revision };
    },
    read,
    stillAuthorized(result) {
      if (!('requirements' in result)) return false;
      if (snapshotGuard(options.authorize) !== 'ok') return false;
      if (!safePermit(options.live)) return false;
      for (const row of result.requirements) {
        if (!safePermit(() => stillReadable(row.id))) return false;
      }
      return true;
    }
  };
}

function createContextAuthority(
  request: ViewRequest & { capability: 'requirements.context.read'; requirementId: string },
  options: ContextSnapshotOptions
): ViewSnapshotAuthority | undefined {
  const reader = options.reader;
  const policy = options.policy;
  const source = options.source;
  const changes = options.changes;
  if (!reader || !policy || !source || !changes || typeof changes.head !== 'function') return undefined;
  const trustedPolicy: ContextReadPolicy = policy;
  const requirementId = request.requirementId;
  const query = 'requirements.context.read:' + requirementId;
  let lastSourceVersion: string | number | undefined;

  function stillAuthorized(result: ViewSnapshotData): boolean {
    if (!('requirementId' in result) || result.requirementId !== requirementId) return false;
    if (snapshotGuard(options.authorize) !== 'ok') return false;
    if (!safePermit(options.live)) return false;
    if (!safePermit(() => trustedPolicy.mayReadRequirement(requirementId))) return false;
    if (!deliveryRefs(result).every(resource => safePermit(() => trustedPolicy.mayReadResource(resource)))) return false;
    return safePermit(() => trustedPolicy.mayReadRequirement(requirementId));
  }

  return {
    query,
    watch(listener) {
      if (typeof changes.watch !== 'function') return undefined;
      try {
        const unsubscribe = changes.watch(listener);
        return typeof unsubscribe === 'function' ? unsubscribe : undefined;
      } catch {
        return undefined;
      }
    },
    head() {
      try {
        const result = changes.head();
        if (!result || result.status !== 'ok') return undefined;
        const head = result.head;
        return (typeof head === 'string' && head.length > 0) ||
          (typeof head === 'number' && Number.isFinite(head)) ? head : undefined;
      } catch {
        return undefined;
      }
    },
    authorize(): SnapshotAuthResult {
      const guard = snapshotGuard(options.authorize);
      if (guard === 'revoked') return { status: 'revoked' };
      if (guard === 'unavailable') return { status: 'unavailable' };
      if (!safePermit(options.live)) return { status: 'closed', reason: 'generation-closed' };
      const revision = readRevision(() => policy.revision());
      return revision === undefined ? { status: 'unavailable' } : { status: 'ok', revision };
    },
    read(): SnapshotProjectionResult {
      const guard = snapshotGuard(options.authorize);
      if (guard === 'revoked') return { status: 'revoked' };
      if (guard === 'unavailable') return { status: 'unavailable' };
      try {
        const version = source.version(requirementId);
        const versionBefore = version.status === 'ok' ? version.version : undefined;
        const result = reader.query(requirementId);
        if (result.status === 'ok') {
          lastSourceVersion = versionBefore;
          return { status: 'ok', result };
        }
        return { status: 'unavailable' };
      } catch {
        return { status: 'unavailable' };
      }
    },
    stillAuthorized,
    confirmTail(expected, expectedRevision) {
      const guard = snapshotGuard(options.authorize);
      if (guard === 'revoked') return 'revoked';
      if (guard === 'unavailable') return 'unavailable';
      if (!safePermit(options.live)) return 'closed';
      if (lastSourceVersion === undefined) return 'unavailable';
      if (!('requirementId' in expected) || expected.requirementId !== requirementId) return 'changed';
      const refs = deliveryRefs(expected);
      for (let round = 0; round < 2; round += 1) {
        let version: string | number;
        try {
          const current = source.version(requirementId);
          if (current.status !== 'ok') return 'unavailable';
          version = current.version;
        } catch {
          return 'unavailable';
        }
        if (version !== lastSourceVersion) return 'changed';
        if (!safePermit(() => trustedPolicy.mayReadRequirement(requirementId))) return 'revoked';
        if (!refs.every(resource => safePermit(() => trustedPolicy.mayReadResource(resource)))) return 'revoked';
        let after: string | number;
        try {
          const current = source.version(requirementId);
          if (current.status !== 'ok') return 'unavailable';
          after = current.version;
        } catch {
          return 'unavailable';
        }
        if (after !== lastSourceVersion) return 'changed';
        if (!safePermit(() => trustedPolicy.mayReadRequirement(requirementId))) return 'revoked';
        if (!refs.every(resource => safePermit(() => trustedPolicy.mayReadResource(resource)))) return 'revoked';
      }
      if (!safePermit(options.live)) return 'closed';
      // The final external call is the trusted authorization revision read.
      // A revocation or authorized commit in any preceding permission/version
      // hook must have advanced the trusted revision; equality is required.
      const currentRevision = readRevision(() => trustedPolicy.revision());
      if (currentRevision === undefined) return 'unavailable';
      if (currentRevision !== expectedRevision) return 'changed';
      return 'same';
    }
  };
}

function createTimelineAuthority(
  request: ViewRequest,
  options: TimelineSnapshotOptions
): ViewSnapshotAuthority | undefined {
  if (typeof options.read !== 'function' || typeof options.revision !== 'function' ||
      typeof options.live !== 'function') return undefined;
  const requirementId = typeof request.requirementId === 'string' && request.requirementId.length > 0
    ? request.requirementId
    : undefined;
  if (request.requirementId !== undefined && requirementId === undefined) return undefined;
  const lifecycle = request.lifecycle === 'completed' ? 'completed' : 'active';
  const expectedScope = requirementId === undefined ? lifecycle : 'requirement';
  const query = 'workbench.timeline.read:' + (requirementId ?? ('lifecycle:' + lifecycle));
  const isTimelineOk = (result: unknown): result is Extract<ViewSnapshotData, { status: 'ok'; items: unknown }> =>
    !!result && typeof result === 'object' && (result as { status?: unknown }).status === 'ok' &&
    'items' in result && 'businessTimeZone' in result && 'version' in result;
  const matches = (result: ViewSnapshotData): boolean => {
    if (!isTimelineOk(result)) return false;
    if (result.scope !== expectedScope) return false;
    if (requirementId !== undefined) {
      return result.items.length === 1 && result.items[0]?.id === requirementId;
    }
    return result.items.every(item => item.lifecycle === lifecycle);
  };

  function revoked(): boolean {
    try {
      if (typeof options.revoked === 'function' && options.revoked() === true) return true;
      if (typeof options.stillAllowed === 'function' && options.stillAllowed() !== true) return true;
    } catch {
      return true;
    }
    return false;
  }

  function stillAuthorized(result: ViewSnapshotData): boolean {
    if (snapshotGuard(options.authorize) !== 'ok') return false;
    if (!safePermit(options.live)) return false;
    if (revoked()) return false;
    if (!matches(result)) return false;
    if (!isTimelineOk(result)) return false;
    if (typeof options.mayRead === 'function') {
      return result.items.every(item => safePermit(() => options.mayRead?.(item.id) === true));
    }
    return true;
  }

  return {
    query,
    watch(listener) {
      if (!options.changes || typeof options.changes.watch !== 'function') return undefined;
      try {
        const unsubscribe = options.changes.watch(listener);
        return typeof unsubscribe === 'function' ? unsubscribe : undefined;
      } catch {
        return undefined;
      }
    },
    head() {
      try {
        if (options.changes && typeof options.changes.head === 'function') {
          const result = options.changes.head();
          if (!result || result.status !== 'ok') return undefined;
          const head = result.head;
          if ((typeof head === 'string' && head.length > 0) ||
              (typeof head === 'number' && Number.isFinite(head))) return head;
          return undefined;
        }
        // No trusted change head was supplied (for example an injected
        // polling-only source): the authorization revision is the stable head;
        // canonical confirmations still detect visible projection changes.
        return readRevision(() => options.revision());
      } catch {
        return undefined;
      }
    },
    authorize(): SnapshotAuthResult {
      const guard = snapshotGuard(options.authorize);
      if (guard === 'revoked') return { status: 'revoked' };
      if (guard === 'unavailable') return { status: 'unavailable' };
      if (!safePermit(options.live)) return { status: 'closed', reason: 'generation-closed' };
      if (revoked()) return { status: 'revoked' };
      const revision = readRevision(() => options.revision());
      return revision === undefined ? { status: 'unavailable' } : { status: 'ok', revision };
    },
    read(): SnapshotProjectionResult {
      const guard = snapshotGuard(options.authorize);
      if (guard === 'revoked') return { status: 'revoked' };
      if (guard === 'unavailable') return { status: 'unavailable' };
      if (revoked()) return { status: 'revoked' };
      try {
        const result = options.read(request);
        if (result && result.status === 'ok' && matches(result)) {
          return { status: 'ok', result };
        }
        return revoked() ? { status: 'revoked' } : { status: 'unavailable' };
      } catch {
        return revoked() ? { status: 'revoked' } : { status: 'unavailable' };
      }
    },
    stillAuthorized
  };
}

export function createViewSnapshotResolver(
  options: ViewSnapshotResolverOptions
): (request: ViewRequest) => ViewSnapshotResolved {
  return request => {
    if (!request || typeof request !== 'object') {
      return { status: 'rejected', reason: 'invalid-request' };
    }
    const capability = request.capability;
    if (capability === 'workbench.timeline.read') {
      if (isPaginatedRequirementRequest(request) || hasForbiddenRequirementSelector(request)) {
        return { status: 'rejected', reason: 'invalid-request' };
      }
      const lifecycle = (request as { lifecycle?: unknown }).lifecycle;
      if (lifecycle !== undefined && lifecycle !== 'active' && lifecycle !== 'completed') {
        return { status: 'rejected', reason: 'invalid-request' };
      }
      const timelineOptions = options.timeline;
      if (!timelineOptions) return { status: 'rejected', reason: 'unavailable' };
      const authority = createTimelineAuthority(request, timelineOptions);
      return authority ? { status: 'ok', authority } : { status: 'rejected', reason: 'unsupported' };
    }
    if (capability !== 'requirements.read' && capability !== 'requirements.context.read') {
      return { status: 'rejected', reason: 'unsupported' };
    }
    if (isPaginatedRequirementRequest(request) || hasForbiddenRequirementSelector(request)) {
      return { status: 'rejected', reason: 'invalid-request' };
    }
    if (capability === 'requirements.read') {
      const requirementOptions = options.requirements;
      if (!requirementOptions || !requirementOptions.source) {
        return { status: 'rejected', reason: 'unavailable' };
      }
      const authority = createRequirementAuthority(
        request as ViewRequest & { capability: 'requirements.read' },
        requirementOptions
      );
      return authority
        ? { status: 'ok', authority }
        : { status: 'rejected', reason: 'unsupported' };
    }
    const contextOptions = options.context;
    if (!contextOptions || !contextOptions.reader || !contextOptions.policy) {
      return { status: 'rejected', reason: 'unavailable' };
    }
    const requirementId = request.requirementId;
    if (typeof requirementId !== 'string' || requirementId.length === 0) {
      return { status: 'rejected', reason: 'unavailable' };
    }
    const authority = createContextAuthority(
      request as ViewRequest & { capability: 'requirements.context.read'; requirementId: string },
      contextOptions
    );
    return authority
      ? { status: 'ok', authority }
      : { status: 'rejected', reason: 'unsupported' };
  };
}
