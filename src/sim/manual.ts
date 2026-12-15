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
import { material } from '../content/materials';
import { SOUTHFIELD_9 } from '../content/equipment';
import { clamp } from '../core/units';
import { zeroContrib } from './errors';
import {
  barCollision, cool, feedMm, heatStep, maxOD, tool, toolOffset, toolTipKStiffness, toolX, toolZ, workCompliance,
  BUE_RADIAL, E_HSS, H_MIN, WEAR_RADIAL, ZETA, type LatheState, type SimEvent,
} from './lathe';
import { idealPos, takeUpFraction, turnDial } from './mechanism';
import {
  chatterLimit, chipColour, chipThickness, cookTemperatureRise, cuttingSpeed, LUBE, raTheoretical,
  secondMoment, SOFTEN_C, specificCuttingForce, taylorLife,
} from './physics';
import {
  DZ, jawFace, FLAG_BUE, FLAG_CHATTER, FLAG_HANDFEED, FLAG_RUB, FLAG_STALL, faceAt, idxAt, massKg, partOff, solidAt,
  stampID, stampOD, surfaceAreaM2, zAt, type Workpiece,
} from './workpiece';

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
  blocked: boolean;
  events: SimEvent[];
}

const AVAIL = () => SOUTHFIELD_9.motorW * SOUTHFIELD_9.efficiency;

function emptyReport(st: LatheState): FrameReport {
  return {
    engaged: false, touch: false, ap: 0, f: 0, vc: 0, powerW: 0, powerAvail: AVAIL(), rpmActual: st.spindleOn ? st.rpm : 0,
    chatter: false, chatterHz: 0, rub: false, stall: false, soften: false, bue: false, tCut: 20, chip: 'silver',
    chipHex: '#c8c8c8', removed: 0, knockedOff: false, atStop: false, blocked: false, events: [],
  };
}

