/**
 * sim/manual — real-time manual operation (D2 "full continuous control", D21).
 *
 * `step(st, input, dt)` advances the lathe by dt seconds of simulated time with the handwheels,
 * power-feed lever and tailstock quill as the player is moving them. The tool tip travels along
 * whatever path the player's hands make; the material it sweeps is removed incrementally, and the
 * physics (forces, deflection, power, chatter, heat, wear, rubbing, finish) is evaluated from the
 * ACTUAL feed per revolution and depth the player is producing. Nothing is a canned pass.
 *
 * Hot path: `step` mutates the state it is given (the caller owns it). Deterministic for a given
 * sequence of (input, dt).
 */
import { normal, split } from '../core/rng';
import { material } from '../content/materials';
import { SOUTHFIELD_9 } from '../content/equipment';
import { clamp } from '../core/units';
import { zeroContrib } from './errors';
import {
  barCollision, cool, feedMm, heatStep, historyForPiece, maxOD, placeFour, threadDial, threadPitch, tool, toolCompliance, restBears, steadied, edgeLife, grab, toolX, toolXIdeal, toolZ, workComplianceFor,
  tailHole, tailAxisOffset, tailSupported, spindleStiff, bearingRa,
  BUE_RADIAL, H_MIN, STEADIES, WEAR_RADIAL, ZETA, type LatheState, type SimEvent,
} from './lathe';
import { idealPos, takeUpFraction, turnDial } from './mechanism';
import {
  chatterLimit, chipColour, chipThickness, cookTemperatureRise, cuttingSpeed, LUBE, raTheoretical,
  secondMoment, SOFTEN_C, specificCuttingForce, taylorLife,
} from './physics';
import {
  DZ, jawFace, FLAG_BUE, FLAG_CHATTER, FLAG_HANDFEED, FLAG_RUB, FLAG_STALL, faceAt, idxAt, massKg, partOff, solidAt,
  stampID, stampOD, stampODShape, surfaceAreaM2, vShape, V_WINDOW, zAt, poseOf, type StampStats, type Workpiece,
} from './workpiece';
import { MM_PER_INCH } from '../core/units';
import type { Tool } from '../content/schemas';
import { coverage, surfaceAt } from '../geom/history';

/** Handwheel ratios: travel per handwheel revolution. [BAL; VERIFY against a real 9 in lathe] */
export const WHEEL = {
  carriageMmPerRev: 12,      // rack and pinion
  crossGradsPerRev: 100,     // 10 TPI screw, 100-division dial → 0.100 in per rev
  topGradsPerRev: 100,
  quillMmPerRev: 2.54,       // tailstock 10 TPI
};

export interface ManualInput {
  /** carriage travel from the handwheel this frame, mm (+ = towards the tailstock) */
  dCarriage: number;
  /** cross-slide dial divisions this frame (+ = IN, towards the axis) */
  dCross: number;
  /** top-slide divisions this frame (+ = towards the chuck) */
  dTop: number;
  /** tailstock quill travel this frame, mm (+ = towards the chuck) */
  dQuill: number;
  powerFeed: 'off' | 'long' | 'cross';
}

export interface FrameReport {
  engaged: boolean;
  touch: boolean;
  ap: number;
  f: number;
  vc: number;
  powerW: number;
  powerAvail: number;
  rpmActual: number;
  chatter: boolean;
  chatterHz: number;
  rub: boolean;
  stall: boolean;
  soften: boolean;
  bue: boolean;
  tCut: number;
  chip: string;
  chipHex: string;
  removed: number;
  knockedOff: boolean;
  /** the carriage is sitting against the shop-made stop */
  atStop: boolean;
  /** an off-centre part: the tool is in material on only part of each turn */
  interrupted: boolean;
  /** fraction of a turn the tool is in material (1 = a continuous cut) */
  coverage: number;
  /** how far the work and the tool are springing apart under this cut, mm */
  giveWork: number;
  giveTool: number;
  blocked: boolean;
  events: SimEvent[];
}

/** how far back the depth of cut is judged over, mm: a few slices of the work [BAL] */
const AP_OVER = 0.3;
const AVAIL = () => SOUTHFIELD_9.motorW * SOUTHFIELD_9.efficiency;

function emptyReport(st: LatheState): FrameReport {
  return {
    engaged: false, touch: false, ap: 0, f: 0, vc: 0, powerW: 0, powerAvail: AVAIL(), rpmActual: st.spindleOn ? st.rpm : 0,
    chatter: false, chatterHz: 0, rub: false, stall: false, soften: false, bue: false, tCut: 20, chip: 'silver',
    chipHex: '#c8c8c8', removed: 0, interrupted: false, coverage: 1, giveWork: 0, giveTool: 0, knockedOff: false, atStop: false, blocked: false, events: [],
  };
}

/** Would the tool envelope at (z, x) touch material? (cheap test used to block moves with the spindle stopped) */
export function wouldCut(st: LatheState, wp: Workpiece, z: number, x: number): boolean {
  const t = tool(st);
  if (t.kind === 'threading') {
    for (let i = Math.max(0, idxAt(z - V_WINDOW)); i <= idxAt(z + V_WINDOW) && i < wp.n; i++) {
      if (solidAt(wp, i) && x + vShape(zAt(i) - z, threadFlat(t), t.includedDeg) < wp.outer.r[i] - 1e-6) return true;
    }
    return false;
  }
  if (t.kind === 'parting') {
    for (let zz = z; zz <= z + (t.width ?? 2); zz += DZ) { const i = idxAt(zz); if (solidAt(wp, i) && wp.outer.r[i] > x + 1e-6) return true; }
    return false;
  }
  for (let zz = z; zz <= z + t.noseRadius + DZ; zz += DZ) {
    const i = idxAt(zz);
    if (!solidAt(wp, i)) continue;
    if (t.kind === 'boring' ? wp.inner.r[i] > 0 && x > wp.inner.r[i] + 1e-6 : x < wp.outer.r[i] - 1e-6) return true;
  }
  return false;
}

