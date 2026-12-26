import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  computeManifestDigest,
  createUnifiedBusinessContext,
  openPersistentAdapterFoundation
} from '../../packages/worknerve/src/index.ts';

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function createSyntheticMultiUserPlugin() {
  return {
    manifest: {
      pluginId: 'enterprise.multiuser-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token', 'browser-session'],
      operations: [
        { key: 'portal.reqs.read', method: 'GET', readOnly: true, description: 'Read requirements' },
        { key: 'portal.code.read', method: 'GET', readOnly: true, description: 'Read commits' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'mu/1',
          operationKeys: ['portal.reqs.read']
        },
        {
          key: 'code.read',
          streamKey: 'code',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'mu/1',
          operationKeys: ['portal.code.read']
        }
      ],
      mapperVersion: 'mu-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok', serverVersion: 'mu-1.0' } };
      },
      async readPage(ctx, req, port) {
        const op = req.capabilityKey === 'code.read' ? 'portal.code.read' : 'portal.reqs.read';
        const res = await port.read(op, { mode: req.mode, cursor: req.checkpoint ?? null }, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            observations: (res.value.items ?? []).map(item => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: item._kind === 'commit' ? 'gitlab.commit' : 'requirement',
                externalId: item.id,
                ...(item.revision ? { revision: item.revision } : {})
              },
              record: item
            })),
            candidateCheckpoint: res.value.checkpoint ?? 'cp-1',
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const codeActivities = [];
        for (const obs of input.observations) {
          const r = obs.record;
          if (r._kind === 'commit') {
            codeActivities.push({
              kind: 'code.commit',
              id: r.id,
              repository: r.repository ?? 'acme/core',
              branch: r.branch ?? 'main',
              commitSha: r.commitSha ?? r.id,
              title: r.title,
              mergedAt: r.mergedAt ?? '2026-12-26T06:00:00Z',
              authorRef: r.authorRef,
              source: obs.source,
              evidenceRefs: [`ev-${r.id}`],
              groupKey: 'code'
            });
          } else {
            requirements.push({
              kind: 'work.requirement',
              id: r.id,
              displayId: r.displayId,
              title: r.title,
              state: r.state ?? { completion: 'not-complete', phase: 'in-progress' },
              plannedDate: r.plannedDate ?? '2026-12-30',
              ownerRef: r.ownerRef,
              source: obs.source,
              evidenceRefs: [`ev-${r.id}`],
              groupKey: 'reqs'
            });
          }
        }
        return { requirements, codeActivities };
      }
    }
  };
}

