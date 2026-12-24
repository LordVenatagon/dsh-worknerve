import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type RawObservation,
  type RequirementCandidate,
  type SemanticMapper,
  type SourceConnector
} from '@worknerve/contracts/adapter-sdk';

type JsonRecord = Readonly<Record<string, unknown>>;

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function extractConfluenceList(payload: unknown): Readonly<{
  results: readonly unknown[];
  nextStart?: string;
  headers?: JsonRecord;
}> {
  const record = asRecord(payload);
  if (!record) return { results: [] };
  const headers = asRecord(record.headers);
  const body = asRecord(record.data) ?? record;
  const results = Array.isArray(body.results) ? body.results : [];
  const links = asRecord(body._links);
  const nextHref = asString(links?.next);
  let nextStart: string | undefined;
  if (nextHref) {
    const match = /[?&]start=(\d+)/.exec(nextHref);
    if (match) nextStart = match[1];
  }
  return {
    results,
    ...(nextStart ? { nextStart } : {}),
    ...(headers ? { headers } : {})
  };
}

/**
 * Official public Atlassian Confluence REST API read-only plugin (ADR-0005).
 * Supports Confluence Server / Data Center (`/rest/api`) and Cloud (`/wiki/rest/api`)
 * across Auth-A (Bearer PAT / Basic), Auth-B (local browser SSO cookie), and
 * Auth-C (public read-only knowledge spaces such as Apache CWiki).
 * Never fabricates requirement completion from wiki pages (`completion: 'unknown'`).
 */
export function createConfluencePlugin(): AdapterPlugin {
  return Object.freeze({
    manifest: Object.freeze({
      pluginId: 'public.confluence',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['token', 'browser-session', 'public'] as const),
      operations: Object.freeze([
        {
          key: 'confluence.spaces.list',
          method: 'GET' as const,
          readOnly: true as const,
          description: 'Probe Confluence reachability and list readable spaces'
        },
        {
          key: 'confluence.content.list',
          method: 'GET' as const,
          readOnly: true as const,
          description: 'Read Confluence pages/specs with space and version metadata'
        }
      ]),
      capabilities: Object.freeze([
        {
          key: 'requirements.read',
          streamKey: 'confluence-pages',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: 'confluence-rest-v1/1',
          operationKeys: Object.freeze(['confluence.spaces.list', 'confluence.content.list'])
        }
      ]),
      mapperVersion: 'confluence-rest-v1-map/1'
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const res = await port.read('confluence.spaces.list', { limit: 2 }, ctx.signal);
        if (!res.ok) return res;
        const extracted = extractConfluenceList(res.value);
        const headers = extracted.headers;
        const serverVersion = asString(headers?.['x-confluence-version'])
          ?? asString(headers?.['x-ausername']);
        const limitations: string[] = [];
        if (!serverVersion) {
          limitations.push('confluence-server-version-header-absent');
        }
        return {
          ok: true,
          value: Object.freeze({
            status: limitations.length > 0 ? 'degraded' : 'ok',
            ...(serverVersion ? { serverVersion } : {}),
            ...(limitations.length > 0 ? { limitations: Object.freeze(limitations) } : {})
          })
        };
      },
      async readPage(ctx, req, port) {
        const spaceKey = asString(req.query.spaceKey);
        const contentType = asString(req.query.type) ?? 'page';
        const limit = typeof req.query.limit === 'number' && req.query.limit > 0
          ? Math.min(25, Math.floor(req.query.limit))
          : 10;
        const start = req.pageToken ?? '0';
        const res = await port.read(
          'confluence.content.list',
          {
            ...(spaceKey ? { spaceKey } : {}),
            type: contentType,
            limit,
            start
          },
          ctx.signal
        );
        if (!res.ok) return res;
        const extracted = extractConfluenceList(res.value);
        const observations: RawObservation[] = [];
        for (const raw of extracted.results) {
          const item = asRecord(raw);
          const id = asString(item?.id) ?? (typeof item?.id === 'number' ? String(item.id) : undefined);
          if (!item || !id) continue;
          const space = asRecord(item.space);
          const version = asRecord(item.version);
          const links = asRecord(item._links);
          const resolvedSpaceKey = asString(space?.key) ?? spaceKey ?? 'GLOBAL';
          const revNum = typeof version?.number === 'number' ? String(version.number) : undefined;
          observations.push(Object.freeze({
            source: Object.freeze({
              sourceInstanceId: ctx.sourceInstanceId,
              resourceType: 'confluence.page',
              externalId: id,
              resourceScope: resolvedSpaceKey,
              ...(revNum ? { revision: revNum } : {}),
              ...(asString(links?.webui) ? { locator: asString(links?.webui) } : {})
            }),
            record: Object.freeze({ ...item, _spaceKey: resolvedSpaceKey })
          }));
        }
        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze(observations),
            ...(extracted.nextStart ? { nextPageToken: extracted.nextStart } : {}),
            coverage: extracted.nextStart ? 'partial' : 'complete',
            candidateCheckpoint: `confluence:${spaceKey ?? 'all'}:s${start}:${ctx.observedAt}`
          })
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const requirements: RequirementCandidate[] = [];
        for (const obs of input.observations) {
          if (obs.source.resourceType !== 'confluence.page') continue;
          const rec = asRecord(obs.record);
          const title = asString(rec?.title);
          if (!rec || !title) continue;
          const spaceKey = asString(rec._spaceKey) ?? obs.source.resourceScope ?? 'GLOBAL';
          const status = asString(rec.status) ?? 'current';
          const version = asRecord(rec.version);
          const by = asRecord(version?.by);
          const ownerRef = asString(by?.username) ?? asString(by?.displayName);
          const when = asString(version?.when);
          // Wiki/spec pages never prove delivery completion on their own.
          const completion = status === 'trashed' || status === 'historical' ? 'cancelled' : 'unknown';
          requirements.push(Object.freeze({
            kind: 'work.requirement',
            id: `${input.sourceInstanceId}:page:${obs.source.externalId}`,
            displayId: `${spaceKey}-${obs.source.externalId}`,
            title,
            state: Object.freeze({
              phase: 'documented',
              completion,
              sourceState: status
            }),
            ...(when ? { actualDate: when.slice(0, 10) } : {}),
            ...(ownerRef ? { ownerRef } : {}),
            source: obs.source,
            evidenceRefs: Object.freeze([`confluence:${input.sourceInstanceId}:${spaceKey}:${obs.source.externalId}`]),
            groupKey: 'confluence-pages'
          }));
        }
        return Object.freeze({
          ...(requirements.length > 0 ? { requirements: Object.freeze(requirements) } : {})
        });
      }
    })
  });
}
