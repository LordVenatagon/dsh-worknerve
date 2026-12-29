import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  createCorrelationEngine,
  shouldOverwriteEntity
} from '../../packages/worknerve/src/domains/adapter/correlation-engine.ts';
import { validateAndMapNextGenObservation } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';
import {
  computeManifestDigest,
  openPersistentAdapterFoundation,
  projectEnterpriseToNextGen
} from '../../packages/worknerve/src/index.ts';
import {
  createEnterpriseWorkshopHost,
  enterpriseBasePath
} from '../../packages/dsh-plugin/src/backend/enterprise-workshop-host.ts';

function createHostHarness(tempRoot, options = {}) {
  const dataDir = join(tempRoot, 'state');
  const skillsDir = join(tempRoot, 'skills');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(skillsDir, { recursive: true });

  const routes = new Map();
  const disposers = [];

  const ipc = {
    connected: () => true,
    onMessage: () => {},
    offMessage: () => {},
    send: () => {}
  };

  const ctx = {
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') disposers.push(cleanup);
    },
    provide() {},
    inject() {},
    connection: {
      admit() {
        return { peer: { principal: { kind: 'owner', id: 'owner-sync-test' } } };
      }
    },
    webServer: {
      register(spec) {
        routes.set(spec.path, spec.handler);
        return () => routes.delete(spec.path);
      }
    },
    tools: { register() {} },
    llm: { listProviders: () => [], registerAdapter() {} }
  };

  const businessDbPath = join(dataDir, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(dataDir, 'personal-credentials.sqlite');

  const host = createEnterpriseWorkshopHost({
    businessDbPath,
    credentialDbPath,
    skillsDir,
    defaultSubject: options.defaultSubject ?? 'alice',
    llmMode: 'live',
    syncIntervalSec: options.syncIntervalSec ?? 0,
    plugins: options.plugins ?? [],
    ...(options.nowIso ? { nowIso: options.nowIso } : {}),
    ...(options.openFoundation ? { openFoundation: options.openFoundation } : {}),
    ipc,
    log: () => {}
  });

  async function requestJson(method, pathWithQuery, body, extraHeaders = {}) {
    const parsed = new URL(pathWithQuery, 'http://127.0.0.1:43110');
    const handler = routes.get(parsed.pathname);
    assert.ok(handler, `Expected registered route for ${parsed.pathname}`);

    const payloadBuf = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : undefined;
    const req = {
      method,
      url: `${parsed.pathname}${parsed.search}`,
      headers: {
        host: '127.0.0.1:43110',
        origin: 'http://127.0.0.1:43110',
        'sec-fetch-site': 'same-origin',
        ...(method === 'POST' || method === 'DELETE' ? { 'x-worknerve-owner-action': '1' } : {}),
        ...(payloadBuf ? { 'content-type': 'application/json' } : {}),
        ...extraHeaders
      },
      async *[Symbol.asyncIterator]() {
        if (payloadBuf) yield payloadBuf;
      }
    };

    let statusCode = 200;
    let rawBody = '';
    const res = {
      destroyed: false,
      writableEnded: false,
      writeHead(code) {
        statusCode = code;
      },
      write(chunk) {
        rawBody += String(chunk);
      },
      end(chunk) {
        if (chunk !== undefined) rawBody += String(chunk);
        this.writableEnded = true;
      },
      once() {}
    };

    await handler(req, res);
    return {
      status: statusCode,
      rawText: rawBody,
      json: rawBody ? JSON.parse(rawBody) : null
    };
  }

  return {
    businessDbPath,
    credentialDbPath,
    async start() {
      const bridge = await host.apply(ctx, { suppressReadyLog: true });
      return {
        bridge,
        requestJson,
        async dispose() {
          for (const dispose of disposers.splice(0).reverse()) {
            try {
              dispose();
            } catch {
              /* ignore cleanup errors */
            }
          }
        }
      };
    }
  };
}

function buildManifest(packageId, plugins, topology) {
  return {
    formatVersion: '1',
    packageId,
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: plugins.map(p => ({
      pluginId: p.manifest.pluginId,
      pluginVersion: p.manifest.pluginVersion
    })),
    topology,
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['sync-temporal-engine-test']
  };
}

