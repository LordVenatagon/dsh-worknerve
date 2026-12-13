import test from 'node:test';
import assert from 'node:assert/strict';
import { registeredCalculation as calculation, freshness, validate, collect, repository } from '../engineering-snapshot.mjs';

const at = '2026-12-10T14:00:00Z', later = '2026-12-11T14:00:00Z', commit = 'a'.repeat(40), head = 'b'.repeat(40);
const delivery = 'c'.repeat(40);
const capability = (id = 'CAP-A', requires = []) => ({ id, title: id, stage: 'M01', module: 'F01', issue: 37, prs: [39], requires });
const accepted = (id = 'ACCEPT-A', c = 'CAP-A') => ({ id, type: 'accepted', capability: c, at, issue: 37, pr: 39,
  head, delivery, decisionComment: 100, verificationComment: 101 });
const registry = (events = [], capabilities = [capability()]) => ({ schemaVersion: 1, baselineId: 'WN-ENGINEERING-01',
  stages: [{ id: 'M01', title: 'foundation', requires: [] }, { id: 'M2', title: 'vertical', requires: ['M01'] }], capabilities, events });
const obs = (proofs = {}, extras = {}) => ({ commit, tasks: { 37: { state: 'closed', state_reason: 'completed' } },
  prs: { 39: { state: 'merged', number: 39 } }, proofs, ...extras });
test('closed task / merged PR alone contributes zero accepted capability', () => {
  const s = calculation(registry(), obs(), later);
  assert.equal(s.scopeProgress.percent, 0);
  assert.equal(s.stages[1].percent, null);
  assert.equal(s.operationalStatus, 'not_operational');
  assert.equal(s.stages[1].ready, false);
});
test('V03: failed / missing verification is not counted and data gaps are not normal progress', () => {
  const s = calculation(registry([accepted()]), obs({ 'ACCEPT-A': false }, { errors: { 'review:37': 'missing' } }), later);
  assert.equal(s.capabilities[0].state, 'evidence_unverified');
  assert.equal(s.scopeProgress.confirmedAccepted, 0);
  assert.equal(s.scopeProgress.percent, null);
  assert.equal(s.dataHealth, 'partial');
});
test('V04: task workflow changes do not change baseline scope or accepted count', () => {
  const data = registry([accepted()]);
  const a = calculation(data, obs({ 'ACCEPT-A': true }), later);
  const b = calculation(data, obs({ 'ACCEPT-A': true }, { tasks: { 37: { state: 'open' }, 1012: { state: 'open' } } }), later);
  assert.deepEqual(a.scopeProgress, b.scopeProgress);
});
test('V05: duplicate event replay is idempotent; conflicting same ID rejects the snapshot', () => {
  const one = accepted();
  assert.equal(validate(registry([one, { ...one }])).length, 1);
  assert.throws(() => validate(registry([one, { ...one, decisionComment: 1012 }])), /Conflicting replay/);
});
test('V06/V07: acceptance rolls up to module and stage, not into an unbaselined next stage', () => {
  const rows = [capability(), capability('CAP-B', ['CAP-A'])];
  const before = calculation(registry([], rows), obs(), later);
  assert.deepEqual(before.criticalPath, ['CAP-A', 'CAP-B']);
  const one = calculation(registry([accepted()], rows), obs({ 'ACCEPT-A': true }), later);
  assert.equal(one.modules.F01.percent, 50);
  assert.deepEqual(one.criticalPath, ['CAP-B']);
  const two = calculation(registry([accepted(), accepted('ACCEPT-B', 'CAP-B')], rows), obs({ 'ACCEPT-A': true, 'ACCEPT-B': true }), later);
  assert.equal(two.stages[0].ready, true);
  assert.equal(two.stages[1].ready, false);
  assert.deepEqual(two.stages[1].waitingFor, []);
});
test('V07: adding a prerequisite changes the critical path and invalidates downstream acceptance', () => {
  const rows = [
    capability('CAP-A'),
    { ...capability('CAP-B'), stage: 'M2', module: 'F02' },
  ];
  const proofs = obs({ 'ACCEPT-B': true });
  const initial = registry([accepted('ACCEPT-B', 'CAP-B')], rows);
  const changed = {
    ...initial, baselineId: 'WN-ENGINEERING-02',
    capabilities: [rows[0], { ...rows[1], requires: ['CAP-A'] }],
  };
  const before = calculation(initial, proofs, later);
  const after = calculation(changed, proofs, later);

  assert.deepEqual(before.criticalPath, ['CAP-A']);
  assert.equal(before.capabilities[1].state, 'accepted');
  assert.equal(before.stages[1].confirmedAccepted, 1);
  assert.deepEqual(after.criticalPath, ['CAP-A', 'CAP-B']);
  assert.deepEqual(after.capabilities[1].blockedBy, ['CAP-A']);
  assert.equal(after.capabilities[1].state, 'dependency_invalidated');
  assert.equal(after.stages[1].confirmedAccepted, 0);
  assert.equal(after.stages[1].ready, false);
});

