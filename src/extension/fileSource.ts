import { promises as fs } from 'node:fs';
import type { ByteSource } from '../core';

/** A file on disk read by byte range, for trajectories too big to hold as one string. */
export class FileSource implements ByteSource {
  size = 0;
  private opening: Promise<fs.FileHandle> | undefined;
  private closed = false;

  constructor(private readonly path: string) {}

  /** Opens the file (once) and takes its current size: call before indexing, again when the file changed. */
  async refresh(): Promise<void> {
    this.size = (await (await this.handle()).stat()).size;
  }

  /** The bytes as Latin-1 text, so that an offset in the text is an offset in the file. */
  async read(start: number, length: number): Promise<string> {
    const handle = await this.handle();
    const length_ = Math.max(0, Math.min(length, this.size - start));
    const buffer = Buffer.allocUnsafe(length_);
    let done = 0;
    while (done < length_) {
      const { bytesRead } = await handle.read(buffer, done, length_ - done, start + done);
      if (bytesRead === 0) break;
      done += bytesRead;
    }
    return buffer.toString('latin1', 0, done);
  }

  private handle(): Promise<fs.FileHandle> {
    if (this.closed) return Promise.reject(new Error('The file is closed.'));
    this.opening ??= fs.open(this.path, 'r');
    return this.opening;
  }

  async close(): Promise<void> {
    this.closed = true;
    const opening = this.opening;
    this.opening = undefined;
    await (await opening?.catch(() => undefined))?.close().catch(() => undefined);
  }
}
