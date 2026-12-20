import type { NextGenSourceSnapshot, TaskRead, TaskReaders } from '@worknerve/contracts/nextgen';
import { pinReadScope } from './read-unit-key.ts';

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
  const readers = units.map(([name, source]) => {
    const sourceInstanceId = 'synthetic-' + name;
    const read = ports[name];
    const scope = pinReadScope({ subject: 'A', accountBinding: sourceInstanceId + '-reader',
      unit: { packageId: 'local-release-tasks', packageVersion: '1', instanceId: name, sourceInstanceId,
        stream: 'release-tasks', capability: 'tasks.read', scope: requirementId, cursorContractVersion: '1' }
    }, [resourceScope]);
    if (!scope || typeof read !== 'function') throw Error('Missing task source');
    return { read, source, sourceInstanceId, unit: scope.unit };
  });
  return async (base: NextGenSourceSnapshot, digest: (text: string) => Promise<string>) => {
    const release = base.requirements.find(r => r.id === requirementId);
    if (!release || base.requirements.some(r => r.phases.some(p => p.tasks.some(t => t.id.startsWith('wnx-'))))) return;
    const reads: TaskRead[] = [];
    for (const { read, source, sourceInstanceId, unit } of readers) {
      // The composite sample selects a read, not its revision. The two
      // instances have independent checkpoints, even for simultaneous reads.
      const page = structuredClone(read(base.sourceRevision));
      if (!object(page) || !exact(page, ['revision', 'items']) || typeof page.revision !== 'number' ||
          !Number.isSafeInteger(page.revision) || page.revision < 1 ||
          !Array.isArray(page.items) || page.items.length > 64) return;
      const slots = new Set<string>();
      const items: TaskRead['items'][number][] = [];
      for (const item of page.items) {
        if (!object(item) || !exact(item, ['externalId', 'incarnation', 'number', 'relation', 'phase', 'withdrawn', 'title', 'state'])) return;
        const { externalId, incarnation, number, relation, phase, withdrawn, title, state } = item;
        if (!token(externalId) || !token(incarnation) || !token(number) || !token(relation) ||
            typeof phase !== 'string' || !release.phases.some(p => p.id === phase) || typeof withdrawn !== 'boolean' ||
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
      reads.push({ unit, revision: page.revision, items });
    }
    const active = reads.flatMap(r => r.items).filter(t => !t.withdrawn);
    const references = new Map(active.map(t => [t.id, t.reference]));
    const phases = release.phases.map(p => ({ ...p, tasks: [...p.tasks, ...active.filter(t => t.phase === p.id)
      .map(t => ({ id: t.id, phaseId: p.id, requirementId, title: t.title, state: t.state,
        ownerIds: [], dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: [] }))] }));
    const snapshot = { ...base, requirements: base.requirements.map(r => r === release ? { ...r, phases } : r) };
    return { snapshot, references, reads };
  };
}
