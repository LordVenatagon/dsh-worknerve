import type { NextGenWorkspaceObservation } from '@worknerve/contracts/nextgen';
import { adapterAction, type TrialProfile } from '../domains/integration/personal-adapter.ts';
import type { InstalledProfile, InstancePolicy } from '../infrastructure/adapter-installation.ts';
import type { NextGenStore } from '../infrastructure/nextgen-store.ts';
import type { scheduleCorrection } from './schedule-review.ts';

type AdapterCatalog = {
  identity: InstancePolicy; profiles: readonly TrialProfile[]; namespace: string;
  personId: string; design: boolean;
  verify(version: number, installed?: InstalledProfile): Promise<InstalledProfile>;
};

export function allowedBaseline(observation: NextGenWorkspaceObservation, design: boolean) {
  const [requirement] = observation.requirements;
  return observation.requirements.length === 1 && requirement.id === 'R-101' && !observation.calendar &&
    observation.documents.every(d => d.id === 'DOC-101-1' || d.id === 'DOC-101-2' ||
      (design && d.id === 'DOC-101-DESIGN'));
}

export function adapterController(store: NextGenStore, catalog: AdapterCatalog,
  closed: () => boolean, startCalendar?: () => void, correction?: ReturnType<typeof scheduleCorrection>) {
  const { identity, verify, profiles } = catalog;
  const control = store.personalControl!;
  let proposal: { id: string; command: string; revision: number; until: number } | undefined;
  let busy = false;
  const current = () => !closed() && identity.live();
  const state = () => {
    const s = control.read();
    const running = !!store.getGrant(store.principal)?.active;
    const review = running ? store.review?.projection() : undefined;
    return { ...s, pending: !!s.pending, epoch: store.meta().epoch, running,
      ...(review && { review, ...(store.review?.failed() && { reviewRecovery: true }) }),
      account: identity.accountBinding, canSubscribe: identity.calendar, instance: identity.instanceId,
      activeDigest: profiles.find(item => item.version === s.version)?.digest ?? null, cursor: running ? store.scheduleCursor()?.revision ?? null : null };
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
        const entries = [];
        for (const { version } of profiles) {
          const item = await verify(version);
          entries.push({ ...JSON.parse(item.material), digest: item.digest });
        }
        return { status: 'ok', profiles: entries, state: state() };
      }
      if (correction && (['report', 'verify', 'approve', 'reject', 'correct', 'resume'].includes(line) ||
          correction.confirming(line))) {
        proposal = undefined;
        const result = await correction.run(line);
        if (!current()) return { status: 'unavailable' };
        return { ...result, state: state() };
      }
      correction?.cancel();
      const confirming = line.startsWith('confirm ');
      const ticket = proposal;
      const before = control.read();
      if (confirming && (!ticket || line !== 'confirm ' + ticket.id || ticket.until <= Date.now() ||
          before.revision !== ticket.revision)) return { status: 'stale' };
      const operation = confirming ? ticket!.command : line;
      const change = adapterAction(before, operation, identity.calendar, profiles);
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
  return { run, resume, personId: catalog.personId, design: catalog.design, calendarEnabled: store.calendarAllowed,
    linkedSessions: () => current() ? control.sessions(catalog.namespace) : [] };
}
