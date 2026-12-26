/**
 * game/accuracy — how close the shop can work, what's holding it back, and how it got here.
 *
 * The lathe is worn out and has to make the parts that put it right, so this is the spine of a career: a handful of
 * everyday jobs of work, what the shop can hold on each (game/reach), the one thing that would help it most, and a
 * step in the record for everything that's been made, set or bought, with what it leaned on. Nothing here is a score:
 * it's millimetres, worked out the same way as whether a job's in reach.
 */
import { initLathe, type LatheCond } from '../sim/lathe';
import { INSTRUMENTS, SOUTHFIELD_9 } from '../content/equipment';
import { designJob } from './design';
import type { Feature, Job } from './jobs';
import { cutProof, type Proof } from './proof';
import { featureHold, holdAfter, jobReach, reachAfter, shopView, UPGRADES, type Hold, type ShopView, type Upgrade } from './reach';
import type { GameState } from './state';
import { newTooling, TOOLING, TOOLING_IDS, type ToolingId } from './tooling';
import { rollVariant } from './variant';

/* ---------------- the everyday work it's judged on ---------------- */

export type HoldId = 'od' | 'id' | 'long' | 'true' | 'len' | 'mill';
export interface HoldDef { id: HoldId; name: string; /** the piece it's judged on */ piece: string; job: Pick<Job, 'features' | 'qty' | 'stock'>; at: number; /** a run-out, not a ± size */ tir?: boolean; /** why it might not be done at all */ cant: string }
const F = (f: Feature[], qty = 1, at = 0) => ({ job: { features: f, qty }, at });
const len = (nominal: number): Feature => ({ kind: 'length', label: 'Length', nominal, plus: 0.1, minus: 0.1 });

export const HOLDS: HoldDef[] = [
  { id: 'od', name: 'Outside sizes', piece: 'a Ø20 pin, 50 long', cant: '', ...F([{ kind: 'od', label: 'Ø', s0: 1, s1: 49, nominal: 20, plus: 0.05, minus: 0.05, span: [0, 50] }, len(50)]) },
  { id: 'id', name: 'Bores', piece: 'a Ø16 hole through a 25 bush', cant: '', ...F([{ kind: 'id', label: 'Bore', s0: 1, s1: 24, nominal: 16, plus: 0.05, minus: 0.05, span: [0, 25] }, { kind: 'od', label: 'Ø', s0: 1, s1: 24, nominal: 24, plus: 0.1, minus: 0.1, span: [0, 25] }, len(25)]) },
  { id: 'long', name: 'Long, thin work', piece: 'a Ø12 shaft, 150 long', cant: 'the tailstock won’t hold a centre', ...F([{ kind: 'od', label: 'Ø', s0: 2, s1: 148, nominal: 12, plus: 0.05, minus: 0.05, span: [0, 150] }, len(150)]) },
  { id: 'true', name: 'One end true to the other', piece: 'a pin turned end for end', cant: '', tir: true, ...F([{ kind: 'tir', label: 'Run-out', s0: 2, s1: 18, r0: 40, r1: 58, max: 0.05 }, { kind: 'od', label: 'Ø', s0: 1, s1: 59, nominal: 16, plus: 0.1, minus: 0.1, span: [0, 60] }, len(60)]) },
  { id: 'len', name: 'Lengths that match', piece: 'four spacers, 12 long', cant: '', ...F([len(12), { kind: 'od', label: 'Ø', s0: 1, s1: 11, nominal: 19, plus: 0.1, minus: 0.1, span: [0, 12] }], 4) },
  { id: 'mill', name: 'Milled faces', piece: 'a flat on a Ø20 shaft', cant: 'nothing to mill on yet', ...F([{ kind: 'flat', label: 'Flat', s0: 2, s1: 18, nominal: 17, plus: 0.1, minus: 0.1 }, { kind: 'od', label: 'Ø', s0: 1, s1: 49, nominal: 20, plus: 0.1, minus: 0.1, span: [0, 50] }, len(50)]) },
];
export const holdDef = (id: HoldId) => HOLDS.find((h) => h.id === id)!;
const holdOf = (v: ShopView, h: HoldDef): Hold => featureHold(v, h.job, h.job.features[h.at]);

