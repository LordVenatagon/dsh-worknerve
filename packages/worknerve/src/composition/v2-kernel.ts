import type {
  DiagnosticEvent,
  HumanCorrectionPayload,
  KernelFactInput,
  ProjectedWorkspaceSnapshot,
  SseDeltaEnvelope
} from '@worknerve/contracts/kernel';
import {
  computeSseDelta,
  createEmptyFoldState,
  deserializeFoldState,
  foldFactsIntoState,
  projectFoldState,
  serializeFoldState,
  type KernelFoldState
} from '../domains/v2/projector.ts';
import { openKernelV2Store } from '../infrastructure/sqlite-foundation.ts';
import {
  KERNEL_V2_SNAPSHOT_INTERVAL_FACTS,
  type AppendFactsResult,
  type AuthorChainState,
  type CompactOptions,
  type CompactResult,
  type DiagnosticEventInput,
  type KernelV2Store
} from '../infrastructure/v2/kernel-store.ts';

export type OpenWorkNerveKernelV2Options = Readonly<{
  dbPath: string;
  businessTimeZone?: string;
  snapshotIntervalFacts?: number;
  nowMs?: () => number;
}>;

export type KernelV2DeltaListener = (delta: SseDeltaEnvelope) => void;

export type WorkNerveKernelV2 = Readonly<{
  appendFacts: (inputs: readonly KernelFactInput[]) => AppendFactsResult;
  recordHumanCorrection: (author: string, correction: HumanCorrectionPayload) => AppendFactsResult;
  getSnapshot: (evalTimeMs?: number) => ProjectedWorkspaceSnapshot;
  getDeltaSince: (fromCommitSeq: number, evalTimeMs?: number) => SseDeltaEnvelope;
  subscribeDelta: (listener: KernelV2DeltaListener) => () => void;
  compact: (options?: CompactOptions) => CompactResult;
  rebuildCache: () => ProjectedWorkspaceSnapshot;
  recordDiagnostic: (event: DiagnosticEventInput) => DiagnosticEvent;
  listDiagnostics: (limit?: number) => readonly DiagnosticEvent[];
  getHeadCommitSeq: () => number;
  getAuthorState: (author: string) => AuthorChainState | undefined;
  getNextAuthorSeq: (author: string) => number;
  close: () => void;
}>;

