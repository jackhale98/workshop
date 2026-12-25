/**
 * game/jobs — customers, key jobs, template jobs, inspection reports and pay (GAME_DESIGN §14; ECONOMY §5).
 */
import { next, pick, uniform, type RngState } from '../core/rng';
import { AXLE_STUD, M10_STUD, M12_SCREW, tryNut, type StudSpec } from '../sim/fit';

export const THREAD_SPECS: Record<ThreadKey, StudSpec> = { 'axle-stud': AXLE_STUD, m10: M10_STUD, 'm12-screw': M12_SCREW };
/** How far `over` mm of thread cut at `tpi` (25.4 / pitch) is from the same length at the nominal pitch, mm. */
export const leadError = (tpi: number, nominalPitch: number, over: number) => over * Math.abs(25.4 / tpi / nominalPitch - 1);

export const THREAD_NAMES = { 'axle-stud': '½-20 UNF', m10: 'M10 × 1.5', 'm12-screw': 'M12 × 1.75' } as const;
import { faceAngles, flatOf, holeOf, keywayOf } from '../sim/mill';
import { flipWp, idxFromEnd, poseOf, solidAt, zoneStats, type Workpiece } from '../sim/workpiece';
import { buildSolid, contoursAt } from '../geom/solid';
import { getWasm } from '../geom/wasm';
import { material } from '../content/materials';

export type CustomerId = 'neighbour' | 'bikeshop' | 'restorer' | 'makerspace' | GuestId;
/** Customers who turn up partway through a run — one per career, which one varies (game/variant). */
export type GuestId = 'boatyard' | 'clockmaker' | 'modelclub';
export const REGULARS = ['neighbour', 'bikeshop', 'restorer', 'makerspace'] as const;
export const GUESTS: GuestId[] = ['boatyard', 'clockmaker', 'modelclub'];
export type Priority = 'speed' | 'cost' | 'finish' | 'precision';

export const CUSTOMERS: Record<CustomerId, { name: string; who: string; priorities: Priority[] }> = {
  neighbour: { name: 'Mrs. Okafor (smallholding)', who: 'The neighbour', priorities: ['speed', 'cost'] },
  bikeshop: { name: 'Spoke & Chain bikes', who: 'The bike shop', priorities: ['cost', 'precision'] },
  restorer: { name: 'H. Lindqvist Restorations', who: 'The motorcycle restorer', priorities: ['precision', 'finish'] },
  makerspace: { name: 'Millbrook Makerspace', who: 'The makerspace', priorities: ['speed'] },
  boatyard: { name: 'Saltmarsh Boatyard', who: 'The boatyard', priorities: ['speed', 'cost'] },
  clockmaker: { name: 'Pendle & Daughter, clocks', who: 'The clockmaker', priorities: ['precision', 'finish'] },
  modelclub: { name: 'Ashby Model Engineers', who: 'The model engineers', priorities: ['precision'] },
};

export type Feature =
  | { kind: 'od' | 'id'; label: string; s0: number; s1: number; nominal: number; plus: number; minus: number; raMax?: number; /** where the diameter runs on the drawing (from the end), if not the whole part */ span?: [number, number] }
  | { kind: 'length'; label: string; nominal: number; plus: number; minus: number }
  /** throw: how far the outside's centre sits from the bore's centre at s from the end (an eccentric) */
  | { kind: 'ecc'; label: string; s: number; nominal: number; plus: number; minus: number; ref?: 'bore' | 'body'; sRef?: number }
  /** runout: the outside over [s0, s1] turned on the datum zone [r0, r1] (in V-blocks), total indicated */
  | { kind: 'tir'; label: string; s0: number; s1: number; r0: number; r1: number; max: number }
  /** an outside thread from the end, tried in the customer's nut */
  /** milled: a keyway along [s0, s1] (an end mill's slot): width ±, depth below the crown ±, and how far off centre */
  | { kind: 'keyway'; label: string; s0: number; s1: number; nominal: number; plus: number; minus: number; depth: number; dPlus: number; dMinus: number; sym: number }
  /** milled: a flat over [s0, s1], toleranced by the size across it */
  | { kind: 'flat'; label: string; s0: number; s1: number; nominal: number; plus: number; minus: number }
  /** milled: n faces round the part over [s0, s1] — a square (4) or hex (6) — the size across each opposite pair
   *  (nominal2: the second pair of a block that isn't square), and how true the faces are to each other, degrees */
  | { kind: 'flats'; label: string; s0: number; s1: number; n: 4 | 6 | 8; nominal: number; nominal2?: number; plus: number; minus: number; ang: number }
  /** drilled down through a block or plate: holes at (s from the end, v from the centreline), each to ± pos */
  | { kind: 'holes'; label: string; pts: [number, number][]; dia: number; pos: number }
  /** drilled across, through, at s from the end: its diameter (a drill's), and ± on where it is */
  | { kind: 'xhole'; label: string; s: number; dia: number; pos: number }
  /** turned: a groove round the outside (circlip, O-ring) from s to s + w, by the diameter at its bottom, its width (+wPlus) and where it starts (± pos) */
  | { kind: 'groove'; label: string; s: number; w: number; wPlus: number; nominal: number; plus: number; minus: number; pos: number }
  | { kind: 'thread'; label: string; spec: ThreadKey | 'custom'; /** a generated job's thread and nut, and its name */ stud?: StudSpec; name?: string; /** lead: how far N pitches may be off over this length, mm */ lead?: { over: number; max: number } };

