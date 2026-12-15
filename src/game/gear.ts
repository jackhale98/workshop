/**
 * game/gear — the first arc's finale: a metric conversion gear made in the shop.
 *
 * 127 is prime (127 = 5 × 25.4), so the 60-hole bull gear can't divide it. The way through:
 *  1. a dividing plate, its holes drilled round a disc on the spindle while the leadscrew — turned by hand
 *     through the threading gears — does the dividing (gears on 40 TPI: 500 leadscrew divisions to a
 *     spindle turn, so a hole every 500 / 127 = 3.937 divisions);
 *  2. a gear blank turned on the lathe (bore, faces, outside to (N + 2) / DP);
 *  3. a fly cutter ground to the tooth space against a template;
 *  4. the teeth, cut one at a time with the blank and plate on an arbor on the vertical slide, the cutter
 *     spinning in the chuck: depth on the cross-slide, a pass on the vertical slide, the plunger into the
 *     next hole. The first few by hand; the rest at the same settings.
 * Or the quick way: a 47 and a 37 (47/37 = 1.27027…, 0.021 % long) on one plate with two rings of holes.
 *
 * Pure game logic (no DOM). Numbers are [BAL] unless marked; gear geometry is standard (20 DP, 14½°).
 */
import { normal, split, type RngState } from '../core/rng';
import { MM_PER_INCH } from '../core/units';
import type { MetricTrain } from '../sim/lathe';
import { poseOf, solidAt, type Workpiece } from '../sim/workpiece';

/** The Southfield's change gears: 20 diametral pitch, 14½° pressure angle, ½ in face, ⅝ in bore. [VERIFY] */
export const DP = 20;
export const GEAR_BORE = 15.875;
export const GEAR_FACE = 12.7;

export interface GearSize { teeth: number; od: number; pitchDia: number; depth: number; circularPitch: number }
export const gearSize = (teeth: number): GearSize => ({
  teeth,
  od: ((teeth + 2) / DP) * MM_PER_INCH,
  pitchDia: (teeth / DP) * MM_PER_INCH,
  depth: (2.157 / DP) * MM_PER_INCH,               // whole depth
  circularPitch: (Math.PI / DP) * MM_PER_INCH,
});

/** What each route needs: one ring of 127, or rings of 47 and 37 on one plate. */
export const ROUTES: Record<MetricTrain, number[]> = { '127': [127], '47/37': [47, 37] };

export interface PlateRing { n: number; angles: number[]; byHand: number; method?: string; /** the dial reading each hole was drilled at */ reads?: number[] }
export interface Plate { route: MetricTrain; rings: PlateRing[] }
export interface Cutter { left: number; right: number; tip: number; grinds: number; ready: boolean; seed?: string }
export interface CutTooth { depth: number; hole: number }
/** The blank and plate on the arbor on the vertical slide, the fly cutter in the chuck. */
export interface GearCut {
  blankId: string; teeth: number; ring: number;
  /** the plate hole the plunger is in */
  hole: number;
  /** cross-slide: where it is (divisions, + = in, towards the cutter) and where the blank's outside met the cutter */
  dial: number; touchAt: number; touched: boolean;
  /** where the player zeroed the cross-slide dial */
  zero?: number;
  /** how far the current pass has gone across the face (0–1) */
  traverse: number;
  cut: CutTooth[];
  runout: number;
}
export interface GearMade {
  id: string; teeth: number;
  depthErr: number;            // mm, + = cut too deep
  spacing: number[];           // degrees, each tooth's position error
  formErr: number;             // mm, the cutter's worst gap to the template
  runout: number;              // mm TIR, outside vs bore
  verdict?: MeshVerdict; installed?: boolean;
}
export type MeshVerdict = 'sweet' | 'tight-spot' | 'binds' | 'rattles' | 'rough';

export interface GearProject {
  started: boolean;
  route: MetricTrain;
  plate: Plate | null;
  /** the leadscrew handwheel while indexing the plate: position in divisions as read, and as it really is (lash) */
  index: { read: number; real: number; lastDir: 1 | -1 } | null;
  cutter: Cutter | null;
  /** the setup on the vertical slide while cutting teeth */
  cutting: GearCut | null;
  gears: GearMade[];
}

export const newGearProject = (route: MetricTrain = '127'): GearProject => ({ started: true, route, plate: null, index: null, cutter: null, cutting: null, gears: [] });

/* ---------------- 1. the dividing plate ---------------- */

