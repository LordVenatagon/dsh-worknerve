import { parseNextGenInstant } from '../domains/adapter/nextgen.ts';
import { exactRecord } from '../domains/adapter/release-log.ts';
import { releaseProfile, type ReleaseSource } from '../domains/adapter/release-mapping.ts';
import type { InstalledProfile } from '../infrastructure/adapter-installation.ts';
import { digestId, digestText, readPackage, readTrialJson, reportText, trialId, type ScheduleScope } from './release-package.ts';

// Trusted host ports. Neither the package nor the terminal can choose a
// policy, publisher, verification result, account binding or execution path.
export type HandoffTrial = Readonly<{
  namespace: string; member: string;
  available(): boolean;
  policy(): string;
  report(): string;
  read(): string;
}>;

function bindPolicy(text: string, member: string) {
  const policy = readTrialJson(text, 4096);
  if (!exactRecord(policy, ['format', 'scope', 'version', 'capability', 'operation', 'candidate',
    'oracle', 'artifact', 'report', 'validUntil', 'members']) ||
    policy.format !== 'isolated-simulation/1' || policy.version !== 1 ||
    policy.capability !== releaseProfile.capability || policy.operation !== releaseProfile.operation ||
    !exactRecord(policy.scope, ['tenant', 'project', 'ticket']) || policy.scope.ticket !== 'R-101' ||
    !trialId(policy.scope.tenant) || !trialId(policy.scope.project) || !digestId(policy.candidate) ||
    !digestId(policy.oracle) || !digestId(policy.artifact) || !digestId(policy.report) ||
    !Array.isArray(policy.members) || !policy.members.length || policy.members.length > 16)
    throw Error('Invalid trial policy');
  const expires = parseNextGenInstant(policy.validUntil);
  if (!expires || Date.parse(expires) <= Date.now()) throw Error('Expired trial policy');
  const scope: ScheduleScope = { tenant: policy.scope.tenant, project: policy.scope.project, ticket: 'R-101' };
  const members = policy.members.map((row: unknown) => {
    if (!exactRecord(row, ['id', 'account', 'personId', 'design']) || !trialId(row.id) ||
        !trialId(row.account) || row.account === scope.tenant + '-reader' ||
        !trialId(row.personId) || typeof row.design !== 'boolean') throw Error('Invalid member binding');
    return { id: row.id, account: row.account, personId: row.personId, design: row.design };
  });
  const selected = members.find(row => row.id === member);
  if (!selected || (['id', 'account', 'personId'] as const).some(key =>
    new Set(members.map(row => row[key])).size !== members.length)) throw Error('Ambiguous trial member');
  return { scope, ...selected, until: Date.parse(expires), candidate: policy.candidate,
    oracle: policy.oracle, digest: policy.artifact, report: policy.report };
}

export function prepareHandoff(trial: HandoffTrial, source?: ReleaseSource) {
  const { namespace, member } = trial;
  const policy = trial.policy();
  const { scope, account, personId, design, until, candidate, oracle, digest, report } = bindPolicy(policy, member);
  if (!/^[a-f0-9]{64}$/.test(namespace) || source?.tenant !== scope.tenant)
    throw Error('Isolated Change Desk binding required');
  const expectedReport = reportText(scope, candidate, digest, oracle);
  let retired = false;
  function live() {
    try {
      retired ||= !trial.available() || trial.namespace !== namespace || trial.member !== member ||
        Date.now() >= until || trial.policy() !== policy || trial.report() !== expectedReport;
    } catch { retired = true; }
    return !retired;
  }
  if (!live()) throw Error('Unavailable trial policy');
  const subject = 'trial-' + member;
  const instanceId = 'trial-' + namespace;
  const partition = JSON.stringify([namespace, subject, account, scope.tenant, scope.project, scope.ticket,
    personId, design, digest, report]);
  let verified: { material: string; rule: ReturnType<typeof readPackage> } | undefined;
  const identity = {
    subject, accountBinding: account, instanceId, partition, calendar: false, permitsCalendar: () => false, live,
    trusted: (item: InstalledProfile) => item.version === 1 && item.digest === digest &&
      !!verified && item.material === verified.material,
    release: { ...scope, digest, rule() {
      if (!verified || !live()) throw Error('No verified interpretation');
      return verified.rule;
    } }
  };
  async function verify(version: number, installed?: InstalledProfile) {
    if (version !== 1 || !live() || (installed && (installed.version !== version || installed.digest !== digest)))
      throw Error('Untrusted trial version');
    const material = installed ? installed.material : trial.read();
    const rule = readPackage(material, scope, candidate);
    if (await digestText(material) !== digest || await digestText(expectedReport) !== report || !live())
      throw Error('Untrusted trial package');
    verified = { material, rule };
    return { version, material, digest };
  }
  return { identity, verify, profiles: [{ version: 1, digest, calendar: false }], namespace, personId, design };
}
