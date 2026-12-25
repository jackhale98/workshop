/**
 * game/gib — R2, the cross-slide gib, done by feel: a tapered strip held up against the dovetail by three screws.
 * Slack anywhere and the slide rocks under a cut; tight anywhere and it binds as it passes. Rock it to find the
 * slack, wind it through to find the tight spots, and turn the screws an eighth at a time until it does neither.
 *
 * Pure game logic. Each screw's right place is hidden and comes from the career's seed.
 */
import { makeRng, split, uniform } from '../core/rng';
import { flagBinder, log, spend, type GameState } from './state';

export const GIB_SCREWS = ['Front', 'Middle', 'Back'] as const;
/** What a gib set just right gives (sim cond.gib). [BAL] */
export const GIB_GOOD = 0.78;

/** Eighths of a turn from as found, where each screw is just right. */
export function gibTargets(g: GameState): number[] {
  const r = split(makeRng(g.seed), 'gib');
  return GIB_SCREWS.map(() => 2 + Math.floor(uniform(r, 0, 5.999)));
}
export const gibSet = (g: GameState) => g.lathe.gibSet ?? [0, 0, 0];
const off = (g: GameState) => { const t = gibTargets(g); return gibSet(g).map((s, i) => s - t[i]); };

const ready = (g: GameState) => (!g.lathe.sim ? 'No lathe.' : g.lathe.seized ? 'Free the lathe first.' : g.lathe.sim.spindleOn ? 'Stop the spindle first.' : null);

/** Turn a screw by eighths (+ in, − out). The slide is as stiff as its slackest corner lets it be. */
export function turnGibScrew(g: GameState, i: number, eighths: number): string | null {
  const no = ready(g); if (no) return no;
  const found = (g.lathe.gibFound ??= g.lathe.sim!.cond.gib);
  const set = gibSet(g).slice();
  set[i] = Math.max(-2, Math.min(12, set[i] + eighths));
  g.lathe.gibSet = set;
  g.lathe.gibFeel = undefined;
  const t = gibTargets(g), slack = set.map((s, k) => Math.max(0, t[k] - s) / t[k]);
  g.lathe.sim!.cond.gib = GIB_GOOD - (GIB_GOOD - Math.min(found, GIB_GOOD)) * Math.min(1, slack.reduce((a, b) => a + b, 0) / 3);
  spend(g, 2);
  return null;
}

/** Push and pull on the slide at each screw: what you feel is the slack. */
export function rockSlide(g: GameState): string {
  const no = ready(g); if (no) return no;
  spend(g, 3);
  const w = off(g).map((e) => (e <= -4 ? 'knocks' : e <= -2 ? 'clicks' : e === -1 ? 'just moves' : 'solid'));
  const text = `Rocking it: ${GIB_SCREWS.map((n, i) => `${n.toLowerCase()} ${w[i]}`).join(', ')}.`;
  g.lathe.gibFeel = { ...g.lathe.gibFeel, rock: text };
  return done(g, text);
}

/** Wind the slide from one end to the other: what you feel is the tight spots. */
export function windSlide(g: GameState): string {
  const no = ready(g); if (no) return no;
  spend(g, 3);
  const e = off(g), tight = GIB_SCREWS.filter((_, i) => e[i] >= 2).map((n) => n.toLowerCase());
  const worst = Math.max(...e);
  const text = tight.length
    ? `Winding it through: it ${worst >= 4 ? 'binds hard' : 'goes stiff'} at the ${tight.join(' and the ')} screw.`
    : worst >= 0 ? 'Winding it through: smooth, with a little drag.' : 'Winding it through: free, no drag at all.';
  g.lathe.gibFeel = { ...g.lathe.gibFeel, wind: text };
  return done(g, text);
}

/** Both tests clean, one after the other with nothing moved between: lock the nuts, that's R2. */
function done(g: GameState, text: string): string {
  if (g.lathe.gibAdjusted || !g.lathe.gibFeel?.rock || !g.lathe.gibFeel.wind || off(g).some((e) => Math.abs(e) > 1)) return text;
  finish(g);
  return `${text} That’s it: lock the nuts.`;
}
function finish(g: GameState) {
  g.lathe.gibAdjusted = true;
  log(g, 'Adjusted the cross-slide gib: the slide moves smoothly with a little drag now. (Restoration R2)');
  flagBinder(g, 'gibs');
}

/** The whole job done right in one go, for scripts and tests. */
export function adjustGib(g: GameState) {
  if (!g.lathe.sim || g.lathe.gibAdjusted) return;
  g.lathe.gibSet = gibTargets(g);
  g.lathe.sim.cond.gib = GIB_GOOD;
  spend(g, 35);
  finish(g);
}
