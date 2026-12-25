import type {
  CodeActivityCandidate,
  CorrelationExtractor,
  CorrelationRelationType,
  CorrelationRuleSpec,
  DeliveryRecordCandidate,
  DiscussionCandidate,
  DocumentCandidate,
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
  documents: readonly DocumentCandidate[];
  discussions: readonly DiscussionCandidate[];
  relations: readonly ResolvedRelation[];
  unresolvedHints: readonly LinkHint[];
  chains: readonly MultiHopChain[];
  truncated: boolean;
}>;

export type CorrelationIngestInput = Readonly<{
  requirements?: readonly RequirementCandidate[];
  tasks?: readonly TaskCandidate[];
  codeActivities?: readonly CodeActivityCandidate[];
  deliveryRecords?: readonly DeliveryRecordCandidate[];
  documents?: readonly DocumentCandidate[];
  discussions?: readonly DiscussionCandidate[];
  linkHints?: readonly LinkHint[];
}>;

export type CorrelationEngineOptions = Readonly<{
  rules?: readonly CorrelationRuleSpec[];
  extractors?: readonly CorrelationExtractor[];
  maxHops?: number;
  maxChains?: number;
  maxSteps?: number;
  maxOutDegree?: number;
}>;

const MAX_RULE_PATTERN_LENGTH = 256;
const MAX_REGEX_INPUT_LENGTH = 4096;
const DEFAULT_MAX_CHAINS = 2000;
const DEFAULT_MAX_STEPS = 20_000;
const DEFAULT_MAX_OUT_DEGREE = 64;
const INTEGER_REVISION_RE = /^-?\d+$/;
const ISO_TIMESTAMP_REVISION_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-](\d{2}):(\d{2}))$/;

type CompiledCorrelationRule = Readonly<{
  spec: CorrelationRuleSpec;
  regex?: RegExp;
}>;

type InvertedIndexes = Readonly<{
  reqById: ReadonlyMap<string, string>;
  reqByDisplayId: ReadonlyMap<string, ReadonlySet<string>>;
  reqByTitle: ReadonlyMap<string, ReadonlySet<string>>;
  taskById: ReadonlyMap<string, string>;
  taskByDisplayId: ReadonlyMap<string, ReadonlySet<string>>;
  taskByTitle: ReadonlyMap<string, ReadonlySet<string>>;
  taskAnyIdToKind: ReadonlyMap<string, NormalizedEntityKind>;
  taskAnyDisplayIdToKinds: ReadonlyMap<string, ReadonlySet<NormalizedEntityKind>>;
  codeById: ReadonlyMap<string, string>;
  codeByBranch: ReadonlyMap<string, ReadonlySet<string>>;
  codeBySha: ReadonlyMap<string, ReadonlySet<string>>;
  deliveryById: ReadonlyMap<string, string>;
  docById: ReadonlyMap<string, string>;
  docByTitle: ReadonlyMap<string, ReadonlySet<string>>;
  discById: ReadonlyMap<string, string>;
  discByTitle: ReadonlyMap<string, ReadonlySet<string>>;
}>;

function entityKey(kind: NormalizedEntityKind, id: string): string {
  return `${kind}:${id}`;
}

function kindScopedKey(kind: NormalizedEntityKind, value: string): string {
  return `${kind}\0${value}`;
}

function addToMultiMap(map: Map<string, Set<string>>, key: string, id: string): void {
  let set = map.get(key);
  if (!set) {
    set = new Set<string>();
    map.set(key, set);
  }
  set.add(id);
}

function parseIntegerRevision(revision: string | undefined): bigint | undefined {
  if (typeof revision !== 'string') return undefined;
  const trimmed = revision.trim();
  if (!INTEGER_REVISION_RE.test(trimmed)) return undefined;
  return BigInt(trimmed);
}

type ParsedIsoRevision = Readonly<{
  epochMs: number;
  subMsNanos: number;
}>;

function daysInGregorianMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function parseIsoTimestampRevision(revision: string | undefined): ParsedIsoRevision | undefined {
  if (typeof revision !== 'string') return undefined;
  const trimmed = revision.trim();
  const match = ISO_TIMESTAMP_REVISION_RE.exec(trimmed);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (year < 1970 || year > 9999 || month < 1 || month > 12) return undefined;
  if (day < 1 || day > daysInGregorianMonth(year, month)) return undefined;
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  if (match[8] !== 'Z') {
    const offH = Number(match[9]);
    const offM = Number(match[10]);
    if (offH > 14 || offM > 59 || (offH === 14 && offM !== 0)) return undefined;
  }
  const frac = (match[7] ?? '').padEnd(9, '0');
  const msPart = frac.slice(0, 3);
  const subMsNanos = Number(frac.slice(3, 9));
  const canonicalIso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.${msPart}${match[8]}`;
  const epochMs = Date.parse(canonicalIso);
  if (!Number.isFinite(epochMs)) return undefined;
  return Object.freeze({ epochMs, subMsNanos });
}

export function shouldOverwriteEntity<T extends Readonly<{ source?: Readonly<{ revision?: string }> }>>(
  existing: T | undefined,
  incoming: T
): boolean {
  if (!existing) return true;
  const existingRev = parseIntegerRevision(existing.source?.revision);
  const incomingRev = parseIntegerRevision(incoming.source?.revision);
  if (existingRev !== undefined && incomingRev !== undefined) {
    return incomingRev >= existingRev;
  }
  const existingIso = parseIsoTimestampRevision(existing.source?.revision);
  const incomingIso = parseIsoTimestampRevision(incoming.source?.revision);
  if (existingIso !== undefined && incomingIso !== undefined) {
    if (incomingIso.epochMs !== existingIso.epochMs) {
      return incomingIso.epochMs > existingIso.epochMs;
    }
    return incomingIso.subMsNanos >= existingIso.subMsNanos;
  }
  return true;
}

function compileRule(rule: CorrelationRuleSpec): CompiledCorrelationRule {
  if (rule.pattern === undefined || rule.pattern.length === 0) {
    return Object.freeze({ spec: rule });
  }
  if (rule.pattern.length > MAX_RULE_PATTERN_LENGTH) {
    throw new Error(
      `Correlation rule ${rule.ruleId} pattern exceeds maximum length of ${MAX_RULE_PATTERN_LENGTH} characters`
    );
  }
  let regex: RegExp;
  try {
    regex = new RegExp(rule.pattern, 'g');
  } catch (error) {
    throw new Error(
      `Correlation rule ${rule.ruleId} has invalid regex pattern: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return Object.freeze({ spec: rule, regex });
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

function candidateIdOf(record: NormalizedCandidate): string {
  if ('entityId' in record && typeof record.entityId === 'string' && record.entityId.length > 0) {
    return record.entityId;
  }
  return 'id' in record && typeof record.id === 'string' ? record.id : '';
}

function candidateSourceInstanceIdOf(record: NormalizedCandidate): string {
  if ('source' in record && record.source && typeof record.source.sourceInstanceId === 'string') {
    return record.source.sourceInstanceId;
  }
  return 'sourceInstanceId' in record && typeof record.sourceInstanceId === 'string'
    ? record.sourceInstanceId
    : '';
}

function extractByRule(record: NormalizedCandidate, compiled: CompiledCorrelationRule): readonly LinkHint[] {
  const rule = compiled.spec;
  if (!rule.fromKinds.includes(record.kind) || !rule.sourceField) return [];
  const recId = candidateIdOf(record);
  const recSource = candidateSourceInstanceIdOf(record);
  if (!recId) return [];
  const rawFields = readFieldValues(record, rule.sourceField);
  if (rawFields.length === 0) return [];
  const extracted: string[] = [];
  if (compiled.regex) {
    const regex = compiled.regex;
    for (const fieldValue of rawFields) {
      const bounded = fieldValue.length > MAX_REGEX_INPUT_LENGTH
        ? fieldValue.slice(0, MAX_REGEX_INPUT_LENGTH)
        : fieldValue;
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(bounded)) !== null) {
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
    hintId: `${rule.ruleId}:${record.kind}:${recId}:${index}:${rawValue}`,
    fromKind: record.kind,
    fromId: recId,
    sourceInstanceId: recSource,
    relationType: rule.relationType,
    targetKind: rule.targetKind,
    matchMode: rule.matchMode,
    rawValue,
    ruleId: rule.ruleId,
    ...('evidenceRefs' in record && record.evidenceRefs?.[0] ? { evidenceRef: record.evidenceRefs[0] } : {})
  }));
}

