/**
 * game/variant — what this run's shop is like: how the inherited Southfield is worn (which part worst, which
 * part kindest), and what the market charges. Rolled from the career's seed, so a seed replays the same shop.
 *
 * Every restoration stays worth doing: each worn part is rolled inside a band that keeps it worn enough to
 * matter (R4 still has a tailstock to line up, R5 still lifts more than a hundredth). [BAL]
 */
import { makeRng, pick, split, uniform, type RngState } from '../core/rng';
import type { LatheCond } from '../sim/lathe';

interface Part {
  key: keyof LatheCond;
  /** kindest, as the classic machine, worst */
  range: [number, number, number];
  /** what the previous owner said about it when it was the worst on the machine */
  worst: string;
  kind: string;
}

const PARTS: Part[] = [
  { key: 'backlashX', range: [0.24, 0.38, 0.55], kind: 'the cross-slide nut', worst: 'The cross-slide has a lot of slop in it — near enough half a millimetre before it moves. I always meant to make a new nut.' },
  { key: 'gib', range: [0.6, 0.45, 0.3], kind: 'the gib', worst: 'The cross-slide rattles side to side. Tighten the gib before you trust a finishing cut.' },
  { key: 'misalign', range: [0.7e-4, 1.2e-4, 1.9e-4], kind: 'the headstock', worst: 'She turns a taper — the headstock was knocked years ago. Long work in the chuck comes out bigger at the end.' },
  { key: 'chuckTir', range: [0.045, 0.08, 0.13], kind: 'the three-jaw', worst: 'The three-jaw’s scroll is tired. Take a part out and put it back and it won’t run true again.' },
  { key: 'tailOff', range: [0.065, 0.11, 0.17], kind: 'the tailstock', worst: 'The tailstock’s been off centre since I dropped a chuck on it. Anything held on the centre comes out tapered.' },
  { key: 'bearing', range: [0.032, 0.05, 0.075], kind: 'the headstock bearings', worst: 'The spindle bearings want taking up. You can feel the chuck lift if you lever it.' },
  { key: 'spindleK', range: [68000, 60000, 50000], kind: 'the spindle', worst: 'She’s not the stiffest — heavy cuts chatter. Take it easy.' },
];

/** Market items whose price varies run to run, with the catalogue price. */
const PRICED: [string, number][] = [
  ['mic-0-1', 60], ['mic-25-50', 70], ['tele-gauge', 30], ['dti', 70], ['thread-wires', 25], ['dial-ind', 35],
  ['fourjaw', 120], ['carbide-rh', 12], ['tap', 40], ['vslide', 95],
];
const BARGAIN_NAMES: Record<string, string> = {
  'mic-0-1': 'a 0–1 in micrometer', 'mic-25-50': 'a 25–50 mm micrometer', 'tele-gauge': 'a set of telescoping gauges', dti: 'a dial test indicator',
  'dial-ind': 'a dial indicator', fourjaw: 'a four-jaw chuck', vslide: 'a vertical slide', tap: 'an Acme tap',
};

export interface RunVariant {
  cond: Partial<LatheCond>;
  /** the market's prices this run, ¤ */
  prices: Record<string, number>;
  /** the cost of bar this run, × catalogue */
  metal: number;
  worst: string;
  kindest: string;
  /** notes for the start of the run: [from, text] */
  notes: [string, string][];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** t in [-1, 1]: −1 kindest, 0 classic, +1 worst */
const at = (p: Part, t: number) => (t <= 0 ? lerp(p.range[1], p.range[0], -t) : lerp(p.range[1], p.range[2], t));
const r5 = (v: number) => Math.max(5, Math.round(v / 5) * 5);

export function rollVariant(seed: string): RunVariant {
  const rng: RngState = makeRng(`variant:${seed}`);
  const worst = pick(rng, PARTS);
  const kindest = pick(rng, PARTS.filter((p) => p !== worst));
  const cond: Partial<LatheCond> = {};
  for (const p of PARTS) {
    const t = p === worst ? uniform(rng, 0.75, 1) : p === kindest ? uniform(rng, -1, -0.6) : uniform(rng, -0.55, 0.55);
    (cond as Record<string, number>)[p.key] = at(p, t);
  }
  const pr = split(rng, 'prices');
  const prices: Record<string, number> = {};
  for (const [id, base] of PRICED) prices[id] = id === 'carbide-rh' ? Math.round(base * uniform(pr, 0.85, 1.2)) : r5(base * uniform(pr, 0.82, 1.25));
  const bargain = pick(pr, Object.keys(BARGAIN_NAMES));
  const base = PRICED.find(([id]) => id === bargain)![1];
  prices[bargain] = r5(base * uniform(pr, 0.55, 0.7));
  const metal = Math.round(uniform(pr, 0.85, 1.2) * 100) / 100;
  const notes: [string, string][] = [
    ['The previous owner', worst.worst],
    ['Market board', `Someone’s selling ${BARGAIN_NAMES[bargain]} cheap this month — ${prices[bargain]} ¤.`],
  ];
  return { cond, prices, metal, worst: worst.kind, kindest: kindest.kind, notes };
}
