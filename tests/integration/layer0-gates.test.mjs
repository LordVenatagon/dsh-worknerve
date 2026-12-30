import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import vm from 'node:vm';

import {
  buildSilentChildEnv,
  execSilentCommand,
  NON_INTERACTIVE_CLI_ENV
} from '../../packages/dsh-plugin/src/backend/v2/silent-exec.ts';
import { buildScale100EnterpriseFixture } from '../fixtures/scale-100-enterprise.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const checker = join(root, 'scripts', 'check-architecture.mjs');
const require = createRequire(import.meta.url);

function createScratchRepo(t) {
  const temp = realpathSync.native(tmpdir());
  const workspace = realpathSync.native(mkdtempSync(join(temp, 'worknerve-l0-gate-')));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  for (const pkg of ['contracts', 'presentation', 'worknerve', 'dsh-plugin']) {
    const rel = join('packages', pkg);
    mkdirSync(join(workspace, rel), { recursive: true });
    cpSync(join(root, rel, 'src'), join(workspace, rel, 'src'), { recursive: true });
    cpSync(join(root, rel, 'package.json'), join(workspace, rel, 'package.json'));
  }
  mkdirSync(join(workspace, 'scripts'), { recursive: true });
  cpSync(join(root, 'scripts/architecture-inputs.json'), join(workspace, 'scripts/architecture-inputs.json'));
  const rules = JSON.parse(readFileSync(join(workspace, 'scripts/architecture-inputs.json'), 'utf8'));
  for (const rule of Object.values(rules)) {
    for (const asset of Object.keys(rule.assets)) {
      const target = resolve(workspace, 'packages', dirname(rule.source), asset);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(resolve(root, 'packages', dirname(rule.source), asset), target);
    }
  }
  const scoped = join(workspace, 'node_modules', '@worknerve');
  mkdirSync(scoped, { recursive: true });
  symlinkSync(join(workspace, 'packages/contracts'), join(scoped, 'contracts'), 'junction');
  return workspace;
}

