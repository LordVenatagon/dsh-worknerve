import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Independently reviewed source anchors. Pin Git blobs, not checkout-specific CRLF.
const blobs = {
  README: '3e50c3fb621f1bbac9e52b7ff44892160c5f78b1',
  ENGINEERING: '6d98af5134a029d1e5e06491a6745166cf55213d',
  KERNELS: 'e0ec18d0b77a156233b51212c4b3e2b7c168e921',
  STRUCTURE: '0d7011ccc9aad234fba000743ae043e6da5e7711',
  WORKBENCH: 'dffa6c0f86efe54386deecb5ec8f3070fcb46311f406dec09ecf60a6f2648671',
};
const foundation = 'WN-M01-FOUNDATION';
const supplement = foundation + '-COVERAGE';
// The task adds observable browser states to J04. Reconcile edits before trusting a live snapshot.
export function matchesSupplement(body) {
  return typeof body === 'string' && createHash('sha256').update(body.replaceAll('\r\n', '\n')).digest('hex')
    === 'f77b9a73ecec72606c3b97a2083ff44184f92711e00db3dba1a68b0ae9580070';
}
// Existing PRs establish provenance. Neither pre-repair PR delivered the full supplement.
const partialPRs = [54, 56];
const requiredPRs = new Map([[foundation, [38, 39]], [supplement, [...partialPRs, 58]]]);
// Content pins for the obligations added after the first independent review: a
// non-empty anchor is not enough, the referenced line must state the requirement.
const anchorText = new Map([
  ['legacyOracle', '原独立 oracle'],
  ['atlasP2Original', '冻结 Atlas 原样及原 P2'],
  ['unsupportedVsEmpty', '未知能力返回 unsupported'],
  ['j05Evidence', 'oracleRef@version'],
  ['ciLeastPrivilege', 'least privilege'],
]);
// J04 C, lines 192–205. These are the stage edges only. H/ABI and #49 need separate decisions.
export const stageDependencies = Object.freeze({
  M01: Object.freeze([]), M2: Object.freeze(['M01']), M3: Object.freeze(['M2']), M4: Object.freeze(['M3']),
});
// A future trigger is a handoff, never a successful test for the current stage.
const followups = {
  executorAfterABI: ['Adapter / H4', 'M3–M4', 'accepted #10 ABI, isolation and separate authorization'],
  optionalTechnologies: ['relevant DD owner', 'M2–M3', 'applicable H/DP probe and demonstrated benefit'],
  desktop: ['DSH integration / DD09', 'Electron delivery', 'before using the desktop-specific path'],
  deliveryFence: ['Authorization / Transaction', '#49 and H1/H2', 'before real commit or delivery'],
  resume: ['maintainer', '#49', 'independent acceptance and explicit decision to resume'],
};
// Each group is a task outcome, with a distinct proof obligation per anchor.
// The right side of the reconciliation lives on the actual capability in engineering-control.json.
const groups = [
  [foundation, 37, 'original', {
    baseline: 128, workspace: 129, composition: 130, architecture: 131, continuity: 132, handover: 133,
  }],
  [supplement, 50, 'lifecycle', {
    effect: 151, cancellation: 171, acquisitionFailure: 171, releaseAndRestart: 171,
  }],
  [supplement, 50, 'protocol', {
    canonicalCodec: 150, exactRevision: 'KERNELS:184', resultFailure: 150, codecExamples: 150, schemaHash: 150,
  }],
  [supplement, 50, 'storage', {
    driver: 152, repository: 152, rollback: 152, reopen: 152,
  }],
  [supplement, 50, 'connection', {
    accessBoundary: 149, subjectIsolation: 171, unknownCoverage: 171, unsubscribe: 171,
    scopeOwner: 149, proofOwner: 149, fenceOwner: 149, guardOwner: 149,
    destination: 'WORKBENCH:jointDelivery', connectionGeneration: 'WORKBENCH:jointDelivery', boundedQueue: 'WORKBENCH:jointDelivery',
    unsupportedVsEmpty: 171,
  }],
  [supplement, 50, 'dependencies', {
    license: 'STRUCTURE:194', provenance: 'STRUCTURE:194', integrity: 'STRUCTURE:194',
    controlledScripts: 'STRUCTURE:194', cleanWindowsBuild: 173, uncachedExecution: 'STRUCTURE:209',
    strictPeerConflict: 'STRUCTURE:196', catalogDrift: 'STRUCTURE:196', undeclaredImport: 'STRUCTURE:196',
    cacheEquivalence: 'STRUCTURE:209', affectedCoverage: 'STRUCTURE:207',
    sharedRoots: 167, sealedIsolation: 167, validatorReferral: 167,
    ciLeastPrivilege: 135,
  }],
  [supplement, 50, 'browserAndHost', {
    browserLoading: 153, browserUnavailable: 153, browserCancel: 153, browserUnsubscribe: 153,
    browserIsolation: 153, hostSingleton: 'STRUCTURE:196',
  }],
  [supplement, 50, 'integration', {
    buildDecision: 147, importGuards: 148, browser: 153, host: 154, diagnostics: 155,
    cacheInvalidation: 'STRUCTURE:209', tooling: 173, ownership: 175, regression: 341,
    independentHandover: 159, omissionControl: 161, ownerPorts: 169, independentOracle: 334,
    originalEvidence: 159, newEvidence: 159, approvedDeferral: 159,
    legacyOracle: 132, atlasP2Original: 311, j05Evidence: 318,
  }],
  [supplement, 50, 'laterConditions', {
    executorAfterABI: 156, optionalTechnologies: 157, desktop: 139, deliveryFence: 149, resume: 161,
  }],
];

