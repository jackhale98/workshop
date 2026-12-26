/**
 * sim/lathe — the lathe engine: commands in, state + events + time out (TECHNICAL_ARCHITECTURE §5.2).
 * Pure: `apply` never mutates its input state. Deterministic given the state's RNG.
 */
import { material } from '../content/materials';
import { SOUTHFIELD_9, TOOLS } from '../content/equipment';
import type { Material, Tool } from '../content/schemas';
import { makeRng, normal, split, uniform, type RngState } from '../core/rng';
import { clamp, MM_PER_INCH } from '../core/units';
import { type ErrSource, zeroContrib } from './errors';
import { idealPos, makeSlide, moveBy, takeUpFraction, turnDial, zeroDial, type SlideState } from './mechanism';
import {
  chatterLimit, chipColour, chipThickness, cookTemperatureRise, cuttingPower, cuttingSpeed, forces,
  LUBE, raTheoretical, secondMoment, SOFTEN_C, specificCuttingForce, taylorLife, type LubeMode,
} from './physics';
import {
  cloneWp, drillHole, flipWp, jawFace, shiftOut, DZ, faceAt, FLAG_BUE, FLAG_CHATTER, FLAG_HANDFEED, FLAG_RUB, FLAG_STALL, idxAt, makeRoundStock,
  massKg, partOff, solidAt, stampID, stampOD, surfaceAreaM2, zAt, gripPose, mostSetup, poseOf, setPose, type Workpiece,
} from './workpiece';
import { geomFromRadiusMap, lathePose, roundPartRays, translation, type Mat4, type PartGeom, type RayTable } from '../geom/history';

export interface LatheCond {
  backlashX: number;      // mm
  gib: number;            // 0..1
  misalign: number;       // rad
  chuckTir: number;       // mm
  spindleK: number;       // N/mm
  /** tailstock centre's sideways offset from the spindle axis, mm (+ = towards the operator) */
  tailOff: number;
  /** the tailstock clamps where it's put (R3's stud): a centre can take a load */
  tailLocks?: boolean;
  /** clearance in the headstock's plain bearings, mm (as found 0.05; adjusted ~0.01) */
  bearing?: number;
  /** a metric conversion train on the banjo (the gear you made), if any */
  metricTrain?: MetricTrain | null;
  /** the carriage stop's repeatability, 1σ mm (from how its contact face was made) */
  stopRepeat?: number;
}

/** Bearings set right: about this much clearance. Looser and the spindle lifts under a cut. [BAL][VERIFY] */
export const BEARING_GOOD = 0.012;
/** The spindle's radial stiffness at the tool: the bearings' clearance lets it lift. N/mm [BAL] */
export const spindleStiff = (st: LatheState) => st.cond.spindleK / (1 + Math.max(0, (st.cond.bearing ?? BEARING_GOOD) - BEARING_GOOD) / 0.03);
/** A spindle wandering in loose bearings leaves a rougher surface. [BAL] */
export const bearingRa = (st: LatheState) => 1 + 3 * Math.max(0, (st.cond.bearing ?? BEARING_GOOD) - BEARING_GOOD);

export interface LatheState {
  version: 1;
  cond: LatheCond;
  x: SlideState;
  top: SlideState;
  carriage: number;       // true carriage z, mm
  carriageIdeal: number;  // dial/readout-implied carriage z
  zZero: number;          // readout zero (ideal tool-tip z)
  rpm: number;
  feedIdx: number;
  lube: LubeMode;
  toolId: string;
  wear: Record<string, number>;
  wp: Workpiece | null;
  pass: number;
  setup: number;
  touchRefZ: number;
  rng: RngState;
  carriageStop: boolean;
  /** carriage position the shop-made stop is clamped at (true z of the carriage), or null */
  stopZ: number | null;
  /** where the carriage seats against the stop on this approach (it lands within the stop's repeatability) */
  stopSeat?: number | null;
  /** tailstock drill chuck: drill fitted and the z of its tip */
  tail: { drill: { dia: number; label: string; oversize: number; centre?: { body: number; pilotLen: number } } | null; tip: number; centre?: { seated: boolean } | null };
  /** live manual-operation memory (lagged depth of cut, dwell timer, flags) */
  live: { lastAp: number; chatter: boolean; dwell: number; engaged: boolean; lastWarnT: number; pAvg: number; qAvg?: number; /** metal off and path cut over the last little way, for a steady depth of cut */ cutA?: number; cutL?: number };
  spindleOn: boolean;
  t: number;
  dialRefDia: number | null; // assist: the diameter the player says the X zero corresponds to
  /** top slide swing from parallel to the bed: 0 for facing, 60.5° (= 29.5° off the cross-slide) for threading */
  compoundDeg: number;
  thread: ThreadingState;
  /** what's on the spindle nose: a chuck, or the catch plate and a centre (work between centres) */
  chuckKind: 'three' | 'four' | 'centres';
  /** between centres: the dog clamped on the left end of the work (to z, out to radius r) */
  dog?: { z: number; r: number } | null;
  /** between centres on the shop-made mandrel (bored work): its diameter */
  onMandrel?: { dia: number } | null;
  /** anything cut since the work was chucked (a part with a history then gains a setting) */
  cutInSetup?: boolean;
  /** the four-jaw's hold on the current work (null in the three-jaw or with nothing chucked) */
  four: FourJaw | null;
  /** the motor's direction: 1 forward, −1 reversed (for running back on the leadscrew with the half-nut in) */
  spindleDir?: 1 | -1;
  /** tools the player designed and made, by id (game/design) */
  own?: Record<string, Tool>;
  /** a solid tool block of the player's own in place of the old post: how much stiffer, how far the tool stands out of it and how wide it is, mm */
  block?: { id: string; k: number; out: number; w: number } | null;
  /** a travelling steady behind the tool: its stiffness (N/mm), the diameters its fingers reach, how wide they are, and the finish they leave (µm Ra) */
  rest?: { id: string; k: number; lo: number; hi: number; d: number; ra: number } | null;
}

/**
 * Work in the four-jaw. Each pair of opposite jaws sets where the work's own axis sits: (ex, ey) from
 * the spindle axis in the chuck's frame (jaw 1 at +x, jaw 2 at +y). Within a few hundredths it's just
 * runout; further out the part is genuinely off-centre: the tool meets it on part of each turn only,
 * and what it cuts goes into the part's history as a setting (geom/).
 */
export interface FourJaw {
  ex: number; ey: number;
  /** something has been cut in this chucking: the jaws are committed */
  cut: boolean;
  /** the work in its own frame as it went in (flipped already if it went in the other way round) */
  base: Workpiece;
  flip: boolean;
  offAxis: boolean;
  /** what the tool meets, ray by ray (off-axis only) */
  rays: RayTable | null;
  /** a part with a history needs its rays from its solid (game layer); true until they're in */
  raysStale: boolean;
}

/** Below this the four-jaw is "dialled in": the offset is runout, not an eccentric. [BAL] */
export const FOUR_CONCENTRIC = 0.03;

/**
 * The leadscrew side of the lathe. The change gears tie the leadscrew to the spindle all the time;
 * the half-nut ties the carriage to the leadscrew. `rev` counts spindle turns (its fraction is the
 * spindle's angle), `ls` counts leadscrew turns. Thread dial reading D = ls + TPI_ls · carriage(in):
 * the half-nut can only drop in where D is a whole number.
 */
export interface ThreadingState {
  /** change gears set for this many threads per inch; null = set up for the power feeds */
  tpi: number | null;
  rev: number;
  ls: number;
  halfNut: 'open' | 'closing' | 'closed';
  /** helix phase of the current engagement (mm), valid while closed */
  phase: number;
  /** metric through a conversion train: the pitch the chart says, and which train ('127' exact; '47/37' a hair long) */
  metric?: { pitch: number; train: MetricTrain } | null;
}

export type MetricTrain = '127' | '47/37';
/** Metric pitches on the conversion chart, mm. */
export const METRIC_PITCHES = [0.5, 0.75, 0.8, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5];
/** What a conversion train really cuts per mm the chart asks for: 127/100 is exact (127 = 5 × 25.4); 47/37 = 1.27027… */
export const trainFactor = (t: MetricTrain) => (t === '127' ? 1 : 47 / 37 / 1.27);
/** The pitch label for the gears as set: "13 TPI" or "M 1.5" */
export const gearLabel = (st: LatheState) => (st.thread.metric ? `${st.thread.metric.pitch} mm pitch` : st.thread.tpi ? `${st.thread.tpi} TPI` : 'power feeds');

export type MachineCommand =
  | { kind: 'chuck'; wp?: Workpiece; flip?: boolean; grip?: number; stock?: { id: string; materialId: string; dia: number; length: number; boreDia?: number }; stickout: number; mandrel?: { dia: number; diaMax?: number; tir: number } }
  | { kind: 'unchuck' }
  /** loosen the chuck, pull the bar out `distance` mm (± sigma: by eye vs against a bar stop), re-tighten */
  | { kind: 'pullOut'; distance: number; sigma: number }
  | { kind: 'dial'; axis: 'x' | 'top'; grads: number }
  | { kind: 'zero'; axis: 'x' | 'z'; refDia?: number | null }
  | { kind: 'jogZ'; delta: number }
  | { kind: 'feedZ'; to: number }
  | { kind: 'face' }
  | { kind: 'drill'; dia: number; depth: number; label: string }
  | { kind: 'partOff'; partId: string }
  | { kind: 'spindle'; rpm: number; on: boolean; dir?: 1 | -1 }
  | { kind: 'feed'; idx: number }
  | { kind: 'lube'; mode: LubeMode }
  | { kind: 'tool'; toolId: string }
  | { kind: 'touchOff'; axis: 'x' | 'z' }
  | { kind: 'wait'; seconds: number }
  /** swap the change gears: threading at `tpi`, or back to the power feeds; `metric` = a pitch in mm through the conversion train */
  | { kind: 'gears'; tpi: number | null; metric?: number }
  /** swing the top slide: 0 = parallel to the bed, 60.5 = set over 29½° for threading */
  | { kind: 'compound'; deg: number }
  /** take one chuck off the spindle nose and put the other on */
  | { kind: 'mountChuck'; chuck: 'three' | 'four' | 'centres' }
  /** centre drill the end: the countersink out to this radius at the face */
  | { kind: 'centreDrill'; rFace: number }
  /** the live centre in the tailstock: put it in, wind it up into the work, back it off, take it out */
  | { kind: 'centre'; action: 'fit' | 'in' | 'out' | 'remove' }
  | { kind: 'regrind'; toolId: string };

