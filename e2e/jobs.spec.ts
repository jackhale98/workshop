import { test, expect, load, nav, tab, fresh } from './helpers';
import { fileURLToPath } from 'node:url';

const shop = fileURLToPath(new URL('./fixtures/bench.workshop', import.meta.url));

test('an offer can be haggled over or turned down, and turning it down can be undone', async ({ page, errors }) => {
  void errors;
  await load(page, shop);
  await nav(page, 'Jobs'); await tab(page, /Offers/);
  const row = page.getByTestId('jobs-offers').locator('.list-item').filter({ hasNotText: 'hinge pin' }).first();
  const title = (await row.locator('b, .grow > div').first().innerText()).split('\n')[0].replace(/\s*(in reach|a stretch|out of reach)\s*$/i, '');
  await row.getByRole('button', { name: 'Open' }).click();
  const card = page.getByRole('dialog');
  await expect(card.getByRole('button', { name: /10%/ })).toBeVisible();
  await card.getByRole('button', { name: 'Decline' }).click();
  await expect(page.getByTestId('jobs-offers')).not.toContainText(title);
  await page.locator('.toast').last().getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('dialog')).toContainText(title);
});

test('Escape and the phone’s Back button close a dialog, and focus goes back where it was', async ({ page, errors }) => {
  void errors;
  await load(page, shop);
  await nav(page, 'Jobs');
  const open = page.locator('.list-item').first().getByRole('button', { name: 'Open' });
  await open.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Jobs', exact: true })).toBeVisible();
});

test('a part scrapped by mistake comes back out of the bin', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.goto('./?demo=mill');
  await nav(page, 'Jobs'); await tab(page, /Tray/);
  const parts = page.locator('.part'), n = await parts.count();
  expect(n).toBeGreaterThan(0);
  await parts.first().getByRole('button', { name: 'Scrap' }).click();
  await expect(parts).toHaveCount(n - 1);
  await page.locator('.toast').last().getByRole('button', { name: 'Undo' }).click();
  await expect(parts).toHaveCount(n);
});

test('a free shop: everything’s there, nothing costs, and the career’s still kept', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Open a free shop' }).click();
  await expect(page.locator('.next-panel')).toContainText('Free shop');
  await nav(page, 'Bench'); await tab(page, 'Your tools');
  await expect(page.locator('.fold')).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('careers')).toContainText('Career 1');
});
