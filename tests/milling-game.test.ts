/** Milling in the shop: the vertical slide on the lathe, then the mill and its four restorations, through to inspection. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import * as M from '../src/game/mill';
import { inspectLathePart, type Job } from '../src/game/jobs';
import { jobReach } from '../src/game/reach';
import { makeRoundStock } from '../src/sim/workpiece';
import { MILL_DEFS, toolPos, type Axis, type MillKind } from '../src/sim/mill';

const keyed = (L: number, D: number): Job => ({
  id: 'kj', customer: 'makerspace', title: 'Keyed shaft', brief: '', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
  features: [
    { kind: 'od', label: 'Shaft Ø', s0: 1.5, s1: L - 1.5, nominal: D, plus: 0, minus: 0.05 },
    { kind: 'keyway', label: 'Keyway', s0: 5, s1: 30, nominal: 5, plus: 0.05, minus: 0, depth: 2.8, dPlus: 0.1, dMinus: 0, sym: 0.06 },
    { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 },
  ],
  pay: 80, refHours: 2, offeredDay: 1, deadlineDay: 9, status: 'active',
});

function shaft(g: G.GameState, L: number, D: number) {
  const wp = makeRoundStock({ id: `sh-${L}-${D}-${g.parts.length}`, materialId: 'steel-1018', dia: D - 0.02, stickout: L, gripLength: 0, chuckE: 0, setup: 1 });
  g.parts.push({ id: wp.id, label: `Shaft Ø${D}`, materialId: 'steel-1018', wp, madeDay: 1, tapped: false });
  return wp.id;
}

/** The machinist's way, through the game: side below centre, top, end; then passes to depth from below. */
function keyway(g: G.GameState, kind: MillKind, R: number, w: number, depth: number, s0: number, s1: number, passDepth: number) {
  const st = () => g.mills![kind]!.st;
  const per = (a: Axis) => MILL_DEFS[kind].axes[a].mmPerGrad;
  const wind = (a: Axis, mm: number) => M.millWheel(g, kind, a, mm / per(a));
  const dial = (a: Axis) => st()[a].s - st()[a].zero;
  const toFromBelow = (a: Axis, mm: number) => { wind(a, mm - 0.5 - dial(a)); wind(a, 0.5); };
  expect(M.millSetTool(g, kind, `em-${w}`)).toBeNull();
  expect(M.millSpindle(g, kind, true)).toBeNull();
  wind('x', (s0 + s1) / 2 - toolPos(st()).u);
  wind('z', -(toolPos(st()).w + 3));
  expect(M.millTouchOff(g, kind, 'y').type).toBe('good'); M.millZeroDial(g, kind, 'y');
  wind('y', -1); wind('z', R + 5 - toolPos(st()).w);
  toFromBelow('y', R + w / 2);
  expect(M.millTouchOff(g, kind, 'z').type).toBe('good'); M.millZeroDial(g, kind, 'z');
  wind('z', 2);
  wind('x', -(toolPos(st()).u + w / 2 + 3));
  wind('z', -4);
  expect(M.millTouchOff(g, kind, 'x').type).toBe('good'); M.millZeroDial(g, kind, 'x');
  wind('z', 6);
  const msgs: string[] = [];
  const total = depth + 0.03; // the paper
  const passes = Math.ceil(total / passDepth);
  for (let p = 1; p <= passes; p++) {
    toFromBelow('x', w / 2 + s0 + w / 2);
    const target = -Math.min(total, p * passDepth);
    wind('z', target + 0.5 - dial('z')); msgs.push(...wind('z', -0.5).map((e) => e.message));
    msgs.push(...wind('x', s1 - s0 - w).map((e) => e.message));
    wind('z', 3);
  }
  M.millSpindle(g, kind, false);
  return msgs;
}

