import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const handoff = 'baseline/DSH-Handoff-4.5.6';
const normalized = path => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');
const sha256 = data => createHash('sha256').update(data).digest('hex');

// The frozen handoff manifest is itself mutable, so every recorded digest is repeated here.
const assets = new Map([
  ['01-Frontend-Design-Language.md', 'e3319eaa94cbbfc67f85ab599584bd9561183af6ebe88c3180432a037bd84f2a'],
  ['02-Phase-2-Engineering-Handoff.md', 'decb5562fa2b5b11f3bd5f0da0f9c4ac5cca25b540ec3b04fc3e8204a08e647d'],
  ['baseline/DSH-Workbench-Scope-Atlas-4.5.6.html', '3dce24f37082b4c2e38b795dea30bea021af0d713421f3d57905adbe5d982f44'],
  ['references/DSH-Atlas45-500.png', '408039c103d7b78b6fc4e2553c50a39c14d6ec30975894eafc160915613c97ad'],
  ['references/DSH-Atlas45-Complex.png', 'c53684f58d77a4207f7cf1670b348bc8cc69b342d1d83219fb55bf6b55b246aa'],
  ['references/DSH-Atlas45-Dark.png', '1a5bdba111db035a12b08c8d7115fcb318b45de9656b5a518f01a48696116915'],
  ['references/DSH-Atlas45-Narrow.png', '51103af121f3851f979e397b9f04deaf078acfe150712012d2879bc97b9023ab'],
  ['references/DSH-Atlas455-Pulse-Comparison.png', '512bd7db59b5f337637a666a78e214dae4b270b60ab446aada716493b24f347a'],
  ['references/DSH-Atlas456-Aggregation.png', '7255abb655e5c36db65e5041863476787c25cd2333c222882c54db7759c19da9'],
  ['references/DSH-Atlas456-Baseline.png', '69c40ccfe6a371f90fa7adf0db9368f0b683d5b33088d5e820c8baacebc03718'],
]);

function digest(path) {
  const raw = readFileSync(join(root, path));
  return /\.(?:md|html|txt|json)$/.test(path) ? sha256(Buffer.from(raw.toString('utf8').replaceAll('\r\n', '\n'))) : sha256(raw);
}

test('the frozen Atlas handoff still matches the independently pinned SHA-256 sums', () => {
  const manifest = new Map(normalized(join(handoff, 'SHA256SUMS.txt')).trim().split('\n').map(line => {
    const match = line.match(/^([0-9a-f]{64})\s+\.\/(.+)$/);
    assert.ok(match, 'malformed SHA256SUMS line: ' + line);
    return [match[2], match[1]];
  }));
  assert.deepEqual([...manifest.keys()].sort(), [...assets.keys()].sort(), 'handoff manifest inventory changed');
  for (const [path, hash] of assets) {
    assert.equal(manifest.get(path), hash, path + ': manifest hash changed');
    assert.equal(digest(join(handoff, path)), hash, path + ': content changed');
  }
  // The historical baseline remains pinned above, independent of the live workbench.
  assert.doesNotMatch(normalized('.github/workflows/pages.yml'), /DSH-Handoff-4\.5\.6/);
});

test('the original P2 acceptance table keeps all 37 identifiers and their reviewed text', () => {
  const body = normalized('docs/FIRST-RELEASE-GATES.md').split('\n');
  const start = body.findIndex(line => /^\| D-01 \|/.test(line));
  const end = body.findIndex((line, index) => index >= start && /^\| Q-05 \|/.test(line));
  assert.ok(start >= 0 && end > start, 'P2 table bounds not found');
  const section = body.slice(start, end + 1);
  const ids = section.map(line => line.match(/^\| ([DTNAIPQ]-\d{2}) \|/)?.[1]).filter(Boolean);
  const expected = [];
  for (const [prefix, count] of [['D', 8], ['T', 4], ['N', 6], ['A', 6], ['I', 4], ['P', 4], ['Q', 5]]) {
    for (let number = 1; number <= count; number++) expected.push(prefix + '-' + String(number).padStart(2, '0'));
  }
  assert.equal(ids.length, 37);
  assert.deepEqual(ids.sort(), expected.sort());
  assert.equal(sha256(Buffer.from(section.join('\n'))), '5eea1bec1190804187085febc748d61f705b6bfaf880ffe12bef883244848e3c',
    'P2 acceptance section changed');
});

test('the historical SIM03/SIM04 oracles are preserved byte for byte', () => {
  for (const [path, hash] of [
    ['verification/legacy/sim03-04/tests/sim03/oracle.json', '7e03a13d8451072f07bd01f8ccc4b41e098e625772392401ed4993d126c1268e'],
    ['verification/legacy/sim03-04/tests/sim04/oracle.json', 'a356611e54d97176ff211a80a4f55b949684ba16e4de3d45042b1e5cec523b0b'],
  ]) {
    assert.ok(existsSync(join(root, path)), path);
    assert.equal(digest(path), hash, path + ': oracle content changed');
  }
  const sim03 = JSON.parse(normalized('verification/legacy/sim03-04/tests/sim03/oracle.json'));
  assert.equal(sim03.length, 12);
  assert.deepEqual(Object.keys(sim03[0]).sort(),
    ['complete', 'deployments', 'phase', 'plan', 'revisions', 'step']);
  const sim04 = JSON.parse(normalized('verification/legacy/sim03-04/tests/sim04/oracle.json'));
  assert.deepEqual(Object.keys(sim04).sort(),
    ['afterAssociations', 'bobWork', 'initial', 'initialAssociations', 'orchidPersonalAfter',
      'orchidPersonalInitial', 'reopened']);
  assert.match(normalized('docs/reports/WN-M01-FOUNDATION.md'), /e8a00f1a1974cf487de151bd20bf9b2c45d79023/);
});
