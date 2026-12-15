/**
 * Real-time manual operation: the tool goes where the player's hands take it.
 */
import { describe, expect, it } from 'vitest';
import { apply, initLathe, toolX, toolZ, type LatheState } from '../src/sim/lathe';
import { fitDrill, step, type ManualInput } from '../src/sim/manual';
import { ERROR_SOURCES } from '../src/sim/errors';
import { solidAt, zoneStats } from '../src/sim/workpiece';

const DT = 1 / 60;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });

function setup(mat = 'steel-1018', dia = 25.4, stickout = 50): LatheState {
  let st = initLathe('manual');
  st = apply(st, { kind: 'chuck', stickout, stock: { id: 's', materialId: mat, dia, length: 120 } }).state;
  st = apply(st, { kind: 'spindle', rpm: 450, on: true }).state;
  return st;
}
/** Hand-feed the carriage at a steady f mm/rev for a distance (negative = towards the chuck). */
function handFeed(st: LatheState, dist: number, f = 0.1) {
  const per = f * (st.rpm / 60) * DT * Math.sign(dist);
  const n = Math.round(Math.abs(dist / per));
  const reps = [];
  for (let i = 0; i < n; i++) reps.push(step(st, { ...idle(), dCarriage: per }, DT));
  return reps;
}
function crossFeed(st: LatheState, grads: number, frames = 30) {
  const reps = [];
  for (let i = 0; i < frames; i++) reps.push(step(st, { ...idle(), dCross: grads / frames }, DT));
  return reps;
}