// Primary review entry per obligation, relative to the handover report. A generic
// link to any tracked file must not substitute for the corresponding consumer.
const reviewEntries = new Map([
  ['WN-M01-FOUNDATION.md', 'baseline continuity'],
  ['WN-M01-FOUNDATION.md', 'workspace composition architecture handover'],
  ['../../tests/foundation/runtime.test.ts', 'effect cancellation'],
  ['../../tests/integration/foundation-boundaries.test.mjs', 'acquisitionFailure releaseAndRestart'],
  ['../../tests/integration/canonical-rc02.test.mjs', 'canonicalCodec codecExamples'],
  ['../../tests/foundation/canonical.test.ts', 'exactRevision resultFailure schemaHash'],
  ['../../tests/foundation/runtime.test.ts', 'driver repository rollback reopen'],
  ['../../tests/integration/view.test.mjs', 'accessBoundary subjectIsolation unknownCoverage'],
  ['../../packages/worknerve/src/kernels/authorization/index.ts', 'scopeOwner proofOwner'],
  ['../../packages/worknerve/src/capabilities/view-sessions.ts', 'fenceOwner guardOwner'],
  ['../../tests/integration/foundation-boundaries.test.mjs', 'unsubscribe destination connectionGeneration boundedQueue'],
  ['../../pnpm-workspace.yaml', 'license provenance integrity controlledScripts'],
  ['../../package.json', 'cleanWindowsBuild uncachedExecution tooling'],
  ['../architecture/software/ENGINEERING.md', 'sharedRoots sealedIsolation validatorReferral'],
  ['../../pnpm-workspace.yaml', 'strictPeerConflict catalogDrift'],
  ['../../tests/architecture/structure.test.mjs', 'undeclaredImport'],
  ['../../nx.json', 'cacheEquivalence affectedCoverage'],
  ['../../tests/browser/foundation.spec.ts', 'browserLoading browserUnavailable browserCancel browserUnsubscribe browserIsolation'],
  ['../../tests/host/fixtures/dsh-foundation-client.ts', 'hostSingleton'],
  ['../../scripts/build.mjs', 'buildDecision importGuards'],
  ['../../tests/browser/foundation.spec.ts', 'browser diagnostics'],
  ['../../tests/host/dsh-foundation.mjs', 'host'],
  ['PROJECT-DESIGN-AUDIT.md', 'cacheInvalidation regression'],
  ['../../packages/worknerve/src/composition/index.ts', 'ownership ownerPorts'],
  ['../../verification/handover/m1-consumer.test.mjs', 'independentOracle independentHandover'],
  ['../../scripts/tests/design-coverage.test.mjs', 'omissionControl originalEvidence newEvidence approvedDeferral'],
  ['../architecture/software/ENGINEERING.md', 'desktop'],
  ['../architecture/software/ENGINEERING.md', 'deliveryFence resume'],
  ['../architecture/software/STRUCTURE.md', 'executorAfterABI optionalTechnologies'],
  ['../../tests/architecture/frozen-assets.test.mjs', 'legacyOracle atlasP2Original'],
  ['../../tests/architecture/workflow-policy.test.mjs', 'ciLeastPrivilege'],
  ['../../scripts/tests/m1-j05-evidence.test.mjs', 'j05Evidence'],
  ['../../tests/integration/view.test.mjs', 'unsupportedVsEmpty'],
].flatMap(([file, ids]) => ids.split(' ').map(id => [id, file])));

