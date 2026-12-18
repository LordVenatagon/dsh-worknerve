import type { ThemeBridge, WorkbenchReact } from '../atlas/WorkbenchApp.ts';
import { project, type Snapshot, type View, type Viewer } from './data.ts';
import { createSurface } from './surface.ts';
import { clearSceneStorage } from './scene.ts';
import { styles } from './styles.ts';

const base = '/__worknerve_next';
type State = 'loading' | 'legacy' | 'ready' | 'revoked' | 'granted' | 'error';
type Action = 'grant' | 'revoke' | 'next';

export function createMapApp(React: WorkbenchReact, AtlasFallback: () => unknown, theme?: ThemeBridge) {
  const h = React.createElement;
  const Surface = createSurface(React, theme);
  return function MapApp() {
    const [state, show] = React.useState<State>('loading');
    const [view, set] = React.useState<View | null>(null);
    const [retry, restart] = React.useState(0);
    const [seen, setSeen] = React.useState<Set<string>>(new Set());
    const [busy, setBusy] = React.useState(false);
    const [failure, notice] = React.useState('');
    const active = React.useRef<AbortController | null>(null);
    const stream = React.useRef<EventSource | null>(null);
    const current = React.useRef<View | null>(null);
    const clear = (status: State) => {
      // Revoked/unauthorized content must not leave a restorable observation
      // behind in browser storage.
      if (status === 'revoked' || status === 'legacy') clearSceneStorage();
      stream.current?.close();
      stream.current = null;
      current.current = null;
      active.current?.abort();
      active.current = null;
      set(null);
      setSeen(new Set());
      show(status);
      setBusy(false);
      notice('');
    };

    React.useEffect(() => {
      if (location.hash === '#wnw-r101') { clear('legacy'); return; }
      const ctrl = new AbortController();
      active.current = ctrl;
      let timer = 0;
      let viewer: Viewer | undefined;
      const fail = () => { if (!ctrl.signal.aborted) clear('error'); };
      const read = (snap: Snapshot) => {
        const previous = current.current?.snapshot;
        if (previous && previous.version === snap.version && previous.digest === snap.digest) return;
        if (previous && previous.version >= snap.version) throw Error('Stale workspace');
        const next = project(snap, viewer);
        current.current = next;
        setSeen(new Set());
        set(next);
        show('ready');
      };
      async function connect() {
        const res = await fetch(base + '/workspace', { cache: 'no-store', signal: ctrl.signal,
          headers: { Accept: 'application/json' } });
        if (ctrl.signal.aborted) return;
        if (res.status === 401 || res.status === 403) { clear('revoked'); return; }
        // The legacy DSH Web server serves its HTML shell for an unknown route.
        // Never reinterpret an unavailable, malformed or denied view as R-101.
        if (!retry && (res.status === 404 || (res.ok && res.headers.get('content-type')?.includes('text/html')))) {
          clear('legacy');
          return;
        }
        if (!res.ok) return fail();
        const result = await res.json();
        if (ctrl.signal.aborted) return;
        if (result?.status !== 'ok' || !result.snapshot) return fail();
        // The host decides who the authenticated viewer is. This is optional:
        // without a binding the map shows the authorized portfolio exactly as
        // before; a denied read follows the same revocation path.
        try {
          const readViewer = await fetch(base + '/viewer', { cache: 'no-store', signal: ctrl.signal,
            headers: { Accept: 'application/json' } });
          if (ctrl.signal.aborted) return;
          if (readViewer.status === 401 || readViewer.status === 403) { clear('revoked'); return; }
          if (readViewer.ok) {
            const found = await readViewer.json();
            if (ctrl.signal.aborted) return;
            if (found?.status === 'ok' && typeof found.viewer?.personId === 'string' && found.viewer.personId) {
              viewer = { personId: found.viewer.personId,
                binding: typeof found.viewer.binding === 'string' ? found.viewer.binding : 'synthetic-demo',
                ...(typeof found.viewer.label === 'string' ? { label: found.viewer.label } : {}) };
            }
          }
        } catch { if (ctrl.signal.aborted) return; }
        // Verify the snapshot on the authorized live stream before first paint.
        const es = new EventSource(base + '/events');
        stream.current = es;
        let expected = result.snapshot.version;
        const guard = () => {
          clearTimeout(timer);
          timer = window.setTimeout(fail, 8000);
        };
        guard();
        es.addEventListener('invalidate', event => {
          if (ctrl.signal.aborted) return;
          try {
            const { version } = JSON.parse(event.data);
            if (!Number.isSafeInteger(version)) return fail();
            expected = Math.max(expected, version);
            guard();
          } catch { fail(); }
        });
        es.addEventListener('snapshot', event => {
          if (ctrl.signal.aborted) return;
          try {
            const { snapshot, basis } = JSON.parse(event.data);
            if (snapshot.version < expected || snapshot.digest !== basis.digest || snapshot.version !== basis.version
              || (snapshot.version === result.snapshot.version && snapshot.digest !== result.snapshot.digest)) return fail();
            clearTimeout(timer);
            read(snapshot);
          } catch { fail(); }
        });
        es.addEventListener('seen', event => {
          if (ctrl.signal.aborted) return;
          try {
            const { receipt } = JSON.parse(event.data);
            if (typeof receipt !== 'string') return fail();
            setSeen(old => new Set([...old, receipt]));
          } catch { fail(); }
        });
        es.addEventListener('closed', event => {
          if (ctrl.signal.aborted) return;
          try { clear(JSON.parse(event.data).reason === 'revoked' ? 'revoked' : 'error'); } catch { fail(); }
        });
        es.onerror = fail;
      }
      void connect().catch(fail);
      return () => {
        clearTimeout(timer);
        ctrl.abort();
        stream.current?.close();
        stream.current = null;
        current.current = null;
      };
    }, [retry]);

    async function markSeen(receipt: string) {
      const observer = active.current;
      if (!observer || observer.signal.aborted) return;
      try {
        const response = await fetch(base + '/control', { method: 'POST', signal: observer.signal,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'seen', receipt }) });
        if (observer !== active.current || observer.signal.aborted) return;
        if (response.status === 403 || response.status === 401) return clear('revoked');
        if (!response.ok) throw Error('Unavailable');
        setSeen(old => old.has(receipt) ? old : new Set([...old, receipt]));
      } catch {
        if (observer === active.current && !observer.signal.aborted) notice('查看状态未保存，重新打开这条记录可重试。');
      }
    }
    async function control(action: Action) {
      if (busy) return;
      const observer = active.current;
      setBusy(true);
      notice('');
      try {
        const response = await fetch(base + '/control', { method: 'POST',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
        if (observer !== active.current) return;
        if (response.status === 403 || response.status === 401) return clear('revoked');
        if (!response.ok || !(await response.json()).ok) throw Error('Control unavailable');
        if (observer !== active.current) return;
        if (action === 'grant') clear('granted');
        if (action === 'revoke') clear('revoked');
      } catch {
        if (observer === active.current) notice('操作未完成，请检查连接后重试。');
      } finally { if (observer === active.current) setBusy(false); }
    }
    if (state === 'legacy') return h(AtlasFallback, null);
    if (state === 'ready' && view) return h(Surface, { view, control, busy, failure, seen, markSeen,
      canRemember: () => current.current !== null && !!active.current && !active.current.signal.aborted });
    const revoked = state === 'revoked';
    return h('section', { className: 'wn', 'data-mp-state': state },
      h('style', null, styles),
      h('div', { className: 'wn-status', 'data-mp-state-panel': state, role: 'status' },
        h('b', null, 'WorkNerve'),
        h('h2', null, revoked ? '当前没有访问权限' : state === 'granted' ? '权限已恢复'
          : state === 'loading' ? '正在读取业务地图…' : '无法确认当前授权或连接已中断'),
        h('p', null, failure || (revoked ? '已清空业务内容。' : state === 'granted' ? '重新连接后将读取最新数据。' : '')),
        state !== 'loading' && h('button', { className: 'wn-primary', type: 'button', disabled: busy,
          'data-mp-grant': revoked ? '' : undefined, 'data-mp-reconnect': revoked ? undefined : '',
          onClick: () => {
            if (revoked) void control('grant');
            else { show('loading'); restart(n => n + 1); }
          } }, revoked ? '恢复合成授权' : '重新连接并读取')));
  };
}
