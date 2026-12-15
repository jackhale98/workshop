/**
 * R4 and the long axle: a test cut with the centre in shows the taper, the set-over screws take it out,
 * and a 150 mm Ø12 axle turned between the chuck and the centre passes end to end.
 */
import { expect, it } from 'vitest';
import * as G from '../src/game/state';
import { STOCK_CATALOG } from '../src/game/state';
import { tailSupported, toolZ } from '../src/sim/lathe';
import { keyJob } from '../src/game/jobs';

const GR = 0.0254;   // mm of radius per cross-slide division

it('R4 by test cut, then the 150 mm axle passes end to end', () => {
  const g = G.newGame('axle');
  G.freeLathe(g);
  g.flags.tutStep = 'done';
  g.lathe.tailLocked = true; g.lathe.sim!.cond.tailLocks = true;
  g.cash = 1000;
  const L = (c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
  const sim = () => g.lathe.sim!;
  const rAt = (z: number) => sim().wp!.outer.r[Math.floor(z / 0.05)];
  const idx = STOCK_CATALOG.findIndex((c) => Math.abs(c.dia - 15.875) < 0.01);
  expect(G.buyStock(g, idx)).toBeNull();
  const bar = g.stock[g.stock.length - 1];
  expect(G.chuckStock(g, bar.id, 30)).toBeNull();

  // face, centre drill, pull out to ~175, centre in
  L({ kind: 'spindle', rpm: 760, on: true });
  L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 20 }); L({ kind: 'face' });
  L({ kind: 'centreDrill', rFace: 1.8 });
  L({ kind: 'spindle', rpm: 760, on: false });
  L({ kind: 'pullOut', distance: 145, sigma: 1 });
  L({ kind: 'centre', action: 'fit' }); L({ kind: 'centre', action: 'in' });
  expect(tailSupported(sim())).toBe(true);
  L({ kind: 'spindle', rpm: 450, on: true });
  L({ kind: 'zero', axis: 'z' });                          // Z zero: as it stands (the end is ~ zEnd)
  const zEnd = () => sim().wp!.zEnd;
  const to = (z: number) => z - sim().zZero;               // readout for a machine z

  /** One pass the whole length at the current dial: in from the end to 12 mm from the jaws. */
  const pass = (grads: number) => {
    L({ kind: 'jogZ', delta: zEnd() + 4 - toolZ(sim()) });
    L({ kind: 'dial', axis: 'x', grads });
    L({ kind: 'feedZ', to: to(12) });
    L({ kind: 'dial', axis: 'x', grads: -40 });              // wind out, back for the next pass (same side of the backlash)
    L({ kind: 'jogZ', delta: zEnd() + 4 - toolZ(sim()) });
    L({ kind: 'dial', axis: 'x', grads: 40 });
  };
  // touch off at the end
  L({ kind: 'jogZ', delta: zEnd() - 2 - toolZ(sim()) });
  L({ kind: 'touchOff', axis: 'x' });
  L({ kind: 'jogZ', delta: 6 });
  pass(20);
  // the test cut: measure a collar near the chuck and one near the centre (the mic stands in for rAt)
  const sNear = 20, sFar = zEnd() - 8;
  const tapers: number[] = [];
  for (let k = 0; k < 3; k++) {
    const dNear = 2 * rAt(sNear), dFar = 2 * rAt(sFar);
    tapers.push(dNear - dFar);
    if (Math.abs(dNear - dFar) < 0.02) break;
    // end smaller → the tailstock is set towards you: move it away by half the difference, scaled to the centre
    const move = -((dNear - dFar) / 2) * (zEnd() / (sFar - sNear));
    L({ kind: 'centre', action: 'out' });
    expect(G.setOverTailstock(g, move)).toBeNull();
    L({ kind: 'centre', action: 'in' });
    L({ kind: 'spindle', rpm: 450, on: true });
    pass(4);
  }
  console.log('taper after each test cut (mm on Ø):', tapers.map((t) => t.toFixed(3)).join(' → '), '· aligned', g.lathe.tailAligned);
  expect(tapers[0]).toBeGreaterThan(0.1);
  expect(g.lathe.tailAligned).toBe(true);

  // now down to Ø12: sneak up, measuring at both ends
  const biggest = () => { let d = 0; for (let z = zEnd() - 148; z < zEnd() - 2; z += 1) d = Math.max(d, 2 * rAt(z)); return d; };
  for (let k = 0; k < 20; k++) {
    pass(0);                                                  // a spring pass: what the last cut left behind
    const over = biggest() - 11.99;
    if (over < 0.006) break;
    pass(Math.max(1, Math.min(30, Math.floor((over < 0.12 ? 0.7 : 1) * over / 2 / GR))));
  }
  // centre out, part off 150 from the end
  L({ kind: 'centre', action: 'out' });
  L({ kind: 'tool', toolId: 'parting' });
  L({ kind: 'spindle', rpm: 270, on: true });
  L({ kind: 'jogZ', delta: zEnd() - 152 - toolZ(sim()) });
  L({ kind: 'partOff', partId: 'axle-1' });
  const part = g.parts[g.parts.length - 1];
  expect(part).toBeTruthy();
  const job = keyJob('axle', g.day); g.jobs.push(job);
  G.acceptJob(g, job.id);
  expect(G.deliverJob(g, job.id, [part.id])).toBeNull();
  const rep = job.result!.reports[0];
  console.log(rep.checks.map((c) => `${c.label}: ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
  expect(rep.ok).toBe(true);
});