describe('manual machining (real-time step)', () => {
  it('spindle stopped with the tool in the cut: you can still wind out (through backlash) and back off to the right', () => {
    const st = setup();
    handFeed(st, -6, 0.5);
    for (let i = 0; i < 400 && !step(st, { ...idle(), dCross: 0.25 }, DT).touch; i++);
    handFeed(st, 8, 0.5);
    crossFeed(st, 20);
    handFeed(st, -20, 0.1);                    // part-way along a pass, tool in the cut
    const z0 = toolZ(st), x0 = toolX(st);
    st.spindleOn = false;
    // pushing further in or further along is refused…
    expect(crossFeed(st, 2).some((r) => r.blocked)).toBe(true);
    expect(Math.abs(toolX(st) - x0)).toBeLessThan(0.02);
    expect(handFeed(st, -1, 0.1).some((r) => r.blocked)).toBe(true);
    // …but backing off to the right along the cut surface works
    const back = handFeed(st, 3, 0.1);
    expect(back.some((r) => r.blocked)).toBe(false);
    expect(toolZ(st)).toBeGreaterThan(z0 + 2.5);
    // and so does winding out, even though the first few divisions only take up backlash
    const out = crossFeed(st, -40);
    expect(out.some((r) => r.blocked)).toBe(false);
    expect(toolX(st)).toBeGreaterThan(x0 + 0.1);
  });
  it('scratch touch, wind in 20 divisions, hand-feed a pass → diameter follows the dial', () => {
    const st = setup();
    handFeed(st, -6, 0.5);                     // carriage over the work, clear of the OD
    let touched = false;
    for (let i = 0; i < 400 && !touched; i++) touched = step(st, { ...idle(), dCross: 0.25 }, DT).touch;
    expect(touched).toBe(true);
    handFeed(st, 8, 0.5);                      // back off the end
    crossFeed(st, 20);                         // 0.020 in radial
    const reps = handFeed(st, -30, 0.1);
    expect(reps.some((r) => r.engaged)).toBe(true);
    const z = zoneStats(st.wp!, 6, 25, 'od')!;
    expect(Math.abs(z.mean - (25.4 - 2 * 20 * 0.0254))).toBeLessThan(0.06);
  });

  it('T-ERR-01 holds for hand-generated surfaces', () => {
    const st = setup();
    handFeed(st, -6, 0.5);
    for (let i = 0; i < 400 && !step(st, { ...idle(), dCross: 0.25 }, DT).touch; i++);
    handFeed(st, 8, 0.5);
    crossFeed(st, 15);
    handFeed(st, -25, 0.12);
    const wp = st.wp!;
    let n = 0;
    for (let i = 0; i < wp.n; i++) {
      if (!solidAt(wp, i) || wp.outer.pass[i] <= 0 || Number.isNaN(wp.outer.ideal[i])) continue;
      const dev = wp.outer.r[i] - wp.outer.ideal[i];
      const sum = ERROR_SOURCES.reduce((a, k) => a + wp.outer.contrib[k][i], 0);
      expect(Math.abs(dev - sum)).toBeLessThanOrEqual(Math.max(0.001, Math.abs(dev) * 0.01));
      n++;
    }
    expect(n).toBeGreaterThan(50);
  });

  it('feeding fast gives a rougher surface than feeding slowly (finish is in your hands)', () => {
    const prep = () => { const s = setup(); handFeed(s, -6, 0.5); for (let i = 0; i < 400 && !step(s, { ...idle(), dCross: 0.25 }, DT).touch; i++); handFeed(s, 8, 0.5); crossFeed(s, 12); return s; };
    const a = prep(), b = prep();
    handFeed(a, -25, 0.05); handFeed(b, -25, 0.3);
    const ra = (s: LatheState) => zoneStats(s.wp!, 8, 15, 'od')!.raMax;
    expect(ra(b)).toBeGreaterThan(ra(a) * 3);
  });

  it('winding the cross-slide to centre faces the end exactly where the tool stands', () => {
    const st = setup();
    handFeed(st, -0.5, 0.5);                  // tool tip 2.5 mm past... then into the end by 0.5
    handFeed(st, -3.0, 0.5);
    const zFace = toolZ(st);
    for (let i = 0; i < 600 && st.wp!.zEnd > zFace + 1e-9; i++) step(st, { ...idle(), dCross: 1 }, DT);
    expect(st.wp!.zEnd).toBeCloseTo(zFace, 9);
  });

  it('parting blade fed in by hand drops the part off', () => {
    let st = setup('al-6061', 25.4, 40);
    st = apply(st, { kind: 'tool', toolId: 'parting' }).state;
    handFeed(st, -15, 0.5);
    let parted = false;
    for (let i = 0; i < 3000 && !parted; i++) parted = step(st, { ...idle(), dCross: 0.4 }, DT).events.some((e) => e.type === 'parted');
    expect(parted).toBe(true);
  });

  it('parting blade cannot be moved sideways in the cut', () => {
    let st = setup('al-6061', 25.4, 40);
    st = apply(st, { kind: 'tool', toolId: 'parting' }).state;
    handFeed(st, -15, 0.5);
    for (let i = 0; i < 400; i++) step(st, { ...idle(), dCross: 0.4 }, DT);
    const z = toolZ(st);
    const r = step(st, { ...idle(), dCarriage: -0.5 }, DT);
    expect(r.blocked).toBe(true);
    expect(toolZ(st)).toBeCloseTo(z, 9);
  });

  it('tailstock drilling by the quill wheel makes a bore', () => {
    const st = setup('al-6061', 25.4, 40);
    fitDrill(st, 9.525, '3/8', 0.05);
    for (let i = 0; i < 2000; i++) step(st, { ...idle(), dQuill: 0.1 * (st.rpm / 60) * DT }, DT);
    expect(st.wp!.inner.r[Math.floor((st.wp!.zEnd - 5) / 0.05)]).toBeCloseTo((9.525 + 0.05) / 2, 6);
  });

  it('power feed runs until the carriage stop knocks it off', () => {
    const st = setup();
    st.carriageStop = true;
    handFeed(st, -6, 0.5);
    for (let i = 0; i < 400 && !step(st, { ...idle(), dCross: 0.25 }, DT).touch; i++);
    st.stopZ = st.carriage - 20;
    let knocked = false;
    for (let i = 0; i < 60 * 120 && !knocked; i++) knocked = step(st, { ...idle(), powerFeed: 'long' }, DT).knockedOff;
    expect(knocked).toBe(true);
    // it seats within the stop's repeatability (an offcut stop: ±0.01 at 1σ), not exactly
    expect(Math.abs(st.carriage - st.stopZ!)).toBeLessThan(0.04);
    expect(st.carriage).toBeCloseTo(st.stopSeat!, 9);
  });

  it('a heavy fast cut stalls the spindle; a stopped spindle blocks feeding into the work', () => {
    const st = setup();
    handFeed(st, -6, 0.5);
    for (let i = 0; i < 400 && !step(st, { ...idle(), dCross: 0.25 }, DT).touch; i++);
    handFeed(st, 8, 0.5);
    crossFeed(st, 100);                       // 2.5 mm radial
    const reps = handFeed(st, -20, 0.4);
    expect(reps.some((r) => r.stall)).toBe(true);
    expect(st.spindleOn).toBe(false);
    const z = toolZ(st);
    const r = step(st, { ...idle(), dCarriage: -1 }, DT);
    expect(r.blocked).toBe(true);
    expect(toolZ(st)).toBeCloseTo(z, 9);
    void toolX;
  });

  it('is deterministic for the same input sequence', () => {
    const run = () => { const st = setup(); handFeed(st, -6, 0.5); crossFeed(st, 40); handFeed(st, -20, 0.15); return JSON.stringify(st); };
    expect(run()).toEqual(run());
  });
});

