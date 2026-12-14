import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const recordPath = 'docs/reports/evidence/WN-M01-FOUNDATION-COVERAGE.json';
const record = JSON.parse(readFileSync(join(root, recordPath), 'utf8'));

test('the M1 handover carries every J05 evidence field', () => {
  for (const field of ['taskId', 'requirementRef', 'caseId', 'oracleRef', 'designBaseSHA', 'implementationSHA',
    'artifactDigest', 'environment', 'preconditions', 'commands', 'expected', 'prohibitedOutputs', 'observed',
    'result', 'evidenceRef', 'cleanupRecovery', 'limitations', 'reviewer', 'nextAction']) {
    assert.ok(Object.hasOwn(record, field), 'missing J05 field ' + field);
  }
  for (const field of ['taskId', 'requirementRef', 'caseId', 'artifactDigest', 'preconditions', 'observed',
    'result', 'cleanupRecovery', 'reviewer', 'nextAction']) {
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
  assert.ok(record.commands.length >= 5);
  assert.ok(record.expected.length >= 3);
  assert.ok(record.prohibitedOutputs.length >= 3);
  assert.equal(record.result, 'PASS');
});

test('the J05 oracle reference is the actual rc.2 schema blob, not a copied hash', () => {
  assert.equal(record.oracleRef.ref, 'reference/S1-RC02-05/schemas/protocol.json');
  const raw = readFileSync(join(root, record.oracleRef.ref), 'utf8').replaceAll('\r\n', '\n');
  const blob = createHash('sha1').update('blob ' + Buffer.byteLength(raw) + '\0').update(raw).digest('hex');
  assert.equal(record.oracleRef.version, blob);
  assert.equal(raw.trim().startsWith('{'), true);
});

test('the J05 evidence references only tracked handover artifacts that exist', () => {
  assert.ok(record.evidenceRef.length >= 3);
  for (const path of record.evidenceRef) {
    assert.ok(existsSync(join(root, path)), 'missing evidence ' + path);
  }
  assert.ok(record.limitations.some(item => /宿主/.test(item)), 'host probe limitation must stay explicit');
  assert.ok(record.limitations.some(item => /Electron|桌面/.test(item)), 'desktop deferral must stay explicit');
});
