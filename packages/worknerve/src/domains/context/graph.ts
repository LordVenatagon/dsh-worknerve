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
  // Trusted authorization fence. It must be present for Context delivery and
  // must change whenever any permission relevant to this reader changes.
  revision(): string | number | undefined;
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
type CachedContext = Readonly<{ sourceVersion: number; authRevision: string | number; result: OkContextResult }>;

const nodeKinds: readonly ContextNodeKind[] = ['requirement', 'phase', 'milestone'];
const nodeStates: readonly ContextNodeState[] = ['done', 'current', 'next', 'later'];
const relations: readonly ContextRelation[] = ['has-phase', 'next'];
const limitationOrder: readonly ContextLimitation[] = [
  'source-partial', 'source-unknown', 'invalid-source-record',
  'node-budget', 'edge-budget', 'depth-budget', 'evidence-budget'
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

function isAuthRevision(value: unknown): value is string | number {
  return (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value));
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

type ProjectionIssues = { invalidRecord: boolean };

function projectNode(
  record: ContextGraphNodeRecord,
  requirementId: string,
  policy: ContextReadPolicy,
  issues: ProjectionIssues
): ContextNodeView | undefined {
  if (!isNodeKind(record.kind)) return undefined;
  const view: { id: string; kind: ContextNodeKind; label?: string; state?: ContextNodeState; plannedDate?: string } = {
    id: record.id,
    kind: record.kind
  };
  if (nodeFieldAllowed(policy, requirementId, record.id, 'label')) {
    if (isNonEmptyString(record.label)) view.label = record.label;
    else if (record.label !== undefined) issues.invalidRecord = true;
  }
  if (nodeFieldAllowed(policy, requirementId, record.id, 'state')) {
    if (isNodeState(record.state)) view.state = record.state;
    else if (record.state !== undefined) issues.invalidRecord = true;
  }
  if (nodeFieldAllowed(policy, requirementId, record.id, 'plannedDate')) {
    if (isDate(record.plannedDate)) view.plannedDate = record.plannedDate;
    else if (record.plannedDate !== undefined) issues.invalidRecord = true;
  }
  return view;
}

function projectEvidence(
  record: ContextGraphEvidenceRecord,
  requirementId: string,
  policy: ContextReadPolicy,
  issues: ProjectionIssues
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
  if (evidenceFieldAllowed(policy, requirementId, record.id, 'label')) {
    if (isNonEmptyString(record.label)) view.label = record.label;
    else if (record.label !== undefined) issues.invalidRecord = true;
  }
  if (evidenceFieldAllowed(policy, requirementId, record.id, 'observedAt')) {
    if (isTimestamp(record.observedAt)) view.observedAt = record.observedAt;
    else if (record.observedAt !== undefined) issues.invalidRecord = true;
  }
  if (evidenceFieldAllowed(policy, requirementId, record.id, 'source')) {
    if (isNonEmptyString(record.source)) view.source = record.source;
    else if (record.source !== undefined) issues.invalidRecord = true;
  }
  if (evidenceFieldAllowed(policy, requirementId, record.id, 'version')) {
    if (typeof record.version === 'number' && Number.isSafeInteger(record.version) && record.version >= 0) {
      view.version = record.version;
    } else if (record.version !== undefined) {
      issues.invalidRecord = true;
    }
  }
  return view;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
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
  const issues: ProjectionIssues = { invalidRecord: false };

  // Trim authorized nodes and edges before traversal, sorting, budgets and
  // counting. Hidden records never compete for a budget or contribute an ID.
  const authorizedNodes = new Map<string, ContextGraphNodeRecord>();
  for (const record of [...nodesById.values()].sort((left, right) => compareId(left.id, right.id))) {
    if (!policy.mayReadResource({ kind: 'node', requirementId, nodeId: record.id })) continue;
    if (!isNodeKind(record.kind)) {
      issues.invalidRecord = true;
      continue;
    }
    authorizedNodes.set(record.id, record);
  }
  if (!authorizedNodes.has(requirementId)) return { status: 'unavailable' };

  const authorizedEdges: ContextGraphEdgeRecord[] = [];
  for (const record of [...edgesById.values()].sort((left, right) => compareId(left.id, right.id))) {
    if (!policy.mayReadResource({ kind: 'edge', requirementId, edgeId: record.id })) continue;
    if (!isRelation(record.relation) || !isNonEmptyString(record.from) || !isNonEmptyString(record.to)) {
      issues.invalidRecord = true;
      continue;
    }
    authorizedEdges.push(record);
  }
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
    const view = record && projectNode(record, requirementId, policy, issues);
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
    if (!policy.mayReadResource({ kind: 'evidence', requirementId, evidenceId: record.id })) continue;
    if (!isNonEmptyString(record.nodeId)) {
      issues.invalidRecord = true;
      continue;
    }
    if (!visited.has(record.nodeId)) continue;
    if (evidence.length >= limits.maxEvidence) {
      evidenceBudgetHit = true;
      continue;
    }
    const view = projectEvidence(record, requirementId, policy, issues);
    if (view) evidence.push(view);
  }

  const rawCoverage = normalizeCoverage(snapshot.coverage);
  const found = new Set<ContextLimitation>();
  if (rawCoverage === 'partial') found.add('source-partial');
  if (rawCoverage === 'unknown' || snapshot.coverage !== rawCoverage) found.add('source-unknown');
  if (issues.invalidRecord) found.add('invalid-source-record');
  if (nodeBudgetHit) found.add('node-budget');
  if (edgeBudgetHit) found.add('edge-budget');
  if (depthBudgetHit) found.add('depth-budget');
  if (evidenceBudgetHit) found.add('evidence-budget');
  const limitations = limitationOrder.filter(code => found.has(code));
  const budgetHit = nodeBudgetHit || edgeBudgetHit || depthBudgetHit || evidenceBudgetHit;
  const coverage: ContextCoverage = rawCoverage === 'unknown'
    ? 'unknown'
    : rawCoverage === 'partial' || budgetHit || issues.invalidRecord ? 'partial' : 'complete';
  const quality = { coverage, limitations };
  return deepFreeze({
    status: 'ok',
    requirementId,
    version: projectVersion(requirementId, quality, nodes, edges, evidence),
    quality,
    counts: { nodes: nodes.length, edges: edges.length, evidence: evidence.length },
    nodes,
    edges,
    evidence
  });
}

