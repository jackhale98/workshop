import { test, expect, fresh } from './helpers';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./fixtures/spacers-delivered.workshop', import.meta.url));

test('the job board: offers say whether the shop can do them, and what would change that', async ({ page, errors }, info) => {
  void errors;
  await fresh(page);
  await page.locator('nav button', { hasText: 'Paperwork' }).click();
  await page.locator('input[type=file]').setInputFiles(fixture);
  await expect(page.getByText('Save loaded.')).toBeVisible();
  // a few days of offers
  for (let d = 0; d < 3; d++) {
    const end = page.getByRole('button', { name: 'End day' });
    await end.click();
    const again = page.getByRole('button', { name: 'Tap again to end' });
    if (await again.count()) await again.click();
  }
  await page.locator('nav button', { hasText: 'Jobs' }).click();
  const offers = page.locator('.panel', { hasText: 'Offers' }).locator('.list-item');
  await expect(offers.first()).toBeVisible();
  await expect(offers.locator('.tag.good').first()).toBeVisible(); // always one in reach
  // open one that isn't in reach, if there is one, else the first
  const hard = offers.filter({ has: page.locator('.tag.bad, .tag.warn') }).first();
  await ((await hard.count()) ? hard : offers.first()).getByRole('button', { name: 'Open' }).click();
  const panel = page.getByTestId('reach');
  await expect(panel).toContainText('Can the shop do it?');
  await expect(panel).toContainText('Shop holds');
  if (await panel.locator('.tag.bad, .tag.warn').count()) await expect(panel).toContainText('Ways up');
  await page.screenshot({ path: info.outputPath('board.png'), fullPage: true });
});

test('a new career from a seed: the same shop every time', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  const start = async () => {
    await page.locator('nav button', { hasText: 'Paperwork' }).click();
    await page.getByLabel('Seed').fill('friday-lathe');
    await page.getByRole('button', { name: 'New career' }).click();
    await page.getByRole('button', { name: 'Tap again: start over' }).click();
    await page.locator('nav button', { hasText: 'Paperwork' }).click();
    await expect(page.getByText('seed friday-lathe').first()).toBeVisible();
    return page.locator('.panel', { hasText: 'Career' }).innerText();
  };
  const a = await start();
  expect(a).toMatch(/is the worst of it/);
  expect(await start()).toBe(a);
});
