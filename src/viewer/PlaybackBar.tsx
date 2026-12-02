import { useRef } from 'react';

// The bar along the bottom of the viewer for a trajectory: play/pause, the frame slider, the frame counter, the speed
// (frames per second) and the stride (every Nth frame). Speed and stride are `dftune.viewer` settings: they follow the
// slider and are kept when it is released.

const n = (x: number) => x.toLocaleString('en-US');

export interface PlaybackBarProps {
  frames: number;
  /** 0-based frame shown. */
  frame: number;
  label: string;
  playing: boolean;
  fps: number;
  stride: number;
  loop: boolean;
  onLoop: (loop: boolean) => void;
  /** Rendering a video: how far it is, or nothing when it is not. */
  rendering?: { done: number; total: number; remaining?: number };
  onRender: () => void;
  onCancelRender: () => void;
  onPlay: () => void;
  onPause: () => void;
  onScrub: (frame: number) => void;
  onRelease: () => void;
  onFps: (fps: number) => void;
  onStride: (stride: number) => void;
  onKeep: (key: 'playbackFps' | 'playbackStride') => void;
}

/** 75 -> `1 min`, 4000 -> `1 h 7 min`. */
function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function PlaybackBar(p: PlaybackBarProps) {
  // The counter keeps the width of the longest text it has shown, so the slider next to it does not change size.
  const text = `${n(p.frame + 1)} / ${n(p.frames)}${p.label ? ` · ${p.label}` : ''}`;
  const widest = useRef({ frames: p.frames, chars: 0 });
  if (widest.current.frames !== p.frames) widest.current = { frames: p.frames, chars: 0 };
  widest.current.chars = Math.max(widest.current.chars, text.length, `${n(p.frames)} / ${n(p.frames)}`.length);
  const keyUp = (key: 'playbackFps' | 'playbackStride') => (e: React.KeyboardEvent) => /^(Arrow|Home|End|Page|Enter)/.test(e.key) && p.onKeep(key);
  return (
    <div className="playback" role="group" aria-label="Trajectory playback">
      <button className="play" disabled={!!p.rendering} title={p.playing ? 'Pause' : 'Play'} aria-label={p.playing ? 'Pause' : 'Play'} onClick={p.playing ? p.onPause : p.onPlay}>
        {p.playing ? '❚❚' : '▶'}
      </button>
      <button className={`loop${p.loop ? ' on' : ''}`} title={p.loop ? 'Looping: playback starts again after the last frame' : 'Loop: start again after the last frame'} disabled={!!p.rendering} aria-label="Loop" aria-pressed={p.loop} onClick={() => p.onLoop(!p.loop)}>
        ↻
      </button>
      <input
        className="frame-slider"
        type="range"
        aria-label="Frame"
        disabled={!!p.rendering}
        min={0}
        max={Math.max(0, p.frames - 1)}
        step={Math.max(1, p.stride)}
        value={p.frame}
        onChange={(e) => p.onScrub(Number(e.target.value))}
        onPointerUp={p.onRelease}
        onKeyUp={(e) => /^(Arrow|Home|End|Page)/.test(e.key) && p.onRelease()}
      />
      <span className="frame-count" style={{ minWidth: `${widest.current.chars}ch` }} title="Frame number and, when the file gives it, the step or time">
        {n(p.frame + 1)} / {n(p.frames)}
        {p.label && <span className="muted"> · {p.label}</span>}
      </span>
      <label title="Frames shown per second while playing (dftune.viewer.playbackFps)">
        Speed
        <input type="range" min={1} max={60} step={1} disabled={!!p.rendering} value={p.fps} onChange={(e) => p.onFps(Number(e.target.value))} onPointerUp={() => p.onKeep('playbackFps')} onKeyUp={keyUp('playbackFps')} />
        {p.fps} fps
      </label>
      <label title="Show every Nth frame (dftune.viewer.playbackStride)">
        Every
        <input
          type="number"
          disabled={!!p.rendering}
          min={1}
          max={10000}
          value={p.stride}
          onChange={(e) => p.onStride(Math.min(10000, Math.max(1, Math.round(Number(e.target.value) || 1))))}
          onBlur={() => p.onKeep('playbackStride')}
          onKeyUp={keyUp('playbackStride')}
        />
        frame
      </label>
      {p.rendering ? (
        <>
          <span className="render-progress" role="status">
            Rendering {n(p.rendering.done)} / {n(p.rendering.total)}
            {p.rendering.remaining !== undefined && <span className="muted"> · {duration(p.rendering.remaining)} left</span>}
          </span>
          <button className="render" onClick={p.onCancelRender}>
            Cancel
          </button>
        </>
      ) : (
        <button className="render" title="Render the whole trajectory to an H.264 video next to the file, with the speed and stride set here (needs ffmpeg)" onClick={p.onRender}>
          Render video
        </button>
      )}
    </div>
  );
}
