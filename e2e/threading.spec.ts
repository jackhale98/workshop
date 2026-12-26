import { test, expect, fresh, openCard, wheelText, num } from './helpers';

test('threading: gears, top slide, the 60° tool, and the half-nut takes the carriage', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Skip guide' }).first().click();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await page.getByRole('tab', { name: 'restore' }).click();
  await page.getByRole('button', { name: 'Free it without me' }).click();
  await expect(page.getByText('R3 · Tailstock clamp stud')).toBeVisible();
  await page.getByRole('tab', { name: 'setup' }).click();
  await page.locator('select').first().selectOption({ label: 'Mild steel bar Ø12.7 × 150 mm (½ in)' });
  await page.locator('input[type=range]').first().fill('45');
  await page.getByRole('button', { name: 'Chuck it (1 min)' }).click();
  await page.getByRole('tab', { name: 'setup' }).click();
  await page.getByRole('button', { name: 'HSS threading tool 60°' }).click();
  await page.locator('select[aria-label="Change gears"]').selectOption('13');
  await page.getByRole('button', { name: /Change gears/ }).click();
  await page.getByRole('button', { name: 'Swung to 29½° (threading)' }).click();
  await page.getByRole('tab', { name: 'machine' }).click();
  await expect(page.locator('.threading')).toBeVisible();
  await page.locator('select[aria-label="Spindle speed"]').selectOption('95');
  await page.getByRole('button', { name: '▶ Start spindle' }).click();
  const z0 = num(await wheelText(page, 'Carriage'));
  await page.getByRole('button', { name: 'Close half-nut' }).click();
  await expect(page.locator('.threading button')).toHaveText(/Half-nut closed/, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  expect(num(await wheelText(page, 'Carriage'))).toBeLessThan(z0 - 1);   // the leadscrew drives it towards the chuck
  await page.locator('.threading button').click();
  await expect(page.locator('.threading button')).toHaveText('Close half-nut');
});

test('the first-thread guide starts from the R3 card and follows along', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Skip guide' }).first().click();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await page.getByRole('tab', { name: 'restore' }).click();
  await page.getByRole('button', { name: 'Free it without me' }).click();
  await (await openCard(page, 'R3 · Tailstock clamp stud')).getByRole('button', { name: 'Guide me through my first thread' }).click();
  await expect(page.locator('.coach-head')).toContainText('First thread · 1/');
  await expect(page.locator('.coach-head b')).toHaveText('Chuck the ½ in bar');
  await page.locator('select').first().selectOption({ label: 'Mild steel bar Ø12.7 × 150 mm (½ in)' });
  await page.locator('input[type=range]').first().fill('60');
  await page.getByRole('button', { name: 'Chuck it (1 min)' }).click();
  await expect(page.locator('.coach-head b')).toHaveText('Turn the thread’s outside Ø');
  await expect(page.locator('.coach-target')).toHaveCount(1);
});
