/**
 * game/keywayGuide — the guided first keyway, on the vertical slide or the mill. The same coach as the
 * first job and the first thread; its numbers come from the keyed job on hand and the machine in use.
 * Progress: g.flags.kwStep. The touch-off and zeroing it waits for are noted by game/mill (flags mt_*, mz_*).
 */
import type { CoachStep } from './tutorial';
import type { GameState } from './state';
import type { Feature } from './jobs';
import { keywayOf, MILL_DEFS, toolPos, type MillKind } from '../sim/mill';

type Keyway = Extract<Feature, { kind: 'keyway' }>;

/** The keyed job the guide is about (the first on hand), and its numbers. */
function kj(g: GameState) {
  const job = g.jobs.find((j) => j.status === 'active' && j.features.some((f) => f.kind === 'keyway'))
    ?? g.jobs.find((j) => j.status === 'offered' && j.features.some((f) => f.kind === 'keyway'));
  const f = job?.features.find((x) => x.kind === 'keyway') as Keyway | undefined;
  const D = (job?.features.find((x) => x.kind === 'od') as { nominal: number } | undefined)?.nominal ?? 20;
  return { job, w: f?.nominal ?? 5, depth: f?.depth ?? 2.8, s0: f?.s0 ?? 5, s1: f?.s1 ?? 30, D };
}
/** The setup being used: the one with a part in it, else the mill if there is one, else the slide. */
function kind(g: GameState): MillKind | null {
  if (g.mills?.mill?.item) return 'mill';
  if (g.mills?.vslide?.item) return 'vslide';
  if (g.mills?.vslide) return 'vslide';
  if (g.mills?.mill) return 'mill';
  return null;
}
const setup = (g: GameState) => { const k = kind(g); return k ? g.mills![k]! : null; };
const ax = (g: GameState) => MILL_DEFS[kind(g) ?? 'vslide'].axes;
const div = (g: GameState, a: 'x' | 'y' | 'z', mm: number) => Math.round(mm / ax(g)[a].mmPerGrad);
const pos = (g: GameState) => { const s = setup(g); return s?.item ? toolPos(s.st) : null; };
const flag = (g: GameState, k: string) => !!g.flags[k];
const pass = (g: GameState) => (kind(g) === 'mill' ? 1.0 : 0.5);

