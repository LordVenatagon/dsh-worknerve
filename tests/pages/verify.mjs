// Run the same user journeys against the single file before upload and the
// deployed project URL afterwards. A public demo has no API or remote assets.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';

const input = process.argv[2] ?? 'dist/pages/index.html';
const url = /^https?:\/\//.test(input) ? new URL(input) : pathToFileURL(input);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [width, height, reducedMotion] of [[1440, 900, 'no-preference'], [390, 844, 'reduce']]) {
    const page = await browser.newPage({ locale: 'zh-CN', hasTouch: width === 390, viewport: { width, height }, reducedMotion, serviceWorkers: 'block' });
    if (width === 390) await page.addInitScript(() => {
      Object.defineProperty(window, 'sessionStorage', {
        get() { throw new DOMException('Storage disabled', 'SecurityError'); }
      });
    });
    const errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/*', route => {
      const request = route.request();
      if (request.isNavigationRequest() && request.url() === url.href && request.method() === 'GET') return route.continue();
      errors.push('unexpected request ' + request.url());
      return route.abort();
    });
    const response = await page.goto(url.href);
    if (url.protocol !== 'file:') assert.equal(response.status(), 200);
    const app = page.locator('[data-mp-app]');
    const guide = page.locator('footer.guide');
    const open = name => guide.getByRole('link', { name }).click();
    const click = name => page.getByRole('button', { name, exact: true }).click();
    await expect(page).toHaveTitle(/DSH WorkNerve/);
    const today = await app.evaluate(el => {
      const d = new Date();
      const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
      return el.dataset.today === date && Math.abs(+el.dataset.center / 48 - Date.parse(date) / 86400000 - .5) < .001;
    });
    assert.ok(today, 'open at local today');
    const view = () => app.evaluate(el => ['center', 'scroll', 'depth', 'timeScale', 'target', 'filter'].map(k => el.dataset[k]));
    const failed = 'CHECK-T-104-4-4-failed';
    const opening = await view();
    await guide.getByRole('button', { name: '查看迁移测试' }).click();
    await expect(app).toHaveAttribute('data-target', 'PH-104-4');
    await guide.getByRole('button', { name: '查看第三轮' }).click();
    await expect(app).toHaveAttribute('data-event', failed);
    await expect(guide).toContainText('第三轮还缺 3 条回执');
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-target', 'PH-104-4');
    await page.keyboard.press('Escape');
    await expect.poll(view).toEqual(opening);
    if (width === 390) {
      await click('地图工具');
      await click('定位观察日 12/16');
    } else await app.locator('[data-source-day]').click();
    await expect(app).toHaveAttribute('lang', 'zh-CN');
    const language = async value => {
      if (width !== 390) await app.locator('[data-language]').click();
      const options = app.locator('[data-language-option]');
      await expect(options).toHaveCount(3);
      assert.ok(await options.evaluateAll(items => items.every(el => {
        const r = el.getBoundingClientRect(), p = el.parentElement.getBoundingClientRect();
        return r.left >= p.left - 1 && r.right <= p.right + 1 && r.top >= p.top - 1 && r.bottom <= p.bottom + 1
          && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      })), 'language options fit the themed control and remain clickable');
      await app.locator('[data-language-option="' + value + '"]').click();
    };
    const menu = async () => {
      if (width === 390) await app.locator('.wn-phone-head .wn-ctl').last().click();
    };
    const closeMenu = async () => { if (width === 390) await page.keyboard.press('Escape'); };
    const band = app.locator('[data-stage-span="PH-104-4"]');
    await expect(band).toBeVisible();
    await expect(app).toHaveAttribute('data-center', String((Date.parse('2026-12-16') / 86400000 + .5) * 48));
    const interval = async (mode, id, from, to, kind) => {
      const selector = '[data-ribbon="' + mode + '"][data-stage-span="' + id + '"]';
      const range = app.locator(selector);
      await expect(range).toHaveAttribute('data-source', kind);
      const endpoints = await range.evaluate(el => [+el.dataset.stageStart, +el.dataset.stageEnd]);
      assert.deepEqual(endpoints, [Date.parse(from) / 86400000, Date.parse(to) / 86400000 + 1]);
      return range;
    };
    const migration = mode => interval(mode, 'PH-104-4', '2026-12-13', '2026-12-16', 'plan');
    await migration('map');
    if (width === 1440) {
      await expect(band.locator('strong')).toHaveText('迁移测试');
      await expect(band.locator('[data-band-tick="PH-104-4"]')).toBeVisible();
      // A two-hour run and the earlier date supplied for its stage remain separate.
      const work = app.locator('[data-stage-span="PH-108-1"][data-source=tasks]');
      const duration = await work.evaluate(el => (+el.dataset.stageEnd - +el.dataset.stageStart) * 24);
      assert.ok(Math.abs(duration - 2) < .001);
      const paint = await work.locator(':scope > span').boundingBox();
      const date = await app.locator('[data-pin="PH-108-1"]').boundingBox();
      assert.ok(date.x + date.width < paint.x && paint.width < (await work.boundingBox()).width);
      await work.click({ trial: true });
      await app.locator('[data-pin="PH-108-1"]').click({ trial: true });
      const bars = app.locator('[data-ribbon=map]');
      const sizes = await bars.evaluateAll(items => items.map(el => {
        const { height, width } = el.querySelector('span').getBoundingClientRect();
        return { height, width, id: el.dataset.stageSpan, lane: el.dataset.stageLane };
      }));
      assert.ok(sizes.some(s => +s.lane > 0), 'parallel work has its own track');
      assert.ok(sizes.every(s => s.height === sizes[0].height && s.height >= 24), 'all visible stages have the same height');
      const length = id => sizes.find(s => s.id === id).width;
      assert.ok(Math.abs(length('PH-104-4') - 4 * length('PH-104-5')) < 1, 'four days and one day share a scale');
      assert.ok(Math.abs(length('PH-104-5') - 12 * length('PH-108-1')) < 1, 'two hours remain two hours');
      await expect(app.locator('[data-short-span="PH-108-1"]')).toContainText('2 小时');
      const original = await view();
      await app.locator('[data-date="2026-12-16"]').hover();
      await expect(band).toHaveAttribute('data-under-day', 'true');
      await expect(app.locator('[data-stage-span="PH-108-2"]')).toHaveAttribute('data-under-day', 'true');
      await expect(app.locator('[data-stage-span="PH-104-5"]')).toHaveAttribute('data-under-day', 'false');
      await band.hover();
      const slice = app.locator('[data-time-slice="PH-104-4"]');
      await expect(slice).toBeVisible();
      const projection = await slice.boundingBox(), span = await band.locator(':scope > span').boundingBox();
      assert.ok(Math.abs(projection.x - span.x) < 1 && Math.abs(projection.width - span.width) < 1);
      await expect(app.locator('[data-read-stage="PH-104-4"]')).toContainText('阶段计划 12/13 – 12/16');
      const preview = app.locator('[data-layer-preview="PH-104-4"]');
      await expect(preview).toBeVisible();
      await expect(preview.locator('[data-preview-fact="T-104-4-4"]')).toContainText('数据一致性检查');
      await expect(preview.locator('[data-preview-fact="T-104-4-2"]')).toContainText('异常回退演练');
      await expect(app.locator('[data-due="R-104"]')).toBeVisible();
      await app.locator('[data-map-layers]').hover();
      await expect(preview).toBeHidden();
      assert.deepEqual(await view(), original, 'reading across the calendar does not navigate');
      const change = app.locator('[data-change="R-101"]');
      await change.focus();
      await expect(app.locator('[data-shift=true]')).toBeVisible();
      await change.click();
      await expect(app.locator('#mp-inspector')).toContainText('2026-12-24 → 2026-12-26');
      await page.keyboard.press('Escape');
      await app.locator('[data-record-layer]').click();
      await expect(app).toHaveAttribute('data-timeline', 'records');
      await expect(app.locator('[data-material]').first()).toBeVisible();
      await click('阶段时间线');
      await expect(app).toHaveAttribute('data-timeline', 'stages');
      await expect.poll(view).toEqual(original);
    }
    const overview = await view();
    const layers = app.locator('[data-map-layers]'), row = app.locator('[data-layer-row="R-104"]');
    const items = app.locator('[data-layer-item]');
    const choose = async (...options) => {
      await layers.click();
      for (const option of options) await app.locator('[data-layer-option="' + option + '"]').click();
      await click('完成');
    };
    await choose('tasks', 'documents');
    await expect(layers).toBeFocused();
    if (width === 1440) {
      const group = app.locator('[data-layer-req="R-104"]:not([data-layer-size="1"])').first();
      const count = Number(await group.getAttribute('data-layer-size'));
      await group.click();
      await expect(items).toHaveCount(count);
      const member = app.locator('[data-layer-item^="T-"]').first();
      const task = await member.getAttribute('data-layer-item');
      await member.press('Enter');
      await expect(app).toHaveAttribute('data-target', task);
      await page.keyboard.press('Escape');
      await expect.poll(view).toEqual(overview);
      await expect(group).toBeFocused();
    }
    await row.press('Enter');
    await page.keyboard.press('Tab');
    await expect(app.locator('[data-layer-item="T-104-4-4"]')).toBeFocused();
    const ids = await items.evaluateAll(list => list.map(el => el.dataset.layerItem));
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes('DOC-104-DESIGN') && ids.every(id => /^(T|DOC)-104-/.test(id)));
    await page.keyboard.press('Enter');
    await expect(app).toHaveAttribute('data-target', 'T-104-4-4');
    await page.keyboard.press('Escape');
    await expect.poll(view).toEqual(overview);
    await expect(row).toBeFocused();
    await choose('tasks'); // Remove tasks from the combination.
    await row.click();
    await expect(app.locator('[data-layer-item^="T-"]')).toHaveCount(0);
    const design = app.locator('[data-layer-item="DOC-104-DESIGN"]');
    await expect(design).toBeVisible();
    if (width === 1440) {
      await page.keyboard.press('Escape');
      await app.locator('[data-layer-req="R-104"][data-layer-size="1"]').first().click();
    } else await design.tap();
    await expect(app.locator('#mp-inspector [data-compare-toggle="document/DOC-104-DESIGN"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await choose('auto');
    await expect(layers).toHaveAttribute('data-manual', 'false');
    await expect(row).toBeHidden();
    await expect.poll(view).toEqual(overview);
    await band.click();
    await expect(app).toHaveAttribute('data-target', 'PH-104-4');
    const digest = await app.getAttribute('data-digest');
    await menu();
    await language('en');
    await closeMenu();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(app).toHaveAttribute('data-theme', 'dark');
    await expect(app).toHaveAttribute('lang', 'en');
    await expect(app).toContainText('迁移测试');
    await expect(app).toContainText('Failed');
    await expect(guide.getByRole('link', { name: 'Retest' })).toBeVisible();
    await menu();
    await language('auto');
    await closeMenu();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(app).toHaveAttribute('data-theme', 'light');
    await expect(app).toHaveAttribute('lang', 'zh-CN');
    await expect(app).toHaveAttribute('data-target', 'PH-104-4');
    await expect(app).toHaveAttribute('data-digest', digest);
    const diamond = app.locator('[data-tick="' + failed + '"] i');
    if (width === 390) await diamond.tap();
    else await diamond.click();
    await expect(app).toHaveAttribute('data-event', failed);
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-target', 'PH-104-4');
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-target', '');
    await expect.poll(view).toEqual(overview);
    await app.locator('[data-stage-group="R-104"]').click();
    await app.locator('[data-phase-choice="PH-104-6"]').click();
    await expect(app).toHaveAttribute('data-target', 'PH-104-6');
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-target', '');
    await page.waitForTimeout(450);
    const before = await view();
    const opener = app.locator('[data-label="R-104"]').first();
    await opener.click();
    await expect(app).toHaveAttribute('data-target', 'R-104');
    await page.waitForTimeout(400);
    await migration('requirement');
    await interval('requirement','PH-104-5','2026-12-17','2026-12-17','plan');
    await expect(app.locator('[data-stage-span="PH-104-6"]')).toHaveCount(0);
    await expect(app.locator('[data-life-stage="PH-104-4"] [data-label="PH-104-4"]')).toContainText('12/13 – 12/16');
    // Click the interior of the time field between the tasks.
    await app.locator('[data-phase-field="PH-104-4"]').click();
    await page.waitForTimeout(450);
    await expect(app.locator('[data-stage-list]')).toContainText('4/6');
    const selected = await migration('focus');
    await expect(selected).toHaveAccessibleName(/迁移测试.*阶段计划 12\/13 – 12\/16.*实际开始.*结束未知.*任务覆盖/);
    await expect(app.locator('[data-stage-open="PH-104-4"][data-source=actual]')).toBeVisible();
    const painted = await selected.locator(':scope > span').boundingBox();
    const pixels = await app.evaluate(el => +el.dataset.depth * +el.dataset.timeScale * 48);
    assert.ok(Math.abs(painted.width - 4 * pixels) < 1, 'paint all four days under the same ruler');
    const box = await app.locator('[data-task-line="T-104-4-1"]').boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (width === 390) {
      const touch = await page.context().newCDPSession(page);
      const dispatch = (type, span) => touch.send('Input.dispatchTouchEvent', { type,
        touchPoints: span ? [{ x: x - span, y, id: 1 }, { x: x + span, y, id: 2 }] : [] });
      for (const mode of ['cancel', 'reverse', 'commit']) {
        await dispatch('touchStart', 105);
        await dispatch('touchMove', 89);
        await dispatch('touchMove', 65);
        await expect(app).toHaveAttribute('data-map-return', 'ready');
        await expect(app.locator('.wn-pinch-return b')).toBeVisible();
        if (mode === 'reverse') await dispatch('touchMove', 105);
        await dispatch(mode === 'cancel' ? 'touchCancel' : 'touchEnd');
        await page.waitForTimeout(440);
        if (mode !== 'commit') await expect(app).toHaveAttribute('data-target', 'PH-104-4');
      }
      await touch.detach();
    } else {
      await page.mouse.move(x, y);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -180);
      await page.waitForTimeout(170);
      const zoomed = await app.evaluate(el => +el.dataset.depth * +el.dataset.timeScale * 48);
      assert.ok(zoomed > pixels * 1.5);
      await page.mouse.wheel(0, 8);
      await page.keyboard.up('Control');
      await page.waitForTimeout(480);
    }
    assert.deepEqual(await view(), before, 'restore original overview from a nested stage');
    // Use the painted center, including when the hit target extends beyond
    // a narrow band. No invisible flag or nearby chooser may steal the tap.
    const openBand = async (id, offset) => {
      const from = await view();
      const rect = await app.locator('[data-stage-span="' + id + '"] > span').boundingBox();
      const cx = rect.x + (offset ?? rect.width / 2), cy = rect.y + rect.height / 2;
      if (width === 390) await page.touchscreen.tap(cx, cy);
      else await page.mouse.click(cx, cy);
      await expect(app).toHaveAttribute('data-target', id);
      await page.waitForTimeout(440);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(440);
      assert.deepEqual(await view(), from, 'return to the same timeline');
    };
    await page.keyboard.press('0');
    await page.waitForTimeout(460);
    await openBand(width === 390 ? 'PH-104-3' : 'PH-104-5');
    if (width === 390) await openBand('PH-108-1'); // Two hours amid longer stages.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(440);
    // The ruler compresses dates without reducing row height.
    const ruler = await app.locator('[data-ruler]').first().boundingBox();
    await page.mouse.move(ruler.x + ruler.width / 2, ruler.y + ruler.height / 2);
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(45); }
    await page.waitForTimeout(460);
    const day = await app.locator('[data-stage-span="PH-104-5"] > span').boundingBox();
    assert.ok(day.width > 1 && day.width < 20, 'one narrow day');
    await openBand('PH-104-5');
    if (width === 390) await openBand('PH-104-4', 2); // Just inside the stage boundary.
    await app.locator('[data-mine-toggle]').click();
    await expect(app.locator('[data-mine-pane]')).toBeVisible();
    await page.keyboard.press('Escape');
    await click('接收新动态');
    await expect(app).toHaveAttribute('data-version', '2');

    await open('两次改期');
    await expect(app).toHaveAttribute('data-target', 'R-101');
    await interval('requirement','PH-101-2','2026-12-11','2026-12-18','plan');
    await click('接收第一次改期');
    await click('接收第二次改期');
    await click('核对会话');
    const session = page.getByRole('dialog', { name: /R-101/ });
    await expect(session).toContainText('TRIAL-101-7');
    await expect(session).toContainText('TRIAL-101-8');
    await click('再读一次');
    await click('返回地图');

    await open('迁移复测');
    await expect(app).toHaveAttribute('data-event', 'CHECK-T-104-4-4-failed');
    for (const action of ['接收新动态', '接收修复', '接收复测', '看发布决策']) await click(action);
    await expect(app.locator('[data-check-phase="PH-104-4"]')).toContainText('1 / 4 项通过');
    await open('共享日历');
    await expect(app).toHaveAttribute('data-version', '1');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width === 1440) {
      // Between phone and desktop the header hides a help icon, not
      // the language button nested in its own control.
      await page.setViewportSize({ width: 610, height: 860 });
      await language('en');
      await expect(app).toHaveAttribute('lang', 'en');
      await language('auto');
      await expect(app).toHaveAttribute('lang', 'zh-CN');
      await page.setViewportSize({ width: 960, height: 844 });
      await page.mouse.move(100, 90);
      await page.keyboard.press('0');
      await page.waitForTimeout(480);
      // Allow the row to expand beneath the pointer before clicking.
      // The label for PH-108-5 used to intercept the end of the next stage.
      const last = await app.locator('[data-stage-span="PH-108-6"] > span').boundingBox();
      await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2);
      await expect(app.locator('[data-overview-row="R-108"]')).toBeAttached();
      await openBand('PH-108-6');
    } else {
      await choose('none');
      const touch = await page.context().newCDPSession(page);
      for (const span of [120, 98, 80, 62, 0]) {
        const type = !span ? 'touchEnd' : span === 120 ? 'touchStart' : 'touchMove';
        await touch.send('Input.dispatchTouchEvent', { type, touchPoints: span
          ? [{ x: 195 - span, y: 415, id: 1 }, { x: 195 + span, y: 415, id: 2 }] : [] });
      }
      await touch.detach();
      await expect.poll(async () => +(await app.getAttribute('data-depth'))).toBeLessThan(.73);
      await expect(layers).toBeVisible();
      await expect(app.locator('[data-spot]')).toHaveCount(0);
      for (const id of ['R-104', 'R-108', 'R-113'])
        await expect(app.locator('[data-map-req="' + id + '"]')).toBeInViewport();
      await choose('tasks');
      await expect(row).toBeInViewport();
      await row.tap();
      await expect(items.first()).toBeVisible();
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`PASS ${width}x${height} local today, theme, language menu, named intervals, map layers, grouped stages, nested return, rescheduling and retest controls`);
  }
} finally {
  await browser.close();
}
