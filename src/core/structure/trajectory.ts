// Trajectories for the structure viewer: a VASP XDATCAR or a multi-frame XYZ / extended XYZ file.
//
// The file is indexed once (where every frame starts, a few milliseconds for 100 MB) and frames are read on demand,
// so a trajectory of thousands of frames is never parsed as a whole. A frame is its fractional positions (a
// `Float32Array`), the lattice and a label; `frameStructure` makes the `ViewStructure` the scene is built from.
//
//   XDATCAR   the POSCAR header (lattice, species, counts), then `Direct configuration= N` and one line per atom, for
//             every step. With a variable cell (NpT) the whole header is repeated before each configuration.
//   XYZ       atom count, a comment line, then `Element x y z` per atom (Å), for every frame. The extended form puts
//             `Lattice="ax ay az bx by bz cx cy cz"`, `Time=`, `energy=` … in the comment line. Without a lattice the
//             atoms are shown in a box around the first frame.

import { elementOf } from '../poscar/elements';
import { parseIncar } from '../incar/parse';
import { parseReal } from '../incar/values';
import { cross, det, type Vec3 } from '../poscar/parse';
import { readStructure, type ViewStructure } from './view';

type Cell3 = [Vec3, Vec3, Vec3];

export type TrajectoryKind = 'xdatcar' | 'xyz';

/** What the viewer needs to know about a trajectory before it asks for a frame. */
export interface TrajectoryHeader {
  kind: TrajectoryKind;
  frames: number;
  /** The atoms of the first frame: element and the label written in the file. */
  atoms: { element: string; label: string }[];
  /** Lattice of the first frame (Å, rows). */
  lattice: Cell3;
  /** The lattice differs from frame to frame. */
  variableCell: boolean;
  /** Every frame has the atoms of the first one (a frame with another count or species cannot be played live). */
  constantAtoms: boolean;
  title: string;
}

export interface TrajectoryIndex extends TrajectoryHeader {
  /** Offset in the text of the first line of each frame (the `Direct configuration` line, or the count line of XYZ). */
  starts: Float64Array;
  /** XDATCAR with a variable cell: how many lines of header come before each `Direct configuration` line. */
  headerLines: number;
  /** XDATCAR: the step of the first frame and the steps between frames, for frames whose number VASP printed as `*****` (it overflows its field). */
  stepStart?: number;
  stepStride?: number;
  /** XDATCAR: femtoseconds per configuration (POTIM × NBLOCK of the INCAR), when known: set by the caller after indexing. */
  timeStep?: number;
  /** XYZ without a lattice: the corner of the box and its edge lengths. */
  box?: { origin: Vec3; lattice: Cell3 };
}

export interface FrameData {
  /** Fractional coordinates, atom by atom. */
  positions: Float32Array;
  lattice: Cell3;
  /** "step 7" or "t = 1.5 fs": what the file says about the frame, if anything. */
  label: string;
  /** Element and label of each atom, only when they differ from the header's (XYZ with changing atoms). */
  atoms?: { element: string; label: string }[];
}

/** The kind of trajectory a file name suggests, or undefined for any other file. */
export function trajectoryKindOf(fileName: string): TrajectoryKind | undefined {
  const name = fileName.split(/[\\/]/).pop() ?? '';
  if (/^XDATCAR/i.test(name)) return 'xdatcar';
  if (/\.(ext)?xyz$/i.test(name)) return 'xyz';
  return undefined;
}

const MARK = 'Direct configuration';
const num = (t: string) => Number(t.replace(/[dD]/, 'e'));
const lineEnd = (text: string, from: number) => {
  const nl = text.indexOf('\n', from);
  return nl < 0 ? text.length : nl;
};
/** The text of a line without a trailing \r. */
const lineText = (text: string, start: number, end: number) => (text.charCodeAt(end - 1) === 13 ? text.slice(start, end - 1) : text.slice(start, end));

export function indexTrajectory(text: string, kind: TrajectoryKind, speciesHint?: string[]): TrajectoryIndex | { error: string } {
  return kind === 'xdatcar' ? indexXdatcar(text, speciesHint) : indexXyz(text);
}

// ---------------------------------------------------------------------------------------------------------------------
// XDATCAR

function indexXdatcar(text: string, speciesHint?: string[]): TrajectoryIndex | { error: string } {
  const starts: number[] = [];
  for (let at = text.indexOf(MARK); at >= 0; at = text.indexOf(MARK, at + MARK.length)) starts.push(text.lastIndexOf('\n', at) + 1);
  return xdatcarFromStarts(text, starts, speciesHint);
}

