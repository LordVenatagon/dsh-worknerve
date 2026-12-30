import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { buildExports } from './build.mjs';

// Compare native paths so Windows short names and junctions resolve to the same files.
const canonicalPath = realpathSync.native;

const productPackages = ['contracts', 'presentation', 'worknerve', 'dsh-plugin'];
const coreEntry = 'worknerve/src/index.ts';
const enterpriseHostEntries = new Set([
  'dsh-plugin/src/backend/dsh-unified-host.ts',
  'dsh-plugin/src/backend/enterprise-workshop-host.ts',
  'dsh-plugin/src/backend/adapter-packager.ts',
  'dsh-plugin/src/backend/dsh-workshop-plugin.ts',
  'dsh-plugin/src/backend/cdp-browser-probe.ts'
]);
const enterpriseHostPrefixes = [
  'dsh-plugin/src/backend/enterprise-runtime/',
  'dsh-plugin/src/backend/workshop-plugin/',
  'dsh-plugin/src/backend/v2/'
];
const dshClientReactExternals = new Set([
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime'
]);
const forbiddenLegacyV2Targets = [
  'r101-store',
  'ask-map-analyzer',
  'copilot-session-bridge',
  'browser-exploration',
  'atlas/WorkbenchApp'
];
const V2_MAX_INTERNAL_FANOUT = 14;
const V2_MAX_FILE_LINES = 700;
const DSH_CLIENT_MAX_BYTES = 800_000;
const DSH_HOST_MAX_BYTES = 1_200_000;
function isV2Module(file) {
  return file.includes('/v2/');
}
function isEnterpriseHostEntry(file) {
  return enterpriseHostEntries.has(file) ||
    enterpriseHostPrefixes.some(prefix => file.startsWith(prefix));
}
const enterpriseHostNodeBuiltins = new Set(['node:child_process', 'node:crypto', 'node:fs', 'node:module', 'node:os', 'node:path', 'node:url']);
const coreRuntimeExports = new Set([
  'createManagedWorkNerveRuntime', 'createStructureProbe', 'createWorkNerveRuntime', 'decodeCanonicalSnapshot',
  'evaluateRecoveryGate', 'admitAtGate', 'RECOVERY_GATE_VERSION', 'createNextGenWorkspaceRuntime',
  'openPersistentAdapterFoundation', 'createScopedHttpTransport', 'createWorkshopSession',
  'assembleEnterpriseSubstrate', 'buildMemberOnboardingChecklist', 'rebindSubstrateForIntranet', 'planWorkshopUpdate', 'validateSafeRollback',
  'triageFeedbackSubmission', 'evaluateKnowledgeGuardTransition', 'isQuarantineBlocking', 'validateRollbackSafety',
  'computeManifestDigest',
  'createConfluencePlugin', 'createGitLabPlugin', 'createJenkinsPlugin', 'createICalendarPlugin', 'parseStrictIcsWindow', 'createGitHubPlugin', 'createMattermostPlugin',
  'buildDeclarativeEndpoint', 'buildSyncQueryForInstance', 'compileDeclarativeEndpoints', 'computeDynamicCalendarWindow', 'createJsonPortalPlugin',
  'deriveBaseUrlFromTopology', 'deriveEndpointsForTopologyInstance', 'expandInstanceEndpoints', 'expandPortalEndpoints', 'expandSyncUnits', 'resolveConfiguredPortalPlugins',
  'DEFAULT_STANDARD_CADENCE_MS', 'DEFAULT_CALENDAR_CADENCE_MS', 'MAX_SYNC_BACKOFF_MS', 'DEFAULT_MAX_PAGES_PER_UNIT',
  'isCalendarSource', 'computeSourceCadenceMs', 'computeExponentialBackoffMs', 'entityKindsForSyncCapability', 'createSyncScheduler',
  'analyzeEnterpriseAskMap', 'buildAskMapLlmContext', 'collectRequirementHostArtifacts', 'matchEntityInPrompt',
  'analyzeSetupIntent', 'buildSetupAssemblyInput', 'buildSetupIntentLlmPrompt',
  'DEFAULT_MAX_CONTEXT_CHARS', 'truncateContextText', 'resolveTargetLabelFromSnapshot', 'formatSnapshotContextForTarget', 'formatPortfolioOverviewContext',
  'MAX_LINKS_PER_SESSION', 'sameBusinessTarget', 'canResolveTargetInSnapshot', 'scoreSessionAgainstSnapshot', 'createSessionBindingTransition',
  'projectCustomLayers', 'projectEnterpriseToNextGen', 'createUnifiedBusinessContext',
  'openWorkNerveKernelV2'
]);
const coreTypeExports = new Set([
  'ManagedRecoveryOptions', 'ManagedRuntimeOptions', 'RuntimePorts',
  'KernelV2DeltaListener', 'OpenWorkNerveKernelV2Options', 'WorkNerveKernelV2',
  'BusinessCapabilitiesReport', 'BusinessEvidenceResult', 'BusinessTraverseEdge', 'BusinessTraverseNode',
  'BusinessTraverseOptions', 'BusinessTraverseResult', 'InstallWithRollbackResult',
  'SubmitBusinessFeedbackInput', 'SubmitBusinessFeedbackResult',
  'UnifiedBusinessContextService', 'UnifiedBusinessQueryOptions', 'UnifiedBusinessQueryResult',
  'ProjectCustomLayersInput', 'ProjectedLayerItem', 'ProjectedLayerView',
  'EnterpriseClockSkewWarning', 'EnterpriseNextGenProjection', 'EnterpriseScheduleHistoryEntry',
  'ProjectEnterpriseToNextGenOptions', 'ProjectableCorrelationSnapshot',
  'InstalledPackageSummary', 'LocalCredentialStatusSummary', 'PersistentAdapterFoundation',
  'PersistentAdapterFoundationOptions', 'SubjectGrantInfo', 'StoredPersonalCredential',
  'HttpOperationEndpoint', 'ScopedHttpTransportOptions',
  'HoldoutVerificationCase', 'HoldoutVerificationInput', 'HoldoutVerificationReport',
  'InstanceProbeReport', 'WorkshopApprovalInput', 'WorkshopConfirmRulesInput',
  'WorkshopObservedCluesInput', 'WorkshopSessionOptions', 'WorkshopSessionPhase',
  'WorkshopSessionSnapshot', 'WorkshopStartInput',
  'AssembleEnterpriseSubstrateInput', 'SubstrateCandidate',
  'IntranetRebindOverrides', 'LocalCliProbeStatus', 'MemberLocalCapabilities',
  'MemberLocalCredentialStatus', 'MemberOnboardingChecklist', 'MemberOnboardingItem',
  'ReboundSubstrateCandidate', 'RollbackHistoryEntry', 'RollbackValidationResult',
  'WorkshopUpdatePlan', 'ExternalApprovalRecord', 'InstalledAssetPackage',
  'LayeredStandardEntry', 'ProjectedContextAssets',
  'EvolutionRollbackCheckInput', 'EvolutionRollbackCheckResult', 'KnowledgeGuardEvent',
  'QuarantineTransition', 'TriageFeedbackDecision', 'TriageFeedbackInput',
  'GitHubPluginOptions', 'ICalendarPluginOptions', 'IcsFeedParseOptions', 'IcsFeedParseResult',
  'IcsFeedParser', 'IcsParsedDay', 'IcsParsedEntry',
  'DeclarativeEndpointSpec', 'DeclarativeHttpEndpoint', 'DeclarativeInstanceEndpointSpec',
  'DeclarativeScopeOperationSpec', 'DeclarativeTokenHeader', 'JsonPortalPluginOptions',
  'SyncQueryOptions', 'SyncUnitSpec',
  'SourceSyncStateSnapshot', 'SkippedSourceRecord', 'SyncedEntityCounts', 'SyncUnitRunResult',
  'SyncPageCallbackInput', 'SyncPageCallbackOutput', 'ReconcileBaselineCallbackInput',
  'SyncSchedulerOptions', 'RunScheduledSyncInput', 'RunScheduledSyncResult', 'SyncSchedulerService',
  'AskMapHighlight', 'AskMapAction', 'AskMapSuggestedWorkspace', 'AskMapRequest',
  'AskMapResponse', 'AskMapOutcome', 'AskMapRuntimeHealth', 'AskMapDirectSnapshotInput',
  'AskMapBridgePort', 'AskMapDataSource', 'AskMapLlmPromptPayload', 'MatchedAskEntity',
  'SetupIntentKind', 'ParsedPlatformHint', 'SetupIntentAnalysis',
  'ContextStandardSummary', 'FormatPortfolioOverviewOptions',
  'SessionSearchContextText', 'WorkspaceGitClue', 'TopologyRepoHint', 'SessionTargetSuggestion',
  'StoredSessionLink', 'SessionBindingMutationAction', 'SessionBindingTransitionInput', 'SessionBindingTransitionResult',
  'CorrelationSnapshot', 'MultiHopChain', 'ResolvedRelation',
  'BoundSourceInstance', 'OpenPluginRegistry'
]);
const sourcePattern = /\.[cm]?[jt]sx?$/;
const dynamicLoaders = new Set(['require', 'createRequire', 'eval', 'Function']);
const projectEdges = {
  contracts: [],
  presentation: ['contracts'],
  worknerve: ['contracts'],
  'dsh-plugin': ['contracts', 'worknerve', 'presentation']
};