/** Leadscrew divisions per spindle turn with the gears on `tpi`: the leadscrew turns tpi/8 times, 100 divisions each. */
export const divsPerRev = (tpi: number) => (tpi / 8) * 100;
/** Lash in the train between the leadscrew handwheel and the spindle, divisions. */
export const TRAIN_LASH = 0.6;

/** Start a plate on a fresh disc. */
export function startPlate(p: GearProject): Plate {
  p.plate = { route: p.route, rings: ROUTES[p.route].map((n) => ({ n, angles: [], byHand: 0 })) };
  p.index = { read: 0, real: -TRAIN_LASH, lastDir: 1 };
  return p.plate;
}

/** Turn the leadscrew handwheel by `d` divisions (as the dial reads). The spindle follows once the lash is taken up. */
export function turnLeadscrew(p: GearProject, d: number) {
  const ix = p.index; if (!ix || d === 0) return;
  ix.read += d;
  // the spindle sits somewhere in the train's lash: between read − lash and read
  ix.real = Math.min(Math.max(ix.real, ix.read - TRAIN_LASH), ix.read);
  ix.lastDir = d > 0 ? 1 : -1;
}

/** Drill a hole on ring `ring` where the spindle stands now. Returns the hole's true angle, degrees. */
export function drillHole(p: GearProject, ring: number, tpi: number, rng: RngState, k: number): number {
  const r = p.plate!.rings[ring];
  const a = (((p.index!.real / divsPerRev(tpi)) * 360) % 360 + 360) % 360 + normal(split(rng, `hole:${ring}:${k}`), 0, 0.004);
  r.angles.push(a);
  (r.reads ??= []).push(p.index!.read);
  r.byHand += 1;
  return a;
}

/**
 * Carry on round: the rest of the holes the way the first ones were done. The step is what the dial
 * moved between your holes on average (as read): get the arithmetic right and it accumulates the
 * fractions; round every step and the error piles up round the plate.
 */
export function carryOnPlate(p: GearProject, ring: number, tpi: number, rng: RngState): string {
  const r = p.plate!.rings[ring];
  const ix = p.index!;
  if (r.angles.length < 5) return 'Drill at least five by hand, so the step is settled.';
  const per = divsPerRev(tpi);
  // the average step over your holes, as the spindle really moved
  let span = r.angles[r.angles.length - 1] - r.angles[0];
  span = ((span % 360) + 360) % 360;
  const s = (span / 360) * per / (r.angles.length - 1);
  const exact = per / r.n;
  // within a hundredth of a division of the true step: you're carrying the fraction on, and so does this
  const right = Math.abs(s - exact) < 0.02;
  const sUse = right ? exact : Math.round(s * 10) / 10;
  r.method = right ? `${exact.toFixed(3)} divisions, carrying the fraction` : `a constant ${sUse.toFixed(1)} divisions`;
  const start = r.angles.length;
  const base = ix.read - (start - 1) * sUse;          // where the first hole was read
  for (let k = start; k < r.n; k++) {
    // carrying the fraction: each hole's reading worked out from the first (read to a tenth) — no drift;
    // a constant rounded step: whatever it's out by piles up
    const target = right ? Math.round((base + k * exact) * 10) / 10 + normal(split(rng, `cont:${ring}:${k}`), 0, 0.02) : ix.read + sUse;
    turnLeadscrew(p, target - ix.read);
    const a = (((ix.real / per) * 360) % 360 + 360) % 360 + normal(split(rng, `hole:${ring}:${k}`), 0, 0.004);
    r.angles.push(a);
    (r.reads ??= []).push(ix.read);
  }
  return `Carried on round at ${r.method}.`;
}