function deliveryRefs(result: OkContextResult, requirementId: string): ContextResourceRef[] {
  const refs: ContextResourceRef[] = [];
  for (const node of result.nodes) {
    refs.push({ kind: 'node', requirementId, nodeId: node.id });
    for (const field of nodeFields) {
      if (node[field] !== undefined) {
        refs.push({ kind: 'node-field', requirementId, nodeId: node.id, field });
      }
    }
  }
  for (const edge of result.edges) {
    refs.push({ kind: 'edge', requirementId, edgeId: edge.id });
  }
  for (const item of result.evidence) {
    refs.push({ kind: 'evidence', requirementId, evidenceId: item.id });
    for (const field of evidenceFields) {
      if (item[field] !== undefined) {
        refs.push({ kind: 'evidence-field', requirementId, evidenceId: item.id, field });
      }
    }
  }
  return refs;
}

function canDeliver(result: OkContextResult, requirementId: string, policy: ContextReadPolicy): boolean {
  return deliveryRefs(result, requirementId).every(resource => policy.mayReadResource(resource));
}

export function createRequirementContextReader(
  source: RequirementContextSource,
  policy: ContextReadPolicy,
  limits: ContextQueryLimits = CONTEXT_QUERY_LIMITS
): RequirementContextReader {
  const cache = new Map<string, CachedContext>();
  const delivered = new Map<string, readonly ContextResourceRef[]>();
  const unavailable = { status: 'unavailable' } as const;
  // A view handle that has observed revocation of a delivered scope is
  // permanently fenced; fresh permission requires a fresh handle. Target-level
  // denial before any delivery never poisons unrelated authorized scopes.
  let invalidated = false;

  function invalidate() {
    invalidated = true;
    cache.clear();
    delivered.clear();
  }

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

  // Final delivery fence. Coarse/revision checks bracket the resource checks
  // so a revocation performed inside an access hook is also observed.
  function fencePasses(
    requirementId: string,
    authRevision: string | number,
    result?: OkContextResult
  ) {
    if (!policy.mayReadRequirement(requirementId)) return false;
    if (policy.revision() !== authRevision) return false;
    if (result && !canDeliver(result, requirementId, policy)) return false;
    if (!policy.mayReadRequirement(requirementId)) return false;
    if (policy.revision() !== authRevision) return false;
    return true;
  }

  return {
    query(requirementId) {
      if (invalidated) return unavailable;
      if (!isNonEmptyString(requirementId)) return unavailable;
      // Current coarse permission is checked before any cached or source data.
      // Denying a never-delivered target is not revocation of this handle;
      // denying a scope this handle already delivered permanently fences it.
      if (!policy.mayReadRequirement(requirementId)) {
        if (delivered.has(requirementId)) invalidate();
        return unavailable;
      }
      const authRevision = policy.revision();
      // Context delivery requires a trusted authorization fence. Without one
      // there is no sound way to order concurrent revocation against handoff,
      // so this query fails closed before reading or returning any data.
      if (!isAuthRevision(authRevision)) return unavailable;
      if (!delivered.has(requirementId) && delivered.size >= limits.maxCachedQueries) {
        invalidate();
        return unavailable;
      }
      // Recheck every scope this handle ever delivered, not only the latest
      // query or the requested requirement.
      for (const refs of delivered.values()) {
        if (!refs.every(resource => policy.mayReadResource(resource))) {
          invalidate();
          return unavailable;
        }
      }
      const current = source.version(requirementId);
      if (current.status !== 'ok' || !isVersion(current.version)) {
        forget(requirementId);
        return unavailable;
      }
      const cached = cache.get(requirementId);
      // Reusing a result requires matching source and trusted authorization
      // revisions plus the complete final delivery fence below.
      if (cached && cached.sourceVersion === current.version && cached.authRevision === authRevision) {
        if (fencePasses(requirementId, authRevision, cached.result)) {
          remember(requirementId, cached);
          delivered.set(requirementId, deliveryRefs(cached.result, requirementId));
          return cached.result;
        }
        invalidate();
        return unavailable;
      }
      if (cached) forget(requirementId);

      const snapshot = source.snapshot(requirementId);
      if (snapshot.status !== 'ok' || !isVersion(snapshot.version)) return unavailable;
      const projected = projectSnapshot(snapshot, requirementId, policy, limits);
      if (projected.status !== 'ok') {
        // Authorization changing during projection is a revocation event and
        // fences the handle. A malformed/transient snapshot with stable
        // authorization only fails this target/query and does not poison it.
        if (!policy.mayReadRequirement(requirementId) || policy.revision() !== authRevision) invalidate();
        else forget(requirementId);
        return unavailable;
      }
      if (!fencePasses(requirementId, authRevision, projected)) {
        invalidate();
        return unavailable;
      }
      remember(requirementId, { sourceVersion: snapshot.version, authRevision, result: projected });
      delivered.set(requirementId, deliveryRefs(projected, requirementId));
      return projected;
    }
  };
}
