/**
 * sim/mill — manual milling, by handwheel: on the lathe with a vertical slide (the end mill in the chuck,
 * the work in a little vise on the slide), or on a small vertical mill. Three slides through the same screw
 * and nut model as the lathe (backlash, dials), a cutter that runs out in whatever holds it, a machine that
 * gives under the cut, a head that may not be square to the table (tram) and a vise that may not be square
 * to the travel (skew).
 *
 * The cut is recorded, not voxelised: every step of the cutter below the surface leaves a stamp
 * (position, floor height, effective radius) in the PART's frame, and the drawing's features are measured
 * from the stamps exactly. A coarse height map of the top surface (kept outside the state, rebuilt from the
 * stamps) only tells the cutter how much metal it is in, for the load, the spring and the chatter.
 *
 * Part frame: u along the axis from the part's end (the drawing's s), v across, w up from the axis (round)
 * or the centre (square). Tool position in it: u = x.p + off.x, v = y.p + off.y + skew·u, w = z.p + off.z.
 */
import { makeRng, normal, split, type RngState } from '../core/rng';
import { material } from '../content/materials';
import { dialReading, makeSlide, turnDial, zeroDial, type SlideState } from './mechanism';

export type Axis = 'x' | 'y' | 'z';
export type MillKind = 'vslide' | 'mill';

export interface MillCond {
  /** backlash on each slide, mm */
  bx: number; by: number; bz: number;
  /** how stiff the machine is at the cutter, N/mm */
  stiff: number;
  /** the cutter's eccentricity in its holder, mm (half the TIR) */
  runout: number;
  /** the spindle's tilt across the table (tram), rad: one side of the cutter cuts deeper */
  tram: number;
  /** the vise's angle to the long travel, rad: a slot wanders across the part as it goes */
  skew: number;
}

export interface MillDef {
  kind: MillKind; name: string;
  axes: Record<Axis, { label: string; mmPerGrad: number; hint: string }>;
  /** the longest and thickest part the setup holds, mm */
  maxLen: number; maxSize: number;
  /** a full-width cut deeper than this × the cutter's diameter chatters; deeper than snapDepth × dia breaks it */
  chatterDepth: number; snapDepth: number;
}

export const MILL_DEFS: Record<MillKind, MillDef> = {
  vslide: {
    kind: 'vslide', name: 'Vertical slide on the Southfield',
    axes: {
      x: { label: 'Along', mmPerGrad: 0.0254, hint: 'the cross-slide moves the work along under the cutter' },
      y: { label: 'Across', mmPerGrad: 0.0254, hint: 'the vertical slide raises it across the cutter' },
      z: { label: 'Depth', mmPerGrad: 0.03175, hint: 'the leadscrew by hand feeds the carriage into the cutter' },
    },
    maxLen: 90, maxSize: 32, chatterDepth: 0.35, snapDepth: 1.2,
  },
  mill: {
    kind: 'mill', name: 'Linley No. 2 vertical mill',
    axes: {
      x: { label: 'Table X', mmPerGrad: 0.0254, hint: 'the table: the long travel' },
      y: { label: 'Saddle Y', mmPerGrad: 0.0254, hint: 'the saddle: in and out' },
      z: { label: 'Knee Z', mmPerGrad: 0.0254, hint: 'the knee: up into the cutter' },
    },
    maxLen: 220, maxSize: 60, chatterDepth: 0.9, snapDepth: 2.2,
  },
};

export interface MillTool { id: string; kind: 'endmill' | 'drill' | 'centre'; dia: number }
export interface MillWork {
  shape: 'round' | 'square'; size: number; len: number; materialId: string;
  /** a turned part's radius every 0.5 mm along u (else size / 2 all along) */
  prof?: number[];
  /** a block or flat bar: its width (across, v) and thickness (up, w) as it first went in */
  rect?: { w: number; t: number };
  /** how far it's been turned in the vise since it first went in, degrees (with the error of setting it) */
  angle?: number;
}
/** What the cutter left, in the part's frame: stamps of [u, v, w, r, kind, angle] (kind 0 end mill, 1 drill, 2 centre; angle: how the part was turned in the vise, degrees). */
export interface MillRecord { stamps: number[]; tram: number }

