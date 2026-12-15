/**
 * Between centres: a part with a centre hole in each end goes on the catch plate with a dog, is held by the
 * tailstock centre, and turned end for end it stays on one axis. In a three-jaw it doesn't.
 */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { STOCK_CATALOG } from '../src/game/state';
import { centreHole, tailSupported, toolZ, workComplianceFor } from '../src/sim/lathe';
import { keyJob, tirOf } from '../src/game/jobs';
import { material } from '../src/content/materials';

const GR = 0.0254;
type L_ = Parameters<typeof G.latheCmd>[1];

function shop(seed: string) {
  const g = G.newGame(seed);
  G.freeLathe(g);
  g.flags.tutStep = 'done';
  g.lathe.tailLocked = true; g.lathe.sim!.cond.tailLocks = true;
  g.lathe.sim!.cond.tailOff = 0.004;             // lined up (R4)
  g.cash = 1000;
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

describe('between centres', () => {
  it('a part with both centre holes goes on; the dog takes the left end; long work is a pinned–pinned beam', () => {
    const g = shop('ctr1');
    const id = blank(g);
    // bar stock won't go between centres; a part with one hole won't either
    expect(G.mountChuck(g, 'centres')).toBeNull();
    g.stock.push({ id: 'x', materialId: 'steel-1018', shape: 'round', dia: 25.4, length: 100, label: 'x' });
    expect(G.chuckStock(g, 'x', 40)).toMatch(/centre/);
    expect(G.chuckPart(g, id, false, 0)).toBeNull();
    const sim = g.lathe.sim!;
    expect(sim.dog?.z).toBeGreaterThan(5);
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    expect(g.lathe.sim!.spindleOn).toBe(false);              // not without the tailstock centre
    G.latheCmd(g, { kind: 'centre', action: 'fit' }); G.latheCmd(g, { kind: 'centre', action: 'in' });
    expect(tailSupported(g.lathe.sim!)).toBe(true);
    const st = g.lathe.sim!, wp = st.wp!;
    const c = workComplianceFor(st, wp, material(wp.materialId));
    expect(c(1)).toBeLessThan(c(wp.zEnd / 2) / 5);            // stiff at the centres, softest mid-span
    expect(c(wp.zEnd - 1)).toBeLessThan(c(wp.zEnd / 2) / 5);
  });

  it('the magneto shaft: between centres the journals run true; in the three-jaw they don’t', () => {
    // between centres
    const g = shop('ctr2');
    const id = blank(g);
    expect(G.mountChuck(g, 'centres')).toBeNull();
    G.latheCmd(g, { kind: 'centre', action: 'fit' });
    const L = (c: L_) => G.latheCmd(g, c);
    for (const flip of [false, true]) {
      expect(G.chuckPart(g, id, flip, 0)).toBeNull();
      L({ kind: 'centre', action: 'in' });
      L({ kind: 'spindle', rpm: 450, on: true });
      const dogZ = g.lathe.sim!.dog!.z;
      const zEnd = g.lathe.sim!.wp!.zEnd;
      // first time: journal + body down to the dog; second: just the other journal
      if (!flip) turnTo(g, dogZ + 4, 7.5);
      turnTo(g, zEnd - 18, 5.0);
      L({ kind: 'spindle', rpm: 450, on: false });
      L({ kind: 'centre', action: 'out' });
      G.unchuck(g);
    }
    const part = g.parts.find((p) => p.id === id)!;
    const job = keyJob('shaft', g.day); g.jobs.push(job); G.acceptJob(g, job.id);
    expect(G.deliverJob(g, job.id, [part.id])).toBeNull();
    const rep = job.result!.reports[0];
    console.log('between centres:', rep.checks.map((k) => `${k.label}: ${k.actual}${k.ok ? '' : ' ✕'}`).join(' | '));
    expect(rep.checks.find((k) => /on journal/.test(k.label))!.ok).toBe(true);

    // the same in the three-jaw: journal A end out, then turned round gripping the body
    const h = shop('ctr3');
    const id2 = blank(h);
    const L2 = (c: L_) => G.latheCmd(h, c);
    expect(G.chuckPart(h, id2, false, 40)).toBeNull();
    L2({ kind: 'spindle', rpm: 450, on: true });
    turnTo(h, 45, 7.5); turnTo(h, h.lathe.sim!.wp!.zEnd - 18, 5.0);
    L2({ kind: 'spindle', rpm: 450, on: false });
    G.unchuck(h);
    expect(G.chuckPart(h, id2, true, 40)).toBeNull();
    L2({ kind: 'spindle', rpm: 450, on: true });
    turnTo(h, h.lathe.sim!.wp!.zEnd - 18, 5.0);
    L2({ kind: 'spindle', rpm: 450, on: false });
    G.unchuck(h);
    const p2 = h.parts.find((p) => p.id === id2)!;
    const t = tirOf(p2.wp, 2, 16, 104, 118);
    console.log('three-jaw journal runout:', t.toFixed(3));
    expect(t).toBeGreaterThan(0.02);
  });
});
