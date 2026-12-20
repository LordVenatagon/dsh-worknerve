// Synthetic enterprise interpretations, independent of the common platform
// and transport. Changes require code review and a new rule identity.
export const releaseRules = Object.freeze({
  orchid: Object.freeze({ id: 'orchid.release.v1', project: 'rollout', process: 'direct', state: 30,
    field: 'plannedDate', action: 'published' } as const),
  cedar: Object.freeze({ id: 'cedar.window.v1', project: 'gated', process: 'review', state: 70,
    field: 'shipOn', action: 'ratified' } as const)
});
export type ReleaseTenant = keyof typeof releaseRules;
