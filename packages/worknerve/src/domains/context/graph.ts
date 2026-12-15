import type {
  ContextCoverage,
  ContextEdgeView,
  ContextEvidenceField,
  ContextEvidenceView,
  ContextLimitation,
  ContextNodeField,
  ContextNodeKind,
  ContextNodeState,
  ContextNodeView,
  ContextRelation,
  ContextResourceRef,
  RequirementContextResult
} from '@worknerve/contracts/view';

export type ContextGraphNodeRecord = Readonly<{
  id: string;
  kind: string;
  label?: unknown;
  state?: unknown;
  plannedDate?: unknown;
}>;

export type ContextGraphEdgeRecord = Readonly<{
  id: string;
  from: unknown;
  to: unknown;
  relation: unknown;
}>;

export type ContextGraphEvidenceRecord = Readonly<{
  id: string;
  nodeId: unknown;
  label?: unknown;
  observedAt?: unknown;
  source?: unknown;
  version?: unknown;
}>;

export type RequirementContextVersion =
  | Readonly<{ status: 'ok'; version: number }>
  | Readonly<{ status: 'unavailable' }>;

export type RequirementContextSnapshot =
  | Readonly<{
      status: 'ok';
      version: number;
      coverage: ContextCoverage;
      nodes: readonly ContextGraphNodeRecord[];
      edges: readonly ContextGraphEdgeRecord[];
      evidence: readonly ContextGraphEvidenceRecord[];
    }>
  | Readonly<{ status: 'unavailable' }>;

// Trusted synthetic or repository input port. Context never reads storage
// directly; Authorization has already admitted the coarse requirement read
// before this port is consulted.
export interface RequirementContextSource {
  version(requirementId: string): RequirementContextVersion;
  snapshot(requirementId: string): RequirementContextSnapshot;
}

export interface ContextReadPolicy {
  mayReadRequirement(id: string): boolean;
  mayReadResource(resource: ContextResourceRef): boolean;
  revision?(): string | number | undefined;
}

export interface RequirementContextReader {
  query(requirementId: string): RequirementContextResult;
}

export type ContextQueryLimits = Readonly<{
  maxNodes: number;
  maxEdges: number;
  maxDepth: number;
  maxEvidence: number;
  maxCachedQueries: number;
}>;

// One bounded query. Continuations, subscriptions and transport delivery are
// deliberately outside this task.
export const CONTEXT_QUERY_LIMITS: ContextQueryLimits = Object.freeze({
  maxNodes: 32,
  maxEdges: 64,
  maxDepth: 4,
  maxEvidence: 16,
  maxCachedQueries: 8
});

type OkContextResult = Extract<RequirementContextResult, { status: 'ok' }>;
type CachedContext = Readonly<{ sourceVersion: number; authRevision: string | number | undefined; result: OkContextResult }>;

const nodeKinds: readonly ContextNodeKind[] = ['requirement', 'phase', 'milestone'];
const nodeStates: readonly ContextNodeState[] = ['done', 'current', 'next', 'later'];
const relations: readonly ContextRelation[] = ['has-phase', 'next'];
const limitationOrder: readonly ContextLimitation[] = [
  'source-partial', 'source-unknown', 'node-budget', 'edge-budget', 'depth-budget', 'evidence-budget'
];
const nodeFields: readonly ContextNodeField[] = ['label', 'state', 'plannedDate'];
const evidenceFields: readonly ContextEvidenceField[] = ['label', 'observedAt', 'source', 'version'];

