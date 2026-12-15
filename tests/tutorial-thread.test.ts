/** The first-thread guide (R3) advances as the player actually cuts the stud, and the stud fits. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { activeGuide, advanceCoach, coachHints, startThreadGuide } from '../src/game/tutorial';
import { step, type ManualInput } from '../src/sim/manual';
import { threadDial, toolZ } from '../src/sim/lathe';

const DT = 1 / 120;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });
const stepId = (g: G.GameState) => { advanceCoach(g, null); const a = activeGuide(g); return a ? a.guide.steps[a.idx].id : 'done'; };
function hands(g: G.GameState, inp: Partial<ManualInput>, frames: number) {
  for (let i = 0; i < frames; i++) {
    const sim = g.lathe.sim!;
    const r = step(sim, { ...idle(), ...inp }, DT);
    if (r.touch) { g.flags.tutTouched = true; if (sim.toolId === 'hss-thread60') g.flags.thTouched = true; }   // as the app loop does
    for (const e of r.events) if (e.type === 'parted') G.addPartedPiece(g, e.piece);
  }
}
const moveZ = (g: G.GameState, dist: number, frames = 120) => hands(g, { dCarriage: dist / frames }, frames);
const sim = (g: G.GameState) => g.lathe.sim!;

function closeOnOne(g: G.GameState) {
  for (let i = 0; i < 200000; i++) {
    const d = ((threadDial(sim(g)) % 32) + 32) % 32;
    if (d > 31.4 && d < 31.9) break;
    hands(g, {}, 1);
  }
  G.halfNut(g, true);
  for (let i = 0; i < 20000 && sim(g).thread.halfNut !== 'closed'; i++) hands(g, {}, 1);
}

/** One pass as the guide describes it: top slide in, close on 1, open at the line, out a full turn, back, in to 0. */
function pass(g: G.GameState, topDiv: number) {
  hands(g, { dTop: topDiv / 10 }, 10);
  closeOnOne(g);
  const end = sim(g).wp!.zEnd - 20;
  for (let i = 0; i < 200000 && toolZ(sim(g)) > end; i++) hands(g, {}, 1);
  G.halfNut(g, false);
  hands(g, { dCross: -2.5 }, 40);
  moveZ(g, sim(g).wp!.zEnd + 3 - toolZ(sim(g)), 60);
  hands(g, { dCross: 2.5 }, 40);
}

