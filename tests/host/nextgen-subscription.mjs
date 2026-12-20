import assert from 'node:assert/strict';
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

const calendar = (title, dayOff = false) => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Team//Trial//ZH',
  'BEGIN:VEVENT', 'UID:shift', 'DTSTAMP:20261216T080000Z', 'DTSTART:20261217T013000Z',
  'SUMMARY:' + title, 'END:VEVENT',
  ...(dayOff ? ['BEGIN:VEVENT', 'UID:rest', 'DTSTAMP:20261216T080000Z',
    'DTSTART;VALUE=DATE:20261217', 'CATEGORIES:REST', 'SUMMARY:轮休', 'END:VEVENT'] : []),
  'END:VCALENDAR', ''
].join('\r\n');

// Use the unmodified trial launcher in a private tree. Only the copied
// Loader entry changes. No transport/configuration hook in the launcher.
export async function subscriptionTrial(root, scratch, name = 'subscription') {
  const wrapped = join(scratch, name + '-reader');
  const launcher = join(wrapped, 'scripts', 'trial-dsh-workbench.mjs');
  const product = join('packages', 'dsh-plugin', 'dist', 'dsh');
  const plugin = join(wrapped, product);
  await mkdir(join(wrapped, 'scripts'), { recursive: true });
  await copyFile(join(root, 'scripts', 'trial-dsh-workbench.mjs'), launcher);
  if (name === 'recovery') await copyFile(join(root, 'scripts', 'trial-release-log.mjs'),
    join(wrapped, 'scripts', 'trial-release-log.mjs'));
  await cp(join(root, product), plugin, { recursive: true });
  await copyFile(new URL('./fixtures/dsh-calendar-entry.mjs', import.meta.url), join(plugin, 'entry.mjs'));
  const manifest = join(plugin, 'package.json');
  const pkg = JSON.parse(await readFile(manifest, 'utf8'));
  pkg.exports['.'] = './entry.mjs';
  await writeFile(manifest, JSON.stringify(pkg));
  await writeFile(join(plugin, 'team.ics'), calendar('早班交接'));
  const file = join(scratch, name, 'profiles', 'worknerve-trial', 'node_modules', '@worknerve', 'dsh-plugin', 'team.ics');

  async function recover({ app, attr, key, snap }) {
    await attr('day-summary', '2026-12-17').click();
    const list = app().locator('.wn-signal-list');
    await expect(list).toContainText('早班交接');
    await writeFile(file, calendar('交付协调会', true));
    await expect(list).toContainText('工作日历暂不可用');
    await expect(list).not.toContainText('早班交接');
    await snap('recovery-disconnected');
    await expect(list).toContainText('交付协调会');
    await expect(list).toContainText('轮休');
    await snap('recovery-restored');
    await key('Escape');
  }

  async function journey({ page, app, attr, button, read, assertRestored, key, snap }) {
    const first = await read(), digest = await app().getAttribute('data-digest');
    const base = new URL('/__worknerve_next/', page.url());
    const current = async () => (await (await page.request.get(base.href + 'workspace')).json()).snapshot;
    const post = action => page.request.post(base.href + 'control', { headers: { Origin: base.origin }, data: { action } });
    const start = await current();
    assert.equal(start.workCalendar.label, '研发值班日历');
    assert.doesNotMatch(JSON.stringify(start), /team\.example|synthetic-private|trial-reader|交付协调会/);
    await button('合成数据与连接').tap();
    await expect(app().locator('.wn-calendar-source')).toContainText('研发值班日历');
    await expect(button('模拟调休通知')).toHaveCount(0);
    assert.equal((await post('calendar-next')).status(), 409);
    await key('Escape');
    await attr('day-summary', '2026-12-17').tap();
    const list = app().locator('.wn-signal-list');
    await expect(list).toContainText('09:30');
    await expect(list).toContainText('早班交接');
    await writeFile(file, calendar('值班改签', true));
    await expect(list).toContainText('值班改签');
    await expect(list).toContainText('轮休');
    await expect(list).not.toContainText('早班交接');
    await expect(list).toContainText('计划交付 · 2');
    await snap('subscription-changed');
    const changed = await current();
    assert.equal(changed.digest, digest);
    assert.equal(changed.workCalendar.revision, 2);
    assert.deepEqual(changed.unread, start.unread);
    await writeFile(file, 'BEGIN:VCALENDAR\r\n');
    await expect(list).toContainText('工作日历暂不可用');
    await expect(list).not.toContainText('值班改签');
    await expect(list).toContainText('计划交付 · 2');
    await writeFile(file, calendar('恢复后交接'));
    await expect(list).toContainText('恢复后交接');
    await expect(list).not.toContainText('轮休');
    await expect(app()).toHaveAttribute('data-digest', digest);
    assert.equal((await current()).workCalendar.revision, 3);
    await key('Escape');
    await assertRestored(first, 'independent calendar refresh and recovery');
    assert.equal((await post('revoke')).status(), 200);
    await expect(app()).toHaveCount(0);
    assert.equal((await page.request.get(base.href + 'workspace')).status(), 403);
    await writeFile(file, calendar('重获授权后'));
    assert.equal((await post('grant')).status(), 200);
    await expect.poll(async () => (await current()).workCalendar?.entries?.[0]?.label).toBe('重获授权后');
    return { revisions: [1, 2, 3], sameBusinessDigest: true };
  }
  return { launcher, journey, recover };
}
