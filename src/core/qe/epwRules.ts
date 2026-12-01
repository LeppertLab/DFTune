// Checks for epw.x inputs (https://docs.epw-code.org/doc/Inputs.html). Every error mirrors a condition in
// EPW/src/readin.f90 of Quantum ESPRESSO 7.4, which stops with `errore` (the message is quoted).
//
//   Title line                    (anything; without it EPW prints "Title line not specified" and goes on)
//   &INPUTEPW ... /
//
// EPW continues a ph.x run on a coarse q grid and a pw.x nscf run on a coarse k grid, so the nscf input next
// to it (when there is one) is compared with it as well.

import type { QeDoc } from './parse';
import { checkSamePrefixAndOutdir } from './postRules';
import { Reader } from './reader';
import type { Report } from './rules';

const NL = 'INPUTEPW';

/** Defaults of the variables the checks read (from the assignments in readin.f90, else the declaration). */
const DEFAULTS: Record<string, number | boolean | string> = {
  nsmear: 1, iverbosity: 0, nw: 10, nw_specfun: 100, nqstep: 500, wmin: 0, wmax: 0.3, wmin_specfun: 0, wmax_specfun: 0.3,
  nbndsub: 0, nkf1: 0, nkf2: 0, nkf3: 0, nqf1: 0, nqf2: 0, nqf3: 0, nstemp: 0, ncarrier: 0, etf_mem: 1, degaussw: 0.025, fsthick: 1e10,
  ahc_nbnd: -1, ahc_win_min: -9999, ahc_win_max: -9999,
  ep_coupling: true, epwwrite: true,
  vme: 'wannier', asr_typ: 'simple', system_2d: 'no', elecselfen_type: 'nonadiabatic', scdm_entanglement: 'isolated', filkf: '', filqf: '',
};

