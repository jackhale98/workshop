/**
 * Metric threads on an inch lathe: through a 127 (exact) or 47/37 (a hair long) conversion train. The
 * thread dial is no use, so the half-nut stays closed and the carriage runs back in reverse.
 */
import { describe, expect, it } from 'vitest';
import { apply, initLathe, threadPitch, toolX, toolZ, trainFactor, type LatheState, type MetricTrain } from '../src/sim/lathe';
import { step, type ManualInput } from '../src/sim/manual';
import { M10_STUD, tryNut } from '../src/sim/fit';
import { keyJob, leadError } from '../src/game/jobs';

const DT = 1 / 120;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });

function setup(train: MetricTrain, seed: string): LatheState {
  let st: LatheState = initLathe(seed);
  st.cond.metricTrain = train;
  const A = (c: Parameters<typeof apply>[1]) => { const r = apply(st, c); st = r.state; return r; };
  A({ kind: 'chuck', stickout: 50, stock: { id: 's', materialId: 'steel-1018', dia: 12.7, length: 150 } });
  A({ kind: 'spindle', rpm: 450, on: true });
  A({ kind: 'jogZ', delta: -6 }); A({ kind: 'touchOff', axis: 'x' }); A({ kind: 'jogZ', delta: 9 }); A({ kind: 'zero', axis: 'z' });
  // down to Ø9.9 over 32 mm
  for (const g of [20, 20, 20, 1]) { A({ kind: 'dial', axis: 'x', grads: g }); A({ kind: 'feedZ', to: -32 }); A({ kind: 'jogZ', delta: 35 }); }
  A({ kind: 'gears', tpi: null, metric: 1.5 });
  A({ kind: 'tool', toolId: 'hss-thread60' }); A({ kind: 'compound', deg: 60.5 }); A({ kind: 'spindle', rpm: 95, on: true });
  const want = st.wp!.outer.r[Math.floor((st.wp!.zEnd - 10) / 0.05)];
  for (let i = 0; i < 4000 && toolX(st) > want + 0.005; i++) step(st, { ...idle(), dCross: 0.1 }, DT);
  return st;
}

/** Passes with the half-nut closed throughout: cut to 27 mm, stop, wind out, reverse back, stop, wind in, forward. */
/** Long synchronous runs starve the test runner's heartbeat: give the event loop a turn between passes. */
const breathe = () => new Promise((r) => setTimeout(r, 0));

async function metricPasses(st: LatheState, openNut = false) {
  st.thread.halfNut = 'closing';
  for (let i = 0; i < 20000 && (st.thread.halfNut as string) !== 'closed'; i++) step(st, idle(), DT);
  for (const d of [6, 5, 4, 4, 3, 3, 3, 3, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1]) {
    await breathe();
    for (let i = 0; i < 10; i++) step(st, { ...idle(), dTop: d / 10 }, DT);
    if (openNut) { st.thread.halfNut = 'closing'; for (let i = 0; i < 20000 && (st.thread.halfNut as string) !== 'closed'; i++) step(st, idle(), DT); }
    const zStop = st.wp!.zEnd - 27;
    for (let i = 0; i < 200000 && toolZ(st) > zStop; i++) step(st, idle(), DT);
    st.spindleOn = false;
    if (openNut) {
      st.thread.halfNut = 'open';
      for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: -2.5 }, DT);
      const back = st.wp!.zEnd + 3 - toolZ(st);
      for (let i = 0; i < 60; i++) step(st, { ...idle(), dCarriage: back / 60 }, DT);
      for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: 2.5 }, DT);
      st.spindleOn = true;
    } else {
      for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: -2.5 }, DT);           // wind out
      st.spindleDir = -1; st.spindleOn = true;                                         // run back on the leadscrew
      for (let i = 0; i < 200000 && toolZ(st) < st.wp!.zEnd + 3; i++) step(st, idle(), DT);
      st.spindleOn = false; st.spindleDir = 1;
      for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: 2.5 }, DT);            // back in to the number
      st.spindleOn = true;
    }
    const f = tryNut(st.wp!, M10_STUD);
    if (f.verdict === 'good' || f.verdict === 'snug') break;
  }
}

describe('metric threads on the Southfield', () => {
  it('the 127 train cuts exactly 1.5; 47/37 cuts 0.021 % long', () => {
    const a = setup('127', 'm1'), b = setup('47/37', 'm2');
    expect(threadPitch(a)!).toBeCloseTo(1.5, 9);
    expect(threadPitch(b)! / 1.5 - 1).toBeCloseTo(trainFactor('47/37') - 1, 9);
    expect((threadPitch(b)! / 1.5 - 1) * 100).toBeCloseTo(0.0213, 3);
    // the makerspace's feed screw: lead within 0.02 over 100 mm — the 127 passes, 47/37 is just over
    const spec = keyJob('feedscrew', 1).features.find((f) => f.kind === 'thread') as { lead: { over: number; max: number } };
    expect(leadError(25.4 / 1.75, 1.75, spec.lead.over)).toBeLessThan(1e-9);
    const cheat = leadError(25.4 / (1.75 * trainFactor('47/37')), 1.75, spec.lead.over);
    expect(cheat).toBeGreaterThan(spec.lead.max);
    expect(cheat).toBeLessThan(0.025);
  });

  it('half-nut kept closed, back in reverse: one clean M10 × 1.5 that the nut runs onto', async () => {
    const st = setup('127', 'm3');
    await metricPasses(st);
    expect(st.wp!.thread!.crossed).toBe(false);
    expect(st.wp!.thread!.metric).toBe(1.5);
    const f = tryNut(st.wp!, M10_STUD);
    console.log('M10:', f.feel, 'PD', f.pd?.toFixed(3));
    expect(['good', 'snug']).toContain(f.verdict);
  }, 180_000);

  it('open the half-nut on a metric thread and the dial can’t find the groove again', async () => {
    const st = setup('127', 'm4');
    await metricPasses(st, true);
    expect(st.wp!.thread!.crossed).toBe(true);
  }, 180_000);

  it('reverse with the tool still in the cut and it drags: the spindle stops', () => {
    const st = setup('127', 'm5');
    st.thread.halfNut = 'closing';
    for (let i = 0; i < 20000 && (st.thread.halfNut as string) !== 'closed'; i++) step(st, idle(), DT);
    for (let i = 0; i < 10; i++) step(st, { ...idle(), dTop: 0.6 }, DT);
    const zStop = st.wp!.zEnd - 15;
    for (let i = 0; i < 200000 && toolZ(st) > zStop; i++) step(st, idle(), DT);
    for (let i = 0; i < 10; i++) step(st, { ...idle(), dTop: 0.4 }, DT);    // in for the next pass, without winding out
    st.spindleDir = -1;
    let stopped = false;
    for (let i = 0; i < 2000 && !stopped; i++) { step(st, idle(), DT); stopped = !st.spindleOn; }
    expect(stopped).toBe(true);
  });
});
