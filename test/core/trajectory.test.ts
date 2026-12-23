import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { indexTrajectoryFile, readFrameDataFile, scanSettings, type ByteSource } from '../../src/core';
import { formatTime, xdatcarTimeStep, atomOffsets, frameAt, frameStructure, indexTrajectory, readFrameData, readStructure, trajectoryHeader, trajectoryKindOf, type TrajectoryIndex } from '../../src/core';

/** An XDATCAR of a two-atom cell: the Si atom moves along x by 0.01 each frame. */
function xdatcar(frames: number, variable = false): string {
  const header = (a: number) => `Si cell\n1.0\n${a} 0 0\n0 ${a} 0\n0 0 ${a}\nSi O\n1 1\n`;
  let out = variable ? '' : header(5);
  for (let i = 1; i <= frames; i++) {
    if (variable) out += header(5 + 0.1 * i);
    out += `Direct configuration= ${String(i).padStart(5)}\n  ${(0.1 + 0.01 * i).toFixed(8)}  0.00000000  0.00000000\n  0.50000000  0.50000000  0.50000000\n`;
  }
  return out;
}

const xyz = (frames: number, extended: boolean) =>
  Array.from({ length: frames }, (_, i) => `2\n${extended ? `Lattice="4 0 0 0 4 0 0 0 4" Time=${i * 0.5} energy=-${10 + i}\n` : `frame ${i}\n`}Si ${1 + 0.1 * i} 1 1\nO 2 2 2\n`).join('');

const ok = (r: TrajectoryIndex | { error: string }): TrajectoryIndex => {
  expect('error' in r ? r.error : '').toBe('');
  return r as TrajectoryIndex;
};

