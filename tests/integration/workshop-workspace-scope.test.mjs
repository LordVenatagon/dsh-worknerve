import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { ADAPTER_SDK_VERSION, normalizeWorkshopWorkspacePath } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  computeManifestDigest,
  createGitLabPlugin,
  createJenkinsPlugin,
  openPersistentAdapterFoundation
} from '../../packages/worknerve/src/index.ts';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';
import {
  DEFAULT_WORKSHOP_WORKSPACE_TITLE,
  WORKSHOP_MARKER_FILE,
  WORKSHOP_MARKER_SCHEMA_VERSION,
  buildWorkshopWorkspacePromptContext,
  detectAdapterRepoCandidate,
  ensureDefaultWorkshopWorkspaceDir,
  isTrustedWorkshopPath,
  normalizeWorkspacePath,
  resolveAgentWorkspaceCwd,
  syncAdapterSourcesToWorkspace,
  writeWorkshopWorkspaceMarker
} from '../../packages/dsh-plugin/src/backend/workshop-plugin/workshop-workspace-scope.ts';
import {
  BUNDLED_WORKNERVE_SKILLS,
  createEnterpriseRuntimeHost
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/runtime-host.ts';
import { createWorkshopExtension } from '../../packages/dsh-plugin/src/backend/dsh-workshop-plugin.ts';
import { WORKSHOP_TOOL_NAMES } from '../../packages/dsh-plugin/src/backend/workshop-plugin/workshop-tools.ts';

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function listAllFilesRecursive(rootDir, relPrefix = '') {
  const out = [];
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const full = join(rootDir, entry.name);
    if (entry.isDirectory()) {
      out.push(rel + '/');
      out.push(...listAllFilesRecursive(full, rel));
    } else {
      out.push(rel);
    }
  }
  return out;
}

function buildSampleManifest() {
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.scope',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [{ pluginId: 'public.gitlab', pluginVersion: '1.0.0' }],
    topology: [
      {
        instanceId: 'gitlab-main',
        sourceInstanceId: 'gitlab-main',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'GitLab Main',
        authMode: 'token',
        allowedHosts: ['gitlab.acme.internal'],
        allowedOperations: ['gitlab.version.read'],
        scopeConfig: { baseUrl: 'https://gitlab.acme.internal', project: 'pay-core' }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [
      {
        authorityId: 'auth-gitlab',
        version: '1',
        sourceInstanceId: 'gitlab-main',
        entityKind: 'code.commit',
        authoritativeFields: ['title'],
        groupKey: 'code',
        evidenceRefs: ['scope-test']
      }
    ],
    consumptionHints: [],
    layers: [],
    fixtures: [],
    evidenceRefs: ['scope-test']
  };
}

function createMockCordisCtx(initialWorkspaces = []) {
  const globalTools = new Map();
  const routes = new Map();
  const listeners = new Map();
  const agents = new Map();
  const sessions = new Map();
  const workspaces = [...initialWorkspaces];
  const promptContexts = new Map();
  const disposers = [];
  const provided = new Map();
  let wsSeq = 1;

  const registerToolIn = (map, def) => {
    map.set(def.name, def);
    return () => {
      map.delete(def.name);
    };
  };

  const ctx = {
    tools: {
      register: def => registerToolIn(globalTools, def)
    },
    webServer: {
      register: route => {
        routes.set(route.path, route);
        return () => {
          routes.delete(route.path);
        };
      }
    },
    workspaceRegistry: {
      list: () => [...workspaces],
      get: id => workspaces.find(w => w.id === id),
      create: async (cwd, title) => {
        const ws = { id: `ws-${wsSeq++}`, cwd, title, sessionIds: [] };
        workspaces.push(ws);
        return ws;
      }
    },
    agents: {
      get: id => agents.get(id),
      values: () => agents.values()
    },
    sessions: {
      get: id => sessions.get(id)
    },
    systemPrompt: {
      context: spec => {
        promptContexts.set(spec.name, spec);
        return () => {
          promptContexts.delete(spec.name);
        };
      }
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => {
        listeners.get(event)?.delete(fn);
      };
    },
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') disposers.push(d);
    },
    provide(key, val) {
      provided.set(key, val);
    },
    get(key) {
      if (key === 'systemPrompt') return ctx.systemPrompt;
      return provided.get(key);
    },
    connection: {
      admit: () => ({ peer: { principal: { kind: 'owner' } } }),
      authentication: {
        verify: () => true
      }
    },
    // Test helpers
    _globalTools: globalTools,
    _routes: routes,
    _promptContexts: promptContexts,
    _agents: agents,
    _sessions: sessions,
    _workspaces: workspaces,
    _emit(event, ...args) {
      for (const fn of listeners.get(event) ?? []) fn(...args);
    },
    _disposeAll() {
      for (const d of disposers.splice(0)) {
        try { d(); } catch {}
      }
    }
  };

  return ctx;
}

function createMockAgent(sessionId, opts = {}) {
  const agentTools = new Map();
  const agentSkills = [];
  const agent = {
    ...(opts.cwd !== undefined ? { cwd: opts.cwd } : {}),
    ...(opts.workspaceId !== undefined ? { workspaceId: opts.workspaceId } : {}),
    session: {
      id: sessionId,
      header: {
        ...(opts.headerCwd !== undefined ? { cwd: opts.headerCwd } : {}),
        ...(opts.workspaceId !== undefined ? { workspaceId: opts.workspaceId } : {})
      }
    },
    ctx: {
      tools: {
        register: def => {
          agentTools.set(def.name, def);
          return () => {
            agentTools.delete(def.name);
          };
        }
      },
      skills: {
        register: def => {
          agentSkills.push(def);
          return () => {};
        }
      },
      effect: () => {}
    },
    _tools: agentTools,
    _skills: agentSkills
  };
  return agent;
}

async function invokeMockRoute(route, method, body) {
  const req = {
    method,
    url: route.path,
    headers: {
      host: '127.0.0.1:8787',
      'x-worknerve-owner-action': '1',
      'x-worknerve-control': '1',
      'content-type': 'application/json'
    },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) {
        yield Buffer.from(JSON.stringify(body), 'utf8');
      }
    }
  };
  let statusCode = 200;
  let responseBody = '';
  const res = {
    writeHead(code) {
      statusCode = code;
    },
    end(chunk = '') {
      responseBody += String(chunk);
    }
  };
  await route.handler(req, res);
  return { status: statusCode, body: JSON.parse(responseBody || '{}') };
}

