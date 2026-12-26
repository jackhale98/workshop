import { test, expect } from './helpers';

const ROOT = 'http://localhost:4173/';

test('landing page: the worn lathe put right a part at a time, the cross-slide, the thread dial, and the way into the game', async ({ page, errors }) => {
  void errors;
  await page.goto(ROOT);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Use it to make the parts that fix it');

  // the worn lathe: each part fitted brings the size in, and is inked on the drawing; nothing moves about while you do it
  const fix = page.locator('#fix-demo'), half = fix.locator('[data-bind="half"]'), next = fix.locator('[data-act="next"]');
  const size = async () => Number(/[\d.]+/.exec(await half.innerText())![0]);
  await expect(fix.locator('.made')).toHaveCount(0);
  const tall = (await fix.boundingBox())!.height, found = await size(); let was = found;
  while ((await next.innerText()).toLowerCase() !== 'start again') { await next.click(); const now = await size(); expect(now).toBeLessThan(was); was = now; expect((await fix.boundingBox())!.height).toBe(tall); }
  expect(was).toBeLessThan(found / 5);
  await expect(fix.locator('.made')).toHaveCount(7);
  await next.click(); expect(await size()).toBe(found);

  for (const img of await page.locator('main img:visible').all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  }

  // cross-slide: in 30 divisions moves the tool; back 10 doesn't (the nut's 0.38 mm of slack)
  const wheel = page.getByRole('slider', { name: 'Cross-slide dial' });
  const box = page.locator('#backlash-demo');
  await box.scrollIntoViewIfNeeded();
  const h0 = (await box.boundingBox())!.height;
  await wheel.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
  const tool = page.locator('#backlash-demo [data-bind="tool"]');
  await expect(tool).toHaveText('0.762 mm');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  await expect(tool).toHaveText('0.762 mm');
  await expect(page.locator('#backlash-demo [data-bind="dial"]')).toHaveText('+20 div');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  await expect(tool).not.toHaveText('0.762 mm');
  expect((await box.boundingBox())!.height).toBe(h0);   // nothing reflows while you turn it

  // thread dial: closing the half-nut catches somewhere and says what that means for 13 TPI
  const demo = page.locator('#dial-demo');
  await demo.scrollIntoViewIfNeeded();
  const d0 = (await demo.boundingBox())!.height;
  await demo.getByRole('button', { name: 'Start spindle' }).click();
  await demo.getByRole('button', { name: 'Close half-nut' }).click();
  await expect(demo.locator('[data-bind="result"]')).toHaveText(/^(Line \d|A half line|Between lines)/, { timeout: 5000 });
  expect((await demo.boundingBox())!.height).toBe(d0);
  await expect(demo.getByRole('button', { name: 'Open half-nut' })).toBeVisible();

  await page.getByRole('link', { name: 'Play in your browser' }).first().click();
  await expect(page).toHaveURL(/\/play\/$/);
  await expect(page.locator('nav button', { hasText: 'Lathe' })).toBeVisible();
});
