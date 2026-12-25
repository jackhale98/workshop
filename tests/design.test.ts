/** The design bench: draw a tool, make it, and what you made sets what the lathe can do — and which jobs it can take. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import * as D from '../src/game/design';
import { step, type ManualInput } from '../src/sim/manual';
import { barCollision, toolById, toolCompliance, toolX, toolZ, tool, type LatheState } from '../src/sim/lathe';
import { grooveAt, inspectLathePart, type Feature, type Job } from '../src/game/jobs';
import { jobReach, reachWith } from '../src/game/reach';
import { generateJob } from '../src/game/jobgen';
import { makeRoundStock, zoneStats, type Workpiece } from '../src/sim/workpiece';
import { migrate, envelope } from '../src/persistence/save';
import { makeRng } from '../src/core/rng';
import { TOOLING } from '../src/game/tooling';

const GR = 0.0254, DT = 1 / 60;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });
type Cmd = Parameters<typeof G.latheCmd>[1];

function shop(seed: string) {
  const g = G.newGame(seed); G.freeLathe(g); g.flags.tutStep = 'off'; g.cash = 1000;
  g.lathe.tailLocked = true; g.lathe.tailAligned = true;
  Object.assign(g.lathe.sim!.cond, { gib: 0.78, backlashX: 0.05, tailLocks: true, tailOff: 0, misalign: 2e-5, bearing: 0.012 });
  g.lathe.sim!.x.b = 0.05; g.lathe.gibAdjusted = true; g.lathe.nutInstalled = true;
  for (const i of ['mic-0-1', 'tele-gauge', 'dti']) g.instruments.push(i);
  return g;
}
const S = (g: G.GameState) => g.lathe.sim!;
const at = (st: LatheState, z: number, k: 'outer' | 'inner' = 'outer') => st.wp![k].r[Math.floor(z / 0.05)];
const job = (features: Feature[], materialId = 'steel-1018'): Job => ({ id: 'j', customer: 'makerspace', title: 't', brief: '', kind: 'lathe', qty: 1, materialId, units: 'metric', features, pay: 0, refHours: 1, offeredDay: 1, deadlineDay: 9, status: 'active' });
/** A part with this profile ([length from the end, Ø]…), as if it had been turned. */
function part(id: string, mat: string, steps: [number, number][], setup = 1): Workpiece {
  const L = steps.reduce((a, s) => a + s[0], 0);
  const w = makeRoundStock({ id, materialId: mat, dia: Math.max(...steps.map((s) => s[1])) + 1, stickout: L, gripLength: 0, chuckE: 0, setup });
  let s = 0, k = 0;
  for (let i = w.n - 1; i >= 0; i--) {
    const from = w.zEnd - (i + 0.5) * 0.05; if (from < 0) continue;
    while (k < steps.length - 1 && from > s + steps[k][0]) { s += steps[k][0]; k++; }
    w.outer.r[i] = steps[k][1] / 2; w.outer.pass[i] = 1; w.outer.ra[i] = 1.2;
  }
  return w;
}
const put = (g: G.GameState, w: Workpiece) => { g.parts.push({ id: w.id, label: w.id, materialId: w.materialId, wp: w, madeDay: g.day, tapped: false }); return w.id; };
const draw = (g: G.GameState, kind: D.DesignKind, p: Record<string, number>, mat?: string) => { const d = D.drawUp(g, kind, p, mat); if (typeof d === 'string') throw new Error(d); return d; };
/** Make a bar the quick way for tests that aren't about turning it. */
function makeBar(g: G.GameState, p: Record<string, number>) {
  const d = draw(g, 'bar', p);
  expect(D.fitDesign(g, d.id, put(g, part(`b${d.mark}`, 'steel-1018', [[d.p.reach, d.p.neck], [45, D.shankFor(d.p.neck) - 0.03]])))).toBeNull();
  return d;
}
/** Grind to size the careful way. */
function grind(g: G.GameState, d: D.Design) {
  expect(D.startGrind(g, d.id)).toBeNull();
  for (let i = 0; i < 80 && d.grind!.left > 0.012; i++) {
    const gr = d.grind!;
    if (gr.temp > 250) D.grindStroke(g, d.id, 'dip');
    D.grindStroke(g, d.id, gr.left > 0.55 ? 'coarse' : gr.left > 0.16 ? 'fine' : 'stone');
  }
  while (d.grind!.keen < 0.99) D.grindStroke(g, d.id, 'stone');
  expect(D.finishGrind(g, d.id)).toBeNull();
}

