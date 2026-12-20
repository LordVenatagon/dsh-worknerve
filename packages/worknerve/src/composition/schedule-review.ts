import type { NextGenSourceSnapshot, NextGenApplyResult } from '@worknerve/contracts/nextgen';
import { canonicalJsonText, parseNextGenInstant } from '../domains/adapter/nextgen.ts';
import { readReleaseLog, type ReleaseObservation, type ReleaseReader } from '../domains/adapter/release-log.ts';
import { mapRelease, nativeReleaseText, type pinReleaseSource } from '../domains/adapter/release-mapping.ts';
import { cedarNotice as notice, nextReview } from '../domains/evolution/schedule-review.ts';
import type { NextGenStore, ScheduleCommit } from '../infrastructure/nextgen-store.ts';
import type { ReviewBasis, ReviewRecord } from '../infrastructure/schedule-review.ts';
import { sha256Hex } from './digest.ts';
import { digestText, packageText, readPackage } from './release-package.ts';
import { boundedSourceRead } from './source-read.ts';

export type Commit = (raw: NextGenSourceSnapshot, epoch: number, schedule: ScheduleCommit,
  authorized: () => boolean) => Promise<NextGenApplyResult>;

type Target = ReturnType<typeof pinReleaseSource>['target'];
type Port = (after: number, authorized: () => boolean, signal: AbortSignal) => ReleaseReader;
const material = packageText(notice.scope, notice.candidate, notice.terms);
const replacement = () => readPackage(material, notice.scope, notice.candidate);

// Compare the same authorized observation twice. The original edition digest
// includes the member binding. The public fixture pin is a separate check of
// the synthetic contents; it cannot supply an account or a grant.
async function evidence(target: Target, observation: ReleaseObservation) {
  const at = parseNextGenInstant(observation.records[2].data.time);
  if (!at) return;
  return {
    local: await sha256Hex(nativeReleaseText(target.key, observation, at)),
    sample: await digestText(nativeReleaseText(notice.reference, observation, at))
  };
}

async function replayCorrection(target: Target, seven: ReleaseObservation, eight: ReleaseObservation) {
  if (target.tenant !== notice.scope.tenant || target.project !== notice.scope.project ||
      target.ticket !== notice.scope.ticket || target.rule.id !== 'cedar.window.v1' ||
      await digestText(material) !== notice.artifact) return;
  const first = await evidence(target, seven), second = await evidence(target, eight);
  if (first?.sample !== notice.sample7 || second?.sample !== notice.sample8) return;
  const old = mapRelease(target, seven);
  const rejected = mapRelease(target, eight);
  const revised = { ...target, rule: replacement() };
  const environment = mapRelease(revised, seven);
  const actual = mapRelease(revised, eight);
  const unchanged = seven.records[0].data[revised.rule.field];
  if (old.status !== 'ok' || rejected.status !== 'invalid' || rejected.reason !== 'field' ||
      environment.status !== 'invalid' || environment.reason !== 'field' || actual.status !== 'ok' ||
      old.candidate.date !== notice.accepted || old.candidate.prior !== unchanged || unchanged !== notice.initial ||
      eight.records[0].data.shipOn !== old.candidate.date || actual.candidate.prior !== unchanged ||
      actual.candidate.date !== notice.delivery || old.origin.auditId !== 'CEDAR-7' || actual.origin.auditId !== 'CEDAR-8') return;
  // A rejected edit alone never proves "unchanged". The notice plus the
  // original card and the next approved edit establish the common date.
  const report = { scope: notice.scope, notice: notice.reference, artifact: notice.artifact,
    samples: [first.sample, second.sample], candidate: notice.candidate, operation: notice.operation,
    evidence: [old.candidate.basis, actual.candidate.basis], prior: old.origin.rule, rule: revised.rule.id,
    unchanged, next: actual.candidate.date, environment: old.candidate.date };
  return { first: first.local, second: second.local, report, reportDigest: await digestText(canonicalJsonText(report)) };
}

