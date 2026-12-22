import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkCoverage, checkHandover } from '../design-coverage.mjs';
import { calculation } from '../engineering-snapshot.mjs';

const source = () => JSON.parse(readFileSync(new URL('../../docs/architecture/engineering-control.json', import.meta.url)));

test('candidate handover requires per-obligation evidence, distinct dispositions and exact revision', () => {
  const coverage = checkCoverage(source());
  const sha = 'a'.repeat(40);
  const rows = coverage.obligations.map(row =>
    '| `' + row.id + '` | ' + (row.issue === 37 ? 'ORIGINAL' : row.followup ? 'HANDOFF' : 'PASS') + ' | [case](' + row.entry + ') |');
  const report = ['<!-- M01 evidence -->', 'Candidate ' + sha, ...rows, '<!-- /M01 evidence -->'].join('\n');
  const review = text => checkHandover(coverage, text, sha, file => file !== 'unknown');
  assert.equal(review(report).reviewIndex, 'linked');
  assert.equal(review(report).formalExit, 'unverified');
  for (const broken of [
    report.replace(sha, 'b'.repeat(40)), report.replace(rows[0], ''), report.replace(rows[3], rows[0]),
    report.replace('WN-M01-FOUNDATION.md', 'unknown'), report.replace('PASS', 'FAIL'), report.replace('PASS', 'NOT RUN'),
    report.replace('WN-M01-FOUNDATION.md', '../../package.json'),
    report.replace('WN-M01-FOUNDATION.md', 'WN-M01-FOUNDATION.md#nonexistent'),
    report.replace('PASS', 'HANDOFF'), report.replace('HANDOFF', 'PASS'), report + report,
  ]) assert.equal(review(broken).reviewIndex, 'blocked');
});
const evaluate = registry => calculation(registry, {
  commit: 'a'.repeat(40), proofs: { [registry.events[0].id]: true },
}, '2026-12-13T00:00:00Z');

test('fixed design maps to the two real tasks without implying implementation or formal exit', () => {
  const current = evaluate(source());
  assert.deepEqual(current.designCoverage.errors, []);
  assert.equal(current.designCoverage.obligations.length, 76);
  for (const id of ['legacyOracle', 'atlasP2Original', 'unsupportedVsEmpty', 'j05Evidence', 'ciLeastPrivilege']) {
    assert.ok(current.designCoverage.obligations.some(row => row.id === id), 'missing obligation ' + id);
  }
  assert.equal(current.stages[0].percent, 50);
  assert.equal(current.stages[0].ready, false);
  assert.equal(current.operationalStatus, 'not_operational');
});

test('a changed live acceptance contract cannot inherit the reviewed browser assignments', () => {
  const snapshot = calculation(source(), { commit: 'a'.repeat(40), tasks: { 50: { body: 'changed' } } },
    '2026-12-13T00:00:00Z');
  assert.equal(snapshot.designCoverage.mapping, 'blocked');
  assert.equal(snapshot.dataHealth, 'partial');
  assert.equal(snapshot.stages[0].percent, null);
});

test('every design assignment is independently necessary, including deferred ownership', () => {
  for (const row of checkCoverage(source()).obligations) {
    const registry = source();
    const tasks = registry.capabilities.find(c => c.issue === row.issue).designTasks;
    tasks[row.task] = tasks[row.task].filter(id => id !== row.id);
    assert.ok(evaluate(registry).designCoverage.errors.includes('unassigned ' + row.id));
    if (row.task === 'laterConditions') {
      assert.ok(row.followup.owner && row.followup.target && row.followup.trigger);
    }
  }
});

