/**
 * game/state — the career game: clock (D23), economy (D6, D24), inventory, jobs, the first-30-minutes
 * story (D18), restoration (D3a) and the tooling ledger (D7). Pure TypeScript, no DOM.
 * Actions mutate a draft; the app layer clones before calling them.
 */
import { INSTRUMENTS, SOUTHFIELD_9, TOOLS } from '../content/equipment';
import { material } from '../content/materials';
import { makeRng, normal, split, type RngState } from '../core/rng';
import { apply, centreHole, initLathe, placeFour, settingFor, tool, toolById, toolX, toolZ, type LatheState, type MachineCommand, type SimEvent } from '../sim/lathe';
import { instrumentBias, measure, type MeasureTarget, type Reading } from '../sim/measure';
import { AXLE_STUD, CLAMP_STUD, evaluateNut, M10_STUD, M12_SCREW, tryNut, type NutFit, type StudFit } from '../sim/fit';
import { maxOD, MAX_OUT_SUPPORTED } from '../sim/lathe';
import { cloneWp, makeRoundStock, solidAt, type Workpiece } from '../sim/workpiece';
import { lathePose, squareSection, translation, type PartGeom } from '../geom/history';
import { buildSolid, contoursAt, ownAxisMap, raysFromSolid } from '../geom/solid';
import { getWasm } from '../geom/wasm';
import { coachIndex, MEASURE_STEP } from './tutorial';
import { CUSTOMERS, inspectLathePart, keyJob, settle, type CustomerId, type Job, type PartReport } from './jobs';
import { generateJob } from './jobgen';
import { customerOf, GUEST_INTROS, rollClients, rollVariant, type ClientProfile, type GuestPlan } from './variant';
import { arriveMill, refreshMills, type MillMachine, type MillSetup } from './mill';
import { jobReach } from './reach';
import {
  carryOnPlate, checkBlank, checkRing, depthNow, drillHole as drillPlateAt, finishGear, gearSize, meshTest, newGearProject, ROUTES, roughCutter,
  startPlate, touchUp, turnLeadscrew, type GearProject,
} from './gear';
import type { MetricTrain } from '../sim/lathe';
import { barAlign, barTail, gaugeBias, newTooling, softTir, TOOLING, type ToolingId, type ToolingState, dividingSigma } from './tooling';
import { mandrelFor, mandrelOf, type Design } from './design';
import { runStory } from './story';
import type { ShopStep } from './accuracy';
import type { Freeing } from './free';
import { bill, canSlate, changeRel, earn, emptyScrapBin, newTally, pay, putOnSlate, type DayTally } from './money';

export const SAVE_VERSION = 14;
export const DAY_MINUTES = 480;
export const MAX_MINUTES = 720; // working late allowed, no penalty in the MVP (ECONOMY §7)
export const PACING = 1.0;
export const RENT = 40;
/** the mill's share of the weekly bill: its floor space and its motor [BAL] */
export const MILL_RENT = 20;
export const POWER_PER_SPINDLE_HOUR = 0.5;
export const BASE_PER_KG = 12; // ¤/kg for index 1.0: a scrapped bar should sting a little [BAL]

export interface StockItem {
  /** round: dia is the diameter; square: dia is the width across flats */
  id: string; materialId: string; shape: 'round' | 'flat' | 'square'; dia: number; length: number; label: string; wp?: Workpiece;
  /** flat bar: its thickness (dia is its width) */
  thick?: number;
}
export interface PartItem {
  id: string; label: string; materialId: string; wp: Workpiece; madeDay: number; tapped: boolean; reserved?: string;
}
export interface Listing { id: string; title: string; price: number; kind: 'lathe' | 'fourjaw'; condition: string; day: number }
export interface Note { id: string; day: number; from: string; text: string; binder?: string; read: boolean }

export interface GameState {
  version: number;
  seed: string;
  day: number;
  minute: number;
  cash: number;
  /** bills and bar the till couldn't cover: comes out of later jobs (game/money) */
  owed: number;
  /** money in and out since opening, and yesterday's summary for the morning */
  today: DayTally;
  lastDay?: DaySummary;
  /** scrapped today: the collector empties it overnight */
  scrapBin?: PartItem[];
  /** free play: everything owned, no bills, no deadlines */
  free?: boolean;
  stock: StockItem[];
  parts: PartItem[];
  tools: string[];
  instruments: string[];
  hasTap: boolean;
  /** a four-jaw independent chuck in the drawer */
  hasFourJaw?: boolean;
  /** a vertical milling slide for the cross-slide (gear cutting) */
  hasVSlide?: boolean;
  /** milling: cutters and gadgets (end mills, collet chuck, edge finder); the mill, as bought and restored; what's set up */
  kit?: string[];
  hasMill?: boolean;
  mill?: MillMachine;
  mills?: { vslide?: MillSetup; mill?: MillSetup };
  /** the finale: making a metric conversion gear */
  gear?: GearProject;
  hasOil: boolean;
  lathe: {
    owned: boolean; seized: boolean; sim: LatheState | null; nutInstalled: boolean; gibAdjusted: boolean;
    spindleSeconds: number; nutFit: NutFit | null;
    /** R0 under way: which cups are oiled, and how far the chuck and the carriage go before they bind (game/free) */
    freeing?: Freeing;
    /** R3: a new tailstock clamp stud holds the tailstock where you lock it — and how well it fits its nut (0–1) */
    tailLocked?: boolean;
    tailLockQ?: number;
    /** R4: times the tailstock's been set over and locked; and whether it's now on the spindle axis (to ~0.02 mm) */
    tailSetovers?: number;
    tailAligned?: boolean;
    /** R2: the three gib screws, eighths of a turn from as found; how loose it was; and what the last tests felt like */
    gibSet?: number[];
    gibFound?: number;
    gibFeel?: { rock?: string; wind?: string };
    /** R5: the headstock bearings — adjusted (and run in to check), and the last lift-test reading */
    bearingsAdjusted?: boolean;
    bearingRunIn?: boolean;
    bearingLift?: number | null;
  };
  jobs: Job[];
  rel: Record<CustomerId, number>;
  /** shop-made tooling (game/tooling.ts): stops, mandrels… each with what it was made to and how well */
  tooling: Record<ToolingId, ToolingState>;
  /** tools and fittings of the player's own (game/design), and the HSS blanks in the drawer to grind them from */
  designs: Design[];
  blanks: number;
  flags: Record<string, number | boolean | string>;
  binderSeen: string[];
  notes: Note[];
  listings: Listing[];
  /** `on`: the part it was taken on (absent: a bar in the chuck) */
  readings: (Reading & { on?: string })[];
  log: { day: number; minute: number; text: string }[];
  capability: { bestTol: number; delivered: number; latheParts: number };
  /** how the shop got to where it is: everything made, set and bought, with what it could hold after (game/accuracy) */
  steps: ShopStep[];
  /** this run's market (game/variant): item prices and the cost of bar; absent on older saves → catalogue */
  prices?: Record<string, number>;
  metal?: number;
  /** this run's lathe: the worst part and the kindest, as rolled */
  variant?: { worst: string; kindest: string };
  /** this run's customers (game/variant): priorities, pay, fussiness, how often they call; and the guest who turns up */
  clients?: Record<CustomerId, ClientProfile>;
  guest?: GuestPlan;
  rng: RngState;
  stats: { scrap: number; jobsDone: number; earned: number };
}

/** The day just closed, for the card shown the next morning. */
export interface DaySummary {
  day: number; tally: DayTally; cash: number; owed: number;
  /** it got to closing time in the middle of something */
  late: boolean;
  /** offers new this morning, offers that lapsed (titles), and job ids still on the bench */
  offers: string[]; lapsed: string[]; bench: string[];
}

/**
 * A new career. `varied`: roll this run's lathe and market from the seed (game/variant) — the default for a new
 * career with no seed given; a fixed seed alone gives the classic Southfield (tests, tutorials).
 */
export function newGame(seed?: string, opts: { varied?: boolean } = {}): GameState {
  const varied = opts.varied ?? seed === undefined;
  seed ??= `ws-${Date.now().toString(36)}`;
  const v = varied ? rollVariant(seed) : null;
  const g: GameState = {
    version: SAVE_VERSION, seed, day: 1, minute: 0, cash: 250, owed: 0, today: newTally(),
    stock: [
      { id: 'stk-steel-scrap', materialId: 'steel-1018', shape: 'round', dia: 25.4, length: 110, label: 'Mild steel offcut Ø25.4 × 110 mm' },
      { id: 'stk-steel-2', materialId: 'steel-1018', shape: 'round', dia: 25.4, length: 150, label: 'Mild steel bar Ø25.4 × 150 mm' },
      { id: 'stk-bronze-slug', materialId: 'bronze-932', shape: 'round', dia: 25.4, length: 60, label: 'Bronze slug Ø25.4 × 60 mm (offcut)' },
      { ...STUD_BAR },
    ],
    parts: [],
    tools: ['hss-rh', 'parting', 'hss-boring', 'hss-thread60'],
    instruments: ['rule', 'calipers'],
    hasTap: false, hasOil: true,
    lathe: { owned: true, seized: true, sim: initLathe(seed, v?.cond), nutInstalled: false, gibAdjusted: false, spindleSeconds: 0, nutFit: null },
    jobs: [], rel: { neighbour: 10, bikeshop: 0, restorer: 0, makerspace: 0, boatyard: 0, clockmaker: 0, modelclub: 0 },
    tooling: newTooling(), designs: [], blanks: 2,
    flags: { tutStep: 0 }, binderSeen: [], notes: [], listings: [], readings: [], log: [], steps: [],
    capability: { bestTol: 0.2, delivered: 0, latheParts: 0 },
    rng: makeRng(seed),
    stats: { scrap: 0, jobsDone: 0, earned: 0 },
    ...(v ? { prices: v.prices, metal: v.metal, variant: { worst: v.worst, kindest: v.kindest } } : {}),
    ...(varied ? rollClients(seed) : {}),
  };
  note(g, 'The previous owner', 'Welcome note in the binder. Read it when you have a minute.', 'welcome');
  for (const [from, text] of v?.notes ?? []) note(g, from, text);
  note(g, 'Binder p.30', 'The Southfield hasn’t run since I left. Old lathes seize from dried oil and rust, not from anything broken. Clean the ways and screws, oil everything, and work it free a little at a time.', 'seized');
  g.jobs.push(keyJob('hingepin', 1));
  log(g, 'Took over the workshop. The old Southfield lathe in the corner is seized, and Mrs. Okafor is at the door with a rusted hinge pin.');
  return g;
}

