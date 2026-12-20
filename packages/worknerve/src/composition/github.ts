import type { NextGenWorkspaceObservation } from '@worknerve/contracts/nextgen';
import { githubScope, mapGithub } from '../domains/adapter/github.ts';
import { canonicalJsonText } from '../domains/adapter/nextgen.ts';
import type { InstalledProfile } from '../infrastructure/adapter-installation.ts';
import type { NextGenStore } from '../infrastructure/nextgen-store.ts';
import { nextGenArrivals } from '../domains/perception/nextgen.ts';
import { sha256Hex } from './digest.ts';

export interface GithubReader {
  namespace: string;
  available(): boolean;
  read(signal: AbortSignal, tracked: readonly string[], baseline: (value: unknown) => Promise<void>): Promise<unknown>;
}

// The personal partition is tied to this isolated profile and the one allowed
// GitHub viewer. The broker verifies that identity in every GraphQL operation.
export function githubPolicy(port: GithubReader) {
  if (!/^[a-f0-9]{64}$/.test(port.namespace) || !port.available()) throw Error('Missing local identity');
  const subject = 'github-LordVenatagon';
  const instanceId = 'github-' + port.namespace;
  const material = JSON.stringify({ scope:githubScope, subject, instanceId });
  let digest: string | undefined;
  const identity = {
    subject, instanceId, accountBinding:subject, partition:material, calendar:false,
    permitsCalendar:() => false, live:() => port.available(),
    trusted:(p:InstalledProfile) => p.version === 1 && p.material === material && !!digest && p.digest === digest
  };
  async function artifact() {
    digest ??= 'sha256:' + await sha256Hex(material);
    return { version:1, digest, material };
  }
  return { identity, artifact, port };
}

