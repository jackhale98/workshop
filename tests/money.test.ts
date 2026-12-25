/** Money, credit, selling, and what customers make of you: there's always a way on (D6). */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { askForMore, canSlate, dropJob, emptyScrapBin, itemWorth, paySlate, relEffect, RENT_SLATE, sellItem, sellStock, stockWorth } from '../src/game/money';
import { bandRatio, keyJob, settle, type PartReport } from '../src/game/jobs';
import { makeRoundStock } from '../src/sim/workpiece';
import { envelope, migrate } from '../src/persistence/save';
import { quickBar } from '../src/game/state';

const steelIdx = G.STOCK_CATALOG.findIndex((c) => c.materialId === 'steel-1018' && c.dia > 25 && !c.shape);
const tray = (g: G.GameState, dia: number, len: number, materialId = 'steel-1018') => {
  const wp = makeRoundStock({ id: `p${g.parts.length}`, materialId, dia, stickout: len, gripLength: 0, chuckE: 0, setup: 1 });
  g.parts.push({ id: wp.id, label: 'part', materialId, wp, madeDay: g.day, tapped: false });
  return wp.id;
};
const report = (o: Partial<PartReport>): PartReport => ({ partId: 'p', checks: [{ label: 'Ø', spec: '', actual: '', ok: true }], ok: true, worstRatio: 0.8, finish: null, ...o });

describe('bills and the slate', () => {
  it('rent it can’t cover goes on the slate, cash stays at nought, and the slate stops growing', () => {
    const g = G.newGame('broke'); g.cash = 10;
    for (let d = 0; d < 60; d++) { G.endDay(g); expect(g.cash).toBeGreaterThanOrEqual(0); }
    expect(g.owed).toBeGreaterThan(0);
    expect(g.owed).toBeLessThanOrEqual(RENT_SLATE + G.RENT);
  });

  it('with nothing left there’s still a bar of mild steel to be had, and half of what’s earned pays it off', () => {
    const g = G.newGame('credit'); g.cash = 0; g.owed = 280; g.stock = [];
    expect(canSlate(g, steelIdx)).toBe(true);
    expect(G.buyStock(g, steelIdx)).toBeNull();
    expect(g.stock).toHaveLength(1);
    expect(g.cash).toBe(0);
    const owed = g.owed;
    const j = { ...keyJob('hingepin', 1), status: 'active' as const, pay: 60 };
    g.jobs = [j];
    const f = j.features.find((x) => x.kind === 'od')!, L = j.features.find((x) => x.kind === 'length')!.nominal;
    expect(G.deliverJob(g, j.id, [tray(g, (f as { nominal: number }).nominal - 0.02, L)])).toBeNull();
    expect(g.owed).toBeCloseTo(owed - g.jobs[0].result!.paid / 2, 1);
    expect(g.cash).toBeCloseTo(g.jobs[0].result!.paid / 2, 1);
    expect(paySlate(g)).toBeNull();
    expect(g.cash).toBe(0);
  });

  it('an old save in the red comes in with the debt on the slate', () => {
    const g = structuredClone(G.newGame('red')) as unknown as Record<string, unknown>;
    g.version = 11; g.cash = -57.5; delete g.owed; delete g.today;
    const m = migrate({ ...envelope(G.newGame('red')), saveVersion: 11, game: g } as never).game;
    expect(m.cash).toBe(0); expect(m.owed).toBe(57.5); expect(m.version).toBe(G.SAVE_VERSION);
  });
});

