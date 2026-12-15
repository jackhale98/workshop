/**
 * game/jobs — customers, key jobs, template jobs, inspection reports and pay (GAME_DESIGN §14; ECONOMY §5).
 */
import { next, pick, uniform, type RngState } from '../core/rng';
import { AXLE_STUD, M10_STUD, M12_SCREW, tryNut, type StudSpec } from '../sim/fit';

export const THREAD_SPECS: Record<'axle-stud' | 'm10' | 'm12-screw', StudSpec> = { 'axle-stud': AXLE_STUD, m10: M10_STUD, 'm12-screw': M12_SCREW };
/** How far `over` mm of thread cut at `tpi` (25.4 / pitch) is from the same length at the nominal pitch, mm. */
export const leadError = (tpi: number, nominalPitch: number, over: number) => over * Math.abs(25.4 / tpi / nominalPitch - 1);

export const THREAD_NAMES = { 'axle-stud': '½-20 UNF', m10: 'M10 × 1.5', 'm12-screw': 'M12 × 1.75' } as const;
import { flipWp, idxFromEnd, poseOf, solidAt, zoneStats, type Workpiece } from '../sim/workpiece';
import { buildSolid, contoursAt } from '../geom/solid';
import { getWasm } from '../geom/wasm';
import { material } from '../content/materials';

export type CustomerId = 'neighbour' | 'bikeshop' | 'restorer' | 'makerspace';
export type Priority = 'speed' | 'cost' | 'finish' | 'precision';

export const CUSTOMERS: Record<CustomerId, { name: string; who: string; priorities: Priority[] }> = {
  neighbour: { name: 'Mrs. Okafor (smallholding)', who: 'The neighbour', priorities: ['speed', 'cost'] },
  bikeshop: { name: 'Spoke & Chain bikes', who: 'The bike shop', priorities: ['cost', 'precision'] },
  restorer: { name: 'H. Lindqvist Restorations', who: 'The motorcycle restorer', priorities: ['precision', 'finish'] },
  makerspace: { name: 'Millbrook Makerspace', who: 'The makerspace', priorities: ['speed'] },
};

export type Feature =
  | { kind: 'od' | 'id'; label: string; s0: number; s1: number; nominal: number; plus: number; minus: number; raMax?: number; /** where the diameter runs on the drawing (from the end), if not the whole part */ span?: [number, number] }
  | { kind: 'length'; label: string; nominal: number; plus: number; minus: number }
  /** throw: how far the outside's centre sits from the bore's centre at s from the end (an eccentric) */
  | { kind: 'ecc'; label: string; s: number; nominal: number; plus: number; minus: number; ref?: 'bore' | 'body'; sRef?: number }
  /** runout: the outside over [s0, s1] turned on the datum zone [r0, r1] (in V-blocks), total indicated */
  | { kind: 'tir'; label: string; s0: number; s1: number; r0: number; r1: number; max: number }
  /** an outside thread from the end, tried in the customer's nut */
  | { kind: 'thread'; label: string; spec: 'axle-stud' | 'm10' | 'm12-screw'; /** lead: how far N pitches may be off over this length, mm */ lead?: { over: number; max: number } };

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
  result?: DeliveryResult;
}

