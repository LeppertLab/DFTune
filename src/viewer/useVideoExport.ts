// Rendering the trajectory to a video: every frame is drawn in full (the bonds and polyhedra of that very frame, as
// when paused), turned into an image and sent to the extension, which hands it to ffmpeg. The camera stays as it is.

import { useCallback, useRef, useState } from 'react';
import type { FromWebview, ToWebviewStructure } from '../extension/messages';
import { buildPolyhedra } from '../core/structure/polyhedra';
import { buildScene, type SceneOptions, type ViewStructure } from '../core/structure/view';
import { vscode } from '../webview/vscode';
import type { StructureRenderer } from './renderer';

export interface ExportProgress {
  done: number;
  total: number;
  /** Seconds left, once there is enough to tell. */
  remaining?: number;
}

export interface ExportArgs {
  renderer: React.MutableRefObject<StructureRenderer | undefined>;
  /** The CSS colour behind the structure (the editor's background). */
  background: () => string;
  /** The frames of the video: every `stride`-th of `frames`. */
  frames: number;
  stride: number;
  fps: number;
  sceneOptions: SceneOptions;
  polyhedra: boolean;
  polyhedraCentres: string[];
  drawOptions: { repeat: [number, number, number]; cell: boolean; atomScale: number; polyOpacity: number };
  fetchFrame: (i: number, ahead: number[]) => Promise<ViewStructure | undefined>;
  /** Before it starts (stop playing) and after it ends (draw the paused frame again). */
  onStart: () => void;
  onEnd: () => void;
  /** A failure or the like, to tell the user. */
  onMessage: (message: string) => void;
}

const AHEAD = 24;

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('could not read the image'));
    reader.readAsDataURL(blob);
  });
}

export function useVideoExport(args: ExportArgs) {
  const [progress, setProgress] = useState<ExportProgress>();
  const a = useRef(args);
  a.current = args;
  /** Waits for the next status message of the extension. */
  const waiting = useRef<((s: Extract<ToWebviewStructure, { type: 'export-status' }>) => void) | undefined>();
  const cancelled = useRef(false);

  const next = () =>
    new Promise<Extract<ToWebviewStructure, { type: 'export-status' }>>((resolve) => {
      waiting.current = resolve;
    });
  const send = (msg: FromWebview) => vscode.postMessage(msg);

  /** Takes the status messages of the extension; returns false for any other message. */
  const handle = useCallback((msg: ToWebviewStructure): boolean => {
    if (msg.type !== 'export-status') return false;
    const resolve = waiting.current;
    waiting.current = undefined;
    resolve?.(msg);
    return true;
  }, []);

  const start = useCallback(async () => {
    const cfg = a.current;
    const renderer = cfg.renderer.current;
    if (!renderer || progress) return;
    cancelled.current = false;
    cfg.onStart();
    setProgress({ done: 0, total: 0 });
    try {
      const ready = next();
      send({ type: 'export-start', fps: cfg.fps });
      const first = await ready;
      if (first.status !== 'ready') {
        if (first.status === 'error') cfg.onMessage(first.message ?? 'The video could not be started.');
        return;
      }
      const indices: number[] = [];
      for (let i = 0; i < cfg.frames; i += Math.max(1, cfg.stride)) indices.push(i);
      const began = performance.now();
      for (let k = 0; k < indices.length; k++) {
        if (cancelled.current) break;
        const c = a.current;
        const structure = await c.fetchFrame(indices[k], indices.slice(k + 1, k + 1 + AHEAD));
        if (cancelled.current) break;
        if (!structure) throw new Error(`Frame ${indices[k] + 1} could not be read.`);
        const scene = buildScene(structure, c.sceneOptions);
        const polyhedra = c.polyhedra ? buildPolyhedra(scene, c.polyhedraCentres) : [];
        renderer.set(structure, scene, { repeat: c.drawOptions.repeat, cell: c.drawOptions.cell, atomScale: c.drawOptions.atomScale, polyhedra, polyOpacity: c.drawOptions.polyOpacity }, false);
        const { blob, extension } = await renderer.snapshot(c.background());
        const reply = next();
        send({ type: 'export-frame', data: await base64(blob), extension });
        const status = await reply;
        if (status.status === 'error') throw new Error(status.message ?? 'The video could not be written.');
        const done = k + 1;
        const elapsed = (performance.now() - began) / 1000;
        setProgress({ done, total: indices.length, remaining: done >= 3 ? (elapsed / done) * (indices.length - done) : undefined });
      }
      if (cancelled.current) return;
      const finished = next();
      send({ type: 'export-finish' });
      const end = await finished;
      if (end.status === 'error') throw new Error(end.message ?? 'The video could not be finished.');
    } catch (e) {
      if (!cancelled.current) {
        send({ type: 'export-cancel' });
        cfg.onMessage(e instanceof Error ? e.message : String(e));
      }
    } finally {
      waiting.current = undefined;
      setProgress(undefined);
      cfg.onEnd();
    }
  }, [progress]);

  const cancel = useCallback(() => {
    if (!progress) return;
    cancelled.current = true;
    send({ type: 'export-cancel' });
    // A frame being waited for ends the wait.
    waiting.current?.({ type: 'export-status', status: 'cancelled' });
  }, [progress]);

  return { progress, active: !!progress, start, cancel, handle };
}
