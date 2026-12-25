/** The shop doing it again for you, the gib by feel, and the shop with everything in it. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { step, type ManualInput } from '../src/sim/manual';
import { threadDial, toolX, toolZ, type LatheState } from '../src/sim/lathe';
import { tryNut } from '../src/sim/fit';
import { firstOff, HAND_PASSES, makeCopy, nextPass, whyNotCopy, whyNotPass } from '../src/game/repeat';
import { GIB_GOOD, gibSet, gibTargets, rockSlide, turnGibScrew, windSlide } from '../src/game/gib';
import { freeShop } from '../src/game/freeplay';
import { inspectLathePart, keyJob } from '../src/game/jobs';
import { jobReach } from '../src/game/reach';

const DT = 1 / 60;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });

function threading(metric: boolean) {
  const g = G.newGame('again'); G.freeLathe(g);
  if (metric) g.lathe.sim!.cond.metricTrain = '127';
  const L = (c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
  G.chuckStock(g, 'stk-steel-half', 45);
  L({ kind: 'spindle', rpm: 450, on: true });
  L({ kind: 'jogZ', delta: -6 }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'jogZ', delta: 9 }); L({ kind: 'zero', axis: 'z' });
  L({ kind: 'dial', axis: 'x', grads: 3 }); L({ kind: 'feedZ', to: -33 }); L({ kind: 'jogZ', delta: 36 });
  L(metric ? { kind: 'gears', tpi: null, metric: 1.5 } : { kind: 'gears', tpi: 13 });
  L({ kind: 'tool', toolId: 'hss-thread60' }); L({ kind: 'compound', deg: 60.5 }); L({ kind: 'spindle', rpm: 95, on: true });
  const st = g.lathe.sim!, want = st.wp!.outer.r[Math.floor((st.wp!.zEnd - 10) / 0.05)];
  for (let i = 0; i < 4000 && toolX(st) > want + 0.005; i++) step(st, { ...idle(), dCross: 0.1 }, DT);
  return g;
}
const mv = (st: LatheState, i: Partial<ManualInput>, n = 20) => { for (let k = 0; k < n; k++) step(st, { ...idle(), ...i }, DT); };
function drop(st: LatheState) {
  for (let i = 0; i < 90000; i++) { const d = ((threadDial(st) % 32) + 32) % 32; if (32 - d > 0.1 && 32 - d < 0.6) break; step(st, idle(), DT); }
  st.thread.halfNut = 'closing';
  for (let i = 0; i < 20000 && (st.thread.halfNut as string) !== 'closed'; i++) step(st, idle(), DT);
}
function byHand(st: LatheState, div: number) {
  mv(st, { dTop: div / 20 });
  drop(st);
  while (toolZ(st) > st.wp!.zEnd - 22) step(st, idle(), DT);
  st.thread.halfNut = 'open';
  mv(st, { dCross: -5 }); mv(st, { dCarriage: (st.wp!.zEnd + 3 - toolZ(st)) / 20 }); mv(st, { dCross: 5 });
}

describe('the next pass, done for you', () => {
  it('after a few by hand it carries on in the same groove, to a thread the nut runs on', () => {
    const g = threading(false), st = () => g.lathe.sim!;
    const sched = [8, 7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1];
    expect(whyNotPass(g)).toMatch(/by hand/);
    for (let k = 0; k < HAND_PASSES; k++) { expect(whyNotPass(g)).toMatch(/by hand/); byHand(st(), sched[k]); }
    expect(whyNotPass(g)).toBeNull();
    const min = g.minute; let n = HAND_PASSES;
    for (; n < sched.length; n++) {
      const r = nextPass(g, sched[n]); expect(r.ok, r.text).toBe(true);
      if (['good', 'snug'].includes(tryNut(st().wp!).verdict)) break;
    }
    expect(st().wp!.thread!.crossed).toBe(false);
    expect(['good', 'snug']).toContain(tryNut(st().wp!).verdict);
    expect(tryNut(st().wp!).threadLen).toBeGreaterThanOrEqual(18);
    expect(g.minute).toBeGreaterThan(min + 2);
    expect(st().wp!.thread!.at!.n).toBe(n + 1);
  }, 60_000);

  it('a metric one never opens the half-nut', () => {
    const g = threading(true), st = g.lathe.sim!;
    g.lathe.tailLocked = true;   // has cut a thread before: one pass by hand will do
    mv(st, { dTop: 0.3 });
    st.thread.halfNut = 'closing';
    while ((st.thread.halfNut as string) !== 'closed') step(st, idle(), DT);
    while (toolZ(st) > st.wp!.zEnd - 20) step(st, idle(), DT);
    st.spindleOn = false; mv(st, { dCross: -5 });
    for (const d of [5, 4]) { const r = nextPass(g, d); expect(r.ok, r.text).toBe(true); }
    expect(st.thread.halfNut).toBe('closed');
    expect(st.wp!.thread).toMatchObject({ crossed: false, metric: 1.5 });
    expect(st.wp!.thread!.at!.n).toBe(3);
    st.thread.halfNut = 'open';
    expect(whyNotPass(g)).toMatch(/stay closed/);
  }, 60_000);
});

describe('another like the first', () => {
  function batch(stops: boolean) {
    const g = G.newGame(`copy-${stops}`); G.freeLathe(g);
    const job = { ...keyJob('spacers', 1), status: 'active' as const };
    g.jobs.push(job);
    if (stops) for (const id of ['carriage-stop', 'bar-stop'] as const) Object.assign(g.tooling[id], { made: true, q: { repeat: 0.01 } });
    g.stock.push({ id: 'al', materialId: 'al-6061', shape: 'round', dia: 25.4, length: 150, label: 'Al bar' });
    G.chuckStock(g, 'al', 40);
    expect(whyNotCopy(g, job)).toMatch(/first one by hand/);
    const L = (c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
    const od = job.features.find((f) => f.kind === 'od') as { nominal: number }, len = job.features.find((f) => f.kind === 'length')!.nominal;
    L({ kind: 'spindle', rpm: 760, on: true });
    L({ kind: 'jogZ', delta: -6 }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'jogZ', delta: 9 }); L({ kind: 'zero', axis: 'z' });
    const total = (25.4 - od.nominal) / 2 / g.lathe.sim!.x.mmPerGrad;
    for (const div of [total / 3, total / 3, total / 3]) { L({ kind: 'dial', axis: 'x', grads: div }); L({ kind: 'feedZ', to: -(len + 9) }); L({ kind: 'jogZ', delta: len + 9 }); }
    L({ kind: 'drill', dia: (13 / 32) * 25.4, depth: len + 6, label: '13/32' });
    L({ kind: 'tool', toolId: 'parting' });
    const st = g.lathe.sim!;
    L({ kind: 'jogZ', delta: st.wp!.zEnd - len - 2 - toolZ(st) });
    L({ kind: 'spindle', rpm: 760, on: true });
    for (let i = 0; i < 9000 && !g.parts.length; i++) for (const e of step(g.lathe.sim!, { ...idle(), dCross: 0.2 }, DT).events) if (e.type === 'parted') G.addPartedPiece(g, e.piece);
    return { g, job };
  }
  it('needs a first one that passes, then uses bar and time, and answers to the drawing like any other', () => {
    const { g, job } = batch(true);
    const rep = inspectLathePart(g.parts[0].wp, job);
    expect(rep.checks.filter((c) => !c.ok)).toEqual([]);
    expect(firstOff(g, job)!.id).toBe(g.parts[0].id);
    const bar = g.lathe.sim!.wp!, left = bar.zEnd + bar.gripLength, t = g.day * 1000 + g.minute;
    for (let k = 1; k < job.qty; k++) expect(makeCopy(g, job)).toBeNull();
    expect(g.parts).toHaveLength(job.qty);
    expect(new Set(g.parts.map((p) => p.wp.zEnd.toFixed(4))).size).toBe(job.qty);
    const b2 = g.lathe.sim!.wp!;
    expect(b2.zEnd + b2.gripLength).toBeLessThan(left - (job.qty - 1) * 12);
    expect(g.day * 1000 + g.minute).toBeGreaterThan(t + 15);
    expect(G.deliverJob(g, job.id, g.parts.map((p) => p.id))).toBeNull();
    expect(job.result!.payPct).toBeGreaterThanOrEqual(1);
    while (whyNotCopy(g, job) === null) makeCopy(g, job);
    expect(whyNotCopy(g, job)).toBeTruthy();
  });
  it('without stops the lengths wander more', () => {
    const sd = (stops: boolean) => {
      const { g, job } = batch(stops), first = g.parts[0], out: number[] = [];
      for (let k = 0; k < 40; k++) {
        g.lathe.sim!.wp!.gripLength = 80; g.lathe.sim!.wear = {}; g.minute = 0;
        expect(makeCopy(g, job)).toBeNull();
        out.push(g.parts.at(-1)!.wp.zEnd - first.wp.zEnd); g.parts = [first];
      }
      return Math.sqrt(out.reduce((a, x) => a + x * x, 0) / out.length);
    };
    expect(sd(false)).toBeGreaterThan(2 * sd(true));
  });
});

describe('R2 by feel', () => {
  it('rock it for slack, wind it for tight, and it’s done when it does neither', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const g = G.newGame(seed); G.freeLathe(g);
      const k0 = g.lathe.sim!.cond.gib;
      expect(rockSlide(g)).toMatch(/knocks|clicks/);
      expect(windSlide(g)).toMatch(/free/);
      expect(g.lathe.gibAdjusted).toBe(false);
      // tighten until each stops moving, easing any that go stiff: what a player would do from the words alone
      for (let n = 0; n < 40 && !g.lathe.gibAdjusted; n++) {
        const rock = rockSlide(g), wind = windSlide(g);
        ['front', 'middle', 'back'].forEach((name, i) => {
          if (g.lathe.gibAdjusted) return;
          const m = rock.match(new RegExp(`${name} (knocks|clicks|just moves|solid)`))![1];
          const tight = wind.includes('stiff at') || wind.includes('hard at') ? wind.split(' at the ')[1].includes(name) : false;
          if (m === 'knocks') turnGibScrew(g, i, 3); else if (m === 'clicks' || m === 'just moves') turnGibScrew(g, i, 1); else if (tight) turnGibScrew(g, i, -1);
        });
      }
      expect(g.lathe.gibAdjusted, seed).toBe(true);
      expect(gibSet(g).every((s, i) => Math.abs(s - gibTargets(g)[i]) <= 1)).toBe(true);
      expect(g.lathe.sim!.cond.gib).toBeGreaterThan(k0);
      expect(g.lathe.sim!.cond.gib).toBeLessThanOrEqual(GIB_GOOD);
    }
  });
  it('one screw hard in binds, and doesn’t count as done', () => {
    const g = G.newGame('bind'); G.freeLathe(g);
    const t = gibTargets(g);
    [t[0] + 5, t[1], t[2]].forEach((e, i) => turnGibScrew(g, i, e));
    rockSlide(g);
    expect(windSlide(g)).toMatch(/front/);
    expect(g.lathe.gibAdjusted).toBe(false);
  });
});

describe('free play', () => {
  it('owns everything, owes nothing, and every offer is in reach', () => {
    const g = freeShop('free');
    expect(g.hasMill && g.hasFourJaw && g.hasVSlide && g.hasTap).toBe(true);
    const cash = g.cash;
    for (let d = 0; d < 25; d++) G.endDay(g);
    expect(g.owed).toBe(0); expect(g.cash).toBeGreaterThanOrEqual(cash);
    expect(G.buyStock(g, 0)).toBeNull(); expect(g.cash).toBeGreaterThanOrEqual(cash);
    const offers = g.jobs.filter((j) => j.gen);
    expect(offers.length).toBeGreaterThan(5);
    // everything's there, but a hole or a groove of its own size may still want a tool drawn for it
    expect(offers.filter((j) => { const r = jobReach(g, j); return r.status === 'no' && !r.ways.some((w) => w.steps.every((u) => u.where === 'design')); }).map((j) => j.title)).toEqual([]);
    expect(g.jobs.some((j) => j.key)).toBe(false);
  });
});