/** How much material (mm², summed over the tool's footprint) the tool at (z, x) overlaps: 0 when clear. With the spindle
 *  stopped, a move is allowed as long as it doesn't push the tool further in — so you can always
 *  wind out, take up backlash, or back off along a surface you've already cut. */
export function penetration(st: LatheState, wp: Workpiece, z: number, x: number): number {
  const t = tool(st);
  if (t.kind === 'threading') {
    let a = 0;
    const i0 = idxAt(z - V_WINDOW), n = Math.ceil((2 * V_WINDOW) / DZ) + 1;
    for (let i = Math.max(0, i0); i < i0 + n && i < wp.n; i++) {
      if (!solidAt(wp, i)) continue;
      const d = wp.outer.r[i] - (x + vShape(zAt(i) - z, threadFlat(t), t.includedDeg));
      if (d > 0) a += d * DZ;
    }
    return a;
  }
  const width = t.kind === 'parting' ? (t.width ?? 2) : t.noseRadius + DZ;
  let area = 0;
  // a fixed number of samples from the tool's left edge, so the measure doesn't jitter as z moves
  const i0 = idxAt(z), n = Math.ceil(width / DZ) + 1;
  for (let i = i0; i < i0 + n; i++) {
    if (!solidAt(wp, i)) continue;
    const d = t.kind === 'boring' ? (wp.inner.r[i] > 0 ? x - wp.inner.r[i] : 0) : wp.outer.r[i] - x;
    if (d > 0) area += d * DZ;
  }
  return area;
}

/** Phase difference that still lands in the groove (mm): beyond this the tool shaves a land. [BAL] */
export const PHASE_TOL = 0.03;

/** Record where this pass lands on the work's helix, and whether it matches the passes before it. */
function engageThread(st: LatheState, wp: Workpiece, phase: number, rep: FrameReport) {
  const tpi = st.thread.tpi!;
  const pitch = MM_PER_INCH / tpi;
  const metric = st.thread.metric?.pitch;
  const tr = wp.thread;
  const name = (t: number, m?: number) => (m ? `${m} mm pitch` : `${t} TPI`);
  if (!tr) { wp.thread = { tpi, phase, phaseValid: true, crossed: false, passes: 1, ...(metric ? { metric } : {}) }; return; }
  tr.passes += 1;
  if (Math.abs(tr.tpi - tpi) > 1e-9) {
    tr.crossed = true;
    rep.events.push({ type: 'warn', message: `The gears are on ${name(tpi, metric)} but this thread was started at ${name(tr.tpi, tr.metric)} — that pass ruins it.` });
    return;
  }
  if (!tr.phaseValid) {
    // a thread re-chucked: we don't model picking it up again, so this pass is out of the groove
    tr.crossed = true; tr.phaseValid = true; tr.phase = phase;
    rep.events.push({ type: 'warn', message: 'This thread came out of the chuck: the tool can’t find its old groove. Finish a thread in one setting.' });
    return;
  }
  const d = (((phase - tr.phase) % pitch) + pitch) % pitch;
  const off = Math.min(d, pitch - d);
  if (off > PHASE_TOL) {
    tr.crossed = true;
    rep.events.push({ type: 'warn', message: metric
      ? `Cross-threaded: the half-nut dropped in ${off.toFixed(2)} mm out of step. On a metric thread the dial can’t find the groove again — never open the half-nut; stop, wind out and run back in reverse.`
      : `Cross-threaded: the half-nut dropped in ${off.toFixed(2)} mm out of step with the first pass. Check the thread-dial chart for ${tpi} TPI.` });
  }
}

/** A blade longer than this many times its width snaps if it chatters. [BAL] */
export const SNAP = 6;

/** Width of the flat on a threading tool's point, mm. */
export const threadFlat = (t: Tool) => 2 * t.noseRadius;

