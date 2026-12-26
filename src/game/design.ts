/**
 * game/design — the design bench: tools and fittings of the player's own. Choose the sizes and what it's made of,
 * see what that would do, draw it up, then make it — turned, milled or ground — and what you made (not what you
 * drew) sets the numbers the lathe works with. A stouter bar bores deeper and truer, a thin blade cuts a circlip
 * groove, a steady holds a spindle no centre can keep still: each opens work the shop couldn't take before.
 *
 * Nothing here is a level or a bonus: every effect is the same physics the inherited tools go through. [BAL] numbers.
 */
import type { Tool } from '../content/schemas';
import { material } from '../content/materials';
import { normal } from '../core/rng';
import { barCompliance, edgeLife, tool, toolTipKStiffness, STEADIES, ZETA, centreHole } from '../sim/lathe';
import { chatterLimit, raTheoretical, secondMoment, specificCuttingForce } from '../sim/physics';
import { SNAP } from '../sim/manual';
import { zoneStats, type Workpiece } from '../sim/workpiece';
import type { Feature, Job } from './jobs';
import { bodyStats, bodyTir, byDrawing } from './tooling';
import { log, rngFor, spend, storyCheck, type GameState } from './state';

export type DesignKind = 'bit' | 'groover' | 'bar' | 'mandrel' | 'rest' | 'block';
export const DESIGN_KINDS: DesignKind[] = ['bit', 'groover', 'bar', 'rest', 'block', 'mandrel'];

export interface Grind {
  /** still to come off (or, for a nose, still to be rounded), mm: below nought it's gone past */
  left: number;
  /** °C at the edge, whether it's been burnt, and how keen it is (0–1) */
  temp: number; burnt: number; keen: number; strokes: number;
}
export interface Design {
  id: string; kind: DesignKind; mark: number; name: string;
  p: Record<string, number>; mat: string; day: number;
  /** drawn: on paper; grinding: at the wheel; made: in the drawer; away: made, but not wanted at the lathe */
  status: 'drawn' | 'grinding' | 'made' | 'away';
  grind?: Grind;
  /** what was made: its measured sizes, and how close to the drawing (0 dead on, 1 just inside) */
  made?: { day: number; k: number; dims: Record<string, number> };
  uses: number;
  /** the job it was drawn up for */
  for?: string;
}

export interface Param { key: string; label: string; min: number; max: number; step: number; unit: string; hint: string }
export interface KindDef {
  kind: DesignKind; name: string;
  /** what it's for, one line */
  blurb: string;
  how: 'ground' | 'turned' | 'milled';
  /** where you'd make it, in words */
  made: string;
  params: Param[];
  /** what it could be made of (ground tools: HSS) */
  mats: string[];
  start: Record<string, number>;
}

const P = (key: string, label: string, min: number, max: number, step: number, unit: string, hint: string): Param => ({ key, label, min, max, step, unit, hint });

