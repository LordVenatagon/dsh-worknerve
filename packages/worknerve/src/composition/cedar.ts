import type { NextGenCalendarSubscription } from '@worknerve/contracts/nextgen';
import { cedarEvidence, cedarIdentity, cedarProfile, cedarProfiles, type CedarTrial } from '../domains/integration/cedar.ts';
import { releaseProfile, type ReleaseSource } from '../domains/adapter/release-mapping.ts';
import { releaseRules } from '../domains/adapter/release-rules.ts';
import type { InstalledProfile } from '../infrastructure/adapter-installation.ts';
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
  return { identity, verify, profiles: cedarProfiles, namespace: trial.namespace,
    personId: member.personId, design: member.design };
}
