import { expect, test, type Page } from '@playwright/test';

const baseOrigin = 'http://127.0.0.1:4177';

async function control(page: Page, action: string, payload: Record<string, unknown> = {}) {
  const response = await page.request.post('/fixture/control', {
    headers: { Origin: baseOrigin },
    data: { action, payload }
  });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ ok: true });
}

async function open(page: Page, subject: 'A' | 'B' = 'A') {
  await control(page, 'reset');
  await page.goto('/');
  if (subject !== 'A') await page.getByLabel('合成身份').selectOption(subject);
}

async function read(page: Page) {
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(page.getByRole('status')).toHaveText('读取完成');
}

function rows(page: Page) {
  return page.getByRole('list', { name: '获准需求' }).locator('[data-requirement]');
}

async function expectUniqueCount(page: Page, expected: number) {
  await expect(rows(page)).toHaveCount(expected);
  const ids = await rows(page).evaluateAll(nodes => nodes.map(node => node.getAttribute('data-requirement')));
  expect(new Set(ids).size).toBe(expected);
}

test.beforeEach(async ({ page }) => {
  await control(page, 'reset');
});

test('large 498-active world loads every authorized page to the visible end; completed 500 world loads active-scope pages without mixing worlds', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  const list = page.getByRole('list', { name: '获准需求' });
  await read(page);
  await expectUniqueCount(page, 50);
  await expect(list.locator('[data-requirement="LA-0001"]')).toContainText('Active synthetic record 0001');
  await expect(list.locator('[data-requirement="LA-0001"]')).toContainText('Implementation');
  await expect(page.locator('.paging-status')).toContainText('已显示 50 条获准需求');
  await expect(page.locator('.paging-status')).toContainText('本次剩余预算 450');
  await expect(page.locator('.paging-status')).toContainText('仍有更多');
  await expect(page.getByRole('button', { name: '继续加载' })).toBeVisible();

  let expected = 50;
  for (let pageIndex = 2; pageIndex <= 10; pageIndex += 1) {
    await page.getByRole('button', { name: '继续加载' }).click();
    expected += pageIndex === 10 ? 48 : 50;
    await expectUniqueCount(page, expected);
  }
  await expect(list.locator('[data-requirement]').first()).toHaveAttribute('data-requirement', 'LA-0001');
  await expect(list.locator('[data-requirement]').last()).toHaveAttribute('data-requirement', 'LA-0498');
  await expect(list).not.toContainText('LC-0001');
  await expect(list).not.toContainText('LH-001');
  await expect(page.locator('.paging-status')).toContainText('已显示 498 条获准需求 · 本次剩余预算 2 · 已到可见末尾');
  await expect(page.getByRole('button', { name: '继续加载' })).toHaveCount(0);

  // Explicit completed scope: paged active rows are cleared immediately and
  // only completed rows appear; continue loads the next completed page only.
  await page.getByRole('radio', { name: /已完成/ }).check();
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(page.getByRole('status')).toHaveText('读取完成');
  await expectUniqueCount(page, 50);
  await expect(list.locator('[data-requirement]').first()).toHaveAttribute('data-requirement', 'LC-0001');
  await expect(list.locator('[data-requirement="LA-0001"]')).toHaveCount(0);
  await expect(page.locator('.paging-status')).toContainText('本次剩余预算 450');
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);
  await expect(list.locator('[data-requirement]').nth(99)).toHaveAttribute('data-requirement', 'LC-0100');
  await expect(page.locator('.paging-status')).toContainText('本次剩余预算 400');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('continue loading appends atomically without duplicates, keeps focus on the trigger and preserves scroll position', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  const beforeIds = await rows(page).evaluateAll(nodes => nodes.map(node => node.getAttribute('data-requirement')));
  const loadMore = page.locator('.load-more');
  await loadMore.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(80);
  const beforeScroll = await page.evaluate(() => window.scrollY);
  expect(beforeScroll).toBeGreaterThan(200);
  await loadMore.focus();
  await page.keyboard.press('Enter');
  await expectUniqueCount(page, 100);
  await page.waitForTimeout(120);
  const afterIds = await rows(page).evaluateAll(nodes => nodes.map(node => node.getAttribute('data-requirement')));
  expect(afterIds.slice(0, 50)).toEqual(beforeIds);
  expect(afterIds.slice(50, 100)).toEqual(Array.from({ length: 50 }, (_, index) => 'LA-' + String(index + 51).padStart(4, '0')));
  expect(new Set(afterIds).size).toBe(100);
  const afterScroll = await page.evaluate(() => window.scrollY);
  expect(afterScroll).toBe(beforeScroll);
  await expect(page.locator('.load-more')).toBeFocused();
  await expect(page.locator('.load-more')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.paging-status')).toContainText('已显示 100 条获准需求 · 本次剩余预算 400 · 仍有更多');

  // A second append continues from LA-0101 and never re-adds earlier rows.
  await page.keyboard.press('Enter');
  await expectUniqueCount(page, 150);
  const thirdIds = await rows(page).evaluateAll(nodes => nodes.map(node => node.getAttribute('data-requirement')));
  expect(thirdIds.slice(0, 100)).toEqual(afterIds);
  expect(thirdIds[149]).toBe('LA-0150');
  await expect(page.locator('.load-more')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('hidden changes keep loaded pages and continuation valid; visible background change resets to fresh first page; visible change before continuation shows cursor-invalid and clears old pages', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);
  await expect(rows(page).nth(99)).toHaveAttribute('data-requirement', 'LA-0100');

  // Hidden record LH-001 (never authorized for A) changes in the background.
  await control(page, 'update', { id: 'LH-001', title: 'Hidden record changed in background' });
  await page.waitForTimeout(350);
  await expectUniqueCount(page, 100);
  await expect(page.locator('.paging-status')).toContainText('已显示 100 条获准需求 · 本次剩余预算 400');
  // Continuation still belongs to the same authorized baseline and appends LA-0101.
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 150);
  expect((await rows(page).evaluateAll(nodes => nodes.map(node => node.getAttribute('data-requirement'))))[149]).toBe('LA-0150');

  // Silent visible change beyond the loaded pages: the old continuation is
  // rejected by the server; the UI clears every old page and asks for reload.
  await control(page, 'update', { id: 'LA-0300', title: 'Visible LA-0300 revised', silent: true });
  await page.getByRole('button', { name: '继续加载' }).click();
  await expect(page.getByRole('status')).toHaveText('续页已失效，请重新读取');
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '继续加载' })).toHaveCount(0);
  await expect(page.locator('.partial-note')).toContainText('续页令牌已失效');
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(page.getByRole('status')).toHaveText('读取完成');
  await expectUniqueCount(page, 50);
  await expect(page.getByRole('button', { name: '继续加载' })).toBeVisible();

  // Visible background change: SSE refresh sees a new authorized version and
  // resets the list to the fresh first page instead of mixing old pages.
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);
  await control(page, 'update', { id: 'LA-0001', title: 'Active LA-0001 revised in background' });
  await expect(page.locator('[data-requirement="LA-0001"]')).toContainText('Active LA-0001 revised in background');
  await expectUniqueCount(page, 50);
  await expect(page.locator('.paging-status')).toContainText('已显示 50 条获准需求 · 本次剩余预算 450');
});