export const KINDS: Record<DesignKind, KindDef> = {
  bit: {
    kind: 'bit', name: 'Turning tool', how: 'ground', made: 'Ground from an HSS blank on the bench grinder', mats: ['hss'],
    blurb: 'A lathe tool ground your way. A big nose leaves a fine finish but pushes harder on the work; a small one is gentle on thin work and leaves threads.',
    params: [
      P('nose', 'Nose radius', 0.1, 2, 0.1, 'mm', 'Bigger: finer finish at the same feed, more push on the work, a bigger fillet left in a corner.'),
      P('rake', 'Top rake', 0, 32, 2, '°', 'More: cuts easier and pushes less, but the edge is thinner. Steel likes 12–18, aluminium 30, brass almost none.'),
    ],
    start: { nose: 0.8, rake: 14 },
  },
  groover: {
    kind: 'groover', name: 'Grooving tool', how: 'ground', made: 'Ground from an HSS blank on the bench grinder', mats: ['hss'],
    blurb: 'A narrow blade for circlip and O-ring grooves the 2 mm parting blade is too wide for.',
    params: [
      P('w', 'Blade width', 0.7, 4, 0.05, 'mm', 'Cuts any groove this wide or wider (wider ones in two bites).'),
      P('deep', 'Blade depth', 1, 12, 0.5, 'mm', 'How far in it goes before its shoulder meets the work. Long and thin snaps.'),
    ],
    start: { w: 1.1, deep: 3 },
  },
  bar: {
    kind: 'bar', name: 'Boring bar', how: 'turned', made: 'Turned on the lathe, fitted with a scrap of HSS', mats: ['steel-1018', 'steel-12l14', 'ss-304', 'brass-360', 'al-6061'],
    blurb: 'The bar that came with the lathe is 8 mm: too fat for a small hole, too thin for a deep one. Make one to fit the hole you’ve got.',
    params: [
      P('neck', 'Neck Ø', 4, 15, 0.5, 'mm', 'Fatter is far stiffer (fourth power), but it has to go down the hole: the smallest bore is about 1.5 mm more.'),
      P('reach', 'Neck length', 10, 70, 1, 'mm', 'As long as the bore is deep and no longer: twice as long springs eight times as far.'),
      P('nose', 'Nose radius', 0.1, 0.8, 0.1, 'mm', 'Bigger: finer finish, more push.'),
    ],
    start: { neck: 11, reach: 40, nose: 0.2 },
  },
  rest: {
    kind: 'rest', name: 'Travelling steady', how: 'turned', made: 'Its finger turned on the lathe; the bracket’s an offcut and two bolts', mats: ['bronze-932', 'brass-360', 'steel-1018', 'al-6061', 'ss-304'],
    blurb: 'A finger that follows the tool and holds thin work up against the cut. With it, a long thin spindle comes out the same size all the way along.',
    params: [
      P('d', 'Finger Ø', 5, 12, 0.5, 'mm', 'Fatter is stiffer, but it takes up that much room behind the tool.'),
      P('len', 'Finger reach', 18, 31, 0.5, 'mm', 'Longer reaches thinner work, and springs more.'),
    ],
    start: { d: 9, len: 29 },
  },
  block: {
    kind: 'block', name: 'Solid tool block', how: 'milled', made: 'Squared on the mill or the vertical slide from a sawn block', mats: ['steel-1018'],
    blurb: 'A block of steel in place of the old lantern post. The tool hardly gives, so heavier cuts don’t chatter and a light one takes what the dial says.',
    params: [
      P('w', 'Block width', 18, 24, 0.5, 'mm', 'Wider is stiffer, but its corner gets nearer the tailstock.'),
      P('out', 'Tool stands out', 8, 26, 1, 'mm', 'Shorter is stiffer. Too short and the block meets the tailstock when the work is thin.'),
    ],
    start: { w: 22, out: 14 },
  },
  mandrel: {
    kind: 'mandrel', name: 'Mandrel', how: 'turned', made: 'Turned between centres on the lathe', mats: ['steel-1018', 'steel-12l14', 'ss-304'],
    blurb: 'A true shaft your bored part presses onto, so its outside comes out true to its hole. Make it to the hole you’ve actually bored: measure it first.',
    params: [
      P('bore', 'For a bore of Ø', 8, 24, 0.01, 'mm', 'What the bore measures. It should go on by hand and tighten on the taper.'),
      P('body', 'Body length', 30, 110, 5, 'mm', 'A little longer than the work.'),
    ],
    start: { bore: 16, body: 60 },
  },
};

/** Drawings that come with the shop: good to make as they are, or a place to start from. */
export interface Plan { id: string; kind: DesignKind; name: string; p: Record<string, number>; mat: string; opens: string }
export const PLANS: Plan[] = [
  { id: 'finisher', kind: 'bit', name: 'Finishing tool', p: { nose: 1.2, rake: 14 }, mat: 'hss', opens: 'work that has to look as good as it fits: finer than Ra 1 without filing' },
  { id: 'clip-blade', kind: 'groover', name: 'Circlip blade', p: { w: 0.9, deep: 2.5 }, mat: 'hss', opens: 'pins with circlip grooves, any size from Ø8' },
  { id: 'deep-bar', kind: 'bar', name: 'Deep boring bar', p: { neck: 12, reach: 48, nose: 0.2 }, mat: 'steel-1018', opens: 'long sleeves and barrels, Ø13.5 and up' },
  { id: 'small-bar', kind: 'bar', name: 'Small boring bar', p: { neck: 6, reach: 20, nose: 0.2 }, mat: 'steel-1018', opens: 'valve guides and clock bushes, down to Ø7.5' },
  { id: 'steady', kind: 'rest', name: 'Travelling steady', p: { d: 9, len: 29.5 }, mat: 'bronze-932', opens: 'slim spindles, Ø5 to Ø19, end to end' },
  { id: 'post', kind: 'block', name: 'Solid tool block', p: { w: 22, out: 14 }, mat: 'steel-1018', opens: 'heavier cuts without chatter, and the last hundredth on close ones' },
];

/** How close to its drawing a made tool came, in words. */
export const madeWords = (k: number) => (k < 0.25 ? 'as good as the drawing' : k < 0.6 ? 'close to the drawing' : 'just inside the drawing');
export const MAT_WORDS = (id: string) => (id === 'hss' ? 'High-speed steel' : material(id).name);

const HOLD = 45;              // the shank a boring bar is held by, mm
const REST_HELD = 10;         // the part of a finger inside the bracket, mm
const REST_AT = 32;           // from the bracket to the lathe's axis, mm
const REST_TRAVEL = 14;       // how much bigger the work can be than the thinnest it reaches, mm on Ø
const BLOCK_H = 22;           // a block's height, set by the lathe's centre height, mm
export const shankFor = (neck: number) => (neck <= 12 ? 12.7 : 15.875);

