/**
 * sim/fit — slot interfaces and fit evaluation (SIMULATION.md §11, D10).
 * MVP slot: the Southfield cross-slide nut. Values [BAL][VERIFY] pending research R-6, R-10.
 */
import { clamp } from '../core/units';
import { pitchDiameter, threadExtremes, zoneStats, type Workpiece } from './workpiece';

export interface NutSlot {
  /** housing bore the nut body sits in, mm */
  housingDia: number;
  /** target length range, mm */
  length: [number, number];
  /** minor diameter window that the 1/2-10 Acme tap can thread properly, mm */
  tapDrillWindow: [number, number];
}

/** 0.750 in housing; 1/2-10 Acme thread: tap drill ≈ 0.41 in (10.4 mm) [VERIFY R-10]. */
export const CROSS_NUT_SLOT: NutSlot = {
  housingDia: 19.05,
  length: [24.6, 25.6],
  tapDrillWindow: [10.25, 10.65],
};

export interface NutFit {
  ok: boolean;
  installable: boolean;
  backlashMm: number;
  notes: string[];
  odMax: number;
  odMin: number;
  bore: number;
  length: number;
}

/**
 * Evaluate a made nut (already tapped) against the slot.
 * Functional mapping [BAL][VERIFY direction]:
 *   backlash = thread clearance (from minor diameter: a bigger tap-drill hole = shallower thread)
 *            + 0.8 × body clearance beyond 0.05 mm (the nut rocks in its housing)
 */
export function evaluateNut(part: Workpiece, slot = CROSS_NUT_SLOT): NutFit {
  const len = part.zEnd;
  const od = zoneStats(part, 1, Math.max(len - 1, 1.5), 'od');
  const bore = zoneStats(part, 1, Math.max(len - 1, 1.5), 'id');
  const notes: string[] = [];
  const odMax = od?.max ?? 0, odMin = od?.min ?? 0, boreD = bore?.mean ?? 0;
  let installable = true;
  if (!od) { installable = false; notes.push('No body diameter to fit.'); }
  if (odMax > slot.housingDia - 0.005) { installable = false; notes.push(`Body Ø${odMax.toFixed(3)} is too big for the Ø${slot.housingDia.toFixed(2)} housing — it won’t go in.`); }
  if (len < slot.length[0] || len > slot.length[1]) {
    if (len > slot.length[1]) { installable = false; notes.push(`Too long (${len.toFixed(2)} mm) for the slot.`); }
    else notes.push(`A bit short (${len.toFixed(2)} mm): less thread engagement.`);
  }
  if (boreD <= 0) { installable = false; notes.push('It has no threaded bore.'); }
  const [lo, hi] = slot.tapDrillWindow;
  let threadClear = 0.03;
  if (boreD > 0 && boreD < lo) { installable = false; notes.push(`Bore Ø${boreD.toFixed(2)} is under the tap-drill size: the tap would bind and snap.`); }
  if (boreD > hi) notes.push(`Bore Ø${boreD.toFixed(2)} is over size: shallow threads.`);
  threadClear += clamp(boreD - lo, 0, 2) * 0.35;
  const bodyClear = slot.housingDia - odMax;
  const rock = Math.max(bodyClear - 0.05, 0) * 0.8;
  if (bodyClear > 0.05) notes.push(`Body is ${bodyClear.toFixed(3)} mm loose in the housing: it will rock.`);
  if (len < slot.length[0]) threadClear += (slot.length[0] - len) * 0.02;
  const backlash = threadClear + rock;
  return { ok: installable, installable, backlashMm: backlash, notes, odMax, odMin, bore: boreD, length: len };
}

/* ---------------- R3: the tailstock clamp stud (an outside 1/2-13 UNC thread) ---------------- */

/** An outside thread and the nut it has to run into. `tpi` may be fractional for a metric pitch (25.4 / pitch). */
export interface StudSpec {
  tpi: number;
  /** metric: the nominal pitch, mm */
  metric?: number;
  major: [number, number];
  pd: [number, number];
  nutPd: number;
  nutMinor: number;
  threadLen: number;
  length: [number, number];
  shank: [number, number];
}

/**
 * 1/2-13 UNC class 2A outside thread, and the old tailstock clamp nut it has to run into
 * (ASME B1.1 limits, converted; the nut is a worn-in 2B nut near the middle of its band) [VERIFY R-10].
 */
