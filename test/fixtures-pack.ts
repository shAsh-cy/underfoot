import type { Manifest, PackageFiles } from '../src/core/model.ts';

/** A package in memory. Keys are paths, values are file texts. */
export function pack(
  files: Readonly<Record<string, string>>,
  fields: Partial<Manifest> = {},
): PackageFiles {
  const name = fields.name ?? 'sample';
  const version = fields.version ?? '1.0.0';
  const manifest: Manifest = {
    main: 'index.js',
    module: null,
    type: 'commonjs',
    exports: null,
    types: null,
    dependencies: {},
    scripts: {},
    ...fields,
    name,
    version,
  };
  return {
    name,
    version,
    manifest,
    files: new Map(Object.entries(files)),
    assets: [],
    refused: [],
  };
}