test('expired continuation clears all loaded pages with a clear cursor-invalid message and allows a fresh read', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  // Advance the synthetic runtime clock beyond the 60 s continuation TTL.
  await control(page, 'advanceClock', { ms: 60_001 });
  await page.getByRole('button', { name: '继续加载' }).click();
  await expect(page.getByRole('status')).toHaveText('续页已失效，请重新读取');
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator('.partial-note')).toContainText('续页令牌已失效（过期、内容或授权基线变化）');
  await expect(page.getByRole('button', { name: '继续加载' })).toHaveCount(0);
  // The form is still enabled: a new read starts a fresh chain at the new clock.
  await read(page);
  await expectUniqueCount(page, 50);
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);
});

test('late old continuation response is discarded after switching scope; old pages are cleared while loading; subject switch shows only its own world', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);

  let release!: () => void;
  let reached!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const seen = new Promise<void>(resolve => { reached = resolve; });
  let continuationRequest: string | undefined;
  await page.route('**/fixture/query?subject=A&continuation=*', async route => {
    continuationRequest = route.request().url();
    reached();
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await page.getByRole('button', { name: '继续加载' }).click();
    await seen;
    expect(continuationRequest).toContain('continuation=tlp1.');
    // While the old active continuation is still in flight, switch to completed
    // and read. The old list must be cleared immediately (loading state).
    await page.getByRole('radio', { name: /已完成/ }).check();
    await page.getByRole('button', { name: '读取需求' }).click();
    await expect(page.getByRole('status')).toHaveText('读取完成');
    await expectUniqueCount(page, 50);
    await expect(rows(page).first()).toHaveAttribute('data-requirement', 'LC-0001');
    // Release the stale active continuation response; it must not append or replace.
    release();
    await page.waitForTimeout(300);
    await expectUniqueCount(page, 50);
    await expect(rows(page).first()).toHaveAttribute('data-requirement', 'LC-0001');
    await expect(page.locator('[data-requirement="LA-0051"]')).toHaveCount(0);
    await expect(page.locator('[data-requirement="LA-0001"]')).toHaveCount(0);
    await expect(page.locator('.paging-status')).toContainText('已显示 50 条获准需求 · 本次剩余预算 450');
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
  // Completed continuation still works after discarding the stale active response.
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);
  await expect(rows(page).nth(99)).toHaveAttribute('data-requirement', 'LC-0100');

  // Subject switch: B only sees its own authorized LH-* world, never A's pages.
  await page.getByLabel('合成身份').selectOption('B');
  await read(page);
  await expectUniqueCount(page, 3);
  await expect(rows(page).first()).toHaveAttribute('data-requirement', 'LH-001');
  await expect(page.getByText('LA-0001')).toHaveCount(0);
  await expect(page.getByText('LC-0001')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '继续加载' })).toHaveCount(0);
});

