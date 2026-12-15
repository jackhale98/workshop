/**
 * render/latheScene — Three.js station view (D15, M1-18 lite). Parametric "precise stylisation" model
 * built in code from real-ish dimensions (the M0-15 option (a)); workpiece mesh revolved from the keep
 * profile, with vertex colours separating fresh-cut metal from mill scale (machined surface as hero, D22).
 * Scene units: mm. Lathe Z → scene +X; radius in the scene Y/Z plane.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { solidAt, zAt, FLAG_CHATTER, FLAG_BUE, type Workpiece } from '../sim/workpiece';
import { material } from '../content/materials';

export interface SceneInput {
  wp: Workpiece | null;
  toolZ: number; toolX: number; toolKind: string;
  spindleOn: boolean; rpm: number;
  /** work that isn't round about the spindle: its triangles in the spindle frame (z along the axis) */
  solid?: { key: string; positions: Float32Array; indices: Uint32Array } | null;
  chuckKind?: 'three' | 'four' | 'centres';
  /** between centres: the dog on the left end */
  dog?: { z: number; r: number } | null;
  /** four-jaw: where the work's own axis sits, and the radius the jaws grip */
  four?: { ex: number; ey: number; gripR: number } | null;
  /** the tailstock: where the quill's tip is (machine z), and what's in it */
  tail?: { tip: number; centre: boolean; drillDia: number | null } | null;
}

