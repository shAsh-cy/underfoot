/** Bundles the command line and the Action. Everything they need ends up in `dist/`. */
import { existsSync, readFileSync } from 'node:fs';
import { build, type Plugin } from 'esbuild';
import { PARSER, withoutFlow } from './parser.ts';

const entries = ['cli', 'action'].filter((name) => existsSync(`src/${name}.ts`));

const leanParser: Plugin = {
  name: 'lean-parser',
  setup({ onLoad }) {
    onLoad({ filter: PARSER }, ({ path }) => ({
      contents: withoutFlow(readFileSync(path, 'utf8')),
      loader: 'js',
    }));
  },
};

await build({
  entryPoints: Object.fromEntries(entries.map((name) => [name, `src/${name}.ts`])),
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: true,
  plugins: [leanParser],
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
  banner: { js: '#!/usr/bin/env node' },
});
process.stdout.write(`built ${entries.join(' and ')}\n`);
