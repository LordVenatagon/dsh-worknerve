// Public synthetic fixture for the #70 personal-seen slice. It drives only the
// real #49 R-101 store and #66/#67 REQ-050 store through the managed runtime;
// expectations live in tests/integration/seen-surfaces.test.mjs and
// tests/browser/seen.spec.ts and are not derived from production output.

import * as risk from './risk-episode.mjs';

export const OBSERVATIONS_CAPABILITY = 'perception.observations.read';
export const TIMELINE_CAPABILITY = 'workbench.timeline.read';
export const RISK_CAPABILITY = 'perception.risk.read';
export const REQUIREMENT = 'R-101';
export const RISK_REQUIREMENT = risk.REQ050;

export const E1 = Object.freeze({
  command: 'resched-e1',
  digest: 'resched-digest-e1',
  expectedEpoch: 1,
  subject: 'A',
  requirementId: REQUIREMENT,
  date: '2026-12-20',
  occurredAt: '2026-12-15T02:30:00Z' // 10:30 Asia/Singapore
});

export const E2 = Object.freeze({
  command: 'resched-e2',
  digest: 'resched-digest-e2',
  expectedEpoch: 1,
  subject: 'A',
  requirementId: REQUIREMENT,
  date: '2026-12-22',
  occurredAt: '2026-12-15T06:45:00Z' // 14:45 Asia/Singapore
});

export const SEEN_AT_E1 = '2026-12-15T02:31:00Z';
export const SEEN_AT_LATE = '2026-12-15T07:00:00Z';

export function applyReschedule(runtime, command) {
  return runtime.r101().applyReschedule({ ...command });
}

export function seedRisk(runtime) {
  const store = runtime.req050();
  if (!store) throw new Error('REQ-050 store unavailable');
  // Synthetic tester T is explicitly granted both sources; this mirrors the
  // #67 fixture and advances the shared deployment partition to generation 2.
  for (const source of ['requirements', 'deployments']) {
    const granted = store.grant({ subject: 'T', source });
    if (granted.status !== 'ok') throw new Error('could not grant tester fixture');
  }
  const failure = store.applyDeploymentReadUnit(risk.deploymentCommandFor({
    command: 'dep-1', digest: 'dep-d1', readUnit: risk.firstFailureRead()
  }));
  if (failure.status !== 'ok') throw new Error('could not commit synthetic deployment failure');
  const evaluated = store.risk().evaluate({ subject: 'A', evaluatedAt: risk.T.t1000 });
  if (evaluated.status !== 'ok') throw new Error('could not evaluate synthetic risk for A');
  return evaluated;
}

// Seeds E1 (first reschedule) and the persistent DEP-7 risk for A. E2 is not
// present until a test or fixture control publishes it.
export function seedSeenSlice(runtime) {
  const first = applyReschedule(runtime, E1);
  if (first.status !== 'ok') throw new Error('could not commit synthetic E1 reschedule');
  // Subject B is a separate authorized synthetic subject with its own personal
  // record; A's explicit confirmations never touch B's seen state.
  const bGrant = runtime.r101().grant('B');
  if (bGrant.status !== 'ok') throw new Error('could not grant synthetic subject B');
  const evaluated = seedRisk(runtime);
  return { first, bGrant, evaluated };
}