test('revoking A while multiple pages are loaded clears every page, continuation and expanded basis; regrant via fresh UI session loads only fresh baseline', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);
  await page.locator('[data-requirement="LA-0001"] [data-basis-toggle="1"]').click();
  await expect(page.locator('[data-requirement="LA-0001"] [data-basis-panel="1"]')).toContainText('Synthetic large-world checkpoint');
  await control(page, 'revoke', { subject: 'A' });
  await expect(page.getByRole('status')).toHaveText('需求不可用');
  await expect(page.getByRole('alert')).toContainText('访问已撤销，已立即清除受限内容');
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '继续加载' })).toHaveCount(0);
  await expect(page.getByText('Synthetic large-world checkpoint')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '读取需求' })).toBeDisabled();

  // Regrant and return through a fresh UI component (subject switch remounts).
  await control(page, 'grant', { subject: 'A' });
  await page.getByLabel('合成身份').selectOption('B');
  await page.getByLabel('合成身份').selectOption('A');
  await expect(page.getByRole('button', { name: '读取需求' })).toBeEnabled();
  await read(page);
  await expectUniqueCount(page, 50);
  await expect(rows(page).first()).toHaveAttribute('data-requirement', 'LA-0001');
  await expect(page.getByRole('button', { name: '继续加载' })).toBeVisible();
});

