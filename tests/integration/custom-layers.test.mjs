import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ADAPTER_SDK_VERSION,
  validateAssetPackageManifest,
  validateCustomLayerSpec
} from '../../packages/contracts/src/adapter-sdk.ts';
import {
  assembleEnterpriseSubstrate,
  computeManifestDigest,
  createConfluencePlugin,
  createGitLabPlugin,
  openPersistentAdapterFoundation,
  planWorkshopUpdate
} from '../../packages/worknerve/src/index.ts';

test('Workshop custom layers: enterprise presets + personal SQLite overrides, standard-refresh triage, zero-secret validation, restart & revocation purge', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wn-custom-layers-'));
  const bizDb = join(dir, 'biz.sqlite');
  const credDb = join(dir, 'cred.sqlite');

  try {
    // 1) Zero-secret & conflicting-filter validation
    assert.equal(
      validateCustomLayerSpec({
        layerId: 'layer.bad',
        version: '1',
        title: 'Bad',
        presentation: 'side-feed',
        defaultVisible: true,
        order: 1,
        groupKey: 'custom-layers',
        filter: { standaloneOnly: true, linkedOnly: true }
      }).ok,
      false
    );
    assert.equal(
      validateCustomLayerSpec({
        layerId: 'layer.secret',
        version: '1',
        title: 'glpat-abcdefghijklmnop',
        presentation: 'side-feed',
        defaultVisible: true,
        order: 1,
        groupKey: 'custom-layers',
        filter: {}
      }).ok,
      false
    );

    const baseInput = {
      packageId: 'enterprise.layers.demo',
      packageVersion: '1.0.0',
      topology: [
        {
          instanceId: 'inst-conf',
          sourceInstanceId: 'corp-conf',
          pluginId: 'public.confluence',
          pluginVersion: '1.0.0',
          label: 'Confluence',
          authMode: 'public',
          allowedHosts: ['cwiki.local'],
          allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
          scopeConfig: { limit: 5 }
        }
      ],
      semantics: [],
      correlationRules: [],
      identityRules: [],
      standards: [],
      authorities: [],
      consumptionHints: [],
      layers: [
        {
          layerId: 'layer.docs',
          version: '1',
          title: '企业架构文档层',
          presentation: 'side-feed',
          defaultVisible: true,
          order: 10,
          groupKey: 'custom-layers',
          filter: { entityKinds: ['work.requirement'], resourceTypes: ['confluence.page'] }
        }
      ],
      fixtures: [],
      evidenceRefs: ['layer-test']
    };

    const v1 = await assembleEnterpriseSubstrate(baseInput);
    assert.equal(v1.ok, true);
    assert.equal(validateAssetPackageManifest(v1.value.manifest).ok, true);

    // 2) Adding/modifying ONLY layers[] classifies as standard-refresh (no KnowledgeGuard!)
    const v2 = await assembleEnterpriseSubstrate({
      ...baseInput,
      packageVersion: '1.1.0',
      layers: [
        ...baseInput.layers,
        {
          layerId: 'layer.pay-only',
          version: '1',
          title: '支付专题文档',
          presentation: 'timeline-track',
          defaultVisible: false,
          order: 20,
          groupKey: 'custom-layers',
          filter: { entityKinds: ['work.requirement'], titleContains: '支付' }
        }
      ]
    });
    assert.equal(v2.ok, true);
    const plan = planWorkshopUpdate(v1.value.manifest, v2.value.manifest);
    assert.equal(plan.updateType, 'standard-refresh');
    assert.equal(plan.requiresKnowledgeGuard, false);
    assert.equal(plan.refreshRegistryOnly, true);

    const transport = async req => {
      if (req.operationKey === 'confluence.content.list') {
        return {
          ok: true,
          value: {
            data: {
              results: [
                {
                  id: '101',
                  type: 'page',
                  status: 'current',
                  title: '支付对账架构设计',
                  space: { key: 'PAY' },
                  version: { number: 1, when: '2026-12-20T00:00:00Z' }
                },
                {
                  id: '102',
                  type: 'page',
                  status: 'current',
                  title: '研发值班手册',
                  space: { key: 'OPS' },
                  version: { number: 1, when: '2026-12-21T00:00:00Z' }
                }
              ],
              _links: {}
            }
          }
        };
      }
      return { ok: true, value: { data: { results: [] } } };
    };

    // 3) Install, sync, add personal custom layer, verify projection
    const f1 = await openPersistentAdapterFoundation({
      businessDbPath: bizDb,
      credentialDbPath: credDb,
      plugins: [createConfluencePlugin(), createGitLabPlugin()],
      transport
    });
    try {
      const digest = await computeManifestDigest(v1.value.manifest);
      const inst = await f1.installAssetPackage(v1.value.manifest, {
        approvedDigest: digest,
        approvedBy: 'maintainer-zhou',
        approvedAt: '2026-12-24T08:00:00Z'
      });
      assert.equal(inst.ok, true);
      const grant = f1.grant('zhou');
      const binding = f1.bindTopologyInstance(v1.value.manifest.topology[0], 'requirements.read');
      assert.equal(binding.ok, true);
      const synced = await f1.syncInstancePage({
        subject: 'zhou',
        accessEpoch: grant.accessEpoch,
        generation: grant.generation,
        binding: binding.value,
        request: { capabilityKey: 'requirements.read', mode: 'baseline', query: { limit: 5 } },
        runId: 'run-1',
        scopeKey: 'corp-conf',
        signal: new AbortController().signal
      });
      assert.equal(synced.ok, true);

      // Save personal custom layer filtering only "支付"
      const saved = f1.upsertPersonalLayer('zhou', grant.accessEpoch, grant.generation, {
        layerId: 'layer.my-pay',
        version: '1',
        title: '我关注的支付文档',
        presentation: 'side-feed',
        defaultVisible: true,
        order: 5,
        groupKey: 'personal',
        filter: { entityKinds: ['work.requirement'], titleContains: '支付' }
      });
      assert.equal(saved.ok, true);

      const projected = f1.projectSubjectLayers('zhou', grant.accessEpoch, grant.generation);
      assert.equal(projected.ok, true);
      assert.equal(projected.value.length, 2);
      assert.equal(projected.value[0].layerId, 'layer.my-pay');
      assert.equal(projected.value[0].scope, 'personal');
      assert.equal(projected.value[0].itemCount, 1);
      assert.equal(projected.value[1].layerId, 'layer.docs');
      assert.equal(projected.value[1].scope, 'enterprise');
      assert.equal(projected.value[1].itemCount, 2);
    } finally {
      f1.close();
    }

    // 4) Reopen SQLite/WAL: personal layer survives restart, and is WIPED on revokeSubject!
    const f2 = await openPersistentAdapterFoundation({
      businessDbPath: bizDb,
      credentialDbPath: credDb,
      plugins: [createConfluencePlugin(), createGitLabPlugin()],
      transport
    });
    try {
      const grant = f2.getGrant('zhou');
      assert.ok(grant && grant.active);
      const projected = f2.projectSubjectLayers('zhou', grant.accessEpoch, grant.generation);
      assert.equal(projected.ok, true);
      assert.equal(projected.value.length, 2);
      assert.equal(projected.value[0].layerId, 'layer.my-pay');

      // Revoke zhou -> fail closed AND personal layer purged on re-grant!
      f2.revokeSubject('zhou');
      assert.equal(f2.projectSubjectLayers('zhou', grant.accessEpoch, grant.generation).ok, false);
      const newGrant = f2.grant('zhou');
      const afterRegrant = f2.projectSubjectLayers('zhou', newGrant.accessEpoch, newGrant.generation);
      assert.equal(afterRegrant.ok, true);
      assert.equal(afterRegrant.value.length, 1, 'Personal layer of revoked subject must not resurrect');
      assert.equal(afterRegrant.value[0].layerId, 'layer.docs');
      assert.equal(afterRegrant.value[0].itemCount, 0);
    } finally {
      f2.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
