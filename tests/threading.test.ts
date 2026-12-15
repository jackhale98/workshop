/**
 * Single-point threading on the Southfield (D-4): thread dial, half-nut, helix phase, cross-threading,
 * and the thread form left on the work.
 */
import { describe, expect, it } from 'vitest';
import { apply, initLathe, threadDial, toolX, toolZ, type LatheState } from '../src/sim/lathe';
import { step, type ManualInput } from '../src/sim/manual';
import { pitchDiameter, threadExtremes } from '../src/sim/workpiece';
import { tryNut } from '../src/sim/fit';
import { measure } from '../src/sim/measure';
import { INSTRUMENTS } from '../src/content/equipment';
import { makeRng } from '../src/core/rng';

const DT = 1 / 120;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });
const P13 = 25.4 / 13;

/** ½ in steel, the end turned to Ø12.55 over 30 mm, gears on 13 TPI, threading tool, top slide at 29½°. */
export function threadSetup(seed = 'thread'): LatheState {
  let st = initLathe(seed);
  const A = (c: Parameters<typeof apply>[1]) => { const r = apply(st, c); st = r.state; return r; };
  A({ kind: 'chuck', stickout: 45, stock: { id: 's', materialId: 'steel-1018', dia: 12.7, length: 150 } });
  A({ kind: 'spindle', rpm: 450, on: true });
  A({ kind: 'jogZ', delta: -6 }); A({ kind: 'touchOff', axis: 'x' }); A({ kind: 'jogZ', delta: 9 }); A({ kind: 'zero', axis: 'z' });
  A({ kind: 'dial', axis: 'x', grads: 3 }); A({ kind: 'feedZ', to: -33 }); A({ kind: 'jogZ', delta: 36 });
  A({ kind: 'gears', tpi: 13 });
  A({ kind: 'tool', toolId: 'hss-thread60' });
  A({ kind: 'compound', deg: 60.5 });
  A({ kind: 'spindle', rpm: 95, on: true });
  return st;
}

/** Wait for the chosen dial line (D mod 32) to come round and drop the half-nut in on it. */
function closeOn(st: LatheState, line: number) {
  for (let i = 0; i < 200000; i++) {
    const d = ((threadDial(st) % 32) + 32) % 32;
    const ahead = (((line - d) % 32) + 32) % 32;
    if (ahead > 0.1 && ahead < 0.6) break;
    step(st, idle(), DT);
  }
  st.thread.halfNut = 'closing';
  for (let i = 0; i < 20000 && (st.thread.halfNut as string) !== 'closed'; i++) step(st, idle(), DT);
}

/** One threading pass: infeed on the top slide, close on `line`, cut 22 mm, open, wind out, return, wind back in. */
function threadPass(st: LatheState, topDiv: number, line = 0) {
  for (let i = 0; i < 10; i++) step(st, { ...idle(), dTop: topDiv / 10 }, DT);
  closeOn(st, line);
  const zStop = st.wp!.zEnd - 22;
  for (let i = 0; i < 200000 && toolZ(st) > zStop; i++) step(st, idle(), DT);
  st.thread.halfNut = 'open';
  for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: -2.5 }, DT);           // out a full turn (backlash eats the first ~15 div)
  const back = st.wp!.zEnd + 3 - toolZ(st);
  for (let i = 0; i < 60; i++) step(st, { ...idle(), dCarriage: back / 60 }, DT);
  for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: 2.5 }, DT);            // back in to the same number
}

function setStartX(st: LatheState) {
  // tip just touching the turned diameter (a scratch), then everything from the top slide
  const want = st.wp!.outer.r[Math.floor((st.wp!.zEnd - 10) / 0.05)];
  for (let i = 0; i < 4000 && toolX(st) > want + 0.005; i++) step(st, { ...idle(), dCross: 0.1 }, DT);
}

describe('single-point threading', () => {
  it('passes dropped in on the same number cut one clean 13 TPI thread to size', () => {
    const st = threadSetup();
    setStartX(st);
    const sched = [8, 7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1];
    let pd = Infinity;
    for (const d of sched) {
      threadPass(st, d, 0);
      pd = pitchDiameter(st.wp!, 3, 3 + 7 * P13, P13)!;
      if (pd < 11.36) break;
    }
    expect(st.wp!.thread!.crossed).toBe(false);
    expect(st.wp!.thread!.tpi).toBe(13);
    const ex = threadExtremes(st.wp!, 3, 3 + 7 * P13)!;
    console.log('PD', pd.toFixed(3), 'major', ex.major.toFixed(3), 'minor', ex.minor.toFixed(3), 'passes', st.wp!.thread!.passes);
    expect(pd).toBeGreaterThan(11.2);
    expect(pd).toBeLessThan(11.40);
    expect(ex.major - ex.minor).toBeGreaterThan(1.8);    // a real thread form, not a skim
    // the old clamp nut runs on, and three wires under the mic agree with the true pitch diameter
    const fit = tryNut(st.wp!);
    expect(['good', 'snug']).toContain(fit.verdict);
    expect(fit.threadLen).toBeGreaterThanOrEqual(18);
    const st2 = { ...st, spindleOn: false };
    const r = measure(st2.wp!, INSTRUMENTS['thread-wires'], { kind: 'pd', s: 8 }, 0, makeRng('w'));
    expect(r.ok).toBe(true);
    expect(Math.abs(r.mm - r.truth20)).toBeLessThan(0.02);
  });

  it('for an odd thread any numbered line works, but a half line cross-threads', () => {
    const a = threadSetup('odd-a');
    setStartX(a);
    threadPass(a, 8, 0); threadPass(a, 6, 8); threadPass(a, 5, 24);
    expect(a.wp!.thread!.crossed).toBe(false);

    const b = threadSetup('odd-b');
    setStartX(b);
    threadPass(b, 8, 0); threadPass(b, 6, 4);
    expect(b.wp!.thread!.crossed).toBe(true);
    expect(tryNut(b.wp!).verdict).toMatch(/crossed|wontStart/);
  });

  it('with the half-nut closed the handwheel can’t move the carriage, and the leadscrew drives one pitch per turn', () => {
    const st = threadSetup('drive');
    closeOn(st, 0);
    const z0 = st.carriage, r0 = st.thread.rev;
    for (let i = 0; i < 120; i++) step(st, { ...idle(), dCarriage: 0.5 }, DT);
    expect(st.carriage - z0).toBeCloseTo(-(st.thread.rev - r0) * P13, 6);
  });
});
