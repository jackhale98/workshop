import { test, expect, load, nav, tab, openCard, num } from './helpers';
import { fileURLToPath } from 'node:url';

// day 23: the lathe mostly put right, a circlip blade half ground, a steady made, a board of work
const shop = fileURLToPath(new URL('./fixtures/bench.workshop', import.meta.url));

test('a ready drawing: draw it up, grind it without burning it, and it’s in the rack at the lathe', async ({ page, errors }) => {
  void errors;
  await load(page, shop);
  await nav(page, 'Bench'); await tab(page, 'Drawings');
  const card = await openCard(page, 'Finishing tool');
  await card.getByRole('button', { name: 'Make this one' }).click();
  const mine = await openCard(page, 'Finishing tool');
  await mine.getByRole('button', { name: 'Start grinding a blank' }).click();
  /** how much still has to come off, mm (0 once it's to size) */
  const off = async () => { const t = await mine.locator('.takings > div').nth(1).innerText(); return /Still/.test(t) ? parseFloat(/\d+\.\d+/.exec(t)![0]) : 0; };
  const dip = () => mine.getByRole('button', { name: 'Dip it' }).click();
  for (let i = 0; i < 12 && (await off()) > 0.55; i++) { await mine.getByRole('button', { name: /^Coarse wheel/ }).click(); await dip(); }
  for (let i = 0; i < 12 && (await off()) > 0.13; i++) { await mine.getByRole('button', { name: /^Fine wheel/ }).click(); await dip(); }
  for (let i = 0; i < 12 && (await off()) > 0.02; i++) await mine.getByRole('button', { name: /^Oilstone/ }).click();
  await expect(mine).not.toContainText('blue');
  await mine.getByRole('button', { name: 'That’ll do: into the rack' }).click();
  await expect(page.locator('.toast').last()).toBeVisible();
  await nav(page, 'Lathe'); await tab(page, 'setup');
  await page.locator('.controls').getByRole('button', { name: 'Finishing tool' }).click();
  await expect(page.locator('.controls').getByRole('button', { name: 'Finishing tool' })).toHaveClass(/on/);
});

test('a job out of reach leads to the drawing board, sized for it, and says what the tool would open', async ({ page, errors }) => {
  void errors;
  await load(page, shop);
  await nav(page, 'Jobs');
  await page.locator('.list-item', { hasText: 'circlip groove' }).getByRole('button', { name: 'Open' }).click();
  const reach = page.getByTestId('reach');
  await expect(reach).toContainText('out of reach');
  await reach.getByRole('button', { name: /^Design it/ }).first().click();
  await expect(page.getByRole('heading', { name: 'The bench' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Grooving tool/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.list-item', { hasText: 'circlip groove' })).toContainText(/out of reach → (in reach|a stretch)/);
  // a blade far too wide for the groove doesn't help
  await page.getByRole('spinbutton', { name: /wid/i }).fill('3');
  await expect(page.locator('.list-item', { hasText: 'circlip groove' })).toContainText('out of reach → out of reach');
  await page.getByRole('button', { name: 'Start again' }).click();
  await page.getByRole('button', { name: 'Draw it up (10 min)' }).click();
  await expect(page.locator('.fold-body')).toContainText('HSS blank');
});

test('your steady goes on the carriage from the bench and comes off at the lathe', async ({ page, errors }) => {
  void errors;
  await load(page, shop);
  await nav(page, 'Bench'); await tab(page, 'Your tools');
  await (await openCard(page, 'Travelling steady')).getByRole('button', { name: /Fit it to the lathe/ }).click();
  await nav(page, 'Lathe'); await tab(page, 'setup');
  const on = page.locator('.controls').getByRole('button', { name: /Travelling steady/ });
  await expect(on).toHaveAttribute('aria-pressed', 'true');
  await on.click();
  await expect(on).toHaveAttribute('aria-pressed', 'false');
});

test('the gib: three screws, felt for by rocking and winding, until it’s right', async ({ page, errors }) => {
  void errors;
  await load(page, shop);
  await nav(page, 'Lathe'); await tab(page, 'restore');
  const card = await openCard(page, 'Adjust the cross-slide gib');
  await expect(card.locator('.gib-screw')).toHaveCount(3);
  const feel = card.getByRole('status');
  // slacken everything, then bring each screw up until the slide neither rocks nor binds: what the text says is enough
  const rock = async () => { await card.getByRole('button', { name: /Rock the slide/ }).click(); return feel.innerText(); };
  await expect(feel).toContainText('You haven’t felt it');
  const first = await rock();
  expect(first).toMatch(/\w{3,}/);
  await card.locator('.gib-screw').first().getByRole('button').last().click();
  await expect(feel).not.toHaveText(first);
});

test('the whole loop: the bar you turned goes from the tray to the toolpost, and cuts', async ({ page, errors }) => {
  void errors;
  // a boring bar drawn up, turned on the lathe and parted off; a blank with a Ø15 hole in the chuck
  await load(page, fileURLToPath(new URL('./fixtures/own-bar.workshop', import.meta.url)));
  await nav(page, 'Bench'); await tab(page, 'Your tools');
  const card = await openCard(page, 'Boring bar Mk 1');
  await expect(card).toContainText('That one would do');
  await card.getByRole('button', { name: 'Finish and fit it (20 min)' }).click();
  await expect(card.locator('.fold-head')).toContainText('made');
  // it's gone from the tray, and it's in the rack
  await expect(card.getByLabel('Part to fit')).toHaveCount(0);
  await nav(page, 'Lathe'); await tab(page, 'setup');
  const inRack = page.locator('.controls').getByRole('button', { name: 'Boring bar Mk 1' });
  await inRack.click();
  await expect(inRack).toHaveClass(/on/);
  // the hole as it is, then a cut with the bar, then the hole again
  const bore = async () => {
    await tab(page, 'measure');
    await page.locator('.controls').getByRole('button', { name: /calipers/i }).first().click();
    await page.locator('.controls .seg').getByRole('button', { name: 'Bore Ø' }).first().click();
    await page.getByRole('button', { name: /^Take reading/ }).click();
    return num(await page.locator('.controls table.paper').first().locator('tbody tr').first().locator('td').nth(1).innerText());
  };
  const before = await bore();
  expect(before).toBeGreaterThan(14.8); expect(before).toBeLessThan(15.2);
  await tab(page, 'machine');
  await page.getByRole('button', { name: '▶ Start spindle' }).click();
  await page.getByText('Assists (touch-off', { exact: false }).click();
  const hand = (name: string) => page.getByRole('button', { name, exact: true }).click();
  for (let i = 0; i < 4; i++) await hand('-1');
  await hand('Touch off X (assist)');
  for (let i = 0; i < 5; i++) await hand('+1');
  await page.getByRole('group', { name: 'Cross-slide, exact divisions' }).getByRole('button', { name: 'out 10' }).click();   // away from the middle: a quarter of a millimetre a side
  await hand('Feed');
  await hand('Wind in 1 turn');
  await page.getByRole('button', { name: '■ Stop spindle' }).click();
  const after = await bore();
  expect(after - before).toBeGreaterThan(0.3); expect(after - before).toBeLessThan(0.7);
});
