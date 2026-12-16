import type {
  ContextCoverage,
  ContextLimitation,
  ContextNodeState,
  TimelineEvidenceView,
  TimelineLifecycle,
  TimelineNextNodeView,
  TimelineNodeKind,
  TimelineNodeView,
  TimelineOccurrenceBasisView,
  TimelineRequirementView,
  TimelineRescheduleView,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';

// Pure DD06 Perception/Workbench projection for the requirements timeline
// (#68). It consumes only an authorized committed snapshot supplied by the
// trusted composition and never reads storage, an external clock, or a model.
// Formal phase/milestone nodes and the next node come from explicit Context
// facts; the schedule and its occurrence instants come from the committed
// requirement schedule. Nothing is derived from today's date or label text.

export type TimelineSourceChange = Readonly<{
  prior: string;
  next: string;
  occurredAt?: string;
  basis?: TimelineOccurrenceBasisView;
}>;

export type TimelineSourceNode = Readonly<{
  id: string;
  kind: string;
  label?: unknown;
  state?: unknown;
  plannedDate?: unknown;
}>;

export type TimelineSourceEdge = Readonly<{
  id: string;
  from: string;
  to: string;
  relation: string;
}>;

export type TimelineSourceEvidence = Readonly<{
  id: string;
  nodeId: string;
  label?: unknown;
  observedAt?: unknown;
  source?: unknown;
  version?: unknown;
}>;

export type TimelineSourceRecord = Readonly<{
  id: string;
  title: string;
  lifecycle: TimelineLifecycle;
  schedule: Readonly<{
    original: string;
    current: string;
    coverage?: ContextCoverage;
    changes: readonly TimelineSourceChange[];
  }>;
  nodes: readonly TimelineSourceNode[];
  edges?: readonly TimelineSourceEdge[];
  evidence: readonly TimelineSourceEvidence[];
  coverage?: ContextCoverage;
  limitations?: readonly string[];
}>;

export type RequirementTimelineInput =
  | Readonly<{
      status: 'ok';
      businessTimeZone: string;
      coverage?: ContextCoverage;
      limitations?: readonly string[];
      records: readonly TimelineSourceRecord[];
    }>
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' }>;

export interface RequirementTimelineSource {
  // Optional coarse subject authorization. When present, paged continuation
  // also fails closed for empty/completed scopes after revocation.
  authorize?(subject: string): boolean;
  read(
    subject: string,
    request: Readonly<{ requirementId?: string; lifecycle?: TimelineLifecycle }>
  ): RequirementTimelineInput;
}

const limitationOrder: readonly ContextLimitation[] = [
  'source-partial', 'source-unknown', 'invalid-source-record',
  'node-budget', 'edge-budget', 'depth-budget', 'evidence-budget'
];
const nodeKinds: readonly TimelineNodeKind[] = ['phase', 'milestone'];
const nodeStates: readonly ContextNodeState[] = ['done', 'current', 'next', 'later'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// An occurrence/observed instant must carry an explicit offset or Z. Local
// wall-clock text without an offset is not a verifiable instant and stays
// unknown rather than being interpreted in the host's time zone.
export function isZonedInstant(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return false;
  const base = new Date(Date.UTC(year, month - 1, day));
  if (base.getUTCFullYear() !== year || base.getUTCMonth() !== month - 1 || base.getUTCDate() !== day) return false;
  if (match[8] !== 'Z') {
    const offsetHour = Number(match[8].slice(1, 3));
    const offsetMinute = Number(match[8].slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return Number.isFinite(Date.parse(value));
}

export function isBusinessTimeZone(value: unknown): value is string {
  if (!isNonEmptyString(value)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

function normalizeCoverage(value: unknown, fallback: ContextCoverage): ContextCoverage {
  return value === 'complete' || value === 'partial' || value === 'unknown' ? value : fallback;
}

function hashText(text: string): string {
  let first = 0x811c9dc5 >>> 0;
  let second = 0x9e3779b9 >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return first.toString(16).padStart(8, '0') + second.toString(16).padStart(8, '0');
}

function normalizeLimitations(values: readonly string[] | undefined): ContextLimitation[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((item): item is ContextLimitation =>
    typeof item === 'string' && (limitationOrder as readonly string[]).includes(item)))];
}

function projectRecord(record: TimelineSourceRecord): TimelineRequirementView | undefined {
  if (!isRecord(record) || !isNonEmptyString(record.id) || typeof record.title !== 'string') return undefined;
  if (record.lifecycle !== 'active' && record.lifecycle !== 'completed') return undefined;
  if (!isRecord(record.schedule) || !isDate(record.schedule.original) || !isDate(record.schedule.current)) return undefined;
  const rawChanges = Array.isArray(record.schedule.changes) ? record.schedule.changes : [];
  let invalid = false;
  const changes: TimelineRescheduleView[] = [];
  for (const change of rawChanges) {
    if (!isRecord(change) || !isDate(change.prior) || !isDate(change.next)) { invalid = true; continue; }
    let occurredAt: string | undefined;
    if (change.occurredAt === undefined) {
      occurredAt = undefined;
    } else if (isZonedInstant(change.occurredAt)) {
      occurredAt = change.occurredAt;
    } else {
      // A malformed occurrence instant is omitted (unknown) and degrades
      // quality; it is never replaced with a date or the observation time.
      invalid = true;
      occurredAt = undefined;
    }
    let basis: TimelineOccurrenceBasisView | undefined;
    if (change.basis !== undefined) {
      const rawBasis = change.basis as unknown;
      if (!isRecord(rawBasis) || !isNonEmptyString(rawBasis.id) || !isNonEmptyString(rawBasis.label)) {
        invalid = true;
      } else {
        let basisInvalid = false;
        if (rawBasis.observedAt !== undefined && !isZonedInstant(rawBasis.observedAt)) basisInvalid = true;
        if (rawBasis.source !== undefined && !isNonEmptyString(rawBasis.source)) basisInvalid = true;
        if (rawBasis.version !== undefined && !(typeof rawBasis.version === 'number' &&
            Number.isSafeInteger(rawBasis.version) && rawBasis.version >= 0)) basisInvalid = true;
        if (basisInvalid) invalid = true;
        else {
          basis = Object.freeze({
            id: rawBasis.id as string,
            label: rawBasis.label as string,
            ...(rawBasis.observedAt === undefined ? {} : { observedAt: rawBasis.observedAt as string }),
            ...(rawBasis.source === undefined ? {} : { source: rawBasis.source as string }),
            ...(rawBasis.version === undefined ? {} : { version: rawBasis.version as number })
          });
        }
      }
    }
    changes.push(Object.freeze({
      prior: change.prior,
      next: change.next,
      ...(occurredAt === undefined ? {} : { occurredAt }),
      ...(basis === undefined ? {} : { basis })
    }));
  }

  const nodes: TimelineNodeView[] = [];
  const rawNodes = Array.isArray(record.nodes) ? record.nodes : [];
  for (const node of rawNodes) {
    if (!isRecord(node) || !isNonEmptyString(node.id) || typeof node.kind !== 'string') {
      invalid = true;
      continue;
    }
    // Context graphs include the structured requirement root alongside
    // lifecycle nodes. It is neither a phase/milestone nor an invalid record;
    // ignore it explicitly instead of degrading a healthy timeline (#68 F3).
    if (node.kind === 'requirement') continue;
    if (!isNonEmptyString(node.label) || !(nodeKinds as readonly string[]).includes(node.kind)) {
      invalid = true;
      continue;
    }
    const view: { id: string; kind: TimelineNodeKind; label: string; state?: ContextNodeState; plannedDate?: string } = {
      id: node.id, kind: node.kind as TimelineNodeKind, label: node.label
    };
    if (node.state !== undefined) {
      if (typeof node.state === 'string' && (nodeStates as readonly string[]).includes(node.state)) {
        view.state = node.state as ContextNodeState;
      } else {
        invalid = true;
      }
    }
    if (node.plannedDate !== undefined) {
      if (isDate(node.plannedDate)) view.plannedDate = node.plannedDate;
      else invalid = true;
    }
    nodes.push(Object.freeze(view));
  }
  nodes.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

  const evidence: TimelineEvidenceView[] = [];
  const rawEvidence = Array.isArray(record.evidence) ? record.evidence : [];
  for (const item of rawEvidence) {
    if (!isRecord(item) || !isNonEmptyString(item.id) || !isNonEmptyString(item.nodeId) ||
        !isNonEmptyString(item.label)) {
      invalid = true;
      continue;
    }
    const view: {
      id: string; nodeId: string; label: string;
      observedAt?: string; source?: string; version?: number;
    } = { id: item.id, nodeId: item.nodeId, label: item.label };
    if (item.observedAt !== undefined) {
      if (isZonedInstant(item.observedAt)) view.observedAt = item.observedAt;
      else invalid = true;
    }
    if (item.source !== undefined) {
      if (isNonEmptyString(item.source)) view.source = item.source;
      else invalid = true;
    }
    if (item.version !== undefined) {
      if (typeof item.version === 'number' && Number.isSafeInteger(item.version) && item.version >= 0) {
        view.version = item.version;
      } else invalid = true;
    }
    evidence.push(Object.freeze(view));
  }
  evidence.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

  // The next node is only the unique lifecycle node whose committed state is
  // explicitly `next`. Multiple or zero explicit candidates stay unknown.
  const explicitNext = nodes.filter(node => node.state === 'next');
  const nextNode: TimelineNextNodeView | null = explicitNext.length === 1
    ? Object.freeze({
        id: explicitNext[0].id,
        label: explicitNext[0].label,
        ...(explicitNext[0].plannedDate === undefined ? {} : { plannedDate: explicitNext[0].plannedDate })
      })
    : null;

  const scheduleCoverage = normalizeCoverage(record.schedule.coverage, 'complete');
  const rawCoverage = normalizeCoverage(record.coverage, scheduleCoverage);
  const limitations = normalizeLimitations(record.limitations);
  if (scheduleCoverage === 'partial' && !limitations.includes('source-partial')) limitations.push('source-partial');
  if (scheduleCoverage === 'unknown' && !limitations.includes('source-unknown')) limitations.push('source-unknown');
  if (invalid && !limitations.includes('invalid-source-record')) limitations.push('invalid-source-record');
  let coverage: ContextCoverage = rawCoverage;
  if (invalid && coverage === 'complete') coverage = 'partial';
  if (scheduleCoverage === 'unknown' && coverage === 'complete') coverage = 'unknown';

  return Object.freeze({
    id: record.id,
    title: record.title,
    lifecycle: record.lifecycle,
    schedule: Object.freeze({
      original: record.schedule.original,
      current: record.schedule.current,
      rescheduled: changes.length > 0,
      changes: Object.freeze(changes),
      coverage: scheduleCoverage
    }),
    nodes: Object.freeze(nodes),
    nextNode,
    evidence: Object.freeze(evidence),
    quality: Object.freeze({ coverage, limitations: Object.freeze(limitations) })
  });
}

export function projectRequirementTimeline(
  input: RequirementTimelineInput,
  request: Readonly<{ requirementId?: string; lifecycle?: TimelineLifecycle }> = {}
): WorkbenchTimelineResult {
  if (!input || input.status !== 'ok') {
    if (input && (input.status === 'cancelled' || input.status === 'unsupported')) {
      return Object.freeze({ status: input.status });
    }
    return Object.freeze({ status: 'unavailable' as const });
  }
  if (!isBusinessTimeZone(input.businessTimeZone)) return Object.freeze({ status: 'unavailable' as const });
  if (!Array.isArray(input.records)) return Object.freeze({ status: 'unavailable' as const });

  const scope: TimelineLifecycle | 'requirement' = request.requirementId !== undefined
    ? 'requirement'
    : (request.lifecycle === 'completed' ? 'completed' : 'active');
  const items: TimelineRequirementView[] = [];
  let inputInvalid = false;
  for (const record of input.records) {
    const candidate: unknown = record;
    if (!isRecord(candidate)) { inputInvalid = true; continue; }
    if (request.requirementId !== undefined) {
      if (candidate.id !== request.requirementId) continue;
    } else if (candidate.lifecycle !== scope) continue;
    const projected = projectRecord(record as TimelineSourceRecord);
    if (!projected) { inputInvalid = true; continue; }
    items.push(projected);
  }
  items.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

  let coverage = normalizeCoverage(input.coverage, 'complete');
  const limitations = normalizeLimitations(input.limitations);
  if (items.some(item => item.quality.coverage === 'partial') && coverage === 'complete') coverage = 'partial';
  if (items.some(item => item.quality.coverage === 'unknown')) coverage = 'unknown';
  if (inputInvalid) {
    if (!limitations.includes('invalid-source-record')) limitations.push('invalid-source-record');
    if (coverage === 'complete') coverage = 'partial';
  }
  if (coverage === 'partial' && !limitations.includes('source-partial')) limitations.push('source-partial');
  if (coverage === 'unknown' && !limitations.includes('source-unknown')) limitations.push('source-unknown');
  for (const item of items) {
    for (const limitation of item.quality.limitations) {
      if (!limitations.includes(limitation)) limitations.push(limitation);
    }
  }
  const frozenLimitations = Object.freeze(limitationOrder.filter(item => limitations.includes(item)));
  const versionBody = JSON.stringify([
    'timeline/v1', scope, input.businessTimeZone, coverage, frozenLimitations,
    items.map(item => [
      item.id, item.title, item.lifecycle, item.schedule.original, item.schedule.current,
      item.schedule.coverage, item.schedule.changes.map(change => [
        change.prior, change.next, change.occurredAt ?? null,
        change.basis ? [change.basis.id, change.basis.label, change.basis.observedAt ?? null,
          change.basis.source ?? null, change.basis.version ?? null] : null
      ]),
      item.nodes.map(node => [node.id, node.kind, node.label, node.state ?? null, node.plannedDate ?? null]),
      item.nextNode ? [item.nextNode.id, item.nextNode.label, item.nextNode.plannedDate ?? null] : null,
      item.evidence.map(evidence => [
        evidence.id, evidence.nodeId, evidence.label, evidence.observedAt ?? null,
        evidence.source ?? null, evidence.version ?? null
      ]),
      item.quality.coverage, item.quality.limitations
    ])
  ]);
  return Object.freeze({
    status: 'ok' as const,
    scope,
    businessTimeZone: input.businessTimeZone,
    items: Object.freeze(items),
    coverage,
    limitations: frozenLimitations,
    version: 'tl1:' + hashText(versionBody)
  });
}
