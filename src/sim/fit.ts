/**
 * sim/fit — slot interfaces and fit evaluation (SIMULATION.md §11, D10).
 * MVP slot: the Southfield cross-slide nut. Values [BAL][VERIFY] pending research R-6, R-10.
 */
import { clamp } from '../core/units';
import { zoneStats, type Workpiece } from './workpiece';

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
