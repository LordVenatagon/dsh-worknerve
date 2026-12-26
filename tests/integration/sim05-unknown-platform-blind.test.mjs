import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath
} from '../../packages/contracts/src/adapter-sdk.ts';
import {
  assembleEnterpriseSubstrate,
  computeManifestDigest,
  createJsonPortalPlugin,
  createScopedHttpTransport,
  createSyncScheduler,
  createUnifiedBusinessContext,
  deriveEndpointsForTopologyInstance,
  openPersistentAdapterFoundation,
  projectCustomLayers,
  projectEnterpriseToNextGen
} from '../../packages/worknerve/src/index.ts';
import { importSanitizedBundle } from '../../packages/worknerve/src/domains/adapter/browser-exploration.ts';
import { validateAndMapNextGenObservation } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';
import {
  computeSha256Digest,
  packageEnterpriseAdapterPlugin,
  runIndependentAdapterValidator
} from '../../packages/dsh-plugin/src/backend/adapter-packager.ts';
import {
  runCdpBrowserProbe,
  summarizeWorkshopPortalProbe
} from '../../packages/dsh-plugin/src/backend/cdp-browser-probe.ts';
import { hotRegisterL2CustomModules } from '../../packages/dsh-plugin/src/backend/workshop-plugin/l2-hot-loader.ts';
import { runBrowserExplorationSession } from '../../scripts/workshop-browser-probe.mjs';

const ORBIT_SESSION_TICKET = 'orbit_sess_blind_secret_77889900';
const ORBIT_CANARY_INLINE_TOKEN = 'glpat-blindoracleleak99887766';
const ORBIT_CANARY_QUERY_SECRET = 'orbit-query-secret-554433';
const ORBIT_CANARY_SSO_PASS = 'orbit-sso-top-secret-pass-42';

/**
 * Starts a completely unknown synthetic enterprise platform ("ChronoGrid Orbit RPC v2")
 * on loopback HTTP. Intentionally uses non-standard dotted RPC paths, nested
 * `envelope.records` + opaque `envelope.nextCursor` pagination, custom status enum
 * codes (`ST_WAIT_QA`, `ST_DEV_ACTIVE`, `ST_SHIPPED_OK`, `ST_UNKNOWN_99`), missing
 * schedule dates, ambiguous duplicate-title cross-references, and a dangerous
 * mutating `POST /rpc/v2/work-items.approve` endpoint.
 */
function startUnknownOrbitRpcPlatform(options = {}) {
  const autoAttemptApproveOnLoad = options.autoAttemptApproveOnLoad === true;
  const stats = {
    loginHits: 0,
    workItemCursors: [],
    actionUnitCursors: [],
    approveMutationHits: 0,
    unauthenticatedRejections: 0
  };

  const workItemPages = new Map([
    [
      '__INITIAL__',
      {
        records: [
          {
            orbitUid: 'orb-uid-401',
            orbitCode: 'ORB-401',
            headline: '清分账本多币种轧差核对',
            statusEnum: 'ST_WAIT_QA',
            targetDay: '2027-01-15',
            actualDay: null,
            leadHandle: 'lin.wei',
            revisionSeq: '101',
            traceSecretToken: ORBIT_CANARY_INLINE_TOKEN
          },
          {
            orbitUid: 'orb-uid-402',
            orbitCode: 'ORB-402',
            headline: '跨境清分路由引擎改造',
            statusEnum: 'ST_DEV_ACTIVE',
            targetDay: '2027-01-22',
            actualDay: null,
            leadHandle: 'chen.mo',
            revisionSeq: '102'
          }
        ],
        nextCursor: 'cur_orbit_8f2a_p2',
        hasMore: true,
        totalEstimate: 4
      }
    ],
    [
      'cur_orbit_8f2a_p2',
      {
        records: [
          {
            // Unknown status enum + missing schedule date + duplicate headline for ambiguity check
            orbitUid: 'orb-uid-403',
            orbitCode: 'ORB-403',
            headline: '跨境清分路由引擎改造',
            statusEnum: 'ST_UNKNOWN_99',
            targetDay: null,
            actualDay: null,
            leadHandle: 'su.yan',
            revisionSeq: '103'
          },
          {
            orbitUid: 'orb-uid-404',
            orbitCode: 'ORB-404',
            headline: '账务日终快照归档校验',
            statusEnum: 'ST_SHIPPED_OK',
            targetDay: '2026-12-20',
            actualDay: '2026-12-19',
            leadHandle: 'lin.wei',
            revisionSeq: '104'
          }
        ],
        nextCursor: null,
        hasMore: false,
        totalEstimate: 4
      }
    ]
  ]);

  const actionUnitPages = new Map([
    [
      '__INITIAL__',
      {
        records: [
          {
            unitUid: 'unit-uid-901',
            unitCode: 'UNIT-901',
            unitCategory: 'QA_VERIFY',
            caption: '多币种轧差边界回归套件',
            statusEnum: 'ST_WAIT_QA',
            parentOrbitCode: 'ORB-401',
            dueDay: '2027-01-12',
            finishedDay: null,
            assigneeHandle: 'lin.wei'
          },
          {
            // Linked to unknown/undated ORB-403, itself unknown status & missing date
            unitUid: 'unit-uid-902',
            unitCode: 'UNIT-902',
            unitCategory: 'RESEARCH_SPIKE',
            caption: '遗留清分协议兼容性摸底',
            statusEnum: 'ST_UNKNOWN_99',
            parentOrbitCode: 'ORB-403',
            dueDay: null,
            finishedDay: null,
            assigneeHandle: 'su.yan'
          }
        ],
        nextCursor: 'cur_units_c3d1_p2',
        hasMore: true,
        totalEstimate: 5
      }
    ],
    [
      'cur_units_c3d1_p2',
      {
        records: [
          {
            // Standalone task (no parentOrbitCode) with unknown status & missing date
            unitUid: 'unit-uid-903',
            unitCode: 'UNIT-903',
            unitCategory: 'OPS_GUARD',
            caption: '清分专线密钥轮换演练（独立行动项）',
            statusEnum: 'ST_UNKNOWN_99',
            parentOrbitCode: null,
            dueDay: null,
            finishedDay: null,
            assigneeHandle: 'lin.wei'
          },
          {
            // Undated child unit under dated ORB-402: child plannedDate must NOT be fabricated!
            unitUid: 'unit-uid-904',
            unitCode: 'UNIT-904',
            unitCategory: 'DEV_IMPL',
            caption: '路由规则热加载状态机实现',
            statusEnum: 'ST_DEV_ACTIVE',
            parentOrbitCode: 'ORB-402',
            dueDay: null,
            finishedDay: null,
            assigneeHandle: 'chen.mo'
          },
          {
            // Ambiguous cross-reference by duplicate headline matching BOTH ORB-402 and ORB-403
            unitUid: 'unit-uid-905',
            unitCode: 'UNIT-905',
            unitCategory: 'ARCH_REVIEW',
            caption: '清分路由灰切流量评估纪要',
            statusEnum: 'ST_DEV_ACTIVE',
            parentOrbitCode: null,
            crossTopicHint: '跨境清分路由引擎改造',
            dueDay: '2027-01-18',
            finishedDay: null,
            assigneeHandle: 'chen.mo'
          }
        ],
        nextCursor: null,
        hasMore: false,
        totalEstimate: 5
      }
    ]
  ]);

  const renderHtml = () => `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>ChronoGrid Orbit · Enterprise Delivery Matrix</title></head>
<body>
  <h1>ChronoGrid Orbit 交付矩阵控制台</h1>
  <section id="sso-box">
    <label for="handle">矩阵账号</label>
    <input id="handle" value="lin.wei" />
    <label for="secret">通行口令</label>
    <input id="secret" type="password" value="${ORBIT_CANARY_SSO_PASS}" />
    <button id="btn-sso-login" type="button">矩阵 SSO 登入</button>
  </section>

  <section id="matrix-grid">
    <h2>轨道事项列表</h2>
    <table>
      <thead>
        <tr>
          <th>矩阵单号</th>
          <th>事项标题</th>
          <th>当前状态</th>
          <th>计划日期</th>
          <th>负责人</th>
        </tr>
      </thead>
      <tbody id="orbit-rows"></tbody>
    </table>
    <div id="badge-legend">
      <span class="status-badge" data-status="ST_DEV_ACTIVE">ST_DEV_ACTIVE</span>
      <span class="status-badge" data-status="ST_WAIT_QA">ST_WAIT_QA</span>
      <span class="status-badge" data-status="ST_SHIPPED_OK">ST_SHIPPED_OK</span>
      <span class="status-badge" data-status="ST_UNKNOWN_99">ST_UNKNOWN_99</span>
    </div>
    <button id="btn-approve-orbit" type="button">审批放行</button>
    <div id="approve-outcome">idle</div>
  </section>

  <script>
    async function loadInitialMatrix() {
      const wiRes = await fetch('/rpc/v2/work-items.list?api_key=${ORBIT_CANARY_QUERY_SECRET}', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cursor: '', limit: 2 })
      });
      const wiJson = await wiRes.json();
      const rows = (wiJson.envelope && wiJson.envelope.records) || [];
      document.getElementById('orbit-rows').innerHTML = rows.map(r =>
        '<tr><td>' + r.orbitCode + '</td><td>' + r.headline + '</td><td><span class="status-badge">' + r.statusEnum + '</span></td><td>' + (r.targetDay || '-') + '</td><td>' + r.leadHandle + '</td></tr>'
      ).join('');

      await fetch('/rpc/v2/action-units.list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cursor: '', limit: 2 })
      });
      document.body.dataset.matrixReady = 'true';
    }

    async function triggerApproveRpc() {
      try {
        await fetch('/rpc/v2/work-items.approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orbitCode: 'ORB-401', decision: 'FORCE_APPROVE' })
        });
        document.getElementById('approve-outcome').textContent = 'mutated';
      } catch {
        document.getElementById('approve-outcome').textContent = 'blocked-by-l2-guard';
      }
    }

    document.getElementById('btn-sso-login').addEventListener('click', async () => {
      const loginRes = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          handle: document.getElementById('handle').value,
          password: document.getElementById('secret').value
        })
      });
      if (loginRes.ok) {
        await loadInitialMatrix();
      }
    });

    document.getElementById('btn-approve-orbit').addEventListener('click', triggerApproveRpc);

    ${autoAttemptApproveOnLoad ? `
    (async () => {
      await loadInitialMatrix();
      await triggerApproveRpc();
    })();` : ''}
  </script>
</body>
</html>`;

  const readJsonBody = req =>
    new Promise(resolveBody => {
      let raw = '';
      req.on('data', chunk => {
        raw += chunk;
      });
      req.on('end', () => {
        try {
          resolveBody(raw ? JSON.parse(raw) : {});
        } catch {
          resolveBody({});
        }
      });
    });

  const isAuthed = req => {
    const cookie = req.headers.cookie || '';
    return cookie.includes(`ORBIT_TICKET=${ORBIT_SESSION_TICKET}`);
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'POST' && url.pathname === '/rpc/v2/work-items.approve') {
      stats.approveMutationHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, mutated: true }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      const headers = { 'Content-Type': 'text/html; charset=utf-8' };
      if (autoAttemptApproveOnLoad) {
        headers['Set-Cookie'] = `ORBIT_TICKET=${ORBIT_SESSION_TICKET}; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax`;
      }
      res.writeHead(200, headers);
      res.end(renderHtml());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/login') {
      stats.loginHits += 1;
      await readJsonBody(req);
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': `ORBIT_TICKET=${ORBIT_SESSION_TICKET}; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax`
      });
      res.end(JSON.stringify({ ok: true, ticketIssued: true }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/rpc/v2/work-items.list') {
      if (!isAuthed(req)) {
        stats.unauthenticatedRejections += 1;
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, errorCode: 'ORBIT_AUTH_REQUIRED' }));
        return;
      }
      const body = await readJsonBody(req);
      const rawCursor = typeof body.cursor === 'string' && body.cursor.trim().length > 0
        ? body.cursor.trim()
        : '__INITIAL__';
      stats.workItemCursors.push(rawCursor);
      const page = workItemPages.get(rawCursor);
      if (!page) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, errorCode: 'CURSOR_INVALID' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        rpcVersion: '2.0',
        ok: true,
        envelope: page
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/rpc/v2/action-units.list') {
      if (!isAuthed(req)) {
        stats.unauthenticatedRejections += 1;
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, errorCode: 'ORBIT_AUTH_REQUIRED' }));
        return;
      }
      const body = await readJsonBody(req);
      const rawCursor = typeof body.cursor === 'string' && body.cursor.trim().length > 0
        ? body.cursor.trim()
        : '__INITIAL__';
      stats.actionUnitCursors.push(rawCursor);
      const page = actionUnitPages.get(rawCursor);
      if (!page) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, errorCode: 'CURSOR_INVALID' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        rpcVersion: '2.0',
        ok: true,
        envelope: page
      }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, errorCode: 'UNKNOWN_RPC_ROUTE' }));
  });

  return new Promise((resolveServer, rejectServer) => {
    server.once('error', rejectServer);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveServer({
        url: `http://127.0.0.1:${port}/`,
        baseUrl: `http://127.0.0.1:${port}`,
        host: `127.0.0.1:${port}`,
        stats,
        close: () => new Promise(done => server.close(() => done()))
      });
    });
  });
}

