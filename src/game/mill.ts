/**
 * game/mill — milling in the shop: the vertical slide bolted on the Southfield's cross-slide (the end mill in
 * the three-jaw, or in a collet chuck), and later a small worn vertical mill of its own, with four
 * restorations (M1 table nuts, M2 gibs, M3 tram the head, M4 square the vise).
 *
 * A part comes out of the tray into the vise, is milled by handwheel (sim/mill), and goes back to the tray
 * carrying what the cutter left (wp.milled) for the customer to inspect.
 */
import { makeRng, normal, split, uniform } from '../core/rng';
import { DRILLS, INSTRUMENTS } from '../content/equipment';
import { instrumentBias, measure, type Reading } from '../sim/measure';
import { CUSTOMERS, type Feature } from './jobs';
import { clampWork, cutterClear, turnWork, flipRecord, holeOf, initMill, radiusAt, millTouch, millTruth, millTurn, millZero, setTool, MILL_DEFS, type MillMeasure, type Axis, type MillCond, type MillEvent, type MillKind, type MillRecord, type MillState, type MillTool, type MillWork } from '../sim/mill';
import { makeRoundStock, zoneStats, type Workpiece } from '../sim/workpiece';
import { log, note, rngFor, spend, type GameState, type PartItem } from './state';
import { startKeywayGuide } from './keywayGuide';
import { dividingSigma } from './tooling';
import { bill } from './money';

export interface MillSetup { st: MillState; item: PartItem | null; flip: boolean }
/** The mill's own state in the career: as bought, and what's been done to it. */
export interface MillMachine {
  cond: MillCond;
  nutsDone?: boolean; gibDone?: boolean; tramDone?: boolean; viseDone?: boolean;
  /** the last reading on the indicator for M3 / M4 */
  tramRead?: number | null; viseRead?: number | null;
  adj: number;
}

export const END_MILLS = [3, 4, 5, 6, 8, 10, 12];
/** Mill-only cutters and gadgets, kept apart from the lathe's tools */
export const hasKit = (g: GameState, id: string) => !!g.kit?.includes(id);

/** What a cutter in the vertical slide's setup is like: the lathe's own slides, and whatever holds the end mill. */
export function vslideCond(g: GameState): MillCond {
  const c = g.lathe.sim?.cond;
  return {
    bx: c?.backlashX ?? 0.38, by: 0.15, bz: 0.3,
    stiff: g.lathe.gibAdjusted ? 1800 : 1300,
    // an end mill in a three-jaw runs out by half the chuck's TIR; a collet holds it true
    runout: hasKit(g, 'collet') ? 0.004 : (c?.chuckTir ?? 0.08) / 2,
    tram: 0.0012, skew: 0.0008,
  };
}

/** A worn small mill, as it comes: rolled from the career's seed. [BAL] */
export function rollMillCond(seed: string): MillCond {
  const r = makeRng(`mill:${seed}`);
  const sgn = () => (uniform(r, 0, 1) < 0.5 ? -1 : 1);
  return {
    bx: uniform(r, 0.25, 0.45), by: uniform(r, 0.15, 0.3), bz: uniform(r, 0.05, 0.12),
    stiff: 4000, runout: 0.004,
    tram: sgn() * uniform(r, 0.002, 0.005), skew: sgn() * uniform(r, 0.002, 0.006),
  };
}

export function millCond(g: GameState, kind: MillKind): MillCond | null {
  if (kind === 'vslide') return g.hasVSlide ? vslideCond(g) : null;
  return g.mill?.cond ?? null;
}

const setupOf = (g: GameState, kind: MillKind) => g.mills?.[kind] ?? null;

/** Keep a mounted setup's machine numbers in step with the shop (a restoration, a collet chuck, the lathe's nut). */
function refresh(g: GameState, kind: MillKind) {
  const s = setupOf(g, kind); const c = millCond(g, kind);
  if (!s || !c) return;
  s.st.cond = { ...c };
  s.st.x.b = c.bx; s.st.y.b = c.by; s.st.z.b = c.bz;
  s.st.rec.tram = s.flip ? -c.tram : c.tram;
  const ef = g.tooling?.['edge-finder'];
  s.st.touchSide = ef?.made ? 0.003 + 0.01 * (ef.q.k ?? 0.7) : hasKit(g, 'edgefinder') ? 0.005 : 0.02;
}
/** Bring every mounted setup up to date with the shop (after a made part changes a machine). */
export function refreshMills(g: GameState) {
  if (g.mills?.vslide) refresh(g, 'vslide');
  if (g.mills?.mill && g.mill) { g.mills.mill.st.cond = { ...g.mill.cond }; refresh(g, 'mill'); }
}

