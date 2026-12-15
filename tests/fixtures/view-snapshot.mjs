// Public synthetic M3 #64 fixture: mutable authorized source with durable head,
// optional wake transport, and explicit one-shot/armed barriers at each window
// (watch registration, consistent cut, head recheck, authorization recheck).
// Assertions and expected observations live in tests/integration/view-snapshot.test.mjs.

import { contextGraphFixture } from './context-graph.mjs';

export function manualScheduler(start = 1_000_000) {
  let now = start;
  let nextId = 1;
  const defers = new Map();
  const timers = new Map();
  const stats = { deferCalls: 0, timerCalls: 0, timerFired: 0, deferRuns: 0 };

  function defer(task) {
    stats.deferCalls += 1;
    const id = nextId++;
    defers.set(id, { task, cancelled: false });
    return () => {
      const entry = defers.get(id);
      if (entry) {
        entry.cancelled = true;
        defers.delete(id);
      }
    };
  }

  function timer(delayMs, task) {
    stats.timerCalls += 1;
    if (typeof delayMs !== 'number' || !Number.isFinite(delayMs) || delayMs < 0) {
      throw new RangeError('Invalid timer delay');
    }
    const id = nextId++;
    timers.set(id, { task, due: now + delayMs, cancelled: false });
    return () => {
      const entry = timers.get(id);
      if (entry) {
        entry.cancelled = true;
        timers.delete(id);
      }
    };
  }

  function flushDeferred(limit = 100) {
    let runs = 0;
    while (defers.size > 0) {
      if (++runs > limit) throw new Error('Deferred task loop');
      const [id, entry] = defers.entries().next().value;
      defers.delete(id);
      if (!entry.cancelled) {
        stats.deferRuns += 1;
        entry.task();
      }
    }
    return runs;
  }

  function advance(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) throw new RangeError('Invalid advance');
    const target = now + ms;
    let fired = 0;
    for (;;) {
      let chosenId;
      let chosen;
      for (const [id, entry] of timers) {
        if (entry.due > target) continue;
        if (!chosen || entry.due < chosen.due || (entry.due === chosen.due && id < chosenId)) {
          chosenId = id;
          chosen = entry;
        }
      }
      if (!chosen) break;
      timers.delete(chosenId);
      now = Math.max(now, chosen.due);
      if (!chosen.cancelled) {
        stats.timerFired += 1;
        fired += 1;
        chosen.task();
      }
    }
    now = target;
    return fired;
  }

  return {
    defer,
    timer,
    flushDeferred,
    advance,
    clock: () => now,
    now: () => now,
    pendingDeferred: () => defers.size,
    pendingTimers: () => timers.size,
    stats
  };
}