export function step(st: LatheState, inp: ManualInput, dt: number): FrameReport {
  const rep = emptyReport(st);
  const wp = st.wp;
  const t = tool(st);
  st.t += dt;
  const rpm = st.spindleOn ? st.rpm : 0;
  const revPerSec = rpm / 60;

  // ---- 0. Spindle angle, change gears, leadscrew (threading) ----
  const th = st.thread;
  const dir = st.spindleDir ?? 1;
  const dRev = revPerSec * dt * dir;
  const rev0 = th.rev;
  const D0 = threadDial(st);
  const pitch = threadPitch(st);
  if (dRev !== 0) { th.rev += dRev; if (th.tpi) th.ls += (dRev * SOUTHFIELD_9.leadscrewTpi) / th.tpi; }
  const nutClosed = th.halfNut === 'closed' && pitch != null;

  // ---- 1. Motions requested this frame ----
  let dz = inp.dCarriage;
  let dCross = inp.dCross;
  if (nutClosed) {
    // the leadscrew has the carriage: one pitch towards the chuck per spindle turn; the handwheel won't turn
    dz = -pitch! * dRev;
    if (Math.abs(inp.dCarriage) > 1e-9 && st.t - st.live.lastWarnT > 2) {
      rep.events.push({ type: 'info', message: 'The half-nut is closed — the leadscrew has the carriage. Open it to move the carriage by hand.' });
      st.live.lastWarnT = st.t;
    }
  } else if (st.spindleOn && inp.powerFeed === 'long') dz -= feedMm(st) * revPerSec * dt * dir;
  if (st.spindleOn && inp.powerFeed === 'cross') dCross += (feedMm(st) * 0.5 * revPerSec * dt) / st.x.mmPerGrad;

  // carriage stop: the stop is a hard limit for the carriage moving towards the chuck
  // each approach seats a little differently: as repeatable as the stop's contact face
  if (st.stopZ != null && st.carriage > st.stopZ + 1) st.stopSeat = null;
  if (st.stopZ != null && st.stopSeat == null && dz < 0 && st.carriage + dz <= st.stopZ + 1) {
    st.stopSeat = st.stopZ + normal(split(st.rng, `seat:${Math.round(st.t * 1000)}`), 0, st.cond.stopRepeat ?? 0.01);
  }
  const seat = st.stopSeat ?? st.stopZ;
  if (seat != null && dz < 0 && st.carriage + dz <= seat + 1e-9) {
    dz = Math.min(0, seat - st.carriage);
    rep.atStop = true;
    if (inp.powerFeed === 'long') rep.knockedOff = true;
    if (nutClosed) {
      st.spindleOn = false; rep.stall = true;
      rep.events.push({ type: 'crash', message: 'The carriage ran into the stop with the half-nut closed and the belt slipped. Open the half-nut.' });
    }
  }
  // chuck jaws
  if (wp && toolZ(st) + dz < jawFace(wp) + 0.5 && toolX(st) < maxOD(wp) / 2 + 12 && dz < 0) {
    dz = Math.min(0, jawFace(wp) + 0.5 - toolZ(st));
    if (inp.powerFeed === 'long') rep.knockedOff = true;
    if (nutClosed) {
      st.spindleOn = false; rep.stall = true;
      rep.events.push({ type: 'crash', message: 'The leadscrew drove the tool up to the chuck jaws — open the half-nut at the end of the thread! The belt slipped just in time.' });
      st.live.lastWarnT = st.t;
    } else if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type: 'crash', message: 'Stopped just short of the chuck jaws.' }); st.live.lastWarnT = st.t; }
  }

  // ---- 2. Apply them through the mechanisms (backlash lives here) ----
  const z0 = toolZ(st), x0 = toolX(st), xi0 = toolXIdeal(st);
  const saved = { carriage: st.carriage, carriageIdeal: st.carriageIdeal, x: st.x, top: st.top };
  st.carriage += dz;
  st.carriageIdeal += dz;
  if (dCross !== 0) st.x = turnDial(st.x, -dCross).state;
  if (inp.dTop !== 0) st.top = turnDial(st.top, -inp.dTop).state;
  const z1 = toolZ(st), x1 = toolX(st), xi1 = toolXIdeal(st);

  // tailstock quill (drill or centre)
  const drill = st.tail.drill;
  const quillFrom = st.tail.tip;
  if (drill || st.tail.centre) st.tail.tip = st.tail.tip - inp.dQuill;

  if (!wp) return rep;
  if (st.tail.centre) seatCentre(st, wp, quillFrom, rep);
  const m = material(wp.materialId);

  // ---- 3. Guards: stopped spindle, boring bar into solid, parting blade sideways ----
  const cuttingNow = wouldCut(st, wp, z1, x1);
  const retracting = Math.abs(z1 - z0) < 1e-9 && (t.kind === 'boring' ? x1 < x0 : x1 > x0);
  // a bar that already collides where it stands may still move if the move makes it no worse
  const barHit = barCollision(st, wp, z1, x1);
  const barHitBefore = barHit ? barCollision(st, wp, z0, x0) : null;
  // (a skim of a hundredth or so — the springback left on a surface you just cut — doesn't stop the tool sliding over it)
  const footprint = t.kind === 'parting' ? (t.width ?? 2) : t.noseRadius + DZ;
  const overlapNew = cuttingNow && !st.spindleOn ? penetration(st, wp, z1, x1) : 0;
  const pushingIn = !st.spindleOn && cuttingNow && !retracting && overlapNew > 0.01 * footprint && overlapNew > penetration(st, wp, z0, x0) + 1e-7;
  if (pushingIn ||
      (barHit && !barHitBefore) ||
      (t.kind === 'parting' && Math.abs(z1 - z0) > 1e-6 && (wouldCut(st, wp, z0, x0) || cuttingNow))) {
    // spindle stopped and the carriage brought the tool up against a face it was clear of: that's how
    // you touch a tool off in Z (a parting blade's side against the end of the bar, say)
    const againstFace = !st.spindleOn && Math.abs(z1 - z0) > 1e-6 && !(barHit && !barHitBefore) && !wouldCut(st, wp, z0, x0);
    const msg = barHit && !barHitBefore
      ? barHit
      : againstFace
        ? `The ${t.kind === 'parting' ? 'blade' : 'tool'} is up against the work. Zero Z here if this is your reference.`
        : t.kind === 'parting' && Math.abs(z1 - z0) > 1e-6
          ? 'A parting blade can’t cut sideways — wind it out before moving the carriage.'
          : 'The spindle is stopped — the tool just pushes against the work.';
    Object.assign(st, saved);
    rep.blocked = true;
    if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type: againstFace ? 'info' : 'crash', message: msg }); st.live.lastWarnT = st.t; }
    return rep;
  }
  // running backwards: the tool would drag on its back (and on a thread, on the flank it just cut)
  if (dir < 0 && st.spindleOn && cuttingNow && !retracting && penetration(st, wp, z1, x1) > 0.01) {
    Object.assign(st, saved);
    rep.blocked = true;
    if (nutClosed) { st.spindleOn = false; rep.stall = true; }
    if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type: 'crash', message: 'The spindle’s in reverse and the tool is in the work — it drags on its back. Wind it out before you run back.' }); st.live.lastWarnT = st.t; }
    return rep;
  }
  if (t.kind === 'parting' && cuttingNow && tailSupported(st) && x1 < x0) {
    Object.assign(st, saved);
    rep.blocked = true;
    if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type: 'crash', message: 'Back the centre off before you part off: held at both ends, the work closes on the blade and jams it.' }); st.live.lastWarnT = st.t; }
    return rep;
  }
  // ---- Half-nut dropping in ----
  // It can only close where the leadscrew's thread lines up with the nut: where the thread dial
  // reading D passes a whole number. Which whole number decides where on the work's helix the tool lands.
  if (th.halfNut === 'closing' && pitch != null && dRev > 0) {
    const D1 = threadDial(st);
    if (Math.floor(D1) !== Math.floor(D0)) {
      const k = D1 > D0 ? Math.floor(D0) + 1 : Math.floor(D0);
      const u = clamp((k - D0) / (D1 - D0), 0, 1);
      const zm = z0 + u * (z1 - z0);
      const thetaM = rev0 + u * dRev;
      const mod = (v: number) => ((v % pitch) + pitch) % pitch;
      th.halfNut = 'closed';
      // where the tool's point lands on the helix (stamping), and where the carriage does (in step or not:
      // the top slide's deliberate offset for flank infeed isn't cross-threading)
      th.phase = mod(zm + pitch * thetaM);
      const cm = saved.carriage + u * (st.carriage - saved.carriage);
      engageThread(st, wp, mod(cm + pitch * thetaM), rep);
    }
  }

  // ---- Tailstock drilling ----
  // Only feeding IN counts; backing the quill out is always allowed (that's how you recover).
  const feeding = drill ? quillFrom - st.tail.tip : 0;
  if (drill && feeding > 0 && st.tail.tip < wp.zEnd && !st.spindleOn) {
    st.tail.tip = quillFrom;
    rep.blocked = true;
    if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type: 'crash', message: 'Start the spindle before drilling. You can still wind the quill back out.' }); st.live.lastWarnT = st.t; }
  }
  // ---- 4. Cut along the path ----
  const pathLen = Math.hypot(z1 - z0, x1 - x0);
  const f = revPerSec > 0 ? pathLen / (revPerSec * Math.max(dt, 1e-6)) : 0; // mm/rev actually produced
  const isBore = t.kind === 'boring';
  const sgn = isBore ? -1 : 1;
  const own = t.own, push = own?.push ?? 1;
  const frac = takeUpFraction(st.cond.gib);
  const sl = st.x;
  const pLoad = isBore ? sl.p - frac * (sl.p - (sl.s - sl.b)) : sl.p + frac * (sl.s - sl.p);
  const backlashOff = pLoad - idealPos(sl);
  const D = isBore ? 2 * Math.max(x1, 0.5) : 2 * Math.max(Math.min(x1 + st.live.lastAp, maxOD(wp) / 2), 0.5);
  const vc = cuttingSpeed(rpm, D);
  let h = chipThickness(Math.max(f, 1e-4));
  const wear0 = st.wear[st.toolId] ?? 0;
  let kc = specificCuttingForce(m, h, t.rakeDeg, wear0) * (own?.kc ?? 1);
  const cwFn = workComplianceFor(st, wp, m);
  const zc = z1 + t.noseRadius;
  const steady = restBears(st, wp, z1, x1);
  const cW = steadied(st, cwFn(clamp(zc, 0, wp.zEnd)), steady) + 1 / spindleStiff(st);
  const cT = toolCompliance(st, wp, z1);
  // forces from the lagged depth (frames are short; this converges as the cut settles)
  const apLag = st.live.lastAp;
  const Fc = kc * apLag * Math.max(f, 0);
  const Fp = 0.4 * push * Fc;
  const dW = Fp * cW, dTl = Fp * cT;
  const bue = st.lube === 'dry' && vc > 0 && vc < m.vBue;
  const rub = st.live.engaged && (h < H_MIN || apLag < 0.01 || wear0 > 0.8);
  const floor = own?.edge ?? (t.toolMaterial === 'hss' ? 0.4 : 0.3);
  let ra = Math.max(floor, raTheoretical(Math.max(f, 0.005), Math.max(t.noseRadius, 0.05))) * (1 + 2 * wear0 * wear0);
  if (steady) ra = Math.max(ra, st.rest!.ra);
  ra *= bearingRa(st);
  if (bue) ra *= 3;
  if (st.live.chatter) ra *= 4;
  if (rub) ra *= 1.3;
  if (nutClosed) ra = 1.6 * (st.live.chatter ? 4 : 1) * (1 + wear0); // thread flanks: a formed surface, not a feed-mark one
  let flags = FLAG_HANDFEED * (inp.powerFeed === 'off' ? 1 : 0);
  if (st.live.chatter) flags |= FLAG_CHATTER;
  if (bue) flags |= FLAG_BUE;
  if (rub) flags |= FLAG_RUB;

  let removed = 0;
  const passId = Math.floor(st.t * 2) + 1; // surfaces generated in the same half-second share an id
  const recAt = (zt: number, xIdeal: number) => {
    const c = zeroContrib();
    c.backlash = backlashOff;
    c.misalignment = st.cond.misalign * (zt - st.touchRefZ);
    c.tailstock = -sgn * tailAxisOffset(st, wp, zt);
    c.workDeflection = sgn * dW;
    c.toolDeflection = sgn * dTl;
    c.toolWear = sgn * WEAR_RADIAL * wear0;
    c.bue = bue ? -sgn * BUE_RADIAL : 0;
    const xWarm = xIdeal + c.backlash + c.misalignment + c.tailstock + c.workDeflection + c.toolDeflection + c.toolWear + c.bue;
    const xCool = xWarm / (1 + m.alpha * (wp.tempC - 20));
    c.thermal = xCool - xWarm;
    return { xCool, rec: { idealTip: xIdeal, contrib: c, ra, flags, pass: passId, skin: 0, skinFactor: 1 } };
  };
  const vStats: StampStats = { touched: 0 };
  let helixStamps = 0;
  if (nutClosed && st.spindleOn && t.kind !== 'drill' && z1 < z0) {
    // Threading: the work turns under a tool travelling one pitch per turn. Every slice of a helix is
    // the same shape, so we keep the slice at spindle angle 0, where the tool passes at z ≡ phase (mod p).
    const p = pitch!, ph = th.phase;
    for (let k = Math.floor((z1 - ph) / p) + 1; k <= Math.floor((z0 - ph) / p); k++) {
      const zk = ph + k * p;
      const u = (z0 - zk) / (z0 - z1);
      const { xCool, rec } = recAt(zk, xi0 + (xi1 - xi0) * u);
      removed += stampTool(wp, t, zk, xCool, rec, ra, vStats);
      helixStamps++;
    }
    // remember how this pass runs (the shop can do the next one like it: game/repeat)
    if (removed > 0 && wp.thread) {
      const a = wp.thread.at;
      wp.thread.at = { n: !a ? 1 : st.carriage > a.c + 2 ? a.n + 1 : a.n, c: st.carriage, zl: Math.min(a?.zl ?? Infinity, st.carriage), xs: st.x.s, top: st.top.s };
    }
  } else if (pathLen > 1e-9 && st.spindleOn && t.kind !== 'drill') {
    const n = Math.min(600, Math.max(1, Math.ceil(Math.max(Math.abs(z1 - z0), Math.abs(x1 - x0)) / (DZ / 2))));
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      const zt = z0 + (z1 - z0) * u;
      const { xCool, rec } = recAt(zt, xi0 + (xi1 - xi0) * u);
      removed += stampTool(wp, t, zt, xCool, rec, ra, vStats);
    }
  }

  const removedByTool = removed;
  let drillP = 0;
  if (drill && st.spindleOn) {
    // Feed per rev as the hand on the quill wheel produces it, smoothed over ~¼ s (the drill's own
    // compliance and the quill's inertia), so a single jerky frame isn't a "grab".
    const inWork = st.tail.tip < wp.zEnd;
    const fInst = feeding > 0 && inWork && revPerSec > 0 ? feeding / (revPerSec * Math.max(dt, 1e-6)) : 0;
    const q0 = st.live.qAvg ?? 0;
    const fq = q0 + (fInst - q0) * (1 - Math.exp(-dt / 0.25));
    st.live.qAvg = fq;
    const fMax = 0.05 * drill.dia;        // [BAL] ≈ 3× a sensible hand feed of 0.01–0.02·d mm/rev
    if (inWork && fq > fMax) {
      // the drill digs in, the belt slips and the spindle stops; the quill stays where it was
      st.tail.tip = quillFrom;
      st.spindleOn = false;
      st.live.qAvg = 0;
      rep.stall = true;
      rep.blocked = true;
      rep.events.push({ type: 'warn', message: `The ${drill.label} drill grabbed and stalled the spindle (feeding ${fq.toFixed(2)} mm/rev; keep it under about ${(0.02 * drill.dia).toFixed(2)}). Wind the quill back a little, restart the spindle and feed slowly and steadily.` });
    } else if (inWork) {
      const r = drill.dia / 2 + drill.oversize / 2;
      const tip = st.tail.tip;
      const tipLen = r / Math.tan((59 * Math.PI) / 180);
      const cd = drill.centre;
      for (let i = Math.max(0, idxAt(tip - tipLen)); i < wp.n; i++) {
        const z = zAt(i);
        if (z > wp.zEnd) break;
        // a twist drill: the point, then full size; a centre drill: the pilot, then the 60° countersink
        const u = z - (tip - tipLen);
        const rr = u < tipLen ? r * (u / tipLen) : !cd || u < cd.pilotLen ? r : Math.min(cd.body / 2, r + (u - cd.pilotLen) * Math.tan(Math.PI / 6));
        if (rr > wp.inner.r[i] && wp.outer.r[i] > wp.inner.r[i]) {
          removed += (Math.min(rr, wp.outer.r[i]) - wp.inner.r[i]) * DZ;
          if (rr >= wp.outer.r[i] - 0.05) { wp.outer.r[i] = 0; wp.inner.r[i] = 0; }
          else { wp.inner.r[i] = rr; wp.inner.ideal[i] = NaN; wp.inner.ra[i] = 3.2; wp.inner.pass[i] = -2; wp.inner.setup[i] = wp.setup; }
        }
      }
      if (cd) wp.centreAt = { ...(wp.centreAt ?? {}), end: poseOf(wp, wp.setup) };
      const vcd = cuttingSpeed(rpm, drill.dia);
      const kcd = specificCuttingForce(m, Math.max(fq / 2, 0.005), 20, 0);
      drillP = (kcd * (drill.dia / 2) * (fq / 2) * vcd) / 60;
      rep.f = fq;
    }
  }

  // face trim: the tool has gone to centre while standing at zt → the end is faced exactly at zt
  if (!isBore && t.kind === 'turning' && st.spindleOn && z1 < wp.zEnd) {
    const i = idxAt(z1 + t.noseRadius);
    const rin = solidAt(wp, i) ? wp.inner.r[i] : 0;
    if (x1 <= rin + 0.05) faceAt(wp, z1, { ra, pass: passId, label: 'faced' });
  }
  // parting: blade through to the bore/centre → the piece drops off
  if (t.kind === 'parting' && st.spindleOn && z1 < wp.zEnd) {
    let through = true;
    for (let zz = z1 + DZ / 2; zz < z1 + (t.width ?? 2); zz += DZ) {
      const i = idxAt(zz);
      if (solidAt(wp, i) && wp.outer.r[i] > wp.inner.r[i] + 0.02) { through = false; break; }
    }
    if (through) {
      // work that isn't round about this axis: the piece takes its history with it
      const pieceGeom = historyForPiece(st, z1 + (t.width ?? 2));
      const piece = partOff(wp, z1, t.width ?? 2, `part-${Math.round(st.t * 1000)}`);
      if (piece && pieceGeom) { piece.geom = pieceGeom; piece.geomFlip = false; }
      if (piece) rep.events.push({ type: 'parted', piece });
    }
  }

  // threading: the chip is the area the form took this turn, spread along the flank(s) in contact
  let contactLen = 0;
  if (helixStamps > 0 && removed > 0) {
    const A = removed / helixStamps;
    contactLen = Math.max((vStats.touched / helixStamps) * DZ * 2, 0.1); // 60° flank: contact ≈ 2 × its axial span
    h = clamp(A / contactLen, 0.01, 0.4);
    kc = specificCuttingForce(m, h, t.rakeDeg, wear0) * (own?.kc ?? 1);
  }

  // ---- 5. Frame physics from what was actually removed ----
  // the lathe tool and the tailstock drill are judged separately: only the tool can chatter or rub here
  const toolEngaged = removedByTool > 1e-6 || (st.live.engaged && st.spindleOn && wouldCut(st, wp, z1, x1 + sgn * 0.005));
  const drilling = drillP > 0;
  const engaged = toolEngaged || drilling;
  // an off-centre part: the tool is only in material on part of each turn — less load on average, but
  // it hits the high side every revolution (wear, noise)
  const cov = toolEngaged && st.four?.offAxis && st.four.rays ? coverage(st.four.rays, Math.min(z1 + t.noseRadius, wp.zEnd - 1e-3), x1) : 1;
  const covEff = toolEngaged ? Math.max(cov, 0.05) : 1;
  rep.coverage = cov;
  rep.interrupted = toolEngaged && cov > 0 && cov < 0.97;
  if (removed > 0) { st.cutInSetup = true; if (st.four) st.four.cut = true; }
  // The work's kept in slices DZ thick and a frame moves the tool a fraction of one, so the metal comes off in lumps: over
  // any one frame the depth reads nothing, or several times what it is. It's taken over the last few slices instead.
  const lumpy = !nutClosed && pathLen > 1e-6, keep = lumpy ? Math.exp(-pathLen / AP_OVER) : 1;
  if (lumpy) { st.live.cutA = (st.live.cutA ?? 0) * keep + removedByTool; st.live.cutL = (st.live.cutL ?? 0) * keep + pathLen; }
  const apNow = lumpy ? st.live.cutA! / Math.max(st.live.cutL!, 1e-9) : removedByTool / Math.max(pathLen, 1e-9);
  const ap = (!toolEngaged ? 0 : pathLen > 1e-6 ? apNow : st.live.lastAp * 0.9) * covEff;
  rep.touch = !st.live.engaged && removedByTool > 0 && removedByTool < 0.02;
  st.live.engaged = toolEngaged;
  st.live.lastAp = lumpy ? ap : 0.6 * ap + 0.4 * st.live.lastAp;
  rep.engaged = engaged;
  rep.ap = ap;
  rep.f = rep.f || f;
  rep.vc = vc;
  rep.removed = removed;
  if (toolEngaged) { rep.giveWork = dW; rep.giveTool = dTl; }

  if (drilling && !toolEngaged && st.spindleOn) {
    // drill only: power and heat from the drill; the lathe tool isn't cutting
    const mass = massKg(wp, m.density);
    heatStep(wp, m, mass, surfaceAreaM2(wp), drillP, dt, st.lube);
    st.live.chatter = false;
    st.live.dwell = 0;
    rep.powerW = drillP;
    const k = 1 - Math.exp(-dt / 0.15);
    st.live.pAvg += (drillP - st.live.pAvg) * k;
    const avail = AVAIL();
    if (st.live.pAvg > avail) rep.rpmActual = rpm * Math.sqrt(avail / st.live.pAvg);
    rep.vc = cuttingSpeed(rpm, drill!.dia);
    const T = 20 + LUBE[st.lube].temp * cookTemperatureRise(m, specificCuttingForce(m, Math.max(rep.f / 2, 0.005), 20, 0), Math.max(rep.vc, 1), Math.max(rep.f / 2, 0.005));
    rep.tCut = T;
    const cc = chipColour(T); rep.chip = cc.name; rep.chipHex = cc.hex;
    rep.ap = drill!.dia / 2;
  } else if (engaged && st.spindleOn) {
    const apEff = Math.max(ap - dW - dTl, 0);
    const FcNow = kc * apEff * f;
    const pW = (FcNow * vc) / 60 + drillP;
    const kEff = 1 / (cW + cT);
    const width = t.kind === 'parting' ? (t.width ?? 2) : contactLen > 0 ? contactLen : apEff;
    const blim = (chatterLimit(kEff, ZETA, kc) * (STEADIES[t.kind] ?? 1)) / (push * grab(t, m));
    // once it's singing it takes a lighter cut than the one that started it to stop it
    const chatter = f > 0.003 && width > blim * (st.live.chatter ? 0.88 : 1) && apEff > 0.02;
    // a thin blade ground too long for its width: the first chatter snaps it
    if (chatter && t.kind === 'parting' && own?.deep && own.deep > SNAP * (t.width ?? 2) && wear0 < 1.2) {
      st.wear[st.toolId] = 1.2;
      st.live.chatter = true;
      rep.events.push({ type: 'crash', message: `Snap. The blade’s ${own.deep} mm long and only ${(t.width ?? 2).toFixed(2)} wide: it let go when it chattered. Grind it back, or design a shorter one.` });
      Object.assign(st, { spindleOn: false }); rep.stall = true;
      return rep;
    }
    const mass = massKg(wp, m.density);
    const T = 20 + LUBE[st.lube].temp * cookTemperatureRise(m, kc, Math.max(vc, 1), Math.max(h, 0.005));
    const soften = T > SOFTEN_C[t.toolMaterial];
    const life = t.toolMaterial === 'hss' ? m.taylor.hss : m.taylor.carbide;
    const TL = taylorLife(Math.max(vc, 1) / LUBE[st.lube].life, life.n, life.C) * edgeLife(t, m);
    // rubbing: dwelling against the work, or skimming so little that the edge can't form a chip.
    // Sliding back over an already-finished surface (nothing coming off) is not rubbing.
    const isRub = pathLen < 1e-6 ? true : removedByTool > 1e-6 && (f < 0.004 || h < H_MIN || ap < 0.01);
    st.live.dwell = isRub ? st.live.dwell + dt : 0;
    // work hardening at the contact when rubbing (stainless!)
    if (isRub && m.workHardening > 0.3 && st.live.dwell > 0.4 && !isBore) {
      const i = idxAt(z1 + t.noseRadius);
      for (let j = i - 4; j <= i + 4; j++) if (solidAt(wp, j)) { wp.outer.skin[j] = 0.15 * m.workHardening; wp.outer.skinFactor[j] = 1 + 0.8 * m.workHardening; }
    }
    const skinIdx = idxAt(z1);
    const skinF = !isBore && solidAt(wp, skinIdx) && ap <= wp.outer.skin[skinIdx] + 1e-9 ? wp.outer.skinFactor[skinIdx] : 1;
    const dWear = (dt / 60 / TL) * skinF * skinF * (chatter ? 2 : 1) * (soften ? 10 : 1) * (isRub ? 0.5 : 1) * (rep.interrupted ? 1 + 2 * (1 - cov) : 1);
    st.wear[st.toolId] = Math.min(wear0 + dWear, 1.2);
    heatStep(wp, m, mass, surfaceAreaM2(wp), pW + (isRub ? 15 : 0), dt, st.lube);
    st.live.chatter = chatter;
    rep.powerW = pW;
    rep.chatter = chatter;
    rep.chatterHz = Math.sqrt((kEff * 1000) / Math.max(mass * 0.6 + 1.5, 0.5)) / (2 * Math.PI);
    rep.rub = isRub && st.live.dwell > 0.25;
    rep.soften = soften;
    rep.bue = bue;
    rep.tCut = T;
    const cc = chipColour(T); rep.chip = cc.name; rep.chipHex = cc.hex;
    const avail = AVAIL();
    // spindle, belt and chuck inertia smooth the load the motor sees (time constant ≈ 0.15 s) [BAL]
    const k = 1 - Math.exp(-dt / 0.15);
    st.live.pAvg += (pW - st.live.pAvg) * k;
    const pSeen = st.live.pAvg;
    if (pSeen > avail) {
      rep.rpmActual = rpm * Math.sqrt(avail / pSeen);
      for (let j = idxAt(z1); j < idxAt(z1) + 12 && j < wp.n; j++) if (solidAt(wp, j)) wp.outer.flags[j] |= FLAG_STALL;
    }
    if (pSeen > 1.6 * avail) {
      st.spindleOn = false;
      rep.stall = true;
      rep.rpmActual = 0;
      st.live.pAvg = 0;
      rep.events.push({ type: 'warn', message: `The belt slipped and the spindle stalled (${pSeen.toFixed(0)} W asked of a ${SOUTHFIELD_9.motorW} W motor). Back out, restart, take less.` });
    }
  } else {
    st.live.chatter = false;
    st.live.dwell = 0;
    st.live.pAvg *= Math.exp(-dt / 0.15);
    cool(wp, m, dt);
  }
  return rep;
}

