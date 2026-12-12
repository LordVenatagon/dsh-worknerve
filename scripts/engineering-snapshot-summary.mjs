import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const identifier = /^[A-Z][A-Z0-9-]{1,79}$/;
const commitSha = /^[a-f0-9]{40}$/;
const utcTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

function registeredProgress(stage, health) {
  if (health !== 'current' || !Number.isSafeInteger(stage.scope) || stage.scope <= 0
    || !Number.isSafeInteger(stage.confirmedAccepted) || stage.confirmedAccepted < 0
    || stage.confirmedAccepted > stage.scope) return 'Unknown';
  const expectedPercent = Math.round(stage.confirmedAccepted * 1000 / stage.scope) / 10;
  const complete = stage.confirmedAccepted === stage.scope;
  if (stage.percent !== expectedPercent
    || ('registeredScopeComplete' in stage && stage.registeredScopeComplete !== complete)) return 'Unknown';
  return `${stage.confirmedAccepted}/${stage.scope}`;
}

function reviewQuestion(stage, progress, settled) {
  if (progress === 'Unknown') return 'Reconcile sources and missing scope with the original objective.';
  if (!Array.isArray(stage.requires) || stage.requires.some(id => !settled.has(id))) {
    return 'Recheck upstream evidence and affected dependents before relying on this work.';
  }
  if (stage.confirmedAccepted < stage.scope) {
    return 'Check deliveries, missing evidence and blockers on existing work first.';
  }
  return 'Check for omitted obligations, independent handover and the maintainer decision.';
}

export function renderSummary(snapshot, readStatus = 'Unknown') {
  const lines = [
    '## Engineering snapshot',
    '',
    'Formal stage exit and downstream execution authorization are unconfirmed by this report.',
    '',
    'For the evidence from this run, open `engineering-snapshot.json` in its `engineering-snapshot` artifact.',
    'For current status, check the latest default-branch run for newer failures, compare the authority commit',
    'with current main, and check the generation time. Treat evidence older than 14 hours as stale.',
    '',
  ];
  if (snapshot?.schemaVersion !== 1) {
    return [...lines, `Snapshot evidence — ${readStatus}.`, ''].join('\n');
  }
  const { generatedAt, authorityCommit, baselineId } = snapshot;
  const validTime = typeof generatedAt === 'string' && utcTimestamp.test(generatedAt)
    && Number.isFinite(Date.parse(generatedAt));
  const validCommit = typeof authorityCommit === 'string' && commitSha.test(authorityCommit);
  const validBaseline = typeof baselineId === 'string' && identifier.test(baselineId);
  const provenanceValid = validTime && validCommit && validBaseline;
  const reportedHealth = ['current', 'partial', 'missing'].includes(snapshot.dataHealth)
    ? snapshot.dataHealth : 'unknown';
  lines.push(
    `Generated at — ${validTime ? generatedAt : 'Unknown'}.`,
    `Authority commit — ${validCommit ? `\`${authorityCommit}\`` : 'Unknown'}.`,
    `Baseline — ${validBaseline ? baselineId : 'Unknown'}.`,
    `Snapshot data health at collection — ${reportedHealth === 'current' ? 'complete' : reportedHealth}.`,
    '',
  );
  const stages = Array.isArray(snapshot.stages) ? snapshot.stages.filter((stage) => (
    typeof stage?.id === 'string' && identifier.test(stage.id)
  )) : [];
  if (stages.length === 0 || stages.length !== snapshot.stages.length
    || new Set(stages.map((stage) => stage.id)).size !== stages.length) {
    return [...lines, 'Registered capability progress — Unknown.', ''].join('\n');
  }
  const health = provenanceValid ? reportedHealth : 'unknown';
  const progress = new Map(stages.map(stage => [stage.id, registeredProgress(stage, health)]));
  // Only choose the next question. A full count never certifies an upstream stage.
  const settled = new Set();
  let previousSize;
  do {
    previousSize = settled.size;
    for (const stage of stages) {
      if (progress.get(stage.id) !== 'Unknown' && stage.scope === stage.confirmedAccepted
        && Array.isArray(stage.requires) && stage.requires.every(id => settled.has(id))) {
        settled.add(stage.id);
      }
    }
  } while (previousSize !== settled.size);
  lines.push('| Stage | Registered capabilities accepted | Coordinator follow-up |', '| --- | --- | --- |');
  for (const stage of stages) {
    const count = progress.get(stage.id);
    lines.push(`| ${stage.id} | ${count} | ${reviewQuestion(stage, count, settled)} |`);
  }
  return [...lines, ''].join('\n');
}

function readSummary(path) {
  let snapshot;
  try {
    snapshot = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return renderSummary(null, error.code === 'ENOENT' ? 'Missing' : 'Unreadable');
  }
  return renderSummary(snapshot);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const summary = readSummary(process.argv[2] ?? 'engineering-snapshot.json');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  else process.stdout.write(summary);
}