describe('XDATCAR', () => {
  it('shows the time of an XDATCAR frame from POTIM and NBLOCK of the INCAR (issue #4)', () => {
    // The XDATCAR numbers frames by MD step (10, 20, … for NBLOCK = 10), so NBLOCK does not enter (issue #6).
    expect(xdatcarTimeStep('IBRION = 0\nPOTIM = 2.0\nNBLOCK = 5\n')).toBe(2);
    expect(xdatcarTimeStep('NSW = 1000\nPOTIM = 1.5\n')).toBe(1.5);
    expect(xdatcarTimeStep('IBRION = 2\nNSW = 100\nPOTIM = 0.5\n')).toBeUndefined();
    expect(formatTime(999.96)).toBe('1 ps');
    expect(xdatcarTimeStep('ENCUT = 500\n')).toBeUndefined();
    expect(formatTime(850)).toBe('850 fs');
    expect(formatTime(1250)).toBe('1.25 ps');
    expect(formatTime(3.2e6)).toBe('3.2 ns');
    const text = xdatcar(5);
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    idx.timeStep = 1.5;
    expect(readFrameData(text, idx, 2).label).toBe('step 3 · 4.5 fs');
  });

  it('continues the step numbers where VASP printed stars (and so the time)', () => {
    const text = xdatcar(4).replace('Direct configuration=     3', 'Direct configuration= ******').replace('Direct configuration=     4', 'Direct configuration= ******');
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    idx.timeStep = 2;
    expect(readFrameData(text, idx, 1).label).toBe('step 2 · 4 fs');
    expect(readFrameData(text, idx, 2).label).toBe('step 3 · 6 fs');
    expect(readFrameData(text, idx, 3).label).toBe('step 4 · 8 fs');
  });

  it('indexes the frames and reads one', () => {
    const text = xdatcar(5);
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    expect(idx.frames).toBe(5);
    expect(idx.variableCell).toBe(false);
    expect(idx.atoms.map((a) => a.element)).toEqual(['Si', 'O']);
    const f = readFrameData(text, idx, 2);
    expect(f.label).toBe('step 3');
    expect(Array.from(f.positions).slice(0, 3)).toEqual([expect.closeTo(0.13, 5), 0, 0]);
    expect(f.lattice[0][0]).toBe(5);
  });

  it('gives the same structure as the frame written as a POSCAR', () => {
    const text = xdatcar(3);
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    const frame = frameStructure(trajectoryHeader(idx), readFrameData(text, idx, 1));
    const poscar = readStructure('Si cell\n1.0\n5 0 0\n0 5 0\n0 0 5\nSi O\n1 1\nDirect\n0.12 0 0\n0.5 0.5 0.5\n', 'poscar') as ReturnType<typeof frameStructure>;
    expect(frame.lattice).toEqual(poscar.lattice);
    frame.atoms.forEach((a, k) => a.frac.forEach((x, d) => expect(x).toBeCloseTo(poscar.atoms[k].frac[d], 5)));
    expect(frame.atoms.map((a) => a.element)).toEqual(['Si', 'O']);
  });

  it('reads the lattice of each frame when the cell varies', () => {
    const text = xdatcar(4, true);
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    expect(idx.frames).toBe(4);
    expect(idx.variableCell).toBe(true);
    expect(readFrameData(text, idx, 0).lattice[0][0]).toBeCloseTo(5.1, 5);
    expect(readFrameData(text, idx, 3).lattice[0][0]).toBeCloseTo(5.4, 5);
    expect(readFrameData(text, idx, 3).label).toBe('step 4');
  });

  it('finds the line of an atom and the frame and atom of an offset', () => {
    const text = xdatcar(4);
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    const o = atomOffsets(text, idx, 2, 1)!;
    expect(text.slice(o.start, o.end).trim()).toBe('0.50000000  0.50000000  0.50000000');
    expect(frameAt(text, idx, o.start + 3)).toEqual({ frame: 2, atom: 1 });
    expect(frameAt(text, idx, idx.starts[3] + 2)).toEqual({ frame: 3, atom: -1 });
    expect(frameAt(text, idx, 0)).toBeUndefined();
  });

  it('handles CRLF and a file without frames', () => {
    const text = xdatcar(3).replace(/\n/g, '\r\n');
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    expect(idx.frames).toBe(3);
    expect(readFrameData(text, idx, 2).label).toBe('step 3');
    expect('error' in indexTrajectory('Si\n1.0\n', 'xdatcar')).toBe(true);
  });

  it('reads the demo trajectory when it is there (not committed in full)', () => {
    let text: string;
    try {
      text = readFileSync(join(__dirname, '..', '..', 'demo', '09-trajectories', 'XDATCAR_short'), 'utf8');
    } catch {
      return;
    }
    const idx = ok(indexTrajectory(text, 'xdatcar'));
    expect(idx.atoms).toHaveLength(188);
    expect(readFrameData(text, idx, idx.frames - 1).positions).toHaveLength(188 * 3);
  });
});

describe('XYZ', () => {
  it('reads an extended XYZ with lattice, time and energy', () => {
    const text = xyz(3, true);
    const idx = ok(indexTrajectory(text, 'xyz'));
    expect(idx.frames).toBe(3);
    expect(idx.constantAtoms).toBe(true);
    const f = readFrameData(text, idx, 2);
    expect(f.label).toBe('t = 1 · E = -12');
    expect(f.positions[0]).toBeCloseTo(1.2 / 4, 5);
    expect(f.lattice[0][0]).toBe(4);
  });

  it('puts atoms without a lattice in a box around the first frame', () => {
    const text = xyz(2, false);
    const idx = ok(indexTrajectory(text, 'xyz'));
    expect(idx.box).toBeDefined();
    const f = readFrameData(text, idx, 1);
    for (const x of f.positions) expect(x).toBeGreaterThan(0), expect(x).toBeLessThan(1);
  });

  it('finds atom lines and frames', () => {
    const text = xyz(3, true);
    const idx = ok(indexTrajectory(text, 'xyz'));
    const o = atomOffsets(text, idx, 1, 1)!;
    expect(text.slice(o.start, o.end)).toBe('O 2 2 2');
    expect(frameAt(text, idx, o.start)).toEqual({ frame: 1, atom: 1 });
    expect(frameAt(text, idx, idx.starts[2])).toEqual({ frame: 2, atom: -1 });
  });

  it('notes a frame with different atoms and rejects other files', () => {
    const text = '1\n\nH 0 0 0\n2\n\nH 0 0 0\nH 1 0 0\n';
    const idx = ok(indexTrajectory(text, 'xyz'));
    expect(idx.constantAtoms).toBe(false);
    expect(readFrameData(text, idx, 1).atoms).toHaveLength(2);
    expect('error' in indexTrajectory('hello\n', 'xyz')).toBe(true);
  });
});

