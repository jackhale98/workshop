/**
 * game/reach — can this shop make that drawing? An estimate, per feature, of the band the shop can hold
 * (the larger of what it can measure and what the machine and setup put into the part), and, when it falls
 * short, which single upgrade would close the gap: a restoration, an instrument, a chuck, shop tooling, a gear.
 *
 * It is a planning estimate, not the sim: the terms are fitted so the arc's key jobs come out "in reach" or
 * "a stretch" at the point the story offers them [BAL]. The upgrades are tried one at a time on a copy of the
 * shop's view, so "what blocks it" is always a thing you can go and do.
 */
import { INSTRUMENTS } from '../content/equipment';
import { BEARING_GOOD, type MetricTrain } from '../sim/lathe';
import { leadError, studOf, type Feature, type Job } from './jobs';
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
}

export function shopView(g: GameState): ShopView {
  const c = g.lathe.sim?.cond;
  const cs = g.tooling?.['carriage-stop'];
  return {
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
  };
}

/* ---------------- upgrades: one thing you can go and do ---------------- */

export type Where = 'restore' | 'market' | 'tooling' | 'project';
export interface Upgrade { id: string; label: string; where: Where; price?: number; /** done first, if it isn't */ after?: string; open: (g: GameState, v: ShopView) => boolean; apply: (v: ShopView) => void }

const instrumentUpgrade = (id: string, price: number): Upgrade => ({
  id, label: `Buy the ${INSTRUMENTS[id].name.replace(/ \(.*\)$/, '').replace(/^\w/, (x) => x.toLowerCase())}`, where: 'market', price,
  open: (_g, v) => !v.instruments.has(id), apply: (v) => { v.instruments.add(id); },
});

export const UPGRADES: Upgrade[] = [
  { id: 'cross-nut', label: 'R1: make a new cross-slide nut', where: 'restore', open: (g) => !g.lathe.nutInstalled, apply: (v) => { v.backlash = 0.05; } },
  { id: 'gib', label: 'R2: adjust the cross-slide gib', where: 'restore', open: (_g, v) => !v.gibOk, apply: (v) => { v.gibOk = true; } },
  { id: 'tail-stud', label: 'R3: a new tailstock clamp stud (your first thread)', where: 'restore', open: (_g, v) => !v.tailLocked, apply: (v) => { v.tailLocked = true; v.threads = true; } },
  { id: 'tailstock', label: 'R4: line the tailstock up with the spindle', where: 'restore', after: 'tail-stud', open: (_g, v) => !v.tailAligned, apply: (v) => { v.tailLocked = true; v.threads = true; v.tailAligned = true; } },
  { id: 'bearings', label: 'R5: take up the headstock bearings', where: 'restore', open: (_g, v) => v.bearing > 0.02, apply: (v) => { v.bearing = BEARING_GOOD; } },
  instrumentUpgrade('mic-0-1', 60),
  instrumentUpgrade('mic-25-50', 70),
  instrumentUpgrade('tele-gauge', 30),
  instrumentUpgrade('dti', 70),
  instrumentUpgrade('dial-ind', 35),
  { id: 'fourjaw', label: 'Buy the four-jaw chuck', where: 'market', price: 120, open: (_g, v) => !v.fourJaw, apply: (v) => { v.fourJaw = true; } },
  { id: 'carriage-stop', label: 'Make a carriage stop', where: 'tooling', open: (_g, v) => v.stopRepeat == null, apply: (v) => { v.stopRepeat = 0.006; } },
  {
    id: 'gear127', label: 'Make the 127-tooth conversion gear', where: 'project',
    open: (g, v) => !!g.flags.metricStory && v.metricTrain !== '127', apply: (v) => { v.metricTrain = '127'; },
  },
];

/* ---------------- the estimate ---------------- */

interface Term { label: string; mm: number }
export interface Hold { mm: number; /** the biggest single thing in it */ top: string; terms: Term[] }
const NONE: Hold = { mm: Infinity, top: '', terms: [] };
const hold = (terms: Term[], measure?: Term): Hold => {
  const process = terms.reduce((a, t) => a + t.mm, 0);
  const all = measure ? [...terms, measure] : terms;
  const top = all.reduce((a, t) => (t.mm > a.mm ? t : a), { label: '', mm: -1 });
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
    { label: 'setting the dial (you)', mm: 0.008 },
    { label: 'cross-slide backlash', mm: 0.1 * v.backlash },
    { label: 'the slack gib', mm: v.gibOk ? 0 : 0.006 },
    { label: 'loose headstock bearings', mm: 0.15 * Math.max(0, v.bearing - BEARING_GOOD) },
  ];
  if (!supported) {
    t.push({ label: 'headstock taper', mm: 2 * v.misalign * Lf });
    t.push({ label: 'the work springing away (no tailstock)', mm: 0.0002 * slender ** 3 });
  } else {
    // once R4's test cut is done, the tailstock is set to whatever the headstock does too: what's left is the residual
    t.push(v.tailAligned ? { label: 'tailstock set-over (what R4 left)', mm: 0.004 } : { label: 'the tailstock off centre', mm: 2 * v.misalign * Lf + (2 * v.tailOff * Lf) / out });
    t.push({ label: 'the work springing between centres', mm: 0.000006 * slender ** 3 });
  }
  return t;
}

