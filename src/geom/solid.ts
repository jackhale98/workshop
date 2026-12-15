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

export type Wasm = ManifoldToplevel;
type Pt = [number, number];

/**
 * The part's half-section (r, z) as one closed polygon: along the outside from the chuck end to the
 * free end, then back along the bore (or the axis). Runs of samples that change by less than `tol`
 * collapse to their end points first, so a turned diameter is two points, not two hundred.
 */
export function halfSection(wp: Workpiece, tol = 0.002): Pt[] {
  const outer: Pt[] = [], inner: Pt[] = [];
  for (let i = 0; i < wp.n; i++) {
    if (!solidAt(wp, i)) continue;
    const z = Math.min((i + 0.5) * DZ, wp.zEnd);
    outer.push([wp.outer.r[i], z]);
    inner.push([Math.max(wp.inner.r[i], 0), z]);
  }
  if (!outer.length) return [];
  const o = simplifyRun(outer, tol), n = simplifyRun(inner, tol);
  // flat faces at the chuck end (z = 0) and the free end
  return [[n[0][0], 0], [o[0][0], 0], ...o, [o[o.length - 1][0], wp.zEnd], [n[n.length - 1][0], wp.zEnd], ...n.reverse()];
}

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
function simplifyRun(pts: Pt[], tol = 0.002): Pt[] {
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