export class LatheScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private tailGroup = new THREE.Group();
  private controls: OrbitControls;
  private spindle = new THREE.Group();
  private work: THREE.Mesh | null = null;
  private toolGroup = new THREE.Group();
  private raf = 0;
  private input: SceneInput | null = null;
  private lastKey = '';
  private steel: THREE.Material | null = null;
  private jawKind: 'three' | 'four' | 'centres' | null = null;
  private solidKey = '';
  private disposed = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color('#ece7dc');
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.camera.position.set(70, 150, 330);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(30, -15, 0);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8c8576', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(120, 260, 180);
    this.scene.add(sun);
    this.buildMachine();
    this.scene.add(this.spindle);
    this.scene.add(this.toolGroup);
    this.resize();
    const loop = () => { if (this.disposed) return; this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }

  private paint(color: string, metal = 0.2, rough = 0.6) {
    return new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough });
  }

  private buildMachine() {
    const castGreen = this.paint('#56685b', 0.1, 0.75);
    const steel = this.paint('#9aa0a6', 0.7, 0.35);
    // bed (Z from -140 to 420)
    const bed = new THREE.Mesh(new THREE.BoxGeometry(560, 30, 70), castGreen);
    bed.position.set(140, -95, 0); this.scene.add(bed);
    const ways = new THREE.Mesh(new THREE.BoxGeometry(560, 4, 60), steel);
    ways.position.set(140, -78, 0); this.scene.add(ways);
    // headstock
    const hs = new THREE.Mesh(new THREE.BoxGeometry(110, 110, 90), castGreen);
    hs.position.set(-120, -25, 0); this.scene.add(hs);
    // chuck body + jaws (rotate with spindle)
    const chuck = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 28, 48), steel);
    chuck.rotation.z = Math.PI / 2; chuck.position.x = -38; chuck.name = 'chuckBody';
    this.spindle.add(chuck);
    this.steel = steel;
    this.buildJaws('three');
    // tailstock: slides along the bed with the quill; x = 0 in its group is the quill's tip
    const ts = new THREE.Mesh(new THREE.BoxGeometry(70, 70, 60), castGreen);
    ts.position.set(95, -45, 0); this.tailGroup.add(ts);
    const quill = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 60, 24), steel);
    quill.rotation.z = Math.PI / 2; quill.position.set(44, 0, 0); this.tailGroup.add(quill);
    const point = new THREE.Mesh(new THREE.ConeGeometry(6, 10.4, 32), steel);
    point.rotation.z = Math.PI / 2; point.position.set(5.2, 0, 0); point.name = 'centre';
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 26, 32), this.paint('#3d4045', 0.5, 0.45));
    housing.rotation.z = Math.PI / 2; housing.position.set(27, 0, 0); housing.name = 'centre';
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 4, 24), steel);
    neck.rotation.z = Math.PI / 2; neck.position.set(12, 0, 0); neck.name = 'centre';
    this.tailGroup.add(point, housing, neck);
    this.tailGroup.position.x = 330;
    this.scene.add(this.tailGroup);
  }

  /** Three jaws at 120°, or four at 90° (jaw 1 at the chuck frame's +x, which the solid maps to scene −Z). */
  private buildJaws(kind: 'three' | 'four' | 'centres') {
    if (this.jawKind === kind) return;
    this.jawKind = kind;
    for (const c of [...this.spindle.children]) if (c.name === 'jaw') this.spindle.remove(c);
    for (const c of this.spindle.children) if (c.name === 'chuckBody') c.visible = kind !== 'centres';
    if (kind === 'centres') {
      // catch plate, its driving pin, and the centre in the spindle
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(48, 48, 10, 48), this.steel!);
      plate.rotation.z = Math.PI / 2; plate.position.x = -30; plate.name = 'jaw'; this.spindle.add(plate);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 22, 12), this.steel!);
      pin.rotation.z = Math.PI / 2; pin.position.set(-16, 34, 0); pin.name = 'jaw'; this.spindle.add(pin);
      const point = new THREE.Mesh(new THREE.ConeGeometry(6, 10.4, 32), this.steel!);
      point.rotation.z = -Math.PI / 2; point.position.set(-5.2, 0, 0); point.name = 'jaw'; this.spindle.add(point);
      const dog = new THREE.Mesh(new THREE.BoxGeometry(12, 30, 26), this.paint('#3d4045', 0.5, 0.45));
      dog.position.set(7, 14, 0); dog.name = 'jaw'; dog.userData.dog = true; this.spindle.add(dog);
      return;
    }
    const n = kind === 'four' ? 4 : 3;
    for (let k = 0; k < n; k++) {
      const jaw = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 12), this.steel!);
      const a = kind === 'four' ? (k * Math.PI) / 2 - Math.PI / 2 : (k * 2 * Math.PI) / 3;
      jaw.position.set(-12, Math.cos(a) * 24, Math.sin(a) * 24);
      jaw.rotation.x = -a;
      jaw.userData.angle = a;
      jaw.userData.chuckAngle = (k * Math.PI) / 2;
      jaw.name = 'jaw';
      this.spindle.add(jaw);
    }
  }

  /** Off-centre work (or work with an off-centre history): the real solid, spinning about the spindle axis. */
  private buildSolidWork(wp: Workpiece, s: NonNullable<SceneInput['solid']>) {
    if (this.work) { this.spindle.remove(this.work); this.work.geometry.dispose(); (this.work.material as THREE.Material).dispose(); }
    const g0 = new THREE.BufferGeometry();
    g0.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
    g0.setIndex(new THREE.BufferAttribute(s.indices, 1));
    const geo = toCreasedNormals(g0, Math.PI / 6);
    g0.dispose();
    const mat = new THREE.MeshStandardMaterial({ color: '#c3c7cc', metalness: 0.45, roughness: 0.35 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.y = Math.PI / 2; // spindle-frame z (the lathe axis) → scene X
    mesh.position.x = -(wp.jawZ ?? 0);
    this.work = mesh;
    this.spindle.add(mesh);
  }

  private buildWork(wp: Workpiece) {
    if (this.work) { this.spindle.remove(this.work); this.work.geometry.dispose(); (this.work.material as THREE.Material).dispose(); }
    const m = material(wp.materialId);
    const pts: THREE.Vector2[] = [];
    const cols: number[] = [];
    const base = new THREE.Color(m.colour);
    const fresh = base.clone().lerp(new THREE.Color('#ffffff'), 0.35);
    const scale = base.clone().multiplyScalar(0.55);
    const step = Math.max(1, Math.floor(wp.n / 500));
    const push = (r: number, z: number, c: THREE.Color) => { pts.push(new THREE.Vector2(Math.max(r, 0.01), z)); cols.push(c.r, c.g, c.b); };
    // outer: from the chuck face to the end, then the end face, then inner back
    const jz = wp.jawZ ?? 0;
    const grip = jz > 0 || wp.origin ? 0 : Math.min(wp.gripLength, 18);
    push(0.01, -grip, scale);
    if (grip > 0) push(wp.stockDia / 2, -grip, scale);
    for (let i = 0; i < wp.n; i += step) {
      if (!solidAt(wp, i)) continue;
      const turned = wp.outer.pass[i] > 0;
      let c = turned ? fresh : scale;
      if (turned && wp.outer.flags[i] & FLAG_CHATTER) c = base.clone().multiplyScalar(0.8);
      if (turned && wp.outer.flags[i] & FLAG_BUE) c = base.clone().multiplyScalar(0.7);
      push(wp.outer.r[i], zAt(i), c);
    }
    const iEnd = Math.min(wp.n - 1, Math.floor(wp.zEnd / 0.05));
    const rEnd = wp.outer.r[Math.max(0, iEnd - 1)];
    const faceC = wp.endFace.pass > 0 ? fresh : scale;
    push(rEnd, wp.zEnd, faceC);
    const rin = wp.inner.r[Math.max(0, iEnd - 1)];
    push(Math.max(rin, 0.01), wp.zEnd, faceC);
    for (let i = iEnd - 1; i >= 0; i -= step) {
      if (wp.inner.r[i] > 0) push(wp.inner.r[i], zAt(i), fresh.clone().multiplyScalar(0.8));
      else { push(0.01, zAt(i), faceC); break; }
    }
    const geo = new THREE.LatheGeometry(pts, 64);
    // LatheGeometry: segments × points; build colours per vertex
    const n = pts.length, seg = 65;
    const colAttr = new Float32Array(n * seg * 3);
    for (let sgi = 0; sgi < seg; sgi++) for (let j = 0; j < n; j++) {
      const o = (sgi * n + j) * 3; colAttr[o] = cols[j * 3]; colAttr[o + 1] = cols[j * 3 + 1]; colAttr[o + 2] = cols[j * 3 + 2];
    }
    if (geo.attributes.position.count === n * seg) geo.setAttribute('color', new THREE.BufferAttribute(colAttr, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.38, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.z = -Math.PI / 2; // lathe axis (Y) → scene X
    mesh.position.x = -jz;          // the jaw face stays at the chuck
    this.work = mesh;
    this.spindle.add(mesh);
    // jaws grip the stock (between centres: the dog sits on the left end instead)
    if (this.jawKind !== 'centres') for (const c of this.spindle.children) if (c.name === 'jaw') {
      const a = c.userData.angle as number;
      const rg = jz > 0 ? (wp.outer.r[Math.max(0, Math.floor(jz / 0.05) - 1)] || wp.stockDia / 2) : wp.stockDia / 2;
      const r = rg + 7;
      c.position.set(-10, Math.cos(a) * r, Math.sin(a) * r);
    }
  }

  private buildTool(kind: string) {
    this.toolGroup.clear();
    const hss = this.paint('#c9ccd1', 0.8, 0.25);
    const post = this.paint('#3d4045', 0.4, 0.5);
    if (kind === 'boring') {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 90, 16), hss);
      bar.rotation.z = Math.PI / 2; bar.position.set(45, -4, 0); this.toolGroup.add(bar);
    } else if (kind === 'parting') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(2, 40, 14), hss);
      blade.position.set(1, 0, 20); blade.rotation.x = Math.PI / 2; this.toolGroup.add(blade);
    } else {
      const shank = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 60), hss);
      shank.position.set(6, 0, 32); this.toolGroup.add(shank);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(5, 10, 4), hss);
      tip.rotation.x = Math.PI / 2; tip.position.set(4, 0, 3); this.toolGroup.add(tip);
    }
    const tp = new THREE.Mesh(new THREE.BoxGeometry(40, 30, 40), post);
    tp.position.set(10, -20, kind === 'boring' ? 30 : 75); this.toolGroup.add(tp);
    const cs = new THREE.Mesh(new THREE.BoxGeometry(70, 16, 120), this.paint('#56685b', 0.1, 0.75));
    cs.position.set(10, -42, kind === 'boring' ? 30 : 75); this.toolGroup.add(cs);
  }

  update(input: SceneInput) {
    this.input = input;
    const wpKey = input.wp ? `${input.wp.id}:${input.wp.zEnd}:${input.wp.outer.r.reduce((a, b, i) => a + b * ((i % 7) + 1), 0).toFixed(4)}:${input.wp.inner.r.reduce((a, b) => a + b, 0).toFixed(4)}` : 'none';
    this.buildJaws(input.chuckKind ?? 'three');
    if (input.wp && input.solid) {
      if (input.solid.key !== this.solidKey) { this.solidKey = input.solid.key; this.lastKey = ''; this.buildSolidWork(input.wp, input.solid); }
    } else if (wpKey !== this.lastKey) {
      this.lastKey = wpKey; this.solidKey = '';
      if (input.wp) this.buildWork(input.wp);
      else if (this.work) { this.spindle.remove(this.work); this.work = null; }
    }
    // the dog: clamped on the left end, its tail out to the catch plate's pin
    if (this.jawKind === 'centres' && input.dog) for (const c of this.spindle.children) if (c.userData.dog) c.position.set(input.dog.z / 2, input.dog.r - 8, 0);
    // the four-jaw's jaws sit where they hold the work
    if (input.four && this.jawKind === 'four') {
      for (const c of this.spindle.children) if (c.name === 'jaw') {
        const al = c.userData.chuckAngle as number, a = c.userData.angle as number;
        const r = input.four.gripR + input.four.ex * Math.cos(al) + input.four.ey * Math.sin(al) + 7;
        c.position.set(-10, Math.cos(a) * r, Math.sin(a) * r);
      }
    }
    if (this.toolGroup.userData.kind !== input.toolKind) { this.buildTool(input.toolKind); this.toolGroup.userData.kind = input.toolKind; }
    // the tailstock follows its quill; the live centre shows when it's in
    const tl = input.tail;
    const withCentre = !!tl?.centre;
    for (const c of this.tailGroup.children) if (c.name === 'centre') c.visible = withCentre;
    this.tailGroup.position.x = tl ? Math.min(tl.tip, 600) - (input.wp?.jawZ ?? 0) + (withCentre ? 0 : 14) : 330;
    // tool tip approaches from the operator side (+scene Z)
    this.toolGroup.position.set(input.toolZ - (input.wp?.jawZ ?? 0), 0, input.toolX);
  }

  resize() {
    const w = this.canvas.clientWidth || 600, h = this.canvas.clientHeight || 360;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private frame() {
    if (this.input?.spindleOn) this.spindle.rotation.x -= Math.min(this.input.rpm / 60, 6) * 0.06;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.controls.dispose();
    this.renderer.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
  }
}
