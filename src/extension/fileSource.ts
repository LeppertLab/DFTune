import { promises as fs } from 'node:fs';
import type { ByteSource } from '../core';

/** A file on disk read by byte range, for trajectories too big to hold as one string. */
export class FileSource implements ByteSource {
  size = 0;
  private handle: fs.FileHandle | undefined;

  constructor(private readonly path: string) {}

  /** Opens the file (once) and takes its current size: call before indexing, again when the file changed. */
  async refresh(): Promise<void> {
    this.handle ??= await fs.open(this.path, 'r');
    this.size = (await this.handle.stat()).size;
  }

  /** The bytes as Latin-1 text, so that an offset in the text is an offset in the file. */
  async read(start: number, length: number): Promise<string> {
    if (!this.handle) await this.refresh();
    const length_ = Math.max(0, Math.min(length, this.size - start));
    const buffer = Buffer.allocUnsafe(length_);
    let done = 0;
    while (done < length_) {
      const { bytesRead } = await this.handle!.read(buffer, done, length_ - done, start + done);
      if (bytesRead === 0) break;
      done += bytesRead;
    }
    return buffer.toString('latin1', 0, done);
  }

  async close(): Promise<void> {
    const h = this.handle;
    this.handle = undefined;
    await h?.close().catch(() => undefined);
  }
}
