import { expect, test, type Page } from '@playwright/test';

const baseOrigin = 'http://127.0.0.1:4177';
const E1 = 'r101:R-101:reschedule:1';
const E2 = 'r101:R-101:reschedule:2';

async function control(page: Page, action: string, payload: Record<string, unknown> = {}) {
  const response = await page.request.post('/fixture/personal/control', {
    headers: { Origin: baseOrigin },
    data: { action, payload }
  });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ ok: true });
}

async function open(page: Page, subject: 'A' | 'B' = 'A') {
  await control(page, 'reset');
  await page.goto('/seen.html');
  if (subject !== 'A') await page.getByLabel('合成身份').selectOption(subject);
}

async function readList(page: Page) {
  await page.getByTestId('read-list').click();
  await expect(page.getByTestId('list-status')).toHaveText('列表读取完成');
}

async function readDetail(page: Page) {
  await page.getByTestId('read-detail').click();
  await expect(page.getByTestId('detail-status')).toHaveText('详情读取完成');
}

function listEvent(page: Page, eventId: string) {
  return page.getByTestId('list-view').locator(`[data-event="${eventId}"]`);
}
function detailEvent(page: Page, eventId: string) {
  return page.getByTestId('detail-view').locator(`[data-event="${eventId}"]`);
}

async function expectRiskActive(page: Page, testId = 'detail-risk') {
  const risk = page.getByTestId(testId);
  await expect(risk.locator('[data-risk-target="DEP-7"] [data-risk-truth]')).toHaveText('true');
  await expect(risk.locator('[data-risk-target="DEP-7"] [data-risk-episode]')).toHaveText('active');
  await expect(risk.locator('[data-risk-target="DEP-7"] [data-risk-eligibility]')).toHaveText('eligible');
  await expect(risk.getByTestId('risk-candidates')).toContainText('新待办候选（持续风险提醒，尚未处理）：1');
  await expect(risk.getByTestId('risk-candidates')).toContainText('pending');
  await expect(risk.getByTestId('risk-candidates')).toContainText('immediate-failure');
}

test.beforeEach(async ({ page }) => {
  await control(page, 'reset');
});

test('#70 explicit seen in list syncs to detail, survives collapse/frame/reload/runtime restart, while persistent risk stays independent and unchanged', async ({ page }) => {
  await open(page);
  await readList(page);
  await readDetail(page);

  // E1 is rendered in both views as unseen; the risk is active and pending.
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(listEvent(page, E1)).toContainText('未读');
  await expect(listEvent(page, E1)).toContainText('2026-12-18');
  await expect(listEvent(page, E1)).toContainText('2026-12-20');
  await expect(listEvent(page, E1)).toContainText('2026-12-15 10:30:00');
  await expect(listEvent(page, E1)).toContainText('ev1:');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(detailEvent(page, E1)).toContainText('未读');
  await expectRiskActive(page);
  await expect(page.getByTestId('receipt-panel')).toContainText('尚无显式查看命令');

  // Collapsing/expanding the count and receiving invalidation frames are not
  // explicit viewing: E1 stays unseen and no command/receipt appears.
  const collapse = page.getByTestId('list-collapse-events');
  await expect(collapse).toContainText('收起事件（未读 1 / 共 1）');
  await collapse.click();
  await expect(page.getByTestId('list-view').locator('[data-event]')).toHaveCount(0);
  await expect(collapse).toContainText('展开事件（未读 1 / 共 1）');
  await collapse.click();
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await control(page, 'frame');
  await expect(page.getByTestId('frame-status')).toContainText('收到后台失效帧 1 次');
  await page.waitForTimeout(200);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(page.getByTestId('receipt-panel')).toContainText('尚无显式查看命令');

  // One explicit action in the list view persists and syncs the detail view.
  await listEvent(page, E1).getByRole('button', { name: '标记已查看' }).click();
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(listEvent(page, E1)).toContainText('已查看');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(detailEvent(page, E1)).toContainText('已查看');
  await expect(page.getByTestId('receipt-source')).toContainText('直接确认（列表）');
  const firstReceiptId = await page.getByTestId('receipt-id').textContent();
  expect(firstReceiptId).toMatch(/^[0-9a-f-]{36}$/);
  await expect(page.getByTestId('receipt-command')).not.toHaveText('');
  await expect(page.getByTestId('receipt-event')).toHaveText(E1);
  await expect(page.getByTestId('receipt-version')).toHaveText(/^ev1:[0-9a-f]{16}$/);
  await expect(page.getByTestId('receipt-generation')).toHaveText('1');
  await expect(page.getByTestId('list-followups')).toContainText('新待办（未读事件跟进）：0');
  await expect(page.getByTestId('detail-followups')).toContainText('新待办（未读事件跟进）：0');
  // Seen does not clear the continuous risk or its pending new follow-up.
  await expectRiskActive(page);
  await expect(page.getByTestId('list-risk')).toContainText('新待办候选（持续风险提醒，尚未处理）：1');

  // Close/reopen the browser page: both views read the same persisted seen.
  await page.reload();
  await readList(page);
  await readDetail(page);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(page.getByTestId('receipt-panel')).toContainText('尚无显式查看命令');
  await expectRiskActive(page);

  // Restart the runtime on the same SQLite owner files: seen and risk persist.
  await control(page, 'restart');
  await readList(page);
  await readDetail(page);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expectRiskActive(page);
});

