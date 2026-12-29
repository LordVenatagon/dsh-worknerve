import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { computeManifestDigest, createUnifiedBusinessContext, openPersistentAdapterFoundation, validateSafeRollback } from '../../packages/worknerve/src/index.ts';
import { createWorkshopExtension } from '../../packages/dsh-plugin/src/backend/dsh-workshop-plugin.ts';
import {
  buildEphemeralGitAuthContext,
  compileLeanCustomModuleSource,
  createEnterpriseAssetLifecycle,
  resolveBoundWorkspaceManifestPath
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/asset-lifecycle.ts';
import {
  enterpriseBasePath,
  registerEnterpriseHttpRoutes
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/enterprise-http-router.ts';
import {
  formatCdpSetCookiesParams,
  inspectLoginFormStructure,
  parseCookieHeaderToCdpCookies
} from '../../packages/dsh-plugin/src/backend/workshop-plugin/cdp-explorer.ts';
import {
  createControlledPublishGate,
  deriveGitLabApiBaseUrl
} from '../../packages/dsh-plugin/src/backend/workshop-plugin/controlled-publish-gate.ts';
import {
  createWorkshopTools,
  workshopProbePortalTool,
  workshopProbeSourceTool
} from '../../packages/dsh-plugin/src/backend/workshop-plugin/workshop-tools.ts';

function makeValidManifest(version = '1.0.0', extra = {}) {
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.wave3',
    packageVersion: version,
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: '1.0.0-draft',
    plugins: [
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'gitlab-1',
        sourceInstanceId: 'gitlab-main',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'Acme GitLab',
        authMode: 'token',
        allowedHosts: ['rd.corp'],
        allowedOperations: ['gitlab.version.read', 'gitlab.merge_requests.list'],
        scopeConfig: { baseUrl: 'https://rd.corp/gitlab' }
      }
    ],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['wave3-test'],
    ...extra
  };
}

function withTempDir(prefix, fn) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    });
}

test('R2-14 (a): Zero-Secret publish gate blocks repo containing leaked token/PAT or .env fail-closed', async () => {
  await withTempDir('wn-pub-secret-', async (repoDir) => {
    writeFileSync(join(repoDir, 'manifest.json'), JSON.stringify(makeValidManifest('1.0.0'), null, 2), 'utf8');
    writeFileSync(join(repoDir, 'README.md'), 'Demo token glpat-abc1234567890xyz leaked!\n', 'utf8');

    const gate = createControlledPublishGate();
    const res = await gate.proposePublish({
      subject: 'alice',
      authGeneration: 1,
      repoDir,
      remoteUrl: 'https://git.corp.internal/platform/worknerve-adapter',
      projectPath: 'platform/worknerve-adapter',
      mode: 'branch-and-mr',
      branchName: 'feat/adapter-v1',
      targetBranch: 'main',
      version: '1.0.0'
    });

    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'secret-detected');
    assert.equal(res.error.file, 'README.md');
    assert.equal(gate.getProposalCount(), 0);

    // Replace README with clean content, then add forbidden .env file -> still blocked fail-closed!
    writeFileSync(join(repoDir, 'README.md'), '# Clean Adapter Repo\n', 'utf8');
    writeFileSync(join(repoDir, '.env'), 'FOO=bar\n', 'utf8');
    const envRes = await gate.proposePublish({
      subject: 'alice',
      authGeneration: 1,
      repoDir,
      remoteUrl: 'https://git.corp.internal/platform/worknerve-adapter',
      projectPath: 'platform/worknerve-adapter',
      mode: 'create-and-push',
      branchName: 'main',
      targetBranch: 'main',
      version: '1.0.0'
    });
    assert.equal(envRes.ok, false);
    assert.equal(envRes.error.code, 'secret-detected');
    assert.equal(envRes.error.file, '.env');
  });
});

