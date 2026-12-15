/**
 * sim/measure — instruments and readings (SIMULATION.md §10, D11, task M1-16).
 * reading = quantize(true_value_at_T + bias + N(0, σ), resolution). The true value is never shown.
 */
import { material } from '../content/materials';
import type { Instrument } from '../content/schemas';
import { hashString, makeRng, normal, type RngState } from '../core/rng';
import { MM_PER_INCH } from '../core/units';
import { sizeAtTemp } from './physics';
import { idAt, odOverWindow, pitchDiameter, solidAt, idxFromEnd, type Workpiece } from './workpiece';

/** Three-wire measurement of a 60° thread: M = PD + 3W − 0.86603·p (W = wire size). */
export const WIRE_MM = 0.0444 * MM_PER_INCH;
export const overWires = (pd: number, pitch: number) => pd + 3 * WIRE_MM - 0.86603 * pitch;
export const pdFromWires = (m: number, pitch: number) => m - 3 * WIRE_MM + 0.86603 * pitch;

export type MeasureTarget =
  | { kind: 'od'; s: number }
  | { kind: 'id'; s: number }
  | { kind: 'length' }
  | { kind: 'runout'; s: number }
  /** pitch diameter of an outside thread, over three wires, centred s mm from the end */
  | { kind: 'pd'; s: number };

export interface Reading {
  instrumentId: string;
  target: MeasureTarget;
  /** what the instrument shows, in its native units */
  shown: number;
  units: 'mm' | 'in';
  /** reading converted to mm (what the player would compute) */
  mm: number;
  text: string;
  timeMin: number;
  ok: boolean;
  note?: string;
  /** hidden truth at 20 °C, for the error breakdown / inspection only — never displayed directly */
  truth20: number;
}

/** Stable per-instrument bias for a save (seeded by save seed + instrument id). */
export function instrumentBias(saveSeed: string, inst: Instrument): number {
  const r = makeRng(hashString(`${saveSeed}:bias:${inst.id}`));
  return (r.s / 4294967296 * 2 - 1) * inst.biasRangeMm;
}

export function quantize(vMm: number, inst: Instrument): { shown: number; mm: number } {
  const f = inst.units === 'imperial' ? MM_PER_INCH : 1;
  const shown = Math.round(vMm / f / inst.resolution) * inst.resolution;
  return { shown, mm: shown * f };
}

export function formatShown(shown: number, inst: Instrument): string {
  const dec = Math.max(0, Math.round(-Math.log10(inst.resolution)));
  return inst.units === 'imperial' ? `${shown.toFixed(dec)} in` : `${shown.toFixed(dec)} mm`;
}

/** Truth at 20 °C for a target (mm). Runout: TIR. */
export function trueValue(wp: Workpiece, target: MeasureTarget, contactHalfWidth = 2.5): number {
  switch (target.kind) {
    case 'od': return odOverWindow(wp, target.s, contactHalfWidth);
    case 'id': return idAt(wp, target.s);
    case 'length': return wp.zEnd;
    case 'pd': {
      const p = MM_PER_INCH / (wp.thread?.tpi ?? 13);
      const s0 = Math.max(0.3, target.s - 1.5 * p);
      return pitchDiameter(wp, s0, s0 + 3 * p, p) ?? 0;
    }
    case 'runout': {
      const i = idxFromEnd(wp, target.s);
      if (!solidAt(wp, i)) return 0;
      // surfaces generated in this setup are concentric to the spindle; older ones carry the chuck pose
      return wp.outer.setup[i] === wp.setup ? 0.004 : 2 * wp.chuckE;
    }
  }
}

/** `truth` overrides the radius-map truth (a part that isn't round is measured from its solid). */
export function measure(wp: Workpiece, inst: Instrument, target: MeasureTarget, bias: number, rng: RngState, truth?: number): Reading {
  const m = material(wp.materialId);
  const base: Omit<Reading, 'shown' | 'mm' | 'text' | 'ok' | 'truth20'> = {
    instrumentId: inst.id, target, units: inst.units === 'imperial' ? 'in' : 'mm', timeMin: inst.timeMin,
  };
  if (!inst.measures.includes(target.kind)) {
    return { ...base, shown: NaN, mm: NaN, text: '—', ok: false, note: `${inst.name} can’t measure that.`, truth20: NaN };
  }
  const halfW = inst.id.startsWith('mic') ? 3.2 : inst.id === 'calipers' ? 4 : 1;
  const truth20 = truth ?? trueValue(wp, target, halfW);
  if (target.kind !== 'runout' && (truth20 <= 0 || truth20 < inst.range[0] || truth20 > inst.range[1])) {
    return { ...base, shown: NaN, mm: NaN, text: 'out of range', ok: false, note: `Outside the ${inst.name}’s range.`, truth20 };
  }
  const atTemp0 = target.kind === 'runout' ? truth20 : sizeAtTemp(truth20, m.alpha, wp.tempC);
  // over wires the micrometer reads M, not the pitch diameter itself
  const pitchMm = MM_PER_INCH / (wp.thread?.tpi ?? 13);
  const atTemp = target.kind === 'pd' ? overWires(atTemp0, pitchMm) : atTemp0;
  const technique = target.kind === 'id' && inst.id === 'calipers' ? normal(rng, -0.01, 0.015) : 0; // inside jaws read small
  const raw = atTemp + (target.kind === 'runout' ? 0 : bias) + normal(rng, 0, inst.sigmaMm) + technique;
  const q = quantize(Math.max(raw, 0), inst);
  const warm = wp.tempC > 28 ? ` Part is warm (${wp.tempC.toFixed(0)} °C).` : '';
  if (target.kind === 'pd') {
    const pd = pdFromWires(q.mm, pitchMm);
    return { ...base, shown: q.shown, mm: pd, text: `M ${formatShown(q.shown, inst)}`, ok: true, note: `Pitch Ø = M − 3W + 0.866p = ${pd.toFixed(3)} mm.${warm}`, truth20 };
  }
  return { ...base, shown: q.shown, mm: q.mm, text: formatShown(q.shown, inst), ok: true, note: warm || undefined, truth20 };
}