export interface MillState {
  id: string;
  kind: MillKind;
  cond: MillCond;
  x: SlideState; y: SlideState; z: SlideState;
  off: Record<Axis, number>;
  work: MillWork | null;
  rec: MillRecord;
  tool: MillTool | null;
  spindle: boolean;
  /** how well a touch-off finds the surface, 1σ mm (paper: 0.02; an edge finder: 0.005 sideways) */
  touchSide: number; touchTop: number;
  /** a drill that's wandered off its mark, until it comes out of the hole */
  wander: { u: number; v: number } | null;
  seq: number;
  rngSeed: string;
}

export interface MillEvent { type: 'info' | 'warn' | 'bad' | 'good'; message: string }

const STAMP = 6;
/** chip thickness when feeding by hand, mm/tooth [BAL] */
const HAND_CHIP = 0.012;

export function initMill(kind: MillKind, cond: MillCond, seed: string): MillState {
  const d = MILL_DEFS[kind];
  return {
    id: `${kind}-${seed}`, kind, cond,
    x: makeSlide({ s: 0, b: cond.bx, mmPerGrad: d.axes.x.mmPerGrad, takenUp: 'neg' }),
    y: makeSlide({ s: 0, b: cond.by, mmPerGrad: d.axes.y.mmPerGrad, takenUp: 'neg' }),
    z: makeSlide({ s: 0, b: cond.bz, mmPerGrad: d.axes.z.mmPerGrad, takenUp: 'neg' }),
    off: { x: 0, y: 0, z: 0 }, work: null, rec: { stamps: [], tram: cond.tram }, tool: null, spindle: false,
    touchSide: 0.02, touchTop: 0.02, wander: null, seq: 0, rngSeed: seed,
  };
}

const rngOf = (st: MillState, label: string): RngState => split(makeRng(st.rngSeed), `${label}:${++st.seq}`);
const half = (w: MillWork) => w.size / 2;
/** A block's half-width and half-height as it sits now (quarter turns swap them). */
const rectNow = (w: MillWork) => { const q = Math.round((w.angle ?? 0) / 90) % 2 !== 0; const r = w.rect!; return q ? { hw: r.t / 2, ht: r.w / 2 } : { hw: r.w / 2, ht: r.t / 2 }; };
/** The part's radius at u (a block: its half-width as it sits). */
export const radiusAt = (w: MillWork, u: number) => (w.rect ? rectNow(w).hw : w.prof ? w.prof[Math.max(0, Math.min(w.prof.length - 1, Math.round(u / 0.5)))] : w.size / 2);
/** How high the part's top stands above its centre, before cutting. */
export const topHeight = (w: MillWork, u: number) => (w.rect ? rectNow(w).ht : radiusAt(w, u));

/** The part's top at v (before any cutting), at u along it. */
export function topAt(w: MillWork, v: number, u = -1): number {
  if (w.rect) { const r = rectNow(w); return Math.abs(v) >= r.hw ? -Infinity : r.ht; }
  const R = u >= 0 ? radiusAt(w, u) : half(w);
  if (Math.abs(v) >= R) return -Infinity;
  return w.shape === 'round' ? Math.sqrt(R * R - v * v) : R;
}
/** Half the part's width at height w (where a cutter's side would touch it). */
const halfWidthAt = (wk: MillWork, w: number, u = -1) => { if (wk.rect) return rectNow(wk).hw; const R = u >= 0 ? radiusAt(wk, u) : half(wk); return wk.shape === 'round' ? (w <= 0 ? R : Math.sqrt(Math.max(0, R * R - w * w))) : R; };

export function toolPos(st: MillState) {
  const u = st.x.p + st.off.x;
  return { u, v: st.y.p + st.off.y + st.cond.skew * u, w: st.z.p + st.off.z };
}
const toolR = (st: MillState) => (st.tool ? st.tool.dia / 2 + (st.tool.kind === 'drill' ? st.cond.runout / 2 : st.cond.runout) : 0);

/* ---------------- the height map (transient: rebuilt from the stamps) ---------------- */

interface HM { cell: number; nu: number; nv: number; u0: number; v0: number; top: Float32Array; applied: number; key: string }
const HMS = new Map<string, HM>();