test('R2-14 (b): Clean repo emits ProposalEnvelope (publish-gate), confirms once, and blocks replay/expired/cross-generation/spoofed owner', async () => {
  await withTempDir('wn-pub-clean-', async (repoDir) => {
    writeFileSync(join(repoDir, 'manifest.json'), JSON.stringify(makeValidManifest('1.2.0'), null, 2), 'utf8');
    writeFileSync(join(repoDir, 'README.md'), '# Acme Adapter\nZero secrets here.\n', 'utf8');

    let fakeNow = 1_700_000_000_000;
    const gate = createControlledPublishGate({ ttlMs: 5 * 60 * 1000, nowMs: () => fakeNow });

    const proposed = await gate.proposePublish({
      subject: 'alice',
      authGeneration: 3,
      repoDir,
      remoteUrl: 'https://git.corp.internal/platform/acme-adapter',
      projectPath: 'platform/acme-adapter',
      mode: 'branch-and-mr',
      branchName: 'chore/adapter-1.2.0',
      targetBranch: 'main',
      version: '1.2.0'
    });
    assert.equal(proposed.ok, true);
    assert.equal(proposed.proposal.kind, 'publish-gate');
    assert.equal(proposed.proposal.subject, 'alice');
    assert.equal(proposed.proposal.authGeneration, 3);
    assert.equal(proposed.proposal.payload.zeroSecretVerified, true);
    assert.equal(proposed.proposal.payload.isDirectMainPush, false);
    assert.ok(proposed.proposal.payload.manifestDigest.startsWith('sha256:'));
    assert.ok(proposed.proposal.payloadHash.startsWith('sha256:'));
    assert.deepEqual([...proposed.proposal.payload.files], ['README.md', 'manifest.json']);

    let execCount = 0;
    const mockGitExecutor = async (req) => {
      execCount += 1;
      return {
        ok: true,
        remoteUrl: req.remoteUrl,
        pullUrl: `${req.remoteUrl}.git`,
        version: req.version,
        mrUrl: `${req.remoteUrl}/-/merge_requests/42`
      };
    };

    // Cross-generation confirm rejected
    const wrongGen = await gate.confirmPublish({
      proposalId: proposed.proposal.proposalId,
      subject: 'alice',
      authGeneration: 4,
      confirmedByHuman: 'owner:alice',
      gitExecutor: mockGitExecutor
    });
    assert.equal(wrongGen.ok, false);
    assert.equal(wrongGen.error.code, 'forbidden');

    // Spoofed/agent approver rejected
    const spoofed = await gate.confirmPublish({
      proposalId: proposed.proposal.proposalId,
      subject: 'alice',
      authGeneration: 3,
      confirmedByHuman: 'workshop-agent',
      gitExecutor: mockGitExecutor
    });
    assert.equal(spoofed.ok, false);
    assert.equal(spoofed.error.code, 'forbidden');

    // Arbitrary free-text approver rejected
    const freeText = await gate.confirmPublish({
      proposalId: proposed.proposal.proposalId,
      subject: 'alice',
      authGeneration: 3,
      confirmedByHuman: 'someone-else',
      gitExecutor: mockGitExecutor
    });
    assert.equal(freeText.ok, false);
    assert.equal(freeText.error.code, 'forbidden');
    assert.equal(execCount, 0);

    // Legitimate authenticated owner confirm succeeds once
    const confirmed = await gate.confirmPublish({
      proposalId: proposed.proposal.proposalId,
      subject: 'alice',
      authGeneration: 3,
      confirmedByHuman: 'owner:alice',
      gitExecutor: mockGitExecutor
    });
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.pullUrl, 'https://git.corp.internal/platform/acme-adapter.git');
    assert.equal(confirmed.mrUrl, 'https://git.corp.internal/platform/acme-adapter/-/merge_requests/42');
    assert.equal(execCount, 1);

    // Replay confirm rejected
    const replay = await gate.confirmPublish({
      proposalId: proposed.proposal.proposalId,
      subject: 'alice',
      authGeneration: 3,
      confirmedByHuman: 'owner:alice',
      gitExecutor: mockGitExecutor
    });
    assert.equal(replay.ok, false);
    assert.equal(replay.error.code, 'replay-rejected');
    assert.equal(execCount, 1);

    // Expired TTL confirm rejected
    const proposed2 = await gate.proposePublish({
      subject: 'alice',
      authGeneration: 3,
      repoDir,
      remoteUrl: 'https://git.corp.internal/platform/acme-adapter',
      projectPath: 'platform/acme-adapter',
      mode: 'create-and-push',
      branchName: 'main',
      targetBranch: 'main',
      version: '1.2.1'
    });
    assert.equal(proposed2.ok, true);
    assert.equal(proposed2.proposal.payload.isDirectMainPush, true);
    fakeNow += 5 * 60 * 1000 + 1;
    const expired = await gate.confirmPublish({
      proposalId: proposed2.proposal.proposalId,
      subject: 'alice',
      authGeneration: 3,
      confirmedByHuman: 'owner:alice',
      gitExecutor: mockGitExecutor
    });
    assert.equal(expired.ok, false);
    assert.equal(expired.error.code, 'expired');
  });
});

test('R2-12 (c): inspectLoginFormStructure classifies plain form + CSRF, OTP, QR vs CAPTCHA/WebAuthn (requiresVisibleBrowser)', () => {
  const plainForm = inspectLoginFormStructure(`
    <form method="post" action="/login">
      <input type="hidden" name="_csrf_token" value="" />
      <input type="text" name="username" placeholder="工号" />
      <input type="password" name="password" />
      <button type="submit">登录</button>
    </form>
  `);
  assert.equal(plainForm.kind, 'password-form');
  assert.equal(plainForm.recommendedChannel, 'dock-form');
  assert.equal(plainForm.requiresVisibleBrowser, false);
  assert.deepEqual([...plainForm.csrfFieldNames], ['_csrf_token']);
  assert.equal(plainForm.suggestedFields.length, 2);

  const otpOnly = inspectLoginFormStructure(`
    <form>
      <input type="text" name="sms_code" autocomplete="one-time-code" placeholder="短信验证码" />
    </form>
  `);
  assert.equal(otpOnly.kind, 'otp');
  assert.equal(otpOnly.recommendedChannel, 'dock-otp');
  assert.equal(otpOnly.requiresVisibleBrowser, false);

  const qrLogin = inspectLoginFormStructure(`
    <div class="qr-code-box"><canvas id="wechat-qr"></canvas><p>扫码登录</p></div>
  `);
  assert.equal(qrLogin.kind, 'qr');
  assert.equal(qrLogin.recommendedChannel, 'dock-qr');
  assert.equal(qrLogin.requiresVisibleBrowser, false);

  const captchaForm = inspectLoginFormStructure(`
    <form>
      <input type="text" name="username" />
      <input type="password" name="password" />
      <div class="g-recaptcha" data-sitekey="abc"></div>
    </form>
  `);
  assert.equal(captchaForm.kind, 'captcha');
  assert.equal(captchaForm.hasCaptcha, true);
  assert.equal(captchaForm.requiresVisibleBrowser, true);
  assert.equal(captchaForm.recommendedChannel, 'visible-browser');

  const webauthnPage = inspectLoginFormStructure(`
    <script>navigator.credentials.get({ publicKey: {} });</script>
    <button>Sign in with Passkey</button>
  `);
  assert.equal(webauthnPage.kind, 'webauthn');
  assert.equal(webauthnPage.requiresVisibleBrowser, true);
  assert.equal(webauthnPage.recommendedChannel, 'visible-browser');
});

