/**
 * game/freeplay — a shop with everything in it and nothing owing: every tool and machine owned and set right, bar for
 * nothing, no rent, nobody waiting. For learning a machine, or just making things.
 */
import { TOOLING_IDS, type ToolingQuality } from './tooling';
import { haveMade, PLANS, takePlan } from './design';
import { newTally } from './money';
import { adjustGib, applyTooling, buyItem, fillBoard, freeLathe, log, newGame, note, SHOP_ITEMS, type GameState } from './state';

export function freeShop(seed?: string): GameState {
  const g = newGame(seed ?? `free-${Date.now().toString(36)}`, { varied: false });
  g.free = true;
  g.jobs = []; g.notes = [];
  freeLathe(g);
  // the guides are there if they're asked for, not in the way
  Object.assign(g.flags, { tutStep: 'off', thStep: 'off', kwStep: 'off' });
  for (const it of SHOP_ITEMS) buyItem(g, it.id);
  // R1–R5, done well
  adjustGib(g);
  const sim = g.lathe.sim!, c = sim.cond;
  Object.assign(c, { backlashX: 0.05, tailOff: 0, tailLocks: true, bearing: 0.012, misalign: 2e-5, metricTrain: '127' });
  sim.x = { ...sim.x, b: 0.05, p: sim.x.s };
  Object.assign(g.lathe, { nutInstalled: true, tailLocked: true, tailLockQ: 1, tailAligned: true, bearingsAdjusted: true, bearingRunIn: true });
  // M1–M4
  Object.assign(g.mill!.cond, { bx: 0.03, by: 0.025, stiff: 9000, tram: 0, skew: 0 });
  Object.assign(g.mill!, { nutsDone: true, gibDone: true, tramDone: true, viseDone: true });
  const good: Partial<Record<string, ToolingQuality>> = { 'carriage-stop': { repeat: 0.005 }, 'bar-stop': { repeat: 0.005 }, mandrel: { dia: 15.86, diaMax: 15.865, tir: 0.005 } };
  for (const id of TOOLING_IDS) { Object.assign(g.tooling[id], { made: true, how: 'drawing', q: good[id] ?? { k: 0.2 } }); applyTooling(g, id); }
  // the shop's own drawings, all made; anything else is yours to design
  for (const pl of PLANS) { const d = takePlan(g, pl.id); if (typeof d !== 'string') haveMade(g, d); }
  g.blanks = 20;
  g.day = 1; g.minute = 0; g.log = []; g.notes = []; g.listings = []; g.today = newTally(); g.lastDay = undefined;
  g.lathe.spindleSeconds = 0;
  fillBoard(g);
  log(g, 'A shop with everything in it.');
  note(g, 'Free play', 'Everything here is yours and set right. Bar is free (Market), there’s no rent, and the jobs on the board have no dates on them. Take one, or just make chips.');
  return g;
}