function compareId(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNodeKind(value: unknown): value is ContextNodeKind {
  return typeof value === 'string' && (nodeKinds as readonly string[]).includes(value);
}

function isNodeState(value: unknown): value is ContextNodeState {
  return typeof value === 'string' && (nodeStates as readonly string[]).includes(value);
}

function isRelation(value: unknown): value is ContextRelation {
  return typeof value === 'string' && (relations as readonly string[]).includes(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function normalizeCoverage(value: unknown): ContextCoverage {
  return value === 'complete' || value === 'partial' || value === 'unknown' ? value : 'unknown';
}

function uniqueRecords<T extends { id: string }>(records: readonly T[]): Map<string, T> | undefined {
  if (!Array.isArray(records)) return undefined;
  const byId = new Map<string, T>();
  for (const record of records) {
    if (!record || typeof record !== 'object' || !isNonEmptyString(record.id) || byId.has(record.id)) return undefined;
    byId.set(record.id, record);
  }
  return byId;
}

function nodeFieldAllowed(
  policy: ContextReadPolicy,
  requirementId: string,
  nodeId: string,
  field: ContextNodeField
) {
  return policy.mayReadResource({ kind: 'node-field', requirementId, nodeId, field });
}

function evidenceFieldAllowed(
  policy: ContextReadPolicy,
  requirementId: string,
  evidenceId: string,
  field: ContextEvidenceField
) {
  return policy.mayReadResource({ kind: 'evidence-field', requirementId, evidenceId, field });
}

function projectNode(
  record: ContextGraphNodeRecord,
  requirementId: string,
  policy: ContextReadPolicy
): ContextNodeView | undefined {
  if (!isNodeKind(record.kind)) return undefined;
  const view: { id: string; kind: ContextNodeKind; label?: string; state?: ContextNodeState; plannedDate?: string } = {
    id: record.id,
    kind: record.kind
  };
  if (isNonEmptyString(record.label) && nodeFieldAllowed(policy, requirementId, record.id, 'label')) {
    view.label = record.label;
  }
  if (isNodeState(record.state) && nodeFieldAllowed(policy, requirementId, record.id, 'state')) {
    view.state = record.state;
  }
  if (isDate(record.plannedDate) && nodeFieldAllowed(policy, requirementId, record.id, 'plannedDate')) {
    view.plannedDate = record.plannedDate;
  }
  return view;
}

function projectEvidence(
  record: ContextGraphEvidenceRecord,
  requirementId: string,
  policy: ContextReadPolicy
): ContextEvidenceView | undefined {
  if (!isNonEmptyString(record.nodeId)) return undefined;
  const view: {
    id: string;
    nodeId: string;
    label?: string;
    observedAt?: string;
    source?: string;
    version?: number;
  } = { id: record.id, nodeId: record.nodeId };
  if (isNonEmptyString(record.label) && evidenceFieldAllowed(policy, requirementId, record.id, 'label')) {
    view.label = record.label;
  }
  if (isTimestamp(record.observedAt) && evidenceFieldAllowed(policy, requirementId, record.id, 'observedAt')) {
    view.observedAt = record.observedAt;
  }
  if (isNonEmptyString(record.source) && evidenceFieldAllowed(policy, requirementId, record.id, 'source')) {
    view.source = record.source;
  }
  if (typeof record.version === 'number' && Number.isSafeInteger(record.version) &&
      record.version >= 0 && evidenceFieldAllowed(policy, requirementId, record.id, 'version')) {
    view.version = record.version;
  }
  return view;
}

// Non-cryptographic content version of the authorized projection. It is not a
// cache key: cache admission uses the source's raw version internally, so
// changes only to hidden nodes/evidence/fields never alter the delivered
// version or reveal hidden activity.
function projectVersion(
  requirementId: string,
  quality: OkContextResult['quality'],
  nodes: readonly ContextNodeView[],
  edges: readonly ContextEdgeView[],
  evidence: readonly ContextEvidenceView[]
): string {
  const canonical = JSON.stringify({ requirementId, quality, nodes, edges, evidence });
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= BigInt(canonical.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return 'v1:' + hash.toString(16).padStart(16, '0');
}

function projectSnapshot(
  snapshot: Extract<RequirementContextSnapshot, { status: 'ok' }>,
  requirementId: string,
  policy: ContextReadPolicy,
  limits: ContextQueryLimits
): RequirementContextResult {
  const nodesById = uniqueRecords(snapshot.nodes);
  const edgesById = uniqueRecords(snapshot.edges);
  const evidenceById = uniqueRecords(snapshot.evidence);
  if (!nodesById || !edgesById || !evidenceById || !isVersion(snapshot.version)) {
    return { status: 'unavailable' };
  }
  const root = nodesById.get(requirementId);
  if (!root || root.kind !== 'requirement') return { status: 'unavailable' };

  // Trim authorized nodes and edges before traversal, sorting, budgets and
  // counting. Hidden records never compete for a budget or contribute an ID.
  const authorizedNodes = new Map<string, ContextGraphNodeRecord>();
  for (const record of [...nodesById.values()].sort((left, right) => compareId(left.id, right.id))) {
    if (!isNodeKind(record.kind)) continue;
    if (!policy.mayReadResource({ kind: 'node', requirementId, nodeId: record.id })) continue;
    authorizedNodes.set(record.id, record);
  }
  if (!authorizedNodes.has(requirementId)) return { status: 'unavailable' };

  const authorizedEdges = [...edgesById.values()]
    .filter(record => isRelation(record.relation) && isNonEmptyString(record.from) && isNonEmptyString(record.to))
    .filter(record => policy.mayReadResource({ kind: 'edge', requirementId, edgeId: record.id }))
    .sort((left, right) => compareId(left.id, right.id));
  const outgoing = new Map<string, ContextGraphEdgeRecord[]>();
  for (const edge of authorizedEdges) {
    const from = edge.from as string;
    const bucket = outgoing.get(from);
    if (bucket) bucket.push(edge);
    else outgoing.set(from, [edge]);
  }

  const visited = new Map<string, number>([[requirementId, 0]]);
  const includedEdges = new Map<string, ContextGraphEdgeRecord>();
  const queue: string[] = [requirementId];
  let nodeBudgetHit = false;
  let edgeBudgetHit = false;
  let depthBudgetHit = false;
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    const depth = visited.get(current) as number;
    for (const edge of outgoing.get(current) ?? []) {
      const target = edge.to as string;
      if (!authorizedNodes.has(target)) continue;
      const isNew = !visited.has(target);
      if (isNew) {
        if (depth + 1 > limits.maxDepth) {
          depthBudgetHit = true;
          continue;
        }
        if (visited.size >= limits.maxNodes) {
          nodeBudgetHit = true;
          continue;
        }
        if (includedEdges.size >= limits.maxEdges) {
          edgeBudgetHit = true;
          continue;
        }
        visited.set(target, depth + 1);
        queue.push(target);
      } else if (includedEdges.has(edge.id)) {
        continue;
      }
      if (includedEdges.size >= limits.maxEdges) {
        edgeBudgetHit = true;
        continue;
      }
      includedEdges.set(edge.id, edge);
    }
  }

  const nodes: ContextNodeView[] = [];
  for (const id of [...visited.keys()].sort(compareId)) {
    const record = authorizedNodes.get(id);
    const view = record && projectNode(record, requirementId, policy);
    if (view) nodes.push(view);
  }
  const edges: ContextEdgeView[] = [...includedEdges.values()]
    .sort((left, right) => compareId(left.id, right.id))
    .map(edge => ({
      id: edge.id,
      from: edge.from as string,
      to: edge.to as string,
      relation: edge.relation as ContextRelation
    }));

  const evidence: ContextEvidenceView[] = [];
  let evidenceBudgetHit = false;
  for (const record of [...evidenceById.values()].sort((left, right) => compareId(left.id, right.id))) {
    if (!isNonEmptyString(record.nodeId) || !visited.has(record.nodeId)) continue;
    if (!policy.mayReadResource({ kind: 'evidence', requirementId, evidenceId: record.id })) continue;
    if (evidence.length >= limits.maxEvidence) {
      evidenceBudgetHit = true;
      continue;
    }
    const view = projectEvidence(record, requirementId, policy);
    if (view) evidence.push(view);
  }

  const rawCoverage = normalizeCoverage(snapshot.coverage);
  const found = new Set<ContextLimitation>();
  if (rawCoverage === 'partial') found.add('source-partial');
  if (rawCoverage === 'unknown' || snapshot.coverage !== rawCoverage) found.add('source-unknown');
  if (nodeBudgetHit) found.add('node-budget');
  if (edgeBudgetHit) found.add('edge-budget');
  if (depthBudgetHit) found.add('depth-budget');
  if (evidenceBudgetHit) found.add('evidence-budget');
  const limitations = limitationOrder.filter(code => found.has(code));
  const budgetHit = nodeBudgetHit || edgeBudgetHit || depthBudgetHit || evidenceBudgetHit;
  const coverage: ContextCoverage = rawCoverage === 'unknown'
    ? 'unknown'
    : rawCoverage === 'partial' || budgetHit ? 'partial' : 'complete';
  const quality = { coverage, limitations };
  return {
    status: 'ok',
    requirementId,
    version: projectVersion(requirementId, quality, nodes, edges, evidence),
    quality,
    counts: { nodes: nodes.length, edges: edges.length, evidence: evidence.length },
    nodes,
    edges,
    evidence
  };
}

function canDeliver(result: OkContextResult, requirementId: string, policy: ContextReadPolicy): boolean {
  for (const node of result.nodes) {
    if (!policy.mayReadResource({ kind: 'node', requirementId, nodeId: node.id })) return false;
    for (const field of nodeFields) {
      if (node[field] !== undefined && !nodeFieldAllowed(policy, requirementId, node.id, field)) return false;
    }
  }
  for (const edge of result.edges) {
    if (!policy.mayReadResource({ kind: 'edge', requirementId, edgeId: edge.id })) return false;
  }
  for (const item of result.evidence) {
    if (!policy.mayReadResource({ kind: 'evidence', requirementId, evidenceId: item.id })) return false;
    for (const field of evidenceFields) {
      if (item[field] !== undefined && !evidenceFieldAllowed(policy, requirementId, item.id, field)) return false;
    }
  }
  return true;
}

export function createRequirementContextReader(
  source: RequirementContextSource,
  policy: ContextReadPolicy,
  limits: ContextQueryLimits = CONTEXT_QUERY_LIMITS
): RequirementContextReader {
  const cache = new Map<string, CachedContext>();
  const unavailable = { status: 'unavailable' } as const;

  function forget(requirementId: string) {
    cache.delete(requirementId);
  }

  function remember(requirementId: string, entry: CachedContext) {
    cache.delete(requirementId);
    cache.set(requirementId, entry);
    while (cache.size > limits.maxCachedQueries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  return {
    query(requirementId) {
      if (!isNonEmptyString(requirementId)) return unavailable;
      // Current coarse permission is checked before touching any cached or
      // source data, so a revoked subject cannot even rediscover cached facts.
      if (!policy.mayReadRequirement(requirementId)) {
        forget(requirementId);
        return unavailable;
      }
      const current = source.version(requirementId);
      if (current.status !== 'ok' || !isVersion(current.version)) {
        forget(requirementId);
        return unavailable;
      }
      const authRevision = policy.revision?.();
      const cached = cache.get(requirementId);
      // Reusing a result requires a trusted authorization revision. Without
      // one, every query rebuilds from the current policy, so a newly granted
      // or revoked resource can never be stale behind a cache hit.
      if (authRevision !== undefined && cached && cached.sourceVersion === current.version &&
          cached.authRevision === authRevision && canDeliver(cached.result, requirementId, policy)) {
        remember(requirementId, cached);
        return cached.result;
      }
      if (cached) forget(requirementId);

      const snapshot = source.snapshot(requirementId);
      if (snapshot.status !== 'ok' || !isVersion(snapshot.version)) return unavailable;
      const projected = projectSnapshot(snapshot, requirementId, policy, limits);
      if (projected.status !== 'ok') return projected;
      if (authRevision !== undefined) {
        remember(requirementId, { sourceVersion: snapshot.version, authRevision, result: projected });
      }
      return projected;
    }
  };
}
