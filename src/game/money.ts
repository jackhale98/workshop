/**
 * game/money — what comes in and goes out (ECONOMY §4–§6): bills and the slate, selling things back, asking a
 * customer for more, what being on good terms is worth, and the day's takings.
 *
 * Nobody goes bankrupt here (D6). A bill the till can't cover goes on the slate and comes out of later jobs, half
 * of each payment at most; there's always a bar of mild steel to be had on credit; and anything can be sold.
 */
import { SHOP_ITEMS, STOCK_CATALOG, itemPrice, log, priceOfStock, rngFor, spend, stockPrice, type GameState, type PartItem, type StockItem } from './state';
import { customerOf } from './variant';
import type { CustomerId, Job } from './jobs';
import { next } from '../core/rng';

/* ---------------- the till and the slate ---------------- */

export interface DayTally { earned: number; sold: number; bought: number; bills: [string, number][]; delivered: string[]; slate: number }
export const newTally = (): DayTally => ({ earned: 0, sold: 0, bought: 0, bills: [], delivered: [], slate: 0 });

const cents = (v: number) => Math.round(v * 100) / 100;
const tally = (g: GameState) => (g.today ??= newTally());

/** The landlord lets rent run up to here, then waits for some of it before adding more. [BAL] */
export const RENT_SLATE = 200;
/** The metal merchant's credit, on top. [BAL] */
export const SLATE_LIMIT = 300;

/** Money in from a job. Half of it, at most, goes to whatever's on the slate. */
export function earn(g: GameState, amount: number) {
  g.cash = cents(g.cash + amount);
  tally(g).earned += amount;
  const back = Math.min(g.owed ?? 0, cents(amount / 2));
  if (back > 0) {
    g.cash = cents(g.cash - back); g.owed = cents((g.owed ?? 0) - back);
    tally(g).slate -= back;
    log(g, `${back.toFixed(2)} ¤ went to the slate${g.owed > 0 ? `: ${g.owed.toFixed(2)} ¤ still on it.` : ', and that’s it cleared.'}`);
  }
}

/** Something bought. */
export function pay(g: GameState, amount: number) { g.cash = cents(g.cash - amount); tally(g).bought += amount; }

/** A bill that comes whether or not there's money for it: what the till can't cover goes on the slate. */
export function bill(g: GameState, label: string, amount: number, opts: { rent?: boolean } = {}) {
  if (amount <= 0 || g.free) return;
  if (g.cash >= amount) { g.cash = cents(g.cash - amount); tally(g).bills.push([label, amount]); log(g, `${label}: ${+amount.toFixed(2)} ¤.`); return; }
  if (opts.rent && (g.owed ?? 0) >= RENT_SLATE) { log(g, `${label}: the landlord will wait for the last lot before asking for more.`); return; }
  g.owed = cents((g.owed ?? 0) + amount);
  tally(g).slate += amount;
  tally(g).bills.push([`${label} (on the slate)`, amount]);
  log(g, `${label}: ${+amount.toFixed(2)} ¤, put on the slate. It comes out of the next jobs, a bit at a time.`);
}

/** Pay the slate down now. */
export function paySlate(g: GameState): string | null {
  const back = Math.min(g.owed ?? 0, Math.max(0, g.cash)); if (back <= 0) return 'Nothing to pay it with.';
  g.cash = cents(g.cash - back); g.owed = cents(g.owed! - back);
  tally(g).slate -= back;
  log(g, `Paid ${back.toFixed(2)} ¤ off the slate.`);
  return null;
}

/** A bar the shop can still turn something from: plain mild steel, long enough to chuck and part off. */
const hasSteel = (g: GameState) => g.stock.some((s) => s.materialId === 'steel-1018' && s.shape === 'round' && !s.wp && s.length >= 60)
  || (!!g.lathe.sim?.wp && !g.lathe.sim.wp.origin && g.lathe.sim.wp.materialId === 'steel-1018');

/**
 * Whether the merchant will put this bar on the slate when the till's short: mild steel, or what a job on the
 * bench is made of, up to a limit. Mild steel is always to be had if there's none left, so there's always work to do.
 */
export function canSlate(g: GameState, idx: number): boolean {
  const c = STOCK_CATALOG[idx], price = stockPrice(g, idx);
  if (g.cash >= price) return false;
  const mild = c.materialId === 'steel-1018' && c.dia <= 26;
  if (mild && !('shape' in c) && !hasSteel(g)) return true;
  return (mild || g.jobs.some((j) => j.status === 'active' && j.materialId === c.materialId)) && (g.owed ?? 0) + price <= SLATE_LIMIT;
}
export function putOnSlate(g: GameState, price: number) { g.owed = cents((g.owed ?? 0) + price); tally(g).slate += price; }

/* ---------------- selling ---------------- */

