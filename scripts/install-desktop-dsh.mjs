import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Standardized 1-click Desktop DSH install / clean script (ADR-0008 v2 · Layer 0).
 *
 * Usage:
 *   node scripts/install-desktop-dsh.mjs [--plugin-dir <path>] [--workshop-dir <path>] [--stop-dsh] [--wipe-state]
 *
 * - Runs completely headless (`windowsHide: true`, zero foreground consoles).
 * - Preserves `uninstall.ps1` and `.backup` entries in target plugin folders.
 * - Verifies SHA-256 parity of copied `host.js` and `client.js` after install.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readFlag(name, fallback) {
  const idx = args.indexOf(name);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1];
  return fallback;
}

const pluginDir = resolve(readFlag('--plugin-dir', 'D:/tools/dsh-worknerve-plugin'));
const workshopDir = resolve(readFlag('--workshop-dir', 'D:/tools/dsh-worknerve-workshop'));
const dshHome = resolve(readFlag('--dsh-home', join(homedir(), '.dsh')));
const stopDsh = args.includes('--stop-dsh');
const wipeState = args.includes('--wipe-state');

const srcPlugin = resolve(root, 'packages/dsh-plugin/dist/dsh');
const srcWorkshop = resolve(root, 'packages/dsh-plugin/dist/dsh-workshop');

if (!existsSync(join(srcPlugin, 'host.js')) || !existsSync(join(srcPlugin, 'client.js'))) {
  throw new Error('Missing built dist/dsh artifacts. Run `node scripts/build-dsh-plugin.mjs` first.');
}
if (!existsSync(join(srcWorkshop, 'host.js'))) {
  throw new Error('Missing built dist/dsh-workshop artifacts. Run `node scripts/build-dsh-plugin.mjs` first.');
}

const sha256File = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

if (stopDsh && process.platform === 'win32') {
  for (const image of ['DeepSeek Harness.exe', 'dsh-cua-windows.exe']) {
    try {
      execFileSync('taskkill', ['/IM', image, '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5_000 });
    } catch {
      /* process not running */
    }
  }
}

function syncBundleDir(src, dst) {
  mkdirSync(dst, { recursive: true });
  const keep = new Set(['uninstall.ps1', '.backup']);
  for (const entry of readdirSync(dst)) {
    if (keep.has(entry)) continue;
    rmSync(join(dst, entry), { recursive: true, force: true });
  }
  for (const entry of readdirSync(src)) {
    cpSync(join(src, entry), join(dst, entry), { recursive: true, force: true });
  }
}

syncBundleDir(srcPlugin, pluginDir);
syncBundleDir(srcWorkshop, workshopDir);

// Verify SHA-256 parity on primary bundles.
const checks = [
  [join(srcPlugin, 'host.js'), join(pluginDir, 'host.js')],
  [join(srcPlugin, 'client.js'), join(pluginDir, 'client.js')],
  [join(srcWorkshop, 'host.js'), join(workshopDir, 'host.js')]
];
for (const [s, d] of checks) {
  if (sha256File(s) !== sha256File(d)) {
    throw new Error(`Install verification failed (SHA-256 mismatch): ${d}`);
  }
}

if (wipeState) {
  for (const stateDirName of ['worknerve', 'worknerve-v2']) {
    const wnDir = join(dshHome, stateDirName);
    if (existsSync(wnDir)) {
      for (const entry of readdirSync(wnDir)) {
        rmSync(join(wnDir, entry), { recursive: true, force: true });
      }
    }
  }
  const strayHomeStateDir = join(homedir(), 'worknerve-v2');
  if (resolve(strayHomeStateDir) !== resolve(join(dshHome, 'worknerve-v2')) && existsSync(strayHomeStateDir)) {
    rmSync(strayHomeStateDir, { recursive: true, force: true });
  }
  const desktopPkg = join(dshHome, 'profiles/desktop/package.json');
  if (existsSync(desktopPkg)) {
    const pkg = JSON.parse(readFileSync(desktopPkg, 'utf8'));
    let changed = false;
    for (const field of ['dependencies', 'optionalDependencies']) {
      if (!pkg[field]) continue;
      for (const key of Object.keys(pkg[field])) {
        if (key.startsWith('@worknerve-enterprise/')) {
          delete pkg[field][key];
          changed = true;
        }
      }
    }
    if (changed) writeFileSync(desktopPkg, JSON.stringify(pkg, null, 2) + '\n');
  }
  const entModules = join(dshHome, 'profiles/desktop/node_modules/@worknerve-enterprise');
  if (existsSync(entModules)) rmSync(entModules, { recursive: true, force: true });
}

console.log(JSON.stringify({
  ok: true,
  pluginDir,
  workshopDir,
  hostSha256: sha256File(join(pluginDir, 'host.js')).slice(0, 12),
  clientSha256: sha256File(join(pluginDir, 'client.js')).slice(0, 12),
  workshopSha256: sha256File(join(workshopDir, 'host.js')).slice(0, 12),
  wipedState: wipeState
}, null, 2));