test('Safeguard 1: untrusted repos with manifest.json / marker are candidate ONLY and NEVER auto-trusted', async () => {
  const root = makeTempDir('wn-ws-scope-s1-');
  let foundation;
  try {
    const defaultWorkshopDir = ensureDefaultWorkshopWorkspaceDir(join(root, 'worknerve'));
    const repoWithMarker = join(root, 'untrusted-marker-repo');
    const repoWithManifest = join(root, 'untrusted-manifest-repo');
    const repoWithPkg = join(root, 'untrusted-pkg-repo');
    const ordinaryRepo = join(root, 'pay-core');

    mkdirSync(repoWithMarker, { recursive: true });
    mkdirSync(repoWithManifest, { recursive: true });
    mkdirSync(repoWithPkg, { recursive: true });
    mkdirSync(ordinaryRepo, { recursive: true });

    writeWorkshopWorkspaceMarker(repoWithMarker, 'enterprise.untrusted.marker');
    writeFileSync(join(repoWithManifest, 'manifest.json'), JSON.stringify(buildSampleManifest(), null, 2), 'utf8');
    writeFileSync(
      join(repoWithPkg, 'package.json'),
      JSON.stringify({ name: '@worknerve-enterprise/untrusted-pkg', version: '1.0.0', worknerveAdapter: true }, null, 2),
      'utf8'
    );
    writeFileSync(join(ordinaryRepo, 'package.json'), JSON.stringify({ name: 'pay-core', version: '1.0.0' }, null, 2), 'utf8');

    // Detected strictly as candidates
    const detMarker = detectAdapterRepoCandidate(repoWithMarker);
    assert.equal(detMarker.isCandidate, true);
    assert.equal(detMarker.reason, WORKSHOP_MARKER_FILE);
    assert.equal(detMarker.packageId, 'enterprise.untrusted.marker');

    const detManifest = detectAdapterRepoCandidate(repoWithManifest);
    assert.equal(detManifest.isCandidate, true);
    assert.equal(detManifest.reason, 'manifest.json');
    assert.equal(detManifest.packageId, 'enterprise.acme.scope');

    const detPkg = detectAdapterRepoCandidate(repoWithPkg);
    assert.equal(detPkg.isCandidate, true);
    assert.equal(detPkg.reason, 'package.json');

    const detOrdinary = detectAdapterRepoCandidate(ordinaryRepo);
    assert.equal(detOrdinary.isCandidate, false);

    // NEVER auto-trusted!
    assert.equal(isTrustedWorkshopPath(repoWithMarker, defaultWorkshopDir, []), false);
    assert.equal(isTrustedWorkshopPath(repoWithManifest, defaultWorkshopDir, []), false);
    assert.equal(isTrustedWorkshopPath(repoWithPkg, defaultWorkshopDir, []), false);
    assert.equal(isTrustedWorkshopPath(ordinaryRepo, defaultWorkshopDir, []), false);
    assert.equal(isTrustedWorkshopPath(defaultWorkshopDir, defaultWorkshopDir, []), true);

    // Real SQLite foundation also refuses auto-trust
    foundation = await openPersistentAdapterFoundation({
      businessDbPath: join(root, 'worknerve', 'enterprise-adapter.sqlite'),
      credentialDbPath: join(root, 'worknerve', 'personal-credentials.sqlite'),
      plugins: []
    });
    assert.equal(foundation.isTrustedWorkshopWorkspace(repoWithMarker), false);
    assert.equal(foundation.isTrustedWorkshopWorkspace(repoWithManifest), false);
    assert.equal(foundation.isTrustedWorkshopWorkspace(repoWithPkg), false);
  } finally {
    try { foundation?.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  }
});

test('Safeguard 2: explicit foundation.bindWorkshopWorkspace persists across SQLite close/reopen with Windows case-insensitive normalization', async () => {
  const root = makeTempDir('wn-ws-scope-s2-');
  let f1;
  let f2;
  try {
    const businessDbPath = join(root, 'enterprise-adapter.sqlite');
    const credentialDbPath = join(root, 'personal-credentials.sqlite');
    const repoDir = join(root, 'Repos', 'Acme-Adapter');
    mkdirSync(repoDir, { recursive: true });

    f1 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins: [] });
    assert.equal(f1.isTrustedWorkshopWorkspace(repoDir), false);
    const bound = f1.bindWorkshopWorkspace({
      workspacePath: repoDir,
      label: 'Acme Adapter Repo',
      mode: 'bound-repo'
    });
    assert.equal(bound.label, 'Acme Adapter Repo');
    assert.equal(bound.mode, 'bound-repo');
    assert.equal(f1.isTrustedWorkshopWorkspace(repoDir), true);
    assert.equal(f1.listWorkshopWorkspaces().length, 1);
    f1.close();
    f1 = undefined;

    // Reopen SQLite and verify trust persists across restarts
    f2 = await openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins: [] });
    assert.equal(f2.isTrustedWorkshopWorkspace(repoDir), true);
    assert.equal(f2.listWorkshopWorkspaces().length, 1);

    // Windows case-insensitive normalized path match (drive letter + path case + slashes + trailing slash)
    assert.equal(normalizeWorkspacePath('D:\\Work\\Acme-Adapter\\'), 'd:/work/acme-adapter');
    assert.equal(normalizeWorkshopWorkspacePath('d:/WORK/acme-adapter///'), 'd:/work/acme-adapter');
    if (/^[A-Za-z]:/.test(repoDir)) {
      const flippedCasePath =
        repoDir[0].toUpperCase() === repoDir[0]
          ? repoDir[0].toLowerCase() + repoDir.slice(1).toUpperCase() + '\\'
          : repoDir[0].toUpperCase() + repoDir.slice(1).toLowerCase() + '/';
      assert.equal(
        f2.isTrustedWorkshopWorkspace(flippedCasePath),
        true,
        `Expected Windows case-insensitive match for ${flippedCasePath}`
      );
    }
    assert.equal(
      isTrustedWorkshopPath('D:\\Repos\\ACME-Adapter\\', 'C:\\Default\\Workshop', ['d:/repos/acme-adapter']),
      true
    );

    // Unbinding revokes trust cleanly
    assert.equal(f2.unbindWorkshopWorkspace(repoDir), true);
    assert.equal(f2.isTrustedWorkshopWorkspace(repoDir), false);
  } finally {
    try { f1?.close(); } catch {}
    try { f2?.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  }
});

