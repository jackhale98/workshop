/**
 * The finale: a dividing plate off the leadscrew dial, a gear blank turned on the lathe, a fly cutter ground
 * to the template, 127 teeth (the first few by hand), and the gear on the banjo — metric threads.
 */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { STOCK_CATALOG } from '../src/game/state';
import { gearSize, GEAR_FACE } from '../src/game/gear';
import { toolZ } from '../src/sim/lathe';

const GR = 0.0254;
type L_ = Parameters<typeof G.latheCmd>[1];

function shop(seed: string) {
  const g = G.newGame(seed); G.freeLathe(g); g.flags.tutStep = 'done';
  g.lathe.tailLocked = true; g.lathe.sim!.cond.tailLocks = true; g.cash = 2000;
  g.lathe.nutInstalled = true; g.lathe.sim!.x.b = 0.03;
  return g;
}
const buy = (g: G.GameState, pred: (c: (typeof STOCK_CATALOG)[number]) => boolean) => {
  expect(G.buyStock(g, STOCK_CATALOG.findIndex(pred))).toBeNull();
  return g.stock[g.stock.length - 1].id;
};

/** Drill `k` holes by hand, reading the dial to the tenth: `step(i)` = the reading wanted for hole i. */
function handHoles(g: G.GameState, k: number, reading: (i: number) => number) {
  let at = 0;
  for (let i = 0; i < k; i++) {
    const want = reading(i);
    G.leadscrewMoves(g, [want - at]); at = want;
    expect(G.drillPlateHole(g, 0)).toBeNull();
  }
}

