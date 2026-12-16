/**
 * game/demo — a ready-made shop for trying things without earning them first. The milling demo: the lathe
 * freed, the vertical slide, end mills, an indicator and the worn mill all bought, turned shafts and pins in
 * the tray, and four milling jobs on the bench. The store never saves a demo over the career.
 */
import { makeRoundStock } from '../sim/workpiece';
import type { Job } from './jobs';
import { startKeywayGuide } from './keywayGuide';
import { buyItem, freeLathe, newGame, note, type GameState } from './state';

function part(g: GameState, id: string, label: string, dia: number, len: number, materialId = 'steel-1018') {
  const wp = makeRoundStock({ id, materialId, dia, stickout: len, gripLength: 0, chuckE: 0, setup: 1 });
  g.parts.push({ id, label, materialId, wp, madeDay: g.day, tapped: false });
}

const job = (j: Omit<Job, 'kind' | 'units' | 'offeredDay' | 'status' | 'qty'> & { qty?: number }): Job =>
  ({ kind: 'lathe', units: 'metric', offeredDay: 1, status: 'active', qty: 1, ...j }) as Job;

export function millDemo(): GameState {
  const g = newGame('demo-mill');
  freeLathe(g);
  g.flags.tutStep = 'off'; g.flags.thStep = 'off';
  startKeywayGuide(g);
  g.flags.nutNote = true; g.flags.demo = true;
  g.cash = 1200;
  for (const id of ['vslide', 'endmills', 'dti', 'mill']) buyItem(g, id);
  g.cash = 300; // enough for a collet chuck and an edge finder, to see what they change

  part(g, 'demo-shaft-60', 'Shaft Ø20 × 60 (for the keyway)', 19.98, 60);
  part(g, 'demo-shaft-60b', 'Shaft Ø20 × 60 (a spare)', 19.98, 60);
  part(g, 'demo-pin-16', 'Pin Ø16 × 40 (for the flat)', 15.98, 40);
  part(g, 'demo-pin-12', 'Pin Ø12 × 50 (for the cross-hole)', 11.96, 50);
  part(g, 'demo-shaft-140', 'Shaft Ø20 × 140 (too long for the slide)', 19.98, 140);

  g.jobs.push(
    job({
      id: 'demo-keyed', customer: 'makerspace', title: 'Keyed shaft Ø20, 5 mm key',
      brief: 'A pulley shaft: Ø20 × 60 with a 5 mm keyway, 2.8 deep, from 5 to 30 from the end. Try it on the vertical slide first: in the three-jaw the end mill runs out and the slot comes out wide.',
      materialId: 'steel-1018', pay: 85, refHours: 2.5, deadlineDay: 10,
      features: [
        { kind: 'od', label: 'Shaft Ø', s0: 1.5, s1: 58.5, nominal: 20, plus: 0, minus: 0.05 },
        { kind: 'keyway', label: 'Keyway', s0: 5, s1: 30, nominal: 5, plus: 0.05, minus: 0, depth: 2.8, dPlus: 0.1, dMinus: 0, sym: 0.05 },
        { kind: 'length', label: 'Length', nominal: 60, plus: 0.3, minus: 0.3 },
      ],
    }),
    job({
      id: 'demo-flat', customer: 'neighbour', title: 'D-flat pin Ø16',
      brief: 'A pin for a knob on a grub screw: a flat 15 long at one end, 14.0 across. Take it in two or three sweeps across with a 10 mm end mill.',
      materialId: 'steel-1018', pay: 45, refHours: 1.4, deadlineDay: 10,
      features: [
        { kind: 'od', label: 'Pin Ø', s0: 16, s1: 38.5, nominal: 16, plus: 0, minus: 0.05 },
        { kind: 'flat', label: 'Flat', s0: 0, s1: 15, nominal: 14, plus: 0.05, minus: 0.05 },
        { kind: 'length', label: 'Length', nominal: 40, plus: 0.3, minus: 0.3 },
      ],
    }),
    job({
      id: 'demo-clevis', customer: 'boatyard', title: 'Clevis pin Ø12 × 50',
      brief: 'A clevis pin with a Ø4 hole across, 6 from one end, for the split pin. Centre drill first or the drill skids off the round.',
      materialId: 'steel-1018', pay: 40, refHours: 1.2, deadlineDay: 10,
      features: [
        { kind: 'od', label: 'Pin Ø', s0: 1.5, s1: 48.5, nominal: 12, plus: 0, minus: 0.08 },
        { kind: 'xhole', label: 'Split-pin hole', s: 6, dia: 4, pos: 0.15 },
        { kind: 'length', label: 'Length', nominal: 50, plus: 0.3, minus: 0.3 },
      ],
    }),
    job({
      id: 'demo-long', customer: 'modelclub', title: 'Long keyed shaft Ø20 × 140',
      brief: 'The same keyway on a 140 shaft: too long for the vertical slide, so it’s the mill. Do M1–M4 first (Mill → The mill → Restore) and see what changes.',
      materialId: 'steel-1018', pay: 110, refHours: 3, deadlineDay: 12,
      features: [
        { kind: 'od', label: 'Shaft Ø', s0: 1.5, s1: 138.5, nominal: 20, plus: 0, minus: 0.05 },
        { kind: 'keyway', label: 'Keyway', s0: 5, s1: 30, nominal: 5, plus: 0.05, minus: 0, depth: 2.8, dPlus: 0.1, dMinus: 0, sym: 0.05 },
        { kind: 'length', label: 'Length', nominal: 140, plus: 0.5, minus: 0.5 },
      ],
    }),
  );
  note(g, 'Demo shop', 'A shop set up for milling: the vertical slide, end mills, an indicator and a worn mill are yours, and the parts in the tray are already turned. Nothing here is saved — your own career is untouched. Start at Mill → On the lathe.');
  return g;
}