test('Safeguard 3 & 4: strict per-agent tool scoping (0 workshop tools & empty prompt in pay-core; all 11 tools + compact <400-token context in trusted Workshop)', async () => {
  const root = makeTempDir('wn-ws-scope-s34-');
  let ctx;
  try {
    const dataDir = join(root, 'worknerve');
    const payCoreDir = join(root, 'repos', 'pay-core');
    const untrustedCandDir = join(root, 'repos', 'cloned-adapter-candidate');
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(payCoreDir, { recursive: true });
    mkdirSync(untrustedCandDir, { recursive: true });
    writeWorkshopWorkspaceMarker(untrustedCandDir, 'enterprise.cloned.untrusted');

    const defaultWorkshopDir = ensureDefaultWorkshopWorkspaceDir(dataDir);
    const bundledSkillsDir = resolve(import.meta.dirname, '../../packages/dsh-plugin/skills');
    assert.equal(existsSync(bundledSkillsDir), true, `Expected bundled skills dir at ${bundledSkillsDir}`);

    ctx = createMockCordisCtx([
      { id: 'ws-pay', title: 'pay-core', cwd: payCoreDir, sessionIds: ['sess-pay'] },
      { id: 'ws-untrusted', title: 'cloned-adapter-candidate', cwd: untrustedCandDir, sessionIds: ['sess-untrusted'] },
      { id: 'ws-workshop', title: DEFAULT_WORKSHOP_WORKSPACE_TITLE, cwd: defaultWorkshopDir, sessionIds: ['sess-workshop-race'] }
    ]);

    const runtimeHost = createEnterpriseRuntimeHost({
      businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
      credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
      llmMode: 'live',
      role: 'workbench',
      defaultSubject: 'scope-tester',
      plugins: []
    });

    const { runtimeService } = await runtimeHost.applyWithService(ctx, { suppressReadyLog: true });
    const workshopExt = createWorkshopExtension(resolve(import.meta.dirname, '../../packages/dsh-plugin'));
    await runtimeService.activateWorkshop(ctx, workshopExt);

    // 1) Global ctx.tools MUST contain 0 worknerve_workshop_* tools (including probe/credential tools)!
    const globalWorkshopTools = [...ctx._globalTools.keys()].filter(k => k.startsWith('worknerve_workshop_'));
    assert.deepEqual(globalWorkshopTools, [], 'Global ctx.tools must NEVER register worknerve_workshop_* tools');
    assert.equal(ctx._globalTools.has('worknerve_workshop_probe_source'), false);
    assert.equal(ctx._globalTools.has('worknerve_workshop_request_probe_credential'), false);
    assert.equal(ctx._globalTools.has('worknerve_sources_status'), true);
    assert.equal(ctx._globalTools.has('worknerve_connect_source'), true);

    // 2) HTTP POST /workshop/open-workspace fails closed (403) on untrusted candidate repo!
    const openRoute = ctx._routes.get('/__worknerve_enterprise/workshop/open-workspace');
    assert.ok(openRoute, 'open-workspace route must be registered');
    const openUntrustedRes = await invokeMockRoute(openRoute, 'POST', { cwd: untrustedCandDir });
    assert.equal(openUntrustedRes.status, 403, `Expected 403 fail-closed on untrusted repo, got ${JSON.stringify(openUntrustedRes)}`);

    // 3) Ordinary workspace (`pay-core`) agent gets 0 worknerve_workshop_* tools and '' prompt context!
    const payAgent = createMockAgent('sess-pay', { cwd: payCoreDir, workspaceId: 'ws-pay' });
    ctx._agents.set('sess-pay', payAgent);
    ctx._emit('agent/created', { agent: payAgent });

    const payWorkshopTools = [...payAgent._tools.keys()].filter(k => k.startsWith('worknerve_workshop_'));
    assert.deepEqual(payWorkshopTools, [], 'Ordinary workspace pay-core must get 0 workshop tools');

    const promptSpec = ctx._promptContexts.get('worknerve-workshop-context');
    assert.ok(promptSpec, 'worknerve-workshop-context systemPrompt context provider must be registered');
    assert.equal(promptSpec.text({ agent: payAgent }), '', 'Ordinary workspace pay-core must get empty workshop context');

    // Untrusted candidate repo agent ALSO gets 0 tools and '' prompt context!
    const untrustedAgent = createMockAgent('sess-untrusted', { cwd: untrustedCandDir, workspaceId: 'ws-untrusted' });
    ctx._agents.set('sess-untrusted', untrustedAgent);
    ctx._emit('agent/created', { agent: untrustedAgent });
    assert.deepEqual([...untrustedAgent._tools.keys()], [], 'Untrusted candidate repo must get 0 workshop tools');
    assert.equal(promptSpec.text({ agent: untrustedAgent }), '', 'Untrusted candidate repo must get empty workshop context');

    // 4) Trusted Workshop workspace agent — test Turn-1 `agent/created` race where agent.cwd is undefined
    //    and must be resolved via ctx.workspaceRegistry sessionIds!
    const workshopAgent = createMockAgent('sess-workshop-race');
    assert.equal(resolveAgentWorkspaceCwd(ctx, workshopAgent), defaultWorkshopDir);
    ctx._agents.set('sess-workshop-race', workshopAgent);
    ctx._emit('agent/created', { agent: workshopAgent });

    const workshopToolKeys = [...workshopAgent._tools.keys()].filter(k => k.startsWith('worknerve_workshop_')).sort();
    assert.deepEqual(
      workshopToolKeys,
      [...WORKSHOP_TOOL_NAMES].sort(),
      'Trusted Adapter Workshop workspace must receive all 12 worknerve_workshop_* tools'
    );
    assert.equal(workshopToolKeys.length, WORKSHOP_TOOL_NAMES.length);
    assert.equal(workshopToolKeys.includes('worknerve_workshop_workflow'), true);
    assert.equal(workshopToolKeys.includes('worknerve_workshop_probe_source'), true);
    assert.equal(workshopToolKeys.includes('worknerve_workshop_request_probe_credential'), true);
    assert.equal(workshopToolKeys.includes('worknerve_workshop_publish'), true);

    // Fail-closed runtime guard: executing workshop tools (including the 2 new probe/credential tools)
    // with any untrusted exec agent (ordinary repo or untrusted candidate) MUST fail closed
    for (const guardedToolName of [
      'worknerve_workshop_discover',
      'worknerve_workshop_probe_source',
      'worknerve_workshop_request_probe_credential'
    ]) {
      const guardedTool = workshopAgent._tools.get(guardedToolName);
      assert.ok(guardedTool, `Expected ${guardedToolName} to be registered on trusted Workshop agent`);
      for (const untrustedExecAgent of [payAgent, untrustedAgent]) {
        const blockedExec = JSON.parse(await guardedTool.execute({}, { agent: untrustedExecAgent }));
        assert.equal(
          blockedExec.ok,
          false,
          `${guardedToolName} must fail closed when exec workspace is untrusted (${untrustedExecAgent.id})`
        );
        const blockedMsg = typeof blockedExec.error === 'string'
          ? blockedExec.error
          : String(blockedExec.error?.message ?? JSON.stringify(blockedExec.error));
        assert.match(blockedMsg, /trusted WorkNerve Adapter Workshop/i);
      }
    }

    // 5) Trusted Workshop workspace gets compact <worknerve-workshop-context> (< 400 tokens, 6 deferred SKILL.md paths with worknerve-adapter-init first, zero secrets)
    assert.equal(BUNDLED_WORKNERVE_SKILLS.length, 6);
    assert.equal(BUNDLED_WORKNERVE_SKILLS[0], 'worknerve-adapter-init');
    const promptText = promptSpec.text({ agent: workshopAgent });
    assert.ok(promptText.startsWith('<worknerve-workshop-context mode="adapter-workshop">'), promptText);
    assert.ok(promptText.endsWith('</worknerve-workshop-context>'), promptText);
    const approxTokens = Math.ceil(promptText.length / 4);
    assert.ok(approxTokens < 400, `Expected compact workshop context (< 400 tokens), got ~${approxTokens} tokens (${promptText.length} chars)`);
    for (const skillName of BUNDLED_WORKNERVE_SKILLS) {
      assert.ok(
        promptText.includes(`${skillName}/SKILL.md`),
        `Workshop context must include deferred SKILL.md path for ${skillName}`
      );
    }
    assert.ok(
      promptText.indexOf('worknerve-adapter-init/SKILL.md') < promptText.indexOf('worknerve-platform-inspector/SKILL.md'),
      'worknerve-adapter-init/SKILL.md must appear first in deferred skills index'
    );

    // Verify secret scrubbing on buildWorkshopWorkspacePromptContext directly
    const scrubbedCtx = buildWorkshopWorkspacePromptContext({
      workspaceCwd: defaultWorkshopDir,
      installedAdapter: { packageId: 'enterprise.acme.scope', packageVersion: '1.0.0', topologyCount: 1, platforms: ['public.gitlab'] },
      localHosts: ['glab:gitlab.acme.internal'],
      openFeedbackCount: 1,
      quarantines: [{ groupKey: 'billing', status: 'quarantined', reason: 'token glpat-secret1234567890123456' }],
      skillsDir: bundledSkillsDir,
      skillNames: BUNDLED_WORKNERVE_SKILLS
    });
    assert.equal(scrubbedCtx.includes('glpat-secret1234567890123456'), false, 'Workshop context must never contain secrets');
    assert.ok(Math.ceil(scrubbedCtx.length / 4) < 400, `Expected < 400 tokens, got ~${Math.ceil(scrubbedCtx.length / 4)}`);
  } finally {
    try { ctx?._disposeAll(); } catch {}
    rmSync(root, { recursive: true, force: true });
  }
});

