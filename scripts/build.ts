/** Bundles the command line and the Action. Everything they need ends up in `dist/`. */
import { existsSync } from 'node:fs';
import { build } from 'esbuild';

const entries = ['cli', 'action'].filter((name) => existsSync(`src/${name}.ts`));

await build({
  entryPoints: Object.fromEntries(entries.map((name) => [name, `src/${name}.ts`])),
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: true,
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
  banner: { js: '#!/usr/bin/env node' },
});
process.stdout.write(`built ${entries.join(' and ')}\n`);
