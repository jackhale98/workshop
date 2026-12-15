/**
 * geom/history — how a part that stopped being round remembers its shape (D-3).
 *
 * A part's geometry is its starting half-section plus a list of SETTINGS: each is how the part was
 * held (a pose: part frame → machine frame, a full 4×4 so a mill vise fits later), which machine, and
 * what that setting cut, in the machine's own fast model:
 *   - lathe: a radius map about the spindle axis (every cut in one chucking is a surface of revolution);
 *   - mill (later): a height map looking down the spindle.
 * The solid is rebuilt from this list (geom/solid.ts); saves store the list, never a mesh.
 *
 * Pure: no WASM here.
 */
export type Mat4 = number[]; // column-major, 16 numbers
export type Pt = [number, number];

/**
 * What one lathe chucking left, in the spindle frame: outside and bore radius per 0.05 mm sample from
 * z = 0, and the work's extent z0…zEnd (facing moves zEnd in; parting a piece off keeps z0…zEnd of it).
 */
export interface LatheCut { n: number; zEnd: number; z0?: number; outer: number[]; inner: number[] }
/**
 * pose: part frame → machine frame while held. after: machine frame → the part's frame from then on
 * (the frame it was held in, with its own axis back on the axis; for a parted-off piece, from its new face).
 * Old saves have no `after`: it was the inverse of the pose.
 */
export interface Setting { machine: 'lathe'; pose: Mat4; cut: LatheCut; after?: Mat4 }
// later: | { machine: 'mill'; pose: Mat4; cut: MillCut }

export interface PartGeom {
  /** half-section (r, z) of the part, in its own frame, before the first off-axis setting */
  base: Pt[];
  /** or, for stock that was never round: its cross-section (x, y), run the whole length along z */
  profile?: Pt[];
  /** how long that section runs (the part's length then; `length` follows the part as it gets faced and parted) */
  profileLength?: number;
  /** part length along its own z */
  length: number;
  settings: Setting[];
}

export const identity = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const translation = (x: number, y: number, z: number): Mat4 => { const m = identity(); m[12] = x; m[13] = y; m[14] = z; return m; };

/**
 * Pose of a part held in a lathe chuck: its own axis offset (ex, ey) from the spindle axis, measured in
 * the chuck's frame; turned end for end (`flip`, a half turn about y, so its z runs the other way).
 */
export function lathePose(ex: number, ey: number, flip: boolean, length: number): Mat4 {
  // flip: (x, y, z) → (−x, y, L − z)
  const m = flip ? [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, length, 1] : identity();
  m[12] += ex; m[13] += ey;
  return m;
}

/** Inverse of a rigid transform (rotation + translation). */
export function invertRigid(m: Mat4): Mat4 {
  // R^T and −R^T·t
  const r = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const t = [m[12], m[13], m[14]];
  const out = identity();
  out[0] = r[0]; out[1] = r[3]; out[2] = r[6];
  out[4] = r[1]; out[5] = r[4]; out[6] = r[7];
  out[8] = r[2]; out[9] = r[5]; out[10] = r[8];
  out[12] = -(out[0] * t[0] + out[4] * t[1] + out[8] * t[2]);
  out[13] = -(out[1] * t[0] + out[5] * t[1] + out[9] * t[2]);
  out[14] = -(out[2] * t[0] + out[6] * t[1] + out[10] * t[2]);
  return out;
}


/* ---------------- rays: what a lathe tool meets turning an off-centre part ---------------- */

/**
 * For each 1 mm of z (spindle frame) and each of N directions from the spindle axis: where material
 * starts (rin, 0 if the axis is in material) and ends (rout) along that ray. Enough to say how much of
 * each turn a tool at radius x is in the cut (interrupted cut), and what a dial indicator reads.
 */
export interface RayTable { dz: number; nz: number; nRays: number; rin: number[]; rout: number[]; /** furthest material per z row, exactly (corners fall between rays) */ rmax?: number[] }
export const RAYS = 36;

