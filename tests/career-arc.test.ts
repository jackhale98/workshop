/**
 * The first arc, played as a diligent player would, to check the story gates, money and days (balancing
 * pass). Machining itself is covered by the other tests; here a part that meets a drawing is made
 * directly (idealPart) and the time it takes is booked as 1.5× the job's reference hours.
 */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import type { Job } from '../src/game/jobs';
import { makeRoundStock } from '../src/sim/workpiece';

/** A part right in the middle of every tolerance on the drawing. */
function idealPart(g: G.GameState, job: Job, k = 0): string {
  const od = job.features.find((f) => f.kind === 'od') as { nominal: number; plus: number; minus: number } | undefined;
  const id = job.features.find((f) => f.kind === 'id') as { nominal: number; plus: number; minus: number } | undefined;
  const len = job.features.find((f) => f.kind === 'length') as { nominal: number; plus: number; minus: number } | undefined;
  const L = len ? len.nominal + (len.plus - len.minus) / 2 : 20;
  const D = od ? od.nominal + (od.plus - od.minus) / 2 : 20;
  const wp = makeRoundStock({ id: `ideal-${job.id}-${k}`, materialId: job.materialId, dia: D, stickout: L, gripLength: 0, chuckE: 0, setup: 1 });
  if (id) { const b = (id.nominal + (id.plus - id.minus) / 2) / 2; for (let i = 0; i < wp.n; i++) wp.inner.r[i] = b; }
  // a stepped part: each diameter over its span (measured from the end)
  for (const f of job.features) if (f.kind === 'od' && f.span) {
    const d = f.nominal + (f.plus - f.minus) / 2;
    for (let i = 0; i < wp.n; i++) { const sEnd = L - (i + 0.5) * 0.05; if (sEnd >= f.span[0] && sEnd <= f.span[1]) wp.outer.r[i] = d / 2; }
  }
  for (let i = 0; i < wp.n; i++) { wp.outer.pass[i] = 1; wp.outer.ra[i] = 1.2; }
  g.parts.push({ id: wp.id, label: job.title, materialId: job.materialId, wp, madeDay: g.day, tapped: false });
  return wp.id;
}

interface Tick { day: number; cash: number; event: string }

