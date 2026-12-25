// SQLite-Only Asset Lifecycle, Session Binding Persistence, Windows Lock-Safe
// Browser Profile Cleanup & Zero-Restart L2 Custom Module Rebinding (ADR-0005).
// ZERO `package-history/*.json`, ZERO `session-bindings.json`, ZERO static Workshop imports!

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { findForbiddenSecretPath, isValidSha256Digest, normalizeWorkshopWorkspacePath, validateAssetPackageManifest, type AdapterPlugin, type AdapterPluginManifest, type AdapterValidationReport, type CustomConnectorModuleSpec, type MappingInput, type MappingOutput, type ReadPort, type ReadRequest, type RunContext, type SessionBindingRecord, type SourceTopologyInstance, type TrustedAssetPackageManifest } from '@worknerve/contracts/adapter-sdk';
import { computeManifestDigest, createJsonPortalPlugin, deriveEndpointsForTopologyInstance, expandSyncUnits, type BoundSourceInstance, type HttpOperationEndpoint, type PersistentAdapterFoundation, type RollbackHistoryEntry, type RollbackValidationResult, type SetupIntentAnalysis, type StoredPersonalCredential, type SubjectGrantInfo, type UnifiedBusinessContextService } from '@worknerve/core/structure';
import { purgeBrowserProfileSafe, purgeBrowserProfileSafeSync, sweepInactiveBrowserProfiles, type AuthBCapturedHostCookies } from './auth-b-login.ts';
import { createCompositeEnterpriseTransport, type HostFsOps, type HostPathOps } from './local-auth-detector.ts';

export type PersistedSessionBindingRecord = Readonly<{
  workspaceId: string; sessionId: string; createdAt: number;
  links: readonly Readonly<{ kind: 'requirement' | 'phase' | 'task'; id: string; requirementId: string; primary: boolean }>[];
}>;
export type LoadedL2Handle = Readonly<{ moduleId: string; pluginId: string; plugin: AdapterPlugin; dispose: () => void }>;
export type StagedSetupCandidate = Readonly<{
  manifest: TrustedAssetPackageManifest;
  digest: string;
  analysis: SetupIntentAnalysis;
  enterpriseName?: string;
  createdAt: string;
}>;
export type DynamicWorkshopBridge = Readonly<{
  packager?: Readonly<{ BASE_ENTERPRISE_ADAPTER_TEMPLATE: unknown; packageEnterpriseAdapterPlugin: (input: any) => Readonly<{ pluginName: string; pluginDir: string; [k: string]: unknown }> }>;
  l2HotLoader?: Readonly<{ compileAndLoadL2CustomModules: (manifest: TrustedAssetPackageManifest, options?: any) => Promise<readonly LoadedL2Handle[]>; hotRegisterL2CustomModules: (manifest: TrustedAssetPackageManifest, registry: any, options?: any) => Promise<readonly LoadedL2Handle[]> }>;
  workspaceScope?: Readonly<{
    syncAdapterSourcesToWorkspace: (
      workspaceCwd: string,
      manifest: TrustedAssetPackageManifest,
      customModulesSource?: Readonly<Record<string, string>>
    ) => void;
  }>;
}>;

export const FORBIDDEN_APPROVER_RE = /^(?:agent|assistant|llm|model|bot|workshop[-_]?agent|auto[-_]?approver)(?:[:/._-]|$)/i;
const SAFE_JS_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RPC_PREFIX = '__WN_PRECOMPILED_L2__:';

const slugifyPkgId = (packageId: string): string =>
  packageId.toLowerCase().replace(/^enterprise\./, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'enterprise-adapter';
const sha256Of = (text: string): string => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
function toPrecompiledRelMjs(entry: string): string {
  const clean = entry.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean.includes('..') || clean.startsWith('/')) throw new Error(`Invalid module entry: ${entry}`);
  const mjs = clean.replace(/\.(?:ts|mts|js|mjs)$/i, '.mjs');
  const relPath = mjs.startsWith('connectors/') ? mjs : `connectors/${basename(mjs)}`;
  if (relPath.includes('..') || !relPath.startsWith('connectors/') || !relPath.endsWith('.mjs')) {
    throw new Error(`Invalid module entry: ${entry}`);
  }
  return relPath;
}

