import type {
  CodeActivityCandidate,
  CorrelationExtractor,
  CorrelationRelationType,
  CorrelationRuleSpec,
  DeliveryRecordCandidate,
  LinkHint,
  NormalizedCandidate,
  NormalizedEntityKind,
  RequirementCandidate,
  TaskCandidate
} from '@worknerve/contracts/adapter-sdk';

export type ResolvedRelation = Readonly<{
  relationId: string;
  status: 'confirmed' | 'candidate';
  relationType: CorrelationRelationType;
  fromKind: NormalizedEntityKind;
  fromId: string;
  toKind: NormalizedEntityKind;
  toId?: string;
  candidateTargetIds?: readonly string[];
  ruleId: string;
  matchMode: LinkHint['matchMode'];
  rawValue: string;
  evidenceRefs: readonly string[];
}>;

export type MultiHopChain = Readonly<{
  fromKind: NormalizedEntityKind;
  fromId: string;
  toKind: NormalizedEntityKind;
  toId: string;
  hops: readonly Readonly<{
    relationId: string;
    fromKind: NormalizedEntityKind;
    fromId: string;
    toKind: NormalizedEntityKind;
    toId: string;
    relationType: CorrelationRelationType;
    ruleId: string;
  }>[];
  evidenceRefs: readonly string[];
}>;

export type CorrelationSnapshot = Readonly<{
  requirements: readonly RequirementCandidate[];
  tasks: readonly TaskCandidate[];
  standaloneTasks: readonly TaskCandidate[];
  codeActivities: readonly CodeActivityCandidate[];
  deliveryRecords: readonly DeliveryRecordCandidate[];
  relations: readonly ResolvedRelation[];
  unresolvedHints: readonly LinkHint[];
  chains: readonly MultiHopChain[];
}>;

export type CorrelationIngestInput = Readonly<{
  requirements?: readonly RequirementCandidate[];
  tasks?: readonly TaskCandidate[];
  codeActivities?: readonly CodeActivityCandidate[];
  deliveryRecords?: readonly DeliveryRecordCandidate[];
  linkHints?: readonly LinkHint[];
}>;

export type CorrelationEngineOptions = Readonly<{
  rules?: readonly CorrelationRuleSpec[];
  extractors?: readonly CorrelationExtractor[];
  maxHops?: number;
}>;

function entityKey(kind: NormalizedEntityKind, id: string): string {
  return `${kind}:${id}`;
}

function readFieldValues(record: NormalizedCandidate, fieldPath: string): readonly string[] {
  const parts = fieldPath.split('.');
  let current: unknown = record;
  for (const part of parts) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return [];
    current = (current as Record<string, unknown>)[part];
  }
  if (typeof current === 'string' && current.trim().length > 0) return [current];
  if (Array.isArray(current)) {
    return current.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  }
  return [];
}

function extractByRule(record: NormalizedCandidate, rule: CorrelationRuleSpec): readonly LinkHint[] {
  if (!rule.fromKinds.includes(record.kind) || !rule.sourceField) return [];
  const rawFields = readFieldValues(record, rule.sourceField);
  if (rawFields.length === 0) return [];
  const extracted: string[] = [];
  if (rule.pattern) {
    const regex = new RegExp(rule.pattern, 'g');
    for (const fieldValue of rawFields) {
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(fieldValue)) !== null) {
        const captured = (match[1] ?? match[0]).trim();
        if (captured.length > 0) extracted.push(captured);
        if (match[0].length === 0) break;
      }
    }
  } else {
    for (const fieldValue of rawFields) {
      const trimmed = fieldValue.trim();
      if (trimmed.length > 0) extracted.push(trimmed);
    }
  }
  const unique = [...new Set(extracted)];
  return unique.map((rawValue, index) => Object.freeze({
    hintId: `${rule.ruleId}:${record.kind}:${record.id}:${index}:${rawValue}`,
    fromKind: record.kind,
    fromId: record.id,
    sourceInstanceId: record.source.sourceInstanceId,
    relationType: rule.relationType,
    targetKind: rule.targetKind,
    matchMode: rule.matchMode,
    rawValue,
    ruleId: rule.ruleId,
    ...('evidenceRefs' in record && record.evidenceRefs[0] ? { evidenceRef: record.evidenceRefs[0] } : {})
  }));
}

/**
 * Generic, enterprise-rule-driven asynchronous multi-hop correlation engine.
 *
 * Core invariants enforced here:
 * - Zero hardcoded company branch/commit/job regexes: all extraction comes from
 *   enterprise-configured CorrelationRuleSpec / CorrelationExtractor or explicit LinkHints.
 * - First-class standalone tasks: tasks without a requirement link are never dropped
 *   and never assigned a fabricated requirement.
 * - Asynchronous stitching: entities arriving in arbitrary order across platforms
 *   (e.g. Jenkins -> GitLab merge record -> Task -> Requirement) resolve on recompute.
 * - Ambiguity protection: duplicate title/value matches degrade to status='candidate'
 *   rather than silently misbinding.
 * - Authority protection: delivery.build / delivery.deployment never mutate
 *   requirement or task completion state.
 */
