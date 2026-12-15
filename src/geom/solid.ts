/**
 * geom/solid — SPIKE (D-3): true 3D parts for work that leaves the spindle axis.
 *
 * The idea being tested: cutting stays on the fast radius map, because every cut made in one setup is
 * a surface of revolution about the SPINDLE axis. A part only needs a real solid when it's chucked
 * somewhere other than on its own axis. Then:
 *   - chucking off-centre = move the solid (translate / rotate) into the spindle frame;
 *   - the tool sees, at each z, the furthest material from the spindle axis → an envelope radius map
 *     (by slicing the solid), plus how much of each turn the tool is actually in the cut (interrupted cut);
 *   - everything cut in that setup is one radius map in the spindle frame; at the end of the setup it is
 *     applied to the solid with ONE boolean (intersect with the outside profile, subtract the bore profile).
 * So booleans happen per setup, not per frame.
 *
 * Pure apart from the manifold WASM module, which the caller loads and passes in (node or browser).
 */
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { DZ, solidAt, type Workpiece } from '../sim/workpiece';
import { settingFor, type LatheState } from '../sim/lathe';
import { geomFromRadiusMap, halfSection, invertRigid, simplifyRun, type LatheCut, type PartGeom, type Pt, type RayTable } from './history';
export { geomFromRadiusMap, halfSection };

export type Wasm = ManifoldToplevel;

/** Revolve a radius map into a solid about its own axis (+Z). */
export function toSolid(w: Wasm, wp: Workpiece, segments = 96): Manifold {
  const cs = new w.CrossSection([halfSection(wp)]);
  return w.Manifold.revolve(cs, segments);
}

/**
 * Chuck a solid off-centre: its own axis sits `e` mm from the spindle axis, at angle `phiDeg`.
 * (Four-jaw: e comes from how far the jaws were wound; a tilt would be a rotate as well.)
 */
export function chuckOffset(solid: Manifold, e: number, phiDeg = 0): Manifold {
  const a = (phiDeg * Math.PI) / 180;
  return solid.translate([e * Math.cos(a), e * Math.sin(a), 0]);
}

export interface EnvelopeSample { z: number; rMax: number; rMin: number; coverage: number }
/**
 * What a tool sees turning this solid about the spindle axis, slice by slice: the furthest and
 * nearest material from the axis, and the fraction of a turn that a tool set at `rTool` would be in
 * the cut (1 = continuous, below 1 = interrupted cut, hammering the edge).
 */
export function spindleEnvelope(solid: Manifold, zs: number[], rTool?: number): EnvelopeSample[] {
  return zs.map((z) => {
    const cs: CrossSection = solid.slice(z);
    const polys = cs.toPolygons();
    let rMax = 0, rMin = Infinity;
    for (const p of polys) for (const [x, y] of p) { const r = Math.hypot(x, y); rMax = Math.max(rMax, r); rMin = Math.min(rMin, r); }
    let coverage = 1;
    if (rTool != null && polys.length) {
      // sample the circle of radius rTool: fraction of it inside material
      const N = 180; let inside = 0;
      for (let k = 0; k < N; k++) { const t = (2 * Math.PI * k) / N; if (pointInPolys(polys, [rTool * Math.cos(t), rTool * Math.sin(t)])) inside++; }
      coverage = inside / N;
    }
    cs.delete();
    return { z, rMax, rMin: polys.length ? rMin : 0, coverage };
  });
}

/**
 * Fraction of a turn a tool at radius rTool spends in material at height z — asked per frame for the
 * z under the tool, not precomputed (one slice + 180 point tests ≈ 0.1–0.5 ms).
 */
export function coverageAt(solid: Manifold, z: number, rTool: number): number {
  const cs = solid.slice(z);
  const polys = cs.toPolygons();
  cs.delete();
  if (!polys.length) return 0;
  const N = 180; let inside = 0;
  for (let k = 0; k < N; k++) { const t = (2 * Math.PI * k) / N; if (pointInPolys(polys, [rTool * Math.cos(t), rTool * Math.sin(t)])) inside++; }
  return inside / N;
}

