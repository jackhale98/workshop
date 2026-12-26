/**
 * game/reach — can this shop make that drawing? An estimate, per feature, of the band the shop can hold
 * (the larger of what it can measure and what the machine and setup put into the part), and, when it falls
 * short, which single upgrade would close the gap: a restoration, an instrument, a chuck, shop tooling, a gear.
 *
 * It is a planning estimate, not the sim: the terms are fitted so the arc's key jobs come out "in reach" or
 * "a stretch" at the point the story offers them [BAL]. The upgrades are tried one at a time on a copy of the
 * shop's view, so "what blocks it" is always a thing you can go and do.
 */
import { DRILLS, INSTRUMENTS } from '../content/equipment';
import { barCompliance, BEARING_GOOD, toolById, type MetricTrain } from '../sim/lathe';
import { secondMoment } from '../sim/physics';
import { leadError, studOf, type Feature, type Job } from './jobs';
import type { MillCond } from '../sim/mill';
import { blockOf, inService, mandrelOf, restOf, toolOf, type Design, type DesignKind } from './design';
import { barAlign, dialSet, dividingSigma, softTir } from './tooling';
import type { GameState } from './state';

/** What the estimate needs to know about the shop. */
export interface ShopView {
  backlash: number;
  gibOk: boolean;
  bearing: number;
  misalign: number;
  chuckTir: number;
  tailOff: number;
  tailLocked: boolean;
  tailAligned: boolean;
  instruments: Set<string>;
  fourJaw: boolean;
  /** has cut a thread that fits its nut (R3 teaches it) */
  threads: boolean;
  metricTrain: MetricTrain | null;
  /** the carriage stop's repeatability, 1σ mm, if one's made */
  stopRepeat: number | null;
  /** milling: the vertical slide, end mills, a collet chuck, an edge finder; the mill (as it is, or as one would come) */
  vslide: boolean; endmills: boolean; collet: boolean; edge: boolean; colletBlock: boolean;
  /** the dividing head's 1σ on a division, degrees (null: none) */
  dividing: number | null;
  millOwned: boolean; mill: MillCond;
  /** boring bars: how fat, how deep they go (null: as deep as you slide them out), and how much they spring at a depth, mm/N */
  bars: { d: number; deep: number | null; give: (depth: number) => number }[];
  /** grooving blades narrower than the parting blade */
  blades: { w: number; deep: number }[];
  /** a travelling steady, a solid tool block */
  rest: { k: number; lo: number; hi: number } | null; block: number;
  mandrels: { dia: number; diaMax: number; tir: number }[];
  /** the ready drawings: how closely the cross-slide sets (mm on Ø), whether the lathe's been lined up to a test bar */
  dial: number; testBar: boolean;
  /** your own design still to make: whatever would suit the job */
  design: Set<DesignKind>;
}

/** A sensible bar for a hole, before it's designed: as fat as goes in, as long as it's deep. */
const barFor = (bore: number, depth: number) => { const d = Math.min(15, Math.floor((bore - 1.6) * 2) / 2); return { d, deep: depth + 2, give: () => (1.15 * (depth + 11) ** 3) / (3 * 200000 * secondMoment(d)) }; };

/** A small used mill as it comes, for planning before there is one. [BAL] */
const TYPICAL_MILL: MillCond = { bx: 0.35, by: 0.22, bz: 0.08, stiff: 4000, runout: 0.004, tram: 0.0035, skew: 0.004 };

export function shopView(g: GameState): ShopView {
  const c = g.lathe.sim?.cond;
  const cs = g.tooling?.['carriage-stop'];
  const v: ShopView = {
    backlash: c?.backlashX ?? 0.38,
    gibOk: !!g.lathe.gibAdjusted,
    bearing: c?.bearing ?? BEARING_GOOD,
    misalign: c?.misalign ?? 1.2e-4,
    chuckTir: c?.chuckTir ?? 0.08,
    tailOff: Math.abs(c?.tailOff ?? 0.11),
    tailLocked: !!g.lathe.tailLocked,
    tailAligned: !!g.lathe.tailAligned,
    instruments: new Set(g.instruments),
    fourJaw: !!g.hasFourJaw,
    threads: !!(g.lathe.tailLocked || g.flags.thNutGood),
    metricTrain: c?.metricTrain ?? null,
    stopRepeat: cs?.made ? cs.q.repeat ?? 0.01 : null,
    vslide: !!g.hasVSlide, endmills: !!g.kit?.includes('endmills'), collet: !!g.kit?.includes('collet'), edge: !!g.kit?.includes('edgefinder'), colletBlock: !!g.kit?.includes('colletblock'), dividing: dividingSigma(g.tooling ?? ({} as never)),
    millOwned: !!g.hasMill, mill: { ...(g.mill?.cond ?? TYPICAL_MILL) },
    bars: [{ d: 8, deep: null, give: (z) => barCompliance(OLD_BAR, z) }], blades: [{ w: 2, deep: 99 }], rest: null, block: 1, design: new Set(),
    mandrels: g.tooling?.mandrel?.made ? [{ dia: g.tooling.mandrel.q.dia ?? 15.86, diaMax: g.tooling.mandrel.q.diaMax ?? 15.88, tir: g.tooling.mandrel.q.tir ?? 0.05 }] : [],
    dial: g.tooling?.['big-dial']?.made ? dialSet(g.tooling['big-dial'].q.k) : 0.006, testBar: !!g.tooling?.['test-bar']?.made,
  };
  for (const d of inService(g)) addDesign(v, d);
  return v;
}
const OLD_BAR = toolById(null, 'hss-boring');

