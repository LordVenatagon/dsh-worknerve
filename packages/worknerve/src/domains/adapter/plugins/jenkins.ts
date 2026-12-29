import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type DeliveryRecordCandidate,
  type RawObservation,
  type SemanticMapper,
  type SourceConnector
} from '@worknerve/contracts/adapter-sdk';

type JsonRecord = Readonly<Record<string, unknown>>;

const SECRET_PARAM_KEY = /(?:password|passwd|secret|token|apikey|api_key|private_key|credential|cookie)/i;

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function normalizeGitBranch(raw: string): string {
  return raw
    .replace(/^refs\/remotes\/origin\//, '')
    .replace(/^refs\/heads\//, '')
    .replace(/^origin\//, '')
    .trim();
}

function mapJenkinsStatus(building: unknown, result: unknown): DeliveryRecordCandidate['status'] {
  if (building === true) return 'running';
  if (result === 'SUCCESS') return 'succeeded';
  if (result === 'FAILURE' || result === 'UNSTABLE') return 'failed';
  if (result === 'ABORTED') return 'aborted';
  return 'unknown';
}

function extractJenkinsActions(actions: unknown): Readonly<{
  branch?: string;
  commitSha?: string;
  buildParams?: Readonly<Record<string, string>>;
}> {
  if (!Array.isArray(actions)) return {};
  let branch: string | undefined;
  let commitSha: string | undefined;
  const params: Record<string, string> = {};

  for (const rawAction of actions) {
    const action = asRecord(rawAction);
    if (!action) continue;

    // Git Plugin BuildData (works across Jenkins 2.2xx .. 2.4xx+)
    const lastBuilt = asRecord(action.lastBuiltRevision);
    if (lastBuilt) {
      if (!commitSha) commitSha = asString(lastBuilt.SHA1);
      if (!branch && Array.isArray(lastBuilt.branch)) {
        for (const br of lastBuilt.branch) {
          const name = asString(asRecord(br)?.name);
          if (name) {
            branch = normalizeGitBranch(name);
            break;
          }
        }
      }
    }

    // ParametersAction (filter out secret parameter names strictly!)
    if (Array.isArray(action.parameters)) {
      for (const rawParam of action.parameters) {
        const param = asRecord(rawParam);
        const name = asString(param?.name);
        if (!name || SECRET_PARAM_KEY.test(name)) continue;
        const val = param?.value;
        if (typeof val === 'string' && val.trim().length > 0) params[name] = val.trim();
        else if (typeof val === 'number' || typeof val === 'boolean') params[name] = String(val);
      }
    }
  }

  // Graceful fallback for older/minimal Jenkins builds lacking Git BuildData
  if (!branch) {
    const paramBranch = params.GIT_BRANCH ?? params.BRANCH ?? params.BRANCH_NAME ?? params.branch;
    if (paramBranch) branch = normalizeGitBranch(paramBranch);
  }
  if (!commitSha) {
    commitSha = params.GIT_COMMIT ?? params.COMMIT_SHA;
  }

  return Object.freeze({
    ...(branch ? { branch } : {}),
    ...(commitSha ? { commitSha } : {}),
    ...(Object.keys(params).length > 0 ? { buildParams: Object.freeze(params) } : {})
  });
}

/**
 * Official public multi-instance Jenkins Remote JSON API read-only plugin (ADR-0005 Step 2).
 * One plugin cleanly binds N independent Jenkins instances (e.g. jenkins-sit,
 * jenkins-prod, jenkins-pay), uses narrow `tree=` queries, probes server
 * version via check(), and gracefully degrades across Jenkins/Git-Plugin versions.
 */
export function createJenkinsPlugin(): AdapterPlugin {
  return Object.freeze({
    manifest: Object.freeze({
      pluginId: 'public.jenkins',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['token', 'public'] as const),
      operations: Object.freeze([
        { key: 'jenkins.info.read', method: 'GET' as const, readOnly: true as const, description: 'Probe Jenkins version and jobs' },
        { key: 'jenkins.jobs.list', method: 'GET' as const, readOnly: true as const, description: 'Discover accessible Jenkins jobs' },
        { key: 'jenkins.job.builds.list', method: 'GET' as const, readOnly: true as const, description: 'Read job builds with narrow tree projection' }
      ]),
      capabilities: Object.freeze([
        {
          key: 'deployments.read',
          streamKey: 'jenkins-builds',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: 'jenkins-json/1',
          operationKeys: Object.freeze(['jenkins.info.read', 'jenkins.jobs.list', 'jenkins.job.builds.list'])
        }
      ]),
      mapperVersion: 'jenkins-json-map/1'
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const res = await port.read('jenkins.info.read', {}, ctx.signal);
        if (!res.ok) return res;
        const payload = asRecord(res.value);
        const headers = asRecord(payload?.headers);
        const data = asRecord(payload?.data) ?? payload;
        const serverVersion = asString(headers?.['x-jenkins']) ?? asString(data?.version);
        const limitations: string[] = [];
        if (!serverVersion) limitations.push('jenkins-version-header-missing');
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
        const explicitJob = asString(req.query.job);
        const explicitJobs = Array.isArray(req.query.jobs)
          ? req.query.jobs.map(j => asString(j)).filter((j): j is string => Boolean(j))
          : [];
        const environment = asString(req.query.environment);

        let targetJobs: string[];
        let autoDiscovered = false;
        if (explicitJob) {
          targetJobs = [explicitJob];
        } else if (explicitJobs.length > 0) {
          targetJobs = [...new Set(explicitJobs)];
        } else {
          autoDiscovered = true;
          let jobsRes = await port.read('jenkins.jobs.list', {}, ctx.signal);
          if (!jobsRes.ok && (jobsRes.error.code === 'forbidden' || jobsRes.error.code === 'unsupported')) {
            jobsRes = await port.read('jenkins.info.read', {}, ctx.signal);
          }
          if (!jobsRes.ok) return jobsRes;
          const jobsPayload = asRecord(jobsRes.value);
          const jobsData = asRecord(jobsPayload?.data) ?? jobsPayload;
          const rawJobs = Array.isArray(jobsData?.jobs) ? jobsData.jobs : [];
          const maxJobs = typeof req.query.maxJobs === 'number' && req.query.maxJobs > 0
            ? Math.min(50, Math.floor(req.query.maxJobs))
            : 20;
          const discovered: string[] = [];
          for (const rawJob of rawJobs) {
            const name = asString(asRecord(rawJob)?.name);
            if (name && !discovered.includes(name)) {
              discovered.push(name);
              if (discovered.length >= maxJobs) break;
            }
          }
          targetJobs = discovered;
        }

        if (targetJobs.length === 0) {
          return {
            ok: true,
            value: Object.freeze({
              observations: Object.freeze([]),
              coverage: 'complete',
              candidateCheckpoint: `jk:${ctx.sourceInstanceId}:empty:0`
            })
          };
        }

        const observations: RawObservation[] = [];
        const maxBuildByJob = new Map<string, number>();

        for (const jobName of targetJobs) {
          const res = await port.read('jenkins.job.builds.list', { job: jobName }, ctx.signal);
          if (!res.ok) {
            if (
              autoDiscovered &&
              targetJobs.length > 1 &&
              (res.error.code === 'not-found' || res.error.code === 'forbidden')
            ) {
              continue;
            }
            return res;
          }
          const payload = asRecord(res.value);
          const data = asRecord(payload?.data) ?? payload;
          const builds = Array.isArray(data?.builds) ? data.builds : [];
          let maxBuildNumber = 0;

          for (const item of builds) {
            const rec = asRecord(item);
            if (!rec || typeof rec.number !== 'number' || !Number.isSafeInteger(rec.number)) continue;
            if (rec.number > maxBuildNumber) maxBuildNumber = rec.number;
            const locator = asString(rec.url) ?? asString(rec.webUrl) ?? asString(rec.web_url);
            observations.push(Object.freeze({
              source: Object.freeze({
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'jenkins.build',
                externalId: `${jobName}#${rec.number}`,
                resourceScope: jobName,
                revision: String(rec.number),
                ...(locator ? { locator } : {})
              }),
              record: Object.freeze({ ...rec, _jobName: jobName, ...(environment ? { _environment: environment } : {}) })
            }));
          }
          maxBuildByJob.set(jobName, maxBuildNumber);
        }

        const candidateCheckpoint = targetJobs.length === 1
          ? `jk:${ctx.sourceInstanceId}:${targetJobs[0]}:${maxBuildByJob.get(targetJobs[0]!) ?? 0}`
          : `jk:${ctx.sourceInstanceId}:${targetJobs.map(j => `${j}@${maxBuildByJob.get(j) ?? 0}`).join(',')}`;

        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze(observations),
            coverage: 'complete',
            candidateCheckpoint
          })
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const deliveryRecords: DeliveryRecordCandidate[] = [];
        const diagnostics: { code: string; message: string; groupKey?: string }[] = [];

        for (const obs of input.observations) {
          const rec = asRecord(obs.record);
          if (!rec || typeof rec.number !== 'number') continue;
          const jobName = asString(rec._jobName) ?? obs.source.resourceScope ?? 'unknown-job';
          const environment = asString(rec._environment);
          const extracted = extractJenkinsActions(rec.actions);
          if (!extracted.commitSha && extracted.branch) {
            diagnostics.push(Object.freeze({
              code: 'jenkins-commit-sha-missing-degraded-to-branch',
              message: `${input.sourceInstanceId}:${jobName}#${rec.number} lacks commitSha; using branch clue only`,
              groupKey: 'jenkins-delivery'
            }));
          }
          const observedAt = typeof rec.timestamp === 'number' && Number.isFinite(rec.timestamp)
            ? new Date(rec.timestamp).toISOString()
            : input.observedAt;
          const locator =
            obs.source.locator ??
            asString(rec.url) ??
            asString(rec.webUrl) ??
            asString(rec.web_url);
          const source = locator && obs.source.locator !== locator
            ? Object.freeze({ ...obs.source, locator })
            : obs.source;

          deliveryRecords.push(Object.freeze({
            kind: 'delivery.build',
            id: `${input.sourceInstanceId}:${jobName}#${rec.number}`,
            jobName,
            ...(environment ? { environment } : {}),
            status: mapJenkinsStatus(rec.building, rec.result),
            ...(extracted.branch ? { branch: extracted.branch } : {}),
            ...(extracted.commitSha ? { commitSha: extracted.commitSha } : {}),
            ...(extracted.buildParams ? { buildParams: extracted.buildParams } : {}),
            ...(locator ? { url: locator } : {}),
            observedAt,
            source,
            evidenceRefs: Object.freeze([`jenkins:${input.sourceInstanceId}:${jobName}#${rec.number}`]),
            groupKey: 'jenkins-delivery'
          }));
        }

        return Object.freeze({
          deliveryRecords: Object.freeze(deliveryRecords),
          ...(diagnostics.length > 0 ? { diagnostics: Object.freeze(diagnostics) } : {})
        });
      }
    })
  });
}