export const CLAMP_STUD: StudSpec = {
  tpi: 13,
  major: [12.344, 12.662] as [number, number],    // 0.4860–0.4985 in
  pd: [11.265, 11.392] as [number, number],       // 0.4435–0.4485 in
  nutPd: 11.46,                                   // the nut's pitch diameter
  nutMinor: 10.65,                                // the nut's crests: a stud root above this rides on them
  threadLen: 18,                                  // full thread wanted from the end, mm
  length: [46, 54] as [number, number],
  shank: [12.0, 12.75] as [number, number],
};

/** ½-20 UNF class 2A, and the customer's nut (2B, mid-band) [VERIFY R-10]. */
export const AXLE_STUD: StudSpec = {
  tpi: 20,
  major: [12.461, 12.667],                        // 0.4906–0.4987 in
  pd: [11.732, 11.841],                           // 0.4619–0.4662 in
  nutPd: 11.94,
  nutMinor: 11.45,
  threadLen: 20,
  length: [39.7, 40.3],
  shank: [12.0, 12.75],
};

/** M10 × 1.5 6g, and the customer's 6H nut (ISO 965 limits) [VERIFY]. */
export const M10_STUD: StudSpec = {
  tpi: 25.4 / 1.5, metric: 1.5,
  major: [9.732, 9.968], pd: [8.862, 8.994], nutPd: 9.10, nutMinor: 8.50, threadLen: 25,
  length: [44.7, 45.3], shank: [9.7, 10.0],
};
/** M12 × 1.75 6g feed screw, and its 6H nut [VERIFY]. */
export const M12_SCREW: StudSpec = {
  tpi: 25.4 / 1.75, metric: 1.75,
  major: [11.701, 11.966], pd: [10.679, 10.829], nutPd: 10.95, nutMinor: 10.25, threadLen: 110,
  length: [149.5, 150.5], shank: [11.7, 12.0],
};

/**
 * A standard outside thread (class 2A / 6g) and a customer's mid-band nut, from the nominal size and pitch.
 * Fitted to the ISO 965 / ASME B1.1 limits of the specs above (within a few µm on those) [VERIFY R-10]:
 * allowance ≈ 0.03, pitch-Ø band ≈ 0.06 + 0.05p, major band ≈ 0.1 + 0.09p; the nut's PD sits ≈ 0.05 + 0.02p over basic.
 */
export function studSpec(o: { major: number; tpi?: number; pitch?: number; threadLen: number; length: number }): StudSpec {
  const p = o.pitch ?? 25.4 / o.tpi!;
  const es = 0.03, pdBasic = o.major - 0.6495 * p;
  const pdMax = pdBasic - es, majMax = o.major - es;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    tpi: o.pitch ? 25.4 / o.pitch : o.tpi!, ...(o.pitch ? { metric: o.pitch } : {}),
    major: [r3(majMax - (0.1 + 0.09 * p)), r3(majMax)],
    pd: [r3(pdMax - (0.06 + 0.05 * p)), r3(pdMax)],
    nutPd: r3(pdBasic + 0.05 + 0.02 * p),
    nutMinor: r3(o.major - 1.0825 * p + 0.13),
    threadLen: o.threadLen,
    length: [o.length - 0.3, o.length + 0.3],
    shank: [r3(o.major - 0.3), r3(o.major)],
  };
}

export type NutVerdict = 'none' | 'wrongPitch' | 'crossed' | 'wontStart' | 'binds' | 'snug' | 'good' | 'loose';
export interface StudFit {
  verdict: NutVerdict;
  /** what the nut does on it, in words */
  feel: string;
  /** how many turns the nut runs on before it binds (when it binds) */
  turns: number;
  pd: number | null;
  major: number | null;
  minor: number | null;
  threadLen: number;
  installable: boolean;
  notes: string[];
}

/**
 * Run the nut onto the thread by hand. Pitch diameter is checked a pitch at a time from the end,
 * so a tapered thread lets the nut start and then binds, as it does in the hand.
 */
