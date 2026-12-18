import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { project, day } from '../../packages/dsh-plugin/src/client/workspace/data.ts';
import { canCompare, compareFact } from '../../packages/dsh-plugin/src/client/workspace/compare.ts';

const raw = (n = 1) => structuredClone(buildBuiltinNextGenRevision(n));
const view = (n = 1) => {
  const obj = raw(n);
  return project({ ...obj, schema: 'worknerve.nextgen.workspace.v1', version: obj.sourceRevision, digest: 'compare-test' });
};

test('different requirements and levels align on the shared time coordinate with their own origin', () => {
  const v = view(2);
  const testItem = compareFact(v, { kind: 'task', id: 'T-104-4-4', req: 'R-104' });
  assert.ok(testItem);
  assert.equal(testItem.title, '数据一致性检查');
  assert.equal(testItem.tone, 'fail');
  assert.equal(testItem.req, 'R-104');
  assert.match(testItem.origin, /R-104 · 迁移测试/);
  assert.match(testItem.detail, /未通过 · 实际 12\/16/);
  assert.equal(testItem.at, day('2026-12-16'));

  const devTask = compareFact(v, { kind: 'task', id: 'T-101-2-1', req: 'R-101' });
  assert.ok(devTask);
  assert.equal(devTask.title, '实现发布检查清单');
  assert.match(devTask.origin, /R-101 · Implementation/);
  assert.equal(devTask.at, day('2026-12-16'));
  assert.equal(devTask.req, 'R-101');

  // A reschedule happened at 16:15 in the business time zone (08:15Z). It
  // shares the same day as date-only work but keeps its finer time coordinate.
  const change = compareFact(v, { kind: 'change', id: 'R-103/change/' + (v.req.get('R-103').changes.length - 1), req: 'R-103' });
  assert.ok(change);
  assert.equal(change.tone, 'change');
  assert.equal(change.title, '12/14 → 12/30');
  assert.match(change.detail, /推迟 16 天 · 12-16 16:15/);
  assert.match(change.origin, /R-103 · 改期/);
  assert.ok(change.at > day('2026-12-16'), 'timed change follows the date-only midpoint');
  assert.ok(Math.abs((change.at - day('2026-12-16')) - 4.25 / 24) < 1e-9);

  const design = compareFact(v, { kind: 'document', id: 'DOC-104-DESIGN', req: 'R-104' });
  assert.ok(design);
  assert.equal(design.tone, 'done');
  assert.equal(design.req, 'R-104');
  assert.ok(design.at != null && design.at <= v.atDay(v.snapshot.observedAt));
});

test('missing dates stay unplaced and unsupported or unknown objects never enter comparison', () => {
  const v = view(1);
  const undated = [...v.documents.values()].find(d => !d.updatedAt);
  assert.ok(undated, 'fixture keeps a metadata-only document without update time');
  const fact = compareFact(v, { kind: 'document', id: undated.id });
  assert.ok(fact);
  assert.equal(fact.at, null);
  assert.match(fact.detail, /更新时间未知/);
  assert.equal(canCompare('person'), false);
  assert.equal(compareFact(v, { kind: 'person', id: 'P-ZHOU' }), null);
  assert.equal(compareFact(v, { kind: 'task', id: 'T-UNKNOWN' }), null);
});

test('failed test item reaches its development task and readable design basis within the same requirement', () => {
  for (const rev of [1, 2]) {
    const v = view(rev);
    const test = v.tasks.get('T-104-4-4');
    assert.ok(test, 'failed test item exists in revision ' + rev);
    assert.ok(v.prerequisites.get(test.id)?.has('T-104-3-3'), 'real dependency to the development task');
    const dev = v.tasks.get('T-104-3-3');
    assert.ok(dev?.relatedDocumentIds.includes('DOC-104-DESIGN'));
    const doc = v.documents.get('DOC-104-DESIGN');
    assert.ok(doc && doc.kind === 'design' && doc.text && doc.text.length > 20);
    assert.ok(v.edges(doc.id).some(e => e.kind === 'about' && e.to === dev.id), 'document is linked in the authorized graph');
    const fact = compareFact(v, { kind: 'document', id: doc.id, req: 'R-104' });
    assert.ok(fact && fact.at != null && fact.tone === 'done');
  }
});

test('verification places report the observed test outcome instead of only the execution state', () => {
  const v = view(1);
  assert.match(v.places.get('task/T-104-4-4').subtitle, /^R-104 · 未通过 · 许澄/);
  assert.match(v.places.get('task/T-104-4-3').subtitle, /^R-104 · 通过 · 赵清/);
  assert.match(v.places.get('task/T-104-4-2').subtitle, /^R-104 · 受阻 · 陈拓/);
  assert.match(v.places.get('task/T-104-4-1').subtitle, /^R-104 · 进行中/);
  assert.match(v.places.get('task/T-101-2-1').subtitle, /^R-101 · 进行中/);
});

test('builtin observations contain no facts dated after the observation instant', () => {
  for (const rev of [1, 2]) {
    const s = raw(rev);
    const now = Date.parse(s.observedAt);
    const businessDate = new Intl.DateTimeFormat('sv-SE', { timeZone: s.businessTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
    const late = (label, at) => { if (at && Date.parse(at) > now) return label + ' ' + at; return null; };
    const problems = [];
    for (const r of s.requirements) {
      for (const c of r.changes) {
        const a = late(r.id + ' change.occurredAt', c.occurredAt), b = late(r.id + ' basis.observedAt', c.basis?.observedAt);
        if (a) problems.push(a); if (b) problems.push(b);
      }
      for (const p of r.phases) {
        if (p.actualDate && p.actualDate > businessDate) problems.push(p.id + ' actualDate ' + p.actualDate);
        for (const t of p.tasks) if (t.actualDate && t.actualDate > businessDate) problems.push(t.id + ' actualDate ' + t.actualDate);
      }
    }
    for (const d of s.documents) { const x = late(d.id + ' updatedAt', d.updatedAt); if (x) problems.push(x); }
    for (const e of s.evidence) { const x = late(e.id + ' observedAt', e.observedAt); if (x) problems.push(x); }
    for (const a of s.agentActivities) { const x = late(a.id + ' at', a.at); if (x) problems.push(x); }
    for (const e of s.events) { const x = late(e.id + ' at', e.at); if (x) problems.push(x); }
    assert.deepEqual(problems, [], 'revision ' + rev + ' future-dated observed facts');
  }
  const r1 = raw(1), r2 = raw(2);
  assert.deepEqual(r1.requirements[0].changes.map(c => [c.prior, c.next, c.occurredAt]), [
    ['2026-12-18', '2026-12-20', '2026-12-15T02:30:00Z'], ['2026-12-20', '2026-12-22', '2026-12-15T06:45:00Z'],
    ['2026-12-22', '2026-12-24', '2026-12-16T02:30:00Z'], ['2026-12-24', '2026-12-26', '2026-12-16T06:45:00Z']
  ]);
  assert.equal(r2.requirements.find(r => r.id === 'R-103').changes.at(-1).basis.id, 'SYN-NEXT-103-02');
  assert.equal(r2.observedAt, '2026-12-16T08:25:00Z');
});
