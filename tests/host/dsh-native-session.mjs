// Run after pnpm build. Requires a locally approved Windows DSH installation.
// Uses ordinary DSH controls and the same plugin build as the manual trial.
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT');
const root = fileURLToPath(new URL('../../', import.meta.url));
const handoff = process.argv.includes('--package-trial');
const workshop = process.argv.includes('--workshop');
const review = process.argv.includes('--schedule-review');
const verification = process.argv.includes('--verification-trial');
const refresh = process.argv.includes('--task-refresh');
const tasks = refresh || process.argv.includes('--task-trial');
// A system temp profile misses the repository's ancestor AGENTS.md. The
// documented handoff runs inside this tree and must isolate that source.
if (handoff) await mkdir(join(root, '.nx'), { recursive: true });
const scratch = await realpath(handoff ? join(root, '.nx') : tmpdir());
const state = await mkdtemp(join(scratch, 'worknerve-native-test-'));
let installed;

async function trial(exercise, member, profile = member, human = false) {
  const args = workshop && !member ? ['--workshop', '--state', join(state, 'engineering')] :
    tasks ? ['--task-trial', '--state', profile ? join(state, profile) : state] : verification ? ['--verification-trial', '--state', state] : member ? [handoff || workshop ? '--package-trial' : '--adapter-trial', member,
    ...(workshop ? ['--from-workshop', join(state, 'portable')] : []),
    ...(human ? [] : ['--adapter-json']), ...(review ? ['--schedule-review'] : []), '--state', join(state, profile)] :
    ['--agent', '--state', state, '--live-r101', '--audit', 'orchid'];
  const launcher = spawn(process.execPath, ['scripts/trial-dsh-workbench.mjs', ...args],
    { cwd: root, windowsHide: true, stdio: 'pipe' });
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
    const viewport = profile === 'zhou' ? { width: 900, height: 780 } : { width: 1440, height: 900 };
    const context = await browser.newContext({ locale: 'zh-CN', viewport, serviceWorkers: 'block' });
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
    const openMap = async () => {
      const sidebar = button('打开侧边栏'), entry = button('需求动态');
      await entry.or(sidebar).first().waitFor();
      if (!await entry.isVisible()) await sidebar.click();
      await entry.click();
    };
    const map = async () => {
      await openMap();
      await page.locator('[data-mp-app]').waitFor();
    };
    const detail = async () => {
      await page.locator('[data-label="R-101"]').click();
      await page.getByText('Release preparation', { exact: true }).first().click();
      await page.locator('[data-associate="R-101"]').click();
    };
    const terminal = (command, expected) => new Promise((resolve, reject) => {
      let text = '';
      const count = command.split('\n').length;
      const timeout = setTimeout(() => reject(Error('No response to trial command')), 8000);
      const receive = chunk => {
        text += chunk;
        if (expected) {
          const response = text.match(expected);
          if (!response) return;
          clearTimeout(timeout);
          launcher.stdout.off('data', receive);
          return resolve(response[1]);
        }
        const replies = Array.from(text.matchAll(/^(?:Cedar|Package) (\{.+\})\r?\n/gm), match => JSON.parse(match[1]));
        if (replies.length < count) return;
        clearTimeout(timeout);
        launcher.stdout.off('data', receive);
        resolve(count === 1 ? replies[0] : replies);
      };
      launcher.stdout.on('data', receive);
      launcher.stdin.write(command + '\n');
    });
    await exercise({ page, openMap, map, detail, button, click, send, control, terminal });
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

async function singleRouteReturn(page) {
  const app = page.locator('[data-mp-app]');
  const pin = page.locator('[data-pin="PH-101-2"]');
  const position = async () => {
    const box = await pin.boundingBox();
    assert.ok(box);
    const camera = await app.evaluate(el => {
      const { depth, center, scroll, timeScale, target, focus, task } = el.dataset;
      return { depth, center, scroll, timeScale, target, focus, task };
    });
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, camera };
  };
  const wheel = async delta => {
    for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, delta); await delay(65); }
    await delay(520);
  };
  await pin.waitFor();
  await delay(350);
  const before = await position();
  await page.mouse.move(before.x, before.y);
  await wheel(-95);
  await expect(app).toHaveAttribute('data-target', 'PH-101-2');
  await wheel(95);
  const after = await position();
  assert.deepEqual(after, before, 'reverse wheel returns to the same single requirement, pin and camera');
  console.log('PASS single route reverse wheel', page.viewportSize(), before.x, before.y, after.x, after.y);
}

