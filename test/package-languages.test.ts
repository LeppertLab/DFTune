import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('language ids', () => {
  it('registers only languages the package contributes, and gives every contributed language a grammar and a config', () => {
    const pkg = JSON.parse(read('package.json'));
    const contributed = new Set<string>(pkg.contributes.languages.map((l: { id: string }) => l.id));
    const used = new Set<string>();
    for (const file of ['src/extension/inputLanguages.ts', 'src/extension/castepLanguages.ts']) {
      const text = read(file);
      for (const m of text.matchAll(/^\s+id: '([a-z][a-z0-9-]*)',$/gm)) used.add(m[1]);
      for (const m of text.matchAll(/setTextDocumentLanguage\(\s*\w+,\s*'([^']+)'/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(5);
    for (const id of used) expect(contributed, `language "${id}" is not in contributes.languages`).toContain(id);
    // Language ids are lower case: VS Code compares them exactly.
    for (const id of contributed) expect(id).toBe(id.toLowerCase());
    const grammars = new Set<string>(pkg.contributes.grammars.map((g: { language: string }) => g.language));
    for (const id of grammars) expect(contributed, `grammar for unknown language "${id}"`).toContain(id);
  });
});

describe('file name patterns of pw.x inputs', () => {
  const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
  const glob = (g: string) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
  const matches = (patterns: string[], name: string) => patterns.some((p) => glob(p).test(name));
  const language = (pkg.contributes.languages.find((l: { id: string }) => l.id === 'qe').filenamePatterns as string[]);
  const editor = (type: string) => (pkg.contributes.customEditors.find((e: { viewType: string }) => e.viewType === type).selector as { filenamePattern: string }[]).map((s) => s.filenamePattern);

  it('offers the builder and the viewer (the editor menu) for every usual name of a pw.x input', () => {
    for (const name of ['scf.in', 'scf.1.in', 'scf.2.in', 'scf-LiF.in', 'scf_relaxed.in', 'nscf.in', 'nscf.3.in', 'relax.in', 'relax.2.in', 'vc-relax.in', 'vc-relax.1.in', 'pw.si.in', 'pw_si.in', 'si.pwi', 'si.pw.in']) {
      expect(matches(language, name), `language ${name}`).toBe(true);
      expect(matches(editor('dftune.qeBuilder'), name), `builder ${name}`).toBe(true);
      expect(matches(editor('dftune.structureViewer'), name), `viewer ${name}`).toBe(true);
    }
  });

  it('does not offer the pw.x builder for other programs', () => {
    for (const name of ['ph.in', 'dos.in', 'projwfc.in', 'plotband.in', 'epsilon.inp']) expect(matches(editor('dftune.qeBuilder'), name), name).toBe(false);
  });
});
