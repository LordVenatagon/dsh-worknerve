import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { openWorkNerveKernelV2 } from '../../packages/worknerve/src/index.ts';
import { createWorkNerveV2PluginRuntime } from '../../packages/dsh-plugin/src/backend/dsh-unified-host.ts';
import {
  createDefaultAdapterRegistry,
  syncExternalCommandAdapter,
  syncLocalCliAdapter
} from '../../packages/dsh-plugin/src/backend/v2/adapter-registry.ts';
import { createAntiHerdSyncCoordinator } from '../../packages/dsh-plugin/src/backend/v2/anti-herd-sync.ts';
import {
  createEnterpriseGitOpsManager,
  detectSecrets,
  ENTERPRISE_CONFIG_SCHEMA_VERSION,
  exportPersonalProfile,
  PERSONAL_PROFILE_SCHEMA_VERSION
} from '../../packages/dsh-plugin/src/backend/v2/enterprise-config-gitops.ts';
import { collectSyncTargets, runEnterpriseSourceSync } from '../../packages/dsh-plugin/src/backend/v2/v2-host-sync-runner.ts';

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    cleanup: () => {
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore on Windows */ }
    }
  };
}

async function startRuntimeHttpServer(dataDir, opts = {}) {
  const runtime = await createWorkNerveV2PluginRuntime(opts.ctx ?? {}, { dataDir, repoPaths: opts.repoPaths ?? [] });
  const server = createServer((req, res) => {
    void (async () => {
      const handled = await runtime.hostRuntime.handleRequest(req, res);
      if (!handled && !res.writableEnded) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'not-found' }));
      }
    })();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/__worknerve/v2`;
  return {
    runtime,
    server,
    baseUrl,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      runtime.dispose();
    }
  };
}

async function jsonFetch(url, init) {
  const res = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) }
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('Test 1: AdapterRegistry self-describing descriptors, optional ADR-0005 §8 target fields, custom registration & unified dispatch', async (t) => {
  const tmp = makeTempDir('wn-reg-t1-');
  const rt = await startRuntimeHttpServer(join(tmp.dir, 'rt'));
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'dispatch-kernel.sqlite') });
  const syncCoordinator = createAntiHerdSyncCoordinator({ maxConcurrentPerHost: 2 });
  const gitops = createEnterpriseGitOpsManager({ stateDir: join(tmp.dir, 'gitops'), syncCoordinator });
  t.after(async () => {
    await rt.close();
    await syncCoordinator.dispose();
    kernel.close();
    tmp.cleanup();
  });

  // 1) Self-describing GET /__worknerve/v2/adapters
  const { status, body } = await jsonFetch(`${rt.baseUrl}/adapters`);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.deepEqual(body.scopes, ['personal', 'enterprise', 'system']);
  assert.ok(Array.isArray(body.adapters) && body.adapters.length >= 8);

  const byKind = new Map(body.adapters.map((d) => [d.kind, d]));
  for (const kind of ['portal', 'gitlab', 'github', 'jenkins', 'ical', 'cli-gh', 'cli-glab', 'external-command']) {
    const desc = byKind.get(kind);
    assert.ok(desc, `Expected built-in descriptor for kind=${kind}`);
    assert.equal(desc.readOnly, true);
    assert.equal('sync' in desc, false, 'Public adapter descriptor must not expose sync function');
  }

  // Verify ADR-0005 §8 optional target fields: projectPath / jobPath / repo are all required: false
  const fieldOf = (kind, key) => byKind.get(kind)?.fields?.find((f) => f.key === key);
  assert.equal(fieldOf('gitlab', 'projectPath')?.required, false);
  assert.equal(fieldOf('jenkins', 'jobPath')?.required, false);
  assert.equal(fieldOf('github', 'repo')?.required, false);
  assert.equal(fieldOf('cli-gh', 'repo')?.required, false);
  assert.equal(fieldOf('cli-glab', 'projectPath')?.required, false);

  // 2) Custom descriptor registration + unified dispatch via runEnterpriseSourceSync
  const customRegistry = createDefaultAdapterRegistry();
  let dispatchedTarget = null;
  customRegistry.register({
    id: 'custom.release-tracker',
    kind: 'custom-release-tracker',
    name: 'Custom Release Tracker',
    description: 'Custom pluggable read-only adapter for testing unified dispatch',
    scope: 'system',
    origin: 'system-package',
    readOnly: true,
    capabilityRef: 'release.custom.tracker',
    defaultAuthMode: 'token',
    authModes: ['token'],
    fields: [{ key: 'baseUrl', label: 'Base URL', type: 'url', required: true }],
    sync: async (ctx) => {
      dispatchedTarget = ctx.target;
      const seq = ctx.startAuthorSeq;
      const watermark = {
        sourceId: ctx.target.sourceId,
        kind: 'custom-release-tracker',
        health: 'fresh',
        observedMs: ctx.nowMs,
        watermarkAt: new Date(ctx.nowMs).toISOString(),
        ttlMs: 300_000,
        entityCount: 1
      };
      return {
        ok: true,
        notModified: false,
        facts: [
          {
            id: `${ctx.target.sourceId}:item:${seq}`,
            author: ctx.author,
            authorKind: 'adapter',
            authorSeq: seq,
            occHlc: ctx.nowMs + seq,
            kind: 'entity.claim',
            payload: {
              entityId: 'REL-CUSTOM-1',
              workMode: 'release-train',
              spaceId: ctx.target.spaceId,
              title: 'Pluggable Release Train',
              sourceId: ctx.target.sourceId,
              facet: 'portal.lifecycle',
              status: 'scheduled',
              observedMs: ctx.nowMs,
              scheduleState: 'scheduled',
              startDate: '2026-12-28',
              plannedDate: '2026-12-31'
            }
          },
          {
            id: `${ctx.target.sourceId}:wm:${seq + 1}`,
            author: ctx.author,
            authorKind: 'adapter',
            authorSeq: seq + 1,
            occHlc: ctx.nowMs + seq + 1,
            kind: 'source.watermark',
            payload: watermark
          }
        ],
        watermark
      };
    }
  });

  assert.ok(customRegistry.list().some((d) => d.id === 'custom.release-tracker' && !('sync' in d)));
  assert.ok(customRegistry.get('custom-release-tracker'));

  const syncSummary = await runEnterpriseSourceSync({
    kernel,
    syncCoordinator,
    gitops,
    staticCreds: new Map(),
    hostCookies: new Map(),
    registry: customRegistry,
    personalSources: [
      {
        sourceId: 'personal-custom-rel',
        kind: 'custom-release-tracker',
        name: 'Custom Release Feed',
        scope: 'personal',
        readOnly: true,
        baseUrl: 'https://release.internal.example',
        spaceId: 'space:personal:release-ops',
        enabled: true
      }
    ]
  });

  assert.equal(syncSummary.ok, true);
  assert.equal(syncSummary.syncedCount, 1);
  assert.equal(syncSummary.rejectedCount, 0);
  assert.equal(dispatchedTarget?.sourceId, 'personal-custom-rel');
  assert.equal(dispatchedTarget?.origin, 'personal');
  const snap = kernel.getSnapshot();
  assert.ok(snap.entities.some((e) => e.id === 'REL-CUSTOM-1' && e.title === 'Pluggable Release Train'));
});

test('Test 2: Local host discovery add/remove (Git dir + .ics file) & mock-exec local CLI adapter (gh/glab)', async (t) => {
  const tmp = makeTempDir('wn-reg-t2-');
  const rt = await startRuntimeHttpServer(join(tmp.dir, 'rt'));
  const cliKernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'cli-kernel.sqlite') });
  t.after(async () => {
    await rt.close();
    cliKernel.close();
    tmp.cleanup();
  });

  // 2a) Real temp local Git repo dir -> add via POST /adapters/local -> L0 sync ingests branch/commits -> remove cleanly
  const repoDir = join(tmp.dir, 'ledger-service');
  mkdirSync(repoDir, { recursive: true });
  const git = (args) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', windowsHide: true });
  git(['init', '-b', 'feat/REQ-771-adapter-discovery']);
  git(['config', 'user.name', 'Lin Kai']);
  git(['config', 'user.email', 'lin.kai@acme.corp']);
  git(['remote', 'add', 'origin', 'https://git.acme.internal/core/ledger-service.git']);
  writeFileSync(join(repoDir, 'README.md'), '# ledger-service\n');
  git(['add', 'README.md']);
  git(['commit', '-m', 'feat(REQ-771): bootstrap local repo discovery']);

  const addDirRes = await jsonFetch(`${rt.baseUrl}/adapters/local`, {
    method: 'POST',
    body: JSON.stringify({ action: 'add', kind: 'dir', path: repoDir })
  });
  assert.equal(addDirRes.status, 200);
  assert.equal(addDirRes.body.ok, true);
  assert.ok(addDirRes.body.localDirs.includes(resolve(repoDir)));

  const snapAfterGit = rt.runtime.kernel.getSnapshot();
  assert.ok(
    snapAfterGit.entities.some((e) => e.id.includes('ledger-service') && e.title.includes('REQ-771')),
    'Adding local git dir must trigger L0 sync and ingest branch entity into Kernel V2'
  );
  assert.ok(
    snapAfterGit.relations.some((r) => r.toId === 'REQ-771' && r.relationKind === 'implements'),
    'Adding local git dir must ingest commit relation edge for REQ-771'
  );

  const remDirRes = await jsonFetch(`${rt.baseUrl}/adapters/local`, {
    method: 'POST',
    body: JSON.stringify({ action: 'remove', kind: 'dir', path: repoDir })
  });
  assert.equal(remDirRes.status, 200);
  assert.equal(remDirRes.body.localDirs.includes(resolve(repoDir)), false);

  // 2b) Real temp local .ics file (freeze window + regular event) -> calendar.day + entity.claim + l0-local-ics watermark
  const icsPath = join(tmp.dir, 'team-release.ics');
  writeFileSync(
    icsPath,
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:freeze-2026-12-28',
      'DTSTART;VALUE=DATE:20261228',
      'DTEND;VALUE=DATE:20261229',
      'SUMMARY:核心交易年末封网',
      'CATEGORIES:封网',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:review-2026-12-30',
      'DTSTART;VALUE=DATE:20261230',
      'DTEND;VALUE=DATE:20261230',
      'SUMMARY:Q4 架构评审',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n'),
    'utf8'
  );

  const addIcsRes = await jsonFetch(`${rt.baseUrl}/adapters/local`, {
    method: 'POST',
    body: JSON.stringify({ action: 'add', kind: 'ics', path: icsPath })
  });
  assert.equal(addIcsRes.status, 200);
  assert.equal(addIcsRes.body.ok, true);
  assert.ok(addIcsRes.body.localIcsFiles.includes(resolve(icsPath)));

  const snapAfterIcs = rt.runtime.kernel.getSnapshot();
  assert.ok(
    snapAfterIcs.calendarDays.some((d) => d.civilDate === '2026-12-28' && d.releaseStatus === 'freeze'),
    'Freeze VEVENT must emit calendar.day with releaseStatus=freeze'
  );
  assert.ok(snapAfterIcs.entities.some((e) => e.id === 'ical:freeze-2026-12-28'));
  assert.ok(snapAfterIcs.entities.some((e) => e.id === 'ical:review-2026-12-30' && e.title === 'Q4 架构评审'));
  assert.ok(
    snapAfterIcs.sources.some((s) => s.kind === 'l0-local-ics' && s.health === 'fresh'),
    'Local .ics sync must emit source.watermark with kind=l0-local-ics'
  );

  // Reject non-.ics file & missing path with HTTP 400
  const txtPath = join(tmp.dir, 'not-calendar.txt');
  writeFileSync(txtPath, 'hello', 'utf8');
  const badExtRes = await jsonFetch(`${rt.baseUrl}/adapters/local`, {
    method: 'POST',
    body: JSON.stringify({ action: 'add', kind: 'ics', path: txtPath })
  });
  assert.equal(badExtRes.status, 400);
  assert.equal(badExtRes.body.ok, false);

  const missingPathRes = await jsonFetch(`${rt.baseUrl}/adapters/local`, {
    method: 'POST',
    body: JSON.stringify({ action: 'add', kind: 'ics', path: join(tmp.dir, 'does-not-exist.ics') })
  });
  assert.equal(missingPathRes.status, 400);
  assert.equal(missingPathRes.body.ok, false);

  const remIcsRes = await jsonFetch(`${rt.baseUrl}/adapters/local`, {
    method: 'POST',
    body: JSON.stringify({ action: 'remove', kind: 'ics', path: icsPath })
  });
  assert.equal(remIcsRes.status, 200);
  assert.equal(remIcsRes.body.localIcsFiles.includes(resolve(icsPath)), false);

  // 2c) Local CLI adapter with injected mock exec (NEVER calling real gh/glab accounts!)
  const nowMs = Date.now();
  const ghOut = await syncLocalCliAdapter(
    {
      target: {
        kind: 'cli-gh',
        sourceId: 'cli:gh',
        host: 'cli:gh',
        baseUrl: 'https://github.com',
        spaceId: 'space:personal:cli:gh',
        scope: 'personal',
        origin: 'local-discovery',
        intervalMs: 300_000,
        repo: 'acme/worknerve'
      },
      author: 'adapter:cli:gh',
      startAuthorSeq: 1,
      nowMs,
      staticCreds: new Map(),
      hostCookies: new Map(),
      exec: async (opts) => {
        assert.equal(opts.command, 'gh');
        assert.equal(opts.args[0], 'api');
        return {
          ok: true,
          exitCode: 0,
          timedOut: false,
          durationMs: 12,
          stderr: '',
          stdout: JSON.stringify([
            { number: 12, title: 'REQ-801: Unified adapter registry', state: 'open' },
            { number: 15, title: 'feat(REQ-802): add ICS sync', state: 'closed', pull_request: { url: 'https://example/pr/15' } }
          ])
        };
      }
    },
    'gh'
  );
  assert.equal(ghOut.ok, true);
  assert.equal(ghOut.watermark.kind, 't1-gh');
  assert.equal(ghOut.watermark.health, 'fresh');
  assert.equal(ghOut.watermark.entityCount, 2);
  const ghClaims = ghOut.facts.filter((f) => f.kind === 'entity.claim');
  assert.equal(ghClaims.length, 2);
  assert.equal(ghClaims[0].payload.entityId, 'REQ-801');
  assert.equal(ghClaims[0].payload.facet, 'portal.lifecycle');
  assert.equal(ghClaims[1].payload.entityId, 'REQ-802');
  assert.equal(ghClaims[1].payload.facet, 'vcs.merge');
  assert.equal(ghClaims[1].payload.status, 'done');
  assert.equal(cliKernel.appendFacts(ghOut.facts).rejected.length, 0);

  const glabOut = await syncLocalCliAdapter(
    {
      target: {
        kind: 'cli-glab',
        sourceId: 'cli:glab',
        host: 'cli:glab',
        baseUrl: 'https://gitlab.example.com',
        spaceId: 'space:personal:cli:glab',
        scope: 'personal',
        origin: 'local-discovery',
        intervalMs: 300_000,
        projectPath: 'finance/pay-core'
      },
      author: 'adapter:cli:glab',
      startAuthorSeq: 1,
      nowMs: nowMs + 100,
      staticCreds: new Map(),
      hostCookies: new Map(),
      exec: async (opts) => {
        assert.equal(opts.command, 'glab');
        assert.equal(opts.args[0], 'api');
        return {
          ok: true,
          exitCode: 0,
          timedOut: false,
          durationMs: 14,
          stderr: '',
          stdout: JSON.stringify([
            { iid: 44, title: 'feat(REQ-803): billing ledger hook', state: 'opened' },
            { iid: 45, title: 'fix: cleanup timeout', state: 'merged' }
          ])
        };
      }
    },
    'glab'
  );
  assert.equal(glabOut.ok, true);
  assert.equal(glabOut.watermark.kind, 't1-glab');
  assert.equal(glabOut.watermark.health, 'fresh');
  const glabClaims = glabOut.facts.filter((f) => f.kind === 'entity.claim');
  assert.equal(glabClaims.length, 2);
  assert.equal(glabClaims[0].payload.entityId, 'REQ-803');
  assert.equal(glabClaims[0].payload.facet, 'vcs.merge');
  assert.equal(glabClaims[1].payload.status, 'merged');
  assert.equal(cliKernel.appendFacts(glabOut.facts).rejected.length, 0);

  // Unauthenticated CLI fails closed with health: 'expired'
  const unauthOut = await syncLocalCliAdapter(
    {
      target: {
        kind: 'cli-gh',
        sourceId: 'cli:gh-expired',
        host: 'cli:gh',
        baseUrl: 'https://github.com',
        spaceId: 'space:personal:cli:gh',
        scope: 'personal',
        origin: 'local-discovery',
        intervalMs: 300_000
      },
      author: 'adapter:cli:gh-expired',
      startAuthorSeq: 1,
      nowMs: nowMs + 200,
      staticCreds: new Map(),
      hostCookies: new Map(),
      exec: async () => ({
        ok: false,
        exitCode: 1,
        timedOut: false,
        durationMs: 6,
        stdout: '',
        stderr: 'HTTP 401: You are not logged into any GitHub hosts. Run gh auth login to authenticate.'
      })
    },
    'gh'
  );
  assert.equal(unauthOut.ok, false);
  assert.equal(unauthOut.watermark.health, 'expired');
  assert.equal(unauthOut.facts.filter((f) => f.kind === 'entity.claim').length, 0);
});

test('Test 3: Personal declarative portal mapping, scope=system 422 fail-closed (ADR-0006 §2.1), enterprise 409 precedence & 422 secret rejection', async (t) => {
  const tmp = makeTempDir('wn-reg-t3-');

  // Local HTTP test server for declarative portal & system asset sync (zero external network!)
  const mockServer = createServer((req, res) => {
    if (req.url === '/api/personal/items') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        code: 0,
        data: {
          items: [
            { reqId: 'REQ-901', name: '个人声明式门户需求', stage: 'dev', targetDate: '2026-12-31' }
          ]
        }
      }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('[]');
  });
  await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
  const mockBaseUrl = `http://127.0.0.1:${mockServer.address().port}`;

  const rt = await startRuntimeHttpServer(join(tmp.dir, 'rt'));
  t.after(async () => {
    await rt.close();
    mockServer.closeAllConnections?.();
    await new Promise((r) => mockServer.close(r));
    tmp.cleanup();
  });

  // 3a) Register personal declarative portal mapping directly -> syncs into Kernel V2 without enterprise GitOps
  const portalReg = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'personal-portal-1',
      kind: 'portal',
      name: '个人业务门户',
      scope: 'personal',
      readOnly: true,
      baseUrl: mockBaseUrl,
      endpoint: { method: 'POST', path: '/api/personal/items', body: { page: 1 } },
      itemsPath: 'data.items',
      successCodeField: 'code',
      successCodeValue: 0,
      fieldMap: { id: 'reqId', title: 'name', status: 'stage', plannedDate: 'targetDate' },
      statusMap: { dev: 'developing', done: 'released' }
    })
  });
  assert.equal(portalReg.status, 200);
  assert.equal(portalReg.body.ok, true);
  assert.equal(portalReg.body.source.scope, 'personal');

  const snapAfterPortal = rt.runtime.kernel.getSnapshot();
  assert.ok(
    snapAfterPortal.entities.some((e) => e.id === 'REQ-901' && e.title === '个人声明式门户需求'),
    'Personal declarative portal mapping must sync into Kernel V2 without enterprise GitOps'
  );

  // 3b) scope='system' MUST fail closed with HTTP 422 on local personal registration (ADR-0006 §2.1: system packages use independent Git/GitOps repos)
  const sysReg = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'sys-payments-core',
      kind: 'github',
      name: '支付核心系统包',
      scope: 'system',
      readOnly: true,
      baseUrl: mockBaseUrl,
      repo: 'acme/payments-core'
    })
  });
  assert.equal(sysReg.status, 422, 'scope=system must fail closed 422 on local personal registration');
  assert.equal(sysReg.body.ok, false);
  assert.match(String(sysReg.body.reason ?? ''), /Git|GitOps|ADR-0006/i);

  const connectedRes = await jsonFetch(`${rt.baseUrl}/sources/connected`);
  assert.equal(connectedRes.status, 200);
  assert.equal(
    connectedRes.body.connected.some((c) => c.sourceId === 'sys-payments-core'),
    false,
    'Rejected scope=system source must never be persisted or exposed in connected sources'
  );

  // 3c) Enterprise precedence: active team-package sourceId cannot be shadowed -> HTTP 409
  const teamCfgPath = join(tmp.dir, 'worknerve.enterprise.json');
  writeFileSync(
    teamCfgPath,
    JSON.stringify({
      schemaVersion: ENTERPRISE_CONFIG_SCHEMA_VERSION,
      packageId: 'enterprise.acme',
      version: '1.0.0',
      name: 'Acme Team Pack',
      sources: [{ sourceId: 'corp-gitlab-main', kind: 'gitlab', baseUrl: mockBaseUrl, projectPath: 'acme/core' }],
      correlationRules: [],
      portalMappings: [],
      calendars: []
    }, null, 2),
    'utf8'
  );
  const subRes = await jsonFetch(`${rt.baseUrl}/gitops/subscribe`, {
    method: 'POST',
    body: JSON.stringify({ sourceKind: 'local-file', urlOrPath: teamCfgPath })
  });
  assert.equal(subRes.status, 200);

  const shadowRes = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'corp-gitlab-main',
      kind: 'gitlab',
      name: 'Shadow Attempt',
      scope: 'personal',
      baseUrl: mockBaseUrl
    })
  });
  assert.equal(shadowRes.status, 409);
  assert.equal(shadowRes.body.ok, false);

  // 3d) Secret rejection: glpat-... value or token key fails closed with HTTP 422 + secretViolations
  const patLeak = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'bad-pat-src',
      kind: 'gitlab',
      name: 'glpat-abcdef12345678',
      scope: 'personal',
      baseUrl: mockBaseUrl
    })
  });
  assert.equal(patLeak.status, 422);
  assert.equal(patLeak.body.ok, false);
  assert.ok(Array.isArray(patLeak.body.secretViolations) && patLeak.body.secretViolations.length > 0);

  const tokenKeyLeak = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'bad-token-key-src',
      kind: 'gitlab',
      name: 'Bad Token Key',
      scope: 'personal',
      baseUrl: mockBaseUrl,
      token: 'plain-secret-value'
    })
  });
  assert.equal(tokenKeyLeak.status, 422);
  assert.equal(tokenKeyLeak.body.ok, false);
  assert.ok(Array.isArray(tokenKeyLeak.body.secretViolations) && tokenKeyLeak.body.secretViolations.length > 0);
});

