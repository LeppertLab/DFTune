import * as vscode from 'vscode';
import { atomOffsets, frameAt, indexTrajectory, readFrameData, trajectoryHeader, trajectoryKindOf, type TrajectoryIndex } from '../core';
import { builderHtml } from './builderHtml';
import { textColumn } from './incarEditor';
import { findPotcar } from './inputs';
import type { FromWebview, ToWebviewStructure, TrajectoryFrame } from './messages';
import { saveViewerSetting, viewerSettings, TRAJECTORY_VIEW_TYPE } from './structureViewer';

/**
 * The viewer of an XDATCAR or XYZ trajectory. It reads the file itself instead of being given a text document, because
 * VS Code does not hand documents of more than about 50 MB to extensions (a long XDATCAR is 100 MB or more). The file
 * is read once and again when it changes on disk; frames are read from the text on demand.
 */
export class TrajectoryViewerProvider implements vscode.CustomReadonlyEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  static register(context: vscode.ExtensionContext): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(TRAJECTORY_VIEW_TYPE, new TrajectoryViewerProvider(context), { webviewOptions: { retainContextWhenHidden: false }, supportsMultipleEditorsPerDocument: true });
  }

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  async resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): Promise<void> {
    const uri = document.uri;
    const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
    panel.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    panel.webview.html = builderHtml(panel.webview, dist, 'Structure Viewer', '', 'viewer');

    const kind = trajectoryKindOf(uri.path);
    const fileName = () => vscode.workspace.asRelativePath(uri);
    let text = '';
    let index: TrajectoryIndex | undefined;
    let latest = 0;
    let ready = false;

    const postTrajectory = () => {
      if (index) panel.webview.postMessage({ type: 'update-trajectory', fileName: fileName(), header: trajectoryHeader(index), settings: viewerSettings(uri) } satisfies ToWebviewStructure);
    };
    const reindex = async () => {
      if (!kind) return;
      const mine = ++latest;
      let result: ReturnType<typeof indexTrajectory>;
      try {
        let speciesHint: string[] | undefined;
        if (kind === 'xdatcar') {
          const potcar = await findPotcar(uri).catch(() => undefined);
          speciesHint = potcar?.info.map((e) => e.element ?? e.symbol);
        }
        const bytes = await vscode.workspace.fs.readFile(uri);
        if (mine !== latest) return;
        text = new TextDecoder('utf-8').decode(bytes);
        result = indexTrajectory(text, kind, speciesHint);
      } catch (e) {
        vscode.window.showErrorMessage(`DFTune: could not read ${fileName()}: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
      if ('error' in result) {
        index = undefined;
        vscode.window.showErrorMessage(`DFTune: ${fileName()}: ${result.error}`);
        panel.webview.postMessage({ type: 'update-structure', text: text.slice(0, 2000), fileName: fileName(), format: 'poscar', settings: viewerSettings(uri) } satisfies ToWebviewStructure);
        return;
      }
      index = result;
      postTrajectory();
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (ms: number, f: () => void) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(f, ms);
    };
    // The file as the text editor shows it, when one is open: the cursor there moves the viewer.
    const same = (d: vscode.TextDocument) => d.uri.toString() === uri.toString();
    let selectTimer: ReturnType<typeof setTimeout> | undefined;
    let lastFrame = -1;
    const select = (offset: number) => {
      if (selectTimer) clearTimeout(selectTimer);
      selectTimer = setTimeout(() => {
        const at = index && frameAt(text, index, offset);
        if (!at || (at.atom === -1 && at.frame === lastFrame)) return;
        lastFrame = at.frame;
        panel.webview.postMessage({ type: 'select-trajectory', frame: at.frame, atom: at.atom } satisfies ToWebviewStructure);
      }, 100);
    };

    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), uri.path.split('/').pop() ?? '*'));
    const changed = () => later(500, reindex);
    const disposables = [
      watcher,
      watcher.onDidChange(changed),
      watcher.onDidCreate(changed),
      vscode.workspace.onDidSaveTextDocument((d) => same(d) && changed()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('dftune.viewer')) postTrajectory();
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (ready && same(e.textEditor.document) && e.selections.length) select(e.textEditor.document.offsetAt(e.selections[0].active));
      }),
      panel.webview.onDidReceiveMessage(async (msg: FromWebview) => {
        if (msg.type === 'ready') {
          await reindex();
          ready = true;
          const editor = vscode.window.visibleTextEditors.find((x) => same(x.document));
          if (editor) select(editor.document.offsetAt(editor.selection.active));
        }
        await saveViewerSetting(msg, uri, postTrajectory);
        if (msg.type === 'get-frames' && index) {
          const frames: TrajectoryFrame[] = [];
          for (const i of msg.indices) {
            if (frames.length >= 400) break;
            if (!Number.isInteger(i) || i < 0 || i >= index.frames) continue;
            const f = readFrameData(text, index, i);
            frames.push({ index: i, positions: Array.from(f.positions), lattice: f.lattice.flat(), label: f.label, ...(f.atoms ? { atoms: f.atoms } : {}) });
          }
          panel.webview.postMessage({ type: 'frames', frames } satisfies ToWebviewStructure);
        }
        if (msg.type === 'reveal-atom' && index) {
          const at = atomOffsets(text, index, msg.frame, msg.atom);
          if (!at) return;
          try {
            // A file too big for VS Code to open as text cannot be shown there.
            const doc = await vscode.workspace.openTextDocument(uri);
            const editor = await vscode.window.showTextDocument(doc, { viewColumn: textColumn(uri), preserveFocus: false });
            const range = new vscode.Range(doc.positionAt(at.start), doc.positionAt(at.end));
            editor.selection = new vscode.Selection(range.start, range.end);
            editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
          } catch {
            vscode.window.showInformationMessage(`DFTune: ${fileName()} is too large for VS Code to open as text, so the atom's line cannot be shown.`);
          }
        }
      }),
    ];
    panel.onDidDispose(() => {
      if (timer) clearTimeout(timer);
      if (selectTimer) clearTimeout(selectTimer);
      latest++;
      disposables.forEach((d) => d.dispose());
    });
  }
}
