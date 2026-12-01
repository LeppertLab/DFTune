// Generates src/core/qe/epw.generated.ts: the variables of the &inputepw namelist of EPW, from the
// source in Quantum ESPRESSO (EPW/src/readin.f90 and EPW/src/input.f90). Run:
//   node scripts/fetch-epw-variables.mjs [qe-7.4]
// The namelist is the NAMELIST /inputepw/ statement; types, array extents and descriptions come from the
// declarations and `!!` comments of module input; defaults from the assignments in readin.f90.
// EPW is distributed under the GNU GPL (LICENSES/GPL-2.0.txt); the descriptions keep that licence.

import { writeFileSync } from 'node:fs';

const TAG = process.argv[2] ?? 'qe-7.4';
const BASE = `https://raw.githubusercontent.com/QEF/q-e/${TAG}/EPW/src`;
const get = async (f) => {
  const r = await fetch(`${BASE}/${f}`);
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  return r.text();
};
const [readin, input] = await Promise.all([get('readin.f90'), get('input.f90')]);

// Namelist members.
const nlStart = readin.search(/NAMELIST\s*\/\s*inputepw\s*\//i);
const nlText = readin.slice(nlStart).split('\n');
const members = [];
for (let i = 1; i < nlText.length; i++) {
  const line = nlText[i].replace(/!.*/, '');
  members.push(...line.replace(/&\s*$/, '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (!/&\s*(!.*)?$/.test(nlText[i])) break;
}
const names = [...new Set(members)];

// Declarations with their `!!` comments (module input).
const info = new Map();
{
  const lines = input.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(CHARACTER|INTEGER|REAL|LOGICAL|COMPLEX)\b[^:]*::\s*(.*)$/i);
    if (!m) continue;
    const kind = m[1].toUpperCase();
    const len = lines[i].match(/LEN\s*=\s*(\d+)/i)?.[1];
    const doc = [];
    for (let j = i + 1; j < lines.length && /^\s*!/.test(lines[j]); j++) {
      const t = lines[j].replace(/^\s*!!?\s?/, '').trim();
      if (t) doc.push(t);
    }
    // split declarators at top-level commas
    const decl = [];
    let depth = 0, cur = '';
    for (const c of m[2].replace(/!.*/, '')) {
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (c === ',' && depth === 0) { decl.push(cur); cur = ''; } else cur += c;
    }
    decl.push(cur);
    for (const d of decl) {
      const dm = d.trim().match(/^(\w+)\s*(\(([^)]*)\))?\s*(=\s*(.+))?$/);
      if (!dm) continue;
      info.set(dm[1].toLowerCase(), { kind, len, dim: dm[3], init: dm[5]?.trim(), doc: doc.join(' ') });
    }
  }
}

// Descriptions for the members declared elsewhere (`! name : text` comments in readin.f90).
const comments = new Map();
for (const l of readin.split('\n')) {
  const m = l.match(/^\s*!\s*(\w+)\s*:\s*(.+)$/);
  if (m && !comments.has(m[1].toLowerCase())) comments.set(m[1].toLowerCase(), m[2].trim());
}

// Defaults: assignments in readin.f90 between "Set default values" and "Reading the namelist".
const a = readin.indexOf('Set default values for variables in namelist');
const b = readin.indexOf('Reading the namelist inputepw');
const defaults = new Map();
for (const l of readin.slice(a, b).split('\n')) {
  const m = l.replace(/!.*/, '').match(/^\s*(\w+)\s*(\([^)]*\))?\s*=\s*(.+?)\s*$/);
  if (m) defaults.set(m[1].toLowerCase(), m[3]);
}

const TYPE = { CHARACTER: 'C', INTEGER: 'I', REAL: 'R', LOGICAL: 'L' };
// Declared outside module input.
const EXTRA = {
  amass: ['R', '0.d0', 'Atomic mass of each atom type, in amu (read from the pw.x data when 0).', '1:ntyp'],
  outdir: ['C', '.', 'Directory with the pw.x and ph.x data (the save directory of the earlier runs).', ''],
  prefix: ['C', 'pwscf', 'Prepended to the names of the files written by pw.x, ph.x and EPW.', ''],
  iverbosity: ['I', '0', 'Verbosity of the output: 0 normal, 1 to 4 more detail (4 is the maximum).', ''],
  fildvscf: ['C', '', 'Name of the file with the induced potential, as written by ph.x.', ''],
  elph: ['L', '.FALSE.', 'If .TRUE. calculate the electron-phonon coefficients.', ''],
  nq1: ['I', '0', 'Number of q points of the coarse phonon grid along b1 (the grid of the ph.x run).', ''],
  nq2: ['I', '0', 'Number of q points of the coarse phonon grid along b2.', ''],
  nq3: ['I', '0', 'Number of q points of the coarse phonon grid along b3.', ''],
  nk1: ['I', '0', 'Number of k points of the coarse electron grid along b1 (the grid of the nscf run).', ''],
  nk2: ['I', '0', 'Number of k points of the coarse electron grid along b2.', ''],
  nk3: ['I', '0', 'Number of k points of the coarse electron grid along b3.', ''],
  wannier_plot: ['L', '.FALSE.', 'If .TRUE. write the Wannier functions to file for plotting.', ''],
};

const rows = {};
const missing = [];
for (const n of names) {
  const x = EXTRA[n];
  const d = info.get(n);
  if (x) { rows[n] = [x[0], x[1], x[2], [], x[3], false, '']; continue; }
  if (!d) { missing.push(n); rows[n] = ['', '', comments.get(n) ?? 'Accepted by EPW; no description in the source.', [], '', false, '']; continue; }
  const def = defaults.get(n) ?? (d.init && !/^\d+$/.test(d.dim ?? '') ? d.init : '');
  rows[n] = [TYPE[d.kind] ?? '', (def ?? '').replace(/^'(.*)'$/, '$1').replace(/_DP$/i, ''), d.doc || comments.get(n) || 'Accepted by EPW; no description in the source.', [], d.dim ? d.dim.replace(/\s/g, '').split(',').map((x) => (/^\d+$/.test(x) ? `1:${x}` : x)).join(',') : '', false, ''];
}
console.log(`${names.length} variables; no declaration for: ${missing.join(' ') || '-'}`);

const q = JSON.stringify;
let out = `// Generated by scripts/fetch-epw-variables.mjs from EPW/src/readin.f90 and EPW/src/input.f90 of Quantum ESPRESSO ${TAG.replace('qe-', '')}.
// Do not edit by hand: run the script again. The descriptions are excerpts of the source comments of EPW,
// distributed under the GNU General Public License (LICENSES/GPL-2.0.txt), and keep that licence.

import type { QeVarRow } from './tags.generated';

export const EPW_DEFS: { namelists: Record<string, Record<string, QeVarRow>>; cards: Record<string, string[]> } = {
  namelists: {
    INPUTEPW: {\n`;
for (const [n, r] of Object.entries(rows).sort((x, y) => x[0].localeCompare(y[0]))) out += `      ${q(n)}: [${q(r[0])}, ${q(r[1])}, ${q(r[2])}, [], ${q(r[4])}, false, ""],\n`;
out += `    },\n  },\n  cards: {},\n};\n`;
writeFileSync(new URL('../src/core/qe/epw.generated.ts', import.meta.url), out);
console.log('wrote src/core/qe/epw.generated.ts');
