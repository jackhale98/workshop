/**
 * The four-jaw (D-3): dialling in with an indicator, setting work off-centre on purpose, the interrupted
 * cut, the setting going into the part's history, and the restorer's eccentric passing inspection.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import Module from 'manifold-3d';
import * as G from '../src/game/state';
import { setWasm } from '../src/geom/wasm';
import { buildSolid, contoursAt, type Wasm } from '../src/geom/solid';
import { coverage, roundPartRays } from '../src/geom/history';
import { adjustJaws, indicatorRadius, step, type ManualInput } from '../src/sim/manual';
import { FOUR_CONCENTRIC, toolZ } from '../src/sim/lathe';
import { keyJob } from '../src/game/jobs';

const DT = 1 / 120;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });
let W: Wasm;
beforeAll(async () => { W = (await Module()) as Wasm; W.setup(); setWasm(W); });

/** Read the indicator at the four jaws (jaw k at the top = chuck turned (k−1)·90°). */
const readJaws = (g: G.GameState, z: number) => [0, 90, 180, 270].map((a) => indicatorRadius(g.lathe.sim!, z, -a)!);
/** The machinist's loop: high jaw minus low jaw, tighten the high one half the difference (aiming at a target offset). */
function dialTo(g: G.GameState, z: number, tx: number, ty: number, rounds = 8) {
  for (let k = 0; k < rounds; k++) {
    const [j1, j2, j3, j4] = readJaws(g, z);
    const ex = (j1 - j3) / 2, ey = (j2 - j4) / 2;
    expect(adjustJaws(g.lathe.sim!, ex - tx, ey - ty)).toBeNull();
    G.refreshFourRays(g);                                     // as the live loop does for work with a history
  }
}

function shop() {
  const g = G.newGame('fourjaw');
  G.freeLathe(g);
  g.flags.tutStep = 'done';
  g.cash = 1000;
  expect(G.buyItem(g, 'fourjaw')).toBeNull();
  expect(G.buyItem(g, 'dial-ind')).toBeNull();
  return g;
}

