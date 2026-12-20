// Run after pnpm build. Requires a locally approved Windows DSH installation.
// Uses ordinary DSH controls and the same plugin build as the manual trial.
import { spawn } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT');
const root = fileURLToPath(new URL('../../', import.meta.url));
const scratch = await realpath(tmpdir());
const state = await mkdtemp(join(scratch, 'worknerve-native-test-'));

async function trial(exercise) {
  const launcher = spawn(process.execPath, ['scripts/trial-dsh-workbench.mjs', '--agent', '--state', state,
    '--live-r101', '--audit', 'orchid'], { cwd: root, windowsHide: true, stdio: 'pipe' });
  const exited = new Promise(resolve => launcher.once('close', resolve));
  let browser, timeout;
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      timeout = setTimeout(() => reject(Error('Timed out starting isolated DSH')), 36000);
      launcher.stdout.setEncoding('utf8').on('data', chunk => {
        output += chunk;
        const match = output.match(/^WorkNerve 试用 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)\r?\n/m);
        if (match) resolve(match[1]);
      });
      launcher.once('error', reject);
      launcher.once('exit', () => reject(Error('Isolated DSH exited')));
    });
    const origin = new URL(url).origin;
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-background-networking',
      '--disable-component-update', '--disable-sync', '--no-proxy-server', '--disable-default-apps', '--no-first-run'
    ] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const errors = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push('nonlocal request');
      return route.abort();
    });
    await context.routeWebSocket('**/*', ws => {
      if (new URL(ws.url()).origin === origin.replace('http:', 'ws:')) ws.connectToServer();
      else { errors.push('nonlocal websocket'); ws.close(); }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', () => errors.push('page error'));
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 18000 });
    const button = name => page.getByRole('button', { name, exact: true });
    const click = name => button(name).click();
    await click('继续');
    const send = async text => {
      await page.locator('[contenteditable=true]').first().click();
      await page.keyboard.insertText(text);
      await page.keyboard.press('Enter');
    };
    const control = async body => page.evaluate(async data => {
      const res = await fetch('/__worknerve_next/control', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      return res.status;
    }, body);
    const map = async () => {
      await page.getByText('需求动态', { exact: true }).first().click();
      await page.locator('[data-mp-app]').waitFor();
    };
    const detail = async () => {
      await page.locator('[data-label="R-101"]').click();
      await page.getByText('Release preparation', { exact: true }).first().click();
      await page.locator('[data-associate="R-101"]').click();
    };
    await exercise({ page, map, detail, button, click, send, control });
    assert.deepEqual(errors, []);
  } finally {
    clearTimeout(timeout);
    await browser?.close();
    if (launcher.exitCode === null) launcher.stdin.end('q\n');
    assert.equal(await exited, 0);
  }
}

const prompt = '核对本轮目标';
const taskId = 'T-101-1-1';
let address;
try {
  await trial(async ({ page, click, map, detail, button, send, control }) => {
    await map();
    await click('返回会话');
    await map();
    page.on('request', request => {
      if (request.url().endsWith('/__worknerve_next/control')) {
        const body = request.postDataJSON();
        if (body.mode === 'list' && !address) address = { sessionId: body.sessionId, workspaceId: body.workspaceId };
      }
    });
    await detail();
    await click('只关联');
    await click('确认只关联');
    await button('设为主目标').waitFor();
    const list = { action: 'bindings', mode: 'list', ...address };
    assert.equal(await control({ ...list, subject: 'A' }), 403);
    assert.equal(await control({ ...list, workspaceId: 'different-workspace' }), 403);
    await click('回到会话');
    await send(prompt);
    await expect(page.locator('body')).toContainText('未取得业务摘要');
    await click('业务关联');
    await page.locator('[data-open-business="R-101"]').click();
    const panel = page.locator('#mp-inspector');
    await panel.locator('[data-target="PH-101-1"]').click();
    await panel.locator('[data-associate="PH-101-1"]').click();
    await click('只关联');
    await click('确认只关联');
    await button('设为主目标').waitFor();
    await panel.locator('[data-target="' + taskId + '"]').click();
    await panel.locator('[data-associate="' + taskId + '"]').click();
    await click('关联并设为主目标');
    await click('确认设为主目标');
    await button('取消主目标').waitFor();
    await panel.locator('[data-related-session]').click();
    await expect(page.locator('[data-mp-app]')).toHaveCount(0);
    const requirement = async () => (await (await page.request.get(new URL(
      '/__worknerve_next/workspace?requirementId=R-101', page.url()).href)).json()).requirement;
    await expect.poll(async () => (await requirement()).changes.length, { timeout: 20000 }).toBeGreaterThan(0);
    await send(prompt);
    await expect(page.locator('body')).toContainText('ORCHID-');
    const legacy = await requirement();
    assert.equal(legacy.lifecycle, 'active');
    await expect(page.locator('body')).toContainText(legacy.changes.at(-1).basis.id);
    await expect(page.locator('body')).toContainText(legacy.currentPlan);
    await expect(page.locator('body')).toContainText(taskId);
    await click('业务关联');
    await expect(page.locator('[data-open-business]')).toHaveCount(3);
    await expect(page.locator('[data-native-turn]')).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-open-business="' + taskId + '"]').click();
    await panel.locator('[data-associate="' + taskId + '"]').click();
    await expect(panel.locator('[data-native-turn]')).toContainText('已完成 · 已读版本');
    await click('回到会话');
    await click('业务关联');
    await click('返回需求动态');
    await panel.locator('[data-associate="' + taskId + '"]').waitFor();
    await page.keyboard.press('Escape');
    await click('返回会话');
    console.log('PASS native links at three levels, isolated Turn, real schedule basis, mobile round trip');
  });
  await trial(async ({ page, click, button, send, control }) => {
    await page.getByText(prompt, { exact: true }).first().click();
    await send('重启后核对目标');
    await expect(page.getByText(/本地演练 · 已读取业务版本/)).toHaveCount(2);
    await click('业务关联');
    await expect(page.locator('[data-native-turn]')).toHaveCount(2);
    await page.locator('[data-binding-action="detach"][data-business-id="' + taskId + '"]').click();
    await click('确认解除关联');
    await expect(page.locator('[data-open-business]')).toHaveCount(2);
    await expect(page.locator('[data-native-turn]')).toHaveCount(0);
    await expect(page.locator('[data-native-binding]')).toContainText('尚未选择主目标');
    await page.locator('[data-binding-action="focus"][data-business-id="R-101"]').click();
    await button('确认设为主目标').waitFor();
    assert.equal(await control({ action: 'revoke' }), 200);
    await expect(button('确认设为主目标')).toHaveCount(0);
    await expect(page.locator('[data-native-binding]')).not.toContainText('Release preparation');
    assert.equal(await control({ action: 'bindings', mode: 'list', ...address }), 403);
    await click('关闭');
    await send('撤权后读取');
    await expect(page.getByText(/本地演练未取得业务摘要/)).toHaveCount(2);
    console.log('PASS restart with workbench closed, unlink, immediate revocation');
  });
} finally {
  if (dirname(await realpath(state)) === scratch && basename(state).startsWith('worknerve-native-test-'))
    await rm(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}
