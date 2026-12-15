import type { Owner } from '@worknerve/contracts/structure';
import type {
  RequirementSituationResult, SituationDeploymentCoverage, SituationLimitation, ContextCoverage
} from '@worknerve/contracts/view';
import type { SituationRun } from '@worknerve/contracts/sources';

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

// Additive deterministic Perception derivation for the synthetic REQ-050
// situation (#66). The committed Context result is the only input. An unknown
// deployment outcome stays explicitly unknown (known=false); it is never
// coerced to false/success/complete. A verified failed-run fact makes outcome
// "failed" even when deployment coverage is only partial.
export type R050PerceptionInput =
  | RequirementSituationResult
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' }>;

export type R050PerceptionResult =
  | Readonly<{
      requirementId: string;
      version: string;
      rescheduled: boolean;
      original: string;
      plannedDate: string;
      occurrences: readonly Readonly<{ prior: string; next: string }>[];
      scheduleCoverage: ContextCoverage;
      deployment: Readonly<{
        outcome: 'unknown' | 'failed';
        known: boolean;
        coverage: SituationDeploymentCoverage;
        limitations: readonly SituationLimitation[];
        runs: readonly SituationRun[];
      }>;
      quality: Readonly<{
        coverage: SituationDeploymentCoverage;
        limitations: readonly SituationLimitation[];
      }>;
    }>
  | Readonly<{ status: 'unavailable' }>;

export function deriveReq050Perception(input: R050PerceptionInput): R050PerceptionResult {
  if (!input || input.status !== 'ok') return Object.freeze({ status: 'unavailable' as const });
  return Object.freeze({
    requirementId: input.requirementId,
    version: input.version,
    rescheduled: input.schedule.rescheduled,
    original: input.schedule.original,
    plannedDate: input.schedule.plannedDate,
    occurrences: input.schedule.occurrences,
    scheduleCoverage: input.schedule.coverage,
    deployment: Object.freeze({
      outcome: input.deployment.outcome,
      known: input.deployment.outcome !== 'unknown',
      coverage: input.deployment.coverage,
      limitations: input.deployment.limitations,
      runs: input.deployment.runs
    }),
    quality: input.quality
  });
}