test('V07: revoking a prerequisite reopens the full path and rolls back stage readiness', () => {
  const rows = [
    capability('CAP-A'),
    { ...capability('CAP-B', ['CAP-A']), stage: 'M2', module: 'F02' },
    { ...capability('CAP-C', ['CAP-B']), stage: 'M3', module: 'F03' },
  ];
  const data = registry([
    accepted(), accepted('ACCEPT-B', 'CAP-B'), accepted('ACCEPT-C', 'CAP-C'),
    { id: 'REVOKE-A', capability: 'CAP-A', type: 'revoked', at: later, issue: 37, decisionComment: 102 },
  ], rows);
  data.stages.push({ id: 'M3', title: 'domain', requires: ['M2'] });
  const proofs = obs({ 'ACCEPT-A': true, 'ACCEPT-B': true, 'ACCEPT-C': true, 'REVOKE-A': true });
  const before = calculation(data, proofs, at);
  const after = calculation(data, proofs, later);

  assert.deepEqual(before.criticalPath, []);
  assert.deepEqual(before.stages.map((s) => s.ready), [true, true, true]);
  assert.deepEqual(after.criticalPath, ['CAP-A', 'CAP-B', 'CAP-C']);
  assert.deepEqual(after.capabilities.map((c) => c.state), ['revoked', 'dependency_invalidated', 'dependency_invalidated']);
  assert.deepEqual(after.capabilities.map((c) => c.blockedBy), [[], ['CAP-A'], ['CAP-B']]);
  assert.deepEqual(after.stages.map((s) => s.ready), [false, false, false]);
  assert.deepEqual(after.stages.map((s) => s.waitingFor), [[], ['M01'], ['M2']]);
  assert.deepEqual(after.stages.map((s) => s.confirmedAccepted), [0, 0, 0]);
});
test('V08/V09: revocation removes accepted progress and is traceable without erasing history', () => {
  const all = registry([accepted(), { id: 'REVOKE-A', capability: 'CAP-A', type: 'revoked', at: later, issue: 37, decisionComment: 102 }]);
  const o = obs({ 'ACCEPT-A': true, 'REVOKE-A': true });
  const before = calculation(all, o, at), after = calculation(all, o, later);
  assert.equal(before.scopeProgress.percent, 100);
  assert.equal(after.scopeProgress.percent, 0);
  assert.deepEqual(after.recentEvents.map((e) => e.type), ['accepted', 'revoked']);
  assert.match(after.recentEvents[1].decisionUrl, /issuecomment-102/);
});
test('V12: unchanged differs from missing, stale, partial and a failed source read', () => {
  const good = calculation(registry(), obs(), later), now = Date.parse(later), expected = { now, commit };
  assert.equal(freshness(good, expected, good), 'unchanged');
  assert.equal(freshness(null, expected), 'missing');
  assert.equal(freshness(null, { ...expected, readError: true }), 'read_error');
  assert.equal(freshness(good, { ...expected, newerRunFailed: true }), 'stale');
  assert.equal(freshness(good, { ...expected, now: now + 15 * 3_600_000 }), 'stale');
  assert.equal(freshness(good, { ...expected, commit: head }), 'stale');
  assert.equal(freshness({ ...good, dataHealth: 'partial' }, expected), 'partial');
  assert.equal(freshness(good, expected, { ...good, baselineId: 'DIFFERENT' }), 'current_without_comparable_history');
});
test('cyclic capability graph fails before generation', () => {
  assert.throws(() => validate(registry([], [capability('CAP-A', ['CAP-B']), capability('CAP-B', ['CAP-A'])])), /Circular/);
});
test('verification requires exact head, distinct sessions, owner decision, ancestry and genuine CI', async () => {
  const issueURL = 'https://api.github.com/repos/' + repository + '/issues/37';
  const data = new Map([
    ['/issues/37', { number: 37, state: 'open' }],
    ['/pulls/39', { number: 39, merged: true, merge_commit_sha: delivery, base: { ref: 'main', repo: { full_name: repository } }, head: { sha: head } }],
    ['/issues/comments/100', { issue_url: issueURL, user: { login: 'owner' }, author_association: 'OWNER', created_at: at, body: 'Engineering decision: accepted CAP-A @ ' + delivery }],
    ['/issues/comments/101', { issue_url: issueURL, created_at: at, body: 'Engineering verification: PASS ' + head + '\nImplementation session: A\nIndependent verification session: B' }],
    ['/compare/' + delivery + '...' + commit, { status: 'ahead' }],
    ['/commits/' + delivery + '/check-runs?check_name=windows&per_page=100', { check_runs: [{ head_sha: delivery, conclusion: 'success', app: { id: 15368 } }] }],
  ]);
  const source = async (x) => { if (!data.has(x)) throw Error('missing fixture'); return data.get(x); };
  assert.equal((await collect(registry([accepted()]), source, commit, 'owner')).proofs['ACCEPT-A'], true);
  // A single execution context is not an independent review.
  data.get('/issues/comments/101').body = data.get('/issues/comments/101').body.replace('session: B', 'session: A');
  assert.equal((await collect(registry([accepted()]), source, commit, 'owner')).proofs['ACCEPT-A'], false);
});