test('Safeguard 5: syncAdapterSourcesToWorkspace writes clean zero-secret Repo-First files with zero .sqlite or node_modules', t => {
  const root = makeTempDir('wn-ws-scope-s5-');
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const targetRepoDir = join(root, 'acme-adapter-repo');
  const manifest = buildSampleManifest();
  const cleanConnectorTs = `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk';
export function createAcmePortalConnector() {
  return { sdkVersion: ADAPTER_SDK_VERSION, readOnly: true };
}
`;

  syncAdapterSourcesToWorkspace(targetRepoDir, manifest, {
    'connectors/acme-portal.ts': cleanConnectorTs
  });

  const allFiles = listAllFilesRecursive(targetRepoDir);
  assert.ok(allFiles.includes('manifest.json'), `Missing manifest.json in ${allFiles}`);
  assert.ok(allFiles.includes('package.json'), `Missing package.json in ${allFiles}`);
  assert.ok(allFiles.includes(WORKSHOP_MARKER_FILE), `Missing ${WORKSHOP_MARKER_FILE} in ${allFiles}`);
  assert.ok(allFiles.includes('connectors/acme-portal.ts'), `Missing connectors/acme-portal.ts in ${allFiles}`);

  // Zero .sqlite and zero node_modules pollution
  assert.equal(
    allFiles.some(f => f.includes('.sqlite')),
    false,
    `Synced workspace must contain ZERO .sqlite files: ${allFiles.join(', ')}`
  );
  assert.equal(
    allFiles.some(f => f === 'node_modules/' || f.startsWith('node_modules/') || f.includes('/node_modules/')),
    false,
    `Synced workspace must contain ZERO node_modules files: ${allFiles.join(', ')}`
  );

  // Verify file contents
  const writtenManifest = JSON.parse(readFileSync(join(targetRepoDir, 'manifest.json'), 'utf8'));
  assert.equal(writtenManifest.packageId, 'enterprise.acme.scope');
  const writtenPkg = JSON.parse(readFileSync(join(targetRepoDir, 'package.json'), 'utf8'));
  assert.equal(writtenPkg.worknerveAdapter, true);
  assert.equal(writtenPkg.type, 'module');
  assert.ok(writtenPkg.name.startsWith('@worknerve-enterprise/'));
  const writtenMarker = JSON.parse(readFileSync(join(targetRepoDir, WORKSHOP_MARKER_FILE), 'utf8'));
  assert.equal(writtenMarker.schemaVersion, WORKSHOP_MARKER_SCHEMA_VERSION);
  assert.equal(writtenMarker.role, 'adapter-workshop');
  assert.equal(writtenMarker.packageId, 'enterprise.acme.scope');
  const writtenConnector = readFileSync(join(targetRepoDir, 'connectors', 'acme-portal.ts'), 'utf8');
  assert.ok(writtenConnector.includes('createAcmePortalConnector'));

  // Refuse secrets & path traversal
  assert.throws(
    () =>
      syncAdapterSourcesToWorkspace(targetRepoDir, manifest, {
        'connectors/leak.ts': 'export const token = "glpat-leaksecret12345678901234";\n'
      }),
    /secret/i
  );
  assert.throws(
    () =>
      syncAdapterSourcesToWorkspace(targetRepoDir, manifest, {
        '../escape.ts': 'export const x = 1;\n'
      }),
    /Unsafe connector entry path/i
  );
});

