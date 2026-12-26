import { describe, expect, it } from 'vitest';
import { apply, initLathe, toolX, toolZ, type LatheState, type MachineCommand } from '../src/sim/lathe';
import { ERROR_SOURCES } from '../src/sim/errors';
import { zoneContrib, zoneStats, DZ, solidAt } from '../src/sim/workpiece';
import { evaluateNut } from '../src/sim/fit';
import { measure, instrumentBias } from '../src/sim/measure';
import { INSTRUMENTS } from '../src/content/equipment';
import { makeRng } from '../src/core/rng';
import { step } from '../src/sim/manual';
import * as G from '../src/game/state';

function run(st: LatheState, cmds: MachineCommand[]) {
  const events = [];
  let time = 0;
  for (const c of cmds) {
    const r = apply(st, c);
    st = r.state; events.push(...r.events); time += r.timeCost;
  }
  return { st, events, time };
}

const chuckSteel = (stickout = 60): MachineCommand => ({
  kind: 'chuck', stickout, stock: { id: 'bar1', materialId: 'steel-1018', dia: 25.4, length: 100 },
});

/** A typical sequence: face, touch off, take two passes. */
function scenario(seed: string, extra: MachineCommand[] = []) {
  return run(initLathe(seed), [
    chuckSteel(),
    { kind: 'spindle', rpm: 450, on: true },
    { kind: 'jogZ', delta: 58 - 120 },
    { kind: 'touchOff', axis: 'z' },
    { kind: 'dial', axis: 'top', grads: 10 },
    { kind: 'face' },
    { kind: 'jogZ', delta: -3 },
    { kind: 'touchOff', axis: 'x' },
    { kind: 'jogZ', delta: 5 },
    { kind: 'dial', axis: 'x', grads: 20 },
    { kind: 'feedZ', to: -30 },
    { kind: 'jogZ', delta: 40 },
    ...extra,
  ]);
}

