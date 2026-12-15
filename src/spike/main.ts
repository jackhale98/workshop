/**
 * SPIKE page (D-3): runs the off-centre pipeline in the browser, times it, and shows the result.
 * Not part of the game; deployed at /spike.html so it can be tried on a real phone.
 */
import * as THREE from 'three';
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { apply, initLathe, type LatheState } from '../sim/lathe';
import { makeRoundStock, stampOD, DZ } from '../sim/workpiece';
import { zeroContrib } from '../sim/errors';
import { applySetup, boreAt, chuckOffset, coverageAt, meshOf, spindleEnvelope, toSolid, type Wasm } from '../geom/solid';

const out = document.getElementById('out')!;
const log = (s: string) => { out.textContent = s; };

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

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

async function main() {
  const t0 = performance.now();
  const w = (await Module({ locateFile: () => wasmUrl })) as Wasm;
  w.setup();
  const tInit = performance.now() - t0;

  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#fffdf8');
  const cam = new THREE.PerspectiveCamera(35, 1, 1, 1000);
  scene.add(new THREE.HemisphereLight('#ffffff', '#888070', 1.6));
  const dl = new THREE.DirectionalLight('#ffffff', 1.4); dl.position.set(60, 80, 100); scene.add(dl);
  const mat = new THREE.MeshStandardMaterial({ color: '#b9bcc2', metalness: 0.6, roughness: 0.35, flatShading: false });
  let mesh: THREE.Mesh | null = null;
  const axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -5), new THREE.Vector3(0, 0, 75)]), new THREE.LineDashedMaterial({ color: '#b3261e', dashSize: 2, gapSize: 1.5 }));
  axis.computeLineDistances(); scene.add(axis);
  let yaw = 0.9, pitch = 0.35;
  const place = () => {
    const r = 140;
    cam.position.set(r * Math.cos(pitch) * Math.sin(yaw), r * Math.sin(pitch), 30 + r * Math.cos(pitch) * Math.cos(yaw));
    cam.lookAt(0, 0, 30);
  };
  const resize = () => { const W = canvas.clientWidth, H = canvas.clientHeight; renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); };
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (!drag) return; yaw -= (e.clientX - drag.x) * 0.01; pitch = Math.max(-1.2, Math.min(1.2, pitch + (e.clientY - drag.y) * 0.01)); drag = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', () => { drag = null; });
  const loop = () => { resize(); place(); renderer.render(scene, cam); requestAnimationFrame(loop); };
  loop();

  const st = turnedPart();
  const wp = st.wp!;
  const run = (e: number) => {
    const T: Record<string, number[]> = { revolve: [], envelope121: [], coverage1: [], applySetup: [], inspectBore: [], mesh: [], total: [] };
    let shown: ReturnType<typeof meshOf> | null = null;
    let report = '';
    for (let k = 0; k < 5; k++) {
      const tt = performance.now();
      let t = performance.now();
      const part = toSolid(w, wp, 96); T.revolve.push(performance.now() - t);
      const off = chuckOffset(part, e);
      t = performance.now();
      const zs = Array.from({ length: 121 }, (_, i) => 0.25 + i * 0.5);
      const env = spindleEnvelope(off, zs);
      T.envelope121.push(performance.now() - t);
      t = performance.now();
      const cov = coverageAt(off, 45, 10.5);
      T.coverage1.push(performance.now() - t);
      // that setup's cuts, as the radius map in the spindle frame: skim to Ø20 over the last 15 mm
      const cut = makeRoundStock({ id: 'c', materialId: wp.materialId, dia: 2 * Math.max(...env.map((s) => s.rMax)) + 0.2, stickout: wp.zEnd, gripLength: 0, chuckE: 0, setup: 1 });
      const rec = { idealTip: 0, contrib: zeroContrib(), ra: 1.6, flags: 0, pass: 1, skin: 0, skinFactor: 1 };
      for (let z = wp.zEnd - 15; z < wp.zEnd + 1; z += DZ / 2) stampOD(cut, z, 10.0, 0.4, rec);
      t = performance.now();
      const after = applySetup(w, off, cut, 128); T.applySetup.push(performance.now() - t);
      t = performance.now();
      const b = boreAt(after, wp.zEnd - 5); T.inspectBore.push(performance.now() - t);
      t = performance.now();
      const m = meshOf(after); T.mesh.push(performance.now() - t);
      T.total.push(performance.now() - tt);
      if (k === 0) {
        shown = m;
        const body = env.find((s) => Math.abs(s.z - 45) < 0.3)!;
        report = `Body swings to r ${body.rMax.toFixed(2)} about the spindle; a tool at r 10.5 is in the cut ${(100 * cov).toFixed(0)}% of each turn.\n` +
          `After the skim, the bore sits ${b ? Math.hypot(b.cx - e, b.cy).toFixed(3) : '—'} mm from the part's own axis and ${b ? Math.hypot(b.cx, b.cy).toFixed(3) : '—'} mm from the new skimmed outside's axis; bore Ø${b?.dia.toFixed(2)}.\n` +
          `${m.tris} triangles.`;
      }
      for (const x of [part, off, after]) x.delete();
    }
    if (shown) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(shown.positions, 3));
      g.setIndex(new THREE.BufferAttribute(shown.indices, 1));
      g.computeVertexNormals();
      if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
      mesh = new THREE.Mesh(g, mat);
      scene.add(mesh);
    }
    const lines = Object.entries(T).map(([k, v]) => `${k.padEnd(14)} ${median(v).toFixed(1).padStart(7)} ms`);
    log(`WASM load + init ${tInit.toFixed(0)} ms (once)\n${lines.join('\n')}\n\n${report}`);
    (window as unknown as { spikeResult: unknown }).spikeResult = { init: tInit, ...Object.fromEntries(Object.entries(T).map(([k, v]) => [k, median(v)])) };
  };
  const eIn = document.getElementById('e') as HTMLInputElement;
  const ev = document.getElementById('ev')!;
  eIn.oninput = () => { ev.textContent = `${(+eIn.value).toFixed(2)} mm`; };
  document.getElementById('run')!.onclick = () => run(+eIn.value);
  run(+eIn.value);
}
main().catch((e) => log(`Failed: ${e}`));
