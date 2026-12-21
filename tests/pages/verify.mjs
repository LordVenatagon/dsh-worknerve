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
    if (width === 1440) {
      await expect(band.locator('strong')).toHaveText('迁移测试');
      await expect(band.locator('[data-band-tick="PH-104-4"]')).toBeVisible();
    }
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
    const failed = 'CHECK-T-104-4-4-failed';
    const diamond = app.locator('[data-tick="' + failed + '"] i');
    if (width === 390) await diamond.tap();
    else await diamond.click();
    await expect(app).toHaveAttribute('data-event', failed);
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-target', 'PH-104-4');
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-target', '');
    await app.locator('[data-stage-group="R-104"]').click();
    await app.locator('[data-phase-choice="PH-104-6"]').click();
    await expect(app).toHaveAttribute('data-target', 'PH-104-6');
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-target', '');
    await page.waitForTimeout(450);
    const view = () => app.evaluate(el => ['center', 'scroll', 'depth', 'timeScale', 'target', 'filter'].map(k => el.dataset[k]));
    const before = await view();
    const opener = app.locator('[data-label="R-104"]').first();
    await opener.click();
    await expect(app).toHaveAttribute('data-target', 'R-104');
    await page.waitForTimeout(400);
    await app.locator('[data-life-stage="PH-104-4"] [data-label="PH-104-4"]').click();
    await page.waitForTimeout(450);
    await expect(app.locator('[data-stage-list]')).toContainText('4/6');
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
      await page.mouse.wheel(0, 120);
      await page.keyboard.up('Control');
      await page.waitForTimeout(480);
    }
    assert.deepEqual(await view(), before, 'restore original overview from a nested stage');
    await app.locator('[data-mine-toggle]').click();
    await expect(app.locator('[data-mine-pane]')).toBeVisible();
    await page.keyboard.press('Escape');
    await click('接收新动态');
    await expect(app).toHaveAttribute('data-version', '2');

    await open('两次改期');
    await expect(app).toHaveAttribute('data-target', 'R-101');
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
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`PASS ${width}x${height} local today, theme, language menu, named intervals, grouped stages, nested return, rescheduling and retest controls`);
  }
} finally {
  await browser.close();
}