async function managed({ page, openMap, map, detail, click, send, control, terminal }, member, restart = false) {
  const read = async (path = 'workspace', status = 200) => {
    const result = await page.request.get(new URL('/__worknerve_next/' + path, page.url()).href);
    assert.equal(result.status(), status);
    return result.json();
  };
  const ok = async cmd => {
    const result = await terminal(cmd);
    assert.equal(result.status, 'ok', cmd);
    return result.state;
  };
  const apply = async cmd => {
    const plan = await terminal(cmd);
    assert.equal(plan.status, 'confirm');
    return ok('confirm ' + plan.ticket);
  };
  if (restart) {
    assert.equal((await ok('status')).cursor, 8);
    await map();
    const current = (await read()).snapshot;
    assert.equal(current.requirements[0].currentPlan, handoff ? '2026-12-23' : '2026-12-22');
    assert.equal(current.workCalendar?.entries, undefined);
    await ok('disable');
    await page.locator('[data-mp-state=personal]').waitFor();
    await read('workspace?version=2', 403);
    await ok('enable');
    await click('重新连接并读取');
    await page.locator('[data-mp-app]').waitFor();
    assert.equal(await control({ action: 'revoke' }), 200);
    await page.locator('[data-mp-state=personal]').waitFor();
    await read('workspace', 403);
    const revoked = await ok('status');
    assert.equal(revoked.authorized, false);
    assert.equal(revoked.cursor, null);
    assert.equal(await control({ action: 'grant' }), 403);
    assert.equal((await apply('uninstall')).version, 0);
    await read('workspace', 403);
    assert.equal((await apply('install')).authorized, false);
    await read('workspace', 403);
    await ok('authorize');
    await ok('enable');
    assert.equal((await read()).snapshot.digest, current.digest);
    assert.equal((await ok('status')).instance, revoked.instance);
    console.log('PASS managed restart, independent stop/enable, browser revoke, uninstall, fresh grant and retained facts');
    return;
  }

  const catalog = await terminal('inspect');
  assert.equal(catalog.profiles.length, handoff ? 1 : 2);
  await openMap();
  await page.locator('[data-mp-state=personal]').waitFor();
  assert.equal((await apply('install')).authorized, false);
  await read('workspace', 403);
  assert.equal(await control({ action: 'grant' }), 403);
  assert.equal((await ok('authorize')).enabled, false);
  await read('workspace', 403);
  assert.equal((await ok('enable')).running, true);
  await click('重新连接并读取');
  await page.locator('[data-mp-app]').waitFor();
  const snapshot = (await read()).snapshot;
  assert.equal(snapshot.requirements.length, 1);
  assert.equal(JSON.stringify(snapshot).includes('DOC-101-DESIGN'), member === 'zhou');
  assert.equal((await read('viewer')).viewer.personId, member === 'zhou' ? 'P-ZHOU' : 'P-LIN');
  if (review) {
    await page.setViewportSize({ width: 1440, height: 900 });
    const app = page.locator('[data-mp-app]');
    const connection = page.getByRole('button', { name: '合成数据与连接', exact: true });
    const ask = async (text, count, expected) => {
      await send(text);
      const summary = page.getByText(/本地演练 · 已读取业务版本/);
      await expect(summary).toHaveCount(count);
      await expect(summary.last()).toContainText(expected);
      return summary.last();
    };
    // Lin exercises the parent requirement across restart. On Zhou's
    // installation, ask for the full task projection as well as the plan.
    await page.locator('[data-label="R-101"]').click();
    await page.getByText('Release preparation', { exact: true }).first().click();
    const inspector = page.locator('#mp-inspector');
    await inspector.locator('[data-target="PH-101-1"]').click();
    await inspector.locator('[data-target="' + taskId + '"]').click();
    await inspector.locator('[data-associate="' + taskId + '"]').click();
    await click('关联并设为主目标');
    await click('确认设为主目标');
    await page.getByRole('button', { name: '取消主目标' }).waitFor();
    await click('回到会话');
    await expect.poll(async () => (await read()).snapshot.version, { timeout: 21000 }).toBe(2);
    const old = (await read()).snapshot;
    assert.equal(old.unread.length, 1);
    await ask('现在的正式交付日是哪一天？', 1, '2026-12-18 → 2026-12-20');
    await map();
    if (await page.locator('#mp-inspector').isVisible()) await click('关闭详情');
    await click('合成数据与连接');
    await click('报告交付日与验收日混淆');
    await expect(app).toContainText('已收到你的报告');
    await expect(connection).toContainText('交付待核');
    const report = { action: 'report-schedule', version: 2, digest: old.digest, receipt: old.scheduleReview.reportReceipt };
    assert.equal(await control(report), 200);
    assert.equal(await control({ ...report, approved: true }), 400);
    assert.equal(await control({ action: 'approve' }), 403);
    await page.keyboard.press('Escape');
    await click('返回会话');
    const pending = await ask('反馈有没有收到？', 2, '交付日待核');
    await expect(pending).not.toContainText('2026-12-20');
    const unavailable = page.getByText(/本地演练未取得业务摘要/);
    const contexts = page.getByText(/业务上下文 · 已授权当前任务/);
    await send('读取业务上下文');
    await expect(unavailable).toHaveCount(1);
    await expect(contexts).toHaveCount(0);
    await map();
    await click('合成数据与连接');
    await expect(app).toContainText('来源字段异常已记录', { timeout: 22000 });
    const queued = await ok('status');
    assert.equal(queued.cursor, 7);
    assert.equal(queued.review.revision, 3);
    const decision = await terminal('verify');
    assert.equal(decision.status, 'confirm');
    assert.equal(decision.target.unchanged, '2026-12-18');
    assert.equal((await read()).snapshot.digest, old.digest);
    await ok('confirm ' + decision.ticket);
    await page.locator('[data-mp-state=quarantined]').waitFor();
    await expect(app).toHaveCount(0);
    await read('workspace', 409);
    await read('workspace?version=2', 409);
    await click('返回会话');
    const denied = await ask('核实错误后还能看到旧改期吗？', 3, '已隔离错误排期');
    await expect(denied).not.toContainText('2026-12-20');
    await send('读取业务上下文');
    await expect(unavailable).toHaveCount(2);
    await expect(contexts).toHaveCount(0);
    await openMap();
    await page.locator('[data-mp-state=quarantined]').waitFor();
    assert.equal((await terminal('correct')).status, 'blocked');
    assert.equal((await apply('approve')).review.phase, 'approved');
    await read('workspace', 409);
    await ok('correct');
    await click('重新连接并读取');
    await expect(app).toHaveAttribute('data-version', '3');
    await expect(connection).toContainText('已纠偏');
    const fixed = (await read()).snapshot;
    assert.equal(fixed.requirements[0].currentPlan, '2026-12-18');
    assert.deepEqual(fixed.requirements[0].changes, []);
    assert.deepEqual(fixed.unread, []);
    await read('workspace?version=2', 403);
    await click('返回会话');
    const restored = await ask('重新核对第七版', 4, '2026-12-18');
    await expect(restored).not.toContainText('→');
    await send('读取业务上下文');
    await expect(contexts).toHaveCount(1);
    await expect(contexts.first()).toContainText(taskId);
    await expect(contexts.first()).toContainText('观察版本　3');
    await map();
    await ok('resume');
    await expect(app).toHaveAttribute('data-version', '4', { timeout: 12000 });
    await expect(connection).toContainText('已复验');
    const latest = (await read()).snapshot;
    assert.equal(latest.requirements[0].changes.length, 1);
    assert.equal(latest.unread.length, 1);
    assert.equal((await ok('status')).cursor, 8);
    await click('返回会话');
    await send('读取业务上下文');
    await expect(contexts).toHaveCount(2);
    await expect(contexts.last()).toContainText('观察版本　4');
    const final = await ask('最近一次正式改期的依据是什么？', 5, '2026-12-18 → 2026-12-22');
    await expect(final).toContainText('CEDAR-8');
    await expect(final).not.toContainText('2026-12-20');
    console.log('PASS installed Cedar review, pending and isolation, two decisions, corrected 18 and only 18 → 22 in the same session');
    return;
  }
  if (handoff) {
    const [profile] = catalog.profiles;
    assert.equal(profile.format, 'change-desk.trial/1');
    const status = await ok('status');
    assert.equal(status.account, 'linden-' + member);
    assert.equal(status.activeDigest, profile.digest);
    assert.equal(status.cursor, 6);
    if (installed) {
      assert.equal(status.activeDigest, installed.activeDigest);
      assert.notEqual(status.instance, installed.instance);
      assert.notEqual(status.account, installed.account);
    }
    installed = status;
    assert.equal((await terminal('upgrade')).status, 'blocked');
    assert.equal((await terminal('calendar-on')).status, 'blocked');
    if (member === 'lin') await read('workspace?objectId=DOC-101-DESIGN', 404);
    await page.setViewportSize({ width: 1440, height: 900 });
    const app = page.locator('[data-mp-app]');
    await page.locator('[data-label="R-101"]').click();
    await expect(app).toHaveAttribute('data-version', '2', { timeout: 21000 });
    await page.locator('[data-day-summary="2026-12-15"]').click();
    await page.locator('[data-reading="R-101/change/0"]').click();
    const panel = app.locator('#mp-inspector');
    const chosen = panel.locator('.wn-record[data-chosen=true]');
    await chosen.locator('summary').click();
    await expect(chosen).toContainText('BAY-7');
    await expect(chosen).toContainText('change-desk/linden/bay/R-101/shipOn');
    await expect(chosen).toContainText('2026-12-18 → 2026-12-21');
    await expect(app).toHaveAttribute('data-version', '3', { timeout: 23000 });
    await expect(chosen).toContainText('当前交付计划 2026-12-23');
    await panel.locator('[data-target="R-101/change/1"]').click();
    await expect(chosen).toContainText('追加跨区复核');
    const row = (await read()).snapshot.requirements[0];
    assert.deepEqual(row.nextNode, snapshot.requirements[0].nextNode);
    assert.deepEqual(row.changes.map(change => change.basis.id), ['BAY-7', 'BAY-8']);
    assert.equal((await ok('status')).cursor, 8);
    await panel.locator('[data-target="R-101"]').click();
    await panel.locator('[data-associate="R-101"]').click();
    await click('关联并设为主目标');
    await click('确认设为主目标');
    await page.getByRole('button', { name: '取消主目标' }).waitFor();
    await click('回到会话');
    await send('核对本次改期及发布依据');
    const summary = page.getByText(/本地演练 · 已读取业务版本/);
    await expect(summary).toHaveCount(1);
    await expect(page.getByText(/本地演练未取得业务摘要/)).toHaveCount(0);
    await expect(summary).toContainText('2026-12-21 → 2026-12-23');
    await expect(summary).toContainText('BAY-8');
    if (member === 'lin') {
      await ok('revoke');
      await read('workspace?version=2', 403);
      await send('撤权后不可读取');
      await expect(page.locator('body')).toContainText('未取得业务摘要');
    }
    console.log('PASS installed DSH package, scope, two live changes, linked native Turn', member, profile.digest);
    return;
  }
  if (member === 'lin') {
    assert.equal((await apply('upgrade')).calendar, false);
    await page.locator('[data-mp-state=personal]').waitFor();
    assert.equal((await terminal('calendar-on')).status, 'blocked');
    assert.equal(await control({ action: 'calendar-next' }), 403);
    await read('workspace?objectId=DOC-101-DESIGN', 404);
    await click('重新连接并读取');
    await page.locator('[data-mp-app]').waitFor();
    await expect.poll(async () => (await read()).snapshot.version, { timeout: 20000 }).toBeGreaterThan(1);
    assert.equal((await read()).snapshot.workCalendar, undefined);
    assert.ok(!JSON.stringify(await read('workspace?version=1')).includes('DOC-101-DESIGN'));
    console.log('PASS second installed DSH profile, release read without restricted attachment or calendar');
    return;
  }
  await singleRouteReturn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await singleRouteReturn(page);
  await detail();
  await click('关联并设为主目标');
  await click('确认设为主目标');
  await page.getByRole('button', { name: '取消主目标' }).waitFor();
  await click('回到会话');
  const accepted = count => expect(page.getByText(/本地演练 · 已读取业务版本/)).toHaveCount(count);
  await send('个人接入核对交付');
  await accepted(1);
  assert.equal((await apply('upgrade')).calendar, false);
  await send('升级后沿用本人的主目标');
  await accepted(2);
  await ok('disable');
  await send('停用期间不可读取');
  await expect(page.locator('body')).toContainText('未取得业务摘要');
  await ok('enable');
  await send('重新启用后沿用本人的主目标');
  await accepted(3);
  await click('业务关联');
  await expect(page.locator('[data-native-turn]')).toHaveCount(3);
  await click('关闭');
  await ok('calendar-on');
  await map();
  if (await page.locator('#mp-inspector').isVisible()) await click('关闭详情');
  await click('合成数据与连接');
  await click('模拟调休通知');
  await page.locator('[data-calendar-source="2"]').waitFor();
  await page.keyboard.press('Escape');
  await click('返回会话');
  await expect.poll(async () => (await read()).snapshot.version, { timeout: 20000 }).toBeGreaterThan(1);
  await send('核对版本变化');
  await accepted(4);
  await expect(page.locator('body')).toContainText('CEDAR-');
  await expect.poll(async () => (await read()).snapshot.version, { timeout: 22000 }).toBe(3);
  await send('再次核对最新依据');
  await accepted(5);
  await expect(page.locator('body')).toContainText('CEDAR-8');
  const before = (await read()).snapshot;
  assert.equal(before.workCalendar.revision, 2);
  assert.equal((await apply('rollback')).version, 1);
  const after = (await read()).snapshot;
  assert.equal(after.digest, before.digest);
  assert.equal(after.workCalendar?.entries, undefined);
  await send('回退后核对最新依据');
  await accepted(6);
  await expect(page.getByText(/本地演练 · 已读取业务版本/).last()).toContainText('CEDAR-8');
  console.log('PASS installed DSH terminal, consent, v2 calendar, two audited changes, native delivery and rollback');
}