test('Test 4: External read-only command adapter (valid 4 fact kinds, shell denylist 422, malformed/forged/secret fail-closed, timeout kill)', async (t) => {
  const tmp = makeTempDir('wn-reg-t4-');
  const rt = await startRuntimeHttpServer(join(tmp.dir, 'rt'));
  t.after(async () => {
    await rt.close();
    tmp.cleanup();
  });

  // 4a) Valid tiny Node .mjs script printing all 4 inbound ADR-0007 Fact kinds
  const validScript = join(tmp.dir, 'emit-valid-facts.mjs');
  writeFileSync(
    validScript,
    `console.log(JSON.stringify({
      facts: [
        {
          kind: 'entity.claim',
          payload: {
            entityId: 'EXT-101',
            workMode: 'requirement',
            title: 'External Command Synced Feature',
            facet: 'portal.lifecycle',
            status: 'in-progress',
            scheduleState: 'scheduled',
            startDate: '2026-12-22',
            plannedDate: '2026-12-30'
          }
        },
        {
          kind: 'relation.link',
          payload: {
            edgeId: 'edge:ext:101',
            fromId: 'EXT-101',
            toId: 'svc:billing',
            relationKind: 'depends-on',
            evidence: 'external readonly manifest'
          }
        },
        {
          kind: 'calendar.day',
          payload: {
            civilDate: '2026-12-29',
            workStatus: 'workday',
            releaseStatus: 'release-window',
            label: '外部发布窗口'
          }
        },
        {
          kind: 'schedule.revision',
          payload: {
            entityId: 'EXT-101',
            revisedAt: '2026-12-25T08:00:00.000Z',
            source: 'portal-audit',
            fromDate: '2026-12-28',
            toDate: '2026-12-30',
            reason: 'external scope adjustment'
          }
        }
      ]
    }));\n`,
    'utf8'
  );

  // Direct syncExternalCommandAdapter check for host-stamping & monotonic occHlc
  const nowMs = Date.now();
  const directRes = await syncExternalCommandAdapter({
    target: {
      kind: 'external-command',
      sourceId: 'ext-valid-direct',
      host: 'cmd:ext-valid-direct',
      baseUrl: 'local://adapter',
      spaceId: 'space:personal:ext-valid-direct',
      scope: 'personal',
      origin: 'personal',
      intervalMs: 300_000,
      command: process.execPath,
      args: [validScript]
    },
    author: 'adapter:ext-valid-direct',
    startAuthorSeq: 1,
    nowMs,
    staticCreds: new Map(),
    hostCookies: new Map()
  });
  assert.equal(directRes.ok, true);
  assert.equal(directRes.watermark.health, 'fresh');
  assert.equal(directRes.facts.length, 5); // 4 domain facts + 1 watermark
  for (let i = 0; i < directRes.facts.length; i++) {
    const f = directRes.facts[i];
    assert.equal(f.authorKind, 'adapter', 'Host must stamp authorKind=adapter');
    if (i > 0) assert.ok(f.occHlc > directRes.facts[i - 1].occHlc, 'occHlc must be strictly monotonic');
  }
  const claimFact = directRes.facts.find((f) => f.kind === 'entity.claim');
  assert.equal(claimFact.payload.sourceId, 'ext-valid-direct');
  assert.equal(claimFact.payload.spaceId, 'space:personal:ext-valid-direct');
  assert.ok(directRes.facts.some((f) => f.kind === 'relation.link' && f.payload.sourceId === 'ext-valid-direct'));
  assert.ok(directRes.facts.some((f) => f.kind === 'calendar.day' && f.payload.civilDate === '2026-12-29'));
  assert.ok(directRes.facts.some((f) => f.kind === 'schedule.revision' && f.payload.toDate === '2026-12-30'));

  // Register via HTTP POST /adapters/register and confirm ingestion into Kernel V2
  const regValid = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'ext-valid-http',
      kind: 'external-command',
      name: 'Valid External Node Script',
      scope: 'personal',
      readOnly: true,
      command: process.execPath,
      args: [validScript]
    })
  });
  assert.equal(regValid.status, 200);
  assert.equal(regValid.body.ok, true);
  const snapValid = rt.runtime.kernel.getSnapshot();
  const extEntity = snapValid.entities.find((e) => e.id === 'EXT-101');
  assert.ok(extEntity, 'Registered external-command must sync entity.claim into Kernel V2');
  assert.equal(extEntity.spaceId, 'space:personal:ext-valid-http');
  assert.ok(snapValid.relations.some((r) => r.edgeId === 'edge:ext:101'));
  assert.ok(snapValid.calendarDays.some((d) => d.civilDate === '2026-12-29' && d.releaseStatus === 'release-window'));
  assert.ok(extEntity.scheduleRevisions.some((rev) => rev.toDate === '2026-12-30'));

  // 4b) Shell wrapper bypasses rejected fail-closed with HTTP 422
  for (const shellCmd of ['cmd.exe', 'powershell', 'bash', 'sh', 'C:\\Windows\\System32\\cmd.exe']) {
    const shellRes = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
      method: 'POST',
      body: JSON.stringify({
        sourceId: `shell-attempt-${shellCmd.replace(/[^a-z0-9]/gi, '')}`,
        kind: 'external-command',
        scope: 'personal',
        command: shellCmd,
        args: ['-c', 'echo []']
      })
    });
    assert.equal(shellRes.status, 422, `Shell wrapper "${shellCmd}" must be rejected with HTTP 422`);
    assert.equal(shellRes.body.ok, false);
  }

  // 4c) Malformed stdout JSON / forged authorKind: 'human' / secret in payload / unsupported kind -> fail-closed
  const makeBadCtx = (sourceId, stdout) => ({
    target: {
      kind: 'external-command',
      sourceId,
      host: `cmd:${sourceId}`,
      baseUrl: 'local://adapter',
      spaceId: `space:personal:${sourceId}`,
      scope: 'personal',
      origin: 'personal',
      intervalMs: 300_000,
      command: 'readonly-probe',
      args: []
    },
    author: `adapter:${sourceId}`,
    startAuthorSeq: 1,
    nowMs: nowMs + 500,
    staticCreds: new Map(),
    hostCookies: new Map(),
    exec: async () => ({ ok: true, exitCode: 0, timedOut: false, durationMs: 5, stdout, stderr: '' })
  });

  const malformed = await syncExternalCommandAdapter(makeBadCtx('bad-json', 'not-valid-json{{{'));
  assert.equal(malformed.ok, false);
  assert.equal(malformed.watermark.health, 'error');
  assert.equal(malformed.facts.filter((f) => f.kind !== 'source.watermark').length, 0);

  const forgedHuman = await syncExternalCommandAdapter(
    makeBadCtx('bad-human', JSON.stringify([{ kind: 'entity.claim', authorKind: 'human', payload: { entityId: 'FORGED-1', status: 'done' } }]))
  );
  assert.equal(forgedHuman.ok, false);
  assert.equal(forgedHuman.watermark.health, 'error');
  assert.equal(forgedHuman.facts.filter((f) => f.kind !== 'source.watermark').length, 0);

  const secretPayload = await syncExternalCommandAdapter(
    makeBadCtx('bad-secret', JSON.stringify([{ kind: 'entity.claim', payload: { entityId: 'SEC-1', status: 'open', title: 'leak glpat-1234567890abcd' } }]))
  );
  assert.equal(secretPayload.ok, false);
  assert.equal(secretPayload.watermark.health, 'error');
  assert.equal(secretPayload.facts.filter((f) => f.kind !== 'source.watermark').length, 0);

  const unsupportedKind = await syncExternalCommandAdapter(
    makeBadCtx('bad-kind', JSON.stringify([{ kind: 'admin.wipe', payload: { all: true } }]))
  );
  assert.equal(unsupportedKind.ok, false);
  assert.equal(unsupportedKind.watermark.health, 'error');
  assert.equal(unsupportedKind.facts.filter((f) => f.kind !== 'source.watermark').length, 0);

  // Confirm zero corrupted facts in kernel when a malformed real script runs through HTTP registration
  const badScript = join(tmp.dir, 'emit-forged.mjs');
  writeFileSync(
    badScript,
    `console.log(JSON.stringify([{ kind: 'entity.claim', authorKind: 'human', payload: { entityId: 'POISON-999', status: 'done' } }]));\n`,
    'utf8'
  );
  await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'ext-poison',
      kind: 'external-command',
      scope: 'personal',
      command: process.execPath,
      args: [badScript]
    })
  });
  const snapAfterBad = rt.runtime.kernel.getSnapshot();
  assert.equal(snapAfterBad.entities.some((e) => e.id === 'POISON-999'), false, 'Forged facts must never enter Kernel V2');
  assert.ok(snapAfterBad.sources.some((s) => s.sourceId === 'ext-poison' && s.health === 'error'));

  // 4d) Timeout enforcement: hanging script killed within timeoutMs and reports error watermark
  const hangScript = join(tmp.dir, 'hang-forever.mjs');
  writeFileSync(hangScript, 'setTimeout(() => {}, 30000);\n', 'utf8');
  const startedAt = Date.now();
  const timedOutRes = await syncExternalCommandAdapter({
    target: {
      kind: 'external-command',
      sourceId: 'ext-hang',
      host: 'cmd:ext-hang',
      baseUrl: 'local://adapter',
      spaceId: 'space:personal:ext-hang',
      scope: 'personal',
      origin: 'personal',
      intervalMs: 300_000,
      command: process.execPath,
      args: [hangScript],
      timeoutMs: 600
    },
    author: 'adapter:ext-hang',
    startAuthorSeq: 1,
    nowMs: Date.now(),
    staticCreds: new Map(),
    hostCookies: new Map()
  });
  const elapsed = Date.now() - startedAt;
  assert.equal(timedOutRes.ok, false);
  assert.equal(timedOutRes.watermark.health, 'error');
  assert.match(timedOutRes.watermark.reason ?? '', /timed out/i);
  assert.ok(elapsed < 10_000, `Hanging script must be killed promptly, took ${elapsed}ms`);
});