function play(seed: string, varied = false) {
  const g = G.newGame(seed, { varied });
  const trail: Tick[] = [];
  const mark = (event: string) => trail.push({ day: g.day, cash: Math.round(g.cash), event });
  const minCash = () => Math.min(...trail.map((t) => t.cash));
  const work = (hours: number) => G.spend(g, hours * 60);
  const doJob = (job: Job) => {
    if (job.status === 'offered') G.acceptJob(g, job.id);
    work(job.refHours * 1.5);
    const ids = Array.from({ length: job.qty }, (_, k) => idealPart(g, job, k));
    expect(G.deliverJob(g, job.id, ids)).toBeNull();
    mark(`delivered ${job.title} (${job.result!.outcome}, ${job.result!.paid} ¤)`);
  };
  const key = (k: string) => g.jobs.find((j) => j.key === k);
  /** a day of template work: take what's on offer, as time allows */
  const templateDay = () => {
    for (const j of g.jobs.filter((x) => x.status === 'offered' && !x.key && !x.features.some((f) => f.kind === 'keyway' || f.kind === 'flat' || f.kind === 'xhole' || f.kind === 'flats' || f.kind === 'holes'))) { if (g.minute + j.refHours * 90 < G.DAY_MINUTES) doJob(j); }
    G.endDay(g);
  };

  // day 1: the guided job
  mark('start');
  G.acceptJob(g, key('hingepin')!.id);
  G.freeLathe(g);
  G.chuckStock(g, 'stk-steel-2', 62);
  G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
  G.latheCmd(g, { kind: 'jogZ', delta: -6 }); G.latheCmd(g, { kind: 'touchOff', axis: 'x' }); G.latheCmd(g, { kind: 'jogZ', delta: 9 });
  G.latheCmd(g, { kind: 'dial', axis: 'x', grads: 10 }); G.latheCmd(g, { kind: 'feedZ', to: -20 }); // a first cut
  G.latheCmd(g, { kind: 'spindle', rpm: 450, on: false });
  G.measureOnLathe(g, 'calipers', { kind: 'od', s: 5 });
  G.unchuck(g);
  doJob(key('hingepin')!);
  G.checkBacklash(g);
  expect({ freed: g.flags.lathefreed, cut: g.flags.firstCut, measured: g.flags.measured, note: g.flags.nutNote }).toEqual({ freed: true, cut: true, measured: true, note: true }); // R1 is on the board
  expect(key('spacers')).toBeTruthy();
  mark('R1 note + spacers offered');

  // R1: the tap, the bronze, the nut
  expect(G.buyItem(g, 'tap')).toBeNull(); mark('bought the tap');
  work(2.5);
  const nut = makeRoundStock({ id: 'nut', materialId: 'bronze-932', dia: 19.03, stickout: 25.1, gripLength: 0, chuckE: 0, setup: 1 });
  for (let i = 0; i < nut.n; i++) nut.inner.r[i] = 10.4 / 2;
  g.parts.push({ id: 'nut', label: 'nut', materialId: 'bronze-932', wp: nut, madeDay: g.day, tapped: true });
  expect(typeof G.installNut(g, 'nut')).not.toBe('string');
  mark('R1 installed');

  // the spacers, with the stops
  G.endDay(g);
  expect(G.buyStock(g, G.STOCK_CATALOG.findIndex((c) => c.materialId === 'al-6061' && c.dia === 25.4))).toBeNull();
  G.makeCarriageStop(g);
  work(1);
  doJob(key('spacers')!);
  expect(key('bushing')).toBeTruthy();                        // precision work unlocked by in-spec ±0.05
  mark('bushing offered');

  // R3 (the threading guide is tested on its own): the stud goes in
  templateDay();
  work(2); g.lathe.tailLocked = true; G.endDay(g);
  mark('R3 stud fitted');
  expect(key('eccentric')).toBeTruthy();
  mark('eccentric offered');

  // the bushing wants a micrometer
  expect(G.buyItem(g, 'mic-0-1')).toBeNull(); mark('bought the micrometer');
  doJob(key('bushing')!);
  if (key('pin')?.status === 'offered') doJob(key('pin')!);
  templateDay();

  // the four-jaw and the indicator for the eccentric
  const need = G.SHOP_ITEMS.find((i) => i.id === 'fourjaw')!.price + G.SHOP_ITEMS.find((i) => i.id === 'dial-ind')!.price;
  let waited = 0;
  while (g.cash < need + G.RENT && waited < 10) { templateDay(); waited++; }
  expect(G.buyItem(g, 'fourjaw')).toBeNull();
  expect(G.buyItem(g, 'dial-ind')).toBeNull();
  mark(`bought the four-jaw and indicator after ${waited} more day(s) of template work`);

  // R3 (covered by the threading tests), then the four-jaw work (covered by the four-jaw tests): booked, paid
  g.lathe.tailLocked = true; g.lathe.sim!.cond.tailLocks = true; work(3); mark('R3: clamp stud fitted');
  for (const k of ['block', 'eccentric']) {
    const j = key(k)!; G.acceptJob(g, j.id); work(j.refHours * 1.5);
    j.status = 'delivered'; g.cash += j.pay; mark(`delivered ${j.title} (four-jaw, ${j.pay} ¤)`);
  }
  G.endDay(g);
  // the long axle: R4 first, then the job
  expect(key('axle')).toBeTruthy();
  work(2); g.lathe.sim!.cond.tailOff = 0.005; g.lathe.tailAligned = true; mark('R4: tailstock lined up by test cut');
  expect(G.buyStock(g, G.STOCK_CATALOG.findIndex((c) => Math.abs(c.dia - 15.875) < 0.01))).toBeNull();
  doJob(key('axle')!);
  // the magneto shaft between centres
  expect(key('shaft')).toBeTruthy();
  expect(G.buyStock(g, G.STOCK_CATALOG.findIndex((c) => Math.abs(c.dia - 15.875) < 0.01))).toBeNull();
  doJob(key('shaft')!);
  expect(key('shaft')!.result!.reports[0].ok).toBe(true);
  templateDay();

  // the finale: the 127 gear (each step is covered by tests/gear.test.ts; here it's the time and money)
  expect(g.flags.metricStory).toBe(true);
  expect(key('mbolt')).toBeTruthy();
  G.startGearProject(g, '127');
  expect(G.buyStock(g, G.STOCK_CATALOG.findIndex((c) => c.materialId === 'al-6061' && c.dia === 150))).toBeNull();
  G.latheCmd(g, { kind: 'gears', tpi: 40 });
  expect(G.beginPlate(g)).toBeNull();
  let at = 0;
  for (let i = 0; i < 5; i++) { const w = Math.round(i * (500 / 127) * 10) / 10; G.leadscrewMoves(g, [w - at]); at = w; G.drillPlateHole(g, 0); }
  G.carryOnRing(g, 0); mark('dividing plate drilled');
  G.endDay(g);
  expect(G.buyStock(g, G.STOCK_CATALOG.findIndex((c) => c.dia === 170))).toBeNull();
  work(3); g.stock.pop();
  const blank = makeRoundStock({ id: 'blank127', materialId: 'steel-1018', dia: 163.83, stickout: 12.7, gripLength: 0, chuckE: 0, setup: 1 });
  for (let i = 0; i < blank.n; i++) blank.inner.r[i] = 15.9 / 2;
  g.parts.push({ id: 'blank127', label: 'Gear blank', materialId: 'steel-1018', wp: blank, madeDay: g.day, tapped: false });
  mark('gear blank turned');
  for (let tries = 0; tries < 4 && !g.gear?.cutter?.ready; tries++) {
    G.roughGrindCutter(g);
    for (let k = 0; k < 30 && !g.gear!.cutter!.ready; k++) {
      const c = g.gear!.cutter!;
      if (Math.min(c.left, c.right, c.tip) < -0.02) break;          // ground past the line: start again
      const w = (['left', 'right', 'tip'] as const).reduce((a, b) => (c[b] > c[a] ? b : a));
      G.touchUpCutter(g, w, c[w] * 0.7);
    }
  }
  expect(g.gear!.cutter!.ready).toBe(true);
  mark('fly cutter ground');
  while (g.cash < 95 + G.RENT) templateDay();
  expect(G.buyItem(g, 'vslide')).toBeNull();
  G.latheCmd(g, { kind: 'gears', tpi: null });
  G.endDay(g);
  expect(G.setUpGearCut(g, 'blank127', 0)).toBeNull();
  for (let k = 0; k < 400 && !G.gearCross(g, 0.5); k++);
  G.gearCross(g, 108);
  for (let t = 0; t < 3; t++) { G.gearTraverse(g, 1); G.gearIndex(g); }
  expect(G.finishGearCut(g)).toBeNull();
  G.meshGear(g, g.gear!.gears[0].id);
  expect(G.installGear(g, g.gear!.gears[0].id)).toBeNull();
  expect(g.lathe.sim!.cond.metricTrain).toBe('127');
  mark('the 127 is on the banjo');
  for (const k of ['mbolt', 'feedscrew']) {
    const j = key(k)!; G.acceptJob(g, j.id); work(j.refHours * 1.5);
    j.status = 'delivered'; g.cash += j.pay; mark(`delivered ${j.title} (metric, ${j.pay} ¤)`);
  }
  return { g, trail, minCash: minCash() };
}

