import { describe, expect, it } from 'vitest';
import { buildPolyhedra } from '../../src/core/structure/polyhedra';
import { livePositions, sampleFrames, sampleTopology } from '../../src/core/structure/liveScene';
import { buildScene, DEFAULT_SCENE, readStructure, type ViewStructure } from '../../src/core/structure/view';

function read(text: string): ViewStructure {
  const s = readStructure(text, 'poscar');
  if ('error' in s) throw new Error(s.error);
  return s;
}

const PEROVSKITE = `SrTiO3\n1.0\n3.905 0 0\n0 3.905 0\n0 0 3.905\nTi Sr O\n1 1 3\nDirect\n0 0 0\n0.5 0.5 0.5\n0.5 0 0\n0 0.5 0\n0 0 0.5\n`;
const SI = `Si\n5.43\n0.0 0.5 0.5\n0.5 0.0 0.5\n0.5 0.5 0.0\nSi\n2\nDirect\n0 0 0\n0.25 0.25 0.25\n`;

/** The same structure with one atom moved by `dx` (fractional) along a. */
function moved(text: string, line: number, dx: number): ViewStructure {
  const lines = text.split('\n');
  const f = lines[line].trim().split(/\s+/).map(Number);
  lines[line] = `${f[0] + dx} ${f[1]} ${f[2]}`;
  return read(lines.join('\n'));
}

const options = { ...DEFAULT_SCENE, searchMargin: 0, searchDepth: 2 };

describe('sampleFrames', () => {
  it('spreads indices over a span and stays inside the run', () => {
    expect(sampleFrames(0, 1000, 100, 5)).toEqual([0, 25, 50, 75, 100]);
    expect(sampleFrames(990, 1000, 100, 5)).toEqual([990, 992, 995, 997, 999]);
    expect(sampleFrames(5, 6, 100, 5)).toEqual([5]);
    expect(sampleFrames(0, 3, 100, 5)).toEqual([0, 1, 2]);
  });
});

describe('live scene', () => {
  it('has the atoms and bonds of the full scene when the frames agree', () => {
    const s = read(SI);
    const full = buildScene(s, options);
    const top = sampleTopology([s, s, s], options);
    expect(top.slots).toHaveLength(full.atoms.length);
    expect(top.bonds).toHaveLength(full.pairs.length);
  });

  it('puts every slot where the full scene has the atom', () => {
    const s = read(SI);
    const full = buildScene(s, options);
    const top = sampleTopology([s], options);
    const frac = Float32Array.from(s.atoms.flatMap((a) => a.frac));
    const live = livePositions(top, frac, s.lattice);
    const got = Array.from({ length: top.slots.length }, (_, i) => [live[3 * i], live[3 * i + 1], live[3 * i + 2]]);
    for (const c of full.atoms.map((x) => x.cart)) expect(got.some((g) => g.every((v, d) => Math.abs(v - c[d]) < 1e-3))).toBe(true);
    expect(got).toHaveLength(full.atoms.length);
  });

  it('follows an atom that moves, with the same slots and bonds', () => {
    const s = read(SI);
    const top = sampleTopology([s], options);
    const before = livePositions(top, Float32Array.from(s.atoms.flatMap((a) => a.frac)), s.lattice);
    const frac = Float32Array.from(s.atoms.flatMap((a) => a.frac));
    frac[3] += 0.02; // the second atom
    const after = livePositions(top, frac, s.lattice);
    const slot = top.slots.findIndex((x) => x.atom === 1 && x.shift.every((v) => v === 0));
    expect(slot).toBeGreaterThanOrEqual(0);
    const d = [0, 1, 2].map((k) => after[3 * slot + k] - before[3 * slot + k]);
    expect(Math.hypot(...d)).toBeGreaterThan(0.05);
    expect(top.bonds.every(([a, b]) => a < top.slots.length && b < top.slots.length)).toBe(true);
  });

  it('keeps what most frames show and drops what only a minority has', () => {
    // Atom 0 sits on the cell corner in `a`: its images on the other corners are drawn only then.
    const a = read(SI);
    const full = buildScene(a, options);
    const away = (dx: number) => moved(SI, 8, dx);
    expect(sampleTopology([a, a, away(0.01)], options).slots).toHaveLength(full.atoms.length);
    expect(sampleTopology([a, away(0.01), away(0.02)], options).slots.length).toBeLessThan(full.atoms.length);
  });

  it('has the polyhedra of the full scene, with indices into the slots', () => {
    const s = read(PEROVSKITE);
    const full = buildPolyhedra(buildScene(s, options), ['Ti']);
    const top = sampleTopology([s, s], options, ['Ti']);
    expect(top.polyhedra).toHaveLength(full.length);
    expect(top.polyhedra[0].corners).toHaveLength(6);
    expect(top.polyhedra[0].triangles).toHaveLength(8);
    for (const p of top.polyhedra) for (const c of p.corners) expect(c).toBeLessThan(top.slots.length);
  });

  it('draws no polyhedra when they are off', () => {
    const s = read(PEROVSKITE);
    expect(sampleTopology([s], { ...options, polyhedra: false }, ['Ti']).polyhedra).toEqual([]);
  });

  it('reuses one bond model for the frames of a trajectory', () => {
    const shared = {};
    const a = { ...read(SI), shared };
    const b = { ...moved(SI, 9, 0.01), shared };
    expect(sampleTopology([a, b], options).bonds.length).toBe(sampleTopology([a, a], options).bonds.length);
  });
});

describe('live playback of a real trajectory', () => {
  it('keeps bonds and polyhedra short while atoms jitter across cell faces', async () => {
    const { readFileSync } = await import('node:fs');
    const { indexTrajectory, readFrameData, frameStructure, trajectoryHeader } = await import('../../src/core');
    const text = readFileSync('demo/09-trajectories/XDATCAR_short', 'utf8');
    const index = indexTrajectory(text, 'xdatcar');
    if ('error' in index) throw new Error(index.error);
    const header = trajectoryHeader(index);
    const opts = { repeat: [1, 1, 1], bonds: true, polyhedra: true, searchMargin: 0.5, searchDepth: 4, bondTolerance: 0.6, bondLengths: {}, adaptiveBonds: true } as never;
    const top = sampleTopology(sampleFrames(0, header.frames, 100, 5).map((i) => frameStructure(header, readFrameData(text, index, i))), opts);
    expect(top.bonds.length).toBeGreaterThan(300);
    for (const f of [0, 40, 99, 180]) {
      const d = readFrameData(text, index, f);
      const p = livePositions(top, d.positions, d.lattice);
      const dist = (a: number, b: number) => Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
      for (const [a, b] of top.bonds) expect(dist(a, b)).toBeLessThan(4.5);
      for (const poly of top.polyhedra) for (const c of poly.corners) expect(dist(poly.centre, c)).toBeLessThan(4.5);
    }
  });
});