export type ThreadKey = 'axle-stud' | 'm10' | 'm12-screw';
type ThreadFeature = Extract<Feature, { kind: 'thread' }>;
/** The thread a feature asks for, and the nut it has to run into. */
export const studOf = (f: ThreadFeature): StudSpec => f.stud ?? THREAD_SPECS[f.spec as ThreadKey];
export const threadName = (f: ThreadFeature): string => f.name ?? THREAD_NAMES[f.spec as ThreadKey];

export interface Job {
  id: string;
  customer: CustomerId;
  title: string;
  brief: string;
  kind: 'lathe';
  qty: number;
  materialId: string;
  features: Feature[];
  units: 'metric' | 'imperial';
  pay: number;
  refHours: number;
  offeredDay: number;
  deadlineDay: number;
  status: 'offered' | 'active' | 'delivered' | 'declined';
  key?: string;
  /** when it was turned down or handed back (a key job is offered again a few days later) */
  declinedDay?: number;
  dropped?: boolean;
  /** asked for this much more than was offered, % (game/money) */
  asked?: number;
  result?: DeliveryResult;
  /** a generated offer stays on the board until this day (default: three days) */
  expiresDay?: number;
  /** made from a block or flat bar straight on the mill, not turned: its section as sawn */
  stock?: { shape: 'square' | 'flat'; w: number; t: number };
  /** how a generated job was made: its shape, and how far past the shop it was pitched */
  gen?: { arch: string; tier: 'easy' | 'past' | 'far' };
}

export interface FeatureCheck { label: string; spec: string; actual: string; ok: boolean; marginal?: boolean }
export interface PartReport { partId: string; checks: FeatureCheck[]; ok: boolean; worstRatio: number; /** the roughest turned surface on the drawing, Ra µm (null: none turned, or one left as bar) */ finish?: number | null; length?: number; pulledBy?: 'stop' | 'rule' }
/** A batch of identical parts: how well the set matches (ECONOMY.md §5.2; the bike shop's spacers stack on an axle). */
export interface BatchSummary { nominal: number; plus: number; minus: number; lengths: number[]; spread: number; stack: number; matched: boolean }
export interface DeliveryResult {
  day: number; reports: PartReport[]; outcome: string; payPct: number; paid: number; relDelta: number; notes: string[];
  batch?: BatchSummary;
}

/** Parts whose lengths are all within this of each other count as a matched set. [BAL] */
export const MATCHED_SPREAD = 0.05;

const fmt = (v: number, d = 3) => v.toFixed(d);

/**
 * How far out a size is, as a share of its tolerance: 0 in the middle of the band, 1 at either limit. The band is
 * what counts, not the nominal: Ø15 +0/−0.15 is as happy at 14.85 as at 15.00, and as unhappy just past either.
 * Where nought is perfect (a throw of 0 +0.1), it's the share of the most allowed.
 */
export function bandRatio(dev: number, plus: number, minus: number, perfectIsZero = false): number {
  if (perfectIsZero) return Math.abs(dev) / Math.max(plus, 1e-6);
  return Math.abs(dev - (plus - minus) / 2) / Math.max((plus + minus) / 2, 1e-6);
}
/** Just outside: a customer grumbles and takes it. [BAL] */
const MARGINAL = 1.15;

/**
 * Customer inspection: CMM-quality truth (SIMULATION.md §10.3). The inspector turns the part to match
 * the drawing, so it's checked both ways round and the better fit is the report.
 */
export function inspectLathePart(part: Workpiece, job: Job): PartReport {
  const a = inspectOneWay(part, job, false);
  if (a.ok) return a;
  const b = inspectOneWay(part, job, true);
  return b.worstRatio < a.worstRatio ? b : a;
}