function hmFor(st: MillState): HM | null {
  const wk = st.work; if (!wk) return null;
  const key = `${wk.shape}:${wk.size}:${wk.len}:${wk.prof?.length ?? 0}:${(wk.angle ?? 0).toFixed(3)}`;
  let h = HMS.get(st.id);
  if (!h || h.key !== key || h.applied > st.rec.stamps.length) {
    const cell = 0.2, R = half(wk);
    const u0 = -2, v0 = -(R + 1);
    const nu = Math.ceil((wk.len + 4) / cell), nv = Math.ceil((2 * R + 2) / cell);
    const top = new Float32Array(nu * nv);
    const faces = facesOtherThan(st.rec, wk.angle ?? 0);
    for (let i = 0; i < nu; i++) {
      const u = u0 + (i + 0.5) * cell;
      for (let j = 0; j < nv; j++) {
        const v = v0 + (j + 0.5) * cell;
        let t = u < 0 || u > wk.len ? -Infinity : topAt(wk, v, u);
        for (const f of faces) if (u >= f.u0 && u <= f.u1) t = Math.min(t, planeTop(f, v, (wk.angle ?? 0)));
        top[i * nv + j] = t;
      }
    }
    h = { cell, nu, nv, u0, v0, top, applied: 0, key };
    HMS.set(st.id, h);
  }
  const s = st.rec.stamps;
  const now = wk.angle ?? 0;
  for (; h.applied < s.length; h.applied += STAMP) if (sameAngle(s[h.applied + 5], now)) carve(h, s[h.applied], s[h.applied + 1], s[h.applied + 2], s[h.applied + 3], st.rec.tram);
  return h;
}

const sameAngle = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) < 0.5;

/** Faces milled with the part turned another way, each as a plane: its angle, its height, where it runs. */
interface Face { ang: number; h: number; u0: number; u1: number; v0: number; v1: number }
function facesOtherThan(rec: MillRecord, now: number): Face[] {
  const by = new Map<number, Face>();
  const s = rec.stamps;
  for (let i = 0; i < s.length; i += STAMP) {
    if (s[i + 4] !== 0 || sameAngle(s[i + 5], now)) continue;
    const k = Math.round(s[i + 5] * 10) / 10;
    const f = by.get(k) ?? { ang: s[i + 5], h: -Infinity, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity };
    // the face stands as high as its highest pass (the calipers find that)
    f.h = Math.max(f.h, s[i + 2]); f.u0 = Math.min(f.u0, s[i] - s[i + 3]); f.u1 = Math.max(f.u1, s[i] + s[i + 3]);
    f.v0 = Math.min(f.v0, s[i + 1] - s[i + 3]); f.v1 = Math.max(f.v1, s[i + 1] + s[i + 3]);
    by.set(k, f);
  }
  return [...by.values()];
}

/** How high material stands at v (now) where a face cut at another angle has taken it down. */
function planeTop(f: Face, v: number, now: number) {
  const d = ((f.ang - now) * Math.PI) / 180, c = Math.cos(d), sn = Math.sin(d);
  if (c > 0.05) {
    const w = (f.h - v * sn) / c;
    const vf = v * c - w * sn;            // where that point is across the face, in the face's own frame
    return vf >= f.v0 && vf <= f.v1 ? w : Infinity;
  }
  if (c > -0.05) return v * sn >= f.h ? -Infinity : Infinity;   // a face on the side: gone past it
  return Infinity;                                                // a face underneath: no limit from above
}

/**
 * Turn the part in the vise by deg (about its own axis). sigma: how well the new position is set, degrees
 * (a try-square, by eye, a collet block). A block turns only by quarters and keeps a side on the fixed jaw.
 */
export function turnWork(st: MillState, deg: number, sigma: number): MillEvent {
  const wk = st.work; if (!wk) return { type: 'warn', message: 'Nothing in the vise.' };
  if (st.spindle) return { type: 'warn', message: 'Stop the spindle first.' };
  const p = toolPos(st);
  if (p.u + toolR(st) > 0 && p.u - toolR(st) < wk.len && p.w < topHeight(wk, Math.max(0, Math.min(wk.len, p.u))) + 1 && Math.abs(p.v) < radiusAt(wk, 0) + toolR(st)) return { type: 'warn', message: 'Wind the cutter up clear of the work first.' };
  if (wk.rect && Math.abs(deg % 90) > 1e-6) return { type: 'warn', message: 'A block goes in the vise on its faces: quarter turns only.' };
  const before = wk.rect ? rectNow(wk).hw : 0;
  wk.angle = (wk.angle ?? 0) + deg + normal(rngOf(st, 'turn'), 0, sigma);
  // a block's side stays against the fixed jaw: its centre moves if its width changed
  if (wk.rect) st.off.y += rectNow(wk).hw - before;
  HMS.delete(st.id);
  return { type: 'good', message: `Turned it ${deg}° in the vise. Touch off again before you trust the dials.` };
}