/* ---------------- setting up ---------------- */

export function mountVSlide(g: GameState): string | null {
  if (!g.hasVSlide) return 'You need a vertical slide (Market).';
  if (g.lathe.seized) return 'Free the lathe first.';
  if (g.lathe.sim?.wp) return 'Take the work out of the lathe’s chuck first: the end mill goes in it.';
  if (g.mills?.vslide) return null;
  g.mills = { ...(g.mills ?? {}), vslide: { st: initMill('vslide', vslideCond(g), `${g.seed}:vs`), item: null, flip: false } };
  refresh(g, 'vslide');
  if (g.flags.kwStep === undefined) startKeywayGuide(g);
  spend(g, 30);
  log(g, 'Took the top slide off and bolted the vertical slide to the cross-slide, square to the spindle (near enough).');
  return null;
}

export function unmountVSlide(g: GameState): string | null {
  const s = g.mills?.vslide; if (!s) return null;
  if (s.item) return 'Take the part out of the vise first.';
  delete g.mills!.vslide;
  spend(g, 20);
  log(g, 'Vertical slide off, top slide back on: the lathe’s a lathe again.');
  return null;
}

export function ensureMill(g: GameState): MillSetup | null {
  if (!g.hasMill || !g.mill) return null;
  if (!g.mills?.mill) { g.mills = { ...(g.mills ?? {}), mill: { st: initMill('mill', { ...g.mill.cond }, `${g.seed}:mill`), item: null, flip: false } }; refresh(g, 'mill'); }
  return g.mills!.mill!;
}

/** The part's turned radius along u (0.5 mm steps), for the vise's model of it. */
function profileOf(wp: Workpiece, flip: boolean) {
  const out: number[] = [];
  const L = wp.zEnd;
  for (let u = 0; u <= L + 1e-9; u += 0.5) {
    const s = flip ? L - u : u;
    const z = zoneStats(wp, Math.max(0.1, s - 0.2), Math.min(L - 0.05, Math.max(0.3, s + 0.2)), 'od');
    out.push(z ? z.max / 2 : wp.stockDia / 2);
  }
  return out;
}

export function clampPart(g: GameState, kind: MillKind, partId: string, flip: boolean): string | null {
  const s = kind === 'mill' ? ensureMill(g) : setupOf(g, kind);
  if (!s) return kind === 'mill' ? 'No mill in the shop yet.' : 'Bolt the vertical slide on first.';
  if (s.item) return 'There’s already a part in the vise.';
  const p = g.parts.find((x) => x.id === partId); if (!p) return 'No such part.';
  const d = MILL_DEFS[kind];
  const b = p.wp.block;
  const prof = b ? [] : profileOf(p.wp, flip);
  const size = b ? Math.max(b.w, b.t) : 2 * Math.max(...prof);
  if (size > d.maxSize) return `${size.toFixed(1)} across is too big for this vise.`;
  if (p.wp.zEnd > d.maxLen) return `${p.wp.zEnd.toFixed(0)} mm is too long for the ${kind === 'vslide' ? 'vertical slide — that wants the mill' : 'mill’s vise'}.`;
  const work: MillWork = b
    ? { shape: 'square', size, len: p.wp.zEnd, materialId: p.materialId, rect: { w: b.w, t: b.t }, angle: 0 }
    : { shape: 'round', size, len: p.wp.zEnd, materialId: p.materialId, prof, angle: 0 };
  const prior: MillRecord | undefined = p.wp.milled ? (flip ? flipRecord(p.wp.milled, p.wp.zEnd) : p.wp.milled) : undefined;
  refresh(g, kind);
  clampWork(s.st, work, prior);
  s.st.rec.tram = flip ? -s.st.cond.tram : s.st.cond.tram;
  s.item = p; s.flip = flip;
  g.parts = g.parts.filter((x) => x.id !== partId);
  spend(g, 10);
  log(g, `Clamped ${p.label} in the ${kind === 'vslide' ? 'vertical slide’s vise' : 'mill vise'}, ${flip ? 'the other end out' : 'its end out'}.`);
  return null;
}