export interface CutSummary {
  pass: number;
  op: 'turn' | 'bore' | 'face' | 'part' | 'drill' | 'plunge';
  length: number;
  apMax: number;
  vc: number;
  rpm: number;
  f: number;
  powerW: number;
  powerAvail: number;
  ra: number;
  tCut: number;
  chip: string;
  chipHex: string;
  chatter: boolean;
  chatterHz: number;
  bue: boolean;
  rub: boolean;
  stall: boolean;
  soften: boolean;
  workHardened: boolean;
  wearDelta: number;
  timeS: number;
  removed: number;
  deflMax: number;
  blim: number;
}

export type SimEvent =
  | { type: 'cut'; summary: CutSummary }
  | { type: 'touch'; axis: 'x' | 'z'; penetration: number }
  | { type: 'crash'; message: string }
  | { type: 'info'; message: string }
  | { type: 'warn'; message: string }
  | { type: 'parted'; piece: Workpiece };

export interface StepResult { state: LatheState; events: SimEvent[]; timeCost: number }

/** Fixed tool-tip offsets relative to the slides (each tool sits differently in the post). */
const TOOL_OFFSET: Record<string, { x: number; z: number }> = {
  'hss-rh': { x: 0, z: 0 },
  'carbide-rh': { x: 0.62, z: -0.9 },
  'hss-boring': { x: -14.3, z: 2.1 },
  parting: { x: 1.37, z: 3.4 },
  'hss-thread60': { x: 0.45, z: 1.6 },
};
export const toolOffset = (id: string, st?: Pick<LatheState, 'own'>) => TOOL_OFFSET[id] ?? st?.own?.[id]?.own?.off ?? { x: 0, z: 0 };

/**
 * How much deeper than the bare stability limit each sort of cut goes before it sings. At a hobby lathe's speeds the edge
 * rubs the wave the last turn left and damps it, and on an outside cut or a blade there's plenty of edge to do it; a bar
 * down a hole is the thing that's moving, and gets no help. [BAL][APPROX]
 */
export const STEADIES: Partial<Record<Tool['kind'], number>> = { turning: 2, parting: 1.6 };
export const ZETA = 0.08;          // [BAL][VERIFY] effective damping incl. process damping at hobby speeds
export const ETA_WORK = 0.15;      // [VERIFY] share of cutting heat into the workpiece
export const H_MIN = 0.02;         // [BAL] minimum uncut chip thickness before rubbing, mm
export const WEAR_RADIAL = 0.03;   // [BAL] edge recession at W = 1, mm
export const BUE_RADIAL = 0.02;    // [BAL] edge growth from built-up edge, mm
const HAND_FEED = 0.1;      // mm/rev, carriage handwheel feed (irregular)
export const E_HSS = 210000;       // N/mm²

export const toolTipKStiffness = (gib: number) => 6000 + 34000 * clamp(gib, 0, 1); // N/mm [BAL]

export function feedMm(st: LatheState) {
  return SOUTHFIELD_9.feedsIn[st.feedIdx] * MM_PER_INCH;
}

export function initLathe(seed: string, cond?: Partial<LatheCond>): LatheState {
  const c = SOUTHFIELD_9.components;
  const condFull: LatheCond = {
    backlashX: c.crossNutBacklashMm, gib: c.gibCondition, misalign: c.headstockMisalignRad,
    chuckTir: c.chuckTirMm, spindleK: c.spindleStiffness, tailOff: c.tailstockOffsetMm, bearing: c.spindleBearingClearanceMm, ...cond,
  };
  const mmPerGrad = (SOUTHFIELD_9.crossSlide.leadIn * MM_PER_INCH) / SOUTHFIELD_9.crossSlide.grads;
  return {
    version: 1,
    cond: condFull,
    x: makeSlide({ s: 40, b: condFull.backlashX, mmPerGrad, takenUp: 'neg' }),
    top: makeSlide({ s: 0, b: 0.05, mmPerGrad, takenUp: 'neg' }),
    carriage: 120,
    carriageIdeal: 120,
    zZero: 0,
    rpm: SOUTHFIELD_9.speeds[2],
    feedIdx: 2,
    lube: 'dry',
    toolId: 'hss-rh',
    wear: { 'hss-rh': 0.05, 'carbide-rh': 0, 'hss-boring': 0, parting: 0, 'hss-thread60': 0 },
    wp: null,
    pass: 0,
    setup: 0,
    touchRefZ: 0,
    rng: makeRng(`lathe:${seed}`),
    carriageStop: false,
    stopZ: null,
    tail: { drill: null, tip: 200, centre: null },
    live: { lastAp: 0, chatter: false, dwell: 0, engaged: false, lastWarnT: -10, pAvg: 0 },
    spindleOn: false,
    t: 0,
    dialRefDia: null,
    compoundDeg: 0,
    thread: { tpi: null, rev: 0, ls: 0, halfNut: 'open', phase: 0 },
    chuckKind: 'three',
    four: null,
  };
}

/* ---------------- derived positions ---------------- */

export const toolById = (st: Pick<LatheState, 'own'> | null | undefined, id: string): Tool => st?.own?.[id] ?? TOOLS[id] ?? TOOLS['hss-rh'];
export const tool = (st: LatheState): Tool => toolById(st, st.toolId);
/** How much the tool's tip gives under a push, mm/N: the slide and its gib, the post, and a boring bar's own spring. */
export function toolCompliance(st: LatheState, wp: Workpiece, z: number): number {
  const t = tool(st);
  const c = 1 / (toolTipKStiffness(st.cond.gib) * (st.block?.k ?? 1));
  return t.kind === 'boring' ? c + barCompliance(t, wp.zEnd - z) : c;
}
/** A boring bar as a cantilever, the tip `depth` into the bore: the old bar is slid out as far as it needs, your own has a neck of one length. */
export function barCompliance(t: Tool, depth: number): number {
  const out = t.own?.out ?? Math.max(depth + 8, 10);
  return ((out ** 3) / (3 * (t.own?.E ?? E_HSS) * secondMoment(t.diameter ?? 8))) * (t.own?.rock ?? 1);
}
/** Is the travelling steady bearing on the work here? It runs on what's just been turned, a finger's width behind the tool. */
export function restBears(st: LatheState, wp: Workpiece, z: number, x: number): boolean {
  const r = st.rest; if (!r || tool(st).kind === 'boring') return false;
  return 2 * x >= r.lo - 1e-6 && 2 * x <= r.hi + 1e-6 && z + 2 + r.d <= wp.zEnd;
}
const cosC = (st: LatheState) => Math.cos(((st.compoundDeg ?? 0) * Math.PI) / 180);
const sinC = (st: LatheState) => Math.sin(((st.compoundDeg ?? 0) * Math.PI) / 180);
/** the top slide's share of the tool's x position (non-zero only when it's swung over for threading) */
export const topX = (st: LatheState) => st.top.p * sinC(st);
export const toolZ = (st: LatheState) => st.carriage + st.top.p * cosC(st) + toolOffset(st.toolId, st).z;
export const toolZIdeal = (st: LatheState) => st.carriageIdeal + idealPos(st.top) * cosC(st) + toolOffset(st.toolId, st).z;
export const toolX = (st: LatheState) => st.x.p + topX(st) + toolOffset(st.toolId, st).x;
export const toolXIdeal = (st: LatheState) => idealPos(st.x) + idealPos(st.top) * sinC(st) + toolOffset(st.toolId, st).x;
/** thread pitch the gears are set for, mm (null when they're on the feeds) */
export const threadPitch = (st: LatheState) => (st.thread?.tpi ? MM_PER_INCH / st.thread.tpi : null);
/** thread dial reading in leadscrew turns (D); its value mod the dial's teeth is where the dial points */
export const threadDial = (st: LatheState) => (st.thread?.ls ?? 0) + SOUTHFIELD_9.leadscrewTpi * (st.carriage / MM_PER_INCH);
/** Readout values the player sees. X dial: graduations, positive = moved IN since zero. */
export const xDialGrads = (st: LatheState) => (st.x.zero - st.x.s) / st.x.mmPerGrad;
export const zReadout = (st: LatheState) => toolZIdeal(st) - st.zZero;
/** Assist: diameter implied by the dial, if the player told us the zero diameter. */
export const diaByDial = (st: LatheState) =>
  st.dialRefDia == null ? null : st.dialRefDia - 2 * (st.x.zero - st.x.s);

/* ---------------- helpers ---------------- */

/* ---------------- the tailstock centre ---------------- */

const TAN30 = Math.tan(Math.PI / 6);
/** Live centre: a 60° point out to this radius, then the bearing housing. mm [BAL] */
export const CENTRE_POINT_R = 6;
export const CENTRE_HOUSING_R = 17;
export const CENTRE_HOUSING_AT = 14;   // mm behind the point
/** The most that can stick out of the chuck (the bed has room for about this much). mm */
export const MAX_OUT_SUPPORTED = 300;
/** Unsupported work longer than this many diameters whips when the spindle starts. [BAL] */
export const WHIP_LD = 12;

/**
 * A centre hole in the end of the work (the 60° countersink a centre drill leaves): its radius at the
 * end face, or null if there isn't one a centre can sit in. `end` = the tailstock end; `start` = z = 0.
 */
export function centreHole(wp: Workpiece, which: 'end' | 'start' = 'end'): { rFace: number } | null {
  const last = Math.min(wp.n - 1, Math.ceil(wp.zEnd / DZ) - 1);
  let i = which === 'end' ? last : 0;
  const step = which === 'end' ? -1 : 1;
  while (i >= 0 && i <= last && !solidAt(wp, i)) i += step;
  if (i < 0 || i > last) return null;
  const rFace = wp.inner.r[i];
  const deeper = wp.inner.r[Math.max(0, Math.min(last, i + step * Math.round(1 / DZ)))];
  if (rFace < 0.9 || rFace > 6 || rFace > wp.outer.r[i] - 1) return null;
  // a countersink narrows going in; a plain drilled hole would be fine too if it's chamfered — not modelled
  if (!(deeper < rFace - 0.2)) return null;
  return { rFace };
}

/** Where the centre's point sits once it's in the hole (z of the tip). */
export const centreSeatZ = (wp: Workpiece, rFace: number) => wp.zEnd - rFace / TAN30;

/** On a mandrel the tailstock centre goes in the mandrel's end, which stands this far past the work. mm */
export const MANDREL_STUB = 10;
/** The hole the tailstock centre will sit in, and where its point ends up: the work's own, or the mandrel's. */
export function tailHole(st: LatheState, wp: Workpiece): { seat: number } | null {
  if (st.onMandrel) return { seat: wp.zEnd + MANDREL_STUB - 1.8 / TAN30 };
  const h = centreHole(wp);
  return h ? { seat: centreSeatZ(wp, h.rFace) } : null;
}

