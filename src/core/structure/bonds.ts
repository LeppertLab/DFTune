// Which pairs of atoms are bonded, and how long a bond may be.
//
// The default rule is the one most crystal viewers use: covalent radii (Cordero) plus a tolerance, and a bond needs a
// non-metal. Single pairs can be overridden (`"Ti-O": 2.4`, or `false` for no bond). One refinement beyond the rule: a
// metal that the rule leaves with no non-metal neighbour at all (the A site of a halide perovskite, whose Cs–I
// distance is a little over the limit) takes the nearest shell of the non-metals within 20 % of the limit.

import { cross, det, norm, type Vec3 } from '../poscar/parse';
import { covalentRadius } from './elementData';

/** Non-metals and metalloids: a bond needs at least one of these (no metal–metal bonds, as in most crystal viewers). */
const NONMETALS = new Set('H He B C N O F Ne Si P S Cl Ar Ge As Se Br Kr Sb Te I Xe At Rn'.split(' '));

export const isNonMetal = (element: string): boolean => NONMETALS.has(element);

/** Whether two elements can be bonded by the default rule. */
export function bondable(a: string, b: string): boolean {
  return NONMETALS.has(a) || NONMETALS.has(b);
}

/**
 * The elements that can be the corners of a polyhedron, with their Pauling electronegativity: an atom is the centre
 * of a polyhedron of these only when it is less electronegative (so S is the centre of SO₄ and not of a sulfide's
 * metal, and P of PO₄). Hydrogen is neither.
 */
const ANIONS: Record<string, number> = { F: 3.98, O: 3.44, Cl: 3.16, N: 3.04, Br: 2.96, I: 2.66, S: 2.58, C: 2.55, Se: 2.55, P: 2.19, As: 2.18, Te: 2.1 };

/** Elements whose own atoms are the corners of their polyhedra (the tetrahedra of diamond-type Si and Ge), as in VESTA's bond table. */
const SELF_BONDED = new Set(['Si', 'Ge', 'B']);

/** Whether `ligand` is a corner of a polyhedron around `centre`. */
export function isCorner(centre: string, ligand: string): boolean {
  if (centre === ligand) return SELF_BONDED.has(centre);
  const l = ANIONS[ligand];
  if (l === undefined || centre === 'H' || centre === 'D') return false;
  const c = ANIONS[centre];
  return c === undefined || c < l;
}

/** Atoms with more anion neighbours than this do not start a search for atoms outside the cell, and get no polyhedron, unless their element is listed in the settings (the 12-coordinated A site of a perovskite). */
export const AUTO_MAX_CORNERS = 8;

/**
 * Whether the search for atoms outside the cell goes on from `from` to its bonded neighbour `to`, found at `depth`
 * bonds beyond the atoms of the cell and its margin (0 for those).
 *
 * This follows VESTA's default boundary modes. The atoms of the cell and margin pull in their bonded atoms, one shell
 * (its mode 2): an ionic bond is followed from the cation to its anions and not back, so an anion on the cell face does
 * not pull in the cations outside it. Only bonds of carbon are followed further (its mode 3, for molecules): from a
 * carbon to all its neighbours, and from any atom to a carbon. A silicon, germanium or boron atom found at the edge
 * does not pull in its own neighbours.
 */
export function searchFollows(from: string, to: string, depth: number): boolean {
  if (depth === 0) return isCorner(from, to) || !isCorner(to, from);
  return from === 'C' || to === 'C';
}

export interface BondSettings {
  /** Bonded when the distance is below r₁ + r₂ + tolerance (Å, covalent radii). */
  bondTolerance: number;
  /** Per pair ("Ti-O", in either order): the longest bond in Å, or false for no bond. */
  bondLengths: Record<string, number | false>;
  /** Let a metal without any bond take its nearest shell of non-metals when that is within 20 % of the limit. */
  adaptiveBonds: boolean;
}

export const DEFAULT_BOND_SETTINGS: BondSettings = { bondTolerance: 0.45, bondLengths: {}, adaptiveBonds: true };

export interface BondModel {
  /** The longest bond between two elements (Å), or undefined when they do not bond. */
  max(a: string, b: string): number | undefined;
  /** The longest bond of any pair in the structure (Å). */
  maxCut: number;
}