export function tryNut(wp: Workpiece, spec = CLAMP_STUD): StudFit {
  const tr = wp.thread;
  const p = 25.4 / spec.tpi;
  const base = { pd: null, major: null, minor: null, threadLen: 0, installable: false, turns: 0 };
  if (!tr) return { ...base, verdict: 'none', feel: 'There’s no thread to put a nut on.', notes: [] };
  const pThread = 25.4 / tr.tpi, pNut = 25.4 / spec.tpi;
  const label = (tpi: number, m?: number) => (m ? `${m} mm pitch` : Number.isInteger(tpi) ? `${tpi} TPI` : `${(25.4 / tpi).toFixed(3)} mm pitch`);
  if (Math.abs(pThread - pNut) > 0.003 * pNut) return { ...base, verdict: 'wrongPitch', feel: `The nut won’t go past the first thread: this is ${label(tr.tpi, tr.metric)}, the nut is ${label(spec.tpi, spec.metric)}.`, notes: [] };
  // how far from the end the thread form runs (root clearly below the crest)
  const ex0 = threadExtremes(wp, 0.5, 0.5 + 2 * p);
  let len = 0;
  for (let s = 0.5; s + p <= wp.zEnd; s += p) {
    const e = threadExtremes(wp, s, s + p);
    if (!e || e.major - e.minor < 1.0) break;
    len = s + p;
  }
  const pdWhole = len >= 2 * p ? pitchDiameter(wp, 0.5, len, p) : null;
  const ext = len > 0 ? threadExtremes(wp, 0.5, len) : null;
  const out = { pd: pdWhole, major: ext?.major ?? ex0?.major ?? null, minor: ext?.minor ?? null, threadLen: len };
  if (len < 2 * p || pdWhole == null) return { ...base, ...out, verdict: 'wontStart', feel: 'The nut won’t start — there’s hardly any thread form yet.', notes: [] };
  if (tr.crossed) return { ...base, ...out, verdict: 'crossed', feel: 'The nut spins on but rocks and grates: the lands are cut away. This thread is crossed.', notes: ['Cross-threaded: some passes dropped in out of step.'] };
  if ((ext?.minor ?? 0) > spec.nutMinor) return { ...base, ...out, verdict: 'wontStart', feel: 'The nut won’t start: its crests ride on the root. Cut deeper.', notes: [] };
  // pitch by pitch from the end: the nut runs on while the thread is under its own size
  let turns = 0;
  for (let s = 0.5; s + 2 * p <= len + 1e-9; s += p) {
    const pd = pitchDiameter(wp, s, s + 2 * p, p);
    if (pd == null || pd > spec.nutPd - 0.005) break;
    turns++;
  }
  // how far the nut got; the last pitch or two is the run-out where the tool came out, and the nut stops there
  const reach = 0.5 + (turns + 1) * p;
  const fullTo = Math.min(len - 2 * p, spec.threadLen);
  const notes: string[] = [];
  const clear = spec.nutPd - pdWhole;
  let verdict: NutVerdict;
  let feel: string;
  if (turns === 0) { verdict = 'wontStart'; feel = 'The nut won’t start — the thread is still too full. Another pass or two.'; }
  else if (reach < fullTo) { verdict = 'binds'; feel = `The nut runs on ${turns} turn${turns > 1 ? 's' : ''} and binds — the thread is fuller further in (taper, or the work sprang away).`; }
  else if (clear < 0.03) { verdict = 'snug'; feel = 'The nut runs on, snug all the way — a good class 2 fit, on the tight side.'; }
  else if (clear <= 0.2) { verdict = 'good'; feel = 'The nut runs on smoothly with just a whisper of play. That’s the one.'; }
  else { verdict = 'loose'; feel = 'The nut runs on but rocks on the thread — too deep.'; }
  if (pdWhole < spec.pd[0]) notes.push(`Pitch Ø ${pdWhole.toFixed(3)} is under the class 2A limit.`);
  if (pdWhole > spec.pd[1] && (verdict === 'snug' || verdict === 'good')) notes.push(`Pitch Ø ${pdWhole.toFixed(3)} is a hair over the 2A limit, but the nut likes it.`);
  if (len < spec.threadLen) notes.push(`Only ${len.toFixed(1)} mm of full thread — ${spec.threadLen} wanted.`);
  const lenOk = wp.zEnd >= spec.length[0] && wp.zEnd <= spec.length[1];
  if (!lenOk) notes.push(`${wp.zEnd.toFixed(1)} mm long — the clamp wants ${spec.length[0]}–${spec.length[1]}.`);
  const installable = (verdict === 'good' || verdict === 'snug') && len >= spec.threadLen - 2 && lenOk;
  return { verdict, feel, turns, ...out, installable, notes };
}
