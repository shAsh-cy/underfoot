import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWNER, SLUG } from '../src/product.ts';

interface Import {
  readonly file: string;
  readonly target: string;
  readonly typeOnly: boolean;
}

const IMPORT = /^(?:import|export)\s+(type\s+)?[^;]*?from\s+'([^']+)'/gms;

function sources(folder: string): readonly string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.includes('dist/'))
    .map((name) => `${folder}/${name}`);
}

function importsOf(file: string): readonly Import[] {
  return [...readFileSync(file, 'utf8').matchAll(IMPORT)].map(([, type, target = '']) => ({
    file,
    target: target.startsWith('.') ? path.posix.join(path.posix.dirname(file), target) : target,
    typeOnly: type !== undefined,
  }));
}

/** Imports that break a rule, as readable lines. */
function broken(folder: string, allowed: (one: Import) => boolean): readonly string[] {
  return sources(folder)
    .flatMap(importsOf)
    .filter((one) => !allowed(one))
    .map((one) => `${one.file} imports ${one.target}`);
}

describe('dependency direction', () => {
  it('keeps core free of everything but the parser', () => {
    const allowed = ({ file, target }: Import): boolean =>
      target.startsWith('src/core/') ||
      (target === '@babel/parser' && file === 'src/core/parse.ts');
    expect(broken('src/core', allowed)).toEqual([]);
  });

  it('lets acquire and render use only types from core', () => {
    const allowed = (one: Import): boolean =>
      one.target.startsWith(path.posix.dirname(one.file)) ||
      one.target === 'src/product.ts' ||
      (one.target.startsWith('src/core/') && one.typeOnly) ||
      (one.file === 'src/render/share.ts' && one.target === 'src/core/validate.ts');
    expect([...broken('src/acquire', allowed), ...broken('src/render', allowed)]).toEqual([]);
  });

  it('lets node use acquire, core and render but not the entry points', () => {
    const allowed = ({ target }: Import): boolean =>
      /^(?:src\/(?:core|acquire|render|node|product)|node:|yaml$)/.test(target);
    expect(broken('src/node', allowed)).toEqual([]);
  });

  it('keeps the site away from Node code', () => {
    const allowed = ({ target }: Import): boolean =>
      !target.startsWith('src/node/') && !target.startsWith('node:');
    expect(broken('site', allowed)).toEqual([]);
  });
});

describe('product name', () => {
  it('names the repository and its owner in one source file only', () => {
    const files = [...sources('src'), ...sources('site')].filter(
      (file) => file !== 'src/product.ts',
    );
    const pattern = new RegExp(`${OWNER}|['"/]${SLUG}['"/]`);
    expect(files.filter((file) => pattern.test(readFileSync(file, 'utf8')))).toEqual([]);
  });
});