export function githubController(store:NextGenStore, policy:ReturnType<typeof githubPolicy>, closed:()=>boolean) {
  const control = store.personalControl!;
  const { port } = policy;
  let flight:AbortController|undefined;
  let expiry:ReturnType<typeof setTimeout>|undefined;
  const lifetime = 600000;
  let checkedAt = 0;
  let seenAt = 0;
  let monotonicExpiry = 0;
  let prior: string | undefined;
  let generation = 0;
  let opened = false;

  // Never depend on a timer callback for correctness. Bound the lifetime
  // both by wall time across restarts and by elapsed time within a process.
  const validInstant = (n: number) => Number.isSafeInteger(n) && n > 0 &&
    Number.isFinite(new Date(n + lifetime).getTime());
  function clock() {
    const now = Date.now();
    if (!validInstant(now) || now < seenAt) return false;
    seenAt = now;
    return !checkedAt || (now < checkedAt + lifetime && performance.now() < monotonicExpiry);
  }
  function arm() {
    clearTimeout(expiry);
    const remaining = checkedAt + lifetime - seenAt;
    monotonicExpiry = performance.now() + remaining;
    expiry = setTimeout(() => { if (!closed()) revoke(); },remaining);
    expiry.unref();
  }
  function visible() {
    if (closed()) return false;
    if (checkedAt && !clock()) revoke();
    if (!opened || !port.available()) return false;
    const grant = store.getGrant(store.principal);
    return !!grant?.active && grant.generation === generation;
  }
  function cancel() {
    opened = false;
    checkedAt = 0;
    prior = undefined;
    clearTimeout(expiry);
    flight?.abort();
    flight = undefined;
  }
  function revoke() {
    cancel();
    return store.revoke(store.principal);
  }
  function restore() {
    const state = control.read();
    if (!state.authorized) return;
    // A pre-receipt database or invalid receipt cannot restore the old
    // epoch. A valid receipt only preserves continuity, never visibility.
    try {
      const m = store.meta();
      prior = store.repositoryVerification();
      const saved = JSON.parse(prior ?? 'null');
      if (!state.enabled || !saved || saved.epoch !== m.epoch || saved.generation !== state.generation ||
          saved.version !== m.version || saved.digest !== m.digest || !m.version ||
          !validInstant(saved.checkedAt) || !validInstant(saved.seenAt) || saved.checkedAt > saved.seenAt ||
          !Number.isFinite(Date.parse(m.committedAt)) || Date.parse(m.committedAt) > saved.checkedAt)
        throw Error();
      const now = Date.now();
      if (!validInstant(now) || now < saved.seenAt || now >= saved.checkedAt + lifetime) throw Error();
      checkedAt = saved.checkedAt;
      generation = saved.generation;
      seenAt = now;
      arm();
    } catch { revoke(); }
  }
  restore();

  function shutdown() {
    if (checkedAt && (!clock() || !prior || !store.recordRepositoryClock(prior,seenAt) || !clock())) {
      revoke();
      return;
    }
    cancel();
  }

  async function run(action:string) {
    if (closed()) return 'unavailable';
    if (action === 'revoke') return revoke().status === 'ok' ? 'revoked' : 'unavailable';
    if (checkedAt && !clock()) revoke();
    if (action === 'status') return visible() ? 'current' : 'locked';
    if (action !== 'authorize' && (action !== 'refresh' || !visible())) return 'locked';
    if (flight) return 'busy';
    if (!clock()) return 'unavailable';
    const current = flight = new AbortController();
    const timeout = 160000;
    const expires = seenAt + timeout;
    const elapsed = performance.now() + timeout;
    const signal = AbortSignal.any([current.signal,AbortSignal.timeout(timeout)]);
    const live = () => !closed() && flight === current && !signal.aborted && port.available() &&
      clock() && seenAt < expires && performance.now() < elapsed;
    try {
      const artifact = await policy.artifact();
      if (!live()) throw Error();
      let state = control.read();
      if (!state.version) {
        const command = { operation:'install', id:globalThis.crypto.randomUUID() };
        state = control.change({ ...command, revision:state.revision, stage:artifact });
        state = control.change({ ...command, revision:state.revision, artifact, finish:'activated' });
      }
      if (state.authorized && (!checkedAt || state.generation !== generation)) throw Error();
      if (!state.authorized || !state.enabled) {
        if (action !== 'authorize') throw Error();
        state = control.change({ operation:'authorize', revision:state.revision,
          id:globalThis.crypto.randomUUID(), authorized:true, enabled:true });
      }
      let base = store.meta();
      function authorized() {
        if (!live()) return false;
        const grant = store.getGrant(store.principal);
        return grant?.active && grant.generation === state.generation && store.meta().epoch === base.epoch &&
          store.meta().version === base.version;
      }
      if (!authorized()) throw Error();
      const previous = store.readCurrentSnapshot();
      const tracked = previous?.repository?.accessEpoch === base.epoch ? previous.repository.issues.map(i=>i.id) : [];
      async function apply(raw:unknown) {
        if (!authorized()) throw Error();
        const verified = seenAt;
        const observedAt = new Date(verified).toISOString();
        const previous = store.readCurrentSnapshot();
        const predecessor = previous && checkedAt
          ? { repository: previous.repository, observedAt:new Date(checkedAt).toISOString() }
          : undefined;
        const mapped = mapGithub(raw,base.epoch,observedAt,predecessor);
        const repositoryCheck = { prior, checkedAt:verified, seenAt:verified,
          epoch:base.epoch, generation:state.generation, expectedVersion:base.version, current:live };
        if (mapped.status === 'invalid') throw Error();
        if (mapped.status === 'ok') {
          const observation:NextGenWorkspaceObservation = {
            schema:'worknerve.nextgen.observation.v1', observedAt, businessTimeZone:'UTC',
            repository:mapped.repository, sourceRevision:base.sourceRevision+1,
            requirements:[], people:[], documents:[], systems:[], events:[], evidence:[], agentActivities:[], edges:[]
          };
          const hash = await sha256Hex(canonicalJsonText(observation));
          if (!authorized()) throw Error();
          const result = store.applyObservation({
            observation, expectedEpoch:base.epoch, generation:state.generation, arrivals:nextGenArrivals, repositoryCheck,
            committedAt:observedAt, sourceRevision:observation.sourceRevision,
            command:'github-read:' + hash, digest:'github-observation:' + hash
          });
          if (result.status !== 'ok' || !live()) throw Error();
        } else if (!store.confirmRepository(repositoryCheck) || !live()) throw Error();
        base = store.meta();
        prior = store.repositoryVerification();
        if (!prior) throw Error();
        generation = state.generation;
        checkedAt = verified;
        opened = true;
        arm();
        return mapped.status === 'unchanged' ? 'unchanged' : 'updated';
      }
      const raw = await port.read(signal,tracked,async value => {
        if (!base.version) await apply(value);
      });
      return await apply(raw);
    } catch {
      if (flight !== current || closed()) return 'stopped';
      revoke();
      return 'unavailable';
    } finally {
      if (current === flight) flight = undefined;
    }
  }
  return { run, visible, revoke, shutdown, linkedSessions:() => visible() ? control.sessions(port.namespace) : [] };
}
