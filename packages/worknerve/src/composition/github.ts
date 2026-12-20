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
  let deadline = 0;
  let generation = 0;
  function visible() {
    return !closed() && deadline > Date.now() && port.available() &&
      store.getGrant(store.principal)?.generation === generation && !!store.getGrant(store.principal)?.active;
  }
  function cancel() {
    deadline = 0;
    clearTimeout(expiry);
    flight?.abort();
    flight = undefined;
  }
  function revoke() {
    cancel();
    return store.revoke(store.principal);
  }
  async function run(action:string) {
    if (closed()) return 'unavailable';
    if (action === 'revoke') return revoke().status === 'ok' ? 'revoked' : 'unavailable';
    if (action === 'status') return visible() ? 'current' : 'locked';
    if (action !== 'authorize' && (action !== 'refresh' || !visible())) return 'locked';
    if (flight) return 'busy';
    const current = flight = new AbortController();
    const signal = AbortSignal.any([current.signal,AbortSignal.timeout(160000)]);
    const live = () => !closed() && flight === current && !signal.aborted && port.available();
    try {
      const artifact = await policy.artifact();
      if (!live()) throw Error();
      let state = control.read();
      if (!state.version) {
        const command = { operation:'install', id:globalThis.crypto.randomUUID() };
        state = control.change({ ...command, revision:state.revision, stage:artifact });
        state = control.change({ ...command, revision:state.revision, artifact, finish:'activated' });
      }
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
        const observedAt = new Date().toISOString();
        const mapped = mapGithub(raw,base.epoch,observedAt,store.readCurrentSnapshot());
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
            observation, expectedEpoch:base.epoch, generation:state.generation, arrivals:nextGenArrivals,
            committedAt:observedAt, sourceRevision:observation.sourceRevision,
            command:'github-read:' + hash, digest:'github-observation:' + hash
          });
          if (result.status !== 'ok' || !live()) throw Error();
        }
        base = store.meta();
        // A persisted pointer never opens a view without a successful fresh
        // check in this process. No deadline or grant is revived from disk.
        generation = state.generation;
        deadline = Date.now() + 600000;
        clearTimeout(expiry);
        expiry = setTimeout(() => { if (!closed()) revoke(); },600000);
        expiry.unref();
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
  return { run, visible, revoke, cancel, linkedSessions:() => visible() ? control.sessions(port.namespace) : [] };
}
