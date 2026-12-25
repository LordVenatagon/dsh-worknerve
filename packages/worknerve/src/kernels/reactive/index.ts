import type { Owner } from '@worknerve/contracts/structure';

// Bounded durable change & monotonic commit revision coordination (STRUCTURE.md J02-D / DD03).
// Keeps bare structure-probe checkAvailability() returning 'unavailable' per structure.test.mjs.
export const owner = { id: 'reactive', kind: 'kernel', design: 'DD03' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}

export type RevisionCommitEntry = Readonly<{
  key: string;
  revision: number;
  reason?: string;
}>;

export type RevisionJournal = Readonly<{
  /** Restores persisted commit revision floor on startup without decreasing monotonic state. */
  hydrate(key: string, persistedRevision: number): number;
  /** Advances monotonic revision by +1 strictly on a durable write/sync commit (NEVER on read). */
  recordCommit(key: string, reason?: string): number;
  /** Pure read of current committed revision (defaults to 1 when clean; never mutates state). */
  currentRevision(key: string): number;
  /** Clears subject/workspace revision tracking on revocation / leaveSpace. */
  clear(key: string): void;
  /** Immutable snapshot of tracked revisions. */
  snapshot(): Readonly<Record<string, number>>;
  /** Subscribes to commit revision advances. */
  subscribe(listener: (entry: RevisionCommitEntry) => void): () => void;
}>;

/**
 * Creates a lightweight monotonic commit revision journal per subject/workspace.
 * Read queries call `currentRevision(key)` deterministically without side-effects,
 * while durable sync/feedback/layer/artifact mutations call `recordCommit(key)`.
 */
export function createRevisionJournal(
  initialRevisions?: Readonly<Record<string, number>>
): RevisionJournal {
  const revisions = new Map<string, number>();
  const listeners = new Set<(entry: RevisionCommitEntry) => void>();

  if (initialRevisions) {
    for (const [key, rev] of Object.entries(initialRevisions)) {
      if (Number.isInteger(rev) && rev >= 1) {
        revisions.set(key, rev);
      }
    }
  }

  function hydrate(key: string, persistedRevision: number): number {
    const normalized = Number.isInteger(persistedRevision) && persistedRevision >= 1
      ? persistedRevision
      : 1;
    const prev = revisions.get(key) ?? 0;
    const next = Math.max(prev, normalized);
    revisions.set(key, next);
    return next;
  }

  function recordCommit(key: string, reason?: string): number {
    const current = revisions.get(key) ?? 0;
    const next = current + 1;
    revisions.set(key, next);
    const entry: RevisionCommitEntry = Object.freeze({
      key,
      revision: next,
      ...(reason ? { reason } : {})
    });
    for (const listener of [...listeners]) {
      try {
        listener(entry);
      } catch {
        /* isolate listener errors from commit path */
      }
    }
    return next;
  }

  function currentRevision(key: string): number {
    return revisions.get(key) ?? 1;
  }

  function clear(key: string): void {
    revisions.delete(key);
  }

  function snapshot(): Readonly<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const [k, v] of revisions.entries()) {
      out[k] = v;
    }
    return Object.freeze(out);
  }

  function subscribe(listener: (entry: RevisionCommitEntry) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return Object.freeze({
    hydrate,
    recordCommit,
    currentRevision,
    clear,
    snapshot,
    subscribe
  });
}
