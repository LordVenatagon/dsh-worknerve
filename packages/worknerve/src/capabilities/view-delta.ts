import type { ViewRequest } from '@worknerve/contracts/view';
import {
  hasForbiddenRequirementSelector,
  isPaginatedRequirementRequest
} from '../domains/context/continuation.ts';
import {
  projectRequirementsView,
  VIEW_DELTA_PROJECTION,
  type ViewDeltaAuthority,
  type ViewDeltaCheck,
  type ViewDeltaResolved,
  type ViewDeltaSource,
  type ViewDeltaState
} from '../domains/context/delta-view.ts';
import type { ViewSnapshotData } from '@worknerve/contracts/view';

export interface RequirementDeltaOptions {
  readonly source?: ViewDeltaSource;
  readonly subject: string;
  readonly mayRead: (id: string) => boolean;
  readonly live: () => boolean;
  // Optional trusted authorization revision hook. When present, a missing,
  // throwing or changing value during a capture is never treated as current.
  readonly revision?: () => string | number | undefined;
}

export interface ViewDeltaResolverOptions {
  readonly requirements?: RequirementDeltaOptions;
}

function validRevision(value: unknown): value is string | number {
  return (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value));
}

function createRequirementDeltaAuthority(
  request: ViewRequest & { capability: 'requirements.read' },
  options: RequirementDeltaOptions
): ViewDeltaAuthority | undefined {
  const source = options.source;
  if (!source || typeof source.watch !== 'function' || typeof source.open !== 'function') return undefined;
  const requirementId = request.requirementId;
  const query = 'requirements.read:' + (requirementId === undefined ? '*' : String(requirementId));
  const authority: ViewDeltaAuthority = {
    query,
    projection: VIEW_DELTA_PROJECTION,
    subject: options.subject,
    watch(listener) {
      try {
        const unsubscribe = source.watch(listener);
        return typeof unsubscribe === 'function' ? unsubscribe : undefined;
      } catch {
        return undefined;
      }
    },
    open() {
      try {
        const opened = source.open(options.subject);
        if (!opened || typeof opened !== 'object') return { status: 'unavailable' };
        if (opened.status === 'unauthorized') return { status: 'unauthorized' };
        if (opened.status !== 'ok' || !opened.lease ||
            typeof opened.lease.read !== 'function') return { status: 'unavailable' };
        return { status: 'ok', lease: opened.lease };
      } catch {
        return { status: 'unavailable' };
      }
    },
    project(state: ViewDeltaState) {
      return projectRequirementsView(state, { requirementId, mayRead: options.mayRead });
    },
    stillAuthorized(result: ViewSnapshotData, _state?: ViewDeltaState): ViewDeltaCheck {
      let live: boolean;
      try {
        live = options.live() === true;
      } catch {
        return 'closed';
      }
      if (!live) return 'closed';
      if (!('requirements' in result) || !Array.isArray(result.requirements)) return 'unavailable';
      for (const row of result.requirements) {
        if (requirementId !== undefined && row.id !== requirementId) return 'revoked';
        let allowed: boolean;
        try {
          allowed = options.mayRead(row.id) === true;
        } catch {
          return 'unavailable';
        }
        if (!allowed) return 'revoked';
      }
      let permitted: boolean;
      try {
        permitted = options.live() === true;
      } catch {
        return 'closed';
      }
      return permitted ? 'ok' : 'closed';
    }
  };
  if (typeof options.revision === 'function') {
    return {
      ...authority,
      revision() {
        const value = options.revision?.();
        if (!validRevision(value)) throw new Error('Delta view authorization revision unavailable');
        return value;
      }
    };
  }
  return authority;
}

export function createViewDeltaResolver(
  options: ViewDeltaResolverOptions
): (request: ViewRequest) => ViewDeltaResolved {
  return request => {
    if (!request || typeof request !== 'object') {
      return { status: 'rejected', reason: 'invalid-request' };
    }
    const capability = request.capability;
    if (capability !== 'requirements.read' && capability !== 'requirements.context.read') {
      return { status: 'rejected', reason: 'unsupported' };
    }
    if (isPaginatedRequirementRequest(request) || hasForbiddenRequirementSelector(request)) {
      return { status: 'rejected', reason: 'invalid-request' };
    }
    // Delta is enabled only for the versioned requirements.read projection.
    // Context snapshots keep their existing Snapshot/invalidation contract.
    if (capability !== 'requirements.read') {
      return { status: 'rejected', reason: 'unsupported' };
    }
    const requirementOptions = options.requirements;
    if (!requirementOptions || !requirementOptions.source) {
      return { status: 'rejected', reason: 'unavailable' };
    }
    const authority = createRequirementDeltaAuthority(
      request as ViewRequest & { capability: 'requirements.read' },
      requirementOptions
    );
    return authority
      ? { status: 'ok', authority }
      : { status: 'rejected', reason: 'unsupported' };
  };
}
