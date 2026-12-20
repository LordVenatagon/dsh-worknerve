import type { NextGenCalendarSubscription, NextGenWorkspaceObservation } from '@worknerve/contracts/nextgen';
import { cedarAction, cedarEvidence, cedarIdentity, cedarProfile, cedarProfiles, type CedarTrial } from '../domains/integration/cedar.ts';
import { releaseProfile, type ReleaseSource } from '../domains/adapter/release-mapping.ts';
import { releaseRules } from '../domains/adapter/release-rules.ts';
import type { InstalledProfile } from '../infrastructure/adapter-installation.ts';
import type { NextGenStore } from '../infrastructure/nextgen-store.ts';
import { sha256Hex } from './digest.ts';

// These data-only profiles select an existing compiled component. The second
// profile adds a separate iCalendar capability; both use the exact same
// release unit, rule and cursor contract. No checkpoint transcoding is needed.
export function prepareCedar(trial: CedarTrial, source?: ReleaseSource, calendar?: NextGenCalendarSubscription) {
  const member = cedarIdentity(trial);
  const verified = new Map<number, string>();
  const identity = {
    ...member, trusted: (item: InstalledProfile) => item.digest === cedarProfile(item.version)?.digest &&
      verified.get(item.version) === item.material
  };
  if (source?.tenant !== 'cedar' || (!!calendar !== member.calendar) ||
    (calendar && (calendar.subject !== member.subject || calendar.accountBinding !== member.accountBinding ||
      calendar.unit.instanceId !== member.instanceId || calendar.unit.sourceInstanceId !== 'cedar' ||
      calendar.unit.capability !== 'calendar.read' || calendar.unit.scope !== 'project-calendar' ||
      calendar.from !== '2026-11-01' || calendar.through !== '2027-01-31' ||
      calendar.businessTimeZone !== 'Asia/Singapore'))) throw new Error('Cedar binding mismatch');

  async function verify(version: number, installed?: InstalledProfile) {
    const profile = cedarProfile(version);
    if (!profile) throw new Error('Unknown profile');
    const text = installed ? installed.material : trial.read(version);
    if (!member.live() || typeof text !== 'string' || text.length > 2048) throw new Error('Missing profile');
    const material = text.replaceAll('\r\n', '\n').replace(/\n$/, '');
    const digest = 'sha256:' + await sha256Hex(material);
    if (digest !== profile.digest || (installed && installed.digest !== digest))
      throw new Error('Unrecognized profile');
    const description = JSON.parse(material);
    if (description.version !== version || description.evidence !== cedarEvidence ||
        description.optional.length !== Number(profile.calendar) ||
        description.rule !== releaseRules.cedar.id || description.field !== releaseRules.cedar.field ||
        description.operation !== releaseProfile.operation || description.cursor !== releaseProfile.cursorContract ||
        !member.live()) throw new Error('Incompatible profile');
    verified.set(version, material);
    return { version, digest, material };
  }
  function allowed(observation: NextGenWorkspaceObservation) {
    const [requirement] = observation.requirements;
    return observation.requirements.length === 1 && requirement.id === 'R-101' && !observation.calendar &&
      observation.documents.every(d => d.id === 'DOC-101-1' || d.id === 'DOC-101-2' ||
        (member.subject === 'trial-zhou' && d.id === 'DOC-101-DESIGN'));
  }
  return { identity, verify, allowed, namespace: trial.namespace };
}

export function cedarController(store: NextGenStore, catalog: ReturnType<typeof prepareCedar>,
  closed: () => boolean, startCalendar?: () => void) {
  const { identity, verify } = catalog;
  const control = store.personalControl!;
  let proposal: { id: string; command: string; revision: number; until: number } | undefined;
  let busy = false;
  const current = () => !closed() && identity.live();
  const state = () => {
    const s = control.read();
    const running = !!store.getGrant(store.principal)?.active;
    return { ...s, pending: !!s.pending, epoch: store.meta().epoch, running,
      account: identity.accountBinding, canSubscribe: identity.calendar, instance: identity.instanceId,
      activeDigest: cedarProfile(s.version)?.digest ?? null, cursor: running ? store.scheduleCursor()?.revision ?? null : null };
  };
  async function checkInstalled() {
    const { version } = control.read();
    if (version) {
      const item = control.installed(version);
      if (!item) throw new Error('Missing installation');
      await verify(version, item);
    }
  }
  async function resume() {
    if (!current()) throw new Error('Invalid session');
    await checkInstalled();
    if (!current()) throw new Error('Invalid session');
    startCalendar?.();
  }
  async function run(line: string) {
    if (!current() || typeof line !== 'string' || line.length > 80) return { status: 'unavailable' };
    if (line === 'revoke') {
      proposal = undefined;
      return { status: store.revoke(store.principal).status, state: state() };
    }
    const interrupted = busy;
    if (busy && line !== 'disable') return { status: 'busy' };
    busy = true;
    try {
      if (line === 'status') return { status: 'ok', state: state() };
      if (line === 'inspect') {
        const profiles = [];
        for (const { version } of cedarProfiles) {
          const item = await verify(version);
          profiles.push({ ...JSON.parse(item.material), digest: item.digest });
        }
        return { status: 'ok', profiles, state: state() };
      }
      const confirming = line.startsWith('confirm ');
      const ticket = proposal;
      const before = control.read();
      if (confirming && (!ticket || line !== 'confirm ' + ticket.id || ticket.until <= Date.now() ||
          before.revision !== ticket.revision)) return { status: 'stale' };
      const operation = confirming ? ticket!.command : line;
      const change = cedarAction(before, operation, identity.calendar);
      if (!change) return { status: 'blocked', state: state() };
      const id = confirming ? ticket!.id : globalThis.crypto.randomUUID();
      proposal = undefined;
      if (!change.target) {
        if (confirming) return { status: 'stale' };
        control.change({ operation, id, revision: before.revision, ...change });
        return { status: 'ok', state: state() };
      }
      const artifact = await verify(change.target, change.detach ? control.installed(change.target) : undefined);
      if (!current() || control.read().revision !== before.revision) return { status: 'stale' };
      if (!confirming) {
        proposal = { id, command: operation, revision: before.revision, until: Date.now() + 120000 };
        return { status: 'confirm', operation, target: JSON.parse(artifact.material), digest: artifact.digest,
          ticket: id, state: state() };
      }
      if (change.detach) {
        control.change({ id, operation, revision: before.revision, detach: true });
        return { status: 'ok', state: state() };
      }
      const staged = control.change({ id, operation, revision: before.revision, stage: artifact });
      const finish = { id, operation, revision: staged.revision };
      try {
        // Preflight runs outside the writer transaction with consumers
        // fenced. Recheck the exact target, not the earlier plan's bytes.
        const checked = await verify(change.target);
        if (!current()) return { status: 'unavailable' };
        control.change({ ...finish, finish: 'activated', artifact: checked });
        return { status: 'ok', state: state() };
      } catch {
        if (!current() || control.read().pending !== id) return { status: 'stale' };
        await checkInstalled();
        if (!current()) return { status: 'unavailable' };
        control.change({ ...finish, finish: 'restored' });
        return { status: 'restored', state: state() };
      }
    } catch {
      return { status: 'unavailable' };
    } finally { if (!interrupted) busy = false; }
  }
  return { run, resume, calendarEnabled: store.calendarAllowed,
    linkedSessions: () => current() ? control.sessions(catalog.namespace) : [] };
}
