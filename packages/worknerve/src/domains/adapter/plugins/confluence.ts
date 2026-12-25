import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type DocumentCandidate,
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

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBodyPlainText(rec: JsonRecord): string | undefined {
  const body = asRecord(rec.body);
  const rawHtml =
    asString(asRecord(body?.storage)?.value) ??
    asString(asRecord(body?.view)?.value) ??
    asString(asRecord(body?.export_view)?.value) ??
    asString(rec.bodyText);
  if (!rawHtml) return undefined;
  const stripped = stripHtmlTags(rawHtml);
  return stripped.length > 0 ? stripped : undefined;
}

function extractSummary(rec: JsonRecord, plainBody: string | undefined): string | undefined {
  const rawExcerpt = asString(rec.excerpt) ?? asString(rec.summary);
  const candidate = rawExcerpt ? stripHtmlTags(rawExcerpt) : plainBody;
  if (!candidate) return undefined;
  return candidate.length > 240 ? `${candidate.slice(0, 237)}...` : candidate;
}

function resolvePageUrl(rec: JsonRecord, locator: string | undefined): string | undefined {
  const links = asRecord(rec._links);
  const base = asString(links?.base);
  const webui = asString(links?.webui) ?? locator;
  if (base && webui) {
    if (/^https?:\/\//i.test(webui)) return webui;
    const normalizedBase = base.replace(/\/+$/, '');
    const normalizedWeb = webui.startsWith('/') ? webui : `/${webui}`;
    return `${normalizedBase}${normalizedWeb}`;
  }
  return webui ?? asString(rec.url);
}

function extractLinkedEntityIds(
  sources: readonly (string | undefined)[],
  selfDisplayId: string
): readonly string[] {
  const hits = new Set<string>();
  for (const text of sources) {
    if (!text) continue;
    const bounded = text.length > 16_384 ? text.slice(0, 16_384) : text;
    ENTITY_KEY_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ENTITY_KEY_RE.exec(bounded)) !== null) {
      const token = match[1];
      if (token && token !== selfDisplayId) {
        hits.add(token);
      }
    }
  }
  return Object.freeze([...hits]);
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
 * Maps wiki pages strictly to first-class `DocumentCandidate` (`kind: 'work.document'`)
 * and NEVER fabricates `RequirementCandidate` records from wiki pages.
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
      mapperVersion: 'confluence-rest-v1-doc-map/2'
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
        const documents: DocumentCandidate[] = [];
        const linkHints: LinkHint[] = [];

        for (const obs of input.observations) {
          if (obs.source.resourceType !== 'confluence.page') continue;
          const rec = asRecord(obs.record);
          const title = asString(rec?.title);
          if (!rec || !title) continue;

          const spaceKey = asString(rec._spaceKey) ?? obs.source.resourceScope ?? 'GLOBAL';
          const status = asString(rec.status) ?? 'current';
          if (status === 'trashed') continue;

          const versionRec = asRecord(rec.version);
          const by = asRecord(versionRec?.by);
          const author =
            asString(by?.username) ??
            asString(by?.displayName) ??
            asString(by?.publicName) ??
            asString(rec.author);
          const updatedAt =
            asString(versionRec?.when) ??
            asString(asRecord(asRecord(rec.history)?.lastUpdated)?.when) ??
            obs.observedAt;
          const version =
            obs.source.revision ??
            (typeof versionRec?.number === 'number' ? String(versionRec.number) : undefined);
          const plainBody = extractBodyPlainText(rec);
          const summary = extractSummary(rec, plainBody);
          const url = resolvePageUrl(rec, obs.source.locator);
          const displayId = `${spaceKey}-${obs.source.externalId}`;
          const entityId = `${input.sourceInstanceId}:page:${obs.source.externalId}`;
          const evidenceRef = `confluence:${input.sourceInstanceId}:${spaceKey}:${obs.source.externalId}`;
          const linkedEntityIds = extractLinkedEntityIds(
            [title, summary, plainBody, url],
            displayId
          );

          documents.push(Object.freeze({
            kind: 'work.document',
            entityId,
            id: entityId,
            sourceInstanceId: input.sourceInstanceId,
            resourceType: 'confluence.page',
            title,
            ...(summary ? { summary } : {}),
            ...(url ? { url } : {}),
            ...(version ? { version } : {}),
            ...(updatedAt ? { updatedAt } : {}),
            ...(author ? { author } : {}),
            spaceKey,
            ...(linkedEntityIds.length > 0 ? { linkedEntityIds } : {}),
            source: obs.source,
            evidenceRefs: Object.freeze([evidenceRef]),
            groupKey: 'confluence-pages',
            rawMeta: Object.freeze({
              externalId: obs.source.externalId,
              displayId,
              status,
              groupKey: 'confluence-pages'
            })
          }));

          for (const [idx, key] of linkedEntityIds.entries()) {
            linkHints.push(Object.freeze({
              hintId: `confluence.page.req:${entityId}:${idx}:${key}`,
              fromKind: 'work.document',
              fromId: entityId,
              sourceInstanceId: input.sourceInstanceId,
              relationType: 'related_to',
              targetKind: 'work.requirement',
              matchMode: 'exact-display-id',
              rawValue: key,
              ruleId: 'confluence.page.mention',
              evidenceRef
            }));
            linkHints.push(Object.freeze({
              hintId: `confluence.page.task:${entityId}:${idx}:${key}`,
              fromKind: 'work.document',
              fromId: entityId,
              sourceInstanceId: input.sourceInstanceId,
              relationType: 'related_to',
              targetKind: 'work.task',
              matchMode: 'exact-display-id',
              rawValue: key,
              ruleId: 'confluence.page.mention',
              evidenceRef
            }));
          }
        }

        return Object.freeze({
          ...(documents.length > 0 ? { documents: Object.freeze(documents) } : {}),
          ...(linkHints.length > 0 ? { linkHints: Object.freeze(linkHints) } : {})
        });
      }
    })
  });
}
