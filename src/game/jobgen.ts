/**
 * game/jobgen — the job board after the first arc: jobs put together from features (a pin, a bush, spacers,
 * a stepped shaft, a stud, an eccentric, a spigot on a block), by customers who each want their own kind of work.
 *
 * Tolerances are pitched against what this shop can hold today (game/reach): most jobs in reach, some just
 * past it, a few well past it — but never past what the shop could hold with every upgrade done, so a job
 * out of reach always has a way up. Harder jobs pay more and stay on the board longer.
 */
import { next, pick, uniform, type RngState } from '../core/rng';
import { DRILLS } from '../content/equipment';
import { material } from '../content/materials';
import { studSpec, type StudSpec } from '../sim/fit';
import type { CustomerId, Feature, Job } from './jobs';
import { holdNowAndBest, jobReach, type JobReach } from './reach';
import { customerOf, knownCustomers } from './variant';
import { relEffect } from './money';
import { BASE_PER_KG, type GameState } from './state';

type Tier = 'easy' | 'past' | 'far';
type Arch = 'pin' | 'axle' | 'spacers' | 'bushing' | 'shaft' | 'stud' | 'eccentric' | 'block' | 'keyed' | 'flatted' | 'clevis' | 'squareend' | 'hexend' | 'bracket' | 'squared' | 'octend' | 'headed' | 'flanged' | 'collar' | 'grooved' | 'sleeve' | 'guide' | 'spindle' | 'roller' | 'seat' | 'coupling';

/** Bar the market sells, by material: diameter × length (mirrors the stock catalogue). */
const BARS: Record<string, [number, number][]> = {
  'steel-1018': [[12.7, 150], [15.875, 250], [25.4, 150]],
  'steel-12l14': [[25.4, 150]],
  'al-6061': [[12.7, 150], [25.4, 150]],
  'brass-360': [[25.4, 100]],
  'bronze-932': [[25.4, 60]],
  'ss-304': [[25.4, 100]],
};

/** Who wants what, and how tight they ever ask a key diameter (total band, mm). */
const WANTS: Record<CustomerId, { arch: Arch[]; band: [number, number]; pay: number; /** what they want it made of, for pins, bushes, spacers and studs */ mats?: string[] }> = {
  neighbour: { arch: ['pin', 'spacers', 'stud', 'bushing', 'flatted', 'clevis', 'squareend', 'bracket', 'headed', 'collar', 'grooved'], band: [0.08, 0.4], pay: 0.85 },
  bikeshop: { arch: ['spacers', 'stud', 'bushing', 'pin', 'axle', 'flatted', 'clevis', 'hexend', 'bracket', 'flanged', 'headed', 'collar', 'grooved', 'sleeve', 'guide', 'seat', 'coupling'], band: [0.03, 0.2], pay: 1 },
  restorer: { arch: ['bushing', 'shaft', 'stud', 'eccentric', 'keyed', 'hexend', 'flanged', 'guide', 'grooved', 'sleeve', 'spindle', 'seat', 'coupling', 'roller'], band: [0.016, 0.08], pay: 1.15 },
  makerspace: { arch: ['axle', 'pin', 'block', 'shaft', 'stud', 'keyed', 'flatted', 'bracket', 'squared', 'squareend', 'octend', 'collar', 'headed', 'flanged', 'grooved', 'spindle', 'sleeve', 'guide', 'roller', 'coupling'], band: [0.03, 0.2], pay: 1 },
  boatyard: { arch: ['pin', 'bushing', 'stud', 'spacers', 'clevis', 'keyed', 'bracket', 'headed', 'flanged', 'sleeve', 'grooved', 'coupling'], band: [0.05, 0.3], pay: 1.05, mats: ['ss-304', 'ss-304', 'bronze-932'] },
  clockmaker: { arch: ['bushing', 'pin', 'spacers', 'flatted', 'headed', 'flanged', 'guide', 'seat'], band: [0.012, 0.05], pay: 1.2, mats: ['brass-360'] },
  modelclub: { arch: ['shaft', 'eccentric', 'stud', 'axle', 'block', 'keyed', 'clevis', 'hexend', 'squared', 'octend', 'flanged', 'headed', 'guide', 'spindle', 'grooved', 'seat', 'coupling'], band: [0.02, 0.1], pay: 0.95 },
};

interface Thread { name: string; major: number; tpi?: number; pitch?: number; who: CustomerId[] }
const THREADS: Thread[] = [
  { name: '¼-20 UNC', major: 6.35, tpi: 20, who: ['neighbour', 'makerspace'] },
  { name: '5/16-18 UNC', major: 7.94, tpi: 18, who: ['neighbour', 'restorer', 'boatyard', 'modelclub'] },
  { name: '3/8-16 UNC', major: 9.525, tpi: 16, who: ['neighbour', 'makerspace', 'boatyard'] },
  { name: '3/8-24 UNF', major: 9.525, tpi: 24, who: ['bikeshop', 'restorer', 'modelclub'] },
  { name: '7/16-20 UNF', major: 11.11, tpi: 20, who: ['restorer'] },
  { name: '½-13 UNC', major: 12.7, tpi: 13, who: ['neighbour', 'makerspace', 'boatyard'] },
  { name: '½-20 UNF', major: 12.7, tpi: 20, who: ['bikeshop', 'restorer'] },
  { name: '5/8-11 UNC', major: 15.875, tpi: 11, who: ['makerspace'] },
  { name: 'M6 × 1', major: 6, pitch: 1, who: ['makerspace', 'bikeshop', 'modelclub'] },
  { name: 'M8 × 1.25', major: 8, pitch: 1.25, who: ['makerspace', 'bikeshop', 'restorer', 'boatyard'] },
  { name: 'M10 × 1.25', major: 10, pitch: 1.25, who: ['bikeshop', 'restorer'] },
  { name: 'M10 × 1.5', major: 10, pitch: 1.5, who: ['makerspace', 'restorer', 'boatyard'] },
  { name: 'M12 × 1.75', major: 12, pitch: 1.75, who: ['makerspace'] },
];

/** Circlip grooves by shaft: Ø, width of the groove, Ø at its bottom. mm (after DIN 471) [VERIFY] */
const CIRCLIPS: [number, number, number][] = [[8, 0.9, 7.6], [10, 1.1, 9.6], [12, 1.1, 11.5], [14, 1.1, 13.4], [15, 1.1, 14.3], [16, 1.1, 15.2], [18, 1.3, 17], [20, 1.3, 19]];

/** what a customer calls it */
const PLAIN: Record<string, string> = { 'steel-1018': 'Steel', 'steel-12l14': 'Steel', 'al-6061': 'Aluminium', 'brass-360': 'Brass', 'bronze-932': 'Bronze', 'ss-304': 'Stainless' };
const SHOP_RATE = 20; // ¤ per shop hour [BAL]
const r05 = (v: number) => Math.round(v * 2) / 2;
const fmtD = (v: number) => (Number.isInteger(v) ? `${v}` : v.toFixed(v * 10 === Math.round(v * 10) ? 1 : 2));
/** a tolerance a draughtsman would write */
const nice = (half: number) => (half < 0.05 ? Math.max(0.005, Math.round(half * 200) / 200) : half < 0.2 ? Math.round(half * 100) / 100 : Math.round(half * 20) / 20);

interface Draft {
  arch: Arch; customer: CustomerId; title: string; brief: string; materialId: string; qty: number; units: 'metric' | 'imperial';
  features: Feature[]; refHours: number; extra: number;
  /** the features whose tolerance is pitched against the shop, and how the band sits about the nominal */
  key: { f: Feature; style: 'sym' | 'shaft' | 'hole' }[];
  /** made straight from a block or flat bar */
  stock?: { shape: 'square' | 'flat'; w: number; t: number };
  /** features toleranced the same as another (a shaft's two journals) */
  same?: [Feature, Feature][];
}

