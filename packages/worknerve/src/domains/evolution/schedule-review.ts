import type { ScheduleReview } from '@worknerve/contracts/nextgen';

// Published synthetic change notice, independent of the upstream examples.
// Describes only the two named editions. It grants neither access nor approval.
export const cedarNotice = Object.freeze({
  reference: 'CEDAR-gated-review/7-8', operation: 'release.audit.read',
  scope: Object.freeze({ tenant: 'cedar', project: 'gated', ticket: 'R-101' } as const),
  terms: Object.freeze({ process: 'review', state: 70, action: 'ratified', field: 'plannedDate' } as const),
  candidate: 'sha256:e252678db218612fa56e616c461c353d35c2e90727392bb0a255bbcd20113651',
  artifact: 'sha256:7ea7b46781a22c207cd39e7cc914b274fb63e8bc5fe8f4165423a889adb7cd19',
  sample7: 'sha256:dbec3db23ce6feaf1eed2a0a13da507ee4b43800a1bd8e0e8ef4c1b6495cf782',
  sample8: 'sha256:dd6d9e99aa8d7976cdfe1ad9efd1c28dfdec1cf57f72c15e1b6c7b7c99e29737',
  accepted: '2026-12-20', initial: '2026-12-18', delivery: '2026-12-22'
});

export type ReviewAction = 'report' | 'diagnostic' | 'verify' | 'approve' | 'reject' | 'correct' | 'resume' | 'validate';
export function nextReview(current: ScheduleReview, action: ReviewAction): ScheduleReview | undefined {
  const next = { ...current, revision: current.revision + 1 };
  const { phase } = current;
  switch (action) {
    case 'report':
      if (!current.reported && (phase === 'available' || phase === 'pending'))
        return { ...next, reported: true, phase: 'pending' };
      break;
    case 'diagnostic':
      if (!current.diagnostic && (phase === 'available' || phase === 'pending'))
        return { ...next, diagnostic: true, phase: 'pending' };
      break;
    case 'verify':
      if (phase === 'pending' && current.diagnostic) return { ...next, phase: 'quarantined' };
      break;
    case 'approve':
      if (phase === 'quarantined') return { ...next, phase: 'approved' };
      break;
    case 'reject':
      if (phase === 'approved') return { ...next, phase: 'quarantined' };
      break;
    case 'correct':
      if (phase === 'approved') return { ...next, phase: 'restored' };
      break;
    case 'resume':
      if (phase === 'restored') return { ...next, phase: 'resuming' };
      break;
    case 'validate':
      if (phase === 'resuming') return { ...next, phase: 'verified' };
      break;
  }
}
