import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { setup } from './nextgen-context-fixture.mjs';

const taskId = 'T-104-4-4', requirementId = 'R-104', passed = 'CHECK-T-104-4-4-passed';
const query = { kind: 'task', taskId };
const material = (digest, documentId = 'DOC-104-RETEST') => ({ kind: 'task-document', taskId, digest, documentId });
const denied = reason => ({ status: 'unavailable', reason });

test('the same migration run and proof survive a scoped read and restart without carrying unrelated work or text', async t => {
  const env = await setup(t, buildBuiltinNextGenRevision(3));
  const before = env.rt.query('A', query);
  assert.equal(before.check.result, 'failed');
  assert.deepEqual(env.rt.query('A', material(before.digest)), denied('not-found'));
  assert.equal((await env.rt.ingest(buildBuiltinNextGenRevision(4))).status, 'ok');
  const current = env.rt.query('A', query), root = env.branch(requirementId), all = env.all();
  for (const key of ['version', 'digest', 'sourceRevision', 'businessTimeZone', 'observedAt'])
    assert.equal(current[key], root[key]);
  assert.equal(current.parent.requirement.id, requirementId);
  assert.equal(current.parent.phase.id, 'PH-104-4');
  assert.deepEqual(current.check, root.verification.checks.find(c => c.taskId === taskId));
  assert.deepEqual(current.outlook, root.outlook);
  assert.equal(current.check.result, 'mixed');
  assert.equal(current.check.scopes.flatMap(c => c.runIds).length, 4);
  assert.deepEqual(current.linkedTasks.map(t => t.id), ['T-104-3-3', 'T-104-5-1']);
  assert.deepEqual(current.task.ownerIds, ['P-XU']);
  assert.deepEqual(current.documents.map(d => d.id).sort(), ['DOC-104-DESIGN', 'DOC-104-REPAIR', 'DOC-104-RETEST']);
  assert.ok(current.documents.every(d => !('text' in d)));
  assert.ok(current.edges.some(e => e.from === 'EVD-104-RETEST' && e.to === passed && e.kind === 'supports'));
  assert.ok(current.edges.some(e => e.from === 'DOC-104-RETEST' && e.to === passed && e.kind === 'about'));
  assert.ok(current.edges.some(e => e.from === 'ACT-104-2' && e.to === 'DOC-104-DESIGN'));
  assert.equal(current.events.at(-1).id, passed);
  assert.doesNotMatch(JSON.stringify(current), /R-101|T-104-4-3|DOC-104-RELEASE|"unread"|"workCalendar"/);
  assert.deepEqual(env.rt.query('A', material(before.digest)), denied('basis-changed'));
  const doc = env.rt.query('A', material(current.digest));
  assert.equal(doc.document.text, all.documents.find(d => d.id === doc.document.id).text);
  assert.ok(!('links' in doc.document));
  for (const id of ['DOC-104-RELEASE', 'DOC-101-DESIGN', 'missing'])
    assert.deepEqual(env.rt.query('A', material(current.digest, id)), denied('not-found'));
  env.restart();
  assert.deepEqual(env.rt.query('A', query), current);
  assert.deepEqual(env.rt.query('A', material(current.digest)), doc);
  assert.deepEqual(env.all().unread, all.unread);
});

test('the task boundary follows explicit reference direction, ownership and source time', async t => {
  const data = structuredClone(buildBuiltinNextGenRevision(4));
  const peer = 'T-104-4-3', outsider = 'T-101-2-1';
  const tasks = data.requirements.find(r => r.id === requirementId).phases.flatMap(p => p.tasks);
  const task = tasks.find(t => t.id === taskId);
  const edge = (from, to, kind) => data.edges.push({ id: 'TEST-' + data.edges.length, from, to, kind });
  task.dependsOn.push(outsider);
  const doc = (id, links, updatedAt = '2026-12-16T04:00:00Z') =>
    data.documents.push({ id, links, updatedAt, title: id, version: 'v2', kind: 'design', text: 'BODY-' + id });
  doc('BY-LINK', [taskId, peer, outsider]);
  doc('BY-DECLARATION', []);
  task.relatedDocumentIds.push('BY-DECLARATION');
  doc('OTHER-REVERSE', [peer]);
  doc('OTHER-LATE', [peer], '2026-12-16T05:01:00Z');
  doc('OTHER-FUTURE', [taskId], '2026-12-20T05:00:00Z');
  edge('OTHER-REVERSE', 'ACT-104-2', 'about');
  edge(passed, 'OTHER-REVERSE', 'about');
  edge('ACT-104-2', 'OTHER-LATE', 'about');
  const proof = (id, subject = {}, observedAt = '2026-12-16T09:12:05Z') =>
    data.evidence.push({ id, requirementId, observedAt, label: id, ...subject });
  proof('BY-RUN');
  proof('BY-TASK-NODE', { nodeId: taskId });
  proof('OTHER-PHASE', { nodeId: task.phaseId });
  proof('OTHER-TASK', { taskId: peer });
  proof('OTHER-FUTURE-PROOF', { taskId }, '2026-12-20T05:00:00Z');
  tasks.find(t => t.id === peer).evidenceIds.push('OTHER-TASK');
  task.evidenceIds.push('OTHER-FUTURE-PROOF');
  edge('BY-RUN', passed, 'supports');
  edge('OTHER-TASK', passed, 'supports');
  edge(passed, 'OTHER-PHASE', 'supports');
  data.events.push({ id: 'OTHER-EVENT', requirementId: 'R-101', objectId: taskId, type: 'review', label: 'other' });
  const env = await setup(t, data);
  const result = env.rt.query('A', query);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.documents.find(d => d.id === 'BY-LINK').links, [taskId]);
  assert.ok(result.documents.some(d => d.id === 'BY-DECLARATION'));
  assert.ok(result.evidence.some(e => e.id === 'BY-RUN'));
  assert.ok(result.evidence.some(e => e.id === 'BY-TASK-NODE'));
  assert.equal(result.prerequisites.find(p => p.targetId === outsider).status, 'unresolved');
  assert.ok(!result.linkedTasks.some(t => t.id === outsider));
  assert.doesNotMatch(JSON.stringify(result), /OTHER-|BODY-|T-104-4-3/);
  for (const id of ['OTHER-REVERSE', 'OTHER-FUTURE', 'OTHER-LATE'])
    assert.deepEqual(env.rt.query('A', material(result.digest, id)), denied('not-found'));
});

