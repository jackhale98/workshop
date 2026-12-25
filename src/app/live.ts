/**
 * app/live — the real-time loop for manual machining. Reads the player's hands (handwheel drags,
 * held keys, levers) every animation frame, steps the simulation, books shop time, drives the live
 * sound and publishes the view at ~30 Hz.
 */
import { caption, getRoot, liveCommit, liveSave, toast } from './store';
import * as G from '../game/state';
import { adjustJaws, step, wouldCut, JAW_MM_PER_REV, WHEEL, type FrameReport, type ManualInput } from '../sim/manual';
import { getWasm } from '../geom/wasm';
import { tool, toolX, toolZ } from '../sim/lathe';
import { audio } from '../audio/cutting';

export const hands = {
  carriageDeg: 0,
  crossDeg: 0,
  topDeg: 0,
  quillDeg: 0,
  /** accumulated visual wheel angles */
  angle: { carriage: 0, quill: 0 },
  keys: new Set<string>(),
  powerFeed: 'off' as ManualInput['powerFeed'],
  warp: 1,
  geared: false,
  /** four-jaw: chuck-key turns on jaw pairs 1–3 and 2–4 (degrees), and the chuck turned by hand */
  jaw13Deg: 0,
  jaw24Deg: 0,
  chuckDeg: 0,
};

let raf = 0;
let last = 0;
let publishAcc = 0;
let clockAcc = 0;
let engagedAcc = false;
let wasEngaged = false;
let wasChatter = false;
let wasRub = false;
let wasInterrupted = false;
let lastRaysRefresh = 0;
let lastRemoved = 0;
let atStop = false;
const lastCap: Record<string, number> = {};
/** Onset captions at most every 4 s per kind, so a flickering condition doesn't churn the screen. */
function onset(kind: string, text: string, level: string) {
  const now = performance.now();
  if (now - (lastCap[kind] ?? -1e9) < 4000) return;
  lastCap[kind] = now;
  caption(text, level);
}

const SUB = 1 / 120;
/** The hand and the wheel's own inertia spread a drag over time (τ ≈ 70 ms) instead of jumping. */
const TAU = 0.07;
const pending = { carriage: 0, cross: 0, top: 0, quill: 0 };

function keyRates(dt: number) {
  const k = hands.keys;
  const fine = k.has('Shift') ? 0.2 : 1;
  // degrees of wheel rotation per second while a key is held
  if (k.has('ArrowLeft')) hands.carriageDeg -= 360 * 0.5 * fine * dt;   // anticlockwise: left, towards the chuck
  if (k.has('ArrowRight')) hands.carriageDeg += 360 * 0.5 * fine * dt;  // clockwise: right, towards the tailstock
  // the profile view has the tool above the work, so ↓ brings it down onto the work (in) and ↑ lifts it out
  if (k.has('ArrowDown')) hands.crossDeg += 360 * 0.25 * fine * dt;     // in
  if (k.has('ArrowUp')) hands.crossDeg -= 360 * 0.25 * fine * dt;       // out
  if (k.has('[')) hands.topDeg += 360 * 0.1 * fine * dt;
  if (k.has(']')) hands.topDeg -= 360 * 0.1 * fine * dt;
  if (k.has('PageDown')) hands.quillDeg += 360 * 0.5 * fine * dt;
  if (k.has('PageUp')) hands.quillDeg -= 360 * 0.5 * fine * dt;
}

let day = 0;
/** Everything out of your hands: wheels, keys, levers, and any turn still to be taken up. */
function letGo() {
  hands.carriageDeg = hands.crossDeg = hands.topDeg = hands.quillDeg = hands.jaw13Deg = hands.jaw24Deg = 0;
  hands.keys.clear(); hands.powerFeed = 'off'; hands.warp = 1;
  pending.carriage = pending.cross = pending.top = pending.quill = 0;
  clockAcc = 0; engagedAcc = false;
}

