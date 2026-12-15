// WN-M3-H5-RENDER — browser-side resource probe, installed via Playwright
// addInitScript BEFORE application code. It wraps standard browser APIs with
// accounting shims (never changes app semantics) and exposes a read-only
// snapshot at window.__labProbe. Native references are captured first so the
// probe's own frame loop / PerformanceObserver are not counted as app work.
(() => {
  if (window.__labProbe) return;
  const nativeAdd = EventTarget.prototype.addEventListener;
  const nativeRemove = EventTarget.prototype.removeEventListener;
  const nativeRAF = window.requestAnimationFrame.bind(window);
  const nativeCAF = window.cancelAnimationFrame.bind(window);
  const nativeSetTimeout = window.setTimeout.bind(window);
  const nativeClearTimeout = window.clearTimeout.bind(window);
  const nativeSetInterval = window.setInterval.bind(window);
  const nativeClearInterval = window.clearInterval.bind(window);
  const NativeResizeObserver = window.ResizeObserver;
  const NativeIntersectionObserver = window.IntersectionObserver;
  const NativeMutationObserver = window.MutationObserver;
  const NativePerformanceObserver = window.PerformanceObserver;
  const now = () => performance.now();

  // ---- EventTarget listener accounting -----------------------------------
  const records = new WeakMap(); // target -> Map(key -> {type, listener})
  const counts = { window: 0, document: 0, other: 0 };
  const adds = { window: 0, document: 0, other: 0 };
  const removes = { window: 0, document: 0, other: 0 };
  const active = { window: new Map(), document: new Map() };
  let listenerSeq = 0;
  const categoryOf = (target) => (target === window ? 'window' : target === document ? 'document' : 'other');
  const keyOf = (type, options) => {
    let capture = false;
    if (typeof options === 'boolean') capture = options;
    else if (options && typeof options === 'object') capture = !!options.capture;
    return String(type) + '|' + (capture ? '1' : '0');
  };
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    try {
      if (listener !== null && listener !== undefined && this instanceof EventTarget) {
        const category = categoryOf(this);
        let map = records.get(this);
        if (!map) { map = new Map(); records.set(this, map); }
        const key = keyOf(type, options);
        if (!map.has(key)) {
          map.set(key, { type: String(type), listener });
          counts[category] += 1;
          adds[category] += 1;
          if (category !== 'other') active[category].set(String(++listenerSeq), String(type));
        }
      }
    } catch { /* accounting must never break the page */ }
    return nativeAdd.apply(this, arguments);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    try {
      const map = records.get(this);
      if (map) {
        const key = keyOf(type, options);
        const record = map.get(key);
        if (record && record.listener === listener) {
          const category = categoryOf(this);
          map.delete(key);
          counts[category] -= 1;
          removes[category] += 1;
          if (category !== 'other') {
            for (const [entryKey, entryType] of active[category]) {
              if (entryType === String(type)) { active[category].delete(entryKey); break; }
            }
          }
        }
      }
    } catch { /* accounting must never break the page */ }
    return nativeRemove.apply(this, arguments);
  };

  // ---- rAF accounting ------------------------------------------------------
  const raf = { requested: 0, fired: 0, cancelled: 0, pending: new Map() };
  window.requestAnimationFrame = function (callback) {
    if (typeof callback !== 'function') return nativeRAF(callback);
    let id;
    const wrapped = (timestamp) => {
      if (raf.pending.delete(id)) raf.fired += 1;
      return callback(timestamp);
    };
    id = nativeRAF(wrapped);
    raf.requested += 1;
    raf.pending.set(id, true);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    if (raf.pending.delete(id)) raf.cancelled += 1;
    return nativeCAF(id);
  };

  // ---- timer accounting ----------------------------------------------------
  const timeouts = new Map(); // id -> scheduledAt
  const intervals = new Map();
  const timerStats = { timeoutsScheduled: 0, timeoutsFired: 0, timeoutsCleared: 0, intervalsScheduled: 0, intervalTicks: 0, intervalsCleared: 0 };
  window.setTimeout = function (handler, delay, ...args) {
    if (typeof handler !== 'function') return nativeSetTimeout(handler, delay, ...args);
    let id;
    const wrapped = function (...callbackArgs) {
      timeouts.delete(id);
      timerStats.timeoutsFired += 1;
      return handler.apply(this, callbackArgs);
    };
    id = nativeSetTimeout(wrapped, delay, ...args);
    timeouts.set(id, now());
    timerStats.timeoutsScheduled += 1;
    return id;
  };
  window.clearTimeout = function (id) {
    if (timeouts.delete(id)) timerStats.timeoutsCleared += 1;
    return nativeClearTimeout(id);
  };
  window.setInterval = function (handler, delay, ...args) {
    if (typeof handler !== 'function') return nativeSetInterval(handler, delay, ...args);
    const wrapped = function (...callbackArgs) {
      timerStats.intervalTicks += 1;
      return handler.apply(this, callbackArgs);
    };
    const id = nativeSetInterval(wrapped, delay, ...args);
    intervals.set(id, { delay, scheduledAt: now() });
    timerStats.intervalsScheduled += 1;
    return id;
  };
  window.clearInterval = function (id) {
    if (intervals.delete(id)) timerStats.intervalsCleared += 1;
    return nativeClearInterval(id);
  };

  // ---- observer accounting -------------------------------------------------
  function makeObserverCounters() {
    return { constructed: 0, active: 0, disconnectCalls: 0, observeCalls: 0, unobserveCalls: 0 };
  }
  function wrapObserver(Native, counters) {
    if (typeof Native !== 'function') return Native;
    return class TrackedObserver extends Native {
      constructor(callback) {
        super(callback);
        counters.constructed += 1;
        counters.active += 1;
        this.__labDisconnected = false;
      }
      observe(target, options) {
        counters.observeCalls += 1;
        return super.observe(target, options);
      }
      unobserve(target) {
        counters.unobserveCalls += 1;
        if (typeof super.unobserve === 'function') return super.unobserve(target);
        return undefined;
      }
      disconnect() {
        if (!this.__labDisconnected) { this.__labDisconnected = true; counters.active -= 1; }
        counters.disconnectCalls += 1;
        return super.disconnect();
      }
    };
  }
  const observers = {
    resize: makeObserverCounters(),
    intersection: makeObserverCounters(),
    mutation: makeObserverCounters(),
    performance: makeObserverCounters()
  };
  if (NativeResizeObserver) window.ResizeObserver = wrapObserver(NativeResizeObserver, observers.resize);
  if (NativeIntersectionObserver) window.IntersectionObserver = wrapObserver(NativeIntersectionObserver, observers.intersection);
  if (NativeMutationObserver) window.MutationObserver = wrapObserver(NativeMutationObserver, observers.mutation);
  if (NativePerformanceObserver) window.PerformanceObserver = wrapObserver(NativePerformanceObserver, observers.performance);

  // ---- long task observer (probe internal, native references) --------------
  const longTasks = [];
  let longTaskSupported = false;
  if (NativePerformanceObserver && Array.isArray(PerformanceObserver.supportedEntryTypes)
    && PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    try {
      const observer = new NativePerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          longTasks.push({ name: entry.name, startTime: entry.startTime, duration: entry.duration });
        }
      });
      observer.observe({ type: 'longtask', buffered: true });
      longTaskSupported = true;
    } catch { longTaskSupported = false; }
  }

  // ---- frame interval probe (probe internal native rAF) --------------------
  const frames = { recording: false, handle: null, timestamps: [], startedAt: 0 };
  function frameTick(timestamp) {
    if (!frames.recording) return;
    frames.timestamps.push(timestamp);
    frames.handle = nativeRAF(frameTick);
  }

  const probe = {
    startFrames() {
      if (frames.recording) return;
      frames.recording = true;
      frames.timestamps = [];
      frames.startedAt = now();
      frames.handle = nativeRAF(frameTick);
    },
    stopFrames() {
      frames.recording = false;
      if (frames.handle !== null) nativeCAF(frames.handle);
      frames.handle = null;
      const endedAt = now();
      const timestamps = frames.timestamps.slice();
      const intervals = [];
      for (let i = 1; i < timestamps.length; i += 1) intervals.push(timestamps[i] - timestamps[i - 1]);
      return { startedAt: frames.startedAt, endedAt, durationMs: endedAt - frames.startedAt, timestamps, intervals, count: timestamps.length };
    },
    resetMeasurement() {
      longTasks.length = 0;
    },
    getLongTasks() { return longTasks.slice(); },
    snapshot() {
      return {
        listeners: {
          activeTotal: counts.window + counts.document + counts.other,
          window: counts.window, document: counts.document, other: counts.other,
          added: { ...adds }, removed: { ...removes },
          windowTypes: [...active.window.values()].sort(),
          documentTypes: [...active.document.values()].sort()
        },
        raf: { requested: raf.requested, fired: raf.fired, cancelled: raf.cancelled, pending: raf.pending.size },
        timers: {
          timeoutsScheduled: timerStats.timeoutsScheduled, timeoutsFired: timerStats.timeoutsFired,
          timeoutsCleared: timerStats.timeoutsCleared, timeoutsPending: timeouts.size,
          intervalsScheduled: timerStats.intervalsScheduled, intervalTicks: timerStats.intervalTicks,
          intervalsCleared: timerStats.intervalsCleared, intervalsActive: intervals.size
        },
        observers: JSON.parse(JSON.stringify(observers)),
        longTaskSupported,
        longTasks: longTasks.slice()
      };
    }
  };
  Object.defineProperty(window, '__labProbe', { value: probe, configurable: false, writable: false });
})();