const inside = (value, directory) => value.startsWith(directory + '/');

function area(file) {
  const [pkg, , layer, owner] = file.split('/');
  if (pkg !== 'worknerve') return layer;
  return layer === 'domains' || layer === 'kernels' ? layer + '/' + owner : layer;
}

const workspacePrefix = 'dsh-plugin/src/client/workspace/';
const workspaceForbidden = {
  styles: new Set(['domain', 'camera', 'session', 'layers', 'map', 'shell', 'i18n', 'icons']),
  i18n: new Set(['domain', 'camera', 'session', 'layers', 'map', 'shell', 'styles', 'icons']),
  icons: new Set(['domain', 'camera', 'session', 'layers', 'map', 'shell', 'styles', 'i18n']),
  domain: new Set(['session', 'map', 'styles']),
  camera: new Set(['layers', 'map', 'shell', 'styles', 'i18n']),
  session: new Set(['map', 'styles']),
  layers: new Set(['session', 'map', 'styles'])
};
const pureKernelFiles = new Set([
  'domain/data.ts', 'domain/geometry.ts', 'domain/phaseTime.ts', 'domain/signals.ts', 'domain/personal.ts',
  'session/observation.ts', 'session/workspaceSessions.ts', 'session/scene.ts', 'session/targetResolve.ts',
  'layers/layerSpec.ts', 'layers/layerModel.ts', 'layers/layerAggregate.ts', 'layers/collisionEngine.ts'
]);