describe('boring bar collision uses the real bar section', () => {
  const drilled = (dia: number, depth = 25) => {
    let st = setup('al-6061', 25.4, 40);
    st = apply(st, { kind: 'spindle', rpm: 760, on: true }).state;
    fitDrill(st, dia, 'drill', 0.05);
    for (let i = 0; i < 5000 && st.wp!.zEnd - st.tail.tip < depth; i++) step(st, { ...idle(), dQuill: 0.1 * (760 / 60) * DT }, DT);
    st.tail.drill = null; st.tail.tip = 200;
    return apply(st, { kind: 'tool', toolId: 'hss-boring' }).state;
  };
  const events = (rs: ReturnType<typeof step>[]) => rs.flatMap((r) => r.events.map((e) => ('message' in e ? e.message : e.type)));

  it('enters a 3/8 in hole, bores, and withdraws with no false hits', () => {
    const st = drilled(9.525);
    const rs: ReturnType<typeof step>[] = [];
    for (let i = 0; i < 80; i++) rs.push(step(st, { ...idle(), dCarriage: -0.1 }, DT));   // in 8 mm
    for (let i = 0; i < 40; i++) rs.push(step(st, { ...idle(), dCross: -0.5 }, DT));      // wind OUT 20 div: cut
    for (let i = 0; i < 250; i++) rs.push(step(st, { ...idle(), dCarriage: -0.04 }, DT)); // feed 10 mm deeper
    for (let i = 0; i < 300; i++) rs.push(step(st, { ...idle(), dCarriage: 0.08 }, DT));  // pull out
    expect(rs.some((r) => r.blocked)).toBe(false);
    expect(events(rs).filter((m) => /bar|solid/.test(String(m)))).toEqual([]);
    // bored from 5 to 15 mm deep (the bar entered the first 5 mm without cutting)
    expect(zoneStats(st.wp!, 6.5, 14, 'id')!.mean).toBeGreaterThan(9.525 + 0.7);
  });

  it('a 5/16 in hole is too small for the 8 mm bar: blocked, with the reason', () => {
    const st = drilled(7.94);
    const rs = Array.from({ length: 80 }, () => step(st, { ...idle(), dCarriage: -0.1 }, DT));
    expect(rs.some((r) => r.blocked)).toBe(true);
    expect(events(rs).join(' ')).toMatch(/far side|bigger drill/);
  });

  it('with no hole the bar stops at the face', () => {
    let st = setup('al-6061', 25.4, 40);
    st = apply(st, { kind: 'tool', toolId: 'hss-boring' }).state;
    const rs = Array.from({ length: 80 }, () => step(st, { ...idle(), dCarriage: -0.1 }, DT));
    expect(rs.some((r) => r.blocked)).toBe(true);
    expect(events(rs).join(' ')).toMatch(/no hole/);
  });

  it('winding the tip towards the axis eventually puts the back of the bar into the far wall; winding back out is allowed', () => {
    const st = drilled(10.32);
    for (let i = 0; i < 60; i++) step(st, { ...idle(), dCarriage: -0.1 }, DT);
    let hit = false;
    for (let i = 0; i < 200 && !hit; i++) hit = step(st, { ...idle(), dCross: 1 }, DT).blocked;   // IN = towards the axis
    expect(hit).toBe(true);
    const back = step(st, { ...idle(), dCross: -5 }, DT);
    expect(back.blocked).toBe(false);
  });
});

describe('tailstock drilling by hand', () => {
  const ready = () => { let st = setup('al-6061', 25.4, 40); st = apply(st, { kind: 'spindle', rpm: 270, on: true }).state; fitDrill(st, 10.32, '13/32', 0.05); return st; };
  /** quill wheel turned at deg/s for seconds, 60 frames/s, smoothed the way the app smooths a drag */
  const crankQuill = (st: LatheState, degPerSec: number, seconds: number) => {
    const reps = [];
    for (let i = 0; i < Math.round(seconds * 60); i++) reps.push(step(st, { ...idle(), dQuill: (degPerSec / 360) * 2.54 * DT }, DT));
    return reps;
  };

  it('slow, steady turns drill to depth without grabbing', () => {
    const st = ready();
    const reps = crankQuill(st, 120, 14);   // ≈0.85 mm/s at 4.5 rev/s → 0.19 mm/rev
    expect(reps.some((r) => r.stall)).toBe(false);
    expect(st.wp!.zEnd - st.tail.tip).toBeGreaterThan(5);
  });

  it('a short flick of the wheel is not a grab', () => {
    const st = ready();
    crankQuill(st, 120, 4);                  // drill is in the work
    for (let i = 0; i < 3; i++) step(st, { ...idle(), dQuill: (20 / 360) * 2.54 }, DT); // a quick 60° flick over 3 frames
    expect(st.spindleOn).toBe(true);
  });

  it('forcing it grabs and stalls; you can back out with the spindle stopped, restart, and carry on', () => {
    let st = ready();
    crankQuill(st, 120, 4);
    const grab = crankQuill(st, 1440, 1.5);  // 4 turns a second: far too hard
    expect(grab.some((r) => r.stall)).toBe(true);
    expect(st.spindleOn).toBe(false);
    const tipStuck = st.tail.tip;
    const pushStopped = step(st, { ...idle(), dQuill: 0.2 }, DT);           // pushing in with the spindle stopped: blocked
    expect(pushStopped.blocked).toBe(true);
    expect(st.tail.tip).toBeCloseTo(tipStuck, 9);
    crankQuill(st, -360, 0.5);                                               // wind it back out: allowed
    expect(st.tail.tip).toBeGreaterThan(tipStuck);
    st = apply(st, { kind: 'spindle', rpm: 270, on: true }).state;
    const before = st.wp!.zEnd - st.tail.tip;
    const again = crankQuill(st, 120, 8);
    expect(again.some((r) => r.stall)).toBe(false);
    expect(st.wp!.zEnd - st.tail.tip).toBeGreaterThan(before + 3);
  });
});