function makeEnterpriseManifest(version = '1.0.0') {
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.multiuser',
    packageVersion: version,
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [{ pluginId: 'enterprise.multiuser-portal', pluginVersion: '1.0.0' }],
    topology: [
      {
        instanceId: 'portal-main',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.multiuser-portal',
        pluginVersion: '1.0.0',
        label: 'Acme 需求门户',
        authMode: 'token',
        allowedHosts: ['portal.acme.internal'],
        allowedOperations: ['portal.reqs.read', 'portal.code.read'],
        scopeConfig: { baseUrl: 'https://portal.acme.internal' }
      },
      {
        instanceId: 'sso-portal',
        sourceInstanceId: 'sso-portal',
        pluginId: 'enterprise.multiuser-portal',
        pluginVersion: '1.0.0',
        label: 'Acme SSO 门户',
        authMode: 'browser-session',
        allowedHosts: ['sso.acme.internal'],
        allowedOperations: ['portal.reqs.read'],
        scopeConfig: { baseUrl: 'https://sso.acme.internal' }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [
      {
        authorityId: 'auth-reqs',
        version: '1',
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        authoritativeFields: ['title', 'state', 'plannedDate'],
        groupKey: 'reqs',
        evidenceRefs: ['fr08-test']
      }
    ],
    consumptionHints: [],
    layers: [],
    fixtures: [],
    evidenceRefs: ['fr08-test']
  };
}

async function installManifest(foundation, manifest) {
  const digest = await computeManifestDigest(manifest);
  const res = await foundation.installAssetPackage(manifest, {
    approvedDigest: digest,
    approvedBy: 'maintainer-zhou',
    approvedAt: '2026-12-26T07:00:00Z'
  });
  assert.equal(res.ok, true, `Failed to install enterprise manifest: ${JSON.stringify(res)}`);
  return digest;
}

// ============================================================================
// Test 1: Strict Two-Subject Isolation (FR-08)
// ============================================================================

test('FR-08 Test 1: Strict Two-Subject Isolation (alice vs bob share SQLite DB; creds, entities, personal layers, viewer identities isolated; revoking alice never affects bob)', async t => {
  const root = makeTempDir('wn-fr08-t1-isolation-');
  const businessDbPath = join(root, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(root, 'personal-credentials.sqlite');

  const seenAuthTokens = [];
  const transport = async (req, cred) => {
    const tok = cred?.mode === 'token' ? cred.secret : '';
    seenAuthTokens.push({ source: req.sourceInstanceId, op: req.operationKey, tok });
    if (tok === 'tok-alice-only') {
      return {
        ok: true,
        value: {
          checkpoint: 'cp-alice-1',
          items: [
            { _kind: 'req', id: 'req-alice-1', displayId: 'REQ-A1', title: 'Alice 专属清算需求', ownerRef: 'Alice Chen' }
          ]
        }
      };
    }
    if (tok === 'tok-bob-only') {
      return {
        ok: true,
        value: {
          checkpoint: 'cp-bob-1',
          items: [
            { _kind: 'req', id: 'req-bob-1', displayId: 'REQ-B1', title: 'Bob 专属风控需求', ownerRef: 'Bob Wu' }
          ]
        }
      };
    }
    return { ok: false, error: { code: 'unauthenticated', message: 'Missing subject token' } };
  };

  let foundation;
  t.after(() => {
    try { foundation?.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  });

  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [createSyntheticMultiUserPlugin()],
    transport,
    nowIso: () => '2026-12-26T08:00:00Z'
  });
  const businessContext = createUnifiedBusinessContext(foundation, { nowIso: () => '2026-12-26T08:00:00Z' });
  const manifest = makeEnterpriseManifest();
  await installManifest(foundation, manifest);

  const reqBinding = foundation.bindTopologyInstance(manifest.topology[0], 'requirements.read');
  assert.equal(reqBinding.ok, true);

  const aliceGrant = foundation.grant('alice');
  const bobGrant = foundation.grant('bob');

  // Separate credentials
  foundation.setCredential('alice', 'portal-main', { mode: 'token', secret: 'tok-alice-only' });
  foundation.setCredential('bob', 'portal-main', { mode: 'token', secret: 'tok-bob-only' });

  // Sync separate entities
  const ac = new AbortController();
  const aliceSync = await foundation.syncInstancePage({
    subject: 'alice',
    accessEpoch: aliceGrant.accessEpoch,
    generation: aliceGrant.generation,
    binding: reqBinding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline' },
    runId: 'run-alice-1',
    scopeKey: 'default',
    signal: ac.signal
  });
  assert.equal(aliceSync.ok, true);

  const bobSync = await foundation.syncInstancePage({
    subject: 'bob',
    accessEpoch: bobGrant.accessEpoch,
    generation: bobGrant.generation,
    binding: reqBinding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline' },
    runId: 'run-bob-1',
    scopeKey: 'default',
    signal: ac.signal
  });
  assert.equal(bobSync.ok, true);

  // Separate personal custom layers
  assert.equal(
    foundation.upsertPersonalLayer('alice', aliceGrant.accessEpoch, aliceGrant.generation, {
      layerId: 'alice-only-layer',
      version: '1',
      title: 'Alice 图层',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 80,
      groupKey: 'personal-layer',
      filter: { entityKinds: ['work.requirement'] }
    }).ok,
    true
  );
  assert.equal(
    foundation.upsertPersonalLayer('bob', bobGrant.accessEpoch, bobGrant.generation, {
      layerId: 'bob-only-layer',
      version: '1',
      title: 'Bob 图层',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 80,
      groupKey: 'personal-layer',
      filter: { entityKinds: ['work.requirement'] }
    }).ok,
    true
  );

  // Separate viewer identities
  foundation.setSubjectViewerIdentity('alice', 'p-alice-chen', 'Alice Chen');
  foundation.setSubjectViewerIdentity('bob', 'p-bob-wu', 'Bob Wu');

  // Verify strict read isolation before revocation
  const aliceGraph = foundation.querySubjectGraph('alice', aliceGrant.accessEpoch, aliceGrant.generation);
  const bobGraph = foundation.querySubjectGraph('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.deepEqual(aliceGraph.value.requirements.map(r => r.id), ['req-alice-1']);
  assert.deepEqual(bobGraph.value.requirements.map(r => r.id), ['req-bob-1']);

  assert.deepEqual(
    foundation.listPersonalLayers('alice', aliceGrant.accessEpoch, aliceGrant.generation).value.map(l => l.layerId),
    ['alice-only-layer']
  );
  assert.deepEqual(
    foundation.listPersonalLayers('bob', bobGrant.accessEpoch, bobGrant.generation).value.map(l => l.layerId),
    ['bob-only-layer']
  );
  assert.equal(foundation.getSubjectViewerIdentity('alice')?.personId, 'p-alice-chen');
  assert.equal(foundation.getSubjectViewerIdentity('bob')?.personId, 'p-bob-wu');

  // Revoke alice -> alice data/creds/layers/identity purged; bob is 100% unaffected!
  foundation.revokeSubject('alice');
  assert.equal(foundation.querySubjectGraph('alice', aliceGrant.accessEpoch, aliceGrant.generation).ok, false);
  assert.deepEqual(foundation.listCredentialStatus('alice'), {});
  assert.equal(foundation.getSubjectViewerIdentity('alice'), undefined);

  // Bob retains all credentials, entities, layers, and viewer identity
  assert.equal(foundation.listCredentialStatus('bob')['portal-main']?.valid, true);
  assert.deepEqual(
    foundation.querySubjectGraph('bob', bobGrant.accessEpoch, bobGrant.generation).value.requirements.map(r => r.id),
    ['req-bob-1']
  );
  assert.deepEqual(
    foundation.listPersonalLayers('bob', bobGrant.accessEpoch, bobGrant.generation).value.map(l => l.layerId),
    ['bob-only-layer']
  );
  assert.equal(foundation.getSubjectViewerIdentity('bob')?.personId, 'p-bob-wu');
  const bobWs = businessContext.queryWorkspace('bob', bobGrant.accessEpoch, bobGrant.generation);
  assert.equal(bobWs.ok, true);
  assert.equal(bobWs.value.snapshot.requirements.length, 1);

  // Re-granting alice gives an empty slate with ZERO bob items
  const aliceRegrant = foundation.grant('alice');
  const aliceAfter = foundation.querySubjectGraph('alice', aliceRegrant.accessEpoch, aliceRegrant.generation);
  assert.equal(aliceAfter.ok, true);
  assert.equal(aliceAfter.value.requirements.length, 0);
  assert.equal(foundation.listPersonalLayers('alice', aliceRegrant.accessEpoch, aliceRegrant.generation).value.length, 0);
});

// ============================================================================
// Test 2: First-Sync Silent Baseline & Post-Baseline Delta Unread (FR-01)
// ============================================================================

test('FR-01 Test 2: First-Sync Silent Baseline yields unreadCount === 0, post-baseline incremental delta yields unreadCount > 0, and recordSeenReceipt zeroes & persists across reopen', async t => {
  const root = makeTempDir('wn-fr01-t2-baseline-');
  const businessDbPath = join(root, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(root, 'personal-credentials.sqlite');

  let syncPhase = 'baseline';
  const transport = async req => {
    if (req.operationKey === 'portal.reqs.read') {
      return {
        ok: true,
        value: {
          checkpoint: syncPhase === 'baseline' ? 'cp-req-1' : 'cp-req-2',
          items: [
            { _kind: 'req', id: 'req-base-1', displayId: 'REQ-100', title: '初始基线需求', ownerRef: 'Alice', plannedDate: '2026-12-30' }
          ]
        }
      };
    }
    if (req.operationKey === 'portal.code.read') {
      if (syncPhase === 'baseline') {
        return {
          ok: true,
          value: {
            checkpoint: 'cp-code-1',
            items: [
              {
                _kind: 'commit',
                id: 'commit-base-1',
                commitSha: 'sha-base-1',
                title: 'feat(REQ-100): initial baseline commit',
                mergedAt: '2026-12-20T09:00:00Z',
                authorRef: 'Alice'
              }
            ]
          }
        };
      }
      return {
        ok: true,
        value: {
          checkpoint: 'cp-code-2',
          items: [
            {
              _kind: 'commit',
              id: 'commit-delta-2',
              commitSha: 'sha-delta-2',
              title: 'fix(REQ-100): post-baseline live delta commit',
              mergedAt: '2026-12-26T08:10:00Z',
              authorRef: 'Bob'
            }
          ]
        }
      };
    }
    return { ok: true, value: { items: [] } };
  };

  let f1;
  let f2;
  t.after(() => {
    try { f1?.close(); } catch {}
    try { f2?.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  });

  const plugin = createSyntheticMultiUserPlugin();
  f1 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [plugin],
    transport,
    nowIso: () => '2026-12-26T08:00:00Z'
  });
  const ubc1 = createUnifiedBusinessContext(f1, { nowIso: () => '2026-12-26T08:00:00Z' });
  const manifest = makeEnterpriseManifest();
  await installManifest(f1, manifest);

  const reqBinding = f1.bindTopologyInstance(manifest.topology[0], 'requirements.read');
  const codeBinding = f1.bindTopologyInstance(manifest.topology[0], 'code.read');
  assert.equal(reqBinding.ok, true);
  assert.equal(codeBinding.ok, true);

  const grant = f1.grant('alice');
  f1.setCredential('alice', 'portal-main', { mode: 'token', secret: 'tok-alice-base' });
  const ac = new AbortController();

  // 1) Initial baseline sync
  assert.equal(
    (await f1.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: reqBinding.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline' },
      runId: 'run-base-req',
      scopeKey: 'default',
      signal: ac.signal
    })).ok,
    true
  );
  assert.equal(
    (await f1.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: codeBinding.value,
      request: { capabilityKey: 'code.read', mode: 'baseline' },
      runId: 'run-base-code',
      scopeKey: 'default',
      signal: ac.signal
    })).ok,
    true
  );

  const wsBase = ubc1.queryWorkspace('alice', grant.accessEpoch, grant.generation);
  assert.equal(wsBase.ok, true);
  assert.equal(wsBase.value.snapshot.requirements.length, 1);
  assert.ok(wsBase.value.snapshot.events.length >= 1, 'baseline events must be present in snapshot');
  assert.equal(wsBase.value.unreadCount, 0, 'First-Sync Silent Baseline must produce unreadCount === 0');

  // 2) Post-baseline incremental delta sync produces unreadCount > 0
  syncPhase = 'incremental';
  assert.equal(
    (await f1.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: codeBinding.value,
      request: { capabilityKey: 'code.read', mode: 'incremental', checkpoint: 'cp-code-1' },
      runId: 'run-inc-code',
      scopeKey: 'default',
      signal: ac.signal
    })).ok,
    true
  );

  const wsDelta = ubc1.queryWorkspace('alice', grant.accessEpoch, grant.generation);
  assert.equal(wsDelta.ok, true);
  assert.ok((wsDelta.value.unreadCount ?? 0) > 0, `Expected unreadCount > 0 after post-baseline delta, got ${wsDelta.value.unreadCount}`);
  assert.ok(Array.isArray(wsDelta.value.unread) && wsDelta.value.unread.length === wsDelta.value.unreadCount);

  // 3) recordSeenReceipt zeroes unreadCount
  const recordedKeys = [];
  for (const notice of wsDelta.value.unread) {
    const rec = f1.recordSeenReceipt('alice', grant.accessEpoch, grant.generation, notice.receipt);
    assert.equal(rec.ok, true);
    recordedKeys.push(notice.receipt);
  }

  const wsSeen = ubc1.queryWorkspace('alice', grant.accessEpoch, grant.generation);
  assert.equal(wsSeen.ok, true);
  assert.equal(wsSeen.value.unreadCount, 0, 'recordSeenReceipt must zero unreadCount');

  // 4) Close & reopen SQLite -> seen receipts and unreadCount === 0 persist!
  f1.close();
  f1 = undefined;

  f2 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [plugin],
    transport,
    nowIso: () => '2026-12-26T08:15:00Z'
  });
  const ubc2 = createUnifiedBusinessContext(f2, { nowIso: () => '2026-12-26T08:15:00Z' });
  const restoredGrant = f2.getGrant('alice');
  assert.ok(restoredGrant?.active);

  const wsReopened = ubc2.queryWorkspace('alice', restoredGrant.accessEpoch, restoredGrant.generation);
  assert.equal(wsReopened.ok, true);
  assert.equal(wsReopened.value.unreadCount, 0, 'Zero unreadCount must persist across SQLite close & reopen');

  const receiptsAfterReopen = f2.listSeenReceipts('alice', restoredGrant.accessEpoch, restoredGrant.generation);
  assert.equal(receiptsAfterReopen.ok, true);
  for (const key of recordedKeys) {
    assert.ok(
      receiptsAfterReopen.value.some(r => r.targetKey === key),
      `Expected persisted seen receipt ${key} after reopen`
    );
  }
});