export function unclampPart(g: GameState, kind: MillKind): string | null {
  const s = setupOf(g, kind); if (!s?.item) return 'Nothing in the vise.';
  if (s.st.spindle) return 'Stop the spindle first.';
  const p = s.item;
  const rec: MillRecord = { stamps: s.st.rec.stamps.slice(), tram: s.st.rec.tram };
  p.wp = { ...p.wp, milled: s.flip ? flipRecord(rec, p.wp.zEnd) : rec };
  g.parts.push(p);
  s.item = null; s.st.work = null;
  spend(g, 5);
  log(g, `Took ${p.label} out of the vise.`);
  return null;
}

/** The cutters this shop can put in: end mills (if the set's been bought), the centre drill, the drills. */
export function millTools(g: GameState): MillTool[] {
  const t: MillTool[] = [];
  if (hasKit(g, 'endmills')) for (const d of END_MILLS) t.push({ id: `em-${d}`, kind: 'endmill', dia: d });
  for (const d of DRILLS) t.push({ id: d.id, kind: d.centre ? 'centre' : 'drill', dia: d.centre ? d.centre.body : d.dia });
  return t;
}
export const toolLabel = (t: MillTool) => (t.kind === 'endmill' ? `End mill ${t.dia} mm` : t.kind === 'centre' ? 'Centre drill No. 2' : `Drill ${DRILLS.find((d) => d.id === t.id)?.label ?? `${t.dia} mm`}`);

export function millSetTool(g: GameState, kind: MillKind, id: string | null): string | null {
  const s = setupOf(g, kind); if (!s) return 'Not set up.';
  const t = id ? millTools(g).find((x) => x.id === id) ?? null : null;
  const e = setTool(s.st, t);
  // the cutter goes into whatever holds it now: a collet chuck bought since, say
  if (!e) refresh(g, kind);
  if (e) return e.message;
  spend(g, 3);
  return null;
}

export function millSpindle(g: GameState, kind: MillKind, on: boolean): string | null {
  const s = setupOf(g, kind); if (!s) return 'Not set up.';
  if (on && !s.st.tool) return 'No cutter in.';
  s.st.spindle = on;
  return null;
}

/** Turn a handwheel. Time passes with the metal cut: hand feed, about 40 mm a minute on the mill, 25 on the slide. */
export function millWheel(g: GameState, kind: MillKind, axis: Axis, grads: number): MillEvent[] {
  const s = setupOf(g, kind); if (!s) return [];
  const n0 = s.st.rec.stamps.length;
  const ev = millTurn(s.st, axis, grads);
  const cutMm = ((s.st.rec.stamps.length - n0) / 5) * 0.05;
  if (cutMm > 0) spend(g, cutMm / (kind === 'mill' ? 40 : 25));
  if (ev.some((e) => /snapped/.test(e.message))) bill(g, 'Snapped an end mill: another', 6);
  return ev;
}

export function millTouchOff(g: GameState, kind: MillKind, axis: Axis): MillEvent {
  const s = setupOf(g, kind); if (!s) return { type: 'warn', message: 'Not set up.' };
  spend(g, 2);
  const e = millTouch(s.st, axis);
  // for the keyway guide: touched, and not yet zeroed since
  if (e.type === 'good') { g.flags[`mt_${axis}`] = true; delete g.flags[`mz_${axis}`]; }
  return e;
}
export function millZeroDial(g: GameState, kind: MillKind, axis: Axis) {
  const s = setupOf(g, kind); if (!s) return;
  millZero(s.st, axis);
  if (g.flags[`mt_${axis}`]) g.flags[`mz_${axis}`] = true;
}

/* ---------------- the mill: buying it, and M1–M4 ---------------- */

export function arriveMill(g: GameState) {
  g.hasMill = true;
  g.mill = { cond: rollMillCond(g.seed), adj: 0 };
  ensureMill(g);
  if (g.flags.kwStep === undefined) startKeywayGuide(g);
  note(g, 'Margin note, binder p.50', 'A mill out of a school workshop. The table nuts are worn (M1), the gibs are slack (M2), the head was never trammed (M3) and the vise was bolted down any old how (M4). An indicator does most of it. Make the restorations before you trust it with a keyway.', 'mill');
}

const needIndicator = (g: GameState) => (g.instruments.includes('dti') || g.instruments.includes('dial-ind') ? null : 'You need a dial indicator on a magnetic base (Market).');