/** Put the tool's shape into the work at (z, x). */
function stampTool(wp: Workpiece, t: Tool, z: number, x: number, rec: Parameters<typeof stampOD>[4], ra: number, stats: StampStats): number {
  if (t.kind === 'parting') return stampBlade(wp, z, x, t.width ?? 2, ra);
  if (t.kind === 'boring') return stampID(wp, z, x, t.noseRadius, rec);
  if (t.kind === 'threading') return stampODShape(wp, z, x, (dz) => vShape(dz, threadFlat(t), t.includedDeg), z - V_WINDOW, z + V_WINDOW, rec, stats);
  return stampOD(wp, z, x, t.noseRadius, rec);
}

/** Parting blade: a flat-ended rectangle [z, z+w] fed radially. */
function stampBlade(wp: Workpiece, z: number, x: number, w: number, ra: number): number {
  let removed = 0;
  for (let i = Math.max(0, idxAt(z + DZ / 2)); i <= idxAt(z + w - DZ / 2) && i < wp.n; i++) {
    if (!solidAt(wp, i)) continue;
    if (wp.outer.r[i] > x) {
      removed += (wp.outer.r[i] - Math.max(x, wp.inner.r[i])) * DZ;
      wp.outer.r[i] = Math.max(x, wp.inner.r[i]);
      wp.outer.ra[i] = ra;
      wp.outer.pass[i] = -3;
    }
  }
  return removed;
}

