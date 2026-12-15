/** Manual milling: touch off, wind to the numbers, cut in passes — on the vertical slide and on the mill. */
import { describe, expect, it } from 'vitest';
import { clampWork, flatOf, holeOf, initMill, keywayOf, millTouch, millTurn, millZero, setTool, toolPos, MILL_DEFS, type Axis, type MillCond, type MillState } from '../src/sim/mill';

const MILL: MillCond = { bx: 0.3, by: 0.2, bz: 0.08, stiff: 9000, runout: 0.004, tram: 0.0003, skew: 0.0002 };
const VSLIDE: MillCond = { bx: 0.05, by: 0.15, bz: 0.3, stiff: 1500, runout: 0.04, tram: 0.001, skew: 0.002 };

/** Wind an axis by mm (through the dial: backlash and all). */
const wind = (st: MillState, a: Axis, mm: number) => millTurn(st, a, mm / MILL_DEFS[st.kind].axes[a].mmPerGrad);
/** Wind to a dial reading, approaching from below so the slack is always taken up the same way. */
const to = (st: MillState, a: Axis, mm: number) => {
  const per = MILL_DEFS[st.kind].axes[a].mmPerGrad;
  const now = (st[a].s - st[a].zero);
  const ev = [...millTurn(st, a, (mm - 1 - now) / per), ...millTurn(st, a, 1 / per)];
  return ev;
};

/** A machinist's keyway: touch the side below centre, the top, the end; then passes to depth. */
function cutKeyway(st: MillState, R: number, width: number, depth: number, s0: number, s1: number, passes: number) {
  setTool(st, { id: `em-${width}`, kind: 'endmill', dia: width });
  st.spindle = true;
  // over the middle of the part, then down beside it, below centre height
  wind(st, 'x', 12 + (s0 + s1) / 2 - toolPos(st).u - 12);
  wind(st, 'z', -(toolPos(st).w + 3));
  expect(millTouch(st, 'y').type).toBe('good'); millZero(st, 'y');
  wind(st, 'y', -1); wind(st, 'z', R + 6 - toolPos(st).w);     // back off, up clear
  to(st, 'y', R + width / 2);                                    // on centre
  expect(millTouch(st, 'z').type).toBe('good'); millZero(st, 'z');
  wind(st, 'z', 2);
  wind(st, 'x', -(toolPos(st).u + width / 2 + 3));               // off the end
  wind(st, 'z', -(4));                                           // below the top
  expect(millTouch(st, 'x').type).toBe('good'); millZero(st, 'x');
  wind(st, 'z', 6);
  const evs: string[] = [];
  for (let p = 1; p <= passes; p++) {
    to(st, 'x', width / 2 + s0 + width / 2);
    // depth from the top touch: the dial counts down from zero
    const zPer = MILL_DEFS[st.kind].axes.z.mmPerGrad;
    const target = -(depth * p) / passes;
    const now = st.z.s - st.z.zero;
    evs.push(...millTurn(st, 'z', (target - now) / zPer).map((e) => e.message));
    evs.push(...millTurn(st, 'x', (s1 - width / 2 - (s0 + width / 2)) / MILL_DEFS[st.kind].axes.x.mmPerGrad).map((e) => e.message));
    wind(st, 'z', 3);
  }
  return evs;
}

