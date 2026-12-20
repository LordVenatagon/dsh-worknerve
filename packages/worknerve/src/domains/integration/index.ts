import type { Owner } from '@worknerve/contracts/structure';

// General installation remains unavailable. Isolated exercises only select
// compiled capabilities and verified data. Offline reviews remain candidates.
export const owner = { id: 'integration', kind: 'domain', design: 'DD08' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}