const clampP = (kind: DesignKind, p: Record<string, number>) => Object.fromEntries(KINDS[kind].params.map((d) => {
  const v = Number.isFinite(p[d.key]) ? p[d.key] : KINDS[kind].start[d.key];
  return [d.key, Math.round(Math.min(d.max, Math.max(d.min, Math.round(v / d.step) * d.step)) * 1000) / 1000];
}));

/* ---------------- the drawing ---------------- */

/** The part to make, as a drawing (null: it's ground at the bench). */
export function designJob(d: Pick<Design, 'id' | 'kind' | 'p' | 'mat' | 'name'>): Job | null {
  const { p } = d;
  let features: Feature[], stock: Job['stock'] | undefined;
  if (d.kind === 'bar') {
    const L = p.reach + HOLD;
    features = [
      { kind: 'od', label: 'Neck Ø', s0: 1.5, s1: p.reach - 1, nominal: p.neck, plus: 0.1, minus: 0.1, span: [0, p.reach] },
      { kind: 'od', label: 'Shank Ø (sits in the holder)', s0: p.reach + 3, s1: L - 1.5, nominal: shankFor(p.neck), plus: 0.02, minus: 0.08, span: [p.reach, L] },
      { kind: 'length', label: 'Length', nominal: L, plus: 0.5, minus: 0.5 },
    ];
  } else if (d.kind === 'rest') {
    const L = p.len + REST_HELD;
    features = [
      { kind: 'od', label: 'Finger Ø (slides in the bracket)', s0: 1.5, s1: L - 1.5, nominal: p.d, plus: 0, minus: 0.04 },
      { kind: 'length', label: 'Length', nominal: L, plus: 0.2, minus: 0.2 },
    ];
  } else if (d.kind === 'mandrel') {
    const L = p.body + 25;
    features = [
      { kind: 'od', label: 'Body Ø, a hair tapered', s0: 10, s1: 10 + p.body, nominal: p.bore, plus: 0.02, minus: 0.02 },
      { kind: 'length', label: 'Length', nominal: L, plus: 1, minus: 1 },
    ];
  } else if (d.kind === 'block') {
    stock = { shape: 'square', w: 25.4, t: 25.4 };
    features = [
      { kind: 'flats', label: 'Block', s0: 2, s1: 43, n: 4, nominal: BLOCK_H, ...(p.w !== BLOCK_H ? { nominal2: p.w } : {}), plus: 0.05, minus: 0.05, ang: 0.5 },
      { kind: 'length', label: 'Length (sawn)', nominal: 45, plus: 0.5, minus: 0.5 },
    ];
  } else return null;
  return {
    id: `own-${d.id}`, customer: 'neighbour', title: d.name, brief: KINDS[d.kind].blurb, kind: 'lathe', qty: 1, materialId: d.mat, units: 'metric',
    features, ...(stock ? { stock } : {}), pay: 0, refHours: 0, offeredDay: 0, deadlineDay: 0, status: 'active',
  } as Job;
}

/** What can't be built, or would be a waste of a bar, said before you make it. `stop`: it won't do. */
export function designNotes(d: Pick<Design, 'kind' | 'p' | 'mat'>): { text: string; stop?: boolean }[] {
  const { p } = d, out: { text: string; stop?: boolean }[] = [];
  if (d.kind === 'bar') {
    if (p.reach / p.neck > 8) out.push({ text: `${p.reach} long on a Ø${p.neck} neck: it will sing like a tuning fork. Shorter, or fatter.` });
    if (!d.mat.startsWith('steel') && !d.mat.startsWith('ss')) out.push({ text: `${material(d.mat).name} gives ${(200 / material(d.mat).E_GPa).toFixed(1)} times as much as steel.` });
    if (d.mat === 'ss-304') out.push({ text: 'Stainless is no stiffer than mild steel, and a good deal harder to turn.' });
  }
  if (d.kind === 'groover') {
    if (p.deep > 10 * p.w) out.push({ text: `A ${p.w} mm blade ${p.deep} deep would snap on the grinder.`, stop: true });
    else if (p.deep > SNAP * p.w) out.push({ text: `More than ${SNAP} times as deep as it’s wide: the first chatter will snap it.` });
  }
  if (d.kind === 'bit') {
    if (p.nose >= 1.4) out.push({ text: 'A nose this big wants a stiff setup: on anything long it will chatter.' });
    if (p.rake > 22) out.push({ text: 'A lovely edge for aluminium. In steel it’ll crumble.' });
    if (p.rake < 6) out.push({ text: 'Good in brass and bronze. In steel it rubs as much as it cuts.' });
  }
  if (d.kind === 'rest' && d.mat !== 'bronze-932') out.push({ text: d.mat === 'brass-360' ? 'Brass will do. Bronze wears better.' : `${material(d.mat).name} on a turned surface: it will score it.` });
  if (d.kind === 'block' && p.out < 13) out.push({ text: `With the tailstock up, it won’t reach work thinner than Ø${2 * (18 - p.out)} at that end.` });
  return out;
}

