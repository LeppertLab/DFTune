import * as vscode from 'vscode';
import { atomOffsets, DEFAULT_VIEWER_SETTINGS, frameAt, indexTrajectory, readFrameData, trajectoryHeader, trajectoryKindOf, type StructureFormat, type TrajectoryIndex, type ViewerSettings } from '../core';
import { builderHtml } from './builderHtml';
import { textColumn } from './incarEditor';
import { findPotcar } from './inputs';
import type { FromWebview, ToWebviewStructure, TrajectoryFrame } from './messages';

export const STRUCTURE_VIEW_TYPE = 'dftune.structureViewer';
export const TRAJECTORY_VIEW_TYPE = 'dftune.trajectoryViewer';

/** The view type that opens a file: the trajectory viewer for an XDATCAR or XYZ, else the structure viewer. */
export function viewTypeFor(uri: vscode.Uri): string {
  return trajectoryKindOf(uri.path) ? TRAJECTORY_VIEW_TYPE : STRUCTURE_VIEW_TYPE;
}

/** POSCAR/CONTCAR or pw.x input, from the language or else from the text. */
export function structureFormat(document: vscode.TextDocument): StructureFormat {
  if (document.languageId === 'qe') return 'qe';
  if (document.languageId === 'poscar') return 'poscar';
  return /^\s*&/m.test(document.getText().split('\n').find((l) => l.trim()) ?? '') ? 'qe' : 'poscar';
}

/** The `dftune.viewer.*` settings, with the defaults for what is missing or of the wrong type. */
export function viewerSettings(uri?: vscode.Uri): ViewerSettings {
  const c = vscode.workspace.getConfiguration('dftune.viewer', uri);
  const d = DEFAULT_VIEWER_SETTINGS;
  const number = (key: string, fallback: number, min: number, max: number) => {
    const v = c.get<number>(key);
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  };
  const flag = (key: string, fallback: boolean) => {
    const v = c.get<unknown>(key);
    return typeof v === 'boolean' ? v : fallback;
  };
  const lengths = c.get<Record<string, unknown>>('bondLengths');
  const bondLengths: ViewerSettings['bondLengths'] = {};
  for (const [k, v] of Object.entries(lengths && typeof lengths === 'object' ? lengths : {})) if (v === false || (typeof v === 'number' && v >= 0)) bondLengths[k] = v;
  const centres = c.get<unknown>('polyhedraCentres');
  return {
    bonds: flag('bonds', d.bonds),
    unitCell: flag('unitCell', d.unitCell),
    atomSize: number('atomSize', d.atomSize, 0.4, 2),
    polyhedra: flag('polyhedra', d.polyhedra),
    polyhedraCentres: Array.isArray(centres) ? centres.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : d.polyhedraCentres,
    polyhedraOpacity: number('polyhedraOpacity', d.polyhedraOpacity, 0, 1),
    bondTolerance: number('bondTolerance', d.bondTolerance, 0, 1.5),
    bondLengths,
    adaptiveBonds: flag('adaptiveBonds', d.adaptiveBonds),
    searchMargin: number('searchMargin', d.searchMargin, 0, 10),
    searchDepth: Math.round(number('searchDepth', d.searchDepth, 0, 6)),
    playbackFps: Math.round(number('playbackFps', d.playbackFps, 1, 60)),
    playbackStride: Math.round(number('playbackStride', d.playbackStride, 1, 10000)),
  };
}

/**
 * A read-only 3D view of the structure in a POSCAR, CONTCAR or pw.x input. It follows the text as
 * it is edited; clicking an atom selects its line in the text editor.
 */