describe('file names', () => {
  it('recognises trajectories', () => {
    expect(trajectoryKindOf('/a/XDATCAR')).toBe('xdatcar');
    expect(trajectoryKindOf('XDATCAR.relax')).toBe('xdatcar');
    expect(trajectoryKindOf('md.extxyz')).toBe('xyz');
    expect(trajectoryKindOf('traj.XYZ')).toBe('xyz');
    expect(trajectoryKindOf('POSCAR')).toBeUndefined();
  });
});

describe('files read by range (too big for one string)', () => {
  const source = (text: string): ByteSource => ({ size: text.length, read: async (start, length) => text.slice(start, start + length) });
  const small = (n: number) => {
    scanSettings.chunk = n;
  };

  it('indexes and reads exactly as the whole text does, whatever the piece size', async () => {
    const cases: [string, 'xdatcar' | 'xyz'][] = [[xdatcar(40), 'xdatcar'], [xdatcar(40, true), 'xdatcar'], [xyz(30, true), 'xyz'], [xyz(30, false), 'xyz']];
    try {
      for (const [text, kind] of cases) {
        const whole = ok(indexTrajectory(text, kind));
        for (const piece of [64, 97, 300, 100000]) {
          small(piece);
          const idx = ok(await indexTrajectoryFile(source(text), kind));
          expect(Array.from(idx.starts)).toEqual(Array.from(whole.starts));
          expect(idx.variableCell).toBe(whole.variableCell);
          expect(idx.lattice).toEqual(whole.lattice);
          for (const i of [0, 1, 17, whole.frames - 1]) {
            const a = readFrameData(text, whole, i);
            const b = await readFrameDataFile(source(text), idx, i);
            expect(b.label).toBe(a.label);
            expect(b.lattice).toEqual(a.lattice);
            expect(Array.from(b.positions)).toEqual(Array.from(a.positions));
          }
        }
      }
    } finally {
      small(32 * 1024 * 1024);
    }
  });

  it('extends the index of a growing XDATCAR from its last frame', async () => {
    const short = xdatcar(10);
    const long = xdatcar(25);
    try {
      small(100);
      const before = ok(await indexTrajectoryFile(source(short), 'xdatcar'));
      const after = ok(await indexTrajectoryFile(source(long), 'xdatcar', undefined, before));
      expect(after.frames).toBe(25);
      expect(Array.from(after.starts)).toEqual(Array.from(ok(indexTrajectory(long, 'xdatcar')).starts));
    } finally {
      small(32 * 1024 * 1024);
    }
  });

  it('does not reuse offsets when the file was rewritten, and stops when it shrinks', async () => {
    try {
      small(100);
      const before = ok(await indexTrajectoryFile(source(xdatcar(10)), 'xdatcar'));
      // Another file of the same name, longer, whose bytes at the old offsets are not frame markers.
      const other = xdatcar(30).replace('Si cell', 'Si cell, a title line that is longer than before');
      const after = await indexTrajectoryFile(source(other), 'xdatcar', undefined, before);
      expect(Array.from(ok(after).starts)).toEqual(Array.from(ok(indexTrajectory(other, 'xdatcar')).starts));
      const shrinking: ByteSource = { size: 10_000, read: async () => '' };
      expect('error' in (await indexTrajectoryFile(shrinking, 'xyz'))).toBe(true);
    } finally {
      small(32 * 1024 * 1024);
    }
  });

  it('reports a file that is not a trajectory', async () => {
    expect('error' in (await indexTrajectoryFile(source('hello\nworld\n'), 'xdatcar'))).toBe(true);
    expect('error' in (await indexTrajectoryFile(source('hello\nworld\n'), 'xyz'))).toBe(true);
  });
});
