// A scene that is cheap to move, for playing a trajectory.
//
// Drawing a frame in full (`buildScene`) searches for neighbours across the cell boundary and takes tens of
// milliseconds. While a trajectory plays, the picture is instead fixed from a few sampled frames: which atoms are
// drawn (an atom and the image of it, called a slot), which slots are bonded and which coordination polyhedra there
// are. Everything that most of the samples agree on is kept. A frame then only moves the slots: the wrapped position
// of each atom plus the slot's image shift. When playback pauses, or a setting changes, the frame is drawn in full.

import type { Vec3 } from '../poscar/parse';
import { buildPolyhedra } from './polyhedra';
import { buildScene, toCart, wrap, type SceneOptions, type ViewStructure } from './view';

type Cell3 = [Vec3, Vec3, Vec3];

/** One drawn atom: an atom of the structure and the whole cells its copy lies from the wrapped position. */
export interface LiveSlot {
  atom: number;
  shift: Vec3;
  element: string;
}

export interface LivePolyhedron {
  element: string;
  /** Slot of the centre and of each corner (the order of `triangles` and `edges`). */
  centre: number;
  corners: number[];
  triangles: [number, number, number][];
  edges: [number, number][];
}

export interface LiveTopology {
  slots: LiveSlot[];
  /** Pairs of slots; each is drawn as a bond. */
  bonds: [number, number][];
  polyhedra: LivePolyhedron[];
  /** How many frames it was made from. */
  samples: number;
  /** Fractional positions (3 per atom) of the first sample, which a frame is followed from (see `livePositions`). */
  ref: Float64Array;
  /** Whole cells (3 per atom) from the wrapped to the raw position of the first sample. */
  refCell: Float64Array;
}

const minImage = (d: number) => d - Math.round(d);

/** The frame as continuous with `ref`: each atom moves the shortest way from its reference position. */
function followed(s: ViewStructure, ref: ViewStructure): ViewStructure {
  return { ...s, atoms: s.atoms.map((a, i) => ({ ...a, frac: a.frac.map((x, d) => ref.atoms[i].frac[d] + minImage(x - ref.atoms[i].frac[d])) as Vec3 })) };
}

const slotKey = (atom: number, shift: Vec3) => `${atom}:${shift[0]},${shift[1]},${shift[2]}`;

/** `count` frame indices from `from` over a span of frames, evenly spaced (fewer when the run is short). */
export function sampleFrames(from: number, frames: number, span: number, count = 5): number[] {
  const last = Math.min(frames - 1, Math.max(0, from) + Math.max(0, span));
  const start = Math.max(0, Math.min(from, frames - 1));
  const n = Math.min(count, last - start + 1);
  if (n <= 1) return [start];
  return Array.from({ length: n }, (_, k) => Math.round(start + ((last - start) * k) / (n - 1)));
}

/**
 * The atoms, bonds and polyhedra that more than half of the `samples` have. `options` are the options of a full
 * scene (supercell, margin, depth, bonds, polyhedra); the structures of the frames share one bond model.
 */