export interface PlateCheck { spacingSd: number; worst: number; closing: number; text: string; ok: boolean }
/** How evenly a finished ring is divided, in degrees: each space against 360/n, and the last one in particular. */
export function checkRing(r: PlateRing): PlateCheck {
  const n = r.n, nominal = 360 / n;
  if (r.angles.length < n) return { spacingSd: 0, worst: 0, closing: 0, text: `${r.angles.length} of ${n} holes.`, ok: false };
  // unwrap: each hole a forward step from the last
  const u = [r.angles[0]];
  for (let k = 1; k < n; k++) u.push(u[k - 1] + ((r.angles[k] - r.angles[k - 1] + 360) % 360));
  const errs = u.map((a, k) => a - u[0] - k * nominal);
  const closing = u[0] + 360 - u[n - 1] - nominal;          // the last space, against the rest
  const worst = Math.max(...errs.map(Math.abs));
  const mean = errs.reduce((x, y) => x + y, 0) / n;
  const sd = Math.sqrt(errs.reduce((x, y) => x + (y - mean) ** 2, 0) / n);
  const ok = Math.abs(closing) < nominal * 0.1 && worst < nominal * 0.08;
  const pct = (closing / nominal) * 100;
  const text = Math.abs(pct) < 5
    ? `The last space is right with the others (${pct >= 0 ? '+' : ''}${pct.toFixed(1)} %). A good plate.`
    : pct <= -100
      ? 'The holes ran right round past the first one — every step was a little long, and it piled up.'
      : `The last space is ${Math.abs(pct).toFixed(0)} % ${pct < 0 ? 'short' : 'long'} — the error piled up round the plate.`;
  return { spacingSd: sd, worst, closing, text, ok };
}

/* ---------------- 2. the blank ---------------- */