/** Put one of the player's own tools into the estimate (made, or as drawn: "what if"). */
export function addDesign(v: ShopView, d: Pick<Design, 'id' | 'kind' | 'p' | 'mat' | 'name' | 'mark' | 'made'>) {
  if (d.kind === 'bar') { const t = toolOf(d)!; v.bars = [...v.bars, { d: t.diameter!, deep: t.own!.out! - 6, give: (z) => barCompliance(t, z) }]; }
  if (d.kind === 'groover') { const t = toolOf(d)!; v.blades = [...v.blades, { w: t.width!, deep: t.own!.deep! }]; }
  if (d.kind === 'rest') { const r = restOf(d); if (!v.rest || r.lo < v.rest.lo) v.rest = r; }
  if (d.kind === 'block') v.block = Math.max(v.block, blockOf(d).k);
  if (d.kind === 'mandrel') v.mandrels = [...v.mandrels, mandrelOf(d)];
}

/* ---------------- upgrades: one thing you can go and do ---------------- */

export type Where = 'restore' | 'market' | 'tooling' | 'project' | 'mill' | 'design';
export interface Upgrade { id: string; label: string; where: Where; /** a tool of the player's own, to be drawn to suit */ design?: DesignKind; price?: number; /** the kinds of feature it makes any difference to */ helps: Feature['kind'][]; /** done first, if it isn't */ after?: string; open: (g: GameState, v: ShopView) => boolean; apply: (v: ShopView) => void }

const TURNED: Feature['kind'][] = ['od', 'id', 'groove'];
const MILLED: Feature['kind'][] = ['keyway', 'flat', 'xhole', 'flats', 'holes'];
const AXES: Feature['kind'][] = ['tir', 'ecc'];
const instrumentUpgrade = (id: string, price: number): Upgrade => ({
  id, helps: id === 'tele-gauge' ? ['id'] : id === 'dti' || id === 'dial-ind' ? AXES : ['od', 'groove', ...MILLED], label: `Buy the ${INSTRUMENTS[id].name.replace(/ \(.*\)$/, '').replace(/^\w/, (x) => x.toLowerCase())}`, where: 'market', price,
  open: (_g, v) => !v.instruments.has(id), apply: (v) => { v.instruments.add(id); },
});

const ownTool = (kind: DesignKind, helps: Feature['kind'][], label: string): Upgrade => ({
  id: `own-${kind}`, helps, label, where: 'design', design: kind,
  open: (g, v) => !g.lathe.seized && !v.design.has(kind), apply: (v) => { v.design.add(kind); },
});