/** M1: take up the table's feed nuts. Too far and the table binds. */
export function adjustTableNuts(g: GameState, takeMm: number): string | null {
  const m = g.mill; if (!m) return 'No mill.';
  const r = split(makeRng(g.seed), `nuts:${++m.adj}`);
  m.cond.bx = Math.max(0.005, m.cond.bx - takeMm * (1 + normal(r, 0, 0.08)));
  m.cond.by = Math.max(0.005, m.cond.by - takeMm * 0.7 * (1 + normal(split(r, 'y'), 0, 0.08)));
  spend(g, 20);
  refresh(g, 'mill');
  if (m.cond.bx < 0.015) return 'The table’s stiff to wind now — tight spots on the screw. Ease the nuts off a little.';
  if (m.cond.bx <= 0.06 && !m.nutsDone) { m.nutsDone = true; log(g, 'Table nuts taken up: a few hundredths of slack on the dials now. (M1)'); }
  return null;
}
export function millGibs(g: GameState): string | null {
  const m = g.mill; if (!m) return 'No mill.';
  m.cond.stiff = 9000; m.gibDone = true;
  spend(g, 40); refresh(g, 'mill');
  log(g, 'Mill gibs adjusted: the table and knee slide snug, no rock. (M2)');
  return null;
}
/** M3: sweep the indicator round on the spindle over the table: the difference across a 100 mm circle. */
export function readTram(g: GameState): string {
  const m = g.mill; if (!m) return 'No mill.';
  const e = needIndicator(g); if (e) return e;
  const r = split(makeRng(g.seed), `tram:${++m.adj}`);
  m.tramRead = Math.round((100 * m.cond.tram + normal(r, 0, 0.004)) / 0.01) * 0.01;
  spend(g, 10);
  return `Swung across 100 mm: the needle reads ${m.tramRead >= 0 ? '+' : ''}${m.tramRead.toFixed(2)} mm on the right side relative to the left.`;
}
export function nudgeHead(g: GameState, mmOver100: number): string | null {
  const m = g.mill; if (!m) return 'No mill.';
  const r = split(makeRng(g.seed), `head:${++m.adj}`);
  m.cond.tram -= (mmOver100 / 100) * (1 + normal(r, 0, 0.1)) + normal(split(r, 'lock'), 0, 0.00004);
  m.tramRead = null; spend(g, 15); refresh(g, 'mill');
  if (Math.abs(m.cond.tram) < 0.0002 && !m.tramDone) { m.tramDone = true; log(g, 'The head is trammed to the table: flats come out flat. (M3)'); }
  return null;
}
/** M4: run the indicator along the fixed jaw on the table: the difference over 100 mm of travel. */
export function readVise(g: GameState): string {
  const m = g.mill; if (!m) return 'No mill.';
  const e = needIndicator(g); if (e) return e;
  const r = split(makeRng(g.seed), `vise:${++m.adj}`);
  m.viseRead = Math.round((100 * m.cond.skew + normal(r, 0, 0.004)) / 0.01) * 0.01;
  spend(g, 10);
  return `Along 100 mm of the fixed jaw: the needle moves ${m.viseRead >= 0 ? '+' : ''}${m.viseRead.toFixed(2)} mm.`;
}
export function tapVise(g: GameState, mmOver100: number): string | null {
  const m = g.mill; if (!m) return 'No mill.';
  const r = split(makeRng(g.seed), `tap:${++m.adj}`);
  m.cond.skew -= (mmOver100 / 100) * (1 + normal(r, 0, 0.12)) + normal(split(r, 'bolt'), 0, 0.00003);
  m.viseRead = null; spend(g, 8); refresh(g, 'mill');
  if (Math.abs(m.cond.skew) < 0.0002 && !m.viseDone) { m.viseDone = true; log(g, 'The vise is square to the table’s travel: keyways run straight down the shaft. (M4)'); }
  return null;
}

export const MILL_COMPONENTS = [
  { id: 'nuts', code: 'M1', name: 'Table feed nuts', done: (g: GameState) => !!g.mill?.nutsDone, effect: (g: GameState) => `X ${g.mill!.cond.bx.toFixed(2)} / Y ${g.mill!.cond.by.toFixed(2)} mm slack` },
  { id: 'gibs', code: 'M2', name: 'Table and knee gibs', done: (g: GameState) => !!g.mill?.gibDone, effect: (g: GameState) => (g.mill!.gibDone ? 'snug' : 'the table rocks under a cut') },
  { id: 'tram', code: 'M3', name: 'Head tram', done: (g: GameState) => !!g.mill?.tramDone, effect: (g: GameState) => `${(100 * Math.abs(g.mill!.cond.tram)).toFixed(2)} mm over 100` },
  { id: 'vise', code: 'M4', name: 'Vise square to the travel', done: (g: GameState) => !!g.mill?.viseDone, effect: (g: GameState) => `${(100 * Math.abs(g.mill!.cond.skew)).toFixed(2)} mm over 100` },
];