export function sampleTopology(samples: ViewStructure[], options: SceneOptions, polyhedraCentres: readonly string[] = []): LiveTopology {
  const k = samples.length;
  const need = (n: number) => n * 2 > k;
  const atomCount = new Map<string, { atom: number; shift: Vec3; element: string; n: number }>();
  const bondCount = new Map<string, { a: string; b: string; n: number }>();
  const polyCount = new Map<string, { n: number; first: { centre: string; corners: string[]; triangles: [number, number, number][]; edges: [number, number][]; element: string } }>();
  const info = new Map<string, { atom: number; shift: Vec3; element: string }>();
  const first = samples[0];
  const refCell = new Float64Array(first.atoms.length * 3);
  const ref = new Float64Array(first.atoms.length * 3);
  first.atoms.forEach((a, i) => a.frac.forEach((x, d) => ((ref[3 * i + d] = x), (refCell[3 * i + d] = Math.round(x - wrap(x))))));
  for (const raw of samples) {
    // Every sample is made continuous with the first, and its image shifts counted from the first one's cells, so
    // that an atom on a cell face is the same slot in every sample however it wraps.
    const s = followed(raw, first);
    const move = (atom: number, shift: Vec3): Vec3 =>
      [0, 1, 2].map((d) => {
        const x = s.atoms[atom].frac[d];
        return shift[d] + refCell[3 * atom + d] - Math.round(x - wrap(x));
      }) as Vec3;
    const scene = buildScene(s, options);
    scene.atoms.forEach((a) => (a.shift = move(a.atom, a.shift)));
    const keys = scene.atoms.map((a) => slotKey(a.atom, a.shift));
    scene.atoms.forEach((a, i) => {
      info.set(keys[i], { atom: a.atom, shift: a.shift, element: a.element });
      const hit = atomCount.get(keys[i]);
      if (hit) hit.n++;
      else atomCount.set(keys[i], { atom: a.atom, shift: a.shift, element: a.element, n: 1 });
    });
    for (const [p, q] of scene.pairs) {
      const [a, b] = keys[p] < keys[q] ? [keys[p], keys[q]] : [keys[q], keys[p]];
      const id = `${a}|${b}`;
      const hit = bondCount.get(id);
      if (hit) hit.n++;
      else bondCount.set(id, { a, b, n: 1 });
    }
    if (options.polyhedra !== false) {
      for (const poly of buildPolyhedra(scene, polyhedraCentres)) {
        if (!poly.cornerIds.length) continue;
        const ids = poly.cornerIds.map((c) => ({ atom: c.atom, shift: move(c.atom, c.shift) }));
        const corners = ids.map((c) => slotKey(c.atom, c.shift));
        corners.forEach((c, i) => info.set(c, { atom: ids[i].atom, shift: ids[i].shift, element: s.atoms[ids[i].atom].element }));
        const id = `${keys[poly.centre]}>${[...corners].sort().join(',')}`;
        const hit = polyCount.get(id);
        if (hit) hit.n++;
        else polyCount.set(id, { n: 1, first: { centre: keys[poly.centre], corners, triangles: poly.triangles, edges: poly.edges, element: poly.element } });
      }
    }
  }
  const slots: LiveSlot[] = [];
  const at = new Map<string, number>();
  const slotOf = (key: string): number => {
    let i = at.get(key);
    if (i === undefined) {
      i = slots.length;
      at.set(key, i);
      slots.push(info.get(key)!);
    }
    return i;
  };
  for (const [key, v] of atomCount) if (need(v.n)) slotOf(key);
  const bonds: [number, number][] = [];
  for (const v of bondCount.values()) if (need(v.n)) bonds.push([slotOf(v.a), slotOf(v.b)]);
  const polyhedra: LivePolyhedron[] = [];
  for (const v of polyCount.values()) {
    if (!need(v.n)) continue;
    polyhedra.push({ element: v.first.element, centre: slotOf(v.first.centre), corners: v.first.corners.map(slotOf), triangles: v.first.triangles, edges: v.first.edges });
  }
  return { slots, bonds, polyhedra, samples: k, ref, refCell };
}

/**
 * Cartesian position (Å) of every slot for one frame: the atom's fractional position, followed from the first sample
 * by the shortest way (so atoms do not jump when they cross a cell face), plus the slot's shift. `out` is reused when given (3 numbers per slot).
 */
export function livePositions(topology: LiveTopology, frac: ArrayLike<number>, lattice: Cell3, out?: Float32Array): Float32Array {
  const result = out && out.length >= topology.slots.length * 3 ? out : new Float32Array(topology.slots.length * 3);
  const f: Vec3 = [0, 0, 0];
  topology.slots.forEach((slot, i) => {
    for (let d = 0; d < 3; d++) {
      const r = topology.ref[3 * slot.atom + d];
      f[d] = r + minImage(frac[3 * slot.atom + d] - r) - topology.refCell[3 * slot.atom + d] + slot.shift[d];
    }
    const c = toCart(f, lattice);
    result[3 * i] = c[0];
    result[3 * i + 1] = c[1];
    result[3 * i + 2] = c[2];
  });
  return result;
}