/* ---------------- what it does ---------------- */

/** Push on the work for a nose of this radius, against the 0.4 mm of the standard tool. [BAL] */
const pushOf = (nose: number) => 0.7 + 0.75 * nose;
/** The sizes it was drawn to, before there's one to measure. */
const drawnDims = (d: Pick<Design, 'kind' | 'p'>): Record<string, number> => (d.kind === 'mandrel' ? { dia: d.p.bore - 0.01, diaMax: d.p.bore + 0.01, tir: 0.01 } : { ...d.p, keen: 0.9, soft: 0 });

type Shape = Pick<Design, 'id' | 'kind' | 'p' | 'mat' | 'name' | 'mark' | 'made'>;
const got = (d: Shape) => ({ k: d.made?.k ?? 0.5, dims: d.made?.dims ?? drawnDims(d) });

/** The lathe tool it makes (turning, grooving, boring). As made, or as drawn and made fairly well. */
export function toolOf(d: Shape): Tool | null {
  const { k, dims } = got(d);
  const base = { schemaVersion: 1 as const, id: d.id, name: d.name, toolMaterial: 'hss' as const, priceIndex: 1 };
  const jig = (d.mark % 5) * 0.13;   // each sits a little differently in the post
  if (d.kind === 'bit' || d.kind === 'groover') {
    const keen = dims.keen ?? 0.9;
    const own = { kc: 1.1 - 0.15 * keen, edge: 0.55 - 0.27 * keen, life: dims.soft ? 0.3 : 1, off: { x: 0.31 + jig, z: d.kind === 'bit' ? -0.4 - jig : 3.1 + jig } };
    return d.kind === 'bit'
      ? { ...base, kind: 'turning', noseRadius: dims.nose, rakeDeg: dims.rake, own: { ...own, push: pushOf(dims.nose) } }
      : { ...base, kind: 'parting', noseRadius: 0.05, rakeDeg: 5, width: dims.w, own: { ...own, push: 1, deep: dims.deep } };
  }
  if (d.kind === 'bar') {
    return {
      ...base, kind: 'boring', noseRadius: dims.nose, rakeDeg: 10, diameter: dims.neck, minBore: dims.neck + 1.5,
      own: { out: dims.reach + 8, E: material(d.mat).E_GPa * 1000, rock: 1 + 0.5 * k, kc: 1, push: pushOf(dims.nose) / pushOf(0.2), edge: 0.4, life: 1, off: { x: -14.3 - (dims.neck - 8) / 2 - jig, z: 2.1 + jig } },
    };
  }
  return null;
}
/** The finish a finger leaves where it bears, µm Ra. [BAL] */
const FINGER_RA: Record<string, number> = { 'bronze-932': 0.6, 'brass-360': 0.9, 'al-6061': 2.2, 'steel-1018': 2.5, 'steel-12l14': 2.5, 'ss-304': 3 };
export function restOf(d: Shape) {
  const { k, dims } = got(d);
  const lo = Math.max(3, 2 * (REST_AT - dims.len));
  return { id: d.id, k: ((3 * material(d.mat).E_GPa * 1000 * secondMoment(dims.d)) / dims.len ** 3) * (1 - 0.35 * k), lo, hi: lo + REST_TRAVEL, d: dims.d, ra: FINGER_RA[d.mat] ?? 2 };
}
export function blockOf(d: Shape) {
  const { k, dims } = got(d);
  return { id: d.id, k: 1 + 1.5 * (dims.w / 22) ** 2 * (12 / dims.out) ** 1.5 * (1 - 0.4 * k), out: dims.out, w: dims.w };
}
export const mandrelOf = (d: Shape) => { const { dims } = got(d); return { dia: dims.dia, diaMax: dims.diaMax, tir: dims.tir }; };

/** One thing a design does, in words and numbers, against what the shop has now. */
export interface Line { label: string; value: string; now?: string; good?: boolean; note?: string }

/** The deepest finishing cut that won't chatter, mm (radial), for a tip that gives `c` mm/N. */
const quiet = (c: number, matId: string, rake: number, push = 1, kind: 'turning' | 'boring' = 'boring') => (STEADIES[kind] ?? 1) * chatterLimit(1 / c, ZETA, specificCuttingForce(material(matId), 0.08, rake, 0)) / push;
const n2 = (v: number) => (v < 0.095 ? v.toFixed(3) : v.toFixed(2));