/** What the merchant gives for bar: 40 % of its price clean, 20 % once it's been cut about. */
export const stockWorth = (g: GameState, s: StockItem) => cents(priceOfStock(s.materialId, s.dia, s.length, s.shape, s.thick) * (g.metal ?? 1) * (s.wp ? 0.2 : 0.4));
export function sellStock(g: GameState, id: string): string | null {
  const s = g.stock.find((x) => x.id === id); if (!s) return 'It isn’t on the rack.';
  const v = stockWorth(g, s);
  g.stock = g.stock.filter((x) => x !== s);
  g.cash = cents(g.cash + v); tally(g).sold += v;
  log(g, `Sold ${s.label} back for ${v.toFixed(2)} ¤.`);
  return null;
}

/** A part's weight in metal, as scrap. */
export function scrapWorth(g: GameState, p: PartItem) {
  const { wp } = p;
  if (wp.block) return cents(priceOfStock(p.materialId, wp.block.w, wp.zEnd, 'flat', wp.block.t) * (g.metal ?? 1) * 0.2);
  let v = 0;
  for (let i = 0; i < wp.n; i++) v += wp.outer.r[i] ** 2 - wp.inner.r[i] ** 2;
  const mean = 2 * Math.sqrt(Math.max(v / Math.max(wp.n, 1), 0));
  return cents(priceOfStock(p.materialId, mean, wp.zEnd, 'round', undefined, 0) * (g.metal ?? 1) * 0.2);
}
/** In the scrap bin: it can come back out until the bin's emptied at the end of the day. */
export function scrapPart(g: GameState, partId: string) {
  const p = g.parts.find((x) => x.id === partId); if (!p) return;
  g.parts = g.parts.filter((x) => x !== p);
  g.scrapBin = [p, ...(g.scrapBin ?? [])];
  g.stats.scrap += 1;
}
export function unscrapPart(g: GameState, partId: string): string | null {
  const p = g.scrapBin?.find((x) => x.id === partId); if (!p) return 'The scrap’s been collected.';
  g.scrapBin = g.scrapBin!.filter((x) => x !== p);
  g.parts.push(p);
  g.stats.scrap = Math.max(0, g.stats.scrap - 1);
  return null;
}
export function emptyScrapBin(g: GameState) {
  const bin = g.scrapBin ?? []; if (!bin.length) return;
  const v = cents(bin.reduce((a, p) => a + scrapWorth(g, p), 0));
  g.scrapBin = [];
  g.cash = cents(g.cash + v); tally(g).sold += v;
  log(g, `The scrap collector took ${bin.length} piece${bin.length > 1 ? 's' : ''}: ${v.toFixed(2)} ¤.`);
}

type ShopItem = (typeof SHOP_ITEMS)[number];
export const ownsItem = (g: GameState, it: ShopItem) => it.kind === 'blank' ? false : it.kind === 'instrument' ? g.instruments.includes(it.id) : it.kind === 'tool' ? g.tools.includes(it.id)
  : it.kind === 'fourjaw' ? !!g.hasFourJaw : it.kind === 'vslide' ? !!g.hasVSlide : it.kind === 'kit' ? !!g.kit?.includes(it.id) : it.kind === 'mill' ? !!g.hasMill : g.hasTap;
export const itemWorth = (g: GameState, id: string) => Math.max(1, Math.round(itemPrice(g, id) * 0.5));
/** Why something can't be sold just now, or null if it can. */
export function whyNotSell(g: GameState, id: string): string | null {
  const it = SHOP_ITEMS.find((s) => s.id === id); if (!it || !ownsItem(g, it)) return 'You don’t own one.';
  const busy = !!(g.mills?.vslide?.item || g.mills?.mill?.item);
  if (it.kind === 'mill') return 'Too big to sell on: the mill stays.';
  if (it.kind === 'tool' && g.lathe.sim?.toolId === id) return 'It’s in the toolpost.';
  if (it.kind === 'fourjaw' && g.lathe.sim?.chuckKind === 'four') return 'It’s on the lathe.';
  if (it.kind === 'vslide' && (g.mills?.vslide || g.gear?.cutting)) return 'It’s bolted to the lathe.';
  if (it.kind === 'kit' && busy) return 'There’s work in the vise.';
  if (id === 'edgefinder' && g.tooling['edge-finder'].made) return 'You made that one: it’s staying.';
  return null;
}
export function sellItem(g: GameState, id: string): string | null {
  const no = whyNotSell(g, id); if (no) return no;
  const it = SHOP_ITEMS.find((s) => s.id === id)!;
  if (it.kind === 'instrument') g.instruments = g.instruments.filter((x) => x !== id);
  if (it.kind === 'tool') g.tools = g.tools.filter((x) => x !== id);
  if (it.kind === 'tap') g.hasTap = false;
  if (it.kind === 'vslide') g.hasVSlide = false;
  if (it.kind === 'fourjaw') g.hasFourJaw = false;
  if (it.kind === 'kit') g.kit = g.kit!.filter((x) => x !== id);
  const v = itemWorth(g, id);
  g.cash = cents(g.cash + v); tally(g).sold += v;
  log(g, `Sold ${it.label} for ${v} ¤.`);
  return null;
}