/** The customer's own materials, where they have them (stainless and bronze at the boatyard, brass for clocks). */
const matFor = (rng: RngState, c: CustomerId, dflt: string[]) => pick(rng, WANTS[c].mats ?? dflt);

const barFor = (rng: RngState, mat: string, minDia: number, minLen = 0) => {
  const ok = (BARS[mat] ?? []).filter(([d, l]) => d >= minDia && l >= minLen);
  return ok.length ? pick(rng, ok) : null;
};

function draft(rng: RngState, g: GameState, customer: CustomerId, arch: Arch): Draft | null {
  const who = customer;
  switch (arch) {
    case 'pin': {
      const mat = matFor(rng, customer, ['steel-1018', 'steel-1018', 'steel-12l14', 'al-6061', 'brass-360']);
      const bar = barFor(rng, mat, 8); if (!bar) return null;
      const od = r05(uniform(rng, 6, bar[0] - 1.5));
      const L = Math.round(uniform(rng, 15, Math.min(who === 'makerspace' ? 110 : 70, bar[1] - 40)));
      const f: Feature = { kind: 'od', label: 'Pin Ø', s0: 1.5, s1: L - 1.5, nominal: od, plus: 0.1, minus: 0.1 };
      const what = pick(rng, who === 'neighbour'
        ? ['the barn door’s hinge', 'the log splitter’s wedge pivot', 'the old mangle’s handle', 'the trailer’s tailgate hinge']
        : ['the 3D printer’s idler', 'the bandsaw’s guard hinge', 'the CNC router’s drag-chain bracket', 'a jig the woodwork group is building']);
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric', features: [f, { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 }],
        key: [{ f, style: who === 'neighbour' ? 'sym' : 'shaft' }], refHours: 0.6 + L / 120, extra: 0,
        title: `Pin Ø${fmtD(od)} × ${L}`,
        brief: who === 'neighbour'
          ? `The pin in ${what} has worn to nothing. ${PLAIN[mat]} is fine. Ø${fmtD(od)}, ${L} long, and it wants to slide in without flopping about.`
          : `A pin for ${what}: Ø${fmtD(od)} × ${L}. It goes into a reamed hole, so not over size.`,
      };
    }
    case 'axle': {
      const bar = barFor(rng, 'steel-1018', 15, 200) ?? [15.875, 250];
      const od = pick(rng, [8, 10, 12, 12, 14]);
      const L = Math.round(uniform(rng, 70, Math.min(180, bar[1] - 60)) / 5) * 5;
      const f: Feature = { kind: 'od', label: 'Shaft Ø, end to end', s0: 3, s1: L - 3, nominal: od, plus: 0, minus: 0.05 };
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric', features: [f, { kind: 'length', label: 'Length', nominal: L, plus: 0.5, minus: 0.5 }],
        key: [{ f, style: 'shaft' }], refHours: 1.5 + L / 100, extra: 0.1,
        title: `Axle Ø${od} × ${L}`,
        brief: customer === 'bikeshop'
          ? `A plain steel axle for a trailer hitch: Ø${od}, ${L} long. It runs in two bushes, so it has to be the same size all the way along.`
          : `A shaft for ${pick(rng, ['the laser’s Y gantry', 'a camera slider', 'the big printer’s Z axis', 'a filament spool holder'])}: Ø${od} × ${L}, running in linear bearings. Same size end to end, or it rocks.`,
      };
    }
    case 'spacers': {
      const mat = matFor(rng, customer, ['al-6061', 'al-6061', 'steel-1018', 'brass-360']);
      const bar = barFor(rng, mat, 20); if (!bar) return null;
      const drilled = next(rng) < 0.5;
      const od = r05(uniform(rng, drilled ? 13 : 16, bar[0] - 1));
      const qty = pick(rng, [2, 3, 4, 4, 6]);
      const L = Math.round(uniform(rng, 5, 22));
      const drills = DRILLS.filter((d) => !d.centre && d.dia >= 6 && d.dia <= Math.min(9.5, od - 5));
      if (drilled && !drills.length) return null;
      const bore = drilled ? Math.round((pick(rng, drills).dia + 0.05) * 100) / 100 : r05(uniform(rng, 10, Math.max(10, od - 5)));
      const fo: Feature = { kind: 'od', label: 'Outside Ø', s0: 1, s1: Math.max(1.5, L - 1), nominal: od, plus: 0.05, minus: 0.05 };
      const fl: Feature = { kind: 'length', label: 'Length', nominal: L, plus: 0.1, minus: 0.1 };
      const lenKey = next(rng) < 0.5;
      return {
        arch, customer, materialId: mat, qty, units: 'metric',
        features: [fo, { kind: 'id', label: 'Bore Ø', s0: 1, s1: Math.max(1.5, L - 1), nominal: bore, plus: drilled ? 0.15 : 0.1, minus: 0 }, fl],
        key: lenKey ? [{ f: fl, style: 'sym' }] : [{ f: fo, style: 'sym' }], refHours: 0.5 + 0.35 * qty, extra: 0,
        title: `Spacers ×${qty} Ø${fmtD(od)}`,
        brief: customer === 'bikeshop'
          ? `${qty} spacers for ${pick(rng, ['a hub conversion', 'a wheel build', 'a crank swap', 'a dropout adapter'])}: Ø${fmtD(od)}, bore Ø${fmtD(bore)}, ${L} long. ${lenKey ? 'They stack, so the lengths matter more than anything.' : 'They sit in a housing, so the outside matters.'}`
          : `${qty} spacers for ${pick(rng, ['the garden gate', 'a pump mounting', 'the ride-on mower’s deck'])}. Ø${fmtD(od)} with a ${fmtD(bore)} hole, ${L} long.`,
      };
    }
    case 'bushing': {
      const mat = customer === 'restorer' ? 'bronze-932' : matFor(rng, customer, ['bronze-932', 'brass-360']);
      const bar = barFor(rng, mat, 20); if (!bar) return null;
      const od = r05(uniform(rng, 15, bar[0] - 1.5));
      const bore = r05(uniform(rng, 10, Math.max(10, od - 5)));
      const L = Math.round(uniform(rng, 10, Math.min(25, bar[1] - 35)));
      const fo: Feature = { kind: 'od', label: 'Outside Ø (press fit)', s0: 1.5, s1: L - 1.5, nominal: od, plus: 0.02, minus: 0.02, ...(customer === 'restorer' && next(rng) < 0.5 ? { raMax: 1.6 } : {}) };
      const fi: Feature = { kind: 'id', label: 'Bore Ø', s0: 1.5, s1: L - 1.5, nominal: bore, plus: 0.08, minus: 0 };
      return {
        arch, customer, materialId: mat, qty: customer === 'restorer' ? 1 : pick(rng, [1, 2]), units: customer === 'restorer' ? 'imperial' : 'metric',
        features: [fo, fi, { kind: 'length', label: 'Length', nominal: L, plus: 0.1, minus: 0.1 }],
        key: [{ f: fo, style: 'sym' }, { f: fi, style: 'hole' }], refHours: 1.5, extra: 0.1,
        title: `${PLAIN[mat]} bushing Ø${fmtD(od)}`,
        brief: customer === 'restorer'
          ? `A bush for ${pick(rng, ['the ’48 single’s gear lever', 'a brake cam on the Ariel', 'the BSA’s footrest hanger', 'the magneto’s drive end'])}. Pressed in, so the outside has to be right; I’ll check it with my own micrometer.`
          : `A bush for ${pick(rng, ['a pedal-car wheel', 'the shop’s truing stand', 'an old cargo bike’s kickstand pivot'])}: Ø${fmtD(od)} outside, Ø${fmtD(bore)} bore, ${L} long. It presses into a steel housing.`,
      };
    }
    case 'shaft': {
      const bar = barFor(rng, 'steel-1018', 15, 150) ?? [25.4, 150];
      const D = r05(uniform(rng, 12, bar[0] - 1.5));
      const d = Math.max(6, r05(D - uniform(rng, 3, 6)));
      const two = customer === 'restorer';
      const L = Math.round(uniform(rng, 60, Math.min(125, bar[1] - 25)) / 5) * 5;
      const jl = Math.round(uniform(rng, 12, 22));
      const fa: Feature = { kind: 'od', label: 'Journal A Ø', s0: 1.5, s1: jl - 1, nominal: d, plus: 0, minus: 0.03, span: [0, jl] };
      const fb: Feature = { kind: 'od', label: 'Journal B Ø', s0: L - jl + 1, s1: L - 1.5, nominal: d, plus: 0, minus: 0.03, span: [L - jl, L] };
      const body: Feature = { kind: 'od', label: 'Body Ø', s0: jl + 5, s1: (two ? L - jl : L) - 5, nominal: D, plus: 0.1, minus: 0.1, span: [jl, two ? L - jl : L] };
      const tir: Feature = { kind: 'tir', label: 'Journal A on journal B', s0: 2, s1: jl - 2, r0: L - jl + 2, r1: L - 2, max: 0.03 };
      const features: Feature[] = two ? [fa, fb, body, tir] : [fa, body];
      features.push({ kind: 'length', label: 'Length', nominal: L, plus: 0.2, minus: 0.2 });
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric', features,
        key: two ? [{ f: fa, style: 'shaft' }, { f: tir, style: 'sym' }] : [{ f: fa, style: 'shaft' }], same: two ? [[fb, fa]] : [],
        refHours: two ? 3 : 1.8, extra: two ? 0.2 : 0,
        title: two ? `Shaft, two journals Ø${fmtD(d)}` : `Stepped shaft Ø${fmtD(D)}/Ø${fmtD(d)}`,
        brief: two
          ? `${pick(rng, ['A gearbox layshaft for the Norton', 'The oil pump spindle for the ’52 twin', 'A dynamo drive shaft'])}: ${L} long, a Ø${fmtD(D)} body and a Ø${fmtD(d)} journal at each end, ${jl} long. The journals have to run true to each other — I clock one in V-blocks on the other.`
          : `A shaft for ${pick(rng, ['the bandsaw’s idler wheel', 'a printer’s spool arm', 'the pillar drill’s new depth stop'])}: Ø${fmtD(D)} body, a Ø${fmtD(d)} journal ${jl} long on one end that runs in a bearing. ${L} long overall.`,
      };
    }
    case 'stud': {
      const opts = THREADS.filter((t) => t.who.includes(customer));
      const t = pick(rng, opts);
      const sm = matFor(rng, customer, ['steel-1018']);
      const bar = barFor(rng, sm, t.major + 0.01, 100); if (!bar) return null;
      const long = customer === 'makerspace' && !!t.pitch && next(rng) < 0.4;
      const threadLen = long ? Math.round(uniform(rng, 60, 100) / 10) * 10 : Math.round(uniform(rng, 12, 30));
      const L = long ? threadLen + 30 : threadLen + Math.round(uniform(rng, 10, 25));
      const stud: StudSpec = studSpec({ major: t.major, tpi: t.tpi, pitch: t.pitch, threadLen, length: L });
      const f: Feature = { kind: 'thread', label: 'Thread', spec: 'custom', stud, name: t.name, ...(long ? { lead: { over: 100, max: 0.03 } } : {}) };
      return {
        arch, customer, materialId: sm, qty: 1, units: t.tpi ? 'imperial' : 'metric',
        features: [f, { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 }],
        key: long ? [{ f, style: 'sym' }] : [], refHours: long ? 3 : 1.4, extra: t.pitch ? 0.3 : 0.15,
        title: long ? `Lead screw ${t.name}` : `Stud ${t.name} × ${L}`,
        brief: long
          ? `A lead screw for ${pick(rng, ['the new 3D-printer’s bed', 'a little cross-slide we’re building', 'the camera slider'])}: ${t.name}, ${L} long, threaded ${threadLen}. Its dial reads in hundredths, so the lead has to be right. The nut’s here.`
          : `${pick(rng, customer === 'restorer' ? ['A cylinder-head stud', 'A rocker-box stud', 'A footrest stud'] : customer === 'bikeshop' ? ['A seat-post bolt', 'A brake-pivot stud', 'A trailer-hitch stud'] : ['A stud for the wood lathe’s banjo', 'A bolt for the old seed drill', 'A clamp screw'])}: ${t.name}, ${L} long, threaded ${threadLen} from one end. Here’s the nut it goes into — it has to run on by hand.`,
      };
    }
    case 'headed': {
      // a pin with a head left on: the head next to the chuck, so it's one setting and a part-off
      const mat = matFor(rng, customer, ['steel-1018', 'steel-1018', 'steel-12l14', 'al-6061', 'brass-360']);
      const bar = barFor(rng, mat, 12); if (!bar) return null;
      const D = r05(uniform(rng, Math.min(14, bar[0] - 1), bar[0] - 0.7));
      const d = r05(uniform(rng, Math.max(6, D * 0.45), D - 4));
      const hl = Math.round(uniform(rng, 4, 8)), sl = Math.round(uniform(rng, 14, Math.min(48, bar[1] - 50))), L = sl + hl;
      const f: Feature = { kind: 'od', label: 'Shank Ø', s0: 1.5, s1: sl - 0.6, nominal: d, plus: 0, minus: 0.1, span: [0, sl] };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [f, { kind: 'od', label: 'Head Ø', s0: sl + 0.6, s1: L - 1, nominal: D, plus: 0.2, minus: 0.2, span: [sl, L] }, { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 }],
        key: [{ f, style: 'shaft' }], refHours: 0.9 + L / 100, extra: 0.05,
        title: `Headed pin Ø${fmtD(d)}, Ø${fmtD(D)} head`,
        brief: `A pin with a head for ${pick(rng, who === 'neighbour' ? ['the wheelbarrow’s axle bracket', 'the chicken-house ramp', 'the old roller’s drawbar'] : who === 'boatyard' ? ['a fairlead', 'a shackle block', 'the hatch hinge'] : ['a folding stand', 'a tool-rest pivot', 'a cable pulley', 'a latch'])}: a Ø${fmtD(d)} shank ${sl} long under a Ø${fmtD(D)} head ${hl} thick, ${PLAIN[mat].toLowerCase()}. The shank slides through a drilled plate, so no bigger than drawn.`,
      };
    }
    case 'flanged': {
      // a bush with a flange: two diameters and a bore, all in one chucking
      const mat = customer === 'restorer' ? 'bronze-932' : matFor(rng, customer, ['bronze-932', 'brass-360', 'al-6061']);
      const bar = barFor(rng, mat, 20); if (!bar) return null;
      const D = r05(uniform(rng, 21.5, bar[0] - 0.7));
      const d = r05(uniform(rng, 15, D - 4));
      const bore = r05(uniform(rng, 10, Math.max(10, d - 4.5)));
      const fl = Math.round(uniform(rng, 3, 5)), bl = Math.round(uniform(rng, 9, Math.min(20, bar[1] - 38))), L = bl + fl;
      const fo: Feature = { kind: 'od', label: 'Body Ø (press fit)', s0: 1.5, s1: bl - 0.6, nominal: d, plus: 0.02, minus: 0.02, span: [0, bl] };
      const fi: Feature = { kind: 'id', label: 'Bore Ø', s0: 1.5, s1: L - 1.5, nominal: bore, plus: 0.08, minus: 0 };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [fo, { kind: 'od', label: 'Flange Ø', s0: bl + 0.6, s1: L - 0.8, nominal: D, plus: 0.2, minus: 0.2, span: [bl, L] }, fi, { kind: 'length', label: 'Length', nominal: L, plus: 0.1, minus: 0.1 }],
        key: [{ f: fo, style: 'sym' }, { f: fi, style: 'hole' }], refHours: 1.8, extra: 0.15,
        title: `Flanged ${PLAIN[mat].toLowerCase()} bush Ø${fmtD(d)}`,
        brief: `A flanged bush for ${pick(rng, ['a gate-post hinge', 'a pulley shaft', 'a swing arm', 'a steering pivot', 'a loom’s treadle'])}: Ø${fmtD(d)} body ${bl} long, a Ø${fmtD(D)} flange ${fl} thick, bored Ø${fmtD(bore)} right through. The flange takes the end thrust; the body presses in.`,
      };
    }
    case 'collar': {
      const mat = matFor(rng, customer, ['steel-1018', 'steel-12l14', 'al-6061']);
      const bar = barFor(rng, mat, 24); if (!bar) return null;
      const D = r05(uniform(rng, 21, bar[0] - 0.7));
      const bore = r05(uniform(rng, 10, D - 7));
      const L = Math.round(uniform(rng, 8, 15));
      const fi: Feature = { kind: 'id', label: 'Bore Ø', s0: 1, s1: L - 1, nominal: bore, plus: 0.1, minus: 0 };
      return {
        arch, customer, materialId: mat, qty: pick(rng, [1, 1, 2]), units: 'metric',
        features: [{ kind: 'od', label: 'Outside Ø', s0: 1, s1: L - 1, nominal: D, plus: 0.2, minus: 0.2 }, fi, { kind: 'length', label: 'Width', nominal: L, plus: 0.15, minus: 0.15 }],
        key: [{ f: fi, style: 'hole' }], refHours: 1.1, extra: 0.05,
        title: `Shaft collar, Ø${fmtD(bore)} bore`,
        brief: `${pick(rng, ['A collar to keep a shaft from walking', 'A stop collar for a sliding rod', 'A thrust collar for a hand crank'])}: Ø${fmtD(D)} outside, ${L} wide, bored Ø${fmtD(bore)}. It has to slide on without rocking; the outside only has to look tidy. We’ll drill it for the grub screw.`,
      };
    }
    case 'grooved': {
      // a pin with a circlip groove near each end (or one): narrower than the parting blade, so it wants a tool of your own
      const mat = matFor(rng, customer, ['steel-1018', 'steel-1018', 'steel-12l14', 'brass-360']);
      const bar = barFor(rng, mat, 12); if (!bar) return null;
      const oring = next(rng) < 0.3;
      const [D, m, d2] = pick(rng, CIRCLIPS.filter((c) => c[0] <= bar[0] - 0.7 && c[0] >= (oring ? 12 : 8)));
      const w = oring ? 2.4 : m, bottom = oring ? D - 3 : d2, at = oring ? 6 : 3;
      const L = Math.round(uniform(rng, 24, Math.min(60, bar[1] - 45)));
      const two = !oring && next(rng) < 0.4;
      const f: Feature = { kind: 'groove', label: two ? 'Groove A' : 'Groove', s: at, w, wPlus: oring ? 0.2 : 0.14, nominal: bottom, plus: 0, minus: 0.1, pos: 0.2 };
      const f2: Feature = { ...f, label: 'Groove B', s: Math.round((L - at - w) * 100) / 100 };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [{ kind: 'od', label: 'Pin Ø', s0: at + w + 1, s1: (two ? L - at - w : L) - 1.5, nominal: D, plus: 0, minus: 0.05 }, f, ...(two ? [f2] : []), { kind: 'length', label: 'Length', nominal: L, plus: 0.2, minus: 0.2 }],
        key: [{ f, style: 'shaft' }], same: two ? [[f2, f]] : [], refHours: 1.2 + L / 120 + (two ? 0.4 : 0), extra: oring ? 0.1 : 0.3,
        title: oring ? `Plug Ø${D}, O-ring groove` : `Pin Ø${D}, ${two ? 'two circlip grooves' : 'circlip groove'}`,
        brief: oring
          ? `A plug for ${pick(rng, ['a hydraulic cylinder', 'the pressure washer', 'a fork leg', 'a water manifold'])}: Ø${D} × ${L}, with an O-ring groove ${w} wide, Ø${fmtD(bottom)} at the bottom, ${at} from the end. Too deep and it weeps.`
          : `A pin for ${pick(rng, ['a gearbox selector', 'a pump’s rocker', 'the tiller’s idler', 'a chain tensioner', 'a door closer'])}: Ø${D} × ${L}, with ${two ? 'a circlip groove at each end' : 'a circlip groove at one end'}, ${w} wide. The clip’s in the envelope: it has to snap in and not rattle.`,
      };
    }
    case 'sleeve': {
      // bored deep: the bar that came with the lathe springs and sings down there
      const mat = matFor(rng, customer, ['steel-1018', 'steel-12l14', 'al-6061']);
      const bar = barFor(rng, mat, 24, 100); if (!bar) return null;
      const D = r05(uniform(rng, 21.5, bar[0] - 0.7)), bore = r05(uniform(rng, 13, D - 5)), L = Math.round(uniform(rng, 38, 48));
      const fi: Feature = { kind: 'id', label: 'Bore Ø, end to end', s0: 2, s1: L - 2, nominal: bore, plus: 0.05, minus: 0 };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [{ kind: 'od', label: 'Outside Ø', s0: 1.5, s1: L - 1.5, nominal: D, plus: 0, minus: 0.1 }, fi, { kind: 'length', label: 'Length', nominal: L, plus: 0.2, minus: 0.2 }],
        key: [{ f: fi, style: 'hole' }], refHours: 2.4, extra: 0.3,
        title: `Long sleeve, Ø${fmtD(bore)} bore × ${L}`,
        brief: `A sleeve for ${pick(rng, ['a swing-arm pivot', 'the prop shaft', 'a pump barrel', 'a lathe’s spare quill', 'a steering head'])}: Ø${fmtD(D)} outside, ${L} long, bored Ø${fmtD(bore)} right through and the same size all the way. A shaft runs the whole length of it.`,
      };
    }
    case 'guide': {
      // a bore too small for the old bar, and too close for a drill
      const mat = customer === 'clockmaker' ? 'brass-360' : matFor(rng, customer, ['bronze-932', 'bronze-932', 'brass-360']);
      const bar = barFor(rng, mat, 14); if (!bar) return null;
      const D = r05(uniform(rng, 13, Math.min(18, bar[0] - 1))), bore = pick(rng, [7.5, 8, 8.5, 9]), L = Math.round(uniform(rng, 10, 18));
      const fi: Feature = { kind: 'id', label: 'Bore Ø', s0: 1.5, s1: L - 1.5, nominal: bore, plus: 0.03, minus: 0 };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [{ kind: 'od', label: 'Outside Ø (press fit)', s0: 1.5, s1: L - 1.5, nominal: D, plus: 0.03, minus: 0.03 }, fi, { kind: 'length', label: 'Length', nominal: L, plus: 0.1, minus: 0.1 }],
        key: [{ f: fi, style: 'hole' }], refHours: 1.8, extra: 0.35,
        title: `${customer === 'clockmaker' ? 'Barrel arbor bush' : 'Valve guide'}, Ø${fmtD(bore)} bore`,
        brief: customer === 'clockmaker'
          ? `A bush for a spring barrel’s arbor: brass, Ø${fmtD(D)} × ${L}, bored Ø${fmtD(bore)}. No drill leaves a hole that size and round enough; it has to be bored.`
          : `A valve guide for ${pick(rng, ['the ’48 single', 'a Villiers', 'an old side-valve', 'a stationary engine'])}: ${PLAIN[mat].toLowerCase()}, Ø${fmtD(D)} × ${L}, bored Ø${fmtD(bore)}. A drill wanders and leaves it oversize: it wants boring, with a bar thin enough to go in.`,
      };
    }
    case 'spindle': {
      // long and thin: even between centres it springs away in the middle
      const D = pick(rng, [6, 7, 8, 8]), L = Math.round(uniform(rng, 105, 150) / 5) * 5;
      const f: Feature = { kind: 'od', label: 'Spindle Ø, end to end', s0: 4, s1: L - 4, nominal: D, plus: 0, minus: 0.03 };
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric',
        features: [f, { kind: 'length', label: 'Length', nominal: L, plus: 0.5, minus: 0.5 }],
        key: [{ f, style: 'shaft' }], refHours: 2 + L / 100, extra: 0.4,
        title: `Slim spindle Ø${D} × ${L}`,
        brief: `A spindle for ${pick(rng, ['a spinning wheel', 'a micro-drill', 'a valve lifter', 'a little steam plant’s governor'])}: Ø${D} and ${L} long, the same all the way. It bends away from the tool in the middle, so everyone who’s tried has made a barrel.`,
      };
    }
    case 'roller': {
      // parallel from end to end: it shows which way the headstock and tailstock really point
      const D = r05(uniform(rng, 18, 24)), L = Math.round(uniform(rng, 80, 110) / 5) * 5;
      const f: Feature = { kind: 'od', label: 'Roller Ø, end to end', s0: 2, s1: L - 2, nominal: D, plus: 0.02, minus: 0.02 };
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric',
        features: [f, { kind: 'length', label: 'Length', nominal: L, plus: 0.2, minus: 0.2 }],
        key: [{ f, style: 'sym' }], refHours: 1.8 + L / 120, extra: 0.3,
        title: `Parallel roller Ø${fmtD(D)} × ${L}`,
        brief: `A roller for ${pick(rng, ['a printing press', 'the pasta machine at the café', 'a paper folder', 'a belt sander', 'a strip feeder'])}: Ø${fmtD(D)}, ${L} long, parallel from end to end. A hair of taper and the paper walks off sideways.`,
      };
    }
    case 'seat': {
      // a bearing seat: short, and as close as the dial and the micrometer go
      const mat = customer === 'clockmaker' ? 'brass-360' : 'steel-1018';
      const bar = barFor(rng, mat, 15); if (!bar) return null;
      const d = pick(rng, [8, 10, 12, 15, 17].filter((x) => x <= bar[0] - 3)), D = r05(Math.min(bar[0] - 0.7, d + uniform(rng, 3, 5)));
      const sl = Math.round(uniform(rng, 7, 12)), L = sl + Math.round(uniform(rng, 15, 30));
      const f: Feature = { kind: 'od', label: 'Bearing seat Ø', s0: 1, s1: sl - 1, nominal: d, plus: 0.008, minus: 0.008, span: [0, sl] };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [f, { kind: 'od', label: 'Body Ø', s0: sl + 1, s1: L - 1.5, nominal: D, plus: 0.1, minus: 0.1, span: [sl, L] }, { kind: 'length', label: 'Length', nominal: L, plus: 0.2, minus: 0.2 }],
        key: [{ f, style: 'sym' }], refHours: 1.5 + L / 120, extra: 0.35,
        title: `Bearing seat Ø${d}`,
        brief: `A stub for ${pick(rng, customer === 'clockmaker' ? ['a ball-raced pendulum', 'a tower clock’s fly'] : ['a jockey wheel', 'a belt tensioner', 'a flywheel', 'the dynamo end'])}: Ø${fmtD(D)}, ${L} long, with a Ø${d} seat ${sl} long. A ball race presses on: loose and it creeps, tight and it cracks.`,
      };
    }
    case 'coupling': {
      // turned from both ends round a bore: the second end has to go back in true to the first
      const mat = matFor(rng, customer, ['steel-1018', 'steel-12l14', 'al-6061']);
      const bar = barFor(rng, mat, 24); if (!bar) return null;
      const D = r05(uniform(rng, 22, bar[0] - 0.7)), d = r05(uniform(rng, 16, D - 4)), bore = r05(uniform(rng, 10, d - 5));
      const a = Math.round(uniform(rng, 9, 12)), fl = Math.round(uniform(rng, 5, 8)), L = 2 * a + fl;
      const t: Feature = { kind: 'tir', label: 'Spigot A on spigot B', s0: 1.5, s1: a - 1, r0: L - a + 1, r1: L - 1.5, max: 0.03 };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [
          { kind: 'od', label: 'Spigot A Ø', s0: 1.5, s1: a - 0.8, nominal: d, plus: 0, minus: 0.05, span: [0, a] },
          { kind: 'od', label: 'Flange Ø', s0: a + 0.8, s1: L - a - 0.8, nominal: D, plus: 0.2, minus: 0.2, span: [a, L - a] },
          { kind: 'od', label: 'Spigot B Ø', s0: L - a + 0.8, s1: L - 1.5, nominal: d, plus: 0, minus: 0.05, span: [L - a, L] },
          { kind: 'id', label: 'Bore Ø', s0: 1.5, s1: L - 1.5, nominal: bore, plus: 0.1, minus: 0 }, t,
          { kind: 'length', label: 'Length', nominal: L, plus: 0.15, minus: 0.15 }],
        key: [{ f: t, style: 'sym' }], refHours: 2.4, extra: 0.3,
        title: `Coupling, two Ø${fmtD(d)} spigots`,
        brief: `A coupling for ${pick(rng, ['a pump and its motor', 'a wind generator', 'a propeller shaft', 'a dynamo', 'a model’s gearbox'])}: a Ø${fmtD(D)} flange with a Ø${fmtD(d)} spigot ${a} long each side, bored Ø${fmtD(bore)} through. You’ll have to turn it round for the second side, and the two have to run true to each other or it shakes.`,
      };
    }
    case 'eccentric': {
      // the Ø10 bore has to stay inside the boss with some wall, and the boss inside the bar
      const throwMm = Math.round(uniform(rng, 1, 2.5) * 4) / 4;
      const boss = r05(uniform(rng, 2 * (6.5 + throwMm), 25.4 - 2 * throwMm - 2));
      const L = Math.round(uniform(rng, 14, 22));
      const bl = Math.round(uniform(rng, 6, Math.min(9, L - 6)));
      const fe: Feature = { kind: 'ecc', label: 'Throw (boss to bore)', s: bl / 2, nominal: throwMm, plus: 0.05, minus: 0.05 };
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric',
        features: [fe,
          { kind: 'od', label: 'Boss Ø', s0: 1.5, s1: bl - 1.5, nominal: boss, plus: 0.05, minus: 0.05 },
          { kind: 'id', label: 'Bore Ø', s0: 1.5, s1: L - 1.5, nominal: 10, plus: 0.08, minus: 0 },
          { kind: 'length', label: 'Length', nominal: L, plus: 0.1, minus: 0.1 }],
        key: [{ f: fe, style: 'sym' }], refHours: 3, extra: 0.25,
        title: `Eccentric, ${throwMm} mm throw`,
        brief: `An eccentric for ${pick(rng, ['the points cam on a magneto', 'a sidecar’s brake linkage', 'an old stationary engine’s oil pump'])}: ${L} long, a Ø10 bore on the shaft’s axis and a Ø${fmtD(boss)} boss ${bl} long, thrown ${throwMm} mm off the bore. The rest stays at bar size.`,
      };
    }
    case 'keyed': {
      // a shaft with a keyway cut by an end mill its own width (closed at both ends)
      const mat = customer === 'boatyard' ? 'ss-304' : 'steel-1018';
      const bar = barFor(rng, mat, 16) ?? [25.4, 150];
      const D = r05(uniform(rng, 12, Math.min(24, bar[0] - 1.5)));
      const w = [3, 4, 5, 6, 8].reduce((a, b) => (Math.abs(b - D / 4) < Math.abs(a - D / 4) ? b : a));
      const long = next(rng) < 0.3;
      const L = Math.round(uniform(rng, long ? 100 : 40, long ? Math.min(150, bar[1] - 30) : 85) / 5) * 5;
      const s0 = Math.round(uniform(rng, 3, 8)), s1 = Math.min(L - 5, s0 + Math.round(uniform(rng, 15, 35)));
      const depth = Math.round(w * 0.55 * 10) / 10;
      const fk: Feature = { kind: 'keyway', label: 'Keyway', s0, s1, nominal: w, plus: 0.05, minus: 0, depth, dPlus: 0.1, dMinus: 0, sym: 0.05 };
      return {
        arch, customer, materialId: mat, qty: 1, units: 'metric',
        features: [{ kind: 'od', label: 'Shaft Ø', s0: 1.5, s1: L - 1.5, nominal: D, plus: 0, minus: 0.05 }, fk, { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 }],
        key: [{ f: fk, style: 'hole' }], refHours: 2 + L / 100, extra: 0.25,
        title: `Keyed shaft Ø${fmtD(D)}, ${w} mm key`,
        brief: `A shaft for ${pick(rng, ['a pulley', 'the bench grinder’s new arbor', 'a gearbox output', 'a hand winch'])}: Ø${fmtD(D)}, ${L} long, with a ${w} mm keyway ${depth} deep from ${s0} to ${s1} from the end. The key’s with the drawing — it should push in, not drop in.`,
      };
    }
    case 'flatted': {
      // a D-flat at the end for a set screw to bite on
      const mat = matFor(rng, customer, ['steel-1018', 'steel-12l14', 'al-6061']);
      const bar = barFor(rng, mat, 10); if (!bar) return null;
      const D = r05(uniform(rng, 8, Math.min(20, bar[0] - 1.5)));
      const L = Math.round(uniform(rng, 20, Math.min(70, bar[1] - 40)));
      const s1 = Math.min(L - 3, Math.round(uniform(rng, 8, 22)));
      const across = Math.round((D - Math.max(0.6, D * 0.12)) * 10) / 10;
      const ff: Feature = { kind: 'flat', label: 'Flat', s0: 0, s1, nominal: across, plus: 0.05, minus: 0.05 };
      return {
        arch, customer, materialId: mat, qty: customer === 'bikeshop' ? pick(rng, [1, 2]) : 1, units: 'metric',
        features: [{ kind: 'od', label: 'Pin Ø', s0: s1 + 1, s1: L - 1.5, nominal: D, plus: 0, minus: 0.05 }, ff, { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 }],
        key: [{ f: ff, style: 'sym' }], refHours: 1.3 + L / 120, extra: 0.15,
        title: `D-flat pin Ø${fmtD(D)}`,
        brief: `A pin for ${pick(rng, ['a knob with a grub screw', 'the bandsaw’s tension wheel', 'a pulley on a set screw', 'the gate latch’s handle'])}: Ø${fmtD(D)}, ${L} long, with a flat ${s1} long at one end, ${fmtD(across)} across, for the screw to bite on.`,
      };
    }
    case 'clevis': {
      // a pin with a cross-hole for a split pin
      const mat = matFor(rng, customer, ['steel-1018', 'steel-12l14']);
      const bar = barFor(rng, mat, 12); if (!bar) return null;
      const D = r05(uniform(rng, 8, Math.min(16, bar[0] - 1.5)));
      const L = Math.round(uniform(rng, 25, Math.min(80, bar[1] - 40)));
      const hd = D < 10 ? 3 : D < 13 ? 4 : 5;
      const s = Math.round(uniform(rng, 4, 7) * 2) / 2;
      const fx: Feature = { kind: 'xhole', label: 'Split-pin hole', s, dia: hd, pos: 0.15 };
      return {
        arch, customer, materialId: mat, qty: pick(rng, [1, 2]), units: 'metric',
        features: [{ kind: 'od', label: 'Pin Ø', s0: 1.5, s1: L - 1.5, nominal: D, plus: 0, minus: 0.08 }, fx, { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 }],
        key: [{ f: fx, style: 'sym' }], refHours: 1.2 + L / 120, extra: 0.1,
        title: `Clevis pin Ø${fmtD(D)} × ${L}`,
        brief: `A clevis pin for ${pick(rng, ['the trailer’s drawbar', 'a tractor top link', 'the boat-trailer winch post', 'a gate hinge'])}: Ø${fmtD(D)}, ${L} long, with a Ø${hd} hole across ${s} from one end for the split pin. If the hole’s too far in, the split pin won’t go past the clevis.`,
      };
    }
    case 'squareend': case 'hexend': case 'octend': {
      // a square (a crank handle, a tap wrench, a valve key), a hex (a spanner on a stud) or an octagon (a handle boss) on the end of a shaft
      const n = arch === 'squareend' ? 4 : arch === 'hexend' ? 6 : 8;
      const bar = barFor(rng, 'steel-1018', 16) ?? [25.4, 150];
      const D = r05(uniform(rng, 12, Math.min(22, bar[0] - 1.5)));
      const across = Math.round(D * (n === 4 ? uniform(rng, 0.62, 0.68) : n === 6 ? uniform(rng, 0.78, 0.83) : uniform(rng, 0.86, 0.9)) * 2) / 2;
      const L = Math.round(uniform(rng, 35, 85) / 5) * 5;
      const sl = Math.round(uniform(rng, 8, n === 4 ? 18 : 14));
      const ff: Feature = { kind: 'flats', label: n === 4 ? 'Square' : n === 6 ? 'Hex' : 'Octagon', s0: 0, s1: sl, n: n as 4 | 6 | 8, nominal: across, plus: 0.08, minus: 0.08, ang: n === 8 ? 0.5 : 1 };
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric',
        features: [{ kind: 'od', label: 'Shaft Ø', s0: sl + 1.5, s1: L - 1.5, nominal: D, plus: 0, minus: 0.08 }, ff, { kind: 'length', label: 'Length', nominal: L, plus: 0.3, minus: 0.3 }],
        key: [{ f: ff, style: 'sym' }], refHours: 1.8 + (n === 6 ? 0.6 : 0.3), extra: n === 6 ? 0.3 : 0.15,
        title: n === 4 ? `Square-ended shaft, ${fmtD(across)} square` : n === 6 ? `Hex-ended stud, ${fmtD(across)} A/F` : `Octagon boss, ${fmtD(across)} A/F`,
        brief: n === 8 ? `A ${pick(rng, ['regulator handle', 'whistle valve spindle', 'handwheel hub', 'tap handle'])} with an octagon on the end: Ø${fmtD(D)} × ${L}, eight faces ${fmtD(across)} across, ${sl} long, true to each other.`
          : n === 4
          ? `A ${pick(rng, ['crank for the old mangle', 'tap wrench to fit a square shank', 'valve key for the water main', 'handle shaft for a vice'])}: a Ø${fmtD(D)} shaft ${L} long with a ${fmtD(across)} mm square on the end, ${sl} long. The square goes into a socket, so all four faces matter.`
          : `A ${pick(rng, ['spindle for a model loco’s union', 'stud with a hex to take a spanner', 'drive end for a hand pump', 'tensioner bolt'])}: Ø${fmtD(D)} × ${L}, with a ${fmtD(across)} A/F hex on the end, ${sl} long. A spanner has to sit on every pair of faces.`,
      };
    }
    case 'bracket': {
      // flat bar, sawn to length, with holes where the drawing puts them
      const mat = matFor(rng, customer, ['steel-1018', 'al-6061']);
      const L = mat === 'al-6061' || next(rng) < 0.6 ? 80 : 120;
      const dia = pick(rng, [5, 6, 6.35]);
      const n = pick(rng, [2, 2, 3]);
      const pts: [number, number][] = n === 2 ? [[Math.round(uniform(rng, 10, 16)), 0], [L - Math.round(uniform(rng, 10, 16)), 0]]
        : [[Math.round(uniform(rng, 10, 14)), 0], [L / 2, 0], [L - Math.round(uniform(rng, 10, 14)), 0]];
      const fh: Feature = { kind: 'holes', label: 'Hole', pts, dia, pos: 0.2 };
      return {
        arch, customer, materialId: mat === 'al-6061' ? 'al-6061' : 'steel-1018', qty: 1, units: 'metric', stock: { shape: 'flat', w: 25.4, t: 6.35 },
        features: [fh, { kind: 'length', label: 'Length (sawn)', nominal: L, plus: 0.5, minus: 0.5 }],
        key: [{ f: fh, style: 'sym' }], refHours: 0.8 + n * 0.25, extra: 0.05,
        title: `Bracket, ${n} holes, ${L} long`,
        brief: `A bracket from 1 × ¼ in flat bar, ${L} long, for ${pick(rng, ['a shelf', 'the bike stand', 'a pump on the boat', 'the 3D printer’s spool arm', 'a gate latch'])}: ${n} × Ø${dia} holes on the centreline at ${pts.map((p) => p[0]).join(', ')} from one end. They bolt to existing holes, so where they are matters.`,
      };
    }
    case 'squared': {
      // a sawn block milled square on four faces
      const a = Math.round(uniform(rng, 20, 23.5) * 2) / 2;
      const b = next(rng) < 0.5 ? a : Math.round(uniform(rng, 18, a) * 2) / 2;
      const ff: Feature = { kind: 'flats', label: 'Block', s0: 2, s1: 43, n: 4, nominal: a, ...(b !== a ? { nominal2: b } : {}), plus: 0.05, minus: 0.05, ang: 0.5 };
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric', stock: { shape: 'square', w: 25.4, t: 25.4 },
        features: [ff, { kind: 'length', label: 'Length (sawn)', nominal: 45, plus: 0.5, minus: 0.5 }],
        key: [{ f: ff, style: 'sym' }], refHours: 1.6, extra: 0.15,
        title: `Squared block ${fmtD(a)}${b !== a ? ` × ${fmtD(b)}` : ''}`,
        brief: `A ${pick(rng, ['set-up block', 'parallel for the vise', 'mounting block for a cylinder', 'spacer block for a jig'])}: a sawn 1 in square block, 45 long, milled on all four faces to ${fmtD(a)}${b !== a ? ` × ${fmtD(b)}` : ' square'}, the faces square to each other.`,
      };
    }
    case 'block': {
      const sp = r05(uniform(rng, 10, 18));
      const sl = Math.round(uniform(rng, 8, 14));
      const fe: Feature = { kind: 'ecc', label: 'Spigot on the square’s centre', s: sl / 2, ref: 'body', sRef: 30, nominal: 0, plus: 0.1, minus: 0 };
      const fo: Feature = { kind: 'od', label: 'Spigot Ø', s0: 1.5, s1: sl - 1.5, nominal: sp, plus: 0, minus: 0.05 };
      return {
        arch, customer, materialId: 'steel-1018', qty: 1, units: 'metric',
        features: [fo, fe, { kind: 'length', label: 'Length', nominal: 40, plus: 0.2, minus: 0.2 }],
        key: [{ f: fe, style: 'sym' }, { f: fo, style: 'shaft' }], refHours: 2, extra: 0.2,
        title: `Spigot block Ø${fmtD(sp)}`,
        brief: `A mounting block for ${pick(rng, ['the laser’s exhaust fan', 'a bench grinder stand', 'the printer frame’s corner'])}: a sawn 1 in square steel block, 40 long, with a Ø${fmtD(sp)} spigot ${sl} long on one end. The spigot has to be on the middle of the square. Sawn blocks are in the market.`,
      };
    }
  }
}