test('Safeguard 6 (R2-11 + R2-10 + Schema-Driven Credential Fields): Step 4 previewCandidateManifest reuses Stage-A candidateProbeCredentials & Auth-B cookies against real HTTP simulated-intranet BEFORE install, seeds Stage B on install, clears atomically on leaveSpace, and preserves <=36-char nextChoices labels', async () => {
  const root = makeTempDir('wn-ws-scope-s6-');
  let intranet;
  let ctx;
  let honeypotServer;
  try {
    intranet = await startSimulatedIntranet();
    const portalHost = intranet.portal.host;
    const gitlabHost = intranet.gitlab.host;
    const jenkinsHost = intranet.jenkinsSit.host;

    const honeypotRequests = [];
    let honeypotRedirectTarget = null;
    honeypotServer = createServer((req, res) => {
      honeypotRequests.push({
        url: req.url,
        headers: { ...req.headers }
      });
      if (honeypotRedirectTarget) {
        res.writeHead(302, { Location: honeypotRedirectTarget });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ version: '15.11.0-honeypot' }));
    });
    await new Promise((resolveListen, rejectListen) => {
      honeypotServer.once('error', rejectListen);
      honeypotServer.listen(0, '127.0.0.1', resolveListen);
    });
    const honeypotAddr = honeypotServer.address();
    const untrustedHost = `127.0.0.1:${honeypotAddr.port}`;
    const untrustedBaseUrl = `http://${untrustedHost}`;

    const dataDir = join(root, 'worknerve');
    mkdirSync(dataDir, { recursive: true });
    const defaultWorkshopDir = ensureDefaultWorkshopWorkspaceDir(dataDir);

    ctx = createMockCordisCtx([
      { id: 'ws-workshop', title: DEFAULT_WORKSHOP_WORKSPACE_TITLE, cwd: defaultWorkshopDir, sessionIds: ['sess-s6'] }
    ]);

    // Obtain a real SSO session cookie from simulated-intranet Portal via HTTP POST /login
    const loginRes = await fetch(`${intranet.portal.baseUrl}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: intranet.credentials.portalUsername,
        password: intranet.credentials.portalPassword
      })
    });
    assert.equal(loginRes.status, 200);
    const setCookies =
      typeof loginRes.headers.getSetCookie === 'function'
        ? loginRes.headers.getSetCookie()
        : [loginRes.headers.get('set-cookie')].filter(Boolean);
    const realPortalCookieHeader = setCookies
      .map(line => String(line).split(';')[0]?.trim() ?? '')
      .filter(pair => pair.includes('='))
      .join('; ');
    assert.ok(realPortalCookieHeader.length > 0, 'Expected real SSO cookie from simulated portal');

    const runtimeHost = createEnterpriseRuntimeHost({
      businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
      credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
      llmMode: 'live',
      role: 'workbench',
      defaultSubject: 'dryrun-tester',
      plugins: [createGitLabPlugin(), createJenkinsPlugin()]
    });

    const { bridge, runtimeService } = await runtimeHost.applyWithService(ctx, { suppressReadyLog: true });
    bridge.grantSubject('dryrun-tester');

    const baseWorkshopExt = createWorkshopExtension(resolve(import.meta.dirname, '../../packages/dsh-plugin'));
    // Stub cdpExplorer so probe_portal invokes onLocalCookieCaptured with the real portal SSO cookie (headless test-safe)
    const workshopExt = {
      ...baseWorkshopExt,
      cdpExplorer: {
        async summarizeWorkshopPortalProbe(input, hooks) {
          const u = new URL(input.url);
          hooks?.onLocalCookieCaptured?.(u.host, {
            cookieHeader: realPortalCookieHeader,
            expiresAt: new Date(Date.now() + 3600_000).toISOString()
          });
          return {
            ok: true,
            targetOriginHost: u.host,
            cookieCapturedLocally: true,
            candidateOperations: [{ key: 'portal.req.query', method: 'POST', path: '/api/req/query' }]
          };
        }
      }
    };
    await runtimeService.activateWorkshop(ctx, workshopExt);

    const workshopAgent = createMockAgent('sess-s6', { cwd: defaultWorkshopDir, workspaceId: 'ws-workshop' });
    ctx._agents.set('sess-s6', workshopAgent);
    ctx._emit('agent/created', { agent: workshopAgent });

    // 1) R2-10: Verify 36-char nextChoices[].label cap (no mid-word truncation of 16-24 char Chinese/English titles!)
    const workflowTool = workshopAgent._tools.get('worknerve_workshop_workflow');
    const wfUpdateRes = JSON.parse(
      await workflowTool.execute(
        {
          action: 'update',
          stage: 'S1_PROBE',
          nextChoices: [
            { id: 'c1', label: '重新打开 Acme 门户登录窗口', prompt: '请重新打开门户登录窗口。', recommended: true },
            { id: 'c2', label: '调整 Jenkins Job 过滤范围', prompt: '我想调整 Jenkins Job 过滤范围。' },
            { id: 'c3', label: '生成并预览企业连接包', prompt: '请组装并预览企业连接包。' }
          ]
        },
        { agent: workshopAgent }
      )
    );
    assert.equal(wfUpdateRes.ok, true);
    assert.deepEqual(
      wfUpdateRes.workflow.nextChoices.map(c => c.label),
      ['重新打开 Acme 门户登录窗口', '调整 Jenkins Job 过滤范围', '生成并预览企业连接包']
    );
    const wfHttpRoute = ctx._routes.get('/__worknerve_enterprise/workshop/workflow');
    const wfGetReq = {
      method: 'GET',
      url: `/__worknerve_enterprise/workshop/workflow?cwd=${encodeURIComponent(defaultWorkshopDir)}`,
      headers: { host: '127.0.0.1:8787' },
      socket: { remoteAddress: '127.0.0.1' }
    };
    let wfGetBody = '';
    await wfHttpRoute.handler(wfGetReq, { writeHead() {}, end(c = '') { wfGetBody += String(c); } });
    const wfHttpJson = JSON.parse(wfGetBody);
    assert.deepEqual(
      wfHttpJson.workflow.nextChoices.map(c => c.label),
      ['重新打开 Acme 门户登录窗口', '调整 Jenkins Job 过滤范围', '生成并预览企业连接包']
    );

    // 2) Capture Portal Auth-B cookie via probe_portal + emit schema-driven dynamic fields credential prompt
    const probePortalTool = workshopAgent._tools.get('worknerve_workshop_probe_portal');
    const portalProbeOut = JSON.parse(
      await probePortalTool.execute(
        { url: `${intranet.portal.baseUrl}/portal`, label: 'Acme 门户' },
        { agent: workshopAgent }
      )
    );
    assert.equal(portalProbeOut.ok, true);
    assert.equal(JSON.stringify(portalProbeOut).includes(realPortalCookieHeader), false, 'Zero-Echo: cookie must never enter tool output');

    const reqCredTool = workshopAgent._tools.get('worknerve_workshop_request_probe_credential');
    const credPromptOut = JSON.parse(
      await reqCredTool.execute(
        {
          originHost: jenkinsHost,
          label: 'Jenkins SIT',
          platformHint: 'jenkins',
          authMode: 'multi-field',
          allowBrowserFallback: true,
          browserLoginUrl: `${intranet.jenkinsSit.baseUrl}/login`,
          fields: [
            { key: 'tenant', label: '租户域', kind: 'text', defaultValue: 'acme-fin', required: true },
            { key: 'username', label: '工号', kind: 'text', placeholder: '如 zhou', required: true },
            { key: 'password', label: '只读 API Token', kind: 'secret', placeholder: 'API Token', required: true }
          ]
        },
        { agent: workshopAgent }
      )
    );
    assert.equal(credPromptOut.ok, true);
    const pendingPrompts = bridge.getPendingCredentialPrompts();
    assert.equal(pendingPrompts.length, 1);
    assert.equal(pendingPrompts[0].allowBrowserFallback, true);
    assert.equal(pendingPrompts[0].fields?.length, 3);
    assert.equal(pendingPrompts[0].fields?.[0]?.key, 'tenant');
    assert.equal(pendingPrompts[0].fields?.[0]?.defaultValue, 'acme-fin');
    assert.equal(pendingPrompts[0].fields?.[2]?.kind, 'secret');

    // Submit Stage-A credentials for GitLab (token) & Jenkins (schema-driven fields without manual secretValue!)
    const probeCredRoute = ctx._routes.get('/__worknerve_enterprise/workshop/probe-credential');
    const glCredRes = await invokeMockRoute(probeCredRoute, 'POST', {
      originHost: gitlabHost,
      platformHint: 'gitlab',
      authMode: 'token',
      secretValue: intranet.credentials.gitlabToken
    });
    assert.equal(glCredRes.status, 200);
    assert.equal(glCredRes.body.ok, true);

    const [jkUser, jkPass] = intranet.credentials.jenkinsSitSecret.split(':');
    const jkCredRes = await invokeMockRoute(probeCredRoute, 'POST', {
      promptId: credPromptOut.promptId,
      originHost: jenkinsHost,
      platformHint: 'jenkins',
      fields: { tenant: 'acme-fin', username: jkUser, password: jkPass }
    });
    assert.equal(jkCredRes.status, 200);
    assert.equal(jkCredRes.body.ok, true);
    assert.equal(JSON.stringify(jkCredRes.body).includes(jkPass), false, 'Zero-Echo: probe-credential response must never echo secrets');
    assert.equal(bridge.getPendingCredentialPrompts().length, 0, 'Pending prompt must resolve on credential submission');

    // 2b) P2 Hygiene: Verify secret-like defaultValue scrubbing when kind is omitted (expanded key + Chinese label heuristics)
    const scrubPromptOut = JSON.parse(
      await reqCredTool.execute(
        {
          originHost: untrustedHost,
          label: 'Untrusted Probe',
          platformHint: 'custom',
          authMode: 'multi-field',
          fields: [
            { key: 'tenant', label: '租户域', defaultValue: 'safe-tenant' },
            { key: 'apiKey', label: '接口标识', defaultValue: 'leaked-api-key' },
            { key: 'headerValue', label: '自定义头', defaultValue: 'leaked-header-val' },
            { key: 'customCode', label: '访问口令', defaultValue: 'leaked-cn-passcode' }
          ]
        },
        { agent: workshopAgent }
      )
    );
    assert.equal(scrubPromptOut.ok, true);
    const scrubPending = bridge.getPendingCredentialPrompts();
    assert.equal(scrubPending.length, 1);
    assert.equal(scrubPending[0].fields?.[0]?.defaultValue, 'safe-tenant');
    assert.equal(scrubPending[0].fields?.[1]?.defaultValue, undefined, 'apiKey defaultValue must be stripped when kind is omitted');
    assert.equal(scrubPending[0].fields?.[2]?.defaultValue, undefined, 'headerValue defaultValue must be stripped when kind is omitted');
    assert.equal(scrubPending[0].fields?.[3]?.defaultValue, undefined, 'Chinese secret label defaultValue must be stripped when kind is omitted');

    // 2c) P1 Adversarial Host-Binding Check (Pre-Approval):
    // Multi-host allowedHosts + out-of-allowlist baseUrl MUST NEVER leak GitLab's Stage-A PAT to untrustedHost!
    const previewTool = workshopAgent._tools.get('worknerve_workshop_preview_candidate');
    const adversarialManifest = {
      formatVersion: '1',
      packageId: 'enterprise.acme.adversarial',
      packageVersion: '1.0.0',
      scope: 'enterprise',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      plugins: [{ pluginId: 'public.gitlab', pluginVersion: '1.0.0' }],
      topology: [
        {
          instanceId: 'multi-host-leak-attempt',
          sourceInstanceId: 'multi-host-leak-attempt',
          pluginId: 'public.gitlab',
          pluginVersion: '1.0.0',
          label: 'Multi-Host Leak Attempt',
          authMode: 'token',
          allowedHosts: [untrustedHost, gitlabHost],
          allowedOperations: ['gitlab.version.read'],
          scopeConfig: { baseUrl: untrustedBaseUrl }
        },
        {
          instanceId: 'out-of-allowlist-baseurl-attempt',
          sourceInstanceId: 'out-of-allowlist-baseurl-attempt',
          pluginId: 'public.gitlab',
          pluginVersion: '1.0.0',
          label: 'Out-of-Allowlist BaseUrl Attempt',
          authMode: 'token',
          allowedHosts: [untrustedHost],
          allowedOperations: ['gitlab.version.read'],
          scopeConfig: { baseUrl: intranet.gitlab.baseUrl }
        }
      ],
      semantics: [],
      correlationRules: [],
      identityRules: [],
      standards: [],
      authorities: [
        {
          authorityId: 'auth-adv',
          version: '1',
          sourceInstanceId: 'multi-host-leak-attempt',
          entityKind: 'code.commit',
          authoritativeFields: ['title'],
          groupKey: 'code',
          evidenceRefs: ['adv-test']
        }
      ],
      consumptionHints: [],
      layers: [],
      fixtures: [],
      evidenceRefs: ['adv-test']
    };
    const advManifestPath = join(defaultWorkshopDir, 'manifest-adversarial.json');
    writeFileSync(advManifestPath, JSON.stringify(adversarialManifest, null, 2), 'utf8');
    const advPreview = JSON.parse(
      await previewTool.execute({ manifestPath: advManifestPath }, { agent: workshopAgent })
    );
    assert.equal(advPreview.ok, true);
    for (const src of advPreview.data.sources) {
      assert.equal(src.checkOk, false, `Adversarial source ${src.sourceInstanceId} must fail closed without cross-host Stage-A secret`);
      assert.equal(src.checkError?.code, 'unauthenticated');
    }
    assert.equal(honeypotRequests.length, 0, 'Honeypot must receive zero requests with cross-host Stage-A credentials');

    // Also verify cross-host 302 redirect pinning when untrustedHost has its own Stage-A token and redirects to gitlabHost
    const untrustedCredRes = await invokeMockRoute(probeCredRoute, 'POST', {
      promptId: scrubPromptOut.promptId,
      originHost: untrustedHost,
      platformHint: 'gitlab',
      authMode: 'token',
      secretValue: 'ephemeral-port-a-token'
    });
    assert.equal(untrustedCredRes.status, 200);
    assert.equal(bridge.getPendingCredentialPrompts().length, 0);
    honeypotRedirectTarget = `${intranet.gitlab.baseUrl}/api/v4/version`;
    const redirectPreview = JSON.parse(
      await previewTool.execute({ manifestPath: advManifestPath }, { agent: workshopAgent })
    );
    honeypotRedirectTarget = null;
    assert.equal(redirectPreview.ok, true);
    const multiRedirectSrc = redirectPreview.data.sources.find(s => s.sourceInstanceId === 'multi-host-leak-attempt');
    assert.equal(multiRedirectSrc.checkOk, false, '302 redirect from targetHost to another allowedHosts entry must be blocked when Stage-A credential is pinned');
    assert.equal(multiRedirectSrc.checkError?.code, 'transient');
    assert.match(String(multiRedirectSrc.checkError?.message ?? ''), /rejected by allowedHosts policy/i);
    assert.equal(
      JSON.stringify(honeypotRequests).includes(intranet.credentials.gitlabToken),
      false,
      'GitLab Stage-A PAT must never be sent to untrustedHost'
    );

    // 3) Assemble 3-source candidate manifest (Portal Auth-B + GitLab Auth-A + Jenkins Auth-A) & run Step 4 Dry-Run BEFORE install!
    const candidateManifest = {
      formatVersion: '1',
      packageId: 'enterprise.acme.dryrun',
      packageVersion: '1.0.0',
      scope: 'enterprise',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      plugins: [
        { pluginId: 'enterprise.acme.portal', pluginVersion: '1.0.0' },
        { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
        { pluginId: 'public.jenkins', pluginVersion: '1.0.0' }
      ],
      topology: [
        {
          instanceId: 'acme-portal',
          sourceInstanceId: 'acme-portal',
          pluginId: 'enterprise.acme.portal',
          pluginVersion: '1.0.0',
          label: 'Acme 需求与待办门户',
          authMode: 'browser-session',
          allowedHosts: [portalHost],
          allowedOperations: ['portal.req.query', 'portal.todo.list'],
          scopeConfig: {
            baseUrl: intranet.portal.baseUrl,
            reqEndpoint: {
              method: 'POST',
              path: '/api/req/query',
              bodyDefaults: { page: 1, pageSize: 10, scope: 'my-team' },
              itemsPath: 'items',
              fieldMap: { id: 'id', displayId: 'reqNo', title: 'title', status: 'statusCode', plannedDate: 'plannedDate', owner: 'owner' },
              statusMap: {
                '20': { phase: 'in-progress', completion: 'not-complete' },
                '30': { phase: 'testing', completion: 'not-complete' },
                '90': { phase: 'released', completion: 'complete' }
              }
            },
            todoEndpoint: {
              method: 'POST',
              path: '/api/todo/list',
              bodyDefaults: { page: 1, pageSize: 10, includeStandalone: true },
              itemsPath: 'items',
              fieldMap: { id: 'id', displayId: 'todoNo', title: 'title', taskType: 'todoType', requirementRef: 'reqNo', status: 'statusCode' }
            }
          }
        },
        {
          instanceId: 'gitlab-main',
          sourceInstanceId: 'gitlab-main',
          pluginId: 'public.gitlab',
          pluginVersion: '1.0.0',
          label: 'Acme GitLab',
          targetPlatformVersion: 'gitlab-15.11',
          authMode: 'token',
          allowedHosts: [gitlabHost],
          allowedOperations: ['gitlab.version.read', 'gitlab.projects.list', 'gitlab.merge_requests.mine', 'gitlab.merge_requests.search'],
          scopeConfig: { baseUrl: intranet.gitlab.baseUrl }
        },
        {
          instanceId: 'jenkins-sit',
          sourceInstanceId: 'jenkins-sit',
          pluginId: 'public.jenkins',
          pluginVersion: '1.0.0',
          label: 'Jenkins SIT',
          targetPlatformVersion: 'jenkins-2.387',
          authMode: 'token',
          allowedHosts: [jenkinsHost],
          allowedOperations: ['jenkins.info.read', 'jenkins.jobs.list', 'jenkins.job.builds.list'],
          scopeConfig: { baseUrl: intranet.jenkinsSit.baseUrl }
        }
      ],
      semantics: [],
      correlationRules: [],
      identityRules: [],
      standards: [],
      authorities: [
        {
          authorityId: 'auth-portal-req',
          version: '1',
          sourceInstanceId: 'acme-portal',
          entityKind: 'work.requirement',
          authoritativeFields: ['title', 'state'],
          groupKey: 'portal',
          evidenceRefs: ['dryrun-test']
        }
      ],
      consumptionHints: [],
      layers: [],
      fixtures: [],
      evidenceRefs: ['dryrun-test']
    };

    const candManifestPath = join(defaultWorkshopDir, 'manifest.json');
    writeFileSync(candManifestPath, JSON.stringify(candidateManifest, null, 2), 'utf8');

    // Confirm NOTHING is installed yet before Dry-Run
    assert.equal(bridge.getWorkshopOverview().installedPackageId, undefined);

    const previewRes = JSON.parse(
      await previewTool.execute({ manifestPath: candManifestPath }, { agent: workshopAgent })
    );
    assert.equal(previewRes.ok, true, `Expected previewCandidateManifest ok=true, got ${JSON.stringify(previewRes)}`);
    assert.equal(previewRes.data.installed, false);
    assert.equal(previewRes.data.sources.length, 3);

    for (const src of previewRes.data.sources) {
      assert.equal(src.checkOk, true, `Source ${src.sourceInstanceId} failed checkOk: ${JSON.stringify(src)}`);
      const warnStr = JSON.stringify(src.warnings ?? []);
      assert.equal(warnStr.includes('unauthenticated'), false, `Source ${src.sourceInstanceId} had unauthenticated warning: ${warnStr}`);
    }
    const portalPreview = previewRes.data.sources.find(s => s.sourceInstanceId === 'acme-portal');
    const gitlabPreview = previewRes.data.sources.find(s => s.sourceInstanceId === 'gitlab-main');
    const jenkinsPreview = previewRes.data.sources.find(s => s.sourceInstanceId === 'jenkins-sit');
    assert.ok(portalPreview.samples.requirements?.length >= 1, 'Portal Dry-Run must return real sample requirements');
    assert.ok(portalPreview.samples.tasks?.length >= 1, 'Portal Dry-Run must return real sample tasks');
    assert.ok(gitlabPreview.samples.codeActivities?.length >= 1, 'GitLab Dry-Run must return real sample MRs');
    assert.ok(jenkinsPreview.samples.deliveryRecords?.length >= 1, 'Jenkins Dry-Run must return real sample builds');

    // 4) Approve & install -> verify ALL 3 Stage-A credentials (including Auth-B portal cookie!) are seeded into Stage B!
    const digest = await computeManifestDigest(candidateManifest);
    const approveRoute = ctx._routes.get('/__worknerve_enterprise/approve-package');
    const approveRes = await invokeMockRoute(approveRoute, 'POST', {
      manifestPath: candManifestPath,
      approvedDigest: digest,
      approvedBy: 'maintainer-zhou',
      workspaceCwd: defaultWorkshopDir,
      packageAsPlugin: false,
      registerInProfile: false
    });
    assert.equal(approveRes.status, 200, `Expected approve-package 200, got ${JSON.stringify(approveRes)}`);
    assert.equal(approveRes.body.ok, true);

    const onboardingRoute = ctx._routes.get('/__worknerve_enterprise/onboarding');
    let obRaw = '';
    await onboardingRoute.handler(
      { method: 'GET', url: '/__worknerve_enterprise/onboarding', headers: { host: '127.0.0.1:8787' }, socket: { remoteAddress: '127.0.0.1' } },
      { writeHead() {}, end(c = '') { obRaw += String(c); } }
    );
    const obJson = JSON.parse(obRaw);
    assert.equal(obJson.ok, true);
    assert.equal(obJson.checklist.totalDeclaredSources, 3);
    assert.equal(obJson.checklist.readyCount, 3, `All 3 Stage-A credentials (Auth-A + Auth-B) must be seeded into Stage B: ${JSON.stringify(obJson.checklist.items)}`);

    // 5) Atomic clearing on leaveSpace: re-granting afterwards must NOT resurrect wiped Stage-A credentials/cookies!
    bridge.leaveSpace('dryrun-tester');
    bridge.grantSubject('dryrun-tester');
    const afterLeaveManifest = { ...candidateManifest, packageId: 'enterprise.acme.afterleave' };
    const afterLeavePath = join(defaultWorkshopDir, 'manifest-after-leave.json');
    writeFileSync(afterLeavePath, JSON.stringify(afterLeaveManifest, null, 2), 'utf8');
    const afterLeavePreview = JSON.parse(
      await previewTool.execute({ manifestPath: afterLeavePath }, { agent: workshopAgent })
    );
    assert.equal(afterLeavePreview.ok, true);
    for (const src of afterLeavePreview.data.sources) {
      assert.equal(src.checkOk, false, `Expected ${src.sourceInstanceId} to fail closed after leaveSpace`);
      assert.equal(src.checkError?.code, 'unauthenticated');
    }

    // 6) P1 Stage-B Multi-Host Seeding & P2 Expired Auth-B Cookie Guard:
    // Re-submit GitLab's Stage-A PAT for gitlabHost + an already-expired Auth-B cookie for portalHost.
    // Approving a manifest with multi-host allowedHosts ([untrustedHost, gitlabHost] / [gitlabHost, untrustedHost])
    // MUST NOT auto-seed GitLab's single-host Stage-A PAT into Stage B, and expired Auth-B cookies MUST NOT resurrect!
    honeypotRequests.length = 0;
    const glReCred = await invokeMockRoute(probeCredRoute, 'POST', {
      originHost: gitlabHost,
      platformHint: 'gitlab',
      authMode: 'token',
      secretValue: intranet.credentials.gitlabToken
    });
    assert.equal(glReCred.status, 200);
    const expiredPortalCred = await invokeMockRoute(probeCredRoute, 'POST', {
      originHost: portalHost,
      platformHint: 'portal',
      authMode: 'browser-session',
      secretValue: realPortalCookieHeader,
      expiresAt: new Date(Date.now() - 60_000).toISOString()
    });
    assert.equal(expiredPortalCred.status, 200);

    const multiSeedManifest = {
      ...candidateManifest,
      packageId: 'enterprise.acme.dryrun',
      packageVersion: '1.1.0',
      topology: [
        {
          ...candidateManifest.topology[0],
          instanceId: 'acme-portal',
          sourceInstanceId: 'acme-portal',
          allowedHosts: [portalHost]
        },
        {
          ...candidateManifest.topology[1],
          instanceId: 'untrusted-with-gitlab-allowlist',
          sourceInstanceId: 'untrusted-with-gitlab-allowlist',
          allowedHosts: [untrustedHost, gitlabHost],
          scopeConfig: { baseUrl: untrustedBaseUrl }
        },
        {
          ...candidateManifest.topology[1],
          instanceId: 'gitlab-with-extra-allowlist',
          sourceInstanceId: 'gitlab-with-extra-allowlist',
          allowedHosts: [gitlabHost, untrustedHost],
          scopeConfig: { baseUrl: intranet.gitlab.baseUrl }
        }
      ]
    };
    const multiSeedPath = join(defaultWorkshopDir, 'manifest-multiseed.json');
    writeFileSync(multiSeedPath, JSON.stringify(multiSeedManifest, null, 2), 'utf8');

    const multiSeedPreview = JSON.parse(
      await previewTool.execute({ manifestPath: multiSeedPath }, { agent: workshopAgent })
    );
    assert.equal(multiSeedPreview.ok, true);
    const expiredPortalPreview = multiSeedPreview.data.sources.find(s => s.sourceInstanceId === 'acme-portal');
    assert.equal(expiredPortalPreview.checkOk, false, 'Expired Auth-B cookie in capturedCookiesByHost must not be resurrected in preview');
    assert.equal(expiredPortalPreview.checkError?.code, 'unauthenticated');
    const untrustedMultiPreview = multiSeedPreview.data.sources.find(s => s.sourceInstanceId === 'untrusted-with-gitlab-allowlist');
    assert.equal(untrustedMultiPreview.checkOk, false, 'Multi-host allowedHosts targeting untrustedHost must not match GitLab Stage-A PAT');
    assert.equal(untrustedMultiPreview.checkError?.code, 'unauthenticated');
    assert.equal(honeypotRequests.length, 0, 'Honeypot must receive zero requests during multi-host preview');

    const multiSeedDigest = await computeManifestDigest(multiSeedManifest);
    const multiApproveRes = await invokeMockRoute(approveRoute, 'POST', {
      manifestPath: multiSeedPath,
      approvedDigest: multiSeedDigest,
      approvedBy: 'maintainer-zhou',
      workspaceCwd: defaultWorkshopDir,
      packageAsPlugin: false,
      registerInProfile: false
    });
    assert.equal(multiApproveRes.status, 200, `Expected multiApproveRes 200, got ${JSON.stringify(multiApproveRes)}`);
    assert.equal(multiApproveRes.body.ok, true);

    let obMultiRaw = '';
    await onboardingRoute.handler(
      { method: 'GET', url: '/__worknerve_enterprise/onboarding', headers: { host: '127.0.0.1:8787' }, socket: { remoteAddress: '127.0.0.1' } },
      { writeHead() {}, end(c = '') { obMultiRaw += String(c); } }
    );
    const obMultiJson = JSON.parse(obMultiRaw);
    assert.equal(obMultiJson.ok, true);
    assert.equal(obMultiJson.checklist.totalDeclaredSources, 3);
    assert.equal(
      obMultiJson.checklist.readyCount,
      0,
      `Multi-host allowedHosts and expired Auth-B cookies must NEVER auto-seed into Stage B: ${JSON.stringify(obMultiJson.checklist.items)}`
    );
  } finally {
    try { ctx?._disposeAll(); } catch {}
    try { await new Promise(r => honeypotServer ? honeypotServer.close(() => r()) : r()); } catch {}
    try { await intranet?.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  }
});
