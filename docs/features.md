# DFTune features in detail

Everything DFTune does per file type, with the checks it runs. For an overview, installation and licensing, see the [README](../README.md).

Every check that says "QE stops", "BerkeleyGW stops" or "VASP refuses" was taken from the code or its documentation: for Quantum ESPRESSO and BerkeleyGW from the 7.4 and 4.0 sources, for VASP from the wiki. Where a code only prints a message, DFTune only warns.

## VASP

### INCAR

- **INCAR Builder** (open an INCAR, then click the gear in the editor title bar or run *DFTune: Open INCAR Builder*)
  - *Setup* cards, under the same section headings the formatter writes into the INCAR and in the same order (Calculation, Machine-learned force fields, Electronic structure, Exchange–correlation, Magnetism & spin–orbit, Occupations & smearing, DFT+U, Parallelization, Flow control & output): pick "Relax ions + cell", "Phonons (finite differences)", "HSE06", "Spin-polarized"… and see which tags that writes. Calculation types: single point, relaxations, DOS/bands, phonons (finite differences or DFPT), elastic constants, dielectric tensor, optics, MD (NVT/NpT) and MLFF training/production. The current INCAR is read back into these choices; anything that doesn't fit a preset shows up as *Custom* and is never overwritten silently.
  - *All tags*, grouped in those sections too: about 100 common tags with typed fields, defaults, units, descriptions and VASP wiki links. Every other tag is kept and remains editable as raw text, with its description from the VASP wiki. Each nested-tag group used in the file (e.g. `KERNEL_TRUNCATION { … }`) gets its own card.
  - DFT+U table per species, read from the neighbouring POSCAR.
  - The header shows what the neighbouring files hold: atoms and species, the k-point setup (or the mesh `KSPACING` gives), and the POTCARs.
  - Live checks, with a button for each problem that has a quick fix.
- **The INCAR text stays the source of truth.** The builder applies minimal text edits, so comments, alignment, tag order and unknown tags survive. Undo/redo, git diffs and the plain text editor all stay in sync, and typing in the text updates the builder.
- **In the text editor**: syntax highlighting, hover docs (for `KSPACING` also the mesh it gives for the POSCAR), completion of tags and values, diagnostics in the Problems panel, and quick fixes.
- **Format Document** (Alt+Shift+F) tidies an INCAR, e.g. one written by pymatgen: one statement per line, tag names in upper case, tags grouped in the builder's sections (Calculation, Electronic structure, Exchange–correlation, …) under `# Section` headers, `=` signs and trailing comments aligned, and logical values spelled one way (`.TRUE.`/`.FALSE.` or `T`/`F`). Other values and all comments are kept exactly; hand-written section headings on the same topic replace the default headers. It refuses to run while the file has syntax problems. Each step can be switched off in the settings (`dftune.format.*`).

Checks: typos (`ENCTU` → did you mean `ENCUT`?), tags VASP doesn't know (it silently ignores them), deprecated and renamed tags, invalid values, duplicates, and physics/setup pitfalls such as `NSW > 0` without `IBRION` (silently runs MD), MD without `POTIM`/`TEBEG`, tetrahedron smearing with forces, Methfessel–Paxton by default, Pulay stress in cell relaxations, meta-GGA without `LASPH`, hybrid parameters without `LHFCALC`, `MAGMOM` length vs. atom count (×3 if noncollinear), per-species arrays (`LDAUU`, `LANGEVIN_GAMMA`) vs. POSCAR species, `LMAXMIX` for d/f +U, `ICHARG = 11` with ionic steps, `NCORE` and `NPAR` both set, `LREAL` for large cells, and MLFF runs with the same element name for two species groups.

Known tags are the ~600 INCAR tags on the VASP wiki (including numbered families such as `LIBXC1_Pn` and grouped tags such as `KERNEL_TRUNCATION/LTRUNCATE`), their wiki redirects (older names such as `ML_FF_*`), and the tags of the VTST and VASPsol patches.

### KPOINTS

For `KPOINTS`, `KPOINTS.*`, `KPOINTS_*` and `*.kpoints`: highlighting, checks, hovers, quick fixes and Format Document.

