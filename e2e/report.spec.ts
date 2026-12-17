import { test, expect, fresh } from './helpers';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./fixtures/spacers-delivered.workshop', import.meta.url));

test('a delivered batch of spacers shows the set on the inspection report', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('input[type=file]').setInputFiles(fixture);
  await expect(page.getByText('Save loaded.')).toBeVisible();
  await page.locator('nav button', { hasText: 'Jobs' }).click();
  await page.getByRole('tab', { name: /Done/ }).click();
  await page.getByRole('button', { name: 'Report', exact: true }).first().click();
  await expect(page.getByText('Lengths — the set')).toBeVisible();
  await expect(page.getByText(/a matched set\./)).toBeVisible();
  await expect(page.locator('.paper svg circle')).toHaveCount(4);
  await expect(page.getByRole('cell', { name: 'to the bar stop' })).toHaveCount(3);
});