/** The work is held at the tailstock end by the centre. */
export const tailSupported = (st: LatheState) => !!(st.wp && st.tail.centre?.seated);

/** Radius of the live centre (point, then housing) at z, or 0 where there's none of it. */
export function centreRadiusAt(st: LatheState, z: number): number {
  if (!st.tail.centre) return 0;
  const u = z - st.tail.tip;
  if (u < 0) return 0;
  return u >= CENTRE_HOUSING_AT ? CENTRE_HOUSING_R : Math.min(CENTRE_POINT_R, u * TAN30);
}

/**
 * How far the work's axis sits off the spindle axis at z because the centre holding its end is off
 * (radial, + towards the operator — i.e. towards the tool). Zero unless the centre is in.
 */
export function tailAxisOffset(st: LatheState, wp: Workpiece, z: number): number {
  if (!st.tail.centre?.seated) return 0;
  const z0 = jawFace(wp);
  const L = Math.max(wp.zEnd - z0, 1);
  return st.cond.tailOff * clamp((z - z0) / L, 0, 1);
}

/**
 * Compliance of the work at z under a radial load at z, mm/N: a cantilever from the jaws, or — with the
 * centre in — propped at the tailstock end (fixed–pinned: c(z) − g(z,L)²/c(L), unit-load method).
 */
export function workComplianceFor(st: LatheState, wp: Workpiece, m: Material): (z: number) => number {
  const { c, g, ss } = beamSums(wp, m);
  if (st.chuckKind === 'centres') return ss;
  if (!tailSupported(st)) return c;
  const L = wp.zEnd;
  const cL = c(L);
  return (z: number) => {
    const zz = Math.min(z, L);
    const gz = g(zz, L);
    return Math.max(c(zz) - (gz * gz) / Math.max(cL, 1e-12), 0);
  };
}

/** The work's give with a steady bearing behind the tool: the two hold it between them. */
export const steadied = (st: LatheState, c: number, bears: boolean) => (bears && st.rest ? 1 / (1 / Math.max(c, 1e-9) + st.rest.k) : c);

/** The most top rake a ground edge stands in this metal before it starts to crumble, degrees; brass and bronze pull a hooked tool in. [BAL][VERIFY] */
export const rakeFor = (m: Material) => (m.id.startsWith('al') ? 30 : m.id.startsWith('brass') || m.id.startsWith('bronze') ? 5 : m.id.startsWith('ss') ? 14 : 18);
/** A keen edge ground too steep for the metal doesn't last. Only your own grinds: the standard tools are ground to suit. */
export const edgeLife = (t: Tool, m: Material) => (t.own ? t.own.life * Math.max(0.15, 1 - 0.05 * Math.max(0, t.rakeDeg - rakeFor(m))) : 1);
/** Hooked tools dig into brass and bronze: they grab and chatter sooner. */
export const grab = (t: Tool, m: Material) => (t.own && rakeFor(m) === 5 ? 1 + 0.04 * Math.max(0, t.rakeDeg - 5) : 1);

/** Workpiece cantilever compliance c_w(z) = ∫0^z (z−s)²/(E·I(s)) ds via prefix sums. mm/N. */
export function workCompliance(wp: Workpiece, m: Material): (z: number) => number {
  return beamSums(wp, m).c;
}

/** Prefix sums of 1/I, s/I, s²/I along the work: the cantilever compliance c(z), and g(z, L) = deflection
 *  at L for a unit load at z (z ≤ L). */
function beamSums(wp: Workpiece, m: Material) {
  const E = m.E_GPa * 1000;
  const A0: number[] = [0], A1: number[] = [0], A2: number[] = [0];
  for (let i = 0; i < wp.n; i++) {
    const s = zAt(i);
    const d = 2 * wp.outer.r[i], di = 2 * wp.inner.r[i];
    // gripped in the jaws (or nothing there): rigid
    const I = solidAt(wp, i) && s >= jawFace(wp) ? Math.max(secondMoment(d, di), 1e-3) : 1e9;
    A0.push(A0[i] + DZ / I);
    A1.push(A1[i] + (s * DZ) / I);
    A2.push(A2[i] + (s * s * DZ) / I);
  }
  const at = (z: number) => clamp(Math.round(z / DZ), 0, wp.n);
  const L = wp.zEnd, N = at(L);
  return {
    c: (z: number) => { const k = at(z); return (z * z * A0[k] - 2 * z * A1[k] + A2[k]) / E; },
    g: (z: number, Lz: number) => { const k = at(z); return (z * Lz * A0[k] - (z + Lz) * A1[k] + A2[k]) / E; },
    /** between centres (pinned at 0 and L): ∫ m²/EI with m the unit-load moment */
    ss: (z: number) => {
      const zz = clamp(z, 0, L), k = at(zz), a = (L - zz) / L, b = zz / L;
      return (a * a * A2[k] + b * b * (L * L * (A0[N] - A0[k]) - 2 * L * (A1[N] - A1[k]) + (A2[N] - A2[k]))) / E;
    },
  };
}

export function heatStep(wp: Workpiece, m: Material, mass: number, area: number, pW: number, dt: number, lube: LubeMode) {
  const hA = LUBE[lube].h * area;
  const mc = Math.max(mass * m.specificHeat, 1);
  wp.tempC += ((ETA_WORK * pW - hA * (wp.tempC - 20)) * dt) / mc;
}

export function cool(wp: Workpiece, m: Material, seconds: number) {
  const mass = massKg(wp, m.density);
  const hA = LUBE.dry.h * surfaceAreaM2(wp);
  const tau = (mass * m.specificHeat) / Math.max(hA, 1e-6);
  wp.tempC = 20 + (wp.tempC - 20) * Math.exp(-seconds / tau);
}

function emptySummary(st: LatheState, op: CutSummary['op']): CutSummary {
  return {
    pass: st.pass, op, length: 0, apMax: 0, vc: 0, rpm: st.rpm, f: feedMm(st), powerW: 0,
    powerAvail: SOUTHFIELD_9.motorW * SOUTHFIELD_9.efficiency, ra: 0, tCut: 20, chip: 'silver', chipHex: '#c8c8c8',
    chatter: false, chatterHz: 0, bue: false, rub: false, stall: false, soften: false, workHardened: false,
    wearDelta: 0, timeS: 0, removed: 0, deflMax: 0, blim: Infinity,
  };
}

/* ---------------- the axial pass (turning or boring) ---------------- */

interface PassOpts { zFrom: number; zTo: number; f: number; hand: boolean }

