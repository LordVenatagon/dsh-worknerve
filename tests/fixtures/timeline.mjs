// Public synthetic M3 #68 fixture: committed requirements timeline input with
// two authorized worlds (A/B) and explicit controls for revocation, coverage
// changes and background updates. All names, dates and instants are synthetic.
// Assertions in tests/integration/timeline.test.mjs and tests/browser/timeline.spec.ts
// keep their expected observations separately.

const INSTANT_1 = '2026-12-15T02:30:00Z'; // 10:30 Asia/Singapore
const INSTANT_2 = '2026-12-15T06:45:00Z'; // 14:45 Asia/Singapore
const INSTANT_3 = '2026-12-15T09:00:00Z'; // 17:00 Asia/Singapore

function initialRecords() {
  return [
    {
      id: 'R-101', title: 'Release preparation', lifecycle: 'active',
      schedule: {
        original: '2026-12-18', current: '2026-12-22', coverage: 'complete',
        changes: [
          { prior: '2026-12-18', next: '2026-12-20', occurredAt: INSTANT_1 },
          { prior: '2026-12-20', next: '2026-12-22', occurredAt: INSTANT_2 }
        ]
      },
      nodes: [
        { id: 'R-101-P1', kind: 'phase', label: 'Design', state: 'done', plannedDate: '2026-12-10' },
        { id: 'R-101-P2', kind: 'phase', label: 'Implementation', state: 'current', plannedDate: '2026-12-18' },
        { id: 'R-101-P3', kind: 'phase', label: 'Verification', state: 'next', plannedDate: '2026-12-22' },
        { id: 'R-101-P4', kind: 'milestone', label: 'Release decision', state: 'later' }
      ],
      edges: [
        { id: 'R-101-E01', from: 'R-101', to: 'R-101-P1', relation: 'has-phase' },
        { id: 'R-101-E02', from: 'R-101-P1', to: 'R-101-P2', relation: 'next' },
        { id: 'R-101-E03', from: 'R-101-P2', to: 'R-101-P3', relation: 'next' },
        { id: 'R-101-E04', from: 'R-101-P3', to: 'R-101-P4', relation: 'next' }
      ],
      evidence: [
        { id: 'R-101-V1', nodeId: 'R-101-P2', label: 'Implementation checkpoint accepted', observedAt: '2026-12-15T02:25:00Z', source: 'synthetic-ci', version: 1 },
        { id: 'R-101-V2', nodeId: 'R-101-P3', label: 'Verification readiness evidence', observedAt: '2026-12-15T06:40:00Z', source: 'synthetic-review', version: 2 }
      ],
      coverage: 'complete'
    },
    {
      id: 'R-102', title: 'Intake review', lifecycle: 'active',
      schedule: { original: '2026-12-21', current: '2026-12-21', coverage: 'complete', changes: [] },
      nodes: [
        { id: 'R-102-P1', kind: 'phase', label: 'Triage', state: 'next', plannedDate: '2026-12-21' }
      ],
      evidence: [
        { id: 'R-102-V1', nodeId: 'R-102-P1', label: 'Intake checklist verified', observedAt: '2026-12-15T03:00:00Z', source: 'synthetic-intake', version: 1 }
      ],
      coverage: 'complete'
    },
    {
      id: 'R-103', title: 'Partial coverage review', lifecycle: 'active',
      schedule: { original: '2026-12-28', current: '2026-12-28', coverage: 'partial', changes: [] },
      nodes: [], evidence: [], coverage: 'partial', limitations: ['source-partial']
    },
    {
      id: 'R-104', title: 'Unscheduled onboarding', lifecycle: 'active',
      schedule: { original: '2026-12-29', current: '2026-12-29', coverage: 'complete', changes: [] },
      nodes: [
        { id: 'R-104-P1', kind: 'phase', label: 'Pilot readiness', state: 'next' }
      ],
      evidence: [], coverage: 'complete'
    },
    {
      id: 'R-105', title: 'Legacy release retired', lifecycle: 'completed',
      schedule: {
        original: '2026-12-05', current: '2026-12-12', coverage: 'complete',
        changes: [{ prior: '2026-12-05', next: '2026-12-12', occurredAt: '2026-12-10T08:00:00Z' }]
      },
      nodes: [
        { id: 'R-105-P1', kind: 'phase', label: 'Design', state: 'done', plannedDate: '2026-12-05' },
        { id: 'R-105-P2', kind: 'phase', label: 'Release', state: 'done', plannedDate: '2026-12-12' }
      ],
      evidence: [
        { id: 'R-105-V1', nodeId: 'R-105-P2', label: 'Completion acceptance', observedAt: '2026-12-12T07:00:00Z', source: 'synthetic-ops', version: 1 }
      ],
      coverage: 'complete'
    },
    {
      id: 'R-106', title: 'Quarterly access review', lifecycle: 'completed',
      schedule: { original: '2026-12-08', current: '2026-12-08', coverage: 'complete', changes: [] },
      nodes: [{ id: 'R-106-P1', kind: 'phase', label: 'Attestation', state: 'done', plannedDate: '2026-12-08' }],
      evidence: [], coverage: 'complete'
    },
    {
      id: 'R-107', title: 'Awaiting approval', lifecycle: 'active',
      schedule: { original: '2026-12-30', current: '2026-12-30', coverage: 'complete', changes: [] },
      nodes: [
        { id: 'R-107-P1', kind: 'phase', label: 'Discovery', state: 'done', plannedDate: '2026-12-12' },
        { id: 'R-107-P2', kind: 'phase', label: 'Approval board', state: 'current' }
      ],
      evidence: [], coverage: 'complete'
    },
    {
      id: 'R-108', title: 'Warehouse cutover', lifecycle: 'active',
      schedule: { original: '2027-01-05', current: '2027-01-05', coverage: 'complete', changes: [] },
      nodes: [{ id: 'R-108-P1', kind: 'phase', label: 'Parallel run', state: 'next', plannedDate: '2027-01-05' }],
      evidence: [], coverage: 'complete'
    },
    {
      id: 'R-109', title: 'Billing migration', lifecycle: 'active',
      schedule: { original: '2027-01-08', current: '2027-01-08', coverage: 'complete', changes: [] },
      nodes: [{ id: 'R-109-P1', kind: 'phase', label: 'Reconciliation', state: 'next', plannedDate: '2027-01-08' }],
      evidence: [], coverage: 'complete'
    },
    {
      id: 'R-110', title: 'Partner onboarding', lifecycle: 'active',
      schedule: { original: '2027-01-12', current: '2027-01-12', coverage: 'complete', changes: [] },
      nodes: [{ id: 'R-110-P1', kind: 'phase', label: 'Enablement', state: 'next', plannedDate: '2027-01-12' }],
      evidence: [], coverage: 'complete'
    }
  ];
}

