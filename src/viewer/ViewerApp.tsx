// The structure viewer: a toolbar, the 3D view and a legend. The file's text comes from the
// extension; the structure is read here with the same core code as the checks.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToWebviewStructure } from '../extension/messages';
import type { Vec3 } from '../core/poscar/parse';
import { describeCell } from '../core/qe/structure';
import { elementColor } from '../core/structure/elementData';
import { buildPolyhedra } from '../core/structure/polyhedra';
import { buildScene, composition, DEFAULT_VIEWER_SETTINGS, readStructure, type ViewerSettings, type ViewStructure } from '../core/structure/view';
import { loadUiState, vscode } from '../webview/vscode';
import { StructureRenderer } from './renderer';

/** Per viewer; the checkboxes are `dftune.viewer.*` settings and shared by all viewers. */
interface UiState {
  repeat: Vec3;
}

const DEFAULT_UI: UiState = { repeat: [1, 1, 1] };

type Update = Extract<ToWebviewStructure, { type: 'update-structure' }>;

const fmt = (x: number, d = 4) => Number(x.toFixed(d)).toString();

export function ViewerApp() {
  const [message, setMessage] = useState<Update>();
  /** Offset of the cursor in the text editor. */
  const [cursor, setCursor] = useState<number>();
  const [ui, setUi] = useState<UiState>(() => loadUiState(DEFAULT_UI));
  const [hover, setHover] = useState<{ index: number; x: number; y: number }>();
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<StructureRenderer>();
  const fitted = useRef<string>();
  const down = useRef<{ x: number; y: number }>();
  /** The atom rotation was last centred on, and where it was. */
  const focused = useRef<{ atom: number; at: string }>();

  useEffect(() => {
    const onMessage = (e: MessageEvent<ToWebviewStructure>) => {
      if (e.data?.type === 'update-structure') {
        setMessage(e.data);
        // Keep an override the incoming settings do not show yet (a stale message must not undo a click).
        setLocal((l) => Object.fromEntries(Object.entries(l).filter(([k, v]) => (e.data as Update).settings?.[k as keyof ViewerSettings] !== v)) as Partial<ViewerSettings>);
      }
      else if (e.data?.type === 'select-structure') setCursor(e.data.offset);
    };
    window.addEventListener('message', onMessage);
    vscode.postMessage({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    vscode.setState(ui);
  }, [ui]);

  const structure = useMemo(() => (message ? readStructure(message.text, message.format, message.speciesHint) : undefined), [message]);
  const ok = structure && !('error' in structure) ? structure : undefined;
  // A click shows at once; the setting it writes comes back with the next message and replaces it.
  const [local, setLocal] = useState<Partial<ViewerSettings>>({});
  const settings = { ...(message?.settings ?? DEFAULT_VIEWER_SETTINGS), ...local };
  const showPolyhedra = settings.polyhedra;
  const opacity = settings.polyhedraOpacity;
  const tolerance = settings.bondTolerance;
  const scene = useMemo(
    () =>
      ok &&
      buildScene(ok, {
        repeat: ui.repeat,
        bonds: settings.bonds,
        bondTolerance: tolerance,
        bondLengths: settings.bondLengths,
        adaptiveBonds: settings.adaptiveBonds,
        searchMargin: settings.searchMargin,
        searchDepth: settings.searchDepth,
        polyhedraCentres: settings.polyhedraCentres,
        polyhedra: showPolyhedra,
      }),
    [ok, settings.bonds, ui.repeat, tolerance, settings.bondLengths, settings.adaptiveBonds, settings.searchMargin, settings.searchDepth, settings.polyhedraCentres, showPolyhedra],
  );
  const polyhedra = useMemo(() => (scene && showPolyhedra ? buildPolyhedra(scene, settings.polyhedraCentres) : []), [scene, showPolyhedra, settings.polyhedraCentres]);

  useEffect(() => {
    if (!ok || !host.current) return;
    renderer.current ??= new StructureRenderer(host.current);
  }, [ok]);
  useEffect(() => () => renderer.current?.dispose(), []);

  useEffect(() => {
    if (!ok || !scene || !renderer.current) return;
    // Refit when the supercell changes; keep the view while the file is edited.
    const fitKey = ui.repeat.join('x');
    const refit = fitted.current !== fitKey;
    renderer.current.set(ok, scene, { repeat: ui.repeat, cell: settings.unitCell, atomScale: settings.atomSize, polyhedra, polyOpacity: opacity }, refit);
    if (refit) focused.current = undefined; // centre on the selected atom again below
    fitted.current = fitKey;
    setHover(undefined);
  }, [ok, scene, polyhedra, opacity, settings.unitCell, settings.atomSize, ui.repeat]);

  // The atom on the cursor's line, and its copy in the first cell of the scene.
  const selected = useMemo(() => {
    const i = cursor === undefined || !ok ? -1 : ok.atoms.findIndex((a) => cursor >= a.start && cursor <= a.end);
    return i < 0 ? undefined : i;
  }, [ok, cursor]);
  const selectedIndex = scene && selected !== undefined ? scene.atoms.findIndex((a) => a.atom === selected && !a.image) : -1;

  useEffect(() => {
    renderer.current?.setSelected(selectedIndex < 0 ? undefined : selectedIndex, settings.atomSize);
  }, [scene, selectedIndex, settings.atomSize]);

  // Moving the cursor to another atom centres rotation on it, and editing that atom's coordinates
  // (or the cell) moves the centre along with it; the angle and zoom stay as they are. Other edits
  // keep the centre where it is.
  useEffect(() => {
    const cart = selectedIndex >= 0 && scene ? scene.atoms[selectedIndex].cart : undefined;
    if (selected === undefined || !cart) {
      focused.current = undefined;
      return;
    }
    const at = cart.join(' ');
    if (focused.current?.atom === selected && focused.current.at === at) return;
    focused.current = { atom: selected, at };
    renderer.current?.focusOn(cart);
  }, [selected, selectedIndex, scene]);

  if (!message) return <div className="loading">Loading…</div>;
  const set = <K extends keyof UiState>(key: K, value: UiState[K]) => setUi((u) => ({ ...u, [key]: value }));
  const toggle = (key: 'bonds' | 'polyhedra' | 'unitCell', value: boolean) => {
    setLocal((l) => ({ ...l, [key]: value }));
    vscode.postMessage({ type: 'set-viewer-setting', key, value });
  };
  // A slider moves the picture while it is dragged and is kept as a setting when it is released.
  const slide = (key: 'polyhedraOpacity' | 'bondTolerance' | 'searchMargin', value: number) => setLocal((l) => ({ ...l, [key]: value }));
  const keep = (key: 'polyhedraOpacity' | 'bondTolerance' | 'searchMargin') => vscode.postMessage({ type: 'set-viewer-setting', key, value: settings[key] });
  const hovered = hover && scene?.atoms[hover.index];

  const onMove = (e: React.PointerEvent) => {
    if (e.buttons) return; // rotating
    const index = renderer.current?.pick(e.clientX, e.clientY);
    renderer.current?.setHighlight(index, settings.atomSize);
    const rect = host.current!.getBoundingClientRect();
    setHover(index === undefined ? undefined : { index, x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  const onClick = (e: React.PointerEvent) => {
    const start = down.current;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4 || !ok || !scene) return;
    const index = renderer.current?.pick(e.clientX, e.clientY);
    if (index === undefined) return;
    const atom = ok.atoms[scene.atoms[index].atom];
    vscode.postMessage({ type: 'reveal', offset: atom.start, end: atom.end });
  };

  return (
    <div className="viewer">
      <div className="viewer-head">
        <h1>{message.fileName}</h1>
        {ok && <Summary structure={ok} />}
      </div>
      {!ok ? (
        <p className="viewer-error">{structure && 'error' in structure ? structure.error : ''}</p>
      ) : (
        <>
          <div className="viewer-toolbar">
            <label>
              <input type="checkbox" checked={settings.bonds} onChange={(e) => toggle('bonds', e.target.checked)} />
              Bonds
            </label>
            <label title="Draw a coordination polyhedron around the cations: its corners are the anions bonded to it (which elements: the dftune.viewer settings)">
              <input type="checkbox" checked={showPolyhedra} onChange={(e) => toggle('polyhedra', e.target.checked)} />
              Polyhedra
            </label>
            <label>
              <input type="checkbox" checked={settings.unitCell} onChange={(e) => toggle('unitCell', e.target.checked)} />
              Unit cell
            </label>
            <span className="repeat" title="Supercell: repetitions along a, b and c">
              {[0, 1, 2].map((i) => (
                <input
                  key={i}
                  type="number"
                  min={1}
                  max={6}
                  aria-label={`Repetitions along ${'abc'[i]}`}
                  value={ui.repeat[i]}
                  onChange={(e) => {
                    const n = Math.min(6, Math.max(1, Math.round(Number(e.target.value) || 1)));
                    set('repeat', ui.repeat.map((r, j) => (j === i ? n : r)) as Vec3);
                  }}
                />
              ))}
            </span>
            <span className="views">
              {(['a', 'b', 'c'] as const).map((axis, i) => (
                <button key={axis} className="secondary" title={`Look down ${axis}`} onClick={() => renderer.current?.viewAlong(i as 0 | 1 | 2)}>
                  {axis}
                </button>
              ))}
              <button className="secondary" onClick={() => renderer.current?.resetView()}>
                Reset view
              </button>
            </span>
          </div>
          <div className="viewer-toolbar">
            <label title="Opacity of the polyhedron faces (dftune.viewer.polyhedraOpacity)">
              Polyhedra opacity
              <input
                type="range"
                min={0.1}
                max={0.9}
                step={0.05}
                value={opacity}
                disabled={!showPolyhedra}
                onChange={(e) => slide('polyhedraOpacity', Number(e.target.value))}
                onPointerUp={() => keep('polyhedraOpacity')}
                onKeyUp={(e) => /^(Arrow|Home|End|Page)/.test(e.key) && keep('polyhedraOpacity')}
              />
              {opacity.toFixed(2)}
            </label>
            <label title="Bonded when the distance is below the sum of the covalent radii plus this tolerance (dftune.viewer.bondTolerance). A metal left without any bond keeps its nearest shell while dftune.viewer.adaptiveBonds is on, whatever the tolerance.">
              Bond tolerance
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={tolerance}
                onChange={(e) => slide('bondTolerance', Number(e.target.value))}
                onPointerUp={() => keep('bondTolerance')}
                onKeyUp={(e) => /^(Arrow|Home|End|Page)/.test(e.key) && keep('bondTolerance')}
              />
              {tolerance.toFixed(2)} Å
            </label>
            <label title="Atoms inside the cell and within this distance beyond each face (Å, inclusive) are drawn and start the search for the atoms bonded to them outside it (dftune.viewer.searchMargin)">
              Search margin
              <input
                type="range"
                min={0}
                max={Math.max(6, settings.searchMargin)}
                step={0.25}
                value={settings.searchMargin}
                onChange={(e) => slide('searchMargin', Number(e.target.value))}
                onPointerUp={() => keep('searchMargin')}
                onKeyUp={(e) => /^(Arrow|Home|End|Page)/.test(e.key) && keep('searchMargin')}
              />
              {settings.searchMargin.toFixed(2)} Å
            </label>
          </div>
          {scene?.bondsSkipped && <p className="muted">Bonds and atoms outside the cell are not drawn for this many atoms.</p>}
          {scene?.searchLimited && !scene.bondsSkipped && <p className="muted">The search for atoms outside the cell stopped early (too many atoms): lower dftune.viewer.searchDepth or searchMargin.</p>}
        </>
      )}
      <div
        className="viewer-canvas"
        ref={host}
        hidden={!ok}
        onPointerMove={onMove}
        onPointerLeave={() => {
          renderer.current?.setHighlight(undefined, settings.atomSize);
          setHover(undefined);
        }}
        onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={onClick}
      >
        {hovered && ok && hover && (
          <div className="atom-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
            <AtomTip structure={ok} atom={hovered.atom} frac={hovered.frac} cart={hovered.cart} image={hovered.image} outside={hovered.outside} />
          </div>
        )}
      </div>
      {ok && (
        <div className="legend">
          {composition(ok).map(({ element }) => (
            <span key={element}>
              <i style={{ background: elementColor(element) }} />
              {element}
            </span>
          ))}
          <span className="muted">Drag to rotate, right-drag to pan, scroll to zoom. Click an atom to go to its line; the atom on the cursor's line is the centre of rotation.</span>
        </div>
      )}
    </div>
  );
}

function Summary({ structure }: { structure: ViewStructure }) {
  const formula = composition(structure)
    .map(({ element, count }) => `${element}${count > 1 ? count : ''}`)
    .join('');
  const n = structure.atoms.length;
  return (
    <p className="muted">
      {structure.title && `${structure.title} · `}
      {formula} · {n} atom{n === 1 ? '' : 's'}
      <br />
      {describeCell(structure.lattice, structure.volume)}
    </p>
  );
}

function AtomTip({ structure, atom, frac, cart, image, outside }: { structure: ViewStructure; atom: number; frac: Vec3; cart: Vec3; image: boolean; outside: boolean }) {
  const a = structure.atoms[atom];
  return (
    <>
      <b>{a.element}</b> #{atom + 1}
      {a.label !== a.element && ` (${a.label})`}
      {image && <span className="muted"> · {outside ? 'outside the cell' : 'image'}</span>}
      <br />
      frac {frac.map((x) => fmt(x)).join('  ')}
      <br />
      Å {cart.map((x) => fmt(x, 3)).join('  ')}
    </>
  );
}
