// Trajectory state of the viewer: the frames received so far, the frame shown, and playing.
//
// While a trajectory plays (or its slider is dragged) the picture is *live*: the bonds, polyhedra and boundary images
// are fixed from a few sampled frames (`sampleTopology`) and each frame only moves them (`renderer.updateLive`).
// When playback pauses, the slider is released or a setting changes, the frame is drawn in full by the viewer as for
// any structure, so bonds are those of that very frame.

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { FromWebview, ToWebviewStructure, TrajectoryFrame } from '../extension/messages';
import { livePositions, sampleFrames, sampleTopology, type LiveTopology } from '../core/structure/liveScene';
import { frameStructure, type FrameData, type TrajectoryHeader } from '../core/structure/trajectory';
import type { SceneOptions, ViewerSettings, ViewStructure } from '../core/structure/view';
import type { Vec3 } from '../core/poscar/parse';
import { vscode } from '../webview/vscode';
import type { StructureRenderer } from './renderer';

type Msg = ToWebviewStructure;

/** Frames kept around the shown one; the rest are dropped. */
const KEEP = 1500;
/** Frames asked for ahead of a playing trajectory. */
const AHEAD = 48;
/** Most frames skipped between two drawn ones when drawing cannot keep up. */
const MAX_SKIP = 12;

export interface Trajectory {
  header: TrajectoryHeader;
  fileName: string;
  settings?: ViewerSettings;
}

export interface TrajectoryArgs {
  renderer: MutableRefObject<StructureRenderer | undefined>;
  /** What the viewer draws a frame with (a full scene); the live scene samples frames with the same options. */
  sceneOptions: SceneOptions;
  polyhedraCentres: string[];
  drawOptions: { repeat: Vec3; cell: boolean; atomScale: number; polyOpacity: number };
  fps: number;
  stride: number;
  /** Playback starts again after the last frame instead of stopping. */
  loop: boolean;
  initialFrame: number;
  onFrame: (frame: number) => void;
}

