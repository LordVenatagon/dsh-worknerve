// Keep collecting after a miss so one run exposes related collisions.
export async function inspectBands(page, app, width) {
  const errors = [];
  const counts = {};
  // A delayed frame can shift a narrow target into an adjacent lane.
  const settle = () => app.evaluate(async el => {
    let previous, stable = 0;
    const end = performance.now() + 2500;
    while (stable < 3) {
      await new Promise(requestAnimationFrame);
      const { depth, timeScale, center, scroll, target } = el.dataset;
      const state = [depth, timeScale, center, scroll, target].join('/');
      stable = state === previous ? stable + 1 : 0;
      previous = state;
      if (performance.now() > end) throw Error('Map still moving: ' + state);
    }
  });
  if (width === 390) {
    await page.getByRole('button', { name: '地图工具', exact: true }).click();
    await page.getByRole('button', { name: '定位观察日 12/16', exact: true }).click();
  } else await app.locator('[data-source-day]').click();
  await settle();
  const view = () => app.evaluate(el => ({
    depth: Number(el.dataset.depth), time: Number(el.dataset.timeScale),
    center: el.dataset.center, scroll: el.dataset.scroll, target: el.dataset.target
  }));
  const initial = await view();
  async function check(mode, probe) {
    const before = await view();
    const points = await app.locator('[data-stage-span] > span').evaluateAll(bands => bands.flatMap(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      const cx = x + width / 2, cy = y + height / 2;
      if (!width || !height || cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) return [];
      for (let p = el; p; p = p.parentElement) {
        const style = getComputedStyle(p);
        if (style.visibility !== 'visible' || +style.opacity === 0) return [];
        const r = p.getBoundingClientRect();
        if (style.overflowX !== 'visible' && (cx < r.left || cx >= r.right)) return [];
        if (style.overflowY !== 'visible' && (cy < r.top || cy >= r.bottom)) return [];
      }
      return [{ id: el.parentElement.dataset.stageSpan, x: cx, y: cy }];
    }));
    counts[mode] = points.length;
    if (!points.length) errors.push({ mode, reason: 'no visible bands' });
    for (const { id, x, y } of points) {
      if (width !== 390) {
        await page.mouse.move(x, y);
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
      const actual = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y)?.closest('button,[data-place]');
        return el?.dataset.stageSpan || el?.dataset.place || el?.className || null;
      }, { x, y });
      if (actual !== id) errors.push({ mode, id, x, y, actual });
    }
    const point = points.find(p => p.id === probe);
    if (!point) { errors.push({ mode, probe, reason: 'missing probe' }); return; }
    if (width === 390) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
    await settle();
    const actual = await app.getAttribute('data-target');
    if (actual !== probe) errors.push({ mode, probe, actual });
    await page.keyboard.press('Escape');
    await settle();
    const after = await view();
    if (JSON.stringify(before) !== JSON.stringify(after)) errors.push({ mode, reason: 'return drift', before, after });
  }
  await page.keyboard.press('0');
  await settle();
  const full = await view();
  if (!(full.depth < initial.depth)) errors.push({ reason: 'overview not reached', initial, full });
  await check('overview', width === 390 ? 'PH-108-1' : 'PH-104-5');
  await page.keyboard.press('Escape');
  await settle();
  const restored = await view();
  if (JSON.stringify(initial) !== JSON.stringify(restored)) errors.push({ reason: 'overview return drift', initial, restored });
  const ruler = await app.locator('[data-ruler]').first().boundingBox();
  await page.mouse.move(ruler.x + ruler.width / 2, ruler.y + ruler.height / 2);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(45);
  }
  await settle();
  const compressed = await view();
  if (!(compressed.time > 0 && compressed.time < restored.time && compressed.depth === restored.depth)) {
    errors.push({ reason: 'date-only compression not reached', restored, compressed });
  }
  await check('compressed', 'PH-104-5');
  return { width, counts, scales: [initial.depth, full.depth, restored.time, compressed.time], errors };
}