function carve(h: HM, u: number, v: number, w: number, r: number, tram: number) {
  const i0 = Math.max(0, Math.floor((u - r - h.u0) / h.cell)), i1 = Math.min(h.nu - 1, Math.ceil((u + r - h.u0) / h.cell));
  const j0 = Math.max(0, Math.floor((v - r - h.v0) / h.cell)), j1 = Math.min(h.nv - 1, Math.ceil((v + r - h.v0) / h.cell));
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const du = h.u0 + (i + 0.5) * h.cell - u, dv = h.v0 + (j + 0.5) * h.cell - v;
    if (du * du + dv * dv > r * r) continue;
    const floor = w + dv * tram;
    const k = i * h.nv + j;
    if (h.top[k] > floor) h.top[k] = floor;
  }
}

/** How much metal the cutter is in at (u, v, w): the deepest bite and the fraction of its width engaged. */
function engagement(h: HM, u: number, v: number, w: number, r: number, tram: number) {
  let ap = 0, hit = 0, tot = 0;
  const i0 = Math.max(0, Math.floor((u - r - h.u0) / h.cell)), i1 = Math.min(h.nu - 1, Math.ceil((u + r - h.u0) / h.cell));
  const j0 = Math.max(0, Math.floor((v - r - h.v0) / h.cell)), j1 = Math.min(h.nv - 1, Math.ceil((v + r - h.v0) / h.cell));
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const du = h.u0 + (i + 0.5) * h.cell - u, dv = h.v0 + (j + 0.5) * h.cell - v;
    if (du * du + dv * dv > r * r) continue;
    tot++;
    const d = h.top[i * h.nv + j] - (w + dv * tram);
    if (d > 0.002) { hit++; if (d > ap) ap = d; }
  }
  return { ap, frac: tot ? hit / tot : 0 };
}

/* ---------------- setting up ---------------- */

/** Put a part in the vise: the cutter parked above and off the end, the dials wherever they were. */
export function clampWork(st: MillState, work: MillWork, prior?: MillRecord) {
  st.work = work;
  st.rec = prior ? { stamps: prior.stamps.slice(), tram: st.cond.tram } : { stamps: [], tram: st.cond.tram };
  HMS.delete(st.id);
  const r = rngOf(st, 'clamp');
  // where the cutter happens to be relative to the work: unknown until you touch off
  st.off = {
    x: -12 - toolR(st) - st.x.p + normal(r, 0, 3),
    y: -(half(work) + 10) - st.y.p + normal(split(r, 'y'), 0, 2),
    z: half(work) + 8 - st.z.p + normal(split(r, 'z'), 0, 2),
  };
  st.wander = null;
}

export function setTool(st: MillState, tool: MillTool | null): MillEvent | null {
  if (st.spindle) return { type: 'warn', message: 'Stop the spindle to change the cutter.' };
  const h = hmFor(st);
  if (h && st.tool) {
    const p = toolPos(st);
    if (engagement(h, p.u, p.v, p.w, toolR(st), st.rec.tram).ap > 0) return { type: 'warn', message: 'Wind the cutter out of the work first.' };
  }
  st.tool = tool;
  return null;
}

/* ---------------- turning a handwheel ---------------- */