describe('selling', () => {
  it('bar and tools sell for less than they cost; what’s in use doesn’t', () => {
    const g = G.newGame('sell'); g.cash = 500; g.stock = [];
    G.buyStock(g, steelIdx);
    const c0 = g.cash, paid = 500 - c0, s = g.stock[0];
    expect(stockWorth(g, s)).toBeLessThan(paid / 2 + 0.5);
    expect(sellStock(g, s.id)).toBeNull();
    expect(g.stock).toHaveLength(0);
    expect(g.cash).toBeGreaterThan(c0);
    G.buyItem(g, 'fourjaw');
    const c1 = g.cash;
    expect(sellItem(g, 'fourjaw')).toBeNull();
    expect(g.hasFourJaw).toBe(false);
    expect(g.cash - c1).toBe(itemWorth(g, 'fourjaw'));
    expect(sellItem(g, 'fourjaw')).toMatch(/don’t own/);
  });

  it('scrap comes back out of the bin until the collector’s been', () => {
    const g = G.newGame('scrap'); const id = tray(g, 20, 40);
    G.scrapPart(g, id);
    expect(g.parts).toHaveLength(0); expect(g.stats.scrap).toBe(1);
    expect(G.unscrapPart(g, id)).toBeNull();
    expect(g.parts).toHaveLength(1); expect(g.stats.scrap).toBe(0);
    G.scrapPart(g, id);
    const c = g.cash; emptyScrapBin(g);
    expect(g.cash).toBeGreaterThan(c);
    expect(G.unscrapPart(g, id)).toMatch(/collected/);
  });
});

describe('jobs that matter to the story', () => {
  it('come round again after being turned down, and their days run from when they’re taken on', () => {
    const g = G.newGame('again'); G.freeLathe(g);
    const j = keyJob('spacers', g.day), days = j.deadlineDay - j.offeredDay;
    g.jobs.push(j);
    G.declineJob(g, j.id);
    for (let d = 0; d < G.ASK_AGAIN; d++) { expect(j.status).toBe('declined'); G.endDay(g); }
    expect(j.status).toBe('offered');
    for (let d = 0; d < 9; d++) G.endDay(g);
    expect(j.status).toBe('offered');
    G.acceptJob(g, j.id);
    expect(j.deadlineDay).toBe(g.day + days);
    const rel = g.rel[j.customer];
    expect(dropJob(g, j.id)).toBeNull();
    expect(g.rel[j.customer]).toBe(rel - 2);
    for (let d = 0; d < G.ASK_AGAIN; d++) G.endDay(g);
    expect(j.status).toBe('offered');
  });

  it('an old save with one declined for good gets it back', () => {
    const g = G.newGame('rescue'); g.day = 20;
    g.jobs.push({ ...keyJob('spacers', 3), status: 'declined' });
    G.endDay(g);
    expect(g.jobs.find((j) => j.key === 'spacers')!.status).toBe('offered');
  });
});

describe('inspection and pay', () => {
  it('a size is judged from the middle of its band', () => {
    expect(bandRatio(-0.05, 0, 0.1)).toBeCloseTo(0, 9);
    expect(bandRatio(0, 0, 0.1)).toBeCloseTo(1, 9);
    expect(bandRatio(-0.1, 0, 0.1)).toBeCloseTo(1, 9);
    expect(bandRatio(0.005, 0, 0.1)).toBeCloseTo(1.1, 9);
    expect(bandRatio(0.05, 0.1, 0, true)).toBeCloseTo(0.5, 9);
  });

  it('a hair out is a grumble, further out costs more, and miles out comes back', () => {
    const j = { ...keyJob('hingepin', 1), pay: 100 };
    const out = (r: number, marginal: boolean) => settle(j, [report({ ok: false, worstRatio: r, checks: [{ label: 'Ø', spec: '', actual: '', ok: false, marginal }] })], 1, []);
    expect(out(1.1, true).payPct).toBe(0.85);
    expect(out(1.6, false).payPct).toBe(0.6);
    expect(out(3, false).payPct).toBe(0);
  });

  it('a finish bonus wants a surface that was turned, and turned well', () => {
    const j = { ...keyJob('hingepin', 1), pay: 100 };
    expect(settle(j, [report({ finish: null })], 1, ['finish']).payPct).toBe(1);
    expect(settle(j, [report({ finish: 3 })], 1, ['finish']).payPct).toBe(1);
    expect(settle(j, [report({ finish: 1.2 })], 1, ['finish']).payPct).toBeGreaterThan(1);
  });

  it('being weeks late is bad, not the end of a friendship', () => {
    const j = { ...keyJob('hingepin', 1), pay: 100 };
    const r = settle(j, [report({})], j.deadlineDay + 40, ['speed']);
    expect(r.relDelta).toBeGreaterThanOrEqual(-12);
    expect(r.outcome).toMatch(/40 days late/);
  });
});

