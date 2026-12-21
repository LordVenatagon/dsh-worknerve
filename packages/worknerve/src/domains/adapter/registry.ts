import type { SourceUnitIdentity } from '@worknerve/contracts/sources';
import { resolveReadUnitKey } from './read-unit-key.ts';

/**
 * Internal source-strategy seam for the first delivery.
 *
 * A strategy selects an already approved transport and mapper. It does not
 * contain a URL, command, credential or arbitrary executable code. The
 * existing GitHub and iCalendar readers remain the owners of those details.
 * This seam only makes the choice explicit before a source is bound to a
 * read unit and handed to the existing trusted commit path.
 */
export type AdapterSourceKind = 'github' | 'icalendar';
export type AdapterStrategy = 'github-cli' | 'ical-library';
export type AdapterCapability = 'github.read' | 'calendar.read';

export type AdapterDefinition = Readonly<{
  packageId: string;
  packageVersion: string;
  sourceKind: AdapterSourceKind;
  strategy: AdapterStrategy;
  capabilities: readonly AdapterCapability[];
  operations: readonly string[];
  mapperVersion: string;
  readOnly: true;
}>;

export type ApprovedReadRequest = Readonly<{
  unit: SourceUnitIdentity;
  operationKey: string;
  signal: AbortSignal;
}>;

export type ApprovedReadPort = (request: ApprovedReadRequest) => Promise<unknown>;
export type AdapterMapper<T> = (raw: unknown, request: ApprovedReadRequest) => T | undefined;

export type RegisteredAdapter<T> = Readonly<{
  definition: AdapterDefinition;
  read: ApprovedReadPort;
  map: AdapterMapper<T>;
}>;

export type AdapterResolveResult<T> =
  | Readonly<{ status: 'ok'; adapter: RegisteredAdapter<T> }>
  | Readonly<{ status: 'unsupported'; reason: 'source' | 'capability' | 'strategy' }>;

export type AdapterReadResult<T> =
  | Readonly<{ status: 'ok'; unit: SourceUnitIdentity; strategy: AdapterStrategy; value: T }>
  | Readonly<{ status: 'unavailable' | 'cancelled' | 'invalid' | 'unsupported' }>;

type Binding = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  scope: string;
  capability: AdapterCapability;
  stream: string;
  cursorContractVersion: string;
}>;

const id = /^[A-Za-z0-9_.-]{1,96}$/;
const operationKey = /^[A-Za-z0-9_.-]{1,96}$/;
const strategies: Readonly<Record<AdapterSourceKind, AdapterStrategy>> = {
  github: 'github-cli',
  icalendar: 'ical-library'
};
const capabilities: Readonly<Record<AdapterSourceKind, readonly AdapterCapability[]>> = {
  github: ['github.read'],
  icalendar: ['calendar.read']
};
const operations: Readonly<Record<AdapterSourceKind, readonly string[]>> = {
  github: ['repository.read', 'project.read', 'history.read', 'checks.read'],
  icalendar: ['calendar.read', 'calendar.subscribe']
};

function validDefinition(definition: AdapterDefinition): boolean {
  return id.test(definition.packageId) && id.test(definition.packageVersion) &&
    id.test(definition.mapperVersion) && definition.readOnly === true &&
    strategies[definition.sourceKind] === definition.strategy &&
    Array.isArray(definition.capabilities) && definition.capabilities.length > 0 &&
    definition.capabilities.every(capability => capabilities[definition.sourceKind].includes(capability)) &&
    new Set(definition.capabilities).size === definition.capabilities.length &&
    Array.isArray(definition.operations) && definition.operations.length > 0 &&
    definition.operations.every(operation => typeof operation === 'string' &&
      id.test(operation) && operations[definition.sourceKind].includes(operation)) &&
    new Set(definition.operations).size === definition.operations.length;
}

function validBinding(binding: Binding): boolean {
  return [binding.instanceId, binding.sourceInstanceId, binding.scope, binding.stream,
    binding.cursorContractVersion].every(value => typeof value === 'string' && id.test(value)) &&
    (binding.capability === 'github.read' || binding.capability === 'calendar.read');
}

function key(definition: AdapterDefinition): string {
  return JSON.stringify([definition.packageId, definition.packageVersion, definition.sourceKind,
    definition.strategy, definition.mapperVersion]);
}

