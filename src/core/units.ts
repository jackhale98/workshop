/**
 * core/units — internal unit conventions (SIMULATION.md §1, contract M0-04).
 * Internal: mm, s, N, W, °C, kg. Imperial converts only at mechanism and display boundaries.
 * Brands are used on the values that cross the imperial/metric boundary, where mix-ups happen.
 */
export type Mm = number & { readonly __unit: 'mm' };
export type Inch = number & { readonly __unit: 'in' };

/** Exact by definition. */
export const MM_PER_INCH = 25.4;

export const mm = (v: number) => v as Mm;
export const inch = (v: number) => v as Inch;
export const inToMm = (v: Inch | number): Mm => (v * MM_PER_INCH) as Mm;
export const mmToIn = (v: Mm | number): Inch => (v / MM_PER_INCH) as Inch;

export type UnitSystem = 'metric' | 'imperial';

/** Display helpers (UI only). */
export function fmtLen(vMm: number, units: UnitSystem, digits?: number): string {
  if (units === 'imperial') {
    const d = digits ?? 4;
    return `${(vMm / MM_PER_INCH).toFixed(d)} in`;
  }
  return `${vMm.toFixed(digits ?? 2)} mm`;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const DEG = Math.PI / 180;
