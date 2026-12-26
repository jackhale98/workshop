import { fileURLToPath } from 'node:url';
import { test, expect, fresh, coachTitle, crank, load, nav, openCard, tab, takeMeThere } from './helpers';

const bench = fileURLToPath(new URL('./fixtures/bench.workshop', import.meta.url));

test('free the lathe by hand: oil the cups, rock it back and forth, and it runs', async ({ page, errors }) => {
  void errors;
  test.setTimeout(90_000);
  await fresh(page);
  await page.getByRole('button', { name: 'Skip guide' }).first().click();
  await nav(page, 'Lathe');
  await expect(page.getByRole('group', { name: /seized lathe/ })).toBeVisible();
  // dry, it won't give
  await crank(page, 'Rock the chuck', 60, 200);
  await expect(page.getByTestId('freeing')).toContainText('Dry');
  for (const cup of ['Back bearing', 'Front bearing', 'Cross-slide', 'Bed ways', 'Leadscrew']) await page.getByRole('button', { name: `${cup}: put oil in` }).click();
  // half done, it's still half done tomorrow
  await crank(page, 'Rock the chuck', -60, 200); await crank(page, 'Rock the chuck', 60, 200);
  await expect(page.getByTestId('freeing')).toContainText(/turns 1\d° each way/);
  let way = -1;
  for (let i = 0; i < 24 && (await page.getByTestId('freeing').count()); i++, way = -way) {
    const said = await page.getByTestId('freeing').innerText(), arc = /turns (\d+)°/.exec(said), run = /runs (\d+) mm/.exec(said);
    await crank(page, arc ? 'Rock the chuck' : 'Rock the carriage', way * (arc ? 2 * +arc[1] + 30 : 8 * +run![1] + 60), 150);
  }
  const done = page.getByRole('dialog');
  await expect(done).toContainText('you can make on it');
  await done.getByRole('button', { name: 'Get to work' }).click();
  await expect(page.getByRole('tab', { name: 'setup' })).toBeEnabled();
});

test('the keyboard frees it too', async ({ page, errors }) => {
  void errors;
  await fresh(page);
  await expect.poll(() => coachTitle(page)).toBe('Read the job'); await takeMeThere(page);
  await nav(page, 'Lathe');
  const cup = page.getByRole('button', { name: 'Back bearing: put oil in' });
  await cup.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Back bearing: oiled' })).toBeVisible();
  await page.getByRole('slider', { name: 'Rock the chuck' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('freeing')).toContainText('Dry');
});

test('how close the shop can work: every error named, the next thing to do, and how it got here', async ({ page, errors }, info) => {
  void errors;
  await load(page, bench);
  await nav(page, 'Shop');
  const card = page.getByTestId('how-close');
  await expect(card.getByTestId('hold')).toHaveText(/^±0\.0\d+$/);
  await expect(card).toContainText('What’s in the way');
  await expect(card).toContainText('the limit');
  const before = await card.getByTestId('hold').innerText();
  await card.getByLabel('Kind of work').selectOption({ label: 'Lengths that match' });
  await expect(card.getByTestId('hold')).not.toHaveText(before);
  await card.getByRole('button', { name: 'How it got here' }).click();
  const ladder = page.getByTestId('ladder');
  await expect(ladder).toContainText('As you found it');
  if (info.project.name === 'phone') {
    await ladder.getByRole('listitem').last().getByRole('button').click();
    await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape');
  }
  // nothing hangs off the side, and nothing's cut short
  expect(await page.evaluate(() => [...document.querySelectorAll('.ladder *, .close *')].filter((e) => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible' && e.clientWidth > 0).length)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('set the gib by feel, and the same bit of bar is cut again beside the last', async ({ page, errors }) => {
  void errors;
  await load(page, bench);
  await nav(page, 'Lathe'); await tab(page, 'restore');
  const card = await openCard(page, 'Adjust the cross-slide gib'), feel = card.getByRole('status'), turns: Record<string, number> = { knocks: 4, clicks: 2, 'just moves': 1, solid: 0 };
  for (let k = 0; k < 5; k++) {
    await card.getByRole('button', { name: /Rock the slide/ }).click();
    if (await page.getByTestId('landed').count()) break;
    const said = await feel.innerText();
    for (const screw of ['Front', 'Middle', 'Back']) {
      const n = turns[new RegExp(`${screw.toLowerCase()} (knocks|clicks|just moves|solid)`).exec(said)![1]];
      for (let i = 0; i < n; i++) await card.getByRole('button', { name: `${screw} screw: ⅛ turn in` }).click();
    }
    if (/smooth/.test(await feel.innerText())) break;
    await card.getByRole('button', { name: /Wind it through/ }).click();
    if (await page.getByTestId('landed').count()) break;
  }
  const landed = page.getByTestId('landed');
  await expect(landed).toBeVisible();
  await expect(landed).toContainText('cut the same way as last time');
  await expect(landed.getByTestId('before-after')).toContainText(/Before[\s\S]*Now/i);
  await landed.getByRole('button', { name: 'Back to work' }).click();
  await expect(landed).toHaveCount(0);
});
