import assert from 'node:assert/strict';
import test from 'node:test';
import { projectBrief, projectReview } from '../project-review.mjs';

const main = { sha: 'a'.repeat(40) };
const issue = { number: 9, assignees: ['person'] };
const pull = { number: 11, base: 'main', baseSha: main.sha, head: 'b'.repeat(40), draft: false };
const draft = { ...pull, draft: true, number: 12, head: 'c'.repeat(40) };

function snapshot() {
  const updatedAt = '2026-12-14T12:00:00Z';
  const page = item => ({ totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [item] });
  return {
    ref: { target: { oid: main.sha } },
    issues: page({ number: 9, updatedAt, body: 'private' }),
    pullRequests: page({ number: 11, updatedAt, headRefOid: pull.head, baseRefName: 'main', baseRefOid: pull.baseSha, isDraft: true }),
  };
}

test('a single brief probe surfaces non-code changes without inferring readiness or publishing bodies', () => {
  const repository = snapshot();
  let reads = 0;
  const read = () => { reads++; return { data: { repository } }; };
  const before = projectBrief(read);
  assert.equal(reads, 1);
  assert.equal(before.observation, 'signals_only');
  assert.equal(before.pulls[0].head, pull.head);
  assert.equal(before.pulls[0].baseSha, main.sha);
  assert.equal(JSON.stringify(before).includes('private'), false);
  repository.issues.nodes[0].updatedAt = '2026-12-14T12:05:00Z';
  const after = projectBrief(read);
  assert.equal(before.commit, after.commit);
  assert.notDeepEqual(before.issues, after.issues);
  assert.equal('next' in after, false);
});

test('partial or erroneous probes cannot silently hide work', () => {
  for (const corrupt of [
    r => { r.issues.pageInfo.hasNextPage = true; },
    r => { r.pullRequests.totalCount++; },
    r => { r.issues.nodes[0].updatedAt = null; },
    r => { r.issues.nodes[0].updatedAt = '0'; },
    r => { r.issues.nodes[0].updatedAt = '2026-02-30T00:00:00Z'; },
    r => { r.pullRequests.nodes[0].headRefOid = 'stale'; },
    r => { delete r.pullRequests.nodes[0].baseRefOid; },
    r => { r.ref = null; },
  ]) {
    const repository = snapshot();
    corrupt(repository);
    assert.throws(() => projectBrief(() => ({ data: { repository } })));
  }
  assert.throws(() => projectBrief(() => ({ data: { repository: snapshot() }, errors: [{}] })));
});

test('the brief accepts a complete page of 100 but refuses a contradictory oversized page', () => {
  const repository = snapshot();
  const read = () => ({ data: { repository } });
  const page = repository.issues;
  page.totalCount = 100;
  page.nodes = Array.from({ length: 100 }, (_, i) => ({ ...page.nodes[0], number: i + 20 }));
  assert.equal(projectBrief(read).issues.length, 100);
  page.nodes.push({ ...page.nodes[0], number: 120 });
  page.totalCount++;
  assert.throws(() => projectBrief(read), /Incomplete/);
});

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
  assert.equal(report.firstScenario, 'pnpm project:trace ' + main.sha + ' R-101');
  assert.deepEqual(report.next, [
    'trace_business_flow_to_dsh',
    'trace_design_to_tasks_and_consumers',
    'compare_outcomes_with_independent_evidence',
  ]);
});

test('an assignee and an open PR call for ownership and delivery checks', () => {
  const report = projectReview(source({
    issues: [issue], pulls: [pull], files: { 11: [{ filename: 'src/feature.ts' }] },
  }));
  assert.equal(report.firstScenario, 'pnpm project:trace ' + main.sha + ' R-101');
  assert.deepEqual(report.next, [
    'trace_business_flow_to_dsh',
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
    { pulls: [{ ...pull, baseSha: 'e'.repeat(40) }] },
    { pulls: [] },
  ]) {
    const report = projectReview(source({
      issues: [issue], pulls: [pull], files: { 11: [{ filename: 'api.ts' }] }, after,
    }));
    assert.equal(report.observation, 'changed_during_read');
    assert.equal(report.next[0], 'refresh_evidence');
  }
});