// Also ask before the first publication, with the ordinary terminal and
// short confirmation code. No earlier Turn may warm up the session.
async function firstQuestion({ terminal, map, detail, click, page, send }) {
  await terminal('inspect', /输入 install 查看安装范围/);
  const ticket = await terminal('install', /确认本地操作请在两分钟内输入 confirm ([a-f0-9]{6})/);
  await terminal('confirm ' + ticket, /请输入 authorize/);
  await terminal('authorize', /输入 enable 开始读取/);
  await terminal('enable', /已启用/);
  await map();
  await detail();
  await click('关联并设为主目标');
  await click('确认设为主目标');
  await page.getByRole('button', { name: '取消主目标' }).waitFor();
  await click('回到会话');
  await send('核对第一次交付');
  const summary = page.getByText(/本地演练 · 已读取业务版本/);
  await expect(summary).toHaveCount(1);
  await expect(summary).toContainText('R-101');
  await expect(page.getByText(/本地演练未取得业务摘要/)).toHaveCount(0);
  console.log('PASS first linked Turn with ordinary terminal inside repository');
}

async function reviewBeforeRestart(ui) {
  const { page, map, click, send, terminal } = ui;
  await firstQuestion(ui);
  const messages = page.getByText(/本地演练 · 已读取业务版本/);
  await expect(messages.last()).toContainText('2026-12-18');
  const read = async () => (await (await page.request.get(new URL('/__worknerve_next/workspace', page.url()).href)).json()).snapshot;
  await expect.poll(async () => (await read()).scheduleReview?.diagnostic, { timeout: 34000 }).toBe(true);
  assert.equal((await read()).scheduleReview.reported, false);
  await send('来源是否有异常？');
  await expect(messages).toHaveCount(2);
  await expect(messages.last()).toContainText('交付日待核');
  await expect(messages.last()).not.toContainText('2026-12-20');
  await map();
  if (await page.locator('#mp-inspector').isVisible()) await click('关闭详情');
  await click('合成数据与连接');
  await click('报告交付日与验收日混淆');
  await expect(page.locator('[data-mp-app]')).toContainText('已收到你的报告');
  const verify = await terminal('verify', /同意本次合成操作请在两分钟内输入 confirm ([a-f0-9]{6})/);
  await terminal('confirm ' + verify, /已隔离。输入 approve/);
  await page.locator('[data-mp-state=quarantined]').waitFor();
  const approve = await terminal('approve', /同意本次合成操作请在两分钟内输入 confirm ([a-f0-9]{6})/);
  await terminal('confirm ' + approve, /输入 correct/);
  await terminal('reject', /已隔离。输入 approve/);
  console.log('PASS ordinary terminal, diagnostic while workspace closed, member report, isolated on rejected revision');
}