/** "ti-o", "Ti–O" → "O-Ti" (sorted, capitalised), or undefined when it does not name two elements. */
export function pairKey(text: string): string | undefined {
  const parts = text.split(/\s*[-–—/]\s*/).map((p) => p.trim());
  if (parts.length !== 2 || !parts.every((p) => /^[A-Za-z]{1,2}$/.test(p))) return undefined;
  return parts.map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase()).sort().join('-');
}

const keyOf = (a: string, b: string) => (a < b ? `${a}-${b}` : `${b}-${a}`);

interface Atoms {
  lattice: [Vec3, Vec3, Vec3];
  atoms: { element: string; frac: Vec3 }[];
}

/** The bond model for a structure under the settings. */
export function makeBondModel(s: Atoms, settings: BondSettings = DEFAULT_BOND_SETTINGS): BondModel {
  const user = new Map<string, number | false>();
  for (const [k, v] of Object.entries(settings.bondLengths ?? {})) {
    const key = pairKey(k);
    if (key && (v === false || (typeof v === 'number' && v >= 0))) user.set(key, v);
  }
  const adaptive = new Map<string, number>();
  const rule = (a: string, b: string): number | undefined => {
    const key = keyOf(a, b);
    const set = user.get(key);
    if (set !== undefined) return set === false ? undefined : set;
    const extended = adaptive.get(key);
    if (extended !== undefined) return extended;
    return bondable(a, b) ? covalentRadius(a) + covalentRadius(b) + settings.bondTolerance : undefined;
  };
  const elements = [...new Set(s.atoms.map((a) => a.element))];
  const longest = () => {
    let m = 0;
    for (const a of elements) for (const b of elements) m = Math.max(m, rule(a, b) ?? 0);
    return Math.max(m, 0.2);
  };
  const model: BondModel = { max: rule, maxCut: longest() };
  if (settings.adaptiveBonds) {
    for (const [key, v] of adaptivePairs(s, model)) adaptive.set(key, v);
    model.maxCut = longest();
  }
  return model;
}

/** The pairs that the adaptive refinement lengthens, from the nearest distances in the cell. */
function adaptivePairs(s: Atoms, model: BondModel): Map<string, number> {
  const out = new Map<string, number>();
  const n = s.atoms.length;
  const reach = model.maxCut * 1.2;
  const L = s.lattice;
  const volume = Math.abs(det(L));
  const widths = [cross(L[1], L[2]), cross(L[2], L[0]), cross(L[0], L[1])].map((v) => volume / norm(v));
  const pad = widths.map((w) => Math.ceil(reach / w));
  const shifts = (2 * pad[0] + 1) * (2 * pad[1] + 1) * (2 * pad[2] + 1);
  if (!(volume > 0) || n * n * shifts > 5e7) return out; // too large to be worth it
  const cart = (f: Vec3): Vec3 => [0, 1, 2].map((d) => f[0] * L[0][d] + f[1] * L[1][d] + f[2] * L[2][d]) as Vec3;
  const bonded = new Set<string>();
  const nearest = new Map<string, number>(); // "metal|nonmetal" → nearest distance
  const positions = s.atoms.map((a) => cart(a.frac));
  for (let i = 0; i < n; i++) {
    const a = s.atoms[i].element;
    if (isNonMetal(a)) continue;
    for (let j = 0; j < n; j++) {
      const b = s.atoms[j].element;
      if (!isNonMetal(b)) continue;
      const limit = model.max(a, b);
      if (limit === undefined) continue;
      for (let x = -pad[0]; x <= pad[0]; x++)
        for (let y = -pad[1]; y <= pad[1]; y++)
          for (let z = -pad[2]; z <= pad[2]; z++) {
            const q = cart([s.atoms[j].frac[0] + x, s.atoms[j].frac[1] + y, s.atoms[j].frac[2] + z]);
            const d = norm([q[0] - positions[i][0], q[1] - positions[i][1], q[2] - positions[i][2]]);
            if (d < 0.1) continue;
            if (d < limit) bonded.add(a);
            else if (d <= limit * 1.2) {
              const key = `${a}|${b}`;
              if (d < (nearest.get(key) ?? Infinity)) nearest.set(key, d);
            }
          }
    }
  }
  for (const [key, d] of nearest) {
    const [a, b] = key.split('|');
    if (bonded.has(a)) continue; // the rule already gives this metal a coordination
    const limit = model.max(a, b)!;
    out.set(keyOf(a, b), Math.min(d * 1.05, limit * 1.2));
  }
  return out;
}
