import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type CodeActivityCandidate,
  type RawObservation,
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

function normalizeGitLabItems(payload: unknown): Readonly<{ items: readonly unknown[]; nextPage?: string }> {
  if (Array.isArray(payload)) return { items: payload };
  const record = asRecord(payload);
  if (!record) return { items: [] };
  const items = Array.isArray(record.data) ? record.data
    : Array.isArray(record.items) ? record.items
    : [];
  const headers = asRecord(record.headers);
  const nextPage = asString(record.nextPage) ??
    (typeof record.nextPage === 'number' && Number.isSafeInteger(record.nextPage) && record.nextPage > 0
      ? String(record.nextPage) : undefined) ??
    asString(headers?.['x-next-page']);
  return { items, ...(nextPage ? { nextPage } : {}) };
}

function extractMajorVersion(version: string): number | undefined {
  const match = /^(\d+)\./.exec(version.trim());
  return match ? Number(match[1]) : undefined;
}

function resolveGitLabMrRepository(rec: JsonRecord, explicitProject?: string): string {
  const directPath = asString(rec.path_with_namespace) ?? asString(rec._project);
  if (directPath) return directPath;

  const refs = asRecord(rec.references);
  for (const candidate of [asString(refs?.full), asString(refs?.relative)]) {
    if (!candidate) continue;
    const bangIdx = candidate.lastIndexOf('!');
    if (bangIdx > 0) {
      const prefix = candidate.slice(0, bangIdx).trim();
      if (prefix.length > 0) return prefix;
    }
  }

  const webUrl = asString(rec.web_url);
  if (webUrl) {
    try {
      const pathname = new URL(webUrl).pathname;
      const match = /^\/(.+?)(?:\/-)?\/merge_requests\/\d+(?:\/|$)/.exec(pathname);
      if (match?.[1]) return match[1];
    } catch {
      // Ignore malformed web_url and continue fallback resolution.
    }
  }

  if (explicitProject) return explicitProject;
  if (rec.project_id !== undefined && rec.project_id !== null) {
    const pid = String(rec.project_id).trim();
    if (pid.length > 0) return `project-${pid}`;
  }
  return 'unknown';
}

/**
 * Official public GitLab REST v4 read-only plugin (ADR-0005 Step 2).
 * Uses only the long-stable GitLab REST v4 read subset, probes actual server
 * version via check() with graceful degradation across GitLab 14..17+, and
 * emits raw CodeActivityCandidates with zero hardcoded enterprise regexes.
 */