/** The index from the offsets of the frames; `text` holds at least everything up to the second frame. */
function xdatcarFromStarts(text: string, starts: number[], speciesHint?: string[], secondMarker?: string): TrajectoryIndex | { error: string } {
  const r = xdatcarIndex(text, starts, speciesHint);
  if ('error' in r) return r;
  // The step numbers of the first two frames, to continue them where the file has only stars.
  const stepOf = (line: string) => line.match(/=\s*(\d+)/)?.[1];
  const a = stepOf(text.slice(starts[0], lineEnd(text, starts[0])));
  const b = stepOf(secondMarker ?? (starts[1] !== undefined ? text.slice(starts[1], lineEnd(text, starts[1])) : ''));
  if (a !== undefined) {
    r.stepStart = Number(a);
    r.stepStride = b !== undefined && Number(b) > Number(a) ? Number(b) - Number(a) : 1;
  }
  return r;
}

function xdatcarIndex(text: string, starts: number[], speciesHint?: string[]): TrajectoryIndex | { error: string } {
  if (!starts.length) return { error: `This is not an XDATCAR: it has no "${MARK}=" lines.` };
  // The first frame as a POSCAR gives the species, the counts and the lattice.
  const firstEnd = starts[1] ?? text.length;
  const first = text.slice(0, firstEnd).replace(/^[ \t]*Direct configuration[^\n]*/m, 'Direct');
  const s = readStructure(first, 'poscar', speciesHint);
  if ('error' in s) return { error: s.error.replace('POSCAR', 'XDATCAR') };
  const n = s.atoms.length;
  // Lines between the end of the first marker line and the next marker: n atoms, plus a header when the cell varies.
  let headerLines = 0;
  if (starts.length > 1) {
    let lines = 0;
    for (let p = lineEnd(text, starts[0]) + 1; p < starts[1]; p = lineEnd(text, p) + 1) if (text.slice(p, lineEnd(text, p)).trim() !== '') lines++;
    headerLines = Math.max(0, lines - n);
  }
  return {
    kind: 'xdatcar',
    frames: starts.length,
    atoms: s.atoms.map((a) => ({ element: a.element, label: a.label })),
    lattice: s.lattice,
    variableCell: headerLines > 0,
    constantAtoms: true,
    title: s.title,
    starts: Float64Array.from(starts),
    headerLines,
  };
}

function readXdatcarFrame(text: string, index: TrajectoryIndex, i: number, base = 0): FrameData {
  const start = index.starts[i] - base;
  const markEnd = lineEnd(text, start);
  const n = index.atoms.length;
  const positions = new Float32Array(n * 3);
  let p = markEnd + 1;
  for (let k = 0; k < n && p <= text.length; k++) {
    const e = lineEnd(text, p);
    const t = text.slice(p, e).trim().split(/\s+/);
    positions[3 * k] = num(t[0]);
    positions[3 * k + 1] = num(t[1]);
    positions[3 * k + 2] = num(t[2]);
    p = e + 1;
  }
  const digits = text.slice(start, markEnd).match(/=\s*(\d+)/)?.[1];
  const step = digits ?? (index.stepStart !== undefined ? String(index.stepStart + i * (index.stepStride ?? 1)) : undefined);
  let lattice = index.lattice;
  if (index.variableCell && i > 0) lattice = xdatcarHeaderLattice(text, index, i, base) ?? lattice;
  const parts: string[] = [];
  if (step) parts.push(`step ${Number(step).toLocaleString('en-US')}`);
  if (step && index.timeStep) parts.push(formatTime(Number(step) * index.timeStep));
  return { positions, lattice, label: parts.join(' · ') };
}

/** The lattice in the header that comes before configuration `i` of an XDATCAR with a variable cell. */
function xdatcarHeaderLattice(text: string, index: TrajectoryIndex, i: number, base: number): Cell3 | undefined {
  const at = index.starts[i] - base;
  let p = at;
  // Walk back over the header lines (blank lines do not count, as when the frames were counted).
  for (let seen = 0; seen < index.headerLines && p > 0; ) {
    const prev = text.lastIndexOf('\n', p - 2) + 1;
    if (text.slice(prev, p).trim() !== '') seen++;
    p = prev;
  }
  const header = text.slice(p, at);
  const zeros = '0 0 0\n'.repeat(index.atoms.length);
  const s = readStructure(`${header}Direct\n${zeros}`, 'poscar', index.atoms.map((a) => a.label));
  return 'error' in s ? undefined : s.lattice;
}