export function openWorkNerveKernelV2(options: OpenWorkNerveKernelV2Options): WorkNerveKernelV2 {
  const store: KernelV2Store = openKernelV2Store(options.dbPath);
  const businessTimeZone = options.businessTimeZone ?? 'Asia/Shanghai';
  const snapshotInterval = Math.max(100, options.snapshotIntervalFacts ?? KERNEL_V2_SNAPSHOT_INTERVAL_FACTS);
  const nowMs = options.nowMs ?? (() => Date.now());

  let foldState: KernelFoldState = createEmptyFoldState();
  let lastSnapshotCommitSeq = 0;
  let latestProjection: ProjectedWorkspaceSnapshot | null = null;
  const deltaListeners = new Set<KernelV2DeltaListener>();

  const hydrateFromStore = (): void => {
    const snap = store.loadLatestSnapshot();
    if (snap) {
      try {
        foldState = deserializeFoldState(snap.stateJson);
        lastSnapshotCommitSeq = snap.commitSeq;
      } catch {
        foldState = createEmptyFoldState();
        lastSnapshotCommitSeq = 0;
        store.recordDiagnostic({
          category: 'migration',
          level: 'warn',
          summary: 'Snapshot payload corrupted; replaying from fact log cleanly'
        });
      }
    } else {
      foldState = createEmptyFoldState();
      lastSnapshotCommitSeq = 0;
    }

    const tail = store.listFactsAfter(lastSnapshotCommitSeq);
    if (tail.length > 0) {
      foldState = foldFactsIntoState(foldState, tail);
    }
    latestProjection = projectFoldState(foldState, { evalTimeMs: nowMs(), businessTimeZone });
  };

  hydrateFromStore();

  const maybeCheckpointSnapshot = (headSeq: number): void => {
    if (headSeq - lastSnapshotCommitSeq >= snapshotInterval) {
      store.saveSnapshot(headSeq, serializeFoldState(foldState));
      lastSnapshotCommitSeq = headSeq;
      store.recordDiagnostic({
        category: 'projection',
        level: 'info',
        summary: `Saved materialized projection snapshot at commit_seq=${headSeq}`,
        detail: { commitSeq: headSeq, interval: snapshotInterval }
      });
    }
  };

  const getAuthorState = (author: string): AuthorChainState | undefined => store.getAuthorState(author);
  const getNextAuthorSeq = (author: string): number => (store.getAuthorState(author)?.lastSeq ?? 0) + 1;

  const appendFacts = (inputs: readonly KernelFactInput[]): AppendFactsResult => {
    const started = nowMs();
    const res = store.appendFacts(inputs);
    if (res.accepted.length > 0) {
      const prevProjection = latestProjection ?? projectFoldState(foldState, { evalTimeMs: started, businessTimeZone });
      foldState = foldFactsIntoState(foldState, res.accepted);
      const nextProjection = projectFoldState(foldState, { evalTimeMs: nowMs(), businessTimeZone });
      latestProjection = nextProjection;
      maybeCheckpointSnapshot(res.headCommitSeq);

      if (deltaListeners.size > 0) {
        const delta = computeSseDelta(prevProjection, nextProjection);
        for (const listener of [...deltaListeners]) {
          try {
            listener(delta);
          } catch {
            /* isolate subscriber failure */
          }
        }
      }
    }
    return res;
  };

  const recordHumanCorrection = (author: string, correction: HumanCorrectionPayload): AppendFactsResult => {
    const cleanAuthor = author.trim() || 'human:local';
    const factId = `corr:${correction.correctionId}`;
    if (store.hasFactId(cleanAuthor, factId)) {
      return { accepted: [], rejected: [], headCommitSeq: store.getHeadCommitSeq() };
    }
    const ts = nowMs();
    const existing = store.getAuthorState(cleanAuthor);
    const occHlc = Math.max(ts, existing?.lastOccHlc ?? 0);
    return appendFacts([
      {
        id: factId,
        author: cleanAuthor,
        authorKind: 'human',
        authorSeq: (existing?.lastSeq ?? 0) + 1,
        occHlc,
        kind: 'human.correction',
        payload: correction
      }
    ]);
  };

  const getSnapshot = (evalTimeMs?: number): ProjectedWorkspaceSnapshot => {
    const t = evalTimeMs ?? nowMs();
    const snap = projectFoldState(foldState, { evalTimeMs: t, businessTimeZone });
    latestProjection = snap;
    return snap;
  };

  const getDeltaSince = (fromCommitSeq: number, evalTimeMs?: number): SseDeltaEnvelope => {
    const t = evalTimeMs ?? nowMs();
    const targetSnap = projectFoldState(foldState, { evalTimeMs: t, businessTimeZone });
    if (fromCommitSeq <= 0) {
      return computeSseDelta(null, targetSnap);
    }
    if (fromCommitSeq >= targetSnap.commitSeq) {
      return computeSseDelta(targetSnap, targetSnap);
    }
    // Reconstruct exact prior snapshot at fromCommitSeq cleanly from facts
    let baseState = createEmptyFoldState();
    const priorFacts = store.listFactsAfter(0).filter(f => f.commitSeq <= fromCommitSeq);
    if (priorFacts.length > 0) {
      baseState = foldFactsIntoState(baseState, priorFacts);
    }
    const baseSnap = projectFoldState(baseState, { evalTimeMs: t, businessTimeZone });
    return computeSseDelta(baseSnap, targetSnap);
  };

  const subscribeDelta = (listener: KernelV2DeltaListener): (() => void) => {
    deltaListeners.add(listener);
    return () => {
      deltaListeners.delete(listener);
    };
  };

  const compact = (compactOpts?: CompactOptions): CompactResult => {
    const res = store.compact(compactOpts);
    const head = store.getHeadCommitSeq();
    if (head > lastSnapshotCommitSeq) {
      store.saveSnapshot(head, serializeFoldState(foldState));
      lastSnapshotCommitSeq = head;
    }
    return res;
  };

  const rebuildCache = (): ProjectedWorkspaceSnapshot => {
    store.rebuildCache();
    lastSnapshotCommitSeq = 0;
    hydrateFromStore();
    const head = store.getHeadCommitSeq();
    if (head > 0) {
      store.saveSnapshot(head, serializeFoldState(foldState));
      lastSnapshotCommitSeq = head;
    }
    return latestProjection!;
  };

  return Object.freeze({
    appendFacts,
    recordHumanCorrection,
    getSnapshot,
    getDeltaSince,
    subscribeDelta,
    compact,
    rebuildCache,
    recordDiagnostic: (event) => store.recordDiagnostic(event),
    listDiagnostics: (limit) => store.listDiagnostics(limit),
    getHeadCommitSeq: () => store.getHeadCommitSeq(),
    getAuthorState,
    getNextAuthorSeq,
    close: () => {
      deltaListeners.clear();
      store.close();
    }
  });
}