describe('a boring bar of your own', () => {
  it('is turned to its drawing on the lathe, and what you turned is the bar you get', () => {
    const g = shop('bar1');
    const d = draw(g, 'bar', { neck: 11, reach: 30, nose: 0.2 });
    expect(D.designJob(d)!.features.map((f) => f.kind)).toEqual(['od', 'od', 'length']);
    // ½ in bar, 76 out: face, turn the neck 30 long, part off at 75
    const L = (c: Cmd) => G.latheCmd(g, c);
    expect(G.chuckStock(g, 'stk-steel-half', 82)).toBeNull();
    L({ kind: 'spindle', rpm: 760, on: true });
    L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 20 }); L({ kind: 'face' }); L({ kind: 'zero', axis: 'z' });
    L({ kind: 'jogZ', delta: -2 }); L({ kind: 'touchOff', axis: 'x' });
    const pass = (n: number) => { L({ kind: 'jogZ', delta: S(g).wp!.zEnd + 2 - toolZ(S(g)) }); L({ kind: 'dial', axis: 'x', grads: n }); L({ kind: 'feedZ', to: -30 }); L({ kind: 'dial', axis: 'x', grads: -60 }); L({ kind: 'jogZ', delta: S(g).wp!.zEnd + 2 - toolZ(S(g)) }); L({ kind: 'dial', axis: 'x', grads: 60 }); };
    for (let i = 0; i < 12; i++) { const over = at(S(g), S(g).wp!.zEnd - 15) - 5.5; if (over < 0.02) break; pass(Math.max(1, Math.min(15, Math.floor((over / GR) * 0.9)))); }
    L({ kind: 'tool', toolId: 'parting' }); L({ kind: 'spindle', rpm: 270, on: true });
    L({ kind: 'jogZ', delta: S(g).wp!.zEnd - 75 - 2 - toolZ(S(g)) }); L({ kind: 'partOff', partId: 'mybar' });
    L({ kind: 'spindle', rpm: 270, on: false });
    const v = D.judgeDesign(d, g.parts.find((p) => p.id === 'mybar')!.wp);
    expect(v.notes).toEqual([]);
    expect(D.fitDesign(g, d.id, 'mybar')).toBeNull();
    expect(d.status).toBe('made');
    expect(d.made!.dims.neck).toBeGreaterThan(10.9); expect(d.made!.dims.neck).toBeLessThan(11.1);
    expect(g.tools).toContain(d.id);
    expect(toolById(S(g), d.id).diameter).toBe(d.made!.dims.neck);
    expect(g.parts.some((p) => p.id === 'mybar')).toBe(false);
  });

  it('bores deep where the old bar chatters: no chatter, and a truer hole', () => {
    const run = (own: boolean) => {
      const g = shop('deep');
      const id = own ? makeBar(g, { neck: 13, reach: 48, nose: 0.2 }).id : 'hss-boring';
      g.stock.push({ id: 'st', materialId: 'steel-1018', shape: 'round', dia: 25.4, length: 100, label: 'bar' });
      expect(G.chuckStock(g, 'st', 60)).toBeNull();
      // an open hole Ø15.8, 45 deep, to be bored to 16
      const w = S(g).wp!; for (let i = Math.floor(15 / 0.05); i < w.n; i++) w.inner.r[i] = 7.9;
      const L = (c: Cmd) => G.latheCmd(g, c);
      L({ kind: 'tool', toolId: id }); L({ kind: 'spindle', rpm: 450, on: true }); L({ kind: 'feed', idx: 1 });
      L({ kind: 'dial', axis: 'x', grads: -(8 - toolX(S(g))) / GR });
      let chatter = false;
      const ev = L({ kind: 'feedZ', to: 16 - S(g).zZero }).events;
      for (const e of ev) if (e.type === 'cut') chatter = e.summary.chatter;
      const crash = ev.find((e) => e.type === 'crash');
      expect(crash && 'message' in crash ? crash.message : '').toBe('');
      const z = zoneStats(S(g).wp!, 2, 42, 'id')!;
      return { chatter, miss: 16 - z.mean, ra: z.raMax };
    };
    const old = run(false), mine = run(true);
    expect(old.chatter).toBe(true); expect(mine.chatter).toBe(false);
    expect(mine.miss).toBeLessThan(old.miss);
    expect(mine.ra).toBeLessThan(old.ra / 2);
  });

  it('goes only as deep as its neck, and only into a hole it fits', () => {
    const g = shop('fits'), d = makeBar(g, { neck: 6, reach: 20, nose: 0.2 });
    const st = S(g); st.toolId = d.id;
    const w = part('w', 'brass-360', [[50, 20]]); w.inner.r.fill(4); st.wp = w;   // Ø8 through
    expect(barCollision(st, w, 35, 4.02)).toBeNull();
    expect(barCollision(st, w, 20, 4.02)).toMatch(/as deep as this bar goes/);
    st.toolId = 'hss-boring';
    expect(barCollision(st, w, 35, 4.02)).toMatch(/8 mm bar/);
  });

  it('a well-made one is stiffer than a rough one of the same size, and brass gives twice as much', () => {
    const w = part('w', 'steel-1018', [[50, 25]]);
    const give = (k: number, mat = 'steel-1018') => {
      const g = shop('q'), st = S(g), id = 'own-bar-9';
      st.own = { [id]: D.toolOf({ id, kind: 'bar', mark: 9, name: 'b', mat, p: {}, made: { day: 1, k, dims: { neck: 10, reach: 40, nose: 0.2 } } })! }; st.toolId = id;
      return toolCompliance(st, w, 10);
    };
    expect(give(0.1)).toBeLessThan(give(0.9));
    expect(give(0.5, 'brass-360')).toBeGreaterThan(1.7 * give(0.5));
  });
});

