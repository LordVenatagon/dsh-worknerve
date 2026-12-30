import type {
  CanonicalPerson,
  ExternalPrincipalRef,
  ParticipantRef,
  ParticipantRole,
  PersonIdentityBinding,
  PrincipalKind
} from '@worknerve/contracts/kernel';

const VERIFIED_BINDING_MODES: ReadonlySet<PersonIdentityBinding['verifiedBy']> = new Set([
  'sso-id',
  'human-confirmed',
  'local-git-self'
]);

const BOT_PATTERN =
  /(?:^|[-_.\s])bot$|\[bot\]$|^gitlab-ci$|^jenkins-bot$|^ci-bot$|^github-actions$|^dependabot|^renovate|^jenkins$/i;

const SERVICE_PATTERN =
  /^(?:svc|service)[-_.]|[-_.]service$|^system$|^webhook[-_.]?|^no-?reply$/i;

export type IdentityState = Readonly<{
  accountsByKey: Readonly<Record<string, ExternalPrincipalRef>>;
  bindingsByKey: Readonly<Record<string, PersonIdentityBinding>>;
}>;

export function createEmptyIdentityState(): IdentityState {
  return {
    accountsByKey: {},
    bindingsByKey: {}
  };
}

/**
 * Deterministic external account key strictly scoped by `(sourceInstanceId, externalId|email)`.
 * NEVER uses `displayName` and NEVER strips email domains.
 */
export function makeExternalAccountKey(ref: ExternalPrincipalRef): string {
  const instance = ref.sourceInstanceId.trim();
  const externalId = ref.externalId.trim().toLowerCase();
  if (externalId.length > 0) {
    return `${instance}::${externalId}`;
  }
  const email = (ref.email ?? '').trim().toLowerCase();
  if (email.length > 0) {
    return `${instance}::${email}`;
  }
  return `${instance}::anonymous`;
}

/**
 * Classifies a principal as `'human' | 'bot' | 'service'` using explicit `ref.kind`
 * or conservative heuristics so CI/automation bots are never projected as human owners.
 */
export function classifyPrincipalKind(ref: ExternalPrincipalRef): PrincipalKind {
  if (ref.kind === 'human' || ref.kind === 'bot' || ref.kind === 'service') {
    return ref.kind;
  }
  const emailLocal = (ref.email ?? '').trim().split('@')[0] ?? '';
  const probes = [ref.externalId.trim(), emailLocal, (ref.displayName ?? '').trim()].filter(
    (token) => token.length > 0
  );
  for (const token of probes) {
    if (BOT_PATTERN.test(token)) return 'bot';
  }
  for (const token of probes) {
    if (SERVICE_PATTERN.test(token)) return 'service';
  }
  return 'human';
}

function normalizeRef(ref: ExternalPrincipalRef): ExternalPrincipalRef {
  const sourceInstanceId = ref.sourceInstanceId.trim();
  const externalId = ref.externalId.trim();
  const email = ref.email?.trim() || undefined;
  const displayName = ref.displayName?.trim() || undefined;
  const kind = classifyPrincipalKind(ref);
  return {
    sourceInstanceId,
    externalId,
    ...(email ? { email } : {}),
    ...(displayName ? { displayName } : {}),
    kind
  };
}

function mergeAccountRef(
  prev: ExternalPrincipalRef | undefined,
  next: ExternalPrincipalRef
): ExternalPrincipalRef {
  const normalized = normalizeRef(next);
  if (!prev) return normalized;
  const kind = next.kind ?? prev.kind ?? normalized.kind;
  return {
    sourceInstanceId: normalized.sourceInstanceId || prev.sourceInstanceId,
    externalId: normalized.externalId || prev.externalId,
    ...(normalized.email ?? prev.email ? { email: normalized.email ?? prev.email } : {}),
    ...(normalized.displayName ?? prev.displayName
      ? { displayName: normalized.displayName ?? prev.displayName }
      : {}),
    ...(kind ? { kind } : {})
  };
}

/** Records an observed external account without auto-merging by displayName or email local-part. */
export function observeExternalAccount(
  state: IdentityState,
  ref: ExternalPrincipalRef
): IdentityState {
  const key = makeExternalAccountKey(ref);
  const merged = mergeAccountRef(state.accountsByKey[key], ref);
  return {
    accountsByKey: {
      ...state.accountsByKey,
      [key]: merged
    },
    bindingsByKey: state.bindingsByKey
  };
}

/**
 * Applies a verified `PersonIdentityBinding` (`sso-id | human-confirmed | local-git-self`)
 * to merge confirmed accounts into a single `CanonicalPerson`.
 */