/** What it would do (as drawn), or does (as made). */
export function designLines(g: GameState, d: Shape): Line[] {
  const gib = g.lathe.sim?.cond.gib ?? 0.45, slide = 1 / toolTipKStiffness(gib);
  const mk = (label: string, value: string, now?: string, good?: boolean, note?: string): Line => ({ label, value, now, good, note });
  if (d.kind === 'bit') {
    const t = toolOf(d)!, own = t.own!, ra = (r: number, fl: number) => Math.max(fl, raTheoretical(0.1, r));
    const a = ra(t.noseRadius, own.edge), b = ra(0.4, 0.4);
    const push = own.push * own.kc * (1 - 0.01 * (t.rakeDeg - 12)) - 1;
    const life = (m: string) => Math.round(100 * edgeLife(t, material(m)));
    return [
      mk('Finish at 0.1 mm/rev', `Ra ${a.toFixed(2)} µm`, `Ra ${b.toFixed(2)}`, a < b - 0.02),
      mk('Push on the work', `${push >= 0 ? '+' : '−'}${Math.abs(Math.round(100 * push))}%`, 'the old tool', push <= 0.02),
      mk('Fillet left in a corner', `R${t.noseRadius.toFixed(1)}`, 'R0.4', t.noseRadius <= 0.4),
      mk('Edge life', `${life('steel-1018')}% in steel, ${life('al-6061')}% in aluminium, ${life('brass-360')}% in brass`, undefined, life('steel-1018') >= 95, own.life < 1 ? 'The edge was burnt on the wheel: it’s soft.' : undefined),
    ];
  }
  if (d.kind === 'groover') {
    const t = toolOf(d)!;
    return [
      mk('Cuts grooves', `${t.width!.toFixed(2)} mm wide and up`, '2.00 and up', t.width! < 2),
      mk('Goes in', `${t.own!.deep} mm deep`),
      mk('Quiet in steel', t.own!.deep! > SNAP * t.width! ? 'until it chatters, then it snaps' : 'narrow blades chatter less', undefined, t.own!.deep! <= SNAP * t.width!),
    ];
  }
  if (d.kind === 'bar') {
    const t = toolOf(d)!, reach = d.made?.dims.reach ?? d.p.reach;
    const c = barCompliance(t, reach) + slide, old = barCompliance({ ...tool({ toolId: 'hss-boring' } as never) }, reach) + slide;
    const cut = quiet(c, 'steel-1018', 10, t.own!.push), was = quiet(old, 'steel-1018', 10);
    return [
      mk('Smallest bore', `Ø${(t.diameter! + 1.5).toFixed(1)}`, 'Ø9.5', t.diameter! < 7.9),
      mk('Deepest bore', `${reach.toFixed(0)} mm`),
      mk('Springs', `${(20 * 1000 * c).toFixed(1)} µm for 20 N`, `${(20 * 1000 * old).toFixed(1)} µm at that depth`, c < old),
      mk('Quiet cut in steel, at full depth', `up to ${n2(cut)} mm`, `${n2(was)} mm`, cut > was),
    ];
  }
  if (d.kind === 'rest') {
    const r = restOf(d);
    // a Ø8 spindle 150 long between centres, held in the middle
    const c = (150 ** 3) / (48 * 200000 * secondMoment(8)), held = 1 / (1 / c + r.k);
    return [
      mk('Holds work', `Ø${r.lo.toFixed(1)} to Ø${r.hi.toFixed(1)}`),
      mk('A Ø8 × 150 spindle springs', `${(20 * 1000 * held).toFixed(1)} µm for 20 N`, `${(20 * 1000 * c).toFixed(0)} µm`, true),
      mk('Finish where it bears', `Ra ${r.ra.toFixed(1)} µm`, undefined, r.ra <= 1),
      mk('Room it needs behind the tool', `${(r.d + 2).toFixed(0)} mm`),
    ];
  }
  if (d.kind === 'block') {
    const b = blockOf(d), cut = quiet(slide / b.k + 1 / 60000, 'steel-1018', 12, 1, 'turning'), was = quiet(slide + 1 / 60000, 'steel-1018', 12, 1, 'turning');
    return [
      mk('Tool stiffness', `${b.k.toFixed(1)} times`, 'the old post', b.k > 1),
      mk('Quiet cut in steel, stout work', `up to ${cut.toFixed(1)} mm`, `${was.toFixed(1)} mm`, cut > was),
      mk('Thinnest work by the tailstock', b.out >= 18 ? 'any' : `Ø${(2 * (18 - b.out)).toFixed(0)}`, 'any', b.out >= 15),
    ];
  }
  const m = mandrelOf(d);
  return [
    mk('Takes bores', `Ø${m.dia.toFixed(3)}–${m.diaMax.toFixed(3)}`),
    mk('Work on it runs out', d.made ? `${m.tir.toFixed(3)} mm` : 'as true as you turn it', '0.08 in the three-jaw', true),
  ];
}
/** The same in one line, for the ledger and the log. */
export function designWords(g: GameState, d: Shape): string {
  const l = designLines(g, d);
  const pickFor: Record<DesignKind, number[]> = { bit: [0, 1], groover: [0, 1], bar: [0, 1, 3], rest: [0, 1], block: [0, 1], mandrel: [0, 1] };
  return pickFor[d.kind].map((i) => `${l[i].label.toLowerCase()}: ${l[i].value}`).join('; ');
}

