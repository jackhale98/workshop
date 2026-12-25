/**
 * game/tooling — shop-made tooling as parts made to a drawing (D7, the tooling ledger).
 *
 * Each item has a drawing (the same features as a customer's job, inspected the same way) and a rule
 * turning the part you actually made into the machine numbers it sets: a stop's repeatability from its
 * contact face, a mandrel's runout from how true its outside runs to its centres. A better-made tool makes
 * better parts — and a tool made in place (between centres, on its own machine) is the best of all.
 * Every item can also be knocked up quickly from an offcut, at an ordinary accuracy.
 *
 * Pure game logic (no DOM). Numbers are [BAL].
 */
import { inspectLathePart, type Feature, type Job } from './jobs';
import { poseOf, solidAt, type Workpiece } from '../sim/workpiece';
import { centreHole } from '../sim/lathe';

export type ToolingId = 'carriage-stop' | 'bar-stop' | 'mandrel' | 'big-dial' | 'bore-gauge' | 'test-bar' | 'soft-jaws' | 'edge-finder' | 'table-nut' | 'lathe-gib' | 'dh-spindle' | 'dh-body';
export const TOOLING_IDS: ToolingId[] = ['carriage-stop', 'bar-stop', 'mandrel', 'big-dial', 'bore-gauge', 'test-bar', 'soft-jaws', 'edge-finder', 'table-nut', 'lathe-gib', 'dh-spindle', 'dh-body'];

/** What a made item sets: a stop's 1σ repeat (mm), a mandrel's diameter and how far its outside runs out (TIR, mm). */
export interface ToolingQuality { repeat?: number; dia?: number; diaMax?: number; tir?: number;
  /** made to a drawing: how close to the middle of every tolerance it came, 0 (dead centre) to 1 (just inside) */
  k?: number }

export interface ToolingState {
  made: boolean;
  /** knocked up from an offcut, or made to the drawing */
  how?: 'quick' | 'drawing';
  q: ToolingQuality;
  uses: number;
  minutesSaved: number;
  /** bar stop: how far out of the jaws it's set (mm), or null */
  setting?: number | null;
}

export interface ToolingDef {
  id: ToolingId;
  name: string;
  /** what it's for, one line */
  blurb: string;
  /** the work it opens up, in a few words */
  opens: string;
  /** what it does, given how well it was made */
  effect: (q: ToolingQuality) => string;
  materialId: string;
  /** which machine makes it, and which one it makes better */
  madeOn: 'lathe' | 'mill';
  improves: 'lathe' | 'mill';
  /** made from a block or flat bar (the drawing shows it) */
  stock?: Job['stock'];
  /** the drawing you make it to */
  drawing: Feature[];
  /** knocked up quickly: minutes, the offcut it needs, and the ordinary accuracy that gives (none: drawing only) */
  quick?: { minutes: number; stockLen: number; minDia: number; q: ToolingQuality };
  /** the part you made, measured: does it do the job, and what numbers does it set */
  judge: (part: Workpiece) => { ok: boolean; q: ToolingQuality; notes: string[] };
}

/** Contact face finish → how repeatably it seats. A smooth, square face lands in the same place. [BAL] */
const repeatFromFace = (ra: number) => 0.003 + 0.0025 * Math.max(ra, 0.4);

/** The longest stretch of outside within a band, measured from the end (for a rod or mandrel). */
export function bodyStats(part: Workpiece, from: number, to: number) {
  let mn = Infinity, mx = 0;
  for (let i = 0; i < part.n; i++) {
    const s = part.zEnd - (i + 0.5) * 0.05;
    if (s < from || s > to || !solidAt(part, i)) continue;
    mn = Math.min(mn, 2 * part.outer.r[i]); mx = Math.max(mx, 2 * part.outer.r[i]);
  }
  return mx > 0 ? { min: mn, max: mx } : null;
}

/**
 * Judge a made part against its drawing the way a customer would: it has to pass, and how close it came
 * (the worst feature's share of its tolerance) sets k — the better made, the better the machine it goes on.
 */