// ---------------------------------------------------------------------------------------------------------------------
// XYZ

function indexXyz(text: string): TrajectoryIndex | { error: string } {
  const starts: number[] = [];
  let counts: number[] = [];
  let p = 0;
  while (p < text.length) {
    // A blank line between frames (or at the end) is allowed.
    const e = lineEnd(text, p);
    const line = text.slice(p, e).trim();
    if (line === '') {
      p = e + 1;
      continue;
    }
    const n = /^\d+$/.test(line) ? Number(line) : NaN;
    if (!Number.isFinite(n)) {
      if (!starts.length) return { error: 'This is not an XYZ file: the first line must be the number of atoms.' };
      break;
    }
    starts.push(p);
    counts.push(n);
    p = e + 1; // the comment line
    p = lineEnd(text, p) + 1;
    for (let k = 0; k < n && p < text.length; k++) p = lineEnd(text, p) + 1;
  }
  return xyzFromStarts(starts, counts, text, { text, base: 0 });
}

/** The index from the offsets and atom counts of the frames; `head` starts at offset 0 and holds the first frame, `tail` the last. */
function xyzFromStarts(starts: number[], counts: number[], text: string, tail: { text: string; base: number }): TrajectoryIndex | { error: string } {
  if (!starts.length) return { error: 'This XYZ file has no frames.' };
  const first = readXyzFrame(text, starts[0], counts[0], undefined);
  if ('error' in first) return { error: first.error };
  const constantAtoms = counts.every((c) => c === counts[0]);
  const index: TrajectoryIndex = {
    kind: 'xyz',
    frames: starts.length,
    atoms: first.atoms,
    lattice: first.lattice,
    variableCell: false,
    constantAtoms,
    title: '',
    starts: Float64Array.from(starts),
    headerLines: 0,
  };
  // No lattice in the file: a box around the first frame, with room around it.
  if (!first.periodic) {
    const lo: Vec3 = [Infinity, Infinity, Infinity];
    const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const c of first.cart) for (let d = 0; d < 3; d++) (lo[d] = Math.min(lo[d], c[d])), (hi[d] = Math.max(hi[d], c[d]));
    const pad = 5;
    const size = [0, 1, 2].map((d) => Math.max(1, hi[d] - lo[d]) + 2 * pad);
    index.box = { origin: [lo[0] - pad, lo[1] - pad, lo[2] - pad], lattice: [[size[0], 0, 0], [0, size[1], 0], [0, 0, size[2]]] };
    index.lattice = index.box.lattice;
  }
  // The lattice may change between frames of an extended XYZ file.
  if (first.periodic && starts.length > 1) {
    const last = readXyzFrame(tail.text, starts[starts.length - 1] - tail.base, counts[counts.length - 1], undefined);
    if (!('error' in last) && last.lattice.some((row, r) => row.some((x, c) => Math.abs(x - first.lattice[r][c]) > 1e-6))) index.variableCell = true;
  }
  return index;
}

interface XyzFrame {
  atoms: { element: string; label: string }[];
  /** Cartesian positions (Å). */
  cart: Vec3[];
  lattice: Cell3;
  periodic: boolean;
  label: string;
}

/** Femtoseconds as "850 fs", "1.25 ps" or "3.2 ns". */
export function formatTime(fs: number): string {
  const rounded = Number(fs.toPrecision(4)); // round first, so 999.96 fs is "1 ps" and not "1,000 fs"
  const [value, unit] = rounded >= 1e6 ? [rounded / 1e6, 'ns'] : rounded >= 1e3 ? [rounded / 1e3, 'ps'] : [rounded, 'fs'];
  return `${Number(value.toPrecision(4)).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${unit}`;
}

/** Femtoseconds per XDATCAR configuration from an INCAR: POTIM × NBLOCK (default 1); undefined without a usable POTIM. */
export function xdatcarTimeStep(incar: string): number | undefined {
  const tags = parseIncar(incar).tags;
  const potim = tags.get('POTIM') ? parseReal(tags.get('POTIM')!.value) : undefined;
  if (!potim || potim <= 0) return undefined;
  // POTIM is a time step only in molecular dynamics (IBRION = 0, the default for NSW > 1); in a relaxation it scales the step.
  const ibrion = tags.get('IBRION') ? parseReal(tags.get('IBRION')!.value) : undefined;
  const nsw = tags.get('NSW') ? parseReal(tags.get('NSW')!.value) : undefined;
  if ((ibrion ?? ((nsw ?? 0) > 1 ? 0 : -1)) !== 0) return undefined;
  const nblock = tags.get('NBLOCK') ? parseReal(tags.get('NBLOCK')!.value) : undefined;
  return potim * (nblock && nblock >= 1 ? Math.round(nblock) : 1);
}

