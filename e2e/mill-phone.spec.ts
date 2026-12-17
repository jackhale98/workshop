import { test, expect, coachTitle, num } from './helpers';
import type { Locator, Page } from '@playwright/test';

/**
 * A keyway cut on a phone, start to finish, through the guide — checking at every step that what the step needs
 * is on the screen together: the view of the work, the guide, the control it points at, and (while cutting) the
 * spindle button. Nothing has to be scrolled to between looking and doing.
 */

/** Wholly on the screen, and nothing drawn over its middle. */
async function onScreen(page: Page, loc: Locator, what: string) {
  await expect(loc, what).toBeVisible();
  const bb = (await loc.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(bb.y, `${what}: top on screen`).toBeGreaterThanOrEqual(0);
  expect(bb.y + bb.height, `${what}: bottom on screen`).toBeLessThanOrEqual(vp.height + 1);
  const hit = await loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && (el === top || el.contains(top));
  });
  expect(hit, `${what}: not covered`).toBe(true);
}

const PER = { Along: 0.0254, Across: 0.0254, Depth: 0.03175 } as const;
type Ax = keyof typeof PER;

/** The dial, in divisions. */
const dial = async (page: Page, a: Ax) => num(await page.getByRole('slider', { name: a }).getAttribute('aria-valuetext'));

/** Wind a wheel with its keys to a dial reading (divisions): runs of big steps, then single divisions. */
async function windTo(page: Page, a: Ax, target: number) {
  const el = page.getByRole('slider', { name: a });
  for (let i = 0; i < 200; i++) {
    const d = target - (await dial(page, a));
    if (Math.abs(d) < 0.5) return;
    const fine = Math.abs(d) < 5;
    const n = fine ? Math.round(Math.abs(d)) : Math.floor(Math.abs(d) / 5);
    // the same keydown the wheel gets from a keyboard, n at a time (one press per frame would take minutes)
    await el.evaluate((w, o) => {
      for (let k = 0; k < o.n; k++) w.dispatchEvent(new KeyboardEvent('keydown', { key: o.key, shiftKey: o.fine, bubbles: true }));
    }, { n: Math.min(n, 40), key: d > 0 ? 'ArrowRight' : 'ArrowLeft', fine });
  }
  throw new Error(`couldn't wind ${a} to ${target}`);
}
const wind = async (page: Page, a: Ax, mm: number) => windTo(page, a, (await dial(page, a)) + Math.round(mm / PER[a]));
/** Come at a reading from below, so the screw's slack is taken up the same way every time. */
const toFromBelow = async (page: Page, a: Ax, mm: number) => { await windTo(page, a, Math.round((mm - 0.5) / PER[a])); await windTo(page, a, Math.round(mm / PER[a])); };

