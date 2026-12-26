/** The spine of a career: what the shop can hold, what's in the way, how it got here, and the same cut before and after. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import { adjustGib } from '../src/game/gib';
import { bestHelp, holdDef, HOLDS, holdsNow, holdText, noticeSteps, stepBefore, whatChanged } from '../src/game/accuracy';
import { cutProof } from '../src/game/proof';
import { freeing, oilCup, OIL_POINTS, rock, stage } from '../src/game/free';
import { envelope, migrate, whatsWrong } from '../src/persistence/save';
import { finishOf } from '../src/ui/living';

const shop = (seed = 'acc') => { const g = G.newGame(seed); G.freeLathe(g); g.flags.tutStep = 'off'; g.cash = 2000; noticeSteps(g); return g; };
const nut = (g: G.GameState) => { const s = g.lathe.sim!; g.lathe.nutInstalled = true; s.cond.backlashX = 0.05; s.x = { ...s.x, b: 0.05, p: s.x.s }; };
const own = (g: G.GameState, id: 'big-dial' | 'test-bar' | 'soft-jaws', k = 0.3) => { Object.assign(g.tooling[id], { made: true, how: 'drawing', q: { k } }); G.applyTooling(g, id); };

describe('how close the shop can work', () => {
  it('says what’s most in the way from the side that’s the limit, and the sum of the machine’s errors is the machine’s share', () => {
    const g = shop(), od = holdsNow(g).od;
    const machine = od.terms.filter((t) => !t.eye), sum = machine.reduce((a, t) => a + t.mm, 0), eye = od.terms.find((t) => t.eye);
    expect(eye).toBeTruthy();
    expect(od.mm).toBeCloseTo(Math.max(sum, eye!.mm), 6);
    // the limit's named from whichever is the bigger
    expect(od.top).toBe(eye!.mm >= sum ? eye!.label : machine.reduce((a, t) => (t.mm > a.mm ? t : a)).label);
    // with the slide put right it's the calipers that are the limit, till there's a micrometer
    nut(g); adjustGib(g);
    const cal = holdsNow(g).od; expect(cal.top).toBe(cal.terms.find((t) => t.eye)!.label);
    g.instruments.push('mic-0-1');
    const now = holdsNow(g).od, m = now.terms.filter((t) => !t.eye);
    expect(now.mm).toBeLessThan(cal.mm);
    expect(now.top).toBe(m.reduce((a, t) => (t.mm > a.mm ? t : a)).label);
  });
  it('the best next thing really is better, and the figure only goes the right way as they’re done', () => {
    const g = shop();
    for (const h of HOLDS) { const b = bestHelp(g, h.id); if (b) expect(b.to).toBeLessThan(isFinite(b.from) ? b.from : Infinity); }
    let last = holdsNow(g).od.mm;
    for (const fix of [() => nut(g), () => { g.instruments.push('mic-0-1'); }, () => adjustGib(g), () => own(g, 'big-dial'), () => own(g, 'test-bar')]) {
      fix(); const now = holdsNow(g).od.mm; expect(now).toBeLessThanOrEqual(last + 1e-9); last = now;
    }
    expect(last).toBeLessThan(0.035);
  });
  it('says a thing can’t be done yet rather than giving it a number', () => {
    const g = shop();
    expect(holdText(holdDef('mill'), holdsNow(g).mill.mm)).toBe('can’t yet');
    expect(holdText(holdDef('od'), 0.04)).toBe('±0.020'); expect(holdText(holdDef('true'), 0.04)).toBe('0.040 run-out');
  });
});

describe('the record of how it got here', () => {
  it('a step for each thing, once, with what it leaned on', () => {
    const g = shop();
    expect(g.steps.map((s) => s.kind)).toEqual(['found']);
    nut(g); const s = noticeSteps(g)!;
    expect([s.id, s.kind]).toEqual(['cross-nut', 'made']); expect(noticeSteps(g)).toBeNull();
    g.instruments.push('mic-0-1'); expect(noticeSteps(g)!.kind).toBe('bought');
    adjustGib(g); noticeSteps(g); g.lathe.sim!.cond.tailLocks = true; g.lathe.tailLocked = true; noticeSteps(g); g.lathe.sim!.cond.tailOff = 0.01; g.lathe.tailAligned = true; noticeSteps(g);
    G.endDay(g); own(g, 'test-bar'); const d = noticeSteps(g)!;
    expect(d.day).toBe(g.day); expect(d.on).toContain('mic-0-1'); expect(d.on).toContain('tailstock'); expect(d.on).not.toContain(d.key);
    expect(d.can.od!).toBeLessThan(stepBefore(g, d.key)!.can.od!);
    expect(g.steps.every((x) => x.on.every((k) => g.steps.some((y) => y.key === k)))).toBe(true);
  });
  it('an old career gets how it was found and everything since, not a step apiece', () => {
    const g = shop('old'); nut(g); adjustGib(g); g.instruments.push('mic-0-1', 'dti');
    const env = JSON.parse(JSON.stringify(envelope(g))); env.saveVersion = 13; delete env.game.steps;
    const m = migrate(env).game;
    expect(m.steps).toEqual([]); expect(whatsWrong(m)).toBeNull();
    expect(noticeSteps(m)).toBeNull();
    expect(m.steps.map((s: { id: string }) => s.id)).toEqual(['found', 'before']); expect(m.steps[1].also!.length).toBe(4);
    own(m, 'big-dial'); expect(noticeSteps(m)!.id).toBe('big-dial');
  });
  it('nothing’s recorded while it’s seized', () => { const g = G.newGame('stuck'); expect(noticeSteps(g)).toBeNull(); expect(g.steps).toEqual([]); });
});

describe('the same bit of bar, cut the same way', () => {
  it('leaves the lathe as it was, and comes out the same every time', () => {
    const g = shop(), was = JSON.stringify(g.lathe.sim);
    const a = cutProof(g.lathe.sim!), b = cutProof(g.lathe.sim!);
    expect(a).toEqual(b); expect(JSON.stringify(g.lathe.sim)).toBe(was);
  });
  it('each fix shows up in the test that’s about it', () => {
    const g = shop(), p0 = cutProof(g.lathe.sim!);
    nut(g); const p1 = cutProof(g.lathe.sim!); expect(p1.back).toBeLessThan(p0.back / 2);
    adjustGib(g); const p2 = cutProof(g.lathe.sim!); expect(p2.slips).toBeLessThan(0.02); expect(p2.sings).toBeGreaterThan(p1.sings);
    expect(p2.long).toBeNull();
    g.lathe.sim!.cond.tailLocks = true; g.lathe.tailLocked = true; const p3 = cutProof(g.lathe.sim!); expect(p3.long).not.toBeNull();
    g.lathe.sim!.cond.tailOff = 0.01; g.lathe.tailAligned = true; expect(Math.abs(cutProof(g.lathe.sim!).long!)).toBeLessThan(Math.abs(p3.long!) / 4);
    const p4 = cutProof(g.lathe.sim!); own(g, 'test-bar'); expect(cutProof(g.lathe.sim!).taper).toBeLessThan(p4.taper / 2);
    own(g, 'soft-jaws'); expect(cutProof(g.lathe.sim!).runout).toBeLessThan(p4.runout / 2);
  });
  it('the card shows the thing that changed', () => {
    const g = shop(); nut(g); const s = noticeSteps(g)!, was = stepBefore(g, s.key)!;
    expect(whatChanged(was, s).proof.map((x) => x.line.key)).toContain('back');
  });
});

describe('freeing it by hand', () => {
  it('won’t give dry, gives a bit more each rock once it’s oiled, and costs the same as leaving it to itself', () => {
    const g = G.newGame('stuck'), clock = g.minute;
    expect(stage(g)).toBe('chuck'); const arc = freeing(g).arc;
    expect(rock(g)).toMatch(/oil/); expect(freeing(g).arc).toBe(arc);
    OIL_POINTS.forEach((_, i) => oilCup(g, i)); oilCup(g, 0); expect(freeing(g).oiled).toHaveLength(OIL_POINTS.length);
    expect(migrate(JSON.parse(JSON.stringify(envelope(g)))).game.lathe.freeing).toEqual(g.lathe.freeing);   // half done, and saved
    let n = 0; while (stage(g) === 'chuck') { const a = freeing(g).arc; rock(g); n++; expect(freeing(g).arc).toBeGreaterThan(a); }
    expect(g.lathe.seized).toBe(true);
    while (stage(g) !== 'done') { rock(g); n++; expect(n).toBeLessThan(20); }
    expect(g.lathe.seized).toBe(false); expect(g.lathe.freeing).toBeUndefined();
    const h = G.newGame('stuck'); G.freeLathe(h);
    expect(g.minute - clock).toBe(h.minute - clock); expect(rock(g)).toBe('');
  });
});

it('the drawing shows the finish that’s there', () => {
  expect([finishOf(false, 0.5, 0), finishOf(true, 0.5, 0), finishOf(true, 1.6, 0), finishOf(true, 3.2, 0), finishOf(true, 6.3, 0), finishOf(true, 0.5, 1)]).toEqual(['stock', 'bright', 'smooth', 'plain', 'rough', 'chatter']);
});
