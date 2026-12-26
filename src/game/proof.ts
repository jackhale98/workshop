/**
 * game/proof — the shop's test piece: the same bar, cut the same way by the same hands, every time something on the
 * lathe changes. Run on the real sim with the lathe as it stands, on a copy, so what it shows is what the machine
 * does and not what a table says it ought to.
 *
 * Each part of it shows up one fault: the same dial number come at from both sides (the nut), and whether the slide
 * stays put when the cut leans on it (the gib); a length turned in the chuck (the headstock); a long one on the
 * centre (the tailstock); how deep a cut goes before it sings (the gib, the bearings, the tool block); and a turned
 * collar taken out and put back (the chuck).
 */
import { makeRng } from '../core/rng';
import { apply, toolX, toolZ, type LatheState, type MachineCommand } from '../sim/lathe';
import { DZ } from '../sim/workpiece';

export interface Proof {
  /** wound back to the same dial number: how far off the tool ends up, mm on Ø */
  back: number;
  /** come at that way, how far the slide gives when the cut leans on it, mm on Ø */
  slips: number;
  /** a 50 mm length turned in the chuck: how much bigger the free end is, mm on Ø */
  taper: number;
  /** a 100 mm length on the centre: one end against the other, mm on Ø (null: the tailstock won't hold a centre) */
  long: number | null;
  /** the deepest cut before it chatters, mm */
  sings: number;
  /** taken out of the three-jaw and put back: how far it runs out, mm TIR */
  runout: number;
}

const BAR = { id: 'proof', materialId: 'steel-1018', dia: 25.4 };
const RPM = 450;

/** The lathe as it stands, cleared for a test: nothing in it, a sharp tool, the three-jaw on, the gears on feeds. */
function bench(sim: LatheState, stickout: number, centre = false) {
  let st: LatheState = structuredClone({ ...sim, wp: null, four: null, dog: null });
  st.chuckKind = 'three'; st.toolId = 'hss-rh'; st.wear = { ...st.wear, 'hss-rh': 0 }; st.lube = 'oil'; st.feedIdx = 1;
  st.carriageStop = false; st.stopZ = null; st.rest = null; st.spindleOn = false; st.spindleDir = 1; st.compoundDeg = 0;
  st.tail = { drill: null, tip: 200, centre: null };
  st.thread = { ...st.thread, tpi: null, metric: null, halfNut: 'open' };
  st.rng = makeRng('proof');
  const go = (c: MachineCommand) => { const r = apply(st, c); st = r.state; return r.events; };
  go({ kind: 'chuck', stock: { ...BAR, length: stickout + 60 }, stickout });
  go({ kind: 'spindle', rpm: RPM, on: true });
  if (centre) {
    go({ kind: 'centreDrill', rFace: 2 }); go({ kind: 'spindle', rpm: RPM, on: false });
    go({ kind: 'centre', action: 'fit' }); go({ kind: 'centre', action: 'in' }); go({ kind: 'spindle', rpm: RPM, on: true });
  }
  const end = st.wp!.zEnd;
  const slide = (z: number) => go({ kind: 'jogZ', delta: z - toolZ(st) });
  // touch the bar and call it nought; `at` is where the dial stands, `mm` a move of the slide on the radius (in is +)
  go({ kind: 'dial', axis: 'x', grads: -40 }); slide(end - 3); go({ kind: 'touchOff', axis: 'x' });
  const per = st.x.mmPerGrad;
  let at = 0;
  const dial = (mm: number) => { go({ kind: 'dial', axis: 'x', grads: (mm - at) / per }); at = mm; };
  /** wind out past the slack, along, and in again to the number: the way it's done */
  const inTo = (mm: number, z: number) => { dial(Math.min(at, mm) - 1); slide(z); dial(mm); };
  const feed = (z: number) => go({ kind: 'feedZ', to: z - st.zZero });
  const dia = (z: number) => 2 * st.wp!.outer.r[Math.floor(z / DZ)];
  return { end, inTo, dial, slide, feed, dia, go, state: () => st };
}

export function cutProof(sim: LatheState): Proof {
  const taper = (() => {
    const b = bench(sim, 62);
    for (const [k, mm] of [0.9, 1.7, 2.1].entries()) { b.inTo(mm, b.end + 2); b.feed(b.end - 52 + 0.4 * k); }
    return b.dia(b.end - 1.5) - b.dia(b.end - 49.5);
  })();
  const [back, slips] = (() => {
    const b = bench(sim, 40);
    b.inTo(0.8, b.end + 2); b.feed(b.end - 26);
    b.inTo(1.2, b.end + 2);
    const inX = toolX(b.state());
    b.feed(b.end - 11);
    const wound = b.dia(b.end - 6);
    // a second collar: this time wound a good way past with the tool clear, and back to the same number
    b.dial(0); b.slide(b.end + 2); b.dial(2.4); b.dial(1.2);
    const outX = toolX(b.state());
    b.feed(b.end - 8);
    const lost = 2 * Math.abs(inX - outX);
    return [lost, Math.max(0, lost - Math.abs(b.dia(b.end - 4) - wound))];
  })();
  const long = (() => {
    if (!sim.cond.tailLocks) return null;
    const b = bench(sim, 112, true);
    for (const [k, mm] of [0.8, 1.4].entries()) { b.inTo(mm, b.end + 0.5); b.feed(b.end - 104 + 0.4 * k); }
    return Math.abs(b.dia(b.end - 3) - b.dia(b.end - 100));
  })();
  const sings = (() => {
    const quiet = (ap: number) => {
      const b = bench(sim, 62);
      b.inTo(ap, b.end + 1);
      const cut = b.feed(b.end - 3).find((e) => e.type === 'cut');
      return cut?.type === 'cut' && !cut.summary.chatter && !cut.summary.stall;
    };
    let lo = 0.1, hi = 4;
    for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if (quiet(mid)) lo = mid; else hi = mid; }
    return lo;
  })();
  return { back, slips, taper, long, sings, runout: sim.cond.chuckTir };
}
