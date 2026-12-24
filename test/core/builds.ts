import { posix } from 'node:path';
import { type BuildOptions, build, type Format, transformSync } from 'esbuild';
import { type OutputOptions, rollup } from 'rollup';
import type { Files } from './support.ts';

/** The file behind a relative specifier, or null. */
function fileNextTo(files: Files, importer: string, specifier: string): string | null {
  const path = posix.join(posix.dirname(importer), specifier);
  const all = [path, `${path}.js`, `${path}.json`, posix.join(path, 'index.js')];
  return all.find((one) => files[one] !== undefined) ?? null;
}

/** Turns every module of a program into another module format, one file at a time. */
export const transformEach = (files: Files, format: Format): Files =>
  Object.fromEntries(
    Object.entries(files).map(([path, code]) => [
      path,
      transformSync(code, { format, minify: false }).code,
    ]),
  );

/** Bundles modules that are held in memory with esbuild. Everything else stays outside. */
export async function bundleWithEsbuild(files: Files, options: BuildOptions = {}): Promise<Files> {
  const { outputFiles } = await build({
    entryPoints: ['index.js'],
    bundle: true,
    write: false,
    minify: false,
    outdir: '/out',
    logLevel: 'silent',
    ...options,
    plugins: [
      {
        name: 'memory',
        setup: (steps) => {
          steps.onResolve({ filter: /.*/ }, ({ path, importer, kind }) => {
            const file = kind === 'entry-point' ? path : fileNextTo(files, importer, path);
            return file === null ? { path, external: true } : { path: file, namespace: 'memory' };
          });
          steps.onLoad({ filter: /.*/, namespace: 'memory' }, ({ path }) => ({
            contents: files[path] ?? '',
            loader: path.endsWith('.json') ? 'json' : 'js',
          }));
        },
      },
    ],
  });
  return Object.fromEntries((outputFiles ?? []).map((one) => [one.path.slice(5), one.text]));
}

/** Bundles modules that are held in memory with Rollup, as one file `index.js`. */
export async function bundleWithRollup(
  files: Files,
  output: OutputOptions,
  treeshake = true,
): Promise<Files> {
  const bundle = await rollup({
    input: 'index.js',
    treeshake,
    onwarn: () => {},
    plugins: [
      {
        name: 'memory',
        resolveId: (source, importer) => {
          if (importer === undefined) return source;
          return fileNextTo(files, importer, source) ?? { id: source, external: true };
        },
        load: (id) => files[id] ?? null,
      },
    ],
  });
  const { output: chunks } = await bundle.generate({ name: 'sample', exports: 'named', ...output });
  return Object.fromEntries(
    chunks.flatMap((one) => (one.type === 'chunk' ? [[one.fileName, one.code]] : [])),
  );
}