describe('ground tools', () => {
  it('a blade is ground to width by coarse, fine and stone, and cuts a circlip groove the parting blade can’t', () => {
    const g = shop('clip');
    const d = draw(g, 'groover', { w: 1.1, deep: 2.5 }); grind(g, d);
    expect(g.blanks).toBe(1);
    expect(Math.abs(d.made!.dims.w - 1.1)).toBeLessThan(0.04);
    const J = job([
      { kind: 'od', label: 'Pin Ø', s0: 5.2, s1: 28, nominal: 12, plus: 0.02, minus: 0.05 },
      { kind: 'groove', label: 'Groove', s: 3, w: 1.1, wPlus: 0.14, nominal: 11.5, plus: 0, minus: 0.1, pos: 0.2 }]);
    const cut = (toolId: string, width: number) => {
      S(g).wp = part('pin', 'steel-1018', [[30, 12]]); S(g).wp!.jawZ = 0;
      const L = (c: Cmd) => G.latheCmd(g, c);
      L({ kind: 'tool', toolId }); L({ kind: 'spindle', rpm: 450, on: true });
      // the blade's left edge goes to where the groove's far side is
      L({ kind: 'jogZ', delta: 30 - 3 - width - 0.02 - toolZ(S(g)) });
      for (let i = 0; i < 4000 && at(S(g), 30 - 3.55) > 5.725; i++) step(S(g), { ...idle(), dCross: 0.12 }, DT);
      for (let i = 0; i < 60; i++) step(S(g), { ...idle(), dCross: -3 }, DT);
      L({ kind: 'spindle', rpm: 450, on: false });
      return inspectLathePart(S(g).wp!, J);
    };
    const r = cut(d.id, d.made!.dims.w);
    expect(r.checks.filter((c) => !c.ok).map((c) => `${c.label} ${c.actual}`)).toEqual([]);
    const bad = cut('parting', 2);
    expect(bad.checks.find((c) => c.label === 'Groove width')!.ok).toBe(false);
  });

  it('pressing on without dipping it burns the edge; ground back past the blue it’s good again', () => {
    const g = shop('burn'), d = draw(g, 'groover', { w: 1.1, deep: 3 });
    D.startGrind(g, d.id);
    const said = [1, 2, 3].map(() => D.grindStroke(g, d.id, 'coarse'));
    expect(said.some((s) => s?.includes('blue'))).toBe(true);
    expect(d.grind!.burnt).toBeGreaterThan(0);
    const other = structuredClone(g), o = D.designById(other, d.id)!;
    D.finishGrind(other, d.id);
    expect(toolById(S(other), o.id).own!.life).toBeLessThan(0.5);
    D.grindStroke(g, d.id, 'dip'); D.grindStroke(g, d.id, 'fine'); D.grindStroke(g, d.id, 'dip'); D.grindStroke(g, d.id, 'fine');
    expect(d.grind!.burnt).toBe(0);
  });

  it('a big nose finishes finer and pushes harder; a silly blade is refused, and a thin one snaps when it chatters', () => {
    const g = shop('nose');
    const big = D.toolOf(draw(g, 'bit', { nose: 1.2, rake: 14 }))!, small = D.toolOf(draw(g, 'bit', { nose: 0.2, rake: 14 }))!;
    expect(big.own!.push).toBeGreaterThan(1.4); expect(small.own!.push).toBeLessThan(0.9);
    const run = (nose: number) => {
      const h = shop('nose2'), d = draw(h, 'bit', { nose, rake: 14 }); grind(h, d);
      G.chuckStock(h, 'stk-steel-2', 45);
      const L = (c: Cmd) => G.latheCmd(h, c);
      L({ kind: 'tool', toolId: d.id }); L({ kind: 'spindle', rpm: 450, on: true }); L({ kind: 'feed', idx: 2 }); L({ kind: 'lube', mode: 'oil' });
      L({ kind: 'jogZ', delta: -6 }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'jogZ', delta: 9 }); L({ kind: 'dial', axis: 'x', grads: 6 }); L({ kind: 'jogZ', delta: 0 });
      return L({ kind: 'feedZ', to: S(h).wp!.zEnd - 25 - S(h).zZero }).events.flatMap((e) => (e.type === 'cut' ? [e.summary.ra] : []))[0];
    };
    expect(run(1.2)).toBeLessThan(run(0.2) * 0.75);
    expect(D.drawUp(g, 'groover', { w: 0.7, deep: 12 })).toMatch(/snap/);
    const n = g.blanks; g.blanks = 0;
    expect(D.startGrind(g, draw(g, 'bit', {}).id)).toMatch(/blank/);
    g.blanks = n; g.cash = 100;
    expect(G.buyItem(g, 'hss-blank')).toBeNull(); expect(g.blanks).toBe(n + 1);
  });
});