const fmtNum = (v: string) => {
  const x = Number(v);
  return Number.isFinite(x) ? Number(x.toPrecision(6)).toString() : v;
};

function readXyzFrame(text: string, start: number, n: number, box: TrajectoryIndex['box']): XyzFrame | { error: string } {
  const comment = lineText(text, lineEnd(text, start) + 1, lineEnd(text, lineEnd(text, start) + 1));
  const atoms: XyzFrame['atoms'] = [];
  const cart: Vec3[] = [];
  let p = lineEnd(text, lineEnd(text, start) + 1) + 1;
  for (let k = 0; k < n; k++) {
    const e = lineEnd(text, p);
    const t = text.slice(p, e).trim().split(/\s+/);
    if (t.length < 4 || ![1, 2, 3].every((j) => Number.isFinite(num(t[j])))) return { error: `Atom ${k + 1} of an XYZ frame has no "Element x y z" line.` };
    atoms.push({ element: elementOf(t[0]) ?? t[0], label: t[0] });
    cart.push([num(t[1]), num(t[2]), num(t[3])]);
    p = e + 1;
  }
  const lattice = comment.match(/Lattice\s*=\s*"([^"]*)"/i)?.[1].trim().split(/\s+/).map(Number);
  const periodic = !!lattice && lattice.length === 9 && lattice.every(Number.isFinite);
  const cell: Cell3 = periodic ? [[lattice![0], lattice![1], lattice![2]], [lattice![3], lattice![4], lattice![5]], [lattice![6], lattice![7], lattice![8]]] : (box?.lattice ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  // What the comment says about the frame.
  const kv = new Map<string, string>();
  for (const m of comment.matchAll(/(\w+)\s*=\s*("[^"]*"|\S+)/g)) kv.set(m[1].toLowerCase(), m[2].replace(/"/g, ''));
  const parts: string[] = [];
  const stepKey = ['step', 'i', 'iter', 'frame'].find((k) => kv.has(k));
  if (stepKey) parts.push(`step ${kv.get(stepKey)}`);
  if (kv.has('time')) parts.push(`t = ${fmtNum(kv.get('time')!)}`);
  if (kv.has('energy')) parts.push(`E = ${fmtNum(kv.get('energy')!)}`);
  return { atoms, cart, lattice: cell, periodic, label: parts.join(' · ') };
}

function readXyzFrameData(text: string, index: TrajectoryIndex, i: number, base = 0): FrameData {
  const start = index.starts[i] - base;
  const header = lineText(text, start, lineEnd(text, start));
  const n = Number(header.trim());
  const f = readXyzFrame(text, start, n, index.box);
  if ('error' in f) return { positions: new Float32Array(0), lattice: index.lattice, label: '' };
  const L = f.periodic ? f.lattice : index.box!.lattice;
  const origin = f.periodic ? ([0, 0, 0] as Vec3) : index.box!.origin;
  const volume = det(L);
  const axes = [cross(L[1], L[2]), cross(L[2], L[0]), cross(L[0], L[1])];
  const positions = new Float32Array(n * 3);
  f.cart.forEach((c, k) => {
    const d: Vec3 = [c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]];
    for (let j = 0; j < 3; j++) positions[3 * k + j] = (d[0] * axes[j][0] + d[1] * axes[j][1] + d[2] * axes[j][2]) / volume;
  });
  const same = index.constantAtoms;
  return { positions, lattice: L, label: f.label, atoms: same ? undefined : f.atoms };
}

// ---------------------------------------------------------------------------------------------------------------------

/** The positions, lattice and label of frame `i` (0-based). `text` may be a piece of the file that starts at offset `base`. */
export function readFrameData(text: string, index: TrajectoryIndex, i: number, base = 0): FrameData {
  const k = Math.min(Math.max(0, Math.floor(i)), index.frames - 1);
  return index.kind === 'xdatcar' ? readXdatcarFrame(text, index, k, base) : readXyzFrameData(text, index, k, base);
}