function toSortedIds(hits: ReadonlySet<string> | undefined): readonly string[] {
  if (!hits || hits.size === 0) return [];
  if (hits.size === 1) return [...hits];
  return [...hits].sort();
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
  const compiledRules = Object.freeze((options.rules ?? []).map(compileRule));
  const extractors = Object.freeze([...(options.extractors ?? [])]);
  const maxHops = Math.max(1, Math.min(options.maxHops ?? 4, 8));
  const maxChains = Math.max(1, Math.floor(options.maxChains ?? DEFAULT_MAX_CHAINS));
  const maxSteps = Math.max(1, Math.floor(options.maxSteps ?? DEFAULT_MAX_STEPS));
  const maxOutDegree = Math.max(1, Math.floor(options.maxOutDegree ?? DEFAULT_MAX_OUT_DEGREE));

  const requirements = new Map<string, RequirementCandidate>();
  const tasks = new Map<string, TaskCandidate>();
  const codeActivities = new Map<string, CodeActivityCandidate>();
  const deliveryRecords = new Map<string, DeliveryRecordCandidate>();
  const documents = new Map<string, DocumentCandidate>();
  const discussions = new Map<string, DiscussionCandidate>();
  const explicitHints = new Map<string, LinkHint>();

  let mutationVersion = 0;
  let cachedVersion = -1;
  let cachedSnapshot: CorrelationSnapshot | undefined;

  function shouldOverwriteDocument(existing: DocumentCandidate | undefined, incoming: DocumentCandidate): boolean {
    if (!existing) return true;
    const exRev = existing.source?.revision ?? existing.version ?? existing.updatedAt;
    const inRev = incoming.source?.revision ?? incoming.version ?? incoming.updatedAt;
    return shouldOverwriteEntity(
      { source: { ...(exRev !== undefined ? { revision: exRev } : {}) } },
      { source: { ...(inRev !== undefined ? { revision: inRev } : {}) } }
    );
  }

  function shouldOverwriteDiscussion(existing: DiscussionCandidate | undefined, incoming: DiscussionCandidate): boolean {
    if (!existing) return true;
    const exRev = existing.source?.revision ?? existing.occurredAt;
    const inRev = incoming.source?.revision ?? incoming.occurredAt;
    return shouldOverwriteEntity(
      { source: { ...(exRev !== undefined ? { revision: exRev } : {}) } },
      { source: { ...(inRev !== undefined ? { revision: inRev } : {}) } }
    );
  }

  function ingest(input: CorrelationIngestInput): void {
    let mutated = false;
    for (const req of input.requirements ?? []) {
      if (shouldOverwriteEntity(requirements.get(req.id), req)) {
        requirements.set(req.id, req);
        mutated = true;
      }
    }
    for (const task of input.tasks ?? []) {
      if (shouldOverwriteEntity(tasks.get(task.id), task)) {
        tasks.set(task.id, task);
        mutated = true;
      }
    }
    for (const code of input.codeActivities ?? []) {
      if (shouldOverwriteEntity(codeActivities.get(code.id), code)) {
        codeActivities.set(code.id, code);
        mutated = true;
      }
    }
    for (const delivery of input.deliveryRecords ?? []) {
      if (shouldOverwriteEntity(deliveryRecords.get(delivery.id), delivery)) {
        deliveryRecords.set(delivery.id, delivery);
        mutated = true;
      }
    }
    for (const doc of input.documents ?? []) {
      const id = doc.entityId || doc.id;
      if (!id) continue;
      if (shouldOverwriteDocument(documents.get(id), doc)) {
        documents.set(id, doc);
        mutated = true;
      }
    }
    for (const disc of input.discussions ?? []) {
      const id = disc.entityId || disc.id;
      if (!id) continue;
      if (shouldOverwriteDiscussion(discussions.get(id), disc)) {
        discussions.set(id, disc);
        mutated = true;
      }
    }
    for (const hint of input.linkHints ?? []) {
      explicitHints.set(hint.hintId, hint);
      mutated = true;
    }
    if (mutated) {
      mutationVersion += 1;
    }
  }

  function allRecords(): readonly NormalizedCandidate[] {
    return [
      ...requirements.values(),
      ...tasks.values(),
      ...codeActivities.values(),
      ...deliveryRecords.values(),
      ...documents.values(),
      ...discussions.values()
    ];
  }

  function buildIndexes(): InvertedIndexes {
    const reqById = new Map<string, string>();
    const reqByDisplayId = new Map<string, Set<string>>();
    const reqByTitle = new Map<string, Set<string>>();
    for (const req of requirements.values()) {
      reqById.set(req.id, req.id);
      addToMultiMap(reqByDisplayId, req.id, req.id);
      if (req.displayId) addToMultiMap(reqByDisplayId, req.displayId, req.id);
      const trimmedTitle = req.title.trim();
      if (trimmedTitle) addToMultiMap(reqByTitle, trimmedTitle, req.id);
    }

    const taskById = new Map<string, string>();
    const taskByDisplayId = new Map<string, Set<string>>();
    const taskByTitle = new Map<string, Set<string>>();
    const taskAnyIdToKind = new Map<string, NormalizedEntityKind>();
    const taskAnyDisplayIdToKinds = new Map<string, Set<NormalizedEntityKind>>();
    for (const task of tasks.values()) {
      taskById.set(kindScopedKey(task.kind, task.id), task.id);
      taskAnyIdToKind.set(task.id, task.kind);
      addToMultiMap(taskByDisplayId, kindScopedKey(task.kind, task.id), task.id);
      addToMultiMap(taskAnyDisplayIdToKinds as Map<string, Set<string>>, task.id, task.kind);
      if (task.displayId) {
        addToMultiMap(taskByDisplayId, kindScopedKey(task.kind, task.displayId), task.id);
        addToMultiMap(taskAnyDisplayIdToKinds as Map<string, Set<string>>, task.displayId, task.kind);
      }
      const trimmedTitle = task.title.trim();
      if (trimmedTitle) addToMultiMap(taskByTitle, kindScopedKey(task.kind, trimmedTitle), task.id);
    }

    const codeById = new Map<string, string>();
    const codeByBranch = new Map<string, Set<string>>();
    const codeBySha = new Map<string, Set<string>>();
    for (const code of codeActivities.values()) {
      codeById.set(kindScopedKey(code.kind, code.id), code.id);
      if (code.branch) addToMultiMap(codeByBranch, kindScopedKey(code.kind, code.branch), code.id);
      if (code.commitSha) addToMultiMap(codeBySha, kindScopedKey(code.kind, code.commitSha), code.id);
      if (code.mergedCommitShas) {
        for (const sha of code.mergedCommitShas) {
          if (sha) addToMultiMap(codeBySha, kindScopedKey(code.kind, sha), code.id);
        }
      }
    }

    const deliveryById = new Map<string, string>();
    for (const delivery of deliveryRecords.values()) {
      deliveryById.set(kindScopedKey(delivery.kind, delivery.id), delivery.id);
    }

    const docById = new Map<string, string>();
    const docByTitle = new Map<string, Set<string>>();
    for (const [id, doc] of documents.entries()) {
      docById.set(id, id);
      const trimmedTitle = doc.title.trim();
      if (trimmedTitle) addToMultiMap(docByTitle, trimmedTitle, id);
    }

    const discById = new Map<string, string>();
    const discByTitle = new Map<string, Set<string>>();
    for (const [id, disc] of discussions.entries()) {
      discById.set(id, id);
      const trimmedTitle = disc.title.trim();
      if (trimmedTitle) addToMultiMap(discByTitle, trimmedTitle, id);
    }

    return {
      reqById,
      reqByDisplayId,
      reqByTitle,
      taskById,
      taskByDisplayId,
      taskByTitle,
      taskAnyIdToKind,
      taskAnyDisplayIdToKinds,
      codeById,
      codeByBranch,
      codeBySha,
      deliveryById,
      docById,
      docByTitle,
      discById,
      discByTitle
    };
  }

  function matchTargets(hint: LinkHint, indexes: InvertedIndexes): readonly string[] {
    const val = hint.rawValue.trim();
    if (!val) return [];

    if (hint.targetKind === 'work.requirement') {
      if (hint.matchMode === 'exact-id') {
        const hit = indexes.reqById.get(val);
        return hit ? [hit] : [];
      }
      if (hint.matchMode === 'exact-display-id') {
        return toSortedIds(indexes.reqByDisplayId.get(val));
      }
      if (hint.matchMode === 'title-match') {
        return toSortedIds(indexes.reqByTitle.get(val));
      }
      return [];
    }

    if (hint.targetKind === 'work.task' || hint.targetKind === 'work.defect' ||
        hint.targetKind === 'work.incident' || hint.targetKind === 'work.change') {
      const scoped = kindScopedKey(hint.targetKind, val);
      if (hint.matchMode === 'exact-id') {
        const hit = indexes.taskById.get(scoped);
        return hit ? [hit] : [];
      }
      if (hint.matchMode === 'exact-display-id') {
        return toSortedIds(indexes.taskByDisplayId.get(scoped));
      }
      if (hint.matchMode === 'title-match') {
        return toSortedIds(indexes.taskByTitle.get(scoped));
      }
      return [];
    }

    if (hint.targetKind === 'code.branch' || hint.targetKind === 'code.commit' ||
        hint.targetKind === 'code.merge-request') {
      const scoped = kindScopedKey(hint.targetKind, val);
      if (hint.matchMode === 'exact-id') {
        const hit = indexes.codeById.get(scoped);
        return hit ? [hit] : [];
      }
      if (hint.matchMode === 'branch-name') {
        return toSortedIds(indexes.codeByBranch.get(scoped));
      }
      if (hint.matchMode === 'commit-sha') {
        return toSortedIds(indexes.codeBySha.get(scoped));
      }
      return [];
    }

    if (hint.targetKind === 'delivery.build' || hint.targetKind === 'delivery.deployment') {
      if (hint.matchMode === 'exact-id') {
        const hit = indexes.deliveryById.get(kindScopedKey(hint.targetKind, val));
        return hit ? [hit] : [];
      }
      return [];
    }

    if (hint.targetKind === 'work.document') {
      if (hint.matchMode === 'exact-id' || hint.matchMode === 'exact-display-id') {
        const hit = indexes.docById.get(val);
        return hit ? [hit] : [];
      }
      if (hint.matchMode === 'title-match') {
        return toSortedIds(indexes.docByTitle.get(val));
      }
      return [];
    }

    if (hint.targetKind === 'work.discussion') {
      if (hint.matchMode === 'exact-id' || hint.matchMode === 'exact-display-id') {
        const hit = indexes.discById.get(val);
        return hit ? [hit] : [];
      }
      if (hint.matchMode === 'title-match') {
        return toSortedIds(indexes.discByTitle.get(val));
      }
      return [];
    }

    return [];
  }

  function extractDocumentAndDiscussionCrossHints(
    record: DocumentCandidate | DiscussionCandidate,
    indexes: InvertedIndexes
  ): readonly LinkHint[] {
    const fromId = record.entityId || record.id;
    if (!fromId) return [];
    const fromKind = record.kind;
    const sourceInstanceId = record.source?.sourceInstanceId ?? record.sourceInstanceId;
    const evidenceRef = record.evidenceRefs?.[0] ?? record.url;
    const hints: LinkHint[] = [];
    const seen = new Set<string>();

    const emit = (
      targetKind: NormalizedEntityKind,
      matchMode: LinkHint['matchMode'],
      rawValue: string,
      ruleId: string
    ) => {
      const trimmed = rawValue.trim();
      if (!trimmed) return;
      const key = `${targetKind}|${matchMode}|${trimmed}|${ruleId}`;
      if (seen.has(key)) return;
      seen.add(key);
      hints.push(Object.freeze({
        hintId: `${ruleId}:${fromKind}:${fromId}:${targetKind}:${trimmed}`,
        fromKind,
        fromId,
        sourceInstanceId,
        relationType: 'related_to',
        targetKind,
        matchMode,
        rawValue: trimmed,
        ruleId,
        ...(evidenceRef ? { evidenceRef } : {})
      }));
    };

    const resolveTokenHints = (token: string, ruleId: string, emitUnresolvedToReq: boolean) => {
      const trimmed = token.trim();
      if (!trimmed) return;
      let matchedKnown = false;
      if (indexes.reqById.has(trimmed)) {
        emit('work.requirement', 'exact-id', trimmed, ruleId);
        matchedKnown = true;
      } else if (indexes.reqByDisplayId.has(trimmed)) {
        emit('work.requirement', 'exact-display-id', trimmed, ruleId);
        matchedKnown = true;
      }

      const taskKindById = indexes.taskAnyIdToKind.get(trimmed);
      if (taskKindById) {
        emit(taskKindById, 'exact-id', trimmed, ruleId);
        matchedKnown = true;
      } else {
        const taskKinds = indexes.taskAnyDisplayIdToKinds.get(trimmed);
        if (taskKinds) {
          for (const tk of taskKinds) {
            emit(tk, 'exact-display-id', trimmed, ruleId);
            matchedKnown = true;
          }
        }
      }

      if (indexes.docById.has(trimmed) && !(fromKind === 'work.document' && fromId === trimmed)) {
        emit('work.document', 'exact-id', trimmed, ruleId);
        matchedKnown = true;
      }

      if (!matchedKnown && emitUnresolvedToReq) {
        emit('work.requirement', 'exact-display-id', trimmed, ruleId);
      }
    };

    for (const linkedId of record.linkedEntityIds ?? []) {
      resolveTokenHints(linkedId, 'intrinsic.linked-entity-id', true);
    }

    const combinedText = [
      record.title,
      record.kind === 'work.document' ? record.summary : record.body
    ]
      .filter((s): s is string => typeof s === 'string' && s.length > 0)
      .join(' ')
      .slice(0, MAX_REGEX_INPUT_LENGTH);

    if (combinedText.length > 0) {
      const keyTokenRe = /\b([A-Za-z][A-Za-z0-9]{1,15}-\d+(?:-\d+)?)\b/g;
      let match: RegExpExecArray | null;
      while ((match = keyTokenRe.exec(combinedText)) !== null) {
        resolveTokenHints(match[1], 'intrinsic.token-ref', false);
      }
    }

    if (hints.length === 0) {
      const trimmedTitle = record.title.trim();
      if (trimmedTitle.length >= 4 && indexes.reqByTitle.has(trimmedTitle)) {
        emit('work.requirement', 'title-match', trimmedTitle, 'intrinsic.title-ref');
      }
    }

    return hints;
  }

  function recompute(): CorrelationSnapshot {
    if (cachedSnapshot !== undefined && cachedVersion === mutationVersion) {
      return cachedSnapshot;
    }

    const collectedHints = new Map<string, LinkHint>(explicitHints);
    const records = allRecords();
    const indexes = buildIndexes();

    for (const record of records) {
      if (record.kind === 'work.document' || record.kind === 'work.discussion') {
        for (const hint of extractDocumentAndDiscussionCrossHints(record, indexes)) {
          collectedHints.set(hint.hintId, hint);
        }
      }
      for (const compiledRule of compiledRules) {
        for (const hint of extractByRule(record, compiledRule)) {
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
      const matched = matchTargets(hint, indexes);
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
    let truncated = false;
    let steps = 0;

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
      if (chains.length >= maxChains || steps >= maxSteps) {
        truncated = true;
        return;
      }
      const outgoing = adjacency.get(entityKey(currentKind, currentId)) ?? [];
      const degreeLimit = Math.min(outgoing.length, maxOutDegree);
      if (outgoing.length > maxOutDegree) {
        truncated = true;
      }
      for (let i = 0; i < degreeLimit; i += 1) {
        if (chains.length >= maxChains || steps >= maxSteps) {
          truncated = true;
          return;
        }
        steps += 1;
        const edge = outgoing[i];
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
            if (chains.length >= maxChains) {
              truncated = true;
              return;
            }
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
      if (chains.length >= maxChains || steps >= maxSteps) {
        truncated = true;
        break;
      }
      const first = outgoing[0];
      const visited = new Set<string>([startKey]);
      walk(first.fromKind, first.fromId, first.fromKind, first.fromId, visited, [], []);
    }

    const allTasks = [...tasks.values()];
    const standaloneTasks = allTasks.filter(t => !taskLinkedToRequirement.has(t.id));

    const snapshot: CorrelationSnapshot = Object.freeze({
      requirements: Object.freeze([...requirements.values()]),
      tasks: Object.freeze(allTasks),
      standaloneTasks: Object.freeze(standaloneTasks),
      codeActivities: Object.freeze([...codeActivities.values()]),
      deliveryRecords: Object.freeze([...deliveryRecords.values()]),
      documents: Object.freeze([...documents.values()]),
      discussions: Object.freeze([...discussions.values()]),
      relations: Object.freeze(relations),
      unresolvedHints: Object.freeze(unresolvedHints),
      chains: Object.freeze(chains),
      truncated
    });
    cachedSnapshot = snapshot;
    cachedVersion = mutationVersion;
    return snapshot;
  }

  function exportExplicitHints(): readonly LinkHint[] {
    return Object.freeze([...explicitHints.values()]);
  }

  function getEntity(kind: NormalizedEntityKind, id: string): NormalizedCandidate | undefined {
    if (kind === 'work.requirement') return requirements.get(id);
    if (kind === 'work.task' || kind === 'work.defect' || kind === 'work.incident' || kind === 'work.change') {
      return tasks.get(id);
    }
    if (kind === 'code.branch' || kind === 'code.commit' || kind === 'code.merge-request') {
      return codeActivities.get(id);
    }
    if (kind === 'delivery.build' || kind === 'delivery.deployment') {
      return deliveryRecords.get(id);
    }
    if (kind === 'work.document') {
      return documents.get(id);
    }
    if (kind === 'work.discussion') {
      return discussions.get(id);
    }
    return undefined;
  }

  function pruneBySource(
    sourceInstanceId: string,
    entityKinds: ReadonlySet<NormalizedEntityKind>,
    retainIds: ReadonlySet<string>
  ): readonly string[] {
    const prunedIds: string[] = [];
    let mutated = false;

    const sweepMap = <T extends Readonly<{ kind: NormalizedEntityKind; id: string; source: Readonly<{ sourceInstanceId: string }> }>>(
      map: Map<string, T>
    ) => {
      for (const [id, entity] of map.entries()) {
        if (
          entity.source.sourceInstanceId === sourceInstanceId &&
          entityKinds.has(entity.kind) &&
          !retainIds.has(id)
        ) {
          map.delete(id);
          prunedIds.push(id);
          mutated = true;
        }
      }
    };

    const sweepDocDiscMap = <T extends DocumentCandidate | DiscussionCandidate>(map: Map<string, T>) => {
      for (const [id, entity] of map.entries()) {
        const entitySource = entity.source?.sourceInstanceId ?? entity.sourceInstanceId;
        if (entitySource === sourceInstanceId && entityKinds.has(entity.kind) && !retainIds.has(id)) {
          map.delete(id);
          prunedIds.push(id);
          mutated = true;
        }
      }
    };

    sweepMap(requirements);
    sweepMap(tasks);
    sweepMap(codeActivities);
    sweepMap(deliveryRecords);
    sweepDocDiscMap(documents);
    sweepDocDiscMap(discussions);

    if (prunedIds.length > 0) {
      const prunedSet = new Set(prunedIds);
      for (const [hintId, hint] of explicitHints.entries()) {
        if (
          hint.sourceInstanceId === sourceInstanceId &&
          entityKinds.has(hint.fromKind) &&
          prunedSet.has(hint.fromId)
        ) {
          explicitHints.delete(hintId);
          mutated = true;
        }
      }
    }

    if (mutated) {
      mutationVersion += 1;
    }
    return Object.freeze(prunedIds);
  }

  return Object.freeze({
    ingest,
    recompute,
    exportExplicitHints,
    getEntity,
    pruneBySource,
    clear() {
      requirements.clear();
      tasks.clear();
      codeActivities.clear();
      deliveryRecords.clear();
      documents.clear();
      discussions.clear();
      explicitHints.clear();
      mutationVersion += 1;
      cachedSnapshot = undefined;
      cachedVersion = -1;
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