describe('milling by hand', () => {
  it('a keyway on the mill comes out the cutter’s width, to depth, on centre', () => {
    const st = initMill('mill', MILL, 'kw');
    clampWork(st, { shape: 'round', size: 20, len: 60, materialId: 'steel-1018' });
    cutKeyway(st, 10, 6, 3, 10, 40, 3);
    const k = keywayOf(st.rec, 10, 10, 40)!;
    console.log('mill keyway', k);
    expect(k.width).toBeGreaterThan(6);
    expect(k.width).toBeLessThan(6.03);
    expect(Math.abs(k.depth - 3)).toBeLessThan(0.06);
    expect(Math.abs(k.off)).toBeLessThan(0.06);
    expect(k.from).toBeGreaterThan(9); expect(k.to).toBeLessThan(41);
  });

  it('on the vertical slide, the three-jaw’s run-out opens the slot and the slide springs', () => {
    const st = initMill('vslide', VSLIDE, 'vs');
    clampWork(st, { shape: 'round', size: 20, len: 60, materialId: 'steel-1018' });
    const evs = cutKeyway(st, 10, 6, 3, 10, 40, 1);   // all in one go: too much for the slide
    const k = keywayOf(st.rec, 10, 10, 40)!;
    console.log('vslide keyway', k, evs);
    expect(k.width).toBeGreaterThan(6.06);               // 2 × 0.04 run-out
    expect(evs.join(' ')).toMatch(/chatter|snapped/);
  });

  it('a heavy bite snaps an end mill; feeding a stopped cutter into the work is refused', () => {
    const st = initMill('vslide', VSLIDE, 'snap');
    clampWork(st, { shape: 'round', size: 20, len: 60, materialId: 'steel-1018' });
    setTool(st, { id: 'em-4', kind: 'endmill', dia: 4 });
    wind(st, 'x', 30 - toolPos(st).u); wind(st, 'y', -toolPos(st).v);
    const ev = wind(st, 'z', -(toolPos(st).w - 9));
    expect(ev.some((e) => /start the spindle/.test(e.message))).toBe(true);
    st.spindle = true;
    const ev2 = wind(st, 'z', -(toolPos(st).w - 3));
    expect(ev2.some((e) => /snapped/.test(e.message))).toBe(true);
    expect(st.tool).toBeNull();
  });

  it('a flat in passes, and a cross-hole: centre drilled first it lands where it’s put', () => {
    const st = initMill('mill', MILL, 'flat');
    clampWork(st, { shape: 'round', size: 16, len: 40, materialId: 'steel-1018' });
    setTool(st, { id: 'em-10', kind: 'endmill', dia: 10 });
    st.spindle = true;
    // touch the top at the middle, then sweep the flat 1.5 deep in three lanes across
    wind(st, 'x', 20 - toolPos(st).u); wind(st, 'y', -toolPos(st).v);
    millTouch(st, 'z'); millZero(st, 'z');
    for (const depth of [0.75, 1.5]) {
      for (const lane of [-5, 0, 5]) {
        wind(st, 'z', 3);
        wind(st, 'x', 2 - toolPos(st).u); wind(st, 'y', lane - toolPos(st).v);
        const zPer = MILL_DEFS.mill.axes.z.mmPerGrad; const now = st.z.s - st.z.zero;
        millTurn(st, 'z', (-depth + 0.5 - now) / zPer); millTurn(st, 'z', -0.5 / zPer);
        wind(st, 'x', 18);
      }
    }
    const f = flatOf(st.rec, 8, 3, 17)!;
    console.log('flat', f);
    expect(Math.abs(f.across - 14.5)).toBeLessThan(0.05);

    // a cross-hole at s = 30: centre drill, then the drill right through
    wind(st, 'z', 5);
    const zPer = MILL_DEFS.mill.axes.z.mmPerGrad;
    const drillAt = (marked: boolean, s: number) => {
      wind(st, 'z', 12 - toolPos(st).w);
      wind(st, 'x', s - toolPos(st).u); wind(st, 'y', -toolPos(st).v);
      if (marked) { st.spindle = false; setTool(st, { id: 'centre-2', kind: 'centre', dia: 4.76 }); st.spindle = true; millTurn(st, 'z', -(toolPos(st).w - 7) / zPer); millTurn(st, 'z', 5 / zPer); }
      st.spindle = false; setTool(st, { id: 'drill-4', kind: 'drill', dia: 4 }); st.spindle = true;
      return millTurn(st, 'z', -(toolPos(st).w + 10) / zPer).map((e) => e.message);
    };
    const ev = drillAt(true, 30);
    expect(ev.join(' ')).not.toMatch(/wandered/);
    const h = holeOf(st.rec, 8, 30)!;
    expect(h.through).toBe(true);
    expect(Math.abs(h.at - 30)).toBeLessThan(0.05);
    expect(h.dia).toBeGreaterThan(4); expect(h.dia).toBeLessThan(4.02);
  });
});
