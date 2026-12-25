import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type DiscussionCandidate,
  type LinkHint,
  type RawObservation,
  type SemanticMapper,
  type SourceConnector
} from '@worknerve/contracts/adapter-sdk';

type JsonRecord = Readonly<Record<string, unknown>>;

const ENTITY_KEY_RE = /\b([A-Z][A-Z0-9]{1,15}(?:-\d{1,8}){1,2})\b/g;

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

function extractLinkedEntityIds(message: string): readonly string[] {
  const hits = new Set<string>();
  const bounded = message.length > 16_384 ? message.slice(0, 16_384) : message;
  ENTITY_KEY_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ENTITY_KEY_RE.exec(bounded)) !== null) {
    const token = match[1];
    if (token) hits.add(token);
  }
  return Object.freeze([...hits]);
}

/**
 * Official public Mattermost REST API v4 read-only plugin (ADR-0005).
 * Supports Auth-A (Bearer Personal Access Token), Auth-B (local browser
 * MMAUTHTOKEN session cookie), and Auth-C (public ping/version verification).
 * Maps channel posts strictly to first-class `DiscussionCandidate`
 * (`kind: 'work.discussion'`) and NEVER fabricates `TaskCandidate` records
 * from chat posts.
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
      mapperVersion: 'mattermost-v4-discussion-map/2'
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
        const channelName = asString(req.query.channelName);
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
            record: Object.freeze({
              ...post,
              _channelId: channelId,
              ...(channelName ? { _channelName: channelName } : {})
            })
          }));
        }

        const nextPostId = asString(body?.next_post_id);
        const numericPage = Number(page);
        const nextPageToken = nextPostId
          ? String(Number.isFinite(numericPage) && numericPage >= 0 ? Math.floor(numericPage) + 1 : 1)
          : undefined;

        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze(observations),
            ...(nextPageToken ? { nextPageToken } : {}),
            coverage: nextPostId ? 'partial' : 'complete',
            candidateCheckpoint: `mm:${channelId}:p${page}:${ctx.observedAt}`
          })
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const discussions: DiscussionCandidate[] = [];
        const linkHints: LinkHint[] = [];

        for (const obs of input.observations) {
          if (obs.source.resourceType !== 'mattermost.post') continue;
          const rec = asRecord(obs.record);
          const message = asString(rec?.message);
          if (!rec || !message) continue;

          const props = asRecord(rec.props);
          const author =
            asString(rec.username) ??
            asString(props?.username) ??
            asString(props?.override_username) ??
            asString(rec.user_id);
          const occurredAt =
            typeof rec.create_at === 'number' && Number.isFinite(rec.create_at)
              ? new Date(rec.create_at).toISOString()
              : asString(rec.occurredAt) ?? obs.observedAt;
          const channelId = asString(rec._channelId) ?? obs.source.resourceScope ?? 'channel';
          const channelName =
            asString(rec.channel_name) ??
            asString(rec.channelName) ??
            asString(rec._channelName) ??
            channelId;
          const url = asString(rec.url) ?? asString(rec.permalink) ?? obs.source.locator;
          const entityId = `${input.sourceInstanceId}:post:${obs.source.externalId}`;
          const evidenceRef = `mattermost:${input.sourceInstanceId}:${channelId}:${obs.source.externalId}`;
          const linkedEntityIds = extractLinkedEntityIds(message);

          discussions.push(Object.freeze({
            kind: 'work.discussion',
            entityId,
            id: entityId,
            sourceInstanceId: input.sourceInstanceId,
            resourceType: 'mattermost.post',
            title: sanitizePostSummary(message),
            body: message.trim(),
            ...(url ? { url } : {}),
            ...(occurredAt ? { occurredAt } : {}),
            ...(author ? { author } : {}),
            ...(channelName ? { channelName } : {}),
            ...(linkedEntityIds.length > 0 ? { linkedEntityIds } : {}),
            source: obs.source,
            evidenceRefs: Object.freeze([evidenceRef]),
            groupKey: 'mattermost-posts',
            rawMeta: Object.freeze({
              externalId: obs.source.externalId,
              channelId,
              ...(asString(rec.root_id) ? { rootId: asString(rec.root_id) } : {}),
              groupKey: 'mattermost-posts'
            })
          }));

          for (const [idx, key] of linkedEntityIds.entries()) {
            linkHints.push(Object.freeze({
              hintId: `mattermost.post.req:${entityId}:${idx}:${key}`,
              fromKind: 'work.discussion',
              fromId: entityId,
              sourceInstanceId: input.sourceInstanceId,
              relationType: 'related_to',
              targetKind: 'work.requirement',
              matchMode: 'exact-display-id',
              rawValue: key,
              ruleId: 'mattermost.post.mention',
              evidenceRef
            }));
            linkHints.push(Object.freeze({
              hintId: `mattermost.post.task:${entityId}:${idx}:${key}`,
              fromKind: 'work.discussion',
              fromId: entityId,
              sourceInstanceId: input.sourceInstanceId,
              relationType: 'related_to',
              targetKind: 'work.task',
              matchMode: 'exact-display-id',
              rawValue: key,
              ruleId: 'mattermost.post.mention',
              evidenceRef
            }));
          }
        }

        return Object.freeze({
          ...(discussions.length > 0 ? { discussions: Object.freeze(discussions) } : {}),
          ...(linkHints.length > 0 ? { linkHints: Object.freeze(linkHints) } : {})
        });
      }
    })
  });
}
