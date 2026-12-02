import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEWER_SETTINGS } from '../src/core';

const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
const editors: { viewType: string; priority?: string; selector: { filenamePattern: string }[] }[] = pkg.contributes.customEditors;

describe('trajectory viewer contribution', () => {
  it('declares the trajectory viewer as an option for XDATCAR and XYZ files', () => {
    const e = editors.find((x) => x.viewType === 'dftune.trajectoryViewer');
    expect(e?.priority).toBe('option');
    expect(e?.selector.map((s) => s.filenamePattern).sort()).toEqual(['*.extxyz', '*.xyz', 'XDATCAR', 'XDATCAR.*', 'XDATCAR_*']);
  });
  it('leaves the structure viewer alone', () => {
    const e = editors.find((x) => x.viewType === 'dftune.structureViewer');
    expect(e?.priority).toBe('option');
    expect(e?.selector.some((s) => /XDATCAR|xyz/.test(s.filenamePattern))).toBe(false);
  });
  it('has the playback settings with the defaults of the viewer', () => {
    const props = pkg.contributes.configuration.properties;
    expect(props['dftune.viewer.playbackFps']).toMatchObject({ type: 'integer', default: DEFAULT_VIEWER_SETTINGS.playbackFps, minimum: 1, maximum: 60 });
    expect(props['dftune.viewer.playbackStride']).toMatchObject({ type: 'integer', default: DEFAULT_VIEWER_SETTINGS.playbackStride, minimum: 1, maximum: 10000 });
  });
  it('has the ffmpeg setting of the video export, empty by default', () => {
    expect(pkg.contributes.configuration.properties['dftune.viewer.ffmpegPath']).toMatchObject({ type: 'string', default: '' });
  });
});