/** A hold in the words of the trade: a size to ± half its band, a run-out as read. */
export const holdText = (h: Pick<HoldDef, 'tir'>, mm: number | undefined): string => (mm == null || !isFinite(mm) ? 'can’t yet' : h.tir ? `${fig(mm)} run-out` : `±${fig(mm / 2)}`);
/** two figures that mean something: 0.037, 0.0049 */
export const fig = (mm: number) => (mm < 0.00995 ? mm.toFixed(4) : mm.toFixed(3));

/** What the shop can hold now on each. */
export function holdsNow(g: GameState): Record<HoldId, Hold> {
  const v = shopView(g);
  return Object.fromEntries(HOLDS.map((h) => [h.id, holdOf(v, h)])) as Record<HoldId, Hold>;
}

export interface Help { step: Upgrade; from: number; to: number; /** a job in sight it brings within reach */ job?: Job }
/**
 * What would do most for this kind of work: the open upgrade that cuts it furthest (null: nothing left that does). When
 * two things are as bad as each other no one fix shows, so the pair is tried and the first of it is what to do.
 */
export function bestHelp(g: GameState, id: HoldId): Help | null {
  const h = holdDef(id), v = shopView(g), from = holdOf(v, h).mm, kind = h.job.features[h.at].kind;
  const open = UPGRADES.filter((u) => u.helps.includes(kind) && u.open(g, v) && ready(g, u));
  let best: Help | null = null;
  const better = (to: number, b: Help | null) => to < (isFinite(from) ? from * 0.96 : Infinity) && (!b || to < b.to - 1e-6);
  for (const u of open) { const to = holdAfter(v, h.job, h.job.features[h.at], [u]); if (better(to, best)) best = { step: u, from, to }; }
  if (!best) for (const [i, a] of open.entries()) for (const b of open.slice(i + 1)) {
    const to = holdAfter(v, h.job, h.job.features[h.at], [a, b]);
    if (better(to, best)) best = { step: a, from, to };
  }
  if (!best) return null;
  const step = best.step;
  const rank = { ok: 0, stretch: 1, no: 2 };
  const job = g.jobs.filter((j) => j.status === 'active' || j.status === 'offered').sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active'))
    .find((j) => { const now = jobReach(g, j).status; return now !== 'ok' && rank[reachAfter(g, j, [step])] < rank[now]; });
  return { ...best, ...(job ? { job } : {}) };
}
/** Its turn has come: what it has to follow is done. */
const ready = (g: GameState, u: Upgrade) => u.after === 'tail-stud' ? !!g.lathe.tailLocked : u.after === 'tailstock' ? !!g.lathe.tailAligned : u.after === 'dti' ? g.instruments.includes('dti') : u.id !== 'soft-jaws' || !!g.hasMill || !!g.hasVSlide;

/* ---------------- how it got here ---------------- */

export type StepKind = 'found' | 'made' | 'set' | 'bought';
export interface ShopStep {
  /** which thing, and which one of them (a second nut is another step) */
  id: string; key: string; day: number; kind: StepKind; label: string;
  /** what the shop could hold once it was in, mm (nothing against a kind of work it couldn't do) */
  can: Partial<Record<HoldId, number>>;
  proof?: Proof;
  /** the earlier steps it leaned on: without them it couldn't have been made as well (their keys) */
  on: string[];
  /** a career from before there was a record: everything that had been done by then */
  also?: string[];
}

interface Done { id: string; key: string; kind: StepKind; label: string; features?: Feature[]; stock?: Job['stock']; uses?: string[] }

const BOUGHT: Record<string, string> = { fourjaw: 'Four-jaw chuck', vslide: 'Vertical slide', endmills: 'End mills', collet: 'Collet chuck', edgefinder: 'Edge finder', colletblock: 'Collet blocks', mill: 'Vertical mill' };
const inst = (id: string) => INSTRUMENTS[id]?.name.replace(/ \(.*\)$/, '').replace(/ \+ mag base$/, '') ?? id;
const NUT: Feature[] = [{ kind: 'od', label: 'Body Ø', s0: 1, s1: 24, nominal: 19.05, plus: 0, minus: 0.05, span: [0, 25] }, { kind: 'id', label: 'Bore', s0: 1, s1: 24, nominal: 10.45, plus: 0.2, minus: 0.2, span: [0, 25] }, len(25)];