export function useTrajectory(args: TrajectoryArgs) {
  const [traj, setTraj] = useState<Trajectory>();
  /** The frame the full picture shows (and that a paused trajectory is at). */
  const [frame, setFrame] = useState(args.initialFrame);
  const frameRef = useRef(args.initialFrame);
  frameRef.current = frame;
  /** The frame shown while live (playing or dragging the slider). */
  const [shown, setShown] = useState(args.initialFrame);
  const [live, setLive] = useState(false);
  const [playing, setPlaying] = useState(false);
  /** Bumped when a live scene ends, so that the viewer draws the frame in full again. */
  const [epoch, setEpoch] = useState(0);
  const [atom, setAtom] = useState<number>();
  const [, setVersion] = useState(0);

  const cache = useRef(new Map<number, FrameData>());
  /** Frames asked for and not yet received, with the time they were asked for. */
  const pending = useRef(new Map<number, number>());
  const waiters = useRef<(() => void)[]>([]);
  const topology = useRef<LiveTopology>();
  const buffer = useRef(new Float32Array(0));
  const mode = useRef<'idle' | 'playing' | 'scrubbing'>('idle');
  const shownRef = useRef(args.initialFrame);
  const raf = useRef(0);
  /** Incremented to cancel an unfinished start. */
  const token = useRef(0);
  const a = useRef(args);
  a.current = args;
  const trajRef = useRef<Trajectory>();
  trajRef.current = traj;

  const frames = traj?.header.frames ?? 0;
  const clamp = (i: number) => Math.min(Math.max(0, Math.round(i)), Math.max(0, frames - 1));

  const request = useCallback((indices: number[]) => {
    const t = trajRef.current;
    if (!t) return;
    const want = [...new Set(indices)].filter((i) => i >= 0 && i < t.header.frames && !cache.current.has(i) && !pending.current.has(i));
    if (!want.length) return;
    const asked = performance.now();
    want.forEach((i) => pending.current.set(i, asked));
    vscode.postMessage({ type: 'get-frames', indices: want } satisfies FromWebview);
  }, []);

  /** Resolves when every frame of `indices` is in the cache. */
  const ensure = useCallback(
    (indices: number[]) =>
      new Promise<void>((resolve) => {
        const done = () => indices.every((i) => cache.current.has(i));
        if (done()) return resolve();
        request(indices);
        const check = () => (done() ? resolve() : waiters.current.push(check));
        waiters.current.push(check);
      }),
    [request],
  );

  const dropFar = (around: number) => {
    if (cache.current.size <= KEEP) return;
    // The frame of the paused picture stays (the viewer is drawn from it, also while the trajectory plays).
    const far = [...cache.current.keys()].filter((k) => k !== frameRef.current).sort((x, y) => Math.abs(y - around) - Math.abs(x - around));
    for (const k of far.slice(0, cache.current.size - KEEP)) cache.current.delete(k);
  };

  const structureOf = (i: number): ViewStructure | undefined => {
    const t = trajRef.current;
    const data = cache.current.get(i);
    return t && data ? frameStructure(t.header, data) : undefined;
  };

  /** Draws live frame `i` (it must be in the cache and a live scene must exist). */
  const drawLive = (i: number) => {
    const data = cache.current.get(i);
    const top = topology.current;
    if (!data || !top) return;
    const need = top.slots.length * 3;
    if (buffer.current.length < need) buffer.current = new Float32Array(need);
    args.renderer.current?.updateLive(livePositions(top, data.positions, data.lattice, buffer.current), data.lattice);
  };

  /** The live topology made last (in the background while paused), so that play starts at once. */
  const prepared = useRef<{ key: string; top: LiveTopology }>();
  const spanOf = (kind: 'playing' | 'scrubbing') => (kind === 'playing' ? Math.max(50, 100 * Math.max(1, a.current.stride)) : (trajRef.current?.header.frames ?? 0));

  /** The topology sampled around frame `at` over `span` frames: the one prepared, or made now (needs the frames). */
  const topologyFor = useCallback(
    async (at: number, span: number): Promise<LiveTopology | undefined> => {
      const t = trajRef.current;
      if (!t) return undefined;
      const { sceneOptions, polyhedraCentres } = a.current;
      const key = JSON.stringify([at, span, t.header.frames, sceneOptions, polyhedraCentres]);
      if (prepared.current?.key === key) return prepared.current.top;
      const indices = sampleFrames(at, t.header.frames, span, 5);
      await ensure([at, ...indices]);
      const samples = indices.map(structureOf).filter((s): s is ViewStructure => !!s);
      if (!samples.length) return undefined;
      const top = sampleTopology(samples, sceneOptions, polyhedraCentres);
      prepared.current = { key, top };
      return top;
    },
    [ensure],
  );

  /** Makes the live scene around frame `at` (sampled over `span` frames) and draws it. */
  const startLive = useCallback(
    async (at: number, span: number): Promise<boolean> => {
      const mine = ++token.current;
      const t = trajRef.current;
      if (!t || !a.current.renderer.current) return false;
      await ensure([at]);
      const top = await topologyFor(at, span);
      if (mine !== token.current || !top) return false;
      const first = structureOf(at);
      if (!first) return false;
      const { drawOptions } = a.current;
      topology.current = top;
      buffer.current = new Float32Array(top.slots.length * 3);
      const data = cache.current.get(at)!;
      const positions = livePositions(top, data.positions, data.lattice, buffer.current);
      a.current.renderer.current.setLive(first, top, positions, { repeat: drawOptions.repeat, cell: drawOptions.cell, atomScale: drawOptions.atomScale, polyOpacity: drawOptions.polyOpacity });
      return true;
    },
    [ensure, topologyFor],
  );

  const endLive = useCallback(() => {
    token.current++;
    cancelAnimationFrame(raf.current);
    mode.current = 'idle';
    topology.current = undefined;
    a.current.renderer.current?.endLive();
    setLive(false);
    setPlaying(false);
    setFrame(shownRef.current);
    a.current.onFrame(shownRef.current);
    setEpoch((n) => n + 1);
  }, []);

  const loop = useCallback(() => {
    let last = performance.now();
    /** When the counter of the bar was last updated (it need not follow every frame). */
    let counted = 0;
    const step = () => {
      const now = performance.now(); // not the timestamp of requestAnimationFrame, which can be a frame older
      if (mode.current !== 'playing') return;
      raf.current = requestAnimationFrame(step);
      const { fps, stride } = a.current;
      const interval = 1000 / Math.max(1, fps);
      if (now - last < interval - 2) return;
      const t = trajRef.current;
      if (!t) return;
      const by = Math.max(1, stride);
      // When drawing takes longer than the interval the frames in between are skipped, so that the speed stays the asked one.
      const behind = Math.min(MAX_SKIP, Math.max(1, Math.round((now - last) / interval)));
      let next = shownRef.current + by * behind;
      if (shownRef.current + by > t.header.frames - 1) {
        if (!a.current.loop) {
          endLive(); // stops at the last frame
          return;
        }
        next = 0; // and starts again
        shownRef.current = -by;
      }
      next = Math.min(next, t.header.frames - 1);
      // A frame asked for long ago and never received (a reply lost) is asked for again.
      const since = pending.current.get(next);
      if (since !== undefined && now - since > 1500) pending.current.delete(next);
      request(Array.from({ length: AHEAD }, (_, k) => next + k * by));
      if (!cache.current.has(next)) {
        // Not here yet: take the following frame if that is, else wait.
        next = shownRef.current + by;
        if (!cache.current.has(next)) return;
      }
      last = now;
      shownRef.current = next;
      drawLive(next);
      if (now - counted > 100) {
        counted = now;
        setShown(next);
      }
    };
    raf.current = requestAnimationFrame(step);
  }, [endLive, request]);

  const play = useCallback(async () => {
    const t = trajRef.current;
    if (!t || mode.current === 'playing' || t.header.frames < 2) return;
    // From the start again after the last frame.
    const from = shownRef.current >= t.header.frames - 1 ? 0 : shownRef.current;
    shownRef.current = from;
    setShown(from);
    mode.current = 'playing';
    setLive(true);
    setPlaying(true);
    const ok = await startLive(from, Math.max(50, 100 * Math.max(1, a.current.stride)));
    if (!ok || mode.current !== 'playing') {
      if (mode.current === 'playing') endLive();
      return;
    }
    loop();
  }, [endLive, loop, startLive]);

  const pause = useCallback(() => {
    if (mode.current !== 'idle') endLive();
  }, [endLive]);

  /** The slider: dragging shows frames live, releasing draws the frame in full. */
  const scrub = useCallback(
    async (value: number) => {
      const i = clamp(value);
      shownRef.current = i;
      setShown(i);
      if (mode.current === 'playing') {
        // Moving the slider while playing jumps to that frame and carries on.
        request([i]);
        return;
      }
      if (mode.current === 'idle') {
        mode.current = 'scrubbing';
        setLive(true);
        const ok = await startLive(i, frames);
        if (!ok || mode.current !== 'scrubbing') return;
      }
      await ensure([i]);
      if (mode.current === 'scrubbing' && shownRef.current === i) drawLive(i);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ensure, request, startLive, frames],
  );
  const release = useCallback(() => {
    if (mode.current === 'scrubbing') endLive();
  }, [endLive]);

  /** Handles the messages of a trajectory; returns false for any other message. */
  const handle = useCallback(
    (msg: Msg): boolean => {
      if (msg.type === 'update-trajectory') {
        const old = trajRef.current;
        const same = old && old.header.kind === msg.header.kind && old.header.atoms.length === msg.header.atoms.length;
        if (!same || (old && old.header.frames !== msg.header.frames)) {
          cache.current.clear();
          pending.current.clear();
          prepared.current = undefined;
        }
        const t: Trajectory = { header: msg.header, fileName: msg.fileName, settings: msg.settings };
        trajRef.current = t;
        setTraj(t);
        const at = Math.min(Math.max(0, shownRef.current), msg.header.frames - 1);
        if (mode.current === 'idle') {
          shownRef.current = at;
          setFrame(at);
          setShown(at);
        }
        request([at, at + 1, at + 2]);
        return true;
      }
      if (msg.type === 'frames') {
        for (const f of msg.frames as TrajectoryFrame[]) {
          pending.current.delete(f.index);
          const lattice = [[f.lattice[0], f.lattice[1], f.lattice[2]], [f.lattice[3], f.lattice[4], f.lattice[5]], [f.lattice[6], f.lattice[7], f.lattice[8]]] as FrameData['lattice'];
          cache.current.set(f.index, { positions: Float32Array.from(f.positions), lattice, label: f.label, atoms: f.atoms });
        }
        dropFar(shownRef.current);
        const w = waiters.current;
        waiters.current = [];
        w.forEach((fn) => fn());
        // Only a paused picture waits for frames to draw; playing and scrubbing read the cache themselves.
        if (mode.current === 'idle') setVersion((n) => n + 1);
        return true;
      }
      if (msg.type === 'select-trajectory') {
        setAtom(msg.atom >= 0 ? msg.atom : undefined);
        if (mode.current === 'idle' && trajRef.current) {
          const i = Math.min(Math.max(0, msg.frame), trajRef.current.header.frames - 1);
          shownRef.current = i;
          setFrame(i);
          setShown(i);
          request([i]);
        }
        return true;
      }
      return false;
    },
    [request],
  );

  // The frame shown when paused: asked for, drawn when it arrives.
  useEffect(() => {
    if (traj && mode.current === 'idle') request([frame, frame - 1, frame + 1]);
  }, [traj, frame, request]);

  // A setting that changes the picture while playing: sample again (the picture is made from the sampled frames).
  const key = JSON.stringify([args.sceneOptions, args.polyhedraCentres, args.drawOptions]);
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    if (mode.current === 'idle' || !trajRef.current) return;
    const kind = mode.current;
    void startLive(shownRef.current, spanOf(kind));
  }, [key, startLive]);

  // While paused the topology for playing from this frame is made in the background, so that play starts at once.
  useEffect(() => {
    if (!traj || traj.header.frames < 2 || live) return;
    const timer = setTimeout(() => {
      if (mode.current === 'idle') void topologyFor(frame, spanOf('playing'));
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traj, frame, live, key, args.stride, topologyFor]);

  useEffect(() => () => {
    token.current++;
    cancelAnimationFrame(raf.current);
  }, []);

  /** For rendering a video: frame `i` as a structure (waits for it), asking for the frames `ahead` too. */
  const fetchFrame = useCallback(
    async (i: number, ahead: number[]): Promise<ViewStructure | undefined> => {
      shownRef.current = i; // the frames farthest from here are the ones dropped when the cache is full
      request(ahead);
      await ensure([i]);
      return structureOf(i);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ensure, request],
  );
  /** After a video: back to the frame of the paused picture. */
  const restoreFrame = useCallback(() => {
    shownRef.current = frameRef.current;
  }, []);

  const data = cache.current.get(frame);
  const made = useMemo(() => (traj && data ? frameStructure(traj.header, data) : undefined), [traj, data]);
  // A frame still on its way keeps the last picture instead of blanking the viewer.
  const last = useRef<typeof made>();
  if (made) last.current = made;
  const structure = made ?? (traj ? last.current : undefined);
  const label = cache.current.get(live ? shown : frame)?.label ?? '';

  return { traj, frames, frame, shown, live, playing, epoch, atom, structure, label, play, pause, scrub, release, handle, fetchFrame, restoreFrame };
}
