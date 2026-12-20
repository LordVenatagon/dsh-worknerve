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
  member: 'zhou' | 'lin'; namespace: string; scheduleReview?: boolean;
  available(): boolean;
  read(version: number): string;
}>;

export function cedarIdentity(trial: CedarTrial) {
  const { member, namespace, scheduleReview } = trial;
  if ((member !== 'zhou' && member !== 'lin') || !/^[a-f0-9]{64}$/.test(namespace) || !trial.available())
    throw new Error('Isolated Cedar profile required');
  const accountBinding = 'cedar-' + member;
  const instanceId = 'cedar-' + namespace;
  const subject = 'trial-' + member;
  const partition = JSON.stringify([namespace, subject, accountBinding, 'cedar', 'gated/R-101', instanceId,
    ...(scheduleReview ? ['schedule-review'] : [])]);
  let retired = false;
  return Object.freeze({ subject, accountBinding, instanceId, partition, scheduleReview: scheduleReview === true, calendar: member === 'zhou',
    personId: member === 'zhou' ? 'P-ZHOU' : 'P-LIN', design: member === 'zhou',
    permitsCalendar: (version: number) => cedarProfile(version)?.calendar === true,
    live() {
      try { retired ||= trial.member !== member || trial.namespace !== namespace || trial.scheduleReview !== scheduleReview || !trial.available(); }
      catch { retired = true; }
      return !retired;
    } });
}
