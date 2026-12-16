// WN-M3-DP03-RESTORE production recovery gate policy (#71 follow-up).
//
// SCOPE (maintainer D1 option A): conservative fail-closed synthetic restore
// gate criteria. This module is pure and does NOT establish rollback
// resistance, a trusted anchor, or a production recovery plan. Callers must
// supply current trusted inputs out-of-band; this module cannot authenticate
// them and never treats backup-resident self evidence as continuity proof,
// authorization, current approval, or a live delivery instruction.

export const RECOVERY_GATE_VERSION = 'dp03-restore-gate/1';

const CONTINUITY = new Set(['verified', 'unknown', 'broken']);
const CURRENT_TRUSTED_SOURCE = 'current-trusted-host';
const TRUSTED_RECONFIRMATION_SOURCE = 'current-trusted-channel';
const TRUSTED_RECONFIRMATION_AUTHORITY = 'current-host-authority';

const isObject = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonEmpty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const freeze = <T>(value: T): T => Object.freeze(value);

function blockedResult(reasons: any[], extra: any = {}) {
  return freeze({
    gateVersion: RECOVERY_GATE_VERSION,
    decision: 'blocked',
    recoveryClaim: 'unverified',
    continuity: extra.continuity ?? 'unknown',
    admission: 'closed',
    delivery: 'closed',
    realtime: false,
    reconfirmedBaselines: freeze([]),
    history: freeze({ mode: 'history-only', realtime: false, items: freeze([]), receipts: freeze([]) }),
    oldCapabilities: freeze([]),
    notifications: freeze([]),
    missingEvidence: freeze([]),
    ignoredSelfEvidence: freeze(extra.ignored ?? []),
    reasons: freeze(reasons),
    ...extra.extraFields
  });
}

/**
 * Evaluate the restore gate for one synthetic restoration event.
 *
 * @param {unknown} input
 * @returns {Readonly<Record<string, unknown>>}
 */
