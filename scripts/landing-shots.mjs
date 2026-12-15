// Full-page screenshots of the landing page (phone and desktop) for review. Needs the preview server on :4173.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
for (const [name, opts] of [['desk', { viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 }], ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
  const p = await (await b.newContext(opts)).newPage();
  p.on('pageerror', (e) => console.log('pageerror', String(e)));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  await p.goto('http://localhost:4173/');
  await p.waitForLoadState('networkidle');
  await p.evaluate(() => document.fonts.ready);
  for (let y = 0; y < 12000; y += 600) { await p.evaluate((v) => window.scrollTo(0, v), y); await p.waitForTimeout(60); }
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(300);
  await p.screenshot({ path: `/tmp/shots/landing-${name}.png`, fullPage: true });
  console.log(name, await p.evaluate(() => document.documentElement.scrollHeight));
}
await b.close();