async function reviewAfterRestart({ page, openMap, click, terminal }) {
  await terminal('status', /已隔离。输入 approve/);
  // No polling, clock adjustment or grace period. Both HTTP rereads must
  // work immediately, even though the first request now starts at since=6.
  const approve = await terminal('approve', /同意本次合成操作请在两分钟内输入 confirm ([a-f0-9]{6})/);
  await openMap();
  await page.locator('[data-mp-state=quarantined]').waitFor();
  await terminal('confirm ' + approve, /输入 correct/);
  await terminal('correct', /已纠正第 7 版排期/);
  await click('重新连接并读取');
  const app = page.locator('[data-mp-app]');
  await expect(app).toHaveAttribute('data-version', '3');
  await terminal('resume', /等待第 8 版/);
  await expect(app).toHaveAttribute('data-version', '4');
  await terminal('status', /已复验第 8 版改期/);
  console.log('PASS first approval preview immediately after quarantined restart, reread and recovery');
}

async function firstEnable({ terminal, page }) {
  for (const action of ['install', 'upgrade']) {
    const proposal = await terminal(action);
    assert.equal(proposal.status, 'confirm');
    assert.equal((await terminal('confirm ' + proposal.ticket)).status, 'ok');
  }
  assert.equal((await terminal('authorize')).status, 'ok');
  const results = await terminal('enable\ncalendar-on');
  assert.deepEqual(results.map(r => r.status), ['ok', 'ok']);
  assert.deepEqual(results.map(r => [r.state.calendar, r.state.cursor]), [[false, 6], [true, 6]]);
  const state = (await terminal('status')).state;
  assert.deepEqual([state.running, state.calendar, state.cursor], [true, true, 6]);
  const snapshot = async () => {
    const response = await page.request.get(new URL('/__worknerve_next/workspace', page.url()).href);
    assert.equal(response.status(), 200);
    return (await response.json()).snapshot;
  };
  await expect.poll(async () => (await snapshot()).workCalendar?.state).toBe('current');
  await expect.poll(async () => (await snapshot()).version, { timeout: 20000 }).toBeGreaterThan(1);
  assert.equal((await terminal('status')).state.cursor, 7);
  console.log('PASS pasted first enable and calendar-on started both independent readers');
}

