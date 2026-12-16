/** Turning the part in the vise (squares, hexes) and work straight from stock (a squared block, a drilled bracket). */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import * as M from '../src/game/mill';
import { millDemo } from '../src/game/demo';
import { inspectLathePart, type Feature, type Job } from '../src/game/jobs';
import { MILL_DEFS, toolPos, type Axis } from '../src/sim/mill';

const job = (features: Feature[], stock?: Job['stock']): Job => ({
  id: 'j', customer: 'makerspace', title: 't', brief: '', kind: 'lathe', qty: 1, materialId: 'steel-1018', units: 'metric', features,
  pay: 50, refHours: 1, offeredDay: 1, deadlineDay: 9, status: 'active', ...(stock ? { stock } : {}),
});

function shop() {
  const g = millDemo();
  for (const k of ['nuts', 'gib', 'tram', 'vise'] as const) void k;
  // a trued-up mill, so what's tested is the turning and the stock, not the wear
  g.mill!.cond = { ...g.mill!.cond, bx: 0.03, by: 0.03, stiff: 9000, tram: 0.0001, skew: 0.0001 };
  M.ensureMill(g);
  return g;
}

/** Mill the face that's up down to `depth` below the top over [s0, s1], in lanes with a 10 mm end mill. */
function face(g: G.GameState, depth: number, s0: number, s1: number, halfW: number) {
  const st = () => g.mills!.mill!.st;
  const per = (a: Axis) => MILL_DEFS.mill.axes[a].mmPerGrad;
  const wind = (a: Axis, mm: number) => M.millWheel(g, 'mill', a, mm / per(a));
  M.millSpindle(g, 'mill', false);
  M.millSetTool(g, 'mill', 'em-10');
  M.millSpindle(g, 'mill', true);
  wind('z', 30 - toolPos(st()).w);
  wind('x', (s0 + s1) / 2 - toolPos(st()).u); wind('y', -toolPos(st()).v);
  expect(M.millTouchOff(g, 'mill', 'z').type).toBe('good'); M.millZeroDial(g, 'mill', 'z');
  const dial = () => st().z.s - st().z.zero;
  const lanes: number[] = [];
  for (let v = -halfW + 4; v <= halfW - 4 + 1e-9; v += 4) lanes.push(v);
  if (!lanes.length) lanes.push(0);
  for (const d of [Math.min(1, depth), depth + 0.02]) {
    for (const v of lanes) {
      wind('z', 3);
      wind('x', s0 - 6 - toolPos(st()).u); wind('y', v - toolPos(st()).v);
      wind('z', -d + 0.5 - dial()); wind('z', -0.5);
      wind('x', s1 - s0 + 12);
    }
  }
  wind('z', 30 - toolPos(st()).w);
  M.millSpindle(g, 'mill', false);
}