/* ---------------- customers: what being on good terms is worth ---------------- */

/** −1 (won't forget it) to +1 (wouldn't go anywhere else). */
const terms = (g: Pick<GameState, 'rel'>, c: CustomerId) => Math.max(-1, Math.min(1, (g.rel[c] ?? 0) / 100));
export const changeRel = (g: GameState, c: CustomerId, by: number) => { g.rel[c] = Math.max(-100, Math.min(100, (g.rel[c] ?? 0) + by)); };

/** How a customer's opinion of the shop shows: × their pay, days' grace on a deadline, × how often they call. [BAL] */
export function relEffect(g: Pick<GameState, 'rel'>, c: CustomerId) {
  const t = terms(g, c);
  return { pay: 1 + 0.15 * t, days: t >= 0.6 ? 2 : t >= 0.25 ? 1 : t <= -0.3 ? -1 : 0, calls: t <= -0.6 ? 0.1 : 1 + 0.8 * t };
}
export function relWords(g: Pick<GameState, 'rel'>, c: CustomerId): string {
  const t = terms(g, c);
  if (t >= 0.6) return 'Trusts you: calls often, pays up to 15% more, in no hurry';
  if (t >= 0.25) return 'Likes your work: calls more, pays a bit more, an extra day';
  if (t > -0.3) return t < 0 ? 'Not sure about you yet' : 'On ordinary terms';
  if (t > -0.6) return 'Wary: calls less, pays less, wants it sooner';
  return 'Hardly calls any more. It fades with time';
}

/** Ask for more than was offered. Once per job; key jobs are at a set price. */
export function askForMore(g: GameState, id: string, pct: number): string {
  const j = g.jobs.find((x) => x.id === id);
  if (!j || j.status !== 'offered' || j.key) return 'The price isn’t up for discussion.';
  if (j.asked) return 'You’ve asked once already.';
  const c = customerOf(g, j.customer), odds = askOdds(g, j, pct);
  j.asked = pct;
  if (next(rngFor(g, `ask:${id}`)) < odds) {
    j.pay = Math.round(j.pay * (1 + pct / 100));
    log(g, `Asked ${c.who.toLowerCase()} for ${pct}% more on ${j.title}: agreed, ${j.pay} ¤.`);
    return `${c.who} agreed: ${j.pay} ¤.`;
  }
  changeRel(g, j.customer, -1);
  if (pct >= 25 && next(rngFor(g, `walk:${id}`)) < 0.5) {
    j.status = 'declined';
    log(g, `Asked ${c.who.toLowerCase()} for ${pct}% more on ${j.title}: they’ve gone elsewhere.`);
    return `${c.who} went elsewhere.`;
  }
  log(g, `Asked ${c.who.toLowerCase()} for ${pct}% more on ${j.title}: no. The first price stands.`);
  return `${c.who} said no. ${j.pay} ¤ still stands.`;
}
/** The chance they'll say yes: better on good terms, for hard work, and from someone who isn't counting pennies. */
export function askOdds(g: GameState, j: Job, pct: number): number {
  const c = customerOf(g, j.customer);
  const tough = j.gen?.tier === 'far' ? 0.15 : j.gen?.tier === 'past' ? 0.08 : 0;
  return Math.max(0.05, Math.min(0.95, 0.85 - pct * 0.016 + 0.35 * terms(g, j.customer) + tough - (c.priorities.includes('cost') ? 0.15 : 0)));
}
export const oddsWords = (p: number) => (p >= 0.75 ? 'likely' : p >= 0.5 ? 'better than even' : p >= 0.3 ? 'a long shot' : 'unlikely');

/** Hand a job back unfinished. A key job comes round again. */
export function dropJob(g: GameState, id: string): string | null {
  const j = g.jobs.find((x) => x.id === id);
  if (!j || j.status !== 'active') return 'That job isn’t in hand.';
  if (j.key === 'hingepin') return 'It’s only a hinge pin, and it’s the neighbour. See it through.';
  const by = j.key ? -2 : -6;
  j.status = 'declined'; j.declinedDay = g.day; j.dropped = true;
  changeRel(g, j.customer, by);
  spend(g, 5);
  log(g, `Gave ${j.title} back to ${customerOf(g, j.customer).name}.${j.key ? ' They’ll ask again.' : ''}`);
  return null;
}
