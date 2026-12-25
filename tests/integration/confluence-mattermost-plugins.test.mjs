import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import {
  createConfluencePlugin,
  createMattermostPlugin
} from '../../packages/worknerve/src/domains/adapter/plugins/index.ts';

test('public.confluence reads pages across Auth-A/B/C, maps to first-class work.document (never fake requirements), and supports pagination', async () => {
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
        const start = String(req.params.start ?? '0');
        if (start === '0') {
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
                _links: { next: '/rest/api/content?spaceKey=PAY&type=page&limit=10&start=10' }
              }
            }
          };
        }
        return {
          ok: true,
          value: {
            data: {
              results: [
                {
                  id: '9002',
                  type: 'page',
                  status: 'current',
                  title: 'REQ-502 清算幂等设计文档',
                  space: { key: 'PAY', name: 'Payment Specs' },
                  version: { number: 2, when: '2026-12-21T08:00:00.000Z', by: { username: 'lin' } },
                  _links: { webui: '/display/PAY/REQ-502' }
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
  assert.equal(page.value.mapped.requirements, undefined, 'Confluence pages must never fabricate work.requirement records');
  assert.equal(page.value.mapped.documents?.length, 1);
  const doc = page.value.mapped.documents[0];
  assert.equal(doc.kind, 'work.document');
  assert.equal(doc.entityId, 'corp-confluence:page:9001');
  assert.equal(doc.rawMeta?.displayId, 'PAY-9001');
  assert.equal(doc.spaceKey, 'PAY');
  assert.equal(doc.author, 'zhou');
  assert.equal(doc.version, '3');
  assert.equal(doc.source.resourceType, 'confluence.page');
  assert.equal(doc.source.revision, '3');
  assert.deepEqual(doc.linkedEntityIds, ['REQ-501']);
  assert.equal(page.value.nextPageToken, '10');
  assert.equal(page.value.coverage, 'partial');
  assert.ok(
    page.value.mapped.linkHints?.some(h => h.fromKind === 'work.document' && h.rawValue === 'REQ-501'),
    'Confluence page must emit work.document linkHints for mentioned requirement IDs'
  );

  // Follow pagination via nextPageToken
  const page2 = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', pageToken: page.value.nextPageToken, query: { spaceKey: 'PAY', limit: 10 } },
    runId: 'sync-conf-p2',
    scopeKey: 'corp-confluence',
    signal: new AbortController().signal
  });
  assert.equal(page2.ok, true);
  assert.equal(page2.value.mapped.documents?.length, 1);
  assert.equal(page2.value.mapped.documents[0].kind, 'work.document');
  assert.equal(page2.value.mapped.documents[0].rawMeta?.displayId, 'PAY-9002');
  assert.equal(page2.value.nextPageToken, undefined);
  assert.equal(page2.value.coverage, 'complete');
});

test('public.mattermost detects X-Version-Id drift, fails closed on 401, maps channel posts to work.discussion, and emits nextPageToken on pagination', async () => {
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
        const page = String(req.params.page ?? '0');
        if (page === '0') {
          return {
            ok: true,
            value: {
              data: {
                order: ['post123456789'],
                next_post_id: 'post987654321',
                posts: {
                  post123456789: {
                    id: 'post123456789',
                    user_id: 'u-1',
                    username: 'zhou',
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
        return {
          ok: true,
          value: {
            data: {
              order: ['post987654321'],
              next_post_id: '',
              posts: {
                post987654321: {
                  id: 'post987654321',
                  user_id: 'u-2',
                  username: 'lin',
                  create_at: Date.parse('2026-12-24T07:00:00Z'),
                  update_at: Date.parse('2026-12-24T07:02:00Z'),
                  message: 'REQ-501 SIT 回归已确认无阻塞',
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
  assert.equal(synced.value.mapped.tasks, undefined, 'Mattermost posts must never fabricate work.task records');
  assert.equal(synced.value.mapped.discussions?.length, 1);
  const disc = synced.value.mapped.discussions[0];
  assert.equal(disc.kind, 'work.discussion');
  assert.equal(disc.entityId, 'corp-mm:post:post123456789');
  assert.equal(disc.resourceType, 'mattermost.post');
  assert.equal(disc.author, 'zhou');
  assert.deepEqual(disc.linkedEntityIds, ['REQ-501']);
  assert.equal(synced.value.nextPageToken, '1');
  assert.equal(synced.value.coverage, 'partial');
  assert.ok(
    synced.value.mapped.linkHints?.some(h => h.fromKind === 'work.discussion' && h.rawValue === 'REQ-501'),
    'Mattermost post must emit work.discussion linkHints for mentioned requirement IDs'
  );

  // Follow pagination using emitted nextPageToken
  const syncedPage2 = await foundation.syncInstancePage({
    subject: 'zhou',
    accessEpoch: grant.accessEpoch,
    generation: grant.generation,
    binding: binding.value,
    request: { capabilityKey: 'tasks.read', mode: 'baseline', pageToken: synced.value.nextPageToken, query: { channelId: 'ch-pay', perPage: 20 } },
    runId: 'sync-mm-p2',
    scopeKey: 'corp-mm',
    signal: new AbortController().signal
  });
  assert.equal(syncedPage2.ok, true);
  assert.equal(syncedPage2.value.mapped.discussions?.length, 1);
  assert.equal(syncedPage2.value.mapped.discussions[0].kind, 'work.discussion');
  assert.equal(syncedPage2.value.mapped.discussions[0].entityId, 'corp-mm:post:post987654321');
  assert.equal(syncedPage2.value.nextPageToken, undefined);
  assert.equal(syncedPage2.value.coverage, 'complete');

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
