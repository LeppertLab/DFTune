import { promises as fsp } from 'node:fs';
import * as vscode from 'vscode';
import { xdatcarTimeStep, atomOffsets, frameAt, indexTrajectory, indexTrajectoryFile, readFrameData, readFrameDataFile, trajectoryHeader, trajectoryKindOf, type TrajectoryIndex } from '../core';
import { builderHtml } from './builderHtml';
import { textColumn } from './incarEditor';
import { FileSource } from './fileSource';
import { findIncar, findPotcar } from './inputs';
import type { FromWebview, ToWebviewStructure, TrajectoryFrame } from './messages';
import { saveViewerSetting, viewerSettings, TRAJECTORY_VIEW_TYPE } from './structureViewer';
import { ffmpegWorks, VideoExport, type ExportResult } from './videoExport';

/** Files above this size are read by range instead of as text: VS Code does not open them as text anyway, and a string holds at most ~512 MB. */
const BIG_FILE = 40 * 1024 * 1024;
/** Over a virtual file system the whole file must be read, so there is a limit (the longest string Node allows is 512 MB). */
const WHOLE_FILE_LIMIT = 256 * 1024 * 1024;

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
    // A file too big for a string is read by range (files on disk only), frame by frame.
    let source: FileSource | undefined;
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
        // Node's stat follows a symbolic link (common on clusters); VS Code's reports the size of the link itself.
        const size = uri.scheme === 'file' ? (await fsp.stat(uri.fsPath)).size : (await vscode.workspace.fs.stat(uri)).size;
        const byRange = size > BIG_FILE && uri.scheme === 'file';
        if (size > WHOLE_FILE_LIMIT && !byRange) {
          vscode.window.showErrorMessage(`DFTune: ${fileName()} is ${(size / 2 ** 20).toFixed(0)} MB; over this connection the whole file has to be read, which is limited to ${WHOLE_FILE_LIMIT / 2 ** 20} MB. Open it where it is stored (a local or remote window).`);
          return;
        }
        let speciesHint: string[] | undefined;
        if (kind === 'xdatcar') {
          const potcar = await findPotcar(uri).catch(() => undefined);
          speciesHint = potcar?.info.map((e) => e.element ?? e.symbol);
        }
        let timeStep: number | undefined;
        if (kind === 'xdatcar') {
          const incar = await findIncar(uri).catch(() => undefined);
          timeStep = incar ? xdatcarTimeStep(incar.info) : undefined;
        }
        if (byRange) {
          source ??= new FileSource(uri.fsPath);
          await source.refresh();
          const reader = source;
          const previous = index;
          result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `DFTune: indexing ${fileName()}` }, async (progress) => {
            let last = 0;
            return indexTrajectoryFile(reader, kind, speciesHint, previous, (done) => {
              progress.report({ increment: (done - last) * 100, message: `${Math.round(done * 100)}%` });
              last = done;
            });
          });
          if (mine !== latest) return;
          text = '';
          if ('error' in result) text = await reader.read(0, 2000);
        } else {
          const bytes = await vscode.workspace.fs.readFile(uri);
          if (mine !== latest) return;
          text = new TextDecoder('utf-8').decode(bytes);
          void source?.close();
          source = undefined;
          result = indexTrajectory(text, kind, speciesHint);
        }
        if (!('error' in result) && timeStep) result.timeStep = timeStep;
      } catch (e) {
        vscode.window.showErrorMessage(`DFTune: could not read ${fileName()}: ${e instanceof Error ? e.message : String(e)}`);
        console.error('DFTune trajectory read failed', e);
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

    // Rendering to a video: the webview sends the frames, which go to ffmpeg (or to a folder when there is none).
    let exporting: VideoExport | undefined;
    const status = (state: 'ready' | 'ack' | 'done' | 'cancelled' | 'error', message?: string) => panel.webview.postMessage({ type: 'export-status', status: state, ...(message ? { message } : {}) } satisfies ToWebviewStructure);
    const startExport = async (fps: number) => {
      if (uri.scheme !== 'file') return status('error', 'Only files on disk can be rendered to a video.');
      const request = { source: uri.fsPath, fps: Math.min(60, Math.max(1, Math.round(fps))), ffmpegPath: vscode.workspace.getConfiguration('dftune.viewer', uri).get<string>('ffmpegPath')?.trim() ?? '' };
      try {
        if (await ffmpegWorks(request.ffmpegPath)) exporting = await VideoExport.toVideo(request);
        else {
          const frames = 'Save the frames';
          const choice = await vscode.window.showWarningMessage(
            `DFTune could not run ffmpeg${request.ffmpegPath ? ` (${request.ffmpegPath})` : ''}, which makes the video.`,
            { modal: true, detail: 'Install ffmpeg (or set dftune.viewer.ffmpegPath), or save the frames as images next to the trajectory and turn them into a video yourself.' },
            frames,
            'Open the setting',
          );
          if (choice === 'Open the setting') void vscode.commands.executeCommand('workbench.action.openSettings', 'dftune.viewer.ffmpegPath');
          if (choice !== frames) return status('cancelled');
          exporting = await VideoExport.toFrames(request);
        }
        status('ready');
      } catch (e) {
        exporting = undefined;
        status('error', e instanceof Error ? e.message : String(e));
      }
    };
    const finishExport = async () => {
      const current = exporting;
      exporting = undefined;
      if (!current) return;
      try {
        const done: ExportResult = await current.finish();
        status('done');
        if (done.mode === 'video') {
          const choice = await vscode.window.showInformationMessage(`DFTune: wrote ${vscode.workspace.asRelativePath(done.output)} (${done.frames} frames).`, 'Open', 'Reveal');
          if (choice === 'Open') void vscode.env.openExternal(vscode.Uri.file(done.output));
          if (choice === 'Reveal') void vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(done.output));
        } else {
          const choice = await vscode.window.showInformationMessage(`DFTune: saved ${done.frames} frames in ${vscode.workspace.asRelativePath(done.output)}. Make the video with: ${done.command}`, 'Copy the command');
          if (choice === 'Copy the command' && done.command) void vscode.env.clipboard.writeText(done.command);
        }
      } catch (e) {
        status('error', e instanceof Error ? e.message : String(e));
      }
    };
    const cancelExport = async () => {
      const current = exporting;
      exporting = undefined;
      await current?.cancel().catch(() => undefined);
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
        const at = index && !source && frameAt(text, index, offset);
        if (!at || (at.atom === -1 && at.frame === lastFrame)) return;
        lastFrame = at.frame;
        panel.webview.postMessage({ type: 'select-trajectory', frame: at.frame, atom: at.atom } satisfies ToWebviewStructure);
      }, 100);
    };

    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), uri.path.split('/').pop() ?? '*'));
    const changed = () => later(500, reindex);
    // The INCAR next to an XDATCAR sets the time per frame.
    const incarWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), 'INCAR*'));
    const disposables = [
      watcher,
      incarWatcher,
      incarWatcher.onDidChange(changed),
      incarWatcher.onDidCreate(changed),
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
        if (msg.type === 'export-start') await startExport(msg.fps);
        if (msg.type === 'export-frame' && exporting) {
          try {
            await exporting.write(Buffer.from(msg.data, 'base64'), msg.extension === '.png' ? '.png' : '.webp');
            status('ack');
          } catch (e) {
            const failed = exporting;
            exporting = undefined;
            await failed.cancel().catch(() => undefined);
            status('error', e instanceof Error ? e.message : String(e));
          }
        }
        if (msg.type === 'export-finish') await finishExport();
        if (msg.type === 'export-cancel') await cancelExport();
        if (msg.type === 'get-frames' && index) {
          const frames: TrajectoryFrame[] = [];
          for (const i of msg.indices) {
            if (frames.length >= 400) break;
            if (!Number.isInteger(i) || i < 0 || i >= index.frames) continue;
            const f = source ? await readFrameDataFile(source, index, i) : readFrameData(text, index, i);
            frames.push({ index: i, positions: Array.from(f.positions), lattice: f.lattice.flat(), label: f.label, ...(f.atoms ? { atoms: f.atoms } : {}) });
          }
          panel.webview.postMessage({ type: 'frames', frames } satisfies ToWebviewStructure);
        }
        if (msg.type === 'reveal-atom' && index) {
          if (source) {
            vscode.window.showInformationMessage(`DFTune: ${fileName()} is too large for VS Code to open as text, so the atom's line cannot be shown.`);
            return;
          }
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
      void source?.close();
      void exporting?.cancel().catch(() => undefined);
      disposables.forEach((d) => d.dispose());
    });
  }
}