/* ---------------- measuring in the vise ---------------- */

/** Which kind of reading each milled measurement is, for the instrument model. */
export const MEASURE_KIND: Record<MillMeasure, 'od' | 'id' | 'length' | 'runout'> = {
  'slot-width': 'id', 'under-slot': 'od', 'wall-near': 'od', 'wall-far': 'od', 'across-flat': 'od', 'hole-pin': 'length', 'floor-sweep': 'runout',
};
export const MEASURE_LABEL: Record<MillMeasure, string> = {
  'slot-width': 'Slot width (inside jaws)',
  'under-slot': 'Under the slot: floor to the far side',
  'wall-near': 'Near slot wall to the side of the shaft',
  'wall-far': 'Far slot wall to the side of the shaft',
  'across-flat': 'Across the flat',
  'hole-pin': 'End of the part to a pin in the hole',
  'floor-sweep': 'Indicator along the slot floor',
};

export interface MillReading { what: MillMeasure; at: string; reading: Reading }

/**
 * Put an instrument on the work in the vise. The size it finds comes from the cut (sim/mill), and the
 * reading from the instrument — its resolution, scatter and this shop's offset on it — like the lathe's.
 */
export function millMeasure(g: GameState, kind: MillKind, instrumentId: string, what: MillMeasure, u: number, u2?: number): MillReading | string {
  const s = setupOf(g, kind);
  if (!s?.item || !s.st.work) return 'Nothing in the vise.';
  if (s.st.spindle) return 'Stop the spindle first.';
  if (!cutterClear(s.st)) return 'Wind the cutter up out of the way first.';
  if (!g.instruments.includes(instrumentId)) return 'You don’t have that instrument.';
  const inst = INSTRUMENTS[instrumentId];
  const k = MEASURE_KIND[what];
  if (!inst.measures.includes(k)) return `The ${inst.name.replace(/ \(.*\)$/, '').toLowerCase()} can’t take that reading.`;
  // a gauge pin in a hole: the biggest drill shank that goes in
  let pin = 0;
  if (what === 'hole-pin') {
    const h = holeOf(s.st.rec, radiusAt(s.st.work, u), u);
    const fits = h ? DRILLS.filter((d) => !d.centre && d.dia <= h.dia - 0.005).map((d) => d.dia) : [];
    pin = fits.length ? Math.max(...fits) : 0;
  }
  if (what === 'hole-pin' && !pin) return 'No hole there big enough for a drill shank.';
  const truth = millTruth(s.st, what, u, u2, pin);
  if (typeof truth === 'string') return truth;
  const r = rngFor(g, `millmeasure:${instrumentId}`);
  // an indicator sweep reads the difference; the rest read a size
  const reading = measure(s.item.wp, inst, k === 'runout' ? { kind: 'runout', s: u } : k === 'length' ? { kind: 'length' } : { kind: k, s: u }, instrumentBias(g.seed, inst), r, k === 'runout' ? Math.abs(truth) : truth);
  if (k === 'runout' && reading.ok) {
    const signed = truth >= 0 ? reading.mm : -reading.mm;
    reading.text = `${signed >= 0 ? '+' : '−'}${Math.abs(signed).toFixed(3)}`;
    reading.note = `The floor ${signed >= 0 ? 'rises' : 'falls'} that much from ${u.toFixed(1)} to ${(u2 ?? u).toFixed(1)}.`;
  }
  if (what === 'hole-pin' && reading.ok) reading.note = `A ${pin} mm drill shank in the hole: add half of it (${(pin / 2).toFixed(2)}) for the hole’s centre.`;
  g.readings.unshift({ ...reading, on: s.item.id });
  if (g.readings.length > 60) g.readings.length = 60;
  spend(g, reading.timeMin);
  if (reading.ok && (what === 'under-slot' || what === 'slot-width' || what === 'wall-near' || what === 'wall-far')) g.flags.kwMeasured = true;
  const at = what === 'floor-sweep' ? `${u.toFixed(1)} → ${(u2 ?? u).toFixed(1)}` : what === 'hole-pin' ? '' : `at ${u.toFixed(1)}`;
  return { what, at, reading };
}