/** Set a key feature's tolerance to a total band, the way that feature is usually toleranced. */
function setBand(f: Feature, band: number, style: 'sym' | 'shaft' | 'hole') {
  if (f.kind === 'tir') { f.max = nice(band); return; }
  if (f.kind === 'thread') { if (f.lead) f.lead.max = nice(band); return; }
  if (f.kind === 'xhole' || f.kind === 'holes') { f.pos = nice(band / 2); return; }
  if (f.kind === 'groove') { f.plus = 0; f.minus = Math.max(0.05, nice(band)); return; }
  if (f.kind === 'keyway') { f.plus = nice(band); f.minus = 0; f.sym = nice(Math.max(0.02, band)); return; }
  if (f.kind !== 'od' && f.kind !== 'id' && f.kind !== 'length' && f.kind !== 'ecc' && f.kind !== 'flats' && f.kind !== 'flat') return;
  if (f.kind === 'ecc' && f.ref === 'body') { f.plus = nice(band); f.minus = 0; return; }
  if (style === 'sym') { const h = nice(band / 2); f.plus = h; f.minus = h; }
  else if (style === 'shaft') { f.plus = 0; f.minus = nice(band); }
  else { f.plus = nice(band); f.minus = 0; }
}

function pitch(rng: RngState, g: GameState, d: Draft, tier: Tier) {
  const fussy = customerOf(g, d.customer).fussy;
  const [lo, hi] = WANTS[d.customer].band.map((b) => b * fussy);
  for (const { f, style } of d.key) {
    const { now, best } = holdNowAndBest(g, d, f);
    if (!isFinite(best)) continue;
    const base = isFinite(now) ? now : best * uniform(rng, 1.3, 2.2);
    const want = tier === 'easy' ? base * uniform(rng, 1.15, 2.2) : tier === 'past' ? base * uniform(rng, 0.7, 0.95) : base * uniform(rng, 0.4, 0.7);
    // the customer's own sense of tight (lengths and run-out have their own scale)
    const scale = d.arch === 'seat' || d.arch === 'roller' ? 0.6 : f.kind === 'length' ? 2 : f.kind === 'tir' ? 0.5 : f.kind === 'ecc' ? 1.2 : f.kind === 'thread' ? 0.3 : f.kind === 'xhole' || f.kind === 'holes' ? 2 : f.kind === 'flats' ? 1.4 : f.kind === 'keyway' ? 0.8 : 1;
    setBand(f, Math.max(best * 1.1, Math.min(hi * scale, Math.max(lo * scale, want))), style);
  }
  for (const [a, b] of d.same ?? []) if ('plus' in a && 'plus' in b) { a.plus = b.plus; a.minus = b.minus; }
}