function loadApprovedPrecompiledMjsPlugins(manifest: TrustedAssetPackageManifest, expectedDigest: string, adaptersRootDir: string, nodeExecutablePath = process.execPath): readonly LoadedL2Handle[] {
  const specs = manifest.customModules ?? [];
  if (!specs.length) return [];
  const pkgDir = resolve(adaptersRootDir, slugifyPkgId(manifest.packageId)), approvalPath = join(pkgDir, 'approval.json');
  if (!existsSync(pkgDir) || !existsSync(approvalPath)) return [];
  const approval = JSON.parse(readFileSync(approvalPath, 'utf8')) as { approvedDigest?: string; compiledModuleDigests?: Record<string, string> };
  if (approval.approvedDigest !== expectedDigest) return [];
  const stageDir = mkdtempSync(join(tmpdir(), 'wn-l2-mjs-'));
  try {
    writeFileSync(join(stageDir, 'package.json'), '{"name":"wn-l2-stage","private":true,"type":"module"}\n', 'utf8');
    const srcShim = join(pkgDir, 'node_modules', '@worknerve', 'contracts'), dstShim = join(stageDir, 'node_modules', '@worknerve', 'contracts');
    mkdirSync(dstShim, { recursive: true });
    const hasSrcShim = existsSync(join(srcShim, 'package.json')) && existsSync(join(srcShim, 'adapter-sdk.mjs'));
    writeFileSync(join(dstShim, 'package.json'), hasSrcShim ? readFileSync(join(srcShim, 'package.json'), 'utf8') : '{"name":"@worknerve/contracts","type":"module","exports":{"./adapter-sdk":"./adapter-sdk.mjs"}}\n', 'utf8');
    writeFileSync(join(dstShim, 'adapter-sdk.mjs'), hasSrcShim ? readFileSync(join(srcShim, 'adapter-sdk.mjs'), 'utf8') : `export const ADAPTER_SDK_VERSION = ${JSON.stringify(manifest.sdkVersion)};\n`, 'utf8');
    const staged: Array<{ spec: CustomConnectorModuleSpec; rel: string }> = [];
    for (const mod of specs) {
      if (!SAFE_JS_IDENT_RE.test(mod.exportName)) return [];
      const rel = toPrecompiledRelMjs(mod.entry), compiledFile = resolve(pkgDir, rel);
      if (!compiledFile.startsWith(pkgDir + sep) || !existsSync(compiledFile)) return [];
      const code = readFileSync(compiledFile, 'utf8'), expectedSha = approval.compiledModuleDigests?.[rel];
      if (expectedSha && sha256Of(code) !== expectedSha) return [];
      const dst = resolve(stageDir, rel);
      mkdirSync(dirname(dst), { recursive: true });
      writeFileSync(dst, code, 'utf8');
      staged.push({ spec: mod, rel });
    }
    const runnerPath = join(stageDir, '_runner.mjs');
    writeFileSync(runnerPath, [
      `import { readFileSync } from 'node:fs'; import { createInterface } from 'node:readline';`,
      ...staged.map((m, i) => `import { ${m.spec.exportName} as __m${i} } from ${JSON.stringify('./' + m.rel)};`),
      `const P=${JSON.stringify(RPC_PREFIX)},MODS=[${staged.map((m, i) => `{spec:${JSON.stringify(m.spec)},fn:__m${i}}`).join(',')}],emit=v=>process.stdout.write(P+JSON.stringify(v)+'\\n');`,
      `async function load(){const m=new Map(),mf={};for(const x of MODS){const p=typeof x.fn==='function'?await x.fn():x.fn;m.set(x.spec.pluginId,p);mf[x.spec.pluginId]=p.manifest;}return{m,mf};}`,
      `const mode=process.argv[2];`,
      `if(mode==='inspect')load().then(({mf})=>{emit({ok:true,manifests:mf});process.exit(0);}).catch(e=>{emit({ok:false,error:String(e)});process.exit(1);});`,
      `else if(mode==='map')load().then(({m})=>{const q=JSON.parse(readFileSync(0,'utf8'));emit({ok:true,value:m.get(q.pluginId).mapper.map(q.input)});process.exit(0);}).catch(e=>{emit({ok:false,error:String(e)});process.exit(1);});`,
      `else if(mode==='call')load().then(async({m})=>{const q=JSON.parse(process.argv[3]),p=m.get(q.pluginId),pend=new Map();let s=0;const rl=createInterface({input:process.stdin,crlfDelay:Infinity});rl.on('line',l=>{if(!l.startsWith(P))return;const g=JSON.parse(l.slice(P.length)),r=pend.get(g.id);if(r){pend.delete(g.id);r(g.result);}});const port={read:(k,a)=>new Promise(r=>{const id='r'+(++s);pend.set(id,r);emit({kind:'read',id,operationKey:k,params:a});})};const c={...q.ctx,signal:AbortSignal.timeout(15000)};emit({kind:'done',result:q.op==='check'?await p.connector.check(c,port):await p.connector.readPage(c,q.readReq,port)});rl.close();process.exit(0);}).catch(e=>{emit({kind:'done',result:{ok:false,error:{code:'invalid-data',message:String(e)}}});process.exit(1);});`
    ].join('\n') + '\n', 'utf8');
    const isElectronHost = Boolean((process.versions as Record<string, string | undefined>).electron) || process.env.ELECTRON_RUN_AS_NODE === '1';
    const cleanEnv: NodeJS.ProcessEnv = {
      NODE_NO_WARNINGS: '1',
      ...(isElectronHost ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      ...(process.env.WINDIR ? { WINDIR: process.env.WINDIR } : {}),
      ...(process.env.TEMP ? { TEMP: process.env.TEMP } : {}),
      ...(process.env.TMP ? { TMP: process.env.TMP } : {})
    };
    const inspect = spawnSync(nodeExecutablePath, [runnerPath, 'inspect'], { cwd: stageDir, env: cleanEnv, encoding: 'utf8', timeout: 8_000, windowsHide: true });
    const line = (inspect.stdout || '').split(/\r?\n/).find(l => l.startsWith(RPC_PREFIX));
    const inspected = line ? (JSON.parse(line.slice(RPC_PREFIX.length)) as { ok: boolean; manifests?: Record<string, AdapterPluginManifest> }) : undefined;
    if (!inspected?.ok || !inspected.manifests) { rmSync(stageDir, { recursive: true, force: true }); return []; }
    let disposed = false;
    const disposeStage = () => { if (!disposed) { disposed = true; try { rmSync(stageDir, { recursive: true, force: true }); } catch (e) { void e; } } };
    const callConnector = (pluginId: string, op: 'check' | 'readPage', ctx: RunContext, port: ReadPort, readReq?: ReadRequest): Promise<any> => new Promise(resolveCall => {
      if (disposed) return resolveCall({ ok: false, error: { code: 'cancelled', message: 'L2 proxy disposed' } });
      const payload = JSON.stringify({ pluginId, op, ctx: { runId: ctx.runId, instanceId: ctx.instanceId, sourceInstanceId: ctx.sourceInstanceId, authorizationPartition: ctx.authorizationPartition, accessEpoch: ctx.accessEpoch, generation: ctx.generation, scopeKey: ctx.scopeKey, observedAt: ctx.observedAt }, readReq });
      const child = spawn(nodeExecutablePath, [runnerPath, 'call', payload], { cwd: stageDir, env: cleanEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let buf = '', settled = false;
      const finish = (r: any) => { if (!settled) { settled = true; clearTimeout(timer); try { child.kill(); } catch (e) { void e; } resolveCall(r); } };
      const timer = setTimeout(() => finish({ ok: false, error: { code: 'transient', message: 'L2 subprocess timed out' } }), 15_000);
      child.stdout.setEncoding('utf8').on('data', chunk => {
        buf += chunk;
        for (let idx = buf.indexOf('\n'); idx >= 0; idx = buf.indexOf('\n')) {
          const ln = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
          if (!ln.startsWith(RPC_PREFIX)) continue;
          const msg = JSON.parse(ln.slice(RPC_PREFIX.length));
          if (msg.kind === 'done') finish(msg.result);
          else if (msg.kind === 'read') void port.read(msg.operationKey, msg.params ?? {}, ctx.signal).then(r => { if (!settled && child.stdin.writable) child.stdin.write(RPC_PREFIX + JSON.stringify({ id: msg.id, result: r }) + '\n'); });
        }
      });
      child.once('close', () => finish({ ok: false, error: { code: 'transient', message: 'L2 subprocess exited early' } }));
    });
    return staged.map(({ spec }) => Object.freeze({
      moduleId: spec.moduleId, pluginId: spec.pluginId, dispose: disposeStage,
      plugin: Object.freeze({
        manifest: inspected.manifests![spec.pluginId]!,
        connector: Object.freeze({ check: (c: RunContext, p: ReadPort) => callConnector(spec.pluginId, 'check', c, p), readPage: (c: RunContext, r: ReadRequest, p: ReadPort) => callConnector(spec.pluginId, 'readPage', c, p, r) }),
        mapper: Object.freeze({
          map(input: MappingInput): MappingOutput {
            if (disposed) return Object.freeze({});
            const r = spawnSync(nodeExecutablePath, [runnerPath, 'map'], { cwd: stageDir, env: cleanEnv, input: JSON.stringify({ pluginId: spec.pluginId, input }), encoding: 'utf8', timeout: 8_000, windowsHide: true });
            const ln = (r.stdout || '').split(/\r?\n/).find(l => l.startsWith(RPC_PREFIX)), parsed = ln ? JSON.parse(ln.slice(RPC_PREFIX.length)) : undefined;
            return parsed?.ok && parsed.value ? parsed.value : Object.freeze({});
          }
        })
      })
    }));
  } catch (err) { try { rmSync(stageDir, { recursive: true, force: true }); } catch (e) { void e; } void err; return []; }
}

export type AssetLifecycleDeps = Readonly<{
  foundation: PersistentAdapterFoundation; businessContext: UnifiedBusinessContextService;
  basePlugins: readonly AdapterPlugin[]; compiledEndpoints: Readonly<Record<string, HttpOperationEndpoint>>;
  liveEndpoints: Record<string, HttpOperationEndpoint>; topologyBySource: Map<string, SourceTopologyInstance>;
  bindingsByInstance: Map<string, readonly BoundSourceInstance[]>; adaptersRootDir: string;
  artifactOutputDir: string; browserProfilesRootDir: string; dataRootDir: string; nodeExecutablePath?: string;
  fsOps: HostFsOps; pathOps: HostPathOps; nowIso: () => string; getDefaultSubject: () => string;
  getActiveGrant: (subject: string) => SubjectGrantInfo | undefined;
  getWorkshopExtension: () => DynamicWorkshopBridge | undefined;
  createScopedAbortController: () => Readonly<{ controller: AbortController; release: () => void }>;
  readCachedCookie: (subject: string, host: string) => AuthBCapturedHostCookies | undefined;
  invalidateReachability: () => void;
  ensureAutoBackgroundSync: (subject: string, opts?: Readonly<{ runNow?: boolean }>) => void;
  notifyDataChanged: (subject: string) => void;
  checkRollback: (targetDigest: string, history: readonly RollbackHistoryEntry[], knownBadDigests: ReadonlySet<string>, options?: Readonly<{ currentDigest?: string; requiredPackageId?: string }>) => RollbackValidationResult;
}>;

export function createEnterpriseAssetLifecycle(deps: AssetLifecycleDeps) {
  const latestValidationReportByDigest = new Map<string, AdapterValidationReport>();
  const customModulesSourceByDigest = new Map<string, Readonly<Record<string, string>>>();
  const stagedSetupCandidates = new Map<string, StagedSetupCandidate>();
  const activeL2Disposers: Array<() => void> = [];
  let installedAdapterPluginName: string | undefined;
  let previewOpCounter = 0;

  function stageSetupCandidate(candidate: StagedSetupCandidate): void {
    stagedSetupCandidates.delete(candidate.digest);
    stagedSetupCandidates.set(candidate.digest, Object.freeze(candidate));
    while (stagedSetupCandidates.size > 24) {
      const oldest = stagedSetupCandidates.keys().next().value;
      if (!oldest) break;
      stagedSetupCandidates.delete(oldest);
    }
  }
  const getStagedSetupCandidate = (digest: string): StagedSetupCandidate | undefined => stagedSetupCandidates.get(digest);
  const deleteStagedSetupCandidate = (digest: string): boolean => stagedSetupCandidates.delete(digest);

  const sweepBrowserProfilesOnStartup = async (knownSubjects: Iterable<string>) => { await sweepInactiveBrowserProfiles(deps.browserProfilesRootDir, [...knownSubjects]); };
  const purgeSubjectBrowserProfileSync = (subject: string) => { purgeBrowserProfileSafeSync(deps.browserProfilesRootDir, subject); };
  const purgeSubjectBrowserProfileAsync = async (subject: string) => { await purgeBrowserProfileSafe(deps.browserProfilesRootDir, subject); };

  function archiveApprovedManifest(manifest: TrustedAssetPackageManifest, approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>, validationReport?: AdapterValidationReport): void {
    if (validationReport) latestValidationReportByDigest.set(approval.approvedDigest, validationReport);
    deps.foundation.archiveAssetManifest({
      packageId: manifest.packageId, version: manifest.packageVersion, manifestDigest: approval.approvedDigest,
      manifestJson: JSON.stringify(manifest), validationReportJson: validationReport ? JSON.stringify(validationReport) : null, archivedAt: deps.nowIso()
    });
  }

  function loadValidationReportForDigest(digest: string, packageId?: string): AdapterValidationReport | undefined {
    const mem = latestValidationReportByDigest.get(digest);
    if (mem) return mem;
    if (packageId) {
      try {
        const reportPath = deps.pathOps.join(deps.adaptersRootDir, slugifyPkgId(packageId), 'validation-report.json');
        if (deps.fsOps.existsSync(reportPath)) {
          const parsed = JSON.parse(deps.fsOps.readFileSync(reportPath, 'utf8')) as AdapterValidationReport;
          if (parsed?.reportVersion === '1') { latestValidationReportByDigest.set(digest, parsed); return parsed; }
        }
      } catch (e) { void e; }
    }
    return undefined;
  }

  function loadArchivedManifestByDigest(digest: string) {
    const row = deps.foundation.loadArchivedAssetManifest(digest);
    if (!row) return undefined;
    try {
      const manifest = JSON.parse(row.manifestJson) as TrustedAssetPackageManifest;
      const hist = deps.foundation.listAssetHistory().find(h => h.digest === row.manifestDigest);
      const report = row.validationReportJson ? (JSON.parse(row.validationReportJson) as AdapterValidationReport) : loadValidationReportForDigest(digest, row.packageId);
      if (report) latestValidationReportByDigest.set(row.manifestDigest, report);
      return Object.freeze({ manifest, approval: Object.freeze({ approvedDigest: row.manifestDigest, approvedBy: hist?.approvedBy ?? 'owner:archived', approvedAt: hist?.approvedAt ?? row.archivedAt }), ...(report ? { validationReport: report } : {}) });
    } catch (e) { void e; return undefined; }
  }

  const hasArchivedManifest = (digest: string): boolean => Boolean(deps.foundation.loadArchivedAssetManifest(digest));

  function rebindInstalledPackages(): void {
    deps.bindingsByInstance.clear();
    deps.topologyBySource.clear();
    deps.invalidateReachability();
    for (const pkg of deps.foundation.listInstalledPackages()) {
      if (!hasArchivedManifest(pkg.digest)) {
        archiveApprovedManifest(pkg.manifest, { approvedDigest: pkg.digest, approvedBy: pkg.approvedBy, approvedAt: pkg.approvedAt });
      }
      const customModulePluginIds = new Set((pkg.manifest.customModules ?? []).map(m => m.pluginId));
      const declaredVersionsFor = (pluginId: string): readonly string[] => {
        const versions = new Set<string>();
        for (const p of pkg.manifest.plugins) if (p.pluginId === pluginId && p.pluginVersion) versions.add(p.pluginVersion);
        for (const t of pkg.manifest.topology) if (t.pluginId === pluginId && t.pluginVersion) versions.add(t.pluginVersion);
        return versions.size > 0 ? [...versions] : ['1.0.0'];
      };
      if (pkg.manifest.customModules?.length && !deps.getWorkshopExtension()?.l2HotLoader) {
        const missingCustom = pkg.manifest.customModules.some(m =>
          declaredVersionsFor(m.pluginId).some(ver => !deps.foundation.pluginRegistry.resolve(m.pluginId, ver))
        );
        if (missingCustom) {
          for (const h of loadApprovedPrecompiledMjsPlugins(pkg.manifest, pkg.digest, deps.adaptersRootDir, deps.nodeExecutablePath)) {
            activeL2Disposers.push(h.dispose);
            if (!deps.foundation.pluginRegistry.resolve(h.plugin.manifest.pluginId, h.plugin.manifest.pluginVersion)) deps.foundation.pluginRegistry.register(h.plugin);
          }
        }
      }
      for (const inst of pkg.manifest.topology) {
        deps.topologyBySource.set(inst.sourceInstanceId, inst);
        for (const [opKey, ep] of Object.entries(deriveEndpointsForTopologyInstance(inst))) {
          if (!deps.compiledEndpoints[opKey]) deps.liveEndpoints[opKey] = ep;
        }
        let plugin = deps.foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
        if (!plugin && !customModulePluginIds.has(inst.pluginId) && (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal')) {
          const dynamicPortal = createJsonPortalPlugin({ pluginId: inst.pluginId, pluginVersion: inst.pluginVersion, ...(inst.targetPlatformVersion ? { serverVersion: inst.targetPlatformVersion } : {}) });
          deps.foundation.pluginRegistry.register(dynamicPortal);
          plugin = deps.foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
        }
        if (!plugin) continue;
        const allowedOps = new Set(inst.allowedOperations);
        const boundList: BoundSourceInstance[] = [];
        for (const cap of plugin.manifest.capabilities) {
          if (!cap.operationKeys.some(op => allowedOps.has(op))) continue;
          const bound = deps.foundation.bindTopologyInstance(inst, cap.key);
          if (bound.ok) boundList.push(bound.value);
        }
        if (boundList.length > 0) deps.bindingsByInstance.set(inst.sourceInstanceId, Object.freeze(boundList));
      }
    }
  }

  async function rebindInstalledPackagesAsync(extraBaseDir?: string): Promise<Readonly<{ warnings: readonly string[] }>> {
    const warnings: string[] = [];
    const ext = deps.getWorkshopExtension();
    if (ext?.l2HotLoader) {
      for (const pkg of deps.foundation.listInstalledPackages()) {
        if (!pkg.manifest.customModules?.length) continue;
        try {
          const handles = await ext.l2HotLoader.hotRegisterL2CustomModules(pkg.manifest, deps.foundation.pluginRegistry, {
            customModulesSource: customModulesSourceByDigest.get(pkg.digest),
            ...(extraBaseDir ? { baseDir: extraBaseDir } : {}), adaptersRootDir: deps.adaptersRootDir,
            ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
          });
          for (const h of handles) activeL2Disposers.push(h.dispose);
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          const warning = `hotRegisterL2CustomModules failed for ${pkg.manifest.packageId}@${pkg.manifest.packageVersion}: ${detail}`;
          warnings.push(warning);
          console.warn(`[worknerve-asset-lifecycle] ${warning}`);
        }
      }
    }
    rebindInstalledPackages();
    return Object.freeze({ warnings: Object.freeze(warnings) });
  }

  function collectRollbackContext() {
    const activePkg = deps.foundation.assets.getEnterprisePackage(), historyRows = deps.foundation.listAssetHistory();
    const archivedSet = new Set(deps.foundation.listArchivedAssetManifests().map(a => a.manifestDigest)), knownBad = new Set<string>();
    const history: RollbackHistoryEntry[] = historyRows.map(r => { if (r.knownBad) knownBad.add(r.digest); return Object.freeze({ packageId: r.packageId, packageVersion: r.packageVersion, digest: r.digest, approvedBy: r.approvedBy, approvedAt: r.approvedAt, revoked: r.revoked, brokenInterpretation: r.knownBad }); });
    const latestCandidate = () => { for (let i = historyRows.length - 1; i >= 0; i -= 1) { const r = historyRows[i]; if (r && r.scope === 'enterprise' && !r.knownBad && !r.revoked && archivedSet.has(r.digest) && (!activePkg || r.digest !== activePkg.digest)) return r.digest; } return undefined; };
    const opts = activePkg ? { currentDigest: activePkg.digest, requiredPackageId: activePkg.manifest.packageId } : undefined;
    return { activePkg, historyRows, archivedSet, knownBad, history, latestCandidate, opts };
  }

  function hasValidRollbackTarget(): boolean {
    const { historyRows, archivedSet, knownBad, history, activePkg, opts } = collectRollbackContext();
    return historyRows.some(r => r.scope === 'enterprise' && !r.knownBad && !r.revoked && archivedSet.has(r.digest) && (!activePkg || r.digest !== activePkg.digest) && deps.checkRollback(r.digest, history, knownBad, opts).allowed);
  }

  async function performSafeRollback(options?: Readonly<{ targetDigest?: string; markCurrentBad?: boolean; subject?: string }>) {
    const subject = options?.subject ?? deps.getDefaultSubject(), ctx = collectRollbackContext();
    const chosenDigest = options?.targetDigest?.trim() || ctx.latestCandidate();
    if (!chosenDigest) return Object.freeze({ ok: false as const, reason: 'No previous approved enterprise package available for rollback' });
    const verdict = deps.checkRollback(chosenDigest, ctx.history, ctx.knownBad, ctx.opts);
    if (!verdict.allowed) return Object.freeze({ ok: false as const, reason: verdict.reason ?? 'Rollback target rejected by safety check' });
    const archived = loadArchivedManifestByDigest(chosenDigest);
    if (!archived) return Object.freeze({ ok: false as const, reason: `Archived manifest for digest ${chosenDigest} not found` });
    if ((await computeManifestDigest(archived.manifest)) !== chosenDigest) return Object.freeze({ ok: false as const, reason: 'Archived manifest integrity check failed' });
    let markedKnownBadDigest: string | undefined;
    if (options?.markCurrentBad === true && ctx.activePkg && ctx.activePkg.digest !== chosenDigest) {
      deps.foundation.markDigestKnownBad(ctx.activePkg.digest, { revoked: true });
      markedKnownBadDigest = ctx.activePkg.digest;
    }
    const restored = await deps.foundation.installAssetPackage(archived.manifest, { approvedDigest: chosenDigest, approvedBy: archived.approval.approvedBy, approvedAt: archived.approval.approvedAt });
    if (!restored.ok) return Object.freeze({ ok: false as const, reason: restored.error.message ?? restored.error.code });
    const rebindResult = await rebindInstalledPackagesAsync();
    deps.notifyDataChanged(subject);
    return Object.freeze({ ok: true as const, restoredPackageVersion: archived.manifest.packageVersion, restoredDigest: chosenDigest, ...(markedKnownBadDigest ? { markedKnownBadDigest } : {}), ...(rebindResult.warnings.length > 0 ? { warnings: rebindResult.warnings } : {}) });
  }

  async function approveAndPackageAdapter(params: Readonly<{
    manifest: TrustedAssetPackageManifest; approvedDigest: string; approvedBy: string; manifestDir?: string;
    customModulesSource?: Readonly<Record<string, string>>; validationReport?: AdapterValidationReport;
    packageAsPlugin?: boolean; registerInProfile?: boolean; subject?: string;
    activeWorkshopWorkspaceCwd?: string;
  }>) {
    const subject = params.subject ?? deps.getDefaultSubject();
    const approvedAt = deps.nowIso();
    if (!isValidSha256Digest(params.approvedDigest)) return { ok: false as const, error: { code: 'forbidden', message: 'Valid SHA-256 approvedDigest is required' } };
    if (!params.approvedBy || FORBIDDEN_APPROVER_RE.test(params.approvedBy)) return { ok: false as const, error: { code: 'forbidden', message: 'External human approvedBy is required' } };

    const installOutcome = await deps.businessContext.installWithRollback(
      params.manifest, { approvedDigest: params.approvedDigest, approvedBy: params.approvedBy, approvedAt },
      params.validationReport && !params.validationReport.passed ? async () => ({ ok: false as const, reason: 'Independent adapter validation report did not pass' }) : undefined
    );
    if (!installOutcome.ok) {
      await rebindInstalledPackagesAsync();
      deps.notifyDataChanged(subject);
      return { ok: false as const, rolledBack: installOutcome.rolledBack, ...(installOutcome.restoredPackageVersion ? { restoredPackageVersion: installOutcome.restoredPackageVersion } : {}), ...(installOutcome.markedKnownBadDigest ? { markedKnownBadDigest: installOutcome.markedKnownBadDigest } : {}), error: { code: 'validation-failed', message: installOutcome.reason } };
    }
    if (params.customModulesSource) customModulesSourceByDigest.set(installOutcome.digest, params.customModulesSource);
    archiveApprovedManifest(params.manifest, { approvedDigest: installOutcome.digest, approvedBy: params.approvedBy, approvedAt }, params.validationReport);
    const warnings: string[] = [];
    let packaged: Readonly<{ pluginName: string; pluginDir: string; [k: string]: unknown }> | undefined;
    const ext = deps.getWorkshopExtension();
    if (params.packageAsPlugin !== false && ext?.packager) {
      try {
        packaged = ext.packager.packageEnterpriseAdapterPlugin({ manifest: params.manifest, approvedDigest: installOutcome.digest, approvedBy: params.approvedBy, approvedAt, adaptersRootDir: deps.adaptersRootDir, registerInProfile: params.registerInProfile !== false, ...(params.customModulesSource ? { customModulesSource: params.customModulesSource } : {}), ...(params.validationReport ? { validationReport: params.validationReport } : {}) });
        installedAdapterPluginName = packaged.pluginName;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        const warning = `packageEnterpriseAdapterPlugin failed for ${params.manifest.packageId}@${params.manifest.packageVersion}: ${detail}`;
        warnings.push(warning);
        console.warn(`[worknerve-asset-lifecycle] ${warning}`);
      }
    }
    if (ext?.workspaceScope) {
      const targetWorkspaceCwds: string[] = [];
      const explicitCwd = params.activeWorkshopWorkspaceCwd?.trim();
      const defaultWorkshopDir = deps.pathOps.join(deps.dataRootDir, 'adapter-workshop');
      if (
        explicitCwd &&
        (deps.foundation.isTrustedWorkshopWorkspace(explicitCwd) ||
          normalizeWorkshopWorkspacePath(explicitCwd) === normalizeWorkshopWorkspacePath(defaultWorkshopDir))
      ) {
        targetWorkspaceCwds.push(explicitCwd);
      } else {
        const boundRepos = deps.foundation
          .listWorkshopWorkspaces()
          .filter(w => w.mode === 'bound-repo' && deps.fsOps.existsSync(w.workspacePath));
        if (boundRepos.length > 0) {
          const matchingPkg = boundRepos.filter(w => {
            try {
              const mp = deps.pathOps.join(w.workspacePath, 'manifest.json');
              if (!deps.fsOps.existsSync(mp)) return false;
              const parsed = JSON.parse(deps.fsOps.readFileSync(mp, 'utf8')) as { packageId?: unknown };
              return parsed?.packageId === params.manifest.packageId;
            } catch (e) {
              void e;
              return false;
            }
          });
          const chosen = matchingPkg.length > 0 ? matchingPkg : [boundRepos[boundRepos.length - 1]!];
          for (const item of chosen) targetWorkspaceCwds.push(item.workspacePath);
        }
      }

      const resolvedSource = params.customModulesSource ?? customModulesSourceByDigest.get(installOutcome.digest);
      for (const wsCwd of targetWorkspaceCwds) {
        try {
          ext.workspaceScope.syncAdapterSourcesToWorkspace(wsCwd, params.manifest, resolvedSource);
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          const warning = `syncAdapterSourcesToWorkspace failed for ${wsCwd}: ${detail}`;
          warnings.push(warning);
          console.warn(`[worknerve-asset-lifecycle] ${warning}`);
        }
      }
    }
    const rebindResult = await rebindInstalledPackagesAsync(params.manifestDir);
    warnings.push(...rebindResult.warnings);
    deps.ensureAutoBackgroundSync(subject, { runNow: false });
    deps.notifyDataChanged(subject);
    const frozenWarnings = Object.freeze(warnings);
    return {
      ok: true as const,
      data: Object.freeze({
        packageId: installOutcome.packageId, packageVersion: installOutcome.packageVersion, digest: installOutcome.digest,
        approvedBy: params.approvedBy, approvedAt, pendingQuarantines: installOutcome.pendingQuarantines,
        clearedQuarantines: installOutcome.clearedQuarantines, boundInstanceCount: deps.bindingsByInstance.size,
        ...(frozenWarnings.length > 0 ? { warnings: frozenWarnings } : {})
      }),
      ...(packaged ? { packaged } : {}),
      ...(frozenWarnings.length > 0 ? { warnings: frozenWarnings } : {})
    };
  }

  async function previewCandidateManifest(
    manifestPath: string, subject = deps.getDefaultSubject(),
    options?: Readonly<{ customPlugins?: readonly AdapterPlugin[]; customModulesSource?: Readonly<Record<string, string>> }>
  ) {
    if (!manifestPath || !deps.fsOps.existsSync(manifestPath)) return { ok: false as const, error: { code: 'invalid-data', message: `Manifest file not found: ${manifestPath}` } };
    let manifest: TrustedAssetPackageManifest;
    try { manifest = JSON.parse(deps.fsOps.readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest; } catch (e) {
      void e;
      return { ok: false as const, error: { code: 'invalid-data', message: 'Manifest file is not valid JSON' } };
    }
    const secretHit = findForbiddenSecretPath(manifest);
    if (secretHit) return { ok: false as const, error: { code: 'invalid-data', message: `Forbidden secret in candidate manifest at ${secretHit}` } };
    const valid = validateAssetPackageManifest(manifest);
    if (!valid.ok) return { ok: false as const, error: { code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason } };
    const digest = await computeManifestDigest(manifest);

    const ephemeralEndpoints: Record<string, HttpOperationEndpoint> = { ...deps.liveEndpoints };
    const ephemeralPlugins = new Map<string, AdapterPlugin>();
    for (const p of deps.basePlugins) ephemeralPlugins.set(`${p.manifest.pluginId}@${p.manifest.pluginVersion}`, p);
    for (const cp of options?.customPlugins ?? []) ephemeralPlugins.set(`${cp.manifest.pluginId}@${cp.manifest.pluginVersion}`, cp);

    const tempL2Disposers: Array<() => void> = [];
    const ext = deps.getWorkshopExtension();
    if (!options?.customPlugins?.length && manifest.customModules?.length && ext?.l2HotLoader) {
      try {
        const loaded = await ext.l2HotLoader.compileAndLoadL2CustomModules(manifest, {
          customModulesSource: options?.customModulesSource ?? customModulesSourceByDigest.get(digest),
          baseDir: deps.pathOps.dirname(manifestPath), adaptersRootDir: deps.adaptersRootDir,
          ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
        });
        for (const item of loaded) {
          tempL2Disposers.push(item.dispose);
          ephemeralPlugins.set(`${item.plugin.manifest.pluginId}@${item.plugin.manifest.pluginVersion}`, item.plugin);
        }
      } catch (e) { void e; }
    }

    const customPluginIds = new Set((manifest.customModules ?? []).map(m => m.pluginId));
    for (const inst of manifest.topology) {
      for (const [k, v] of Object.entries(deriveEndpointsForTopologyInstance(inst))) if (!ephemeralEndpoints[k]) ephemeralEndpoints[k] = v;
      const pKey = `${inst.pluginId}@${inst.pluginVersion}`;
      if (!ephemeralPlugins.has(pKey) && !customPluginIds.has(inst.pluginId) && (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal')) {
        ephemeralPlugins.set(pKey, createJsonPortalPlugin({ pluginId: inst.pluginId, pluginVersion: inst.pluginVersion, ...(inst.targetPlatformVersion ? { serverVersion: inst.targetPlatformVersion } : {}) }));
      }
    }

    const transport = createCompositeEnterpriseTransport(ephemeralEndpoints);
    const grant = deps.getActiveGrant(subject);
    const { controller: ac, release } = deps.createScopedAbortController();
    const sourcePreviews: Array<Readonly<Record<string, unknown>>> = [];
    try {
      for (const inst of manifest.topology) {
        const plugin = ephemeralPlugins.get(`${inst.pluginId}@${inst.pluginVersion}`) ?? deps.foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
        if (!plugin) {
          sourcePreviews.push(Object.freeze({ sourceInstanceId: inst.sourceInstanceId, ok: false, error: `Plugin ${inst.pluginId}@${inst.pluginVersion} not found` }));
          continue;
        }
        const allowedOps = new Set(inst.allowedOperations);
        const allowedHosts = new Set(inst.allowedHosts.map(h => h.toLowerCase()));
        const resolvePreviewCred = (): StoredPersonalCredential | undefined => {
          if (inst.authMode === 'public') return undefined;
          if (grant) {
            const h = deps.foundation.broker.resolve(subject, inst.sourceInstanceId, inst.authMode);
            if (h.ok && h.value.mode !== 'public') { const mat = deps.foundation.broker.consumeForTrustedTransport(h.value.handleId); if (mat) return mat; }
          }
          if (inst.authMode === 'browser-session') {
            for (const host of inst.allowedHosts) {
              const mem = deps.readCachedCookie(subject, host);
              if (mem) return { mode: 'browser-session', cookieHeader: mem.cookieHeader, expiresAt: mem.expiresAt };
            }
          }
          return undefined;
        };
        const previewPort: ReadPort = {
          async read(operationKey, params, signal) {
            if (!allowedOps.has(operationKey)) return { ok: false, error: { code: 'forbidden', message: `Operation ${operationKey} not allowed` } };
            const cred = resolvePreviewCred();
            if (inst.authMode !== 'public' && !cred) return { ok: false, error: { code: 'unauthenticated', message: `No local ${inst.authMode} credential bound for preview` } };
            return transport({ sourceInstanceId: inst.sourceInstanceId, operationKey, params, allowedHosts: [...allowedHosts], credential: { mode: inst.authMode }, signal }, cred);
          }
        };
        const runCtx: RunContext = {
          runId: `preview-${++previewOpCounter}-${inst.sourceInstanceId}`, instanceId: inst.instanceId, sourceInstanceId: inst.sourceInstanceId,
          authorizationPartition: subject, accessEpoch: grant?.accessEpoch ?? 'preview', generation: grant?.generation ?? 'preview',
          scopeKey: inst.sourceInstanceId, observedAt: deps.nowIso(), signal: ac.signal
        };
        const chk = await plugin.connector.check(runCtx, previewPort);
        const samples: Record<string, unknown[]> = {};
        const warnings: string[] = [];
        if (chk.ok) {
          for (const cap of plugin.manifest.capabilities) {
            if (!cap.operationKeys.some(op => allowedOps.has(op))) continue;
            const firstUnit = expandSyncUnits(inst, cap.key, { nowIso: deps.nowIso })[0];
            if (!firstUnit) continue;
            const pageRes = await plugin.connector.readPage(runCtx, { capabilityKey: cap.key, mode: 'baseline', query: firstUnit.query }, previewPort);
            if (pageRes.ok) {
              const mapped = plugin.mapper.map({ observations: pageRes.value.observations, observedAt: runCtx.observedAt, sourceInstanceId: inst.sourceInstanceId, ruleSetRef: `${manifest.packageId}@${manifest.packageVersion}`, semanticVersionRef: manifest.packageVersion });
              if (mapped.requirements?.length) samples.requirements = mapped.requirements.slice(0, 3).map(r => ({ displayId: r.displayId, title: r.title, state: r.state }));
              if (mapped.tasks?.length) samples.tasks = mapped.tasks.slice(0, 3).map(t => ({ displayId: t.displayId, title: t.title, requirementRef: t.requirementRef ?? null, state: t.state }));
              if (mapped.codeActivities?.length) samples.codeActivities = mapped.codeActivities.slice(0, 3).map(c => ({ kind: c.kind, branch: c.branch, title: c.title ?? c.message }));
              if (mapped.deliveryRecords?.length) samples.deliveryRecords = mapped.deliveryRecords.slice(0, 3).map(d => ({ jobName: d.jobName, status: d.status, branch: d.branch }));
              if (mapped.documents?.length) samples.documents = mapped.documents.slice(0, 3).map(d => ({ id: d.entityId, title: d.title, spaceKey: d.spaceKey ?? null }));
              if (mapped.discussions?.length) samples.discussions = mapped.discussions.slice(0, 3).map(d => ({ id: d.entityId, title: d.title, author: d.author ?? null }));
              if (mapped.calendars?.length) samples.calendars = mapped.calendars.slice(0, 2).map(c => ({ role: c.calendarRole, daysCount: c.days.length }));
              if (pageRes.value.observations.length === 0) warnings.push(`${cap.key}: 0 observations returned`);
            } else warnings.push(`${cap.key}: ${pageRes.error.code} (${pageRes.error.message ?? ''})`);
          }
        }
        sourcePreviews.push(Object.freeze({
          sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, checkOk: chk.ok,
          ...(chk.ok ? { status: chk.value.status, serverVersion: chk.value.serverVersion } : { checkError: chk.error }),
          samples, ...(warnings.length > 0 ? { warnings } : {})
        }));
      }
    } finally {
      release();
      for (const dispose of tempL2Disposers) dispose();
    }
    return { ok: true as const, data: Object.freeze({ status: 'candidate-unapproved', installed: false, packageId: manifest.packageId, packageVersion: manifest.packageVersion, digest, manifestPath, sources: Object.freeze(sourcePreviews) }) };
  }

  const saveSessionBinding = (binding: Omit<SessionBindingRecord, 'subject' | 'updatedAt'> & Readonly<{ updatedAt?: string }>, subject = deps.getDefaultSubject()): Readonly<{ ok: boolean; value?: SessionBindingRecord }> => {
    const g = deps.getActiveGrant(subject);
    if (!g) return Object.freeze({ ok: false });
    const r = deps.foundation.saveSessionBinding(subject, g.accessEpoch, g.generation, binding);
    return r.ok ? Object.freeze({ ok: true, value: r.value }) : Object.freeze({ ok: false });
  };
  const listSessionBindings = (subject = deps.getDefaultSubject()): readonly SessionBindingRecord[] => {
    const g = deps.getActiveGrant(subject), r = g ? deps.foundation.listSessionBindings(subject, g.accessEpoch, g.generation) : undefined;
    return r?.ok ? r.value : Object.freeze([]);
  };
  const deleteSessionBinding = (sessionId: string, subject = deps.getDefaultSubject()): Readonly<{ ok: boolean; deleted: boolean }> => {
    const g = deps.getActiveGrant(subject), r = g ? deps.foundation.deleteSessionBinding(subject, g.accessEpoch, g.generation, sessionId) : undefined;
    return r?.ok ? Object.freeze({ ok: true, deleted: r.value.deleted }) : Object.freeze({ ok: false, deleted: false });
  };
  function loadSessionBindings(subject = deps.getDefaultSubject()): readonly PersistedSessionBindingRecord[] {
    const out: PersistedSessionBindingRecord[] = [];
    for (const row of listSessionBindings(subject)) {
      try {
        const p = JSON.parse(row.payloadJson) as Partial<PersistedSessionBindingRecord>;
        if (p && typeof p.workspaceId === 'string' && Array.isArray(p.links)) out.push(Object.freeze({ workspaceId: p.workspaceId, sessionId: row.sessionId, createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(), links: Object.freeze([...p.links]) }));
      } catch (e) { void e; }
    }
    return Object.freeze(out);
  }
  function saveSessionBindings(subject: string, records: readonly PersistedSessionBindingRecord[]): void {
    const existingIds = new Set(listSessionBindings(subject).map(r => r.sessionId)), keptIds = new Set<string>();
    for (const rec of records) {
      keptIds.add(rec.sessionId);
      const primary = rec.links.find(l => l.primary) ?? rec.links[0];
      saveSessionBinding({ sessionId: rec.sessionId, targetKind: primary?.kind ?? 'portfolio', targetId: primary?.id ?? null, requirementId: primary?.requirementId ?? null, workspacePath: rec.workspaceId, status: 'bound', confidence: 1, payloadJson: JSON.stringify(rec) }, subject);
    }
    for (const oldId of existingIds) if (!keptIds.has(oldId)) deleteSessionBinding(oldId, subject);
  }
  const clearSessionBindings = (subject: string): void => { for (const row of listSessionBindings(subject)) deleteSessionBinding(row.sessionId, subject); };

  function collectAvailableGroupKeys(): readonly string[] {
    const keys = new Set<string>();
    const m = deps.foundation.assets.getEnterprisePackage()?.manifest;
    if (m) {
      for (const s of m.semantics) if (s.groupKey) keys.add(s.groupKey);
      for (const r of m.correlationRules) if (r.groupKey) keys.add(r.groupKey);
      for (const a of m.authorities) if (a.groupKey) keys.add(a.groupKey);
      for (const l of m.layers ?? []) if (l.groupKey) keys.add(l.groupKey);
      for (const cm of m.customModules ?? []) if (cm.groupKey) keys.add(cm.groupKey);
      for (const t of m.topology) { if (t.sourceInstanceId) keys.add(t.sourceInstanceId); if (t.pluginId) keys.add(t.pluginId); }
    }
    for (const q of deps.businessContext.listQuarantines()) if (q.groupKey && q.status !== 'resolved') keys.add(q.groupKey);
    return Object.freeze([...keys]);
  }

  function buildAdapterDetailsPayload() {
    const pkg = deps.foundation.assets.getEnterprisePackage();
    if (!pkg) return null;
    const m = pkg.manifest;
    return {
      packageId: m.packageId, packageVersion: m.packageVersion, digest: pkg.digest,
      approvedBy: pkg.approval.approvedBy, approvedAt: pkg.approval.approvedAt, installedAt: pkg.approval.approvedAt,
      installedPluginName: installedAdapterPluginName ?? null, protocolVersion: m.protocolVersion, sdkVersion: m.sdkVersion,
      topology: m.topology.map(inst => ({ instanceId: inst.instanceId, sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, pluginVersion: inst.pluginVersion, label: inst.label, environment: inst.environment ?? null, targetPlatformVersion: inst.targetPlatformVersion ?? null, authMode: inst.authMode, allowedHosts: inst.allowedHosts, allowedOperations: inst.allowedOperations })),
      correlationRules: m.correlationRules.map(r => ({ ruleId: r.ruleId, description: r.description, fromKinds: r.fromKinds, targetKind: r.targetKind, relationType: r.relationType, matchMode: r.matchMode, sourceField: r.sourceField, pattern: r.pattern ?? null, groupKey: r.groupKey })),
      standards: m.standards.map(s => ({ standardId: s.standardId, category: s.category, title: s.title, summary: s.summary, rules: s.rules })),
      calendarPolicy: m.calendarPolicy ?? null,
      authorities: m.authorities.map(a => ({ declarationId: a.declarationId, sourceInstanceId: a.sourceInstanceId, entityKind: a.entityKind, authoritativeFields: a.authoritativeFields, groupKey: a.groupKey })),
      layers: (m.layers ?? []).map(l => ({ layerId: l.layerId, title: l.title, description: l.description ?? '', presentation: l.presentation, defaultVisible: l.defaultVisible, groupKey: l.groupKey })),
      customModules: (m.customModules ?? []).map(cm => ({ moduleId: cm.moduleId, pluginId: cm.pluginId, entry: cm.entry, exportName: cm.exportName, sha256: cm.sha256, language: cm.language, description: cm.description ?? '', groupKey: cm.groupKey })),
      validationReport: loadValidationReportForDigest(pkg.digest, m.packageId) ?? null
    };
  }

  async function discoverCandidateManifests() {
    const installedDigest = deps.foundation.assets.getEnterprisePackage()?.digest, results: Array<Readonly<Record<string, unknown>>> = [];
    if (!deps.artifactOutputDir || !deps.fsOps.existsSync(deps.artifactOutputDir)) return Object.freeze([]);
    let entries: readonly string[];
    try { entries = deps.fsOps.readdirSync(deps.artifactOutputDir); } catch (e) { void e; return Object.freeze([]); }
    const candidates: Array<{ label: string; manifestPath: string }> = [];
    for (const entryName of entries) {
      if (entryName.startsWith('.')) continue;
      const full = deps.pathOps.join(deps.artifactOutputDir, entryName);
      try {
        const st = deps.fsOps.lstatSync(full);
        if (st.isSymbolicLink()) continue;
        if (st.isFile() && entryName.endsWith('.json') && st.size <= 1048576) candidates.push({ label: entryName, manifestPath: full });
        else if (st.isDirectory()) {
          const nested = deps.pathOps.join(full, 'manifest.json');
          if (deps.fsOps.existsSync(nested)) { const nst = deps.fsOps.lstatSync(nested); if (nst.isFile() && !nst.isSymbolicLink() && nst.size <= 1048576) candidates.push({ label: `${entryName}/manifest.json`, manifestPath: nested }); }
        }
      } catch (e) { void e; }
    }
    for (const item of candidates) {
      try {
        const parsed = JSON.parse(deps.fsOps.readFileSync(item.manifestPath, 'utf8'));
        if (findForbiddenSecretPath(parsed) || !validateAssetPackageManifest(parsed).ok) continue;
        const m = parsed as TrustedAssetPackageManifest, digest = await computeManifestDigest(m);
        results.push(Object.freeze({ fileName: item.label, manifestPath: item.manifestPath, packageId: m.packageId, packageVersion: m.packageVersion, digest, topologyCount: m.topology.length, platforms: Object.freeze([...new Set(m.topology.map(t => t.pluginId))]), layerCount: m.layers?.length ?? 0, standardCount: m.standards.length, alreadyInstalled: digest === installedDigest }));
      } catch (e) { void e; }
    }
    return Object.freeze(results.sort((a, b) => String(b.fileName).localeCompare(String(a.fileName))));
  }

  const ensureObservationWorkspaceDir = (): string => { const d = deps.pathOps.join(deps.dataRootDir, 'observation-workspace'); mkdirSync(d, { recursive: true }); return d; };
  const dispose = (): void => { for (const fn of activeL2Disposers.splice(0)) { try { fn(); } catch (e) { void e; } } };

  return Object.freeze({
    latestValidationReportByDigest, customModulesSourceByDigest,
    stageSetupCandidate, getStagedSetupCandidate, deleteStagedSetupCandidate,
    getInstalledPluginName: () => installedAdapterPluginName,
    setInstalledPluginName: (n: string | undefined) => { installedAdapterPluginName = n; },
    sweepBrowserProfilesOnStartup, purgeSubjectBrowserProfileSync, purgeSubjectBrowserProfileAsync,
    archiveApprovedManifest, loadArchivedManifestByDigest, hasArchivedManifest, loadValidationReportForDigest,
    rebindInstalledPackages, rebindInstalledPackagesAsync, hasValidRollbackTarget, performSafeRollback,
    approveAndPackageAdapter, previewCandidateManifest, saveSessionBinding, listSessionBindings, deleteSessionBinding,
    loadSessionBindings, saveSessionBindings, clearSessionBindings, collectAvailableGroupKeys,
    buildAdapterDetailsPayload, discoverCandidateManifests, ensureObservationWorkspaceDir, dispose
  });
}