/** Try the customer's key in the slot: does it push in, slide, rock, or not go at all? */
export function tryKey(g: GameState, kind: MillKind): string {
  const s = setupOf(g, kind);
  if (!s?.item || !s.st.work) return 'Nothing in the vise.';
  if (!cutterClear(s.st) || s.st.spindle) return 'Stop the spindle and wind the cutter clear first.';
  const job = g.jobs.find((j) => j.status === 'active' && j.features.some((f) => f.kind === 'keyway'));
  const f = job?.features.find((x) => x.kind === 'keyway') as Extract<Feature, { kind: 'keyway' }> | undefined;
  if (!job || !f) return 'No customer’s key on the bench — none of the jobs on hand has a keyway.';
  const L = s.st.work.len;
  const u = s.flip ? L - (f.s0 + f.s1) / 2 : (f.s0 + f.s1) / 2;
  const w = millTruth(s.st, 'slot-width', u);
  spend(g, 1);
  if (typeof w === 'string') return `${CUSTOMERS[job.customer].who}’s ${f.nominal} mm key: ${w.toLowerCase()}`;
  g.flags.kwKey = true;
  const gap = w - f.nominal;
  const verdict = gap < -0.004 ? 'won’t go in — the slot’s tight'
    : gap < 0.015 ? 'pushes in with a thumb: a good fit'
      : gap < f.plus + 0.002 ? 'slides in, a little free'
        : 'rocks in the slot — it’s wide';
  return `${CUSTOMERS[job.customer].who}’s ${f.nominal} mm key ${verdict}.`;
}

/* ---------------- stock straight onto the mill; turning the part in the vise ---------------- */

/** A sawn block or length of flat bar from the rack, into the vise as it is (a part from now on). */
export function clampStock(g: GameState, kind: MillKind, stockId: string): string | null {
  const st = g.stock.find((x) => x.id === stockId);
  if (!st || (st.shape !== 'square' && st.shape !== 'flat')) return 'Only sawn blocks and flat bar go straight in the vise; round bar is turned first.';
  const t = st.shape === 'flat' ? st.thick ?? 6.35 : st.dia;
  const wp = makeRoundStock({ id: st.id, materialId: st.materialId, dia: st.dia, stickout: st.length, gripLength: 0, chuckE: 0, setup: 1 });
  wp.block = { w: st.dia, t };
  const item: PartItem = { id: st.id, label: st.label, materialId: st.materialId, wp, madeDay: g.day, tapped: false };
  g.parts.push(item);
  const e = clampPart(g, kind, st.id, false);
  if (e) { g.parts = g.parts.filter((x) => x.id !== st.id); return e; }
  g.stock = g.stock.filter((x) => x.id !== stockId);
  return null;
}

/** How a turn in the vise is set: a block against the fixed jaw; a round part in collet blocks, with a try-square, or by eye. */
export function turnHow(g: GameState, kind: MillKind, deg: number): { sigma: number; how: string; min: number } {
  const w = g.mills?.[kind]?.st.work;
  if (w?.rect) return { sigma: 0.1, how: 'on its face against the fixed jaw', min: 4 };
  const dh = dividingSigma(g.tooling ?? ({} as never));
  if (dh != null && kind === 'mill') return { sigma: dh, how: 'on the dividing head', min: 2 };
  if (hasKit(g, 'colletblock') && (deg % 60 === 0 || deg % 90 === 0)) return { sigma: 0.03, how: 'in the collet block', min: 2 };
  if (deg % 90 === 0) return { sigma: 0.3, how: 'squared up with a try-square', min: 5 };
  return { sigma: 1.5, how: 'by eye', min: 5 };
}

export function millTurnPart(g: GameState, kind: MillKind, deg: number): MillEvent {
  const s = setupOf(g, kind); if (!s?.item) return { type: 'warn', message: 'Nothing in the vise.' };
  const h = turnHow(g, kind, deg);
  const e = turnWork(s.st, deg, h.sigma);
  if (e.type === 'good') { spend(g, h.min); e.message = `Turned it ${deg}°, ${h.how}. Touch off again before you trust the dials.`; }
  return e;
}
