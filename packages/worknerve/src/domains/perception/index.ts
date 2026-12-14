import type { Owner } from '@worknerve/contracts/structure';

// personal strategies, observations and delivery eligibility. No business implementation yet.
export const owner = { id: 'perception', kind: 'domain', design: 'DD06' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}

// Deterministic derivation only. Context supplies the committed snapshot; this
// module never reads storage, models or an external clock.
export type R101PerceptionInput = Readonly<{
  original: string;
  current: string;
  occurrences: readonly Readonly<{ prior: string; next: string }>[];
  coverage: 'complete' | 'unknown';
}>;

export type R101PerceptionResult =
  | Readonly<{
      next: string;
      changed: boolean;
      original: string;
      occurrences: readonly Readonly<{ prior: string; next: string }>[];
      coverage: 'complete' | 'unknown';
    }>
  | Readonly<{ status: 'unavailable' }>;

export function deriveR101Perception(
  input: R101PerceptionInput | Readonly<{ status: 'unavailable' }>
): R101PerceptionResult {
  if ('status' in input) return { status: 'unavailable' };
  return {
    next: input.current,
    changed: input.occurrences.length > 0,
    original: input.original,
    occurrences: input.occurrences,
    coverage: input.coverage
  };
}
