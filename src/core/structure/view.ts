// What the structure viewer draws: the atoms of a POSCAR/CONTCAR or pw.x input, their periodic
// images in a supercell and out to a margin around it, the atoms bonded to those (searched outwards from the
// margin), and bonds guessed from covalent radii.

import { elementOf } from '../poscar/elements';
import { cross, det, norm, parsePoscar, type Vec3 } from '../poscar/parse';
import { parseQe } from '../qe/parse';
import { qeCell, qeStructure } from '../qe/structure';
import { cardsOf } from '../qe/tags';
import { unquote } from '../qe/values';
import { AUTO_MAX_CORNERS, elementKey, bondable, DEFAULT_BOND_SETTINGS, isCorner, isNonMetal, makeBondModel, searchFollows, type BondSettings } from './bonds';

type Cell3 = [Vec3, Vec3, Vec3];

export type StructureFormat = 'poscar' | 'qe';

export interface ViewAtom {
  /** Element symbol, or the label when it names no element. */
  element: string;
  /** Species name as written in the file ("Fe_pv", "Fe1"). */
  label: string;
  /** Fractional coordinates as written. */
  frac: Vec3;
  /** Offsets of the atom's line in the file. */
  start: number;
  end: number;
}

export interface ViewStructure {
  title: string;
  /** Lattice vectors in Å, as rows. */
  lattice: Cell3;
  volume: number;
  atoms: ViewAtom[];
  /** Frames of one trajectory share this object: the bond model (cut-offs) is made once from the first of them. */
  shared?: object;
}

/**
 * The structure in a file, or why it cannot be shown. `speciesHint` names the species of a VASP 4
 * POSCAR, which has none of its own (from the POTCAR next to it).
 */
export function readStructure(text: string, format: StructureFormat, speciesHint?: string[]): ViewStructure | { error: string } {
  return format === 'qe' ? readQe(text) : readPoscarStructure(text, speciesHint);
}

function readPoscarStructure(text: string, speciesHint?: string[]): ViewStructure | { error: string } {
  const doc = parsePoscar(text, { distances: false });
  const s = doc.structure;
  if (!s) {
    const problem = doc.diagnostics.find((d) => d.severity === 'error');
    return { error: problem ? `The POSCAR cannot be read: ${problem.message}` : 'The POSCAR cannot be read.' };
  }
  const names = s.species ?? (speciesHint?.length === s.counts.length ? speciesHint : undefined);
  const atoms: ViewAtom[] = [];
  let k = 0;
  s.counts.forEach((count, species) => {
    const name = names?.[species];
    const label = name ?? `Species ${species + 1}`;
    for (let j = 0; j < count; j++, k++) {
      const line = s.atomLines[k];
      atoms.push({ element: (name && elementOf(name)) || label, label, frac: s.frac[k], start: line.start, end: line.end });
    }
  });
  return { title: doc.header?.comment ?? '', lattice: s.lattice, volume: s.volume, atoms };
}

function readQe(text: string): ViewStructure | { error: string } {
  const doc = parseQe(text, { cards: cardsOf('pw') });
  const s = qeStructure(doc);
  if (!s) {
    if (!doc.namelists.some((n) => n.name === 'SYSTEM')) return { error: 'This input has no crystal structure: only pw.x inputs (with &SYSTEM) have one.' };
    const cell = qeCell(doc);
    if (cell && 'error' in cell) return { error: `The cell cannot be built: ${cell.error}.` };
    return { error: 'The structure cannot be read: it needs ibrav (with celldm or A, or CELL_PARAMETERS) and ATOMIC_POSITIONS in alat, bohr, angstrom or crystal units.' };
  }
  // Labels like "Fe1" name their element; otherwise the pseudopotential file usually does.
  const pseudo = new Map<string, string>();
  for (const l of doc.cards.find((c) => c.name === 'ATOMIC_SPECIES')?.lines ?? []) {
    if (l.tokens.length >= 3) pseudo.set(unquote(l.tokens[0].text), unquote(l.tokens[2].text));
  }
  const atoms = s.labels.map((label, i) => {
    const file = pseudo.get(label)?.split(/[\\/]/).pop();
    const element = elementOf(label) ?? (file ? elementOf(file) : undefined) ?? label;
    return { element, label, frac: s.frac[i], start: s.spans[i].start, end: s.spans[i].end };
  });
  const title = doc.namelists.find((n) => n.name === 'CONTROL') ? (text.match(/\bprefix\s*=\s*['"]([^'"]*)['"]/i)?.[1] ?? '') : '';
  return { title, lattice: s.lattice, volume: s.volume, atoms };
}

