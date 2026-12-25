// Full Real-DSH Single-Backbone Lifecycle E2E against REAL `D:\tools\dsh`
// with a completely blank temporary `DSH_HOME`:
//   1. Clean install of `@worknerve/dsh-plugin` + `@worknerve/dsh-workshop-plugin`
//      (verifying zero Playwright runtime deps and dynamic subject identity).
//   2. Zero-Playwright Pure-CDP browser exploration via Workshop (`worknerve_workshop_probe_browser`)
//      against a local mock self-built portal (L0/L1/L2 + Auth-B cookie capture + 0 mutations).
//   3. Compile & independently validate an L2 custom ESM enterprise connector/mapper via Workshop
//      (`worknerve_workshop_build_adapter` in isolated subprocess) -> approve via
//      `POST /__worknerve_enterprise/approve-package` -> package as `@worknerve-enterprise/acme-full`
//      -> reboot DSH and verify all 3 plugins appear natively in DSH `插件`!
//   4. Real HTTP sync through L2 custom ESM connector + GitLab on single SQLite WAL backbone
//      (`enterprise-adapter.sqlite` only, zero `worknerve-nextgen.sqlite`):
//      ZERO `STANDALONE-TODO` / `ENTERPRISE-INIT` fake requirements, native `standaloneTasks`,
//      phaseless requirement (`phases: []`), `candidateRelations`, `provenance`, and `stale` source
//      preserving prior facts during outage.
//   5. Two-Tier Workspace Routing (`POST /__worknerve_next/suggest-workspace`):
//      observation prompt -> dedicated `WorkNerve 业务观察` workspace;
//      concrete code-fix prompt -> matched `pay-core` repo workspace.
//   6. 4-Dimension Global Session Recognition (`GET /__worknerve_next/session-recognition`)
//      against a real temporary git repo on branch `feat/PAY-2026-01-settlement`
//      + batch confirmation (`POST /__worknerve_next/confirm-recognitions`)
//      + automatic `hostArtifacts` observation on bound session turns.
//   7. Upgraded `worknerve_current_business` tool (`traverse`, `evidence`, `capabilities`, `feedback`).
//   8. T06 feedback triage (`PER-002` + `ED-07`/`KnowledgeGuard` local partial quarantine + upgrade
//      recovery), auto-rollback + `knownBad` blocking, dual-user isolation, and `leaveSpace` atomic cleanup!

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { computeManifestDigest } from '../../packages/worknerve/src/index.ts';
import { dismissDshPreview } from './atlas-ui-helpers.mjs';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const distDshDir = resolve(repoRoot, 'packages/dsh-plugin/dist/dsh');
const distWorkshopDir = resolve(repoRoot, 'packages/dsh-plugin/dist/dsh-workshop');
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
const exePath = join(desktopRoot, 'DeepSeek Harness.exe');
const cliPath = join(desktopRoot, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');

const PORTAL_COOKIE = 'PORTAL_SSO=acme_full_sso_session_991';
const GITLAB_TOKEN = 'glpat-acme-full-secret-token-777';

const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

function sha256Digest(content) {
  return `sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`;
}

// L2 Custom ESM Connector & Mapper for the ACME self-built portal
function buildAcmeCustomConnectorSource() {
  return `export function createAcmeFullPortalPlugin() {
  return {
    manifest: {
      pluginId: 'enterprise.acme.full-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: '${ADAPTER_SDK_VERSION}',
      readOnly: true,
      supportedAuthModes: ['browser-session', 'public'],
      operations: [
        { key: 'portal.req.query', method: 'POST', readOnly: true, description: 'Query self-built requirements' },
        { key: 'portal.todo.list', method: 'GET', readOnly: true, description: 'List self-built tasks and standalone todos' }
      ],
      capabilities: [
        {
          key: 'requirements.read',
          streamKey: 'acme-reqs',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: 'acme/1',
          operationKeys: ['portal.req.query']
        },
        {
          key: 'tasks.read',
          streamKey: 'acme-tasks',
          dependsOn: [],
          modes: ['baseline'],
          cursorContractVersion: 'acme/1',
          operationKeys: ['portal.todo.list']
        }
      ],
      mapperVersion: 'acme-full-map/1'
    },
    connector: {
      async check(ctx, port) {
        const res = await port.read('portal.req.query', { page: 1 }, ctx.signal);
        if (!res.ok) return res;
        return { ok: true, value: { status: 'ok', serverVersion: 'acme-portal-2.0' } };
      },
      async readPage(ctx, req, port) {
        if (req.capabilityKey === 'requirements.read') {
          const res = await port.read('portal.req.query', { page: 1 }, ctx.signal);
          if (!res.ok) return res;
          const body = res.value?.data?.data ?? res.value?.data ?? res.value;
          const records = Array.isArray(body?.records) ? body.records : [];
          return {
            ok: true,
            value: {
              observations: records.map((rec, i) => ({
                source: {
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'acme.requirement',
                  externalId: String(rec?.storyCode ?? rec?.storyId ?? 'req-' + i)
                },
                record: rec,
                observedAt: ctx.observedAt
              })),
              candidateCheckpoint: 'acme-req:' + ctx.observedAt,
              coverage: 'complete'
            }
          };
        }
        if (req.capabilityKey === 'tasks.read') {
          const res = await port.read('portal.todo.list', {}, ctx.signal);
          if (!res.ok) return res;
          const body = res.value?.data?.data ?? res.value?.data ?? res.value;
          const list = Array.isArray(body?.list) ? body.list : [];
          return {
            ok: true,
            value: {
              observations: list.map((rec, i) => ({
                source: {
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'acme.todo',
                  externalId: String(rec?.taskCode ?? rec?.tid ?? 'todo-' + i)
                },
                record: rec,
                observedAt: ctx.observedAt
              })),
              candidateCheckpoint: 'acme-todo:' + ctx.observedAt,
              coverage: 'complete'
            }
          };
        }
        return { ok: false, error: { code: 'invalid-data', message: 'Unsupported capability: ' + req.capabilityKey } };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const tasks = [];
        const diagnostics = [];
        for (const obs of input.observations ?? []) {
          const rec = obs?.record;
          if (!rec || typeof rec !== 'object') {
            diagnostics.push({ code: 'invalid-record', message: 'Null or non-object record', groupKey: 'payments' });
            continue;
          }
          if (obs.source?.resourceType === 'acme.requirement' || rec.storyCode) {
            if (typeof rec.storyCode !== 'string' || typeof rec.storyName !== 'string' || !rec.storyName.trim()) {
              diagnostics.push({ code: 'invalid-requirement', message: 'Missing storyCode or storyName', groupKey: 'payments' });
              continue;
            }
            const state = {
              completion: rec.stateId === 'DONE' ? 'complete' : 'not-complete',
              sourceState: String(rec.stateId || 'OPEN')
            };
            if (typeof rec.phase === 'string' && rec.phase.trim()) {
              state.phase = rec.phase.trim();
            }
            requirements.push({
              kind: 'work.requirement',
              id: String(rec.storyId || rec.storyCode),
              displayId: rec.storyCode,
              title: rec.storyName.trim(),
              state,
              ...(typeof rec.releaseDay === 'string' ? { plannedDate: rec.releaseDay } : {}),
              ...(typeof rec.ownerName === 'string' ? { ownerRef: rec.ownerName } : {}),
              source: obs.source,
              evidenceRefs: ['acme-l2-mapper:' + rec.storyCode],
              groupKey: typeof rec.groupKey === 'string' ? rec.groupKey : 'payments'
            });
          } else if (obs.source?.resourceType === 'acme.todo' || rec.taskCode) {
            if (typeof rec.taskCode !== 'string' || typeof rec.summary !== 'string' || !rec.summary.trim()) {
              diagnostics.push({ code: 'invalid-task', message: 'Missing taskCode or summary', groupKey: 'ops' });
              continue;
            }
            tasks.push({
              kind: rec.category === 'INCIDENT' ? 'work.incident' : 'work.task',
              id: String(rec.tid || rec.taskCode),
              displayId: rec.taskCode,
              ...(typeof rec.category === 'string' ? { taskType: rec.category } : {}),
              title: rec.summary.trim(),
              state: {
                phase: rec.category === 'OPS' ? 'operations' : 'implementation',
                completion: rec.stateId === 'DONE' ? 'complete' : 'not-complete',
                sourceState: String(rec.stateId || 'OPEN')
              },
              ...(typeof rec.storyRef === 'string' && rec.storyRef.trim() ? { requirementRef: rec.storyRef.trim() } : {}),
              ...(typeof rec.dueDay === 'string' ? { plannedDate: rec.dueDay } : {}),
              ...(typeof rec.worker === 'string' ? { ownerRef: rec.worker } : {}),
              source: obs.source,
              evidenceRefs: ['acme-l2-mapper:' + rec.taskCode],
              groupKey: typeof rec.groupKey === 'string' ? rec.groupKey : 'ops'
            });
          }
        }
        return { requirements, tasks, diagnostics };
      }
    }
  };
}
`;
}

let mutationHits = 0;
let gitlabOutage = false;

async function startMockEnterpriseServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'PUT' || req.method === 'DELETE' || req.method === 'PATCH' || url.pathname.includes('delete')) {
      mutationHits += 1;
      return json(200, { mutated: true });
    }

    // Portal root page for pure-CDP zero-Playwright exploration (sets HttpOnly SSO cookie & triggers L0 reads)
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': [`${PORTAL_COOKIE}; Path=/; Max-Age=3600; HttpOnly`]
      });
      res.end(`<!doctype html>
<html>
<head><title>ACME Full Self-Built Portal</title></head>
<body>
  <h1>ACME Full Self-Built Portal</h1>
  <script>
    fetch('/portal/api/todos');
    fetch('/portal/api/requirements/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: 1 })
    });
  </script>
</body>
</html>`);
      return;
    }

    if (url.pathname === '/portal/api/requirements/search') {
      if (!String(req.headers.cookie ?? '').includes(PORTAL_COOKIE)) return json(401, { error: 'unauthenticated' });
      return json(200, {
        ok: true,
        data: {
          hasMore: false,
          records: [
            {
              storyId: 'PAY-2026-01',
              storyCode: 'PAY-2026-01',
              storyName: '共享清算对账',
              phase: 'verification',
              stateId: 'IN_QA',
              releaseDay: '2026-12-28',
              ownerName: 'zhou',
              groupKey: 'payments'
            },
            {
              storyId: 'PAY-2026-02',
              storyCode: 'PAY-2026-02',
              storyName: '共享清算对账',
              // intentionally NO phase & NO tasks -> phaseless requirement (phases: [])
              stateId: 'DRAFT',
              releaseDay: '2026-12-31',
              ownerName: 'lin',
              groupKey: 'payments'
            },
            {
              storyId: 'BILL-2026-03',
              storyCode: 'BILL-2026-03',
              storyName: '账单分账异常状态需求',
              phase: 'implementation',
              stateId: 'BROKEN_ENUM',
              releaseDay: '2026-12-29',
              ownerName: 'chen',
              groupKey: 'billing'
            }
          ]
        }
      });
    }

    if (url.pathname === '/portal/api/todos') {
      if (!String(req.headers.cookie ?? '').includes(PORTAL_COOKIE)) return json(401, { error: 'unauthenticated' });
      return json(200, {
        ok: true,
        data: {
          list: [
            {
              tid: 'TASK-PAY-101',
              taskCode: 'TASK-PAY-101',
              storyRef: 'PAY-2026-01',
              summary: '实现主备通道健康探针与熔断切换',
              category: 'DEV',
              stateId: 'IN_DEV',
              worker: 'zhou',
              dueDay: '2026-12-26',
              groupKey: 'payments'
            },
            {
              tid: 'TODO-801',
              taskCode: 'TODO-801',
              // intentionally NO storyRef -> first-class standaloneTasks (zero STANDALONE-TODO requirement!)
              summary: '年底支付证书巡检独立待办',
              category: 'OPS',
              stateId: 'OPEN',
              worker: 'zhou',
              dueDay: '2026-12-29',
              groupKey: 'ops'
            }
          ]
        }
      });
    }

    if (url.pathname.startsWith('/gitlab/') || url.pathname.startsWith('/api/v4/')) {
      if (gitlabOutage) {
        res.writeHead(503, { 'Content-Type': 'text/plain' }).end('GitLab Maintenance 503');
        return;
      }
      if (req.headers['private-token'] !== GITLAB_TOKEN) return json(401, { message: '401' });
      if (url.pathname.endsWith('/api/v4/version')) {
        return json(200, { version: '17.6.2-ee', revision: 'full' });
      }
      if (url.pathname.endsWith('/repository/branches')) {
        return json(200, [
          { name: 'feat/PAY-2026-01-settlement', commit: { id: 'a1b2c3d4', committed_date: '2026-12-24T08:30:00Z' } }
        ]);
      }
      if (url.pathname.endsWith('/repository/commits')) {
        return json(200, [
          {
            id: 'a1b2c3d4',
            short_id: 'a1b2c3d4',
            title: 'feat(PAY-2026-01): pay-core settlement failover probe',
            message: 'feat(PAY-2026-01): pay-core settlement failover probe',
            author_name: 'zhou',
            committed_date: '2026-12-24T08:30:00Z'
          },
          {
            id: 'e5f60708',
            short_id: 'e5f60708',
            title: 'refactor [title:共享清算对账]: shared settlement helper',
            message: 'refactor [title:共享清算对账]: shared settlement helper',
            author_name: 'zhou',
            committed_date: '2026-12-24T09:00:00Z'
          }
        ]);
      }
      if (url.pathname.endsWith('/merge_requests')) {
        return json(200, [
          {
            iid: 88,
            title: 'MR !88 PAY-2026-01 pay-core 切流闭环',
            state: 'opened',
            source_branch: 'feat/PAY-2026-01-settlement',
            target_branch: 'main',
            author: { username: 'zhou', name: 'zhou' },
            updated_at: '2026-12-24T08:45:00Z'
          }
        ]);
      }
    }

    json(404, { error: 'not-found' });
  });

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}`, host: `127.0.0.1:${addr.port}` };
}

function buildEnterpriseManifest(version, mockBase, mockHost, customModuleSha256, extraSemantics = []) {
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.full',
    packageVersion: version,
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      { pluginId: 'enterprise.acme.full-portal', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' }
    ],
    customModules: [
      {
        moduleId: 'acme-full-portal',
        pluginId: 'enterprise.acme.full-portal',
        entry: 'connectors/acme-full-portal.mjs',
        exportName: 'createAcmeFullPortalPlugin',
        sha256: customModuleSha256,
        language: 'esm',
        description: 'ACME L2 custom ESM portal connector and mapper',
        groupKey: 'payments'
      }
    ],
    topology: [
      {
        instanceId: 'portal-main',
        sourceInstanceId: 'portal-main',
        pluginId: 'enterprise.acme.full-portal',
        pluginVersion: '1.0.0',
        label: 'ACME 自研需求与待办门户',
        authMode: 'browser-session',
        allowedHosts: [mockHost],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {
          baseUrl: mockBase,
          reqEndpoint: { method: 'POST', path: '/portal/api/requirements/search' },
          todoEndpoint: { method: 'GET', path: '/portal/api/todos' }
        }
      },
      {
        instanceId: 'gitlab-main',
        sourceInstanceId: 'gitlab-main',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'GitLab pay-core 仓库',
        authMode: 'token',
        allowedHosts: [mockHost],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { baseUrl: `${mockBase}/gitlab`, project: 'pay-core' }
      }
    ],
    semantics: [
      {
        mappingId: 'sem-payments-v1',
        version,
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        sourceField: 'stateId',
        targetField: 'state',
        valueMap: { IN_QA: 'verification', DONE: 'complete' },
        groupKey: 'payments',
        evidenceRefs: ['full-e2e']
      },
      ...extraSemantics
    ],
    correlationRules: [
      {
        ruleId: 'corr-code-req-exact',
        version: '1',
        description: 'Exact requirement ID in commit/MR/branch links to requirement',
        fromKinds: ['code.branch', 'code.commit', 'code.merge-request'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '((?:PAY|BILL)-\\d{4}-\\d{2})',
        groupKey: 'corr',
        evidenceRefs: ['full-e2e']
      },
      {
        ruleId: 'corr-code-req-title-ambig',
        version: '1',
        description: 'Duplicate requirement title degrades to explicit candidateRelations',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        matchMode: 'title-match',
        sourceField: 'message',
        pattern: '\\[title:([^\\]]+)\\]',
        groupKey: 'corr',
        evidenceRefs: ['full-e2e']
      }
    ],
    identityRules: [],
    standards: [
      {
        standardId: 'std-git-pay',
        version: '1.0.0',
        category: 'git-commit',
        title: 'pay-core 提交必须关联需求编号',
        summary: 'Commit 必须包含 PAY-YYYY-NN',
        rules: ['feat(PAY-YYYY-NN): 描述']
      }
    ],
    authorities: [
      {
        authorityId: 'auth-portal-req',
        version: '1',
        sourceInstanceId: 'portal-main',
        entityKind: 'work.requirement',
        authoritativeFields: ['title', 'state', 'plannedDate'],
        nonAuthoritativeFields: ['ownerRef'],
        groupKey: 'payments',
        evidenceRefs: ['full-e2e']
      }
    ],
    consumptionHints: [],
    layers: [
      {
        layerId: 'pay-delivery',
        version: '1',
        title: '支付交付证据层',
        description: '支付交付证据',
        presentation: 'timeline-track',
        defaultVisible: true,
        order: 10,
        groupKey: 'custom-layers',
        filter: { entityKinds: ['code.commit', 'work.requirement'] }
      }
    ],
    fixtures: [
      { fixtureId: 'fx-pos-1', description: 'Valid ACME requirement record', kind: 'positive', groupKey: 'payments' },
      { fixtureId: 'fx-neg-1', description: 'Malformed record rejected', kind: 'counterexample', groupKey: 'payments' }
    ],
    evidenceRefs: ['full-e2e']
  };
}

// Verify dist/dsh & dist/dsh-workshop have ZERO Playwright deps and ZERO hardcoded `subject: zhou`
const dshCordisPatch = readFileSync(join(distDshDir, 'cordis.patch.yml'), 'utf8');
assert.equal(/subject:\s*zhou/i.test(dshCordisPatch), false, 'dist/dsh/cordis.patch.yml must not hardcode subject: zhou');
const dshPkgJson = readFileSync(join(distDshDir, 'package.json'), 'utf8');
assert.equal(/playwright/i.test(dshPkgJson), false, 'dist/dsh/package.json must have zero Playwright dependency');
const wsPkgJson = readFileSync(join(distWorkshopDir, 'package.json'), 'utf8');
assert.equal(/playwright/i.test(wsPkgJson), false, 'dist/dsh-workshop/package.json must have zero Playwright dependency');

const tempHome = await mkdtemp(join(await realpath(tmpdir()), 'wn-full-lifecycle-e2e-'));
const payCoreDir = join(tempHome, 'repos', 'pay-core');
await mkdir(payCoreDir, { recursive: true });

// Initialize a REAL temporary git repository on branch `feat/PAY-2026-01-settlement`!
execFileSync('git', ['init', '-b', 'feat/PAY-2026-01-settlement'], { cwd: payCoreDir, windowsHide: true });
execFileSync('git', ['config', 'user.name', 'WorkNerve E2E'], { cwd: payCoreDir, windowsHide: true });
execFileSync('git', ['config', 'user.email', 'e2e@worknerve.local'], { cwd: payCoreDir, windowsHide: true });
await writeFile(join(payCoreDir, 'router.ts'), 'export const failover = true;\n', 'utf8');
execFileSync('git', ['add', 'router.ts'], { cwd: payCoreDir, windowsHide: true });
execFileSync('git', ['commit', '-m', 'feat(PAY-2026-01): initial failover probe'], { cwd: payCoreDir, windowsHide: true });
// Leave an uncommitted local modification so hostArtifacts observes changed files too
await writeFile(join(payCoreDir, 'router.ts'), 'export const failover = true;\nexport const probeMs = 250;\n', 'utf8');

const { server: mockServer, baseUrl: mockBase, host: mockHost } = await startMockEnterpriseServer();
let dshProc;
let browser;

async function startDshInstance(extraEnv = {}) {
  const proc = spawn(
    exePath,
    ['--expose-internals', cliPath, '--profile', 'full-lifecycle', '--host', '127.0.0.1', '--port', '0', '--no-open'],
    {
      cwd: tempHome,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        SystemRoot: process.env.SystemRoot,
        SystemDrive: process.env.SystemDrive,
        WINDIR: process.env.WINDIR,
        ComSpec: process.env.ComSpec,
        PROGRAMFILES: process.env.PROGRAMFILES,
        'PROGRAMFILES(X86)': process.env['PROGRAMFILES(X86)'],
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        APPDATA: process.env.APPDATA,
        WORKNERVE_PROBE_USERPROFILE: process.env.USERPROFILE,
        WORKNERVE_PROBE_LOCALAPPDATA: process.env.LOCALAPPDATA,
        WORKNERVE_PROBE_APPDATA: process.env.APPDATA,
        PATH: process.env.PATH,
        TEMP: tempHome,
        TMP: tempHome,
        USERPROFILE: tempHome,
        HOME: tempHome,
        DSH_HOME: tempHome,
        ELECTRON_RUN_AS_NODE: '1',
        TEST_WN_GITLAB_TOKEN: GITLAB_TOKEN,
        ...extraEnv
      }
    }
  );
  let url = '';
  let stderr = '';
  proc.stdout.on('data', chunk => {
    for (const line of chunk.toString('utf8').split('\n')) {
      const m = /^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/.exec(line.trim());
      if (m) url = m[1];
    }
  });
  proc.stderr.on('data', c => { stderr += c.toString('utf8'); });
  const start = Date.now();
  while (!url && Date.now() - start < 35_000) await new Promise(r => setTimeout(r, 200));
  assert.ok(url, `DSH failed to start: ${stderr.slice(-1000)}`);
  return { proc, url, origin: new URL(url).origin };
}

try {
  // Setup fresh DSH profile with `@worknerve/dsh-plugin`, `@worknerve/dsh-workshop-plugin`, and echo LLM adapter
  const profileDir = join(tempHome, 'profiles', 'full-lifecycle');
  const wbDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-plugin');
  const wsDir = join(profileDir, 'node_modules', '@worknerve', 'dsh-workshop-plugin');
  const echoDir = join(profileDir, 'node_modules', 'full-echo-llm');
  await mkdir(wbDir, { recursive: true });
  await mkdir(wsDir, { recursive: true });
  await mkdir(echoDir, { recursive: true });
  await cp(distDshDir, wbDir, { recursive: true });
  await cp(distWorkshopDir, wsDir, { recursive: true });

  await writeFile(join(echoDir, 'package.json'), JSON.stringify({
    name: 'full-echo-llm', version: '0.0.0', type: 'module', exports: { '.': './index.js' }
  }));
  await writeFile(join(echoDir, 'index.js'), `