export interface FeatureCheck { label: string; spec: string; actual: string; ok: boolean; marginal?: boolean }
export interface PartReport { partId: string; checks: FeatureCheck[]; ok: boolean; worstRatio: number; length?: number; pulledBy?: 'stop' | 'rule' }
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
  let worst = 0;
  for (const f of job.features) {
    if (f.kind === 'length') {
      const L = part.zEnd;
      const dev = L - f.nominal;
      const tol = dev >= 0 ? f.plus : f.minus;
      const ok = dev <= f.plus + 1e-9 && -dev <= f.minus + 1e-9;
      worst = Math.max(worst, Math.abs(dev) / Math.max(tol, 1e-6));
      checks.push({ label: f.label, spec: `${fmt(f.nominal, 2)} +${f.plus}/−${f.minus}`, actual: fmt(L, 3), ok });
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
      worst = Math.max(worst, Math.abs(dev) / Math.max(dev >= 0 ? f.plus : f.minus, 1e-6));
      checks.push({ label: f.label, spec: `${fmt(f.nominal, 2)} ±${f.plus}`, actual: fmt(e, 3), ok });
      continue;
    }
    if (f.kind === 'thread') {
      const spec = THREAD_SPECS[f.spec];
      const r = tryNut(part, spec);
      const pdOk = r.pd != null && r.pd >= spec.pd[0] - 1e-9 && r.pd <= spec.pd[1] + 1e-9;
      const fits = r.verdict === 'good' || r.verdict === 'snug';
      const lenOk = r.threadLen >= spec.threadLen - 0.5;
      const ok = fits && lenOk;
      worst = Math.max(worst, ok ? (pdOk ? 0.5 : 0.95) : 2);
      checks.push({ label: `${f.label} — the nut`, spec: `${THREAD_NAMES[f.spec]}, ${spec.threadLen} long, runs on by hand`, actual: r.feel, ok });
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
    if (f.kind === 'tir') {
      const t = tirOf(part, f.s0, f.s1, f.r0, f.r1);
      const ok = t <= f.max + 1e-9;
      worst = Math.max(worst, t / Math.max(f.max, 1e-6));
      checks.push({ label: f.label, spec: `≤ ${fmt(f.max, 3)} TIR`, actual: `${fmt(t, 3)} TIR`, ok });
      continue;
    }
    const z = part.geom ? solidZone(part, f.s0, f.s1, f.kind, at) ?? zoneStats(part, f.s0, f.s1, f.kind) : zoneStats(part, f.s0, f.s1, f.kind);
    if (!z || (f.kind === 'id' && z.min <= 0)) {
      checks.push({ label: f.label, spec: `Ø${fmt(f.nominal, 2)}`, actual: 'missing', ok: false });
      worst = Math.max(worst, 99);
      continue;
    }
    const hi = z.max - f.nominal, lo = z.min - f.nominal;
    const ok = hi <= f.plus + 1e-9 && -lo <= f.minus + 1e-9;
    const ratio = Math.max(hi > 0 ? hi / Math.max(f.plus, 1e-6) : 0, lo < 0 ? -lo / Math.max(f.minus, 1e-6) : 0);
    worst = Math.max(worst, ratio);
    checks.push({
      label: f.label,
      spec: `Ø${fmt(f.nominal, 3)} +${f.plus}/−${f.minus}`,
      actual: z.max - z.min > 0.004 ? `Ø${fmt(z.min)}…${fmt(z.max)} (taper ${fmt(z.max - z.min)})` : `Ø${fmt(z.mean)}`,
      ok,
    });
    if (f.raMax != null) {
      const rok = z.raMax <= f.raMax;
      checks.push({ label: `${f.label} finish`, spec: `Ra ≤ ${f.raMax} µm`, actual: `Ra ${z.raMax.toFixed(2)} µm`, ok: rok });
      if (!rok) worst = Math.max(worst, 1.2);
    }
  }
  return { partId: part.id, checks, ok: checks.every((c) => c.ok), worstRatio: worst, length: part.zEnd, pulledBy: part.pulledBy };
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
  return { min: Math.min(...ds), max: Math.max(...ds), mean: ds.reduce((a, b) => a + b, 0) / ds.length, raMax: 1.6 };
}

