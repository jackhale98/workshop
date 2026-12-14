/**
 * core/rng — seedable, splittable, serialisable RNG (contract M0-05).
 * State is a single uint32 so it can be stored in saves and replayed exactly.
 */
export interface RngState { s: number }

export function hashString(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function makeRng(seed: number | string): RngState {
  return { s: typeof seed === 'string' ? hashString(seed) : seed >>> 0 };
}

/** Derive an independent stream (e.g. per job attempt, per instrument). */
export function split(rng: RngState, label: string): RngState {
  return { s: hashString(label, rng.s ^ 0x9e3779b9) };
}

/** mulberry32 step. Mutates the state in place and returns a float in [0,1). */
export function next(rng: RngState): number {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function uniform(rng: RngState, lo: number, hi: number): number {
  return lo + (hi - lo) * next(rng);
}

/** Standard normal via Box–Muller. */
export function normal(rng: RngState, mean = 0, sigma = 1): number {
  const u1 = Math.max(next(rng), 1e-12);
  const u2 = next(rng);
  return mean + sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function pick<T>(rng: RngState, arr: readonly T[]): T {
  return arr[Math.floor(next(rng) * arr.length)];
}