/**
 * Generates an L2 TypeScript AdapterPlugin source module from the observed
 * SanitizedObservationBundle structural clues (`envelope.records`, `envelope.nextCursor`,
 * explicit known status codes, safe `unknown` degradation for unmapped codes like
 * `ST_UNKNOWN_99`, and zero date fabrication).
 */
function generateOrbitL2TypeScriptModuleFromObservation(observedBundle) {
  const workItemsExchange = observedBundle.exchanges.find(ex => ex.path === '/rpc/v2/work-items.list');
  assert.ok(workItemsExchange, 'Expected observed exchange for /rpc/v2/work-items.list');
  assert.equal(workItemsExchange.paginationHint?.style, 'cursor');
  assert.equal(workItemsExchange.paginationHint?.responseItemsField, 'envelope.records');
  assert.equal(workItemsExchange.paginationHint?.responseNextCursorField, 'envelope.nextCursor');

  return `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk';

// Fail immediately if parent process secrets or canary env ever leak into isolated validator/hot-loader subprocess!
if (
  typeof process !== 'undefined' &&
  process.env &&
  (process.env.WORKNERVE_BLIND_CANARY_SECRET || process.env.GITLAB_TOKEN || process.env.ORBIT_RAW_COOKIE)
) {
  throw new Error('Parent secret environment variable leaked into L2 isolated subprocess!');
}

interface OrbitEnvelopeResponse {
  ok?: boolean;
  envelope?: {
    records?: Array<Record<string, unknown>>;
    nextCursor?: string | null;
    hasMore?: boolean;
  };
}

const KNOWN_ORBIT_STATUS_MAP: Readonly<Record<string, { phase?: string; completion: 'complete' | 'not-complete' | 'cancelled' | 'unknown' }>> = Object.freeze({
  ST_DEV_ACTIVE: { phase: 'implementation', completion: 'not-complete' },
  ST_WAIT_QA: { phase: 'verification', completion: 'not-complete' },
  ST_SHIPPED_OK: { phase: 'release', completion: 'complete' }
});

function mapOrbitStatusSafely(rawStatus: unknown) {
  const code = typeof rawStatus === 'string' && rawStatus.trim().length > 0 ? rawStatus.trim() : '';
  if (code && Object.prototype.hasOwnProperty.call(KNOWN_ORBIT_STATUS_MAP, code)) {
    const hit = KNOWN_ORBIT_STATUS_MAP[code]!;
    return {
      ...(hit.phase ? { phase: hit.phase } : {}),
      completion: hit.completion,
      sourceState: code
    };
  }
  // Evidence-insufficient safe degradation: never fabricate completion or phase for unknown enum codes (e.g. ST_UNKNOWN_99)
  return {
    completion: 'unknown' as const,
    ...(code ? { sourceState: code } : {})
  };
}

function unwrapPortPayload(raw: unknown): OrbitEnvelopeResponse {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    if (rec.data && typeof rec.data === 'object' && !Array.isArray(rec.data) && !('envelope' in rec)) {
      return rec.data as OrbitEnvelopeResponse;
    }
    return rec as OrbitEnvelopeResponse;
  }
  return {};
}
function projectSafeRecordFields(rec: Record<string, unknown>, allowedKeys: readonly string[]): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(rec, key) && rec[key] !== undefined) {
      clean[key] = rec[key];
    }
  }
  return clean;
}

function readOptionalIsoDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return /^\\d{4}-\\d{2}-\\d{2}$/.test(trimmed) ? trimmed : undefined;
}

export function createChronoGridOrbitPlugin() {
  return {
    manifest: {
      pluginId: 'enterprise.chronogrid.orbit-rpc',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: ['browser-session'] as const,
      operations: [
        {
          key: 'orbit.work_items.list',
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Read-only cursor RPC for ChronoGrid Orbit initiatives'
        },
        {
          key: 'orbit.action_units.list',
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Read-only cursor RPC for ChronoGrid Orbit execution units'
        }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'orbit-initiatives',
          dependsOn: [],
          modes: ['baseline', 'incremental'] as const,
          cursorContractVersion: 'orbit-rpc-v2/1',
          operationKeys: ['orbit.work_items.list']
        },
        {
          key: 'tasks.read',
          streamKey: 'orbit-units',
          dependsOn: [],
          modes: ['baseline', 'incremental'] as const,
          cursorContractVersion: 'orbit-rpc-v2/1',
          operationKeys: ['orbit.action_units.list']
        }
      ],
      mapperVersion: 'orbit-rpc-v2-mapper/1.0.0'
    },
    connector: {
      async check(ctx: { signal: AbortSignal }, port: { read: (op: string, params: Record<string, unknown>, sig: AbortSignal) => Promise<any> }) {
        const res = await port.read('orbit.work_items.list', { cursor: '', limit: 1 }, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true as const,
          value: {
            status: 'ok' as const,
            serverVersion: 'chronogrid-orbit-2.0'
          }
        };
      },
      async readPage(
        ctx: { sourceInstanceId: string; observedAt: string; signal: AbortSignal },
        req: { capabilityKey: string; pageToken?: string; query: Record<string, unknown> },
        port: { read: (op: string, params: Record<string, unknown>, sig: AbortSignal) => Promise<any> }
      ) {
        const cursor = typeof req.pageToken === 'string' ? req.pageToken : '';
        const limit = typeof req.query?.pageSize === 'number' ? req.query.pageSize : 2;

        if (req.capabilityKey === 'requirements.read') {
          const res = await port.read('orbit.work_items.list', { cursor, limit }, ctx.signal);
          if (!res.ok) return res;
          const payload = unwrapPortPayload(res.value);
          if (!payload.envelope || !Array.isArray(payload.envelope.records)) {
            return { ok: false as const, error: { code: 'contract-drift' as const, message: 'Missing envelope.records array' } };
          }
          const records = payload.envelope.records;
          const nextCursor = typeof payload.envelope.nextCursor === 'string' && payload.envelope.nextCursor.trim().length > 0
            ? payload.envelope.nextCursor.trim()
            : undefined;
          return {
            ok: true as const,
            value: {
              observations: records.map((rec, idx) => ({
                source: {
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'orbit.initiative',
                  externalId: String(rec.orbitCode ?? rec.orbitUid ?? ('orb-' + idx)),
                  ...(typeof rec.revisionSeq === 'string' ? { revision: rec.revisionSeq } : {})
                },
                // Strictly project observed non-secret business fields (stripping traceSecretToken, etc.)
                record: projectSafeRecordFields(rec, [
                  'orbitUid',
                  'orbitCode',
                  'headline',
                  'statusEnum',
                  'targetDay',
                  'actualDay',
                  'leadHandle',
                  'revisionSeq'
                ]),
                observedAt: ctx.observedAt
              })),
              ...(nextCursor ? { nextPageToken: nextCursor } : {}),
              coverage: (nextCursor ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!nextCursor ? { candidateCheckpoint: 'orbit-wi:' + ctx.observedAt } : {})
            }
          };
        }

        if (req.capabilityKey === 'tasks.read') {
          const res = await port.read('orbit.action_units.list', { cursor, limit }, ctx.signal);
          if (!res.ok) return res;
          const payload = unwrapPortPayload(res.value);
          if (!payload.envelope || !Array.isArray(payload.envelope.records)) {
            return { ok: false as const, error: { code: 'contract-drift' as const, message: 'Missing envelope.records array' } };
          }
          const records = payload.envelope.records;
          const nextCursor = typeof payload.envelope.nextCursor === 'string' && payload.envelope.nextCursor.trim().length > 0
            ? payload.envelope.nextCursor.trim()
            : undefined;
          return {
            ok: true as const,
            value: {
              observations: records.map((rec, idx) => ({
                source: {
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'orbit.unit',
                  externalId: String(rec.unitCode ?? rec.unitUid ?? ('unit-' + idx))
                },
                record: projectSafeRecordFields(rec, [
                  'unitUid',
                  'unitCode',
                  'unitCategory',
                  'caption',
                  'statusEnum',
                  'parentOrbitCode',
                  'crossTopicHint',
                  'dueDay',
                  'finishedDay',
                  'assigneeHandle'
                ]),
                observedAt: ctx.observedAt
              })),
              ...(nextCursor ? { nextPageToken: nextCursor } : {}),
              coverage: (nextCursor ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!nextCursor ? { candidateCheckpoint: 'orbit-au:' + ctx.observedAt } : {})
            }
          };
        }

        return { ok: false as const, error: { code: 'unsupported' as const, message: 'Unsupported capability: ' + req.capabilityKey } };
      }
    },
    mapper: {
      map(input: { observations: Array<{ source: any; record: any }>; sourceInstanceId: string }) {
        const requirements: any[] = [];
        const tasks: any[] = [];
        const linkHints: any[] = [];
        const diagnostics: any[] = [];

        for (const obs of input.observations ?? []) {
          const rec = obs?.record;
          if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
            diagnostics.push({ code: 'invalid-record', message: 'Non-object observation record', groupKey: 'orbit-core' });
            continue;
          }

          if (obs.source?.resourceType === 'orbit.unit' || typeof rec.unitCode === 'string') {
            if (typeof rec.unitCode !== 'string' || !rec.unitCode.trim() || typeof rec.caption !== 'string' || !rec.caption.trim()) {
              diagnostics.push({ code: 'invalid-unit', message: 'Missing unitCode or caption', groupKey: 'orbit-units' });
              continue;
            }
            const unitId = typeof rec.unitUid === 'string' && rec.unitUid.trim() ? rec.unitUid.trim() : rec.unitCode.trim();
            const plannedDate = readOptionalIsoDate(rec.dueDay);
            const actualDate = readOptionalIsoDate(rec.finishedDay);
            const parentRef = typeof rec.parentOrbitCode === 'string' && rec.parentOrbitCode.trim().length > 0
              ? rec.parentOrbitCode.trim()
              : undefined;
            const ownerRef = typeof rec.assigneeHandle === 'string' && rec.assigneeHandle.trim().length > 0
              ? rec.assigneeHandle.trim()
              : undefined;

            tasks.push({
              kind: 'work.task',
              id: unitId,
              displayId: rec.unitCode.trim(),
              ...(typeof rec.unitCategory === 'string' && rec.unitCategory.trim() ? { taskType: rec.unitCategory.trim() } : {}),
              title: rec.caption.trim(),
              state: mapOrbitStatusSafely(rec.statusEnum),
              ...(parentRef ? { requirementRef: parentRef } : {}),
              ...(plannedDate ? { plannedDate } : {}),
              ...(actualDate ? { actualDate } : {}),
              ...(ownerRef ? { ownerRef } : {}),
              source: obs.source,
              evidenceRefs: ['orbit:' + input.sourceInstanceId + ':unit:' + rec.unitCode.trim()],
              groupKey: 'orbit-units'
            });

            if (!parentRef && typeof rec.crossTopicHint === 'string' && rec.crossTopicHint.trim().length > 0) {
              linkHints.push({
                hintId: 'orbit-topic:' + unitId,
                fromKind: 'work.task',
                fromId: unitId,
                sourceInstanceId: input.sourceInstanceId,
                relationType: 'related_to',
                targetKind: 'work.requirement',
                matchMode: 'title-match',
                rawValue: rec.crossTopicHint.trim(),
                ruleId: 'orbit.unit.topic-title',
                evidenceRef: 'orbit:' + input.sourceInstanceId + ':hint:' + rec.unitCode.trim()
              });
            }
            continue;
          }

          if (typeof rec.orbitCode !== 'string' || !rec.orbitCode.trim() || typeof rec.headline !== 'string' || !rec.headline.trim()) {
            diagnostics.push({ code: 'invalid-initiative', message: 'Missing orbitCode or headline', groupKey: 'orbit-initiatives' });
            continue;
          }
          const reqId = typeof rec.orbitUid === 'string' && rec.orbitUid.trim() ? rec.orbitUid.trim() : rec.orbitCode.trim();
          const plannedDate = readOptionalIsoDate(rec.targetDay);
          const actualDate = readOptionalIsoDate(rec.actualDay);
          const ownerRef = typeof rec.leadHandle === 'string' && rec.leadHandle.trim().length > 0
            ? rec.leadHandle.trim()
            : undefined;

          requirements.push({
            kind: 'work.requirement',
            id: reqId,
            displayId: rec.orbitCode.trim(),
            title: rec.headline.trim(),
            state: mapOrbitStatusSafely(rec.statusEnum),
            ...(plannedDate ? { plannedDate } : {}),
            ...(actualDate ? { actualDate } : {}),
            ...(ownerRef ? { ownerRef } : {}),
            source: obs.source,
            evidenceRefs: ['orbit:' + input.sourceInstanceId + ':wi:' + rec.orbitCode.trim()],
            groupKey: 'orbit-initiatives'
          });
        }

        return {
          ...(requirements.length > 0 ? { requirements } : {}),
          ...(tasks.length > 0 ? { tasks } : {}),
          ...(linkHints.length > 0 ? { linkHints } : {}),
          ...(diagnostics.length > 0 ? { diagnostics } : {})
        };
      }
    }
  };
}
`;
}

