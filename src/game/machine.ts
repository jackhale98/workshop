/**
 * game/machine — the Southfield's components in one place: what each one is, its condition, what that
 * does to the work, and the restoration (if any) that fixes it. The Restore tab and the machine record are
 * built from this list, so a new component (or a whole new machine) is an entry here plus its fix.
 *
 * Effects shown here are only what the player could know: measured, or what a fix leaves (never a hidden
 * number like the tailstock's true set-over).
 */
import { SOUTHFIELD_9 } from '../content/equipment';
import type { GameState } from './state';

export interface ComponentDef {
  id: string;
  name: string;
  /** the restoration that fixes it (R0…), if there is one */
  code?: string;
  /** the binder page about it */
  binder?: string;
  /** condition, and its effect on the work, for the machine record */
  record: (g: GameState) => { condition: string; effect: string };
  /** fixed (restoration done) */
  done?: (g: GameState) => boolean;
}

const sim = (g: GameState) => g.lathe.sim!;

export const LATHE_COMPONENTS: ComponentDef[] = [
  {
    id: 'ways', name: 'Ways, screws and oil cups', code: 'R0', binder: 'seized',
    record: (g) => ({ condition: g.lathe.seized ? 'Seized' : 'Freed, oiled', effect: g.lathe.seized ? 'won’t turn' : 'runs' }),
    done: (g) => !g.lathe.seized,
  },
  {
    id: 'cross-nut', name: 'Cross-slide nut', code: 'R1', binder: 'backlash',
    record: (g) => ({ condition: g.lathe.nutInstalled ? 'New (shop-made)' : 'Worn', effect: `backlash ${(sim(g).x.b / 25.4).toFixed(4)} in` }),
    done: (g) => g.lathe.nutInstalled,
  },
  {
    id: 'gib', name: 'Cross-slide gib', code: 'R2', binder: 'gibs',
    record: (g) => ({ condition: g.lathe.gibAdjusted ? 'Adjusted' : 'Loose', effect: `tool-side stiffness ${(6 + 34 * sim(g).cond.gib).toFixed(0)} kN/mm` }),
    done: (g) => g.lathe.gibAdjusted,
  },
  {
    id: 'tail-stud', name: 'Tailstock clamp stud', code: 'R3', binder: 'threading',
    record: (g) => ({
      condition: g.lathe.tailLocked ? `New (shop-made)${(g.lathe.tailLockQ ?? 1) < 0.9 ? ', a loose fit' : ''}` : 'Stripped',
      effect: g.lathe.tailLocked ? ((g.lathe.tailLockQ ?? 1) < 0.9 ? 'locks, but shifts a little under the drill' : 'locks solid') : 'creeps under the drill',
    }),
    done: (g) => !!g.lathe.tailLocked,
  },
  {
    id: 'tailstock', name: 'Tailstock alignment', code: 'R4', binder: 'tailstock',
    record: (g) => ({ condition: g.lathe.tailAligned ? 'Lined up by test cut' : 'Unknown', effect: g.lathe.tailAligned ? 'parallel between chuck and centre' : g.lathe.tailSetovers ? `set over ${g.lathe.tailSetovers}× so far` : 'long work may taper' }),
    done: (g) => !!g.lathe.tailAligned,
  },
  {
    id: 'bearings', name: 'Spindle bearings', code: 'R5', binder: 'bearings',
    record: (g) => ({ condition: g.lathe.bearingsAdjusted ? 'Taken up, run in' : 'Worn loose', effect: g.lathe.bearingLift != null ? `lift ${g.lathe.bearingLift.toFixed(2)} mm (last test)` : 'not measured' }),
    done: (g) => !!g.lathe.bearingsAdjusted,
  },
  {
    id: 'headstock', name: 'Headstock alignment', binder: 'taper',
    record: (g) => ({ condition: 'Slightly out', effect: `${(sim(g).cond.misalign * 1e3).toFixed(2)} mm/m taper (radial)` }),
  },
  {
    id: 'three-jaw', name: 'Three-jaw chuck',
    record: (g) => ({ condition: 'Worn scroll', effect: `≈${sim(g).cond.chuckTir.toFixed(2)} mm TIR on re-chucking` }),
  },
  {
    id: 'banjo', name: 'Change gears', binder: 'conversion-gear',
    record: (g) => ({ condition: sim(g).cond.metricTrain ? `Inch, and metric through the ${sim(g).cond.metricTrain} you made` : 'Inch only', effect: sim(g).cond.metricTrain === '47/37' ? 'metric pitches 0.021 % long' : sim(g).cond.metricTrain ? 'metric pitches exact' : '8–40 TPI' }),
  },
  {
    id: 'motor', name: 'Motor & belt',
    record: () => ({ condition: 'OK', effect: `${SOUTHFIELD_9.motorW} W, η ${SOUTHFIELD_9.efficiency}` }),
  },
];
