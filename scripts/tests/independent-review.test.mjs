import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { prepareDiff, verdict, reviewOne, taskContext } from '../independent-review.mjs';

const base = 'a'.repeat(40), head = 'b'.repeat(40), next = 'c'.repeat(40);
const cfg = { appId: 17, target: 'main', check: 'worknerve-independent-review', model: 'test-model' };
const file = { filename: 'src/file.js', patch: '@@ -1 +1 @@\n-old\n+new', additions: 1, deletions: 1 };
const pass = '{"decision":"pass","findings":[]}';
const fail = JSON.stringify({ decision: 'changes_requested', findings: [{ path: file.filename, line: 4, reason: 'Regression' }] });
const pr = { number: 1, changed_files: 1, state: 'open', draft: false, head: { sha: head, ref: 'codex/test-task', repo: { full_name: 'LordVenatagon/dsh-worknerve' } },
  base: { ref: 'main', sha: base, repo: { full_name: 'LordVenatagon/dsh-worknerve' } } };
const task = 'Approved task: preserve the expected business result.';
const blob = 'd'.repeat(40);
const hash = (v) => createHash('sha256').update(v).digest('hex');
function policyFor(p, cfg) {
  return { policyRevision: 'policy-1', decisions: cfg.decisions, admissions: [{
    pr: p.number, base: p.base.sha, branch: p.head.ref, state: 'active', expiresAt: '2099-01-01',
    issue: 52, taskId: 'WN-TASK', authorizationRevision: 'auth-1', attempt: 'attempt-1',
    taskSha256: hash(task), writeScope: ['src/', '.github/workflows/'],
    refs: [{ kind: 'design', path: 'docs/design.md', blob, from: 1, to: 1 },
      { kind: 'acceptance', path: 'docs/acceptance.md', blob, from: 1, to: 1 }],
  }] };
}
const contextIO = {
  issue: async () => ({ number: 52, state: 'open', body: task }),
  baseFile: async (path) => ({ type: 'file', path, sha: blob, encoding: 'base64',
    content: Buffer.from('Independent protected baseline expectation.').toString('base64') }),
};
function fixture(overrides = {}) {
  let record, nextId = 10;
  const calls = { creates: 0, finishes: 0, model: 0 };
  return { calls, pr: async () => structuredClone(pr), files: async () => [file],
    context: (p, c) => taskContext(p, policyFor(p, c), contextIO),
    checks: async () => record ? [record] : [],
    create: async (r) => { calls.creates++; record = { ...r, id: nextId++, app: { id: 17 } }; return record; },
    finish: async (id, r) => { calls.finishes++; assert.equal(id, record.id); record = { ...record, ...r }; return record; },
    model: async () => { calls.model++; return pass; }, ...overrides };
}
test('complete API diff is mandatory and rename from a critical path stays critical', () => {
  assert.equal(prepareDiff(pr, [file]).critical, false);
  assert.throws(() => prepareDiff(pr, []));
  assert.throws(() => prepareDiff(pr, [{ ...file, patch: undefined }]));
  assert.throws(() => prepareDiff(pr, [{ ...file, additions: 2 }]));
  assert.equal(prepareDiff(pr, [{ ...file, previous_filename: '.github/workflows/foundation.yml' }]).critical, true);
});
test('rejects fabricated verdict structure and paths', () => {
  assert.throws(() => verdict('pass', ['src/file.js']));
  assert.throws(() => verdict(fail, ['different.js']));
  assert.throws(() => verdict('{"decision":"pass","findings":[{}]}', []));
});
test('current acceptable candidate signs once; duplicate event does not re-run', async () => {
  const f = fixture();
  assert.equal((await reviewOne(f, cfg, 1)).state, 'success');
  assert.equal((await reviewOne(f, cfg, 1)).reused, true);
  assert.deepEqual(f.calls, { creates: 1, finishes: 1, model: 1 });
});
test('untrusted publisher using the same name cannot substitute for the expected App', async () => {
  const app = fixture();
  const origCreate = app.create;
  app.create = async (data) => {
    const r = await origCreate(data);
    app.checks = async () => [{ ...r, app: { id: 666 }, status: 'completed', conclusion: 'success' }];
    return r;
  };
  await reviewOne(app, cfg, 1);
  await reviewOne(app, cfg, 1);
  assert.equal(app.calls.model, 2);
  const other = fixture({ create: async (r) => ({ ...r, id: 9, app: { id: 666 } }) });
  await assert.rejects(reviewOne(other, cfg, 1), /Untrusted check/);
});
test('head or base moving mid-review never gets a success verdict', async () => {
  for (const moves of ['head', 'base']) {
    let reads = 0;
    const f = fixture({ pr: async () => {
      const p = structuredClone(pr);
      if (++reads > 1) p[moves].sha = next;
      return p;
    } });
    const result = await reviewOne(f, cfg, 1);
    assert.equal(result.state, 'failure');
    assert.equal(result.action, undefined);
    assert.equal(result.head, head);
  }
});
test('new head is reviewed again even if older head had a green check', async () => {
  let snapshot = pr;
  const f = fixture({ pr: async () => snapshot });
  await reviewOne(f, cfg, 1);
  snapshot = { ...pr, head: { ...pr.head, sha: next } };
  assert.equal((await reviewOne(f, cfg, 1)).head, next);
  assert.equal(f.calls.model, 2);
});
test('rejects must requeue the original attempt; infrastructure failure must not pass', async () => {
  const f = fixture({ model: async () => fail });
  const result = await reviewOne(f, cfg, 1);
  assert.equal(result.state, 'failure');
  assert.equal(result.action, 'return-to-original-task');
  const broken = fixture({ model: async () => { throw new Error('offline'); } });
  assert.equal((await reviewOne(broken, cfg, 1)).state, 'action_required');
});
test('critical changes require separate exact-head and exact-base maintainer decision', async () => {
  const f = fixture({ files: async () => [{ ...file, filename: '.github/workflows/ci.yml' }] });
  assert.equal((await reviewOne(f, cfg, 1)).state, 'action_required');
  assert.equal(f.calls.model, 0);
  const exp = { pr: 1, base, head, record: 'fixture decision', expiresAt: '2099-01-01' };
  assert.equal((await reviewOne(f, { ...cfg, decisions: [{ ...exp, head: next }] }, 1)).state, 'action_required');
  assert.equal((await reviewOne(f, { ...cfg, decisions: [exp] }, 1)).state, 'success');
});
test('draft or wrong-target never publishes', async () => {
  const f = fixture({ pr: async () => ({ ...pr, draft: true }) });
  assert.equal((await reviewOne(f, cfg, 1)).state, 'ignored');
  assert.equal(f.calls.creates, 0);
});