function runZPass(st: LatheState, o: PassOpts, events: SimEvent[]): CutSummary | null {
  const wp = st.wp!;
  const m = material(wp.materialId);
  const t = tool(st);
  const isBore = t.kind === 'boring';
  const rEps = t.noseRadius;
  const life = t.toolMaterial === 'hss' ? m.taylor.hss : m.taylor.carbide;
  const cw = workComplianceFor(st, wp, m);
  const own = t.own;
  const mass = massKg(wp, m.density);
  const area = surfaceAreaM2(wp);
  const pAvail = SOUTHFIELD_9.motorW * SOUTHFIELD_9.efficiency;
  const sum = emptySummary(st, isBore ? 'bore' : 'turn');
  sum.f = o.f;
  const frac = takeUpFraction(st.cond.gib);
  const dir = o.zTo < o.zFrom ? -1 : 1;
  const steps = Math.ceil(Math.abs(o.zTo - o.zFrom) / DZ);
  let raSum = 0, nCut = 0, nChatter = 0, nRub = 0;
  const aps: number[] = [];
  let wear = st.wear[st.toolId] ?? 0;
  st.pass += 1;
  const passId = st.pass;


  for (let k = 0; k <= steps; k++) {
    const zt = o.zFrom + dir * Math.min(k * DZ, Math.abs(o.zTo - o.zFrom));
    const zc = zt + rEps;
    const jc = idxAt(zc);
    // the uncut material meets the LEADING side of the nose (−Z side when feeding towards the chuck)
    const jl = dir < 0 ? idxAt(zt + DZ / 2) : idxAt(zt + 2 * rEps - DZ / 2);
    if (jc < 0 || jc >= wp.n || !solidAt(wp, jc)) continue;
    if (!solidAt(wp, jl)) continue;

    // Slide position under load: radial force pushes OD tools outward (+X), boring bars inward (−X).
    const sl = st.x;
    const pLoad = isBore ? sl.p - frac * (sl.p - (sl.s - sl.b)) : sl.p + frac * (sl.s - sl.p);
    const idealSlide = idealPos(sl);
    const off = toolOffset(st.toolId, st);
    const idealTip = idealSlide + off.x;
    const backlash = pLoad - idealSlide;
    const misalign = st.cond.misalign * (zt - st.touchRefZ);
    const tailTaper = -(isBore ? -1 : 1) * tailAxisOffset(st, wp, zt);
    const xNom = idealTip + backlash + misalign + tailTaper;

    const rOld = isBore ? wp.inner.r[jl] : wp.outer.r[jl];
    let ap = isBore ? xNom - rOld : rOld - xNom;
    if (isBore && wp.inner.r[jl] <= 0) {
      events.push({ type: 'crash', message: 'The boring bar hit solid material — drill a hole first.' });
      break;
    }
    const hit = isBore ? barCollision(st, wp, zt, xNom) : null;
    if (hit) {
      events.push({ type: 'crash', message: hit });
      break;
    }
    if (ap <= 1e-6) continue;

    const D = isBore ? 2 * xNom : 2 * rOld;
    const vc = cuttingSpeed(st.rpm, D);
    const h = chipThickness(o.f);
    const skinDepth = isBore ? 0 : wp.outer.skin[jl];
    const skinF = ap <= skinDepth + 1e-9 ? wp.outer.skinFactor[jl] : 1;
    const kc = specificCuttingForce(m, h, t.rakeDeg, wear) * skinF * (own?.kc ?? 1);

    // Deflection (2 iterations: deflection reduces the real depth of cut)
    const steady = restBears(st, wp, zt, xNom);
    const cW = steadied(st, cw(zc), steady) + 1 / spindleStiff(st);
    const cT = toolCompliance(st, wp, zt);
    let apEff = ap, F = forces(kc, apEff, o.f, own?.push), dW = 0, dT = 0;
    for (let it = 0; it < 2; it++) {
      F = forces(kc, apEff, o.f, own?.push);
      dW = F.Fp * cW;
      dT = F.Fp * cT;
      apEff = Math.max(ap - dW - dT, 0);
    }
    F = forces(kc, apEff, o.f, own?.push);

    // Chatter (§4.7)
    const kEff = 1 / (cW + cT);
    const blim = (chatterLimit(kEff, ZETA, kc) * (STEADIES[t.kind] ?? 1)) / ((own?.push ?? 1) * grab(t, m));
    const chatter = apEff > blim;
    const chatterHz = Math.sqrt((kEff * 1000) / Math.max(mass * 0.6 + 1.5, 0.5)) / (2 * Math.PI);

    // Power (§4.3)
    const pW = cuttingPower(F.Fc, vc);
    const stall = pW > pAvail;
    if (pW > 1.6 * pAvail) {
      sum.stall = true;
      events.push({ type: 'warn', message: `Belt slipped and the spindle stalled (${pW.toFixed(0)} W needed, ~${pAvail.toFixed(0)} W available). Take a lighter cut.` });
      break;
    }

    // Heat (§5)
    const T = 20 + LUBE[st.lube].temp * cookTemperatureRise(m, kc, vc, h);
    const soften = T > SOFTEN_C[t.toolMaterial];
    const bue = st.lube === 'dry' && vc < m.vBue;

    // Rubbing / work hardening (§6)
    const rub = h < H_MIN || apEff < 0.015 || wear > 0.8;
    let skin = 0, skinFactor = 1;
    if (rub && m.workHardening > 0.3) {
      skin = 0.15 * m.workHardening;
      skinFactor = 1 + 0.8 * m.workHardening;
      sum.workHardened = true;
    } else if (!rub && ap <= skinDepth) {
      skin = skinDepth; skinFactor = wp.outer.skinFactor[jl];
    }

    // Contributions (radial, signed as surface deviation r − ideal)
    const sgn = isBore ? -1 : 1;
    const c = zeroContrib();
    c.backlash = backlash;
    c.misalignment = misalign;
    c.tailstock = tailTaper;
    c.workDeflection = sgn * dW;
    c.toolDeflection = sgn * dT;
    c.toolWear = sgn * WEAR_RADIAL * wear;
    c.bue = bue ? -sgn * BUE_RADIAL : 0;
    const xWarm = idealTip + c.backlash + c.misalignment + c.tailstock + c.workDeflection + c.toolDeflection + c.toolWear + c.bue;
    const xCool = xWarm / (1 + m.alpha * (wp.tempC - 20));
    c.thermal = xCool - xWarm;

    // Surface finish (§4.5)
    const floor = own?.edge ?? (t.toolMaterial === 'hss' ? 0.4 : 0.3);
    let ra = Math.max(floor, raTheoretical(o.f, Math.max(rEps, 0.05))) * (1 + 2 * wear * wear);
    if (steady) ra = Math.max(ra, st.rest!.ra);
    ra *= bearingRa(st);
    if (bue) ra *= 3;
    if (chatter) ra *= 4;
    if (stall) ra *= 1.5;
    if (o.hand) ra *= 2.2;
    if (dir > 0) ra *= 1.8;
    let flags = 0;
    if (chatter) flags |= FLAG_CHATTER;
    if (bue) flags |= FLAG_BUE;
    if (stall) flags |= FLAG_STALL;
    if (rub) flags |= FLAG_RUB;
    if (o.hand) flags |= FLAG_HANDFEED;

    const rec = { idealTip, contrib: c as Record<ErrSource, number>, ra, flags, pass: passId, skin, skinFactor };
    const removed = isBore ? stampID(wp, zt, xCool, rEps, rec) : stampOD(wp, zt, xCool, rEps, rec);

    // Time, wear, heat
    const dt = (DZ / (o.f * st.rpm)) * 60;
    const T_life = taylorLife(vc / LUBE[st.lube].life, life.n, life.C) * edgeLife(t, m);
    const dWear = (dt / 60 / T_life) * skinF * skinF * (chatter ? 2 : 1) * (soften ? 10 : 1);
    wear = Math.min(wear + dWear, 1.2);
    heatStep(wp, m, mass, area, pW, dt, st.lube);

    sum.length += DZ;
    aps.push(apEff);
    if (chatter) nChatter++;
    if (rub) nRub++;
    sum.vc = Math.max(sum.vc, vc);
    sum.powerW = Math.max(sum.powerW, pW);
    sum.tCut = Math.max(sum.tCut, T);
    if (chatter) sum.chatterHz = chatterHz;
    sum.bue ||= bue;
    sum.stall ||= stall;
    sum.soften ||= soften;
    sum.wearDelta += dWear;
    sum.removed += removed;
    sum.deflMax = Math.max(sum.deflMax, dW + dT);
    sum.blim = Math.min(sum.blim, blim);
    raSum += ra; nCut++;
  }

  st.wear[st.toolId] = wear;
  sum.ra = nCut ? raSum / nCut : 0;
  // robust pass statistics: a brief overshoot into a shoulder shouldn't define the pass
  aps.sort((a, b) => a - b);
  sum.apMax = aps.length ? aps[Math.floor(0.9 * (aps.length - 1))] : 0;
  sum.chatter = nCut > 0 && nChatter / nCut > 0.15;
  sum.rub = nCut > 0 && nRub / nCut > 0.3;
  const cc = chipColour(sum.tCut);
  sum.chip = cc.name; sum.chipHex = cc.hex;
  sum.timeS = (Math.abs(o.zTo - o.zFrom) / (o.f * st.rpm)) * 60;
  return sum;
}

/* ---------------- the four-jaw ---------------- */

/**
 * Put the four-jaw's work where its pose says: dialled in (within FOUR_CONCENTRIC) it is just the part
 * with that much runout; further out, the lathe works on what the tool meets about the spindle axis —
 * the swept outside and the hole around the axis — built from the rays.
 */
export function placeFour(st: LatheState) {
  const f = st.four; if (!f) return;
  const b = f.base;
  const e = Math.hypot(f.ex, f.ey);
  // the spindle's axis, in the part's frame: where the jaws put the gripped surface, less the offset
  const gp = gripPose(b, 0, Math.max(b.jawZ ?? 0, 3));
  const pose: [number, number] = [gp[0] - f.ex, gp[1] - f.ey];
  if (!b.geom && e < FOUR_CONCENTRIC) {
    const w = cloneWp(b); w.chuckE = e; w.setup = st.setup;
    setPose(w, st.setup, pose);
    st.wp = w; f.offAxis = false; f.rays = null;
    return;
  }
  f.offAxis = true;
  const radiusAt = (z: number) => { const i = Math.min(b.n - 1, Math.max(0, idxAt(z))); return { R: solidAt(b, i) ? b.outer.r[i] : 0, rb: solidAt(b, i) ? b.inner.r[i] : 0 }; };
  // a part with a history gets proper rays from its solid (game layer); until then, treat it as round
  if (!b.geom || !f.rays || f.raysStale) {
    if (!b.geom || !f.rays) f.rays = roundPartRays(b.zEnd, radiusAt, f.ex, f.ey);
  }
  const t = f.rays!;
  const w = cloneWp(b);
  w.chuckE = e; // what was turned before this chucking runs out by 2e
  setPose(w, st.setup, pose);
  w.thread = undefined;
  for (let i = 0; i < w.n; i++) {
    if (!solidAt(b, i)) continue;
    const z = zAt(i);
    if (!b.geom) {
      const { R, rb } = radiusAt(z);
      w.outer.r[i] = R + e;
      w.inner.r[i] = rb > e ? rb - e : 0;
    } else {
      const iz = Math.min(t.nz - 1, Math.floor(z / t.dz));
      let mx = 0, mn = Infinity, axisIn = false;
      for (let k = 0; k < t.nRays; k++) { mx = Math.max(mx, t.rout[iz * t.nRays + k]); const a = t.rin[iz * t.nRays + k]; if (a === 0) axisIn = true; mn = Math.min(mn, a); }
      w.outer.r[i] = t.rmax ? Math.max(t.rmax[iz], mx) : mx; w.inner.r[i] = axisIn ? 0 : mn;
    }
    // surfaces from earlier settings: older than this setup (they show the runout)
    w.outer.setup[i] = Math.min(w.outer.setup[i], st.setup - 1);
  }
  st.wp = w;
}

/**
 * What this chucking becomes in a part's history, if anything: work held off its own axis in the
 * four-jaw, or a part that already has a history, cut in either chuck. The prior history (or a fresh
 * one from the round part), and the pose it's held in.
 */
export function settingFor(st: LatheState): { prior: PartGeom; pose: Mat4; ex: number; ey: number } | null {
  const wp = st.wp; if (!wp) return null;
  const f = st.four;
  let base: Workpiece, ex = 0, ey = 0;
  if (f?.offAxis) { base = f.base; ex = f.ex; ey = f.ey; }
  else if (wp.geom) base = wp;
  else return null;
  const prior = base.geom ?? geomFromRadiusMap(base);
  // a part with no history yet: its frame is the way it went in, so no flip in the pose
  const pose = lathePose(ex, ey, base.geom ? !!base.geomFlip : false, prior.length);
  return { prior, pose, ex, ey };
}

/**
 * Parting off work that isn't round about this axis: the piece takes the history up to now plus this
 * chucking (only its own length of it), in a frame that starts at its parted face.
 */
export function historyForPiece(st: LatheState, zRight: number): PartGeom | null {
  const ctx = settingFor(st); const wp = st.wp;
  if (!ctx || !wp) return null;
  const g: PartGeom = structuredClone(ctx.prior);
  g.settings.push({
    machine: 'lathe', pose: ctx.pose,
    cut: { n: wp.n, zEnd: wp.zEnd, z0: zRight, outer: wp.outer.r.slice(0, wp.n), inner: wp.inner.r.slice(0, wp.n) },
    after: translation(-ctx.ex, -ctx.ey, -zRight),
  });
  g.length = wp.zEnd - zRight;
  return g;
}

/* ---------------- apply ---------------- */