describe('first-thread guide', () => {
  it('walks the stud from chucking the bar to fitting it', () => {
    const g = G.newGame('thread-guide');
    G.freeLathe(g);
    g.flags.tutStep = 'done';
    startThreadGuide(g);
    expect(stepId(g)).toBe('chuck');
    G.chuckStock(g, 'stk-steel-half', 60);                       expect(stepId(g)).toBe('turn');
    // turn the thread's outside diameter with the assists (the guide only watches the result)
    G.latheCmd(g, { kind: 'spindle', rpm: 760, on: true });
    G.latheCmd(g, { kind: 'jogZ', delta: -6 }); G.latheCmd(g, { kind: 'touchOff', axis: 'x' });
    G.latheCmd(g, { kind: 'jogZ', delta: 9 }); G.latheCmd(g, { kind: 'zero', axis: 'z' });
    G.latheCmd(g, { kind: 'dial', axis: 'x', grads: 3 }); G.latheCmd(g, { kind: 'feedZ', to: -25 }); G.latheCmd(g, { kind: 'jogZ', delta: 28 });
    expect(stepId(g)).toBe('tool');
    G.latheCmd(g, { kind: 'tool', toolId: 'hss-thread60' });     expect(stepId(g)).toBe('gears');
    G.latheCmd(g, { kind: 'gears', tpi: 13 });                   expect(stepId(g)).toBe('compound');
    G.latheCmd(g, { kind: 'compound', deg: 60.5 });              expect(stepId(g)).toBe('speed');
    G.latheCmd(g, { kind: 'spindle', rpm: 55, on: true });       expect(stepId(g)).toBe('touch');
    moveZ(g, -(toolZ(sim(g)) - (sim(g).wp!.zEnd - 4)));
    for (let i = 0; i < 4000 && !g.flags.thTouched; i++) hands(g, { dCross: 0.1 }, 1);
    expect(stepId(g)).toBe('zero');
    G.latheCmd(g, { kind: 'zero', axis: 'x' });                  expect(stepId(g)).toBe('start');
    moveZ(g, sim(g).wp!.zEnd + 3 - toolZ(sim(g)));               expect(stepId(g)).toBe('infeed');
    hands(g, { dTop: 0.8 }, 10);                                 expect(stepId(g)).toBe('engage');
    closeOnOne(g);                                               expect(stepId(g)).toBe('open');
    const end = sim(g).wp!.zEnd - 20;
    for (let i = 0; i < 200000 && toolZ(sim(g)) > end; i++) hands(g, {}, 1);
    G.halfNut(g, false);                                         expect(stepId(g)).toBe('back');
    hands(g, { dCross: -2.5 }, 40);
    moveZ(g, sim(g).wp!.zEnd + 3 - toolZ(sim(g)), 60);
    hands(g, { dCross: 2.5 }, 40);                               expect(stepId(g)).toBe('repeat');
    for (const d of [7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2]) { pass(g, d); if (stepId(g) !== 'repeat') break; }
    expect(stepId(g)).toBe('nut');
    G.latheCmd(g, { kind: 'spindle', rpm: 55, on: false });
    for (let k = 0; k < 6; k++) {
      const r = G.tryClampNut(g);
      if (typeof r !== 'string' && (r.verdict === 'good' || r.verdict === 'snug')) break;
      G.latheCmd(g, { kind: 'spindle', rpm: 55, on: true });
      pass(g, 2);
      G.latheCmd(g, { kind: 'spindle', rpm: 55, on: false });
    }
    expect(stepId(g)).toBe('part');
    expect(sim(g).wp!.thread!.crossed).toBe(false);
    // part off 50 mm from the end
    G.latheCmd(g, { kind: 'tool', toolId: 'parting' });
    G.latheCmd(g, { kind: 'spindle', rpm: 270, on: true });
    hands(g, { dCross: -2.5 }, 40);
    moveZ(g, sim(g).wp!.zEnd - 52 - toolZ(sim(g)), 240);
    for (let i = 0; i < 8000 && g.parts.length === 0; i++) hands(g, { dCross: 0.15 }, 1);
    expect(stepId(g)).toBe('fit');
    const stud = g.parts.find((p) => p.wp.thread)!;
    const r = G.installStud(g, stud.id);
    expect(typeof r).not.toBe('string');
    expect(g.lathe.tailLocked).toBe(true);
    expect(stepId(g)).toBe('done');
    expect(G.drillOversize(g)).toBeLessThan(0.03);
  }, 120_000); // a whole thread, pass by pass, in real-time steps: slow on CI runners

  it('warns when the half-nut stays closed past the end of the thread', () => {
    const g = G.newGame('thread-hint');
    G.freeLathe(g); g.flags.tutStep = 'done'; startThreadGuide(g);
    G.chuckStock(g, 'stk-steel-half', 60);
    G.latheCmd(g, { kind: 'tool', toolId: 'hss-thread60' });
    G.latheCmd(g, { kind: 'gears', tpi: 13 });
    G.latheCmd(g, { kind: 'spindle', rpm: 95, on: true });
    closeOnOne(g);
    const end = sim(g).wp!.zEnd - 22;
    for (let i = 0; i < 200000 && toolZ(sim(g)) > end; i++) hands(g, {}, 1);
    expect(coachHints({ g, live: null }).map((h) => h.id)).toContain('pastEnd');
  });
});