function frame(now: number) {
  raf = requestAnimationFrame(frame);
  const realDt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const root = getRoot();
  const g = root.game;
  const sim = g.lathe.sim;
  if (!sim || g.lathe.seized || root.ui.screen !== 'lathe') return;
  // a new morning: nobody's holding anything, and nothing's running
  if (g.day !== day) { letGo(); day = g.day; audio.motorOff(); }
  // a card's open over the machine: hands off it (what's already feeding carries on)
  if (root.ui.modal || root.ui.morning) { hands.keys.clear(); hands.carriageDeg = hands.crossDeg = hands.topDeg = hands.quillDeg = 0; if (!sim.spindleOn) return; }
  // the feed is geared from the spindle: when that stops, the lever drops out
  if (!sim.spindleOn && hands.powerFeed !== 'off') hands.powerFeed = 'off';
  keyRates(realDt);

  // four-jaw: the chuck key on a pair of jaws (only with the spindle stopped, and before cutting)
  if (hands.jaw13Deg || hands.jaw24Deg) {
    const msg = adjustJaws(sim, (hands.jaw13Deg / 360) * JAW_MM_PER_REV, (hands.jaw24Deg / 360) * JAW_MM_PER_REV);
    hands.jaw13Deg = hands.jaw24Deg = 0;
    if (msg) onset('jaws', msg, 'warn');
    liveCommit();
  }
  // a part with a history needs its rays from its solid after the jaws move (a few per second at most)
  if (sim.four?.raysStale && getWasm() && now - lastRaysRefresh > 250) { lastRaysRefresh = now; G.refreshFourRays(g); }

  // proximity gearing on the carriage wheel (D21): the wheel gears down near/in the work
  const wp = sim.wp;
  const near = !!wp && (sim.live.engaged || wouldCut(sim, wp, toolZ(sim) - 1.5, toolX(sim) + (tool(sim).kind === 'boring' ? -0.3 : 0.3)));
  hands.geared = near;
  hands.angle.carriage += hands.carriageDeg;
  hands.angle.quill += hands.quillDeg;
  pending.carriage += hands.carriageDeg; pending.cross += hands.crossDeg; pending.top += hands.topDeg; pending.quill += hands.quillDeg;
  hands.carriageDeg = hands.crossDeg = hands.topDeg = hands.quillDeg = 0;
  const kRel = 1 - Math.exp(-realDt / TAU);
  const take = (k: keyof typeof pending) => { const v = Math.abs(pending[k]) < 0.01 ? pending[k] : pending[k] * kRel; pending[k] -= v; return v; };
  // clockwise (+deg) moves the carriage to the right, towards the tailstock (+Z), as it reads on screen
  // gear down only while cutting or closing in on the work (moving left); backing off right is full speed
  const cDeg = take('carriage');
  const geared = lastRemoved > 1e-3 || (near && cDeg < 0);
  hands.geared = near;
  const carriageMm = (cDeg / 360) * WHEEL.carriageMmPerRev * (geared ? 1 / 6 : 1);
  const crossGrads = (take('cross') / 360) * WHEEL.crossGradsPerRev;
  const topGrads = (take('top') / 360) * WHEEL.topGradsPerRev;
  const quillMm = (take('quill') / 360) * WHEEL.quillMmPerRev;

  // time can run faster while the machine feeds itself: the power feed, or the leadscrew with the half-nut closed
  const simDt = realDt * (hands.powerFeed !== 'off' || sim.thread?.halfNut === 'closed' ? hands.warp : 1);
  const n = Math.max(1, Math.ceil(simDt / SUB));
  let rep: FrameReport | null = null;
  const agg = { removed: 0, engaged: false };
  for (let i = 0; i < n; i++) {
    const r = step(sim, {
      dCarriage: carriageMm / n, dCross: crossGrads / n, dTop: topGrads / n, dQuill: quillMm / n, powerFeed: hands.powerFeed,
    }, simDt / n);
    agg.removed += r.removed;
    agg.engaged ||= r.engaged;
    for (const e of r.events) {
      if (e.type === 'parted') { G.addPartedPiece(g, e.piece); toast(`Parted off a ${e.piece.zEnd.toFixed(1)} mm piece — it’s in your parts tray.`, 'good'); }
      else if (e.type === 'crash') { toast(e.message, 'bad'); caption(`✕ ${e.message}`, 'bad'); }
      else if (e.type === 'warn') { toast(e.message, 'warn'); caption(`♪ ${e.message}`, 'warn'); }
      else if (e.type === 'info') caption(e.message, 'info');
    }
    if (r.touch) { g.flags.tutTouched = true; if (sim.toolId === 'hss-thread60') g.flags.thTouched = true; caption('♪ tick — the tool just marks the work. Zero the dial here if this is your reference.', 'info'); if (!root.ui.muted) audio.tick(); }
    if (r.knockedOff) { hands.powerFeed = 'off'; caption('♪ clack — the feed knocked off against the stop', 'info'); }
    // one use per approach: re-armed once the carriage has backed 2 mm away from the stop
    if (r.atStop && !atStop) { G.noteStopUse(g); atStop = true; }
    if (atStop && (sim.stopZ == null || sim.carriage > sim.stopZ + 2)) atStop = false;
    if (r.stall) { hands.powerFeed = 'off'; audio.motorOff(); }
    // a blocked move ends the hand motion: drop what's left of the drag instead of re-trying it
    if (r.blocked || r.stall) { pending.carriage = pending.cross = pending.top = pending.quill = 0; }
    rep = r;
  }
  if (!rep) return;
  rep.removed = agg.removed;
  lastRemoved = agg.removed;
  rep.engaged = agg.engaged;

  // captions on onsets (redundant cues for every sound, GAME_DESIGN §24)
  if (rep.engaged && !wasEngaged) onset('cut', `♪ cutting — ${rep.chip === 'silver' ? 'bright' : `${rep.chip}-coloured`} chips`, 'info');
  if (rep.chatter && !wasChatter) onset('chatter', `♪ chatter (~${Math.round(rep.chatterHz)} Hz) — less depth, less stickout, or snug the gib`, 'warn');
  if (rep.rub && !wasRub) onset('rub', '♪ squeal — the tool is rubbing, not cutting. Feed positively.', 'warn');
  if (rep.interrupted && !wasInterrupted) G.flagBinder(g, 'interrupted-cut');
  if (rep.interrupted && !wasInterrupted) onset('interrupted', `♪ tick-tick-tick — an interrupted cut: the tool meets the high side ${Math.round(rep.coverage * 100)}% of each turn. Light cuts until it runs round.`, 'warn');
  wasEngaged = rep.engaged; wasChatter = rep.chatter; wasRub = rep.rub; wasInterrupted = rep.interrupted;

  if (!root.ui.muted) audio.live(rep, sim.spindleOn);

  // shop time and power (D23: doing costs time; the clock moves while the machine runs or the hands move)
  const moving = carriageMm !== 0 || crossGrads !== 0 || topGrads !== 0 || quillMm !== 0 || hands.powerFeed !== 'off';
  if (sim.spindleOn || moving) clockAcc += simDt;
  engagedAcc ||= rep.engaged;
  if (clockAcc > 1) {
    G.liveTime(g, clockAcc, sim.spindleOn, engagedAcc);
    clockAcc = 0; engagedAcc = false;
    liveSave();
    // the day ran out under the cut: the machine's been stopped, and this frame's view is of yesterday
    if (g.day !== day) { letGo(); day = g.day; audio.motorOff(); liveCommit({ live: null }); return; }
  }

  publishAcc += realDt;
  if (publishAcc > 1 / 30 || rep.engaged || moving) {
    publishAcc = 0;
    liveCommit({ live: rep });
  }
}

export function startLive() {
  if (raf) return;
  const { game, ui } = getRoot();
  if (game.lathe.sim?.spindleOn && !ui.muted) audio.motorOn(game.lathe.sim.rpm);
  last = performance.now(); day = game.day;
  raf = requestAnimationFrame(frame);
}
export function stopLive() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  const owing = clockAcc, was = engagedAcc;
  letGo();
  clockAcc = owing; engagedAcc = was;
  audio.silence();
  const g = getRoot().game;
  if (clockAcc > 0 && g.lathe.sim) { G.liveTime(g, clockAcc, g.lathe.sim.spindleOn, engagedAcc); clockAcc = 0; liveSave(); liveCommit(); }
}
