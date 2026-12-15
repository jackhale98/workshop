/**
 * SPIKE (D-3): can a turned part become a manifold solid, be chucked off-centre, be turned in that setup
 * on the radius map, and get the setup's cuts back as one boolean — fast enough? Prints timings.
 */
import { describe, expect, it } from 'vitest';
import Module from 'manifold-3d';
import { apply, initLathe, type LatheState } from '../src/sim/lathe';
import { applySetup, boreAt, chuckOffset, halfSection, meshOf, spindleEnvelope, toSolid, type Wasm } from '../src/geom/solid';
import { makeRoundStock, stampOD, DZ } from '../src/sim/workpiece';
import { zeroContrib } from '../src/sim/errors';

const ms = (t0: number) => +(performance.now() - t0).toFixed(1);

/** A realistic turned part from the sim: Ø25.4 bar, a Ø19 body, a drilled 10.3 bore, a chamfer of nose marks. */
function turnedPart(): LatheState {
  let st = initLathe('spike');
  const A = (c: Parameters<typeof apply>[1]) => { st = apply(st, c).state; };
  A({ kind: 'chuck', stickout: 60, stock: { id: 's', materialId: 'steel-1018', dia: 25.4, length: 150 } });
  A({ kind: 'spindle', rpm: 450, on: true });
  A({ kind: 'jogZ', delta: -6 }); A({ kind: 'touchOff', axis: 'x' }); A({ kind: 'jogZ', delta: 9 }); A({ kind: 'zero', axis: 'z' });
  for (const d of [40, 40, 29]) { A({ kind: 'dial', axis: 'x', grads: d }); A({ kind: 'feedZ', to: -38 }); A({ kind: 'jogZ', delta: 41 }); }
  A({ kind: 'drill', dia: 10.3, depth: 40, label: '13/32' });
  return st;
}

describe('SPIKE: manifold solids for off-centre work', () => {
  it('round part → solid → off-centre chucking → one setup of cuts → inspect, with timings', async () => {
    const t0 = performance.now();
    const w = (await Module()) as Wasm;
    w.setup();
    const tInit = ms(t0);
    const st = turnedPart();
    const wp = st.wp!;

    let t = performance.now();
    const poly = halfSection(wp);
    const tPoly = ms(t);
    t = performance.now();
    const part = toSolid(w, wp, 96);
    const tRevolve = ms(t);
    const vol = part.volume();
    // volume check against the radius map
    let volMap = 0;
    for (let i = 0; i < wp.n; i++) if ((i + 0.5) * DZ <= wp.zEnd) volMap += Math.PI * (wp.outer.r[i] ** 2 - wp.inner.r[i] ** 2) * DZ;
    expect(Math.abs(vol - volMap) / volMap).toBeLessThan(0.01);

    // re-chuck it 2 mm off-centre in a four-jaw: the spindle-frame solid
    t = performance.now();
    const off = chuckOffset(part, 2.0);
    const zs = Array.from({ length: 121 }, (_, k) => 0.25 + k * 0.5); // every 0.5 mm along 60 mm
    const env = spindleEnvelope(off, zs, 10.5);
    const tEnv = ms(t);
    const atBody = env.find((e) => Math.abs(e.z - 45) < 0.3)!;
    const rBody = wp.outer.r[Math.floor(45 / DZ)];
    expect(atBody.rMax).toBeCloseTo(rBody + 2.0, 1);            // the turned body swings out by the offset
    expect(atBody.coverage).toBeGreaterThan(0.2);               // a tool at r 10.5 cuts only part of each turn
    expect(atBody.coverage).toBeLessThan(0.8);

    // that setup's cutting, done on the radius map in the spindle frame: an eccentric OD skimmed to Ø20
    // over the last 15 mm (all of it is a surface of revolution about the spindle axis)
    const cut = makeRoundStock({ id: 'c', materialId: wp.materialId, dia: 2 * env.reduce((a, e) => Math.max(a, e.rMax), 0) + 0.2, stickout: wp.zEnd, gripLength: 0, chuckE: 0, setup: 1 });
    const rec = { idealTip: 0, contrib: zeroContrib(), ra: 1.6, flags: 0, pass: 1, skin: 0, skinFactor: 1 };
    for (let z = wp.zEnd - 15; z < wp.zEnd + 1; z += DZ / 2) stampOD(cut, z, 10.0, 0.4, rec);
    t = performance.now();
    const after = applySetup(w, off, cut, 128);
    const tApply = ms(t);
    const env2 = spindleEnvelope(after, [wp.zEnd - 5, wp.zEnd - 25]);
    expect(env2[0].rMax).toBeLessThan(10.05);                    // skimmed to r 10 about the spindle
    expect(env2[1].rMax).toBeCloseTo(rBody + 2.0, 1);            // untouched further in

    // back on its own axis, the bore and its offset to the new eccentric outside are measurable
    t = performance.now();
    const b = boreAt(after, wp.zEnd - 5)!;
    const tBore = ms(t);
    expect(Math.hypot(b.cx - 2, b.cy)).toBeLessThan(0.05);       // bore still on the part's own axis
    expect(b.dia).toBeCloseTo(10.3, 0);

    t = performance.now();
    const mesh = meshOf(after);
    const tMesh = ms(t);
    console.log(JSON.stringify({
      initMs: tInit, halfSectionPts: poly.length, halfSectionMs: tPoly, revolveMs: tRevolve,
      envelope121SlicesMs: tEnv, applySetupMs: tApply, boreSliceMs: tBore, meshMs: tMesh, tris: mesh.tris,
      volume: +vol.toFixed(1), volumeMap: +volMap.toFixed(1),
    }));
    for (const m of [part, off, after]) m.delete();
  });
});