async function verifyTargets({ page, map, click, send, button }) {
  const id = 'T-101-3-1';
  const panel = page.locator('#mp-inspector');
  const results = panel.locator('[data-results="' + id + '"]');
  const app = page.locator('[data-mp-app]');
  await map();
  await page.locator('[data-label="R-101"]').click();
  await page.getByText('Release preparation', { exact: true }).first().click();
  await panel.locator('[data-target="PH-101-4"]').click();
  await expect(panel).toContainText('0 / 1 项通过');
  await expect(panel.locator('[data-target="' + id + '"]')).toContainText('尚未恢复');
  await panel.locator('[data-target="' + id + '"]').click();
  await expect(results).toContainText('尚未恢复');
  await panel.locator('[data-associate="' + id + '"]').click();
  await click('关联并设为主目标');
  await click('确认设为主目标');
  await button('取消主目标').waitFor();
  const read = async (query = '') => {
    const response = await page.request.get(new URL('/__worknerve_next/workspace' + query, page.url()).href);
    assert.equal(response.status(), 200);
    return response.json();
  };
  for (const [version, outcome, note, message] of [
    [1, 'failed', '尚未恢复', '尚未恢复'],
    [2, 'mixed', '结果不一致', '结果不一致'],
    [3, 'unresolved', '来源断连', '来源断连'],
    [4, 'passed', '复测通过', '尝试 52 复测通过']
  ]) {
    if (version !== 1) {
      await click('模拟来源更新');
      await expect(app).toHaveAttribute('data-version', String(version));
    }
    await expect(results).toContainText(note);
    await expect(results).toContainText('pipeline-a');
    if (version > 1) {
      await expect(results).toContainText('pipeline-b');
      await expect(results).toContainText('signature');
    }
    await expect(panel).toContainText('回退检查未通过');
    const { verification, requirement } = await read('?requirementId=R-101');
    assert.equal(requirement.lifecycle, 'active');
    assert.equal(verification.checks[0].result, outcome);
    assert.equal(verification.releases[0].passed, Number(version === 4));
    assert.deepEqual((await read('?taskId=' + id)).check, verification.checks[0]);
    assert.deepEqual((await read()).snapshot.verification, verification);
    assert.ok(await panel.locator('.wn-reading').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (!await button('回到会话').isVisible()) await panel.locator('[data-associate="' + id + '"]').click();
    await click('回到会话');
    await send(prompt);
    const summary = page.getByText(/本地演练 · 已读取业务版本/);
    await expect(summary).toHaveCount(version);
    await expect(summary.last()).toContainText('已读取业务版本 ' + version);
    await expect(summary.last()).toContainText(message);
    await expect(summary.last()).toContainText('pipeline-a / rollback');
    if (version === 2) {
      await expect(summary.last()).toContainText('pipeline-b / rollback');
      await expect(summary.last()).not.toContainText('复测通过');
    }
    if (version < 4) {
      await click('业务关联');
      await page.locator('[data-open-business="' + id + '"]').click();
    }
  }
  console.log('PASS independent sources, same attempt number, distinct targets, disconnect and recovery on one native session');
}

// The trial host is stopped. Use the normal observation boundary to record
// an unnumbered B failure and then try to omit it while B is disconnected.
async function missingTestOnRestart() {
  const { createNextGenWorkspaceRuntime } = await import('@worknerve/dsh-plugin/backend');
  const { verificationTrial } = await import('../../packages/dsh-plugin/src/backend/verification-trial.ts');
  const runtime = createNextGenWorkspaceRuntime({ databasePath: join(state, 'worknerve-nextgen-workspace.sqlite') });
  try {
    const next = verificationTrial(4);
    next.sourceRevision = 5;
    const failure = { ...next.events.find(e => e.source === 'pipeline-b'), id: 'failed-b',
      at: '2026-12-15T11:18:00+08:00', type: 'test-failed', label: 'B 回退失败' };
    delete failure.attemptId;
    next.observedAt = next.testSources[1].observedAt = failure.at;
    next.events.push(failure);
    assert.equal((await runtime.ingest(next)).version, 5);
    next.sourceRevision++;
    next.events.pop();
    next.observedAt = next.testSources[0].observedAt = '2026-12-15T11:20:00+08:00';
    next.testSources[1].state = 'disconnected';
    assert.equal((await runtime.ingest(next)).status, 'conflict');
  } finally { runtime.close(); }
}

async function verificationRestart({ page, click, send, control }) {
  await page.getByText(prompt, { exact: true }).first().click();
  await send('重启后核对同一目标');
  const summary = page.getByText(/本地演练 · 已读取业务版本/);
  await expect(summary).toHaveCount(5);
  await expect(summary.last()).toContainText('尝试 51 未通过，尝试 52 复测通过');
  await expect(summary.last()).toContainText('验证通过 0 / 1 项');
  await expect(summary.last()).toContainText('pipeline-b / rollback');
  await expect(summary.last()).toContainText('尚未恢复');
  const response = await page.request.get(new URL('/__worknerve_next/workspace?requirementId=R-101', page.url()).href);
  assert.equal((await response.json()).verification.releases[0].passed, 0);
  await click('业务关联');
  await page.locator('[data-open-business="T-101-3-1"]').click();
  const panel = page.locator('#mp-inspector');
  await expect(panel).toContainText('测试记录 · 共 5 轮');
  await expect(panel).toContainText('B 回退失败');
  await expect(panel).toContainText('尚未恢复');
  await panel.locator('[data-target]').filter({ hasText: '回退检查未通过' }).click();
  await expect(panel).toContainText('pipeline-a');
  await expect(panel).toContainText('rollback');
  await expect(panel).toContainText('51');
  assert.equal(await control({ action: 'revoke' }), 200);
  await expect(panel).toHaveCount(0);
  for (const query of ['?taskId=T-101-3-1', '?version=2']) {
    const response = await page.request.get(new URL('/__worknerve_next/workspace' + query, page.url()).href);
    assert.equal(response.status(), 403);
  }
  await click('返回会话');
  await send('撤权之后');
  await expect(page.getByText(/本地演练未取得业务摘要/)).toHaveCount(1);
  await expect(summary).toHaveCount(5);
  console.log('PASS authorized history after restart and revocation blocking any new delivery');
}

async function taskOverlap({ page, map, control }) {
  await map();
  for (const revision of [14, 15, 16]) {
    // Independent same-origin controls can overlap even though one map
    // disables its own advance button until a reply arrives.
    const { replies, snapshot } = await page.evaluate(async () => {
      const post = async action => (await fetch('/__worknerve_next/control', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action })
      })).json();
      const replies = await Promise.all([post('task-harbour-disconnect'), post('next')]);
      const { snapshot } = await (await fetch('/__worknerve_next/workspace', { cache: 'no-store' })).json();
      return { replies, snapshot };
    });
    assert.deepEqual(replies.map(r => r.result?.status), ['ok', 'ok']);
    assert.equal(snapshot.sourceRevision, 1);
    assert.deepEqual(snapshot.taskSources.map(s => [s.state, s.revision]), [['unavailable', 81], ['current', revision]]);
    assert.equal(snapshot.taskSources[1].receivedIn, replies[1].result.version);
    await expect(page.locator('[data-mp-app]')).toHaveAttribute('data-version', String(snapshot.version));
    if (revision < 16) assert.equal(await control({ action: 'task-harbour-reconnect' }), 200);
  }
  console.log('PASS installed DSH: concurrent disconnect and joint refresh preserve three independent source receipts');
}