export function millTurn(st: MillState, axis: Axis, grads: number): MillEvent[] {
  const ev: MillEvent[] = [];
  const before = { x: st.x, y: st.y, z: st.z };
  const from = toolPos(st);
  st[axis] = turnDial(st[axis], grads).state;
  const to = toolPos(st);
  const h = hmFor(st);
  if (!h || !st.tool || !st.work) return ev;
  const r = toolR(st);
  const dist = Math.hypot(to.u - from.u, to.v - from.v, to.w - from.w);
  const n = Math.max(1, Math.ceil(dist / 0.05));
  const mat = material(st.work.materialId);
  let last = -1;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    let u = from.u + (to.u - from.u) * t, v = from.v + (to.v - from.v) * t;
    const w0 = from.w + (to.w - from.w) * t;
    if (st.wander) { u += st.wander.u; v += st.wander.v; }
    const e = engagement(h, u, v, w0, r, st.rec.tram);
    if (e.ap <= 0) { if (st.tool.kind === 'drill' && st.wander) st.wander = null; continue; }
    if (!st.spindle) {
      st.x = before.x; st.y = before.y; st.z = before.z;
      ev.push({ type: 'bad', message: 'The cutter’s against the work — start the spindle before you feed into it.' });
      return ev;
    }
    if (st.tool.kind === 'drill' && !st.wander) {
      // a drill on a round bar, or on a plain surface, walks off unless it starts in a centre-drilled mark
      const marked = hasMark(st.rec, u, v);
      const rr = rngOf(st, 'wander');
      st.wander = marked ? { u: normal(rr, 0, 0.008), v: normal(split(rr, 'v'), 0, 0.008) } : { u: normal(rr, 0, 0.09), v: normal(split(rr, 'v'), 0, 0.12) };
      if (!marked) ev.push({ type: 'warn', message: 'The drill skidded as it started — it’s wandered off the mark. Centre drill first.' });
      u += st.wander.u; v += st.wander.v;
    }
    // the cutter's load, and the machine giving under it: the cutter rides up out of the cut
    const F = mat.kc11 * HAND_CHIP * Math.min(e.ap, st.tool.dia * 2) * Math.max(0.2, e.frac) * (st.tool.kind === 'endmill' ? 1 : 0.5);
    const lift = st.tool.kind === 'endmill' ? F / st.cond.stiff : 0;
    const d = MILL_DEFS[st.kind];
    if (st.tool.kind === 'endmill' && e.frac > 0.5 && e.ap > d.snapDepth * st.tool.dia) {
      st.tool = null; st.spindle = false;
      ev.push({ type: 'bad', message: 'Crack — the end mill snapped. Too deep a bite for this setup: take it in lighter passes.' });
      return ev;
    }
    if (st.tool.kind === 'endmill' && e.frac > 0.5 && e.ap > d.chatterDepth * st.tool.dia && last < 0) {
      ev.push({ type: 'warn', message: `It’s chattering — ${e.ap.toFixed(1)} mm is a heavy bite on the ${d.kind === 'vslide' ? 'vertical slide' : 'mill'}. Lighter passes cut truer.` });
      last = k;
    }
    pushStamp(st, u, v, w0 + lift, st.tool.kind === 'centre' ? 1.2 : r, st.tool.kind === 'endmill' ? 0 : st.tool.kind === 'drill' ? 1 : 2);
  }
  hmFor(st);
  return ev;
}

function pushStamp(st: MillState, u: number, v: number, w: number, r: number, kind: number) {
  const s = st.rec.stamps, n = s.length, ang = Math.round((st.work?.angle ?? 0) * 1e4) / 1e4;
  if (n >= STAMP) {
    const du = s[n - 6] - u, dv = s[n - 5] - v, dw = s[n - 4] - w;
    if (s[n - 2] === kind && s[n - 1] === ang && du * du + dv * dv < 0.0016 && Math.abs(dw) < 0.002) return;
  }
  s.push(Math.round(u * 1e4) / 1e4, Math.round(v * 1e4) / 1e4, Math.round(w * 1e4) / 1e4, Math.round(r * 1e4) / 1e4, kind, ang);
}

const hasMark = (rec: MillRecord, u: number, v: number) => {
  const s = rec.stamps;
  for (let i = 0; i < s.length; i += STAMP) if (s[i + 4] === 2 && Math.hypot(s[i] - u, s[i + 1] - v) < 0.4) return true;
  return false;
};

/* ---------------- touching off ---------------- */

/**
 * Bring the cutter to the work until it just marks it (a cigarette paper between). x: the end of the part,
 * from beyond it; y: the near side, from beside it; z: the top, from above. The dial isn't changed —
 * zero it yourself.
 */
