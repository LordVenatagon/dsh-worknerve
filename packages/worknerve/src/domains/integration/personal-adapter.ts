export type TrialProfile = Readonly<{
  version: number; digest: string; calendar: boolean; upgrade?: number; rollback?: number;
}>;

export type AdapterState = Readonly<{
  version: number; revision: number; authorized: boolean; enabled: boolean; calendar: boolean; pending: string | null;
}>;

// Authorization changes the epoch. Enablement and version selection affect
// execution. A new optional read is always a separate, personal decision.
export function adapterAction(state: AdapterState, command: string, canReadCalendar: boolean, profiles: readonly TrialProfile[]) {
  const { version, enabled, authorized, pending, calendar } = state;
  const profile = profiles.find(item => item.version === version);
  if (pending && command !== 'disable') return;
  switch (command) {
    case 'install': if (!version) return { target: profiles[0].version }; break;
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
