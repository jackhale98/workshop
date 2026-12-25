/**
 * game/story — the first arc as data: the beats that open new work (jobs, notes) when their conditions are
 * met, and the shop's "Next" line, chosen from an ordered list of goals. A new beat or goal is an entry here.
 *
 * Beats are idempotent: each `when` includes "not happened yet" (a job not on the board, a flag not set),
 * so saves from before a beat existed pick it up the next time the story is checked.
 */
import type { Job } from './jobs';
import { itemPrice, type GameState } from './state';
import { jobReach, reachAfter, REACH_WORDS, type Reach, type Upgrade } from './reach';
import { designs } from './design';

interface Ctx { note: (g: GameState, from: string, text: string, binder?: string) => void; keyJob: (key: string, day: number) => Job }

const done = (g: GameState, key: string) => g.jobs.some((j) => j.key === key && j.status === 'delivered');
const has = (g: GameState, key: string) => g.jobs.some((j) => j.key === key);
const job = (g: GameState, key: string) => g.jobs.find((j) => j.key === key);
const active = (g: GameState, key: string) => job(g, key)?.status === 'active';

export interface Beat {
  id: string;
  when: (g: GameState) => boolean;
  /** jobs put on the board, then notes (from, text, binder page) */
  jobs?: string[];
  notes?: [string, string, string?][];
  /** a flag set when it fires (for beats that open no job) */
  flag?: string;
}