export function apply(prev: LatheState, cmd: MachineCommand): StepResult {
  const st: LatheState = {
    ...prev,
    x: { ...prev.x }, top: { ...prev.top }, wear: { ...prev.wear }, rng: { ...prev.rng }, tail: { ...prev.tail, centre: prev.tail.centre ? { ...prev.tail.centre } : null }, live: { ...prev.live },
    wp: prev.wp ? cloneWp(prev.wp) : null,
    four: prev.four ? { ...prev.four } : null,
  };
  const events: SimEvent[] = [];
  let timeCost = 0;
  const wp = st.wp;
  const needWork = () => {
    if (!wp) { events.push({ type: 'warn', message: 'Nothing is chucked.' }); return false; }
    return true;
  };
  const needSpindle = () => {
    if (!st.spindleOn) { events.push({ type: 'crash', message: 'The spindle is stopped — the tool would just push against the work. Start the spindle.' }); return false; }
    return true;
  };

  const r0 = st.wp;
  const out = applySwitch();
  // the first cut in a four-jaw chucking commits the jaws: adjusting them now would lose the setting
  if (out.events.some((e) => e.type === 'cut') && r0) { st.cutInSetup = true; if (st.four) st.four.cut = true; }
  if (cmd.kind === 'chuck' || cmd.kind === 'unchuck') st.cutInSetup = false;
  if (cmd.kind === 'chuck' && !cmd.mandrel) st.onMandrel = null;
  if (cmd.kind === 'chuck' && st.tail.centre) { st.tail.centre.seated = false; st.tail.tip = (st.wp?.zEnd ?? 60) + 8; }
  return out;

  function applySwitch(): StepResult {
  switch (cmd.kind) {
    case 'chuck': {
      if (st.wp) { events.push({ type: 'warn', message: 'Unchuck the current piece first.' }); break; }
      st.setup += 1;
      const r = split(st.rng, `chuck:${st.setup}`);
      const e = (st.cond.chuckTir / 2) * uniform(r, 0.5, 1);
      if (st.chuckKind === 'centres') {
        if (!cmd.wp) { events.push({ type: 'warn', message: 'Between centres takes a part with a centre hole in each end, not bar stock.' }); st.setup -= 1; break; }
        const w = cmd.flip ? flipWp(cmd.wp) : cloneWp(cmd.wp);
        if (cmd.mandrel) {
          // on the mandrel: it turns about its own bore, give or take the mandrel's runout and the slack of the fit
          let bore = Infinity;
          for (let i = 0; i < w.n; i++) if (solidAt(w, i)) bore = Math.min(bore, 2 * w.inner.r[i]);
          if (!(bore > 0) || bore < cmd.mandrel.dia - 0.002) { events.push({ type: 'warn', message: 'It won’t go on the mandrel: the bore is too small (or there isn’t one right through).' }); st.setup -= 1; break; }
          if (bore > cmd.mandrel.dia + 0.1) { events.push({ type: 'warn', message: 'It flops about on the mandrel: the bore is far too big for it.' }); st.setup -= 1; break; }
          const k = mostSetup(w, 'inner');
          const pb = k == null ? [0, 0] : poseOf(w, k);
          const a1 = uniform(split(r, 'mandrel'), 0, 2 * Math.PI), a2 = uniform(split(r, 'fit'), 0, 2 * Math.PI);
          // pressed on along the taper until it's tight: no slack if the bore falls in the mandrel's range
          const slack = Math.max(0, bore - (cmd.mandrel.diaMax ?? cmd.mandrel.dia)) / 2;
          setPose(w, st.setup, [pb[0] + (cmd.mandrel.tir / 2) * Math.cos(a1) + slack * Math.cos(a2), pb[1] + (cmd.mandrel.tir / 2) * Math.sin(a1) + slack * Math.sin(a2)]);
          w.setup = st.setup; w.chuckE = 0; w.jawZ = 0; w.gripLength = 0;
          if (w.thread) w.thread.phaseValid = false;
          st.dog = { z: -1, r: 0 };       // the dog is on the mandrel, clear of the work
          st.onMandrel = { dia: cmd.mandrel.dia };
          st.wp = w;
          timeCost = 240;
          st.dialRefDia = null;
          rapidToStart(st);
          events.push({ type: 'info', message: `Pressed onto the mandrel between centres (${slack > 0.005 ? `${(2 * slack).toFixed(3)} mm of slack` : 'a snug fit'}). Bring the tailstock centre up.` });
          break;
        }
        if (!centreHole(w, 'start') || !centreHole(w, 'end')) { events.push({ type: 'warn', message: 'It needs a centre hole in each end. Centre drill both ends in the chuck first — or, if it’s bored, put it on a mandrel.' }); st.setup -= 1; break; }
        w.setup = st.setup; w.chuckE = 0; w.jawZ = 0; w.gripLength = 0;
        if (w.thread) w.thread.phaseValid = false;
        // it turns about the line through its two centre holes, wherever it's been before
        const cs = w.centreAt?.start ?? gripPose(w, 0, 3), ce = w.centreAt?.end ?? gripPose(w, w.zEnd - 3, w.zEnd);
        setPose(w, st.setup, [(cs[0] + ce[0]) / 2, (cs[1] + ce[1]) / 2]);
        const dz = Math.min(14, w.zEnd * 0.2);
        let rd = 0; for (let i = 0; i <= idxAt(dz); i++) rd = Math.max(rd, w.outer.r[Math.min(i, w.n - 1)]);
        st.dog = { z: dz, r: rd + 12 };
        st.wp = w;
        timeCost = 180;
        st.dialRefDia = null;
        rapidToStart(st);
        events.push({ type: 'info', message: 'On the spindle centre, with the dog clamped on the left end. Bring the tailstock centre up before you start the spindle.' });
        break;
      }
      if (st.chuckKind === 'four') {
        // the four-jaw: set roughly central by eye against the rings on the chuck face
        let base: Workpiece;
        if (cmd.wp) {
          base = cmd.flip ? flipWp(cmd.wp) : cloneWp(cmd.wp);
          if (cmd.grip != null) { base.jawZ = Math.max(0, Math.min(cmd.grip, base.zEnd - 2)); base.gripLength = 0; }
        } else if (cmd.stock) {
          const stickout = Math.min(cmd.stickout, cmd.stock.length - 5, MAX_OUT_SUPPORTED);
          base = makeRoundStock({ id: cmd.stock.id, materialId: cmd.stock.materialId, dia: cmd.stock.dia, stickout, gripLength: Math.max(cmd.stock.length - stickout, 5), boreDia: cmd.stock.boreDia, chuckE: 0, setup: st.setup });
        } else break;
        if (base.thread) base.thread.phaseValid = false;
        base.setup = st.setup; base.chuckE = 0;
        const r2 = split(st.rng, `four:${st.setup}`);
        const eBy = uniform(r2, 0.15, 0.6), ang = uniform(split(r2, 'a'), 0, 2 * Math.PI);
        st.four = { ex: eBy * Math.cos(ang), ey: eBy * Math.sin(ang), cut: false, base, flip: !!cmd.flip, offAxis: false, rays: null, raysStale: !!base.geom };
        placeFour(st);
        timeCost = 120; // four separate jaws to snug up [BAL][VERIFY]
        st.dialRefDia = null;
        if (st.wp) rapidToStart(st);
        events.push({ type: 'info', message: 'Chucked in the four-jaw, centred by eye against the rings. Dial it in — or set it off-centre on purpose.' });
        break;
      }
      if (cmd.wp) {
        const w = cmd.flip ? flipWp(cmd.wp) : cloneWp(cmd.wp);
        w.setup = st.setup; w.chuckE = e;
        if (w.thread) w.thread.phaseValid = false; // a thread picked up again: its angle to the spindle is unknown
        if (cmd.grip != null) { w.jawZ = Math.max(0, Math.min(cmd.grip, w.zEnd - 2)); w.gripLength = 0; }
        // the jaws centre what they grip, give or take the chuck's runout
        const gp = gripPose(w, 0, Math.max(w.jawZ ?? 0, 3)), a = uniform(split(r, 'ang'), 0, 2 * Math.PI);
        setPose(w, st.setup, [gp[0] + e * Math.cos(a), gp[1] + e * Math.sin(a)]);
        st.wp = w;
      } else if (cmd.stock) {
        const stickout = Math.min(cmd.stickout, cmd.stock.length - 5, MAX_OUT_SUPPORTED);
        // everything not sticking out is in the jaws or behind them in the spindle bore (pull-out stock)
        const grip = Math.max(cmd.stock.length - stickout, 5);
        st.wp = makeRoundStock({
          id: cmd.stock.id, materialId: cmd.stock.materialId, dia: cmd.stock.dia, stickout, gripLength: grip,
          boreDia: cmd.stock.boreDia, chuckE: e, setup: st.setup,
        });
        const a = uniform(split(r, 'ang'), 0, 2 * Math.PI);
        setPose(st.wp, st.setup, [e * Math.cos(a), e * Math.sin(a)]);
      }
      timeCost = 60; // §13 [BAL][VERIFY]
      st.dialRefDia = null;
      if (st.wp) rapidToStart(st);
      events.push({ type: 'info', message: 'Chucked in the three-jaw. Touch off before trusting the dials.' });
      break;
    }
    case 'pullOut': {
      if (!needWork()) break;
      if (wp!.origin) { events.push({ type: 'warn', message: 'That’s a finished part, not bar stock.' }); break; }
      const r = split(st.rng, `pull:${st.setup}:${st.pass}`);
      st.rng = { s: r.s };
      const d = Math.max(0, cmd.distance + normal(r, 0, cmd.sigma));
      if (wp!.gripLength - d < 8) { events.push({ type: 'warn', message: `Only ${wp!.gripLength.toFixed(0)} mm of bar left in the jaws — not enough to grip if you pull it out ${cmd.distance.toFixed(0)} mm. Time for a new bar.` }); break; }
      if (tailSupported(st)) { events.push({ type: 'warn', message: 'Wind the tailstock centre back before you open the chuck.' }); break; }
      if (wp!.zEnd + d > MAX_OUT_SUPPORTED) { events.push({ type: 'warn', message: 'That would leave more out of the chuck than the bed has room for.' }); break; }
      st.setup += 1;
      const e = (st.cond.chuckTir / 2) * uniform(split(st.rng, `chuck:${st.setup}`), 0.5, 1);
      const w = shiftOut(wp!, d);
      w.setup = st.setup; w.chuckE = e;
      const a = uniform(split(st.rng, `chuck:${st.setup}:ang`), 0, 2 * Math.PI);
      setPose(w, st.setup, [e * Math.cos(a), e * Math.sin(a)]);   // the jaws close on raw bar
      w.pulledBy = cmd.sigma <= 0.02 ? 'stop' : 'rule';
      st.wp = w;
      st.spindleOn = false;
      st.carriage += 0; // the carriage doesn't move; the work does
      timeCost = cmd.sigma <= 0.02 ? 50 : 80;
      events.push({ type: 'info', message: `Pulled the bar out ${cmd.sigma <= 0.02 ? 'to the bar stop' : `about ${cmd.distance.toFixed(0)} mm`} and re-tightened the chuck.` });
      break;
    }
    case 'unchuck': {
      st.wp = null; st.four = null; st.dog = null; st.onMandrel = null; st.spindleOn = false; timeCost = 30;
      if (st.tail.centre) { st.tail.centre.seated = false; st.tail.tip = 200; }
      break;
    }
    case 'dial': {
      const axisSl = cmd.axis === 'x' ? st.x : st.top;
      const before = cmd.axis === 'x' ? toolX(st) : toolZ(st);
      const { state: ns } = turnDial(axisSl, -cmd.grads);
      // Cross slide: positive grads = IN (towards the axis, −X). Top slide: positive = towards chuck (−Z).
      const trial: LatheState = { ...st, x: cmd.axis === 'x' ? ns : st.x, top: cmd.axis === 'top' ? ns : st.top };
      if (wp && cmd.axis === 'x') {
        const t = tool(st);
        const zt = toolZ(trial);
        const jc = idxAt(zt + t.noseRadius);
        const xt = toolX(trial);
        const engaged = jc >= 0 && jc < wp.n && solidAt(wp, jc) &&
          (t.kind === 'boring' ? xt > wp.inner.r[jc] && wp.inner.r[jc] > 0 : xt < wp.outer.r[jc]);
        if (engaged) {
          if (!st.spindleOn) { needSpindle(); break; }
          const pen = t.kind === 'boring' ? xt - wp.inner.r[jc] : wp.outer.r[jc] - xt;
          st.x = ns;
          if (t.kind === 'parting' || pen > 0.06) {
            const s = plunge(st, events);
            if (s) events.push({ type: 'cut', summary: s });
            timeCost += 10;
          } else {
            // touch: a light scratch ring
            const rec = { idealTip: toolXIdeal(st), contrib: zeroContrib(), ra: 3, flags: FLAG_HANDFEED, pass: ++st.pass, skin: 0, skinFactor: 1 };
            if (t.kind === 'boring') stampID(wp, zt, xt, t.noseRadius, rec);
            else stampOD(wp, zt, xt, t.noseRadius, rec);
            events.push({ type: 'touch', axis: 'x', penetration: pen });
          }
          break;
        }
      }
      if (wp && cmd.axis === 'top') {
        const zt = toolZ(trial);
        const xt = toolX(trial);
        if (zt < wp.zEnd && Math.abs(before - zt) > 0 && xt < maxOD(wp)) {
          if (!st.spindleOn) { needSpindle(); break; }
          if (wp.zEnd - zt < 0.06) events.push({ type: 'touch', axis: 'z', penetration: wp.zEnd - zt });
          else events.push({ type: 'warn', message: 'The tool is buried in the end face. Back it off, or use Face to take the cut.' });
        }
      }
      if (cmd.axis === 'x') st.x = ns; else st.top = ns;
      timeCost = 2;
      break;
    }
    case 'zero': {
      if (cmd.axis === 'x') {
        st.x = zeroDial(st.x);
        st.touchRefZ = toolZ(st);
        st.dialRefDia = cmd.refDia ?? null;
      } else {
        st.top = zeroDial(st.top);
        st.zZero = toolZIdeal(st);
      }
      timeCost = 5;
      break;
    }
    case 'touchOff': {
      // Touch-off helper (assist; does not change the physics): bring the tool to the surface.
      if (!needWork() || !needSpindle()) break;
      const r = split(st.rng, `touch:${st.pass}:${st.t}`);
      st.rng = { s: r.s };
      const t = tool(st);
      if (cmd.axis === 'x') {
        const jc = idxAt(toolZ(st) + t.noseRadius);
        if (!solidAt(wp!, jc)) { events.push({ type: 'warn', message: 'Move the carriage so the tool is over the work first.' }); break; }
        const target = t.kind === 'boring' ? wp!.inner.r[jc] : wp!.outer.r[jc];
        if (t.kind === 'boring' && target <= 0) { events.push({ type: 'warn', message: 'There is no bore to touch off on.' }); break; }
        // Back off past the slack, then approach in the working direction so the slack is taken up.
        const isBore = t.kind === 'boring';
        const backOff = Math.max(0.5, st.x.b + 0.2);
        const pDesired = target + normal(r, 0, 0.004) - toolOffset(st.toolId, st).x - topX(st);
        if (isBore) {
          st.x = moveBy(st.x, pDesired - backOff - st.x.s).state;   // retract towards the axis
          st.x = moveBy(st.x, pDesired + st.x.b - st.x.s).state;    // approach outward: p = s − b
        } else {
          st.x = moveBy(st.x, pDesired + backOff - st.x.s).state;   // retract outward
          st.x = moveBy(st.x, pDesired - st.x.s).state;             // approach inward: p = s
        }
        st.x = zeroDial(st.x);
        st.touchRefZ = toolZ(st);
        events.push({ type: 'touch', axis: 'x', penetration: 0 });
      } else {
        const zTarget = wp!.zEnd + normal(r, 0, 0.005);
        const pDesired = zTarget - st.carriage - toolOffset(st.toolId, st).z;
        st.top = moveBy(st.top, pDesired + 0.5 - st.top.s).state; // back off towards the tailstock
        st.top = moveBy(st.top, pDesired - st.top.s).state;       // approach towards the chuck: p = s
        st.top = zeroDial(st.top);
        st.zZero = toolZIdeal(st);
        events.push({ type: 'touch', axis: 'z', penetration: 0 });
      }
      timeCost = 30;
      break;
    }
    case 'jogZ': {
      const zFrom = toolZ(st);
      let delta = cmd.delta;
      if (wp && zFrom + delta < jawFace(wp) + 0.5 && toolX(st) < maxOD(wp) / 2 + 12) {
        delta = Math.min(0, jawFace(wp) + 0.5 - zFrom);
        events.push({ type: 'crash', message: 'Stopped just short of the chuck jaws.' });
      }
      st.carriage += delta;
      st.carriageIdeal += delta;
      if (wp) {
        const zTo = toolZ(st);
        const eng = engagedAlong(st, zFrom, zTo);
        if (eng && tool(st).kind === 'parting') {
          st.carriage -= delta; st.carriageIdeal -= delta;
          events.push({ type: 'crash', message: 'A parting blade can’t cut sideways — wind it out clear of the work before moving the carriage.' });
          break;
        }
        if (eng === 'solid') {
          const why = barCollision(st, wp, toolZ(st), toolX(st)) ?? 'The boring bar would hit the work.';
          st.carriage -= delta; st.carriageIdeal -= delta;
          events.push({ type: 'crash', message: why });
          break;
        }
        if (eng) {
          if (!needSpindle()) { st.carriage -= delta; st.carriageIdeal -= delta; break; }
          const s = runZPass(st, { zFrom, zTo, f: HAND_FEED, hand: true }, events);
          if (s && s.removed > 0.2) events.push({ type: 'cut', summary: s });
          if (s) timeCost += s.timeS;
        }
      }
      timeCost += 3;
      break;
    }
    case 'feedZ': {
      if (!needWork()) break;
      const r = split(st.rng, `feedZ:${st.pass}`);
      st.rng = { s: r.s };
      const zFrom = toolZ(st);
      let targetIdeal = cmd.to + st.zZero;
      const stopAt = st.chuckKind === 'centres' && st.dog ? st.dog.z + 0.5 : jawFace(wp!) + 0.5;
      if (toolZ(st) + (targetIdeal - toolZIdeal(st)) < stopAt && toolX(st) < (st.chuckKind === 'centres' && st.dog ? st.dog.r : maxOD(wp!) / 2 + 12)) {
        targetIdeal = toolZIdeal(st) + (stopAt - toolZ(st));
        events.push({ type: 'crash', message: st.chuckKind === 'centres' ? 'That would run the tool into the dog — the feed was knocked off short of it.' : 'That would run the tool into the chuck jaws — the feed was knocked off 0.5 mm short. Check your Z zero.' });
      }
      const dIdeal = targetIdeal - toolZIdeal(st);
      const sigma = st.carriageStop ? (st.cond.stopRepeat ?? 0.01) : 0.08; // [BAL] disengaging the feed by eye vs against a stop
      st.carriageIdeal += dIdeal;
      st.carriage += dIdeal + normal(r, 0, sigma);
      const zTo = toolZ(st);
      const eng = engagedAlong(st, zFrom, zTo);
      if (eng && tool(st).kind === 'parting') {
        st.carriageIdeal -= dIdeal; st.carriage = prev.carriage;
        events.push({ type: 'crash', message: 'A parting blade can’t cut sideways — wind it out clear of the work before moving the carriage.' });
        break;
      }
      const clash = eng ? blockCollision(st, Math.max(zFrom, zTo), toolX(st)) : null;
      if (clash) {
        st.carriageIdeal -= dIdeal; st.carriage = prev.carriage;
        events.push({ type: 'crash', message: clash });
        break;
      }
      if (eng === 'solid') {
        const why = barCollision(st, wp!, toolZ(st), toolX(st)) ?? 'The boring bar would hit the work.';
        st.carriageIdeal -= dIdeal; st.carriage = prev.carriage;
        events.push({ type: 'crash', message: why });
        break;
      }
      if (eng) {
        if (!needSpindle()) { st.carriageIdeal -= dIdeal; st.carriage = prev.carriage; break; }
        const s = runZPass(st, { zFrom, zTo, f: feedMm(st), hand: false }, events);
        if (s) { events.push({ type: 'cut', summary: s }); timeCost += s.timeS + 20; }
      } else {
        timeCost += 10;
      }
      break;
    }
    case 'face': {
      if (!needWork() || !needSpindle()) break;
      if (tailSupported(st)) { events.push({ type: 'crash', message: 'The tool would hit the tailstock centre — you can’t face the end with the centre in it.' }); break; }
      const s = facePass(st, events);
      if (s) { events.push({ type: 'cut', summary: s }); timeCost += s.timeS + 20; }
      break;
    }
    case 'drill': {
      if (!needWork() || !needSpindle()) break;
      const r = split(st.rng, `drill:${st.pass}`);
      st.rng = { s: r.s };
      const od = 2 * wp!.outer.r[Math.max(0, idxAt(wp!.zEnd) - 1)];
      if (cmd.dia > od - 1.5) { events.push({ type: 'crash', message: 'That drill is nearly as big as the work.' }); break; }
      const oversize = clamp(normal(r, 0.05, 0.02), 0.01, 0.12); // [VERIFY]
      drillHole(wp!, cmd.depth, cmd.dia + oversize);
      const N = st.rpm;
      const vc = cuttingSpeed(N, cmd.dia);
      const m = material(wp!.materialId);
      if (vc > m.hssSpeed[1] * 1.3) events.push({ type: 'warn', message: `Drill speed ${vc.toFixed(0)} m/min is fast for ${m.name}; the drill will dull quickly.` });
      timeCost = 60 + (cmd.depth / (0.08 * N)) * 60;
      st.pass += 1;
      events.push({ type: 'info', message: `Drilled ${cmd.label} to ${cmd.depth.toFixed(1)} mm deep.` });
      break;
    }
    case 'centreDrill': {
      if (!needWork() || !needSpindle()) break;
      if (tailSupported(st)) { events.push({ type: 'warn', message: 'The centre’s in the end — take it out first.' }); break; }
      // No. 2 centre drill: 1.98 pilot × 2.4 long, then the 60° countersink [VERIFY]
      const rp = 0.99, pilot = 2.4, rf = clamp(cmd.rFace, rp + 0.2, 2.38);
      const depthCs = (rf - rp) / Math.tan(Math.PI / 6);
      const tipLen = rp / Math.tan((59 * Math.PI) / 180);
      const apex = wp!.zEnd - depthCs - pilot;
      for (let i = Math.max(0, idxAt(apex)); i < wp!.n; i++) {
        const z = zAt(i); if (z > wp!.zEnd) break;
        const u = z - apex;
        const rr = u < tipLen ? rp * (u / tipLen) : u < pilot ? rp : rp + (u - pilot) * Math.tan(Math.PI / 6);
        if (rr > wp!.inner.r[i] && rr < wp!.outer.r[i]) { wp!.inner.r[i] = rr; wp!.inner.ideal[i] = NaN; wp!.inner.ra[i] = 3.2; wp!.inner.pass[i] = -2; wp!.inner.setup[i] = wp!.setup; }
      }
      wp!.centreAt = { ...(wp!.centreAt ?? {}), end: poseOf(wp!, wp!.setup) };
      timeCost = 60; st.pass += 1;
      events.push({ type: 'info', message: `Centre drilled the end (countersink Ø${(2 * rf).toFixed(1)}).` });
      break;
    }
    case 'centre': {
      if (cmd.action === 'fit') { st.tail.drill = null; st.tail.centre = { seated: false }; st.tail.tip = (wp?.zEnd ?? 60) + 8; timeCost = 60; break; }
      if (cmd.action === 'remove') { st.tail.centre = null; st.tail.tip = 200; timeCost = 30; break; }
      if (!st.tail.centre) { events.push({ type: 'warn', message: 'Put the live centre in the tailstock first.' }); break; }
      if (cmd.action === 'out') { st.tail.centre.seated = false; st.tail.tip = (wp?.zEnd ?? 60) + 8; timeCost = 10; break; }
      if (!needWork()) break;
      const hole = tailHole(st, wp!);
      if (!hole) { events.push({ type: 'warn', message: 'The end has no centre hole for the point to sit in. Centre drill it first.' }); break; }
      if (!st.cond.tailLocks) { events.push({ type: 'warn', message: 'The tailstock slides back as soon as the centre takes any load — it won’t lock without its clamp stud (R3).' }); break; }
      st.tail.tip = hole.seat;
      st.tail.centre.seated = true;
      timeCost = 30;
      events.push({ type: 'info', message: 'The centre’s in. Snug, not tight: the work should still turn by hand.' });
      break;
    }
    case 'partOff': {
      if (!needWork() || !needSpindle()) break;
      if (tailSupported(st)) { events.push({ type: 'crash', message: 'Back the centre off before you part off: held at both ends, the work closes on the blade and jams it.' }); break; }
      if (tool(st).kind !== 'parting') { events.push({ type: 'warn', message: 'Fit the parting blade first.' }); break; }
      const zLeft = toolZ(st);
      const pieceGeom = historyForPiece(st, zLeft + (tool(st).width ?? 2));
      const m = material(wp!.materialId);
      const t = tool(st);
      const cw = workComplianceFor(st, wp!, m)(zLeft + 1) + 1 / spindleStiff(st);
      const kEff = 1 / (cw + toolCompliance(st, wp!, zLeft));
      const f = 0.04;
      if (t.own?.deep != null && maxOD(wp!) / 2 > t.own.deep) { events.push({ type: 'crash', message: `A blade ${t.own.deep} mm deep won’t reach the middle. Part off with the parting blade.` }); break; }
      const kc = specificCuttingForce(m, f, t.rakeDeg, st.wear[st.toolId] ?? 0);
      const blim = chatterLimit(kEff, ZETA, kc);
      const chatter = (t.width ?? 2) > blim * STEADIES.parting!; // parting: full blade width engaged [APPROX]
      const piece = partOff(wp!, zLeft, t.width ?? 2, cmd.partId);
      if (piece && pieceGeom) { piece.geom = pieceGeom; piece.geomFlip = false; }
      const r0 = maxOD(st.wp!) / 2 || 10;
      const sum = emptySummary(st, 'part');
      sum.f = f; sum.chatter = chatter; sum.blim = blim; sum.apMax = t.width ?? 2;
      sum.vc = cuttingSpeed(st.rpm, 2 * r0);
      sum.timeS = (r0 / (f * st.rpm)) * 60;
      sum.ra = chatter ? 6.3 : 2.5;
      events.push({ type: 'cut', summary: sum });
      if (chatter) events.push({ type: 'warn', message: 'The blade chattered on the way in — less stickout or a tighter gib would help.' });
      if (piece) events.push({ type: 'parted', piece });
      timeCost = sum.timeS + 20;
      st.dialRefDia = null;
      break;
    }
    case 'spindle': {
      const out = wp ? wp.zEnd - jawFace(wp) : 0;
      if (cmd.on && wp && st.chuckKind === 'centres' && !tailSupported(st)) {
        events.push({ type: 'warn', message: 'Between centres the work is only held by the two points: bring the tailstock centre up first.' });
        break;
      }
      if (cmd.on && wp && out > WHIP_LD * maxOD(wp) && !tailSupported(st)) {
        events.push({ type: 'warn', message: `${out.toFixed(0)} mm of Ø${maxOD(wp).toFixed(1)} hanging out of the chuck with nothing at the end — it would whip. Bring the tailstock centre up first.` });
        break;
      }
      if (cmd.dir === -1 && !st.thread.tpi) { events.push({ type: 'warn', message: 'Reverse is for running back on the leadscrew with the half-nut in. Put the threading gears on first.' }); break; }
      st.rpm = cmd.rpm; st.spindleOn = cmd.on; if (cmd.dir) st.spindleDir = cmd.dir; timeCost = 5; break;
    }
    case 'feed': st.feedIdx = clamp(cmd.idx, 0, SOUTHFIELD_9.feedsIn.length - 1); timeCost = 10; break;
    case 'lube': st.lube = cmd.mode; timeCost = 5; break;
    case 'tool': {
      if (cmd.toolId !== st.toolId) {
        // The Z readout is the carriage's: it keeps your zero, but each tool sits at its own place in the
        // post, so after a change the readout is out by the difference until you touch off and zero again.
        const before = toolOffset(st.toolId, st).z;
        st.toolId = cmd.toolId;
        st.zZero += toolOffset(st.toolId, st).z - before;
        st.dialRefDia = null;
        timeCost = 180; // lantern toolpost [BAL][VERIFY]
        if (wp) rapidToStart(st, false);
        events.push({ type: 'info', message: 'Tool changed and brought up to the work. It sits differently in the post: your Z zero no longer fits it — touch it off and zero again.' });
      }
      break;
    }
    case 'regrind': {
      st.wear[cmd.toolId] = 0;
      timeCost = 180;
      break;
    }
    case 'wait': {
      if (wp) cool(wp, material(wp.materialId), cmd.seconds);
      timeCost = cmd.seconds;
      break;
    }
    case 'gears': {
      if (st.thread.halfNut !== 'open') { events.push({ type: 'warn', message: 'Open the half-nut before touching the gears.' }); break; }
      if (cmd.metric != null) {
        const train = st.cond.metricTrain;
        if (!train) { events.push({ type: 'warn', message: 'Metric pitches need a conversion gear on the banjo — a 127, or the 47/37 pair. You haven’t got one.' }); break; }
        if (!METRIC_PITCHES.includes(cmd.metric)) { events.push({ type: 'warn', message: `The conversion chart has no ${cmd.metric} mm.` }); break; }
        if (st.thread.metric?.pitch === cmd.metric) break;
        st.thread.metric = { pitch: cmd.metric, train };
        st.thread.tpi = MM_PER_INCH / (cmd.metric * trainFactor(train));
        st.thread.ls = uniform(split(st.rng, `gears:${st.t}:m${cmd.metric}`), 0, SOUTHFIELD_9.threadDialTeeth);
        st.spindleOn = false; st.spindleDir = 1;
        timeCost = SOUTHFIELD_9.gearChangeMin * 60 * 1.5;
        events.push({ type: 'info', message: `Gears set for ${cmd.metric} mm through the ${train} train. The thread dial means nothing now: keep the half-nut closed and run back in reverse.` });
        break;
      }
      if (cmd.tpi != null && !SOUTHFIELD_9.threadsTpi.includes(cmd.tpi)) { events.push({ type: 'warn', message: `The gear chart has no ${cmd.tpi} TPI.` }); break; }
      if (cmd.tpi === st.thread.tpi && !st.thread.metric) break;
      st.thread.tpi = cmd.tpi;
      st.thread.metric = null;
      if (cmd.tpi == null) st.spindleDir = 1;
      // re-meshing the train puts the leadscrew at some new angle to the spindle
      st.thread.ls = uniform(split(st.rng, `gears:${st.t}:${cmd.tpi}`), 0, SOUTHFIELD_9.threadDialTeeth);
      st.spindleOn = false;
      timeCost = SOUTHFIELD_9.gearChangeMin * 60;
      events.push({ type: 'info', message: cmd.tpi ? `Change gears set for ${cmd.tpi} TPI.` : 'Gears back on the power feeds.' });
      break;
    }
    case 'mountChuck': {
      if (cmd.chuck === st.chuckKind) break;
      if (st.wp) { events.push({ type: 'warn', message: 'Take the work out first.' }); break; }
      st.chuckKind = cmd.chuck;
      st.spindleOn = false;
      timeCost = 900; // spin one off the nose, clean the threads, spin the other on [BAL][VERIFY]
      if (cmd.chuck === 'centres') timeCost = 600;   // the chuck off, the catch plate on, the centre in the spindle taper
      events.push({ type: 'info', message: cmd.chuck === 'four' ? 'Four-jaw on. Each jaw moves on its own: you can centre work exactly — or hold it off-centre on purpose.' : cmd.chuck === 'centres' ? 'Catch plate on and the centre in the spindle. Work goes between this centre and the tailstock’s, driven by a dog.' : 'Three-jaw back on.' });
      break;
    }
    case 'compound': {
      if (cmd.deg === st.compoundDeg) break;
      // the tool goes wherever the swung slide now puts it; the collar means nothing until you zero it
      st.compoundDeg = cmd.deg;
      st.top = zeroDial(st.top);
      timeCost = 180;
      events.push({ type: 'info', message: cmd.deg ? 'Top slide swung over to 29½° for threading — infeed on the left flank.' : 'Top slide back parallel to the bed.' });
      break;
    }
  }
  st.t += timeCost;
  // passive cooling during anything that took time (except cutting, already integrated)
  if (st.wp && cmd.kind !== 'wait' && timeCost > 0 && !events.some((e) => e.type === 'cut')) {
    cool(st.wp, material(st.wp.materialId), timeCost);
  }
  return { state: st, events, timeCost };
}
}