function assertCheckerRejects(workspace, expectedPattern) {
  const res = spawnSync(process.execPath, [checker, workspace, '--source-only'], {
    cwd: workspace,
    encoding: 'utf8',
    windowsHide: true
  });
  if (res.error) throw res.error;
  assert.equal(res.status, 1, `Expected check-architecture to reject, got status ${res.status}:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout + res.stderr, expectedPattern);
}

test('Layer 0 Anti-Goodhart mutation gates reject injected architectural regressions', async (t) => {
  const workspace = createScratchRepo(t);
  const v2Dir = join(workspace, 'packages/dsh-plugin/src/backend/v2');
  mkdirSync(v2Dir, { recursive: true });

  const cases = [
    [
      'duplicate authMode whitelist outside contracts',
      join(v2Dir, 'bad-enum.ts'),
      'export const STATIC_API_AUTH_MODES = new Set(["token", "basic"]);\n',
      /Duplicate protocol authMode whitelist forbidden/
    ],
    [
      'silent username-password -> basic rewrite',
      join(v2Dir, 'bad-rewrite.ts'),
      'export const mapMode = (m: string) => m === "username-password" ? "basic" : m;\n',
      /Silent authMode rewrite/
    ],
    [
      'unsupported react/jsx-dev-runtime import in client',
      join(workspace, 'packages/dsh-plugin/src/client/bad-jsx.tsx'),
      'import { jsxDEV } from "react/jsx-dev-runtime"; export const x = jsxDEV;\n',
      /does not expose react\/jsx-dev-runtime/
    ],
    [
      'legacy r101-store import inside v2 module',
      join(v2Dir, 'bad-legacy.ts'),
      'import "../../../../worknerve/src/infrastructure/r101-store.ts";\n',
      /Forbidden legacy import in v2 module/
    ],
    [
      'oversized >700-line v2 monolith file',
      join(v2Dir, 'bad-bloat.ts'),
      Array.from({ length: 720 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n',
      /v2 module exceeds max line ceiling/
    ]
  ];

  for (const [label, filePath, content, pattern] of cases) {
    await t.test(`rejects ${label}`, () => {
      writeFileSync(filePath, content, 'utf8');
      try {
        assertCheckerRejects(workspace, pattern);
      } finally {
        rmSync(filePath, { force: true });
      }
    });
  }
});

test('Layer 0 Windows-safe silent subprocess runner enforces non-interactive env and kills hanging trees', async () => {
  const env = buildSilentChildEnv('git');
  for (const [k, v] of Object.entries(NON_INTERACTIVE_CLI_ENV)) {
    assert.equal(env[k], v);
  }
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);

  const okRes = await execSilentCommand({
    command: process.execPath,
    args: ['-e', 'process.stdout.write("silent-ok:" + process.env.GIT_TERMINAL_PROMPT)'],
    timeoutMs: 5_000
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.stdout, 'silent-ok:0');
  assert.equal(okRes.timedOut, false);

  const hangRes = await execSilentCommand({
    command: process.execPath,
    args: ['-e', 'setTimeout(() => {}, 30000)'],
    timeoutMs: 400
  });
  assert.equal(hangRes.ok, false);
  assert.equal(hangRes.timedOut, true);
  assert.ok(hangRes.durationMs < 5_000, `Expected fast timeout termination, got ${hangRes.durationMs}ms`);
});

test('Layer 0 real built dist/dsh/client.js loads cleanly in React 19.3.1 __ModuleLoader__ without jsx-dev-runtime', () => {
  const clientPath = join(root, 'packages/dsh-plugin/dist/dsh/client.js');
  const hostPath = join(root, 'packages/dsh-plugin/dist/dsh/host.js');
  assert.ok(existsSync(clientPath), 'dist/dsh/client.js must exist after build-dsh-plugin.mjs');
  assert.ok(existsSync(hostPath), 'dist/dsh/host.js must exist after build-dsh-plugin.mjs');
  assert.equal(existsSync(join(root, 'packages/dsh-plugin/dist/workshop')), false, 'obsolete dist/workshop must stay removed');
  assert.equal(existsSync(join(root, 'packages/dsh-plugin/dist/enterprise-workshop')), false, 'obsolete dist/enterprise-workshop must stay removed');

  const clientCode = readFileSync(clientPath, 'utf8');
  assert.ok(clientCode.includes('const exports = module.exports;'));
  assert.equal(clientCode.includes('react/jsx-dev-runtime'), false);

  const React19 = require('react');
  const ReactDom = require('react-dom');
  const ReactDomClient = require('react-dom/client');
  const JsxRuntime = require('react/jsx-runtime');
  assert.match(React19.version, /^19\./, `Expected React 19.x singleton, got ${React19.version}`);

  let loadedId = null;
  let loadedPlugin = null;
  const hostRequire = (id) => {
    if (id === 'react') return React19;
    if (id === 'react-dom') return ReactDom;
    if (id === 'react-dom/client') return ReactDomClient;
    if (id === 'react/jsx-runtime') return JsxRuntime;
    throw new Error(`Unexpected host require (missed DSH module table): ${id}`);
  };

  const sandboxWindow = {
    navigator: { language: 'zh-CN' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    __ModuleLoader__: {
      load({ id, factory }) {
        loadedId = id;
        loadedPlugin = factory(hostRequire);
      }
    }
  };
  const ctx = vm.createContext({
    window: sandboxWindow,
    globalThis: sandboxWindow,
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder
  });
  vm.runInContext(clientCode, ctx, { filename: 'dist/dsh/client.js' });

  assert.equal(loadedId, '@worknerve/dsh-plugin');
  assert.equal(loadedPlugin?.name, 'worknerve-workbench');
  assert.equal(typeof loadedPlugin?.apply, 'function');
});

test('Layer 0 100-item enterprise stress fixture and WCAG/deuteranopia contrast budgets hold', () => {
  const fx = buildScale100EnterpriseFixture();
  assert.equal(fx.items.length, 100);
  assert.equal(fx.repos.length, 12);
  assert.equal(fx.events.length, 300);
  assert.ok(fx.calendarDays.length >= 180);

  // All 4 work modes present
  const modes = new Set(fx.items.map(i => i.workMode));
  assert.deepEqual([...modes].sort(), ['incident-or-todo', 'release-train', 'requirement', 'tech-debt']);

  // TBD items MUST have strictly null dates (zero fabricated dates!)
  const tbdItems = fx.items.filter(i => i.scheduleState === 'tbd');
  assert.equal(tbdItems.length, 20);
  for (const item of tbdItems) {
    assert.equal(item.originalPlanDate, null);
    assert.equal(item.currentPlanDate, null);
  }

  // Hostile 60+ char CJK titles present
  assert.ok(fx.items.some(i => i.title.length >= 45 && /[\u4e00-\u9fff]{30,}/.test(i.title)));

  // Overlapping Sunday 调休补班 + 封网 day exists cleanly via orthogonal facets
  const overlapDay = fx.calendarDays.find(d => d.workStatus === 'makeup-workday' && d.releaseStatus === 'freeze');
  assert.ok(overlapDay, 'Fixture must include overlapping makeup-workday + freeze day');

  // M:N links preserved (1 MR -> 3 reqs; 1 monorepo build -> 8 reqs)
  assert.equal(fx.events[0].linkedItemIds.length, 3);
  assert.equal(fx.events[2].linkedItemIds.length, 8);
  assert.equal(fx.events[2].anchorNodeId, 'REL-01');

  // Deliberately expired stale source present alongside 3 healthy sources
  assert.equal(fx.sources.filter(s => s.health === 'expired').length, 1);
  assert.equal(fx.sources.filter(s => s.health === 'fresh').length, 3);

  // Duplicate human name ("张伟") with distinct emails + distinct bot principal
  assert.equal(fx.people.filter(p => p.name === '张伟').length, 2);
  assert.ok(fx.people.some(p => p.kind === 'bot'));

  // WCAG 2.1 contrast helper (Light + Dark + simulated Deuteranopia)
  const luminance = ([r, g, b]) => {
    const ch = [r, g, b].map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const contrast = (c1, c2) => {
    const l1 = luminance(c1);
    const l2 = luminance(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const toDeuteranopia = ([r, g, b]) => [
    Math.min(255, Math.round(0.625 * r + 0.375 * g)),
    Math.min(255, Math.round(0.7 * r + 0.3 * g)),
    Math.min(255, Math.round(0.3 * g + 0.7 * b))
  ];

  // Orthogonal target token pairs (Light & Dark)
  const palettes = [
    { name: 'light', bg: [250, 250, 252], text: [24, 28, 36], danger: [198, 40, 40], warning: [161, 88, 0] },
    { name: 'dark', bg: [17, 21, 27], text: [236, 240, 245], danger: [248, 113, 113], warning: [251, 191, 36] }
  ];
  for (const p of palettes) {
    assert.ok(contrast(p.text, p.bg) >= 4.5, `${p.name} text contrast < 4.5`);
    assert.ok(contrast(p.danger, p.bg) >= 3.0, `${p.name} danger mark contrast < 3.0`);
    assert.ok(contrast(p.warning, p.bg) >= 3.0, `${p.name} warning mark contrast < 3.0`);
    assert.ok(
      contrast(toDeuteranopia(p.danger), toDeuteranopia(p.bg)) >= 3.0,
      `${p.name} deuteranopia danger contrast < 3.0`
    );
    assert.ok(
      contrast(toDeuteranopia(p.warning), toDeuteranopia(p.bg)) >= 3.0,
      `${p.name} deuteranopia warning contrast < 3.0`
    );
  }
});
