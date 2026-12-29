// Pure deterministic identity, CJK-safe person IDs, UTC+8 civil dates, and safe URL helpers.
// Zero I/O, zero Node builtins, zero imports outside @worknerve/contracts and domains/adapter.

import type { IdentityAlignmentRule } from '@worknerve/contracts/adapter-sdk';
import type { NextGenPerson } from '@worknerve/contracts/nextgen';
import { parseNextGenDate, parseNextGenInstant } from '../nextgen.ts';

export const DEFAULT_BUSINESS_TIME_ZONE = 'Asia/Shanghai' as const;

export type PersonAliasEntry = Readonly<{ canonicalId?: string; canonicalName?: string; aliases: readonly string[] }>;

export type ProjectorIdentityRule = IdentityAlignmentRule &
  Readonly<{ canonicalId?: string; canonicalName?: string; aliases?: readonly string[]; emailDomain?: string }>;

const EMAIL_RE = /^([^@\s]+)@([^@\s]+)$/;
const SAFE_HTTP_URL_RE = /^https?:\/\/[^\s"'<>]+$/i;
const EMBEDDED_CREDS_RE = /^https?:\/\/[^/\s:@]+:[^/\s@]+@/i;

/** Deterministic 32-bit FNV-1a pair encoded as 8 uppercase hex chars (pure TS, zero Node builtins). */
export function stableShortHash(input: string): string {
  const normalized = input.normalize('NFKC');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ (code & 0xff), 0x01000193);
    h2 = Math.imul(h2 ^ ((code >>> 8) ^ (code & 0xff) ^ i), 0x01000193);
  }
  return (((h1 >>> 0) ^ ((h2 << 13) | (h2 >>> 19))) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function slugifyId(input: string, fallback: string): string {
  const trimmed = input.trim();
  const clean = trimmed.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (clean.length > 0 && !/[^\x00-\x7F]/.test(trimmed)) return clean;
  if (clean.length > 0) return `${clean.slice(0, 55)}-${stableShortHash(trimmed)}`;
  return trimmed.length > 0 ? `${fallback}-${stableShortHash(trimmed)}` : fallback;
}

export function slugifyLayerId(input: string, index: number): string {
  const lower = input.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72);
  const candidate = /^[a-z]/.test(lower) ? lower : `layer-${lower || String(index + 1)}`;
  return candidate.slice(0, 79);
}

/** Extracts civil YYYY-MM-DD date of an ISO instant in the given IANA timezone (default Asia/Shanghai UTC+8). */
export function localDateOf(instant: string, timeZone: string = DEFAULT_BUSINESS_TIME_ZONE): string {
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
  } catch {
    const ms = Date.parse(instant);
    if (Number.isFinite(ms) && (timeZone === 'Asia/Shanghai' || timeZone === 'Asia/Singapore')) {
      return new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10);
    }
    return instant.slice(0, 10);
  }
}

/** Coerces civil dates or ISO instants into local-timezone YYYY-MM-DD dates (T3-11, never UTC slice). */
export function coerceValidDate(
  raw: string | undefined,
  timeZone: string = DEFAULT_BUSINESS_TIME_ZONE
): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const direct = parseNextGenDate(trimmed);
  if (direct) return direct;
  const parsedInstant = parseNextGenInstant(trimmed);
  return parsedInstant ? parseNextGenDate(localDateOf(parsedInstant, timeZone)) : undefined;
}

export function coerceValidInstant(raw: string | undefined, maxInstant?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  let parsed = parseNextGenInstant(trimmed);
  if (!parsed) {
    const asDate = parseNextGenDate(trimmed);
    if (asDate) parsed = parseNextGenInstant(`${asDate}T09:00:00Z`);
  }
  if (!parsed) return undefined;
  if (maxInstant && Date.parse(parsed) > Date.parse(maxInstant)) return maxInstant;
  return parsed;
}