/** Everything that's been done to this shop, in the order it's usually done. */
function done(g: GameState): Done[] {
  const L = g.lathe, out: Done[] = [], b = L.sim?.x.b ?? 0;
  const own = (id: ToolingId) => !!g.tooling?.[id]?.made;
  if (L.nutInstalled) out.push({ id: 'cross-nut', key: `cross-nut:${b.toFixed(3)}`, kind: 'made', label: 'Cross-slide nut', features: NUT });
  if (L.gibAdjusted && !own('lathe-gib')) out.push({ id: 'gib', key: 'gib', kind: 'set', label: 'Gib, set by feel' });
  if (L.tailLocked) out.push({ id: 'tail-stud', key: 'tail-stud', kind: 'made', label: 'Tailstock clamp stud' });
  if (L.tailAligned) out.push({ id: 'tailstock', key: 'tailstock', kind: 'set', label: 'Tailstock, lined up', uses: ['tail-stud', 'mic-0-1'] });
  if (L.bearingsAdjusted) out.push({ id: 'bearings', key: 'bearings', kind: 'set', label: 'Spindle bearings, taken up', uses: ['dial-ind', 'dti'] });
  for (const id of g.instruments) if (!['rule', 'calipers', 'bore-gauge'].includes(id)) out.push({ id, key: id, kind: 'bought', label: inst(id) });
  const has: Record<string, boolean> = { fourjaw: !!g.hasFourJaw, vslide: !!g.hasVSlide, mill: !!g.hasMill, edgefinder: !!g.kit?.includes('edgefinder') && !own('edge-finder') };
  for (const id of Object.keys(BOUGHT)) if (has[id] ?? !!g.kit?.includes(id)) out.push({ id, key: id, kind: 'bought', label: BOUGHT[id] });
  if (g.mill?.nutsDone && !own('table-nut')) out.push({ id: 'm1', key: 'm1', kind: 'set', label: 'Mill table nuts, taken up' });
  if (g.mill?.gibDone) out.push({ id: 'm2', key: 'm2', kind: 'set', label: 'Mill gibs, set' });
  if (g.mill?.tramDone) out.push({ id: 'm3', key: 'm3', kind: 'set', label: 'Mill head, trammed', uses: ['dti', 'dial-ind'] });
  if (g.mill?.viseDone) out.push({ id: 'm4', key: 'm4', kind: 'set', label: 'Mill vise, squared', uses: ['dti', 'dial-ind'] });
  for (const id of TOOLING_IDS) {
    const t = g.tooling?.[id]; if (!t?.made) continue;
    const d = TOOLING[id], q = t.q, how = (q.k ?? q.tir ?? q.repeat ?? 0).toFixed(3);
    out.push({
      id, key: `${id}:${t.how === 'quick' ? 'quick' : how}`, kind: 'made', label: d.name, features: t.how === 'quick' ? [] : d.drawing, stock: d.stock,
      uses: [...(d.madeOn === 'mill' ? [g.hasMill ? 'mill' : 'vslide', 'm3', 'm4'] : []), ...(id === 'bore-gauge' ? ['dti'] : id === 'test-bar' ? ['tailstock'] : [])],
    });
  }
  for (const d of g.designs ?? []) {
    if (d.status !== 'made' && d.status !== 'away') continue;
    out.push({ id: d.id, key: d.id, kind: 'made', label: d.name, features: designJob(d)?.features });
  }
  const train = L.sim?.cond.metricTrain;
  if (train) out.push({ id: 'gear127', key: `gear:${train}`, kind: 'made', label: train === '127' ? '127-tooth gear' : '47 and 37 gears', uses: ['vslide'] });
  return out;
}

