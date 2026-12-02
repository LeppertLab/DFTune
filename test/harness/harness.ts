// Runs the builder webview in a plain browser by standing in for the extension host:
// it serves a fixture INCAR/POSCAR and applies `setTags` messages with the same core code.

import { atomOffsets, detectProgram, indexTrajectory, readFrameData, readKpoints, readPoscar, readPotcar, setTags, setVariables, trajectoryHeader, trajectoryKindOf, DEFAULT_VIEWER_SETTINGS } from '../../src/core';
import type { FromWebview, ToWebview, ToWebviewQe, ToWebviewStructure } from '../../src/extension/messages';

declare global {
  interface Window {
    acquireVsCodeApi(): unknown;
    /** Current INCAR text, for inspection from the console or tests. */
    incarText(): string;
  }
}

const params = new URLSearchParams(location.search);
const incarName = params.get('incar') ?? 'INCAR';

/** ?app=qe&input=fe.relax.in: the Quantum ESPRESSO builder with a fixture from test/fixtures/qe. */
async function mainQe() {
  const name = params.get('input') ?? 'si.scf.in';
  let text = await (await fetch(`/test/fixtures/qe/${name}`)).text();
  let state: unknown;
  const send = () => window.postMessage({ type: 'update-qe', text, fileName: `test/fixtures/qe/${name}` } satisfies ToWebviewQe, '*');
  window.incarText = () => text;
  window.acquireVsCodeApi = () => ({
    postMessage(msg: FromWebview) {
      if (msg.type === 'ready') send();
      if (msg.type === 'qeSet') {
        text = setVariables(text, detectProgram(text) ?? 'pw', msg.changes);
        console.log('qeSet', JSON.stringify(msg.changes));
        send();
      }
      if (msg.type === 'applyEdit' && msg.text === text) {
        text = text.slice(0, msg.edit.start) + msg.edit.text + text.slice(msg.edit.end);
        send();
      }
      if (msg.type === 'reveal') console.log('reveal', msg.offset, msg.end);
    },
    getState: () => state,
    setState: (s: unknown) => (state = s),
  });
  document.getElementById('root')!.dataset.app = 'qe';
  const script = document.createElement('script');
  script.src = '/dist/webview.js';
  document.body.appendChild(script);
}

/** ?app=viewer&file=POSCAR (or qe/si.scf.in): the structure viewer with a fixture. */
async function mainViewer() {
  const name = params.get('file') ?? 'POSCAR';
  const text = await (await fetch(`/test/fixtures/${name}`)).text();
  const format = name.startsWith('qe/') ? 'qe' : 'poscar';
  const send = () => window.postMessage({ type: 'update-structure', text, fileName: `test/fixtures/${name}`, format } satisfies ToWebviewStructure, '*');
  let state: unknown;
  window.acquireVsCodeApi = () => ({
    postMessage(msg: FromWebview) {
      if (msg.type === 'ready') send();
      if (msg.type === 'reveal') console.log('reveal', JSON.stringify(text.slice(msg.offset, msg.end)));
    },
    getState: () => state,
    setState: (s: unknown) => (state = s),
  });
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/dist/viewer.css';
  document.head.appendChild(css);
  const script = document.createElement('script');
  script.src = '/dist/viewer.js';
  document.body.appendChild(script);
}