function payFor(g: GameState, d: Draft, r: JobReach) {
  const m = material(d.materialId);
  const matCost = BASE_PER_KG * m.priceIndexPerKg * 0.1 * d.qty;
  // how hard the tightest key is, against a 0.1 band
  let diff = 1;
  for (const { f } of d.key) {
    const band = f.kind === 'tir' ? f.max * 2 : f.kind === 'thread' ? (f.lead?.max ?? 0.1) * 3 : f.kind === 'xhole' || f.kind === 'holes' ? f.pos : f.kind === 'length' ? (f.plus + f.minus) / 2 : 'plus' in f ? f.plus + f.minus : 0.1;
    diff = Math.max(diff, Math.min(2.6, (0.1 / Math.max(band, 0.005)) ** 0.4));
  }
  const reachBonus = r.status === 'ok' ? 1 : r.status === 'stretch' ? 1.15 : 1.3;
  const raw = (d.refHours * SHOP_RATE + matCost * 1.3) * diff * (1 + d.extra) * reachBonus * WANTS[d.customer].pay * customerOf(g, d.customer).pay * relEffect(g, d.customer).pay;
  return Math.max(15, Math.round(raw / 5) * 5);
}

/** Customers who'll call this shop yet: the restorer once the story's introduced him, the guest once they've been in touch. */
const customersFor = (g: GameState): CustomerId[] =>
  knownCustomers(g).filter((c) => c !== 'restorer' || g.jobs.some((j) => j.customer === 'restorer'));

