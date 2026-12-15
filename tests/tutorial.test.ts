/** The guided first job advances step by step as the player actually does each thing. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { advanceCoach, coachHints, coachIndex, PIN_STEPS } from '../src/game/tutorial';
import { step, type ManualInput } from '../src/sim/manual';
import { toolZ, zReadout } from '../src/sim/lathe';

const DT = 1 / 60;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });
const stepId = (g: G.GameState) => { advanceCoach(g, null); const i = coachIndex(g); return i < 0 ? 'done' : PIN_STEPS[i].id; };
function hands(g: G.GameState, inp: Partial<ManualInput>, frames: number) {
  for (let i = 0; i < frames; i++) {
    const r = step(g.lathe.sim!, { ...idle(), ...inp }, DT);
    if (r.touch) g.flags.tutTouched = true;        // as the app loop does
    G.liveTime(g, DT, g.lathe.sim!.spindleOn, r.engaged);
    for (const e of r.events) if (e.type === 'parted') G.addPartedPiece(g, e.piece);
  }
}
const feedZ = (g: G.GameState, dist: number, f = 0.12) => {
  const per = f * (g.lathe.sim!.rpm / 60) * DT * Math.sign(dist);
  hands(g, { dCarriage: per }, Math.round(Math.abs(dist / per)));
};

describe('guided first job', () => {
  it('walks the whole hinge pin, one real action at a time', () => {
    const g = G.newGame('tut');
    expect(stepId(g)).toBe('accept');
    G.acceptJob(g, g.jobs[0].id);                       expect(stepId(g)).toBe('free');
    G.freeLathe(g);                                      expect(stepId(g)).toBe('chuck');
    G.chuckStock(g, 'stk-steel-2', 62);                  expect(stepId(g)).toBe('spindle');
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true }); expect(stepId(g)).toBe('over');
    feedZ(g, -6, 0.5);                                   expect(stepId(g)).toBe('touch');
    for (let i = 0; i < 600 && !g.flags.tutTouched; i++) hands(g, { dCross: 0.25 }, 1);
    expect(stepId(g)).toBe('zero');
    G.latheCmd(g, { kind: 'zero', axis: 'x', refDia: 25.4 }); expect(stepId(g)).toBe('backoff');
    feedZ(g, 8, 0.5);                                    expect(stepId(g)).toBe('windin');
    hands(g, { dCross: 40 / 30 }, 30);                   expect(stepId(g)).toBe('pass');
    feedZ(g, -57.5); feedZ(g, 57.5, 0.6);                expect(stepId(g)).toBe('rough');
    for (const d of [40, 40, 40, 40]) { hands(g, { dCross: d / 30 }, 30); feedZ(g, -57.5); feedZ(g, 57.5, 0.6); }
    expect(stepId(g)).toBe('measure');
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: false });
    G.measureOnLathe(g, 'calipers', { kind: 'od', s: 25 });
    expect(stepId(g)).toBe('finish');
    const guide = PIN_STEPS.find((s) => s.id === 'finish')!.text({ g, live: null });
    const div = Number(/≈ (\d+) divisions/.exec(guide)![1]);
    expect(div).toBeGreaterThan(0);
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    hands(g, { dCross: div / 30 }, 30); feedZ(g, -57.5, 0.06); feedZ(g, 57.5, 0.6);
    expect(stepId(g)).toBe('blade');
    G.latheCmd(g, { kind: 'tool', toolId: 'parting' });
    expect(stepId(g)).toBe('bladeZero');
    const sim = () => g.lathe.sim!;
    // the readout kept the turning tool's zero, so it's out for the blade by the difference in the post
    expect(Math.abs(zReadout(sim()) - (toolZ(sim()) - sim().wp!.zEnd))).toBeGreaterThan(1);
    G.latheCmd(g, { kind: 'spindle', rpm: 270, on: false });
    hands(g, { dCross: 300 / 30 }, 30);                  // blade tip below the pin's surface, still past the end
    let against = false;
    for (let i = 0; i < 2000 && !against; i++) against = step(sim(), { ...idle(), dCarriage: -0.02 }, DT).blocked;
    expect(against).toBe(true);
    G.latheCmd(g, { kind: 'zero', axis: 'z' });          expect(stepId(g)).toBe('part');
    hands(g, { dCross: -120 / 30 }, 30);                 // out clear of the pin
    hands(g, { dCarriage: (-52 - zReadout(sim())) / 120 }, 120);
    expect(Math.abs(toolZ(sim()) - (sim().wp!.zEnd - 52))).toBeLessThan(0.1);
    G.latheCmd(g, { kind: 'spindle', rpm: 270, on: true });
    hands(g, { dCross: 100 / 30 }, 30);                  // back down near the surface
    for (let i = 0; i < 4000 && g.parts.length === 0; i++) hands(g, { dCross: 0.3 }, 1);
    expect(stepId(g)).toBe('deliver');
    G.deliverJob(g, g.jobs.find((j) => j.key === 'hingepin')!.id, [g.parts[0].id]);
    expect(stepId(g)).toBe('next');
    const pin = g.jobs.find((j) => j.key === 'hingepin')!;
    expect(pin.result!.reports[0].ok).toBe(true);        // following the guide gives an in-spec pin
    G.checkBacklash(g);
    expect(stepId(g)).toBe('done');
  });

  it('reacts to an overshoot wound back into the backlash', () => {
    const g = G.newGame('hint');
    G.acceptJob(g, g.jobs[0].id); G.freeLathe(g); G.chuckStock(g, 'stk-steel-2', 62);
    G.latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    feedZ(g, -6, 0.5);
    for (let i = 0; i < 600 && !g.flags.tutTouched; i++) hands(g, { dCross: 0.25 }, 1);
    G.latheCmd(g, { kind: 'zero', axis: 'x', refDia: 25.4 });
    hands(g, { dCross: 10 / 30 }, 30);
    hands(g, { dCross: -5 / 30 }, 30);                    // wind back 5 divisions: inside the slack
    expect(coachHints({ g, live: null }).map((h) => h.text).join(' ')).toMatch(/backlash/);
  });

  it('can be skipped, and older saves that finished the pin skip ahead', () => {
    const g = G.newGame('skip');
    g.flags.tutStep = 'off';
    expect(coachIndex(g)).toBe(-1);
    const h = G.newGame('old');
    h.jobs[0].status = 'delivered';
    delete h.flags.tutStep;
    advanceCoach(h, null);
    expect(PIN_STEPS[coachIndex(h)].id).toBe('next');
  });
});
