import { test, expect, fresh } from './helpers';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./fixtures/spacers-delivered.workshop', import.meta.url));

test('the job board: offers say whether the shop can do them, and what would change that', async ({ page, errors }, info) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Settings' }).click();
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

test('settings: careers side by side, the same shop from a seed, backups, switching and deleting', async ({ page, errors }, info) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Career name')).toHaveValue('Career 1');
  const career = () => page.getByTestId('this-career').innerText();
  const fromSeed = async () => {
    await page.getByLabel('Seed', { exact: true }).fill('friday-lathe');
    await page.getByRole('button', { name: 'New career' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByText('seed friday-lathe').first()).toBeVisible();
    return (await career()).replace(/Career \d+/, '');
  };
  const a = await fromSeed();
  expect(a).toMatch(/Worst on this lathe/);
  expect(await fromSeed()).toBe(a);                       // the same seed: the same shop
  const careers = page.getByTestId('careers');
  await expect(careers.locator('.list-item')).toHaveCount(2);   // Career 1 and Career 2 kept
  // a backup of this one
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up to a file' }).click();
  const file = info.outputPath('backup.workshop');
  await (await dl).saveAs(file);
  // back to Career 1, and it survives a reload
  await careers.locator('.list-item', { hasText: 'Career 1' }).getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Career name')).toHaveValue('Career 1');
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Career name')).toHaveValue('Career 1');
  // delete Career 2 (two taps), then restore the backup as another career
  const c2 = page.getByTestId('careers').locator('.list-item', { hasText: 'Career 2' });
  await c2.getByRole('button', { name: 'Delete' }).click();
  await c2.getByRole('button', { name: 'Tap again: delete' }).click();
  await expect(page.getByTestId('careers').locator('.list-item', { hasText: 'Career 2' })).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByText('Save loaded.')).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Career name')).toHaveValue(/restored/);
  await expect(page.getByText('seed friday-lathe').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('settings.png'), fullPage: true });
});
