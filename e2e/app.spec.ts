import { test, expect, fresh } from './helpers';

test('installable, and plays offline once loaded', async ({ page, context, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'desktop', 'once is enough');
  await fresh(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.waitForTimeout(500);
  const cdp = await context.newCDPSession(page);
  const m = await cdp.send('Page.getAppManifest');
  expect(m.errors).toEqual([]);
  expect(m.url).toMatch(/manifest\.webmanifest$/);
  const man = await (await page.request.get(m.url)).json();
  expect(new URL(man.start_url, m.url).pathname).toMatch(/\/play\/$/);   // the home-screen icon opens the game, not the landing page
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('nav button', { hasText: 'Lathe' })).toBeVisible();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await expect(page.getByRole('tab', { name: 'machine' })).toBeVisible();
  await context.setOffline(false);
});
