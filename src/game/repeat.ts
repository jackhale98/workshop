/**
 * game/repeat — once you've shown you can do it, the shop will do it again: the next pass on a thread you've got
 * going, and the rest of a batch like the first one that passed. You still choose the depth, still set the first
 * part up, and still answer for what comes out; it saves the winding, not the thinking.
 */
import { normal } from '../core/rng';
import { tool, threadDial, threadPitch, toolX, toolZ, type LatheState } from '../sim/lathe';
import { PHASE_TOL, step, wouldCut, type ManualInput } from '../sim/manual';
import { faceAt, likePart, solidAt, type Workpiece } from '../sim/workpiece';
import { SOUTHFIELD_9 } from '../content/equipment';
import { inspectLathePart, type Job } from './jobs';
import { addPartedPiece, liveTime, log, rngFor, spend, type GameState, type PartItem } from './state';

/* ---------------- the next pass on a thread ---------------- */

/** Passes by hand before the shop will do the next one for you: fewer once you've cut a thread that worked. [BAL] */
export const HAND_PASSES = 4;
export const handPassesNeeded = (g: GameState) => (g.lathe.tailLocked || g.flags.thNutGood ? 1 : HAND_PASSES);

/** Why the next pass can't be done for you, or null if it can. */
export function whyNotPass(g: GameState): string | null {
  const st = g.lathe.sim, wp = st?.wp;
  if (!st || !wp || st.thread.tpi == null) return 'Nothing being threaded.';
  if (tool(st).kind !== 'threading') return 'The threading tool isn’t in.';
  const t = wp.thread, need = handPassesNeeded(g);
  if (!t?.at || t.at.n < need) return `Cut ${need === 1 ? 'the first pass' : `the first ${need} passes`} by hand${t?.at ? ` (${t.at.n} so far)` : ''}.`;
  if (t.crossed) return 'That thread’s crossed: another pass won’t save it.';
  if (!t.phaseValid || Math.abs(t.tpi - st.thread.tpi) > 1e-9) return 'It’s lost its place: the thread’s been out of the chuck, or the gears are changed.';
  if (st.thread.metric && st.thread.halfNut !== 'closed') return 'On a metric thread the half-nut has to stay closed from the first pass to the last.';
  if (!st.thread.metric && st.thread.halfNut !== 'open') return 'Open the half-nut and wind the tool out first.';
  if (wouldCut(st, wp, toolZ(st), toolX(st) - 0.02)) return 'Wind the tool out of the thread first.';
  if (!st.thread.metric && !st.spindleOn) return 'Start the spindle first.';
  return null;
}