export function byDrawing(drawing: Feature[], materialId: string) {
  return (part: Workpiece) => {
    const job = { id: 't', customer: 'neighbour', title: '', brief: '', kind: 'lathe', qty: 1, materialId, units: 'metric', features: drawing, pay: 0, refHours: 0, offeredDay: 0, deadlineDay: 0, status: 'active' } as Job;
    const r = inspectLathePart(part, job);
    const bad = r.checks.filter((c) => !c.ok);
    return { ok: !bad.length, q: { k: Math.min(1, Math.max(0, r.worstRatio)) }, notes: bad.map((c) => `${c.label}: ${c.actual} (wants ${c.spec}).`) };
  };
}
const pct = (k?: number) => `${Math.round((1 - (k ?? 0.7)) * 100)}% of the way to perfect`;

/* what the ready drawings set, by how well they're made (0 dead on … 1 just inside) [BAL] */
/** how closely a diameter can be dialled in, mm on Ø */
export const dialSet = (k = 0.7) => 0.0015 + 0.0025 * k;
/** a bore gauge's own error (mm), on top of its scatter */
export const gaugeBias = (k = 0.7) => 0.001 + 0.004 * k;
/** headstock out of line after shimming to a test bar (rad); the tailstock after nudging to it (mm) */
export const barAlign = (k = 0.7) => 4e-6 + 2.4e-5 * k;
export const barTail = (k = 0.7) => 0.001 + 0.002 * k;
/** a three-jaw with soft jaws bored in place: TIR on putting work back, mm */
export const softTir = (k = 0.7) => 0.006 + 0.014 * k;

