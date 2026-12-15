import { test, expect, fresh, crank } from './helpers';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./fixtures/gear-plate.workshop', import.meta.url));

test('the gear project: drill a plate hole off the leadscrew dial, carry on round, grind the cutter', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.locator('nav button', { hasText: 'Paperwork' }).click();
  await page.locator('input[type=file]').setInputFiles(fixture);
  await expect(page.getByText('Save loaded.')).toBeVisible();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await page.getByRole('tab', { name: 'gear' }).click();
  await expect(page.getByText('5 of 127 holes')).toBeVisible();
  // a bit over 14° on the wheel is about 3.9 divisions
  await crank(page, 'Leadscrew, by hand', 14.2, 300);
  await page.getByRole('button', { name: 'Drill a hole here (2 min)' }).click();
  await expect(page.getByText('6 of 127 holes')).toBeVisible();
  await page.getByRole('button', { name: /Carry on round/ }).first().click();
  await expect(page.locator('.card', { hasText: '1 · Dividing plate' })).toContainText(/last space|ran right round/);
  await page.getByRole('button', { name: 'Rough it out on the grinder (25 min)' }).click();
  await expect(page.getByText('Against the template:')).toBeVisible();
  await page.getByRole('button', { name: 'Grind the tip (5 min)' }).click();
  await expect(page.locator('.card', { hasText: '3 · Fly cutter' })).toContainText('metal proud');
});
