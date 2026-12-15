/** The bike shop's ½-20 adjuster stud: an even thread (any line on the dial), tried in the customer's nut at inspection. */
import { expect, it } from 'vitest';
import { apply, initLathe, threadDial, toolX, toolZ, type LatheState } from '../src/sim/lathe';
import { step, type ManualInput } from '../src/sim/manual';
import { AXLE_STUD, tryNut } from '../src/sim/fit';
import { inspectLathePart, keyJob } from '../src/game/jobs';

const DT = 1 / 120;
const idle = (): ManualInput => ({ dCarriage: 0, dCross: 0, dTop: 0, dQuill: 0, powerFeed: 'off' });

it('½-20 cut picking up on whatever line comes round fits the customer’s nut and passes', () => {
  let st: LatheState = initLathe('adj');
  const A = (c: Parameters<typeof apply>[1]) => { st = apply(st, c).state; };
  A({ kind: 'chuck', stickout: 50, stock: { id: 's', materialId: 'steel-1018', dia: 12.7, length: 150 } });
  A({ kind: 'spindle', rpm: 450, on: true });
  A({ kind: 'jogZ', delta: -6 }); A({ kind: 'touchOff', axis: 'x' }); A({ kind: 'jogZ', delta: 9 }); A({ kind: 'zero', axis: 'z' });
  A({ kind: 'dial', axis: 'x', grads: 1 }); A({ kind: 'feedZ', to: -30 }); A({ kind: 'jogZ', delta: 33 });
  A({ kind: 'gears', tpi: 20 }); A({ kind: 'tool', toolId: 'hss-thread60' }); A({ kind: 'compound', deg: 60.5 }); A({ kind: 'spindle', rpm: 95, on: true });
  const want = st.wp!.outer.r[Math.floor((st.wp!.zEnd - 10) / 0.05)];
  for (let i = 0; i < 4000 && toolX(st) > want + 0.005; i++) step(st, { ...idle(), dCross: 0.1 }, DT);
  const lines: number[] = [];
  for (const d of [6, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1]) {
    for (let i = 0; i < 10; i++) step(st, { ...idle(), dTop: d / 10 }, DT);
    // an even thread: close on the next line of any kind that comes round (every 4 teeth)
    for (let i = 0; i < 200000; i++) { const D = ((threadDial(st) % 4) + 4) % 4; const ahead = (4 - D) % 4; if (ahead > 0.1 && ahead < 0.6) break; step(st, idle(), DT); }
    lines.push(Math.round(((threadDial(st) % 32) + 32) % 32));
    st.thread.halfNut = 'closing';
    for (let i = 0; i < 20000 && (st.thread.halfNut as string) !== 'closed'; i++) step(st, idle(), DT);
    const zStop = st.wp!.zEnd - 24;
    for (let i = 0; i < 200000 && toolZ(st) > zStop; i++) step(st, idle(), DT);
    st.thread.halfNut = 'open';
    for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: -2.5 }, DT);
    const back = st.wp!.zEnd + 3 - toolZ(st);
    for (let i = 0; i < 60; i++) step(st, { ...idle(), dCarriage: back / 60 }, DT);
    for (let i = 0; i < 40; i++) step(st, { ...idle(), dCross: 2.5 }, DT);
    const f = tryNut(st.wp!, AXLE_STUD);
    if (f.verdict === 'good' || f.verdict === 'snug') break;
  }
  expect(new Set(lines.map((l) => l % 8)).size).toBeGreaterThan(1);   // it picked up on different lines…
  expect(st.wp!.thread!.crossed).toBe(false);                          // …and it's still one thread
  const job = keyJob('adjuster', 1);
  const rep = inspectLathePart(st.wp!, job);
  console.log(rep.checks.map((c) => `${c.label}: ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
  expect(rep.checks.filter((c) => c.label.startsWith('Thread')).every((c) => c.ok)).toBe(true);
});
