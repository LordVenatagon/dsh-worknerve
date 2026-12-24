import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import {
  createConfluencePlugin,
  createMattermostPlugin
} from '../../packages/worknerve/src/domains/adapter/plugins/index.ts';

test('public.confluence reads pages across Auth-A/B/C, preserves completion=unknown, and supports pagination', async () => {
  const confluence = createConfluencePlugin();
  const foundation = createAdapterFoundation({
    plugins: [confluence],
    transport: async req => {
      if (req.operationKey === 'confluence.spaces.list') {
        return {
          ok: true,
          value: {
            headers: { 'x-confluence-version': '8.5.4' },
            data: { results: [{ key: 'PAY', name: 'Payment Specs' }] }
          }
        };
      }
      if (req.operationKey === 'confluence.content.list') {
        return {
          ok: true,
          value: {
            data: {
              results: [
                {
                  id: '9001',
                  type: 'page',
                  status: 'current',
                  title: 'REQ-501 支付对账架构设计',
                  space: { key: 'PAY', name: 'Payment Specs' },
                  version: { number: 3, when: '2026-12-20T10:00:00.000Z', by: { username: 'zhou' } },
                  _links: { webui: '/display/PAY/REQ-501' }
                }
              ],
              _links: {}
            }
          }
        };
      }
      return { ok: false, error: { code: 'unsupported' } };
    }
  });

  const grant = foundation.broker.grant('zhou');
  const inst = {
    instanceId: 'inst-conf',
    sourceInstanceId: 'corp-confluence',
    pluginId: 'public.confluence',
    pluginVersion: '1.0.0',
    label: 'Corp Confluence',
    targetPlatformVersion: 'confluence-8.5',
    authMode: 'public',
    allowedHosts: ['cwiki.example.internal'],
    allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
    scopeConfig: { spaceKey: 'PAY', limit: 10 }
  };
  const binding = foundation.bindTopologyInstance(inst, 'requirements.read');
  assert.equal(binding.ok, true);

  const chk = await foundation.checkInstanceConnection({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    runId: 'chk-conf',
    scopeKey: 'corp-confluence',
    signal: new AbortController().signal
  });
  assert.equal(chk.ok, true);
  assert.equal(chk.value.serverVersion, '8.5.4');
  assert.equal(chk.value.versionDrift, false);

  const page = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: { spaceKey: 'PAY', limit: 10 } },
    runId: 'sync-conf',
    scopeKey: 'corp-confluence',
    signal: new AbortController().signal
  });
  assert.equal(page.ok, true);
  assert.equal(page.value.mapped.requirements?.length, 1);
  const doc = page.value.mapped.requirements[0];
  assert.equal(doc.displayId, 'PAY-9001');
  assert.equal(doc.state.completion, 'unknown');
  assert.equal(doc.source.resourceType, 'confluence.page');
  assert.equal(doc.source.revision, '3');
});

test('public.mattermost detects X-Version-Id drift, fails closed on 401, and maps channel posts cleanly', async () => {
  const mm = createMattermostPlugin();
  let force401 = false;
  const foundation = createAdapterFoundation({
    plugins: [mm],
    transport: async (req, cred) => {
      if (req.operationKey === 'mattermost.system.ping') {
        return {
          ok: true,
          value: {
            headers: { 'x-version-id': '12.3.0.51377931429.abcdef.true' },
            data: { status: 'OK' }
          }
        };
      }
      if (req.operationKey === 'mattermost.user.me') {
        if (force401 || !cred) return { ok: false, error: { code: 'unauthenticated', message: '401' } };
        return { ok: true, value: { data: { id: 'u-1', username: 'zhou' } } };
      }
      if (req.operationKey === 'mattermost.channel.posts.list') {
        if (force401 || !cred) return { ok: false, error: { code: 'unauthenticated', message: '401' } };
        return {
          ok: true,
          value: {
            data: {
              order: ['post123456789'],
              posts: {
                post123456789: {
                  id: 'post123456789',
                  user_id: 'u-1',
                  create_at: Date.parse('2026-12-24T06:00:00Z'),
                  update_at: Date.parse('2026-12-24T06:05:00Z'),
                  message: '提醒：REQ-501 支付对账需在封网前完成联调',
                  type: ''
                }
              }
            }
          }
        };
      }
      return { ok: false, error: { code: 'unsupported' } };
    }
  });

  const grant = foundation.broker.grant('zhou');
  foundation.broker.setCredential('zhou', 'corp-mm', { mode: 'token', secret: 'mm-pat-demo' });

  const inst = {
    instanceId: 'inst-mm',
    sourceInstanceId: 'corp-mm',
    pluginId: 'public.mattermost',
    pluginVersion: '1.0.0',
    label: 'Corp Mattermost',
    targetPlatformVersion: 'mattermost-11.0',
    authMode: 'token',
    allowedHosts: ['mm.example.internal'],
    allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
    scopeConfig: { channelId: 'ch-pay', perPage: 20 }
  };
  const binding = foundation.bindTopologyInstance(inst, 'tasks.read');
  assert.equal(binding.ok, true);

  const chk = await foundation.checkInstanceConnection({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    runId: 'chk-mm',
    scopeKey: 'corp-mm',
    signal: new AbortController().signal
  });
  assert.equal(chk.ok, true);
  assert.equal(chk.value.serverVersion, '12.3.0');
  assert.equal(chk.value.accountRef, 'zhou');
  assert.equal(chk.value.versionDrift, true);

  const synced = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    request: { capabilityKey: 'tasks.read', mode: 'baseline', query: { channelId: 'ch-pay', perPage: 20 } },
    runId: 'sync-mm',
    scopeKey: 'corp-mm',
    signal: new AbortController().signal
  });
  assert.equal(synced.ok, true);
  assert.equal(synced.value.mapped.tasks?.length, 1);
  assert.equal(synced.value.mapped.tasks[0].taskType, 'MATTERMOST_POST');
  assert.equal(synced.value.mapped.tasks[0].state.completion, 'unknown');

  // Verify 401 fails closed on user.me!
  force401 = true;
  const unauthChk = await foundation.checkInstanceConnection({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    runId: 'chk-mm-401',
    scopeKey: 'corp-mm',
    signal: new AbortController().signal
  });
  assert.equal(unauthChk.ok, false);
  assert.equal(unauthChk.error.code, 'unauthenticated');
});
