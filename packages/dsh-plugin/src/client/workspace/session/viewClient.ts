import { msg } from '../i18n/locale.ts';
import { createViewStore } from '@worknerve/presentation/structure';
import { nextGenDeadlineState, type NextGenObserveEvent, type NextGenOutlook, type TaskSource } from '@worknerve/contracts/nextgen';
import { day, iso, projectLocal, withCalendar, type Snapshot, type View, type Viewer } from '../domain/data.ts';
import { responseTimeout, watchStream } from './streamWatch.ts';
import { clearSceneStorage } from './scene.ts';

const base = '/__worknerve_next';
type TaskCommand = `task-${TaskSource}-${'publish' | 'disconnect' | 'reconnect'}`;
export type WorkspaceCommand = 'grant' | 'revoke' | 'next' | 'calendar-next' | 'report-schedule' | TaskCommand;
export type ScheduleHealth = 'connecting' | 'current' | 'gap' | 'unavailable' | 'invalid';
type Action = WorkspaceCommand | 'seen';
type Panel = 'loading' | 'recovering' | 'revoking' | 'revoke-failed' | 'legacy' | 'revoked' | 'granted' | 'error' | 'personal' | 'quarantined';
type State = Readonly<{ pendingAction: WorkspaceCommand | null; failure: string }> & (
  | Readonly<{ state: Panel }>
  | Readonly<{ state: 'ready'; view: View; lifetime: AbortSignal; schedule?: ScheduleHealth; seen: ReadonlySet<string>; refreshing: boolean }>
);
const panel = (state: Panel): State => ({ state, pendingAction: state === 'revoking' ? 'revoke' : null, failure: '' });
const denied = (response: Response) => response.status === 401 || response.status === 403;
const validVersion = (n: number) => Number.isSafeInteger(n) && n > 0;
function validCalendar(calendar: Snapshot['workCalendar'], zone: string) {
  if (!calendar || !Number.isSafeInteger(calendar.sequence) || calendar.sequence < 0) return false;
  if (calendar.state === 'unavailable') return true;
  return calendar.state === 'current' && validVersion(calendar.revision) && calendar.businessTimeZone === zone
    && validVersion(calendar.sequence) && typeof calendar.label === 'string' && !!calendar.label
    && typeof calendar.from === 'string' && typeof calendar.through === 'string' && calendar.from <= calendar.through
    && (calendar.entries === undefined || (Array.isArray(calendar.entries) && calendar.entries.length <= 4096
      && calendar.entries.every(e => e.date >= calendar.from && e.date <= calendar.through && typeof e.label === 'string'
        && !!e.label && (e.time === undefined || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(e.time)))))
    && Array.isArray(calendar.days) && calendar.days.every((d, i, rows) =>
      (d.kind === 'workday' || d.kind === 'holiday') && typeof d.label === 'string' && !!d.label
      && d.date >= calendar.from && d.date <= calendar.through && (!i || d.date > rows[i - 1].date));
}
function validOutlook(value: NextGenOutlook, previous?: NextGenOutlook) {
  if (!value || (value.clock !== 'system' && value.clock !== 'trial') || typeof value.date !== 'string'
    || !Number.isFinite(day(value.date)) || iso(day(value.date)) !== value.date || !Array.isArray(value.deadlines)
    || (previous && (previous.clock !== value.clock || previous.deadlines.length !== value.deadlines.length))) return false;
  // A clock-only frame cannot add, move, reorder or remove a commitment.
  return value.deadlines.every((d, i) => {
    const old = previous?.deadlines[i];
    return d && (d.kind === 'delivery' || d.kind === 'node')
      && (!old || (old.kind === d.kind && old.targetId === d.targetId && old.requirementId === d.requirementId
        && old.date === d.date && old.daysAfterNextNode === d.daysAfterNextNode))
      && Number.isInteger(d.days) && d.days === day(d.date) - day(value.date)
      && d.state === nextGenDeadlineState(d.days);
  });
}