describe('four-jaw chuck', () => {
  it('parting off an eccentric: the piece keeps its history, and so does the bar left in the chuck', () => {
    const g = shop();
    const L = (c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
    const sim = () => g.lathe.sim!;
    expect(G.mountChuck(g, 'four')).toBeNull();
    expect(G.chuckStock(g, 'stk-steel-2', 40)).toBeNull();
    const zInd = sim().wp!.zEnd - 20;
    dialTo(g, zInd, 0, 1.5);                                    // throw 1.5 mm towards jaw 2
    L({ kind: 'spindle', rpm: 270, on: true });
    L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 10 }); L({ kind: 'face' });   // facing trims the end too
    L({ kind: 'zero', axis: 'z' }); L({ kind: 'jogZ', delta: 3 });
    L({ kind: 'jogZ', delta: -(toolZ(sim()) - (sim().wp!.zEnd - 2)) }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'jogZ', delta: 6 });
    const rTouch = sim().wp!.outer.r[Math.floor((sim().wp!.zEnd - 2) / 0.05)];
    let togo = Math.round((rTouch - 7.985) / 0.0254);
    while (togo > 0) { const d = Math.min(togo, 30); L({ kind: 'dial', axis: 'x', grads: d }); L({ kind: 'feedZ', to: -10 }); L({ kind: 'jogZ', delta: 13 }); togo -= d; }
    const zEndFaced = sim().wp!.zEnd;
    // part off 18 mm from the end with the blade
    L({ kind: 'tool', toolId: 'parting' });
    L({ kind: 'jogZ', delta: (zEndFaced - 18 - 2) - toolZ(sim()) });
    L({ kind: 'partOff', partId: 'ecc-piece' });
    const piece = g.parts.find((p) => p.id === 'ecc-piece');
    expect(piece).toBeTruthy();
    expect(piece!.wp.geom).toBeTruthy();
    expect(piece!.wp.zEnd).toBeCloseTo(18, 0);
    const solid = buildSolid(W, piece!.wp.geom!);
    const boss = contoursAt(solid, piece!.wp.zEnd - 5).outside!, flange = contoursAt(solid, piece!.wp.zEnd - 15).outside!;
    console.log('piece: boss Ø', boss.dia.toFixed(3), 'flange Ø', flange.dia.toFixed(3), 'throw', Math.hypot(boss.cx - flange.cx, boss.cy - flange.cy).toFixed(3));
    expect(boss.dia).toBeCloseTo(16.0, 0);
    expect(flange.dia).toBeCloseTo(25.4, 0);
    expect(Math.hypot(boss.cx - flange.cx, boss.cy - flange.cy)).toBeCloseTo(1.5, 1);
    expect(Math.hypot(flange.cx, flange.cy)).toBeLessThan(0.02);        // the piece's own axis is the bar's
    // the bar left in the chuck: shorter, still round, its history trimmed at the parted face
    L({ kind: 'spindle', rpm: 270, on: false });
    G.unchuck(g);
    const bar = g.stock.find((s) => s.wp?.geom);
    expect(bar).toBeTruthy();
    expect(bar!.wp!.zEnd).toBeLessThan(zEndFaced - 18);
    const bs = buildSolid(W, bar!.wp!.geom!);
    expect(contoursAt(bs, bar!.wp!.zEnd + 1).outside).toBeNull();        // nothing past its end
  });

  it('rays for a round part off-centre: coverage and swing are what geometry says', () => {
    const t = roundPartRays(10, () => ({ R: 12.7, rb: 0 }), 2, 0);
    expect(coverage(t, 5, 14.6)).toBeLessThan(0.15);           // just under the high side
    expect(coverage(t, 5, 10.6)).toBe(1);                      // inside everything
    expect(coverage(t, 5, 12.7)).toBeGreaterThan(0.4);
    expect(coverage(t, 5, 12.7)).toBeLessThan(0.6);
  });

  it('a square block: dial in on the flats, turn a spigot on centre, face it to length, pass inspection', () => {
    const g = shop();
    const L = (c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
    const sim = () => g.lathe.sim!;
    const idx = G.STOCK_CATALOG.findIndex((c) => (c as { shape?: string }).shape === 'square');
    expect(G.buyStock(g, idx)).toBeNull();
    const block = g.stock.find((s) => s.shape === 'square')!;
    expect(G.chuckStock(g, block.id, 30)).toMatch(/three-jaw won’t hold square/);
    expect(G.mountChuck(g, 'four')).toBeNull();
    expect(G.chuckStock(g, block.id, 30)).toBeNull();
    expect(sim().four!.offAxis).toBe(true);                     // never round: always the solid's rays
    const zInd = sim().wp!.zEnd - 20;
    dialTo(g, zInd, 0, 0);                                      // the indicator rides the flats at the jaws
    const sw = readJaws(g, zInd);
    expect(Math.max(...sw) - Math.min(...sw)).toBeLessThan(0.02);
    // face, then a Ø16 spigot 12 long: an interrupted cut on the corners until it runs round
    L({ kind: 'spindle', rpm: 270, on: true });
    L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 10 }); L({ kind: 'face' });
    L({ kind: 'zero', axis: 'z' }); L({ kind: 'jogZ', delta: 3 });
    L({ kind: 'jogZ', delta: -(toolZ(sim()) - (sim().wp!.zEnd - 2)) }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'jogZ', delta: 6 });
    const rTouch = sim().wp!.outer.r[Math.floor((sim().wp!.zEnd - 2) / 0.05)];
    let togo = Math.round((rTouch - 8.3) / 0.0254);
    while (togo > 0) { const d = Math.min(togo, 30); L({ kind: 'dial', axis: 'x', grads: d }); L({ kind: 'feedZ', to: -12 }); L({ kind: 'jogZ', delta: 15 }); togo -= d; }
    // measure (the spindle's stopped for it) and take the finishing pass by the difference
    L({ kind: 'spindle', rpm: 270, on: false });
    const rd = G.measureOnLathe(g, 'calipers', { kind: 'od', s: 6 });
    const nowDia = typeof rd === 'string' ? 16.6 : rd.mm;
    L({ kind: 'spindle', rpm: 270, on: true });
    L({ kind: 'dial', axis: 'x', grads: Math.round(((nowDia - 15.975) / 2) / 0.0254) }); L({ kind: 'feedZ', to: -12 }); L({ kind: 'jogZ', delta: 15 });
    L({ kind: 'spindle', rpm: 270, on: false });
    G.unchuck(g);
    const blank = g.parts.find((p) => p.wp.geom?.profile)!;
    expect(blank).toBeTruthy();
    // turn it round, grip the square behind the spigot, dial in again, face to 40
    expect(G.chuckPart(g, blank.id, true, 15)).toBeNull();
    dialTo(g, sim().wp!.zEnd - 5, 0, 0);
    L({ kind: 'spindle', rpm: 270, on: true });
    L({ kind: 'touchOff', axis: 'z' });
    let over = Math.round((sim().wp!.zEnd - 40) / 0.0254);
    while (over > 0) { const d = Math.min(over, 90); L({ kind: 'dial', axis: 'top', grads: d }); L({ kind: 'face' }); over -= d; }
    L({ kind: 'spindle', rpm: 270, on: false });
    G.unchuck(g);
    const part = g.parts.find((p) => p.id === blank.id)!;
    const job = g.jobs.find((j) => j.key === 'block')!;           // offered when the four-jaw arrived
    G.acceptJob(g, job.id);
    expect(G.deliverJob(g, job.id, [part.id])).toBeNull();
    const rep = job.result!.reports[0];
    console.log(rep.checks.map((k) => `${k.label}: ${k.actual}${k.ok ? '' : ' ✕'}`).join(' | '));
    expect(rep.ok).toBe(true);
  }, 120_000);

  it('dials work in to a few hundredths: then it is just runout', () => {
    const g = shop();
    expect(G.mountChuck(g, 'four')).toBeNull();
    expect(G.chuckStock(g, 'stk-steel-2', 40)).toBeNull();
    const f = () => g.lathe.sim!.four!;
    const e0 = Math.hypot(f().ex, f().ey);
    expect(e0).toBeGreaterThan(0.1);
    const z = g.lathe.sim!.wp!.zEnd - 5;
    const sw0 = Math.max(...readJaws(g, z)) - Math.min(...readJaws(g, z));
    expect(sw0).toBeCloseTo(2 * e0, 1);
    dialTo(g, z, 0, 0);
    expect(Math.hypot(f().ex, f().ey)).toBeLessThan(0.01);
    expect(f().offAxis).toBe(false);
    expect(g.lathe.sim!.wp!.chuckE).toBeLessThan(FOUR_CONCENTRIC);
  });

  it('the restorer’s eccentric: bore in the three-jaw, throw 2 mm in the four-jaw, passes inspection', () => {
    const g = shop();
    const L = (c: Parameters<typeof G.latheCmd>[1]) => G.latheCmd(g, c);
    // --- three-jaw: face, drill 3/8, bore to Ø10, part off 16 long
    expect(G.chuckStock(g, 'stk-steel-2', 30)).toBeNull();
    L({ kind: 'spindle', rpm: 450, on: true });
    L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'dial', axis: 'top', grads: 10 }); L({ kind: 'face' });
    L({ kind: 'drill', dia: 9.525, depth: 25, label: '3/8' });
    L({ kind: 'tool', toolId: 'hss-boring' });
    L({ kind: 'jogZ', delta: -3 }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'jogZ', delta: 6 }); L({ kind: 'zero', axis: 'z' });
    const sim = () => g.lathe.sim!;
    const bore = () => 2 * sim().wp!.inner.r[Math.floor((sim().wp!.zEnd - 8) / 0.05)];
    // bore up to Ø10.0 in passes (dial reads radius: 0.0254 mm per division)
    for (let k = 0; k < 6 && bore() < 9.95; k++) {
      const div = Math.max(1, Math.round(((10.02 - bore()) / 2) / 0.0254));
      L({ kind: 'dial', axis: 'x', grads: -Math.min(div, 6) }); L({ kind: 'feedZ', to: -23 }); L({ kind: 'jogZ', delta: 26 });
    }
    expect(bore()).toBeGreaterThan(9.95);
    expect(bore()).toBeLessThan(10.08);
    L({ kind: 'tool', toolId: 'parting' });
    const zPart = sim().wp!.zEnd - 16 - 2;
    for (let i = 0; i < 200; i++) step(sim(), { ...idle(), dCross: -0.5 }, DT);
    step(sim(), { ...idle(), dCarriage: zPart - toolZ(sim()) }, DT);
    for (let i = 0; i < 20000 && g.parts.length === 0; i++) for (const e of step(sim(), { ...idle(), dCross: 0.15 }, DT).events) if (e.type === 'parted') G.addPartedPiece(g, e.piece);
    expect(g.parts.length).toBe(1);
    const blank = g.parts[0];
    expect(Math.abs(blank.wp.zEnd - 16)).toBeLessThan(0.1);
    G.unchuck(g);

    // --- four-jaw: flange in the jaws, the bored end out; throw it 2 mm towards jaw 1
    expect(G.mountChuck(g, 'four')).toBeNull();
    expect(G.chuckPart(g, blank.id, true, 7)).toBeNull();
    const zInd = sim().wp!.zEnd - 4;                            // indicator on the bar-size outside
    dialTo(g, zInd, 2.0, 0);
    const [j1, , j3] = readJaws(g, zInd);
    expect((j1 - j3) / 2).toBeCloseTo(2.0, 1);
    expect(sim().four!.offAxis).toBe(true);
    expect(sim().wp!.outer.r[Math.floor(zInd / 0.05)]).toBeCloseTo(12.7 + 2, 1); // the tool meets the swept outside

    // --- turn the boss to Ø18 about the spindle over the outer 8 mm: an interrupted cut until it's round
    L({ kind: 'tool', toolId: 'hss-rh' });
    L({ kind: 'spindle', rpm: 270, on: true });
    L({ kind: 'touchOff', axis: 'z' }); L({ kind: 'zero', axis: 'z' }); L({ kind: 'jogZ', delta: 3 });
    // one hand-fed pass to feel it: the tool is in the cut on part of each turn only
    for (let i = 0; i < 130; i++) step(sim(), { ...idle(), dCross: 1 }, DT);           // down to about r 13.5: inside the swing
    let interrupted = false;
    for (let i = 0; i < 400; i++) { const r = step(sim(), { ...idle(), dCarriage: -0.02 }, DT); interrupted ||= r.interrupted; }
    expect(interrupted).toBe(true);
    expect(sim().four!.cut).toBe(true);
    expect(adjustJaws(sim(), 0.1, 0)).toMatch(/cut in this setting/);
    L({ kind: 'jogZ', delta: 20 });
    // then the assist passes down to r 9.0
    L({ kind: 'jogZ', delta: -(toolZ(sim()) - (sim().wp!.zEnd - 2)) }); L({ kind: 'touchOff', axis: 'x' }); L({ kind: 'jogZ', delta: 6 });
    const rTouch = sim().wp!.outer.r[Math.floor((sim().wp!.zEnd - 2) / 0.05)];
    let togo = Math.round((rTouch - 9.0) / 0.0254);
    while (togo > 0) { const d = Math.min(togo, 30); L({ kind: 'dial', axis: 'x', grads: d }); L({ kind: 'feedZ', to: -8 }); L({ kind: 'jogZ', delta: 11 }); togo -= d; }
    L({ kind: 'spindle', rpm: 270, on: false });
    G.unchuck(g);

    // --- it's in the part's history now, and the solid says what it is
    const part = g.parts.find((p) => p.id === blank.id)!;
    expect(part.wp.geom?.settings.length).toBe(1);
    const c = contoursAt(buildSolid(W, part.wp.geom!), part.wp.zEnd - 4);
    const throwMm = Math.hypot(c.outside!.cx - c.bore!.cx, c.outside!.cy - c.bore!.cy);
    console.log('throw', throwMm.toFixed(3), 'boss Ø', c.outside!.dia.toFixed(3), 'bore Ø', c.bore!.dia.toFixed(3));
    expect(throwMm).toBeCloseTo(2.0, 1);
    expect(c.outside!.dia).toBeCloseTo(18.0, 0);

    // --- deliver
    const job = { ...keyJob('eccentric', g.day), status: 'active' as const };
    g.jobs.push(job);
    console.log('deliver:', G.deliverJob(g, job.id, [part.id]));
    const rep = job.result!.reports[0];
    console.log(rep.checks.map((k) => `${k.label}: ${k.actual}${k.ok ? '' : ' ✕'}`).join(' | '));
    expect(rep.checks.find((k) => k.label.startsWith('Throw'))!.ok).toBe(true);
    expect(rep.ok).toBe(true);
  }, 120_000);
});