export const BEATS: Beat[] = [
  {
    id: 'nut-note', when: (g) => !!(g.flags.lathefreed && g.flags.firstCut && g.flags.measured && !g.flags.nutNote), flag: 'nutNote', jobs: ['spacers'],
    notes: [['Margin note, binder p.31', 'Cross-slide nut on this one is shot. Make a new one: bronze, 3/4 in body, tapped 1/2-10 Acme. You’ll have to make it on the same lathe.', 'backlash']],
  },
  { id: 'pin', when: (g) => g.lathe.owned && !g.lathe.seized && g.day >= 3 && !has(g, 'pin'), jobs: ['pin'] },
  {
    id: 'eccentric', when: (g) => (!!g.lathe.tailLocked || done(g, 'bushing')) && !has(g, 'eccentric'), jobs: ['eccentric'],
    notes: [['H. Lindqvist Restorations', 'I’ve an odd one for you: an eccentric for an oil pump. You’ll want a four-jaw for it — there’s a used one going in the market, and a long-travel dial indicator to set the throw.']],
  },
  {
    id: 'block', when: (g) => !!g.hasFourJaw && !has(g, 'block'), jobs: ['block'],
    notes: [['Millbrook Makerspace', 'Heard you’ve got a four-jaw now. We need a round spigot on the end of a square block — no three-jaw will hold that.']],
  },
  {
    id: 'axle', when: (g) => !!g.lathe.tailLocked && (done(g, 'eccentric') || done(g, 'block')) && !has(g, 'axle'), jobs: ['axle'],
    notes: [
      ['Millbrook Makerspace', 'Another one for the big printer: a long, thin axle. 150 mm of 12 mm shaft that has to be the same size end to end.'],
      ['Margin note, binder p.34', 'Long and thin: hold the end with the tailstock centre, or it springs away and comes out fat in the middle of nowhere. And if you hold it with the centre, the tailstock had better be on the spindle’s axis — this one isn’t.', 'tailstock'],
    ],
  },
  {
    id: 'adjuster', when: (g) => !!g.lathe.tailLocked && !has(g, 'adjuster'), jobs: ['adjuster'],
    notes: [['Spoke & Chain bikes', 'You can cut threads now? I’ve a track bike with a stripped chain adjuster. ½-20 — I’ll leave the nut with you.']],
  },
  {
    id: 'metric', when: (g) => done(g, 'shaft') && !g.flags.metricStory, flag: 'metricStory', jobs: ['mbolt'],
    notes: [
      ['H. Lindqvist Restorations', 'I’ve gone and bought an Italian bike — a Benelli. Every thread on it is metric. Can the old Southfield cut metric? There’s no hurry on the stud.'],
      ['Margin note, binder p.41', 'Metric on this lathe needs a 127 in the train, and there isn’t one. Make it: a dividing plate, a blank, a fly cutter. It’s a week of evenings and the best thing you’ll make on her. (Lathe → Restore.)', 'conversion-gear'],
    ],
  },
  {
    id: 'feedscrew', when: (g) => !!g.lathe.sim?.cond.metricTrain && !has(g, 'feedscrew'), jobs: ['feedscrew'],
    notes: [['Millbrook Makerspace', 'Word is you can cut metric now. We need a feed screw for a milling table — and the lead matters.']],
  },
  {
    id: 'bearings', when: (g) => !!g.lathe.tailAligned && !g.flags.bearingNote, flag: 'bearingNote',
    notes: [['Margin note, binder p.36', 'Lever the chuck up with the indicator on it. If it lifts more than a hundredth, the headstock bearings want taking up — shims and cap nuts, a bit at a time, and feel it after a run. (R5)', 'bearings']],
  },
  {
    id: 'shaft', when: (g) => done(g, 'axle') && !has(g, 'shaft'), jobs: ['shaft'],
    notes: [
      ['H. Lindqvist Restorations', 'Your axle went down well at the makerspace. I’ve a shaft for you: two journals that have to run true to each other. Turn it end for end in a chuck and you’ll be chasing your tail.'],
      ['Margin note, binder p.35', 'Two diameters that must run true, with the work turned end for end? Put it between centres. It goes back on the same two holes every time, so the second end comes out on the same axis as the first.', 'centres'],
    ],
  },
  {
    id: 'arc2', when: (g) => !!(g.hasMill || g.mills?.vslide) && !g.flags.arc2, flag: 'arc2',
    notes: [['Margin note, binder p.51', 'Two machines now, and each can make the other better. The lathe can turn the mill a new table nut and an edge finder; the mill can make the lathe a new cross-slide gib, straight and flat. A part is only as good as the machine that made it — so take turns. (Bench → Drawings.)', 'mill']],
  },
  {
    // the way up: once the first jobs are out of the door, the shop starts making its own tools
    id: 'bench', when: (g) => !g.lathe.seized && !g.flags.benchNote && g.jobs.filter((j) => j.status === 'delivered').length >= 2, flag: 'benchNote',
    notes: [['Margin note, binder p.44', 'The drawer by the grinder: drawings for tools I always meant to make, and two high-speed steel blanks. Each one lets you hold a size you can’t hold now, or do a job you can’t do at all. Start with those, then draw your own. (Bench.)', 'own-tools']],
  },
  {
    id: 'closer', when: (g) => !!g.flags.benchNote && !!g.lathe.nutInstalled && !g.flags.closerNote, flag: 'closerNote',
    notes: [['Margin note, binder p.46', 'With the new nut in, what’s left is what you can see. Make a bigger dial for the cross-slide and you can split a division. Then a proper gauge for bores. (Bench → Drawings.)', 'working-closer']],
  },
  {
    id: 'octagon', when: (g) => !!g.flags.arc2 && (['edge-finder', 'table-nut', 'lathe-gib'] as const).some((k) => g.tooling?.[k]?.made && g.tooling[k].how === 'drawing') && !has(g, 'octagon'), jobs: ['octagon'],
    notes: [['Millbrook Makerspace', 'Heard the mill’s coming on. One of our members wants an octagon on a loco’s regulator handle — eight faces, true. You’d need a dividing head, I suppose. Could you make one?']],
  },
  {
    id: 'bushing', when: (g) => g.capability.bestTol <= 0.05 && g.capability.latheParts > 0 && !has(g, 'bushing'), jobs: ['bushing'],
    notes: [['Spoke & Chain bikes', 'I mentioned your spacers to Lindqvist, the bike restorer. Expect a call.']],
  },
];

/** Fire every beat whose time has come, in order. */
export function runStory(g: GameState, ctx: Ctx) {
  if (g.free) return;
  for (const b of BEATS) {
    if (!b.when(g)) continue;
    if (b.flag) g.flags[b.flag] = true;
    for (const k of b.jobs ?? []) if (!has(g, k)) g.jobs.push(ctx.keyJob(k, g.day));
    for (const [from, text, binder] of b.notes ?? []) ctx.note(g, from, text, binder);
  }
}

/* ---------------- the shop's "Next" line ---------------- */

export interface Goal { id: string; when: (g: GameState) => boolean; text: (g: GameState) => string }

const low = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The nearest job on hand that one thing made at the bench would bring closer: within reach if there is one, else a stretch. */
export function wayUp(g: GameState): { job: Job; now: Reach; then: Reach; step: Upgrade } | null {
  if (g.lathe.seized || !g.flags.benchNote) return null;
  let best: ReturnType<typeof wayUp> = null;
  const open = g.jobs.filter((j) => j.status === 'active' || j.status === 'offered').sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1));
  for (const job of open) {
    const r = jobReach(g, job); if (r.status === 'ok') continue;
    for (const w of r.ways) {
      const step = w.steps[0];
      if (w.steps.length > 1 || (step.where !== 'tooling' && step.where !== 'design')) continue;
      const then = reachAfter(g, job, w.steps);
      if (then === 'ok') return { job, now: r.status, then, step };
      if (then !== r.status) best ??= { job, now: r.status, then, step };
    }
  }
  return best;
}