/** The lathe as it was when you took it on. */
const foundCond = (g: GameState): Partial<LatheCond> => (g.variant ? rollVariant(g.seed).cond : {});
/** The shop as you found it: a worn lathe, a rule and the calipers. */
function foundShop(g: GameState) {
  const sim = initLathe(g.seed, foundCond(g));
  const v = shopView({ lathe: { sim, seized: false }, instruments: ['rule', 'calipers'], tooling: newTooling(), designs: [], flags: {} } as unknown as GameState);
  return { sim, v };
}
const cans = (v: ShopView) => {
  const out: ShopStep['can'] = {};
  for (const h of HOLDS) { const mm = holdOf(v, h).mm; if (isFinite(mm)) out[h.id] = Math.round(mm * 1e6) / 1e6; }
  return out;
};

/** Take one thing back out of the shop, as if it had never been done. */
function without(g: GameState, v0: ShopView, was: ShopView, id: string): ShopView {
  const v: ShopView = { ...v0, instruments: new Set(v0.instruments), design: new Set(v0.design), mill: { ...v0.mill } };
  if (INSTRUMENTS[id]) { v.instruments.delete(id); if (id === 'dti') v.instruments.delete('bore-gauge'); return v; }
  switch (id) {
    case 'cross-nut': v.backlash = was.backlash; break;
    case 'gib': case 'lathe-gib': v.gibOk = false; break;
    case 'tail-stud': v.tailLocked = v.tailAligned = v.threads = false; break;
    case 'tailstock': v.tailAligned = false; v.tailOff = was.tailOff; break;
    case 'bearings': v.bearing = was.bearing; break;
    case 'big-dial': v.dial = was.dial; break;
    case 'test-bar': v.testBar = false; v.misalign = was.misalign; break;
    case 'soft-jaws': v.chuckTir = was.chuckTir; break;
    case 'carriage-stop': v.stopRepeat = null; break;
    case 'fourjaw': v.fourJaw = false; break;
    case 'mandrel': v.mandrels = v.mandrels.slice(1); break;
    default: if (g.designs?.some((d) => d.id === id)) return shopView({ ...g, designs: g.designs.filter((d) => d.id !== id) });
  }
  return v;
}

/** The earlier steps that something made to a drawing leaned on, most first: take any one of them away and its hardest sizes would have been worse. */
function leanedOn(g: GameState, d: Done): string[] {
  const was = foundShop(g).v, now = shopView(g), latest = new Map((g.steps ?? []).filter((s) => s.kind !== 'found').map((s) => [s.id, s.key]));
  const on = new Map((d.uses ?? []).filter((id) => latest.has(id)).map((id) => [id, 99]));
  const job = { features: d.features ?? [], qty: 1, stock: d.stock };
  const hard = job.features.filter((f) => f.kind !== 'length');
  // the thing itself is in the shop by now, but it wasn't when it was being made
  const before = without(g, now, was, d.id);
  for (const id of latest.keys()) {
    if (id === d.id || on.has(id)) continue;
    const v = without(g, before, was, id);
    const worse = Math.max(1, ...hard.map((f) => { const a = featureHold(before, job, f).mm, b = featureHold(v, job, f).mm; return isFinite(a) ? Math.min(b / a, 90) : 1; }));
    if (worse > 1.04) on.set(id, worse);
  }
  // lining the tailstock up leaned on its stud already
  if (on.has('tailstock')) on.delete('tail-stud');
  return [...on].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => latest.get(id)!);
}

/**
 * Look round for anything done since the last look and enter it in the record. Returns the new step, if there is one.
 * A career from before there was a record gets two: how it was found, and everything up to now.
 */
