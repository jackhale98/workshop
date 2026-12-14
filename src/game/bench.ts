/**
 * game/bench — bench work and the drill press for the gate-latch bracket (D18; SIMULATION.md §9).
 * Sawing and filing are not geometrically simulated: they cost time and set a tolerance (§9.3).
 * Hole positions come from the layout (or jig) model plus drill wander (§9.1–9.2). [BAL][VERIFY]
 */
import { normal, type RngState } from '../core/rng';
import { MM_PER_INCH } from '../core/units';

export const GATE = {
  boltDia: (5 / 16) * MM_PER_INCH, // 7.94 mm
  spacing: 50.8,                    // true bolt spacing on the gate, mm (the broken sample's original)
};

export const BRACKET_DRILLS = [
  { id: 'd-5-16', label: '5/16 in (7.94 mm)', dia: (5 / 16) * MM_PER_INCH },
  { id: 'd-21-64', label: '21/64 in (8.33 mm)', dia: (21 / 64) * MM_PER_INCH },
  { id: 'd-11-32', label: '11/32 in (8.73 mm)', dia: (11 / 32) * MM_PER_INCH },
  { id: 'd-3-8', label: '3/8 in (9.53 mm)', dia: (3 / 8) * MM_PER_INCH },
];

export type LayoutTool = 'rule' | 'calipers';

export interface Jig {
  id: string;
  name: string;
  spacing: number;     // true spacing of its guide holes (its made error is frozen in)
  holeDia: number;
  uses: number;
  minutesSaved: number;
  madeDay: number;
}

export interface Bracket {
  id: string;
  spacing: number;
  holeDia: number;
  burr: boolean;
  filed: boolean;
  viaJig: string | null;
}

export interface BracketPlan {
  spacing: number;          // the value the player marks out, mm
  layout: LayoutTool;
  punch: boolean;
  drillId: string;
  deburr: boolean;
  file: boolean;
  jigId: string | null;
}

/** σ values [BAL][VERIFY] */
const SIGMA = { scribeRule: 0.15, scribeCal: 0.05, punch: 0.1, wanderPunched: 0.08, wanderUnpunched: 0.35, jigBush: 0.03 };
export const MINUTES = { saw: 5, file: 4, layout: 9, layoutCal: 13, punch: 1, drill: 4, deburr: 2, jigClamp: 0.5, jigMake: 6 };

export function measureSample(tool: LayoutTool, rng: RngState): { spacing: number; text: string; minutes: number } {
  if (tool === 'rule') {
    const v = Math.round((GATE.spacing + normal(rng, 0, 0.2)) / 0.5) * 0.5;
    return { spacing: v, text: `${v.toFixed(1)} mm (steel rule, ½ mm divisions)`, minutes: 1 };
  }
  const inches = Math.round(((GATE.spacing + normal(rng, 0, 0.03)) / MM_PER_INCH) / 0.001) * 0.001;
  return { spacing: inches * MM_PER_INCH, text: `${inches.toFixed(3)} in = ${(inches * MM_PER_INCH).toFixed(2)} mm (calipers, edge-to-edge minus one hole Ø)`, minutes: 2 };
}

/** Make one bracket (or a jig plate) following the plan. Returns the item and the minutes spent. */
export function makeBracket(plan: BracketPlan, jig: Jig | null, rng: RngState, id: string): { bracket: Bracket; minutes: number; steps: string[] } {
  const drill = BRACKET_DRILLS.find((d) => d.id === plan.drillId) ?? BRACKET_DRILLS[0];
  const steps: string[] = [];
  let minutes = MINUTES.saw;
  steps.push('Sawed a blank from 25 × 5 mm flat bar.');
  if (plan.file) { minutes += MINUTES.file; steps.push('Filed the ends square.'); }
  let spacing: number;
  if (jig) {
    minutes += MINUTES.jigClamp;
    spacing = jig.spacing + normal(rng, 0, SIGMA.jigBush) - normal(rng, 0, SIGMA.jigBush);
    steps.push(`Clamped in ${jig.name} and drilled through the guide holes.`);
  } else {
    minutes += plan.layout === 'rule' ? MINUTES.layout : MINUTES.layoutCal;
    const sScribe = plan.layout === 'rule' ? SIGMA.scribeRule : SIGMA.scribeCal;
    const holeErr = () => normal(rng, 0, sScribe) + (plan.punch ? normal(rng, 0, SIGMA.punch) : 0) +
      normal(rng, 0, plan.punch ? SIGMA.wanderPunched : SIGMA.wanderUnpunched);
    spacing = plan.spacing + holeErr() - holeErr();
    steps.push(`Blued and scribed centres ${plan.spacing.toFixed(2)} mm apart with the ${plan.layout === 'rule' ? 'steel rule and square' : 'calipers'}.`);
    if (plan.punch) { minutes += MINUTES.punch; steps.push('Centre-punched both marks.'); }
    else steps.push('Skipped the centre punch — the drill may wander.');
  }
  minutes += MINUTES.drill;
  const holeDia = drill.dia + Math.max(0.01, normal(rng, 0.05, 0.02));
  steps.push(`Drilled ${drill.label}.`);
  if (plan.deburr) { minutes += MINUTES.deburr; steps.push('Deburred both sides.'); }
  return { bracket: { id, spacing, holeDia, burr: !plan.deburr, filed: plan.file, viaJig: jig?.id ?? null }, minutes, steps };
}

export function makeJig(plan: BracketPlan, rng: RngState, id: string, day: number): { jig: Jig; minutes: number } {
  const { bracket, minutes } = makeBracket({ ...plan, deburr: true, file: true }, null, rng, id);
  return {
    jig: { id, name: 'Drill jig (gate bracket)', spacing: bracket.spacing, holeDia: bracket.holeDia, uses: 0, minutesSaved: 0, madeDay: day },
    minutes: minutes + MINUTES.jigMake,
  };
}

export interface BracketFit { fits: boolean; quality: 'good' | 'loose' | 'burr' | 'nofit'; note: string }

/** Judged by fit on the gate (D10): both 5/16 bolts must pass through. */
export function bracketFit(b: Bracket): BracketFit {
  const clearance = b.holeDia - GATE.boltDia;
  const spacingErr = Math.abs(b.spacing - GATE.spacing);
  if (clearance <= 0.12) return { fits: false, quality: 'nofit', note: `The ${GATE.boltDia.toFixed(2)} mm bolts jam in ${b.holeDia.toFixed(2)} mm holes — a bolt needs a clearance hole.` };
  if (spacingErr > clearance) return { fits: false, quality: 'nofit', note: `Holes are ${b.spacing.toFixed(2)} mm apart; the gate bolts are ${GATE.spacing.toFixed(2)} mm. With ${clearance.toFixed(2)} mm clearance only one bolt goes in.` };
  if (clearance > 1.3) return { fits: true, quality: 'loose', note: 'Fits, but it rattles on oversize holes.' };
  if (b.burr) return { fits: true, quality: 'burr', note: 'Fits, but the exit burrs stop it sitting flat against the post.' };
  return { fits: true, quality: 'good', note: 'Drops straight onto the bolts and sits flat.' };
}