/* ---------------- drawing it up ---------------- */

export const designs = (g: GameState) => (g.designs ??= []);
export const designById = (g: GameState, id: string) => designs(g).find((d) => d.id === id);
/** Made and at hand. */
export const inService = (g: GameState, kind?: DesignKind) => (g.designs ?? []).filter((d) => d.status === 'made' && (!kind || d.kind === kind));

/** A design on paper: ten minutes with a pencil. */
export function drawUp(g: GameState, kind: DesignKind, p: Record<string, number>, mat?: string, forJob?: string, name?: string): Design | string {
  const def = KINDS[kind], pp = clampP(kind, p), m = mat && def.mats.includes(mat) ? mat : def.mats[0];
  const stop = designNotes({ kind, p: pp, mat: m }).find((n) => n.stop); if (stop) return stop.text;
  const mark = designs(g).filter((d) => d.kind === kind).reduce((a, d) => Math.max(a, d.mark), 0) + 1;
  const d: Design = { id: `own-${kind}-${mark}`, kind, mark, name: name ?? `${def.name} Mk ${mark}`, p: pp, mat: m, day: g.day, status: 'drawn', uses: 0, ...(forJob ? { for: forJob } : {}) };
  designs(g).push(d);
  spend(g, 10);
  log(g, `Drew up ${d.name}: ${sizeWords(d)}.`);
  return d;
}
/** One of the shop's own drawings, taken down and used as it is. */
export function takePlan(g: GameState, id: string): Design | string {
  const pl = PLANS.find((x) => x.id === id); if (!pl) return 'No such drawing.';
  const n = designs(g).filter((d) => d.name === pl.name || d.name.startsWith(`${pl.name} (`)).length;
  return drawUp(g, pl.kind, pl.p, pl.mat, undefined, n ? `${pl.name} (${n + 1})` : pl.name);
}
/** Its sizes in a line: "Ø11 neck, 40 long, mild steel". */
export function sizeWords(d: Pick<Design, 'kind' | 'p' | 'mat'>): string {
  const { p } = d;
  const what = d.kind === 'bit' ? `R${p.nose} nose, ${p.rake}° rake` : d.kind === 'groover' ? `${p.w} mm wide, ${p.deep} deep`
    : d.kind === 'bar' ? `Ø${p.neck} neck, ${p.reach} long, R${p.nose} nose` : d.kind === 'rest' ? `Ø${p.d} finger, ${p.len} reach`
      : d.kind === 'block' ? `${p.w} wide, tool ${p.out} out` : `for Ø${p.bore}, ${p.body} long`;
  return `${what}, ${MAT_WORDS(d.mat)}`;
}
export function tearUp(g: GameState, id: string): string | null {
  const d = designById(g, id); if (!d) return 'No such drawing.';
  if (d.status !== 'drawn') return 'It’s past being a drawing.';
  g.designs = designs(g).filter((x) => x !== d);
  return null;
}
export function renameDesign(g: GameState, id: string, name: string) {
  const d = designById(g, id), n = name.trim().slice(0, 40); if (!d || !n) return;
  d.name = n;
  const t = g.lathe.sim?.own?.[id]; if (t) t.name = n;
}

/* ---------------- grinding ---------------- */

export type Stroke = 'coarse' | 'fine' | 'stone' | 'dip';
export const STROKES: Record<Exclude<Stroke, 'dip'>, { label: string; takes: number; heat: number; keen: number; min: number }> = {
  coarse: { label: 'Coarse wheel', takes: 0.4, heat: 250, keen: 0.25, min: 2 },
  fine: { label: 'Fine wheel', takes: 0.1, heat: 110, keen: 0.6, min: 2 },
  stone: { label: 'Oilstone', takes: 0.02, heat: 0, keen: 1, min: 3 },
};
/** An edge past this goes blue: high-speed steel, but it's not magic. °C [BAL] */
export const BURN = 560;
/** Ground off after a burn before there's good steel again, mm. */
const BURNT_SKIN = 0.15;

export function startGrind(g: GameState, id: string): string | null {
  const d = designById(g, id); if (!d) return 'No such drawing.';
  if (KINDS[d.kind].how !== 'ground' || d.status !== 'drawn') return 'That isn’t one to grind.';
  if ((g.blanks ?? 0) < 1) return 'No HSS blanks left: buy one (Market).';
  g.blanks = (g.blanks ?? 0) - 1;
  d.status = 'grinding';
  // a blade is roughed out 1.5 mm over; a nose starts as a sharp corner
  d.grind = { left: d.kind === 'groover' ? 1.5 : d.p.nose, temp: 20, burnt: 0, keen: 0.2, strokes: 0 };
  spend(g, 5);
  return null;
}
/** What the callipers (or a radius gauge) say it is now, mm. */
export const grindSize = (d: Design) => { const gr = d.grind; return !gr ? 0 : d.kind === 'groover' ? d.p.w + gr.left : Math.max(0, d.p.nose - gr.left); };