export const TOOLING: Record<ToolingId, ToolingDef> = {
  'carriage-stop': {
    madeOn: 'lathe', improves: 'lathe',
    id: 'carriage-stop',
    name: 'Carriage stop',
    blurb: 'A block clamped to the bed: the carriage comes up against it, so shoulders and parting positions repeat.',
    opens: 'batches that have to match: spacers, collars',
    effect: (q) => `the carriage lands within ±${(2 * (q.repeat ?? 0.01)).toFixed(3)} mm, not ±0.16 by eye`,
    materialId: 'steel-1018',
    drawing: [
      { kind: 'od', label: 'Body Ø', s0: 2, s1: 28, nominal: 25.4, plus: 0.2, minus: 1.0 },
      { kind: 'length', label: 'Length', nominal: 30, plus: 0.5, minus: 0.5 },
    ],
    quick: { minutes: 55, stockLen: 40, minDia: 24, q: { repeat: 0.01 } },
    judge: (part) => {
      const notes: string[] = [];
      if (part.zEnd < 25 || part.zEnd > 35) notes.push(`It’s ${part.zEnd.toFixed(1)} long; the clamp wants 25–35.`);
      // the faced end is the one the carriage meets
      const ra = Math.min(part.endFace.pass > 0 ? part.endFace.ra : 9, part.startFace?.pass && part.startFace.pass > 0 ? part.startFace.ra : 9);
      if (ra >= 9) notes.push('Face an end: the carriage needs a flat, square face to come up against.');
      return { ok: notes.length === 0, q: { repeat: repeatFromFace(ra) }, notes };
    },
  },
  'bar-stop': {
    madeOn: 'lathe', improves: 'lathe',
    id: 'bar-stop',
    name: 'Bar stop',
    blurb: 'A rod in the spindle bore with a collar you set once: pull the bar out against it and every piece sticks out the same.',
    opens: 'batches off one bar without measuring each',
    effect: (q) => `the bar comes out to within ±${(2 * (q.repeat ?? 0.01)).toFixed(3)} mm, not ±1 mm by eye`,
    materialId: 'steel-1018',
    drawing: [
      { kind: 'od', label: 'Rod Ø (fits the spindle bore)', s0: 5, s1: 140, nominal: 15.0, plus: 0.2, minus: 0.5 },
      { kind: 'length', label: 'Length', nominal: 150, plus: 2, minus: 2 },
    ],
    quick: { minutes: 45, stockLen: 70, minDia: 15, q: { repeat: 0.01 } },
    judge: (part) => {
      const notes: string[] = [];
      const b = bodyStats(part, 5, Math.max(6, part.zEnd - 10));
      if (!b || b.max > 18) notes.push('The rod has to slide into the Ø18 spindle bore: turn it down to about Ø15.');
      if (part.zEnd < 120) notes.push(`It’s ${part.zEnd.toFixed(0)} long — it won’t reach the bar from the back of the spindle (120 at least).`);
      const ra = part.endFace.pass > 0 ? part.endFace.ra : 9;
      if (ra >= 9) notes.push('Face the end the bar comes up against.');
      return { ok: notes.length === 0, q: { repeat: repeatFromFace(ra) }, notes };
    },
  },
  'mandrel': {
    madeOn: 'lathe', improves: 'lathe',
    id: 'mandrel',
    name: '⅝ in mandrel',
    blurb: 'A shaft between centres that bored work slides onto: turn the outside true to the bore.',
    opens: 'the conversion gear’s blank, and anything bored ⅝ in that must run true to its hole',
    effect: (q) => `work on it runs out ${(q.tir ?? 0.05).toFixed(3)} mm; bores Ø${(q.dia ?? 15.86).toFixed(3)}–${(q.diaMax ?? q.dia ?? 15.86).toFixed(3)} press on tight, bigger ones rock`,
    materialId: 'steel-1018',
    drawing: [
      { kind: 'od', label: 'Body Ø, a hair tapered (⅝ in work presses on)', s0: 10, s1: 95, nominal: 15.87, plus: 0.02, minus: 0.02 },
      { kind: 'length', label: 'Length', nominal: 120, plus: 1, minus: 1 },
    ],
    quick: { minutes: 90, stockLen: 130, minDia: 16, q: { dia: 15.86, diaMax: 15.88, tir: 0.05 } },
    judge: (part) => {
      const notes: string[] = [];
      const b = bodyStats(part, 10, 95);
      if (!centreHole(part, 'start') || !centreHole(part, 'end')) notes.push('It needs a centre hole in each end.');
      if (!b) notes.push('No body to measure.');
      else {
        if (b.max > 15.95) notes.push(`Ø${b.max.toFixed(3)} is too big for ⅝ in work.`);
        if (b.min < 15.75) notes.push(`Ø${b.min.toFixed(3)} is too small: ⅝ in work would rock on it.`);
      }
      // how true the body runs to the centres: the axis it was turned on against the centre holes' axis
      const tir = bodyTir(part, 10, 95);
      if (tir > 0.05) notes.push(`The body runs out ${tir.toFixed(3)} on its centres: turn it between centres.`);
      // a mandrel is usually a hair tapered: work presses on until it's tight, wherever its bore falls in the range
      return { ok: notes.length === 0, q: { dia: b?.min ?? 0, diaMax: b?.max ?? 0, tir }, notes };
    },
  },
  'big-dial': {
    id: 'big-dial', name: 'Big cross-slide dial', madeOn: 'lathe', improves: 'lathe', materialId: 'steel-1018',
    blurb: 'The dial on the cross-slide is the size of a penny. A Ø60 one has room between the lines to read tenths, so the tool goes where you meant it to.',
    opens: 'bearing seats and other close diameters',
    effect: (q) => `the cross-slide sets to ±${(dialSet(q.k) / 2).toFixed(4)} mm on diameter, not ±0.003 (${pct(q.k)})`,
    drawing: [
      { kind: 'od', label: 'Rim Ø', s0: 1.5, s1: 12.5, nominal: 60, plus: 0.1, minus: 0.1 },
      { kind: 'id', label: 'Bore (fits the screw’s boss)', s0: 1.5, s1: 12.5, nominal: 14, plus: 0.05, minus: 0 },
      { kind: 'length', label: 'Width', nominal: 14, plus: 0.2, minus: 0.2 },
    ],
    judge: (part) => byDrawing(TOOLING['big-dial'].drawing, 'steel-1018')(part),
  },
  'bore-gauge': {
    id: 'bore-gauge', name: 'Bore gauge', madeOn: 'lathe', improves: 'lathe', materialId: 'steel-1018',
    blurb: 'A turned body that carries your dial test indicator down a hole. Set it with the micrometer, then compare: far closer than feeling for it with telescoping gauges. You need the indicator for it.',
    opens: 'running and press fits: bores to a hundredth or two',
    effect: (q) => `bores measured to about ±${(0.0075 + gaugeBias(q.k)).toFixed(3)} mm, not ±0.023 (${pct(q.k)})`,
    drawing: [
      { kind: 'od', label: 'Head Ø (goes down the hole)', s0: 1.5, s1: 11, nominal: 6.8, plus: 0, minus: 0.05, span: [0, 12] },
      { kind: 'od', label: 'Body Ø', s0: 16, s1: 58, nominal: 14, plus: 0.05, minus: 0.05, span: [12, 60] },
      { kind: 'length', label: 'Length', nominal: 60, plus: 0.3, minus: 0.3 },
    ],
    judge: (part) => byDrawing(TOOLING['bore-gauge'].drawing, 'steel-1018')(part),
  },
  'test-bar': {
    id: 'test-bar', name: 'Test bar', madeOn: 'lathe', improves: 'lathe', materialId: 'steel-1018',
    blurb: 'A bar turned dead parallel between centres. Run the indicator along it and it shows you which way the headstock and tailstock point; shim and nudge until the needle stops moving.',
    opens: 'long parallel rollers and spindles',
    effect: (q) => `headstock taper ${(2000 * barAlign(q.k)).toFixed(3)} mm per metre on diameter, and the tailstock within ${barTail(q.k).toFixed(3)} (${pct(q.k)})`,
    drawing: [
      { kind: 'od', label: 'Bar Ø, parallel to 0.02', s0: 5, s1: 115, nominal: 20, plus: 0.1, minus: 0.1 },
      { kind: 'length', label: 'Length', nominal: 130, plus: 1, minus: 1 },
    ],
    judge: (part) => {
      const notes: string[] = [];
      const b = bodyStats(part, 5, 115);
      if (!centreHole(part, 'start') || !centreHole(part, 'end')) notes.push('It needs a centre hole in each end.');
      if (Math.abs(part.zEnd - 130) > 1) notes.push(`It’s ${part.zEnd.toFixed(1)} long (wants 129–131).`);
      if (!b) return { ok: false, q: {}, notes: ['No bar to measure.'] };
      if (Math.abs((b.max + b.min) / 2 - 20) > 0.1) notes.push(`Ø${b.max.toFixed(2)} (wants Ø20 ±0.1).`);
      const out = b.max - b.min, tir = bodyTir(part, 5, 115);
      if (out > 0.02) notes.push(`It’s ${out.toFixed(3)} fatter one end than the other: it can’t show you what it hasn’t got itself.`);
      if (tir > 0.02) notes.push(`It runs out ${tir.toFixed(3)} on its centres: turn it between centres.`);
      return { ok: !notes.length, q: { k: Math.min(1, Math.max(out, tir) / 0.02) }, notes };
    },
  },
  'soft-jaws': {
    id: 'soft-jaws', name: 'Soft jaws', madeOn: 'mill', improves: 'lathe', materialId: 'steel-1018',
    blurb: 'The mill makes the lathe better: a block squared, sawn in three and bolted to the chuck’s jaws, then bored where they stand. Finished work goes back in and runs true.',
    opens: 'parts turned from both ends, their two halves true to each other',
    effect: (q) => `work put back in the three-jaw runs out ${softTir(q.k).toFixed(3)} mm at most (${pct(q.k)})`,
    stock: { shape: 'square', w: 25.4, t: 25.4 },
    drawing: [
      { kind: 'flats', label: 'Jaw block', s0: 2, s1: 43, n: 4, nominal: 22, plus: 0.05, minus: 0.05, ang: 0.5 },
      { kind: 'length', label: 'Length (sawn)', nominal: 45, plus: 0.5, minus: 0.5 },
    ],
    judge: (part) => byDrawing(TOOLING['soft-jaws'].drawing, 'steel-1018')(part),
  },
  'edge-finder': {
    id: 'edge-finder', name: 'Edge finder', madeOn: 'lathe', improves: 'mill', materialId: 'steel-1018',
    blurb: 'Turned on the lathe, used on the mill: a true Ø10 tip finds the side of a part far better than a cigarette paper.',
    opens: 'cross-holes and hole patterns to a tenth',
    effect: (q) => `the mill finds an edge to ±${(0.003 + 0.01 * (q.k ?? 0.7)).toFixed(3)} mm, not ±0.02 with a paper (${pct(q.k)})`,
    drawing: [
      { kind: 'od', label: 'Tip Ø', s0: 1, s1: 8, nominal: 10, plus: 0, minus: 0.02, span: [0, 9] },
      { kind: 'od', label: 'Shank Ø', s0: 12, s1: 48, nominal: 12.7, plus: 0, minus: 0.1, span: [9, 50] },
      { kind: 'length', label: 'Length', nominal: 50, plus: 0.3, minus: 0.3 },
    ],
    quick: { minutes: 35, stockLen: 65, minDia: 12.7, q: { k: 0.7 } },
    judge: (part) => byDrawing(TOOLING['edge-finder'].drawing, 'steel-1018')(part),
  },
  'table-nut': {
    id: 'table-nut', name: 'Mill table nut', madeOn: 'lathe', improves: 'mill', materialId: 'bronze-932',
    blurb: 'The lathe makes the mill better: a new bronze nut for the mill’s table screws, turned to fit the saddle and tapped on the mill’s own screw. How true you turn it sets the table’s slack (M1, done properly).',
    opens: 'tighter slots, holes and squares on the mill',
    effect: (q) => `the mill’s table slack is ${(0.012 + 0.05 * (q.k ?? 0.7)).toFixed(3)} mm (${pct(q.k)})`,
    drawing: [
      { kind: 'od', label: 'Body Ø', s0: 1.5, s1: 28.5, nominal: 22, plus: 0, minus: 0.03 },
      { kind: 'id', label: 'Bore (tapping size)', s0: 1.5, s1: 28.5, nominal: 12, plus: 0.1, minus: 0 },
      { kind: 'length', label: 'Length', nominal: 30, plus: 0.1, minus: 0.1 },
    ],
    judge: (part) => byDrawing(TOOLING['table-nut'].drawing, 'bronze-932')(part),
  },
  'lathe-gib': {
    id: 'lathe-gib', name: 'Cross-slide gib', madeOn: 'mill', improves: 'lathe', materialId: 'steel-1018',
    blurb: 'The mill makes the lathe better: a new gib strip for the Southfield’s cross-slide, milled from flat bar on all four faces. Flat and true, it holds the slide with no rock — the tool stops springing away.',
    opens: 'heavier cuts, and closer ones, on everything turned',
    effect: (q) => `the cross-slide is ${Math.round(100 * (0.82 + 0.13 * (1 - (q.k ?? 0.7))))}% stiff (an adjusted old gib: 78%) (${pct(q.k)})`,
    stock: { shape: 'flat', w: 25.4, t: 6.35 },
    drawing: [
      { kind: 'flats', label: 'Gib', s0: 2, s1: 78, n: 4, nominal: 22, nominal2: 5.5, plus: 0.03, minus: 0.03, ang: 0.5 },
      { kind: 'length', label: 'Length (sawn)', nominal: 80, plus: 0.5, minus: 0.5 },
    ],
    judge: (part) => byDrawing(TOOLING['lathe-gib'].drawing, 'steel-1018')(part),
  },
  'dh-spindle': {
    id: 'dh-spindle', name: 'Dividing head spindle', madeOn: 'lathe', improves: 'mill', materialId: 'steel-1018',
    blurb: 'Half of the dividing head: a spindle with a journal at each end that run true to each other — turn it between centres. With the body milled on the mill and your gear project’s dividing plate, the mill can index any number of faces or holes.',
    opens: 'hexes, octagons and hole circles (with the body)',
    effect: (q) => `runs true to ${pct(q.k)}`,
    drawing: [
      { kind: 'od', label: 'Journal A Ø', s0: 1.5, s1: 19, nominal: 16, plus: 0, minus: 0.02, span: [0, 20] },
      { kind: 'od', label: 'Journal B Ø', s0: 81, s1: 98.5, nominal: 16, plus: 0, minus: 0.02, span: [80, 100] },
      { kind: 'od', label: 'Body Ø', s0: 25, s1: 75, nominal: 20, plus: 0.1, minus: 0.1, span: [20, 80] },
      { kind: 'tir', label: 'Journal A on journal B', s0: 2, s1: 18, r0: 82, r1: 98, max: 0.02 },
      { kind: 'length', label: 'Length', nominal: 100, plus: 0.2, minus: 0.2 },
    ],
    judge: (part) => byDrawing(TOOLING['dh-spindle'].drawing, 'steel-1018')(part),
  },
  'dh-body': {
    id: 'dh-body', name: 'Dividing head body', madeOn: 'mill', improves: 'mill', materialId: 'steel-1018',
    blurb: 'The other half: a body squared on the mill from a sawn block, true on all four faces so the head sits square on the table.',
    opens: 'hexes, octagons and hole circles (with the spindle)',
    effect: (q) => `square to ${pct(q.k)}`,
    stock: { shape: 'square', w: 25.4, t: 25.4 },
    drawing: [
      { kind: 'flats', label: 'Body', s0: 2, s1: 43, n: 4, nominal: 22, plus: 0.03, minus: 0.03, ang: 0.3 },
      { kind: 'length', label: 'Length (sawn)', nominal: 45, plus: 0.5, minus: 0.5 },
    ],
    judge: (part) => byDrawing(TOOLING['dh-body'].drawing, 'steel-1018')(part),
  },
};