test('T1-01 (d): CDP cookie injection helper formats Network.setCookies cleanly & workshop-tools wires cached cookies into headless probePortal', async () => {
  const parsed = parseCookieHeaderToCdpCookies('JSESSIONID=abc123; XSRF-TOKEN=tok456', 'https://portal.corp.internal:8443/app');
  assert.equal(parsed.length, 2);
  const formatted = formatCdpSetCookiesParams(parsed, 'https://portal.corp.internal:8443/app');
  assert.equal(formatted.cookies.length, 2);
  assert.deepEqual(formatted.cookies[0], {
    name: 'JSESSIONID',
    value: 'abc123',
    domain: 'portal.corp.internal',
    path: '/',
    secure: true,
    httpOnly: false
  });

  // Verify workshop-tools injects cached host cookies into headless probePortal calls
  const seenProbeInputs = [];
  const tools = createWorkshopTools({
    getPlugins: () => [],
    getBundledSkillNames: () => [],
    getActiveSubject: () => 'alice',
    getActiveGrant: () => undefined,
    getInstalledAdapterDetails: () => null,
    getInstalledEnterprisePackage: () => undefined,
    artifactOutputDir: tmpdir(),
    getLocalCookieForHost: (host) => host.toLowerCase() === 'portal.corp.internal'
      ? { cookieHeader: 'sso_sid=live-session-99', expiresAt: new Date(Date.now() + 3600_000).toISOString() }
      : undefined,
    runBrowserProbe: async (input) => {
      seenProbeInputs.push(input);
      return { ok: true, targetOriginHost: 'portal.corp.internal', candidateOperations: [] };
    },
    previewCandidateManifest: async () => ({ ok: false, error: { code: 'unsupported' } }),
    layerOps: {
      upsertPersonalLayer: () => ({ ok: false, error: { code: 'unsupported' } }),
      deletePersonalLayer: () => ({ ok: false, error: { code: 'unsupported' } }),
      projectSubjectLayers: () => ({ ok: false, error: { code: 'unsupported' } }),
      previewEnterpriseLayer: () => undefined
    }
  });

  const probePortal = tools.find(t => t.name === workshopProbePortalTool);
  assert.ok(probePortal);
  await probePortal.execute({ url: 'https://portal.corp.internal/workspace' });
  assert.equal(seenProbeInputs.length, 1);
  assert.equal(seenProbeInputs[0].cookies?.length, 1);
  assert.equal(seenProbeInputs[0].cookies[0].name, 'sso_sid');
  assert.equal(seenProbeInputs[0].cookies[0].value, 'live-session-99');
  assert.equal(seenProbeInputs[0].cookies[0].domain, 'portal.corp.internal');
});

test('R2-13 / T1-02 / T1-03: Zero-Cred OSS onboarding, Jenkins 401 never misclassified as GitLab, subpath safety, and CA diagnostics', async () => {
  const seenUrls = [];
  const tools = createWorkshopTools({
    getPlugins: () => [],
    getBundledSkillNames: () => [],
    getActiveSubject: () => 'alice',
    getActiveGrant: () => undefined,
    getInstalledAdapterDetails: () => null,
    getInstalledEnterprisePackage: () => undefined,
    artifactOutputDir: tmpdir(),
    fetchCandidateSourceGet: async ({ url }) => {
      seenUrls.push(url);
      if (url.startsWith('https://rd.corp/jenkins')) {
        return {
          ok: false,
          status: 401,
          contentType: 'text/html',
          bodyText: 'Authentication required',
          finalUrl: url,
          headers: { 'x-jenkins': '2.452.1', 'www-authenticate': 'Basic realm="Jenkins"' },
          usedCredential: false,
          hasStoredCredential: false
        };
      }
      if (url.startsWith('https://rd.corp/gitlab')) {
        return {
          ok: false,
          status: 401,
          contentType: 'application/json',
          bodyText: '{"message":"401 Unauthorized"}',
          finalUrl: url,
          headers: { 'x-gitlab-meta': '{"correlation_id":"abc"}' },
          usedCredential: false,
          hasStoredCredential: false
        };
      }
      if (url.startsWith('https://mystery.corp/app')) {
        return {
          ok: false,
          status: 401,
          contentType: 'text/html',
          bodyText: 'Unauthorized',
          finalUrl: url,
          headers: {},
          usedCredential: false,
          hasStoredCredential: false
        };
      }
      return {
        ok: false,
        status: 0,
        contentType: '',
        bodyText: '',
        finalUrl: url,
        headers: {},
        usedCredential: false,
        hasStoredCredential: false,
        error: 'SELF_SIGNED_CERT_IN_CHAIN: self-signed certificate in certificate chain'
      };
    },
    previewCandidateManifest: async () => ({ ok: false, error: { code: 'unsupported' } }),
    layerOps: {
      upsertPersonalLayer: () => ({ ok: false, error: { code: 'unsupported' } }),
      deletePersonalLayer: () => ({ ok: false, error: { code: 'unsupported' } }),
      projectSubjectLayers: () => ({ ok: false, error: { code: 'unsupported' } }),
      previewEnterpriseLayer: () => undefined
    }
  });

  const probeSource = tools.find(t => t.name === workshopProbeSourceTool);
  assert.ok(probeSource);

  // 1) Jenkins on 401 with X-Jenkins + WWW-Authenticate: Basic -> identified as Jenkins, zero-cred Stage A ready!
  const jenkinsOut = JSON.parse(await probeSource.execute({ url: 'https://rd.corp/jenkins' }));
  assert.equal(jenkinsOut.ok, true);
  assert.equal(jenkinsOut.detectedPlatform, 'jenkins');
  assert.equal(jenkinsOut.knownOss, true);
  assert.equal(jenkinsOut.skipStageACredential, true);
  assert.equal(jenkinsOut.originKey, 'https://rd.corp/jenkins');

  // 2) GitLab under subpath -> distinct originKey from /jenkins, zero-cred Stage A ready!
  const gitlabOut = JSON.parse(await probeSource.execute({ url: 'https://rd.corp/gitlab' }));
  assert.equal(gitlabOut.ok, true);
  assert.equal(gitlabOut.detectedPlatform, 'gitlab');
  assert.equal(gitlabOut.skipStageACredential, true);
  assert.equal(gitlabOut.originKey, 'https://rd.corp/gitlab');
  assert.notEqual(gitlabOut.originKey, jenkinsOut.originKey);

  // 3) Bare 401 on unknown portal -> NEVER guesses GitLab!
  const unknownOut = JSON.parse(await probeSource.execute({ url: 'https://mystery.corp/app' }));
  assert.equal(unknownOut.ok, false);
  assert.equal(unknownOut.authRequired, true);
  assert.notEqual(unknownOut.detectedPlatform, 'gitlab');
  assert.equal(unknownOut.detectedPlatform, 'custom-portal');

  // 4) Self-signed CA error -> structured Chinese CA diagnostics!
  const tlsOut = JSON.parse(await probeSource.execute({ url: 'https://intranet-ca.corp/api' }));
  assert.equal(tlsOut.ok, false);
  assert.equal(tlsOut.unreachable, true);
  assert.equal(tlsOut.networkDiagnostics.kind, 'self-signed-ca');
  assert.match(tlsOut.networkDiagnostics.guidance, /NODE_EXTRA_CA_CERTS/);
});

