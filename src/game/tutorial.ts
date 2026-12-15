/**
 * game/tutorial — the guided first job (the hinge pin). A skippable coach that points at the right
 * control, explains the one idea each step needs, and reacts to what the player actually does
 * (overshoot into backlash, feeding too fast, chatter, too much stickout). Pure: predicates over the
 * game state and the last live frame. Progress is a high-water mark in g.flags.tutStep.
 */
import type { GameState } from './state';
import type { FrameReport } from '../sim/manual';
import { diaByDial, maxOD, toolZ, xDialGrads } from '../sim/lathe';
import { cuttingSpeed } from '../sim/physics';
import { zoneStats } from '../sim/workpiece';
import { MM_PER_INCH } from '../core/units';
import { material } from '../content/materials';

export interface CoachCtx { g: GameState; live: FrameReport | null }
export interface CoachStep {
  id: string;
  /** where the step happens */
  screen: 'shop' | 'jobs' | 'lathe';
  /** lathe tab the step happens in */
  tab?: 'setup' | 'machine' | 'measure' | 'restore';
  /** data-coach id of the control to highlight */
  target?: string;
  title: string;
  text: (c: CoachCtx) => string;
  done: (c: CoachCtx) => boolean;
}

const pin = (g: GameState) => g.jobs.find((j) => j.key === 'hingepin');
const sim = (g: GameState) => g.lathe.sim;
const wp = (g: GameState) => g.lathe.sim?.wp ?? null;
/** True mean OD around s mm from the end face (used only for progress, never shown). */
const odAt = (g: GameState, s: number) => { const w = wp(g); return w ? zoneStats(w, s - 1.5, s + 1.5, 'od')?.mean ?? null : null; };
const dialDia = (g: GameState) => { const s = sim(g)!; return diaByDial(s) ?? 25.4 - 2 * xDialGrads(s) * 0.001 * MM_PER_INCH; };
const overWork = (g: GameState) => { const s = sim(g); const w = wp(g); return !!s && !!w && toolZ(s) < w.zEnd - 2; };
const pastEnd = (g: GameState) => { const s = sim(g); const w = wp(g); return !!s && !!w && toolZ(s) > w.zEnd + 0.3; };
const lastOd = (g: GameState) => g.readings.find((r) => r.ok && r.target.kind === 'od');

export const TARGET_DIA = 15.80; // aim for the middle of 15.875 +0 / −0.15
/** What one cross-slide division takes off the DIAMETER (0.001 in on the radius, ×2). The tutorial talks only in this. */
export const MM_PER_DIV_DIA = 2 * 0.001 * MM_PER_INCH;