describe('milling in the shop', () => {
  it('the vertical slide: a keyway in the three-jaw comes out wide; a collet chuck fixes that', () => {
    const g = G.newGame('mill-a'); g.lathe.seized = false; g.cash = 2000;
    const job = keyed(60, 20);
    expect(jobReach(g, job).features.find((f) => f.kind === 'keyway')!.status).toBe('no');
    const ways = jobReach(g, job).ways.map((w) => w.steps.map((u) => u.id).join('+'));
    console.log('ways up:', ways);
    expect(ways.join(' ')).toMatch(/vslide|mill/);
    for (const id of ['vslide', 'endmills']) expect(G.buyItem(g, id)).toBeNull();
    expect(M.mountVSlide(g)).toBeNull();
    expect(G.chuckStock(g, 'stk-steel-2', 40)).toMatch(/vertical slide/);

    const a = shaft(g, 60, 20);
    expect(M.clampPart(g, 'vslide', a, false)).toBeNull();
    keyway(g, 'vslide', 10, 5, 2.8, 5, 30, 0.7);
    expect(M.unclampPart(g, 'vslide')).toBeNull();
    const r1 = inspectLathePart(g.parts.find((p) => p.id === a)!.wp, job);
    const w1 = r1.checks.find((c) => c.label === 'Keyway width')!;
    console.log('three-jaw:', r1.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(w1.ok).toBe(false);                          // 5 + the chuck's 0.08 TIR

    expect(G.buyItem(g, 'collet')).toBeNull();
    const b = shaft(g, 60, 20);
    expect(M.clampPart(g, 'vslide', b, false)).toBeNull();
    keyway(g, 'vslide', 10, 5, 2.8, 5, 30, 0.7);
    M.unclampPart(g, 'vslide');
    const r2 = inspectLathePart(g.parts.find((p) => p.id === b)!.wp, job);
    console.log('collet:', r2.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(r2.checks.find((c) => c.label === 'Keyway width')!.ok).toBe(true);
    expect(r2.checks.find((c) => c.label === 'Keyway depth')!.ok).toBe(true);
    expect(M.unmountVSlide(g)).toBeNull();
  });

  it('the mill: M1–M4 by indicator converge, and then a long keyway the slide couldn’t hold passes', () => {
    const g = G.newGame('mill-b'); g.lathe.seized = false; g.cash = 2000;
    for (const id of ['mill', 'endmills', 'dti']) expect(G.buyItem(g, id)).toBeNull();
    const m = g.mill!;
    // M1: take up in steps, easing off if it binds
    for (let i = 0; i < 20 && !m.nutsDone; i++) { const msg = M.adjustTableNuts(g, m.cond.bx > 0.12 ? 0.1 : 0.02); if (msg) M.adjustTableNuts(g, -0.02); }
    expect(m.nutsDone).toBe(true);
    M.millGibs(g);
    // M3 / M4: read, move by the reading, read again
    for (let i = 0; i < 12 && !m.tramDone; i++) { M.readTram(g); M.nudgeHead(g, m.tramRead!); }
    for (let i = 0; i < 12 && !m.viseDone; i++) { M.readVise(g); M.tapVise(g, m.viseRead!); }
    expect(m.tramDone && m.viseDone).toBe(true);

    const job = keyed(140, 20);
    expect(jobReach(g, job).features.find((f) => f.kind === 'keyway')!.status).not.toBe('no');
    const a = shaft(g, 140, 20);
    expect(M.clampPart(g, 'vslide', a, false)).toMatch(/Bolt the vertical slide/);
    expect(M.clampPart(g, 'mill', a, false)).toBeNull();
    keyway(g, 'mill', 10, 5, 2.8, 5, 30, 1.4);
    // measure it in the vise, the way the customer will
    g.jobs.push({ ...job, status: 'active' });
    g.instruments.push('mic-0-1');
    M.millWheel(g, 'mill', 'z', 5 / 0.0254);
    const read = (inst: string, what: Parameters<typeof M.millMeasure>[3], u: number, u2?: number) => {
      const r = M.millMeasure(g, 'mill', inst, what, u, u2);
      if (typeof r === 'string') throw new Error(r);
      return r.reading;
    };
    const width = read('calipers', 'slot-width', 17).mm;
    const under = read('mic-0-1', 'under-slot', 17).mm;
    const near = read('calipers', 'wall-near', 17).mm, far = read('calipers', 'wall-far', 17).mm;
    const sweep = read('dti', 'floor-sweep', 10, 25);
    const key = M.tryKey(g, 'mill');
    console.log('readings', { width, under, near, far, off: (near - far) / 2, sweep: sweep.text, key });
    expect(Math.abs(width - 5.01)).toBeLessThan(0.07);          // calipers inside jaws, a narrow slot
    expect(Math.abs(20 - under - 2.83)).toBeLessThan(0.03);      // the micrometer: depth to a few µm
    expect(Math.abs((near - far) / 2)).toBeLessThan(0.06);
    expect(key).toMatch(/pushes in|slides in/);
    // the cutter down in the slot: no room for an instrument
    M.millWheel(g, 'mill', 'z', -7 / 0.0254);
    expect(M.millMeasure(g, 'mill', 'calipers', 'slot-width', 17)).toMatch(/Wind the cutter up/);
    M.millWheel(g, 'mill', 'z', 6 / 0.0254);
    M.unclampPart(g, 'mill');
    const wpa = g.parts.find((p) => p.id === a)!.wp;
    const r = inspectLathePart(wpa, job);
    console.log('mill:', r.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(r.checks.filter((c) => c.label.startsWith('Keyway')).every((c) => c.ok)).toBe(true);
  });
});

describe('the milling demo shop', () => {
  it('has the kit, the parts and the jobs, and each part fits where its job says', async () => {
    const { millDemo } = await import('../src/game/demo');
    const g = millDemo();
    expect(g.hasVSlide && g.hasMill && g.kit?.includes('endmills')).toBe(true);
    expect(g.mills?.mill).toBeTruthy();
    expect(g.jobs.filter((j) => j.status === 'active').length).toBe(6);
    expect(M.mountVSlide(g)).toBeNull();
    expect(M.clampPart(g, 'vslide', 'demo-shaft-60', false)).toBeNull();
    expect(M.clampPart(g, 'mill', 'demo-shaft-140', false)).toBeNull();
    for (const j of g.jobs) expect(jobReach(g, j).ever).not.toBe('no');
  });
});

describe('the first-keyway guide', () => {
  it('walks a player through the demo’s keyway, step by step, to a part the customer passes', async () => {
    const { millDemo } = await import('../src/game/demo');
    const { activeGuide, advanceCoach } = await import('../src/game/tutorial');
    const g = millDemo();
    const step = () => { advanceCoach(g, null); const a = activeGuide(g); return a ? a.guide.steps[a.idx].id : g.flags.kwStep; };
    const seen: (string | number | boolean)[] = [step()];
    const note = () => { const s = step(); if (seen[seen.length - 1] !== s) seen.push(s); };
    expect(activeGuide(g)!.guide.id).toBe('keyway');
    g.jobs.find((j) => j.id === 'demo-keyed')!; // the keyed job on hand
    M.mountVSlide(g); note();
    M.clampPart(g, 'vslide', 'demo-shaft-60', false); note();
    G.buyItem(g, 'collet');
    M.millSetTool(g, 'vslide', 'em-5'); note();
    // the rest as the guide says it: the same moves as the machinist's keyway above
    const st = () => g.mills!.vslide!.st;
    const per = (a: Axis) => MILL_DEFS.vslide.axes[a].mmPerGrad;
    const wind = (a: Axis, mm: number) => { M.millWheel(g, 'vslide', a, mm / per(a)); note(); };
    const dial = (a: Axis) => st()[a].s - st()[a].zero;
    const toFromBelow = (a: Axis, mm: number) => { wind(a, mm - 0.5 - dial(a)); wind(a, 0.5); };
    M.millSpindle(g, 'vslide', true);
    wind('x', 17.5 - toolPos(st()).u); wind('z', -(toolPos(st()).w + 3));
    M.millTouchOff(g, 'vslide', 'y'); M.millZeroDial(g, 'vslide', 'y'); note();
    wind('y', -1); wind('z', 15 - toolPos(st()).w);
    toFromBelow('y', 12.5); note();
    M.millTouchOff(g, 'vslide', 'z'); M.millZeroDial(g, 'vslide', 'z'); note();
    wind('z', 2); wind('x', -(toolPos(st()).u + 5.5)); wind('z', -4);
    M.millTouchOff(g, 'vslide', 'x'); M.millZeroDial(g, 'vslide', 'x'); note();
    wind('z', 6);
    for (const d of [0.5, 1, 1.5, 2, 2.5, 2.82]) {
      toFromBelow('x', 10);
      wind('z', -d + 0.5 - dial('z')); wind('z', -0.5);
      wind('x', 20); wind('z', 3);
    }
    M.millSpindle(g, 'vslide', false); wind('z', 6);
    expect(typeof M.millMeasure(g, 'vslide', 'calipers', 'under-slot', 17)).not.toBe('string'); note();
    M.tryKey(g, 'vslide'); note();
    M.unclampPart(g, 'vslide'); note();
    console.log('guide steps:', seen.join(' → '));
    expect(seen).toEqual(['setup', 'clamp', 'cutter', 'side', 'centre', 'top', 'end', 'start', 'cut', 'measure', 'key', 'out', 'done']);
    const r = inspectLathePart(g.parts.find((p) => p.id === 'demo-shaft-60')!.wp, g.jobs.find((j) => j.id === 'demo-keyed')!);
    console.log(r.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(r.checks.filter((c) => c.label.startsWith('Keyway')).every((c) => c.ok)).toBe(true);
  });
});
