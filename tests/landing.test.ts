/**
 * The landing page's worn lathe is the game's: its figures are worked out here, by the game, and kept in
 * src/landing/steps.json. `npx vitest run tests/landing.test.ts -u` writes them again.
 */
import { expect, it } from 'vitest';
import * as G from '../src/game/state';
import { adjustGib } from '../src/game/gib';
import { haveMade, takePlan } from '../src/game/design';
import { holdsNow } from '../src/game/accuracy';

it('the landing page’s lathe holds what the game’s would, step by step', async () => {
  const g = G.newGame('landing'); G.freeLathe(g); g.cash = 2000;
  const s = () => g.lathe.sim!;
  const own = (id: 'big-dial' | 'test-bar') => { Object.assign(g.tooling[id], { made: true, how: 'drawing', q: { k: 0.3 } }); G.applyTooling(g, id); };
  const steps: [string, () => void][] = [
    ['found', () => {}],
    ['nut', () => { g.lathe.nutInstalled = true; s().cond.backlashX = 0.05; s().x = { ...s().x, b: 0.05, p: s().x.s }; }],
    ['mic', () => { g.instruments.push('mic-0-1'); }],
    ['gib', () => { adjustGib(g); }],
    ['tail', () => { s().cond.tailLocks = true; g.lathe.tailLocked = true; s().cond.tailOff = 0.01; g.lathe.tailAligned = true; }],
    ['bearings', () => { s().cond.bearing = 0.012; g.lathe.bearingsAdjusted = true; }],
    ['dial', () => own('big-dial')],
    ['bar', () => own('test-bar')],
    ['block', () => { const d = takePlan(g, 'post'); if (typeof d === 'string') throw new Error(d); haveMade(g, d); }],
  ];
  const now = steps.map(([id, does]) => {
    does();
    const h = holdsNow(g).od, sum = h.terms.filter((t) => !t.eye).reduce((a, t) => a + t.mm, 0), eye = h.terms.find((t) => t.eye)!;
    const way = (eye.mm >= sum ? [eye] : h.terms.filter((t) => !t.eye)).sort((a, b) => b.mm - a.mm).slice(0, 3).map((t) => ({ label: t.label, mm: +t.mm.toFixed(4) }));
    return { id, half: +(h.mm / 2).toFixed(4), way };
  });
  await expect(`${JSON.stringify(now, null, 1)}\n`).toMatchFileSnapshot('../src/landing/steps.json');
  // and every one of them helps, or it wouldn't be worth a visitor's click
  for (let i = 1; i < now.length; i++) expect(now[i].half).toBeLessThan(now[i - 1].half);
});
