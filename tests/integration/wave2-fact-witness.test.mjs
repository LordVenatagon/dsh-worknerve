import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ADAPTER_SDK_VERSION, canonicalStableJson } from '@worknerve/contracts/adapter-sdk';
import { openPersistentAdapterFoundation } from '../../packages/worknerve/src/composition/persistent-adapter-foundation.ts';
import {
  createCorrelationEngine,
  shouldOverwriteEntity
} from '../../packages/worknerve/src/domains/adapter/correlation-engine.ts';
import {
  classifyRiskEpistemicState,
  hasVerifiedActiveRiskFailure,
  projectRiskView,
  RISK_RULE_KEY
} from '../../packages/worknerve/src/domains/perception/risk-episode.ts';
import {
  classifyVerificationEpistemicState,
  hasKnownUnresolvedTestFailure,
  nextGenVerification
} from '../../packages/worknerve/src/domains/perception/verification.ts';
import { computeCanonicalPayloadDigest } from '../../packages/worknerve/src/infrastructure/fact-log-repo.ts';

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'wn-wave2-fact-witness-'));
}

function makeMockPortalPlugin(getState) {
  return {
    manifest: {
      pluginId: 'enterprise.wave2-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public'],
      operations: [{ key: 'wave2.reqs.list', method: 'GET', readOnly: true }],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'wave2-reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'wave2/1',
          operationKeys: ['wave2.reqs.list']
        }
      ],
      mapperVersion: 'wave2-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok' } };
      },
      async readPage(ctx) {
        const state = getState();
        if (state.failNext) {
          return {
            ok: false,
            error: {
              code: 'upstream-error',
              message: state.failMessage ?? 'HTTP 503 Service Unavailable'
            }
          };
        }
        return {
          ok: true,
          value: {
            observations: state.items.map(item => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'req',
                externalId: item.id,
                revision: item.revision
              },
              record: item
            })),
            coverage: 'complete',
            candidateCheckpoint: 'cp-wave2'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          requirements: input.observations.map(obs => ({
            kind: 'work.requirement',
            id: obs.record.id,
            displayId: obs.record.displayId ?? obs.record.id,
            title: obs.record.title,
            ...(obs.record.plannedDate ? { plannedDate: obs.record.plannedDate } : {}),
            state: { completion: 'not-complete', sourceState: 'OPEN' },
            source: obs.source,
            evidenceRefs: [`ev-${obs.record.id}`],
            groupKey: 'core'
          }))
        };
      }
    }
  };
}

const PORTAL_TOPOLOGY = {
  instanceId: 'portal-main',
  sourceInstanceId: 'portal-main',
  pluginId: 'enterprise.wave2-portal',
  pluginVersion: '1.0.0',
  label: 'Wave 2 Portal',
  authMode: 'public',
  allowedHosts: ['127.0.0.1'],
  allowedOperations: ['wave2.reqs.list'],
  scopeConfig: {}
};

