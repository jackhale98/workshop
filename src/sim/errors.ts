/**
 * sim/errors — error-contribution sources (SIMULATION.md §12, D16).
 * Contributions are RADIAL, in mm, signed as the surface's deviation r − ideal
 * (+ = surface further from the axis: oversize OD, oversize bore). Σ contributions = deviation (T-ERR-01).
 */
export const ERROR_SOURCES = [
  'backlash',
  'misalignment',
  'tailstock',
  'workDeflection',
  'toolDeflection',
  'toolWear',
  'bue',
  'thermal',
] as const;
export type ErrSource = (typeof ERROR_SOURCES)[number];

export const ERROR_META: Record<ErrSource | 'operator' | 'interaction', { label: string; binder: string }> = {
  backlash: { label: 'Cross-slide backlash', binder: 'backlash' },
  misalignment: { label: 'Headstock misalignment (taper)', binder: 'taper' },
  tailstock: { label: 'Tailstock off centre (taper)', binder: 'tailstock' },
  workDeflection: { label: 'Workpiece deflection', binder: 'deflection' },
  toolDeflection: { label: 'Tool & slide deflection (gib)', binder: 'gibs' },
  toolWear: { label: 'Tool wear', binder: 'tool-wear' },
  bue: { label: 'Built-up edge', binder: 'bue' },
  thermal: { label: 'Cut warm, shrank on cooling', binder: 'thermal' },
  operator: { label: 'Dial setting (operator)', binder: 'dials' },
  interaction: { label: 'Interaction (residual)', binder: 'error-breakdown' },
};

export const zeroContrib = (): Record<ErrSource, number> =>
  Object.fromEntries(ERROR_SOURCES.map((s) => [s, 0])) as Record<ErrSource, number>;