/**
 * Boring-bar collision from its real cross-section (in the plane through the axis and the tip).
 * The tip stands BAR_TIP_PROUD proud of an 8 mm round bar, so the bar body spans radially
 * [x − proud − D, x − proud]. Material spans [r_in, r_out] on the tip side and [−r_out, −r_in] on the
 * far side (solid through the axis when there is no hole). Only the body behind the cutting nose is
 * checked: the nose itself cuts. Returns why it collides, or null.
 */
export const BAR_TIP_PROUD = 0.8;
/** Your own tool block, with a short tool in it: its corner reaches the tailstock before the tool reaches thin work. */
function blockCollision(st: LatheState, z: number, x: number): string | null {
  const b = st.block;
  if (!b || !st.tail.centre || tool(st).kind === 'boring') return null;
  // the tool sits at the block's left-hand side, so most of the block is on the tailstock's
  if (z + b.w - 2 <= st.tail.tip + CENTRE_HOUSING_AT || x + b.out >= CENTRE_HOUSING_R + 1) return null;
  return `Your tool block would hit the tailstock: the tool only stands ${b.out} mm out of it. Put the old post back for this, or make a block with more reach.`;
}
export function barCollision(st: LatheState, wp: Workpiece, z: number, x: number): string | null {
  const t = tool(st);
  if (st.chuckKind === 'centres' && st.dog) {
    const w = t.kind === 'parting' ? (t.width ?? 2) : 2 * t.noseRadius;
    if (z < st.dog.z + 0.5 && z + w > -40 && x < st.dog.r) return 'The tool would hit the dog — it goes round with the work. Turn that end with the part the other way round.';
  }
  if (st.tail.centre && st.tail.tip < wp.zEnd + 40) {
    const w = t.kind === 'parting' ? (t.width ?? 2) : 2 * t.noseRadius;
    for (const zz of [z, z + w / 2, z + w]) if (x < centreRadiusAt(st, zz) + 0.2) return 'The tool would hit the tailstock centre.';
  }
  const clash = blockCollision(st, z, x);
  if (clash) return clash;
  // a grooving blade only goes as deep as it was ground
  if (t.kind === 'parting' && t.own?.deep != null) {
    const w = t.width ?? 2;
    for (const zz of [z - 0.3, z + w + 0.3]) {
      const i = idxAt(zz);
      if (solidAt(wp, i) && wp.outer.r[i] - x > t.own.deep) return `The blade only stands ${t.own.deep} mm proud: its shoulder is on the work.`;
    }
  }
  if (t.kind !== 'boring') return null;
  const D = t.diameter ?? 8;
  const top = x - BAR_TIP_PROUD, bottom = top - D;
  if (t.own?.out != null && wp.zEnd - z > t.own.out - 6 && solidAt(wp, idxAt(z + t.noseRadius))) return `That’s as deep as this bar goes: its neck is ${(t.own.out - 8).toFixed(0)} mm long and the holder is up against the work.`;
  for (let zz = z + t.noseRadius + DZ; zz <= Math.min(wp.zEnd, z + 60); zz += DZ) {
    const i = idxAt(zz);
    if (!solidAt(wp, i)) continue;
    const rin = wp.inner.r[i], rout = wp.outer.r[i];
    if (bottom >= rout || top <= -rout) continue;            // the bar is clear of the work radially
    if (rin < 1) return 'The boring bar would run into solid metal — there is no hole there yet. Drill one first.';
    if (bottom < -rin) return `The back of the ${D} mm bar would hit the far side of the ${(2 * rin).toFixed(2)} mm bore. Move the tip out towards the wall you are cutting${2 * rin < D + BAR_TIP_PROUD + 0.5 ? ', or open the hole with a bigger drill first' : ''}.`;
    if (top > rin) return 'The bar body would rub the bore wall behind the tip — take less depth per pass.';
  }
  return null;
}