export const PIN_STEPS: CoachStep[] = [
  {
    id: 'accept', screen: 'jobs', target: 'nav:jobs', title: 'Read the job',
    text: () => 'Mrs. Okafor’s gate hinge pin. She says “5/8 inch”; on your drawing that’s Ø15.88 mm. Everything from here is in millimetres: the pin must come out between Ø15.73 and Ø15.88, and 50 mm long. Open her job, look at the drawing, and accept it.',
    done: ({ g }) => pin(g)?.status !== 'offered',
  },
  {
    id: 'free', screen: 'lathe', tab: 'restore', target: 'btn:free', title: 'Free the lathe',
    text: () => 'The Southfield is seized with old oil and rust. Restore → Free it: clean the ways and screws, oil everything, work it loose.',
    done: ({ g }) => !g.lathe.seized,
  },
  {
    id: 'chuck', screen: 'lathe', tab: 'setup', target: 'btn:chuck', title: 'Chuck the bar',
    text: () => 'Choose the 150 mm mild steel bar (it’s Ø25.4 mm) and set the stickout to about 60 mm: 50 for the pin, 2 for the parting blade, a little spare. No more than you need — the further it sticks out, the more it springs away from the tool.',
    done: ({ g }) => !!wp(g) && wp(g)!.materialId === 'steel-1018' && wp(g)!.zEnd >= 54,
  },
  {
    id: 'spindle', screen: 'lathe', tab: 'machine', target: 'btn:spindle', title: 'Start the spindle',
    text: ({ g }) => `Pick 450 rpm in the speed box — right for a high-speed-steel tool in mild steel at this size. Faster burns the tool; slower is safe but slow. (Now: ${sim(g)!.rpm} rpm.) Then start the spindle.`,
    done: ({ g }) => !!sim(g)?.spindleOn && (sim(g)!.rpm === 450 || sim(g)!.rpm === 270),
  },
  {
    id: 'over', screen: 'lathe', tab: 'machine', target: 'wheel:carriage', title: 'Bring the tool over the work',
    text: () => 'Turn the carriage wheel anticlockwise to move the tool left until it’s 3–5 mm onto the bar — above it, not touching. The wheel gears down 6:1 as you get close.',
    done: ({ g }) => overWork(g),
  },
  {
    id: 'touch', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Touch off',
    text: () => 'Turn the cross-slide wheel clockwise, slowly, to bring the tool in. Stop at the “tick” — the moment it just marks the spinning bar. That light mark is your reference.',
    done: ({ g }) => !!g.flags.tutTouched,
  },
  {
    id: 'zero', screen: 'lathe', tab: 'machine', target: 'btn:zeroX', title: 'Zero the dial',
    text: () => 'Type 25.4 in “Ø here” (the bar’s diameter) and press Zero X dial. From now on the dial counts divisions from the surface. One division takes 0.05 mm off the diameter — the tool cuts both sides of the spinning bar.',
    done: ({ g }) => !!g.flags.tutZeroed,
  },
  {
    id: 'backoff', screen: 'lathe', tab: 'machine', target: 'wheel:carriage', title: 'Back off to the right',
    text: () => 'Turn the carriage wheel clockwise to move the tool right, past the end of the bar. Leave the cross-slide where it is.',
    done: ({ g }) => pastEnd(g),
  },
  {
    id: 'windin', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Set a roughing cut',
    text: ({ g }) => `Wind the cross-slide in about 40 divisions — a bit over a third of a turn. 40 × 0.05 = 2 mm off the diameter: a good roughing cut. (Dial ${xDialGrads(sim(g)!).toFixed(0)} div · Ø by dial ${dialDia(g).toFixed(2)} mm.)`,
    done: ({ g }) => pastEnd(g) && xDialGrads(sim(g)!) >= 25,
  },
  {
    id: 'pass', screen: 'lathe', tab: 'machine', target: 'wheel:carriage', title: 'Take the pass',
    text: () => 'Feed left: turn the carriage wheel anticlockwise steadily — or throw “◀ Carriage” on the power feed and knock it off yourself. Stop at the orange dashed line: 52 mm in, the pin plus the parting blade.',
    done: ({ g }) => (odAt(g, 45) ?? 99) < 24.9,
  },
  {
    id: 'rough', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Rough it down',
    text: ({ g }) => `Same again: carriage right past the end, wind in about 40 more, feed left to the line. Keep going until Ø by dial reads about 16.2 mm — leave a little for a finishing pass. (Ø by dial now: ${dialDia(g).toFixed(2)} mm.)`,
    done: ({ g }) => (odAt(g, 45) ?? 99) < 16.6,
  },
  {
    id: 'measure', screen: 'lathe', tab: 'measure', target: 'btn:measure', title: 'Measure before the last pass',
    text: () => 'Stop the spindle — never put an instrument on spinning work. Measure tab: dial calipers, Outside Ø, turn the position dial to about 25 mm from the end, and Take reading. (These calipers are marked in inches; the mm value is shown beside the reading.) The dial tells you what you asked for; the calipers tell you what you got.',
    done: ({ g }) => !!g.flags.tutMeasured,
  },
  {
    id: 'finish', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Finishing pass',
    text: ({ g }) => {
      const r = lastOd(g);
      if (!r) return 'Measure first.';
      const div = Math.max(0, (r.mm - TARGET_DIA) / MM_PER_DIV_DIA);
      return `The calipers read Ø${r.mm.toFixed(2)} mm. Aim for Ø${TARGET_DIA.toFixed(2)}, the middle of the tolerance: (${r.mm.toFixed(2)} − ${TARGET_DIA.toFixed(2)}) ÷ 0.05 ≈ ${Math.round(div)} divisions. Restart the spindle, wind in ${Math.round(div)} more, and take a slow pass — slower feed, better finish.`;
    },
    done: ({ g }) => (odAt(g, 45) ?? 99) <= 15.875 + 0.03,
  },
  {
    id: 'part', screen: 'lathe', tab: 'setup', target: 'btn:tool-parting', title: 'Part it off',
    text: () => 'Setup → fit the parting blade; it comes up just past the end. Machine: move the carriage left until the blade sits on the orange “part here” line (Z ≈ −55 on the readout), start the spindle, and feed the cross-slide in slowly and steadily until the pin drops off. A parting blade can’t move sideways in the cut.',
    done: ({ g }) => g.parts.some((p) => p.materialId === 'steel-1018') || pin(g)?.status === 'delivered',
  },
  {
    id: 'deliver', screen: 'jobs', target: 'nav:jobs', title: 'Deliver it',
    text: () => 'Jobs → Gate hinge pin → Deliver, and choose your pin. She’ll check it against the drawing.',
    done: ({ g }) => pin(g)?.status === 'delivered',
  },
  {
    id: 'next', screen: 'lathe', tab: 'restore', target: 'btn:backlash', title: 'Your first part',
    text: () => 'The inspection report shows how close you got. Now: Restore → Check backlash. Wind the cross-slide in, then out, and count the divisions before the slide moves. That lost motion is a worn nut — your first restoration.',
    done: ({ g }) => !!g.flags.backlashChecked,
  },
];

