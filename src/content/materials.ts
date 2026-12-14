import { MaterialSchema, type Material } from './schemas';

/**
 * MVP material table (SIMULATION.md §14). Physical constants are handbook-typical values;
 * cutting constants (kc1.1, mc, Taylor C/n, BUE speed) are placeholders flagged VERIFY/BAL
 * until the verification agent fills them from cited sources (research task R-2, R-3).
 */
const raw: Material[] = [
  {
    schemaVersion: 1, id: 'steel-1018', name: '1018 mild steel', colour: '#8c9096',
    E_GPa: 200, density: 7870, specificHeat: 486, conductivity: 51.9, alpha: 12e-6,
    kc11: 1700, mc: 0.25, workHardening: 0.15, vBue: 15, hssSpeed: [25, 38],
    taylor: { hss: { n: 0.125, C: 70 }, carbide: { n: 0.25, C: 300 } },
    priceIndexPerKg: 1.0,
    status: { E_GPa: 'SRC', alpha: 'SRC', kc11: 'VERIFY', mc: 'VERIFY', taylor: 'VERIFY', vBue: 'BAL', workHardening: 'BAL' },
    binder: 'mat-mild-steel',
  },
  {
    schemaVersion: 1, id: 'steel-12l14', name: '12L14 free-machining steel', colour: '#8f9399',
    E_GPa: 200, density: 7870, specificHeat: 470, conductivity: 51.9, alpha: 12e-6,
    kc11: 1400, mc: 0.24, workHardening: 0.1, vBue: 10, hssSpeed: [80, 100],
    taylor: { hss: { n: 0.125, C: 130 }, carbide: { n: 0.25, C: 450 } },
    priceIndexPerKg: 1.3,
    status: { kc11: 'VERIFY', taylor: 'VERIFY' },
    binder: 'mat-mild-steel',
  },
  {
    schemaVersion: 1, id: 'al-6061', name: '6061-T6 aluminium', colour: '#b9bec4',
    E_GPa: 69, density: 2700, specificHeat: 896, conductivity: 167, alpha: 23.6e-6,
    kc11: 700, mc: 0.25, workHardening: 0.05, vBue: 60, hssSpeed: [75, 100],
    taylor: { hss: { n: 0.15, C: 300 }, carbide: { n: 0.3, C: 1200 } },
    priceIndexPerKg: 3.0,
    status: { kc11: 'VERIFY', taylor: 'VERIFY', vBue: 'BAL' },
    binder: 'mat-aluminium',
  },
  {
    schemaVersion: 1, id: 'brass-360', name: '360 free-cutting brass', colour: '#c9a646',
    E_GPa: 97, density: 8500, specificHeat: 380, conductivity: 115, alpha: 20.5e-6,
    kc11: 780, mc: 0.18, workHardening: 0.05, vBue: 0, hssSpeed: [60, 90],
    taylor: { hss: { n: 0.15, C: 220 }, carbide: { n: 0.3, C: 800 } },
    priceIndexPerKg: 6.0,
    status: { kc11: 'VERIFY', taylor: 'VERIFY' },
    binder: 'mat-brass-bronze',
  },
  {
    schemaVersion: 1, id: 'bronze-932', name: '932 bearing bronze', colour: '#a8743a',
    E_GPa: 100, density: 8900, specificHeat: 376, conductivity: 58, alpha: 18e-6,
    kc11: 1000, mc: 0.2, workHardening: 0.2, vBue: 20, hssSpeed: [30, 45],
    taylor: { hss: { n: 0.13, C: 90 }, carbide: { n: 0.28, C: 360 } },
    priceIndexPerKg: 9.0,
    status: { kc11: 'VERIFY', taylor: 'VERIFY', vBue: 'BAL' },
    binder: 'mat-brass-bronze',
  },
  {
    schemaVersion: 1, id: 'ss-304', name: '304 stainless', colour: '#a3a7ab',
    E_GPa: 193, density: 8000, specificHeat: 500, conductivity: 16.2, alpha: 17.3e-6,
    kc11: 2000, mc: 0.21, workHardening: 0.9, vBue: 0, hssSpeed: [12, 25],
    taylor: { hss: { n: 0.12, C: 40 }, carbide: { n: 0.25, C: 180 } },
    priceIndexPerKg: 4.0,
    status: { kc11: 'VERIFY', taylor: 'VERIFY', workHardening: 'BAL' },
    binder: 'work-hardening',
  },
];

export const MATERIALS: Record<string, Material> = Object.fromEntries(
  raw.map((m) => [m.id, MaterialSchema.parse(m)]),
);

export function material(id: string): Material {
  const m = MATERIALS[id];
  if (!m) throw new Error(`Unknown material ${id}`);
  return m;
}

/** Thermal diffusivity K = k/(ρc), m²/s. */
export const diffusivity = (m: Material) => m.conductivity / (m.density * m.specificHeat);