async function taskRefresh({ page, map, button, click, send, control }, restarted) {
  const app = page.locator('[data-mp-app]');
  const panel = page.locator('#mp-inspector');
  const info = page.locator('.wn-connection');
  const links = page.locator('[data-native-binding]');
  const answers = page.getByText(/本地演练 · 已读取业务版本/);
  const sample = async () => {
    const url = new URL('/__worknerve_next/workspace', page.url());
    return (await (await page.request.get(url.href)).json()).snapshot;
  };
  const step = async (label, version) => {
    await click(label);
    await expect(app).toHaveAttribute('data-version', String(version));
    await expect(info).toContainText('需求第 1 版');
    const current = await sample();
    assert.equal(current.sourceRevision, 1);
    return current;
  };
  const stale = async () => {
    await expect(answers.last()).toContainText('来源断连，当前待核');
    await expect(answers.last()).not.toContainText('无新增');
    await expect(answers.last()).toContainText('第 14 版');
    await expect(answers.last()).toContainText('核对交付边界');
    await expect(answers.last()).not.toContainText('星港');
  };
  if (!restarted) {
    await map();
    await click('返回会话');
    await map();
    await app.getByRole('button', { name: '搜索', exact: true }).first().click();
    await app.getByRole('combobox', { name: '搜索业务对象' }).fill('TASK-209');
    await app.getByRole('option').filter({ hasText: '青禾' }).click();
    await click('查看当前对象详情');
    await panel.locator('[data-associate]').click();
    await click('关联并设为主目标');
    await click('确认设为主目标');
    await button('取消主目标').waitFor();
    await click('回到会话');
    await send(prompt);
    await expect(answers.last()).toContainText('核对交付范围');
    await click('业务关联');
    await links.locator('[data-open-business]').click();
    await expect(panel).toContainText('第 13 版');
    const original = await sample();
    await click('合成数据与连接');
    await step('断开星港', 2);
    const renamed = await step('更新青禾', 3);
    assert.equal(renamed.taskBaseDigest, original.taskBaseDigest);
    assert.deepEqual(renamed.taskSources.map(s => [s.state, s.revision]), [['unavailable', 81], ['current', 14]]);
    await expect(info).toContainText('断连，当前待核');
    await page.keyboard.press('Escape');
    await click('返回会话');
    await send('核对改名');
    await expect(answers).toHaveCount(2);
    await expect(answers.last()).toContainText('目标名称');
    await expect(answers.last()).toContainText('核对交付边界');
    await expect(answers.last()).not.toContainText('断连');
    await click('业务关联');
    await links.locator('[data-open-business]').click();
    await expect(panel).toContainText('核对交付边界');
    const camera = () => app.evaluate(el => {
      const { depth, center, scroll, timeScale, task, focus } = el.dataset;
      return { depth, center, scroll, timeScale, task, focus };
    });
    const before = await camera();
    assert.equal(await control({ action: 'task-meadow-disconnect' }), 200);
    await expect(app).toHaveAttribute('data-version', '4');
    await expect(panel).toContainText('上次确认待开始，当前待核');
    assert.deepEqual(await camera(), before);
    await click('返回会话');
    await send('断连核对');
    await expect(answers).toHaveCount(3);
    await stale();
    console.log('PASS installed DSH: rename and outage at fixed requirement revision, in-place map and same session target');
    return;
  }
  await page.getByText(prompt, { exact: true }).first().click();
  await send('重启后断连核对');
  await expect(answers).toHaveCount(4);
  await stale();
  await click('业务关联');
  await expect(links).toContainText('来源断连，当前待核');
  await links.locator('[data-open-business]').click();
  await click('合成数据与连接');
  const restored = await step('恢复青禾', 5);
  assert.deepEqual(restored.taskSources.map(s => [s.state, s.revision, s.receivedIn]),
    [['unavailable', 81, 1], ['current', 14, 3]]);
  await step('恢复星港', 6);
  await step('更新星港', 7);
  await expect(info).toContainText('任务暂缺');
  await page.keyboard.press('Escape');
  await click('返回会话');
  await send('恢复核对');
  await expect(answers).toHaveCount(5);
  await expect(answers.last()).toContainText('有变化');
  await expect(answers.last()).toContainText('核对交付边界');
  await expect(answers.last()).toContainText('第 14 版');
  await expect(answers.last()).not.toContainText('断连');
  await click('业务关联');
  await expect(links).toContainText('本次未返回任务');
  await click('关闭');
  await map();
  await click('合成数据与连接');
  await step('更新星港', 8);
  await step('断开青禾', 9);
  await page.keyboard.press('Escape');
  await click('返回会话');
  assert.equal(await control({ action: 'revoke' }), 200);
  assert.equal(await control({ action: 'task-meadow-publish' }), 403);
  await send('撤权核对');
  await expect(page.getByText(/本地演练未取得业务摘要/)).toHaveCount(1);
  await expect(answers).toHaveCount(5);
  console.log('PASS installed DSH: durable outage, same-checkpoint recovery, independent omission and immediate revocation');
}

async function taskRegrant({ page, openMap, click, control }) {
  await openMap();
  const current = async () => page.request.get(new URL('/__worknerve_next/workspace', page.url()).href);
  assert.equal((await current()).status(), 403);
  assert.equal(await control({ action: 'task-harbour-publish' }), 403);
  await click('恢复合成授权');
  await click('重新连接并读取');
  const app = page.locator('[data-mp-app]');
  await expect(app).toHaveAttribute('data-version', '9');
  await click('合成数据与连接');
  await click('更新已连接的任务来源');
  await expect(app).toHaveAttribute('data-version', '10');
  const snapshot = (await (await current()).json()).snapshot;
  assert.deepEqual(snapshot.taskSources.map(s => [s.state, s.revision, s.coverage]),
    [['current', 84, 'withdrawn'], ['unavailable', 14, 'observed']]);
  assert.equal(snapshot.sourceRevision, 1);
  console.log('PASS installed DSH: inactive restart and explicit grant restore independent publisher positions and disconnection');
}

async function taskIdentity({ page, map, button, click, send, control }, restarted) {
  const app = page.locator('[data-mp-app]');
  const panel = page.locator('#mp-inspector');
  const links = page.locator('[data-native-binding]');
  const answers = page.getByText(/本地演练 · 已读取业务版本/);
  const locate = async (source, title) => {
    await app.getByRole('button', { name: '搜索', exact: true }).first().click();
    await app.getByRole('combobox', { name: '搜索业务对象' }).fill('TASK-209');
    await expect(app.getByRole('option')).toHaveCount(2);
    await app.getByRole('option').filter({ hasText: source }).click();
    await click('查看当前对象详情');
    await expect(panel).toContainText(title);
    await panel.locator('[data-associate]').click();
    await button('回到会话').waitFor();
    await expect(links.locator('[data-native-turn]')).toHaveCount(0);
  };
  const focus = async source => {
    await click('关联并设为主目标');
    await expect(links).toContainText(source + ' · TASK-209');
    await click('确认设为主目标');
    await button('取消主目标').waitFor();
  };
  const next = async version => {
    if (await panel.isVisible()) await page.keyboard.press('Escape');
    await click('合成数据与连接');
    await page.locator('#mp-next-btn').click();
    await expect(app).toHaveAttribute('data-version', String(version));
  };
  if (!restarted) {
    await map();
    await click('返回会话');
    await map();
    await locate('星港', '核对回退步骤');
    await focus('星港');
    await panel.locator('[data-related-session]').click();
    await send(prompt);
    await expect(answers.last()).toContainText('星港 · TASK-209');
    await expect(answers.last()).not.toContainText('青禾');
    await map();
    await locate('青禾', '核对交付范围');
    await click('只关联');
    await click('确认只关联');
    await button('设为主目标').waitFor();
    await next(2);
    await click('返回会话');
    await send('缺席时核对');
    await expect(page.getByText(/本地演练未取得业务摘要/)).toHaveCount(1);
    await click('业务关联');
    await expect(links).toContainText('青禾 · TASK-209');
    await expect(links).toContainText('核对交付边界');
    await expect(links).not.toContainText('星港');
    await links.locator('[data-open-business]').click();
    await expect(panel).toContainText('核对交付边界');
    await next(3);
    await click('返回会话');
    await click('业务关联');
    await expect(links.locator('[data-native-turn]')).toHaveCount(1);
    await expect(links).toContainText('复核回退清单');
    await expect(links).not.toContainText('青禾');
    await links.locator('[data-open-business]').click();
    await expect(panel).toContainText('复核回退清单');
    await panel.locator('[data-associate]').click();
    await expect(links.locator('[data-native-turn]')).toHaveCount(1);
    await links.locator('[data-related-session]').click();
    console.log('PASS installed DSH: distinguish same-number tasks, temporary gap, exact return and original activities');
    return;
  }
  await page.getByText(prompt, { exact: true }).first().click();
  await send('重启后核对');
  await expect(answers).toHaveCount(2);
  await expect(answers.last()).toContainText('星港 · TASK-209');
  await expect(answers.last()).toContainText('复核回退清单');
  await map();
  await locate('青禾', '复核分批策略');
  await focus('青禾');
  await click('回到会话');
  await send('核对新的关联');
  await expect(answers).toHaveCount(3);
  await expect(answers.last()).toContainText('青禾 · TASK-209');
  await expect(answers.last()).not.toContainText('星港');
  await map();
  await next(4);
  await click('返回会话');
  await click('业务关联');
  await expect(links.locator('[data-open-business]')).toHaveCount(0);
  await click('解除不可用关联');
  await expect(links).not.toContainText('TASK-209');
  await click('确认解除不可用关联');
  await button('解除不可用关联').waitFor();
  await click('关闭');
  assert.equal(await control({ action: 'revoke' }), 200);
  await send('撤权后核对');
  await expect(page.getByText(/本地演练未取得业务摘要/)).toHaveCount(2);
  await expect(answers).toHaveCount(3);
  console.log('PASS installed DSH: restart, new incarnation, assignment change, withdrawal, private cleanup and revocation');
}

