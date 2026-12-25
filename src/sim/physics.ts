/**
 * sim/physics — the readable equations of SIMULATION.md §4–5, one pure function each,
 * so every test table row maps to exactly one function. Units in comments.
 */
import type { Material } from '../content/schemas';
import { diffusivity } from '../content/materials';

/** §4.1 [SRC] spindle speed, rpm. vc m/min, d mm. */
export const spindleRpm = (vc: number, d: number) => (1000 * vc) / (Math.PI * d);
/** §4.1 [SRC] cutting speed, m/min. */
export const cuttingSpeed = (rpm: number, d: number) => (Math.PI * d * rpm) / 1000;
/** §4.1 [SRC] cutting time for a pass, s. L mm, f mm/rev, N rpm. */
export const cuttingTime = (L: number, f: number, N: number) => (L / (f * N)) * 60;

/** §4.5 [SRC] kinematic roughness, µm. f mm/rev, rEps mm. */
export const raTheoretical = (f: number, rEps: number) => ((f * f) / (32 * rEps)) * 1000;

/** §4.2 [SRC form][VERIFY values] specific cutting force, N/mm². h mm. */
export function specificCuttingForce(m: Material, h: number, rakeDeg: number, wear: number): number {
  const hEff = Math.max(h, 0.005);
  const rakeCorr = 1 - 0.01 * (rakeDeg - 6); // [APPROX][VERIFY] γ_ref = 6°
  return m.kc11 * Math.pow(hEff, -m.mc) * rakeCorr * (1 + 0.3 * wear);
}

/** Uncut chip thickness, mm. κr = approach (entering) angle; RH turning tool κr ≈ 75° [BAL]. */
export const chipThickness = (f: number, kappaDeg = 75) => f * Math.sin((kappaDeg * Math.PI) / 180);

/** §4.2 forces, N. Passive/feed ratios [BAL][VERIFY]. */
export function forces(kc: number, ap: number, f: number, push = 1) {
  const Fc = kc * Math.max(ap, 0) * f;
  return { Fc, Fp: 0.4 * push * Fc, Ff: 0.5 * Fc };
}

/** §4.3 cutting power, W. Fc N, vc m/min. */
export const cuttingPower = (Fc: number, vc: number) => (Fc * vc) / 60;

/** Second moment of area of a (hollow) round section, mm⁴. d, di mm. */
export const secondMoment = (d: number, di = 0) => (Math.PI * (d ** 4 - di ** 4)) / 64;

/** §4.4 [SRC] cantilever tip deflection, mm. F N, L mm, E N/mm², I mm⁴. */
export const cantileverDeflection = (F: number, L: number, E: number, I: number) => (F * L ** 3) / (3 * E * I);

/** §4.6 [SRC] Taylor tool life, minutes. */
export const taylorLife = (vc: number, n: number, C: number) => Math.pow(C / Math.max(vc, 0.1), 1 / n);

/** §4.7 [SRC model][APPROX] minimum stability limit, mm. k N/mm, Ks N/mm². */
export const chatterLimit = (k: number, zeta: number, Ks: number) => (2 * k * zeta * (1 + zeta)) / Ks;

/**
 * §5.1 Cook's equation [SRC model][VERIFY constants], mean tool–chip temperature rise, K.
 * U = specific energy ≈ kc (N/mm² = MJ/m³), vc m/min, t0 mm.
 */
export function cookTemperatureRise(m: Material, kc: number, vc: number, t0: number): number {
  const U = kc * 1e6;                       // J/m³
  const rhoC = m.density * m.specificHeat;  // J/(m³·K)
  const V = vc / 60;                        // m/s
  const K = diffusivity(m);                 // m²/s
  return 0.4 * (U / rhoC) * Math.cbrt((V * (t0 / 1000)) / K);
}

/** §5.1 lubrication multipliers [BAL][VERIFY]. */
export const LUBE = {
  dry: { temp: 1.0, life: 1.0, h: 15, label: 'Dry' },
  oil: { temp: 0.92, life: 0.9, h: 30, label: 'Brush-on cutting oil' },
  drip: { temp: 0.88, life: 0.85, h: 60, label: 'Drip' },
} as const;
export type LubeMode = keyof typeof LUBE;

/** §5.3 [SRC] thermal expansion: size at temperature T of a part whose 20 °C size is L20. */
export const sizeAtTemp = (L20: number, alpha: number, T: number) => L20 * (1 + alpha * (T - 20));

/** HSS red-hardness softening threshold [VERIFY], °C. */
export const SOFTEN_C = { hss: 560, carbide: 900 } as const;

/** Chip colour bands for steel from interface temperature [BAL]. */
export function chipColour(T: number): { name: string; hex: string } {
  if (T < 330) return { name: 'silver', hex: '#c8c8c8' };
  if (T < 420) return { name: 'straw', hex: '#d8b65a' };
  if (T < 500) return { name: 'bronze', hex: '#a8692f' };
  if (T < 600) return { name: 'blue', hex: '#3b5bab' };
  return { name: 'dark blue-grey', hex: '#3d4452' };
}