export class StructureViewerProvider implements vscode.CustomTextEditorProvider {
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly trajectory = false,
  ) {}

  static register(context: vscode.ExtensionContext): vscode.Disposable {
    return vscode.Disposable.from(
      vscode.window.registerCustomEditorProvider(STRUCTURE_VIEW_TYPE, new StructureViewerProvider(context), { webviewOptions: { retainContextWhenHidden: false } }),
      vscode.window.registerCustomEditorProvider(TRAJECTORY_VIEW_TYPE, new StructureViewerProvider(context, true), { webviewOptions: { retainContextWhenHidden: false } }),
    );
  }

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
    panel.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    panel.webview.html = builderHtml(panel.webview, dist, 'Structure Viewer', '', 'viewer');

    const kind = this.trajectory ? trajectoryKindOf(document.uri.path) : undefined;
    // Trajectory mode: the text is read once and again only when the file is saved or reloaded from disk.
    let text = kind ? document.getText() : '';
    let index: TrajectoryIndex | undefined;
    let latest = 0;
    const reindex = async () => {
      if (!kind) return;
      const mine = ++latest;
      let speciesHint: string[] | undefined;
      if (kind === 'xdatcar') {
        const potcar = await findPotcar(document.uri).catch(() => undefined);
        speciesHint = potcar?.info.map((e) => e.element ?? e.symbol);
      }
      if (mine !== latest) return;
      text = document.getText();
      const result = indexTrajectory(text, kind, speciesHint);
      const fileName = vscode.workspace.asRelativePath(document.uri);
      if ('error' in result) {
        index = undefined;
        vscode.window.showErrorMessage(`DFTune: ${fileName}: ${result.error}`);
        // The structure viewer shows its own error for text it cannot read.
        panel.webview.postMessage({ type: 'update-structure', text: text.slice(0, 2000), fileName, format: 'poscar', settings: viewerSettings(document.uri) } satisfies ToWebviewStructure);
        return;
      }
      index = result;
      postTrajectory();
    };
    const postTrajectory = () => {
      if (!index) return;
      panel.webview.postMessage({ type: 'update-trajectory', fileName: vscode.workspace.asRelativePath(document.uri), header: trajectoryHeader(index), settings: viewerSettings(document.uri) } satisfies ToWebviewStructure);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (ms: number, f: () => void) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(f, ms);
    };
    let selectTimer: ReturnType<typeof setTimeout> | undefined;
    let lastFrame = -1;
    const post = async () => {
      if (kind) return postTrajectory();
      const mine = ++latest;
      const format = structureFormat(document);
      // A VASP 4 POSCAR names no species: take them from the POTCAR next to it.
      let speciesHint: string[] | undefined;
      if (format === 'poscar') {
        const potcar = await findPotcar(document.uri).catch(() => undefined);
        speciesHint = potcar?.info.map((e) => e.element ?? e.symbol);
      }
      if (mine !== latest) return;
      const message: ToWebviewStructure = { type: 'update-structure', text: document.getText(), fileName: vscode.workspace.asRelativePath(document.uri), format, speciesHint, settings: viewerSettings(document.uri) };
      panel.webview.postMessage(message);
    };
    const select = (offset: number) => {
      if (!kind) {
        panel.webview.postMessage({ type: 'select-structure', offset } satisfies ToWebviewStructure);
        return;
      }
      if (selectTimer) clearTimeout(selectTimer);
      selectTimer = setTimeout(() => {
        const at = index && frameAt(text, index, offset);
        if (!at || (at.atom === -1 && at.frame === lastFrame)) return;
        lastFrame = at.frame;
        panel.webview.postMessage({ type: 'select-trajectory', frame: at.frame, atom: at.atom } satisfies ToWebviewStructure);
      }, 100);
    };
    const same = (d: vscode.TextDocument) => d.uri.toString() === document.uri.toString();
    const disposables = [
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (!same(e.document) || !e.contentChanges.length) return;
        if (!kind) post();
        else if (!document.isDirty) later(300, reindex);
      }),
      vscode.workspace.onDidSaveTextDocument((d) => {
        if (kind && same(d)) later(300, reindex);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('dftune.viewer')) post();
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (same(e.textEditor.document) && e.selections.length) select(document.offsetAt(e.selections[0].active));
      }),
      panel.webview.onDidReceiveMessage(async (msg: FromWebview) => {
        if (msg.type === 'ready') {
          if (kind) await reindex();
          else await post();
          const editor = vscode.window.visibleTextEditors.find((x) => same(x.document));
          if (editor) select(document.offsetAt(editor.selection.active));
        }
        const flags = ['bonds', 'polyhedra', 'unitCell'];
        const sliders: Record<string, [number, number]> = { polyhedraOpacity: [0, 1], bondTolerance: [0, 1.5], searchMargin: [0, 10], playbackFps: [1, 60], playbackStride: [1, 10000] };
        const valid =
          msg.type === 'set-viewer-setting' &&
          ((flags.includes(msg.key) && typeof msg.value === 'boolean') || (msg.key in sliders && typeof msg.value === 'number' && msg.value >= sliders[msg.key][0] && msg.value <= sliders[msg.key][1]));
        if (msg.type === 'set-viewer-setting' && valid) {
          // Where the setting is already set (folder, workspace), else the user's settings.
          const c = vscode.workspace.getConfiguration('dftune.viewer', document.uri);
          const at = c.inspect<boolean | number>(msg.key);
          const target = at?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder : at?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
          try {
            await c.update(msg.key, msg.value, target);
          } catch (e) {
            // The write failed (settings file unwritable or invalid): say so, and put the checkbox back to what is set.
            vscode.window.showErrorMessage(`DFTune could not save dftune.viewer.${msg.key}: ${e instanceof Error ? e.message : String(e)}`);
            await post();
          }
        }
        if (msg.type === 'get-frames' && kind && index) {
          const frames: TrajectoryFrame[] = [];
          for (const i of msg.indices) {
            if (frames.length >= 400) break;
            if (!Number.isInteger(i) || i < 0 || i >= index.frames) continue;
            const f = readFrameData(text, index, i);
            frames.push({ index: i, positions: Array.from(f.positions), lattice: f.lattice.flat(), label: f.label, ...(f.atoms ? { atoms: f.atoms } : {}) });
          }
          panel.webview.postMessage({ type: 'frames', frames } satisfies ToWebviewStructure);
        }
        if (msg.type === 'reveal-atom' && kind && index) {
          const at = atomOffsets(text, index, msg.frame, msg.atom);
          if (at) {
            const editor = await vscode.window.showTextDocument(document, { viewColumn: textColumn(document.uri), preserveFocus: false });
            const range = new vscode.Range(document.positionAt(at.start), document.positionAt(at.end));
            editor.selection = new vscode.Selection(range.start, range.end);
            editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
          }
        }
        if (msg.type === 'reveal') {
          const editor = await vscode.window.showTextDocument(document, { viewColumn: textColumn(document.uri), preserveFocus: false });
          const range = new vscode.Range(document.positionAt(msg.offset), document.positionAt(msg.end ?? msg.offset));
          editor.selection = new vscode.Selection(range.start, range.end);
          editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        }
      }),
    ];
    panel.onDidDispose(() => {
      if (timer) clearTimeout(timer);
      if (selectTimer) clearTimeout(selectTimer);
      disposables.forEach((d) => d.dispose());
    });
  }
}