test('a stale main base needs a recheck even when the PR head is unchanged', () => {
  const inspect = (base, baseSha) => projectReview(source({
    pulls: [{ ...pull, base, baseSha }], files: { 11: [{ filename: 'README.md' }] },
  }));
  const stale = 'd'.repeat(40);
  const cue = 'recheck_pr_base_against_main';
  assert.equal(inspect('main', stale).next[0], cue);
  assert.equal(inspect('main', main.sha).next.includes(cue), false);
  assert.equal(inspect('integration', stale).next.includes(cue), false);
  assert.throws(() => inspect('main', undefined), /Invalid/);
});

test('malformed lists or failed reads cannot look like an empty work queue', () => {
  assert.throws(() => projectReview(source({ issues: [issue, issue] })), /Repeated/);
  assert.throws(() => projectReview(source({ pulls: [{ ...pull, head: 'old' }] })), /Invalid/);
  assert.throws(() => projectReview(() => { throw new Error('Unavailable'); }), /Unavailable/);
});

function inventorySnapshot() {
  const repository = snapshot();
  repository.issues.nodes[0].assignees = {
    totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [{ login: 'person' }],
  };
  return { data: { repository } };
}

test('full snapshots bracket fresh file reads and match the REST report', () => {
  const files = { 11: [{ filename: 'new', previous_filename: 'old' }] };
  const expected = projectReview(source({ issues: [issue], pulls: [{ ...pull, draft: true }], files }));
  const calls = [];
  const report = projectReview(path => {
    calls.push(path);
    return files[11];
  }, full => {
    assert.equal(full, true);
    calls.push('metadata');
    return inventorySnapshot();
  });
  assert.deepEqual(calls, ['metadata', '/pulls/11/files?per_page=100', 'metadata']);
  assert.deepEqual(report, expected);
  assert.equal(JSON.stringify(report).includes('private'), false);
});

test('a changed owner, base or head invalidates the full observation', () => {
  for (const change of [
    repo => { repo.issues.nodes[0].assignees.nodes[0].login = 'other'; },
    repo => { repo.ref.target.oid = 'd'.repeat(40); },
    repo => { repo.pullRequests.nodes[0].headRefOid = 'c'.repeat(40); },
  ]) {
    const response = inventorySnapshot();
    const report = projectReview(() => {
      change(response.data.repository);
      return [{ filename: 'file' }];
    }, () => response);
    assert.equal(report.observation, 'changed_during_read');
  }
});

test('a broken combined inventory cannot silently certify an empty queue', () => {
  for (const corrupt of [
    r => { r.errors = [{}]; },
    r => { r.data.repository.issues.nodes[0].assignees.totalCount++; },
    r => { r.data.repository.issues.nodes[0].assignees.pageInfo.hasNextPage = true; },
    r => { r.data.repository.issues.nodes[0].assignees.nodes[0].login = ''; },
    r => { r.data.repository.pullRequests.nodes = []; },
  ]) {
    const response = inventorySnapshot();
    corrupt(response);
    assert.throws(() => projectReview(source(), () => response), /Invalid|Incomplete/);
  }
  assert.equal(projectReview(source(), inventorySnapshot).observation, 'partial');
});

test('large queues and unavailable GraphQL fall back to complete REST inventories', () => {
  for (const read of [
    () => { throw new Error('transport'); },
    () => {
      const response = inventorySnapshot();
      response.data.repository.issues.totalCount = 101;
      return response;
    },
  ]) {
    const report = projectReview(source({ issues: [issue], after: { issues: [] } }), read);
    assert.deepEqual(report.issues, [issue]);
    assert.equal(report.observation, 'changed_during_read');
  }
});