/** How the viewer is set up (the `dftune.viewer.*` settings), and the defaults. */
export interface ViewerSettings extends BondSettings {
  /** Draw the bonds. */
  bonds: boolean;
  /** Draw the outline of the (super)cell. */
  unitCell: boolean;
  /** Multiplies the drawn atom radius (half the covalent radius). */
  atomSize: number;
  /** Draw coordination polyhedra. */
  polyhedra: boolean;
  /** Elements that get a polyhedron; empty chooses them (metals and other cations with at least 3 anion neighbours). */
  polyhedraCentres: string[];
  polyhedraOpacity: number;
  /** Å beyond each face of the cell (inclusive) within which atoms start the search for bonded atoms outside it. */
  searchMargin: number;
  /** Shells of bonded atoms added beyond those: each shell is the atoms bonded to the one before. */
  searchDepth: number;
  /** Trajectories: frames shown per second while playing, and how many frames each step skips. */
  playbackFps: number;
  playbackStride: number;
  /** How far the structure turns for a mouse movement (the speed of the trackball). */
  rotateSpeed: number;
}

export const DEFAULT_VIEWER_SETTINGS: ViewerSettings = {
  ...DEFAULT_BOND_SETTINGS,
  bonds: true,
  unitCell: true,
  atomSize: 1,
  polyhedra: false,
  polyhedraCentres: [],
  polyhedraOpacity: 0.45,
  searchMargin: 0,
  searchDepth: 4,
  playbackFps: 15,
  playbackStride: 1,
  rotateSpeed: 3,
};

export interface SceneOptions extends BondSettings {
  /** Supercell repetitions along a, b, c (≥ 1). */
  repeat: Vec3;
  bonds: boolean;
  /** Å beyond each face of the (super)cell; atoms inside the margin (inclusive) start the search. */
  searchMargin: number;
  /** Shells of bonded atoms searched beyond the starting atoms (0 draws only the starting atoms). */
  searchDepth: number;
  /** Elements whose atoms always start a search for their anions; others only do so with at most 8 of them. */
  polyhedraCentres?: string[];
  /** Polyhedra are drawn (default true): without them and without bonds nothing is searched beyond the margin. */
  polyhedra?: boolean;
}

export const DEFAULT_SCENE: SceneOptions = { repeat: [1, 1, 1], bonds: true, searchMargin: 0, searchDepth: 4, ...DEFAULT_BOND_SETTINGS };

export interface SceneAtom {
  /** Index into ViewStructure.atoms. */
  atom: number;
  element: string;
  /** Fractional coordinates of this copy, in units of the unit cell. */
  frac: Vec3;
  cart: Vec3;
  /** A periodic image rather than the atom itself. */
  image: boolean;
  /** 0 for the atoms inside the cell and its margin; n when found n bonds further out. */
  depth: number;
  /** Added by the search for bonded atoms: it lies outside the cell and its margin. */
  outside: boolean;
  /** Whole cells from the atom's own position (wrapped into the cell) to this copy; `frac` = wrapped fractional + `shift`. */
  shift: Vec3;
}

/** A bonded neighbour of a drawn atom (Å). */
export interface Neighbour {
  element: string;
  cart: Vec3;
  /** Index into ViewStructure.atoms and the image shift (as in SceneAtom), which name the neighbour across frames. */
  atom: number;
  shift: Vec3;
}

/** Half a bond, drawn in the colour of the atom it starts at. */
export interface HalfBond {
  from: Vec3;
  to: Vec3;
  element: string;
}

export interface Scene {
  atoms: SceneAtom[];
  bonds: HalfBond[];
  /** The bonded neighbours of each drawn atom (same order as `atoms`). */
  neighbours: Neighbour[][];
  /** For each drawn atom: whether all its bonded neighbours are drawn too (an atom of the cell and margin always counts as whole for a polyhedron). */
  complete: boolean[];
  /** The two drawn atoms (indices into `atoms`) of each bond, in the order of the half-bond pairs of `bonds`. */
  pairs: [number, number][];
  /** Bonds are left out above this many atoms. */
  bondsSkipped: boolean;
  /** The search for bonded atoms stopped early (too many atoms or candidates). */
  searchLimited: boolean;
}

