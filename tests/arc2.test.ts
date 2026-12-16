/** Arc 2: the machines make each other better, then a dividing head from both, then an octagon. */
import { describe, expect, it } from 'vitest';
import * as G from '../src/game/state';
import * as M from '../src/game/mill';
import { inspectLathePart, keyJob, type Feature } from '../src/game/jobs';
import { TOOLING, dividingSigma, type ToolingId } from '../src/game/tooling';
import { jobReach } from '../src/game/reach';
import { makeRoundStock } from '../src/sim/workpiece';
import { MILL_DEFS, toolPos, type Axis } from '../src/sim/mill';

/** A turned part made to a drawing (a fraction `off` of each tolerance away from the middle). */
function turned(g: G.GameState, id: string, materialId: string, features: Feature[], off = 0) {
  const len = features.find((f) => f.kind === 'length') as { nominal: number };
  const od = features.find((f) => f.kind === 'od') as { nominal: number; plus: number; minus: number } | undefined;
  const mid = (f: { nominal: number; plus: number; minus: number }) => f.nominal + (f.plus - f.minus) / 2 + off * (f.plus + f.minus) / 2;
  const wp = makeRoundStock({ id, materialId, dia: od ? mid(od) : 20, stickout: len.nominal, gripLength: 0, chuckE: 0, setup: 1 });
  for (const f of features) {
    if (f.kind === 'id') for (let i = 0; i < wp.n; i++) wp.inner.r[i] = mid(f) / 2;
    if (f.kind === 'od' && f.span) for (let i = 0; i < wp.n; i++) { const s = len.nominal - (i + 0.5) * 0.05; if (s >= f.span[0] && s <= f.span[1]) wp.outer.r[i] = mid(f) / 2; }
  }
  for (let i = 0; i < wp.n; i++) { wp.outer.pass[i] = 1; wp.outer.ra[i] = 1.2; }
  g.parts.push({ id, label: id, materialId, wp, madeDay: g.day, tapped: false });
  return id;
}

/** Mill the face that's up down to `depth` below the top over [s0, s1] in lanes, on the mill. */
function face(g: G.GameState, depth: number, s0: number, s1: number, halfW: number) {
  const st = () => g.mills!.mill!.st;
  const wind = (a: Axis, mm: number) => M.millWheel(g, 'mill', a, mm / MILL_DEFS.mill.axes[a].mmPerGrad);
  M.millSpindle(g, 'mill', false); M.millSetTool(g, 'mill', 'em-10'); M.millSpindle(g, 'mill', true);
  wind('z', 40 - toolPos(st()).w);
  wind('x', (s0 + s1) / 2 - toolPos(st()).u); wind('y', -toolPos(st()).v);
  expect(M.millTouchOff(g, 'mill', 'z').type).toBe('good'); M.millZeroDial(g, 'mill', 'z');
  const dial = () => st().z.s - st().z.zero;
  const lanes: number[] = [];
  for (let v = -halfW + 4; v <= halfW - 4 + 1e-9; v += 4) lanes.push(v);
  if (!lanes.length) lanes.push(0);
  else if (lanes[lanes.length - 1] < halfW - 4 - 1e-9) lanes.push(halfW - 4);   // right to the far edge: no ridge left
  for (const d of depth > 1 ? [1, depth + 0.02] : [depth + 0.02]) for (const v of lanes) {
    wind('z', 3); wind('x', s0 - 6 - toolPos(st()).u); wind('y', v - toolPos(st()).v);
    wind('z', -d + 0.5 - dial()); wind('z', -0.5);
    wind('x', s1 - s0 + 12);
  }
  wind('z', 40 - toolPos(st()).w);
  M.millSpindle(g, 'mill', false);
}

function shop() {
  const g = G.newGame('arc2'); G.freeLathe(g); g.cash = 3000;
  for (const id of ['mill', 'endmills', 'dti', 'mic-0-1']) expect(G.buyItem(g, id)).toBeNull();
  // the mill restored (M2–M4), its nuts left for the lathe to make
  M.millGibs(g); g.mill!.cond.tram = 0.0001; g.mill!.cond.skew = 0.0001; g.mill!.tramDone = g.mill!.viseDone = true;
  M.refreshMills(g);
  return g;
}

