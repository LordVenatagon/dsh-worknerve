// Debug one scenario at a time. Formal host verification still uses the original runner.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const remaining = report => Object.keys(report).filter(n => report[n] !== 'PASS');

export function runBatch(names, run, save) {
  const report = Object.fromEntries(names.map(name => [name, 'NOT RUN']));
  for (const name of new Set(names)) {
    const result = run(name);
    report[name] = result.ok ? 'PASS' : 'FAIL';
    save(report);
    if (result.blocked) break;
  }
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const test = 'tests/host/dsh-nextgen-map.mjs';
  const flags = new Set([...readFileSync(test, 'utf8').matchAll(/run\('--([a-z]+)'\)/g)].map(m => m[1]));
  const base = resolve('.nx/map-checks');
  const args = process.argv.slice(2);
  const plan = args.includes('--plan');
  let names = args.filter(n => n !== '--plan');
  if (names[0] === '--retry') {
    if (names.length !== 2 || !/^run-[a-zA-Z0-9]+$/.test(names[1])) throw Error('Expected --retry run-ID');
    const report = JSON.parse(readFileSync(join(base, names[1], 'report.json'), 'utf8'));
    names = remaining(report);
  }
  if (!names.length || names.some(n => !flags.has(n))) throw Error('Choose affected scenarios: ' + [...flags].join(' '));
  if (plan) { console.log([...new Set(names)]); process.exit(0); }
  if (!process.env.WORKNERVE_DSH_DESKTOP_ROOT) throw Error('Set approved DSH installation first');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'run-'));
  console.log(dir);
  const save = report => writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  const report = runBatch(names, name => {
    const start = Date.now();
    const result = spawnSync(process.execPath, [test, '--' + name], { windowsHide: true, encoding: 'utf8' });
    const log = [result.stdout, result.stderr, result.error].filter(Boolean).join('\n');
    writeFileSync(join(dir, name + '.log'), log);
    const ok = result.status === 0 && log.includes('WORKNERVE MAP PASS');
    if (ok) copyFileSync('.nx/map/evidence.json', join(dir, name + '.json'));
    console.log(name, ok ? 'PASS' : 'FAIL', Date.now() - start, 'ms');
    return { ok, blocked: result.error || result.signal ||
      /DSH trial startup timed out|Set WORKNERVE_DSH_DESKTOP_ROOT|browserType.launch:|ERR_MODULE_NOT_FOUND/.test(log) };
  }, save);
  if (Object.values(report).some(value => value !== 'PASS')) {
    console.error('After fixing and rebuilding: node scripts/map-check.mjs --retry ' + dir.slice(base.length + 1));
    process.exitCode = 1;
  }
}