/** Would the tool envelope at (z, x) touch material? (cheap test used to block moves with the spindle stopped) */
export function wouldCut(st: LatheState, wp: Workpiece, z: number, x: number): boolean {
  const t = tool(st);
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

export function step(st: LatheState, inp: ManualInput, dt: number): FrameReport {
  const rep = emptyReport(st);
  const wp = st.wp;
  const t = tool(st);
  const off = toolOffset(st.toolId);
  st.t += dt;
  const rpm = st.spindleOn ? st.rpm : 0;
  const revPerSec = rpm / 60;

  // ---- 1. Motions requested this frame ----
  let dz = inp.dCarriage;
  let dCross = inp.dCross;
  if (st.spindleOn && inp.powerFeed === 'long') dz -= feedMm(st) * revPerSec * dt;
  if (st.spindleOn && inp.powerFeed === 'cross') dCross += (feedMm(st) * 0.5 * revPerSec * dt) / st.x.mmPerGrad;

  // carriage stop: the stop is a hard limit for the carriage moving towards the chuck
  if (st.stopZ != null && dz < 0 && st.carriage + dz <= st.stopZ + 1e-9) {
    dz = Math.min(0, st.stopZ - st.carriage);
    rep.atStop = true;
    if (inp.powerFeed === 'long') rep.knockedOff = true;
  }
  // chuck jaws
  if (wp && toolZ(st) + dz < jawFace(wp) + 0.5 && toolX(st) < maxOD(wp) / 2 + 12 && dz < 0) {
    dz = Math.min(0, jawFace(wp) + 0.5 - toolZ(st));
    if (inp.powerFeed === 'long') rep.knockedOff = true;
    if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type: 'crash', message: 'Stopped just short of the chuck jaws.' }); st.live.lastWarnT = st.t; }
  }

  // ---- 2. Apply them through the mechanisms (backlash lives here) ----
  const z0 = toolZ(st), x0 = toolX(st), xi0 = idealPos(st.x) + off.x;
  const saved = { carriage: st.carriage, carriageIdeal: st.carriageIdeal, x: st.x, top: st.top };
  st.carriage += dz;
  st.carriageIdeal += dz;
  if (dCross !== 0) st.x = turnDial(st.x, -dCross).state;
  if (inp.dTop !== 0) st.top = turnDial(st.top, -inp.dTop).state;
  const z1 = toolZ(st), x1 = toolX(st), xi1 = idealPos(st.x) + off.x;

  // tailstock quill (drill)
  const drill = st.tail.drill;
  const quillFrom = st.tail.tip;
  if (drill) st.tail.tip = st.tail.tip - inp.dQuill;

  if (!wp) return rep;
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
    const msg = barHit && !barHitBefore
      ? barHit
      : t.kind === 'parting' && Math.abs(z1 - z0) > 1e-6
        ? 'A parting blade can’t cut sideways — wind it out before moving the carriage.'
        : 'The spindle is stopped — the tool just pushes against the work.';
    Object.assign(st, saved);
    rep.blocked = true;
    if (st.t - st.live.lastWarnT > 2) { rep.events.push({ type: 'crash', message: msg }); st.live.lastWarnT = st.t; }
    return rep;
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
  const kTool = toolTipKStiffness(st.cond.gib);
  const frac = takeUpFraction(st.cond.gib);
  const sl = st.x;
  const pLoad = isBore ? sl.p - frac * (sl.p - (sl.s - sl.b)) : sl.p + frac * (sl.s - sl.p);
  const backlashOff = pLoad - idealPos(sl);
  const D = isBore ? 2 * Math.max(x1, 0.5) : 2 * Math.max(Math.min(x1 + st.live.lastAp, maxOD(wp) / 2), 0.5);
  const vc = cuttingSpeed(rpm, D);
  const h = chipThickness(Math.max(f, 1e-4));
  const wear0 = st.wear[st.toolId] ?? 0;
  const kc = specificCuttingForce(m, h, t.rakeDeg, wear0);
  const cwFn = workCompliance(wp, m);
  const zc = z1 + t.noseRadius;
  const cW = cwFn(clamp(zc, 0, wp.zEnd)) + 1 / st.cond.spindleK;
  let cBar = 0;
  if (isBore) cBar = (Math.max(wp.zEnd - z1 + 8, 10) ** 3) / (3 * E_HSS * secondMoment(t.diameter ?? 8));
  const cT = 1 / kTool + cBar;
  // forces from the lagged depth (frames are short; this converges as the cut settles)
  const apLag = st.live.lastAp;
  const Fc = kc * apLag * Math.max(f, 0);
  const Fp = 0.4 * Fc;
  const dW = Fp * cW, dTl = Fp * cT;
  const bue = st.lube === 'dry' && vc > 0 && vc < m.vBue;
  const rub = st.live.engaged && (h < H_MIN || apLag < 0.01 || wear0 > 0.8);
  const floor = t.toolMaterial === 'hss' ? 0.4 : 0.3;
  let ra = Math.max(floor, raTheoretical(Math.max(f, 0.005), Math.max(t.noseRadius, 0.05))) * (1 + 2 * wear0 * wear0);
  if (bue) ra *= 3;
  if (st.live.chatter) ra *= 4;
  if (rub) ra *= 1.3;
  let flags = FLAG_HANDFEED * (inp.powerFeed === 'off' ? 1 : 0);
  if (st.live.chatter) flags |= FLAG_CHATTER;
  if (bue) flags |= FLAG_BUE;
  if (rub) flags |= FLAG_RUB;

  let removed = 0;
  const passId = Math.floor(st.t * 2) + 1; // surfaces generated in the same half-second share an id
  if (pathLen > 1e-9 && st.spindleOn && t.kind !== 'drill') {
    const n = Math.min(600, Math.max(1, Math.ceil(Math.max(Math.abs(z1 - z0), Math.abs(x1 - x0)) / (DZ / 2))));
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      const zt = z0 + (z1 - z0) * u;
      const xIdeal = xi0 + (xi1 - xi0) * u;
      const c = zeroContrib();
      c.backlash = backlashOff;
      c.misalignment = st.cond.misalign * (zt - st.touchRefZ);
      c.workDeflection = sgn * dW;
      c.toolDeflection = sgn * dTl;
      c.toolWear = sgn * WEAR_RADIAL * wear0;
      c.bue = bue ? -sgn * BUE_RADIAL : 0;
      const xWarm = xIdeal + c.backlash + c.misalignment + c.workDeflection + c.toolDeflection + c.toolWear + c.bue;
      const xCool = xWarm / (1 + m.alpha * (wp.tempC - 20));
      c.thermal = xCool - xWarm;
      const rec = { idealTip: xIdeal, contrib: c, ra, flags, pass: passId, skin: 0, skinFactor: 1 };
      if (t.kind === 'parting') removed += stampBlade(wp, zt, xCool, t.width ?? 2, ra);
      else if (isBore) removed += stampID(wp, zt, xCool, t.noseRadius, rec);
      else removed += stampOD(wp, zt, xCool, t.noseRadius, rec);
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
      for (let i = Math.max(0, idxAt(tip - tipLen)); i < wp.n; i++) {
        const z = zAt(i);
        if (z > wp.zEnd) break;
        const rr = z >= tip ? r : r * (1 - (tip - z) / tipLen);
        if (rr > wp.inner.r[i] && wp.outer.r[i] > wp.inner.r[i]) {
          removed += (Math.min(rr, wp.outer.r[i]) - wp.inner.r[i]) * DZ;
          if (rr >= wp.outer.r[i] - 0.05) { wp.outer.r[i] = 0; wp.inner.r[i] = 0; }
          else { wp.inner.r[i] = rr; wp.inner.ideal[i] = NaN; wp.inner.ra[i] = 3.2; wp.inner.pass[i] = -2; wp.inner.setup[i] = wp.setup; }
        }
      }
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
      const piece = partOff(wp, z1, t.width ?? 2, `part-${Math.round(st.t * 1000)}`);
      if (piece) rep.events.push({ type: 'parted', piece });
    }
  }

  // ---- 5. Frame physics from what was actually removed ----
  // the lathe tool and the tailstock drill are judged separately: only the tool can chatter or rub here
  const toolEngaged = removedByTool > 1e-6 || (st.live.engaged && st.spindleOn && wouldCut(st, wp, z1, x1 + sgn * 0.005));
  const drilling = drillP > 0;
  const engaged = toolEngaged || drilling;
  const ap = !toolEngaged ? 0 : pathLen > 1e-6 ? removedByTool / pathLen : st.live.lastAp * 0.9;
  rep.touch = !st.live.engaged && removedByTool > 0 && removedByTool < 0.02;
  st.live.engaged = toolEngaged;
  st.live.lastAp = 0.6 * ap + 0.4 * st.live.lastAp;
  rep.engaged = engaged;
  rep.ap = ap;
  rep.f = rep.f || f;
  rep.vc = vc;
  rep.removed = removed;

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
    const width = t.kind === 'parting' ? (t.width ?? 2) : apEff;
    const blim = chatterLimit(kEff, ZETA, kc) * (t.kind === 'parting' ? 1.6 : 1);
    const chatter = f > 0.003 && width > blim && apEff > 0.02;
    const mass = massKg(wp, m.density);
    const T = 20 + LUBE[st.lube].temp * cookTemperatureRise(m, kc, Math.max(vc, 1), Math.max(h, 0.005));
    const soften = T > SOFTEN_C[t.toolMaterial];
    const life = t.toolMaterial === 'hss' ? m.taylor.hss : m.taylor.carbide;
    const TL = taylorLife(Math.max(vc, 1) / LUBE[st.lube].life, life.n, life.C);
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
    const dWear = (dt / 60 / TL) * skinF * skinF * (chatter ? 2 : 1) * (soften ? 10 : 1) * (isRub ? 0.5 : 1);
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

/** Fit a drill in the tailstock chuck; the tailstock is slid up so the tip sits 5 mm off the work. */
export function fitDrill(st: LatheState, dia: number, label: string, oversize: number) {
  st.tail.drill = { dia, label, oversize };
  st.tail.tip = (st.wp?.zEnd ?? 60) + 5;
}

export function removeDrill(st: LatheState) {
  st.tail.drill = null;
  st.tail.tip = 200;
}