function allowsWorkspaceEdge(from, to) {
  if (!from.startsWith(workspacePrefix) || !to.startsWith(workspacePrefix)) return true;
  const srcRel = from.slice(workspacePrefix.length);
  const dstRel = to.slice(workspacePrefix.length);
  const srcFolder = srcRel.includes('/') ? srcRel.split('/')[0] : '';
  const dstFolder = dstRel.includes('/') ? dstRel.split('/')[0] : '';
  if (!srcFolder || !dstFolder || srcFolder === dstFolder) return true;
  if (workspaceForbidden[srcFolder]?.has(dstFolder)) return false;
  if (pureKernelFiles.has(srcRel) && (dstFolder === 'shell' || dstFolder === 'map' || dstFolder === 'styles')) return false;
  return true;
}

const leanBackendPrefix = 'dsh-plugin/src/backend/enterprise-runtime/';
const leanBackendFiles = new Set([
  'dsh-plugin/src/backend/host.ts',
  'dsh-plugin/src/backend/dsh-unified-host.ts',
  'dsh-plugin/src/backend/live-enterprise-bindings.ts'
]);
const workshopOnlyPrefix = 'dsh-plugin/src/backend/workshop-plugin/';
const workshopOnlyFiles = new Set([
  'dsh-plugin/src/backend/adapter-packager.ts',
  'dsh-plugin/src/backend/dsh-workshop-plugin.ts'
]);

function allowsBackendEdge(from, to) {
  const isLeanSource = from.startsWith(leanBackendPrefix) || leanBackendFiles.has(from);
  if (!isLeanSource) return true;
  return !to.startsWith(workshopOnlyPrefix) && !workshopOnlyFiles.has(to);
}

const allowedKernelAreas = new Set([
  'kernels/authorization',
  'kernels/data',
  'kernels/transaction',
  'kernels/reactive'
]);

function allowsEdge(from, to) {
  const [src] = from.split('/');
  const [dst] = to.split('/');
  const origin = area(from);
  const target = area(to);

  if (src !== dst) {
    if (dst === 'contracts') return true;
    return src === 'dsh-plugin' && (
      (origin === 'backend' && to === coreEntry) ||
      (origin === 'client' && dst === 'presentation')
    );
  }
  if (src === 'dsh-plugin') return origin === target && allowsWorkspaceEdge(from, to) && allowsBackendEdge(from, to);
  if (src !== 'worknerve') return true;
  if (origin === target) return true;

  switch (origin) {
    case 'index.ts':
      return target === 'composition';
    case 'composition':
      return target !== 'index.ts';
    case 'capabilities':
      return target.startsWith('domains/') || allowedKernelAreas.has(target) || target === 'runtime';
    case 'infrastructure':
      return allowedKernelAreas.has(target) || target.startsWith('domains/');
    default:
      if (origin.startsWith('domains/')) {
        return allowedKernelAreas.has(target);
      }
      return false;
  }
}