export const UPGRADES: Upgrade[] = [
  { id: 'cross-nut', helps: [...TURNED, ...MILLED], label: 'R1: make a new cross-slide nut', where: 'restore', open: (g) => !g.lathe.nutInstalled, apply: (v) => { v.backlash = 0.05; } },
  { id: 'gib', helps: [...TURNED, ...MILLED], label: 'R2: adjust the cross-slide gib', where: 'restore', open: (_g, v) => !v.gibOk, apply: (v) => { v.gibOk = true; } },
  { id: 'tail-stud', helps: ['od', 'tir', 'thread'], label: 'R3: a new tailstock clamp stud (your first thread)', where: 'restore', open: (_g, v) => !v.tailLocked, apply: (v) => { v.tailLocked = true; v.threads = true; } },
  { id: 'tailstock', helps: ['od'], label: 'R4: line the tailstock up with the spindle', where: 'restore', after: 'tail-stud', open: (_g, v) => !v.tailAligned, apply: (v) => { v.tailLocked = true; v.threads = true; v.tailAligned = true; } },
  { id: 'bearings', helps: [...TURNED, ...AXES], label: 'R5: take up the headstock bearings', where: 'restore', open: (_g, v) => v.bearing > 0.02, apply: (v) => { v.bearing = BEARING_GOOD; } },
  instrumentUpgrade('mic-0-1', 60),
  instrumentUpgrade('mic-25-50', 70),
  instrumentUpgrade('tele-gauge', 30),
  instrumentUpgrade('dti', 70),
  instrumentUpgrade('dial-ind', 35),
  { id: 'fourjaw', helps: AXES, label: 'Buy the four-jaw chuck', where: 'market', price: 120, open: (_g, v) => !v.fourJaw, apply: (v) => { v.fourJaw = true; } },
  { id: 'carriage-stop', helps: ['length'], label: 'Make a carriage stop', where: 'tooling', open: (_g, v) => v.stopRepeat == null, apply: (v) => { v.stopRepeat = 0.006; } },
  { id: 'vslide', helps: MILLED, label: 'Buy the vertical slide', where: 'market', price: 95, open: (_g, v) => !v.vslide, apply: (v) => { v.vslide = true; } },
  { id: 'endmills', helps: MILLED, label: 'Buy a set of end mills', where: 'market', price: 35, open: (_g, v) => !v.endmills, apply: (v) => { v.endmills = true; } },
  { id: 'collet', helps: MILLED, label: 'Buy a collet chuck for the lathe', where: 'market', price: 60, open: (_g, v) => !v.collet, apply: (v) => { v.collet = true; } },
  { id: 'edgefinder', helps: MILLED, label: 'Buy an edge finder', where: 'market', price: 25, open: (_g, v) => !v.edge, apply: (v) => { v.edge = true; } },
  { id: 'colletblock', helps: ['flats'], label: 'Buy square and hex collet blocks', where: 'market', price: 45, open: (_g, v) => !v.colletBlock, apply: (v) => { v.colletBlock = true; } },
  {
    id: 'dividinghead', helps: ['flats'], label: 'Make the dividing head (a spindle on the lathe, a body on the mill)', where: 'tooling',
    open: (_g, v) => v.dividing == null, apply: (v) => { v.dividing = 0.02; v.millOwned = true; },
  },
  { id: 'mill', helps: MILLED, label: 'Buy the vertical mill', where: 'market', price: 420, open: (_g, v) => !v.millOwned, apply: (v) => { v.millOwned = true; } },
  { id: 'm1', helps: MILLED, label: 'M1: take up the mill’s table nuts', where: 'mill', open: (g) => !g.mill?.nutsDone, apply: (v) => { v.mill.bx = 0.04; v.mill.by = 0.03; } },
  { id: 'm2', helps: MILLED, label: 'M2: adjust the mill’s gibs', where: 'mill', open: (g) => !g.mill?.gibDone, apply: (v) => { v.mill.stiff = 9000; } },
  { id: 'm3', helps: MILLED, label: 'M3: tram the mill’s head', where: 'mill', open: (g) => !g.mill?.tramDone, apply: (v) => { v.mill.tram = 0.0001; } },
  { id: 'm4', helps: MILLED, label: 'M4: square the mill’s vise', where: 'mill', open: (g) => !g.mill?.viseDone, apply: (v) => { v.mill.skew = 0.0001; } },
  ownTool('bar', ['id'], 'Design and make a boring bar to suit the hole'),
  ownTool('groover', ['groove'], 'Design and grind a grooving tool to suit'),
  ownTool('rest', ['od'], 'Design and make a travelling steady'),
  ownTool('mandrel', ['tir'], 'Design and make a mandrel to suit its bore'),
  { id: 'big-dial', helps: TURNED, label: 'Make the big cross-slide dial', where: 'tooling', open: (g, v) => !g.lathe.seized && v.dial > 0.005, apply: (v) => { v.dial = dialSet(0.5); } },
  { id: 'bore-gauge', helps: ['id'], label: 'Make a bore gauge (for your test indicator)', where: 'tooling', after: 'dti', open: (_g, v) => !v.instruments.has('bore-gauge'), apply: (v) => { v.instruments.add('dti'); v.instruments.add('bore-gauge'); } },
  { id: 'test-bar', helps: ['od', 'id'], label: 'Make a test bar and line the lathe up to it', where: 'tooling', after: 'tailstock', open: (_g, v) => !v.testBar, apply: (v) => { v.testBar = true; v.misalign = Math.min(v.misalign, barAlign(0.5)); v.tailLocked = v.threads = v.tailAligned = true; } },
  { id: 'soft-jaws', helps: AXES, label: 'Make soft jaws for the three-jaw (on the mill)', where: 'tooling', open: (_g, v) => (v.millOwned || v.vslide) && v.chuckTir > softTir(1), apply: (v) => { v.chuckTir = Math.min(v.chuckTir, softTir(0.5)); } },
  {
    id: 'gear127', helps: ['thread'], label: 'Make the 127-tooth conversion gear', where: 'project',
    open: (g, v) => !!g.flags.metricStory && v.metricTrain !== '127', apply: (v) => { v.metricTrain = '127'; },
  },
];