test('stage ordering is immaterial but the J04 dependency chain cannot be edited away', () => {
  const registry = source();
  registry.stages.reverse();
  assert.equal(evaluate(registry).dataHealth, 'current');
  for (const stage of registry.stages.filter(s => s.requires.length)) {
    const expected = stage.requires;
    stage.requires = [];
    const result = evaluate(registry);
    assert.equal(result.dataHealth, 'partial');
    assert.deepEqual(result.stages.find(s => s.id === stage.id).waitingFor, expected);
    stage.requires = expected;
  }
  registry.stages.shift();
  assert.equal(evaluate(registry).dataHealth, 'partial');
  const different = source();
  different.baselineId = 'OTHER-BASELINE';
  assert.equal(evaluate(different).dataHealth, 'partial');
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
    (_, b) => { b.prs = []; },
    (_, b) => { b.prs = [38, 39]; },
    (_, b) => b.designTasks.laterConditions.push(b.designTasks.storage.pop()),
    (_, b) => { delete b.designTasks; },
  ]) {
    const registry = source();
    mutate(...registry.capabilities);
    assert.equal(evaluate(registry).designCoverage.mapping, 'blocked');
  }
});

test('old partial deliveries cannot accept #50 and a full count cannot sign a stage decision', () => {
  const registry = source();
  const old = registry.events[0];
  const followup = { ...old, id: 'SYNTHETIC-50', capability: registry.capabilities[1].id,
    issue: 50, pr: 56, head: 'b'.repeat(40), delivery: 'c'.repeat(40) };
  registry.events.push(followup);
  const facts = { commit: 'a'.repeat(40), proofs: { [old.id]: true, [followup.id]: true } };
  const snapshot = () => calculation(registry, facts, '2026-12-13T00:00:00Z');
  assert.equal(snapshot().dataHealth, 'partial');
  assert.equal(snapshot().stages[0].percent, null);
  followup.pr = 54;
  assert.equal(snapshot().dataHealth, 'partial');
  followup.pr = 58;
  const result = snapshot();
  assert.equal(result.dataHealth, 'current');
  assert.equal(result.stages[0].registeredScopeComplete, true);
  assert.deepEqual(result.stages[0].exitBlockers, ['trusted_stage_decision_missing']);
  assert.equal(result.stages[0].formalExit, 'unverified');
  assert.equal(result.stages[0].ready, false);
  assert.deepEqual(result.stages[1].waitingFor, ['M01']);
});

test('repair provenance is mandatory and never grants acceptance by itself', () => {
  const registry = source();
  const cap = registry.capabilities.find(c => c.issue === 50);
  assert.deepEqual(evaluate(registry).stages[0].exitBlockers,
    ['registration_incomplete', 'trusted_stage_decision_missing']);
  cap.prs = cap.prs.filter(pr => pr !== 58);
  const missing = evaluate(registry);
  assert.equal(missing.designCoverage.mapping, 'blocked');
  assert.equal(missing.stages[0].percent, null);
  assert.ok(missing.stages[0].exitBlockers.includes('evidence_incomplete'));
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

test('the newly registered obligations must point at the sentence that states them', () => {
  const result = checkCoverage(source(), name => {
    const doc = readFileSync(new URL('../../docs/architecture/software/' + name + '.md', import.meta.url), 'utf8');
    return name === 'ENGINEERING' ? doc.replace('原独立 oracle', '其他 oracle') : doc;
  });
  assert.ok(result.errors.includes('wrong anchor text legacyOracle'));
});

test('Workbench edits outside joint delivery relocate all three anchors without repinning', () => {
  const check = change => checkCoverage(source(), name => {
    const doc = readFileSync(new URL('../../docs/architecture/software/' + name + '.md', import.meta.url), 'utf8');
    return name === 'WORKBENCH' ? change(doc.replaceAll('\r\n', '\n')) : doc;
  });
  const refs = result => result.obligations.filter(r => r.source.startsWith('WORKBENCH:'));
  const original = refs(check(doc => doc));
  const shifted = check(doc => 'Intro\n\n' + doc);
  assert.deepEqual(shifted.errors, []);
  assert.equal(original.length, 3);
  assert.deepEqual(refs(shifted), original.map(row => ({ ...row,
    source: 'WORKBENCH:' + (Number(row.source.split(':')[1]) + 2) })));
  for (const prefix of ['#### 7.2 ', '#### 7.3 ', '**D. 合流实现与验收']) {
    assert.ok(check(doc => prefix + 'duplicate\n' + doc).errors.includes('design changed, recheck WORKBENCH'));
  }
});
