// Screenshots of the real game for the landing page (public/shots/).
// Needs `npm run build`, `npx vite preview --port 4173`, and the fixture saves in /tmp (see docs/SLICE_NOTES.md 0n).
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const OUT = process.env.OUT || '/tmp/shots'; mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:4173/play/';
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
const HIDE = '.toast{display:none!important} .coach{display:none!important}';

async function ctx(phone, w = 1280, h = 900) {
  const c = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
    : { viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const p = await c.newPage();
  p.on('pageerror', (e) => console.log('pageerror', String(e)));
  await p.goto(URL); await p.locator('nav').waitFor();
  await p.addStyleTag({ content: HIDE });
  return p;
}
async function load(p, file) {
  await p.locator('nav button', { hasText: 'Paperwork' }).click();
  await p.locator('input[type=file]').setInputFiles(file);
  await p.getByText('Save loaded.').waitFor({ state: 'attached' });
}
const which = process.argv.slice(2);
const want = (n) => !which.length || which.includes(n);

if (want('thread')) {
  const p = await ctx(false);
  await load(p, '/tmp/fx-thread.json');
  await p.locator('nav button', { hasText: 'Lathe' }).click();
  await p.getByRole('tab', { name: 'machine' }).click();
  await p.waitForTimeout(1500);
  await p.locator('.station').screenshot({ path: `${OUT}/thread-station.png` });
  await p.locator('.viewport').first().screenshot({ path: `${OUT}/thread-view.png` });
  await p.locator('.threading').screenshot({ path: `${OUT}/thread-dial.png` });
  await p.locator('.wheels').first().screenshot({ path: `${OUT}/wheels.png` });
  await p.context().close();
}
if (want('phone')) {
  const p = await ctx(true);
  await load(p, '/tmp/fx-thread.json');
  await p.locator('nav button', { hasText: 'Lathe' }).click();
  await p.getByRole('tab', { name: 'machine' }).click();
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/phone-thread.png` });
  await p.context().close();
}
if (want('four')) {
  const p = await ctx(false);
  await load(p, '/tmp/fx-four.json');
  await p.locator('nav button', { hasText: 'Lathe' }).click();
  await p.waitForTimeout(800);
  await p.locator('.viewport').first().screenshot({ path: `${OUT}/four-view.png` });
  await p.getByRole('tab', { name: 'machine' }).click();
  await p.getByRole('button', { name: /Stop spindle/ }).click().catch(() => console.log('no stop'));
  await p.getByRole('tab', { name: 'setup' }).click();
  const slider = p.locator('.card', { hasText: 'Dial it in' }).locator('input[type=range]');
  await slider.fill('22');
  await p.getByRole('button', { name: 'Zero the bezel here' }).click();
  const wheel = p.getByRole('slider', { name: 'Chuck, by hand' });
  const bb = (await wheel.boundingBox());
  const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2, R = bb.width * 0.38;
  await p.mouse.move(cx, cy - R); await p.mouse.down();
  for (let a = -90; a <= -90 + 140; a += 5) { await p.mouse.move(cx + R * Math.cos(a * Math.PI / 180), cy + R * Math.sin(a * Math.PI / 180)); await p.waitForTimeout(15); }
  await p.mouse.up(); await p.waitForTimeout(400);
  await p.locator('.card', { hasText: 'Dial it in' }).screenshot({ path: `${OUT}/four-dial.png` });
  await p.getByRole('button', { name: '3D', exact: true }).click();
  await p.waitForTimeout(2500);
  const cv = p.locator('.viewport canvas').first();
  const cb = await cv.boundingBox();
  await p.mouse.move(cb.x + cb.width * 0.45, cb.y + cb.height * 0.35);
  for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(60); }
  await p.waitForTimeout(1200);
  await p.locator('.viewport').first().screenshot({ path: `${OUT}/four-3d.png` });
  await p.context().close();
}
if (want('report')) {
  const p = await ctx(false);
  await load(p, 'e2e/fixtures/spacers-delivered.workshop');
  await p.locator('nav button', { hasText: 'Jobs' }).click();
  await p.getByRole('button', { name: 'Report', exact: true }).first().click();
  await p.waitForTimeout(600);
  await p.locator('.paper').first().screenshot({ path: `${OUT}/report.png` });
  await p.context().close();
}
if (want('binder')) {
  const p = await ctx(false);
  await p.locator('nav button', { hasText: 'Binder' }).click();
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/binder.png` });
  await p.context().close();
}
await browser.close();