/** Rays for a round part (own-axis radius map, outside R and bore rb per z) whose axis sits at (ex, ey). */
export function roundPartRays(zEnd: number, radiusAt: (z: number) => { R: number; rb: number }, ex: number, ey: number, nRays = RAYS, dz = 1): RayTable {
  const nz = Math.max(1, Math.ceil(zEnd / dz));
  const rin: number[] = new Array(nz * nRays), rout: number[] = new Array(nz * nRays);
  const e = Math.hypot(ex, ey), phi = Math.atan2(ey, ex);
  for (let iz = 0; iz < nz; iz++) {
    const { R, rb } = radiusAt(Math.min((iz + 0.5) * dz, zEnd));
    for (let k = 0; k < nRays; k++) {
      const th = (2 * Math.PI * k) / nRays - phi;
      const c = Math.cos(th), s = Math.sin(th);
      const disc = R * R - e * e * s * s;
      rout[iz * nRays + k] = disc > 0 ? Math.max(0, e * c + Math.sqrt(disc)) : 0;
      const db = rb * rb - e * e * s * s;
      rin[iz * nRays + k] = rb > e && db > 0 ? e * c + Math.sqrt(db) : 0;
    }
  }
  return { dz, nz, nRays, rin, rout };
}

/** Fraction of a turn a tool at radius x, height z, is in material (1 = continuous cut). */
export function coverage(t: RayTable, z: number, x: number): number {
  const iz = Math.min(t.nz - 1, Math.max(0, Math.floor(z / t.dz)));
  let inside = 0;
  for (let k = 0; k < t.nRays; k++) {
    const a = t.rin[iz * t.nRays + k], b = t.rout[iz * t.nRays + k];
    if (x > a && x < b) inside++;
  }
  return inside / t.nRays;
}

/** Outside surface along direction θ (chuck frame, radians) at height z, interpolated between rays. */
export function surfaceAt(t: RayTable, z: number, theta: number): number {
  const iz = Math.min(t.nz - 1, Math.max(0, Math.floor(z / t.dz)));
  const f = (((theta / (2 * Math.PI)) % 1) + 1) % 1 * t.nRays;
  const k0 = Math.floor(f) % t.nRays, k1 = (k0 + 1) % t.nRays, u = f - Math.floor(f);
  return t.rout[iz * t.nRays + k0] * (1 - u) + t.rout[iz * t.nRays + k1] * u;
}

/* ---------------- half-sections (pure) ---------------- */

/** Drop the middle of every three points that lie on a line within tol. */
export function simplifyRun(pts: Pt[], tol = 0.002): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const n = out.length;
    if (n >= 2) {
      const [ra, za] = out[n - 2], [rb, zb] = out[n - 1];
      const cross = Math.abs((rb - ra) * (p[1] - za) - (p[0] - ra) * (zb - za)) / Math.max(Math.hypot(p[0] - ra, p[1] - za), 1e-9);
      if (cross < tol) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** The minimum a radius map needs to be (anything with outer/inner radius arrays and an extent). */
export interface RadiusMapLike { n: number; zEnd: number; outer: { r: number[] }; inner: { r: number[] } }
const DZ_MAP = 0.05;
/**
 * The part's half-section (r, z) as one closed polygon: the outside from the chuck end to the free end,
 * back along the bore (or the axis). Collinear runs collapse, so a turned diameter is two points.
 */
export function halfSection(wp: RadiusMapLike, tol = 0.002): Pt[] {
  const outer: Pt[] = [], inner: Pt[] = [];
  for (let i = 0; i < wp.n; i++) {
    const z = Math.min((i + 0.5) * DZ_MAP, wp.zEnd);
    if ((i + 0.5) * DZ_MAP > wp.zEnd || !(wp.outer.r[i] > wp.inner.r[i] + 1e-9)) continue;
    outer.push([wp.outer.r[i], z]);
    inner.push([Math.max(wp.inner.r[i], 0), z]);
  }
  if (!outer.length) return [];
  const o = simplifyRun(outer, tol), n = simplifyRun(inner, tol);
  return [[n[0][0], 0], [o[0][0], 0], ...o, [o[o.length - 1][0], wp.zEnd], [n[n.length - 1][0], wp.zEnd], ...n.reverse()];
}

/** Start a part's history from its round, own-axis radius map. */
export function geomFromRadiusMap(wp: RadiusMapLike): PartGeom {
  return { base: halfSection(wp), length: wp.zEnd, settings: [] };
}

/** A square bar's section, centred on its own axis, flats facing the jaws (±x, ±y). */
export const squareSection = (side: number): Pt[] => { const h = side / 2; return [[-h, -h], [h, -h], [h, h], [-h, h]]; };