/** Rapid the tool to a safe start: just past the end face, clear of the surface it will cut. */
function rapidToStart(st: LatheState, resetZ = true) {
  const wp = st.wp!;
  const t = tool(st);
  const o0 = toolOffset(st.toolId, st);
  const off = { x: o0.x + topX(st), z: o0.z };
  const dz = wp.zEnd + 3 - toolZ(st);
  st.carriage += dz; st.carriageIdeal += dz;
  const iEnd = Math.max(0, idxAt(wp.zEnd) - 1);
  if (t.kind === 'boring') {
    const rin = wp.inner.r[iEnd];
    const D = t.diameter ?? 8;
    // centre the bar body in the hole, but keep the tip off the wall
    const tip = rin > 0 ? Math.min(rin - 0.05, Math.max((D + BAR_TIP_PROUD * 2) / 2, rin - 0.3)) : 0;
    st.x = moveBy(st.x, tip - off.x - 3 - st.x.s).state;
    st.x = moveBy(st.x, tip - off.x + st.x.b - st.x.s).state; // approaching outward leaves the slide b behind the screw
  } else {
    const tip = maxOD(wp) / 2 + 2;
    st.x = moveBy(st.x, tip - off.x + 3 - st.x.s).state;
    st.x = moveBy(st.x, tip - off.x - st.x.s).state;
  }
  // the collar reading means nothing until you touch off: start it at zero
  st.x = zeroDial(st.x);
  st.top = zeroDial(st.top);
  if (resetZ) st.zZero = toolZIdeal(st);
  st.touchRefZ = toolZ(st);
}