/** Preserves safe http/https deep links while rejecting unsafe schemes or embedded credentials. */
export function sanitizeExternalUrl(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_HTTP_URL_RE.test(trimmed) || EMBEDDED_CREDS_RE.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Deterministic CJK-safe person ID derivation (T3-05):
 * Pure ASCII stays `P-<SLUG>`; non-ASCII/CJK gets deterministic hash (`P-U<8HEX>` or `P-<ASCII>-<8HEX>`)
 * so `"张三"` and `"李四"` NEVER collide and are 100% independent of sync arrival order.
 */
export function deriveStablePersonId(canonicalHandle: string, explicitId?: string): string {
  if (explicitId && explicitId.trim().length > 0) {
    const cleanExplicit = explicitId.trim();
    return /^P-[A-Za-z0-9._-]+$/.test(cleanExplicit)
      ? cleanExplicit
      : `P-${slugifyId(cleanExplicit.toUpperCase(), 'MEMBER')}`;
  }
  const trimmed = canonicalHandle.trim();
  const asciiSlug = trimmed.toUpperCase().replace(/[^A-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  if (!/[^\x00-\x7F]/.test(trimmed) && asciiSlug.length > 0) return `P-${asciiSlug}`;
  const hash = stableShortHash(trimmed.normalize('NFKC').toLowerCase());
  return asciiSlug.length > 0 ? `P-${asciiSlug.slice(0, 24)}-${hash}` : `P-U${hash}`;
}

type AliasTarget = Readonly<{ canonicalKey: string; canonicalName?: string; canonicalId?: string }>;

export function createPersonResolver(
  allocId: (preferred: string | undefined, prefix: string) => string,
  identityRules?: readonly ProjectorIdentityRule[],
  personAliases?: readonly PersonAliasEntry[]
) {
  const aliasMap = new Map<string, AliasTarget>();
  const emailAlignedSources = new Set<string>();
  const emailDomainBySource = new Map<string, string>();
  const rulesByDomain = new Map<string, number>();

  const registerAliasGroup = (aliases: readonly string[], canonicalName?: string, canonicalId?: string): void => {
    const cleaned = aliases.map(a => a.trim()).filter(a => a.length > 0);
    if (cleaned.length === 0) return;
    const anchor = (canonicalId ?? canonicalName ?? cleaned[0]!).trim();
    const target: AliasTarget = Object.freeze({
      canonicalKey: anchor.normalize('NFKC').toLowerCase(),
      ...(canonicalName ? { canonicalName: canonicalName.trim() } : {}),
      ...(canonicalId ? { canonicalId: canonicalId.trim() } : {})
    });
    for (const alias of cleaned) aliasMap.set(alias.normalize('NFKC').toLowerCase(), target);
    if (canonicalName) aliasMap.set(canonicalName.trim().normalize('NFKC').toLowerCase(), target);
    if (canonicalId) aliasMap.set(canonicalId.trim().normalize('NFKC').toLowerCase(), target);
  };

  for (const rule of identityRules ?? []) {
    if (rule.aliases && rule.aliases.length > 0) {
      registerAliasGroup(rule.aliases, rule.canonicalName, rule.canonicalId);
    }
    const domain = rule.identityDomain.trim().toLowerCase();
    if (domain) {
      rulesByDomain.set(domain, (rulesByDomain.get(domain) ?? 0) + 1);
      const src = rule.sourceInstanceId.trim().toLowerCase();
      emailAlignedSources.add(src);
      if (rule.emailDomain) emailDomainBySource.set(src, rule.emailDomain.trim().toLowerCase());
    }
  }
  for (const entry of personAliases ?? []) {
    registerAliasGroup(entry.aliases, entry.canonicalName, entry.canonicalId);
  }

  const hasSharedDomain = [...rulesByDomain.values()].some(count => count >= 2);
  const peopleByKey = new Map<string, NextGenPerson>();

  const resolveFromAlias = (target: AliasTarget, fallbackName: string) => ({
    canonicalKey: target.canonicalKey,
    displayName: target.canonicalName ?? fallbackName,
    stableId: deriveStablePersonId(target.canonicalId ?? target.canonicalName ?? target.canonicalKey, target.canonicalId)
  });

  function resolveCanonical(rawRef: string, sourceInstanceId?: string) {
    const trimmed = rawRef.trim();
    const lowered = trimmed.normalize('NFKC').toLowerCase();
    const directAlias = aliasMap.get(lowered);
    if (directAlias) return resolveFromAlias(directAlias, trimmed);

    const emailMatch = EMAIL_RE.exec(trimmed);
    if (emailMatch) {
      const localPart = emailMatch[1]!.trim();
      const domainPart = emailMatch[2]!.trim().toLowerCase();
      const localLower = localPart.normalize('NFKC').toLowerCase();
      const localAlias = aliasMap.get(localLower);
      if (localAlias) return resolveFromAlias(localAlias, localPart);
      const srcLower = sourceInstanceId?.trim().toLowerCase();
      const expectedDomain = srcLower ? emailDomainBySource.get(srcLower) : undefined;
      const shouldAlignEmail =
        hasSharedDomain ||
        (srcLower !== undefined && emailAlignedSources.has(srcLower)) ||
        (identityRules !== undefined && identityRules.length > 0 && !sourceInstanceId);
      if (shouldAlignEmail && (!expectedDomain || expectedDomain === domainPart)) {
        return { canonicalKey: localLower, displayName: localPart, stableId: deriveStablePersonId(localPart) };
      }
    }
    return { canonicalKey: lowered, displayName: trimmed, stableId: deriveStablePersonId(trimmed) };
  }

  function ensurePerson(
    rawRef: string | undefined,
    defaultRole = 'engineering',
    sourceInstanceId?: string
  ): string | undefined {
    if (!rawRef || rawRef.trim().length === 0) return undefined;
    const resolved = resolveCanonical(rawRef, sourceInstanceId);
    const existing = peopleByKey.get(resolved.canonicalKey);
    if (existing) return existing.id;
    const id = allocId(resolved.stableId, 'P');
    peopleByKey.set(
      resolved.canonicalKey,
      Object.freeze({ id, name: resolved.displayName, role: defaultRole, title: '企业成员', team: 'Enterprise' })
    );
    return id;
  }

  return { ensurePerson, listPeople: (): readonly NextGenPerson[] => Object.freeze([...peopleByKey.values()]) };
}
