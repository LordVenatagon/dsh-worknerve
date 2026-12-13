import type { Owner } from '@worknerve/contracts/structure';

export const owner = { id: 'authorization', kind: 'kernel', design: 'DD02' } as const satisfies Owner;

export type ReadContext = Readonly<{ scope: string; destination: string }>;

export interface RequirementAccess {
  mayRead(subject: string, requirementId: string, context?: ReadContext): boolean;
}

export function bindRequirementReader(access: RequirementAccess, subject: string, context?: ReadContext) {
  return (id: string): boolean => access.mayRead(subject, id, context) === true;
}
