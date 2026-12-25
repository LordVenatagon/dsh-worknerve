// Local synthetic feedback, never release evidence. No server or installed profile.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildExports } from './build.mjs';
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';

const start = Date.now();
const args = new Set(process.argv.slice(2));
for (const arg of args) {
  if (!['--refresh', '--parent', '--open', '--hits'].includes(arg)) throw Error('Unknown option ' + arg);
}
if (args.has('--parent') && args.has('--open')) throw Error('Choose --parent or --open');
if (args.has('--hits') && (args.has('--open') || args.has('--parent'))) throw Error('Run --hits separately');
const hits = args.has('--hits');
const base = resolve('.nx/map-feedback');
await mkdir(base, { recursive: true });
const dir = await mkdtemp(resolve(base, 'run-'));
const cache = resolve(base, 'synthetic.json');
async function snapshot() {
  if (!args.has('--refresh')) {
    try {
      const data = JSON.parse(await readFile(cache, 'utf8'));
      console.log('Frozen synthetic data. Use --refresh for backend or sample changes.');
      return data;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const temp = await mkdtemp(resolve(base, 'seed-'));
  try {
    await buildExports(resolve('packages/contracts'), true);
    execFileSync(process.execPath, ['--conditions=worknerve-source', 'scripts/pages/build.mjs', temp],
      { windowsHide: true, stdio: 'inherit' });
    const html = await readFile(resolve(temp, 'index.html'), 'utf8');
    const match = html.match(/<script type="application\/json" id="runs">([\s\S]*?)<\/script>/);
    if (!match) throw Error('Synthetic demo data missing');
    const data = JSON.parse(match[1]);
    await writeFile(cache, JSON.stringify(data));
    return data;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

const [data, css, bundle] = await Promise.all([
  snapshot(), readFile('scripts/pages/demo.css', 'utf8'),
  build({ entryPoints: ['scripts/pages/demo.jsx'], conditions: ['worknerve-source'], bundle: true, write: false, minify: true,
    target: 'es2022', charset: 'utf8', legalComments: 'inline' })
]);
const ready = Date.now();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
console.log(dir);
try {
  const results = await Promise.allSettled((hits ? [390, 780, 960, 1440] : [1440, 390]).map(async width => {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 },
      locale: 'zh-CN', hasTouch: width === 390, serviceWorkers: 'block' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.abort());
    await page.setContent('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="demo"></div><script type="application/json" id="runs"></script></html>');
    await page.evaluate(runs => { document.getElementById('runs').textContent = JSON.stringify(runs); }, data);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const app = page.locator('[data-mp-app]');
    await expect(app).toBeVisible();
    const snap = name => page.screenshot({ path: resolve(dir, width + '-' + name + '.png') });
    if (hits) {
      const { inspectBands } = await import('./map-hits.mjs');
      const report = await inspectBands(page, app, width);
      if (report.errors.length) {
        await snap('failure');
        process.exitCode = 1;
      }
      return report;
    }
    await snap('open');
    const rows = await app.locator('[data-label^="R-"]').evaluateAll(els => els
      .map(el => [el.dataset.label, el.getBoundingClientRect().y])
      .filter(([, y]) => y >= 0 && y < innerHeight).sort((a,b) => a[1]-b[1]).map(([id]) => id));
    if (width === 390 || args.has('--open')) return { width, rows };
    await app.locator('[data-source-day]').click();
    await page.waitForTimeout(500);
    const path = [];
    const step = async (selector, id) => {
      await app.locator(selector).first().click();
      await expect(app).toHaveAttribute('data-target', id);
      await page.waitForTimeout(480);
      path.push(id);
    };
    await step('[data-label="R-104"]', 'R-104');
    await step('[data-phase-field="PH-104-4"]', 'PH-104-4');
    await snap('stage');
    await page.mouse.move(760, 420);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -180);
    await page.waitForTimeout(180);
    await page.mouse.wheel(0, 180);
    await page.keyboard.up('Control');
    await page.waitForTimeout(240);
    await expect(app).toHaveAttribute('data-target', 'PH-104-4');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(550);
    await snap('back');
    const target = await app.getAttribute('data-target');
    path.push(target === '' ? 'overview' : target);
    if (!['R-104', ''].includes(target)) throw Error('Unexpected return target ' + target);
    if (args.has('--parent') && target !== 'R-104') process.exitCode = 2;
    return { width, rows, path };
  }));
  const summary = results.map(result => {
    if (result.status === 'rejected') {
      errors.push(String(result.reason).slice(0, 450));
      return null;
    }
    return result.value;
  });
  await writeFile(resolve(dir, 'result.json'), JSON.stringify({ results: summary, errors }, null, 2));
  for (const item of summary) {
    if (item?.errors) {
      item.misses = item.errors.length;
      item.errors = item.errors.slice(0, 3);
    }
  }
  console.log(JSON.stringify({ results: summary, errors, prepareMs: ready-start, totalMs: Date.now()-start }));
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