/** The first goal whose `when` holds is the one shown. Order matters: earlier = more pressing. */
export const GOALS: Goal[] = [
  { id: 'free', when: (g) => !!g.free && !g.jobs.some((j) => j.status === 'active'), text: () => 'Free play: every tool and machine is yours, metal costs nothing and nobody’s waiting. Take any job, or just make chips.' },
  { id: 'demo', when: (g) => !!g.flags.demo, text: () => 'The milling demo: the jobs on the bench are all milling work. Start with the keyed shaft on the vertical slide (Mill → On the lathe), then the flat, the cross-hole, the square end and the bracket on the mill.' },
  { id: 'read-pin', when: (g) => job(g, 'hingepin')?.status === 'offered', text: () => 'Mrs. Okafor needs a new gate hinge pin. Open Jobs and look at her drawing.' },
  { id: 'seized', when: (g) => g.lathe.seized, text: () => 'The Southfield is seized. Lathe → Restore → free it, then you can turn her pin.' },
  { id: 'turn-pin', when: (g) => active(g, 'hingepin'), text: () => 'Turn the pin: Ø14.85–15.00 mm, 50 mm long. Chuck the steel bar, touch off, wind in, take passes, measure, part off.' },
  { id: 'measure', when: (g) => !g.flags.nutNote, text: () => 'Take a cut and measure it, then check the cross-slide for lost motion (Restore).' },
  {
    id: 'spacers', when: (g) => active(g, 'spacers'),
    text: (g) => !g.stock.some((s) => s.materialId === 'al-6061') && !(g.lathe.sim?.wp?.materialId === 'al-6061')
      ? 'Four aluminium spacers: buy a 1 in aluminium bar (Market).'
      : !g.tooling['carriage-stop'].made || !g.tooling['bar-stop'].made
        ? 'Four identical spacers: make a carriage stop and a bar stop first (Bench → Drawings). Then you measure once, not four times.'
        : 'Spacer routine: pull the bar to the bar stop, turn Ø19, drill 13/32, part off with the carriage against the stop. Repeat.',
  },
  {
    id: 'r1', when: (g) => !g.lathe.nutInstalled,
    text: (g) => g.hasTap
      ? 'Make a new cross-slide nut from the bronze slug: Ø3/4 in body, 1 in long, bore 10.3–10.6 mm, tap it, install it (Lathe → Restore → R1).'
      : `The cross-slide nut needs a 1/2-10 Acme tap (Market, ${itemPrice(g, 'tap')} ¤). Then turn the nut from the bronze slug: Lathe → Restore → R1.`,
  },
  { id: 'mic', when: (g) => active(g, 'bushing') && !g.instruments.includes('mic-0-1'), text: () => 'Lindqvist’s bushing is ±0.01 mm — calipers can’t tell you that. A 0–1 in micrometer is in the Market.' },
  { id: 'r3', when: (g) => !g.lathe.tailLocked, text: () => 'Next restoration: a new tailstock clamp stud — your first single-point thread. Lathe → Restore → R3 (there’s a guide).' },
  {
    id: 'eccentric', when: (g) => ['offered', 'active'].includes(job(g, 'eccentric')?.status ?? ''),
    text: (g) => !g.hasFourJaw
      ? `Lindqvist’s oil-pump eccentric needs a four-jaw chuck (Market, ${itemPrice(g, 'fourjaw')} ¤)${g.instruments.includes('dial-ind') ? '' : ` and the 0–10 mm dial indicator (${itemPrice(g, 'dial-ind')} ¤) to set the throw`}.`
      : job(g, 'eccentric')!.status === 'offered'
        ? 'The four-jaw is in. Take on Lindqvist’s eccentric (Jobs): bore it in the three-jaw, then throw it 2 mm in the four-jaw.'
        : 'The eccentric: face, drill and bore Ø10 in the three-jaw, part off 16 long; four-jaw with the flange in the jaws, a swing of 4.00 on the indicator, turn the Ø18 boss.',
  },
  {
    id: 'axle', when: (g) => active(g, 'axle'),
    text: (g) => !g.lathe.tailAligned
      ? 'The axle has to be parallel to 0.03 over 150 mm, so the end needs the tailstock centre — and the tailstock lined up first (Lathe → Restore → R4: test cut, measure both ends, set it over).'
      : 'The axle: centre drill the 5/8 in bar, pull it out about 170, bring the centre up, turn Ø12 end to end, back the centre off and part off at 150.',
  },
  { id: 'feedscrew', when: (g) => active(g, 'feedscrew'), text: () => 'The feed screw: ½ in bar 170 out with the tailstock centre in, turned to Ø11.9, then 110 mm of M12 × 1.75. Half-nut closed the whole time — run back in reverse. The lead has to be within 0.02 in 100: only the true 127 will do it.' },
  {
    id: 'gear', when: (g) => !!g.flags.metricStory && !g.lathe.sim?.cond.metricTrain,
    text: (g) => {
      const p = g.gear;
      if (!p) return 'Lindqvist’s Benelli is all metric. To cut metric you need a conversion gear: Lathe → Restore.';
      if (!p.plate || p.plate.rings.some((r) => r.angles.length < r.n)) return 'The dividing plate first (Lathe → Gear): an aluminium disc, the threading gears on 40 TPI, five holes by hand off the leadscrew dial, then carry on round.';
      if (!p.cutter?.ready) return 'Grind the fly cutter to the template (Lathe → Gear).';
      if (!p.gears.length && !p.cutting) return `Turn a blank on the lathe (Ø${(p.route === '127' ? 163.83 : 62.23).toFixed(2)}, ⅝ bore, ½ in wide) — the mandrel (Bench → Drawings) gets the outside true to the bore — buy the vertical slide, then set up to cut the teeth (Lathe → Gear).`;
      if (p.cutting) return 'Cut the first three teeth by hand: touch on, zero, in the whole depth, a pass on the vertical slide, next hole. Then carry on round.';
      return 'Mesh the new gear by hand and put it on the banjo (Lathe → Gear).';
    },
  },
  { id: 'mbolt', when: (g) => active(g, 'mbolt') && !!g.lathe.sim?.cond.metricTrain, text: () => 'The M10 stud: metric 1.5 on the gear chart (Setup), close the half-nut once and leave it; at the end of each pass stop, wind out, run back in reverse.' },
  { id: 'adjuster', when: (g) => active(g, 'adjuster'), text: () => 'The adjuster stud: ½ in bar, gears on 20 TPI (an even thread: any line on the dial picks it up), the 60° tool, top slide at 29½°. Thread 20 from the end and try the customer’s nut (Measure → nut), then part off at 40.' },
  {
    id: 'octagon', when: (g) => active(g, 'octagon') || (!!job(g, 'octagon') && job(g, 'octagon')!.status === 'offered'),
    text: (g) => !g.kit?.includes('dividinghead')
      ? 'The octagon wants a dividing head: turn its spindle between centres on the lathe and square its body on the mill (Bench → Drawings).'
      : 'Octagon: the shaft in the dividing head on the mill, a face, ⅛ turn, the next — eight of them, 18 across.',
  },
  { id: 'shaft', when: (g) => active(g, 'shaft'), text: () => 'The magneto shaft: cut a 120 mm blank, face and centre drill both ends in the chuck, then put it between centres (Setup → Centres). Journal and body with the dog on one end; turn it round for the other journal.' },
  {
    id: 'making', when: (g) => designs(g).some((d) => d.status === 'grinding' || d.status === 'drawn'),
    text: (g) => {
      const d = designs(g).find((x) => x.status === 'grinding') ?? designs(g).find((x) => x.status === 'drawn')!;
      return d.status === 'grinding' ? `The ${low(d.name)} is on the grinder: finish it at the Bench.` : `The ${low(d.name)} is drawn up. Make it to the drawing, then fit it (Bench → Your tools).`;
    },
  },
  {
    // a job the shop can't do yet, and the one tool that would let it
    id: 'way-up', when: (g) => !!wayUp(g),
    text: (g) => { const w = wayUp(g)!; return `“${w.job.title}” is ${REACH_WORDS[w.now]} as the shop stands. ${w.step.label}, and it’s ${REACH_WORDS[w.then]}. (Bench.)`; },
  },
  { id: 'idle', when: (g) => !g.jobs.some((j) => j.status === 'active'), text: () => 'Nothing on the bench. Take a job from the board, or end the day for new offers.' },
  { id: 'default', when: () => true, text: () => 'Take on work, and make the shop better at it: a repair, a gauge, or a tool of your own (Bench).' },
];

export const objective = (g: GameState) => GOALS.find((x) => x.when(g))!.text(g);