test('missing, paused, changed task or absent protected-base acceptance cannot pass', async () => {
  const missing = fixture({ context: async () => null });
  assert.equal((await reviewOne(missing, cfg, 1)).state, 'action_required');
  assert.equal(missing.calls.model, 0);
  for (const mutate of [
    (p) => { p.admissions[0].state = 'paused'; },
    (p) => { p.admissions[0].taskSha256 = 'e'.repeat(64); },
    (p) => { p.admissions[0].refs.pop(); },
    (p) => { p.admissions[0].base = next; },
    (p) => { p.admissions.push(p.admissions[0]); },
  ]) {
    const policy = policyFor(pr, cfg);
    mutate(policy);
    assert.equal(await taskContext(pr, policy, contextIO), null);
  }
  assert.equal(await taskContext(pr, policyFor(pr, cfg), {
    ...contextIO, baseFile: async (path) => ({ type: 'file', path, sha: next, encoding: 'base64', content: 'YQ==' }),
  }), null);
});

test('model receives protected-base design, task and independent acceptance; outside-scope changes do not reach model', async () => {
  let input;
  const f = fixture({ model: async (v) => { input = JSON.parse(v); return pass; } });
  assert.equal((await reviewOne(f, cfg, 1)).state, 'success');
  assert.equal(input.taskContext.task, task);
  assert.equal(input.taskContext.base, base);
  assert.deepEqual(input.taskContext.refs.map((r) => r.kind), ['design', 'acceptance']);
  assert.equal(input.diff[0].path, file.filename);
  const outside = fixture({ files: async () => [{ ...file, filename: 'packages/unadmitted.ts' }] });
  assert.equal((await reviewOne(outside, cfg, 1)).state, 'action_required');
  assert.equal(outside.calls.model, 0);
});

test('a reused success is not returned if base moves during check lookup', async () => {
  let current = structuredClone(pr);
  let moving = false;
  const f = fixture({ pr: async () => structuredClone(current) });
  const checks = f.checks;
  f.checks = async () => { const result = await checks(); if (moving) current.base.sha = next; return result; };
  assert.equal((await reviewOne(f, cfg, 1)).state, 'success');
  moving = true;
  assert.equal((await reviewOne(f, cfg, 1)).state, 'failure');
  assert.equal(f.calls.model, 1);
  assert.equal(f.calls.creates, 2);
});

test('authorization revision or pause invalidates a completed success even at the same head', async () => {
  let paused = false;
  const f = fixture({ context: (p, c) => {
    const policy = policyFor(p, c);
    if (paused) policy.admissions[0].state = 'paused';
    return taskContext(p, policy, contextIO);
  } });
  assert.equal((await reviewOne(f, cfg, 1)).state, 'success');
  paused = true;
  assert.equal((await reviewOne(f, cfg, 1)).state, 'action_required');
  assert.equal(f.calls.model, 1);
  assert.equal(f.calls.creates, 2);
});
