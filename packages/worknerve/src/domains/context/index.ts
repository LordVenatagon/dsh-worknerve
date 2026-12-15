import type { Owner } from '@worknerve/contracts/structure';
import type { RequirementView, ViewResult } from '@worknerve/contracts/view';

export const owner = { id: 'context', kind: 'domain', design: 'DD04' } as const satisfies Owner;

export type RequirementSourceHead =
  | Readonly<{ status: 'ok'; head: string | number }>
  | Readonly<{ status: 'unavailable' }>;

// One consistent raw cut for snapshot projection. Authorization is applied by
// the trusted assembly while projecting; hidden records never reach the output.
export type RequirementSourceCut =
  | Readonly<{
      status: 'ok';
      ids: readonly string[];
      coverage: 'complete' | 'unknown';
      records: readonly RequirementView[];
    }>
  | Readonly<{ status: 'unavailable' }>;

export interface RequirementSource {
  listIds():
    | Readonly<{ ids: readonly string[]; coverage: 'complete' | 'unknown' }>
    | Readonly<{ status: 'unavailable' }>;
  find(id: string): RequirementView | undefined;
  // Additive trusted snapshot/change ports. Legacy listIds/find callers keep
  // their previous behavior when these are absent.
  cut?(): RequirementSourceCut;
  head?(): RequirementSourceHead;
  watch?(listener: () => void): (() => void) | undefined;
}

const r101Id = 'R-101';

// Structural input owned by Context; the trusted composition supplies the
// current committed snapshot without exposing a database handle to the domain.
export type R101ContextSnapshot = Readonly<{
  original: string;
  current: string;
  occurrences: readonly Readonly<{ prior: string; next: string }>[];
  coverage: 'complete' | 'unknown';
}>;

export type R101ContextRead = (
  subject: string,
  requirementId: string
) => R101ContextSnapshot | Readonly<{ status: 'unavailable' }>;

export function createR101RequirementSource(
  subject: string,
  read: R101ContextRead,
  title: string
): RequirementSource {
  return {
    listIds() {
      const snapshot = read(subject, r101Id);
      // An unavailable or revoked subject is indistinguishable from a missing
      // requirement; it must never become an empty complete result.
      if ('status' in snapshot) return { status: 'unavailable' };
      return { ids: [r101Id], coverage: snapshot.coverage };
    },
    find(id) {
      if (id !== r101Id) return undefined;
      const snapshot = read(subject, id);
      if ('status' in snapshot) return undefined;
      // The committed current date is the only planning date exposed to the
      // existing requirement view contract.
      return { id, title, plannedDate: snapshot.current };
    }
  };
}

export function readRequirements(
  source: RequirementSource,
  mayRead: (id: string) => boolean,
  requestedId?: string
): ViewResult {
  const selection = requestedId === undefined
    ? source.listIds()
    : { ids: [requestedId], coverage: 'unknown' as const };
  if ('status' in selection) return { status: 'unavailable' };
  const requirements: RequirementView[] = [];
  let coverage = selection.coverage;

  for (const id of new Set(selection.ids)) {
    if (!mayRead(id)) continue;
    const record = source.find(id);
    if (record?.id !== id) {
      coverage = 'unknown';
      continue;
    }
    requirements.push({ id, title: record.title, plannedDate: record.plannedDate });
  }
  if (requestedId !== undefined && requirements.length === 0) {
    return { status: 'unavailable' };
  }
  return { status: 'ok', requirements, coverage };
}
