import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/data.ts';
import { attention } from '../../packages/dsh-plugin/src/client/workspace/attention.ts';
import { focusSpotlight } from '../../packages/dsh-plugin/src/client/workspace/focusSpotlight.ts';

const raw = (revision = 1) => structuredClone(buildBuiltinNextGenRevision(revision));
const view = source => project({ ...source, schema: 'worknerve.nextgen.workspace.v1',
  version: source.sourceRevision, digest: 'focus-test' });
const mark = (v, phase, task) => focusSpotlight(v, v.phases.get(phase), task && v.tasks.get(task));

test('phase and task marks follow the inspected object while the portfolio retains its recommendation', () => {
  for (const rev of [1, 2]) {
    const v = view(raw(rev));
    const baseline = attention(v).marks.get('R-104');
    const dev = mark(v, 'PH-104-3');
    assert.deepEqual(dev.target, { kind: 'document', id: 'DOC-104-DESIGN', req: 'R-104' });
    assert.equal(dev.anchor, 'PH-104-3');
    assert.equal(dev.task, 'T-104-3-3');
    assert.match(dev.reason, /回执映射.*直接关联.*v1\.3/);
    assert.deepEqual(mark(v, dev.anchor, dev.task), dev);
    assert.equal(mark(v, dev.anchor, 'T-104-3-4').target.id, 'CHECKPOINT-T-104-3-4-2026-12-11');
    assert.equal(mark(v, dev.anchor, 'T-104-4-4'), undefined);
    const failed = mark(v, 'PH-104-4');
    assert.deepEqual(failed.target, { kind: 'event', id: 'CHECK-T-104-4-4-failed', req: 'R-104' });
    assert.match(failed.reason, /3 条回执缺失.*staging.*migration-2026\.12\.16.*synthetic-ci/);
    assert.deepEqual(mark(v, 'PH-104-4', 'T-104-4-4'), failed);
    assert.equal(mark(v, 'PH-104-4', 'T-104-4-3').target.id, 'CHECK-T-104-4-3-passed');
    assert.match(mark(v, 'PH-104-4', 'T-104-4-2').reason, /缺少全量快照.*synthetic-worklog/);
    assert.equal(mark(v, 'PH-104-4', 'T-104-4-1').target.id, 'START-T-104-4-1');
    assert.deepEqual(attention(v).marks.get('R-104'), baseline);
  }
});

test('focus follows only a same-requirement design dependency or a readable task association', () => {
  const data = raw();
  const v = view(data);
  const p = v.phases.get('PH-104-3'), t = v.tasks.get('T-104-3-3');
  assert.equal(mark(v, 'PH-101-2', 'T-101-2-1').target.id, 'DOC-101-DESIGN');
  data.events = data.events.filter(e => e.objectId !== t.id);
  const design = v.documents.get('DOC-104-DESIGN');
  const foreign = v.documents.get('DOC-101-DESIGN');
  foreign.title = t.title;
  t.dependsOn.push('T-101-1-1');
  t.relatedDocumentIds.push(foreign.id);
  for (const patch of [{ text: '  ' }, { updatedAt: undefined }, { updatedAt: '2099-01-01T00:00:00Z' },
    { links: ['R-101'] }]) {
    const source = structuredClone(data);
    Object.assign(source.documents.find(d => d.id === design.id), patch);
    assert.equal(focusSpotlight(view(source), p, t), undefined);
  }
  t.relatedDocumentIds = [];
  assert.equal(focusSpotlight(view(data), p, t), undefined, 'a matching title or a different task is insufficient');
  data.requirements = data.requirements.filter(r => r.id !== 'R-104');
  assert.equal(focusSpotlight(view(data), p, t), undefined, 'old focus cannot restore a removed route');
});

test('a passed retry, conflicting observations, other versions and missing sources keep their own meaning', () => {
  const data = raw(), id = 'T-104-4-3';
  const focus = () => mark(view(data), 'PH-104-4', id);
  const pass = data.events.find(e => e.id === 'CHECK-' + id + '-passed');
  data.events.reverse();
  data.events.push({ ...pass, type: 'test-failed', id: 'future', at: '2027-01-01T00:00:00Z' },
    { ...pass, type: 'test-failed', id: 'foreign', requirementId: 'R-101' },
    { ...pass, type: 'test-failed', id: 'unsigned', source: undefined });
  assert.equal(focus().target.id, pass.id);
  const other = { ...pass, type: 'test-failed', id: 'alternate', environment: 'staging', label: '预演中断' };
  data.events.push(other);
  assert.equal(focus().target.id, other.id);
  assert.equal(focus().label, '结果不一致');
  data.events.push({ ...pass, id: 'same-time', environment: 'staging', at: '2026-12-15T14:10:00+08:00' });
  assert.equal(focus().label, '结果待核');
  assert.equal(focus().target.id, id);
  data.events = data.events.filter(e => e.objectId !== id || e.type === 'repair');
  assert.equal(focus().label, '修复记录');
  const repaired = view(data);
  assert.equal(repaired.result(repaired.tasks.get(id)), '结果待核');
});

test('a readable test report, sourced evidence and work log are scoped to the selected test', () => {
  const data = raw(), id = 'T-104-4-1';
  const focus = () => mark(view(data), 'PH-104-4', id);
  const report = data.documents.find(d => d.id === 'DOC-104-2');
  report.text = '按迁移批次核验客户数量和关键字段。';
  assert.equal(focus().target.id, report.id);
  delete report.text;
  const evidence = { ...data.evidence.find(e => e.id === 'EVD-104-1'), id: 'current-check', taskId: id, nodeId: id };
  data.evidence.push(evidence);
  view(data).tasks.get(id).evidenceIds.push(evidence.id);
  assert.equal(focus().target.id, evidence.id);
  assert.ok(focus().reason.includes(evidence.source));
  evidence.requirementId = 'R-101';
  assert.equal(focus().target.id, 'START-' + id);
  data.events = data.events.filter(e => e.objectId !== id);
  assert.equal(focus(), undefined, 'a failure in another test cannot stand in for missing data');
});
