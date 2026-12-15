/** The job board after the arc: jobs from features, pitched against the shop, each with a way up when out of reach. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { generateJob } from '../src/game/jobgen';
import { inspectLathePart, keyJob, studOf, type Job } from '../src/game/jobs';
import { jobReach } from '../src/game/reach';
import { makeRng } from '../src/core/rng';
import { AXLE_STUD, M10_STUD, M12_SCREW, studSpec } from '../src/sim/fit';
import { initLathe, apply } from '../src/sim/lathe';

/** The shop at four points in the arc. */
function stages() {
  const g = G.newGame('gen'); g.lathe.seized = false;
  const out: [string, G.GameState][] = [['start', structuredClone(g)]];
  g.lathe.nutInstalled = true; g.lathe.sim!.cond.backlashX = 0.05; g.instruments.push('mic-0-1');
  g.jobs.push({ ...keyJob('bushing', 1), status: 'delivered' });
  out.push(['mic', structuredClone(g)]);
  g.lathe.tailLocked = true; g.flags.thNutGood = true; g.hasFourJaw = true; g.instruments.push('dial-ind'); g.lathe.tailAligned = true; g.lathe.gibAdjusted = true;
  out.push(['mid', structuredClone(g)]);
  g.lathe.sim!.cond.bearing = 0.012; g.flags.metricStory = true; g.lathe.sim!.cond.metricTrain = '127';
  out.push(['late', structuredClone(g)]);
  return out;
}

describe('thread specs from size and pitch', () => {
  it('reproduce the hand-entered ½-20, M10 and M12 limits to within a hundredth', () => {
    const cases = [
      [AXLE_STUD, studSpec({ major: 12.7, tpi: 20, threadLen: 20, length: 40 })],
      [M10_STUD, studSpec({ major: 10, pitch: 1.5, threadLen: 25, length: 45 })],
      [M12_SCREW, studSpec({ major: 12, pitch: 1.75, threadLen: 110, length: 150 })],
    ] as const;
    for (const [a, b] of cases) {
      for (const k of ['major', 'pd'] as const) for (const i of [0, 1]) expect(Math.abs(a[k][i] - b[k][i])).toBeLessThan(0.012);
      expect(Math.abs(a.nutPd - b.nutPd)).toBeLessThan(0.012);
      expect(Math.abs(a.nutMinor - b.nutMinor)).toBeLessThan(0.03);
      expect(b.metric ?? 0).toBe(a.metric ?? 0);
    }
  });
});

describe('generated jobs', () => {
  it('are buildable, possible with every upgrade, mostly in reach, and say what blocks the rest', () => {
    for (const [stage, g] of stages()) {
      const r = makeRng(`t-${stage}`);
      const tally = { ok: 0, stretch: 0, no: 0 };
      for (let i = 0; i < 80; i++) {
        const j = generateJob(g, r, 5);
        const re = jobReach(g, j);
        tally[re.status]++;
        expect(re.ever, `${stage}: ${j.title}`).not.toBe('no');
        if (re.status === 'no') expect(re.ways.length, `${stage}: ${j.title} has a way up`).toBeGreaterThan(0);
        expect(j.pay).toBeGreaterThan(0);
        expect(j.expiresDay!).toBeGreaterThanOrEqual(j.offeredDay + 3);
        const L = j.features.find((f) => f.kind === 'length')!.nominal;
        const od = Math.max(0, ...j.features.map((f) => (f.kind === 'od' ? f.nominal : f.kind === 'thread' ? studOf(f).major[1] : 0)));
        expect(od).toBeLessThanOrEqual(25.4 - 0.9);
        for (const f of j.features) {
          if (f.kind === 'od' || f.kind === 'id') { expect(f.s0).toBeLessThan(f.s1); expect(f.s1).toBeLessThanOrEqual(L); expect(f.plus + f.minus).toBeGreaterThan(0); }
          if (f.kind === 'id') expect(f.nominal).toBeLessThan(Math.min(...j.features.filter((x) => x.kind === 'od').map((x) => (x as { nominal: number }).nominal)) - 2.5);
          if (f.kind === 'thread' && studOf(f).metric) expect(stage).toBe('late'); // no metric work before the gear is possible
        }
      }
      console.log(stage, JSON.stringify(tally));
      expect(tally.ok / 80).toBeGreaterThan(0.45);
      expect(tally.no + tally.stretch).toBeGreaterThan(8);
    }
  });

  it('tighter jobs pay more', () => {
    const g = stages()[2][1];
    const r = makeRng('pay');
    const jobs: Job[] = Array.from({ length: 120 }, () => generateJob(g, r, 5)).filter((j) => j.gen?.arch === 'bushing');
    const band = (j: Job) => { const f = j.features[0] as { plus: number; minus: number }; return f.plus + f.minus; };
    const tight = jobs.filter((j) => band(j) <= 0.03), loose = jobs.filter((j) => band(j) >= 0.06);
    const mean = (a: Job[]) => a.reduce((s, j) => s + j.pay, 0) / a.length;
    expect(tight.length && loose.length).toBeTruthy();
    expect(mean(tight)).toBeGreaterThan(mean(loose));
  });

  it('the board always has one in reach, and out-of-reach offers wait longer', () => {
    const g = stages()[0][1];
    for (let d = 0; d < 12; d++) G.endDay(g);
    const offers = g.jobs.filter((j) => j.status === 'offered' && !j.key);
    expect(offers.length).toBeGreaterThanOrEqual(G.BOARD_OFFERS);
    expect(offers.some((j) => jobReach(g, j).status === 'ok')).toBe(true);
    const far = g.jobs.filter((j) => j.gen && jobReach(g, j).status === 'no');
    for (const j of far) expect(j.expiresDay! - j.offeredDay).toBeGreaterThanOrEqual(6);
  });

  it('a generated thread is inspected against its own nut', () => {
    const g = stages()[2][1];
    const r = makeRng('thr');
    let j: Job | undefined;
    for (let i = 0; i < 200 && !j; i++) { const x = generateJob(g, r, 5); if (x.gen?.arch === 'stud') j = x; }
    expect(j).toBeTruthy();
    let st = initLathe('thr');
    st = apply(st, { kind: 'chuck', stickout: 50, stock: { id: 's', materialId: 'steel-1018', dia: 12.7, length: 60 } }).state;
    const rep = inspectLathePart(st.wp!, j!);
    const thr = rep.checks.find((c) => c.label.startsWith('Thread'))!;
    expect(thr.spec).toContain((j!.features[0] as { name: string }).name);
    expect(thr.ok).toBe(false); // plain bar: no thread to put the nut on
  });
});