function pointInPolys(polys: Pt[][], [px, py]: Pt): boolean {
  let c = false;
  for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * Apply everything cut in one setup: the radius map that the tool left in the spindle frame
 * (`cut` is the spindle-frame workpiece after the setup). Material outside its outer profile is gone,
 * and so is material inside its bore. One intersect and one subtract.
 */
export function applySetup(w: Wasm, solid: Manifold, cut: Workpiece, segments = 128): Manifold {
  const keep = w.Manifold.revolve(new w.CrossSection([outerProfileWithBehind(cut)]), segments);
  let out = solid.intersect(keep);
  const bore = boreProfile(cut);
  if (bore.length) out = out.subtract(w.Manifold.revolve(new w.CrossSection([bore]), segments));
  return out;
}

/** The outside the tool left, extended past both ends so it only trims (never adds) material. */
function outerProfileWithBehind(cut: Workpiece): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < cut.n; i++) if (solidAt(cut, i)) pts.push([cut.outer.r[i], (i + 0.5) * DZ]);
  const big = 1000;
  // behind the chuck face nothing was cut: keep everything there
  return [[0, -big], [big, -big], [big, 0], ...simplifyRun(pts), [0, cut.zEnd]];
}
function boreProfile(cut: Workpiece): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < cut.n; i++) if (solidAt(cut, i) && cut.inner.r[i] > 0) pts.push([cut.inner.r[i], (i + 0.5) * DZ]);
  if (!pts.length) return [];
  const s = simplifyRun(pts);
  return [[0, s[0][1]], ...s, [0, cut.zEnd + 1]];
}
/** Inspection on a solid: distance between the part's own axis and the bore's centre at z, and the bore Ø. */
export function boreAt(solid: Manifold, z: number): { cx: number; cy: number; dia: number } | null {
  const cs = solid.slice(z);
  const polys = cs.toPolygons();
  cs.delete();
  // the bore is the hole: the biggest contour wound the opposite way to the outside
  if (!polys.length) return null;
  const outside = polys.reduce((a, p) => (Math.abs(area(p)) > Math.abs(area(a)) ? p : a));
  const sOut = Math.sign(area(outside));
  let best: Pt[] | null = null;
  for (const p of polys) { if (Math.sign(area(p)) === -sOut && (!best || Math.abs(area(p)) > Math.abs(area(best)))) best = p; }
  if (!best) return null;
  // area centroid (vertex averages are biased where a boolean left the contour unevenly divided)
  let cx = 0, cy = 0, a2 = 0;
  for (let i = 0, j = best.length - 1; i < best.length; j = i++) {
    const [xj, yj] = best[j], [xi, yi] = best[i];
    const c = xj * yi - xi * yj;
    a2 += c; cx += (xj + xi) * c; cy += (yj + yi) * c;
  }
  cx /= 3 * a2; cy /= 3 * a2;
  const dia = 2 * Math.sqrt(Math.abs(area(best)) / Math.PI);
  return { cx, cy, dia };
}
const area = (p: Pt[]) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return -a / 2; };

/** Triangles for three.js: positions (xyz per vertex) and indices. */
export function meshOf(solid: Manifold): { positions: Float32Array; indices: Uint32Array; tris: number } {
  const m = solid.getMesh();
  const np = m.numProp;
  const positions = np === 3 ? m.vertProperties : new Float32Array((m.vertProperties.length / np) * 3).map((_, k) => m.vertProperties[Math.floor(k / 3) * np + (k % 3)]);
  return { positions, indices: m.triVerts, tris: m.triVerts.length / 3 };
}

/* ================= part history → solid, and what machines and instruments need from it ================= */


