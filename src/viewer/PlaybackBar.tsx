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
  onPlay: () => void;
  onPause: () => void;
  onScrub: (frame: number) => void;
  onRelease: () => void;
  onFps: (fps: number) => void;
  onStride: (stride: number) => void;
  onKeep: (key: 'playbackFps' | 'playbackStride') => void;
}

export function PlaybackBar(p: PlaybackBarProps) {
  const keyUp = (key: 'playbackFps' | 'playbackStride') => (e: React.KeyboardEvent) => /^(Arrow|Home|End|Page|Enter)/.test(e.key) && p.onKeep(key);
  return (
    <div className="playback" role="group" aria-label="Trajectory playback">
      <button className="play" title={p.playing ? 'Pause' : 'Play'} aria-label={p.playing ? 'Pause' : 'Play'} onClick={p.playing ? p.onPause : p.onPlay}>
        {p.playing ? '❚❚' : '▶'}
      </button>
      <button className={`loop${p.loop ? ' on' : ''}`} title={p.loop ? 'Looping: playback starts again after the last frame' : 'Loop: start again after the last frame'} aria-label="Loop" aria-pressed={p.loop} onClick={() => p.onLoop(!p.loop)}>
        ↻
      </button>
      <input
        className="frame-slider"
        type="range"
        aria-label="Frame"
        min={0}
        max={Math.max(0, p.frames - 1)}
        step={Math.max(1, p.stride)}
        value={p.frame}
        onChange={(e) => p.onScrub(Number(e.target.value))}
        onPointerUp={p.onRelease}
        onKeyUp={(e) => /^(Arrow|Home|End|Page)/.test(e.key) && p.onRelease()}
      />
      <span className="frame-count" title="Frame number and, when the file gives it, the step or time">
        {n(p.frame + 1)} / {n(p.frames)}
        {p.label && <span className="muted"> · {p.label}</span>}
      </span>
      <label title="Frames shown per second while playing (dftune.viewer.playbackFps)">
        Speed
        <input type="range" min={1} max={60} step={1} value={p.fps} onChange={(e) => p.onFps(Number(e.target.value))} onPointerUp={() => p.onKeep('playbackFps')} onKeyUp={keyUp('playbackFps')} />
        {p.fps} fps
      </label>
      <label title="Show every Nth frame (dftune.viewer.playbackStride)">
        Every
        <input
          type="number"
          min={1}
          max={10000}
          value={p.stride}
          onChange={(e) => p.onStride(Math.min(10000, Math.max(1, Math.round(Number(e.target.value) || 1))))}
          onBlur={() => p.onKeep('playbackStride')}
          onKeyUp={keyUp('playbackStride')}
        />
        frame
      </label>
    </div>
  );
}
