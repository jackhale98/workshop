/**
 * sim/mechanism — handwheel → dial → leadscrew → slide (SIMULATION.md §3.3, task M1-04).
 *
 * The screw position s follows the dial exactly. The slide p is coupled through a nut with
 * backlash b: s − b ≤ p ≤ s. When the screw drives in one direction it pushes the slide; on
 * reversal the first b of dial travel moves nothing (dead zone). The dial shows the DIAL, never
 * the slide — that is the lesson.
 *
 * Frame: the "ideal" (dial-implied) slide position is s, i.e. the position a perfect nut would give
 * when approached in the working direction (towards the work, negative X on a cross-slide).
 *
 * Load take-up [APPROX][BAL] — documented deviation for owner review: a cutting force that pushes
 * the slide into its slack moves it only if the gib is loose enough. fraction = takeUp(gib).
 */
import { clamp } from '../core/units';

export interface SlideState {
  /** screw position, mm (== ideal position) */
  s: number;
  /** actual slide position, mm */
  p: number;
  /** backlash, mm */
  b: number;
  /** mm of slide travel per dial graduation */
  mmPerGrad: number;
  /** dial zero offset: displayed reading = (s - zero) / mmPerGrad (graduations) */
  zero: number;
  /** actual slide position when the dial was zeroed (anchors the ideal frame) */
  pZero: number;
  /** last direction of screw motion: -1, 0, +1 */
  lastDir: -1 | 0 | 1;
}

export function makeSlide(opts: { s: number; b: number; mmPerGrad: number; takenUp: 'neg' | 'pos' }): SlideState {
  // 'neg' = slack taken up by moving negative (p = s); 'pos' = by moving positive (p = s - b)
  const p = opts.takenUp === 'neg' ? opts.s : opts.s - opts.b;
  return { s: opts.s, p, b: opts.b, mmPerGrad: opts.mmPerGrad, zero: opts.s, pZero: p, lastDir: opts.takenUp === 'neg' ? -1 : 1 };
}

/** Turn the handwheel by `grads` dial graduations (signed). Returns the slide's actual displacement. */
export function turnDial(sl: SlideState, grads: number): { state: SlideState; moved: number } {
  const ds = grads * sl.mmPerGrad;
  const s = sl.s + ds;
  const p = clamp(sl.p, s - sl.b, s);
  const dir: -1 | 0 | 1 = ds > 0 ? 1 : ds < 0 ? -1 : sl.lastDir;
  return { state: { ...sl, s, p, lastDir: dir }, moved: p - sl.p };
}

/** Move the screw by a distance in mm (assisted moves go through the same mechanism). */
export function moveBy(sl: SlideState, dMm: number) {
  return turnDial(sl, dMm / sl.mmPerGrad);
}

/** Dial reading in graduations relative to the player's zero. */
export const dialReading = (sl: SlideState) => (sl.s - sl.zero) / sl.mmPerGrad;

/** Set the dial to read zero here without moving anything (the collar is slipped). */
export const zeroDial = (sl: SlideState): SlideState => ({ ...sl, zero: sl.s, pZero: sl.p });

/**
 * Ideal (dial-implied) slide position: where a perfect, backlash-free mechanism would put the slide
 * given the dial travel since it was zeroed. Backlash error = actual − ideal.
 */
export const idealPos = (sl: SlideState) => sl.pZero + (sl.s - sl.zero);

/** Remaining slack in the positive direction (how far a positive force could push the slide). */
export const slackPositive = (sl: SlideState) => sl.s - sl.p;

/** Fraction of slack a cutting load can take up, from gib condition [BAL]. */
export const takeUpFraction = (gibCondition: number) => clamp((0.7 - gibCondition) / 0.7, 0, 1);
