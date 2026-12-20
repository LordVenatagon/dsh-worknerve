import { parseStrictJson } from '@worknerve/contracts/delta';
import { canonicalJsonText } from '../domains/adapter/nextgen.ts';
import { exactRecord } from '../domains/adapter/release-log.ts';
import { releaseProfile } from '../domains/adapter/release-mapping.ts';
import { releaseWorkflow } from '../domains/adapter/release-rules.ts';
import { sha256Hex } from './digest.ts';

export const digestText = async (text: string) => 'sha256:' + await sha256Hex(text);
export const digestId = (value: unknown): value is string =>
  typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);
export const trialId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value);
export type ScheduleScope = Readonly<{ tenant: string; project: string; ticket: 'R-101' }>;
export function readTrialJson(text: string, limit: number): unknown {
  if (typeof text !== 'string' || text.length > limit || new TextEncoder().encode(text).length > limit)
    throw Error('Invalid trial size');
  const parsed = parseStrictJson(text);
  if (!parsed.ok) throw Error('Invalid trial data');
  return parsed.value;
}

// Small, closed data format. No paths, executable extension, identity,
// permission, key, approval or native records can travel in this file.
export function packageText(scope: ScheduleScope, candidate: string, terms: unknown) {
  return canonicalJsonText({ format: 'change-desk.trial/1', version: 1, scope,
    profile: releaseProfile, candidate, terms }) + '\n';
}

// Verify the exact same bytes in the offline verifier and in the installed
// Runtime. Reconstruct terms from compiled choices, never load supplied code.
export function readPackage(text: string, scope: ScheduleScope, candidate: string) {
  const value = readTrialJson(text, 2048);
  if (!digestId(candidate) || !exactRecord(value, ['format', 'version', 'scope', 'profile', 'candidate', 'terms']) ||
      !exactRecord(value.terms, ['process', 'state', 'action', 'field'])) throw Error('Unexpected package');
  const { process, state, field } = value.terms;
  const workflow = releaseWorkflow(process, state);
  if (!workflow || (field !== 'plannedDate' && field !== 'shipOn') ||
      text !== packageText(scope, candidate, { ...workflow, field })) throw Error('Incompatible package');
  return Object.freeze({ id: 'trial.' + candidate.slice(7), ...workflow, field });
}

export function reportText(scope: ScheduleScope, candidate: string, artifact: string, oracle: string) {
  return canonicalJsonText({
    format: 'change-desk.offline-check/1', scope, profile: releaseProfile, candidate, artifact, oracle,
    passed: ['distinct-edition', 'schedule-and-evidence', 'wrong-field', 'wrong-action', 'wrong-account', 'incomplete']
  }) + '\n';
}
