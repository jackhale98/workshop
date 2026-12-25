/**
 * render/latheScene — Three.js station view (D15, M1-18 lite). Parametric "precise stylisation" model
 * built in code from real-ish dimensions (the M0-15 option (a)); workpiece mesh revolved from the keep
 * profile, with vertex colours separating fresh-cut metal from mill scale (machined surface as hero, D22).
 * Scene units: mm. Lathe Z → scene +X; radius in the scene Y/Z plane.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { solidAt, zAt, FLAG_CHATTER, FLAG_BUE, type Workpiece } from '../sim/workpiece';
import { material } from '../content/materials';

export interface SceneInput {
  wp: Workpiece | null;
  toolZ: number; toolX: number; toolKind: string;
  /** a blade's width and a boring bar's neck, mm (your own may be neither of the usual) */
  toolW?: number; barDia?: number;
  /** your own tool block in place of the old post: how far the tool stands out; and a steady's finger: its Ø and the radius it bears at */
  block?: { out: number; w: number } | null; rest?: { d: number; r: number } | null;
  /** in the cut: the colour of the chips coming off */
  chips?: string | null;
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

const CHIPS = 90;
const still = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class LatheScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private tailGroup = new THREE.Group();
  private controls: OrbitControls;
  private spindle = new THREE.Group();
  private work: THREE.Mesh | null = null;
  private toolGroup = new THREE.Group();
  /** the saddle and apron: along the bed with the tool, but not in and out with it */
  private saddle = new THREE.Group();
  private restGroup = new THREE.Group();
  private swarf: THREE.InstancedMesh | null = null;
  private flying: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; life: number }[] = [];
  private nextChip = 0;
  private env: THREE.Texture | null = null;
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
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.background = new THREE.Color('#e4dfd2');
    // something for the metal to reflect: a plain bright room
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.55;
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.camera.position.set(95, 150, 310);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(30, -18, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 90; this.controls.maxDistance = 900; this.controls.maxPolarAngle = Math.PI * 0.56;
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8c8576', 0.55));
    const sun = new THREE.DirectionalLight('#fff6e6', 2.4);
    sun.position.set(140, 300, 190); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.6;
    Object.assign(sun.shadow.camera, { left: -230, right: 330, top: 220, bottom: -220, near: 50, far: 800 });
    this.scene.add(sun);
    this.buildMachine();
    this.scene.add(this.spindle, this.saddle, this.toolGroup, this.restGroup);
    this.swarf = new THREE.InstancedMesh(new THREE.TorusGeometry(1.5, 0.32, 4, 9, 4.6), new THREE.MeshStandardMaterial({ metalness: 0.7, roughness: 0.35 }), CHIPS);
    this.swarf.frustumCulled = false; this.swarf.count = 0;
    this.scene.add(this.swarf);
    this.resize();
    const loop = () => { if (this.disposed) return; this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }

  private paint(color: string, metal = 0.2, rough = 0.6) {
    return new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough });
  }

  private add(to: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, along: '' | 'x' | 'z' = '') {
    const m = new THREE.Mesh(geo, mat);
    if (along === 'x') m.rotation.z = Math.PI / 2; else if (along === 'z') m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
    to.add(m); return m;
  }
  /** A box with its edges eased, as castings are. */
  private cast(w: number, h: number, d: number, r = 4) {
    const s = new THREE.Shape(), a = w / 2 - r, b = h / 2 - r;
    s.moveTo(-a, -h / 2); s.lineTo(a, -h / 2); s.absarc(a, -b, r, -Math.PI / 2, 0, false); s.lineTo(w / 2, b); s.absarc(a, b, r, 0, Math.PI / 2, false);
    s.lineTo(-a, h / 2); s.absarc(-a, b, r, Math.PI / 2, Math.PI, false); s.lineTo(-w / 2, -b); s.absarc(-a, -b, r, Math.PI, 1.5 * Math.PI, false);
    const e = Math.min(1.6, r / 2), g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * e, bevelEnabled: true, bevelSize: e, bevelThickness: e, bevelSegments: 2, curveSegments: 5 });
    g.translate(0, 0, -d / 2 + e); return g;
  }
  /** A handwheel: rim, three spokes, boss and handle, facing the operator (or the right-hand end). */
  private wheel(to: THREE.Object3D, R: number, x: number, y: number, z: number, faces: 'x' | 'z') {
    const g = new THREE.Group(), steel = this.steel!, dark = this.paint('#2b2d31', 0.3, 0.5);
    this.add(g, new THREE.TorusGeometry(R, R * 0.13, 10, 40), steel, 0, 0, 0);
    this.add(g, new THREE.CylinderGeometry(R * 0.26, R * 0.3, R * 0.5, 20), steel, 0, 0, 0, 'z');
    for (let k = 0; k < 3; k++) { const m = this.add(g, new THREE.CylinderGeometry(R * 0.08, R * 0.1, R, 8), steel, Math.sin(k * 2.094) * R * 0.5, Math.cos(k * 2.094) * R * 0.5, 0); m.rotation.z = -k * 2.094; }
    this.add(g, new THREE.CylinderGeometry(R * 0.11, R * 0.15, R * 0.75, 12), dark, R * 0.71, R * 0.71, R * 0.42, 'z');
    if (faces === 'x') g.rotation.y = Math.PI / 2;
    g.position.set(x, y, z); to.add(g);
  }

  private buildMachine() {
    const green = this.paint('#4f6656', 0.05, 0.55), dark = this.paint('#2f3236', 0.4, 0.5), brass = this.paint('#c8a14d', 0.8, 0.35);
    const steel = this.paint('#b4b9bf', 0.85, 0.32), ground = this.paint('#c9cdd2', 0.9, 0.22);
    this.steel = steel;
    const all = this.scene;
    // bench and drip tray
    this.add(all, new THREE.BoxGeometry(1400, 20, 520), this.paint('#a98a62', 0, 0.85), 140, -166, 0);
    this.add(all, this.cast(640, 6, 190, 2), this.paint('#7d8084', 0.6, 0.5), 140, -153, 0);
    // bed: two walls and the webs between, feet, the vee and flat ways ground bright
    for (const z of [-30, 30]) this.add(all, this.cast(580, 46, 12, 3), green, 140, -103, z);
    for (let x = -100; x <= 400; x += 72) this.add(all, new THREE.BoxGeometry(10, 36, 52), green, x, -106, 0);
    for (const x of [-105, 385]) this.add(all, this.cast(80, 28, 100, 6), green, x, -138, 0);
    for (const z of [-30, 30]) this.add(all, new THREE.BoxGeometry(580, 4, 14), ground, 140, -78, z);
    const vee = this.add(all, new THREE.CylinderGeometry(6.5, 6.5, 580, 4), ground, 140, -78, 30, 'x'); vee.rotation.x = Math.PI / 4;
    // rack and leadscrew along the front
    this.add(all, new THREE.BoxGeometry(480, 7, 4), steel, 170, -92, 38);
    this.add(all, new THREE.CylinderGeometry(5.5, 5.5, 500, 20), ground, 150, -112, 48, 'x');
    // headstock: the casting, its bearing caps, belt guard, maker's plate and levers
    this.add(all, this.cast(112, 92, 92, 14), green, -122, -30, 0);
    for (const x of [-80, -164]) this.add(all, new THREE.CylinderGeometry(33, 33, 20, 40), green, x, 0, 0, 'x');
    this.add(all, this.cast(60, 40, 84, 12), green, -122, 18, 0);
    this.add(all, this.cast(26, 150, 130, 16), dark, -196, -22, 0);
    this.add(all, new THREE.BoxGeometry(46, 20, 1.5), brass, -122, -18, 47);
    for (const x of [-140, -106]) { this.add(all, new THREE.CylinderGeometry(6, 6, 10, 16), steel, x, -52, 50, 'z'); const l = this.add(all, new THREE.CylinderGeometry(2, 2.6, 26, 10), steel, x, -42, 56); l.rotation.z = x < -120 ? 0.5 : -0.3; this.add(all, new THREE.SphereGeometry(4.2, 14, 10), dark, x + (x < -120 ? -7 : 4), -30, 56); }
    // spindle nose
    this.add(this.spindle, new THREE.CylinderGeometry(20, 20, 20, 36), ground, -60, 0, 0, 'x');
    // chuck: body, a darker band and three key sockets, so you can see it turn
    const body = new THREE.Group(); body.name = 'chuckBody';
    this.add(body, new THREE.LatheGeometry([[0.1, -53], [38, -53], [42, -50], [42, -30], [40.5, -29], [40.5, -27.5], [42, -26.5], [42, -23], [39.5, -20.5], [16, -20.5], [15, -24], [0.1, -24]].map(([rr, y]) => new THREE.Vector2(rr, y)), 64), steel, 0, 0, 0).rotation.z = -Math.PI / 2;
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + Math.PI / 3, sock = this.add(body, new THREE.CylinderGeometry(5.4, 5.4, 3, 20), dark, -41, Math.cos(a) * 41, Math.sin(a) * 41); sock.rotation.x = a;
      const ring = this.add(body, new THREE.CylinderGeometry(7.4, 7.4, 1.2, 24), brass, -41, Math.cos(a) * 41.4, Math.sin(a) * 41.4); ring.rotation.x = a;
    }
    this.spindle.add(body);
    this.buildJaws('three');
    // tailstock: slides along the bed with the quill; x = 0 in its group is the quill's tip
    this.add(this.tailGroup, this.cast(84, 22, 84, 5), green, 104, -66, 0);
    this.add(this.tailGroup, this.cast(56, 46, 40, 8), green, 106, -38, 0);
    this.add(this.tailGroup, new THREE.CylinderGeometry(20, 20, 84, 36), green, 104, 0, 0, 'x');
    this.add(this.tailGroup, new THREE.CylinderGeometry(9, 9, 70, 28), ground, 48, 0, 0, 'x');
    const lock = this.add(this.tailGroup, new THREE.CylinderGeometry(2.4, 2.4, 34, 10), steel, 82, 28, 8); lock.rotation.x = 0.5;
    this.wheel(this.tailGroup, 26, 160, 0, 0, 'x');
    for (const m of [this.add(this.tailGroup, new THREE.ConeGeometry(6, 10.4, 32), ground, 5.2, 0, 0, 'x'), this.add(this.tailGroup, new THREE.CylinderGeometry(17, 17, 26, 32), dark, 27, 0, 0, 'x'), this.add(this.tailGroup, new THREE.CylinderGeometry(6, 6, 4, 24), steel, 12, 0, 0, 'x')]) m.name = 'centre';
    this.tailGroup.position.x = 330;
    this.scene.add(this.tailGroup);
    // saddle, apron, the carriage handwheel and the half-nut lever
    this.add(this.saddle, this.cast(96, 14, 104, 4), green, 14, -69, 0);
    this.add(this.saddle, this.cast(92, 58, 14, 6), green, 14, -102, 62);
    this.add(this.saddle, new THREE.BoxGeometry(40, 7, 128), ground, 14, -59, 6);
    this.wheel(this.saddle, 24, -8, -104, 78, 'z');
    const hn = this.add(this.saddle, new THREE.CylinderGeometry(2.2, 3, 30, 10), steel, 46, -96, 74); hn.rotation.z = -0.4;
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
      const jaw = new THREE.Group();
      this.add(jaw, new THREE.BoxGeometry(12, 26, 12), this.steel!, -6, 6, 0); this.add(jaw, new THREE.BoxGeometry(12, 14, 12), this.steel!, 5, 0, 0); this.add(jaw, new THREE.BoxGeometry(5, 30, 7), this.steel!, -13, 8, 0);
      const a = kind === 'four' ? (k * Math.PI) / 2 - Math.PI / 2 : (k * 2 * Math.PI) / 3;
      jaw.position.set(-11, Math.cos(a) * 24, Math.sin(a) * 24);
      jaw.rotation.x = a;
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
    mesh.castShadow = mesh.receiveShadow = true;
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
    mesh.castShadow = mesh.receiveShadow = true;
    this.work = mesh;
    this.spindle.add(mesh);
    // jaws grip the stock (between centres: the dog sits on the left end instead)
    if (this.jawKind !== 'centres') for (const c of this.spindle.children) if (c.name === 'jaw') {
      const a = c.userData.angle as number;
      const rg = jz > 0 ? (wp.outer.r[Math.max(0, Math.floor(jz / 0.05) - 1)] || wp.stockDia / 2) : wp.stockDia / 2;
      const r = rg + 7;
      c.position.set(-11, Math.cos(a) * r, Math.sin(a) * r);
    }
  }

  private buildTool(i: SceneInput) {
    const kind = i.toolKind;
    this.toolGroup.clear();
    const hss = this.paint('#d4d7dc', 0.9, 0.2), post = this.paint('#54585e', 0.7, 0.4), green = this.paint('#4f6656', 0.05, 0.55), t = this.toolGroup;
    const back = kind === 'boring' ? 34 : i.block ? 26 + i.block.out : 58;      // the post's middle, behind the tip
    if (kind === 'boring') {
      const d = i.barDia ?? 8;
      this.add(t, new THREE.CylinderGeometry(d / 2, d / 2, 84, 24), hss, 43.5, 0, -d / 2 - 0.8, 'x');
      this.add(t, new THREE.BoxGeometry(3, 3, 3), hss, 1.6, 0, -1.6);
      this.add(t, this.cast(34, 20, 22, 3), post, 88, 0, -d / 2 - 0.8);
    } else if (kind === 'parting') {
      const w = i.toolW ?? 2;
      this.add(t, new THREE.BoxGeometry(w, 12, 34), hss, w / 2, -5.5, 17);
      this.add(t, this.cast(16, 18, 40, 2), post, 9, -6, back - 6);
    } else {
      // the tool from above: a point, its two edges, and the shank behind
      const s = new THREE.Shape(); s.moveTo(0.4, 0); s.lineTo(9, -3.4); s.lineTo(9, -54); s.lineTo(-1, -54); s.lineTo(-1, -8); s.lineTo(0, -0.4); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 9, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, -9, 0);
      this.add(t, g, hss, 0, 0, 0);
    }
    if (i.block) {
      this.add(t, this.cast(i.block.w * 1.6, 34, 44, 2), this.paint('#aab0b7', 0.85, 0.28), 8, -14, back + 6);
      for (const x of [0, 16]) this.add(t, new THREE.CylinderGeometry(3.4, 3.4, 9, 6), post, x, 6, back + 6);
    } else {
      // the lantern: a slotted post, its rocker ring and the clamp screw
      const px = kind === 'boring' ? 88 : 4;
      this.add(t, new THREE.CylinderGeometry(12, 12, 40, 28), post, px, -4, back + 2);
      this.add(t, new THREE.CylinderGeometry(17, 17, 6, 28), post, px, -21, back + 2);
      this.add(t, new THREE.CylinderGeometry(4, 4, 16, 14), hss, px, 22, back + 2); this.add(t, new THREE.BoxGeometry(8, 7, 8), hss, px, 32, back + 2);
    }
    // top slide on its swivel, and the cross-slide, each with its own handle
    this.add(t, this.cast(40, 14, 84, 3), green, 10, -32, back + 14);
    this.add(t, new THREE.CylinderGeometry(24, 24, 8, 36), this.steel!, 10, -43, back);
    this.add(t, this.cast(58, 10, 128, 3), green, 14, -52, back - 6);
    this.wheel(t, 11, 10, -32, back + 66, 'z');
    this.wheel(t, 15, 14, -56, back + 70, 'z');
  }

  private buildRest(d: number) {
    this.restGroup.clear();
    const iron = this.paint('#4f6656', 0.05, 0.55), bronze = this.paint('#b98545', 0.8, 0.35);
    // the finger comes at the work from behind, straight across from the tool
    this.add(this.restGroup, new THREE.CylinderGeometry(d / 2, d / 2, 34, 24), bronze, 0, 0, -17, 'z');
    this.add(this.restGroup, this.cast(d + 12, 74, 14, 3), iron, 0, -26, -36);
    this.add(this.restGroup, this.cast(d + 22, 10, 40, 3), iron, 0, -58, -44);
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
        c.position.set(-11, Math.cos(a) * r, Math.sin(a) * r);
      }
    }
    const tk = `${input.toolKind}:${input.toolW ?? ''}:${input.barDia ?? ''}:${input.block ? `${input.block.out},${input.block.w}` : ''}`;
    if (this.toolGroup.userData.kind !== tk) { this.buildTool(input); this.toolGroup.userData.kind = tk; }
    const rk = input.rest ? String(input.rest.d) : '';
    if (this.restGroup.userData.kind !== rk) { if (input.rest) this.buildRest(input.rest.d); else this.restGroup.clear(); this.restGroup.userData.kind = rk; }
    // the tailstock follows its quill; the live centre shows when it's in
    const tl = input.tail;
    const withCentre = !!tl?.centre;
    for (const c of this.tailGroup.children) if (c.name === 'centre') c.visible = withCentre;
    this.tailGroup.position.x = tl ? Math.min(tl.tip, 600) - (input.wp?.jawZ ?? 0) + (withCentre ? 0 : 14) : 330;
    // tool tip approaches from the operator side (+scene Z)
    const x = input.toolZ - (input.wp?.jawZ ?? 0);
    this.toolGroup.position.set(x, 0, input.toolX);
    this.saddle.position.x = x;
    if (input.rest) this.restGroup.position.set(x + 2 + input.rest.d / 2, 0, -input.rest.r);
  }

  resize() {
    const w = this.canvas.clientWidth || 600, h = this.canvas.clientHeight || 360;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Chips off the tool's point while it cuts: they fly, fall, and lie in the tray for a bit. */
  private throwChips(dt: number) {
    const i = this.input, s = this.swarf; if (!s) return;
    if (i?.chips && i.spindleOn && !still()) {
      this.nextChip -= dt;
      while (this.nextChip <= 0) {
        this.nextChip += 0.035;
        if (this.flying.length >= CHIPS) this.flying.shift();
        const w = () => Math.random() - 0.5;      // looks only: nothing in the shop depends on it
        this.flying.push({ p: this.toolGroup.position.clone().add(new THREE.Vector3(w() * 2, 1, 1)), v: new THREE.Vector3(w() * 70 + 15, 50 + 60 * Math.random(), 60 + 90 * Math.random()), r: new THREE.Euler(w() * 6, w() * 6, w() * 6), life: 6 });
      }
      (s.material as THREE.MeshStandardMaterial).color.set(i.chips);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3();
    this.flying = this.flying.filter((c) => (c.life -= dt) > 0);
    this.flying.forEach((c, k) => {
      if (c.p.y > -148) { c.v.y -= 620 * dt; c.p.addScaledVector(c.v, dt); c.r.x += 7 * dt; c.r.z += 5 * dt; } else c.p.y = -148;
      s.setMatrixAt(k, m.compose(c.p, q.setFromEuler(c.r), one.setScalar(Math.min(1, c.life))));
    });
    s.count = this.flying.length; s.instanceMatrix.needsUpdate = true;
  }

  private last = 0;
  private frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000 || 0.016); this.last = now;
    this.throwChips(dt);
    if (this.input?.spindleOn) this.spindle.rotation.x -= Math.min(this.input.rpm / 60, 6) * 0.06;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.controls.dispose();
    this.env?.dispose();
    this.renderer.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
  }
}
