/** Each career inherits its own Southfield and its own market, from its seed. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { rollVariant } from '../src/game/variant';
import { SOUTHFIELD_9 } from '../src/content/equipment';

describe('the run variant', () => {
  it('replays from the seed, and a fixed seed alone is the classic machine', () => {
    expect(rollVariant('abc')).toEqual(rollVariant('abc'));
    const a = G.newGame('same', { varied: true }), b = G.newGame('same', { varied: true });
    expect(a.lathe.sim!.cond).toEqual(b.lathe.sim!.cond);
    expect(a.prices).toEqual(b.prices);
    const classic = G.newGame('fixed');
    expect(classic.lathe.sim!.cond.backlashX).toBe(SOUTHFIELD_9.components.crossNutBacklashMm);
    expect(classic.prices).toBeUndefined();
    expect(G.itemPrice(classic, 'fourjaw')).toBe(120);
  });

  it('varies the worst part, keeps every restoration worth doing, and prices stay sane', () => {
    const worst = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const v = rollVariant(`s${i}`);
      worst.add(v.worst);
      expect(v.worst).not.toBe(v.kindest);
      expect(v.cond.backlashX!).toBeGreaterThan(0.2);     // R1: a new nut still pays
      expect(v.cond.tailOff!).toBeGreaterThan(0.06);      // R4: still off centre
      expect(v.cond.bearing!).toBeGreaterThan(0.03);      // R5: still lifts more than a hundredth
      expect(v.cond.gib!).toBeLessThan(0.78);             // R2 still an improvement
      for (const [id, p] of Object.entries(v.prices)) { expect(p, id).toBeGreaterThan(0); expect(p, id).toBeLessThan(160); }
      expect(v.notes.length).toBe(2);
    }
    expect(worst.size).toBe(7);
  });

  it('a new career gets the previous owner’s word on the worst of it, and the market charges its own prices', () => {
    const g = G.newGame(undefined);
    expect(g.variant).toBeTruthy();
    expect(g.notes.some((n) => n.from === 'The previous owner' && n.text !== g.notes[0].text)).toBe(true);
    const price = G.itemPrice(g, 'mic-0-1'), cash = g.cash;
    expect(G.buyItem(g, 'mic-0-1')).toBeNull();
    expect(g.cash).toBeCloseTo(cash - price, 6);
  });
});