// Frozen large synthetic world for #68b timeline paging: 498 active + 500
// completed authorized records for A, plus 3 records hidden from A (LH-*)
// authorized only for B. The default small world stays unchanged.
function initialLargeRecords() {
  const records = [];
  for (let index = 1; index <= 498; index += 1) {
    const suffix = String(index).padStart(4, '0');
    const id = 'LA-' + suffix;
    const partial = index === 498;
    const rescheduled = index % 100 === 0 || index === 1;
    const changes = rescheduled
      ? [{ prior: '2027-01-05', next: '2027-01-07', occurredAt: INSTANT_3 }]
      : [];
    const nodes = partial ? [] : index === 1
      ? [
          { id: id + '-P1', kind: 'phase', label: 'Design', state: 'done', plannedDate: '2027-01-01' },
          { id: id + '-P2', kind: 'phase', label: 'Implementation', state: 'next', plannedDate: '2027-01-05' }
        ]
      : [{ id: id + '-P1', kind: 'phase', label: 'Phase ' + suffix, state: 'later', plannedDate: '2027-01-05' }];
    records.push({
      id,
      title: 'Active synthetic record ' + suffix,
      lifecycle: 'active',
      schedule: {
        original: '2027-01-05',
        current: rescheduled ? '2027-01-07' : '2027-01-05',
        coverage: partial ? 'partial' : 'complete',
        changes
      },
      nodes,
      evidence: index === 1
        ? [{ id: id + '-V1', nodeId: id + '-P1', label: 'Synthetic large-world checkpoint', observedAt: INSTANT_1, source: 'synthetic-large', version: 1 }]
        : [],
      coverage: partial ? 'partial' : 'complete',
      ...(partial ? { limitations: ['source-partial'] } : {})
    });
  }
  for (let index = 1; index <= 500; index += 1) {
    const suffix = String(index).padStart(4, '0');
    const id = 'LC-' + suffix;
    const rescheduled = index % 100 === 0;
    records.push({
      id,
      title: 'Completed synthetic record ' + suffix,
      lifecycle: 'completed',
      schedule: {
        original: '2026-12-20',
        current: rescheduled ? '2026-12-22' : '2026-12-20',
        coverage: 'complete',
        changes: rescheduled
          ? [{ prior: '2026-12-20', next: '2026-12-22', occurredAt: INSTANT_2 }]
          : []
      },
      nodes: [{ id: id + '-P1', kind: 'phase', label: 'Delivered ' + suffix, state: 'done', plannedDate: '2026-12-20' }],
      evidence: [],
      coverage: 'complete'
    });
  }
  for (let index = 1; index <= 3; index += 1) {
    const suffix = String(index).padStart(3, '0');
    const id = 'LH-' + suffix;
    records.push({
      id,
      title: 'Hidden synthetic record ' + suffix,
      lifecycle: 'active',
      schedule: { original: '2027-02-01', current: '2027-02-01', coverage: 'complete', changes: [] },
      nodes: [{ id: id + '-P1', kind: 'phase', label: 'Hidden phase ' + suffix, state: 'next', plannedDate: '2027-02-01' }],
      evidence: [],
      coverage: 'complete'
    });
  }
  return records;
}