- **Checks** read the file the way VASP does, by line position, and flag what it cannot read: a missing or non-numeric count, subdivisions or coordinates, a file that ends before the announced k points, line-mode points that don't come in pairs, tetrahedron corners outside the k-point list. Softer notes: a mode word VASP reads as generating vectors, all-zero weights, text VASP ignores. Against the POSCAR: an even Monkhorst–Pack mesh on a hexagonal cell, and a mesh much finer in one direction than in the others (e.g. 8 × 8 × 8 for a slab), with a balanced mesh as quick fix.
- **Hover** explains each line; on the mesh you also get the number of k points, the spacing in Å⁻¹ and the equivalent `KSPACING`; on a fully automatic length, the mesh it gives.
- **Format Document** only changes whitespace: mode words get one spelling (`gamma` → `Gamma`), k points and vectors are lined up on the decimal point with their labels in one column, and line-mode segments are separated by one blank line. Numbers are copied as written, and it refuses to run while the file has errors.
- **Generate k-point Mesh…** (right-click in a POSCAR, INCAR, KPOINTS or Quantum ESPRESSO input, or run it from the Command Palette) writes a Γ-centred mesh for the POSCAR at a chosen k-point spacing; for `INCAR.relax` it writes `KPOINTS.relax`. It asks before replacing a file. On a Quantum ESPRESSO input it replaces (or adds) the `K_POINTS {automatic}` card with a grid for that input's cell.

### POSCAR and CONTCAR

For `POSCAR`, `CONTCAR`, `POSCAR.*`, `CONTCAR.*`, `*.vasp` and `*.poscar`: highlighting, checks, hovers, quick fixes and Format Document.

- **Checks**: unreadable numbers, a zero or invalid scaling factor, a flat or left-handed cell, element names that don't match the atom counts or aren't elements, missing atoms, selective-dynamics flags that aren't T/F, atoms closer than 0.5 Å (also across the cell boundary), and Direct/Cartesian mix-ups (fractional coordinates of 3.5, or Cartesian ones that all fit in 1 Å).
- **Hover** over a position for the atom's number, element and coordinates in the other system (and which directions selective dynamics frees); over the lattice for lengths and angles; over a count for the atom range of that element; over the scale for the cell volume.
- **Format Document** lines up the lattice and the positions on the decimal point, puts element names above their counts, and spells `Direct`/`Cartesian`/`Selective dynamics` one way, keeping every number as written and CONTCAR velocities untouched.

### POTCAR

The POTCAR itself is never shown or changed; only its header lines (`TITEL`, `ENMAX`, `ZVAL`) are read. It is checked against the POSCAR, from both the INCAR and the POSCAR: the number of species and their order (a POTCAR in the wrong order runs without complaint and silently uses the wrong potentials). The INCAR's `ENCUT` is compared with the largest `ENMAX`, and cell relaxations get a concrete cutoff (1.3 × `ENMAX`) against Pulay stress.

### Files that belong together

The files of one calculation are found in the same folder: `POSCAR.relax` for `INCAR.relax` (or `KPOINTS.relax`), otherwise `POSCAR`; likewise for KPOINTS and POTCAR. Open files are rechecked when one of their neighbours changes on disk. Only folders with an open input file are watched, which keeps the extension light on large cluster file systems.

### New calculations

**New VASP Calculation…** (right-click a folder): answer a few quick picks and get a commented INCAR. The last pick sets up the k points: a Γ-centred KPOINTS for the POSCAR in the folder, or `KSPACING` in the INCAR, at a density you choose (each option shows the mesh it gives).

### Quick fixes

Problems with an obvious remedy offer a fix (lightbulb, Ctrl+.; in the builder a button): a misspelled or renamed tag, `LASPH` for meta-GGAs, `LMAXMIX` for +U, `ENCUT` from the POTCAR, Gaussian smearing instead of the default or tetrahedra with forces, `IBRION` for `NSW > 0`, removing `NPAR` next to `NCORE` or an ignored `KSPACING`, Gamma instead of Monkhorst–Pack, a balanced k-point mesh, Direct/Cartesian.

## Quantum ESPRESSO

### pw.x

- **Quantum ESPRESSO Builder** (the gear in the editor title bar of a QE input, or *Open Quantum ESPRESSO Builder*): the same idea as the INCAR builder. *Setup* cards pick the calculation (scf, relax, vc-relax, md, nscf, bands), occupations (insulator, metal with smearing, tetrahedra), magnetism (non-magnetic, collinear, noncollinear, spin–orbit), functional, van der Waals correction and SCF convergence, and show which variables each writes; the current input is read back into these choices, and anything that fits no preset shows as *Custom* and is never overwritten silently. *All variables* lists every documented variable of every namelist with a typed field (logicals and fixed options as drop-downs, strings quoted for you), its description, and a jump to the text. The header shows atoms, cell, k points and pseudopotentials; problems come with their fix buttons. Edits are minimal text edits: comments, layout and order survive, and a missing `&IONS` or `&CELL` is added in the right place.

Files are recognized by name (`*.pwi`, `scf.in`, `relax.in`, `vc-relax.in`, `bands.in`, `pw.*.in`, …) or by content: a plain-text file that starts with `&CONTROL` is switched to the *Quantum ESPRESSO* language automatically.

