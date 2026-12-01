import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatQe } from '../../src/core/qe/format';
import { qeCompletions } from '../../src/core/qe/hover';
import { parseQe } from '../../src/core/qe/parse';
import { cardsOf, detectProgram, lookupVar, namelistsOf, varsOf } from '../../src/core/qe/tags';
import { validateQe } from '../../src/core/qe/validate';

const fixture = readFileSync(join(__dirname, '..', 'fixtures', 'qe', 'epw.in'), 'utf8');
const parse = (t: string, program: 'pw' | 'epw' = 'epw') => parseQe(t, { cards: cardsOf(program) });
const check = (text: string, pw?: string) => validateQe(parse(text), 'epw', { pw: pw ? parse(pw, 'pw') : undefined });
const codes = (text: string, pw?: string) => check(text, pw).map((d) => d.code);
const epw = (body: string, title = 'epw') => `${title}\n&inputepw\n  prefix = 'si'\n  nk1 = 4 nk2 = 4 nk3 = 4\n  nq1 = 2 nq2 = 2 nq3 = 2\n${body}\n/\n`;

describe('epw.x input', () => {
  it('knows the program and its namelist', () => {
    expect(detectProgram(fixture)).toBe('epw');
    expect(detectProgram('title\n&inputepw\n/')).toBe('epw');
    expect(namelistsOf('epw')).toEqual(['INPUTEPW']);
    expect(varsOf('epw', 'INPUTEPW').length).toBeGreaterThan(250);
    expect(lookupVar('epw', 'INPUTEPW', 'NBNDSUB')?.type).toBe('integer');
    expect(lookupVar('epw', 'INPUTEPW', 'proj')?.dim).toBe('1:200');
  });

  it('accepts the example of the EPW distribution, with and without a title line', () => {
    expect(check(fixture)).toEqual([]);
    expect(check('diamond\n' + fixture)).toEqual([]);
  });

  it('reports a variable EPW does not read', () => {
    expect(check(epw('  eps_acustic = 1.d-2'))[0]).toMatchObject({ code: 'qe-unknown-variable' });
  });

  it('accepts array elements and logicals', () => {
    expect(check(epw("  proj(1) = 'Si:sp3'\n  proj(2) = 'f=0,0,0:s'\n  wdata(1) = 'bands_plot = .true.'\n  temps(1) = 300\n  elph = .true.\n  nbndsub = 4"))).toEqual([]);
  });

  describe('conditions of readin.f90', () => {
    it.each([
      ['epbread = .true.\nepbwrite = .true.', 'qe-epw-epb'],
      ['epwread = .true.\nepwwrite = .false.\nepbread = .true.', 'qe-epw-epb'],
      ['epwwrite = .false.', 'qe-epw-epw-io'],
      ['elph = .true.\nep_coupling = .false.', 'qe-epw-elph'],
      ['a2f = .true.', 'qe-epw-a2f'],
      ['plselfen = .true.\nelecselfen = .true.', 'qe-epw-plasmon'],
      ['nsmear = 0', 'qe-epw-nsmear'],
      ['iverbosity = 5', 'qe-epw-verbosity'],
      ['degaussw = 0.5\nfsthick = 1.0', 'qe-epw-fsthick'],
      ['nw = 2000', 'qe-epw-nw'],
      ['wmin = 1\nwmax = 0.5', 'qe-epw-wmin'],
      ['nbndsub = 300', 'qe-epw-nbndsub'],
      ['phonselfen = .true.\nmp_mesh_k = .true.', 'qe-epw-mesh'],
      ['elecselfen = .true.\nmp_mesh_q = .true.', 'qe-epw-mesh'],
      ['ephwrite = .true.\nnkf1 = 5\nnkf2 = 4\nnkf3 = 4\nnqf1 = 2\nnqf2 = 2\nnqf3 = 2', 'qe-epw-ephwrite'],
      ['band_plot = .true.', 'qe-epw-band-plot'],
      ['nstemp = 3', 'qe-epw-temps'],
      ['carrier = .true.\nncarrier = 10', 'qe-epw-carrier'],
      ['ncarrier = 1.d18', 'qe-epw-carrier'],
      ['shortrange = .true.', 'qe-epw-lpolar'],
      ['lpolar = .true.\nshortrange = .true.\nlongrange_only = .true.', 'qe-epw-lpolar'],
      ['etf_mem = 4', 'qe-epw-etf-mem'],
      ['etf_mem = 1\nepw_memdist = .true.', 'qe-epw-memdist'],
      ['etf_mem = 3', 'qe-epw-etf-mem3'],
      ['lopt_w2b = .true.\netf_mem = 1', 'qe-epw-lopt'],
      ['iterative_bte = .true.\nnkf1 = 4\nnqf1 = 2', 'qe-epw-ibte'],
      ["auto_projections = .true.", 'qe-epw-scdm'],
      ["scdm_proj = .true.\nauto_projections = .true.\nscdm_entanglement = 'bad'", 'qe-epw-scdm'],
      ["asr_typ = 'bad'", 'qe-epw-asr'],
      ["system_2d = 'bad'", 'qe-epw-system-2d'],
      ["vme = 'bad'", 'qe-epw-vme'],
      ['lwfpt = .true.', 'qe-epw-wfpt'],
      ['assume_metal = .true.\nii_g = .true.', 'qe-epw-ii'],
      ['bfieldz = 1.d0', 'qe-epw-bfield'],
      ['carrier = .true.', 'qe-epw-carrier'],
      ['etf_mem = 2', 'qe-epw-etf-mem'],
      ['nstemp = 80\ntemps(1) = 100', 'qe-epw-nstemp'],
      ['nstemp = 5\ntemps(1) = 400\ntemps(2) = 300', 'qe-epw-temps'],
      ['temps(2) = 0', 'qe-epw-temps'],
      ['temps = 0', 'qe-epw-temps'],
      ['lwfpt = .true.\nahc_nbnd = 4\nahc_win_min = -9999\nahc_win_max = 5', 'qe-epw-wfpt'],
      ['band_plot = .true.\nfilkf = "k.dat"\nfilqf = "q.dat"\nnkf1 = 4', 'qe-epw-band-plot'],
      ['filkf = "k.dat"', 'qe-epw-fermi'],
      ['bfieldz = 1.d0\nmp_mesh_k = .true.\nfilkf = "k.dat"', 'qe-epw-bfield'],
      ["lpolar = .true.\nelecselfen_type = 'adiabatic'", 'qe-epw-adiabatic'],
      ['dis_win_min = 2', 'qe-epw-dis-win-min'],
      ["asr_typ = 'Crystal'", 'qe-epw-asr'],
      ["vme = 'Dipole'", 'qe-epw-vme'],
      ['ii_n = -1', 'qe-epw-ii'],
      ['gb_scattering = .true.', 'qe-epw-gb'],
      ['gb_only = .true.', 'qe-epw-gb'],
      ['gb_scattering = .true.\ngb_size = 10\nii_only = .true.', 'qe-epw-gb'],
    ])('%s → %s', (body, code) => {
      expect(codes(epw(body))).toContain(code);
    });

    it('does not report valid combinations', () => {
      expect(check(epw('elph = .true.\nphonselfen = .true.\na2f = .true.\nfsthick = 1.0\ndegaussw = 0.1'))).toEqual([]);
      expect(check(epw('carrier = .true.\nncarrier = 1.d18\nmp_mesh_k = .true.\nefermi_read = .true.\nfermi_energy = 5.0\netf_mem = 3'))).toEqual([]);
      expect(check(epw('nstemp = 3\ntemps(1) = 100\ntemps(2) = 300'))).toEqual([]);
      expect(check(epw('etf_mem = 0\nepw_memdist = .true.'))).toEqual([]);
      expect(check(epw("asr_typ = 'crystal'\nvme = 'dipole'"))).toEqual([]);
      expect(check(epw('ephwrite = .true.\nnkf1 = 4\nnkf2 = 4\nnkf3 = 4\nnqf1 = 2\nnqf2 = 2\nnqf3 = 2'))).toEqual([]);
    });
  });

  it('compares with the pw.x nscf input', () => {
    const pw = (grid: string, prefix = 'si') => `&control\n calculation = 'nscf'\n prefix = '${prefix}'\n/\n&system\n ibrav = 2\n celldm(1) = 10.2\n nat = 1\n ntyp = 1\n ecutwfc = 20\n/\n&electrons\n/\nATOMIC_SPECIES\n Si 28.0 Si.upf\nATOMIC_POSITIONS crystal\n Si 0 0 0\nK_POINTS automatic\n ${grid} 0 0 0\n`;
    expect(codes(epw(''), pw('4 4 4'))).not.toContain('qe-epw-nk');
    expect(codes(epw(''), pw('6 6 6'))).toContain('qe-epw-nk');
    expect(codes(epw(''), pw('4 4 4', 'other'))).toContain('qe-post-prefix');
    // an scf run beside it has its own grid
    expect(codes(epw(''), pw('8 8 8').replace('nscf', 'scf'))).not.toContain('qe-epw-nk');
  });

  it('formats and completes', () => {
    const out = formatQe(fixture);
    expect(out).toBeDefined();
    expect(formatQe(out!)).toBe(out);
    const text = 'epw\n&inputepw\n  nbnd\n/\n';
    const at = text.indexOf('nbnd') + 4;
    expect(qeCompletions(parse(text), 'epw', at).map((c) => c.label)).toContain('nbndsub');
  });
});