export function createGitLabPlugin(): AdapterPlugin {
  return Object.freeze({
    manifest: Object.freeze({
      pluginId: 'public.gitlab',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['token', 'public'] as const),
      operations: Object.freeze([
        { key: 'gitlab.version.read', method: 'GET' as const, readOnly: true as const, description: 'Probe GitLab server version' },
        { key: 'gitlab.branches.list', method: 'GET' as const, readOnly: true as const, description: 'Read repository branches' },
        { key: 'gitlab.commits.list', method: 'GET' as const, readOnly: true as const, description: 'Read repository commits' },
        { key: 'gitlab.merge_requests.list', method: 'GET' as const, readOnly: true as const, description: 'Read merge requests and merge SHAs' },
        { key: 'gitlab.merge_requests.search', method: 'GET' as const, readOnly: true as const, description: 'Search merge requests across projects by demand query' },
        { key: 'gitlab.merge_requests.mine', method: 'GET' as const, readOnly: true as const, description: 'Read active merge requests assigned to current member' },
        { key: 'gitlab.projects.list', method: 'GET' as const, readOnly: true as const, description: 'List accessible projects ordered by recent activity' }
      ]),
      capabilities: Object.freeze([
        {
          key: 'code.read',
          streamKey: 'gitlab-code',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: 'gitlab-rest-v4/1',
          operationKeys: Object.freeze([
            'gitlab.version.read',
            'gitlab.branches.list',
            'gitlab.commits.list',
            'gitlab.merge_requests.list',
            'gitlab.merge_requests.search',
            'gitlab.merge_requests.mine',
            'gitlab.projects.list'
          ])
        }
      ]),
      mapperVersion: 'gitlab-rest-v4-map/1'
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const res = await port.read('gitlab.version.read', {}, ctx.signal);
        if (!res.ok) {
          // Some restricted tokens cannot read /api/v4/version (403) but can read project endpoints.
          if (res.error.code === 'forbidden') {
            return {
              ok: true,
              value: Object.freeze({
                status: 'degraded',
                limitations: Object.freeze(['gitlab-version-endpoint-forbidden'])
              })
            };
          }
          return res;
        }
        const payload = asRecord(res.value);
        const body = asRecord(payload?.data) ?? payload;
        const version = asString(body?.version);
        const limitations: string[] = [];
        if (!version) {
          limitations.push('server-version-unknown');
        } else {
          const major = extractMajorVersion(version);
          if (major !== undefined && major < 15) {
            limitations.push('legacy-gitlab-v14-limited-merge-metadata');
          }
        }
        return {
          ok: true,
          value: Object.freeze({
            status: limitations.length > 0 ? 'degraded' : 'ok',
            ...(version ? { serverVersion: version } : {}),
            ...(limitations.length > 0 ? { limitations: Object.freeze(limitations) } : {})
          })
        };
      },
      async readPage(ctx, req, port) {
        const resource = asString(req.query.resource) ?? 'all';
        const explicitProject = asString(req.query.project);
        const observations: RawObservation[] = [];
        let nextPageToken: string | undefined;

        if (resource === 'mr-search' || resource === 'my-mrs') {
          const page = req.pageToken ?? '1';
          const search = asString(req.query.search) ?? asString(req.query.query) ?? '';
          const res = resource === 'mr-search'
            ? await port.read('gitlab.merge_requests.search', { query: search, search, page }, ctx.signal)
            : await port.read('gitlab.merge_requests.mine', { page }, ctx.signal);
          if (!res.ok) return res;
          const normalized = normalizeGitLabItems(res.value);
          for (const item of normalized.items) {
            const rec = asRecord(item);
            if (!rec) continue;
            const externalId =
              asString(rec.iid !== undefined ? String(rec.iid) : undefined) ??
              asString(rec.id !== undefined ? String(rec.id) : undefined);
            if (!externalId) continue;
            const repoPath = resolveGitLabMrRepository(rec, explicitProject);
            const locator = asString(rec.web_url);
            observations.push(Object.freeze({
              source: Object.freeze({
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'gitlab.merge-request',
                externalId: `${repoPath}:${externalId}`,
                resourceScope: repoPath,
                ...(locator ? { locator } : {})
              }),
              record: Object.freeze({ ...rec, _project: repoPath })
            }));
          }
          const checkpointTag = resource === 'mr-search' ? `mr-search:${search}` : 'my-mrs';
          return {
            ok: true,
            value: Object.freeze({
              observations: Object.freeze(observations),
              ...(normalized.nextPage ? { nextPageToken: normalized.nextPage } : {}),
              coverage: normalized.nextPage ? 'partial' : 'complete',
              ...(!normalized.nextPage ? { candidateCheckpoint: `gl:${checkpointTag}:${ctx.observedAt}` } : {})
            })
          };
        }

        if (resource === 'projects') {
          const page = req.pageToken ?? '1';
          const res = await port.read('gitlab.projects.list', { page }, ctx.signal);
          if (!res.ok) return res;
          const normalized = normalizeGitLabItems(res.value);
          for (const item of normalized.items) {
            const rec = asRecord(item);
            if (!rec) continue;
            const repoPath =
              asString(rec.path_with_namespace) ??
              asString(rec.path) ??
              asString(rec.name) ??
              (rec.id !== undefined && rec.id !== null ? `project-${String(rec.id).trim()}` : undefined);
            if (!repoPath) continue;
            const externalId = rec.id !== undefined && rec.id !== null ? String(rec.id) : repoPath;
            const locator = asString(rec.web_url);
            observations.push(Object.freeze({
              source: Object.freeze({
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'gitlab.project',
                externalId: `${repoPath}:${externalId}`,
                resourceScope: repoPath,
                ...(locator ? { locator } : {})
              }),
              record: Object.freeze({ ...rec, _project: repoPath })
            }));
          }
          return {
            ok: true,
            value: Object.freeze({
              observations: Object.freeze(observations),
              ...(normalized.nextPage ? { nextPageToken: normalized.nextPage } : {}),
              coverage: normalized.nextPage ? 'partial' : 'complete',
              ...(!normalized.nextPage ? { candidateCheckpoint: `gl:projects:${ctx.observedAt}` } : {})
            })
          };
        }

        const project = explicitProject ?? 'default';

        type GitLabTarget = Readonly<{ key: 'branches' | 'merge_requests' | 'commits'; op: string; resourceType: string }>;
        const allTargets: readonly GitLabTarget[] = [
          { key: 'branches', op: 'gitlab.branches.list', resourceType: 'gitlab.branch' },
          { key: 'merge_requests', op: 'gitlab.merge_requests.list', resourceType: 'gitlab.merge-request' },
          { key: 'commits', op: 'gitlab.commits.list', resourceType: 'gitlab.commit' }
        ];

        const isComposite = resource !== 'branches' && resource !== 'commits' && resource !== 'merge_requests';
        let targetsWithPage: Array<Readonly<{ target: GitLabTarget; page: string }>>;

        if (!isComposite) {
          const singleTarget = allTargets.find(t => t.key === resource)!;
          targetsWithPage = [{ target: singleTarget, page: req.pageToken ?? '1' }];
        } else if (req.pageToken && req.pageToken.trim().startsWith('{')) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(req.pageToken);
          } catch {
            return { ok: false, error: { code: 'cursor-invalid', message: 'Malformed GitLab composite pageToken' } };
          }
          const pageMap = asRecord(parsed);
          if (!pageMap) {
            return { ok: false, error: { code: 'cursor-invalid', message: 'Invalid GitLab composite pageToken' } };
          }
          targetsWithPage = [];
          for (const target of allTargets) {
            const targetPage = asString(pageMap[target.key]);
            if (targetPage) {
              targetsWithPage.push({ target, page: targetPage });
            }
          }
          if (targetsWithPage.length === 0) {
            return { ok: false, error: { code: 'cursor-invalid', message: 'Empty GitLab composite pageToken' } };
          }
        } else {
          const page = req.pageToken ?? '1';
          targetsWithPage = allTargets.map(target => ({ target, page }));
        }

        const pendingPages: Record<string, string> = {};

        for (const { target, page } of targetsWithPage) {
          const res = await port.read(target.op, { project, page }, ctx.signal);
          if (!res.ok) return res;
          const normalized = normalizeGitLabItems(res.value);
          if (normalized.nextPage) {
            if (!isComposite) {
              nextPageToken = normalized.nextPage;
            } else {
              pendingPages[target.key] = normalized.nextPage;
            }
          }
          for (const item of normalized.items) {
            const rec = asRecord(item);
            if (!rec) continue;
            const externalId =
              asString(rec.iid !== undefined ? String(rec.iid) : undefined) ??
              asString(rec.id !== undefined ? String(rec.id) : undefined) ??
              asString(rec.name) ??
              asString(rec.short_id);
            if (!externalId) continue;
            const commitRec = asRecord(rec.commit);
            const locator =
              asString(rec.web_url) ??
              asString(rec.webUrl) ??
              asString(rec.url) ??
              asString(commitRec?.web_url);
            observations.push(Object.freeze({
              source: Object.freeze({
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: target.resourceType,
                externalId: `${project}:${externalId}`,
                resourceScope: project,
                ...(locator ? { locator } : {})
              }),
              record: Object.freeze({ ...rec, _project: project })
            }));
          }
        }

        if (isComposite && Object.keys(pendingPages).length > 0) {
          nextPageToken = JSON.stringify(pendingPages);
        }

        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze(observations),
            ...(nextPageToken ? { nextPageToken } : {}),
            coverage: nextPageToken ? 'partial' : 'complete',
            ...(!nextPageToken ? { candidateCheckpoint: `gl:${project}:${ctx.observedAt}` } : {})
          })
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const codeActivities: CodeActivityCandidate[] = [];
        for (const obs of input.observations) {
          const rec = asRecord(obs.record);
          if (!rec) continue;
          const repository = asString(rec._project) ?? obs.source.resourceScope ?? 'unknown';

          if (obs.source.resourceType === 'gitlab.branch') {
            const branch = asString(rec.name);
            if (!branch) continue;
            const commit = asRecord(rec.commit);
            const commitSha = asString(commit?.id);
            const locator =
              obs.source.locator ??
              asString(rec.web_url) ??
              asString(rec.webUrl) ??
              asString(rec.url) ??
              asString(commit?.web_url);
            const source = locator && obs.source.locator !== locator
              ? Object.freeze({ ...obs.source, locator })
              : obs.source;
            codeActivities.push(Object.freeze({
              kind: 'code.branch',
              id: `${input.sourceInstanceId}:branch:${repository}:${branch}`,
              repository,
              branch,
              ...(commitSha ? { commitSha } : {}),
              ...(locator ? { url: locator } : {}),
              source,
              evidenceRefs: Object.freeze([`gitlab:${obs.source.sourceInstanceId}:branch:${branch}`]),
              groupKey: 'gitlab-branches'
            }));
          } else if (obs.source.resourceType === 'gitlab.commit') {
            const sha = asString(rec.id);
            if (!sha) continue;
            const message = asString(rec.message) ?? asString(rec.title);
            const authorRef = asString(rec.author_email) ?? asString(rec.author_name);
            const locator =
              obs.source.locator ??
              asString(rec.web_url) ??
              asString(rec.webUrl) ??
              asString(rec.url);
            const source = locator && obs.source.locator !== locator
              ? Object.freeze({ ...obs.source, locator })
              : obs.source;
            codeActivities.push(Object.freeze({
              kind: 'code.commit',
              id: `${input.sourceInstanceId}:commit:${repository}:${sha}`,
              repository,
              commitSha: sha,
              ...(message ? { message } : {}),
              ...(authorRef ? { authorRef } : {}),
              ...(locator ? { url: locator } : {}),
              source,
              evidenceRefs: Object.freeze([`gitlab:${obs.source.sourceInstanceId}:commit:${sha}`]),
              groupKey: 'gitlab-commits'
            }));
          } else if (obs.source.resourceType === 'gitlab.merge-request') {
            const mrRepository = asString(rec._project) ?? resolveGitLabMrRepository(rec, obs.source.resourceScope);
            const iid = rec.iid !== undefined ? String(rec.iid) : asString(rec.id !== undefined ? String(rec.id) : undefined);
            if (!iid) continue;
            const branch = asString(rec.source_branch);
            const targetBranch = asString(rec.target_branch);
            const title = asString(rec.title);
            const mergedAt = asString(rec.merged_at);
            const author = asRecord(rec.author);
            const authorRef = asString(author?.username) ?? asString(author?.name);
            const locator =
              obs.source.locator ??
              asString(rec.web_url) ??
              asString(rec.webUrl) ??
              asString(rec.url);
            const source = locator && obs.source.locator !== locator
              ? Object.freeze({ ...obs.source, locator })
              : obs.source;
            // Collect all merge/head/squash SHAs across GitLab 14..17+ variants.
            const shas = [
              asString(rec.merge_commit_sha),
              asString(rec.squash_commit_sha),
              asString(rec.sha)
            ].filter((v): v is string => v !== undefined);
            const uniqueShas = [...new Set(shas)];
            codeActivities.push(Object.freeze({
              kind: 'code.merge-request',
              id: `${input.sourceInstanceId}:mr:${mrRepository}:${iid}`,
              repository: mrRepository,
              ...(branch ? { branch } : {}),
              ...(targetBranch ? { targetBranch } : {}),
              ...(uniqueShas[0] ? { commitSha: uniqueShas[0] } : {}),
              ...(uniqueShas.length > 0 ? { mergedCommitShas: Object.freeze(uniqueShas) } : {}),
              ...(title ? { title } : {}),
              ...(mergedAt ? { mergedAt } : {}),
              ...(authorRef ? { authorRef } : {}),
              ...(locator ? { url: locator } : {}),
              source,
              evidenceRefs: Object.freeze([`gitlab:${obs.source.sourceInstanceId}:mr:${iid}`]),
              groupKey: 'gitlab-merge-requests'
            }));
          }
        }
        return Object.freeze({ codeActivities: Object.freeze(codeActivities) });
      }
    })
  });
}
