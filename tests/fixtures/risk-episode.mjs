// Public synthetic fixture for the REQ-050 deployment risk episode slice (#67).
// Only synthetic identifiers, fixed dates/times and policy data. Expectations
// live in the integration test and are derived independently from the task
// sample, not from production output.

import * as source from './source-isolation.mjs';

export { REQ050 } from './source-isolation.mjs';

// Fixed synthetic evaluation clock on 2026-12-15 (Asia/Singapore, +08:00).
export function fixedAt(hhmm, seconds = 0) {
  return '2026-12-15T' + hhmm + ':' + String(seconds).padStart(2, '0') + '+08:00';
}

export function fixedIso(hhmm, seconds = 0) {
  return new Date(Date.parse(fixedAt(hhmm, seconds))).toISOString();
}

export const T = Object.freeze({
  t1000: fixedAt('10:00'),
  t1000Iso: fixedIso('10:00'),
  t1000Page2: fixedAt('10:00', 1),
  t1000Page2Iso: fixedIso('10:00', 1),
  t1005: fixedAt('10:05'),
  t1005Iso: fixedIso('10:05'),
  t1010: fixedAt('10:10'),
  t1010Iso: fixedIso('10:10'),
  t1015: fixedAt('10:15'),
  t1015Iso: fixedIso('10:15'),
  t1020: fixedAt('10:20'),
  t1020Iso: fixedIso('10:20'),
  t1025: fixedAt('10:25'),
  t1025Iso: fixedIso('10:25'),
  t1030: fixedAt('10:30'),
  t1030Iso: fixedIso('10:30'),
  t1032: fixedAt('10:32'),
  t1032Iso: fixedIso('10:32'),
  t1035: fixedAt('10:35'),
  t1035Iso: fixedIso('10:35'),
  t1040: fixedAt('10:40'),
  t1040Iso: fixedIso('10:40'),
  t1041: fixedAt('10:41'),
  t1041Iso: fixedIso('10:41'),
  t1045: fixedAt('10:45'),
  t1045Iso: fixedIso('10:45'),
  t1050: fixedAt('10:50'),
  t1050Iso: fixedIso('10:50'),
  t1100: fixedAt('11:00'),
  t1100Iso: fixedIso('11:00'),
  t1110: fixedAt('11:10'),
  t1110Iso: fixedIso('11:10'),
  t1115: fixedAt('11:15'),
  t1115Iso: fixedIso('11:15'),
  t1120: fixedAt('11:20'),
  t1120Iso: fixedIso('11:20'),
  t1125: fixedAt('11:25'),
  t1125Iso: fixedIso('11:25'),
  t1130: fixedAt('11:30'),
  t1130Iso: fixedIso('11:30')
});

export const RUN = Object.freeze({
  dep7Running6: source.deploymentRun('DEP-7', 'running', 6, '2026-12-15T09:55:00+08:00'),
  dep7Failed7: source.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
  dep7Running8: source.deploymentRun('DEP-7', 'running', 8, '2026-12-15T10:05:00+08:00'),
  dep7Failed9: source.deploymentRun('DEP-7', 'failed', 9, '2026-12-15T10:10:00+08:00'),
  dep7Succeeded8: source.deploymentRun('DEP-7', 'succeeded', 8, '2026-12-15T10:20:00+08:00'),
  dep7Running10At1025: source.deploymentRun('DEP-7', 'running', 10, '2026-12-15T10:25:00+08:00'),
  dep7Running10At1045: source.deploymentRun('DEP-7', 'running', 10, '2026-12-15T10:45:00+08:00'),
  dep7Failed11At1100: source.deploymentRun('DEP-7', 'failed', 11, '2026-12-15T11:00:00+08:00'),
  dep8Failed1: source.deploymentRun('DEP-8', 'failed', 1, '2026-12-15T10:00:00+08:00'),
  dep8Succeeded2: source.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00'),
  dep8Recovered2: source.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T10:10:00+08:00'),
  dep9Succeeded1: source.deploymentRun('DEP-9', 'succeeded', 1, '2026-12-15T09:50:00+08:00')
});

