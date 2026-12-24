import { describe, expect, it } from 'vitest';
import { entriesNamed } from '../../src/core/folders.ts';
import type { Manifest } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';
import { scan } from './consumer-show.ts';

const FILES = {
  'index.js': '',
  'locale/de.js': 'old',
  'locale/en/index.js': '',
  'locale/notes.txt': '',
  'dist/l/fr.mjs': '',
  'dist/l/it.mjs': 'old',
};

function named(specifier: string, exports: Manifest['exports'] = null): readonly string[] {
  const before = pack(FILES, { exports });
  const after = pack({ ...FILES, 'locale/de.js': 'new', 'dist/l/it.mjs': 'new' }, { exports });
  return entriesNamed({ before, after }, { specifier, mode: 'import' }).map((one) => one.specifier);
}

describe('entriesNamed', () => {
  it('keeps a specifier without an unknown part', () => {
    expect(named('sample/locale/de')).toEqual(['sample/locale/de']);
  });

  it('finds every file of a folder, first the ones that differ', () => {
    expect(named('sample/locale/*')).toEqual(['sample/locale/de.js', 'sample/locale/en/index.js']);
  });

  it('fits what stands behind the unknown part', () => {
    expect(named('sample/*/en')).toEqual(['sample/locale/en/index.js']);
  });

  it('uses the paths that the package offers', () => {
    const exports = { '.': './index.js', './locale/*': './dist/l/*.mjs', './de': './locale/de.js' };
    expect(named('sample/locale/*', exports)).toEqual(['sample/locale/it', 'sample/locale/fr']);
    expect(named('sample/*', exports)).toContain('sample/de');
  });

  it('keeps a name that fits no file', () => {
    expect(named('sample/theme/*')).toEqual(['sample/theme/*']);
  });
});

describe('texts that name a package', () => {
  const looks = (code: string): readonly string[] =>
    (scan({ 'a.js': code }).looks ?? []).map(({ use, specifier }) => `${use} ${specifier}`);

  it('counts them in a file that loads something by an unknown name', () => {
    expect(looks("require(['p'][0]);")).toEqual(['import p', 'read p']);
    expect(looks("import('p/locale/' + name);")).toEqual(['import p/locale/*', 'read p/locale/*']);
  });

  it('does not count them in other files', () => {
    expect(looks("log('p'); require('fs');")).toEqual([]);
    expect(looks("const load = (require) => log('p');")).toEqual([]);
  });

  it('does not count other names', () => {
    expect(looks("require(name); log('pp', 'q/p');")).toEqual([]);
  });
});
