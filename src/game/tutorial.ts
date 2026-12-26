/**
 * game/tutorial — the guided first job (the hinge pin). A skippable coach that points at the right
 * control, explains the one idea each step needs, and reacts to what the player actually does
 * (overshoot into backlash, feeding too fast, chatter, too much stickout). Pure: predicates over the
 * game state and the last live frame. Progress is a high-water mark in g.flags.tutStep.
 */
import type { GameState } from './state';
import type { FrameReport } from '../sim/manual';
import { diaByDial, maxOD, toolX, toolZ, xDialGrads } from '../sim/lathe';
import { cuttingSpeed } from '../sim/physics';
import { zoneStats } from '../sim/workpiece';
import { MM_PER_INCH } from '../core/units';
import { material } from '../content/materials';
import { KEYWAY_STEPS } from './keywayGuide';

export interface CoachCtx { g: GameState; live: FrameReport | null }
export interface CoachStep {
  id: string;
  /** where the step happens */
  screen: 'shop' | 'jobs' | 'lathe' | 'mill';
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

export const TARGET_DIA = 14.92; // aim for the middle of 15.00 +0 / −0.15
/** What one cross-slide division takes off the DIAMETER (0.001 in on the radius, ×2). The tutorial talks only in this. */
export const MM_PER_DIV_DIA = 2 * 0.001 * MM_PER_INCH;

export const PIN_STEPS: CoachStep[] = [
  {
    id: 'accept', screen: 'jobs', target: 'nav:jobs', title: 'Read the job',
    text: () => 'Mrs. Okafor’s gate hinge pin: Ø15 mm and 50 mm long. It has to come out between Ø14.85 and Ø15.00 — a hair under 15 so it slides into the hinge. Open her job, look at the drawing, and accept it.',
    done: ({ g }) => pin(g)?.status !== 'offered',
  },
  {
    id: 'free', screen: 'lathe', tab: 'restore', target: 'btn:free', title: 'Free the lathe',
    text: () => 'The Southfield is seized with old oil and rust; nothing’s broken. Put oil in each cup, rock the chuck back and forth till it comes round, then work the carriage along the bed the same way. Don’t force it.',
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
    text: ({ g }) => `Same again: carriage right past the end, wind in about 40 more, feed left to the line. Keep going until Ø by dial reads about 15.3 mm — leave a little for a finishing pass. (Ø by dial now: ${dialDia(g).toFixed(2)} mm.)`,
    done: ({ g }) => (odAt(g, 45) ?? 99) < 15.8,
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
    done: ({ g }) => (odAt(g, 45) ?? 99) <= 15.0 + 0.03,
  },
  {
    id: 'blade', screen: 'lathe', tab: 'setup', target: 'btn:tool-parting', title: 'Fit the parting blade',
    text: () => 'Setup → the parting blade. It sits in the toolpost differently from the turning tool, so your Z zero doesn’t fit it — the readout is out by the difference. Next you’ll touch the blade off on the end of the bar.',
    done: ({ g }) => sim(g)?.toolId === 'parting' || pin(g)?.status === 'delivered',
  },
  {
    id: 'bladeZero', screen: 'lathe', tab: 'machine', target: 'wheel:carriage', title: 'Touch the blade off in Z',
    text: () => 'Stop the spindle. Wind the cross-slide in until the blade’s tip is a little below the pin’s surface (watch the view) — still just past the end. Crank the carriage left until the blade stops against the end of the bar, then press Zero Z here. Now Z 0 is the blade’s left side at the end of the bar.',
    done: ({ g }) => !!g.flags.bladeZeroed || pin(g)?.status === 'delivered',
  },
  {
    id: 'part', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Part it off',
    text: () => 'Wind the cross-slide out clear of the bar, then move the carriage left to Z −52: 50 for the pin plus 2 for the blade — the orange “part here” line. Start the spindle and feed the cross-slide in slowly and steadily until the pin drops off. A parting blade can’t move sideways in the cut.',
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

/** Advance the running guide past every step that is already done. Returns true if it moved. */
export function advanceCoach(g: GameState, live: FrameReport | null): boolean {
  const a = activeGuide(g);
  if (!a) return false;
  const { guide } = a;
  let i = a.idx;
  const start = i;
  if (guide.id === 'pin') {
    // players who already finished the pin (older saves) skip straight to the last step
    const nextIdx = PIN_STEPS.findIndex((st) => st.id === 'next');
    if (pin(g)?.status === 'delivered' && i < nextIdx) i = nextIdx;
  }
  while (i < guide.steps.length && guide.steps[i].done({ g, live })) i++;
  if (i === start) return false;
  g.flags[guide.flag] = i >= guide.steps.length ? 'done' : i;
  return true;
}

/** Reactions to what the player is doing right now (shown above the step text). */
export interface CoachHint { id: 'stickout' | 'speed' | 'backlash' | 'feed' | 'chatter' | 'crossed' | 'pastEnd' | 'drag'; text: string }
export function coachHints({ g, live }: CoachCtx): CoachHint[] {
  if (activeGuide(g)?.guide.id === 'thread') return threadHints({ g, live });
  if (activeGuide(g)?.guide.id === 'keyway') return [];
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

/* ================= the first thread (R3, the tailstock clamp stud) ================= */

const STUD_LEN = 50, THREAD_LEN = 20, STUD_OD = 12.55;
const isStudBar = (g: GameState) => { const w = wp(g); return !!w && w.materialId === 'steel-1018' && Math.abs(w.stockDia - 12.7) < 0.05; };
const topDiv = (g: GameState) => { const s = sim(g)!; return (s.top.zero - s.top.s) / s.top.mmPerGrad; };
const passes = (g: GameState) => wp(g)?.thread?.passes ?? 0;
const pastStart = (g: GameState) => { const s = sim(g); const w = wp(g); return !!s && !!w && toolZ(s) > w.zEnd + 1.5; };

export const THREAD_STEPS: CoachStep[] = [
  {
    id: 'chuck', screen: 'lathe', tab: 'setup', target: 'btn:chuck', title: 'Chuck the ½ in bar',
    text: () => `Choose the ½ in bar (Ø12.7) and set the stickout to about 60 mm: ${STUD_LEN} for the stud, 2 for the parting blade, a little spare.`,
    done: ({ g }) => isStudBar(g) && wp(g)!.zEnd >= STUD_LEN + 4,
  },
  {
    id: 'turn', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Turn the thread’s outside Ø',
    text: ({ g }) => `Right-hand tool, 760 rpm. Touch off, zero the dial (Ø here 12.7), then from past the end wind in 3 divisions and take one pass to the dashed line. That’s Ø${STUD_OD}: a thread’s crests sit a hair under size. (Ø by dial ${dialDia(g).toFixed(2)})`,
    done: ({ g }) => { const d = odAt(g, 10); return d != null && d < 12.64 && d > 12.2; },
  },
  {
    id: 'tool', screen: 'lathe', tab: 'setup', target: 'btn:tool-hss-thread60', title: 'Fit the threading tool',
    text: () => 'Setup → the 60° threading tool. It’s ground to the thread’s angle; the cut takes its shape.',
    done: ({ g }) => sim(g)?.toolId === 'hss-thread60',
  },
  {
    id: 'gears', screen: 'lathe', tab: 'setup', target: 'btn:gears', title: 'Set the change gears',
    text: () => 'Change gears → 13 TPI. The leadscrew now turns in step with the spindle: once the half-nut is closed, each turn of the work moves the carriage one thread.',
    done: ({ g }) => sim(g)?.thread.tpi === 13,
  },
  {
    id: 'compound', screen: 'lathe', tab: 'setup', target: 'btn:compound', title: 'Swing the top slide',
    text: () => 'Top slide → swung to 29½°. The depth goes on with the top slide, so the tool feeds in along one flank and cuts on its leading edge — cleaner than plunging straight in.',
    done: ({ g }) => (sim(g)?.compoundDeg ?? 0) > 0,
  },
  {
    id: 'speed', screen: 'lathe', tab: 'machine', target: 'btn:spindle', title: 'Slow right down',
    text: () => 'Pick 55 rpm (back gear) and start the spindle. Threading isn’t about speed — you need time to open the half-nut at the end of the thread.',
    done: ({ g }) => !!sim(g)?.spindleOn && (sim(g)!.rpm <= 95),
  },
  {
    id: 'touch', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Find the surface',
    text: () => 'Crank the carriage left until the point is a few mm onto the turned end, then wind the cross-slide in slowly until it just ticks the work.',
    done: ({ g }) => !!g.flags.thTouched,
  },
  {
    id: 'zero', screen: 'lathe', tab: 'machine', target: 'btn:zeroX', title: 'Zero the cross-slide',
    text: () => 'Press Zero X dial. 0 on this dial is your number for every pass: you’ll always wind back in to 0. The depth comes from the top slide.',
    done: ({ g }) => !!g.flags.thZeroed,
  },
  {
    id: 'start', screen: 'lathe', tab: 'machine', target: 'wheel:carriage', title: 'Back to the start',
    text: () => 'Crank the carriage right until the point is 3–5 mm past the end of the bar. Every pass starts from here.',
    done: ({ g }) => pastStart(g),
  },
  {
    id: 'infeed', screen: 'lathe', tab: 'machine', target: 'wheel:top', title: 'First depth on the top slide',
    text: ({ g }) => `Turn the top-slide wheel clockwise about 8 divisions. That’s the first cut — the deepest one; they get lighter as the thread gets deeper. (Top slide: ${topDiv(g).toFixed(0)} div.)`,
    done: ({ g }) => topDiv(g) >= 6,
  },
  {
    id: 'engage', screen: 'lathe', tab: 'machine', target: 'btn:halfnut', title: 'Drop the half-nut in on a number',
    text: () => 'Watch the thread dial. As a numbered line comes up to the red mark, close the half-nut (or H). 13 is odd: any numbered line, never a half line. Pick one and use it every pass.',
    done: ({ g }) => sim(g)?.thread.halfNut === 'closed',
  },
  {
    id: 'open', screen: 'lathe', tab: 'machine', target: 'btn:halfnut', title: 'Open it at the line',
    text: () => 'The leadscrew has the carriage — hands off. Open the half-nut when the point reaches the dashed “thread ends” line. Don’t be late: it won’t stop by itself.',
    done: ({ g }) => sim(g)?.thread.halfNut === 'open',
  },
  {
    id: 'back', screen: 'lathe', tab: 'machine', target: 'wheel:cross', title: 'Out, back, in to 0',
    text: ({ g }) => `Wind the cross-slide OUT a full turn (the first ~15 divisions are just slack), crank the carriage back past the end, then wind in to 0. Dragging the point back over the thread shaves the crests. (Dial ${xDialGrads(sim(g)!).toFixed(0)} div)`,
    done: ({ g }) => passes(g) >= 1 && pastStart(g) && Math.abs(xDialGrads(sim(g)!)) < 1.5,
  },
  {
    id: 'repeat', screen: 'lathe', tab: 'machine', target: 'wheel:top', title: 'Again, lighter each time',
    text: ({ g }) => `That’s the loop. Repeat it, lighter each time on the top slide (7, 6, 5, 5, 4, 4, 3, 3…): close on your number, open at the line, out, back, in to 0. About 55 divisions in all; try the nut at 50. (Top slide ${topDiv(g).toFixed(0)} div, ${passes(g)} pass${passes(g) === 1 ? '' : 'es'})`,
    done: ({ g }) => topDiv(g) >= 48,
  },
  {
    id: 'nut', screen: 'lathe', tab: 'measure', target: 'btn:trynut', title: 'Try the nut',
    text: () => 'Stop the spindle, then Measure → Try the clamp nut. Won’t start or binds? Another pass or two of 1–2 divisions, and try again. Stop as soon as it runs on.',
    done: ({ g }) => !!g.flags.thNutGood,
  },
  {
    id: 'part', screen: 'lathe', tab: 'setup', target: 'btn:tool-parting', title: 'Part off the stud',
    text: () => `Fit the parting blade (the gears can stay) and part off at the “part here” line, ${STUD_LEN} mm from the end. Remember: open half-nut, and the blade only moves straight in.`,
    done: ({ g }) => g.parts.some((p) => !!p.wp.thread) || !!g.lathe.tailLocked,
  },
  {
    id: 'fit', screen: 'lathe', tab: 'restore', target: 'btn:fitstud', title: 'Fit it',
    text: () => 'Restore → R3 → Fit it. The tailstock locks solid now — your drilled holes will come out truer. That’s your first single-point thread.',
    done: ({ g }) => !!g.lathe.tailLocked,
  },
];

function threadHints({ g, live }: CoachCtx): CoachHint[] {
  const out: CoachHint[] = [];
  const s = sim(g), w = wp(g);
  if (!s || !w) return out;
  if (w.thread?.crossed) out.push({ id: 'crossed', text: 'That pass crossed the thread: the half-nut dropped in out of step (a half line, or a different number). The nut won’t like it. Part this length off as scrap and start again on the next bit of bar.' });
  if (s.thread.halfNut === 'closed' && toolZ(s) < w.zEnd - THREAD_LEN - 0.5) out.push({ id: 'pastEnd', text: 'Open the half-nut — you’re past the end of the thread!' });
  if (s.spindleOn && s.thread.tpi && s.toolId === 'hss-thread60' && s.rpm > 160) out.push({ id: 'speed', text: `${s.rpm} rpm is too fast to open the half-nut in time. Use 55 or 95.` });
  if (live?.engaged && live.removed > 0 && s.thread.halfNut === 'open' && (w.thread?.passes ?? 0) >= 1 && s.toolId === 'hss-thread60' && toolX(s) < w.stockDia / 2) {
    out.push({ id: 'drag', text: 'The point is dragging over the thread — wind the cross-slide out a full turn before you crank back.' });
  }
  return out;
}

export interface Guide { id: 'pin' | 'thread' | 'keyway'; flag: 'tutStep' | 'thStep' | 'kwStep'; title: string; steps: CoachStep[] }
export const GUIDES: Guide[] = [
  { id: 'pin', flag: 'tutStep', title: 'First job', steps: PIN_STEPS },
  { id: 'thread', flag: 'thStep', title: 'First thread', steps: THREAD_STEPS },
  { id: 'keyway', flag: 'kwStep', title: 'First keyway', steps: KEYWAY_STEPS },
];

/** The guide that's running (the first job's takes precedence), with its current step. */
export function activeGuide(g: GameState): { guide: Guide; idx: number } | null {
  for (const guide of GUIDES) {
    const v = g.flags[guide.flag];
    if (typeof v !== 'number' && !(guide.id === 'pin' && v === undefined)) continue;
    const i = typeof v === 'number' ? v : 0;
    if (i < guide.steps.length) return { guide, idx: i };
  }
  return null;
}

/** Start (or restart) the first-thread guide. */
export function startThreadGuide(g: GameState) {
  g.flags.thStep = 0;
  delete g.flags.thTouched; delete g.flags.thZeroed; delete g.flags.thNutGood;
}