describe('the first arc, start to the 127 gear', () => {
  it('every gate opens in order, cash never drops below a week’s rent, and the arc fits in about four shop weeks', () => {
    for (const seed of ['arc-a', 'arc-b', 'arc-c']) {
      const { g, trail, minCash } = play(seed);
      if (seed === 'arc-a') console.log(trail.map((t) => `day ${t.day} · ${t.cash} ¤ · ${t.event}`).join('\n'));
      expect(minCash).toBeGreaterThanOrEqual(G.RENT);
      expect(g.day).toBeLessThanOrEqual(28);
      expect(g.lathe.sim!.cond.metricTrain).toBe('127');
      expect(g.hasFourJaw).toBe(true);
    }
  });

  it('plays through on lathes worn in other ways, with other market prices', () => {
    for (const seed of ['run-1', 'run-2', 'run-3', 'run-4', 'run-5']) {
      const { g, minCash } = play(seed, true);
      console.log(`${seed}: worst ${g.variant!.worst}, kindest ${g.variant!.kindest} · day ${g.day} · low ${minCash} ¤`);
      expect(minCash).toBeGreaterThanOrEqual(G.RENT);
      expect(g.day).toBeLessThanOrEqual(30);
      expect(g.lathe.sim!.cond.metricTrain).toBe('127');
    }
  }, 300_000);
});