export function evaluateRecoveryGate(input: any): any {
  if (!isObject(input) || !isObject(input.backup) || !isObject(input.current)) {
    return blockedResult([freeze({ code: 'invalid-input', detail: 'backup and current evidence are required' })]);
  }
  const { backup, current } = input;
  const reasons = [];
  const ignoredSelfEvidence = [];

  // 1. Backup-resident self evidence is recorded but never trusted.
  if (backup.integrityCheck === 'ok') ignoredSelfEvidence.push('sqlite-integrity-check-ok');
  if (backup.marker?.present === true) ignoredSelfEvidence.push('same-directory-marker-present');
  if (list(backup.grants).length > 0) ignoredSelfEvidence.push('backup-contains-old-grant');
  if (list(backup.oldApprovals).length > 0) ignoredSelfEvidence.push('backup-contains-old-approval');
  if (list(backup.oldGuards).length > 0) ignoredSelfEvidence.push('backup-contains-old-guard');

  // 2. Continuity is accepted only from the current trusted host source.
  const rawContinuity = current.continuity;
  const source = current.evidenceSource;
  let continuity;
  if (source === 'conflicting' || list(current.contradictions).length > 0) {
    continuity = 'broken';
    reasons.push(freeze({ code: 'conflicting-current-evidence', detail: 'current evidence contradicts itself or the backup' }));
  } else if (source !== CURRENT_TRUSTED_SOURCE) {
    continuity = 'unknown';
    reasons.push(freeze({ code: 'untrusted-continuity-evidence', detail: `source=${String(source)}` }));
  } else if (!CONTINUITY.has(rawContinuity)) {
    continuity = 'unknown';
    reasons.push(freeze({ code: 'missing-continuity-state', detail: 'current continuity state absent or invalid' }));
  } else {
    continuity = rawContinuity;
    if (continuity === 'unknown') {
      reasons.push(freeze({ code: 'continuity-unknown', detail: 'current trusted host cannot prove continuity' }));
    } else if (continuity === 'broken') {
      reasons.push(freeze({ code: 'continuity-broken', detail: 'current trusted host reports broken continuity' }));
    }
  }

  // 3. Current authorization may only come from a fresh, current trusted
  //    reconfirmation supplied out-of-band; old DB grants/approvals/guards are
  //    never candidates. malformed entries are ignored, not trusted.
  const reconfirmations = list(current.currentTrustedReconfirmations).filter(entry =>
    isObject(entry) &&
    entry.source === TRUSTED_RECONFIRMATION_SOURCE &&
    entry.authority === TRUSTED_RECONFIRMATION_AUTHORITY &&
    isNonEmpty(entry.subject) &&
    isNonEmpty(entry.scope) &&
    entry.fresh === true &&
    entry.derivedFromBackup !== true
  );
  const invalidReconfirmations = list(current.currentTrustedReconfirmations).length - reconfirmations.length;
  if (invalidReconfirmations > 0) {
    ignoredSelfEvidence.push('untrusted-or-stale-reconfirmation-ignored');
  }
  for (const subject of list(backup.grants)) {
    // An old grant that is not independently reconfirmed is not authorization.
    if (!reconfirmations.some(entry => entry.subject === subject)) {
      reasons.push(freeze({ code: 'backup-grant-not-reconfirmed', detail: `subject=${String(subject)}` }));
    }
  }

  const allReconfirmedBaselines = reconfirmations.map(entry => freeze({
    subject: entry.subject,
    scope: entry.scope,
    generation: 'fresh',
    source: 'current-trusted-reconfirmation',
    inheritsBackupGrants: false,
    inheritsOldHandles: false,
    inheritsOldConfirmations: false,
    inheritsPendingReminders: false
  }));

  // 4. Old capabilities never survive into a restored generation. They are
  //    invalidated regardless of any backup content or current evidence.
  const oldCapabilities = [];
  for (const handle of list(backup.handles)) {
    oldCapabilities.push(freeze({
      kind: 'view-handle', id: isNonEmpty(handle?.id) ? handle.id : 'unknown-handle',
      subject: handle?.subject ?? 'unknown', status: 'invalidated', usableInFreshGeneration: false
    }));
  }
  for (const receipt of list(backup.receipts)) {
    oldCapabilities.push(freeze({
      kind: 'receipt', id: isNonEmpty(receipt?.command) ? receipt.command : 'unknown-receipt',
      subject: receipt?.subject ?? 'unknown', status: 'invalidated-for-current-use', usableInFreshGeneration: false
    }));
  }
  for (const token of list(backup.tokens)) {
    oldCapabilities.push(freeze({
      kind: 'token', id: isNonEmpty(token?.id) ? token.id : 'unknown-token',
      status: 'invalidated', usableInFreshGeneration: false
    }));
  }

  // 5. Backup observations/receipts are history-only, never realtime.
  const history = freeze({
    mode: 'history-only',
    realtime: false,
    items: freeze(list(backup.observations).map(item => freeze({
      id: item?.id ?? 'unknown', seenInBackup: item?.seen === true, current: false, realtime: false, historicalOnly: true
    }))),
    receipts: freeze(list(backup.receipts).map(item => freeze({
      command: item?.command ?? 'unknown', generation: item?.generation ?? null, historicalOnly: true, replayableAsCurrent: false
    })))
  });

  // 6. Known newer evidence missing from the backup is unknown, not false and
  //    not resent. Reflected newer evidence still is not trusted as current.
  const missingEvidence = list(current.knownNewerEvidence).map(item => freeze({
    id: item?.id ?? 'unknown',
    kind: item?.kind ?? 'unknown',
    reflectedInBackup: item?.reflectedInBackup === true,
    disposition: item?.reflectedInBackup === true ? 'backup-copy-not-current' : 'unknown-not-fabricated',
    autoResent: false,
    fabricatedAsRealtime: false
  }));
  for (const item of missingEvidence) {
    if (item.reflectedInBackup === false) {
      reasons.push(freeze({ code: 'newer-evidence-missing-from-backup', detail: `${item.kind}:${item.id}` }));
    }
  }

  // 7. Pending/claimed reminders are never auto-resent: pending is held as
  //    unknown, claimed is uncertain-no-replay; accepted is history only.
  const notifications = list(backup.riskIntents).map(intent => {
    const recorded = String(intent?.status ?? 'unknown');
    let disposition;
    if (recorded === 'accepted') disposition = 'history-only';
    else if (recorded === 'claimed') disposition = 'uncertain-no-replay';
    else if (recorded === 'pending') disposition = 'held-unknown-no-auto-resend';
    else disposition = 'held-no-auto-resend';
    return freeze({
      intentKey: intent?.intentKey ?? 'unknown',
      subject: intent?.subject ?? 'unknown',
      recordedStatus: recorded,
      disposition,
      autoResent: false,
      deliveredByGate: false
    });
  });
  reasons.push(freeze({ code: 'delivery-closed', detail: 'old pending/claimed reminders are not dispatched' }));

  // 8. Final fail-closed decision. Broken continuity always blocks. Unknown
  //    continuity may only ever yield an explicitly reconfirmed fresh
  //    baseline and never a claim that recovery succeeded.
  const canOpenFreshBaseline = continuity !== 'broken' && allReconfirmedBaselines.length > 0;
  const decision = canOpenFreshBaseline ? 'fresh-baseline-only' : 'blocked';
  // A blocked gate never exposes an admittable baseline, even if a valid
  // current reconfirmation was supplied alongside broken/unturstworthy evidence.
  const reconfirmedBaselines = decision === 'blocked' ? [] : allReconfirmedBaselines;
  if (continuity === 'broken') {
    // already recorded
  } else if (allReconfirmedBaselines.length === 0) {
    reasons.push(freeze({ code: 'no-current-trusted-reconfirmation', detail: 'no valid current trusted reconfirmation supplied' }));
  } else if (continuity === 'unknown') {
    reasons.push(freeze({ code: 'unverified-continuity-fresh-baseline-only', detail: 'recovery is not claimed; only fresh reconfirmed baselines allowed' }));
  }
  reasons.push(freeze({ code: 'old-confirmations-not-replayed', detail: 'old seen confirmations and reminders never replay as current' }));

  return freeze({
    gateVersion: RECOVERY_GATE_VERSION,
    decision,
    recoveryClaim: 'unverified',
    continuity,
    admission: decision === 'blocked' ? 'closed' : 'fresh-baseline-only',
    delivery: 'closed',
    realtime: false,
    reconfirmedBaselines: freeze(reconfirmedBaselines),
    history,
    oldCapabilities: freeze(oldCapabilities),
    notifications: freeze(notifications),
    missingEvidence: freeze(missingEvidence),
    ignoredSelfEvidence: freeze(ignoredSelfEvidence),
    reasons: freeze(reasons)
  });
}

