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
import type { Feature } from './jobs';
import { poseOf, solidAt, type Workpiece } from '../sim/workpiece';
import { centreHole } from '../sim/lathe';

export type ToolingId = 'carriage-stop' | 'bar-stop' | 'mandrel';

/** What a made item sets: a stop's 1σ repeat (mm), a mandrel's diameter and how far its outside runs out (TIR, mm). */
export interface ToolingQuality { repeat?: number; dia?: number; diaMax?: number; tir?: number }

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
  /** what it does, given how well it was made */
  effect: (q: ToolingQuality) => string;
  materialId: string;
  /** the drawing you make it to */
  drawing: Feature[];
  /** knocked up quickly: minutes, the offcut it needs, and the ordinary accuracy that gives */
  quick: { minutes: number; stockLen: number; q: ToolingQuality };
  /** the part you made, measured: does it do the job, and what numbers does it set */
  judge: (part: Workpiece) => { ok: boolean; q: ToolingQuality; notes: string[] };
}

/** Contact face finish → how repeatably it seats. A smooth, square face lands in the same place. [BAL] */
const repeatFromFace = (ra: number) => 0.003 + 0.0025 * Math.max(ra, 0.4);

/** The longest stretch of outside within a band, measured from the end (for a rod or mandrel). */
function bodyStats(part: Workpiece, from: number, to: number) {
  let mn = Infinity, mx = 0;
  for (let i = 0; i < part.n; i++) {
    const s = part.zEnd - (i + 0.5) * 0.05;
    if (s < from || s > to || !solidAt(part, i)) continue;
    mn = Math.min(mn, 2 * part.outer.r[i]); mx = Math.max(mx, 2 * part.outer.r[i]);
  }
  return mx > 0 ? { min: mn, max: mx } : null;
}

export const TOOLING: Record<ToolingId, ToolingDef> = {
  'carriage-stop': {
    id: 'carriage-stop',
    name: 'Carriage stop',
    blurb: 'A block clamped to the bed: the carriage comes up against it, so shoulders and parting positions repeat.',
    effect: (q) => `the carriage lands within ±${(2 * (q.repeat ?? 0.01)).toFixed(3)} mm, not ±0.16 by eye`,
    materialId: 'steel-1018',
    drawing: [
      { kind: 'od', label: 'Body Ø', s0: 2, s1: 28, nominal: 25.4, plus: 0.2, minus: 1.0 },
      { kind: 'length', label: 'Length', nominal: 30, plus: 0.5, minus: 0.5 },
    ],
    quick: { minutes: 55, stockLen: 40, q: { repeat: 0.01 } },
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
    id: 'bar-stop',
    name: 'Bar stop',
    blurb: 'A rod in the spindle bore with a collar you set once: pull the bar out against it and every piece sticks out the same.',
    effect: (q) => `the bar comes out to within ±${(2 * (q.repeat ?? 0.01)).toFixed(3)} mm, not ±1 mm by eye`,
    materialId: 'steel-1018',
    drawing: [
      { kind: 'od', label: 'Rod Ø (fits the spindle bore)', s0: 5, s1: 140, nominal: 15.0, plus: 0.2, minus: 0.5 },
      { kind: 'length', label: 'Length', nominal: 150, plus: 2, minus: 2 },
    ],
    quick: { minutes: 45, stockLen: 70, q: { repeat: 0.01 } },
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
    id: 'mandrel',
    name: '⅝ in mandrel',
    blurb: 'A shaft between centres that bored work slides onto: turn the outside true to the bore.',
    effect: (q) => `work on it runs out ${(q.tir ?? 0.05).toFixed(3)} mm; bores Ø${(q.dia ?? 15.86).toFixed(3)}–${(q.diaMax ?? q.dia ?? 15.86).toFixed(3)} press on tight, bigger ones rock`,
    materialId: 'steel-1018',
    drawing: [
      { kind: 'od', label: 'Body Ø, a hair tapered (⅝ in work presses on)', s0: 10, s1: 95, nominal: 15.87, plus: 0.02, minus: 0.02 },
      { kind: 'length', label: 'Length', nominal: 120, plus: 1, minus: 1 },
    ],
    quick: { minutes: 90, stockLen: 130, q: { dia: 15.86, diaMax: 15.88, tir: 0.05 } },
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
      const c0 = part.centreAt?.start, c1 = part.centreAt?.end;
      let tir = 0.05;
      if (c0 && c1) {
        const k = mostOf(part, 10, 95);
        const p = poseOf(part, k);
        tir = 2 * Math.hypot(p[0] - (c0[0] + c1[0]) / 2, p[1] - (c0[1] + c1[1]) / 2) + 0.004;
      }
      if (tir > 0.05) notes.push(`The body runs out ${tir.toFixed(3)} on its centres: turn it between centres.`);
      // a mandrel is usually a hair tapered: work presses on until it's tight, wherever its bore falls in the range
      return { ok: notes.length === 0, q: { dia: b?.min ?? 0, diaMax: b?.max ?? 0, tir }, notes };
    },
  },
};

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

export const newTooling = (): Record<ToolingId, ToolingState> => ({
  'carriage-stop': { made: false, q: {}, uses: 0, minutesSaved: 0 },
  'bar-stop': { made: false, q: {}, uses: 0, minutesSaved: 0, setting: null },
  mandrel: { made: false, q: {}, uses: 0, minutesSaved: 0 },
});
