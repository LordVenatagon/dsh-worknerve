// Reproduce the #37/#50 omission experiment against the original public delivery.
// Run from the reviewed checkout. Read only public GitHub records, never post results.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const commit = '1630f193e9b77d0bbac872bb9c5297efa9617196';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', 'HEAD'), commit);
assert.equal(git('status', '--porcelain', '--', 'scripts/engineering-snapshot.mjs'), '');
const { calculation, collect, repository } = await import(pathToFileURL(resolve('scripts/engineering-snapshot.mjs')));
assert.equal(repository, 'LordVenatagon/dsh-worknerve');
const registry = JSON.parse(git('show', commit + ':docs/architecture/engineering-control.json'));
assert.deepEqual(registry.capabilities.map(c => c.issue), [37, 50]);
const read = async path => JSON.parse(execFileSync('gh', ['api', '--method', 'GET', 'repos/' + repository + path], {
  encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
}));
const facts = await collect(registry, read, commit, repository.split('/')[0]);
assert.deepEqual(facts.errors, {}, 'Incomplete GitHub evidence. Do not compare percentages.');
const now = new Date().toISOString();
for (const [experiment, input] of [
  ['registered', registry],
  ['omit #50 in memory', { ...registry, capabilities: registry.capabilities.filter(c => c.issue !== 50) }],
]) {
  const result = calculation(input, facts, now);
  assert.equal(result.dataHealth, 'current');
  const { scope, confirmedAccepted, percent, ready } = result.stages.find(s => s.id === 'M01');
  console.log({ commit, experiment, scope, confirmedAccepted, percent, ready, status: result.operationalStatus });
}
console.log('Registration experiment only. Neither result authorizes stage exit.');