/** One lathe setting's cuts, applied to a solid already in the spindle frame. */
export function applyLatheCut(w: Wasm, solid: Manifold, cut: LatheCut, segments = 128): Manifold {
  const outerPts: Pt[] = [], innerPts: Pt[] = [];
  for (let i = 0; i < cut.n; i++) {
    const z = Math.min((i + 0.5) * DZ, cut.zEnd);
    if (z > cut.zEnd) break;
    outerPts.push([Math.max(cut.outer[i], 0), z]);
    innerPts.push([Math.max(cut.inner[i], 0), z]);
  }
  const big = 1000;
  const z0 = cut.z0 ?? 0;
  // keep what's inside the outside profile, between the work's ends (a faced or parted end trims the solid);
  // below z = 0 is the chuck end of the work: nothing was cut there
  const prof = simplifyRun(outerPts.filter(([, z]) => z >= z0));
  const keepPoly: Pt[] = z0 > 0 ? [[0, z0], ...prof, [0, cut.zEnd]] : [[0, -big], [big, -big], [big, 0], ...prof, [0, cut.zEnd]];
  const keep = w.Manifold.revolve(new w.CrossSection([keepPoly]), segments);
  let out = solid.intersect(keep);
  keep.delete();
  const bore = simplifyRun(innerPts.filter(([r]) => r > 1e-6));
  if (bore.length >= 2) {
    // the bore as it reaches the free end (and beyond, so the subtract cuts cleanly through the face)
    const hole = w.Manifold.revolve(new w.CrossSection([[[0, bore[0][1]], ...bore, [bore[bore.length - 1][0], big], [0, big]]]), segments);
    const o2 = out.subtract(hole); out.delete(); hole.delete(); out = o2;
  }
  return out;
}

const solidCache = new Map<string, Manifold>();
/** Rebuild a part's solid (own frame) from its history. Cached by content. */
export function buildSolid(w: Wasm, g: PartGeom, segments = 96): Manifold {
  const key = JSON.stringify(g);
  const hit = solidCache.get(key);
  if (hit) return hit;
  let s = g.profile ? w.Manifold.extrude(new w.CrossSection([g.profile]), g.profileLength ?? g.length) : w.Manifold.revolve(new w.CrossSection([g.base]), segments);
  for (const st of g.settings) {
    const m = s.transform(st.pose as Parameters<Manifold['transform']>[0]); s.delete();
    const cut = applyLatheCut(w, m, st.cut); m.delete();
    s = cut.transform((st.after ?? invertRigid(st.pose)) as Parameters<Manifold['transform']>[0]); cut.delete();
  }
  if (solidCache.size > 6) { const [k, v] = solidCache.entries().next().value as [string, Manifold]; v.delete(); solidCache.delete(k); }
  solidCache.set(key, s);
  return s;
}

/** Rays (spindle frame) for a solid already placed in the chuck. */
export function raysFromSolid(solid: Manifold, zEnd: number, nRays = 36, dz = 1): RayTable {
  const nz = Math.max(1, Math.ceil(zEnd / dz));
  const rin: number[] = new Array(nz * nRays).fill(0), rout: number[] = new Array(nz * nRays).fill(0), rmax: number[] = new Array(nz).fill(0);
  for (let iz = 0; iz < nz; iz++) {
    const cs = solid.slice(Math.min((iz + 0.5) * dz, zEnd - 1e-3));
    const polys = cs.toPolygons(); cs.delete();
    for (const p of polys) for (const [x, y] of p) rmax[iz] = Math.max(rmax[iz], Math.hypot(x, y));
    const axisIn = polys.length > 0 && pointInPolys(polys, [0, 0]);
    for (let k = 0; k < nRays; k++) {
      const th = (2 * Math.PI * k) / nRays, ux = Math.cos(th), uy = Math.sin(th);
      const ts: number[] = [];
      for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        // ray (t·u) against segment p[j]→p[i]
        const [ax, ay] = p[j], [bx, by] = p[i];
        const ex = bx - ax, ey = by - ay;
        const den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-12) continue;
        const t = (ax * ey - ay * ex) / den;
        const s = (ax * uy - ay * ux) / den;
        if (t > 0 && s >= 0 && s <= 1) ts.push(t);
      }
      ts.sort((a, b) => a - b);
      rout[iz * nRays + k] = ts.length ? ts[ts.length - 1] : 0;
      rin[iz * nRays + k] = axisIn || !ts.length ? 0 : ts[0];
    }
  }
  return { dz, nz, nRays, rin, rout, rmax };
}

