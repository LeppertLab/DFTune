# Changelog

## 5.6.4 (2026-12-23)

### Fixed
- **Trajectory viewer: the time was `NBLOCK` times too long** (issue #6). The numbers after `Direct configuration=` are MD steps already (10, 20, 30, … with `NBLOCK = 10`), so the time is step × `POTIM`; step 3,000,000 with `POTIM = 1.5` is 4.5 ns, not 45 ns.

## 5.6.3 (2026-12-17)

### Fixed
- **Long XDATCARs: the step and time continue after VASP's `*****`.** VASP prints the configuration number in a fixed-width field; once it overflows the line reads `Direct configuration= ******` and the step (and with it the time) was lost. Such frames now continue the numbering from the first frames of the file (first step and spacing between frames).

## 5.6.2 (2026-12-17)

### Fixed
- **Large trajectories: the size of the file is read with Node's `stat`**, which follows symbolic links, to decide whether to read it by range. A trajectory reached through a link could be taken for a small file and be read whole, which fails for several GB. A failed read is also logged in full to the developer console.

## 5.6.1 (2026-12-17)

### Fixed
- **Time per frame only for molecular dynamics.** `POTIM` is a time step only when `IBRION = 0` (the default for `NSW > 1`); in a relaxation it scales the step, so no time is shown there. Editing the `INCAR` next to an XDATCAR now updates the times, and `999.96 fs` reads `1 ps`.
- **Large trajectories:** a big file that is not a trajectory gives the clear error instead of being read whole; a rewritten XDATCAR (restarted run) is no longer extended from stale offsets; a file that shrinks while indexed no longer hangs the indexing; file handles are closed reliably; non-ASCII titles are shown correctly; the limit over a virtual file system is 256 MB.

## 5.6.0 (2026-12-17)

### Added
- **Trajectory viewer: files of any size.** An XDATCAR or XYZ file of more than 40 MB is no longer read into memory as one text (which failed above ~512 MB). It is indexed by reading through the file in pieces (1.2 GB in about a second, with a progress indicator) and each frame is read by byte offset when needed, so memory stays small whatever the size. A growing XDATCAR (a running simulation) is re-indexed from its last frame only. Needs the file on the machine the editor runs on (also a Remote-SSH, WSL or container window); over a virtual file system the old limit of 256 MB applies, now with a clear message. Clicking an atom cannot select its line in such a file (VS Code cannot open it as text).

## 5.5.0 (2026-12-17)

### Added
- **Trajectory viewer: the time of each frame** (issue #4). For an XDATCAR the counter shows the simulated time after the step, e.g. `step 1,200 · 1.2 ps`: the configuration number × `NBLOCK` × `POTIM`, read from the `INCAR` in the same folder (no time is shown without a `POTIM`). Units switch between fs, ps and ns.

## 5.4.2 (2026-12-17)

### Fixed
- **VASP: `NCSHMEM` and 14 other tags are no longer flagged as undocumented** (issue #5). Their wiki pages lack the *INCAR tag* category the tag list was built from; the generator now also takes the pages that define a tag (`NCSHMEM`, `NCORES_PER_BAND`, `LORBITALREAL`, `CSVR_PERIOD`, `NHC_PERIOD`, `ESF_*`, `MSDGW_*`, `ELPH_KPAR`, `DAMP_NEWTON`, `LOCALIZED_BASIS`, `WPLASMAI`).

## 5.4.1 (2026-12-16)

### Fixed
- **Structure viewer: atoms are numbered within their species when hovered** (issue #3). The first iodide after eight Pb atoms showed as `I #9`; it now shows `I #1 · atom 9`, like the hover in the text editor.

## 5.4.0 (2026-12-02)

### Added
- **Trajectory viewer: render to a video.** *Render video* in the playback bar writes the trajectory, with the speed and stride set there, to an H.264 `.mp4` next to the file. Every frame is drawn in full (the bonds and polyhedra of that frame), from the current camera, with progress, time left and a *Cancel* button that removes the partial file. The frames go as lossless WebP to `ffmpeg` (on the PATH, or `dftune.viewer.ffmpegPath`); without ffmpeg you can save the frames as images instead, with the command that makes the video.

## 5.3.4 (2026-12-02)

### Added
- **Trajectory viewer: the space bar plays and pauses** (issue #2), also after a click in the 3D view or on a slider. It leaves the number box, buttons and checkboxes to their own use of the key, and after the last frame it starts again from the first.

## 5.3.3 (2026-12-02)

### Changed
- **Structure viewer: the formula under the file name has subscript counts** (Pb<sub>4</sub>I<sub>16</sub>N<sub>8</sub>H<sub>96</sub>C<sub>64</sub>).

## 5.3.2 (2026-12-02)

### Fixed
- **Trajectory playback ended in a "Loading frames…" screen** after playing for about 20 seconds. Once 1,500 frames were held, the frames farthest from the playing one were dropped, including the one the paused picture is drawn from, and the viewer had nothing to draw. That frame is now kept, and a frame that is not there yet keeps the last picture on screen.

## 5.3.1 (2026-12-02)

### Fixed
- **Structure viewer: orbiting depended on the mouse.** The rotation of the trackball used only the last mouse event of each frame, so a mouse that reports 1000 times a second turned the structure a fraction as far as one that reports 125 times (or a touchpad) for the same movement. The movement of all the events of a frame is now added up, and every pointing device turns the structure the same way. (`dftune.viewer.rotateSpeed` from 5.3.0 stays.)

## 5.3.0 (2026-12-02)

### Added
- **Structure viewer: `dftune.viewer.rotateSpeed`** sets how far the structure turns for a mouse movement when you drag to rotate (3 by default, 0.5 to 20). Raise it if orbiting feels slow.

## 5.2.3 (2026-12-02)

### Fixed
- **Trajectory playback at the refresh rate of the display (60 fps) drew a frame only every half second**, while the counter and slider ran on. Each played frame asked for a draw in the next animation frame and cancelled the draw asked for before, and the next played frame came before that draw did. Played frames are now drawn at once.

## 5.2.2 (2026-12-02)

### Changed
- **Trajectory playback starts at once.** The bonds and polyhedra that playback moves are now made in the background while the trajectory is paused (about 0.4 s after a frame is shown), so pressing play no longer waits for them (it took 0.2 to 0.7 s), and the shaders are compiled when the playback scene is set up instead of in its first frame (about 55 ms).

## 5.2.1 (2026-12-02)

### Fixed
- **Playback bar: the frame slider changed width while scrubbing**, because the counter next to it (`1 / 200 · step 1`) grew and shrank with the numbers. The counter now keeps the width of the longest text it has shown, in digits of equal width.

## 5.2.0 (2026-12-02)

### Added
- **Trajectory playback: loop.** The ↻ button in the playback bar makes playback start again after the last frame instead of stopping. It is kept per viewer, like the frame.

## 5.1.5 (2026-12-02)

### Fixed
- **Trajectory playback froze at high speeds** (60 fps on a 188-atom cell, where drawing a frame takes longer than 16 ms). Playback now keeps the asked speed by skipping the frames it has no time to draw, instead of drawing every frame later and later. The frame counter of the bar updates ten times a second instead of at every frame, and arriving frames no longer redraw the viewer while it is playing.

## 5.1.4 (2026-12-02)

### Fixed
- **Trajectory playback: pacing and robustness.** The playback clock now reads `performance.now()` instead of the timestamp of `requestAnimationFrame` (which can lag behind it and delay the first frames), a frame whose reply never arrives is asked for again after 1.5 s instead of stalling playback, and the polyhedra move in their existing GPU buffers instead of making new ones for every frame (which leaked memory while playing).

## 5.1.3 (2026-12-02)

### Fixed
- **Trajectory playback did not advance.** Pressing play showed the first few frames and then stalled: the frames ahead were requested from the one after next, so the next frame itself was never asked for. Playback now requests it, and the 48 frames after it, as it goes.

## 5.1.2 (2026-12-02)

### Fixed
- **Trajectory viewer: large files open.** A 116 MB XDATCAR failed with "The editor could not be opened due to an unexpected error": VS Code does not give documents of more than about 50 MB to extensions, whatever the large-file settings say. The trajectory viewer now reads the file itself (once, and again when it changes on disk) instead of being a text editor. Clicking an atom still selects its line when VS Code can open the file as text, and the cursor of an open text editor still moves the viewer.

## 5.1.1 (2026-12-02)

### Fixed
- **Trajectory playback: stray bonds, polyhedra and atoms while playing.** Atoms sitting on a cell face (the slab surfaces of a perovskite) wrap to the other side of the cell from one frame to the next, and the fixed bonds then stretched across the cell. A frame is now followed continuously from the first sampled frame, and the sampled frames count an atom on a face as the same atom whichever side it wraps to. Pausing already drew the frame correctly.

## 5.1.0 (2026-12-02)

### Added
- **Structure viewer: trajectory playback** for XDATCAR (fixed or variable cell) and multi-frame XYZ / extended XYZ files. Open them with *Open With… → Trajectory Viewer*: a playback bar with play/pause, frame slider and counter (step or time when the file gives it), speed (`dftune.viewer.playbackFps`) and stride (`dftune.viewer.playbackStride`). Large files are indexed once and read frame by frame. While playing, bonds and polyhedra come from a few sampled frames so playback stays fast; pausing or releasing the slider draws the frame in full. Clicking an atom selects its line in that frame, and the text cursor moves the viewer to its frame.

## 5.0.3 (2026-12-02)

### Fixed
- **Quantum ESPRESSO formatter: a `#` comment on a card line** (`0.5 0 0.5 21  # X`) was read as two more values, so a `K_POINTS crystal_b` path lost its column alignment (issue #1). Only `!` ended the data before; both `!` and `#` do now, and the columns and the comments line up.

## 5.0.2 (2026-12-02)

### Changed
- **Structure viewer: polyhedra opacity goes from 0.0 to 1.0** (slider and `dftune.viewer.polyhedraOpacity`, which was limited to 0.1 to 0.9). At 1 the faces are fully opaque; at 0 only the edges remain.

## 5.0.1 (2026-12-02)

### Changed
- **Structure viewer: the polyhedra have a glassy sheen** (clear-coat highlight and a soft glow at grazing angles) instead of a plain matte translucency.

## 5.0.0 (2026-12-01)

### Added
- **EPW support** (the electron-phonon code of Quantum ESPRESSO). `epw.in`, `epw*.in` and `*.epw.in`, or any `.in` file whose first namelist is `&inputepw`, are recognised as Quantum ESPRESSO inputs for `epw.x`: highlighting, hover with the documentation link, completion of the 269 variables, Format Document and diagnostics. The variable table is generated from the EPW source of QE 7.4 (`scripts/fetch-epw-variables.mjs`).
- **Checks taken from `EPW/src/readin.f90`:** conflicting read/write flags, missing `ep_coupling`, `a2f` without `phonselfen`, plasmon/phonon self-energy combinations, `degaussw` against `fsthick`, ranges, fine-grid rules (`mp_mesh_*`, `ephwrite`, `band_plot`, `filkf`/`filqf`, `iterative_bte`), temperatures, doping, `etf_mem` modes, Wannier90 and SCDM settings, allowed values of `asr_typ`, `system_2d`, `vme` and `elecselfen_type`, `lwfpt`, impurity scattering and magnetic field.
- **Cross-file check:** against the pw.x nscf input next to it, a different `prefix` or `outdir`, or `nk1 nk2 nk3` different from its automatic k grid.

### Changed
- Major version: EPW is the seventh supported code family and the first QE program whose variable table is not part of the QE input definitions. The `QeProgram` type of the core library gains `'epw'`.

## 4.5.0 (2026-12-01)

### Added
- **Structure viewer: a *Search margin* slider** (0 to 6 Å, or more if the setting is higher) on the second toolbar row. Atoms inside the cell and within the margin of each face (inclusive) are drawn and start the search for the atoms bonded to them outside it. Like the other sliders it follows the drag and is kept in `dftune.viewer.searchMargin` when released.

## 4.4.0 (2026-12-01)

### Added
- **Structure viewer: a second toolbar row with the *Polyhedra opacity* and *Bond tolerance* sliders** (they had moved to the settings only). The picture follows the slider as it moves; releasing it keeps the value in `dftune.viewer.polyhedraOpacity` or `bondTolerance`, like the checkboxes, so every viewer uses it. The opacity slider is disabled while *Polyhedra* is off.

## 4.3.4 (2026-12-01)

Fixes from a code review of 4.0.3 to 4.3.3.

### Fixed
- **Quantum ESPRESSO: a quoted species label** (`'Fe1' 55.8 Fe.upf`) is now unquoted everywhere it is read, so the positions are no longer flagged "not in ATOMIC_SPECIES" and the electron count is not skipped.
- **Structure viewer:** with *Bonds* and *Polyhedra* both off, no atoms are pulled in from outside the cell any more (they floated with nothing to join).
- **Structure viewer:** a corner that lies on a face edge or inside a face of a polyhedron no longer puts a stray edge across the face.
- **Structure viewer:** the adaptive-bond refinement (the A site of a halide perovskite) uses a grid instead of comparing every pair, and the bond model is kept while neither the structure nor the bond settings change, so typing in the file and toggling checkboxes are faster. When the structure is too large for the refinement, the viewer now says the search was limited instead of dropping it silently.
- **Settings:** `dftune.viewer.polyhedraCentres` takes element names in any case and with blanks (`"ti"`); boolean settings of the wrong type fall back to the default; a failed write of a checkbox shows an error and resets the checkbox, instead of un-ticking it later without a word; an incoming update no longer undoes a click that the settings have not shown yet.
- Removed the leftover CSS of the polyhedra chips.

## 4.3.3 (2026-12-01)

### Removed
- The hint added in 4.3.2 to a missing pseudopotential that sits in the folder of the input (the message is back to the plain "not found in … check pseudo_dir").

## 4.3.2 (2026-12-01)

### Fixed
- **Quantum ESPRESSO: pseudopotentials written in quotes were never found.** `Li 6.941 'Li.upf'` is valid (QE reads the field as a Fortran string, quotes dropped), but DFTune looked for a file named `'Li.upf'` with the quote characters, so every such file was reported missing. The same went for the element guess in the structure viewer.
- **The editor menu (QE Builder, Structure Viewer, *Open With…*) is offered for every usual name of a pw.x input.** It was missing for `scf.1.in`, `scf-LiF.in`, `nscf.2.in`, `relax.1.in`, `pw_si.in` and the like, because the list of names only had the exact `scf.in`. The patterns are now `scf*.in`, `nscf*.in`, `relax*.in`, `vc-relax*.in`, `pw.*.in`, `pw_*.in`, `*.pwi`, `*.pw.in`. A test checks that the language, the builder and the viewer agree.

### Added
- A missing pseudopotential that is in the folder of the input gets a hint: pw.x looks only in `pseudo_dir` (relative to where it runs), so a file beside the input is not found unless `pseudo_dir = './'`.

## 4.3.1 (2026-12-01)

### Fixed
- **Structure viewer: far fewer atoms outside the cell, as in VESTA.** The search followed covalent bonds both ways and went on from every atom it found, so a diamond-Si cell grew two shells. VESTA's table makes only the bonds of carbon recursive; everything else (Si–Si included) pulls in one shell from the atoms inside the boundary and goes no further. Now the Si primitive cell shows 28 atoms and 32 bonds, as in VESTA, and carbon chains are still followed up to `searchDepth` (default 4).
- Polyhedra are drawn only around atoms of the cell and its margin and found atoms whose neighbours are all drawn (before, found atoms could get a polyhedron with corners that were not drawn).
- Diamond-type Si, Ge and B get their tetrahedra, as in VESTA's table.

## 4.3.0 (2026-12-01)

### Changed
- **Structure viewer toolbar tidied:** *Bonds*, *Polyhedra*, *Unit cell*, the supercell repetitions, a/b/c and *Reset view*. The size, polyhedra opacity and bond tolerance sliders are gone: they are the settings `dftune.viewer.atomSize`, `polyhedraOpacity` and `bondTolerance`.
- **The checkboxes are now settings** (`dftune.viewer.bonds`, `polyhedra`, `unitCell`): a change in one viewer is kept and every viewer, including ones opened later, follows it. Only the supercell repetitions stay per viewer.
- `bondTolerance` now says in its description that a metal left without any bond is still given its nearest shell while `adaptiveBonds` is on (this is why the slider did nothing for CsPbI₃).

## 4.2.2 (2026-12-01)

### Fixed
- Structure viewer: a bond to an atom that is not drawn is no longer drawn as half a bond ending in nothing (the stubs sticking out of the edge of the cell). Bonds are drawn only between two drawn atoms.
- Structure viewer: a supercell is drawn with one outline around the whole supercell, no longer with the unit cell outlines as well.

## 4.2.1 (2026-12-01)

### Fixed
- **Structure viewer: far too many atoms were drawn outside the cell.** The search followed bonds both ways, so an iodide on a cell face pulled in the lead and caesium outside it, and those pulled in more. Now, as in VESTA's default mode, an ionic bond is followed from the cation to its anions and not back; a cation with more than eight anions (the A site of a perovskite) does not pull them in and gets no polyhedron unless its element is in `dftune.viewer.polyhedraCentres`. Covalent bonds are still followed both ways. A 2×2×2 CsPbI₃ cell now shows the 8 PbI₆ octahedra and no atoms outside the cell (it had 108 extra iodides).

## 4.2.0 (2026-12-01)

Closer to VESTA's behaviour in the structure viewer.

### Changed
- **Atoms outside the cell are always drawn; there is no checkbox for them.** Atoms inside the cell and within `dftune.viewer.searchMargin` beyond each face (Å, inclusive) start a recursive search: the atoms bonded to them are added, then those bonded to those, for `dftune.viewer.searchDepth` shells (default 2). The old *Boundary atoms* option (faces only, one shell) is gone.
- **Polyhedra are one checkbox**, off unless `dftune.viewer.polyhedra` is set. Which atoms get a polyhedron is a rule in the settings (`polyhedraCentres`; default: every element with three or more anion neighbours, corners being the more electronegative of O, F, Cl, Br, I, S, Se, Te, N, P, As, C and never H), instead of the element chips. Three corners now make a flat polygon (carbonate).
- The viewer settings: `polyhedra`, `polyhedraCentres`, `polyhedraOpacity`, `bondTolerance`, `bondLengths` (per pair, `"Ti-O": 2.4` or `false`), `adaptiveBonds`, `searchMargin`, `searchDepth`.

### Added
- A metal that the radius rule leaves without any non-metal neighbour takes its nearest shell within 20 % of the limit (`adaptiveBonds`), so the A site of a halide perovskite (Cs–I just over the limit) gets its twelve halides. VESTA's own table also misses it.

## 4.1.0 (2026-12-01)

### Added
- **Structure viewer: atoms outside the cell.** *Boundary atoms* now also draws the atoms outside the cell that are bonded to an atom inside it (one shell), so bonds no longer stop at the cell wall.
- **Structure viewer: coordination polyhedra.** A translucent polyhedron (convex hull of the bonded neighbours, with edges) around every atom of the elements you choose; metals with four or more non-metal neighbours are chosen at first. Polyhedra at the cell boundary are complete. Opacity slider.
- **Structure viewer: bond tolerance slider** (it was fixed at 0.45 Å); bonds and polyhedra follow it.

## 4.0.3 (2026-11-26)

### Changed
- Each language has one alias (its display name). The registries turn language ids and aliases into tags, which produced clutter such as `VASPKPOINTS` and `QEplotbandplotrhoinput`. `CONTCAR` files are still recognised by file name.

## 4.0.2 (2026-11-26)

### Changed
- Marketplace keywords tidied: one name per code, the input-file names, and plain-language terms (dropped `pw.x`, `HPC`, `viewer`, `materials`).

## 4.0.1 (2026-11-26)

### Added
- Releases are also published to Open VSX, so the extension can be installed in VSCodium and other builds without the Microsoft Marketplace.

## 4.0.0 (2026-11-26)

Six codes are now supported (VASP, Quantum ESPRESSO, BerkeleyGW, CASTEP, ABINIT, MolGW). This release is the independent review of the 3.6.0 additions.

### Fixed
- **ABINIT and MolGW did nothing in the editor in 3.6.0**: their language ids were written in capitals in `package.json` while the code registers lower-case ids, so VS Code never matched a document. A test now checks that every registered language id is contributed by the package and that ids are lower case.
- CASTEP completion inserted scraped documentation text as the placeholder value (one with a `}` that broke the snippet). The keyword table now keeps only defaults that are values, units that are units, and placeholders are escaped. The shipped table no longer holds prose, as the licence note says.
- CASTEP k-point path rows: special-point labels such as `D1`, `E2` or `ee2` are no longer mistaken for numbers (and `1e` is no longer a number).
- ABINIT: an `=` inside a quoted string (a path) is kept; elsewhere it is still a blank.
- Changes to a `.xyz` file re-check the MolGW input that names it; the file watcher no longer reacts to `.abi` files, which have no neighbours.

## 3.6.0 (2026-11-25)

Three more codes, each with its own language, tables generated from the code's own documentation or source, checks that follow its reader, hover, completion, Format Document and quick fixes.

### Added
- **CASTEP** (`.cell` and `.param`): keyword and block tables from the community documentation (names, types, defaults and allowed values only: that documentation declares no licence), block-row checks, exclusive keyword groups, and checks across the cell and param files of one seed (spin, band-structure and phonon k points, fixed ions and cell).
- **ABINIT** (`.abi`, `.abinit`): the 1056 documented variables plus 46 names the readers accept, multi-dataset aware cross-field checks (`typat`, `znucl`, `xred`, `spinat` against `natom` and `ntypat`, `pseudos` against `npsp`, k-point variables against `kptopt`), about 40 rules each tied to the ABINIT source. 1339 inputs of the ABINIT test suite give no false alarm.
- **MolGW** (`molgw.in`, `*.molgw`, or any file starting with `&molgw`): the 249 variables of MolGW 3.4 from `input_variables.yaml`, value checks that follow its namelist reader (`#` is not a comment there), the atom lines checked against `natom` and a named `xyz_file`. All 246 inputs of the MolGW testsuite validate without a false alarm.

## 3.5.0 (2026-11-19)

### Changed
- Machine-learned force field tags (`ML_*`) are their own section again, *Machine-learned force fields*, right after *Calculation*: a `# Machine-learned force fields` header in Format Document and in new INCARs, a card in the builder's Setup column with the everyday `ML_*` tags, and the same group in *All tags*. The *MLFF on-the-fly training* and *production MD* presets stay in the Calculation card and write the same tags.

## 3.4.3 (2026-11-19)

### Changed
- README rewritten around what DFTune does (catching mistakes, building by intent, formatting, cross-file checks, the structure viewer) with concrete examples per code, instead of a list of file types; the demo notes use the new section headers.

## 3.4.2 (2026-11-19)

### Changed
- Marketplace listing: shorter description.

## 3.4.1 (2026-11-19)

### Changed
- Marketplace listing: shorter display name (*DFTune*) and a new description that names the supported codes (VASP, Quantum ESPRESSO, BerkeleyGW) and the structure viewer.

## 3.4.0 (2026-11-18)

Tidying: one grouping for the INCAR and its builder, and fewer menu entries.

### Changed
- **One list of sections for everything.** Format Document, the builder's Setup cards, the *All tags* table, hovers and *New VASP Calculation…* all use the same sections in the same order: Calculation, Electronic structure, Exchange–correlation, Magnetism & spin–orbit, Occupations & smearing, DFT+U, Many-body, Parallelization, Flow control & output (SYSTEM stays on top). Ionic relaxation, molecular dynamics, machine-learned force fields and response properties are now one *Calculation* section, van der Waals is part of *Exchange–correlation*; inside a section the tags keep their finer order. Formatted INCARs are re-headed on the next Format Document (the old headers are recognized and replaced).
- The builder's Setup column has a heading per section with its cards under it (*Calculation type*, *Functional* and *van der Waals*, *Accuracy* under Electronic structure, the DFT+U table, and plain cards for Parallelization and Flow control & output); nested-tag groups come last under *Nested tags*.
- *New VASP Calculation…* writes the same sections and headers as Format Document (with a one-line summary of the choices on top) instead of one comment per choice.
- Menus: the explorer menu offers only *New VASP Calculation…* (folders), *Create Quantum ESPRESSO Input from POSCAR…*, *Create POSCAR from Quantum ESPRESSO Input* and *Open Structure Viewer* (on the files they work on); *Generate k-point Mesh…* is in the editor's context menu and the Command Palette, not on folders and files in the explorer. Every command except *New VASP Calculation…* is hidden from the Command Palette unless a file it applies to is active. All commands are under one *DFTune* category.

## 3.3.0 (2026-11-10)

### Added
- Structure viewer: editing the coordinates of the atom at the text cursor (or the cell) moves the centre of rotation along with the atom, keeping the viewing angle and zoom. Edits to other atoms leave the centre where it is.

## 3.2.1 (2026-11-10)

### Fixed
- Structure viewer: panning (right-drag) had become much slower than the mouse since 3.1.1. The structure now follows the cursor exactly again.

## 3.2.0 (2026-11-10)

### Added
- Structure viewer: putting the text cursor on an atom's line makes that atom the centre of rotation, marked with a wireframe shell. The camera glides over to it without changing the viewing angle or zoom; edits to the file and moving the cursor off the atom lines leave the camera where it is. Clicking an atom selects its line, so it also centres on it.

## 3.1.1 (2026-11-10)

### Fixed
- Structure viewer: dragging rotated about a fixed, tilted axis instead of the screen axes, and stopped at the poles. Rotation is now a free trackball: left/right turns about the screen's vertical, up/down about its horizontal, and the start view and the a/b/c views have the screen-up square to the view.

## 3.1.0 (2026-11-10)

### Added
- Structure viewer for POSCAR, CONTCAR and pw.x inputs (*Open Structure Viewer*, in the editor title bar), in the style of Crystal Toolkit: atoms in Jmol colours, bonds from covalent radii (none between two metals), the unit cell, boundary images, supercells, views down a, b and c, and an axes indicator. Hover an atom for its coordinates; click it to select its line. The view follows edits to the file and is bundled with three.js, so it needs no internet.

## 3.0.1 (2026-11-09)

### Changed
- Shorter README (also the Marketplace page): an overview of what DFTune supports, installing and licensing. The full list of features and checks per file type is in [docs/features.md](https://github.com/LeppertLab/DFTune/blob/main/docs/features.md).

## 3.0.0 (2026-11-06)

BerkeleyGW support is complete: keyword inputs of epsilon, sigma, kernel, absorption and inteqp (2.1–2.4), pw2bgw.x (2.5), the builder (2.6) and checks across the workflow files (2.7). This release is the independent review of the whole series.

### Fixed
- A tab between a keyword and its value is reported (BerkeleyGW cuts the keyword at the first space and stops), with a quick fix; Format Document no longer drops the value of such a line.
- The builder adds new keywords before the first block, so `do_rpa` precedes `begin qpoints`, and leaves `#` comments out of block rows (BerkeleyGW reads them as data).
- The quick fix that removes a blank or comment row inside a block removes the whole line break of CRLF files.
- A kernel input with an unrecognized file name is no longer taken for sigma because of the shared `screened_coulomb_cutoff`.
- The builder shows the cross-file workflow checks too, like the Problems panel.
- Neighbour discovery reads up to 500 inputs per folder and keeps its cache bounded.

### Changed
- The semantic checks share one `Report` type and the span helpers of `BgwReader`.

## 2.7.0 (2026-11-06)

### Added
- Workflow checks across the inputs in one folder (epsilon ↔ sigma, kernel ↔ absorption), each file reporting on its own side: a `screened_coulomb_cutoff` above `epsilon_cutoff` (sigma and kernel), a Sigma `frequency_dependence` that does not match the dielectric matrix (static for 0 and 1, full frequency for 2, Godby–Needs for 3), absorption coarse bands different from the kernel's, different coarse-grid symmetry flags, `extended_kernel`/`full_bse` without an extended kernel (and the reverse), and different `exciton_Q_shift`. Files are paired by the run suffix (`eps_cd.inp` ↔ `sig_cd.inp`), or as the only two of their programs in the folder; a folder with several runs of each is left alone. 98 pairings in the BerkeleyGW testsuite give no false alarm.
- sigma.inp: `screened_coulomb_cutoff` above `bare_coulomb_cutoff`, and computing bands beyond `number_bands` (not with `for_EXX`).

## 2.6.0 (2026-11-06)

### Added
- BerkeleyGW Builder (*Open BerkeleyGW Builder*, or right-click → Open With in the epsilon/sigma/kernel/absorption/inteqp inputs): every keyword and block of the program with its documentation, a control that fits the keyword (checkbox for flags, a list for keywords with listed values, a field, a text area for the rows of a block), search, "Set only", and the problems of the checks above the list. Changes are minimal edits of the text, so undo, git and the text editor stay in sync; comments and unrelated lines are left alone.
- `setBgwKeywords` in the core: set, flag or remove keywords and write or remove blocks.

## 2.5.0 (2026-11-06)

### Added
- pw2bgw.x (`&INPUT_PW2BGW`, files named `pw2bgw.in`/`pw2bgw.inp`) is a Quantum ESPRESSO program of its own: highlighting, hover, completion, Format Document, tables generated from `INPUT_pw2bgw.def` and `pw2bgw.f90` of QE 7.4 (including the `kih_*`, `vxc_hybrid_*` and `vhub_*` variables only the source declares).
- Checks from `pw2bgw.f90`: `real_or_complex` and `vxc_integral` values, `wfng_kgrid` without a positive grid, `vxc_*_nmin` above `vxc_*_nmax`, off-diagonal Vxc with the real flavor, nothing requested. Against the pw.x input next to it: Γ-only k-points, the real flavor with noncollinear, an scf run, Vxc bands above `nbnd`, wavefunctions not saved, prefix and outdir.

### Changed
- `scripts/fetch-qe-tags.mjs` reads `MANDATORY` as required and maps `STRING` to character.

## 2.4.0 (2026-11-06)

### Added
- absorption.inp: checks for what `BSE/inread.f90` refuses: no operator (`use_momentum`, `use_velocity` or `use_dos`; absorption has no default), a zero or missing polarization for the momentum operator with Haydock, fine bands exceeding coarse bands (also for inteqp.inp), `number_iterations` below 1, `diagonalization_primme` without `number_eigenvalues` or with `full_bse`, `skip_interpolation` with `use_velocity`/`eqp_co_corrections`/`read_dtmat`, `read_dtmat` with `eqp_co_corrections`, `eqp_co_corrections` with `noeh_only`, an adjusted Fermi level with only one of `eqp_corrections`/`eqp_co_corrections`, `use_symmetries_fine_grid` with `use_velocity`, `energy_resolution 0`, Voigt broadening without sigma/gamma, `subsample_line` conflicts, and dumping and reading the BSE Hamiltonian in one run. All 26 absorption, 5 inteqp and 10 kernel inputs of the testsuite pass without a false alarm.

### Fixed
- inteqp.inp no longer accepts keywords that only absorption reads (`eqp_corrections`, `energy_resolution`, truncation and screening keywords, …): BerkeleyGW stops on them.

## 2.3.0 (2026-11-06)

### Added
- sigma.inp: checks for the conditions `Sigma/inread.f90` refuses: `frequency_dependence` and `frequency_dependence_method` values, `cd_integration_method`, Hartree–Fock without a `qpoints` block, `qgrid` or a q→0 point, `occ_broadening` without full-frequency contour deformation or `fermi_level_absolute`, `number_diag`/`number_offdiag` larger than their blocks, `sigma_matrix` out of range, `exact_static_ch`, `full_ch_conv_log`, spin indices, `frequency_grid_shift` (and `init_frequency_eval`/`number_frequency_eval` left on the default shift), `dont_symmetrize` without `no_symmetries_q_grid`. Warnings for a `qpoints` block outside Hartree–Fock and for the deprecated `number_kpoints`/`number_qpoints`. All 33 sigma inputs of the testsuite pass without a false alarm.

### Changed
- `band_index_min`/`band_index_max` are no longer required when a `begin diag` block lists the bands.

## 2.2.0 (2026-11-06)

### Added
- epsilon.inp: checks for the combinations `Epsilon/inread.f90` refuses: `frequency_dependence` other than 0, 2 or 3 (and a method other than 0, 1, 2), `delta_frequency = 0` with full frequency, `occ_broadening` without `fermi_level_absolute` (the later of the absolute/relative switches wins), several q→0 points (unless `subsample`) or mixed `is_q0` values, `skip_epsilon` with `skip_chi`, `full_chi_conv_log` out of range, a negative `do_rpa` weight, and a warning for the deprecated `number_qpoints`. All 20 epsilon inputs of the testsuite pass without a false alarm.

### Changed
- Where a specific rule explains a value, the generic "not a documented value" note is dropped.

## 2.1.0 (2026-11-06)

First BerkeleyGW release: the keyword inputs of epsilon, sigma, kernel, absorption and inteqp.

### Added
- New *BerkeleyGW* language for `epsilon.inp`, `sigma.inp`, `kernel.inp`, `absorption.inp`, `inteqp.inp` (and the testsuite spellings `eps_*.inp`, `sig_*.inp`, `absp_*.inp`; other names by distinctive keywords), with highlighting, hover, completion, quick fixes and Format Document.
- Tables of the 332 documented keywords and blocks, generated from the BerkeleyGW 4.0 documentation by `scripts/fetch-bgw-keywords.mjs` (identical to the published manual for all five programs), plus the keywords the Fortran readers accept without documenting them.
- Checks that follow the readers: unknown keywords and blocks, indented keywords and comments, unterminated blocks, blank lines and comments inside blocks, block rows, `do_rpa` order, values of the wrong type, required keywords. 119 real inputs from the BerkeleyGW testsuite validate without any false alarm.
- The documentation excerpts and testsuite fixtures keep the BerkeleyGW license notice (`LICENSES/BerkeleyGW.txt`).

## 2.0.1 (2026-11-04)

### Added
- VASP builder: a SYSTEM field right under the file header, to set the title of the calculation. Titles with `;`, `!` or `#` are written in quotes, so VASP reads them whole.

## 2.0.0 (2026-11-04)

Quantum ESPRESSO is complete: pw.x, ph.x, dos.x, projwfc.x, bands.x, pp.x, plotband.x and plotrho.x inputs (1.1.0–1.9.0), on top of the VASP support. This release hardens all of it after a full code review.

### Fixed
- The builder, the quick fixes and `setVariables` no longer cut into a namelist that ends with `&END` instead of `/` (a variable was inserted inside the word).
- `celldm = 10.0, 0, 1.6` (the array form: each value goes to the next element, also `3*0`) is read like `celldm(1) = …, celldm(2) = …`: no false "needs celldm(3)", and the cell, structure and k-grid checks work.
- Card options with `.`, `/` or `^` (`ATOMIC_VELOCITIES {a.u}`, `SOLVENTS {mol/L}`, `{g/cm^3}`) are recognized; before, such a card was swallowed into the one above it.
- Completion in a namelist that is not closed yet offers the variables of the namelist the cursor is in, not of the first unclosed one.
- Pseudopotentials generated with the same functional but written differently (`PBE`, `SLA PW PBX PBC`, `SLA PW PBE PBE`, …) are no longer reported as mixed functionals.
- The cutoff comment on a converted input was the wrong way round: the 40 Ry placeholder claimed to come from the pseudopotentials. It now says "placeholder" or "suggested by the pseudopotentials".
- The Quantum ESPRESSO builder could show an older text after quick edits (two lookups finishing out of order).
- Changes to `*.inp` pw.x inputs next to a ph.x, dos.x, projwfc.x or bands.x input now trigger a recheck, like `*.in` and `*.pwi`.

### Changed
- Fewer file reads while typing in a QE input: the input is parsed once per check, and the neighbouring pw.x inputs are read in parallel and kept parsed by modification time.
- README organized as VASP and Quantum ESPRESSO.

## 1.9.0 (2026-11-04)

### Added
- pp.x inputs: builder cards and checks from `postproc.f90` and `chdens_module.f90` (`plot_num`, `spin_component`, `emin`/`emax`, `iflag`/`output_format`, vectors and points per `iflag`, a missing `&PLOT`).
- plotband.x and plotrho.x inputs (standard-input answers, one per line): a *QE plotband/plotrho input* language for `plotband.in`, `plotrho.in`, `*.plotband`, `*.plotrho`, with hover on what each line answers and checks of the sequence read from the sources.

### Changed
- A documented scalar may be given as `name(1)` without an error (the source of pp.x declares `spin_component` as an array although the documentation shows a scalar).

## 1.8.0 (2026-11-04)

### Added
- dos.x, projwfc.x and bands.x inputs: builder cards (Brillouin-zone integration for dos.x, energy window, options, files), and checks verified against `PP/src/dos.f90`, `projwfc.f90` and `bands.f90`: the combinations projwfc.x refuses, `spin_component` for bands.x.
- They are compared with the pw.x input next to them (the nscf run for dos.x and projwfc.x, the bands run for bands.x, matched by prefix): prefix and outdir, dos.x with tetrahedra needing an automatic grid, bands.x with Γ-only runs / `lsigma` / `spin_component`, projwfc.x needing wavefunctions and its noncollinear and Γ restrictions.

### Changed
- The variable tables of ph.x, projwfc.x and pp.x now also include the variables the QE source accepts but does not document (e.g. `lforcet`, `only_wfc`, `iverbosity`), so valid inputs using them are not reported as unknown. The generator reads the QE sources from the GitHub mirror.
- ph.x prefix/outdir comparison shares its code with the other programs (warning codes are now `qe-post-prefix` and `qe-post-outdir`).

## 1.7.0 (2026-11-04)

### Added
- ph.x inputs: checks verified against `phq_readin.f90` (title line, the q point line or `qplot` list, `nq1..3` for `ldisp`, Γ for `epsil`, `zue`/`trans`, `modenum` with `ldisp`, `only_init`/`only_wfc`, `tr2_ph`, `start_q`), with fixes for the missing title and q point.
- ph.x against the pw.x input in the same folder: prefix and outdir must match, the pw.x run must be scf with a tight `conv_thr`, no `epsil` for metals. The pw.x input is found by prefix (the scf one when there are several) and rechecked when it changes.
- Builder cards for ph.x: q points (one point, grid, path), electric field, convergence, files.
- The file watcher also follows `*.in` and `*.pwi`, so a ph.x input is rechecked when its pw.x input changes.

## 1.6.0 (2026-11-04)

### Added
- Quantum ESPRESSO Builder for pw.x inputs (*Open Quantum ESPRESSO Builder*, or the gear in the title bar of a QE input; also offered as an alternative editor for `*.pwi`, `scf.in`, `relax.in`, …). Setup cards for calculation, occupations, magnetism, functional, van der Waals and SCF convergence (each choice is detected again when the input is read back), a table of all documented variables per namelist with typed fields, a header with the structure and pseudopotentials, and the checks with fix buttons.
- Text edits of namelist variables that keep comments, layout and order (set, remove, add to a namelist, create a missing namelist in the order QE reads them), also used by the builder.
- `?app=qe&input=<fixture>` in the browser harness shows the builder without VS Code.

## 1.5.0 (2026-11-04)

### Added
- *Create Quantum ESPRESSO Input from POSCAR…*: a formatted pw.x input (scf, relax or vc-relax) for a POSCAR or CONTCAR, with the cell, positions (selective dynamics as `if_pos`), standard atomic masses, a k-point grid at a chosen density, the namelists the calculation needs, and pseudopotentials and cutoffs taken from `$ESPRESSO_PSEUDO` when it exists.
- *Create POSCAR from Quantum ESPRESSO Input*: the structure of a pw.x input as a POSCAR (atoms grouped by species, `if_pos` as selective dynamics).
- A table of standard atomic weights (H–Pu), checked for plausibility in the tests.

## 1.4.0 (2026-11-04)

### Added
- pw.x: the structure. The cell is built as QE builds it (a port of `latgen` for every `ibrav`, with `celldm`, `A…` or `CELL_PARAMETERS`; each lattice is tested against its textbook volume) and the atoms are read from `ATOMIC_POSITIONS` in any unit.
- Hover on the value of `ibrav`/`celldm`/`A` or on `CELL_PARAMETERS`: lengths, angles, volume. Hover on an automatic `K_POINTS` grid: number of k points and spacing in Å⁻¹.
- Checks: atoms closer than 0.5 Å (also across the cell boundary), a cell that cannot be built, an uneven automatic grid (with a balanced one as fix), a shifted grid on a hexagonal cell (fix: offsets 0).
- A missing `K_POINTS` card gets a quick fix with a grid for the cell (0.3 Å⁻¹).
- *Generate k-point Mesh…* works on Quantum ESPRESSO inputs: it replaces or adds the `K_POINTS {automatic}` card at a chosen density.

### Changed
- The command is called *Generate k-point Mesh…* now (it was *Generate KPOINTS Mesh…*).

## 1.3.0 (2026-11-04)

### Added
- Pseudopotentials in pw.x inputs: the files named in `ATOMIC_SPECIES` are found in `pseudo_dir`, `$ESPRESSO_PSEUDO` or `~/espresso/pseudo` and their UPF 1/2 headers read (through `workspace.fs`, so also on Remote-SSH hosts; cached by modification time).
- Hover on a species line: element, type, functional, valence electrons, suggested cutoffs.
- Checks: missing file, pseudopotential for another element than the label, mixed functionals without `input_dft`, `ecutwfc`/`ecutrho` below the generator's suggested minimum, a note on the default `ecutrho` for ultrasoft/PAW, `lspinorb` without spin–orbit pseudopotentials, `nbnd` too small for the number of valence electrons (QE: "too few bands"), and an odd number of electrons with fixed occupations.

## 1.2.0 (2026-11-04)

### Added
- pw.x inputs: Format Document (one variable per line with `=` aligned, documented spelling of names, `.true.`/`.false.`, cards with aligned columns and `{option}` in braces; values, strings and comments untouched, order kept).
- pw.x cross-checks, each verified against the QE 7.4 source: `nat`/`ntyp` against the cards, species labels (case-sensitive), card columns, `ibrav` against `CELL_PARAMETERS` and `celldm`/`A` (including the `celldm(i)` each `ibrav` needs and the units rules), K_POINTS grids and lists (also BZ labels on band paths), `&IONS` for relax/md and `&CELL` for vc-* calculations (with a fix that adds them), `nspin = 2` without smearing, tetrahedra or `tot_magnetization` ("specify occupations"), smearing without `degauss`, tetrahedra without an automatic grid, `ecutrho` against `ecutwfc` (an error only when `ecutrho <= ecutwfc`, as in QE), magnetization notes, the OCCUPATIONS card.
- Warnings for Windows line endings (CRLF) and tab characters, which the QE documentation lists as sources of trouble, with fixes.

## 1.1.0 (2026-11-04)

First Quantum ESPRESSO release: pw.x input files.

### Added
- New *Quantum ESPRESSO* language for pw.x inputs (`*.pwi`, `scf.in`, `relax.in`, `vc-relax.in`, `bands.in`, `pw.*.in`, …); plain-text files that start with `&CONTROL` are switched to it automatically. Highlighting of namelists, variables, cards, strings and numbers.
- Checks for what QE stops on: unknown variables (with *did you mean*), variables in the wrong namelist, namelists out of order, repeated or missing, unterminated namelists and strings, values of the wrong type, several values for a scalar, array indices out of range, required variables. Notes for unquoted strings, values outside the documented options, repeated variables and missing cards. Variables that QE 7.4 still reads but no longer documents are not errors: the old DFT+U input (`lda_plus_u`, `Hubbard_U`, …, replaced by the `HUBBARD` card) is a warning, and the other accepted names (mostly cp.x variables) are silently accepted. The list comes from the namelist declarations in the QE source.
- Hover with description, type, default and allowed values for the 249 variables of pw.x, from the Quantum ESPRESSO 7.4 input documentation (the table also holds ph.x, projwfc.x, dos.x, bands.x and pp.x, for later releases). Completion of variable names, values and namelist/card names. Quick fixes for typos, quoting and near-miss options.
- `scripts/fetch-qe-tags.mjs` regenerates the variable table from the `INPUT_*.def` files of a QE release. The descriptions are excerpts from the QE documentation and keep its GPL-2.0-or-later licence (`LICENSES/GPL-2.0.txt`).

## 1.0.0 (2026-11-03)

DFTune now covers all four VASP input files: the INCAR builder, plus checks, hovers, quick fixes and formatting for INCAR, KPOINTS and POSCAR, and checks against the POTCAR. This release hardens what 0.7–0.9 added, after a full code review.

### Added
- *Generate KPOINTS Mesh…* on a CONTCAR, `*.vasp` or `POSCAR.*` file uses that file's cell (before, it always looked for a file named POSCAR).

### Changed
- The close-atoms check in POSCAR files is exact for any cell shape (strongly skewed cells could hide a close contact) and about 30× faster; it now runs for cells up to 4000 atoms.
- *New VASP Calculation…* no longer offers `KSPACING` when the folder already has a KPOINTS file (VASP would ignore it); it offers to keep or replace the KPOINTS instead.
- The INCAR checks read POSCAR and KPOINTS with the same parsers as their own linters, so both always agree.
- Diagnostics are computed once per edit and shared with the quick fixes. A result that arrives after a newer edit (slow file systems) is dropped; one that was overtaken by a change to a neighbouring file is computed again; a failed check is not remembered.
- The INCAR checks read only the header lines of POSCAR and KPOINTS (species, counts, cell, mesh), not every atom or k point, so large files don't slow down typing in the INCAR.
- *New VASP Calculation…* asks only once before replacing an existing KPOINTS.
- README reorganized by input file.

### Fixed
- A POSCAR with a bad scaling factor or lattice (a template, say) but valid species and counts no longer loses all INCAR checks that depend on it (MAGMOM length, per-species arrays, POTCAR order, the DFT+U table).
- *Generate KPOINTS Mesh…* on a structure file that cannot be read falls back to the POSCAR next to it instead of giving up.
- Format Document no longer repeats words of multi-word keywords: `Line mode` became `Line-mode mode`, `Selective dynamics ! relax` became `Selective dynamics dynamics ! relax`.
- "Remove KGAMMA" was offered for a Monkhorst–Pack KPOINTS file, where KGAMMA has no effect.

## 0.9.0 (2026-11-03)

### Added
- Quick fixes (lightbulb, Ctrl+.) in INCAR, KPOINTS and POSCAR files for problems with an obvious remedy: misspelled and renamed tags, `LASPH`, `LMAXMIX`, `ENCUT` from the POTCAR (1.3 × `ENMAX`), Gaussian smearing, `IBRION`, `ISYM` for MD, `LREAL = Auto`, `EDIFF` for phonons, `IBRION = 6/8` instead of 5/7, removing `NPAR`, `KSPACING`, `KGAMMA`, `GGA` or `ISPIN` where they conflict, Gamma instead of Monkhorst–Pack, a balanced mesh, Direct/Cartesian. In the builder, each fixable problem has a button.
- *Generate KPOINTS Mesh…*: a Γ-centred KPOINTS for the POSCAR at a chosen k-point spacing (coarse 0.5 to very fine 0.12 Å⁻¹, each showing its mesh). From the Explorer or editor context menu of a folder, POSCAR, INCAR or KPOINTS file.
- *New VASP Calculation…* ends with a k-points step: a KPOINTS file for the POSCAR in the folder, or `KSPACING` in the INCAR, at a chosen density.

## 0.8.0 (2026-11-03)

### Added
- POTCAR checks (only the header lines are read): elements and their order against the POSCAR, in both the INCAR and the POSCAR; `ENCUT` below the largest `ENMAX`; the Pulay-stress note for cell relaxations now names a cutoff (1.3 × `ENMAX`), and also flags a set `ENCUT` below 1.2 × `ENMAX`. The builder header lists the POTCARs.
- KPOINTS vs. POSCAR: an even Monkhorst–Pack mesh on a hexagonal cell is a warning (the generic note is dropped for other cells), and a mesh much finer in one direction than the others is noted with a balanced alternative.
- Hovers in KPOINTS: what each line means; on the mesh, the number of k points, the spacing in Å⁻¹ and the equivalent `KSPACING`; on a fully automatic length, the resulting mesh.
- `KSPACING` hover in the INCAR, and the builder header, show the mesh it gives for the POSCAR.
- `ML_LMLFF = .TRUE.` with the same element name for two species groups in the POSCAR is an error (VASP requires distinct names).

### Changed
- KPOINTS and POSCAR files find their neighbours like the INCAR does (`POSCAR.relax` for `KPOINTS.relax`, …) and are rechecked when those change on disk.
- Element names such as `Fe1` (sublattice labels) and `H1.25` (fractional hydrogen) are recognized.

## 0.7.0 (2026-11-03)

### Added
- POSCAR and CONTCAR files (`POSCAR`, `CONTCAR`, `POSCAR.*`, `CONTCAR.*`, `*.vasp`, `*.poscar`): highlighting, checks, hovers and Format Document.
  - Checks: unreadable numbers, zero or invalid scaling factors, a flat or left-handed cell, element names vs. atom counts, unknown element names, missing atoms, selective-dynamics flags, atoms closer than 0.5 Å (including periodic images), and coordinates that look like the other kind (Direct vs. Cartesian).
  - Hover: atom number, element and coordinates on a position line; lattice lengths and angles; the atom range of each element; cell volume.
  - Format Document: aligned lattice vectors and positions, element names above their counts, one spelling of Direct/Cartesian/Selective dynamics. Numbers are kept as written; CONTCAR velocities are left alone.
- CI runs a smoke test on the packaged extension (activation and providers, against a stubbed VS Code API).

## 0.6.0 (2026-11-03)

### Added
- KPOINTS files: syntax highlighting, checks in the Problems panel (unreadable numbers, truncated k-point lists, unpaired line-mode points, bad tetrahedra, and a few hints) and Format Document (aligned columns, one spelling of the mode words).

## 0.5.2 (2026-11-03)

### Added
- Extension icon, also shown at the top of the README.

## 0.5.1 (2026-11-04)

### Added
- Format Document spells the values of logical tags one way across the file, including inside `GROUP { }` blocks: `.TRUE.`/`.FALSE.` (default) or `T`/`F`, set with `dftune.format.logicals` (`keep` leaves them as written).

### Fixed
- An empty `GROUP { }` block (e.g. `KERNEL_TRUNCATION { }`) now gets its card in the builder; on one line it was a syntax error before. Setting a value in the card opens the block up.

## 0.5.0 (2026-11-03)

### Changed
- Renamed from *Project Electrons* to **DFTune**, now at [LeppertLab/DFTune](https://github.com/LeppertLab/DFTune). The extension ID changed to `DaanHolleman.dftune`: uninstall the old *Project Electrons* extension after installing this one.
- Commands, the builder and settings use the `dftune.` prefix; `projectElectrons.format.*` settings become `dftune.format.*`.
- Tag groups reorganized: *General* is gone; PREC, ENCUT, NBANDS, KSPACING, ISYM and similar are in **Electronic structure** (formerly *Electronic minimization*), ISTART, ICHARG and the output switches in **Flow control** (formerly *Output files & DOS*), which comes last. New **Many-body (GW, BSE, RPA)** group; *Linear response & dipoles* is now *Response properties*.
- Licensed under MIT; the tag descriptions from the VASP Wiki are under the GNU FDL 1.2.

### Added
- Documented tags without a curated definition are sorted into a group using the VASP Wiki's categories (about 595 of 609 tags), get a typed field in the builder, and show defaults that depend on other tags on hover.
- A builder card for each nested-tag group used in the file (e.g. `KERNEL_TRUNCATION`), listing all its documented tags; values set there go inside the existing `{ }` block.
- `INIWAV` and `IWAVPR` as curated tags.
- Releases are also published to the VS Code Marketplace (Trusted Publishing from GitHub Actions).

### Fixed
- Format Document keeps commented-out tags (`# ML_MB = 2000`) with their group, and comment lines that close a paragraph with that paragraph.
- Format Document puts `SYSTEM` first.
- Long nested tag names no longer overlap the input field in the builder.

## 0.4.0 (2026-11-02)

### Added
- **Format Document** (Alt+Shift+F) for INCAR files: one statement per line, upper-case tag names, tags grouped by category under `# Category` headers, `=` signs and trailing comments aligned. Values and comments are kept exactly, hand-written section headings on the same topic replace the default headers, and nothing is formatted while the file has syntax problems. Each step can be switched off (`projectElectrons.format.*`).
- `GROUP { ... }` blocks of nested tags (`KERNEL_TRUNCATION`, `PLUGINS`, per-image tags) are read: the tags inside get hover, checks and builder editing, and unbalanced braces are reported.

### Changed
- Errors are reserved for INCAR problems that stop VASP: unreadable values, arrays with too few values, and too few k points for the tetrahedron method. Arrays with too many values, values outside the documented options, lines that are not `TAG = value`, and unsupported combinations are now warnings.

### Fixed
- The ↗ buttons, diagnostics and *Show text* in the builder jump to the editor that already shows the INCAR instead of opening a new split.

## 0.3.0 (2026-11-02)

### Added
- New calculation types in the Calculation card and in *New VASP Calculation…*:
  - phonons from finite differences (`IBRION = 6`) and from DFPT (`IBRION = 8`)
  - elastic constants (`IBRION = 6`, `ISIF = 3`)
  - dielectric tensor and Born charges (`LEPSILON`)
  - optical properties (`LOPTICS`)
- Checks for these setups: `EDIFF` too loose for phonons, `IBRION = 5/7` without symmetry, `LEPSILON` with hybrid functionals, `LEPSILON` together with `LOPTICS`, `LOPTICS` with `ISMEAR = -2`.
- Curated `CSHIFT`, `LRPA` and `LCALCEPS`.
- Pushing a `v*` tag publishes a GitHub Release with the `.vsix` attached.

### Changed
- POSCAR and KPOINTS are watched only in folders with an open INCAR, instead of across the whole workspace (lighter on large cluster file systems).

### Fixed
- `ISIF ≥ 3` with `IBRION = 5–8` (elastic constants) is no longer reported as having no effect.
- Greek letters and symbols in wiki descriptions (η, Å, ⟨⟩) are shown instead of HTML codes.

## 0.2.0 (2026-11-02)

### Added
- Every documented VASP INCAR tag is recognized: the ~600 tags of the VASP wiki, numbered families (`LIBXC1_Pn`, `XCm_Pn`), grouped tags (`KERNEL_TRUNCATION/LTRUNCATE`), and the tags of the VTST and VASPsol patches. Uncommon but valid tags such as `POMASS` are no longer reported as typos.
- `POMASS` as a full tag, checked against the number of species in the POSCAR.
- Hover, completion and the builder's "Other tags" list show the wiki description of every tag.
- Values of uncommon tags are checked against the type the wiki states (logical, integer, real, arrays).
- Warnings for deprecated tags (with the wiki's advice) and notes for older names such as `ML_FF_*` and `LVDW`.
- Tags that VASP doesn't know are reported even without a close match, since VASP silently ignores them.
- KPOINTS support: the KPOINTS file next to the INCAR is read and summarized in the builder header. New checks:
  - `KSPACING` ignored because a KPOINTS file exists
  - no KPOINTS and no `KSPACING` (VASP's default mesh)
  - line-mode KPOINTS without `ICHARG = 11`
  - tetrahedron smearing with a Monkhorst–Pack mesh, `KGAMMA = .FALSE.`, or fewer than 4 k points
- CI on GitHub Actions: typecheck, tests, and the packaged `.vsix` as a build artifact.

## 0.1.0 (2026-10-30)

First version: the INCAR builder.

- Setup by intent (calculation type, functional, magnetism, smearing, van der Waals, accuracy) and a DFT+U table per species.
- About 100 curated tags with typed fields, defaults, units and wiki links.
- Minimal text edits: comments, layout and unknown tags survive; undo and git diffs stay clean.
- Syntax highlighting, hover, completion and diagnostics for plain-text INCARs.
- *New VASP Calculation…* command.
- Runs on the remote host over Remote-SSH.
