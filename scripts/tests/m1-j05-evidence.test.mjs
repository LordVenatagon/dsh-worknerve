import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const recordPath = 'docs/reports/evidence/WN-M01-FOUNDATION-COVERAGE.json';
const record = JSON.parse(readFileSync(join(root, recordPath), 'utf8'));

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function isAncestor(sha) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function assertTracked(path) {
  assert.ok(path.trim().length > 0, 'empty evidence path');
  assert.notEqual(git('ls-files', '--', path), '', 'untracked evidence ' + path);
}

test('the M1 handover carries every J05 evidence field', () => {
  for (const field of ['taskId', 'requirementRef', 'caseId', 'oracleRef', 'designBaseSHA', 'implementationSHA',
    'artifactDigest', 'fixtureRef', 'fixtureVersion', 'clock', 'seed', 'barrier', 'environment', 'preconditions',
    'commands', 'expected', 'prohibitedOutputs', 'observed', 'result', 'evidenceRef', 'cleanupRecovery',
    'limitations', 'reviewer', 'nextAction']) {
    assert.ok(Object.hasOwn(record, field), 'missing J05 field ' + field);
  }
  for (const field of ['taskId', 'requirementRef', 'caseId', 'artifactDigest', 'fixtureVersion', 'clock', 'seed',
    'barrier', 'preconditions', 'observed', 'result', 'cleanupRecovery', 'reviewer', 'nextAction']) {
    assert.equal(typeof record[field], 'string', field);
    assert.ok(record[field].trim().length > 0, 'empty J05 field ' + field);
  }
  assert.match(record.designBaseSHA, /^[0-9a-f]{40}$/);
  assert.match(record.implementationSHA, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(record.environment).sort(),
    ['browser', 'cordis', 'dsh', 'node', 'os', 'pnpm', 'sqlite']);
  for (const [name, value] of Object.entries(record.environment)) {
    assert.equal(typeof value, 'string', name);
    assert.ok(value.trim().length > 0, 'empty environment ' + name);
  }
  for (const field of ['commands', 'expected', 'prohibitedOutputs', 'evidenceRef', 'limitations']) {
    assert.ok(Array.isArray(record[field]) && record[field].length > 0, field);
    for (const item of record[field]) {
      assert.equal(typeof item, 'string', field);
      assert.ok(item.trim().length > 0, 'empty ' + field + ' item');
    }
  }
  assert.equal(record.result, 'PASS');
  assert.match(record.reviewer, /^(not-run|独立)/, 'reviewer must be a real review or an explicit not-run');
});

test('the recorded design and implementation SHAs are real ancestors of this checkout', () => {
  for (const field of ['designBaseSHA', 'implementationSHA']) {
    assert.ok(isAncestor(record[field]), field + ' is not an ancestor of HEAD: ' + record[field]);
  }
  assert.notEqual(record.designBaseSHA, record.implementationSHA);
});

test('the J05 oracle reference is the actual rc.2 schema blob, not a copied hash', () => {
  assert.equal(record.oracleRef.ref, 'reference/S1-RC02-05/schemas/protocol.json');
  const raw = readFileSync(join(root, record.oracleRef.ref), 'utf8').replaceAll('\r\n', '\n');
  const blob = createHash('sha1').update('blob ' + Buffer.byteLength(raw) + '\0').update(raw).digest('hex');
  assert.equal(record.oracleRef.version, blob);
  assert.equal(raw.trim().startsWith('{'), true);
});

test('the J05 evidence references only tracked handover artifacts', () => {
  assert.ok(record.evidenceRef.length >= 3);
  for (const path of record.evidenceRef) assertTracked(path);
  assert.ok(record.limitations.some(item => /宿主/.test(item)), 'host probe limitation must stay explicit');
  assert.ok(record.limitations.some(item => /Electron|桌面/.test(item)), 'desktop deferral must stay explicit');
  assert.ok(record.limitations.some(item => /implementationSHA/.test(item)), 'evidence-later-than-implementation must stay explicit');
});
