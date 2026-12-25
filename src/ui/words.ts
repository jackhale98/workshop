import type { GameState } from '../game/state';
import type { Job } from '../game/jobs';
import { INSTRUMENTS } from '../content/equipment';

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