/* ---------------- the estimate ---------------- */

interface Term { label: string; mm: number; /** not the machine: how finely you can tell what you've got */ eye?: boolean }
export interface Hold { mm: number; /** what's most in the way: the biggest of the machine's errors, or the measuring if that's the limit */ top: string; terms: Term[] }
const NONE: Hold = { mm: Infinity, top: '', terms: [] };
const hold = (terms: Term[], measure?: Term): Hold => {
  const process = terms.reduce((a, t) => a + t.mm, 0);
  const all = measure ? [...terms, { ...measure, eye: true }] : terms;
  const top = terms.reduce((a, t) => (t.mm > a.mm ? t : a), { label: '', mm: -1 });
  return { mm: Math.max(process, measure?.mm ?? 0), top: measure && measure.mm >= process ? measure.label : top.label, terms: all };
};

/** The best owned instrument for this kind of reading at this size: its uncertainty, 3σ + bias, mm. */
function measureTerm(v: ShopView, kind: 'od' | 'id' | 'length' | 'runout', dia: number): Term | undefined {
  let best: Term | undefined;
  for (const id of v.instruments) {
    const i = INSTRUMENTS[id]; if (!i || !i.measures.includes(kind)) continue;
    if (kind !== 'runout' && kind !== 'length' && (dia < i.range[0] || dia > i.range[1])) continue;
    const u = 3 * i.sigmaMm + i.biasRangeMm;
    if (!best || u < best.mm) best = { label: `what the ${i.name.replace(/ \(.*\)$/, '').toLowerCase()} can tell you`, mm: u };
  }
  return best;
}

/** The part as a whole: how long, how thin, how far it sticks out of the chuck. */
export function partShape(job: Pick<Job, 'features'>) {
  const len = job.features.find((f) => f.kind === 'length')?.nominal ?? 30;
  // how stiff it is: a stepped part by its length-weighted diameter, else its smallest
  let dMin = Infinity, wsum = 0, w = 0;
  for (const f of job.features) {
    if (f.kind === 'od') { dMin = Math.min(dMin, f.nominal); if (f.span) { wsum += f.nominal * (f.span[1] - f.span[0]); w += f.span[1] - f.span[0]; } }
    if (f.kind === 'thread') dMin = Math.min(dMin, studOf(f).major[1] - 1.3 * (25.4 / studOf(f).tpi));
  }
  if (!isFinite(dMin)) dMin = 20;
  const dEff = w > 0 ? Math.max(dMin, wsum / w) : dMin;
  const out = len + 5;
  return { len, dMin, out, slender: out / dEff };
}

const SPINDLE_GUARD = 12; // the sim stops the spindle on unsupported work past this L/D

/** Turning a diameter: the terms a setup puts into it. */
function turnTerms(v: ShopView, Lf: number, slender: number, out: number, supported: boolean): Term[] {
  const t: Term[] = [
    { label: 'setting the dial (you)', mm: v.dial },
    { label: 'the tool post giving', mm: 0.002 / v.block },
    { label: 'cross-slide backlash', mm: 0.1 * v.backlash },
    { label: 'the slack gib', mm: v.gibOk ? 0 : 0.006 },
    { label: 'loose headstock bearings', mm: 0.15 * Math.max(0, v.bearing - BEARING_GOOD) },
  ];
  if (!supported) {
    t.push({ label: 'headstock taper', mm: 2 * v.misalign * Lf });
    t.push({ label: 'the work springing away (no tailstock)', mm: 0.0002 * slender ** 3 });
  } else {
    // once R4's test cut is done, the tailstock is set to whatever the headstock does too: what's left is the residual
    t.push(v.tailAligned ? { label: 'tailstock set-over (what R4 left)', mm: v.testBar ? 0.0015 : 0.004 } : { label: 'the tailstock off centre', mm: 2 * v.misalign * Lf + (2 * v.tailOff * Lf) / out });
    t.push({ label: 'the work springing between centres', mm: 0.000006 * slender ** 3 * steadyFactor(v, out / slender, out) });
  }
  return t;
}