test('F2 visible SSE arriving while a continuation is in flight probes the fresh baseline and resets to first page instead of appending the old page', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  let release!: () => void;
  let fetched!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const oldFetched = new Promise<void>(resolve => { fetched = resolve; });
  await page.route('**/fixture/query?subject=A&continuation=*', async route => {
    // Capture the old-baseline page from the real server, but hold its delivery
    // while a visible update arrives over SSE.
    const response = await route.fetch();
    fetched();
    await gate;
    await route.fulfill({ response }).catch(() => {});
  });
  try {
    await page.getByRole('button', { name: '继续加载' }).click();
    await oldFetched;
    await control(page, 'update', { id: 'LA-0001', title: 'Visible update arriving during in-flight continuation' });
    // Give the SSE hint time to reach the UI while the old page is still held.
    await page.waitForTimeout(250);
    release();
    // The stale page must not be appended as 100 old-baseline rows. The queued
    // refresh resets to the fresh baseline first page (50 rows, new title).
    await expect(page.locator('[data-requirement="LA-0001"]')).toContainText('Visible update arriving during in-flight continuation');
    await expectUniqueCount(page, 50);
    await expect(page.locator('[data-requirement="LA-0051"]')).toHaveCount(0);
    await expect(page.locator('[data-requirement="LA-0001"]')).toContainText('Visible update arriving during in-flight continuation');
    await expect(page.locator('.load-more')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.paging-status')).toContainText('已显示 50 条获准需求 · 本次剩余预算 450 · 仍有更多');
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
  // The reset chain continues normally on the new baseline.
  await page.getByRole('button', { name: '继续加载' }).click();
  await expectUniqueCount(page, 100);
  await expect(rows(page).nth(99)).toHaveAttribute('data-requirement', 'LA-0100');
});

test('F2 revoke race during in-flight continuation clears all pages immediately and late delivery cannot resurrect content', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  let release!: () => void;
  let seen!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const reached = new Promise<void>(resolve => { seen = resolve; });
  await page.route('**/fixture/query?subject=A&continuation=*', async route => {
    seen();
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await page.getByRole('button', { name: '继续加载' }).click();
    await reached;
    await control(page, 'revoke', { subject: 'A' });
    await expect(page.getByRole('status')).toHaveText('需求不可用');
    await expect(page.getByRole('alert')).toContainText('访问已撤销，已立即清除受限内容');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '读取需求' })).toBeDisabled();
    release();
    await page.waitForTimeout(300);
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('.load-more')).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText('需求不可用');
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
});

test('F2 expired continuation race clears pages and shows cursor-invalid when late request reaches the server', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  let release!: () => void;
  let seen!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const reached = new Promise<void>(resolve => { seen = resolve; });
  await page.route('**/fixture/query?subject=A&continuation=*', async route => {
    seen();
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await page.getByRole('button', { name: '继续加载' }).click();
    await reached;
    await control(page, 'advanceClock', { ms: 60_001 });
    release();
    await expect(page.getByRole('status')).toHaveText('续页已失效，请重新读取');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('.partial-note')).toContainText('续页令牌已失效');
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
});

test('F3 64 hidden-only background updates neither mint nor evict the current continuation token; visible update still resets', async ({ page }) => {
  await open(page);
  await control(page, 'world', { name: 'large' });
  await read(page);
  await expectUniqueCount(page, 50);
  let probeResponses = 0;
  const onResponse = (response: import('@playwright/test').Response) => {
    const url = new URL(response.url());
    if (url.pathname === '/fixture/query' && url.search === '?subject=A' && response.status() === 200) {
      probeResponses += 1;
    }
  };
  page.on('response', onResponse);
  const baselineProbes = probeResponses;
  try {
    for (let index = 0; index < 64; index += 1) {
      await control(page, 'update', { id: 'LH-001', title: 'Hidden background update ' + index });
      await expect.poll(() => probeResponses - baselineProbes, { timeout: 5000 }).toBeGreaterThanOrEqual(index + 1);
    }
    expect(probeResponses - baselineProbes).toBeGreaterThanOrEqual(64);
    // The user's current continuation token was not evicted by 64 hidden probes.
    await expectUniqueCount(page, 50);
    await page.getByRole('button', { name: '继续加载' }).click();
    await expectUniqueCount(page, 100);
    await expect(rows(page).nth(99)).toHaveAttribute('data-requirement', 'LA-0100');
    await expect(page.getByRole('status')).toHaveText('读取完成');
  } finally {
    page.off('response', onResponse);
  }
  // Visible change still resets to fresh first page with new title.
  await control(page, 'update', { id: 'LA-0001', title: 'LA-0001 visible after hidden storm' });
  await expect(page.locator('[data-requirement="LA-0001"]')).toContainText('LA-0001 visible after hidden storm');
  await expectUniqueCount(page, 50);
  await expect(page.locator('.paging-status')).toContainText('已显示 50 条获准需求 · 本次剩余预算 450');
});