function inspectOneWay(part0: Workpiece, job: Job, turned: boolean): PartReport {
  // turned round: radius maps flip; a solid is measured from its other end
  const part = turned && !part0.geom ? flipWp(part0) : part0;
  const at = (s: number) => (turned && part0.geom ? s : part.zEnd - s);
  const checks: FeatureCheck[] = [];
  let worst = 0, finish: number | null = 0;
  if (part.materialId !== job.materialId) {
    checks.push({ label: 'Material', spec: material(job.materialId).name, actual: material(part.materialId).name, ok: false });
    worst = 99;
  }
  for (const f of job.features) {
    if (f.kind === 'length') {
      const L = part.zEnd;
      const dev = L - f.nominal;
      const ok = dev <= f.plus + 1e-9 && -dev <= f.minus + 1e-9;
      const ratio = bandRatio(dev, f.plus, f.minus);
      worst = Math.max(worst, ratio);
      checks.push({ label: f.label, spec: `${fmt(f.nominal, 2)} +${f.plus}/−${f.minus}`, actual: fmt(L, 3), ok, marginal: !ok && ratio <= MARGINAL });
      continue;
    }
    if (f.kind === 'ecc') {
      const w = getWasm();
      const solid = w && part.geom ? buildSolid(w, part.geom) : null;
      const c0 = solid ? contoursAt(solid, at(f.s)) : null;
      // measured from the bore at the same height, or from the body's outside further along
      const refC = solid && f.ref === 'body' ? contoursAt(solid, at(f.sRef ?? part.zEnd / 2)).outside : c0?.bore ?? null;
      const c = c0 ? { outside: c0.outside, bore: refC } : null;
      if (!c?.outside || !c.bore) {
        checks.push({ label: f.label, spec: `${fmt(f.nominal, 2)} ±${f.plus}`, actual: c ? 'nothing to measure from' : 'can’t measure (not off-centre)', ok: false });
        worst = Math.max(worst, 99);
        continue;
      }
      const e = Math.hypot(c.outside.cx - c.bore.cx, c.outside.cy - c.bore.cy);
      const dev = e - f.nominal;
      const ok = dev <= f.plus + 1e-9 && -dev <= f.minus + 1e-9;
      const ratio = bandRatio(dev, f.plus, f.minus, f.nominal === 0);
      worst = Math.max(worst, ratio);
      checks.push({ label: f.label, spec: `${fmt(f.nominal, 2)} ${f.nominal === 0 ? `+${f.plus}` : `±${f.plus}`}`, actual: fmt(e, 3), ok, marginal: !ok && ratio <= MARGINAL });
      continue;
    }
    if (f.kind === 'thread') {
      const spec = studOf(f);
      const r = tryNut(part, spec);
      const pdOk = r.pd != null && r.pd >= spec.pd[0] - 1e-9 && r.pd <= spec.pd[1] + 1e-9;
      const fits = r.verdict === 'good' || r.verdict === 'snug';
      const lenOk = r.threadLen >= spec.threadLen - 0.5;
      const ok = fits && lenOk;
      worst = Math.max(worst, ok ? (pdOk ? 0.5 : 0.95) : 2);
      checks.push({ label: `${f.label} — the nut`, spec: `${threadName(f)}, ${spec.threadLen} long, runs on by hand`, actual: r.feel, ok });
      if (r.pd != null) checks.push({ label: `${f.label} pitch Ø`, spec: `${fmt(spec.pd[0], 3)}–${fmt(spec.pd[1], 3)}`, actual: fmt(r.pd, 3), ok: pdOk || fits });
      if (f.lead && part.thread) {
        // the customer's check: a long nut and an indicator along the screw, or a known length of thread on a vernier
        const pitch = 25.4 / part.thread.tpi, nominal = spec.metric ?? 25.4 / spec.tpi;
        const err = leadError(part.thread.tpi, nominal, f.lead.over);
        const lok = err <= f.lead.max + 1e-9;
        worst = Math.max(worst, err / f.lead.max);
        checks.push({ label: `${f.label} lead over ${f.lead.over} mm`, spec: `within ${fmt(f.lead.max, 3)}`, actual: `${fmt(err, 3)} ${pitch > nominal ? 'long' : 'short'}`, ok: lok });
      }
      continue;
    }
    if (f.kind === 'keyway' || f.kind === 'flat' || f.kind === 'xhole' || f.kind === 'flats' || f.kind === 'holes') {
      const res = millCheck(part, f);
      for (const c of res.checks) checks.push(c);
      worst = Math.max(worst, res.worst);
      continue;
    }
    if (f.kind === 'groove') {
      const res = grooveCheck(part, f);
      for (const c of res.checks) checks.push(c);
      worst = Math.max(worst, res.worst);
      continue;
    }
    if (f.kind === 'tir') {
      const t = tirOf(part, f.s0, f.s1, f.r0, f.r1);
      const ok = t <= f.max + 1e-9;
      worst = Math.max(worst, t / Math.max(f.max, 1e-6));
      checks.push({ label: f.label, spec: `≤ ${fmt(f.max, 3)} TIR`, actual: `${fmt(t, 3)} TIR`, ok, marginal: !ok && t <= f.max * MARGINAL });
      continue;
    }
    const flat = zoneStats(part, f.s0, f.s1, f.kind);
    const surf = f.kind === 'od' ? part.outer : part.inner;
    const seen = { raMax: flat?.raMax ?? 99, cut: !!flat && flat.samples.every((i) => surf.pass[i] > 0) };
    const size = (part.geom ? solidZone(part, f.s0, f.s1, f.kind, at) : null) ?? flat;
    const z = size ? { ...size, ...seen } : null;
    if (!z || (f.kind === 'id' && z.min <= 0)) {
      checks.push({ label: f.label, spec: `Ø${fmt(f.nominal, 2)}`, actual: 'missing', ok: false });
      worst = Math.max(worst, 99);
      continue;
    }
    const hi = z.max - f.nominal, lo = z.min - f.nominal;
    const ok = hi <= f.plus + 1e-9 && -lo <= f.minus + 1e-9;
    const ratio = Math.max(bandRatio(hi, f.plus, f.minus), bandRatio(lo, f.plus, f.minus));
    worst = Math.max(worst, ratio);
    if (finish !== null) finish = z.cut ? Math.max(finish, z.raMax) : null;
    checks.push({
      label: f.label,
      spec: `Ø${fmt(f.nominal, 3)} +${f.plus}/−${f.minus}`,
      actual: z.max - z.min > 0.004 ? `Ø${fmt(z.min)}…${fmt(z.max)} (taper ${fmt(z.max - z.min)})` : `Ø${fmt(z.mean)}`,
      ok, marginal: !ok && ratio <= MARGINAL,
    });
    if (f.raMax != null) {
      const rok = z.raMax <= f.raMax;
      checks.push({ label: `${f.label} finish`, spec: `Ra ≤ ${f.raMax} µm`, actual: `Ra ${z.raMax.toFixed(2)} µm`, ok: rok, marginal: !rok && z.raMax <= f.raMax * 1.25 });
      if (!rok) worst = Math.max(worst, 1.2);
    }
  }
  if (finish === 0) finish = null;   // nothing turned on the drawing
  return { partId: part.id, checks, ok: checks.every((c) => c.ok), worstRatio: worst, finish, length: part.zEnd, pulledBy: part.pulledBy };
}