/** One go at the wheel or the stone: what happened, in a line. */
export function grindStroke(g: GameState, id: string, how: Stroke): string | null {
  const d = designById(g, id), gr = d?.grind; if (!d || !gr || d.status !== 'grinding') return null;
  if (how === 'dip') { gr.temp = 20; spend(g, 0.5); return 'Hiss.'; }
  const s = STROKES[how], r = rngFor(g, `grind:${id}`);
  gr.left -= Math.max(0.3, normal(r, 1, 0.12)) * s.takes;
  if (d.kind === 'groover' && d.p.w + gr.left < 0.3) { d.status = 'drawn'; d.grind = undefined; return 'You’ve ground the blade right away. That blank’s done for.'; }
  gr.temp = Math.max(20, gr.temp - 15 * s.min) + s.heat;
  gr.keen = how === 'stone' ? Math.min(1, gr.keen + 0.2) : s.keen;
  gr.burnt = Math.max(0, gr.burnt - s.takes);
  gr.strokes += 1;
  spend(g, s.min);
  if (gr.temp > BURN) { gr.burnt = BURNT_SKIN; return 'The edge has gone blue: it’s burnt soft. Dip it, then grind back past the colour.'; }
  return null;
}
/** Off the wheel and into the drawer, as it is. */
export function finishGrind(g: GameState, id: string): string | null {
  const d = designById(g, id), gr = d?.grind; if (!d || !gr || d.status !== 'grinding') return 'Nothing on the wheel.';
  const size = grindSize(d);
  if (d.kind === 'groover' ? size > 4.5 : size < 0.05) return 'There’s no edge on it yet.';
  const dims = { ...d.p, [d.kind === 'groover' ? 'w' : 'nose']: Math.round(size * 1000) / 1000, keen: gr.keen, soft: gr.burnt > 0 ? 1 : 0 };
  finish(g, d, Math.min(1, Math.abs(gr.left) / 0.05), dims);
  delete d.grind;
  return null;
}

/* ---------------- fitting what you made ---------------- */

/** What a part from the tray would make as this design: whether it will do, and what it measures. */
export function judgeDesign(d: Design, part: Workpiece): { ok: boolean; k: number; dims: Record<string, number>; notes: string[] } {
  const job = designJob(d); if (!job) return { ok: false, k: 1, dims: {}, notes: ['That’s one to grind.'] };
  if (part.materialId !== d.mat) return { ok: false, k: 1, dims: {}, notes: [`The drawing says ${MAT_WORDS(d.mat)}.`] };
  if (d.kind === 'mandrel') {
    const notes: string[] = [], b = bodyStats(part, 10, 10 + d.p.body);
    if (!centreHole(part, 'start') || !centreHole(part, 'end')) notes.push('It needs a centre hole in each end.');
    if (!b) return { ok: false, k: 1, dims: {}, notes: ['No body to measure.'] };
    if (b.max > d.p.bore + 0.08) notes.push(`Ø${b.max.toFixed(3)} is too big for a Ø${d.p.bore} bore.`);
    if (b.min < d.p.bore - 0.08) notes.push(`Ø${b.min.toFixed(3)} is too small: the work would rock on it.`);
    const tir = bodyTir(part, 10, 10 + d.p.body);
    if (tir > 0.05) notes.push(`The body runs out ${tir.toFixed(3)} on its centres: turn it between centres.`);
    return { ok: !notes.length, k: Math.min(1, tir / 0.05), dims: { ...d.p, dia: b.min, diaMax: b.max, tir }, notes };
  }
  const r = byDrawing(job.features, d.mat)(part), dims = { ...d.p };
  if (d.kind === 'bar') {
    // whichever end the neck is, the bar is what it measures
    const z = [zoneStats(part, 1.5, d.p.reach - 1, 'od'), zoneStats(part, part.zEnd - d.p.reach + 1, part.zEnd - 1.5, 'od')].filter((x) => !!x).sort((a, b) => a!.max - b!.max)[0];
    if (z) dims.neck = Math.round(z.max * 1000) / 1000;
  }
  return { ok: r.ok, k: r.q.k ?? 1, dims, notes: r.notes };
}

