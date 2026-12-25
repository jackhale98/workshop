/**
 * sim/workpiece — profile engine for chucked round work (SIMULATION.md §2, tasks M1-01…M1-03).
 *
 * SIMPLIFICATION (for owner review; listed in docs/SLICE_NOTES.md): the keep profile is stored as a
 * radius map sampled every DZ mm along Z, not as exact lines + arcs. Tool envelopes (nose arc,
 * trailing edge) are evaluated exactly at each sample, so feature sizes are exact; only shapes
 * between samples (fillets, chamfer corners) are resolution-limited to DZ.
 *
 * Coordinates: z = 0 at the chuck jaw face, +z towards the tailstock. r = radius. All values are
 * TRUE geometry at 20 °C; the instrument layer applies temperature.
 */
import { flipRecord, type MillRecord } from './mill';
import type { PartGeom } from '../geom/history';
import { ERROR_SOURCES, type ErrSource, zeroContrib } from './errors';

export const DZ = 0.05;
export const FLAG_CHATTER = 1;
export const FLAG_BUE = 2;
export const FLAG_STALL = 4;
export const FLAG_RUB = 8;
export const FLAG_HANDFEED = 16;

export interface Surface {
  r: number[];
  ideal: number[];
  contrib: Record<ErrSource, number[]>;
  ra: number[];
  flags: number[];
  pass: number[];
  setup: number[];
  skin: number[];
  skinFactor: number[];
}

export interface FaceRec { ra: number; pass: number; label: string }

export interface Workpiece {
  id: string;
  materialId: string;
  stockDia: number;
  gripLength: number;
  n: number;
  zEnd: number;
  outer: Surface;
  inner: Surface;
  endFace: FaceRec;
  tempC: number;
  /** pose: radial offset of the stock axis from the spindle axis in the CURRENT setup (mm) */
  chuckE: number;
  setup: number;
  /** z of the jaw face: material below it is gripped (0 for bar stock, whose grip isn't modelled) */
  jawZ?: number;
  /** the face at z = 0 (a parted-off part's other end) */
  startFace?: FaceRec;
  /** set when this is a finished part put back in the chuck: it returns to the parts tray */
  origin?: { kind: 'part'; id: string; label: string; tapped: boolean; madeDay: number };
  /** how the bar was last pulled out of the chuck before this length was cut (batch work) */
  pulledBy?: 'stop' | 'rule';
  /** a single-point thread on the outside: its TPI, the helix phase of the first pass (mm, at spindle
   *  angle 0), whether that phase still means anything (false once the part has left the chuck), and
   *  whether any pass landed out of the groove */
  thread?: ThreadRec;
  /** set once the part has been held off its own axis: its history of settings, rebuilt as a solid (geom/) */
  geom?: PartGeom;
  /** this radius map is turned end for end relative to the history's frame */
  geomFlip?: boolean;
  /** what a milling cutter left on it (sim/mill), in the drawing's frame: s from the end */
  milled?: MillRecord;
  /** a block or flat bar milled straight from stock (no turning): its width and thickness */
  block?: { w: number; t: number };
  /**
   * Where each setting's axis of rotation sat, in the part's own frame (x, y mm), keyed by setup id.
   * Surfaces cut in different settings run out against each other by twice the distance between their
   * axes. Missing = the raw bar's axis (0, 0).
   */
  poses?: Record<string, [number, number]>;
  /** where the axis was when each end's centre hole was drilled (the centres put the work back on it) */
  centreAt?: { start?: [number, number]; end?: [number, number] };
}

