/** The way into making your own tools: the notes, the binder, the shop's Next line; and readings that stay with their piece. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import * as D from '../src/game/design';
import { objective, wayUp } from '../src/game/story';
import { generateJob } from '../src/game/jobgen';
import { makeRoundStock } from '../src/sim/workpiece';
import { toolZ } from '../src/sim/lathe';
import { makeRng } from '../src/core/rng';
import { BINDER, BINDER_CHAPTERS } from '../src/content/binder';

function started(seed = 'story') {
  const g = G.newGame(seed); G.freeLathe(g);
  for (const j of g.jobs) j.status = 'delivered';
  g.flags.firstCut = g.flags.measured = g.flags.nutNote = true;
  g.lathe.nutInstalled = g.lathe.tailLocked = g.lathe.tailAligned = true;
  return g;
}

describe('the way into your own tools', () => {
  it('the drawer by the grinder comes up once two jobs are out of the door, and only once', () => {
    const g = started(); g.jobs = [g.jobs[0]]; g.jobs[0].status = 'delivered';
    G.storyCheck(g);
    expect(g.flags.benchNote).toBeUndefined();
    g.jobs.push({ ...g.jobs[0], id: 'second' });
    G.storyCheck(g); G.storyCheck(g);
    expect(g.notes.filter((n) => n.binder === 'own-tools')).toHaveLength(1);
    expect(g.notes.filter((n) => n.binder === 'working-closer')).toHaveLength(1);
  });

  it('every binder page is in a chapter, and every note’s page exists', () => {
    const listed = BINDER_CHAPTERS.flatMap((c) => c.pages);
    expect(Object.keys(BINDER).filter((id) => !listed.includes(id))).toEqual([]);
    expect(listed.filter((id) => !BINDER[id])).toEqual([]);
  });

  it('Next names the job that’s out of reach and the tool that would let you do it, then follows the making', () => {
    const g = started('next'); g.flags.benchNote = g.flags.closerNote = true;
    for (const i of ['mic-0-1', 'tele-gauge', 'dti']) if (!g.instruments.includes(i)) g.instruments.push(i);
    const rng = makeRng('next'); let j = generateJob(g, rng, 3);
    for (let i = 0; i < 400 && j.gen!.arch !== 'grooved'; i++) j = generateJob(g, rng, 3);
    expect(j.gen!.arch).toBe('grooved');
    g.jobs.push(j);
    const w = wayUp(g)!;
    expect(w.job.id).toBe(j.id); expect(w.step.where).toBe('design'); expect(w.step.design).toBe('groover');
    expect(objective(g)).toContain(j.title);
    const d = D.takePlan(g, 'clip-blade') as D.Design;
    expect(objective(g)).toMatch(/drawn up/);
    D.startGrind(g, d.id); expect(objective(g)).toMatch(/on the grinder/);
  });
});

describe('a reading belongs to the piece it was taken on', () => {
  it('goes with the piece when it’s parted off, and doesn’t follow the bar', () => {
    const g = started('readings');
    G.chuckStock(g, g.stock.find((s) => s.materialId === 'steel-1018' && s.length > 100)!.id, 60);
    const r = G.measureOnLathe(g, 'calipers', { kind: 'od', s: 5 });
    expect(typeof r).not.toBe('string');
    const on = g.readings[0].on!; expect(on).toMatch(/^bar:/);
    const piece = { ...structuredClone(g.lathe.sim!.wp!), id: 'piece-1' };
    G.addPartedPiece(g, piece);
    expect(g.readings[0].on).toBe('piece-1');
  });
});

describe('small ones that used to go wrong', () => {
  it('touching off with the helper counts for the first-job guide, the same as by hand', () => {
    const g = started('assist');
    G.chuckStock(g, g.stock.find((s) => s.materialId === 'steel-1018' && s.length > 100)!.id, 60);
    G.latheCmd(g, { kind: 'jogZ', delta: 50 - toolZ(g.lathe.sim!) }); G.latheCmd(g, { kind: 'spindle', on: true, rpm: 270 });
    expect(g.flags.tutTouched).toBeFalsy();
    G.latheCmd(g, { kind: 'touchOff', axis: 'x' });
    expect(g.flags.tutTouched).toBe(true);
  });

  it('a poor cross-slide nut can be swapped for a better one', () => {
    const g = G.newGame('nut'); G.freeLathe(g); g.hasTap = true;
    const nut = (id: string, bore: number) => {
      const wp = makeRoundStock({ id, materialId: 'bronze-932', dia: 19.02, stickout: 25.4, gripLength: 0, boreDia: bore, chuckE: 0, setup: 1 });
      g.parts.push({ id, label: id, materialId: 'bronze-932', wp, madeDay: 1, tapped: true });
    };
    nut('loose', 10.95); nut('good', 10.45);
    expect(typeof G.installNut(g, 'loose')).not.toBe('string');
    const slack = g.lathe.sim!.x.b;
    expect(typeof G.installNut(g, 'good')).not.toBe('string');
    expect(g.lathe.sim!.x.b).toBeLessThan(slack);
  });
});