test('B-02 (e): buildEphemeralGitAuthContext uses ephemeral askpass/extraHeader without embedding credentials in URLs', () => {
  // Rejects embedded credentials in URL fail-closed
  assert.throws(() => buildEphemeralGitAuthContext('https://alice:secret123@git.corp.internal/org/repo.git'));

  // Token auth uses ephemeral GIT_ASKPASS script reading env var only (never on disk or URL)
  const askCtx = buildEphemeralGitAuthContext('https://git.corp.internal/org/repo.git', { token: 'glpat-ephemeral999' });
  try {
    assert.equal(askCtx.usesAskpass, true);
    assert.equal(askCtx.usesExtraHeader, false);
    assert.equal(askCtx.sanitizedRemoteUrl, 'https://git.corp.internal/org/repo.git');
    assert.ok(askCtx.env.GIT_ASKPASS && existsSync(askCtx.env.GIT_ASKPASS));
    const scriptContent = readFileSync(askCtx.env.GIT_ASKPASS, 'utf8');
    assert.ok(!scriptContent.includes('glpat-ephemeral999'), 'Secret token must never be written into askpass script on disk');
    assert.equal(askCtx.env.WN_GIT_ASKPASS_PASS, 'glpat-ephemeral999');
  } finally {
    const scriptPath = askCtx.env.GIT_ASKPASS;
    askCtx.cleanup();
    assert.equal(existsSync(scriptPath), false, 'Ephemeral askpass script must be deleted in cleanup()');
  }

  // Explicit header auth uses GIT_CONFIG_* env vars (zero argv / zero .git/config leak)
  const hdrCtx = buildEphemeralGitAuthContext('https://git.corp.internal/org/repo.git', {
    headerName: 'PRIVATE-TOKEN',
    headerValue: 'glpat-header777'
  });
  assert.equal(hdrCtx.usesExtraHeader, true);
  assert.equal(hdrCtx.usesAskpass, false);
  assert.equal(hdrCtx.env.GIT_CONFIG_COUNT, '1');
  assert.equal(hdrCtx.env.GIT_CONFIG_KEY_0, 'http.extraHeader');
  assert.equal(hdrCtx.env.GIT_CONFIG_VALUE_0, 'PRIVATE-TOKEN: glpat-header777');
  assert.equal(hdrCtx.gitArgsPrefix.length, 0);
  hdrCtx.cleanup();
});