function validTaskProgress({ taskSources, taskBaseDigest, version }: Snapshot) {
  if (!taskSources) return taskSources === undefined && taskBaseDigest === undefined;
  return typeof taskBaseDigest === 'string' && /^[a-f0-9]{64}$/.test(taskBaseDigest)
    && Array.isArray(taskSources) && taskSources.length === 2 && taskSources.every((s, i) =>
      s?.source === (i ? '青禾' : '星港') && validVersion(s.changedIn) && s.changedIn <= version
      && (s.state === 'current' || s.state === 'unavailable')
      && (s.coverage === 'unknown' ? s.state === 'unavailable' && s.revision === undefined && s.receivedIn === undefined
        : ['observed','missing','withdrawn'].includes(s.coverage) && validVersion(s.revision)
          && validVersion(s.receivedIn) && s.receivedIn <= s.changedIn));
}
function valid(snapshot: Snapshot) {
  return snapshot?.schema === 'worknerve.nextgen.workspace.v1' && validVersion(snapshot.version)
    && validTaskProgress(snapshot)
    && (snapshot.outlook?.clock === undefined || validOutlook(snapshot.outlook))
    && (snapshot.workCalendar === undefined || validCalendar(snapshot.workCalendar, snapshot.businessTimeZone))
    && validVersion(snapshot.sourceRevision) && typeof snapshot.digest === 'string' && !!snapshot.digest;
}

type Basis = Pick<Snapshot, 'version' | 'digest' | 'sourceRevision' | 'taskSources' | 'taskBaseDigest'>;
type Recovery = { prior: Basis; minimum: number };
function consistent(next: Basis, prior: Basis) {
  if (!!next.taskSources !== !!prior.taskSources || next.version < prior.version || next.sourceRevision < prior.sourceRevision)
    return false;
  if (next.taskSources?.some((s, i) => {
    const old = prior.taskSources![i];
    return s.changedIn < old.changedIn || (s.revision ?? 0) < (old.revision ?? 0)
      || (s.revision === old.revision && (s.receivedIn !== old.receivedIn || s.coverage !== old.coverage))
      || (s.revision !== old.revision && (s.receivedIn ?? 0) <= prior.version)
      || (s.revision === old.revision && s.state === old.state && s.changedIn === prior.version + 1)
      || (s.changedIn <= prior.version && (s.changedIn !== old.changedIn || s.state !== old.state));
  })) return false;
  if (next.version === prior.version)
    return next.digest === prior.digest && next.sourceRevision === prior.sourceRevision && next.taskBaseDigest === prior.taskBaseDigest;
  if (!next.taskSources) return next.sourceRevision > prior.sourceRevision;
  if (next.digest === prior.digest) return false;
  return next.sourceRevision > prior.sourceRevision || (next.taskBaseDigest === prior.taskBaseDigest
    && next.taskSources.some(s => s.changedIn > prior.version));
}

