/**
 * Scripted opening (D18 as revised 2026-12-14): inherited seized lathe → free it → turn Mrs. Okafor's
 * hinge pin BY HAND → part off → deliver → the cross-slide nut becomes the first restoration.
 * Plus the save round-trip (T-SAV-01).
 */
import { describe, expect, it } from 'vitest';
import {
  acceptJob, addPartedPiece, checkBacklash, chuckStock, deliverJob, freeLathe, latheCmd, liveTime, measureOnLathe, newGame, type GameState,
} from '../src/game/state';
import { step, type ManualInput } from '../src/sim/manual';
import { toolZ } from '../src/sim/lathe';

const DT = 1 / 60;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });

/** Drive the live sim the way the app loop does, routing parted pieces into the game. */
function hands(g: GameState, inp: Partial<ManualInput>, frames: number) {
  const sim = g.lathe.sim!;
  let touched = false;
  for (let i = 0; i < frames; i++) {
    const r = step(sim, { ...idle(), ...inp }, DT);
    touched ||= r.touch;
    liveTime(g, DT, sim.spindleOn, r.engaged); // as the app loop books shop time
    for (const e of r.events) if (e.type === 'parted') addPartedPiece(g, e.piece);
  }
  return touched;
}
const handFeedZ = (g: GameState, dist: number, f = 0.12) => {
  const per = f * (g.lathe.sim!.rpm / 60) * DT * Math.sign(dist);
  hands(g, { dCarriage: per }, Math.round(Math.abs(dist / per)));
};

function opening(seed: string) {
  const g = newGame(seed);
  const pin = g.jobs.find((j) => j.key === 'hingepin')!;
  expect(g.lathe.owned && g.lathe.seized).toBe(true);
  acceptJob(g, pin.id);
  freeLathe(g);
  expect(g.lathe.seized).toBe(false);
  return { g, pin };
}

describe('career: the opening on the inherited lathe', () => {
  it('free the lathe → turn the hinge pin by hand → part off → deliver → nut restoration opens', () => {
    const { g, pin } = opening('story');
    expect(chuckStock(g, 'stk-steel-2', 62)).toBeNull();
    latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    handFeedZ(g, -6, 0.5);
    let touched = false;
    for (let i = 0; i < 600 && !touched; i++) touched = hands(g, { dCross: 0.25 }, 1);
    expect(touched).toBe(true);
    latheCmd(g, { kind: 'zero', axis: 'x', refDia: 25.4 });
    handFeedZ(g, 8, 0.5);
    // rough in passes to Ø14.92: 206 divisions in total, always approaching inward
    for (const div of [40, 40, 40, 40, 40, 6]) {
      hands(g, { dCross: div / 30 }, 30);
      handFeedZ(g, -(2 + 52.5));
      handFeedZ(g, 2 + 52.5, 0.6);
    }
    latheCmd(g, { kind: 'spindle', rpm: 450, on: false });
    const rd = measureOnLathe(g, 'calipers', { kind: 'od', s: 20 });
    expect(typeof rd).not.toBe('string');
    if (typeof rd !== 'string') expect(Math.abs(rd.mm - 14.92)).toBeLessThan(0.1);
    // part off 50 mm from the end
    latheCmd(g, { kind: 'tool', toolId: 'parting' });
    latheCmd(g, { kind: 'spindle', rpm: 270, on: true });
    const sim = g.lathe.sim!;
    const target = sim.wp!.zEnd - 50 - 2; // blade's left edge
    hands(g, { dCarriage: (target - toolZ(sim)) / 120 }, 120);
    for (let i = 0; i < 4000 && g.parts.length === 0; i++) hands(g, { dCross: 0.3 }, 1);
    expect(g.parts.length).toBe(1);
    expect(Math.abs(g.parts[0].wp.zEnd - 50)).toBeLessThan(0.5);
    deliverJob(g, pin.id, [g.parts[0].id]);
    expect(pin.status).toBe('delivered');
    expect(g.cash).toBeGreaterThan(250);
    expect(checkBacklash(g)).toMatch(/divisions/);
    expect(g.notes.some((n) => n.binder === 'backlash')).toBe(true);
    expect(g.jobs.some((j) => j.key === 'spacers')).toBe(true);
  });

  it('the hinge pin is the opening job and the lathe starts seized', () => {
    const g = newGame('start');
    expect(g.jobs[0].key).toBe('hingepin');
    expect(g.lathe.seized).toBe(true);
  });

  it('T-SAV-01: save → load → continue cutting gives an identical state', () => {
    const { g } = opening('save');
    chuckStock(g, 'stk-steel-scrap', 60);
    latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    handFeedZ(g, -6, 0.5);
    const saved = JSON.parse(JSON.stringify(g)) as GameState;
    const cont = (s: GameState) => { hands(s, { dCross: 0.5 }, 120); handFeedZ(s, -20); return JSON.stringify(s); };
    expect(cont(saved)).toEqual(cont(g));
  });
});
