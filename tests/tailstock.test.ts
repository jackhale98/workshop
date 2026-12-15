/**
 * The tailstock centre: centre drilling, the centre holding the end of long work (stiffer: a propped
 * cantilever), taper from a tailstock that's off the spindle axis, and the things you can't do with it in.
 */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { centreHole, tailSupported, toolX, toolZ, workCompliance, workComplianceFor } from '../src/sim/lathe';
import { fitCentre, fitDrill, step, type ManualInput } from '../src/sim/manual';
import { material } from '../src/content/materials';
import { DRILLS } from '../src/content/equipment';

const DT = 1 / 120;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });

/** A freed lathe with the clamp stud in (R3) and a long bar out of the chuck. */
function longBar(stickout: number, tailOff?: number, seed = 'tail', dia = 25.4) {
  const g = G.newGame(seed);
  G.freeLathe(g);
  g.flags.tutStep = 'done';
  g.lathe.tailLocked = true; g.lathe.sim!.cond.tailLocks = true;
  if (tailOff != null) g.lathe.sim!.cond.tailOff = tailOff;
  g.stock.push({ id: 'stk-long', materialId: 'steel-1018', shape: 'round', dia, length: 250, label: `Mild steel bar Ø${dia} × 250 mm` });
  expect(G.chuckStock(g, 'stk-long', stickout)).toBeNull();
  return g;
}
const L = (g: G.GameState, c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
const rAt = (g: G.GameState, z: number) => g.lathe.sim!.wp!.outer.r[Math.floor(z / 0.05)];

/** Take the whole length down by `grads` divisions from a touch at the end, centre in. */
function skimLength(g: G.GameState, grads: number) {
  const sim = () => g.lathe.sim!;
  L(g, { kind: 'jogZ', delta: -(toolZ(sim()) - (sim().wp!.zEnd - 2)) });
  L(g, { kind: 'touchOff', axis: 'x' });
  L(g, { kind: 'jogZ', delta: 6 });
  L(g, { kind: 'dial', axis: 'x', grads });
  L(g, { kind: 'feedZ', to: 12 - sim().zZero });
  L(g, { kind: 'dial', axis: 'x', grads: -60 });
}

describe('the tailstock centre', () => {
  it('a centre drill leaves a countersink the centre can sit in; a plain drilled hole does not', () => {
    const g = longBar(40);
    L(g, { kind: 'spindle', rpm: 760, on: true });
    expect(centreHole(g.lathe.sim!.wp!)).toBeNull();
    L(g, { kind: 'centreDrill', rFace: 1.8 });
    const h = centreHole(g.lathe.sim!.wp!);
    expect(h).not.toBeNull();
    expect(h!.rFace).toBeCloseTo(1.8, 1);
    // by hand on the quill, the real-time way
    const g2 = longBar(40, undefined, 'tail2');
    const st = g2.lathe.sim!;
    const cd = DRILLS.find((d) => d.centre)!;
    fitDrill(st, cd.dia, cd.label, 0, cd.centre);
    st.spindleOn = true; st.rpm = 760;
    for (let i = 0; i < 4000 && st.tail.tip > st.wp!.zEnd - 4.3; i++) step(st, { ...idle(), dQuill: 0.005 }, DT);
    const h2 = centreHole(st.wp!);
    expect(h2).not.toBeNull();
    expect(h2!.rFace).toBeGreaterThan(1.2);
    const g3 = longBar(40, undefined, 'tail3');
    L(g3, { kind: 'spindle', rpm: 760, on: true });
    L(g3, { kind: 'drill', dia: 6, depth: 10, label: '6 mm' });
    expect(centreHole(g3.lathe.sim!.wp!)).toBeNull();
  });

  it('long work won’t run unsupported; the centre needs a hole and a tailstock that locks', () => {
    const g = longBar(170, undefined, 'tail', 12.7);       // 13 diameters out
    L(g, { kind: 'spindle', rpm: 270, on: true });
    expect(g.lathe.sim!.spindleOn).toBe(false);
    // centre drill it with a short stickout first, then pull it out: the hole goes with the end
    const g2 = longBar(40, undefined, 'tail4', 12.7);
    L(g2, { kind: 'spindle', rpm: 760, on: true });
    L(g2, { kind: 'centreDrill', rFace: 1.8 });
    L(g2, { kind: 'spindle', rpm: 760, on: false });
    L(g2, { kind: 'pullOut', distance: 140, sigma: 1 });
    expect(centreHole(g2.lathe.sim!.wp!)).not.toBeNull();
    L(g2, { kind: 'spindle', rpm: 270, on: true });
    expect(g2.lathe.sim!.spindleOn).toBe(false);
    L(g2, { kind: 'centre', action: 'fit' });
    g2.lathe.sim!.cond.tailLocks = false;
    L(g2, { kind: 'centre', action: 'in' });
    expect(tailSupported(g2.lathe.sim!)).toBe(false);
    g2.lathe.sim!.cond.tailLocks = true;
    L(g2, { kind: 'centre', action: 'in' });
    expect(tailSupported(g2.lathe.sim!)).toBe(true);
    L(g2, { kind: 'spindle', rpm: 270, on: true });
    expect(g2.lathe.sim!.spindleOn).toBe(true);
    // with the quill, the real-time way: wound up, the point stops in the hole and holds the work
    L(g2, { kind: 'centre', action: 'out' });
    const st = g2.lathe.sim!;
    expect(tailSupported(st)).toBe(false);
    for (let i = 0; i < 600 && !tailSupported(st); i++) step(st, { ...idle(), dQuill: 0.05 }, DT);
    expect(tailSupported(st)).toBe(true);
    expect(st.tail.tip).toBeLessThan(st.wp!.zEnd);
  });

  it('the centre makes long work much stiffer at the end (a propped cantilever, not a diving board)', () => {
    const g = longBar(40, 0, 'tail5');
    L(g, { kind: 'spindle', rpm: 760, on: true });
    L(g, { kind: 'centreDrill', rFace: 1.8 });
    L(g, { kind: 'spindle', rpm: 760, on: false });
    L(g, { kind: 'pullOut', distance: 120, sigma: 1 });
    L(g, { kind: 'centre', action: 'fit' }); L(g, { kind: 'centre', action: 'in' });
    const st = g.lathe.sim!, wp = st.wp!, m = material(wp.materialId);
    const free = workCompliance(wp, m), held = workComplianceFor(st, wp, m);
    expect(held(wp.zEnd - 1)).toBeLessThan(free(wp.zEnd - 1) / 50);
    expect(held(wp.zEnd * 0.6)).toBeLessThan(free(wp.zEnd * 0.6) / 4);
    expect(held(wp.zEnd * 0.6)).toBeGreaterThan(0);
  });

  it('a tailstock set over 0.11 mm turns a taper: the end comes out ≈ 2 × 0.11 smaller over the length', () => {
    const taperOf = (off: number, seed: string) => {
      const g = longBar(40, off, seed);
      L(g, { kind: 'spindle', rpm: 760, on: true });
      L(g, { kind: 'centreDrill', rFace: 1.8 });
      L(g, { kind: 'spindle', rpm: 760, on: false });
      L(g, { kind: 'pullOut', distance: 110, sigma: 1 });
      L(g, { kind: 'centre', action: 'fit' }); L(g, { kind: 'centre', action: 'in' });
      L(g, { kind: 'spindle', rpm: 450, on: true });
      L(g, { kind: 'touchOff', axis: 'z' }); L(g, { kind: 'zero', axis: 'z' }); L(g, { kind: 'jogZ', delta: 3 });
      skimLength(g, 10);
      skimLength(g, 4);                                   // a light finishing skim: little deflection
      const wp = g.lathe.sim!.wp!;
      return { dEnd: 2 * rAt(g, wp.zEnd - 6), dChuck: 2 * rAt(g, 20), L: wp.zEnd };
    };
    const a = taperOf(0.11, 'tail6'), b = taperOf(0, 'tail7');
    const expected = 2 * 0.11 * ((a.L - 6) - 20) / a.L;
    expect(a.dChuck - a.dEnd).toBeGreaterThan(expected - 0.03);
    expect(a.dChuck - a.dEnd).toBeLessThan(expected + 0.03);
    expect(Math.abs(b.dChuck - b.dEnd)).toBeLessThan(0.03);
  });

  it('with the centre in you can’t face the end, part off, or run the tool into the point', () => {
    const g = longBar(40, 0, 'tail8');
    L(g, { kind: 'spindle', rpm: 760, on: true });
    L(g, { kind: 'centreDrill', rFace: 1.8 });
    L(g, { kind: 'centre', action: 'fit' }); L(g, { kind: 'centre', action: 'in' });
    const before = g.lathe.sim!.wp!.zEnd;
    L(g, { kind: 'face' });
    expect(g.lathe.sim!.wp!.zEnd).toBe(before);
    L(g, { kind: 'tool', toolId: 'parting' });
    L(g, { kind: 'jogZ', delta: -(toolZ(g.lathe.sim!) - 20) });
    const r = L(g, { kind: 'partOff', partId: 'x' });
    void r;
    expect(g.lathe.sim!.wp!.zEnd).toBe(before);
    // real time: the tool wound in towards the axis just past the end runs into the point
    const st = g.lathe.sim!;
    st.toolId = 'hss-rh';
    for (let i = 0; i < 200; i++) step(st, { ...idle(), dCarriage: (st.wp!.zEnd + 1 - toolZ(st)) / 50 }, DT);
    let hit = false;
    for (let i = 0; i < 2000 && !hit; i++) { const rep = step(st, { ...idle(), dCross: 0.5 }, DT); hit = rep.blocked && rep.events.some((e) => 'message' in e && /centre/.test(e.message)); }
    expect(hit).toBe(true);
    expect(toolX(st)).toBeGreaterThan(1);
  });
});