const readDesign = name => readFileSync(new URL('../docs/architecture/software/' + name + '.md', import.meta.url), 'utf8');

export function checkCoverage(registry, read = readDesign) {
  const errors = [];
  const sources = {};
  let jointDelivery;
  for (const [name, blob] of Object.entries(blobs)) {
    try {
      const raw = read(name).replaceAll('\r\n', '\n');
      // Only §7.2 supplies the three M1 Workbench obligations. Keep the entire
      // reviewed section intact, but resolve its actual location after edits elsewhere.
      if (name === 'WORKBENCH') {
        const lines = raw.split('\n');
        const unique = prefix => {
          const hits = lines.flatMap((line, index) => line.startsWith(prefix) ? [index] : []);
          return hits.length === 1 ? hits[0] : -1;
        };
        const start = unique('#### 7.2 ');
        const end = unique('#### 7.3 ');
        const anchor = unique('**D. 合流实现与验收');
        const section = lines.slice(start, end).join('\n') + '\n';
        if (start < 0 || anchor <= start || anchor >= end ||
            createHash('sha256').update(section).digest('hex') !== blob) {
          errors.push('design changed, recheck WORKBENCH');
        }
        jointDelivery = 'WORKBENCH:' + (anchor + 1);
        sources[name] = lines;
        continue;
      }
      const hash = createHash('sha1').update('blob ' + Buffer.byteLength(raw) + '\0').update(raw).digest('hex');
      if (hash !== blob) errors.push('design changed, recheck ' + name);
      sources[name] = raw.split('\n');
    } catch {
      errors.push('design unavailable: ' + name);
    }
  }
  const obligations = [];
  const pending = new Set();
  for (const [capability, issue, task, cases] of groups) {
    for (const [id, ref] of Object.entries(cases)) {
      const source = ref === 'WORKBENCH:jointDelivery' ? (jointDelivery ?? 'WORKBENCH:0') : typeof ref === 'number' ? 'ENGINEERING:' + ref : ref;
      const [name, line] = source.split(':');
      if (!sources[name]?.[Number(line) - 1]?.trim() || pending.has(id)) errors.push('invalid anchor ' + id);
      if (anchorText.has(id) && !sources[name]?.[Number(line) - 1]?.includes(anchorText.get(id))) {
        errors.push('wrong anchor text ' + id);
      }
      const entry = reviewEntries.get(id);
      if (!entry) errors.push('missing review entry ' + id);
      const row = { id, source, capability, issue, task, entry };
      if (task === 'browserAndHost') row.taskSource = id === 'hostSingleton' ? '#50:13' : '#50:12';
      if (task === 'laterConditions') {
        const [owner, target, trigger] = followups[id] ?? [];
        if (!owner || !target || !trigger) errors.push('incomplete followup ' + id);
        row.followup = { owner, target, trigger };
      }
      obligations.push(row);
      pending.add(id);
    }
  }
  // Even after a source refresh, new design table rows must have an explicit disposition.
  sources.ENGINEERING?.forEach((line, i) => {
    if (/^\| (?:§12 |M0 baseline \||M1 (workspace|module composition|architecture gates|continuity|handoff) \|)/u.test(line)
        && !obligations.some(row => row.source === 'ENGINEERING:' + (i + 1))) {
      errors.push('unmapped source row ENGINEERING:' + (i + 1));
    }
  });
  const caps = registry.capabilities;
  if (!Array.isArray(caps) || !Array.isArray(registry.stages)) throw new Error('Invalid registry');
  if (registry.baselineId !== 'WN-ENGINEERING-02') errors.push('unreviewed design baseline');
  if (registry.stages.length !== Object.keys(stageDependencies).length) errors.push('stage inventory changed');
  for (const [id, required] of Object.entries(stageDependencies)) {
    const matches = registry.stages.filter(s => s.id === id);
    const actual = matches[0]?.requires;
    if (matches.length !== 1 || !Array.isArray(actual) || actual.length !== required.length ||
        required.some(parent => !actual.includes(parent))) errors.push('wrong stage dependencies ' + id);
  }
  for (const cap of caps) {
    if (cap.stage !== 'M01' && !cap.designTasks && ![foundation, supplement].includes(cap.id)) continue;
    if (cap.stage !== 'M01' || cap.module !== 'F01' || caps.filter(c => c.id === cap.id).length !== 1 ||
        !groups.some(([key, issue]) => key === cap.id && issue === cap.issue)) {
      errors.push('wrong assignment ' + cap.id);
    }
    if (!Array.isArray(cap.requires) || (cap.id === foundation ? cap.requires.length !== 0 :
        cap.requires.length !== 1 || cap.requires[0] !== foundation)) errors.push('wrong prerequisites ' + cap.id);
    if (!Array.isArray(cap.prs) || !requiredPRs.get(cap.id)?.every(pr => cap.prs.includes(pr)) ||
        cap.prs.some(pr => !Number.isSafeInteger(pr) || pr < 1) || new Set(cap.prs).size !== cap.prs.length) {
      errors.push('missing or invalid delivery references ' + cap.id);
    }
    for (const [task, ids] of Object.entries(cap.designTasks ?? {})) {
      if (!Array.isArray(ids) || !ids.length) { errors.push('invalid task ' + task); continue; }
      for (const id of ids) {
        const row = obligations.find(row => row.id === id);
        if (!row || row.task !== task || row.capability !== cap.id || !pending.delete(id)) {
          errors.push('wrong, duplicate or unknown mapping ' + task + '/' + id);
        }
      }
    }
  }
  for (const id of pending) errors.push('unassigned ' + id);
  for (const event of registry.events ?? []) {
    if (event.capability === supplement && event.type === 'accepted' &&
        partialPRs.includes(event.pr)) {
      errors.push('partial delivery cannot establish all of #50: PR ' + event.pr);
    }
  }
  return { stage: 'M01', mapping: errors.length ? 'blocked' : 'mapped', errors, obligations };
}