describe('fittings', () => {
  it('a travelling steady keeps a slim spindle from coming out a barrel', () => {
    const run = (steady: boolean) => {
      const g = shop('slim');
      if (steady) {
        const d = draw(g, 'rest', { d: 9, len: 29 });
        expect(D.fitDesign(g, d.id, put(g, part('f', 'bronze-932', [[39, 8.98]])))).toBeNull();
        expect(D.mountDesign(g, 'rest', d.id)).toBeNull();
      }
      const L = (c: Cmd) => G.latheCmd(g, c);
      S(g).wp = part('sp', 'steel-1018', [[150, 8.4]]); const w = S(g).wp!; w.jawZ = 0;
      // a centre in the end holds it
      S(g).tail.centre = { seated: true }; S(g).tail.tip = w.zEnd - 3;
      L({ kind: 'spindle', rpm: 760, on: true }); L({ kind: 'feed', idx: 1 });
      L({ kind: 'jogZ', delta: w.zEnd - 1 - toolZ(S(g)) }); L({ kind: 'dial', axis: 'x', grads: (toolX(S(g)) - 4.0) / GR });
      L({ kind: 'jogZ', delta: 3 });
      L({ kind: 'feedZ', to: 8 - S(g).zZero });
      const z = zoneStats(S(g).wp!, 14, 138, 'od')!;
      return z.max - z.min;
    };
    const bare = run(false), held = run(true);
    expect(bare).toBeGreaterThan(0.02);
    expect(held).toBeLessThan(bare / 2);
  });

  it('a solid block stiffens every cut, but a short one won’t reach thin work by the tailstock', () => {
    const g = shop('blk'), d = draw(g, 'block', { w: 22, out: 10 });
    d.made = { day: 1, k: 0.4, dims: { ...d.p } }; d.status = 'made';
    const st = S(g), w = part('x', 'steel-1018', [[60, 12]]); st.wp = w;
    const before = toolCompliance(st, w, 30);
    expect(D.mountDesign(g, 'block', d.id)).toBeNull();
    expect(toolCompliance(S(g), w, 30)).toBeLessThan(before / 1.8);
    S(g).tail.centre = { seated: true }; S(g).tail.tip = w.zEnd - 3;
    expect(barCollision(S(g), w, w.zEnd - 2, 5.9)).toMatch(/hit the tailstock/);
    expect(barCollision(S(g), w, w.zEnd - 30, 5.9)).toBeNull();
    expect(D.mountDesign(g, 'block', null)).toBeNull();
    expect(barCollision(S(g), w, w.zEnd - 2, 5.9)).toBeNull();
  });

  it('bored work goes on your own mandrel if one fits it', () => {
    const g = shop('man'), d = draw(g, 'mandrel', { bore: 18, body: 40 });
    d.made = { day: 1, k: 0.2, dims: { ...d.p, dia: 17.99, diaMax: 18.01, tir: 0.006 } }; d.status = 'made';
    const ring = part('ring', 'steel-1018', [[20, 24]]); ring.inner.r.fill(9);
    put(g, ring);
    expect(G.mountChuck(g, 'centres')).toBeNull();
    expect(G.chuckPart(g, 'ring', false, 0)).toBeNull();
    expect(S(g).onMandrel?.dia).toBe(17.99);
    expect(d.uses).toBe(1);
  });
});