/** How much of the spring is left with a steady behind the tool, for work this thick and long. */
function steadyFactor(v: ShopView, dia: number, out: number): number {
  const r = v.rest && dia >= v.rest.lo && dia <= v.rest.hi ? v.rest.k : v.design.has('rest') ? 6000 : 0;
  return 1 / (1 + (r * out ** 3) / (48 * 200000 * secondMoment(dia)));
}

/** What the boring bar adds to a bore of this size and depth, and which one does it (null: none goes in). */
function boreTerm(v: ShopView, bore: number, depth: number): Term | null {
  const all = [...v.bars, ...(v.design.has('bar') && bore >= 5.6 ? [barFor(bore, depth)] : [])].filter((b) => bore >= b.d + 1.5 && (b.deep == null || b.deep >= depth));
  if (!all.length) return null;
  // the old bar's spring in an ordinary shallow bore is in the machine's own numbers already
  const give = Math.min(...all.map((b) => b.give(depth)));
  return { label: 'the boring bar springing', mm: 40 * Math.max(0, give - 3.4e-4) };
}
/** A drill that leaves this hole as it comes: size, near enough. */
const drillFor = (f: { nominal: number; plus: number; minus: number }) => DRILLS.find((d) => !d.centre && d.dia + 0.06 >= f.nominal - f.minus && d.dia + 0.1 <= f.nominal + f.plus);

/** The band the shop can hold on one feature, mm (a total band for sizes; TIR for runout; the error for a lead). */
export function featureHold(v: ShopView, job: Pick<Job, 'features' | 'qty'>, f: Feature): Hold {
  const sh = partShape(job);
  switch (f.kind) {
    case 'od': case 'id': {
      const Lf = f.span ? f.span[1] - f.span[0] : Math.max(1, f.s1 - f.s0);
      const m = measureTerm(v, f.kind, f.nominal);
      if (!m) return NONE;
      const opts: Hold[] = [];
      if (f.kind === 'id') {
        const bar = boreTerm(v, f.nominal, sh.len);
        if (bar) opts.push(hold([...turnTerms(v, Lf, Math.min(sh.slender, SPINDLE_GUARD), sh.out, false), bar], m));
        else if (drillFor(f)) opts.push(hold([{ label: 'the drill’s own size', mm: 0.08 }], m));
        return sh.slender <= SPINDLE_GUARD ? opts[0] ?? NONE : NONE;
      }
      if (sh.slender <= SPINDLE_GUARD) opts.push(hold(turnTerms(v, Lf, sh.slender, sh.out, false), m));
      if (v.tailLocked) opts.push(hold(turnTerms(v, Lf, sh.slender, sh.out, true), m));
      return opts.reduce((a, b) => (b.mm < a.mm ? b : a), NONE);
    }
    case 'length': {
      const m = measureTerm(v, 'length', f.nominal);
      if (!m) return NONE;
      const part = job.qty > 1
        ? (v.stopRepeat != null ? { label: 'the carriage stop', mm: 6 * v.stopRepeat } : { label: 'parting each one off by the readout', mm: 0.08 })
        : { label: 'parting off to the readout', mm: 0.04 };
      return hold([part], m);
    }
    case 'tir': {
      // two diameters turned with the work end for end
      const brg = { label: 'loose headstock bearings', mm: 0.5 * Math.max(0, v.bearing - BEARING_GOOD) };
      const opts: Hold[] = [hold([{ label: 'the three-jaw’s run-out on re-chucking', mm: v.chuckTir + 0.005 }, brg])];
      const ind = measureTerm(v, 'runout', 0);
      if (v.fourJaw && ind) opts.push(hold([{ label: 'dialling it in, in the four-jaw', mm: 2 * ind.mm + 0.004 }, brg]));
      // a bored part has no centre holes left: it takes a mandrel its bore fits
      const bore = job.features.find((x) => x.kind === 'id') as { nominal: number } | undefined;
      if (v.tailLocked && !bore) opts.push(hold([{ label: 'centre holes and the dog', mm: 0.008 }, brg]));
      if (v.tailLocked && bore) {
        const m = [...v.mandrels.filter((x) => bore.nominal >= x.dia - 0.02 && bore.nominal <= x.diaMax + 0.03), ...(v.design.has('mandrel') && bore.nominal >= 8 && bore.nominal <= 24 ? [{ tir: 0.01 }] : [])].sort((a, b) => a.tir - b.tir)[0];
        if (m) opts.push(hold([{ label: 'the mandrel’s own run-out', mm: m.tir + 0.006 }, brg]));
      }
      return opts.reduce((a, b) => (b.mm < a.mm ? b : a), NONE);
    }
    case 'ecc': {
      if (!v.fourJaw) return NONE;
      const ind = f.ref === 'body' ? measureTerm(v, 'runout', 0) : (v.instruments.has('dial-ind') || f.nominal <= 0.45 ? measureTerm(v, 'runout', 0) : undefined);
      if (!ind) return NONE;
      return hold([{ label: 'setting the throw on the indicator', mm: 2 * ind.mm + 0.01 }]);
    }
    case 'keyway': case 'flat': case 'xhole': case 'flats': case 'holes': return millHold(v, job, f, sh);
    case 'groove': {
      const od = Math.max(...job.features.map((x) => (x.kind === 'od' ? x.nominal : 0)), f.nominal);
      const need = (od - f.nominal) / 2;
      if (!v.design.has('groover') && !v.blades.some((b) => b.w <= f.w + f.wPlus - 0.01 && b.deep >= need)) return NONE;
      const m = measureTerm(v, 'od', f.nominal);
      if (!m) return NONE;
      return hold([{ label: 'setting the dial (you)', mm: v.dial + 0.004 }, { label: 'cross-slide backlash', mm: 0.1 * v.backlash }, { label: 'the slack gib', mm: v.gibOk ? 0 : 0.006 }], m);
    }
    case 'thread': {
      const s = studOf(f);
      if (!v.threads) return NONE;
      if (s.metric && !v.metricTrain) return NONE;
      if (sh.slender > SPINDLE_GUARD && !v.tailLocked) return NONE;
      // a long thin thread unsupported comes out tapered and the nut binds
      if (sh.slender > 6 && !v.tailLocked) return NONE;
      const err = s.metric && v.metricTrain ? leadError(25.4 / (s.metric * (v.metricTrain === '127' ? 1 : 47 / 37 / 1.27)), s.metric, f.lead?.over ?? 100) : 0;
      return { mm: err, top: s.metric ? `the ${v.metricTrain} train’s lead` : 'the leadscrew', terms: [] };
    }
  }
}

