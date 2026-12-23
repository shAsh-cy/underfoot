import { defineConfig } from 'vite';
import { SITE_BASE } from './src/product.ts';

export default defineConfig({
  root: 'site',
  base: SITE_BASE,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2023',
    modulePreload: { polyfill: false },
  },
});