describe('the ready drawings', () => {
  const have = (g: G.GameState, id: 'big-dial' | 'bore-gauge' | 'test-bar' | 'soft-jaws', k: number) => { Object.assign(g.tooling[id], { made: true, how: 'drawing', q: { k } }); G.applyTooling(g, id); };
  const pin = (nominal: number, L: number, band: number) => job([{ kind: 'od', label: 'Seat', s0: 1, s1: L - 1, nominal, plus: band / 2, minus: band / 2 }, { kind: 'length', label: 'Length', nominal: L, plus: 0.2, minus: 0.2 }]);
  const bush = job([{ kind: 'od', label: 'O', s0: 1, s1: 14, nominal: 20, plus: 0.05, minus: 0.05 }, { kind: 'id', label: 'Bore', s0: 1, s1: 14, nominal: 12, plus: 0.018, minus: 0 }, { kind: 'length', label: 'Length', nominal: 15, plus: 0.1, minus: 0.1 }]);
  const coupling = job([{ kind: 'od', label: 'A', s0: 1, s1: 9, nominal: 16, plus: 0, minus: 0.05, span: [0, 10] }, { kind: 'od', label: 'B', s0: 17, s1: 25, nominal: 16, plus: 0, minus: 0.05, span: [16, 26] }, { kind: 'id', label: 'Bore', s0: 1, s1: 25, nominal: 11, plus: 0.1, minus: 0 }, { kind: 'tir', label: 'A on B', s0: 1, s1: 9, r0: 17, r1: 25, max: 0.02 }, { kind: 'length', label: 'Length', nominal: 26, plus: 0.2, minus: 0.2 }]);

  it('each one tightens what the shop can hold, and the reach panel sends you to it', () => {
    const cases = [['big-dial', pin(12, 20, 0.0135)], ['test-bar', pin(20, 110, 0.0165)], ['bore-gauge', bush], ['soft-jaws', coupling]] as const;
    for (const [id, j] of cases) {
      const g = shop('ready'); g.hasMill = true;
      const before = jobReach(g, j);
      expect(before.status, id).not.toBe('ok');
      expect(before.ways.some((w) => w.steps.some((s) => s.id === id)), `${id}: ${before.ways.map((w) => w.steps.map((s) => s.id).join('+'))}`).toBe(true);
      have(g, id, 0.3);
      expect(jobReach(g, j).ratio, id).toBeLessThan(before.ratio);
      expect(jobReach(g, j).status, id).toBe('ok');
    }
  });

  it('they set real numbers: the taper, the three-jaw, what the bore gauge reads', () => {
    const g = shop('real'), c = S(g).cond; c.misalign = 1.2e-4; c.chuckTir = 0.09; c.tailOff = 0.02;
    have(g, 'test-bar', 0.2); expect(S(g).cond.misalign).toBeLessThan(1.5e-5); expect(S(g).cond.tailOff).toBeLessThan(0.003);
    have(g, 'soft-jaws', 0.2); expect(S(g).cond.chuckTir).toBeLessThan(0.01);
    have(g, 'bore-gauge', 0.2); expect(g.instruments).toContain('bore-gauge');
    const w = part('b', 'steel-1018', [[20, 25]]); w.inner.r.fill(6.004); g.parts.push({ id: 'b', label: 'b', materialId: 'steel-1018', wp: w, madeDay: 1, tapped: false });
    const miss = (id: string) => { let m = 0; for (let i = 0; i < 40; i++) { const r = G.measureOnLathe(g, id, { kind: 'id', s: 10 }, g.parts[0]); if (typeof r !== 'string') m = Math.max(m, Math.abs(r.mm - 12.008)); } return m; };
    expect(miss('bore-gauge')).toBeLessThan(0.014);
  });

  it('a test bar has to be parallel and true itself, or it can’t show you anything', () => {
    const g = shop('tb'), t = TOOLING['test-bar'];
    const bar = part('tb', 'steel-1018', [[130, 20]]);
    for (const end of [0, bar.n - 1]) for (let i = 0; i < 60; i++) { const k = end ? Math.floor(bar.zEnd / 0.05) - 1 - i : i; bar.inner.r[k] = Math.max(0, 1.8 - i * 0.05 * 0.577); }
    bar.centreAt = { start: [0, 0], end: [0, 0] };
    expect(t.judge(bar).notes).toEqual([]);
    for (let i = 0; i < bar.n; i++) bar.outer.r[i] = 10 + (i / bar.n) * 0.03;
    expect(t.judge(bar).notes.join()).toMatch(/fatter one end/);
    g.lathe.tailAligned = false; g.parts.push({ id: 'tb', label: 'tb', materialId: 'steel-1018', wp: bar, madeDay: 1, tapped: false });
    expect(G.fitTooling(g, 'test-bar', 'tb')).toMatch(/R4/);
  });

  it('the shop’s own tool drawings can be made as they are', () => {
    const g = shop('plans');
    for (const pl of D.PLANS) {
      const d = D.takePlan(g, pl.id); if (typeof d === 'string') throw new Error(d);
      expect(d.p, pl.id).toEqual(pl.p); expect(D.designNotes(d).filter((n) => n.stop)).toEqual([]);
      expect(D.designLines(g, d).length).toBeGreaterThan(1);
    }
    const again = D.takePlan(g, 'steady'); expect(typeof again !== 'string' && again.name).toBe('Travelling steady (2)');
  });
});