/**
 * The live centre on the quill: wind it up to the work and it stops where its point meets the end — in
 * the centre hole if there is one (then it holds the work), on the face if not.
 */
function seatCentre(st: LatheState, wp: Workpiece, from: number, rep: FrameReport) {
  const c = st.tail.centre!;
  const hole = tailHole(st, wp);
  const stopAt = hole ? hole.seat : wp.zEnd;
  const say = (type: 'info' | 'warn', message: string) => {
    if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type, message }); st.live.lastWarnT = st.t; }
  };
  if (st.tail.tip <= stopAt + 1e-6 && st.tail.tip < from) {
    st.tail.tip = stopAt;
    if (!hole) { c.seated = false; rep.blocked = true; say('warn', 'The centre’s point is up against a flat end. Centre drill the end first.'); }
    else if (!st.cond.tailLocks) { c.seated = false; st.tail.tip = stopAt + 1.5; say('warn', 'The tailstock slides back as soon as the centre takes any load — it won’t lock without its clamp stud (R3).'); }
    else if (!c.seated) { c.seated = true; say('info', 'The centre’s in. Snug, not tight: the work should still turn by hand.'); }
  } else if (st.tail.tip <= stopAt + 1e-6) {
    st.tail.tip = stopAt;
  } else if (c.seated && st.tail.tip > stopAt + 0.02) {
    c.seated = false;
    say('info', 'Centre backed off: the end is free again.');
  }
}

