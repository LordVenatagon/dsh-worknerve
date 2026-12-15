import type { Owner } from '@worknerve/contracts/structure';
import type { ContextResourceRef } from '@worknerve/contracts/view';

export const owner = { id: 'authorization', kind: 'kernel', design: 'DD02' } as const satisfies Owner;

export type ReadContext = Readonly<{ scope: string; destination: string }>;

export interface RequirementAccess {
  mayRead(subject: string, requirementId: string, context?: ReadContext): boolean;
  // Optional finer-grained Context authorization. The Context graph
  // capability fails closed when this hook is absent: a coarse requirement
  // grant alone does not admit nodes, edges, evidence or optional fields.
  mayReadContext?(subject: string, resource: ContextResourceRef, context?: ReadContext): boolean;
  // Optional authorization revision for bounded result-cache invalidation.
  contextRevision?(subject: string, context?: ReadContext): string | number | undefined;
}

export function bindRequirementReader(access: RequirementAccess, subject: string, context?: ReadContext) {
  return (id: string): boolean => access.mayRead(subject, id, context) === true;
}

export interface ContextReader {
  mayReadRequirement(id: string): boolean;
  mayReadResource(resource: ContextResourceRef): boolean;
  revision(): string | number | undefined;
}

export function bindContextReader(
  access: RequirementAccess,
  subject: string,
  context?: ReadContext
): ContextReader {
  const mayReadRequirement = bindRequirementReader(access, subject, context);
  return {
    mayReadRequirement,
    mayReadResource(resource) {
      return typeof access.mayReadContext === 'function' &&
        access.mayReadContext(subject, resource, context) === true;
    },
    revision() {
      return access.contextRevision?.(subject, context);
    }
  };
}