test('Multi-page nextPageToken pagination persists final checkpoint, switches 2nd run to incremental mode, and auto-recovers from cursor-invalid via baseline fallback', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-sync-pagination-'));
  let currentNowMs = Date.parse('2026-12-25T08:00:00Z');
  const nowIso = () => new Date(currentNowMs).toISOString();

  const observedRequests = [];
  let serverPhase = 'initial-3-pages';

  const pagedPortalPlugin = {
    manifest: {
      pluginId: 'enterprise.paged-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public'],
      operations: [
        { key: 'paged.requirements.read', method: 'GET', readOnly: true, description: 'Read paged requirements' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'paged-reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'paged/1',
          operationKeys: ['paged.requirements.read']
        }
      ],
      mapperVersion: 'paged-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok', serverVersion: '1.0' } };
      },
      async readPage(ctx, req) {
        observedRequests.push({
          mode: req.mode,
          checkpoint: req.checkpoint ?? null,
          pageToken: req.pageToken ?? null
        });

        if (serverPhase === 'initial-3-pages') {
          assert.equal(req.mode, 'baseline');
          const token = req.pageToken ?? 'p1';
          if (token === 'p1') {
            return {
              ok: true,
              value: {
                observations: [
                  {
                    source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-01', revision: '1' },
                    record: { id: 'req-01', displayId: 'REQ-01', title: 'Page 1 Req A' }
                  },
                  {
                    source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-02', revision: '1' },
                    record: { id: 'req-02', displayId: 'REQ-02', title: 'Page 1 Req B' }
                  }
                ],
                nextPageToken: 'p2',
                coverage: 'partial',
                // Even if a connector emits an early checkpoint on page 1, only the final page cursor commits.
                candidateCheckpoint: 'premature-page1-cursor'
              }
            };
          }
          if (token === 'p2') {
            return {
              ok: true,
              value: {
                observations: [
                  {
                    source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-03', revision: '1' },
                    record: { id: 'req-03', displayId: 'REQ-03', title: 'Page 2 Req C' }
                  },
                  {
                    source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-04', revision: '1' },
                    record: { id: 'req-04', displayId: 'REQ-04', title: 'Page 2 Req D' }
                  }
                ],
                nextPageToken: 'p3',
                coverage: 'partial'
              }
            };
          }
          return {
            ok: true,
            value: {
              observations: [
                {
                  source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-05', revision: '1' },
                  record: { id: 'req-05', displayId: 'REQ-05', title: 'Page 3 Req E' }
                }
              ],
              coverage: 'complete',
              candidateCheckpoint: 'cursor-baseline-v1'
            }
          };
        }

        if (serverPhase === 'incremental-delta') {
          assert.equal(req.mode, 'incremental');
          assert.equal(req.checkpoint, 'cursor-baseline-v1');
          return {
            ok: true,
            value: {
              observations: [
                {
                  source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-06', revision: '2' },
                  record: { id: 'req-06', displayId: 'REQ-06', title: 'Incremental Delta Req F' }
                }
              ],
              coverage: 'complete',
              candidateCheckpoint: 'cursor-inc-v2'
            }
          };
        }

        if (serverPhase === 'cursor-expired') {
          if (req.mode === 'incremental') {
            return {
              ok: false,
              error: { code: 'cursor-invalid', message: 'Upstream cursor-inc-v2 expired after retention window' }
            };
          }
          // Automatic fallback to baseline without stale checkpoint!
          assert.equal(req.mode, 'baseline');
          assert.equal(req.checkpoint, undefined);
          const token = req.pageToken ?? 'rebuild-1';
          if (token === 'rebuild-1') {
            return {
              ok: true,
              value: {
                observations: [
                  {
                    source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-01', revision: '3' },
                    record: { id: 'req-01', displayId: 'REQ-01', title: 'Rebuilt Req A' }
                  }
                ],
                nextPageToken: 'rebuild-2',
                coverage: 'partial'
              }
            };
          }
          return {
            ok: true,
            value: {
              observations: [
                {
                  source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'REQ-07', revision: '3' },
                  record: { id: 'req-07', displayId: 'REQ-07', title: 'Rebuilt Req G' }
                }
              ],
              coverage: 'complete',
              candidateCheckpoint: 'cursor-rebuilt-v3'
            }
          };
        }

        return { ok: false, error: { code: 'invalid-data', message: `Unexpected phase ${serverPhase}` } };
      }
    },
    mapper: {
      map(input) {
        return {
          requirements: input.observations.map(obs => ({
            kind: 'work.requirement',
            id: obs.record.id,
            displayId: obs.record.displayId,
            title: obs.record.title,
            state: { phase: 'implementation', completion: 'not-complete', sourceState: 'OPEN' },
            plannedDate: '2026-12-30',
            source: obs.source,
            evidenceRefs: [`ev-${obs.record.id}`],
            groupKey: 'core'
          }))
        };
      }
    }
  };

  const harness = createHostHarness(tempRoot, {
    plugins: [pagedPortalPlugin],
    nowIso
  });
  const { bridge, requestJson, dispose } = await harness.start();

  try {
    const manifest = buildManifest('corp.sync.pagination', [pagedPortalPlugin], [
      {
        instanceId: 'portal-paged',
        sourceInstanceId: 'portal-paged',
        pluginId: 'enterprise.paged-portal',
        pluginVersion: '1.0.0',
        label: '分页需求源',
        authMode: 'public',
        allowedHosts: ['127.0.0.1'],
        allowedOperations: ['paged.requirements.read'],
        scopeConfig: { baseUrl: 'http://127.0.0.1' }
      }
    ]);
    const digest = await computeManifestDigest(manifest);
    const manifestPath = join(tempRoot, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    bridge.grantSubject('alice');
    const approveRes = await requestJson('POST', `${enterpriseBasePath}/approve-package`, {
      manifestPath,
      approvedDigest: digest,
      approvedBy: 'owner:alice',
      packageAsPlugin: false,
      registerInProfile: false
    });
    assert.equal(approveRes.status, 200);

    // 1) Run 1: 3-page baseline pagination
    const sync1 = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      {},
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(sync1.status, 200);
    assert.equal(sync1.json.ok, true);
    assert.equal(sync1.json.data.allOk, true);
    assert.deepEqual(observedRequests, [
      { mode: 'baseline', checkpoint: null, pageToken: null },
      { mode: 'baseline', checkpoint: null, pageToken: 'p2' },
      { mode: 'baseline', checkpoint: null, pageToken: 'p3' }
    ]);

    const unit1 = sync1.json.data.results[0];
    assert.equal(unit1.mode, 'baseline');
    assert.equal(unit1.pagesRead, 3);
    assert.equal(unit1.counts.requirements, 5);
    assert.equal(unit1.candidateCheckpoint, 'cursor-baseline-v1');
    assert.equal(sync1.json.data.summary.requirements, 5);
    assert.equal(sync1.json.data.checkpoints.length, 1);
    assert.equal(sync1.json.data.checkpoints[0].cursor, 'cursor-baseline-v1');

    // 2) Run 2: Automatic switch to mode='incremental' with saved checkpoint
    observedRequests.length = 0;
    serverPhase = 'incremental-delta';
    currentNowMs += 180_000;

    const sync2 = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      {},
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(sync2.status, 200);
    assert.equal(sync2.json.data.allOk, true);
    assert.deepEqual(observedRequests, [
      { mode: 'incremental', checkpoint: 'cursor-baseline-v1', pageToken: null }
    ]);
    assert.equal(sync2.json.data.results[0].mode, 'incremental');
    assert.equal(sync2.json.data.results[0].counts.requirements, 1);
    assert.equal(sync2.json.data.summary.requirements, 6);
    assert.equal(sync2.json.data.checkpoints[0].cursor, 'cursor-inc-v2');

    // 3) Run 3: cursor-invalid triggers automatic fallback to fresh multi-page baseline & rebuilds cursor
    observedRequests.length = 0;
    serverPhase = 'cursor-expired';
    currentNowMs += 180_000;

    const sync3 = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      { reconcileBaseline: true },
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(sync3.status, 200);
    assert.equal(sync3.json.data.allOk, true);
    assert.deepEqual(observedRequests, [
      { mode: 'incremental', checkpoint: 'cursor-inc-v2', pageToken: null },
      { mode: 'baseline', checkpoint: null, pageToken: null },
      { mode: 'baseline', checkpoint: null, pageToken: 'rebuild-2' }
    ]);
    const unit3 = sync3.json.data.results[0];
    assert.equal(unit3.mode, 'baseline');
    assert.equal(unit3.cursorFallback, true);
    assert.equal(unit3.pagesRead, 2);
    assert.equal(unit3.candidateCheckpoint, 'cursor-rebuilt-v3');
    assert.equal(sync3.json.data.checkpoints[0].cursor, 'cursor-rebuilt-v3');
    // Because reconcileBaseline: true ran across both pages of the rebuilt baseline,
    // only REQ-01 (page 1) and REQ-07 (page 2) remain (REQ-02..06 pruned cleanly without losing page 1!).
    assert.equal(sync3.json.data.summary.requirements, 2);
    const proj = bridge.projectNextGen('alice');
    assert.equal(proj.ok, true);
    assert.deepEqual(
      proj.projection.snapshot.requirements.map(r => r.id).sort(),
      ['REQ-01', 'REQ-07']
    );
  } finally {
    await dispose();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Calendar replace-window mode, 30-min calendar cadence vs 120s source cadence, bounded exponential backoff, force/credential bypass, and /status + /capabilities telemetry', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-sync-cadence-backoff-'));
  let currentNowMs = Date.parse('2026-12-25T09:00:00Z');
  const nowIso = () => new Date(currentNowMs).toISOString();

  const callLog = {
    calendar: [],
    portal: [],
    ci: []
  };
  let ciMode = 'transient-outage';
  let calendarWindowEpoch = 1;

  const calendarPlugin = {
    manifest: {
      pluginId: 'enterprise.mock-cal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public'],
      operations: [{ key: 'cal.window.read', method: 'ICAL', readOnly: true }],
      capabilities: [
        {
          key: 'calendar.read',
          streamKey: 'cal-stream',
          dependsOn: [],
          modes: ['replace-window'],
          cursorContractVersion: 'cal/1',
          operationKeys: ['cal.window.read']
        }
      ],
      mapperVersion: 'cal-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok' } };
      },
      async readPage(ctx, req) {
        callLog.calendar.push({ mode: req.mode, at: nowIso() });
        const winId = calendarWindowEpoch === 1 ? '2026-H1' : '2026-H2';
        const holidayDate = calendarWindowEpoch === 1 ? '2026-05-01' : '2026-10-01';
        return {
          ok: true,
          value: {
            observations: [
              {
                source: {
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'ical.window',
                  externalId: winId,
                  revision: String(calendarWindowEpoch)
                },
                record: { winId, holidayDate, revision: calendarWindowEpoch }
              }
            ],
            coverage: 'complete',
            candidateCheckpoint: `cal-cp-${calendarWindowEpoch}`
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          calendars: input.observations.map(obs => ({
            kind: 'calendar.window',
            id: `${input.sourceInstanceId}:${obs.record.winId}`,
            calendarRole: 'public-statutory',
            businessTimeZone: 'Asia/Singapore',
            from: '2026-01-01',
            through: '2026-12-31',
            mode: 'replace-window',
            coverage: 'complete',
            revision: obs.record.revision,
            observedAt: input.observedAt,
            days: [{ date: obs.record.holidayDate, kind: 'holiday', label: `假期-${obs.record.winId}` }],
            source: obs.source,
            groupKey: 'calendar-window'
          }))
        };
      }
    }
  };

  const portalPlugin = {
    manifest: {
      pluginId: 'enterprise.mock-reqs',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [{ key: 'reqs.list', method: 'GET', readOnly: true }],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'reqs-stream',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'reqs/1',
          operationKeys: ['reqs.list']
        }
      ],
      mapperVersion: 'reqs-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok' } };
      },
      async readPage(ctx, req) {
        callLog.portal.push({ mode: req.mode, checkpoint: req.checkpoint ?? null, at: nowIso() });
        return {
          ok: true,
          value: {
            observations: [
              {
                source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'req', externalId: 'PAY-1', revision: '1' },
                record: { id: 'pay-1', displayId: 'PAY-1', title: '支付清算主线' }
              }
            ],
            coverage: 'complete',
            candidateCheckpoint: `reqs-cp-${callLog.portal.length}`
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          requirements: input.observations.map(obs => ({
            kind: 'work.requirement',
            id: obs.record.id,
            displayId: obs.record.displayId,
            title: obs.record.title,
            state: { phase: 'implementation', completion: 'not-complete', sourceState: 'IN_DEV' },
            plannedDate: '2026-12-28',
            source: obs.source,
            evidenceRefs: ['ev-pay-1'],
            groupKey: 'payments'
          }))
        };
      }
    }
  };

  const ciPlugin = {
    manifest: {
      pluginId: 'enterprise.mock-ci',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [{ key: 'ci.builds.list', method: 'GET', readOnly: true }],
      capabilities: [
        {
          key: 'deployments.read',
          streamKey: 'ci-stream',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'ci/1',
          operationKeys: ['ci.builds.list']
        }
      ],
      mapperVersion: 'ci-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok' } };
      },
      async readPage(ctx, req) {
        callLog.ci.push({ mode: req.mode, at: nowIso() });
        if (ciMode === 'transient-outage') {
          return { ok: false, error: { code: 'transient', message: 'HTTP 503 CI offline' } };
        }
        if (ciMode === 'unauthenticated') {
          return { ok: false, error: { code: 'unauthenticated', message: 'HTTP 401 token expired' } };
        }
        return {
          ok: true,
          value: {
            observations: [
              {
                source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'build', externalId: '42', revision: '42' },
                record: { id: 'build-42', jobName: 'pay-sit', status: 'succeeded', observedAt: nowIso() }
              }
            ],
            coverage: 'complete',
            candidateCheckpoint: 'ci-cp-42'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          deliveryRecords: input.observations.map(obs => ({
            kind: 'delivery.build',
            id: obs.record.id,
            jobName: obs.record.jobName,
            status: obs.record.status,
            observedAt: obs.record.observedAt,
            source: obs.source,
            evidenceRefs: ['ev-b42'],
            groupKey: 'ci'
          }))
        };
      }
    }
  };

  const harness = createHostHarness(tempRoot, {
    plugins: [calendarPlugin, portalPlugin, ciPlugin],
    nowIso
  });
  const { bridge, requestJson, dispose } = await harness.start();

  try {
    const manifest = buildManifest(
      'corp.sync.cadence',
      [calendarPlugin, portalPlugin, ciPlugin],
      [
        {
          instanceId: 'cal-corp',
          sourceInstanceId: 'cal-corp',
          pluginId: 'enterprise.mock-cal',
          pluginVersion: '1.0.0',
          label: '法定与封网日历',
          authMode: 'public',
          allowedHosts: ['127.0.0.1'],
          allowedOperations: ['cal.window.read'],
          scopeConfig: { baseUrl: 'http://127.0.0.1' }
        },
        {
          instanceId: 'portal-main',
          sourceInstanceId: 'portal-main',
          pluginId: 'enterprise.mock-reqs',
          pluginVersion: '1.0.0',
          label: '需求门户',
          authMode: 'token',
          allowedHosts: ['127.0.0.1'],
          allowedOperations: ['reqs.list'],
          scopeConfig: { baseUrl: 'http://127.0.0.1' }
        },
        {
          instanceId: 'ci-flaky',
          sourceInstanceId: 'ci-flaky',
          pluginId: 'enterprise.mock-ci',
          pluginVersion: '1.0.0',
          label: 'CI 构建服务',
          authMode: 'token',
          allowedHosts: ['127.0.0.1'],
          allowedOperations: ['ci.builds.list'],
          scopeConfig: { baseUrl: 'http://127.0.0.1' }
        }
      ]
    );
    const digest = await computeManifestDigest(manifest);
    const manifestPath = join(tempRoot, 'cadence-manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    bridge.grantSubject('alice');
    assert.equal(
      (
        await requestJson('POST', `${enterpriseBasePath}/approve-package`, {
          manifestPath,
          approvedDigest: digest,
          approvedBy: 'owner:alice',
          packageAsPlugin: false,
          registerInProfile: false
        })
      ).status,
      200
    );

    await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/credential`,
      { sourceInstanceId: 'portal-main', mode: 'token', secret: 'tok-portal-1', autoSync: false },
      { 'x-worknerve-owner-action': '1' }
    );
    await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/credential`,
      { sourceInstanceId: 'ci-flaky', mode: 'token', secret: 'tok-ci-1', autoSync: false },
      { 'x-worknerve-owner-action': '1' }
    );

    // Tick 1 (T = 0s): Initial scheduled sync
    const t0 = currentNowMs;
    const tick1 = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      { force: false },
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(tick1.status, 200);
    assert.equal(callLog.calendar.length, 1);
    assert.equal(callLog.calendar[0].mode, 'replace-window', 'calendar.read MUST use mode=replace-window');
    assert.equal(callLog.portal.length, 1);
    assert.equal(callLog.portal[0].mode, 'baseline');
    assert.equal(callLog.ci.length, 1);

    // Verify /status and /capabilities expose per-source cadence & backoff state
    const status1 = (await requestJson('GET', `${enterpriseBasePath}/status`)).json;
    const caps1 = (await requestJson('GET', `${enterpriseBasePath}/capabilities`)).json;
    for (const payload of [status1, caps1]) {
      assert.equal(payload.sourceSyncStates['cal-corp'].cadenceMs, 1_800_000, 'Calendar default cadence must be 30m');
      assert.equal(payload.sourceSyncStates['cal-corp'].consecutiveFailures, 0);
      assert.equal(payload.sourceSyncStates['cal-corp'].nextAllowedAtMs, t0 + 1_800_000);
      assert.equal(payload.sourceSyncStates['portal-main'].cadenceMs, 120_000, 'Portal default cadence must be 120s');
      assert.equal(payload.sourceSyncStates['portal-main'].nextAllowedAtMs, t0 + 120_000);
      assert.equal(payload.sourceSyncStates['ci-flaky'].consecutiveFailures, 1);
      assert.equal(payload.sourceSyncStates['ci-flaky'].lastErrorCode, 'transient');
      assert.equal(payload.sourceSyncStates['ci-flaky'].inBackoff, true);
      assert.equal(payload.sourceSyncStates['ci-flaky'].nextAllowedAtMs, t0 + 120_000);
    }

    // Tick 2 (T = +60s): All 3 sources skipped (portal & calendar due to cadence, ci due to backoff)
    currentNowMs = t0 + 60_000;
    const tick2 = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      { force: false },
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(callLog.calendar.length, 1);
    assert.equal(callLog.portal.length, 1);
    assert.equal(callLog.ci.length, 1);
    assert.equal(tick2.json.data.skippedSources.length, 3);

    // Tick 3 (T = +125s): portal-main & ci-flaky run; cal-corp STILL skipped (30 min cadence!)
    // ci-flaky fails a 2nd time -> backoff doubles to 240_000ms (nextAllowedAt = T+125s + 240s = T+365s)
    currentNowMs = t0 + 125_000;
    const tick3 = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      { force: false },
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(callLog.calendar.length, 1, 'Calendar MUST NOT be hammered at 125s');
    assert.equal(callLog.portal.length, 2);
    assert.equal(callLog.portal[1].mode, 'incremental');
    assert.equal(callLog.ci.length, 2);
    assert.equal(tick3.json.data.sourceSyncStates['ci-flaky'].consecutiveFailures, 2);
    assert.equal(tick3.json.data.sourceSyncStates['ci-flaky'].nextAllowedAtMs, currentNowMs + 240_000);

    // Tick 4 (T = +250s): portal-main runs again (+125s since +125s), while ci-flaky is SKIPPED in 240s exponential backoff!
    currentNowMs = t0 + 250_000;
    const tick4 = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      { force: false },
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(callLog.calendar.length, 1, 'Calendar still skipped within 30m window');
    assert.equal(callLog.portal.length, 3, 'Healthy portal runs on its 120s cadence');
    assert.equal(callLog.ci.length, 2, 'Failing CI MUST be skipped during 240s exponential backoff');
    const ciSkip = tick4.json.data.skippedSources.find(s => s.sourceInstanceId === 'ci-flaky');
    assert.ok(ciSkip);
    assert.equal(ciSkip.reason, 'backoff');
    assert.equal(ciSkip.consecutiveFailures, 2);

    // Verify 15-minute (900_000ms) upper cap on exponential backoff across repeated failures
    for (let i = 0; i < 4; i += 1) {
      currentNowMs += 1_000_000;
      await requestJson(
        'POST',
        `${enterpriseBasePath}/owner/sync`,
        { force: false },
        { 'x-worknerve-owner-action': '1' }
      );
    }
    const cappedState = (await requestJson('GET', `${enterpriseBasePath}/status`)).json.sourceSyncStates['ci-flaky'];
    assert.equal(cappedState.consecutiveFailures, 6);
    assert.equal(
      cappedState.nextAllowedAtMs - currentNowMs,
      900_000,
      'Exponential backoff must cap at 15 minutes (900_000ms)'
    );

    // Explicit force: true on /owner/sync bypasses backoff & 30m calendar cadence immediately!
    // Also advance calendarWindowEpoch=2 to verify calendar replace-window prunes old 2026-H1 window!
    ciMode = 'healthy';
    calendarWindowEpoch = 2;
    currentNowMs += 5_000; // still well inside 15m backoff & 30m calendar cadence
    const prevCalCalls = callLog.calendar.length;
    const prevCiCalls = callLog.ci.length;

    const forcedSync = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      { force: true },
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(forcedSync.status, 200);
    assert.equal(forcedSync.json.data.allOk, true);
    assert.equal(callLog.calendar.length, prevCalCalls + 1, 'force:true must bypass calendar cadence');
    assert.equal(callLog.ci.length, prevCiCalls + 1, 'force:true must bypass CI backoff immediately');

    const recoveredState = forcedSync.json.data.sourceSyncStates['ci-flaky'];
    assert.equal(recoveredState.consecutiveFailures, 0);
    assert.equal(recoveredState.lastErrorCode, null);
    assert.equal(recoveredState.inBackoff, false);
    assert.ok(recoveredState.lastSuccessAt);

    // Verify calendar replace-window pruned old 2026-05-01 window and kept only 2026-10-01!
    const nextGenProj = bridge.projectNextGen('alice');
    assert.equal(nextGenProj.ok, true);
    assert.deepEqual(
      nextGenProj.projection.snapshot.calendar?.map(d => d.date),
      ['2026-10-01'],
      'Calendar replace-window must prune stale previous calendar.window entities'
    );

    // Verify credential update immediately clears backoff on an auth-failed source
    ciMode = 'unauthenticated';
    await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/sync`,
      { force: true },
      { 'x-worknerve-owner-action': '1' }
    );
    const authFailedStatus = (await requestJson('GET', `${enterpriseBasePath}/status`)).json;
    assert.equal(authFailedStatus.sourceSyncStates['ci-flaky'].inBackoff, true);
    assert.equal(authFailedStatus.sourceSyncStates['ci-flaky'].lastErrorCode, 'unauthenticated');

    ciMode = 'healthy';
    await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/credential`,
      { sourceInstanceId: 'ci-flaky', mode: 'token', secret: 'tok-ci-renewed', autoSync: false },
      { 'x-worknerve-owner-action': '1' }
    );
    const postCredStatus = (await requestJson('GET', `${enterpriseBasePath}/status`)).json;
    assert.equal(postCredStatus.sourceSyncStates['ci-flaky'].consecutiveFailures, 0);
    assert.equal(postCredStatus.sourceSyncStates['ci-flaky'].inBackoff, false);
  } finally {
    await dispose();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('shouldOverwriteEntity enforces monotonic integer (BigInt) and ISO-8601 timestamp anti-regression across CorrelationEngine and SQLite persistence, plus clean baseline reconciliation', async () => {
  // 1) Direct unit checks on shouldOverwriteEntity
  const makeStub = revision => ({ source: { sourceInstanceId: 'src', resourceType: 'req', externalId: '1', ...(revision !== undefined ? { revision } : {}) } });

  // Integer & 64-bit+ BigInt revisions
  assert.equal(shouldOverwriteEntity(makeStub('10'), makeStub('9')), false, 'Older integer revision must be rejected');
  assert.equal(shouldOverwriteEntity(makeStub('10'), makeStub('10')), true, 'Same integer revision is idempotent');
  assert.equal(shouldOverwriteEntity(makeStub('10'), makeStub('11')), true, 'Newer integer revision must overwrite');
  assert.equal(
    shouldOverwriteEntity(makeStub('90071992547409992'), makeStub('90071992547409991')),
    false,
    'BigInt precision beyond MAX_SAFE_INTEGER must reject older revision'
  );

  // ADR 0007 §2.3: Remote ISO-8601 timestamps are untrusted remote clocks (provenance metadata only)
  // and MUST NOT block newer locally witnessed observations!
  assert.equal(
    shouldOverwriteEntity(makeStub('2026-12-25T10:00:00Z'), makeStub('2026-12-25T09:59:59Z')),
    true,
    'Earlier remote ISO-8601 revision must NOT reject a newer locally witnessed observation'
  );
  assert.equal(
    shouldOverwriteEntity(makeStub('2026-12-25T10:00:00Z'), makeStub('2026-12-25T10:00:00Z')),
    true,
    'Identical ISO-8601 revision is idempotent'
  );
  assert.equal(
    shouldOverwriteEntity(makeStub('2026-12-25T10:00:00Z'), makeStub('2026-12-25T10:00:01Z')),
    true,
    'Newer ISO-8601 revision must overwrite'
  );
  assert.equal(
    shouldOverwriteEntity(makeStub('2026-12-25T18:00:00+08:00'), makeStub('2026-12-25T09:45:00Z')),
    true,
    'Timezone-offset remote ISO timestamp must NOT block newer locally witnessed observation'
  );
  // Opaque non-ISO tokens that V8 Date.parse might loosely coerce (e.g. "rev-2") must NOT be misparsed as dates
  assert.equal(shouldOverwriteEntity(makeStub('rev-12'), makeStub('rev-2')), true);

  // 2) CorrelationEngine ingest follows witnessed commit order for remote ISO revisions
  const engine = createCorrelationEngine();
  engine.ingest({
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-iso-1',
        title: 'First Witnessed Title',
        state: { completion: 'not-complete', sourceState: 'IN_QA' },
        source: {
          sourceInstanceId: 'portal-a',
          resourceType: 'req',
          externalId: 'REQ-ISO-1',
          revision: '2026-12-25T12:00:00Z'
        },
        evidenceRefs: ['ev-v2'],
        groupKey: 'core'
      }
    ]
  });
  engine.ingest({
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-iso-1',
        title: 'Later Witnessed Title (Earlier Remote Clock)',
        state: { completion: 'not-complete', sourceState: 'DRAFT' },
        source: {
          sourceInstanceId: 'portal-a',
          resourceType: 'req',
          externalId: 'REQ-ISO-1',
          revision: '2026-12-25T11:30:00Z'
        },
        evidenceRefs: ['ev-v1'],
        groupKey: 'core'
      }
    ]
  });
  assert.equal(engine.recompute().requirements[0].title, 'Later Witnessed Title (Earlier Remote Clock)');
  assert.equal(engine.recompute().requirements[0].source.revision, '2026-12-25T11:30:00Z');

  // 3) Durable SQLite PersistentAdapterFoundation anti-regression + baseline reconciliation across close/reopen
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-revision-reconcile-'));
  const businessDbPath = join(tempRoot, 'enterprise-adapter.sqlite');
  const credentialDbPath = join(tempRoot, 'personal-credentials.sqlite');

  let activeBatch = [];
  const mockPlugin = {
    manifest: {
      pluginId: 'enterprise.rev-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true,
      supportedAuthModes: ['public'],
      operations: [{ key: 'rev.reqs.read', method: 'GET', readOnly: true }],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'rev-reqs',
          dependsOn: [],
          modes: ['baseline', 'incremental'],
          cursorContractVersion: 'rev/1',
          operationKeys: ['rev.reqs.read']
        }
      ],
      mapperVersion: 'rev-map/1'
    },
    connector: {
      async check() {
        return { ok: true, value: { status: 'ok' } };
      },
      async readPage(ctx) {
        return {
          ok: true,
          value: {
            observations: activeBatch.map(item => ({
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'req',
                externalId: item.id,
                revision: item.revision
              },
              record: item
            })),
            coverage: 'complete',
            candidateCheckpoint: 'cp-rev'
          }
        };
      }
    },
    mapper: {
      map(input) {
        return {
          requirements: input.observations.map(obs => ({
            kind: 'work.requirement',
            id: obs.record.id,
            title: obs.record.title,
            state: { completion: 'not-complete', sourceState: 'OPEN' },
            source: obs.source,
            evidenceRefs: [`ev-${obs.record.id}`],
            groupKey: 'core'
          }))
        };
      }
    }
  };

  const topologyA = {
    instanceId: 'portal-a',
    sourceInstanceId: 'portal-a',
    pluginId: 'enterprise.rev-portal',
    pluginVersion: '1.0.0',
    label: 'Portal A',
    authMode: 'public',
    allowedHosts: ['127.0.0.1'],
    allowedOperations: ['rev.reqs.read'],
    scopeConfig: {}
  };
  const topologyB = {
    ...topologyA,
    instanceId: 'portal-b',
    sourceInstanceId: 'portal-b',
    label: 'Portal B'
  };

  let foundation;
  try {
    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [mockPlugin],
      transport: async () => ({ ok: true, value: {} })
    });
    const grant = foundation.grant('alice');
    const bindA = foundation.bindTopologyInstance(topologyA, 'requirements.read');
    const bindB = foundation.bindTopologyInstance(topologyB, 'requirements.read');
    assert.equal(bindA.ok && bindB.ok, true);
    const ac = new AbortController();

    // Seed Portal A with req-1 (ISO rev 12:00Z) & req-2 (int rev 5), and Portal B with req-other
    activeBatch = [
      { id: 'req-1', title: 'Portal A Req 1 (12:00Z)', revision: '2026-12-25T12:00:00Z' },
      { id: 'req-2', title: 'Portal A Req 2 (rev 5)', revision: '5' }
    ];
    await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindA.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-1',
      scopeKey: 'default',
      signal: ac.signal
    });

    activeBatch = [{ id: 'req-other', title: 'Portal B Untouched Req', revision: '1' }];
    await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindB.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-b1',
      scopeKey: 'default',
      signal: ac.signal
    });

    // Out-of-order stale sync on Portal A (older ISO 11:00Z for req-1, older integer '4' for req-2, without reconcileBaseline)
    activeBatch = [
      { id: 'req-1', title: 'STALE ISO OVERWRITE', revision: '2026-12-25T11:00:00Z' },
      { id: 'req-2', title: 'STALE INT OVERWRITE', revision: '4' }
    ];
    await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindA.value,
      request: { capabilityKey: 'requirements.read', mode: 'incremental', query: {} },
      runId: 'run-stale',
      scopeKey: 'default',
      signal: ac.signal
    });

    // Reopen SQLite from disk to prove stale revisions were rejected in SQLite as well as in memory!
    foundation.close();
    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [mockPlugin],
      transport: async () => ({ ok: true, value: {} })
    });

    const graphAfterReopen = foundation.querySubjectGraph('alice', grant.accessEpoch, grant.generation);
    assert.equal(graphAfterReopen.ok, true);
    const byId = new Map(graphAfterReopen.value.requirements.map(r => [r.id, r.title]));
    assert.equal(byId.get('req-1'), 'STALE ISO OVERWRITE', 'Remote ISO timestamp must not block newer witnessed sync');
    assert.equal(byId.get('req-2'), 'Portal A Req 2 (rev 5)', 'Same-stream integer revision dedup remains intact');
    assert.equal(byId.get('req-other'), 'Portal B Untouched Req');

    // Now run complete baseline on Portal A WITH reconcileBaseline: true where req-2 disappeared
    const bindAReopened = foundation.bindTopologyInstance(topologyA, 'requirements.read');
    activeBatch = [
      { id: 'req-1', title: 'Portal A Req 1 (13:00Z)', revision: '2026-12-25T13:00:00Z' }
    ];
    const recSync = await foundation.syncInstancePage({
      subject: 'alice',
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: bindAReopened.value,
      request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
      runId: 'run-reconcile',
      scopeKey: 'default',
      signal: ac.signal,
      reconcileBaseline: true
    });
    assert.equal(recSync.ok, true);
    assert.deepEqual(recSync.value.prunedEntityIds, ['req-2']);

    // Close & reopen again: req-2 stays gone, req-1 updated to 13:00Z, Portal B's req-other untouched!
    foundation.close();
    foundation = await openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins: [mockPlugin],
      transport: async () => ({ ok: true, value: {} })
    });
    const finalGraph = foundation.querySubjectGraph('alice', grant.accessEpoch, grant.generation);
    assert.equal(finalGraph.ok, true);
    assert.deepEqual(
      finalGraph.value.requirements.map(r => r.id).sort(),
      ['req-1', 'req-other']
    );
    assert.equal(
      finalGraph.value.requirements.find(r => r.id === 'req-1')?.title,
      'Portal A Req 1 (13:00Z)'
    );
  } finally {
    foundation?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Honest Clock-Skew Detection surfaces explicit Chinese warning when upstream clock exceeds local clock by > 60s while preserving event order and NextGen invariants', () => {
  const snapshot = {
    requirements: [
      {
        kind: 'work.requirement',
        id: 'req-pay-01',
        displayId: 'PAY-2026-01',
        title: '支付渠道自动切流',
        state: { phase: 'verification', completion: 'not-complete', sourceState: 'IN_QA' },
        plannedDate: '2026-12-28',
        ownerRef: 'zhou',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'PAY-2026-01' },
        evidenceRefs: ['ev-req-1'],
        groupKey: 'payments'
      },
      {
        kind: 'work.requirement',
        id: 'req-clean-02',
        displayId: 'CLEAN-2026-02',
        title: '无时钟偏差的正常需求',
        state: { phase: 'implementation', completion: 'not-complete', sourceState: 'IN_DEV' },
        plannedDate: '2026-12-29',
        ownerRef: 'lin',
        source: { sourceInstanceId: 'portal-main', resourceType: 'requirement', externalId: 'CLEAN-2026-02' },
        evidenceRefs: ['ev-req-2'],
        groupKey: 'payments'
      }
    ],
    tasks: [],
    standaloneTasks: [],
    codeActivities: [
      {
        kind: 'code.commit',
        id: 'commit-future-1',
        repository: 'pay-core',
        branch: 'feat/PAY-2026-01',
        commitSha: '1111aaaa',
        title: 'feat(PAY-2026-01): first skewed commit (+10m)',
        mergedAt: '2026-12-25T10:10:00Z',
        authorRef: 'zhou',
        source: { sourceInstanceId: 'gitlab-skewed', resourceType: 'gitlab.commit', externalId: '1111aaaa' },
        evidenceRefs: ['ev-c1'],
        groupKey: 'gitlab'
      },
      {
        kind: 'code.commit',
        id: 'commit-future-2',
        repository: 'pay-core',
        branch: 'feat/PAY-2026-01',
        commitSha: '2222bbbb',
        title: 'feat(PAY-2026-01): second skewed commit (+15m)',
        mergedAt: '2026-12-25T10:15:00Z',
        authorRef: 'zhou',
        source: { sourceInstanceId: 'gitlab-skewed', resourceType: 'gitlab.commit', externalId: '2222bbbb' },
        evidenceRefs: ['ev-c2'],
        groupKey: 'gitlab'
      }
    ],
    deliveryRecords: [
      {
        kind: 'delivery.build',
        id: 'build-minor-jitter',
        jobName: 'clean-ci',
        environment: 'SIT',
        status: 'succeeded',
        observedAt: '2026-12-25T10:00:45Z', // +45s <= 60s threshold -> NO warning!
        source: { sourceInstanceId: 'jenkins-normal', resourceType: 'jenkins.build', externalId: '88' },
        evidenceRefs: ['ev-b88'],
        groupKey: 'ci'
      }
    ],
    relations: [
      {
        relationId: 'rel-skew-1',
        status: 'confirmed',
        relationType: 'implements',
        fromKind: 'code.commit',
        fromId: 'commit-future-1',
        toKind: 'work.requirement',
        toId: 'req-pay-01',
        ruleId: 'branch-req',
        matchMode: 'branch-name',
        rawValue: 'PAY-2026-01',
        evidenceRefs: ['ev-c1']
      },
      {
        relationId: 'rel-skew-2',
        status: 'confirmed',
        relationType: 'implements',
        fromKind: 'code.commit',
        fromId: 'commit-future-2',
        toKind: 'work.requirement',
        toId: 'req-pay-01',
        ruleId: 'branch-req',
        matchMode: 'branch-name',
        rawValue: 'PAY-2026-01',
        evidenceRefs: ['ev-c2']
      },
      {
        relationId: 'rel-jitter',
        status: 'confirmed',
        relationType: 'verifies',
        fromKind: 'delivery.build',
        fromId: 'build-minor-jitter',
        toKind: 'work.requirement',
        toId: 'req-clean-02',
        ruleId: 'ci-req',
        matchMode: 'exact-id',
        rawValue: 'CLEAN-2026-02',
        evidenceRefs: ['ev-b88']
      }
    ],
    unresolvedHints: [],
    chains: [],
    truncated: false
  };

  const projected = projectEnterpriseToNextGen(snapshot, [], [], {
    sourceRevision: 1,
    observedAt: '2026-12-25T10:00:00Z',
    subjectPersonId: 'zhou'
  });

  // 1) NextGen strict validator passes 100%
  const validated = validateAndMapNextGenObservation(projected.snapshot);
  assert.equal(validated.status, 'ok', validated.status === 'invalid' ? validated.errors.join('\n') : '');

  // 2) Exact warning recorded on affected requirement PAY-2026-01 (and NOT on unaffected CLEAN-2026-02 with +45s jitter)
  const expectedMsg =
    '时钟偏差提示：来源 gitlab-skewed 上报时间超前本机时钟约 15 分钟，已保留原事件顺序并标明偏差';
  const payReq = projected.snapshot.requirements.find(r => r.id === 'PAY-2026-01');
  const cleanReq = projected.snapshot.requirements.find(r => r.id === 'CLEAN-2026-02');
  assert.ok(payReq);
  assert.ok(
    payReq.limitations.includes(expectedMsg),
    `Expected PAY-2026-01 limitations to include "${expectedMsg}", got: ${JSON.stringify(payReq.limitations)}`
  );
  assert.equal(payReq.coverage, 'partial', 'Requirement with clock-skew limitation declares partial coverage');
  assert.equal(payReq.scheduleCoverage, 'complete', 'Planned delivery schedule remains complete');

  assert.ok(cleanReq);
  assert.deepEqual(cleanReq.limitations, [], '<= 60s clock jitter must not emit false clock-skew warnings');
  assert.equal(cleanReq.coverage, 'complete');

  // 3) Original upstream event timestamps & chronological ordering are preserved (10:10Z < 10:15Z)
  const ev1 = projected.snapshot.events.find(e => e.label.includes('first skewed commit'));
  const ev2 = projected.snapshot.events.find(e => e.label.includes('second skewed commit'));
  assert.ok(ev1 && ev2);
  assert.equal(ev1.at, '2026-12-25T10:10:00Z');
  assert.equal(ev2.at, '2026-12-25T10:15:00Z');
  assert.ok(Date.parse(ev1.at) < Date.parse(ev2.at));

  // 4) Structured clockSkewWarnings & provenance conflict also surface the warning
  assert.equal(projected.clockSkewWarnings?.length, 1);
  assert.equal(projected.clockSkewWarnings[0].source, 'gitlab-skewed');
  assert.equal(projected.clockSkewWarnings[0].aheadMinutes, 15);
  assert.equal(projected.clockSkewWarnings[0].message, expectedMsg);
  assert.equal(projected.snapshot.provenance?.['clockSkew:gitlab-skewed']?.conflict, expectedMsg);
});