- **Highlighting** of namelists, variables, cards, strings, logicals and numbers.
- **Checks** for what QE itself stops on. Unlike VASP, QE rejects variables it does not know, so these are errors: unknown variables (with *did you mean*), variables in the wrong namelist (`ecutrho` in `&CONTROL` → belongs in `&SYSTEM`), namelists out of order, repeated or missing, unterminated namelists and strings, values of the wrong type (`nbnd = 4.5`, `nosym = yes`), several values for a scalar, array indices out of range, and the required variables (`ecutwfc`, `ibrav` unless `space_group`, `nat`, `ntyp`). Softer: unquoted strings, values outside the documented options (`calculation = 'relx'`), a variable set twice, missing cards, and obsolete variables that QE 7.4 still reads (the old `lda_plus_u` / `Hubbard_U` input, replaced by the `HUBBARD` card). Names that QE accepts but does not document are not reported.
- **Hover** on a variable: description, type, default and allowed values, taken from the Quantum ESPRESSO 7.4 input documentation (249 variables of pw.x; the tables also include ph.x, projwfc.x, dos.x, bands.x and pp.x for the coming releases).
- **Completion** of variable names inside a namelist (required ones first), of the values of variables with a fixed set of options, and of namelist and card names.
- **Quick fixes** for typos, quoting strings, values near an allowed option, and the namelists or settings a check asks for.
- **Cross-checks** between variables and cards, each taken from a condition in the QE 7.4 source: `nat` and `ntyp` against the cards, species labels, the columns of each card, `ibrav` against `CELL_PARAMETERS` and `celldm`/`A`, the `celldm(i)` each `ibrav` needs, the units of `CELL_PARAMETERS`, the K_POINTS grid or list, `&IONS` and `&CELL` for the calculation, `nspin = 2` without smearing (QE stops with "specify occupations"), smearing without `degauss`, tetrahedra without an automatic grid, `ecutrho` against `ecutwfc`, starting magnetization, and Windows line endings or tabs.
- **Structure**: the cell is built the way QE builds it (`ibrav` + `celldm`/`A…`, or `CELL_PARAMETERS`; a port of QE's `latgen`, tested against the textbook volume of every Bravais lattice) and the atoms are read in any unit. Hover the value of `ibrav`/`celldm`/`A` or `CELL_PARAMETERS` for lengths, angles and volume; hover an automatic `K_POINTS` grid for the number of k points and the spacing in Å⁻¹. Checks: atoms closer than 0.5 Å (also across the cell boundary), a cell that cannot be built (impossible angles), an automatic grid much finer in one direction than in the others (e.g. 8 × 8 × 8 for a slab; with a balanced grid as fix), and a shifted grid on a hexagonal cell (breaks the symmetry; fix: offsets 0). A missing `K_POINTS` card gets a fix with a grid for the cell at 0.3 Å⁻¹.
- **Format Document** (Alt+Shift+F): one variable per line with `=` aligned, documented spelling of variable names, `.true.`/`.false.`, `&NAME` and `/` in the usual form, cards with their columns lined up and the option in braces (`ATOMIC_POSITIONS {angstrom}`). Values, strings and all comments are kept and the order stays as written; it refuses to run while the file has syntax errors.

- **Pseudopotentials**: the files named in `ATOMIC_SPECIES` are looked up in `pseudo_dir` (relative to the input's folder; else `$ESPRESSO_PSEUDO`, else `~/espresso/pseudo`) and their UPF headers read (UPF 1 and 2; the potential itself is not read). Hovering a species line shows element, type (norm-conserving, ultrasoft, PAW), functional, valence electrons and the cutoffs the generator suggests. Checks: a file that is not there, a pseudopotential for another element than the species label, pseudopotentials generated with different functionals (without `input_dft`), `ecutwfc`/`ecutrho` below the generator's suggested minimum (the default `ecutrho = 4 × ecutwfc` is often too low for ultrasoft and PAW), `lspinorb` without spin–orbit pseudopotentials, and the number of valence electrons against `nbnd` ("too few bands") and against fixed occupations (an odd number of electrons is a metal).

### Conversion between POSCAR and pw.x

- **Create Quantum ESPRESSO Input from POSCAR…** (right-click a POSCAR or CONTCAR): pick scf, relax or vc-relax and a k-point density, and get `scf.in` / `relax.in` / `vc-relax.in` next to it: `ibrav = 0` with `CELL_PARAMETERS {angstrom}`, `ATOMIC_POSITIONS {crystal}` (selective dynamics become `if_pos` flags), the standard atomic masses, a k-point grid for the cell, the namelists a relaxation needs, and the input formatted. Pseudopotentials are picked from `$ESPRESSO_PSEUDO` (or `~/espresso/pseudo`) when it exists (a PBE file if there is one), and the cutoffs they suggest are used.
- **Create POSCAR from Quantum ESPRESSO Input** (right-click a pw.x input): writes `POSCAR` next to it, atoms grouped by species, `if_pos = 0` becoming selective dynamics. Both ask before replacing a file.

### ph.x

Phonon inputs (`ph.in`, `*.phi`, or any file starting with `&inputph`) get the same support: highlighting, hover and completion for the 69 variables of `&INPUTPH`, Format Document, and the builder with cards for the q points (one point, a grid, a path), the electric field and the convergence. Checks, each from `phq_readin.f90`: the title line before the namelist (a first line `&inputph` is an error, with a fix), the q point line after it (or the `nqs` list with `qplot`), `nq1 nq2 nq3` for `ldisp`, the Γ point for `epsil`, and the combinations QE refuses (`zue` without `trans`, `modenum` with `ldisp`, `only_init` with `only_wfc`, `tr2_ph <= 0`, `start_q < 1`). When the pw.x input of the run is in the same folder (same prefix, the scf one if there are several) it is compared: prefix and outdir must match, the pw.x run must be scf with a tight `conv_thr`, and `epsil` is refused for metals.

### dos.x, projwfc.x, bands.x

Inputs that start with `&DOS`, `&PROJWFC` or `&BANDS` get highlighting, hover and completion, Format Document, builder cards (Brillouin-zone integration, energy window, options, files) and checks from the QE 7.4 sources: for projwfc.x the combinations it refuses (`pawproj` with `lforcet` or `tdosinboxes`, `lforcet` without `lsym = .false.`, `diag_basis` with `pawproj`) and for bands.x `spin_component`. They continue a pw.x run, so the pw.x input in the same folder (same prefix; the nscf run for dos.x and projwfc.x, the bands run for bands.x) is compared: prefix and outdir must match; dos.x with tetrahedra needs `K_POINTS {automatic}`; bands.x refuses Γ-only runs, `lsigma` without `noncolin` and `spin_component` 2 without `nspin = 2`; projwfc.x needs the wavefunctions (not `disk_io = 'nowf'`) and refuses `pawproj`/`diag_basis` for noncollinear runs.

### pp.x, plotband.x, plotrho.x

- **pp.x** (`&INPUTPP` + `&PLOT`) gets highlighting, hover, completion, Format Document, builder cards (what to extract, how to plot it) and checks from `postproc.f90` and `chdens_module.f90`: valid `plot_num` values, `spin_component` for what is plotted, `emin <= emax`, `iflag` and `output_format` both set (otherwise pp.x exits without a plot), valid output formats, the vectors `e1`/`e2`/`e3` (present, orthogonal) and `nx`/`ny` for each `iflag`, and the 3D formats for `iflag = 3`.
- **plotband.x and plotrho.x** have no namelist: they read their answers to prompts from standard input, one value per line (`plotband.x < plotband.in`). Files named `plotband.in`, `plotrho.in`, `*.plotband` or `*.plotrho` get a hover that says which prompt each line answers and checks of the sequence: the energy range, the output files (a blank PostScript name stops the program), the Fermi energy and tics, and for plotrho.x the logarithmic-scale answer and the contour levels. Other file names: pick the language *QE plotband/plotrho input* in the status bar.

### epw.x

EPW (electron-phonon coupling with Wannier functions, part of Quantum ESPRESSO) reads `&INPUTEPW` after an optional title line. Files named `epw.in`, `epw*.in` or `*.epw.in` get highlighting, hover, completion, Format Document and checks. The variable table has all 269 variables of the namelist in `EPW/src/readin.f90` (types and array extents from `input.f90`, defaults from the assignments in `readin.f90`, descriptions from the source comments); regenerate it with `node scripts/fetch-epw-variables.mjs`.

The checks mirror the `errore` calls of `readin.f90`: `epbread` with `epbwrite` or `epwread`, neither `epwread` nor `epwwrite`, `elph` or `wannierize` without `ep_coupling`, `a2f` without `phonselfen`, plasmon and phonon self-energies together, `degaussw` too close to `fsthick`, ranges of `nsmear`, `iverbosity`, `nw`, `nqstep`, `nbndsub`, `wmin`/`wmax`, `mp_mesh_k` with the phonon self-energy and `mp_mesh_q` with the electron self-energy, `ephwrite` on grids that are not multiples of each other, `band_plot` with or without `filkf`/`filqf`, `temps` and `nstemp`, `ncarrier` without `carrier`, `longrange_only`/`shortrange` without `lpolar`, the `etf_mem` modes (`epw_memdist`, the fast k mesh, `lopt_w2b`), `iterative_bte` with different fine grids, `auto_projections` and `scdm_proj`, the values of `asr_typ`, `system_2d`, `vme`, `elecselfen_type`, `lwfpt` without `ahc_nbnd` and the window, impurity scattering and a finite magnetic field. Against the pw.x nscf input in the same folder: a different `prefix` or `outdir`, and `nk1 nk2 nk3` different from its automatic k grid.

### pw2bgw.x

The converter from a pw.x run to BerkeleyGW's `WFN`, `RHO` and `vxc.dat` (`&INPUT_PW2BGW`, also named `pw2bgw.in`) gets highlighting, hover, completion, Format Document and checks from `PP/src/pw2bgw.f90`: the variables of QE 7.4 (46, including `kih_*`, `vxc_hybrid_*` and `vhub_*`, which the source reads but the documentation omits), `real_or_complex` and `vxc_integral` values, a `wfng_kgrid` without positive `wfng_nk1..3`, `vxc_*nmin` above `vxc_*nmax`, off-diagonal Vxc with the real flavor, and a run that requests no output. Against the pw.x input next to it (a `bands` or `nscf` run): `K_POINTS gamma` (BerkeleyGW cannot use it), the real flavor with a noncollinear run, an scf run, Vxc bands above `nbnd`, and wavefunctions not saved.

## BerkeleyGW

### epsilon.inp, sigma.inp, kernel.inp, absorption.inp, inteqp.inp

BerkeleyGW reads a fixed file name per program, so the program is taken from the file name (`epsilon.inp`, `sigma.inp`, `kernel.inp`, `absorption.inp`, `inteqp.inp`, and the testsuite spellings `eps_cd.inp`, `sig_GPP.inp`, `absp_haydock.inp`, …); a file with another name is recognized by keywords only one program has (`epsilon_cutoff`, `band_index_min`, `number_val_bands_fine`, …). The inputs of BerkeleyGW's other tools are never guessed.

- **Highlighting, hover and completion** for the 332 documented keywords of the five programs (type, unit, required, documentation and the allowed values, taken from the BerkeleyGW 4.0 manual), including the `begin … end` blocks.
- **Checks that follow the Fortran readers**, which are strict: an unknown keyword stops BerkeleyGW (with *did you mean*; keywords are case-sensitive, `RPA_insulator`), a keyword or a `#` comment that does not start in the first column is read as a keyword with an empty name and stops it (with a fix), a block ends only at a line that is exactly `end`, blank lines and comments inside a block are read as rows, block rows need their numbers (`qpoints`, `kpoints`, `diag`, `offdiag`), `do_rpa` must come before `begin qpoints`, absorption/kernel/inteqp inputs have no blocks, values of the wrong type, and the keywords the documentation marks as required. Keywords BerkeleyGW reads without documenting them are accepted.
- **Across the workflow**: inputs in the same folder are checked against each other. epsilon ↔ sigma: `screened_coulomb_cutoff` above `epsilon_cutoff`, a Sigma `frequency_dependence` the dielectric matrix does not fit. kernel ↔ absorption: different coarse bands, coarse-grid symmetry flags, `extended_kernel`/`full_bse` or `exciton_Q_shift`. Files are paired by run suffix (`eps_cd.inp` with `sig_cd.inp`) or as the only two of their programs in the folder.
- **Builder**: *Open BerkeleyGW Builder* (editor title button, or Open With…) lists every keyword and block of the program with a fitting control (checkbox for flags, list for keywords with listed values, a text area for block rows), search and "Set only", with the diagnostics on top. Edits are minimal changes of the text.
- **epsilon.inp** is also checked for the combinations Epsilon refuses (from `Epsilon/inread.f90`): `frequency_dependence` other than 0, 2 or 3, `delta_frequency = 0` for full frequency, `occ_broadening` without `fermi_level_absolute` (the Fermi level is relative by default), more than one q→0 point (unless `subsample`) or mixed `is_q0` values, `skip_epsilon` with `skip_chi`, `full_chi_conv_log` out of range, a negative `do_rpa` weight, and the deprecated `number_qpoints`.
- **sigma.inp** is checked against `Sigma/inread.f90`: the frequency dependence and its method, Hartree–Fock without a `qpoints` block, `qgrid` or a q→0 point (and a `qpoints` block that is ignored otherwise), `occ_broadening` without contour deformation or `fermi_level_absolute`, `number_diag`/`number_offdiag` larger than their blocks, `sigma_matrix`, `exact_static_ch`, `full_ch_conv_log`, spin indices, `frequency_grid_shift` with `init_frequency_eval`/`number_frequency_eval`, and `dont_symmetrize` without `no_symmetries_q_grid`.
- **absorption.inp** is checked against `BSE/inread.f90`: a missing operator (`use_momentum`, `use_velocity` or `use_dos`), a missing polarization for Haydock with the momentum operator, fine bands above coarse bands (inteqp too), iteration counts, PRIMME needs, incompatible interpolation / `eqp_*corrections` / `read_dtmat` / Fermi-level combinations, zero `energy_resolution`, Voigt broadening and subsampling. kernel.inp has no checks beyond the syntax and required keywords: its reader has no further conditions.
- **Format Document** is deliberately conservative: it aligns the values of keyword lines, trims whitespace and collapses blank lines, and leaves comments, block rows, ordering and values exactly as written.

The tables are generated from a BerkeleyGW distribution with `node scripts/fetch-bgw-keywords.mjs <BerkeleyGW-4.0 directory>`; 119 real inputs of its testsuite validate without a single false alarm.

## CASTEP

### *.cell and *.param

CASTEP inputs come in pairs, `<seed>.cell` (the structure: `%BLOCK … %ENDBLOCK` blocks and `keyword : value` lines) and `<seed>.param` (the calculation). Both get a language (`.cell`, `.param`) with highlighting, hover, completion, Format Document and quick fixes. Keywords are case-insensitive and may be separated by `:`, `=` or a space, as CASTEP reads them.

- **Checks** for what CASTEP cannot read: an unterminated block or a `%BLOCK` without a name, a missing lattice or positions block (unless `UNIT_CELL` is given), `LATTICE_CART` together with `LATTICE_ABC`, `POSITIONS_FRAC` with `POSITIONS_ABS`, a non-numeric value for a numeric keyword, the wrong number or type of items in a block row (lattice, positions, species, k points, constraints), an invalid `basis_precision`, and `CELL_CONSTRAINTS` that reuse one integer for a length and an angle. Warnings for what the documentation lists but CASTEP may accept: two k-point or symmetry specifications at once, options outside the documented list, a keyword in the wrong file, lattice lengths and angles out of range, k-point weights not summing to 1.
- **Unknown keywords are warnings**, not errors: the documentation is not a complete keyword list (`castep -h all` is), so a name it does not mention may still be valid. Names are suggested with *did you mean*.
- **Across the pair** (the `.param` and `.cell` of the same seed, found in the same folder): spin polarisation without initial spins, `SPIN=` in the positions while the param file says `spin_polarised false`, a band-structure task without `SPECTRAL_KPOINT_*` (also `BS_` and `OPTICS_`), a phonon task without `PHONON_KPOINT_*`, and a geometry optimisation with both `FIX_ALL_IONS` and `FIX_ALL_CELL`.
- **Format Document** uses ` : `, aligns consecutive keyword lines, keeps comments and never changes block contents.

The keyword table (54 cell and 178 param keywords) is generated from the [CASTEP community documentation](https://castep-docs.github.io/castep-docs/) with `node scripts/fetch-castep-keywords.mjs <checkout>`. It holds names, types, defaults and allowed values only, because that documentation declares no licence. The six tutorial inputs of the documentation validate without a diagnostic.

## MolGW

### molgw.in

MolGW (all-electron Gaussian-basis GW and BSE for molecules) reads a Fortran namelist `&molgw … /` followed by the atoms. Files named `molgw.in`, `*.molgw` or `*.molgw.in` get their own language, and a plain `.in`, `.inp`, `.dat` or `.txt` file whose first line is `&molgw` is switched to it.

- **Highlighting, hover and completion** for the 249 variables of MolGW 3.4 (type, default, section of the manual, description, allowed values), taken from `input_variables.yaml` in its repository, and for element symbols in the atom lines.
- **Checks that follow the reader.** MolGW reads the namelist with plain Fortran input, so only `!` starts a comment: `#` is a warning with a quick fix. Errors for values the code rejects (`scf`, `postscf`, `mixing_scheme`, `pt3_a_diagrams`, `move_nuclei`, `length_unit`, `excit_name` and every yes/no variable), an unknown variable, no basis at all (`basis`, `ecp_basis` or a per-atom basis), `natom` not matching the atom lines (or the `xyz_file` it names), an unknown element, and a blank or comment line among the atoms (the atoms are read by list-directed input). Values the manual lists but the code does not check (`gaussian_type`, the `*_quality` variables, `frozencore`, `init_hamiltonian`, …) and unquoted strings are warnings.
- **Format Document** puts one variable per line with the `=` aligned, aligns the atom columns, keeps comments and never changes a number.

The table is generated with `node scripts/fetch-molgw-keywords.mjs <molgw checkout>`, which reads the source as data. All 246 inputs of the MolGW testsuite validate without a false alarm (the one hit, a `mixing_scheme` set twice in `he_wb97.in`, is real).

## ABINIT

### *.abi, *.abinit

ABINIT main inputs get their own language (`*.abi`, `*.abinit`; a `.in` file is never claimed). ABINIT reads the file as one stream of blank-separated words, so the parser does the same: several variables per line, values on later lines, `#` and `!` comments, `=` as a blank, case-insensitive names, units after the values (`ecut 20 Ry`, `acell 3*7.5 Angstrom`), repeats (`3*10.2`, `*0.0`), fractions and `sqrt()`, quoted strings, and the dataset syntax (`ecut1`, `ecut?2`, `ecut1?`, and the series `ecut:` with `ecut+` or `ecut*`).

- **Highlighting, hover and completion** for the 1056 variables of the ABINIT documentation (type, dimension, default, mnemonic, units, the description and the allowed values, from `abimkdocs/variables_abinit.py`), plus the 46 names ABINIT reads without documenting them. Completion offers variable names, the listed values after an integer or string variable (`optdriver`, `ixc`, `geoopt`, …) and the units after the values of an energy or length variable.
- **Checks that follow ABINIT's parser and readers** (`m_parser.F90`, `m_invars1.F90`, `m_invars2.F90`, `m_ingeo.F90`, `m_inkpts.F90`, `m_chkinp.F90`); each names where the rule comes from. Errors are kept for what stops ABINIT: an unknown variable (with *did you mean*), a number it cannot read (`natom 2.0`), a tab or a minus sign followed by a blank, a string without quotes (`geoopt bfgs`), a dataset index or series without `ndtset`, a variable appended with `0`, the same variable twice, `jdtset`/`udtset` that do not fit `ndtset`, missing `natom`, `znucl`, `ecut` or `xred`/`xcart` (or both positions), arrays with too few values, `typat` outside 1…`ntypat`, a `pseudos` list that is not `npsp` long, `ntypat` differing between datasets without `npsp`, `ngkpt` together with `kptrlatt`, `nshiftk` without `shiftk`, a band structure (`kptopt < 0`) without `kptbounds`, `ndivsm`/`ndivk` or `iscf -2`, an `ionmov` ABINIT does not know, `optcell` with an `ionmov` that cannot optimize the cell, and the SCF convergence criteria: more than one of `toldfe`, `toldff`, `tolrff`, `toldmag` and `tolvrs`, or none (with `tolwfr` coupled where ABINIT allows it).
- **Warnings** for what ABINIT silently ignores: more values than an array reads (`typat` longer than `natom`), a dataset index the datasets do not run (`ecut3` with `ndtset 2`), `ngkpt`/`kptrlatt`/`shiftk` with a `kptopt` that does not read them, `optforces` other than 1 with `toldff`/`tolrff`, a series without its partner, and a suffix ABINIT never matches.
- **Across datasets**: every check looks up the value ABINIT would use for each dataset (the dataset's own `natom1`, a `?` pattern, or the plain name), so `typat` is compared with each dataset's `natom`; arrays shared between datasets of different sizes are not flagged, as the tutorial does.
- **Format Document** is deliberately conservative: it puts every variable on its own line, aligns the values of consecutive lines (a variable with rows below lines up with them), trims whitespace and collapses blank lines, and leaves comments, ordering, words, units and numbers exactly as written. It refuses a file with a tab or an unmatched quote.

The table is generated with `node scripts/fetch-abinit-variables.mjs`, which reads the ABINIT sources as data and never runs them; 1339 inputs of the ABINIT test suite are checked without a false alarm (the checks that fire there are real: a duplicated `plowan_compute3`, variables for datasets that are not run, `ngkpt` left over with `kptopt 0`) and format idempotently without a changed word or comment.

## Structure viewer

*Open Structure Viewer* (the button in the editor title, or *Open With…*) shows the crystal structure of a POSCAR, CONTCAR or pw.x input in 3D, in the style of Crystal Toolkit:

- Atoms in Jmol colours, sized by covalent radius, with one outline around the (super)cell and an a/b/c axes indicator.
- Bonds between atoms closer than the sum of their covalent radii (Cordero et al. 2008) plus a tolerance (`bondTolerance`, 0.45 Å by default); no bonds between two metals. A metal that this rule leaves without any non-metal neighbour takes its nearest shell of non-metals when that is within 20 % of the limit (the A site of a halide perovskite, whose Cs–I distance is just over it, gets its twelve iodides). Single pairs can be set in the settings (`"Ti-O": 2.4`, or `false` for never).
- **Atoms outside the cell.** The atoms inside the cell and within `dftune.viewer.searchMargin` beyond each face (Å, inclusive, 0 by default so atoms exactly on a face are drawn) start a search for the atoms bonded to them, as in VESTA's default boundary modes. Those atoms pull in their bonded atoms, one shell: an ionic bond is followed from the cation to its anions and not back (an iodide on a face does not pull in the lead outside it), the neighbours found do not search further (diamond-type Si shows 28 atoms and 32 bonds, as VESTA does), and a cation with more than eight anions (the A site of a perovskite) pulls none in unless its element is in `polyhedraCentres`. Only bonds of carbon are followed further, up to `dftune.viewer.searchDepth` bonds (4 by default), so a molecule cut by the boundary is completed. Bonds therefore never stop at the cell wall, and a molecule or polyhedron cut by the boundary is completed to that depth. There is no option to switch this off. Supercells up to 6×6×6.
- **Polyhedra.** The *Polyhedra* checkbox (off unless `dftune.viewer.polyhedra` is set) draws a translucent coordination polyhedron, with edges, around every cation: the convex hull of the anions bonded to it (O, F, Cl, Br, I, S, Se, Te, N, P, As or C that is more electronegative than the centre; never H), three to sixteen corners. By default every element with three to eight such neighbours gets one (larger shells, like the twelve-coordinated A site, cover their neighbours and are left out); `dftune.viewer.polyhedraCentres` limits that to a list. Polyhedra are drawn for atoms whose whole first shell is drawn, so those at the boundary are complete. The opacity is `polyhedraOpacity`.
- Drag to rotate, right-drag to pan, scroll to zoom; buttons to look down a, b or c.
- Hover an atom for its number, species and fractional and Cartesian coordinates; click it to select its line in the text editor.
- The atom on the text cursor's line is the centre of rotation: moving the cursor to another atom glides the view over to it, keeping the angle and zoom you set. Editing that atom's coordinates (or the cell) moves the centre along with it.
- The view follows the text as you edit it. A VASP 4 POSCAR takes its species from the POTCAR next to it.

The toolbar has *Bonds*, *Polyhedra*, *Unit cell*, the supercell repetitions, the a/b/c views and *Reset view*, and a second row with the *Polyhedra opacity*, *Bond tolerance* and *Search margin* sliders. The checkboxes and the three sliders are settings (`dftune.viewer.bonds`, `polyhedra`, `unitCell`, `polyhedraOpacity`, `bondTolerance`, `searchMargin`): a click, or releasing a slider, writes the setting (to the folder or workspace settings if it is set there, else your user settings), so every viewer, open or opened later, follows it. The other settings are `atomSize`, `polyhedraCentres`, `bondLengths`, `adaptiveBonds`, `searchDepth` and `rotateSpeed` (how far the structure turns for a mouse movement, 3 by default). Only the supercell repetitions are per viewer.

### Trajectories
An XDATCAR (fixed or variable cell) or a multi-frame XYZ / extended XYZ file opens as text; *Open With… → Trajectory Viewer* (or the viewer button) shows it with a playback bar along the bottom: play/pause, a frame slider with the frame number (and the step or time when the file has one), a speed slider (`dftune.viewer.playbackFps`, 1–60) and a stride slider (`dftune.viewer.playbackStride`, show every n-th frame). Playback stops at the last frame (play again starts over), or starts again from the first one when the ↻ loop button is on.
- **Large files.** The file is indexed once and frames are read on demand, so a 100 MB XDATCAR with 15,000 frames is fine once VS Code's large-file limits allow opening it.
- **Live and exact.** While playing or dragging the slider the bonds, polyhedra and boundary atoms are fixed from a few sampled frames (those present in most of them) and each frame only moves the atoms. When you pause or release the slider the frame is drawn in full, with its own bonds.
- **Text link.** Clicking an atom selects its line in the current frame; moving the cursor in the text moves the viewer to that frame and atom. The viewer re-reads the file when it is saved or changes on disk, not on every keystroke.
- The camera stays where it is during playback; *Reset view* fits again. Atoms are wrapped into the cell in every frame.

Everything is bundled (three.js), so it works offline over Remote-SSH like the builders.

## Extending DFTune

Tag defaults follow the [VASP wiki](https://vasp.at/wiki) for VASP 6. The Quantum ESPRESSO variable table is generated from the input definitions of a QE release with `node scripts/fetch-qe-tags.mjs [qe-7.4]`. To add a tag, add a `TagDef` to `src/core/tags/definitions.ts`. The full tag list in `src/core/tags/wikiTags.generated.ts` is refreshed with `node scripts/fetch-wiki-tags.mjs`. Patch tags (VTST, VASPsol) live in `src/core/tags/known.ts`. To add a preset, add a choice to `src/core/intents/definitions.ts`; the tests check automatically that every choice is detected again after it is applied.
