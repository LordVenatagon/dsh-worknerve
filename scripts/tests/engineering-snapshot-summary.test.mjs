import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderSummary } from '../engineering-snapshot-summary.mjs';

const stage = { id: 'M01', scope: 1, confirmedAccepted: 1, percent: 100, requires: [], ready: true };
const legacy = {
  schemaVersion: 1,
  dataHealth: 'current',
  generatedAt: '2026-12-12T05:30:40.000Z',
  authorityCommit: '1630f193e9b77d0bbac872bb9c5297efa9617196',
  baselineId: 'WN-ENGINEERING-02',
  stages: [stage],
};

test('legacy ready and 100% acceptance appear only as registered capability progress', () => {
  const summary = renderSummary(legacy);
  assert.match(summary, /Registered capabilities accepted/);
  assert.match(summary, /\| M01 \| 1\/1 \|/);
  assert.match(summary, /Formal stage exit and downstream execution authorization are unconfirmed/);
  assert.doesNotMatch(summary, /ready|100%/i);
  assert.match(summary, /omitted obligations, independent handover and the maintainer decision/);
});

test('a revoked prerequisite takes priority over green counts even two stages later', () => {
  const first = { ...stage, id: 'BASE', confirmedAccepted: 0, percent: 0 };
  const second = { ...stage, id: 'DOMAIN', requires: ['BASE'] };
  const third = { ...stage, id: 'ROLLOUT', requires: ['DOMAIN'] };
  const summary = renderSummary({ ...legacy, stages: [third, second, first] });
  assert.match(summary, /BASE \| 0\/1 \| Check deliveries/);
  assert.match(summary, /DOMAIN \| 1\/1 \| Recheck upstream/);
  assert.match(summary, /ROLLOUT \| 1\/1 \| Recheck upstream/);
});

test('cycles or unknown predecessors are escalated to evidence review', () => {
  for (const requires of [['M01'], ['UNLISTED'], null]) {
    const summary = renderSummary({ ...legacy, stages: [{ ...stage, requires }] });
    assert.match(summary, /Recheck upstream/);
  }
});

test('an archived summary identifies its artifact, provenance and checks for current status', () => {
  const generatedAt = '2000-01-01T00:00:00Z';
  const summary = renderSummary({ ...legacy, generatedAt });
  assert.ok(summary.includes(generatedAt));
  assert.ok(summary.includes(legacy.authorityCommit));
  assert.ok(summary.includes(legacy.baselineId));
  assert.match(summary, /engineering-snapshot\.json.+engineering-snapshot/);
  assert.match(summary, /at collection — complete/);
  assert.match(summary, /latest default-branch run for newer failures/);
  assert.match(summary, /older than 14 hours as stale/);
  assert.match(summary, /\| M01 \| 1\/1 \|/);
});

test('invalid provenance or contradictory registered counts do not show numeric progress', () => {
  const untrustedValue = '[unexpected link](https://example.com)';
  for (const field of ['generatedAt', 'authorityCommit', 'baselineId']) {
    const summary = renderSummary({ ...legacy, [field]: untrustedValue });
    assert.match(summary, /\| M01 \| Unknown \|/);
    assert.ok(!summary.includes(untrustedValue));
  }
  assert.match(renderSummary({ ...legacy, stages: [{ ...stage, percent: 0 }] }), /\| M01 \| Unknown \|/);
  assert.match(
    renderSummary({ ...legacy, stages: [{ ...stage, registeredScopeComplete: false }] }),
    /\| M01 \| Unknown \|/,
  );
  assert.match(renderSummary({ ...legacy, stages: [stage, stage] }), /Registered capability progress — Unknown/);
});

test('candidate coverage and exit fields do not affect the registered count', () => {
  const summary = renderSummary({
    ...legacy,
    stages: [{
      ...stage,
      scope: 3,
      percent: 33.3,
      registeredScopeComplete: false,
      ready: false,
      coverageVerified: false,
      exitVerified: false,
    }],
  });
  assert.match(summary, /\| M01 \| 1\/3 \|/);
  assert.match(summary, /Formal stage exit and downstream execution authorization are unconfirmed/);
});

test('partial, missing and unknown evidence suppress an otherwise complete registered count', () => {
  for (const dataHealth of ['partial', 'missing', undefined]) {
    assert.match(renderSummary({ ...legacy, dataHealth }), /\| M01 \| Unknown \|/);
  }
  assert.match(renderSummary({ ...legacy, stages: [{ ...stage, percent: null }] }), /\| M01 \| Unknown \|/);
  assert.match(renderSummary({ ...legacy, stages: [{ ...stage, scope: 0 }] }), /\| M01 \| Unknown \|/);
  assert.match(renderSummary({ ...legacy, stages: [] }), /Registered capability progress — Unknown/);
  assert.match(renderSummary({ ...legacy, schemaVersion: 2 }), /Snapshot evidence — Unknown/);
});

test('default CLI path writes the Actions summary from the artifact and reports missing or unreadable evidence', () => {
  const directory = mkdtempSync(join(tmpdir(), 'engineering-summary-'));
  try {
    const artifact = join(directory, 'engineering-snapshot.json');
    const summaryPath = join(directory, 'step-summary.md');
    const script = fileURLToPath(new URL('../engineering-snapshot-summary.mjs', import.meta.url));
    const run = () => {
      writeFileSync(summaryPath, '');
      execFileSync(process.execPath, [script], {
        cwd: directory,
        env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
        windowsHide: true,
      });
      return readFileSync(summaryPath, 'utf8');
    };
    assert.match(run(), /Snapshot evidence — Missing/);
    writeFileSync(artifact, '{');
    assert.match(run(), /Snapshot evidence — Unreadable/);
    writeFileSync(artifact, JSON.stringify(legacy));
    assert.equal(run(), renderSummary(legacy));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