/** One pass, `div` divisions deeper on the top slide, just as you've been doing it. Returns what happened. */
export function nextPass(g: GameState, div: number): { ok: boolean; text: string } {
  const no = whyNotPass(g); if (no) return { ok: false, text: no };
  const st = g.lathe.sim!, wp = st.wp!, tr = wp.thread!, at = tr.at!, metric = !!st.thread.metric;
  const t0 = st.t, pitch = threadPitch(st)!;
  const bad: string[] = []; let cutting = 0, chattering = 0;
  const go = (inp: Partial<ManualInput>, dt: number) => {
    const r = step(st, { dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off', ...inp }, dt);
    for (const e of r.events) { if (e.type === 'crash' || e.type === 'warn') bad.push(e.message); if (e.type === 'parted') addPartedPiece(g, e.piece); }
    if (r.engaged) { cutting += dt; if (r.chatter) chattering += dt; }
    return r;
  };
  const out = 100 * st.x.mmPerGrad;
  const crossTo = (s: number) => go({ dCross: (st.x.s - s) / st.x.mmPerGrad }, 0.5);
  const start = wp.zEnd + (st.tail.centre?.seated ? 1 : 3);
  crossTo(at.xs + out);
  if (metric) {
    // back along the leadscrew in reverse
    st.spindleOn = true; st.spindleDir = -1;
    for (let i = 0; i < 4000 && toolZ(st) < start && st.spindleOn; i++) go({}, 0.05);
    st.spindleOn = false; st.spindleDir = 1;
  } else go({ dCarriage: start - toolZ(st) }, 1);
  // back in to the number, then the top slide in from outside it, so its slack is taken up
  crossTo(at.xs);
  const want = at.top - div * st.top.mmPerGrad;
  go({ dTop: (st.top.s - (want + out / 2)) / st.top.mmPerGrad }, 0.5);
  go({ dTop: (st.top.s - want) / st.top.mmPerGrad }, 0.5);
  if (metric) st.spindleOn = true;
  else if (!closeInStep(st, pitch, tr.phase, go)) return { ok: false, text: 'The dial never came round to the line. Try it by hand.' };
  for (let i = 0; i < 60_000 && st.spindleOn && st.carriage > at.zl; i++) go({}, 1 / 60);
  const stalled = !st.spindleOn;
  if (metric) st.spindleOn = false; else st.thread.halfNut = 'open';
  crossTo(at.xs + out);
  if (!metric && !stalled) { go({ dCarriage: start - toolZ(st) }, 1); crossTo(at.xs); }
  liveTime(g, st.t - t0 + 20, true, true);
  if (bad.length) return { ok: false, text: bad[0] };
  // a moment of it as the point bites is nothing; a pass full of it is
  const chatter = chattering > 0.2 * cutting;
  return { ok: !chatter, text: `Pass ${st.wp!.thread!.at!.n}: in ${div} more.${chatter ? ' It chattered: take less.' : ''}` };
}

/** Wait for a line on the thread dial that lands in the groove, and drop the half-nut in on it. */
function closeInStep(st: LatheState, pitch: number, phase: number, go: (i: Partial<ManualInput>, dt: number) => unknown): boolean {
  const revPerS = st.rpm / 60, dPerS = (revPerS * SOUTHFIELD_9.leadscrewTpi) / st.thread.tpi!;
  for (let k = 0; k < 200; k++) {
    const D = threadDial(st), wait = (Math.floor(D + 1e-6) + 1 - D) / dPerS;
    const m = (((st.carriage + pitch * (st.thread.rev + revPerS * wait) - phase) % pitch) + pitch) % pitch;
    if (Math.min(m, pitch - m) < PHASE_TOL / 3 && wait > 0.002) {
      go({}, wait - 0.001);
      st.thread.halfNut = 'closing';
      for (let i = 0; i < 20 && (st.thread.halfNut as string) !== 'closed'; i++) go({}, 0.0005);
      return (st.thread.halfNut as string) === 'closed';
    }
    go({}, wait + 0.0005);
  }
  return false;
}

/* ---------------- another like the first ---------------- */

const LEAST_GRIP = 15, BLADE = 2.5;
const isCopy = (p: PartItem) => p.id.startsWith('copy-');

/** The part the rest are copied from: made by hand, turned in one setting, and good to the drawing. */
export function firstOff(g: GameState, job: Job): PartItem | null {
  if (job.qty < 2 || job.stock || job.features.some((f) => !['od', 'id', 'length'].includes(f.kind))) return null;
  return g.parts.find((p) => !isCopy(p) && !p.tapped && !p.wp.geom && !p.wp.milled && !p.wp.thread && oneSetting(p.wp) && inspectLathePart(p.wp, job).ok) ?? null;
}
function oneSetting(wp: Workpiece) {
  const seen = new Set<number>();
  for (const s of [wp.outer, wp.inner]) for (let i = 0; i < wp.n; i++) if (solidAt(wp, i) && s.pass[i] > 0) seen.add(s.setup[i]);
  return seen.size <= 1;
}
/** Parts in the tray that would do for this job. */
export const goodFor = (g: GameState, job: Job) => g.parts.filter((p) => p.materialId === job.materialId && inspectLathePart(p.wp, job).ok).length;

/** Minutes for one more: the stops save measuring every shoulder. [BAL] */
export function copyMinutes(g: GameState, job: Job) {
  const stops = Number(g.tooling['carriage-stop'].made) + Number(g.tooling['bar-stop'].made);
  return Math.max(6, Math.round(((job.refHours * 60) / job.qty) * [1, 0.75, 0.5][stops]));
}

export function whyNotCopy(g: GameState, job: Job): string | null {
  const first = firstOff(g, job);
  if (!first) return 'Make the first one by hand, right to the drawing.';
  const st = g.lathe.sim, bar = st?.wp;
  if (!st || !bar || bar.origin || st.chuckKind !== 'three' || bar.geom) return 'Chuck the bar first.';
  if (bar.materialId !== first.materialId || Math.abs(bar.stockDia - first.wp.stockDia) > 0.3) return 'It wants the same bar as the first one.';
  if (bar.zEnd + bar.gripLength - first.wp.zEnd - BLADE < LEAST_GRIP) return 'Not enough of this bar left to hold. Chuck another.';
  if (Math.max(st.wear['hss-rh'] ?? 0, first.wp.inner.r.some((r) => r > 0) ? st.wear['hss-boring'] ?? 0 : 0) > 0.7) return 'The tool’s too worn to trust: touch it up on the grinder first.';
  return null;
}

/**
 * Another like the first off, from the bar in the chuck, on the same dial settings. It comes out as near as the
 * settings repeat: a few microns on the diameters, and on the length whatever the stops (or your eye) hold.
 */
export function makeCopy(g: GameState, job: Job): string | null {
  const no = whyNotCopy(g, job); if (no) return no;
  const st = g.lathe.sim!, bar = st.wp!, first = firstOff(g, job)!;
  const n = ((g.flags.copies as number | undefined) ?? 0) + 1; g.flags.copies = n;
  const r = rngFor(g, `copy:${n}`);
  const cs = g.tooling['carriage-stop'], bs = g.tooling['bar-stop'];
  const byStop = cs.made && bs.made;
  const sLen = byStop ? Math.hypot(cs.q.repeat ?? 0.01, bs.q.repeat ?? 0.01) : cs.made || bs.made ? 0.03 : 0.05;
  const wear = st.wear['hss-rh'] ?? 0;
  const bored = first.wp.inner.r.some((x) => x > 0);
  const piece = likePart(first.wp, `copy-${g.day}-${n}`, { outer: normal(r, 0.003 * wear, 0.004), inner: normal(r, 0, 0.005), length: normal(r, 0, sLen) });
  piece.pulledBy = byStop ? 'stop' : 'rule';
  // the bar it came from is that much shorter: out of the jaws first, then off the end
  const left = bar.zEnd + bar.gripLength - piece.zEnd - BLADE;
  bar.gripLength = Math.max(Math.min(bar.gripLength, LEAST_GRIP), bar.gripLength - piece.zEnd - BLADE);
  if (bar.zEnd > left - bar.gripLength) faceAt(bar, Math.max(1, left - bar.gripLength), { ra: 3.2, pass: -3, label: 'parted' });
  const min = copyMinutes(g, job);
  st.wear['hss-rh'] = Math.min(1.2, wear + 0.02);
  if (bored) st.wear['hss-boring'] = Math.min(1.2, (st.wear['hss-boring'] ?? 0) + 0.02);
  g.lathe.spindleSeconds += min * 30;
  for (const s of [cs, bs]) if (s.made) { s.uses += 1; s.minutesSaved += 2; }
  addPartedPiece(g, piece);
  log(g, `Made another for ${job.title}, on the first one’s settings.`);
  spend(g, min);
  return null;
}