/** The band the shop can hold on one feature, mm (a total band for sizes; TIR for runout; the error for a lead). */
export function featureHold(v: ShopView, job: Pick<Job, 'features' | 'qty'>, f: Feature): Hold {
  const sh = partShape(job);
  switch (f.kind) {
    case 'od': case 'id': {
      const Lf = f.span ? f.span[1] - f.span[0] : Math.max(1, f.s1 - f.s0);
      const m = measureTerm(v, f.kind, f.nominal);
      if (!m) return NONE;
      const opts: Hold[] = [];
      if (sh.slender <= SPINDLE_GUARD) opts.push(hold(turnTerms(v, Lf, sh.slender, sh.out, false), m));
      if (v.tailLocked && f.kind === 'od') opts.push(hold(turnTerms(v, Lf, sh.slender, sh.out, true), m));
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
      if (v.tailLocked) opts.push(hold([{ label: 'centre holes and the dog', mm: 0.008 }, brg]));
      return opts.reduce((a, b) => (b.mm < a.mm ? b : a), NONE);
    }
    case 'ecc': {
      if (!v.fourJaw) return NONE;
      const ind = f.ref === 'body' ? measureTerm(v, 'runout', 0) : (v.instruments.has('dial-ind') || f.nominal <= 0.45 ? measureTerm(v, 'runout', 0) : undefined);
      if (!ind) return NONE;
      return hold([{ label: 'setting the throw on the indicator', mm: 2 * ind.mm + 0.01 }]);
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
  }
}

export type Reach = 'ok' | 'stretch' | 'no';
/** How far past the need the hold is, as a ratio: ≤1 in reach, ≤1.5 a stretch (care, spring passes, luck). */
const STRETCH = 1.5;
const statusOf = (r: number): Reach => (r <= 1 + 1e-9 ? 'ok' : r <= STRETCH ? 'stretch' : 'no');

export interface FeatureReach { label: string; need: number; can: number; ratio: number; status: Reach; top: string; kind: Feature['kind'] }
export interface WayUp { /** one upgrade, or a few that only work together */ steps: Upgrade[]; /** the job's worst ratio with these done */ ratio: number; status: Reach }
export interface JobReach { status: Reach; ratio: number; features: FeatureReach[]; ways: WayUp[]; /** with every upgrade there is: can it be done at all? */ ever: Reach }

/** Lexicographic: fewer features the shop can't do at all, then the worst ratio among the rest. */
function score(v: ShopView, job: Pick<Job, 'features' | 'qty'>): [number, number] {
  const r = ratioFor(v, job);
  const inf = r.features.filter((f) => !isFinite(f.ratio)).length;
  return [inf, r.features.filter((f) => isFinite(f.ratio)).reduce((a, f) => Math.max(a, f.ratio), 0)];
}
const better = (a: [number, number], b: [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1] * 0.97);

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

const cloneView = (v: ShopView): ShopView => ({ ...v, instruments: new Set(v.instruments) });

export function jobReach(g: GameState, job: Pick<Job, 'features' | 'qty'>): JobReach {
  const v = shopView(g);
  const now = ratioFor(v, job);
  const open = UPGRADES.filter((u) => u.open(g, v));
  const ways: WayUp[] = [];
  if (now.ratio > 1) {
    const s0 = score(v, job);
    for (const u of open) {
      const w = cloneView(v); u.apply(w);
      if (better(score(w, job), s0)) { const r = ratioFor(w, job).ratio; ways.push({ steps: [u], ratio: r, status: statusOf(r) }); }
    }
    ways.sort((a, b) => a.ratio - b.ratio || (a.steps[0].price ?? 0) - (b.steps[0].price ?? 0));
    // nothing alone gets there: the shortest run of upgrades that does, taking the best next one each time
    if (!ways.length || ways[0].status === 'no') {
      const w = cloneView(v), steps: Upgrade[] = [];
      let cur = s0;
      for (let k = 0; k < 4 && statusOf(ratioFor(w, job).ratio) !== 'ok'; k++) {
        let pickU: Upgrade | null = null, pickS = cur;
        for (const u of open) {
          if (steps.includes(u)) continue;
          const t = cloneView(w); u.apply(t);
          const sc = score(t, job);
          if (better(sc, pickS)) { pickU = u; pickS = sc; }
        }
        if (!pickU) break;
        pickU.apply(w); steps.push(pickU); cur = pickS;
      }
      const r = ratioFor(w, job).ratio;
      if (steps.length > 1 && statusOf(r) !== 'no') ways.unshift({ steps, ratio: r, status: statusOf(r) });
    }
  }
  const all = cloneView(v); for (const u of open) u.apply(all);
  return { status: statusOf(now.ratio), ratio: now.ratio, features: now.features, ways, ever: statusOf(ratioFor(all, job).ratio) };
}

/** The best the shop could hold on a feature now, and with everything there is to do done. For pitching a tolerance. */
export function holdNowAndBest(g: GameState, job: Pick<Job, 'features' | 'qty'>, f: Feature) {
  const v = shopView(g);
  const all = cloneView(v); for (const u of UPGRADES) if (u.open(g, v)) u.apply(all);
  return { now: featureHold(v, job, f).mm, best: featureHold(all, job, f).mm };
}

export const REACH_WORDS: Record<Reach, string> = { ok: 'in reach', stretch: 'a stretch', no: 'out of reach' };
