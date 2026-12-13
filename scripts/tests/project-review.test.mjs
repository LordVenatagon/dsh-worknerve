import assert from 'node:assert/strict';
import test from 'node:test';
import { projectReview } from '../project-review.mjs';

const main = { sha: 'a'.repeat(40) };
const issue = { number: 9, assignees: ['person'] };
const pull = { number: 11, base: 'main', head: 'b'.repeat(40), draft: false };
const draft = { ...pull, draft: true, number: 12, head: 'c'.repeat(40) };

function source({ issues = [], pulls = [], files = {}, after = {} } = {}) {
  let observations = 0;
  return path => {
    if (path === '/branches/main') return observations ? after.main ?? main : main;
    if (path.startsWith('/issues?')) return observations ? after.issues ?? issues : issues;
    if (path.startsWith('/pulls?')) return observations++ ? after.pulls ?? pulls : pulls;
    const number = path.match(/^\/pulls\/(\d+)\/files\?/u)?.[1];
    if (!files[number]) throw new Error('Files unavailable');
    return files[number];
  };
}

test('an empty queue sends the coordinator back to the original outcomes', () => {
  const report = projectReview(source());
  assert.equal(report.observation, 'observed');
  assert.deepEqual(report.next, [
    'trace_design_to_tasks_and_consumers',
    'compare_outcomes_with_independent_evidence',
  ]);
});

test('an assignee and an open PR call for ownership and delivery checks', () => {
  const report = projectReview(source({
    issues: [issue], pulls: [pull], files: { 11: [{ filename: 'src/feature.ts' }] },
  }));
  assert.deepEqual(report.next, [
    'trace_design_to_tasks_and_consumers',
    'check_existing_delivery_and_dependencies',
    'verify_scope_owner_and_current_attempt',
    'compare_outcomes_with_independent_evidence',
  ]);
});

test('two contributors editing shared paths are visible across drafts and renames', () => {
  const report = projectReview(source({
    pulls: [draft, pull],
    files: {
      11: [{ filename: 'api.ts' }, { filename: 'pnpm-lock.yaml' }],
      12: [{ filename: 'contract.ts', previous_filename: 'api.ts' }, { filename: 'pnpm-lock.yaml' }],
    },
  }));
  assert.deepEqual(report.overlaps, [
    { path: 'api.ts', pulls: [11, 12] },
    { path: 'pnpm-lock.yaml', pulls: [11, 12] },
  ]);
  assert.equal(report.next[0], 'coordinate_shared_paths');
});

test('missing or truncated path lists cannot establish that work is disjoint', () => {
  const capped = Array.from({ length: 3000 }, (_, index) => ({ filename: 'file-' + index }));
  for (const files of [undefined, [], [{}], capped]) {
    const report = projectReview(source({ pulls: [pull], files: { 11: files } }));
    assert.equal(report.observation, 'partial');
    assert.deepEqual(report.incomplete, [11]);
    assert.equal(report.next[0], 'refresh_evidence');
  }
});

test('recheck after integration, reassignment, a new head or a closed PR', () => {
  for (const after of [
    { main: { sha: 'd'.repeat(40) } },
    { issues: [{ ...issue, assignees: ['other'] }] },
    { pulls: [{ ...pull, head: 'e'.repeat(40) }] },
    { pulls: [] },
  ]) {
    const report = projectReview(source({
      issues: [issue], pulls: [pull], files: { 11: [{ filename: 'api.ts' }] }, after,
    }));
    assert.equal(report.observation, 'changed_during_read');
    assert.equal(report.next[0], 'refresh_evidence');
  }
});

test('malformed lists or failed reads cannot look like an empty work queue', () => {
  assert.throws(() => projectReview(source({ issues: [issue, issue] })), /Repeated/);
  assert.throws(() => projectReview(source({ pulls: [{ ...pull, head: 'old' }] })), /Invalid/);
  assert.throws(() => projectReview(() => { throw new Error('Unavailable'); }), /Unavailable/);
});