export function viewSnapshotFixture(options = {}) {
  const coverage = options.coverage === 'unknown' ? 'unknown' : 'complete';
  const watchEnabled = options.watch !== false;
  const records = new Map([
    ['R-101', { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18', internalNote: 'hidden-note-1' }],
    ['R-102', { id: 'R-102', title: 'Intake review', plannedDate: '2026-12-21', internalNote: 'hidden-note-2' }],
    ['R-103', { id: 'R-103', title: 'Pilot rollout', plannedDate: '2026-12-24', internalNote: 'hidden-note-3' }]
  ]);
  const grants = new Map([
    ['A', new Set(['R-101', 'R-103'])],
    ['B', new Set(['R-102'])],
    ['C', new Set()]
  ]);
  const revisions = new Map([['A', 1], ['B', 1], ['C', 1]]);
  let currentCoverage = coverage;
  let head = 1;
  let dropWake = options.dropWake === true;
  let wakeDropsRemaining = 0;
  const listeners = new Set();
  const hooks = new Map();
  const stats = {
    cutCalls: 0,
    headCalls: 0,
    watchRegistrations: 0,
    watchUnsubscribes: 0,
    wakeDeliveries: 0,
    commits: 0,
    mayReadCalls: 0,
    revisionCalls: 0
  };

  function runHooks(name, payload) {
    const entries = hooks.get(name);
    if (!entries) return;
    for (const entry of [...entries]) {
      if (entry.once) entries.delete(entry);
      entry.fn(payload);
    }
  }

  function notify() {
    if (dropWake || wakeDropsRemaining > 0) {
      if (wakeDropsRemaining > 0) wakeDropsRemaining -= 1;
      return;
    }
    stats.wakeDeliveries += 1;
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* A wake listener cannot block others. */ }
    }
  }

  function commit(mutator, commitOptions = {}) {
    mutator();
    head += 1;
    stats.commits += 1;
    if (commitOptions.wake !== false) notify();
    return head;
  }

  function bumpRevision(subject) {
    revisions.set(subject, (revisions.get(subject) ?? 0) + 1);
  }

  function bumpAuthorizedRevisions(requirementId) {
    for (const [subject, set] of grants) {
      if (set.has(requirementId)) bumpRevision(subject);
    }
  }

  const access = {
    mayRead(subject, requirementId, context) {
      stats.mayReadCalls += 1;
      const allowed = grants.get(subject)?.has(requirementId) === true;
      runHooks('mayRead', { subject, requirementId, allowed, context });
      return allowed;
    },
    contextRevision(subject, context) {
      stats.revisionCalls += 1;
      const value = revisions.get(subject) ?? 0;
      runHooks('revision', { subject, value, context });
      return value;
    }
  };

  const source = {
    listIds() {
      return { ids: [...records.keys()], coverage: currentCoverage };
    },
    find(id) {
      const record = records.get(id);
      return record ? { ...record } : undefined;
    },
    cut() {
      stats.cutCalls += 1;
      const ids = [...records.keys()];
      const captured = {
        status: 'ok',
        ids,
        coverage: currentCoverage,
        records: ids.map(id => ({ ...records.get(id) }))
      };
      // Barrier window: the cut snapshot is already captured; a commit here
      // lands between the cut read and the head recheck.
      runHooks('cut', { captured: ids });
      return captured;
    },
    head() {
      stats.headCalls += 1;
      const value = head;
      // Barrier window: the head value is already read; a commit here lands
      // immediately after this head recheck.
      runHooks('head', { value });
      return { status: 'ok', head: value };
    }
  };
  if (watchEnabled) {
    source.watch = listener => {
      stats.watchRegistrations += 1;
      listeners.add(listener);
      // Barrier window: wake listener is registered; a commit here must not be lost.
      runHooks('watch', {});
      return () => {
        if (listeners.delete(listener)) stats.watchUnsubscribes += 1;
      };
    };
  }

  const fixture = {
    access,
    source,
    stats,
    // Public synthetic test ports for createBackendRuntime/createManagedBackendRuntime.
    ports(snapshot = {}, clock = () => 1_000_000) {
      return { access, source, clock, snapshot };
    },
    barrier(name, fn, { once = false } = {}) {
      if (!['watch', 'cut', 'head', 'revision', 'mayRead'].includes(name)) {
        throw new RangeError('Unknown snapshot barrier');
      }
      if (typeof fn !== 'function') throw new TypeError('Barrier must be a function');
      let entries = hooks.get(name);
      if (!entries) {
        entries = new Set();
        hooks.set(name, entries);
      }
      const entry = { fn, once };
      entries.add(entry);
      return () => entries.delete(entry);
    },
    clearBarriers(name) {
      if (name === undefined) hooks.clear();
      else hooks.delete(name);
    },
    setDropWake(value) {
      dropWake = value === true;
    },
    dropNextWakes(count = 1) {
      wakeDropsRemaining = count;
    },
    head: () => head,
    coverage: () => currentCoverage,
    records: () => [...records.values()].map(record => ({ ...record })),
    record: id => ({ ...records.get(id) }),
    authorizedIds: subject => [...(grants.get(subject) ?? [])].sort(),
    revision: subject => revisions.get(subject) ?? 0,
    setPlannedDate(id, plannedDate, commitOptions) {
      return commit(() => {
        const record = records.get(id);
        if (!record) throw new Error('Unknown requirement');
        record.plannedDate = plannedDate;
        // Trusted authorization/view revision advances for subjects whose
        // authorized projection changed; hidden subjects keep their revision.
        bumpAuthorizedRevisions(id);
      }, commitOptions);
    },
    setTitle(id, title, commitOptions) {
      return commit(() => {
        const record = records.get(id);
        if (!record) throw new Error('Unknown requirement');
        record.title = title;
        bumpAuthorizedRevisions(id);
      }, commitOptions);
    },
    // Non-projected field on an authorized record: head advances, view does not.
    touchInternalNote(id, value, commitOptions) {
      return commit(() => {
        const record = records.get(id);
        if (!record) throw new Error('Unknown requirement');
        record.internalNote = value;
      }, commitOptions);
    },
    setCoverage(value, commitOptions) {
      return commit(() => {
        currentCoverage = value === 'unknown' ? 'unknown' : 'complete';
      }, commitOptions);
    },
    grant(subject, id, commitOptions) {
      return commit(() => {
        let set = grants.get(subject);
        if (!set) {
          set = new Set();
          grants.set(subject, set);
        }
        if (!set.has(id)) {
          set.add(id);
          bumpRevision(subject);
        }
      }, commitOptions);
    },
    revoke(subject, id, commitOptions) {
      return commit(() => {
        if (grants.get(subject)?.delete(id)) bumpRevision(subject);
      }, commitOptions);
    },
    listeners: () => listeners.size
  };
  return fixture;
}