export const MEASURE_STEP = PIN_STEPS.findIndex((s) => s.id === 'measure');

/** Current step index (high-water mark), or -1 when the coach is off/finished. */
export function coachIndex(g: GameState): number {
  const v = g.flags.tutStep;
  if (v === 'off' || v === 'done') return -1;
  const i = typeof v === 'number' ? v : 0;
  return i >= PIN_STEPS.length ? -1 : i;
}

/** Advance past every step that is already done. Returns true if it moved. */
export function advanceCoach(g: GameState, live: FrameReport | null): boolean {
  let i = coachIndex(g);
  if (i < 0) return false;
  const start = i;
  // players who already finished the pin (older saves) skip straight to the last step
  const nextIdx = PIN_STEPS.findIndex((s) => s.id === 'next');
  if (pin(g)?.status === 'delivered' && i < nextIdx) i = nextIdx;
  while (i < PIN_STEPS.length && PIN_STEPS[i].done({ g, live })) i++;
  if (i === start) return false;
  g.flags.tutStep = i >= PIN_STEPS.length ? 'done' : i;
  return true;
}

/** Reactions to what the player is doing right now (shown above the step text). */
export interface CoachHint { id: 'stickout' | 'speed' | 'backlash' | 'feed' | 'chatter'; text: string }
export function coachHints({ g, live }: CoachCtx): CoachHint[] {
  const out: CoachHint[] = [];
  const push = (id: CoachHint['id'], text: string) => out.push({ id, text });
  const s = sim(g), w = wp(g);
  if (!s || !w || g.lathe.seized) return out;
  if (w.zEnd > 80 && w.materialId === 'steel-1018' && coachIndex(g) >= 0) push('stickout', `That’s ${w.zEnd.toFixed(0)} mm sticking out — about ${(w.zEnd / maxOD(w)).toFixed(1)} diameters. It’ll spring away from the tool. Unchuck and grip it shorter (≈60 mm).`);
  if (s.spindleOn && w) {
    const vc = cuttingSpeed(s.rpm, maxOD(w));
    const m = material(w.materialId);
    if (vc > m.hssSpeed[1] * 1.45) push('speed', `${s.rpm} rpm is too fast for a high-speed-steel tool in ${m.name} at this size — it will overheat and dull. Try ${w.materialId === 'steel-1018' ? 450 : 'a slower speed'}.`);
  }
  if (g.flags.tutZeroed && s.x.lastDir === 1 && s.x.s - s.x.p > 0.05 && toolZ(s) < w.zEnd) {
    push('backlash', `You wound the cross-slide back out. The first ${Math.round(s.x.b / s.x.mmPerGrad)} or so divisions only take up slack (backlash) — the dial turns, the tool doesn’t. If you went past your number, back out half a turn, then come in again to it.`);
  }
  if (live?.engaged && live.f > 0.3 && live.removed > 0 && s.thread?.halfNut !== 'closed') push('feed', `Easy on the wheel — you’re feeding faster than about 0.3 mm per turn of the spindle. 0.1–0.2 is a good roughing feed; slower still for finishing.`);
  if (live?.chatter) push('chatter', 'That screech is chatter: the setup is vibrating. Take a lighter cut, or shorten the stickout.');
  return out;
}
