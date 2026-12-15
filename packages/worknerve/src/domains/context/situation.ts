import type {
  ContextCoverage, RequirementSituationResult, SituationDeploymentCoverage, SituationLimitation
} from '@worknerve/contracts/view';
import type { SituationSourceSnapshot } from '@worknerve/contracts/sources';

// Pure Context projection for the synthetic REQ-050 situation (#66). It
// consumes only an authorized committed snapshot supplied by composition:
// no storage, model or clock access. Known requirement reschedules stay
// separate from the deployment facet. Deployment outcome is "failed" only
// when a verified failed-run fact exists; missing/partial coverage never
// becomes success, completion, deletion or full coverage.

export type SituationProjectionInput =
  | SituationSourceSnapshot
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' }>;

function hash64(text: string): string {
  let first = 0x811c9dc5 >>> 0;
  let second = 0x9e3779b9 >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return first.toString(16).padStart(8, '0') + second.toString(16).padStart(8, '0');
}

function normalizeCoverage(value: unknown): ContextCoverage {
  return value === 'complete' || value === 'partial' ? value : 'unknown';
}

export function projectRequirementSituation(input: SituationProjectionInput): RequirementSituationResult {
  if (!input || input.status !== 'ok') return Object.freeze({ status: 'unavailable' as const });

  const occurrences = Object.freeze(input.schedule.occurrences.map(item =>
    Object.freeze({ prior: item.prior, next: item.next })
  ));
  const scheduleCoverage = normalizeCoverage(input.schedule.coverage);
  // Deployment source is ordinary pagination without consistency proof or an
  // approved segment cursor. A snapshot claiming "complete" is never trusted
  // as full coverage; it fails closed to unknown (known failed facts may still
  // make outcome "failed" from verified positive evidence only).
  const rawDeploymentCoverage = normalizeCoverage(input.deployment.coverage);
  const deploymentCoverage: SituationDeploymentCoverage = rawDeploymentCoverage === 'partial' ? 'partial' : 'unknown';
  const runs = Object.freeze([...input.deployment.runs]
    .sort((left, right) => left.runId < right.runId ? -1 : left.runId > right.runId ? 1 : 0)
    .map(run => Object.freeze({
      runId: run.runId,
      status: run.status,
      sourceVersion: run.sourceVersion,
      observedAt: run.observedAt
    })));
  const outcome: 'unknown' | 'failed' = runs.some(run => run.status === 'failed') ? 'failed' : 'unknown';

  const deploymentLimitations: SituationLimitation[] = [];
  if (deploymentCoverage === 'partial') deploymentLimitations.push('source-partial');
  if (deploymentCoverage === 'unknown') deploymentLimitations.push('source-unknown');
  const frozenDeploymentLimitations = Object.freeze(deploymentLimitations);
  const limitations: SituationLimitation[] = [];
  if (scheduleCoverage === 'unknown') limitations.push('source-unknown');
  limitations.push(...deploymentLimitations);
  const frozenLimitations = Object.freeze([...new Set(limitations)]);

  let qualityCoverage: SituationDeploymentCoverage;
  if (scheduleCoverage === 'unknown' && deploymentCoverage === 'unknown') qualityCoverage = 'unknown';
  else qualityCoverage = 'partial';

  const schedule = Object.freeze({
    original: input.schedule.original,
    plannedDate: input.schedule.plannedDate,
    rescheduled: occurrences.length > 0,
    occurrences,
    coverage: scheduleCoverage
  });
  const deployment = Object.freeze({
    outcome,
    coverage: deploymentCoverage,
    limitations: frozenDeploymentLimitations,
    runs
  });
  const quality = Object.freeze({ coverage: qualityCoverage, limitations: frozenLimitations });
  const versionBody = JSON.stringify([
    input.requirementId,
    schedule.original, schedule.plannedDate, schedule.rescheduled,
    schedule.occurrences.map(item => [item.prior, item.next]), schedule.coverage,
    deployment.outcome, deployment.coverage, deployment.limitations,
    deployment.runs.map(run => [run.runId, run.status, run.sourceVersion, run.observedAt]),
    quality.coverage, quality.limitations
  ]);
  return Object.freeze({
    status: 'ok' as const,
    requirementId: input.requirementId,
    version: 's1:' + hash64(versionBody),
    schedule,
    deployment,
    quality
  });
}