describe('turning the part in the vise', () => {
  it('a square end on a shaft: four faces in quarter turns, squared with a try-square', () => {
    const g = shop();
    expect(M.clampPart(g, 'mill', 'demo-shaft-60', false)).toBeNull();
    for (let k = 0; k < 4; k++) {
      face(g, 3, 0, 15, 10);
      if (k < 3) expect(M.millTurnPart(g, 'mill', 90).type).toBe('good');
    }
    M.unclampPart(g, 'mill');
    const r = inspectLathePart(g.parts.find((p) => p.id === 'demo-shaft-60')!.wp,
      job([{ kind: 'flats', label: 'Square', s0: 0, s1: 15, n: 4, nominal: 14, plus: 0.06, minus: 0.06, ang: 1 }]));
    console.log('square:', r.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(r.checks.filter((c) => c.label.startsWith('Square')).every((c) => c.ok)).toBe(true);
  });

  it('a hex by eye comes out with its faces off; in the collet block it’s true', () => {
    const hex = (useBlock: boolean, id: string) => {
      const g = shop();
      if (useBlock) { g.cash = 500; expect(G.buyItem(g, 'colletblock')).toBeNull(); }
      expect(M.clampPart(g, 'mill', id, false)).toBeNull();
      for (let k = 0; k < 6; k++) { face(g, 1.5, 0, 12, 6); if (k < 5) M.millTurnPart(g, 'mill', 60); }
      M.unclampPart(g, 'mill');
      return inspectLathePart(g.parts.find((p) => p.id === id)!.wp, job([{ kind: 'flats', label: 'Hex', s0: 0, s1: 12, n: 6, nominal: 17, plus: 0.08, minus: 0.08, ang: 1 }]));
    };
    const eye = hex(false, 'demo-shaft-60'), block = hex(true, 'demo-shaft-60b');
    console.log('hex by eye:', eye.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    console.log('hex in the block:', block.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(block.checks.filter((c) => c.label.startsWith('Hex')).every((c) => c.ok)).toBe(true);
    expect(eye.checks.find((c) => c.label === 'Hex faces true')!.ok).toBe(false);
  });
});

describe('work straight from stock', () => {
  it('a sawn block squared on four faces to 22 × 22', () => {
    const g = shop();
    g.cash = 500;
    const idx = G.STOCK_CATALOG.findIndex((c) => (c as { shape?: string }).shape === 'square');
    expect(G.buyStock(g, idx)).toBeNull();
    const stk = g.stock[g.stock.length - 1];
    expect(M.clampStock(g, 'mill', stk.id)).toBeNull();
    for (let k = 0; k < 4; k++) { face(g, 1.7, 0, 45, 12.7); if (k < 3) expect(M.millTurnPart(g, 'mill', 90).type).toBe('good'); }
    M.unclampPart(g, 'mill');
    const r = inspectLathePart(g.parts.find((p) => p.id === stk.id)!.wp,
      job([{ kind: 'flats', label: 'Block', s0: 2, s1: 43, n: 4, nominal: 22, plus: 0.06, minus: 0.06, ang: 0.5 }], { shape: 'square', w: 25.4, t: 25.4 }));
    console.log('block:', r.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(r.checks.filter((c) => c.label.startsWith('Block')).every((c) => c.ok)).toBe(true);
  });

  it('a bracket from flat bar: two holes drilled where the drawing puts them', () => {
    const g = shop();
    g.cash = 500;
    const idx = G.STOCK_CATALOG.findIndex((c) => (c as { shape?: string }).shape === 'flat' && c.length === 80);
    G.buyStock(g, idx);
    const stk = g.stock[g.stock.length - 1];
    expect(M.clampStock(g, 'mill', stk.id)).toBeNull();
    const st = () => g.mills!.mill!.st;
    const per = MILL_DEFS.mill.axes.x.mmPerGrad;
    const wind = (a: Axis, mm: number) => M.millWheel(g, 'mill', a, mm / per);
    const dial = (a: Axis) => st()[a].s - st()[a].zero;
    const toFromBelow = (a: Axis, mm: number) => { wind(a, mm - 0.5 - dial(a)); wind(a, 0.5); };
    // edges with the edge finder's accuracy: the side, then the end
    M.millSetTool(g, 'mill', 'em-6');
    wind('x', 40 - toolPos(st()).u); wind('z', -(toolPos(st()).w + 1));
    expect(M.millTouchOff(g, 'mill', 'y').type).toBe('good'); M.millZeroDial(g, 'mill', 'y');
    wind('y', -1); wind('z', 10 - toolPos(st()).w);
    wind('x', -(toolPos(st()).u + 6)); wind('z', -(toolPos(st()).w + 1));
    wind('y', 3 + 1 - dial('y'));
    expect(M.millTouchOff(g, 'mill', 'x').type).toBe('good'); M.millZeroDial(g, 'mill', 'x');
    wind('z', 10 - toolPos(st()).w);
    const holes: [number, number][] = [[15, 0], [65, 0]];
    for (const [u, v] of holes) {
      toFromBelow('x', 3 + u); toFromBelow('y', 3 + 12.7 + v);
      for (const [tool, depth] of [['centre-2', 1.5], ['drill-5', 10]] as const) {
        M.millSpindle(g, 'mill', false); M.millSetTool(g, 'mill', tool); M.millSpindle(g, 'mill', true);
        wind('z', -(toolPos(st()).w - 3.2 + depth)); wind('z', 10 - toolPos(st()).w);
      }
    }
    M.millSpindle(g, 'mill', false);
    M.unclampPart(g, 'mill');
    const r = inspectLathePart(g.parts.find((p) => p.id === stk.id)!.wp,
      job([{ kind: 'holes', label: 'Hole', pts: holes, dia: 5, pos: 0.15 }], { shape: 'flat', w: 25.4, t: 6.35 }));
    console.log('bracket:', r.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(r.checks.filter((c) => c.label.startsWith('Hole')).every((c) => c.ok)).toBe(true);
  });
});
