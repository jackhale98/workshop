/**
 * Shop tooling made to a drawing: what you measure on the part you made sets what the tool does —
 * a stop's repeatability from its contact face, a mandrel's runout from how true it was turned to its centres.
 */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { STOCK_CATALOG } from '../src/game/state';
import { centreHole, toolZ } from '../src/sim/lathe';
import { TOOLING } from '../src/game/tooling';
import { makeRoundStock, mostSetup, poseOf } from '../src/sim/workpiece';

const GR = 0.0254;
type L_ = Parameters<typeof G.latheCmd>[1];

function shop(seed: string) {
  const g = G.newGame(seed); G.freeLathe(g); g.flags.tutStep = 'done';
  g.lathe.tailLocked = true; g.lathe.sim!.cond.tailLocks = true; g.lathe.sim!.cond.tailOff = 0.004; g.cash = 1000;
  return g;
}
/** A 120 mm blank from 5/8 bar, faced both ends and centre drilled both ends. Returns its part id. */
function blank(g: G.GameState): string {
  const L = (c: L_) => G.latheCmd(g, c);
  const sim = () => g.lathe.sim!;
  const idx = STOCK_CATALOG.findIndex((c) => Math.abs(c.dia - 15.875) < 0.01);
  expect(G.buyStock(g, idx)).toBeNull();
  expect(G.chuckStock(g, g.stock[g.stock.length - 1].id, 30)).toBeNull();
  L({ kind: 'spindle', rpm: 760, on: true });
  L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 20 }); L({ kind: 'face' });
  L({ kind: 'centreDrill', rFace: 1.8 });
  L({ kind: 'spindle', rpm: 760, on: false });
  L({ kind: 'pullOut', distance: 105, sigma: 1 });
  L({ kind: 'tool', toolId: 'parting' });
  L({ kind: 'spindle', rpm: 270, on: true });
  L({ kind: 'jogZ', delta: sim().wp!.zEnd - 121 - 2 - toolZ(sim()) });
  const before = g.parts.length;
  L({ kind: 'partOff', partId: `blank-${g.seed}` });
  expect(g.parts.length).toBe(before + 1);
  const id = g.parts[g.parts.length - 1].id;
  L({ kind: 'spindle', rpm: 270, on: false });
  G.unchuck(g);
  // the other end: turned round, faced to 120, centre drilled
  L({ kind: 'tool', toolId: 'hss-rh' });
  expect(G.chuckPart(g, id, true, 25)).toBeNull();
  L({ kind: 'spindle', rpm: 760, on: true });
  L({ kind: 'touchOff', axis: 'z' });
  let over = Math.round((sim().wp!.zEnd - 120) / GR);
  while (over > 0) { const d = Math.min(over, 30); L({ kind: 'dial', axis: 'top', grads: d }); L({ kind: 'face' }); over -= d; }
  L({ kind: 'centreDrill', rFace: 1.8 });
  L({ kind: 'spindle', rpm: 760, on: false });
  G.unchuck(g);
  const p = g.parts.find((x) => x.id === id)!;
  expect(centreHole(p.wp, 'start')).not.toBeNull();
  expect(centreHole(p.wp, 'end')).not.toBeNull();
  return id;
}

/** Turn from the right end down to zLeft at radius R: passes, spring passes, sneaking up. */
function turnTo(g: G.GameState, zLeft: number, R: number) {
  const L = (c: L_) => G.latheCmd(g, c);
  const sim = () => g.lathe.sim!;
  const wp = () => sim().wp!;
  const rAt = (z: number) => wp().outer.r[Math.floor(z / 0.05)];
  L({ kind: 'zero', axis: 'z' });
  L({ kind: 'jogZ', delta: wp().zEnd - 1 - toolZ(sim()) });
  L({ kind: 'touchOff', axis: 'x' });
  const pass = (grads: number) => {
    L({ kind: 'jogZ', delta: wp().zEnd + 3 - toolZ(sim()) });
    L({ kind: 'dial', axis: 'x', grads });
    L({ kind: 'feedZ', to: zLeft - sim().zZero });
    L({ kind: 'dial', axis: 'x', grads: -40 });
    L({ kind: 'jogZ', delta: wp().zEnd + 3 - toolZ(sim()) });
    L({ kind: 'dial', axis: 'x', grads: 40 });
  };
  const biggest = () => { let r = 0; for (let z = zLeft + 1.5; z < wp().zEnd - 1; z += 0.5) r = Math.max(r, rAt(z)); return r; };
  for (let k = 0; k < 40; k++) {
    const over = biggest() - (R - 0.005);
    if (over < 0.004) break;
    pass(Math.max(1, Math.min(25, Math.floor((over < 0.08 ? 0.7 : 1) * over / GR))));
    pass(0);
  }
}