// Drive the same controls in two isolated installed hosts. Fill the first
// fifteen visible choices via the authenticated prepare/confirm route, then
// use the actual inspector for the release prompt and sixteenth choice.
async function taskCapacity({ page, map, detail, click, button }, hidden) {
  const app = page.locator('[data-mp-app]');
  const panel = page.locator('#mp-inspector');
  const links = panel.locator('[data-native-binding]');
  await map();
  await click('返回会话');
  await map();
  const first = page.waitForRequest(r => r.url().endsWith('/__worknerve_next/control') && r.postDataJSON()?.mode === 'list');
  await detail();
  const { sessionId, workspaceId } = (await first).postDataJSON();
  const invoke = body => page.evaluate(async payload => {
    const response = await fetch('/__worknerve_next/control', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload) });
    return response.ok ? response.json() : { denied: response.status };
  }, { action: 'bindings', sessionId, workspaceId, ...body });
  const read = async id => {
    const response = await page.request.get(new URL('/__worknerve_next/workspace?requirementId=' + id, page.url()).href);
    return (await response.json()).requirement;
  };
  const requirement = id => ({ kind: 'requirement', requirementId: id, id });
  const { page: initial } = await invoke({ mode: 'list' });
  const prepare = { mode: 'prepare', version: 1, generation: initial.generation };
  const task = (await read('R-101')).phases.flatMap(p => p.tasks).find(t => t.reference?.source === '星港');
  assert.ok(task);
  for (let i = 0; i < 16; i++) {
    const target = i ? requirement('R-' + (100 + i)) : hidden ? { kind: 'task', id: task.id, requirementId: 'R-101' } : undefined;
    const { ticket } = await invoke({ ...prepare, revision: i, operation: target ? 'attach' : 'discard', target });
    assert.ok(ticket);
    assert.equal((await invoke({ mode: 'confirm', ticket })).receipt.revision, i + 1);
  }
  await page.keyboard.press('Escape');
  await click('合成数据与连接');
  await page.locator('#mp-next-btn').click();
  await expect(app).toHaveAttribute('data-version', '2');
  const target = requirement('R-116');
  const { page: visible } = await invoke({ mode: 'list', target });
  assert.deepEqual([visible.version, visible.revision, visible.links.length, visible.additionLimit], [2, 16, 15, 'release']);
  assert.deepEqual(await invoke({ ...prepare, target, version: 2, revision: 16, operation: 'attach' }), { denied: 403 });
  await app.getByRole('button', { name: '搜索', exact: true }).first().click();
  await app.getByRole('combobox', { name: '搜索业务对象' }).fill('R-116');
  await app.getByRole('option').filter({ has: page.getByText('需求', { exact: true }) }).first().click();
  await app.getByText(visible.target.title, { exact: true }).first().click();
  await panel.locator('[data-associate="R-116"]').click();
  await expect(links).toContainText('添加前请先确认释放名额');
  await expect(links).not.toContainText('TASK-209');
  await click('解除不可用关联');
  await button('确认解除不可用关联').waitFor();
  const preview = await links.locator('.wn-link-confirm').innerText();
  await click('取消');
  assert.equal((await invoke({ mode: 'list' })).page.revision, 16);
  await click('解除不可用关联');
  await click('确认解除不可用关联');
  await click('只关联');
  await click('确认只关联');
  await button('设为主目标').waitFor();
  const { page: full } = await invoke({ mode: 'list', target: requirement('R-117') });
  assert.deepEqual([full.revision, full.links.length, full.additionLimit], [18, 16, 'full']);
  return preview;
}

async function engineering({ page, send }) {
  let count = 0;
  const ask = async (text, expected) => {
    await send(text);
    const replies = page.getByText(/接入演练 · 本机合成/);
    await expect(replies).toHaveCount(++count, { timeout: 10000 });
    await expect(replies.last()).toContainText(expected);
    return replies.last();
  };
  await ask('核对 缺证', '部署的流程');
  await ask('补证', '没有对应的企业字段定义');
  await ask('冻结 shipOn', '已阻止冻结');
  await ask('核对 冲突', '部署的流程');
  await ask('补证', '定义与编辑字段冲突');
  await ask('停止', '核对 linden');
  for (const [deployment, evidence, mode, field] of [
    ['linden', 'WORKSHOP-7', '新组合', 'shipOn'],
    ['orchid', 'ORCHID-7', '复用', 'plannedDate'],
    ['cedar', 'CEDAR-7', '复用', 'shipOn'],
    ['orchid 对照', '完整的一版分页', '修订', 'shipOn'],
    ['cedar 对照', '完整的一版分页', '修订', 'plannedDate'],
    ['linden 对照', '完整的一版分页', '新组合', 'plannedDate']
  ]) {
    await ask('核对 ' + deployment, evidence);
    const ready = await ask('补证', mode);
    await expect(ready).toContainText('冻结 ' + field);
    if (deployment === 'linden') {
      await ask('冻结 plannedDate', '没有冻结');
      await ask('批准并安装', '核对 linden');
    }
    const result = await ask('冻结 ' + field, '独立验证通过');
    await expect(result).not.toContainText(/holdout|DECISION-8|reader|2026-12-24/);
    if (deployment === 'linden') {
      const out = (await result.innerText()).match(/exports\/([a-f0-9]{64})/)[1];
      const folder = join(state, 'engineering', 'exports', out);
      assert.deepEqual((await readdir(folder)).sort(), ['report.json', 'schedule.json']);
      for (const file of ['report.json', 'schedule.json'])
        assert.deepEqual(await readFile(join(folder, file)), await readFile(join(root, 'examples/change-desk', file)));
      await cp(folder, join(state, 'portable'), { recursive: true });
    }
  }
  console.log('PASS installed workshop: native first Turn, six assignments, missing/conflicting evidence, exact portable bytes');
}