async function collectSources(path) {
  const sources = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = resolve(path, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Source symlinks are forbidden: ' + file);
    if (entry.isDirectory()) sources.push(...await collectSources(file));
    else if (sourcePattern.test(entry.name)) sources.push(file);
  }
  return sources;
}

function checkCoreSourceExports(ast) {
  for (const node of ast.statements) {
    if (!ts.isExportDeclaration(node) || node.moduleSpecifier?.text !== './composition/index.ts' ||
        !node.exportClause || !ts.isNamedExports(node.exportClause)) {
      throw new Error('Unapproved core source export: ' + coreEntry);
    }
    for (const binding of node.exportClause.elements) {
      const allowed = node.isTypeOnly || binding.isTypeOnly ? coreTypeExports : coreRuntimeExports;
      if (binding.propertyName || !allowed.has(binding.name.text)) {
        throw new Error('Unapproved core source export: ' + binding.name.text);
      }
    }
  }
}

function inspectImports(file, code) {
  const ast = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length || ast.referencedFiles.length ||
      ast.typeReferenceDirectives.length || ast.libReferenceDirectives.length) {
    throw new Error('Invalid source or reference directives: ' + file);
  }

  if (file === coreEntry) checkCoreSourceExports(ast);

  const imports = [];
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) imports.push(node.moduleSpecifier.text);
    } else if (ts.isImportTypeNode(node)) {
      if (!ts.isLiteralTypeNode(node.argument) || !ts.isStringLiteral(node.argument.literal)) {
        throw new Error('Unresolved import type: ' + file);
      }
      imports.push(node.argument.literal.text);
    }
    const dynamicImport = node.kind === ts.SyntaxKind.ImportKeyword &&
      node.parent && ts.isCallExpression(node.parent);
    const loaderReference = ts.isIdentifier(node) && dynamicLoaders.has(node.text);
    if (dynamicImport || ts.isImportEqualsDeclaration(node) || loaderReference) {
      throw new Error('Dynamic or CommonJS loading is forbidden: ' + file);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return imports;
}

function checkCycles(graph) {
  const active = new Set();
  const checked = new Set();
  function check(file) {
    if (active.has(file)) throw new Error('Import cycle through ' + file);
    if (checked.has(file)) return;
    active.add(file);
    for (const target of graph.get(file)) check(target);
    active.delete(file);
    checked.add(file);
  }
  for (const file of graph.keys()) check(file);
}

function admittedAsset(rule, specifier) {
  const asset = rule.assets[specifier];
  const file = resolve(packages, dirname(rule.source), specifier);
  if (asset.category !== 'shared-contract' || !file.startsWith(root + sep) || canonicalPath(file) !== file ||
      createHash('sha256').update(readFileSync(file)).digest('hex') !== asset.sha256) {
    throw new Error('Unapproved build asset: ' + specifier);
  }
  return file;
}

function bundleInputs(rule) {
  if (!rule) return () => false;
  // Follow the installed manifest graph from admitted direct dependencies.
  // CI's frozen install is the version/integrity authority; no second version list is maintained here.
  const entry = createRequire(resolve(packages, rule.source));
  const pending = [...new Set(Object.values(rule.runtimeImports))]
    .map(name => ({ lookup: entry, name, optional: false }));
  const roots = new Set();
  for (const { lookup, name, optional } of pending) {
    let file;
    try { file = canonicalPath(lookup.resolve(name + '/package.json')); } catch (error) {
      if (optional && error.code === 'MODULE_NOT_FOUND') continue;
      throw new Error('Cannot inspect admitted runtime package: ' + name, { cause: error });
    }
    const dir = dirname(file);
    if (roots.has(dir)) continue;
    const meta = JSON.parse(readFileSync(file, 'utf8'));
    if (meta.name !== name || !file.startsWith(root + sep) || !file.split(sep).includes('node_modules')) {
      throw new Error('Unapproved runtime package: ' + name);
    }
    roots.add(dir);
    const next = createRequire(file);
    const deps = { ...meta.dependencies, ...meta.peerDependencies, ...meta.optionalDependencies };
    for (const dep of Object.keys(deps)) {
      const optional = Object.hasOwn(meta.optionalDependencies ?? {}, dep) ||
        meta.peerDependenciesMeta?.[dep]?.optional === true;
      pending.push({ lookup: next, name: dep, optional });
    }
  }
  const assets = new Set(Object.keys(rule.assets).map(specifier => admittedAsset(rule, specifier)));
  return (name) => {
    let actual;
    try { actual = canonicalPath(resolve(packages, name)); } catch { return false; }
    return assets.has(actual) || [...roots].some(path => actual.startsWith(path + sep) && !actual.slice(path.length + 1).split(sep).includes('node_modules'));
  };
}