export function applyIdentityBinding(
  state: IdentityState,
  binding: PersonIdentityBinding
): IdentityState {
  if (!VERIFIED_BINDING_MODES.has(binding.verifiedBy)) {
    return state;
  }
  const personId = binding.personId.trim();
  if (!personId) return state;

  const account = normalizeRef(binding.account);
  const key = makeExternalAccountKey(account);
  const normalizedBinding: PersonIdentityBinding = {
    personId,
    account,
    verifiedBy: binding.verifiedBy,
    boundAt: binding.boundAt
  };

  return {
    accountsByKey: {
      ...state.accountsByKey,
      [key]: mergeAccountRef(state.accountsByKey[key], account)
    },
    bindingsByKey: {
      ...state.bindingsByKey,
      [key]: normalizedBinding
    }
  };
}

/** Resolves the canonical `personId` for an external account (unmerged unless explicitly bound). */
export function resolveCanonicalPersonId(
  state: IdentityState,
  ref: ExternalPrincipalRef
): string {
  const key = makeExternalAccountKey(ref);
  const binding = state.bindingsByKey[key];
  return binding ? binding.personId : `acct::${key}`;
}

function lookupParticipantRole(
  ref: ExternalPrincipalRef,
  accountKey: string,
  personId: string,
  roles?: Readonly<Record<string, ParticipantRole>>
): ParticipantRole {
  const rawRole =
    roles?.[accountKey] ??
    roles?.[ref.externalId] ??
    (ref.email ? roles?.[ref.email] : undefined) ??
    roles?.[personId] ??
    'contributor';

  const kind = classifyPrincipalKind(ref);
  if (kind !== 'human' && rawRole === 'owner') {
    return 'contributor';
  }
  return rawRole;
}

/**
 * Resolves multi-role `ParticipantRef[]` for an entity, keeping bots/services out of human `owner`
 * and deduplicating `(personId, role)` pairs deterministically.
 */
export function resolveParticipants(
  state: IdentityState,
  accountRefs: readonly ExternalPrincipalRef[],
  roles?: Readonly<Record<string, ParticipantRole>>
): readonly ParticipantRef[] {
  const seen = new Set<string>();
  const resolved: ParticipantRef[] = [];
  for (const ref of accountRefs) {
    const key = makeExternalAccountKey(ref);
    const personId = resolveCanonicalPersonId(state, ref);
    const effectiveRef = state.accountsByKey[key] ?? ref;
    const role = lookupParticipantRole(effectiveRef, key, personId, roles);
    const dedupeKey = `${personId}::${role}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    resolved.push({ personId, role });
  }
  return resolved;
}

/** Materializes all distinct `CanonicalPerson` records deterministically sorted by `personId`. */
export function projectCanonicalPeople(state: IdentityState): readonly CanonicalPerson[] {
  const grouped = new Map<
    string,
    { accounts: Map<string, ExternalPrincipalRef>; isSelf: boolean }
  >();

  const register = (key: string, ref: ExternalPrincipalRef, isSelf: boolean): void => {
    const binding = state.bindingsByKey[key];
    const personId = binding ? binding.personId : `acct::${key}`;
    let bucket = grouped.get(personId);
    if (!bucket) {
      bucket = { accounts: new Map(), isSelf: false };
      grouped.set(personId, bucket);
    }
    bucket.accounts.set(key, mergeAccountRef(bucket.accounts.get(key), ref));
    if (isSelf) bucket.isSelf = true;
  };

  for (const [key, ref] of Object.entries(state.accountsByKey)) {
    const binding = state.bindingsByKey[key];
    register(key, ref, binding?.verifiedBy === 'local-git-self');
  }
  for (const [key, binding] of Object.entries(state.bindingsByKey)) {
    register(key, binding.account, binding.verifiedBy === 'local-git-self');
  }

  const people: CanonicalPerson[] = [];
  for (const personId of [...grouped.keys()].sort()) {
    const bucket = grouped.get(personId)!;
    const accounts = [...bucket.accounts.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, ref]) => ref);

    let kind: PrincipalKind = 'human';
    if (accounts.length > 0) {
      const kinds = accounts.map((acc) => classifyPrincipalKind(acc));
      if (kinds.every((k) => k === 'bot')) kind = 'bot';
      else if (kinds.every((k) => k === 'service')) kind = 'service';
      else if (kinds.every((k) => k !== 'human')) kind = kinds[0] ?? 'bot';
    }

    const displayName =
      accounts.find((acc) => acc.displayName)?.displayName ??
      accounts.find((acc) => acc.email)?.email ??
      accounts[0]?.externalId ??
      personId;

    const primaryEmail = accounts.find((acc) => acc.email)?.email;

    people.push({
      personId,
      kind,
      displayName,
      ...(primaryEmail ? { primaryEmail } : {}),
      accounts,
      ...(bucket.isSelf ? { isSelf: true } : {})
    });
  }
  return people;
}
