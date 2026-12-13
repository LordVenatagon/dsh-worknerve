import type { ViewClient, ViewResult } from '@worknerve/contracts/view';
import { readRequirements, type RequirementSource } from '../domains/context/index.ts';
import type { RuntimeGeneration } from '../runtime/index.ts';

export function requestUnavailable(): Readonly<{ status: 'unavailable' }> {
  return { status: 'unavailable' };
}

export function createViewClient(
  generation: RuntimeGeneration | undefined,
  source: RequirementSource | undefined,
  mayRead: (id: string) => boolean,
  current: () => boolean = () => true
): ViewClient {
  return {
    async query(request, signal): Promise<ViewResult> {
      const { capability, requirementId } = request;
      await Promise.resolve();
      if (!generation?.active() || !current()) return requestUnavailable();
      if (signal?.aborted) return { status: 'cancelled' };
      if (capability !== 'requirements.read') return { status: 'unsupported' };
      if (!source) return requestUnavailable();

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
