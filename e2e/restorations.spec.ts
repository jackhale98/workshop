import { test, expect, fresh } from './helpers';

test('R5 lift test reads the bearings; the catch plate goes on for work between centres; R4 waits for the stud', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Skip guide' }).first().click();
  await page.locator('nav button', { hasText: 'Market' }).click();
  await page.getByRole('tab', { name: /Instruments/ }).click();
  await page.locator('.list-item', { hasText: 'Dial indicator 0–10' }).getByRole('button', { name: 'Buy' }).click();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await page.getByRole('tab', { name: 'restore' }).click();
  await page.getByRole('button', { name: 'Free it' }).click();
  const r4 = page.locator('.card', { hasText: 'R4 · Line up the tailstock' });
  await expect(r4).toContainText('First the clamp stud (R3)');
  const r5 = page.locator('.card', { hasText: 'R5 · Spindle bearings' });
  await r5.getByRole('button', { name: 'Lift test (5 min)' }).click();
  await expect(r5).toContainText(/The chuck lifts 0\.0\d mm/);
  await page.getByRole('tab', { name: 'setup' }).click();
  await page.getByRole('button', { name: 'Centres (10 min)' }).click();
  await expect(page.getByText('Workholding — between centres')).toBeVisible();
  await expect(page.getByText(/Nothing in the parts tray/)).toBeVisible();
  await page.getByRole('button', { name: 'Live centre' }).click();
  await expect(page.getByText(/Live centre in the tailstock/)).toBeVisible();
});
