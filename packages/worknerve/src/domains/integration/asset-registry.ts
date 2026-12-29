import {
  canonicalStableJson,
  isValidSha256Digest,
  validateAssetPackageManifest,
  type AdapterResult,
  type AssetRevisionImpact,
  type AssetScope,
  type CalendarPolicySpec,
  type ConsumptionHint,
  type EnterpriseStandardCategory,
  type EnterpriseStandardSpec,
  type SemanticDescriptor,
  type SourceTopologyInstance,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';

export type ExternalApprovalRecord = Readonly<{
  approvedDigest: string;
  approvedBy: string;
  approvedAt: string;
}>;

export type InstalledAssetPackage = Readonly<{
  manifest: TrustedAssetPackageManifest;
  digest: string;
  approval: ExternalApprovalRecord;
}>;

export type SpaceOverlayPackage = Readonly<{
  spaceId: string;
  overlayKey: string;
  installed: InstalledAssetPackage;
}>;

export type LayeredStandardEntry = Readonly<{
  sourceScope: AssetScope;
  packageId: string;
  packageVersion: string;
  systemId?: string;
  spaceId?: string;
  standard: EnterpriseStandardSpec;
}>;

export type ProjectedContextAssets = Readonly<{
  spaceId?: string;
  enterprisePackage?: Readonly<{ packageId: string; packageVersion: string; digest: string }>;
  systemPackages: readonly Readonly<{ systemId: string; packageId: string; packageVersion: string; digest: string }>[];
  spaceOverlays?: readonly Readonly<{ spaceId: string; overlayKey: string; packageId: string; packageVersion: string; digest: string }>[];
  standards: readonly LayeredStandardEntry[];
  semantics: readonly SemanticDescriptor[];
  consumptionHints: readonly ConsumptionHint[];
  topology?: readonly SourceTopologyInstance[];
  calendarPolicy?: CalendarPolicySpec;
}>;

export async function computeManifestDigest(manifest: TrustedAssetPackageManifest): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalStableJson(manifest));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex}`;
}

/**
 * Evolution triage (ADR-0005):
 * - Changes to plugins, topology, semantics, correlationRules, identityRules, or
 *   authorities affect data interpretation -> requires KnowledgeGuard quarantine/correction.
 * - Changes strictly to standards, calendarPolicy, or consumptionHints -> refreshes
 *   Trusted Asset Registry projections without quarantining business facts.
 */
export function classifyAssetRevision(
  previous: TrustedAssetPackageManifest,
  next: TrustedAssetPackageManifest
): AssetRevisionImpact {
  const interpretationSections: (keyof TrustedAssetPackageManifest)[] = [
    'plugins',
    'topology',
    'semantics',
    'correlationRules',
    'identityRules',
    'authorities'
  ];
  const changedSections: string[] = [];
  const affectedGroups = new Set<string>();

  for (const section of interpretationSections) {
    if (canonicalStableJson(previous[section]) !== canonicalStableJson(next[section])) {
      changedSections.push(section);
    }
  }

  if (changedSections.length > 0) {
    const collectGroups = (items: readonly { groupKey: string }[]) => {
      for (const item of items) affectedGroups.add(item.groupKey);
    };
    if (changedSections.includes('semantics')) {
      collectGroups(previous.semantics);
      collectGroups(next.semantics);
    }
    if (changedSections.includes('correlationRules')) {
      collectGroups(previous.correlationRules);
      collectGroups(next.correlationRules);
    }
    if (changedSections.includes('authorities')) {
      collectGroups(previous.authorities);
      collectGroups(next.authorities);
    }
    if (affectedGroups.size === 0) affectedGroups.add('topology-or-plugin');
    return Object.freeze({
      impact: 'mapping-correction',
      requiresKnowledgeGuard: true,
      refreshRegistryOnly: false,
      affectedGroups: Object.freeze([...affectedGroups].sort()),
      changedSections: Object.freeze(changedSections)
    });
  }

  const changedStandards: string[] = [];
  const prevStandards = new Map(previous.standards.map(s => [s.standardId, canonicalStableJson(s)]));
  const nextStandards = new Map(next.standards.map(s => [s.standardId, canonicalStableJson(s)]));
  for (const id of new Set([...prevStandards.keys(), ...nextStandards.keys()])) {
    if (prevStandards.get(id) !== nextStandards.get(id)) changedStandards.push(id);
  }
  const policyChanged = canonicalStableJson(previous.calendarPolicy ?? null) !==
    canonicalStableJson(next.calendarPolicy ?? null);
  const hintsChanged = canonicalStableJson(previous.consumptionHints) !==
    canonicalStableJson(next.consumptionHints);
  const layersChanged = canonicalStableJson(previous.layers ?? []) !==
    canonicalStableJson(next.layers ?? []);

  if (changedStandards.length > 0 || policyChanged || hintsChanged || layersChanged) {
    if (policyChanged) changedStandards.push('calendar-policy');
    if (hintsChanged) changedStandards.push('consumption-hints');
    if (layersChanged) changedStandards.push('custom-layers');
    return Object.freeze({
      impact: 'standard-refresh',
      requiresKnowledgeGuard: false,
      refreshRegistryOnly: true,
      affectedGroups: Object.freeze([]),
      changedStandards: Object.freeze(changedStandards.sort())
    });
  }

  return Object.freeze({
    impact: 'no-change',
    requiresKnowledgeGuard: false,
    refreshRegistryOnly: false,
    affectedGroups: Object.freeze([])
  });
}

export type PreparedAssetInstall = Readonly<{
  installed: InstalledAssetPackage;
  revisionImpact?: AssetRevisionImpact;
}>;

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const NUMERIC_ID_RE = /^\d+$/;

type ParsedSemver = Readonly<{
  major: number;
  minor: number;
  patch: number;
  prerelease: readonly string[];
}>;

function parseSemver(version: string): ParsedSemver | undefined {
  const match = SEMVER_RE.exec(version.trim());
  if (!match) return undefined;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return undefined;
  }
  const prerelease = match[4] ? match[4].split('.') : [];
  if (prerelease.some(part => part.length === 0)) return undefined;
  return { major, minor, patch, prerelease };
}

/**
 * Numeric SemVer 2.0.0 comparator. Returns <0 if a < b, 0 if equal, >0 if a > b,
 * or undefined when either version is not valid semver.
 */
export function compareSemver(a: string, b: string): number | undefined {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return undefined;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.min(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === bi) continue;
    const aNum = NUMERIC_ID_RE.test(ai);
    const bNum = NUMERIC_ID_RE.test(bi);
    if (aNum && bNum) return Number(ai) - Number(bi);
    if (aNum) return -1;
    if (bNum) return 1;
    return ai < bi ? -1 : 1;
  }
  return aPre.length - bPre.length;
}

/**
 * Unified Trusted Asset Registry supporting:
 * - 1 active Enterprise Adapter package (cross-platform facts + enterprise-wide standards)
 * - N on-demand mounted System Adapter packages (future vertical system knowledge/resources)
 *
 * Enforces external SHA-256 digest pinning and zero-secret validation.
 */
export function createTrustedAssetRegistry() {
  let enterprisePackage: InstalledAssetPackage | undefined;
  const systemPackages = new Map<string, InstalledAssetPackage>();
  const spaceOverlays = new Map<string, Map<string, InstalledAssetPackage>>();

  function normalizeSpaceId(spaceId: string | undefined): string | undefined {
    if (typeof spaceId !== 'string') return undefined;
    const trimmed = spaceId.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  async function validateAndCheckDigest(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ): Promise<AdapterResult<string>> {
    const valid = validateAssetPackageManifest(manifest);
    if (!valid.ok) {
      return {
        ok: false,
        error: {
          code: 'invalid-data',
          message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason
        }
      };
    }
    if (!approval || !isValidSha256Digest(approval.approvedDigest) ||
        typeof approval.approvedBy !== 'string' || approval.approvedBy.trim().length === 0 ||
        typeof approval.approvedAt !== 'string' || approval.approvedAt.trim().length === 0) {
      return { ok: false, error: { code: 'forbidden', message: 'Valid external approval record required' } };
    }
    const actualDigest = await computeManifestDigest(manifest);
    if (actualDigest !== approval.approvedDigest) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: `Digest mismatch: expected ${approval.approvedDigest}, got ${actualDigest}`
        }
      };
    }
    return { ok: true, value: actualDigest };
  }

  function validateSystemOverlayConstraints(
    manifest: TrustedAssetPackageManifest
  ): AdapterResult<true> {
    if (manifest.calendarPolicy !== undefined) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: 'System package cannot override enterprise calendarPolicy red lines'
        }
      };
    }
    if (manifest.authorities.length > 0) {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: 'System package cannot override enterprise source authority declarations'
        }
      };
    }
    if (manifest.dependsOnEnterprise) {
      if (!enterprisePackage || enterprisePackage.manifest.packageId !== manifest.dependsOnEnterprise.packageId) {
        return {
          ok: false,
          error: {
            code: 'unsupported',
            message: `Missing required enterprise package ${manifest.dependsOnEnterprise.packageId}`
          }
        };
      }
      const cmp = compareSemver(
        enterprisePackage.manifest.packageVersion,
        manifest.dependsOnEnterprise.minVersion
      );
      if (cmp === undefined) {
        return {
          ok: false,
          error: {
            code: 'unsupported',
            message:
              `Invalid semver version comparison: enterprise ${enterprisePackage.manifest.packageVersion} ` +
              `vs minVersion ${manifest.dependsOnEnterprise.minVersion}`
          }
        };
      }
      if (cmp < 0) {
        return {
          ok: false,
          error: {
            code: 'unsupported',
            message:
              `Enterprise package ${enterprisePackage.manifest.packageId}@${enterprisePackage.manifest.packageVersion} ` +
              `is older than required minVersion ${manifest.dependsOnEnterprise.minVersion}`
          }
        };
      }
    }
    return { ok: true, value: true };
  }

  async function prepareInstall(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ): Promise<AdapterResult<PreparedAssetInstall>> {
    const digestRes = await validateAndCheckDigest(manifest, approval);
    if (!digestRes.ok) return digestRes;
    const actualDigest = digestRes.value;

    if (manifest.scope === 'system') {
      const sysValid = validateSystemOverlayConstraints(manifest);
      if (!sysValid.ok) return sysValid;
      const systemId = manifest.systemId!;
      const previous = systemPackages.get(systemId)?.manifest;
      const revisionImpact = previous ? classifyAssetRevision(previous, manifest) : undefined;
      const installed: InstalledAssetPackage = Object.freeze({ manifest, digest: actualDigest, approval });
      return { ok: true, value: Object.freeze({ installed, ...(revisionImpact ? { revisionImpact } : {}) }) };
    }

    const previous = enterprisePackage?.manifest;
    const revisionImpact = previous ? classifyAssetRevision(previous, manifest) : undefined;
    const installed: InstalledAssetPackage = Object.freeze({ manifest, digest: actualDigest, approval });
    return { ok: true, value: Object.freeze({ installed, ...(revisionImpact ? { revisionImpact } : {}) }) };
  }

  function commitPreparedInstall(prepared: PreparedAssetInstall): PreparedAssetInstall {
    const manifest = prepared.installed.manifest;
    if (manifest.scope === 'system') {
      systemPackages.set(manifest.systemId!, prepared.installed);
    } else {
      enterprisePackage = prepared.installed;
    }
    return prepared;
  }

  async function installPackage(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord,
    options?: Readonly<{ spaceId?: string }>
  ): Promise<AdapterResult<PreparedAssetInstall>> {
    const targetSpace = normalizeSpaceId(options?.spaceId);
    if (targetSpace && targetSpace !== 's_root') {
      return installSpaceOverlay(targetSpace, manifest, approval);
    }
    const prepared = await prepareInstall(manifest, approval);
    if (!prepared.ok) return prepared;
    return { ok: true, value: commitPreparedInstall(prepared.value) };
  }

  /**
   * Composable Multi-Space Overlay (B-03):
   * Mounts an additive space-scoped package (system or space-scoped enterprise overlay) onto
   * `spaceId` without clobbering the base enterprise package or unrelated spaces.
   */
  async function installSpaceOverlay(
    spaceId: string,
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ): Promise<AdapterResult<PreparedAssetInstall>> {
    const cleanSpace = normalizeSpaceId(spaceId);
    if (!cleanSpace) {
      return { ok: false, error: { code: 'invalid-data', message: 'Valid non-empty spaceId is required' } };
    }
    const digestRes = await validateAndCheckDigest(manifest, approval);
    if (!digestRes.ok) return digestRes;
    const actualDigest = digestRes.value;
    if (manifest.scope === 'system') {
      const sysValid = validateSystemOverlayConstraints(manifest);
      if (!sysValid.ok) return sysValid;
    }
    const overlayKey = manifest.scope === 'system' ? manifest.systemId! : manifest.packageId;
    let bucket = spaceOverlays.get(cleanSpace);
    if (!bucket) {
      bucket = new Map();
      spaceOverlays.set(cleanSpace, bucket);
    }
    const previous = bucket.get(overlayKey)?.manifest;
    const revisionImpact = previous ? classifyAssetRevision(previous, manifest) : undefined;
    const installed: InstalledAssetPackage = Object.freeze({ manifest, digest: actualDigest, approval });
    bucket.set(overlayKey, installed);
    return { ok: true, value: Object.freeze({ installed, ...(revisionImpact ? { revisionImpact } : {}) }) };
  }

  function unmountSpaceOverlay(spaceId: string, overlayKey: string): boolean {
    const cleanSpace = normalizeSpaceId(spaceId);
    if (!cleanSpace) return false;
    const bucket = spaceOverlays.get(cleanSpace);
    if (!bucket) return false;
    const deleted = bucket.delete(overlayKey);
    if (bucket.size === 0) spaceOverlays.delete(cleanSpace);
    return deleted;
  }

  function listSpaceOverlays(spaceId?: string): readonly SpaceOverlayPackage[] {
    const cleanSpace = normalizeSpaceId(spaceId);
    const out: SpaceOverlayPackage[] = [];
    if (cleanSpace) {
      const bucket = spaceOverlays.get(cleanSpace);
      if (bucket) {
        for (const [overlayKey, installed] of bucket.entries()) {
          out.push(Object.freeze({ spaceId: cleanSpace, overlayKey, installed }));
        }
      }
      return Object.freeze(out);
    }
    for (const [sid, bucket] of spaceOverlays.entries()) {
      for (const [overlayKey, installed] of bucket.entries()) {
        out.push(Object.freeze({ spaceId: sid, overlayKey, installed }));
      }
    }
    return Object.freeze(out);
  }

  function resolveSpaceTopology(
    spaceId?: string,
    systemIds?: readonly string[]
  ): readonly SourceTopologyInstance[] {
    const bySourceId = new Map<string, SourceTopologyInstance>();
    const addTopology = (pkg: InstalledAssetPackage | undefined) => {
      if (!pkg) return;
      for (const inst of pkg.manifest.topology) {
        bySourceId.set(inst.sourceInstanceId, inst);
      }
    };
    addTopology(enterprisePackage);
    for (const systemId of systemIds ?? []) {
      addTopology(systemPackages.get(systemId));
    }
    const cleanSpace = normalizeSpaceId(spaceId);
    if (cleanSpace) {
      const bucket = spaceOverlays.get(cleanSpace);
      if (bucket) {
        for (const overlay of bucket.values()) {
          addTopology(overlay);
        }
      }
    }
    return Object.freeze([...bySourceId.values()]);
  }

  function unmountSystemPackage(systemId: string): boolean {
    return systemPackages.delete(systemId);
  }

  function projectContextAssets(query: Readonly<{
    spaceId?: string;
    systemIds?: readonly string[];
    categories?: readonly EnterpriseStandardCategory[];
    surface?: 'workbench' | 'agent';
  }> = {}): ProjectedContextAssets {
    const allowedCategories = query.categories ? new Set(query.categories) : undefined;
    const standards: LayeredStandardEntry[] = [];
    const semantics: SemanticDescriptor[] = [];
    const consumptionHints: ConsumptionHint[] = [];
    const matchedSystems: { systemId: string; packageId: string; packageVersion: string; digest: string }[] = [];
    const matchedOverlays: { spaceId: string; overlayKey: string; packageId: string; packageVersion: string; digest: string }[] = [];
    const includedDigests = new Set<string>();

    const appendFrom = (pkg: InstalledAssetPackage, overlaySpaceId?: string) => {
      for (const standard of pkg.manifest.standards) {
        if (allowedCategories && !allowedCategories.has(standard.category)) continue;
        standards.push(Object.freeze({
          sourceScope: pkg.manifest.scope,
          packageId: pkg.manifest.packageId,
          packageVersion: pkg.manifest.packageVersion,
          ...(pkg.manifest.systemId ? { systemId: pkg.manifest.systemId } : {}),
          ...(overlaySpaceId ? { spaceId: overlaySpaceId } : {}),
          standard
        }));
      }
      semantics.push(...pkg.manifest.semantics);
      for (const hint of pkg.manifest.consumptionHints) {
        if (query.surface && hint.surface !== 'both' && hint.surface !== query.surface) continue;
        consumptionHints.push(hint);
      }
    };

    if (enterprisePackage) {
      appendFrom(enterprisePackage);
      includedDigests.add(enterprisePackage.digest);
    }
    const requestedSystems = query.systemIds ?? [];
    for (const systemId of requestedSystems) {
      const sysPkg = systemPackages.get(systemId);
      if (!sysPkg) continue;
      matchedSystems.push(Object.freeze({
        systemId,
        packageId: sysPkg.manifest.packageId,
        packageVersion: sysPkg.manifest.packageVersion,
        digest: sysPkg.digest
      }));
      appendFrom(sysPkg);
      includedDigests.add(sysPkg.digest);
    }

    const cleanSpace = normalizeSpaceId(query.spaceId);
    if (cleanSpace) {
      const bucket = spaceOverlays.get(cleanSpace);
      if (bucket) {
        for (const [overlayKey, overlayPkg] of bucket.entries()) {
          matchedOverlays.push(Object.freeze({
            spaceId: cleanSpace,
            overlayKey,
            packageId: overlayPkg.manifest.packageId,
            packageVersion: overlayPkg.manifest.packageVersion,
            digest: overlayPkg.digest
          }));
          if (!includedDigests.has(overlayPkg.digest)) {
            appendFrom(overlayPkg, cleanSpace);
            includedDigests.add(overlayPkg.digest);
          }
        }
      }
    }

    const mergedTopology = cleanSpace ? resolveSpaceTopology(cleanSpace, requestedSystems) : undefined;

    return Object.freeze({
      ...(cleanSpace ? { spaceId: cleanSpace } : {}),
      ...(enterprisePackage ? {
        enterprisePackage: Object.freeze({
          packageId: enterprisePackage.manifest.packageId,
          packageVersion: enterprisePackage.manifest.packageVersion,
          digest: enterprisePackage.digest
        })
      } : {}),
      systemPackages: Object.freeze(matchedSystems),
      ...(cleanSpace ? { spaceOverlays: Object.freeze(matchedOverlays) } : {}),
      standards: Object.freeze(standards),
      semantics: Object.freeze(semantics),
      consumptionHints: Object.freeze(consumptionHints),
      ...(mergedTopology ? { topology: mergedTopology } : {}),
      ...(enterprisePackage?.manifest.calendarPolicy ? { calendarPolicy: enterprisePackage.manifest.calendarPolicy } : {})
    });
  }

  return Object.freeze({
    prepareInstall,
    commitPreparedInstall,
    installPackage,
    installSpaceOverlay,
    unmountSpaceOverlay,
    listSpaceOverlays,
    resolveSpaceTopology,
    unmountSystemPackage,
    getEnterprisePackage: () => enterprisePackage,
    getSystemPackage: (systemId: string) => systemPackages.get(systemId),
    projectContextAssets
  });
}