export function createCorrelationEngine(options: CorrelationEngineOptions = {}) {
  const rules = Object.freeze([...(options.rules ?? [])]);
  const extractors = Object.freeze([...(options.extractors ?? [])]);
  const maxHops = Math.max(1, Math.min(options.maxHops ?? 4, 8));

  const requirements = new Map<string, RequirementCandidate>();
  const tasks = new Map<string, TaskCandidate>();
  const codeActivities = new Map<string, CodeActivityCandidate>();
  const deliveryRecords = new Map<string, DeliveryRecordCandidate>();
  const explicitHints = new Map<string, LinkHint>();

  function ingest(input: CorrelationIngestInput): void {
    for (const req of input.requirements ?? []) requirements.set(req.id, req);
    for (const task of input.tasks ?? []) tasks.set(task.id, task);
    for (const code of input.codeActivities ?? []) codeActivities.set(code.id, code);
    for (const delivery of input.deliveryRecords ?? []) deliveryRecords.set(delivery.id, delivery);
    for (const hint of input.linkHints ?? []) explicitHints.set(hint.hintId, hint);
  }

  function allRecords(): readonly NormalizedCandidate[] {
    return [
      ...requirements.values(),
      ...tasks.values(),
      ...codeActivities.values(),
      ...deliveryRecords.values()
    ];
  }

  function matchTargets(hint: LinkHint): readonly string[] {
    const val = hint.rawValue.trim();
    if (!val) return [];
    const hits = new Set<string>();

    if (hint.targetKind === 'work.requirement') {
      for (const req of requirements.values()) {
        if (hint.matchMode === 'exact-id' && req.id === val) hits.add(req.id);
        else if (hint.matchMode === 'exact-display-id' && (req.displayId === val || req.id === val)) hits.add(req.id);
        else if (hint.matchMode === 'title-match' && req.title.trim() === val) hits.add(req.id);
      }
      return [...hits].sort();
    }

    if (hint.targetKind === 'work.task' || hint.targetKind === 'work.defect' ||
        hint.targetKind === 'work.incident' || hint.targetKind === 'work.change') {
      for (const task of tasks.values()) {
        if (task.kind !== hint.targetKind) continue;
        if (hint.matchMode === 'exact-id' && task.id === val) hits.add(task.id);
        else if (hint.matchMode === 'exact-display-id' && (task.displayId === val || task.id === val)) hits.add(task.id);
        else if (hint.matchMode === 'title-match' && task.title.trim() === val) hits.add(task.id);
      }
      return [...hits].sort();
    }

    if (hint.targetKind === 'code.branch' || hint.targetKind === 'code.commit' ||
        hint.targetKind === 'code.merge-request') {
      for (const code of codeActivities.values()) {
        if (code.kind !== hint.targetKind) continue;
        if (hint.matchMode === 'exact-id' && code.id === val) hits.add(code.id);
        else if (hint.matchMode === 'branch-name' && code.branch === val) hits.add(code.id);
        else if (hint.matchMode === 'commit-sha' &&
          (code.commitSha === val || code.mergedCommitShas?.includes(val))) {
          hits.add(code.id);
        }
      }
      return [...hits].sort();
    }

    if (hint.targetKind === 'delivery.build' || hint.targetKind === 'delivery.deployment') {
      for (const delivery of deliveryRecords.values()) {
        if (delivery.kind !== hint.targetKind) continue;
        if (hint.matchMode === 'exact-id' && delivery.id === val) hits.add(delivery.id);
      }
      return [...hits].sort();
    }

    return [];
  }

  function recompute(): CorrelationSnapshot {
    const collectedHints = new Map<string, LinkHint>(explicitHints);
    const records = allRecords();

    for (const record of records) {
      for (const rule of rules) {
        for (const hint of extractByRule(record, rule)) {
          collectedHints.set(hint.hintId, hint);
        }
      }
      for (const extractor of extractors) {
        for (const hint of extractor(record)) {
          collectedHints.set(hint.hintId, hint);
        }
      }
    }

    const relations: ResolvedRelation[] = [];
    const unresolvedHints: LinkHint[] = [];
    const seenRelationKey = new Set<string>();

    for (const hint of collectedHints.values()) {
      const matched = matchTargets(hint);
      if (matched.length === 0) {
        unresolvedHints.push(hint);
        continue;
      }
      if (matched.length === 1) {
        const toId = matched[0];
        if (hint.fromKind === hint.targetKind && hint.fromId === toId) continue;
        const relKey = `${hint.fromKind}:${hint.fromId}|${hint.relationType}|${hint.targetKind}:${toId}|${hint.ruleId}`;
        if (seenRelationKey.has(relKey)) continue;
        seenRelationKey.add(relKey);
        relations.push(Object.freeze({
          relationId: `rel:${relKey}`,
          status: 'confirmed',
          relationType: hint.relationType,
          fromKind: hint.fromKind,
          fromId: hint.fromId,
          toKind: hint.targetKind,
          toId,
          ruleId: hint.ruleId,
          matchMode: hint.matchMode,
          rawValue: hint.rawValue,
          evidenceRefs: Object.freeze(hint.evidenceRef ? [hint.evidenceRef] : [])
        }));
      } else {
        const candKey = `${hint.fromKind}:${hint.fromId}|${hint.relationType}|${hint.targetKind}:candidate:${matched.join(',')}|${hint.ruleId}`;
        if (seenRelationKey.has(candKey)) continue;
        seenRelationKey.add(candKey);
        relations.push(Object.freeze({
          relationId: `cand:${candKey}`,
          status: 'candidate',
          relationType: hint.relationType,
          fromKind: hint.fromKind,
          fromId: hint.fromId,
          toKind: hint.targetKind,
          candidateTargetIds: Object.freeze(matched),
          ruleId: hint.ruleId,
          matchMode: hint.matchMode,
          rawValue: hint.rawValue,
          evidenceRefs: Object.freeze(hint.evidenceRef ? [hint.evidenceRef] : [])
        }));
      }
    }

    // Build adjacency list over confirmed edges for deterministic multi-hop traversal.
    const adjacency = new Map<string, ResolvedRelation[]>();
    const taskLinkedToRequirement = new Set<string>();
    for (const rel of relations) {
      if (rel.status !== 'confirmed' || !rel.toId) continue;
      const fromKey = entityKey(rel.fromKind, rel.fromId);
      const list = adjacency.get(fromKey) ?? [];
      list.push(rel);
      adjacency.set(fromKey, list);
      if ((rel.fromKind === 'work.task' || rel.fromKind === 'work.defect' ||
          rel.fromKind === 'work.incident' || rel.fromKind === 'work.change') &&
          rel.toKind === 'work.requirement') {
        taskLinkedToRequirement.add(rel.fromId);
      }
    }

    const chains: MultiHopChain[] = [];
    const seenChains = new Set<string>();

    function walk(
      startKind: NormalizedEntityKind,
      startId: string,
      currentKind: NormalizedEntityKind,
      currentId: string,
      visited: Set<string>,
      hops: MultiHopChain['hops'][number][],
      evidences: string[]
    ) {
      if (hops.length >= maxHops) return;
      const outgoing = adjacency.get(entityKey(currentKind, currentId)) ?? [];
      for (const edge of outgoing) {
        if (!edge.toId) continue;
        const nextKey = entityKey(edge.toKind, edge.toId);
        if (visited.has(nextKey)) continue;
        const nextHops = [
          ...hops,
          Object.freeze({
            relationId: edge.relationId,
            fromKind: edge.fromKind,
            fromId: edge.fromId,
            toKind: edge.toKind,
            toId: edge.toId,
            relationType: edge.relationType,
            ruleId: edge.ruleId
          })
        ];
        const nextEvidences = [...new Set([...evidences, ...edge.evidenceRefs])];
        if (nextHops.length >= 2) {
          const chainKey = `${startKind}:${startId}->${edge.toKind}:${edge.toId}|${nextHops.map(h => h.relationId).join('>')}`;
          if (!seenChains.has(chainKey)) {
            seenChains.add(chainKey);
            chains.push(Object.freeze({
              fromKind: startKind,
              fromId: startId,
              toKind: edge.toKind,
              toId: edge.toId,
              hops: Object.freeze(nextHops),
              evidenceRefs: Object.freeze(nextEvidences)
            }));
          }
        }
        visited.add(nextKey);
        walk(startKind, startId, edge.toKind, edge.toId, visited, nextHops, nextEvidences);
        visited.delete(nextKey);
      }
    }

    for (const [startKey, outgoing] of adjacency.entries()) {
      if (outgoing.length === 0) continue;
      const first = outgoing[0];
      const visited = new Set<string>([startKey]);
      walk(first.fromKind, first.fromId, first.fromKind, first.fromId, visited, [], []);
    }

    const allTasks = [...tasks.values()];
    const standaloneTasks = allTasks.filter(t => !taskLinkedToRequirement.has(t.id));

    return Object.freeze({
      requirements: Object.freeze([...requirements.values()]),
      tasks: Object.freeze(allTasks),
      standaloneTasks: Object.freeze(standaloneTasks),
      codeActivities: Object.freeze([...codeActivities.values()]),
      deliveryRecords: Object.freeze([...deliveryRecords.values()]),
      relations: Object.freeze(relations),
      unresolvedHints: Object.freeze(unresolvedHints),
      chains: Object.freeze(chains)
    });
  }

  return Object.freeze({
    ingest,
    recompute,
    clear() {
      requirements.clear();
      tasks.clear();
      codeActivities.clear();
      deliveryRecords.clear();
      explicitHints.clear();
    }
  });
}

/**
 * Authority invariant: delivery builds or deployments can provide verification
 * evidence, never overwrite authoritative requirement or task completion state.
 */
export function isAuthoritativeCompletionSource(entityKind: NormalizedEntityKind): boolean {
  return entityKind === 'work.requirement' || entityKind === 'work.task' ||
    entityKind === 'work.defect' || entityKind === 'work.incident' || entityKind === 'work.change';
}