/** The scene is not searched beyond this many drawn atoms (the search would stall the view). */
export const MAX_BOND_ATOMS = 20000;
/** Candidate images held for the neighbour search; the depth is cut down to stay under this. */
const MAX_CANDIDATES = 600000;

/** Atoms within this fraction of a cell face count as on it. */
const FACE_EPS = 1e-4;

export const toCart = (f: Vec3, L: Cell3): Vec3 => [0, 1, 2].map((j) => f[0] * L[0][j] + f[1] * L[1][j] + f[2] * L[2][j]) as Vec3;

/** Into [0, 1), with values just below 1 taken as 0. */
export function wrap(x: number): number {
  const w = x - Math.floor(x);
  return w > 1 - FACE_EPS ? 0 : w;
}

const keyOf = (f: Vec3) => f.map((x) => Math.round(x * 1e4)).join(',');

const models = new WeakMap<ViewStructure, { key: string; model: ReturnType<typeof makeBondModel> }>();

/** The bond model of a structure under the settings, kept while neither changes (it is the costly part of a rebuild). */
function bondModelOf(s: ViewStructure, o: BondSettings) {
  const key = JSON.stringify([o.bondTolerance, o.bondLengths, o.adaptiveBonds]);
  const owner = (s.shared ?? s) as ViewStructure;
  const hit = models.get(owner);
  if (hit?.key === key) return hit.model;
  const model = makeBondModel(s, o);
  models.set(owner, { key, model });
  return model;
}