// ============================================================================
// Test 3: Immediate Revocation & Epoch Fencing (FR-08)
// ============================================================================

test('FR-08 Test 3: Immediate Revocation & Epoch Fencing blocks stale accessEpoch queries/writes and cancels in-flight sync before DB commit', async t => {
  const root = makeTempDir('wn-fr08-t3-fence-');
  const businessDbPath = join(root, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(root, 'personal-credentials.sqlite');

  let releaseInFlight;
  let inFlightStartedResolve;
  const inFlightStarted = new Promise(r => { inFlightStartedResolve = r; });
  let pauseNextRead = false;

  const transport = async () => {
    if (pauseNextRead) {
      pauseNextRead = false;
      inFlightStartedResolve();
      await new Promise(r => { releaseInFlight = r; });
      return {
        ok: true,
        value: {
          checkpoint: 'cp-stale-inflight',
          items: [
            { _kind: 'req', id: 'req-stale-inflight', displayId: 'REQ-STALE', title: 'Should Never Commit After Revoke' }
          ]
        }
      };
    }
    return {
      ok: true,
      value: {
        checkpoint: 'cp-init',
        items: [{ _kind: 'req', id: 'req-init-1', displayId: 'REQ-INIT-1', title: 'Initial Item' }]
      }
    };
  };

  let foundation;
  t.after(() => {
    try { foundation?.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  });

  foundation = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [createSyntheticMultiUserPlugin()],
    transport,
    nowIso: () => '2026-12-26T08:00:00Z'
  });
  const manifest = makeEnterpriseManifest();
  await installManifest(foundation, manifest);
  const reqBinding = foundation.bindTopologyInstance(manifest.topology[0], 'requirements.read');
  assert.equal(reqBinding.ok, true);

  const oldGrant = foundation.grant('alice');
  foundation.setCredential('alice', 'portal-main', { mode: 'token', secret: 'tok-alice-fence' });

  // Seed initial entity
  const ac1 = new AbortController();
  assert.equal(
    (await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: oldGrant.accessEpoch,
      generation: oldGrant.generation,
      binding: reqBinding.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline' },
      runId: 'run-init',
      scopeKey: 'default',
      signal: ac1.signal
    })).ok,
    true
  );

  // Start an in-flight sync under oldGrant, revoke mid-flight, then release transport!
  pauseNextRead = true;
  const ac2 = new AbortController();
  const inFlightPromise = foundation.syncInstancePage({
    subject: 'alice',
    accessEpoch: oldGrant.accessEpoch,
    generation: oldGrant.generation,
    binding: reqBinding.value,
    request: { capabilityKey: 'requirements.read', mode: 'incremental' },
    runId: 'run-inflight-revoked',
    scopeKey: 'default',
    signal: ac2.signal
  });
  await inFlightStarted;
  foundation.revokeSubject('alice');
  releaseInFlight();

  const inFlightRes = await inFlightPromise;
  assert.equal(inFlightRes.ok, false, 'in-flight sync must fail closed when subject is revoked mid-flight');
  assert.ok(['revoked', 'cancelled'].includes(inFlightRes.error.code), `unexpected code: ${inFlightRes.error.code}`);

  // All reads & writes using oldGrant fail closed with code 'revoked'
  assert.equal(foundation.querySubjectGraph('alice', oldGrant.accessEpoch, oldGrant.generation).error?.code, 'revoked');
  assert.equal(foundation.querySubjectAssets('alice', oldGrant.accessEpoch, oldGrant.generation).error?.code, 'revoked');
  assert.equal(foundation.listPersonalLayers('alice', oldGrant.accessEpoch, oldGrant.generation).error?.code, 'revoked');
  assert.equal(
    foundation.upsertPersonalLayer('alice', oldGrant.accessEpoch, oldGrant.generation, {
      layerId: 'stale-layer',
      version: '1',
      title: 'Stale Layer',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 80,
      groupKey: 'personal-layer',
      filter: { entityKinds: ['work.requirement'] }
    }).error?.code,
    'revoked'
  );
  assert.equal(
    foundation.recordSeenReceipt('alice', oldGrant.accessEpoch, oldGrant.generation, 'req-init-1').error?.code,
    'revoked'
  );
  assert.equal(
    (await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: oldGrant.accessEpoch,
      generation: oldGrant.generation,
      binding: reqBinding.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline' },
      runId: 'run-after-revoke',
      scopeKey: 'default',
      signal: new AbortController().signal
    })).error?.code,
    'revoked'
  );

  // Even after re-granting alice (higher epoch), oldGrant STILL fails closed on reads & writes!
  const newGrant = foundation.grant('alice');
  assert.notEqual(newGrant.accessEpoch, oldGrant.accessEpoch);
  assert.equal(foundation.querySubjectGraph('alice', oldGrant.accessEpoch, oldGrant.generation).error?.code, 'revoked');
  assert.equal(
    foundation.upsertPersonalLayer('alice', oldGrant.accessEpoch, oldGrant.generation, {
      layerId: 'old-epoch-layer',
      version: '1',
      title: 'Old Epoch Layer',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 80,
      groupKey: 'personal-layer',
      filter: { entityKinds: ['work.requirement'] }
    }).error?.code,
    'revoked'
  );

  // Verify SQLite has ZERO stale entities or layers written under oldGrant
  const inspectDb = new DatabaseSync(businessDbPath, { readOnly: true });
  try {
    assert.equal(Number(inspectDb.prepare('SELECT COUNT(*) AS c FROM synced_entities WHERE subject = ?').get('alice').c), 0);
    assert.equal(Number(inspectDb.prepare('SELECT COUNT(*) AS c FROM personal_custom_layers WHERE subject = ?').get('alice').c), 0);
  } finally {
    inspectDb.close();
  }
});

