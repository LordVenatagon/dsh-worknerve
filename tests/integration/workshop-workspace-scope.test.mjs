import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { ADAPTER_SDK_VERSION, normalizeWorkshopWorkspacePath } from '../../packages/contracts/src/adapter-sdk.ts';
import { openPersistentAdapterFoundation } from '../../packages/worknerve/src/index.ts';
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
      'Trusted Adapter Workshop workspace must receive all 11 worknerve_workshop_* tools'
    );
    assert.equal(workshopToolKeys.length, 11);
    assert.equal(workshopToolKeys.includes('worknerve_workshop_workflow'), true);
    assert.equal(workshopToolKeys.includes('worknerve_workshop_probe_source'), true);
    assert.equal(workshopToolKeys.includes('worknerve_workshop_request_probe_credential'), true);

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
