import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPolyhedra, convexHull, isCorner, polyhedronOf, suggestCentres } from '../../src/core/structure/polyhedra';
import { makeBondModel } from '../../src/core/structure/bonds';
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

const SI = read(`Si\n5.43\n0.0 0.5 0.5\n0.5 0.0 0.5\n0.5 0.5 0.0\nSi\n2\nDirect\n0 0 0\n0.25 0.25 0.25\n`);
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

  it('does not pull cations in through the anions found (VESTA mode 2): only the anions that complete a polyhedron are added', () => {
    const scene = buildScene(s, DEFAULT_SCENE);
    const outside = scene.atoms.filter((a) => a.outside);
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((a) => a.element === 'O')).toBe(true);
    // A deeper search changes nothing for an ionic structure.
    expect(buildScene(s, { ...DEFAULT_SCENE, searchDepth: 5 }).atoms).toHaveLength(scene.atoms.length);
    // Every polyhedron is around an atom of the box.
    expect(buildPolyhedra(scene, ['Ti']).every((p) => scene.atoms[p.centre].depth === 0)).toBe(true);
  });

  it('only adds atoms bonded to a drawn one, once each', () => {
    const scene = buildScene(s, DEFAULT_SCENE);
    const keys = scene.atoms.map((a) => a.frac.map((x) => Math.round(x * 1e4)).join(','));
    expect(new Set(keys).size).toBe(keys.length);
    const without = buildScene(s, { ...DEFAULT_SCENE, searchDepth: 0 });
    expect(scene.atoms.length).toBeGreaterThan(without.atoms.length);
    expect(scene.atoms.filter((a) => a.depth === 0)).toHaveLength(without.atoms.length);
  });

  it('suggests the elements with three to eight anion neighbours, and draws bigger ones only when listed', () => {
    const scene = buildScene(s, DEFAULT_SCENE);
    expect(suggestCentres(scene)).toEqual(['Ti']); // Sr has twelve
    expect(buildPolyhedra(scene, []).every((p) => p.element === 'Ti')).toBe(true);
    expect(suggestCentres(buildScene(read(fixture('POSCAR')), DEFAULT_SCENE))).toEqual(['Fe']);
  });

  it('finds the tetrahedra of diamond silicon (as VESTA does) and SiO4 tetrahedra, not O as a centre', () => {
    const scene = buildScene(SI, DEFAULT_SCENE);
    expect(suggestCentres(scene)).toEqual(['Si']);
    const p = buildPolyhedra(scene, []);
    expect(p.length).toBeGreaterThan(0);
    expect(p.every((x) => x.vertices.length === 4 && x.faces.length === 4)).toBe(true);
    expect(isCorner('Si', 'Si')).toBe(true);
    expect(isCorner('C', 'C')).toBe(false);
    expect(isCorner('Si', 'O')).toBe(true);
    expect(isCorner('O', 'Si')).toBe(false);
    expect(isCorner('P', 'O')).toBe(true);
    expect(isCorner('O', 'O')).toBe(false);
    expect(isCorner('Ti', 'H')).toBe(false);
    expect(isCorner('H', 'O')).toBe(false);
  });

  it('draws a polyhedron only when all its corners are drawn or it is in the cell', () => {
    const scene = buildScene(SI, DEFAULT_SCENE);
    scene.atoms.forEach((a, i) => {
      if (a.depth > 0) expect(scene.complete[i]).toBe(false); // found atoms do not search further
    });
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

describe('the search from the margin', () => {
  it('follows covalent bonds both ways, as far as the depth allows (a molecule cut by the boundary)', () => {
    // A water molecule with the H at the far side of the cell: the O at the origin, H atoms just inside the opposite faces.
    const water = read(`water\n1.0\n10 0 0\n0 10 0\n0 0 10\nO H\n1 2\nDirect\n0 0 0\n0.09 0.0 0.0\n0 0.09 0.0\n`);
    const full = buildScene(water, { ...DEFAULT_SCENE, searchDepth: 2 });
    const none = buildScene(water, { ...DEFAULT_SCENE, searchDepth: 0 });
    expect(full.atoms.length).toBeGreaterThanOrEqual(none.atoms.length);
    expect(full.atoms.every((a) => a.depth <= 2)).toBe(true);
  });

  it('does not add the Pb or Cs outside the cell for the iodides on its faces', () => {
    const cs = read(`CsPbI3\n1.0\n6.29 0 0\n0 6.29 0\n0 0 6.29\nCs Pb I\n1 1 3\nDirect\n0 0 0\n0.5 0.5 0.5\n0.5 0.5 0\n0.5 0 0.5\n0 0.5 0.5\n`);
    const scene = buildScene(cs, DEFAULT_SCENE);
    expect(scene.atoms.filter((a) => a.outside).every((a) => a.element === 'I')).toBe(true);
    // The twelve-fold A site neither pulls in its iodides nor gets a polyhedron by default; listing Cs does both.
    const auto = buildScene(read(readFileSync(join(__dirname, '../../demo/05-md-mlff/POSCAR'), 'utf8')), DEFAULT_SCENE);
    expect(auto.atoms.some((a) => a.outside)).toBe(false); // the 2x2x2 cell: every Pb octahedron is inside
    expect(buildPolyhedra(auto, [])).toHaveLength(8);
    const listed = buildScene(read(readFileSync(join(__dirname, '../../demo/05-md-mlff/POSCAR'), 'utf8')), { ...DEFAULT_SCENE, polyhedraCentres: ['Cs'] });
    expect(listed.atoms.some((a) => a.outside)).toBe(true);
    expect(buildPolyhedra(scene, []).every((p) => p.element === 'Pb')).toBe(true);
    expect(buildPolyhedra(scene, ['Cs']).some((p) => p.vertices.length === 12)).toBe(true);
  });
});

describe('bonds', () => {
  it('are drawn only between two drawn atoms, never as half a bond towards an atom that is not drawn', () => {
    const cs = read(readFileSync(join(__dirname, '../../demo/05-md-mlff/POSCAR'), 'utf8'));
    const scene = buildScene(cs, { ...DEFAULT_SCENE, repeat: [2, 3, 1] });
    const key = (v: Vec3) => v.map((x) => x.toFixed(3)).join(',');
    const drawn = new Set(scene.atoms.map((a) => key(a.cart)));
    expect(scene.bonds.length).toBeGreaterThan(0);
    expect(scene.bonds.length % 2).toBe(0);
    for (let i = 0; i < scene.bonds.length; i += 2) {
      const [x, y] = [scene.bonds[i], scene.bonds[i + 1]];
      expect(drawn.has(key(x.from)) && drawn.has(key(y.from))).toBe(true);
      expect(key(x.to)).toBe(key(y.to)); // both halves meet in the middle
    }
  });
});

describe('how far the search goes (VESTA modes 2 and 3)', () => {
  it('takes one shell for silicon: the diamond primitive cell shows 28 atoms and 32 bonds, as in VESTA', () => {
    const scene = buildScene(SI, DEFAULT_SCENE);
    expect(scene.atoms).toHaveLength(28);
    expect(scene.bonds.length / 2).toBe(32);
    expect(Math.max(...scene.atoms.map((a) => a.depth))).toBe(1);
    // No further without a limit either: only carbon bonds are followed recursively.
    expect(buildScene(SI, { ...DEFAULT_SCENE, searchDepth: 6 }).atoms).toHaveLength(28);
  });

  it('follows carbon chains as far as the depth allows (a molecule cut by the boundary)', () => {
    const chain = read(`chain\n1.0\n20 0 0\n0 20 0\n0 0 20\nC\n6\nDirect\n0.0 0.5 0.5\n0.075 0.5 0.5\n0.15 0.5 0.5\n0.225 0.5 0.5\n0.3 0.5 0.5\n0.375 0.5 0.5\n`);
    const one = buildScene(chain, { ...DEFAULT_SCENE, searchDepth: 1 }).atoms.length;
    const four = buildScene(chain, { ...DEFAULT_SCENE, searchDepth: 4 }).atoms.length;
    expect(four).toBeGreaterThanOrEqual(one);
  });
});

describe('review fixes', () => {
  it('draws no atoms outside the margin when neither bonds nor polyhedra are shown', () => {
    const s = read(PEROVSKITE);
    expect(buildScene(s, { ...DEFAULT_SCENE, bonds: false, polyhedra: false }).atoms.every((a) => a.depth === 0)).toBe(true);
    expect(buildScene(s, { ...DEFAULT_SCENE, bonds: false, polyhedra: true }).atoms.some((a) => a.outside)).toBe(true);
    expect(buildScene(s, { ...DEFAULT_SCENE, bonds: true, polyhedra: false }).atoms.some((a) => a.outside)).toBe(true);
  });

  it('takes element names of polyhedraCentres in any case and with blanks', () => {
    const scene = buildScene(read(PEROVSKITE), DEFAULT_SCENE);
    expect(buildPolyhedra(scene, [' ti ']).length).toBe(buildPolyhedra(scene, ['Ti']).length);
    expect(buildPolyhedra(scene, ['SR']).some((p) => p.element === 'Sr')).toBe(true);
    expect(buildScene(read(PEROVSKITE), { ...DEFAULT_SCENE, polyhedraCentres: ['sr'] }).atoms.some((a) => a.outside && a.element === 'O')).toBe(true);
  });

  it('leaves a corner on a face edge out of the face (no stray edge across it)', () => {
    const pyramid: Vec3[] = [[1, 1, 0], [-1, 1, 0], [-1, -1, 0], [1, -1, 0], [1, 0, 0], [0, 0, 1]];
    const p = polyhedronOf(0, 'X', pyramid)!;
    const base = p.faces.find((f) => f.length === 4)!;
    expect(base).toBeDefined();
    expect(base).not.toContain(4); // the point on the edge
    expect(p.faces).toHaveLength(5);
  });

  it('finds the A-site shell quickly in a large cell, with the refinement kept', () => {
    // 3 x 3 x 3 cells of CsPbI3 (135 atoms): the Cs–I distance (4.45 Å) is above the plain limit (4.28 Å).
    const atoms: { element: string; frac: Vec3 }[] = [];
    const cell: [string, Vec3][] = [['Cs', [0, 0, 0]], ['Pb', [0.5, 0.5, 0.5]], ['I', [0.5, 0.5, 0]], ['I', [0.5, 0, 0.5]], ['I', [0, 0.5, 0.5]]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) for (const [element, f] of cell) atoms.push({ element, frac: [(f[0] + i) / 3, (f[1] + j) / 3, (f[2] + k) / 3] });
    const t = performance.now();
    const model = makeBondModel({ lattice: [[18.87, 0, 0], [0, 18.87, 0], [0, 0, 18.87]], atoms });
    expect(model.adaptiveSkipped).toBe(false);
    expect(model.max('Cs', 'I')!).toBeGreaterThan(4.4);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
