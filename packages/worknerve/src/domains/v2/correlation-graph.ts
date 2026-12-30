import type { HumanCorrectionPayload, RelationEdgePayload } from '@worknerve/contracts/kernel';

export type CorrelationGraphState = Readonly<{
  edgesById: Readonly<Record<string, RelationEdgePayload>>;
  removedEdgeReasons: Readonly<Record<string, string>>;
}>;

export type AnchorFanoutGroup = Readonly<{
  anchorNodeId: string;
  edgeIds: readonly string[];
  fromIds: readonly string[];
  toIds: readonly string[];
}>;

export function createEmptyCorrelationGraph(): CorrelationGraphState {
  return {
    edgesById: {},
    removedEdgeReasons: {}
  };
}

/** Inserts or updates an edge in the pure M:N incidence graph (zero 1:1 collapse). */
export function applyRelationLink(
  state: CorrelationGraphState,
  edge: RelationEdgePayload
): CorrelationGraphState {
  const nextRemoved = { ...state.removedEdgeReasons };
  delete nextRemoved[edge.edgeId];
  return {
    edgesById: {
      ...state.edgesById,
      [edge.edgeId]: edge
    },
    removedEdgeReasons: nextRemoved
  };
}

/** Removes an edge by `edgeId` via `relation.unlink`. */
export function applyRelationUnlink(
  state: CorrelationGraphState,
  edgeId: string,
  reason = 'unlinked'
): CorrelationGraphState {
  if (!Object.hasOwn(state.edgesById, edgeId)) {
    return {
      edgesById: state.edgesById,
      removedEdgeReasons: {
        ...state.removedEdgeReasons,
        [edgeId]: reason
      }
    };
  }
  const nextEdges = { ...state.edgesById };
  delete nextEdges[edgeId];
  return {
    edgesById: nextEdges,
    removedEdgeReasons: {
      ...state.removedEdgeReasons,
      [edgeId]: reason
    }
  };
}

/** Applies human `rebind-relation` and `unlink-relation` corrections cleanly. */
export function applyHumanRelationCorrection(
  state: CorrelationGraphState,
  correction: HumanCorrectionPayload
): CorrelationGraphState {
  if (correction.kind === 'unlink-relation') {
    if (correction.edgeId) {
      return applyRelationUnlink(
        state,
        correction.edgeId,
        correction.note ?? `human:${correction.correctionId}`
      );
    }
    let next = state;
    for (const edge of Object.values(state.edgesById)) {
      if (edge.fromId === correction.targetId || edge.toId === correction.targetId) {
        next = applyRelationUnlink(
          next,
          edge.edgeId,
          correction.note ?? `human:${correction.correctionId}`
        );
      }
    }
    return next;
  }

  if (correction.kind === 'rebind-relation' && correction.newTargetId) {
    const existing = correction.edgeId ? state.edgesById[correction.edgeId] : undefined;
    if (existing) {
      const rebound: RelationEdgePayload = {
        ...existing,
        toId: correction.newTargetId,
        evidence: correction.note ?? existing.evidence
      };
      return applyRelationLink(state, rebound);
    }
    const syntheticEdge: RelationEdgePayload = {
      edgeId: correction.edgeId ?? `rebind::${correction.correctionId}`,
      fromId: correction.targetId,
      toId: correction.newTargetId,
      relationKind: 'implements',
      sourceId: 'human-correction',
      ...(correction.note ? { evidence: correction.note } : {})
    };
    return applyRelationLink(state, syntheticEdge);
  }

  return state;
}

/** Lists all active M:N edges deterministically ordered by `edgeId`. */
export function listActiveRelations(state: CorrelationGraphState): readonly RelationEdgePayload[] {
  return Object.keys(state.edgesById)
    .sort()
    .map((id) => state.edgesById[id]!);
}

/** Returns all direct M:N neighbors of `entityId` (supports standalone incidents & tech-debt). */
export function getDirectLinkedIds(
  state: CorrelationGraphState,
  entityId: string
): readonly string[] {
  const neighbors = new Set<string>();
  for (const edge of Object.values(state.edgesById)) {
    if (edge.fromId === entityId && edge.toId !== entityId) {
      neighbors.add(edge.toId);
    } else if (edge.toId === entityId && edge.fromId !== entityId) {
      neighbors.add(edge.fromId);
    }
  }
  return [...neighbors].sort();
}

