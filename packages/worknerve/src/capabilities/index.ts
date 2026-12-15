import type { ViewClient, ViewQueryResult } from '@worknerve/contracts/view';
import type { RequirementContextReader } from '../domains/context/graph.ts';
import { readRequirements, type RequirementSource } from '../domains/context/index.ts';
import {
  createRequirementPager, hasForbiddenRequirementSelector, isPaginatedRequirementRequest, type RequirementPager
} from '../domains/context/continuation.ts';
import type { ReadContext } from '../kernels/authorization/index.ts';
import type { RuntimeGeneration } from '../runtime/index.ts';

export function requestUnavailable(): Readonly<{ status: 'unavailable' }> {
  return { status: 'unavailable' };
}

export interface ViewClientOptions {
  readonly subject?: string;
  readonly readContext?: ReadContext;
  // Trusted authorization fence for bounded requirements.read continuations.
  // Legacy unpaginated reads keep their previous behavior when it is absent.
  readonly revision?: () => string | number | undefined;
  // Trusted clock used for continuation expiry; defaults to Date.now().
  readonly now?: () => number;
}

export function createViewClient(
  generation: RuntimeGeneration | undefined,
  source: RequirementSource | undefined,
  mayRead: (id: string) => boolean,
  current: () => boolean = () => true,
  context?: RequirementContextReader,
  options?: ViewClientOptions
): ViewClient {
  let pager: RequirementPager | undefined;
  function requirementPager(): RequirementPager | undefined {
    if (!source) return undefined;
    if (!pager) {
      const subject = options?.subject;
      if (typeof subject !== 'string' || subject.length === 0) return undefined;
      pager = createRequirementPager(
        source,
        {
          mayRead: id => mayRead(id),
          revision: () => options?.revision?.()
        },
        {
          subject,
          scope: options?.readContext?.scope ?? null,
          destination: options?.readContext?.destination ?? null,
          purpose: 'requirements.read'
        },
        options?.now === undefined ? {} : { now: options.now }
      );
      generation?.onClose(() => pager?.close());
    }
    return pager;
  }

  return {
    async query(request, signal): Promise<ViewQueryResult> {
      const { capability, requirementId } = request;
      await Promise.resolve();
      if (!generation?.active() || !current()) {
        pager?.close();
        return requestUnavailable();
      }
      if (signal?.aborted) return { status: 'cancelled' };
      if (capability !== 'requirements.read' && capability !== 'requirements.context.read') {
        return { status: 'unsupported' };
      }
      if (capability === 'requirements.context.read') {
        // Paged selectors and continuations belong only to requirements.read;
        // a token from another purpose is never interpreted by Context.
        if (isPaginatedRequirementRequest(request) || hasForbiddenRequirementSelector(request)) {
          return { status: 'invalid-request' };
        }
        if (!context || !requirementId) return requestUnavailable();
        try {
          const result = context.query(requirementId);
          if (!generation.active()) return requestUnavailable();
          return signal?.aborted ? { status: 'cancelled' } : result;
        } catch {
          return requestUnavailable();
        }
      }
      if (!source) return requestUnavailable();

      if (isPaginatedRequirementRequest(request)) {
        const activePager = requirementPager();
        if (!activePager) return requestUnavailable();
        try {
          const result = activePager.query(request, {
            live: () => generation.active() && current(),
            cancelled: () => signal?.aborted === true
          });
          if (!generation.active() || !current()) return requestUnavailable();
          return signal?.aborted ? { status: 'cancelled' } : result;
        } catch {
          return requestUnavailable();
        }
      }
      if (hasForbiddenRequirementSelector(request)) return { status: 'invalid-request' };

      try {
        const result = readRequirements(source, mayRead, requirementId);
        if (!generation.active()) return requestUnavailable();
        return signal?.aborted ? { status: 'cancelled' } : result;
      } catch {
        return requestUnavailable();
      }
    },
    onClose(listener) {
      return generation?.onClose(listener) ?? (() => {});
    }
  };
}