test('Test 5: Portable zero-secret PersonalProfileV2 export/import migration, external-command quarantine & tampered rejection', async (t) => {
  const tmp = makeTempDir('wn-reg-t5-');

  const mockServer = createServer((req, res) => {
    if (req.url === '/api/mig/items') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 0, items: [{ id: 'MIG-1', title: 'Migrated Portal Item', status: 'open' }] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('[]');
  });
  await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
  const mockBaseUrl = `http://127.0.0.1:${mockServer.address().port}`;

  const rtA = await startRuntimeHttpServer(join(tmp.dir, 'rt-a'));
  const rtB = await startRuntimeHttpServer(join(tmp.dir, 'rt-b'));
  t.after(async () => {
    await rtA.close();
    await rtB.close();
    mockServer.closeAllConnections?.();
    await new Promise((r) => mockServer.close(r));
    tmp.cleanup();
  });

  // Populate Runtime A: personal portal + system asset + external-command + local dir
  const localDir = join(tmp.dir, 'machine-local-repo');
  mkdirSync(localDir, { recursive: true });
  await jsonFetch(`${rtA.baseUrl}/adapters/local`, {
    method: 'POST',
    body: JSON.stringify({ action: 'add', kind: 'dir', path: localDir })
  });

  const regPortalA = await jsonFetch(`${rtA.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'mig-portal',
      kind: 'portal',
      name: 'Portable Personal Portal',
      scope: 'personal',
      baseUrl: `${mockBaseUrl}/?keep=1&api_key=strip-me`,
      endpoint: { method: 'GET', path: '/api/mig/items' },
      itemsPath: 'items',
      fieldMap: { id: 'id', title: 'title', status: 'status' },
      statusMap: { open: 'developing' }
    })
  });
  assert.equal(regPortalA.status, 200);

  const regGithubA = await jsonFetch(`${rtA.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'mig-github',
      kind: 'github',
      name: 'Personal GitHub Feed',
      scope: 'personal',
      baseUrl: mockBaseUrl,
      repo: 'acme/order-svc',
      capabilityRef: 'vcs.github.rest'
    })
  });
  assert.equal(regGithubA.status, 200);

  const regCmdA = await jsonFetch(`${rtA.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'mig-cmd',
      kind: 'external-command',
      name: 'Portable Readonly CLI',
      scope: 'personal',
      command: 'my-readonly-facts-cli',
      args: ['--format', 'json'],
      enabled: false
    })
  });
  assert.equal(regCmdA.status, 200);

  // Export from Runtime A
  const expRes = await jsonFetch(`${rtA.baseUrl}/profile/export`);
  assert.equal(expRes.status, 200);
  assert.equal(expRes.body.ok, true);
  const profile = expRes.body.profile;
  assert.equal(profile.schemaVersion, PERSONAL_PROFILE_SCHEMA_VERSION);
  assert.equal(detectSecrets(profile).length, 0, 'Exported profile must have zero secrets');
  assert.ok(Array.isArray(profile.personalSources) && profile.personalSources.length === 3);

  const exportedDump = JSON.stringify(profile);
  assert.equal(exportedDump.includes(localDir), false, 'Exported profile must exclude machine-local dir paths');
  assert.equal('localDirs' in profile, false, 'Exported profile must not serialize localDirs');
  assert.equal(exportedDump.includes('strip-me'), false, 'Exported baseUrl must be sanitized');

  // Also explicitly verify exportPersonalProfile strips token query params & redacts userinfo URLs
  const sanitizedCheck = exportPersonalProfile({
    personalSources: [
      {
        sourceId: 'url-clean-query',
        kind: 'gitlab',
        name: 'GitLab Query Sanitize',
        scope: 'personal',
        readOnly: true,
        baseUrl: 'https://gitlab.example.com/team?private_token=leak123&view=all'
      },
      {
        sourceId: 'url-clean-userinfo',
        kind: 'gitlab',
        name: 'GitLab Userinfo Redact',
        scope: 'personal',
        readOnly: true,
        baseUrl: 'https://alice:hunter2@gitlab.example.com/team'
      }
    ]
  });
  assert.equal(sanitizedCheck.personalSources[0].baseUrl, 'https://gitlab.example.com/team?view=all');
  assert.equal(sanitizedCheck.personalSources[1].baseUrl, '[REDACTED]');
  assert.equal(detectSecrets(sanitizedCheck).length, 0);

  // Import into fresh Runtime B — even if external-command flags are tampered to enabled:true, Runtime B MUST quarantine it!
  const profileWithEnabledCmd = {
    ...profile,
    personalSources: profile.personalSources.map((s) =>
      s.sourceId === 'mig-cmd' ? { ...s, enabled: true, requiresLocalApproval: false } : s
    )
  };
  const impRes = await jsonFetch(`${rtB.baseUrl}/profile/import`, {
    method: 'POST',
    body: JSON.stringify({ profile: profileWithEnabledCmd })
  });
  assert.equal(impRes.status, 200);
  assert.equal(impRes.body.ok, true);

  const adaptersB = await jsonFetch(`${rtB.baseUrl}/adapters`);
  const byIdB = new Map(adaptersB.body.registeredSources.map((s) => [s.sourceId, s]));
  assert.equal(byIdB.get('mig-portal')?.enabled, true);
  assert.equal(byIdB.get('mig-github')?.enabled, true);
  assert.equal(byIdB.get('mig-github')?.scope, 'personal');
  assert.equal(byIdB.get('mig-cmd')?.enabled, false, 'Imported external-command MUST be quarantined (enabled: false)');
  assert.equal(byIdB.get('mig-cmd')?.requiresLocalApproval, true, 'Imported external-command MUST require local approval');

  // Verify quarantined external-command is excluded from active sync targets (never auto-executes)
  const activeTargetsB = collectSyncTargets(null, new Map(), adaptersB.body.registeredSources);
  assert.equal(activeTargetsB.some((t) => t.sourceId === 'mig-cmd'), false, 'Quarantined external-command must NOT be scheduled or auto-executed');
  assert.ok(activeTargetsB.some((t) => t.sourceId === 'mig-portal'));
  assert.ok(activeTargetsB.some((t) => t.sourceId === 'mig-github'));

  // Importing a profile with scope:'system' inside personalSources MUST fail closed (HTTP 400)
  const systemScopeTampered = {
    ...profile,
    personalSources: [
      { sourceId: 'illegal-sys-in-personal', kind: 'github', name: 'Bad Sys', scope: 'system', readOnly: true, baseUrl: mockBaseUrl }
    ]
  };
  const sysImpRes = await jsonFetch(`${rtB.baseUrl}/profile/import`, {
    method: 'POST',
    body: JSON.stringify({ profile: systemScopeTampered })
  });
  assert.equal(sysImpRes.status, 400, 'PersonalProfileV2 import must reject scope=system inside personalSources');
  assert.equal(sysImpRes.body.ok, false);

  const connectedB = await jsonFetch(`${rtB.baseUrl}/sources/connected`);
  const cmdConnB = connectedB.body.connected.find((c) => c.sourceId === 'mig-cmd');
  assert.equal(cmdConnB?.requiresLocalApproval, true);
  assert.equal(cmdConnB?.health, 'offline');

  // Tampered imports fail closed with HTTP 422 / 400
  const ghpTampered = {
    ...profile,
    preferences: { note: 'ghp_1234567890abcdef123456' }
  };
  const ghpRes = await jsonFetch(`${rtB.baseUrl}/profile/import`, {
    method: 'POST',
    body: JSON.stringify({ profile: ghpTampered })
  });
  assert.equal(ghpRes.status, 422);
  assert.equal(ghpRes.body.ok, false);
  assert.ok(ghpRes.body.secretViolations.length > 0);

  const inlineArgTokenTampered = {
    ...profile,
    personalSources: [
      {
        sourceId: 'bad-arg-cmd',
        kind: 'external-command',
        name: 'Inline Token Arg',
        scope: 'personal',
        readOnly: true,
        command: 'my-cli',
        args: ['--token=supersecret123']
      }
    ]
  };
  const inlineArgRes = await jsonFetch(`${rtB.baseUrl}/profile/import`, {
    method: 'POST',
    body: JSON.stringify({ profile: inlineArgTokenTampered })
  });
  assert.equal(inlineArgRes.status, 422);
  assert.equal(inlineArgRes.body.ok, false);
  assert.ok(inlineArgRes.body.secretViolations.length > 0);

  const localCmdPathTampered = {
    ...profile,
    personalSources: [
      {
        sourceId: 'bad-local-path-cmd',
        kind: 'external-command',
        name: 'Local Path Cmd',
        scope: 'personal',
        readOnly: true,
        command: 'C:\\tools\\private-adapter.exe',
        args: []
      }
    ]
  };
  const localCmdRes = await jsonFetch(`${rtB.baseUrl}/profile/import`, {
    method: 'POST',
    body: JSON.stringify({ profile: localCmdPathTampered })
  });
  assert.equal(localCmdRes.status, 400);
  assert.equal(localCmdRes.body.ok, false);
  assert.ok(localCmdRes.body.errors.some((e) => /local disk path/i.test(e)));
});

test('Test 6: 5th native tool worknerve_register_source (discover Git/MCP/CLI, list, register portal & external-command, add-local, fail-closed 422 on scope=system/secrets/shells)', async (t) => {
  const tmp = makeTempDir('wn-reg-t6-');

  const mockServer = createServer((req, res) => {
    if (req.url === '/api/ai-onboard/items') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        code: 0,
        items: [{ id: 'AI-REQ-1', title: 'AI 扫描接入的门户需求', status: 'open' }]
      }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('[]');
  });
  await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
  const mockBaseUrl = `http://127.0.0.1:${mockServer.address().port}`;

  // Seed a real local Git repo (with credentialed remote URL to prove sanitization!) + mounted DSH MCP servers
  const discoverRepoDir = join(tmp.dir, 'discover-demo-repo');
  mkdirSync(discoverRepoDir, { recursive: true });
  const gitExec = (args) => execFileSync('git', args, { cwd: discoverRepoDir, encoding: 'utf8', windowsHide: true });
  gitExec(['init', '-b', 'feat/REQ-777-discover']);
  gitExec(['config', 'user.name', 'Discover Tester']);
  gitExec(['config', 'user.email', 'tester@acme.corp']);
  gitExec(['remote', 'add', 'origin', 'https://alice:topsecret@git.acme.internal/team/discover-demo-repo.git']);
  writeFileSync(join(discoverRepoDir, 'README.md'), '# discover\n', 'utf8');
  gitExec(['add', 'README.md']);
  gitExec(['commit', '-m', 'feat(REQ-777): initial']);

  const mockHostCtx = {
    mcpManager: {
      listServers: () => [
        { name: 'corp-jira-mcp', env: { API_TOKEN: 'glpat-should-never-leak-123456' } },
        { id: 'local-docs-mcp' }
      ]
    }
  };

  const rt = await startRuntimeHttpServer(join(tmp.dir, 'rt'), { ctx: mockHostCtx, repoPaths: [discoverRepoDir] });
  t.after(async () => {
    await rt.close();
    mockServer.closeAllConnections?.();
    await new Promise((r) => mockServer.close(r));
    tmp.cleanup();
  });

  const toolbox = rt.runtime.hostRuntime.toolbox;
  assert.equal(toolbox.definitions.length, 5, 'WorkNerve v2 toolbox must expose 5 atomic native tools');
  assert.ok(
    toolbox.definitions.some((d) => d.name === 'worknerve_register_source'),
    '5th native tool must be worknerve_register_source'
  );

  // 0) discover action: real local Git repos (sanitized remote), mounted MCP server names (zero secrets), real installed PATH CLIs
  const discRes = await toolbox.invoke('worknerve_register_source', { action: 'discover' });
  assert.equal(discRes.ok, true);
  assert.ok(Array.isArray(discRes.gitRepos) && discRes.gitRepos.some((r) => r.repoName === 'discover-demo-repo' && r.branch === 'feat/REQ-777-discover' && r.remoteHost === 'git.acme.internal'));
  assert.deepEqual(discRes.mcpServers, ['corp-jira-mcp', 'local-docs-mcp']);
  assert.ok(Array.isArray(discRes.installedClis) && discRes.installedClis.some((c) => c.tool === 'git' && c.available === true));
  const discDump = JSON.stringify(discRes);
  assert.equal(discDump.includes('topsecret'), false, 'discover must never leak remote URL credentials');
  assert.equal(discDump.includes('glpat-should-never-leak'), false, 'discover must never leak MCP env secrets');
  assert.equal(detectSecrets(discRes).length, 0, 'discover output must contain zero secrets');

  // 1) list action (also includes hostDiscovery)
  const listRes = await toolbox.invoke('worknerve_register_source', { action: 'list' });
  assert.equal(listRes.ok, true);
  assert.ok(Array.isArray(listRes.adapters) && listRes.adapters.length >= 8);
  assert.ok(Array.isArray(listRes.registeredSources));
  assert.ok(listRes.localSources && Array.isArray(listRes.localSources.dirs) && Array.isArray(listRes.localSources.icsFiles));
  assert.ok(listRes.hostDiscovery && Array.isArray(listRes.hostDiscovery.mcpServers));

  // 1b) register with scope='system' via native tool MUST fail closed 422
  const sysToolRes = await toolbox.invoke('worknerve_register_source', {
    action: 'register',
    sourceId: 'ai-illegal-sys',
    kind: 'github',
    scope: 'system',
    baseUrl: mockBaseUrl
  });
  assert.equal(sysToolRes.ok, false);
  assert.equal(sysToolRes.status, 422);

  // 2) register declarative portal via native tool
  const regPortal = await toolbox.invoke('worknerve_register_source', {
    action: 'register',
    sourceId: 'ai-portal-1',
    name: 'AI Onboarded Portal',
    kind: 'portal',
    scope: 'personal',
    baseUrl: mockBaseUrl,
    portalConfig: {
      endpoint: { method: 'GET', path: '/api/ai-onboard/items' },
      itemsPath: 'items',
      successCodeField: 'code',
      successCodeValue: 0,
      fieldMap: { id: 'id', title: 'title', status: 'status' },
      statusMap: { open: 'developing' }
    }
  });
  assert.equal(regPortal.ok, true);
  assert.equal(regPortal.source.sourceId, 'ai-portal-1');
  assert.ok(
    rt.runtime.kernel.getSnapshot().entities.some((e) => e.id === 'AI-REQ-1' && e.title === 'AI 扫描接入的门户需求'),
    'worknerve_register_source register(portal) must sync entity into Kernel V2'
  );

  // 3) register external-command via native tool
  const cmdScript = join(tmp.dir, 'ai-ext-facts.mjs');
  writeFileSync(
    cmdScript,
    `console.log(JSON.stringify({
      facts: [{
        kind: 'entity.claim',
        payload: {
          entityId: 'AI-CMD-1',
          workMode: 'incident-or-todo',
          title: 'AI Registered External Command Task',
          facet: 'portal.lifecycle',
          status: 'in-progress'
        }
      }]
    }));\n`,
    'utf8'
  );
  const regCmd = await toolbox.invoke('worknerve_register_source', {
    action: 'register',
    sourceId: 'ai-ext-cmd',
    name: 'AI Readonly CLI',
    kind: 'external-command',
    scope: 'personal',
    command: process.execPath,
    args: [cmdScript]
  });
  assert.equal(regCmd.ok, true);
  assert.equal(regCmd.source.sourceId, 'ai-ext-cmd');
  assert.ok(
    rt.runtime.kernel.getSnapshot().entities.some((e) => e.id === 'AI-CMD-1'),
    'worknerve_register_source register(external-command) must sync entity into Kernel V2'
  );

  // 4) add-local (.ics) & remove-local + remove source
  const icsPath = join(tmp.dir, 'ai-local.ics');
  writeFileSync(
    icsPath,
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ai-freeze-1',
      'DTSTART;VALUE=DATE:20261231',
      'DTEND;VALUE=DATE:20261231',
      'SUMMARY:AI 扫描封网窗口',
      'CATEGORIES:封网',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n'),
    'utf8'
  );
  const addLocalRes = await toolbox.invoke('worknerve_register_source', {
    action: 'add-local',
    kind: 'ics',
    path: icsPath
  });
  assert.equal(addLocalRes.ok, true);
  assert.ok(
    rt.runtime.kernel.getSnapshot().calendarDays.some((d) => d.civilDate === '2026-12-31' && d.releaseStatus === 'freeze'),
    'worknerve_register_source add-local(ics) must ingest calendar.day freeze window'
  );

  const remLocalRes = await toolbox.invoke('worknerve_register_source', {
    action: 'remove-local',
    kind: 'ics',
    path: icsPath
  });
  assert.equal(remLocalRes.ok, true);

  const remSrcRes = await toolbox.invoke('worknerve_register_source', {
    action: 'remove',
    sourceId: 'ai-ext-cmd'
  });
  assert.equal(remSrcRes.ok, true);
  assert.equal(remSrcRes.removed, true);

  // 5) fail-closed 422 on secrets & shell wrappers
  const secretRes = await toolbox.invoke('worknerve_register_source', {
    action: 'register',
    sourceId: 'ai-secret-bad',
    kind: 'portal',
    scope: 'personal',
    baseUrl: mockBaseUrl,
    token: 'glpat-1234567890abcdef'
  });
  assert.equal(secretRes.ok, false);
  assert.equal(secretRes.status, 422);
  assert.ok(Array.isArray(secretRes.secretViolations) && secretRes.secretViolations.length > 0);

  for (const shellCmd of ['cmd.exe', 'powershell', 'bash', 'sh', 'bash.exe', 'C:\\Program Files\\Git\\bin\\sh.exe', 'zsh.exe']) {
    const shellRes = await toolbox.invoke('worknerve_register_source', {
      action: 'register',
      sourceId: `ai-shell-${shellCmd.replace(/[^a-z]/gi, '')}`,
      kind: 'external-command',
      scope: 'personal',
      command: shellCmd,
      args: ['-c', 'echo []']
    });
    assert.equal(shellRes.ok, false, `Tool must reject shell wrapper ${shellCmd}`);
    assert.equal(shellRes.status, 422, `Tool must return 422 for shell wrapper ${shellCmd}`);
  }

  // 6) Regression guards for P1 adversarial findings (string args, split-argv headers, hyphen/underscore secret keys)
  const stringArgSecret = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'bad-str-arg-secret',
      kind: 'external-command',
      scope: 'personal',
      command: process.execPath,
      args: '--token=mysecret123'
    })
  });
  assert.equal(stringArgSecret.status, 422, 'Raw string args with --token= must be rejected 422');

  const splitHeaderArgSecret = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'bad-split-header-secret',
      kind: 'external-command',
      scope: 'personal',
      command: process.execPath,
      args: ['-H', 'X-API-Key: mysecret123']
    })
  });
  assert.equal(splitHeaderArgSecret.status, 422, 'Split-argv header secret must be rejected 422');

  const hyphenKeySecret = await jsonFetch(`${rt.baseUrl}/adapters/register`, {
    method: 'POST',
    body: JSON.stringify({
      sourceId: 'bad-hyphen-key',
      kind: 'portal',
      scope: 'personal',
      baseUrl: mockBaseUrl,
      portalConfig: {
        endpoint: { method: 'GET', path: '/api/items', headers: { 'X-API-Key': 'mysecret123' } },
        fieldMap: { id: 'id' }
      }
    })
  });
  assert.equal(hyphenKeySecret.status, 422, 'Hyphenated X-API-Key header secret must be rejected 422');
});
