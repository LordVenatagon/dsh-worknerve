// An allowlist for the isolated exercise only. It is independent of the
// distributed descriptions and of the offline Builder. No executable, rule
// text, credential or network address is accepted from a description.
export const cedarEvidence = 'sha256:3907197b9616227c1f5155c2ebcba21d29a61e33552e022d5fd087dc44797c0d';
export const cedarProfiles = Object.freeze([
  Object.freeze({ version: 1, calendar: false, upgrade: 2, rollback: undefined,
    digest: 'sha256:3dda02945c587ace940840ab53c21d2c516122ad81445cd7ca1f800ab83e33df' }),
  Object.freeze({ version: 2, calendar: true, upgrade: undefined, rollback: 1,
    digest: 'sha256:77edf94e7dc630178f7c5f5dffe51459c68a2f2dc88588e67c3d6e016b2b5f18' })
]);
export const cedarProfile = (version: number) => cedarProfiles.find(item => item.version === version);
export type CedarTrial = Readonly<{
  member: 'zhou' | 'lin'; namespace: string;
  available(): boolean;
  read(version: number): string;
}>;

export function cedarIdentity(trial: CedarTrial) {
  const { member, namespace } = trial;
  if ((member !== 'zhou' && member !== 'lin') || !/^[a-f0-9]{64}$/.test(namespace) || !trial.available())
    throw new Error('Isolated Cedar profile required');
  const accountBinding = 'cedar-' + member;
  const instanceId = 'cedar-' + namespace;
  const subject = 'trial-' + member;
  const partition = JSON.stringify([namespace, subject, accountBinding, 'cedar', 'gated/R-101', instanceId]);
  let retired = false;
  return Object.freeze({ subject, accountBinding, instanceId, partition, calendar: member === 'zhou',
    permitsCalendar: (version: number) => cedarProfile(version)?.calendar === true,
    live() {
      try { retired ||= trial.member !== member || trial.namespace !== namespace || !trial.available(); }
      catch { retired = true; }
      return !retired;
    } });
}

export type CedarState = Readonly<{
  version: number; revision: number; authorized: boolean; enabled: boolean; calendar: boolean; pending: string | null;
}>;

// Authorization changes the epoch. Enablement and version selection affect
// execution. A new optional read is always a separate, personal decision.
export function cedarAction(state: CedarState, command: string, canReadCalendar: boolean) {
  const { version, enabled, authorized, pending, calendar } = state;
  const profile = cedarProfile(version);
  if (pending && command !== 'disable') return;
  switch (command) {
    case 'install': if (!version) return { target: cedarProfiles[0].version }; break;
    case 'uninstall': if (version && !enabled && !authorized) return { target: version, detach: true }; break;
    case 'authorize': if (version && !authorized) return { authorized: true }; break;
    case 'enable': if (version && authorized && !enabled) return { enabled: true }; break;
    case 'disable': if (enabled) return { enabled: false }; break;
    case 'upgrade': if (profile?.upgrade) return { target: profile.upgrade }; break;
    case 'rollback': if (profile?.rollback) return { target: profile.rollback }; break;
    case 'calendar-on': if (enabled && profile?.calendar && canReadCalendar && !calendar) return { calendar: true }; break;
    case 'calendar-off': if (calendar) return { calendar: false }; break;
  }
}
