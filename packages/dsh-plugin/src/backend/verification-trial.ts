import type { NextGenEvent, NextGenSourceSnapshot } from '@worknerve/contracts/nextgen';
import { cedarBaseline, type builtinNextGenRevisions } from './nextgen-synthetic.ts';

type Revision = typeof builtinNextGenRevisions[number];
const instant = (time: string) => '2026-12-15T' + time + ':00+08:00';

// Two independently replayable synthetic publishers. Neither feed names a
// WorkNerve source, task, outcome group or predecessor. The trial assembly
// binds the reader and the approved jobs, never a display name in a record.
function pipelineA(revision: Revision) {
  return {
    available: revision !== 3,
    through: instant(revision === 4 ? '11:15' : revision === 1 ? '10:30' : '10:45'),
    runs: [
      { job: 17, number: 51, at: '10:30', result: 'FAIL', build: 'K1', env: 'staging' },
      ...(revision >= 2 ? [{ job: 24, number: 51, at: '10:44', result: 'PASS', build: 'K1', env: 'staging' }] : []),
      ...(revision === 4 ? [{ job: 17, number: 52, at: '11:15', result: 'PASS', build: 'K1', env: 'staging' }] : [])
    ]
  };
}

function pipelineB(revision: Revision) {
  return {
    observedAt: instant(['10:30', '10:45', '11:00', '11:15'][revision - 1]),
    checks: revision === 1 ? [] : [
      { suite: 'restore', attempt: '51', ended: instant('10:45'), verdict: 'ok', stage: 'staging', artifact: 'K1' }
    ]
  };
}

const requirementId = 'R-101', phaseId = 'PH-101-3', objectId = 'T-101-3-1';
function run(source: string, targetId: string, attemptId: string, at: string,
  environment: string, version: string, passed: boolean): NextGenEvent {
  const id = ['run', source, phaseId, objectId, targetId, attemptId].map(encodeURIComponent).join(':');
  return { id, requirementId, phaseId, objectId, source, targetId, attemptId, at, environment, version,
    type: passed ? 'test-passed' : 'test-failed',
    label: (targetId === 'rollback' ? '回退检查' : '签名检查') + (passed ? '通过' : '未通过') };
}

/** Same complete-observation path as the built-in portfolio. No schedule
 * reader or browser command can supply a run or change this mapping. */
export function verificationTrial(revision: Revision): NextGenSourceSnapshot {
  const base = cedarBaseline('zhou');
  const a = pipelineA(revision), b = pipelineB(revision);
  const events = [...base.events];
  for (const row of a.runs) {
    if (![17, 24].includes(row.job) || !['PASS', 'FAIL'].includes(row.result)) throw Error('Unrecognized check');
    events.push(run('pipeline-a', row.job === 17 ? 'rollback' : 'signature', String(row.number),
      instant(row.at), row.env, row.build, row.result === 'PASS'));
  }
  for (const row of b.checks) {
    if (row.suite !== 'restore' || !['ok', 'failed'].includes(row.verdict)) throw Error('Unrecognized check');
    events.push(run('pipeline-b', 'rollback', row.attempt, row.ended, row.stage, row.artifact, row.verdict === 'ok'));
  }
  const [requirement] = base.requirements;
  const phases = requirement.phases.map(p => ({ ...p, tasks: p.tasks.map(t => {
    if (t.id === objectId) return { ...t, title: 'Verification · 上线前验证', state: 'done' as const, actualDate: '2026-12-15' };
    if (t.id === 'T-101-2-1') return { ...t, state: 'done' as const, actualDate: '2026-12-15' };
    return t;
  }) }));
  return { ...base, sourceRevision: revision, observedAt: b.observedAt, requirements: [{ ...requirement, phases }],
    testSources: [
      { source: 'pipeline-a', observedAt: a.through, state: a.available ? 'current' : 'disconnected' },
      { source: 'pipeline-b', observedAt: b.observedAt, state: 'current' }
    ], events };
}