export function noticeSteps(g: GameState): ShopStep | null {
  const sim = g.lathe.sim; if (!sim || g.lathe.seized) return null;
  g.steps ??= [];
  if (!g.steps.length) {
    const f = foundShop(g);
    g.steps.push({ id: 'found', key: 'found', day: 1, kind: 'found', label: 'As you found it', can: cans(f.v), proof: cutProof(f.sim), on: [] });
  }
  const have = new Set(g.steps.flatMap((s) => [s.key, ...(s.also ?? [])]));
  const fresh = done(g).filter((d) => !have.has(d.key));
  if (!fresh.length) return null;
  const v = shopView(g), can = cans(v), proof = cutProof(sim);
  if (fresh.length > 2) {
    g.steps.push({ id: 'before', key: `before:${g.day}`, day: g.day, kind: 'set', label: `${fresh.length} things made, set and bought`, can, proof, on: [], also: fresh.map((d) => d.key) });
    return null;
  }
  let last: ShopStep | null = null;
  for (const d of fresh) {
    const again = g.steps.some((s) => s.id === d.id), prev = g.steps[g.steps.length - 1];
    const on = leanedOn(g, d);
    last = { id: d.id, key: d.key, day: g.day, kind: d.kind, label: again ? `${d.label}, a new one` : d.label, can, proof, on };
    // two things done in one go: the first is credited with nothing it can't show
    if (fresh.length === 2 && d === fresh[0]) last = { ...last, can: prev.can, proof: prev.proof };
    g.steps.push(last);
  }
  return last;
}

/** The step before this one: what it's measured against. */
export const stepBefore = (g: GameState, key: string): ShopStep | null => { const i = (g.steps ?? []).findIndex((s) => s.key === key); return i > 0 ? g.steps![i - 1] : null; };

/* ---------------- what the test piece says ---------------- */

export type ProofKey = keyof Proof;
export interface ProofLine { key: ProofKey; name: string; /** what it's the fault of */ of: string; better: 'less' | 'more'; text: (v: number) => string }
export const PROOF: ProofLine[] = [
  { key: 'back', name: 'Wound back to the same number', of: 'lost motion', better: 'less', text: (v) => `${fig(v)} mm out` },
  { key: 'slips', name: 'The cut leans on the slide', of: 'a slack gib', better: 'less', text: (v) => (v < 0.0005 ? 'stays put' : `gives ${fig(v)} mm`) },
  { key: 'sings', name: 'Deepest cut before it sings', of: 'how stiff it all is', better: 'more', text: (v) => `${v.toFixed(2)} mm` },
  { key: 'taper', name: '50 mm turned in the chuck', of: 'the headstock', better: 'less', text: (v) => `${fig(Math.abs(v))} mm of taper` },
  { key: 'long', name: '100 mm on the centre', of: 'the tailstock', better: 'less', text: (v) => `${fig(v)} mm of taper` },
  { key: 'runout', name: 'Taken out and put back', of: 'the chuck', better: 'less', text: (v) => `${fig(v)} mm run-out` },
];
/** How much better one test piece is than another at this, as a ratio (2: twice as good; 1: no different). */
export function proofGain(k: ProofLine, a: Proof | undefined, b: Proof | undefined): number {
  const x = a?.[k.key], y = b?.[k.key];
  if (y == null) return 1;
  if (x == null) return Infinity;
  const p = Math.max(Math.abs(x), 5e-4), q = Math.max(Math.abs(y), 5e-4);
  return k.better === 'less' ? p / q : q / p;
}
/** What changed between two steps: the test piece's lines and the kinds of work, most changed first. */
export function whatChanged(a: ShopStep, b: ShopStep) {
  const proof = PROOF.map((line) => ({ line, from: a.proof?.[line.key] ?? null, to: b.proof?.[line.key] ?? null, gain: proofGain(line, a.proof, b.proof) }))
    .filter((x) => x.gain > 1.04 || x.gain < 0.96).sort((x, y) => y.gain - x.gain);
  const work = HOLDS.map((h) => ({ h, from: a.can[h.id], to: b.can[h.id], gain: (a.can[h.id] ?? Infinity) / (b.can[h.id] ?? Infinity) }))
    .filter((x) => x.to != null && (x.from == null || x.gain > 1.03)).sort((x, y) => (y.from == null ? 1e9 : y.gain) - (x.from == null ? 1e9 : x.gain));
  return { proof, work };
}

/** The dial's own divisions: what the maker of the lathe thought it could do. */
export const DIVISION_MM = (SOUTHFIELD_9.crossSlide.leadIn * 25.4 / SOUTHFIELD_9.crossSlide.grads) * 2;