describe('customers remember', () => {
  it('good terms pay more and give longer; bad ones fade', () => {
    const g = G.newGame('rel');
    g.rel.bikeshop = 80; g.rel.makerspace = -80;
    expect(relEffect(g, 'bikeshop').pay).toBeGreaterThan(1.1);
    expect(relEffect(g, 'makerspace').pay).toBeLessThan(0.9);
    expect(relEffect(g, 'makerspace').calls).toBeLessThan(relEffect(g, 'bikeshop').calls / 5);
    for (let d = 0; d < 30; d++) G.endDay(g);
    expect(g.rel.makerspace).toBe(-50);
    expect(g.rel.bikeshop).toBe(80);
  });

  it('asking for more works sometimes, once per job, and not on jobs at a set price', () => {
    let yes = 0, no = 0;
    for (let k = 0; k < 60; k++) {
      const g = G.newGame(`ask-${k}`); G.freeLathe(g); G.endDay(g);
      const j = g.jobs.find((x) => x.status === 'offered' && !x.key)!, pay = j.pay;
      askForMore(g, j.id, 10);
      if (j.pay > pay) yes++; else no++;
      expect(askForMore(g, j.id, 10)).toMatch(/once/);
      expect(askForMore(g, 'hingepin', 10)).toMatch(/isn’t up/);
    }
    expect(yes).toBeGreaterThan(20); expect(no).toBeGreaterThan(5);
  });
});

describe('the clock', () => {
  it('a job that runs past closing carries on next morning, with the spindle stopped overnight', () => {
    const g = G.newGame('late'); G.freeLathe(g);
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    g.minute = G.MAX_MINUTES - 10;
    G.spend(g, 40);
    expect(g.day).toBe(2);
    expect(g.minute).toBeCloseTo(30, 6);
    expect(g.lathe.sim!.spindleOn).toBe(false);
    expect(g.lastDay!.late).toBe(true);
  });

  it('the morning card says what came in and went out', () => {
    const g = G.newGame('card'); G.freeLathe(g);
    G.buyItem(g, 'tap'); const spent = 250 - g.cash;
    G.endDay(g);
    expect(g.lastDay).toMatchObject({ day: 1, late: false });
    expect(g.lastDay!.tally.bought).toBeCloseTo(spent, 6);
    expect(g.lastDay!.offers.length).toBeGreaterThan(0);
    expect(g.today.bought).toBe(0);
  });
});

describe('knocked-up tooling', () => {
  it('comes out of a bar that’s big enough, and leaves the ½ in bar for the stud', () => {
    const g = G.newGame('quick'); G.freeLathe(g);
    expect(quickBar(g, 'carriage-stop')!.dia).toBeGreaterThan(24);
    expect(quickBar(g, 'edge-finder')!.dia).toBeGreaterThan(24);
    const bar = quickBar(g, 'carriage-stop')!, L = bar.length;
    expect(G.makeToolingQuick(g, 'carriage-stop')).toBeNull();
    expect(bar.length).toBeLessThan(L);
    expect(bar.label).toContain(`${Math.round(bar.length)} mm`);
    g.stock = [{ ...G.STUD_BAR }];
    expect(G.makeToolingQuick(g, 'bar-stop')).toMatch(/Ø15 or bigger/);
  });
});
