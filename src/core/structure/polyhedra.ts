// Coordination polyhedra: the convex hull of the atoms bonded to a centre.
//
// The neighbours come from the scene (`buildScene` finds them with the same bond criterion as the bonds
// that are drawn, across the cell boundary), so a polyhedron at the boundary is whole.

import { cross, norm, type Vec3 } from '../poscar/parse';
import type { Scene } from './view';

export interface Polyhedron {
  /** Index into `scene.atoms` of the centre. */
  centre: number;
  element: string;
  /** Corners (Å). */
  vertices: Vec3[];
  /** Faces as corner indices, counter-clockwise seen from outside (a flat set of corners gives one face). */
  faces: number[][];
  /** The same faces as triangles, for drawing. */
  triangles: [number, number, number][];
  /** Edges between corners, each once. */
  edges: [number, number][];
}

/** Fewest and most corners of a polyhedron (three corners make a flat triangle, as for a carbonate). */
export const MIN_VERTICES = 3;
export const MAX_VERTICES = 16;
const EPS = 1e-4;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The faces of the convex hull of some points, each as the corners on one plane in order around it.
 * A point set that is flat gives its one polygon; fewer than three points that do not lie on a line give none.
 */
export function convexHull(points: Vec3[]): number[][] {
  const n = points.length;
  const found = new Map<string, number[]>();
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        let normal = cross(sub(points[j], points[i]), sub(points[k], points[i]));
        const len = norm(normal);
        if (len < EPS) continue;
        normal = normal.map((x) => x / len) as Vec3;
        const offset = dot(normal, points[i]);
        let above = false;
        let below = false;
        const on: number[] = [];
        for (let m = 0; m < n; m++) {
          const side = dot(normal, points[m]) - offset;
          if (side > EPS) above = true;
          else if (side < -EPS) below = true;
          else on.push(m);
        }
        if (above && below) continue; // not a face of the hull
        const key = on.join(',');
        if (found.has(key)) continue;
        // Make the normal point away from the points (all of them are on the negative side).
        const outward: Vec3 = above ? (normal.map((x) => -x) as Vec3) : normal;
        found.set(key, orderAround(points, on, outward));
      }
  return [...found.values()];
}

/** The indices in counter-clockwise order seen from the side the normal points to. */
function orderAround(points: Vec3[], index: number[], normal: Vec3): number[] {
  const c: Vec3 = [0, 0, 0];
  for (const i of index) for (let d = 0; d < 3; d++) c[d] += points[i][d] / index.length;
  let u = sub(points[index[0]], c);
  const lu = norm(u);
  u = lu > EPS ? (u.map((x) => x / lu) as Vec3) : cross(normal, [1, 0, 0]);
  const v = cross(normal, u);
  const angle = (i: number) => {
    const r = sub(points[i], c);
    return Math.atan2(dot(r, v), dot(r, u));
  };
  return [...index].sort((a, b) => angle(a) - angle(b));
}

/** The polyhedron of one centre and its bonded neighbours, or none when there are too few or too many corners. */
export function polyhedronOf(centre: number, element: string, corners: Vec3[]): Polyhedron | undefined {
  if (corners.length < MIN_VERTICES || corners.length > MAX_VERTICES) return undefined;
  const faces = convexHull(corners);
  if (!faces.length) return undefined;
  const triangles: [number, number, number][] = [];
  const edges = new Map<string, [number, number]>();
  for (const f of faces) {
    for (let i = 1; i + 1 < f.length; i++) triangles.push([f[0], f[i], f[i + 1]]);
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      if (a !== b) edges.set(a < b ? `${a},${b}` : `${b},${a}`, a < b ? [a, b] : [b, a]);
    }
  }
  return { centre, element, vertices: corners, faces, triangles, edges: [...edges.values()] };
}

/**
 * The elements that can be the corners of a polyhedron, with their Pauling electronegativity: an atom is the centre
 * of a polyhedron of these only when it is less electronegative (so S is the centre of SO₄ and not of a sulfide's
 * metal, and P of PO₄). Hydrogen is neither.
 */
const ANIONS: Record<string, number> = { F: 3.98, O: 3.44, Cl: 3.16, N: 3.04, Br: 2.96, I: 2.66, S: 2.58, C: 2.55, Se: 2.55, P: 2.19, As: 2.18, Te: 2.1 };

/** Whether `ligand` is a corner of a polyhedron around `centre`. */
export function isCorner(centre: string, ligand: string): boolean {
  const l = ANIONS[ligand];
  if (l === undefined || centre === 'H' || centre === 'D') return false;
  const c = ANIONS[centre];
  return c === undefined || c < l;
}

/**
 * Polyhedra for the drawn atoms whose whole first shell is known (the atoms inside the cell and its margin, and the
 * shells of the search that come before the last) and whose element is one of `centres` (empty: any element that
 * suggestCentres names). The corners are the bonded neighbours that are anions to it, among them the ones across
 * the boundary.
 */
export function buildPolyhedra(scene: Scene, centres: readonly string[] = []): Polyhedron[] {
  const wanted = new Set(centres.length ? centres : suggestCentres(scene));
  const out: Polyhedron[] = [];
  scene.atoms.forEach((a, i) => {
    if (a.depth > scene.completeDepth || !wanted.has(a.element)) return;
    const corners = (scene.neighbours[i] ?? []).filter((n) => isCorner(a.element, n.element)).map((n) => n.cart);
    const p = polyhedronOf(i, a.element, corners);
    if (p) out.push(p);
  });
  return out;
}

/** The elements worth a polyhedron: those with at least three anion neighbours somewhere, in order of appearance. */
export function suggestCentres(scene: Scene): string[] {
  const out: string[] = [];
  scene.atoms.forEach((a, i) => {
    if (a.depth > scene.completeDepth || out.includes(a.element)) return;
    if ((scene.neighbours[i] ?? []).filter((n) => isCorner(a.element, n.element)).length >= MIN_VERTICES) out.push(a.element);
  });
  return out;
}