// The report is a review aid, not a signature. Never convert this result into an acceptance event.
export function checkHandover(coverage, report, candidate, hasEvidence) {
  const errors = [...coverage.errors];
  const pending = new Map(coverage.obligations.map(row => [row.id, row]));
  const sections = report.split('<!-- M01 evidence -->');
  const [body, ...end] = (sections[1] ?? '').split('<!-- /M01 evidence -->');
  if (sections.length !== 2 || end.length !== 1 || !/^[a-f0-9]{40}$/.test(candidate) ||
      body.trim().split(/\r?\n/)[0] !== 'Candidate ' + candidate) errors.push('missing or different candidate');
  for (const line of body.split(/\r?\n/).filter(line => line.startsWith('| `'))) {
    const [, ids, status, detail, tail] = line.split('|').map(cell => cell.trim());
    const link = detail?.match(/\[[^\]]+\]\(([^)]+)\)/);
    if (tail !== '' || !/^`[a-zA-Z][a-zA-Z0-9]*(?:, [a-zA-Z][a-zA-Z0-9]*)*`$/.test(ids) || !link ||
        !hasEvidence(link[1])) errors.push('missing evidence ' + ids);
    for (const id of ids.slice(1, -1).split(', ')) {
      const row = pending.get(id);
      const expected = row?.followup ? 'HANDOFF' : row?.issue === 37 ? 'ORIGINAL' : 'PASS';
      if (!row || status !== expected || link?.[1] !== row.entry) errors.push('unresolved or conflicting evidence ' + id);
      pending.delete(id);
    }
  }
  for (const id of pending.keys()) errors.push('missing evidence ' + id);
  return { candidate, reviewIndex: errors.length ? 'blocked' : 'linked', formalExit: 'unverified', errors };
}

function readHandover(coverage) {
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
  const path = 'docs/reports/WN-M01-FOUNDATION-COVERAGE.md';
  const report = readFileSync(resolve(cwd, path), 'utf8');
  const candidate = report.match(/^Candidate ([a-f0-9]{40})\r?$/m)?.[1] ?? '';
  const files = new Set(git('ls-files', '-z').split('\0'));
  const result = checkHandover(coverage, report, candidate, ref => {
    const target = relative(cwd, resolve(cwd, 'docs/reports', ref)).replaceAll('\\', '/');
    return !!target && target !== path && files.has(target);
  });
  if (candidate) {
    git('merge-base', '--is-ancestor', candidate, 'HEAD');
    const inputs = ['--', '.', ':(exclude)' + path];
    if (git('diff', '--name-only', candidate, ...inputs) || git('status', '--porcelain', ...inputs)) {
      result.errors.push('checkout changed since verification');
      result.reviewIndex = 'blocked';
    }
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const registry = JSON.parse(readFileSync(new URL('../docs/architecture/engineering-control.json', import.meta.url)));
  const coverage = checkCoverage(registry);
  if (process.argv.length > 3 || (process.argv.length === 3 && process.argv[2] !== '--handover')) {
    throw new Error('Expected no arguments or --handover');
  }
  const result = process.argv[2] === '--handover' ? readHandover(coverage) : coverage;
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length) process.exitCode = 1;
}
