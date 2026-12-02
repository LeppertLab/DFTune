// Writes the frames of a trajectory that the viewer renders to a video: they are piped to ffmpeg (H.264, mp4), or, when
// there is no ffmpeg, saved as image files in a folder next to the trajectory. Free of the `vscode` module so that it
// can be tested.

import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { existsSync, promises as fs } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';

export interface ExportRequest {
  /** The trajectory file (a path on the machine of the extension host). */
  source: string;
  fps: number;
  /** The ffmpeg to run (`dftune.viewer.ffmpegPath`); empty for the one on the PATH. */
  ffmpegPath: string;
}

export interface ExportResult {
  mode: 'video' | 'frames';
  /** The video, or the folder of frames. */
  output: string;
  frames: number;
  /** For the frames: the ffmpeg command that makes the video of them. */
  command?: string;
}

/** `name.mp4` next to the trajectory (`XDATCAR.NVT.vasp` becomes `XDATCAR.NVT.mp4`), numbered `name (2).mp4` when taken. */
export function outputPath(source: string, extension: string, exists: (p: string) => boolean = existsSync): string {
  const base = basename(source);
  const known = /^(vasp|xyz|extxyz|txt|dat|out|log|md)$/i.test(extname(base).slice(1));
  const name = known ? base.slice(0, base.length - extname(base).length) : base;
  const dir = dirname(source);
  const make = (n: number) => join(dir, `${name}${n > 1 ? ` (${n})` : ''}${extension}`);
  let n = 1;
  while (exists(make(n))) n++;
  return make(n);
}

export function ffmpegArguments(fps: number, output: string): string[] {
  return [
    '-hide_banner',
    '-loglevel', 'error',
    '-y',
    '-f', 'image2pipe',
    '-framerate', String(fps),
    '-i', '-',
    // H.264 needs even sizes.
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v', 'libx264',
    '-crf', '16',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-f', 'mp4',
    output,
  ];
}

/** The command that makes the video of saved frames (for the message that comes with them). */
export function framesCommand(folder: string, extension: string, fps: number, video: string): string {
  const q = (s: string) => (/[\s"']/.test(s) ? JSON.stringify(s) : s);
  return `ffmpeg -framerate ${fps} -i ${q(join(folder, `frame_%06d${extension}`))} -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -crf 16 -pix_fmt yuv420p ${q(video)}`;
}

/** Whether `ffmpeg -version` runs. */
export function ffmpegWorks(ffmpeg: string, timeout = 8000): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (!done) {
        done = true;
        resolve(ok);
      }
    };
    try {
      const p = spawn(ffmpeg || 'ffmpeg', ['-version'], { stdio: 'ignore' });
      const timer = setTimeout(() => (p.kill(), finish(false)), timeout);
      p.on('error', () => finish(false));
      p.on('exit', (code) => (clearTimeout(timer), finish(code === 0)));
    } catch {
      finish(false);
    }
  });
}

export class VideoExport {
  private count = 0;
  private extension = '.webp';
  private failure?: Error;
  private exited?: Promise<number | null>;
  private stderr = '';
  private proc?: ChildProcessByStdio<Writable, null, Readable>;
  private closed = false;

  private constructor(
    private readonly mode: 'video' | 'frames',
    private readonly request: ExportRequest,
    /** The video being written (renamed when it is whole), or the folder of frames. */
    private readonly target: string,
    private readonly final: string,
  ) {}

  /** Starts an ffmpeg that takes the frames. Rejects when it cannot be run. */
  static async toVideo(request: ExportRequest): Promise<VideoExport> {
    const final = outputPath(request.source, '.mp4');
    const target = `${final}.part`;
    const exp = new VideoExport('video', request, target, final);
    const proc = spawn(request.ffmpegPath || 'ffmpeg', ffmpegArguments(request.fps, target), { stdio: ['pipe', 'ignore', 'pipe'] });
    exp.proc = proc;
    proc.stderr.on('data', (d: Buffer) => (exp.stderr = (exp.stderr + d.toString()).slice(-2000)));
    proc.stdin.on('error', (e) => (exp.failure ??= e));
    exp.exited = new Promise((resolve) => {
      proc.on('error', (e) => {
        exp.failure ??= e;
        resolve(null);
      });
      proc.on('exit', (code) => resolve(code));
    });
    void exp.exited.then((code) => {
      if (!exp.closed && code !== 0) exp.failure ??= new Error(`ffmpeg stopped${exp.stderr ? `: ${exp.stderr.trim()}` : ''}`);
    });
    return exp;
  }

  /** Saves the frames as files in a new folder next to the trajectory. */
  static async toFrames(request: ExportRequest): Promise<VideoExport> {
    const video = outputPath(request.source, '.mp4');
    const folder = video.replace(/\.mp4$/, '') + ' frames';
    let dir = folder;
    for (let n = 2; existsSync(dir); n++) dir = `${folder} (${n})`;
    await fs.mkdir(dir, { recursive: true });
    return new VideoExport('frames', request, dir, video);
  }

  /** Adds one frame (an image file's bytes) and resolves when it has been taken: the caller waits before sending the next. */
  async write(data: Buffer, extension = '.webp'): Promise<void> {
    if (this.failure) throw await this.explain();
    this.count++;
    if (this.mode === 'frames') {
      this.extension = extension;
      await fs.writeFile(join(this.target, `frame_${String(this.count).padStart(6, '0')}${extension}`), data);
      return;
    }
    const stdin = this.proc!.stdin;
    if (!stdin.write(data)) {
      await new Promise<void>((resolve) => {
        const done = () => {
          stdin.off('drain', done);
          stdin.off('close', done);
          resolve();
        };
        stdin.once('drain', done);
        stdin.once('close', done);
      });
    }
    if (this.failure) throw await this.explain();
  }

  /** The failure, with what ffmpeg said when it stopped (a broken pipe alone says nothing). */
  private async explain(): Promise<Error> {
    if (this.exited) await Promise.race([this.exited, new Promise((r) => setTimeout(r, 1000))]);
    return this.stderr.trim() ? new Error(`ffmpeg stopped: ${this.stderr.trim()}`) : (this.failure ?? new Error('ffmpeg stopped'));
  }

  /** Ends the video (or the folder of frames) and says where it is. */
  async finish(): Promise<ExportResult> {
    if (this.mode === 'frames') {
      return { mode: 'frames', output: this.target, frames: this.count, command: framesCommand(this.target, this.extension, this.request.fps, this.final) };
    }
    this.proc!.stdin.end();
    const code = await this.exited;
    this.closed = true;
    if (this.failure || code !== 0) {
      await fs.rm(this.target, { force: true });
      throw await this.explain();
    }
    await fs.rename(this.target, this.final);
    return { mode: 'video', output: this.final, frames: this.count };
  }

  /** Stops, and removes what was written. */
  async cancel(): Promise<void> {
    this.closed = true;
    if (this.mode === 'frames') {
      await fs.rm(this.target, { recursive: true, force: true });
      return;
    }
    this.proc!.kill();
    await this.exited;
    await fs.rm(this.target, { force: true });
  }
}

