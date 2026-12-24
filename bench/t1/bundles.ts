/** The forms that esbuild and Rollup give a program. The real tools run at generation time. */
import path from 'node:path';
import { build, type Plugin } from 'esbuild';
import { rollup } from 'rollup';
import type { Files } from './shapes.ts';

export type BundleFormat = 'cjs' | 'esm' | 'umd';

function inMemory(files: Files): Plugin {
  return {
    name: 'in-memory',
    setup(host) {
      host.onResolve({ filter: /.*/ }, ({ path: target, importer }) => ({
        path: path.posix.join(path.posix.dirname(importer), target),
        namespace: 'planted',
      }));
      host.onLoad({ filter: /.*/, namespace: 'planted' }, ({ path: file }) => ({
        contents: files[file] ?? '',
        loader: 'js',
      }));
    },
  };
}

export async function esbuildBundle(files: Files, format: BundleFormat): Promise<Files> {
  const result = await build({
    entryPoints: ['index.js'],
    bundle: true,
    write: false,
    platform: 'node',
    target: 'es2022',
    format: format === 'cjs' ? 'cjs' : 'esm',
    logLevel: 'silent',
    plugins: [inMemory(files)],
  });
  return { 'dist/index.js': result.outputFiles[0]?.text ?? '' };
}

export async function rollupBundle(files: Files, format: BundleFormat): Promise<Files> {
  const bundle = await rollup({
    input: 'index.js',
    logLevel: 'silent',
    treeshake: true,
    plugins: [
      {
        name: 'in-memory',
        resolveId: (target, importer) =>
          path.posix.join(importer === undefined ? '' : path.posix.dirname(importer), target),
        load: (file) => files[file] ?? null,
      },
    ],
  });
  const { output } = await bundle.generate({ format, name: 'planted' });
  await bundle.close();
  return { 'dist/index.js': output[0].code };
}