/** A pick weighted by w. */
function weighted<T>(rng: RngState, items: T[], w: (t: T) => number): T {
  const total = items.reduce((a, t) => a + w(t), 0);
  let x = next(rng) * total;
  for (const t of items) { x -= w(t); if (x <= 0) return t; }
  return items[items.length - 1];
}

/**
 * One job for the board. `want` forces a tier (the board keeps one in reach); otherwise 60 % in reach,
 * 28 % just past, 12 % well past. Tries a few shapes and falls back to a plain pin.
 */
export function generateJob(g: GameState, rng: RngState, day: number, want?: Tier): Job {
  const roll = next(rng);
  const tier: Tier = want ?? (roll < 0.6 ? 'easy' : roll < 0.88 ? 'past' : 'far');
  // what's come in lately is less likely to come in again, so a week's work isn't all pins
  const lately = g.jobs.filter((j) => j.gen).slice(-7).map((j) => j.gen!.arch);
  const fresh = (a: Arch) => 0.3 ** lately.filter((x) => x === a).length;
  for (let attempt = 0; attempt < 40; attempt++) {
    const customer = weighted(rng, customersFor(g), (c) => customerOf(g, c).calls * relEffect(g, c).calls);
    const likes = customerOf(g, customer).likes;
    const arch = weighted(rng, WANTS[customer].arch, (a) => (likes[a] ?? 1) * fresh(a));
    const d = draft(rng, g, customer, arch);
    if (!d) continue;
    const said = guestBrief(rng, d);
    if (said) d.brief = said;
    pitch(rng, g, d, tier);
    const r = jobReach(g, d);
    if (r.ever === 'no') continue;
    // out of reach is fine, but only with a way up the board can name (three upgrades or fewer)
    if (r.status === 'no' && !r.ways.length) continue;
    const fits = tier === 'easy' ? r.status === 'ok'
      : tier === 'past' ? r.status === 'stretch' || (r.status === 'no' && !!r.ways[0] && r.ways[0].status !== 'no' && r.ways[0].steps.length === 1)
        : r.status === 'no';
    if (!fits && attempt < 36) continue;
    return finish(rng, g, d, r, day, tier);
  }
  const d = draft(rng, g, 'neighbour', 'pin')!;
  pitch(rng, g, d, 'easy');
  return finish(rng, g, d, jobReach(g, d), day, 'easy');
}

