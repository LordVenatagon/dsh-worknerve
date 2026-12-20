import type { NextGenApplyResult, NextGenWorkspaceObservation, TaskReaders, TaskSource } from '@worknerve/contracts/nextgen';
import { canonicalJsonText } from '../domains/adapter/nextgen.ts';
import { composeTasks, pinTaskReaders, taskBase } from '../domains/adapter/task-sources.ts';
import { nextGenArrivals } from '../domains/perception/nextgen.ts';
import { continuesTestFeeds } from '../domains/perception/verification.ts';
import type { NextGenStore } from '../infrastructure/nextgen-store.ts';
import { sha256Hex } from './digest.ts';
import { boundedSourceRead, sharedSourceRead } from './source-read.ts';

export type RefreshOptions = { expectedEpoch?: number; stillCurrent?: () => boolean; signal?: AbortSignal };
const invalid = { status: 'invalid', errors: ['Unverified task source'] } as const;
const unavailable = { status: 'unavailable' } as const;

// Share only the physical read. Access and commit stay with each caller.
function singleFlight(reader: ReturnType<typeof pinTaskReaders>[number]) {
  function bind(after: number | undefined, sample: number) {
    const operation = sharedSourceRead(async lifetime => {
      // A local deadline is an observed outage. Invalid content, a rejected
      // parser and a caller's cancellation must not be classified as one.
      const output = await boundedSourceRead(lifetime, async signal => ({
        result: await reader.collect({ after, signal }, sample, sha256Hex)
      }));
      return output ? output.result : lifetime.aborted ? undefined : 'unavailable' as const;
    }, undefined);
    return { after, sample, operation };
  }
  let bound: ReturnType<typeof bind> | undefined;
  return (after: number | undefined, revision: number, signal: AbortSignal) => {
    const sample = reader.sampled ? revision : 0;
    if (!bound || bound.after !== after || bound.sample !== sample) bound = bind(after, sample);
    return bound.operation.request(signal);
  };
}

export function taskCollection(store: NextGenStore, ports: TaskReaders, closed: () => boolean) {
  const units = pinTaskReaders(ports).map(reader => ({ ...reader, read: singleFlight(reader) }));
  let life = new AbortController();
  function invalidate() {
    life.abort();
    life = new AbortController();
  }
  async function collect(base: NextGenWorkspaceObservation | undefined, name: TaskSource | undefined,
    options: RefreshOptions): Promise<NextGenApplyResult> {
    if (closed()) return unavailable;
    const grant = store.getGrant(store.principal);
    if (!grant?.active) return unavailable;
    if (name !== undefined && !units.some(u => u.name === name)) return invalid;
    const { epoch, version } = store.meta();
    const generation = grant.generation;
    if (options.expectedEpoch !== undefined && options.expectedEpoch !== epoch) return { status: 'stale-epoch' };
    const signal = AbortSignal.any([life.signal, ...(options.signal ? [options.signal] : [])]);
    const current = () => !closed() && !signal.aborted && (!options.stillCurrent || options.stillCurrent());
    if (!current()) return unavailable;
    const previous = store.readCurrentSnapshot();
    const original = previous && taskBase(previous);
    if (version && !original) return unavailable;
    if (!base) base = original;
    if (!base) return unavailable;
    if (original && base.sourceRevision < original.sourceRevision) return { status: 'stale' };
    if (original && base !== original && base.sourceRevision === original.sourceRevision &&
        canonicalJsonText(base) !== canonicalJsonText(original)) return { status: 'conflict' };
    const taskBaseDigest = await sha256Hex(canonicalJsonText(base));
    if (!current()) return unavailable;
    if (previous?.taskBaseDigest && base.sourceRevision === previous.sourceRevision &&
        taskBaseDigest !== previous.taskBaseDigest) return { status: 'conflict' };
    const { sourceRevision } = base;
    const requested = units.filter(unit => !name || unit.name === name);
    const staged = await Promise.all(requested.map(async unit => {
      const checkpoint = store.taskCheckpoint(unit.unit);
      const result = await unit.read(checkpoint?.read.revision, sourceRevision, signal);
      return { unit, result };
    })).catch(() => undefined);
    if (!current()) return unavailable;
    if (!staged || staged.some(item => !item.result)) return invalid;
    // Other independent units can finish during a read or a digest. Rebuild
    // from their committed evidence, never from the stale starting projection.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!current()) return unavailable;
      const latest = store.meta();
      const prior = latest.version === version ? previous?.taskSources : store.taskStatus(latest.version);
      const changedBase = latest.version !== version && latest.sourceRevision !== previous?.sourceRevision;
      const inputs = units.map(unit => ({
        source: unit.source, checkpoint: store.taskCheckpoint(unit.unit),
        prior: prior?.find(p => p.source === unit.source), result: staged.find(s => s.unit === unit)?.result
      }));
      const joined = composeTasks(base, inputs, latest.version + 1);
      if (!joined) return invalid;
      // An overlapping commit may already have published exactly one of
      // our reads. Its immediate predecessor must still be the status we
      // started from. Comparing just the latest value would miss an outage
      // and recovery at the same revision. No history scan is necessary.
      if (!changedBase) for (const { source, prior: status, result, checkpoint } of inputs) {
        if (!result || !status || status.changedIn <= version) continue;
        const start = previous?.taskSources?.find(s => s.source === source);
        const before = status.changedIn === version + 1 ? start
          : store.taskStatus(status.changedIn - 1)?.find(s => s.source === source);
        if (!start || before?.changedIn !== start.changedIn) return { status: 'stale' };
        const same = result === 'unavailable'
          ? status.state === 'unavailable' && status.receivedIn === start.receivedIn
          : status.state === 'current' && checkpoint && canonicalJsonText(result) === canonicalJsonText(checkpoint.read);
        if (!same) return { status: 'stale' };
      }
      const { reads } = joined;
      const observation = { ...joined.observation, taskBaseDigest };
      const hex = await sha256Hex(canonicalJsonText({ observation, reads }));
      if (!current()) return unavailable;
      if (store.meta().version !== latest.version) continue;
      // Two waiters for the same observation can recover the same receipt.
      // A different result on an obsolete dependency must never be installed.
      const digest = 'nextgen-observation:' + hex;
      if (changedBase && latest.digest !== digest) return { status: 'stale' };
      const result = store.applyObservation({
        observation, tasks: { expectedVersion: latest.version, reads }, arrivals: nextGenArrivals, continuesTestFeeds,
        command: 'nextgen-source:' + hex, digest, expectedEpoch: epoch,
        generation, committedAt: new Date().toISOString(), sourceRevision
      });
      if (!current()) return unavailable;
      return result.status === 'ok' ? { ...result, taskSources: observation.taskSources } : result;
    }
    return { status: 'stale' };
  }
  return { collect, invalidate };
}