export function twoPageRead({ page1, page2 }) {
  return {
    status: 'ok',
    pages: [source.deploymentPage1(page1), source.deploymentPage2(page2)]
  };
}

// First live read at 10:00: DEP-7 running v6 -> failed v7, DEP-8 succeeded v2.
// Ordinary pagination without consistency token: #66 commits only approved
// positive groups as partial, parent cursor stays at the generation baseline.
export function firstFailureRead() {
  return source.deploymentOkReadUnit();
}

export function retryRunningRead() {
  return twoPageRead({
    page1: { observedAt: T.t1005, items: [RUN.dep7Running8] },
    page2: { observedAt: T.t1005, items: [RUN.dep9Succeeded1] }
  });
}

export function retryFailedRead() {
  return twoPageRead({
    page1: { observedAt: T.t1010, items: [RUN.dep7Failed9] },
    page2: { observedAt: T.t1010, items: [RUN.dep9Succeeded1] }
  });
}

export function recoveryRead() {
  return twoPageRead({
    page1: { observedAt: T.t1020, items: [RUN.dep7Succeeded8] },
    page2: { observedAt: T.t1020, items: [RUN.dep9Succeeded1] }
  });
}

// Fresh authorized generation baseline after revoke+regrant, containing only
// the already committed latest facts (same versions/statuses => duplicates).
export function freshBaselineRead() {
  return twoPageRead({
    page1: { observedAt: T.t1041, items: [RUN.dep7Failed7] },
    page2: { observedAt: T.t1041, items: [RUN.dep8Succeeded2] }
  });
}

export function newFailureAfterRecoveryRead() {
  return twoPageRead({
    page1: { observedAt: T.t1040, items: [source.deploymentRun('DEP-7', 'failed', 9, '2026-12-15T10:40:00+08:00')] },
    page2: { observedAt: T.t1040, items: [RUN.dep9Succeeded1] }
  });
}

export function postRecoveryRunningRead() {
  return twoPageRead({
    page1: { observedAt: T.t1025, items: [RUN.dep7Running10At1025] },
    page2: { observedAt: T.t1025, items: [RUN.dep9Succeeded1] }
  });
}

export function newFailureRetryRunningRead() {
  return twoPageRead({
    page1: { observedAt: T.t1045, items: [RUN.dep7Running10At1045] },
    page2: { observedAt: T.t1045, items: [RUN.dep9Succeeded1] }
  });
}

export function secondFailureInNewCycleRead() {
  return twoPageRead({
    page1: { observedAt: T.t1100, items: [RUN.dep7Failed11At1100] },
    page2: { observedAt: T.t1100, items: [RUN.dep9Succeeded1] }
  });
}

export function twoTargetFailureRead() {
  return twoPageRead({
    page1: { observedAt: T.t1000, items: [RUN.dep7Running6] },
    page2: { observedAt: T.t1000, items: [RUN.dep7Failed7, RUN.dep8Failed1] }
  });
}

export function otherTargetRecoveryRead() {
  return twoPageRead({
    page1: { observedAt: T.t1010, items: [RUN.dep8Recovered2] },
    page2: { observedAt: T.t1010, items: [RUN.dep9Succeeded1] }
  });
}

export function onlyOtherTargetFailureRead() {
  return twoPageRead({
    page1: { observedAt: T.t1000, items: [RUN.dep8Failed1] },
    page2: { observedAt: T.t1000, items: [RUN.dep9Succeeded1] }
  });
}

export function deploymentCommandFor({ command, digest, generation = 2, expectedCursor = 'dep-c0:g2', mode = 'live', subject = 'A', readUnit }) {
  return source.deploymentCommand({
    subject,
    generation,
    mode,
    command,
    digest,
    expectedCursor,
    readUnit
  });
}