/** The groove nearest where the drawing has one, by a groove micrometer and a rule along the shaft (all from the end). */
export function grooveAt(part: Workpiece, s: number, w: number) {
  const DZ = 0.05, r = (at: number) => { const i = idxFromEnd(part, at); return i >= 0 && i < part.n && solidAt(part, i) ? part.outer.r[i] : null; };
  const from = Math.max(0.3, s - 1.2), to = Math.min(part.zEnd - 0.3, s + w + 1.2);
  let floor = Infinity, top = 0;
  for (let x = from; x <= to; x += DZ) { const v = r(x); if (v != null) { floor = Math.min(floor, v); top = Math.max(top, v); } }
  if (!isFinite(floor) || top - floor < 0.05) return null;
  const half = (floor + top) / 2;
  let a = -1, b = -1;
  for (let x = from; x <= to; x += DZ) { const v = r(x); if (v != null && v < half) { if (a < 0) a = x; b = x + DZ; } }
  // the bottom, clear of the corners
  let hi = 0; for (let x = a + 0.15; x < b - 0.15; x += DZ) hi = Math.max(hi, r(x) ?? 0);
  return { from: a, width: b - a, dia: 2 * (hi || floor), low: 2 * floor };
}

function grooveCheck(part: Workpiece, f: Extract<Feature, { kind: 'groove' }>): { checks: FeatureCheck[]; worst: number } {
  const g = grooveAt(part, f.s, f.w);
  if (!g) return { checks: [{ label: f.label, spec: `${fmt(f.w, 2)} wide, Ø${fmt(f.nominal, 2)} at the bottom`, actual: 'not there', ok: false }], worst: 99 };
  const hi = g.dia - f.nominal, lo = g.low - f.nominal;
  const dOk = hi <= f.plus + 1e-9 && -lo <= f.minus + 1e-9, dr = Math.max(bandRatio(hi, f.plus, f.minus), bandRatio(lo, f.plus, f.minus));
  const wd = g.width - f.w, wOk = wd <= f.wPlus + 0.026 && wd >= -0.026, off = Math.abs(g.from - f.s), pOk = off <= f.pos + 0.026;
  return {
    checks: [
      { label: `${f.label} width`, spec: `${fmt(f.w, 2)} +${f.wPlus}/−0`, actual: fmt(g.width, 2), ok: wOk },
      { label: `${f.label} bottom Ø`, spec: `Ø${fmt(f.nominal, 2)} +${f.plus}/−${f.minus}`, actual: `Ø${fmt(g.dia)}`, ok: dOk, marginal: !dOk && dr <= MARGINAL },
      { label: `${f.label} from the end`, spec: `${fmt(f.s, 1)} ±${f.pos}`, actual: fmt(g.from, 2), ok: pOk },
    ],
    worst: Math.max(dr, wOk ? 0.5 : 2, pOk ? off / f.pos * 0.8 : 2),
  };
}

/** The part's radius over [s0, s1] (the crown a keyway is cut from), from what was turned. */
function radiusOver(part: Workpiece, s0: number, s1: number) {
  const z = zoneStats(part, Math.max(0.5, s0), Math.max(Math.max(0.5, s0) + 0.5, s1), 'od');
  return (z?.max ?? part.stockDia) / 2;
}

/** How far a face stands from the part's centre at that angle: cut (the highest of it), or as it was. */
function faceTop(part: Workpiece, rec: NonNullable<Workpiece['milled']>, s0: number, s1: number, a: number) {
  const quarter = Math.round(a / 90) % 2 !== 0;
  const b = part.block;
  const R = b ? (quarter ? b.w / 2 : b.t / 2) : radiusOver(part, s0, s1);
  const halfW = b ? (quarter ? b.t / 2 : b.w / 2) : R;
  const fl = flatOf(rec, R, s0, s1, a, R, halfW);
  return fl ? fl.top : R;
}

