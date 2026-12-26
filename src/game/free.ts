/**
 * game/free — R0 by hand: oil the cups, rock the chuck till it comes round, then work the carriage along the bed. Nothing's
 * broken, it's only stuck: each rock back against where it binds wins a little more, and forcing it wins nothing.
 */
import { freeLathe, type GameState } from './state';

export interface Freeing { oiled: number[]; /** how far the chuck goes either way before it binds, degrees */ arc: number; /** and the carriage, mm */ run: number }
/** Where the oil goes, and what it's for. */
export const OIL_POINTS: { name: string; part: 'chuck' | 'carriage' }[] = [
  { name: 'Back bearing', part: 'chuck' }, { name: 'Front bearing', part: 'chuck' },
  { name: 'Cross-slide', part: 'carriage' }, { name: 'Bed ways', part: 'carriage' }, { name: 'Leadscrew', part: 'carriage' },
];
/** past these it's free */
export const ARC_FREE = 180, RUN_FREE = 110;
const START: Freeing = { oiled: [], arc: 5, run: 4 };

export const freeing = (g: GameState): Freeing => g.lathe.freeing ?? START;
export const oiled = (g: GameState, part: 'chuck' | 'carriage') => OIL_POINTS.every((p, i) => p.part !== part || freeing(g).oiled.includes(i));
export const stage = (g: GameState): 'chuck' | 'carriage' | 'done' => (!g.lathe.seized ? 'done' : freeing(g).arc < ARC_FREE ? 'chuck' : 'carriage');

export function oilCup(g: GameState, i: number) {
  const f = freeing(g); if (!g.lathe.seized || f.oiled.includes(i)) return;
  g.lathe.freeing = { ...f, oiled: [...f.oiled, i] };
}

/** Rocked the other way against where it binds: what it feels like, and how much further it goes. */
export function rock(g: GameState): string {
  const f = freeing(g), at = stage(g);
  if (at === 'done') return '';
  if (!oiled(g, at)) return at === 'chuck' ? 'Dry. It won’t give without oil in both bearings.' : 'Dry. It wants oil on the slide, the ways and the leadscrew.';
  if (at === 'chuck') {
    const arc = f.arc * 1.8;
    g.lathe.freeing = { ...f, arc };
    return arc >= ARC_FREE ? 'It lets go, and comes right round.' : arc > 60 ? 'Nearly. You can hear the oil getting through.' : arc > 15 ? 'It’s giving. A bit more each time.' : 'A creak, and it moves a hair.';
  }
  const run = f.run * 1.9;
  if (run < RUN_FREE) { g.lathe.freeing = { ...f, run }; return run > 40 ? 'Running easier. The rust’s coming off on the wipers.' : 'It breaks away with a jerk, then stops again.'; }
  freeLathe(g);
  return 'It runs from end to end.';
}