export function buildScene(s: ViewStructure, options: SceneOptions = DEFAULT_SCENE): Scene {
  const L = s.lattice;
  const R = options.repeat.map((r) => Math.max(1, Math.floor(r))) as Vec3;
  const volume = Math.abs(det(L));
  const widths = [cross(L[1], L[2]), cross(L[2], L[0]), cross(L[0], L[1])].map((v) => volume / norm(v));
  // The search box in fractional units of the unit cell: the supercell and the margin around it, inclusive.
  const margin = widths.map((w) => Math.max(0, options.searchMargin) / w);
  const lo = margin.map((m) => -m - FACE_EPS);
  const hi = margin.map((m, d) => R[d] + m + FACE_EPS);

  const atoms: SceneAtom[] = [];
  const byKey = new Map<string, number>();
  const add = (atom: number, frac: Vec3, image: boolean, depth: number, shift: Vec3) => {
    const key = keyOf(frac);
    if (byKey.has(key)) return;
    byKey.set(key, atoms.length);
    atoms.push({ atom, element: s.atoms[atom].element, frac, cart: toCart(frac, L), image, depth, outside: depth > 0, shift });
  };
  const base = s.atoms.map((a) => a.frac.map(wrap) as Vec3);
  base.forEach((f, atom) => {
    const range = [0, 1, 2].map((d) => [Math.ceil(lo[d] - f[d]), Math.floor(hi[d] - f[d])]);
    for (let i = range[0][0]; i <= range[0][1]; i++)
      for (let j = range[1][0]; j <= range[1][1]; j++)
        for (let k = range[2][0]; k <= range[2][1]; k++) add(atom, [f[0] + i, f[1] + j, f[2] + k], i !== 0 || j !== 0 || k !== 0, 0, [i, j, k]);
  });
  const scene: Scene = { atoms, bonds: [], pairs: [], neighbours: [], complete: [], bondsSkipped: false, searchLimited: false };
  if (atoms.length === 0) return scene;
  if (atoms.length > MAX_BOND_ATOMS) return { ...scene, bondsSkipped: true };

  const model = bondModelOf(s, options);
  if (model.adaptiveSkipped) scene.searchLimited = true;
  // Depth that the candidate images allow: each shell needs another cut-off of images around the box.
  // Atoms outside the cell are only drawn to complete bonds or polyhedra: with neither, there is nothing for them to join.
  let depth = options.bonds || options.polyhedra !== false ? Math.max(0, Math.floor(options.searchDepth)) : 0;
  const candidates = (d: number) => {
    const pad = widths.map((w) => Math.ceil(((d + 1) * model.maxCut) / w));
    return s.atoms.length * [0, 1, 2].reduce((n, k) => n * (R[k] + 2 * margin[k] + 2 * pad[k] + 1), 1);
  };
  while (depth > 0 && candidates(depth) > MAX_CANDIDATES) {
    depth--;
    scene.searchLimited = true;
  }
  if (candidates(depth) > MAX_CANDIDATES) return { ...scene, bondsSkipped: true, searchLimited: true };

  const found = (() => {
    const pad = widths.map((w) => Math.ceil(((depth + 1) * model.maxCut) / w));
    const cell = model.maxCut;
    const grid = new Map<string, Candidate[]>();
    const gkey = (c: Vec3) => c.map((x) => Math.floor(x / cell)).join(',');
    base.forEach((f, atom) => {
      for (let i = Math.floor(lo[0]) - pad[0]; i <= Math.ceil(hi[0]) + pad[0]; i++)
        for (let j = Math.floor(lo[1]) - pad[1]; j <= Math.ceil(hi[1]) + pad[1]; j++)
          for (let k = Math.floor(lo[2]) - pad[2]; k <= Math.ceil(hi[2]) + pad[2]; k++) {
            const frac: Vec3 = [f[0] + i, f[1] + j, f[2] + k];
            const cart = toCart(frac, L);
            const key = gkey(cart);
            let bucket = grid.get(key);
            if (!bucket) grid.set(key, (bucket = []));
            bucket.push({ atom, frac, cart, shift: [i, j, k] });
          }
    });
    return (p: SceneAtom): Found[] => {
      const out: Found[] = [];
      const g = p.cart.map((x) => Math.floor(x / cell));
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++)
            for (const q of grid.get(`${g[0] + dx},${g[1] + dy},${g[2] + dz}`) ?? []) {
              const element = s.atoms[q.atom].element;
              const limit = model.max(p.element, element);
              if (limit === undefined) continue;
              const d = norm([q.cart[0] - p.cart[0], q.cart[1] - p.cart[1], q.cart[2] - p.cart[2]]);
              if (d >= 0.1 && d < limit) out.push({ atom: q.atom, frac: q.frac, cart: q.cart, element, shift: q.shift });
            }
      return out;
    };
  })();

  // Breadth first: the neighbours of every atom (starting atoms first), adding the ones not drawn yet up to `depth`.
  const listed = new Set((options.polyhedraCentres ?? []).map(elementKey));
  const lists: Found[][] = [];
  for (let i = 0; i < atoms.length; i++) {
    const list = found(atoms[i]);
    lists.push(list);
    if (atoms[i].depth >= depth) continue;
    // A cation with many anions around it (the A site of a perovskite) does not pull them all in: they would bury the picture.
    const el = atoms[i].element;
    const crowded = !listed.has(el) && list.filter((n) => isCorner(el, n.element)).length > AUTO_MAX_CORNERS;
    for (const n of list) {
      if (!searchFollows(el, n.element, atoms[i].depth) || (crowded && isCorner(el, n.element))) continue;
      if (atoms.length >= MAX_BOND_ATOMS) {
        scene.searchLimited = true;
        break;
      }
      add(n.atom, n.frac, true, atoms[i].depth + 1, n.shift);
    }
  }
  // The atoms added last were found without a neighbour search of their own; they have a list too (the loop reached them).
  scene.complete = lists.map((list) => list.every((n) => byKey.has(keyOf(n.frac))));
  scene.neighbours = lists.map((list) => list.map((n) => ({ element: n.element, cart: n.cart, atom: n.atom, shift: n.shift })));
  if (options.bonds) {
    const seen = new Set<string>();
    lists.forEach((list, pi) => {
      const p = atoms[pi];
      for (const n of list) {
        const qi = byKey.get(keyOf(n.frac));
        const mid: Vec3 = [(p.cart[0] + n.cart[0]) / 2, (p.cart[1] + n.cart[1]) / 2, (p.cart[2] + n.cart[2]) / 2];
        // A bond to an atom that is not drawn is not drawn at all: half a bond would end in nothing.
        if (qi === undefined) continue;
        const pair = pi < qi ? `${pi},${qi}` : `${qi},${pi}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        scene.bonds.push({ from: p.cart, to: mid, element: p.element }, { from: atoms[qi].cart, to: mid, element: n.element });
        scene.pairs.push([pi, qi]);
      }
    });
  }
  return scene;
}

interface Candidate {
  atom: number;
  frac: Vec3;
  cart: Vec3;
  shift: Vec3;
}

interface Found extends Neighbour {
  atom: number;
  frac: Vec3;
}

/** Element counts in order of first appearance, e.g. "Fe6 O8". */
export function composition(s: ViewStructure): { element: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const a of s.atoms) counts.set(a.element, (counts.get(a.element) ?? 0) + 1);
  return [...counts].map(([element, count]) => ({ element, count }));
}

export { bondable, isNonMetal };