describe('arc 2: machines making each other better', () => {
  it('buying the mill opens the arc; a part made to a drawing for the other machine changes that machine', () => {
    const g = shop();
    G.endDay(g);
    expect(g.flags.arc2).toBe(true);
    expect(g.notes.some((n) => /each can make the other better/.test(n.text))).toBe(true);

    // lathe → mill: a table nut turned in bronze. The closer to the drawing, the less slack on the mill's table.
    const before = g.mill!.cond.bx;
    turned(g, 'nut-a', 'bronze-932', TOOLING['table-nut'].drawing, 0.6);
    expect(G.fitTooling(g, 'table-nut', 'nut-a')).toBeNull();
    const rough = g.mill!.cond.bx;
    turned(g, 'nut-b', 'bronze-932', TOOLING['table-nut'].drawing, 0);
    expect(G.fitTooling(g, 'table-nut', 'nut-b')).toBeNull();
    console.log(`mill table slack: ${before.toFixed(3)} worn → ${rough.toFixed(3)} rough nut → ${g.mill!.cond.bx.toFixed(3)} good nut`);
    expect(rough).toBeLessThan(before);
    expect(g.mill!.cond.bx).toBeLessThan(rough);
    expect(g.mill!.nutsDone).toBe(true);

    // lathe → mill: an edge finder
    turned(g, 'ef', 'steel-1018', TOOLING['edge-finder'].drawing, 0.2);
    expect(G.fitTooling(g, 'edge-finder', 'ef')).toBeNull();
    M.ensureMill(g); M.refreshMills(g);
    expect(g.mills!.mill!.st.touchSide).toBeLessThan(0.01);

    // mill → lathe: a cross-slide gib from flat bar, four faces to 22 × 5.5
    const gibBefore = g.lathe.sim!.cond.gib;
    const idx = G.STOCK_CATALOG.findIndex((c) => (c as { shape?: string }).shape === 'flat' && c.length === 80 && c.materialId === 'steel-1018');
    expect(G.buyStock(g, idx)).toBeNull();
    const bar = g.stock[g.stock.length - 1];
    expect(M.clampStock(g, 'mill', bar.id)).toBeNull();
    face(g, 0.425, 0, 80, 12.7);            // the face (thickness 6.35 → 5.5 over two faces)
    M.millTurnPart(g, 'mill', 90); face(g, 1.7, 0, 80, 3.2);   // an edge (width 25.4 → 22 over two edges)
    M.millTurnPart(g, 'mill', 90); face(g, 0.425, 0, 80, 12.7);
    M.millTurnPart(g, 'mill', 90); face(g, 1.7, 0, 80, 3.2);
    M.unclampPart(g, 'mill');
    const v = G.judgeTooling(g, 'lathe-gib', bar.id)!;
    console.log('gib:', v.ok ? 'ok' : v.notes.join(' '), v.q);
    expect(v.ok).toBe(true);
    expect(G.fitTooling(g, 'lathe-gib', bar.id)).toBeNull();
    console.log(`lathe gib: ${gibBefore} → ${g.lathe.sim!.cond.gib.toFixed(3)}`);
    expect(g.lathe.sim!.cond.gib).toBeGreaterThan(0.8);

    // that opens the octagon — which wants a dividing head
    G.endDay(g);
    const oct = g.jobs.find((j) => j.key === 'octagon')!;
    expect(oct).toBeTruthy();
    expect(jobReach(g, oct).ways.some((w) => w.steps.some((u) => u.id === 'dividinghead'))).toBe(true);
  }, 120_000);

  it('the dividing head from a spindle turned between centres and a body squared on the mill; then an octagon', () => {
    const g = shop();
    expect(G.fitTooling(g, 'dh-spindle' as ToolingId, turned(g, 'sp', 'steel-1018', TOOLING['dh-spindle'].drawing, 0.2))).toBeNull();
    expect(dividingSigma(g.tooling)).toBeNull();     // half a dividing head
    const idx = G.STOCK_CATALOG.findIndex((c) => (c as { shape?: string }).shape === 'square');
    G.buyStock(g, idx);
    const blk = g.stock[g.stock.length - 1];
    expect(M.clampStock(g, 'mill', blk.id)).toBeNull();
    for (let k = 0; k < 4; k++) { face(g, 1.7, 0, 45, 12.7); if (k < 3) M.millTurnPart(g, 'mill', 90); }
    M.unclampPart(g, 'mill');
    expect(G.fitTooling(g, 'dh-body', blk.id)).toBeNull();
    const sigma = dividingSigma(g.tooling)!;
    console.log('dividing head σ', sigma.toFixed(4), '°');
    expect(sigma).toBeLessThan(0.03);
    expect(g.kit).toContain('dividinghead');

    // the octagon: eight faces in eighths on the dividing head
    const oct = keyJob('octagon', g.day);
    const shaft = turned(g, 'oct', 'steel-1018', [{ kind: 'od', label: 'Ø', s0: 1, s1: 49, nominal: 20, plus: 0, minus: 0.04 }, { kind: 'length', label: 'L', nominal: 50, plus: 0, minus: 0 }]);
    expect(M.clampPart(g, 'mill', shaft, false)).toBeNull();
    expect(M.turnHow(g, 'mill', 45).how).toBe('on the dividing head');
    for (let k = 0; k < 8; k++) { face(g, 10 - 9, 0, 16, 4); if (k < 7) M.millTurnPart(g, 'mill', 45); }
    M.unclampPart(g, 'mill');
    const r = inspectLathePart(g.parts.find((p) => p.id === shaft)!.wp, oct);
    console.log('octagon:', r.checks.map((c) => `${c.label} ${c.actual}${c.ok ? '' : ' ✕'}`).join(' | '));
    expect(r.checks.filter((c) => c.label.startsWith('Octagon')).every((c) => c.ok)).toBe(true);
  }, 120_000);
});