export interface BlankCheck { ok: boolean; notes: string[]; od: number; bore: number; width: number; runout: number }
/** A turned blank against the gear it's for: bore ⅝ in (+0/+0.03), width ½ in (±0.1), outside (N+2)/DP (±0.05), outside true to the bore. */
export function checkBlank(wp: Workpiece, teeth: number): BlankCheck {
  const g = gearSize(teeth);
  let od = 0, bore = 0, nIn = 0, nOut = 0, setO = new Map<number, number>(), setI = new Map<number, number>();
  for (let i = 0; i < wp.n; i++) {
    if (!solidAt(wp, i)) continue;
    od = Math.max(od, 2 * wp.outer.r[i]);
    if (wp.inner.r[i] > 0) { bore = bore === 0 ? 2 * wp.inner.r[i] : Math.min(bore, 2 * wp.inner.r[i]); nIn++; setI.set(wp.inner.setup[i], (setI.get(wp.inner.setup[i]) ?? 0) + 1); }
    nOut++; setO.set(wp.outer.setup[i], (setO.get(wp.outer.setup[i]) ?? 0) + 1);
  }
  const top = (m: Map<number, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const po = poseOf(wp, top(setO)), pi = poseOf(wp, top(setI));
  const runout = 2 * Math.hypot(po[0] - pi[0], po[1] - pi[1]);
  const notes: string[] = [];
  if (nIn < nOut * 0.9 || bore === 0) notes.push('It needs a ⅝ in bore right through for the arbor.');
  else if (bore < GEAR_BORE - 0.002) notes.push(`The bore is tight on the arbor (Ø${bore.toFixed(3)}).`);
  else if (bore > GEAR_BORE + 0.03) notes.push(`The bore rocks on the arbor (Ø${bore.toFixed(3)}).`);
  if (Math.abs(wp.zEnd - GEAR_FACE) > 0.1) notes.push(`It’s ${wp.zEnd.toFixed(2)} wide; the gear wants ${GEAR_FACE.toFixed(1)} (±0.1).`);
  if (Math.abs(od - g.od) > 0.05) notes.push(`The outside is Ø${od.toFixed(2)}; a ${teeth} at 20 DP wants Ø${g.od.toFixed(2)} (±0.05).`);
  if (runout > 0.05) notes.push(`The outside runs out ${runout.toFixed(2)} on the bore.`);
  return { ok: notes.length === 0, notes, od, bore, width: wp.zEnd, runout };
}

/* ---------------- 3. the fly cutter ---------------- */

/** A blank of HSS, roughed to the tooth-space shape: each side and the tip some way off the template. */
export function roughCutter(rng: RngState, seed = 'c'): Cutter {
  const r = split(rng, `cutter:${seed}`);
  return { left: 0.12 + Math.abs(normal(split(r, 'l'), 0, 0.04)), right: 0.1 + Math.abs(normal(split(r, 'r'), 0, 0.04)), tip: 0.15 + Math.abs(normal(split(r, 't'), 0, 0.04)), grinds: 1, ready: false, seed };
}

/** Hold it to the template against the light: what you see, in words and roughly how much. */
export function templateLook(c: Cutter): string {
  const say = (v: number, where: string) => (Math.abs(v) < 0.015 ? null : `${v > 0 ? 'metal proud' : 'light'} at the ${where} (~${Math.abs(v).toFixed(2)} mm)`);
  const bits = [say(c.left, 'left flank'), say(c.right, 'right flank'), say(c.tip, 'tip')].filter(Boolean);
  return bits.length ? bits.join(', ') + '.' : 'No light anywhere along it. It matches the template.';
}

/** Touch up one side on the grinder: takes off about what you aim for, give or take a third. Too far leaves light. */
export function touchUp(c: Cutter, where: 'left' | 'right' | 'tip', amount: number, rng: RngState) {
  const k = ++c.grinds;
  const took = amount * (1 + normal(split(rng, `grind:${c.seed ?? ''}:${k}`), 0, 0.33));
  c[where] -= took;   // + = metal still proud of the template; below zero it's ground past the line (light shows)
  c.ready = Math.max(Math.abs(c.left), Math.abs(c.right), Math.abs(c.tip)) < 0.02;
}
export const formError = (c: Cutter) => Math.max(Math.abs(c.left), Math.abs(c.right), Math.abs(c.tip));

/* ---------------- 4. the teeth ---------------- */

/** Cross-slide: 0.001 in of depth a division. */
export const DEPTH_PER_DIV = 0.0254;

/** Cut the remaining teeth at the depth of the last one, the plunger into each next hole in turn. */
export function finishGear(c: GearCut, plate: Plate, id: string, cutter: Cutter): GearMade {
  const ring = plate.rings[c.ring];
  const g = gearSize(c.teeth);
  const last = c.cut[c.cut.length - 1];
  for (let h = last.hole + 1; c.cut.length < c.teeth; h++) c.cut.push({ depth: last.depth, hole: h % ring.n });
  // each space is cut at its hole's angle; a skipped or doubled hole shows as a big error
  const a0 = ring.angles[c.cut[0].hole], nominal = 360 / c.teeth;
  const spacing = c.cut.map((t, k) => ((ring.angles[t.hole] - a0 - k * nominal) % 360 + 540) % 360 - 180);
  // the shallowest tooth space decides how tight it meshes; the deepest, how much it rattles
  const shallow = Math.min(...c.cut.map((t) => t.depth)) - g.depth;
  const deep = Math.max(...c.cut.map((t) => t.depth)) - g.depth;
  return { id, teeth: c.teeth, depthErr: Math.abs(shallow) > Math.abs(deep) ? shallow : deep, spacing, formErr: formError(cutter), runout: c.runout };
}

/** Cut one tooth space at the depth the cross-slide is at now (touched off on the outside of the blank). */
export function depthNow(c: GearCut, rng: RngState): number {
  return Math.max(0, (c.dial - c.touchAt) * DEPTH_PER_DIV + normal(split(rng, `tooth:${c.cut.length}`), 0, 0.004));
}

/**
 * Mesh it with the gears it'll run against and turn it by hand. Tooth spacing error becomes a tight spot or
 * roughness once it's worth a good fraction of the backlash; a shallow cut (fat teeth) binds; a deep one rattles.
 */
export function meshTest(gm: GearMade): { verdict: MeshVerdict; text: string; installable: boolean } {
  const g = gearSize(gm.teeth);
  const worstSpacing = Math.max(...gm.spacing.map(Math.abs)) * (Math.PI / 180) * (g.pitchDia / 2);   // mm at the pitch line
  // tooth thickness change from depth: 2·Δdepth·tan(14½°)
  const thick = -2 * gm.depthErr * Math.tan((14.5 * Math.PI) / 180);
  const tightness = thick + worstSpacing * 0.5 + gm.runout * 0.5 + gm.formErr * 0.5;
  let verdict: MeshVerdict, text: string;
  if (tightness > 0.09) { verdict = 'binds'; text = 'It won’t turn through: it locks up against the other gear. The teeth are too fat — not deep enough, or it runs out.'; }
  else if (thick < -0.18) { verdict = 'rattles'; text = 'It turns, but there’s a lot of slop between the teeth. Cut too deep.'; }
  else if (worstSpacing > 0.15 || gm.runout > 0.08) { verdict = 'tight-spot'; text = 'It turns, with a tight spot once a revolution. It’ll do the job, a little rough.'; }
  else if (gm.formErr > 0.03) { verdict = 'rough'; text = 'It turns but it’s gritty — the teeth aren’t quite the right shape.'; }
  else { verdict = 'sweet'; text = 'It rolls through smooth, with just a little backlash all the way round.'; }
  return { verdict, text, installable: verdict !== 'binds' };
}
