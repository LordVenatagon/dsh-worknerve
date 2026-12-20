import type { Owner } from '@worknerve/contracts/structure';

// General installation remains unavailable. The isolated Cedar exercise
// selects compiled capabilities only. Offline reviews remain candidates.
export const owner = { id: 'integration', kind: 'domain', design: 'DD08' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}