test('#70 late E1 confirmation after E2 arrives keeps E2 unseen/new follow-up and keeps the persistent risk; other subject stays unchanged', async ({ page }) => {
  await open(page);
  await readList(page);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(page.getByTestId('list-view').locator('[data-event]')).toHaveCount(1);
  await expectRiskActive(page, 'list-risk');

  // E2 arrives and reaches the UI through an invalidation frame; still unseen.
  await control(page, 'publish-e2');
  await expect(page.getByTestId('list-view').locator('[data-event]')).toHaveCount(2);
  await expect(listEvent(page, E2)).toHaveAttribute('data-seen', 'false');
  await expect(listEvent(page, E2)).toContainText('2026-12-20');
  await expect(listEvent(page, E2)).toContainText('2026-12-22');
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(page.getByTestId('list-followups')).toContainText('新待办（未读事件跟进）：2');

  await readDetail(page);
  await expect(detailEvent(page, E2)).toHaveAttribute('data-seen', 'false');
  await expectRiskActive(page);

  // Late explicit confirmation of E1 only: E2 remains unread in both views,
  // remains a new follow-up, and risk + its pending candidate stay intact.
  await listEvent(page, E1).getByRole('button', { name: '标记已查看' }).click();
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(listEvent(page, E2)).toHaveAttribute('data-seen', 'false');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(detailEvent(page, E2)).toHaveAttribute('data-seen', 'false');
  await expect(page.getByTestId('receipt-event')).toHaveText(E1);
  await expect(page.getByTestId('list-followups')).toContainText('新待办（未读事件跟进）：1');
  await expect(page.getByTestId('list-followups')).toContainText(E2);
  await expect(page.getByTestId('detail-followups')).toContainText('新待办（未读事件跟进）：1');
  await expect(page.getByTestId('detail-followups')).toContainText(E2);
  await expectRiskActive(page);

  // A's confirmation did not change B's personal state: B still sees both new
  // events as unseen when reading its own authorized baseline.
  await page.getByLabel('合成身份').selectOption('B');
  await readList(page);
  await readDetail(page);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(listEvent(page, E2)).toHaveAttribute('data-seen', 'false');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(detailEvent(page, E2)).toHaveAttribute('data-seen', 'false');
  await expect(page.getByTestId('list-followups')).toContainText('新待办（未读事件跟进）：2');
  await expect(page.getByTestId('receipt-panel')).toContainText('尚无显式查看命令');
});