// ============================================================================
// Test 4: Cold Restart Durability (FR-11)
// ============================================================================

test('FR-11 Test 4: Cold Restart Durability restores installed Adapter, credentials, viewer identity, personal layers, seen receipts, and workshop_workspaces 100% intact', async t => {
  const root = makeTempDir('wn-fr11-t4-durability-');
  const businessDbPath = join(root, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(root, 'personal-credentials.sqlite');
  const trustedRepoDir = join(root, 'acme-adapter-repo');
  mkdirSync(trustedRepoDir, { recursive: true });

  const transport = async () => ({
    ok: true,
    value: {
      checkpoint: 'cp-durable-1',
      items: [
        { _kind: 'req', id: 'req-dur-1', displayId: 'REQ-901', title: '冷重启持久化验证需求', ownerRef: 'Alice Chen', plannedDate: '2026-12-30' }
      ]
    }
  });

  let f1;
  let f2;
  t.after(() => {
    try { f1?.close(); } catch {}
    try { f2?.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  });

  const plugin = createSyntheticMultiUserPlugin();
  const manifest = makeEnterpriseManifest('1.2.3');

  // Session 1: populate ALL durable Phase-1 state
  f1 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [plugin],
    transport,
    nowIso: () => '2026-12-26T08:00:00Z'
  });
  const expectedDigest = await installManifest(f1, manifest);
  const reqBinding = f1.bindTopologyInstance(manifest.topology[0], 'requirements.read');
  assert.equal(reqBinding.ok, true);

  const grant1 = f1.grant('alice');
  f1.setCredential('alice', 'portal-main', { mode: 'token', secret: 'tok-durable-alice' });
  f1.setCredential('alice', 'sso-portal', {
    mode: 'browser-session',
    cookieHeader: 'SID=durable-sso-cookie',
    expiresAt: '2099-01-01T00:00:00Z'
  });

  assert.equal(
    (await f1.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant1.accessEpoch,
      generation: grant1.generation,
      binding: reqBinding.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline' },
      runId: 'run-dur-1',
      scopeKey: 'default',
      signal: new AbortController().signal
    })).ok,
    true
  );

  f1.setSubjectViewerIdentity('alice', 'p-alice-chen', 'Alice Chen');
  assert.equal(
    f1.upsertPersonalLayer('alice', grant1.accessEpoch, grant1.generation, {
      layerId: 'durable-personal-layer',
      version: '1',
      title: '持久化个人图层',
      description: '筛选条件：需求',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 80,
      groupKey: 'personal-layer',
      filter: { entityKinds: ['work.requirement'] }
    }).ok,
    true
  );
  assert.equal(
    f1.recordSeenReceipt('alice', grant1.accessEpoch, grant1.generation, 'req-dur-1@1', 1).ok,
    true
  );
  f1.bindWorkshopWorkspace({
    workspacePath: trustedRepoDir,
    label: 'Acme Durable Repo',
    mode: 'bound-repo'
  });

  // Cold shutdown
  f1.close();
  f1 = undefined;

  // Session 2: reopen on the exact same SQLite files
  f2 = await openPersistentAdapterFoundation({
    businessDbPath,
    credentialDbPath,
    plugins: [plugin],
    transport,
    nowIso: () => '2026-12-26T09:00:00Z'
  });

  // 1) Installed Enterprise Adapter
  const installedPkgs = f2.listInstalledPackages();
  assert.equal(installedPkgs.length, 1);
  assert.equal(installedPkgs[0].packageId, 'enterprise.acme.multiuser');
  assert.equal(installedPkgs[0].packageVersion, '1.2.3');
  assert.equal(installedPkgs[0].digest, expectedDigest);
  assert.equal(f2.assets.getEnterprisePackage()?.digest, expectedDigest);

  // 2) Subject grant
  const grant2 = f2.getGrant('alice');
  assert.ok(grant2?.active);
  assert.equal(grant2.accessEpoch, grant1.accessEpoch);
  assert.equal(grant2.generation, grant1.generation);

  // 3) Credentials (Auth-A token + Auth-B browser-session)
  const creds = f2.listCredentialStatus('alice');
  assert.equal(creds['portal-main']?.mode, 'token');
  assert.equal(creds['portal-main']?.valid, true);
  assert.equal(creds['sso-portal']?.mode, 'browser-session');
  assert.equal(creds['sso-portal']?.valid, true);
  assert.equal(creds['sso-portal']?.expiresAt, '2099-01-01T00:00:00Z');

  // 4) Synced entities & checkpoint
  const graph2 = f2.querySubjectGraph('alice', grant2.accessEpoch, grant2.generation);
  assert.equal(graph2.ok, true);
  assert.deepEqual(graph2.value.requirements.map(r => r.id), ['req-dur-1']);
  assert.equal(f2.getCheckpoint('alice', 'portal-main', 'requirements.read', 'default')?.cursor, 'cp-durable-1');

  // 5) Viewer identity
  const viewerId2 = f2.getSubjectViewerIdentity('alice');
  assert.equal(viewerId2?.personId, 'p-alice-chen');
  assert.equal(viewerId2?.displayName, 'Alice Chen');

  // 6) Personal custom layers
  const layers2 = f2.listPersonalLayers('alice', grant2.accessEpoch, grant2.generation);
  assert.equal(layers2.ok, true);
  assert.equal(layers2.value.length, 1);
  assert.equal(layers2.value[0].layerId, 'durable-personal-layer');
  assert.equal(layers2.value[0].title, '持久化个人图层');

  // 7) Seen receipts
  const seen2 = f2.listSeenReceipts('alice', grant2.accessEpoch, grant2.generation);
  assert.equal(seen2.ok, true);
  assert.equal(seen2.value.length, 1);
  assert.equal(seen2.value[0].targetKey, 'req-dur-1@1');
  assert.equal(seen2.value[0].seenRevision, 1);

  // 8) workshop_workspaces allowlist
  const workshops2 = f2.listWorkshopWorkspaces();
  assert.equal(workshops2.length, 1);
  assert.equal(workshops2[0].label, 'Acme Durable Repo');
  assert.equal(workshops2[0].mode, 'bound-repo');
  assert.equal(f2.isTrustedWorkshopWorkspace(trustedRepoDir), true);
});