test('mixed selectors and stale handles never open a larger read', async t => {
  const env = await setup(t, buildBuiltinNextGenRevision(4));
  const old = env.rt.openView('A');
  const doc = material(old.query(query).digest);
  for (const invalid of [{ ...query, version: 1 }, { ...query, requirementId }, { ...query, taskId: '' },
    { ...query, objectId: taskId }, { ...query, documentId: doc.documentId }, { ...doc, version: 1 },
    { ...doc, digest: undefined }, { ...doc, documentId: '  ' }, { kind: 'workspace', taskId }])
    assert.deepEqual(old.query(invalid), denied('invalid-query'));
  for (const selector of [query, doc]) {
    const events = [];
    old.observe(selector, { onEvent: e => events.push(e) }).cancel();
    assert.deepEqual(events, [{ type: 'closed', reason: 'cancelled' }]);
    assert.deepEqual(env.rt.query('B', selector), denied('grant-required'));
  }
  env.rt.revoke('A');
  assert.deepEqual(env.rt.query('A', doc), denied('revoked'));
  env.rt.grant('A');
  for (const selector of [query, doc]) {
    assert.deepEqual(old.query(selector), denied('grant-required'));
    assert.equal(env.rt.query('A', selector).status, 'ok');
  }
});

test('UTF-8 response bounds refuse a whole over-budget selection and never truncate a failed run', async t => {
  const data = structuredClone(buildBuiltinNextGenRevision(4));
  data.documents.find(d => d.id === 'DOC-104-RETEST').text = '证'.repeat(45000);
  const env = await setup(t, data);
  const active = env.rt.query('A', query);
  assert.equal(active.check.result, 'mixed');
  assert.deepEqual(env.rt.query('A', material(active.digest)), denied('budget-exceeded'));
  assert.equal(env.rt.query('A', material(active.digest, 'DOC-104-DESIGN')).status, 'ok');
  data.events.find(e => e.id === 'CHECK-T-104-4-4-failed').label = '错'.repeat(12000);
  data.sourceRevision++;
  assert.equal((await env.rt.ingest(data)).status, 'ok');
  assert.deepEqual(env.rt.query('A', query), denied('budget-exceeded'));
  assert.equal(env.rt.query('A', { kind: 'task', taskId: 'T-104-4-3' }).status, 'ok');
});

test('each activity only cites editions and sourced events available at its own instant', async t => {
  const data = structuredClone(buildBuiltinNextGenRevision(4));
  const task = data.requirements.find(r => r.id === requirementId).phases.flatMap(p => p.tasks).find(t => t.id === taskId);
  const early = data.agentActivities.find(a => a.id === 'ACT-104-2');
  const late = { ...early, id: 'ACT-LATER', at: '2026-12-16T09:13:00Z' };
  data.agentActivities.push(late);
  task.agentActivityIds.push(late.id);
  const ids = ['DOC-104-RETEST', 'DOC-104-RELEASE', passed];
  const cite = (from, to) => data.edges.push({ id: 'CITE-' + data.edges.length, from, to, kind: 'about' });
  for (const to of ids) { cite(early.id, to); cite(late.id, to); }
  const env = await setup(t, data), result = env.rt.query('A', query);
  const citations = result.edges.filter(e => e.id.startsWith('CITE-'));
  assert.deepEqual(citations.filter(e => e.from === early.id), []);
  assert.deepEqual(citations.filter(e => e.from === late.id).map(e => e.to).sort(), ids.sort());
  assert.ok(result.edges.some(e => e.from === early.id && e.to === 'DOC-104-DESIGN'));
  assert.equal(env.rt.query('A', material(result.digest)).status, 'ok');
});

test('only an execution report can expand the task selection through a test run', async t => {
  const data = structuredClone(buildBuiltinNextGenRevision(4));
  const add = (id, kind, to) => {
    data.documents.push({ id, title: id, kind, version: 'v1', updatedAt: '2026-12-16T09:12:05Z',
      links: ['T-104-4-3'], text: 'CONTENT-' + id });
    data.edges.push({ id: 'ABOUT-' + id, from: id, to, kind: 'about' });
  };
  add('OTHER-BRIEF', 'brief', passed);
  add('OTHER-REPORT', 'report', 'START-T-104-4-4');
  add('RUN-REPORT', 'report', passed);
  const env = await setup(t, data), result = env.rt.query('A', query);
  assert.doesNotMatch(JSON.stringify(result), /OTHER-/);
  for (const id of ['OTHER-BRIEF', 'OTHER-REPORT'])
    assert.deepEqual(env.rt.query('A', material(result.digest, id)), denied('not-found'));
  assert.equal(env.rt.query('A', material(result.digest, 'RUN-REPORT')).document.text, 'CONTENT-RUN-REPORT');
});
