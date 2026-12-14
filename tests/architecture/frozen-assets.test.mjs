import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const handoff = 'baseline/DSH-Handoff-4.5.6';
const text = path => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');
const asset = path => {
  const raw = readFileSync(join(root, path));
  return /\.(?:md|html|txt)$/.test(path) ? Buffer.from(raw.toString('utf8').replaceAll('\r\n', '\n')) : raw;
};
const sha256 = data => createHash('sha256').update(data).digest('hex');

test('the frozen Atlas handoff still matches its recorded SHA-256 sums', () => {
  const sums = readFileSync(join(root, handoff, 'SHA256SUMS.txt'), 'utf8').trim().split(/\r?\n/);
  assert.equal(sums.length, 10, 'expected the ten recorded handoff assets');
  for (const line of sums) {
    const match = line.match(/^([0-9a-f]{64})\s+\.\/(.+)$/);
    assert.ok(match, 'malformed SHA256SUMS line: ' + line);
    assert.equal(sha256(asset(join(handoff, match[2]))), match[1], match[2]);
  }
  assert.ok(sums.some(line => line.endsWith('./baseline/DSH-Workbench-Scope-Atlas-4.5.6.html')));
  assert.match(text('.github/workflows/pages.yml'), /DSH-Workbench-Scope-Atlas-4\.5\.6\.html/);
});

test('the original P2 acceptance list keeps all 37 identifiers', () => {
  const gates = text('docs/FIRST-RELEASE-GATES.md');
  const ids = new Set([...gates.matchAll(/^\|\s*([DTNAIPQ]-\d{2})\s*\|/gm)].map(match => match[1]));
  const expected = [];
  for (const [prefix, count] of [['D', 8], ['T', 4], ['N', 6], ['A', 6], ['I', 4], ['P', 4], ['Q', 5]]) {
    for (let number = 1; number <= count; number++) expected.push(prefix + '-' + String(number).padStart(2, '0'));
  }
  assert.equal(expected.length, 37);
  assert.deepEqual([...ids].sort(), expected.sort());
});

test('the historical SIM03/SIM04 oracles are preserved byte for byte', () => {
  for (const [path, hash] of [
    ['verification/legacy/sim03-04/tests/sim03/oracle.json', '7e03a13d8451072f07bd01f8ccc4b41e098e625772392401ed4993d126c1268e'],
    ['verification/legacy/sim03-04/tests/sim04/oracle.json', 'a356611e54d97176ff211a80a4f55b949684ba16e4de3d45042b1e5cec523b0b'],
  ]) {
    assert.ok(existsSync(join(root, path)), path);
    assert.equal(sha256(text(path)), hash, path);
    assert.ok(JSON.parse(text(path)), path);
  }
  assert.match(text('docs/reports/WN-M01-FOUNDATION.md'), /e8a00f1a1974cf487de151bd20bf9b2c45d79023/);
});