test('T1-06 / T1-07 / T1-08: Bound workspace single source of truth, lean .ts strip + profile.yml, and clean disk rollback sync', async () => {
  await withTempDir('wn-lifecycle-w3-', async (rootDir) => {
    const dataDir = join(rootDir, 'data');
    const adaptersDir = join(rootDir, 'adapters');
    const artifactsDir = join(rootDir, 'workshop-artifacts');
    const boundRepoDir = join(rootDir, 'bound-repo');
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(adaptersDir, { recursive: true });
    mkdirSync(artifactsDir, { recursive: true });
    mkdirSync(boundRepoDir, { recursive: true });

    // T1-06: Bound workspace manifest takes precedence over stale workshop-artifacts copy
    const stalePath = join(artifactsDir, 'acme', 'manifest.json');
    mkdirSync(dirname(stalePath), { recursive: true });
    writeFileSync(stalePath, JSON.stringify(makeValidManifest('1.0.0')), 'utf8');
    const boundManifestPath = join(boundRepoDir, 'manifest.json');
    writeFileSync(boundManifestPath, JSON.stringify(makeValidManifest('1.0.1')), 'utf8');

    const resolvedPath = resolveBoundWorkspaceManifestPath(
      stalePath,
      [boundRepoDir],
      artifactsDir,
      { existsSync, readFileSync },
      { join, dirname }
    );
    assert.equal(resolvedPath, boundManifestPath);

    // T1-07: Lean non-workshop `.ts` connector compilation using built-in stripTypeScriptTypes
    const tsSource = [
      `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk';`,
      `export function createCustomPlugin(): { manifest: { pluginId: string; pluginVersion: string; protocolVersion: string; sdkVersion: string; readOnly: true; supportedAuthModes: readonly string[]; capabilities: readonly unknown[]; operations: readonly unknown[]; mapperVersion: string }; connector: { check: () => Promise<unknown>; readPage: () => Promise<unknown> }; mapper: { map: () => Record<string, unknown> } } {`,
      `  const version: string = ADAPTER_SDK_VERSION;`,
      `  return {`,
      `    manifest: {`,
      `      pluginId: 'enterprise.acme.tsmod',`,
      `      pluginVersion: '1.0.0',`,
      `      protocolVersion: '1.0.0-rc.2',`,
      `      sdkVersion: version,`,
      `      readOnly: true,`,
      `      supportedAuthModes: ['public'],`,
      `      capabilities: [{ key: 'requirements.read', streamKey: 'req', dependsOn: [], modes: ['baseline'], cursorContractVersion: '1', operationKeys: ['acme.req.list'] }],`,
      `      operations: [{ key: 'acme.req.list', method: 'GET', readOnly: true }],`,
      `      mapperVersion: '1'`,
      `    },`,
      `    connector: {`,
      `      async check() { return { ok: true, value: { status: 'ok' } }; },`,
      `      async readPage() { return { ok: true, value: { observations: [], coverage: 'complete' } }; }`,
      `    },`,
      `    mapper: { map() { return {}; } }`,
      `  };`,
      `}`
    ].join('\n');
    const tsSha = `sha256:${createHash('sha256').update(tsSource, 'utf8').digest('hex')}`;
    const customModSpec = {
      moduleId: 'mod-ts-1',
      pluginId: 'enterprise.acme.tsmod',
      entry: 'connectors/tsmod.ts',
      exportName: 'createCustomPlugin',
      sha256: tsSha,
      language: 'ts',
      groupKey: 'custom-ts'
    };
    const compiled = compileLeanCustomModuleSource(customModSpec, tsSource);
    assert.equal(compiled.relMjs, 'connectors/tsmod.mjs');
    assert.ok(!compiled.compiledCode.includes(': string'), 'TypeScript annotations must be stripped');

    // T1-07 + T1-08: Install v1 with TS custom module (Workshop inactive -> lean path), then v2, then rollback -> disk syncs to v1!
    const foundation = await openPersistentAdapterFoundation({
      businessDbPath: join(dataDir, 'business.sqlite'),
      credentialDbPath: join(dataDir, 'credentials.sqlite'),
      plugins: []
    });
    foundation.grant('alice');
    const businessContext = createUnifiedBusinessContext(foundation);
    const lifecycle = createEnterpriseAssetLifecycle({
      foundation,
      businessContext,
      basePlugins: [],
      compiledEndpoints: {},
      liveEndpoints: {},
      topologyBySource: new Map(),
      bindingsByInstance: new Map(),
      adaptersRootDir: adaptersDir,
      artifactOutputDir: artifactsDir,
      browserProfilesRootDir: join(rootDir, 'profiles'),
      dataRootDir: dataDir,
      fsOps: { existsSync, lstatSync: (p) => { throw new Error(`unexpected ${p}`); }, readdirSync: () => [], readFileSync },
      pathOps: { join, dirname, resolve: (...parts) => join(...parts) },
      nowIso: () => '2026-12-29T12:00:00.000Z',
      getDefaultSubject: () => 'alice',
      getActiveGrant: (s) => foundation.getGrant(s),
      getWorkshopExtension: () => undefined, // Lean non-workshop member!
      createScopedAbortController: () => ({ controller: new AbortController(), release: () => {} }),
      readCachedCookie: () => undefined,
      invalidateReachability: () => {},
      ensureAutoBackgroundSync: () => {},
      notifyDataChanged: () => {},
      checkRollback: validateSafeRollback
    });

    const manifestV1 = makeValidManifest('1.0.0', {
      plugins: [
        { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
        { pluginId: 'enterprise.acme.tsmod', pluginVersion: '1.0.0' }
      ],
      customModules: [customModSpec]
    });
    const digestV1 = await computeManifestDigest(manifestV1);
    const installV1 = await lifecycle.approveAndPackageAdapter({
      manifest: manifestV1,
      approvedDigest: digestV1,
      approvedBy: 'owner:alice',
      customModulesSource: { 'connectors/tsmod.ts': tsSource },
      packageAsPlugin: true,
      registerInProfile: false
    });
    assert.equal(installV1.ok, true);
    const pkgDiskDir = join(adaptersDir, 'acme-wave3');
    assert.equal(existsSync(join(pkgDiskDir, 'connectors', 'tsmod.mjs')), true, 'Lean install must emit connectors/*.mjs');
    assert.equal(existsSync(join(pkgDiskDir, 'profile.yml')), true, 'Lean install must emit profile.yml');
    assert.equal(JSON.parse(readFileSync(join(pkgDiskDir, 'approval.json'), 'utf8')).approvedDigest, digestV1);

    // Install v2
    const manifestV2 = makeValidManifest('2.0.0');
    const digestV2 = await computeManifestDigest(manifestV2);
    const installV2 = await lifecycle.approveAndPackageAdapter({
      manifest: manifestV2,
      approvedDigest: digestV2,
      approvedBy: 'owner:alice',
      packageAsPlugin: true,
      registerInProfile: false
    });
    assert.equal(installV2.ok, true);
    assert.equal(JSON.parse(readFileSync(join(pkgDiskDir, 'approval.json'), 'utf8')).approvedDigest, digestV2);

    // Rollback to v1 -> both SQLite AND disk approval.json / manifest.json MUST match digestV1!
    const rb = await lifecycle.performSafeRollback({ targetDigest: digestV1, markCurrentBad: true, subject: 'alice' });
    assert.equal(rb.ok, true);
    assert.equal(rb.restoredDigest, digestV1);
    assert.equal(rb.diskSynced, true);
    assert.equal(foundation.assets.getEnterprisePackage()?.digest, digestV1);
    assert.equal(JSON.parse(readFileSync(join(pkgDiskDir, 'approval.json'), 'utf8')).approvedDigest, digestV1);
    assert.equal(JSON.parse(readFileSync(join(pkgDiskDir, 'manifest.json'), 'utf8')).packageVersion, '1.0.0');
    assert.equal(existsSync(join(pkgDiskDir, 'connectors', 'tsmod.mjs')), true, 'Rollback must restore v1 connectors/*.mjs');

    lifecycle.dispose();
    foundation.close();
  });
});

test('R2-14 HTTP Router: /publish/propose & /publish/confirm enforce owner identity binding and reject spoofed approvers', async () => {
  await withTempDir('wn-pub-http-', async (repoDir) => {
    writeFileSync(join(repoDir, 'manifest.json'), JSON.stringify(makeValidManifest('1.0.0'), null, 2), 'utf8');

    const routes = new Map();
    const mockCtx = {
      connection: { admit: () => ({ peer: { principal: { kind: 'owner', id: 'alice' } } }) },
      effect: (fn) => { fn(); },
      webServer: {
        register: (route) => {
          routes.set(route.path, route.handler);
          return () => routes.delete(route.path);
        }
      }
    };

    const gate = createControlledPublishGate({
      defaultGitExecutor: async (req) => ({
        ok: true,
        remoteUrl: req.remoteUrl,
        pullUrl: `${req.remoteUrl}.git`,
        version: req.version
      })
    });

    const probeCredCalls = [];
    registerEnterpriseHttpRoutes(mockCtx, {
      foundation: { listInstalledPackages: () => [], listAssetHistory: () => [], assets: { getEnterprisePackage: () => undefined } },
      businessContext: { listQuarantines: () => [], listFeedbackRecords: () => [] },
      lifecycle: {
        buildAdapterDetailsPayload: () => null,
        hasValidRollbackTarget: () => false,
        collectAvailableGroupKeys: () => [],
        discoverCandidateManifests: async () => [],
        getInstalledPluginName: () => undefined,
        latestValidationReportByDigest: new Map(),
        customModulesSourceByDigest: new Map()
      },
      syncRunner: { buildSourceSyncStatesPayload: () => ({}), snapshotSyncSchedule: () => ({ intervalSec: 0, runCount: 0, inFlight: false, expiredAuthSources: [] }) },
      topologyBySource: new Map(),
      artifactOutputDir: repoDir,
      fsOps: { existsSync, lstatSync: () => ({ isFile: () => true, isSymbolicLink: () => false, size: 10 }), readdirSync: () => [], readFileSync },
      pathOps: { join, dirname, resolve: (...p) => join(...p) },
      getDefaultSubject: () => 'alice',
      setDefaultSubject: () => {},
      addKnownSubject: () => {},
      listAvailableSubjects: () => ['alice'],
      getActiveGrant: () => ({ subject: 'alice', accessEpoch: 'ep-1', generation: 'gen-7', generationNumber: 7 }),
      isWorkshopActive: () => true,
      getActiveToolNames: () => [],
      getSkillsInfo: () => ({ verified: true, skills: [], errors: [] }),
      getBaseTemplate: () => null,
      buildStatusPayload: () => ({ ok: true }),
      buildOnboardingPayload: () => ({ ok: false, error: { code: 'not-found' } }),
      readAuthorizedAssets: () => ({ ok: false, error: { code: 'not-found' } }),
      readAuthorizedGraph: () => ({ ok: false, error: { code: 'not-found' } }),
      readAuthorizedLayers: () => ({ ok: false, error: { code: 'not-found' } }),
      listHostArtifacts: () => [],
      recordSeenReceipt: () => ({ ok: true }),
      checkTopologyReachability: async () => ({}),
      handleOperatorCommand: async () => ({ ok: true }),
      leaveSpaceAsync: async () => {},
      applyStagedSetupCandidate: async () => ({ ok: true }),
      listWorkshopWorkspacesPayload: () => ({ ok: true, workshopPluginActive: true, defaultWorkspaceDir: repoDir, boundWorkspaces: [], candidates: [] }),
      openWorkshopWorkspace: async () => ({ ok: true, workspaceId: 'w1', title: 'w1', cwd: repoDir, created: false }),
      bindWorkshopWorkspace: async () => ({ ok: true, workspace: { workspacePath: repoDir, label: 'w1', mode: 'bound-repo', boundAt: '' } }),
      getCapabilitiesWorkshopWorkflow: () => null,
      getWorkshopWorkflowPayload: () => ({ ok: true, status: 'ok', trusted: false, workflow: null }),
      mutateWorkshopWorkflowPayload: () => ({ ok: true, payload: { ok: true, status: 'ok', trusted: false, workflow: null } }),
      listPersonalLayersForSubject: () => ({ ok: true, layers: [] }),
      previewPersonalLayerForSubject: () => ({ ok: false, error: { code: 'unsupported' } }),
      savePersonalLayerForSubject: () => ({ ok: false, error: { code: 'unsupported' } }),
      deletePersonalLayerForSubject: () => ({ ok: false, error: { code: 'unsupported' } }),
      buildViewerIdentityPayload: () => ({ matched: false, confirmed: false, candidates: [] }),
      setViewerIdentityForSubject: () => ({ ok: true, viewerIdentity: { matched: false, confirmed: false, candidates: [] } }),
      recoverNetworkForSubject: async () => ({ ok: true, reachability: {}, recoveredSourceIds: [] }),
      submitEverydayFeedbackReport: () => ({ ok: true, feedbackId: 'fb1', copyableSummary: '' }),
      resetLocalDataForSubject: async () => ({ ok: true, reset: true, clearedCredentials: 0, clearedEntities: 0, clearedLayers: 0, clearedBrowserProfile: false }),
      storeCandidateProbeCredential: (_subj, input) => {
        probeCredCalls.push(input);
        return { ok: true, originHost: input.originHost, authMode: input.authMode ?? 'token', configured: true };
      },
      snapshotMetrics: () => ({}),
      pendingCredentialPrompts: new Map(),
      pendingApprovalRequests: new Map(),
      resolvePendingCredentialPrompt: () => false,
      publishGate: gate,
      bridgeListeners: new Set(),
      notifyBridge: () => {},
      logError: () => {}
    });

    const invokePost = async (path, body) => {
      const handler = routes.get(path);
      assert.ok(handler, `Missing route ${path}`);
      const payload = Buffer.from(JSON.stringify(body), 'utf8');
      const req = {
        method: 'POST',
        url: path,
        headers: {
          host: '127.0.0.1:8787',
          origin: 'http://127.0.0.1:8787',
          'x-worknerve-owner-action': '1',
          'content-type': 'application/json'
        },
        async *[Symbol.asyncIterator]() { yield payload; }
      };
      let status = 0;
      let raw = '';
      const res = {
        destroyed: false,
        writeHead(s) { status = s; },
        end(chunk = '') { raw += String(chunk); }
      };
      await handler(req, res);
      return { status, json: JSON.parse(raw) };
    };

    // 1) Propose publish over HTTP
    const prop = await invokePost(`${enterpriseBasePath}/publish/propose`, {
      repoDir,
      remoteUrl: 'https://git.corp.internal/platform/acme-adapter',
      projectPath: 'platform/acme-adapter',
      mode: 'create-and-push',
      branchName: 'main',
      targetBranch: 'main',
      version: '1.0.0'
    });
    assert.equal(prop.status, 200);
    assert.equal(prop.json.ok, true);
    assert.equal(prop.json.proposal.kind, 'publish-gate');

    // 2) Spoofed agent approverName in body rejected with 403
    const spoofed = await invokePost(`${enterpriseBasePath}/publish/confirm`, {
      proposalId: prop.json.proposal.proposalId,
      approverName: 'workshop-agent'
    });
    assert.equal(spoofed.status, 403);

    // 3) Free-text approverName is ignored — bound strictly to authenticated owner:alice!
    const confirmed = await invokePost(`${enterpriseBasePath}/publish/confirm`, {
      proposalId: prop.json.proposal.proposalId,
      approverName: 'fake-free-text-user'
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.json.ok, true);
    assert.equal(confirmed.json.confirmedBy, 'owner:alice');
    assert.equal(confirmed.json.pullUrl, 'https://git.corp.internal/platform/acme-adapter.git');

    // 4) In-place Dock form / otp / qr probe-credential submissions accepted cleanly
    const otpRes = await invokePost(`${enterpriseBasePath}/workshop/probe-credential`, {
      originHost: 'portal.corp.internal',
      authMode: 'otp',
      otpCode: '654321'
    });
    assert.equal(otpRes.status, 200);
    assert.equal(otpRes.json.authMode, 'otp');
    assert.equal(probeCredCalls.at(-1).fields.otpCode, '654321');

    const formRes = await invokePost(`${enterpriseBasePath}/workshop/probe-credential`, {
      originHost: 'portal.corp.internal',
      authMode: 'form',
      username: 'alice',
      password: 'demo-value-123'
    });
    assert.equal(formRes.status, 200);
    assert.equal(formRes.json.authMode, 'username-password');
  });
});

test('Wave 3 Gate Audit Regressions: P0 #1 cancel/payloadHash, P1 #3 extension wiring, P1 #4 /owner/credential otp, P1 #5 ASKPASS delayed expansion, P2 TOCTOU + subpath MR', async () => {
  // P1 #3: WorkshopExtension attaches live publishGate instance
  const ext = createWorkshopExtension();
  assert.equal(typeof ext.publishGate.proposePublish, 'function');
  assert.equal(typeof ext.publishGate.confirmPublish, 'function');
  assert.equal(typeof ext.publishGate.cancelPublish, 'function');

  // P2 #1b: GitLab MR API URL preserves reverse-proxy subpath prefix
  assert.equal(
    deriveGitLabApiBaseUrl('https://rd.corp/gitlab/platform/acme-adapter.git', 'platform/acme-adapter'),
    'https://rd.corp/gitlab/api/v4'
  );
  assert.equal(
    deriveGitLabApiBaseUrl('https://git.corp.internal/platform/acme-adapter', 'platform/acme-adapter'),
    'https://git.corp.internal/api/v4'
  );

  // P1 #5: Windows ASKPASS uses setlocal EnableDelayedExpansion + echo(!...!) and safely outputs metacharacters
  const trickySecret = 'p&w|1<2>3)4%5!ok';
  const askCtx = buildEphemeralGitAuthContext('https://rd.corp/gitlab/team/adapter.git', { token: trickySecret });
  try {
    const scriptContent = readFileSync(askCtx.env.GIT_ASKPASS, 'utf8');
    if (process.platform === 'win32') {
      assert.match(scriptContent, /setlocal EnableDelayedExpansion/);
      assert.match(scriptContent, /echo\(!WN_GIT_ASKPASS_PASS!/);
      const out = execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', askCtx.env.GIT_ASKPASS, 'Password for https://rd.corp:'], {
        env: askCtx.env,
        encoding: 'utf8',
        windowsHide: true
      }).replace(/\r?\n$/, '');
      assert.equal(out, trickySecret, 'ASKPASS must emit metacharacter password verbatim without shell execution');
    }
  } finally {
    askCtx.cleanup();
  }

  await withTempDir('wn-gate-reg-', async (repoDir) => {
    writeFileSync(join(repoDir, 'manifest.json'), JSON.stringify(makeValidManifest('1.0.0'), null, 2), 'utf8');

    let gitExecCount = 0;
    const gate = createControlledPublishGate({
      defaultGitExecutor: async (req) => {
        gitExecCount += 1;
        return { ok: true, remoteUrl: req.remoteUrl, pullUrl: `${req.remoteUrl}.git`, version: req.version };
      }
    });

    const routes = new Map();
    const opCalls = [];
    const mockCtx = {
      connection: { admit: () => ({ peer: { principal: { kind: 'owner', id: 'alice' } } }) },
      effect: (fn) => { fn(); },
      webServer: { register: (route) => { routes.set(route.path, route.handler); return () => routes.delete(route.path); } }
    };

    registerEnterpriseHttpRoutes(mockCtx, {
      foundation: { listInstalledPackages: () => [], listAssetHistory: () => [], assets: { getEnterprisePackage: () => undefined } },
      businessContext: { listQuarantines: () => [], listFeedbackRecords: () => [] },
      lifecycle: {
        buildAdapterDetailsPayload: () => null,
        hasValidRollbackTarget: () => false,
        collectAvailableGroupKeys: () => [],
        discoverCandidateManifests: async () => [],
        getInstalledPluginName: () => undefined,
        latestValidationReportByDigest: new Map(),
        customModulesSourceByDigest: new Map()
      },
      syncRunner: {
        clearSourceSyncBackoff: () => {},
        ensureAutoBackgroundSync: () => {},
        triggerQuietBackgroundSync: () => {},
        buildSourceSyncStatesPayload: () => ({}),
        snapshotSyncSchedule: () => ({ intervalSec: 0, runCount: 0, inFlight: false, expiredAuthSources: [] })
      },
      topologyBySource: new Map(),
      artifactOutputDir: repoDir,
      fsOps: { existsSync, lstatSync: () => ({ isFile: () => true, isSymbolicLink: () => false, size: 10 }), readdirSync: () => [], readFileSync },
      pathOps: { join, dirname, resolve: (...p) => join(...p) },
      getDefaultSubject: () => 'alice',
      setDefaultSubject: () => {},
      addKnownSubject: () => {},
      listAvailableSubjects: () => ['alice'],
      getActiveGrant: () => ({ subject: 'alice', accessEpoch: 'ep-1', generation: 'gen-9', generationNumber: 9 }),
      isWorkshopActive: () => true,
      getActiveToolNames: () => [],
      getSkillsInfo: () => ({ verified: true, skills: [], errors: [] }),
      getBaseTemplate: () => null,
      buildStatusPayload: () => ({ ok: true }),
      buildOnboardingPayload: () => ({ ok: false, error: { code: 'not-found' } }),
      readAuthorizedAssets: () => ({ ok: false, error: { code: 'not-found' } }),
      readAuthorizedGraph: () => ({ ok: false, error: { code: 'not-found' } }),
      readAuthorizedLayers: () => ({ ok: false, error: { code: 'not-found' } }),
      listHostArtifacts: () => [],
      recordSeenReceipt: () => ({ ok: true }),
      checkTopologyReachability: async () => ({}),
      handleOperatorCommand: async (cmd, payload) => { opCalls.push({ cmd, payload }); return { ok: true, cmd }; },
      leaveSpaceAsync: async () => {},
      applyStagedSetupCandidate: async () => ({ ok: true }),
      listWorkshopWorkspacesPayload: () => ({ ok: true, workshopPluginActive: true, defaultWorkspaceDir: repoDir, boundWorkspaces: [], candidates: [] }),
      openWorkshopWorkspace: async () => ({ ok: true, workspaceId: 'w1', title: 'w1', cwd: repoDir, created: false }),
      bindWorkshopWorkspace: async () => ({ ok: true, workspace: { workspacePath: repoDir, label: 'w1', mode: 'bound-repo', boundAt: '' } }),
      getCapabilitiesWorkshopWorkflow: () => null,
      getWorkshopWorkflowPayload: () => ({ ok: true, status: 'ok', trusted: false, workflow: null }),
      mutateWorkshopWorkflowPayload: () => ({ ok: true, payload: { ok: true, status: 'ok', trusted: false, workflow: null } }),
      listPersonalLayersForSubject: () => ({ ok: true, layers: [] }),
      previewPersonalLayerForSubject: () => ({ ok: false, error: { code: 'unsupported' } }),
      savePersonalLayerForSubject: () => ({ ok: false, error: { code: 'unsupported' } }),
      deletePersonalLayerForSubject: () => ({ ok: false, error: { code: 'unsupported' } }),
      buildViewerIdentityPayload: () => ({ matched: false, confirmed: false, candidates: [] }),
      setViewerIdentityForSubject: () => ({ ok: true, viewerIdentity: { matched: false, confirmed: false, candidates: [] } }),
      recoverNetworkForSubject: async () => ({ ok: true, reachability: {}, recoveredSourceIds: [] }),
      submitEverydayFeedbackReport: () => ({ ok: true, feedbackId: 'fb1', copyableSummary: '' }),
      resetLocalDataForSubject: async () => ({ ok: true, reset: true, clearedCredentials: 0, clearedEntities: 0, clearedLayers: 0, clearedBrowserProfile: false }),
      storeCandidateProbeCredential: () => ({ ok: true, originHost: 'x', authMode: 'token', configured: true }),
      snapshotMetrics: () => ({}),
      pendingCredentialPrompts: new Map(),
      pendingApprovalRequests: new Map(),
      resolvePendingCredentialPrompt: () => false,
      getPublishGate: () => gate,
      bridgeListeners: new Set(),
      notifyBridge: () => {},
      logError: () => {}
    });

    const invokePost = async (path, body) => {
      const handler = routes.get(path);
      assert.ok(handler, `Missing route ${path}`);
      const payload = Buffer.from(JSON.stringify(body), 'utf8');
      const req = {
        method: 'POST',
        url: path,
        headers: {
          host: '127.0.0.1:8787',
          origin: 'http://127.0.0.1:8787',
          'x-worknerve-owner-action': '1',
          'content-type': 'application/json'
        },
        async *[Symbol.asyncIterator]() { yield payload; }
      };
      let status = 0;
      let raw = '';
      await handler(req, { destroyed: false, writeHead(s) { status = s; }, end(c = '') { raw += String(c); } });
      return { status, json: JSON.parse(raw) };
    };

    // P0 #1a: approved: false cancels & invalidates with ZERO git execution
    const p1 = await invokePost(`${enterpriseBasePath}/publish/propose`, {
      repoDir,
      remoteUrl: 'https://rd.corp/gitlab/platform/acme-adapter',
      projectPath: 'platform/acme-adapter',
      mode: 'branch-and-mr',
      branchName: 'feat/cancel-test',
      targetBranch: 'main',
      version: '1.0.0'
    });
    assert.equal(p1.status, 200);
    const cancelled = await invokePost(`${enterpriseBasePath}/publish/confirm`, {
      proposalId: p1.json.proposal.proposalId,
      approved: false,
      payloadHash: p1.json.proposal.payloadHash
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.cancelled, true);
    assert.equal(gitExecCount, 0, 'Cancelling publish gate MUST execute 0 Git operations');

    // Subsequent confirm after cancel fails with 404
    const afterCancel = await invokePost(`${enterpriseBasePath}/publish/confirm`, {
      proposalId: p1.json.proposal.proposalId,
      approved: true,
      payloadHash: p1.json.proposal.payloadHash
    });
    assert.equal(afterCancel.status, 404);
    assert.equal(gitExecCount, 0);

    // P0 #1b: payloadHash mismatch on confirm fails with 409 and 0 Git calls
    const p2 = await invokePost(`${enterpriseBasePath}/publish/propose`, {
      repoDir,
      remoteUrl: 'https://rd.corp/gitlab/platform/acme-adapter',
      projectPath: 'platform/acme-adapter',
      mode: 'branch-and-mr',
      branchName: 'feat/hash-test',
      targetBranch: 'main',
      version: '1.0.0'
    });
    assert.equal(p2.status, 200);
    const badHash = await invokePost(`${enterpriseBasePath}/publish/confirm`, {
      proposalId: p2.json.proposal.proposalId,
      approved: true,
      payloadHash: 'sha256:' + 'f'.repeat(64)
    });
    assert.equal(badHash.status, 409);
    assert.equal(badHash.json.error.code, 'integrity-error');
    assert.equal(gitExecCount, 0);

    // P1 #4: /owner/credential accepts Stage B OTP, form, and qr cleanly
    const otpOwner = await invokePost(`${enterpriseBasePath}/owner/credential`, {
      sourceInstanceId: 'portal-main',
      mode: 'otp',
      otp: '987654'
    });
    assert.equal(otpOwner.status, 200);
    assert.equal(opCalls.at(-1).cmd, 'set-token');
    assert.equal(opCalls.at(-1).payload.secret, '987654');

    // P2 #1a: TOCTOU modification between proposePublish and default confirmPublish is blocked
    const realDefaultGate = createControlledPublishGate();
    const p3 = await realDefaultGate.proposePublish({
      subject: 'alice',
      authGeneration: 9,
      repoDir,
      remoteUrl: 'https://rd.corp/gitlab/platform/acme-adapter',
      projectPath: 'platform/acme-adapter',
      mode: 'branch-and-mr',
      branchName: 'feat/toctou',
      targetBranch: 'main',
      version: '1.0.0'
    });
    assert.equal(p3.ok, true);
    // Tamper with manifest.json after proposal!
    writeFileSync(join(repoDir, 'manifest.json'), JSON.stringify(makeValidManifest('9.9.9'), null, 2), 'utf8');
    const toctouRes = await realDefaultGate.confirmPublish({
      proposalId: p3.proposal.proposalId,
      subject: 'alice',
      authGeneration: 9,
      confirmedByHuman: 'owner:alice',
      payloadHash: p3.proposal.payloadHash
    });
    assert.equal(toctouRes.ok, false);
    assert.equal(toctouRes.status, 409);
    assert.equal(toctouRes.error.code, 'toctou-mismatch');
  });
});
