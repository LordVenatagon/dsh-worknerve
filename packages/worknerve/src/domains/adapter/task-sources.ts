import type { NextGenWorkspaceObservation, NextGenWorkspaceSnapshot,
  TaskRead, TaskReaders, TaskReadRequest, TaskSourceStatus } from '@worknerve/contracts/nextgen';
import { pinReadScope } from './read-unit-key.ts';
import { validateAndMapNextGenObservation } from './nextgen.ts';

const requirementId = 'R-101';
const resourceScope = 'release';
const units = [['harbour', '星港'], ['meadow', '青禾']] as const;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const token = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length && keys.every(key => Object.hasOwn(v, key));

// The adapter obtains each unit from a separate, approved port. The source
// can report an assignment in the selected release, never a read scope,
// tenant, canonical id, display source, permission or a cross-source link.
export function pinTaskReaders(ports: TaskReaders) {
  return units.map(([name, source]) => {
    const sourceInstanceId = 'synthetic-' + name;
    const port = ports[name];
    const samplePage = typeof port === 'function' ? port : undefined;
    const read = typeof port === 'function' ? undefined : port?.read?.bind(port);
    const scope = pinReadScope({ subject: 'A', accountBinding: sourceInstanceId + '-reader',
      unit: { packageId: 'local-release-tasks', packageVersion: '1', instanceId: name, sourceInstanceId,
        stream: 'release-tasks', capability: 'tasks.read', scope: requirementId, cursorContractVersion: '1' }
    }, [resourceScope]);
    if (!scope || (!samplePage && !read)) throw Error('Missing task source');
    const unit = scope.unit;
    async function collect(request: Omit<TaskReadRequest, 'unavailable'>, sample: number, digest: (text: string) => Promise<string>)
      : Promise<TaskRead | 'unavailable' | undefined> {
      let raw: unknown;
      const outage = Symbol();
      try { raw = await (read ? read({ ...request, unavailable() { throw outage; } }) : samplePage!(sample)); }
      catch (error) {
        if (error === outage && !request.signal.aborted) return 'unavailable';
        throw error;
      }
      if (request.signal.aborted) return;
      const page = structuredClone(raw);
      if (!object(page) || !exact(page, ['revision', 'items']) || typeof page.revision !== 'number' ||
          !Number.isSafeInteger(page.revision) || page.revision < 1 ||
          !Array.isArray(page.items) || page.items.length > 64) return;
      const slots = new Set<string>();
      const items: TaskRead['items'][number][] = [];
      for (const item of page.items) {
        if (!object(item) || !exact(item, ['externalId', 'incarnation', 'number', 'relation', 'phase', 'withdrawn', 'title', 'state'])) return;
        const { externalId, incarnation, number, relation, phase, withdrawn, title, state } = item;
        if (!token(externalId) || !token(incarnation) || !token(number) || !token(relation) ||
            !token(phase) || typeof withdrawn !== 'boolean' ||
            typeof title !== 'string' || !title.trim() || title.length > 160 ||
            (state !== 'ready' && state !== 'active' && state !== 'done')) return;
        // C08 source identity deliberately excludes the read cursor,
        // revision, mutable display number, label, phase and assignment.
        const objectKey = [sourceInstanceId, 'task', resourceScope, externalId];
        const slot = JSON.stringify(objectKey);
        if (slots.has(slot)) return;
        slots.add(slot);
        const sourceKey = JSON.stringify([...objectKey, incarnation]);
        const id = 'wnx-' + await digest(sourceKey);
        items.push({ id, sourceKey, slot, relation, phase, withdrawn, reference: { source, number }, title, state });
      }
      return { unit, revision: page.revision, items };
    }
    return { name, source, unit, collect, sampled: !!samplePage };
  });
}

// v8/v9 already persisted the complete immutable view. Only this pinned
// adapter can set a reference. Strip its projection to recover the exact
// requirement stream, including on upgrade, without reading it again.
export function taskBase(snapshot: NextGenWorkspaceSnapshot) {
  const requirements = snapshot.requirements.map(r => r.id !== requirementId ? r : { ...r,
    phases: r.phases.map(p => ({ ...p, tasks: p.tasks.filter(t => !t.reference) })) });
  const mapped = validateAndMapNextGenObservation({ ...snapshot, requirements, schema: 'worknerve.nextgen.source.v1' });
  if (mapped.status === 'ok') return mapped.observation;
}

export type TaskCheckpoint = Readonly<{ read: TaskRead; version: number }>;
type UnitResult = {
  source: string; checkpoint?: TaskCheckpoint; prior?: TaskSourceStatus;
  // Omitted means this unit was not requested. An empty page is a real read.
  result?: TaskRead | 'unavailable';
};

export function composeTasks(base: NextGenWorkspaceObservation, results: readonly UnitResult[], version: number) {
  const release = base.requirements.find(r => r.id === requirementId);
  if (!release || base.requirements.some(r => r.phases.some(p => p.tasks.some(t => t.id.startsWith('wnx-'))))) return;
  const reads: TaskRead[] = [];
  const taskSources: TaskSourceStatus[] = [];
  const references = new Map<string, NonNullable<TaskRead['items'][number]['reference']>>();
  for (const { source, checkpoint, prior, result } of results) {
    if (prior && (prior.revision !== checkpoint?.read.revision || prior.receivedIn !== checkpoint?.version)) return;
    const read = result && result !== 'unavailable' ? result : checkpoint?.read;
    const state = result === 'unavailable' || (!result && prior?.state === 'unavailable') || !read ? 'unavailable' : 'current';
    // A transition has its own receipt, even if reconnecting at the same
    // checkpoint. A repeated check in the same state is a pure replay.
    const changedIn = prior && prior.state === state && prior.revision === read?.revision ? prior.changedIn : version;
    if (!read) {
      taskSources.push({ source, state, changedIn, coverage: 'unknown' });
      continue;
    }
    const { items, revision } = read;
    if (items.some(t => !release.phases.some(p => p.id === t.phase))) return;
    const receivedIn = checkpoint?.read.revision === revision ? checkpoint.version : version;
    const coverage = !items.length ? 'missing' : items.every(t => t.withdrawn) ? 'withdrawn' : 'observed';
    taskSources.push({ source, state, changedIn, revision, receivedIn, coverage });
    reads.push(read);
    for (const t of items) if (!t.withdrawn)
      references.set(t.id, { ...t.reference, revision, ...(state === 'unavailable' && { stale: true, lastState: t.state }) });
  }
  const active = reads.flatMap(r => r.items).filter(t => !t.withdrawn);
  const phases = release.phases.map(p => ({ ...p, tasks: [...p.tasks, ...active.filter(t => t.phase === p.id)
    .map(t => ({ id: t.id, phaseId: p.id, requirementId, title: t.title, state: references.get(t.id)?.stale ? 'unknown' as const : t.state,
      ownerIds: [], dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: [] }))] }));
  const requirements = base.requirements.map(r => r === release ? { ...r, phases } : r);
  const mapped = validateAndMapNextGenObservation({ ...base, requirements, schema: 'worknerve.nextgen.source.v1' }, references);
  if (mapped.status === 'ok') return { observation: { ...mapped.observation, taskSources }, reads };
}