/** Outside vs bore runout of a part (TIR, mm), from the settings that cut each. */
function odToBore(wp: ReturnType<typeof makeRoundStock>) {
  const a = poseOf(wp, mostSetup(wp, 'outer')!), b = poseOf(wp, mostSetup(wp, 'inner')!);
  return 2 * Math.hypot(a[0] - b[0], a[1] - b[1]);
}

describe('tooling made to a drawing', () => {
  it('a stop is as repeatable as its contact face: finely faced beats an offcut, a rough face doesn’t', () => {
    const fine = makeRoundStock({ id: 'cs', materialId: 'steel-1018', dia: 25.4, stickout: 30, gripLength: 0, chuckE: 0, setup: 1 });
    fine.endFace = { ra: 0.6, pass: 3, label: 'faced' };
    const rough = makeRoundStock({ id: 'cs2', materialId: 'steel-1018', dia: 25.4, stickout: 30, gripLength: 0, chuckE: 0, setup: 1 });
    rough.endFace = { ra: 4, pass: 3, label: 'faced' };
    const a = TOOLING['carriage-stop'].judge(fine), b = TOOLING['carriage-stop'].judge(rough);
    expect(a.ok && b.ok).toBe(true);
    expect(a.q.repeat!).toBeLessThan(TOOLING['carriage-stop'].quick!.q.repeat!);
    expect(b.q.repeat!).toBeGreaterThan(TOOLING['carriage-stop'].quick!.q.repeat!);
    // fitted, it sets the machine's number
    const g = shop('tool1');
    g.parts.push({ id: 'cs', label: 'stop block', materialId: 'steel-1018', wp: fine, madeDay: 1, tapped: false });
    expect(G.fitTooling(g, 'carriage-stop', 'cs')).toBeNull();
    expect(g.lathe.sim!.cond.stopRepeat).toBeCloseTo(a.q.repeat!, 9);
    expect(g.tooling['carriage-stop'].how).toBe('drawing');
  });

  it('a mandrel turned between centres runs true; bored work on it comes out true to its bore', () => {
    const g = shop('tool2');
    g.lathe.sim!.cond.tailOff = 0.012;                      // set over a hair on purpose: a slight taper, as a mandrel wants
    const id = blank(g);                                    // 120 long, centre drilled both ends
    expect(G.mountChuck(g, 'centres')).toBeNull();
    G.latheCmd(g, { kind: 'centre', action: 'fit' });
    expect(G.chuckPart(g, id, false, 0)).toBeNull();
    G.latheCmd(g, { kind: 'centre', action: 'in' });
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    turnTo(g, g.lathe.sim!.dog!.z + 2, 15.87 / 2);
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: false });
    G.latheCmd(g, { kind: 'centre', action: 'out' });
    G.unchuck(g);
    const v = G.judgeTooling(g, 'mandrel', id)!;
    console.log('mandrel:', v.ok, v.q, v.notes.join(' '));
    expect(v.ok).toBe(true);
    expect(v.q.tir!).toBeLessThan(0.01);
    expect(G.fitTooling(g, 'mandrel', id)).toBeNull();

    // a ring bored in a three-jaw (its bore cut about an axis 0.03 off the bar's), to a size inside the mandrel's range
    const q = g.tooling.mandrel.q;
    const ring = makeRoundStock({ id: 'ring', materialId: 'steel-1018', dia: 50, stickout: 14, gripLength: 0, chuckE: 0, setup: 7 });
    ring.poses = { 7: [0.03, 0] };
    for (let i = 0; i < ring.n; i++) { ring.inner.r[i] = (q.dia! + q.diaMax!) / 4; ring.inner.setup[i] = 7; ring.outer.setup[i] = 1; }
    g.parts.push({ id: 'ring', label: 'bored ring', materialId: 'steel-1018', wp: ring, madeDay: 1, tapped: false });
    expect(G.chuckPart(g, 'ring', false, 0)).toBeNull();
    expect(g.lathe.sim!.onMandrel).toBeTruthy();
    G.latheCmd(g, { kind: 'centre', action: 'in' });
    G.latheCmd(g, { kind: 'spindle', rpm: 270, on: true });
    turnTo(g, 1, 24);
    G.latheCmd(g, { kind: 'spindle', rpm: 270, on: false });
    G.latheCmd(g, { kind: 'centre', action: 'out' });
    G.unchuck(g);
    const done = g.parts.find((p) => p.id === 'ring')!.wp;
    const r = odToBore(done);
    console.log('ring outside to bore:', r.toFixed(4));
    expect(r).toBeLessThan(0.01);                           // pressed on tight: just the mandrel's own runout
    expect(centreHole(done, 'start')).toBeNull();           // it never needed centre holes of its own
  });
});
