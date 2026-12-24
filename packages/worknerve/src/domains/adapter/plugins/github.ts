import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type CodeActivityCandidate,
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

/**
 * Official public GitHub plugin aligned to the open Adapter SDK (ADR-0005 Step 2).
 * Preserves the existing local `gh` CLI read-only broker strategy while exposing
 * the same check()/readPage()/mapper contract as GitLab, Jenkins, and iCalendar.
 */
export function createGitHubPlugin(): AdapterPlugin {
  return Object.freeze({
    manifest: Object.freeze({
      pluginId: 'public.github',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['token', 'public'] as const),
      operations: Object.freeze([
        { key: 'github.cli.check', method: 'CUSTOM_READ' as const, readOnly: true as const, description: 'Verify local gh CLI login identity without managing CLI installation' },
        { key: 'github.repository.read', method: 'GRAPHQL' as const, readOnly: true as const, description: 'Read authorized GitHub issues and PRs' }
      ]),
      capabilities: Object.freeze([
        {
          key: 'requirements.read',
          streamKey: 'github-issues',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: 'github-repo/1',
          operationKeys: Object.freeze(['github.cli.check', 'github.repository.read'])
        },
        {
          key: 'code.read',
          streamKey: 'github-pulls',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: 'github-repo/1',
          operationKeys: Object.freeze(['github.cli.check', 'github.repository.read'])
        }
      ]),
      mapperVersion: 'github-sdk-map/1'
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const res = await port.read('github.cli.check', {}, ctx.signal);
        if (!res.ok) return res;
        const data = asRecord(res.value);
        const accountRef = asString(data?.login);
        const serverVersion = asString(data?.cliVersion);
        if (!accountRef) {
          return { ok: false, error: { code: 'unauthenticated', message: 'Local gh CLI account identity unavailable' } };
        }
        return {
          ok: true,
          value: Object.freeze({
            status: 'ok',
            accountRef,
            ...(serverVersion ? { serverVersion } : {})
          })
        };
      },
      async readPage(ctx, req, port) {
        const res = await port.read('github.repository.read', req.query, ctx.signal);
        if (!res.ok) return res;
        const data = asRecord(res.value);
        const repo = asString(data?.repo) ?? 'unknown-repo';
        const observations: RawObservation[] = [];

        if (Array.isArray(data?.issues)) {
          for (const issue of data.issues) {
            const rec = asRecord(issue);
            if (!rec || typeof rec.number !== 'number') continue;
            observations.push(Object.freeze({
              source: Object.freeze({
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'github.issue',
                externalId: `${repo}#${rec.number}`,
                resourceScope: repo
              }),
              record: Object.freeze({ ...rec, _repo: repo })
            }));
          }
        }
        if (Array.isArray(data?.pulls)) {
          for (const pull of data.pulls) {
            const rec = asRecord(pull);
            if (!rec || typeof rec.number !== 'number') continue;
            observations.push(Object.freeze({
              source: Object.freeze({
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'github.pull',
                externalId: `${repo}!${rec.number}`,
                resourceScope: repo
              }),
              record: Object.freeze({ ...rec, _repo: repo })
            }));
          }
        }

        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze(observations),
            coverage: 'complete',
            candidateCheckpoint: `gh:${repo}:${ctx.observedAt}`
          })
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const requirements: RequirementCandidate[] = [];
        const codeActivities: CodeActivityCandidate[] = [];

        for (const obs of input.observations) {
          const rec = asRecord(obs.record);
          if (!rec) continue;
          const repo = asString(rec._repo) ?? obs.source.resourceScope ?? 'unknown-repo';

          if (obs.source.resourceType === 'github.issue') {
            const num = typeof rec.number === 'number' ? rec.number : undefined;
            const title = asString(rec.title);
            if (num === undefined || !title) continue;
            const state = asString(rec.state) ?? 'UNKNOWN';
            const completion = state === 'CLOSED'
              ? (asString(rec.reason) === 'NOT_PLANNED' ? 'cancelled' : 'complete')
              : state === 'OPEN' ? 'not-complete' : 'unknown';
            requirements.push(Object.freeze({
              kind: 'work.requirement',
              id: `${input.sourceInstanceId}:issue:${num}`,
              displayId: `#${num}`,
              title,
              state: Object.freeze({ completion, sourceState: state }),
              ...(asString(rec.plannedDate) ? { plannedDate: asString(rec.plannedDate) } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`github:${repo}#${num}`]),
              groupKey: 'github-issues'
            }));
          } else if (obs.source.resourceType === 'github.pull') {
            const num = typeof rec.number === 'number' ? rec.number : undefined;
            if (num === undefined) continue;
            const shas = [asString(rec.headSha), asString(rec.mergeCommitSha)].filter((s): s is string => s !== undefined);
            codeActivities.push(Object.freeze({
              kind: 'code.merge-request',
              id: `${input.sourceInstanceId}:pr:${num}`,
              repository: repo,
              ...(asString(rec.branch) ? { branch: asString(rec.branch) } : {}),
              ...(asString(rec.targetBranch) ? { targetBranch: asString(rec.targetBranch) } : {}),
              ...(shas[0] ? { commitSha: shas[0] } : {}),
              ...(shas.length > 0 ? { mergedCommitShas: Object.freeze([...new Set(shas)]) } : {}),
              ...(asString(rec.title) ? { title: asString(rec.title) } : {}),
              ...(asString(rec.mergedAt) ? { mergedAt: asString(rec.mergedAt) } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`github:${repo}!${num}`]),
              groupKey: 'github-pulls'
            }));
          }
        }

        return Object.freeze({
          ...(requirements.length > 0 ? { requirements: Object.freeze(requirements) } : {}),
          ...(codeActivities.length > 0 ? { codeActivities: Object.freeze(codeActivities) } : {})
        });
      }
    })
  });
}
