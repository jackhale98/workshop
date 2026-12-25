import type { GameState } from '../game/state';
import type { Job } from '../game/jobs';
import { INSTRUMENTS } from '../content/equipment';
import { TOOLING, type ToolingId } from '../game/tooling';
import { designById, designJob } from '../game/design';

const KIND: Record<string, string> = { od: 'Outside Ø', id: 'Bore Ø', length: 'Length', runout: 'Runout', pd: 'Thread pitch Ø' };

/** An instrument's name without its range and brand. */
export const shortName = (id: string) => INSTRUMENTS[id].name.split(' (')[0];
/** What a reading was of, and where. */
export const readingOf = (r: GameState['readings'][number]) => `${KIND[r.target.kind] ?? r.target.kind}${'s' in r.target ? ` at ${r.target.s.toFixed(1)}` : ''}`;
export const readingText = (r: GameState['readings'][number]) => (!r.ok ? r.text : r.units === 'in' ? `${r.mm.toFixed(3)} mm` : `${r.text}${/[a-z]$/.test(r.text) ? '' : ' mm'}`);

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
/** When a job's due, as you'd say it. */
export function dueText(g: Pick<GameState, 'day' | 'free'>, j: Job): string {
  if (g.free) return 'no hurry';
  if (j.key && j.status === 'offered') return `${days(j.deadlineDay - j.offeredDay)} from when you take it`;
  if (j.status === 'delivered' || j.status === 'declined') return `due day ${j.deadlineDay}`;
  const left = j.deadlineDay - g.day;
  return left < 0 ? `${days(-left)} late` : left === 0 ? 'due today' : left === 1 ? 'due tomorrow' : `due day ${j.deadlineDay}, ${days(left)} left`;
}
/** Everyone has their own way with a list: "a, b and c". */
export const listed = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** What's being made at the lathe: a customer's job, a tool of your own, or something for the shop. */
export type Paper = Pick<Job, 'title' | 'features' | 'materialId' | 'qty' | 'units'> & { id: string; customer?: Job['customer']; stock?: Job['stock'] };
/** The drawing with this id: a job's, `own-…` for a tool of your own, `shop-…` for the shop's tooling. */
export function paperOf(g: GameState, id: string): Paper | undefined {
  if (!id) return undefined;
  if (id.startsWith('own-')) {
    const d = designById(g, id), j = d && d.status === 'drawn' ? designJob(d) : null;
    return j ? { ...j, id, customer: undefined } : undefined;
  }
  if (id.startsWith('shop-')) {
    const t = TOOLING[id.slice(5) as ToolingId];
    return t && { id, title: t.name, features: t.drawing, materialId: t.materialId, qty: 1, units: 'metric', ...(t.stock ? { stock: t.stock } : {}) };
  }
  return g.jobs.find((j) => j.id === id && j.status === 'active');
}
/** Everything that could be on the lathe now: jobs taken on and tools drawn up. */
export const papers = (g: GameState): Paper[] => [
  ...g.jobs.filter((j) => j.status === 'active' && !j.stock),
  ...(g.designs ?? []).flatMap((d) => { const p = paperOf(g, d.id); return p && !p.stock ? [p] : []; }),
];
/** The one in hand: chosen, or whichever suits the bar in the chuck, or the first there is. */
export function handPaper(g: GameState, chosen: string): Paper | undefined {
  const all = papers(g), mat = g.lathe.sim?.wp?.materialId;
  return paperOf(g, chosen) ?? (mat ? all.find((p) => p.materialId === mat) : undefined) ?? all[0];
}