/** How far the body over [s0, s1] runs out on the part's own centre holes, TIR mm (0.05 if it hasn't both). */
export function bodyTir(part: Workpiece, s0: number, s1: number): number {
  const c0 = part.centreAt?.start, c1 = part.centreAt?.end;
  if (!c0 || !c1) return 0.05;
  const p = poseOf(part, mostOf(part, s0, s1));
  return 2 * Math.hypot(p[0] - (c0[0] + c1[0]) / 2, p[1] - (c0[1] + c1[1]) / 2) + 0.004;
}

/** The setting that cut most of the outside over [s0, s1] from the end. */
function mostOf(part: Workpiece, s0: number, s1: number): number {
  const m = new Map<number, number>();
  for (let i = 0; i < part.n; i++) {
    const s = part.zEnd - (i + 0.5) * 0.05;
    if (s < s0 || s > s1 || !solidAt(part, i)) continue;
    m.set(part.outer.setup[i], (m.get(part.outer.setup[i]) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? part.setup;
}

export const newTooling = (): Record<ToolingId, ToolingState> =>
  Object.fromEntries(TOOLING_IDS.map((id) => [id, { made: false, q: {}, uses: 0, minutesSaved: 0, ...(id === 'bar-stop' ? { setting: null } : {}) }])) as Record<ToolingId, ToolingState>;

/** The dividing head: assembled once both halves are made, as good as the two together. 1σ of setting a division, degrees. */
export const dividingSigma = (t: Record<ToolingId, ToolingState>) =>
  t['dh-spindle']?.made && t['dh-body']?.made ? 0.005 + 0.02 * (((t['dh-spindle'].q.k ?? 0.7) + (t['dh-body'].q.k ?? 0.7)) / 2) : null;