/** The part's own-axis radius map (furthest material, nearest hole) — for views, labels and chucking. */
export function ownAxisMap(solid: Manifold, n: number, zEnd: number, step = 0.25): { outer: number[]; inner: number[] } {
  const outer = new Array(n).fill(0), inner = new Array(n).fill(0);
  let lastZ = -1, lo = 0, li = 0;
  for (let i = 0; i < n; i++) {
    const z = Math.min((i + 0.5) * DZ, zEnd - 1e-3);
    if (z - lastZ >= step || lastZ < 0) {
      const cs = solid.slice(z); const polys = cs.toPolygons(); cs.delete();
      let rMax = 0, rMin = Infinity;
      for (const p of polys) for (const [x, y] of p) { const r = Math.hypot(x, y); rMax = Math.max(rMax, r); rMin = Math.min(rMin, r); }
      lo = rMax; li = polys.length && !pointInPolys(polys, [0, 0]) ? rMin : 0; lastZ = z;
    }
    outer[i] = lo; inner[i] = li;
  }
  return { outer, inner };
}

/** A contour: its centre (area centroid), equivalent diameter, and its width across x and y (what calipers span). */
export interface Circleish { cx: number; cy: number; dia: number; width: number }
/** The outside contour and the bore at height z (part frame): centres (area centroids) and equivalent diameters. */
export function contoursAt(solid: Manifold, z: number): { outside: Circleish | null; bore: Circleish | null } {
  const cs = solid.slice(z); const polys = cs.toPolygons(); cs.delete();
  if (!polys.length) return { outside: null, bore: null };
  const outsideP = polys.reduce((a, p) => (Math.abs(area(p)) > Math.abs(area(a)) ? p : a));
  const sOut = Math.sign(area(outsideP));
  let boreP: Pt[] | null = null;
  for (const p of polys) if (Math.sign(area(p)) === -sOut && (!boreP || Math.abs(area(p)) > Math.abs(area(boreP)))) boreP = p;
  return { outside: circleOf(outsideP), bore: boreP ? circleOf(boreP) : null };
}
function circleOf(p: Pt[]): Circleish {
  let cx = 0, cy = 0, a2 = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xj, yj] = p[j], [xi, yi] = p[i];
    const c = xj * yi - xi * yj;
    a2 += c; cx += (xj + xi) * c; cy += (yj + yi) * c;
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { cx: cx / (3 * a2), cy: cy / (3 * a2), dia: 2 * Math.sqrt(Math.abs(a2 / 2) / Math.PI), width: ((x1 - x0) + (y1 - y0)) / 2 };
}

/**
 * The work as it sits in the chuck now, as triangles in the spindle frame (z along the lathe axis):
 * its history, posed in this chucking, with what this chucking has cut so far. Null for plain round work
 * (the radius map draws that).
 */
export function spindleFrameMesh(w: Wasm, st: LatheState): { positions: Float32Array; indices: Uint32Array; tris: number } | null {
  const ctx = settingFor(st); const wp = st.wp;
  if (!ctx || !wp) return null;
  const posed = buildSolid(w, ctx.prior).transform(ctx.pose as Parameters<Manifold['transform']>[0]);
  const now = st.cutInSetup ? applyLatheCut(w, posed, { n: wp.n, zEnd: wp.zEnd, outer: wp.outer.r.slice(0, wp.n), inner: wp.inner.r.slice(0, wp.n) }) : posed;
  const m = meshOf(now);
  if (now !== posed) now.delete();
  posed.delete();
  return m;
}