/** Put the live centre in the tailstock quill (instead of the drill chuck), wound back clear of the work. */
export function fitCentre(st: LatheState) {
  st.tail.drill = null;
  st.tail.centre = { seated: false };
  st.tail.tip = (st.wp?.zEnd ?? 60) + 8;
}

export function removeCentre(st: LatheState) {
  st.tail.centre = null;
  st.tail.tip = 200;
}

/** Fit a drill in the tailstock chuck; the tailstock is slid up so the tip sits 5 mm off the work. */
export function fitDrill(st: LatheState, dia: number, label: string, oversize: number, centre?: { body: number; pilotLen: number }) {
  st.tail.centre = null;
  st.tail.drill = { dia, label, oversize: centre ? 0 : oversize, ...(centre ? { centre } : {}) };
  st.tail.tip = (st.wp?.zEnd ?? 60) + 5;
}

export function removeDrill(st: LatheState) {
  st.tail.drill = null;
  st.tail.tip = 200;
}


/* ---------------- the four-jaw: jaws and dialling in ---------------- */

/** Chuck-key travel: one turn of a jaw screw moves the jaw this far, mm. [BAL; VERIFY] */
export const JAW_MM_PER_REV = 2.0;

/**
 * Turn the chuck key on a pair of opposite jaws. d13 > 0: tighten jaw 1, slack off jaw 3 — the work
 * moves away from jaw 1 (−x in the chuck frame). d24 likewise for jaws 2 and 4 (−y). Tightening never
 * lands exactly where you meant: a little scatter, and a little nudge on the other pair. [BAL]
 */
