import { test, expect, fresh, coachTitle, takeMeThere, crank, wheelText, num } from './helpers';

test('guided first job: from the shop to the first pass, by hand on the wheels', async ({ page, errors }) => {
  void errors;
  test.setTimeout(180_000);   // the longest playthrough; slow when it shares two cores with the others
  await fresh(page);
  await expect.poll(() => coachTitle(page)).toBe('Read the job');
  await takeMeThere(page);
  await page.getByRole('button', { name: 'Open' }).first().click();
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => coachTitle(page)).toBe('Free the lathe');
  await takeMeThere(page);
  await page.getByRole('button', { name: 'Free it without me' }).click();
  await expect.poll(() => coachTitle(page)).toBe('Chuck the bar');
  await takeMeThere(page);
  await page.locator('select').first().selectOption({ label: 'Mild steel bar Ø25.4 × 150 mm' });
  await page.locator('input[type=range]').first().fill('62');
  await page.getByRole('button', { name: 'Chuck it (1 min)' }).click();
  await expect.poll(() => coachTitle(page)).toBe('Start the spindle');
  await takeMeThere(page);
  await page.locator('select[aria-label="Spindle speed"]').selectOption('450');
  await page.getByRole('button', { name: '▶ Start spindle' }).click();
  await expect.poll(() => coachTitle(page)).toBe('Bring the tool over the work');

  for (let i = 0; i < 8 && (await coachTitle(page)) === 'Bring the tool over the work'; i++) await crank(page, 'Carriage', -120, 600);
  await expect.poll(() => coachTitle(page)).toBe('Touch off');
  for (let i = 0; i < 80 && (await coachTitle(page)) === 'Touch off'; i++) await crank(page, 'Cross-slide', 15, 200);
  await expect.poll(() => coachTitle(page)).toBe('Zero the dial');
  await page.locator('input[placeholder="Ø here"]').fill('25.4');
  await page.getByRole('button', { name: 'Zero X dial' }).click();
  await expect.poll(() => coachTitle(page)).toBe('Back off to the right');
  // on a phone the drawing and the wheel you're told to turn are both whole, whatever size it is
  const own = page.viewportSize()!;
  if (own.width < 600) for (const [width, height] of [[390, 844], [390, 664], [360, 740], [360, 640], [own.width, own.height]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await page.locator('.coach-target .wheel').evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    const see = await page.evaluate(() => {
      const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
      const w = box('.coach-target .wheel'), sheet = box('.controls').top;
      const cut = [...document.querySelectorAll('.viewport > *')].map((e) => e.getBoundingClientRect()).filter((b) => b.height && b.top < sheet - 2 && b.bottom > sheet + 5);
      return { wheelTop: w.top - box('.machine-strip').bottom, wheelBottom: innerHeight - w.bottom, drawing: sheet - box('.viewport svg').bottom, halfRows: cut.length };
    });
    expect(see.wheelTop, `${width}×${height}: top of the wheel`).toBeGreaterThan(-6);
    expect(see.wheelBottom, `${width}×${height}: bottom of the wheel`).toBeGreaterThan(-3);
    expect(see.drawing, `${width}×${height}: the drawing`).toBeGreaterThan(-3);
    expect(see.halfRows, `${width}×${height}: rows cut in half`).toBe(0);
  }
  for (let i = 0; i < 10 && (await coachTitle(page)) === 'Back off to the right'; i++) await crank(page, 'Carriage', 240, 600);
  await expect.poll(() => coachTitle(page)).toBe('Set a roughing cut');
  for (let i = 0; i < 6 && (await coachTitle(page)) === 'Set a roughing cut'; i++) await crank(page, 'Cross-slide', 60, 400);
  await expect.poll(() => coachTitle(page)).toBe('Take the pass');

  // power feed the pass at ×10 until the guide sees it reach the far end
  await page.getByRole('button', { name: '×10' }).click();
  await page.getByRole('button', { name: '◀ Carriage' }).click();
  await expect.poll(() => coachTitle(page), { timeout: 45_000 }).toBe('Rough it down');
  await page.getByRole('button', { name: 'Off', exact: true }).click();

  // stop the spindle with the tool still in the cut: it must still back off both ways
  await page.getByRole('button', { name: '■ Stop spindle' }).click();
  const z0 = num(await wheelText(page, 'Carriage'));
  const x0 = num(await wheelText(page, 'Cross-slide'));
  await crank(page, 'Cross-slide', -540, 800);
  expect(num(await wheelText(page, 'Cross-slide'))).toBeLessThan(x0 - 5);
  await crank(page, 'Carriage', 360, 800);
  expect(num(await wheelText(page, 'Carriage'))).toBeGreaterThan(z0 + 5);
});