export const KEYWAY_STEPS: CoachStep[] = [
  {
    id: 'setup', screen: 'mill', target: 'btn:mount-vslide', title: 'Set the machine up',
    text: ({ g }) => g.hasMill
      ? `Use the vertical slide on the lathe (On the lathe → bolt it on) or the mill (The mill tab). The ${kj(g).job ? `${kj(g).s1 - kj(g).s0} mm` : ''} keyway fits either; the mill is stiffer.`
      : 'On the lathe → bolt the vertical slide on. The end mill goes in the chuck and the work in the slide’s little vise.',
    done: ({ g }) => !!(g.mills?.vslide || g.mills?.mill?.item),
  },
  {
    id: 'clamp', screen: 'mill', target: 'sel:clamp-part', title: 'Clamp the shaft, end out',
    text: ({ g }) => `Choose the turned Ø${kj(g).D} shaft and clamp it with its end facing out: the drawing measures the keyway from that end (${kj(g).s0} to ${kj(g).s1}).`,
    done: ({ g }) => !!setup(g)?.item,
  },
  {
    id: 'cutter', screen: 'mill', target: 'sel:cutter', title: `Put in the end mill`,
    text: ({ g }) => `Cutter → End mill ${kj(g).w} mm. A keyway is cut by an end mill its own width, in one slot.${kind(g) === 'vslide' && !g.kit?.includes('collet') ? ' In the three-jaw it runs out a little: the slot comes out that much wide. See what you get.' : ''}`,
    done: ({ g }) => setup(g)?.st.tool?.id === `em-${kj(g).w}`,
  },
  {
    id: 'side', screen: 'mill', target: 'btn:touch-y', title: 'Touch the near side',
    text: ({ g }) => {
      const p = pos(g); const D = kj(g).D;
      const where = !p ? '' : p.u < 0 || p.u > (setup(g)!.st.work?.len ?? 0) ? ` First wind ${ax(g).x.label} until the cutter is over the shaft (the top view).` : p.w > -1 ? ` Wind ${ax(g).z.label} until the cutter is down beside the shaft, below its centre (the end view): ${(p.w + 1).toFixed(1)} mm more.` : '';
      return `The keyway has to be on the centre, so find the side of the shaft: the cutter beside it, below centre height where the Ø${D} is widest.${where} Then Touch on ${ax(g).y.label}, and Zero that dial.`;
    },
    done: ({ g }) => flag(g, 'mz_y'),
  },
  {
    id: 'centre', screen: 'mill', target: 'wheel:y', title: 'Wind across to the centre',
    text: ({ g }) => {
      const { D, w } = kj(g); const d = D / 2 + w / 2;
      const p = pos(g);
      const up = p && p.w < D / 2 + 1 ? ` First wind ${ax(g).z.label} back up clear of the top.` : '';
      return `The cutter’s centre is now half the shaft plus half the cutter from the shaft’s centre: ${D / 2} + ${w / 2} = ${d.toFixed(2)} mm, ${div(g, 'y', d)} divisions.${up} Wind ${ax(g).y.label} to ${div(g, 'y', d)} — overshoot a little and come back the same way you came, so the slack is out.`;
    },
    done: ({ g }) => { const p = pos(g); return !!p && Math.abs(p.v) < 0.06 && p.w > kj(g).D / 2 && flag(g, 'mz_y'); },
  },
  {
    id: 'top', screen: 'mill', target: 'btn:touch-z', title: 'Touch the top',
    text: ({ g }) => `Now find the top of the shaft: Touch on ${ax(g).z.label}, and Zero it. The depth counts down from there. The touch is through a cigarette paper, about 0.02 — add it to the depth at the end.`,
    done: ({ g }) => flag(g, 'mz_z'),
  },
  {
    id: 'end', screen: 'mill', target: 'btn:touch-x', title: 'Touch the end',
    text: ({ g }) => {
      const p = pos(g);
      const hint = p && p.u > -kj(g).w / 2 ? ` Wind ${ax(g).z.label} up a little, ${ax(g).x.label} back off the end of the shaft, then down about 4 mm beside the end.` : '';
      return `Last, where along: the keyway starts ${kj(g).s0} from the end.${hint} Touch on ${ax(g).x.label} against the end, and Zero it.`;
    },
    done: ({ g }) => flag(g, 'mz_x'),
  },
  {
    id: 'start', screen: 'mill', target: 'wheel:x', title: 'Wind to the start of the slot',
    text: ({ g }) => {
      const { w, s0 } = kj(g); const at = w / 2 + s0 + w / 2;
      return `At the touch, the cutter’s centre was half a cutter off the end. To put its edge at ${s0}: ${w / 2} + ${s0} + ${w / 2} = ${at} mm, ${div(g, 'x', at)} divisions on ${ax(g).x.label}. Wind up clear first, then along. Start the spindle.`;
    },
    done: ({ g }) => { const p = pos(g); const { w, s0 } = kj(g); return !!p && !!setup(g)?.st.spindle && Math.abs(p.u - (s0 + w / 2)) < 0.15; },
  },
  {
    id: 'cut', screen: 'mill', target: 'wheel:z', title: 'Cut it in passes',
    text: ({ g }) => {
      const { w, depth, s0, s1 } = kj(g);
      const run = s1 - s0 - w;
      const su = setup(g);
      const now = su?.item && su.st.work ? keywayOf(su.st.rec, su.st.work.size / 2, s0, s1) : null;
      return `Feed ${ax(g).z.label} down ${pass(g)} mm (${div(g, 'z', pass(g))} divisions) and wind ${ax(g).x.label} along ${run} mm (${div(g, 'x', run)} divisions) to the other end of the slot, then down again and back. ${kind(g) === 'vslide' ? 'The slide springs: light passes cut truer, and a heavy one snaps the cutter.' : ''} Finish at ${(depth + 0.02).toFixed(2)} below the top — the depth plus the paper.${now ? ` So far: ${now.depth.toFixed(2)} deep.` : ''}`;
    },
    done: ({ g }) => { const su = setup(g); if (!su?.item || !su.st.work) return false; const r = keywayOf(su.st.rec, su.st.work.size / 2, kj(g).s0, kj(g).s1); return !!r && r.depth >= kj(g).depth - 0.03; },
  },
  {
    id: 'measure', screen: 'mill', target: 'sel:measure', title: 'Measure it in the vise',
    text: ({ g }) => `Wind the cutter up clear and stop the spindle. Measure → Under the slot, with the micrometer if you have one: it should read Ø − depth = ${(kj(g).D - kj(g).depth).toFixed(2)}. Both slot walls to the side of the shaft tell you if it’s on centre.`,
    done: ({ g }) => flag(g, 'kwMeasured'),
  },
  {
    id: 'key', screen: 'mill', target: 'btn:try-key', title: 'Try the customer’s key',
    text: () => 'The customer’s key is the real test: it should push in with a thumb, not drop in or stick.',
    done: ({ g }) => flag(g, 'kwKey'),
  },
  {
    id: 'out', screen: 'mill', target: 'btn:take-out', title: 'Take it out and deliver it',
    text: () => 'Take it out of the vise, then Jobs → deliver. The customer checks the width, the depth, how far off centre, and where it runs.',
    done: ({ g }) => !setup(g)?.item && g.parts.some((p) => !!p.wp.milled),
  },
];

/** Start (or restart) the first-keyway guide. */
export function startKeywayGuide(g: GameState) {
  g.flags.kwStep = 0;
  for (const k of ['mt_x', 'mt_y', 'mt_z', 'mz_x', 'mz_y', 'mz_z', 'kwMeasured', 'kwKey']) delete g.flags[k];
}
