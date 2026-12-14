/**
 * game/state — the career game: clock (D23), economy (D6, D24), inventory, jobs, the first-30-minutes
 * story (D18), restoration (D3a) and the tooling ledger (D7). Pure TypeScript, no DOM.
 * Actions mutate a draft; the app layer clones before calling them.
 */
import { INSTRUMENTS, SOUTHFIELD_9, TOOLS } from '../content/equipment';
import { material } from '../content/materials';
import { makeRng, split, type RngState } from '../core/rng';
import { apply, initLathe, type LatheState, type MachineCommand, type SimEvent } from '../sim/lathe';
import { instrumentBias, measure, type MeasureTarget, type Reading } from '../sim/measure';
import { evaluateNut, type NutFit } from '../sim/fit';
import { maxOD } from '../sim/lathe';
import type { Workpiece } from '../sim/workpiece';
import { makeBracket, makeJig, measureSample, type Bracket, type BracketPlan, type Jig, type LayoutTool } from './bench';
import { CUSTOMERS, inspectBracket, inspectLathePart, keyJob, settle, templateJob, type CustomerId, type Job, type PartReport } from './jobs';

export const SAVE_VERSION = 2;
export const DAY_MINUTES = 480;
export const MAX_MINUTES = 720; // working late allowed, no penalty in the MVP (ECONOMY §7)
export const PACING = 1.0;
export const RENT = 40;
export const POWER_PER_SPINDLE_HOUR = 0.5;
const BASE_PER_KG = 6; // ¤/kg for index 1.0 [BAL]

export interface StockItem {
  id: string; materialId: string; shape: 'round' | 'flat'; dia: number; length: number; label: string; wp?: Workpiece;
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
  stock: StockItem[];
  parts: PartItem[];
  brackets: Bracket[];
  tools: string[];
  instruments: string[];
  hasTap: boolean;
  hasOil: boolean;
  lathe: {
    owned: boolean; seized: boolean; sim: LatheState | null; nutInstalled: boolean; gibAdjusted: boolean;
    spindleSeconds: number; nutFit: NutFit | null;
  };
  jobs: Job[];
  rel: Record<CustomerId, number>;
  jigs: Jig[];
  carriageStop: { made: boolean; uses: number; minutesSaved: number };
  flags: Record<string, number | boolean | string>;
  binderSeen: string[];
  notes: Note[];
  listings: Listing[];
  sample: { tool: LayoutTool; spacing: number; text: string } | null;
  readings: Reading[];
  log: { day: number; minute: number; text: string }[];
  capability: { bestTol: number; delivered: number; latheParts: number };
  rng: RngState;
  stats: { scrap: number; jobsDone: number; earned: number };
}

export function newGame(seed = `ws-${Date.now().toString(36)}`): GameState {
  const g: GameState = {
    version: SAVE_VERSION, seed, day: 1, minute: 0, cash: 250,
    stock: [
      { id: 'stk-flat', materialId: 'steel-1018', shape: 'flat', dia: 0, length: 600, label: 'Mild steel flat bar 25 × 5 mm' },
      { id: 'stk-bronze-slug', materialId: 'bronze-932', shape: 'round', dia: 25.4, length: 60, label: 'Bronze slug Ø1 in × 60 (offcut)' },
      { id: 'stk-steel-scrap', materialId: 'steel-1018', shape: 'round', dia: 25.4, length: 110, label: 'Mild steel offcut Ø1 in × 110' },
    ],
    parts: [], brackets: [],
    tools: ['hss-rh', 'parting', 'hss-boring'],
    instruments: ['rule', 'calipers'],
    hasTap: false, hasOil: true,
    lathe: { owned: false, seized: true, sim: null, nutInstalled: false, gibAdjusted: false, spindleSeconds: 0, nutFit: null },
    jobs: [], rel: { neighbour: 10, bikeshop: 0, restorer: 0, makerspace: 0 },
    jigs: [], carriageStop: { made: false, uses: 0, minutesSaved: 0 },
    flags: {}, binderSeen: [], notes: [], listings: [], sample: null, readings: [], log: [],
    capability: { bestTol: 0.2, delivered: 0, latheParts: 0 },
    rng: makeRng(seed),
    stats: { scrap: 0, jobsDone: 0, earned: 0 },
  };
  note(g, 'The previous owner', 'Welcome note in the binder. Read it when you have a minute.', 'welcome');
  g.jobs.push(keyJob('bracket1', 1));
  log(g, 'Took over the workshop. Mrs. Okafor is at the door with a broken bracket.');
  return g;
}