/**
 * Saves from the bench-bracket opening (save v1/v2) predate the inherited lathe. Bring them into the
 * current opening: the seized Southfield is in the shop, bracket work is gone, the hinge pin is offered.
 */
export function upgradeToLatheOpening(g: any): GameState {
  g.jobs = (g.jobs ?? []).filter((j: any) => j.kind !== 'bracket');
  g.listings = (g.listings ?? []).filter((l: any) => l.kind !== 'lathe');
  if (!g.lathe?.owned || !g.lathe?.sim) {
    g.lathe = { owned: true, seized: true, sim: initLathe(g.seed ?? 'upgrade'), nutInstalled: false, gibAdjusted: false, spindleSeconds: 0, nutFit: null };
    log(g, 'The old Southfield lathe was in the corner all along — seized, but yours.');
  }
  if (!g.jobs.some((j: any) => j.key === 'hingepin')) g.jobs.unshift(keyJob('hingepin', g.day ?? 1));
  if (!g.stock.some((s: any) => s.materialId === 'steel-1018' && s.shape === 'round')) {
    g.stock.push({ id: 'stk-steel-2', materialId: 'steel-1018', shape: 'round', dia: 25.4, length: 150, label: 'Mild steel bar Ø25.4 × 150 mm' });
  }
  g.stock = g.stock.filter((s: any) => s.shape !== 'flat');
  delete g.brackets; delete g.jigs; delete g.sample;
  return g as GameState;
}

/* ---------------- helpers ---------------- */

