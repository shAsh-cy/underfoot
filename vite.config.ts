import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { PARSER, withoutFlow } from './scripts/parser.ts';
import { pages } from './site/build/plugin.ts';
import { SITE_BASE } from './src/product.ts';

const read = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, 'utf8') : null;

const inSite = (path: string): string => new URL(`./site/${path}`, import.meta.url).pathname;

const leanParser = (): Plugin => ({
  name: 'lean-parser',
  apply: 'build',
  transform: {
    filter: { id: PARSER },
    handler: (code) => ({ code: withoutFlow(code), map: null }),
  },
});

export default defineConfig({
  root: 'site',
  base: SITE_BASE,
  plugins: [pages(read, process.env.GITHUB_SHA), leanParser()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2023',
    modulePreload: { polyfill: false },
    // The security policy allows files of the site and no `data:` addresses.
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: ['index.html', 'report/index.html', 'evidence/index.html', '404.html'].map(inSite),
    },
  },
  worker: {
    format: 'es',
    plugins: () => [leanParser()],
    // `scripts/check-sizes.ts` finds the engine and the physics by these names.
    rolldownOptions: { output: { entryFileNames: 'assets/engine-[hash].js' } },
  },
});
