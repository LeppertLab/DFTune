import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ffmpegArguments, ffmpegWorks, outputPath, VideoExport } from '../src/extension/videoExport';

const dir = () => mkdtempSync(join(tmpdir(), 'dftune-video-'));

/** A stand-in for ffmpeg: `-version` works; otherwise it copies stdin to the last argument (or fails when asked to). */
function fakeFfmpeg(folder: string, behaviour: 'copy' | 'fail' = 'copy'): string {
  const path = join(folder, 'fake-ffmpeg');
  writeFileSync(
    path,
    `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
if (args[0] === '-version') process.exit(0);
if (${behaviour === 'fail' ? 'true' : 'false'}) { process.stderr.write('Unknown encoder libx264'); process.exit(1); }
const out = fs.createWriteStream(args[args.length - 1]);
process.stdin.pipe(out);
out.on('close', () => process.exit(0));
`,
  );
  chmodSync(path, 0o755);
  return path;
}

describe('video export', () => {
  it('names the video after the trajectory and numbers it when taken', () => {
    expect(outputPath('/a/XDATCAR', '.mp4', () => false)).toBe('/a/XDATCAR.mp4');
    expect(outputPath('/a/XDATCAR.NVT.vasp', '.mp4', () => false)).toBe('/a/XDATCAR.NVT.mp4');
    expect(outputPath('/a/run.extxyz', '.mp4', () => false)).toBe('/a/run.mp4');
    const taken = new Set(['/a/XDATCAR.mp4', '/a/XDATCAR (2).mp4']);
    expect(outputPath('/a/XDATCAR', '.mp4', (p) => taken.has(p))).toBe('/a/XDATCAR (3).mp4');
  });

  it('asks ffmpeg for an H.264 mp4 of even size from piped images', () => {
    const args = ffmpegArguments(30, '/a/out.mp4.part');
    expect(args.join(' ')).toContain('-f image2pipe -framerate 30 -i -');
    expect(args).toContain('libx264');
    expect(args).toContain('yuv420p');
    expect(args.join(' ')).toContain('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    expect(args.at(-1)).toBe('/a/out.mp4.part');
  });

  it('finds out whether an ffmpeg runs', async () => {
    const d = dir();
    expect(await ffmpegWorks(fakeFfmpeg(d))).toBe(true);
    expect(await ffmpegWorks(join(d, 'no-such-ffmpeg'))).toBe(false);
  });

  it('pipes the frames to ffmpeg and puts the video next to the trajectory', async () => {
    const d = dir();
    const exp = await VideoExport.toVideo({ source: join(d, 'XDATCAR'), fps: 15, ffmpegPath: fakeFfmpeg(d) });
    for (const n of [1, 2, 3]) await exp.write(Buffer.alloc(100_000, n));
    const done = await exp.finish();
    expect(done).toMatchObject({ mode: 'video', output: join(d, 'XDATCAR.mp4'), frames: 3 });
    expect(readFileSync(done.output).length).toBe(300_000);
    expect(existsSync(`${done.output}.part`)).toBe(false);
  });

  it('removes what it wrote when cancelled', async () => {
    const d = dir();
    const exp = await VideoExport.toVideo({ source: join(d, 'XDATCAR'), fps: 15, ffmpegPath: fakeFfmpeg(d) });
    await exp.write(Buffer.alloc(1000));
    await exp.cancel();
    expect(readdirSync(d).filter((f) => f.startsWith('XDATCAR'))).toEqual([]);
  });

  it('reports why ffmpeg stopped, and leaves nothing behind', async () => {
    const d = dir();
    const exp = await VideoExport.toVideo({ source: join(d, 'XDATCAR'), fps: 15, ffmpegPath: fakeFfmpeg(d, 'fail') });
    let message = '';
    try {
      for (let i = 0; i < 50; i++) await exp.write(Buffer.alloc(100_000));
      await exp.finish();
    } catch (e) {
      message = String(e);
    }
    expect(message).toContain('Unknown encoder libx264');
    expect(readdirSync(d).filter((f) => f.startsWith('XDATCAR'))).toEqual([]);
  });

  it('saves the frames in a folder, with the command that makes the video', async () => {
    const d = dir();
    const exp = await VideoExport.toFrames({ source: join(d, 'XDATCAR'), fps: 24, ffmpegPath: '' });
    await exp.write(Buffer.from('a'));
    await exp.write(Buffer.from('b'));
    const done = await exp.finish();
    expect(done.mode).toBe('frames');
    expect(readdirSync(done.output)).toEqual(['frame_000001.webp', 'frame_000002.webp']);
    expect(done.command).toContain('-framerate 24');
    expect(done.command).toContain('frame_%06d.webp');
    expect(done.command).toContain('XDATCAR.mp4');
  });
});