/** ECONOMY.md §5.2 delivery outcomes. */
export function settle(job: Job, reports: PartReport[], day: number, priorities: Priority[]): DeliveryResult {
  const notes: string[] = [];
  const allOk = reports.every((r) => r.ok);
  const fitsButMarginal = reports.every((r) => r.checks.filter((c) => !c.ok).every((c) => c.marginal));
  const lateDays = Math.max(0, day - job.deadlineDay);
  let payPct = 1, rel = 4, outcome = 'In spec, on time';
  if (!allOk && fitsButMarginal) { payPct = 0.85; rel = 1; outcome = 'Accepted with remarks'; }
  else if (!allOk) {
    const nearly = reports.every((r) => r.worstRatio < 2);
    if (nearly) { payPct = 0.6; rel = -3; outcome = 'Out of spec — accepted at reduced pay'; }
    else { payPct = 0; rel = -6; outcome = 'Rejected — rework and redeliver before the deadline'; }
  } else if (priorities.includes('precision') && reports.every((r) => r.worstRatio < 0.5)) {
    payPct = 1.15; rel = 7; outcome = 'In spec — comfortably inside tolerance (bonus)';
  } else if (priorities.includes('finish') && reports.every((r) => r.checks.every((c) => c.ok))) {
    payPct = 1.1; rel = 6; outcome = 'In spec — customer pleased with the finish (bonus)';
  }
  if (lateDays > 0 && payPct > 0) {
    payPct = Math.max(0.5, payPct - 0.1 * lateDays);
    rel -= 2 * lateDays;
    notes.push(`${lateDays} day(s) late.`);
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

/* ---------------- template jobs (D4; ECONOMY §5.3 safety net) ---------------- */

const SHOP_RATE = 20; // ¤ per shop hour [BAL]

export function templateJob(rng: RngState, day: number, capabilityTol: number): Job {
  const kind = pick(rng, ['spacer', 'bushing', 'pin'] as const);
  const cust: CustomerId = kind === 'pin' ? 'makerspace' : pick(rng, ['bikeshop', 'neighbour', 'makerspace'] as const);
  const mat = pick(rng, kind === 'bushing' ? ['brass-360', 'bronze-932'] : ['al-6061', 'steel-1018', 'steel-12l14']);
  const tol = Math.max(capabilityTol, 0.02) * (next(rng) < 0.25 ? 0.6 : 1); // occasional stretch job
  const qty = kind === 'pin' ? 1 : pick(rng, [1, 2, 3]);
  const od = Math.round(uniform(rng, 12, 23) * 2) / 2;
  const len = Math.round(uniform(rng, 8, kind === 'pin' ? 40 : 20));
  const features: Feature[] = [{ kind: 'od', label: 'Outside Ø', s0: 1, s1: len - 1, nominal: od, plus: +tol.toFixed(2), minus: +tol.toFixed(2) }];
  if (kind !== 'pin') {
    const bore = Math.round(Math.min(od - 5, uniform(rng, 10, 14)) * 10) / 10;
    features.push({ kind: 'id', label: 'Bore Ø', s0: 1, s1: len - 1, nominal: bore, plus: 0.15, minus: 0 });
  }
  features.push({ kind: 'length', label: 'Length', nominal: len, plus: 0.15, minus: 0.15 });
  const refHours = 0.6 + 0.4 * qty + (tol < 0.04 ? 0.5 : 0);
  const matCost = 6 * material(mat).priceIndexPerKg * 0.1 * qty;
  const difficulty = tol < 0.03 ? 1.4 : tol < 0.06 ? 1.15 : 1;
  const pay = Math.round((refHours * SHOP_RATE + matCost * 1.3) * difficulty);
  const title = kind === 'pin' ? `Pin Ø${od} × ${len}` : kind === 'spacer' ? `Spacer${qty > 1 ? `s ×${qty}` : ''} Ø${od}` : `Bushing${qty > 1 ? `s ×${qty}` : ''} Ø${od}`;
  return {
    id: jid('tpl', rng), customer: cust, title, kind: 'lathe', qty, materialId: mat, features, units: 'metric',
    brief: `Template job — ${material(mat).name}. Drawing attached.`,
    pay, refHours, offeredDay: day, deadlineDay: day + 3 + qty, status: 'offered',
  };
}