function entryCategory(pkg, subpath) {
  return pkg === 'presentation' || subpath === './client' ? 'browser-runtime' : 'node-runtime';
}

function sourceCategory(source) {
  const rule = policiesBySource.get(source);
  if (rule) return rule.category;
  const pkg = source.split('/')[0];
  if (pkg === 'presentation' || source.startsWith('dsh-plugin/src/client/')) return 'browser-runtime';
  if (pkg === 'worknerve' || source.startsWith('dsh-plugin/src/backend/')) return 'node-runtime';
  return 'shared';
}

function checkBundle(pkg, subpath, entry, meta, sources, nameFromPackage) {
  const category = entryCategory(pkg, subpath);
  const admittedOwners = new Map();
  const start = nameFromPackage(entry['worknerve-source']);
  const allowedPackages = pkg === 'dsh-plugin'
    ? ['dsh-plugin', 'contracts', subpath === './backend' ? 'worknerve' : 'presentation']
    : [pkg, ...projectEdges[pkg]];
  // A runtime dependency may travel through a public entry into a compatible bundle.
  // Direct third-party imports still belong to the entry that declared them.
  for (const path of Object.keys(meta.inputs)) {
    const source = nameFromPackage(path);
    const rule = policiesBySource.get(source);
    if (!rule) continue;
    if (rule.category !== category || !allowedPackages.includes(source.split('/')[0])) {
      throw new Error('Forbidden bundle runtime entry in ' + pkg + subpath + ': ' + source);
    }
    for (const specifier of Object.keys(rule.assets)) {
      const asset = nameOf(admittedAsset(rule, specifier));
      if (!meta.inputs[path].imports.some(edge => !edge.external && nameFromPackage(edge.path) === asset)) {
        throw new Error('Missing required bundle asset: ' + source + ' -> ' + specifier);
      }
    }
    admittedOwners.set(source, bundleInputs(rule));
  }
  const allowedInput = (name) => [...admittedOwners.values()].some(admits => admits(name));

  if (!Object.values(meta.outputs).some(output => output.entryPoint &&
      nameFromPackage(output.entryPoint) === start)) {
    throw new Error('Missing bundle entry point: ' + pkg + subpath);
  }
  for (const output of Object.values(meta.outputs)) {
    for (const edge of output.imports) {
      if (pkg === 'dsh-plugin' && subpath === './client' && edge.external && dshClientReactExternals.has(edge.path)) {
        continue;
      }
      const owner = externalInputs.get(edge.path)?.source;
      const ownerInput = Object.keys(meta.inputs).find(path => nameFromPackage(path) === owner);
      if (category !== 'node-runtime' || !edge.external || edge.kind !== 'import-statement' ||
          !ownerInput || !meta.inputs[ownerInput].imports.some(input => input.external && input.path === edge.path)) {
        throw new Error('Unbundled dependency: ' + pkg + subpath + ' -> ' + edge.path);
      }
    }
    if (pkg === 'worknerve') {
      const unexpected = output.exports.find(name => !coreRuntimeExports.has(name));
      if (unexpected) throw new Error('Unapproved core bundle export: ' + unexpected);
    }
  }
  for (const [file, input] of Object.entries(meta.inputs)) {
    const source = nameFromPackage(file);
    const sourcePackage = source.split('/')[0];
    if (!allowedInput(source) && (!sources.has(source) || !allowedPackages.includes(sourcePackage) ||
        pkg === 'dsh-plugin' && sourcePackage === pkg && area(source) !== area(start))) {
      throw new Error('Forbidden bundle input in ' + pkg + subpath + ': ' + source);
    }
    for (const edge of input.imports) {
      if (pkg === 'dsh-plugin' && subpath === './client' && edge.external && dshClientReactExternals.has(edge.path)) {
        continue;
      }
      if (edge.external && category === 'node-runtime' && externalInputs.get(edge.path)?.source === source) {
        const { dependency } = externalInputs.get(edge.path);
        if (dependency && manifests.get(pkg).dependencies?.[dependency] !== 'catalog:') {
          throw new Error('Missing catalog dependency for bundle external: ' + pkg + ' -> ' + dependency);
        }
        continue;
      }
      const target = nameFromPackage(edge.path);
      const admitted = allowedInput(target);
      const ownerMismatch = admitted && sources.has(source) && !admittedOwners.get(source)?.(target);
      if (edge.external || ownerMismatch || !admitted && (!sources.has(target) || !allowsEdge(source, target))) {
        throw new Error('Forbidden bundle dependency: ' + source + ' -> ' + edge.path);
      }
    }
  }
}

