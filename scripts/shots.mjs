// Screenshots of the real game for the landing page: writes public/shots/*.webp and og.png.
// `npm run build && npx vite preview --port 4173`, then `node scripts/shots.mjs [cutting|making|report|og …]`.
// PW_CHROME points at a browser if Playwright hasn't its own. The shops it opens are in scripts/shots/ and e2e/fixtures/.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const OUT = process.env.OUT || 'public/shots', BASE = process.env.BASE || 'http://localhost:4173/'; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
const HIDE = '.toast,.coach{display:none!important}';
const which = process.argv.slice(2), want = (n) => !which.length || which.includes(n);

async function shop(file) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e) => console.log('pageerror', String(e)));
  await p.goto(`${BASE}play/`); await p.addStyleTag({ content: HIDE });
  await p.getByRole('button', { name: 'Settings' }).click(); await p.locator('input[type=file]').setInputFiles(file);
  await p.getByText('Save loaded.').waitFor({ state: 'attached' });
  return p;
}
const nav = (p, name) => p.locator('nav button', { hasText: name }).first().click();
/** PNG in, WebP out, in the browser that's already open. */
async function webp(p, png, name) {
  const b64 = await p.evaluate(async (src) => {
    const i = new Image(); i.src = `data:image/png;base64,${src}`; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0);
    return [c.toDataURL('image/webp', 0.86).split(',')[1], i.width, i.height];
  }, png.toString('base64'));
  const { writeFileSync } = await import('node:fs'); writeFileSync(`${OUT}/${name}.webp`, Buffer.from(b64[0], 'base64')); console.log(name, `${b64[1]} × ${b64[2]}`);
}

const jobs = {
  async cutting() {
    const p = await shop('scripts/shots/cutting.workshop');
    await nav(p, 'Lathe'); await p.getByRole('tab', { name: 'machine' }).click();
    await p.getByRole('button', { name: '▶ Start spindle' }).click(); await p.getByRole('button', { name: '◀ Carriage' }).click();
    await p.getByTestId('chips').waitFor(); await p.waitForTimeout(6000);
    await webp(p, await p.screenshot(), 'phone-cutting');
  },
  async making() {
    const p = await shop('scripts/shots/grown.workshop');
    await nav(p, 'Shop'); await p.getByRole('button', { name: 'How it got here' }).click();
    const top = async () => (await p.getByTestId('ladder').boundingBox()).y;
    await p.evaluate((y) => scrollBy(0, y - 110), await top()); await p.waitForTimeout(300);
    await webp(p, await p.screenshot({ clip: { x: 0, y: 104, width: 390, height: 480 } }), 'ladder');
    await p.getByRole('button', { name: /^Test bar/ }).click(); await p.waitForTimeout(1400);
    const box = await p.getByRole('dialog').boundingBox();
    await webp(p, await p.screenshot({ clip: { x: 0, y: box.y, width: 390, height: 480 } }), 'same-cut');
  },
  async report() {
    const p = await shop('e2e/fixtures/spacers-delivered.workshop');
    await nav(p, 'Jobs'); await p.getByRole('tab', { name: /Done/ }).click(); await p.getByRole('button', { name: 'Report', exact: true }).first().click(); await p.waitForTimeout(600);
    await webp(p, await p.locator('.paper').first().screenshot(), 'spacer-report');
  },
  async og() {
    const c = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), p = await c.newPage();
    await p.goto(BASE); await p.evaluate(() => document.fonts.ready);
    for (let i = 0; i < 6; i++) await p.locator('#fix-demo [data-act="next"]').click();
    await p.addStyleTag({ content: `.top nav,.cta,.fine,.kicker,.band,.titleblock,.fix-buttons,.demo-note,.fix-way,.fix-key{display:none!important} .sheet{max-width:none;padding:0 56px} .hero{padding:44px 0;gap:48px;grid-template-columns:1.05fr .95fr!important} h1{font-size:60px!important} .lead{font-size:23px!important}` });
    await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/og.png` }); console.log('og 1200 × 630');
  },
};
await Promise.all(Object.keys(jobs).filter(want).map((n) => jobs[n]().catch((e) => { console.log(n, 'FAILED', String(e).split('\n')[0]); process.exitCode = 1; })));
await browser.close();