export const name = 'full-echo-llm';
export const inject = ['llm', 'webServer', 'workspaceRegistry', 'tools'];
export async function apply(ctx) {
  const calls = [];
  const seenToolResults = new Set();
  let nextToolCall = null;
  let lastToolOutput = null;
  let toolOutputSeq = 0;

  ctx.llm.registerAdapter(['full-echo'], {
    providerInfo(p) { return { id: p, name: 'Full Echo', enabled: true }; },
    providerRetryPolicy() { return undefined; },
    capabilities() { return { streaming: true, toolCalling: true }; },
    imageRequestTarget(_p, _m, img) { return { width: img.width, height: img.height, maxImageBytes: img.bytes, imageTargetBytes: img.bytes }; },
    async listModels(p) { return [{ id: 'echo-1', name: 'Echo 1', provider: p }]; },
    async resolveModel(p, m) { return { provider: p, id: m, name: m }; },
    async prepareCall(p, m) {
      return {
        model: { provider: p, id: m, name: m },
        stream: (req) => (async function* () {
          const toolNames = (req.tools || []).map(t => t.name);
          const isMain = !req.purpose && toolNames.length > 0;
          if (isMain) {
            const messages = Array.isArray(req.messages) ? req.messages : [];
            const unseenToolMsg = [...messages].reverse().find((m, idx) => {
              if (m?.role !== 'tool') return false;
              const key = String(m.toolCallId || m.tool_call_id || m.id || ('pos-' + (messages.length - 1 - idx)));
              return !seenToolResults.has(key);
            });
            if (unseenToolMsg) {
              const key = String(unseenToolMsg.toolCallId || unseenToolMsg.tool_call_id || unseenToolMsg.id || ('pos-' + messages.indexOf(unseenToolMsg)));
              seenToolResults.add(key);
              lastToolOutput = typeof unseenToolMsg.content === 'string'
                ? unseenToolMsg.content
                : Array.isArray(unseenToolMsg.content) ? unseenToolMsg.content.map(c => c.text || '').join('') : JSON.stringify(unseenToolMsg.content);
              toolOutputSeq += 1;
              yield { type: 'block-start', index: 0, blockType: 'text' };
              yield { type: 'text-delta', index: 0, text: 'TOOL_DONE_' + toolOutputSeq };
              yield { type: 'block-end', index: 0, block: { type: 'text', text: 'TOOL_DONE_' + toolOutputSeq } };
              yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 10, outputTokens: 5 } };
              return;
            }
            const allTexts = messages.map(msg =>
              typeof msg.content === 'string'
                ? msg.content
                : Array.isArray(msg.content) ? msg.content.map(c => (typeof c === 'string' ? c : (c?.text ?? ''))).join('\\n') : ''
            );
            const runtimeSnapshots = allTexts.filter(
              t => t.includes('describes your current session. It replaces earlier versions of this context') || t.includes('<worknerve-business-context')
            );
            const latestRuntime = runtimeSnapshots.at(-1) || '';
            const raw = JSON.stringify({ system: req.system ?? null, messages });
            calls.push({
              at: Date.now(),
              toolNames,
              workshopToolNames: toolNames.filter(n => n.startsWith('worknerve_workshop_')),
              rawHasWorkshopContext: raw.includes('<worknerve-workshop-context'),
              latestRuntimeHasBizContext: latestRuntime.includes('<worknerve-business-context'),
              latestRuntimeSnippet: latestRuntime.slice(0, 1600)
            });

            if (nextToolCall) {
              const tc = nextToolCall;
              nextToolCall = null;
              const callId = 'tc-' + Date.now();
              yield { type: 'block-start', index: 0, blockType: 'tool-call' };
              yield { type: 'tool-call-delta', index: 0, id: callId, name: tc.name, argumentsDelta: JSON.stringify(tc.args) };
              yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: callId, name: tc.name, arguments: JSON.stringify(tc.args) } };
              yield { type: 'finish', reason: { kind: 'tool-calls' }, usage: { inputTokens: 10, outputTokens: 5 } };
              return;
            }
          }
          yield { type: 'block-start', index: 0, blockType: 'text' };
          yield { type: 'text-delta', index: 0, text: 'FULL_E2E_OK' };
          yield { type: 'block-end', index: 0, block: { type: 'text', text: 'FULL_E2E_OK' } };
          yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 10, outputTokens: 5 } };
        })()
      };
    }
  });

  ctx.webServer.register({
    kind: 'exact',
    path: '/__full_control',
    handler: async (req, res) => {
      if (req.method === 'POST') {
        let body = '';
        for await (const c of req) body += c;
        const parsed = JSON.parse(body || '{}');
        if (parsed.action === 'queue-tool') {
          nextToolCall = { name: parsed.name, args: parsed.args };
        } else if (parsed.action === 'add-workspace') {
          const created = await ctx.workspaceRegistry.create(parsed.cwd, parsed.title);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, workspace: created }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      const workspaces = ctx.workspaceRegistry.list().map(w => ({ id: w.id, title: w.title, cwd: w.cwd, sessionIds: w.sessionIds }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, calls, lastToolOutput, toolOutputSeq, workspaces }));
    }
  });
}
`);

  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'full-lifecycle-profile',
    private: true,
    dependencies: {
      '@worknerve/dsh-plugin': '0.1.0',
      '@worknerve/dsh-workshop-plugin': '0.1.0',
      'full-echo-llm': '0.0.0'
    },
    dsh: {
      profile: {
        bundles: [
          '@deepseek-ai/dsh-base',
          '@deepseek-ai/dsh-web-app',
          '@worknerve/dsh-plugin',
          '@worknerve/dsh-workshop-plugin'
        ]
      }
    }
  }, null, 2));

  await writeFile(join(profileDir, 'cordis.patch.yml'), [
    '- id: session-log-deepseek\n  disabled: true',
    '- id: session-telemetry-otel\n  disabled: true',
    '- id: otel\n  disabled: true',
    '- id: web-search-deepseek\n  disabled: true',
    '- id: llm-deepseek\n  disabled: true',
    '- id: llm-deepseek-account\n  disabled: true',
    '- id: llm-pi-ai\n  disabled: true',
    '- id: agent-default-model\n  config:\n    provider: full-echo\n    model: echo-1',
    '- insert:\n    - id: full-echo-llm\n      name: full-echo-llm'
  ].join('\n') + '\n');

  // === STEP 1: Boot real DSH with 2 independent plugins ===
  const boot1 = await startDshInstance();
  dshProc = boot1.proc;
  let origin = boot1.origin;

  try { browser = await chromium.launch({ headless: true, channel: 'chrome' }); }
  catch { browser = await chromium.launch({ headless: true, channel: 'msedge' }); }
  let context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let page = await context.newPage();
  await page.goto(boot1.url, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);
  await page.waitForTimeout(400);
  await dismissDshPreview(page).catch(() => {});

  const apiPost = async (path, body) => {
    const resp = await context.request.post(`${origin}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        'X-WorkNerve-Owner-Action': '1',
        'X-WorkNerve-Control': '1'
      },
      data: body
    });
    return { status: resp.status(), body: await resp.json() };
  };
  const apiGet = async (path) => {
    const resp = await context.request.get(`${origin}${path}`);
    return { status: resp.status(), body: await resp.json() };
  };
  const waitControl = async (pred, timeoutMs = 25_000) => {
    const start = Date.now();
    let lastBody;
    while (Date.now() - start < timeoutMs) {
      const r = await context.request.get(`${origin}/__full_control`);
      lastBody = await r.json();
      if (pred(lastBody)) return lastBody;
      await new Promise(res => setTimeout(res, 200));
    }
    throw new Error(`Timed out waiting for __full_control condition. state=${JSON.stringify({
      toolOutputSeq: lastBody?.toolOutputSeq,
      callsCount: lastBody?.calls?.length,
      lastToolOutput: String(lastBody?.lastToolOutput ?? '').slice(0, 300)
    })}`);
  };
  const invokeToolViaChat = async (toolName, args, promptText) => {
    const before = (await (await context.request.get(`${origin}/__full_control`)).json()).toolOutputSeq;
    await context.request.post(`${origin}/__full_control`, {
      data: { action: 'queue-tool', name: toolName, args }
    });
    const composer = page.locator('[data-composer-input="true"]').first();
    await expect(composer).toBeVisible({ timeout: 12_000 });
    await composer.click();
    await page.keyboard.type(promptText);
    const sendBtn = page.getByRole('button', { name: '发送消息' }).first();
    if (await sendBtn.isVisible().catch(() => false) && await sendBtn.isEnabled().catch(() => false)) {
      await sendBtn.click();
    } else {
      await page.keyboard.press('Enter');
    }
    const after = await waitControl(b => b.toolOutputSeq > before, 35_000);
    await expect(page.locator('body')).toContainText(`TOOL_DONE_${after.toolOutputSeq}`, { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(150);
    return JSON.parse(after.lastToolOutput);
  };

  // Verify dynamic subject identity (NOT hardcoded `zhou`) & grant initial subject
  const initCap = (await apiGet('/__worknerve_enterprise/capabilities')).body;
  assert.equal(initCap.ok, true);
  assert.ok(initCap.currentSubject && initCap.currentSubject !== 'zhou', `Expected dynamic subject, got: ${initCap.currentSubject}`);
  const subjectA = initCap.currentSubject;
  assert.equal(initCap.workshopPluginActive, true, 'Independent workshop plugin must be active');
  const grantA = await apiPost('/__worknerve_enterprise/owner/grant', { subject: subjectA });
  assert.equal(grantA.status, 200);
  console.log(`[1/8] Booted real DSH with 2 independent plugins; dynamic subject=${subjectA} (${elapsed()})`);

  const openWorkshopWorkspaceInUi = async () => {
    await page.getByRole('button', { name: '需求动态' }).first().click();
    await expect(page.locator('[data-mp-app]')).toBeVisible({ timeout: 15_000 });
    const directBtn = page.locator('[data-start-workshop-chat]').first();
    if (await directBtn.isVisible().catch(() => false)) {
      await directBtn.click();
    } else {
      await page.locator('[data-open-workshop]').first().click();
      const pop = page.locator('[data-workshop-studio]');
      await expect(pop).toBeVisible({ timeout: 10_000 });
      await pop.locator('[data-start-workshop-chat]').first().click();
    }
    const wsComposer = page.locator('[data-composer-input="true"]').first();
    await expect(wsComposer).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole('button', { name: '选择工作区' })).toContainText('WorkNerve Adapter 工作坊', { timeout: 10_000 });
    const prefill = ((await wsComposer.textContent()) ?? '').trim();
    assert.equal(prefill, '', `Workshop workspace composer must open empty, got: ${JSON.stringify(prefill)}`);
  };

  // === STEP 2: Open `WorkNerve Adapter 工作坊` -> Pure-CDP Zero-Playwright Browser Exploration via Workshop tool ===
  await openWorkshopWorkspaceInUi();
  const probeCallsBefore = (await (await context.request.get(`${origin}/__full_control`)).json()).calls.length;
  const probeOut = await invokeToolViaChat(
    'worknerve_workshop_probe_browser',
    {
      url: `${mockBase}/`,
      mode: 'headless-explore',
      readProbes: ['GET /portal/api/todos', 'POST /portal/api/requirements/search']
    },
    '请使用纯 CDP 探测自研门户 API'
  );
  const probeTelemetry = await (await context.request.get(`${origin}/__full_control`)).json();
  const workshopProbeCall = probeTelemetry.calls.slice(probeCallsBefore).at(-1);
  assert.ok(workshopProbeCall?.toolNames.includes('worknerve_workshop_probe_browser') && workshopProbeCall?.toolNames.includes('worknerve_workshop_workflow'), 'Workshop workspace must expose worknerve_workshop_probe_browser & worknerve_workshop_workflow');
  assert.equal(workshopProbeCall?.workshopToolNames?.length, 9, `Expected all 9 workshop tools in Workshop workspace, got: ${workshopProbeCall?.workshopToolNames?.join(',')}`);
  assert.equal(workshopProbeCall?.rawHasWorkshopContext, true, 'Workshop workspace must inject <worknerve-workshop-context>');
  assert.equal(probeOut.ok, true, `Pure-CDP probe failed: ${JSON.stringify(probeOut)}`);
  const probeStr = JSON.stringify(probeOut);
  assert.equal(probeStr.includes('acme_full_sso_session_991'), false, 'Captured Auth-B cookie MUST NEVER leak into LLM tool output!');
  assert.ok(probeStr.includes('/portal/api/todos') || probeStr.includes('/portal/api/requirements/search'), `Expected L0/L1 portal APIs in probe output: ${probeStr.slice(0, 600)}`);
  assert.equal(mutationHits, 0, 'Pure-CDP L0/L1/L2 exploration must NEVER execute mutating requests');
  console.log(`[2/8] Pure-CDP zero-Playwright browser exploration (L0/L1/L2 + local cookie capture, 0 mutations) verified (${elapsed()})`);

  // === STEP 3: Compile & Independently Validate L2 Custom ESM Connector -> Approve -> Package `@worknerve-enterprise/acme-full` -> Reboot -> Verify ALL 3 Plugins ===
  const customSource = buildAcmeCustomConnectorSource();
  const customSha = sha256Digest(customSource);
  const manifestV1 = buildEnterpriseManifest('1.0.0', mockBase, mockHost, customSha);
  const digestV1 = await computeManifestDigest(manifestV1);

  const buildOut = await invokeToolViaChat(
    'worknerve_workshop_build_adapter',
    {
      manifest: manifestV1,
      customModulesSource: { 'connectors/acme-full-portal.mjs': customSource },
      holdoutCases: [
        {
          caseId: 'hc-pos-req',
          kind: 'positive',
          groupKey: 'payments',
          pluginId: 'enterprise.acme.full-portal',
          input: {
            storyId: 'PAY-2026-01',
            storyCode: 'PAY-2026-01',
            storyName: '共享清算对账',
            stateId: 'IN_QA',
            releaseDay: '2026-12-28'
          },
          expectedMinItems: 1
        },
        {
          caseId: 'hc-neg-malformed',
          kind: 'counterexample',
          groupKey: 'payments',
          pluginId: 'enterprise.acme.full-portal',
          input: { storyId: 'BAD-1', storyName: '' },
          expectReject: true
        }
      ]
    },
    '请独立验证 L2 自定义连接器并请求审批打包'
  );
  assert.equal(buildOut.ok, true, `worknerve_workshop_build_adapter failed: ${JSON.stringify(buildOut)}`);
  assert.equal(buildOut.status, 'pending-approval', 'Workshop MUST NEVER self-approve');
  assert.equal(buildOut.digest, digestV1);
  assert.equal(buildOut.validationReport?.validatorMode, 'independent-subprocess');
  assert.equal(buildOut.validationReport?.passed, true, JSON.stringify(buildOut.validationReport));

  // Human approves via `POST /__worknerve_enterprise/approve-package` -> packages `@worknerve-enterprise/acme-full`!
  const approveV1 = await apiPost('/__worknerve_enterprise/approve-package', {
    approvalId: buildOut.approvalId,
    approved: true,
    approvedBy: 'maintainer-full-e2e'
  });
  assert.equal(approveV1.status, 200, JSON.stringify(approveV1));
  assert.equal(approveV1.body.ok, true);
  assert.equal(approveV1.body.packaged?.pluginName, '@worknerve-enterprise/acme-full');

  const pkg3Dir = join(profileDir, 'node_modules', '@worknerve-enterprise', 'acme-full');
  assert.equal(existsSync(join(pkg3Dir, 'connectors', 'acme-full-portal.mjs')), true, 'L2 custom ESM module must be packaged');
  assert.equal(existsSync(join(pkg3Dir, 'index.mjs')), true, 'Static ESM entry index.mjs must exist');
  assert.equal(existsSync(join(pkg3Dir, 'validation-report.json')), true, 'Independent validation-report.json must be persisted');

  // Reboot DSH on the SAME DSH_HOME -> verify ALL 3 plugins appear natively in DSH `插件`!
  await browser.close();
  browser = undefined;
  try { dshProc.kill(); } catch {}
  await new Promise(r => setTimeout(r, 800));

  const boot2 = await startDshInstance();
  dshProc = boot2.proc;
  origin = boot2.origin;
  try { browser = await chromium.launch({ headless: true, channel: 'chrome' }); }
  catch { browser = await chromium.launch({ headless: true, channel: 'msedge' }); }
  context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await context.newPage();
  await page.goto(boot2.url, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);
  await page.waitForTimeout(400);
  await dismissDshPreview(page).catch(() => {});

  await page.getByRole('button', { name: '插件' }).first().click();
  await expect(page.locator('body')).toContainText('@worknerve/dsh-plugin', { timeout: 15_000 });
  await expect(page.locator('body')).toContainText('@worknerve/dsh-workshop-plugin', { timeout: 15_000 });
  await expect(page.locator('body')).toContainText('@worknerve-enterprise/acme-full', { timeout: 15_000 });
  // Return to main chat view
  await page.getByRole('button', { name: /会话|新建对话|对话/ }).first().click().catch(async () => {
    await page.goto(boot2.url, { waitUntil: 'domcontentloaded' });
    await dismissDshPreview(page).catch(() => {});
  });
  console.log(`[3/8] L2 custom ESM validated & packaged as @worknerve-enterprise/acme-full; reboot verified all 3 plugins natively (${elapsed()})`);

  // === STEP 4: Real HTTP Sync through L2 Custom Connector + Single-Backbone SQLite + Native standaloneTasks + Phaseless + CandidateRelations + Stale Source ===
  const credPortal = await apiPost('/__worknerve_enterprise/owner/credential', {
    sourceInstanceId: 'portal-main',
    mode: 'browser-session',
    cookieHeader: PORTAL_COOKIE
  });
  assert.equal(credPortal.status, 200, JSON.stringify(credPortal));

  const credGitLab = await invokeToolViaChat(
    'worknerve_connect_source',
    { sourceInstanceId: 'gitlab-main', method: 'env', envVar: 'TEST_WN_GITLAB_TOKEN', autoSync: false },
    '请从环境变量读取 GitLab 只读凭据'
  );
  assert.equal(credGitLab.stored, true, JSON.stringify(credGitLab));
  assert.equal(JSON.stringify(credGitLab).includes(GITLAB_TOKEN), false, 'Token MUST NEVER leak to LLM');

  const sync1 = await apiPost('/__worknerve_enterprise/owner/sync', {});
  assert.equal(sync1.status, 200, JSON.stringify(sync1));
  assert.equal(sync1.body.data?.allOk, true, JSON.stringify(sync1.body));
  assert.ok(
    (sync1.body.data?.results ?? []).some(r => String(r.candidateCheckpoint ?? '').startsWith('acme-req:')),
    `Expected real L2 custom ESM connector checkpoint (acme-req:*), got: ${JSON.stringify(sync1.body.data?.results)}`
  );

  // Verify single SQLite WAL backbone on disk (enterprise-adapter.sqlite only, ZERO worknerve-nextgen.sqlite!)
  const wnDirFiles = await readdir(join(tempHome, 'worknerve'));
  assert.ok(wnDirFiles.includes('enterprise-adapter.sqlite'), `Missing enterprise-adapter.sqlite in ${wnDirFiles}`);
  assert.equal(wnDirFiles.some(f => f.includes('nextgen')), false, `Found forbidden second DB in ${wnDirFiles}`);

  const ws1 = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.ok(ws1, 'Workspace snapshot must exist');
  assert.equal(
    ws1.requirements.some(r => r.id === 'STANDALONE-TODO' || r.id === 'ENTERPRISE-INIT'),
    false,
    'Must NEVER fabricate STANDALONE-TODO or ENTERPRISE-INIT requirements'
  );
  assert.deepEqual(ws1.requirements.map(r => r.id).sort(), ['BILL-2026-03', 'PAY-2026-01', 'PAY-2026-02']);
  assert.ok((ws1.standaloneTasks ?? []).some(t => t.id === 'TODO-801'), 'TODO-801 must appear in first-class standaloneTasks');
  const phaselessReq = ws1.requirements.find(r => r.id === 'PAY-2026-02');
  assert.deepEqual(phaselessReq?.phases, [], 'Phaseless requirement must preserve phases: []');
  assert.ok((ws1.candidateRelations?.length ?? 0) >= 2, `Expected candidateRelations from ambiguous title match, got: ${JSON.stringify(ws1.candidateRelations)}`);
  assert.equal(ws1.provenance?.['PAY-2026-01.title']?.source, 'portal-main');

  // Trigger GitLab 503 outage -> stale source reported while prior GitLab facts remain intact!
  gitlabOutage = true;
  const syncDegraded = await apiPost('/__worknerve_enterprise/owner/sync', {});
  assert.equal(syncDegraded.status, 200);
  assert.equal(syncDegraded.body.data?.allOk, false);
  const wsStale = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.ok(
    wsStale.dataQuality?.staleSources.some(s => s.source === 'gitlab-main'),
    `Expected gitlab-main in staleSources: ${JSON.stringify(wsStale.dataQuality)}`
  );
  assert.ok(
    wsStale.events.some(e => e.source === 'gitlab-main'),
    'Stale source must preserve previously synced GitLab facts'
  );
  gitlabOutage = false;
  await apiPost('/__worknerve_enterprise/owner/sync', {});
  console.log(`[4/8] Single-backbone SQLite, L2 custom connector sync, native standaloneTasks, phaseless req, candidateRelations & stale preservation verified (${elapsed()})`);

  // === STEP 5: Two-Tier Workspace Routing (`POST /__worknerve_next/suggest-workspace`) ===
  const addPayCore = await context.request.post(`${origin}/__full_control`, {
    data: { action: 'add-workspace', cwd: payCoreDir, title: 'pay-core' }
  });
  assert.equal(addPayCore.status(), 200);

  const routeObs = await apiPost('/__worknerve_next/suggest-workspace', {
    prompt: '帮我总览一下最近 PAY-2026-01 的推进状态、待办和延期风险'
  });
  assert.equal(routeObs.status, 200, JSON.stringify(routeObs));
  assert.equal(routeObs.body.intent, 'observation', JSON.stringify(routeObs.body));
  assert.equal(routeObs.body.workspaceTitle, 'WorkNerve 业务观察', JSON.stringify(routeObs.body));

  const routeCode = await apiPost('/__worknerve_next/suggest-workspace', {
    prompt: '帮我修改 pay-core 代码，修复 PAY-2026-01 的切流熔断探针并跑单测',
    requirementId: 'PAY-2026-01'
  });
  assert.equal(routeCode.status, 200, JSON.stringify(routeCode));
  assert.equal(routeCode.body.intent, 'code-execution', JSON.stringify(routeCode.body));
  assert.equal(routeCode.body.workspaceTitle, 'pay-core', JSON.stringify(routeCode.body));
  console.log(`[5/8] Two-Tier Workspace Routing (observation -> WorkNerve 业务观察; code-execution -> pay-core) verified (${elapsed()})`);

  // === STEP 6: Persistent Omni-Bar -> Launch Unbound Session in `pay-core` -> 4D Global Session Recognition (real git branch `feat/PAY-2026-01-settlement`) + Batch Confirm + Host Artifacts ===
  // Open `需求动态` Workbench -> use the persistent bottom Omni-Bar (`[data-omni-bar]`) with a code-fix prompt
  // that does NOT mention `PAY-2026-01` so 4D recognition discovers `PAY-2026-01` via our REAL git branch!
  await page.getByRole('button', { name: '需求动态' }).first().click();
  const mapApp = page.locator('[data-mp-app]');
  await expect(mapApp).toBeVisible({ timeout: 15_000 });

  const omniInput = page.locator('[data-omni-input]').first();
  await expect(omniInput).toBeVisible({ timeout: 10_000 });
  await omniInput.fill('帮我检查 pay-core 代码改动并跑单测');
  await page.locator('[data-omni-send]').first().click();
  await expect(page.locator('[data-omni-reply]').first()).toBeVisible({ timeout: 10_000 });
  const routePill = page.locator('[data-omni-route-pill]').first();
  await expect(routePill).toHaveAttribute('data-route-intent', 'code-execution', { timeout: 10_000 });
  await expect(routePill).toContainText('pay-core', { timeout: 10_000 });

  const callsBeforeGitSess = (await (await context.request.get(`${origin}/__full_control`)).json()).calls.length;
  await page.locator('[data-omni-launch]').first().click();

  const newComposer = page.locator('[data-composer-input="true"]').first();
  await expect(newComposer).toContainText('帮我检查 pay-core 代码改动并跑单测', { timeout: 10_000 });
  await page.getByRole('button', { name: '发送消息' }).click();
  const afterGitSess = await waitControl(b => b.calls.length > callsBeforeGitSess);
  const gitSessCall = afterGitSess.calls.at(-1);
  assert.deepEqual(gitSessCall.workshopToolNames, [], `pay-core MUST have 0 worknerve_workshop_* tools, got: ${gitSessCall.workshopToolNames.join(',')}`);
  assert.equal(gitSessCall.rawHasWorkshopContext, false, 'pay-core MUST have 0 <worknerve-workshop-context> tokens');
  await expect(page.locator('body')).toContainText('FULL_E2E_OK', { timeout: 10_000 });
  await page.waitForTimeout(200);

  // Also start a brand-new UNBOUND ordinary session in `pay-core` so 4D recognition discovers `PAY-2026-01` purely from the real git branch!
  await page.getByRole('button', { name: '新建会话' }).first().click();
  const unboundComposer = page.locator('[data-composer-input="true"]').first();
  await expect(unboundComposer).toBeVisible({ timeout: 10_000 });
  const wsSwitchBtn = page.getByRole('button', { name: '选择工作区' }).first();
  if (await wsSwitchBtn.isVisible().catch(() => false)) {
    const label = (await wsSwitchBtn.textContent()) ?? '';
    if (!label.includes('pay-core')) {
      await wsSwitchBtn.click();
      await page.getByRole('menuitem', { name: /pay-core/ }).first().click().catch(async () => {
        await page.getByText('pay-core').first().click();
      });
    }
  }
  const callsBeforeUnbound = (await (await context.request.get(`${origin}/__full_control`)).json()).calls.length;
  await unboundComposer.click();
  await page.keyboard.type('查看当前分支改动情况');
  await page.keyboard.press('Enter');
  const afterUnbound = await waitControl(b => b.calls.length > callsBeforeUnbound);
  const unboundCall = afterUnbound.calls.at(-1);
  assert.deepEqual(unboundCall.workshopToolNames, [], `Unbound pay-core session MUST have 0 worknerve_workshop_* tools, got: ${unboundCall.workshopToolNames.join(',')}`);
  assert.equal(unboundCall.rawHasWorkshopContext, false, 'Unbound pay-core session MUST have 0 <worknerve-workshop-context> tokens');
  await page.waitForTimeout(200);

  // Query 4D Global Session Recognition!
  const recogRes = await apiGet('/__worknerve_next/session-recognition');
  assert.equal(recogRes.status, 200, JSON.stringify(recogRes));
  const gitHit = (recogRes.body.items ?? []).find(
    it => it.gitBranch === 'feat/PAY-2026-01-settlement' && it.suggestedTarget?.id === 'PAY-2026-01' && it.alreadyBound === false
  );
  assert.ok(gitHit, `Expected unbound 4D git-branch session recognition hit, got: ${JSON.stringify(recogRes.body)}`);
  assert.equal(gitHit.alreadyBound, false, '4D recognition must NEVER silently auto-bind before user confirmation');
  assert.ok(gitHit.reasons.some(r => r.includes('feat/PAY-2026-01-settlement')));

  // Batch confirm via `POST /__worknerve_next/confirm-recognitions`!
  const confirmRes = await apiPost('/__worknerve_next/confirm-recognitions', {
    confirmations: [
      {
        sessionId: gitHit.sessionId,
        workspaceId: gitHit.workspaceId,
        target: { kind: 'requirement', id: 'PAY-2026-01', requirementId: 'PAY-2026-01' }
      }
    ]
  });
  assert.equal(confirmRes.status, 200, JSON.stringify(confirmRes));
  assert.equal(confirmRes.body.ok, true);
  assert.equal(confirmRes.body.confirmedCount, 1);

  // Verify hostArtifacts were observed from the real temporary git repo (branch + commit + modified files)!
  const wsWithArtifacts = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.ok(
    (wsWithArtifacts.hostArtifacts?.length ?? 0) >= 1,
    `Expected observed hostArtifacts for bound git session, got: ${JSON.stringify(wsWithArtifacts.hostArtifacts)}`
  );
  assert.ok(
    wsWithArtifacts.hostArtifacts.some(a => a.kind === 'branch' && a.label.includes('feat/PAY-2026-01-settlement')),
    `Expected branch hostArtifact, got: ${JSON.stringify(wsWithArtifacts.hostArtifacts)}`
  );
  console.log(`[6/8] 4D global session recognition (real git branch feat/PAY-2026-01-settlement) + batch confirm + hostArtifacts verified (${elapsed()})`);

  // === STEP 7: Upgraded `worknerve_current_business` (`traverse`, `evidence`, `capabilities`, `feedback`) ===
  const step7CallsBefore = (await (await context.request.get(`${origin}/__full_control`)).json()).calls.length;
  const travOut = await invokeToolViaChat(
    'worknerve_current_business',
    { action: 'traverse', targetId: 'PAY-2026-01', maxDepth: 2, maxEntities: 15 },
    '调用 traverse 遍历 PAY-2026-01 业务图谱'
  );
  assert.equal(travOut.ok, true, JSON.stringify(travOut));
  assert.ok(travOut.traverse.nodes.some(n => n.id === 'PAY-2026-01' || n.title === '共享清算对账'));
  assert.ok(travOut.traverse.nodes.some(n => n.id === 'TASK-PAY-101'));
  assert.ok(travOut.traverse.hostArtifacts.length >= 1);

  const evOut = await invokeToolViaChat(
    'worknerve_current_business',
    { action: 'evidence', targetId: 'PAY-2026-01' },
    '调用 evidence 查询 PAY-2026-01 字段级溯源'
  );
  assert.equal(evOut.ok, true, JSON.stringify(evOut));
  assert.equal(evOut.evidence.fieldProvenance.title.authoritative, true);
  assert.equal(evOut.evidence.fieldProvenance.ownerRef.authoritative, false);
  assert.ok(evOut.evidence.hostArtifacts.length >= 1);

  const capOut = await invokeToolViaChat(
    'worknerve_current_business',
    { action: 'capabilities' },
    '调用 capabilities 查询四态能力报告'
  );
  assert.equal(capOut.ok, true, JSON.stringify(capOut));
  assert.equal(capOut.capabilities.installation.enterprise?.packageVersion, '1.0.0');
  assert.equal(capOut.capabilities.trust.verified, true);
  assert.ok(Array.isArray(capOut.capabilities.personalAuth) && capOut.capabilities.personalAuth.length >= 2);
  assert.ok(Array.isArray(capOut.capabilities.runtimeHealth.sources));

  // PER-002 personal preference via `worknerve_current_business(action='feedback')`
  const fbPerOut = await invokeToolViaChat(
    'worknerve_current_business',
    {
      action: 'feedback',
      feedbackSummary: '个人偏好：给 PAY-2026-01 设置本地置顶别名',
      feedbackCategory: 'personal-preference',
      targetId: 'PAY-2026-01',
      perceptionRule: { kind: 'label-alias', target: 'PAY-2026-01', value: '【个人置顶】支付清算切流' }
    },
    '提交个人偏好别名规则'
  );
  assert.equal(fbPerOut.ok, true, JSON.stringify(fbPerOut));
  assert.equal(fbPerOut.appliedPersonalRule?.kind, 'label-alias');
  const wsAliased = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.equal(wsAliased.requirements.find(r => r.id === 'PAY-2026-01')?.title, '【个人置顶】支付清算切流');
  const step7Telemetry = await (await context.request.get(`${origin}/__full_control`)).json();
  const step7Calls = step7Telemetry.calls.slice(step7CallsBefore);
  assert.ok(step7Calls.length >= 4, `Expected >= 4 Step-7 LLM calls in pay-core, got ${step7Calls.length}`);
  for (const c of step7Calls) {
    assert.deepEqual(c.workshopToolNames, [], `Step 7 pay-core turn MUST have 0 worknerve_workshop_* tools, got: ${c.workshopToolNames.join(',')}`);
    assert.equal(c.rawHasWorkshopContext, false, 'Step 7 pay-core turn MUST have 0 <worknerve-workshop-context> tokens');
  }
  console.log(`[7/8] Upgraded worknerve_current_business (traverse, evidence, capabilities, PER-002 feedback) + pay-core 0 workshop leakage verified (${elapsed()})`);

  // === STEP 8: ED-07/KnowledgeGuard Local Quarantine -> Auto-Rollback + knownBad Blocking -> Upgrade Recovery -> Dual-User Isolation & leaveSpace Atomic Cleanup ===
  // 8a) ED-07 enterprise semantic error: secret scrubbing + KnowledgeGuard partial quarantine ONLY on `billing`
  const fbEd07 = await apiPost('/__worknerve_enterprise/feedback', {
    summary: 'BILL-2026-03 状态枚举 BROKEN_ENUM 映射错误',
    detail: '排查抓包带了 Bearer leak-jwt-99999 和 glpat-leaksecret99999',
    category: 'enterprise-semantic-error',
    targetId: 'BILL-2026-03'
  });
  assert.equal(fbEd07.status, 200, JSON.stringify(fbEd07));
  assert.equal(fbEd07.body.quarantinedGroupKey, 'billing');
  assert.equal(fbEd07.body.feedback.sanitizedDetail.includes('leak-jwt-99999'), false);
  assert.equal(fbEd07.body.feedback.sanitizedDetail.includes('glpat-leaksecret99999'), false);
  assert.match(fbEd07.body.feedback.sanitizedDetail, /\[REDACTED\]/);

  const wsQuar = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.equal(wsQuar.requirements.some(r => r.id === 'BILL-2026-03'), false, 'Quarantined billing group must be hidden');
  assert.ok(wsQuar.requirements.some(r => r.id === 'PAY-2026-01'), 'Healthy payments group must remain visible');
  assert.ok((wsQuar.standaloneTasks ?? []).some(t => t.id === 'TODO-801'), 'Healthy ops group must remain visible');

  // 8b) Switch back to `WorkNerve Adapter 工作坊` -> Auto-rollback + knownBad blocking via failed independent validation report on bad v1.1.0-bad upgrade!
  await openWorkshopWorkspaceInUi();
  const manifestBad = buildEnterpriseManifest('1.1.0-bad', mockBase, mockHost, customSha);
  const buildBad = await invokeToolViaChat(
    'worknerve_workshop_build_adapter',
    {
      manifest: manifestBad,
      customModulesSource: { 'connectors/acme-full-portal.mjs': customSource },
      holdoutCases: [
        {
          caseId: 'hc-fail-intentional',
          kind: 'positive',
          groupKey: 'billing',
          pluginId: 'enterprise.acme.full-portal',
          input: { storyId: 'EMPTY', storyName: '' },
          expectedMinItems: 1
        }
      ]
    },
    '测试失败的 Holdout 验证包'
  );
  assert.equal(buildBad.ok, true);
  assert.equal(buildBad.validationReport?.passed, false, 'Bad upgrade holdout case must fail');

  const badApprove = await apiPost('/__worknerve_enterprise/approve-package', {
    approvalId: buildBad.approvalId,
    approved: true,
    approvedBy: 'maintainer-full-e2e'
  });
  assert.equal(badApprove.status, 400, JSON.stringify(badApprove));
  assert.equal(badApprove.body.rolledBack, true);
  assert.equal(badApprove.body.restoredPackageVersion, '1.0.0');
  assert.equal(badApprove.body.markedKnownBadDigest, buildBad.digest);

  // Confirm active version stayed at 1.0.0, knownBadCount >= 1, and re-installing bad digest is blocked!
  const capPostRollback = (await apiGet('/__worknerve_enterprise/capabilities')).body;
  assert.equal(capPostRollback.installation.enterprise?.packageVersion, '1.0.0');
  assert.ok(capPostRollback.trust.knownBadCount >= 1);

  const badManifestPath = join(tempHome, 'bad-manifest.json');
  await writeFile(badManifestPath, JSON.stringify(manifestBad, null, 2), 'utf8');
  const retryBad = await apiPost('/__worknerve_enterprise/approve-package', {
    manifestPath: badManifestPath,
    approvedDigest: buildBad.digest,
    approvedBy: 'maintainer-retry'
  });
  assert.equal(retryBad.status, 400);
  assert.match(retryBad.body.error?.message ?? '', /known-bad|revoked/i);

  // 8c) Good upgrade v1.2.0 addressing `billing` groupKey recovers KnowledgeGuard quarantine cleanly!
  const manifestV2 = buildEnterpriseManifest('1.2.0', mockBase, mockHost, customSha, [
    {
      mappingId: 'sem-billing-fix',
      version: '1.2.0',
      sourceInstanceId: 'portal-main',
      entityKind: 'work.requirement',
      sourceField: 'stateId',
      targetField: 'state',
      valueMap: { BROKEN_ENUM: 'implementation', DONE: 'complete' },
      groupKey: 'billing',
      evidenceRefs: ['full-e2e-v2']
    }
  ]);
  const buildV2 = await invokeToolViaChat(
    'worknerve_workshop_build_adapter',
    {
      manifest: manifestV2,
      customModulesSource: { 'connectors/acme-full-portal.mjs': customSource },
      holdoutCases: [
        {
          caseId: 'hc-pos-v2',
          kind: 'positive',
          groupKey: 'billing',
          pluginId: 'enterprise.acme.full-portal',
          input: {
            storyId: 'BILL-2026-03',
            storyCode: 'BILL-2026-03',
            storyName: '账单分账异常状态需求',
            stateId: 'BROKEN_ENUM',
            groupKey: 'billing'
          },
          expectedMinItems: 1
        }
      ]
    },
    '构建并验证 v1.2.0 修复版 Adapter'
  );
  assert.equal(buildV2.ok, true);
  assert.equal(buildV2.validationReport?.passed, true);

  const approveV2 = await apiPost('/__worknerve_enterprise/approve-package', {
    approvalId: buildV2.approvalId,
    approved: true,
    approvedBy: 'maintainer-v2'
  });
  assert.equal(approveV2.status, 200, JSON.stringify(approveV2));
  // J02-A: upgrade transitions active quarantine to pending-verification until post-upgrade sync verifies real records
  assert.ok(approveV2.body.data?.pendingQuarantines?.includes('billing'), JSON.stringify(approveV2.body));
  const wsPendingVerify = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.equal(wsPendingVerify.requirements.some(r => r.id === 'BILL-2026-03'), false, 'BILL-2026-03 must remain hidden while pending post-upgrade verification');

  const syncPostUpgrade = await apiPost('/__worknerve_enterprise/owner/sync', {});
  assert.equal(syncPostUpgrade.status, 200, JSON.stringify(syncPostUpgrade));
  assert.equal(syncPostUpgrade.body.data?.allOk, true, JSON.stringify(syncPostUpgrade.body));
  const wsRecovered = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.ok(wsRecovered.requirements.some(r => r.id === 'BILL-2026-03'), 'BILL-2026-03 must recover after post-upgrade sync verifies billing group');

  // 8d) Dual-user strict isolation + `leaveSpace` atomic cleanup!
  const switchBob = await apiPost('/__worknerve_enterprise/switch-subject', { subject: 'bob', autoGrant: true });
  assert.equal(switchBob.status, 200);
  assert.equal(switchBob.body.currentSubject, 'bob');

  // Before Bob syncs, Bob sees ZERO of Subject A's data or credentials!
  const bobEmptyWs = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.deepEqual(bobEmptyWs.requirements, [], 'Bob must NOT see Subject A synced entities');

  // Give Bob own credentials & sync -> Bob sees official title (NOT Subject A's PER-002 alias!)
  await apiPost('/__worknerve_enterprise/owner/credential', { sourceInstanceId: 'portal-main', mode: 'browser-session', cookieHeader: PORTAL_COOKIE });
  await apiPost('/__worknerve_enterprise/owner/credential', { sourceInstanceId: 'gitlab-main', mode: 'token', secret: GITLAB_TOKEN });
  const bobSync = await apiPost('/__worknerve_enterprise/owner/sync', {});
  assert.equal(bobSync.status, 200);
  assert.equal(bobSync.body.data?.allOk, true);
  const bobWs = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.equal(bobWs.requirements.find(r => r.id === 'PAY-2026-01')?.title, '共享清算对账', 'Bob must NOT inherit Subject A PER-002 alias');

  // Subject A executes leaveSpace -> atomic wipe for Subject A while Bob stays 100% intact!
  const leaveA = await apiPost('/__worknerve_enterprise/leave-space', { subject: subjectA });
  assert.equal(leaveA.status, 200);
  assert.equal(leaveA.body.left, true);

  // Bob is still 100% intact!
  const bobAfterLeave = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.equal(bobAfterLeave.requirements.length, 3);
  assert.equal(bobAfterLeave.standaloneTasks?.length, 1);

  // Switch back to Subject A -> fail closed before re-grant, and ZERO leftover state after re-grant!
  await apiPost('/__worknerve_enterprise/switch-subject', { subject: subjectA, autoGrant: false });
  const capRevoked = (await apiGet('/__worknerve_enterprise/capabilities')).body;
  assert.equal(capRevoked.authorized, false);
  const wsRevoked = await apiGet('/__worknerve_next/workspace');
  assert.equal(wsRevoked.body.status, 'unavailable', 'Revoked subject workspace must fail closed');

  await apiPost('/__worknerve_enterprise/owner/grant', { subject: subjectA });
  const wsRegranted = (await apiGet('/__worknerve_next/workspace')).body.snapshot;
  assert.deepEqual(wsRegranted.requirements, [], 'Re-granted subject must have zero leftover entities');
  assert.equal(wsRegranted.standaloneTasks, undefined, 'Re-granted subject must have zero leftover standaloneTasks');
  assert.equal(wsRegranted.hostArtifacts, undefined, 'Re-granted subject must have zero leftover hostArtifacts');
  const capRegranted = (await apiGet('/__worknerve_enterprise/capabilities')).body;
  assert.equal(capRegranted.personalPerceptionRulesCount, 0, 'PER-002 rules must be purged by leaveSpace');
  assert.ok(
    capRegranted.personalAuth.every(a => a.status === 'action-required'),
    'Personal credentials must be wiped by leaveSpace'
  );

  console.log(`[8/8] ED-07/KnowledgeGuard quarantine + upgrade recovery + auto-rollback/knownBad + dual-user isolation & leaveSpace verified (${elapsed()})`);
  console.log(`UNIFIED_FULL_LIFECYCLE_E2E_PASS (${elapsed()})`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (dshProc) {
    try { dshProc.kill(); } catch {}
    await new Promise(r => setTimeout(r, 600));
  }
  await new Promise(res => mockServer.close(() => res()));
  await rm(tempHome, { recursive: true, force: true }).catch(() => {});
}