// Admission helper: given a gate result, decide whether a candidate capability
// or subject may be admitted at all. Anything not explicitly a fresh
// reconfirmed baseline is refused; old handles/receipts are always refused.
export function admitAtGate(gateResult: any, candidate: any): any {
  if (!isObject(gateResult) || gateResult.decision !== 'fresh-baseline-only' || !isObject(candidate)) {
    return freeze({ status: 'blocked', reason: 'gate-blocked', delivery: 'closed' });
  }
  if (candidate.kind === 'view-handle' || candidate.kind === 'receipt' || candidate.kind === 'token') {
    return freeze({ status: 'blocked', reason: 'old-capability-invalidated', delivery: 'closed' });
  }
  if (candidate.kind === 'fresh-baseline' && candidate.issuedBy === 'current-trusted-channel') {
    const allowed = gateResult.reconfirmedBaselines.some((entry: any) =>
      entry.subject === candidate.subject && entry.scope === candidate.scope);
    return allowed
      ? freeze({ status: 'allowed-fresh-baseline-only', subject: candidate.subject, scope: candidate.scope, delivery: 'closed', realtime: false })
      : freeze({ status: 'blocked', reason: 'subject-or-scope-not-reconfirmed', delivery: 'closed' });
  }
  return freeze({ status: 'blocked', reason: 'not-a-fresh-reconfirmed-baseline', delivery: 'closed' });
}