export function scheduleCorrection(store: NextGenStore, target: Target, port: Port, commit: Commit, closed: () => boolean) {
  const review = store.review!;
  type Decision = 'verify' | 'approve';
  type Replay = NonNullable<Awaited<ReturnType<typeof replayCorrection>>>;
  let plan: { operation: Decision; ticket: string; until: number; basis: ReviewBasis; revision: number; proof: Replay } | undefined;
  let checking: AbortController | undefined;
  const blocked = { status: 'blocked' } as const;
  const stale = { status: 'stale' } as const;
  const ok = { status: 'ok' } as const;
  function current(before: ReviewBasis, row: ReviewRecord) {
    if (closed()) return false;
    const now = review.basis(), cursor = store.scheduleCursor();
    return !!now && now.epoch === before.epoch && now.generation === before.generation &&
      now.installation === before.installation && now.version === before.version && now.digest === before.digest &&
      review.read()?.revision === row.revision && cursor?.revision === 7 && cursor.digest === row.first &&
      cursor.stream === target.key && !cursor.pendingThrough;
  }

  // A delayed browser submission must not cross a withdrawal or re-grant,
  // even if the same immutable edition is still current in both periods.
  let form: { generation: number; epoch: number; receipt: string } | undefined;
  function receipt() {
    const scope = review.basis();
    if (!scope) return;
    const { generation, epoch } = scope;
    if (!form || form.generation !== generation || form.epoch !== epoch)
      form = { generation, epoch, receipt: globalThis.crypto.randomUUID() };
    return form.receipt;
  }
  function projection() {
    const state = review.projection();
    if (!state || state.reported || (state.phase !== 'available' && state.phase !== 'pending')) return state;
    return { ...state, reportReceipt: receipt() };
  }
  function report(version: number, digest: string, token: string | undefined) {
    if (!token || token !== receipt()) return false;
    const row = review.read(), basis = review.basis();
    if (!row || !basis || basis.version !== version || basis.digest !== digest ||
        row.base !== version || !current(basis, row)) return false;
    if (row.reported) return true;
    const next = nextReview(row, 'report');
    if (!next) return false;
    review.change('report', { ...row, ...next }, basis);
    return true;
  }

  // Rejecting the page remains a normal mapper outcome. Record one bounded
  // diagnostic; do not infer a corrected meaning from the field name.
  async function diagnose(observation: ReleaseObservation, authorized: () => boolean) {
    const row = review.read(), basis = review.basis();
    if (!row || !basis || row.diagnostic || observation.sequence !== 8 || !authorized()) return;
    const next = nextReview(row, 'diagnostic');
    const proof = await evidence(target, observation);
    if (next && proof && authorized() && current(basis, row))
      review.change('diagnostic', { ...row, ...next, second: proof.local }, basis);
  }

  async function replay(basis: ReviewBasis, row: ReviewRecord) {
    if (!row.second || store.scheduleDelay(target.key) || !current(basis, row)) return;
    const controller = new AbortController();
    checking = controller;
    try {
      const proof = await boundedSourceRead(controller.signal, async signal => {
        const authorized = () => !signal.aborted && current(basis, row);
        const a = await readReleaseLog(target, port(6, authorized, signal));
        if (!authorized() || a.status !== 'ok') return;
        const b = await readReleaseLog(target, port(7, authorized, signal));
        if (!authorized() || b.status !== 'ok') return;
        return replayCorrection(target, a.observation, b.observation);
      });
      if (proof && proof.first === row.first && proof.second === row.second && current(basis, row)) return proof;
    } finally { if (checking === controller) checking = undefined; }
  }

  async function run(line: string) {
    const row = review.read(), basis = review.basis();
    if (!row || !basis || !current(basis, row)) return blocked;
    if (line === 'report') return report(basis.version, basis.digest, receipt()) ? ok : blocked;
    if (line.startsWith('confirm ')) {
      const ticket = plan;
      plan = undefined;
      if (!ticket || line !== 'confirm ' + ticket.ticket || Date.now() >= ticket.until ||
          row.revision !== ticket.revision || !current(ticket.basis, row)) return stale;
      const { operation, proof } = ticket;
      const next = nextReview(row, operation);
      if (!next || (operation === 'approve' && proof.reportDigest !== row.reportDigest)) return stale;
      review.change(operation, { ...row, ...next, reportDigest: proof.reportDigest,
        ...(operation === 'approve' && { replacement: proof.report.artifact, approvalEpoch: basis.epoch }) }, basis, ticket.ticket);
      return ok;
    }
    if (line !== 'verify' && line !== 'approve' && line !== 'reject' && line !== 'correct' && line !== 'resume')
      return blocked;
    const next = nextReview(row, line);
    if (!next) return blocked;
    if (line === 'reject') {
      review.change('reject', { ...row, ...next, approvalEpoch: undefined, replacement: undefined }, basis);
      return ok;
    }
    const previous = store.readCurrentSnapshot();
    const requirement = previous?.requirements[0];
    if (!previous || !requirement || requirement.id !== target.ticket || requirement.scheduleCoverage !== 'complete')
      return blocked;
    if (line === 'resume') {
      if (requirement.changes.length || requirement.currentPlan !== notice.initial ||
          row.replacement !== notice.artifact || !row.reportDigest) return blocked;
      review.change('resume', { ...row, ...next }, basis);
      return ok;
    }
    const [change] = requirement.changes;
    if (requirement.changes.length !== 1 || change.basis?.id !== 'CEDAR-7' ||
        row.base !== basis.version || requirement.currentPlan !== notice.accepted ||
        requirement.originalPlan !== notice.initial) return blocked;
    const proof = await replay(basis, row);
    if (!proof || (line !== 'verify' && row.reportDigest !== proof.reportDigest)) return blocked;
    if (line !== 'correct') {
      const ticket = globalThis.crypto.randomUUID();
      plan = { ticket, operation: line, until: Date.now() + 120000, proof, revision: row.revision, basis };
      return { status: 'confirm', operation: line, ticket, digest: proof.report.artifact,
        reportDigest: proof.reportDigest, target: proof.report } as const;
    }
    if (row.approvalEpoch !== basis.epoch || row.replacement !== notice.artifact) return blocked;
    const { sourceRevision, observedAt, businessTimeZone, people, documents, systems,
      events, evidence, agentActivities, edges } = previous;
    const corrected: NextGenSourceSnapshot = {
      schema: 'worknerve.nextgen.source.v1', sourceRevision, observedAt, businessTimeZone,
      requirements: [{ ...requirement, currentPlan: proof.report.unchanged, changes: [] }],
      people, documents, systems, events, evidence, agentActivities, edges
    };
    const result = await commit(corrected, basis.epoch, { cursor: store.scheduleCursor()!, subject: target.subject,
      generation: basis.generation, expectedVersion: basis.version, review: { action: 'correct', record: { ...row, ...next } }
    }, () => current(basis, row));
    return result.status === 'ok' ? ok : blocked;
  }
  return {
    report, projection, diagnose, run,
    rule(row: ReviewRecord) {
      if (row.replacement !== notice.artifact || !row.reportDigest) throw Error('Unverified replacement');
      return replacement();
    },
    confirming: (line: string) => !!plan && line === 'confirm ' + plan.ticket,
    cancel() { plan = undefined; checking?.abort(); }
  };
}
