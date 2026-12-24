import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type RawObservation,
  type SemanticMapper,
  type SourceConnector,
  type TaskCandidate
} from '@worknerve/contracts/adapter-sdk';

type JsonRecord = Readonly<Record<string, unknown>>;

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function parseMattermostVersion(rawHeader: string | undefined): string | undefined {
  if (!rawHeader) return undefined;
  // Mattermost X-Version-Id format: "12.3.0.51377931429.<commit>.true"
  const match = /^(\d+\.\d+\.\d+)/.exec(rawHeader.trim());
  return match ? match[1] : rawHeader.trim().slice(0, 32);
}

function sanitizePostSummary(message: string): string {
  const compact = message.replace(/\s+/g, ' ').trim();
  return compact.length > 180 ? compact.slice(0, 177) + '...' : compact;
}

/**
 * Official public Mattermost REST API v4 read-only plugin (ADR-0005).
 * Supports Auth-A (Bearer Personal Access Token), Auth-B (local browser
 * MMAUTHTOKEN session cookie), and Auth-C (public ping/version verification).
 * Emits raw discussion/mention tasks (`taskType: 'MATTERMOST_POST'`,
 * `completion: 'unknown'`) with zero hardcoded enterprise regexes so enterprise
 * correlation rules stitch mentions to requirements/todos cleanly.
 */
export function createMattermostPlugin(): AdapterPlugin {
  return Object.freeze({
    manifest: Object.freeze({
      pluginId: 'public.mattermost',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['token', 'browser-session', 'public'] as const),
      operations: Object.freeze([
        {
          key: 'mattermost.system.ping',
          method: 'GET' as const,
          readOnly: true as const,
          description: 'Probe Mattermost health and X-Version-Id server version'
        },
        {
          key: 'mattermost.user.me',
          method: 'GET' as const,
          readOnly: true as const,
          description: 'Verify authenticated Mattermost user identity (Auth-A/Auth-B)'
        },
        {
          key: 'mattermost.channel.posts.list',
          method: 'GET' as const,
          readOnly: true as const,
          description: 'Read posts from an authorized Mattermost channel'
        }
      ]),
      capabilities: Object.freeze([
        {
          key: 'tasks.read',
          streamKey: 'mattermost-posts',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: 'mattermost-v4/1',
          operationKeys: Object.freeze([
            'mattermost.system.ping',
            'mattermost.user.me',
            'mattermost.channel.posts.list'
          ])
        }
      ]),
      mapperVersion: 'mattermost-v4-map/1'
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const pingRes = await port.read('mattermost.system.ping', {}, ctx.signal);
        if (!pingRes.ok) return pingRes;
        const pingRec = asRecord(pingRes.value);
        const headers = asRecord(pingRec?.headers);
        const body = asRecord(pingRec?.data) ?? pingRec;
        const pingStatus = asString(body?.status);
        const serverVersion = parseMattermostVersion(
          asString(headers?.['x-version-id']) ?? asString(body?.version)
        );
        if (pingStatus && pingStatus.toUpperCase() !== 'OK') {
          return {
            ok: false,
            error: { code: 'transient', message: `Mattermost ping returned status=${pingStatus}` }
          };
        }

        // Probe authenticated identity when mattermost.user.me is allowed in topology.
        const meRes = await port.read('mattermost.user.me', {}, ctx.signal);
        if (meRes.ok) {
          const meRec = asRecord(meRes.value);
          const meBody = asRecord(meRec?.data) ?? meRec;
          const accountRef = asString(meBody?.username) ?? asString(meBody?.id);
          return {
            ok: true,
            value: Object.freeze({
              status: 'ok',
              ...(serverVersion ? { serverVersion } : {}),
              ...(accountRef ? { accountRef } : {})
            })
          };
        }

        // If user.me is not declared in allowedOperations (e.g. Auth-C public ping),
        // degrade cleanly while still reporting real serverVersion.
        if (meRes.error.code === 'forbidden') {
          return {
            ok: true,
            value: Object.freeze({
              status: 'degraded',
              ...(serverVersion ? { serverVersion } : {}),
              limitations: Object.freeze(['mattermost-user-auth-not-configured'])
            })
          };
        }
        // Unauthenticated (401) or upstream failure fails closed!
        return meRes;
      },
      async readPage(ctx, req, port) {
        const channelId = asString(req.query.channelId);
        if (!channelId) {
          return {
            ok: false,
            error: { code: 'invalid-data', message: 'Mattermost channelId is required in scopeConfig' }
          };
        }
        const perPage = typeof req.query.perPage === 'number' && req.query.perPage > 0
          ? Math.min(50, Math.floor(req.query.perPage))
          : 20;
        const page = req.pageToken ?? '0';
        const res = await port.read(
          'mattermost.channel.posts.list',
          { channelId, perPage, page },
          ctx.signal
        );
        if (!res.ok) return res;
        const rec = asRecord(res.value);
        const body = asRecord(rec?.data) ?? rec;
        const order = Array.isArray(body?.order)
          ? body.order.filter((id): id is string => typeof id === 'string')
          : [];
        const postsMap = asRecord(body?.posts) ?? {};
        const observations: RawObservation[] = [];

        for (const postId of order) {
          const post = asRecord(postsMap[postId]);
          if (!post) continue;
          const postType = asString(post.type);
          if (postType && postType.startsWith('system_')) continue;
          const message = asString(post.message);
          if (!message) continue;
          const rev = typeof post.update_at === 'number'
            ? String(post.update_at)
            : typeof post.create_at === 'number' ? String(post.create_at) : undefined;
          observations.push(Object.freeze({
            source: Object.freeze({
              sourceInstanceId: ctx.sourceInstanceId,
              resourceType: 'mattermost.post',
              externalId: postId,
              resourceScope: channelId,
              ...(rev ? { revision: rev } : {})
            }),
            record: Object.freeze({ ...post, _channelId: channelId })
          }));
        }

        const nextPostId = asString(body?.next_post_id);
        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze(observations),
            coverage: nextPostId ? 'partial' : 'complete',
            candidateCheckpoint: `mm:${channelId}:p${page}:${ctx.observedAt}`
          })
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const tasks: TaskCandidate[] = [];
        for (const obs of input.observations) {
          if (obs.source.resourceType !== 'mattermost.post') continue;
          const rec = asRecord(obs.record);
          const message = asString(rec?.message);
          if (!rec || !message) continue;
          const shortId = obs.source.externalId.slice(0, 8);
          const ownerRef = asString(rec.user_id);
          const createAt = typeof rec.create_at === 'number' && Number.isFinite(rec.create_at)
            ? new Date(rec.create_at).toISOString().slice(0, 10)
            : undefined;
          tasks.push(Object.freeze({
            kind: 'work.task',
            id: `${input.sourceInstanceId}:post:${obs.source.externalId}`,
            displayId: `MM-${shortId}`,
            taskType: 'MATTERMOST_POST',
            title: sanitizePostSummary(message),
            state: Object.freeze({
              phase: 'discussed',
              completion: 'unknown',
              sourceState: asString(rec.type) ?? 'post'
            }),
            ...(createAt ? { plannedDate: createAt } : {}),
            ...(ownerRef ? { ownerRef } : {}),
            source: obs.source,
            evidenceRefs: Object.freeze([`mattermost:${input.sourceInstanceId}:${obs.source.resourceScope ?? 'channel'}:${obs.source.externalId}`]),
            groupKey: 'mattermost-posts'
          }));
        }
        return Object.freeze({
          ...(tasks.length > 0 ? { tasks: Object.freeze(tasks) } : {})
        });
      }
    })
  });
}
