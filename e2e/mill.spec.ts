import { test, expect, fresh, crank } from './helpers';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./fixtures/mill-ready.json', import.meta.url));

test('milling: the vertical slide on the lathe, a cutter, touch off and a cut; the mill’s restorations', async ({ page, errors }, info) => {
  void errors;
  await fresh(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('input[type=file]').setInputFiles(fixture);
  await expect(page.getByText('Save loaded.')).toBeVisible();
  // the keyed shaft's drawing has its keyway, and the panel says what the shop can do about it
  await page.locator('nav button', { hasText: 'Jobs' }).click();
  await page.locator('.list-item', { hasText: 'Keyed shaft' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('svg[aria-label^="Drawing"]')).toContainText('KEYWAY 5');
  await expect(page.getByTestId('reach')).toContainText('Keyway');
  await page.getByRole('button', { name: 'Close' }).click();

  await page.locator('nav button', { hasText: 'Mill' }).click();
  await page.getByRole('tab', { name: 'On the lathe' }).click();
  await page.getByRole('button', { name: /Bolt the vertical slide on/ }).click();
  await page.getByLabel('Part to clamp').selectOption({ label: 'Shaft Ø20 × 60 · 60 long' });
  await page.getByRole('button', { name: /Clamp it in the vise/ }).click();
  await page.getByLabel('Cutter').selectOption({ label: 'End mill 5 mm' });
  await expect(page.getByRole('img', { name: 'The work from above and end on' })).toBeVisible();
  // wind the work along under the cutter, then try to touch the top
  await crank(page, 'Along', 360, 500);
  await crank(page, 'Along', 360, 500);
  await crank(page, 'Along', 360, 500);
  await page.getByRole('button', { name: 'Start spindle' }).click();
  await page.getByRole('button', { name: 'Touch' }).nth(2).click();
  await expect(page.locator('.toast').last()).toContainText(/Touched the top|isn’t over the work/);
  await page.screenshot({ path: info.outputPath('vslide.png'), fullPage: true });
  await page.getByRole('button', { name: 'Stop spindle' }).click();

  await page.getByRole('tab', { name: 'The mill' }).click();
  await page.getByRole('tab', { name: 'Restore' }).click();
  await expect(page.getByText('M3 · Tram the head')).toBeVisible();
  await page.getByRole('button', { name: /Sweep the indicator/ }).click();
  await expect(page.getByText(/Last reading: [+-]\d/).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('mill-restore.png'), fullPage: true });
});

test('the milling demo opens by link, isn’t saved, and leaves the career alone', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await page.goto('./?demo=mill');
  await expect(page.getByRole('status').filter({ hasText: 'Demo shop' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Milling', exact: true })).toBeVisible();
  // the first-keyway guide is running, and moves on as you go
  const guide = page.getByRole('region', { name: 'First keyway' });
  await page.getByRole('button', { name: /Bolt the vertical slide on/ }).click();
  await expect(guide).toContainText('Clamp the shaft');
  await page.getByLabel('Part to clamp').selectOption({ label: 'Shaft Ø20 × 60 (for the keyway) · 60 long' });
  await page.getByRole('button', { name: /Clamp it in the vise/ }).click();
  await expect(guide).toContainText('Put in the end mill');
  await page.getByLabel('Cutter').selectOption({ label: 'End mill 5 mm' });
  await expect(guide).toContainText('Touch the near side');
  await page.screenshot({ path: test.info().outputPath('guide.png'), fullPage: false });
  await page.waitForTimeout(1200);
  // back to the real shop: still the fresh career, with nothing from the demo in it
  await page.getByRole('button', { name: 'Back to my shop' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Demo shop' })).toHaveCount(0);
  // no mill and no slide yet, so no tab for them; the demo's still there to open from Settings
  await expect(page.locator('nav button', { hasText: 'Mill' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('link', { name: 'Open the milling demo shop' })).toBeVisible();
});

test('milling demo: a bracket from flat bar on the rack, and a square end turned in quarters', async ({ page, errors }, info) => {
  void errors;
  await fresh(page);
  await page.goto('./?demo=mill');
  await page.locator('nav button', { hasText: 'Jobs' }).click();
  await page.locator('.list-item', { hasText: 'Bracket, 2 holes' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('svg[aria-label^="Drawing"]')).toContainText('2 × Ø6 THRU');
  await page.screenshot({ path: info.outputPath('bracket-drawing.png') });
  await page.getByRole('button', { name: 'Close' }).click();
  await page.locator('.list-item', { hasText: 'Square-ended shaft' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('svg[aria-label^="Drawing"]')).toContainText('SQUARE 13');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.locator('nav button', { hasText: 'Mill' }).click();
  await page.getByRole('tab', { name: 'The mill' }).click();
  await page.getByLabel('Part to clamp').selectOption({ label: 'Aluminium flat 25.4 × 6.35 × 80 mm (sawn)' });
  await page.getByRole('button', { name: /Clamp it in the vise/ }).click();
  await expect(page.getByText('A block turns onto its next face')).toBeVisible();
  await page.getByRole('button', { name: '½ turn' }).click();
  await expect(page.locator('.toast').last()).toContainText('Turned it 180°');
  // the machines making each other better
  await page.getByRole('tab', { name: 'Tooling' }).click();
  await expect(page.locator('.fold-head', { hasText: 'Cross-slide gib' })).toBeVisible();
  await expect(page.locator('.fold-head', { hasText: 'Mill table nut' })).toBeVisible();
  await expect(page.locator('.card', { hasText: 'Dividing head' }).first()).toContainText('two parts to make');
  await page.screenshot({ path: info.outputPath('mill-tooling.png'), fullPage: true });
  await page.screenshot({ path: info.outputPath('flat-in-vise.png'), fullPage: true });
});
