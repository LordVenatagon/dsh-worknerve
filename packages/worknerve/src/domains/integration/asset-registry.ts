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

export type LayeredStandardEntry = Readonly<{
  sourceScope: AssetScope;
  packageId: string;
  packageVersion: string;
  systemId?: string;
  standard: EnterpriseStandardSpec;
}>;

export type ProjectedContextAssets = Readonly<{
  enterprisePackage?: Readonly<{ packageId: string; packageVersion: string; digest: string }>;
  systemPackages: readonly Readonly<{ systemId: string; packageId: string; packageVersion: string; digest: string }>[];
  standards: readonly LayeredStandardEntry[];
  semantics: readonly SemanticDescriptor[];
  consumptionHints: readonly ConsumptionHint[];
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

  async function prepareInstall(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord
  ): Promise<AdapterResult<PreparedAssetInstall>> {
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

    if (manifest.scope === 'system') {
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
    approval: ExternalApprovalRecord
  ): Promise<AdapterResult<PreparedAssetInstall>> {
    const prepared = await prepareInstall(manifest, approval);
    if (!prepared.ok) return prepared;
    return { ok: true, value: commitPreparedInstall(prepared.value) };
  }

  function unmountSystemPackage(systemId: string): boolean {
    return systemPackages.delete(systemId);
  }

  function projectContextAssets(query: Readonly<{
    systemIds?: readonly string[];
    categories?: readonly EnterpriseStandardCategory[];
    surface?: 'workbench' | 'agent';
  }> = {}): ProjectedContextAssets {
    const allowedCategories = query.categories ? new Set(query.categories) : undefined;
    const standards: LayeredStandardEntry[] = [];
    const semantics: SemanticDescriptor[] = [];
    const consumptionHints: ConsumptionHint[] = [];
    const matchedSystems: { systemId: string; packageId: string; packageVersion: string; digest: string }[] = [];

    const appendFrom = (pkg: InstalledAssetPackage) => {
      for (const standard of pkg.manifest.standards) {
        if (allowedCategories && !allowedCategories.has(standard.category)) continue;
        standards.push(Object.freeze({
          sourceScope: pkg.manifest.scope,
          packageId: pkg.manifest.packageId,
          packageVersion: pkg.manifest.packageVersion,
          ...(pkg.manifest.systemId ? { systemId: pkg.manifest.systemId } : {}),
          standard
        }));
      }
      semantics.push(...pkg.manifest.semantics);
      for (const hint of pkg.manifest.consumptionHints) {
        if (query.surface && hint.surface !== 'both' && hint.surface !== query.surface) continue;
        consumptionHints.push(hint);
      }
    };

    if (enterprisePackage) appendFrom(enterprisePackage);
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
    }

    return Object.freeze({
      ...(enterprisePackage ? {
        enterprisePackage: Object.freeze({
          packageId: enterprisePackage.manifest.packageId,
          packageVersion: enterprisePackage.manifest.packageVersion,
          digest: enterprisePackage.digest
        })
      } : {}),
      systemPackages: Object.freeze(matchedSystems),
      standards: Object.freeze(standards),
      semantics: Object.freeze(semantics),
      consumptionHints: Object.freeze(consumptionHints),
      ...(enterprisePackage?.manifest.calendarPolicy ? { calendarPolicy: enterprisePackage.manifest.calendarPolicy } : {})
    });
  }

  return Object.freeze({
    prepareInstall,
    commitPreparedInstall,
    installPackage,
    unmountSystemPackage,
    getEnterprisePackage: () => enterprisePackage,
    getSystemPackage: (systemId: string) => systemPackages.get(systemId),
    projectContextAssets
  });
}
