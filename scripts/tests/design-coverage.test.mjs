import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkCoverage } from '../design-coverage.mjs';
import { calculation } from '../engineering-snapshot.mjs';

const source = () => JSON.parse(readFileSync(new URL('../../docs/architecture/engineering-control.json', import.meta.url)));
const evaluate = registry => calculation(registry, {
  commit: 'a'.repeat(40), proofs: { [registry.events[0].id]: true },
}, '2026-12-13T00:00:00Z');

test('fixed design maps to the two real tasks without implying implementation or formal exit', () => {
  const current = evaluate(source());
  assert.deepEqual(current.designCoverage.errors, []);
  assert.equal(current.designCoverage.obligations.length, 38);
  assert.equal(current.stages[0].percent, 50);
  assert.equal(current.stages[0].ready, false);
  assert.equal(current.operationalStatus, 'not_operational');
});

test('deleting #50 and every one of its assignments cannot produce 1/1 ready', () => {
  const registry = source();
  registry.capabilities = registry.capabilities.filter(c => c.issue !== 50);
  const snapshot = evaluate(registry);
  assert.equal(snapshot.dataHealth, 'partial');
  assert.equal(snapshot.stages[0].percent, null);
  assert.ok(snapshot.stages.every(s => !s.ready));
  assert.ok(snapshot.stages[1].waitingFor.includes('M01'));
  assert.ok(snapshot.designCoverage.errors.includes('unassigned repository'));
});

test('reject missing subcases, wrong owner, duplicate, incorrect stage, reassignment or silent deferral', () => {
  for (const mutate of [
    (_, b) => b.designTasks.storage.splice(1, 1),
    (a, b) => { a.designTasks.storage = b.designTasks.storage; delete b.designTasks.storage; },
    (_, b) => b.designTasks.connection.push('boundedQueue'),
    (_, b) => { b.stage = 'M2'; },
    (_, b) => { b.issue = 37; },
    (_, b) => { b.requires = []; },
    (_, b) => b.designTasks.laterConditions.push(b.designTasks.storage.pop()),
    (_, b) => { delete b.designTasks; },
  ]) {
    const registry = source();
    mutate(...registry.capabilities);
    assert.equal(evaluate(registry).designCoverage.mapping, 'blocked');
  }
});

test('a changed obligation or additional design row requires renewed reconciliation', () => {
  const result = checkCoverage(source(), name => {
    const doc = readFileSync(new URL('../../docs/architecture/software/' + name + '.md', import.meta.url), 'utf8');
    if (name === 'WORKBENCH') return doc.replaceAll('bounded queue', '');
    return name === 'ENGINEERING' ? doc + '\n| §12 new outcome | required | #50 |' : doc;
  });
  assert.ok(result.errors.includes('design changed, recheck WORKBENCH'));
  assert.ok(result.errors.some(msg => msg.startsWith('unmapped source row')));
});
