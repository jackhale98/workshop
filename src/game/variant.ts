/**
 * game/variant — what this run's shop is like: how the inherited Southfield is worn (which part worst, which
 * part kindest), and what the market charges. Rolled from the career's seed, so a seed replays the same shop.
 *
 * Every restoration stays worth doing: each worn part is rolled inside a band that keeps it worn enough to
 * matter (R4 still has a tailstock to line up, R5 still lifts more than a hundredth). [BAL]
 */
import { makeRng, pick, split, uniform, type RngState } from '../core/rng';
import type { LatheCond } from '../sim/lathe';
import type { GameState } from './state';
import { CUSTOMERS, GUESTS, REGULARS, type CustomerId, type GuestId, type Priority } from './jobs';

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
  ['endmills', 35], ['collet', 60], ['edgefinder', 25], ['colletblock', 45], ['mill', 420],
];
const BARGAIN_NAMES: Record<string, string> = {
  'mic-0-1': 'a 0–1 in micrometer', 'mic-25-50': 'a 25–50 mm micrometer', 'tele-gauge': 'a set of telescoping gauges', dti: 'a dial test indicator',
  'dial-ind': 'a dial indicator', fourjaw: 'a four-jaw chuck', vslide: 'a vertical slide', tap: 'an Acme tap',
  mill: 'a small vertical mill', collet: 'a collet chuck',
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
  for (const [id, base] of PRICED) prices[id] = id === 'mill' ? Math.round((base * uniform(pr, 0.82, 1.25)) / 10) * 10 : id === 'carbide-rh' ? Math.round(base * uniform(pr, 0.85, 1.2)) : r5(base * uniform(pr, 0.82, 1.25));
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

/* ---------------- customers: what each wants this run, and who turns up partway through ---------------- */

/** How a customer behaves this run. Multipliers are 1 on the classic run. */
export interface ClientProfile {
  priorities: Priority[];
  /** × what the job board would pay */
  pay: number;
  /** × the tolerance band they ask for: under 1 is fussier */
  fussy: number;
  /** how often they're the one calling, relative */
  calls: number;
  /** how much they want each kind of job, relative (by job shape) */
  likes: Record<string, number>;
}
export interface GuestPlan { id: GuestId; arrives: number }

/** What each customer always cares about; a second priority is rolled per run. */
const CORE: Record<CustomerId, Priority> = {
  neighbour: 'cost', bikeshop: 'cost', restorer: 'precision', makerspace: 'speed', boatyard: 'speed', clockmaker: 'precision', modelclub: 'precision',
};
const SHAPES = ['pin', 'axle', 'spacers', 'bushing', 'shaft', 'stud', 'eccentric', 'block', 'keyed', 'flatted', 'clevis', 'squareend', 'hexend', 'bracket', 'squared'];
/** shapes added since: rolled after the rest, so an old seed's customers keep their pay and fussiness */
const LATER_SHAPES = ['octend', 'headed', 'flanged', 'collar', 'grooved', 'sleeve', 'guide', 'spindle', 'roller', 'seat', 'coupling'];

export const classicClient = (id: CustomerId): ClientProfile => ({ priorities: CUSTOMERS[id].priorities, pay: 1, fussy: 1, calls: 1, likes: {} });

export function rollClients(seed: string): { clients: Record<CustomerId, ClientProfile>; guest: GuestPlan } {
  const rng = makeRng(`clients:${seed}`);
  const clients = {} as Record<CustomerId, ClientProfile>;
  for (const id of [...REGULARS, ...GUESTS]) {
    const r = split(rng, id);
    const core = CORE[id];
    const rest = (['speed', 'cost', 'finish', 'precision'] as Priority[]).filter((p) => p !== core);
    const priorities: Priority[] = uniform(r, 0, 1) < 0.75 ? [core, pick(r, rest)] : [core];
    const likes: Record<string, number> = {};
    for (const s of SHAPES) likes[s] = Math.round(uniform(r, 0.3, 1.7) * 10) / 10;
    clients[id] = {
      priorities,
      pay: Math.round(uniform(r, 0.85, 1.2) * 100) / 100,
      fussy: Math.round(uniform(r, 0.75, 1.35) * 100) / 100,
      calls: Math.round(uniform(r, 0.5, 1.5) * 10) / 10,
      likes,
    };
    for (const s of LATER_SHAPES) likes[s] = Math.round(uniform(r, 0.3, 1.7) * 10) / 10;
  }
  return { clients, guest: { id: pick(rng, GUESTS), arrives: Math.round(uniform(rng, 6, 12)) } };
}

/** Plain words for a customer's run, for the customer list. */
export function clientTraits(p: ClientProfile): string[] {
  const t: string[] = [];
  if (p.pay >= 1.1) t.push('pays well'); else if (p.pay <= 0.92) t.push('watches the pennies');
  if (p.fussy <= 0.85) t.push('fussy'); else if (p.fussy >= 1.2) t.push('easy-going');
  if (p.calls >= 1.3) t.push('calls often'); else if (p.calls <= 0.7) t.push('rarely calls');
  return t;
}

/** A guest's first call: [from, text]. */
export const GUEST_INTROS: Record<GuestId, string> = {
  boatyard: 'We fit out and mend boats down at Saltmarsh. Stainless and bronze mostly — salt eats everything else. Pins, bushes, studs, and usually by Friday. Heard you’ve got a lathe going.',
  clockmaker: 'My daughter and I repair clocks, and our old lathe has finally given up. Small brass work, but it has to be right — a bush a hundredth out and the clock stops. Could we send you the odd job?',
  modelclub: 'Ashby Model Engineers here. We build live steam locomotives, and half the club’s lathes are worse than yours. Crank pins, axles, eccentrics — proper fitting work. Interested?',
};

/** A customer as they are in this run: name, and this run's priorities, pay, fussiness, calls and likes. */
export function customerOf(g: Pick<GameState, 'clients'>, id: CustomerId) {
  return { ...CUSTOMERS[id], ...(g.clients?.[id] ?? classicClient(id)) };
}
/** The customers who've called the shop so far in this run (the guest once they've been in touch). */
export function knownCustomers(g: Pick<GameState, 'guest' | 'flags'>): CustomerId[] {
  return [...REGULARS, ...(g.guest && g.flags.guestMet ? [g.guest.id] : [])];
}