describe('the conversion gear', () => {
  it('a plate: carry the fraction and it closes; round every step to 4 and the last space is short', () => {
    const good = shop('plate1');
    G.startGearProject(good, '127');
    buy(good, (c) => c.materialId === 'al-6061' && c.dia === 150);
    G.latheCmd(good, { kind: 'gears', tpi: 40 });
    expect(G.beginPlate(good)).toBeNull();
    handHoles(good, 6, (i) => Math.round(i * (500 / 127) * 10) / 10);
    G.carryOnRing(good, 0);
    const a = G.ringCheck(good.gear!.plate!.rings[0]);
    console.log('carried:', a.text);
    expect(a.ok).toBe(true);

    const bad = shop('plate2');
    G.startGearProject(bad, '127');
    buy(bad, (c) => c.materialId === 'al-6061' && c.dia === 150);
    G.latheCmd(bad, { kind: 'gears', tpi: 40 });
    expect(G.beginPlate(bad)).toBeNull();
    handHoles(bad, 6, (i) => i * 4);
    G.carryOnRing(bad, 0);
    const b = G.ringCheck(bad.gear!.plate!.rings[0]);
    console.log('rounded:', b.text);
    expect(b.ok).toBe(false);
    expect(b.closing).toBeLessThan(0);
  });

  it('blank on the lathe, cutter to the template, 127 teeth, and the gear on the banjo', () => {
    const g = shop('gear1');
    const L = (c: L_) => G.latheCmd(g, c);
    const sim = () => g.lathe.sim!;
    const want = gearSize(127);
    // the blank: Ø170 disc, 14 out; face, drill ½, bore ⅝, turn the outside, part off, face the back to 12.7
    const disc = buy(g, (c) => c.dia === 170);
    expect(G.chuckStock(g, disc, 20)).toBeNull();
    L({ kind: 'spindle', rpm: 95, on: true });
    L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 10 }); L({ kind: 'face' });
    L({ kind: 'zero', axis: 'z' });
    L({ kind: 'spindle', rpm: 270, on: true });
    L({ kind: 'drill', dia: 12.7, depth: 19, label: '1/2 in' });
    L({ kind: 'tool', toolId: 'hss-boring' });
    L({ kind: 'touchOff', axis: 'x' });
    const rAt = (z: number) => sim().wp!.inner.r[Math.floor(z / 0.05)];
    for (let k = 0; k < 30; k++) {
      const under = 15.89 - 2 * rAt(sim().wp!.zEnd - 5);
      if (under < 0.006) break;
      L({ kind: 'jogZ', delta: sim().wp!.zEnd + 2 - toolZ(sim()) });
      L({ kind: 'dial', axis: 'x', grads: -Math.max(1, Math.min(15, Math.floor((k > 0 && under < 0.1 ? 0.7 : 1) * under / 2 / GR))) });
      L({ kind: 'feedZ', to: -18.5 });
      L({ kind: 'jogZ', delta: sim().wp!.zEnd + 2 - toolZ(sim()) });
    }
    // outside
    L({ kind: 'tool', toolId: 'hss-rh' });
    L({ kind: 'spindle', rpm: 55, on: true });
    L({ kind: 'jogZ', delta: sim().wp!.zEnd - 1 - toolZ(sim()) });
    L({ kind: 'touchOff', axis: 'x' });
    const oAt = (z: number) => sim().wp!.outer.r[Math.floor(z / 0.05)];
    for (let k = 0; k < 40; k++) {
      const over = 2 * oAt(sim().wp!.zEnd - 6) - (want.od - 0.01);
      if (over < 0.008) break;
      L({ kind: 'jogZ', delta: sim().wp!.zEnd + 2 - toolZ(sim()) });
      L({ kind: 'dial', axis: 'x', grads: Math.max(1, Math.min(30, Math.floor((over < 0.12 ? 0.7 : 1) * over / 2 / GR))) });
      L({ kind: 'feedZ', to: -17.5 });
      L({ kind: 'dial', axis: 'x', grads: -40 }); L({ kind: 'jogZ', delta: sim().wp!.zEnd + 2 - toolZ(sim()) }); L({ kind: 'dial', axis: 'x', grads: 40 });
    }
    // part off 13.0 from the end
    L({ kind: 'tool', toolId: 'parting' });
    L({ kind: 'spindle', rpm: 55, on: true });
    L({ kind: 'jogZ', delta: sim().wp!.zEnd - 13 - 2 - toolZ(sim()) });
    L({ kind: 'partOff', partId: 'blank127' });
    L({ kind: 'spindle', rpm: 55, on: false });
    G.unchuck(g);
    L({ kind: 'tool', toolId: 'hss-rh' });
    expect(G.chuckPart(g, 'blank127', true, 4)).toBeNull();
    L({ kind: 'spindle', rpm: 95, on: true });
    L({ kind: 'touchOff', axis: 'z' });
    let over = Math.round((sim().wp!.zEnd - GEAR_FACE) / GR);
    while (over > 0) { const d = Math.min(over, 30); L({ kind: 'dial', axis: 'top', grads: d }); L({ kind: 'face' }); over -= d; }
    L({ kind: 'spindle', rpm: 95, on: false });
    G.unchuck(g);
    const blank = g.parts.find((p) => p.id === 'blank127')!;
    const chk = G.blankCheck(blank.wp, 127);
    console.log('blank:', chk.od.toFixed(3), chk.bore.toFixed(3), chk.width.toFixed(3), 'runout', chk.runout.toFixed(3), chk.notes.join(' '));
    expect(chk.ok).toBe(true);

    // the plate
    G.startGearProject(g, '127');
    buy(g, (c) => c.materialId === 'al-6061' && c.dia === 150);
    L({ kind: 'gears', tpi: 40 });
    expect(G.beginPlate(g)).toBeNull();
    handHoles(g, 5, (i) => Math.round(i * (500 / 127) * 10) / 10);
    G.carryOnRing(g, 0);
    expect(G.ringCheck(g.gear!.plate!.rings[0]).ok).toBe(true);
    L({ kind: 'gears', tpi: null });

    // the fly cutter: rough, then touch up against the template until there's no light
    expect(G.roughGrindCutter(g)).toBeNull();
    for (let k = 0; k < 30 && !g.gear!.cutter!.ready; k++) {
      const c = g.gear!.cutter!;
      const worst = (['left', 'right', 'tip'] as const).map((w) => [w, c[w]] as const).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
      G.touchUpCutter(g, worst[0], worst[1] * 0.7);
    }
    expect(g.gear!.cutter!.ready).toBe(true);

    // the teeth
    expect(G.buyItem(g, 'vslide')).toBeNull();
    expect(G.setUpGearCut(g, 'blank127', 0)).toBeNull();
    let marked: string | null = null;
    for (let k = 0; k < 200 && !marked; k++) marked = G.gearCross(g, 0.5);
    expect(marked).toMatch(/marks/);
    const zero = g.gear!.cutting!.dial;
    G.gearCross(g, zero + Math.round(want.depth / GR) - g.gear!.cutting!.dial);   // whole depth: 0.108 in
    for (let t = 0; t < 4; t++) { G.gearTraverse(g, 1); G.gearIndex(g); }
    expect(G.finishGearCut(g)).toBeNull();
    const gm = g.gear!.gears[0];
    const mesh = G.meshGear(g, gm.id);
    console.log('mesh:', mesh, 'depth err', gm.depthErr.toFixed(3));
    expect(gm.verdict).toMatch(/sweet|tight-spot/);
    expect(G.installGear(g, gm.id)).toBeNull();
    expect(g.lathe.sim!.cond.metricTrain).toBe('127');
  }, 120_000);
});
