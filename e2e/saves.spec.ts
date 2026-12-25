import type { Page } from '@playwright/test';
import { test, expect, fresh } from './helpers';

/** Read or change what's in the game's storage, from inside the page. */
const stored = (page: Page) => page.evaluate(() => new Promise<{ id: string; env: any; list: any[] }>((ok, no) => {
  const r = indexedDB.open('workshop', 1);
  r.onerror = () => no(r.error);
  r.onsuccess = () => {
    const os = r.result.transaction('saves').objectStore('saves'), ix = os.get('careers');
    ix.onsuccess = () => { const id = ix.result.current, e = os.get(`career:${id}`); e.onsuccess = () => { r.result.close(); ok({ id, env: e.result, list: ix.result.list }); }; };
  };
}));
const tamper = (page: Page, change: string) => page.evaluate((src) => new Promise<void>((ok) => {
  const r = indexedDB.open('workshop', 1);
  r.onsuccess = () => {
    const tx = r.result.transaction('saves', 'readwrite'), os = tx.objectStore('saves'), ix = os.get('careers');
    ix.onsuccess = () => { const k = `career:${ix.result.current}`, e = os.get(k); e.onsuccess = () => { const env = e.result; new Function('env', src)(env); os.put(env, k); }; };
    tx.oncomplete = () => { r.result.close(); ok(); };
  };
}), change);
const day = (page: Page) => page.locator('.topbar .stat b').first();

test('a save that won’t open is kept as it is, and says why', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'desktop', 'once is enough');
  await fresh(page);
  await expect.poll(async () => (await stored(page)).env?.saveVersion).toBeGreaterThan(0);
  for (const [change, says] of [['env.saveVersion = 999; env.game.day = 88;', 'newer version'], ['env.saveVersion = 11; env.game.day = 88; delete env.game.instruments;', 'missing or wrong']] as const) {
    await tamper(page, change);
    await page.reload();
    await expect(page.getByRole('heading', { name: /couldn’t be opened/ })).toBeVisible();
    await expect(page.locator('.recovery')).toContainText(says);
    await page.waitForTimeout(1500);
    expect((await stored(page)).env.game.day).toBe(88);
  }
  // a new career leaves it alone, and it's still listed
  await page.getByRole('button', { name: 'Start a new career' }).click();
  await expect(day(page)).toHaveText('1');
  await page.waitForTimeout(1200);
  const s = await stored(page);
  expect(s.list).toHaveLength(2);
  expect(s.env.game.day).toBe(1);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('careers')).toContainText('Career 1');
});

test('a change made just before the page goes is still there after it', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'desktop', 'once is enough');
  await fresh(page);
  await expect.poll(async () => !!(await stored(page)).env).toBe(true);
  await page.locator('nav button', { hasText: 'Market' }).click();
  const cash = page.locator('.topbar .stat b').nth(2);
  const before = await cash.innerText();
  await page.getByRole('button', { name: /^Buy/ }).first().click();
  await expect(cash).not.toHaveText(before);
  const after = await cash.innerText();
  await page.reload();
  await expect(cash).toHaveText(after);
});

test('two tabs on one career: the second to save stops and says so, and nothing is lost', async ({ page, context, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'desktop', 'once is enough');
  await fresh(page);
  await expect.poll(async () => !!(await stored(page)).env).toBe(true);
  const other = await context.newPage();
  await fresh(other);
  const end = async (p: Page) => { await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^(End day|Tap again)/.test(b.textContent ?? ''))!.click()); };
  await other.getByRole('button', { name: 'Skip guide' }).first().click();
  await other.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Skip guide' }).first().click();
  await expect(page.getByRole('alert')).toContainText('Saving has stopped here');
  await page.getByRole('button', { name: 'Keep both' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).list.length).toBe(2);
  void end;
});

test('a screen that crashes leaves the rest of the shop working', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'once is enough');
  await fresh(page);
  await expect.poll(async () => !!(await stored(page)).env).toBe(true);
  await tamper(page, 'env.game.stock.push({ id: "odd", materialId: "unobtainium", shape: "round", dia: 10, length: 50, label: "odd bar" }); env.game.lathe.seized = false;');
  await page.reload();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await page.locator('select[aria-label="What to chuck"]').selectOption('odd').catch(() => { /* already crashed */ });
  await expect(page.getByRole('alert')).toContainText('The rest of the shop still works');
  await page.getByRole('button', { name: 'Back to the shop' }).click();
  await expect(page.locator('.next-panel')).toBeVisible();
});