/** What the drawing asks for, in the same terms as featureHold (null: nothing to hold, e.g. a thread with no lead check). */
export function featureNeed(f: Feature): number | null {
  switch (f.kind) {
    case 'od': case 'id': case 'length': case 'ecc': return f.plus + f.minus;
    case 'tir': return f.max;
    case 'thread': return f.lead ? f.lead.max : 1;
    case 'keyway': case 'flat': case 'flats': return f.plus + f.minus;
    case 'xhole': case 'holes': return 2 * f.pos;
    case 'groove': return f.plus + f.minus;
  }
}

/* ---------------- milling ---------------- */

/** The setups that could mill this part: the vertical slide (short parts) and the mill. */
function millSetups(v: ShopView, len: number, size: number) {
  const out: { name: string; c: MillCond }[] = [];
  if (v.vslide && len <= 90 && size <= 32) {
    out.push({ name: 'the vertical slide', c: { bx: v.backlash, by: 0.15, bz: 0.3, stiff: v.gibOk ? 1800 : 1300, runout: v.collet ? 0.004 : v.chuckTir / 2, tram: 0.0012, skew: 0.0008 } });
  }
  if (v.millOwned && len <= 220) out.push({ name: 'the mill', c: v.mill });
  return out;
}

function millHold(v: ShopView, job: Pick<Job, 'features' | 'qty'>, f: Extract<Feature, { kind: 'keyway' | 'flat' | 'xhole' | 'flats' | 'holes' }>, sh: ReturnType<typeof partShape>): Hold {
  const stock = (job as { stock?: Job['stock'] }).stock;
  const size = stock ? Math.max(stock.w, stock.t) : Math.max(...job.features.map((x) => (x.kind === 'od' ? x.nominal : 0)), 8);
  const touchSide = v.edge ? 0.005 : 0.02, touchTop = 0.02;
  let best: Hold = NONE;
  for (const { name, c } of millSetups(v, sh.len, size)) {
    let h: Hold;
    if (f.kind === 'holes') {
      const m = measureTerm(v, 'length', 20);
      h = hold([
        { label: v.edge ? 'finding the edges (edge finder)' : 'finding the edges with a paper', mm: 2 * touchSide },
        { label: `${name}’s slack`, mm: 0.2 * Math.max(c.bx, c.by) },
        { label: 'the drill finding its mark', mm: 0.016 },
      ], m);
    } else if (f.kind === 'xhole') {
      // centre drilled first; positioned off the end of the part
      const m = measureTerm(v, 'length', f.s);
      h = hold([
        { label: 'touching off the end', mm: 2 * touchSide },
        { label: `${name}’s long-travel slack`, mm: 0.2 * c.bx },
        { label: 'the drill finding its mark', mm: 0.016 },
      ], m);
    } else {
      if (!v.endmills) continue;
      const runout = { label: name === 'the vertical slide' && !v.collet ? 'the end mill running out in the three-jaw' : 'the end mill’s run-out', mm: 2 * c.runout + 0.01 };
      const spring = { label: `${name} springing under the cut`, mm: 30 / c.stiff };
      if (f.kind === 'flats') {
        // the size across each pair, and how true the faces are to each other: the worst of the two
        const sizeH = hold([
          { label: 'touching off the top', mm: touchTop },
          { label: `${name}’s knee slack`, mm: 0.1 * c.bz },
          { label: name === 'the mill' ? 'the mill’s head out of tram' : 'the slide not square to the spindle', mm: Math.abs(c.tram) * size },
          { label: `${name} springing under the cut`, mm: 15 / c.stiff },
        ], measureTerm(v, 'od', f.nominal));
        const onHead = name === 'the mill' && v.dividing != null && !stock;
        const block = v.colletBlock && (f.n === 4 || f.n === 6);
        const sigma = stock ? 0.1 : onHead ? v.dividing! : block ? 0.03 : f.n === 4 ? 0.3 : 1.5;
        const angH: Hold = { mm: 4 * sigma, top: stock ? 'the block against the fixed jaw' : onHead ? 'the dividing head' : block ? 'the collet block' : f.n === 4 ? 'setting each quarter with a try-square' : 'setting each division by eye', terms: [] };
        const rs = [sizeH.mm / (f.plus + f.minus), angH.mm / (2 * f.ang)];
        h = rs[0] >= rs[1] ? { ...sizeH, mm: rs[0] * (f.plus + f.minus) } : { ...angH, mm: rs[1] * (f.plus + f.minus) };
      } else if (f.kind === 'flat') {
        const m = measureTerm(v, 'od', f.nominal);
        h = hold([
          { label: 'touching off the top', mm: touchTop },
          { label: `${name}’s knee slack`, mm: 0.1 * c.bz },
          { label: name === 'the mill' ? 'the mill’s head out of tram' : 'the slide not square to the spindle', mm: Math.abs(c.tram) * size },
          { label: `${name} springing under the cut`, mm: 15 / c.stiff },
        ], m);
      } else {
        // a keyway: width from the cutter, depth from the top, centre from the side touch — the worst of the three
        const len = f.s1 - f.s0;
        const width = hold([runout, spring, { label: name === 'the mill' ? 'the vise not square: the slot wanders wider' : 'the work not square to the slide', mm: Math.abs(c.skew) * len }]);
        const depth = hold([
          { label: 'touching off the top', mm: touchTop },
          { label: `${name}’s depth slack`, mm: 0.1 * c.bz },
          { label: `${name} springing under the cut`, mm: 15 / c.stiff },
          { label: 'the cutter tilted (tram)', mm: Math.abs(c.tram) * f.nominal },
        ], measureTerm(v, 'length', f.depth));
        const centre = hold([
          { label: v.edge ? 'finding the side (edge finder)' : 'finding the side with a paper', mm: 2 * touchSide },
          { label: `${name}’s cross slack`, mm: 0.2 * c.by },
          { label: name === 'the mill' ? 'the vise not square to the table' : 'the work not square to the slide', mm: Math.abs(c.skew) * len },
        ]);
        const rs = [width.mm / (f.plus + f.minus), depth.mm / (f.dPlus + f.dMinus), centre.mm / (2 * f.sym)];
        const k = rs.indexOf(Math.max(...rs));
        const worst = [width, depth, centre][k];
        h = { mm: rs[k] * (f.plus + f.minus), top: worst.top, terms: worst.terms };
      }
    }
    if (h.mm < best.mm) best = h;
  }
  return best;
}

