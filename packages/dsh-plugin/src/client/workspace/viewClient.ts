import { createViewStore } from '@worknerve/presentation/structure';
import type { NextGenObserveEvent } from '@worknerve/contracts/nextgen';
import { project, type Snapshot, type View, type Viewer } from './data.ts';
import { clearSceneStorage } from './scene.ts';

const base = '/__worknerve_next';
export type WorkspaceCommand = 'grant' | 'revoke' | 'next';
type Action = WorkspaceCommand | 'seen';
type Panel = 'loading' | 'legacy' | 'revoked' | 'granted' | 'error';
type State = Readonly<{ pendingAction: WorkspaceCommand | null; failure: string }> & (
  | Readonly<{ state: Panel }>
  | Readonly<{ state: 'ready'; view: View; seen: ReadonlySet<string>; refreshing: boolean }>
);
const panel = (state: Panel): State => ({ state, pendingAction: null, failure: '' });
const denied = (response: Response) => response.status === 401 || response.status === 403;
const validVersion = (n: number) => Number.isSafeInteger(n) && n > 0;
function valid(snapshot: Snapshot) {
  return snapshot?.schema === 'worknerve.nextgen.workspace.v1' && validVersion(snapshot.version)
    && validVersion(snapshot.sourceRevision) && typeof snapshot.digest === 'string' && !!snapshot.digest;
}

// One connection owns the bootstrap, stream and commands. Aborting it also
// fences callbacks already queued before close, including across re-grants.
export function createWorkspaceClient() {
  const { getSnapshot, subscribe, publish } = createViewStore<State>(panel('loading'));
  let lifetime = new AbortController();
  let command: AbortController | undefined;

  function reset(state: Panel) {
    lifetime.abort();
    command?.abort();
    command = undefined;
    lifetime = new AbortController();
    if (state === 'revoked' || state === 'legacy') clearSceneStorage();
    publish(panel(state));
  }

  function acknowledge(receipt: string) {
    const current = getSnapshot();
    if (current.state !== 'ready' || current.seen.has(receipt)) return;
    publish({ ...current, seen: new Set(current.seen).add(receipt) });
  }

  async function connect(allowLegacy = false) {
    reset('loading');
    const { signal } = lifetime;
    const fail = () => { if (!signal.aborted) reset('error'); };
    const read = (path: string) => fetch(base + path, {
      signal, cache: 'no-store', headers: { Accept: 'application/json' }
    });
    try {
      const res = await read('/workspace');
      if (signal.aborted) return;
      if (denied(res)) return reset('revoked');
      // A legacy DSH host may serve its HTML shell for an unknown route.
      if (allowLegacy && (res.status === 404 || (res.ok && res.headers.get('content-type')?.includes('text/html')))) {
        return reset('legacy');
      }
      if (!res.ok) return fail();
      const result = await res.json();
      if (signal.aborted) return;
      if (result?.status !== 'ok' || !valid(result.snapshot)) return fail();
      const { version, digest, sourceRevision } = result.snapshot as Snapshot;
      let viewer: Viewer | undefined;
      try {
        const response = await read('/viewer');
        if (signal.aborted) return;
        if (denied(response)) return reset('revoked');
        if (response.ok) {
          const found = await response.json();
          if (found?.status === 'ok' && typeof found.viewer?.personId === 'string' && found.viewer.personId) {
            viewer = found.viewer;
          }
        }
      } catch { /* Optional binding. The authorized portfolio also works without it. */ }
      if (signal.aborted) return;

      // GET supplies the lower bound. Only a consistent live baseline may paint.
      const stream = new EventSource(base + '/events');
      let expected = version;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const guard = () => { timer ??= setTimeout(fail, 8000); };
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        stream.close();
      }, { once: true });
      guard();
      stream.onerror = fail;
      function receive(event: MessageEvent<string>) {
        if (signal.aborted) return;
        try {
          const frame: NextGenObserveEvent = JSON.parse(event.data);
          if (frame.type !== event.type) return fail();
          if (frame.type === 'closed') return reset(frame.reason === 'revoked' ? 'revoked' : 'error');
          const current = getSnapshot();
          if (frame.type === 'seen') {
            if (typeof frame.receipt !== 'string' || !frame.receipt || current.state !== 'ready') return fail();
            return acknowledge(frame.receipt);
          }
          if (frame.type === 'invalidate') {
            if (!validVersion(frame.version)) return fail();
            if (frame.version <= expected) return;
            expected = frame.version;
            guard();
            if (current.state === 'ready' && !current.refreshing) publish({ ...current, refreshing: true });
            return;
          }
          const { snapshot, basis } = frame;
          if (!valid(snapshot) || snapshot.version < expected || snapshot.digest !== basis.digest
            || snapshot.version !== basis.version || snapshot.sourceRevision !== basis.sourceRevision
            || basis.query.kind !== 'workspace' || basis.query.version !== undefined) return fail();
          // As in the store, a new version requires a strictly newer source
          // revision. Invalidations alone never advance this accepted basis.
          const prior = current.state === 'ready' ? current.view.snapshot : { version, digest, sourceRevision };
          if (snapshot.version === prior.version) {
            if (snapshot.digest !== prior.digest || snapshot.sourceRevision !== prior.sourceRevision) return fail();
            if (current.state === 'ready') return;
          } else if (snapshot.sourceRevision <= prior.sourceRevision) return fail();
          const view = project(snapshot, viewer);
          expected = snapshot.version;
          clearTimeout(timer);
          timer = undefined;
          publish({ ...current, state: 'ready', view, refreshing: false, seen: new Set<string>() });
        } catch { fail(); }
      }
      for (const type of ['invalidate', 'snapshot', 'seen', 'closed']) {
        stream.addEventListener(type, receive as EventListener);
      }
    } catch { fail(); }
  }

  async function send(action: Action, receipt?: string) {
    const current = getSnapshot();
    if (action === 'grant' ? current.state !== 'revoked' : current.state !== 'ready') return;
    const reading = action === 'seen';
    let signal = lifetime.signal;
    if (!reading) {
      if (action === 'next' && current.state === 'ready' && current.refreshing) return;
      // The host may publish the change before replying to the command.
      // Revocation must never wait for that reply, even after the new view paints.
      if (current.pendingAction && !(action === 'revoke' && current.pendingAction === 'next')) return;
      command?.abort();
      command = new AbortController();
      signal = command.signal;
      publish({ ...current, pendingAction: action, failure: '' });
    }
    try {
      const response = await fetch(base + '/control', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, receipt })
      });
      if (signal.aborted) return;
      if (denied(response)) return reset('revoked');
      if (!response.ok || !(await response.json()).ok) throw Error('Unavailable');
      if (signal.aborted) return;
      if (action === 'grant') return reset('granted');
      if (action === 'revoke') return reset('revoked');
      if (receipt) acknowledge(receipt);
    } catch {
      if (!signal.aborted) publish({ ...getSnapshot(), failure: reading
        ? '查看状态未保存，重新打开这条记录可重试。' : '操作未完成，请检查连接后重试。' });
    } finally {
      if (!reading && !signal.aborted) {
        command = undefined;
        publish({ ...getSnapshot(), pendingAction: null });
      }
    }
  }

  return {
    subscribe, getSnapshot,
    mount(legacy: boolean) {
      if (legacy) reset('legacy');
      else void connect(true);
      return () => reset('loading');
    },
    reconnect: () => connect(),
    control: (action: WorkspaceCommand) => send(action),
    markSeen: (receipt: string) => send('seen', receipt),
    canRemember: () => getSnapshot().state === 'ready'
  };
}
