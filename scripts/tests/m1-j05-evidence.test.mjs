import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const reportPath = 'docs/reports/WN-M01-FOUNDATION-COVERAGE.md';
const report = readFileSync(join(root, reportPath), 'utf8');
const section = report.split('<!-- J05 evidence -->')[1]?.split('<!-- /J05 evidence -->')[0];
assert.ok(section, 'missing <!-- J05 evidence --> block in the handover report');
const record = JSON.parse(section.match(/\{[\s\S]*\}/)?.[0] ?? '');
const candidate = report.match(/^Candidate ([0-9a-f]{40})$/m)?.[1];
// Only the M1 main implementation reviewed by this handover may be named.
const reviewedImplementations = new Set(['ad61558ebb217b189b70d30276570aad39b2b426']);
// The design baseline must still resolve to the reviewed ENGINEERING blob.
const reviewedEngineeringBlob = '77665d8cbcff3a733f426901768302a51e80c04c';

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
}

test('the M1 handover carries every J05 evidence field', () => {
  for (const field of ['taskId', 'requirementRef', 'caseId', 'oracleRef', 'designBaseSHA', 'implementationSHA',
    'evidenceCommit', 'recordScope', 'artifactDigest', 'fixtureRef', 'fixtureVersion', 'clock', 'seed', 'barrier',
    'environment', 'preconditions', 'commands', 'expected', 'prohibitedOutputs', 'observed', 'result', 'evidenceRef',
    'cleanupRecovery', 'limitations', 'reviewer', 'nextAction']) {
    assert.ok(Object.hasOwn(record, field), 'missing J05 field ' + field);
  }
  for (const field of ['taskId', 'requirementRef', 'caseId', 'recordScope', 'artifactDigest', 'fixtureVersion', 'clock',
    'seed', 'barrier', 'preconditions', 'observed', 'result', 'cleanupRecovery', 'reviewer', 'nextAction']) {
    assert.equal(typeof record[field], 'string', field);
    assert.ok(record[field].trim().length > 0, 'empty J05 field ' + field);
  }
  for (const field of ['designBaseSHA', 'implementationSHA', 'evidenceCommit']) {
    assert.match(record[field], /^[0-9a-f]{40}$/, field);
  }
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

test('the J05 record is handover-only and bound to the exact evidence candidate', () => {
  assert.equal(record.recordScope, 'handover-only',
    'the record lives in the report commit, so it must declare handover-only scope');
  assert.match(candidate ?? '', /^[0-9a-f]{40}$/, 'missing Candidate line');
  assert.equal(record.evidenceCommit, candidate, 'evidenceCommit must equal the handover Candidate');
  assert.ok(reviewedImplementations.has(record.implementationSHA),
    'implementationSHA must be the reviewed M1 implementation, not an arbitrary ancestor');
  assert.notEqual(record.implementationSHA, record.evidenceCommit);
  const engineering = git('rev-parse', record.designBaseSHA + ':docs/architecture/software/ENGINEERING.md');
  assert.equal(engineering, reviewedEngineeringBlob, 'designBaseSHA must resolve to the reviewed design blob');
  for (const path of record.evidenceRef) {
    assert.equal(git('cat-file', '-t', record.evidenceCommit + ':' + path), 'blob',
      'evidence does not exist as a blob at evidenceCommit: ' + path);
    assert.equal(git('cat-file', '-t', 'HEAD:' + path), 'blob', 'evidence is not tracked at HEAD: ' + path);
  }
});

test('the J05 oracle reference is the actual rc.2 schema blob, not a copied hash', () => {
  assert.equal(record.oracleRef.ref, 'reference/S1-RC02-05/schemas/protocol.json');
  const raw = readFileSync(join(root, record.oracleRef.ref), 'utf8').replaceAll('\r\n', '\n');
  const blob = createHash('sha1').update('blob ' + Buffer.byteLength(raw) + '\0').update(raw).digest('hex');
  assert.equal(record.oracleRef.version, blob);
  assert.equal(raw.trim().startsWith('{'), true);
});

test('the J05 evidence keeps its scope and desktop limitations explicit', () => {
  assert.ok(record.evidenceRef.length >= 3);
  assert.ok(!record.evidenceRef.includes('scripts/tests/m1-j05-evidence.test.mjs'),
    'the handover-only validator must not be listed as reproducible evidence');
  assert.ok(record.limitations.some(item => /handover|报告提交/.test(item)),
    'handover-only scope must stay explicit');
  assert.ok(record.limitations.some(item => /宿主/.test(item)), 'host probe limitation must stay explicit');
  assert.ok(record.limitations.some(item => /Electron|桌面/.test(item)), 'desktop deferral must stay explicit');
});
