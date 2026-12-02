// Messages between the extension host and the builder webview.
// The INCAR text is the single source of truth: the webview never edits it directly,
// it asks the extension to apply tag changes, and then receives the new text.

import type { BgwChange, KpointsInfo, PoscarInfo, PotcarEntry, PseudoFile, QeChange, StructureFormat, TagChanges, TextEdit, TrajectoryHeader, ViewerSettings } from '../core';

export type ToWebview = {
  type: 'update';
  text: string;
  fileName: string;
  poscar?: PoscarInfo & { fileName: string };
  /** null: there is no KPOINTS file next to the INCAR. */
  kpoints: (KpointsInfo & { fileName: string }) | null;
  /** Headers of the POTCAR next to the INCAR. */
  potcar?: { fileName: string; entries: PotcarEntry[] };
};

/** The Quantum ESPRESSO builder: the input text and what was found next to it. */
export type ToWebviewQe = {
  type: 'update-qe';
  text: string;
  fileName: string;
  /** Pseudopotential files named in ATOMIC_SPECIES, as found on disk; undefined when there is nowhere to look. */
  pseudos?: [string, PseudoFile][];
};

/** The structure viewer: the file's text (the webview reads the structure itself), and the text cursor. */
export type ToWebviewStructure =
  | {
      type: 'update-structure';
      text: string;
      fileName: string;
      format: StructureFormat;
      /** Species from the POTCAR next to a VASP 4 POSCAR, which names none itself. */
      speciesHint?: string[];
      /** The `dftune.viewer.*` settings. */
      settings?: ViewerSettings;
    }
  /** The cursor moved in the text editor: the viewer centres rotation on the atom of that line. */
  | { type: 'select-structure'; offset: number }
  /** A trajectory (XDATCAR, multi-frame XYZ): what the webview needs before it asks for frames. */
  | { type: 'update-trajectory'; fileName: string; header: TrajectoryHeader; settings?: ViewerSettings }
  /** Frames the webview asked for with `get-frames` (or all that changed): positions are fractional, atom by atom. */
  | { type: 'frames'; frames: TrajectoryFrame[] }
  /** The cursor moved in the text of a trajectory: show that frame and centre on that atom (-1: none). */
  | { type: 'select-trajectory'; frame: number; atom: number }
  /** The state of a video export: ready for frames, a frame taken, finished, cancelled or failed. */
  | { type: 'export-status'; status: 'ready' | 'ack' | 'done' | 'cancelled' | 'error'; message?: string };

/** One frame of a trajectory as it goes to the webview. */
export interface TrajectoryFrame {
  index: number;
  /** Fractional coordinates, three per atom. */
  positions: number[];
  /** Lattice, nine numbers (rows). */
  lattice: number[];
  label: string;
  /** Only when the atoms differ from the header's (XYZ with changing atoms). */
  atoms?: { element: string; label: string }[];
}

/** The BerkeleyGW builder: the input text (the program is found from the file name and keywords). */
export type ToWebviewBgw = {
  type: 'update-bgw';
  text: string;
  fileName: string;
  /** The inputs of the same workflow found in the folder, for the cross-file checks. */
  neighbors?: { program: string; fileName: string; text: string }[];
};

export type FromWebview =
  | { type: 'ready' }
  | { type: 'setTags'; changes: TagChanges; label?: string }
  | { type: 'qeSet'; changes: QeChange[] }
  | { type: 'bgwSet'; changes: BgwChange[] }
  | { type: 'reveal'; offset: number; end?: number }
  /** The viewer's checkboxes are settings: a change is kept in `dftune.viewer.<key>`, so every viewer follows it. */
  | { type: 'set-viewer-setting'; key: 'bonds' | 'polyhedra' | 'unitCell'; value: boolean }
  /** The sliders: sent when a slider is released, not while it moves. */
  | { type: 'set-viewer-setting'; key: 'polyhedraOpacity' | 'bondTolerance' | 'searchMargin' | 'playbackFps' | 'playbackStride'; value: number }
  /** A trajectory: the frames the webview wants (it keeps the nearby ones), by 0-based index. */
  | { type: 'get-frames'; indices: number[] }
  /** Click on an atom of a trajectory frame: select its line in the text. */
  | { type: 'reveal-atom'; frame: number; atom: number }
  /** Rendering a trajectory to a video: start (the extension finds ffmpeg and says when it is ready), each frame as image bytes in base64, then finish or cancel. */
  | { type: 'export-start'; fps: number }
  | { type: 'export-frame'; data: string; extension: '.webp' | '.png' }
  | { type: 'export-finish' }
  | { type: 'export-cancel' }
  /** A quick fix, computed by the webview on the text it last received. */
  | { type: 'applyEdit'; edit: TextEdit; text: string };
