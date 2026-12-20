// Offline command for public synthetic captures only. The expected project
// and (on replay) pinned digest come from the operator, never from stdin.
import { maxEngineeringBytes, reviewRelease } from '../packages/worknerve/src/composition/release-engineering.ts';
import { readCaptureText } from './read-r101-input.mjs';

const [mode, tenant, project, pin, ...extra] = process.argv.slice(2);
if (!tenant || !project || extra.length || process.stdin.isTTY ||
    !(mode === 'build' && pin === undefined || mode === 'replay' && pin)) {
  console.error('node scripts/build-r101.mjs build TENANT PROJECT < samples.json');
  console.error('node scripts/build-r101.mjs replay TENANT PROJECT sha256:… < replay.json');
  process.exitCode = 2;
} else {
  try {
    const result = await reviewRelease({ mode, tenant, project, pin }, await readCaptureText(maxEngineeringBytes));
    console.log(JSON.stringify(result));
    if (result.status === 'blocked') process.exitCode = 1;
    if (result.status === 'invalid') process.exitCode = 2;
  } catch {
    console.error('Invalid synthetic release input');
    process.exitCode = 2;
  }
}
