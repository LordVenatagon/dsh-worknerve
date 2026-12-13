import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Independently reviewed source anchors. Pin Git blobs, not checkout-specific CRLF.
const blobs = {
  README: '84ba706e0eece4d06cfcb21fa39b906b9efaac02',
  ENGINEERING: 'd03c7b42451c697c79b0baa1015b73f1ff67dafd',
  KERNELS: '62b209b976d585af0475f9b9df5e453a378ee0a6',
  STRUCTURE: '3d0218edbfdbed2f0fa09d9e9b3536a27f68128e',
  WORKBENCH: '0d7211042f95f60d642b9706ebda9c1393a3d700',
};
const foundation = 'WN-M01-FOUNDATION';
const supplement = foundation + '-COVERAGE';
// Each group is a task outcome, with a distinct proof obligation per anchor.
// The right side of the reconciliation lives on the actual capability in engineering-control.json.
const groups = [
  [foundation, 37, 'original', {
    baseline: 126, workspace: 127, composition: 128, architecture: 129, continuity: 130, handover: 131,
  }],
  [supplement, 50, 'lifecycle', {
    effect: 149, cancellation: 169, acquisitionFailure: 169, releaseAndRestart: 169,
  }],
  [supplement, 50, 'protocol', {
    canonicalCodec: 148, exactRevision: 'KERNELS:182',
  }],
  [supplement, 50, 'storage', {
    driver: 150, repository: 150, rollback: 150, reopen: 150,
  }],
  [supplement, 50, 'connection', {
    accessBoundary: 147, subjectIsolation: 169, unknownCoverage: 169, unsubscribe: 169,
    destination: 'WORKBENCH:783', connectionGeneration: 'WORKBENCH:783', boundedQueue: 'WORKBENCH:783',
  }],
  [supplement, 50, 'integration', {
    buildDecision: 145, importGuards: 146, browser: 151, host: 152, diagnostics: 153,
    cacheInvalidation: 'STRUCTURE:205', tooling: 171, ownership: 173, regression: 328,
    independentHandover: 157, omissionControl: 159, ownerPorts: 167, independentOracle: 321,
  }],
  [supplement, 50, 'laterConditions', {
    executorAfterABI: 154, optionalTechnologies: 155,
  }],
];

const readDesign = name => readFileSync(new URL('../docs/architecture/software/' + name + '.md', import.meta.url), 'utf8');

export function checkCoverage(registry, read = readDesign) {
  const errors = [];
  const sources = {};
  for (const [name, blob] of Object.entries(blobs)) {
    try {
      const raw = read(name).replaceAll('\r\n', '\n');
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
      const source = typeof ref === 'number' ? 'ENGINEERING:' + ref : ref;
      const [name, line] = source.split(':');
      if (!sources[name]?.[Number(line) - 1]?.trim() || pending.has(id)) errors.push('invalid anchor ' + id);
      obligations.push({ id, source, capability, issue, task });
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
  if (registry.stages.filter(s => s.id === 'M01').length !== 1) errors.push('missing or duplicate M01');
  for (const cap of caps) {
    if (cap.stage !== 'M01' && !cap.designTasks && ![foundation, supplement].includes(cap.id)) continue;
    if (cap.stage !== 'M01' || cap.module !== 'F01' || caps.filter(c => c.id === cap.id).length !== 1 ||
        !groups.some(([key, issue]) => key === cap.id && issue === cap.issue)) {
      errors.push('wrong assignment ' + cap.id);
    }
    if (cap.id === supplement && !cap.requires?.includes(foundation)) errors.push('missing prerequisite #37');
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
  return { stage: 'M01', mapping: errors.length ? 'blocked' : 'mapped', errors, obligations };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const registry = JSON.parse(readFileSync(new URL('../docs/architecture/engineering-control.json', import.meta.url)));
  const result = checkCoverage(registry);
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length) process.exitCode = 1;
}
