// Public synthetic M3 #61 inputs. Assertions and expected visible outputs stay
// in the integration test; this module only supplies raw source records and
// mutable synthetic grants for the two-world and revocation cases.

const R101 = 'R-101';
const R102 = 'R-102';

function cloneGrants() {
  return new Map([
    ['A', {
      requirements: new Set([R101]),
      nodes: new Set(['R-101', 'R-101-P1', 'R-101-P2', 'R-101-P3', 'R-101-P4']),
      edges: new Set(['R-101-E01', 'R-101-E02', 'R-101-E03', 'R-101-E04']),
      evidence: new Set(['R-101-V1', 'R-101-V2']),
      deniedFields: new Set(),
      revision: 1
    }],
    ['B', {
      requirements: new Set([R102]),
      nodes: new Set(['R-102', 'R-102-P1']),
      edges: new Set(['R-102-E01']),
      evidence: new Set(['R-102-V1']),
      deniedFields: new Set(),
      revision: 1
    }],
    ['C', {
      requirements: new Set([R101]),
      nodes: new Set(['R-101', 'R-101-P1', 'R-101-P3', 'R-101-P4']),
      edges: new Set(['R-101-E01', 'R-101-E02', 'R-101-E03', 'R-101-E04']),
      evidence: new Set(['R-101-V1', 'R-101-V2']),
      deniedFields: new Set(),
      revision: 1
    }],
    ['D', {
      requirements: new Set([R101]),
      nodes: new Set(['R-101', 'R-101-P1', 'R-101-P2', 'R-101-P3', 'R-101-P4']),
      edges: new Set(['R-101-E01', 'R-101-E02', 'R-101-E03', 'R-101-E04']),
      evidence: new Set(['R-101-V1', 'R-101-V2']),
      deniedFields: new Set(['node:R-101-P3:plannedDate', 'evidence:R-101-V2:version']),
      revision: 1
    }]
  ]);
}

function r102Graph(version, coverage, ranks) {
  return {
    status: 'ok',
    version,
    coverage,
    nodes: [
      { id: 'R-102', kind: 'requirement', label: 'Intake review', plannedDate: '2026-12-21', rank: ranks[0] },
      { id: 'R-102-P1', kind: 'phase', label: 'Intake', state: 'current', plannedDate: '2026-12-21', rank: ranks[1] }
    ],
    edges: [
      { id: 'R-102-E01', from: 'R-102', to: 'R-102-P1', relation: 'has-phase', rank: ranks[2] }
    ],
    evidence: [
      {
        id: 'R-102-V1', nodeId: 'R-102-P1', label: 'Intake request recorded',
        observedAt: '2026-12-15T09:00:00+08:00', source: 'synthetic-intake', version: 1, rank: ranks[3]
      }
    ]
  };
}

function r101Graph(world, coverage) {
  const w1 = world === 'W1';
  const w3 = world === 'W3';
  const ranks = w1 ? [10, 20, 30, 40, 50, 11, 12] : [900, 800, 700, 600, 500, 450, 425];
  const nextDate = w3 ? '2026-12-31' : '2026-12-20';
  const evidenceVersion = w3 ? 99 : 1;
  const nodes = [
    { id: 'R-101', kind: 'requirement', label: 'Release preparation', plannedDate: '2026-12-18', rank: ranks[0], internalNote: 'fixture-only root note' },
    { id: 'R-101-P1', kind: 'phase', label: 'Design', state: 'done', plannedDate: '2026-12-10', rank: ranks[1] },
    { id: 'R-101-P2', kind: 'phase', label: 'Implementation', state: 'current', plannedDate: '2026-12-18', rank: ranks[2] },
    { id: 'R-101-P3', kind: 'phase', label: 'Verification', state: 'next', plannedDate: nextDate, rank: ranks[3] },
    { id: 'R-101-P4', kind: 'milestone', label: 'Release decision', state: 'later', plannedDate: '2026-12-22', rank: ranks[4] }
  ];
  const edges = [
    { id: 'R-101-E01', from: 'R-101', to: 'R-101-P1', relation: 'has-phase', rank: 101 },
    { id: 'R-101-E02', from: 'R-101-P1', to: 'R-101-P2', relation: 'next', rank: 102 },
    { id: 'R-101-E03', from: 'R-101-P2', to: 'R-101-P3', relation: 'next', rank: 103 },
    { id: 'R-101-E04', from: 'R-101-P3', to: 'R-101-P4', relation: 'next', rank: 104 }
  ];
  const evidence = [
    {
      id: 'R-101-V1', nodeId: 'R-101-P2', label: 'Implementation checkpoint accepted',
      observedAt: '2026-12-18T09:00:00+08:00', source: 'synthetic-ci', version: 1, rank: ranks[5]
    },
    {
      id: 'R-101-V2', nodeId: 'R-101-P3', label: 'Verification readiness evidence',
      observedAt: '2026-12-18T09:05:00+08:00', source: 'synthetic-ci', version: evidenceVersion, rank: ranks[6]
    }
  ];

  // W1 has one hidden node/edge/evidence item. W2 has forty hidden nodes/edges
  // and twenty hidden evidence items whose IDs/ranks sort before visible data.
  // None is authorized for A-D; visible projection/count/version must not move.
  const hiddenCount = world === 'W2' ? 40 : 1;
  for (let index = 0; index < hiddenCount; index += 1) {
    const suffix = String(index + 1).padStart(2, '0');
    const label = w1 ? 'Hidden production rehearsal' : world === 'W2' ? 'Hidden alternate rehearsal ' + index : 'Hidden production rehearsal';
    nodes.push({
      id: 'R-101-HIDDEN-' + suffix, kind: world === 'W2' && index === 0 ? 'task' : 'phase', label, state: 'later',
      plannedDate: world === 'W2' ? (index === 0 ? 'not-a-date' : '2026-12-09') : '2026-12-08',
      rank: index + 1, internalNote: 'hidden-only field'
    });
    edges.push({
      id: 'R-101-HIDDEN-E' + suffix, from: 'R-101', to: 'R-101-HIDDEN-' + suffix,
      relation: world === 'W2' && index === 0 ? 'depends-on' : 'has-phase', rank: index + 1
    });
  }
  const hiddenEvidenceCount = world === 'W2' ? 20 : 1;
  for (let index = 0; index < hiddenEvidenceCount; index += 1) {
    const suffix = String(index + 1).padStart(2, '0');
    evidence.push({
      id: 'R-101-HIDDEN-V' + suffix, nodeId: 'R-101-P2',
      label: w1 ? 'Hidden production evidence' : 'Hidden alternate evidence ' + index,
      observedAt: world === 'W2' && index === 0 ? 'not-a-time' : '2026-12-18T08:00:00+08:00',
      source: 'synthetic-restricted', version: world === 'W2' && index === 0 ? -1 : index + 1, rank: index + 1
    });
  }
  const version = w1 ? 41 : world === 'W2' ? 842 : 103;
  return { status: 'ok', version, coverage, nodes, edges, evidence };
}