/** ?app=viewer&traj=demo/09-trajectories/XDATCAR_short (a path from the repo root): a trajectory, with this page as the extension host. */
async function mainTrajectory(path: string) {
  const text = await (await fetch(`/${path}`)).text();
  const kind = trajectoryKindOf(path) ?? 'xdatcar';
  const index = indexTrajectory(text, kind);
  if ('error' in index) throw new Error(index.error);
  const settings = { ...DEFAULT_VIEWER_SETTINGS };
  const send = (msg: ToWebviewStructure) => window.postMessage(msg, '*');
  let state: unknown;
  window.acquireVsCodeApi = () => ({
    postMessage(msg: FromWebview) {
      if (msg.type === 'ready') send({ type: 'update-trajectory', fileName: path, header: trajectoryHeader(index), settings });
      if (msg.type === 'get-frames') {
        const frames = msg.indices.filter((i) => i >= 0 && i < index.frames).slice(0, 400).map((i) => {
          const f = readFrameData(text, index, i);
          return { index: i, positions: Array.from(f.positions), lattice: f.lattice.flat(), label: f.label, atoms: f.atoms };
        });
        setTimeout(() => send({ type: 'frames', frames }), 5);
      }
      if (msg.type === 'set-viewer-setting') {
        (settings as Record<string, unknown>)[msg.key] = msg.value;
        send({ type: 'update-trajectory', fileName: path, header: trajectoryHeader(index), settings: { ...settings } });
      }
      if (msg.type === 'reveal-atom') console.log('reveal', msg.frame, msg.atom, JSON.stringify(((o) => o && text.slice(o.start, o.end))(atomOffsets(text, index, msg.frame, msg.atom))));
    },
    getState: () => state,
    setState: (s: unknown) => (state = s),
  });
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/dist/viewer.css';
  document.head.appendChild(css);
  const script = document.createElement('script');
  script.src = '/dist/viewer.js';
  document.body.appendChild(script);
}

async function main() {
  if (params.get('app') === 'qe') return mainQe();
  if (params.get('app') === 'viewer') return params.get('traj') ? mainTrajectory(params.get('traj')!) : mainViewer();
  let text = await (await fetch(`/test/fixtures/${incarName}`)).text();
  const poscarResponse = await fetch('/test/fixtures/POSCAR');
  const poscarInfo = poscarResponse.ok && params.get('poscar') !== 'none' ? readPoscar(await poscarResponse.text()) : undefined;
  // ?kpoints=KPOINTS.bands picks another fixture, ?kpoints=none simulates a directory without one.
  const kpointsName = params.get('kpoints') ?? 'KPOINTS';
  const kpointsResponse = kpointsName === 'none' ? undefined : await fetch(`/test/fixtures/${kpointsName}`);
  const kpointsInfo = kpointsResponse?.ok ? readKpoints(await kpointsResponse.text()) : undefined;
  // ?potcar=none simulates a directory without a POTCAR.
  const potcarResponse = params.get('potcar') === 'none' ? undefined : await fetch('/test/fixtures/POTCAR.headers');
  const potcarEntries = potcarResponse?.ok ? readPotcar(await potcarResponse.text()) : undefined;
  let state: unknown;

  const send = () => {
    const message: ToWebview = {
      type: 'update',
      text,
      fileName: `test/fixtures/${incarName}`,
      poscar: poscarInfo && { ...poscarInfo, fileName: 'POSCAR' },
      kpoints: kpointsInfo ? { ...kpointsInfo, fileName: kpointsName } : null,
      potcar: potcarEntries && { fileName: 'POTCAR', entries: potcarEntries },
    };
    window.postMessage(message, '*');
  };

  window.incarText = () => text;
  window.acquireVsCodeApi = () => ({
    postMessage(msg: FromWebview) {
      if (msg.type === 'ready') send();
      if (msg.type === 'setTags') {
        text = setTags(text, msg.changes);
        console.log('setTags', JSON.stringify(msg.changes));
        send();
      }
      if (msg.type === 'applyEdit' && msg.text === text) {
        text = text.slice(0, msg.edit.start) + msg.edit.text + text.slice(msg.edit.end);
        console.log('applyEdit', JSON.stringify(msg.edit));
        send();
      }
      if (msg.type === 'reveal') console.log('reveal', msg.offset, msg.end);
    },
    getState: () => state,
    setState: (s: unknown) => (state = s),
  });

  const script = document.createElement('script');
  script.src = '/dist/webview.js';
  document.body.appendChild(script);
}

main();