test('Wave 2 (a): fact_log DDL has space_id default s_root, STRICT schema, monotonic commit_seq, canonical SHA-256 digest, and UNIQUE(subject, principal_id, author_seq)', async () => {
  const dir = makeTempDir();
  const businessDbPath = join(dir, 'business.sqlite');
  const credentialDbPath = join(dir, 'creds.sqlite');

  let nowMs = Date.parse('2026-12-29T09:00:00Z');
  const foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [makeMockPortalPlugin(() => ({ items: [] }))],
    transport: async () => ({ ok: true, value: {} }),
    clock: () => nowMs,
    nowIso: () => new Date(nowMs).toISOString().replace('.000Z', 'Z')
  });
  let db;
  try {
    const grant = foundation.grant('alice');

    // Inspect initial DDL directly via node:sqlite
    db = new DatabaseSync(businessDbPath);

  const factCols = db.prepare('PRAGMA table_info(fact_log)').all();
  const spaceCol = factCols.find(c => c.name === 'space_id');
  assert.ok(spaceCol, 'fact_log must include space_id in initial DDL');
  assert.equal(spaceCol.dflt_value, "'s_root'");

  const wmCols = db.prepare('PRAGMA table_info(source_watermarks)').all();
  const wmSpaceCol = wmCols.find(c => c.name === 'space_id');
  assert.ok(wmSpaceCol, 'source_watermarks must include space_id in initial DDL');
  assert.equal(wmSpaceCol.dflt_value, "'s_root'");

  // Verify pure-TS SHA-256 digest matches Node crypto bit-for-bit regardless of key ordering
  const payloadA = { b: 2, a: 'hello', nested: { z: true, y: [1, 2] } };
  const payloadB = { nested: { y: [1, 2], z: true }, a: 'hello', b: 2 };
  const expectedSha = `sha256:${createHash('sha256').update(canonicalStableJson(payloadA)).digest('hex')}`;
  assert.equal(computeCanonicalPayloadDigest(canonicalStableJson(payloadA)), expectedSha);
  assert.equal(computeCanonicalPayloadDigest(canonicalStableJson(payloadB)), expectedSha);

  // Append facts with automatic monotonic author_seq and monotonic commit_seq
  const f1 = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
    principalKind: 'adapter',
    principalId: 'portal-main',
    factKind: 'Observation',
    entityKey: 'REQ-501',
    payload: payloadA
  });
  assert.equal(f1.ok, true);
  assert.equal(f1.value.spaceId, 's_root');
  assert.equal(f1.value.authorSeq, 1);
  assert.equal(f1.value.payloadDigest, expectedSha);

  nowMs += 5_000;
  foundation.grantSpaceAdapterAcl({
    spaceId: 's_root',
    sourceInstanceId: 'portal-main',
    grantedByHuman: 'owner:alice'
  });
  foundation.grantSpaceAdapterAcl({
    spaceId: 'space:payments',
    sourceInstanceId: 'portal-main',
    grantedByHuman: 'owner:alice'
  });
  const f2 = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
    spaceId: 'space:payments',
    principalKind: 'adapter',
    principalId: 'portal-main',
    factKind: 'Observation',
    entityKey: 'REQ-502',
    payload: payloadB
  });
  assert.equal(f2.ok, true);
  assert.equal(f2.value.spaceId, 'space:payments');
  assert.equal(f2.value.authorSeq, 2);
  assert.ok(f2.value.commitSeq > f1.value.commitSeq, 'commit_seq must be strictly monotonic');
  assert.equal(f2.value.payloadDigest, f1.value.payloadDigest, 'Canonical JSON digest must be key-order invariant');

  // UNIQUE(subject, principal_id, author_seq) enforced by SQLite
  assert.throws(
    () =>
      foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
        principalKind: 'adapter',
        principalId: 'portal-main',
        authorSeq: 2,
        factKind: 'Duplicate',
        entityKey: 'REQ-502',
        payload: { dup: true }
      }),
    /UNIQUE/i
  );

  // Forward-only author_seq gap / regression rejected
  assert.throws(
    () =>
      foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
        principalKind: 'adapter',
        principalId: 'portal-main',
        authorSeq: 5,
        factKind: 'Gap',
        entityKey: 'REQ-502',
        payload: {}
      }),
    /gap/i
  );

  // Forward-only occ_hlc regression rejected
  assert.throws(
    () =>
      foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
        principalKind: 'adapter',
        principalId: 'portal-main',
        occHlc: '2026-12-29T08:00:00Z',
        factKind: 'Backdated',
        entityKey: 'REQ-502',
        payload: {}
      }),
    /occ_hlc regression/i
  );

    // CHECK(principal_kind IN ('human','agent','adapter')) enforced
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO fact_log (subject, space_id, principal_kind, principal_id, author_seq, occ_hlc, fact_kind, entity_key, payload_digest, payload_json, committed_at)
             VALUES ('alice', 's_root', 'bot', 'p1', 1, '2026-12-29T09:00:00Z', 'Bad', 'k', 'd', '{}', '2026-12-29T09:00:00Z')`
          )
          .run(),
      /CHECK/i
    );
  } finally {
    db?.close();
    foundation.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});

test('Wave 2 (b): source_watermarks Fold/View clock invariance — evalTimeMs shifts change view only, future watermark never grants freshness', async () => {
  const dir = makeTempDir();
  const businessDbPath = join(dir, 'business.sqlite');
  const credentialDbPath = join(dir, 'creds.sqlite');

  const foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [makeMockPortalPlugin(() => ({ items: [] }))],
    transport: async () => ({ ok: true, value: {} })
  });
  try {

  const grant = foundation.grant('alice');
  const t1 = Date.parse('2026-12-29T10:00:00Z');
  const t2 = Date.parse('2026-12-29T11:00:00Z');
  const tFuture = Date.parse('2026-12-29T14:00:00Z');

  const f1 = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
    principalKind: 'adapter',
    principalId: 'portal-main',
    factKind: 'Watermark',
    entityKey: 'portal-main',
    payload: { observedMs: t1 },
    committedAt: '2026-12-29T10:00:00Z'
  });
  const f2 = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
    principalKind: 'adapter',
    principalId: 'portal-main',
    factKind: 'Watermark',
    entityKey: 'portal-main',
    payload: { observedMs: tFuture },
    committedAt: '2026-12-29T10:05:00Z'
  });
  foundation.grantSpaceAdapterAcl({
    spaceId: 's_root',
    sourceInstanceId: 'portal-main',
    grantedByHuman: 'owner:alice'
  });
  foundation.grantSpaceAdapterAcl({
    spaceId: 'space:payments',
    sourceInstanceId: 'portal-main',
    grantedByHuman: 'owner:alice'
  });
  const f3 = foundation.appendWitnessFact('alice', grant.accessEpoch, grant.generation, {
    spaceId: 'space:payments',
    principalKind: 'adapter',
    principalId: 'portal-main',
    factKind: 'Watermark',
    entityKey: 'portal-main',
    payload: { observedMs: t2 },
    committedAt: '2026-12-29T11:00:00Z'
  });
  assert.equal(f1.ok && f2.ok && f3.ok, true);

  assert.equal(
    foundation.recordSourceWatermark('alice', grant.accessEpoch, grant.generation, {
      spaceId: 's_root',
      sourceInstanceId: 'portal-main',
      observedMs: t1,
      commitSeq: f1.value.commitSeq
    }).ok,
    true
  );
  assert.equal(
    foundation.recordSourceWatermark('alice', grant.accessEpoch, grant.generation, {
      spaceId: 's_root',
      sourceInstanceId: 'portal-main',
      observedMs: tFuture,
      commitSeq: f2.value.commitSeq
    }).ok,
    true
  );
  assert.equal(
    foundation.recordSourceWatermark('alice', grant.accessEpoch, grant.generation, {
      spaceId: 'space:payments',
      sourceInstanceId: 'portal-main',
      observedMs: t2,
      commitSeq: f3.value.commitSeq
    }).ok,
    true
  );

  const beforeRows = foundation.listSourceWatermarks('alice', grant.accessEpoch, grant.generation);
  assert.equal(beforeRows.ok, true);
  assert.equal(beforeRows.value.length, 3);

  // Before t1: no watermark <= evalTimeMs -> null (future watermarks t1 & tFuture NEVER grant freshness!)
  const beforeAll = foundation.resolveMaxWatermarkAtEvalTime(
    'alice', grant.accessEpoch, grant.generation, 's_root', 'portal-main', t1 - 1
  );
  assert.deepEqual(beforeAll, { ok: true, value: null });

  // Between t1 and tFuture: returns t1 ONLY, ignoring future watermark tFuture!
  const mid = foundation.resolveMaxWatermarkAtEvalTime(
    'alice', grant.accessEpoch, grant.generation, 's_root', 'portal-main', t2
  );
  assert.deepEqual(mid, { ok: true, value: t1 });

  // At tFuture: now tFuture is <= evalTimeMs
  const atFuture = foundation.resolveMaxWatermarkAtEvalTime(
    'alice', grant.accessEpoch, grant.generation, 's_root', 'portal-main', tFuture
  );
  assert.deepEqual(atFuture, { ok: true, value: tFuture });

  // Per-space isolation: space:payments sees t2, not s_root's tFuture
  const paymentsAtFuture = foundation.resolveMaxWatermarkAtEvalTime(
    'alice', grant.accessEpoch, grant.generation, 'space:payments', 'portal-main', tFuture
  );
  assert.deepEqual(paymentsAtFuture, { ok: true, value: t2 });

  // View-time evalTimeMs shifts MUST NOT mutate DB rows!
  const afterRows = foundation.listSourceWatermarks('alice', grant.accessEpoch, grant.generation);
  assert.deepEqual(afterRows, beforeRows);
  } finally {
    foundation.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});

test('Wave 2 (c) & (d): sync error preserves prior lastObservedAt watermark + appends SyncFailure fact, and earlier remote ISO source.revision never blocks newer witnessed ingest', async () => {
  const dir = makeTempDir();
  const businessDbPath = join(dir, 'business.sqlite');
  const credentialDbPath = join(dir, 'creds.sqlite');

  let nowMs = Date.parse('2026-12-29T10:00:00Z');
  const clock = () => nowMs;
  const nowIso = () => new Date(nowMs).toISOString().replace('.000Z', 'Z');

  const pluginState = {
    failNext: false,
    failMessage: 'HTTP 503 Gateway Timeout',
    items: [
      { id: 'REQ-501', title: 'Initial Title (Remote 12:00Z)', revision: '2026-12-29T12:00:00Z' }
    ]
  };
  const plugin = makeMockPortalPlugin(() => pluginState);

  let foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [plugin],
    transport: async () => ({ ok: true, value: {} }),
    clock,
    nowIso
  });

  try {
    const grant = foundation.grant('alice');
    const bound = foundation.bindTopologyInstance(PORTAL_TOPOLOGY, 'requirements.read');
    assert.equal(bound.ok, true);
    const ac = new AbortController();

    // 1) Successful sync at 10:00Z -> records Watermark fact & source_watermarks
    const r1 = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bound.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-1',
      scopeKey: 'default',
      signal: ac.signal
    });
    assert.equal(r1.ok, true);

    const wm1 = foundation.listSourceWatermarks('alice', grant.accessEpoch, grant.generation, 's_root');
    assert.equal(wm1.ok, true);
    assert.equal(wm1.value.length, 1);
    assert.equal(wm1.value[0].observedMs, Date.parse('2026-12-29T10:00:00Z'));

    const health1 = foundation.listSourceHealth('alice', grant.accessEpoch, grant.generation);
    assert.equal(health1.ok, true);
    assert.equal(health1.value[0].lastObservedAt, '2026-12-29T10:00:00Z');

    // 2) Failed sync at 10:15Z -> MUST preserve lastObservedAt & source_watermarks untouched, and append SyncFailure fact!
    nowMs = Date.parse('2026-12-29T10:15:00Z');
    pluginState.failNext = true;
    const r2 = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bound.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-2',
      scopeKey: 'default',
      signal: ac.signal
    });
    assert.equal(r2.ok, false);

    const healthAfterErr = foundation.listSourceHealth('alice', grant.accessEpoch, grant.generation);
    assert.equal(healthAfterErr.ok, true);
    assert.equal(
      healthAfterErr.value[0].lastObservedAt,
      '2026-12-29T10:00:00Z',
      'Sync error MUST preserve prior lastObservedAt instead of wiping it to null'
    );
    assert.match(healthAfterErr.value[0].reason ?? '', /503/);

    const wmAfterErr = foundation.listSourceWatermarks('alice', grant.accessEpoch, grant.generation, 's_root');
    assert.deepEqual(wmAfterErr, wm1, 'Sync error MUST NOT mutate or delete existing source_watermarks');

    const failureFacts = foundation.listWitnessFacts('alice', grant.accessEpoch, grant.generation, {
      factKind: 'SyncFailure'
    });
    assert.equal(failureFacts.ok, true);
    assert.equal(failureFacts.value.length, 1);
    const failurePayload = JSON.parse(failureFacts.value[0].payloadJson);
    assert.equal(failurePayload.status, 'failed');
    assert.equal(failurePayload.priorLastObservedAt, '2026-12-29T10:00:00Z');
    assert.match(failurePayload.reason, /503/);

    // 3) Later witnessed sync at 10:30Z with EARLIER remote ISO source.revision (09:30Z < 12:00Z) MUST be admitted!
    nowMs = Date.parse('2026-12-29T10:30:00Z');
    pluginState.failNext = false;
    pluginState.items = [
      { id: 'REQ-501', title: 'Updated Witnessed Title (Remote 09:30Z)', revision: '2026-12-29T09:30:00Z' }
    ];
    const r3 = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bound.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-3',
      scopeKey: 'default',
      signal: ac.signal
    });
    assert.equal(r3.ok, true);

    // Close & reopen to verify durability in SQLite
    foundation.close();
    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [plugin],
      transport: async () => ({ ok: true, value: {} }),
      clock,
      nowIso
    });

    const graph = foundation.querySubjectGraph('alice', grant.accessEpoch, grant.generation);
    assert.equal(graph.ok, true);
    const req501 = graph.value.requirements.find(r => r.id === 'REQ-501');
    assert.equal(req501.title, 'Updated Witnessed Title (Remote 09:30Z)');
    assert.equal(req501.source.revision, '2026-12-29T09:30:00Z', 'Remote source.revision preserved as provenance');

    const wmAfterReopen = foundation.listSourceWatermarks('alice', grant.accessEpoch, grant.generation, 's_root');
    assert.equal(wmAfterReopen.ok, true);
    assert.equal(wmAfterReopen.value.length, 2);

    // Revocation purges fact_log and source_watermarks for alice
    foundation.revokeSubject('alice');
    const newGrant = foundation.grant('alice');
    assert.deepEqual(
      foundation.listSourceWatermarks('alice', newGrant.accessEpoch, newGrant.generation),
      { ok: true, value: [] }
    );
    assert.deepEqual(
      foundation.listWitnessFacts('alice', newGrant.accessEpoch, newGrant.generation),
      { ok: true, value: [] }
    );
  } finally {
    foundation.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});

test('Wave 2 (e) T3-07: case-insensitive requirement ID matching (req-501 -> REQ-501) and multi-requirement MR/commit correlation without overwriting first link', () => {
  // Direct check that remote ISO revision never blocks overwrite
  assert.equal(
    shouldOverwriteEntity(
      { source: { revision: '2026-12-29T18:00:00+08:00' } },
      { source: { revision: '2026-12-29T08:00:00Z' } }
    ),
    true
  );

  const engine = createCorrelationEngine({
    rules: [
      {
        ruleId: 'mr-title-to-req',
        groupKey: 'code',
        fromKinds: ['code.merge-request', 'code.commit'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: 'REQ-\\d+'
      }
    ]
  });

  engine.ingest({
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-internal-501',
        displayId: 'REQ-501',
        title: 'Payment Settlement',
        state: { completion: 'not-complete', sourceState: 'IN_DEV' },
        source: { sourceInstanceId: 'portal', resourceType: 'req', externalId: 'REQ-501' },
        evidenceRefs: ['ev-501'],
        groupKey: 'core'
      },
      {
        kind: 'work.requirement',
        id: 'req-internal-502',
        displayId: 'REQ-502',
        title: 'Ledger Reconciliation',
        state: { completion: 'not-complete', sourceState: 'IN_DEV' },
        source: { sourceInstanceId: 'portal', resourceType: 'req', externalId: 'REQ-502' },
        evidenceRefs: ['ev-502'],
        groupKey: 'core'
      }
    ],
    codeActivities: [
      {
        kind: 'code.merge-request',
        id: 'mr-42',
        title: 'feat(pay): implement req-501 and REQ-502 settlement hooks',
        branch: 'feat/req-501-and-req-502',
        state: { completion: 'not-complete', sourceState: 'opened' },
        source: { sourceInstanceId: 'gitlab', resourceType: 'mr', externalId: '42' },
        evidenceRefs: ['ev-mr-42'],
        groupKey: 'code'
      },
      {
        kind: 'code.commit',
        id: 'commit-99',
        title: 'fix: lowercase req-501 edge case',
        commitSha: 'abc999',
        state: { completion: 'complete', sourceState: 'committed' },
        source: { sourceInstanceId: 'gitlab', resourceType: 'commit', externalId: 'abc999' },
        evidenceRefs: ['ev-commit-99'],
        groupKey: 'code'
      }
    ],
    // Also verify two explicit hints from the same MR that reuse the same hintId do not overwrite each other!
    linkHints: [
      {
        hintId: 'gitlab.mr.explicit:mr-42',
        fromKind: 'code.merge-request',
        fromId: 'mr-42',
        sourceInstanceId: 'gitlab',
        relationType: 'related_to',
        targetKind: 'work.requirement',
        matchMode: 'exact-display-id',
        rawValue: 'req-501',
        ruleId: 'explicit-multi'
      },
      {
        hintId: 'gitlab.mr.explicit:mr-42',
        fromKind: 'code.merge-request',
        fromId: 'mr-42',
        sourceInstanceId: 'gitlab',
        relationType: 'related_to',
        targetKind: 'work.requirement',
        matchMode: 'exact-display-id',
        rawValue: 'req-502',
        ruleId: 'explicit-multi'
      }
    ]
  });

  const snap = engine.recompute();

  // Rule-extracted multi-req relations on mr-42 (case-insensitive req-501 AND REQ-502)
  const mrRuleTargets = snap.relations
    .filter(r => r.fromId === 'mr-42' && r.ruleId === 'mr-title-to-req' && r.status === 'confirmed')
    .map(r => r.toId)
    .sort();
  assert.deepEqual(mrRuleTargets, ['req-internal-501', 'req-internal-502']);

  // Explicit hints sharing hintId for mr-42 preserved both links
  const mrExplicitTargets = snap.relations
    .filter(r => r.fromId === 'mr-42' && r.ruleId === 'explicit-multi' && r.status === 'confirmed')
    .map(r => r.toId)
    .sort();
  assert.deepEqual(mrExplicitTargets, ['req-internal-501', 'req-internal-502']);

  // Lowercase req-501 on commit-99 matched REQ-501
  const commitTargets = snap.relations
    .filter(r => r.fromId === 'commit-99' && r.status === 'confirmed')
    .map(r => r.toId);
  assert.deepEqual(commitTargets, ['req-internal-501']);
});

test('Wave 2 (f): anti-masking — staleness and disconnection never mask verified active failures in risk-episode or verification', () => {
  // 1) Risk episode: stale basis with active failure episode preserves lastKnown & classifies as 'drifted' (never 'unknown' or 'clean')
  const staleProjection = projectRiskView({
    subject: 'A',
    requirementId: 'REQ-050',
    evaluatedAt: '2026-12-29T10:00:00Z',
    revision: 1,
    basis: {
      sourceGeneration: 2,
      accessEpoch: 'epoch-2',
      coverage: 'partial',
      stale: true
    },
    episodes: [
      {
        subject: 'A',
        ruleKey: RISK_RULE_KEY,
        targetId: 'DEP-7',
        episodeKey: 'req050:execution-exception:A:DEP-7:ep1',
        episodeSeq: 1,
        profileId: 'req050-profile-a-initiator',
        profileVersion: 1,
        role: 'initiator',
        trigger: 'immediate',
        sustainedWindowMs: null,
        confirmationRef: 'ref-1',
        status: 'active',
        startedAtMs: Date.parse('2026-12-29T09:50:00Z'),
        startedAt: '2026-12-29T09:50:00Z',
        continuitySinceMs: Date.parse('2026-12-29T09:50:00Z'),
        continuitySince: '2026-12-29T09:50:00Z',
        continuityInterrupted: false,
        lastVerifiedAtMs: null,
        lastVerifiedAt: null,
        truth: 'true',
        truthReason: 'target-failed',
        coverage: 'partial',
        lastEvaluatedAtMs: Date.parse('2026-12-29T10:00:00Z'),
        lastEvaluatedAt: '2026-12-29T10:00:00Z',
        endedAtMs: null,
        endedAt: null,
        endReason: null,
        clearedAt: null,
        revokedAt: null,
        noticeBarred: false,
        eligibility: 'eligible',
        priority: 'attention',
        attentionReason: 'immediate-failure-eligible',
        evidence: [
          {
            seq: 1,
            occurrenceKey: 'run:DEP-7:status:failed:v1',
            runId: 'DEP-7',
            status: 'failed',
            priorStatus: 'running',
            observedAt: '2026-12-29T09:50:00Z',
            delivery: 'live'
          }
        ]
      }
    ],
    dues: [],
    intents: []
  });

  const staleRisk = staleProjection.risks[0];
  assert.deepEqual(
    staleRisk.signal.lastKnown,
    { truth: 'true', evaluatedAt: '2026-12-29T09:50:00Z' },
    'Stale risk projection must preserve lastKnown from failed evidence even if lastVerifiedAt was null'
  );
  assert.equal(hasVerifiedActiveRiskFailure(staleRisk), true);
  assert.equal(classifyRiskEpistemicState(staleRisk, { stale: true }), 'drifted');
  assert.equal(classifyRiskEpistemicState(staleRisk, { inScope: false, stale: true }), 'blind');

  // 2) Verification: disconnected test source with verified test-failed classifies as 'drifted', while disconnected test-passed classifies as 'unknown'
  const verifWithFailure = nextGenVerification({
    observedAt: '2026-12-29T11:00:00Z',
    requirements: [
      {
        id: 'R-1',
        title: 'Req 1',
        lifecycle: 'active',
        coverage: 'complete',
        limitations: [],
        originalPlan: '2026-12-30',
        currentPlan: '2026-12-30',
        scheduleCoverage: 'complete',
        changes: [],
        nextNode: null,
        phases: [
          {
            id: 'PH-1',
            requirementId: 'R-1',
            title: 'Verify',
            kind: 'verification',
            state: 'current',
            tasks: [
              {
                id: 'T-FAIL',
                phaseId: 'PH-1',
                requirementId: 'R-1',
                title: 'Failed Check',
                state: 'done',
                ownerIds: [],
                dependsOn: [],
                relatedDocumentIds: [],
                evidenceIds: [],
                agentActivityIds: []
              },
              {
                id: 'T-PASS-DISC',
                phaseId: 'PH-1',
                requirementId: 'R-1',
                title: 'Passed Then Disconnected',
                state: 'done',
                ownerIds: [],
                dependsOn: [],
                relatedDocumentIds: [],
                evidenceIds: [],
                agentActivityIds: []
              },
              {
                id: 'T-PASS-CLEAN',
                phaseId: 'PH-1',
                requirementId: 'R-1',
                title: 'Passed Connected',
                state: 'done',
                ownerIds: [],
                dependsOn: [],
                relatedDocumentIds: [],
                evidenceIds: [],
                agentActivityIds: []
              }
            ]
          }
        ]
      }
    ],
    edges: [],
    testSources: [
      { source: 'jenkins-a', observedAt: '2026-12-29T10:00:00Z', state: 'disconnected' },
      { source: 'jenkins-b', observedAt: '2026-12-29T11:00:00Z', state: 'current' }
    ],
    events: [
      {
        id: 'ev-fail-1',
        type: 'test-failed',
        at: '2026-12-29T09:50:00Z',
        label: 'Regression failed',
        requirementId: 'R-1',
        phaseId: 'PH-1',
        objectId: 'T-FAIL',
        source: 'jenkins-a',
        environment: 'staging',
        version: 'v1'
      },
      {
        id: 'ev-pass-disc',
        type: 'test-passed',
        at: '2026-12-29T09:55:00Z',
        label: 'Smoke passed',
        requirementId: 'R-1',
        phaseId: 'PH-1',
        objectId: 'T-PASS-DISC',
        source: 'jenkins-a',
        environment: 'staging',
        version: 'v1'
      },
      {
        id: 'ev-pass-clean',
        type: 'test-passed',
        at: '2026-12-29T10:55:00Z',
        label: 'Smoke passed',
        requirementId: 'R-1',
        phaseId: 'PH-1',
        objectId: 'T-PASS-CLEAN',
        source: 'jenkins-b',
        environment: 'staging',
        version: 'v1'
      }
    ]
  });

  const failedCheck = verifWithFailure.checks.find(c => c.taskId === 'T-FAIL');
  const passDiscCheck = verifWithFailure.checks.find(c => c.taskId === 'T-PASS-DISC');
  const passCleanCheck = verifWithFailure.checks.find(c => c.taskId === 'T-PASS-CLEAN');

  assert.equal(hasKnownUnresolvedTestFailure(failedCheck), true);
  assert.equal(classifyVerificationEpistemicState(failedCheck), 'drifted');
  assert.equal(classifyVerificationEpistemicState(failedCheck, { stale: true }), 'drifted');
  assert.equal(classifyVerificationEpistemicState(failedCheck, { inScope: false }), 'blind');

  assert.equal(hasKnownUnresolvedTestFailure(passDiscCheck), false);
  assert.equal(classifyVerificationEpistemicState(passDiscCheck), 'unknown');

  assert.equal(hasKnownUnresolvedTestFailure(passCleanCheck), false);
  assert.equal(classifyVerificationEpistemicState(passCleanCheck), 'clean');
  assert.equal(classifyVerificationEpistemicState(passCleanCheck, { stale: true }), 'unknown');
});

test('Wave 2 (g) P1 #1 / T3-10: undated requirements persist 0 schedule_history rows in SQLite and never trigger fake reschedules when later dated', async () => {
  const dir = makeTempDir();
  const businessDbPath = join(dir, 'business.sqlite');
  const credentialDbPath = join(dir, 'creds.sqlite');

  let nowMs = Date.parse('2026-12-29T10:00:00Z');
  const clock = () => nowMs;
  const nowIso = () => new Date(nowMs).toISOString().replace('.000Z', 'Z');

  const pluginState = {
    failNext: false,
    items: [
      { id: 'REQ-UNDATED', title: 'Undated Requirement', revision: '1' }
    ]
  };
  const plugin = makeMockPortalPlugin(() => pluginState);
  const foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [plugin],
    transport: async () => ({ ok: true, value: {} }),
    clock,
    nowIso
  });

  let db;
  try {
    const grant = foundation.grant('alice');
    const bound = foundation.bindTopologyInstance(PORTAL_TOPOLOGY, 'requirements.read');
    assert.equal(bound.ok, true);
    const ac = new AbortController();

    // Sync Day 1: undated requirement -> 0 schedule_history rows persisted
    const r1 = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bound.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-undated-1',
      scopeKey: 'default',
      signal: ac.signal
    });
    assert.equal(r1.ok, true);

    const hist1 = foundation.listScheduleHistory('alice', grant.accessEpoch, grant.generation);
    assert.deepEqual(hist1, { ok: true, value: [] }, 'Undated requirement must persist 0 schedule_history rows');

    db = new DatabaseSync(businessDbPath);
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM schedule_history').get();
    assert.equal(Number(countRow.cnt), 0, 'SQLite schedule_history table must have 0 rows for undated requirement');

    // Sync Day 2: requirement receives its FIRST real plannedDate -> 0 fake reschedules!
    nowMs = Date.parse('2026-12-30T10:00:00Z');
    pluginState.items = [
      { id: 'REQ-UNDATED', title: 'Undated Requirement', plannedDate: '2027-01-15', revision: '2' }
    ];
    const r2 = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bound.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-dated-first',
      scopeKey: 'default',
      signal: ac.signal
    });
    assert.equal(r2.ok, true);

    const hist2 = foundation.listScheduleHistory('alice', grant.accessEpoch, grant.generation);
    assert.equal(hist2.ok, true);
    assert.equal(hist2.value.length, 1);
    assert.equal(hist2.value[0].originalPlan, '2027-01-15');
    assert.equal(hist2.value[0].currentPlan, '2027-01-15');
    assert.deepEqual(JSON.parse(hist2.value[0].changesJson), [], 'First real plannedDate must not create a fake today -> plannedDate reschedule');

    // Sync Day 3: genuine reschedule 2027-01-15 -> 2027-01-20 is recorded accurately
    nowMs = Date.parse('2026-12-31T10:00:00Z');
    pluginState.items = [
      { id: 'REQ-UNDATED', title: 'Undated Requirement', plannedDate: '2027-01-20', revision: '3' }
    ];
    const r3 = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bound.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-reschedule-real',
      scopeKey: 'default',
      signal: ac.signal
    });
    assert.equal(r3.ok, true);

    const hist3 = foundation.listScheduleHistory('alice', grant.accessEpoch, grant.generation);
    assert.equal(hist3.ok, true);
    assert.equal(hist3.value[0].originalPlan, '2027-01-15');
    assert.equal(hist3.value[0].currentPlan, '2027-01-20');
    const changes = JSON.parse(hist3.value[0].changesJson);
    assert.equal(changes.length, 1);
    assert.equal(changes[0].prior, '2027-01-15');
    assert.equal(changes[0].next, '2027-01-20');
  } finally {
    db?.close();
    foundation.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});