/**
 * Build a closed registry from approved definitions only. Unknown platforms
 * have no fallback strategy and therefore resolve to `unsupported`.
 */
export function createAdapterRegistry<T>(entries: readonly RegisteredAdapter<T>[]) {
  const byKey = new Map<string, RegisteredAdapter<T>>();
  const aliases = new WeakMap<object, RegisteredAdapter<T>>();
  for (const entry of entries) {
    if (!entry || !validDefinition(entry.definition) || typeof entry.read !== 'function' ||
        typeof entry.map !== 'function') throw new Error('Invalid adapter definition');
    const canonical: RegisteredAdapter<T> = Object.freeze({
      definition: Object.freeze({
        ...entry.definition,
        capabilities: Object.freeze([...entry.definition.capabilities]),
        operations: Object.freeze([...entry.definition.operations])
      }),
      read: entry.read,
      map: entry.map
    });
    const entryKey = key(canonical.definition);
    if (byKey.has(entryKey)) throw new Error('Duplicate adapter definition');
    byKey.set(entryKey, canonical);
    aliases.set(entry, canonical);
  }

  function resolve(sourceKind: AdapterSourceKind | string, capability: AdapterCapability | string,
    strategy?: AdapterStrategy | string): AdapterResolveResult<T> {
    if (sourceKind !== 'github' && sourceKind !== 'icalendar') return { status: 'unsupported', reason: 'source' };
    if (!capabilities[sourceKind].includes(capability as AdapterCapability)) {
      return { status: 'unsupported', reason: 'capability' };
    }
    if (strategy !== undefined && strategies[sourceKind] !== strategy) {
      return { status: 'unsupported', reason: 'strategy' };
    }
    const entry = [...byKey.values()].find(item => item.definition.sourceKind === sourceKind &&
      item.definition.capabilities.includes(capability as AdapterCapability) &&
      (strategy === undefined || item.definition.strategy === strategy));
    return entry ? { status: 'ok', adapter: entry } : { status: 'unsupported', reason: 'source' };
  }

  function bind(entry: RegisteredAdapter<T>, binding: Binding): SourceUnitIdentity {
    const canonical = aliases.get(entry) ?? (byKey.get(key(entry.definition)) === entry ? entry : undefined);
    if (!canonical || !validBinding(binding) || !canonical.definition.capabilities.includes(binding.capability)) {
      throw new Error('Invalid adapter binding');
    }
    const identity: SourceUnitIdentity = {
      packageId: canonical.definition.packageId,
      packageVersion: canonical.definition.packageVersion,
      instanceId: binding.instanceId,
      sourceInstanceId: binding.sourceInstanceId,
      stream: binding.stream,
      capability: binding.capability,
      scope: binding.scope,
      cursorContractVersion: binding.cursorContractVersion
    };
    if (resolveReadUnitKey(identity).status !== 'ok') throw new Error('Invalid adapter unit');
    return Object.freeze(identity);
  }

  async function read(entry: RegisteredAdapter<T>, binding: Binding, operation: string,
    signal: AbortSignal): Promise<AdapterReadResult<T>> {
    if (!operationKey.test(operation)) return { status: 'invalid' };
    const canonical = aliases.get(entry) ?? (byKey.get(key(entry.definition)) === entry ? entry : undefined);
    if (!canonical || !canonical.definition.operations.includes(operation)) return { status: 'unsupported' };
    const unit = bind(canonical, binding);
    const request: ApprovedReadRequest = { unit, operationKey: operation, signal };
    if (signal.aborted) return { status: 'cancelled' };
    try {
      const raw = await canonical.read(request);
      if (signal.aborted) return { status: 'cancelled' };
      const value = canonical.map(raw, request);
      return value === undefined ? { status: 'invalid' } :
        { status: 'ok', unit, strategy: canonical.definition.strategy, value };
    } catch {
      return signal.aborted ? { status: 'cancelled' } : { status: 'unavailable' };
    }
  }

  return Object.freeze({ resolve, bind, read,
    definitions: Object.freeze([...byKey.values()].map(entry => entry.definition)) });
}

export const approvedAdapterStrategies = Object.freeze(strategies);