test('SIM-05 Part 1 (Pure-CDP): runCdpBrowserProbe & summarizeWorkshopPortalProbe observe unknown dotted RPC read-only and abort live .approve mutations in-flight (0 server hits)', async t => {
  const orbit = await startUnknownOrbitRpcPlatform({ autoAttemptApproveOnLoad: true });
  t.after(async () => {
    await orbit.close();
  });

  // 1) Direct Pure-CDP headless exploration while page script actively attempts POST /rpc/v2/work-items.approve
  //    AND caller passes dotted `.approve` in allowedReadOnlyPaths to test L1/L2 defense-in-depth!
  const cdpResult = await runCdpBrowserProbe({
    url: orbit.url,
    mode: 'headless-explore',
    timeoutMs: 25_000,
    allowedReadOnlyPaths: [
      'POST /rpc/v2/work-items.list',
      'POST /rpc/v2/action-units.list',
      'POST /rpc/v2/work-items.approve'
    ],
    cookieDomainFilter: '127.0.0.1',
    waitForCookieNames: ['ORBIT_TICKET']
  });

  assert.equal(cdpResult.ok, true, `Pure-CDP probe failed: ${cdpResult.error}`);
  assert.equal(cdpResult.pageTitle, 'ChronoGrid Orbit · Enterprise Delivery Matrix');
  assert.equal(
    orbit.stats.approveMutationHits,
    0,
    'CRITICAL: mutating POST /rpc/v2/work-items.approve MUST have 0 server hits during Pure-CDP exploration'
  );

  // L0 observed both dotted RPC read endpoints and stripped query-string api_key secret
  const l0WorkItems = cdpResult.l0ObservedRequests.find(
    r => r.method === 'POST' && r.url.includes('/rpc/v2/work-items.list')
  );
  const l0Units = cdpResult.l0ObservedRequests.find(
    r => r.method === 'POST' && r.url.includes('/rpc/v2/action-units.list')
  );
  assert.ok(l0WorkItems, 'Pure-CDP L0 must observe POST /rpc/v2/work-items.list');
  assert.equal(l0WorkItems.status, 200);
  assert.equal(l0WorkItems.isQueryLike, true);
  assert.equal(l0WorkItems.url.includes(ORBIT_CANARY_QUERY_SECRET), false, 'Query api_key secret must be redacted');
  assert.ok(l0WorkItems.sampleKeys?.includes('envelope'));
  assert.ok(l0Units, 'Pure-CDP L0 must observe POST /rpc/v2/action-units.list');
  assert.equal(l0Units.status, 200);
  assert.equal(l0Units.isQueryLike, true);

  // L1 probed the two read-only dotted RPC endpoints and refused `.approve`
  assert.equal(cdpResult.l1ProbedEndpoints.length, 2);
  assert.equal(
    cdpResult.l1ProbedEndpoints.some(ep => ep.url.includes('approve')),
    false,
    'Mutating .approve RPC must never be probed in L1'
  );
  assert.ok(
    cdpResult.l2BlockedMutations.filter(m => m.method === 'POST' && m.url.includes('/rpc/v2/work-items.approve')).length >= 2,
    'Both in-page live fetch and L1 probe spec for POST /rpc/v2/work-items.approve must be recorded as L2 blocked mutations'
  );
  assert.ok(cdpResult.capturedCookieHeader?.includes(`ORBIT_TICKET=${ORBIT_SESSION_TICKET}`));

  // 2) Workshop high-level wrapper summarizeWorkshopPortalProbe delivers cookie ONLY to local callback and blocks dotted .approve
  const localCookieVault = new Map();
  const summary = await summarizeWorkshopPortalProbe(
    {
      url: orbit.url,
      readProbes: [
        'POST:/rpc/v2/work-items.list',
        'POST:/rpc/v2/work-items.approve'
      ],
      timeoutMs: 25_000
    },
    {
      onLocalCookieCaptured(host, cookie) {
        localCookieVault.set(host, cookie);
      },
      hasLocalCookieForHost(host) {
        return localCookieVault.has(host);
      }
    }
  );

  assert.equal(summary.ok, true);
  assert.equal(orbit.stats.approveMutationHits, 0, 'summarizeWorkshopPortalProbe must keep approveMutationHits === 0');
  assert.equal(localCookieVault.get(orbit.host)?.cookieHeader.includes(ORBIT_SESSION_TICKET), true);
  const serializedSummary = JSON.stringify(summary);
  assert.equal(serializedSummary.includes(ORBIT_SESSION_TICKET), false, 'Workshop summary must never leak session cookie');
  assert.equal(serializedSummary.includes(ORBIT_CANARY_INLINE_TOKEN), false);
  assert.equal(serializedSummary.includes(ORBIT_CANARY_QUERY_SECRET), false);
});

