import { test, expect } from './helpers';

const ROOT = 'http://localhost:4173/';

test('landing page: the worn cross-slide, the thread dial, and the way into the game', async ({ page, errors }) => {
  void errors;
  await page.goto(ROOT);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Free the lathe');
  for (const img of await page.locator('main img').all()) {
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