function normalizeCommitSha(sha?: string): string | null {
  const clean = sha?.trim().toLowerCase() ?? '';
  return clean.length > 0 ? clean : null;
}

function makeMrAnchorKey(edge: RelationEdgePayload): string | null {
  if (typeof edge.mrIid !== 'number' || !Number.isFinite(edge.mrIid)) return null;
  const scope = (edge.repo ?? edge.sourceId).trim().toLowerCase();
  return `${scope}#mr:${String(Math.trunc(edge.mrIid))}`;
}

/**
 * Bounded 2-hop join keyed on direct M:N edges plus immutable `commitSha` / `mrIid` anchors
 * (survives branch renames; strictly bounded at 2 hops with zero unbounded DFS).
 */
export function findLinkedIdsBounded2Hop(
  state: CorrelationGraphState,
  entityId: string
): readonly string[] {
  const edges = Object.values(state.edgesById);
  const hop1Nodes = new Set<string>();
  const hop1CommitShas = new Set<string>();
  const hop1MrKeys = new Set<string>();
  const result = new Set<string>();

  for (const edge of edges) {
    const isIncident = edge.fromId === entityId || edge.toId === entityId;
    if (!isIncident) continue;
    const other = edge.fromId === entityId ? edge.toId : edge.fromId;
    if (other !== entityId) {
      hop1Nodes.add(other);
      result.add(other);
    }
    const sha = normalizeCommitSha(edge.commitSha);
    if (sha) hop1CommitShas.add(sha);
    const mrKey = makeMrAnchorKey(edge);
    if (mrKey) hop1MrKeys.add(mrKey);
  }

  for (const edge of edges) {
    const sha = normalizeCommitSha(edge.commitSha);
    const mrKey = makeMrAnchorKey(edge);
    const sharesImmutableAnchor =
      (sha !== null && hop1CommitShas.has(sha)) || (mrKey !== null && hop1MrKeys.has(mrKey));

    if (sharesImmutableAnchor) {
      if (edge.fromId !== entityId) result.add(edge.fromId);
      if (edge.toId !== entityId) result.add(edge.toId);
      continue;
    }

    if (hop1Nodes.has(edge.fromId) && edge.toId !== entityId) {
      result.add(edge.toId);
    } else if (hop1Nodes.has(edge.toId) && edge.fromId !== entityId) {
      result.add(edge.fromId);
    }
  }

  return [...result].sort();
}

/**
 * Groups monorepo fan-out edges by `anchorNodeId` (e.g. 1 CI build covering 8 requirements
 * anchored on `REL-01`), enabling single anchored alerts with full fan-out metadata.
 */
export function getAnchorFanoutGroups(
  state: CorrelationGraphState
): readonly AnchorFanoutGroup[] {
  const grouped = new Map<
    string,
    { edgeIds: string[]; fromIds: Set<string>; toIds: Set<string> }
  >();

  for (const edge of listActiveRelations(state)) {
    const anchor = edge.anchorNodeId?.trim();
    if (!anchor) continue;
    let bucket = grouped.get(anchor);
    if (!bucket) {
      bucket = { edgeIds: [], fromIds: new Set(), toIds: new Set() };
      grouped.set(anchor, bucket);
    }
    bucket.edgeIds.push(edge.edgeId);
    bucket.fromIds.add(edge.fromId);
    bucket.toIds.add(edge.toId);
  }

  return [...grouped.keys()].sort().map((anchorNodeId) => {
    const bucket = grouped.get(anchorNodeId)!;
    return {
      anchorNodeId,
      edgeIds: bucket.edgeIds,
      fromIds: [...bucket.fromIds].sort(),
      toIds: [...bucket.toIds].sort()
    };
  });
}

/** Looks up the anchor node (if any) for a given source entity (e.g. monorepo CI build). */
export function findAnchorNodeForEntity(
  state: CorrelationGraphState,
  entityId: string
): AnchorFanoutGroup | undefined {
  for (const group of getAnchorFanoutGroups(state)) {
    if (group.fromIds.includes(entityId)) {
      return group;
    }
  }
  return undefined;
}