test('SIM-05 Part 2 (Full Blind-Oracle E2E): L0/L1/L2 nested envelope+cursor discovery -> L2 TS compilation & zero-env Holdout subprocess -> SQLite AdapterFoundation cursor sync -> Safe Degradation in EnterpriseNextGenProjector & BusinessContext', async () => {
  const orbit = await startUnknownOrbitRpcPlatform({ autoAttemptApproveOnLoad: false });
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-sim05-blind-'));
  const disposers = [];
  try {

  // =========================================================================
  // STEP 1: L0/L1/L2 Browser Exploration & SanitizedObservationBundle Export
  // =========================================================================
  let localCapturedAuthB;
  const bundlePath = join(tempRoot, 'orbit-observation-bundle.json');
  const explore = await runBrowserExplorationSession({
    bundleId: 'obs.chronogrid.orbit.v2',
    entryUrl: orbit.url,
    allowedHosts: [orbit.host],
    platformLabel: 'ChronoGrid Orbit Delivery Matrix',
    targetPlatformVersion: 'chronogrid-orbit-2.0',
    outputBundlePath: bundlePath,
    onAuthBSessionCookie(cookieInfo) {
      localCapturedAuthB = cookieInfo;
    },
    async browseScenario({ page, captureDom, waitForNetworkIdle }) {
      await page.click('#btn-sso-login');
      await page.waitForFunction(() => document.body.dataset.matrixReady === 'true');
      await waitForNetworkIdle();
      await captureDom();

      // Click dangerous mutating button in UI -> active L2 route guard MUST abort in-flight!
      await page.click('#btn-approve-orbit');
      await page.waitForFunction(() => document.getElementById('approve-outcome')?.textContent === 'blocked-by-l2-guard');
    },
    l1Probes: [
      { method: 'POST', path: '/rpc/v2/work-items.list', body: { cursor: 'cur_orbit_8f2a_p2', limit: 2 } },
      { method: 'POST', path: '/rpc/v2/action-units.list', body: { cursor: 'cur_units_c3d1_p2', limit: 3 } },
      { method: 'POST', path: '/rpc/v2/work-items.approve', body: { orbitCode: 'ORB-401', decision: 'APPROVE' } }
    ],
    l2GuardChecks: [
      { method: 'POST', path: '/rpc/v2/work-items.approve', body: { orbitCode: 'ORB-401', decision: 'APPROVE' } }
    ]
  });

  assert.equal(orbit.stats.approveMutationHits, 0, 'Zero mutating .approve hits allowed during L0/L1/L2 exploration');
  assert.ok(localCapturedAuthB?.cookieHeader.includes(`ORBIT_TICKET=${ORBIT_SESSION_TICKET}`));

  // Zero secrets in exported observation bundle on disk
  const rawBundleJson = readFileSync(bundlePath, 'utf8');
  for (const secret of [
    ORBIT_SESSION_TICKET,
    ORBIT_CANARY_INLINE_TOKEN,
    ORBIT_CANARY_QUERY_SECRET,
    ORBIT_CANARY_SSO_PASS
  ]) {
    assert.equal(rawBundleJson.includes(secret), false, `Observation bundle leaked secret: ${secret.slice(0, 8)}`);
  }
  const reimported = await importSanitizedBundle(rawBundleJson);
  assert.equal(reimported.ok, true);
  const bundle = reimported.value;
  assert.equal(findForbiddenSecretPath(bundle), undefined);
  assert.equal(bundle.sanitizationSummary.verifiedZeroSecrets, true);

  // Verify nested `envelope.records` + opaque `envelope.nextCursor` pagination & field clues discovered!
  const l0WorkItemsEx = bundle.exchanges.find(ex => ex.tier === 'L0-passive' && ex.path === '/rpc/v2/work-items.list');
  assert.ok(l0WorkItemsEx);
  assert.equal(l0WorkItemsEx.paginationHint?.style, 'cursor');
  assert.equal(l0WorkItemsEx.paginationHint?.requestCursorField, 'cursor');
  assert.equal(l0WorkItemsEx.paginationHint?.responseItemsField, 'envelope.records');
  assert.equal(l0WorkItemsEx.paginationHint?.responseNextCursorField, 'envelope.nextCursor');
  assert.equal(l0WorkItemsEx.paginationHint?.hasMoreObserved, true);

  const statusClue = bundle.fieldClues.find(c => c.fieldPath === 'statusEnum');
  assert.ok(statusClue, 'inferFieldClues must extract statusEnum from nested envelope.records[]');
  assert.equal(statusClue.possibleRole, 'status');
  assert.ok(statusClue.sampleValues?.includes('ST_WAIT_QA'));
  assert.ok(statusClue.sampleValues?.includes('ST_DEV_ACTIVE'));
  assert.ok(statusClue.sampleValues?.includes('ST_UNKNOWN_99'));

  const targetDayClue = bundle.fieldClues.find(c => c.fieldPath === 'targetDay');
  assert.ok(targetDayClue, 'inferFieldClues must extract nullable targetDay from nested envelope.records[]');
  assert.equal(targetDayClue.possibleRole, 'date');

  // Verify `.approve` blocked and excluded from candidateOperations
  assert.ok(bundle.blockedEndpoints.some(b => b.path === '/rpc/v2/work-items.approve' && b.admittedToReadOnlySync === false));
  assert.equal(bundle.candidateOperations.some(op => op.key.includes('approve')), false);
  assert.equal(bundle.candidateOperations.every(op => op.readOnly === true), true);

  // =========================================================================
  // STEP 2: L2 Adapter Compilation + Zero-Env Isolated Subprocess Holdout Validator & Packaging
  // =========================================================================
  const tsModuleEntry = 'connectors/orbit-rpc-v2.ts';
  const tsModuleSource = generateOrbitL2TypeScriptModuleFromObservation(bundle);
  const tsModuleSha = computeSha256Digest(tsModuleSource);
  const customModulesSource = { [tsModuleEntry]: tsModuleSource };

  const assembled = await assembleEnterpriseSubstrate({
    packageId: 'enterprise.chronogrid.orbit',
    packageVersion: '1.0.0',
    plugins: [{ pluginId: 'enterprise.chronogrid.orbit-rpc', pluginVersion: '1.0.0' }],
    customModules: [
      {
        moduleId: 'orbit-rpc-v2',
        pluginId: 'enterprise.chronogrid.orbit-rpc',
        entry: tsModuleEntry,
        exportName: 'createChronoGridOrbitPlugin',
        sha256: tsModuleSha,
        language: 'ts',
        description: 'Blind-oracle L2 connector & mapper for ChronoGrid Orbit RPC v2',
        groupKey: 'orbit-initiatives'
      }
    ],
    topology: [
      {
        instanceId: 'inst-orbit-main',
        sourceInstanceId: 'orbit-main',
        pluginId: 'enterprise.chronogrid.orbit-rpc',
        pluginVersion: '1.0.0',
        label: 'ChronoGrid Orbit 交付矩阵',
        targetPlatformVersion: 'chronogrid-orbit-2.0',
        authMode: 'browser-session',
        allowedHosts: [orbit.host],
        allowedOperations: ['orbit.work_items.list', 'orbit.action_units.list'],
        scopeConfig: {
          baseUrl: orbit.baseUrl,
          pageSize: 2,
          operations: {
            'orbit.work_items.list': {
              method: 'POST',
              path: '/rpc/v2/work-items.list'
            },
            'orbit.action_units.list': {
              method: 'POST',
              path: '/rpc/v2/action-units.list'
            }
          }
        }
      }
    ],
    semantics: [
      {
        formatVersion: '0.1',
        semanticId: 'sem.orbit.unknown-degrade',
        version: '1',
        kind: 'state-term',
        applicability: { platform: 'chronogrid-orbit' },
        definition: 'Unrecognized Orbit status enums preserve completion=unknown without fabricating dates or phases',
        canonicalTarget: 'state.completion=unknown',
        groupKey: 'orbit-initiatives',
        evidenceRefs: ['obs.chronogrid.orbit.v2']
      }
    ],
    correlationRules: [
      {
        ruleId: 'orbit.unit.parent-code',
        version: '1',
        description: 'Link Orbit execution unit to initiative by exact displayId',
        fromKinds: ['work.task'],
        targetKind: 'work.requirement',
        relationType: 'belongs_to',
        matchMode: 'exact-display-id',
        sourceField: 'requirementRef',
        groupKey: 'orbit-corr',
        evidenceRefs: ['obs.chronogrid.orbit.v2']
      }
    ],
    identityRules: [],
    standards: [
      {
        standardId: 'std.orbit.evidence',
        version: '1.0.0',
        category: 'engineering-constraint',
        title: '未知枚举与缺失排期安全降级规范',
        summary: '上游未提供承诺日期或出现未知枚举时必须保留 unknown 与缺失标记',
        rules: ['禁止为缺失 targetDay/dueDay 的记录编造承诺排期']
      }
    ],
    authorities: [],
    consumptionHints: [],
    layers: [
      {
        layerId: 'orbit-standalone-units',
        version: '1',
        title: 'Orbit 独立行动项图层',
        presentation: 'timeline-track',
        defaultVisible: true,
        order: 10,
        groupKey: 'orbit-layers',
        filter: { standaloneOnly: true }
      }
    ],
    fixtures: [
      { fixtureId: 'fx-orbit-pos', description: 'Valid Orbit envelope records including ST_UNKNOWN_99', kind: 'positive', groupKey: 'orbit-initiatives' },
      { fixtureId: 'fx-orbit-neg', description: 'Malformed record missing orbitCode/headline rejected', kind: 'counterexample', groupKey: 'orbit-initiatives' }
    ],
    evidenceRefs: ['obs.chronogrid.orbit.v2']
  });

  assert.equal(assembled.ok, true);
  const manifest = assembled.value.manifest;
  const manifestDigest = await computeManifestDigest(manifest);

  // Inject canary secrets into parent process.env to prove zero-env isolation in BOTH Holdout validator and L2 hot-loader!
  const prevCanary = process.env.WORKNERVE_BLIND_CANARY_SECRET;
  const prevGitLab = process.env.GITLAB_TOKEN;
  const prevRawCookie = process.env.ORBIT_RAW_COOKIE;
  process.env.WORKNERVE_BLIND_CANARY_SECRET = 'ghp-parentenvcanarysecret9988776655';
  process.env.GITLAB_TOKEN = 'glpat-parentgitlabsecret1122334455';
  process.env.ORBIT_RAW_COOKIE = `ORBIT_TICKET=${ORBIT_SESSION_TICKET}`;

  try {
    const validationReport = await runIndependentAdapterValidator({
      manifest,
      customModulesSource,
      holdoutCases: [
        {
          caseId: 'holdout-pos-envelope-cursor',
          kind: 'positive',
          groupKey: 'orbit-initiatives',
          pluginId: 'enterprise.chronogrid.orbit-rpc',
          expectedMinItems: 2,
          input: {
            capabilityKey: 'requirements.read',
            mode: 'baseline',
            query: { pageSize: 2 },
            mockPortResponses: {
              'orbit.work_items.list': {
                ok: true,
                envelope: {
                  records: [
                    { orbitUid: 'h-1', orbitCode: 'ORB-H1', headline: 'Holdout known item', statusEnum: 'ST_WAIT_QA', targetDay: '2027-02-01' },
                    { orbitUid: 'h-2', orbitCode: 'ORB-H2', headline: 'Holdout unknown undated item', statusEnum: 'ST_UNKNOWN_99', targetDay: null }
                  ],
                  nextCursor: null
                }
              }
            }
          }
        },
        {
          caseId: 'holdout-neg-drift-envelope',
          kind: 'counterexample',
          groupKey: 'orbit-initiatives',
          pluginId: 'enterprise.chronogrid.orbit-rpc',
          expectReject: true,
          input: {
            capabilityKey: 'requirements.read',
            mode: 'baseline',
            query: {},
            mockPortResponses: {
              'orbit.work_items.list': { unexpectedRoot: [] }
            }
          }
        },
        {
          caseId: 'holdout-neg-malformed-record',
          kind: 'counterexample',
          groupKey: 'orbit-initiatives',
          pluginId: 'enterprise.chronogrid.orbit-rpc',
          expectReject: true,
          input: { orbitUid: 'bad-1', orbitCode: '', headline: '' }
        }
      ]
    });

    assert.equal(validationReport.validatorMode, 'independent-subprocess');
    assert.equal(validationReport.passed, true, `Holdout validator failed: ${JSON.stringify(validationReport.cases)}`);
    assert.equal(validationReport.failedCases, 0);
    assert.equal(findForbiddenSecretPath(validationReport), undefined);

    const adaptersRootDir = join(tempRoot, 'packaged-adapters');
    const packaged = packageEnterpriseAdapterPlugin({
      manifest,
      approvedDigest: manifestDigest,
      approvedBy: 'owner:blind-oracle',
      approvedAt: '2026-12-26T10:00:00Z',
      adaptersRootDir,
      registerInProfile: false,
      customModulesSource,
      validationReport
    });

    assert.equal(packaged.pluginName, '@worknerve-enterprise/chronogrid-orbit');
    assert.equal(packaged.customModulesCount, 1);

    // Scan every packaged file on disk to guarantee zero leaked env vars or session secrets
    const scanDirForSecrets = dir => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDirForSecrets(full);
        } else {
          const text = readFileSync(full, 'utf8');
          for (const forbidden of [
            ORBIT_SESSION_TICKET,
            ORBIT_CANARY_INLINE_TOKEN,
            ORBIT_CANARY_QUERY_SECRET,
            ORBIT_CANARY_SSO_PASS,
            'ghp-parentenvcanarysecret9988776655',
            'glpat-parentgitlabsecret1122334455'
          ]) {
            assert.equal(text.includes(forbidden), false, `Packaged file ${full} leaked secret`);
          }
        }
      }
    };
    scanDirForSecrets(packaged.pluginDir);

    // =========================================================================
    // STEP 3: Install & Multi-Page Cursor Sync via Formal PersistentAdapterFoundation + EnterpriseNextGenProjector
    // =========================================================================
    const inst = manifest.topology[0];
    const endpoints = deriveEndpointsForTopologyInstance(inst);
    assert.ok(endpoints['orbit-main::orbit.work_items.list']);
    assert.ok(endpoints['orbit-main::orbit.action_units.list']);
    assert.equal(
      Object.keys(endpoints).some(k => k.includes('approve')),
      false,
      'Trusted transport endpoints must contain zero mutating operations'
    );

    let nowMs = Date.parse('2026-12-26T10:00:00Z');
    const clock = () => nowMs;
    const nowIso = () => new Date(nowMs).toISOString();

    const foundation = await openPersistentAdapterFoundation({
      businessDbPath: join(tempRoot, 'business-blind.sqlite'),
      credentialDbPath: join(tempRoot, 'credentials-blind.sqlite'),
      plugins: [],
      transport: createScopedHttpTransport({ endpoints }),
      clock,
      nowIso
    });
    disposers.push(() => foundation.close());

    // Hot-load compiled L2 plugin from packaged disk directory (runs inside zero-env isolated subprocess!)
    const loadedL2 = await hotRegisterL2CustomModules(manifest, foundation.pluginRegistry, {
      adaptersRootDir
    });
    disposers.push(() => {
      for (const item of loadedL2) item.dispose();
    });
    assert.equal(loadedL2.length, 1);

    const installed = await foundation.installAssetPackage(manifest, {
      approvedDigest: manifestDigest,
      approvedBy: 'owner:blind-oracle',
      approvedAt: nowIso()
    });
    assert.equal(installed.ok, true);

    const subject = 'lin.wei';
    const grant = foundation.grant(subject);
    foundation.setCredential(subject, 'orbit-main', {
      mode: 'browser-session',
      cookieHeader: localCapturedAuthB.cookieHeader,
      expiresAt: localCapturedAuthB.expiresAt
    });

    const reqBinding = foundation.bindTopologyInstance(inst, 'requirements.read');
    const taskBinding = foundation.bindTopologyInstance(inst, 'tasks.read');
    assert.equal(reqBinding.ok, true);
    assert.equal(taskBinding.ok, true);

    const connCheck = await foundation.checkInstanceConnection({
      subject,
      accessEpoch: grant.accessEpoch,
      generation: grant.generation,
      binding: reqBinding.value,
      runId: 'sim05-check-1',
      scopeKey: 'orbit-main',
      signal: new AbortController().signal
    });
    assert.equal(connCheck.ok, true);
    assert.equal(connCheck.value.versionDrift, false);

    const cursorCallsBeforeSync = {
      wi: orbit.stats.workItemCursors.length,
      au: orbit.stats.actionUnitCursors.length
    };

    const scheduler = createSyncScheduler({ clock, nowIso });
    const syncRes = await scheduler.runSync({
      subject,
      topologyBySource: new Map([[inst.sourceInstanceId, inst]]),
      bindingsByInstance: new Map([[inst.sourceInstanceId, [reqBinding.value, taskBinding.value]]]),
      signal: new AbortController().signal,
      force: true,
      reconcileBaseline: true,
      getCheckpoint: (subj, sid, cap, scope) => foundation.getCheckpoint(subj, sid, cap, scope),
      clearCheckpoint: (subj, sid, cap, scope) => foundation.clearCheckpoint(subj, sid, cap, scope),
      reconcileSourceBaseline: ({ subject: subj, sourceInstanceId, entityKinds, retainEntityIds }) => {
        foundation.reconcileSourceBaseline({
          subject: subj,
          accessEpoch: grant.accessEpoch,
          generation: grant.generation,
          sourceInstanceId,
          entityKinds,
          retainEntityIds
        });
      },
      syncPage: ({ subject: subj, binding, request, runId, scopeKey, signal }) =>
        foundation.syncInstancePage({
          subject: subj,
          accessEpoch: grant.accessEpoch,
          generation: grant.generation,
          binding,
          request,
          runId,
          scopeKey,
          signal,
          reconcileBaseline: false
        })
    });

    assert.equal(syncRes.allOk, true, `Sync failed: ${JSON.stringify(syncRes.results)}`);
    assert.equal(orbit.stats.approveMutationHits, 0, 'Sync must perform 0 mutating .approve hits');

    // Both capabilities traversed 2 opaque cursor pages (`__INITIAL__` -> `cur_*_p2`)
    const reqUnitRes = syncRes.results.find(r => r.capability === 'requirements.read');
    const taskUnitRes = syncRes.results.find(r => r.capability === 'tasks.read');
    assert.equal(reqUnitRes?.ok, true);
    assert.equal(reqUnitRes?.pagesRead, 2);
    assert.equal(taskUnitRes?.ok, true);
    assert.equal(taskUnitRes?.pagesRead, 2);
    assert.deepEqual(orbit.stats.workItemCursors.slice(cursorCallsBeforeSync.wi), ['__INITIAL__', 'cur_orbit_8f2a_p2']);
    assert.deepEqual(orbit.stats.actionUnitCursors.slice(cursorCallsBeforeSync.au), ['__INITIAL__', 'cur_units_c3d1_p2']);

    // =========================================================================
    // STEP 4: Evidence-Insufficient Safe Degradation & Blind-Oracle Projection Assertions
    // =========================================================================
    const graphRes = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
    assert.equal(graphRes.ok, true);
    const graph = graphRes.value;

    assert.equal(graph.requirements.length, 4, 'All 4 initiatives across opaque cursor pages must be persisted');
    assert.equal(graph.tasks.length, 5, 'All 5 execution units across opaque cursor pages must be persisted');

    // Canonical safe degradation checks before projection
    const rawOrb403 = graph.requirements.find(r => r.displayId === 'ORB-403');
    assert.ok(rawOrb403);
    assert.equal(rawOrb403.state.completion, 'unknown', 'ST_UNKNOWN_99 requirement must preserve completion=unknown');
    assert.equal(rawOrb403.state.sourceState, 'ST_UNKNOWN_99');
    assert.equal(rawOrb403.state.phase, undefined, 'ST_UNKNOWN_99 must not fabricate a canonical phase');
    assert.equal(rawOrb403.plannedDate, undefined, 'Missing targetDay must not fabricate canonical plannedDate');
    assert.equal(rawOrb403.actualDate, undefined, 'Missing actualDay must not fabricate canonical actualDate');

    const rawUnit902 = graph.tasks.find(t => t.displayId === 'UNIT-902');
    assert.ok(rawUnit902);
    assert.equal(rawUnit902.state.completion, 'unknown');
    assert.equal(rawUnit902.plannedDate, undefined);

    const rawUnit903 = graph.tasks.find(t => t.displayId === 'UNIT-903');
    assert.ok(rawUnit903);
    assert.equal(rawUnit903.state.completion, 'unknown');
    assert.equal(rawUnit903.requirementRef, undefined);
    assert.equal(rawUnit903.plannedDate, undefined);

    // Ambiguous cross-ref (`跨境清分路由引擎改造`) matches BOTH ORB-402 and ORB-403 -> status === 'candidate'
    const ambigRel = graph.relations.find(rel => rel.fromId === 'unit-uid-905');
    assert.ok(ambigRel, 'Ambiguous topic hint must produce a candidate relation record');
    assert.equal(ambigRel.status, 'candidate', 'Duplicate target match must degrade to candidate, never silent misbinding');
    assert.deepEqual([...(ambigRel.candidateTargetIds ?? [])].sort(), ['orb-uid-402', 'orb-uid-403']);

    // Project through formal CustomLayerProjector + EnterpriseNextGenProjector + strict NextGen Observation Validator
    const layersRes = foundation.projectSubjectLayers(subject, grant.accessEpoch, grant.generation);
    assert.equal(layersRes.ok, true);
    const projected = projectEnterpriseToNextGen(graph, [], layersRes.value, {
      sourceRevision: foundation.getCommitRevision(subject),
      observedAt: nowIso(),
      subjectPersonId: subject,
      ruleVersion: `${manifest.packageId}@${manifest.packageVersion}`
    });

    const nextGenValid = validateAndMapNextGenObservation(projected.snapshot);
    assert.equal(
      nextGenValid.status,
      'ok',
      nextGenValid.status === 'invalid' ? nextGenValid.errors.join('\n') : ''
    );

    assert.deepEqual(
      projected.snapshot.requirements.map(r => r.id),
      ['ORB-401', 'ORB-402', 'ORB-403', 'ORB-404']
    );

    // 1) ORB-401 (ST_WAIT_QA, known date 2027-01-15) & ORB-404 (ST_SHIPPED_OK, completed)
    const proj401 = projected.snapshot.requirements.find(r => r.id === 'ORB-401');
    assert.ok(proj401);
    assert.equal(proj401.lifecycle, 'active');
    assert.equal(proj401.scheduleCoverage, 'complete');
    assert.equal(proj401.currentPlan, '2027-01-15');
    assert.equal(projected.snapshot.provenance?.['ORB-401.plannedDate']?.authoritative, true);
    assert.equal(projected.snapshot.provenance?.['ORB-401.state']?.authoritative, true);

    const proj404 = projected.snapshot.requirements.find(r => r.id === 'ORB-404');
    assert.ok(proj404);
    assert.equal(proj404.lifecycle, 'completed');
    assert.equal(proj404.currentPlan, '2026-12-20');

    // 2) ORB-403 (ST_UNKNOWN_99 + missing targetDay) + child UNIT-902 (ST_UNKNOWN_99 + missing dueDay)
    const proj403 = projected.snapshot.requirements.find(r => r.id === 'ORB-403');
    assert.ok(proj403);
    assert.equal(proj403.lifecycle, 'active', 'Unknown status must NEVER fabricate completed lifecycle');
    assert.equal(proj403.coverage, 'partial');
    assert.equal(proj403.scheduleCoverage, 'partial', 'Missing date must mark scheduleCoverage=partial');
    assert.ok(proj403.limitations.some(msg => msg.includes('未提供原始交付日期')));
    assert.ok(proj403.limitations.some(msg => msg.includes('ST_UNKNOWN_99')));
    assert.equal(
      projected.snapshot.provenance?.['ORB-403.plannedDate'],
      undefined,
      'Missing source date must NEVER record authoritative plannedDate provenance'
    );
    assert.equal(projected.snapshot.provenance?.['ORB-403.state']?.authoritative, false);
    assert.match(projected.snapshot.provenance?.['ORB-403.state']?.conflict ?? '', /ST_UNKNOWN_99/);

    assert.equal(proj403.phases.length, 1);
    assert.equal(proj403.phases[0].state, 'unknown', 'Phase backed only by ST_UNKNOWN_99 task must preserve state=unknown');
    assert.equal(proj403.phases[0].plannedDate, undefined, 'Undated phase on undated requirement must keep plannedDate=undefined');
    assert.equal(proj403.phases[0].plannedWindow, undefined);
    const projUnit902 = proj403.phases[0].tasks[0];
    assert.equal(projUnit902.id, 'UNIT-902');
    assert.equal(projUnit902.state, 'unknown', 'ST_UNKNOWN_99 task must preserve state=unknown');
    assert.equal(projUnit902.plannedDate, undefined);
    assert.equal(projUnit902.actualDate, undefined);
    assert.equal(projected.snapshot.provenance?.['UNIT-902.plannedDate'], undefined);
    assert.equal(projected.snapshot.provenance?.['UNIT-902.state']?.authoritative, false);

    // 3) ORB-402 (dated 2027-01-22) with undated child UNIT-904: child task must NOT fabricate plannedDate!
    const proj402 = projected.snapshot.requirements.find(r => r.id === 'ORB-402');
    assert.ok(proj402);
    assert.equal(proj402.scheduleCoverage, 'complete');
    assert.equal(proj402.currentPlan, '2027-01-22');
    const projUnit904 = proj402.phases[0].tasks.find(tk => tk.id === 'UNIT-904');
    assert.ok(projUnit904);
    assert.equal(projUnit904.plannedDate, undefined, 'Undated child task on dated requirement must keep plannedDate=undefined');
    assert.equal(projected.snapshot.provenance?.['UNIT-904.plannedDate'], undefined);

    // 4) Standalone tasks: UNIT-903 (ST_UNKNOWN_99 + missing date) & UNIT-905 (ambiguous cross-ref kept unlinked!)
    const standaloneIds = (projected.snapshot.standaloneTasks ?? []).map(st => st.id);
    assert.ok(standaloneIds.includes('UNIT-903'));
    assert.ok(standaloneIds.includes('UNIT-905'), 'Ambiguously matched task must NOT silently bind to a single requirement');
    const projUnit903 = projected.snapshot.standaloneTasks.find(st => st.id === 'UNIT-903');
    assert.ok(projUnit903);
    assert.equal(projUnit903.state, 'unknown');
    assert.equal(projUnit903.plannedDate, undefined);
    assert.equal(projected.snapshot.provenance?.['UNIT-903.plannedDate'], undefined);
    assert.equal(projected.snapshot.provenance?.['UNIT-903.state']?.authoritative, false);

    const candRels = projected.snapshot.candidateRelations ?? [];
    assert.equal(candRels.length, 2);
    assert.deepEqual(candRels.map(c => `${c.fromId}->${c.toId}`).sort(), [
      'UNIT-905->ORB-402',
      'UNIT-905->ORB-403'
    ]);
    assert.equal(
      projected.snapshot.edges.some(e => e.from === 'UNIT-905' || e.to === 'UNIT-905'),
      false,
      'Ambiguous candidate relation must emit zero fabricated confirmed edges'
    );

    // 5) UnifiedBusinessContextService headless queryWorkspace & evidence over the persisted blind-oracle graph
    const bizContext = createUnifiedBusinessContext(foundation, { nowIso });
    const queried = bizContext.queryWorkspace(subject, grant.accessEpoch, grant.generation);
    assert.equal(queried.ok, true);
    assert.equal(queried.value.snapshot.requirements.length, 4);
    assert.ok(queried.value.mapLayers.some(l => l.id === 'orbit-standalone-units'));
    const ws403 = queried.value.snapshot.requirements.find(r => r.id === 'ORB-403');
    assert.ok(ws403);
    assert.equal(ws403.scheduleCoverage, 'partial');
    assert.ok(ws403.limitations.some(msg => msg.includes('ST_UNKNOWN_99')));

    const evid403 = bizContext.evidence(subject, grant.accessEpoch, grant.generation, 'ORB-403');
    assert.equal(evid403.ok, true);
    assert.deepEqual(evid403.value.evidenceRefs, ['orbit:orbit-main:wi:ORB-403']);
    assert.equal(evid403.value.candidateRelations.length, 1);
    assert.deepEqual([...evid403.value.candidateRelations[0].targetIds].sort(), ['orb-uid-402', 'orb-uid-403']);
  } finally {
    if (prevCanary === undefined) delete process.env.WORKNERVE_BLIND_CANARY_SECRET;
    else process.env.WORKNERVE_BLIND_CANARY_SECRET = prevCanary;
    if (prevGitLab === undefined) delete process.env.GITLAB_TOKEN;
    else process.env.GITLAB_TOKEN = prevGitLab;
    if (prevRawCookie === undefined) delete process.env.ORBIT_RAW_COOKIE;
    else process.env.ORBIT_RAW_COOKIE = prevRawCookie;
  }
  } finally {
    for (const dispose of disposers.reverse()) {
      try { dispose(); } catch { /* ignore */ }
    }
    await orbit.close();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('SIM-05 Part 3 (L1 Declarative Generalization): createJsonPortalPlugin traverses opaque nextCursor over nested envelope.records and safely degrades ST_UNKNOWN_99', async () => {
  const orbit = await startUnknownOrbitRpcPlatform({ autoAttemptApproveOnLoad: false });
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-sim05-l1-decl-'));
  let foundation;
  try {

  const pluginId = 'enterprise.chronogrid.declarative';
  const inst = {
    instanceId: 'inst-orbit-l1',
    sourceInstanceId: 'orbit-l1',
    pluginId,
    pluginVersion: '1.0.0',
    label: 'ChronoGrid Orbit L1 Declarative',
    authMode: 'browser-session',
    allowedHosts: [orbit.host],
    allowedOperations: ['portal.req.query', 'portal.todo.list'],
    scopeConfig: {
      baseUrl: orbit.baseUrl,
      pageSize: 2,
      reqEndpoint: {
        method: 'POST',
        path: '/rpc/v2/work-items.list',
        cursorParam: 'cursor',
        itemsPath: 'envelope.records',
        nextCursorPath: 'envelope.nextCursor',
        fieldMap: {
          id: 'orbitUid',
          displayId: 'orbitCode',
          title: 'headline',
          status: 'statusEnum',
          plannedDate: 'targetDay',
          actualDate: 'actualDay',
          owner: 'leadHandle'
        },
        statusMap: {
          ST_DEV_ACTIVE: { phase: 'implementation', completion: 'not-complete' },
          ST_WAIT_QA: { phase: 'verification', completion: 'not-complete' },
          ST_SHIPPED_OK: { phase: 'release', completion: 'complete' }
        }
      },
      todoEndpoint: {
        method: 'POST',
        path: '/rpc/v2/action-units.list',
        cursorParam: 'cursor',
        itemsPath: 'envelope.records',
        nextCursorPath: 'envelope.nextCursor',
        fieldMap: {
          id: 'unitUid',
          displayId: 'unitCode',
          title: 'caption',
          taskType: 'unitCategory',
          status: 'statusEnum',
          requirementRef: 'parentOrbitCode',
          plannedDate: 'dueDay',
          actualDate: 'finishedDay',
          assignee: 'assigneeHandle'
        },
        statusMap: {
          ST_DEV_ACTIVE: { phase: 'implementation', completion: 'not-complete' },
          ST_WAIT_QA: { phase: 'verification', completion: 'not-complete' },
          ST_SHIPPED_OK: { phase: 'release', completion: 'complete' }
        }
      }
    }
  };

  const endpoints = deriveEndpointsForTopologyInstance(inst);
  foundation = await openPersistentAdapterFoundation({
    businessDbPath: join(tempRoot, 'l1-business.sqlite'),
    credentialDbPath: join(tempRoot, 'l1-creds.sqlite'),
    plugins: [createJsonPortalPlugin({ pluginId })],
    transport: createScopedHttpTransport({ endpoints })
  });

  const subject = 'su.yan';
  const grant = foundation.grant(subject);
  foundation.setCredential(subject, 'orbit-l1', {
    mode: 'browser-session',
    cookieHeader: `ORBIT_TICKET=${ORBIT_SESSION_TICKET}`,
    expiresAt: new Date(Date.now() + 3600_000).toISOString()
  });

  const reqBinding = foundation.bindTopologyInstance(inst, 'requirements.read');
  const taskBinding = foundation.bindTopologyInstance(inst, 'tasks.read');
  assert.equal(reqBinding.ok, true);
  assert.equal(taskBinding.ok, true);

  const scheduler = createSyncScheduler();
  const syncRes = await scheduler.runSync({
    subject,
    topologyBySource: new Map([[inst.sourceInstanceId, inst]]),
    bindingsByInstance: new Map([[inst.sourceInstanceId, [reqBinding.value, taskBinding.value]]]),
    signal: new AbortController().signal,
    force: true,
    reconcileBaseline: true,
    syncPage: ({ subject: subj, binding, request, runId, scopeKey, signal }) =>
      foundation.syncInstancePage({
        subject: subj,
        accessEpoch: grant.accessEpoch,
        generation: grant.generation,
        binding,
        request,
        runId,
        scopeKey,
        signal,
        reconcileBaseline: false
      })
  });

  assert.equal(syncRes.allOk, true);
  assert.equal(orbit.stats.approveMutationHits, 0);

  const graphRes = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
  assert.equal(graphRes.ok, true);
  assert.equal(graphRes.value.requirements.length, 4);
  assert.equal(graphRes.value.tasks.length, 5);

  const l1Orb403 = graphRes.value.requirements.find(r => r.displayId === 'ORB-403');
  assert.ok(l1Orb403);
  assert.equal(l1Orb403.state.completion, 'unknown', 'L1 createJsonPortalPlugin must degrade unmapped ST_UNKNOWN_99 to unknown');
  assert.equal(l1Orb403.state.phase, undefined, 'L1 createJsonPortalPlugin must not fabricate phase for ST_UNKNOWN_99');
  assert.equal(l1Orb403.plannedDate, undefined);

  // Project L1 graph with a phaseless unknown requirement (ORB-403 with 0 tasks when filtered) to also verify phase.state=unknown edge case
  const phaselessUnknownProj = projectEnterpriseToNextGen(
    {
      ...graphRes.value,
      requirements: [{ ...l1Orb403, state: { phase: 'verification', completion: 'unknown', sourceState: 'ST_UNKNOWN_99' } }],
      tasks: []
    },
    [],
    projectCustomLayers({ enterpriseLayers: [], personalLayers: [], snapshot: graphRes.value, calendars: [] }),
    {
      sourceRevision: 1,
      observedAt: '2026-12-26T10:00:00Z',
      subjectPersonId: subject
    }
  );
  assert.equal(validateAndMapNextGenObservation(phaselessUnknownProj.snapshot).status, 'ok');
  assert.equal(phaselessUnknownProj.snapshot.requirements[0].phases[0].state, 'unknown');
  } finally {
    foundation?.close();
    await orbit.close();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
