import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/data.ts';
import { activityContext } from '../../packages/dsh-plugin/src/client/workspace/activityContext.ts';

const analysis = 'ACT-104-2', design = 'DOC-104-DESIGN', check = 'T-104-4-4';
const verified = 'ACT-REV2-R101-1', proof = 'EVD-REV2-R101-1';
const ids = items => items.map(item => item.id);
const snapshot = () => structuredClone({ ...buildBuiltinNextGenRevision(4),
  schema: 'worknerve.nextgen.workspace.v1', version: 4, digest: 'agent-context' });

test('historical activity references survive ingestion, later work and restart without settling a suggestion', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wn-agent-'));
  const databasePath = join(dir, 'activity.sqlite');
  let engine = createNextGenWorkspaceRuntime({ databasePath });
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); });
  const read = version => project(engine.query('A', { kind: 'workspace', version }).snapshot);
  for (const version of [1, 2, 3, 4]) {
    assert.equal((await engine.ingest(buildBuiltinNextGenRevision(version), { expectedEpoch: engine.meta().epoch })).version, version);
    const view = read(version), context = activityContext(view, analysis);
    assert.deepEqual(ids(context.documents), [design]);
    assert.deepEqual(ids(context.cited), ['TEST-FAILED-T-104-4-4-2026-12-14',
      'TEST-FAILED-T-104-4-4-2026-12-15', 'CHECK-T-104-4-4-failed']);
    assert.deepEqual(ids(context.later), ['REPAIR-T-104-4-4-2026-12-16', 'CHECK-T-104-4-4-passed'].slice(0, Math.max(0, version - 2)));
    assert.equal(view.activity.get(analysis).status, 'pending-confirmation');
    assert.equal(view.result(context.task), version < 4 ? '未通过' : '结果不一致');
    assert.deepEqual(activityContext(view, 'ACT-101-1').documents.map(d => d.version), ['v1.2']);
  }
  engine.close();
  engine = createNextGenWorkspaceRuntime({ databasePath });
  assert.equal(activityContext(read(1), analysis).later.length, 0);
  assert.equal(activityContext(read(4), analysis).later.length, 2);
  const material = activityContext(read(4), verified);
  assert.deepEqual(ids(material.proof), [proof]);
  assert.equal(material.cited.length, 0, 'a concurrent completion is not an input');
  assert.equal(material.later.length, 0);
  const around = engine.query('A', { kind: 'neighborhood', objectId: analysis, depth: 1 });
  assert.ok(around.objects.some(o => o.id === design));
  assert.ok(!around.objects.some(o => o.id === 'CHECK-T-104-4-4-passed'));
  engine.revoke('A');
  assert.equal(engine.query('A', { kind: 'neighborhood', objectId: analysis }).reason, 'revoked');
});

test('never infer an input, proof or outcome from matching time, task, summary or a reversed link', () => {
  const raw = snapshot();
  raw.edges = raw.edges.filter(e => e.from !== analysis && e.to !== verified);
  raw.edges.push({ from: design, to: analysis, kind: 'about' },
    { from: analysis, to: 'DOC-101-DESIGN', kind: 'about' },
    { from: analysis, to: 'CHECK-T-104-4-3-passed', kind: 'about' },
    { from: analysis, to: 'CHECK-T-104-4-4-passed', kind: 'about' },
    { from: analysis, to: 'CHECK-T-104-4-4-failed', kind: 'relatedTo' },
    { from: verified, to: proof, kind: 'supports' }, { from: proof, to: analysis, kind: 'supports' });
  const v = project(raw), context = activityContext(v, analysis);
  assert.deepEqual(context.cited, []);
  assert.deepEqual(context.documents, []);
  assert.deepEqual(context.proof, []);
  assert.equal(context.later.length, 2);
  assert.deepEqual(activityContext(v, verified).proof, []);
});

test('honor the observation cut, exact task, provenance and edition when activity context changes', () => {
  const raw = snapshot(), a = raw.agentActivities.find(a => a.id === analysis);
  const read = () => activityContext(project(raw), analysis);
  raw.documents.find(d => d.id === design).updatedAt = '2026-12-16T06:00:00Z';
  raw.events.find(e => e.id === 'CHECK-T-104-4-4-failed').source = undefined;
  raw.edges.reverse();
  assert.deepEqual(read().documents, []);
  assert.equal(read().cited.length, 2);
  a.objectId = 'T-104-4-3';
  assert.equal(read(), undefined);
  a.objectId = check;
  a.at = '2028-01-01T00:00:00Z';
  assert.equal(read(), undefined);
  delete a.at;
  assert.equal(read(), undefined);
});