export function millTouch(st: MillState, axis: Axis): MillEvent {
  const wk = st.work, tool = st.tool;
  if (!wk) return { type: 'warn', message: 'Nothing in the vise.' };
  if (!tool) return { type: 'warn', message: 'Put a cutter in first.' };
  const r = toolR(st);
  const p = toolPos(st);
  const rr = rngOf(st, `touch-${axis}`);
  let need: number; // how far the axis must move (+/−)
  if (axis === 'z') {
    if (p.u + r < 0 || p.u - r > wk.len || Math.abs(p.v) > half(wk) + r) return { type: 'warn', message: 'The cutter isn’t over the work.' };
    const h = hmFor(st)!;
    let top = -Infinity;
    for (let k = 0; k < 24; k++) { const a = (k / 24) * 2 * Math.PI; for (const f of [0, 0.5, 1]) { const uu = p.u + Math.cos(a) * r * f, vv = p.v + Math.sin(a) * r * f; top = Math.max(top, surfaceAt(h, uu, vv)); } }
    if (p.w < top) return { type: 'warn', message: 'The cutter’s already below the top.' };
    need = top + Math.abs(normal(rr, 0, st.touchTop)) - p.w;
  } else if (axis === 'y') {
    if (p.v + r > -halfWidthAt(wk, p.w, Math.max(0, p.u)) + 0.01 || p.w >= topHeight(wk, Math.max(0, p.u)) - 0.3) return { type: 'warn', message: 'Bring the cutter down beside the work first, clear of its side.' };
    if (p.u < 0 || p.u > wk.len) return { type: 'warn', message: 'The cutter isn’t alongside the work.' };
    need = -halfWidthAt(wk, p.w, p.u) - r - Math.abs(normal(rr, 0, st.touchSide)) - p.v;
  } else {
    if (p.u + r > 0.01 || p.w >= topHeight(wk, 0) - 0.3 || Math.abs(p.v) > half(wk)) return { type: 'warn', message: 'Bring the cutter down just off the end of the work first.' };
    need = -r - Math.abs(normal(rr, 0, st.touchSide)) - p.u;
  }
  // feed it in through the screw, slack and all, until it's there
  const sl = st[axis];
  const dir = Math.sign(need) || 1;
  const target = sl.p + need;
  let s2 = sl;
  for (let i = 0; i < 20000 && (dir > 0 ? s2.p < target - 1e-4 : s2.p > target + 1e-4); i++) s2 = turnDial(s2, dir * 0.2).state;
  st[axis] = s2;
  const what = axis === 'z' ? 'the top' : axis === 'y' ? 'the side' : 'the end';
  return { type: 'good', message: `Touched ${what} through a cigarette paper (about ${axis === 'z' ? st.touchTop : st.touchSide} mm). Zero the dial here, and allow for the paper.` };
}

function surfaceAt(h: HM, u: number, v: number) {
  const i = Math.floor((u - h.u0) / h.cell), j = Math.floor((v - h.v0) / h.cell);
  if (i < 0 || j < 0 || i >= h.nu || j >= h.nv) return -Infinity;
  return h.top[i * h.nv + j];
}

export const millZero = (st: MillState, axis: Axis) => { st[axis] = zeroDial(st[axis]); };
export const millDial = (st: MillState, axis: Axis) => dialReading(st[axis]);

/** A slice across the part at u (for the end view): the surface height at each v. */
export function sectionAt(st: MillState, u: number, step = 0.25): [number, number][] {
  const h = hmFor(st); if (!h || !st.work) return [];
  const R = half(st.work), out: [number, number][] = [];
  for (let v = -R; v <= R + 1e-9; v += step) out.push([v, Math.max(-R, surfaceAt(h, u, v))]);
  return out;
}

/* ---------------- what was cut: the drawing's features ---------------- */

const stampsOf = (rec: MillRecord, kind: number, angle: number | null = 0) => {
  const out: { u: number; v: number; w: number; r: number; a: number }[] = [];
  for (let i = 0; i < rec.stamps.length; i += STAMP) {
    if (rec.stamps[i + 4] !== kind || (angle != null && !sameAngle(rec.stamps[i + 5], angle))) continue;
    out.push({ u: rec.stamps[i], v: rec.stamps[i + 1], w: rec.stamps[i + 2], r: rec.stamps[i + 3], a: rec.stamps[i + 5] });
  }
  return out;
};

/** The angles the part was milled at with an end mill (each face's real angle, errors and all). */
export function faceAngles(rec: MillRecord, s0 = -Infinity, s1 = Infinity): number[] {
  const out: number[] = [];
  for (const p of stampsOf(rec, 0, null)) if (p.u + p.r > s0 && p.u - p.r < s1 && !out.some((a) => sameAngle(a, p.a))) out.push(p.a);
  return out.sort((a, b) => a - b);
}

