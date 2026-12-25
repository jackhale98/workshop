import { test, expect, latheReady, takePin, load, nav, tab, wheelText, num, openCard } from './helpers';
import { fileURLToPath } from 'node:url';

const shop = fileURLToPath(new URL('./fixtures/bench.workshop', import.meta.url));

test('the space bar is the feed lever: only with the spindle turning, and never through a dialog', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'desktop', 'a keyboard');
  await latheReady(page); await takePin(page);
  const off = page.getByRole('button', { name: 'Off', exact: true });
  await page.locator('.viewport').click({ position: { x: 200, y: 20 } });
  await page.keyboard.press(' ');
  await expect(page.locator('.toast').last()).toContainText('Start the spindle first');
  await expect(off).toHaveClass(/on/);
  await page.getByRole('button', { name: '▶ Start spindle' }).click();
  await page.locator('.viewport').click({ position: { x: 200, y: 20 } });
  await page.keyboard.press(' ');
  await expect(page.getByRole('button', { name: '◀ Carriage' })).toHaveClass(/on/);
  // stopping the spindle knocks the lever out
  await page.getByRole('button', { name: '■ Stop spindle' }).click();
  await expect(off).toHaveClass(/on/);
  // a dialog's open: the arrows are its own, not the carriage's
  const z = num(await wheelText(page, 'Carriage'));
  await page.getByRole('button', { name: 'Deliver…' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(500); await page.keyboard.up('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(num(await wheelText(page, 'Carriage'))).toBeCloseTo(z, 2);
});

test('ending the day while it’s feeding stops everything: the morning finds the machine still', async ({ page, errors }) => {
  void errors;
  await latheReady(page);
  await page.getByRole('button', { name: '▶ Start spindle' }).click();
  await page.getByRole('button', { name: '×10' }).click();
  await page.getByRole('button', { name: '◀ Carriage' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'End day' }).click();
  const again = page.getByRole('button', { name: 'Tap again to end' });
  if (await again.count()) await again.click();
  const morning = page.getByRole('dialog');
  await expect(morning).toContainText('Day 2');
  await morning.getByRole('button', { name: 'Open the shop' }).click();
  await nav(page, 'Lathe'); await tab(page, 'machine');
  await expect(page.getByRole('button', { name: '▶ Start spindle' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Off', exact: true })).toHaveClass(/on/);
  await expect(page.getByRole('button', { name: '×1', exact: true })).toHaveClass(/on/);
});

test('the drawing’s with you at the machine, tolerance and all, and the sound says which way it’s set', async ({ page, errors }, info) => {
  void errors;
  await latheReady(page); await takePin(page);
  if (info.project.name === 'phone') await page.getByRole('button', { name: 'Drawing', exact: true }).click();
  const drawing = page.locator('svg[aria-label^="Drawing"]').first();
  await expect(drawing).toBeVisible();
  await expect(drawing).toContainText(/Ø15\.00 \+0 \/ −0\.15/);
  if (info.project.name === 'phone') await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Sound is on/ }).click();
  await expect(page.getByRole('button', { name: /Sound is off/ })).toHaveText('Sound: off');
});

test('a phone held sideways: the work and the wheels are on the screen together', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'phone', 'a phone');
  await load(page, shop);
  await page.setViewportSize({ width: 839, height: 412 });
  await nav(page, 'Lathe'); await tab(page, 'setup');
  await page.getByRole('button', { name: /Chuck it/ }).click();
  await tab(page, 'machine');
  await expect(page.getByRole('slider', { name: 'Carriage' })).toBeVisible();
  const view = (await page.locator('.viewport').boundingBox())!, wheel = (await page.getByRole('slider', { name: 'Carriage' }).boundingBox())!;
  expect(view.y).toBeGreaterThanOrEqual(0); expect(view.x + view.width).toBeLessThanOrEqual(wheel.x + 1);   // side by side
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(839);          // nothing off the side
});

test('no screen runs off the side of a small phone', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'phone', 'a phone');
  await load(page, shop);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const n of ['Shop', 'Jobs', 'Lathe', 'Bench', 'Market', 'Binder', 'Papers']) {
    await nav(page, n);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), n).toBeLessThanOrEqual(320);
  }
  await nav(page, 'Lathe'); await tab(page, 'restore'); await openCard(page, 'Adjust the cross-slide gib');
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'gib').toBeLessThanOrEqual(320);
});

test('the shop’s saved while it feeds at ×10, not only when it stops', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'desktop', 'once is enough');
  await latheReady(page, 100);
  const minute = () => page.evaluate(() => new Promise<number>((ok) => {
    const r = indexedDB.open('workshop', 1);
    r.onsuccess = () => { const os = r.result.transaction('saves').objectStore('saves'), ix = os.get('careers'); ix.onsuccess = () => { const e = os.get(`career:${ix.result.current}`); e.onsuccess = () => { r.result.close(); ok(e.result.game.day * 1440 + e.result.game.minute); }; }; };
  }));
  await page.getByRole('button', { name: '▶ Start spindle' }).click();
  await page.getByRole('button', { name: '×10' }).click();
  await page.getByRole('button', { name: '◀ Carriage' }).click();
  await page.waitForTimeout(1500);
  const a = await minute();
  await expect.poll(minute, { timeout: 12_000 }).toBeGreaterThan(a);
  await expect(page.getByRole('button', { name: '◀ Carriage' })).toHaveClass(/on/);   // and it was still feeding
});

test('take the only bar out and it can go straight back in; the sound stays as you left it', async ({ page, errors }) => {
  void errors;
  await latheReady(page);
  await page.getByRole('button', { name: /Sound is on/ }).click();
  await tab(page, 'setup');
  await page.getByRole('button', { name: /Unchuck/ }).click();
  await expect(page.getByRole('button', { name: /Chuck it/ })).toBeEnabled();
  await page.getByRole('button', { name: /Chuck it/ }).click();
  await tab(page, 'setup');
  await expect(page.getByRole('button', { name: /Unchuck/ })).toBeVisible();
  await page.waitForTimeout(600);
  await page.reload();
  await nav(page, 'Lathe');
  await expect(page.getByRole('button', { name: /Sound is off/ })).toBeVisible();
});