test('a keyway on a phone: every step’s controls on screen with the work', async ({ page, errors }, info) => {
  void errors;
  test.skip(info.project.name !== 'phone', 'the phone layout');
  test.setTimeout(240_000);
  await page.goto('./?demo=mill');
  await page.locator('nav button', { hasText: 'Mill' }).click();
  const guide = page.getByRole('region', { name: 'First keyway' });
  const view = page.getByRole('img', { name: 'The work from above and end on' });
  const target = (id: string) => page.locator(`[data-coach="${id}"]`).first();
  const touch = (a: Ax) => page.locator('.mill-wheels > div').filter({ has: page.getByRole('slider', { name: a }) }).getByRole('button', { name: 'Touch' });
  const zero = (a: Ax) => page.locator('.mill-wheels > div').filter({ has: page.getByRole('slider', { name: a }) }).getByRole('button', { name: 'Zero' });
  const spindle = page.getByRole('button', { name: /Start spindle|Stop spindle/ });
  const step = (t: string) => expect.poll(() => coachTitle(page), { timeout: 15_000 }).toBe(t);
  /** The guide, the work and the step's control, all at once. */
  const together = async (id: string, label: string) => {
    await page.waitForTimeout(400); // the guide brings its control into view
    await onScreen(page, guide, `${label}: the guide`);
    await onScreen(page, view, `${label}: the view`);
    await onScreen(page, target(id), `${label}: the control`);
  };

  // the demo shop has a mill, so the guide's first step ('set a machine up') is already done; use the slide anyway
  await onScreen(page, target('btn:mount-vslide'), 'setup: the button');
  await target('btn:mount-vslide').click();
  await step('Clamp the shaft, end out');
  await onScreen(page, target('sel:clamp-part'), 'clamp: the part list');
  await page.getByLabel('Part to clamp').selectOption({ label: 'Shaft Ø20 × 60 (for the keyway) · 60 long' });
  await page.getByRole('button', { name: /Clamp it in the vise/ }).click();
  await step('Put in the end mill');
  await together('sel:cutter', 'cutter');
  await page.getByLabel('Cutter').selectOption({ label: 'End mill 5 mm' });

  // the same moves as the machinist's keyway in tests/milling-game.test.ts, by the wheels' keys
  await step('Touch the near side');
  await together('btn:touch-y', 'side');
  await onScreen(page, spindle, 'side: the spindle');
  await spindle.click();
  await wind(page, 'Along', 17.5 + 11.115);
  await wind(page, 'Depth', -(15.714 + 3));
  await onScreen(page, touch('Across'), 'side: Touch, after winding');
  await touch('Across').click();
  await onScreen(page, zero('Across'), 'side: Zero');
  await zero('Across').click();

  await step('Wind across to the centre');
  await together('wheel:y', 'centre');
  await wind(page, 'Across', -1);
  await wind(page, 'Depth', 18);
  await toFromBelow(page, 'Across', 12.5);

  await step('Touch the top');
  await together('btn:touch-z', 'top');
  await touch('Depth').click(); await zero('Depth').click();

  await step('Touch the end');
  await together('btn:touch-x', 'end');
  await wind(page, 'Depth', 2);
  await wind(page, 'Along', -23);
  await wind(page, 'Depth', -4);
  await touch('Along').click(); await zero('Along').click();
  await wind(page, 'Depth', 6);

  await step('Wind to the start of the slot');
  await together('wheel:x', 'start');
  await onScreen(page, spindle, 'start: the spindle');
  for (const d of [0.5, 1, 1.5, 2, 2.5, 2.82]) {
    await toFromBelow(page, 'Along', 10);
    if (d === 0.5) { await step('Cut it in passes'); await together('wheel:z', 'cut'); await onScreen(page, spindle, 'cut: the spindle'); }
    await windTo(page, 'Depth', Math.round((-d + 0.5) / PER.Depth));
    await windTo(page, 'Depth', Math.round(-d / PER.Depth));
    await wind(page, 'Along', 20);
    await wind(page, 'Depth', 3);
  }
  // the guide moves on to measuring, but the wheels and the spindle stay until it's stopped: wind clear, then stop
  await step('Measure it in the vise');
  await wind(page, 'Depth', 6);
  await onScreen(page, spindle, 'after the cut: the spindle');
  await spindle.click();

  await step('Measure it in the vise');
  await together('sel:measure', 'measure');
  await page.getByLabel('What to measure').selectOption('under-slot');
  await page.getByLabel(/At \(mm from the end\)|From \(mm from the end\)/).first().fill('17');
  await onScreen(page, page.getByRole('button', { name: 'Take a reading' }), 'measure: the reading button');
  await page.getByRole('button', { name: 'Take a reading' }).click();

  await step('Try the customer’s key');
  await together('btn:try-key', 'key');
  await target('btn:try-key').click();

  await step('Take it out and deliver it');
  await together('btn:take-out', 'out');
  await target('btn:take-out').click();
  await expect(page.locator('.toast').last()).not.toContainText('isn’t');
});
