// Synthetic enterprise interpretations, independent of the common platform
// and transport. Changes require code review and a new rule identity.
const direct = Object.freeze({ process: 'direct', state: 30, action: 'published' } as const);
const review = Object.freeze({ process: 'review', state: 70, action: 'ratified' } as const);
export type ReleaseTerms = (typeof direct | typeof review) & Readonly<{ field: 'plannedDate' | 'shipOn' }>;

// The offline Builder selects terms. Installation can only verify an exact
// selection against these compiled workflows, never infer one from a page.
export function releaseWorkflow(process: unknown, state: unknown) {
  return [direct, review].find(rule => rule.process === process && rule.state === state);
}

export const releaseRules = Object.freeze({
  orchid: Object.freeze({ id: 'orchid.release.v1', project: 'rollout', ...direct, field: 'plannedDate' } as const),
  cedar: Object.freeze({ id: 'cedar.window.v1', project: 'gated', ...review, field: 'shipOn' } as const)
});
export type ReleaseTenant = keyof typeof releaseRules;