/** A milled feature checked from what the cutter left (sim/mill). */
function millCheck(part: Workpiece, f: Extract<Feature, { kind: 'keyway' | 'flat' | 'xhole' | 'flats' | 'holes' }>): { checks: FeatureCheck[]; worst: number } {
  const rec = part.milled;
  const none = (what: string) => ({ checks: [{ label: f.label, spec: what, actual: 'not there', ok: false }], worst: 99 });
  const band = (v: number, nom: number, plus: number, minus: number) => {
    const dev = v - nom, ok = dev <= plus + 1e-9 && -dev <= minus + 1e-9, r = bandRatio(dev, plus, minus);
    return { ok, r, marginal: !ok && r <= MARGINAL };
  };
  if (f.kind === 'keyway') {
    const spec = `${fmt(f.nominal, 2)} +${f.plus}/−${f.minus} wide`;
    const R = radiusOver(part, f.s0, f.s1);
    const k = rec ? keywayOf(rec, R, f.s0, f.s1) : null;
    if (!k) return none(spec);
    const w = band(k.width, f.nominal, f.plus, f.minus), d = band(k.depth, f.depth, f.dPlus, f.dMinus);
    const sOk = Math.abs(k.off) <= f.sym + 1e-9;
    const lenOk = k.from <= f.s0 + 0.6 && k.from >= f.s0 - 0.6 && k.to >= f.s1 - 0.6 && k.to <= f.s1 + 0.6;
    return {
      checks: [
        { label: `${f.label} width`, spec, actual: fmt(k.width), ok: w.ok, marginal: w.marginal },
        { label: `${f.label} depth`, spec: `${fmt(f.depth, 2)} +${f.dPlus}/−${f.dMinus}`, actual: fmt(k.depth), ok: d.ok, marginal: d.marginal },
        { label: `${f.label} on centre`, spec: `within ${f.sym}`, actual: `${fmt(Math.abs(k.off))} off`, ok: sOk },
        { label: `${f.label} runs`, spec: `${fmt(f.s0, 1)} to ${fmt(f.s1, 1)} ±0.5`, actual: `${fmt(k.from, 1)} to ${fmt(k.to, 1)}`, ok: lenOk },
      ],
      worst: Math.max(w.r, d.r, Math.abs(k.off) / Math.max(f.sym, 1e-6), lenOk ? 0 : 2),
    };
  }
  if (f.kind === 'flat') {
    const spec = `${fmt(f.nominal, 2)} +${f.plus}/−${f.minus} across`;
    const R = radiusOver(part, f.s0, f.s1);
    const fl = rec ? flatOf(rec, R, f.s0, f.s1) : null;
    if (!fl || fl.across > 2 * R - 0.01) return none(spec);
    const b = band(fl.across, f.nominal, f.plus, f.minus);
    return { checks: [{ label: f.label, spec, actual: `${fmt(fl.across)} across`, ok: b.ok, marginal: b.marginal }], worst: b.r };
  }
  if (f.kind === 'flats') {
    const name = f.n === 4 ? 'square' : f.n === 6 ? 'hex' : 'octagon';
    const spec = `${fmt(f.nominal, 2)}${f.nominal2 ? ` × ${fmt(f.nominal2, 2)}` : ''} ±${f.plus} across, faces true to ${f.ang}°`;
    if (!rec) return none(spec);
    const angs = faceAngles(rec, f.s0, f.s1);
    if (angs.length < f.n) return { checks: [{ label: f.label, spec, actual: `${angs.length} of ${f.n} faces`, ok: false }], worst: 99 };
    // half of the faces, each with the one opposite it
    const base = angs[0], step = 360 / f.n;
    const near = (a: number) => angs.reduce((b, x) => (Math.abs(((x - a + 540) % 360) - 180) < Math.abs(((b - a + 540) % 360) - 180) ? x : b), angs[0]);
    const off = Math.max(...Array.from({ length: f.n }, (_, k) => Math.abs(((near(base + k * step) - (base + k * step) + 540) % 360) - 180)));
    const checks: FeatureCheck[] = []; let worst = off / Math.max(f.ang, 1e-6);
    for (let k = 0; k < f.n / 2; k++) {
      const a = near(base + k * step), b = near(base + k * step + 180);
      const ta = faceTop(part, rec, f.s0, f.s1, a), tb = faceTop(part, rec, f.s0, f.s1, b);
      const across = ta + tb, nom = k % 2 === 1 && f.nominal2 ? f.nominal2 : f.nominal;
      const r = band(across, nom, f.plus, f.minus);
      checks.push({ label: `${f.label} across ${k + 1}`, spec: `${fmt(nom, 2)} ±${f.plus}`, actual: fmt(across), ok: r.ok, marginal: r.marginal });
      worst = Math.max(worst, r.r);
    }
    checks.push({ label: `${f.label} faces true`, spec: `within ${f.ang}° (a ${name})`, actual: `${off.toFixed(2)}° out`, ok: off <= f.ang });
    return { checks, worst };
  }
  if (f.kind === 'holes') {
    const T = part.block ? part.block.t / 2 : part.stockDia / 2;
    const checks: FeatureCheck[] = []; let worst = 0;
    f.pts.forEach(([su, sv], k) => {
      const h = rec ? holeOf(rec, T, su, sv, -T) : null;
      const spec = `Ø${f.dia} through at ${fmt(su, 1)}, ${sv === 0 ? 'on the centreline' : `${fmt(sv, 1)} across`} ±${f.pos}`;
      if (!h) { checks.push({ label: `${f.label} ${k + 1}`, spec, actual: 'not there', ok: false }); worst = 99; return; }
      const miss = Math.hypot(h.at - su, h.off - sv);
      const ok = h.through && miss <= f.pos && h.dia >= f.dia - 0.01 && h.dia <= f.dia + 0.15;
      checks.push({ label: `${f.label} ${k + 1}`, spec, actual: `Ø${fmt(h.dia, 2)} ${h.through ? 'through' : 'not through'}, ${fmt(miss, 2)} off`, ok });
      worst = Math.max(worst, ok ? miss / Math.max(f.pos, 1e-6) : 2);
    });
    return { checks, worst };
  }
  const R = radiusOver(part, f.s - 2, f.s + 2);
  const spec = `Ø${f.dia} through, ${fmt(f.s, 1)} ±${f.pos} from the end`;
  const h = rec ? holeOf(rec, R, f.s) : null;
  if (!h) return none(spec);
  const posOk = Math.abs(h.at - f.s) <= f.pos + 1e-9, dOk = h.dia >= f.dia - 0.01 && h.dia <= f.dia + 0.15;
  const ok = posOk && dOk && h.through;
  return {
    checks: [{ label: f.label, spec, actual: `Ø${fmt(h.dia, 2)} ${h.through ? 'through' : 'not through'}, at ${fmt(h.at, 2)}${Math.abs(h.off) > 0.1 ? `, ${fmt(Math.abs(h.off), 2)} off the axis` : ''}`, ok }],
    worst: ok ? Math.abs(h.at - f.s) / Math.max(f.pos, 1e-6) : 2,
  };
}