const initialGrants = () => ({
  A: new Set(['R-101', 'R-103', 'R-104', 'R-105', 'R-107', 'R-108', 'R-109', 'R-110']),
  B: new Set(['R-102', 'R-106'])
});

function largeGrants(records) {
  return {
    A: new Set(records.filter(record => record.id.startsWith('LA-') || record.id.startsWith('LC-')).map(record => record.id)),
    B: new Set(records.filter(record => record.id.startsWith('LH-')).map(record => record.id))
  };
}

export function timelineFixture() {
  let records = initialRecords();
  let grants = initialGrants();
  let coverage = 'complete';
  let revision = 1;
  let clockOffset = 0;
  let world = 'small';
  const listeners = new Set();
  const stats = { reads: 0, queryReads: 0, controlCalls: 0 };

  function emit(event) {
    for (const listener of [...listeners]) {
      try { listener(event); } catch { /* One fixture listener cannot block others. */ }
    }
  }
  // Only authorization generation changes bump this fence. Content updates
  // (visible or hidden) are detected by the pager's full authorized baseline
  // comparison, not by the authorization revision.
  function bumpAuth() { revision += 1; }

  function readTimeline(subject, request = {}) {
    stats.reads += 1;
    const allowed = grants[subject];
    if (!allowed || allowed.size === 0) return { status: 'unavailable' };
    const requirementId = typeof request.requirementId === 'string' ? request.requirementId : undefined;
    const lifecycle = request.lifecycle === 'completed' ? 'completed' : 'active';
    // A partial coverage world returns an empty completed slice without any
    // claim that no completed requirements exist.
    const effectiveCoverage = coverage;
    const sourceRecords = effectiveCoverage !== 'complete' && lifecycle === 'completed' && requirementId === undefined
      ? []
      : records;
    // Trusted composition applies mayRead before projection/filtering. The
    // source returns the committed snapshot; it never receives the caller's
    // identity as authority beyond selecting the committed world.
    return {
      status: 'ok',
      businessTimeZone: 'Asia/Singapore',
      coverage: effectiveCoverage,
      limitations: effectiveCoverage === 'partial' ? ['source-partial'] : effectiveCoverage === 'unknown' ? ['source-unknown'] : [],
      records: sourceRecords
    };
  }

  // Trusted query port used only by the synthetic browser bridge. It mirrors
  // the real runtime authorization check (subject grant before delivering).
  function readAuthorizedTimeline(subject, request = {}) {
    stats.queryReads += 1;
    const allowed = grants[subject];
    if (!allowed || allowed.size === 0) return { status: 'unavailable' };
    const requirementId = typeof request.requirementId === 'string' ? request.requirementId : undefined;
    if (requirementId !== undefined && !allowed.has(requirementId)) return { status: 'unavailable' };
    const lifecycle = request.lifecycle === 'completed' ? 'completed' : 'active';
    const effectiveCoverage = coverage;
    let selected = records.filter(record => requirementId !== undefined ? record.id === requirementId : record.lifecycle === lifecycle);
    selected = selected.filter(record => allowed.has(record.id));
    if (effectiveCoverage !== 'complete' && lifecycle === 'completed' && requirementId === undefined) selected = [];
    return {
      status: 'ok',
      scope: requirementId !== undefined ? 'requirement' : lifecycle,
      businessTimeZone: 'Asia/Singapore',
      coverage: effectiveCoverage,
      limitations: effectiveCoverage === 'partial' ? ['source-partial'] : effectiveCoverage === 'unknown' ? ['source-unknown'] : [],
      records: selected
    };
  }

  const ports = {
    access: {
      mayRead(subject, requirementId) {
        return grants[subject]?.has(requirementId) === true;
      },
      contextRevision(subject) {
        return 'timeline-fixture:' + revision + ':' + (grants[subject]?.size ?? -1);
      }
    },
    source: {
      listIds() {
        if (!grants.A && !grants.B) return { status: 'unavailable' };
        return { ids: records.map(record => record.id), coverage: coverage === 'complete' ? 'complete' : 'unknown' };
      },
      find(id) {
        const record = records.find(item => item.id === id);
        if (!record) return undefined;
        return { id: record.id, title: record.title, plannedDate: record.schedule.current };
      }
    },
    timeline: {
      authorize(subject) {
        return (grants[subject]?.size ?? 0) > 0;
      },
      read(subject, request) {
        // Trusted composition filters by mayRead; the source returns the
        // committed snapshot of the fixture world. Revoked subjects receive
        // unavailable rather than an empty complete projection.
        if (!grants[subject] || grants[subject].size === 0) return { status: 'unavailable' };
        return readTimeline(subject, request);
      }
    },
    clock: () => Date.now() + clockOffset,
    businessTimeZone: 'Asia/Singapore'
  };

  return {
    ports,
    readAuthorizedTimeline,
    stats,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    control(action, payload = {}) {
      stats.controlCalls += 1;
      if (action === 'reset') {
        records = initialRecords();
        grants = initialGrants();
        coverage = 'complete';
        clockOffset = 0;
        world = 'small';
        bumpAuth();
        emit({ type: 'changed', subject: 'A' });
        emit({ type: 'changed', subject: 'B' });
        return { ok: true };
      }
      if (action === 'world') {
        if (payload.name === 'large') {
          records = initialLargeRecords();
          grants = largeGrants(records);
          world = 'large';
        } else {
          records = initialRecords();
          grants = initialGrants();
          world = 'small';
        }
        coverage = 'complete';
        clockOffset = 0;
        bumpAuth();
        emit({ type: 'changed', subject: 'A' });
        emit({ type: 'changed', subject: 'B' });
        return { ok: true, world: payload.name === 'large' ? 'large' : 'small' };
      }
      if (action === 'advanceClock') {
        const ms = typeof payload.ms === 'number' && Number.isFinite(payload.ms) ? payload.ms : 0;
        clockOffset += ms;
        return { ok: true, offsetMs: clockOffset };
      }
      if (action === 'revoke') {
        const subject = payload.subject === 'B' ? 'B' : 'A';
        if (grants[subject]) grants[subject] = new Set();
        bumpAuth();
        emit({ type: 'revoked', subject });
        return { ok: true };
      }
      if (action === 'grant') {
        const subject = payload.subject === 'B' ? 'B' : 'A';
        const all = world === 'large' ? largeGrants(records) : initialGrants();
        grants[subject] = new Set(all[subject]);
        bumpAuth();
        emit({ type: 'changed', subject });
        return { ok: true };
      }
      if (action === 'coverage') {
        coverage = payload.value === 'partial' || payload.value === 'unknown' ? payload.value : 'complete';
        emit({ type: 'changed', subject: payload.subject === 'B' ? 'B' : 'A' });
        return { ok: true, coverage };
      }
      if (action === 'update') {
        const record = records.find(item => item.id === payload.id);
        if (!record) return { ok: false };
        if (typeof payload.title === 'string' && payload.title.length > 0) record.title = payload.title;
        if (typeof payload.current === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.current) &&
            payload.current !== record.schedule.current) {
          const prior = record.schedule.current;
          record.schedule.current = payload.current;
          record.schedule.changes = [...record.schedule.changes, { prior, next: payload.current, occurredAt: INSTANT_3 }];
        }
        if (payload.silent !== true) {
          emit({ type: 'changed', subject: 'A' });
          emit({ type: 'changed', subject: 'B' });
        }
        return { ok: true };
      }
      return { ok: false };
    }
  };
}

export const timelineInitial = Object.freeze({ INSTANT_1, INSTANT_2, INSTANT_3 });
