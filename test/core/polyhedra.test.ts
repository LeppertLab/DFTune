import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPolyhedra, convexHull, polyhedronOf, suggestCentres } from '../../src/core/structure/polyhedra';
import { buildScene, DEFAULT_SCENE, readStructure, type ViewStructure } from '../../src/core/structure/view';
import type { Vec3 } from '../../src/core/poscar/parse';

const fixture = (name: string) => readFileSync(join(__dirname, '../fixtures', name), 'utf8');
function read(text: string): ViewStructure {
  const s = readStructure(text, 'poscar');
  if ('error' in s) throw new Error(s.error);
  return s;
}

const PEROVSKITE = `SrTiO3
1.0
3.905 0 0
0 3.905 0
0 0 3.905
Ti Sr O
1 1 3
Direct
0 0 0
0.5 0.5 0.5
0.5 0 0
0 0.5 0
0 0 0.5
`;

const octahedron: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const cube: Vec3[] = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) cube.push([x, y, z]);

describe('convexHull', () => {
  it('finds the faces of a tetrahedron, octahedron and cube', () => {
    expect(convexHull([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]])).toHaveLength(4);
    expect(convexHull(octahedron)).toHaveLength(8);
    const faces = convexHull(cube);
    expect(faces).toHaveLength(6); // squares, not twelve triangles
    expect(faces.every((f) => f.length === 4)).toBe(true);
  });

  it('gives one polygon for a flat set and none for a line', () => {
    const square: Vec3[] = [[1, 1, 0], [-1, 1, 0], [-1, -1, 0], [1, -1, 0]];
    expect(convexHull(square)).toHaveLength(1);
    expect(convexHull([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]])).toHaveLength(0);
  });

  it('ignores interior points', () => {
    const faces = convexHull([...cube, [0, 0, 0], [0.5, 0.2, 0.1]]);
    expect(faces).toHaveLength(6);
    expect(new Set(faces.flat()).size).toBe(8);
  });
});

describe('polyhedronOf', () => {
  it('satisfies Euler and has outward faces', () => {
    for (const corners of [octahedron, cube]) {
      const p = polyhedronOf(0, 'X', corners)!;
      expect(p.vertices.length - p.edges.length + p.faces.length).toBe(2);
      for (const f of p.faces) {
        const [a, b, c] = f.slice(0, 3).map((i) => p.vertices[i]);
        const n = [0, 1, 2].map((d) => (b[(d + 1) % 3] - a[(d + 1) % 3]) * (c[(d + 2) % 3] - a[(d + 2) % 3]) - (b[(d + 2) % 3] - a[(d + 2) % 3]) * (c[(d + 1) % 3] - a[(d + 1) % 3]));
        // The centre is at the origin: the face plane must have it on the inside.
        expect(n[0] * a[0] + n[1] * a[1] + n[2] * a[2]).toBeGreaterThan(0);
      }
    }
    expect(polyhedronOf(0, 'X', octahedron)!.triangles).toHaveLength(8);
    expect(polyhedronOf(0, 'X', cube)!.triangles).toHaveLength(12);
  });

  it('needs four to sixteen corners', () => {
    expect(polyhedronOf(0, 'X', octahedron.slice(0, 3))).toBeUndefined();
    expect(polyhedronOf(0, 'X', Array.from({ length: 17 }, (_, i) => [Math.cos(i), Math.sin(i), i % 3] as Vec3))).toBeUndefined();
  });
});

describe('polyhedra of a structure', () => {
  const s = read(PEROVSKITE);

  it('closes the octahedron across the cell boundary', () => {
    const scene = buildScene(s, DEFAULT_SCENE);
    const ti = buildPolyhedra(scene, new Set(['Ti']));
    // Ti sits on all eight corners of the cell: each drawn copy has its own octahedron.
    expect(ti).toHaveLength(8);
    for (const p of ti) {
      expect(p.vertices).toHaveLength(6);
      expect(p.faces).toHaveLength(8);
      expect(p.edges).toHaveLength(12);
    }
    // Three of the six O lie outside the cell, and are drawn.
    expect(scene.atoms.filter((a) => a.outside).length).toBeGreaterThanOrEqual(3);
  });

  it('gets the same polyhedron without drawing the outside atoms, which then are missing from the scene', () => {
    const scene = buildScene(s, { ...DEFAULT_SCENE, complete: false, neighbours: true });
    expect(scene.atoms.some((a) => a.outside)).toBe(false);
    expect(buildPolyhedra(scene, new Set(['Ti']))[0].vertices).toHaveLength(6);
  });

  it('finds the cuboctahedron around Sr', () => {
    const sr = buildPolyhedra(buildScene(s, DEFAULT_SCENE), new Set(['Sr']));
    expect(sr).toHaveLength(1);
    expect(sr[0].vertices).toHaveLength(12);
    expect(sr[0].faces).toHaveLength(14);
  });

  it('only adds atoms that are bonded to a drawn one, once each', () => {
    const scene = buildScene(s, DEFAULT_SCENE);
    const keys = scene.atoms.map((a) => a.frac.map((x) => Math.round(x * 1e4)).join(','));
    expect(new Set(keys).size).toBe(keys.length);
    const without = buildScene(s, { ...DEFAULT_SCENE, complete: false });
    expect(scene.atoms.length).toBeGreaterThan(without.atoms.length);
    expect(scene.atoms.filter((a) => !a.outside)).toHaveLength(without.atoms.length);
  });

  it('suggests metals with four or more non-metal neighbours', () => {
    expect(suggestCentres(buildScene(s, DEFAULT_SCENE))).toEqual(['Ti', 'Sr']);
    expect(suggestCentres(buildScene(read(fixture('POSCAR')), DEFAULT_SCENE))).toEqual(['Fe']);
  });

  it('draws no polyhedron for a tetrahedral non-metal only when asked', () => {
    const si = read(`Si\n1.0\n0 2.715 2.715\n2.715 0 2.715\n2.715 2.715 0\nSi\n2\nDirect\n0 0 0\n0.25 0.25 0.25\n`);
    const scene = buildScene(si, DEFAULT_SCENE);
    expect(suggestCentres(scene)).toEqual([]);
    // Same element on both sides: Si–Si corners are left out of a Si polyhedron.
    expect(buildPolyhedra(scene, new Set(['Si']))).toEqual([]);
  });
});