/* ---------------- helpers ---------------- */

export function log(g: GameState, text: string) {
  g.log.unshift({ day: g.day, minute: g.minute, text });
  if (g.log.length > 60) g.log.length = 60;
}
export function note(g: GameState, from: string, text: string, binder?: string) {
  g.notes.unshift({ id: `n${g.notes.length + 1}-${g.day}-${g.minute}`, day: g.day, from, text, binder, read: false });
}
const rngFor = (g: GameState, label: string) => {
  const r = split(g.rng, `${label}:${g.day}:${g.minute}:${g.log.length}`);
  g.rng = { s: (g.rng.s + 0x9e3779b9) >>> 0 };
  return r;
};
export const clock = (g: GameState) => {
  const h = 8 + Math.floor(g.minute / 60), m = Math.floor(g.minute % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

export function spend(g: GameState, minutes: number) {
  g.minute += minutes;
  if (g.minute >= MAX_MINUTES) {
    log(g, 'Too late to keep going — locked up for the night.');
    endDay(g);
  }
}

export function endDay(g: GameState) {
  // power for spindle time
  const power = Math.round((g.lathe.spindleSeconds / 3600) * POWER_PER_SPINDLE_HOUR * 100) / 100;
  if (power > 0) { g.cash -= power; log(g, `Power bill: ${power.toFixed(2)} ¤.`); }
  g.lathe.spindleSeconds = 0;
  g.day += 1;
  g.minute = 0;
  if (g.day % 5 === 1 && g.day > 1) { g.cash -= RENT; log(g, `Paid the weekly rent: ${RENT} ¤.`); }
  // the part cools overnight
  if (g.lathe.sim?.wp) g.lathe.sim = apply(g.lathe.sim, { kind: 'wait', seconds: 12 * 3600 }).state;
  // expire stale offers
  for (const j of g.jobs) if (j.status === 'offered' && !j.key && g.day - j.offeredDay > 3) j.status = 'declined';
  // new work: always-available template work once the lathe runs (ECONOMY §5.3)
  if (g.lathe.owned && !g.lathe.seized) {
    const r = rngFor(g, 'tpl');
    const offers = g.jobs.filter((j) => j.status === 'offered' && !j.key).length;
    for (let i = offers; i < 2; i++) g.jobs.push(templateJob(r, g.day, g.capability.bestTol));
  }
  storyCheck(g);
  log(g, `Day ${g.day}. Shop opens at 08:00.`);
}

export function priceOfStock(materialId: string, dia: number, length: number, shape: 'round' | 'flat' = 'round') {
  const m = material(materialId);
  const vol = shape === 'round' ? Math.PI * (dia / 2) ** 2 * length : 25 * 5 * length;
  const kg = vol * 1e-9 * m.density;
  return Math.max(1, Math.round(kg * m.priceIndexPerKg * BASE_PER_KG * PACING * 10) / 10);
}

export const STOCK_CATALOG = [
  { materialId: 'steel-1018', dia: 25.4, length: 150 },
  { materialId: 'steel-1018', dia: 12.7, length: 150 },
  { materialId: 'steel-12l14', dia: 25.4, length: 150 },
  { materialId: 'al-6061', dia: 25.4, length: 150 },
  { materialId: 'al-6061', dia: 12.7, length: 150 },
  { materialId: 'brass-360', dia: 25.4, length: 100 },
  { materialId: 'bronze-932', dia: 25.4, length: 60 },
  { materialId: 'ss-304', dia: 25.4, length: 100 },
];

export const SHOP_ITEMS = [
  { id: 'mic-0-1', label: INSTRUMENTS['mic-0-1'].name, price: 60, kind: 'instrument' as const },
  { id: 'mic-25-50', label: INSTRUMENTS['mic-25-50'].name, price: 70, kind: 'instrument' as const },
  { id: 'tele-gauge', label: INSTRUMENTS['tele-gauge'].name, price: 30, kind: 'instrument' as const },
  { id: 'dti', label: INSTRUMENTS['dti'].name, price: 70, kind: 'instrument' as const },
  { id: 'carbide-rh', label: TOOLS['carbide-rh'].name, price: 12, kind: 'tool' as const },
  { id: 'tap', label: '1/2-10 Acme LH tap (for the cross-slide nut)', price: 40, kind: 'tap' as const },
];

/* ---------------- story (D18) ---------------- */

function storyCheck(g: GameState) {
  const f = g.flags;
  const done = (key: string) => g.jobs.some((j) => j.key === key && j.status === 'delivered');
  if (done('bracket1') && !f.offer5) {
    f.offer5 = true;
    g.jobs.push(keyJob('bracket5', g.day));
    note(g, 'Margin note, binder p.12', 'Five brackets? That’s a jig job. A bit of flat bar, your best layout, and the rest go quickly and identical.', 'jigs');
  }
  if (f.offer5 && !f.lathelisted && (g.jobs.some((j) => j.key === 'bracket5' && j.status !== 'offered'))) {
    f.lathelisted = true;
    g.listings.push({ id: 'lst-lathe', title: 'Old Southfield 9-inch lathe — seized, as is', price: 300, kind: 'lathe', condition: 'Seized. Stood in a barn for years. Three-jaw chuck, some tooling. Buyer collects.', day: g.day });
    note(g, 'Classifieds', 'New listing: “Old Southfield 9-inch lathe — seized, as is. 300.”');
  }
  if (f.lathefreed && f.firstCut && f.measured && !f.nutNote) {
    f.nutNote = true;
    note(g, 'Margin note, binder p.31', 'Cross-slide nut on this one is shot. Make a new one: bronze, 3/4 in body, tapped 1/2-10 Acme. You’ll have to make it on the same lathe.', 'backlash');
    if (!g.jobs.some((j) => j.key === 'spacers')) g.jobs.push(keyJob('spacers', g.day));
  }
  if (g.lathe.owned && !g.lathe.seized && g.day >= 3 && !g.jobs.some((j) => j.key === 'pin')) g.jobs.push(keyJob('pin', g.day));
  if (g.capability.bestTol <= 0.05 && g.capability.latheParts > 0 && !g.jobs.some((j) => j.key === 'bushing')) {
    g.jobs.push(keyJob('bushing', g.day));
    note(g, 'Spoke & Chain bikes', 'I mentioned your spacers to Lindqvist, the bike restorer. Expect a call.');
  }
}

/* ---------------- jobs ---------------- */

export function acceptJob(g: GameState, id: string) {
  const j = g.jobs.find((x) => x.id === id); if (!j) return;
  j.status = 'active';
  spend(g, 5);
  log(g, `Accepted: ${j.title} (${CUSTOMERS[j.customer].name}).`);
  storyCheck(g);
}
export function declineJob(g: GameState, id: string) {
  const j = g.jobs.find((x) => x.id === id); if (!j || j.key === 'bracket1') return;
  j.status = 'declined';
}

export function deliverJob(g: GameState, id: string, itemIds: string[]): string | null {
  const j = g.jobs.find((x) => x.id === id);
  if (!j || j.status !== 'active') return 'That job isn’t active.';
  if (itemIds.length < j.qty) return `They need ${j.qty}.`;
  let reports: PartReport[];
  if (j.kind === 'bracket') {
    const bs = itemIds.map((i) => g.brackets.find((b) => b.id === i)!).filter(Boolean);
    reports = bs.map(inspectBracket);
  } else {
    const ps = itemIds.map((i) => g.parts.find((p) => p.id === i)!).filter(Boolean);
    reports = ps.map((p) => inspectLathePart(p.wp, j));
  }
  const res = settle(j, reports, g.day, CUSTOMERS[j.customer].priorities);
  j.result = res;
  spend(g, 15);
  if (res.payPct === 0) {
    log(g, `${CUSTOMERS[j.customer].who} rejected the delivery: ${j.title}.`);
    g.rel[j.customer] += res.relDelta;
    return null; // parts come back for rework
  }
  j.status = 'delivered';
  g.cash += res.paid;
  g.stats.earned += res.paid;
  g.stats.jobsDone += 1;
  g.rel[j.customer] = Math.max(-100, Math.min(100, g.rel[j.customer] + res.relDelta));
  if (j.kind === 'bracket') g.brackets = g.brackets.filter((b) => !itemIds.includes(b.id));
  else {
    g.parts = g.parts.filter((p) => !itemIds.includes(p.id));
    g.capability.latheParts += itemIds.length;
    if (res.reports.every((r) => r.ok)) {
      const tightest = Math.min(...j.features.filter((f) => f.kind !== 'length').map((f) => Math.max(f.plus, f.minus)));
      g.capability.bestTol = Math.min(g.capability.bestTol, tightest);
    }
  }
  g.capability.delivered += 1;
  log(g, `Delivered ${j.title}: ${res.outcome}. Paid ${res.paid} ¤.`);
  storyCheck(g);
  return null;
}

/* ---------------- shop / market ---------------- */

export function buyStock(g: GameState, idx: number): string | null {
  const c = STOCK_CATALOG[idx];
  const price = priceOfStock(c.materialId, c.dia, c.length);
  if (g.cash < price) return 'Not enough cash.';
  g.cash -= price;
  const m = material(c.materialId);
  g.stock.push({ id: `stk-${g.day}-${g.minute}-${g.stock.length}-${idx}`, materialId: c.materialId, shape: 'round', dia: c.dia, length: c.length, label: `${m.name} Ø${(c.dia / 25.4).toFixed(c.dia === 25.4 ? 0 : 1)} in × ${c.length}` });
  log(g, `Bought ${m.name} bar for ${price} ¤.`);
  return null;
}

export function buyItem(g: GameState, id: string): string | null {
  const it = SHOP_ITEMS.find((s) => s.id === id); if (!it) return 'Unknown item';
  if (g.cash < it.price) return 'Not enough cash.';
  if (it.kind === 'instrument') { if (g.instruments.includes(id)) return 'Already owned.'; g.instruments.push(id); }
  if (it.kind === 'tool') { if (g.tools.includes(id)) return 'Already owned.'; g.tools.push(id); if (g.lathe.sim) g.lathe.sim.wear[id] = 0; }
  if (it.kind === 'tap') { if (g.hasTap) return 'Already owned.'; g.hasTap = true; }
  g.cash -= it.price;
  log(g, `Bought ${it.label} for ${it.price} ¤.`);
  return null;
}

export function buyListing(g: GameState, id: string): string | null {
  const l = g.listings.find((x) => x.id === id); if (!l) return null;
  if (g.cash < l.price) return `You need ${l.price} ¤.`;
  g.cash -= l.price;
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

/* ---------------- bench ---------------- */

export function doMeasureSample(g: GameState, tool: LayoutTool) {
  const r = rngFor(g, 'sample');
  const m = measureSample(tool, r);
  g.sample = { tool, spacing: m.spacing, text: m.text };
  spend(g, m.minutes);
  flagBinder(g, 'measuring');
}

export function doMakeBracket(g: GameState, plan: BracketPlan): { steps: string[] } | string {
  const flat = g.stock.find((s) => s.shape === 'flat');
  if (!flat || flat.length < 82) return 'Out of flat bar.';
  flat.length -= 82;
  const jig = plan.jigId ? g.jigs.find((j) => j.id === plan.jigId) ?? null : null;
  const r = rngFor(g, 'bracket');
  const id = `brk-${g.day}-${g.minute}-${g.brackets.length}`;
  const { bracket, minutes, steps } = makeBracket(plan, jig, r, id);
  if (jig) {
    jig.uses += 1;
    const saved = (plan.layout === 'rule' ? 9 : 13) + (plan.punch ? 1 : 0) - 0.5;
    jig.minutesSaved += saved;
  }
  g.brackets.push(bracket);
  spend(g, minutes);
  log(g, `Made a bracket${jig ? ' with the jig' : ''} (${minutes.toFixed(0)} min).`);
  flagBinder(g, 'layout');
  return { steps };
}

export function doMakeJig(g: GameState, plan: BracketPlan): string | null {
  const flat = g.stock.find((s) => s.shape === 'flat');
  if (!flat || flat.length < 100) return 'Out of flat bar.';
  flat.length -= 100;
  const r = rngFor(g, 'jig');
  const { jig, minutes } = makeJig(plan, r, `jig-${g.day}-${g.minute}`, g.day);
  g.jigs.push(jig);
  spend(g, minutes);
  log(g, `Made a drill jig (${minutes.toFixed(0)} min). First entry in the tooling ledger.`);
  return null;
}

export function scrapBracket(g: GameState, id: string) {
  g.brackets = g.brackets.filter((b) => b.id !== id);
  g.stats.scrap += 1;
}

/* ---------------- lathe ---------------- */

export function freeLathe(g: GameState) {
  if (!g.lathe.owned || !g.lathe.seized) return;
  g.lathe.seized = false;
  g.flags.lathefreed = true;
  spend(g, 150);
  log(g, 'Cleaned and oiled the ways, screws and oil cups; worked the carriage free. It runs!');
  note(g, 'Binder p.30', 'Now take a test cut on a piece of scrap. Touch off, take a couple of passes, measure. Then turn the cross-slide handle back and forth and watch the slide.', 'dials');
}

export function adjustGib(g: GameState) {
  if (!g.lathe.sim || g.lathe.gibAdjusted) return;
  g.lathe.sim.cond.gib = 0.78;
  g.lathe.gibAdjusted = true;
  spend(g, 35);
  log(g, 'Adjusted the cross-slide gib: the slide moves smoothly with a little drag now. (Restoration R2)');
  flagBinder(g, 'gibs');
}

export function makeCarriageStop(g: GameState): string | null {
  if (!g.lathe.sim || g.lathe.seized) return 'Free the lathe first.';
  if (g.carriageStop.made) return 'Already made.';
  const steel = g.stock.find((s) => s.materialId === 'steel-1018' && s.shape === 'round' && !s.wp && s.length >= 40);
  if (!steel) return 'Needs a short piece of mild steel round bar.';
  steel.length -= 35;
  g.carriageStop.made = true;
  g.lathe.sim.carriageStop = true;
  spend(g, 55);
  log(g, 'Made a carriage stop from steel offcut: repeatable shoulder and parting lengths. (Tooling ledger)');
  return null;
}

/** Lost-motion check: wind the cross-slide in and out and count divisions before the slide moves. */
export function checkBacklash(g: GameState): string {
  if (!g.lathe.sim) return '';
  spend(g, 3);
  const grads = g.lathe.sim.x.b / g.lathe.sim.x.mmPerGrad;
  g.flags.measured = true;
  g.flags.firstCut = g.flags.firstCut || false;
  storyCheck(g);
  return `The dial turns about ${Math.round(grads)} divisions (${(g.lathe.sim.x.b / 25.4).toFixed(3)} in) before the slide moves.`;
}

export function chuckStock(g: GameState, stockId: string, stickout: number): string | null {
  const sim = g.lathe.sim; if (!sim) return 'No lathe.';
  const s = g.stock.find((x) => x.id === stockId); if (!s) return 'No such stock.';
  if (s.shape !== 'round') return 'Only round bar goes in the three-jaw.';
  const r = apply(sim, s.wp ? { kind: 'chuck', wp: s.wp, stickout } : { kind: 'chuck', stickout, stock: { id: s.id, materialId: s.materialId, dia: s.dia, length: s.length } });
  g.lathe.sim = r.state;
  g.stock = g.stock.filter((x) => x.id !== stockId);
  g.flags.chuckedLength = s.length;
  g.flags.chuckedLabel = s.label;
  spend(g, r.timeCost / 60);
  return null;
}

export function unchuck(g: GameState) {
  const sim = g.lathe.sim; if (!sim?.wp) return;
  const wp = sim.wp;
  const m = material(wp.materialId);
  const len = wp.zEnd + wp.gripLength;
  const machined = wp.outer.pass.some((p) => p > 0) || wp.inner.r.some((r) => r > 0);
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
  for (const e of r.events) {
    if (e.type === 'cut') {
      g.lathe.spindleSeconds += e.summary.timeS;
      g.flags.firstCut = true;
      if (r.state.carriageStop && cmd.kind === 'feedZ') { g.carriageStop.uses += 1; g.carriageStop.minutesSaved += 1.5; }
      if (e.summary.chatter) flagBinder(g, 'chatter');
      if (e.summary.bue) flagBinder(g, 'bue');
      if (e.summary.workHardened) flagBinder(g, 'work-hardening');
      if (e.summary.soften) flagBinder(g, 'tool-wear');
    }
    if (e.type === 'parted') addPartedPiece(g, e.piece);
  }
  const minutes = r.timeCost / 60;
  spend(g, minutes);
  storyCheck(g);
  return { events: r.events, minutes };
}

export function addPartedPiece(g: GameState, piece: Workpiece) {
  const m = material(piece.materialId);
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

export function measureOnLathe(g: GameState, instrumentId: string, target: MeasureTarget, part?: PartItem): Reading | string {
  const wp = part ? part.wp : g.lathe.sim?.wp;
  if (!wp) return 'Nothing to measure.';
  if (!part && g.lathe.sim?.spindleOn) return 'Stop the spindle before you put an instrument on the work.';
  const inst = INSTRUMENTS[instrumentId];
  const r = rngFor(g, `measure:${instrumentId}`);
  const reading = measure(wp, inst, target, instrumentBias(g.seed, inst), r);
  g.readings.unshift(reading);
  if (g.readings.length > 30) g.readings.length = 30;
  spend(g, reading.timeMin);
  if (g.lathe.sim?.wp && !part) g.lathe.sim = apply(g.lathe.sim, { kind: 'wait', seconds: reading.timeMin * 60 }).state;
  if (!part) { g.flags.measured = true; storyCheck(g); }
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
  log(g, `Touched up ${TOOLS[toolId].name} on the bench grinder.`);
}

export function tapNut(g: GameState, partId: string): string | null {
  const p = g.parts.find((x) => x.id === partId); if (!p) return null;
  if (!g.hasTap) return 'You need the 1/2-10 Acme tap (buy it), or single-point the thread (not in this build).';
  if (p.tapped) return 'Already tapped.';
  const fit = evaluateNut(p.wp);
  spend(g, 25);
  if (fit.bore > 0 && fit.bore < 10.25) {
    g.parts = g.parts.filter((x) => x.id !== partId);
    g.stats.scrap += 1;
    g.cash -= 15;
    log(g, 'The tap bound in the undersize bore and snapped. Nut scrapped; a new tap cost 15 ¤.');
    return 'The tap bound in the undersize hole and snapped — nut scrapped. Bore it to tap-drill size first (10.25–10.65 mm).';
  }
  if (fit.bore <= 0) return 'There’s no hole to tap.';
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
  const before = g.lathe.sim.x.b;
  g.lathe.sim.cond.backlashX = fit.backlashMm;
  const x = g.lathe.sim.x;
  g.lathe.sim.x = { ...x, b: fit.backlashMm, p: x.s, pZero: x.pZero };
  g.lathe.nutInstalled = true;
  g.parts = g.parts.filter((x2) => x2.id !== partId);
  log(g, `Installed the new cross-slide nut. Backlash ${(before / 25.4).toFixed(3)} in → ${(fit.backlashMm / 25.4).toFixed(3)} in. (Restoration R1)`);
  flagBinder(g, 'backlash');
  return { fit };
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

export function scrapPart(g: GameState, partId: string) {
  g.parts = g.parts.filter((p) => p.id !== partId);
  g.stats.scrap += 1;
}

export function flagBinder(g: GameState, id: string) {
  if (!g.binderSeen.includes(id)) g.binderSeen.push(id);
}

export const latheDef = SOUTHFIELD_9;
