import type { Owner } from '@worknerve/contracts/structure';

// Evolution domain owner (DD08 / ED-07 / J02-A).
// Keeps bare structure-probe checkAvailability() returning 'unavailable' per structure.test.mjs.
export const owner = { id: 'evolution', kind: 'domain', design: 'DD08' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}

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
} from './governance.ts';