const root = canonicalPath(process.argv[2] ?? '.');
const mode = process.argv[3] ?? '--all';
if (!['--all', '--source-only', '--bundle-only'].includes(mode)) {
  throw new Error('Unknown architecture check mode: ' + mode);
}
const packages = resolve(root, 'packages');
const inputPolicies = JSON.parse(await readFile(resolve(root, 'scripts/architecture-inputs.json'), 'utf8'));
const policiesBySource = new Map();
const approvedManifestDeps = new Map();
const externalInputs = new Map();
const nameOf = path => relative(packages, path).split(sep).join('/');
const manifests = new Map();
const exportsByName = new Map();
const sources = new Map();

for (const pkg of productPackages) {
  const directory = resolve(packages, pkg);
  const sourceDirectory = resolve(directory, 'src');
  if (canonicalPath(sourceDirectory) !== sourceDirectory) {
    throw new Error('Source root must belong to its package: ' + pkg);
  }
  for (const file of await collectSources(sourceDirectory)) sources.set(nameOf(file), file);

  const manifest = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
  const exports = Object.entries(manifest.exports);
  if (!manifest.private || manifest.imports ||
      (pkg === 'dsh-plugin' && exports.length !== 2)) throw new Error('Unexpected package boundary: ' + pkg);
  if (pkg === 'worknerve' && (exports.length !== 1 || exports[0][0] !== './structure')) {
    throw new Error('Core must expose only the structure entry');
  }
  manifests.set(pkg, manifest);
  for (const [subpath, entry] of exports) {
    const specifier = manifest.name + subpath.slice(1);
    const source = nameOf(resolve(directory, entry['worknerve-source']));
    if (pkg === 'worknerve' && source !== coreEntry) {
      throw new Error('Core structure export must point to its public entry: ' + specifier);
    }
    if (pkg === 'dsh-plugin' && (!['./client', './backend'].includes(subpath) ||
        area(source) !== subpath.slice(2))) {
      throw new Error('Plugin export must stay in its client or backend area: ' + specifier);
    }
    if (!/^\.\/[a-z-]+$/.test(subpath) || exportsByName.has(specifier) || !inside(source, pkg + '/src') || !sources.has(source) ||
        Object.keys(entry).join(',') !== 'types,worknerve-source,default' ||
        entry.types !== entry['worknerve-source'] || entry.default !== './dist/' + subpath.slice(2) + '.js') {
      throw new Error('Invalid package export: ' + specifier);
    }
    const rule = inputPolicies[pkg + '/' + subpath];
    if (rule) {
      if (rule.source !== source || rule.category !== entryCategory(pkg, subpath) ||
          policiesBySource.has(source)) throw new Error('Invalid runtime input policy: ' + specifier);
      policiesBySource.set(source, rule);
      const names = approvedManifestDeps.get(pkg) ?? new Set();
      for (const [request, name] of Object.entries(rule.runtimeImports)) {
        if ((request !== name && !request.startsWith(name + '/')) ||
            manifest.dependencies?.[name] !== 'catalog:') {
          throw new Error('Unapproved runtime dependency declaration: ' + name);
        }
        names.add(name);
      }
      for (const [specifier, external] of Object.entries(rule.externalImports ?? {})) {
        const { source: owner, dependency } = external;
        const builtin = specifier.startsWith('node:');
        if (rule.category !== 'node-runtime' || !inside(owner, pkg + '/src') || !sources.has(owner) ||
            sourceCategory(owner) !== rule.category || externalInputs.has(specifier) ||
            (builtin ? dependency !== undefined : dependency !== specifier || manifest.dependencies?.[dependency] !== 'catalog:')) {
          throw new Error('Invalid runtime external input: ' + specifier);
        }
        externalInputs.set(specifier, external);
        if (dependency) names.add(dependency);
      }
      approvedManifestDeps.set(pkg, names);
    }
    exportsByName.set(specifier, source);
  }
}