/** The structure of a frame, for `buildScene`. All frames of a trajectory share one bond model. */
export function frameStructure(header: TrajectoryHeader, data: FrameData): ViewStructure {
  const atoms = data.atoms ?? header.atoms;
  return {
    title: header.title,
    lattice: data.lattice,
    volume: Math.abs(det(data.lattice)),
    atoms: atoms.map((a, k) => ({ element: a.element, label: a.label, frac: [data.positions[3 * k], data.positions[3 * k + 1], data.positions[3 * k + 2]] as Vec3, start: 0, end: 0 })),
    shared: header,
  };
}

/** The line of an atom in the text (offsets), so that a click on the atom can select it. */
export function atomOffsets(text: string, index: TrajectoryIndex, frame: number, atom: number): { start: number; end: number } | undefined {
  const k = Math.min(Math.max(0, Math.floor(frame)), index.frames - 1);
  // XDATCAR: the marker line, then the atoms. XYZ: the count line and a comment line, then the atoms.
  let p = lineEnd(text, index.starts[k]) + 1;
  if (index.kind === 'xyz') p = lineEnd(text, p) + 1;
  for (let a = 0; a < atom && p < text.length; a++) p = lineEnd(text, p) + 1;
  if (p >= text.length) return undefined;
  const end = lineEnd(text, p);
  return { start: p, end: end > p && text.charCodeAt(end - 1) === 13 ? end - 1 : end };
}

/** Which frame, and which atom of it (-1 when the offset is not on an atom line), an offset in the text belongs to. */
export function frameAt(text: string, index: TrajectoryIndex, offset: number): { frame: number; atom: number } | undefined {
  if (!index.frames || offset < index.starts[0]) return undefined;
  let lo = 0;
  let hi = index.frames - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (index.starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  // Count the lines from the frame's start to the offset (a frame is a few hundred lines at most for MD cells).
  let line = 0;
  for (let p = index.starts[lo]; p < offset; ) {
    const e = lineEnd(text, p);
    if (e >= offset) break;
    p = e + 1;
    line++;
  }
  const first = index.kind === 'xdatcar' ? 1 : 2;
  const atom = line - first;
  return { frame: lo, atom: atom >= 0 && atom < index.atoms.length ? atom : -1 };
}

/** The header the webview needs (without the offsets). */
export function trajectoryHeader(index: TrajectoryIndex): TrajectoryHeader {
  const { kind, frames, atoms, lattice, variableCell, constantAtoms, title } = index;
  return { kind, frames, atoms, lattice, variableCell, constantAtoms, title };
}


// ---------------------------------------------------------------------------------------------------------------------
// Files too big to hold as one string (a JavaScript string is limited to about 512 MB): read in pieces, by offset.

/** A file read by byte range. The text is decoded as Latin-1, so an offset in it is a byte offset (the files are ASCII). */
export interface ByteSource {
  size: number;
  read(start: number, length: number): Promise<string>;
}

/** Bytes read at a time when scanning (a variable so that tests can make it small). */
export const scanSettings = { chunk: 32 * 1024 * 1024 };
const OVERLAP = 256;

/** The most read to understand the first (or last) frame. */
const HEAD_LIMIT = 64 * 1024 * 1024;

/** The title came through Latin-1: turn its bytes back into UTF-8 text. */
function withTitle<T extends TrajectoryIndex | { error: string }>(r: T): T {
  if ('title' in r && /[\u0080-\u00ff]/.test(r.title)) {
    try {
      r.title = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(r.title, (c) => c.charCodeAt(0)));
    } catch {
      // not UTF-8: keep it as read
    }
  }
  return r;
}

/** Offsets of the lines with `Direct configuration` that start at `from` or later. */
async function scanXdatcar(src: ByteSource, from: number, onProgress?: (done: number) => void): Promise<number[]> {
  const starts: number[] = [];
  for (let pos = from; pos < src.size; pos += scanSettings.chunk) {
    const lo = Math.max(0, pos - OVERLAP);
    const hi = Math.min(src.size, pos + scanSettings.chunk + MARK.length + OVERLAP);
    const t = await src.read(lo, hi - lo);
    for (let at = t.indexOf(MARK); at >= 0; at = t.indexOf(MARK, at + MARK.length)) {
      const abs = lo + at;
      if (abs < pos || abs >= pos + scanSettings.chunk) continue; // the neighbouring piece finds it
      starts.push(lo + t.lastIndexOf('\n', at) + 1);
    }
    onProgress?.(Math.min(1, (pos + scanSettings.chunk) / src.size));
  }
  return starts;
}

