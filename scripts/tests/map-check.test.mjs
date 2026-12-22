import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runBatch, remaining } from '../map-check.mjs';

test('keep checking after a functional failure, retry only outstanding scenarios', () => {
  const seen = [];
  const report = runBatch(['reading','reading','personal','shared'], name => {
    seen.push(name);
    return { ok: name !== 'personal' };
  }, () => {});
  assert.deepEqual(remaining(report), ['personal']);
  assert.deepEqual(seen, ['reading','personal','shared']);
  assert.deepEqual(report, { reading: 'PASS', personal: 'FAIL', shared: 'PASS' });
});

test('stop at a missing environment, preserve unfinished cases', () => {
  const snapshots = [];
  runBatch(['reading','shared','history'], name =>
    ({ ok: name === 'reading', blocked: name === 'shared' }), r => snapshots.push({ ...r }));
  assert.deepEqual(remaining(snapshots.at(-1)), ['shared','history']);
  assert.deepEqual(snapshots, [
    { reading: 'PASS', shared: 'NOT RUN', history: 'NOT RUN' },
    { reading: 'PASS', shared: 'FAIL', history: 'NOT RUN' }
  ]);
});