export function contextGraphFixture(options = {}) {
  const world = options.world ?? 'W1';
  if (!['W1', 'W2', 'W3'].includes(world)) throw new RangeError('Unknown synthetic world');
  const coverage = options.coverage ?? 'complete';
  if (!['complete', 'partial', 'unknown'].includes(coverage)) throw new RangeError('Unknown coverage');
  const grants = cloneGrants();
  const stats = { versionCalls: 0, snapshotCalls: 0 };
  const allowedDestination = options.allowedDestination;
  const exposeRevision = options.exposeRevision !== false;

  function contextAllowed(context) {
    return allowedDestination === undefined ||
      (context && context.destination === allowedDestination && context.scope === 'demo');
  }

  const access = {
    mayRead(subject, requirementId, context) {
      const grant = grants.get(subject);
      return !!grant && contextAllowed(context) && grant.requirements.has(requirementId);
    },
    mayReadContext(subject, resource, context) {
      const grant = grants.get(subject);
      if (!grant || !contextAllowed(context) || !grant.requirements.has(resource.requirementId)) return false;
      switch (resource.kind) {
        case 'node': return grant.nodes.has(resource.nodeId);
        case 'node-field':
          return grant.nodes.has(resource.nodeId) &&
            !grant.deniedFields.has('node:' + resource.nodeId + ':' + resource.field);
        case 'edge': return grant.edges.has(resource.edgeId);
        case 'evidence': return grant.evidence.has(resource.evidenceId);
        case 'evidence-field':
          return grant.evidence.has(resource.evidenceId) &&
            !grant.deniedFields.has('evidence:' + resource.evidenceId + ':' + resource.field);
        default: return false;
      }
    }
  };
  if (exposeRevision) {
    access.contextRevision = subject => grants.get(subject)?.revision ?? 0;
  }

  const versionFor = requirementId => {
    if (requirementId === R101) return world === 'W1' ? 41 : world === 'W2' ? 842 : 103;
    if (requirementId === R102) return 200 + (world === 'W1' ? 0 : world === 'W2' ? 1 : 2);
    return undefined;
  };

  return {
    access,
    // The legacy requirements.read capability stays unavailable in this fixture;
    // #61 exercises the new bounded Context graph query through the same facade.
    source: {
      listIds: () => ({ status: 'unavailable' }),
      find: () => undefined
    },
    context: {
      version(requirementId) {
        stats.versionCalls += 1;
        const version = versionFor(requirementId);
        return version === undefined ? { status: 'unavailable' } : { status: 'ok', version };
      },
      snapshot(requirementId) {
        stats.snapshotCalls += 1;
        if (requirementId === R101) return r101Graph(world, coverage);
        if (requirementId === R102) return r102Graph(world === 'W1' ? 200 : 201, coverage, [1, 2, 3, 4]);
        return { status: 'unavailable' };
      }
    },
    grants,
    stats,
    revokeRequirement(subject, requirementId) {
      const grant = grants.get(subject);
      if (grant?.requirements.delete(requirementId)) grant.revision += 1;
    },
    grantRequirement(subject, requirementId) {
      const grant = grants.get(subject);
      if (grant && !grant.requirements.has(requirementId)) {
        grant.requirements.add(requirementId);
        grant.revision += 1;
      }
    },
    revokeEvidence(subject, evidenceId) {
      const grant = grants.get(subject);
      if (grant?.evidence.delete(evidenceId)) grant.revision += 1;
    }
  };
}