/** A keyway along [s0, s1] on a round part: width, depth below the crown, how far off centre, and where it runs. */
export function keywayOf(rec: MillRecord, R: number, s0: number, s1: number, angle = 0) {
  const all = stampsOf(rec, 0, angle).filter((p) => p.u + p.r > s0 - 1 && p.u - p.r < s1 + 1 && p.w < R - 0.3 && Math.abs(p.v) < R);
  if (!all.length) return null;
  const mid = all.filter((p) => p.u - p.r >= s0 - 0.5 && p.u + p.r <= s1 + 0.5 && p.u > Math.min(...all.map((q) => q.u)) + p.r && p.u < Math.max(...all.map((q) => q.u)) - p.r);
  const use = mid.length ? mid : all;
  const deep = Math.min(...use.map((p) => p.w));
  const body = use.filter((p) => p.w < deep + 0.6 * (R - deep));
  const lo = Math.min(...body.map((p) => p.v - p.r)), hi = Math.max(...body.map((p) => p.v + p.r));
  const floor = Math.min(...use.map((p) => p.w - p.r * Math.abs(rec.tram)));
  return { width: hi - lo, depth: R - floor, off: (hi + lo) / 2, from: Math.min(...all.map((p) => p.u - p.r)), to: Math.max(...all.map((p) => p.u + p.r)) };
}

/** A flat over [s0, s1] on a round part: the size across it (what calipers read), and how far it is from flat. */
export function flatOf(rec: MillRecord, R: number, s0: number, s1: number, angle = 0, top = R, halfW = R) {
  const ps = stampsOf(rec, 0, angle).filter((p) => p.u + p.r > s0 && p.u - p.r < s1);
  if (!ps.length) return null;
  let hiS = -Infinity, loCut = Infinity, hiCut = -Infinity;
  const nu = 10;
  for (let a = 0; a <= nu; a++) {
    const u = s0 + 0.4 + ((s1 - s0 - 0.8) * a) / nu;
    for (let v = -halfW + 0.05; v <= halfW - 0.05; v += 0.2) {
      let surf = top === R && halfW === R ? Math.sqrt(R * R - v * v) : top, cut = false;
      for (const p of ps) {
        const du = u - p.u, dv = v - p.v;
        if (du * du + dv * dv > p.r * p.r) continue;
        const f = p.w + dv * rec.tram;
        if (f < surf) { surf = f; cut = true; }
      }
      if (surf > hiS) hiS = surf;
      if (cut) { loCut = Math.min(loCut, surf); hiCut = Math.max(hiCut, surf); }
    }
  }
  return { across: R + hiS, top: hiS, flatness: isFinite(hiCut) ? hiCut - loCut : 0 };
}

/** A hole drilled across near s: its size, where it is, how far off the axis, and whether it goes through. */
export function holeOf(rec: MillRecord, R: number, s: number, v: number | null = null, bottom = -R) {
  const ps = stampsOf(rec, 1, null).filter((p) => Math.abs(p.u - s) < 4 && (v == null || Math.abs(p.v - v) < 4) && p.w < R - 0.2);
  if (!ps.length) return null;
  const deep = ps.filter((p) => p.w < 0);
  const use = deep.length ? deep : ps;
  const mean = (f: (p: { u: number; v: number }) => number) => use.reduce((a, p) => a + f(p), 0) / use.length;
  return { dia: 2 * Math.max(...use.map((p) => p.r)), at: mean((p) => p.u), off: mean((p) => p.v), through: Math.min(...ps.map((p) => p.w)) < bottom + 0.3 };
}

/** The record turned end for end (the part put in the other way round): u → L − u, v → −v. */
export function flipRecord(rec: MillRecord, L: number): MillRecord {
  const s = rec.stamps.slice();
  for (let i = 0; i < s.length; i += STAMP) { s[i] = Math.round((L - s[i]) * 1e4) / 1e4; s[i + 1] = -s[i + 1]; s[i + 5] = -s[i + 5]; }
  return { stamps: s, tram: -rec.tram };
}

