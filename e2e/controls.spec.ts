import { test, expect, latheReady, wheelText, num } from './helpers';

test('touching a wheel turns it and never scrolls the page', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'phone', 'touch only');
  await latheReady(page);
  const wheel = page.getByRole('slider', { name: 'Carriage' });
  await wheel.scrollIntoViewIfNeeded();
  const bb = (await wheel.boundingBox())!;
  const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2, r = bb.width * 0.35;
  const scrolls = () => page.evaluate(() => [window.scrollY, ...[...document.querySelectorAll('*')].map((e) => e.scrollTop)].join(','));
  const before = await scrolls();
  const z0 = num(await wheelText(page, 'Carriage'));
  const cdp = await page.context().newCDPSession(page);
  const pts = Array.from({ length: 40 }, (_, i) => [cx + r * Math.cos(-Math.PI / 2 + i * 0.12), cy + r * Math.sin(-Math.PI / 2 + i * 0.12)]);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0][0], y: pts[0][1] }] });
  for (const [x, y] of pts.slice(1)) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await page.waitForTimeout(16); }
  // then the thumb slides straight down off the wheel, as it would on a real phone
  for (let k = 1; k <= 20; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pts[39][0], y: pts[39][1] + k * 15 }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  expect(num(await wheelText(page, 'Carriage'))).toBeGreaterThan(z0);   // clockwise: the carriage went right
  expect(await scrolls()).toBe(before);
});

test('arrow keys: ↓ winds the cross-slide in, ↑ out; ← → move the carriage', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'desktop', 'keyboard only');
  await latheReady(page);
  await page.getByRole('slider', { name: 'Carriage' }).click();   // a focused wheel must not steal the keys
  const z0 = num(await wheelText(page, 'Carriage'));
  const x0 = num(await wheelText(page, 'Cross-slide'));
  await page.keyboard.down('ArrowDown'); await page.waitForTimeout(600); await page.keyboard.up('ArrowDown'); await page.waitForTimeout(300);
  const x1 = num(await wheelText(page, 'Cross-slide'));
  expect(x1).toBeGreaterThan(x0 + 5);
  expect(num(await wheelText(page, 'Carriage'))).toBeCloseTo(z0, 2);
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(300); await page.keyboard.up('ArrowUp'); await page.waitForTimeout(300);
  expect(num(await wheelText(page, 'Cross-slide'))).toBeLessThan(x1);
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(400); await page.keyboard.up('ArrowLeft'); await page.waitForTimeout(300);
  expect(num(await wheelText(page, 'Carriage'))).toBeLessThan(z0);
});