/**
 * Runout of one zone with the part turned on another (the datum, in V-blocks): twice the distance between
 * the axes the two were cut about, at worst, plus what any surface shows on its own (bearings, a hair). mm
 */
export function tirOf(part: Workpiece, s0: number, s1: number, r0: number, r1: number): number {
  const setups = (a: number, b: number) => {
    const out = new Map<number, number>();
    for (let s = a; s <= b; s += 0.5) {
      const i = idxFromEnd(part, s);
      if (i < 0 || i >= part.n || !solidAt(part, i)) continue;
      const k = part.outer.setup[i];
      out.set(k, (out.get(k) ?? 0) + 1);
    }
    return out;
  };
  const ref = [...setups(r0, r1).entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  if (ref == null) return 99;
  let worst = 0;
  for (const k of setups(s0, s1).keys()) {
    const a = poseOf(part, k), b = poseOf(part, ref);
    worst = Math.max(worst, 2 * Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  return worst + 0.004;
}

/** A zone measured on a part that isn't round: the outside or bore contour's diameter at a few heights. */
function solidZone(part: Workpiece, s0: number, s1: number, kind: 'od' | 'id', at: (s: number) => number) {
  const w = getWasm(); if (!w || !part.geom) return null;
  const solid = buildSolid(w, part.geom);
  const ds: number[] = [];
  for (const s of [s0, (s0 + s1) / 2, s1]) {
    const c = contoursAt(solid, at(s));
    const d = kind === 'od' ? c.outside?.width : c.bore?.width;
    if (d) ds.push(d);
  }
  if (!ds.length) return null;
  return { min: Math.min(...ds), max: Math.max(...ds), mean: ds.reduce((a, b) => a + b, 0) / ds.length };
}

/** A finish worth remarking on: every turned surface at least this smooth, Ra µm. [BAL] */
export const FINE_FINISH = 1.6;

/** ECONOMY.md §5.2 delivery outcomes. */
export function settle(job: Job, reports: PartReport[], day: number, priorities: Priority[]): DeliveryResult {
  const notes: string[] = [];
  const allOk = reports.every((r) => r.ok);
  const fitsButMarginal = reports.every((r) => r.checks.filter((c) => !c.ok).every((c) => c.marginal));
  const lateDays = Math.max(0, day - job.deadlineDay);
  const when = lateDays > 0 ? `${lateDays} day${lateDays > 1 ? 's' : ''} late` : 'on time';
  let payPct = 1, rel = 4, outcome = `In spec, ${when}`;
  if (!allOk && fitsButMarginal) { payPct = 0.85; rel = 1; outcome = 'A hair out of spec: accepted with remarks'; }
  else if (!allOk) {
    const nearly = reports.every((r) => r.worstRatio < 2);
    if (nearly) { payPct = 0.6; rel = -3; outcome = 'Out of spec: accepted at reduced pay'; }
    else { payPct = 0; rel = -6; outcome = 'Rejected: rework it and deliver it again'; }
  } else if (priorities.includes('precision') && reports.every((r) => r.worstRatio < 0.5)) {
    payPct = 1.15; rel = 7; outcome = 'In spec, comfortably inside tolerance (bonus)';
  } else if (priorities.includes('finish') && reports.every((r) => r.finish != null && r.finish <= FINE_FINISH)) {
    payPct = 1.1; rel = 6; outcome = 'In spec, and they’re pleased with the finish (bonus)';
  }
  const hurry = priorities.includes('speed');
  if (lateDays > 0 && payPct > 0) {
    // a customer in a hurry minds lateness twice as much
    payPct = Math.min(payPct, Math.max(0.5, payPct - (hurry ? 0.2 : 0.1) * lateDays));
    rel -= Math.min(hurry ? 16 : 10, (hurry ? 4 : 2) * lateDays);
    if (!outcome.includes('late')) notes.push(`${lateDays} day${lateDays > 1 ? 's' : ''} late.`);
  } else if (hurry && payPct >= 1 && job.deadlineDay - day >= 2) {
    rel += 2;
    notes.push('Early: they were glad of it.');
  }
  let batch: BatchSummary | undefined;
  const lf = job.features.find((f) => f.kind === 'length');
  if (lf && reports.length > 1 && reports.every((r) => r.length != null)) {
    const lengths = reports.map((r) => r.length!);
    const spread = Math.max(...lengths) - Math.min(...lengths);
    const stack = lengths.reduce((a, b) => a + b, 0);
    batch = { nominal: lf.nominal, plus: lf.plus, minus: lf.minus, lengths, spread, stack, matched: spread <= MATCHED_SPREAD };
    const n = lengths.length;
    if (batch.matched) { if (allOk) rel += 2; notes.push(`A matched set: all ${n} within ${spread.toFixed(3)} mm of each other.`); }
    else if (payPct > 0) notes.push(`The lengths vary by ${spread.toFixed(2)} mm; stacked, the ${n} come to ${stack.toFixed(2)} mm against ${(n * lf.nominal).toFixed(2)}.`);
  }
  return { day, reports, outcome, payPct, paid: Math.round(job.pay * payPct), relDelta: rel, notes, batch };
}

/* ---------------- authored key jobs ---------------- */

const jid = (p: string, rng: RngState) => `${p}-${Math.floor(next(rng) * 2 ** 32).toString(36)}`;

export function keyJob(key: string, day: number): Job {
  const base = { offeredDay: day, status: 'offered' as const, key, id: `key-${key}` };
  switch (key) {
    case 'octagon':
      return { ...base, customer: 'makerspace', title: 'Octagon for a regulator handle', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'One of our members is building a live-steam loco and wants the regulator handle’s boss octagonal — eight faces, 18 across, true to each other. The collet blocks only do fours and sixes. If your mill had a dividing head…',
        features: [
          { kind: 'od', label: 'Shaft Ø', s0: 17.5, s1: 48.5, nominal: 20, plus: 0, minus: 0.08 },
          { kind: 'flats', label: 'Octagon', s0: 0, s1: 16, n: 8, nominal: 18, plus: 0.05, minus: 0.05, ang: 0.5 },
          { kind: 'length', label: 'Length', nominal: 50, plus: 0.3, minus: 0.3 },
        ],
        pay: 160, refHours: 3, deadlineDay: day + 14 };
    case 'hingepin':
      return { ...base, customer: 'neighbour', title: 'Gate hinge pin', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'The pin in my top gate’s hinge has rusted half through and the gate drags on the ground. Could you turn me a new one? The hinge takes a 15 mm pin — it has to slide in without flopping about. I’ve left the old one on your bench.',
        features: [
          { kind: 'od', label: 'Pin Ø', s0: 2, s1: 47, nominal: 15.0, plus: 0.0, minus: 0.15 },
          { kind: 'length', label: 'Length', nominal: 50.0, plus: 0.5, minus: 0.5 },
        ],
        pay: 25, refHours: 0.75, deadlineDay: day + 2 };
    case 'spacers':
      return { ...base, customer: 'bikeshop', title: 'Hub spacers ×4', kind: 'lathe', qty: 4, materialId: 'al-6061', units: 'metric',
        brief: 'Four axle spacers for a hub conversion — they have to be the same length, they stack on the axle. Aluminium is fine. Drawing attached.',
        features: [
          { kind: 'od', label: 'Outside Ø', s0: 1, s1: 11, nominal: 19.0, plus: 0.05, minus: 0.05 },
          { kind: 'id', label: 'Bore Ø', s0: 1, s1: 11, nominal: 10.4, plus: 0.15, minus: 0.1 },
          { kind: 'length', label: 'Length', nominal: 12.0, plus: 0.1, minus: 0.1 },
        ],
        pay: 70, refHours: 2.0, deadlineDay: day + 4 };
    case 'bushing':
      return { ...base, customer: 'restorer', title: 'Kickstart bushing (precision)', kind: 'lathe', qty: 1, materialId: 'bronze-932', units: 'imperial',
        brief: 'A bronze bushing for a 1950s kickstart. The OD is a press fit — it has to be right. I’ll check it with my own micrometer.',
        features: [
          { kind: 'od', label: 'Outside Ø', s0: 1.5, s1: 18.5, nominal: 22.0, plus: 0.01, minus: 0.01, raMax: 1.6 },
          { kind: 'id', label: 'Bore Ø', s0: 1.5, s1: 18.5, nominal: 12.7, plus: 0.08, minus: 0.0 },
          { kind: 'length', label: 'Length', nominal: 20.0, plus: 0.1, minus: 0.1 },
        ],
        pay: 95, refHours: 2.0, deadlineDay: day + 5 };
    case 'eccentric':
      return { ...base, customer: 'restorer', title: 'Oil-pump eccentric (four-jaw)', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'The oil pump on the ’52 twin is driven by a little eccentric on the crank, and mine is worn oval. Steel, 16 long, a 10 mm bore through on the crank’s axis, and a boss Ø18 for the pump strap, thrown 2 mm off the bore. The rest stays at bar size as a flange. The throw is what matters.',
        features: [
          { kind: 'ecc', label: 'Throw (boss to bore)', s: 4, nominal: 2.0, plus: 0.05, minus: 0.05 },
          { kind: 'od', label: 'Boss Ø', s0: 1.5, s1: 6.5, nominal: 18.0, plus: 0.05, minus: 0.05 },
          { kind: 'id', label: 'Bore Ø', s0: 1.5, s1: 14.5, nominal: 10.0, plus: 0.08, minus: 0.0 },
          { kind: 'length', label: 'Length', nominal: 16.0, plus: 0.1, minus: 0.1 },
        ],
        pay: 140, refHours: 3.0, deadlineDay: day + 7 };
    case 'block':
      return { ...base, customer: 'makerspace', title: 'Spigot block (four-jaw)', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'A mounting block for the big printer’s frame: a 1 in square steel block, 40 long, with a Ø16 spigot turned on one end to go into a bearing. The spigot has to be on the middle of the square or the frame twists. Sawn blocks are in the market.',
        features: [
          { kind: 'od', label: 'Spigot Ø', s0: 1.5, s1: 10.5, nominal: 16.0, plus: 0.0, minus: 0.05 },
          { kind: 'ecc', label: 'Spigot on the square’s centre', s: 6, ref: 'body', sRef: 30, nominal: 0, plus: 0.1, minus: 0 },
          { kind: 'length', label: 'Length', nominal: 40.0, plus: 0.2, minus: 0.2 },
        ],
        pay: 75, refHours: 2.0, deadlineDay: day + 5 };
    case 'axle':
      return { ...base, customer: 'makerspace', title: 'Printer axle (150 long)', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'The big printer’s Y axle: a plain steel shaft, Ø12 and 150 long, running in two linear bearings. Not over 12.00 anywhere, and not more than 0.03 under anywhere along it, or the carriage rocks. There’s 5/8 in bar in the market.',
        features: [
          { kind: 'od', label: 'Shaft Ø, end to end', s0: 3, s1: 147, nominal: 12.0, plus: 0.0, minus: 0.03 },
          { kind: 'length', label: 'Length', nominal: 150.0, plus: 0.5, minus: 0.5 },
        ],
        pay: 90, refHours: 2.5, deadlineDay: day + 6 };
    case 'shaft':
      return { ...base, customer: 'restorer', title: 'Magneto drive shaft', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'The magneto drive shaft on the ’52 twin: 120 long, a Ø15 body, and a Ø10 journal at each end, 18 long, that run in bushes. The two journals must run true to each other within 0.02 — I’ll put it in V-blocks on one and clock the other.',
        features: [
          { kind: 'od', label: 'Journal A Ø', s0: 1.5, s1: 17, nominal: 10.0, plus: 0.0, minus: 0.02, span: [0, 18] },
          { kind: 'od', label: 'Journal B Ø', s0: 103, s1: 118.5, nominal: 10.0, plus: 0.0, minus: 0.02, span: [102, 120] },
          { kind: 'od', label: 'Body Ø', s0: 25, s1: 95, nominal: 15.0, plus: 0.1, minus: 0.1, span: [18, 102] },
          { kind: 'tir', label: 'Journal A on journal B', s0: 2, s1: 16, r0: 104, r1: 118, max: 0.02 },
          { kind: 'length', label: 'Length', nominal: 120.0, plus: 0.2, minus: 0.2 },
        ],
        pay: 140, refHours: 3.5, deadlineDay: day + 7 };
    case 'adjuster':
      return { ...base, customer: 'bikeshop', title: 'Axle adjuster stud ½-20', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'imperial',
        brief: 'A chain adjuster stud for a track bike: ½ in steel, 40 long, threaded ½-20 UNF for 20 from one end. My nut’s on your bench — it has to run on by hand, all the way, without rocking.',
        features: [
          { kind: 'thread', label: 'Thread', spec: 'axle-stud' },
          { kind: 'length', label: 'Length', nominal: 40.0, plus: 0.3, minus: 0.3 },
        ],
        pay: 60, refHours: 1.5, deadlineDay: day + 4 };
    case 'mbolt':
      return { ...base, customer: 'restorer', title: 'Metric axle stud M10 × 1.5', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'The Benelli’s rear brake anchor stud: M10 × 1.5, 45 long, threaded 25 from one end. Everything on that bike is metric and nobody near here has a metric lathe. Here’s a nut.',
        features: [
          { kind: 'thread', label: 'Thread', spec: 'm10' },
          { kind: 'length', label: 'Length', nominal: 45.0, plus: 0.3, minus: 0.3 },
        ],
        pay: 120, refHours: 2.0, deadlineDay: day + 14 };
    case 'feedscrew':
      return { ...base, customer: 'makerspace', title: 'Metric feed screw M12 × 1.75', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'For the little milling table we’re building: an M12 × 1.75 feed screw, 150 long, threaded 110. Its dial reads in hundredths, so the lead has to be right — within 0.02 over 100 mm. The nut’s here.',
        features: [
          { kind: 'thread', label: 'Thread', spec: 'm12-screw', lead: { over: 100, max: 0.02 } },
          { kind: 'length', label: 'Length', nominal: 150.0, plus: 0.5, minus: 0.5 },
        ],
        pay: 220, refHours: 4.0, deadlineDay: day + 10 };
    case 'pin':
      return { ...base, customer: 'makerspace', title: 'Hinge pin for the laser-cutter lid', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric',
        brief: 'Our laser-cutter lid hinge pin sheared. Needs to be 12 mm, 45 long. Not fussy, but it has to slide into the hinge.',
        features: [
          { kind: 'od', label: 'Pin Ø', s0: 2, s1: 43, nominal: 12.0, plus: 0.0, minus: 0.06 },
          { kind: 'length', label: 'Length', nominal: 45.0, plus: 0.3, minus: 0.3 },
        ],
        pay: 40, refHours: 1.0, deadlineDay: day + 3 };
  }
  throw new Error(`unknown key job ${key}`);
}