if (policiesBySource.size !== Object.keys(inputPolicies).length) throw new Error('Runtime input policy without matching export');
const backendDeps = approvedManifestDeps.get('dsh-plugin') ?? new Set();
for (const { source, dependency } of externalInputs.values()) {
  if (dependency && source.startsWith('worknerve/')) backendDeps.add(dependency);
}
approvedManifestDeps.set('dsh-plugin', backendDeps);
for (const [pkg, manifest] of manifests) {
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const [name, range] of Object.entries(manifest[field] ?? {})) {
      if (field === 'dependencies' && range === 'catalog:' && approvedManifestDeps.get(pkg)?.has(name)) continue;
      if (range !== 'workspace:*' || !projectEdges[pkg].some(dst => manifests.get(dst).name === name)) {
        throw new Error('Forbidden production dependency: ' + manifest.name + ' -> ' + name);
      }
    }
  }
}

if (mode !== '--bundle-only') {
  const graph = new Map();
  for (const [from, file] of sources) {
    const pkg = from.split('/')[0];
    const sourceText = await readFile(file, 'utf8');
    const imports = inspectImports(from, sourceText);

    // ADR-0008 v2 Anti-Goodhart static gates on all v2 modules.
    if (isV2Module(from)) {
      const lineCount = sourceText.split(/\r?\n/).length;
      if (lineCount > V2_MAX_FILE_LINES) {
        throw new Error(`v2 module exceeds max line ceiling (${lineCount} > ${V2_MAX_FILE_LINES}): ${from}`);
      }
      if (pkg !== 'contracts') {
        if (/\b(?:VALID_[A-Z0-9_]*AUTH_MODES|STATIC_API_AUTH_MODES|PORTAL_FORM_MODES)\s*=/.test(sourceText)) {
          throw new Error(`Duplicate protocol authMode whitelist forbidden outside @worknerve/contracts: ${from}`);
        }
        if (/['"]username-password['"]\s*\?\s*['"]basic['"]/.test(sourceText)) {
          throw new Error(`Silent authMode rewrite (username-password -> basic) is forbidden: ${from}`);
        }
      }
      if (from.startsWith('dsh-plugin/src/client/v2/') && /<select\b/i.test(sourceText)) {
        throw new Error(`Raw native <select> element is forbidden in client/v2 (use CustomSelect): ${from}`);
      }
    }

    const targets = [];
    for (const specifier of imports) {
      if (specifier === 'react/jsx-dev-runtime') {
        throw new Error('DSH host __ModuleLoader__ does not expose react/jsx-dev-runtime: ' + from);
      }
      if (from.startsWith('dsh-plugin/src/client/') && dshClientReactExternals.has(specifier)) {
        continue;
      }
      if (externalInputs.get(specifier)?.source === from) continue;
      if (isEnterpriseHostEntry(from) && enterpriseHostNodeBuiltins.has(specifier)) continue;
      const inputRule = policiesBySource.get(from);
      if (inputRule && Object.hasOwn(inputRule.runtimeImports, specifier)) continue;
      if (inputRule && Object.hasOwn(inputRule.assets, specifier)) {
        admittedAsset(inputRule, specifier);
        continue;
      }
      const local = specifier.startsWith('./') || specifier.startsWith('../');
      const to = local ? nameOf(resolve(file, '..', specifier)) : exportsByName.get(specifier);
      const dst = to?.split('/')[0];
      const declared = local ? pkg === dst :
        pkg === dst || manifests.get(pkg).dependencies?.[manifests.get(dst)?.name] === 'workspace:*';
      const targetRule = policiesBySource.get(to);
      if (isV2Module(from) && to && forbiddenLegacyV2Targets.some(marker => to.includes(marker))) {
        throw new Error(`Forbidden legacy import in v2 module: ${from} -> ${to}`);
      }
      if (!to || !sources.has(to) || targetRule && targetRule.category !== sourceCategory(from) ||
          !declared || !allowsEdge(from, to)) {
        throw new Error('Forbidden or unresolved import: ' + from + ' -> ' + specifier);
      }
      targets.push(to);
    }
    if (isV2Module(from)) {
      const uniqueFanout = new Set(targets).size;
      if (uniqueFanout > V2_MAX_INTERNAL_FANOUT) {
        throw new Error(`v2 module exceeds internal import fan-out (${uniqueFanout} > ${V2_MAX_INTERNAL_FANOUT}): ${from}`);
      }
    }
    graph.set(from, targets);
  }
  checkCycles(graph);
  const edges = [...graph.values()].reduce((total, targets) => total + targets.length, 0);
  console.log('Source graph: ' + graph.size + ' modules, ' + edges + ' declared edges');
}
if (mode !== '--source-only') {
  for (const [pkg, manifest] of manifests) {
    const directory = resolve(packages, pkg);
    const graphs = await buildExports(directory, false);
    for (const [subpath, entry] of Object.entries(manifest.exports)) {
      checkBundle(pkg, subpath, entry, graphs[subpath], sources, path => nameOf(resolve(directory, path)));
      console.log(manifest.name + subpath.slice(1) + ' bundle: ' +
        Object.keys(graphs[subpath].inputs).length + ' source inputs');
    }
  }

  const dshHostFile = resolve(packages, 'dsh-plugin/dist/dsh/host.js');
  const dshClientFile = resolve(packages, 'dsh-plugin/dist/dsh/client.js');
  const dshWorkshopHostFile = resolve(packages, 'dsh-plugin/dist/dsh-workshop/host.js');
  const dshGraphFile = resolve(packages, 'dsh-plugin/dist/dsh/graph.json');
  const forbiddenLeanHostMarkers = [
    'adapter-packager.ts',
    'workshop-plugin/cdp-explorer.ts',
    'workshop-plugin/workshop-tools.ts',
    'l2-hot-loader',
    'dsh-workshop-plugin',
    'stripTypeScriptTypes'
  ];
  if (existsSync(dshHostFile) && existsSync(dshWorkshopHostFile)) {
    const leanHostCode = await readFile(dshHostFile, 'utf8');
    const hostBytes = Buffer.byteLength(leanHostCode, 'utf8');
    if (hostBytes > DSH_HOST_MAX_BYTES) {
      throw new Error(`dist/dsh/host.js exceeds byte budget (${hostBytes} > ${DSH_HOST_MAX_BYTES})`);
    }
    if (/\bfrom\s+["']effect["']/.test(leanHostCode)) {
      throw new Error('Retired effect runtime leaked into dist/dsh/host.js');
    }
    for (const marker of forbiddenLeanHostMarkers) {
      if (leanHostCode.includes(marker)) {
        throw new Error('Forbidden Workshop artifact leaked into lean dist/dsh/host.js: ' + marker);
      }
    }
    if (existsSync(dshClientFile)) {
      const clientCode = await readFile(dshClientFile, 'utf8');
      const clientBytes = Buffer.byteLength(clientCode, 'utf8');
      if (clientBytes > DSH_CLIENT_MAX_BYTES) {
        throw new Error(`dist/dsh/client.js exceeds byte budget (${clientBytes} > ${DSH_CLIENT_MAX_BYTES})`);
      }
      if (!clientCode.includes('const exports = module.exports;')) {
        throw new Error('dist/dsh/client.js missing CJS `const exports = module.exports;` wrapper binding');
      }
      if (clientCode.includes('react/jsx-dev-runtime')) {
        throw new Error('dist/dsh/client.js references react/jsx-dev-runtime (unsupported by DSH host)');
      }
      if (/react\.production(?:\.min)?\.js|react\.development\.js/.test(clientCode)) {
        throw new Error('dist/dsh/client.js bundled a duplicate React runtime instead of using DSH host singleton');
      }
    }
    if (existsSync(resolve(packages, 'dsh-plugin/dist/workshop')) ||
        existsSync(resolve(packages, 'dsh-plugin/dist/enterprise-workshop'))) {
      throw new Error('Retired obsolete bundle directory present under packages/dsh-plugin/dist/');
    }
    if (existsSync(dshGraphFile)) {
      const rawGraph = JSON.parse(await readFile(dshGraphFile, 'utf8'));
      const graphInputs = Array.isArray(rawGraph.hostInputs)
        ? rawGraph.hostInputs
        : Array.isArray(rawGraph.inputs)
          ? rawGraph.inputs
          : [];
      for (const inputPath of graphInputs) {
        const normalized = String(inputPath).replace(/\\/g, '/');
        for (const marker of forbiddenLeanHostMarkers) {
          if (normalized.includes(marker)) {
            throw new Error('Forbidden Workshop input in dist/dsh/graph.json: ' + inputPath);
          }
        }
      }
    }
    const workshopHostCode = await readFile(dshWorkshopHostFile, 'utf8');
    if (workshopHostCode.trim().length === 0) {
      throw new Error('Empty Workshop bundle at dist/dsh-workshop/host.js');
    }
    console.log('@worknerve/dsh-plugin dist/dsh host+client physical split & ADR-0008 budgets verified');
  }
}