describe('new work for new tools', () => {
  const sleeve = job([{ kind: 'od', label: 'O', s0: 2, s1: 48, nominal: 24, plus: 0, minus: 0.1 }, { kind: 'id', label: 'Bore', s0: 2, s1: 48, nominal: 16, plus: 0.05, minus: 0 }, { kind: 'length', label: 'Length', nominal: 50, plus: 0.2, minus: 0.2 }]);
  const guide = job([{ kind: 'od', label: 'O', s0: 2, s1: 18, nominal: 15, plus: 0.05, minus: 0.05 }, { kind: 'id', label: 'Bore', s0: 2, s1: 18, nominal: 8, plus: 0.05, minus: 0 }, { kind: 'length', label: 'Length', nominal: 20, plus: 0.1, minus: 0.1 }], 'bronze-932');
  const slim = job([{ kind: 'od', label: 'Spindle', s0: 4, s1: 136, nominal: 7, plus: 0, minus: 0.03 }, { kind: 'length', label: 'Length', nominal: 140, plus: 0.5, minus: 0.5 }]);
  const clip = job([{ kind: 'od', label: 'Pin', s0: 6, s1: 28, nominal: 12, plus: 0, minus: 0.06 }, { kind: 'groove', label: 'Groove', s: 3, w: 1.1, wPlus: 0.14, nominal: 11.5, plus: 0, minus: 0.1, pos: 0.2 }, { kind: 'length', label: 'Length', nominal: 30, plus: 0.2, minus: 0.2 }]);

  it('a deep bore, a small one, a slim spindle and a circlip groove are past the inherited tools, and each says what to design', () => {
    const g = shop('reach');
    for (const [j, kind] of [[sleeve, 'bar'], [guide, 'bar'], [slim, 'rest'], [clip, 'groover']] as const) {
      const r = jobReach(g, j);
      expect(r.status, kind).not.toBe('ok');
      expect(r.ways.some((w) => w.steps.length === 1 && w.steps[0].design === kind), `${kind}: ${r.ways.map((w) => w.steps.map((s) => s.id).join('+'))}`).toBe(true);
      // drawn to suit the job, it closes the gap; and made, the shop has it
      const d = draw(g, kind, D.suggest(kind, j.features));
      expect(D.designNotes(d).filter((n) => n.stop)).toEqual([]);
      const w = reachWith(g, j, d);
      expect(w.thenRatio, kind).toBeLessThan(w.nowRatio);
      expect(w.then, `${kind} ${w.thenRatio}`).toBe('ok');
      d.made = { day: 1, k: 0.4, dims: { ...d.p, keen: 0.9, soft: 0 } }; d.status = 'made';
      expect(jobReach(g, j).status, kind).toBe('ok');
      d.status = 'away'; expect(jobReach(g, j).status, kind).not.toBe('ok');
    }
  });

  it('the board brings that work in, always with a way to get there', () => {
    const g = shop('board');
    g.jobs.push({ ...job([]), id: 'r', customer: 'restorer' });
    const NEW = ['coupling', 'grooved', 'guide', 'roller', 'seat', 'sleeve', 'spindle'];
    const seen = new Set<string>(), rng = makeRng('board');
    for (let i = 0; i < 300; i++) {
      const j = generateJob(g, rng, 5), a = j.gen!.arch;
      if (!NEW.includes(a)) continue;
      const r = jobReach(g, j);
      if (r.status !== 'ok') { expect(r.ways.length, j.title).toBeGreaterThan(0); if (r.ways.some((w) => w.steps.some((s) => s.where === 'design' || s.where === 'tooling'))) seen.add(a); }
    }
    expect(NEW.filter((a) => !seen.has(a))).toEqual([]);
  });

  it('a groove is found where it is, and measured across its floor', () => {
    const w = part('g', 'steel-1018', [[3, 12], [1.1, 11.46], [20, 12]]);
    const m = grooveAt(w, 3, 1.1)!;
    expect(m.width).toBeCloseTo(1.1, 1); expect(m.dia).toBeCloseTo(11.46, 2); expect(m.from).toBeCloseTo(3, 1);
    expect(grooveAt(part('p', 'steel-1018', [[24, 12]]), 3, 1.1)).toBeNull();
  });
});

