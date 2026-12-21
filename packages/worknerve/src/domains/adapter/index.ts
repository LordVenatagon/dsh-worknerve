import type { Owner } from '@worknerve/contracts/structure';

// read units, checkpoints and coverage. No business implementation yet.
export const owner = { id: 'adapter', kind: 'domain', design: 'DD05' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}

export * from './registry.ts';
