import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPolyhedra, convexHull, isCorner, polyhedronOf, suggestCentres } from '../../src/core/structure/polyhedra';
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

  it('needs three to sixteen corners', () => {
    expect(polyhedronOf(0, 'X', octahedron.slice(0, 2))).toBeUndefined();
    expect(polyhedronOf(0, 'X', octahedron.slice(0, 3))!.faces).toHaveLength(1); // a flat triangle, as for CO3
    expect(polyhedronOf(0, 'X', Array.from({ length: 17 }, (_, i) => [Math.cos(i), Math.sin(i), i % 3] as Vec3))).toBeUndefined();
  });
});

describe('polyhedra of a structure', () => {
  const s = read(PEROVSKITE);
  const own = (scene: ReturnType<typeof buildScene>, centres: string[]) => buildPolyhedra(scene, centres).filter((p) => scene.atoms[p.centre].depth === 0);

  it('closes the octahedron across the cell boundary', () => {
    const scene = buildScene(s, DEFAULT_SCENE);
    // Ti sits on all eight corners of the cell: each drawn copy has its own octahedron.
    const ti = own(scene, ['Ti']);
    expect(ti).toHaveLength(8);
    for (const p of ti) {
      expect(p.vertices).toHaveLength(6);
      expect(p.faces).toHaveLength(8);
      expect(p.edges).toHaveLength(12);
    }
    // The O at the far faces are drawn as well, and so are atoms found from them.
    expect(scene.atoms.some((a) => a.depth === 1)).toBe(true);
  });

  it('a depth of 0 draws only the atoms in the margin, and the polyhedra are still whole', () => {
    const scene = buildScene(s, { ...DEFAULT_SCENE, searchDepth: 0 });
    expect(scene.atoms.every((a) => a.depth === 0)).toBe(true);
    expect(buildPolyhedra(scene, ['Ti'])[0].vertices).toHaveLength(6);
  });

  it('finds the cuboctahedron around Sr', () => {
    const sr = own(buildScene(s, DEFAULT_SCENE), ['Sr']);
    expect(sr).toHaveLength(1);
    expect(sr[0].vertices).toHaveLength(12);
    expect(sr[0].faces).toHaveLength(14);
  });

  it('draws polyhedra around the atoms found by the search while their shell is drawn', () => {
    const two = buildScene(s, { ...DEFAULT_SCENE, searchDepth: 2 });
    const three = buildScene(s, { ...DEFAULT_SCENE, searchDepth: 3 });
    // Depth 2: only atoms in the box have their shell drawn (the Ti found from the face O are at depth 2).
    expect(buildPolyhedra(two, ['Ti']).every((p) => two.atoms[p.centre].depth === 0)).toBe(true);
    // Depth 3: those Ti have their shell drawn too.
    expect(buildPolyhedra(three, ['Ti']).length).toBeGreaterThan(buildPolyhedra(two, ['Ti']).length);
  });

  it('only adds atoms bonded to a drawn one, once each', () => {
    const scene = buildScene(s, DEFAULT_SCENE);
    const keys = scene.atoms.map((a) => a.frac.map((x) => Math.round(x * 1e4)).join(','));
    expect(new Set(keys).size).toBe(keys.length);
    const without = buildScene(s, { ...DEFAULT_SCENE, searchDepth: 0 });
    expect(scene.atoms.length).toBeGreaterThan(without.atoms.length);
    expect(scene.atoms.filter((a) => a.depth === 0)).toHaveLength(without.atoms.length);
  });

  it('suggests the elements with three or more anion neighbours', () => {
    expect(suggestCentres(buildScene(s, DEFAULT_SCENE))).toEqual(['Ti', 'Sr']);
    expect(suggestCentres(buildScene(read(fixture('POSCAR')), DEFAULT_SCENE))).toEqual(['Fe']);
  });

  it('finds SiO4 tetrahedra and no polyhedra in elemental silicon', () => {
    const si = read(`Si\n1.0\n0 2.715 2.715\n2.715 0 2.715\n2.715 2.715 0\nSi\n2\nDirect\n0 0 0\n0.25 0.25 0.25\n`);
    const scene = buildScene(si, DEFAULT_SCENE);
    expect(suggestCentres(scene)).toEqual([]);
    expect(buildPolyhedra(scene, ['Si'])).toEqual([]);
    expect(isCorner('Si', 'O')).toBe(true);
    expect(isCorner('O', 'Si')).toBe(false);
    expect(isCorner('P', 'O')).toBe(true);
    expect(isCorner('O', 'O')).toBe(false);
    expect(isCorner('Ti', 'H')).toBe(false);
    expect(isCorner('H', 'O')).toBe(false);
  });
});

describe('the bond model', () => {
  it('lets single pairs be set or switched off', () => {
    const s = read(PEROVSKITE);
    const off = buildScene(s, { ...DEFAULT_SCENE, bondLengths: { 'ti-o': false } });
    expect(buildPolyhedra(off, ['Ti'])).toEqual([]);
    const long = buildScene(s, { ...DEFAULT_SCENE, bondLengths: { 'O-Ti': 1.5 } });
    expect(buildPolyhedra(long, ['Ti'])).toEqual([]); // the real Ti–O distance is 1.95 Å
  });

  it('gives a halide perovskite A site its twelve halides although Cs–I is above the radius limit', () => {
    const cs = read(`CsPbI3\n1.0\n6.29 0 0\n0 6.29 0\n0 0 6.29\nCs Pb I\n1 1 3\nDirect\n0 0 0\n0.5 0.5 0.5\n0.5 0.5 0\n0.5 0 0.5\n0 0.5 0.5\n`);
    const withIt = buildScene(cs, DEFAULT_SCENE);
    const a = buildPolyhedra(withIt, ['Cs']).filter((p) => withIt.atoms[p.centre].depth === 0);
    expect(a.length).toBeGreaterThan(0);
    expect(a[0].vertices).toHaveLength(12);
    const without = buildScene(cs, { ...DEFAULT_SCENE, adaptiveBonds: false });
    expect(buildPolyhedra(without, ['Cs'])).toEqual([]);
  });
});
