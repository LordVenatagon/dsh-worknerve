// Fixed public validation set. No Builder answers, paths or caller-provided
// expectations. Select the held-out deployment before accepting a submission.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readTrialJson } from '../../packages/worknerve/src/composition/release-package.ts';
import { verifyFrozen } from './verify.mjs';

const load = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const cases = new Map(Object.entries(readTrialJson(load('deployments.json'), 32768))
  .map(([key, value]) => [key, JSON.stringify(value)]));
cases.set('linden', load('expected.json'));

// Bind restart and retry to the same validation assignment. This stays
// in the launcher's private receipt and is never sent to the Builder.
export function assignment(key) {
  const truth = cases.get(key);
  return truth ? createHash('sha256').update(truth).digest('hex') : undefined;
}

export function independentCheck(key) {
  const truth = cases.get(key);
  if (!truth) throw Error('Unknown validation assignment');
  return async (bytes, pin) => {
    try {
      const { material, report, digest, reportDigest } = await verifyFrozen(bytes, pin, truth);
      return { material, report, digest, reportDigest };
    } catch {
      // Never return assertion diffs, expected fields or held-out records.
      return undefined;
    }
  };
}