function finish(rng: RngState, g: GameState, d: Draft, r: JobReach, day: number, tier: Tier): Job {
  const id = `gen-${Math.floor(next(rng) * 2 ** 32).toString(36)}`;
  const hard = r.status === 'no' ? 2 : r.status === 'stretch' ? 1 : 0;
  const { days } = relEffect(g, d.customer);
  return {
    id, customer: d.customer, title: d.title, brief: d.brief, kind: 'lathe', qty: d.qty, materialId: d.materialId, units: d.units,
    features: d.features, pay: payFor(g, d, r), ...(d.stock ? { stock: d.stock } : {}), refHours: Math.round(d.refHours * 10) / 10,
    offeredDay: day, deadlineDay: day + 3 + d.qty + [0, 3, 9][hard] + days, expiresDay: day + [3, 6, 10][hard],
    status: 'offered', gen: { arch: d.arch, tier },
  };
}

/* ---------------- the guests' own words ---------------- */

const dims = (d: Draft) => {
  const od = d.features.find((f) => f.kind === 'od') as { nominal: number } | undefined;
  const id = d.features.find((f) => f.kind === 'id') as { nominal: number } | undefined;
  const L = d.features.find((f) => f.kind === 'length')!.nominal;
  return { od: od ? fmtD(od.nominal) : '', id: id ? fmtD(id.nominal) : '', L };
};