describe('the drawer', () => {
  it('marks go up, a made one can be put away and got out, drawings can be torn up, and it all survives a save', () => {
    const g = shop('drawer'), a = makeBar(g, { neck: 10, reach: 30 }), b = draw(g, 'bar', { neck: 12, reach: 30 });
    expect([a.mark, b.mark]).toEqual([1, 2]);
    S(g).toolId = a.id;
    expect(D.putAway(g, a.id, true)).toMatch(/tool post/);
    S(g).toolId = 'hss-rh';
    expect(D.putAway(g, a.id, true)).toBeNull(); expect(g.tools).not.toContain(a.id);
    expect(D.putAway(g, a.id, false)).toBeNull(); expect(g.tools).toContain(a.id);
    D.renameDesign(g, a.id, 'Old faithful'); expect(toolById(S(g), a.id).name).toBe('Old faithful');
    expect(D.tearUp(g, a.id)).not.toBeNull(); expect(D.tearUp(g, b.id)).toBeNull();
    const back = migrate(JSON.parse(JSON.stringify(envelope(g)))).game;
    expect(toolById(back.lathe.sim, a.id).kind).toBe('boring');
    back.lathe.sim!.toolId = a.id; expect(tool(back.lathe.sim!).diameter).toBeCloseTo(10, 2);
    // an older save gets an empty drawer and two blanks
    const old = JSON.parse(JSON.stringify(envelope(G.newGame('old')))); old.saveVersion = 12; delete old.game.designs; delete old.game.blanks;
    const up = migrate(old).game; expect(up.designs).toEqual([]); expect(up.blanks).toBe(2);
  });
});