export function adjustJaws(st: LatheState, d13: number, d24: number): string | null {
  const f = st.four;
  if (!f) return 'The work isn’t in the four-jaw.';
  if (f.cut) return 'You’ve cut in this setting — moving a jaw now loses it. Unchuck and set up again.';
  if (st.spindleOn) return 'Stop the spindle before you touch the chuck key.';
  const h = Math.sin(st.t * 12.9898 + (f.ex + f.ey) * 78.233) * 43758.5453;
  const noise = (h - Math.floor(h)) * 2 - 1;
  f.ex -= d13 * (1 + 0.04 * noise) - 0.03 * d24;
  f.ey -= d24 * (1 + 0.04 * noise) + 0.03 * d13;
  if (f.base.geom) f.raysStale = true;
  placeFour(st);
  return null;
}

/**
 * Where the outside surface is under an indicator touching the work at height z from the top, with the
 * chuck turned by hand to `chuckDeg` (0 = jaw 1 at the top). Radius from the spindle axis, mm.
 */
export function indicatorRadius(st: LatheState, z: number, chuckDeg: number): number | null {
  const wp = st.wp; if (!wp) return null;
  const i = Math.min(wp.n - 1, Math.max(0, Math.floor(z / DZ)));
  // the indicator is fixed at the top; in the chuck's frame it looks along 90° − chuck angle
  const theta = ((90 - chuckDeg) * Math.PI) / 180 - Math.PI / 2;
  const f = st.four;
  if (f && f.offAxis && f.rays) return surfaceAt(f.rays, z, theta);
  if (f) {
    const b = f.base; const j = Math.min(b.n - 1, Math.max(0, Math.floor(z / DZ)));
    const R = b.outer.r[j], e = Math.hypot(f.ex, f.ey), phi = Math.atan2(f.ey, f.ex);
    const s = Math.sin(theta - phi), c = Math.cos(theta - phi);
    return e * c + Math.sqrt(Math.max(R * R - e * e * s * s, 0));
  }
  // three-jaw or centres: a surface cut in another setting swings about this one's axis
  const R = wp.outer.r[i];
  const a = poseOf(wp, wp.outer.setup[i]), c = poseOf(wp, wp.setup);
  return R + (a[0] - c[0]) * Math.cos(theta) + (a[1] - c[1]) * Math.sin(theta);
}