describe('lathe engine', () => {
  it('is deterministic: same seed + commands → identical state (T-SAV-01 precondition)', () => {
    const a = scenario('det');
    const b = scenario('det');
    expect(JSON.stringify(a.st)).toEqual(JSON.stringify(b.st));
  });

  it('material is only ever removed (property)', () => {
    let st = initLathe('prop');
    st = run(st, [chuckSteel(), { kind: 'spindle', rpm: 450, on: true }, { kind: 'jogZ', delta: -65 }, { kind: 'touchOff', axis: 'x' }, { kind: 'zero', axis: 'z' }]).st;
    const before = st.wp!.outer.r.slice();
    for (let k = 0; k < 6; k++) {
      st = run(st, [{ kind: 'jogZ', delta: 5 }, { kind: 'dial', axis: 'x', grads: 5 + k }, { kind: 'feedZ', to: -20 - k * 3 }, { kind: 'jogZ', delta: 40 }]).st;
      const now = st.wp!.outer.r;
      for (let i = 0; i < now.length; i++) expect(now[i]).toBeLessThanOrEqual(before[i] + 1e-12);
      for (let i = 0; i < now.length; i++) before[i] = now[i];
    }
  });

  it('turns to the dialled diameter: 20 grads in (0.020 in radial) removes ~1.016 mm on diameter', () => {
    const { st, events } = scenario('size');
    expect(events.some((e) => e.type === 'cut')).toBe(true);
    const z = zoneStats(st.wp!, 3, 25, 'od')!;
    expect(z).not.toBeNull();
    // stock 25.4 → expect ≈ 25.4 − 1.016 = 24.384, within machine errors (< 0.05 mm)
    expect(Math.abs(z.mean - 24.384)).toBeLessThan(0.05);
  });

  it('T-ERR-01: Σ contributions = true deviation (≤ 1% or 0.001 mm) per generated sample', () => {
    const { st } = scenario('err');
    const wp = st.wp!;
    let checked = 0;
    for (let i = 0; i < wp.n; i++) {
      if (!solidAt(wp, i) || Number.isNaN(wp.outer.ideal[i]) || wp.outer.pass[i] < 0) continue;
      const dev = wp.outer.r[i] - wp.outer.ideal[i];
      const sum = ERROR_SOURCES.reduce((a, k) => a + wp.outer.contrib[k][i], 0);
      expect(Math.abs(dev - sum)).toBeLessThanOrEqual(Math.max(0.001, Math.abs(dev) * 0.01));
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('backlash: overshoot then wind back without taking up slack → undersize by ≈ the overshoot', () => {
    const base = scenario('bkl');
    // overshoot by 10 grads, wind back 10 (inside the 0.38 mm dead zone), cut again deeper
    const r = run(base.st, [
      { kind: 'jogZ', delta: 0 },
      { kind: 'dial', axis: 'x', grads: 10 + 10 },
      { kind: 'dial', axis: 'x', grads: -10 },
      { kind: 'feedZ', to: -30 },
    ]);
    const zs = zoneStats(r.st.wp!, 3, 25, 'od')!;
    const c = zoneContrib(r.st.wp!, zs.samples, 'od');
    // tool stayed up to 0.254 mm deeper; the worn gib lets the load push back part of it (take-up 36%)
    expect(c.contrib.backlash).toBeLessThan(-0.12);
    expect(c.contrib.backlash).toBeGreaterThan(-0.26);
  });

  it('long slender aluminium shows workpiece deflection taper', () => {
    const { st } = run(initLathe('alu'), [
      { kind: 'chuck', stickout: 90, stock: { id: 'al', materialId: 'al-6061', dia: 12.7, length: 120 } },
      { kind: 'spindle', rpm: 1280, on: true },
      { kind: 'jogZ', delta: 86 - 120 },
      { kind: 'touchOff', axis: 'x' },
      { kind: 'zero', axis: 'z' },
      { kind: 'jogZ', delta: 5 },
      { kind: 'dial', axis: 'x', grads: 15 },
      { kind: 'feedZ', to: -70 },
    ]);
    const near = zoneStats(st.wp!, 60, 66, 'od')!;   // close to the chuck
    const far = zoneStats(st.wp!, 3, 9, 'od')!;      // at the free end
    expect(far.mean - near.mean).toBeGreaterThan(0.02); // free end springs away → oversize
  });

  it('boring needs a hole; drilled + bored nut fits the slot and lowers backlash', () => {
    let { st, events } = run(initLathe('nut'), [
      { kind: 'chuck', stickout: 40, stock: { id: 'bz', materialId: 'bronze-932', dia: 25.4, length: 60 } },
      { kind: 'spindle', rpm: 270, on: true },
      { kind: 'jogZ', delta: 38 - 120 },
      { kind: 'touchOff', axis: 'x' },
      { kind: 'zero', axis: 'z' },
      { kind: 'jogZ', delta: 5 },
      { kind: 'tool', toolId: 'hss-boring' },
      { kind: 'feedZ', to: -10 },
    ]);
    expect(events.some((e) => e.type === 'crash')).toBe(true);
    // back to the turning tool: turn body to 19.03 in passes
    ({ st } = run(st, [{ kind: 'jogZ', delta: 20 }, { kind: 'tool', toolId: 'hss-rh' }]));
    ({ st } = run(st, [{ kind: 'jogZ', delta: 38 - (st.carriage) }, { kind: 'touchOff', axis: 'x' }, { kind: 'zero', axis: 'z' }]));
    // need radial removal (25.4 − 19.03)/2 = 3.185 mm = 125.4 grads; take 4 passes
    for (const g of [40, 40, 35, 10]) {
      ({ st } = run(st, [{ kind: 'jogZ', delta: 5 }, { kind: 'dial', axis: 'x', grads: g }, { kind: 'feedZ', to: -32 }, { kind: 'jogZ', delta: 40 }]));
    }
    ({ st } = run(st, [{ kind: 'drill', dia: 9.525, depth: 32, label: '3/8' }]));
    ({ st } = run(st, [{ kind: 'jogZ', delta: 10 }, { kind: 'tool', toolId: 'hss-boring' }]));
    // wind the cross-slide out until the bar tip sits inside the hole near the wall, then enter
    ({ st } = run(st, [{ kind: 'dial', axis: 'x', grads: -Math.round((4.3 - toolX(st)) / 0.0254) }]));
    ({ st } = run(st, [{ kind: 'jogZ', delta: 37 - toolZ(st) }, { kind: 'touchOff', axis: 'x' }, { kind: 'jogZ', delta: 6 }]));
    ({ st } = run(st, [{ kind: 'zero', axis: 'z' }]));
    // open the bore ~0.4 mm radially (0.016 in out), bore 30 mm deep
    ({ st } = run(st, [{ kind: 'dial', axis: 'x', grads: -16 }, { kind: 'feedZ', to: -34 }, { kind: 'dial', axis: 'x', grads: 30 }, { kind: 'jogZ', delta: 40 }]));
    const bore = zoneStats(st.wp!, 2, 20, 'id')!;
    expect(bore.mean).toBeGreaterThan(10.1);
    expect(bore.mean).toBeLessThan(10.7);
    // part off at 25.4 from the end
    ({ st, events } = run(st, [{ kind: 'tool', toolId: 'parting' }]));
    ({ st, events } = run(st, [{ kind: 'jogZ', delta: 39 - toolZ(st) }, { kind: 'dial', axis: 'x', grads: Math.round((toolX(st) - 14) / 0.0254) }, { kind: 'touchOff', axis: 'z' }]));
    ({ st, events } = run(st, [{ kind: 'jogZ', delta: -(25.4 + 2.0) }, { kind: 'partOff', partId: 'nut1' }]));
    const parted = events.find((e) => e.type === 'parted');
    expect(parted).toBeTruthy();
    if (parted && parted.type === 'parted') {
      const fit = evaluateNut(parted.piece);
      expect(fit.length).toBeGreaterThan(24.5);
      expect(fit.length).toBeLessThan(26);
      expect(fit.backlashMm).toBeLessThan(0.38);
    }
  });

  it('instrument readings: calipers quantised to 0.001 in and within σ of truth', () => {
    const { st } = scenario('meas');
    const cal = INSTRUMENTS['calipers'];
    const bias = instrumentBias('save', cal);
    const rng = makeRng(42);
    const vals = Array.from({ length: 50 }, () => measure(st.wp!, cal, { kind: 'od', s: 10 }, bias, rng));
    for (const v of vals) {
      expect(Math.abs(v.shown * 1000 - Math.round(v.shown * 1000))).toBeLessThan(1e-6);
      expect(Math.abs(v.mm - v.truth20)).toBeLessThan(0.12);
    }
  });

  it('toolX moves with the dial and reverse moves eat backlash', () => {
    let st = initLathe('x');
    const x0 = toolX(st);
    st = apply(st, { kind: 'dial', axis: 'x', grads: 10 }).state;   // in 0.254
    expect(toolX(st)).toBeCloseTo(x0 - 0.254, 6);
    st = apply(st, { kind: 'dial', axis: 'x', grads: -10 }).state;  // out: inside dead zone
    expect(toolX(st)).toBeCloseTo(x0 - 0.254, 6);
    void DZ;
  });
});

describe('a live cut judges its depth over the last little way, not frame by frame', () => {
  const cut = (mm: number, found: boolean) => {
    const g = G.newGame('sing'); G.freeLathe(g);
    const s = () => g.lathe.sim!, go = (c: Parameters<typeof apply>[1]) => { const r = apply(s(), c); g.lathe.sim = r.state; return r.events; };
    if (!found) Object.assign(s().cond, { gib: 0.78, backlashX: 0.05, bearing: 0.012 });
    go({ kind: 'chuck', stock: { id: 'b', materialId: 'steel-1018', dia: 25.4, length: 150 }, stickout: 60 }); go({ kind: 'spindle', rpm: 450, on: true });
    const end = s().wp!.zEnd, slide = (z: number) => go({ kind: 'jogZ', delta: z - toolZ(s()) });
    go({ kind: 'dial', axis: 'x', grads: -40 }); slide(end - 3); go({ kind: 'touchOff', axis: 'x' });
    go({ kind: 'dial', axis: 'x', grads: -40 }); slide(end + 1); go({ kind: 'dial', axis: 'x', grads: 40 + mm / s().x.mmPerGrad }); go({ kind: 'feed', idx: 2 });
    const st = structuredClone(s()), aps: number[] = []; let sang = 0, starts = 0, was = false;
    while (toolZ(st) > end - 10) {
      const r = step(st, { dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'long' }, 1 / 120);
      if (toolZ(st) < end - 2) { aps.push(r.ap); if (r.chatter) sang++; if (r.chatter && !was) starts++; }
      was = r.chatter;
    }
    const mid = Math.floor((end - 6) / 0.05);
    return { lo: Math.min(...aps), hi: Math.max(...aps), sang: sang / aps.length, starts, marked: (st.wp!.outer.flags[mid] & 1) === 1 };
  };
  it('a steady cut reads steady', () => {
    const c = cut(0.8, false);
    expect(c.lo).toBeGreaterThan(0.7); expect(c.hi).toBeLessThan(0.9); expect(c.sang).toBe(0); expect(c.marked).toBe(false);
  });
  it('as found it takes the guide’s 40 divisions and no more; put right, half as much again', () => {
    expect(cut(40 * 0.0254, true).sang).toBe(0); expect(cut(1.5, false).sang).toBe(0);
    const c = cut(1.5, true); expect(c.sang).toBeGreaterThan(0.95); expect(c.starts).toBeLessThan(3); expect(c.marked).toBe(true);
  });
});