export function log(g: GameState, text: string) {
  g.log.unshift({ day: g.day, minute: g.minute, text });
  if (g.log.length > 60) g.log.length = 60;
}
export function note(g: GameState, from: string, text: string, binder?: string) {
  g.notes.unshift({ id: `n${g.notes.length + 1}-${g.day}-${g.minute}`, day: g.day, from, text, binder, read: false });
}
export const rngFor = (g: GameState, label: string) => {
  const r = split(g.rng, `${label}:${g.day}:${g.minute}:${g.log.length}`);
  g.rng = { s: (g.rng.s + 0x9e3779b9) >>> 0 };
  return r;
};
export const clock = (g: GameState) => {
  const h = 8 + Math.floor(g.minute / 60), m = Math.floor(g.minute % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

/** Shop time passes. At 20:00 the shop shuts; a job that isn't finished carries on the next morning. */
export function spend(g: GameState, minutes: number) {
  let left = minutes;
  while (g.minute + left >= MAX_MINUTES) {
    left -= MAX_MINUTES - g.minute;
    g.minute = MAX_MINUTES;
    log(g, left > 1 ? 'Too late to keep going: locked up for the night, the rest of it in the morning.' : 'Too late to keep going: locked up for the night.');
    endDay(g, true);
  }
  g.minute += left;
}

/** Days before someone with a job the story needs asks again. */
export const ASK_AGAIN = 4;
/** A key job back on the board, its time counted from today. */
export function reofferJob(g: GameState, id: string) {
  const j = g.jobs.find((x) => x.id === id); if (!j?.key || j.status !== 'declined') return;
  const days = Math.max(1, j.deadlineDay - j.offeredDay);
  j.status = 'offered'; j.offeredDay = g.day; j.deadlineDay = g.day + days;
  delete j.declinedDay; delete j.dropped; delete j.result;
}

export function endDay(g: GameState, late = false) {
  const closed = g.day;
  const sim0 = g.lathe.sim;
  if (sim0?.spindleOn) g.lathe.sim = apply(sim0, { kind: 'spindle', rpm: sim0.rpm, on: false }).state;
  if (g.lathe.sim) { g.lathe.sim.thread.halfNut = 'open'; }
  emptyScrapBin(g);
  // power for spindle time
  bill(g, 'Power', Math.round((g.lathe.spindleSeconds / 3600) * POWER_PER_SPINDLE_HOUR * 100) / 100);
  g.lathe.spindleSeconds = 0;
  g.day += 1;
  g.minute = 0;
  if (g.day % 5 === 1 && g.day > 1) bill(g, 'Weekly rent', RENT + (g.hasMill ? MILL_RENT : 0), { rent: true });
  // the part cools overnight
  if (g.lathe.sim?.wp) g.lathe.sim = apply(g.lathe.sim, { kind: 'wait', seconds: 12 * 3600 }).state;
  // expire stale offers; people with a job that matters ask again
  const lapsed: string[] = [];
  for (const j of g.jobs) {
    if (j.status === 'offered' && !j.key && g.day > (j.expiresDay ?? j.offeredDay + 3)) { j.status = 'declined'; lapsed.push(j.title); }
    if (j.status === 'declined' && j.key && g.day >= (j.declinedDay ?? j.offeredDay) + ASK_AGAIN) {
      reofferJob(g, j.id);
      log(g, `${CUSTOMERS[j.customer].who} asked again about ${j.title}.`);
    }
  }
  // a bad name fades with time
  for (const c of Object.keys(g.rel) as CustomerId[]) if (g.rel[c] < 0) g.rel[c] = Math.min(0, g.rel[c] + 1);
  // this run's guest customer gets in touch
  if (g.guest && !g.flags.guestMet && g.day >= g.guest.arrives && g.lathe.owned && !g.lathe.seized) {
    g.flags.guestMet = true;
    g.rel[g.guest.id] ??= 0;
    note(g, CUSTOMERS[g.guest.id].name, GUEST_INTROS[g.guest.id]);
    log(g, `${CUSTOMERS[g.guest.id].name} got in touch: a new customer.`);
  }
  // new work once the lathe runs (ECONOMY §5.3): jobs made from features, pitched against what the shop can hold
  if (g.lathe.owned && !g.lathe.seized) fillBoard(g);
  storyCheck(g);
  g.lastDay = {
    day: closed, tally: g.today, cash: g.cash, owed: g.owed, late, lapsed,
    offers: g.jobs.filter((j) => j.status === 'offered' && j.offeredDay === g.day).map((j) => j.id),
    bench: g.jobs.filter((j) => j.status === 'active').map((j) => j.id),
  };
  g.today = newTally();
  log(g, `Day ${g.day}. Shop opens at 08:00.`);
}

export function priceOfStock(materialId: string, dia: number, length: number, shape: 'round' | 'flat' | 'square' = 'round', thick = 5, least = 1) {
  const m = material(materialId);
  const vol = shape === 'round' ? Math.PI * (dia / 2) ** 2 * length : shape === 'square' ? dia * dia * length : dia * thick * length;
  const kg = vol * 1e-9 * m.density;
  return Math.max(least, Math.round(kg * m.priceIndexPerKg * BASE_PER_KG * PACING * 10) / 10);
}

export const STOCK_CATALOG = [
  { materialId: 'steel-1018', dia: 25.4, length: 150 },
  { materialId: 'steel-1018', dia: 12.7, length: 150 },
  { materialId: 'steel-1018', dia: 15.875, length: 250 },
  { materialId: 'steel-12l14', dia: 25.4, length: 150 },
  { materialId: 'al-6061', dia: 25.4, length: 150 },
  { materialId: 'al-6061', dia: 12.7, length: 150 },
  { materialId: 'brass-360', dia: 25.4, length: 100 },
  { materialId: 'bronze-932', dia: 25.4, length: 60 },
  { materialId: 'ss-304', dia: 25.4, length: 100 },
  // sawn blocks of square bar, for the four-jaw or the mill
  { materialId: 'steel-1018', dia: 25.4, length: 45, shape: 'square' as const },
  // flat bar, 1 in × ¼ in, sawn to length: brackets and plates on the mill
  { materialId: 'steel-1018', dia: 25.4, length: 80, shape: 'flat' as const, thick: 6.35 },
  { materialId: 'steel-1018', dia: 25.4, length: 120, shape: 'flat' as const, thick: 6.35 },
  { materialId: 'al-6061', dia: 25.4, length: 80, shape: 'flat' as const, thick: 6.35 },
  // for the conversion gear: blanks, and a disc for the dividing plate
  { materialId: 'steel-1018', dia: 170, length: 25 },
  { materialId: 'steel-1018', dia: 70, length: 40 },
  { materialId: 'al-6061', dia: 150, length: 6 },
];

export const SHOP_ITEMS = [
  { id: 'mic-0-1', label: INSTRUMENTS['mic-0-1'].name, price: 60, kind: 'instrument' as const },
  { id: 'mic-25-50', label: INSTRUMENTS['mic-25-50'].name, price: 70, kind: 'instrument' as const },
  { id: 'tele-gauge', label: INSTRUMENTS['tele-gauge'].name, price: 30, kind: 'instrument' as const },
  { id: 'dti', label: INSTRUMENTS['dti'].name, price: 70, kind: 'instrument' as const },
  { id: 'thread-wires', label: INSTRUMENTS['thread-wires'].name, price: 25, kind: 'instrument' as const },
  { id: 'dial-ind', label: INSTRUMENTS['dial-ind'].name, price: 35, kind: 'instrument' as const },
  { id: 'fourjaw', label: 'Four-jaw independent chuck, 6 in (used, fits the Southfield)', price: 120, kind: 'fourjaw' as const },
  { id: 'carbide-rh', label: TOOLS['carbide-rh'].name, price: 12, kind: 'tool' as const },
  { id: 'hss-blank', label: 'HSS tool blank, ¼ in square: grind it into whatever you’ve designed', price: 6, kind: 'blank' as const },
  { id: 'tap', label: '1/2-10 Acme LH tap (for the cross-slide nut)', price: 40, kind: 'tap' as const },
  { id: 'vslide', label: 'Vertical milling slide, with a ⅝ in arbor (bolts to the cross-slide)', price: 95, kind: 'vslide' as const },
  { id: 'endmills', label: 'HSS end mills, 3–12 mm (a set of seven)', price: 35, kind: 'kit' as const },
  { id: 'collet', label: 'ER25 collet chuck for the Southfield (end mills run true)', price: 60, kind: 'kit' as const },
  { id: 'edgefinder', label: 'Edge finder (finds a side to 0.005 mm)', price: 25, kind: 'kit' as const },
  { id: 'colletblock', label: 'Collet blocks, square and hex: turn a round part in the vise by exact quarters or sixths', price: 45, kind: 'kit' as const },
  { id: 'mill', label: 'Linley No. 2 vertical mill — used, out of a school workshop (vise and collets with it)', price: 420, kind: 'mill' as const },
];

/* ---------------- the job board ---------------- */

/** Generated offers kept on the board, and at least one of them always in reach. */
export const BOARD_OFFERS = 3;
export function fillBoard(g: GameState) {
  const r = rngFor(g, 'gen');
  const open = () => g.jobs.filter((j) => j.status === 'offered' && !j.key);
  for (let i = open().length; i < BOARD_OFFERS; i++) g.jobs.push(generateJob(g, r, g.day));
  if (!open().some((j) => jobReach(g, j).status === 'ok')) {
    // the oldest offer that's out of reach makes way for something the shop can do today
    const out = open().filter((j) => jobReach(g, j).status !== 'ok').sort((a, b) => a.offeredDay - b.offeredDay)[0];
    if (out && open().length >= BOARD_OFFERS) out.status = 'declined';
    g.jobs.push(generateJob(g, r, g.day, 'easy'));
  }
}

/* ---------------- story (D18) ---------------- */

export function storyCheck(g: GameState) {
  runStory(g, { note, keyJob });
}

/* ---------------- jobs ---------------- */

export function acceptJob(g: GameState, id: string) {
  const j = g.jobs.find((x) => x.id === id); if (!j || j.status !== 'offered') return;
  j.status = 'active';
  // a key job waits as long as it takes: its days are counted from when it's taken on
  if (j.key) j.deadlineDay = g.day + (j.deadlineDay - j.offeredDay);
  spend(g, 5);
  if (j.key === 'spacers' && !g.flags.batchNote) {
    g.flags.batchNote = true;
    note(g, 'Margin note, binder p.12', 'Four the same? Don’t measure four times — make stops. A carriage stop for where you part off, a bar stop for how far the bar comes out. Then every spacer is: pull to the stop, turn, drill, part at the stop. Write down every use.', 'jigs');
  }
  log(g, `Accepted: ${j.title} (${CUSTOMERS[j.customer].name}).`);
  storyCheck(g);
}
/** Changed your mind before anyone noticed: the offer's back on the board as it was. */
export function undecline(g: GameState, id: string) {
  const j = g.jobs.find((x) => x.id === id);
  if (j?.status === 'declined' && !j.dropped && j.declinedDay === g.day) { j.status = 'offered'; delete j.declinedDay; }
}
export function declineJob(g: GameState, id: string) {
  const j = g.jobs.find((x) => x.id === id); if (!j || j.key === 'hingepin') return;
  j.status = 'declined';
  j.declinedDay = g.day;
}

export function deliverJob(g: GameState, id: string, itemIds: string[]): string | null {
  const j = g.jobs.find((x) => x.id === id);
  if (!j || j.status !== 'active') return 'That job isn’t active.';
  if (itemIds.length < j.qty) return `They need ${j.qty}.`;
  const ps = itemIds.map((i) => g.parts.find((p) => p.id === i)!).filter(Boolean);
  const reports: PartReport[] = ps.map((p) => inspectLathePart(p.wp, j));
  if (ps.length < j.qty) return 'One of those isn’t in the tray any more.';
  const res = settle(g.free ? { ...j, deadlineDay: g.day } : j, reports, g.day, customerOf(g, j.customer).priorities);
  j.result = res;
  if (res.payPct === 0) {
    log(g, `${CUSTOMERS[j.customer].who} rejected the delivery: ${j.title}.`);
    changeRel(g, j.customer, res.relDelta);
    spend(g, 15);
    return null; // parts come back for rework
  }
  j.status = 'delivered';
  log(g, `Delivered ${j.title}: ${res.outcome}. Paid ${res.paid} ¤.`);
  earn(g, res.paid);
  g.today.delivered.push(j.title);
  g.stats.earned += res.paid;
  g.stats.jobsDone += 1;
  changeRel(g, j.customer, res.relDelta);
  {
    g.parts = g.parts.filter((p) => !itemIds.includes(p.id));
    g.capability.latheParts += itemIds.length;
    if (res.reports.every((r) => r.ok)) {
      const tightest = Math.min(...j.features.map((f) => (f.kind === 'length' || f.kind === 'thread' ? Infinity : f.kind === 'tir' ? f.max : f.kind === 'xhole' || f.kind === 'holes' ? f.pos : Math.max(f.plus, f.minus))));
      g.capability.bestTol = Math.min(g.capability.bestTol, tightest);
    }
  }
  g.capability.delivered += 1;
  storyCheck(g);
  spend(g, 15);
  return null;
}

/* ---------------- shop / market ---------------- */

/** What a market item costs in this run. */
export const itemPrice = (g: GameState, id: string) => g.free ? 0 : g.prices?.[id] ?? SHOP_ITEMS.find((s) => s.id === id)?.price ?? 0;
/** What a bar from the catalogue costs in this run. */
export function stockPrice(g: GameState, idx: number) {
  const c = STOCK_CATALOG[idx] as (typeof STOCK_CATALOG)[number] & { shape?: 'square' | 'flat' };
  const p = priceOfStock(c.materialId, c.dia, c.length, c.shape ?? 'round', (c as { thick?: number }).thick);
  return g.free ? 0 : Math.max(1, Math.round(p * (g.metal ?? 1) * 10) / 10);
}

export function buyStock(g: GameState, idx: number): string | null {
  const c = STOCK_CATALOG[idx] as (typeof STOCK_CATALOG)[number] & { shape?: 'square' | 'flat'; thick?: number };
  const shape: StockItem['shape'] = c.shape ?? 'round';
  const price = stockPrice(g, idx);
  const slate = g.cash < price;
  if (slate && !canSlate(g, idx)) return 'Not enough cash.';
  if (slate) putOnSlate(g, price); else pay(g, price);
  const m = material(c.materialId);
  const item = { id: `stk-${g.day}-${g.minute}-${g.stock.length}-${idx}`, materialId: c.materialId, shape, dia: c.dia, length: c.length, ...(c.thick ? { thick: c.thick } : {}) };
  g.stock.push({ ...item, label: stockLabel(item) });
  log(g, slate ? `${m.name} bar on the slate: ${price} ¤.` : `Bought ${m.name} bar for ${price} ¤.`);
  return null;
}
/** A bar as the rack's label has it, from its size now. */
export function stockLabel(s: Pick<StockItem, 'materialId' | 'shape' | 'dia' | 'length' | 'thick'>): string {
  const n = (v: number) => v.toFixed(2).replace(/\.?0+$/, '');
  const size = s.shape === 'square' ? `□${n(s.dia)}` : s.shape === 'flat' ? `flat ${n(s.dia)} × ${n(s.thick ?? 5)}` : `Ø${n(s.dia)}`;
  return `${material(s.materialId).name} ${size} × ${n(Math.round(s.length))} mm${s.shape === 'square' ? ' (sawn block)' : s.shape === 'flat' ? ' (sawn)' : ''}`;
}

export function buyItem(g: GameState, id: string): string | null {
  const it = SHOP_ITEMS.find((s) => s.id === id); if (!it) return 'Unknown item';
  const price = itemPrice(g, id);
  if (g.cash < price) return 'Not enough cash.';
  if (it.kind === 'instrument') { if (g.instruments.includes(id)) return 'Already owned.'; g.instruments.push(id); }
  if (it.kind === 'tool') { if (g.tools.includes(id)) return 'Already owned.'; g.tools.push(id); if (g.lathe.sim) g.lathe.sim.wear[id] = 0; }
  if (it.kind === 'blank') g.blanks = (g.blanks ?? 0) + 1;
  if (it.kind === 'tap') { if (g.hasTap) return 'Already owned.'; g.hasTap = true; }
  if (it.kind === 'vslide') { if (g.hasVSlide) return 'Already owned.'; g.hasVSlide = true; }
  if (it.kind === 'kit') { if (g.kit?.includes(id)) return 'Already owned.'; g.kit = [...(g.kit ?? []), id]; }
  if (it.kind === 'mill') { if (g.hasMill) return 'Already owned.'; arriveMill(g); }
  if (it.kind === 'fourjaw') {
    if (g.hasFourJaw) return 'Already owned.';
    g.hasFourJaw = true;
    storyCheck(g);
    note(g, 'Margin note, binder p.40', 'A four-jaw: every jaw on its own screw. Centre work to a tenth of a thou — or put it off-centre on purpose. Indicator on the work, turn the chuck by hand, find the high jaw, tighten it half the difference. Same for the other pair. Again until the needle stops moving.', 'four-jaw');
  }
  pay(g, price);
  log(g, `Bought ${it.label} for ${price} ¤.`);
  return null;
}

export function buyListing(g: GameState, id: string): string | null {
  const l = g.listings.find((x) => x.id === id); if (!l) return null;
  if (g.cash < l.price) return `You need ${l.price} ¤.`;
  pay(g, l.price);
  g.listings = g.listings.filter((x) => x.id !== id);
  if (l.kind === 'lathe') {
    g.lathe.owned = true; g.lathe.seized = true;
    g.lathe.sim = initLathe(g.seed);
    spend(g, 120);
    log(g, 'Collected the Southfield with a borrowed trailer. It’s in the corner, seized solid.');
    note(g, 'Binder p.30', 'Old lathes seize from dried oil and rust, not from anything broken. Clean the ways and screws, oil everything, and work it free a little at a time.', 'seized');
  }
  return null;
}

/* ---------------- lathe ---------------- */

export function freeLathe(g: GameState) {
  if (!g.lathe.owned || !g.lathe.seized) return;
  g.lathe.seized = false;
  delete g.lathe.freeing;
  g.flags.lathefreed = true;
  spend(g, 90);
  log(g, 'Cleaned and oiled the ways, screws and oil cups; worked the carriage free. It runs!');
  note(g, 'Binder p.31', 'Chuck a bit of steel, touch the tool to it with the spindle running, zero the dial and wind in. The dial reads radius: one division takes two thousandths off the diameter. Measure before the last pass.', 'dials');
}

export { adjustGib } from './gib';

/* ---------------- R5: the spindle bearings ---------------- */

/** Lift test: indicator on the chuck, a bar under it, lift. Reads the bearing clearance (if you own an indicator). */
export function liftTest(g: GameState): string {
  const sim = g.lathe.sim; if (!sim) return 'No lathe.';
  if (g.lathe.seized) return 'Free the lathe first.';
  const inst = g.instruments.includes('dial-ind') ? 'dial-ind' : g.instruments.includes('dti') ? 'dti' : null;
  if (!inst) return 'You need a dial indicator on a magnetic base for this (Market).';
  if (sim.spindleOn) return 'Stop the spindle first.';
  const n = (g.flags.liftTests as number | undefined ?? 0) + 1; g.flags.liftTests = n;
  const c = sim.cond.bearing ?? 0.012;
  const read = Math.max(0, c + normal(split(g.rng, `lift:${n}`), 0, 0.002));
  const shown = inst === 'dti' ? Math.round(read / 0.0127) * 0.0127 : Math.round(read / 0.01) * 0.01;
  g.lathe.bearingLift = shown;
  spend(g, 5);
  return `The chuck lifts ${shown.toFixed(inst === 'dti' ? 3 : 2)} mm on the indicator.`;
}

/** Take up the bearing caps by `tightenMm` of clearance (negative = ease them off). Shims and cap nuts never land exactly. */
export function adjustBearings(g: GameState, tightenMm: number): string | null {
  const sim = g.lathe.sim; if (!sim) return 'No lathe.';
  if (g.lathe.seized) return 'Free the lathe first.';
  if (sim.spindleOn) return 'Stop the spindle first.';
  const n = (g.flags.bearingAdj as number | undefined ?? 0) + 1; g.flags.bearingAdj = n;
  const r = split(g.rng, `bearing:${n}`);
  sim.cond.bearing = Math.max(0.001, (sim.cond.bearing ?? 0.012) - tightenMm * (1 + normal(r, 0, 0.1)) + normal(split(r, 'seat'), 0, 0.001));
  g.lathe.bearingRunIn = false;
  g.lathe.bearingLift = null;
  spend(g, 15);
  log(g, `${tightenMm >= 0 ? 'Took up' : 'Eased off'} the headstock bearing caps by about ${Math.abs(tightenMm).toFixed(3)} mm.`);
  return null;
}

/** How the headstock feels after twenty minutes at 760 rpm. Bearings that are too tight run hot. [BAL] */
export function bearingRunIn(g: GameState): { ok: boolean; text: string } {
  const sim = g.lathe.sim!;
  const c = sim.cond.bearing ?? 0.012;
  const pf = Math.max(0.4, 1 + (0.012 - c) / 0.004);
  const temp = 20 + 15 * pf;
  spend(g, 20);
  let text: string, ok = false;
  if (temp > 55) text = `Too hot to keep a hand on (about ${temp.toFixed(0)} °C) — the caps are too tight. Ease them off before it seizes.`;
  else if (c > 0.025) text = 'It runs cool, but there’s a rumble and the chuck still rocks when you lever it. More to take up.';
  else { ok = true; text = `Warm to the touch (about ${temp.toFixed(0)} °C) and quiet. That’ll do.`; }
  g.lathe.bearingRunIn = ok;
  if (ok && !g.lathe.bearingsAdjusted) {
    g.lathe.bearingsAdjusted = true;
    log(g, 'Headstock bearings taken up and run in: the spindle doesn’t lift any more. Less chatter, better finish. (Restoration R5)');
  }
  return { ok, text };
}

/** What the witness lines on the tailstock base show: only a big set-over is visible this way. */
export function tailWitness(off: number): string {
  if (Math.abs(off) < 0.25) return 'The witness lines on the base look level.';
  return `The witness lines are about ${Math.abs(off).toFixed(1)} mm apart (set ${off > 0 ? 'towards you' : 'away from you'}).`;
}

/**
 * R4: loosen the tailstock, turn the set-over screws `movedMm` (+ = towards the operator), lock it again.
 * The screws don't move it quite as much as they say, and locking nudges it a little. [BAL]
 */
export function setOverTailstock(g: GameState, movedMm: number): string | null {
  const sim = g.lathe.sim; if (!sim) return 'No lathe.';
  if (g.lathe.seized) return 'Free the lathe first.';
  if (!g.lathe.tailLocked) return 'Fit the clamp stud first (R3): without it the tailstock won’t hold any setting.';
  if (sim.tail.centre?.seated) return 'Back the centre off before you loosen the tailstock.';
  const n = (g.lathe.tailSetovers ?? 0) + 1;
  const r = split(g.rng, `setover:${n}`);
  sim.cond.tailOff += movedMm * (1 + normal(r, 0, 0.05)) + normal(split(r, 'lock'), 0, 0.004);
  g.lathe.tailSetovers = n;
  spend(g, 8);
  log(g, `Set the tailstock over ${Math.abs(movedMm).toFixed(2)} mm ${movedMm >= 0 ? 'towards you' : 'away from you'} and locked it.`);
  if (!g.lathe.tailAligned && Math.abs(sim.cond.tailOff) < 0.02) {
    g.lathe.tailAligned = true;
    log(g, 'The tailstock is on the spindle’s axis: long work between the chuck and the centre comes out parallel. (Restoration R4)');
  }
  return null;
}

/** Put a tool's numbers into the machine where the machine needs them. */
export function applyTooling(g: GameState, id: ToolingId) {
  const t = g.tooling[id], sim = g.lathe.sim;
  if (!t?.made) return;
  if (id === 'carriage-stop' && sim) { sim.carriageStop = true; sim.cond.stopRepeat = t.q.repeat ?? 0.01; }
  if (id === 'bore-gauge' && !g.instruments.includes('bore-gauge')) g.instruments.push('bore-gauge');
  if (id === 'test-bar' && sim) {
    sim.cond.misalign = Math.sign(sim.cond.misalign || 1) * Math.min(Math.abs(sim.cond.misalign), barAlign(t.q.k));
    if (g.lathe.tailAligned) sim.cond.tailOff = Math.sign(sim.cond.tailOff || 1) * Math.min(Math.abs(sim.cond.tailOff), barTail(t.q.k));
  }
  // machines making each other better
  if (id === 'soft-jaws' && sim) sim.cond.chuckTir = Math.min(sim.cond.chuckTir, softTir(t.q.k));
  if (id === 'edge-finder' && !g.kit?.includes('edgefinder')) g.kit = [...(g.kit ?? []), 'edgefinder'];
  if (id === 'table-nut' && g.mill) {
    const b = 0.012 + 0.05 * (t.q.k ?? 0.7);
    g.mill.cond.bx = b; g.mill.cond.by = b * 0.8; g.mill.nutsDone = true;
  }
  if (id === 'lathe-gib' && sim) { sim.cond.gib = 0.82 + 0.13 * (1 - (t.q.k ?? 0.7)); g.lathe.gibAdjusted = true; }
  if ((id === 'dh-spindle' || id === 'dh-body') && dividingSigma(g.tooling) != null && !g.kit?.includes('dividinghead')) {
    g.kit = [...(g.kit ?? []), 'dividinghead'];
    note(g, 'Margin note, binder p.52', 'The dividing head is together: the spindle you turned, the body you milled, and the plate from the gear project. On the mill, a part in it turns by any division you like — eights, twelfths — as true as you made it.');
  }
  refreshMills(g);
}

/** The bar a quick one would come out of: the shortest that will do, leaving the ½ in bar for the clamp stud (R3) if it can. */
export function quickBar(g: GameState, id: ToolingId): StockItem | undefined {
  const { quick, materialId } = TOOLING[id]; if (!quick) return undefined;
  const forStud = (s: StockItem) => Number(!g.lathe.tailLocked && Math.abs(s.dia - STUD_BAR.dia) < 0.01);
  return g.stock.filter((s) => s.materialId === materialId && s.shape === 'round' && !s.wp && s.length >= quick.stockLen && s.dia >= quick.minDia - 0.01 && s.dia < 30)
    .sort((a, b) => forStud(a) - forStud(b) || a.length - b.length)[0];
}

/** Knock one up quickly from an offcut: an ordinary one. */
export function makeToolingQuick(g: GameState, id: ToolingId): string | null {
  const def = TOOLING[id], t = g.tooling[id];
  const quick = def.quick;
  if (!quick) return 'This one has to be made to the drawing.';
  if (!g.lathe.sim || g.lathe.seized) return 'Free the lathe first.';
  if (t.made) return 'Already made.';
  if (g.lathe.sim.wp) return 'Unchuck the work first — you need the lathe to make it.';
  const steel = quickBar(g, id);
  if (!steel) return `Needs a ${quick.stockLen} mm piece of mild steel bar, Ø${quick.minDia} or bigger.`;
  steel.length -= quick.stockLen - 15;
  steel.label = stockLabel(steel);
  if (steel.length < 20) g.stock = g.stock.filter((s) => s !== steel);
  Object.assign(t, { made: true, how: 'quick', q: { ...quick.q } });
  spend(g, quick.minutes);
  applyTooling(g, id);
  log(g, `Made a ${def.name.toLowerCase()} from an offcut: ${def.effect(t.q)}. (Tooling ledger)`);
  return null;
}

/** What a part from the tray would make as this tool (without using it). */
export function judgeTooling(g: GameState, id: ToolingId, partId: string) {
  const p = g.parts.find((x) => x.id === partId);
  return p ? TOOLING[id].judge(p.wp) : null;
}

/** Put a part you made to the drawing into service: its measurements set the tool's numbers. */
export function fitTooling(g: GameState, id: ToolingId, partId: string): string | null {
  const p = g.parts.find((x) => x.id === partId); if (!p) return 'No such part.';
  const def = TOOLING[id], t = g.tooling[id];
  if (p.materialId !== def.materialId) return `It wants to be ${def.materialId === 'steel-1018' ? 'mild steel' : def.materialId}.`;
  if (id === 'table-nut' && !g.hasMill) return 'There’s no mill to fit it to yet.';
  if (id === 'bore-gauge' && !g.instruments.includes('dti')) return 'It carries a dial test indicator, and you haven’t one yet (Market).';
  if (id === 'test-bar' && !g.lathe.tailAligned) return 'Set the tailstock over first (R4): then the bar can show you the last few hundredths.';
  const r = def.judge(p.wp);
  if (!r.ok) return `Won’t do: ${r.notes.join(' ')}`;
  const before = t.made ? def.effect(t.q) : null;
  Object.assign(t, { made: true, how: 'drawing', q: r.q });
  g.parts = g.parts.filter((x) => x !== p);
  spend(g, 15);
  applyTooling(g, id);
  log(g, `Put the ${def.name.toLowerCase()} you made into service: ${def.effect(t.q)}${before ? ` (was: ${before})` : ''}. (Tooling ledger)`);
  return null;
}

/** A use of the carriage stop in manual work (the carriage came up against it). */
export function noteStopUse(g: GameState) {
  const t = g.tooling['carriage-stop'];
  t.uses += 1;
  t.minutesSaved += 1.5; // no measuring the shoulder / parting position [BAL]
}

/** The old names, kept for scripts and tests. */
export const makeCarriageStop = (g: GameState) => makeToolingQuick(g, 'carriage-stop');
export const makeBarStop = (g: GameState) => makeToolingQuick(g, 'bar-stop');

export function setBarStop(g: GameState): string | null {
  const wp = g.lathe.sim?.wp;
  const bs = g.tooling['bar-stop'];
  if (!bs.made) return 'Make the bar stop first.';
  if (!wp || wp.origin) return 'Chuck the bar first.';
  bs.setting = wp.zEnd;
  spend(g, 3);
  log(g, `Set the bar stop for ${wp.zEnd.toFixed(1)} mm out of the jaws.`);
  return null;
}

/** Loosen the chuck and pull the bar out: against the bar stop (repeatable) or by eye. */
export function pullBar(g: GameState, mode: 'stop' | number): string | null {
  const sim = g.lathe.sim; const wp = sim?.wp;
  if (!sim || !wp) return 'Nothing in the chuck.';
  let distance: number, sigma: number;
  const bs = g.tooling['bar-stop'];
  if (mode === 'stop') {
    if (!bs.made || bs.setting == null) return 'Set the bar stop first.';
    distance = bs.setting - wp.zEnd;
    if (distance <= 0.5) return 'The bar is already out to the stop.';
    sigma = bs.q.repeat ?? 0.01; // against the stop: as repeatable as its contact face [BAL]
  } else { distance = mode; sigma = 0.5; } // by eye against a rule [BAL]
  // the bar comes out towards the tool: it has to be wound clear first
  const tz = toolZ(sim), tx = toolX(sim);
  if (tz < wp.zEnd + distance + 1 && tx < maxOD(wp) / 2 + 1 && tool(sim).kind !== 'boring') return 'Wind the tool out clear of the bar first — the bar comes out towards it.';
  const r = apply(sim, { kind: 'pullOut', distance, sigma });
  const warn = r.events.find((e) => e.type === 'warn');
  if (warn && 'message' in warn) return warn.message;
  g.lathe.sim = r.state;
  spend(g, r.timeCost / 60);
  if (mode === 'stop') { bs.uses += 1; bs.minutesSaved += 2; }
  return null;
}

/** Lost-motion check: wind the cross-slide in and out and count divisions before the slide moves. */
export function checkBacklash(g: GameState): string {
  if (!g.lathe.sim) return '';
  spend(g, 3);
  const grads = g.lathe.sim.x.b / g.lathe.sim.x.mmPerGrad;
  g.flags.measured = true;
  g.flags.backlashChecked = true;
  g.flags.firstCut = g.flags.firstCut || false;
  storyCheck(g);
  return `The dial turns about ${Math.round(grads)} divisions (${g.lathe.sim.x.b.toFixed(2)} mm of lost motion) before the slide moves.`;
}

export function chuckStock(g: GameState, stockId: string, stickout: number): string | null {
  if (g.mills?.vslide) return 'The vertical slide is on the cross-slide: take it off first (Mill → On the lathe).';
  const sim = g.lathe.sim; if (!sim) return 'No lathe.';
  if (sim.wp) return 'Unchuck the current piece first.';
  const s = g.stock.find((x) => x.id === stockId); if (!s) return 'No such stock.';
  if (s.shape === 'flat') return 'Flat bar doesn’t go in a lathe chuck.';
  if (sim.chuckKind === 'centres') return 'Bar stock doesn’t go between centres: cut it to length and centre drill both ends in a chuck first.';
  if (s.shape === 'square' && sim.chuckKind !== 'four') return 'A three-jaw won’t hold square bar — that’s what the four-jaw is for.';
  const wp0 = s.wp ?? (s.shape === 'square' ? squareStock(s, stickout, sim.setup + 1) : undefined);
  const r = apply(sim, wp0 ? { kind: 'chuck', wp: wp0, stickout } : { kind: 'chuck', stickout, stock: { id: s.id, materialId: s.materialId, dia: s.dia, length: s.length } });
  g.lathe.sim = r.state;
  if (r.state.four?.raysStale) refreshFourRays(g);
  g.stock = g.stock.filter((x) => x.id !== stockId);
  g.flags.chuckedLength = s.length;
  g.flags.chuckedLabel = s.label;
  spend(g, r.timeCost / 60);
  return null;
}

/**
 * Put a finished part back in the three-jaw for a second operation: either end out, with `grip`
 * mm in the jaws. It keeps its geometry and surface records; anything turned before now carries
 * this chucking's runout. It returns to the parts tray when unchucked.
 */
export function chuckPart(g: GameState, partId: string, flip: boolean, grip: number): string | null {
  if (g.mills?.vslide) return 'The vertical slide is on the cross-slide: take it off first (Mill → On the lathe).';
  const sim = g.lathe.sim; if (!sim) return 'No lathe.';
  if (sim.wp) return 'Unchuck the current piece first.';
  const p = g.parts.find((x) => x.id === partId); if (!p) return 'No such part.';
  const len = p.wp.zEnd;
  if (len < 8) return 'Too short to grip safely.';
  const gr = Math.max(5, Math.min(grip, len - 3));
  const wp = { ...p.wp, origin: { kind: 'part' as const, id: p.id, label: p.label, tapped: p.tapped, madeDay: p.madeDay } };
  // between centres, bored work without centre holes goes on the shop-made mandrel
  const bored = sim.chuckKind === 'centres' && !(centreHole(p.wp, 'start') && centreHole(p.wp, 'end'));
  const mine = bored ? mandrelFor(g, boreThrough(p.wp)) : null, md = g.tooling.mandrel;
  const onMandrel = mine ? mandrelOf(mine) : bored && md.made ? { dia: md.q.dia ?? 15.86, diaMax: md.q.diaMax, tir: md.q.tir ?? 0.05 } : null;
  if (mine) mine.uses += 1;
  const r = apply(sim, { kind: 'chuck', wp, flip, grip: sim.chuckKind === 'centres' ? undefined : gr, stickout: len - gr, ...(onMandrel ? { mandrel: onMandrel } : {}) });
  if (!r.state.wp) { const w = r.events.find((e) => e.type === 'warn'); return w && 'message' in w ? w.message : 'It won’t go in.'; }
  g.lathe.sim = r.state;
  g.parts = g.parts.filter((x) => x.id !== partId);
  if (r.state.chuckKind === 'centres') { spend(g, r.timeCost / 60); log(g, onMandrel ? `Put ${p.label} on the mandrel, between centres.` : `Put ${p.label} between centres, ${flip ? 'the other way round' : 'as it came off'}, with the dog on the left end.`); return null; }
  spend(g, r.timeCost / 60);
  if (r.state.four?.raysStale) refreshFourRays(g);
  log(g, `Chucked ${p.label} ${flip ? 'the other way round' : 'as it came off'} in the ${r.state.chuckKind === 'four' ? 'four' : 'three'}-jaw, ${gr.toFixed(0)} mm in the jaws.`);
  return null;
}

/** The smallest its bore gets, right through (0: it isn't). */
export function boreThrough(wp: Workpiece): number {
  let b = Infinity;
  for (let i = 0; i < wp.n; i++) if (solidAt(wp, i)) b = Math.min(b, 2 * wp.inner.r[i]);
  return isFinite(b) ? b : 0;
}

/** The name a part gets when it's parted off: one you've given it is kept through later operations. */
const ORDINARY = / part, [\d.]+ mm long/;
export function renamePart(g: GameState, partId: string, label: string) {
  const p = g.parts.find((x) => x.id === partId), l = label.trim().slice(0, 60);
  if (p && l) p.label = l;
}

/** A part as it looks by eye and rule: near enough to tell it from the others, not to pass it. */
export function partWords(p: PartItem): string {
  const { wp } = p, half = (v: number) => (Math.round(v * 2) / 2).toString();
  const ods = new Set<string>();
  for (let i = 0; i < wp.n; i += 10) if (solidAt(wp, i)) ods.add(half(2 * wp.outer.r[i]));
  const size = wp.block ? `${half(wp.block.w)} × ${half(wp.block.t)} block` : ods.size > 1 && maxOD(wp) - Math.min(...[...ods].map(Number)) > 1 ? `stepped, Ø${half(maxOD(wp))} at the biggest` : `Ø${half(maxOD(wp))}`;
  let bored = 0; for (let i = 0; i < wp.n; i++) if (solidAt(wp, i) && wp.inner.r[i] > 0) bored++;
  const also = [bored > wp.n * 0.9 ? 'bored through' : bored > 40 ? 'a hole in the end' : '', wp.thread ? 'threaded' : '', p.tapped ? 'tapped' : '', wp.milled?.stamps.length ? 'milled' : ''].filter(Boolean);
  return `about ${size} × ${half(wp.zEnd)} long${also.length ? `, ${also.join(', ')}` : ''}`;
}

export function unchuck(g: GameState) {
  const sim = g.lathe.sim; if (!sim?.wp) return;
  const committed = commitSetting(g);
  // work that stayed dialled in (or was never cut) comes out as it is, in its own frame
  const wp = committed ?? (sim.four ? (sim.four.offAxis ? sim.four.base : sim.wp) : sim.wp);
  if (wp.origin?.kind === 'part') {
    const o = wp.origin;
    const back = { ...wp, jawZ: 0, origin: undefined };
    g.parts.push({ id: o.id, label: ORDINARY.test(o.label) ? `${material(wp.materialId).name} part, ${wp.zEnd.toFixed(1)} mm long${o.tapped ? ' (tapped)' : ''}` : o.label, materialId: wp.materialId, wp: back, madeDay: o.madeDay, tapped: o.tapped });
    g.lathe.sim = apply(sim, { kind: 'unchuck' }).state;
    spend(g, 0.5);
    return;
  }
  const m = material(wp.materialId);
  const len = wp.zEnd + wp.gripLength;
  const machined = wp.outer.pass.some((p) => p > 0) || wp.inner.r.some((r) => r > 0) || !!wp.geom;
  g.stock.push({
    id: `stk-wp-${g.day}-${g.minute}`, materialId: wp.materialId, shape: 'round', dia: machined ? maxOD(wp) : wp.stockDia,
    length: len, label: `${machined ? 'Part-machined ' : ''}${m.name} Ø${maxOD(wp).toFixed(1)} × ${len.toFixed(0)}`,
    wp: machined ? wp : undefined,
  });
  g.lathe.sim = apply(sim, { kind: 'unchuck' }).state;
  spend(g, 0.5);
}

export interface CmdOutcome { events: SimEvent[]; minutes: number }

export function latheCmd(g: GameState, cmd: MachineCommand): CmdOutcome {
  const sim = g.lathe.sim;
  if (!sim) return { events: [], minutes: 0 };
  if (g.lathe.seized && cmd.kind !== 'tool') return { events: [{ type: 'warn', message: 'The lathe is seized. Free it first.' }], minutes: 0 };
  const r = apply(sim, cmd);
  g.lathe.sim = r.state;
  if (cmd.kind === 'tool' && sim.toolId !== cmd.toolId) { const own = g.designs?.find((d) => d.id === cmd.toolId); if (own) own.uses += 1; }
  if (cmd.kind === 'zero' && cmd.axis === 'x' && g.flags.tutTouched) g.flags.tutZeroed = true;
  // the parting blade zeroed with its side at the end of the bar (within a few tenths)
  if (cmd.kind === 'zero' && cmd.axis === 'z' && sim.toolId === 'parting' && sim.wp && Math.abs(toolZ(sim) - sim.wp.zEnd) < 0.4) g.flags.bladeZeroed = true;
  if (cmd.kind === 'zero' && cmd.axis === 'x' && g.flags.thTouched && sim.toolId === 'hss-thread60') g.flags.thZeroed = true;
  for (const e of r.events) {
    if (e.type === 'cut') {
      g.lathe.spindleSeconds += e.summary.timeS;
      g.flags.firstCut = true;
      if (r.state.carriageStop && cmd.kind === 'feedZ') noteStopUse(g);
      if (e.summary.chatter) flagBinder(g, 'chatter');
      if (e.summary.bue) flagBinder(g, 'bue');
      if (e.summary.workHardened) flagBinder(g, 'work-hardening');
      if (e.summary.soften) flagBinder(g, 'tool-wear');
    }
    // touching off with the assist counts for the guides just as doing it by hand does
    if (e.type === 'touch' && e.axis === 'x') { g.flags.tutTouched = true; if (sim.toolId === 'hss-thread60') g.flags.thTouched = true; }
    if (e.type === 'parted') addPartedPiece(g, e.piece);
  }
  const minutes = r.timeCost / 60;
  spend(g, minutes);
  storyCheck(g);
  return { events: r.events, minutes };
}

export function addPartedPiece(g: GameState, piece: Workpiece) {
  const m = material(piece.materialId);
  if (piece.geom) { piece.chuckE = 0; rebuildOwnAxis(piece); }
  // what was measured on the end of the bar was measured on this
  const bar = readingKey(g);
  if (bar.startsWith('bar:') && !piece.id.startsWith('copy-')) for (const r of g.readings) if (r.on === bar) r.on = piece.id;
  g.parts.push({ id: piece.id, label: `${m.name} part, ${piece.zEnd.toFixed(1)} mm long`, materialId: piece.materialId, wp: piece, madeDay: g.day, tapped: false });
  log(g, `Parted off a ${m.name} piece ${piece.zEnd.toFixed(1)} mm long.`);
  flagBinder(g, 'parting');
}

/** Book live machining time against the shop clock and power meter (called by the live loop). */
export function liveTime(g: GameState, seconds: number, spindleOn: boolean, engaged: boolean) {
  if (spindleOn) g.lathe.spindleSeconds += seconds;
  if (engaged && !g.flags.firstCut) { g.flags.firstCut = true; storyCheck(g); }
  spend(g, seconds / 60);
}

/** Which piece a reading belongs to: the part's id, or for a bar the setting it was chucked in. */
export const readingKey = (g: GameState) => { const sim = g.lathe.sim, wp = sim?.wp; return !wp ? '' : wp.origin?.id ?? `bar:${wp.id}`; };

export function measureOnLathe(g: GameState, instrumentId: string, target: MeasureTarget, part?: PartItem): Reading | string {
  const wp = part ? part.wp : g.lathe.sim?.wp;
  if (!wp) return 'Nothing to measure.';
  if (!part && g.lathe.sim?.spindleOn) return 'Stop the spindle before you put an instrument on the work.';
  const made = INSTRUMENTS[instrumentId];
  // your own bore gauge is as good as you made it
  const inst = instrumentId === 'bore-gauge' ? { ...made, biasRangeMm: gaugeBias(g.tooling['bore-gauge'].q.k) } : made;
  const r = rngFor(g, `measure:${instrumentId}`);
  const reading = measure(wp, inst, target, instrumentBias(g.seed, inst), r, truthFromSolid(g, wp, target, !part));
  g.readings.unshift({ ...reading, on: part?.id ?? readingKey(g) });
  if (g.readings.length > 60) g.readings.length = 60;
  spend(g, reading.timeMin);
  if (g.lathe.sim?.wp && !part) g.lathe.sim = apply(g.lathe.sim, { kind: 'wait', seconds: reading.timeMin * 60 }).state;
  if (!part) { g.flags.measured = true; storyCheck(g); }
  if (!part && reading.ok && target.kind === 'od' && coachIndex(g) >= MEASURE_STEP) g.flags.tutMeasured = true;
  if (reading.note?.includes('warm')) flagBinder(g, 'thermal');
  return reading;
}

export function waitCool(g: GameState, minutes: number) {
  if (g.lathe.sim) g.lathe.sim = apply(g.lathe.sim, { kind: 'wait', seconds: minutes * 60 }).state;
  spend(g, minutes);
}

export function regrind(g: GameState, toolId: string) {
  if (!g.lathe.sim) return;
  g.lathe.sim = apply(g.lathe.sim, { kind: 'regrind', toolId }).state;
  spend(g, 3);
  log(g, `Touched up ${toolById(g.lathe.sim, toolId).name} on the bench grinder.`);
}

export function tapNut(g: GameState, partId: string): string | null {
  const p = g.parts.find((x) => x.id === partId); if (!p) return null;
  if (!g.hasTap) return 'You need the 1/2-10 Acme tap (buy it). Single-pointing an inside Acme thread is for later.';
  if (p.tapped) return 'Already tapped.';
  const fit = evaluateNut(p.wp);
  if (fit.bore <= 0) return 'There’s no hole to tap. Drill and bore it to 10.25–10.65 mm first.';
  spend(g, 25);
  if (fit.bore < 10.25) {
    g.parts = g.parts.filter((x) => x.id !== partId);
    g.stats.scrap += 1;
    bill(g, 'A new tap', 15);
    log(g, 'The tap bound in the undersize bore and snapped. Nut scrapped.');
    return 'The tap bound in the undersize hole and snapped — nut scrapped. Bore it to tap-drill size first (10.25–10.65 mm).';
  }
  p.tapped = true;
  p.label = `Cross-slide nut (tapped), ${p.wp.zEnd.toFixed(1)} mm`;
  log(g, 'Tapped the nut 1/2-10 Acme by hand in the vise.');
  return null;
}

export function installNut(g: GameState, partId: string): { fit: NutFit } | string {
  const p = g.parts.find((x) => x.id === partId); if (!p || !g.lathe.sim) return 'No part.';
  if (!p.tapped) return 'Tap the thread first.';
  if (p.materialId !== 'bronze-932' && p.materialId !== 'brass-360') return 'A nut should be bronze (or brass at a pinch).';
  const fit = evaluateNut(p.wp);
  spend(g, 40);
  g.lathe.nutFit = fit;
  if (!fit.installable) return `Won’t install: ${fit.notes.join(' ')}`;
  const before = g.lathe.sim.x.b, again = g.lathe.nutInstalled;
  g.lathe.sim.cond.backlashX = fit.backlashMm;
  const x = g.lathe.sim.x;
  g.lathe.sim.x = { ...x, b: fit.backlashMm, p: x.s, pZero: x.pZero };
  g.lathe.nutInstalled = true;
  g.parts = g.parts.filter((x2) => x2.id !== partId);
  log(g, `Installed the new cross-slide nut. Backlash ${(before / 25.4).toFixed(3)} in → ${(fit.backlashMm / 25.4).toFixed(3)} in. (Restoration R1)`);
  flagBinder(g, 'backlash');
  if (!g.lathe.tailLocked && !again) note(g, 'Margin note, binder p.33', 'Next: the tailstock clamp stud is stripped, so the tailstock creeps when you drill. Cut a new one, ½-13, on the end of a ½ in bar — single-point it. Gears for 13 are on the chart; 60° tool is in the drawer. Use the old nut as your gauge. (The R3 card on the Restore tab will walk you through it.)', 'threading');
  return { fit };
}

/* ---------------- the four-jaw (D-3) ---------------- */

export function mountChuck(g: GameState, chuck: 'three' | 'four' | 'centres'): string | null {
  const sim = g.lathe.sim; if (!sim) return 'No lathe.';
  if (chuck === 'four' && !g.hasFourJaw) return 'You don’t have a four-jaw chuck yet (Market).';
  if (sim.wp) return 'Take the work out of the chuck first.';
  if (chuck === sim.chuckKind) return null;
  const r = apply(sim, { kind: 'mountChuck', chuck });
  g.lathe.sim = r.state;
  spend(g, r.timeCost / 60);
  log(g, chuck === 'four' ? 'Put the four-jaw on the Southfield.' : chuck === 'centres' ? 'Took the chuck off: catch plate and centre on, for work between centres.' : 'Put the three-jaw back on.');
  if (chuck === 'four') flagBinder(g, 'four-jaw');
  if (chuck === 'centres') flagBinder(g, 'centres');
  return null;
}

/** A part with a history: its rays come from its solid, in this chucking's pose. Needs the WASM. */
export function refreshFourRays(g: GameState): boolean {
  const sim = g.lathe.sim; const f = sim?.four; const w = getWasm();
  if (!sim || !f || !f.base.geom || !f.raysStale || !w) return false;
  const solid = buildSolid(w, f.base.geom);
  const posed = solid.transform(lathePose(f.ex, f.ey, f.flip, f.base.geom.length) as Parameters<typeof solid.transform>[0]);
  f.rays = raysFromSolid(posed, f.base.zEnd);
  posed.delete();
  f.raysStale = false;
  placeFour(sim);
  return true;
}

/**
 * Taking out work that has (or now gets) a history: what this chucking cut becomes a setting in the
 * part's history, and its own-axis map is rebuilt from the solid. Two cases: cut off-centre in the
 * four-jaw (pose = the jaws' offset), or a part with a history cut in either chuck on its own axis.
 */
function commitSetting(g: GameState): Workpiece | null {
  const sim = g.lathe.sim; const wp = sim?.wp;
  if (!sim || !wp || !sim.cutInSetup) return null;
  const ctx = settingFor(sim);
  if (!ctx) return null;
  const geom: PartGeom = structuredClone(ctx.prior);
  // from now on the part's frame is the way it was held, with its own axis back on the axis
  geom.settings.push({ machine: 'lathe', pose: ctx.pose, cut: { n: wp.n, zEnd: wp.zEnd, outer: wp.outer.r.slice(0, wp.n), inner: wp.inner.r.slice(0, wp.n) }, after: translation(-ctx.ex, -ctx.ey, 0) });
  geom.length = wp.zEnd;
  const part = cloneWp(wp);
  part.geom = geom;
  part.geomFlip = false;
  part.chuckE = 0;
  part.thread = undefined;
  if (!rebuildOwnAxis(part) && sim.four?.offAxis) {
    // no geometry library yet: show it as it went in until it loads
    const b = sim.four.base;
    for (let i = 0; i < part.n && i < b.n; i++) { part.outer.r[i] = b.outer.r[i]; part.inner.r[i] = b.inner.r[i]; }
  }
  if (sim.four?.offAxis) log(g, `Took the work out of the four-jaw: an off-centre setting (${Math.hypot(ctx.ex, ctx.ey).toFixed(2)} mm) is now part of its shape.`);
  return part;
}

/** A part with a history: its own-axis radius map from its solid (for views, labels, chucking). */
export function rebuildOwnAxis(part: Workpiece): boolean {
  const w = getWasm();
  if (!w || !part.geom) return false;
  const own = ownAxisMap(buildSolid(w, part.geom), part.n, part.zEnd);
  for (let i = 0; i < part.n; i++) { part.outer.r[i] = own.outer[i]; part.inner.r[i] = own.inner[i]; }
  return true;
}

/** True value for a measurement on a part that isn't round any more (from its solid), or undefined. */
function truthFromSolid(g: GameState, wp: Workpiece, target: MeasureTarget, inChuck: boolean): number | undefined {
  const w = getWasm();
  if (!w || (target.kind !== 'od' && target.kind !== 'id')) return undefined;
  const f = g.lathe.sim?.four;
  const geom = inChuck && f?.offAxis ? null : wp.geom;
  if (!geom) return undefined;
  const c = contoursAt(buildSolid(w, geom), Math.max(0.05, Math.min(wp.zEnd - 0.05, wp.zEnd - target.s)));
  return target.kind === 'od' ? c.outside?.width : c.bore?.width;
}

/* ---------------- threading (D-4) and R3, the tailstock clamp stud ---------------- */

/** ½ in mild steel in the rack, for the tailstock clamp stud. */
export const STUD_BAR: StockItem = { id: 'stk-steel-half', materialId: 'steel-1018', shape: 'round', dia: 12.7, length: 150, label: 'Mild steel bar Ø12.7 × 150 mm (½ in)' };

/** Drilled holes run over size; less so once the tailstock locks (R3). [VERIFY] */
export function drillOversize(g: GameState): number {
  const spread = ((g.day * 7 + g.parts.length * 3 + Math.round(g.minute)) % 5) * 0.012;
  return g.lathe.tailLocked ? 0.015 + spread * 0.3 + 0.03 * (1 - (g.lathe.tailLockQ ?? 1)) : 0.03 + spread;
}

/** Square bar as work: its radius map is the swept outside (half the diagonal); its true shape is its history's section. */
function squareStock(s: StockItem, stickout: number, setup: number): Workpiece {
  // a sawn block is modelled whole, the part in the jaws included (like a part chucked for a second op)
  const out = Math.min(stickout, s.length - 5, MAX_OUT_SUPPORTED);
  const wp = makeRoundStock({ id: s.id, materialId: s.materialId, dia: s.dia * Math.SQRT2, stickout: s.length, gripLength: 0, chuckE: 0, setup });
  wp.stockDia = s.dia;
  wp.jawZ = s.length - out;
  wp.geom = { base: [], profile: squareSection(s.dia), profileLength: s.length, length: s.length, settings: [] };
  // a sawn block is a blank: it comes out to the parts tray, to be turned round and chucked again
  wp.origin = { kind: 'part', id: `blk-${s.id}`, label: s.label, tapped: false, madeDay: 0 };
  return wp;
}

/** Close or open the half-nut lever. Closing only drops it in where the leadscrew lines up (sim). */
export function halfNut(g: GameState, close: boolean): string | null {
  const sim = g.lathe.sim; if (!sim) return null;
  if (close) {
    if (!sim.thread.tpi) return 'Set the change gears for a thread first (Setup).';
    if (sim.thread.halfNut === 'open') sim.thread.halfNut = 'closing';
  } else sim.thread.halfNut = 'open';
  return null;
}

/** Run the clamp nut onto the thread of the work in the chuck, or of a part (spindle stopped). */
/** Which nut on the bench fits this thread: the customer's ½-20 when there's one to try, else the old clamp nut. */
export function nutFor(g: GameState, wp: Workpiece | null | undefined): { spec: typeof CLAMP_STUD; name: string } {
  // a customer's job that left its nut here, at this pitch
  if (wp?.thread) {
    const p = 25.4 / wp.thread.tpi;
    for (const j of g.jobs) {
      if (j.status !== 'active' || j.key) continue;
      for (const f of j.features) if (f.kind === 'thread' && f.stud && Math.abs(25.4 / f.stud.tpi - p) <= 0.003 * p) return { spec: f.stud, name: `${CUSTOMERS[j.customer].who.toLowerCase()}’s ${f.name ?? ''} nut` };
    }
  }
  if (wp?.thread?.tpi === 20 && g.jobs.some((j) => j.key === 'adjuster')) return { spec: AXLE_STUD, name: 'the customer’s ½-20 nut' };
  if (wp?.thread?.metric === 1.5) return { spec: M10_STUD, name: 'the M10 nut' };
  if (wp?.thread?.metric === 1.75) return { spec: M12_SCREW, name: 'the M12 nut' };
  return { spec: CLAMP_STUD, name: 'the clamp nut' };
}

export function tryClampNut(g: GameState, partId?: string): StudFit | string {
  const p = partId ? g.parts.find((x) => x.id === partId) : null;
  const wp = p ? p.wp : g.lathe.sim?.wp;
  if (!wp) return 'Nothing to try the nut on.';
  if (!p && g.lathe.sim?.spindleOn) return 'Stop the spindle before you put a nut on it.';
  spend(g, 1);
  const nut = nutFor(g, wp);
  const r = tryNut(wp, nut.spec);
  if (nut.spec === CLAMP_STUD && (r.verdict === 'good' || r.verdict === 'snug')) g.flags.thNutGood = true;
  log(g, `Tried ${nut.name}: ${r.feel}`);
  flagBinder(g, 'threading');
  return r;
}

/** R3: fit the new stud. A good thread lets the tailstock lock solid — drilled holes stop wandering oversize. */
export function installStud(g: GameState, partId: string): StudFit | string {
  const p = g.parts.find((x) => x.id === partId); if (!p) return 'No part.';
  const again = !!g.lathe.tailLocked;
  if (p.materialId.indexOf('steel') !== 0) return 'The clamp stud should be steel.';
  const r = tryNut(p.wp);
  spend(g, 15);
  if (!r.installable) return `Won’t do: ${[r.feel, ...r.notes].join(' ')}`;
  g.lathe.tailLocked = true;
  // how well the stud fits its nut decides how hard the tailstock locks: a sloppy thread lets it shift under the drill
  g.lathe.tailLockQ = r.verdict === 'loose' ? 0.5 : r.verdict === 'snug' ? 0.95 : 1;
  if (g.lathe.sim) g.lathe.sim.cond.tailLocks = true;
  g.parts = g.parts.filter((x) => x.id !== partId);
  log(g, again ? 'Swapped the tailstock clamp stud for a better one.' : 'Fitted the new tailstock clamp stud. The tailstock locks solid now. (Restoration R3)');
  if (!again) note(g, 'Margin note, binder p.33', 'Tailstock locks now. Your drilled holes will come out truer — it was creeping under the drill.', 'threading');
  return r;
}

/** Shop practice for a nut a hair too big: ease the body with emery in the vise/lathe (≈0.015 mm on Ø). */
export function easePart(g: GameState, partId: string): string | null {
  const p = g.parts.find((x) => x.id === partId); if (!p) return null;
  const o = p.wp.outer;
  for (let i = 0; i < o.r.length; i++) if (o.r[i] > p.wp.inner.r[i] + 0.1) { o.r[i] -= 0.0075; o.ra[i] = Math.min(o.ra[i], 0.8); }
  spend(g, 10);
  log(g, `Eased ${p.label} with emery: about 0.015 mm off the diameter.`);
  return null;
}

export { scrapPart, unscrapPart } from './money';

export function flagBinder(g: GameState, id: string) {
  if (!g.binderSeen.includes(id)) g.binderSeen.push(id);
}

export const latheDef = SOUTHFIELD_9;


/* ---------------- the finale: a metric conversion gear (see game/gear.ts) ---------------- */

/** Take the project on (or switch route before anything's made). */
export function startGearProject(g: GameState, route: MetricTrain): string | null {
  if (g.gear?.plate || g.gear?.gears.length) { if (g.gear.route !== route) return 'You’ve started on the other way — finish or scrap that first.'; return null; }
  g.gear = newGearProject(route);
  log(g, route === '127' ? 'Started on a 127-tooth conversion gear.' : 'Started on a 47/37 conversion pair.');
  flagBinder(g, 'conversion-gear');
  return null;
}

/** A disc on the faceplate, a drill in a holder on the toolpost, the leadscrew to do the dividing. */
export function beginPlate(g: GameState): string | null {
  const p = g.gear, sim = g.lathe.sim; if (!p || !sim) return 'Start the project first.';
  if (sim.wp) return 'Take the work out of the chuck first: the disc goes on the faceplate.';
  if (!sim.thread.tpi || sim.thread.metric) return 'Put the threading gears on (Setup → Change gears): the leadscrew does the dividing. 40 TPI gives the finest steps.';
  const disc = g.stock.find((s) => s.materialId === 'al-6061' && s.dia >= 140 && s.length <= 10);
  if (!disc) return 'You need an aluminium disc for the plate (Market).';
  g.stock = g.stock.filter((s) => s !== disc);
  startPlate(p);
  g.flags.plateTpi = sim.thread.tpi;
  spend(g, 45);
  log(g, `Set up to drill the dividing plate: disc on the faceplate, gears on ${sim.thread.tpi} TPI, the half-nut in.`);
  return null;
}

/** The leadscrew handwheel, turned by hand: a list of moves in divisions (direction changes matter — lash). */
export function leadscrewMoves(g: GameState, moves: number[]) {
  const p = g.gear; if (!p?.index) return;
  for (const d of moves) turnLeadscrew(p, d);
}

export function drillPlateHole(g: GameState, ring: number): string | null {
  const p = g.gear, sim = g.lathe.sim; if (!p?.plate || !sim) return 'No plate set up.';
  if (sim.thread.tpi !== g.flags.plateTpi) return 'The gears have been changed since you started: the plate has lost its count. Start a new disc.';
  const r = p.plate.rings[ring];
  if (r.angles.length >= r.n) return `That ring has all ${r.n} holes.`;
  drillPlateAt(p, ring, sim.thread.tpi!, g.rng, r.angles.length);
  spend(g, 2);
  return null;
}

export function carryOnRing(g: GameState, ring: number): string {
  const p = g.gear, sim = g.lathe.sim; if (!p?.plate || !sim) return 'No plate set up.';
  const r = p.plate.rings[ring];
  const before = r.angles.length;
  const msg = carryOnPlate(p, ring, sim.thread.tpi!, g.rng);
  spend(g, 2 * (r.angles.length - before));
  if (r.angles.length === r.n) log(g, `Drilled the ${r.n}-hole ring: ${checkRing(r).text}`);
  return msg;
}

export function scrapPlate(g: GameState) { if (g.gear) { g.gear.plate = null; g.gear.index = null; } }

/** Grind the fly cutter: rough it out first, then touch up a side at a time against the template. */
export function roughGrindCutter(g: GameState): string | null {
  const p = g.gear; if (!p) return 'Start the project first.';
  const n = (g.flags.cutters as number | undefined ?? 0) + 1; g.flags.cutters = n;
  p.cutter = roughCutter(g.rng, `${n}`);
  spend(g, 25);
  return null;
}
export function touchUpCutter(g: GameState, where: 'left' | 'right' | 'tip', amount: number): string | null {
  const p = g.gear; if (!p?.cutter) return 'Rough it out first.';
  touchUp(p.cutter, where, amount, g.rng);
  spend(g, 5);
  return null;
}

/** Blank and plate on the arbor, the arbor on the vertical slide, the fly cutter in the chuck. */
export function setUpGearCut(g: GameState, blankId: string, ring: number): string | null {
  const p = g.gear, sim = g.lathe.sim; if (!p || !sim) return 'Start the project first.';
  if (!g.hasVSlide) return 'You need the vertical slide (Market).';
  if (sim.wp) return 'Take the work out of the chuck: the fly cutter goes in it.';
  if (!p.plate) return 'Make the dividing plate first.';
  const r = p.plate.rings[ring];
  if (!r || r.angles.length < r.n) return 'That ring of holes isn’t finished.';
  if (!p.cutter) return 'Grind the fly cutter first.';
  const part = g.parts.find((x) => x.id === blankId); if (!part) return 'No such blank.';
  const chk = checkBlank(part.wp, r.n);
  if (chk.bore < 15.87 || chk.bore > 15.95) return 'The blank has to slide onto the ⅝ in arbor: bore it Ø15.88–15.95 first.';
  g.parts = g.parts.filter((x) => x !== part);
  p.cutting = { blankId, teeth: r.n, ring, hole: 0, dial: 0, touchAt: 30 + 25 * Math.abs(normal(split(g.rng, `touch:${blankId}`), 0, 1)) % 25, touched: false, traverse: 0, cut: [], runout: chk.runout };
  g.flags.gearDialZero = 0;
  spend(g, 60);
  log(g, `Set up to cut ${r.n} teeth: blank on the arbor with the plate, vertical slide on the cross-slide, fly cutter in the chuck.`);
  return null;
}

/** Cross-slide (depth) while gear cutting, divisions; reports when the cutter first marks the blank. */
export function gearCross(g: GameState, d: number): string | null {
  const c = g.gear?.cutting; if (!c) return null;
  c.dial += d;
  if (!c.touched && c.dial >= c.touchAt) { c.touched = true; return 'The cutter just marks the blank.'; }
  return null;
}

/** One pass on the vertical slide: a fraction of the way across the face. A full pass cuts the space at this hole. */
export function gearTraverse(g: GameState, frac: number): string | null {
  const c = g.gear?.cutting; if (!c || frac <= 0) return null;
  c.traverse += frac;
  if (c.traverse < 1) return null;
  c.traverse = 0;
  const depth = depthNow(c, g.rng);
  if (depth <= 0) return 'The cutter went past without touching: wind the cross-slide in.';
  const prev = c.cut.find((t) => t.hole === c.hole);
  if (prev) prev.depth = Math.max(prev.depth, depth); else c.cut.push({ depth, hole: c.hole });
  spend(g, 3);
  return `Cut the space at hole ${c.hole + 1}, ${depth.toFixed(2)} mm deep.`;
}

/** Pull the plunger, turn to the next hole, drop it in. */
export function gearIndex(g: GameState, step = 1) {
  const c = g.gear?.cutting; if (!c) return;
  const n = g.gear!.plate!.rings[c.ring].n;
  c.hole = (c.hole + step + n) % n;
  spend(g, 1);
}

/** The rest of the teeth at the last tooth's depth. */
export function finishGearCut(g: GameState): string | null {
  const p = g.gear, c = p?.cutting; if (!p || !c || !p.plate || !p.cutter) return 'Nothing set up.';
  if (c.cut.length < 3) return 'Cut the first few by hand — at least three — so the depth is settled.';
  const left = c.teeth - c.cut.length;
  const gm = finishGear(c, p.plate, `gear-${c.teeth}-${p.gears.length + 1}`, p.cutter);
  p.gears.push(gm);
  p.cutting = null;
  spend(g, left * 4 + 30);
  log(g, `Cut the ${c.teeth}-tooth gear (${left} teeth at the same settings).`);
  return null;
}

/** Mesh it by hand against the train. */
export function meshGear(g: GameState, id: string): string {
  const gm = g.gear?.gears.find((x) => x.id === id); if (!gm) return 'No such gear.';
  const r = meshTest(gm);
  gm.verdict = r.verdict;
  spend(g, 5);
  return r.text;
}

/** Put the conversion train on the banjo: the 127, or the 47 and 37 together. */
export function installGear(g: GameState, id: string): string | null {
  const p = g.gear, sim = g.lathe.sim; if (!p || !sim) return 'No gear.';
  const gm = p.gears.find((x) => x.id === id); if (!gm) return 'No such gear.';
  const r = meshTest(gm);
  if (!r.installable) return 'It binds — it won’t run in the train.';
  gm.installed = true;
  let train: MetricTrain | null = null;
  if (gm.teeth === 127) train = '127';
  else if (ROUTES['47/37'].every((n) => p.gears.some((x) => x.teeth === n && x.installed))) train = '47/37';
  spend(g, 20);
  if (!train) { log(g, `Put the ${gm.teeth} on the banjo. It wants its partner.`); return null; }
  sim.cond.metricTrain = train;
  log(g, train === '127' ? 'The 127 is on the banjo: true metric threads on an inch lathe. (The end of the first arc.)' : 'The 47 and 37 are on the banjo: metric threads, 0.021 % long.');
  storyCheck(g);
  return null;
}

/** For the UI: the blank a gear wants, from its tooth count. */
export const gearFor = (teeth: number) => gearSize(teeth);
export const blankCheck = (wp: Workpiece, teeth: number) => checkBlank(wp, teeth);
export const ringCheck = checkRing;
