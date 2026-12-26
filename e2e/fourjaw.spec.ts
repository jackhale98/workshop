import { test, expect, fresh, crank } from './helpers';

test('four-jaw: buy it, put it on, and the indicator shows the work running out until the key moves it', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Skip guide' }).first().click();
  await page.locator('nav button', { hasText: 'Market' }).click();
  await page.getByRole('tab', { name: /Machines/ }).click();
  await page.locator('.list-item', { hasText: 'Four-jaw independent chuck' }).getByRole('button', { name: 'Buy' }).click();
  await page.getByRole('tab', { name: /Instruments/ }).click();
  await page.locator('.list-item', { hasText: 'Dial indicator 0–10' }).getByRole('button', { name: 'Buy' }).click();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await page.getByRole('tab', { name: 'restore' }).click();
  await page.getByRole('button', { name: 'Free it without me' }).click();
  await page.getByRole('tab', { name: 'setup' }).click();
  await page.getByRole('button', { name: 'Four-jaw (15 min)' }).click();
  await page.locator('select').first().selectOption({ label: 'Mild steel bar Ø25.4 × 150 mm' });
  await page.locator('input[type=range]').first().fill('40');
  await page.getByRole('button', { name: 'Chuck it (1 min)' }).click();
  await page.getByRole('tab', { name: 'setup' }).click();
  const reading = page.locator('.fourjaw-row .mono');
  await page.getByRole('button', { name: 'Zero the bezel here' }).click();
  await expect(reading).toHaveText('+0.00 mm');
  await crank(page, 'Chuck, by hand', 90, 400);
  const r2 = await reading.innerText();
  await crank(page, 'Chuck, by hand', 90, 400);               // jaw 3 up: the other side of the work
  const half = await reading.innerText();
  expect([r2, half].some((v) => v !== '+0.00 mm')).toBe(true); // it runs out: centred only by eye
  await crank(page, 'Key: jaws 1–3', 90, 400);
  await expect(reading).not.toHaveText(half);                  // the key moved the work
});