test('#70 lost response keeps the command uncertain; receipt lookup by the same command confirms without duplicate confirmation and updates both views', async ({ page }) => {
  await open(page, 'A');
  await readList(page);
  await readDetail(page);

  let captured: Record<string, unknown> | undefined;
  let dropped = false;
  await page.route('**/fixture/personal/seen', async route => {
    const request = route.request();
    if (!dropped && request.method() === 'POST') {
      dropped = true;
      captured = request.postDataJSON() as Record<string, unknown>;
      // The server commits and answers, but the browser loses the response.
      await route.fetch();
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  await listEvent(page, E1).getByRole('button', { name: '标记已查看' }).click();
  await expect(page.getByTestId('command-message')).toContainText('响应丢失');
  await expect(page.getByTestId('pending-command')).toBeVisible();
  expect(captured).toBeTruthy();
  const pendingId = String(captured?.command ?? '');
  expect(pendingId).toMatch(/^seen-ui-A-/);
  await expect(page.getByTestId('pending-id')).toHaveText(pendingId);
  await expect(page.getByTestId('receipt-view')).toHaveCount(0);
  // The outcome is unknown to the client; it has not displayed a receipt and
  // both views still show the last authorized snapshot (unseen).
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'false');

  // Looking up the same command's durable receipt confirms without re-sending.
  await page.getByRole('button', { name: '按同一命令查回执' }).click();
  await expect(page.getByTestId('receipt-source')).toContainText('按同一命令查回执');
  await expect(page.getByTestId('receipt-command')).toHaveText(pendingId);
  await expect(page.getByTestId('receipt-event')).toHaveText(E1);
  await expect(page.getByTestId('receipt-generation')).toHaveText('1');
  await expect(page.getByTestId('pending-command')).toHaveCount(0);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  const receiptId = await page.getByTestId('receipt-id').textContent();
  expect(receiptId).toMatch(/^[0-9a-f-]{36}$/);
  await expectRiskActive(page);

  // Replaying the exact same command+digest returns the original receipt, not
  // a second confirmation; the personal record remains a single seen event.
  const replay = await page.request.post('/fixture/personal/seen', {
    headers: { Origin: baseOrigin },
    data: captured
  });
  expect(replay.ok()).toBe(true);
  const replayed = await replay.json();
  expect(replayed.status).toBe('ok');
  expect(replayed.replayed).toBe(true);
  expect(replayed.receipt.receiptId).toBe(receiptId);
  expect(replayed.receipt.command).toBe(pendingId);

  await page.reload();
  await readList(page);
  await readDetail(page);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expectRiskActive(page);
});

test('#70 revocation immediately fences the old UI, rejects old commands, and regrant shows a fresh baseline with old seen not replayed until a new explicit action', async ({ page }) => {
  await open(page, 'A');
  await readList(page);
  await readDetail(page);
  await listEvent(page, E1).getByRole('button', { name: '标记已查看' }).click();
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(page.getByTestId('receipt-generation')).toHaveText('1');
  const gen1Receipt = await page.getByTestId('receipt-id').textContent();
  const gen1Command = await page.getByTestId('receipt-command').textContent();

  // Revoke: the old view is cleared immediately and controls are disabled.
  await control(page, 'revoke');
  await expect(page.getByTestId('revoked-alert')).toBeVisible();
  await expect(page.getByTestId('list-view').locator('[data-event]')).toHaveCount(0);
  await expect(page.getByTestId('detail-view').locator('[data-event]')).toHaveCount(0);
  await expect(page.getByTestId('receipt-view')).toHaveCount(0);
  await expect(page.getByTestId('read-list')).toBeDisabled();
  await expect(page.getByTestId('read-detail')).toBeDisabled();
  // The old command cannot be replayed through the old UI/bridge after revoke.
  const revokedReplay = await page.request.post('/fixture/personal/seen', {
    headers: { Origin: baseOrigin },
    data: {
      subject: 'A', command: gen1Command, digest: 'replayed-after-revoke-digest', handle: 'old-handle',
      requirementId: 'R-101', observationId: E1, evidenceVersion: 'ev1:0000000000000000', at: new Date().toISOString()
    }
  });
  expect(revokedReplay.ok()).toBe(true);
  expect((await revokedReplay.json()).status).toBe('unavailable');
  const revokedLookup = await page.request.get('/fixture/personal/receipt?subject=A&command=' + encodeURIComponent(gen1Command ?? ''));
  expect((await revokedLookup.json()).status).toBe('unavailable');

  // Regrant does not resurrect the fenced old UI handle; a fresh page/baseline
  // reads the new authorization generation in which old seen is not replayed.
  await control(page, 'grant');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('revoked-alert')).toBeVisible();
  await expect(page.getByTestId('read-list')).toBeDisabled();
  await page.reload();
  await readList(page);
  await readDetail(page);
  await expect(page.getByTestId('revoked-alert')).toHaveCount(0);
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'false');
  await expect(page.getByTestId('list-view')).toContainText('授权代次 3');
  await expect(page.getByTestId('receipt-panel')).toContainText('尚无显式查看命令');
  // The risk record (separate #67 owner) is still active/pending and unchanged.
  await expectRiskActive(page);

  // A new explicit action under generation 3 creates a new receipt/token.
  await detailEvent(page, E1).getByRole('button', { name: '标记已查看' }).click();
  await expect(page.getByTestId('receipt-generation')).toHaveText('3');
  await expect(detailEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  await expect(listEvent(page, E1)).toHaveAttribute('data-seen', 'true');
  const gen3Receipt = await page.getByTestId('receipt-id').textContent();
  expect(gen3Receipt).toMatch(/^[0-9a-f-]{36}$/);
  expect(gen3Receipt).not.toBe(gen1Receipt);
  await expect(page.getByTestId('receipt-source')).toContainText('直接确认（详情）');
  await expectRiskActive(page);
});
