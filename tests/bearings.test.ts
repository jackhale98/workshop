/** R5: the headstock bearings — loose as found (a softer spindle, rougher finish), the lift test, taking them up, the run-in. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { BEARING_GOOD, bearingRa, spindleStiff } from '../src/sim/lathe';
import { migrate, envelope } from '../src/persistence/save';

function shop(seed: string) {
  const g = G.newGame(seed); G.freeLathe(g); g.flags.tutStep = 'done'; g.cash = 500;
  return g;
}

describe('R5 · spindle bearings', () => {
  it('as found they’re loose: the spindle is softer and the finish rougher; the lift test reads it', () => {
    const g = shop('brg1');
    const sim = g.lathe.sim!;
    expect(sim.cond.bearing).toBeCloseTo(0.05);
    expect(spindleStiff(sim)).toBeLessThan(sim.cond.spindleK * 0.5);
    expect(bearingRa(sim)).toBeGreaterThan(1.1);
    expect(G.liftTest(g)).toMatch(/indicator/);               // nothing to read it with yet
    expect(G.buyItem(g, 'dial-ind')).toBeNull();
    const m = G.liftTest(g);
    const lift = Number(/([\d.]+) mm/.exec(m)![1]);
    expect(lift).toBeGreaterThan(0.03); expect(lift).toBeLessThan(0.07);
  });

  it('take up the caps by the lift less a hundredth, run it in: done; overdo it and it runs hot', () => {
    const g = shop('brg2');
    G.buyItem(g, 'dial-ind');
    const lift = Number(/([\d.]+) mm/.exec(G.liftTest(g))![1]);
    expect(G.adjustBearings(g, lift - 0.012)).toBeNull();
    const run = G.bearingRunIn(g);
    expect(run.ok).toBe(true);
    expect(g.lathe.bearingsAdjusted).toBe(true);
    expect(spindleStiff(g.lathe.sim!)).toBeGreaterThan(g.lathe.sim!.cond.spindleK * 0.8);

    const h = shop('brg3');
    expect(G.adjustBearings(h, 0.049)).toBeNull();
    const hot = G.bearingRunIn(h);
    expect(hot.ok).toBe(false);
    expect(hot.text).toMatch(/hot/);
    expect(h.lathe.bearingsAdjusted).toBeFalsy();
    // ease them off a little: fine again
    expect(G.adjustBearings(h, -0.01)).toBeNull();
    expect(G.bearingRunIn(h).ok).toBe(true);
    expect(h.lathe.sim!.cond.bearing!).toBeGreaterThan(0.004);
    void BEARING_GOOD;
  });

  it('v7 saves gain loose bearings', () => {
    const g: any = shop('brg4');
    delete g.lathe.sim.cond.bearing; delete g.lathe.bearingsAdjusted;
    const env = migrate({ ...envelope(g), saveVersion: 7 });
    expect(env.game.lathe.sim!.cond.bearing).toBeCloseTo(0.05);
    expect(env.game.lathe.bearingsAdjusted).toBe(false);
  });
});
