/**
 * sim/measure — instruments and readings (SIMULATION.md §10, D11, task M1-16).
 * reading = quantize(true_value_at_T + bias + N(0, σ), resolution). The true value is never shown.
 */
import { material } from '../content/materials';
import type { Instrument } from '../content/schemas';
import { hashString, makeRng, normal, type RngState } from '../core/rng';
import { MM_PER_INCH } from '../core/units';
import { sizeAtTemp } from './physics';
import { idAt, odOverWindow, solidAt, idxFromEnd, type Workpiece } from './workpiece';

export type MeasureTarget =
  | { kind: 'od'; s: number }
  | { kind: 'id'; s: number }
  | { kind: 'length' }
  | { kind: 'runout'; s: number };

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
    case 'runout': {
      const i = idxFromEnd(wp, target.s);
      if (!solidAt(wp, i)) return 0;
      // surfaces generated in this setup are concentric to the spindle; older ones carry the chuck pose
      return wp.outer.setup[i] === wp.setup ? 0.004 : 2 * wp.chuckE;
    }
  }
}

export function measure(wp: Workpiece, inst: Instrument, target: MeasureTarget, bias: number, rng: RngState): Reading {
  const m = material(wp.materialId);
  const base: Omit<Reading, 'shown' | 'mm' | 'text' | 'ok' | 'truth20'> = {
    instrumentId: inst.id, target, units: inst.units === 'imperial' ? 'in' : 'mm', timeMin: inst.timeMin,
  };
  if (!inst.measures.includes(target.kind)) {
    return { ...base, shown: NaN, mm: NaN, text: '—', ok: false, note: `${inst.name} can’t measure that.`, truth20: NaN };
  }
  const halfW = inst.id.startsWith('mic') ? 3.2 : inst.id === 'calipers' ? 4 : 1;
  const truth20 = trueValue(wp, target, halfW);
  if (target.kind !== 'runout' && (truth20 <= 0 || truth20 < inst.range[0] || truth20 > inst.range[1])) {
    return { ...base, shown: NaN, mm: NaN, text: 'out of range', ok: false, note: `Outside the ${inst.name}’s range.`, truth20 };
  }
  const atTemp = target.kind === 'runout' ? truth20 : sizeAtTemp(truth20, m.alpha, wp.tempC);
  const technique = target.kind === 'id' && inst.id === 'calipers' ? normal(rng, -0.01, 0.015) : 0; // inside jaws read small
  const raw = atTemp + (target.kind === 'runout' ? 0 : bias) + normal(rng, 0, inst.sigmaMm) + technique;
  const q = quantize(Math.max(raw, 0), inst);
  const warm = wp.tempC > 28 ? ` Part is warm (${wp.tempC.toFixed(0)} °C).` : '';
  return { ...base, shown: q.shown, mm: q.mm, text: formatShown(q.shown, inst), ok: true, note: warm || undefined, truth20 };
}