export type Reach = 'ok' | 'stretch' | 'no';
/** How far past the need the hold is, as a ratio: ≤1 in reach, ≤1.5 a stretch (care, spring passes, luck). */
const STRETCH = 1.5;
const statusOf = (r: number): Reach => (r <= 1 + 1e-9 ? 'ok' : r <= STRETCH ? 'stretch' : 'no');

export interface FeatureReach { label: string; need: number; can: number; ratio: number; status: Reach; top: string; kind: Feature['kind'] }
export interface WayUp { /** one upgrade, or a few that only work together */ steps: Upgrade[]; /** that feature's ratio with these done */ ratio: number; status: Reach; /** the feature it helps */ for: string }
export interface JobReach { status: Reach; ratio: number; features: FeatureReach[]; ways: WayUp[]; /** with every upgrade there is: can it be done at all? */ ever: Reach }

function ratioFor(v: ShopView, job: Pick<Job, 'features' | 'qty'>) {
  const out: FeatureReach[] = [];
  for (const f of job.features) {
    const need = featureNeed(f); if (need == null) continue;
    const h = featureHold(v, job, f);
    const ratio = h.mm / Math.max(need, 1e-6);
    out.push({ label: f.label, need, can: h.mm, ratio, status: statusOf(ratio), top: h.top, kind: f.kind });
  }
  return { features: out, ratio: out.reduce((a, x) => Math.max(a, x.ratio), 0) };
}

