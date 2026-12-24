import { describe, expect, it } from 'vitest';
import { locateEntry } from '../../src/core/locate.ts';
import type { ImportMode, PackageFiles } from '../../src/core/model.ts';
import { bundleWithEsbuild } from './builds.ts';
import { RECORDED, recorded } from './packages.ts';
import { type Rewrite, reformat, renameLocals, reorderFunctions, rewritten } from './rewrite.ts';
import { compareExports } from './support.ts';

const REWRITES: Readonly<Record<string, Rewrite>> = {
  'written again by esbuild': reformat,
  'with other local names': renameLocals,
  'with its functions in another order': reorderFunctions,
};

/** Packages that the tests cannot read, or that only have some of their files here. */
const LEFT_OUT = new Set(['dotenv', 'lodash']);

const PACKAGES = RECORDED.filter(([name]) => !LEFT_OUT.has(name));

const modeOf = (pack: PackageFiles): ImportMode =>
  locateEntry(pack, pack.name, 'require').status === 'file' ? 'require' : 'import';

async function bundled(pack: PackageFiles): Promise<PackageFiles> {
  const entry = locateEntry(pack, pack.name, modeOf(pack));
  if (entry.status !== 'file') throw new Error(`${pack.name} has no entry`);
  const built = await bundleWithEsbuild(Object.fromEntries(pack.files), {
    entryPoints: [entry.path],
    format: modeOf(pack) === 'import' ? 'esm' : 'cjs',
    platform: 'node',
  });
  const text = Object.values(built)[0] ?? '';
  return { ...pack, version: `${pack.version}-bundled`, files: new Map([[entry.path, text]]) };
}

describe('published packages', () => {
  it('are more than 30 files', () => {
    const paths = PACKAGES.flatMap(([name, version]) => [...recorded(name, version).files.keys()]);
    expect(paths.filter((path) => /\.[cm]?js$/.test(path)).length).toBeGreaterThan(30);
  });

  describe.each(Object.entries(REWRITES))('%s', (_, rewrite) => {
    it.each(PACKAGES)('%s %s is unchanged', (name, version) => {
      const pack = recorded(name, version);
      const result = compareExports(pack, rewritten(pack, rewrite), modeOf(pack));
      expect(result.changed).toEqual([]);
      expect(result.kind).toBe('unchanged');
    });
  });

  it.each(PACKAGES)('%s %s is unchanged as one bundle', async (name, version) => {
    const pack = recorded(name, version);
    const result = compareExports(pack, await bundled(pack), modeOf(pack));
    expect(result.changed).toEqual([]);
    expect(result.kind).toBe('unchanged');
  });
});
