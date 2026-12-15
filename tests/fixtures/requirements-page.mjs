// Public synthetic M3 #62 inputs. The integration assertions keep their
// independent expected pages/ordering separately; this module only supplies
// raw source records (including hidden attributes and unauthorized records)
// and controllable synthetic grants, data changes and source revision.

const recordsSeed = [
  { id: 'R-101', title: 'Hidden rehearsal', plannedDate: '2026-12-01', internalNote: 'restricted hidden note R-101', rank: -100 },
  { id: 'R-102', title: 'Hidden triage', plannedDate: '2026-12-16', internalNote: 'restricted hidden note R-102', rank: -99 },
  { id: 'R-103', title: 'Hidden review', plannedDate: '2026-12-10', internalNote: 'restricted hidden note R-103', rank: -98 },
  { id: 'R-301', title: 'Board secret', plannedDate: '2026-12-14', internalNote: 'restricted board note', rank: -50 },
  { id: 'R-207', title: 'Eta triage', plannedDate: '2026-12-19', internalNote: 'note R-207', rank: 17 },
  { id: 'R-214', title: 'Release checkpoint', plannedDate: '2026-12-17', internalNote: 'note R-214', rank: 24 },
  { id: 'R-202', title: 'Beta triage', plannedDate: '2026-12-16', internalNote: 'note R-202', rank: 12 },
  { id: 'R-210', title: 'Kappa triage', plannedDate: '2026-12-20', internalNote: 'note R-210', rank: 20 },
  { id: 'R-209', title: 'Iota review', plannedDate: '2026-12-18', internalNote: 'note R-209', rank: 19 },
  { id: 'R-201', title: 'Alpha intake', plannedDate: '2026-12-18', internalNote: 'note R-201', rank: 11 },
  { id: 'R-206', title: 'Zeta review', plannedDate: '2026-12-16', internalNote: 'note R-206', rank: 16 },
  { id: 'R-213', title: 'Nu intake', plannedDate: '2026-12-21', internalNote: 'note R-213', rank: 23 },
  { id: 'R-204', title: 'Delta triage', plannedDate: '2026-12-15', internalNote: 'note R-204', rank: 14 },
  { id: 'R-212', title: 'Mu review', plannedDate: '2026-12-19', internalNote: 'note R-212', rank: 22 },
  { id: 'R-205', title: 'Release checkpoint', plannedDate: '2026-12-20', internalNote: 'note R-205', rank: 15 },
  { id: 'R-211', title: 'Lambda audit', plannedDate: '2026-12-15', internalNote: 'note R-211', rank: 21 },
  { id: 'R-203', title: 'Gamma review', plannedDate: '2026-12-18', internalNote: 'note R-203', rank: 13 },
  { id: 'R-208', title: 'Theta audit', plannedDate: '2026-12-17', internalNote: 'note R-208', rank: 18 }
];

const grantsSeed = {
  A: [
    'R-201', 'R-202', 'R-203', 'R-204', 'R-205', 'R-206', 'R-207',
    'R-208', 'R-209', 'R-210', 'R-211', 'R-212', 'R-213', 'R-214'
  ],
  B: ['R-202', 'R-204', 'R-301']
};

export function requirementsPageFixture(options = {}) {
  const records = new Map(recordsSeed.map(record => [record.id, { ...record }]));
  const grants = new Map(Object.entries(grantsSeed).map(([subject, ids]) => [subject, new Set(ids)]));
  const revisions = new Map(Object.keys(grantsSeed).map(subject => [subject, 1]));
  let coverage = options.coverage ?? 'complete';
  let sourceRevision = options.sourceRevision ?? 1;
  const stats = { listCalls: 0, findCalls: [], mayReadCalls: 0, revisionCalls: 0 };
  const allowedDestination = options.allowedDestination;
  const allowedScope = options.allowedScope;
  const contextBound = options.contextBound === true;

  function contextAllowed(context) {
    if (!contextBound) return true;
    return !!context && context.destination === allowedDestination && context.scope === allowedScope;
  }

  const access = {
    mayRead(subject, requirementId, context) {
      stats.mayReadCalls += 1;
      if (!contextAllowed(context)) return false;
      return grants.get(subject)?.has(requirementId) === true;
    },
    contextRevision(subject, context) {
      stats.revisionCalls += 1;
      if (!contextAllowed(context)) return 0;
      return revisions.get(subject) ?? 0;
    }
  };
  if (options.exposeRevision === false) delete access.contextRevision;

  const source = {
    // Synthetic source-level revision. It advances on every underlying change,
    // including hidden-only changes, and is supplied for test observability.
    revision: () => sourceRevision,
    listIds() {
      stats.listCalls += 1;
      return { ids: [...records.keys()], coverage };
    },
    find(id) {
      stats.findCalls.push(id);
      const record = records.get(id);
      return record ? { ...record } : undefined;
    }
  };

  return {
    access,
    source,
    grants,
    revisions,
    stats,
    revision: () => sourceRevision,
    bumpSourceRevision() {
      sourceRevision += 1;
    },
    setRecord(id, patch) {
      const record = records.get(id);
      if (!record) throw new RangeError('Unknown synthetic record ' + id);
      Object.assign(record, patch);
      sourceRevision += 1;
    },
    addRecord(record) {
      if (records.has(record.id)) throw new RangeError('Duplicate synthetic record ' + record.id);
      records.set(record.id, { internalNote: 'fixture-only', rank: 0, ...record });
      sourceRevision += 1;
    },
    removeRecord(id) {
      if (records.delete(id)) sourceRevision += 1;
    },
    grant(subject, id) {
      let set = grants.get(subject);
      if (!set) {
        set = new Set();
        grants.set(subject, set);
      }
      if (!set.has(id)) {
        set.add(id);
        revisions.set(subject, (revisions.get(subject) ?? 0) + 1);
        sourceRevision += 1;
      }
    },
    revoke(subject, id) {
      const set = grants.get(subject);
      if (set?.delete(id)) {
        revisions.set(subject, (revisions.get(subject) ?? 0) + 1);
        sourceRevision += 1;
      }
    },
    setCoverage(value) {
      coverage = value;
      sourceRevision += 1;
    }
  };
}