export function checkEpw(doc: QeDoc, report: Report) {
  const r = new Reader(doc);
  const nl = r.namelist(NL);
  if (!nl) return;
  const b = (n: string): boolean => r.bool(NL, n) ?? (DEFAULTS[n] === true);
  const num = (n: string): number => r.num(NL, n) ?? (DEFAULTS[n] as number | undefined) ?? 0;
  // Fortran compares strings with case: 'Crystal' is not 'crystal'.
  const str = (n: string): string => {
    const raw = r.entry(NL, n)?.items[0]?.text;
    return (raw === undefined ? ((DEFAULTS[n] as string | undefined) ?? '') : raw.replace(/^(['"])(.*)\1$/, '$2')).trim();
  };
  const at = (n: string) => r.entry(NL, n)?.keySpan ?? nl.nameSpan;
  const val = (n: string) => r.entry(NL, n)?.valueSpan ?? nl.nameSpan;
  const err = (code: string, message: string, span = nl.nameSpan) => report('error', `qe-epw-${code}`, message, span);

  // Several flags that need each other.
  if (r.bool(NL, 'epbread') && r.bool(NL, 'epbwrite')) err('epb', 'epbread cannot be used with epbwrite.', at('epbread'));
  if (b('epbread') && b('epwread')) err('epb', 'epbread cannot be used with epwread.', at('epbread'));
  if (!b('epwread') && !b('epwwrite')) err('epw-io', 'Either epwread or epwwrite needs to be .true. (epwwrite is .true. by default).', at('epwwrite'));
  if (b('elph') && !b('ep_coupling')) err('elph', 'elph = .true. requires ep_coupling = .true.', at('elph'));
  if (b('wannierize') && !b('ep_coupling')) err('wannierize', 'wannierize = .true. requires ep_coupling = .true.', at('wannierize'));
  if (b('elph') && b('wannierize') && b('epwread')) err('wannierize', 'elph and wannierize with epwread: the same wannier90 rotation matrix must be used for the entire run.', at('epwread'));
  if (b('a2f') && !b('phonselfen')) err('a2f', 'a2f requires phonselfen = .true.', at('a2f'));
  if (b('ephwrite') && !b('ep_coupling') && !b('elph')) err('ephwrite', 'ephwrite requires ep_coupling = .true. and elph = .true.', at('ephwrite'));

  // Plasmon and phonon self-energies exclude each other.
  const phonon = ['elecselfen', 'phonselfen', 'specfun_el', 'specfun_ph'].filter((v) => b(v));
  if (b('plselfen') && phonon.length) err('plasmon', `The electron-plasmon self-energy (plselfen) cannot be computed together with the electron-phonon ${phonon[0]}.`, at('plselfen'));
  if (b('specfun_pl') && phonon.length) err('plasmon', `The electron-plasmon spectral function (specfun_pl) cannot be computed together with the electron-phonon ${phonon[0]}.`, at('specfun_pl'));
  if (b('specfun_el') && r.num(NL, 'degaussw') === 0) err('degaussw', 'Adaptive smearing (degaussw = 0) cannot be used with spectral functions: set degaussw > 0.', val('degaussw'));

  // Ranges.
  if (num('nsmear') < 1) err('nsmear', 'nsmear must be at least 1 ("Wrong number of nsmears").', val('nsmear'));
  const verb = num('iverbosity');
  if (verb < 0 || verb > 4) err('verbosity', 'iverbosity must be between 0 and 4.', val('iverbosity'));
  if (num('degaussw') * 4 > num('fsthick')) err('fsthick', `degaussw = ${num('degaussw')} eV is too close to fsthick = ${num('fsthick')} eV: fsthick must be larger than 4 × degaussw.`, r.entry(NL, 'fsthick') ? val('fsthick') : val('degaussw'));
  if (num('nw') < 1 || num('nw') > 1000) err('nw', 'nw must be between 1 and 1000 ("unreasonable nw").', val('nw'));
  if (num('wmin') > num('wmax')) err('wmin', 'wmin is larger than wmax.', val('wmin'));
  if (num('wmin_specfun') > num('wmax_specfun')) err('wmin', 'wmin_specfun is larger than wmax_specfun.', val('wmin_specfun'));
  if (num('nw_specfun') < 2) err('nw-specfun', 'nw_specfun must be at least 2.', val('nw_specfun'));
  if (num('nqstep') < 2) err('nqstep', 'nqstep must be at least 2.', val('nqstep'));
  if (num('nbndsub') > 200) err('nbndsub', 'nbndsub is above 200: EPW has room for 200 Wannier functions at most.', val('nbndsub'));
  if (b('wannier_plot')) {
    if (num('wannier_plot_radius') < 0) err('plot', 'wannier_plot_radius must be positive.', val('wannier_plot_radius'));
    if (num('wannier_plot_scale') < 0) err('plot', 'wannier_plot_scale must be positive.', val('wannier_plot_scale'));
  }

  // Fine grids and the self-energies.
  if ((b('phonselfen') || b('specfun_ph')) && b('mp_mesh_k')) err('mesh', 'The phonon self-energy only works with the full uniform k mesh: mp_mesh_k must be .false.', at('mp_mesh_k'));
  if ((b('elecselfen') || b('specfun_el')) && b('mp_mesh_q')) err('mesh', 'The electron self-energy only works with the full uniform q mesh: mp_mesh_q must be .false.', at('mp_mesh_q'));
  const [filkf, filqf] = [str('filkf'), str('filqf')];
  if (b('ephwrite')) {
    if (b('rand_k') || b('rand_q')) err('ephwrite', 'ephwrite requires uniform fine grids (not rand_k or rand_q).', at('ephwrite'));
    const g = (a: string, c: string) => num(a) !== 0 && num(c) !== 0 && num(a) % num(c) !== 0;
    if (g('nkf1', 'nqf1') || g('nkf2', 'nqf2') || g('nkf3', 'nqf3') || [1, 2, 3].some((i) => num(`nqf${i}`) === 0 && num(`nkf${i}`) !== 0)) {
      err('ephwrite', 'ephwrite requires nkf1, nkf2, nkf3 to be multiples of nqf1, nqf2, nqf3.', at('ephwrite'));
    }
  }
  const anyNkf = num('nkf1') > 0 || num('nkf2') > 0 || num('nkf3') > 0;
  const anyNqf = num('nqf1') > 0 || num('nqf2') > 0 || num('nqf3') > 0;
  if (b('band_plot')) {
    if (!filkf && !filqf) err('band-plot', 'band_plot = .true. needs the k and q points of the path in files: set filkf and filqf.', at('band_plot'));
    if (filkf && anyNkf) err('band-plot', 'Define either filkf or nkf1, nkf2, nkf3 when band_plot = .true., not both.', at('filkf'));
    if (filqf && anyNqf) err('band-plot', 'Define either filqf or nqf1, nqf2, nqf3 when band_plot = .true., not both.', at('filqf'));
  }
  if (filkf && !b('efermi_read')) {
    report('warning', 'qe-epw-fermi', 'With k points read from filkf (a line, not a grid) EPW cannot find the Fermi level: set efermi_read = .true. and fermi_energy.', r.entry(NL, 'filkf')?.keySpan ?? nl.nameSpan);
  }

  // Temperatures: readin.f90 takes the highest index set as the list length (temps(2) alone is a list of two).
  const temps: (number | undefined)[] = Array.from({ length: 50 }, (_, i) => r.elemNum(NL, 'temps', i + 1));
  const held = temps.reduce<number>((m, t, i) => (t !== undefined && t >= 0 ? i + 1 : m), 0);
  const nstemp = num('nstemp');
  if (nstemp > 50) err('nstemp', 'nstemp is above 50: EPW takes at most 50 temperatures.', val('nstemp'));
  if (nstemp > 0 && held === 0) err('temps', 'temps must be given when nstemp > 0.', val('nstemp'));
  if (held === 2 && nstemp > 2 && (temps[0] ?? 0) >= (temps[1] ?? 0)) err('temps', 'temps(1) must be smaller than temps(2) to generate nstemp evenly spaced temperatures.', at('temps'));
  if (held > 0 && temps.every((t) => t === undefined || t <= 0) && temps.some((t) => t === 0)) {
    if (!(b('elecselfen') || b('phonselfen'))) err('temps', 'temps = 0 can only be used with elecselfen or phonselfen.', at('temps'));
    if (!b('efermi_read')) err('temps', 'With temps = 0 the Fermi energy must be given: efermi_read = .true. and fermi_energy.', at('temps'));
  }

  // Carriers and long-range terms.
  const nc = num('ncarrier');
  if (Math.abs(nc) > 1e5 && !b('carrier')) err('carrier', 'ncarrier is set but carrier is not .true.: carrier = .true. is needed to use a doping.', at('ncarrier'));
  if (b('carrier') && Math.abs(nc) < 1e5) err('carrier', 'carrier = .true. needs a doping ncarrier with an absolute value larger than 1E5 cm⁻³ (the default is 0).', r.entry(NL, 'ncarrier') ? val('ncarrier') : at('carrier'));
  if ((b('longrange_only') || b('shortrange')) && !b('lpolar')) err('lpolar', 'longrange_only and shortrange can only be .true. when lpolar = .true.', at(b('longrange_only') ? 'longrange_only' : 'shortrange'));
  if (b('longrange_only') && b('shortrange')) err('lpolar', 'longrange_only and shortrange cannot both be .true.', at('longrange_only'));
  if (b('lpolar') && str('elecselfen_type') === 'adiabatic') report('warning', 'qe-epw-adiabatic', "lpolar with elecselfen_type = 'adiabatic' gives a non-convergent integral: use 'nonadiabatic'.", val('elecselfen_type'));

  // Memory modes.
  const mem = num('etf_mem');
  if (![0, 1, 2, 3].includes(mem)) err('etf-mem', 'etf_mem can only be 0, 1 or 3 (2 is deprecated and becomes 1).', val('etf_mem'));
  if (mem === 2) report('warning', 'qe-epw-etf-mem', 'etf_mem = 2 is deprecated: EPW switches it to 1.', val('etf_mem'));
  if (b('epw_memdist') && mem !== 0) err('memdist', 'epw_memdist only works with etf_mem = 0.', at('epw_memdist'));
  if (mem === 3) {
    const needs: [string, boolean, string][] = [
      ['mp_mesh_k', !b('mp_mesh_k'), 'mp_mesh_k = .true.'],
      ['efermi_read', !b('efermi_read'), 'efermi_read = .true.'],
      ['carrier', !b('carrier'), 'carrier = .true.'],
      ['int_mob', b('int_mob'), 'int_mob = .false.'],
    ];
    for (const [, wrong, need] of needs) if (wrong) err('etf-mem3', `etf_mem = 3 (fast k mesh) needs ${need}.`, val('etf_mem'));
    if (b('phonselfen')) err('etf-mem3', 'phonselfen is not implemented with etf_mem = 3.', val('etf_mem'));
    if (filkf || filqf || b('rand_k') || b('rand_q')) err('etf-mem3', 'etf_mem = 3 requires homogeneous grids (no filkf, filqf, rand_k or rand_q).', val('etf_mem'));
  }
  if (b('lopt_w2b')) {
    if (mem !== 0) err('lopt', 'lopt_w2b = .true. is only supported with etf_mem = 0.', at('lopt_w2b'));
    if (filqf) err('lopt', 'lopt_w2b = .true. works only for homogeneous grids (no filqf).', at('lopt_w2b'));
  }
  if (b('iterative_bte') && [1, 2, 3].some((i) => num(`nkf${i}`) !== num(`nqf${i}`))) err('ibte', 'The fine k and q grids must be the same for the iterative BTE (nkf = nqf).', at('iterative_bte'));

  // Wannier90.
  if (b('auto_projections') && r.entry(NL, 'proj')) err('proj', 'auto_projections cannot be combined with a proj block.', at('auto_projections'));
  if (b('auto_projections') !== b('scdm_proj')) err('scdm', 'auto_projections needs scdm_proj = .true. and the other way round: set both or neither.', at(b('auto_projections') ? 'auto_projections' : 'scdm_proj'));
  if (b('scdm_proj') && !['isolated', 'erfc', 'gaussian'].includes(str('scdm_entanglement'))) err('scdm', "scdm_entanglement must be 'isolated', 'erfc' or 'gaussian'.", val('scdm_entanglement'));
  if (r.has(NL, 'dis_win_min') && num('dis_win_min') > -9999) report('warning', 'qe-epw-dis-win-min', "dis_win_min is ignored: use bands_skipped = 'exclude_bands = ...' to set the lowest band.", val('dis_win_min'));

  // Choices of a fixed set.
  if (!['simple', 'crystal', 'one-dim', 'zero-dim'].includes(str('asr_typ'))) err('asr', "asr_typ must be 'simple', 'crystal', 'one-dim' or 'zero-dim'.", val('asr_typ'));
  if (!['no', 'gaussian', 'dipole_sp', 'quadrupole', 'dipole_sh'].includes(str('system_2d'))) err('system-2d', "system_2d must be 'no', 'gaussian', 'dipole_sp', 'quadrupole' or 'dipole_sh'.", val('system_2d'));
  if (!['adiabatic', 'nonadiabatic'].includes(str('elecselfen_type'))) err('selfen-type', "elecselfen_type must be 'adiabatic' or 'nonadiabatic'.", val('elecselfen_type'));
  if (!['dipole', 'wannier'].includes(str('vme'))) err('vme', "vme must be 'dipole' or 'wannier'.", val('vme'));

  // Wannier function perturbation theory.
  if (b('lwfpt')) {
    if (num('ahc_nbnd') <= 0) err('wfpt', 'ahc_nbnd must be set (> 0) when lwfpt = .true.', at('lwfpt'));
    if (num('ahc_win_min') < -9990 || num('ahc_win_max') < -9990) err('wfpt', 'ahc_win_min and ahc_win_max must be set when lwfpt = .true.', at('lwfpt'));
    if (num('fsthick') < 1e8) err('wfpt', 'fsthick cannot be used with lwfpt = .true.', val('fsthick'));
  }

  // Impurities and magnetic field.
  if (b('assume_metal') && b('ii_g')) err('ii', 'The impurity matrix elements (ii_g) are not compatible with metals (assume_metal).', at('ii_g'));
  if (b('ii_scattering') && !b('ii_g')) err('ii', 'ii_scattering = .true. needs ii_g = .true.', at('ii_scattering'));
  if (num('ii_n') < 0) err('ii', 'The ionized impurity density ii_n must be positive.', val('ii_n'));
  if (b('gb_scattering')) {
    if (num('gb_size') < 1e-20) err('gb', 'gb_scattering = .true. needs a grain size gb_size > 0.', r.entry(NL, 'gb_size') ? val('gb_size') : at('gb_scattering'));
    if (b('ii_only')) err('gb', 'Either gb_scattering or ii_only can be .true., not both.', at('ii_only'));
  } else if (b('gb_only')) err('gb', 'gb_only = .true. needs gb_scattering = .true.', at('gb_only'));
  if (b('ii_only') && b('gb_only')) err('gb', 'Either ii_only or gb_only can be .true., not both.', at('ii_only'));
  if (b('ii_scattering') && b('gb_only')) err('gb', 'Either ii_scattering or gb_only can be .true., not both.', at('gb_only'));
  const field = ['bfieldx', 'bfieldy', 'bfieldz'].some((n) => Math.abs(num(n)) > 1e-20);
  if (field) {
    if (!b('mp_mesh_k')) err('bfield', 'A finite magnetic field is only implemented with k-point symmetry: mp_mesh_k = .true.', at('mp_mesh_k'));
    if (filkf || filqf) err('bfield', 'A finite magnetic field is only implemented with homogeneous k and q grids (no filkf or filqf).', at('filkf'));
  }
}

/**
 * The pw.x nscf input the run continues: same prefix and outdir; its k grid is the coarse grid nk1, nk2, nk3
 * of EPW (which are read from the namelist and must agree).
 */
export function checkEpwAgainstPw(epw: QeDoc, pw: QeDoc, report: Report) {
  const e = new Reader(epw);
  const w = new Reader(pw);
  if (!e.namelist(NL)) return;
  checkSamePrefixAndOutdir(e, w, NL, 'epw', report);
  // Only the nscf (or bands) run holds the coarse grid; an scf run beside it has its own, smaller grid.
  const calc = w.str('CONTROL', 'calculation') ?? 'scf';
  const card = calc === 'nscf' || calc === 'bands' ? w.card('K_POINTS') : undefined;
  if (card?.option === 'automatic') {
    const first = card.lines.find((l) => l.text.trim() !== '');
    const grid = first?.tokens.slice(0, 3).map((t) => Number(t.text));
    const given = ['nk1', 'nk2', 'nk3'].map((n) => e.num(NL, n));
    if (grid && grid.length === 3 && given.every((g) => g !== undefined) && grid.some((g, i) => g !== given[i])) {
      report('warning', 'qe-epw-nk', `nk1, nk2, nk3 = ${given.join(' ')}, but the pw.x input has the k grid ${grid.join(' ')}: EPW expects the coarse grid of the nscf run.`, e.entry(NL, 'nk1')!.keySpan);
    }
  }
}