/** A guest customer's brief for the job, in their voice (null: keep the drafted one). */
function guestBrief(rng: RngState, d: Draft): string | null {
  const { od, id, L } = dims(d);
  const thr = d.features.find((f) => f.kind === 'thread') as { name?: string } | undefined;
  switch (d.customer) {
    case 'boatyard':
      if (d.arch === 'pin') return `A clevis pin for ${pick(rng, ['a rudder fitting', 'the forestay', 'a davit hinge'])}: Ø${od}, ${L} long, in ${PLAIN[d.materialId].toLowerCase()} — anything else rusts in a month. Needed for a boat going back in the water.`;
      if (d.arch === 'bushing') return `A bush for ${pick(rng, ['a rudder stock', 'the tiller pivot', 'a sheave'])}: Ø${od} outside, Ø${id} bore, ${L} long. It presses into the casting.`;
      if (d.arch === 'stud') return `A ${thr?.name} stud for ${pick(rng, ['a cleat', 'the stern gland', 'an engine mount'])}, ${L} long, in ${PLAIN[d.materialId].toLowerCase()}. The nut’s in the bag with the drawing.`;
      if (d.arch === 'spacers') return `${d.qty} spacers for ${pick(rng, ['the guardrail stanchions', 'a winch base', 'the pulpit'])}: Ø${od}, Ø${id} hole, ${L} long.`;
      return null;
    case 'clockmaker':
      if (d.arch === 'bushing') return `A brass bush for ${pick(rng, ['a longcase movement', 'a carriage clock’s great wheel', 'a fusee arbor'])}: Ø${od} into the plate, Ø${id} for the pivot, ${L} thick. A hundredth too big and it falls out; too small and the plate cracks.`;
      if (d.arch === 'pin') return `A brass ${pick(rng, ['pillar', 'arbor blank', 'hand collet'])} for ${pick(rng, ['a bracket clock', 'a regulator', 'a French movement'])}: Ø${od}, ${L} long. It has to look as nice as it fits.`;
      if (d.arch === 'spacers') return `${d.qty} brass collets for a movement we’re restoring: Ø${od}, Ø${id} through, ${L} long, all the same.`;
      return null;
    case 'modelclub':
      if (d.arch === 'shaft') return `A ${pick(rng, ['crank axle', 'valve-gear shaft', 'tender axle'])} for a 5-inch-gauge ${pick(rng, ['GWR pannier', 'Simplex', 'LBSC Tich'])}. ${L} long; the journals run in bronze axleboxes and have to be true to each other.`;
      if (d.arch === 'eccentric') return `An eccentric for the valve gear on a ${pick(rng, ['Rob Roy', 'Juliet', 'Butch'])}. ${L} long, Ø${id ? id : '10'} for the axle, and the throw is what sets the valve travel — get that right and she’ll run.`;
      if (d.arch === 'stud') return `${pick(rng, ['Cylinder', 'Smokebox', 'Steam-chest'])} studs, ${thr?.name}, ${L} long. Here’s a nut. Just one for now; if it fits, we’ll want a dozen.`;
      if (d.arch === 'axle') return `A tender axle for a 3½-inch-gauge loco: Ø${od} and ${L} long, parallel or the wheels wobble.`;
      if (d.arch === 'block') return `A cylinder mounting block: square steel with a spigot. The spigot has to sit on the middle of the square or the cylinder points the wrong way.`;
      return null;
    default: return null;
  }
}
