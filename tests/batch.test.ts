/**
 * The tooling payoff (D7 on the lathe): four spacers with a bar stop + carriage stop come out the
 * same length without measuring; pulling the bar out by eye does not.
 */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { step, type ManualInput } from '../src/sim/manual';
import { toolX, toolZ } from '../src/sim/lathe';
import { keyJob } from '../src/game/jobs';

const DT = 1 / 60;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });

function prep(seed: string) {
  const g = G.newGame(seed);
  g.lathe.seized = false;
  g.tooling['carriage-stop'].made = true; g.lathe.sim!.carriageStop = true;
  g.tooling['bar-stop'].made = true;
  g.stock.push({ id: 'al', materialId: 'al-6061', shape: 'round', dia: 25.4, length: 150, label: 'Al bar' });
  G.chuckStock(g, 'al', 70);
  const L = (c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
  L({ kind: 'spindle', rpm: 760, on: true });
  // face the sawn end, turn Ø19 over 62 mm and drill 13/32 through that length (assists are fine here)
  L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 10 }); L({ kind: 'face' });
  L({ kind: 'jogZ', delta: -3 }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'zero', axis: 'z' }); L({ kind: 'jogZ', delta: 5 });
  for (const div of [40, 40, 40, 6]) { L({ kind: 'dial', axis: 'x', grads: div }); L({ kind: 'feedZ', to: -64 }); L({ kind: 'jogZ', delta: 70 }); }
  L({ kind: 'drill', dia: (13 / 32) * 25.4, depth: 62, label: '13/32' });
  G.setBarStop(g);
  return g;
}

const windClear = (g: G.GameState) => { for (let i = 0; i < 60; i++) step(g.lathe.sim!, { ...idle(), dCross: -10 }, DT); };

/** Part off by hand with the parting blade; carriage against the stop if one is clamped. */
function partHere(g: G.GameState) {
  const sim = () => g.lathe.sim!;
  const n0 = g.parts.length;
  for (let i = 0; i < 300; i++) step(sim(), { ...idle(), dCross: -0.2 }, DT);          // wind out clear
  for (let i = 0; i < 240; i++) {                                                         // crank left into the stop
    const r = step(sim(), { ...idle(), dCarriage: -0.2 }, DT);
    if (r.atStop) G.noteStopUse(g);
    if (r.atStop) break;
  }
  for (let i = 0; i < 6000 && g.parts.length === n0; i++) {
    for (const e of step(sim(), { ...idle(), dCross: 0.3 }, DT).events) if (e.type === 'parted') G.addPartedPiece(g, e.piece);
  }
}

describe('batch spacers: stops pay back', () => {
  it('with a bar stop and a carriage stop, four spacers come out the same length', () => {
    const g = prep('batch');
    G.latheCmd(g, { kind: 'tool', toolId: 'parting' });
    G.latheCmd(g, { kind: 'spindle', rpm: 760, on: true });
    const s = g.lathe.sim!;
    // set the parting position once: blade's left edge 12 + 2 mm in from the end face, clamp the stop there
    const target = s.wp!.zEnd - 14 - toolZ(s);
    for (let i = 0; i < 120; i++) step(s, { ...idle(), dCarriage: target / 120 }, DT);
    s.stopZ = s.carriage;
    for (let k = 0; k < 4; k++) {
      if (k > 0) {
        expect(G.pullBar(g, 'stop')).toMatch(/clear/);   // blade still down in the cut
        windClear(g);
        expect(G.pullBar(g, 'stop')).toBeNull();
        G.latheCmd(g, { kind: 'spindle', rpm: 760, on: true });
      }
      partHere(g);
    }
    const lens = g.parts.map((p) => p.wp.zEnd);
    expect(lens.length).toBe(4);
    expect(Math.max(...lens) - Math.min(...lens)).toBeLessThan(0.08);
    for (const L of lens) expect(Math.abs(L - 12)).toBeLessThan(0.1);
    expect(g.tooling['bar-stop'].uses).toBe(3);
    expect(g.tooling['carriage-stop'].uses).toBeGreaterThanOrEqual(3);
    // the inspection report shows the set: matched, and which lengths were pulled to the stop
    const job = { ...keyJob('spacers', g.day), status: 'active' as const };
    g.jobs.push(job);
    expect(G.deliverJob(g, job.id, g.parts.map((p) => p.id))).toBeNull();
    const b = job.result!.batch!;
    console.log('spread with stop', b.spread.toFixed(4), job.result!.outcome, job.result!.reports.map((r) => r.checks.map((c) => c.label + ':' + c.actual + (c.ok ? '' : '✕')).join(' ')).join(' | '));
    expect(b.lengths).toHaveLength(4);
    expect(b.matched).toBe(true);
    expect(job.result!.reports.map((r) => r.pulledBy)).toEqual([undefined, 'stop', 'stop', 'stop']);
    void toolX;
  });

  it('pulling the bar out by eye instead scatters the lengths', () => {
    const g = prep('byeye');
    G.latheCmd(g, { kind: 'tool', toolId: 'parting' });
    G.latheCmd(g, { kind: 'spindle', rpm: 760, on: true });
    const s = g.lathe.sim!;
    const target = s.wp!.zEnd - 14 - toolZ(s);
    for (let i = 0; i < 120; i++) step(s, { ...idle(), dCarriage: target / 120 }, DT);
    s.stopZ = s.carriage;
    for (let k = 0; k < 4; k++) {
      if (k > 0) { windClear(g); expect(G.pullBar(g, 14)).toBeNull(); G.latheCmd(g, { kind: 'spindle', rpm: 760, on: true }); }
      partHere(g);
    }
    const lens = g.parts.map((p) => p.wp.zEnd);
    expect(Math.max(...lens) - Math.min(...lens)).toBeGreaterThan(0.2);
    const job = { ...keyJob('spacers', g.day), status: 'active' as const };
    g.jobs.push(job);
    G.deliverJob(g, job.id, g.parts.map((p) => p.id));
    expect(job.result!.batch!.matched).toBe(false);
    expect(job.result!.reports.slice(1).every((r) => r.pulledBy === 'rule')).toBe(true);
  });
});