/** How deep the cut is below the original surface on a coarse grid (for drawing the top view). */
export function depthGrid(st: MillState, cell: number) {
  const h = hmFor(st); if (!h || !st.work) return null;
  const k = Math.max(1, Math.round(cell / h.cell));
  const nu = Math.floor(h.nu / k), nv = Math.floor(h.nv / k);
  const d: number[] = new Array(nu * nv).fill(0);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    let m = 0;
    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
      const ii = i * k + a, jj = j * k + b;
      const u = h.u0 + (ii + 0.5) * h.cell, v = h.v0 + (jj + 0.5) * h.cell;
      const t0 = topAt(st.work, v, Math.max(0, Math.min(st.work.len, u)));
      const t = h.top[ii * h.nv + jj];
      if (isFinite(t0) && isFinite(t) && t0 - t > m) m = t0 - t;
    }
    d[i * nv + j] = m;
  }
  return { nu, nv, u0: h.u0, v0: h.v0, cell: h.cell * k, d };
}

/* ---------------- what an instrument would find, at one place along the part ---------------- */

/** Things you can measure on milled work in the vise (each read through a real instrument by the game). */
export type MillMeasure = 'slot-width' | 'under-slot' | 'wall-near' | 'wall-far' | 'across-flat' | 'hole-pin' | 'floor-sweep';

/** The slot at u: its walls (v) and floor (w), from the cuts that pass through u. */
function slotAt(st: MillState, u: number) {
  const wk = st.work!; const R = radiusAt(wk, Math.max(0, Math.min(wk.len, u)));
  let lo = Infinity, hi = -Infinity, floor = Infinity;
  for (const p of stampsOf(st.rec, 0)) {
    const du = u - p.u;
    if (Math.abs(du) >= p.r || p.w >= R - 0.3 || Math.abs(p.v) >= R) continue;
    const c = Math.sqrt(p.r * p.r - du * du);
    lo = Math.min(lo, p.v - c); hi = Math.max(hi, p.v + c);
    floor = Math.min(floor, p.w - c * Math.abs(st.rec.tram));
  }
  return isFinite(lo) ? { lo, hi, floor, R } : null;
}

/**
 * The true size (at 20 °C) an instrument would find, or a reason it can't. u: from the end facing out;
 * u2: the far end of an indicator sweep along the slot floor; pin: the gauge pin's diameter in a hole.
 */
export function millTruth(st: MillState, what: MillMeasure, u: number, u2 = u, pin = 0): number | string {
  const wk = st.work; if (!wk) return 'Nothing in the vise.';
  if (u < 0 || u > wk.len) return `That’s off the part (it’s ${wk.len.toFixed(0)} long).`;
  const R = radiusAt(wk, u);
  if (what === 'across-flat') {
    // the calipers sit on the face that's up and whatever is opposite it: the round, or another face
    const h = hmFor(st)!;
    let top = -Infinity;
    for (let v = -R + 0.05; v <= R - 0.05; v += 0.1) top = Math.max(top, Math.min(topAt(wk, v, u), surfaceAt(h, u, v)));
    const now = wk.angle ?? 0;
    const opp = facesOtherThan(st.rec, now).find((f) => sameAngle(f.ang, now + 180) && u >= f.u0 && u <= f.u1);
    return top + (opp ? opp.h : topHeight(wk, u));
  }
  if (what === 'hole-pin') {
    const hole = holeOf(st.rec, R, u, null, -topHeight(wk, u));
    if (!hole || !hole.through) return 'No hole through there for a pin.';
    return hole.at - pin / 2;
  }
  const s = slotAt(st, u);
  if (!s) return 'There’s no slot at that point.';
  switch (what) {
    case 'slot-width': return s.hi - s.lo;
    case 'under-slot': return s.floor + R;
    case 'wall-near': return R + s.lo;
    case 'wall-far': return R - s.hi;
    case 'floor-sweep': {
      const t = slotAt(st, u2);
      if (!t) return 'The slot doesn’t reach the end of that sweep.';
      return t.floor - s.floor;
    }
  }
  return 'Can’t measure that.';
}

/** Is the cutter clear of the work (wound up, or off to one side) so an instrument can get at it? */
export function cutterClear(st: MillState): boolean {
  const wk = st.work; if (!wk || !st.tool) return true;
  const p = toolPos(st), r = toolR(st);
  if (p.u + r < 0 || p.u - r > wk.len) return true;
  if (Math.abs(p.v) > radiusAt(wk, Math.max(0, Math.min(wk.len, p.u))) + r) return true;
  return p.w > topHeight(wk, Math.max(0, Math.min(wk.len, p.u))) + 2;
}