/** The axis a setting turned about, in the part's frame. */
export const poseOf = (wp: Workpiece, setup: number): [number, number] => wp.poses?.[setup] ?? [0, 0];
export function setPose(wp: Workpiece, setup: number, p: [number, number]) {
  wp.poses = { ...(wp.poses ?? {}), [setup]: p };
}
/** The pose of the surface gripped over [z0, z1] (the setting that cut the middle of it). */
export function gripPose(wp: Workpiece, z0: number, z1: number): [number, number] {
  const i = Math.max(0, Math.min(wp.n - 1, idxAt((z0 + z1) / 2)));
  return poseOf(wp, wp.outer.setup[i]);
}
/** The setting that cut most of a surface (the bore's or the outside's own axis). */
export function mostSetup(wp: Workpiece, which: 'outer' | 'inner'): number | null {
  const m = new Map<number, number>();
  const s = which === 'outer' ? wp.outer : wp.inner;
  for (let i = 0; i < wp.n; i++) if (solidAt(wp, i) && s.r[i] > 0) m.set(s.setup[i], (m.get(s.setup[i]) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Total indicated runout of the outside at sample i, turning about the axis of `setup`. */
export function runoutAt(wp: Workpiece, i: number, setup: number): number {
  const a = poseOf(wp, wp.outer.setup[i]), b = poseOf(wp, setup);
  return 2 * Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export interface ThreadRec { tpi: number; phase: number; phaseValid: boolean; crossed: boolean; passes: number; /** metric: the pitch the chart was set for, mm */ metric?: number;
  /** how it's being cut: passes so far, the carriage now and at its furthest left, and the slides' screws on the last pass */
  at?: { n: number; c: number; zl: number; xs: number; top: number } }

export const jawFace = (wp: Workpiece) => wp.jawZ ?? 0;

/**
 * Pull the bar further out of the chuck by d mm: raw stock comes out of the jaws at z = 0 and
 * everything already there moves d further out. (Sample grid kept: the shift is rounded to DZ for
 * the surface arrays; the end-face position moves by d exactly.)
 */
export function shiftOut(wp: Workpiece, d: number): Workpiece {
  const w = cloneWp(wp);
  const k = Math.max(0, Math.round(d / DZ));
  const pre = <T,>(a: T[], v: T) => { const head = new Array(k).fill(v); a.unshift(...head); };
  pre(w.outer.r, w.stockDia / 2); pre(w.inner.r, 0);
  for (const s of [w.outer, w.inner]) {
    pre(s.ideal, NaN); pre(s.ra, 3.2); pre(s.flags, 0); pre(s.pass, -1); pre(s.setup, w.setup); pre(s.skin, 0); pre(s.skinFactor, 1);
    for (const c of ERROR_SOURCES) pre(s.contrib[c], 0);
  }
  w.n += k;
  w.zEnd += d;
  w.gripLength = Math.max(0, w.gripLength - d);
  if (w.thread) w.thread.phaseValid = false; // the chuck was opened: the thread's angle to the spindle is lost
  return w;
}

/**
 * Turn a part end for end (for chucking it the other way round). Samples are mirrored about the
 * middle of the part; the length is kept exactly; the two end faces swap.
 */
export function flipWp(wp: Workpiece): Workpiece {
  const w = cloneWp(wp);
  const m = Math.min(w.n, Math.ceil(w.zEnd / DZ - 1e-9));
  const rev = (a: number[]) => { const head = a.slice(0, m).reverse(); for (let i = 0; i < m; i++) a[i] = head[i]; };
  for (const s of [w.outer, w.inner]) {
    rev(s.r); rev(s.ideal); rev(s.ra); rev(s.flags); rev(s.pass); rev(s.setup); rev(s.skin); rev(s.skinFactor);
    for (const k of ERROR_SOURCES) rev(s.contrib[k]);
  }
  if (w.thread) w.thread.phaseValid = false;
  if (w.geom) w.geomFlip = !w.geomFlip;
  if (w.milled) w.milled = flipRecord(w.milled, w.zEnd);
  // turned end for end about a vertical line: the part's frame mirrors in y
  const my = (p?: [number, number]): [number, number] | undefined => (p ? [p[0], -p[1]] : undefined);
  if (w.poses) w.poses = Object.fromEntries(Object.entries(w.poses).map(([k, p]) => [k, my(p)!]));
  if (w.centreAt) w.centreAt = { start: my(w.centreAt.end), end: my(w.centreAt.start) };
  const end = w.endFace;
  w.endFace = w.startFace ?? { ra: 3.2, pass: -3, label: 'parted' };
  w.startFace = end;
  return w;
}

function makeSurface(n: number, r: number, ra: number): Surface {
  const contrib = Object.fromEntries(ERROR_SOURCES.map((s) => [s, new Array(n).fill(0)])) as Record<ErrSource, number[]>;
  return {
    r: new Array(n).fill(r),
    ideal: new Array(n).fill(NaN),
    contrib,
    ra: new Array(n).fill(ra),
    flags: new Array(n).fill(0),
    pass: new Array(n).fill(-1),
    setup: new Array(n).fill(0),
    skin: new Array(n).fill(0),
    skinFactor: new Array(n).fill(1),
  };
}

export function makeRoundStock(opts: {
  id: string; materialId: string; dia: number; stickout: number; gripLength: number; boreDia?: number; chuckE: number; setup: number;
}): Workpiece {
  const n = Math.ceil(opts.stickout / DZ);
  const wp: Workpiece = {
    id: opts.id,
    materialId: opts.materialId,
    stockDia: opts.dia,
    gripLength: opts.gripLength,
    n,
    zEnd: opts.stickout,
    outer: makeSurface(n, opts.dia / 2, 3.2),
    inner: makeSurface(n, (opts.boreDia ?? 0) / 2, 3.2),
    endFace: { ra: 6.3, pass: -1, label: 'sawn' },
    tempC: 20,
    chuckE: opts.chuckE,
    setup: opts.setup,
  };
  return wp;
}

export const zAt = (i: number) => (i + 0.5) * DZ;
export const idxAt = (z: number) => Math.floor(z / DZ);
export const inRange = (wp: Workpiece, i: number) => i >= 0 && i < wp.n;

/** Is there material at sample i? */
export const solidAt = (wp: Workpiece, i: number) =>
  inRange(wp, i) && zAt(i) <= wp.zEnd && wp.outer.r[i] > wp.inner.r[i] + 1e-9;

/** Deep-ish clone (structured-clone safe). */
export function cloneWp(wp: Workpiece): Workpiece {
  const cs = (s: Surface): Surface => ({
    r: s.r.slice(), ideal: s.ideal.slice(), ra: s.ra.slice(), flags: s.flags.slice(), pass: s.pass.slice(),
    setup: s.setup.slice(), skin: s.skin.slice(), skinFactor: s.skinFactor.slice(),
    contrib: Object.fromEntries(ERROR_SOURCES.map((k) => [k, s.contrib[k].slice()])) as Record<ErrSource, number[]>,
  });
  return {
    ...wp, outer: cs(wp.outer), inner: cs(wp.inner), endFace: { ...wp.endFace }, startFace: wp.startFace ? { ...wp.startFace } : undefined, thread: wp.thread ? { ...wp.thread } : undefined,
    poses: wp.poses ? { ...wp.poses } : undefined, centreAt: wp.centreAt ? { ...wp.centreAt } : undefined,
  };
}

/** Tool-shape offset from the tip at axial distance dzp ahead of the tip (nose arc then trailing edge). */
export function noseShape(dzp: number, rEps: number, trailTan = Math.tan((10 * Math.PI) / 180)): number {
  if (dzp < 0) return Infinity;
  if (dzp <= rEps) {
    const u = dzp - rEps;
    return rEps - Math.sqrt(Math.max(rEps * rEps - u * u, 0));
  }
  return (dzp - rEps) * trailTan;
}

export interface StampRecord {
  idealTip: number;
  contrib: Record<ErrSource, number>;
  ra: number;
  flags: number;
  pass: number;
  skin: number;
  skinFactor: number;
}

const TRAIL_WINDOW = 0.6; // mm of trailing edge evaluated per stamp

/**
 * Stamp an OD tool envelope with its tip at (zTip, xTip). Returns the radial volume-ish removed
 * (sum of Δr·DZ, mm²) for diagnostics. Records are written on every sample the stamp lowered.
 */
export function stampOD(wp: Workpiece, zTip: number, xTip: number, rEps: number, rec: StampRecord): number {
  return stampODShape(wp, zTip, xTip, (dz) => noseShape(dz, rEps), zTip, zTip + rEps + TRAIL_WINDOW, rec);
}

/** Threading tool: a symmetric V of the given included angle with a small flat at the tip. Height of
 *  the form above the tip at axial offset dz from the tip centre. `lean` tilts it (an unsquared tool). */
export function vShape(dz: number, flat: number, includedDeg = 60, lean = 0): number {
  const half = (includedDeg / 2) * (Math.PI / 180);
  const a = Math.abs(dz) - flat / 2;
  if (a <= 0) return 0;
  const side = half + (dz < 0 ? lean : -lean);
  return a / Math.tan(side);
}
/** How far either side of the tip a threading form is evaluated, mm. */
export const V_WINDOW = 1.9;

export interface StampStats { touched: number }
/** Stamp an OD tool of any shape: geom(z − zTip) is the height of the tool edge above its tip. */
export function stampODShape(wp: Workpiece, zTip: number, xTip: number, geomFn: (dz: number) => number, zLo: number, zHi: number, rec: StampRecord, stats?: StampStats): number {
  let removed = 0;
  const i0 = Math.max(0, idxAt(zLo));
  const i1 = Math.min(wp.n - 1, idxAt(zHi));
  const o = wp.outer;
  for (let i = i0; i <= i1; i++) {
    const z = zAt(i);
    if (z > wp.zEnd) break;
    const geom = geomFn(z - zTip);
    if (!isFinite(geom)) continue;
    const bound = xTip + geom;
    if (bound < o.r[i] - 1e-9 && o.r[i] > wp.inner.r[i]) {
      removed += (o.r[i] - Math.max(bound, wp.inner.r[i])) * DZ;
      if (stats) stats.touched++;
      if (bound <= wp.inner.r[i]) {
        o.r[i] = 0; wp.inner.r[i] = 0; // wall cut through: ring of material gone
      } else {
        o.r[i] = bound;
      }
      o.ideal[i] = rec.idealTip + geom;
      for (const k of ERROR_SOURCES) o.contrib[k][i] = rec.contrib[k];
      o.ra[i] = rec.ra; o.flags[i] = rec.flags; o.pass[i] = rec.pass; o.setup[i] = wp.setup;
      o.skin[i] = rec.skin; o.skinFactor[i] = rec.skinFactor;
    }
  }
  return removed;
}

/** Stamp an internal (boring) tool envelope; xTip is the tip's outermost radius. */
export function stampID(wp: Workpiece, zTip: number, xTip: number, rEps: number, rec: StampRecord): number {
  let removed = 0;
  const i0 = Math.max(0, idxAt(zTip));
  const i1 = Math.min(wp.n - 1, idxAt(zTip + rEps + TRAIL_WINDOW));
  const s = wp.inner;
  for (let i = i0; i <= i1; i++) {
    const z = zAt(i);
    if (z > wp.zEnd) break;
    const geom = noseShape(z - zTip, rEps);
    if (!isFinite(geom)) continue;
    const bound = xTip - geom;
    if (bound > s.r[i] + 1e-9 && wp.outer.r[i] > s.r[i]) {
      removed += (Math.min(bound, wp.outer.r[i]) - s.r[i]) * DZ;
      s.r[i] = Math.min(bound, wp.outer.r[i]);
      s.ideal[i] = rec.idealTip - geom;
      for (const k of ERROR_SOURCES) s.contrib[k][i] = rec.contrib[k];
      s.ra[i] = rec.ra; s.flags[i] = rec.flags; s.pass[i] = rec.pass; s.setup[i] = wp.setup;
    }
  }
  return removed;
}

/** Remove everything beyond z (facing to centre). */
export function faceAt(wp: Workpiece, z: number, rec: FaceRec) {
  if (z >= wp.zEnd) return 0;
  const depth = wp.zEnd - z;
  for (let i = Math.max(0, idxAt(z)); i < wp.n; i++) {
    if (zAt(i) > z) { wp.outer.r[i] = 0; wp.inner.r[i] = 0; }
  }
  wp.zEnd = z;
  wp.endFace = rec;
  return depth;
}

/** Drill on axis from the end face. */
export function drillHole(wp: Workpiece, depth: number, dia: number) {
  const r = dia / 2;
  const tipLen = r / Math.tan((59 * Math.PI) / 180);
  const zBottom = wp.zEnd - depth;
  for (let i = 0; i < wp.n; i++) {
    const z = zAt(i);
    if (z > wp.zEnd) break;
    let rr = 0;
    if (z >= zBottom) rr = r;
    else if (z >= zBottom - tipLen) rr = r * (1 - (zBottom - z) / tipLen);
    if (rr > wp.inner.r[i] && rr < wp.outer.r[i]) {
      wp.inner.r[i] = rr;
      wp.inner.ideal[i] = NaN;
      wp.inner.ra[i] = 3.2;
      wp.inner.pass[i] = -2;
      wp.inner.setup[i] = wp.setup;
      for (const k of ERROR_SOURCES) wp.inner.contrib[k][i] = 0;
    } else if (rr >= wp.outer.r[i] && wp.outer.r[i] > 0) {
      wp.inner.r[i] = wp.outer.r[i];
    }
  }
}

/** Separate everything beyond zCut + width. Returns the parted-off piece (re-based so z = 0 is its parted face). */
export function partOff(wp: Workpiece, zLeft: number, width: number, id: string): Workpiece | null {
  const zRight = zLeft + width;
  if (zRight >= wp.zEnd) {
    faceAt(wp, zLeft, { ra: 3.2, pass: -3, label: 'parted' });
    return null;
  }
  const i0 = Math.min(wp.n - 1, Math.max(0, idxAt(zRight) + 1));
  const n = Math.max(1, Math.ceil((wp.zEnd - zAt(i0) + DZ / 2) / DZ));
  const piece = cloneWp(wp);
  const sl = (s: Surface): Surface => ({
    r: s.r.slice(i0, i0 + n), ideal: s.ideal.slice(i0, i0 + n), ra: s.ra.slice(i0, i0 + n), flags: s.flags.slice(i0, i0 + n),
    pass: s.pass.slice(i0, i0 + n), setup: s.setup.slice(i0, i0 + n), skin: s.skin.slice(i0, i0 + n), skinFactor: s.skinFactor.slice(i0, i0 + n),
    contrib: Object.fromEntries(ERROR_SOURCES.map((k) => [k, s.contrib[k].slice(i0, i0 + n)])) as Record<ErrSource, number[]>,
  });
  piece.id = id;
  piece.outer = sl(wp.outer);
  piece.inner = sl(wp.inner);
  piece.n = n;
  piece.zEnd = wp.zEnd - zAt(i0) + DZ / 2;
  piece.gripLength = 0;
  piece.jawZ = 0;
  piece.startFace = { ra: 3.2, pass: -3, label: 'parted' };
  piece.origin = undefined;
  // the piece takes the end (and its centre hole); the stock gets a new, plain end
  piece.centreAt = wp.centreAt?.end ? { end: wp.centreAt.end } : undefined;
  if (wp.centreAt) wp.centreAt = { start: wp.centreAt.start };
  // stock side: the next length hasn't been pulled out yet
  wp.pulledBy = undefined;
  faceAt(wp, zLeft, { ra: 3.2, pass: -3, label: 'parted' });
  return piece;
}

/** Another piece cut on the same settings: every turned surface out by the same hair (radius, mm), the length by its own. */
export function likePart(wp: Workpiece, id: string, d: { outer: number; inner: number; length: number }): Workpiece {
  const w = cloneWp(wp);
  w.id = id;
  const k = Math.round(d.length / DZ);
  for (const [s, dr] of [[w.outer, d.outer], [w.inner, d.inner]] as const) {
    for (let i = 0; i < s.r.length; i++) if (s.r[i] > 0 && s.pass[i] !== -1) s.r[i] += dr;
    // longer or shorter at the parted end, so everything keeps its place from the other
    const fit = <T,>(a: T[]) => { if (k > 0) a.unshift(...new Array<T>(k).fill(a[0])); else if (k < 0) a.splice(0, -k); };
    fit(s.r); fit(s.ideal); fit(s.ra); fit(s.flags); fit(s.pass); fit(s.setup); fit(s.skin); fit(s.skinFactor);
    for (const c of ERROR_SOURCES) fit(s.contrib[c]);
  }
  w.n = w.outer.r.length;
  w.zEnd += d.length;
  return w;
}

/* ---------------- measurement queries (true geometry) ---------------- */

/** Sample index at distance s from the end face (towards the chuck). */
export const idxFromEnd = (wp: Workpiece, s: number) => idxAt(wp.zEnd - s);

export interface ZoneStats {
  min: number; max: number; mean: number; raMax: number; samples: number[];
}

/** Diameter statistics over a zone given as distances from the end face [s0, s1] (s0 < s1). */
export function zoneStats(wp: Workpiece, s0: number, s1: number, which: 'od' | 'id'): ZoneStats | null {
  const surf = which === 'od' ? wp.outer : wp.inner;
  const samples: number[] = [];
  let min = Infinity, max = -Infinity, sum = 0, raMax = 0;
  for (let i = idxFromEnd(wp, s1) + 1; i <= idxFromEnd(wp, s0) - 1; i++) {
    if (!inRange(wp, i) || !solidAt(wp, i)) continue;
    const d = 2 * surf.r[i];
    if (which === 'id' && d <= 0) continue;
    samples.push(i);
    min = Math.min(min, d); max = Math.max(max, d); sum += d; raMax = Math.max(raMax, surf.ra[i]);
  }
  if (!samples.length) return null;
  return { min, max, mean: sum / samples.length, raMax, samples };
}

/** Largest OD over a contact window (what calipers/mic jaws touch). */
export function odOverWindow(wp: Workpiece, s: number, halfWidth: number): number {
  let best = 0;
  for (let i = idxFromEnd(wp, s + halfWidth); i <= idxFromEnd(wp, s - halfWidth); i++) {
    if (solidAt(wp, i)) best = Math.max(best, 2 * wp.outer.r[i]);
  }
  return best;
}

export function idAt(wp: Workpiece, s: number): number {
  const i = idxFromEnd(wp, s);
  return solidAt(wp, i) ? 2 * wp.inner.r[i] : 0;
}

/** Mass of the stickout + grip, kg (grip assumed stock diameter). */
export function massKg(wp: Workpiece, density: number): number {
  let v = 0;
  for (let i = 0; i < wp.n; i++) {
    if (!solidAt(wp, i)) continue;
    v += Math.PI * (wp.outer.r[i] ** 2 - wp.inner.r[i] ** 2) * DZ;
  }
  v += Math.PI * (wp.stockDia / 2) ** 2 * wp.gripLength;
  return v * 1e-9 * density;
}

export function surfaceAreaM2(wp: Workpiece): number {
  let a = 0;
  for (let i = 0; i < wp.n; i++) if (solidAt(wp, i)) a += 2 * Math.PI * wp.outer.r[i] * DZ;
  a += Math.PI * (wp.stockDia / 2) ** 2;
  return a * 1e-6;
}

/** Shoulders: positions (distance from end) where the OD steps by more than `minStep` mm. */
export function shoulders(wp: Workpiece, minStep = 0.2): number[] {
  const out: number[] = [];
  let prev = -1;
  for (let i = idxAt(wp.zEnd) - 1; i >= 1; i--) {
    if (!solidAt(wp, i) || !solidAt(wp, i - 1)) continue;
    const step = 2 * (wp.outer.r[i - 1] - wp.outer.r[i]);
    if (step > minStep) {
      const s = wp.zEnd - (zAt(i) - DZ / 2);
      if (prev < 0 || s - prev > 1) out.push(s);
      prev = s;
    }
  }
  return out;
}

/** Mean contributions over a zone (radial mm), plus deviation from ideal. */
export function zoneContrib(wp: Workpiece, samples: number[], which: 'od' | 'id') {
  const surf = which === 'od' ? wp.outer : wp.inner;
  const c = zeroContrib();
  let dev = 0, ideal = 0, nIdeal = 0;
  for (const i of samples) {
    for (const k of ERROR_SOURCES) c[k] += surf.contrib[k][i] / samples.length;
    if (!Number.isNaN(surf.ideal[i])) {
      dev += (surf.r[i] - surf.ideal[i]);
      ideal += surf.ideal[i];
      nIdeal++;
    }
  }
  return {
    contrib: c,
    deviation: nIdeal ? dev / nIdeal : NaN,
    ideal: nIdeal ? ideal / nIdeal : NaN,
    covered: nIdeal / Math.max(samples.length, 1),
  };
}

/* ---------------- threads ---------------- */

/**
 * Pitch diameter of an outside thread between s0 and s1 from the end (mm). On a symmetric thread the
 * pitch line is where groove and land are equally wide, i.e. the median radius over whole pitches —
 * so a thin, cross-threaded land shows up as a small pitch diameter, as it does over wires.
 */
export function pitchDiameter(wp: Workpiece, s0: number, s1: number, pitch: number): number | null {
  const nP = Math.floor((s1 - s0) / pitch + 1e-9);
  if (nP < 1) return null;
  const zHi = wp.zEnd - s0, zLo = zHi - nP * pitch;
  const rs: number[] = [];
  for (let i = Math.max(0, idxAt(zLo)); i < wp.n && zAt(i) <= zHi; i++) if (solidAt(wp, i)) rs.push(wp.outer.r[i]);
  if (rs.length < 4) return null;
  rs.sort((a, b) => a - b);
  const m = rs.length >> 1;
  return rs.length % 2 ? 2 * rs[m] : rs[m - 1] + rs[m];
}

/** Major / minor diameter of a threaded zone (crest and root). */
export function threadExtremes(wp: Workpiece, s0: number, s1: number): { major: number; minor: number } | null {
  const zHi = wp.zEnd - s0, zLo = wp.zEnd - s1;
  let mx = 0, mn = Infinity;
  for (let i = Math.max(0, idxAt(zLo)); i < wp.n && zAt(i) <= zHi; i++) if (solidAt(wp, i)) { mx = Math.max(mx, wp.outer.r[i]); mn = Math.min(mn, wp.outer.r[i]); }
  return mx > 0 ? { major: 2 * mx, minor: 2 * mn } : null;
}