// One connection owns the bootstrap, stream and commands. Aborting it also
// fences callbacks already queued before close, including across re-grants.
export function createWorkspaceClient() {
  const { getSnapshot, subscribe, publish } = createViewStore<State>(panel('loading'));
  let lifetime = new AbortController();
  let terminal = false;
  let command: AbortController | undefined;
  let expectCommit: ((version: number) => void) | undefined;
  let expectCalendar: ((sequence: number) => void) | undefined;

  function reset(state: Panel) {
    expectCommit = undefined;
    expectCalendar = undefined;
    lifetime.abort(state);
    command?.abort();
    command = undefined;
    lifetime = new AbortController();
    if (state === 'revoking' || state === 'revoked' || state === 'quarantined' || state === 'legacy') clearSceneStorage();
    publish(panel(terminal && state === 'revoked' ? 'personal' : state));
  }

  function acknowledge(receipt: string) {
    const current = getSnapshot();
    if (current.state !== 'ready' || current.seen.has(receipt)) return;
    publish({ ...current, seen: new Set(current.seen).add(receipt) });
  }

  async function connect(allowLegacy = false, recovery?: Recovery) {
    reset(recovery ? 'recovering' : 'loading');
    const { signal } = lifetime;
    const fail = () => { if (!signal.aborted) reset('error'); };
    let expected = 0, committed = 0, calendarSequence = 0;
    const behind = (snapshot: Snapshot) => snapshot.version < committed
      || (snapshot.workCalendar?.sequence ?? 0) < calendarSequence;
    let retry = !recovery, quiet = false;
    const watch = watchStream(signal, () => {
      if (signal.aborted) return;
      const current = getSnapshot();
      if (!retry || current.state !== 'ready') return fail();
      // Discard the old view. Only a fresh authorized open can restore it.
      // A retry carries a lower bound, never business data or a command.
      const { version, digest, sourceRevision, taskSources, taskBaseDigest } = current.view.snapshot;
      void connect(false, { prior: { version, digest, sourceRevision, taskSources, taskBaseDigest }, minimum: Math.max(expected, committed) });
    }, missingPulse => {
      if (signal.aborted) return;
      quiet = missingPulse;
      const current = getSnapshot();
      if (current.state !== 'ready') return;
      const refreshing = quiet || behind(current.view.snapshot);
      if (current.refreshing !== refreshing) publish({ ...current, refreshing });
    });
    watch.expectSnapshot();
    const read = (path: string) => fetch(base + path, {
      signal, cache: 'no-store', headers: { Accept: 'application/json' }
    });
    try {
      const res = await read('/workspace');
      if (signal.aborted) return;
      terminal = res.headers.get('X-WorkNerve-Control') === 'terminal';
      if (denied(res)) return reset('revoked');
      // A legacy DSH host may serve its HTML shell for an unknown route.
      if (allowLegacy && (res.status === 404 || (res.ok && res.headers.get('content-type')?.includes('text/html')))) {
        return reset('legacy');
      }
      if (res.status === 409 && terminal) {
        const body = await res.json();
        if (!signal.aborted && body?.reason === 'schedule-quarantined') return reset('quarantined');
      }
      if (!res.ok) return fail();
      const result = await res.json();
      if (signal.aborted) return;
      if (result?.status !== 'ok' || !valid(result.snapshot)) return fail();
      if (recovery && (result.snapshot.version < recovery.minimum || !consistent(result.snapshot, recovery.prior))) return fail();
      const { version } = result.snapshot as Snapshot;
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
      expected = version;
      signal.addEventListener('abort', () => stream.close(), { once: true });
      stream.onerror = fail;
      let schedule: ScheduleHealth | undefined;
      stream.addEventListener('schedule', event => {
        if (signal.aborted) return;
        try {
          const { status } = JSON.parse((event as MessageEvent<string>).data);
          if (!['connecting', 'current', 'gap', 'unavailable', 'invalid'].includes(status)) return fail();
          schedule = status;
          const current = getSnapshot();
          if (current.state === 'ready' && current.schedule !== schedule) publish({ ...current, schedule });
        } catch { fail(); }
      });
      stream.addEventListener('keepalive', () => {
        if (signal.aborted) return;
        watch.pulse();
        if (getSnapshot().state === 'ready') retry = true;
      });
      // A POST receipt and the SSE feed travel independently. The receipt
      // sets a minimum; only a validated snapshot can refresh the display.
      expectCommit = version => {
        const current = getSnapshot();
        if (signal.aborted || current.state !== 'ready' || version <= current.view.snapshot.version) return;
        committed = Math.max(committed, version);
        watch.expectSnapshot();
        if (!current.refreshing) publish({ ...current, refreshing: true });
      };
      expectCalendar = sequence => {
        const current = getSnapshot();
        if (signal.aborted || current.state !== 'ready' || sequence <= (current.view.snapshot.workCalendar?.sequence ?? 0)) return;
        calendarSequence = Math.max(sequence, calendarSequence);
        watch.expectSnapshot();
        if (!current.refreshing) publish({ ...current, refreshing: true });
      };
      function receive(event: MessageEvent<string>) {
        if (signal.aborted) return;
        try {
          const frame: NextGenObserveEvent = JSON.parse(event.data);
          if (frame.type !== event.type) return fail();
          if (frame.type === 'closed') return reset(frame.reason === 'revoked' ? 'revoked'
            : frame.reason === 'schedule-quarantined' ? 'quarantined' : 'error');
          const current = getSnapshot();
          if (frame.type === 'seen') {
            if (typeof frame.receipt !== 'string' || !frame.receipt || current.state !== 'ready') return fail();
            return acknowledge(frame.receipt);
          }
          if (frame.type === 'invalidate') {
            if (!validVersion(frame.version)) return fail();
            if (frame.version <= expected) return;
            expected = frame.version;
            expectCommit?.(frame.version);
            return;
          }
          if (frame.type === 'outlook') {
            if (current.state !== 'ready') return fail();
            const { snapshot } = current.view, { basis, outlook } = frame;
            if (!snapshot.outlook?.clock || basis.version !== snapshot.version
              || basis.digest !== snapshot.digest || basis.sourceRevision !== snapshot.sourceRevision
              || !validOutlook(outlook, snapshot.outlook)) return fail();
            if (outlook.date <= snapshot.outlook.date || basis.version < expected) return;
            const view = projectLocal({ ...snapshot, outlook }, viewer);
            return publish({ ...current, view });
          }
          if (frame.type === 'calendar') {
            if (current.state !== 'ready') return fail();
            const { snapshot } = current.view, { basis, calendar } = frame;
            if (!snapshot.workCalendar || basis.version !== snapshot.version
              || basis.digest !== snapshot.digest || basis.sourceRevision !== snapshot.sourceRevision
              || !validCalendar(calendar, snapshot.businessTimeZone)) return fail();
            if (calendar.sequence <= snapshot.workCalendar.sequence) return;
            const view = withCalendar(current.view, calendar);
            if (!behind(view.snapshot)) watch.received();
            return publish({ ...current, view, refreshing: quiet || behind(view.snapshot) });
          }
          const { snapshot, basis } = frame;
          if (!valid(snapshot) || snapshot.version < expected || snapshot.digest !== basis.digest
            || snapshot.version !== basis.version || snapshot.sourceRevision !== basis.sourceRevision
            || basis.query.kind !== 'workspace' || basis.query.version !== undefined) return fail();
          // Invalidation is only a hint. Require either a newer portfolio
          // or independent task progress on the same portfolio digest.
          const prior = current.state === 'ready' ? current.view.snapshot : result.snapshot as Snapshot;
          if (!consistent(snapshot, prior)) return fail();
          if (current.state === 'ready' && snapshot.version === prior.version &&
              (snapshot.scheduleReview?.revision ?? 0) <= (current.view.snapshot.scheduleReview?.revision ?? 0)) return;
          const previous = current.state === 'ready' ? current.view.snapshot : result.snapshot as Snapshot;
          if (previous.outlook?.clock && (snapshot.outlook?.clock !== previous.outlook.clock
            || (snapshot.businessTimeZone === previous.businessTimeZone && snapshot.outlook.date < previous.outlook.date)))
            return fail();
          const view = projectLocal(snapshot, viewer);
          expected = snapshot.version;
          if (current.state === 'ready' && current.view.snapshot.workCalendar &&
            (!snapshot.workCalendar || snapshot.workCalendar.sequence < current.view.snapshot.workCalendar.sequence)) return fail();
          const refreshing = quiet || behind(snapshot);
          if (!behind(snapshot)) watch.received();
          publish({ ...current, state: 'ready', view, lifetime: signal, ...(schedule ? { schedule } : {}), refreshing, seen: new Set<string>() });
        } catch { fail(); }
      }
      for (const type of ['invalidate', 'snapshot', 'outlook', 'calendar', 'seen', 'closed']) {
        stream.addEventListener(type, receive as EventListener);
      }
    } catch { fail(); }
  }

  async function send(action: Action, receipt?: string) {
    const current = getSnapshot();
    const retryRevoke = action === 'revoke' && current.state === 'revoke-failed';
    if (action === 'grant' ? current.state !== 'revoked' : current.state !== 'ready' && !retryRevoke) return;
    const reading = action === 'seen';
    let signal = lifetime.signal;
    if (!reading) {
      if ((action === 'next' || action === 'calendar-next' || action.startsWith('task-')) && current.state === 'ready' && current.refreshing) return;
      // The host may publish the change before replying to the command.
      // Revocation must never wait for that reply, even after the new view paints.
      if (current.pendingAction && !(action === 'revoke' && (current.pendingAction === 'next' || current.pendingAction === 'calendar-next'
        || current.pendingAction.startsWith('task-')))) return;
      // Clear the display and retire the entire stream (including all
      // its timers) before issuing a revocation with its own deadline.
      if (action === 'revoke') reset('revoking');
      else command?.abort();
      command = new AbortController();
      signal = command.signal;
      if (action !== 'revoke') publish({ ...current, pendingAction: action, failure: '' });
    }
    // A lost reply must not leave the play control blocked indefinitely,
    // nor imply that an already accepted command is safe to repeat.
    const timeout = reading ? undefined : setTimeout(() => {
      if (!signal.aborted) reset(action === 'revoke' ? 'revoke-failed' : 'error');
    }, responseTimeout);
    if (timeout) signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
      const response = await fetch(base + '/control', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
        body: JSON.stringify(action === 'report-schedule' && current.state === 'ready'
          ? { action, version: current.view.snapshot.version, digest: current.view.snapshot.digest,
              receipt: current.view.snapshot.scheduleReview?.reportReceipt } : { action, receipt })
      });
      if (signal.aborted) return;
      if (denied(response)) return reset('revoked');
      if (!response.ok) throw Error('Unavailable');
      const reply = await response.json();
      if (signal.aborted) return;
      if ((action === 'next' || action.startsWith('task-')) && current.state === 'ready') {
        const result = reply?.result;
        const at = current.view.snapshot.version;
        const success = reply?.ok === true && result?.status === 'ok' && (result.version > at
          || (current.view.snapshot.taskSources && result.replayed === true && result.version === at));
        const latest = reply?.ok === false && result?.status === 'up-to-date' && result.version >= at;
        if (!expectCommit || !validVersion(result?.version) || (!success && !latest)) return reset('error');
        return expectCommit(result.version);
      }
      if (reply?.ok !== true) throw Error('Unavailable');
      if (action === 'calendar-next') {
        if (!expectCalendar || !validVersion(reply.sequence)) return reset('error');
        return expectCalendar(reply.sequence);
      }
      if (action === 'grant') return reset('granted');
      if (action === 'revoke') return reset('revoked');
      if (receipt) acknowledge(receipt);
    } catch {
      if (!signal.aborted && action === 'revoke') return reset('revoke-failed');
      if (!signal.aborted && action === 'next') return reset('error');
      if (!signal.aborted) publish({ ...getSnapshot(), failure: reading
        ? msg('查看状态未保存，重新打开这条记录可重试。') : msg('操作未完成，请检查连接后重试。') });
    } finally {
      clearTimeout(timeout);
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
    reconnect: async () => {
      const state = getSnapshot().state;
      if (state !== 'revoking' && state !== 'revoke-failed') await connect();
    },
    control: (action: WorkspaceCommand) => send(action),
    markSeen: (receipt: string) => send('seen', receipt),
    canRemember: () => getSnapshot().state === 'ready'
  };
}
