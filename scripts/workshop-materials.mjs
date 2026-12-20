// Public simulated enterprise inputs. The selection is a deployment, never
// a requested rule, answer, filename or platform URL.
import { readFileSync } from 'node:fs';
import { readTrialJson } from '../packages/worknerve/src/composition/release-package.ts';
import { trialReleasePages } from './trial-release-log.mjs';

const load = name => readTrialJson(readFileSync(new URL('../examples/change-desk/' + name, import.meta.url), 'utf8'), 16384);
const [linden] = load('sample.json');
const alternatives = load('alternative-deployments.json');
const definitions = load('definitions.json');
const targets = new Map([
  ['orchid', ['orchid', 'rollout', trialReleasePages('orchid', 7)]],
  ['cedar', ['cedar', 'gated', trialReleasePages('cedar', 7)]],
  ['linden', ['linden', 'bay', linden]],
  ['orchid-alternate', ['orchid', 'rollout', alternatives['orchid-alternate']]],
  ['cedar-alternate', ['cedar', 'gated', alternatives['cedar-alternate']]],
  ['linden-alternate', ['linden', 'bay', alternatives['linden-alternate']]],
  ['missing', ['linden', 'bay', linden]],
  ['conflict', ['linden', 'bay', linden]]
]);

export function workshopMaterials(key, supplement) {
  if (!targets.has(key)) throw Error('Unknown deployment');
  const [tenant, project, pages] = targets.get(key);
  const sample = !supplement && key.endsWith('-alternate') ? pages.slice(0, -1) : pages;
  const definition = key === 'conflict' ? { ...definitions.linden, delivery: 'plannedDate', testing: 'shipOn' }
    : definitions[key];
  return { tenant, project, capture: JSON.stringify([sample]),
    definition: supplement && definition ? JSON.stringify(definition) : undefined };
}