const cloneView = (v: ShopView): ShopView => ({ ...v, instruments: new Set(v.instruments), design: new Set(v.design), mill: { ...v.mill } });

/** The same job with one more tool of the player's own in the shop, as drawn or as made: for the design bench. */
export function reachWith(g: GameState, job: Pick<Job, 'features' | 'qty'>, d: Parameters<typeof addDesign>[1]) {
  const v = shopView(g), now = ratioFor(v, job);
  addDesign(v, d);
  const then = ratioFor(v, job);
  return { now: statusOf(now.ratio), then: statusOf(then.ratio), nowRatio: now.ratio, thenRatio: then.ratio };
}

export function jobReach(g: GameState, job: Pick<Job, 'features' | 'qty'>): JobReach {
  const v = shopView(g);
  const now = ratioFor(v, job);
  const open = UPGRADES.filter((u) => u.open(g, v));
  // what would fix each feature that's short, worst first: the single upgrades that help it, or the
  // smallest set (two or three) when nothing alone does
  const ways: WayUp[] = [];
  const short = now.features.map((f, i) => ({ f, i })).filter((x) => x.f.status !== 'ok').sort((a, b) => b.f.ratio - a.f.ratio);
  for (const { f, i } of short) {
    const useful = open.filter((u) => u.helps.includes(f.kind));
    const one = (w: ShopView) => ratioFor(w, job).features[i].ratio;
    const mine: WayUp[] = [];
    for (const u of useful) {
      const w = cloneView(v); u.apply(w);
      const r = one(w);
      if (r < f.ratio * 0.97) mine.push({ steps: [u], ratio: r, status: statusOf(r), for: f.label });
    }
    mine.sort((a, b) => a.ratio - b.ratio || (a.steps[0].price ?? 0) - (b.steps[0].price ?? 0));
    if (!mine.length || mine[0].status === 'no') {
      let found: WayUp | null = null;
      const sets = (n: number, from = 0): Upgrade[][] => (n === 0 ? [[]] : useful.slice(from).flatMap((u, j) => sets(n - 1, from + j + 1).map((rest) => [u, ...rest])));
      for (let n = 2; n <= 3 && !found; n++) {
        for (const steps of sets(n)) {
          const w = cloneView(v); for (const u of steps) u.apply(w);
          const r = one(w), st = statusOf(r);
          if (st === 'no') continue;
          if (!found || (st === 'ok' && found.status !== 'ok') || (st === found.status && r < found.ratio)) found = { steps, ratio: r, status: st, for: f.label };
        }
      }
      if (found) mine.unshift(found);
    }
    for (const w of mine.slice(0, 3)) if (!ways.some((x) => x.steps.map((u) => u.id).join() === w.steps.map((u) => u.id).join())) ways.push(w);
  }
  const all = cloneView(v); for (const u of open) u.apply(all);
  return { status: statusOf(now.ratio), ratio: now.ratio, features: now.features, ways, ever: statusOf(ratioFor(all, job).ratio) };
}

/** What the shop could hold on one feature with these done, mm. */
export function holdAfter(v: ShopView, job: Pick<Job, 'features' | 'qty'>, f: Feature, steps: Upgrade[]): number {
  const w = cloneView(v); for (const u of steps) u.apply(w);
  return featureHold(w, job, f).mm;
}

/** How the whole job would stand with these done, not just the feature they help. */
export function reachAfter(g: GameState, job: Pick<Job, 'features' | 'qty'>, steps: Upgrade[]): Reach {
  const v = shopView(g); for (const u of steps) u.apply(v);
  return statusOf(ratioFor(v, job).ratio);
}

/** The best the shop could hold on a feature now, and with everything there is to do done. For pitching a tolerance. */
export function holdNowAndBest(g: GameState, job: Pick<Job, 'features' | 'qty'>, f: Feature) {
  const v = shopView(g);
  const all = cloneView(v); for (const u of UPGRADES) if (u.open(g, v)) u.apply(all);
  return { now: featureHold(v, job, f).mm, best: featureHold(all, job, f).mm };
}

export const REACH_WORDS: Record<Reach, string> = { ok: 'in reach', stretch: 'a stretch', no: 'out of reach' };