/** Put what you made into service. */
export function fitDesign(g: GameState, id: string, partId: string): string | null {
  const d = designById(g, id), p = g.parts.find((x) => x.id === partId);
  if (!d || !p) return 'No such part.';
  if (d.status !== 'drawn') return 'That one’s made. Draw up another to better it.';
  const r = judgeDesign(d, p.wp);
  if (!r.ok) return `Won’t do: ${r.notes.join(' ')}`;
  g.parts = g.parts.filter((x) => x !== p);
  spend(g, 20);
  finish(g, d, r.k, r.dims);
  return null;
}

function finish(g: GameState, d: Design, k: number, dims: Record<string, number>) {
  d.made = { day: g.day, k, dims };
  d.status = 'made';
  toHand(g, d);
  g.flags.ownTools = ((g.flags.ownTools as number | undefined) ?? 0) + 1;
  log(g, `Made ${d.name}: ${designWords(g, d)}. (Tooling ledger)`);
  storyCheck(g);
}

/** A shop that's always had it: made, and made well (free play, tests). */
export function haveMade(g: GameState, d: Design, k = 0.3) {
  d.made = { day: g.day, k, dims: { ...drawnDims(d) } };
  d.status = 'made';
  toHand(g, d);
}

/** Into the rack by the lathe, or fitted to the carriage. */
function toHand(g: GameState, d: Design) {
  const sim = g.lathe.sim, t = toolOf(d); if (!sim) return;
  if (t) {
    sim.own = { ...(sim.own ?? {}), [d.id]: t };
    sim.wear[d.id] ??= 0;
    if (!g.tools.includes(d.id)) g.tools.push(d.id);
  }
}
/** Put a made one away (it clears the rack), or get it out again. */
export function putAway(g: GameState, id: string, away: boolean): string | null {
  const d = designById(g, id), sim = g.lathe.sim; if (!d || !d.made || !sim) return 'No such tool.';
  if (away && sim.toolId === id) return 'It’s in the tool post: fit another first.';
  if (away && (sim.rest?.id === id || sim.block?.id === id)) return 'It’s on the carriage: take it off first.';
  d.status = away ? 'away' : 'made';
  if (away) g.tools = g.tools.filter((t) => t !== id); else toHand(g, d);
  return null;
}

/** Bolt a steady or a tool block on, or take it off (id null). */
export function mountDesign(g: GameState, kind: 'rest' | 'block', id: string | null): string | null {
  const sim = g.lathe.sim; if (!sim || g.lathe.seized) return 'Free the lathe first.';
  if (sim.spindleOn) return 'Stop the spindle first.';
  const d = id ? designById(g, id) : null;
  if (id && (!d?.made || d.kind !== kind)) return 'It isn’t made yet.';
  if (kind === 'rest') sim.rest = d ? restOf(d) : null;
  else { sim.block = d ? blockOf(d) : null; sim.dialRefDia = null; }
  if (d) d.uses += 1;
  spend(g, kind === 'rest' ? 4 : 6);
  log(g, d ? `Fitted ${d.name}.` : kind === 'rest' ? 'Took the steady off the carriage.' : 'Put the old tool post back.');
  return null;
}

/** The mandrel for this bore: one of your own that takes it, tightest first. */
export function mandrelFor(g: GameState, bore: number): Design | null {
  return inService(g, 'mandrel').filter((d) => { const m = mandrelOf(d); return bore >= m.dia - 0.002 && bore <= m.diaMax + 0.1; })
    .sort((a, b) => Math.max(0, bore - mandrelOf(a).diaMax) - Math.max(0, bore - mandrelOf(b).diaMax) || mandrelOf(a).tir - mandrelOf(b).tir)[0] ?? null;
}

/* ---------------- a design to suit a job ---------------- */

/** The first guess at a tool for a drawing: what a sensible machinist would sketch before thinking harder. */
export function suggest(kind: DesignKind, features: Feature[] = []): Record<string, number> {
  const start = KINDS[kind].start, len = features.find((f) => f.kind === 'length')?.nominal ?? 40;
  const id = features.find((f) => f.kind === 'id') as { nominal: number } | undefined;
  const groove = features.find((f) => f.kind === 'groove') as { w: number; nominal: number } | undefined;
  const ods = features.filter((f) => f.kind === 'od') as { nominal: number }[], thin = Math.min(...ods.map((f) => f.nominal));
  if (kind === 'bar' && id) return clampP(kind, { ...start, neck: Math.floor((id.nominal - 2) * 2) / 2, reach: Math.ceil(len) + 3 });
  if (kind === 'groover' && groove) return clampP(kind, { w: groove.w, deep: Math.max(1, Math.ceil(2 * ((Math.max(...ods.map((f) => f.nominal)) - groove.nominal) / 2 + 0.7)) / 2) });
  if (kind === 'rest' && isFinite(thin)) return clampP(kind, { ...start, len: REST_AT - thin / 2 + 1 });
  if (kind === 'mandrel' && id) return clampP(kind, { bore: id.nominal, body: Math.ceil((len + 10) / 5) * 5 });
  return clampP(kind, start);
}
