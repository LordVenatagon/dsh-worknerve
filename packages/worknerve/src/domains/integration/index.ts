import type { Owner } from '@worknerve/contracts/structure';

// Installation and activation remain unavailable. The separate offline
// release review produces only candidate evidence.
export const owner = { id: 'integration', kind: 'domain', design: 'DD08' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}