export function maxOD(wp: Workpiece): number {
  let m = 0;
  for (let i = 0; i < wp.n; i++) if (solidAt(wp, i)) m = Math.max(m, 2 * wp.outer.r[i]);
  return m;
}

function engagedAlong(st: LatheState, zFrom: number, zTo: number): boolean | 'solid' {
  const wp = st.wp!;
  const t = tool(st);
  const xt = toolX(st);
  const lo = Math.min(zFrom, zTo), hi = Math.max(zFrom, zTo);
  for (let z = lo; z <= hi + 1e-9; z += DZ) {
    const j = idxAt(z + t.noseRadius);
    if (!solidAt(wp, j)) continue;
    if (t.kind === 'boring') {
      if (barCollision(st, wp, z, xt)) return 'solid';
      if (wp.inner.r[j] > 0 && xt > wp.inner.r[j]) return true;
    } else if (xt < wp.outer.r[j]) return true;
  }
  return false;
}

/** Radial plunge at the current Z (cross-slide fed in by hand, or parting). */
function plunge(st: LatheState, events: SimEvent[]): CutSummary | null {
  const wp = st.wp!;
  const t = tool(st);
  const zt = toolZ(st);
  const xt = toolX(st);
  const rec = { idealTip: toolXIdeal(st), contrib: zeroContrib(), ra: 3.5, flags: FLAG_HANDFEED, pass: ++st.pass, skin: 0, skinFactor: 1 };
  if (t.kind === 'parting') {
    const w = t.width ?? 2;
    for (let z = zt; z <= zt + w; z += DZ) {
      const i = idxAt(z);
      if (solidAt(wp, i) && wp.outer.r[i] > xt) { wp.outer.r[i] = Math.max(xt, wp.inner.r[i]); wp.outer.ra[i] = 3.2; }
    }
  } else if (t.kind === 'boring') stampID(wp, zt, xt, t.noseRadius, rec);
  else stampOD(wp, zt, xt, t.noseRadius, rec);
  const s = emptySummary(st, 'plunge');
  s.timeS = 8;
  if (xt <= 0.01) events.push({ type: 'info', message: 'Plunged to centre.' });
  return s;
}

function facePass(st: LatheState, events: SimEvent[]): CutSummary | null {
  const wp = st.wp!;
  const m = material(wp.materialId);
  const t = tool(st);
  if (t.kind !== 'turning') { events.push({ type: 'warn', message: 'Face with a turning tool.' }); return null; }
  const zt = toolZ(st);
  const depth = wp.zEnd - zt;
  if (depth <= 0) { events.push({ type: 'info', message: 'Air cut — the tool is clear of the end face. Advance the top slide.' }); return null; }
  if (depth > 2.5) { events.push({ type: 'crash', message: `That would take ${depth.toFixed(1)} mm off the face in one go. Take it in lighter passes (≤ 2.5 mm).` }); return null; }
  const f = 0.08;
  const r0 = maxOD(wp) / 2;
  const vc = cuttingSpeed(st.rpm, 2 * r0);
  const h = chipThickness(f);
  const kc = specificCuttingForce(m, h, t.rakeDeg, st.wear[st.toolId] ?? 0) * (t.own?.kc ?? 1);
  const F = forces(kc, depth, f, t.own?.push);
  const pW = cuttingPower(F.Fc, vc);
  const pAvail = SOUTHFIELD_9.motorW * SOUTHFIELD_9.efficiency;
  const T = 20 + LUBE[st.lube].temp * cookTemperatureRise(m, kc, vc, h);
  const sum = emptySummary(st, 'face');
  sum.f = f; sum.apMax = depth; sum.vc = vc; sum.powerW = pW; sum.tCut = T;
  const cc = chipColour(T); sum.chip = cc.name; sum.chipHex = cc.hex;
  sum.stall = pW > pAvail;
  sum.bue = st.lube === 'dry' && vc < m.vBue;
  sum.ra = Math.max(t.own?.edge ?? 0.4, raTheoretical(f, t.noseRadius)) * (sum.stall ? 1.5 : 1) * (sum.bue ? 3 : 1);
  sum.timeS = (r0 / (f * st.rpm)) * 60;
  faceAt(wp, zt, { ra: sum.ra, pass: ++st.pass, label: 'faced' });
  const life = t.toolMaterial === 'hss' ? m.taylor.hss : m.taylor.carbide;
  const dWear = sum.timeS / 60 / (taylorLife(vc / LUBE[st.lube].life, life.n, life.C) * edgeLife(t, m));
  st.wear[st.toolId] = Math.min((st.wear[st.toolId] ?? 0) + dWear, 1.2);
  sum.wearDelta = dWear;
  heatStep(wp, m, massKg(wp, m.density), surfaceAreaM2(wp), pW, sum.timeS, st.lube);
  return sum;
}
