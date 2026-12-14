/**
 * Scripted first-30-minutes playthrough (M2-22 equivalent at the game layer) + save round-trip (T-SAV-01).
 */
import { describe, expect, it } from 'vitest';
import {
  acceptJob, buyListing, chuckStock, deliverJob, doMakeBracket, doMakeJig, doMeasureSample, freeLathe, latheCmd,
  measureOnLathe, newGame, checkBacklash, type GameState,
} from '../src/game/state';
import { initLathe } from '../src/sim/lathe';

const plan = { spacing: 50.8, layout: 'rule' as const, punch: true, drillId: 'd-11-32', deburr: true, file: false, jigId: null };

function opening(seed: string): GameState {
  const g = newGame(seed);
  const j1 = g.jobs.find((j) => j.key === 'bracket1')!;
  acceptJob(g, j1.id);
  doMeasureSample(g, 'calipers');
  const r = doMakeBracket(g, { ...plan, spacing: g.sample!.spacing });
  expect(typeof r).not.toBe('string');
  deliverJob(g, j1.id, [g.brackets[0].id]);
  return g;
}

describe('career: the first 30 minutes (D18)', () => {
  it('bracket → five more → jig → lathe listing → buy → free → test cut → nut note', () => {
    const g = opening('story');
    expect(g.jobs.find((j) => j.key === 'bracket1')!.status).toBe('delivered');
    expect(g.cash).toBeGreaterThanOrEqual(250 + 25 - 1);
    const j5 = g.jobs.find((j) => j.key === 'bracket5')!;
    expect(j5).toBeTruthy();
    acceptJob(g, j5.id);
    expect(g.listings.some((l) => l.kind === 'lathe')).toBe(true);
    // jig, then five brackets through it
    expect(doMakeJig(g, { ...plan, layout: 'calipers' })).toBeNull();
    const jig = g.jigs[0];
    for (let i = 0; i < 5; i++) doMakeBracket(g, { ...plan, jigId: jig.id });
    expect(jig.uses).toBe(5);
    expect(jig.minutesSaved).toBeGreaterThan(30);
    deliverJob(g, j5.id, g.brackets.slice(0, 5).map((b) => b.id));
    expect(g.cash).toBeGreaterThanOrEqual(300);
    expect(buyListing(g, 'lst-lathe')).toBeNull();
    expect(g.lathe.owned && g.lathe.seized).toBe(true);
    freeLathe(g);
    expect(g.lathe.seized).toBe(false);
    // test cut on scrap
    expect(chuckStock(g, 'stk-steel-scrap', 60)).toBeNull();
    latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    latheCmd(g, { kind: 'jogZ', delta: -65 });
    latheCmd(g, { kind: 'touchOff', axis: 'x' });
    latheCmd(g, { kind: 'zero', axis: 'z' });
    latheCmd(g, { kind: 'jogZ', delta: 5 });
    latheCmd(g, { kind: 'dial', axis: 'x', grads: 10 });
    const out = latheCmd(g, { kind: 'feedZ', to: -30 });
    expect(out.events.some((e) => e.type === 'cut')).toBe(true);
    latheCmd(g, { kind: 'spindle', rpm: 450, on: false });
    const rd = measureOnLathe(g, 'calipers', { kind: 'od', s: 10 });
    expect(typeof rd).not.toBe('string');
    expect(checkBacklash(g)).toMatch(/divisions/);
    expect(g.notes.some((n) => n.binder === 'backlash')).toBe(true);
    expect(g.jobs.some((j) => j.key === 'spacers')).toBe(true);
  });

  it('a bolt-size drill gives a bracket that does not fit (clearance-hole lesson)', () => {
    const g = newGame('tight');
    const j1 = g.jobs[0];
    acceptJob(g, j1.id);
    doMeasureSample(g, 'calipers');
    doMakeBracket(g, { ...plan, drillId: 'd-5-16' });
    deliverJob(g, j1.id, [g.brackets[0].id]);
    expect(j1.result!.payPct).toBe(0);
  });

  it('T-SAV-01: save → load → continue cutting gives an identical state', () => {
    const g = opening('save');
    g.cash = 1000;
    g.lathe.owned = true; g.lathe.seized = true; g.lathe.sim = initLathe(g.seed);
    freeLathe(g);
    chuckStock(g, 'stk-steel-scrap', 60);
    latheCmd(g, { kind: 'spindle', rpm: 450, on: true });
    latheCmd(g, { kind: 'jogZ', delta: -65 });
    latheCmd(g, { kind: 'touchOff', axis: 'x' });
    const saved = JSON.parse(JSON.stringify(g)) as GameState;
    const cont = (s: GameState) => { latheCmd(s, { kind: 'dial', axis: 'x', grads: 12 }); latheCmd(s, { kind: 'feedZ', to: -30 }); return JSON.stringify(s); };
    expect(cont(saved)).toEqual(cont(g));
  });
});