// Stay on the same native conversation while the independently running
// publisher advances. No map reads or synthetic Turn injection drive it.
async function sessionChanges({ page, send, map, detail, click, button, terminal }, restart) {
  const prompt = '核对这项工作的交付变动';
  const responses = page.getByText(/本地演练 · 已读取业务版本|本地演练未取得业务摘要/);
  async function ask(n) {
    await send(n === 1 ? prompt : '第 ' + n + ' 次核对');
    await expect(responses).toHaveCount(n, { timeout: 15000 });
    return responses.last();
  }
  if (restart) {
    if (await button('打开侧边栏').isVisible()) await click('打开侧边栏');
    await page.getByText(prompt, { exact: true }).first().click();
    const latest = await ask(4);
    await expect(latest).toContainText('本次核对范围无新增变化');
    await expect(latest).toContainText('2026-12-22');
    await expect(latest).not.toContainText('CEDAR-');
    assert.equal((await terminal('revoke')).status, 'ok');
    const denied = await ask(5);
    await expect(denied).toContainText('未取得业务摘要');
    await expect(denied).not.toContainText(/CEDAR-|2026-12-/);
    console.log('PASS installed delivery evidence survives restart, revocation blocks the next read');
    return;
  }
  const install = await terminal('install');
  assert.equal(install.status, 'confirm');
  for (const command of ['confirm ' + install.ticket, 'authorize', 'enable'])
    assert.equal((await terminal(command)).status, 'ok');
  await map();
  await detail();
  await click('关联并设为主目标');
  await click('确认设为主目标');
  await button('取消主目标').waitFor();
  await click('回到会话');
  const first = await ask(1);
  await expect(first).toContainText('首次核对');
  await expect(first).toContainText('2026-12-18');
  await expect.poll(async () => {
    const response = await page.request.get(new URL('/__worknerve_next/workspace', page.url()).href);
    return (await response.json()).snapshot?.version;
  }, { timeout: 50000, intervals: [1000, 4000, 6000] }).toBe(3);
  await expect(page.locator('[data-mp-app]')).not.toBeVisible();
  const second = await ask(2);
  await expect(second).toContainText(/2026-12-18 → 2026-12-20[\s\S]*CEDAR-7[\s\S]*2026-12-20 → 2026-12-22[\s\S]*CEDAR-8/);
  const third = await ask(3);
  await expect(third).toContainText('本次核对范围无新增变化');
  await expect(third).not.toContainText('CEDAR-');
  console.log('PASS installed session received both schedule changes while the workspace was closed, then no repeat');
}

try {
  if (process.argv.includes('--session-changes')) {
    await trial(ui => sessionChanges(ui, false), 'zhou');
    await trial(ui => sessionChanges(ui, true), 'zhou');
  } else if (workshop) {
    await trial(engineering);
    for (const member of ['zhou', 'lin']) await trial(firstQuestion, member, 'import-' + member, true);
  } else if (refresh) {
    await trial(ui => taskRefresh(ui, false));
    await trial(ui => taskRefresh(ui, true));
    await trial(taskRegrant);
    await trial(taskOverlap, undefined, 'overlap');
  } else if (tasks) {
    await trial(ui => taskIdentity(ui, false));
    await trial(ui => taskIdentity(ui, true));
    let preview;
    await trial(async ui => { preview = await taskCapacity(ui, false); }, undefined, 'empty');
    await trial(async ui => { assert.equal(await taskCapacity(ui, true), preview); }, undefined, 'hidden');
    console.log('PASS installed DSH: identical prompts and admission for 15 visible links with or without a missing sixteenth');
  } else if (verification) {
    await trial(verifyTargets);
    await missingTestOnRestart();
    await trial(verificationRestart);
  } else if (review) {
    await trial(reviewBeforeRestart, 'lin', 'lin', true);
    await trial(reviewAfterRestart, 'lin', 'lin', true);
    await trial(ui => managed(ui, 'zhou'), 'zhou');
  } else if (handoff) {
    for (const member of ['zhou', 'lin']) await trial(firstQuestion, member, 'linden-' + member, true);
    await trial(ui => managed(ui, 'zhou'), 'zhou');
    await trial(ui => managed(ui, 'lin'), 'lin');
    await trial(ui => managed(ui, 'zhou', true), 'zhou');
  } else if (process.argv.includes('--adapter-trial')) {
    await trial(firstEnable, 'zhou', 'zhou-batch');
    await trial(ui => managed(ui, 'zhou'), 'zhou');
    await trial(ui => managed(ui, 'zhou', true), 'zhou');
    await trial(ui => managed(ui, 'lin'), 'lin');
  } else {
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
    const receipts = () => page.evaluate(async args => {
      const response = await fetch('/__worknerve_next/control', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args)
      });
      if (!response.ok) return [];
      const { page: bindings } = await response.json();
      return bindings.links.find(link => link.primary)?.activities.map(a =>
        [a.state, a.observation, a.endReason, Number.isSafeInteger(a.readVersion)]) ?? [];
    }, list);
    const completed = ['completed', 'observed', 'completed', true];
    await expect.poll(receipts).toEqual([completed]);
    await send('读取业务上下文');
    await expect(page.locator('body')).toContainText('业务上下文 · 已授权当前任务 ' + taskId);
    await expect(page.locator('body')).toContainText('正文需在工作台按当前授权单独读取');
    await expect.poll(receipts).toEqual([completed, completed]);
    await click('业务关联');
    await expect(page.locator('[data-open-business]')).toHaveCount(3);
    await expect(page.locator('[data-native-turn]')).toHaveCount(2);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-open-business="' + taskId + '"]').click();
    await panel.locator('[data-associate="' + taskId + '"]').click();
    await expect(panel.locator('[data-native-turn]')).toContainText(['已完成 · 已读版本', '已完成 · 已读版本']);
    await click('回到会话');
    await click('业务关联');
    await click('返回需求动态');
    await panel.locator('[data-associate="' + taskId + '"]').waitFor();
    await page.keyboard.press('Escape');
    await click('返回会话');
    console.log('PASS native links at three levels, task context and summary receipts, observed Turn ends, mobile round trip');
  });
  await trial(async ({ page, click, button, send, control }) => {
    await page.getByText(prompt, { exact: true }).first().click();
    await send('重启后核对目标');
    await expect(page.getByText(/本地演练 · 已读取业务版本/)).toHaveCount(2);
    await click('业务关联');
    await expect(page.locator('[data-native-turn]')).toHaveCount(3);
    await expect(page.locator('[data-native-turn]')).toContainText(Array(3).fill('已完成 · 已读版本'));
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
  }
} finally {
  if (dirname(await realpath(state)) === scratch && basename(state).startsWith('worknerve-native-test-'))
    await rm(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}