// Public synthetic Context snapshot fixture: authorized Context projection with
// a mutable phase date/version, durable head, trusted revision and wake hints.
// Hidden/unrelated changes can bump head/revision for another subject without
// changing A's authorized projection.
export function contextSnapshotFixture() {
  const base = contextGraphFixture();
  const accessBase = base.access;
  let revision = 1;
  let head = 1;
  let version = 41;
  let phaseDate = '2026-12-20';
  const otherRevisions = new Map([['B', 1], ['C', 1]]);
  const listeners = new Set();
  const changes = {
    head() {
      return { status: 'ok', head };
    },
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  function notify() {
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* One wake listener cannot block others. */ }
    }
  }
  function pushHead(nextHead, wake) {
    head = nextHead;
    if (wake) notify();
  }
  const context = {
    version(requirementId) {
      if (requirementId !== 'R-101') return base.context.version(requirementId);
      return { status: 'ok', version };
    },
    snapshot(requirementId) {
      if (requirementId !== 'R-101') return base.context.snapshot(requirementId);
      const raw = base.context.snapshot(requirementId);
      if (raw.status !== 'ok') return raw;
      return {
        ...raw,
        version,
        nodes: raw.nodes.map(node =>
          node.id === 'R-101-P3' ? { ...node, plannedDate: phaseDate } : node)
      };
    }
  };
  return {
    source: base.source,
    grants: base.grants,
    stats: base.stats,
    access: {
      mayRead: (...args) => accessBase.mayRead(...args),
      mayReadContext: (...args) => accessBase.mayReadContext(...args),
      contextRevision: subject => subject === 'A' ? revision : (otherRevisions.get(subject) ?? 0)
    },
    context,
    changes,
    head: () => head,
    revision: () => revision,
    listeners: () => listeners.size,
    // Authorized visible change: phase date, source version and trusted
    // authorization/context revision advance together; a dropped wake still
    // leaves durable head/version/revision advanced.
    mutateDate(date, wake = true) {
      phaseDate = date;
      version += 1;
      revision += 1;
      pushHead(head + 1, wake);
    },
    // Revoke/regrant A's delivered requirement. Hidden grants for B/C can be
    // emitted without touching A's trusted revision.
    revokeA(wake = true) {
      base.revokeRequirement('A', 'R-101');
      revision += 1;
      pushHead(head + 1, wake);
    },
    regrantA(wake = true) {
      base.grantRequirement('A', 'R-101');
      revision += 1;
      pushHead(head + 1, wake);
    },
    // Hidden from A: another subject's grant changes only that subject's
    // trusted revision and the global head hint.
    grantOther(subject, requirementId, wake = true) {
      base.grantRequirement(subject, requirementId);
      otherRevisions.set(subject, (otherRevisions.get(subject) ?? 0) + 1);
      pushHead(head + 1, wake);
    }
  };
}