describe('re-chucking a part for a second operation', () => {
  it('turn it round, face the parted end, and it goes back to the tray shorter but otherwise the same part', async () => {
    const G = await import('../src/game/state');
    const g = G.newGame('rechuck');
    g.lathe.seized = false;
    G.chuckStock(g, 'stk-steel-2', 40);
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    G.latheCmd(g, { kind: 'tool', toolId: 'parting' });
    const sim0 = g.lathe.sim!;
    const go = (inp: Partial<ManualInput>, n: number) => { for (let i = 0; i < n; i++) for (const e of step(g.lathe.sim!, { ...idle(), ...inp }, DT).events) if (e.type === 'parted') G.addPartedPiece(g, e.piece); };
    go({ dCarriage: (sim0.wp!.zEnd - 32 - toolZ(sim0)) / 120 }, 120);
    for (let i = 0; i < 4000 && g.parts.length === 0; i++) go({ dCross: 0.3 }, 1);
    expect(g.parts.length).toBe(1);
    const part = g.parts[0];
    const L0 = part.wp.zEnd;
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: false });
    G.unchuck(g);
    // turned round, 12 mm in the jaws
    expect(G.chuckPart(g, part.id, true, 12)).toBeNull();
    const sim = g.lathe.sim!;
    expect(sim.wp!.jawZ).toBe(12);
    expect(sim.wp!.endFace.label).toBe('parted');
    G.latheCmd(g, { kind: 'tool', toolId: 'hss-rh' });
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    // tool 0.3 mm onto the end face, then wind the cross-slide to centre: faces 0.3 off
    go({ dCarriage: -(toolZ(sim) - (sim.wp!.zEnd - 0.3)) / 60 }, 60);
    for (let i = 0; i < 1500 && g.lathe.sim!.wp!.zEnd > L0 - 0.29; i++) go({ dCross: 1 }, 1);
    expect(g.lathe.sim!.wp!.zEnd).toBeCloseTo(L0 - 0.3, 1);
    // the jaws are a hard stop for the carriage
    go({ dCross: -400 / 30 }, 30);
    go({ dCarriage: -2 }, 60);
    expect(toolZ(g.lathe.sim!)).toBeGreaterThanOrEqual(12 + 0.5 - 1e-9);
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: false });
    G.unchuck(g);
    const back = g.parts.find((p) => p.id === part.id)!;
    expect(back).toBeTruthy();
    expect(back.wp.zEnd).toBeCloseTo(L0 - 0.3, 1);
    expect(back.wp.jawZ).toBe(0);
  });

  it('surfaces turned in the first setup show the new chucking’s runout', async () => {
    const { measure, instrumentBias } = await import('../src/sim/measure');
    const { INSTRUMENTS } = await import('../src/content/equipment');
    const { makeRng } = await import('../src/core/rng');
    let st = setup('steel-1018', 25.4, 40);
    // turn a bit in setup 1
    handFeed(st, -6, 0.5); crossFeed(st, 20); handFeed(st, -20, 0.1);
    const wp = st.wp!;
    st = apply(st, { kind: 'unchuck' }).state;
    st = apply(st, { kind: 'chuck', wp: { ...wp, origin: { kind: 'part', id: 'x', label: 'x', tapped: false, madeDay: 1 } }, grip: 10, stickout: 30 }).state;
    const dti = INSTRUMENTS['dti'];
    const r = measure(st.wp!, dti, { kind: 'runout', s: 10 }, instrumentBias('s', dti), makeRng(1));
    expect(r.mm).toBeGreaterThan(0.02);   // the old surface wobbles in the new chucking
  });
});