/** Offsets and atom counts of the frames of an XYZ file, line by line through the file. */
async function scanXyz(src: ByteSource, onProgress?: (done: number) => void): Promise<{ starts: number[]; counts: number[]; error?: string }> {
  const starts: number[] = [];
  const counts: number[] = [];
  let offset = 0;
  let carry = '';
  let skip = 0;
  let stop = false;
  while (offset < src.size && !stop) {
    const piece = await src.read(offset, Math.min(scanSettings.chunk, src.size - offset));
    if (!piece.length) break; // the file got shorter while it was read
    const t = carry + piece;
    const tStart = offset - carry.length;
    offset += piece.length;
    const eof = offset >= src.size;
    let p = 0;
    for (;;) {
      let e = t.indexOf('\n', p);
      if (e < 0) {
        if (!eof || p >= t.length) break;
        e = t.length;
      }
      if (skip > 0) skip--;
      else {
        const line = t.slice(p, e).trim();
        if (line !== '') {
          const n = /^\d+$/.test(line) ? Number(line) : NaN;
          if (!Number.isFinite(n)) {
            if (!starts.length) return { starts, counts, error: 'This is not an XYZ file: the first line must be the number of atoms.' };
            stop = true;
            break;
          }
          starts.push(tStart + p);
          counts.push(n);
          skip = n + 1; // the comment line and the atoms
        }
      }
      p = e + 1;
    }
    carry = stop ? '' : t.slice(p);
    onProgress?.(Math.min(1, offset / src.size));
  }
  return { starts, counts };
}

/**
 * `indexTrajectory` for a file read by range. `previous` (an index of the same file when it was shorter) lets an XDATCAR
 * that grows, as during a running simulation, be scanned only from its last frame on.
 */
export async function indexTrajectoryFile(src: ByteSource, kind: TrajectoryKind, speciesHint?: string[], previous?: TrajectoryIndex, onProgress?: (done: number) => void): Promise<TrajectoryIndex | { error: string }> {
  if (kind === 'xdatcar') {
    let old = previous?.kind === 'xdatcar' && previous.frames > 0 && previous.starts[previous.frames - 1] <= src.size ? previous : undefined;
    // A rewritten file (a restarted run) may be longer than the old one: keep the old offsets only if they still point at a frame.
    if (old && !/^[ \t]*Direct configuration/.test(await src.read(old.starts[old.frames - 1], 64))) old = undefined;
    const keep = old ? Array.from(old.starts.subarray(0, old.frames - 1)) : [];
    const fresh = await scanXdatcar(src, old ? old.starts[old.frames - 1] : 0, onProgress);
    const starts = [...keep, ...fresh];
    // Say so before reading anything big when there is nothing to show.
    if (!starts.length) return xdatcarFromStarts('', starts, speciesHint);
    const head = await src.read(0, starts.length > 1 ? starts[1] : Math.min(src.size, HEAD_LIMIT));
    const second = starts.length > 1 ? await src.read(starts[1], 64) : undefined;
    return withTitle(xdatcarFromStarts(head, starts, speciesHint, second?.split('\n')[0]));
  }
  const { starts, counts, error } = await scanXyz(src, onProgress);
  if (error) return { error };
  if (!starts.length) return { error: 'This XYZ file has no frames.' };
  const head = await src.read(0, starts.length > 1 ? starts[1] : Math.min(src.size, HEAD_LIMIT));
  const last = starts.length > 1 ? starts[starts.length - 1] : 0;
  const tail = starts.length > 1 ? { text: await src.read(last, Math.min(src.size - last, HEAD_LIMIT)), base: last } : { text: head, base: 0 };
  return xyzFromStarts(starts, counts, head, tail);
}

/** `readFrameData` for a file read by range: only the bytes of the frame are read. */
export async function readFrameDataFile(src: ByteSource, index: TrajectoryIndex, i: number): Promise<FrameData> {
  const k = Math.min(Math.max(0, Math.floor(i)), index.frames - 1);
  // A variable-cell XDATCAR has the cell of the frame in the lines before its marker.
  const start = Math.max(0, index.starts[k] - (index.variableCell ? 4096 : 0));
  const end = k + 1 < index.frames ? index.starts[k + 1] : src.size;
  return readFrameData(await src.read(start, end - start), index, k, start);
}
