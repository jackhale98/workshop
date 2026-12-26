import { test as base, expect, type Page } from '@playwright/test';

/** Every test fails on an uncaught page error. */
export const test = base.extend<{ errors: string[] }>({
  errors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await use(errors);
    expect(errors, 'uncaught page errors').toEqual([]);
  },
});
export { expect };

export async function fresh(page: Page) {
  await page.goto('./');
  await expect(page.locator('nav')).toBeVisible();
}

export const coachTitle = async (page: Page) => ((await page.locator('.coach').count()) ? (await page.locator('.coach-head b').first().innerText()) : '-');

export async function takeMeThere(page: Page) {
  const b = page.getByRole('button', { name: 'Take me there' });
  if (await b.count()) await b.click();
}

/** The value a wheel reports (its aria-valuetext), e.g. "Z 12.30 mm" or "40.0 div · Ø23.3". */
export const wheelText = (page: Page, label: string) => page.getByRole('slider', { name: label }).getAttribute('aria-valuetext');
export const num = (s: string | null) => Number(/-?\d+(\.\d+)?/.exec(s ?? '')?.[0] ?? NaN);

/** Crank a handwheel by dragging round it with the mouse (positive = clockwise). */
export async function crank(page: Page, label: string, deg: number, ms = 600) {
  const el = page.getByRole('slider', { name: label });
  await el.scrollIntoViewIfNeeded();
  const bb = (await el.boundingBox())!;
  const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2, R = bb.width * 0.38;
  let a = -90;
  const steps = Math.max(4, Math.round(Math.abs(deg) / 6));
  const at = (d: number) => [cx + R * Math.cos((d * Math.PI) / 180), cy + R * Math.sin((d * Math.PI) / 180)] as const;
  await page.mouse.move(...at(a));
  await page.mouse.down();
  for (let i = 0; i < steps; i++) { a += deg / steps; await page.mouse.move(...at(a)); await page.waitForTimeout(ms / steps); }
  await page.mouse.up();
  await page.waitForTimeout(250);
}

export const nav = (page: Page, name: string) => page.locator('nav button', { hasText: name }).first().click();
export const tab = (page: Page, name: string | RegExp) => page.getByRole('tab', { name }).first().click();

/** Open a card that folds (the lathe's repairs, the bench's drawings and tools), by its title. */
export async function openCard(page: Page, title: string | RegExp) {
  const card = page.locator('.fold', { hasText: title }).first(), head = card.locator('.fold-head');
  await expect(head).toBeVisible();
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  return card;
}

/** Load a saved shop from a file. */
export async function load(page: Page, file: string) {
  await fresh(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByText('Save loaded.')).toBeVisible();
}

/** Take on Mrs. Okafor's pin, the first job on the board. */
export async function takePin(page: Page) {
  await nav(page, 'Jobs');
  await page.locator('.list-item', { hasText: 'hinge pin' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Accept' }).click();
  await nav(page, 'Lathe'); await tab(page, 'machine');
}

/** Free the seized lathe and chuck the 150 mm steel bar, guide off. */
export async function latheReady(page: Page, stickout = 62) {
  await fresh(page);
  await page.getByRole('button', { name: 'Skip guide' }).first().click();
  await page.locator('nav button', { hasText: 'Lathe' }).click();
  await page.getByRole('tab', { name: 'restore' }).click();
  await page.getByRole('button', { name: 'Free it without me' }).click();
  await page.getByRole('tab', { name: 'setup' }).click();
  await page.locator('select').first().selectOption({ label: 'Mild steel bar Ø25.4 × 150 mm' });
  await page.locator('input[type=range]').first().fill(String(stickout));
  await page.getByRole('button', { name: 'Chuck it (1 min)' }).click();
  await page.getByRole('tab', { name: 'machine' }).click();
}
